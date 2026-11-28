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
uniform vec3 sunDir; uniform float strength; varying vec3 vNormalW; varying vec3 vPosW;
void main() {
  #include <logdepthbuf_fragment>
  vec3 v = normalize(cameraPosition - vPosW);
  float rim = pow(1.0 - abs(dot(vNormalW, v)), 3.0);
  float day = smoothstep(-0.25, 0.4, dot(vNormalW, sunDir));
  vec3 c = vec3(0.35, 0.62, 1.0) * rim * (0.08 + 1.1 * day) * strength;
  gl_FragColor = vec4(c, 1.0);
}`;

/**
 * @param {number} kmPerUnit
 * @param {THREE.Texture} texture
 */
export function createEarth(kmPerUnit, texture, lightsTexture = null) {
  const radius = EARTH_RADIUS_KM / kmPerUnit;
  const group = new THREE.Group();
  group.name = 'earth';

  const fixed = new THREE.Group(); // rotates with the Earth
  group.add(fixed);

  // Surface photo projection: a real full-disk photo (e.g. EPIC) is projected
  // back onto the globe from the camera position it was taken from. Mirrors
  // photoTangent() in math/frames.js. The photo already contains sunlight, so
  // it replaces the lit color (no double shading), fading out toward the limb.
  const photo = {
    photoTex: { value: null },
    photoView: { value: new THREE.Matrix4() },
    photoCenter: { value: new THREE.Vector2(0.5, 0.5) },
    photoScale: { value: new THREE.Vector2(1, 1) },
    photoCamPos: { value: new THREE.Vector3() },
    photoBlend: { value: 0 },
    // City lights on the night side (emissive, fades across the terminator)
    lightsTex: { value: lightsTexture || null },
    lightsOn: { value: lightsTexture ? 1 : 0 },
    sunDirWorld: { value: new THREE.Vector3(1, 0, 0) },
    // A body between the camera and Earth in the photo (the Moon during a
    // transit): those photo pixels show the body, not Earth, so skip them.
    photoOccluder: { value: new THREE.Vector4(0, 0, 0, 0) },
  };
  const material = new THREE.MeshPhongMaterial({ map: texture, shininess: 6, specular: new THREE.Color(0x1a2433) });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, photo);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPhotoWorld;\nvarying vec3 vPhotoNormal;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvPhotoWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvPhotoNormal = normalize(mat3(modelMatrix) * objectNormal);',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D photoTex; uniform mat4 photoView; uniform vec2 photoCenter; uniform vec2 photoScale;
uniform vec3 photoCamPos; uniform float photoBlend;
uniform sampler2D lightsTex; uniform float lightsOn; uniform vec3 sunDirWorld; uniform vec4 photoOccluder;
varying vec3 vPhotoWorld; varying vec3 vPhotoNormal;`,
      )
      .replace(
        '#include <opaque_fragment>',
        `if (lightsOn > 0.0) {
  float night = smoothstep(0.08, -0.12, dot(normalize(vPhotoNormal), sunDirWorld));
  vec3 city = texture2D(lightsTex, vMapUv).rgb;
  outgoingLight += city * vec3(1.0, 0.82, 0.55) * 1.6 * night * lightsOn;
}
if (photoBlend > 0.0) {
  vec4 pv = photoView * vec4(vPhotoWorld, 1.0);
  if (pv.z < 0.0) {
    vec2 uv = photoCenter + (pv.xy / -pv.z) * photoScale;
    float facing = dot(normalize(vPhotoNormal), normalize(photoCamPos - vPhotoWorld));
    float w = smoothstep(0.0, 0.08, facing);
    if (photoOccluder.w > 0.0) {
      vec3 d = vPhotoWorld - photoCamPos;
      float L = length(d);
      vec3 dir = d / L;
      vec3 oc = photoCamPos - photoOccluder.xyz;
      float b = dot(oc, dir);
      float disc = b * b - (dot(oc, oc) - photoOccluder.w * photoOccluder.w);
      // closest approach of the line of sight to the body's centre, if the body
      // lies between the camera and this surface point
      if (b < 0.0 && -b < L) {
        float dmin = sqrt(max(0.0, dot(oc, oc) - b * b));
        // soft edge outside the limb covers the photo's blurred, JPEG-ragged lunar
        // edge (plus the small offset between the photo's and the model's Moon)
        w *= smoothstep(photoOccluder.w * 1.02, photoOccluder.w * 1.15, dmin);
      }
    }
    if (w > 0.0 && uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {
      outgoingLight = mix(outgoingLight, texture2D(photoTex, uv).rgb, w * photoBlend);
    }
  }
}
#include <opaque_fragment>`,
      );
  };
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 128, 64), material);
  fixed.add(mesh);

  // The real photo already shows the atmosphere's haze at the limb, so the
  // synthetic glow is toned down while a photo is applied (see photoBlend).
  const atmoUniforms = { sunDir: { value: new THREE.Vector3(1, 0, 0) }, strength: { value: 1 } };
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
      photo.sunDirWorld.value.copy(dirThree).normalize();
    },
    /**
     * Project a full-disk photo taken from `camPos` (scene units, looking at
     * Earth's center, north-up) onto the globe.
     * @param {THREE.Texture} tex
     * @param {THREE.Vector3} camPos
     * @param {{cx:number, cy:number, r:number}} disk measured disk (fractions, from top-left)
     */
    setPhoto(tex, camPos, disk) {
      const cam = new THREE.PerspectiveCamera();
      cam.up.set(0, 1, 0);
      cam.position.copy(camPos);
      cam.lookAt(0, 0, 0);
      cam.updateMatrixWorld(true);
      photo.photoView.value.copy(cam.matrixWorldInverse);
      photo.photoCamPos.value.copy(camPos);
      const tanLimb = Math.tan(Math.asin(radius / camPos.length()));
      const aspect = tex.image ? tex.image.width / tex.image.height : 1;
      photo.photoScale.value.set(disk.r / tanLimb, (disk.r * aspect) / tanLimb);
      photo.photoCenter.value.set(disk.cx, 1 - disk.cy); // texture v runs bottom-up
      photo.photoTex.value = tex;
    },
    /** @param {THREE.Vector3|null} center scene units  @param {number} r scene units */
    setPhotoOccluder(center, r) {
      if (center) photo.photoOccluder.value.set(center.x, center.y, center.z, r);
      else photo.photoOccluder.value.set(0, 0, 0, 0);
    },
    clearPhoto() {
      photo.photoBlend.value = 0;
      photo.photoTex.value = null;
    },
    photoUniforms: photo,
    /** call each frame: glow fades as the photo fades in */
    syncAtmosphere() {
      atmoUniforms.strength.value = 1 - 0.75 * photo.photoBlend.value;
    },
    /** Earth-fixed (local) position for a lat/lon, slightly above the surface. */
    localPoint(lat, lon, lift = 1.002) {
      return j2000ToThree(latLonToJ2000(lat, lon, 0)).multiplyScalar(radius * lift);
    },
  };
}
