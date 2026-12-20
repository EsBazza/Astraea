// Sky survey cutouts: DSS2 colour from CDS hips2fits (TAN projection, north up,
// east left), served through our cached proxy (api/hips.js).
// https://alasky.cds.unistra.fr/hips-image-services/hips2fits
import { skyPatchBasis, dirToRadec, ARCSEC } from '../math/basic.js';

/** URL of a cached survey cutout. */
function surveyUrl(ra, dec, fovDeg, px = 1024) {
  const q = new URLSearchParams({ ra: ra.toFixed(5), dec: dec.toFixed(5), fov: fovDeg.toFixed(5), px: String(px) });
  return `/api/hips?${q}`;
}

/**
 * A sky layer (see scene/sky.js setLayers) for a survey cutout.
 * @param {number} ra   degrees
 * @param {number} dec  degrees
 * @param {number} fovDeg  angular width of the cutout
 * @param {number} [px]    image size in pixels (square)
 */
export function surveyLayer(ra, dec, fovDeg, px = 1024) {
  // use the same rounding as the URL so the layer geometry matches the image
  const fov = +fovDeg.toFixed(5);
  return {
    kind: 'survey',
    url: surveyUrl(ra, dec, fov, px),
    ra,
    dec,
    refX: px / 2,
    refY: px / 2,
    arcsecPerPx: (fov * 3600) / px,
    rotationDeg: 0,
    width: px,
    height: px,
    feather: 0.18,
    credit: 'DSS2 colour survey via CDS hips2fits',
  };
}

/** A registered picture as a sky layer. `t` is its registration (see api/_esa.js). */
export function pictureLayer(t, url) {
  const { ra, dec, refX, refY, arcsecPerPx, rotationDeg, width, height, credit } = t;
  return { kind: 'image', url, ra, dec, refX, refY, arcsecPerPx, rotationDeg, width, height, feather: 0.03, credit };
}

/**
 * The middle of a registered picture: { ra, dec } in degrees. Its registration
 * is about a reference pixel, which can be anywhere in it.
 */
export function pictureCentre(t) {
  const { center, up, right } = skyPatchBasis(t.ra, t.dec, t.rotationDeg);
  const x = (t.width / 2 - t.refX) * t.arcsecPerPx * ARCSEC;
  const y = (t.refY - t.height / 2) * t.arcsecPerPx * ARCSEC; // pixel rows run downward
  return dirToRadec(center.map((c, i) => c + right[i] * x + up[i] * y));
}

/** Width and height of a picture on the sky, as text. */
export function fieldOfView(t) {
  return [t.width, t.height].map((px) => `${((px * t.arcsecPerPx) / 60).toFixed(2)}′`).join(' × ');
}

/** The picture, plus a wider survey cutout under it. */
export function pictureLayers(t, url) {
  const imageFovDeg = (Math.max(t.width, t.height) * t.arcsecPerPx) / 3600;
  const { ra, dec } = pictureCentre(t);
  return [surveyLayer(ra, dec, Math.min(8, Math.max(0.25, imageFovDeg * 4))), pictureLayer(t, url)];
}

/** Warm the browser/server cache for a layer (fire and forget). */
export function prefetchLayer(layer) {
  if (!layer || !layer.url) return;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = layer.url;
}
