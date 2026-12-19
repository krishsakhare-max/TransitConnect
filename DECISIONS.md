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
