// Searching ESA/Hubble or ESA/Webb for pictures, shared by those two tabs.
// A found picture's id is "esa:" + its id on the site.
import { getJson } from './http.js';
import { esaUrls } from '../../api/_esa.js';

/** A picture as a gallery item. */
export const galleryItem = (site, { id, esaId, title, subtitle }) => ({
  id,
  title,
  subtitle,
  timestamp: null,
  thumbUrl: esaUrls(esaId, site).thumb,
  imageUrl: esaUrls(esaId, site).screen,
});

/** @param {'hubble'|'webb'} site */
export function esaPictures(site) {
  const titles = new Map(); // photoId -> title in the result list
  const esaIdOf = (photoId) => /^esa:([a-z0-9]+)$/.exec(photoId || '')?.[1] ?? null;
  const readRegistration = (esaId) => getJson(`/api/esa?op=registration&site=${site}&id=${esaId}`);
  return {
    esaIdOf,
    async search(q) {
      const found = await getJson(`/api/esa?op=search&site=${site}&q=${encodeURIComponent(q)}`);
      return found.map(({ id: esaId, title }) => {
        const id = `esa:${esaId}`;
        titles.set(id, title);
        return galleryItem(site, { id, esaId, title, subtitle: esaId });
      });
    },
    /** Warm the server's cache before the click. */
    prefetch(photoId) {
      const esaId = esaIdOf(photoId);
      if (esaId) readRegistration(esaId).catch(() => {});
    },
    /** The picture with its place on the sky. */
    async open(photoId) {
      const esaId = esaIdOf(photoId);
      if (!esaId) throw new Error(`Unknown picture ${photoId}`);
      const reg = await readRegistration(esaId);
      return { ...reg, esaId, title: titles.get(photoId) || reg.title || esaId };
    },
  };
}
