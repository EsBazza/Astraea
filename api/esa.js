// ESA/Hubble picture search and sky registration (esahubble.org pages send no
// CORS headers and need parsing, so this runs server-side and is cached).
//   GET /api/esa?op=search&q=crab        -> [{ id, title, width, height }]
//   GET /api/esa?op=registration&id=heic0515a
//       -> { ra, dec, refX, refY, arcsecPerPx, rotationDeg, width, height, credit, ... }
import { cached, upstream, query, sendJson, sendError, UpstreamError } from './_cache.js';
import { ESA_ID_RE, esaUrls, parseSearch, parseRegistration, jpegSize } from './_esa.js';

const DAY = 24 * 3600 * 1000;
const UA = { 'User-Agent': 'mission-replay/0.1 (educational)' };

export default async function handler(req, res) {
  try {
    const q = query(req);
    const op = q.get('op');

    if (op === 'search') {
      const text = (q.get('q') || '').trim();
      if (!text || text.length > 60) throw new UpstreamError('Invalid search', 400);
      const results = await cached(`esa:search:${text.toLowerCase()}`, DAY, async () => {
        const html = await (await upstream(`https://esahubble.org/images/?search=${encodeURIComponent(text)}`, { headers: UA })).text();
        return { value: parseSearch(html).slice(0, 48) };
      });
      return sendJson(res, 200, results, 3600);
    }

    if (op === 'registration') {
      const id = q.get('id') || '';
      if (!ESA_ID_RE.test(id)) throw new UpstreamError('Invalid image id', 400);
      const reg = await cached(`esa:reg:${id}`, 30 * DAY, async () => {
        const urls = esaUrls(id);
        const html = await (await upstream(urls.page, { headers: UA })).text();
        const r = parseRegistration(html);
        if (!r) throw new UpstreamError('This picture has no sky registration', 404);
        // the registration refers to the 1280 px "screen" rendition
        const img = Buffer.from(await (await upstream(urls.screen, { headers: UA, timeoutMs: 30000 })).arrayBuffer());
        const size = jpegSize(img);
        if (!size) throw new UpstreamError('Could not read picture size', 502);
        return { value: { id, ...r, ...size } };
      });
      return sendJson(res, 200, reg, 86400);
    }

    throw new UpstreamError('Unknown op (expected search or registration)', 400);
  } catch (err) {
    return sendError(res, err);
  }
}
