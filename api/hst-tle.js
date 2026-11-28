// GET /api/hst-tle?t=<ISO time>  -> { line1, line2, epoch, deltaDays }
// Nearest historical Hubble element set from the LOCAL Space-Track history
// (data/private/hst-gp-history.tle, fetched once by scripts/fetch-hst-history.mjs).
// The file is git-ignored and never deployed, so this endpoint only works on the
// machine that holds it; elsewhere it answers 404 and the app falls back to
// current CelesTrak elements (labelled approximate).
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { query, sendJson, sendError, UpstreamError } from './_cache.js';

const MAX_DELTA_DAYS = 3;
let history = null; // [{ jd, line1, line2 }] sorted

function epochJd(line1) {
  const yy = Number(line1.slice(18, 20));
  const doy = Number(line1.slice(20, 32));
  const year = yy < 57 ? 2000 + yy : 1900 + yy;
  return Date.UTC(year, 0, 1) / 86400000 + 2440587.5 + doy - 1;
}

async function load() {
  if (history) return history;
  let text;
  try {
    text = await readFile(join(process.cwd(), 'data', 'private', 'hst-gp-history.tle'), 'utf8');
  } catch {
    throw new UpstreamError('No local orbit history', 404);
  }
  const lines = text.split(/\r?\n/).filter(Boolean);
  const out = [];
  for (let i = 0; i + 1 < lines.length; i++) {
    if (lines[i].startsWith('1 ') && lines[i + 1].startsWith('2 ')) {
      out.push({ jd: epochJd(lines[i]), line1: lines[i], line2: lines[i + 1] });
      i++;
    }
  }
  out.sort((a, b) => a.jd - b.jd);
  history = out;
  return history;
}

export default async function handler(req, res) {
  try {
    const t = Date.parse(query(req).get('t') || '');
    if (!Number.isFinite(t)) throw new UpstreamError('Expected ?t=<ISO time>', 400);
    const h = await load();
    const jd = t / 86400000 + 2440587.5;
    let lo = 0;
    let hi = h.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (h[mid].jd < jd) lo = mid;
      else hi = mid;
    }
    const best = Math.abs(h[lo].jd - jd) <= Math.abs(h[hi].jd - jd) ? h[lo] : h[hi];
    const deltaDays = Math.abs(best.jd - jd);
    if (deltaDays > MAX_DELTA_DAYS) throw new UpstreamError('No element set near that time', 404);
    return sendJson(res, 200, {
      line1: best.line1,
      line2: best.line2,
      epoch: new Date((best.jd - 2440587.5) * 86400000).toISOString(),
      deltaDays: +deltaDays.toFixed(3),
      source: 'Space-Track.org / USSPACECOM (local)',
    });
  } catch (err) {
    return sendError(res, err);
  }
}
