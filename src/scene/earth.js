// Earth: textured, Earth-fixed sphere rotated about +Y by GMST, plus a thin
// atmosphere rim. Children of `fixed` live in Earth-fixed coordinates.
import * as THREE from 'three';
import { j2000ToThree, latLonToJ2000 } from '../math/frames.js';

export const EARTH_RADIUS_KM = 6371;

const atmosphereVS = `#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vNormalW; varying vec3 vPosW;
void main() {
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vPosW = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
  #include <logdepthbuf_vertex>
}`;
const atmosphereFS = `#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 sunDir; varying vec3 vNormalW; varying vec3 vPosW;
void main() {
  #include <logdepthbuf_fragment>
  vec3 v = normalize(cameraPosition - vPosW);
  float rim = pow(1.0 - abs(dot(vNormalW, v)), 3.0);
  float day = smoothstep(-0.25, 0.4, dot(vNormalW, sunDir));
  vec3 c = vec3(0.35, 0.62, 1.0) * rim * (0.08 + 1.1 * day);
  gl_FragColor = vec4(c, 1.0);
}`;

/**
 * @param {number} kmPerUnit
 * @param {THREE.Texture} texture
 */
export function createEarth(kmPerUnit, texture) {
  const radius = EARTH_RADIUS_KM / kmPerUnit;
  const group = new THREE.Group();
  group.name = 'earth';

  const fixed = new THREE.Group(); // rotates with the Earth
  group.add(fixed);

  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 128, 64),
    new THREE.MeshPhongMaterial({ map: texture, shininess: 6, specular: new THREE.Color(0x1a2433) }),
  );
  fixed.add(mesh);

  const atmoUniforms = { sunDir: { value: new THREE.Vector3(1, 0, 0) } };
  const atmosphere = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 1.018, 96, 48),
    new THREE.ShaderMaterial({
      uniforms: atmoUniforms,
      vertexShader: atmosphereVS,
      fragmentShader: atmosphereFS,
      side: THREE.FrontSide,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    }),
  );
  group.add(atmosphere);

  return {
    group,
    fixed,
    mesh,
    radius,
    /** @param {number} gmst radians */
    setGmst(gmst) {
      fixed.rotation.set(0, gmst, 0);
    },
    setSunDir(dirThree) {
      atmoUniforms.sunDir.value.copy(dirThree).normalize();
    },
    /** Earth-fixed (local) position for a lat/lon, slightly above the surface. */
    localPoint(lat, lon, lift = 1.002) {
      return j2000ToThree(latLonToJ2000(lat, lon, 0)).multiplyScalar(radius * lift);
    },
  };
}
