// Scene orchestrator. Renders any Observation; knows nothing about specific missions.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { j2000ToThree, threeToJ2000, gmstRad, skyPatchBasis, raySphere } from '../math/frames.js';
import { sunPositionKm } from '../math/astro.js';
import { createEarth } from './earth.js';
import { createSky, label, makeRingTexture } from './sky.js';
import { createSunMoon } from './sunMoon.js';
import { createSatellite } from './satellite.js';
import { resolvePointing, createPointingVisual, pointingDiagnostics } from './pointing.js';
import { animatePoses, applyPose, currentPose, followCraft } from './flyIn.js';
import { measureDisk } from './photoCalibration.js';
import gsap from 'gsap';

/** Scene scale presets (scene config, chosen by the observation's extras.scale). */
export const PRESETS = {
  // near: not smaller than this. The sky is drawn close to the far plane in
  //   32-bit floats, and with a tiny near distance rounding pushes bits of it
  //   beyond that plane, leaving holes in the pictures (createScene.test.js).
  // overview 'earth': start close to Earth and pull back out to the spacecraft
  //   (needed at L1, where Earth is a dot once both are in frame).
  // overview 'span': frame Earth and spacecraft together (LEO).
  // Used for both Lagrange points: L1 (DSCOVR) and L2 (Webb) are equally far out.
  L1: { kmPerUnit: 1000, modelSize: 40, skyRadius: 4e5, near: 0.5, far: 1e6, overview: 'earth', overviewCenter: 0.5 },
  // earthIntro: open on the whole Earth, then descend to the spacecraft.
  LEO: { kmPerUnit: 100, modelSize: 3, skyRadius: 4e4, near: 0.05, far: 1e5, overview: 'span', overviewCenter: 0.72, earthIntro: true },
};

const UP = new THREE.Vector3(0, 1, 0);

export async function createScene(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 1);
  container.appendChild(renderer.domElement);

  const labelRenderer = new CSS2DRenderer();
  labelRenderer.domElement.className = 'label-layer';
  container.appendChild(labelRenderer.domElement);

  const scene = new THREE.Scene();
  if (new URLSearchParams(location.search).has('debug')) window.__replay = { scene, THREE }; // dev inspection
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.35;

  const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 1e6);
  /** Vertical FOV that shows `fovDeg` across the shorter screen side (like object-fit: contain). */
  const containFov = (fovDeg) =>
    camera.aspect >= 1 ? fovDeg : (2 * Math.atan(Math.tan((fovDeg * Math.PI) / 360) / camera.aspect) * 180) / Math.PI;
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enabled = false;

  const texLoader = new THREE.TextureLoader();
  const [earthTexture, lightsTexture] = await Promise.all([
    texLoader.loadAsync('/textures/earth.jpg'),
    texLoader.loadAsync('/textures/earth_lights.webp').catch(() => null), // optional
  ]);
  earthTexture.colorSpace = THREE.SRGBColorSpace;
  earthTexture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  if (lightsTexture) lightsTexture.colorSpace = THREE.SRGBColorSpace;

  /** Per-preset world (Earth/sky/lights are scale-dependent). */
  const worlds = new Map();
  async function getWorld(presetName) {
    if (!worlds.has(presetName)) {
      const preset = PRESETS[presetName];
      const root = new THREE.Group();
      const earth = createEarth(preset.kmPerUnit, earthTexture, lightsTexture);
      const earthLabel = label('Earth', 'label-earth');
      earthLabel.position.set(0, earth.radius * 1.25, 0);
      earth.group.add(earthLabel);
      const sky = await createSky(preset.skyRadius);
      const sunMoon = createSunMoon(preset.kmPerUnit);
      root.add(earth.group, sky.group, sunMoon.group);
      worlds.set(presetName, { preset, root, earth, sky, sunMoon });
    }
    return worlds.get(presetName);
  }

  // ---- Surface photos (projected onto the globe) ----
  const photoCache = new Map(); // url -> Promise<{ texture, disk }>
  const PHOTO_CACHE_MAX = 5;
  let photoEnabled = true;
  let photoTween = null;

  function loadSurfacePhoto(url) {
    if (photoCache.has(url)) {
      const p = photoCache.get(url);
      photoCache.delete(url); // refresh LRU order
      photoCache.set(url, p);
      return p;
    }
    const p = (async () => {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      await img.decode();
      const disk = measureDisk(img);
      if (!disk) throw new Error('No Earth disk found in photo');
      const texture = new THREE.Texture(img);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      texture.needsUpdate = true;
      return { texture, disk };
    })();
    p.catch(() => photoCache.delete(url));
    photoCache.set(url, p);
    while (photoCache.size > PHOTO_CACHE_MAX) {
      const oldest = photoCache.keys().next().value;
      const old = photoCache.get(oldest);
      photoCache.delete(oldest);
      old.then(({ texture }) => {
        if (!current || current.surfacePhoto !== texture) texture.dispose();
      }).catch(() => {});
    }
    return p;
  }

  function fadePhoto(earth, to, duration = 0.6) {
    if (photoTween) photoTween.kill();
    photoTween = gsap.to(earth.photoUniforms.photoBlend, { value: to, duration, ease: 'power1.out' });
  }

  async function applySurfacePhoto(w, obs, satPos) {
    const sp = obs.extras.surfacePhoto;
    if (!sp) {
      w.earth.clearPhoto();
      return;
    }
    try {
      const { texture, disk } = await loadSurfacePhoto(sp.url);
      if (!current || current.obs !== obs) return; // a newer observation took over
      const had = w.earth.photoUniforms.photoTex.value !== null;
      w.earth.setPhoto(texture, satPos, disk);
      current.surfacePhoto = texture;
      current.photoDisk = disk;
      if (photoEnabled) fadePhoto(w.earth, 1, had ? 0.25 : 0.6);
    } catch (err) {
      console.warn('Surface photo unavailable', err);
      w.earth.clearPhoto();
    }
  }

  const satCache = new Map(); // `${missionId}:${preset}` -> satellite
  const ringTexture = makeRingTexture(); // surface markers
  let world = null;
  let current = null; // { obs, mission, sat, pointing, visual, poses, diagnostics }
  let dynamic = new THREE.Group(); // per-observation objects
  scene.add(dynamic);
  let anim = null;
  let labelsOn = true;

  function setLabels(on) {
    labelsOn = on;
    labelRenderer.domElement.style.opacity = on ? '1' : '0';
  }

  function setEarthVisible(v) {
    if (world) world.earth.group.visible = v;
  }

  /** Cone, markers and the sky target ring; hidden in the instrument's view. */
  function setAnnotations(on) {
    if (!current) return;
    for (const o of current.annotations) o.visible = on;
    if (world) world.sky.setTargetVisible(on);
  }

  function computePoses(satPos, dir, lookTarget, preset, earthRadius, fovEnd) {
    const up = Math.abs(dir.y) > 0.98 ? new THREE.Vector3(0, 0, -1) : UP;
    const d = satPos.length();
    const sHat = satPos.clone().normalize();
    const side = new THREE.Vector3().crossVectors(sHat, UP);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    side.normalize();
    const fov = 40;
    let overview;
    if (preset.overview === 'earth') {
      // Beside Earth, looking past it; the line to the spacecraft leaves the frame.
      const dist = earthRadius * 7;
      overview = {
        position: side.clone().multiplyScalar(0.9).addScaledVector(UP, 0.28).addScaledVector(sHat, 0.35).normalize().multiplyScalar(dist),
        target: sHat.clone().multiplyScalar(earthRadius * 1.2),
        fov,
      };
    } else {
      const center = satPos.clone().multiplyScalar(preset.overviewCenter);
      const extent = Math.max(d * 0.5 + preset.modelSize * 2, earthRadius * 1.4);
      const dist = (extent / Math.tan(((fov / 2) * Math.PI) / 180)) * 1.15;
      overview = {
        position: center.clone().add(side.clone().multiplyScalar(0.82).addScaledVector(UP, 0.32).addScaledVector(sHat, -0.12).normalize().multiplyScalar(dist)),
        target: center,
        fov,
      };
    }
    const camUp = new THREE.Vector3().crossVectors(new THREE.Vector3().crossVectors(dir, up), dir).normalize();
    const chase = {
      position: satPos.clone().addScaledVector(dir, -preset.modelSize * 2.4).addScaledVector(camUp, preset.modelSize * 0.55),
      target: lookTarget.clone(),
      fov: 40,
    };
    const pov = {
      position: satPos.clone().addScaledVector(dir, preset.modelSize * 0.6),
      target: lookTarget.clone(),
      fov: fovEnd,
    };
    overview.up = up.clone();
    chase.up = up.clone();
    pov.up = up.clone();
    return { overview, chase, pov, up };
  }

  /**
   * The cinematic shot list.
   *  Spacecraft: establishing orbit around the model → over its shoulder toward
   *              the target → zoom through the instrument.
   *  Observer:   Earth from space centred on the location → descend to it →
   *              tilt up from the ground to the sky → naked-eye view → telescope.
   * `explore` keeps the wide context view for Free look.
   */
  function buildShots(poses, { satPos, dir, lookTarget, preset, earthRadius, observer, sunDir, noPointing, earthIntro }) {
    const explore = poses.overview;
    const tail = (poses.wide ? [poses.wide, poses.pov] : [poses.pov]).map((p) => ({ ...p }));

    if (observer) {
      const R = earthRadius;
      const n = satPos.clone().normalize(); // local vertical
      const east = new THREE.Vector3().crossVectors(UP, n);
      if (east.lengthSq() < 1e-6) east.set(1, 0, 0);
      east.normalize();
      const north = new THREE.Vector3().crossVectors(n, east).normalize();
      const ground = n.clone().multiplyScalar(R);
      const overview = {
        position: n.clone().multiplyScalar(R * 3.4).addScaledVector(east, R * 0.9).addScaledVector(north, -R * 0.6),
        target: ground.clone(),
        fov: 38,
        up: north.clone(),
        track: true,
      };
      // stop ~7,000 km up: frames the region while the 2k Earth textures stay sharp
      const descend = {
        position: n.clone().multiplyScalar(R * 2.1).addScaledVector(north, -R * 0.25),
        target: ground.clone(),
        fov: 34,
        up: north.clone(),
        track: true,
        arc: { center: new THREE.Vector3() }, // swoop around the globe while descending
        duration: 3.2,
        ease: 'power2.inOut',
      };
      const eye = n.clone().multiplyScalar(R * 1.003);
      // keep the horizon level (local vertical up) unless the target is near the zenith
      const vUp = Math.abs(dir.dot(n)) > 0.985 ? north.clone() : n.clone();
      const tilt = { position: eye.clone(), target: lookTarget.clone(), fov: 60, up: vUp.clone(), duration: 2.8, ease: 'power2.inOut', hideEarthIfBelow: true, hideAnnotations: true };
      const stages = tail.map((p, i) => ({
        ...p,
        position: eye.clone(),
        up: vUp.clone(),
        duration: i === tail.length - 1 ? 2.8 : 2.2,
        ease: i === tail.length - 1 ? 'power3.inOut' : 'power2.inOut',
      }));
      return { ...poses, overview, explore, shots: [descend, tilt, ...stages], pov: stages[stages.length - 1], up: north };
    }

    // spacecraft: orbit the model, then swing over its shoulder toward the target
    const r = preset.modelSize * 2.8;
    const endDir = poses.chase.position.clone().sub(satPos).normalize();
    const axis = poses.up.clone().projectOnPlane(endDir).normalize();
    const startDir = endDir.clone().applyAxisAngle(axis.lengthSq() > 0 ? axis : UP, -1.9).normalize();
    const overview = { position: satPos.clone().addScaledVector(startDir, r * 1.45), target: satPos.clone(), fov: 34, up: poses.up.clone(), track: true };
    // never start the orbit inside the Earth
    const minR = earthRadius * 1.02;
    if (overview.position.length() < minR) overview.position.setLength(minR + preset.modelSize);
    const orbit = {
      position: satPos.clone().addScaledVector(endDir, r),
      target: satPos.clone(),
      fov: 34,
      up: poses.up.clone(),
      track: true,
      arc: { center: satPos.clone() },
      duration: 3.8,
      ease: 'sine.inOut',
    };
    const chase = { ...poses.chase, duration: 2.4, ease: 'power2.inOut' };
    tail[0].fadeModel = true;
    tail.forEach((p, i) => (p.duration = i === tail.length - 1 ? 2.6 : 2.4));
    // no instrument direction to follow (e.g. live position): end orbiting the model
    const craftShots = noPointing ? [orbit] : [orbit, chase, ...tail];
    const last = craftShots[craftShots.length - 1];
    if (!earthIntro) return { ...poses, overview, explore, shots: craftShots, pov: last };

    // Earth intro: the whole globe (biased to its sunlit side), a slow drift
    // toward the spacecraft's side, then descend along an arc to the model.
    const R = earthRadius;
    const sHat = satPos.clone().normalize();
    const side = new THREE.Vector3().crossVectors(sHat, UP);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    side.normalize();
    const sun = sunDir ? sunDir.clone().normalize() : new THREE.Vector3();
    const origin = new THREE.Vector3();
    const earthWide = {
      position: sHat.clone().multiplyScalar(0.5).addScaledVector(side, 0.9).addScaledVector(sun, 0.6).addScaledVector(UP, 0.25).normalize().multiplyScalar(R * 3.6),
      target: origin.clone(),
      fov: 38,
      up: UP.clone(),
      track: true,
    };
    if (satPos.length() > R * 20) {
      // Far out (L2): pull away from Earth while looking back at it, until the
      // spacecraft comes into frame with Earth, now a dot, beside it.
      const depart = {
        position: sHat.clone().addScaledVector(side, 0.1).addScaledVector(UP, 0.1).normalize().multiplyScalar(R * 30),
        target: origin.clone(),
        fov: 34,
        up: UP.clone(),
        track: true,
        arc: { center: origin },
        duration: 3,
        ease: 'power2.in',
      };
      const arrive = {
        position: satPos.clone().addScaledVector(sHat, r * 1.35).addScaledVector(side, r * 0.2).addScaledVector(UP, r * 0.2),
        target: satPos.clone(),
        fov: 34,
        up: UP.clone(),
        duration: 3.6,
        ease: 'power2.out',
      };
      return { ...poses, overview: earthWide, explore: arrive, shots: [depart, arrive, ...craftShots], pov: last };
    }
    const earthDrift = {
      position: sHat.clone().multiplyScalar(0.85).addScaledVector(side, 0.45).addScaledVector(sun, 0.2).addScaledVector(UP, 0.15).normalize().multiplyScalar(R * 2.3),
      target: satPos.clone().multiplyScalar(0.5),
      fov: 36,
      up: UP.clone(),
      track: true,
      arc: { center: origin },
      duration: 3.6,
      ease: 'sine.inOut',
    };
    // the arc keeps the camera above the surface the whole way down
    const approach = { ...overview, up: poses.up.clone(), arc: { center: origin }, duration: 3.4, ease: 'power2.inOut' };
    return { ...poses, overview: earthWide, explore, shots: [earthDrift, approach, ...craftShots], pov: last };
  }

  /** Mission-defined zoom: [wide FOV, final FOV] in degrees, celestial north up. */
  function addZoomStages(poses, obs) {
    const [wideFov, finalFov] = obs.extras.zoomFovs;
    const { ra, dec } = obs.pointing;
    const north = ra === undefined ? poses.up.clone() : j2000ToThree(skyPatchBasis(ra, dec, 0).up);
    const image = (obs.extras.skyLayers || []).find((l) => l.kind === 'image');
    const up = image ? j2000ToThree(skyPatchBasis(image.ra, image.dec, image.rotationDeg).up) : north;
    const wide = { ...poses.pov, fov: wideFov, up: up.clone() };
    const pov = { ...poses.pov, fov: finalFov, up: up.clone() };
    return { ...poses, wide, pov };
  }

  /** Vertical FOV that fits a whole sky picture in the frame, with a margin. */
  function pictureFov(image) {
    const wDeg = (image.width * image.arcsecPerPx) / 3600;
    const hDeg = (image.height * image.arcsecPerPx) / 3600;
    return Math.max(hDeg, wDeg / (camera.aspect || 1.6)) * 1.12;
  }

  /**
   * With registered sky layers, end on the picture: zoom in two stages (survey
   * patch, then the picture filling the frame), rolled to the picture's own up.
   */
  function addSkyStages(poses, layers) {
    const image = layers.find((l) => l.kind === 'image');
    const survey = layers.find((l) => l.kind === 'survey');
    if (!image && !survey) return poses;
    if (!image) {
      // Survey only (e.g. an archive observation): zoom to the instrument field, north up.
      const north = j2000ToThree(skyPatchBasis(survey.ra, survey.dec, 0).up);
      const surveyFov = (survey.width * survey.arcsecPerPx) / 3600;
      const wide = { ...poses.pov, fov: surveyFov * 0.7, up: north.clone() };
      const pov = { ...poses.pov, fov: poses.pov.fov * 1.5, up: north.clone() };
      return { ...poses, wide, pov };
    }
    const fitFov = pictureFov(image);
    const imageUp = j2000ToThree(skyPatchBasis(image.ra, image.dec, image.rotationDeg).up);
    const wide = {
      position: poses.pov.position.clone(),
      target: poses.pov.target.clone(),
      fov: survey ? ((survey.width * survey.arcsecPerPx) / 3600) * 0.7 : Math.min(30, fitFov * 6),
      up: imageUp.clone(),
    };
    const pov = { ...poses.pov, fov: fitFov, up: imageUp.clone() };
    return { ...poses, wide, pov };
  }

  function useWorld(w) {
    if (world === w) return;
    if (world) {
      scene.remove(world.root);
      // CSS2D elements of detached objects would otherwise linger on screen.
      world.root.traverse((o) => o.isCSS2DObject && o.element.remove());
    }
    world = w;
    scene.add(w.root);
    camera.near = w.preset.near;
    camera.far = w.preset.far;
    camera.updateProjectionMatrix();
  }

  /** Looking down on the whole orbit ring with Earth in the middle. */
  function orbitViewPose(track, satPos, R, kmPerUnit) {
    const a = j2000ToThree(track.positions[0]);
    const b = j2000ToThree(track.positions[Math.min(24, track.positions.length - 1)]);
    const n = a.clone().cross(b).normalize(); // orbit pole
    if (n.y < 0) n.negate();
    const sHat = satPos.clone().normalize();
    const position = n.multiplyScalar(0.75).addScaledVector(sHat, 0.65).normalize().multiplyScalar(R * 4.8);
    const up = Math.abs(position.clone().normalize().y) > 0.95 ? new THREE.Vector3(0, 0, -1) : UP.clone();
    return { position, target: new THREE.Vector3(), fov: 40, up };
  }

  /** Start a fresh per-observation group; cached satellites are detached, not disposed. */
  function resetDynamic() {
    // CSS2D labels only clean up after themselves when removed directly, so
    // take their elements off the page here or they stay stuck on screen.
    for (const s of satCache.values()) {
      dynamic.remove(s.pivot);
      s.pivot.traverse((o) => o.isCSS2DObject && o.element.remove());
    }
    scene.remove(dynamic);
    dynamic.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) [].concat(o.material).forEach((m) => m.dispose());
      if (o.isCSS2DObject) o.element.remove();
    });
    dynamic = new THREE.Group();
    scene.add(dynamic);
  }

  /** Remove the Earth-fixed markers and tracks of the previous observation. */
  function clearMarkers(earth) {
    earth.fixed.children.filter((c) => c.userData.marker).forEach((c) => {
      earth.fixed.remove(c);
      c.traverse((o) => o.isCSS2DObject && o.element.remove());
    });
  }

  /**
   * Render an observation. Returns diagnostics for the UI.
   * @param {import('../missions/types.js').Observation} obs
   * @param {import('../missions/types.js').Mission} mission
   */
  async function show(obs, mission) {
    stageToken++;
    const w = await getWorld(obs.extras.scale);
    idle = null;
    leaveSkyOnly();
    useWorld(w);
    const { preset, earth, sky, sunMoon } = w;

    // Earth rotation and lighting. Drop the previous photo only when the new
    // observation has none (otherwise it is swapped in place once loaded).
    if (!obs.extras.surfacePhoto) earth.clearPhoto();
    earth.setGmst(gmstRad(obs.timestamp));
    const sunDir = sunMoon.update(obs.extras.sun, obs.extras.moon);
    if (sunDir) earth.setSunDir(sunDir);
    earth.setPhotoOccluder(
      obs.extras.moon ? j2000ToThree(obs.extras.moon).multiplyScalar(1 / preset.kmPerUnit) : null,
      1737.4 / preset.kmPerUnit, // the shader feathers 2–15% beyond the limb
    );
    // the screen-sized glow would blanket a telescope view of the Sun itself
    sky.setSun(sunDir, { glow: !obs.extras.hideSunGlow });

    // Satellite (missions without a spacecraft, e.g. an observer on Earth, get an empty pivot)
    const model = mission.model || { url: null, forward: [0, 0, 1], up: [0, 1, 0], none: true };
    const key = `${mission.id}:${obs.extras.scale}`;
    if (!satCache.has(key)) {
      satCache.set(key, await createSatellite(model, preset.modelSize, obs.extras.satelliteName));
    }
    const sat = satCache.get(key);
    const satPos = j2000ToThree(obs.satellitePosition).multiplyScalar(1 / preset.kmPerUnit);
    const pointing = resolvePointing(obs, model);
    sat.pivot.position.copy(satPos);
    sat.pivot.quaternion.copy(pointing.modelQuat);
    sat.setOpacity(1);
    sat.nameLabel.element.textContent = `${obs.extras.satelliteName}${sat.isPlaceholder ? ' (placeholder model)' : ''}`;
    sat.nameLabel.visible = !model.none; // the observer is labelled by its surface marker

    resetDynamic();
    dynamic.add(sat.pivot);

    const visual = createPointingVisual({
      satPos,
      dir: pointing.dir,
      earthRadius: earth.radius,
      fovDeg: obs.extras.fovDeg,
      skyRadius: preset.skyRadius,
      fromSurface: !!model.none,
    });
    dynamic.add(visual.group);
    const noPointing = !!obs.extras.noPointing; // the real pointing is unknown (live position)
    visual.group.visible = !noPointing;
    sky.setTarget(visual.kind === 'line' && !noPointing ? pointing.dir : null, obs.extras.target);

    // Photo-center marker (Earth-fixed) when the mission knows it
    clearMarkers(earth);
    const annotations = noPointing ? [] : [visual.group];
    // The orbit around the moment (inertial, so it is drawn in space, not on Earth)
    const track = obs.extras.orbitTrack;
    if (track) {
      const ring = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(track.positions.map((p) => j2000ToThree(p).multiplyScalar(1 / preset.kmPerUnit))),
        new THREE.LineBasicMaterial({ color: 0x7fa8ff, transparent: true, opacity: 0.45, depthWrite: false }),
      );
      ring.frustumCulled = false;
      ring.renderOrder = 4;
      dynamic.add(ring);
      annotations.push(ring);
    }
    // Earth-fixed markers: the photo's centre, or the observer's location
    const markers = [];
    if (obs.extras.centroid) markers.push({ ...obs.extras.centroid, label: 'Photo center' });
    if (obs.extras.surfaceMarker) markers.push(obs.extras.surfaceMarker);
    for (const m of markers) {
      const p = earth.localPoint(m.lat, m.lon, 1.004);
      // constant on-screen size, like a map pin, at any camera distance
      const ring = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: ringTexture, sizeAttenuation: false, transparent: true, depthWrite: false }),
      );
      ring.scale.setScalar(0.045);
      ring.position.copy(p);
      ring.userData.marker = true;
      ring.renderOrder = 7;
      ring.add(label(m.label, 'label-centroid'));
      earth.fixed.add(ring);
      annotations.push(ring);
    }

    // Ground track (Earth-fixed lat/lon points), drawn on the turning globe
    if (obs.extras.groundTrack) {
      const gt = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(obs.extras.groundTrack.map(([lat, lon]) => earth.localPoint(lat, lon, 1.003))),
        new THREE.LineBasicMaterial({ color: 0xffc45c, transparent: true, opacity: 0.75, depthWrite: false }),
      );
      gt.userData.marker = true;
      gt.renderOrder = 6;
      earth.fixed.add(gt);
      annotations.push(gt);
    }

    const layersLoaded = sky.setLayers(obs.extras.skyLayers || []);
    sky.setBodies(obs.extras.skyBodies || []);
    sky.setMarkers(obs.extras.skyMarkers || []);
    let poses = computePoses(satPos, pointing.dir, visual.lookTarget, preset, earth.radius, obs.extras.fovDeg);
    if (obs.extras.zoomFovs) poses = addZoomStages(poses, obs);
    else if (obs.extras.skyLayers) poses = addSkyStages(poses, obs.extras.skyLayers);
    // keep the chase camera above the ground (observers stand on Earth)
    const minR = earth.radius * 1.02;
    if (poses.chase.position.length() < minR) {
      poses.chase.position.add(satPos.clone().normalize().multiplyScalar(minR - poses.chase.position.length() + preset.modelSize));
    }
    poses = buildShots(poses, { satPos, dir: pointing.dir, lookTarget: visual.lookTarget, preset, earthRadius: earth.radius, observer: !!model.none, sunDir, noPointing, earthIntro: obs.extras.earthIntro ?? preset.earthIntro });
    // The revealed photo is drawn with object-fit: contain. On a portrait screen it
    // fills the width, so the instrument view must span the photo's field across
    // the width too, or the 3D view and the photo won't line up.
    const photoFit = !obs.extras.revealMode && !obs.extras.zoomFovs && !obs.extras.skyLayers;
    const picture = !obs.extras.zoomFovs && (obs.extras.skyLayers || []).find((l) => l.kind === 'image');
    const finalFov = photoFit ? obs.extras.fovDeg : poses.pov.fov;
    const fitPov = picture ? () => pictureFov(picture) : () => containFov(finalFov);
    poses.pov.fov = fitPov();
    if (track) poses.orbitView = orbitViewPose(track, satPos, earth.radius, preset.kmPerUnit);
    camera.up.copy(poses.up);
    controls.target.copy(poses.overview.target);

    current = {
      obs,
      mission,
      sat,
      pointing,
      visual,
      poses,
      annotations,
      diagnostics: pointingDiagnostics(obs, pointing.dirJ2000),
      modelSizeKm: preset.modelSize * preset.kmPerUnit, // drawn size of the (enlarged) model
      surfacePhoto: null,
      photoDisk: null,
      fitPov, // the final view's FOV for the current frame
      satPos: satPos.clone(),
      scrubLine: null,
      layersLoaded, // Promise<{ kind, ok }[]>
    };
    // Don't block on the photo: Blue Marble shows first, the photo fades in.
    applySurfacePhoto(w, obs, satPos);
    return current;
  }

  function stopAnim() {
    if (anim) {
      anim.kill();
      anim = null;
    }
  }

  // Telescope zoom: in the instrument view, the wheel (or pinch) changes the
  // field of view within the mission's range.
  let atPov = false;
  const SKY_ZOOM = { minFovDeg: 4, maxFovDeg: 100 }; // sky-only view
  const keepLabels = () => !!(current && current.obs.extras.keepLabels);
  renderer.domElement.addEventListener(
    'wheel',
    (e) => {
      const t = skyOnly ? SKY_ZOOM : current && current.obs.extras.telescope;
      if ((!atPov && !skyOnly) || !t) return;
      e.preventDefault();
      const f = camera.fov * Math.exp(e.deltaY * 0.0015);
      camera.fov = THREE.MathUtils.clamp(f, t.minFovDeg, t.maxFovDeg);
      camera.updateProjectionMatrix();
    },
    { passive: false },
  );

  // Two-finger pinch does the same on touch screens (spread = zoom in).
  const touches = new Map(); // pointerId -> { x, y }
  let pinch = null; // { dist, fov } at the start of the gesture
  const spread = () => {
    const [a, b] = [...touches.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const el = renderer.domElement;
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 2) pinch = { dist: spread(), fov: camera.fov };
  });
  el.addEventListener('pointermove', (e) => {
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const t = skyOnly ? SKY_ZOOM : current && current.obs.extras.telescope;
    if (!pinch || touches.size !== 2 || (!atPov && !skyOnly) || !t) return;
    const d = spread();
    if (d < 1) return;
    camera.fov = THREE.MathUtils.clamp(pinch.fov * (pinch.dist / d), t.minFovDeg, t.maxFovDeg);
    camera.updateProjectionMatrix();
  });
  const lift = (e) => {
    touches.delete(e.pointerId);
    if (touches.size < 2) pinch = null;
  };
  el.addEventListener('pointerup', lift);
  el.addEventListener('pointercancel', lift);

  function goTo(name) {
    if (!current) return;
    stopAnim();
    const pose = current.poses[name];
    applyPose(camera, pose);
    controls.target.copy(pose.target);
    // the instrument looks out from the spacecraft, so the model is hidden there
    // (unless the spacecraft itself is the subject, as in the live view)
    const hidden = name === 'pov' && current.poses.shots.some((p) => p.fadeModel);
    current.sat.setOpacity(hidden ? 0 : 1);
    setLabels(name !== 'pov' || keepLabels());
    setAnnotations(name !== 'pov');
    setEarthVisible(!(name === 'pov' && current.obs.extras.belowHorizon));
    controls.enabled = name !== 'pov';
    atPov = name === 'pov';
  }

  /** Play the shot list from the establishing shot. Resolves when the camera arrives. */
  async function flyIn({ reducedMotion = false } = {}) {
    if (!current) return;
    stopAnim();
    controls.enabled = false;
    atPov = false;
    setEarthVisible(true);
    setLabels(true);
    setAnnotations(true);
    const { overview, shots } = current.poses;
    const start = currentPose(camera, controls.target);
    const shotScale = overview.position.distanceTo(overview.target) || 1;
    const startFar = start.position.distanceTo(overview.position) > shotScale * 0.2;
    const poses = startFar
      ? [start, { ...overview, duration: 1.4, ease: 'power2.inOut' }, ...shots]
      : [overview, ...shots];
    const fadeSeg = poses.findIndex((p) => p.fadeModel) - 1; // segment that ends on that shot
    // target below the observer's horizon: from the tilt-up on, show it as if Earth were transparent
    const hideEarthSeg = current.obs.extras.belowHorizon ? poses.findIndex((p) => p.hideEarthIfBelow) - 1 : -1;
    const sat = current.sat;
    anim = animatePoses(camera, poses, [], {
      reducedMotion,
      onProgress(seg, t) {
        if (hideEarthSeg >= 0 && seg >= hideEarthSeg && t > 0.5) setEarthVisible(false);
        // sight lines and markers belong to the wide shots, not the instrument views
        if (poses[seg + 1] && poses[seg + 1].hideAnnotations && t > 0.6) setAnnotations(false);
        if (seg === fadeSeg) {
          sat.setOpacity(1 - THREE.MathUtils.smoothstep(t, 0.45, 0.85));
          if (t > 0.6 && labelsOn) {
            if (!keepLabels()) setLabels(false);
            setAnnotations(false);
          }
        }
      },
    });
    const flight = anim;
    await flight.promise;
    if (anim !== flight) return; // interrupted: something else has the camera now
    anim = null;
    atPov = true;
    setAnnotations(false);
  }

  // ---------- Orbit scrubber and live position ----------
  const EARTH_R_KM = 6378.137;
  const blockedFrom = (posKm, dirJ2000) => !!raySphere(posKm, dirJ2000, EARTH_R_KM);

  /**
   * Move the spacecraft (and turn Earth) without rebuilding the scene.
   * With `follow`, the final close-up moves with it; Free look stays put.
   */
  function setCraftPosition(posKm, time, { follow = false } = {}) {
    if (!current || !world) return null;
    const p = j2000ToThree(posKm).multiplyScalar(1 / world.preset.kmPerUnit);
    if (follow && atPov) followCraft(camera, controls.target, current.sat.pivot.position, p);
    current.sat.pivot.position.copy(p);
    if (time) world.earth.setGmst(gmstRad(time));
    return p;
  }

  /**
   * Put Hubble `minutes` from the exposure along its orbit. The sight line to
   * the target is redrawn, ending on Earth (red) when Earth is in the way.
   * @returns {{ blocked: boolean, altKm: number } | null}
   */
  function setOrbitOffset(minutes) {
    const tr = current && current.obs.extras.orbitTrack;
    if (!tr || !world) return null;
    const i = THREE.MathUtils.clamp(Math.round((minutes - tr.startMin) / tr.stepMin), 0, tr.positions.length - 1);
    const posKm = tr.positions[i];
    const p = setCraftPosition(posKm, new Date(current.obs.timestamp.getTime() + minutes * 60000));
    const dirJ = current.pointing.dirJ2000;
    const blocked = blockedFrom(posKm, dirJ);
    if (!current.scrubLine) {
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
        new THREE.LineBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false }),
      );
      line.frustumCulled = false;
      line.renderOrder = 5;
      dynamic.add(line);
      current.annotations.push(line);
      current.scrubLine = line;
    }
    const line = current.scrubLine;
    const end = blocked
      ? j2000ToThree(raySphere(posKm, dirJ, EARTH_R_KM)).multiplyScalar(1 / world.preset.kmPerUnit)
      : p.clone().addScaledVector(current.pointing.dir, world.preset.skyRadius * 0.9);
    line.geometry.setFromPoints([p, end]);
    line.material.color.set(blocked ? 0xef6b5b : 0xffc45c);
    const moved = minutes !== 0;
    line.visible = moved;
    current.visual.group.visible = !moved && !current.obs.extras.noPointing;
    if (!moved) {
      current.sat.pivot.position.copy(current.satPos);
      world.earth.setGmst(gmstRad(current.obs.timestamp));
    }
    return { blocked, altKm: Math.hypot(...posKm) - EARTH_R_KM };
  }

  /** For each orbit-track point: can Hubble see the target from there? */
  function orbitVisibility() {
    const tr = current && current.obs.extras.orbitTrack;
    if (!tr) return null;
    return tr.positions.map((p) => !blockedFrom(p, current.pointing.dirJ2000));
  }

  // ---------- Tap to pick a point on the sky ----------
  let tapCallback = null;
  let tapStart = null;
  const raycaster = new THREE.Raycaster();
  el.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary) {
      if (tapStart) tapStart.multi = true; // a pinch, not a tap
      return;
    }
    tapStart = { x: e.clientX, y: e.clientY, t: performance.now(), multi: false };
  });
  el.addEventListener('pointerup', (e) => {
    const t = tapStart;
    tapStart = null;
    if (!e.isPrimary || !t || t.multi || !tapCallback || anim) return;
    if (Math.hypot(e.clientX - t.x, e.clientY - t.y) > 8 || performance.now() - t.t > 600) return; // a drag
    const r = el.getBoundingClientRect();
    raycaster.setFromCamera(
      new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1),
      camera,
    );
    const ray = raycaster.ray;
    const earthHit =
      !!world && world.earth.group.visible && ray.intersectsSphere(new THREE.Sphere(new THREE.Vector3(), world.earth.radius));
    tapCallback({
      dirJ2000: threeToJ2000(ray.direction.clone().normalize()),
      earth: earthHit,
      degPerPx: camera.fov / (r.height - insets.top - insets.bottom),
    });
  });

  // Rings on the sky (a picked object, a quiz guess, the answer) and a dashed arc.
  const skyMarks = new Map(); // kind -> sprite
  let skyArcLine = null;
  const MARK_COLORS = { pick: 0xffc45c, guess: 0x7fd7ff, truth: 0xffc45c };
  function markSky(kind, dirJ2000) {
    let m = skyMarks.get(kind);
    if (!dirJ2000) {
      if (m && m.parent) m.parent.remove(m);
      return;
    }
    if (!world) return;
    if (!m) {
      m = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: ringTexture,
          color: MARK_COLORS[kind] || 0xffffff,
          sizeAttenuation: false,
          depthTest: false,
          depthWrite: false,
          transparent: true,
        }),
      );
      m.scale.setScalar(kind === 'pick' ? 0.05 : 0.06);
      m.renderOrder = 9;
      skyMarks.set(kind, m);
    }
    m.position.copy(j2000ToThree(dirJ2000)).normalize().multiplyScalar(world.sky.radius * 0.97);
    world.sky.group.add(m);
  }
  function skyArc(aJ2000, bJ2000) {
    if (skyArcLine) {
      if (skyArcLine.parent) skyArcLine.parent.remove(skyArcLine);
      skyArcLine.geometry.dispose();
      skyArcLine = null;
    }
    if (!aJ2000 || !bJ2000 || !world) return;
    const a = j2000ToThree(aJ2000).normalize();
    const b = j2000ToThree(bJ2000).normalize();
    const angle = a.angleTo(b);
    const axis = new THREE.Vector3().crossVectors(a, b);
    if (axis.lengthSq() < 1e-12) return;
    axis.normalize();
    const pts = [];
    for (let i = 0; i <= 96; i++) {
      pts.push(a.clone().applyAxisAngle(axis, (angle * i) / 96).multiplyScalar(world.sky.radius * 0.96));
    }
    const r = world.sky.radius;
    skyArcLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineDashedMaterial({ color: 0xffc45c, dashSize: r * 0.012, gapSize: r * 0.008, depthTest: false, depthWrite: false, transparent: true }),
    );
    skyArcLine.computeLineDistances();
    skyArcLine.frustumCulled = false;
    skyArcLine.renderOrder = 8;
    world.sky.group.add(skyArcLine);
  }

  // ---------- Nothing selected: Earth as it is lit right now, slowly turning ----------
  let idle = null; // { azimuth: radians from the Sun's side, still: boolean, t0: ms }
  let stageToken = 0; // whichever of show / showSkyOnly / showIdle was asked for last wins
  async function showIdle({ still = false } = {}) {
    if (idle) return;
    const token = ++stageToken;
    const w = await getWorld('LEO');
    if (token !== stageToken) return;
    stopAnim();
    leaveSkyOnly();
    useWorld(w);
    current = null;
    resetDynamic();
    clearMarkers(w.earth);
    w.earth.clearPhoto();
    w.earth.group.visible = true;
    w.sky.setLayers([]);
    w.sky.setBodies([]);
    w.sky.setMarkers([]);
    w.sky.setTarget(null);
    const now = new Date();
    const sunDir = w.sunMoon.update(sunPositionKm(now));
    w.earth.setGmst(gmstRad(now));
    w.earth.setSunDir(sunDir);
    w.sky.setSun(sunDir);
    setLabels(false);
    controls.enabled = false;
    atPov = false;
    idle = { azimuth: Math.atan2(sunDir.x, sunDir.z), still, t0: performance.now() };
  }
  /** Swing between the two edges of the day side; Earth sits right of centre, beside the text. */
  function idleCamera() {
    const R = world.earth.radius;
    const t = idle.still ? 0 : (performance.now() - idle.t0) / 1000;
    const az = idle.azimuth + 1.2 * Math.sin(0.8 + t * 0.03);
    const dist = R * 3.6;
    camera.position.set(Math.sin(az), 0.3, Math.cos(az)).normalize().multiplyScalar(dist);
    const right = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az));
    camera.fov = 38;
    const halfWidth = Math.tan((camera.fov * Math.PI) / 360) * dist * camera.aspect;
    camera.up.copy(UP);
    camera.lookAt(right.multiplyScalar(-halfWidth * 0.45));
    camera.updateProjectionMatrix();
  }

  // ---------- Sky-only view (the quiz): stand at Earth's centre and look around ----------
  let skyOnly = false;
  function lookFromCenter(dirThree) {
    camera.position.set(0, 0, 0);
    controls.target.copy(dirThree).normalize().multiplyScalar(0.01);
    camera.lookAt(controls.target);
  }
  async function showSkyOnly() {
    stageToken++;
    const w = await getWorld('LEO');
    idle = null;
    useWorld(w);
    stopAnim();
    current = null;
    resetDynamic();
    w.earth.group.visible = false;
    w.sunMoon.update(); // no Moon left over from a planet view
    w.sky.setLayers([]);
    w.sky.setBodies([]);
    w.sky.setMarkers([]);
    w.sky.setTarget(null);
    w.sky.setSun(null);
    for (const k of skyMarks.keys()) markSky(k, null);
    skyArc(null, null);
    skyOnly = true;
    atPov = false;
    setLabels(true);
    camera.up.set(0, 1, 0);
    camera.fov = 70;
    camera.updateProjectionMatrix();
    lookFromCenter(new THREE.Vector3(0, 0, -1));
    controls.enableZoom = false;
    controls.enablePan = false;
    controls.rotateSpeed = -0.35; // drag the sky, not the camera
    controls.enabled = true;
  }
  function leaveSkyOnly() {
    for (const k of skyMarks.keys()) markSky(k, null);
    skyArc(null, null);
    if (!skyOnly) return;
    skyOnly = false;
    controls.enableZoom = true;
    controls.enablePan = true;
    controls.rotateSpeed = 1;
    if (world) world.earth.group.visible = true;
  }
  /** Sky-only view: turn to a direction (and field of view) smoothly. */
  function aimAt(dirJ2000, fovDeg = camera.fov, duration = 1.2) {
    if (!skyOnly) return Promise.resolve();
    const from = controls.target.clone().normalize();
    const to = j2000ToThree(dirJ2000).normalize();
    const f0 = camera.fov;
    const k = { t: 0 };
    return new Promise((resolve) => {
      gsap.to(k, {
        t: 1,
        duration,
        ease: 'power2.inOut',
        onUpdate: () => {
          lookFromCenter(from.clone().lerp(to, k.t));
          camera.fov = f0 + (fovDeg - f0) * k.t;
          camera.updateProjectionMatrix();
        },
        onComplete: () => {
          controls.update();
          resolve();
        },
      });
    });
  }

  // Render loop. Most of the time the view is still (someone is looking at a
  // picture), so a frame is drawn only when something changed: the camera moved,
  // an animation runs, a file finished loading, or the app asked for something.
  // Twice a second regardless, in case a change was missed.
  const IDLE_FRAME_MS = 1000 / 31; // the start screen's Earth turns slowly
  const drawn = { at: -Infinity, position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), projection: new THREE.Matrix4() };
  let awakeUntil = 0;
  function wake(ms = 0) {
    awakeUntil = Math.max(awakeUntil, performance.now() + ms);
  }
  THREE.DefaultLoadingManager.onProgress = () => wake(1000); // (a model is unpacked after its file arrives)
  function needsFrame(now) {
    if (now - drawn.at > 500 || drawn.at < awakeUntil) return true;
    if (idle) return now - drawn.at >= IDLE_FRAME_MS && !idle.still;
    return (
      !drawn.position.equals(camera.position) ||
      !drawn.quaternion.equals(camera.quaternion) ||
      !drawn.projection.equals(camera.projectionMatrix) ||
      gsap.globalTimeline.getChildren().some((t) => t.isActive())
    );
  }
  function frame() {
    if (controls.enabled) controls.update();
    const now = performance.now();
    if (!needsFrame(now)) return;
    if (idle) idleCamera();
    drawn.at = now;
    drawn.position.copy(camera.position);
    drawn.quaternion.copy(camera.quaternion);
    drawn.projection.copy(camera.projectionMatrix);
    if (world) {
      world.sky.update(camera);
      world.earth.syncAtmosphere();
    }
    renderer.render(scene, camera);
    labelRenderer.render(scene, camera);
    keepLabelsOnScreen();
  }

  // A label whose anchor is on screen but whose text runs past the left or
  // right edge (narrow phones) is nudged back inside. Widths are cached per
  // text, so this doesn't force a layout every frame.
  const labelWidths = new WeakMap(); // element -> { text, w }
  const TRANSLATE_RE = /translate\(([-\d.e]+)px,\s*([-\d.e]+)px\)/;
  function keepLabelsOnScreen() {
    const W = labelRenderer.domElement.clientWidth;
    for (const el of labelRenderer.domElement.children) {
      if (el.style.display === 'none') continue;
      const m = TRANSLATE_RE.exec(el.style.transform);
      if (!m) continue;
      const x = Number(m[1]);
      if (x < 0 || x > W) continue; // anchor off screen: leave it
      let c = labelWidths.get(el);
      if (!c || c.text !== el.textContent) {
        c = { text: el.textContent, w: el.offsetWidth };
        labelWidths.set(el, c);
      }
      const margin = 6;
      const left = x - c.w / 2;
      const right = x + c.w / 2;
      const dx = left < margin ? margin - left : right > W - margin ? W - margin - right : 0;
      if (dx) el.style.transform += ` translateX(${dx.toFixed(1)}px)`;
    }
  }
  renderer.setAnimationLoop(frame);

  // Panels (the details card, sliders) cover part of the stage. The camera frames
  // what is left; the scene simply runs on underneath the panels.
  const insets = { top: 0, right: 0, bottom: 0 }; // px
  let insetGoal = { ...insets };
  let insetTween = null;
  function frameStage() {
    const { clientWidth: w, clientHeight: h } = container;
    if (!w || !h) return;
    const fw = Math.max(w * 0.4, w - insets.right);
    const fh = Math.max(h * 0.3, h - insets.top - insets.bottom);
    camera.aspect = fw / fh;
    if (fw < w || fh < h) camera.setViewOffset(fw, fh, 0, -insets.top, w, h);
    else camera.clearViewOffset();
    if (current) {
      // keep the whole picture in the frame, and any zoom the user has added
      const before = current.poses.pov.fov;
      current.poses.pov.fov = current.fitPov();
      if (atPov && !anim) camera.fov *= current.poses.pov.fov / before;
    }
    camera.updateProjectionMatrix();
    wake();
  }
  /**
   * @param {{ top: number, right: number, bottom: number }} next  covered strips, in px
   * @param {{ duration?: number, onChange?: (i: { top: number, right: number, bottom: number }) => void }} [opts]
   */
  function setInsets(next, { duration = 0.7, onChange } = {}) {
    const same = Object.keys(insetGoal).every((k) => next[k] === insetGoal[k]);
    if (same && (duration || !insetTween)) return;
    insetGoal = { ...next };
    if (insetTween) insetTween.kill();
    insetTween = null;
    const apply = () => {
      frameStage();
      onChange && onChange(insets);
    };
    if (!duration) {
      Object.assign(insets, next);
      apply();
      return;
    }
    insetTween = gsap.to(insets, { ...next, duration, ease: 'power2.inOut', onUpdate: apply, onComplete: () => (insetTween = null) });
  }

  function resize() {
    const { clientWidth: w, clientHeight: h } = container;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    labelRenderer.setSize(w, h);
    frameStage();
  }
  new ResizeObserver(resize).observe(container);
  resize();

  const api = {
    show,
    goTo,
    setOrbitOffset,
    orbitVisibility,
    setCraftPosition,
    onTap(cb) {
      tapCallback = cb;
    },
    markSky,
    skyArc,
    showSkyOnly,
    showIdle,
    aimAt,
    get skyOnly() {
      return skyOnly;
    },
    flyIn,
    setInsets,
    stopAnim,
    setConstellations(v) {
      for (const w of worlds.values()) w.sky.setConstellations(v);
    },
    /** Put the observation's comparison picture left of a divider (or take it away). */
    compareSky(on) {
      const c = current && current.obs.extras.comparison;
      return world && c ? world.sky.compareWith(on ? c.layer : null) : Promise.resolve(false);
    },
    setDivider(split) {
      if (world) world.sky.setDivider(split);
    },
    /** Debug alignment: opacity of registered pictures over the survey. */
    setSkyImageOpacity(k) {
      for (const w of worlds.values()) w.sky.setImageOpacity(k);
    },
    /** Show/hide the photo projected on the globe. */
    setSurfacePhoto(on) {
      photoEnabled = on;
      if (world && current && current.surfacePhoto) fadePhoto(world.earth, on ? 1 : 0, 0.4);
    },
    /** Warm the cache (e.g. neighbours on the day slider). */
    prefetchSurfacePhoto(url) {
      return url ? loadSurfacePhoto(url).then(() => {}, () => {}) : Promise.resolve();
    },
    get current() {
      return current;
    },
  };
  // whatever the app asks for may change the picture
  for (const [name, { value }] of Object.entries(Object.getOwnPropertyDescriptors(api))) {
    if (typeof value !== 'function') continue;
    api[name] = (...args) => {
      const result = value(...args);
      wake();
      if (result instanceof Promise) result.then(() => wake(), () => {});
      return result;
    };
  }
  return api;
}
