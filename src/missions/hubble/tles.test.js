import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { twoline2satrec, propagate, gstime, eciToGeodetic, degreesLat } from 'satellite.js';
import { angleDeg, radecToDir } from '../../math/frames.js';
import { TARGETS } from './targets.js';

const FILE = new URL('./hst-tles.local.json', import.meta.url);
const OBS = JSON.parse(readFileSync(new URL('./observations.json', import.meta.url), 'utf8')).observations;
const has = existsSync(FILE);

describe.skipIf(!has)('historical Hubble element sets (local Space-Track data)', () => {
  const { tles } = has ? JSON.parse(readFileSync(FILE, 'utf8')) : { tles: {} };

  it('covers the curated observations', () => {
    expect(Object.keys(tles).length).toBeGreaterThan(10);
  });

  it('propagates to a plausible Hubble position at each observation time', () => {
    for (const [id, s] of Object.entries(tles)) {
      const t = new Date((OBS[id].t_min - 40587) * 86400000);
      const pv = propagate(twoline2satrec(s.line1, s.line2), t);
      const alt = Math.hypot(pv.position.x, pv.position.y, pv.position.z) - 6378.137;
      expect(alt, id).toBeGreaterThan(450);
      expect(alt, id).toBeLessThan(650);
      const lat = degreesLat(eciToGeodetic(pv.position, gstime(t)).latitude);
      expect(Math.abs(lat), id).toBeLessThanOrEqual(28.8);
      expect(s.epochDeltaDays, id).toBeLessThanOrEqual(3);
    }
  });

  // Cross-check of MAST times + Space-Track orbits + frame math: Hubble was
  // observing at t_min, so the target cannot be behind Earth (HST keeps ~20°
  // from the bright limb). Measured minimum clearance: 23.5°.
  it('every target is clear of Earth at its observation time', () => {
    for (const t of TARGETS) {
      const s = tles[t.id];
      if (!s) continue;
      const time = new Date((OBS[t.id].t_min - 40587) * 86400000);
      const p = propagate(twoline2satrec(s.line1, s.line2), time).position;
      const pos = [p.x, p.y, p.z];
      const earthAngle = (Math.asin(6378.137 / Math.hypot(...pos)) * 180) / Math.PI;
      const ang = angleDeg(radecToDir(t.ra, t.dec), pos.map((v) => -v));
      expect(ang - earthAngle, t.id).toBeGreaterThan(15);
    }
  });
});
