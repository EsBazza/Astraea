/** Mission tabs. */
export function renderMissionPicker(el, missions, selectedId, onSelect) {
  el.replaceChildren(
    ...missions.map((m) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mission-tab';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(m.id === selectedId));
      b.innerHTML = `<strong></strong><span></span>`;
      b.querySelector('strong').textContent = m.label;
      b.querySelector('span').textContent = m.subtitle;
      b.addEventListener('click', () => onSelect(m.id));
      return b;
    }),
  );
}
