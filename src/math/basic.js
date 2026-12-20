// Pure math/time helpers with no dependencies, so mission modules and the UI
// can use them without pulling three.js into the first-load bundle.
// (frames.js re-exports all of these alongside the three.js-based functions.)

export const DEG = Math.PI / 180;
export const ARCSEC = DEG / 3600;

/** RA/Dec in degrees -> J2000 unit vector. */
export function radecToDir(raDeg, decDeg) {
  const ra = raDeg * DEG;
  const dec = decDeg * DEG;
  return [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
}

/** J2000 vector -> { ra, dec } in degrees (ra in [0, 360)). */
export function dirToRadec([x, y, z]) {
  const n = Math.hypot(x, y, z);
  const ra = (Math.atan2(y, x) / DEG + 360) % 360;
  return { ra, dec: Math.asin(z / n) / DEG };
}

/** Modified Julian Date -> JS Date (UTC). */
export function mjdToDate(mjd) {
  return new Date((mjd - 40587) * 86400000);
}

/** JS Date -> Modified Julian Date. */
export function dateToMjd(date) {
  return date.getTime() / 86400000 + 40587;
}

/** Spherical lat/lon in degrees -> J2000 unit vector at a given GMST (radians). */
export function latLonToJ2000(latDeg, lonDeg, gmst) {
  const lat = latDeg * DEG;
  const lon = lonDeg * DEG + gmst;
  return [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
}

/** J2000 vector -> spherical { lat, lon } in degrees on the rotating Earth. */
export function j2000ToLatLon([x, y, z], gmst) {
  const n = Math.hypot(x, y, z);
  let lon = Math.atan2(y, x) - gmst;
  lon = ((((lon / DEG + 540) % 360) + 360) % 360) - 180;
  return { lat: Math.asin(z / n) / DEG, lon };
}

/** Angle between two 3-vectors (arrays), degrees. */
export function angleDeg(a, b) {
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const n = Math.hypot(...a) * Math.hypot(...b);
  return Math.acos(Math.min(1, Math.max(-1, dot / n))) / DEG;
}

/** Great-circle distance between two lat/lon points, degrees. */
export function greatCircleDeg(a, b) {
  return angleDeg(latLonToJ2000(a.lat, a.lon, 0), latLonToJ2000(b.lat, b.lon, 0));
}

/**
 * First intersection of a ray with a sphere at the origin.
 * @returns {number[] | null} hit point (same units) or null on a miss.
 */
export function raySphere(origin, dir, radius) {
  const dn = Math.hypot(...dir);
  const d = dir.map((v) => v / dn);
  const b = origin[0] * d[0] + origin[1] * d[1] + origin[2] * d[2];
  const c = origin[0] ** 2 + origin[1] ** 2 + origin[2] ** 2 - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  if (t < 0) return null;
  return origin.map((o, i) => o + d[i] * t);
}

/**
 * Local sky basis at (ra, dec) for placing an image on the celestial sphere.
 * `rotationDeg` is the position angle of the image's up direction, measured
 * from north through east (0 = north-up). Seen from inside the sphere with
 * north up, east is on the LEFT, so `right` = -east for an unrotated image.
 * All vectors are J2000 unit arrays.
 */
export function skyPatchBasis(raDeg, decDeg, rotationDeg = 0) {
  const a = raDeg * DEG;
  const d = decDeg * DEG;
  const center = radecToDir(raDeg, decDeg);
  const north = [-Math.sin(d) * Math.cos(a), -Math.sin(d) * Math.sin(a), Math.cos(d)];
  const east = [-Math.sin(a), Math.cos(a), 0];
  const t = rotationDeg * DEG;
  const up = north.map((n, i) => n * Math.cos(t) + east[i] * Math.sin(t));
  const left = east.map((e, i) => e * Math.cos(t) - north[i] * Math.sin(t));
  const right = left.map((v) => -v);
  return { center, north, east, up, right };
}

/** EPIC filename timestamp (epic_1b_YYYYMMDDhhmmss) -> Date, or null. */
export function epicFilenameTime(image) {
  const m = /(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(image || '');
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
}

/** Fixed-decimal degrees for display, never "-0.00". */
export function fmtDeg(v, digits = 2) {
  const s = v.toFixed(digits);
  return Number(s) === 0 ? (0).toFixed(digits) : s;
}
