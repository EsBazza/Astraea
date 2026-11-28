// ESA/Hubble page parsing, shared by api/esa.js and scripts/resolve-esa.mjs.

export const ESA_ID_RE = /^[a-z0-9]{4,24}$/;

export function esaUrls(esaId) {
  const cdn = 'https://cdn.esahubble.org/archives/images';
  return {
    thumb: `${cdn}/thumb300y/${esaId}.jpg`,
    screen: `${cdn}/screen/${esaId}.jpg`,
    large: `${cdn}/large/${esaId}.jpg`,
    page: `https://esahubble.org/images/${esaId}/`,
  };
}

export const decodeHtml = (s) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&deg;?/g, '°')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** The image list embedded in an esahubble.org search/listing page. */
export function parseSearch(html) {
  const re = /id: '([a-z0-9]+)',\s*title: '((?:[^'\\]|\\.)*)',\s*width: (\d+),\s*height: (\d+)/g;
  return [...html.matchAll(re)].map((m) => ({
    id: m[1],
    title: decodeHtml(m[2].replace(/\\'/g, "'")),
    width: Number(m[3]),
    height: Number(m[4]),
  }));
}

/**
 * Sky registration from an image page (WorldWideTelescope link) plus metadata.
 * Returns null when the page has no registration.
 * rotationDeg = WWT rotation − 180 = position angle of the image's up direction.
 */
export function parseRegistration(html) {
  const wwt = /ShowImage\.aspx\?([^"]+)/.exec(html);
  if (!wwt) return null;
  const q = new URLSearchParams(decodeHtml(wwt[1]));
  const credit = /<div class="credit">([\s\S]*?)<\/div>/.exec(html);
  const fov = /Field of view:<\/th><td>([^<]*)/.exec(html);
  const orient = /Orientation:<\/th><td>([^<]*)/.exec(html);
  const title = /<title>([^<|]*)/.exec(html);
  const release = /Release date:<\/th><td>([^<]*)/.exec(html);
  let pa = Number(q.get('rotation')) - 180;
  pa = ((pa + 540) % 360) - 180;
  const reg = {
    ra: Number(q.get('ra')),
    dec: Number(q.get('dec')),
    refX: Number(q.get('x')),
    refY: Number(q.get('y')),
    arcsecPerPx: Number(q.get('scale')),
    rotationDeg: +pa.toFixed(3),
    fovText: fov ? decodeHtml(fov[1]) : null,
    orientationText: orient ? decodeHtml(orient[1]) : null,
    esaTitle: title ? decodeHtml(title[1]) : null,
    credit: credit ? decodeHtml(credit[1]).replace(/^Credit:\s*/i, '') : 'NASA, ESA',
    releaseYear: release ? Number((/\b(19|20)\d{2}\b/.exec(release[1]) || [])[0]) || null : null,
  };
  if (![reg.ra, reg.dec, reg.refX, reg.refY, reg.arcsecPerPx].every(Number.isFinite)) return null;
  return reg;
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
