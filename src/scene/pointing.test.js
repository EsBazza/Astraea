import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { createPointingVisual } from './pointing.js';

// LEO scale: 100 km per scene unit, like the Hubble preset.
const R = 63.78;
const skyRadius = 4e4;
const satPos = new THREE.Vector3(68.4, 0, 0); // ~460 km up

function look(dir) {
  return createPointingVisual({ satPos, dir: dir.clone().normalize(), earthRadius: R, fovDeg: 6, skyRadius });
}

describe('createPointingVisual', () => {
  it('a target low over the horizon (approximate Hubble orbits) is a sky view', () => {
    // 1.2° below the local horizontal, i.e. ~20° above Earth's limb, still "toward" Earth
    const dir = new THREE.Vector3(-Math.sin(1.2 * THREE.MathUtils.DEG2RAD), 1, 0);
    const v = look(dir);
    expect(v.kind).toBe('line');
    // the instrument camera sits 1.8 units ahead of the spacecraft: its target must be far beyond that
    expect(v.lookTarget.distanceTo(satPos)).toBeGreaterThan(1000);
  });

  it('looking straight down is an Earth view ending on the surface', () => {
    const v = look(new THREE.Vector3(-1, 0, 0));
    expect(v.kind).toBe('cone');
    expect(v.hitPoint).not.toBeNull();
    expect(v.hitPoint.length()).toBeCloseTo(R, 1);
  });

  it('a line of sight that grazes the limb counts as looking at Earth', () => {
    // tangent to a sphere just above the surface (miss distance 1.02 R)
    const miss = R * 1.02;
    const ang = Math.asin(miss / satPos.length());
    const v = look(new THREE.Vector3(-Math.cos(ang), Math.sin(ang), 0));
    expect(v.kind).toBe('cone');
  });

  it('looking away from Earth is a sky view', () => {
    expect(look(new THREE.Vector3(1, 0.2, 0)).kind).toBe('line');
  });
});
