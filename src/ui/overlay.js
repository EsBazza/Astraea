/** Photo reveal and the details card. */

function loadFirst(urls) {
  return new Promise((resolve, reject) => {
    const tryAt = (i) => {
      if (i >= urls.length) return reject(new Error('Image failed to load'));
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => tryAt(i + 1);
      img.src = urls[i];
    };
    tryAt(0);
  });
}

const el = (tag, className, text) => {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined) n.textContent = text;
  return n;
};

function button(label, className, onClick) {
  const b = el('button', className, label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

export function createOverlay(root, { onReplay, onExplore, onCompare, onSplit, onLayout, neighbour }) {
  let pending = null; // Promise<HTMLImageElement|null>
  let obsShown = null;
  // Compare: the photo is clipped at a divider so the 3D view shows beside it.
  // Kept across in-place reveals (day-slider scrubbing).
  let comparing = false;
  let split = 50; // % of the stage width where the photo starts
  // The card stays the way the user left it from one picture to the next. On
  // phones it would cover the image, so it starts collapsed there.
  let collapsed = window.matchMedia('(max-width: 820px)').matches;
  let reopen = false; // the comparison put the card away: bring it back afterwards

  function setSplit(v) {
    split = Math.min(98, Math.max(2, v));
    root.style.setProperty('--split', `${split}%`);
    const d = root.querySelector('.compare-ui .divider');
    if (d) d.setAttribute('aria-valuenow', String(Math.round(split)));
    onSplit && onSplit(split / 100);
  }
  /** What is on either side of the divider, and the button that brings it up. */
  function sides(obs) {
    const c = obs && obs.extras.comparison;
    return c
      ? { left: c.label, right: c.ownLabel, divider: `Divider between the ${c.label} and ${c.ownLabel} pictures`, button: `Compare with ${c.label}` }
      : { left: '3D model', right: 'Real photo', divider: 'Divider between the 3D model and the photo', button: 'Compare' };
  }

  function compareUi() {
    const names = sides(obsShown);
    const ui = el('div', 'compare-ui');
    const divider = el('div', 'divider');
    divider.tabIndex = 0;
    divider.setAttribute('role', 'slider');
    divider.setAttribute('aria-label', names.divider);
    divider.setAttribute('aria-valuemin', '0');
    divider.setAttribute('aria-valuemax', '100');
    divider.setAttribute('aria-valuenow', String(Math.round(split)));
    divider.append(el('span', 'grip', '⇆'));
    const toSplit = (e) => {
      const r = root.getBoundingClientRect();
      setSplit(((e.clientX - r.left) / r.width) * 100);
    };
    divider.addEventListener('pointerdown', (e) => {
      divider.setPointerCapture(e.pointerId);
      toSplit(e);
    });
    divider.addEventListener('pointermove', (e) => divider.hasPointerCapture(e.pointerId) && toSplit(e));
    divider.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 10 : 2;
      if (e.key === 'ArrowLeft') setSplit(split - step);
      else if (e.key === 'ArrowRight') setSplit(split + step);
      else return;
      e.preventDefault();
      e.stopPropagation(); // the arrows would otherwise also move the day slider
    });
    ui.append(el('span', 'tag left', names.left), el('span', 'tag right', names.right), divider);
    return ui;
  }

  function setComparing(on) {
    comparing = on;
    root.classList.toggle('compare', on);
    const old = root.querySelector('.compare-ui');
    if (old) old.remove();
    if (on) {
      root.append(compareUi());
      setSplit(split);
      if (!collapsed) {
        setCollapsed(true); // out of the way
        reopen = true;
      }
    } else if (reopen) {
      setCollapsed(false);
    }
    const b = root.querySelector('.btn-compare');
    if (b) {
      b.textContent = on ? 'Done' : sides(obsShown).button;
      b.setAttribute('aria-pressed', String(on));
    }
    onCompare && onCompare(on);
    onLayout && onLayout();
  }

  function setCollapsed(on) {
    collapsed = on;
    reopen = false;
    const c = root.querySelector('.card');
    if (c) applyCollapsed(c);
    onLayout && onLayout();
  }
  function applyCollapsed(c) {
    c.classList.toggle('collapsed', collapsed);
    const b = c.querySelector('.btn-collapse');
    b.textContent = collapsed ? '+' : '–';
    b.setAttribute('aria-label', collapsed ? 'Show details' : 'Hide details');
    b.setAttribute('aria-expanded', String(!collapsed));
    b.title = b.getAttribute('aria-label');
  }

  function card(obs, imgOk) {
    const c = el('section', 'card');
    c.setAttribute('aria-label', 'Image details');
    c.classList.toggle('has-comparison', !!obs.extras.comparison);

    // head: instrument, target, collapse
    const head = el('div', 'card-head');
    const titles = el('div');
    titles.append(
      el('div', 'eyebrow', [obs.extras.satelliteName, obs.extras.instrument].filter(Boolean).join(' · ')),
      el('h2', null, obs.extras.target || 'Image'),
    );
    const tools = el('div', 'card-tools');
    for (const [step, sign, name] of [[-1, '‹', 'Previous'], [1, '›', 'Next']]) {
      const to = neighbour && neighbour(step);
      if (!to) continue;
      const b = button(sign, 'btn icon', () => to.open());
      b.disabled = !to.open;
      b.setAttribute('aria-label', to.title ? `${name}: ${to.title}` : `${name} (none)`);
      if (to.title) b.title = b.getAttribute('aria-label');
      tools.append(b);
    }
    tools.append(button('–', 'btn icon btn-collapse', () => setCollapsed(!collapsed)));
    head.append(titles, tools);

    // body: data sheet, then notes
    const body = el('div', 'card-body');
    const dl = el('dl');
    for (const [k, v] of obs.extras.metadata) {
      const row = el('div');
      row.append(el('dt', null, k), el('dd', null, v));
      dl.append(row);
    }
    body.append(dl);
    for (const n of obs.approxNotes) body.append(el('p', 'note warn', n));
    if (!imgOk) body.append(el('p', 'note warn', 'The image could not be loaded.'));
    if (obs.extras.imageCaption) body.append(el('p', 'caption', obs.extras.imageCaption));
    if (obs.extras.credit) body.append(el('p', 'caption', `Credit: ${obs.extras.credit}`));

    // actions
    const actions = el('div', 'actions');
    const share = button('Share', 'btn quiet', async () => {
      const url = location.href; // encodes source, date/search and image
      try {
        if (navigator.share) {
          await navigator.share({ title: `Mission Replay: ${obs.extras.target}`, url });
          return;
        }
        await navigator.clipboard.writeText(url);
        share.textContent = 'Copied';
      } catch (err) {
        if (err && err.name === 'AbortError') return; // share sheet dismissed
        share.textContent = 'Copy failed';
      }
      setTimeout(() => (share.textContent = 'Share'), 1600);
    });
    actions.append(button('Replay', 'btn primary', onReplay), button('Free look', 'btn', onExplore));
    const { comparison } = obs.extras;
    if (comparison || (imgOk && obs.extras.revealMode !== 'sky' && obs.extras.surfacePhoto)) {
      const cmp = button(comparing ? 'Done' : sides(obs).button, 'btn btn-compare', () => setComparing(!comparing));
      cmp.title = comparison
        ? `Drag a divider between ${comparison.label}’s picture and ${comparison.ownLabel}’s`
        : 'Drag a divider between the 3D model and the real photo';
      cmp.setAttribute('aria-pressed', String(comparing));
      actions.append(cmp);
    }
    actions.append(el('span', 'spacer'), share);
    const original = obs.extras.imageFullUrl || obs.extras.sourceUrl;
    if (original) {
      const a = el('a', 'btn quiet', 'Original');
      a.href = original;
      a.target = '_blank';
      a.rel = 'noopener';
      actions.append(a);
    }

    c.append(head, body, actions);
    applyCollapsed(c);
    return c;
  }

  return {
    get visible() {
      return !root.hidden && root.classList.contains('shown');
    },
    /** Start loading the photo early (during the fly-in). */
    prepare(obs) {
      if (obs.extras.revealMode === 'sky') {
        pending = Promise.resolve(null);
        return pending;
      }
      const urls = obs.extras.imageCandidates || [obs.extras.imageUrl];
      pending = loadFirst(urls).catch(() => null);
      return pending;
    },
    /**
     * Cross-fade to the photo, or in sky mode only bring in the card: the
     * picture is already on the sky in the 3D view.
     */
    async reveal(obs, { instant = false } = {}) {
      const skyMode = obs.extras.revealMode === 'sky';
      root.classList.toggle('sky', skyMode);
      obsShown = obs;
      if (skyMode) {
        root.replaceChildren(card(obs, true));
      } else {
        if (!pending) this.prepare(obs);
        const img = await pending;
        const fig = el('figure');
        if (img) {
          img.alt = `${obs.extras.target}, ${obs.extras.satelliteName}`;
          fig.append(img);
        } else {
          fig.append(el('div', 'img-error', 'Image unavailable'));
        }
        root.replaceChildren(fig, card(obs, !!img));
        if (comparing) {
          if (img) setComparing(true); // re-add the divider after an in-place swap
          else setComparing(false);
        }
      }
      root.hidden = false;
      if (instant) {
        root.style.transition = 'none';
        root.classList.add('shown');
        void root.offsetWidth;
        root.style.transition = '';
      } else {
        void root.offsetWidth; // restart the transition
        root.classList.add('shown');
      }
    },
    hide() {
      if (comparing) setComparing(false);
      else if (reopen) setCollapsed(false);
      root.classList.remove('shown');
      root.hidden = true;
      root.replaceChildren();
      pending = null;
      obsShown = null;
    },
    /** Leave the comparison (its picture could not be loaded). */
    stopComparing() {
      if (comparing) setComparing(false);
    },
    get observation() {
      return obsShown;
    },
  };
}
