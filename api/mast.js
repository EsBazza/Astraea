// MAST proxy (MAST sends no CORS headers, so the browser cannot call it directly).
// Only two operations are allowed:
//   GET /api/mast?op=lookup&name=M42
//       -> { name, ra, dec }   (degrees, via MAST's SIMBAD/NED name resolver)
//   GET /api/mast?op=observations&ra=83.82&dec=-5.39[&from=MJD&to=MJD]
//       -> { earliest: { obs_id, target_name, t_min, t_max, instrument_name, filters } | null }
import { cached, upstream, query, sendJson, sendError, UpstreamError } from './_cache.js';
import { findImages } from './_tap.js';

const INVOKE = 'https://mast.stsci.edu/api/v0/invoke';
const DAY = 24 * 3600 * 1000;
const RADIUS_DEG = 0.1;

async function invoke(request, timeoutMs = 45000) {
  const body = new URLSearchParams({ request: JSON.stringify(request) });
  const res = await upstream(INVOKE, {
    method: 'POST',
    body,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    timeoutMs,
  });
  return res.json();
}

function num(q, key, { min = -Infinity, max = Infinity, optional = false } = {}) {
  const raw = q.get(key);
  if (raw === null || raw === '') {
    if (optional) return null;
    throw new UpstreamError(`Missing ${key}`, 400);
  }
  const v = Number(raw);
  if (!Number.isFinite(v) || v < min || v > max) throw new UpstreamError(`Invalid ${key}`, 400);
  return v;
}

export default async function handler(req, res) {
  try {
    const q = query(req);
    const op = q.get('op');

    if (op === 'lookup') {
      const name = (q.get('name') || '').trim();
      if (!name || name.length > 80) throw new UpstreamError('Invalid name', 400);
      const result = await cached(`mast:lookup:${name.toLowerCase()}`, 30 * DAY, async () => {
        const json = await invoke({ service: 'Mast.Name.Lookup', params: { input: name, format: 'json' }, format: 'json' });
        const c = json.resolvedCoordinate && json.resolvedCoordinate[0];
        if (!c) throw new UpstreamError(`Could not resolve "${name}"`, 404);
        return { value: { name: c.canonicalName || name, ra: c.ra, dec: c.decl } };
      });
      return sendJson(res, 200, result, 86400);
    }

    if (op === 'observations') {
      const ra = num(q, 'ra', { min: 0, max: 360 });
      const dec = num(q, 'dec', { min: -90, max: 90 });
      const from = num(q, 'from', { min: 40000, max: 80000, optional: true });
      const to = num(q, 'to', { min: 40000, max: 80000, optional: true });

      const result = await cached(`mast:obs:${ra.toFixed(4)}:${dec.toFixed(4)}:${from}:${to}`, 7 * DAY, async () => {
        const [earliest = null] = await findImages({ collection: 'HST', ra, dec, radiusDeg: RADIUS_DEG, from, to, limit: 1 });
        return { value: { earliest } };
      });
      return sendJson(res, 200, result, 86400);
    }

    throw new UpstreamError('Unknown op (expected lookup or observations)', 400);
  } catch (err) {
    return sendError(res, err);
  }
}
