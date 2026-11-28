// Quiz: "Where did Hubble look?" Each curated picture is a round: find it on
// the sky, tap your guess, see how far off you were. The round itself is run
// by main.js in the scene's sky-only view; this module supplies the pictures.
import { TARGETS, esaUrls } from '../hubble/targets.js';

/** @type {import('../types.js').Mission & { quiz: true, quizItem: (id: string) => object|null }} */
export default {
  id: 'quiz',
  label: 'Quiz',
  subtitle: 'Where did Hubble look? Pick a picture, then find it on the sky.',
  query: { type: 'none' },
  model: null,
  quiz: true,

  async defaultQuery() {
    return {};
  },

  async listPhotos() {
    return TARGETS.map((t) => ({
      id: t.id,
      title: t.title,
      subtitle: 'Find it',
      timestamp: null,
      thumbUrl: esaUrls(t.esaId).thumb,
      imageUrl: esaUrls(t.esaId).screen,
    }));
  },

  quizItem(id) {
    const t = TARGETS.find((x) => x.id === id);
    return t ? { id: t.id, title: t.title, ra: t.ra, dec: t.dec, thumbUrl: esaUrls(t.esaId).thumb } : null;
  },

  async getObservation() {
    throw new Error('Quiz rounds are played in the sky view');
  },
};
