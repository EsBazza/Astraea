// Hubble's position at a given time, shared by the curated gallery, search
// results and archive mode. Element sources, best first:
//   1. pre-picked historical elements (hst-tles.local.json, curated targets)
//   2. the local Space-Track history via /api/hst-tle (only on the machine holding it)
//   3. current CelesTrak elements -> approximate position, labelled as such
import { mjdToDate, radecToDir, angleDeg } from '../../math/basic.js';
// satellite.js (SGP4) is loaded on first use, keeping it out of the first-load bundle.
import { getJson } from '../http.js';

const TLE_VALID_DAYS = 14;
const TRACK_MINUTES = 48;
const MS_DAY = 86400000;

const RETRY_MS = 60000; // after a failure, how long the built-in elements stand in
let currentTle = null;
let retryAt = Infinity;
// Built-in fallback if /api/tle is unreachable (CelesTrak, 2026-11-28). Old
// observations already use illustrative positions; for "now" it drifts by a
// few km a day, so it only stands in until the server answers again.
const FALLBACK_TLE = {
  name: 'HST',
  line1: '1 20580U 90037B   26332.28148796  .00004458  00000+0  13096-3 0  9997',
  line2: '2 20580  28.4745  37.6224 0002320 164.6424 195.4243 15.32438599813756',
  fallback: true,
};

export function loadCurrentTle() {
  if (Date.now() >= retryAt) {
    currentTle = null; // try the server again
    retryAt = Infinity;
  }
  if (!currentTle) {
    currentTle = getJson('/api/tle?catnr=20580', { timeoutMs: 25000 }).catch((err) => {
      console.warn('Current orbit unavailable, using the built-in elements', err);
      retryAt = Date.now() + RETRY_MS;
      return FALLBACK_TLE;
    });
  }
  return currentTle;
}

let noLocalHistory = false; // the server has no orbit history file (e.g. the public site)
async function historicalTle(time) {
  if (noLocalHistory) return null;
  try {
    return await getJson(`/api/hst-tle?t=${encodeURIComponent(time.toISOString())}`);
  } catch (err) {
    if (/No local orbit history/.test(err.message)) noLocalHistory = true; // stop asking
    return null; // or nothing near that time
  }
}

/**
 * @param {{ time: Date, ra: number, dec: number, preTle?: {line1:string,line2:string} }} args
 * @returns {Promise<{ position: number[], altKm: number, historical: boolean, approxNotes: string[] }>}
 */
export async function hubbleAt({ time, ra, dec, preTle }) {
  const { twoline2satrec, propagate } = await import('satellite.js');
  const approxNotes = [];
  let tle = preTle || (await historicalTle(time));
  const historical = !!tle;
  if (!tle) tle = await loadCurrentTle();

  const satrec = twoline2satrec(tle.line1, tle.line2);
  const epoch = mjdToDate(satrec.jdsatepoch + (satrec.jdsatepochF || 0) - 2400000.5);
  const ageDays = Math.abs(time - epoch) / MS_DAY;
  let pv;
  let centerMs = time.getTime(); // the propagation time standing in for `time`
  if (ageDays <= TLE_VALID_DAYS) {
    pv = propagate(satrec, time);
  } else {
    // SGP4 diverges (or errors) years away from the epoch. Propagate to the same
    // time of day near the epoch, at the nearest point in the orbit from which
    // the target is not hidden by Earth (~20° bright-limb avoidance).
    const shift = Math.round((time - epoch) / MS_DAY) * MS_DAY;
    const base = time.getTime() - shift;
    const dirJ = radecToDir(ra, dec);
    for (let k = 0; k <= 100; k++) {
      const minutes = k % 2 ? (k + 1) / 2 : -k / 2;
      const cand = propagate(satrec, new Date(base + minutes * 60000));
      if (!cand || !cand.position) continue;
      if (!pv) {
        pv = cand;
        centerMs = base + minutes * 60000;
      }
      const pos = [cand.position.x, cand.position.y, cand.position.z];
      const earthAngle = (Math.asin(6378.137 / Math.hypot(...pos)) * 180) / Math.PI;
      if (angleDeg(dirJ, pos.map((v) => -v)) > earthAngle + 20) {
        pv = cand;
        centerMs = base + minutes * 60000;
        break;
      }
    }
    approxNotes.push(
      `Approximate orbit: the nearest orbital elements are ${Math.round(ageDays).toLocaleString('en-US')} days away, so this shows Hubble's orbit as of that element set, not at the time of the image. The inclination is right, but the altitude and the position along the orbit are illustrative.`,
    );
  }
  if (!pv || !pv.position || !Number.isFinite(pv.position.x)) {
    throw new Error('Could not compute the Hubble orbit position');
  }
  const position = [pv.position.x, pv.position.y, pv.position.z]; // TEME ≈ J2000 (~0.3°)
  // One orbit (~95 min) either side, a point a minute, for the orbit scrubber.
  const track = { startMin: -TRACK_MINUTES, stepMin: 1, positions: [] };
  for (let m = -TRACK_MINUTES; m <= TRACK_MINUTES; m++) {
    const p = propagate(satrec, new Date(centerMs + m * 60000));
    track.positions.push(p && p.position ? [p.position.x, p.position.y, p.position.z] : position);
  }
  return {
    position,
    track,
    altKm: Math.hypot(...position) - 6378.137,
    historical: historical && ageDays <= TLE_VALID_DAYS,
    approxNotes,
  };
}

export function fmtUtc(date) {
  return date.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC');
}

// Round once to whole units, then split, so 59.6 s carries into the next minute
// instead of printing "60s".
export function fmtRa(ra) {
  const total = Math.round((((ra % 360) + 360) % 360) * 240) % 86400; // seconds of time
  const hh = Math.floor(total / 3600);
  const mm = Math.floor((total % 3600) / 60);
  const ss = total % 60;
  return `${hh}h ${String(mm).padStart(2, '0')}m ${String(ss).padStart(2, '0')}s`;
}

export function fmtDec(dec) {
  const total = Math.round(Math.abs(dec) * 60); // arcminutes
  const s = dec < 0 && total > 0 ? '−' : '+';
  return `${s}${Math.floor(total / 60)}° ${String(total % 60).padStart(2, '0')}′`;
}
