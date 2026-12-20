import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { followCraft } from './flyIn.js';

describe('followCraft', () => {
  // a craft on an inclined circular orbit, 100 km per unit like the LEO scene
  const r = 68.5;
  const at = (deg) => {
    const a = (deg * Math.PI) / 180;
    return new THREE.Vector3(Math.cos(a), Math.sin(a) * Math.sin(0.5), -Math.sin(a) * Math.cos(0.5)).multiplyScalar(r);
  };

  it('keeps the craft framed, and the camera above the ground, for a whole orbit', () => {
    const camera = new THREE.PerspectiveCamera(34, 1.6, 0.002, 1e5);
    let craft = at(0);
    const target = craft.clone();
    camera.position.copy(craft).add(new THREE.Vector3(-2, 8, 0));
    camera.lookAt(target);
    const dist = camera.position.distanceTo(craft);
    const height = camera.position.length();
    for (let deg = 4; deg <= 360; deg += 4) {
      const next = at(deg);
      followCraft(camera, target, craft, next);
      craft = next;
      camera.updateMatrixWorld(true);
      const ndc = craft.clone().project(camera);
      expect(Math.hypot(ndc.x, ndc.y), `${deg}°`).toBeLessThan(1e-3);
      expect(camera.position.distanceTo(craft)).toBeCloseTo(dist, 6);
      expect(camera.position.length()).toBeCloseTo(height, 6);
      expect(target.distanceTo(craft)).toBeLessThan(1e-6);
    }
  });

  it('follows a change in altitude', () => {
    const camera = new THREE.PerspectiveCamera(34, 1.6, 0.002, 1e5);
    const from = at(0);
    const to = at(5).multiplyScalar(1.01);
    const target = from.clone();
    camera.position.copy(from).add(new THREE.Vector3(0, 8, 0));
    followCraft(camera, target, from, to);
    expect(target.distanceTo(to)).toBeLessThan(1e-6);
    expect(camera.position.distanceTo(to)).toBeCloseTo(8, 6);
  });
});
