// Curated Hubble gallery. Pictures come from ESA/Hubble (esahubble.org, CC BY 4.0
// with mandatory credit), which publishes each picture's astrometric registration:
// reference pixel, plate scale and rotation. scripts/resolve-esa.mjs reads those
// into registration.js, so pictures can be placed exactly on the sky.
//
// `years`: the window in which the picture's data was taken; the observation
// time is the earliest HST science image of the field within it (MAST).

/** @type {{id:string,title:string,esaId:string,resolveName:string,years:[number,number],note?:string}[]} */
export const CURATED = [
  { id: 'pillars', title: 'Pillars of Creation (infrared)', esaId: 'heic1501b', resolveName: 'M16', years: [2014, 2014] },
  { id: 'orion', title: 'Orion Nebula', esaId: 'heic0601a', resolveName: 'M42', years: [2004, 2005] },
  { id: 'crab', title: 'Crab Nebula', esaId: 'heic0515a', resolveName: 'M1', years: [1999, 2000] },
  { id: 'sombrero', title: 'Sombrero Galaxy', esaId: 'opo0328a', resolveName: 'M104', years: [2003, 2003] },
  { id: 'whirlpool', title: 'Whirlpool Galaxy', esaId: 'heic0506a', resolveName: 'M51', years: [2005, 2005] },
  { id: 'uvudf', title: 'Ultra Deep Field in ultraviolet', esaId: 'heic1411a', resolveName: 'HUDF', years: [2012, 2013] },
  { id: 'mystic', title: 'Mystic Mountain, Carina Nebula', esaId: 'heic1007a', resolveName: 'HH 901', years: [2010, 2010] },
  { id: 'twinjet', title: 'Twin Jet Nebula', esaId: 'heic1518a', resolveName: 'M2-9', years: [1997, 2015], note: 'M2-9' },
  { id: 'ring', title: 'Ring Nebula', esaId: 'heic1310a', resolveName: 'M57', years: [2011, 2012] },
  { id: 'butterfly', title: 'Butterfly Nebula', esaId: 'heic0910h', resolveName: 'NGC 6302', years: [2009, 2009], note: 'NGC 6302' },
  { id: 'horsehead', title: 'Horsehead Nebula (infrared)', esaId: 'heic1307a', resolveName: 'Horsehead Nebula', years: [2012, 2012] },
  { id: 'ngc3982', title: 'NGC 3982, a pinwheel of star birth', esaId: 'opo1036a', resolveName: 'NGC 3982', years: [2009, 2010] },
  { id: 'antennae', title: 'Antennae Galaxies', esaId: 'heic0615a', resolveName: 'NGC 4038', years: [2004, 2005] },
  { id: 'lagoon', title: 'Heart of the Lagoon Nebula', esaId: 'heic1015a', resolveName: 'M8', years: [2004, 2010] },
  { id: 'tarantula', title: 'Tarantula Nebula', esaId: 'heic1206a', resolveName: '30 Doradus', years: [2009, 2011] },
  { id: 'm82', title: 'Starburst Galaxy M82', esaId: 'heic0604a', resolveName: 'M82', years: [2006, 2006] },
  { id: 'andromeda', title: 'Andromeda Galaxy panorama', esaId: 'heic1502a', resolveName: 'M31', years: [2010, 2013] },
];

import { REGISTRATION } from './registration.js';

/**
 * Curated targets merged with their registration. ra/dec are the picture's
 * reference position (degrees, J2000), so the sight line hits the picture's
 * reference pixel exactly.
 */
export const TARGETS = CURATED.filter((t) => REGISTRATION[t.id]).map((t) => ({
  ...t,
  ...REGISTRATION[t.id],
}));

export function esaUrls(esaId) {
  const cdn = 'https://cdn.esahubble.org/archives/images';
  return {
    thumb: `${cdn}/thumb300y/${esaId}.jpg`,
    screen: `${cdn}/screen/${esaId}.jpg`, // 1280 px; the registration refers to this rendition
    large: `${cdn}/large/${esaId}.jpg`,
    page: `https://esahubble.org/images/${esaId}/`,
  };
}
