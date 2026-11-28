// Detect placeholder images (e.g. HLA answers 200 with an all-white JPEG when it
// has no preview for a dataset). Needs a CORS-enabled source to read pixels.

/**
 * @param {HTMLImageElement} img  a loaded image (crossOrigin = 'anonymous')
 * @returns {boolean} true when the image is (nearly) uniform
 */
export function looksBlank(img) {
  try {
    const n = 32;
    const c = document.createElement('canvas');
    c.width = c.height = n;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, n, n);
    const { data } = ctx.getImageData(0, 0, n, n);
    let sum = 0;
    let sum2 = 0;
    for (let i = 0; i < data.length; i += 4) {
      const l = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      sum += l;
      sum2 += l * l;
    }
    const k = data.length / 4;
    const mean = sum / k;
    const sd = Math.sqrt(Math.max(0, sum2 / k - mean * mean));
    return sd < 3;
  } catch {
    return false; // tainted canvas etc.: assume it's real
  }
}

/** Load an image and report whether it is a usable (non-blank) picture. */
export function isUsableImage(url, timeoutMs = 15000) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = setTimeout(() => resolve(false), timeoutMs);
    img.onload = () => {
      clearTimeout(timer);
      resolve(!looksBlank(img));
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(false);
    };
    img.src = url;
  });
}
