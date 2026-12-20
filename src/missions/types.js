// JSDoc types for the mission interface (PLAN.md §3). No runtime code.

/**
 * @typedef {Object} Photo
 * @property {string} id
 * @property {string} title
 * @property {string} [subtitle]
 * @property {Date|null} timestamp
 * @property {string} thumbUrl
 * @property {string} imageUrl
 */

/**
 * @typedef {Object} Pointing
 * @property {'quaternion'|'radec'|'earth'} type
 * @property {number[]} [q]          body->J2000 quaternion as [x, y, z, w]
 * @property {number[]} [boresight]  instrument axis in the body frame
 * @property {number[]} [bodyUp]     a body axis perpendicular to the boresight (for model roll)
 * @property {number} [ra]           degrees (radec)
 * @property {number} [dec]          degrees (radec)
 * @property {number[]} [up]         J2000 direction the model's up axis leans to (radec; default celestial north)
 */

/**
 * @typedef {Object} Observation
 * @property {string} missionId
 * @property {string} photoId
 * @property {Date} timestamp                 UTC
 * @property {number[]} satellitePosition     km, geocentric J2000
 * @property {boolean} approximate
 * @property {string[]} approxNotes           human-readable reasons, shown in the UI
 * @property {Pointing} pointing
 * @property {{
 *   scale: 'L1'|'LEO', sun?: number[], moon?: number[], centroid?: {lat:number, lon:number},
 *   target?: string, instrument?: string, satelliteName: string, fovDeg: number,
 *   imageUrl: string, imageFullUrl?: string, imageCaption?: string,
 *   earthIntro?: boolean, comparison?: { label: string, ownLabel: string, layer: object },
 *   metadata: [string, string][]
 * }} extras
 */

/**
 * @typedef {Object} Mission
 * @property {string} id
 * @property {string} label
 * @property {string} subtitle
 * @property {{ type: 'date'|'none' }} query
 * @property {{ url: string|null, forward: number[], up: number[], credit?: string }} model
 *           forward/up: model-space axes that correspond to the body boresight/bodyUp
 * @property {boolean} [rows]  list the photos as rows with room for text, not as tiles
 * @property {() => Promise<object>} defaultQuery
 *           An observation can be a picture only (extras.still): { note, ready? }, where
 *           `ready` resolves to the full observation once it has been looked up
 * @property {(query: object) => Promise<Photo[]>} listPhotos
 * @property {(photoId: string) => Promise<Observation>} getObservation
 */

export {};
