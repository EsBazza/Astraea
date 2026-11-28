import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { twoline2satrec, propagate, gstime, eciToGeodetic, degreesLat } from 'satellite.js';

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
});
