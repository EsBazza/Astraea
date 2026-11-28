// GET /api/tle?catnr=20580  -> { name, line1, line2 }  (CelesTrak, cached 6 h)
// CelesTrak can be slow to answer a cold server. One retry with a shorter
// timeout, and the last good element set is kept and served if CelesTrak
// fails (elements a day or two old are still accurate to a few km).
import { cached, upstream, query, sendJson, sendError, UpstreamError } from './_cache.js';

const ALLOWED = new Set(['20580']); // HST. Add NORAD ids here as missions are added.
const lastGood = new Map(); // catnr -> { name, line1, line2 }

async function fetchTle(catnr) {
  const url = `https://celestrak.org/NORAD/elements/gp.php?CATNR=${catnr}&FORMAT=tle`;
  let res;
  try {
    res = await upstream(url, { timeoutMs: 9000 });
  } catch {
    res = await upstream(url, { timeoutMs: 9000 });
  }
  const text = await res.text();
  const lines = text.split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean);
  const i = lines.findIndex((l) => l.startsWith('1 '));
  if (i < 0 || !lines[i + 1] || !lines[i + 1].startsWith('2 ')) {
    throw new UpstreamError('CelesTrak returned no TLE', 502);
  }
  return { name: (lines[i - 1] || 'SAT').trim(), line1: lines[i], line2: lines[i + 1] };
}

export default async function handler(req, res) {
  try {
    const catnr = query(req).get('catnr') || '20580';
    if (!ALLOWED.has(catnr)) throw new UpstreamError('Satellite not allowed', 400);
    let tle;
    try {
      tle = await cached(`tle:${catnr}`, 6 * 3600 * 1000, async () => ({ value: await fetchTle(catnr) }));
      lastGood.set(catnr, tle);
    } catch (err) {
      tle = lastGood.get(catnr);
      if (!tle) throw err;
    }
    res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400, stale-if-error=604800');
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(tle));
  } catch (err) {
    return sendError(res, err);
  }
}
