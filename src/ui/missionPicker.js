/** Source tabs, plus the one-line description of the selected source. */
export function renderMissionPicker(el, missions, selectedId, onSelect) {
  // updated in place afterwards, so keyboard focus stays on the tab just used
  if (!el.children.length) {
    el.replaceChildren(
      ...missions.map((m) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'mission-tab';
        b.dataset.id = m.id;
        b.textContent = m.label;
        b.addEventListener('click', () => onSelect(m.id));
        return b;
      }),
    );
  }
  for (const b of el.children) {
    if (b.dataset.id === selectedId) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  const blurb = document.getElementById('mission-blurb');
  const current = missions.find((m) => m.id === selectedId);
  if (blurb) blurb.textContent = current ? current.subtitle : '';
}
