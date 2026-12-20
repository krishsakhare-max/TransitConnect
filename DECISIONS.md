# Architectural & Implementation Decisions

1. **Incremental migration from TypeScript prototype to plain JavaScript monorepo**
   - Reused the existing curated Bengaluru (`transitData.ts`) and Ahmedabad (`cityData.ts`) transit networks by exporting them to `client/src/data/cities/bangalore.js` and `client/src/data/cities/ahmedabad.js`, adding `minutes` and `fare` fields to edges and `heatmapIntensity` to nodes.
   - Removed the old prototype `server.js` (JSON file store), `carpoolSeed.ts` (fake seeded riders), and root `.ts`/`.tsx` files so there is no fake data or TypeScript anywhere in the repository.

2. **GTFS partial `stop_times.txt` handling in `scripts/build-gtfs.js`**
   - The bundled `public/bmtc-gtfs/stop_times.txt` snapshot has 15,018 rows where many trips only have a single `stop_sequence = 1` entry. `scripts/build-gtfs.js` aggregates stop trip counts across all matching `stop_times` rows and groups partial-trip routes by `(route_id, direction_id)` so `client/public/data/bmtc-gtfs.json` still produces 534 stops and 120 route patterns, while flagging `isOutdatedFeed: true` (`feedDate: "2015-01-01"`).

3. **Concurrency & privacy in carpool**
   - `POST /api/carpool/:city` acquires `pg_advisory_xact_lock(hashtext('carpool-cap:' || userId))` inside the transaction before counting open future rides, preventing parallel requests from bypassing the 5-ride cap.
   - `POST /api/carpool/:city/:id/accept` locks the ride row with `SELECT ... FOR UPDATE` and validates existence/open status, non-driver, non-departed, duplicate join (before fullness), and remaining seats in order.
   - `riderEmail` is omitted from serialized ride DTOs unless `isMine || hasJoined`, and `acceptedBy` is populated only when `isMine`.

4. **Test rate-limit bypass option**
   - `createApp(pool, config, { disableRateLimit })` defaults to `false` (rate limits always active in dev/prod), while `server/test/api.test.js` passes `disableRateLimit: true` so the integration suite can register/login 15+ test accounts in one run without triggering the 20/15m auth limiter.

5. **RAPTOR Routing Engine & Pre-Indexed GTFS (`raptor.js`, `raptor.worker.js`, `build-gtfs.js`)**
   - Replaced Dijkstra with a 4-round **RAPTOR** engine (`client/src/lib/planner/raptor.js`) running inside a dedicated Web Worker (`raptor.worker.js`) so queries do not block the UI thread.
   - `scripts/build-gtfs.js` pre-indexes stops into a `0.008°` (~890 m) spatial grid, builds `stopRoutes`, sorts `trips` by departure minute, extracts `calendar.txt` weekday bitmasks, precomputes `transfers.txt` + `<300 m` footpath transfers, and indexes `fare_rules` / `fare_leg_rules` / `shapes.txt` (omitting `bmtc` raw 170 MB shapes and 144 MB `fare_rules` to keep every generated JSON well under 50 MB; `bmtc-gtfs.json` is ~27.55 MB and uses stage-based fare fallback).
   - **Constants**:
     - `nearbyRadiusM = 800` m, `footpathRadiusM = 300` m, `lastMileWalkMaxM = 1000` m
     - `walkSpeedKmh = 4.8`, `detourFactor = 1.3`
     - `minTransferBusMin = 3`, `minTransferMetroMin = 5`, `maxFirstWaitMin = 45`
     - `valueOfTime` profiles: `fastest = 5/min`, `cheapest = 0.5/min`, `least-walking = 2/min + 0.05/m`
     - Auto/Taxi rates: Auto `₹30 base + ₹15/km`, Taxi `₹50 base + ₹20/km`
   - **Known limitations**: Single-criteria RAPTOR per `value_of_time` profile (McRAPTOR Pareto-front tracking left as a TODO); BMTC bus fares use stage-based fallback rather than the 144 MB raw `fare_rules.txt`.
