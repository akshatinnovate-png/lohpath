// Geography helpers for the 3D view: local metres around an origin, web-mercator tiles, and the sun's position.
const RAD = Math.PI / 180;

// Local frame: x east, y up, z south (three.js convention: -z is north). Good to a few cm within ~50 km.
export class Frame {
  constructor(lon, lat) { this.set(lon, lat); }
  set(lon, lat) { this.lon0 = lon; this.lat0 = lat; this.kx = 111320 * Math.cos(lat * RAD); this.ky = 110574; }
  x(lon) { return (lon - this.lon0) * this.kx; }
  z(lat) { return -(lat - this.lat0) * this.ky; }
  lon(x) { return this.lon0 + x / this.kx; }
  lat(z) { return this.lat0 - z / this.ky; }
}

export const tileOf = (lon, lat, z) => { const n = 2 ** z, r = lat * RAD; return [(lon + 180) / 360 * n, (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n]; };
export const lonOf = (x, z) => x / 2 ** z * 360 - 180;
export const latOf = (y, z) => { const n = Math.PI - 2 * Math.PI * y / 2 ** z; return Math.atan(Math.sinh(n)) / RAD; };

// Sun direction (azimuth from north clockwise, altitude) for a UTC time and place. NOAA-style approximation, ±0.5°.
export function sun(ms, lon, lat) {
  const d = ms / 864e5 + 2440587.5 - 2451545.0, g = (357.529 + 0.98560028 * d) * RAD, q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD, e = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24, ha = ((gmst * 15 + lon) * RAD - ra);
  const la = lat * RAD, alt = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(ha));
  return { az: (az / RAD + 360) % 360, alt: alt / RAD };
}

// Deterministic pseudo-random numbers (same trees every visit)
export function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }
