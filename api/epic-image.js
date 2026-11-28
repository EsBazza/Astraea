// GET /api/epic-image?path=YYYY/MM/DD/{png|jpg|thumbs}/epic_1b_YYYYMMDDhhmmss.{png|jpg}
// Streams an EPIC archive image. The path is strictly allow-listed so this
// cannot be used as an open proxy.
import { cached, upstream, query, sendError, UpstreamError } from './_cache.js';

const ARCHIVE = 'https://epic.gsfc.nasa.gov/archive/natural/';
const PATH_RE = /^\d{4}\/\d{2}\/\d{2}\/(png\/epic_1b_\d{14}\.png|jpg\/epic_1b_\d{14}\.jpg|thumbs\/epic_1b_\d{14}\.jpg)$/;

export default async function handler(req, res) {
  try {
    const path = query(req).get('path') || '';
    if (!PATH_RE.test(path)) throw new UpstreamError('Invalid image path', 400);

    const { buf, type } = await cached(`epic:img:${path}`, 24 * 3600 * 1000, async () => {
      const r = await upstream(ARCHIVE + path, { timeoutMs: 30000 });
      const buf = Buffer.from(await r.arrayBuffer());
      return { value: { buf, type: r.headers.get('content-type') || 'image/jpeg' }, size: buf.length };
    });

    res.statusCode = 200;
    res.setHeader('Content-Type', type);
    res.setHeader('Content-Length', String(buf.length));
    // Archive files never change.
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=31536000, immutable');
    res.end(buf);
  } catch (err) {
    sendError(res, err);
  }
}
