// The ONLY module that knows how J2000 maps onto Three.js space.
//
// J2000 (source data): right-handed, Z = celestial north pole, X = vernal equinox.
// Three.js scene:      right-handed, Y up.
// Mapping: (x, y, z)_J2000 -> (x, z, -y)_three, which is a -90° rotation about X
// (a proper rotation, so handedness and quaternion math are preserved).
//
// The Earth mesh is Earth-fixed; it is rotated about +Y by GMST, so ECEF and J2000
// coincide at GMST = 0 (precession/nutation ignored, ~0.3° by 2026).
//
// Dependency-free helpers live in basic.js (so missions/UI can load without
// three.js) and are re-exported here.
import { Quaternion, Vector3, Matrix4 } from 'three';
import { gstime } from 'satellite.js';
import { DEG, radecToDir } from './basic.js';

export * from './basic.js';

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

/** Greenwich mean sidereal angle in radians at a UTC Date. */
export function gmstRad(date) {
  return gstime(date);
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
