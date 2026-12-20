// When a Webb picture was taken and where Webb was at that moment.
//   GET /api/webb?id=weic2205a
//       -> { obs: { obs_id, instrument_name, filters, t_min, sureProgramme }, positionKm }
//       -> { obs: null } when no public observation matches the picture
import { cached, query, sendJson, sendError, UpstreamError } from './_cache.js';
import { ESA_ID_RE } from './_esa.js';
import { readPage } from './_esaPage.js';
import { findExposure, withPositions } from './_webb.js';

const DAY = 24 * 3600 * 1000;

export default async function handler(req, res) {
  try {
    const id = query(req).get('id') || '';
    if (!ESA_ID_RE.test(id)) throw new UpstreamError('Invalid image id', 400);
    const result = await cached(`webb:${id}`, 7 * DAY, async () => {
      const page = await readPage('webb', id);
      if (!page.registration) throw new UpstreamError('This picture has no sky registration', 404);
      const exposure = await findExposure(page);
      return { value: exposure ? (await withPositions([exposure]))[0] : { obs: null } };
    });
    return sendJson(res, 200, result, 86400);
  } catch (err) {
    return sendError(res, err);
  }
}
