// "Tap the sky": what is at a tapped direction, and the small panel that says so.
import { radecToDir, dirToRadec, angleDeg } from '../math/basic.js';
import { STAR_NAMES, CONSTELLATIONS } from '../data/starNames.js';
import { fmtRa, fmtDec } from '../missions/hubble/orbit.js';

let catalog = null; // Promise<{ stars: {dir, ra, dec, mag, bv, name?, con?}[], vertices: {dir, con}[] }>

function loadCatalog() {
  if (!catalog) {
    catalog = Promise.all([
      fetch('/data/stars.json').then((r) => r.json()),
      fetch('/data/constellations.json').then((r) => r.json()),
    ]).then(([starsJson, lines]) => {
      const s = starsJson.stars;
      const stars = [];
      for (let i = 0; i < s.length; i += 4) {
        stars.push({ ra: s[i], dec: s[i + 1], mag: s[i + 2], bv: s[i + 3], dir: radecToDir(s[i], s[i + 1]) });
      }
      // attach proper names to the matching catalogue star (within 0.3°)
      for (const [name, ra, dec, con] of STAR_NAMES) {
        const d = radecToDir(ra, dec);
        let best = null;
        let bestSep = 0.3;
        for (const st of stars) {
          if (st.mag > 3.5) continue;
          const sep = angleDeg(d, st.dir);
          if (sep < bestSep) {
            best = st;
            bestSep = sep;
          }
        }
        if (best) Object.assign(best, { name, con });
      }
      const vertices = [];
      for (const [con, polylines] of Object.entries(lines)) {
        for (const line of polylines) for (const [ra, dec] of line) vertices.push({ con, dir: radecToDir(ra, dec) });
      }
      return { stars, vertices };
    });
    catalog.catch(() => (catalog = null));
  }
  return catalog;
}

/** The constellation figure nearest a direction (within 15°), as a full name. */
function nearConstellation(dir, vertices) {
  let best = null;
  let bestSep = 15;
  for (const v of vertices) {
    const sep = angleDeg(dir, v.dir);
    if (sep < bestSep) {
      best = v.con;
      bestSep = sep;
    }
  }
  return best ? CONSTELLATIONS[best] || best : null;
}

function colourName(bv) {
  if (bv < 0) return 'Blue-white';
  if (bv < 0.3) return 'White';
  if (bv < 0.6) return 'Yellow-white';
  if (bv < 1.0) return 'Yellow';
  if (bv < 1.4) return 'Orange';
  return 'Red-orange';
}

function brightness(mag) {
  const how = mag < 0.5 ? 'one of the brightest stars' : mag < 2 ? 'very bright' : mag < 4 ? 'easy to see' : 'faint, needs a dark sky';
  return `magnitude ${mag.toFixed(1)} · ${how}`;
}

/**
 * Identify what is at a tapped sky direction.
 * @param {number[]} dir  unit J2000
 * @param {number} degPerPx  angular size of a screen pixel
 * @param {{ target?: {dirJ2000:number[], name:string}, bodies?: {dirJ2000:number[], name:string}[] }} ctx
 */
export async function identify(dir, degPerPx, ctx = {}) {
  const { stars, vertices } = await loadCatalog();
  const reach = (px) => Math.max(0.05, px * degPerPx);
  const { ra, dec } = dirToRadec(dir);
  const near = nearConstellation(dir, vertices);

  // the observation's own target and named bodies win over stars
  const named = [];
  if (ctx.target) named.push({ ...ctx.target, kind: 'target' });
  for (const b of ctx.bodies || []) named.push({ ...b, kind: 'body' });
  let pick = null;
  for (const n of named) {
    const sep = angleDeg(dir, n.dirJ2000);
    if (sep < reach(30) && (!pick || sep < pick.sep)) pick = { ...n, sep };
  }
  if (pick) {
    const { ra: pra, dec: pdec } = dirToRadec(pick.dirJ2000);
    return {
      dirJ2000: pick.dirJ2000,
      eyebrow: pick.kind === 'target' ? 'Hubble target' : 'Solar system',
      title: pick.name,
      rows: [['Sky position', `RA ${fmtRa(pra)}, Dec ${fmtDec(pdec)}`], ...(near ? [['Near', near]] : [])],
      archiveQuery: `${pra.toFixed(4)} ${pdec.toFixed(4)}`,
    };
  }

  // stars: nearest within ~22 px, with a pull toward brighter ones
  let best = null;
  let bestScore = Infinity;
  for (const st of stars) {
    const sep = angleDeg(dir, st.dir);
    if (sep > reach(22)) continue;
    const score = sep * (1 + 0.12 * Math.max(0, st.mag));
    if (score < bestScore) {
      best = st;
      bestScore = score;
    }
  }
  if (best) {
    const con = best.con ? CONSTELLATIONS[best.con] : nearConstellation(best.dir, vertices);
    return {
      dirJ2000: best.dir,
      eyebrow: best.name ? `Star · ${con || ''}`.replace(/ · $/, '') : 'Star',
      title: best.name || `Star of magnitude ${best.mag.toFixed(1)}`,
      rows: [
        ['Brightness', brightness(best.mag)],
        ['Colour', colourName(best.bv)],
        ['Sky position', `RA ${fmtRa(best.ra)}, Dec ${fmtDec(best.dec)}`],
        ...(con && !best.name ? [['Near', con]] : []),
      ],
      archiveQuery: best.name || `${best.ra.toFixed(4)} ${best.dec.toFixed(4)}`,
    };
  }

  // empty sky: still useful to know where it is
  return {
    dirJ2000: dir,
    eyebrow: 'Sky',
    title: near ? `Near ${near}` : 'Empty sky',
    rows: [['Sky position', `RA ${fmtRa(ra)}, Dec ${fmtDec(dec)}`]],
    archiveQuery: `${ra.toFixed(4)} ${dec.toFixed(4)}`,
  };
}

/** Warm the catalogue (e.g. when Free look opens). */
export function preloadSkyInfo() {
  loadCatalog().catch(() => {});
}

/**
 * @param {HTMLElement} el
 * @param {ReturnType<typeof identify> extends Promise<infer T> ? T : never} info
 * @param {{ onArchive: (q: string) => void, onClose: () => void }} actions
 */
export function renderPick(el, info, { onArchive, onClose }) {
  const mk = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const head = mk('div', 'pick-head');
  const titles = mk('div');
  titles.append(mk('div', 'eyebrow', info.eyebrow), mk('h2', null, info.title));
  const close = mk('button', 'btn icon', '×');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close');
  close.addEventListener('click', onClose);
  head.append(titles, close);
  const dl = mk('dl');
  for (const [k, v] of info.rows) {
    const row = mk('div');
    row.append(mk('dt', null, k), mk('dd', null, v));
    dl.append(row);
  }
  const archive = mk('button', 'btn', 'Hubble images here');
  archive.type = 'button';
  archive.title = 'Search the Hubble archive at this position';
  archive.addEventListener('click', () => onArchive(info.archiveQuery));
  el.replaceChildren(head, dl, archive);
  el.hidden = false;
}

/** Full name of the constellation figure nearest a direction (within 15°), or null. */
export async function constellationNear(dir) {
  const { vertices } = await loadCatalog();
  return nearConstellation(dir, vertices);
}
