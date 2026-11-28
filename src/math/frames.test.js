import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { Quaternion, Vector3 } from 'three';
import { twoline2satrec, propagate, gstime, eciToGeodetic, degreesLat } from 'satellite.js';
import {
  j2000ToThree,
  threeToJ2000,
  epicQuat,
  bodyToThreeQuat,
  rotateToJ2000,
  radecToDir,
  dirToRadec,
  gmstRad,
  mjdToDate,
  dateToMjd,
  j2000ToLatLon,
  latLonToJ2000,
  angleDeg,
  greatCircleDeg,
  raySphere,
  axisCorrection,
  epicFilenameTime,
} from './frames.js';
import { sunPositionKm } from './astro.js';

const SAMPLES = new URL('../../docs/samples/', import.meta.url);
const epicSamples = readdirSync(SAMPLES)
  .filter((f) => /^epic_natural_(\d{4}-\d{2}-\d{2}|latest)\.json$/.test(f))
  .flatMap((f) => JSON.parse(readFileSync(new URL(f, SAMPLES), 'utf8')));
const vec = (o) => [o.x, o.y, o.z];
const close = (a, b, eps = 1e-9) => a.every((v, i) => Math.abs(v - b[i]) < eps);

describe('axis conversion', () => {
  it('maps J2000 Z (north) to Three +Y and X to X', () => {
    expect(close(j2000ToThree([0, 0, 1]).toArray(), [0, 1, 0])).toBe(true);
    expect(close(j2000ToThree([1, 0, 0]).toArray(), [1, 0, 0])).toBe(true);
    expect(close(j2000ToThree([0, 1, 0]).toArray(), [0, 0, -1])).toBe(true);
  });

  it('round-trips', () => {
    const v = [123.4, -567.8, 9.1];
    expect(close(threeToJ2000(j2000ToThree(v)), v)).toBe(true);
  });

  it('is a proper rotation (preserves handedness)', () => {
    const x = j2000ToThree([1, 0, 0]);
    const y = j2000ToThree([0, 1, 0]);
    const z = j2000ToThree([0, 0, 1]);
    expect(new Vector3().crossVectors(x, y).distanceTo(z)).toBeLessThan(1e-12);
  });

  it('bodyToThreeQuat agrees with rotating in J2000 and converting', () => {
    const q = new Quaternion(0.3, -0.2, 0.5, 0.8).normalize();
    const body = [0.2, 0.7, -0.4];
    const viaJ2000 = j2000ToThree(rotateToJ2000(q, body));
    const direct = new Vector3(...body).applyQuaternion(bodyToThreeQuat(q));
    expect(viaJ2000.distanceTo(direct)).toBeLessThan(1e-12);
  });

  it('puts Polaris near the Three +Y pole', () => {
    const p = j2000ToThree(radecToDir(37.95, 89.264));
    expect(angleDeg(p.toArray(), [0, 1, 0])).toBeLessThan(1);
  });

  it('RA/Dec round-trips', () => {
    const { ra, dec } = dirToRadec(radecToDir(274.688, -13.792));
    expect(ra).toBeCloseTo(274.688, 9);
    expect(dec).toBeCloseTo(-13.792, 9);
  });
});

describe('time helpers', () => {
  it('converts MJD', () => {
    expect(mjdToDate(51544.5).toISOString()).toBe('2000-01-01T12:00:00.000Z');
    expect(dateToMjd(new Date('2000-01-01T12:00:00Z'))).toBeCloseTo(51544.5, 9);
  });

  it('parses EPIC filename timestamps', () => {
    expect(epicFilenameTime('epic_1b_20261125001751').toISOString()).toBe('2026-11-25T00:17:51.000Z');
    expect(epicFilenameTime('nope')).toBeNull();
  });
});

describe('model axis correction', () => {
  it('maps model forward/up onto body forward/up', () => {
    const q = axisCorrection([0, 0, 1], [0, 1, 0], [1, 0, 0], [0, 0, 1]);
    expect(new Vector3(0, 0, 1).applyQuaternion(q).distanceTo(new Vector3(1, 0, 0))).toBeLessThan(1e-9);
    expect(new Vector3(0, 1, 0).applyQuaternion(q).distanceTo(new Vector3(0, 0, 1))).toBeLessThan(1e-9);
  });
});

// ---- Regression tests of the empirical findings in docs/FINDINGS.md ----

describe('EPIC attitude convention (q3 scalar, active body->J2000, boresight +X)', () => {
  it(`has samples (${epicSamples.length})`, () => {
    expect(epicSamples.length).toBeGreaterThanOrEqual(5);
  });

  // The very first commissioning images (June 2015) carry a coarse attitude
  // (~0.36° off-axis); routine operations are ~0.01°.
  const routine = epicSamples.filter((e) => !e.date.startsWith('2015-06'));

  it('boresight points at Earth within 1° for every sample (incl. commissioning)', () => {
    for (const e of epicSamples) {
      const pos = vec(e.dscovr_j2000_position);
      const toEarth = pos.map((v) => -v);
      const bore = rotateToJ2000(epicQuat(e.attitude_quaternions), [1, 0, 0]);
      expect(angleDeg(bore, toEarth), e.image).toBeLessThan(1);
    }
  });

  it('routine ops: boresight within 0.05° of the photo centroid as seen from DSCOVR', () => {
    expect(routine.length).toBeGreaterThanOrEqual(5);
    for (const e of routine) {
      const pos = vec(e.dscovr_j2000_position);
      const bore = rotateToJ2000(epicQuat(e.attitude_quaternions), [1, 0, 0]);
      const t = epicFilenameTime(e.image);
      const { lat, lon } = e.centroid_coordinates;
      const c = latLonToJ2000(lat, lon, gmstRad(t)).map((v) => v * 6371);
      const toCentroid = c.map((v, i) => v - pos[i]);
      expect(angleDeg(bore, toCentroid), e.image).toBeLessThan(0.05);
    }
  });

  it('routine ops: boresight hits Earth within 5° of centroid on the surface', () => {
    // 0.01° of pointing at 1.5 Mkm is ~1° of arc on Earth, so surface error is
    // pointing noise magnified ~235x.
    const errs = routine.map((e) => {
      const pos = vec(e.dscovr_j2000_position);
      const bore = rotateToJ2000(epicQuat(e.attitude_quaternions), [1, 0, 0]);
      const hit = raySphere(pos, bore, 6371);
      expect(hit, e.image).not.toBeNull();
      const ll = j2000ToLatLon(hit, gmstRad(epicFilenameTime(e.image)));
      return greatCircleDeg(ll, e.centroid_coordinates);
    });
    errs.sort((a, b) => a - b);
    expect(errs[Math.floor(errs.length / 2)]).toBeLessThan(3); // median
    expect(errs[errs.length - 1]).toBeLessThan(8); // worst case
  });

  it('Earth→satellite vector exits within 1° of the centroid (M2 check)', () => {
    for (const e of epicSamples) {
      const ll = j2000ToLatLon(vec(e.dscovr_j2000_position), gmstRad(epicFilenameTime(e.image)));
      expect(greatCircleDeg(ll, e.centroid_coordinates), e.image).toBeLessThan(1);
    }
  });

  it('satellite sits on the sunlit side (Sun–Earth–DSCOVR angle < 15°)', () => {
    for (const e of epicSamples) {
      expect(angleDeg(vec(e.dscovr_j2000_position), vec(e.sun_j2000_position))).toBeLessThan(15);
    }
  });

  it('low-precision Sun agrees with EPIC sun vector within 0.5° (of-date vs J2000)', () => {
    for (const e of epicSamples) {
      const t = new Date(e.date.replace(' ', 'T') + 'Z');
      expect(angleDeg(sunPositionKm(t), vec(e.sun_j2000_position))).toBeLessThan(0.5);
    }
  });
});

describe('Hubble orbit from TLE', () => {
  const [, l1, l2] = readFileSync(new URL('celestrak_hst.tle', SAMPLES), 'utf8').split(/\r?\n/).map((s) => s.trim());
  const satrec = twoline2satrec(l1, l2);

  it('stays within the 28.5° inclination band over a day', () => {
    const epoch = mjdToDate(satrec.jdsatepoch - 2400000.5);
    for (let m = 0; m < 1440; m += 7) {
      const t = new Date(epoch.getTime() + m * 60000);
      const pv = propagate(satrec, t);
      const geo = eciToGeodetic(pv.position, gstime(t));
      // Geodetic latitude runs slightly above the 28.47° geocentric inclination.
      expect(Math.abs(degreesLat(geo.latitude))).toBeLessThanOrEqual(28.8);
      const r = Math.hypot(pv.position.x, pv.position.y, pv.position.z);
      expect(r - 6378).toBeGreaterThan(400);
      expect(r - 6378).toBeLessThan(650);
    }
  });
});
