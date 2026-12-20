// Reading ESA/Hubble and ESA/Webb pages, for the API and the scripts.
import { cached, upstream, UpstreamError } from './_cache.js';
import { esaUrls, searchUrl, parseSearch, parsePage, jpegSize } from './_esa.js';

const DAY = 24 * 3600 * 1000;

/** Run `fn` over the items, at most `size` at a time; results in order. */
export async function pool(items, size, fn) {
  const results = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await fn(items[i]);
      }
    }),
  );
  return results;
}

/** @param {'hubble'|'webb'} site */
export function readPage(site, id) {
  return cached(`esa:page:${site}:${id}`, 30 * DAY, async () => ({
    value: parsePage(await (await upstream(esaUrls(id, site).page)).text()),
  }));
}

/** A picture's place on the sky and its size in pixels. */
export function readRegistration(site, id) {
  return cached(`esa:reg:${site}:${id}`, 30 * DAY, async () => {
    const { registration, title, credit, released } = await readPage(site, id);
    if (!registration) throw new UpstreamError('This picture has no sky registration', 404);
    const img = Buffer.from(await (await upstream(esaUrls(id, site).screen, { timeoutMs: 30000 })).arrayBuffer());
    const size = jpegSize(img);
    if (!size) throw new UpstreamError('Could not read picture size', 502);
    return { value: { ...registration, ...size, title, credit, released } };
  });
}

/**
 * Pictures matching a search that can be placed on the sky. The result list
 * doesn't say which have a registration (artworks, spectra and planets don't),
 * so each page is checked.
 */
export function searchPictures(site, text) {
  return cached(`esa:search:${site}:${text.toLowerCase()}`, DAY, async () => {
    const found = parseSearch(await (await upstream(searchUrl(text, site))).text()).slice(0, 48);
    const usable = await pool(found, 12, (p) => readPage(site, p.id).then((page) => !!page.registration, () => false));
    return { value: found.filter((_, i) => usable[i]) };
  });
}
