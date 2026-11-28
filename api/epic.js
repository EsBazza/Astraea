// GET /api/epic?op=dates            -> ["2026-11-25", ...] (newest first)
// GET /api/epic?date=YYYY-MM-DD      -> raw EPIC "natural" list for that day
import { cached, upstream, query, sendJson, sendError, UpstreamError } from './_cache.js';

const BASE = 'https://epic.gsfc.nasa.gov/api/natural';
const HOUR = 3600 * 1000;

export default async function handler(req, res) {
  try {
    const q = query(req);
    if (q.get('op') === 'dates') {
      const dates = await cached('epic:dates', HOUR, async () => {
        const json = await (await upstream(`${BASE}/all`)).json();
        const value = json.map((d) => d.date);
        return { value, size: value.length * 12 };
      });
      return sendJson(res, 200, dates, 600);
    }

    const date = q.get('date');
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new UpstreamError('Expected ?date=YYYY-MM-DD or ?op=dates', 400);
    }
    // Past days are immutable; today's list can still grow.
    const isRecent = Date.now() - Date.parse(`${date}T00:00:00Z`) < 3 * 24 * HOUR;
    const ttl = isRecent ? HOUR : 24 * HOUR;
    const list = await cached(`epic:date:${date}`, ttl, async () => {
      const text = await (await upstream(`${BASE}/date/${date}`)).text();
      return { value: JSON.parse(text), size: text.length };
    });
    return sendJson(res, 200, list, isRecent ? 600 : 86400);
  } catch (err) {
    return sendError(res, err);
  }
}
