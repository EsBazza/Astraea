import { describe, it, expect } from 'vitest';
import webb from './index.js';
import { CURATED, TARGETS } from './targets.js';
import { resolvePointing } from '../../scene/pointing.js';
import { pictureCentre } from '../../data/hips.js';
import { angleDeg, radecToDir, threeToJ2000 } from '../../math/frames.js';
import * as THREE from 'three';

const SUNSHIELD = { min: 85, max: 135 }; // Webb's field of regard, degrees from the Sun

describe('webb gallery', () => {
  it('has every curated picture resolved', () => {
    expect(TARGETS.map((t) => t.id)).toEqual(CURATED.map((t) => t.id));
    expect(new Set(CURATED.map((t) => t.id)).size).toBe(CURATED.length);
  });

  it('finds the Hubble picture it names, of the same place', () => {
    for (const t of TARGETS.filter((x) => x.hubbleId)) {
      expect(t.hubble, t.id).toBeTruthy();
      const reach = (p) => (Math.hypot(p.width, p.height) * p.arcsecPerPx) / 7200; // half diagonal, degrees
      expect(angleDeg(radecToDir(t.ra, t.dec), radecToDir(t.hubble.ra, t.hubble.dec)), t.id).toBeLessThan(reach(t) + reach(t.hubble));
    }
  });
});

describe.each(TARGETS.map((t) => [t.id, t]))('webb %s', (id, t) => {
  it('was taken from around L2, within reach of the sunshield', async () => {
    const obs = await webb.getObservation(id);
    const away = obs.satellitePosition;
    const distance = Math.hypot(...away);
    expect(distance).toBeGreaterThan(1.1e6);
    expect(distance).toBeLessThan(1.9e6);
    expect(angleDeg(away, obs.extras.sun)).toBeGreaterThan(140); // beyond Earth, seen from the Sun
    // an independent check on the date: at a wrong one the target is often out of reach
    const toSun = obs.extras.sun.map((v, i) => v - away[i]);
    const angle = angleDeg(radecToDir(t.ra, t.dec), toSun);
    expect(angle).toBeGreaterThan(SUNSHIELD.min - 0.5);
    expect(angle).toBeLessThan(SUNSHIELD.max + 0.5);
  });

  it('points the mirror at the target and the sunshield at the Sun', async () => {
    const obs = await webb.getObservation(id);
    const { modelQuat } = resolvePointing(obs, webb.model);
    const axis = (v) => threeToJ2000(new THREE.Vector3(...v).applyQuaternion(modelQuat));
    const { ra, dec } = pictureCentre(t);
    expect(angleDeg(axis(webb.model.forward), radecToDir(ra, dec))).toBeLessThan(1e-4);
    const toSun = obs.extras.sun.map((v, i) => v - obs.satellitePosition[i]);
    // the underside leans to the Sun as far as the pointing allows
    expect(angleDeg(axis([0, -1, 0]), toSun)).toBeLessThan(45.6);
    expect(angleDeg(axis([1, 0, 0]), toSun)).toBeCloseTo(90, 3);
  });
});
