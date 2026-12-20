// DSCOVR / EPIC mission module. All EPIC-specific knowledge lives here.
import { epicFilenameTime } from '../../math/basic.js';
import { getJson } from '../http.js';

const byId = new Map(); // image name -> raw EPIC entry

function archivePath(image, kind) {
  const t = epicFilenameTime(image);
  const y = t.getUTCFullYear();
  const m = String(t.getUTCMonth() + 1).padStart(2, '0');
  const d = String(t.getUTCDate()).padStart(2, '0');
  const ext = kind === 'png' ? 'png' : 'jpg';
  return `/api/epic-image?path=${y}/${m}/${d}/${kind}/${image}.${ext}`;
}

const vec = (o) => [o.x, o.y, o.z];

function fmtUtc(date) {
  return date.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC');
}

/** @type {import('../types.js').Mission} */
export default {
  id: 'dscovr',
  label: 'Earth',
  subtitle: 'Earth from 1.5 million km away, photographed by the DSCOVR spacecraft since 2015.',
  query: { type: 'date' },

  model: {
    url: '/models/dscovr.glb',
    // GLB inspection: the EPIC camera housing ("TrianaCamside") protrudes along
    // the model's +Z; the high-gain dish sits along +Y. Roll about the boresight
    // is not verified (EPIC images are north-up, so it does not affect the reveal).
    forward: [0, 0, 1],
    up: [0, 1, 0],
    credit: 'DSCOVR model: NASA 3D Resources',
  },

  /**
   * Notable photos: days when the Moon passed in front of Earth, from
   * scripts/find-epic-transits.mjs. One entry per day (the deepest transit).
   * @returns {Promise<{ label: string, detail: string, query: object, photoId: string }[]>}
   */
  async notable() {
    let data;
    try {
      data = await getJson('/data/epic-notable.json');
    } catch {
      return [];
    }
    if (!data || !Array.isArray(data.transits)) return []; // not generated yet
    const byDay = new Map();
    for (const h of data.transits || []) {
      const day = h.date.slice(0, 10);
      const best = byDay.get(day);
      if (!best || h.depth > best.depth) byDay.set(day, h);
    }
    return [...byDay.values()]
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((h) => ({
        label: h.date.slice(0, 10),
        detail: `Moon transit, ${Math.round(h.depth * 100)}% of the Moon over Earth`,
        query: { date: h.date.slice(0, 10) },
        photoId: h.image,
      }));
  },

  async availableDates() {
    return getJson('/api/epic?op=dates');
  },

  async defaultQuery() {
    const dates = await this.availableDates();
    return { date: dates[0] };
  },

  async listPhotos({ date }) {
    const list = await getJson(`/api/epic?date=${encodeURIComponent(date)}`);
    return list.map((e) => {
      byId.set(e.image, e);
      return {
        id: e.image,
        title: e.date.slice(11, 16) + ' UTC',
        timestamp: epicFilenameTime(e.image),
        thumbUrl: archivePath(e.image, 'thumbs'),
        imageUrl: archivePath(e.image, 'jpg'),
      };
    });
  },

  async getObservation(photoId) {
    let e = byId.get(photoId);
    if (!e) {
      const t = epicFilenameTime(photoId);
      if (!t) throw new Error(`Unknown EPIC image ${photoId}`);
      await this.listPhotos({ date: t.toISOString().slice(0, 10) });
      e = byId.get(photoId);
      if (!e) throw new Error(`EPIC image ${photoId} not found`);
    }
    // FINDINGS: the filename time fits the centroid better than `date`.
    const timestamp = epicFilenameTime(e.image);
    const pos = vec(e.dscovr_j2000_position);
    const distKm = Math.hypot(...pos);
    const q = e.attitude_quaternions;

    return {
      missionId: 'dscovr',
      photoId,
      timestamp,
      satellitePosition: pos,
      approximate: false,
      approxNotes: [],
      pointing: {
        type: 'quaternion',
        q: [q.q0, q.q1, q.q2, q.q3], // (x, y, z, w): q3 is the scalar
        boresight: [1, 0, 0],
        bodyUp: [0, 0, 1],
      },
      extras: {
        scale: 'L1',
        sun: vec(e.sun_j2000_position),
        moon: vec(e.lunar_j2000_position),
        centroid: e.centroid_coordinates,
        target: 'Earth',
        instrument: 'EPIC',
        satelliteName: 'DSCOVR',
        fovDeg: 0.62, // EPIC field of view
        imageUrl: archivePath(e.image, 'jpg'),
        // a plain link to NASA: full PNGs (~3 MB) would crowd the 4.5 MB function response limit
        imageFullUrl: archivePath(e.image, 'png').replace('/api/epic-image?path=', 'https://epic.gsfc.nasa.gov/archive/natural/'),
        // Projected back onto the globe from DSCOVR's position. EPIC L1B images
        // are re-centered on Earth and north-up (docs/FINDINGS.md).
        surfacePhoto: { url: archivePath(e.image, 'jpg') },
        metadata: [
          ['Captured', fmtUtc(timestamp)],
          ['Instrument', 'EPIC (Earth Polychromatic Imaging Camera)'],
          ['Distance from Earth', `${Math.round(distKm).toLocaleString('en-US')} km`],
          ['Photo center', `${e.centroid_coordinates.lat.toFixed(2)}°, ${e.centroid_coordinates.lon.toFixed(2)}°`],
          ['Position (J2000, km)', pos.map((v) => Math.round(v).toLocaleString('en-US')).join(', ')],
          ['Image', e.image],
        ],
      },
    };
  },
};
