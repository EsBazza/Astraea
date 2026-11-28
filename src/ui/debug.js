// Dev-only validation readout (?debug=1). Mission-agnostic: it only reads
// observations and the generic pointing diagnostics.
import { resolvePointing, pointingDiagnostics } from '../scene/pointing.js';

const f = (v, d = 3) => (v === null || v === undefined || Number.isNaN(v) ? '—' : v.toFixed(d));

export function renderDiagnostics(el, current, scene) {
  if (!current) {
    el.replaceChildren();
    return;
  }
  const d = current.diagnostics;
  const o = current.obs;
  const rows = [
    ['Pointing kind', current.visual.kind],
    ['Boresight → Earth center', `${f(d.boresightToEarthCenterDeg)}°`],
    ['Earth angular radius', `${f(d.earthAngularRadiusDeg)}°`],
    ['Boresight hit (lat, lon)', d.hit ? `${f(d.hit.lat, 2)}, ${f(d.hit.lon, 2)}` : 'miss'],
    ['Photo centroid', o.extras.centroid ? `${f(o.extras.centroid.lat, 2)}, ${f(o.extras.centroid.lon, 2)}` : '—'],
    ['Offset seen from spacecraft', d.centroidOffsetDeg === null ? '—' : `${f(d.centroidOffsetDeg)}°`],
    ['Offset on the surface', d.surfaceErrorDeg === null ? '—' : `${f(d.surfaceErrorDeg, 2)}°`],
    ['Model', current.sat.isPlaceholder ? 'placeholder' : 'GLB'],
  ];
  el.innerHTML = `<h3>Validation readout</h3><table><tbody></tbody></table>
    <div style="margin-top:8px"><button type="button" class="btn" id="btn-validate">Validate 5 dates</button></div>
    <div id="validate-out"></div>`;
  const tb = el.querySelector('tbody');
  for (const [k, v] of rows) {
    const tr = document.createElement('tr');
    tr.innerHTML = '<td></td><td></td>';
    tr.children[0].textContent = k;
    tr.children[1].textContent = v;
    tb.append(tr);
  }
  // Alignment tool for registered sky pictures: fade the picture to compare
  // it with the survey underneath (stars and nebula structure must coincide).
  if (current.obs.extras.skyLayers && scene) {
    const wrap = document.createElement('label');
    wrap.style.cssText = 'display:flex;gap:8px;align-items:center;margin-top:8px';
    wrap.textContent = 'Picture opacity';
    const range = document.createElement('input');
    range.type = 'range';
    range.min = '0';
    range.max = '1';
    range.step = '0.05';
    range.value = '1';
    range.id = 'align-opacity';
    range.addEventListener('input', () => scene.setSkyImageOpacity(Number(range.value)));
    wrap.append(range);
    el.append(wrap);
  }
  const btn = el.querySelector('#btn-validate');
  btn.disabled = current.mission.query.type !== 'date';
  btn.addEventListener('click', () => runValidation(el.querySelector('#validate-out'), current.mission, btn));
}

/** M3 acceptance check: 5 dates spread across the archive, first and middle photo of each. */
async function runValidation(out, mission, btn) {
  btn.disabled = true;
  out.textContent = 'Running…';
  try {
    const dates = (await mission.availableDates()).slice().sort();
    const picks = [0.02, 0.25, 0.5, 0.75, 0.999].map((q) => dates[Math.floor(q * (dates.length - 1))]);
    const results = [];
    for (const date of picks) {
      const photos = await mission.listPhotos({ date });
      for (const p of [photos[0], photos[Math.floor(photos.length / 2)]].filter(Boolean)) {
        const obs = await mission.getObservation(p.id);
        const { dirJ2000 } = resolvePointing(obs, mission.model);
        results.push({ id: p.id, d: pointingDiagnostics(obs, dirJ2000) });
      }
    }
    const pass = (r) => r.d.centroidOffsetDeg !== null && r.d.centroidOffsetDeg < 0.05;
    out.innerHTML = `<table><thead><tr><th>Photo</th><th>Offset (s/c)</th><th>Surface</th></tr></thead><tbody></tbody></table>`;
    const tb = out.querySelector('tbody');
    for (const r of results) {
      const tr = document.createElement('tr');
      tr.innerHTML = '<td></td><td></td><td></td>';
      tr.children[0].textContent = r.id.replace('epic_1b_', '');
      tr.children[1].textContent = `${f(r.d.centroidOffsetDeg)}°`;
      tr.children[1].className = pass(r) ? 'ok' : 'bad';
      tr.children[2].textContent = r.d.surfaceErrorDeg === null ? 'miss' : `${f(r.d.surfaceErrorDeg, 2)}°`;
      tb.append(tr);
    }
    const n = results.filter(pass).length;
    const p = document.createElement('p');
    p.textContent = `${n}/${results.length} within 0.05° as seen from the spacecraft (≈ a few degrees on the surface).`;
    out.append(p);
  } catch (err) {
    out.textContent = `Validation failed: ${err.message}`;
  } finally {
    btn.disabled = false;
  }
}
