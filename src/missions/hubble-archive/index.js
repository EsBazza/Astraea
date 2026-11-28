// Hubble archive mission: any science observation of a field, replayed at its
// exact time and pointing (MAST), with Hubble's exact orbit when the local
// Space-Track history is available. Ends on the observation's own preview
// image from the Hubble Legacy Archive (HLA) when one exists.
import { mjdToDate } from '../../math/basic.js';
import { sunPositionKm } from '../../math/astro.js';
import { surveyLayer, prefetchLayer } from '../../data/hips.js';
import { getJson } from '../http.js';
import { isUsableImage } from '../../data/imageCheck.js';
import { hubbleAt, fmtUtc, fmtRa, fmtDec } from '../hubble/orbit.js';
import hubble from '../hubble/index.js';

const byId = new Map(); // obs_id -> MAST row (+ field name)

// Approximate instrument fields of view (degrees), for the final zoom.
const FOV = [
  [/^ACS\/WFC/, 202 / 3600],
  [/^ACS\/HRC/, 29 / 3600],
  [/^ACS\/SBC/, 35 / 3600],
  [/^WFC3\/UVIS/, 162 / 3600],
  [/^WFC3\/IR/, 136 / 3600],
  [/^WFPC2/, 150 / 3600],
  [/^NICMOS\/NIC3/, 51 / 3600],
  [/^NICMOS/, 19 / 3600],
  [/^STIS/, 52 / 3600],
];
const fovFor = (instrument) => (FOV.find(([re]) => re.test(instrument || '')) || [null, 0.04])[1];

/**
 * HLA cutout preview for HAP products (obs ids like hst_13926_01_wfc3_ir_f110w_ick901):
 * the dataset name is the id without its final exposure token. Older ids have none.
 */
export function hlaPreview(obsId, size) {
  const parts = String(obsId).split('_');
  if (parts[0] !== 'hst' || parts.length < 7) return null;
  const dataset = parts.slice(0, -1).join('_');
  return `https://hla.stsci.edu/cgi-bin/fitscut.cgi?red=${encodeURIComponent(dataset)}&size=${size}&format=jpeg`;
}

/** @type {import('../types.js').Mission} */
export default {
  id: 'hubble-archive',
  label: 'Hubble archive',
  subtitle: 'Any observation, replayed exactly',
  query: {
    type: 'search',
    placeholder: 'Target name, e.g. M57 or Crab Nebula',
    emptyLabel: 'Type a target to list Hubble’s observations of it (newest first).',
    loadingText: 'Searching Hubble’s archive… MAST can take 30–60 s for busy fields.',
    requireQuery: true,
  },
  model: hubble.model,

  async defaultQuery() {
    return { q: '' };
  },

  /** Hover/focus on a tile: start the survey cutout early. */
  prefetch(photoId) {
    const o = byId.get(photoId);
    if (o) prefetchLayer(surveyLayer(o.s_ra, o.s_dec, Math.max(0.25, fovFor(o.instrument_name) * 6)));
  },

  async listPhotos({ q } = {}) {
    if (!q) return [];
    const target = await getJson(`/api/mast?op=lookup&name=${encodeURIComponent(q)}`);
    const list = await getJson(`/api/mast?op=list&ra=${target.ra}&dec=${target.dec}&radius=0.05`, { timeoutMs: 130000 });
    return list.observations.map((o) => {
      byId.set(o.obs_id, { ...o, field: target.name || q });
      const t = mjdToDate(o.t_min);
      return {
        id: o.obs_id,
        title: `${o.instrument_name} · ${o.filters}`,
        subtitle: t.toISOString().slice(0, 10),
        timestamp: t,
        thumbUrl: hlaPreview(o.obs_id, 200),
        thumbMayBeBlank: true, // HLA returns a white placeholder when it has no preview
        imageUrl: hlaPreview(o.obs_id, 1024),
      };
    });
  },

  async getObservation(photoId, { onProgress } = {}) {
    const o = byId.get(photoId);
    if (!o) throw new Error('Pick an observation from the list first');
    const timestamp = mjdToDate(o.t_min);
    onProgress && onProgress('Computing Hubble’s orbit at the exposure time…');
    const candidate = hlaPreview(o.obs_id, 1024);
    const [orbit, usable] = await Promise.all([
      hubbleAt({ time: timestamp, ra: o.s_ra, dec: o.s_dec }),
      candidate ? isUsableImage(hlaPreview(o.obs_id, 128)) : Promise.resolve(false),
    ]);
    const preview = usable ? candidate : null;
    const fovDeg = fovFor(o.instrument_name);
    return {
      missionId: 'hubble-archive',
      photoId,
      timestamp,
      satellitePosition: orbit.position,
      approximate: orbit.approxNotes.length > 0,
      approxNotes: orbit.approxNotes,
      pointing: { type: 'radec', ra: o.s_ra, dec: o.s_dec },
      extras: {
        scale: 'LEO',
        sun: sunPositionKm(timestamp),
        target: o.field,
        instrument: o.instrument_name,
        satelliteName: 'Hubble Space Telescope',
        fovDeg,
        // the real sky at the pointing; the instrument field is the final zoom
        skyLayers: [surveyLayer(o.s_ra, o.s_dec, Math.max(0.25, fovDeg * 6))],
        revealMode: preview ? 'photo' : 'sky',
        imageUrl: preview,
        imageCaption: preview
          ? 'This observation’s own preview from the Hubble Legacy Archive: one exposure set through one filter, not a processed picture.'
          : 'The Hubble Legacy Archive has no preview for this observation; the view shows the sky Hubble pointed at.',
        credit: 'Data: MAST / Hubble Legacy Archive, STScI. Sky survey: DSS2 via CDS.',
        sourceUrl: `https://mast.stsci.edu/search/ui/#/hst/results?resolve=true&target=${encodeURIComponent(o.s_ra + ' ' + o.s_dec)}`,
        metadata: [
          ['Field', o.field],
          ['Pointing', `RA ${fmtRa(o.s_ra)}, Dec ${fmtDec(o.s_dec)}`],
          ['Exposure start', fmtUtc(timestamp)],
          ['Exposure time', `${Math.round(o.t_exptime)} s`],
          ['Instrument', `${o.instrument_name} · ${o.filters}`],
          ['MAST observation', o.obs_id],
          ['Proposal', String(o.proposal_id || '—')],
          ['Altitude', `${Math.round(orbit.altKm)} km`],
          ['Orbit data', orbit.historical ? 'Space-Track.org / USSPACECOM (historical)' : 'CelesTrak (current elements)'],
        ],
      },
    };
  },
};
