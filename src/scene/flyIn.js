// Camera animation: overview -> over-the-shoulder chase -> instrument point of view.
import * as THREE from 'three';
import gsap from 'gsap';

/**
 * @typedef {{ position: THREE.Vector3, target: THREE.Vector3, fov: number, up?: THREE.Vector3 }} Pose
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
  return { position: camera.position.clone(), target: target.clone(), fov: camera.fov };
}

/**
 * Animate through a list of poses. FOV is interpolated logarithmically so a
 * 40° -> 0.6° zoom feels even.
 * @param {THREE.PerspectiveCamera} camera
 * @param {Pose[]} poses             first pose = start
 * @param {number[]} durations       seconds per segment (poses.length - 1)
 * @param {{ onProgress?: (segment:number, t:number) => void, reducedMotion?: boolean }} [opts]
 * @returns {{ promise: Promise<void>, kill: () => void, finish: () => void }}
 */
export function animatePoses(camera, poses, durations, opts = {}) {
  const state = { seg: 0, t: 0 };
  const tl = gsap.timeline({ paused: true });
  const lerpPose = (a, b, t) => {
    camera.position.lerpVectors(a.position, b.position, t);
    const target = new THREE.Vector3().lerpVectors(a.target, b.target, t);
    camera.fov = Math.exp(Math.log(a.fov) + (Math.log(b.fov) - Math.log(a.fov)) * t);
    camera.updateProjectionMatrix();
    if (a.up && b.up) camera.up.lerpVectors(a.up, b.up, t).normalize(); // roll smoothly
    camera.lookAt(target);
  };

  for (let i = 0; i < poses.length - 1; i++) {
    const seg = { t: 0 };
    const dur = opts.reducedMotion ? 0.35 : durations[i];
    tl.to(seg, {
      t: 1,
      duration: dur,
      ease: i === 0 ? 'power2.inOut' : 'power3.inOut',
      onUpdate: () => {
        state.seg = i;
        state.t = seg.t;
        lerpPose(poses[i], poses[i + 1], seg.t);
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
