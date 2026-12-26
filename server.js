'use strict';
require('dotenv').config();
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const { notifyLead, sendAlert } = require('./src/notify');

const { pool, query } = require('./src/db');
const { ensureSchema } = require('./src/migrate');

const app = express();
app.set('trust proxy', 1); // Railway sits behind a proxy

// The site's public address. Visits to the old Railway address or the bare
// domain are sent here, so every link and QR code ends up in one place.
const PUBLIC_URL = (process.env.PUBLIC_URL || 'https://www.food-safe.in').replace(/\/+$/, '');
const PUBLIC_HOST = PUBLIC_URL.replace(/^https?:\/\//, '');
const OLD_HOSTS = ['foodsafe-website-production.up.railway.app', 'food-safe.in'];
// Map place ids: OpenStreetMap (node/123) or Google Places (g/<placeId>).
const PLACE_REF = /^((node|way|relation)\/\d{1,20}|g\/[A-Za-z0-9_-]{10,200})$/;
// Digits for a wa.me link from an international number like "+91 98765 43210".
const waDigits = (p) => { const d = String(p || '').replace(/\D/g, ''); return /^\+/.test(String(p || '').trim()) && d.length >= 10 && d.length <= 15 ? d : ''; };
const GOOGLE_MAPS_API_KEY = (process.env.GOOGLE_MAPS_API_KEY || '').trim();
app.use((req, res, next) => {
  const host = String(req.get('host') || '').toLowerCase();
  if (req.path === '/healthz' || host === PUBLIC_HOST || !OLD_HOSTS.includes(host)) return next();
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  res.redirect(301, PUBLIC_URL + req.originalUrl);
});


// ---- security + basics ----
// Hosts Google Maps JS loads tiles, fonts and data from (Google's CSP guide).
const GMAPS = ['https://*.googleapis.com', 'https://*.gstatic.com', 'https://*.google.com', 'https://*.ggpht.com', 'https://*.googleusercontent.com'];
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      // No inline scripts: blocks most injected-script (XSS) attacks.
      // Google Maps JS + Places (diners map, when GOOGLE_MAPS_API_KEY is set).
      scriptSrc: ["'self'", 'https://unpkg.com', ...GMAPS],
      styleSrc: ["'self'", 'https://unpkg.com', 'https://fonts.googleapis.com', "'unsafe-inline'"],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      // Basemap: Google Maps if keyed, else OpenFreeMap vector tiles (MapLibre GL).
      // OSM's own tile servers are not used: their policy blocks embedding them in apps.
      imgSrc: ["'self'", 'data:', 'blob:', 'https://unpkg.com', 'https://tiles.openfreemap.org', ...GMAPS],
      connectSrc: ["'self'", 'https://tiles.openfreemap.org', ...GMAPS, 'data:', 'blob:'],
      frameSrc: ['https://*.google.com'],
      workerSrc: ["'self'", 'blob:'],
      childSrc: ["'self'", 'blob:'],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
    },
  },
  crossOriginEmbedderPolicy: false,
  // Send only our origin (never paths) to other sites. Google needs it to accept
  // the website-restricted Maps key on photo requests; helmet's default sends nothing.
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  strictTransportSecurity: { maxAge: 63072000, includeSubDomains: true },
}));
app.use(compression());

// ---- rate limiters ----
const limit = (windowMs, max, msg, extra) => rateLimit({ windowMs, max, standardHeaders: true, legacyHeaders: false, message: { error: msg }, ...extra });
// Every API call: a ceiling no real visitor reaches, so one script cannot flood the server.
app.use('/api/', limit(15 * 60 * 1000, 600, 'Too many requests — slow down and try again in a few minutes.'));
// Calls that hit outside map services (OpenStreetMap). Keeps us inside their fair-use rules.
const lookupLimiter = limit(60 * 1000, 30, 'Too many map searches — wait a minute.');
// AI photo checks cost money per call: a site-wide daily ceiling (PHOTO_CHECK_DAILY_MAX, default 1000).
app.post('/api/audit/photo-check', limit(24 * 60 * 60 * 1000, parseInt(process.env.PHOTO_CHECK_DAILY_MAX, 10) || 1000,
  'The photo check has reached today\'s limit. Please try again tomorrow.', { keyGenerator: () => 'all' }));
const writeLimiter = limit(60 * 60 * 1000, 40, 'Too many submissions — try again later.');
const addLimiter = limit(60 * 60 * 1000, 15, 'Too many new kitchens added — try again later.');

// AI photo check takes larger bodies (one downscaled image), so it is mounted
// before the global 32kb JSON parser. Bill photos on reviews work the same way.
app.use(require('./src/photo-check'));
app.use(require('./src/bills'));
app.use(express.json({ limit: '32kb' }));
app.use(cookieParser());

// What a diner can actually see or experience (not what only an inspector would see).
const FLAGS = ['Clean tables & cutlery', 'Clean washroom', 'Staff wore gloves & caps', 'Served hot & fresh', 'Sealed, clean packaging', 'Open kitchen looked clean', 'Dirty tables or plates', 'Dirty washroom', 'Food handled bare-handed', 'Tasted stale or off', 'Felt unwell after eating', 'Pests in dining area'];
const GRADE = (avg) => { const s = avg * 20; return s >= 82 ? 'A' : s >= 64 ? 'B' : s >= 45 ? 'C' : 'D'; };
const clientHash = (req) => crypto.createHash('sha256').update((req.ip || '') + '|foodsafe').digest('hex').slice(0, 32);


// =====================  PUBLIC API  =====================

app.get('/healthz', async (_req, res) => {
  try { await query('SELECT 1'); res.json({ ok: true }); }
  catch (e) { res.status(500).json({ ok: false, error: 'db' }); }
});

// Restaurants within radius (metres) of a point, with aggregates.
app.get('/api/restaurants/near', async (req, res) => {
  const lat = parseFloat(req.query.lat), lng = parseFloat(req.query.lng);
  let radius = parseInt(req.query.radius, 10);
  if (!isFinite(lat) || !isFinite(lng)) return res.status(400).json({ error: 'lat and lng are required' });
  if (!isFinite(radius)) radius = 3000;
  radius = Math.max(100, Math.min(radius, 20000));
  try {
    const sql = `
      SELECT * FROM (
        SELECT r.id, r.name, r.cuisine, r.address, r.city, r.lat, r.lng, r.source, r.osm_id,
          COALESCE(a.cnt,0)::int AS review_count, COALESCE(a.avg,0)::float AS avg_stars,
          (6371000 * acos(greatest(-1, least(1,
            cos(radians($1))*cos(radians(r.lat))*cos(radians(r.lng)-radians($2))
            + sin(radians($1))*sin(radians(r.lat)))))) AS distance_m
        FROM restaurants r
        LEFT JOIN (SELECT restaurant_id, COUNT(*) cnt, AVG(stars) avg FROM reviews WHERE status='live' GROUP BY restaurant_id) a
          ON a.restaurant_id = r.id
        WHERE r.status='live'
      ) t
      WHERE distance_m <= $3
      ORDER BY distance_m ASC
      LIMIT 200;`;
    const { rows } = await query(sql, [lat, lng, radius]);
    res.json(rows.map((r) => ({
      id: r.id, name: r.name, cuisine: r.cuisine, address: r.address, city: r.city,
      lat: r.lat, lng: r.lng, source: r.source,
      reviewCount: r.review_count, avgStars: Number(r.avg_stars) || 0,
      score: Math.round((Number(r.avg_stars) || 0) * 20),
      grade: r.review_count > 0 ? GRADE(Number(r.avg_stars)) : null,
      distanceM: Math.round(r.distance_m),
    })));
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// One restaurant: details + recent reviews + flag tallies.
app.get('/api/restaurants/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!isFinite(id)) return res.status(400).json({ error: 'bad id' });
  try {
    const r = await query('SELECT id,name,cuisine,address,city,lat,lng,source,fssai,phone FROM restaurants WHERE id=$1 AND status=$2', [id, 'live']);
    if (!r.rows.length) return res.status(404).json({ error: 'not found' });
    const agg = await query("SELECT COUNT(*)::int cnt, COALESCE(AVG(stars),0)::float avg FROM reviews WHERE restaurant_id=$1 AND status='live'", [id]);
    const recent = await query(`SELECT v.id, v.stars, v.comment, v.flags, v.author, v.created_at, v.bill_status, p.message AS reply
      FROM reviews v LEFT JOIN LATERAL (SELECT message FROM review_responses WHERE review_id=v.id AND kind='reply' AND status='accepted' ORDER BY decided_at DESC LIMIT 1) p ON true
      WHERE v.restaurant_id=$1 AND v.status='live' ORDER BY v.created_at DESC LIMIT 8`, [id]);
    const tally = await query("SELECT f AS flag, COUNT(*)::int c FROM (SELECT unnest(flags) f FROM reviews WHERE restaurant_id=$1 AND status='live') s GROUP BY f ORDER BY c DESC LIMIT 6", [id]);
    const nom = await query('SELECT COUNT(*)::int c FROM nominations WHERE restaurant_id=$1', [id]);
    const avg = Number(agg.rows[0].avg) || 0;
    const { phone, ...base } = r.rows[0];
    res.json({
      ...base,
      hasPhone: !!phone, waPhone: waDigits(phone),
      nominations: nom.rows[0].c,
      reviewCount: agg.rows[0].cnt, avgStars: avg,
      score: Math.round(avg * 20), grade: agg.rows[0].cnt > 0 ? GRADE(avg) : null,
      flags: tally.rows,
      reviews: recent.rows.map((x) => ({ id: x.id, stars: x.stars, comment: x.comment, flags: x.flags, author: x.author, createdAt: x.created_at, billChecked: x.bill_status === 'confirmed', reply: x.reply || '' })),
    });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// Repeat reviews: one per place per browser every 30 days, and a daily cap per
// place from one internet connection. The cap is above 1 because diners on the
// same mobile network or restaurant Wi-Fi can share an address.
const REPEAT_DAYS = 30, SAME_NETWORK_PER_DAY = 5;

// Post a review.
app.post('/api/restaurants/:id/reviews', writeLimiter, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const stars = parseInt(req.body.stars, 10);
  let comment = String(req.body.comment || '').trim().slice(0, 600);
  let author = String(req.body.author || 'Anonymous').trim().slice(0, 40) || 'Anonymous';
  let flags = Array.isArray(req.body.flags) ? req.body.flags.filter((f) => FLAGS.includes(f)).slice(0, 4) : [];
  let clientId = String(req.body.clientId || '').trim().slice(0, 64);
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(clientId)) return res.status(400).json({ error: 'Please refresh the page and try again.' });
  if (!isFinite(id)) return res.status(400).json({ error: 'bad id' });
  if (!(stars >= 1 && stars <= 5)) return res.status(400).json({ error: 'Pick a star rating between 1 and 5.' });
  try {
    const exists = await query('SELECT 1 FROM restaurants WHERE id=$1 AND status=$2', [id, 'live']);
    if (!exists.rows.length) return res.status(404).json({ error: 'not found' });
    // Check and insert under one lock per place, so parallel requests cannot slip past the limits.
    const db = await pool.connect();
    let reviewId, refused;
    try {
      await db.query('BEGIN');
      await db.query('SELECT pg_advisory_xact_lock(7301, $1)', [id]);
      const { rows: [seen] } = await db.query(
        `SELECT COUNT(*) FILTER (WHERE client_id=$2 AND created_at > now() - make_interval(days => $4))::int AS mine,
                COUNT(*) FILTER (WHERE ip_hash=$3 AND created_at > now() - interval '1 day')::int AS network
         FROM reviews WHERE restaurant_id=$1`, [id, clientId, clientHash(req), REPEAT_DAYS]);
      if (seen.mine) refused = 'You have already rated this place in the last ' + REPEAT_DAYS + ' days. You can rate it again after that.';
      else if (seen.network >= SAME_NETWORK_PER_DAY) refused = 'This place has had several ratings from your internet connection today. Please try again tomorrow.';
      else reviewId = (await db.query('INSERT INTO reviews (restaurant_id, stars, comment, flags, author, ip_hash, client_id) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id',
        [id, stars, comment, flags, author, clientHash(req), clientId])).rows[0].id;
      await db.query('COMMIT');
    } catch (e) { await db.query('ROLLBACK').catch(() => {}); throw e; } finally { db.release(); }
    if (refused) return res.status(409).json({ error: refused });
    const fssai = String(req.body.fssai || '').replace(/\s/g, '');
    if (/^\d{14}$/.test(fssai)) {
      await query("UPDATE restaurants SET fssai=$1 WHERE id=$2 AND (fssai IS NULL OR fssai='')", [fssai, id]);
    }
    const agg = await query("SELECT COUNT(*)::int cnt, COALESCE(AVG(stars),0)::float avg FROM reviews WHERE restaurant_id=$1 AND status='live'", [id]);
    const avg = Number(agg.rows[0].avg) || 0;
    res.json({ ok: true, reviewId, reviewCount: agg.rows[0].cnt, avgStars: avg, score: Math.round(avg * 20), grade: GRADE(avg) });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// Report a review — auto-hides once enough people flag it.
const AUTO_HIDE_REPORTS = 5;
app.post('/api/reviews/:id/report', writeLimiter, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!isFinite(id)) return res.status(400).json({ error: 'bad id' });
  try {
    // Count each visitor once per review.
    const first = await query(
      'INSERT INTO review_reports (review_id, ip_hash) SELECT id, $2 FROM reviews WHERE id=$1 ON CONFLICT DO NOTHING RETURNING review_id',
      [id, clientHash(req)]);
    if (!first.rows.length) {
      const cur = await query('SELECT status FROM reviews WHERE id=$1', [id]);
      return res.json({ ok: true, hidden: cur.rows.length ? cur.rows[0].status === 'hidden' : true });
    }
    const { rows } = await query(
      "UPDATE reviews SET reports = reports + 1, status = CASE WHEN reports + 1 >= $2 THEN 'hidden' ELSE status END WHERE id=$1 AND status='live' RETURNING status",
      [id, AUTO_HIDE_REPORTS]);
    res.json({ ok: true, hidden: rows.length ? rows[0].status === 'hidden' : true });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// Add a kitchen (community-contributed).
app.post('/api/restaurants', addLimiter, async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 120);
  const cuisine = String(req.body.cuisine || '').trim().slice(0, 60);
  const address = String(req.body.address || '').trim().slice(0, 160);
  const city = String(req.body.city || '').trim().slice(0, 80);
  const lat = parseFloat(req.body.lat), lng = parseFloat(req.body.lng);
  if (name.length < 2) return res.status(400).json({ error: 'Enter the kitchen name.' });
  if (!isFinite(lat) || !isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return res.status(400).json({ error: 'Pick a location on the map.' });
  try {
    const { rows } = await query(
      `INSERT INTO restaurants (name, cuisine, address, city, lat, lng, source) VALUES ($1,$2,$3,$4,$5,$6,'community') RETURNING id`,
      [name, cuisine, address, city, lat, lng]);
    res.json({ ok: true, id: rows[0].id });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// Pledge — deduped by a client token, returns global total.
app.post('/api/pledge', writeLimiter, async (req, res) => {
  let token = String(req.body.token || '').trim().slice(0, 64);
  const name = String(req.body.name || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(token)) return res.status(400).json({ error: 'bad token' });
  if (name.length < 2) return res.status(400).json({ error: 'Please enter your name.' });
  try {
    const ins = await query(
      'INSERT INTO pledges (token, name) VALUES ($1,$2) ON CONFLICT (token) DO UPDATE SET name = EXCLUDED.name RETURNING id, name',
      [token, name]);
    const c = await query('SELECT COUNT(*)::int AS c FROM pledges');
    res.json({ ok: true, count: c.rows[0].c, number: ins.rows[0].id, name: ins.rows[0].name });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});
app.get('/api/pledge', async (_req, res) => {
  try { const c = await query('SELECT COUNT(*)::int AS c FROM pledges'); res.json({ count: c.rows[0].c }); }
  catch (e) { res.status(500).json({ error: 'server' }); }
});

// A visitor's own review history (identified by their browser client id).
app.get('/api/my/reviews', async (req, res) => {
  const cid = String(req.query.clientId || '').trim();
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(cid)) return res.json({ reviews: [] });
  try {
    const { rows } = await query(
      `SELECT rv.id, rv.stars, rv.comment, rv.flags, rv.created_at,
              r.id AS rid, r.name, r.city, r.lat, r.lng
       FROM reviews rv JOIN restaurants r ON r.id = rv.restaurant_id
       WHERE rv.client_id = $1 AND rv.status='live' AND r.status='live'
       ORDER BY rv.created_at DESC LIMIT 100`, [cid]);
    res.json({
      reviews: rows.map((x) => ({
        id: x.id, stars: x.stars, comment: x.comment, flags: x.flags, createdAt: x.created_at,
        rid: x.rid, name: x.name, city: x.city, lat: x.lat, lng: x.lng,
      })),
    });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// Public national map data (read-only) — same aggregates, no auth.
app.get('/api/national/map', async (_req, res) => {
  try { res.json(await nationalMapData()); } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// National stats: public rows only. `early` tells the pages the record is still
// small, so they invite diners to be among the first instead of showing totals.
const EARLY_BELOW = 100;
app.get('/api/stats', async (_req, res) => {
  try {
    const s = await query(`
      SELECT
        (SELECT COUNT(*)::int FROM reviews WHERE status='live') AS reviews,
        (SELECT COUNT(*)::int FROM restaurants WHERE status='live') AS outlets,
        (SELECT COUNT(DISTINCT city)::int FROM restaurants WHERE status='live' AND city <> '') AS cities,
        (SELECT COALESCE(AVG(stars),0)::float FROM reviews WHERE status='live') AS avg_stars,
        (SELECT COUNT(*)::int FROM pledges) AS pledges,
        (SELECT COUNT(*)::int FROM nominations n JOIN restaurants r ON r.id=n.restaurant_id WHERE r.status='live') AS asks,
        (SELECT COUNT(DISTINCT n.restaurant_id)::int FROM nominations n JOIN restaurants r ON r.id=n.restaurant_id WHERE r.status='live') AS asked_kitchens`);
    const row = s.rows[0];
    res.json({ early: row.reviews < EARLY_BELOW, reviews: row.reviews, outlets: row.outlets, cities: row.cities, pledges: row.pledges, asks: row.asks, askedKitchens: row.asked_kitchens, avgScore: Math.round((Number(row.avg_stars) || 0) * 20) });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// =====================  LIVE PLACES (OpenStreetMap)  =====================
// Real restaurants near a point, pulled live from OpenStreetMap's Overpass
// API (open data, ODbL). Fetched server-side (no CORS/CSP issues), cached
// briefly, and merged with our own reviewed outlets.
const placeCache = new Map(); // key -> { t, v }
// Keep caches from growing without limit (each map search adds an entry).
function cacheSet(cache, key, v) {
  if (cache.size >= 2000) cache.delete(cache.keys().next().value);
  cache.set(key, { t: Date.now(), v });
}
const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.osm.ch/api/interpreter',
];

function haversineM(lat1, lng1, lat2, lng2) {
  const R = 6371000, toR = Math.PI / 180;
  const dLat = (lat2 - lat1) * toR, dLng = (lng2 - lng1) * toR;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toR) * Math.cos(lat2 * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

async function overpassNear(lat, lng, radius) {
  const key = lat.toFixed(3) + ',' + lng.toFixed(3) + ',' + radius;
  const hit = placeCache.get(key);
  if (hit && Date.now() - hit.t < 5 * 60 * 1000) return hit.v;
  const filter = '["amenity"~"^(restaurant|fast_food|cafe|food_court|ice_cream)$"]';
  const q = `[out:json][timeout:20];(node${filter}(around:${radius},${lat},${lng});way${filter}(around:${radius},${lat},${lng}););out center 250;`;
  let lastErr;
  for (const url of OVERPASS) {
    try {
      const ctrl = new AbortController();
      const to = setTimeout(() => ctrl.abort(), 18000);
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json', 'User-Agent': 'FoodSafePro/1.0 (citizens food-safety project; contact via www.food-safe.in)' },
        body: 'data=' + encodeURIComponent(q), signal: ctrl.signal,
      });
      clearTimeout(to);
      if (!r.ok) { const t = await r.text().catch(() => ''); throw new Error(url.split('/')[2] + ' HTTP ' + r.status + ' ' + t.slice(0, 80).replace(/\s+/g, ' ')); }
      const j = await r.json();
      const places = (j.elements || []).map((e) => {
        const t = e.tags || {}; if (!t.name) return null;
        const plat = e.lat != null ? e.lat : (e.center && e.center.lat);
        const plng = e.lon != null ? e.lon : (e.center && e.center.lon);
        if (plat == null || plng == null) return null;
        return { osmId: e.type + '/' + e.id, name: String(t.name).slice(0, 120), cuisine: String(t.cuisine || t.amenity || '').replace(/_/g, ' ').slice(0, 60), city: String(t['addr:city'] || '').slice(0, 80), lat: plat, lng: plng };
      }).filter(Boolean);
      cacheSet(placeCache, key, places);
      return places;
    } catch (e) { lastErr = new Error(url.split('/')[2] + ': ' + e.message); }
  }
  throw lastErr || new Error('overpass unavailable');
}

// Merged nearby: real OSM places + our reviewed/community outlets.
app.get('/api/places/near', lookupLimiter, async (req, res) => {
  const lat = parseFloat(req.query.lat), lng = parseFloat(req.query.lng);
  let radius = parseInt(req.query.radius, 10);
  if (!isFinite(lat) || !isFinite(lng)) return res.status(400).json({ error: 'lat and lng are required' });
  if (!isFinite(radius)) radius = 3000;
  radius = Math.max(200, Math.min(radius, 6000));
  try {
    const dbSql = `
      SELECT * FROM (
        SELECT r.id, r.name, r.cuisine, r.city, r.lat, r.lng, r.source, r.osm_id,
          COALESCE(a.cnt,0)::int AS review_count, COALESCE(a.avg,0)::float AS avg_stars,
          (6371000 * acos(greatest(-1, least(1,
            cos(radians($1))*cos(radians(r.lat))*cos(radians(r.lng)-radians($2))
            + sin(radians($1))*sin(radians(r.lat)))))) AS distance_m
        FROM restaurants r
        LEFT JOIN (SELECT restaurant_id, COUNT(*) cnt, AVG(stars) avg FROM reviews WHERE status='live' GROUP BY restaurant_id) a ON a.restaurant_id=r.id
        WHERE r.status='live'
      ) t WHERE distance_m <= $3 ORDER BY distance_m ASC LIMIT 300;`;
    const dbRes = await query(dbSql, [lat, lng, radius]);

    const byKey = new Map();
    dbRes.rows.forEach((r) => {
      const avg = Number(r.avg_stars) || 0;
      const item = {
        dbId: r.id, osmId: r.osm_id || null, name: r.name, cuisine: r.cuisine, city: r.city,
        lat: r.lat, lng: r.lng, source: r.source, reviewCount: r.review_count, avgStars: avg,
        score: Math.round(avg * 20), grade: r.review_count > 0 ? GRADE(avg) : null, distanceM: Math.round(r.distance_m),
      };
      byKey.set(r.osm_id ? 'o:' + r.osm_id : 'd:' + r.id, item);
    });

    let osmError = false;
    try {
      const osm = await overpassNear(lat, lng, radius);
      osm.forEach((p) => {
        if (byKey.has('o:' + p.osmId)) return; // already in our DB (keeps its reviews)
        const d = haversineM(lat, lng, p.lat, p.lng);
        if (d > radius) return;
        byKey.set('o:' + p.osmId, {
          dbId: null, osmId: p.osmId, name: p.name, cuisine: p.cuisine, city: p.city,
          lat: p.lat, lng: p.lng, source: 'osm', reviewCount: 0, avgStars: 0, score: 0, grade: null, distanceM: Math.round(d),
        });
      });
    } catch (e) { osmError = true; console.warn('[overpass]', e.message); }

    const list = Array.from(byKey.values()).sort((a, b) => a.distanceM - b.distanceM).slice(0, 160);
    res.json({ places: list, osmError });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// Ensure an OSM place exists in our DB (so a review can attach to it).
app.post('/api/places/ensure', writeLimiter, async (req, res) => {
  const osmId = String(req.body.osmId || '').trim().slice(0, 240);
  const name = String(req.body.name || '').trim().slice(0, 120);
  const cuisine = String(req.body.cuisine || '').trim().slice(0, 60);
  const city = String(req.body.city || '').trim().slice(0, 80);
  const lat = parseFloat(req.body.lat), lng = parseFloat(req.body.lng);
  if (!PLACE_REF.test(osmId)) return res.status(400).json({ error: 'bad osmId' });
  const source = osmId.startsWith('g/') ? 'google' : 'osm';
  if (name.length < 2 || !isFinite(lat) || !isFinite(lng)) return res.status(400).json({ error: 'bad place' });
  try {
    const { rows } = await query(
      `INSERT INTO restaurants (name, cuisine, city, lat, lng, source, osm_id)
       VALUES ($1,$2,$3,$4,$5,$7,$6)
       ON CONFLICT (osm_id) WHERE osm_id IS NOT NULL
       DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [name, cuisine, city, lat, lng, osmId, source]);
    res.json({ ok: true, id: rows[0].id });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// Is this map place (OSM or Google id) already on the register? Lets search
// open its reviews instead of a blank card.
app.get('/api/places/ref', async (req, res) => {
  const osmId = String(req.query.osmId || '').trim();
  if (!PLACE_REF.test(osmId)) return res.status(400).json({ error: 'bad osmId' });
  try {
    const { rows } = await query("SELECT id FROM restaurants WHERE osm_id=$1 AND status='live'", [osmId]);
    if (!rows.length) return res.status(404).json({ error: 'not found' });
    res.json({ id: rows[0].id });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// Geocode search — find a restaurant name, area, or landmark (OSM Nominatim),
// biased to the current map area so results are local, not all-India.
const geoCache = new Map();
async function nominatim(q, viewbox) {
  const base = 'https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6&countrycodes=in&q=' + encodeURIComponent(q) + viewbox;
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), 8000);
  const r = await fetch(base, { headers: { 'User-Agent': 'FoodSafePro/1.0 (citizens food-safety project; contact via www.food-safe.in)', 'Accept': 'application/json', 'Accept-Language': 'en' }, signal: ctrl.signal });
  clearTimeout(to);
  if (!r.ok) throw new Error('geocode ' + r.status);
  return await r.json();
}
function mapNom(j) {
  return (j || []).map((x) => ({
    label: x.display_name, name: x.name || x.display_name.split(',')[0],
    lat: parseFloat(x.lat), lng: parseFloat(x.lon),
    osmType: x.osm_type, osmId: x.osm_id, type: x.type, cls: x.class || x.category || '',
    city: (x.address && (x.address.city || x.address.town || x.address.suburb || x.address.village || x.address.state_district)) || '',
  })).filter((x) => isFinite(x.lat) && isFinite(x.lng)).slice(0, 6);
}
app.get('/api/geocode', lookupLimiter, async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 120);
  if (q.length < 2) return res.json({ results: [] });
  const lat = parseFloat(req.query.lat), lng = parseFloat(req.query.lng);
  const hasView = isFinite(lat) && isFinite(lng);
  const key = q.toLowerCase() + (hasView ? '@' + lat.toFixed(2) + ',' + lng.toFixed(2) : '');
  const hit = geoCache.get(key);
  if (hit && Date.now() - hit.t < 10 * 60 * 1000) return res.json({ results: hit.v });
  try {
    let results = [];
    if (hasView) {
      const d = 0.25;
      const vb = '&viewbox=' + (lng - d) + ',' + (lat + d) + ',' + (lng + d) + ',' + (lat - d) + '&bounded=1';
      results = mapNom(await nominatim(q, vb));
    }
    if (!results.length) results = mapNom(await nominatim(q, '')); // fall back to all-India
    cacheSet(geoCache, key, results);
    res.json({ results });
  } catch (e) { console.warn('[geocode]', e.message); res.json({ results: [], error: true }); }
});

// Which state a restaurant is in, so the report form names the right food authority.
// It has its own limit, so moving the map around never uses up the lookup.
app.use(require('./src/where')(limit(60 * 1000, 20, 'Too many lookups. Wait a minute.'), cacheSet));

// =====================  KITCHENS (restaurant-facing)  =====================
// Find a kitchen on the register by name, for the QR trust-badge builder.
app.get('/api/search/restaurants', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 80);
  if (q.length < 2) return res.json({ results: [] });
  try {
    const { rows } = await query(`
      SELECT r.id, r.name, r.city, r.cuisine, COALESCE(a.cnt,0)::int cnt, COALESCE(a.avg,0)::float avg
      FROM restaurants r
      LEFT JOIN (SELECT restaurant_id, COUNT(*) cnt, AVG(stars) avg FROM reviews WHERE status='live' GROUP BY restaurant_id) a ON a.restaurant_id=r.id
      WHERE r.status='live' AND r.name ILIKE $1
      ORDER BY cnt DESC, r.name LIMIT 8`, ['%' + q.replace(/[%_\\]/g, (m) => '\\' + m) + '%']);
    res.json({ results: rows.map((x) => ({ id: x.id, name: x.name, city: x.city, cuisine: x.cuisine, reviewCount: x.cnt, score: Math.round(x.avg * 20), grade: x.cnt > 0 ? GRADE(x.avg) : null })) });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// Early-access requests from restaurants (pricing section).
const leadLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 8, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests — try again later.' } });
const PLANS = ['kitchen', 'chain', 'audit'];
app.post('/api/leads', leadLimiter, async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 80);
  const outlet = String(req.body.outlet || '').trim().slice(0, 120);
  const city = String(req.body.city || '').trim().slice(0, 80);
  const contact = String(req.body.contact || '').trim().slice(0, 120);
  const outlets = Math.max(1, Math.min(parseInt(req.body.outlets, 10) || 1, 5000));
  const plan = PLANS.includes(req.body.plan) ? req.body.plan : 'kitchen';
  if (name.length < 2) return res.status(400).json({ error: 'Enter your name.' });
  if (outlet.length < 2) return res.status(400).json({ error: 'Enter your restaurant or brand name.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) && !/^\+?[0-9 ()-]{8,18}$/.test(contact)) return res.status(400).json({ error: 'Enter a valid email or phone number.' });
  try {
    await query('INSERT INTO leads (name, outlet, city, contact, outlets, plan, ip_hash) VALUES ($1,$2,$3,$4,$5,$6,$7)', [name, outlet, city, contact, outlets, plan, clientHash(req)]);
    res.json({ ok: true });
    notifyLead({ name, outlet, city, contact, outlets, plan }); // don't hold up the visitor
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// A diner asks this kitchen to get a FoodSafe Pro verified audit.
// One per visitor per kitchen; every new one is emailed as a sales lead.
app.post('/api/restaurants/:id/nominate', writeLimiter, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!isFinite(id)) return res.status(400).json({ error: 'bad id' });
  const clientId = String(req.body.clientId || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  try {
    const r = await query("SELECT name, city, source, phone FROM restaurants WHERE id=$1 AND status='live'", [id]);
    if (!r.rows.length) return res.status(404).json({ error: 'not found' });
    // Google places: the diner's browser looked up the business phone/website from
    // Google Places. Keep the first one we get, for the founder's outreach.
    let phone = r.rows[0].phone;
    if (r.rows[0].source === 'google' && !phone) {
      const ph = String(req.body.phone || '').trim().slice(0, 30);
      const web = String(req.body.website || '').trim().slice(0, 300);
      if (/^\+?[0-9 ()-]{6,30}$/.test(ph)) {
        phone = ph;
        await query('UPDATE restaurants SET phone=$2, website=COALESCE(website,$3) WHERE id=$1 AND phone IS NULL', [id, ph, /^https?:\/\//i.test(web) ? web : null]);
      }
    }
    const ins = await query('INSERT INTO nominations (restaurant_id, ip_hash, client_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id', [id, clientHash(req), clientId]);
    const { rows } = await query('SELECT COUNT(*)::int c FROM nominations WHERE restaurant_id=$1', [id]);
    const count = rows[0].c;
    res.json({ ok: true, count, already: !ins.rows.length, waPhone: waDigits(phone) });
    if (ins.rows.length) {
      const k = r.rows[0];
      sendAlert('Audit nomination: ' + k.name + (k.city ? ' (' + k.city + ')' : '') + ' · ' + count + ' diner' + (count === 1 ? '' : 's'),
        [count + ' diner' + (count === 1 ? ' has' : 's have') + ' now asked ' + k.name + (k.city ? ', ' + k.city : '') + ' to get a FoodSafe Pro verified audit.', '',
          'Kitchen page: ' + PUBLIC_URL + '/r/' + id, (phone ? 'Phone (from Google Maps): ' + phone : ''), '', 'This is a warm lead: you can contact the restaurant and tell them diners are asking.'].join('\n'));
    }
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// Public trust page for one kitchen — the page a badge's QR code opens.
app.get('/r/:id', (req, res) => {
  if (!/^\d{1,9}$/.test(req.params.id)) return res.status(404).send('Not found');
  // Fill in the link-preview tags (WhatsApp, Instagram, X) with this kitchen's name and grade.
  const page = path.join(__dirname, 'public', 'kitchen.html');
  query("SELECT r.id, r.name, r.city, COUNT(v.id)::int cnt, COALESCE(AVG(v.stars),0)::float avg FROM restaurants r LEFT JOIN reviews v ON v.restaurant_id=r.id AND v.status='live' WHERE r.id=$1 AND r.status='live' GROUP BY r.id", [parseInt(req.params.id, 10)])
    .then(({ rows }) => {
      if (!rows.length) return res.sendFile(page);
      const k = rows[0], e = (x) => String(x).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
      const title = k.name + (k.city ? ', ' + k.city : '') + ' · FoodSafe Pro';
      const desc = k.cnt ? 'Community grade ' + GRADE(k.avg) + ' from ' + k.cnt + ' review' + (k.cnt === 1 ? '' : 's') + '. See the record, rate it yourself, and help push kitchens to higher standards.' : 'No hygiene ratings yet. Be the first to rate this kitchen and help push for higher standards.';
      const tags = '<meta property="og:title" content="' + e(title) + '">\n<meta property="og:description" content="' + e(desc) + '">\n<meta property="og:type" content="website">\n<meta property="og:url" content="' + PUBLIC_URL + '/r/' + k.id + '">\n<link rel="canonical" href="' + PUBLIC_URL + '/r/' + k.id + '">\n';
      fs.readFile(page, 'utf8', (err, html) => {
        if (err) return res.sendFile(page);
        res.type('html').send(html.replace(/<meta name="description"[^>]*>/, '<meta name="description" content="' + e(desc) + '">').replace('<title>', '<title>' + e(k.name) + ' · ').replace('</head>', tags + '</head>'));
      });
    })
    .catch(() => res.sendFile(page));
});

// =====================  ADMIN  =====================
// Compare secrets in constant time, so response timing does not leak them.
function sameSecret(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}
if (process.env.ADMIN_PASS && (process.env.ADMIN_PASS.length < 12 || process.env.ADMIN_PASS === 'change-me-please')) {
  console.warn('[admin] ADMIN_PASS is weak. Use a long random password (16+ characters).');
}
// Wrong-password attempts: 20 per 15 minutes per visitor, then locked out for the rest of the window.
const adminLoginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, skipSuccessfulRequests: true,
  message: 'Too many wrong passwords. Try again in 15 minutes.' });
function adminCheck(req, res, next) {
  const user = process.env.ADMIN_USER || 'admin';
  const pass = process.env.ADMIN_PASS || '';
  if (!pass) return res.status(503).send('Admin console disabled: set ADMIN_PASS.');
  res.set('Cache-Control', 'no-store');
  // Admin changes must come from our own admin page, not from another website
  // the admin happens to visit while logged in (cross-site request forgery).
  if (!['GET', 'HEAD'].includes(req.method)) {
    const site = req.get('sec-fetch-site');
    const origin = req.get('origin');
    const host = req.get('host');
    const sameOrigin = site ? site === 'same-origin' : (!origin || origin === req.protocol + '://' + host);
    if (!sameOrigin) return res.status(403).json({ error: 'cross-site request blocked' });
  }
  const hdr = req.headers.authorization || '';
  const [scheme, encoded] = hdr.split(' ');
  if (scheme === 'Basic' && encoded) {
    const decoded = Buffer.from(encoded, 'base64').toString();
    const i = decoded.indexOf(':');
    const u = i >= 0 ? decoded.slice(0, i) : decoded;
    const p = i >= 0 ? decoded.slice(i + 1) : '';
    if (sameSecret(u, user) & sameSecret(p, pass)) return next();
  }
  res.set('WWW-Authenticate', 'Basic realm="FoodSafe Pro Admin"');
  res.status(401).send('Authentication required.');
}
const adminAuth = [adminLoginLimiter, adminCheck];

// Every live outlet with aggregates, for the national map (public, read-only data).
async function nationalMapData() {
  const { rows } = await query(`
    SELECT r.id, r.name, r.city, r.lat, r.lng, r.source,
      COALESCE(a.cnt,0)::int AS review_count, COALESCE(a.avg,0)::float AS avg_stars
    FROM restaurants r
    LEFT JOIN (SELECT restaurant_id, COUNT(*) cnt, AVG(stars) avg FROM reviews WHERE status='live' GROUP BY restaurant_id) a ON a.restaurant_id=r.id
    WHERE r.status='live' ORDER BY review_count DESC;`);
  const outlets = rows.map((r) => ({
    id: r.id, name: r.name, city: r.city, lat: r.lat, lng: r.lng, source: r.source,
    reviewCount: r.review_count, avgStars: Number(r.avg_stars) || 0,
    score: Math.round((Number(r.avg_stars) || 0) * 20), grade: r.review_count > 0 ? GRADE(Number(r.avg_stars)) : null,
  }));
  const cityMap = {};
  for (const o of outlets) {
    const k = o.city || 'Unknown';
    if (!cityMap[k]) cityMap[k] = { city: k, outlets: 0, reviews: 0, starSum: 0 };
    cityMap[k].outlets++; cityMap[k].reviews += o.reviewCount; cityMap[k].starSum += o.avgStars * o.reviewCount;
  }
  const cities = Object.values(cityMap).map((c) => ({ city: c.city, outlets: c.outlets, reviews: c.reviews, avgScore: c.reviews ? Math.round((c.starSum / c.reviews) * 20) : 0 })).sort((a, b) => b.reviews - a.reviews);
  return { outlets, cities };
}

app.get('/api/admin/map', adminAuth, async (_req, res) => {
  try { res.json(await nationalMapData()); } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// Permanently delete the hidden launch samples. Keeps every real diner's rating
// or audit request, and the kitchen it belongs to.
app.post('/api/admin/clear-seed', adminAuth, async (_req, res) => {
  try {
    await query("DELETE FROM reviews WHERE status='sample'");
    const r = await query(`DELETE FROM restaurants r WHERE r.status='sample'
      AND NOT EXISTS (SELECT 1 FROM reviews v WHERE v.restaurant_id=r.id)
      AND NOT EXISTS (SELECT 1 FROM nominations n WHERE n.restaurant_id=r.id)`);
    res.json({ ok: true, deleted: r.rowCount });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// Moderation: recent + most-reported reviews first.
app.get('/api/admin/reviews', adminAuth, async (_req, res) => {
  try {
    const { rows } = await query(`
      SELECT rv.id, rv.stars, rv.comment, rv.flags, rv.author, rv.reports, rv.status, rv.created_at,
             r.name AS restaurant, r.city
      FROM reviews rv JOIN restaurants r ON r.id = rv.restaurant_id
      WHERE rv.status <> 'sample'
      ORDER BY (rv.reports > 0) DESC, rv.reports DESC, rv.created_at DESC
      LIMIT 100`);
    res.json({ reviews: rows.map((x) => ({ id: x.id, stars: x.stars, comment: x.comment, flags: x.flags, author: x.author, reports: x.reports, status: x.status, createdAt: x.created_at, restaurant: x.restaurant, city: x.city })) });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});
app.post('/api/admin/reviews/:id/hide', adminAuth, async (req, res) => {
  try { await query("UPDATE reviews SET status='hidden' WHERE id=$1", [parseInt(req.params.id, 10)]); res.json({ ok: true }); }
  catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});
app.post('/api/admin/reviews/:id/unhide', adminAuth, async (req, res) => {
  try { await query("UPDATE reviews SET status='live', reports=0 WHERE id=$1", [parseInt(req.params.id, 10)]); res.json({ ok: true }); }
  catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});
app.delete('/api/admin/reviews/:id', adminAuth, async (req, res) => {
  try { await query('DELETE FROM reviews WHERE id=$1', [parseInt(req.params.id, 10)]); res.json({ ok: true }); }
  catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

require('./src/audits')(app, adminAuth);
require('./src/trust')(app, adminAuth, PUBLIC_URL);

// Setup check for the admin: which service/environment/commit is running and
// whether the AI key arrived. Shows variable NAMES and value lengths only.
app.get('/api/admin/diag', adminAuth, (_req, res) => {
  const keyish = Object.keys(process.env).filter((k) => /ANTHROPIC|CLAUDE|RESEND|LEAD_/i.test(k))
    .map((k) => ({ name: JSON.stringify(k), valueLength: String(process.env[k] || '').length, trimmedLength: String(process.env[k] || '').trim().length }));
  res.json({
    service: process.env.RAILWAY_SERVICE_NAME || null,
    environment: process.env.RAILWAY_ENVIRONMENT_NAME || null,
    commit: (process.env.RAILWAY_GIT_COMMIT_SHA || '').slice(0, 7) || null,
    deployment: process.env.RAILWAY_DEPLOYMENT_ID || null,
    publicDomain: process.env.RAILWAY_PUBLIC_DOMAIN || null,
    variables: keyish,
  });
});

app.get('/api/admin/leads', adminAuth, async (_req, res) => {
  try {
    const { rows } = await query('SELECT id, name, outlet, city, contact, outlets, plan, created_at FROM leads ORDER BY created_at DESC LIMIT 200');
    res.json({ leads: rows.map((x) => ({ id: x.id, name: x.name, outlet: x.outlet, city: x.city, contact: x.contact, outlets: x.outlets, plan: x.plan, createdAt: x.created_at })) });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

app.get('/api/admin/nominations', adminAuth, async (_req, res) => {
  try {
    const { rows } = await query(`SELECT r.id, r.name, r.city, r.phone, r.website, COUNT(n.id)::int c, MAX(n.created_at) last
      FROM nominations n JOIN restaurants r ON r.id=n.restaurant_id GROUP BY r.id ORDER BY c DESC, last DESC LIMIT 200`);
    res.json({ nominations: rows.map((x) => ({ id: x.id, name: x.name, city: x.city, phone: x.phone || '', waPhone: waDigits(x.phone), website: x.website || '', count: x.c, last: x.last })) });
  } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); }
});

// Browser key for Google Maps (referrer-restricted in Google Cloud, so it is
// safe to send). An external script, because the CSP bans inline scripts.
// Empty key = the free OpenFreeMap map is used instead.
app.get('/maps-config.js', (_req, res) => {
  res.set('Content-Type', 'application/javascript; charset=utf-8');
  res.set('Cache-Control', 'no-cache');
  res.send('window.FS_GMAPS_KEY=' + JSON.stringify(GOOGLE_MAPS_API_KEY).replace(/</g, '\\u003c') + ';\nwindow.FS_FOCUS=' + JSON.stringify(require('./src/focus-area')).replace(/</g, '\\u003c') + ';\n');
});

app.get('/admin.html', (_req, res) => res.redirect('/admin'));
app.get('/admin', adminAuth, (_req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));

// ---- static (after routes) ----
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

// ---- boot ----
const PORT = process.env.PORT || 3000;
(async () => {
  try {
    await ensureSchema();
  } catch (e) {
    console.error('[boot] schema error (continuing):', e.message);
  }
  app.listen(PORT, () => console.log('[boot] FoodSafe Pro listening on :' + PORT));
})();
