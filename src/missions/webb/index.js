// James Webb mission: ESA/Webb pictures with sky registration, MAST observation
// times, and Webb's tracked position from JPL Horizons. Everything is resolved
// ahead of time by scripts/resolve-webb.mjs; a replay only loads pictures.
import { mjdToDate, radecToDir, angleDeg } from '../../math/basic.js';
import { sunPositionKm } from '../../math/astro.js';
import { pictureLayer, pictureLayers, prefetchLayer } from '../../data/hips.js';
import { esaUrls } from '../hubble/targets.js';
import { fmtUtc, fmtRa, fmtDec } from '../hubble/orbit.js';
import { TARGETS, webbUrls } from './targets.js';

const INSTRUMENTS = { NIRCAM: 'NIRCam', MIRI: 'MIRI', NIRISS: 'NIRISS', NIRSPEC: 'NIRSpec' };
const instrumentName = (mast) => INSTRUMENTS[mast.split('/')[0].toUpperCase()] || mast;

const layers = (t) => pictureLayers(t, webbUrls(t.esaId).screen);

/** @type {import('../types.js').Mission} */
export default {
  id: 'webb',
  label: 'Webb',
  subtitle: 'James Webb’s pictures, from where it was 1.5 million km away. Compare some with Hubble’s.',
  query: { type: 'none' },

  model: {
    url: '/models/webb.glb',
    // GLB inspection: the gold mirror faces +Z; the sunshield's hot side and the
    // solar panel face -Y, so +Y points away from the Sun.
    forward: [0, 0, 1],
    up: [0, 1, 0],
    credit: 'Webb model: NASA 3D Resources',
  },

  async defaultQuery() {
    return {};
  },

  prefetch(photoId) {
    const t = TARGETS.find((x) => x.id === photoId);
    if (t) layers(t).forEach(prefetchLayer);
  },

  async listPhotos() {
    return TARGETS.map((t) => ({
      id: t.id,
      title: t.title,
      subtitle: mjdToDate(t.obs.t_min).toISOString().slice(0, 10),
      timestamp: mjdToDate(t.obs.t_min),
      thumbUrl: webbUrls(t.esaId).thumb,
      imageUrl: webbUrls(t.esaId).screen,
    }));
  },

  async getObservation(photoId) {
    const t = TARGETS.find((x) => x.id === photoId);
    if (!t) throw new Error(`Unknown Webb picture ${photoId}`);
    const timestamp = mjdToDate(t.obs.t_min);
    const sun = sunPositionKm(timestamp);
    const awayFromSun = t.positionKm.map((v, i) => v - sun[i]);
    const sunAngle = angleDeg(radecToDir(t.ra, t.dec), awayFromSun.map((v) => -v));
    const instrument = instrumentName(t.obs.instrument_name);
    const urls = webbUrls(t.esaId);
    const approxNotes = t.obs.sureProgramme
      ? []
      : [`Time: the earliest ${instrument} image of this field from before the picture came out. Several programmes observed it, so the picture may use later exposures.`];
    return {
      missionId: 'webb',
      photoId,
      timestamp,
      satellitePosition: t.positionKm,
      approximate: approxNotes.length > 0,
      approxNotes,
      // the sunshield always faces the Sun, which fixes the roll as well
      pointing: { type: 'radec', ra: t.ra, dec: t.dec, up: awayFromSun },
      extras: {
        scale: 'L1',
        earthIntro: true, // start at Earth and travel out, to show how far away it is
        sun,
        target: t.title,
        instrument,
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
          `${t.credit} (ESA/Webb, CC BY 4.0).`,
          t.hubble && `Hubble picture: ${t.hubble.credit} (ESA/Hubble, CC BY 4.0).`,
          'Sky survey: DSS2 via CDS.',
        ].filter(Boolean).join(' '),
        sourceUrl: urls.page,
        metadata: [
          ['Sky position', `RA ${fmtRa(t.ra)}, Dec ${fmtDec(t.dec)}`],
          ['Field of view', `${((t.width * t.arcsecPerPx) / 60).toFixed(2)}′ × ${((t.height * t.arcsecPerPx) / 60).toFixed(2)}′`],
          ['Observed from', fmtUtc(timestamp)],
          ['First exposure', `${instrument} · ${t.obs.filters.replace(/;/g, ' + ')}`],
          ['MAST observation', t.obs.obs_id],
          ['Distance from Earth', `${Math.round(Math.hypot(...t.positionKm)).toLocaleString('en-US')} km`],
          ['Angle from the Sun', `${Math.round(sunAngle)}° (the sunshield allows 85–135°)`],
          ['Position data', 'NASA/JPL Horizons (tracked)'],
          ['Picture', `ESA/Webb ${t.esaId}`],
        ],
      },
    };
  },
};
