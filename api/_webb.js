// When a Webb picture was taken, and where Webb was. Used by api/webb.js (any
// picture) and scripts/resolve-webb.mjs (the curated ones, ahead of time).
import { upstream, UpstreamError } from './_cache.js';
import { findImages } from './_tap.js';

const MJD_1970 = 40587;
const SCIENCE_START = 59700; // May 2022: the first pictures were taken from June 2022
const RADIUS_DEG = 0.03;
const sameWavelength = (a, b) => Math.abs(a / b - 1) < 0.03;

/** "F444W;F470N" -> [4.44, 4.7] */
const filterWavelengths = (filters) => [...filters.matchAll(/F(\d{3,4})/g)].map((m) => Number(m[1]) / 100);

/**
 * The exposure that started a picture. Several programmes may have observed the
 * field before the picture came out: take the one named by the page (or by
 * `programme`), else the one whose filters match the picture's best.
 * @param {object} page  from parsePage()
 * @param {object[]} rows  from findImages(), earliest first
 * @returns {{ obs: object, sure: boolean }|null}  sure: only one programme fits
 */
export function pickExposure(page, rows, programme) {
  const { instruments, wavelengths } = page;
  const byProgramme = new Map(); // id -> { rows, covered: wavelengths of the picture it has }
  for (const r of rows) {
    const id = /^jw(\d{5})/.exec(r.obs_id)?.[1];
    if (!id) continue;
    if (instruments.length && !instruments.some((n) => r.instrument_name.toUpperCase().startsWith(n.toUpperCase()))) continue;
    const covered = wavelengths.filter((w) => filterWavelengths(r.filters).some((f) => sameWavelength(f, w)));
    if (wavelengths.length && !covered.length) continue;
    const key = String(Number(id));
    if (!byProgramme.has(key)) byProgramme.set(key, { rows: [], covered: new Set() });
    const p = byProgramme.get(key);
    p.rows.push(r);
    covered.forEach((w) => p.covered.add(w));
  }
  if (!byProgramme.size) return null;
  const all = [...byProgramme];
  const named = all.filter(([id]) => id === String(programme) || page.programmes.includes(id));
  const most = Math.max(...all.map(([, p]) => p.covered.size));
  const best = named.length ? named : all.filter(([, p]) => p.covered.size === most);
  const obs = best.flatMap(([, p]) => p.rows).sort((a, b) => a.t_min - b.t_min)[0];
  return { obs, sure: named.length > 0 || best.length === 1 };
}

/** Webb's positions at some times (MJD, UT): geocentric J2000 km, in the same order. */
async function webbPositions(mjds) {
  const times = [...new Set(mjds.map((t) => t.toFixed(5)))].sort();
  const params = new URLSearchParams({
    format: 'json', COMMAND: "'-170'", OBJ_DATA: "'NO'", MAKE_EPHEM: "'YES'", EPHEM_TYPE: "'VECTORS'", CENTER: "'500@399'",
    REF_PLANE: "'FRAME'", VEC_TABLE: "'1'", CSV_FORMAT: "'YES'", TIME_TYPE: "'UT'", TLIST_TYPE: "'MJD'", TLIST: `'${times.join(' ')}'`,
  });
  const { result } = await (await upstream(`https://ssd.jpl.nasa.gov/api/horizons.api?${params}`, { timeoutMs: 60000 })).json();
  const table = /\$\$SOE([\s\S]*?)\$\$EOE/.exec(result || '');
  if (!table) throw new UpstreamError('JPL Horizons gave no position for Webb');
  const positions = new Map(
    table[1].trim().split('\n').map((line) => {
      const c = line.split(',').map((x) => x.trim());
      return [(Number(c[0]) - 2400000.5).toFixed(5), c.slice(2, 5).map((v) => Math.round(Number(v)))];
    }),
  );
  return mjds.map((t) => {
    const p = positions.get(t.toFixed(5));
    if (!p) throw new UpstreamError('JPL Horizons gave no position for Webb');
    return p;
  });
}

/** @param {object} page  from parsePage()  @returns see pickExposure() */
export async function findExposure(page, programme) {
  const { ra, dec } = page.registration;
  const released = page.released ? Date.parse(page.released) / 86400000 + MJD_1970 : null;
  const rows = await findImages({ collection: 'JWST', ra, dec, radiusDeg: RADIUS_DEG, from: SCIENCE_START, to: released });
  return pickExposure(page, rows, programme);
}

/** Exposures with Webb's position added, as the Webb tab uses them. */
export async function withPositions(exposures) {
  const positions = await webbPositions(exposures.map((e) => e.obs.t_min));
  return exposures.map(({ obs, sure }, i) => ({
    obs: { obs_id: obs.obs_id, instrument_name: obs.instrument_name, filters: obs.filters, t_min: obs.t_min, sureProgramme: sure },
    positionKm: positions[i],
  }));
}
