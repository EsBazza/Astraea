// CDS hips2fits: a cutout of an all-sky survey at any position, as a JPEG.
// TAN (gnomonic) projection, north up, east left; CORS-enabled.
// https://alasky.cds.unistra.fr/hips-image-services/hips2fits
// Data: DSS2 (Digitized Sky Survey) colour, via CDS/Aladin.

const BASE = 'https://alasky.cds.unistra.fr/hips-image-services/hips2fits';

/**
 * A sky layer (see scene/sky.js setLayers) for a survey cutout.
 * @param {number} ra   degrees
 * @param {number} dec  degrees
 * @param {number} fovDeg  angular width of the cutout
 * @param {number} [px]    image size in pixels (square)
 */
export function surveyLayer(ra, dec, fovDeg, px = 1024, hips = 'CDS/P/DSS2/color') {
  const q = new URLSearchParams({
    hips,
    width: String(px),
    height: String(px),
    fov: fovDeg.toFixed(5),
    projection: 'TAN',
    coordsys: 'icrs',
    ra: ra.toFixed(6),
    dec: dec.toFixed(6),
    format: 'jpg',
  });
  return {
    kind: 'survey',
    url: `${BASE}?${q}`,
    ra,
    dec,
    refX: px / 2,
    refY: px / 2,
    arcsecPerPx: (fovDeg * 3600) / px,
    rotationDeg: 0,
    width: px,
    height: px,
    feather: 0.18,
    credit: 'DSS2 colour survey via CDS hips2fits',
  };
}
