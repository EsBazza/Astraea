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

export function createOverlay(root, { onReplay, onExplore }) {
  let pending = null; // Promise<HTMLImageElement|null>
  let obsShown = null;

  function card(obs, imgOk) {
    const c = el('section', 'card');
    c.setAttribute('aria-label', 'Image details');

    // head: instrument, target, collapse
    const head = el('div', 'card-head');
    const titles = el('div');
    titles.append(
      el('div', 'eyebrow', [obs.extras.satelliteName, obs.extras.instrument].filter(Boolean).join(' · ')),
      el('h2', null, obs.extras.target || 'Image'),
    );
    const collapse = button('–', 'btn icon', () => {
      const on = c.classList.toggle('collapsed');
      collapse.textContent = on ? '+' : '–';
      collapse.setAttribute('aria-label', on ? 'Show details' : 'Hide details');
    });
    collapse.setAttribute('aria-label', 'Hide details');
    head.append(titles, collapse);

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
    actions.append(button('Replay', 'btn primary', onReplay), button('Free look', 'btn', onExplore), el('span', 'spacer'), share);
    const original = obs.extras.imageFullUrl || obs.extras.sourceUrl;
    if (original) {
      const a = el('a', 'btn quiet', 'Original');
      a.href = original;
      a.target = '_blank';
      a.rel = 'noopener';
      actions.append(a);
    }

    c.append(head, body, actions);
    // on phones the card would cover the image: start collapsed
    if (window.matchMedia('(max-width: 820px)').matches) collapse.click();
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
      root.classList.remove('shown');
      root.hidden = true;
      root.replaceChildren();
      pending = null;
      obsShown = null;
    },
    get observation() {
      return obsShown;
    },
  };
}
