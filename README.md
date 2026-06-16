# TransitConnect

TransitConnect is a React + TypeScript frontend for multi-city public-transport discovery. It gives commuters a fast-login entry point, visualizes high-demand transit hubs on a city heatmap, and suggests the quickest metro + bus chain between a start point and a destination.

## What is included

- Login screen with name and email capture
- City chooser for Bengaluru or Ahmedabad
- Mobility dashboard with a transit heatmap for the selected city
- Route planner with start and destination search
- Carpool request tab that publishes ride offers onto the map
- Timed journey steps with transfer suggestions
- Seeded metro + bus corridor datasets designed for future live-data integration
- Small Node backend for shared carpool and saved-route storage
- Vercel-friendly Vite setup

## Tech stack

- React
- TypeScript
- Vite
- HTML + CSS

## Data notes

This MVP uses curated static snapshots so the frontend stays deployable without a backend. The structure is intentionally shaped so you can replace the seeded city datasets with live feeds later and replace `carpoolSeed.ts` with a real backend feed when you want true multi-user sharing.

The repo now also includes a lightweight local backend at `server.js`. It stores shared
carpool requests and saved routes in `.data/transit-backend.json` and exposes:

- `GET /api/health`
- `GET /api/carpool/:cityId`
- `POST /api/carpool/:cityId`
- `POST /api/carpool/:cityId/:requestId/accept`
- `GET /api/saved-routes/:cityId`
- `POST /api/saved-routes/:cityId`
- `POST /api/saved-routes/:cityId/:routeId/use`

Reference sources used while shaping the datasets and integration plan:

- GMRC Ahmedabad Metro project overview:
  [gujaratmetrorail.com/project-overview](https://www.gujaratmetrorail.com/project-overview/)
- GMRC Ahmedabad Metro route PDF:
  [gujaratmetrorail.com Route PDF](https://www.gujaratmetrorail.com/ahmedabad/wp-content/uploads/RoutInfo/Route.pdf)
- Ahmedabad Janmarg BRTS planner:
  [ahmedabadbrts.org/plan](https://www.ahmedabadbrts.org/plan/)
- Ahmedabad AMTS route summary:
  [ahmedabadcity.in/AMTS.aspx](https://www.ahmedabadcity.in/AMTS.aspx)
- Open Ahmedabad community data platform:
  [openahmedabad.github.io](https://openahmedabad.github.io/)
- Open-source Namma Metro station geometry reference for Bengaluru:
  [geohacker/namma-metro](https://github.com/geohacker/namma-metro)
- BMTC GTFS-style open-source reference for Bengaluru:
  [Vonter/bmtc-gtfs](https://github.com/Vonter/bmtc-gtfs)
- Vercel guide for deploying Vite apps:
  [vercel.com/guides/deploying-vite-with-vercel](https://vercel.com/guides/deploying-vite-with-vercel)

## Run locally

1. Install Node.js with npm if they are not already available.
2. Install dependencies:

```bash
npm install
```

3. Start the dev server:

```bash
npm run dev
```

4. In a second terminal, start the backend:

```bash
npm run server
```

5. Build for production:

```bash
npm run build
```

## Google Maps search suggestions

To enable Google Maps place autocomplete and text search in the planner, create a local
`.env` file in the project root and add:

```bash
VITE_GOOGLE_MAPS_API_KEY=your_google_maps_api_key_here
VITE_API_BASE_URL=http://localhost:8787
```

You can copy `.env.example` as a starting point. The app uses this key only in the browser
to load Google Places suggestions and to resolve free-text locations like societies,
landmarks, and addresses.

## Deploy to Vercel

1. Push this folder to GitHub.
2. Import the repository in Vercel.
3. Vercel will auto-detect the Vite project.
4. Use these build settings if prompted:

```text
Framework Preset: Vite
Build Command: npm run build
Output Directory: dist
Install Command: npm install
```

## Upgrade path for a production version

1. Add a geocoder so users can type any city address, not just known hubs.
2. Move data fetching into Vercel Functions or another backend to ingest GTFS or GTFS-RT feeds.
3. Replace the seeded transit graphs with full live schedule data.
4. Add live service alerts, fare estimates, and accessibility filters.
