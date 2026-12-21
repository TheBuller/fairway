# Fairway

Mobile-first golf GPS + scorecard (PWA). Vanilla JS, Vite, Leaflet. No backend: data stays on the device.

## Run
`npm install && npm run dev` (desktop), `npm test`, `npm run build`.
**Phone GPS needs HTTPS** (or localhost). Pushing to `main` deploys to GitHub Pages via `.github/workflows/pages.yml`
(enable Settings → Pages → Source: GitHub Actions). Open the URL on the phone, allow location, "Add to Home Screen".

## How it works
- **Course data**: OpenStreetMap (`golf=hole/green/tee/bunker/water_hazard`) fetched live from Overpass on the phone (Courses → find near me / search). Stored locally. Courses are data, so adding one needs no rebuild; you can also import a Fairway course JSON (`src/osm.js` `parseCourse` shows the shape).
- **Distances**: front/centre/back = ray from you through the green's centre, entering/leaving the green polygon. Hazards show near–far edge distances, only those ahead of you.
- **Hole detection**: nearest hole line, switching only after 3 consistent fixes and a 25 m margin. Manual prev/next turns auto off.
- **Battery**: high-accuracy GPS runs only while the Play tab is visible in the foreground.
- **Par** missing in OSM shows `?` and can be set by tapping it; totals vs par are shown as – while any played hole lacks par.

## Known limits (honest list)
- Coverage depends on OSM: many courses lack greens, hazards, par or numbered holes. The app says so rather than guessing.
- OSM pin/green data is static: no daily pin positions.
- Browsers can't track GPS with the screen locked, and no offline maps/tiles yet (app shell only is cached).
- Esri World Imagery tiles are fine for prototyping; check licensing before commercial use.
- Verified: unit tests (geometry, hole detection, OSM parsing, scoring) and a headless-Chromium run with mocked GPS. **Not verified: real phone GPS accuracy, live Overpass downloads, a real course.**

## Next
Offline tiles/courses, wake-lock option, Stableford/handicaps, shot tracking, shared rounds/leaderboards (needs a backend), a curated course data pipeline (OSM + survey/community edits).
