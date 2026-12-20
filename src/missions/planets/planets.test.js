import { describe, it, expect } from 'vitest';
import * as A from 'astronomy-engine';
import planets, { positionAngle, BODIES, hasSunImage } from './index.js';

describe('planets geometry', () => {
  it('solar P angle (tilt of the Sun’s axis on the sky) stays within ±26.3° over a year', () => {
    let min = 90;
    let max = -90;
    for (let d = 0; d < 365; d += 5) {
      const t = new Date(Date.UTC(2026, 0, 1) + d * 86400000);
      const eq = A.Equator('Sun', t, new A.Observer(0, 0, 0), false, true);
      const n = A.RotationAxis('Sun', t).north;
      const pa = positionAngle([n.x, n.y, n.z], eq.ra * 15, eq.dec);
      min = Math.min(min, pa);
      max = Math.max(max, pa);
    }
    expect(max).toBeLessThan(26.5);
    expect(min).toBeGreaterThan(-26.5);
    // and it really swings through both signs during the year
    expect(max).toBeGreaterThan(24);
    expect(min).toBeLessThan(-24);
  });

  it('apparent diameters are in the known ranges', () => {
    const t = new Date('2026-11-28T20:00:00Z');
    const obs = new A.Observer(51.48, 0, 0);
    const arcsec = (name) => {
      const b = BODIES.find((x) => x.name === name);
      const eq = A.Equator(name, t, obs, false, true);
      return (2 * Math.asin(b.radiusKm / (eq.dist * 149597870.7)) * 180 * 3600) / Math.PI;
    };
    expect(arcsec('Sun')).toBeGreaterThan(1880); // 31.5′–32.5′
    expect(arcsec('Sun')).toBeLessThan(1960);
    expect(arcsec('Jupiter')).toBeGreaterThan(29); // 29″–50″
    expect(arcsec('Jupiter')).toBeLessThan(51);
    expect(arcsec('Neptune')).toBeGreaterThan(2.1); // ~2.2″–2.4″
    expect(arcsec('Neptune')).toBeLessThan(2.5);
  });

  it('Galilean moons stay within ~27 Jupiter radii of the planet', () => {
    const jm = A.JupiterMoons(new Date('2026-11-28T20:00:00Z'));
    for (const k of ['io', 'europa', 'ganymede', 'callisto']) {
      const r = Math.hypot(jm[k].x, jm[k].y, jm[k].z) * 149597870.7;
      expect(r / 71492, k).toBeLessThan(27.5);
    }
  });
});

describe('the Sun', () => {
  const at = async (t) => {
    planets._lastQuery = { t, lat: 14.6, lon: 121, place: 'Manila' };
    return (await planets.getObservation('sun')).extras;
  };

  it('is the SDO image when there is one', async () => {
    const x = await at('2024-05-11T04:00:00Z');
    expect(x.skyLayers.map((l) => l.kind)).toEqual(['image']);
    expect(x.skyBodies).toHaveLength(0);
    expect(x.imageCaption).toContain('nearest to this time');
  });

  it('is a plain disc, and says so, before SDO and in the future', async () => {
    for (const t of ['1999-08-11T10:00:00Z', new Date(Date.now() + 30 * 86400000).toISOString()]) {
      expect(hasSunImage(new Date(t))).toBe(false);
      const x = await at(t);
      expect(x.skyLayers).toHaveLength(0);
      expect(x.skyBodies).toHaveLength(1);
      expect(x.skyBodies[0].selfLit).toBe(true);
      expect(x.imageCaption).toContain('plain disc');
      expect(x.credit).not.toContain('SDO');
    }
  });
});
