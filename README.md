# Mission Replay

Pick a NASA photo and watch a 3D replay of how it was taken. The app shows the spacecraft at its real position, aimed the way it really pointed, with the real Sun, Moon and stars. The camera then flies into the instrument's point of view and cross-fades to the real image.

- **Earth** (DSCOVR / EPIC): the planet from the L1 point, about 1.5 million km away. Every EPIC photo since 2015 is available, by date.
  - The photo is projected onto the 3D globe, and the day slider becomes a real-cloud time-lapse.
  - Moon crossings are flagged.
- **Hubble**: 44 curated ESA/Hubble pictures, or search all of them. Each zooms from a sky survey into the picture at its true place on the sky.
- **Webb**: 33 curated ESA/Webb pictures, or search all of them, starting at Earth and travelling out to where Webb was, about 1.5 million km away.
  - Its position is the tracked one from NASA/JPL Horizons, and its sunshield faces the Sun as it has to.
  - A searched picture is looked up when you open it. If that takes more than a few seconds, the picture is shown on the sky first and its replay follows.
  - Where Hubble photographed the same object, "Compare with Hubble" puts both pictures on the sky with a divider to drag.
- **Hubble archive**: type a target to list Hubble Legacy Archive images of it, then replay any one at its exact time and pointing.
- **Planets**: the Sun, Moon and planets through a telescope from any place and time.
  - Positions, phases, sizes, spin axes, Saturn's rings and Jupiter's moons are computed for that moment.
  - The Sun ends on the real SDO image nearest that time.
  - Scroll to change magnification.
- **Live**: where Hubble is right now (updating every second), its ground track, and its next passes over a place, with whether each one is visible to the naked eye.
- **Quiz**: see a Hubble picture, find it on the sky, and score by how many degrees off your guess was.

Everywhere:
- **Tap the sky** (in Free look or a telescope view) to identify a star, planet or the target, and search the Hubble archive there.
- **Orbit scrubber** (Free look on a Hubble picture): drag Hubble along its orbit around the exposure and see when Earth blocks the target.
- **Earth**: Compare drags a divider between the 3D model and the real photo; ▶ plays the day as a time-lapse on the globe.

See `PLAN.md` for the brief and `docs/FINDINGS.md` for everything verified about the data, frames and conventions.

## Run

```sh
npm install
npm run dev        # http://localhost:5173  (the /api functions run inside Vite)
npm test           # frame math, missions, and the /api functions against saved samples (offline)
npm run build      # static build in dist/
```

Useful URLs:
- `?mission=dscovr&date=2024-01-19&photo=epic_1b_20240119002713`
- `?mission=hubble&photo=pillars`
- `?mission=webb&photo=pillars`
- `&debug=1` adds the pointing validation readout, including "Validate 5 dates"

No API key is needed. `.env.example` lists `NASA_API_KEY` only for an optional api.nasa.gov fallback.

## Deploy (Vercel)

`vercel.json` is included. `api/*.js` deploy as serverless functions and `dist/` as static files. Run `vercel` for a preview or `vercel --prod` for production.

## How it fits together

```
api/                 Vercel functions (also mounted in Vite dev): EPIC, MAST, ESA pictures, Webb, TLE; allow-listed, cached
                     files starting with _ are shared helpers, also used by scripts/
src/missions/        one folder per mission, implementing listPhotos/getObservation (types.js)
src/scene/           renders any Observation: Earth, sky, Sun/Moon, satellite, pointing, fly-in
tests/api/           tests for api/ (kept out of api/, where Vercel would deploy them)
src/math/frames.js   the only J2000 -> Three.js conversion (+ tests)
src/ui/              gallery, details card, quiz panel, "tap the sky"
scripts/             look up the curated pictures ahead of time, with the same code as the API
```

To add a mission, add a folder under `src/missions/` and one line in `src/missions/index.js`. The scene code does not change.

## Refreshing Hubble data

```sh
node scripts/resolve-esa.mjs               # picture registration from esahubble.org
node scripts/resolve-hubble.mjs            # observation times from MAST
node scripts/resolve-hubble.mjs lagoon     # just some, merged into the JSON
node scripts/pick-hst-tles.mjs             # historical orbits (needs the local Space-Track history)
```

## Refreshing Webb data

```sh
node scripts/resolve-webb.mjs              # registration, observation times and positions
```

To add a picture, add it to `CURATED` in `src/missions/webb/targets.js` and run the script (about a minute).

## Refreshing the search list

```sh
node scripts/index-pictures.mjs            # adds new ESA/Hubble and ESA/Webb pictures (a few minutes)
```

To refresh the Moon-crossing list, run `node scripts/find-epic-transits.mjs`. It scans every EPIC day (about 20 min) and can resume via `data/cache/`.

The Space-Track history (`data/private/`) is downloaded once with `scripts/fetch-hst-history.mjs`. It stays local and out of git (see `docs/FINDINGS.md`).

## Credits

The NASA EPIC team (DSCOVR); ESA/Hubble & NASA pictures (CC BY 4.0, full credit shown per picture); ESA/Webb, NASA & CSA pictures (CC BY 4.0, full credit shown per picture); NASA/JPL Horizons; the Hubble Legacy Archive; NASA/SDO via Helioviewer; Solar System Scope textures (CC BY 4.0); astronomy-engine (MIT); DSS2 survey cutouts via CDS hips2fits; MAST at STScI; CelesTrak; NASA 3D Resources; NASA Blue Marble via the three.js examples; d3-celestial by Olaf Frohn (BSD-3-Clause, Hipparcos data). This is not an official NASA product.
