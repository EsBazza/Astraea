// For each curated Hubble observation, pick the element set (from the local
// Space-Track history) whose epoch is closest to the observation time, and write
// src/missions/hubble/hst-tles.local.json (git-ignored). Offline; re-runnable.
//   node scripts/pick-hst-tles.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { twoline2satrec, propagate } from 'satellite.js';

const ROOT = new URL('../', import.meta.url);
const HISTORY = new URL('data/private/hst-gp-history.tle', ROOT);
const OBS = new URL('src/missions/hubble/observations.json', ROOT);
const OUT = new URL('src/missions/hubble/hst-tles.local.json', ROOT);
const MAX_DAYS = 3;

if (!existsSync(HISTORY)) {
  console.error('No local history yet. Run: node scripts/fetch-hst-history.mjs');
  process.exit(1);
}

const lines = readFileSync(HISTORY, 'utf8').split(/\r?\n/).filter(Boolean);
const sets = [];
for (let i = 0; i + 1 < lines.length; i++) {
  if (lines[i].startsWith('1 ') && lines[i + 1].startsWith('2 ')) {
    const satrec = twoline2satrec(lines[i], lines[i + 1]);
    sets.push({ line1: lines[i], line2: lines[i + 1], jd: satrec.jdsatepoch, satrec });
    i++;
  }
}
sets.sort((a, b) => a.jd - b.jd);
console.log(`History: ${sets.length.toLocaleString('en-US')} element sets`);

/** binary search for the nearest epoch */
function nearest(jd) {
  let lo = 0;
  let hi = sets.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (sets[mid].jd < jd) lo = mid;
    else hi = mid;
  }
  return Math.abs(sets[lo].jd - jd) <= Math.abs(sets[hi].jd - jd) ? sets[lo] : sets[hi];
}

const { observations } = JSON.parse(readFileSync(OBS, 'utf8'));
const out = {};
for (const [id, o] of Object.entries(observations)) {
  if (!o) continue;
  const jd = o.t_min + 2400000.5; // MJD -> JD
  const s = nearest(jd);
  const days = Math.abs(s.jd - jd);
  const t = new Date((o.t_min - 40587) * 86400000);
  const pv = propagate(s.satrec, t);
  const ok = days <= MAX_DAYS && pv && pv.position && Number.isFinite(pv.position.x);
  const alt = ok ? Math.hypot(pv.position.x, pv.position.y, pv.position.z) - 6378.137 : NaN;
  console.log(`${id.padEnd(10)} ${t.toISOString().slice(0, 16)}  nearest epoch Δ ${days.toFixed(2)} d  ${ok ? `alt ${alt.toFixed(0)} km` : 'SKIPPED'}`);
  if (ok) out[id] = { line1: s.line1, line2: s.line2, epochDeltaDays: +days.toFixed(3) };
}

writeFileSync(
  OUT,
  JSON.stringify({ source: 'Space-Track.org (USSPACECOM), gp_history', generated: new Date().toISOString(), maxEpochDeltaDays: MAX_DAYS, tles: out }, null, 1) + '\n',
);
console.log(`Wrote ${Object.keys(out).length} element sets to src/missions/hubble/hst-tles.local.json`);
