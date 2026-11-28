// GET /api/hla?ra=..&dec=..[&size=0.05]
// Hubble Legacy Archive images covering a position (HLA SIAP), newest first.
// Every HLA image has a fast preview (fitscut), an exact start time and a WCS,
// so archive replays can end on the real image placed on the sky.
import { cached, upstream, query, sendJson, sendError, UpstreamError } from './_cache.js';

const SIAP = 'https://hla.stsci.edu/cgi-bin/hlaSIAP.cgi';
const DAY = 24 * 3600 * 1000;

function num(q, key, min, max, fallback) {
  const raw = q.get(key);
  if ((raw === null || raw === '') && fallback !== undefined) return fallback;
  const v = Number(raw);
  if (!Number.isFinite(v) || v < min || v > max) throw new UpstreamError(`Invalid ${key}`, 400);
  return v;
}

const unescape = (s) => s.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&amp;/g, '&').trim();
const nums = (s) => String(s || '').trim().split(/\s+/).map(Number);

/** Parse the SIAP VOTable into plain rows keyed by FIELD id. */
function parseVoTable(xml) {
  const fields = [...xml.matchAll(/<FIELD ID="([^"]+)"/g)].map((m) => m[1]);
  return [...xml.matchAll(/<TR>([\s\S]*?)<\/TR>/g)].map((tr) => {
    const cells = [...tr[1].matchAll(/<TD>([\s\S]*?)<\/TD>/g)].map((td) => unescape(td[1]));
    return Object.fromEntries(fields.map((f, i) => [f, cells[i]]));
  });
}

export default async function handler(req, res) {
  try {
    const q = query(req);
    const ra = +num(q, 'ra', 0, 360).toFixed(5);
    const dec = +num(q, 'dec', -90, 90).toFixed(5);
    const size = +num(q, 'size', 0.001, 0.5, 0.05).toFixed(4);

    const result = await cached(`hla:${ra}:${dec}:${size}`, 7 * DAY, async () => {
      const url = `${SIAP}?pos=${ra},${dec}&size=${size}&format=image/jpeg&imagetype=best`;
      const xml = await (await upstream(url, { timeoutMs: 60000 })).text();
      const images = parseVoTable(xml)
        .filter(
          (r) =>
            r.Mode === 'IMAGE' &&
            ['2', '4'].includes(r.Level) && // combined single-filter, or colour
            r.Spectral_Elt !== 'detection' &&
            r.StartTime &&
            r.cd_matrix,
        )
        .map((r) => {
          const [cd11, cd12, cd21, cd22] = nums(r.cd_matrix);
          return {
            dataset: r.Dataset,
            title: r.Title,
            level: Number(r.Level),
            detector: r.Detector,
            aperture: r.Aperture,
            filter: r.Spectral_Elt,
            exposures: Number(r.NExposures),
            expTime: Number(r.ExpTime),
            start: `${r.StartTime.replace(' ', 'T')}Z`, // UTC
            proposal: r.PropID,
            pi: r.PI_Name,
            target: r.Target,
            // fitscut URL for the whole image; the client adds size/zoom
            url: r.URL,
            // WCS of the full-resolution image (FITS conventions, degrees)
            naxis: nums(r.naxis),
            crpix: nums(r.crpix),
            crval: nums(r.crval),
            cd: [cd11, cd12, cd21, cd22],
          };
        })
        .sort((a, b) => b.start.localeCompare(a.start))
        .slice(0, 80);
      return { value: { count: images.length, images }, size: JSON.stringify(images).length };
    });
    return sendJson(res, 200, result, 86400);
  } catch (err) {
    return sendError(res, err);
  }
}
