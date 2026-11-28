/** Source tabs, plus the one-line description of the selected source. */
export function renderMissionPicker(el, missions, selectedId, onSelect) {
  el.replaceChildren(
    ...missions.map((m) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mission-tab';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(m.id === selectedId));
      b.textContent = m.label;
      b.addEventListener('click', () => onSelect(m.id));
      return b;
    }),
  );
  const blurb = document.getElementById('mission-blurb');
  const current = missions.find((m) => m.id === selectedId);
  if (blurb) blurb.textContent = current ? current.subtitle : '';
}
