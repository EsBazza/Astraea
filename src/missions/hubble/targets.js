// Curated Hubble gallery. Pictures come from ESA/Hubble (esahubble.org, CC BY 4.0
// with mandatory credit), which publishes each picture's astrometric registration:
// reference pixel, plate scale and rotation. scripts/resolve-esa.mjs reads those
// into registration.js, so pictures can be placed exactly on the sky.
//
// `years`: the window in which the picture's data was taken; the observation
// time is the earliest HST science image of the field within it (MAST).

/** @type {{id:string,title:string,esaId:string,years:[number,number]}[]} */
export const CURATED = [
  { id: 'pillars', title: 'Pillars of Creation (infrared)', esaId: 'heic1501b', years: [2014, 2014] },
  { id: 'orion', title: 'Orion Nebula', esaId: 'heic0601a', years: [2004, 2005] },
  { id: 'crab', title: 'Crab Nebula', esaId: 'heic0515a', years: [1999, 2000] },
  { id: 'sombrero', title: 'Sombrero Galaxy', esaId: 'opo0328a', years: [2003, 2003] },
  { id: 'whirlpool', title: 'Whirlpool Galaxy', esaId: 'heic0506a', years: [2005, 2005] },
  { id: 'uvudf', title: 'Ultra Deep Field in ultraviolet', esaId: 'heic1411a', years: [2012, 2013] },
  { id: 'mystic', title: 'Mystic Mountain, Carina Nebula', esaId: 'heic1007a', years: [2010, 2010] },
  { id: 'twinjet', title: 'Twin Jet Nebula', esaId: 'heic1518a', years: [1997, 2015] },
  { id: 'ring', title: 'Ring Nebula', esaId: 'heic1310a', years: [2011, 2012] },
  { id: 'butterfly', title: 'Butterfly Nebula', esaId: 'heic0910h', years: [2009, 2009] },
  { id: 'horsehead', title: 'Horsehead Nebula (infrared)', esaId: 'heic1307a', years: [2012, 2012] },
  { id: 'ngc3982', title: 'NGC 3982, a pinwheel of star birth', esaId: 'opo1036a', years: [2009, 2010] },
  { id: 'antennae', title: 'Antennae Galaxies', esaId: 'heic0615a', years: [2004, 2005] },
  { id: 'lagoon', title: 'Heart of the Lagoon Nebula', esaId: 'heic1015a', years: [2004, 2010] },
  { id: 'tarantula', title: 'Tarantula Nebula', esaId: 'heic1206a', years: [2009, 2011] },
  { id: 'm82', title: 'Starburst Galaxy M82', esaId: 'heic0604a', years: [2006, 2006] },
  { id: 'andromeda', title: 'Andromeda Galaxy panorama', esaId: 'heic1502a', years: [2010, 2013] },
  // v2 additions (kept only if their ESA page has registration and the title matches)
  { id: 'pillarsvis', title: 'Pillars of Creation (visible)', esaId: 'heic1501a', years: [2014, 2014] },
  { id: 'carina', title: 'Star birth in the Carina Nebula', esaId: 'heic0707a', years: [2005, 2006] },
  { id: 'cone', title: 'Cone Nebula', esaId: 'heic0206c', years: [2002, 2002] },
  { id: 'ngc602', title: 'NGC 602 in the Small Magellanic Cloud', esaId: 'heic0702a', years: [2004, 2004] },
  { id: 'tapestry', title: 'Tapestry of Blazing Starbirth', esaId: 'heic2007a', years: [2017, 2020] },
  { id: 'triangulum', title: 'Triangulum Galaxy panorama', esaId: 'heic1901a', years: [2017, 2018] },
  { id: 'lagoon28', title: 'Lagoon Nebula (28th anniversary)', esaId: 'heic1808a', years: [2018, 2018] },
  { id: 'tarantulaclose', title: 'Close-up of the Tarantula', esaId: 'heic1105a', years: [2009, 2011] },
  // v3 additions: famous releases (kept only if their ESA page has registration)
  { id: 'hudf', title: 'Hubble Ultra Deep Field', esaId: 'heic0406a', years: [2003, 2004] },
  { id: 'xdf', title: 'Hubble eXtreme Deep Field', esaId: 'heic1214a', years: [2002, 2012] },
  { id: 'catseye', title: "Cat's Eye Nebula", esaId: 'heic0414a', years: [2002, 2004] },
  { id: 'helix', title: 'Helix Nebula', esaId: 'opo0432d', years: [2002, 2003] },
  { id: 'bubble', title: 'Bubble Nebula', esaId: 'heic1608a', years: [2015, 2016] },
  { id: 'hourglass', title: 'Hourglass Nebula', esaId: 'opo9607a', years: [1995, 1996] },
  { id: 'westerlund2', title: 'Westerlund 2 (25th anniversary)', esaId: 'heic1509a', years: [2014, 2014] },
  { id: 'monkeyhead', title: 'Monkey Head Nebula (24th anniversary)', esaId: 'heic1406a', years: [2014, 2014] },
  { id: 'southerncrab', title: 'Southern Crab Nebula (29th anniversary)', esaId: 'heic1907a', years: [2019, 2019] },
  { id: 'arp273', title: 'Arp 273, a rose made of galaxies', esaId: 'heic1107a', years: [2010, 2010] },
  { id: 'stephan', title: "Stephan's Quintet", esaId: 'heic0910i', years: [2009, 2009] },
  { id: 'centaurusa', title: 'Centaurus A', esaId: 'heic1110a', years: [2010, 2011] },
  { id: 'm101', title: 'Pinwheel Galaxy M101', esaId: 'heic0602a', years: [1994, 2003] },
  { id: 'ngc1300', title: 'Barred spiral galaxy NGC 1300', esaId: 'opo0501a', years: [2004, 2004] },
  { id: 'hoag', title: "Hoag's Object", esaId: 'opo0221a', years: [2001, 2001] },
  { id: 'v838', title: 'Light echo of V838 Monocerotis', esaId: 'heic0503a', years: [2004, 2004] },
  { id: 'redrectangle', title: 'Red Rectangle', esaId: 'heic0408a', years: [1999, 2002] },
  { id: 'veil', title: 'Veil Nebula', esaId: 'heic1520a', years: [2015, 2015] },
  { id: 'abell370', title: 'Galaxy cluster Abell 370', esaId: 'heic1816a', years: [2018, 2018] },
];

import { REGISTRATION } from './registration.js';

/** Curated targets merged with their registration (ra/dec: of the reference pixel). */
export const TARGETS = CURATED.filter((t) => REGISTRATION[t.id]).map((t) => ({
  ...t,
  ...REGISTRATION[t.id],
}));

// Same helper the server uses (api/_esa.js). The registration refers to the
// 1280 px "screen" rendition.
export { esaUrls } from '../../../api/_esa.js';
