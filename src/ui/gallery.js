/** Thumbnail gallery + date controls. */
import { looksBlank } from '../data/imageCheck.js';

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
  d.textContent = text;
  if (retry) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.textContent = 'Try again';
    b.addEventListener('click', retry);
    d.append(document.createElement('br'), b);
  }
  el.replaceChildren(d);
}

/**
 * @param {HTMLElement} el
 * @param {import('../missions/types.js').Photo[]} photos
 * @param {{ selectedId?: string, onSelect: (p: import('../missions/types.js').Photo) => void }} opts
 */
export function renderGallery(el, photos, { selectedId, onSelect, onHover }) {
  if (!photos.length) {
    renderMessage(el, 'No photos for this selection.');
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
        f.textContent = 'No preview';
        return f;
      };
      let img;
      if (p.thumbUrl) {
        img = document.createElement('img');
        img.loading = 'lazy';
        img.decoding = 'async';
        img.alt = '';
        if (p.thumbMayBeBlank) {
          // sources that answer with a blank placeholder instead of an error
          img.crossOrigin = 'anonymous';
          img.addEventListener('load', () => looksBlank(img) && img.replaceWith(fallback()));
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
    if (b.dataset.id === id) b.setAttribute('aria-current', 'true');
    else b.removeAttribute('aria-current');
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
  form.className = 'date-row';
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
  hint.textContent = value ? '' : cfg.emptyLabel || '';
  if (value && !cfg.requireQuery) {
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'linkish';
    clear.textContent = `← ${cfg.emptyLabel || 'Back'}`;
    clear.addEventListener('click', () => onSubmit(''));
    hint.append(clear);
  }
  el.replaceChildren(form, hint);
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
  head.textContent = `Moon crossings (${items.length})`;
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
  row.className = 'date-row';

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
    hint.textContent = `${sorted.length.toLocaleString('en-US')} days of photos, ${sorted[0]} to ${sorted[sorted.length - 1]}`;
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
