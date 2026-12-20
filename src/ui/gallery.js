/** Thumbnail gallery + date controls. */
import { keyBorderWhite } from '../data/noData.js';
import { fmtDeg } from '../math/basic.js';
import { el, button } from './dom.js';

export function renderSkeleton(root, n = 12) {
  root.replaceChildren(
    ...Array.from({ length: n }, () => el('div', 'skeleton')),
  );
}

export function renderMessage(root, text, retry) {
  const d = el('div', 'gallery-msg', text);
  d.setAttribute('role', 'status');
  if (retry) d.append(el('br'), button('Retry', 'btn', () => retry()));
  root.replaceChildren(d);
}

function keyWhiteToBlack(img) {
  try {
    img.src = keyBorderWhite(img, { alpha: false }).toDataURL('image/jpeg', 0.9);
  } catch {
    /* canvas unavailable: keep the original */
  }
}

/**
 * @param {HTMLElement} root
 * @param {import('../missions/types.js').Photo[]} photos
 * @param {{ selectedId?: string, onSelect: (p: import('../missions/types.js').Photo) => void }} opts
 */
export function renderGallery(root, photos, { selectedId, onSelect, onHover, rows }) {
  root.classList.toggle('rows', !!rows); // a short list with more to say per item
  if (!photos.length) {
    renderMessage(root, 'Nothing here.');
    return;
  }
  root.replaceChildren(
    ...photos.map((p) => {
      const b = button(undefined, 'thumb', () => onSelect(p));
      b.dataset.id = p.id;
      b.title = p.title;
      if (p.id === selectedId) b.setAttribute('aria-current', 'true');

      const fallback = () => el('div', 'thumb-fallback', 'no preview');
      let img;
      if (p.thumbUrl) {
        img = el('img');
        img.loading = 'lazy';
        img.decoding = 'async';
        img.alt = '';
        if (p.thumbKeyWhite) {
          // archive previews paint "no data" white; repaint it black to match the sky
          img.crossOrigin = 'anonymous';
          img.addEventListener('load', () => keyWhiteToBlack(img), { once: true });
        }
        img.src = p.thumbUrl;
        img.addEventListener('error', () => img.replaceWith(fallback()));
      } else {
        img = fallback();
      }

      const cap = el('div', 'cap', p.title);
      if (p.subtitle) cap.append(el('small', null, p.subtitle));
      b.append(img, cap);
      if (onHover) {
        // warm caches before the click (once per tile)
        const warm = () => onHover(p);
        b.addEventListener('pointerenter', warm, { once: true });
        b.addEventListener('focus', warm, { once: true });
      }
      return b;
    }),
  );
}

export function markSelected(root, id) {
  for (const b of root.querySelectorAll('.thumb')) {
    if (b.dataset.id === id) {
      b.setAttribute('aria-current', 'true');
      // only where the catalogue scrolls by itself, or this would scroll the page
      if (root.scrollHeight > root.clientHeight) b.scrollIntoView({ block: 'nearest' });
    } else b.removeAttribute('aria-current');
  }
}

/**
 * Search box for missions whose query is free text.
 * @param {HTMLElement} root
 * @param {{ placeholder?: string, emptyLabel?: string }} cfg
 * @param {string} value
 * @param {(q: string) => void} onSubmit
 */
export function renderSearchControls(root, cfg, value, onSubmit) {
  const form = el('form', 'field-row');
  form.setAttribute('role', 'search');
  const input = el('input', 'search-input');
  input.type = 'search';
  input.placeholder = cfg.placeholder || 'Search…';
  input.value = value || '';
  input.setAttribute('aria-label', cfg.placeholder || 'Search');
  input.maxLength = 60;
  const go = button('Search', 'btn');
  go.type = 'submit';
  form.append(input, go);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    onSubmit(input.value.trim());
  });
  const hint = el('p', 'hint');
  // (with nothing searched yet, the empty list already says what to do)
  hint.textContent = value || cfg.requireQuery ? '' : cfg.emptyLabel || '';
  if (value && !cfg.requireQuery) {
    hint.append(button(`← ${cfg.emptyLabel || 'Back'}`, 'linkish', () => onSubmit('')));
  }
  root.replaceChildren(form, hint);
  if (!value && cfg.examples) {
    const row = el('div', 'notable-row examples');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', 'Example targets');
    row.append(...cfg.examples.map((ex) => button(ex, 'chip', () => onSubmit(ex))));
    root.append(row);
  }
}

/**
 * Time and place controls for observing from Earth.
 * @param {HTMLElement} root
 * @param {Record<string, {name:string, lat:number, lon:number}>} places
 * @param {{ t: string, lat: number, lon: number, place: string }} query
 * @param {(q: object) => void} onChange
 */
export function renderObserverControls(root, places, query, onChange) {
  const pad = (n) => String(n).padStart(2, '0');
  const toLocalInput = (iso) => {
    const d = new Date(iso);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const timeRow = el('div', 'field-row');
  const time = el('input', 'search-input');
  time.type = 'datetime-local';
  time.value = toLocalInput(query.t);
  time.setAttribute('aria-label', 'Observing time (local)');
  const now = button('Now', 'btn');
  timeRow.append(time, now);

  const placeRow = el('div', 'field-row');
  placeRow.style.marginTop = '6px';
  const select = el('select', 'search-input');
  select.setAttribute('aria-label', 'Observing location');
  const names = new Set(Object.values(places).map((p) => p.name));
  if (!names.has(query.place)) select.append(el('option', null, query.place));
  select.append(...[...names].map((name) => el('option', null, name)));
  select.value = query.place;
  const locate = button('My location', 'btn');
  placeRow.append(select, locate);

  const hint = el('p', 'hint');
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'local time';
  hint.textContent = `${fmtDeg(query.lat)}°, ${fmtDeg(query.lon)}° · ${tz}`;

  const emit = (patch) => onChange({ ...query, ...patch });
  time.addEventListener('change', () => {
    const d = new Date(time.value);
    if (!Number.isNaN(d.getTime())) emit({ t: d.toISOString() });
  });
  now.addEventListener('click', () => {
    const d = new Date();
    d.setSeconds(0, 0);
    emit({ t: d.toISOString() });
  });
  select.addEventListener('change', () => {
    const p = Object.values(places).find((x) => x.name === select.value);
    if (p) emit({ lat: p.lat, lon: p.lon, place: p.name });
  });
  locate.addEventListener('click', () => {
    if (!navigator.geolocation) return;
    locate.disabled = true;
    locate.textContent = 'Locating';
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        emit({
          lat: +pos.coords.latitude.toFixed(4),
          lon: +pos.coords.longitude.toFixed(4),
          place: 'My location',
        }),
      () => {
        locate.disabled = false;
        locate.textContent = 'Unavailable';
      },
      { timeout: 10000, maximumAge: 600000 },
    );
  });

  root.replaceChildren(timeRow, placeRow, hint);
}

/**
 * A row of "notable" chips (e.g. Moon transits) above the gallery.
 * @param {HTMLElement} root
 * @param {{label:string, detail:string}[]} items
 * @param {(item: object) => void} onPick
 */
export function renderNotable(root, items, onPick) {
  root.replaceChildren();
  if (!items.length) {
    root.hidden = true;
    return;
  }
  root.hidden = false;
  const head = el('div', 'notable-head', 'Moon transits');
  const row = el('div', 'notable-row');
  for (const it of items) {
    const b = button(it.label, 'chip', () => onPick(it));
    b.title = it.detail;
    row.append(b);
  }
  root.append(head, row);
}

/**
 * Date picker restricted to dates the mission actually has.
 * @param {HTMLElement} root
 * @param {string[]} dates  newest first
 * @param {string} value
 * @param {(date: string) => void} onChange
 */
export function renderDateControls(root, dates, value, onChange) {
  const sorted = [...dates].sort();
  const row = el('div', 'field-row');

  const prev = button('‹', 'btn icon');
  prev.setAttribute('aria-label', 'Previous day with photos');

  const input = el('input');
  input.type = 'date';
  input.min = sorted[0];
  input.max = sorted[sorted.length - 1];
  input.value = value;
  input.setAttribute('aria-label', 'Photo date');

  const next = button('›', 'btn icon');
  next.setAttribute('aria-label', 'Next day with photos');

  const hint = el('p', 'hint');

  const set = new Set(sorted);
  const idx = () => sorted.indexOf(input.value);
  const refresh = () => {
    const i = idx();
    prev.disabled = i <= 0;
    next.disabled = i < 0 || i >= sorted.length - 1;
    hint.textContent = `${sorted.length.toLocaleString('en-US')} days · ${sorted[0]} – ${sorted[sorted.length - 1]}`;
  };
  const go = (d) => {
    input.value = d;
    refresh();
    onChange(d);
  };
  /** snap an arbitrary date to the nearest available one */
  const snap = (d) => {
    if (set.has(d)) return d;
    let best = sorted[0];
    let bestDiff = Infinity;
    const t = Date.parse(d);
    for (const s of sorted) {
      const diff = Math.abs(Date.parse(s) - t);
      if (diff < bestDiff) {
        best = s;
        bestDiff = diff;
      }
    }
    return best;
  };

  prev.addEventListener('click', () => {
    const i = idx();
    if (i > 0) go(sorted[i - 1]);
  });
  next.addEventListener('click', () => {
    const i = idx();
    if (i >= 0 && i < sorted.length - 1) go(sorted[i + 1]);
  });
  input.addEventListener('change', () => {
    if (!input.value) return;
    go(snap(input.value));
  });

  row.append(prev, input, next);
  root.replaceChildren(row, hint);
  refresh();
}
