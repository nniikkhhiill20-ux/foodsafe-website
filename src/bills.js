'use strict';
// Optional bill photo with a review. The photo is private: only the admin sees
// it, and it is deleted as soon as the admin confirms or rejects it. The review
// then says "Bill checked" (or nothing). Mounted before the global 32kb JSON
// parser, because it takes one downscaled image.
const express = require('express');
const rateLimit = require('express-rate-limit');
const { query } = require('./db');

const limiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many bill photos. Try again later.' } });
const router = express.Router();

router.post('/api/reviews/:id/bill', limiter, express.json({ limit: '1.5mb' }), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const clientId = String((req.body && req.body.clientId) || '');
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String((req.body && req.body.image) || ''));
  if (!isFinite(id) || !/^[A-Za-z0-9_-]{6,64}$/.test(clientId) || !m) return res.status(400).json({ error: 'Send a photo of the bill.' });
  const image = Buffer.from(m[1], 'base64');
  if (image.length < 100 || image[0] !== 0xff || image[1] !== 0xd8) return res.status(400).json({ error: 'That file is not a photo we can read.' });
  try {
    // Only the browser that wrote the review can attach a bill, once, within a day.
    const { rows } = await query(
      `WITH r AS (
         UPDATE reviews SET bill_status='pending'
         WHERE id=$1 AND client_id=$2 AND bill_status='' AND created_at > now() - interval '1 day' RETURNING id)
       INSERT INTO review_bills (review_id, image) SELECT id, $3 FROM r RETURNING review_id`, [id, clientId, image]);
    if (!rows.length) return res.status(404).json({ error: 'This review cannot take a bill photo.' });
    res.json({ ok: true });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

module.exports = router;
