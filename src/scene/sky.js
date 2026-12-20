// Everything "at infinity": real stars (d3-celestial / Hipparcos, mag ≤ 6),
// constellation lines, the Sun's glow and an optional sky target marker.
// The group follows the camera so parallax never shows.
import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { j2000ToThree, radecToDir, skyPatchBasis, DEG } from '../math/frames.js';
import { keyBorderWhite } from '../data/noData.js';

const ARCSEC = Math.PI / 648000;

/**
 * A registered image as a patch on the celestial sphere. The image is assumed
 * to be in TAN (gnomonic) projection about its reference pixel: each grid
 * vertex is placed at its tangent-plane position and pushed out to the sphere,
 * so the texture lands where it belongs on the sky.
 * @param {object} layer  { ra, dec, refX, refY, arcsecPerPx, rotationDeg, width, height, feather }
 * @param {number} radius
 */
function buildPatchGeometry(layer, radius) {
  const { up, right, center } = skyPatchBasis(layer.ra, layer.dec, layer.rotationDeg);
  const c = j2000ToThree(center);
  const U = j2000ToThree(up);
  const Rt = j2000ToThree(right);
  const seg = 24;
  const pos = [];
  const uv = [];
  const idx = [];
  for (let j = 0; j <= seg; j++) {
    for (let i = 0; i <= seg; i++) {
      const u = i / seg;
      const v = j / seg; // v up
      const px = u * layer.width;
      const py = (1 - v) * layer.height; // pixel rows run downward
      const xi = (px - layer.refX) * layer.arcsecPerPx * ARCSEC;
      const eta = (layer.refY - py) * layer.arcsecPerPx * ARCSEC;
      const p = c.clone().addScaledVector(Rt, xi).addScaledVector(U, eta).normalize().multiplyScalar(radius);
      pos.push(p.x, p.y, p.z);
      uv.push(u, v);
    }
  }
  for (let j = 0; j < seg; j++) {
    for (let i = 0; i < seg; i++) {
      const a = j * (seg + 1) + i;
      idx.push(a, a + 1, a + seg + 1, a + 1, a + seg + 2, a + seg + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

const patchVS = `#include <common>
#include <logdepthbuf_pars_vertex>
varying vec2 vUv; varying vec4 vClip;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  vClip = gl_Position;
  #include <logdepthbuf_vertex>
}`;
// `part`: 0 = all of it, -1 / 1 = only left / right of the divider at `split` (0..1 across the view)
const patchFS = `#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler2D map; uniform float opacity; uniform float feather; uniform float part; uniform float split;
varying vec2 vUv; varying vec4 vClip;
void main() {
  #include <logdepthbuf_fragment>
  if ((vClip.x / vClip.w * 0.5 + 0.5 - split) * part < 0.0) discard;
  vec4 c = texture2D(map, vUv);
  float e = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
  float a = feather > 0.0 ? smoothstep(0.0, feather, e) : 1.0;
  gl_FragColor = vec4(c.rgb, c.a * a * opacity);
  #include <colorspace_fragment>
}`;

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

export function makeRingTexture() {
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

  // Registered image layers (survey cutout, then the picture itself)
  const layerGroup = new THREE.Group();
  group.add(layerGroup);
  const texLoader = new THREE.TextureLoader().setCrossOrigin('anonymous');
  let layerToken = 0;

  // A second picture of the same place, shown left of a divider when asked for
  const divider = { split: { value: 0.5 }, on: false };
  let comparison = null; // { mesh, loading: Promise<boolean>|null }
  function patchMesh(layer, depth, renderOrder) {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        map: { value: null },
        opacity: { value: 0 },
        feather: { value: layer.feather ?? 0.02 },
        part: { value: 0 },
        split: divider.split,
      },
      vertexShader: patchVS,
      fragmentShader: patchFS,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      // black-background images (e.g. the Sun) add light instead of covering the sky
      blending: layer.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const mesh = new THREE.Mesh(buildPatchGeometry(layer, radius * depth), mat);
    mesh.renderOrder = renderOrder;
    mesh.frustumCulled = false;
    mesh.userData.layer = layer;
    layerGroup.add(mesh);
    return mesh;
  }
  function applyDivider() {
    for (const m of layerGroup.children) {
      if (m.userData.layer.kind === 'image') m.material.uniforms.part.value = divider.on ? 1 : 0;
    }
    if (comparison) comparison.mesh.visible = divider.on;
  }

  let imageOpacity = 1; // debug: see the survey through the picture

  // Solar-system bodies "at infinity": each body system is scaled so it sits
  // just inside the sky sphere with its true angular size and layout.
  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);
  const markerGroup = new THREE.Group();
  group.add(markerGroup);

  function clearGroup(g) {
    for (const o of [...g.children]) {
      g.remove(o);
      o.traverse((n) => {
        if (n.isCSS2DObject) n.element.remove();
        if (n.geometry) n.geometry.dispose();
        if (n.material) {
          const u = n.material.uniforms;
          if (u && u.map && u.map.value) u.map.value.dispose();
          n.material.dispose();
        }
      });
    }
  }

  function litMaterial(color, light, map = null, transparent = false) {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        map: { value: map },
        hasMap: { value: map ? 1 : 0 },
        color: { value: new THREE.Color(color) },
        L: { value: light.clone() },
        doubleSided: { value: transparent ? 1 : 0 },
      },
      vertexShader: `#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vN; varying vec2 vUv;
void main() {
  vUv = uv;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}`,
      fragmentShader: `#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler2D map; uniform float hasMap; uniform vec3 color; uniform vec3 L; uniform float doubleSided;
varying vec3 vN; varying vec2 vUv;
void main() {
  #include <logdepthbuf_fragment>
  vec4 base = hasMap > 0.0 ? texture2D(map, vUv) : vec4(color, 1.0);
  float d = dot(normalize(vN), L);
  // Rings: the texture is semi-transparent grey; real rings scatter about as
  // much light as the planet even with the Sun low over them, so brighten.
  float lit = doubleSided > 0.0 ? 1.3 + 0.5 * sqrt(abs(d)) : 0.03 + 1.05 * max(d, 0.0);
  float a = doubleSided > 0.0 ? min(1.0, base.a * 1.5) : base.a;
  if (a < 0.04) discard; // rings write depth, so gaps must be cut out
  gl_FragColor = vec4(base.rgb * lit, a);
  #include <colorspace_fragment>
}`,
      transparent,
      side: transparent ? THREE.DoubleSide : THREE.FrontSide,
      // depth is written even for the rings, so layers drawn later (the star
      // survey behind) cannot paint over them
      depthWrite: true,
    });
    return mat;
  }

  /**
   * Orientation of a body from its pole (RA/Dec) and prime-meridian angle W:
   * object +Y = pole, +X = prime meridian, longitude east toward -Z (matches
   * SphereGeometry's equirectangular mapping).
   */
  function bodyQuaternion(pole, spinDeg) {
    const P = radecToDir(pole.ra, pole.dec);
    const zc = [0, 0, 1];
    let Q = [zc[1] * P[2] - zc[2] * P[1], zc[2] * P[0] - zc[0] * P[2], zc[0] * P[1] - zc[1] * P[0]];
    const qn = Math.hypot(...Q) || 1;
    Q = Q.map((v) => v / qn); // ascending node of the body's equator
    const PxQ = [P[1] * Q[2] - P[2] * Q[1], P[2] * Q[0] - P[0] * Q[2], P[0] * Q[1] - P[1] * Q[0]];
    const w = spinDeg * DEG;
    const PM = Q.map((q, i) => q * Math.cos(w) + PxQ[i] * Math.sin(w));
    const X = j2000ToThree(PM).normalize();
    const Y = j2000ToThree(P).normalize();
    const Z = new THREE.Vector3().crossVectors(X, Y);
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
  }

  const bodyLoader = new THREE.TextureLoader();

  function clearLayers() {
    comparison = null;
    divider.on = false;
    for (const m of [...layerGroup.children]) {
      layerGroup.remove(m);
      m.geometry.dispose();
      if (m.material.uniforms.map.value) m.material.uniforms.map.value.dispose();
      m.material.dispose();
    }
  }

  return {
    group,
    radius,
    /**
     * Planets (and their moons/rings) at their true angular size and layout.
     * Positions are observer-centric J2000 km; light direction J2000 (body → Sun).
     */
    setBodies(bodies = []) {
      clearGroup(bodyGroup);
      for (const b of bodies) {
        const dist = Math.hypot(...b.centerKm);
        const s = (radius * 0.96) / dist; // km -> scene units for this body system
        const L = j2000ToThree(b.lightDirJ2000).normalize();
        const sys = new THREE.Group();
        sys.renderOrder = -6;

        const planet = new THREE.Mesh(
          new THREE.SphereGeometry(b.radiusKm * s, 96, 48),
          // selfLit: the Sun, when there is no photo of it for the date
          b.selfLit ? new THREE.MeshBasicMaterial({ color: b.color }) : litMaterial(0x888888, L),
        );
        planet.position.copy(j2000ToThree(b.centerKm).multiplyScalar(s));
        planet.quaternion.copy(bodyQuaternion(b.pole, b.spinDeg));
        planet.scale.set(1, 1 - (b.flattening || 0), 1);
        if (b.texture) {
          bodyLoader.load(b.texture, (tex) => {
            tex.colorSpace = THREE.SRGBColorSpace;
            planet.material.uniforms.map.value = tex;
            planet.material.uniforms.hasMap.value = 1;
          });
        }
        sys.add(planet);

        if (b.rings) {
          const g = new THREE.RingGeometry(b.rings.innerKm * s, b.rings.outerKm * s, 192, 1);
          // radial UVs so the ring strip texture maps from inner to outer edge
          const pos = g.attributes.position;
          const uv = g.attributes.uv;
          for (let i = 0; i < pos.count; i++) {
            const r = Math.hypot(pos.getX(i), pos.getY(i));
            uv.setXY(i, (r - b.rings.innerKm * s) / ((b.rings.outerKm - b.rings.innerKm) * s), 0.5);
          }
          const ring = new THREE.Mesh(g, litMaterial(0xcccccc, L, null, true));
          ring.rotation.x = -Math.PI / 2; // into the planet's equatorial plane
          bodyLoader.load(b.rings.texture, (tex) => {
            tex.colorSpace = THREE.SRGBColorSpace;
            ring.material.uniforms.map.value = tex;
            ring.material.uniforms.hasMap.value = 1;
          });
          planet.add(ring);
        }

        for (const m of b.moons || []) {
          const moon = new THREE.Mesh(new THREE.SphereGeometry(m.radiusKm * s, 24, 12), litMaterial(0xbdb5a8, L));
          moon.position.copy(j2000ToThree(m.centerKm).multiplyScalar(s));
          const l = label(m.name, 'label-moonlet');
          l.userData.telescopeOnly = true; // only readable once zoomed in
          moon.add(l);
          sys.add(moon);
        }
        bodyGroup.add(sys);
      }
    },
    /** Small labelled dots for other bodies (context in wide views). */
    setMarkers(markers = []) {
      clearGroup(markerGroup);
      for (const m of markers) {
        const dot = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xf6d58e, sizeAttenuation: false, depthWrite: false }));
        dot.scale.setScalar(0.004);
        dot.position.copy(j2000ToThree(m.dirJ2000).normalize().multiplyScalar(radius * 0.97));
        dot.add(label(m.label, 'label-body'));
        markerGroup.add(dot);
      }
    },
    /**
     * Replace the sky image layers. Earlier layers draw underneath later ones.
     * @returns {Promise<{ kind: string, ok: boolean }[]>} resolves when all textures
     *   have loaded (or failed); layers replaced in the meantime count as ok
     */
    setLayers(layers = []) {
      const token = ++layerToken;
      clearLayers();
      return Promise.all(
        layers.map(async (layer, i) => {
          // later layers slightly closer, so they draw over earlier ones and over the stars
          const mat = patchMesh(layer, 0.99 - i * 0.002, -8 + i).material;
          try {
            let tex;
            if (layer.keyWhite) {
              // archive images: border-connected white "no data" becomes transparent
              const img = await new THREE.ImageLoader().setCrossOrigin('anonymous').loadAsync(layer.url);
              tex = new THREE.CanvasTexture(keyBorderWhite(img, { alpha: true }));
            } else {
              tex = await texLoader.loadAsync(layer.url);
            }
            if (token !== layerToken) {
              tex.dispose();
              return { kind: layer.kind, ok: true };
            }
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.anisotropy = 8;
            mat.uniforms.map.value = tex;
            // fade in
            const t0 = performance.now();
            const fade = () => {
              const k = Math.min(1, (performance.now() - t0) / 700);
              mat.uniforms.opacity.value = k * (layer.kind === 'image' ? imageOpacity : 1);
              if (k < 1 && token === layerToken) requestAnimationFrame(fade);
            };
            fade();
            return { kind: layer.kind, ok: true };
          } catch (err) {
            console.warn('Sky layer failed to load', layer.url, err);
            return { kind: layer.kind, ok: token !== layerToken };
          }
        }),
      );
    },
    /**
     * Show `layer` left of a divider and the picture right of it; null goes back
     * to the picture alone. The layer is loaded the first time it is asked for.
     * @returns {Promise<boolean>} false when the other picture could not be loaded
     */
    async compareWith(layer) {
      if (!layer) {
        divider.on = false;
        applyDivider();
        return true;
      }
      divider.on = true;
      if (!comparison) {
        const token = layerToken;
        const mesh = patchMesh(layer, 0.983, -5);
        const u = mesh.material.uniforms;
        u.part.value = -1;
        const mine = { mesh };
        comparison = mine;
        mine.loading = texLoader.loadAsync(layer.url).then(
          (tex) => {
            if (token !== layerToken) {
              tex.dispose();
              return true;
            }
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.anisotropy = 8;
            u.map.value = tex;
            u.opacity.value = 1;
            return true;
          },
          (err) => {
            console.warn('Comparison picture failed to load', layer.url, err);
            if (comparison !== mine) return true;
            layerGroup.remove(mesh);
            mesh.geometry.dispose();
            mesh.material.dispose();
            comparison = null; // asked for again next time
            divider.on = false;
            applyDivider();
            return false;
          },
        );
      }
      // the picture stays whole until there is something to show beside it
      const { loading } = comparison;
      const ok = await loading;
      applyDivider();
      return ok;
    },
    /** Divider position, 0..1 across the view. */
    setDivider(split) {
      divider.split.value = split;
    },
    /** Alignment check: blend the picture over the survey (0..1). */
    setImageOpacity(k) {
      imageOpacity = k;
      for (const m of layerGroup.children) {
        if (m.userData.layer.kind === 'image' && m.material.uniforms.map.value) m.material.uniforms.opacity.value = k;
      }
    },
    setSun(dirThree, { glow = true } = {}) {
      if (!dirThree || !glow) {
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
      // moon labels crowd the planet in wide views; show them in the telescope only
      const zoomed = camera.fov < 2;
      targetLabel.visible = !zoomed; // the target fills the view: its name would sit on top of it
      bodyGroup.traverse((o) => {
        if (o.userData.telescopeOnly) o.visible = zoomed;
      });
    },
  };
}
