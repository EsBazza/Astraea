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
  // v2 additions (kept only if their ESA page has registration and the title matches)
  { id: 'pillarsvis', title: 'Pillars of Creation (visible)', esaId: 'heic1501a', resolveName: 'M16', years: [2014, 2014] },
  { id: 'carina', title: 'Star birth in the Carina Nebula', esaId: 'heic0707a', resolveName: 'NGC 3372', years: [2005, 2006] },
  { id: 'cone', title: 'Cone Nebula', esaId: 'heic0206c', resolveName: 'Cone Nebula', years: [2002, 2002] },
  { id: 'ngc602', title: 'NGC 602 in the Small Magellanic Cloud', esaId: 'heic0702a', resolveName: 'NGC 602', years: [2004, 2004] },
  { id: 'tapestry', title: 'Tapestry of Blazing Starbirth', esaId: 'heic2007a', resolveName: 'NGC 2014', years: [2017, 2020] },
  { id: 'triangulum', title: 'Triangulum Galaxy panorama', esaId: 'heic1901a', resolveName: 'M33', years: [2017, 2018] },
  { id: 'lagoon28', title: 'Lagoon Nebula (28th anniversary)', esaId: 'heic1808a', resolveName: 'M8', years: [2018, 2018] },
  { id: 'tarantulaclose', title: 'Close-up of the Tarantula', esaId: 'heic1105a', resolveName: '30 Doradus', years: [2009, 2011] },
  // v3 additions: famous releases (kept only if their ESA page has registration)
  { id: 'hudf', title: 'Hubble Ultra Deep Field', esaId: 'heic0406a', resolveName: 'HUDF', years: [2003, 2004] },
  { id: 'xdf', title: 'Hubble eXtreme Deep Field', esaId: 'heic1214a', resolveName: 'HUDF', years: [2002, 2012] },
  { id: 'catseye', title: "Cat's Eye Nebula", esaId: 'heic0414a', resolveName: 'NGC 6543', years: [2002, 2004] },
  { id: 'helix', title: 'Helix Nebula', esaId: 'opo0432d', resolveName: 'NGC 7293', years: [2002, 2003] },
  { id: 'bubble', title: 'Bubble Nebula', esaId: 'heic1608a', resolveName: 'NGC 7635', years: [2015, 2016] },
  { id: 'hourglass', title: 'Hourglass Nebula', esaId: 'opo9607a', resolveName: 'MyCn 18', years: [1995, 1996] },
  { id: 'westerlund2', title: 'Westerlund 2 (25th anniversary)', esaId: 'heic1509a', resolveName: 'Westerlund 2', years: [2014, 2014] },
  { id: 'monkeyhead', title: 'Monkey Head Nebula (24th anniversary)', esaId: 'heic1406a', resolveName: 'NGC 2174', years: [2014, 2014] },
  { id: 'southerncrab', title: 'Southern Crab Nebula (29th anniversary)', esaId: 'heic1907a', resolveName: 'Hen 2-104', years: [2019, 2019] },
  { id: 'arp273', title: 'Arp 273, a rose made of galaxies', esaId: 'heic1107a', resolveName: 'Arp 273', years: [2010, 2010] },
  { id: 'stephan', title: "Stephan's Quintet", esaId: 'heic0910i', resolveName: "Stephan's Quintet", years: [2009, 2009] },
  { id: 'centaurusa', title: 'Centaurus A', esaId: 'heic1110a', resolveName: 'NGC 5128', years: [2010, 2011] },
  { id: 'm101', title: 'Pinwheel Galaxy M101', esaId: 'heic0602a', resolveName: 'M101', years: [1994, 2003] },
  { id: 'ngc1300', title: 'Barred spiral galaxy NGC 1300', esaId: 'opo0501a', resolveName: 'NGC 1300', years: [2004, 2004] },
  { id: 'hoag', title: "Hoag's Object", esaId: 'opo0221a', resolveName: "Hoag's Object", years: [2001, 2001] },
  { id: 'v838', title: 'Light echo of V838 Monocerotis', esaId: 'heic0503a', resolveName: 'V838 Mon', years: [2004, 2004] },
  { id: 'redrectangle', title: 'Red Rectangle', esaId: 'heic0408a', resolveName: 'Red Rectangle', years: [1999, 2002] },
  { id: 'veil', title: 'Veil Nebula', esaId: 'heic1520a', resolveName: 'NGC 6960', years: [2015, 2015] },
  { id: 'abell370', title: 'Galaxy cluster Abell 370', esaId: 'heic1816a', resolveName: 'Abell 370', years: [2018, 2018] },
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

// Same helper the server uses (api/_esa.js). The registration refers to the
// 1280 px "screen" rendition.
export { esaUrls } from '../../../api/_esa.js';
