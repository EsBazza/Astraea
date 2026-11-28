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

const $ = (id) => document.getElementById(id);
const els = {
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
  debug: $('debug'),
  empty: $('empty'),
  loading: $('loading'),
  loadingText: $('loading-text'),
  error: $('error'),
};

const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const state = {
  mission: getMission(params.get('mission') || 'dscovr'),
  query: null,
  photos: [],
  photoId: null,
  mode: 'idle', // idle | flying | pov | revealed | explore
  token: 0,
};

let scene = null;
// three.js + the scene load in parallel with the gallery (separate chunk).
const scenePromise = import('./scene/createScene.js')
  .then(({ createScene }) => createScene(els.viewport))
  .then((s) => (scene = s));
const overlay = createOverlay(els.overlay, {
  onReplay: () => replay(),
  onExplore: () => explore(),
  // comparing against the photo projected on the globe would show the photo twice
  onCompare: (on) => scene && scene.setSurfacePhoto(on ? false : els.photo.checked),
});

// ---------- helpers ----------
function setLoading(text) {
  els.loading.hidden = !text;
  if (text) els.loadingText.textContent = text;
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

function syncUrl() {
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
  if (state.photoId) p.set('photo', state.photoId);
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
  document.getElementById('stage').classList.toggle('revealed', mode === 'revealed');
  // nothing picked yet: on phones the stage shrinks so the gallery is on screen
  document.body.classList.toggle('idle', mode === 'idle' && !state.photoId);
  els.toolbar.hidden = mode === 'idle';
  els.skip.disabled = mode === 'revealed';
  els.explore.disabled = mode === 'explore';
  els.hud.style.opacity = mode === 'pov' || mode === 'revealed' ? '0' : '1';
}

// ---------- mission + gallery ----------
async function selectMission(id, { date, photo, q, observer } = {}) {
  stopPlay();
  state.mission = getMission(id);
  state.photoId = null;
  state.token++;
  // Reset the stage when switching missions.
  if (scene) scene.stopAnim();
  overlay.hide();
  els.hud.hidden = true;
  els.debug.hidden = true;
  els.empty.hidden = false;
  setLoading(null);
  setMode('idle');
  renderMissionPicker(els.picker, MISSIONS, state.mission.id, (mid) => mid !== state.mission.id && selectMission(mid));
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
  }
}

async function loadPhotos({ autoSelect } = {}) {
  const mission = state.mission;
  const query = state.query;
  syncUrl();
  if (mission.query.requireQuery && !query.q) {
    state.photos = [];
    renderMessage(els.gallery, mission.query.emptyLabel || 'Search to list images.');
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
      onSelect: (p) => {
        stopPlay();
        selectPhoto(p.id);
      },
      onHover: (p) => mission.prefetch && mission.prefetch(p.id),
    });
    setupTimeline();
    if (autoSelect && photos.some((p) => p.id === autoSelect)) selectPhoto(autoSelect);
  } catch (err) {
    renderMessage(els.gallery, `Could not load the list: ${err.message}`, () => loadPhotos({ autoSelect }));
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
  const token = ++state.token;
  const mission = state.mission;
  if (mission.prefetch) mission.prefetch(photoId); // head start on sky layers
  state.photoId = photoId;
  document.body.classList.remove('idle'); // full-height stage on phones
  markSelected(els.gallery, photoId);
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
  els.play.textContent = on ? '❚❚' : '▶';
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
  const token = ++state.token;
  scene.goTo('pov');
  setMode('pov');
  await reveal(token);
}

function explore() {
  if (!scene || !scene.current) return;
  state.token++;
  overlay.hide();
  scene.goTo('explore'); // wide context view, not the establishing shot
  setMode('explore');
}

// ---------- events ----------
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
