// Mission registry. Adding a mission = adding a folder and one line here.
import dscovr from './dscovr/index.js';
import hubble from './hubble/index.js';
import webb from './webb/index.js';
import hubbleArchive from './hubble-archive/index.js';
import planets from './planets/index.js';
import live from './live/index.js';
import quiz from './quiz/index.js';

/** @type {import('./types.js').Mission[]} */
export const MISSIONS = [dscovr, hubble, webb, hubbleArchive, planets, live, quiz];

export function getMission(id) {
  return MISSIONS.find((m) => m.id === id) || MISSIONS[0];
}
