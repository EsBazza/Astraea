// The ONLY module that knows how J2000 maps onto Three.js space.
//
// J2000 (source data): right-handed, Z = celestial north pole, X = vernal equinox.
// Three.js scene:      right-handed, Y up.
// Mapping: (x, y, z)_J2000 -> (x, z, -y)_three, which is a -90° rotation about X
// (a proper rotation, so handedness and quaternion math are preserved).
//
// The Earth mesh is Earth-fixed; it is rotated about +Y by GMST, so ECEF and J2000
// coincide at GMST = 0 (precession/nutation ignored, ~0.3° by 2026).
import { Quaternion, Vector3, Matrix4 } from 'three';
import { gstime } from 'satellite.js';

export const DEG = Math.PI / 180;

/** Rotation taking J2000 axes to Three axes. */
const R = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);

/** @param {[number, number, number]} v J2000 vector -> Three Vector3 (same units). */
export function j2000ToThree([x, y, z]) {
  return new Vector3(x, z, -y);
}

/** @param {Vector3} v Three vector -> J2000 [x, y, z]. */
export function threeToJ2000(v) {
  return [v.x, -v.z, v.y];
}

/**
 * EPIC `attitude_quaternions` -> body->J2000 quaternion.
 * Verified empirically (docs/FINDINGS.md): q3 is the scalar, active rotation,
 * EPIC boresight = body +X.
 * @param {{q0:number,q1:number,q2:number,q3:number}} q
 */
export function epicQuat({ q0, q1, q2, q3 }) {
  return new Quaternion(q0, q1, q2, q3).normalize();
}

/**
 * Orientation of a body in Three space, given its body->J2000 quaternion.
 * A vector in the body frame is mapped to J2000 by q, then to Three by R.
 * @param {Quaternion} qBodyToJ2000
 */
export function bodyToThreeQuat(qBodyToJ2000) {
  return R.clone().multiply(qBodyToJ2000);
}

/** Rotate a J2000-frame quaternion acting on Three-frame vectors (R q R^-1). */
export function quatJ2000ToThree(q) {
  return R.clone().multiply(q).multiply(R.clone().invert());
}

/** Apply a body->J2000 quaternion to a body vector, result in J2000. */
export function rotateToJ2000(q, [x, y, z]) {
  const v = new Vector3(x, y, z).applyQuaternion(q);
  return [v.x, v.y, v.z];
}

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

/** Greenwich mean sidereal angle in radians at a UTC Date. */
export function gmstRad(date) {
  return gstime(date);
}

/** Modified Julian Date -> JS Date (UTC). */
export function mjdToDate(mjd) {
  return new Date((mjd - 40587) * 86400000);
}

/** JS Date -> Modified Julian Date. */
export function dateToMjd(date) {
  return date.getTime() / 86400000 + 40587;
}

/** Geodetic-ish (spherical) lat/lon in degrees -> J2000 unit vector at a given GMST. */
export function latLonToJ2000(latDeg, lonDeg, gmst) {
  const lat = latDeg * DEG;
  const lon = lonDeg * DEG + gmst;
  return [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
}

/** J2000 vector -> spherical { lat, lon } in degrees on the rotating Earth. */
export function j2000ToLatLon([x, y, z], gmst) {
  const n = Math.hypot(x, y, z);
  let lon = Math.atan2(y, x) - gmst;
  lon = (((lon / DEG + 540) % 360) + 360) % 360 - 180;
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
 * Rotation that maps a model's (forward, up) axes onto a body's (forward, up) axes.
 * Used to correct for how an artist oriented a GLB. Inputs are 3-arrays, need not be unit.
 */
export function axisCorrection(modelForward, modelUp, bodyForward, bodyUp) {
  const basis = (f, u) => {
    const F = new Vector3(...f).normalize();
    const U = new Vector3(...u).projectOnPlane(F).normalize();
    const S = new Vector3().crossVectors(U, F); // right-handed (side, up, forward)
    return new Matrix4().makeBasis(S, U, F);
  };
  const m = basis(bodyForward, bodyUp).multiply(basis(modelForward, modelUp).transpose());
  return new Quaternion().setFromRotationMatrix(m);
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

/**
 * Where a world point lands in a photo taken from `camPos` looking at the
 * origin with `up` as the image's up direction (Three-style camera basis).
 * Returns tangent-plane coordinates (x right, y up) or null when behind.
 * Mirrors the GLSL in scene/earth.js; used for tests and debugging.
 * @param {number[]} p      world point
 * @param {number[]} camPos camera position (looks at the origin)
 * @param {number[]} up     approximate up vector
 */
export function photoTangent(p, camPos, up) {
  const f = new Vector3(...camPos).negate().normalize(); // forward
  const r = new Vector3().crossVectors(f, new Vector3(...up)).normalize(); // right
  const u = new Vector3().crossVectors(r, f); // true up
  const d = new Vector3(...p).sub(new Vector3(...camPos));
  const z = d.dot(f);
  if (z <= 0) return null;
  return { x: d.dot(r) / z, y: d.dot(u) / z };
}

/** Scene units from km. */
export function kmToScene(v, kmPerUnit) {
  return Array.isArray(v) ? v.map((x) => x / kmPerUnit) : v / kmPerUnit;
}

/** EPIC filename timestamp (epic_1b_YYYYMMDDhhmmss) -> Date, or null. */
export function epicFilenameTime(image) {
  const m = /(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(image || '');
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
}
