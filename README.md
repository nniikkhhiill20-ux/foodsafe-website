# FoodSafe Pro 🛡️

**A citizens' food-safety movement for India.** Take the pledge, rate the kitchens near you on a live map, and build a public, community-powered record of who's safe to eat from — with an administrator's all-India national view.

> Independent concept / citizens' initiative. Not affiliated with, endorsed by, or connected to the FSSAI, any government body, or any delivery platform.

---

## What's inside

| Feature | Where |
|---|---|
| Pledge with a **live global counter** + WhatsApp / X / copy sharing | `/` (pledge section) |
| **Map of kitchens within ~3 km**, colour-coded by community grade | `/` (rate section) |
| **Rate + review** a kitchen (stars, hygiene flags, comment) | `/` (review panel) |
| **Add a kitchen** anywhere by dropping a pin (crowdsourced) | `/` (add a kitchen) |
| Live **national stats** (reviews, outlets, avg score, cities) | `/` (national section) |
| Password-protected **all-India admin map** + city leaderboard + early-access requests | `/admin` |
| **Hygiene Rating readiness self-audit**: 23 items, photo evidence with quality checks, risk score, fingerprinted printable report | `/` (`#audit`) |
| **QR trust badge** builder + public kitchen page | `/` (`#badge`), `/r/:id` |
| **How we work**: who pays, community grade vs Verified, the 23-point checklist, right of reply | `/how-we-work` |
| **Restaurant replies and disputes**, held until the admin checks the sender | `/r/:id`, `/admin` |
| **Optional bill photo** on a review, private and deleted once checked | `/diners`, `/admin` |
| **Starting-area goal** (change it in `src/focus-area.js`) | `/`, `/diners` |
| Pricing (on request) + **pricing request form** for kitchens | `/` (`#pricing`) |

## Stack

- **Node + Express** API and static server
- **PostgreSQL** — geo "within N km" via the haversine formula over `lat`/`lng` (no PostGIS extension needed, so it deploys clean on Railway)
- **Leaflet** maps on an **OpenFreeMap** vector basemap (MapLibre GL, vendored in `public/vendor/`). Browsers without WebGL get the pins on a plain background. OSM's own tile servers are not used: their usage policy blocks embedding them in apps.
- Restaurant data near the diner: **OpenStreetMap** via Overpass, merged with the register
- Auto-migrates the schema and seeds sample data on first boot

---

## Deploy to Railway (fastest path)

1. Push this repo to GitHub (already done if you're reading this there).
2. On [railway.app](https://railway.app): **New Project → Deploy from GitHub repo** → pick this repo.
3. In the project, **New → Database → Add PostgreSQL**. Railway injects `DATABASE_URL` automatically.
4. Open the web service → **Variables** and set:
   - `ADMIN_USER` — admin login (e.g. `admin`)
   - `ADMIN_PASS` — a strong password (protects `/admin`)
   - `ANTHROPIC_API_KEY` — optional; turns on the AI photo check in the self-audit (Claude reads each evidence photo)
   - `SEED_ON_START` — `true` for the first deploy (seeds sample restaurants), then you can set it to `false`
5. Deploy. Railway runs `npm install` then `npm start`; the app creates its tables and seeds data on boot.
6. Under **Settings → Networking**, generate a public domain. Visit it — the movement is live.

Health check: `GET /healthz` (configured in `railway.json`).

## Run locally

```bash
npm install
cp .env.example .env      # then edit DATABASE_URL + ADMIN_PASS
npm run migrate           # optional — boot does this automatically
npm run seed              # optional — boot seeds if the DB is empty
npm start                 # http://localhost:3000
```

You need a local PostgreSQL 14+ running and its URL in `DATABASE_URL`.
`npm run seed -- --force` re-seeds even if data exists.

## Environment variables

| Var | Purpose | Default |
|---|---|---|
| `DATABASE_URL` | Postgres connection string | — (required) |
| `DATABASE_SSL` | force SSL for external Postgres | `false` |
| `SEED_ON_START` | seed sample data on empty DB | `true` |
| `ADMIN_USER` / `ADMIN_PASS` | protect `/admin` and `/api/admin/*` | `admin` / (unset ⇒ admin disabled) |
| `ANTHROPIC_API_KEY` | AI photo check for self-audit evidence (Claude Haiku by default; set `PHOTO_CHECK_MODEL` to change) | unset ⇒ browser-only photo checks |
| `RESEND_API_KEY` | email a notification for each pricing request (resend.com, free tier) | unset ⇒ no emails |
| `LEAD_NOTIFY_EMAIL` | where pricing-request emails go (comma-separate several) | unset ⇒ no emails |
| `LEAD_FROM_EMAIL` | sender, once you verify a domain on Resend | `FoodSafe Pro <onboarding@resend.dev>` |
| `PORT` | listen port | `3000` (Railway sets this) |

## API

- `GET /api/restaurants/near?lat=&lng=&radius=` — nearby outlets + aggregates
- `GET /api/restaurants/:id` — detail + recent reviews + flag tallies
- `POST /api/restaurants/:id/reviews` — `{ stars, comment, flags[], author, clientId }`; one per place per browser every 30 days
- `POST /api/reviews/:id/bill` — `{ clientId, image }`, JPEG data URL, private
- `POST /api/reviews/:id/response` — `{ kind: reply|dispute, message, name, role, contact }`
- `GET /api/focus` — starting area, goal and places rated so far
- `POST /api/restaurants` — add a kitchen `{ name, cuisine, city, address, lat, lng }`
- `GET|POST /api/pledge` — read / add to the global pledge count
- `GET /api/stats` — live national totals
- `GET /api/search/restaurants?q=` — find a kitchen on the register by name
- `POST /api/leads` — early-access request `{ name, outlet, city, outlets, contact, plan }`
- `GET /api/admin/map` — all outlets + city rollups *(basic auth)*
- `GET /api/admin/leads` — early-access requests *(basic auth)*

## Notes on going live for real

- **Moderation**: reviews are public and rate-limited, with a `status` column so abusive entries can be hidden. Before a real launch, add a report button, an admin hide/delete UI, and duplicate/spam controls.
- **Defamation risk**: community grades name real businesses. Show aggregates (not lone 1-stars), keep an audit trail (`ip_hash`, timestamps), and have a takedown process.
- **Accredited grades**: the "official audit" layer (agencies → portable score) can sit alongside community ratings later — the schema leaves room for it.

## Attribution

🤖 Built with [Claude Code](https://claude.com/claude-code)
