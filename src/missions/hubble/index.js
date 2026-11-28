// Hubble mission module: curated ESA/Hubble pictures with sky registration,
// MAST observation times, and Hubble's orbit (historical Space-Track elements
// when available locally, else current CelesTrak elements).
import { twoline2satrec, propagate } from 'satellite.js';
import { dateToMjd, mjdToDate, radecToDir, angleDeg } from '../../math/frames.js';
import { sunPositionKm } from '../../math/astro.js';
import { surveyLayer } from '../../data/hips.js';
import { getJson } from '../http.js';
import { TARGETS, esaUrls } from './targets.js';
import OBSERVATIONS from './observations.json';

// Historical element sets from Space-Track (scripts/pick-hst-tles.mjs). The file
// is local-only (git-ignored); the glob resolves to {} when it does not exist.
const localTles = Object.values(import.meta.glob('./hst-tles.local.json', { eager: true, import: 'default' }))[0];
const HISTORICAL_TLES = (localTles && localTles.tles) || {};

const HST_NORAD = '20580';
const TLE_VALID_DAYS = 14;
const SEARCH_RADIUS_DEG = 0.1;
const MS_DAY = 86400000;

let tlePromise = null;
function loadTle() {
  if (!tlePromise) {
    tlePromise = getJson(`/api/tle?catnr=${HST_NORAD}`).catch((err) => {
      tlePromise = null;
      throw err;
    });
  }
  return tlePromise;
}

function fmtUtc(date) {
  return date.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC');
}

function fmtRa(ra) {
  const h = ra / 15;
  const hh = Math.floor(h);
  const mm = Math.floor((h - hh) * 60);
  const ss = ((h - hh) * 60 - mm) * 60;
  return `${hh}h ${String(mm).padStart(2, '0')}m ${ss.toFixed(0).padStart(2, '0')}s`;
}
function fmtDec(dec) {
  const s = dec < 0 ? '−' : '+';
  const a = Math.abs(dec);
  const d = Math.floor(a);
  const m = Math.round((a - d) * 60);
  return `${s}${d}° ${String(m).padStart(2, '0')}′`;
}

/**
 * Observation record for a target: earliest HST science image of the field in
 * its year window. Pre-resolved from MAST by scripts/resolve-hubble.mjs (cone
 * searches take 30-60 s); falls back to a live MAST query via the proxy.
 */
async function findObservation(t) {
  const pre = OBSERVATIONS.observations[t.id];
  if (pre) return pre;
  return queryMast(t);
}

async function queryMast(t) {
  const from = dateToMjd(new Date(Date.UTC(t.years[0], 0, 1)));
  const to = dateToMjd(new Date(Date.UTC(t.years[1] + 1, 0, 1)));
  const params = `ra=${t.ra}&dec=${t.dec}&radius=${SEARCH_RADIUS_DEG}`;
  try {
    let r = await getJson(`/api/mast?op=observations&${params}&from=${from.toFixed(3)}&to=${to.toFixed(3)}`);
    if (r.earliest) return { ...r.earliest, inWindow: true };
    r = await getJson(`/api/mast?op=observations&${params}`);
    if (r.earliest) return { ...r.earliest, inWindow: false };
  } catch (err) {
    console.warn('MAST lookup failed', err);
  }
  return null;
}

/** The picture as a registered sky layer, plus a wider survey cutout under it. */
function skyLayers(t) {
  const urls = esaUrls(t.esaId);
  const imageFovDeg = (Math.max(t.width, t.height) * t.arcsecPerPx) / 3600;
  const surveyFov = Math.min(8, Math.max(0.25, imageFovDeg * 4));
  return [
    surveyLayer(t.ra, t.dec, surveyFov),
    {
      kind: 'image',
      url: urls.screen,
      ra: t.ra,
      dec: t.dec,
      refX: t.refX,
      refY: t.refY,
      arcsecPerPx: t.arcsecPerPx,
      rotationDeg: t.rotationDeg,
      width: t.width,
      height: t.height,
      feather: 0.03,
      credit: t.credit,
    },
  ];
}

/** @type {import('../types.js').Mission} */
export default {
  id: 'hubble',
  label: 'Hubble',
  subtitle: 'Deep space from low Earth orbit',
  query: { type: 'none' },

  model: {
    url: '/models/hubble.glb',
    // After the GLB's own root rotation, the telescope aperture (narrow forward
    // light shield) faces +Y; the aft shroud is at -Y.
    forward: [0, 1, 0],
    up: [1, 0, 0],
    credit: 'Hubble model: NASA 3D Resources',
  },

  async defaultQuery() {
    return {};
  },

  async listPhotos() {
    return TARGETS.map((t) => {
      const urls = esaUrls(t.esaId);
      return {
        id: t.id,
        title: t.title,
        subtitle: t.years[0] === t.years[1] ? String(t.years[0]) : `${t.years[0]}–${t.years[1]}`,
        timestamp: null,
        thumbUrl: urls.thumb,
        imageUrl: urls.screen,
      };
    });
  },

  async getObservation(photoId) {
    const t = TARGETS.find((x) => x.id === photoId);
    if (!t) throw new Error(`Unknown Hubble target ${photoId}`);
    const urls = esaUrls(t.esaId);
    const approxNotes = [];

    // Prefer the historical element set (epoch within ~3 days of the observation).
    const hist = HISTORICAL_TLES[photoId];
    const [obs, tle] = await Promise.all([findObservation(t), hist ? Promise.resolve(null) : loadTle()]);

    let timestamp;
    if (obs) {
      timestamp = mjdToDate(obs.t_min);
      if (obs.inWindow === false) approxNotes.push('Observation time is the earliest HST image of this field, which may predate this picture.');
    } else {
      timestamp = new Date(Date.UTC(t.years[0], 6, 1));
      approxNotes.push('Observation time unavailable from MAST; using the middle of the year.');
    }

    // Orbit: a TLE is only accurate for ~2 weeks around its epoch, so older
    // times without a historical element set give an illustrative position.
    const satrec = hist ? twoline2satrec(hist.line1, hist.line2) : twoline2satrec(tle.line1, tle.line2);
    const epoch = mjdToDate(satrec.jdsatepoch + (satrec.jdsatepochF || 0) - 2400000.5);
    const ageDays = Math.abs(timestamp - epoch) / MS_DAY;
    let pv;
    if (ageDays <= TLE_VALID_DAYS) {
      pv = propagate(satrec, timestamp);
    } else {
      // SGP4 diverges (or errors) years away from the epoch. Propagate to the same
      // time of day near the epoch, at the nearest point in the orbit from which
      // the target is not hidden by Earth (~20° bright-limb avoidance).
      const shift = Math.round((timestamp - epoch) / MS_DAY) * MS_DAY;
      const base = timestamp.getTime() - shift;
      const dirJ = radecToDir(t.ra, t.dec);
      for (let k = 0; k <= 100; k++) {
        const minutes = k % 2 ? (k + 1) / 2 : -k / 2;
        const cand = propagate(satrec, new Date(base + minutes * 60000));
        if (!cand || !cand.position) continue;
        if (!pv) pv = cand;
        const pos = [cand.position.x, cand.position.y, cand.position.z];
        const r = Math.hypot(...pos);
        const earthAngle = (Math.asin(6378.137 / r) * 180) / Math.PI;
        if (angleDeg(dirJ, pos.map((v) => -v)) > earthAngle + 20) {
          pv = cand;
          break;
        }
      }
    }
    if (!pv || !pv.position || !Number.isFinite(pv.position.x)) {
      throw new Error('Could not compute the Hubble orbit position');
    }
    if (ageDays > TLE_VALID_DAYS) {
      approxNotes.push(
        `Orbit position is approximate: built from current orbital elements (epoch ${epoch.toISOString().slice(0, 10)}), ${Math.round(ageDays).toLocaleString('en-US')} days from the observation. Altitude and inclination are right; Hubble's place along its orbit is illustrative, chosen where the target is in view.`,
      );
    }
    const p = pv.position;
    const satellitePosition = [p.x, p.y, p.z]; // TEME ≈ J2000 (~0.3°)
    const altKm = Math.hypot(...satellitePosition) - 6378.137;
    const fovW = (t.width * t.arcsecPerPx) / 60;
    const fovH = (t.height * t.arcsecPerPx) / 60;

    return {
      missionId: 'hubble',
      photoId,
      timestamp,
      satellitePosition,
      approximate: approxNotes.length > 0,
      approxNotes,
      pointing: { type: 'radec', ra: t.ra, dec: t.dec },
      extras: {
        scale: 'LEO',
        sun: sunPositionKm(timestamp),
        target: t.title,
        instrument: obs ? obs.instrument_name : 'Unknown',
        satelliteName: 'Hubble Space Telescope',
        fovDeg: 6, // used only when no sky layers are present
        revealMode: 'sky', // end in the 3D sky on the registered picture
        skyLayers: skyLayers(t),
        imageUrl: urls.screen,
        credit: `${t.credit} (ESA/Hubble, CC BY 4.0). Sky survey: DSS2 via CDS.`,
        sourceUrl: urls.page,
        metadata: [
          ['Target', t.title + (t.note ? ` (${t.note})` : '')],
          ['Sky position', `RA ${fmtRa(t.ra)}, Dec ${fmtDec(t.dec)}`],
          ['Field of view', `${fovW.toFixed(2)}′ × ${fovH.toFixed(2)}′`],
          ['Observed', fmtUtc(timestamp) + (obs ? '' : ' (approx.)')],
          ['Instrument', obs ? `${obs.instrument_name}${obs.filters ? ' · ' + obs.filters : ''}` : '—'],
          ['MAST observation', obs ? obs.obs_id : '—'],
          ['Altitude', `${Math.round(altKm)} km`],
          ['Orbit data', hist ? 'Space-Track.org / USSPACECOM (historical)' : 'CelesTrak (current elements)'],
          ['Picture', `ESA/Hubble ${t.esaId}`],
        ],
      },
    };
  },
};
