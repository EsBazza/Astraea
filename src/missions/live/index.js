// Live: where Hubble is at a chosen time (now by default), its ground track,
// and when it next passes over a place. Current CelesTrak elements are exact
// within about two weeks of their epoch.
import { latLonToJ2000, j2000ToLatLon, mjdToDate, DEG, fmtDeg } from '../../math/basic.js';
import { sunPositionKm } from '../../math/astro.js';
import { loadCurrentTle, fmtUtc } from '../hubble/orbit.js';
import planets from '../planets/index.js';

const R_EARTH = 6378.137;
const MIN_EL = 10; // degrees: a "pass" climbs higher than this
const SEARCH_DAYS = 3;
const VALID_DAYS = 14;
const TRACK_MINUTES = 48;

let sat = null; // { tle, satrec, epoch, propagate, gstime }
let lastQuery = null;
let lastQueryLive = false; // the list was made for "now": its first item follows the clock
const passCache = new Map(); // id -> pass

async function loadSat() {
  const [{ twoline2satrec, propagate, gstime }, tle] = await Promise.all([import('satellite.js'), loadCurrentTle()]);
  // rebuilt when the elements change: the built-in ones give way to current ones
  if (!sat || sat.tle !== tle) {
    const satrec = twoline2satrec(tle.line1, tle.line2);
    const epoch = mjdToDate(satrec.jdsatepoch + (satrec.jdsatepochF || 0) - 2400000.5);
    sat = { tle, satrec, epoch, propagate, gstime };
  }
  return sat;
}

function posAt(t) {
  const pv = sat.propagate(sat.satrec, t);
  return pv && pv.position && Number.isFinite(pv.position.x) ? [pv.position.x, pv.position.y, pv.position.z] : null;
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v) => {
  const n = Math.hypot(...v);
  return v.map((x) => x / n);
};

/** Elevation and azimuth (degrees) of a geocentric J2000 point seen from lat/lon at time t. */
function lookAngles(pointKm, lat, lon, t) {
  const up = latLonToJ2000(lat, lon, sat.gstime(t));
  const obs = up.map((v) => v * R_EARTH);
  const rel = pointKm.map((v, i) => v - obs[i]);
  const east = unit([-up[1], up[0], 0]);
  const north = [up[1] * east[2] - up[2] * east[1], up[2] * east[0] - up[0] * east[2], up[0] * east[1] - up[1] * east[0]];
  const d = Math.hypot(...rel);
  const el = Math.asin(dot(rel, up) / d) / DEG;
  const az = ((Math.atan2(dot(rel, east), dot(rel, north)) / DEG) + 360) % 360;
  return { el, az, rangeKm: d };
}

function inShadow(posKm, sunKm) {
  const s = unit(sunKm);
  const along = dot(posKm, s);
  if (along > 0) return false;
  const perp = Math.hypot(...posKm.map((v, i) => v - s[i] * along));
  return perp < R_EARTH;
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const compass = (az) => COMPASS[Math.round(az / 45) % 8];

function localTime(t, withDay = true) {
  return t.toLocaleString(undefined, { weekday: withDay ? 'short' : undefined, hour: '2-digit', minute: '2-digit' });
}

/** Passes above MIN_EL over the next few days. */
function findPasses(from, lat, lon) {
  const out = [];
  const step = 30000;
  let cur = null;
  for (let ms = from.getTime(); ms < from.getTime() + SEARCH_DAYS * 86400000 && out.length < 8; ms += step) {
    const t = new Date(ms);
    const p = posAt(t);
    if (!p) continue;
    const { el, az } = lookAngles(p, lat, lon, t);
    if (el >= MIN_EL) {
      if (!cur) cur = { rise: t, max: t, maxEl: el, maxAz: az, riseAz: az };
      if (el > cur.maxEl) Object.assign(cur, { max: t, maxEl: el, maxAz: az });
      cur.set = t;
      cur.setAz = az;
    } else if (cur) {
      out.push(cur);
      cur = null;
    }
  }
  if (cur) out.push(cur);
  for (const pass of out) {
    const p = posAt(pass.max);
    const sun = sunPositionKm(pass.max);
    const sunEl = lookAngles(sun, lat, lon, pass.max).el;
    pass.visible = sunEl < -6 && !inShadow(p, sun); // dark sky, sunlit telescope
    pass.daylight = sunEl >= -6;
  }
  return out;
}

/** A small sky-dome picture of a pass: the arc and how high it climbs. */
function passThumb(maxEl, visible) {
  const h = 18 + (maxEl / 90) * 58;
  const col = visible ? '#f0a23b' : '#8a93a1';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#06080b"/><line x1="8" y1="96" x2="112" y2="96" stroke="#2a323d" stroke-width="2"/><path d="M14 96 Q60 ${96 - h * 2} 106 96" fill="none" stroke="${col}" stroke-width="3"/><circle cx="60" cy="${96 - h}" r="5" fill="${col}"/><text x="60" y="${Math.max(16, 96 - h - 12)}" fill="#dde2ea" font-family="monospace" font-size="15" text-anchor="middle">${Math.round(maxEl)}°</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function nowThumb() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#06080b"/><circle cx="60" cy="60" r="34" fill="#1f4f8a"/><ellipse cx="60" cy="60" rx="50" ry="18" fill="none" stroke="#7fa8ff" stroke-width="2" transform="rotate(-25 60 60)"/><circle cx="101" cy="42" r="6" fill="#f0a23b"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** @type {import('../types.js').Mission} */
export default {
  id: 'live',
  label: 'Live',
  subtitle: 'Where Hubble is right now, and when it passes over you.',
  query: { type: 'observer' },
  rows: true, // few items, with a sentence each
  places: planets.places,
  model: {
    url: '/models/hubble.glb',
    forward: [0, 1, 0],
    up: [1, 0, 0],
    credit: 'Hubble model: NASA 3D Resources',
  },

  defaultQuery() {
    return planets.defaultQuery();
  },

  async listPhotos(query) {
    lastQuery = query;
    await loadSat();
    const t = new Date(query.t);
    lastQueryLive = Math.abs(t - Date.now()) < 5 * 60000;
    const near = Math.abs(t - sat.epoch) / 86400000 <= VALID_DAYS;
    const items = [];
    passCache.clear();
    const p = posAt(t);
    const sub = p ? j2000ToLatLon(p, sat.gstime(t)) : null;
    let passes = [];
    if (near) passes = findPasses(t, query.lat, query.lon);
    items.push({
      id: 'now',
      title: lastQueryLive ? 'Hubble right now' : `Hubble at ${localTime(t)}`,
      subtitle: sub ? `over ${fmtDeg(sub.lat, 1)}°, ${fmtDeg(sub.lon, 1)}°` : '',
      timestamp: t,
      thumbUrl: nowThumb(),
      imageUrl: null,
    });
    for (const pass of passes) {
      const id = `pass:${pass.max.getTime()}`;
      passCache.set(id, pass);
      items.push({
        id,
        title: `Pass ${localTime(pass.max)}`,
        subtitle: `${Math.round(pass.maxEl)}° high · ${pass.visible ? 'visible' : pass.daylight ? 'daylight' : 'in shadow'}`,
        timestamp: pass.max,
        thumbUrl: passThumb(pass.maxEl, pass.visible),
        imageUrl: null,
      });
    }
    if (near && !passes.length) {
      items[0].subtitle += ` · no passes above ${MIN_EL}° in ${SEARCH_DAYS} days here`;
    } else if (!near) {
      items[0].subtitle += sat.tle.fallback
        ? ' · no pass times: current orbit data could not be loaded, try again in a minute'
        : ` · pass times need a date within ${VALID_DAYS} days of today`;
    }
    return items;
  },

  /** Hubble's position at any time (km, J2000), for the live clock. */
  livePosition(t) {
    return sat ? posAt(t) : null;
  },

  async getObservation(photoId) {
    await loadSat();
    const q = lastQuery || (await planets.defaultQuery());
    const pass = passCache.get(photoId) || null;
    const live = !pass && lastQueryLive;
    const t = pass ? pass.max : live ? new Date() : new Date(q.t);
    const position = posAt(t);
    if (!position) throw new Error('Could not compute Hubble’s position for that time');
    const ageDays = Math.abs(t - sat.epoch) / 86400000;

    const orbitTrack = { startMin: -TRACK_MINUTES, stepMin: 1, positions: [] };
    const groundTrack = [];
    for (let m = -TRACK_MINUTES; m <= TRACK_MINUTES; m++) {
      const tm = new Date(t.getTime() + m * 60000);
      const pm = posAt(tm) || position;
      orbitTrack.positions.push(pm);
      const ll = j2000ToLatLon(pm, sat.gstime(tm));
      groundTrack.push([ll.lat, ll.lon]);
    }
    const sub = j2000ToLatLon(position, sat.gstime(t));
    const look = lookAngles(position, q.lat, q.lon, t);
    const sun = sunPositionKm(t);
    const approxNotes =
      ageDays > VALID_DAYS
        ? [
            `${sat.tle.fallback ? 'Current orbit data could not be loaded. ' : ''}The orbital elements are ${Math.round(ageDays)} days from this time, so the position is only illustrative.`,
          ]
        : [];
    const metadata = [
      ['Time', `${localTime(t)} your time · ${fmtUtc(t)}`],
      ['Below Hubble', `${fmtDeg(sub.lat, 2)}°, ${fmtDeg(sub.lon, 2)}°`],
      ['Altitude', `${Math.round(Math.hypot(...position) - R_EARTH)} km`],
      ['Speed', '7.6 km/s, one orbit every ~95 min'],
      [`Seen from ${q.place}`, look.el > 0 ? `${Math.round(look.el)}° above the ${compass(look.az)} horizon` : 'below the horizon'],
      ['In sunlight', inShadow(position, sun) ? 'No, in Earth’s shadow' : 'Yes'],
    ];
    if (pass) {
      metadata.push(
        ['Pass', `rises ${localTime(pass.rise, false)} in the ${compass(pass.riseAz)}, highest ${Math.round(pass.maxEl)}° in the ${compass(pass.maxAz)}, sets ${localTime(pass.set, false)} in the ${compass(pass.setAz)}`],
        ['Can you see it?', pass.visible ? 'Yes: dark sky and a sunlit telescope. Look for a steady moving star.' : pass.daylight ? 'No, it is daytime there.' : 'No, Hubble is in Earth’s shadow.'],
      );
    }
    metadata.push(['Orbit data', `CelesTrak (${sat.tle.fallback ? 'built-in copy' : 'current elements'}, ${ageDays < 1 ? 'under a day' : Math.round(ageDays) + ' days'} from this time)`]);

    return {
      missionId: 'live',
      photoId,
      timestamp: t,
      satellitePosition: position,
      approximate: approxNotes.length > 0,
      approxNotes,
      // Hubble's live pointing is not public: aim the model away from Earth and hide the sight line
      pointing: { type: 'radec', ...(() => { const u = unit(position); return { ra: ((Math.atan2(u[1], u[0]) / DEG) + 360) % 360, dec: Math.asin(u[2]) / DEG }; })() },
      extras: {
        scale: 'LEO',
        sun,
        target: pass ? `pass over ${q.place}` : live ? 'right now' : localTime(t),
        satelliteName: 'Hubble Space Telescope',
        fovDeg: 6,
        revealMode: 'sky',
        noPointing: true,
        live,
        orbitTrack,
        groundTrack,
        surfaceMarker: { lat: q.lat, lon: q.lon, label: q.place },
        credit: 'Orbit: CelesTrak. Position computed with SGP4 (satellite.js).',
        metadata,
      },
    };
  },
};
