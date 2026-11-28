// GET /api/hips?ra=..&dec=..&fov=..&px=1024
// DSS2 colour survey cutout (TAN, north up) from CDS hips2fits, cached.
// hips2fits sends no cache headers and takes ~3 s per cutout, so the browser
// can't cache it; this proxy keeps cutouts in memory and lets browsers and
// CDNs keep them for 30 days. Parameters are validated and the survey fixed,
// so this is not an open proxy.
import { cached, upstream, query, sendError, UpstreamError } from './_cache.js';

const BASE = 'https://alasky.cds.unistra.fr/hips-image-services/hips2fits';
const DAY = 24 * 3600 * 1000;

function num(q, key, min, max) {
  const v = Number(q.get(key));
  if (!Number.isFinite(v) || v < min || v > max) throw new UpstreamError(`Invalid ${key}`, 400);
  return v;
}

export default async function handler(req, res) {
  try {
    const q = query(req);
    // round so equivalent requests share a cache entry
    const ra = +num(q, 'ra', 0, 360).toFixed(5);
    const dec = +num(q, 'dec', -90, 90).toFixed(5);
    const fov = +num(q, 'fov', 0.001, 10).toFixed(5);
    const px = [256, 512, 1024].includes(Number(q.get('px'))) ? Number(q.get('px')) : 1024;

    const buf = await cached(`hips:${ra}:${dec}:${fov}:${px}`, 30 * DAY, async () => {
      const params = new URLSearchParams({
        hips: 'CDS/P/DSS2/color',
        width: String(px),
        height: String(px),
        fov: String(fov),
        projection: 'TAN',
        coordsys: 'icrs',
        ra: String(ra),
        dec: String(dec),
        format: 'jpg',
      });
      // CDS is sometimes slow to accept connections; one retry rides out most blips
      let r;
      try {
        r = await upstream(`${BASE}?${params}`, { timeoutMs: 40000 });
      } catch {
        r = await upstream(`${BASE}?${params}`, { timeoutMs: 40000 });
      }
      const b = Buffer.from(await r.arrayBuffer());
      return { value: b, size: b.length };
    });

    res.statusCode = 200;
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Content-Length', String(buf.length));
    res.setHeader('Cache-Control', 'public, max-age=2592000, s-maxage=2592000, immutable');
    res.end(buf);
  } catch (err) {
    sendError(res, err);
  }
}
