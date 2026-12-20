// Planets: the Sun, Moon and planets as seen through a telescope from a place
// on Earth at a chosen time. Positions, phases, sizes, spin axes and Jupiter's
// moons come from astronomy-engine; the Sun ends on the real SDO image nearest
// that time (Helioviewer). Planet surfaces are texture maps, not photographs.
import { latLonToJ2000, radecToDir, DEG, fmtDeg } from '../../math/basic.js';
import { globeThumb } from '../../data/globeThumb.js';
import { surveyLayer } from '../../data/hips.js';

const AU_KM = 149597870.7;
const R_EARTH = 6378.137;
const astro = () => import('astronomy-engine');

export const BODIES = [
  { id: 'sun', name: 'Sun', radiusKm: 695700 },
  { id: 'moon', name: 'Moon', radiusKm: 1737.4, tex: 'moon' },
  { id: 'mercury', name: 'Mercury', radiusKm: 2439.7, tex: 'mercury' },
  { id: 'venus', name: 'Venus', radiusKm: 6051.8, tex: 'venus' },
  { id: 'mars', name: 'Mars', radiusKm: 3389.5, tex: 'mars', flattening: 0.0059 },
  { id: 'jupiter', name: 'Jupiter', radiusKm: 71492, tex: 'jupiter', flattening: 0.0649 },
  { id: 'saturn', name: 'Saturn', radiusKm: 60268, tex: 'saturn', flattening: 0.098, rings: { innerKm: 74658, outerKm: 140220 } },
  { id: 'uranus', name: 'Uranus', radiusKm: 25559, tex: 'uranus', flattening: 0.0229 },
  { id: 'neptune', name: 'Neptune', radiusKm: 24764, tex: 'neptune', flattening: 0.0171 },
];
const GALILEAN = [
  ['io', 'Io', 1821.6],
  ['europa', 'Europa', 1560.8],
  ['ganymede', 'Ganymede', 2634.1],
  ['callisto', 'Callisto', 2410.3],
];

// Default place: guessed from the browser's time zone, else Greenwich.
const PLACES = {
  greenwich: { name: 'Greenwich', lat: 51.4779, lon: -0.0015 },
  manila: { name: 'Manila', lat: 14.5995, lon: 120.9842 },
  tokyo: { name: 'Tokyo', lat: 35.6762, lon: 139.6503 },
  sydney: { name: 'Sydney', lat: -33.8688, lon: 151.2093 },
  delhi: { name: 'New Delhi', lat: 28.6139, lon: 77.209 },
  berlin: { name: 'Berlin', lat: 52.52, lon: 13.405 },
  newyork: { name: 'New York', lat: 40.7128, lon: -74.006 },
  losangeles: { name: 'Los Angeles', lat: 34.0522, lon: -118.2437 },
  saopaulo: { name: 'São Paulo', lat: -23.5505, lon: -46.6333 },
};
const ZONE_PLACE = {
  'Asia/Manila': 'manila',
  'Asia/Tokyo': 'tokyo',
  'Australia/Sydney': 'sydney',
  'Asia/Kolkata': 'delhi',
  'Europe/Berlin': 'berlin',
  'America/New_York': 'newyork',
  'America/Los_Angeles': 'losangeles',
  'America/Sao_Paulo': 'saopaulo',
};
export { PLACES };

/** Real SDO/AIA 171 Å image of the Sun nearest `time` (Helioviewer; CORS-enabled). */
// Through our own /api/sun: Helioviewer sends no CORS headers, and a WebGL
// texture needs them (the Sun silently failed to appear without this).
function sunImageUrl(time, px, arcsecPerPx) {
  const minute = new Date(Math.round(time.getTime() / 60000) * 60000);
  const q = new URLSearchParams({ date: minute.toISOString(), scale: String(arcsecPerPx), px: String(px) });
  return `/api/sun?${q}`;
}

// SDO images start in 2010 (api/sun.js has the same limit) and there are none of the future.
const SDO_START = Date.UTC(2010, 4, 1);
export const hasSunImage = (time) => time.getTime() >= SDO_START && time.getTime() <= Date.now() + 3600000;
const SUN_COLOR = '#ffdf9e';
const SUN_DISC_THUMB = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#06080b"/><circle cx="60" cy="60" r="47" fill="${SUN_COLOR}"/></svg>`,
)}`;

const fmtUtc = (d) => d.toISOString().replace('T', ' ').replace(/:\d\d\.\d+Z$/, ' UTC');
const fmtAngle = (arcsec) => (arcsec >= 120 ? `${(arcsec / 60).toFixed(1)}′` : `${arcsec.toFixed(1)}″`);

/** Shared geometry for one body at one time and place. */
async function sight(body, query) {
  const A = await astro();
  const time = new Date(query.t);
  const obs = new A.Observer(query.lat, query.lon, 0);
  const eq = A.Equator(body.name, time, obs, false, true); // J2000, topocentric
  const eqDate = A.Equator(body.name, time, obs, true, true);
  const hz = A.Horizon(time, obs, eqDate.ra, eqDate.dec, 'normal');
  const distKm = eq.dist * AU_KM;
  const angRadArcsec = (Math.asin(body.radiusKm / distKm) / DEG) * 3600;
  const illum = body.id === 'sun' ? null : A.Illumination(body.name, time);
  return { A, time, obs, eq, hz, distKm, angRadArcsec, illum, raDeg: eq.ra * 15, dec: eq.dec };
}

/** Position angle (deg, north→east) of a J2000 direction projected at (ra, dec). */
export function positionAngle(vec, raDeg, decDeg) {
  const a = raDeg * DEG;
  const d = decDeg * DEG;
  const north = [-Math.sin(d) * Math.cos(a), -Math.sin(d) * Math.sin(a), Math.cos(d)];
  const east = [-Math.sin(a), Math.cos(a), 0];
  const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  return Math.atan2(dot(vec, east), dot(vec, north)) / DEG;
}

/** @type {import('../types.js').Mission} */
export default {
  id: 'planets',
  label: 'Planets',
  subtitle: 'The Sun, Moon and planets through a telescope, from a place on Earth at any time.',
  query: { type: 'observer' },
  model: null, // the observer has no spacecraft

  places: PLACES,

  async defaultQuery() {
    let zone = '';
    try {
      zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      /* default */
    }
    const p = PLACES[ZONE_PLACE[zone] || 'greenwich'];
    const t = new Date();
    t.setSeconds(0, 0);
    return { t: t.toISOString(), lat: p.lat, lon: p.lon, place: p.name };
  },

  prefetch(photoId) {
    if (photoId !== 'sun') return;
    const time = new Date(this._lastQuery ? this._lastQuery.t : Date.now());
    if (!hasSunImage(time)) return;
    // the Sun image takes a few seconds to render server-side
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = sunImageUrl(time, 1024, 2.5);
  },

  async listPhotos(query) {
    this._lastQuery = query;
    return Promise.all(
      BODIES.map(async (b) => {
        const s = await sight(b, query);
        const up = s.hz.altitude > 0;
        const phase = s.illum ? s.illum.phase_angle : 0;
        return {
          id: b.id,
          title: b.name,
          subtitle: up ? `${Math.round(s.hz.altitude)}° up` : 'below horizon',
          timestamp: s.time,
          thumbUrl: b.id === 'sun' ? (hasSunImage(s.time) ? sunImageUrl(s.time, 160, 15) : SUN_DISC_THUMB) : await globeThumb(`/textures/planets/${b.tex}.jpg`, phase),
          imageUrl: null,
        };
      }),
    );
  },

  async getObservation(photoId, { onProgress } = {}) {
    const query = this._lastQuery;
    const body = BODIES.find((b) => b.id === photoId);
    if (!body || !query) throw new Error('Pick a body from the list first');
    onProgress && onProgress('Computing positions');
    const s = await sight(body, query);
    const { A, time } = s;

    // Observer on Earth's surface, J2000 km (GAST; precession ignored like the Earth mesh)
    const gst = A.SiderealTime(time) * 15 * DEG;
    const observerKm = latLonToJ2000(query.lat, query.lon, gst).map((v) => v * R_EARTH);
    const vec = (v) => [v.x * AU_KM, v.y * AU_KM, v.z * AU_KM];
    const sunGeo = vec(A.GeoVector('Sun', time, true));
    const moonGeo = vec(A.GeoVector('Moon', time, true));
    const dirJ = radecToDir(s.raDeg, s.dec);
    const centerKm = dirJ.map((v) => v * s.distKm); // observer-centric

    const skyBodies = [];
    const skyLayers = [];
    let fovDeg;
    let systemFovDeg = null;
    const notes = [];

    const sunPhoto = body.id === 'sun' && hasSunImage(time);
    if (body.id === 'sun' && !sunPhoto) {
      // No image for this date: a plain disc of the right size, and the caption says so.
      const ax = A.RotationAxis('Sun', time);
      skyBodies.push({
        name: body.name,
        centerKm,
        radiusKm: body.radiusKm,
        selfLit: true,
        color: SUN_COLOR,
        pole: { ra: ax.ra * 15, dec: ax.dec },
        spinDeg: ax.spin,
        lightDirJ2000: dirJ,
      });
      fovDeg = 0.75;
    } else if (body.id === 'sun') {
      // Real image, solar north up; rotate by the solar pole's position angle.
      const pole = A.RotationAxis('Sun', time).north;
      const pa = positionAngle([pole.x, pole.y, pole.z], s.raDeg, s.dec);
      onProgress && onProgress('Fetching the SDO image');
      skyLayers.push({
        kind: 'image',
        url: sunImageUrl(time, 1024, 2.5),
        ra: s.raDeg,
        dec: s.dec,
        refX: 512,
        refY: 512,
        arcsecPerPx: 2.5,
        rotationDeg: pa,
        width: 1024,
        height: 1024,
        feather: 0,
        additive: true,
      });
      fovDeg = 0.75;
    } else if (body.id === 'moon') {
      // The scene already draws the Moon at its true position and size.
      fovDeg = ((s.angRadArcsec * 2) / 3600) * 1.5;
    } else {
      const ax = A.RotationAxis(body.name, time);
      const planetToSun = sunGeo.map((v, i) => v - (centerKm[i] + observerKm[i]));
      const sb = {
        name: body.name,
        centerKm,
        radiusKm: body.radiusKm,
        flattening: body.flattening || 0,
        texture: `/textures/planets/${body.tex}.jpg`,
        pole: { ra: ax.ra * 15, dec: ax.dec },
        spinDeg: ax.spin,
        lightDirJ2000: planetToSun,
        moons: [],
      };
      if (body.rings) sb.rings = { ...body.rings, texture: '/textures/planets/saturn_ring.png' };
      let extent = body.rings ? body.rings.outerKm : body.radiusKm;
      if (body.id === 'jupiter') {
        // Moon positions at the time the light left Jupiter
        const lightSec = s.distKm / 299792.458;
        const jm = A.JupiterMoons(new Date(time.getTime() - lightSec * 1000));
        for (const [key, name, r] of GALILEAN) {
          const m = jm[key];
          const off = [m.x * AU_KM, m.y * AU_KM, m.z * AU_KM];
          sb.moons.push({ name, radiusKm: r, centerKm: centerKm.map((v, i) => v + off[i]) });
          extent = Math.max(extent, Math.hypot(...off));
        }
      }
      skyBodies.push(sb);
      // end close on the planet (rings included); scroll out to see the moons
      const close = body.rings ? body.rings.outerKm * 1.25 : body.radiusKm * 2.2;
      fovDeg = ((2 * Math.atan(close / s.distKm)) / DEG) * 1.1;
      systemFovDeg = ((2 * Math.atan(extent / s.distKm)) / DEG) * 1.3;
    }

    if (s.hz.altitude <= 0) {
      notes.push(`Below the horizon from ${query.place} (altitude ${s.hz.altitude.toFixed(0)}°); shown as if Earth were transparent.`);
    }

    // Labels for every other body in the sky, for context in the wide view
    const skyMarkers = [];
    for (const other of BODIES) {
      if (other.id === body.id) continue;
      const e = A.Equator(other.name, time, s.obs, false, true);
      skyMarkers.push({ dirJ2000: radecToDir(e.ra * 15, e.dec), label: other.name });
    }

    const phasePct = s.illum ? Math.round(s.illum.phase_fraction * 100) : 100;
    const distText = s.distKm < 2e6 ? `${Math.round(s.distKm).toLocaleString('en-US')} km` : `${(s.distKm / AU_KM).toFixed(3)} AU`;
    return {
      missionId: 'planets',
      photoId,
      timestamp: time,
      satellitePosition: observerKm,
      approximate: false,
      approxNotes: notes,
      pointing: { type: 'radec', ra: s.raDeg, dec: s.dec },
      extras: {
        scale: 'LEO',
        sun: sunGeo,
        moon: moonGeo,
        target: body.name,
        instrument: 'Telescope',
        satelliteName: query.place,
        fovDeg,
        // naked-eye field, then (Jupiter) the moons' system, then the telescope view
        zoomFovs: [systemFovDeg && systemFovDeg > fovDeg * 2 ? Math.min(24, systemFovDeg) : 24, fovDeg],
        telescope: { minFovDeg: fovDeg / 4, maxFovDeg: 40 }, // scroll-wheel zoom range
        keepLabels: true,
        hideSunGlow: body.id === 'sun',
        belowHorizon: s.hz.altitude <= 0, // the scene hides Earth so the target stays visible
        // (no star survey behind the Sun: it would add stars onto the disc)
        // survey sized to the zoom so it stays sharp in the telescope views
        skyLayers:
          body.id === 'sun'
            ? skyLayers
            : [surveyLayer(s.raDeg, s.dec, Math.min(3, Math.max(0.2, (systemFovDeg || fovDeg) * 3)), 1024), ...skyLayers],
        skyBodies,
        skyMarkers,
        surfaceMarker: { lat: query.lat, lon: query.lon, label: query.place },
        revealMode: 'sky',
        imageCaption:
          body.id === 'sun'
            ? `${sunPhoto ? 'Solar Dynamics Observatory image (AIA 171 Å) nearest to this time, via Helioviewer.' : 'There is no Solar Dynamics Observatory image for this date (they run from May 2010 to now), so the Sun is drawn as a plain disc at its true apparent size.'} Never look at the Sun through a telescope without a proper solar filter. Scroll to change magnification.`
            : 'Position, size, phase and spin axis are computed for this time and place; the surface is a texture map, not a photograph. Scroll to change magnification.',
        credit:
          body.id === 'sun'
            ? `${sunPhoto ? 'NASA/SDO and the AIA science team, via Helioviewer.org. ' : ''}Positions: astronomy-engine.`
            : 'Texture: Solar System Scope (CC BY 4.0). Positions: astronomy-engine.',
        metadata: [
          ['Observer', `${query.place} (${fmtDeg(query.lat)}°, ${fmtDeg(query.lon)}°)`],
          ['Time', fmtUtc(time)],
          ['Altitude', `${s.hz.altitude.toFixed(1)}°, azimuth ${s.hz.azimuth.toFixed(0)}°`],
          ['Distance', distText],
          ['Apparent size', fmtAngle(s.angRadArcsec * 2)],
          ...(s.illum ? [['Magnitude', s.illum.mag.toFixed(1)], ['Illuminated', `${phasePct}%`]] : []),
          ['Telescope field', `${(fovDeg * 60).toFixed(fovDeg < 0.1 ? 1 : 0)}′`],
        ],
      },
    };
  },
};
