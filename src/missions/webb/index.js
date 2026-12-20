// James Webb mission: ESA/Webb pictures with sky registration, MAST observation
// times, and Webb's tracked position from JPL Horizons. The curated pictures are
// resolved ahead of time (scripts/resolve-webb.mjs); any other ESA/Webb picture
// can be searched for and is looked up when it is opened (api/webb.js).
import { mjdToDate, radecToDir, angleDeg } from '../../math/basic.js';
import { sunPositionKm } from '../../math/astro.js';
import { pictureLayer, pictureLayers, pictureCentre, fieldOfView, prefetchLayer } from '../../data/hips.js';
import { getJson } from '../http.js';
import { esaPictures, galleryItem } from '../esaPictures.js';
import { esaUrls } from '../../../api/_esa.js';
import { fmtUtc, fmtRa, fmtDec } from '../hubble/orbit.js';
import { TARGETS } from './targets.js';

/** How long a replay waits for the lookup before the picture is shown without one. */
const PATIENCE_MS = 6000;
const INSTRUMENTS = { NIRCAM: 'NIRCam', MIRI: 'MIRI', NIRISS: 'NIRISS', NIRSPEC: 'NIRSpec' };
const instrumentName = (mast) => INSTRUMENTS[mast.split('/')[0].toUpperCase()] || mast;

const layers = (t) => pictureLayers(t, esaUrls(t.esaId, 'webb').screen);

const search = esaPictures('webb');
const lookups = new Map(); // esaId -> Promise<{ obs, positionKm }>
function lookUp(esaId) {
  if (!lookups.has(esaId)) {
    const p = getJson(`/api/webb?id=${esaId}`, { timeoutMs: 130000 });
    p.catch(() => lookups.delete(esaId)); // asked again next time
    lookups.set(esaId, p);
  }
  return lookups.get(esaId);
}

/** What every observation of a Webb picture has, with or without its replay. */
function describe(photoId, t, { timestamp, positionKm, metadata, approxNotes = [], extras }) {
  const { ra, dec } = pictureCentre(t);
  const sun = sunPositionKm(timestamp);
  const urls = esaUrls(t.esaId, 'webb');
  return {
    missionId: 'webb',
    photoId,
    timestamp,
    satellitePosition: positionKm,
    approximate: approxNotes.length > 0,
    approxNotes,
    // the sunshield always faces the Sun, which fixes the roll as well
    pointing: { type: 'radec', ra, dec, up: positionKm.map((v, i) => v - sun[i]) },
    extras: {
      scale: 'L1',
      earthIntro: true, // start at Earth and travel out, to show how far away it is
      sun,
      target: t.title,
      satelliteName: 'James Webb Space Telescope',
      fovDeg: 2, // used only when no sky layers are present
      revealMode: 'sky',
      skyLayers: layers(t),
      comparison: t.hubble && {
        label: 'Hubble',
        ownLabel: 'Webb',
        layer: { ...pictureLayer(t.hubble, esaUrls(t.hubble.esaId).screen), kind: 'comparison' },
      },
      imageUrl: urls.screen,
      credit: [
        `${t.credit.replace(/\.$/, '')} (ESA/Webb, CC BY 4.0).`,
        t.hubble && `Hubble picture: ${t.hubble.credit} (ESA/Hubble, CC BY 4.0).`,
        'Sky survey: DSS2 via CDS.',
      ].filter(Boolean).join(' '),
      sourceUrl: urls.page,
      metadata: [
        ['Sky position', `RA ${fmtRa(ra)}, Dec ${fmtDec(dec)}`],
        ['Field of view', fieldOfView(t)],
        ...metadata,
        ['Picture', `ESA/Webb ${t.esaId}`],
      ],
      ...extras,
    },
  };
}

/** A picture whose observation is known: the full replay. */
function replayOf(photoId, t, { obs, positionKm }) {
  const timestamp = mjdToDate(obs.t_min);
  const { ra, dec } = pictureCentre(t);
  const toSun = sunPositionKm(timestamp).map((v, i) => v - positionKm[i]);
  const sunAngle = angleDeg(radecToDir(ra, dec), toSun);
  const instrument = instrumentName(obs.instrument_name);
  return describe(photoId, t, {
    timestamp,
    positionKm,
    approxNotes: obs.sureProgramme
      ? []
      : [`Time: the earliest ${instrument} image of this field from before the picture came out. Several programmes observed it, so the picture may use later exposures.`],
    metadata: [
      ['Observed from', fmtUtc(timestamp)],
      ['First exposure', `${instrument} · ${obs.filters.replace(/;/g, ' + ')}`],
      ['MAST observation', obs.obs_id],
      ['Distance from Earth', `${Math.round(Math.hypot(...positionKm)).toLocaleString('en-US')} km`],
      ['Angle from the Sun', `${Math.round(sunAngle)}° (the sunshield allows 85–135°)`],
      ['Position data', 'NASA/JPL Horizons (tracked)'],
    ],
    extras: { instrument },
  });
}

/** Only the picture on the sky: its observation isn't known (yet). */
function pictureOnly(photoId, t, still) {
  const timestamp = t.released ? new Date(t.released) : new Date();
  const sun = sunPositionKm(timestamp);
  const k = -1.5e6 / Math.hypot(...sun); // about where Webb is: beyond Earth, seen from the Sun
  return describe(photoId, t, {
    timestamp,
    positionKm: sun.map((v) => v * k),
    metadata: t.released ? [['Released', t.released]] : [],
    extras: { still },
  });
}

/** @type {import('../types.js').Mission} */
export default {
  id: 'webb',
  label: 'Webb',
  subtitle: 'James Webb’s pictures, from where it was 1.5 million km away. Compare some with Hubble’s.',
  query: { type: 'search', placeholder: 'Search ESA/Webb pictures', emptyLabel: 'Curated', loadingText: 'Searching ESA/Webb' },

  model: {
    url: '/models/webb.glb',
    // GLB inspection: the gold mirror faces +Z; the sunshield's hot side and the
    // solar panel face -Y, so +Y points away from the Sun.
    forward: [0, 0, 1],
    up: [0, 1, 0],
    credit: 'Webb model: NASA 3D Resources',
  },

  async defaultQuery() {
    return { q: '' };
  },

  prefetch(photoId) {
    const t = TARGETS.find((x) => x.id === photoId);
    if (t) layers(t).forEach(prefetchLayer);
    else search.prefetch(photoId);
  },

  async listPhotos({ q } = {}) {
    if (q) return search.search(q);
    return TARGETS.map((t) => galleryItem('webb', { ...t, subtitle: mjdToDate(t.obs.t_min).toISOString().slice(0, 10) }));
  },

  async getObservation(photoId, { onProgress } = {}) {
    const curated = TARGETS.find((x) => x.id === photoId);
    if (curated) return replayOf(photoId, curated, curated);

    onProgress && onProgress('Reading sky position');
    const t = await search.open(photoId);
    onProgress && onProgress('Finding when Webb took this');
    const ready = lookUp(t.esaId).then(
      (found) =>
        found.obs
          ? replayOf(photoId, t, found)
          : pictureOnly(photoId, t, { note: 'No public Webb observation matches this picture, so there is no replay of it.' }),
      () => pictureOnly(photoId, t, { note: 'The observation archive did not answer, so there is no replay yet. Pick the picture again to retry.' }),
    );
    const late = new Promise((resolve) => setTimeout(resolve, PATIENCE_MS));
    return (
      (await Promise.race([ready, late])) ||
      pictureOnly(photoId, t, { note: 'Still finding when Webb took this. The replay will be ready in a moment.', ready })
    );
  },
};
