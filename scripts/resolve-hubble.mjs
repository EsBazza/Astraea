// One-off: look up the observation record (time, instrument) for every curated
// Hubble target in MAST and write src/missions/hubble/observations.json.
// MAST cone searches on dense fields take 30-60 s, too slow to do per click.
//   node scripts/resolve-hubble.mjs
import { writeFileSync, readFileSync } from 'node:fs';
import { TARGETS } from '../src/missions/hubble/targets.js';

const INVOKE = 'https://mast.stsci.edu/api/v0/invoke';
const RADIUS = 0.1;
const mjd = (y) => Date.UTC(y, 0, 1) / 86400000 + 40587;

async function query(t, withWindow) {
  const filters = [
    { paramName: 'obs_collection', values: ['HST'] },
    { paramName: 'dataproduct_type', values: ['image'] },
    { paramName: 'intentType', values: ['science'] },
  ];
  if (withWindow) filters.push({ paramName: 't_min', values: [{ min: mjd(t.years[0]), max: mjd(t.years[1] + 1) }] });
  const request = {
    service: 'Mast.Caom.Filtered.Position',
    format: 'json',
    params: {
      columns: 'obs_id,target_name,t_min,t_max,instrument_name,filters',
      filters,
      position: `${t.ra}, ${t.dec}, ${RADIUS}`,
    },
    pagesize: 2000,
    page: 1,
  };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 180000);
  try {
    const res = await fetch(INVOKE, { method: 'POST', body: new URLSearchParams({ request: JSON.stringify(request) }), signal: ctrl.signal });
    const json = await res.json();
    const rows = (json.data || []).filter(
      (r) =>
        Number.isFinite(r.t_min) &&
        !String(r.obs_id).startsWith('hst_skycell') &&
        r.filters && !['detection', 'BLANK'].includes(r.filters) &&
        !['DARK', 'BIAS', 'FLAT'].includes(r.target_name),
    );
    rows.sort((a, b) => a.t_min - b.t_min);
    return { count: rows.length, earliest: rows[0] || null };
  } finally {
    clearTimeout(timer);
  }
}

async function resolve(t) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      let r = await query(t, true);
      let inWindow = true;
      if (!r.earliest) {
        r = await query(t, false);
        inWindow = false;
      }
      const e = r.earliest;
      console.log(`${t.id}: ${e ? `${e.obs_id} ${e.instrument_name} ${e.filters} ${new Date((e.t_min - 40587) * 86400000).toISOString()}` : 'none'} (${r.count} rows, inWindow=${inWindow})`);
      return e
        ? [t.id, { obs_id: e.obs_id, target_name: e.target_name, t_min: e.t_min, t_max: e.t_max, instrument_name: e.instrument_name, filters: e.filters, inWindow }]
        : [t.id, null];
    } catch (err) {
      console.log(`${t.id}: attempt ${attempt} failed (${err.message})`);
    }
  }
  return [t.id, null];
}

// Optional: node scripts/resolve-hubble.mjs lagoon twinjet  (re-resolve a subset, merge)
const only = process.argv.slice(2);
const file = new URL('../src/missions/hubble/observations.json', import.meta.url);
let previous = {};
if (only.length) {
  try {
    previous = JSON.parse(readFileSync(file, 'utf8')).observations || {};
  } catch {
    /* first run */
  }
}
const out = { ...previous };
const queue = TARGETS.filter((t) => !only.length || only.includes(t.id));
await Promise.all(
  Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const t = queue.shift();
      const [id, v] = await resolve(t);
      out[id] = v;
    }
  }),
);
const sorted = Object.fromEntries(TARGETS.map((t) => [t.id, out[t.id] ?? null]));
writeFileSync(
  file,
  JSON.stringify({ generated: new Date().toISOString(), source: 'MAST Mast.Caom.Filtered.Position', radiusDeg: RADIUS, observations: sorted }, null, 1) + '\n',
);
console.log('wrote observations.json');
