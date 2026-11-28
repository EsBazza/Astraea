// MAST proxy (MAST sends no CORS headers, so the browser cannot call it directly).
// Only two operations are allowed:
//   GET /api/mast?op=lookup&name=M42
//       -> { name, ra, dec }   (degrees, via MAST's SIMBAD/NED name resolver)
//   GET /api/mast?op=observations&ra=83.82&dec=-5.39[&from=MJD&to=MJD][&radius=0.1]
//       -> { count, earliest: { obs_id, target_name, t_min, t_max, instrument_name, filters } | null }
import { cached, upstream, query, sendJson, sendError, UpstreamError } from './_cache.js';

const INVOKE = 'https://mast.stsci.edu/api/v0/invoke';
const DAY = 24 * 3600 * 1000;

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

/** Science image rows only: drop combined mosaics, detection images and calibrations. */
function scienceRows(rows) {
  return rows.filter(
    (r) =>
      Number.isFinite(r.t_min) &&
      !String(r.obs_id).startsWith('hst_skycell') &&
      r.filters &&
      !['detection', 'BLANK'].includes(r.filters) &&
      !['DARK', 'BIAS', 'FLAT'].includes(r.target_name),
  );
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
      const radius = num(q, 'radius', { min: 0.001, max: 1, optional: true }) ?? 0.1;
      const from = num(q, 'from', { min: 40000, max: 80000, optional: true });
      const to = num(q, 'to', { min: 40000, max: 80000, optional: true });

      const key = `mast:obs:${ra.toFixed(4)}:${dec.toFixed(4)}:${radius}:${from}:${to}`;
      const result = await cached(key, 7 * DAY, async () => {
        const filters = [
          { paramName: 'obs_collection', values: ['HST'] },
          { paramName: 'dataproduct_type', values: ['image'] },
          { paramName: 'intentType', values: ['science'] }, // drop darks/flats/biases
        ];
        if (from !== null && to !== null) filters.push({ paramName: 't_min', values: [{ min: from, max: to }] });
        const json = await invoke({
          service: 'Mast.Caom.Filtered.Position',
          format: 'json',
          params: {
            columns: 'obs_id,target_name,s_ra,s_dec,t_min,t_max,instrument_name,filters',
            filters,
            position: `${ra}, ${dec}, ${radius}`,
          },
          pagesize: 500,
          page: 1,
        });
        const rows = (json.data || []).filter(
          // Skip combined "skycell" mosaics; we want a real exposure time.
          (r) => Number.isFinite(r.t_min) && !String(r.obs_id).startsWith('hst_skycell'),
        );
        // Prefer real exposures (with filter names) over combined "detection" products.
        const real = scienceRows(rows);
        const pool = real.length ? real : rows;
        pool.sort((a, b) => a.t_min - b.t_min);
        const e = pool[0];
        const earliest = e
          ? {
              obs_id: e.obs_id,
              target_name: e.target_name,
              t_min: e.t_min,
              t_max: e.t_max,
              instrument_name: e.instrument_name,
              filters: e.filters,
            }
          : null;
        return { value: { count: rows.length, earliest } };
      });
      return sendJson(res, 200, result, 86400);
    }

    // Archive mode: recent science images of a field (newest first).
    //   GET /api/mast?op=list&ra=..&dec=..[&radius=0.05]
    if (op === 'list') {
      const ra = num(q, 'ra', { min: 0, max: 360 });
      const dec = num(q, 'dec', { min: -90, max: 90 });
      const radius = num(q, 'radius', { min: 0.001, max: 0.5, optional: true }) ?? 0.05;
      const key = `mast:list:${ra.toFixed(4)}:${dec.toFixed(4)}:${radius}`;
      const result = await cached(key, 7 * DAY, async () => {
        const json = await invoke(
          {
            service: 'Mast.Caom.Filtered.Position',
            format: 'json',
            params: {
              columns: 'obs_id,target_name,s_ra,s_dec,t_min,t_exptime,instrument_name,filters,proposal_id',
              filters: [
                { paramName: 'obs_collection', values: ['HST'] },
                { paramName: 'dataproduct_type', values: ['image'] },
                { paramName: 'intentType', values: ['science'] },
              ],
              position: `${ra}, ${dec}, ${radius}`,
            },
            pagesize: 2000,
            page: 1,
          },
          120000,
        );
        const rows = scienceRows(json.data || []).sort((a, b) => b.t_min - a.t_min);
        const value = {
          total: rows.length,
          observations: rows.slice(0, 80).map((r) => ({
            obs_id: r.obs_id,
            target_name: r.target_name,
            s_ra: r.s_ra,
            s_dec: r.s_dec,
            t_min: r.t_min,
            t_exptime: r.t_exptime,
            instrument_name: r.instrument_name,
            filters: r.filters,
            proposal_id: r.proposal_id,
          })),
        };
        return { value, size: JSON.stringify(value).length };
      });
      return sendJson(res, 200, result, 86400);
    }

    throw new UpstreamError('Unknown op (expected lookup, observations or list)', 400);
  } catch (err) {
    return sendError(res, err);
  }
}
