// Sunlight (direction from the observation) and the Moon at its true position/size.
import * as THREE from 'three';
import { j2000ToThree } from '../math/frames.js';
import { label } from './sky.js';

const MOON_RADIUS_KM = 1737.4;

export function createSunMoon(kmPerUnit) {
  const group = new THREE.Group();
  group.name = 'sunMoon';

  const sunLight = new THREE.DirectionalLight(0xffffff, 3.2);
  sunLight.position.set(1, 0, 0);
  group.add(sunLight);
  group.add(sunLight.target);

  const ambient = new THREE.AmbientLight(0x8899bb, 0.06);
  group.add(ambient);

  const moon = new THREE.Mesh(
    new THREE.SphereGeometry(MOON_RADIUS_KM / kmPerUnit, 48, 24),
    // The Moon's albedo is ~0.12 (darker than worn asphalt); next to sunlit
    // Earth in EPIC photos it looks dark grey-brown.
    new THREE.MeshStandardMaterial({ color: 0x4a443d, roughness: 1, metalness: 0, envMapIntensity: 0 }),
  );
  moon.visible = false;
  const moonLabel = label('Moon', 'label-moon');
  moon.add(moonLabel);
  group.add(moon);

  return {
    group,
    /**
     * @param {number[]|undefined} sunKm  J2000 km
     * @param {number[]|undefined} moonKm J2000 km
     * @returns {THREE.Vector3|null} unit Sun direction in Three space
     */
    update(sunKm, moonKm) {
      let sunDir = null;
      if (sunKm) {
        sunDir = j2000ToThree(sunKm).normalize();
        sunLight.position.copy(sunDir).multiplyScalar(1000);
        sunLight.target.position.set(0, 0, 0);
      }
      if (moonKm) {
        moon.position.copy(j2000ToThree(moonKm).multiplyScalar(1 / kmPerUnit));
        moon.visible = true;
        moonLabel.visible = true;
      } else {
        moon.visible = false;
        moonLabel.visible = false;
      }
      return sunDir;
    },
  };
}
