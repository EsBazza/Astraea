/** The quiz panel: where on the sky is this picture? Rounds, hints and score. */
import { radecToDir, angleDeg } from '../math/basic.js';
import { constellationNear } from './skyInfo.js';
import { el, button } from './dom.js';

/**
 * @param {HTMLElement} root
 * @param {{ getScene: () => object, pictureIds: () => string[], onNext: (id: string) => void, onWatch: (id: string) => void }} app
 */
export function createQuiz(root, { getScene, pictureIds, onNext, onWatch }) {
  const quiz = { item: null, done: false, hint: null, last: null, rounds: 0, total: 0, tried: new Set() };

  function render() {
    const { item } = quiz;
    if (!item) return;
    const q = el('div', 'quiz-q');
    const img = el('img');
    img.src = item.thumbUrl;
    img.alt = item.title;
    const t = el('div');
    t.append(el('div', 'eyebrow', quiz.done ? 'Answer' : `Round ${quiz.rounds + 1}`), el('h2', null, `Where is the ${item.title}?`));
    q.append(img, t);
    const parts = [q];
    const actions = el('div', 'actions');
    if (!quiz.done) {
      parts.push(el('p', null, 'Drag to look around, scroll or pinch to zoom, then tap where you think it is on the sky.'));
      if (quiz.hint) parts.push(el('p', null, `Hint: ${quiz.hint}`));
      else actions.append(button('Hint', 'btn', showHint));
      actions.append(button('Give up', 'btn quiet', () => finishRound(null)));
    } else {
      const l = quiz.last;
      parts.push(el('div', 'quiz-score', l.err === null ? 'No guess · 0 points' : `${l.err.toFixed(1)}° off · ${l.points} points`));
      const legend = el('div', 'legend');
      if (l.err !== null) legend.append(el('span', 'g', 'your guess'));
      legend.append(el('span', 't', 'the picture'));
      parts.push(legend);
      parts.push(el('p', null, `Total: ${quiz.total} points in ${quiz.rounds} round${quiz.rounds === 1 ? '' : 's'}.`));
      actions.append(
        button('Next picture', 'btn primary', nextRound),
        button('Watch the replay', 'btn', () => onWatch(item.id)),
      );
    }
    parts.push(actions);
    root.replaceChildren(...parts);
    root.hidden = false;
  }

  async function showHint() {
    const near = await constellationNear(radecToDir(quiz.item.ra, quiz.item.dec));
    quiz.hint = near ? `it is near the stars of ${near}.` : 'it is far from any bright constellation figure.';
    render();
  }

  async function finishRound(guessDir) {
    const truth = radecToDir(quiz.item.ra, quiz.item.dec);
    const err = guessDir ? angleDeg(guessDir, truth) : null;
    const points = err === null ? 0 : Math.round(100 * Math.exp(-err / 20));
    quiz.done = true;
    quiz.rounds++;
    quiz.total += points;
    quiz.last = { err, points };
    getScene().markSky('truth', truth);
    if (guessDir) {
      getScene().markSky('guess', guessDir);
      getScene().skyArc(guessDir, truth);
    }
    render();
    // turn to show the answer (and the guess, when it is not too far away)
    const mid = guessDir && err < 120 ? truth.map((v, i) => v + guessDir[i]) : truth;
    await getScene().aimAt(mid, guessDir ? Math.min(100, Math.max(25, err * 1.6 + 15)) : 30);
  }

  function nextRound() {
    const ids = pictureIds();
    let pool = ids.filter((id) => !quiz.tried.has(id));
    if (!pool.length) {
      quiz.tried.clear();
      pool = ids.filter((id) => id !== quiz.item.id);
    }
    const id = pool[Math.floor(Math.random() * pool.length)];
    if (id) onNext(id);
  }

  return {
    /** Ask about a picture (the scene already shows the sky). */
    start(item) {
      Object.assign(quiz, { item, done: false, hint: null, last: null });
      quiz.tried.add(item.id);
      render();
    },
    /** @param {number[]} dir  the tapped direction, unit J2000 */
    guess(dir) {
      if (!quiz.done && quiz.item) finishRound(dir);
    },
  };
}
