# Mission Replay v2 — Improvement Plan

Follows the MVP (`PLAN.md`, milestones M0–M6, all done). Facts below were checked on 2026-11-28; anything unconfirmed is marked **VERIFY**.

## Goals, in order
1. **Real clouds on the 3D Earth (DSCOVR):** project the EPIC photo onto the globe, so the fade into the photo is seamless.
2. **Hubble sky zoom:** fly from catalog stars into a real sky-survey image, then into the Hubble picture sitting at its true place on the sky.
3. **Exact historical Hubble orbits:** historical TLEs from Space-Track, which retire most "approximate" labels.
4. **Smaller items:**
   - Notable DSCOVR photos (the Moon crossing Earth).
   - More Hubble images, plus a search box.
   - City lights and better materials.
   - Faster first load.
   - A Share button.
   - Deploy.

## Facts gathered for this plan
| Item | Finding |
|---|---|
| CDS hips2fits | `https://alasky.cds.unistra.fr/hips-image-services/hips2fits?hips=CDS/P/DSS2/color&width=..&height=..&fov=<deg>&projection=TAN&coordsys=icrs&ra=..&dec=..&format=jpg` → 200, `Access-Control-Allow-Origin: *`, about 33 KB for 512² at 1°. Usable as a WebGL texture directly. Data credit: DSS2 / CDS. |
| NASA Image Library assets | `images-assets.nasa.gov` sends **no CORS headers**. Fine for `<img>`, but a WebGL texture needs a proxy: a new allow-listed `/api/nasa-image`. |
| EPIC images | Already served through `/api/epic-image` (same origin), so they work as textures with no change. |
| Night lights / clouds | three.js r170 ships `earth_lights_2048.png` (735 KB) and `earth_clouds_1024.png` (260 KB), MIT repo, derived from NASA. |
| Space-Track history | `.../basicspacedata/query/class/gp_history/NORAD_CAT_ID/20580/EPOCH/<from>--<to>/format/tle` → **401 without login**, as expected. Needs a free account. **VERIFY:** the user agreement's limits on redistributing TLEs, and the API rate limits, before shipping any TLEs inside the app. |

---

## A. Project the EPIC photo onto the globe (DSCOVR)

**Idea:** we know DSCOVR's position and its pointing to about 0.01°. So for any point on Earth that faces DSCOVR, we can compute exactly where it lands in the photo and sample that pixel.

### Shader (`src/scene/earth.js`)
- Switch the Earth material to a `MeshPhongMaterial` patched with `onBeforeCompile`, which keeps Three's lighting and log-depth. Add the uniforms:
  - `photoTex`
  - `photoViewProj` (mat4)
  - `satPosWorld` (vec3)
  - `photoBlend` (0–1)
  - `limbSoftness`
- The vertex shader passes the world position.
- The fragment shader:
  1. Projects the world position with `photoViewProj` to get uv.
  2. Gets a visibility weight from `dot(normal, normalize(satPos − p))`: zero on the far side, with a soft ramp near the limb.
  3. Mixes the photo color over the Blue Marble albedo.
- **Lighting:** the photo already contains sunlight, so on the photo-covered area use mostly unlit color: `mix(lit, photoColor, weight)`. This avoids double shading.

### Camera matrix (generic, in `pointing.js` / `frames.js`)
- The matrix is a "photo camera" placed at the satellite position, looking along the boresight, with up = celestial north (EPIC images are north-up), and fov = `extras.fovDeg`.
- **Calibration step:** the nominal 0.62° FOV may differ slightly from the true plate scale.
  - Measure the Earth disk in a few EPIC images: threshold against black and fit a circle (radius and center, in pixels).
  - Compare with the predicted disk from Earth's angular radius.
  - Store the resulting `photoScale` and any center offset in the DSCOVR mission (`extras.photoCalibration`), and document it in FINDINGS.
  - Script: `scripts/calibrate-epic.mjs`, run on about 10 images across the years.

### Mission-agnostic wiring
- The observation gains an optional `extras.surfacePhoto = { url, fovDeg, calibration }`.
- The scene loads it with `TextureLoader`. While it loads, show Blue Marble and fade the photo in (`photoBlend` 0→1, about 0.6 s).
- Hubble does not set this field.

### UX
- The fly-in now ends on an Earth that already shows the real clouds, and the cross-fade is barely visible.
- In **Explore**, orbiting shows the real clouds on the hemisphere DSCOVR saw, fading to Blue Marble at the edges.
- The **day slider** becomes a real-cloud time-lapse. Preload the next and previous photos' textures for smooth scrubbing (up to 3 cached textures of about 256 KB each).
- Add a toggle **"Photo on globe"** in the toolbar (default on).

### Acceptance
- At the POV, the absolute difference between the render and the photo is visually negligible. Add a debug view `?debug=1&diff=1` that shows the render minus the photo.
- The limb looks soft: no hard seam where the photo ends.
- Scrubbing 20 photos stays responsive (no texture leaks; dispose old textures).

### Risks
- **Plate-scale or center offset:** mitigated by the calibration script.
- **Time residual:** the 0.45° error between filename time and centroid rotates the clouds slightly against the coastlines, which only matters off-POV. Acceptable, and documented.

---

## B. Hubble sky zoom

### Data per target (`targets.js`)
- `fovDeg`: the angular width of the Hubble picture.
- `rotationDeg`: position angle of the picture (north-up = 0).
- Starting values come from release notes or by eye. Then align with an alignment tool (below).
- **VERIFY** each value; label them "approximate framing" in code comments.

### Sky layers (`src/scene/sky.js`, generic)
1. **Catalog stars** (existing).
2. **Survey patch:** a hips2fits DSS2 color cutout centered on RA/Dec, about 3× the picture's FOV (1–2° typical), 1024² jpg. Drawn as a textured quad on the sky sphere using a TAN (gnomonic) projection, which matches hips2fits' `projection=TAN`. Edges feathered with a radial alpha.
3. **Hubble picture:** a textured quad at the same center with `fovDeg` and `rotationDeg`. The texture comes through the new `/api/nasa-image` proxy. Edges feathered.

### Placement math
Add `skyPatchBasis(ra, dec, rotationDeg)` to `frames.js`, returning east/north unit vectors in Three space. The quad corners are `center ± east·tan(w/2) ± north·tan(h/2)`, normalized to the sky radius.
- Unit test: north matches increasing Dec.
- Unit test: east matches increasing RA on the sky (east is to the left when viewed from inside the sphere).

### Fly-in
The final segment narrows the FOV in steps:
- 40° (stars)
- about 3× the picture FOV (the survey patch fills the frame)
- about 1.1× the picture FOV (the Hubble picture fills the frame)

Then a short hold and the overlay. With this ending, the overlay could even be skipped.

### Observation fields
`extras.skyLayers = [{ kind: 'survey', url, fovDeg }, { kind: 'image', url, fovDeg, rotationDeg }]`. The scene renders whatever it is given; this stays mission-agnostic.

### New API
`api/nasa-image.js`:
- Allow-lists the path regex `^image/[A-Za-z0-9_.\-%]+/[A-Za-z0-9_.\-%]+~(thumb|small|medium|large|orig)\.jpg$` on `images-assets.nasa.gov`.
- Streams the image, caches it, and sets long `Cache-Control`.

### Dev tool
At `?debug=1`, an **alignment mode** shows sliders for fovDeg and rotationDeg on the current target and prints the values to paste into `targets.js`.

### Acceptance
- For M42, Crab, M51 and Sombrero: the Hubble picture visibly lines up with the DSS structures underneath (by eye, using the alignment tool).
- The survey patch sits on the right catalog stars, which checks hips2fits orientation against our frames.

---

## C. Exact historical Hubble orbits (Space-Track)

### Approach: pre-resolve, no runtime secret
`scripts/fetch-hst-tles.mjs`:
- Logs in with `SPACETRACK_USER` and `SPACETRACK_PASS` from `.env` (local only).
- For each curated observation time `t`, queries `gp_history` for NORAD 20580 with EPOCH in `[t − 3 d, t + 3 d]`.
- Picks the TLE closest to `t`.
- Writes it into `observations.json` (`tle: { line1, line2, epoch }`).
- Respects the rate limits: one bulk query per target, with a pause between targets.

### Runtime
The Hubble module prefers the historical TLE when `|t − epoch| ≤ 3 d`. It propagates exactly and drops the approximate note. Otherwise it falls back to the current logic.

### Gating
- Before writing TLEs into the repo or the deployed app, **VERIFY** the Space-Track user agreement on redistributing data.
- If redistribution is not allowed, keep the fetched TLEs out of git (`.gitignore`). Instead, ship only derived positions (the satellite's xyz at time `t`), which is likely acceptable. Ask the user before deciding.

### Acceptance
- Curated targets show no "approximate position" note.
- The altitude matches the epoch (about 540–600 km in the 1990s–2000s versus 468 km now).
- Unit test: each stored TLE propagates to a latitude within ±28.6°.

### Needs from the user
A Space-Track account. The user runs the script once, or gives the credentials for a local `.env`.

---

## D. Smaller items

### D1. Notable DSCOVR photos (the Moon crossing Earth)
- `scripts/find-epic-transits.mjs` scans `/api/natural/date/*` for all dates (about 3,700 requests; concurrency 4; about 15–20 min; resumable via a checkpoint file).
- **Transit test:** compute the angle from DSCOVR between the Moon and Earth's center. It is a transit when that angle is below Earth's angular radius plus the Moon's.
- Writes `public/data/epic-notable.json` with the date, image name and a "transit depth".
- **UI:** a "Notable" chip row in the DSCOVR panel (Moon transits) that jumps to that date and photo. The scene already draws the Moon at its true size and position, so the transit shows in 3D.
- **Acceptance:** finds the known 2015-07-16 transit (**VERIFY** the date against NASA's release) and the 2016 ones.

### D2. More Hubble images and a search box
- Grow the curated list to about 40, using the same `curate`/`resolve` scripts.
- **Search box** (Hubble tab):
  - Queries the Image Library (`q=hubble <text>`).
  - For each result, the user resolves the target name via `/api/mast?op=lookup` (the box offers the result's title or keywords as the name).
  - Gets the observation time with the live MAST query, showing "Looking up Hubble's archive… (can take ~30 s)" and a cancel button.
  - Caches resolved items in `localStorage` (only as a convenience).
- **Acceptance:** search "Crab" → pick a non-curated result → replay works, or fails gracefully with a clear message.

### D3. City lights and materials
- Use the `earth_lights_2048.png` emissive map on the night side: `emissive × smoothstep(0.1, −0.2, dot(n, sunDir))`.
- **Not** on the projected-photo area: EPIC only sees the day side anyway.
- Spacecraft: a mild envMap boost; leave the model's own materials.

### D4. Faster first load
- Dynamically import the scene (`import('./scene/createScene.js')`) after the gallery renders. three.js plus GSAP then load in parallel with the thumbnails.
- `manualChunks` in Vite splits three from the app.
- Preload `dscovr.glb` and `earth.jpg` with `<link rel=preload>` once a photo is hovered.
- **Acceptance:** the gallery is visible before three.js finishes loading. The main chunk is under 60 KB gzipped (three goes into its own chunk).

### D5. Share
- A "Share" button in the card: Web Share API when available, else copy the URL.
- The URL already encodes mission, date and photo.

### D6. Deploy
- `vercel` preview, then `vercel --prod`, with **user confirmation**.
- **Smoke test** against the preview URL: the API endpoints (EPIC, MAST, TLE, nasa-image) and one replay per mission, using the headless browser script.

---

## Status
- **V1 done** (2026-11-28): `api/nasa-image`, `skyPatchBasis`, `photoTangent`, with tests.
- **V2 done** (2026-11-28):
  - The EPIC photo is projected on the globe; the disk is measured per image at runtime instead of by a calibration script.
  - "Photo on globe" toggle, neighbor prefetch for the day slider, `?diff=1` debug view.
- **V3 done** (2026-11-28):
  - Pictures switched to ESA/Hubble, whose published registration replaced the hand-tuned fovDeg/rotationDeg and the planned alignment sliders. The debug view keeps a "Picture opacity" slider to verify alignment.
  - Staged zoom: survey, then the picture, rolled to the picture's up direction.
  - The replay ends in the sky with the details card.
- **V4 done** (2026-11-28):
  - Full EPIC scan: one Moon crossing day (2021-02-11), shown as a "Moon crossings" chip; the Moon's disc is masked out of the projected photo.
  - City lights on the night side.
- **V5 done** (2026-11-28):
  - 25 curated pictures, all registered.
  - Search across all ESA/Hubble pictures, with live registration, live MAST lookup and the local orbit history.
  - New **Hubble archive** tab: any science observation of a field, replayed at its exact time and pointing, ending on its HLA preview when one exists.
- **V7 done** (2026-11-28):
  - Main bundle 19.5 KB gzip; three.js and the scene in their own chunks, satellite.js and the debug panel loaded on demand.
  - Share button (Web Share, or copy link).
  - Deploy (D6) still on hold by decision.
- **Finishing pass** (2026-11-28):
  - Cached survey proxy, plus prefetch on hover.
  - Elapsed-time counter on slow archive searches.
  - Wider Moon-limb feather; the remaining edge is EPIC's real colour fringe.
  - Only open item: deploy, on hold by decision. Space-Track redistribution terms must be confirmed before any public deploy.
- **V6 done early** (2026-11-28): Space-Track history fetched once, all 17 targets on historical element sets, local-only.

- **Maintenance** (2026-12-20): Vite 8 and Vitest 5, tests for every `/api` function, and `api/nasa-image` removed (unused since V3 switched to ESA/Hubble pictures).

## Order and milestones
| # | Milestone | Depends on |
|---|---|---|
| V1 | `api/nasa-image` proxy + `skyPatchBasis` and photo-camera math with tests | — |
| V2 | **A:** EPIC calibration script → globe projection shader → slider preloading → toggle | V1 (math) |
| V3 | **B:** survey patch + Hubble picture on the sky + staged-zoom fly-in + alignment tool + values for curated targets | V1 |
| V4 | **D1** Moon transits, **D3** lights | V2 |
| V5 | **D2** more targets + search | V3 |
| V6 | **C** Space-Track (after the user provides an account and the terms are checked) | V5 |
| V7 | **D4** perf, **D5** share, **D6** deploy (with confirmation) | all |

Each milestone ends with: unit tests passing, headless-browser screenshots of both missions, a local commit, and the 3-line summary.

## Verification (whole project)
- `npm test`: frames, photo camera, sky patch basis, transit math, TLE propagation.
- **Headless screenshots** (existing puppeteer setup in the scratchpad):
  - The DSCOVR POV frame versus the photo (diff view).
  - Hubble at 3 zoom stages.
  - Mobile layout.
- **Network check:** no secrets in browser requests. Space-Track is never called from the browser or the deployed functions.

## Decisions (2026-11-28)
1. **Space-Track:** the user will create an account and run the fetch script locally. Check the terms first; if redistribution is restricted, ship only derived positions.
2. **Hubble ending:** end in the 3D sky with the picture in place and slide in the details panel. No fade to a flat photo for Hubble (DSCOVR keeps its photo cross-fade).
3. **Deploy:** **not for now.** Keep it local; the user wants to keep improving it first. D6 is on hold until they ask.
