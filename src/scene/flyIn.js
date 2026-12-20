// Camera animation: a list of shots, each a pose the camera moves to.
import * as THREE from 'three';
import gsap from 'gsap';

/**
 * @typedef {{
 *   position: THREE.Vector3, target: THREE.Vector3, fov: number, up?: THREE.Vector3,
 *   arc?: { center: THREE.Vector3, radius: number },  // move along a circle around center
 *   track?: boolean,      // keep looking at the target point (else turn the view direction)
 *   ease?: string,        // GSAP ease for the move into this pose
 *   duration?: number,    // seconds for the move into this pose
 *   fadeModel?: boolean,  // the spacecraft model fades out during this move
 * }} Pose
 */

export function applyPose(camera, pose) {
  if (pose.up) camera.up.copy(pose.up);
  camera.position.copy(pose.position);
  camera.fov = pose.fov;
  camera.updateProjectionMatrix();
  camera.lookAt(pose.target);
}

/** Current camera pose; target is a point along the view direction. */
export function currentPose(camera, targetHint) {
  const target =
    targetHint ||
    camera.position.clone().add(camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(100));
  return { position: camera.position.clone(), target: target.clone(), fov: camera.fov, up: camera.up.clone() };
}

/**
 * Carry the camera along with a craft moving from `from` to `to` (both relative
 * to Earth's centre). The view turns with the orbit, so the craft stays framed
 * and the camera keeps its height above the ground.
 * @param {THREE.PerspectiveCamera} camera
 * @param {THREE.Vector3} target  the point the camera looks at (moved too)
 */
export function followCraft(camera, target, from, to) {
  const q = new THREE.Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize());
  const climb = to.clone().sub(from.clone().applyQuaternion(q)); // change in altitude
  camera.position.applyQuaternion(q).add(climb);
  target.applyQuaternion(q).add(climb);
  camera.quaternion.premultiply(q);
  camera.up.applyQuaternion(q);
}

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();

/** Position along a great-circle arc around `center` from a's to b's position. */
function arcPosition(a, b, t, arc, out) {
  const from = tmpA.copy(a.position).sub(arc.center).normalize();
  const to = tmpB.copy(b.position).sub(arc.center).normalize();
  const angle = Math.acos(THREE.MathUtils.clamp(from.dot(to), -1, 1));
  const axis = new THREE.Vector3().crossVectors(from, to);
  if (axis.lengthSq() < 1e-12 || angle < 1e-6) return out.lerpVectors(a.position, b.position, t);
  axis.normalize();
  const r0 = a.position.distanceTo(arc.center);
  const r1 = b.position.distanceTo(arc.center);
  return out
    .copy(from)
    .applyAxisAngle(axis, angle * t)
    .multiplyScalar(r0 + (r1 - r0) * t)
    .add(arc.center);
}

/**
 * Animate through a list of poses. FOV is interpolated logarithmically so a
 * 40° -> 0.6° zoom feels even; the view direction turns smoothly unless the
 * shot tracks a target point.
 * @param {THREE.PerspectiveCamera} camera
 * @param {Pose[]} poses             first pose = start
 * @param {number[]} durations       fallback seconds per segment
 * @param {{ onProgress?: (segment:number, t:number) => void, reducedMotion?: boolean }} [opts]
 * @returns {{ promise: Promise<void>, kill: () => void, finish: () => void }}
 */
export function animatePoses(camera, poses, durations, opts = {}) {
  const tl = gsap.timeline({ paused: true });
  const dirA = new THREE.Vector3();
  const dirB = new THREE.Vector3();
  const look = new THREE.Vector3();

  const lerpPose = (a, b, t) => {
    if (b.arc) arcPosition(a, b, t, b.arc, camera.position);
    else camera.position.lerpVectors(a.position, b.position, t);
    camera.fov = Math.exp(Math.log(a.fov) + (Math.log(b.fov) - Math.log(a.fov)) * t);
    camera.updateProjectionMatrix();
    if (a.up && b.up) camera.up.lerpVectors(a.up, b.up, t).normalize(); // roll smoothly
    if (b.track) {
      camera.lookAt(look.lerpVectors(a.target, b.target, t));
    } else {
      // turn the view direction (targets may be at very different distances)
      dirA.copy(a.target).sub(a.position).normalize();
      dirB.copy(b.target).sub(b.position).normalize();
      const d = dirA.lerp(dirB, t);
      if (d.lengthSq() < 1e-8) d.copy(dirB);
      camera.lookAt(look.copy(camera.position).add(d.normalize()));
    }
  };

  for (let i = 0; i < poses.length - 1; i++) {
    const seg = { t: 0 };
    const b = poses[i + 1];
    const dur = opts.reducedMotion ? 0.35 : b.duration ?? durations[i] ?? 2.5;
    tl.to(seg, {
      t: 1,
      duration: dur,
      ease: b.ease || 'power3.inOut',
      onUpdate: () => {
        lerpPose(poses[i], b, seg.t);
        opts.onProgress && opts.onProgress(i, seg.t);
      },
    });
  }

  let resolve;
  const promise = new Promise((r) => (resolve = r));
  tl.eventCallback('onComplete', () => resolve());
  tl.play();
  return {
    promise,
    kill() {
      tl.kill();
      resolve();
    },
    finish() {
      tl.progress(1);
    },
  };
}
