// Self-audit reports: saved when the owner generates a report, together with
// links to the evidence photos already saved in audit_photos.
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const { query } = require('./db');

const ipHash = (req) => crypto.createHash('sha256').update((req.ip || '') + '|foodsafe').digest('hex').slice(0, 32);
const limiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many reports — try again later.' } });
const ITEM = /^[a-z]\d{1,2}$/;

// Keep only item ids we know the shape of, and short string values.
function cleanMap(obj, fn) {
  const out = {};
  if (obj && typeof obj === 'object') for (const k of Object.keys(obj).slice(0, 40)) if (ITEM.test(k)) { const v = fn(obj[k]); if (v != null) out[k] = v; }
  return out;
}

module.exports = function mountAudits(app, adminAuth) {
  app.post('/api/audits', limiter, async (req, res) => {
    const b = req.body || {};
    const reportId = String(b.reportId || '');
    const draftId = String(b.draftId || '');
    if (!/^FSP-\d{8}-[A-Z0-9]{5}$/.test(reportId) || !/^[A-Za-z0-9_-]{8,64}$/.test(draftId)) return res.status(400).json({ error: 'bad report' });
    const meta = b.meta || {};
    const outlet = String(meta.outlet || '').trim().slice(0, 120) || 'Unnamed outlet';
    const licence = String(meta.licence || '').replace(/\D/g, '').slice(0, 14);
    const by = String(meta.by || '').trim().slice(0, 60);
    const pr = meta.prior || {};
    const prior = pr.audited === 'yes'
      ? { audited: 'yes', type: String(pr.type || '').slice(0, 40), agency: String(pr.agency || '').trim().slice(0, 100), date: /^\d{4}-\d{2}-\d{2}$/.test(pr.date || '') ? pr.date : '', result: String(pr.result || '').trim().slice(0, 60), cert: String(pr.cert || '').trim().slice(0, 60) }
      : { audited: ['no', 'unsure'].includes(pr.audited) ? pr.audited : 'not answered' };
    const answers = cleanMap(b.ans, (v) => (['yes', 'no', 'na'].includes(v) ? v : null));
    const notes = cleanMap(b.notes, (v) => (String(v || '').trim() ? String(v).slice(0, 200) : null));
    const score = Math.max(0, Math.min(100, parseInt(b.score, 10) || 0));
    const risk = ['low', 'medium', 'high'].includes(b.risk) ? b.risk : 'high';
    const fingerprint = String(b.fingerprint || '').replace(/[^a-f0-9]/g, '').slice(0, 64);
    let clientId = String(b.clientId || '').slice(0, 64);
    if (!/^[A-Za-z0-9_-]{6,64}$/.test(clientId)) clientId = '';
    const evidence = cleanMap(b.evidence, (e) => {
      if (!e || typeof e !== 'object') return null;
      return {
        photoId: Number.isInteger(e.photoId) ? e.photoId : null,
        quality: String(e.quality || '').slice(0, 60),
        duplicate: !!e.duplicate,
        counted: !!e.counted,
      };
    });
    try {
      // Only link photos that really belong to this draft.
      const ids = Object.values(evidence).map((e) => e.photoId).filter((x) => x != null);
      if (ids.length) {
        const { rows } = await query('SELECT id FROM audit_photos WHERE draft_id=$1 AND id = ANY($2::int[])', [draftId, ids]);
        const ok = new Set(rows.map((r) => r.id));
        for (const e of Object.values(evidence)) if (e.photoId != null && !ok.has(e.photoId)) e.photoId = null;
      }
      await query(
        `INSERT INTO audits (report_id, draft_id, outlet, licence, audited_by, answers, notes, evidence, score, risk, fingerprint, client_id, ip_hash, prior_audit)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT (report_id) DO NOTHING`,
        [reportId, draftId, outlet, licence, by, answers, notes, evidence, score, risk, fingerprint, clientId, ipHash(req), prior]);
      res.json({ ok: true, reportId });
    } catch (e) { console.error('audit save failed:', e.message); res.status(500).json({ error: 'Could not save the report.' }); }
  });

  app.get('/api/admin/audits', adminAuth, async (_req, res) => {
    try {
      const { rows } = await query('SELECT report_id, outlet, licence, audited_by, answers, evidence, score, risk, status, created_at, prior_audit FROM audits ORDER BY created_at DESC LIMIT 200');
      res.json({ audits: rows.map((a) => ({
        reportId: a.report_id, outlet: a.outlet, licence: a.licence, by: a.audited_by, score: a.score, risk: a.risk, status: a.status, createdAt: a.created_at,
        answered: Object.keys(a.answers || {}).length, prior: a.prior_audit || {},
        photos: Object.entries(a.evidence || {}).filter(([, e]) => e.photoId).map(([item, e]) => ({ item, id: e.photoId, counted: e.counted })),
      })) });
    } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
  });

  app.get('/api/admin/audit-photo/:id', adminAuth, async (req, res) => {
    try {
      const { rows } = await query('SELECT image, mime FROM audit_photos WHERE id=$1', [parseInt(req.params.id, 10) || 0]);
      if (!rows.length) return res.status(404).end();
      res.set('Content-Type', rows[0].mime).set('Cache-Control', 'private, max-age=3600').send(rows[0].image);
    } catch (e) { console.error(e); res.status(500).end(); }
  });
};
