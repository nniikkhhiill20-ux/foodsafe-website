'use strict';
// Trust features: the starting-area goal, restaurants' right of reply, and the
// admin side of replies, disputes and bill photos.
const rateLimit = require('express-rate-limit');
const { query } = require('./db');
const { sendAlert } = require('./notify');
const FOCUS = require('./focus-area');

module.exports = function (app, adminAuth, publicUrl) {
  // ---- starting area: how many places there have at least one real rating ----
  app.get('/api/focus', async (_req, res) => {
    try {
      const { rows } = await query(
        `SELECT COUNT(*)::int AS c FROM restaurants r
         WHERE r.status='live' AND r.source <> 'seed'
           AND EXISTS (SELECT 1 FROM reviews v WHERE v.restaurant_id=r.id AND v.status='live')
           AND 6371000 * acos(greatest(-1, least(1,
             cos(radians($1))*cos(radians(r.lat))*cos(radians(r.lng)-radians($2))
             + sin(radians($1))*sin(radians(r.lat))))) <= $3`, [FOCUS.lat, FOCUS.lng, FOCUS.radiusM]);
      res.json({ name: FOCUS.name, city: FOCUS.city, lat: FOCUS.lat, lng: FOCUS.lng, target: FOCUS.target, rated: rows[0].c });
    } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
  });

  // ---- a restaurant replies to, or disputes, a review of its kitchen ----
  // Nothing is published until the admin has checked the sender is the kitchen.
  const limiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many messages. Try again later.' } });
  app.post('/api/reviews/:id/response', limiter, async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const text = (k, n) => String(req.body[k] || '').trim().slice(0, n);
    const kind = req.body.kind === 'dispute' ? 'dispute' : 'reply';
    const name = text('name', 80), role = text('role', 60), contact = text('contact', 120), message = text('message', 1000);
    if (!isFinite(id)) return res.status(400).json({ error: 'bad id' });
    if (message.length < 10) return res.status(400).json({ error: kind === 'reply' ? 'Write your reply (at least 10 characters).' : 'Tell us what is wrong with this review (at least 10 characters).' });
    if (name.length < 2) return res.status(400).json({ error: 'Enter your name.' });
    if (role.length < 2) return res.status(400).json({ error: 'Enter your role at the restaurant.' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) && !/^\+?[0-9 ()-]{8,18}$/.test(contact)) return res.status(400).json({ error: 'Enter a valid email or phone number.' });
    try {
      const { rows } = await query(
        `INSERT INTO review_responses (review_id, kind, message, name, role, contact)
         SELECT v.id, $2, $3, $4, $5, $6 FROM reviews v WHERE v.id=$1 AND v.status='live' RETURNING id`, [id, kind, message, name, role, contact]);
      if (!rows.length) return res.status(404).json({ error: 'This review is no longer on the site.' });
      res.json({ ok: true });
      const k = (await query('SELECT r.id, r.name, r.city FROM reviews v JOIN restaurants r ON r.id=v.restaurant_id WHERE v.id=$1', [id])).rows[0];
      if (k) sendAlert((kind === 'dispute' ? 'Review disputed: ' : 'Restaurant reply to check: ') + k.name + (k.city ? ' (' + k.city + ')' : ''),
        [name + ' (' + role + ') wrote:', '', message, '', 'Contact: ' + contact, 'Kitchen page: ' + publicUrl + '/r/' + k.id, '',
          'Check that they represent the restaurant, then decide on your admin page.'].join('\n'));
    } catch (e) { console.error(e); if (!res.headersSent) res.status(500).json({ error: 'server' }); }
  });

  // ---- admin ----
  app.get('/api/admin/responses', adminAuth, async (_req, res) => {
    try {
      const { rows } = await query(
        `SELECT p.id, p.kind, p.message, p.name, p.role, p.contact, p.status, p.created_at,
                v.stars, v.comment, v.author, r.id AS rid, r.name AS restaurant, r.city, r.phone
         FROM review_responses p JOIN reviews v ON v.id=p.review_id JOIN restaurants r ON r.id=v.restaurant_id
         ORDER BY (p.status='pending') DESC, p.created_at DESC LIMIT 100`);
      res.json({ responses: rows });
    } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
  });
  // accept: publishes a reply, or hides the review a dispute is about. reject: neither.
  app.post('/api/admin/responses/:id/:action(accept|reject)', adminAuth, async (req, res) => {
    const id = parseInt(req.params.id, 10);
    try {
      const { rows } = await query(
        "UPDATE review_responses SET status=$2, decided_at=now() WHERE id=$1 AND status='pending' RETURNING kind, review_id",
        [id, req.params.action === 'accept' ? 'accepted' : 'rejected']);
      if (!rows.length) return res.status(404).json({ error: 'already decided' });
      if (rows[0].kind === 'dispute' && req.params.action === 'accept') await query("UPDATE reviews SET status='hidden' WHERE id=$1", [rows[0].review_id]);
      res.json({ ok: true });
    } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
  });

  app.get('/api/admin/bills', adminAuth, async (_req, res) => {
    try {
      const { rows } = await query(
        `SELECT b.review_id AS id, b.created_at, v.stars, v.comment, v.author, r.name AS restaurant, r.city
         FROM review_bills b JOIN reviews v ON v.id=b.review_id JOIN restaurants r ON r.id=v.restaurant_id
         ORDER BY b.created_at LIMIT 100`);
      res.json({ bills: rows });
    } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
  });
  app.get('/api/admin/bills/:id/photo', adminAuth, async (req, res) => {
    try {
      const { rows } = await query('SELECT image FROM review_bills WHERE review_id=$1', [parseInt(req.params.id, 10)]);
      if (!rows.length) return res.status(404).send('Not found');
      res.type('image/jpeg').send(rows[0].image);
    } catch (e) { console.error(e); res.status(500).send('error'); }
  });
  app.post('/api/admin/bills/:id/:action(confirm|reject)', adminAuth, async (req, res) => {
    try {
      // The decision and the photo's deletion happen together.
      const { rowCount } = await query(
        'WITH gone AS (DELETE FROM review_bills WHERE review_id=$1 RETURNING review_id) UPDATE reviews SET bill_status=$2 WHERE id IN (SELECT review_id FROM gone)',
        [parseInt(req.params.id, 10), req.params.action === 'confirm' ? 'confirmed' : 'rejected']);
      if (!rowCount) return res.status(404).json({ error: 'already decided' });
      res.json({ ok: true });
    } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
  });
};
