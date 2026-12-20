// Hubble archive: any image in the Hubble Legacy Archive (HLA) covering a target,
// replayed at its exact start time and pointing, ending on the image itself
// placed on the sky from its WCS. Orbit: local Space-Track history when present.
import { sunPositionKm } from '../../math/astro.js';
import { surveyLayer, prefetchLayer } from '../../data/hips.js';
import { getJson } from '../http.js';
import { hubbleAt, fmtUtc, fmtRa, fmtDec } from '../hubble/orbit.js';
import hubble from '../hubble/index.js';

const byId = new Map(); // dataset -> HLA row (+ field name)
const SKY_IMAGE_PX = 1600;
const THUMB_PX = 220;

/** fitscut URL for the whole image, scaled so its longer side is ~px pixels. */
function fitscut(row, px) {
  const zoom = Math.min(1, px / Math.max(...row.naxis));
  return { url: `${row.url}&zoom=${zoom.toFixed(5)}`, zoom };
}

/**
 * Sky layer from the image's WCS (FITS conventions). +y in FITS is the image's
 * up direction; its sky direction is (east, north) = (CD1_2, CD2_2).
 * Returns null for mirrored images (det(CD) > 0), which the patch can't show.
 */
function imageLayer(row) {
  const [cd11, cd12, cd21, cd22] = row.cd;
  if (cd11 * cd22 - cd12 * cd21 >= 0) return null;
  const { url, zoom } = fitscut(row, SKY_IMAGE_PX);
  const [w, h] = row.naxis;
  return {
    kind: 'image',
    url,
    ra: row.crval[0],
    dec: row.crval[1],
    refX: (row.crpix[0] - 0.5) * zoom,
    refY: (h - row.crpix[1] + 0.5) * zoom,
    arcsecPerPx: (Math.sqrt(Math.abs(cd11 * cd22 - cd12 * cd21)) * 3600) / zoom,
    rotationDeg: (Math.atan2(cd12, cd22) * 180) / Math.PI,
    width: Math.round(w * zoom),
    height: Math.round(h * zoom),
    feather: 0,
    keyWhite: true, // fitscut paints "no data" white
  };
}

function layersFor(row) {
  const image = imageLayer(row);
  const fovDeg = image ? (Math.max(image.width, image.height) * image.arcsecPerPx) / 3600 : 0.05;
  return [surveyLayer(row.crval[0], row.crval[1], Math.min(4, Math.max(0.1, fovDeg * 4))), image].filter(Boolean);
}

/** @type {import('../types.js').Mission} */
export default {
  id: 'hubble-archive',
  label: 'Archive',
  subtitle: 'Hubble Legacy Archive images of any target, each at its exact time and pointing.',
  query: {
    type: 'search',
    placeholder: 'Target, e.g. M57',
    emptyLabel: 'Search for a target, or pick one above, to list Hubble’s images of it.',
    examples: ['M57', 'M51', 'M16', 'NGC 6302', 'M87'],
    loadingText: 'Querying the Hubble Legacy Archive',
    requireQuery: true,
  },
  model: hubble.model,

  async defaultQuery() {
    return { q: '' };
  },

  prefetch(photoId) {
    const row = byId.get(photoId);
    if (row) layersFor(row).forEach(prefetchLayer);
  },

  async listPhotos({ q } = {}) {
    if (!q) return [];
    const target = await getJson(`/api/mast?op=lookup&name=${encodeURIComponent(q)}`);
    const { images } = await getJson(`/api/hla?ra=${target.ra}&dec=${target.dec}`, { timeoutMs: 90000 });
    return images.map((row) => {
      byId.set(row.dataset, { ...row, field: target.name || q });
      return {
        id: row.dataset,
        title: `${row.detector} · ${row.filter}`,
        subtitle: row.start.slice(0, 10),
        timestamp: new Date(row.start),
        thumbUrl: fitscut(row, THUMB_PX).url,
        thumbKeyWhite: true,
        imageUrl: fitscut(row, SKY_IMAGE_PX).url,
      };
    });
  },

  async getObservation(photoId, { onProgress } = {}) {
    const row = byId.get(photoId);
    if (!row) throw new Error('Pick an image from the list first');
    const timestamp = new Date(row.start);
    const [ra, dec] = row.crval;
    onProgress && onProgress('Computing orbit');
    const orbit = await hubbleAt({ time: timestamp, ra, dec });
    const layers = layersFor(row);
    const image = layers.find((l) => l.kind === 'image');
    return {
      missionId: 'hubble-archive',
      photoId,
      timestamp,
      satellitePosition: orbit.position,
      approximate: orbit.approxNotes.length > 0,
      approxNotes: orbit.approxNotes,
      pointing: { type: 'radec', ra, dec },
      extras: {
        scale: 'LEO',
        sun: sunPositionKm(timestamp),
        target: row.field,
        instrument: row.detector,
        orbitTrack: orbit.track, // the orbit scrubber in Free look
        satelliteName: 'Hubble Space Telescope',
        fovDeg: 0.05,
        skyLayers: layers,
        // mirrored images can't be placed on the sky: show them flat instead
        revealMode: image ? 'sky' : 'photo',
        imageUrl: fitscut(row, SKY_IMAGE_PX).url,
        imageCaption: row.level === 4 ? 'Colour image combined from two filters.' : null,
        credit: 'Hubble Legacy Archive, STScI/NASA. Sky survey: DSS2 via CDS.',
        sourceUrl: `https://hla.stsci.edu/hlaview.html#Inventory|filterText%3D${encodeURIComponent(row.dataset)}`,
        metadata: [
          ['Field', row.field],
          ['Pointing', `RA ${fmtRa(ra)}, Dec ${fmtDec(dec)}`],
          ['Exposure start', fmtUtc(timestamp)],
          ['Exposure', `${Math.round(row.expTime)} s in ${row.exposures} exposure${row.exposures === 1 ? '' : 's'}`],
          ['Instrument', `${row.detector} · ${row.filter}`],
          ['Dataset', row.dataset],
          ['Proposal', `${row.proposal} (PI ${row.pi})`],
          ['Altitude', `${Math.round(orbit.altKm)} km`],
          ['Orbit data', orbit.historical ? 'Space-Track.org / USSPACECOM (historical)' : 'CelesTrak (current elements)'],
        ],
      },
    };
  },
};
