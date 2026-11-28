// Archive previews (HLA fitscut) paint "no data" white. Bright nebulae can be
// white too, but no-data regions always touch the image border, so flood-fill
// near-white pixels inward from the edges only.

/**
 * @param {HTMLImageElement} img  loaded, CORS-clean
 * @param {{ alpha: boolean }} opts  alpha: make no-data transparent (else black)
 * @returns {HTMLCanvasElement}
 */
export function keyBorderWhite(img, { alpha }) {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const im = ctx.getImageData(0, 0, w, h);
  const d = im.data;
  const white = (p) => {
    const i = p * 4;
    const lo = Math.min(d[i], d[i + 1], d[i + 2]);
    return lo > 225 && Math.max(d[i], d[i + 1], d[i + 2]) - lo < 24;
  };
  const seen = new Uint8Array(w * h);
  const stack = [];
  const push = (p) => {
    if (!seen[p] && white(p)) {
      seen[p] = 1;
      stack.push(p);
    }
  };
  for (let x = 0; x < w; x++) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    push(y * w);
    push(y * w + w - 1);
  }
  while (stack.length) {
    const p = stack.pop();
    const x = p % w;
    const i = p * 4;
    if (alpha) d[i + 3] = 0;
    else d[i] = d[i + 1] = d[i + 2] = 0;
    if (x > 0) push(p - 1);
    if (x < w - 1) push(p + 1);
    if (p >= w) push(p - w);
    if (p < w * (h - 1)) push(p + w);
  }
  ctx.putImageData(im, 0, 0);
  return c;
}
