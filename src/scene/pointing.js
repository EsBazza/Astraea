// Generic pointing: turns an observation's `pointing` into (a) the instrument
// direction, (b) the model orientation, (c) visuals: a view cone when the
// line of sight meets Earth, otherwise a sight line out to the sky.
import * as THREE from 'three';
import {
  j2000ToThree,
  threeToJ2000,
  radecToDir,
  bodyToThreeQuat,
  rotateToJ2000,
  axisCorrection,
  raySphere,
  angleDeg,
  j2000ToLatLon,
  latLonToJ2000,
  greatCircleDeg,
  gmstRad,
} from '../math/frames.js';
import { EARTH_RADIUS_KM } from './earth.js';

const Y = [0, 1, 0];

/**
 * @param {import('../missions/types.js').Observation} obs
 * @param {{forward:number[], up:number[]}} model
 * @returns {{ dirJ2000: number[], dir: THREE.Vector3, modelQuat: THREE.Quaternion }}
 */
export function resolvePointing(obs, model) {
  const p = obs.pointing;
  if (p.type === 'quaternion') {
    const [x, y, z, w] = p.q;
    const qBody = new THREE.Quaternion(x, y, z, w).normalize();
    const dirJ2000 = rotateToJ2000(qBody, p.boresight);
    const corr = axisCorrection(model.forward, model.up, p.boresight, p.bodyUp || perpendicular(p.boresight));
    const modelQuat = bodyToThreeQuat(qBody).multiply(corr);
    return { dirJ2000, dir: j2000ToThree(dirJ2000).normalize(), modelQuat };
  }

  let dirJ2000;
  if (p.type === 'radec') {
    dirJ2000 = radecToDir(p.ra, p.dec);
  } else {
    // 'earth': nadir pointing
    dirJ2000 = obs.satellitePosition.map((v) => -v);
  }
  const dir = j2000ToThree(dirJ2000).normalize();
  // The model's up axis: as given, else toward celestial north (Three +Y) where possible.
  const up = p.up ? j2000ToThree(p.up).toArray() : Math.abs(dir.y) > 0.98 ? [1, 0, 0] : Y;
  const modelQuat = axisCorrection(model.forward, model.up, dir.toArray(), up);
  return { dirJ2000, dir, modelQuat };
}

function perpendicular(v) {
  const a = Math.abs(v[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  return new THREE.Vector3(...v).cross(new THREE.Vector3(...a)).normalize().toArray();
}

/**
 * Validation numbers (M3): how well the pointing matches the photo's centroid.
 * Only meaningful when the observation carries a centroid.
 */
export function pointingDiagnostics(obs, dirJ2000) {
  const pos = obs.satellitePosition;
  const toEarth = pos.map((v) => -v);
  const out = {
    boresightToEarthCenterDeg: angleDeg(dirJ2000, toEarth),
    earthAngularRadiusDeg: (Math.asin(EARTH_RADIUS_KM / Math.hypot(...pos)) * 180) / Math.PI,
    hit: null,
    centroidOffsetDeg: null,
    surfaceErrorDeg: null,
  };
  const gmst = gmstRad(obs.timestamp);
  const hit = raySphere(pos, dirJ2000, EARTH_RADIUS_KM);
  if (hit) out.hit = j2000ToLatLon(hit, gmst);
  const c = obs.extras.centroid;
  if (c) {
    const cp = latLonToJ2000(c.lat, c.lon, gmst).map((v) => v * EARTH_RADIUS_KM);
    out.centroidOffsetDeg = angleDeg(dirJ2000, cp.map((v, i) => v - pos[i]));
    if (out.hit) out.surfaceErrorDeg = greatCircleDeg(out.hit, c);
  }
  return out;
}

/**
 * @param {object} args
 * @param {THREE.Vector3} args.satPos       scene units
 * @param {THREE.Vector3} args.dir          unit, Three
 * @param {number} args.earthRadius         scene units
 * @param {number} args.fovDeg
 * @param {number} args.skyRadius
 * @returns {{ group: THREE.Group, kind: 'cone'|'line', hitPoint: THREE.Vector3|null, lookTarget: THREE.Vector3 }}
 */
export function createPointingVisual({ satPos, dir, earthRadius, fovDeg, skyRadius, fromSurface = false }) {
  const group = new THREE.Group();
  group.name = 'pointing';

  const hitJ = fromSurface ? null : raySphere(threeToJ2000(satPos), threeToJ2000(dir), earthRadius);
  const hitPoint = hitJ ? j2000ToThree(hitJ) : null;
  // Distance along the ray to Earth's closest approach (for near-misses).
  const along = -satPos.dot(dir);
  const missDist = satPos.clone().addScaledVector(dir, along).length();
  // Looking at Earth: the line of sight hits it or grazes the limb. A target
  // that merely sits low over the horizon (common from low orbit) is a sky
  // view; treating it as earthward aimed the camera at a point a few hundred
  // km ahead, which the instrument camera then overshot and faced backwards.
  // (an observer on the ground always looks at the sky, never "at Earth")
  const earthward = !fromSurface && along > 0 && (!!hitJ || missDist < earthRadius * 1.05);

  if (earthward) {
    // View cone out to Earth's far side.
    const length = along + earthRadius;
    const radius = length * Math.tan(((fovDeg / 2) * Math.PI) / 180);
    const coneGeom = new THREE.ConeGeometry(radius, length, 64, 1, true);
    coneGeom.translate(0, -length / 2, 0); // apex at origin, opening toward -Y
    const cone = new THREE.Mesh(
      coneGeom,
      new THREE.MeshBasicMaterial({ color: 0x5ad1ff, transparent: true, opacity: 0.05, depthWrite: false, side: THREE.DoubleSide }),
    );
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
    cone.position.copy(satPos);
    cone.renderOrder = 3;
    group.add(cone);

    const pts = [];
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * radius, Math.sin(a) * radius, 0));
    }
    const rim = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: 0x5ad1ff, transparent: true, opacity: 0.35, depthWrite: false }),
    );
    rim.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    rim.position.copy(satPos).addScaledVector(dir, length);
    group.add(rim);
  }

  // Boresight axis
  const end = hitPoint
    ? hitPoint.clone()
    : earthward
      ? satPos.clone().addScaledVector(dir, along)
      : satPos.clone().addScaledVector(dir, skyRadius * 0.9);
  const axis = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([satPos, end]),
    new THREE.LineBasicMaterial({ color: earthward ? 0x9be7ff : 0xffc45c, transparent: true, opacity: earthward ? 0.85 : 0.7, depthWrite: false }),
  );
  axis.frustumCulled = false;
  axis.renderOrder = 4;
  group.add(axis);

  if (hitPoint) {
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(earthRadius * 0.025, 16, 8),
      new THREE.MeshBasicMaterial({ color: 0x9be7ff, depthTest: false, transparent: true }),
    );
    dot.position.copy(hitPoint);
    dot.renderOrder = 6;
    group.add(dot);
  }

  // The POV camera looks exactly along the recorded boresight.
  const lookTarget = satPos.clone().addScaledVector(dir, earthward ? along : skyRadius * 0.5);
  return { group, kind: earthward ? 'cone' : 'line', hitPoint, lookTarget };
}
