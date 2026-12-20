/** Thumbnail gallery + date controls. */
import { keyBorderWhite } from '../data/noData.js';
import { fmtDeg } from '../math/basic.js';

export function renderSkeleton(el, n = 12) {
  el.replaceChildren(
    ...Array.from({ length: n }, () => {
      const d = document.createElement('div');
      d.className = 'skeleton';
      return d;
    }),
  );
}

export function renderMessage(el, text, retry) {
  const d = document.createElement('div');
  d.className = 'gallery-msg';
  d.setAttribute('role', 'status');
  d.textContent = text;
  if (retry) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.textContent = 'Retry';
    b.addEventListener('click', retry);
    d.append(document.createElement('br'), b);
  }
  el.replaceChildren(d);
}

function keyWhiteToBlack(img) {
  try {
    img.src = keyBorderWhite(img, { alpha: false }).toDataURL('image/jpeg', 0.9);
  } catch {
    /* canvas unavailable: keep the original */
  }
}

/**
 * @param {HTMLElement} el
 * @param {import('../missions/types.js').Photo[]} photos
 * @param {{ selectedId?: string, onSelect: (p: import('../missions/types.js').Photo) => void }} opts
 */
export function renderGallery(el, photos, { selectedId, onSelect, onHover, rows }) {
  el.classList.toggle('rows', !!rows); // a short list with more to say per item
  if (!photos.length) {
    renderMessage(el, 'Nothing here.');
    return;
  }
  el.replaceChildren(
    ...photos.map((p) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'thumb';
      b.dataset.id = p.id;
      b.title = p.title;
      if (p.id === selectedId) b.setAttribute('aria-current', 'true');

      const fallback = () => {
        const f = document.createElement('div');
        f.className = 'thumb-fallback';
        f.textContent = 'no preview';
        return f;
      };
      let img;
      if (p.thumbUrl) {
        img = document.createElement('img');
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

      const cap = document.createElement('div');
      cap.className = 'cap';
      cap.textContent = p.title;
      if (p.subtitle) {
        const s = document.createElement('small');
        s.textContent = p.subtitle;
        cap.append(s);
      }
      b.append(img, cap);
      b.addEventListener('click', () => onSelect(p));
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

export function markSelected(el, id) {
  for (const b of el.querySelectorAll('.thumb')) {
    if (b.dataset.id === id) {
      b.setAttribute('aria-current', 'true');
      // only where the catalogue scrolls by itself, or this would scroll the page
      if (el.scrollHeight > el.clientHeight) b.scrollIntoView({ block: 'nearest' });
    } else b.removeAttribute('aria-current');
  }
}

/**
 * Search box for missions whose query is free text.
 * @param {HTMLElement} el
 * @param {{ placeholder?: string, emptyLabel?: string }} cfg
 * @param {string} value
 * @param {(q: string) => void} onSubmit
 */
export function renderSearchControls(el, cfg, value, onSubmit) {
  const form = document.createElement('form');
  form.className = 'field-row';
  form.setAttribute('role', 'search');
  const input = document.createElement('input');
  input.type = 'search';
  input.className = 'search-input';
  input.placeholder = cfg.placeholder || 'Search…';
  input.value = value || '';
  input.setAttribute('aria-label', cfg.placeholder || 'Search');
  input.maxLength = 60;
  const go = document.createElement('button');
  go.type = 'submit';
  go.className = 'btn';
  go.textContent = 'Search';
  form.append(input, go);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    onSubmit(input.value.trim());
  });
  const hint = document.createElement('p');
  hint.className = 'hint';
  // (with nothing searched yet, the empty list already says what to do)
  hint.textContent = value || cfg.requireQuery ? '' : cfg.emptyLabel || '';
  if (value && !cfg.requireQuery) {
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'linkish';
    clear.textContent = `← ${cfg.emptyLabel || 'Back'}`;
    clear.addEventListener('click', () => onSubmit(''));
    hint.append(clear);
  }
  el.replaceChildren(form, hint);
  if (!value && cfg.examples) {
    const row = document.createElement('div');
    row.className = 'notable-row examples';
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', 'Example targets');
    for (const ex of cfg.examples) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip';
      b.textContent = ex;
      b.addEventListener('click', () => onSubmit(ex));
      row.append(b);
    }
    el.append(row);
  }
}

/**
 * Time and place controls for observing from Earth.
 * @param {HTMLElement} el
 * @param {Record<string, {name:string, lat:number, lon:number}>} places
 * @param {{ t: string, lat: number, lon: number, place: string }} query
 * @param {(q: object) => void} onChange
 */
export function renderObserverControls(el, places, query, onChange) {
  const pad = (n) => String(n).padStart(2, '0');
  const toLocalInput = (iso) => {
    const d = new Date(iso);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const timeRow = document.createElement('div');
  timeRow.className = 'field-row';
  const time = document.createElement('input');
  time.type = 'datetime-local';
  time.className = 'search-input';
  time.value = toLocalInput(query.t);
  time.setAttribute('aria-label', 'Observing time (local)');
  const now = document.createElement('button');
  now.type = 'button';
  now.className = 'btn';
  now.textContent = 'Now';
  timeRow.append(time, now);

  const placeRow = document.createElement('div');
  placeRow.className = 'field-row';
  placeRow.style.marginTop = '6px';
  const select = document.createElement('select');
  select.className = 'search-input';
  select.setAttribute('aria-label', 'Observing location');
  const known = Object.values(places).some((p) => p.name === query.place);
  for (const p of Object.values(places)) {
    const o = document.createElement('option');
    o.value = p.name;
    o.textContent = p.name;
    o.selected = p.name === query.place;
    select.append(o);
  }
  if (!known) {
    const o = document.createElement('option');
    o.value = query.place;
    o.textContent = query.place;
    o.selected = true;
    select.prepend(o);
  }
  const locate = document.createElement('button');
  locate.type = 'button';
  locate.className = 'btn';
  locate.textContent = 'My location';
  placeRow.append(select, locate);

  const hint = document.createElement('p');
  hint.className = 'hint';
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

  el.replaceChildren(timeRow, placeRow, hint);
}

/**
 * A row of "notable" chips (e.g. Moon transits) above the gallery.
 * @param {HTMLElement} el
 * @param {{label:string, detail:string}[]} items
 * @param {(item: object) => void} onPick
 */
export function renderNotable(el, items, onPick) {
  el.replaceChildren();
  if (!items.length) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  const head = document.createElement('div');
  head.className = 'notable-head';
  head.textContent = 'Moon transits';
  const row = document.createElement('div');
  row.className = 'notable-row';
  for (const it of items) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.textContent = it.label;
    b.title = it.detail;
    b.addEventListener('click', () => onPick(it));
    row.append(b);
  }
  el.append(head, row);
}

/**
 * Date picker restricted to dates the mission actually has.
 * @param {HTMLElement} el
 * @param {string[]} dates  newest first
 * @param {string} value
 * @param {(date: string) => void} onChange
 */
export function renderDateControls(el, dates, value, onChange) {
  const sorted = [...dates].sort();
  const row = document.createElement('div');
  row.className = 'field-row';

  const prev = document.createElement('button');
  prev.type = 'button';
  prev.className = 'btn icon';
  prev.textContent = '‹';
  prev.setAttribute('aria-label', 'Previous day with photos');

  const input = document.createElement('input');
  input.type = 'date';
  input.min = sorted[0];
  input.max = sorted[sorted.length - 1];
  input.value = value;
  input.setAttribute('aria-label', 'Photo date');

  const next = document.createElement('button');
  next.type = 'button';
  next.className = 'btn icon';
  next.textContent = '›';
  next.setAttribute('aria-label', 'Next day with photos');

  const hint = document.createElement('p');
  hint.className = 'hint';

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
  el.replaceChildren(row, hint);
  refresh();
}
