// Hubble mission: ESA/Hubble pictures with sky registration (curated list by
// default, any picture via search), MAST observation times, Hubble's orbit.
import { dateToMjd, mjdToDate } from '../../math/basic.js';
import { sunPositionKm } from '../../math/astro.js';
import { pictureLayers, pictureCentre, fieldOfView, prefetchLayer } from '../../data/hips.js';
import { getJson } from '../http.js';
import { esaPictures, galleryItem } from '../esaPictures.js';
import { TARGETS, esaUrls } from './targets.js';
import { hubbleAt, fmtUtc, fmtRa, fmtDec } from './orbit.js';
import OBSERVATIONS from './observations.json';

// Historical element sets for the curated targets (scripts/pick-hst-tles.mjs).
// Local-only (git-ignored); the glob resolves to {} when the file is absent.
const localTles = Object.values(import.meta.glob('./hst-tles.local.json', { eager: true, import: 'default' }))[0];
const HISTORICAL_TLES = (localTles && localTles.tles) || {};

const search = esaPictures('hubble');

async function queryMast(t) {
  const { ra, dec } = pictureCentre(t);
  const url = `/api/mast?op=observations&ra=${ra.toFixed(5)}&dec=${dec.toFixed(5)}`;
  if (t.years) {
    const [from, to] = [t.years[0], t.years[1] + 1].map((year) => dateToMjd(new Date(Date.UTC(year, 0, 1))));
    const { earliest } = await getJson(`${url}&from=${from}&to=${to}`, { timeoutMs: 130000 });
    if (earliest) return { ...earliest, inWindow: true };
  }
  const { earliest } = await getJson(url, { timeoutMs: 130000 });
  return earliest && { ...earliest, inWindow: false };
}

const skyLayers = (t) => pictureLayers(t, esaUrls(t.esaId).screen);

/** Build the Observation for a registered picture `t` observed by MAST record `obs`. */
async function buildObservation(photoId, t, obs, preTle, extraNotes = []) {
  const approxNotes = [...extraNotes];
  let timestamp;
  if (obs) {
    timestamp = mjdToDate(obs.t_min);
    if (obs.inWindow === false) approxNotes.push('Time: earliest Hubble image of this field; it may predate the picture.');
  } else {
    timestamp = new Date(Date.UTC(t.years ? t.years[0] : 2010, 6, 1));
    approxNotes.push('No MAST record found; time set to mid-year.');
  }
  const { ra, dec } = pictureCentre(t);
  const orbit = await hubbleAt({ time: timestamp, ra, dec, preTle });
  approxNotes.push(...orbit.approxNotes);
  const urls = esaUrls(t.esaId);
  return {
    missionId: 'hubble',
    photoId,
    timestamp,
    satellitePosition: orbit.position,
    approximate: approxNotes.length > 0,
    approxNotes,
    pointing: { type: 'radec', ra, dec },
    extras: {
      scale: 'LEO',
      sun: sunPositionKm(timestamp),
      target: t.title,
      instrument: obs ? obs.instrument_name : 'Unknown',
      orbitTrack: orbit.track, // the orbit scrubber in Free look
      satelliteName: 'Hubble Space Telescope',
      fovDeg: 6, // used only when no sky layers are present
      revealMode: 'sky', // end in the 3D sky on the registered picture
      skyLayers: skyLayers(t),
      imageUrl: urls.screen,
      credit: `${t.credit} (ESA/Hubble, CC BY 4.0). Sky survey: DSS2 via CDS.`,
      sourceUrl: urls.page,
      metadata: [
        ['Sky position', `RA ${fmtRa(ra)}, Dec ${fmtDec(dec)}`],
        ['Field of view', fieldOfView(t)],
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
  subtitle: 'ESA/Hubble pictures, each placed where it sits on the sky.',
  query: { type: 'search', placeholder: 'Search ESA/Hubble pictures', emptyLabel: 'Curated' },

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
    if (t) skyLayers(t).forEach(prefetchLayer);
    else search.prefetch(photoId);
  },

  async listPhotos({ q } = {}) {
    if (q) return search.search(q);
    return TARGETS.map((t) => galleryItem('hubble', { ...t, subtitle: [...new Set(t.years)].join('–') }));
  },

  async getObservation(photoId, { onProgress } = {}) {
    // Curated: everything pre-resolved (fast).
    const curated = TARGETS.find((x) => x.id === photoId);
    if (curated) {
      const obs = OBSERVATIONS.observations[photoId] || (await queryMast(curated).catch(() => null));
      return buildObservation(photoId, curated, obs, HISTORICAL_TLES[photoId]);
    }

    // Any ESA/Hubble picture: registration + live MAST lookup.
    onProgress && onProgress('Reading sky position');
    const t = await search.open(photoId);
    // a picture combines exposures taken up to a few years before release
    const year = t.released ? Number(t.released.slice(0, 4)) : null;
    t.years = year && [year - 4, year];
    onProgress && onProgress('Finding when Hubble took this');
    let obs = null;
    try {
      obs = await queryMast(t);
    } catch (err) {
      console.warn('MAST lookup failed', err);
    }
    onProgress && onProgress('Computing orbit');
    const notes = obs && obs.inWindow ? ['Time: earliest Hubble image of this field in the 4 years before release.'] : [];
    return buildObservation(photoId, t, obs, null, notes);
  },
};
