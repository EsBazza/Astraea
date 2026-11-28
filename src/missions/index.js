// Mission registry. Adding a mission = adding a folder and one line here.
import dscovr from './dscovr/index.js';
import hubble from './hubble/index.js';

/** @type {import('./types.js').Mission[]} */
export const MISSIONS = [dscovr, hubble];

export function getMission(id) {
  return MISSIONS.find((m) => m.id === id) || MISSIONS[0];
}
