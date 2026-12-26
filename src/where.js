'use strict';
// GET /api/where?lat=&lng= -> which Indian state a restaurant is in, plus its
// district and street address. The report form uses it to show the right food
// authority. Location decides, never the city name: names repeat across states.
const express = require('express');

// Keys are the codes used in public/authorities.js. Older names and ISO codes
// that OpenStreetMap still uses for a few states are mapped to the same key.
const ISO = { OR: 'OD', CT: 'CG', UT: 'UK', TG: 'TS', DN: 'DH', DD: 'DH' };
const CODES = new Set(['AN', 'AP', 'AR', 'AS', 'BR', 'CH', 'CG', 'DH', 'DL', 'GA', 'GJ', 'HR', 'HP', 'JK', 'JH', 'KA', 'KL', 'LA', 'LD', 'MP', 'MH', 'MN', 'ML', 'MZ', 'NL', 'OD', 'PY', 'PB', 'RJ', 'SK', 'TN', 'TS', 'TR', 'UP', 'UK', 'WB']);

function stateCode(iso) {
  const m = /^IN-([A-Z]{2})$/.exec(String(iso || ''));
  if (!m) return '';
  const code = ISO[m[1]] || m[1];
  return CODES.has(code) ? code : '';
}

function fromNominatim(j) {
  const a = (j && j.address) || {};
  const town = a.city || a.town || a.village || a.municipality || '';
  const parts = [a.road, a.neighbourhood, a.suburb, town, a.postcode].filter(Boolean);
  return {
    code: a.country_code === 'in' ? stateCode(a['ISO3166-2-lvl4']) : '',
    district: String(a.state_district || a.county || '').replace(/ district$/i, '').slice(0, 80),
    address: [...new Set(parts)].join(', ').slice(0, 200),
  };
}

async function reverse(lat, lng) {
  const r = await fetch('https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=18&lat=' + lat + '&lon=' + lng, {
    headers: { 'User-Agent': 'FoodSafePro/1.0 (citizens food-safety project; contact via www.food-safe.in)', Accept: 'application/json', 'Accept-Language': 'en' },
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error('reverse ' + r.status);
  return fromNominatim(await r.json());
}

module.exports = function whereRouter(limiter, cacheSet) {
  const router = express.Router(), cache = new Map();
  router.get('/api/where', limiter, async (req, res) => {
    const lat = parseFloat(req.query.lat), lng = parseFloat(req.query.lng);
    if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return res.status(400).json({ error: 'lat and lng are required' });
    const key = lat.toFixed(4) + ',' + lng.toFixed(4), hit = cache.get(key);
    if (hit && Date.now() - hit.t < 24 * 60 * 60 * 1000) return res.json(hit.v);
    try {
      const v = await reverse(lat, lng);
      cacheSet(cache, key, v);
      res.json(v);
    } catch (e) { console.warn('[where]', e.message); res.status(502).json({ error: 'Could not look up the state.' }); }
  });
  return router;
};
module.exports.fromNominatim = fromNominatim;
