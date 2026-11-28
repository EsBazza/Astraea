Mission Replay (DSCOVR + Hubble) — Project Plan

A web app where you pick a NASA photo and see a 3D replay of how it was taken: the satellite model at its real position in space, what it was pointing at, and then the real photo.

DSCOVR / EPIC photographs Earth from the L1 point (1.5 million km away).
Hubble photographs deep space from low Earth orbit (~540 km up).

This file is the hand-off brief for Claude Code. Read all of it before writing code. Items marked VERIFY are things the author could not confirm from documentation; check them first and record the answers in docs/FINDINGS.md.

1. Goal and user flow
User picks a mission (DSCOVR or Hubble), then sees a gallery of photos.
User clicks a photo.
A Three.js scene shows:
Earth at the origin, rotated correctly for the photo's timestamp
The satellite model at its position at that time
A pointing indicator showing what the camera was aimed at
DSCOVR: a view cone toward Earth, plus the Sun and Moon directions
Hubble: a line from the satellite out to a point on a star-field sky (the target's RA/Dec)
The camera flies from an overview into the satellite's point of view.
The scene fades into the real photo, with a metadata overlay (time, target, position, instrument).
2. Scope

MVP: DSCOVR (EPIC) first, then Hubble. One photo at a time. Desktop browser first.

Out of scope for now: JWST and other satellites, live tracking, user accounts, a database.

Stretch: timeline slider, mobile layout, JWST (orbits L2; trajectory would come from NASA JPL Horizons, not TLEs), historical Hubble orbit accuracy.

3. Architecture: swappable missions

The core must not know about any specific satellite. Each mission is a module that implements the same interface:

js
// src/missions/<name>/index.js
export default {
  id: 'dscovr',
  label: 'DSCOVR (Earth)',
  listPhotos(date)        // -> [{ id, thumbUrl, imageUrl, timestamp, title }]
  getObservation(photoId) // -> {
                          //   timestamp,                 // UTC
                          //   satellitePosition: [x,y,z],// km, J2000 (Z-up)
                          //   pointing: { type: 'quaternion' | 'radec' | 'earth', ... },
                          //   extras: { sun, moon, centroid, instrument, target ... }
                          // }
  modelUrl,               // GLB, or null to use the built-in placeholder
}

The scene code takes an observation and renders it. Adding a mission = adding a folder. Do not put DSCOVR- or Hubble-specific logic in scene/.

4. Tech stack
Part	Choice
Build / dev server	Vite, vanilla JavaScript (TypeScript is fine if preferred)
3D	Three.js with GLTFLoader
Animation	GSAP (or Three tweening)
Orbits / time	satellite.js (SGP4 propagation from TLEs, gstime for Earth rotation)
Backend (small)	Node + Express, or Vercel serverless functions: proxies upstream APIs, hides the NASA key, caches responses
Hosting	Vercel
Assets	Earth texture from NASA Visible Earth (Blue Marble); star-field texture (any free equirectangular star map, check the license); spacecraft models, see section 8

Keep dependencies minimal. No UI framework in the MVP.

5. Data sources
5.1 DSCOVR / EPIC

Candidate endpoints (VERIFY each; paths have changed over the years):

List: https://epic.gsfc.nasa.gov/api/natural and /api/natural/date/YYYY-MM-DD
Via the NASA gateway: https://api.nasa.gov/EPIC/api/natural?api_key=KEY
Images: https://epic.gsfc.nasa.gov/archive/natural/YYYY/MM/DD/png/<image>.png

Fields expected per image (VERIFY names and units): image, date, caption, centroid_coordinates (lat/lon), dscovr_j2000_position (x,y,z km), lunar_j2000_position, sun_j2000_position, attitude_quaternions.

5.2 Hubble

Two sources:

MAST (STScI archive) for observation metadata: target name, sky coordinates (RA/Dec), instrument, filters, exposure time, observation time (often in MJD). Use the MAST API (or call astroquery.mast from a small Python service if easier). VERIFY the endpoint, query format and field names (expected: target_name, s_ra, s_dec, t_min, t_max, instrument_name, filters, obs_id).
Finished pictures: NASA Image and Video Library (https://images-api.nasa.gov, search for "Hubble") and APOD. Raw MAST exposures are not pretty; the famous images are processed composites. VERIFY how to match a pretty image to its MAST observation (by target name and date is the likely approach; an exact match may not exist).

Hubble orbit:

TLE source: CelesTrak, NORAD catalog number 20580. Example URL to VERIFY: https://celestrak.org/NORAD/elements/gp.php?CATNR=20580&FORMAT=tle
Propagate with satellite.js to get position at the observation time.
Known limitation: a TLE is only accurate near its own date (days to a couple of weeks). For old observations either (a) use historical TLEs (space-track.org needs a free account), or (b) show an approximate orbit and label it "approximate position" in the UI. Start with (b).
5.3 Keys and config

NASA_API_KEY in .env (server only). DEMO_KEY is fine for early testing but heavily rate-limited. Never ship keys to the browser. Provide .env.example.

6. Project structure
mission-replay/
  PLAN.md
  docs/FINDINGS.md          # answers to every VERIFY item
  docs/samples/             # saved example API responses
  .env.example
  server/                   # proxy + cache (or /api for Vercel functions)
  src/
    main.js
    missions/
      dscovr/               # index.js implements the mission interface
      hubble/
    scene/
      createScene.js        # renderer, camera, lights
      earth.js              # sphere, texture, sidereal rotation
      satellite.js          # model load, position, orientation
      pointing.js           # view cone (quaternion/earth) and sight line (radec)
      sky.js                # star-field sphere, RA/Dec marker
      sunMoon.js
      flyIn.js              # camera animation
    math/
      frames.js             # J2000 -> Three.js axis swap, quaternion + RA/Dec helpers
      frames.test.js
    ui/
      missionPicker.js
      gallery.js
      overlay.js            # metadata + photo reveal
  public/models/
  public/textures/
7. Coordinate and orientation notes
Source data is J2000, Z-up. Three.js is Y-up. Convert once, in math/frames.js, and nowhere else. Unit-test it.
J2000 does not rotate with Earth. Rotate the Earth mesh by the Greenwich sidereal angle at the photo's UTC time (satellite.js gstime).
RA/Dec to a direction (Hubble): direction = (cos(dec)·cos(ra), cos(dec)·sin(ra), sin(dec)) in J2000, then convert axes. RA/Dec in MAST are in degrees (VERIFY). The star-field texture must be oriented to the same frame; check by locating a known star (e.g. Polaris near the +Z pole direction before axis swap).
Quaternion convention (DSCOVR) is unknown: component order, active vs passive, reference frame. VERIFY from the docs; otherwise resolve empirically (see validation checks).
GLB body axes depend on the artist; inspect each model and apply a fixed correction rotation per model.
The EPIC camera boresight relative to the spacecraft body may need a fixed offset. VERIFY.
Scale: DSCOVR is ~235 Earth radii away; Hubble is only ~1.08 Earth radii from the center. Use a mission-specific scene scale and camera distance, draw the satellite model oversized, and label the UI "not to scale". Use tuned near/far planes or a logarithmic depth buffer.
Validation checks (do these before any polish)
DSCOVR: draw the cone from the quaternion across 5+ photos on different dates; its axis should hit Earth near the photo's centroid_coordinates. If not, try the plausible convention combinations and keep the one that matches all samples.
Hubble: compute the satellite position from the TLE for a recent date and verify the sub-satellite latitude and longitude are plausible (latitude within ±28.5°, the orbit inclination). For pointing, check that a well-known target (e.g. the Orion Nebula, M42) lands in the right place on the star field.
8. Spacecraft models
Catalog: https://science.nasa.gov/3d-resources/ (about 380 GLB models), mirrored at https://github.com/nasa/NASA-3D-Resources.
A DSCOVR model was not found in the catalog during planning. Models confirmed to exist there: Aura, GRACE, Advanced Composition Explorer (ACE, also an L1 spacecraft). VERIFY whether DSCOVR or Hubble Space Telescope models exist by searching the catalog.
Order of preference per mission: (1) the real model if it exists; (2) a close stand-in, labelled "representative model" in the UI; (3) a simple placeholder built in Three.js (box body, two solar panels, dish for DSCOVR; cylinder with two panels for Hubble).
Keep models under about 3 MB; decimate if needed. Check the license and credit NASA in the app footer.
9. Milestones

Each milestone ends with something runnable and a short commit.

M0 — Recon (no UI)

Call the EPIC, MAST, CelesTrak and NASA Image Library endpoints; save two sample responses per source in docs/samples/.
Fill in docs/FINDINGS.md: real endpoint paths, field names, units, quaternion convention if documented, whether DSCOVR and Hubble models exist, how Hubble pretty images can be matched to observations.
Acceptance: every VERIFY item has an answer or a stated "unknown, will test empirically".

M1 — Mission interface + DSCOVR gallery

Define the mission interface (section 3) and implement missions/dscovr.
Server proxy with simple in-memory cache; thumbnail gallery with a date picker.
Acceptance: choose a date, see photos; no API key visible in browser network calls.

M2 — DSCOVR space scene (positions only)

Earth with texture and sidereal rotation, Sun and Moon directions, the satellite as a marker at the recorded position.
Acceptance: the Earth centroid faces the satellite, and the satellite is on the sunlit side.

M3 — DSCOVR orientation + view cone

Load the model (or placeholder), apply frame conversion and quaternion, draw the cone, run the DSCOVR validation check.
Acceptance: the cone axis hits Earth within a few degrees of the centroid across 5+ photos.

M4 — Fly-in and photo reveal (DSCOVR end to end)

Camera animates from overview to the satellite's point of view, then cross-fades to the real photo with the overlay.
Acceptance: the full flow in section 1 works for any photo in the gallery.

M5 — Hubble mission module

Implement missions/hubble: observation list from MAST, matching finished images where possible, orbit from CelesTrak TLE via satellite.js, RA/Dec sight line on a star-field sky.
Add the mission picker UI; reuse the scene and fly-in code. If M5 requires changes to the scene code that break DSCOVR, fix the abstraction, not the mission.
Acceptance: pick a Hubble photo, see Hubble at an orbital position, a line to the correct place on the sky, then the photo. UI states clearly when the orbit position is approximate.

M6 — Polish (optional)

Timeline slider, labels, loading and error states, mobile layout, credits and licenses, deploy to Vercel.
10. Risks and fallbacks
Risk	Fallback
DSCOVR quaternion convention cannot be resolved	Point the satellite and cone at Earth's center, label it "approximate", keep the real centroid lat/lon in the overlay
No DSCOVR / Hubble model in the catalog	Stand-in model or built-in placeholder (section 8)
Hubble observation time not available or ambiguous	Use the middle of the exposure window; if missing, use the image's published date and label the position approximate
Old Hubble orbit data unavailable	Approximate orbit, labelled as such; later, historical TLEs from space-track.org
Cannot match a pretty Hubble image to a MAST observation	Show the NASA Image Library picture with its date and target name only, and let the sight line use the target's coordinates looked up by name
EPIC / MAST servers slow, or CORS blocks	Route everything through the proxy; cache images and responses
Scale makes the scene unreadable	Non-linear distance compression, with a "not to scale" label
11. Working agreements for Claude Code
Do M0 first and report findings before building anything else.
Keep coordinate conversion in one module with tests.
Keep mission-specific code out of scene/.
Do not commit API keys; provide .env.example.
After each milestone, give a 3-line summary: what works, what was verified, what is still uncertain.
If a VERIFY item cannot be answered from documentation, say so and propose an empirical test instead of guessing silently.
12. Definition of done (MVP)

A deployed page where a user picks DSCOVR or Hubble, chooses any listed photo, and sees the replay: the satellite at its position (labelled approximate where it is), a correct pointing indicator, ending on the real image, with no API key exposed to the browser.