// Scan every EPIC day for photos where the Moon is in the frame, and especially
// where it passes in front of Earth (a transit). Writes public/data/epic-notable.json.
// Resumable: progress is kept in data/cache/epic-scan.json (git-ignored).
//   node scripts/find-epic-transits.mjs
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';

const API = 'https://epic.gsfc.nasa.gov/api/natural';
const CACHE_DIR = new URL('../data/cache/', import.meta.url);
const CHECKPOINT = new URL('epic-scan.json', CACHE_DIR);
const OUT = new URL('../public/data/epic-notable.json', import.meta.url);
const R_EARTH = 6371;
const R_MOON = 1737.4;
const HALF_FOV = 0.62 / 2; // degrees
const CONCURRENCY = 4;
const DEG = 180 / Math.PI;

const sub = (a, b) => [a.x - b.x, a.y - b.y, a.z - b.z];
const len = (v) => Math.hypot(...v);
const angle = (a, b) => Math.acos(Math.min(1, Math.max(-1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (len(a) * len(b))))) * DEG;

/** classify one EPIC entry; null when the Moon is not in the frame */
export function classify(e) {
  const p = e.dscovr_j2000_position;
  const m = e.lunar_j2000_position;
  const toEarth = [-p.x, -p.y, -p.z];
  const toMoon = sub(m, p);
  const dEarth = len(toEarth);
  const dMoon = len(toMoon);
  const sep = angle(toEarth, toMoon);
  const aEarth = Math.asin(R_EARTH / dEarth) * DEG;
  const aMoon = Math.asin(R_MOON / dMoon) * DEG;
  if (sep > HALF_FOV + aMoon) return null; // not in the picture
  const inFront = dMoon < dEarth;
  const overlap = aEarth + aMoon - sep; // > 0: discs overlap
  const kind = overlap > 0 ? (inFront ? 'transit' : 'occulted') : 'inframe';
  if (kind === 'occulted') return null; // behind Earth: invisible
  return {
    image: e.image,
    date: e.date,
    kind,
    sepDeg: +sep.toFixed(4),
    // 1 = Moon fully over Earth's disc, 0 = just touching
    depth: kind === 'transit' ? +Math.min(1, overlap / (2 * aMoon)).toFixed(3) : 0,
  };
}

async function fetchJson(url, tries = 4) {
  for (let i = 1; i <= tries; i++) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 30000);
      const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'mission-replay/0.1 (educational, local)' } });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      if (i === tries) throw err;
      await new Promise((r) => setTimeout(r, 1500 * i));
    }
  }
}

const isMain = (process.argv[1] || '').replace(/\\/g, '/').endsWith('scripts/find-epic-transits.mjs');
if (isMain) {
  mkdirSync(CACHE_DIR, { recursive: true });
  const state = existsSync(CHECKPOINT) ? JSON.parse(readFileSync(CHECKPOINT, 'utf8')) : { done: {}, hits: [] };
  const dates = (await fetchJson(`${API}/all`)).map((d) => d.date).sort();
  const todo = dates.filter((d) => !state.done[d]);
  console.log(`${dates.length} days, ${todo.length} to scan (${Object.keys(state.done).length} cached)`);

  let n = 0;
  let lastSave = Date.now();
  const save = () => writeFileSync(CHECKPOINT, JSON.stringify(state));
  const queue = [...todo];
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (queue.length) {
        const d = queue.shift();
        try {
          const list = await fetchJson(`${API}/date/${d}`);
          for (const e of list) {
            const hit = classify(e);
            if (hit) state.hits.push(hit);
          }
          state.done[d] = list.length;
        } catch (err) {
          console.log(`  ${d}: failed (${err.message}), will retry next run`);
        }
        n++;
        if (n % 100 === 0) console.log(`  ${n}/${todo.length}  hits so far: ${state.hits.length}`);
        if (Date.now() - lastSave > 15000) {
          save();
          lastSave = Date.now();
        }
      }
    }),
  );
  save();

  const hits = [...new Map(state.hits.map((h) => [h.image, h])).values()].sort((a, b) => a.date.localeCompare(b.date));
  const transits = hits.filter((h) => h.kind === 'transit');
  writeFileSync(
    OUT,
    JSON.stringify(
      {
        generated: new Date().toISOString(),
        method: 'Moon vs Earth angular separation seen from DSCOVR, from EPIC metadata (J2000 positions); in front when closer than Earth',
        daysScanned: Object.keys(state.done).length,
        transits,
        inFrame: hits.filter((h) => h.kind === 'inframe'),
      },
      null,
      1,
    ) + '\n',
  );
  console.log(`done: ${transits.length} transit photos, ${hits.length - transits.length} with the Moon in frame. Wrote public/data/epic-notable.json`);
}
