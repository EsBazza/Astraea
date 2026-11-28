// Hubble's position at a given time, shared by the curated gallery, search
// results and archive mode. Element sources, best first:
//   1. pre-picked historical elements (hst-tles.local.json, curated targets)
//   2. the local Space-Track history via /api/hst-tle (only on the machine holding it)
//   3. current CelesTrak elements -> approximate position, labelled as such
import { mjdToDate, radecToDir, angleDeg } from '../../math/basic.js';
// satellite.js (SGP4) is loaded on first use, keeping it out of the first-load bundle.
import { getJson } from '../http.js';

const TLE_VALID_DAYS = 14;
const MS_DAY = 86400000;

let currentTle = null;
function loadCurrentTle() {
  if (!currentTle) {
    currentTle = getJson('/api/tle?catnr=20580').catch((err) => {
      currentTle = null;
      throw err;
    });
  }
  return currentTle;
}

async function historicalTle(time) {
  try {
    return await getJson(`/api/hst-tle?t=${encodeURIComponent(time.toISOString())}`);
  } catch {
    return null; // no local history (e.g. deployed build) or nothing near that time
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
      if (!pv) pv = cand;
      const pos = [cand.position.x, cand.position.y, cand.position.z];
      const earthAngle = (Math.asin(6378.137 / Math.hypot(...pos)) * 180) / Math.PI;
      if (angleDeg(dirJ, pos.map((v) => -v)) > earthAngle + 20) {
        pv = cand;
        break;
      }
    }
    approxNotes.push(
      `Orbit position is approximate: built from current orbital elements (epoch ${epoch.toISOString().slice(0, 10)}), ${Math.round(ageDays).toLocaleString('en-US')} days from the observation. Altitude and inclination are right; Hubble's place along its orbit is illustrative, chosen where the target is in view.`,
    );
  }
  if (!pv || !pv.position || !Number.isFinite(pv.position.x)) {
    throw new Error('Could not compute the Hubble orbit position');
  }
  const position = [pv.position.x, pv.position.y, pv.position.z]; // TEME ≈ J2000 (~0.3°)
  return {
    position,
    altKm: Math.hypot(...position) - 6378.137,
    historical: historical && ageDays <= TLE_VALID_DAYS,
    approxNotes,
  };
}

export function fmtUtc(date) {
  return date.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC');
}

export function fmtRa(ra) {
  const h = ra / 15;
  const hh = Math.floor(h);
  const mm = Math.floor((h - hh) * 60);
  const ss = ((h - hh) * 60 - mm) * 60;
  return `${hh}h ${String(mm).padStart(2, '0')}m ${ss.toFixed(0).padStart(2, '0')}s`;
}

export function fmtDec(dec) {
  const s = dec < 0 ? '−' : '+';
  const a = Math.abs(dec);
  const d = Math.floor(a);
  const m = Math.round((a - d) * 60);
  return `${s}${d}° ${String(m).padStart(2, '0')}′`;
}
