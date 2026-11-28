// Hubble mission: ESA/Hubble pictures with sky registration (curated list by
// default, any picture via search), MAST observation times, Hubble's orbit.
import { dateToMjd, mjdToDate } from '../../math/basic.js';
import { sunPositionKm } from '../../math/astro.js';
import { surveyLayer, prefetchLayer } from '../../data/hips.js';
import { getJson } from '../http.js';
import { TARGETS, esaUrls } from './targets.js';
import { hubbleAt, fmtUtc, fmtRa, fmtDec } from './orbit.js';
import OBSERVATIONS from './observations.json';

// Historical element sets for the curated targets (scripts/pick-hst-tles.mjs).
// Local-only (git-ignored); the glob resolves to {} when the file is absent.
const localTles = Object.values(import.meta.glob('./hst-tles.local.json', { eager: true, import: 'default' }))[0];
const HISTORICAL_TLES = (localTles && localTles.tles) || {};

const SEARCH_RADIUS_DEG = 0.1;
const searchCache = new Map(); // photoId -> search result

async function queryMast(t) {
  const params = `ra=${t.ra}&dec=${t.dec}&radius=${SEARCH_RADIUS_DEG}`;
  if (t.years) {
    const from = dateToMjd(new Date(Date.UTC(t.years[0], 0, 1)));
    const to = dateToMjd(new Date(Date.UTC(t.years[1] + 1, 0, 1)));
    const r = await getJson(`/api/mast?op=observations&${params}&from=${from.toFixed(3)}&to=${to.toFixed(3)}`, { timeoutMs: 130000 });
    if (r.earliest) return { ...r.earliest, inWindow: true };
  }
  const r = await getJson(`/api/mast?op=observations&${params}`, { timeoutMs: 130000 });
  return r.earliest ? { ...r.earliest, inWindow: false } : null;
}

/** The picture as a registered sky layer, plus a wider survey cutout under it. */
function skyLayers(t) {
  const imageFovDeg = (Math.max(t.width, t.height) * t.arcsecPerPx) / 3600;
  const surveyFov = Math.min(8, Math.max(0.25, imageFovDeg * 4));
  return [
    surveyLayer(t.ra, t.dec, surveyFov),
    {
      kind: 'image',
      url: esaUrls(t.esaId).screen,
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

/** Build the Observation for a registered picture `t` observed by MAST record `obs`. */
async function buildObservation(photoId, t, obs, preTle, extraNotes = []) {
  const approxNotes = [...extraNotes];
  let timestamp;
  if (obs) {
    timestamp = mjdToDate(obs.t_min);
    if (obs.inWindow === false) approxNotes.push('Observation time is the earliest HST image of this field, which may predate this picture.');
  } else {
    timestamp = new Date(Date.UTC((t.years && t.years[0]) || t.releaseYear || 2010, 6, 1));
    approxNotes.push('Observation time unavailable from MAST; using the middle of the year.');
  }
  const orbit = await hubbleAt({ time: timestamp, ra: t.ra, dec: t.dec, preTle });
  approxNotes.push(...orbit.approxNotes);
  const urls = esaUrls(t.esaId);
  const fovW = (t.width * t.arcsecPerPx) / 60;
  const fovH = (t.height * t.arcsecPerPx) / 60;
  return {
    missionId: 'hubble',
    photoId,
    timestamp,
    satellitePosition: orbit.position,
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
        ['Altitude', `${Math.round(orbit.altKm)} km`],
        ['Orbit data', orbit.historical ? 'Space-Track.org / USSPACECOM (historical)' : 'CelesTrak (current elements)'],
        ['Picture', `ESA/Hubble ${t.esaId}`],
      ],
    },
  };
}

/** @type {import('../types.js').Mission} */
export default {
  id: 'hubble',
  label: 'Hubble',
  subtitle: 'Deep space from low Earth orbit',
  query: { type: 'search', placeholder: 'Search all ESA/Hubble pictures…', emptyLabel: 'Curated favourites' },

  model: {
    url: '/models/hubble.glb',
    // After the GLB's own root rotation, the telescope aperture (narrow forward
    // light shield) faces +Y; the aft shroud is at -Y.
    forward: [0, 1, 0],
    up: [1, 0, 0],
    credit: 'Hubble model: NASA 3D Resources',
  },

  async defaultQuery() {
    return { q: '' };
  },

  /** Hover/focus on a tile: warm the caches the replay will need. */
  prefetch(photoId) {
    const t = TARGETS.find((x) => x.id === photoId);
    if (t) {
      skyLayers(t).forEach(prefetchLayer);
      return;
    }
    const m = /^esa:([a-z0-9]+)$/.exec(photoId || '');
    if (m) getJson(`/api/esa?op=registration&id=${m[1]}`).catch(() => {});
  },

  async listPhotos({ q } = {}) {
    if (!q) {
      return TARGETS.map((t) => ({
        id: t.id,
        title: t.title,
        subtitle: t.years[0] === t.years[1] ? String(t.years[0]) : `${t.years[0]}–${t.years[1]}`,
        timestamp: null,
        thumbUrl: esaUrls(t.esaId).thumb,
        imageUrl: esaUrls(t.esaId).screen,
      }));
    }
    const results = await getJson(`/api/esa?op=search&q=${encodeURIComponent(q)}`);
    return results.map((r) => {
      const id = `esa:${r.id}`;
      searchCache.set(id, r);
      return { id, title: r.title, subtitle: r.id, timestamp: null, thumbUrl: esaUrls(r.id).thumb, imageUrl: esaUrls(r.id).screen };
    });
  },

  async getObservation(photoId, { onProgress } = {}) {
    // Curated: everything pre-resolved (fast).
    const curated = TARGETS.find((x) => x.id === photoId);
    if (curated) {
      const obs = OBSERVATIONS.observations[photoId] || (await queryMast(curated).catch(() => null));
      return buildObservation(photoId, curated, obs, HISTORICAL_TLES[photoId]);
    }

    // Any ESA/Hubble picture: registration + live MAST lookup (slow).
    const m = /^esa:([a-z0-9]+)$/.exec(photoId);
    if (!m) throw new Error(`Unknown Hubble picture ${photoId}`);
    onProgress && onProgress('Reading the picture’s sky position…');
    const reg = await getJson(`/api/esa?op=registration&id=${m[1]}`);
    const hit = searchCache.get(photoId);
    const t = {
      ...reg,
      esaId: m[1],
      title: (hit && hit.title) || reg.esaTitle || m[1],
      // a picture combines exposures taken up to a few years before release
      years: reg.releaseYear ? [reg.releaseYear - 4, reg.releaseYear] : null,
    };
    onProgress && onProgress('Searching Hubble’s archive (MAST can take ~30–60 s)…');
    let obs = null;
    try {
      obs = await queryMast(t);
    } catch (err) {
      console.warn('MAST lookup failed', err);
    }
    onProgress && onProgress('Computing Hubble’s orbit…');
    const notes = obs && obs.inWindow ? ['Observation time: earliest HST science image of this field in the years before the picture’s release.'] : [];
    return buildObservation(photoId, t, obs, null, notes);
  },
};
