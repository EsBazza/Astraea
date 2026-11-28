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
- **Observations near a position:** `{"service":"Mast.Caom.Filtered.Position","params":{"columns":"…","filters":[{"paramName":"obs_collection","values":["HST"]},{"paramName":"dataproduct_type","values":["image"]}],"position":"RA, DEC, RADIUS_DEG"}}`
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

- Body axes are unknown until each model is inspected (M3 and M5); each gets a fixed correction quaternion.
- Credit: NASA 3D Resources, in the footer.

## 4. Keys
No chosen source needs a key. `.env.example` keeps `NASA_API_KEY` only for an optional api.nasa.gov fallback. The proxy's real jobs are **MAST CORS** and **caching**.

## 5. Still open
- The GLB body-axis corrections (empirical, M3 and M5).
- The texture sources and licenses: Blue Marble, and NASA SVS Deep Star Maps for the star field (both expected to be public domain; confirm when downloading).
