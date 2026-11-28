// Small orthographic globe from an equirectangular texture, lit at a given
// phase angle (light from the right). Used for planet thumbnails.

const cache = new Map();

function loadPixels(url) {
  if (!cache.has(url)) {
    cache.set(
      url,
      new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          const w = 512;
          const h = 256;
          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          const ctx = c.getContext('2d', { willReadFrequently: true });
          ctx.drawImage(img, 0, 0, w, h);
          resolve({ w, h, data: ctx.getImageData(0, 0, w, h).data });
        };
        img.onerror = reject;
        img.src = url;
      }),
    );
  }
  return cache.get(url);
}

/**
 * @param {string} url  equirectangular texture
 * @param {number} phaseDeg  Sun–body–observer angle (0 = full)
 * @param {number} [size]
 * @returns {Promise<string|null>} data URL, or null if the texture failed
 */
export async function globeThumb(url, phaseDeg, size = 160) {
  let tex;
  try {
    tex = await loadPixels(url);
  } catch {
    return null;
  }
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const out = ctx.createImageData(size, size);
  const r = size * 0.42;
  const cx = size / 2;
  const ph = (phaseDeg * Math.PI) / 180;
  const L = [Math.sin(ph), 0, Math.cos(ph)]; // light in view space (x right, z toward viewer)
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const x = (i + 0.5 - cx) / r;
      const y = (cx - (j + 0.5)) / r;
      const rr = x * x + y * y;
      if (rr > 1) continue;
      const z = Math.sqrt(1 - rr);
      const lon = Math.atan2(x, z);
      const lat = Math.asin(y);
      const u = Math.floor(((lon / (2 * Math.PI) + 0.5) % 1) * tex.w);
      const v = Math.floor((0.5 - lat / Math.PI) * (tex.h - 1));
      const k = (v * tex.w + u) * 4;
      const shade = 0.04 + 1.0 * Math.max(0, x * L[0] + z * L[2]);
      const o = (j * size + i) * 4;
      out.data[o] = Math.min(255, tex.data[k] * shade);
      out.data[o + 1] = Math.min(255, tex.data[k + 1] * shade);
      out.data[o + 2] = Math.min(255, tex.data[k + 2] * shade);
      out.data[o + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  return c.toDataURL('image/png');
}
