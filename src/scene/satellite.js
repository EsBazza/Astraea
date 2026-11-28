// Spacecraft model: GLB (Draco) load, centering, oversize scaling, and a
// built-in placeholder when no model is available.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { label } from './sky.js';

const draco = new DRACOLoader().setDecoderPath('/draco/');
const loader = new GLTFLoader().setDRACOLoader(draco);
const cache = new Map(); // url -> Promise<THREE.Object3D>

function placeholder(forward) {
  // Box bus + two panels + an instrument tube along `forward`.
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0xc9b37a, metalness: 0.6, roughness: 0.4 });
  const panelMat = new THREE.MeshStandardMaterial({ color: 0x1d2c5a, metalness: 0.3, roughness: 0.5 });
  g.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), metal));
  const f = new THREE.Vector3(...forward).normalize();
  const side = new THREE.Vector3(0, 1, 0).cross(f);
  if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
  side.normalize();
  for (const s of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.04, 0.8), panelMat);
    p.position.copy(side).multiplyScalar(s * 1.4);
    p.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), side);
    g.add(p);
  }
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.6, 24), metal);
  tube.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), f);
  tube.position.copy(f).multiplyScalar(0.75);
  g.add(tube);
  return g;
}

async function loadRaw(url) {
  if (!cache.has(url)) {
    cache.set(
      url,
      loader.loadAsync(url).then((gltf) => gltf.scene).catch((err) => {
        cache.delete(url);
        throw err;
      }),
    );
  }
  return cache.get(url);
}

/**
 * Build a pivot whose local axes are the model's axes, centered, scaled so the
 * model's largest dimension equals `size` scene units.
 * @param {{url:string|null, forward:number[]}} model
 * @param {number} size
 * @param {string} name
 * @returns {Promise<{ pivot: THREE.Group, isPlaceholder: boolean, setOpacity(o:number):void }>}
 */
export async function createSatellite(model, size, name) {
  if (model.none) {
    // no spacecraft (observer on the ground): an empty pivot keeps the scene code uniform
    const pivot = new THREE.Group();
    pivot.name = 'observer';
    const nameLabel = label(name, 'label-sat');
    nameLabel.visible = false;
    pivot.add(nameLabel);
    return { pivot, isPlaceholder: false, nameLabel, setOpacity() {} };
  }
  let inner;
  let isPlaceholder = false;
  try {
    if (!model.url) throw new Error('no model');
    inner = (await loadRaw(model.url)).clone(true);
  } catch (err) {
    if (model.url) console.warn('Model failed to load, using placeholder', err);
    inner = placeholder(model.forward);
    isPlaceholder = true;
  }

  const box = new THREE.Box3().setFromObject(inner);
  const center = box.getCenter(new THREE.Vector3());
  const dims = box.getSize(new THREE.Vector3());
  const scale = size / Math.max(dims.x, dims.y, dims.z);
  inner.position.copy(center).multiplyScalar(-scale);
  inner.scale.multiplyScalar(scale);

  const pivot = new THREE.Group();
  pivot.name = 'satellite';
  pivot.add(inner);

  const nameLabel = label(name, 'label-sat');
  nameLabel.position.set(0, 0, 0);
  pivot.add(nameLabel);

  // Materials are cloned so fading one instance never affects another.
  const materials = [];
  inner.traverse((o) => {
    if (o.isMesh) {
      o.material = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone();
      for (const m of [].concat(o.material)) {
        m.userData.baseOpacity = m.opacity;
        m.userData.baseTransparent = m.transparent;
        materials.push(m);
      }
    }
  });

  return {
    pivot,
    isPlaceholder,
    nameLabel,
    setOpacity(o) {
      for (const m of materials) {
        m.transparent = o < 1 || m.userData.baseTransparent;
        m.opacity = m.userData.baseOpacity * o;
        m.depthWrite = o >= 1;
      }
      inner.visible = o > 0.001;
      nameLabel.visible = o > 0.5;
    },
  };
}
