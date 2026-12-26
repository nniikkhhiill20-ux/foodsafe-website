'use strict';
const { pool } = require('./db');

// Plain-Postgres schema. Geo "within N km" is done with the haversine
// formula over lat/lng columns (see server.js), so no PostGIS extension
// is required — this keeps Railway deploys friction-free. A bounding-box
// index on (lat, lng) keeps the scan cheap.
const SQL = `
CREATE TABLE IF NOT EXISTS restaurants (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  cuisine     TEXT NOT NULL DEFAULT '',
  address     TEXT NOT NULL DEFAULT '',
  city        TEXT NOT NULL DEFAULT '',
  lat         DOUBLE PRECISION NOT NULL,
  lng         DOUBLE PRECISION NOT NULL,
  fssai       TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'live',   -- live | hidden (moderation)
  source      TEXT NOT NULL DEFAULT 'seed',   -- seed | community
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS osm_id TEXT;
-- business phone/website, filled from Google Places when a diner asks for an audit
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS website TEXT;
CREATE INDEX IF NOT EXISTS idx_rest_latlng ON restaurants (lat, lng);
CREATE INDEX IF NOT EXISTS idx_rest_city   ON restaurants (city);
CREATE UNIQUE INDEX IF NOT EXISTS idx_rest_osm ON restaurants (osm_id) WHERE osm_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS reviews (
  id            SERIAL PRIMARY KEY,
  restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  stars         SMALLINT NOT NULL CHECK (stars BETWEEN 1 AND 5),
  comment       TEXT NOT NULL DEFAULT '',
  flags         TEXT[] NOT NULL DEFAULT '{}',
  author        TEXT NOT NULL DEFAULT 'Anonymous',
  ip_hash       TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'live',   -- live | hidden
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS client_id TEXT NOT NULL DEFAULT '';
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS reports INT NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_rev_rest ON reviews (restaurant_id);
CREATE INDEX IF NOT EXISTS idx_rev_created ON reviews (created_at);
CREATE INDEX IF NOT EXISTS idx_rev_client ON reviews (client_id);

-- Optional bill photo: '' none | pending | confirmed | rejected. The photo is
-- private and its row is deleted once the admin decides.
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS bill_status TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS review_bills (
  review_id   INTEGER PRIMARY KEY REFERENCES reviews(id) ON DELETE CASCADE,
  image       BYTEA NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A restaurant's reply to, or dispute of, a review. Held until the admin decides.
CREATE TABLE IF NOT EXISTS review_responses (
  id          SERIAL PRIMARY KEY,
  review_id   INTEGER NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('reply','dispute')),
  message     TEXT NOT NULL,
  name        TEXT NOT NULL,
  role        TEXT NOT NULL,
  contact     TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'pending',   -- pending | accepted | rejected
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_responses_review ON review_responses (review_id);

-- One report per visitor per review, so one person cannot hide a review alone.
CREATE TABLE IF NOT EXISTS review_reports (
  review_id   INTEGER NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  ip_hash     TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (review_id, ip_hash)
);

CREATE TABLE IF NOT EXISTS pledges (
  id          SERIAL PRIMARY KEY,
  token       TEXT UNIQUE NOT NULL,
  name        TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE pledges ADD COLUMN IF NOT EXISTS name TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS leads (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  outlet      TEXT NOT NULL,
  city        TEXT NOT NULL DEFAULT '',
  contact     TEXT NOT NULL,
  outlets     INT NOT NULL DEFAULT 1,
  plan        TEXT NOT NULL DEFAULT 'kitchen',
  ip_hash     TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- "Get this kitchen verified" nominations from diners: one per visitor per
-- kitchen. Each one is also emailed to the founder as a sales lead.
CREATE TABLE IF NOT EXISTS nominations (
  id            SERIAL PRIMARY KEY,
  restaurant_id INT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  ip_hash       TEXT NOT NULL DEFAULT '',
  client_id     TEXT NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS nominations_once ON nominations (restaurant_id, ip_hash);

-- Self-audit evidence photos. Saved when uploaded, grouped by the browser's
-- draft id; linked to an audit when the owner generates the report.
CREATE TABLE IF NOT EXISTS audit_photos (
  id          SERIAL PRIMARY KEY,
  draft_id    TEXT NOT NULL,
  item_id     TEXT NOT NULL,
  image       BYTEA NOT NULL,
  mime        TEXT NOT NULL DEFAULT 'image/jpeg',
  taken_at    TIMESTAMPTZ,
  ai_verdict  TEXT,
  ai_reason   TEXT NOT NULL DEFAULT '',
  ai_text     JSONB NOT NULL DEFAULT '[]',
  ip_hash     TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_aphoto_draft ON audit_photos (draft_id);

-- Self-audit reports (self-declared until a verifier visits).
CREATE TABLE IF NOT EXISTS audits (
  id          SERIAL PRIMARY KEY,
  report_id   TEXT UNIQUE NOT NULL,
  draft_id    TEXT NOT NULL,
  outlet      TEXT NOT NULL,
  licence     TEXT NOT NULL DEFAULT '',
  audited_by  TEXT NOT NULL DEFAULT '',
  answers     JSONB NOT NULL DEFAULT '{}',
  notes       JSONB NOT NULL DEFAULT '{}',
  evidence    JSONB NOT NULL DEFAULT '{}',
  score       INT NOT NULL,
  risk        TEXT NOT NULL,
  fingerprint TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'self-declared',
  client_id   TEXT NOT NULL DEFAULT '',
  ip_hash     TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE audits ADD COLUMN IF NOT EXISTS prior_audit JSONB NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS idx_audits_created ON audits (created_at);

-- Diner tags were rewritten (Dec 2026) around what a diner can see. The
-- illustrative launch data (seed restaurants) is moved to the new tags and
-- wording; reviews from real diners keep exactly what they chose.
UPDATE reviews v SET flags = ARRAY(
    SELECT DISTINCT CASE f WHEN 'Clean kitchen' THEN 'Clean tables & cutlery' WHEN 'Fresh food' THEN 'Served hot & fresh'
      WHEN 'Great packaging' THEN 'Sealed, clean packaging' WHEN 'Stale / spoiled' THEN 'Tasted stale or off'
      WHEN 'Pest seen' THEN 'Pests in dining area' WHEN 'Reused oil' THEN 'Tasted stale or off' ELSE f END
    FROM unnest(v.flags) f WHERE f <> 'Overpriced')
  FROM restaurants r
  WHERE r.id = v.restaurant_id AND r.source = 'seed'
    AND v.flags && ARRAY['Clean kitchen','Fresh food','Great packaging','Reused oil','Stale / spoiled','Pest seen','Overpriced']::text[];
UPDATE reviews v SET comment = CASE v.comment
    WHEN 'Kitchen looked spotless when I picked up.' THEN 'Tables and plates were spotless.'
    WHEN 'Saw hygiene issues near the prep area.' THEN 'Tables were sticky and the plates looked unwashed.'
    WHEN 'Oil smelled reused.' THEN 'Food was lukewarm and tasted old.'
    WHEN 'Spotted pests near the storage.' THEN 'Saw a cockroach near our table.' END
  FROM restaurants r
  WHERE r.id = v.restaurant_id AND r.source = 'seed'
    AND v.comment IN ('Kitchen looked spotless when I picked up.', 'Saw hygiene issues near the prep area.', 'Oil smelled reused.', 'Spotted pests near the storage.');
`;

async function ensureSchema() {
  await pool.query(SQL);
  console.log('[migrate] schema ensured');
}

// Allow running standalone: `npm run migrate`
if (require.main === module) {
  ensureSchema()
    .then(() => pool.end())
    .then(() => process.exit(0))
    .catch((e) => {
      console.error('[migrate] failed', e);
      process.exit(1);
    });
}

module.exports = { ensureSchema };
