// Searching the ESA/Hubble and ESA/Webb pictures that have a place on the sky.
// The list is our own (_pictures.js, made by scripts/index-pictures.mjs from
// ESA's picture feed), so a search is instant and asks nothing of ESA's sites.

const STOP = new Set('a about after all also an and are as at be been but by can for from had has have in into is it its more most of on or other our out over part picture image seen shows so such than that the their them these they this those through to was were when where which while who will with within'.split(' '));

/** Text -> search words: lower case, no accents, "Messier 51" and "M 51" both "m51", plurals as singulars. */
export function words(text) {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .replace(/\b(messier|m|ngc|ic|arp|abell|hd|sn|ugc|eso|hh)[\s-]+(?=\d)/g, (_, name) => (name === 'messier' ? 'm' : name))
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !STOP.has(w))
    .map((w) => (w.length > 3 ? w.replace(/ies$/, 'y').replace(/ae$/, 'a').replace(/(?<!s)s$/, '') : w));
}

/**
 * Pictures that match every word, best first: words in the title count most,
 * then the object's names, then the description.
 * @param {[id: string, title: string, names: string, text: string][]} pictures  most important first
 */
export function findPictures(pictures, query, limit = 48) {
  const wanted = words(query);
  if (!wanted.length) return [];
  const has = (list, w) => list.some((x) => x === w || (w.length > 2 && /\D$/.test(w) && x.startsWith(w)));
  const found = [];
  for (const [id, title, names, text] of pictures) {
    const fields = [words(title), words(names), text.split(' ')];
    let score = 0;
    for (const w of wanted) {
      const i = fields.findIndex((f) => has(f, w));
      if (i < 0) {
        score = 0;
        break;
      }
      score += [4, 3, 1][i];
    }
    if (score) found.push({ id, title, score });
  }
  return found
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ id, title }) => ({ id, title }));
}
