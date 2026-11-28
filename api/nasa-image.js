// GET /api/nasa-image?path=image/<nasa_id>/<nasa_id>~<size>.jpg
// images-assets.nasa.gov sends no CORS headers, so pictures used as WebGL
// textures must come from our own origin. Strictly allow-listed.
import { cached, upstream, query, sendError, UpstreamError } from './_cache.js';

const HOST = 'https://images-assets.nasa.gov/';
const PATH_RE = /^image\/([A-Za-z0-9_.\-]+)\/\1~(thumb|small|medium|large|orig)\.jpg$/;

export default async function handler(req, res) {
  try {
    const path = query(req).get('path') || '';
    if (!PATH_RE.test(path)) throw new UpstreamError('Invalid image path', 400);

    const { buf, type } = await cached(`nasa:img:${path}`, 24 * 3600 * 1000, async () => {
      const r = await upstream(HOST + path, { timeoutMs: 30000 });
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > 15 * 1024 * 1024) throw new UpstreamError('Image too large', 502);
      return { value: { buf, type: r.headers.get('content-type') || 'image/jpeg' }, size: buf.length };
    });

    res.statusCode = 200;
    res.setHeader('Content-Type', type);
    res.setHeader('Content-Length', String(buf.length));
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=604800');
    res.end(buf);
  } catch (err) {
    sendError(res, err);
  }
}
