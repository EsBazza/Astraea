// Image records from MAST's CAOM catalogue through its TAP service, which
// answers in a second or two where MAST's cone searches take up to two minutes.
import { upstream } from './_cache.js';

const TAP = 'https://mast.stsci.edu/vo-tap/api/v0.1/caom/sync';
const COLUMNS = ['obs_id', 'target_name', 't_min', 't_max', 'instrument_name', 'filters'];

/**
 * Science images of a field, earliest first. Real exposures only: no combined
 * "skycell" mosaics, detection images or calibrations.
 * @param {{ collection: 'HST'|'JWST', ra: number, dec: number, radiusDeg: number, from?: number|null, to?: number|null, limit?: number }} q
 *   from/to: start time window, MJD
 */
export async function findImages({ collection, ra, dec, radiusDeg, from = null, to = null, limit = 5000 }) {
  const num = (v) => Number(v).toFixed(6);
  // a box on the coordinates (a circle would need the slow position search)
  const half = Math.min(180, radiusDeg / Math.max(1e-6, Math.cos((dec * Math.PI) / 180)));
  const [lo, hi] = [ra - half, ra + half];
  let raRange = `s_ra BETWEEN ${num(lo)} AND ${num(hi)}`;
  if (lo < 0) raRange = `(s_ra >= ${num(lo + 360)} OR s_ra <= ${num(hi)})`; // across RA 0h
  else if (hi > 360) raRange = `(s_ra >= ${num(lo)} OR s_ra <= ${num(hi - 360)})`;
  const where = [
    `obs_collection='${collection === 'JWST' ? 'JWST' : 'HST'}'`,
    "dataproduct_type='image'",
    "intentType='science'",
    raRange,
    `s_dec BETWEEN ${num(dec - radiusDeg)} AND ${num(dec + radiusDeg)}`,
    't_min IS NOT NULL',
    // "+0" keeps the archive from searching by time first, which takes minutes
    from !== null && `t_min+0 >= ${num(from)}`,
    to !== null && `t_min+0 <= ${num(to)}`,
    "obs_id NOT LIKE 'hst_skycell%'",
    "filters NOT IN ('', 'detection', 'BLANK')",
    "target_name NOT IN ('DARK', 'BIAS', 'FLAT')",
  ].filter(Boolean);
  const query = `SELECT TOP ${Math.round(limit)} ${COLUMNS.join(',')} FROM dbo.obspointing WHERE ${where.join(' AND ')} ORDER BY t_min`;
  const params = new URLSearchParams({ LANG: 'ADQL', REQUEST: 'doQuery', FORMAT: 'json', QUERY: query });
  const ask = (timeoutMs) => upstream(`${TAP}?${params}`, { timeoutMs });
  // now and then a request gets stuck; asking again is quicker than waiting
  const { data } = await (await ask(15000).catch(() => ask(40000))).json();
  return data.map((row) => Object.fromEntries(COLUMNS.map((c, i) => [c, row[i]])));
}
