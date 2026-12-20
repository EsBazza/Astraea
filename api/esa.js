// ESA/Hubble and ESA/Webb picture search (in our own list, see _search.js) and sky
// registration (read from the picture's page, which sends no CORS headers; cached).
//   GET /api/esa?op=search&q=crab[&site=webb]   -> [{ id, title }]  (placeable pictures only)
//   GET /api/esa?op=registration&id=heic0515a[&site=webb]
//       -> { ra, dec, refX, refY, arcsecPerPx, rotationDeg, width, height, title, credit, released }
import { query, sendJson, sendError, UpstreamError } from './_cache.js';
import { ESA_ID_RE, isSite } from './_esa.js';
import { readRegistration } from './_esaPage.js';
import { findPictures } from './_search.js';
import PICTURES from './_pictures.js';

export default async function handler(req, res) {
  try {
    const q = query(req);
    const op = q.get('op');
    const site = q.get('site') || 'hubble';
    if (!isSite(site)) throw new UpstreamError('Unknown site (expected hubble or webb)', 400);

    if (op === 'search') {
      const text = (q.get('q') || '').trim();
      if (!text || text.length > 60) throw new UpstreamError('Invalid search', 400);
      return sendJson(res, 200, findPictures(PICTURES[site], text), 86400);
    }

    if (op === 'registration') {
      const id = q.get('id') || '';
      if (!ESA_ID_RE.test(id)) throw new UpstreamError('Invalid image id', 400);
      return sendJson(res, 200, await readRegistration(site, id), 86400);
    }

    throw new UpstreamError('Unknown op (expected search or registration)', 400);
  } catch (err) {
    return sendError(res, err);
  }
}
