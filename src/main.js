import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
// Wiring: mission picker -> gallery -> scene -> photo reveal.
import { MISSIONS, getMission } from './missions/index.js';
import { renderMissionPicker } from './ui/missionPicker.js';
import {
  renderGallery,
  renderSkeleton,
  renderMessage,
  renderDateControls,
  renderSearchControls,
  renderObserverControls,
  markSelected,
  renderNotable,
} from './ui/gallery.js';
import { createOverlay } from './ui/overlay.js';
import { identify, renderPick, preloadSkyInfo, constellationNear } from './ui/skyInfo.js';
import { radecToDir, angleDeg } from './math/basic.js';

const $ = (id) => document.getElementById(id);
const els = {
  stage: $('stage'),
  picker: $('mission-picker'),
  controls: $('gallery-controls'),
  gallery: $('gallery'),
  viewport: $('viewport'),
  hud: $('hud'),
  hudTitle: $('hud-title'),
  hudSub: $('hud-sub'),
  hudNotes: $('hud-notes'),
  toolbar: $('toolbar'),
  replay: $('btn-replay'),
  skip: $('btn-skip'),
  explore: $('btn-explore'),
  constellations: $('chk-constellations'),
  notable: $('notable'),
  photoToggle: $('toggle-photo'),
  photo: $('chk-photo'),
  timeline: $('timeline'),
  play: $('btn-play'),
  speed: $('btn-speed'),
  range: $('timeline-range'),
  rangeOut: $('timeline-out'),
  overlay: $('overlay'),
  orbitbar: $('orbitbar'),
  orbitRange: $('orbit-range'),
  orbitOut: $('orbit-out'),
  orbitVis: $('orbit-vis'),
  orbitSummary: $('orbit-summary'),
  pick: $('pick'),
  quiz: $('quiz'),
  debug: $('debug'),
  empty: $('empty'),
  intro: $('intro'),
  emptyHint: $('empty-hint'),
  nowNote: $('now-note'),
  start: $('btn-start'),
  surprise: $('btn-surprise'),
  loading: $('loading'),
  loadingText: $('loading-text'),
  error: $('error'),
};

const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const narrow = window.matchMedia('(max-width: 820px)'); // stage on top, catalogue scrolling below it

const state = {
  mission: getMission(params.get('mission') || 'dscovr'),
  query: null,
  photos: [],
  photoId: null,
  mode: 'idle', // idle | flying | pov | revealed | explore | quiz
  token: 0,
};

// A deploy replaces the hashed script files, so a page opened just before one
// can't load the rest of itself. Reload once to get the new version; the URL
// holds the selection. (Not again within a minute, in case it isn't a deploy.)
window.addEventListener('vite:preloadError', () => {
  try {
    if (Date.now() - Number(sessionStorage.getItem('reloadedAt') || 0) < 60000) return;
    sessionStorage.setItem('reloadedAt', String(Date.now()));
  } catch {
    return; // no storage to remember the attempt: don't risk a reload loop
  }
  location.reload();
});

let scene = null;
// three.js + the scene load in parallel with the gallery (separate chunk).
const scenePromise = import('./scene/createScene.js')
  .then(({ createScene }) => createScene(els.viewport))
  .then((s) => (scene = s));
const overlay = createOverlay(els.overlay, {
  onReplay: () => replay(),
  onExplore: () => explore(),
  onCompare: async (on) => {
    const current = scene && scene.current;
    if (!current) return;
    if (!current.obs.extras.comparison) {
      // comparing against the photo projected on the globe would show the photo twice
      scene.setSurfacePhoto(on ? false : els.photo.checked);
      return;
    }
    showError(null); // from an earlier try
    const ok = await scene.compareSky(on);
    if (ok || !on || scene.current !== current) return;
    overlay.stopComparing();
    showError(`${current.obs.extras.comparison.label}’s picture could not be loaded.`);
  },
  onSplit: (split) => scene && scene.setDivider(split),
  onLayout: () => layoutStage(),
  neighbour: (step) => {
    // the previous / next picture; a day of photos has its slider instead
    if (state.mission.query.type === 'date' || state.photos.length < 2) return null;
    const i = state.photos.findIndex((p) => p.id === state.photoId);
    const p = i < 0 ? null : state.photos[i + step];
    return p ? { title: p.title, open: () => selectPhoto(p.id) } : { title: null, open: null };
  },
});

// ---------- helpers ----------
/**
 * Tell the 3D view which strips of the stage are covered by panels, so the
 * picture is framed in what is left instead of underneath them.
 */
function layoutStage({ animate = true } = {}) {
  if (!scene) return;
  const W = els.stage.clientWidth;
  const H = els.stage.clientHeight;
  const next = { top: 0, right: 0, bottom: 0 };
  const card = state.mode === 'revealed' ? els.overlay.querySelector('.card') : null;
  const cardBelow = card && narrow.matches;
  // the day slider sits on top of a card along the bottom
  els.stage.style.setProperty('--card-height', cardBelow ? `${card.offsetHeight + 10}px` : '0px');
  if (cardBelow) next.bottom = H - card.offsetTop;
  else if (card && !card.classList.contains('collapsed')) next.right = W - card.offsetLeft;
  if (['pov', 'revealed', 'explore'].includes(state.mode)) {
    for (const bar of [els.timeline, els.orbitbar, els.toolbar]) {
      const atBottom = !bar.hidden && bar.offsetParent && bar.offsetTop > H / 2;
      if (atBottom) next.bottom = Math.max(next.bottom, H - bar.offsetTop + 8);
    }
  }
  // on a phone the readout runs the full width
  if (state.mode === 'explore' && narrow.matches) next.top = els.hud.offsetTop + els.hud.offsetHeight;
  scene.setInsets(next, {
    duration: animate && !reducedMotion ? 0.7 : 0,
    onChange: (i) => {
      // the flat photo and the day slider follow the same frame
      els.stage.style.setProperty('--inset-right', `${i.right.toFixed(1)}px`);
      els.stage.style.setProperty('--inset-bottom', `${i.bottom.toFixed(1)}px`);
    },
  });
}

/** On phones the stage is above the catalogue: scroll back up to what was picked. */
function showStage() {
  if (narrow.matches && window.scrollY > 0) window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
}

function setLoading(text) {
  els.loading.hidden = !text;
  if (text) els.loadingText.textContent = text;
}

let introduced = false; // the introduction is for arriving, not for every change of tab
/** Nothing selected: the live Earth, with the introduction or a short hint over it. */
function showEmptyStage() {
  if (state.photoId || state.mode !== 'idle') return;
  setLoading(null);
  els.intro.hidden = introduced;
  els.emptyHint.hidden = !introduced;
  els.emptyHint.textContent = state.mission.quiz
    ? 'Pick a picture, then find it on the sky.'
    : state.mission.query.requireQuery && !(state.query && state.query.q)
      ? 'Search for a target to see images of it.'
      : 'Select an image to replay how it was taken.';
  els.empty.hidden = false;
  if (!scene) return; // called again once it has loaded
  scene.showIdle({ still: reducedMotion }).then(
    () => (els.nowNote.hidden = false),
    (err) => console.warn('Idle view unavailable', err),
  );
}

function showError(message, retry) {
  els.error.replaceChildren();
  if (!message) {
    els.error.hidden = true;
    return;
  }
  const span = document.createElement('span');
  span.textContent = message;
  els.error.append(span);
  if (retry) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.textContent = 'Retry';
    b.addEventListener('click', () => {
      showError(null);
      retry();
    });
    els.error.append(b);
  }
  const x = document.createElement('button');
  x.type = 'button';
  x.className = 'btn icon';
  x.textContent = '×';
  x.setAttribute('aria-label', 'Dismiss');
  x.addEventListener('click', () => showError(null));
  els.error.append(x);
  els.error.hidden = false;
}

/** @param {string} [opening] a linked image that is about to be selected */
function syncUrl(opening) {
  const p = new URLSearchParams();
  p.set('mission', state.mission.id);
  if (state.query && state.query.date) p.set('date', state.query.date);
  if (state.query && state.query.q) p.set('q', state.query.q);
  if (state.query && state.query.t) {
    p.set('t', state.query.t);
    p.set('lat', String(state.query.lat));
    p.set('lon', String(state.query.lon));
    p.set('place', state.query.place);
  }
  if (state.photoId || opening) p.set('photo', state.photoId || opening);
  if (DEBUG) p.set('debug', '1');
  history.replaceState(null, '', `${location.pathname}?${p}`);
}

function updateHud(current) {
  const { obs } = current;
  els.hud.hidden = false;
  els.hudTitle.textContent = `${obs.extras.satelliteName} → ${obs.extras.target}`;
  els.hudSub.textContent = obs.timestamp.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  els.hudNotes.replaceChildren();
  const note = (text, warn = false) => {
    const n = document.createElement('div');
    n.className = warn ? 'note warn' : 'note';
    n.textContent = text;
    els.hudNotes.append(n);
  };
  if (state.mission.model) {
    note(`Spacecraft enlarged to ${Math.round(current.modelSizeKm).toLocaleString('en-US')} km. Everything else to scale.`);
  }
  if (current.sat.isPlaceholder) note('Model failed to load; showing a placeholder.', true);
  if (obs.approximate) note('Approximate: see details.', true); // full explanation is in the card
}

function setMode(mode) {
  state.mode = mode;
  els.stage.classList.toggle('revealed', mode === 'revealed');
  // nothing picked yet: on phones the stage shrinks so the gallery is on screen
  document.body.classList.toggle('idle', mode === 'idle' && !state.photoId);
  els.toolbar.hidden = mode === 'idle' || mode === 'quiz';
  els.skip.disabled = mode === 'revealed';
  els.explore.disabled = mode === 'explore';
  els.hud.style.opacity = mode === 'pov' || mode === 'revealed' ? '0' : '1';
  // the orbit scrubber belongs to Free look on a Hubble observation
  const cur = scene && scene.current;
  if (mode === 'explore' && cur && cur.obs.extras.orbitTrack && !cur.obs.extras.noPointing) showOrbitBar();
  else hideOrbitBar();
  if (mode !== 'quiz') els.quiz.hidden = true;
  if (mode === 'idle' || mode === 'flying' || mode === 'quiz') hidePick();
  layoutStage({ animate: mode === 'pov' || mode === 'revealed' });
}

// ---------- A. orbit scrubber ----------
function showOrbitBar() {
  const vis = scene.orbitVisibility();
  if (!vis) return hideOrbitBar();
  // a strip under the slider: green where Hubble can see the target, red where Earth blocks it
  const n = vis.length;
  const stops = [];
  let start = 0;
  for (let i = 1; i <= n; i++) {
    if (i === n || vis[i] !== vis[start]) {
      const c = vis[start] ? '#8fd19e' : '#ef6b5b';
      stops.push(`${c} ${((start / n) * 100).toFixed(2)}%`, `${c} ${((i / n) * 100).toFixed(2)}%`);
      start = i;
    }
  }
  els.orbitVis.style.background = `linear-gradient(to right, ${stops.join(', ')})`;
  const seen = vis.filter(Boolean).length;
  els.orbitSummary.textContent = `target in view ${seen} of ${n} min`;
  els.orbitRange.value = '0';
  updateOrbit(0);
  els.orbitbar.hidden = false;
}
function hideOrbitBar() {
  if (els.orbitbar.hidden) return;
  els.orbitbar.hidden = true;
  if (scene && Number(els.orbitRange.value) !== 0) scene.setOrbitOffset(0);
  els.orbitRange.value = '0';
}
function updateOrbit(minutes) {
  const r = scene.setOrbitOffset(minutes);
  if (!r) return;
  const when = minutes === 0 ? 'At the exposure' : `${minutes > 0 ? '+' : '−'}${Math.abs(minutes)} min`;
  els.orbitOut.textContent = `${when} · ${r.blocked ? 'Earth blocks the target' : 'target in view'}`;
  els.orbitOut.className = r.blocked ? 'blocked' : 'clear';
}
els.orbitRange.addEventListener('input', () => updateOrbit(Number(els.orbitRange.value)));

// ---------- B. tap the sky ----------
function hidePick() {
  els.pick.hidden = true;
  if (scene) scene.markSky('pick', null);
}
function pickContext(obs) {
  const ctx = { bodies: [] };
  if (obs.pointing.type === 'radec' && !obs.extras.noPointing && obs.extras.target) {
    ctx.target = { dirJ2000: radecToDir(obs.pointing.ra, obs.pointing.dec), name: obs.extras.target };
  }
  const from = obs.satellitePosition;
  const seen = (km) => km.map((v, i) => v - from[i]); // direction from the spacecraft / observer
  for (const m of obs.extras.skyMarkers || []) ctx.bodies.push({ dirJ2000: m.dirJ2000, name: m.label });
  for (const b of obs.extras.skyBodies || []) ctx.bodies.push({ dirJ2000: b.centerKm, name: b.name });
  if (obs.extras.sun) ctx.bodies.push({ dirJ2000: seen(obs.extras.sun), name: 'Sun' });
  if (obs.extras.moon) ctx.bodies.push({ dirJ2000: seen(obs.extras.moon), name: 'Moon' });
  return ctx;
}
async function onSkyTap(tap) {
  if (state.mode === 'quiz') return quizGuess(tap);
  if (!['explore', 'pov', 'revealed'].includes(state.mode) || !scene || !scene.current) return;
  if (tap.earth) return hidePick();
  const obs = scene.current.obs;
  const info = await identify(tap.dirJ2000, tap.degPerPx, pickContext(obs));
  if (!scene.current || scene.current.obs !== obs) return;
  scene.markSky('pick', info.dirJ2000);
  renderPick(els.pick, info, {
    onArchive: (q) => selectMission('hubble-archive', { q }),
    onClose: hidePick,
  });
}

// ---------- E. live position ----------
let liveTimer = null;
function stopLive() {
  clearInterval(liveTimer);
  liveTimer = null;
}
function startLive(obs, mission) {
  stopLive();
  if (!obs.extras.live || !mission.livePosition) return;
  liveTimer = setInterval(() => {
    if (!scene || !scene.current || scene.current.obs !== obs) return stopLive();
    if (state.mode === 'flying') return; // the camera is flying to where Hubble was
    const now = new Date();
    const p = mission.livePosition(now);
    if (!p) return;
    scene.setCraftPosition(p, now, { follow: true });
    els.hudSub.textContent = `${now.toISOString().replace('T', ' ').slice(0, 19)} UTC · live`;
  }, 1000);
}

// ---------- F. quiz ----------
const quiz = { item: null, done: false, hint: null, last: null, rounds: 0, total: 0, tried: new Set() };

async function startQuizRound(photoId) {
  const mission = state.mission;
  const item = mission.quizItem(photoId);
  if (!item) return;
  stopPlay();
  stopLive();
  overlay.hide();
  const token = ++state.token;
  state.photoId = photoId;
  document.body.classList.remove('idle');
  markSelected(els.gallery, photoId);
  showStage();
  syncUrl();
  showError(null);
  els.empty.hidden = true;
  els.hud.hidden = true;
  els.timeline.hidden = true;
  els.photoToggle.hidden = true;
  setLoading('Loading the sky');
  try {
    await scenePromise;
    if (token !== state.token) return;
    await scene.showSkyOnly();
  } catch (err) {
    setLoading(null);
    showError(`Could not start the quiz: ${err.message}`);
    return;
  }
  if (token !== state.token) return;
  setLoading(null);
  Object.assign(quiz, { item, done: false, hint: null, last: null });
  quiz.tried.add(photoId);
  setMode('quiz');
  renderQuiz();
}

function quizButton(label, cls, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.textContent = label;
  b.addEventListener('click', onClick);
  return b;
}

function renderQuiz() {
  const { item } = quiz;
  if (!item) return;
  const mk = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const q = mk('div', 'quiz-q');
  const img = mk('img');
  img.src = item.thumbUrl;
  img.alt = item.title;
  const t = mk('div');
  t.append(mk('div', 'eyebrow', quiz.done ? 'Answer' : `Round ${quiz.rounds + 1}`), mk('h2', null, `Where is the ${item.title}?`));
  q.append(img, t);
  const parts = [q];
  const actions = mk('div', 'actions');
  if (!quiz.done) {
    parts.push(mk('p', null, 'Drag to look around, scroll or pinch to zoom, then tap where you think it is on the sky.'));
    if (quiz.hint) parts.push(mk('p', null, `Hint: ${quiz.hint}`));
    else actions.append(quizButton('Hint', 'btn', showHint));
    actions.append(quizButton('Give up', 'btn quiet', () => finishRound(null)));
  } else {
    const l = quiz.last;
    parts.push(mk('div', 'quiz-score', l.err === null ? 'No guess · 0 points' : `${l.err.toFixed(1)}° off · ${l.points} points`));
    const legend = mk('div', 'legend');
    if (l.err !== null) legend.append(mk('span', 'g', 'your guess'));
    legend.append(mk('span', 't', 'the picture'));
    parts.push(legend);
    parts.push(mk('p', null, `Total: ${quiz.total} points in ${quiz.rounds} round${quiz.rounds === 1 ? '' : 's'}.`));
    actions.append(
      quizButton('Next picture', 'btn primary', nextQuizRound),
      quizButton('Watch the replay', 'btn', () => selectMission('hubble', { photo: item.id })),
    );
  }
  parts.push(actions);
  els.quiz.replaceChildren(...parts);
  els.quiz.hidden = false;
}

async function showHint() {
  const near = await constellationNear(radecToDir(quiz.item.ra, quiz.item.dec));
  quiz.hint = near ? `it is near the stars of ${near}.` : 'it is far from any bright constellation figure.';
  renderQuiz();
}

function quizGuess(tap) {
  if (quiz.done || !quiz.item) return;
  finishRound(tap.dirJ2000);
}

async function finishRound(guessDir) {
  const truth = radecToDir(quiz.item.ra, quiz.item.dec);
  const err = guessDir ? angleDeg(guessDir, truth) : null;
  const points = err === null ? 0 : Math.round(100 * Math.exp(-err / 20));
  quiz.done = true;
  quiz.rounds++;
  quiz.total += points;
  quiz.last = { err, points };
  scene.markSky('truth', truth);
  if (guessDir) {
    scene.markSky('guess', guessDir);
    scene.skyArc(guessDir, truth);
  }
  renderQuiz();
  // turn to show the answer (and the guess, when it is not too far away)
  const mid = guessDir && err < 120 ? truth.map((v, i) => v + guessDir[i]) : truth;
  await scene.aimAt(mid, guessDir ? Math.min(100, Math.max(25, err * 1.6 + 15)) : 30);
}

function nextQuizRound() {
  const ids = state.photos.map((p) => p.id);
  let pool = ids.filter((id) => !quiz.tried.has(id));
  if (!pool.length) {
    quiz.tried.clear();
    pool = ids.filter((id) => id !== state.photoId);
  }
  const id = pool[Math.floor(Math.random() * pool.length)];
  if (id) startQuizRound(id);
}

// ---------- mission + gallery ----------
async function selectMission(id, { date, photo, q, observer } = {}) {
  stopPlay();
  stopLive();
  state.mission = getMission(id);
  state.photoId = null;
  state.token++;
  // Reset the stage when switching missions.
  if (scene) scene.stopAnim();
  overlay.hide();
  showError(null); // its Retry belongs to the previous mission
  els.hud.hidden = true;
  els.debug.hidden = true;
  els.empty.hidden = true;
  setMode('idle');
  if (photo) setLoading('Loading'); // a linked image: go straight to it
  else showEmptyStage();
  renderMissionPicker(els.picker, MISSIONS, state.mission.id, (mid) => {
    if (mid === state.mission.id) return;
    introduced = true;
    selectMission(mid);
  });
  els.controls.replaceChildren();
  els.notable.hidden = true;
  els.timeline.hidden = true;
  renderSkeleton(els.gallery);
  try {
    const mission = state.mission;
    if (mission.notable) {
      mission.notable().then((items) => {
        if (state.mission !== mission) return;
        renderNotable(els.notable, items, (it) => selectMission(mission.id, { date: it.query.date, photo: it.photoId }));
      });
    }
    if (mission.query.type === 'date') {
      const dates = await mission.availableDates();
      if (state.mission !== mission) return;
      const d = date && dates.includes(date) ? date : dates[0];
      state.query = { date: d };
      renderDateControls(els.controls, dates, d, (nd) => {
        state.query = { date: nd };
        loadPhotos();
      });
    } else if (mission.query.type === 'search') {
      state.query = { q: q || '' };
      const render = () =>
        renderSearchControls(els.controls, mission.query, state.query.q, (nq) => {
          state.query = { q: nq };
          render();
          loadPhotos();
        });
      render();
    } else if (mission.query.type === 'observer') {
      const fromUrl = observer && Number.isFinite(observer.lat) && Number.isFinite(observer.lon) && observer.t;
      state.query = fromUrl ? observer : await mission.defaultQuery();
      const render = () =>
        renderObserverControls(els.controls, mission.places, state.query, (nq) => {
          state.query = nq;
          render();
          loadPhotos();
        });
      render();
    } else {
      state.query = await mission.defaultQuery();
    }
    await loadPhotos({ autoSelect: photo });
  } catch (err) {
    renderMessage(els.gallery, `Could not load ${state.mission.label} data: ${err.message}`, () => selectMission(id, { date, photo, q, observer }));
    showEmptyStage();
  }
}

async function loadPhotos({ autoSelect } = {}) {
  const mission = state.mission;
  const query = state.query;
  syncUrl(autoSelect);
  if (mission.query.requireQuery && !query.q) {
    state.photos = [];
    renderMessage(els.gallery, mission.query.emptyLabel || 'Search to list images.');
    showEmptyStage();
    return;
  }
  let ticker = null;
  if (mission.query.loadingText && query.q) {
    // slow sources (MAST): show elapsed time so a long wait doesn't look frozen
    renderMessage(els.gallery, mission.query.loadingText);
    const msg = els.gallery.querySelector('.gallery-msg');
    const t0 = Date.now();
    ticker = setInterval(() => {
      if (!msg.isConnected) return clearInterval(ticker);
      msg.textContent = `${mission.query.loadingText} (${Math.round((Date.now() - t0) / 1000)} s)`;
    }, 1000);
  } else {
    renderSkeleton(els.gallery);
  }
  try {
    const photos = await mission.listPhotos(query).finally(() => clearInterval(ticker));
    if (state.mission !== mission || state.query !== query) return;
    state.photos = photos;
    renderGallery(els.gallery, photos, {
      selectedId: state.photoId,
      rows: mission.rows,
      onSelect: (p) => {
        stopPlay();
        selectPhoto(p.id);
      },
      onHover: (p) => mission.prefetch && mission.prefetch(p.id),
    });
    setupTimeline();
    if (autoSelect && photos.some((p) => p.id === autoSelect)) selectPhoto(autoSelect);
    else {
      syncUrl(); // a linked image that isn't in the list
      showEmptyStage();
    }
  } catch (err) {
    if (state.mission !== mission || state.query !== query) return;
    renderMessage(els.gallery, `Could not load the list: ${err.message}`, () => loadPhotos({ autoSelect }));
    showEmptyStage();
  }
}

function setupTimeline() {
  const usable = state.mission.query.type === 'date' && state.photos.length > 1;
  els.timeline.hidden = !usable || !state.photoId;
  if (!usable) return;
  els.range.max = String(state.photos.length - 1);
  const i = Math.max(0, state.photos.findIndex((p) => p.id === state.photoId));
  els.range.value = String(i);
  els.rangeOut.textContent = state.photos[i] ? state.photos[i].title : '';
}

// ---------- replay flow ----------
async function selectPhoto(photoId, { fly = true } = {}) {
  introduced = true;
  if (state.mission.quiz) return startQuizRound(photoId);
  if (fly) stopLive();
  hidePick();
  const token = ++state.token;
  const mission = state.mission;
  if (mission.prefetch) mission.prefetch(photoId); // head start on sky layers
  state.photoId = photoId;
  document.body.classList.remove('idle'); // full-height stage on phones
  markSelected(els.gallery, photoId);
  if (fly) showStage();
  syncUrl();
  showError(null);
  els.empty.hidden = true;
  setLoading(fly ? 'Loading' : null);
  try {
    const onProgress = (text) => token === state.token && fly && setLoading(text);
    const [obs] = await Promise.all([mission.getObservation(photoId, { onProgress }), scenePromise]);
    if (token !== state.token) return;
    if (fly) setLoading('Building scene');
    const current = await scene.show(obs, mission);
    if (token !== state.token) return;
    setLoading(null);
    updateHud(current);
    setupTimeline();
    startLive(obs, mission);
    current.layersLoaded.then((layers) => {
      // a replay that ends on the sky has nothing to show without its picture
      if (scene.current !== current || state.mission !== mission || state.photoId !== photoId) return;
      if (layers.some((l) => l.kind === 'image' && !l.ok)) {
        showError('The picture could not be loaded, so only the sky around it is shown.', () => selectPhoto(photoId));
      }
    });
    els.photoToggle.hidden = !obs.extras.surfacePhoto;
    prefetchNeighbours(photoId);
    if (DEBUG) {
      els.debug.hidden = false;
      import('./ui/debug.js').then(({ renderDiagnostics }) => renderDiagnostics(els.debug, current, scene));
    }

    if (!fly) {
      // Timeline scrub: keep the current mode, swap content in place.
      if (state.mode === 'revealed') {
        overlay.prepare(obs);
        await overlay.reveal(obs, { instant: true });
        layoutStage({ animate: false });
      } else if (state.mode === 'pov') {
        scene.goTo('pov');
      }
      return;
    }

    overlay.hide();
    overlay.prepare(obs); // load the photo while the camera flies
    scene.goTo('overview');
    setMode('flying');
    await wait(reducedMotion ? 200 : 900);
    if (token !== state.token) return;
    await scene.flyIn({ reducedMotion });
    if (token !== state.token) return;
    setMode('pov');
    await wait(reducedMotion ? 100 : 500);
    if (token !== state.token) return;
    await reveal(token);
  } catch (err) {
    if (token !== state.token) return;
    setLoading(null);
    console.error(err);
    showError(`Could not build this replay: ${err.message}`, () => selectPhoto(photoId));
  }
}

async function reveal(token = state.token) {
  const current = scene && scene.current;
  if (!current) return;
  await overlay.reveal(current.obs);
  if (token !== state.token) return;
  setMode('revealed');
}

/** Warm the globe-photo cache for the slider's neighbours (date missions). */
function prefetchNeighbours(photoId) {
  if (!scene || state.mission.query.type !== 'date') return;
  const i = state.photos.findIndex((p) => p.id === photoId);
  for (const j of [i + 1, i - 1]) {
    const p = state.photos[j];
    if (p) scene.prefetchSurfacePhoto(p.imageUrl);
  }
}

function wait(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// ---------- play the day (date missions) ----------
// Steps through the day's photos on the globe. Each step waits for the next
// photo to be decoded, so slow networks pause instead of stuttering.
const SPEEDS = [
  { label: '1×', ms: 1100 },
  { label: '2×', ms: 550 },
  { label: '4×', ms: 250 },
];
let speedIdx = 0;
let playing = null; // { stop: boolean }

function setPlayButton(on) {
  els.play.classList.toggle('playing', on);
  els.play.setAttribute('aria-label', on ? 'Pause' : 'Play the day');
  els.play.setAttribute('aria-pressed', String(on));
}

function stopPlay() {
  if (playing) playing.stop = true;
  playing = null;
  setPlayButton(false);
}

async function startPlay() {
  if (!scene || !scene.current || state.photos.length < 2) return;
  stopPlay();
  const run = { stop: false };
  playing = run;
  setPlayButton(true);
  // the time-lapse plays on the 3D globe, not on the flat photo
  if (state.mode === 'revealed' || state.mode === 'flying' || state.mode === 'idle') {
    state.token++;
    overlay.hide();
    scene.goTo('pov');
    setMode('pov');
  }
  let i = state.photos.findIndex((p) => p.id === state.photoId);
  if (i < 0 || i >= state.photos.length - 1) i = -1; // at the end: start over
  while (!run.stop && i < state.photos.length - 1) {
    const next = state.photos[i + 1];
    await Promise.all([scene.prefetchSurfacePhoto(next.imageUrl), wait(SPEEDS[speedIdx].ms)]);
    if (run.stop) return;
    i++;
    els.range.value = String(i);
    els.rangeOut.textContent = next.title;
    await selectPhoto(next.id, { fly: false });
  }
  if (playing === run) stopPlay();
}

els.play.addEventListener('click', () => (playing ? stopPlay() : startPlay()));
els.speed.addEventListener('click', () => {
  speedIdx = (speedIdx + 1) % SPEEDS.length;
  els.speed.textContent = SPEEDS[speedIdx].label;
});

async function replay() {
  if (!scene || !scene.current) return;
  stopPlay();
  hideOrbitBar(); // puts Hubble back at the exposure before the camera flies to it
  // live: Hubble has moved on since the scene was built; rebuild it at the current time
  if (scene.current.obs.extras.live) return selectPhoto(state.photoId);
  const token = ++state.token;
  overlay.hide();
  overlay.prepare(scene.current.obs);
  scene.goTo('overview');
  setMode('flying');
  await wait(400);
  if (token !== state.token) return;
  await scene.flyIn({ reducedMotion });
  if (token !== state.token) return;
  setMode('pov');
  await wait(400);
  if (token !== state.token) return;
  await reveal(token);
}

async function skip() {
  if (!scene || !scene.current) return;
  stopPlay();
  hideOrbitBar();
  // live: rebuild at the current time so the view lands on where Hubble is now
  if (scene.current.obs.extras.live) await selectPhoto(state.photoId, { fly: false });
  const token = ++state.token;
  scene.goTo('pov');
  setMode('pov');
  await reveal(token);
}

function explore() {
  if (!scene || !scene.current) return;
  stopPlay();
  state.token++;
  overlay.hide();
  // wide context view (not the establishing shot); with an orbit, the whole orbit ring
  scene.goTo(scene.current.poses.orbitView ? 'orbitView' : 'explore');
  setMode('explore');
  preloadSkyInfo();
}

// ---------- events ----------
els.start.addEventListener('click', () => selectMission('hubble', { photo: 'pillars' }));
els.surprise.addEventListener('click', async () => {
  const pictures = await getMission('hubble').listPhotos({});
  selectMission('hubble', { photo: pictures[Math.floor(Math.random() * pictures.length)].id });
});
els.replay.addEventListener('click', replay);
els.skip.addEventListener('click', skip);
els.explore.addEventListener('click', explore);
els.constellations.addEventListener('change', () => scene && scene.setConstellations(els.constellations.checked));
els.photo.addEventListener('change', () => scene && scene.setSurfacePhoto(els.photo.checked));
if (params.has('diff')) els.overlay.classList.add('diff'); // debug: photo minus render

let scrubTimer = null;
els.range.addEventListener('input', () => {
  stopPlay(); // dragging the slider takes over from playback
  const p = state.photos[Number(els.range.value)];
  if (!p) return;
  els.rangeOut.textContent = p.title;
  clearTimeout(scrubTimer);
  scrubTimer = setTimeout(() => {
    if (state.mode === 'flying') {
      selectPhoto(p.id);
    } else {
      selectPhoto(p.id, { fly: false });
    }
  }, 120);
});

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return;
  if (e.key === 'Escape' && state.mode === 'revealed') explore();
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !els.timeline.hidden && e.target !== els.range) {
    const i = Number(els.range.value) + (e.key === 'ArrowRight' ? 1 : -1);
    if (i >= 0 && i < state.photos.length) {
      els.range.value = String(i);
      els.range.dispatchEvent(new Event('input'));
    }
  }
});

scenePromise
  .then((s) => {
    s.onTap(onSkyTap);
    new ResizeObserver(() => layoutStage({ animate: false })).observe(els.stage);
    if (!els.empty.hidden) showEmptyStage();
  })
  .catch(() => {});

scenePromise.catch((err) => {
  console.error(err);
  showError(`3D view could not start: ${err.message}. Your browser may not support WebGL.`);
});

setMode('idle');
selectMission(state.mission.id, {
  date: params.get('date'),
  photo: params.get('photo'),
  q: params.get('q') || '',
  observer: params.get('t')
    ? { t: params.get('t'), lat: Number(params.get('lat')), lon: Number(params.get('lon')), place: params.get('place') || 'Custom' }
    : null,
});
