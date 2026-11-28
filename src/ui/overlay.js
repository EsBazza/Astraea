/** Photo reveal + metadata card. */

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

export function createOverlay(root, { onReplay, onExplore }) {
  let pending = null; // Promise<HTMLImageElement|null>
  let obsShown = null;

  function card(obs, imgOk) {
    const c = document.createElement('section');
    c.className = 'card';
    c.setAttribute('aria-label', 'Photo details');
    const head = document.createElement('div');
    head.className = 'card-head';
    const titles = document.createElement('div');
    const eyebrow = document.createElement('div');
    eyebrow.className = 'eyebrow';
    eyebrow.textContent = `${obs.extras.satelliteName} · ${obs.extras.instrument || ''}`;
    const h = document.createElement('h2');
    h.textContent = obs.extras.target || 'Photo';
    titles.append(eyebrow, h);
    const collapse = document.createElement('button');
    collapse.type = 'button';
    collapse.className = 'btn icon';
    collapse.textContent = '–';
    collapse.setAttribute('aria-label', 'Collapse details');
    collapse.addEventListener('click', () => {
      const on = c.classList.toggle('collapsed');
      collapse.textContent = on ? '+' : '–';
      collapse.setAttribute('aria-label', on ? 'Expand details' : 'Collapse details');
    });
    head.append(titles, collapse);
    c.append(head);
    // On phones the card would cover most of the photo: start collapsed.
    if (window.matchMedia('(max-width: 820px)').matches) {
      c.classList.add('collapsed');
      collapse.textContent = '+';
      collapse.setAttribute('aria-label', 'Expand details');
    }

    const dl = document.createElement('dl');
    for (const [k, v] of obs.extras.metadata) {
      const wrap = document.createElement('div');
      const dt = document.createElement('dt');
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.textContent = v;
      wrap.append(dt, dd);
      dl.append(wrap);
    }
    c.append(dl);

    for (const n of obs.approxNotes) {
      const p = document.createElement('p');
      p.className = 'note warn';
      p.textContent = n;
      c.append(p);
    }
    if (obs.extras.imageCaption) {
      const p = document.createElement('p');
      p.className = 'caption';
      p.textContent = obs.extras.imageCaption;
      c.append(p);
    }
    if (!imgOk) {
      const p = document.createElement('p');
      p.className = 'note warn';
      p.textContent = 'The photo could not be loaded from NASA right now.';
      c.append(p);
    }

    const actions = document.createElement('div');
    actions.className = 'actions';
    const replay = document.createElement('button');
    replay.type = 'button';
    replay.className = 'btn primary';
    replay.textContent = 'Replay';
    replay.addEventListener('click', onReplay);
    const explore = document.createElement('button');
    explore.type = 'button';
    explore.className = 'btn';
    explore.textContent = 'Explore 3D';
    explore.addEventListener('click', onExplore);
    const share = document.createElement('button');
    share.type = 'button';
    share.className = 'btn';
    share.textContent = 'Share';
    share.addEventListener('click', async () => {
      // the URL already encodes mission, date/search and photo
      const url = location.href;
      try {
        if (navigator.share) {
          await navigator.share({ title: `Mission Replay: ${obs.extras.target}`, url });
          return;
        }
        await navigator.clipboard.writeText(url);
        share.textContent = 'Link copied';
      } catch (err) {
        if (err && err.name === 'AbortError') return; // share sheet dismissed
        share.textContent = 'Copy failed';
      }
      setTimeout(() => (share.textContent = 'Share'), 2000);
    });
    actions.append(replay, explore, share);
    const full = obs.extras.imageFullUrl || obs.extras.sourceUrl;
    if (full) {
      const a = document.createElement('a');
      a.className = 'btn';
      a.href = full;
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = obs.extras.imageFullUrl ? 'Full resolution' : 'Source';
      actions.append(a);
    }
    if (obs.extras.credit) {
      const p = document.createElement('p');
      p.className = 'caption credit';
      p.textContent = `Credit: ${obs.extras.credit}`;
      c.append(p);
    }
    c.append(actions);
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
     * Cross-fade to the photo, or (sky mode) only slide in the details card
     * over the 3D view, where the picture already sits on the sky.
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
        const fig = document.createElement('figure');
        if (img) {
          img.alt = `${obs.extras.target} as photographed by ${obs.extras.satelliteName}`;
          fig.append(img);
        } else {
          const e = document.createElement('div');
          e.className = 'img-error';
          e.textContent = 'Photo unavailable';
          fig.append(e);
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
        void root.offsetWidth; // restart transition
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
