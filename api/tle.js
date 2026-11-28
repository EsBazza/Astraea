// GET /api/tle?catnr=20580  -> { name, line1, line2 }  (CelesTrak, cached 6 h)
import { cached, upstream, query, sendJson, sendError, UpstreamError } from './_cache.js';

const ALLOWED = new Set(['20580']); // HST. Add NORAD ids here as missions are added.

export default async function handler(req, res) {
  try {
    const catnr = query(req).get('catnr') || '20580';
    if (!ALLOWED.has(catnr)) throw new UpstreamError('Satellite not allowed', 400);
    const tle = await cached(`tle:${catnr}`, 6 * 3600 * 1000, async () => {
      const text = await (
        await upstream(`https://celestrak.org/NORAD/elements/gp.php?CATNR=${catnr}&FORMAT=tle`)
      ).text();
      const lines = text.split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean);
      const i = lines.findIndex((l) => l.startsWith('1 '));
      if (i < 0 || !lines[i + 1] || !lines[i + 1].startsWith('2 ')) {
        throw new UpstreamError('CelesTrak returned no TLE', 502);
      }
      return { value: { name: (lines[i - 1] || 'SAT').trim(), line1: lines[i], line2: lines[i + 1] } };
    });
    return sendJson(res, 200, tle, 3600);
  } catch (err) {
    return sendError(res, err);
  }
}
