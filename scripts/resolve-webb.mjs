// Prepare the Webb gallery: src/missions/webb/observations.json. For each curated
// picture: its sky registration (esawebb.org), when it was taken (MAST) and where
// Webb was at that moment (JPL Horizons).
//   node scripts/resolve-webb.mjs
// MAST's answers are kept in data/cache/ (git-ignored), so only missing ones are
// asked for again.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseRegistration, jpegSize } from '../api/_esa.js';

const at = (p) => new URL(`../${p}`, import.meta.url);
// targets.js also imports the generated JSON, which plain Node can't load: read the list only
const source = readFileSync(at('src/missions/webb/targets.js'), 'utf8');
const CURATED = new Function(`return ${/CURATED = (\[[\s\S]*?\n\]);/.exec(source)[1]}`)();

const UA = { 'User-Agent': 'mission-replay/0.1 (educational, local)' };
const cdn = 'https://cdn.esawebb.org/archives/images/screen';
const mjdToIso = (m) => new Date((m - 40587) * 86400000).toISOString();
const SCIENCE_START = 59700; // May 2022: first pictures were taken from June 2022
const get = async (url, opts = {}, ms = 60000) => {
  const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  return res;
};
async function retry(name, fn, times = 3) {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (err) {
      console.log(`${name}: attempt ${i} failed (${err.message})`);
      if (i === times) return null;
    }
  }
}
/** Run `fn` over the items, a few at a time. */
async function pool(items, size, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: size }, async () => {
    while (queue.length) await fn(queue.shift());
  }));
}

/** The wavelengths (µm) in a page's "Colours & filters" table. */
function wavelengthsUsed(html) {
  const from = html.indexOf('object_observation_div');
  if (from < 0) return [];
  const table = html.slice(from, html.indexOf('</table>', from));
  return [...new Set([...table.matchAll(/<td>\s*([\d.]+)\s*(nm|&mu;m|μm|µm)/g)].map((m) => Number(m[1]) / (m[2] === 'nm' ? 1000 : 1)))];
}
function releaseDate(html) {
  const m = /Release date:\s*(?:<[^>]+>\s*)*(\d{1,2} \w+ \d{4})/.exec(html);
  if (!m) throw new Error('no release date');
  return Date.parse(`${m[1]} UTC`);
}
/** "F444W;F470N" -> [4.44, 4.7] */
const filterWavelengths = (filters) => [...filters.matchAll(/F(\d{3,4})/g)].map((m) => Number(m[1]) / 100);

// ---- 1. registration, instruments and (when the page links it) the programme
const pages = {};
await pool(CURATED, 3, async (t) => {
  pages[t.id] = await retry(t.id, async () => {
    const html = await (await get(`https://esawebb.org/images/${t.esaId}/`, { headers: UA })).text();
    const reg = parseRegistration(html);
    if (!reg) throw new Error('no registration');
    const size = jpegSize(Buffer.from(await (await get(`${cdn}/${t.esaId}.jpg`, { headers: UA })).arrayBuffer()));
    const filters = html.slice(html.indexOf('object_observation_div'));
    return {
      reg: { ...reg, ...size },
      instruments: ['NIRCam', 'MIRI'].filter((n) => html.includes('object_observation_div') && filters.slice(0, filters.indexOf('</table>')).includes(`>${n}<`)),
      wavelengths: wavelengthsUsed(html),
      released: releaseDate(html),
      programmes: [...new Set([...html.matchAll(/program-information\?id=(\d{4})/g)].map((m) => m[1]))],
    };
  });
});

// ---- 2. observation records
const cacheFile = at('data/cache/webb-mast.json');
mkdirSync(at('data/cache/'), { recursive: true });
const cache = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, 'utf8')) : {};
await pool(CURATED.filter((t) => pages[t.id] && !cache[t.id]), 4, async (t) => {
  const { reg } = pages[t.id];
  // A range on the coordinates gives nearly the same rows as MAST's cone search
  // (it differs at the very edge) and usually answers faster. (No target is near RA 0h, where a range would wrap.)
  const r = 0.03;
  const dra = r / Math.cos((reg.dec * Math.PI) / 180);
  const rows = await retry(t.id, async () => {
    const request = {
      service: 'Mast.Caom.Filtered',
      format: 'json',
      params: {
        columns: 'obs_id,target_name,t_min,t_max,instrument_name,filters',
        filters: [
          { paramName: 'obs_collection', values: ['JWST'] },
          { paramName: 'dataproduct_type', values: ['image'] },
          { paramName: 'intentType', values: ['science'] },
          { paramName: 's_ra', values: [{ min: reg.ra - dra, max: reg.ra + dra }] },
          { paramName: 's_dec', values: [{ min: reg.dec - r, max: reg.dec + r }] },
        ],
      },
      pagesize: 5000,
      page: 1,
    };
    const json = await (await get('https://mast.stsci.edu/api/v0/invoke', { method: 'POST', body: new URLSearchParams({ request: JSON.stringify(request) }) }, 100000)).json();
    if (json.status !== 'COMPLETE') throw new Error(`MAST: ${json.status} ${json.msg}`);
    return json.data;
  }, 5);
  if (!rows) return;
  cache[t.id] = rows;
  writeFileSync(cacheFile, JSON.stringify(cache));
  console.log(`${t.id}: ${rows.length} records`);
});

/**
 * The exposure that started the picture: of the programmes that observed the
 * field before its release, the one whose filters match the picture's best.
 */
function pick(t) {
  const { instruments, programmes: linked, wavelengths, released } = pages[t.id];
  const before = released / 86400000 + 40587;
  const matches = (r) => filterWavelengths(r.filters).filter((f) => wavelengths.some((w) => Math.abs(f / w - 1) < 0.03));
  const byProgramme = new Map();
  for (const r of cache[t.id]) {
    if (!(r.t_min > SCIENCE_START && r.t_min < before) || !/^jw\d{5}/.test(r.obs_id)) continue;
    if (instruments.length && !instruments.some((n) => r.instrument_name.toUpperCase().startsWith(n.toUpperCase()))) continue;
    const found = matches(r);
    if (!found.length) continue;
    const id = String(Number(r.obs_id.slice(2, 7)));
    if (!byProgramme.has(id)) byProgramme.set(id, { id, rows: [], covered: new Set() });
    const p = byProgramme.get(id);
    p.rows.push(r);
    wavelengths.forEach((w) => found.some((f) => Math.abs(f / w - 1) < 0.03) && p.covered.add(w));
  }
  const all = [...byProgramme.values()];
  const most = Math.max(...all.map((p) => p.covered.size));
  const named = all.filter((p) => p.id === String(t.programme) || linked.includes(p.id));
  const best = named.length ? named : all.filter((p) => p.covered.size === most);
  const e = best.flatMap((p) => p.rows).sort((a, b) => a.t_min - b.t_min)[0];
  console.log(`${t.id.padEnd(13)} ${t.esaId} ${new Date(released).toISOString().slice(0, 10)} ${all.map((p) => `${p.id}:${p.covered.size}/${wavelengths.length}`).join(' ')} -> ${e ? `${best.length > 1 ? 'TIE ' : ''}${e.obs_id} ${mjdToIso(e.t_min)} ${e.target_name}` : 'NONE'}`);
  return e && { e, sure: best.length === 1 || named.length > 0 };
}

const chosen = CURATED.filter((t) => pages[t.id] && cache[t.id]).map((t) => ({ t, hit: pick(t) })).filter((x) => x.hit);

// ---- 3. Webb's position at those moments (geocentric, ICRF = J2000 equatorial, km)
const positions = new Map();
const times = [...new Set(chosen.map((x) => x.hit.e.t_min.toFixed(5)))].sort();
const q = new URLSearchParams({
  format: 'json', COMMAND: "'-170'", OBJ_DATA: "'NO'", MAKE_EPHEM: "'YES'", EPHEM_TYPE: "'VECTORS'", CENTER: "'500@399'",
  REF_PLANE: "'FRAME'", VEC_TABLE: "'1'", CSV_FORMAT: "'YES'", TIME_TYPE: "'UT'", TLIST_TYPE: "'MJD'", TLIST: `'${times.join(' ')}'`,
});
const horizons = await retry('horizons', async () => (await get(`https://ssd.jpl.nasa.gov/api/horizons.api?${q}`)).json());
const table = /\$\$SOE([\s\S]*?)\$\$EOE/.exec(horizons?.result || '');
if (!table) throw new Error(`Horizons gave no table: ${JSON.stringify(horizons).slice(0, 600)}`);
for (const line of table[1].trim().split('\n')) {
  const c = line.split(',').map((x) => x.trim());
  positions.set((Number(c[0]) - 2400000.5).toFixed(5), c.slice(2, 5).map((v) => Math.round(Number(v))));
}

const pictures = {};
for (const { t, hit } of chosen) {
  const { ra, dec, refX, refY, arcsecPerPx, rotationDeg, credit, width, height } = pages[t.id].reg;
  const { obs_id, instrument_name, filters, target_name, t_min } = hit.e;
  const positionKm = positions.get(t_min.toFixed(5));
  if (!positionKm) throw new Error(`No position for ${t.id}`);
  pictures[t.id] = {
    ra, dec, refX, refY, arcsecPerPx, rotationDeg, width, height, credit,
    obs: { obs_id, instrument_name, filters, target_name, t_min, sureProgramme: hit.sure },
    instruments: pages[t.id].instruments,
    positionKm,
  };
}
writeFileSync(
  at('src/missions/webb/observations.json'),
  JSON.stringify({ generated: new Date().toISOString(), source: 'esawebb.org (registration), MAST (observation records), JPL Horizons (position)', pictures }, null, 1) + '\n',
);
console.log(`wrote ${Object.keys(pictures).length} of ${CURATED.length}`);
