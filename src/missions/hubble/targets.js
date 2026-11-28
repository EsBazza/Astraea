// Curated Hubble gallery. Each entry pairs a NASA Image and Video Library picture
// (nasaId) with sky coordinates (resolved once via MAST Mast.Name.Lookup, degrees,
// J2000) and the year window in which the image's data was taken. The exact
// observation time is looked up at runtime from MAST within that window.
//
// `composite: true` marks pictures that combine Hubble with other telescopes.

/** @type {{id:string,title:string,resolveName:string,ra:number,dec:number,years:[number,number],nasaId:string,composite?:boolean,note?:string}[]} */
export const TARGETS = [
  { id: 'pillars', title: 'Pillars of Creation (infrared)', resolveName: 'M16', ra: 274.7, dec: -13.8333, years: [2014, 2014], nasaId: 'GSFC_20171208_Archive_e000842' },
  { id: 'orion', title: 'Orion Nebula', resolveName: 'M42', ra: 83.8201, dec: -5.3876, years: [2004, 2005], nasaId: 'PIA01322', composite: true },
  { id: 'crab', title: 'Crab Nebula', resolveName: 'M1', ra: 83.6324, dec: 22.0174, years: [1999, 2000], nasaId: 'PIA03606' },
  { id: 'sombrero', title: 'Sombrero Galaxy', resolveName: 'M104', ra: 189.9976, dec: -11.6231, years: [2003, 2003], nasaId: 'PIA15226' },
  { id: 'whirlpool', title: 'Whirlpool Galaxy', resolveName: 'M51', ra: 202.4696, dec: 47.1953, years: [1995, 1999], nasaId: 'PIA04230' },
  { id: 'uvudf', title: 'Ultra Deep Field in ultraviolet', resolveName: 'HUDF', ra: 53.1625, dec: -27.7914, years: [2012, 2013], nasaId: 'GSFC_20171208_Archive_e001061' },
  { id: 'mystic', title: 'Mystic Mountain, Carina Nebula', resolveName: 'Mystic Mountain', ra: 161.2593, dec: -59.6999, years: [2010, 2010], nasaId: 'PIA15985' },
  { id: 'twinjet', title: 'Twin Jet Nebula', resolveName: 'M2-9', ra: 256.4069, dec: -10.1423, years: [1997, 2015], nasaId: 'GSFC_20171208_Archive_e000637', note: 'M2-9' },
  { id: 'ring', title: 'Ring Nebula', resolveName: 'M57', ra: 283.3962, dec: 33.0291, years: [2011, 2012], nasaId: 'GSFC_20171208_Archive_e001464', composite: true },
  { id: 'helix', title: 'Helix Nebula', resolveName: 'NGC 7293', ra: 337.4106, dec: -20.8372, years: [2002, 2002], nasaId: 'PIA03678', composite: true },
  { id: 'horsehead', title: 'Horsehead Nebula (infrared)', resolveName: 'Horsehead Nebula', ra: 85.2458, dec: -2.4583, years: [2012, 2012], nasaId: 'PIA16008' },
  { id: 'ngc3982', title: 'NGC 3982, a pinwheel of star birth', resolveName: 'NGC 3982', ra: 179.1171, dec: 55.1253, years: [2009, 2010], nasaId: 'GSFC_20171208_Archive_e001979' },
  { id: 'antennae', title: 'Antennae Galaxies', resolveName: 'NGC 4038', ra: 180.4708, dec: -18.8676, years: [2010, 2011], nasaId: 'GSFC_20171208_Archive_e001327' },
  { id: 'lagoon', title: 'Heart of the Lagoon Nebula', resolveName: 'M8', ra: 270.904, dec: -24.387, years: [2004, 2010], nasaId: 'GSFC_20171208_Archive_e001955' },
  { id: 'tarantula', title: 'Tarantula Nebula', resolveName: '30 Doradus', ra: 84.6766, dec: -69.1009, years: [2009, 2011], nasaId: 'PIA14415', composite: true },
  { id: 'etacar', title: 'Eta Carinae', resolveName: 'Eta Carinae', ra: 161.2648, dec: -59.6844, years: [1995, 1996], nasaId: 'PIA20294' },
  { id: 'andromeda', title: 'Andromeda Galaxy panorama', resolveName: 'M31', ra: 10.6847, dec: 41.2687, years: [2010, 2013], nasaId: 'GSFC_20171208_Archive_e000839' },
];

export function imageUrls(nasaId) {
  const base = `https://images-assets.nasa.gov/image/${encodeURIComponent(nasaId)}/${encodeURIComponent(nasaId)}`;
  // Not every item has a ~large rendition; ~orig always exists (and is < 1 MB here).
  return {
    thumb: `${base}~thumb.jpg`,
    large: `${base}~large.jpg`,
    orig: `${base}~orig.jpg`,
    candidates: [`${base}~large.jpg`, `${base}~orig.jpg`],
    page: `https://images.nasa.gov/details/${encodeURIComponent(nasaId)}`,
  };
}
