// Everything "at infinity": real stars (d3-celestial / Hipparcos, mag ≤ 6),
// constellation lines, the Sun's glow and an optional sky target marker.
// The group follows the camera so parallax never shows.
import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { j2000ToThree, radecToDir } from '../math/frames.js';

const LOGDEPTH_VS_PARS = '#include <common>\n#include <logdepthbuf_pars_vertex>\n';
const LOGDEPTH_FS_PARS = '#include <common>\n#include <logdepthbuf_pars_fragment>\n';

/** B−V color index -> approximate star color. */
function bvToColor(bv) {
  const t = Math.min(1, Math.max(0, (bv + 0.3) / 2.0));
  const stops = [
    [0.0, [0.62, 0.72, 1.0]],
    [0.25, [0.85, 0.9, 1.0]],
    [0.4, [1.0, 0.98, 0.95]],
    [0.6, [1.0, 0.9, 0.72]],
    [1.0, [1.0, 0.7, 0.45]],
  ];
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const [t0, c0] = stops[i - 1];
      const [t1, c1] = stops[i];
      const k = (t - t0) / (t1 - t0);
      return c0.map((v, j) => v + (c1[j] - v) * k);
    }
  }
  return stops[stops.length - 1][1];
}

function makeGlowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.12, 'rgba(255,248,225,0.95)');
  grad.addColorStop(0.35, 'rgba(255,215,140,0.25)');
  grad.addColorStop(1, 'rgba(255,200,120,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeRingTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.strokeStyle = 'rgba(255,196,92,1)';
  g.lineWidth = 7;
  g.beginPath();
  g.arc(64, 64, 50, 0, Math.PI * 2);
  g.stroke();
  g.lineWidth = 5;
  for (const [x0, y0, x1, y1] of [[64, 0, 64, 22], [64, 106, 64, 128], [0, 64, 22, 64], [106, 64, 128, 64]]) {
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function label(text, className = '') {
  const el = document.createElement('div');
  el.className = `scene-label ${className}`.trim();
  el.textContent = text;
  return new CSS2DObject(el);
}

/**
 * @param {number} radius  sky sphere radius in scene units (inside camera.far)
 */
export async function createSky(radius) {
  const group = new THREE.Group();
  group.name = 'sky';
  group.renderOrder = -10;

  const [starsJson, linesJson] = await Promise.all([
    fetch('/data/stars.json').then((r) => r.json()),
    fetch('/data/constellations.json').then((r) => r.json()),
  ]);

  // Stars
  const s = starsJson.stars;
  const n = s.length / 4;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const size = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = j2000ToThree(radecToDir(s[i * 4], s[i * 4 + 1])).multiplyScalar(radius);
    pos.set([v.x, v.y, v.z], i * 3);
    const mag = s[i * 4 + 2];
    const c = bvToColor(s[i * 4 + 3]);
    const b = Math.min(1, Math.max(0.18, Math.pow(10, -0.4 * (mag - 1.5)) ** 0.35));
    col.set(c.map((x) => x * b), i * 3);
    size[i] = Math.max(1.4, 6.2 - mag * 0.85);
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geom.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geom.setAttribute('size', new THREE.BufferAttribute(size, 1));
  const starMat = new THREE.ShaderMaterial({
    uniforms: { pixelRatio: { value: Math.min(window.devicePixelRatio, 2) }, fade: { value: 1 } },
    vertexShader: `${LOGDEPTH_VS_PARS}
      attribute float size; attribute vec3 color; varying vec3 vColor; uniform float pixelRatio;
      void main() {
        vColor = color;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = size * pixelRatio;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `${LOGDEPTH_FS_PARS}
      varying vec3 vColor; uniform float fade;
      void main() {
        #include <logdepthbuf_fragment>
        vec2 d = gl_PointCoord - 0.5; float r = length(d);
        float a = smoothstep(0.5, 0.0, r);
        gl_FragColor = vec4(vColor * a * fade, 1.0);
      }`,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: false,
  });
  const stars = new THREE.Points(geom, starMat);
  stars.frustumCulled = false;
  stars.renderOrder = -10;
  group.add(stars);

  // Constellation lines
  const segs = [];
  for (const polylines of Object.values(linesJson)) {
    for (const line of polylines) {
      for (let i = 1; i < line.length; i++) {
        const a = j2000ToThree(radecToDir(...line[i - 1])).multiplyScalar(radius * 0.999);
        const b = j2000ToThree(radecToDir(...line[i])).multiplyScalar(radius * 0.999);
        segs.push(a.x, a.y, a.z, b.x, b.y, b.z);
      }
    }
  }
  const lineGeom = new THREE.BufferGeometry();
  lineGeom.setAttribute('position', new THREE.Float32BufferAttribute(segs, 3));
  const lines = new THREE.LineSegments(
    lineGeom,
    new THREE.LineBasicMaterial({ color: 0x4d6aa8, transparent: true, opacity: 0.28, depthWrite: false }),
  );
  lines.frustumCulled = false;
  lines.renderOrder = -9;
  group.add(lines);

  // Sun glow (direction set per observation)
  const sun = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: makeGlowTexture(), color: 0xffffff, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: false }),
  );
  sun.scale.setScalar(0.18);
  sun.visible = false;
  const sunLabel = label('Sun', 'label-sun');
  sun.add(sunLabel);
  group.add(sun);

  // Sky target marker (RA/Dec pointing)
  const target = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: makeRingTexture(), depthWrite: false, depthTest: false, sizeAttenuation: false, transparent: true }),
  );
  target.scale.setScalar(0.06);
  target.renderOrder = 5;
  target.visible = false;
  const targetLabel = label('', 'label-target');
  target.add(targetLabel);
  group.add(target);

  return {
    group,
    radius,
    setSun(dirThree) {
      if (!dirThree) {
        sun.visible = false;
        return;
      }
      sun.position.copy(dirThree).normalize().multiplyScalar(radius * 0.95);
      sun.visible = true;
    },
    setTarget(dirThree, text) {
      if (!dirThree) {
        target.visible = false;
        targetLabel.visible = false;
        return;
      }
      target.position.copy(dirThree).normalize().multiplyScalar(radius * 0.98);
      targetLabel.element.textContent = text || '';
      target.material.opacity = 1;
      target.visible = true;
      targetLabel.visible = true;
    },
    setTargetVisible(on) {
      target.material.opacity = on ? 1 : 0;
    },
    setConstellations(visible) {
      lines.visible = visible;
    },
    /** keep the sky centered on the camera (no parallax) */
    update(camera) {
      group.position.copy(camera.position);
    },
  };
}
