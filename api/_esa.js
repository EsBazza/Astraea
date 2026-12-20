// ESA/Hubble and ESA/Webb picture pages. The two sites share one layout, so one
// parser serves both. Used by the API, the scripts and (esaUrls) the browser.

export const ESA_ID_RE = /^[a-z0-9]{4,24}$/;
const HOSTS = { hubble: 'esahubble.org', webb: 'esawebb.org' };
export const isSite = (site) => Object.hasOwn(HOSTS, site);

/** @param {string} esaId  @param {'hubble'|'webb'} [site] */
export function esaUrls(esaId, site = 'hubble') {
  const cdn = `https://cdn.${HOSTS[site]}/archives/images`;
  return {
    thumb: `${cdn}/thumb300y/${esaId}.jpg`,
    // 1280 px wide; a picture's registration refers to this rendition
    screen: `${cdn}/screen/${esaId}.jpg`,
    page: `https://${HOSTS[site]}/images/${esaId}/`,
  };
}

export const searchUrl = (text, site) => `https://${HOSTS[site]}/images/?search=${encodeURIComponent(text)}`;

const decodeHtml = (s) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(?:39|x27);/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&deg;?/g, '°')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** The image list embedded in a search/listing page. */
export function parseSearch(html) {
  const re = /id: '([a-z0-9]+)',\s*title: '((?:[^'\\]|\\.)*)'/g;
  return [...html.matchAll(re)].map((m) => ({ id: m[1], title: decodeHtml(m[2].replace(/\\'/g, "'")) }));
}

/**
 * Sky registration from an image page: its WorldWideTelescope link carries the
 * reference position, reference pixel, scale and rotation. Null without one.
 * rotationDeg = WWT rotation − 180 = position angle of the image's up direction
 * (north→east, checked against "North is N° left of vertical" on the pages).
 */
function parseRegistration(html) {
  const wwt = /ShowImage\.aspx\?([^"]+)/.exec(html);
  if (!wwt) return null;
  const q = new URLSearchParams(decodeHtml(wwt[1]));
  const num = (key) => (q.get(key) ? Number(q.get(key)) : NaN);
  const reg = {
    ra: num('ra'),
    dec: num('dec'),
    refX: num('x'),
    refY: num('y'),
    arcsecPerPx: num('scale'),
    rotationDeg: +(((num('rotation') + 360) % 360) - 180).toFixed(3),
  };
  return Object.values(reg).every(Number.isFinite) && reg.arcsecPerPx > 0 ? reg : null;
}

/** Everything the replays need from an image page. */
export function parsePage(html) {
  const title = /<title>([^<|]*)/.exec(html);
  const credit = /<div class="credit">([\s\S]*?)<\/div>/.exec(html);
  const release = /Release date:\s*(?:<[^>]+>\s*)*(\d{1,2} \w+ \d{4})/.exec(html);
  const released = release ? Date.parse(`${release[1]} UTC`) : NaN;
  // the "Colours & filters" table: which instruments and wavelengths (µm) were used
  const from = html.indexOf('object_observation_div');
  const table = from < 0 ? '' : html.slice(from, html.indexOf('</table>', from));
  const wavelengths = [...table.matchAll(/<td>\s*([\d.]+)\s*(nm|&mu;m|μm|µm)/g)].map((m) => Number(m[1]) / (m[2] === 'nm' ? 1000 : 1));
  return {
    registration: parseRegistration(html),
    title: title ? decodeHtml(title[1]) : null,
    credit: credit ? decodeHtml(credit[1]).replace(/^Credit:\s*/i, '') : 'NASA, ESA',
    released: Number.isFinite(released) ? new Date(released).toISOString().slice(0, 10) : null,
    wavelengths: [...new Set(wavelengths)],
    instruments: ['NIRCam', 'MIRI'].filter((n) => table.includes(`>${n}<`)),
    programmes: [...new Set([...html.matchAll(/program-information\?id=(\d{4})/g)].map((m) => m[1]))],
  };
}

/** width/height from a JPEG's SOF marker */
export function jpegSize(buf) {
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = buf[i + 1];
    const len = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  return null;
}
