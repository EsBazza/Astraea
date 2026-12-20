// Look up the observation record (time, instrument) for every curated Hubble
// picture in MAST and write src/missions/hubble/observations.json.
//   node scripts/resolve-hubble.mjs [id ...]   (some ids: only those, the rest is kept)
import { writeFileSync, readFileSync } from 'node:fs';
import { TARGETS } from '../src/missions/hubble/targets.js';
import { findImages } from '../api/_tap.js';
import { pool } from '../api/_esaPage.js';

const RADIUS = 0.1;
const mjd = (year) => Date.UTC(year, 0, 1) / 86400000 + 40587;
const file = new URL('../src/missions/hubble/observations.json', import.meta.url);

/** The earliest exposure in the picture's years, else the earliest of all. */
async function resolve({ id, ra, dec, years }) {
  const field = { collection: 'HST', ra, dec, radiusDeg: RADIUS, limit: 1 };
  const [inYears] = await findImages({ ...field, from: mjd(years[0]), to: mjd(years[1] + 1) });
  const found = inYears || (await findImages(field))[0];
  console.log(`${id}: ${found ? `${found.obs_id} ${found.instrument_name} ${found.filters}${inYears ? '' : ' (outside its years)'}` : 'none'}`);
  return found ? { ...found, inWindow: !!inYears } : null;
}

const only = process.argv.slice(2);
const observations = only.length ? JSON.parse(readFileSync(file, 'utf8')).observations : {};
await pool(TARGETS.filter((t) => !only.length || only.includes(t.id)), 4, async (t) => {
  observations[t.id] = await resolve(t);
});
const sorted = Object.fromEntries(TARGETS.map((t) => [t.id, observations[t.id] ?? null]));
writeFileSync(file, JSON.stringify({ generated: new Date().toISOString(), source: 'MAST CAOM (TAP)', radiusDeg: RADIUS, observations: sorted }, null, 1) + '\n');
console.log('wrote observations.json');
