import { describe, it, expect } from 'vitest';
import { pictureCentre, pictureLayers } from './hips.js';
import { TARGETS as HUBBLE } from '../missions/hubble/targets.js';
import { TARGETS as WEBB } from '../missions/webb/targets.js';
import { angleDeg, radecToDir } from '../math/basic.js';

const picture = { ra: 150, dec: 2, refX: 500, refY: 400, arcsecPerPx: 3.6, rotationDeg: 0, width: 1000, height: 800 };

describe('the centre of a registered picture', () => {
  it('is the reference position when that is in the middle', () => {
    const c = pictureCentre(picture);
    expect(c.ra).toBeCloseTo(150, 9);
    expect(c.dec).toBeCloseTo(2, 9);
  });

  it('follows the reference pixel: north is up, east is left', () => {
    // the reference pixel 100 px (0.1 deg) right of and below the middle
    const c = pictureCentre({ ...picture, refX: 600, refY: 500 });
    expect(c.dec).toBeCloseTo(2.1, 4);
    expect(c.ra).toBeCloseTo(150 + 0.1 / Math.cos((2.1 * Math.PI) / 180), 4);
  });

  it('turns with the picture', () => {
    // up is east: a reference pixel below the middle puts the middle to the east
    const c = pictureCentre({ ...picture, refY: 500, rotationDeg: 90 });
    expect(c.ra).toBeGreaterThan(150.09);
    expect(c.dec).toBeCloseTo(2, 3);
  });

  it('stays inside every curated picture, with the survey around it', () => {
    for (const t of [...HUBBLE, ...WEBB]) {
      const c = pictureCentre(t);
      const half = (Math.hypot(t.width, t.height) * t.arcsecPerPx) / 7200;
      expect(angleDeg(radecToDir(c.ra, c.dec), radecToDir(t.ra, t.dec)), t.id).toBeLessThan(half);
      const q = new URL(pictureLayers(t, 'x')[0].url, 'http://local').searchParams;
      expect(Number(q.get('ra')), t.id).toBeCloseTo(c.ra, 4);
    }
  });
});
