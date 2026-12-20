// Curated Webb gallery. Pictures come from ESA/Webb (esawebb.org, CC BY 4.0 with
// mandatory credit), whose pages carry the same sky registration as ESA/Hubble's.
// scripts/resolve-webb.mjs reads it, finds each observation in MAST and asks JPL
// Horizons where Webb was at that moment.
//
// `hubbleId`: the curated Hubble picture of the same object, for the comparison.
// `programme`: the observing programme, where filters and dates can't tell it.
import { TARGETS as HUBBLE } from '../hubble/targets.js';
import DATA from './observations.json';

/** @type {{id:string,title:string,esaId:string,hubbleId?:string,programme?:number}[]} */
export const CURATED = [
  { id: 'pillars', title: 'Pillars of Creation', esaId: 'weic2216b', hubbleId: 'pillarsvis' },
  { id: 'cliffs', title: 'Cosmic Cliffs, Carina Nebula', esaId: 'weic2205a' },
  { id: 'deepfield', title: "Webb's First Deep Field", esaId: 'weic2209a' },
  { id: 'stephan', title: "Stephan's Quintet", esaId: 'weic2208a', hubbleId: 'stephan' },
  { id: 'southernring', title: 'Southern Ring Nebula', esaId: 'weic2207b' },
  { id: 'cartwheel', title: 'Cartwheel Galaxy', esaId: 'weic2211a' },
  { id: 'tarantula', title: 'Tarantula Nebula (mid-infrared)', esaId: 'weic2212b', hubbleId: 'tarantula' },
  { id: 'phantom', title: 'Phantom Galaxy M74', esaId: 'potm2208a' },
  { id: 'pillarsmiri', title: 'Pillars of Creation (mid-infrared)', esaId: 'weic2218a', hubbleId: 'pillars' },
  { id: 'l1527', title: 'Protostar L1527', esaId: 'weic2219a' },
  { id: 'ngc346', title: 'Star cluster NGC 346', esaId: 'weic2301a' },
  { id: 'pandora', title: "Pandora's Cluster", esaId: 'weic2305a', programme: 2561 },
  { id: 'wr124', title: 'Wolf-Rayet star WR 124', esaId: 'weic2307a' },
  { id: 'orionbar', title: 'Orion Bar', esaId: 'weic2315b', hubbleId: 'orion' },
  { id: 'rhooph', title: 'Rho Ophiuchi cloud', esaId: 'weic2316a' },
  { id: 'ring', title: 'Ring Nebula', esaId: 'weic2320b', hubbleId: 'ring' },
  { id: 'whirlpool', title: 'Whirlpool Galaxy', esaId: 'potm2308a', hubbleId: 'whirlpool' },
  { id: 'sgrc', title: 'Sagittarius C, near the galactic centre', esaId: 'weic2328a' },
  { id: 'casa', title: 'Cassiopeia A', esaId: 'weic2330e' },
  { id: 'ngc1300', title: 'Barred spiral galaxy NGC 1300', esaId: 'weic2403e', hubbleId: 'ngc1300' },
  { id: 'horsehead', title: 'Horsehead Nebula', esaId: 'weic2411a', hubbleId: 'horsehead' },
  { id: 'serpens', title: 'Serpens Nebula', esaId: 'weic2415a' },
  { id: 'crab', title: 'Crab Nebula', esaId: 'weic2417a', hubbleId: 'crab' },
  { id: 'penguin', title: 'The Penguin and the Egg, Arp 142', esaId: 'weic2420a' },
  { id: 'ngc602', title: 'Star cluster NGC 602', esaId: 'weic2425a', hubbleId: 'ngc602' },
  { id: 'sombrero', title: 'Sombrero Galaxy (mid-infrared)', esaId: 'weic2427a', hubbleId: 'sombrero', programme: 6565 },
  { id: 'hh49', title: 'Herbig-Haro 49/50', esaId: 'weic2506a' },
  { id: 'catspaw', title: "Cat's Paw Nebula", esaId: 'weic2513a' },
  { id: 'pismis24', title: 'Star cluster Pismis 24', esaId: 'weic2518a' },
  { id: 'hudf', title: 'Hubble Ultra Deep Field, seen by Webb', esaId: 'potm2507a', hubbleId: 'hudf' },
  { id: 'helix', title: 'Helix Nebula', esaId: 'weic2601a', hubbleId: 'helix' },
  { id: 'm82', title: 'Starburst Galaxy M82', esaId: 'weic2612b', hubbleId: 'm82' },
  { id: 'centaurusa', title: 'Centaurus A', esaId: 'weic2615b', hubbleId: 'centaurusa' },
];

/** Only pictures with a registration, an observation time and a position for it. */
export const TARGETS = CURATED.filter((t) => DATA.pictures[t.id]).map((t) => ({
  ...t,
  ...DATA.pictures[t.id],
  hubble: HUBBLE.find((h) => h.id === t.hubbleId) || null,
}));

export function webbUrls(esaId) {
  const cdn = 'https://cdn.esawebb.org/archives/images';
  return { thumb: `${cdn}/thumb300y/${esaId}.jpg`, screen: `${cdn}/screen/${esaId}.jpg`, page: `https://esawebb.org/images/${esaId}/` };
}
