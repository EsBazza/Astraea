// Low-precision ephemerides for missions that do not ship Sun/Moon vectors.
// Accuracy ~0.01° for the Sun (Astronomical Almanac low-precision formula), more
// than enough for lighting.
import { DEG } from './frames.js';

const AU_KM = 149597870.7;

/** Geocentric Sun position, km, mean equator/equinox of date (≈ J2000). */
export function sunPositionKm(date) {
  const n = date.getTime() / 86400000 + 2440587.5 - 2451545.0;
  const L = (280.46 + 0.9856474 * n) % 360;
  const g = ((357.528 + 0.9856003 * n) % 360) * DEG;
  const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG;
  const eps = (23.439 - 0.0000004 * n) * DEG;
  const r = (1.00014 - 0.01671 * Math.cos(g) - 0.00014 * Math.cos(2 * g)) * AU_KM;
  return [r * Math.cos(lambda), r * Math.cos(eps) * Math.sin(lambda), r * Math.sin(eps) * Math.sin(lambda)];
}
