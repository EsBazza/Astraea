// GET /api/sun?date=<ISO>&scale=2.5&px=1024
// SDO/AIA 171 Å image of the Sun nearest a time, from Helioviewer, solar north
// up, centred. Helioviewer no longer sends CORS headers, so the browser cannot
// use its images as WebGL textures directly; this proxy serves them from our
// own origin. Parameters are validated and the layer fixed (not an open proxy).
import { cached, upstream, query, sendError, UpstreamError } from './_cache.js';

const BASE = 'https://api.helioviewer.org/v2/takeScreenshot/';
const DAY = 24 * 3600 * 1000;

export default async function handler(req, res) {
  try {
    const q = query(req);
    const t = Date.parse(q.get('date') || '');
    if (!Number.isFinite(t) || t < Date.UTC(2010, 4, 1) || t > Date.now() + DAY) {
      throw new UpstreamError('Expected ?date=<ISO time> from 2010-05 (SDO) to now', 400);
    }
    const scale = Number(q.get('scale') || 2.5);
    if (!Number.isFinite(scale) || scale < 0.6 || scale > 20) throw new UpstreamError('Invalid scale', 400);
    const px = [160, 256, 512, 1024].includes(Number(q.get('px'))) ? Number(q.get('px')) : 1024;
    // to the minute, so nearby requests share a cache entry (SDO cadence is 12 s anyway)
    const date = new Date(Math.round(t / 60000) * 60000).toISOString().replace(/\.\d+Z$/, 'Z');

    const buf = await cached(`sun:${date}:${scale}:${px}`, 30 * DAY, async () => {
      const params = new URLSearchParams({
        date,
        imageScale: String(scale),
        layers: '[SDO,AIA,AIA,171,1,100]',
        x0: '0',
        y0: '0',
        width: String(px),
        height: String(px),
        display: 'true',
        watermark: 'false',
      });
      const r = await upstream(`${BASE}?${params}`, { timeoutMs: 45000 });
      const type = r.headers.get('content-type') || '';
      if (!type.startsWith('image/')) throw new UpstreamError('Helioviewer returned no image', 502);
      const b = Buffer.from(await r.arrayBuffer());
      return { value: b, size: b.length };
    });

    res.statusCode = 200;
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Length', String(buf.length));
    // a past moment's image never changes
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=2592000');
    res.end(buf);
  } catch (err) {
    sendError(res, err);
  }
}
