# TransitConnect

TransitConnect is a full-stack plain JavaScript web application that helps commuters in **Bengaluru** and **Ahmedabad** plan multimodal metro + bus + walking trips and share carpool rides with real accounts and PostgreSQL persistence.

## Architecture

```text
Browser (React 18 + Vite + Leaflet + Service Worker)
   │
   ├── Dev: Vite proxy (/api -> http://localhost:8787)
   └── Prod: Express 4 serves both /api/* and client/dist
          │
          ▼
   Express 4 API (zod, bcryptjs, JWT HttpOnly cookie, helmet, rate-limit, pino)
          │
          ▼
   PostgreSQL 14+ (pg driver, advisory-locked SQL migrations)
```

## Local Setup

1. **Prerequisites**: Node.js 20+, PostgreSQL 14+ (or Docker Compose).
2. **Start PostgreSQL** (via Docker):
   ```bash
   docker compose up -d postgres
   ```
3. **Configure environment**:
   ```bash
   cp server/.env.example server/.env
   # Set a strong 32+ char JWT_SECRET and your DATABASE_URL
   ```
4. **Install dependencies & build GTFS data**:
   ```bash
   npm install
   npm run build:gtfs
   ```
5. **Run in development** (starts Express backend on `:8787` and Vite client on `:5173`):
   ```bash
   npm run dev
   ```

## Scripts

| Command                | Description                                                             |
| ---------------------- | ----------------------------------------------------------------------- |
| `npm run dev`          | Run server and client concurrently                                      |
| `npm run build:gtfs`   | Build `client/public/data/bmtc-gtfs.json` from `public/bmtc-gtfs/*.txt` |
| `npm run build`        | Build GTFS JSON and production Vite client                              |
| `npm start`            | Start production Express server                                         |
| `npm run migrate`      | Run pending SQL migrations                                              |
| `npm run lint`         | Run ESLint (flat config) across all workspaces                          |
| `npm run format:check` | Verify Prettier formatting                                              |
| `npm run test:client`  | Run Vitest + React Testing Library client tests                         |
| `npm run test:server`  | Run Vitest + Supertest server tests (requires Postgres)                 |

## Environment Variables

| Variable           | Required | Default       | Description                                    |
| ------------------ | -------- | ------------- | ---------------------------------------------- |
| `DATABASE_URL`     | Yes      | —             | PostgreSQL connection string                   |
| `JWT_SECRET`       | Yes      | —             | HS256 signing secret (min 32 chars)            |
| `NODE_ENV`         | No       | `development` | `development`, `test`, or `production`         |
| `PORT`             | No       | `8787`        | HTTP server port                               |
| `CORS_ORIGINS`     | No       | `""`          | Comma-separated allowed cross-origins          |
| `DATABASE_SSL`     | No       | `false`       | Enable TLS for Postgres (`true` on Render)     |
| `CSP_MODE`         | No       | `enforce`     | `enforce`, `report-only`, or `off`             |
| `STATIC_DIR`       | No       | `""`          | Path to built client (`client/dist` in Docker) |
| `LOG_LEVEL`        | No       | `info`        | Pino log level                                 |
| `MIGRATE_ON_START` | No       | `true`        | Run SQL migrations automatically on boot       |

## API Endpoints

| Method   | Path                              | Auth    | Description                                   |
| -------- | --------------------------------- | ------- | --------------------------------------------- |
| `GET`    | `/api/health`                     | Public  | DB connectivity check (`200` / `503`)         |
| `POST`   | `/api/auth/register`              | Public  | Register user, set `tc_session` cookie        |
| `POST`   | `/api/auth/login`                 | Public  | Sign in, set `tc_session` cookie              |
| `POST`   | `/api/auth/logout`                | Public  | Clear `tc_session` cookie (`204`)             |
| `GET`    | `/api/auth/me`                    | Session | Return current user                           |
| `GET`    | `/api/carpool/:city`              | Session | List open rides (`bangalore` / `ahmedabad`)   |
| `POST`   | `/api/carpool/:city`              | Session | Create ride (max 5 open future rides/user)    |
| `POST`   | `/api/carpool/:city/:id/accept`   | Session | Join ride (`SELECT ... FOR UPDATE` seat lock) |
| `DELETE` | `/api/carpool/:city/:id/accept`   | Session | Leave ride (idempotent)                       |
| `DELETE` | `/api/carpool/:city/:id`          | Session | Cancel own ride                               |
| `GET`    | `/api/saved-routes/:city`         | Session | List user's saved routes                      |
| `POST`   | `/api/saved-routes/:city`         | Session | Upsert saved route (cap 50/city)              |
| `POST`   | `/api/saved-routes/:city/:id/use` | Session | Touch `last_used_at`                          |
| `DELETE` | `/api/saved-routes/:city/:id`     | Session | Delete saved route                            |

## Deploy (Docker / Render)

- **Docker Compose**:
  ```bash
  docker compose --profile app up --build
  ```
- **Render**: Import `render.yaml` as a Render Blueprint; it provisions `transit-connect-db` (Postgres) and the Docker web service with `JWT_SECRET` auto-generated and `DATABASE_URL` wired.

## Data Sources & Known Limitations

- **BMTC (Bengaluru Bus) GTFS**: Live-maintained static GTFS (`2026-12-04` to `2027-12-04`, 9,979 stops / 8,548 patterns) from `https://github.com/Vonter/bmtc-gtfs`.
- **Namma Metro (BMRCL) GTFS**: Official/community GTFS (`2026-12-05` to `2027-12-05`, 182 stops / 21 patterns) from `https://github.com/Vonter/bmrcl-gtfs`.
- **Ahmedabad AMTS + Janmarg BRTS GTFS**: Automated static GTFS (`2026-09-30` to `2027-03-29`, 3,203 stops / 974 patterns) from `https://github.com/croyla/amd-gtfs` (Mobility Database `mdb-3131`).
- **Ahmedabad Metro (GMRC) GTFS**: GTFS feed (`gujarat/ahmedabad/metro.zip`) from `https://github.com/reclaimchennai/India_GTFS`, alongside official corridor references from `https://www.gujaratmetrorail.com/project-overview/`.
- **Real-time (GTFS-RT)**: BMTC and BMRCL stream live telemetry through India Urban Data Exchange (IUDX) / DULT, which requires agency/developer registration; there is no anonymous public GTFS-RT endpoint.
- Run `npm run fetch:gtfs` at any time to download the latest GTFS ZIPs and rebuild `client/public/data/*.json`.

## Security Notes

- Passwords hashed with `bcryptjs` (cost 12); login timing equalized with a dummy hash for unknown emails.
- `tc_session` cookie is `HttpOnly`, `SameSite=Lax`, `Secure` in production; JWTs are verified and re-checked against `users` on every request.
- Helmet CSP, Origin-header CSRF defence on mutating `/api` routes, 20 KB JSON body cap, and IP rate limiting (`20 / 15m` on `/api/auth`, `300 / 1m` on `/api`).
