// Measure the Earth disk in a full-disk photo (EPIC): center and radius, as
// fractions of the image size. Done per image at load time on a 512 px copy
// (a few ms), so the projection never depends on a nominal plate scale.
//
// Method: threshold luminance against the black background; the widest row
// and tallest column of lit pixels give the disk diameter and center. EPIC
// sees Earth at a small phase angle, so the lit disk is nearly full; the dark
// crescent (if any) is on the side away from the Sun and does not shorten the
// widest row/column by more than a pixel or two.

const SIZE = 512;
const THRESHOLD = 14; // 0-255 luminance

/**
 * @param {HTMLImageElement|ImageBitmap} img
 * @returns {{ cx: number, cy: number, r: number, rx: number, ry: number } | null}
 *          cx, cy: center (0..1, from the top-left), r: radius as a fraction of width
 */
export function measureDisk(img) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, SIZE, SIZE);
  const { data } = ctx.getImageData(0, 0, SIZE, SIZE);
  const lit = new Uint8Array(SIZE * SIZE);
  for (let i = 0, p = 0; i < lit.length; i++, p += 4) {
    lit[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2] > THRESHOLD ? 1 : 0;
  }
  // require two consecutive lit pixels to ignore noise/stars
  const on = (x, y) => lit[y * SIZE + x] && lit[y * SIZE + Math.min(SIZE - 1, x + 1)];

  let best = { w: 0, y: 0, x0: 0, x1: 0 };
  for (let y = 0; y < SIZE; y++) {
    let x0 = -1;
    let x1 = -1;
    for (let x = 0; x < SIZE; x++) if (on(x, y)) { x0 = x; break; }
    if (x0 < 0) continue;
    for (let x = SIZE - 1; x >= 0; x--) if (lit[y * SIZE + x] && lit[y * SIZE + Math.max(0, x - 1)]) { x1 = x; break; }
    if (x1 - x0 > best.w) best = { w: x1 - x0, y, x0, x1 };
  }
  let bestC = { h: 0, x: 0, y0: 0, y1: 0 };
  for (let x = 0; x < SIZE; x++) {
    let y0 = -1;
    let y1 = -1;
    for (let y = 0; y < SIZE; y++) if (lit[y * SIZE + x] && lit[Math.min(SIZE - 1, y + 1) * SIZE + x]) { y0 = y; break; }
    if (y0 < 0) continue;
    for (let y = SIZE - 1; y >= 0; y--) if (lit[y * SIZE + x] && lit[Math.max(0, y - 1) * SIZE + x]) { y1 = y; break; }
    if (y1 - y0 > bestC.h) bestC = { h: y1 - y0, x, y0, y1 };
  }
  if (best.w < SIZE * 0.2 || bestC.h < SIZE * 0.2) return null; // no disk found

  const rx = (best.w + 1) / 2 / SIZE;
  const ry = (bestC.h + 1) / 2 / SIZE;
  return {
    cx: (best.x0 + best.x1 + 1) / 2 / SIZE,
    cy: (bestC.y0 + bestC.y1 + 1) / 2 / SIZE,
    r: Math.max(rx, ry), // the lit side may be trimmed by a pixel; the larger extent is the true limb
    rx,
    ry,
  };
}
