# TransitConnect

TransitConnect is a full-stack plain JavaScript web application that helps commuters in **Bengaluru** and **Ahmedabad** plan multimodal **Metro + BRTS + Bus + Walking** trips, compare **Auto/Taxi** alternatives, view busy-hub heatmaps and live alerts, and share carpool rides—backed by real accounts and PostgreSQL persistence.

The architecture is city-agnostic and can be expanded to additional cities by adding a city config and GTFS feeds.

---

## Features

- **Multimodal RAPTOR Routing (Web Worker):** Plans Metro, Janmarg BRTS, AMTS/BMTC Bus, and Walking legs using real GTFS schedules, calendars, transfers, and fare tables. Compares **Fastest**, **Cheapest**, and **Least walking** options.
- **Honest Last-Mile & Off-Hours Handling:**
  - If transit does not reach your exact destination, routes you to the optimal drop-off stop and adds a walking or metered auto/taxi leg.
  - Refines walk, auto, and taxi legs with real street-network distances via **OSRM** (with automatic `haversine * 1.35` fallback offline).
  - Automatically applies a **+25% night fare surcharge** between `23:00` and `05:00`.
  - When public transport is closed for the night, shows **Auto now** and **Taxi now** directly alongside a `"Service starts at HH:MM"` notice and a 9:00 am preview option.
  - Excludes live transit options that are strictly slower and more expensive than taking a direct auto.
- **Location Search & Map Pinning:** Autocomplete across transit stops, city landmarks/areas, and **OpenStreetMap/Overpass POIs** (`fetch:pois`), plus **Nominatim** (or Google Places if `VITE_GOOGLE_MAPS_API_KEY` is set), live GPS location, and interactive map pin drop with reverse geocoding.
- **Interactive Leaflet Map:** Street & Satellite layers, zoom-dependent stop clustering, optional trip-density heatmap, route polylines, and carpool ride markers.
- **Routes, Alerts & Saved Routes:** Compact line-grouped timetables, severity-sorted transit alerts with line following, and PostgreSQL-persisted saved routes (up to 50 per user/city).
- **Offline PWA Support:** Service Worker (`client/public/sw.js`) caches the app shell, GTFS data, and your last planned route per city.
- **Carpool Board & Safety Mode:** Post rides and view open rides on the map. Driver contact emails remain private until a rider joins; in production (`CARPOOL_JOIN_ENABLED=false`), new ride registrations are paused while safety verification is finalized.

---

## Architecture

```text
Browser (React 18 + Vite + Leaflet + RAPTOR Web Worker + Service Worker)
   │
   ├── Dev:  Vite dev server (:5173) proxies /api/* -> Express (:8787)
   └── Prod: Vercel (client/dist + /api/:path* rewrite)
                │
                ▼
         Express 4 API on Render (Docker)
         (zod, bcryptjs, JWT HttpOnly cookie, helmet, rate-limit, pino)
                │
                ▼
         PostgreSQL 14+ (pg driver, advisory-locked SQL migrations)
```

---

## Repository Layout

```text
transit-connect/
├── package.json                 # npm workspaces (client, server) + root scripts
├── Dockerfile                   # Multi-stage production build (serves API + client)
├── docker-compose.yml           # Local PostgreSQL 16 + optional app container
├── render.yaml                  # Render Blueprint (Postgres + Docker web service)
├── scripts/
│   ├── fetch-gtfs.js            # Downloads latest GTFS ZIP feeds
│   ├── build-gtfs.js            # Compiles GTFS CSVs into compact spatial/RAPTOR JSON
│   └── fetch-pois.js            # Fetches city landmarks & POIs from Overpass/OSM
├── client/
│   ├── vercel.json              # Vercel SPA rewrite + /api/* proxy to Render
│   ├── public/
│   │   ├── sw.js                # Offline service worker
│   │   └── data/                # Pre-indexed GTFS & POI JSON bundles
│   └── src/
│       ├── App.jsx
│       ├── api/client.js        # Fetch wrapper + typed ApiError + endpoint helpers
│       ├── hooks/               # useSession, useCarpool, useSavedRoutes, useStoredState
│       ├── components/          # Auth, Planner, Map, Alerts, Carpool, SavedRoutes, Layout
│       ├── data/cities/         # bangalore.js, ahmedabad.js
│       └── lib/planner/         # raptor.js, raptor.worker.js, geocode.js, preferences.js, matching.js
└── server/
    ├── migrations/001_init.sql  # users, carpool_requests, carpool_acceptances, saved_routes
    ├── test/api.test.js         # Vitest + Supertest integration suite (real Postgres)
    └── src/
        ├── index.js, app.js, config.js, db.js, migrate.js, auth.js, errors.js, schemas.js
        └── routes/              # auth.js, carpool.js, savedRoutes.js, alerts.js
```

---

## Local Setup

### Prerequisites
- **Node.js 20+**
- **PostgreSQL 14+** (or Docker Desktop)

### Steps
1. **Start PostgreSQL** (via Docker):
   ```bash
   docker compose up -d postgres
   ```
2. **Configure environment**:
   ```bash
   cp server/.env.example server/.env
   # Set DATABASE_URL and a strong 32+ character JWT_SECRET
   ```
3. **Install dependencies**:
   ```bash
   npm install
   ```
4. *(Optional)* **Refresh GTFS & POI data**:
   ```bash
   npm run fetch:gtfs
   npm run fetch:pois
   ```
   *(Prebuilt JSON bundles are already included in `client/public/data/` for immediate local dev.)*
5. **Start development servers** (Express on `:8787`, Vite on `:5173`):
   ```bash
   npm run dev
   ```

---

## NPM Scripts

| Command                | Description                                                          |
| ---------------------- | -------------------------------------------------------------------- |
| `npm run dev`          | Run Express server and Vite client concurrently                      |
| `npm run dev:server`   | Run Express server in watch mode                                     |
| `npm run dev:client`   | Run Vite dev server                                                  |
| `npm run fetch:gtfs`   | Download latest GTFS ZIPs and run `build:gtfs`                       |
| `npm run build:gtfs`   | Compile raw GTFS feeds into `client/public/data/*.json`              |
| `npm run fetch:pois`   | Fetch city landmarks/POIs into `client/public/data/*-pois.json`      |
| `npm run build`        | Build GTFS JSON and production Vite client                           |
| `npm start`            | Start production Express server                                      |
| `npm run migrate`      | Run pending SQL migrations                                           |
| `npm run lint`         | Run ESLint (flat config) across all workspaces                       |
| `npm run format:check` | Verify Prettier formatting                                           |
| `npm run test:client`  | Run Vitest + React Testing Library client tests                      |
| `npm run test:server`  | Run Vitest + Supertest server integration tests (requires Postgres)  |
| `npm test`             | Run both client and server test suites                               |

---

## Environment Variables

### Server (`server/.env` / Render)

| Variable               | Required | Default       | Description                                                     |
| ---------------------- | -------- | ------------- | --------------------------------------------------------------- |
| `DATABASE_URL`         | Yes      | —             | PostgreSQL connection string                                    |
| `JWT_SECRET`           | Yes      | —             | HS256 signing secret (minimum 32 characters)                    |
| `NODE_ENV`             | No       | `development` | `development`, `test`, or `production`                          |
| `PORT`                 | No       | `8787`        | HTTP server port                                                |
| `CORS_ORIGINS`         | No       | `""`          | Comma-separated allowed origins (e.g. your Vercel URL)          |
| `DATABASE_SSL`         | No       | `false`       | Enable TLS for Postgres (`true` on Render)                      |
| `CSP_MODE`             | No       | `enforce`     | `enforce`, `report-only`, or `off`                              |
| `STATIC_DIR`           | No       | `""`          | Path to built client (`client/dist` in Docker)                  |
| `LOG_LEVEL`            | No       | `info`        | Pino log level                                                  |
| `MIGRATE_ON_START`     | No       | `true`        | Run SQL migrations automatically on boot                        |
| `CARPOOL_JOIN_ENABLED` | No       | `false` (prod)| Allow joining carpool rides (`true` in dev/test, `false` prod)  |
| `ADMIN_EMAIL`          | No       | `""`          | Email permitted to access `GET /api/admin/stats`                |

### Client (Optional, Vite / Vercel)

| Variable                    | Required | Description                                                        |
| --------------------------- | -------- | ------------------------------------------------------------------ |
| `VITE_GOOGLE_MAPS_API_KEY`  | No       | Enables Google Places autocomplete; falls back to Nominatim if unset |

---

## API Reference

All endpoints live under `/api`. JSON bodies are capped at 20 KB. Errors return `{ error: { code, message, details? } }`.

| Method   | Path                              | Auth    | Description                                                     |
| -------- | --------------------------------- | ------- | --------------------------------------------------------------- |
| `GET`    | `/api/health`                     | Public  | DB connectivity check (`200` / `503`)                           |
| `POST`   | `/api/auth/register`              | Public  | Register user (checks disposable/MX domain), set session cookie |
| `POST`   | `/api/auth/login`                 | Public  | Sign in, set `tc_session` cookie                                |
| `POST`   | `/api/auth/logout`                | Public  | Clear `tc_session` cookie (`204`)                               |
| `GET`    | `/api/auth/me`                    | Session | Return current authenticated user                               |
| `GET`    | `/api/alerts/:city`               | Session | Return transit service alerts for `bangalore` or `ahmedabad`    |
| `GET`    | `/api/carpool/:city`              | Session | List open rides (newest first, max 100)                         |
| `POST`   | `/api/carpool/:city`              | Session | Create ride (max 5 open future rides/user via advisory lock)    |
| `POST`   | `/api/carpool/:city/:id/accept`   | Session | Join ride (`SELECT ... FOR UPDATE`; `403` when paused)          |
| `DELETE` | `/api/carpool/:city/:id/accept`   | Session | Leave ride (idempotent)                                         |
| `DELETE` | `/api/carpool/:city/:id`          | Session | Cancel own ride (`status = 'cancelled'`)                        |
| `GET`    | `/api/saved-routes/:city`         | Session | List user's saved routes (newest-used first)                    |
| `POST`   | `/api/saved-routes/:city`         | Session | Upsert saved route (cap 50 per user/city)                       |
| `POST`   | `/api/saved-routes/:city/:id/use` | Session | Update `last_used_at`                                           |
| `DELETE` | `/api/saved-routes/:city/:id`     | Session | Delete saved route                                              |
| `GET`    | `/api/admin/stats`                | Admin   | User counts, recent signups, saved route & carpool totals       |

---

## Deployment

### Option A: Vercel (Frontend) + Render (Backend & PostgreSQL)
1. **Deploy Backend on Render:**
   - Create a Blueprint from `render.yaml` (provisions `transit-connect-db` and the `transit-connect` Docker web service).
   - Set `CORS_ORIGINS` to your Vercel URL (e.g. `https://your-app.vercel.app`) and optionally `ADMIN_EMAIL` to your email.
2. **Deploy Frontend on Vercel:**
   - Import the repo with **Root Directory** set to `client` (Framework: `Vite`, Build: `npm run build`, Output: `dist`).
   - Update `client/vercel.json` so `/api/:path*` rewrites to `https://<your-render-service>.onrender.com/api/:path*` before the SPA fallback `/(.*) -> /index.html`.

### Option B: Single-Container Docker / Render
```bash
docker compose --profile app up --build
```
Serves both `/api/*` and the built `client/dist` SPA from a single Node process on port `8787`.

---

## Data Sources & Known Limitations

- **BMTC (Bengaluru Bus) GTFS:** Community-maintained static GTFS from [Vonter/bmtc-gtfs](https://github.com/Vonter/bmtc-gtfs).
- **Namma Metro (BMRCL) GTFS:** Static GTFS from [Vonter/bmrcl-gtfs](https://github.com/Vonter/bmrcl-gtfs).
- **Ahmedabad AMTS + Janmarg BRTS GTFS:** Static GTFS from [croyla/amd-gtfs](https://github.com/croyla/amd-gtfs) (Mobility Database `mdb-3131`).
- **Ahmedabad Metro (GMRC) GTFS:** GTFS feed from [reclaimchennai/India_GTFS](https://github.com/reclaimchennai/India_GTFS) and [Gujarat Metro Rail](https://www.gujaratmetrorail.com/project-overview/).
- **POIs & Street Distances:** OpenStreetMap via Overpass API, Nominatim geocoding, and OSRM routing.
- **Real-time GTFS-RT:** Live vehicle positions for BMTC/BMRCL require IUDX/DULT developer registration; no anonymous public GTFS-RT feed is available.
- **Fares:** Transit fares use GTFS fare tables (where available) with a `1.3x` adjustment multiplier; auto/taxi estimates use configurable metered base + per-km rates and a `+25%` night surcharge (`23:00–05:00`).

---

## Security & Reliability

- **Password & Session Security:** `bcryptjs` (cost 12), constant-time dummy hash check on unknown login emails, `HttpOnly` `SameSite=Lax` (`Secure` in production) JWT cookies, and per-request user re-validation against PostgreSQL.
- **Email Validation:** Registration rejects known disposable/test domains and verifies DNS `MX` records via `dns.resolveMx`.
- **Hardening:** Helmet CSP, Origin-header CSRF validation on mutating `/api` requests, 20 KB body limit, IP rate limiting (`20 / 15m` on `/api/auth`, `300 / 1m` on `/api`), redacted Pino JSON logs, and graceful `SIGTERM`/`SIGINT` shutdown.
- **Concurrency Safety:** `pg_advisory_xact_lock` for per-user carpool limits and `SELECT ... FOR UPDATE` transactions for seat capacity.

---

## Expanding to More Cities

1. Add a city configuration module in `client/src/data/cities/<city>.js` and export it in `client/src/data/cities/index.js`.
2. Add the city's GTFS feed(s) to `scripts/build-gtfs.js` and `scripts/fetch-gtfs.js` (and `scripts/fetch-pois.js` for landmarks).
3. Add the city ID to the PostgreSQL `CHECK` constraint (new migration in `server/migrations/`) and `cityParamSchema` in `server/src/schemas.js`.
