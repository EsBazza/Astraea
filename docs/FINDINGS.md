# FINDINGS — answers to the VERIFY items in PLAN.md

All checks were run against live endpoints on **2026-11-28**. Raw responses are in `docs/samples/`.

## 1. DSCOVR / EPIC

### Endpoints
| Purpose | URL | Verified |
|---|---|---|
| Latest day | `https://epic.gsfc.nasa.gov/api/natural` | yes |
| By date | `https://epic.gsfc.nasa.gov/api/natural/date/YYYY-MM-DD` | yes |
| Available dates | `https://epic.gsfc.nasa.gov/api/natural/all` (also `/available`) | yes. 3,696 dates, 2015-06-13 → 2026-11-25, newest first |
| Full image | `https://epic.gsfc.nasa.gov/archive/natural/YYYY/MM/DD/png/<image>.png` | yes, about 3.4 MB |
| Also | `…/jpg/<image>.jpg`, `…/thumbs/<image>.jpg` | thumbnail yes, about 7 KB |
| NASA gateway mirror | `https://api.nasa.gov/EPIC/api/natural?api_key=KEY` | not needed |

- **No API key** is needed for epic.gsfc.nasa.gov.
- **CORS:** `Access-Control-Allow-Origin: *` on the API.
- The `enhanced`, `aerosol` and `cloud` collections follow the same pattern (from the docs page; not used).

### Fields (`epic_natural_latest.json`)
`identifier, caption, image, version ("04"), date, centroid_coordinates{lat,lon}, dscovr_j2000_position{x,y,z}, lunar_j2000_position{…}, sun_j2000_position{…}, attitude_quaternions{q0,q1,q2,q3}`, plus `coords{}`, which duplicates the same five objects.

- **Positions:** km, **geocentric J2000**. |DSCOVR| is about 1.4–1.56 million km; Sun is about 1.5e8 km; Moon is about 3.6–4.0e5 km. Units are not stated in the docs; they are inferred from the magnitudes, which are unambiguous.
- **centroid_coordinates:** degrees. This is the sub-satellite point: lat matches the satellite's declination within about 0.1°.
- **date:** "YYYY-MM-DD HH:MM:SS", UTC (confirmed by the sidereal check below).

### Quaternion convention — RESOLVED EMPIRICALLY
The docs page names `attitude_quaternions` only. The EPIC description PDF (`avdc.gsfc.nasa.gov/pub/DSCOVR/DSCOVR-EPIC-Description.pdf`) returns 404, and the ASDC geolocation doc host refused the connection.

**Test:** for each photo, rotate body +X/+Y/+Z by the quaternion under four combinations (q0-scalar or q3-scalar, active or passive), then dot the result with the unit vector from the satellite to Earth.

**Result:**
- **`(q0, q1, q2, q3) = (x, y, z, w)`**: q3 is the scalar, which is exactly the `THREE.Quaternion(x, y, z, w)` argument order.
- **Active rotation, body → J2000** (v_J2000 = q · v_body · q*).
- **EPIC boresight = body +X.**
- Across 10 photos (2015-06-19, 2018-03-11, 2021-06-17, 2024-01-19, 2026-11-22), the boresight-to-Earth angle was **0.000°–0.414°**. No other combination came close; the best alternative was off by about 27°.
- **Fallback in PLAN.md §10 ("approximate attitude") is not needed.**

### Earth rotation / timestamp
Predicted sub-satellite longitude = RA(satellite) − GMST(t), compared with `centroid_coordinates.lon` over 34 photos:

| Time used | Mean error | Range |
|---|---|---|
| `date` field | +0.754° | +0.68 … +0.83° |
| filename timestamp (`epic_1b_YYYYMMDDhhmmss`) | **−0.452°** | −0.53 … −0.38° |

- The filename time is 4.80 min after `date`. Zero error falls about 3.0 min after `date`, which looks like the middle of the exposure sequence.
- **Decision:** use the **filename timestamp** for GMST (error under 0.5°). Show `date` in the overlay. The residual is well within the "few degrees" acceptance.
- J2000 versus of-date precession (about 0.36° by 2026) is ignored at this accuracy.

## 2. Hubble

### Orbit (CelesTrak)
- `https://celestrak.org/NORAD/elements/gp.php?CATNR=20580&FORMAT=tle` works (also `FORMAT=json` as OMM). CORS `*`.
- Sample epoch 2026-11-27T13:33Z; inclination 28.4743°; mean motion 15.324 rev/day (about 525 km altitude).
- satellite.js SGP4 outputs the **TEME** frame, not J2000. The difference is about 0.3°, ignored, and the position is labelled approximate anyway.
- A TLE is valid for days to a couple of weeks around its epoch. Older observations get `approximate: true` (plan option b). Historical TLEs (space-track.org, account needed) are deferred.

### MAST
- **Endpoint:** `POST https://mast.stsci.edu/api/v0/invoke`, form field `request=<JSON>`.
- **CORS: none** (an OPTIONS preflight returns 404). All MAST calls must go through the `/api/mast` proxy.
- **Name resolver:** `{"service":"Mast.Name.Lookup","params":{"input":"M42","format":"json"}}` → `resolvedCoordinate[0].ra/decl` in **degrees** (SIMBAD). M42 → 83.8201, −5.3876; M16 → 274.688, −13.792.
- **Observations near a position, the fast way (used now, `api/_tap.js`):** the CAOM TAP service, `GET https://mast.stsci.edu/vo-tap/api/v0.1/caom/sync` with an ADQL query on `dbo.obspointing`. Measured 2026-12-21 over 75 fields: median 0.6 s, slowest 3 s.
  - Select by ranges on `s_ra`/`s_dec`. Write a time window as `t_min+0 >= …`: a plain `t_min >= …` makes the service search by time first and can take minutes on a field with few images.
  - Once in a while a request gets stuck, so it is asked again after 15 s.
- **Observations near a position, the slow way (no longer used):** `{"service":"Mast.Caom.Filtered.Position","params":{"columns":"…","filters":[{"paramName":"obs_collection","values":["HST"]},{"paramName":"dataproduct_type","values":["image"]}],"position":"RA, DEC, RADIUS_DEG"}}`
- **Field names confirmed:** `obs_id, target_name, s_ra, s_dec` (deg), `t_min, t_max` (**MJD**), `t_exptime` (s), `instrument_name, filters, dataproduct_type, jpegURL`.
- `target_name` is inconsistent ("ORIMOS-70", "NGC1976", "ANY" all near M42), so **match by position, not name**.

### Finished images (NASA Image and Video Library)
- `https://images-api.nasa.gov/search?q=…&media_type=image`. CORS `*`.
- Items have `data[0].nasa_id, title, date_created, description, keywords` and `links[]` with `~thumb.jpg / ~small.jpg / ~orig.jpg`.
- `date_created` is the **publication** date, not the observation time.
- **Matching approach (curated gallery):**
  1. Each curated entry stores `nasa_id` and a resolver name.
  2. Name.Lookup gives RA/Dec.
  3. Filtered.Position finds HST images at that spot, and the earliest `t_min` gives the observation time and instrument.
  4. If there is no match, use `date_created` with `approximate: true`.
- An exact pretty-image ↔ exposure match generally does not exist, since the pretty images are composites.

## 3. Spacecraft models (github.com/nasa/NASA-3D-Resources, `3D Models/`)
| Mission | File | Size | Status |
|---|---|---|---|
| DSCOVR | `Deep Space Climate Observatory (DSCOVR) (Triana)/…(Triana).glb` | 112 KB | **exists**, a real model |
| Hubble | `Hubble Space Telescope (A)/Hubble Space Telescope (A).glb` | 1.7 MB | **exists**, use this one |
| Hubble | `Hubble Space Telescope (B)/….glb` | 5.1 MB | exists, over the 3 MB budget |
| Webb | `James Webb Space Telescope (B)/….glb` | 1.0 MB | **exists**, use this one (a single mesh) |
| Webb | `James Webb Space Telescope (A)/….glb` | 4.7 MB | exists, but 1,600 separate meshes |

- Body axes are unknown until each model is inspected (M3 and M5); each gets a fixed correction quaternion.
- Credit: NASA 3D Resources, in the footer.

## 4. Keys
No chosen source needs a key. `.env.example` keeps `NASA_API_KEY` only for an optional api.nasa.gov fallback. The proxy's real jobs are **MAST CORS** and **caching**.

## 5. Learned while building (M1–M6)

### EPIC pointing accuracy: measure it as seen from the spacecraft
- During routine operations, the boresight is **0.002–0.018°** from the direction to the photo centroid. The in-app "Validate 5 dates" check gives 10/10 within 0.05° (2015-09, 2018, 2021, 2024, 2026).
- At 1.4–1.56 million km, **0.01° of pointing moves the hit point about 1° across Earth's surface**. The surface error (median about 1.5°, up to about 5°) is therefore attitude noise magnified about 235×, not a convention error. Tests assert the pointing angle (< 0.05°) and only statistical bounds on the surface error.
- **Commissioning outlier:** photos from 2015-06 carry a coarse attitude, 0.36° off-axis. That is more than Earth's 0.23–0.26° angular radius, so the boresight ray misses Earth. The app still renders it truthfully.
- Visual check: the 3D view from the instrument (EPIC FOV 0.62°, north up) matches the real EPIC photo. Continents sit in the same places at the same size (2018-03-11 and 2024-01-19 checked).

### EPIC image geometry (V2, photo projected on the globe)
- The `jpg` renditions are **1080 × 1080** px; the `png` ones are 2048 × 2048.
- Measured on 12 images from 2015–2026 (`src/scene/photoCalibration.js`, widest lit row and column on a 512 px copy):
  - The Earth disk is **centered** to within about 0.2% (about 2 px), so L1B images are re-centered on Earth, not on the boresight.
  - The disk radius implies a field of view of **0.619–0.623°**, consistent with the nominal 0.62°.
- So the projection anchors on Earth's center, with the scale taken from each image's measured disk radius. The disk is measured at load time per image, so no constants are stored.
- Check: `?diff=1` shows |photo − render| at the instrument view. The disk interior shows only resampling texture, with no doubled coastlines. A faint ring remains at the limb.

### Sun vector
- A low-precision Sun formula (`src/math/astro.js`) is within about 0.21° of EPIC's `sun_j2000_position`. The difference is the current equinox versus J2000; it is used only for Hubble lighting.

### Models
- Both GLBs are **Draco-compressed** (`KHR_draco_mesh_compression`). The decoder ships in `public/draco/` (copied from three).
- **DSCOVR:** the EPIC camera housing (`TrianaCamside`, centroid (−4, −166, 516)) points along model **+Z** and maps to body +X. Roll about the boresight is not verified; it does not affect the reveal because EPIC images are north-up.
- **Hubble (A):** after the GLB root rotation (−90° about X), the aperture faces **+Y**. Radius profile along the tube: aft shroud r≈90, forward light shield r≈60.

### Hubble
- MAST cone searches on dense fields take **30–110 s, and some time out**, so lookups use TAP instead (see MAST above). The curated targets are still resolved ahead of time by `scripts/resolve-hubble.mjs` into `src/missions/hubble/observations.json`; searched pictures use `/api/mast`.
- MAST returns calibration frames (DARK/BIAS/FLAT, filter BLANK) unless queried with `intentType=science`. Combined products use filter `detection` and are skipped.
- Each "observation time" is the **earliest HST science image of the field within the picture's data years**. A processed picture is a composite of many exposures, so this is the first of them, not an exact match.
- Hubble's current altitude is about **468 km** (TLE epoch 2026-11-27); it has decayed from about 540 km.
- For observations more than 14 days from the TLE epoch, the orbit position is illustrative. Altitude, inclination and time of day are right; the point along the orbit is the nearest one from which the target is clear of Earth (20° limb margin). The UI labels this as approximate.
- 7 of the 17 Image Library items have no `~large` rendition; the app falls back to `~orig` (all under 1 MB).

### Textures and star data
- eoimages.gsfc.nasa.gov (Blue Marble) refused connections, and svs.gsfc.nasa.gov (Deep Star Maps) returned 403. The Earth texture is three.js's `earth_atmos_2048.jpg` (Blue Marble derived, MIT repo). Stars and constellation lines come from **d3-celestial** (BSD-3-Clause, from Hipparcos, mag ≤ 6), drawn as real points: 5,044 stars and 88 constellations. Its license is included and credited.

### Hubble pictures on the sky (V3)
- **ESA/Hubble pages publish full sky registration** for their pictures, exposed as a WorldWideTelescope link with `ra`, `dec` (reference position), `x`, `y` (reference pixel in the 1280 px "screen" rendition), `scale` (arcsec per pixel) and `rotation`.
  - Check: Orion heic0601a gives 1280 px × 1.4075″/px = 30.0′, matching the page's "Field of view 30.03 × 30.03 arcminutes".
  - Convention: **rotation − 180 = position angle of the image's up direction** (north through east). Checked against the page's "North is N° left/right of vertical" for all 17 (for example 144.94 → −35.06° for "35.1° left").
- `scripts/resolve-esa.mjs` reads this into `src/missions/hubble/registration.js`.
- **Licensing:** ESA/Hubble images are CC BY 4.0 with a mandatory credit line; it is shown with each picture. The `cdn.esahubble.org` images send CORS `*`.
- **Curated list changes:** Helix and Eta Carinae have no registered ESA image, so they were replaced by the Butterfly Nebula (heic0910h) and M82 (heic0604a). The Whirlpool now uses the 2005 ACS mosaic (heic0506a) and Antennae the 2004 data (heic0615a). Sight lines now aim at each picture's reference position, not a catalog center (Mystic Mountain moved 0.2°). Observation times and historical orbits were re-resolved; all 17 are in-window, and all are still clear of Earth.
- **Survey underneath:** CDS hips2fits DSS2 colour, TAN, north up and east left. The first request for a field can take more than 6 s; the fly-in (about 8 s) usually hides it.
- **Alignment verified by eye** with the debug "Picture opacity" slider. Pillars (PA −35°) and Whirlpool (PA +92°) coincide exactly with the DSS structures underneath, which confirms the rotation sign, parity, scale and reference pixel.

### Moon crossings (V4)
- `scripts/find-epic-transits.mjs` scanned all 3,696 days and 11 years of EPIC metadata. For each photo it computes the Moon–Earth angular separation as seen from DSCOVR and compares it with both angular radii; the Moon must also be nearer than Earth.
- The current "natural" collection has **one** crossing day: **2021-02-11** (11 photos, up to the whole lunar disc over Earth). The found photo shows the Moon in front of Earth.
- No other photo has the Moon anywhere in EPIC's 0.62° field. The well-known 2015-07-16 and 2016-07-05 crossings are **not** in this collection (those dates return no photos).
- **Photo projection during a crossing:** the photo contains the Moon's disc. The globe shader skips photo pixels whose line of sight from DSCOVR passes within the Moon's limb, feathered from 2% to 15% beyond it, and falls back to Blue Marble there.
- **Limb fringe is real:** EPIC exposes its colour filters one after another, and the Moon moves between them. The real 2021-02-11 photo therefore has a yellow-green fringe on the trailing lunar limb (checked in a crop of the 2048 px PNG). The faint dotted edge left in the 3D view is that fringe as rendered from the 1080 px JPEG, not a rendering bug.

### Sky survey latency
- hips2fits sends **no cache headers** and takes about 3 s per cutout, even on a repeat request. `/api/hips` proxies it with a 30-day server cache (3.1 s cold, 0.2 s cached) and lets browsers cache the result for 30 days.
- Hovering or focusing a gallery tile prefetches its sky layers, so the cutout is usually ready before the zoom starts. Alignment was re-checked through the proxy (Pillars).

### Hubble archive and search (V5)
- **MAST preview downloads** (`/api/v0.1/Download/file?uri=mast:HST/product/..._drz.jpg`) take **40–90 s** for about 1 MB, which is unusable interactively.
- **HLA fitscut** (`hla.stsci.edu/cgi-bin/fitscut.cgi?red=<dataset>&size=N&format=jpeg`) takes about 1 s and sends CORS `*`. The dataset name is the HAP obs_id without its final exposure token.
- HLA coverage is partial: only 4 of 80 M57 observations had a preview. For missing datasets HLA answers **HTTP 200 with a blank white JPEG** (or 400). Blank previews are detected in the browser by luminance variance on a 32 px copy, and those replays end in the sky instead.
- `/api/mast?op=list` (newest science images of a field): 18 s for M57 with a cold cache.
- **ESA/Hubble and ESA/Webb search:** runs on our own list, `api/_pictures.js`, made by `scripts/index-pictures.mjs` from the sites' JSON feeds (`/images/d2d/`, 100 pictures a page, with coordinates, telescope, names and description). Only pictures by that telescope with a place on the sky are in it.
  - The sites' own search pages are not used: `robots.txt` disallows `?search=`, and their result lists don't say which pictures have coordinates.
  - The sites answer 429 when pages are read quickly (17 of 48 pages at 4 at a time), so nothing may read them in bulk during a visit.
  - A searched picture is registered live, and its observation time is the earliest HST science image of the field in the 4 years before release.
  - Example: the Bubble Nebula (heic1608a) gave 2015-11-22, with an exact Space-Track orbit, about 21 s end to end.
- `/api/hst-tle` serves the nearest element set from the local Space-Track history (within 3 days). It answers 404 wherever the git-ignored history file is absent, and `.vercelignore` keeps `data/` out of any upload.

### Planets
- **Positions:** astronomy-engine gives topocentric J2000 RA/Dec, distance, illumination (phase, magnitude), IAU spin axes (`RotationAxis`; pole RA is in **hours**) and Jupiter's Galilean moons (jovicentric J2000 AU).
  - Moons are evaluated at the light-time-corrected time.
  - Tests check that the solar P angle stays within ±26.3° over a year, that apparent diameters fall in known ranges, and that the moons stay within 27 Jupiter radii.
- **Sun:** Helioviewer `takeScreenshot` (`display=true`) returns a PNG of SDO/AIA 171 Å for any date in about 5 s, CORS-enabled, centred on the Sun at the requested arcsec/px with solar north up.
  - It is rotated onto the sky by the position angle of the Sun's axis.
  - It is drawn additively so its black background doesn't hide the sky; the star survey is omitted behind it.
- **Textures:** Solar System Scope 2k textures (CC BY 4.0). The ring texture is a 2048×125 RGBA strip mapped radially.
  - The rings need brightening, and depth writing with alpha cut-out; otherwise the survey layer drawn behind paints over them.
- **Moon (3D):** must use a Lambert material, because the scene's environment map (for the spacecraft models) filled in its night side. The near side faces Earth; libration is ignored.
- Planet surfaces are maps, not photographs from that moment, and the UI says so.

### Hubble Legacy Archive (archive tab)
- The SIAP endpoint (`hla.stsci.edu/cgi-bin/hlaSIAP.cgi?pos=ra,dec&size=deg&imagetype=best`) answers in about 9 s with each image's dataset, start time (UTC), fitscut preview URL and WCS (crval, crpix, CD matrix, naxis).
- fitscut accepts `zoom` to scale the whole image; 0.1 gives a 215 px thumbnail in about 2.5 s.
- No-data areas are painted pure white. They always touch the image border, so a flood fill from the edges removes them without eating white nebula cores.

### James Webb (Webb tab)
- **Position:** JPL Horizons (`ssd.jpl.nasa.gov/api/horizons.api`, `COMMAND='-170'`, `CENTER='500@399'`, `REF_PLANE='FRAME'`) gives geocentric ICRF vectors for a list of MJD times in one request, in about a second. Past positions are the reconstructed, as-flown trajectory. No key needed, and nothing restricts republishing them the way Space-Track does.
- **Pictures:** esawebb.org pages have the same layout as esahubble.org, including the WorldWideTelescope registration, so `api/_esa.js` parses both. A registration is about a reference pixel that can be far from the middle of the picture (Webb's deep field, M101, the XDF), so views are aimed at `pictureCentre()` (`src/data/hips.js`). Not every picture has a registration (44 of 48 for "galaxy", 3 of 27 for "jupiter"); search results without one are left out. The pages also list the release date and the wavelengths used.
- **Observation time:** MAST, `obs_collection = JWST`, through TAP. `api/_webb.js` does it for both the curated pictures (ahead of time, `scripts/resolve-webb.mjs`) and searched ones (`/api/webb`).
  - The earliest image of a field is often from another programme (it was for the Sombrero, M82, Centaurus A and the Cat's Paw). The lookup instead takes the programme, before the release date, whose filters match the picture's wavelengths best.
  - Programmes can tie, as for Pandora's Cluster and the Sombrero; `programme` in `targets.js` settles it. If a tie is left, the card says the time may be off.
- **Orientation:** in the model the mirror faces +Z and the sunshield's hot side -Y. Webb's roll is fixed by the Sun, so the tab points -Y at the Sun as far as the target allows.
- **Check on the dates:** Webb can only observe 85–135° from the Sun. `webb.test.js` holds every picture's time, position and target to that.

### Space-Track.org (historical Hubble TLEs)
Read from space-track.org/documentation (2026-11-28). The full user agreement and the REST rules pages are behind login and were only partly readable.
- **Rate limits:** "Limit API queries to less than 30 requests per 1 minute(s) and 300 requests per 1 hour(s)". The **gp_history** class is limited to **"1 / lifetime"** per object: "Once you download an object's history, you need to store it on your own servers; do not download it again." Accounts can be suspended for violations.
- So `scripts/fetch-hst-history.mjs` makes exactly one combined login+query request for NORAD 20580's whole history, saves it to `data/private/` (git-ignored), and refuses to run again. `scripts/pick-hst-tles.mjs` then works offline from that file.
- **Redistribution is unclear.**
  - For: "USSPACECOM has provided express blanket approval for transfer/redistribution of basic SSA data" (TLEs/OMMs are basic SSA data), "conditioned on appropriate citation."
  - Against: the user agreement (summarized, not read verbatim) says users agree not to transfer data "or the analysis of data" to other entities without approval.
  - **Decision:** Space-Track data and the derived `hst-tles.local.json` stay local and out of git. Before any public deploy, get written confirmation (SPOC.SPACE.DataSharing@spaceforce.mil) or fall back to CelesTrak-only orbits. Credit: "Orbital data courtesy of Space-Track.org / USSPACECOM".
- **Login:** `POST https://www.space-track.org/ajaxauth/login` with form fields `identity`, `password` and an optional `query` (login and query in one request). This is the commonly documented pattern, **not verified** from the docs pages, which are behind login; the script checks the response and saves nothing on failure.

## 6. Still open
- DSCOVR model roll about the boresight (cosmetic).
- Public use of the Space-Track orbits: waiting on USSPACECOM (SPOC.SPACE.DataSharing@spaceforce.mil). Until then the public site uses approximate orbits.
