// Timetable simulation: where every train is at a given moment.
// Works in the browser and in Node (for tests). All times are IST (UTC+5:30).

export const IST = 5.5 * 3600 * 1000, DAY = 86400;
const RAD = Math.PI / 180, R = 6371008.8;

export function istParts(ms) { // -> { date: yyyymmdd number, dow: 0=Mon..6=Sun, sec: seconds since IST midnight, dayMs }
  const t = ms + IST, d = new Date(t), dayMs = Math.floor(t / 864e5) * 864e5 - IST;
  return { date: d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate(), dow: (d.getUTCDay() + 6) % 7, sec: (t % 864e5) / 1000, dayMs };
}
const addDays = (date, n) => { const y = Math.floor(date / 1e4), m = Math.floor(date / 100) % 100, d = date % 100, x = new Date(Date.UTC(y, m - 1, d + n));
  return x.getUTCFullYear() * 10000 + (x.getUTCMonth() + 1) * 100 + x.getUTCDate(); };

export class Network {
  // pack: { stations, trains, hops, hopsBin: Int32Array }
  constructor(pack) {
    this.stations = pack.stations.map(([code, name, lat, lon, n, osm, state]) => ({ code, name, lat, lon, n, osm, state }));
    this.byCode = new Map(this.stations.map((s, i) => [s.code, i]));
    this.hops = pack.hops; this.bin = pack.hopsBin; this.geo = new Map();
    this.trains = pack.trains.map(([no, name, cls, days, from, to, f]) => {
      const n = f.length / 4, st = new Int32Array(n), arr = new Float64Array(n), dep = new Float64Array(n), hop = new Int32Array(n);
      for (let i = 0; i < n; i++) { st[i] = f[4 * i]; arr[i] = f[4 * i + 1]; dep[i] = f[4 * i + 2]; hop[i] = f[4 * i + 3]; }
      return { no, name, cls, days, from, to, st, arr, dep, hop, first: dep[0], last: arr[n - 1] };
    });
    this.byNo = new Map(this.trains.map(t => [t.no, t]));
    this.maxSpan = Math.max(...this.trains.map(t => t.last));
    this.delay = new Map(); // no -> { min, at } from live data
  }
  // Live delay for one run of a train: { min, at (ms), run (yyyymmdd) }
  setDelay(no, min, run, at = Date.now()) { this.delay.set(no, { min, run, at }); }
  // Cached geometry for a hop: flat lon/lat and cumulative metres
  hopGeo(h) {
    let g = this.geo.get(h); if (g) return g;
    const [off, cnt, len, q] = this.hops[h], ll = new Float64Array(cnt * 2), cum = new Float64Array(cnt);
    for (let i = 0; i < cnt; i++) { ll[2 * i] = this.bin[2 * (off + i)] / 1e6; ll[2 * i + 1] = this.bin[2 * (off + i) + 1] / 1e6;
      if (i) { const x = (ll[2 * i] - ll[2 * i - 2]) * RAD * Math.cos(ll[2 * i + 1] * RAD), y = (ll[2 * i + 1] - ll[2 * i - 1]) * RAD; cum[i] = cum[i - 1] + Math.hypot(x, y) * R; } }
    g = { ll, cum, len: cum[cnt - 1] || 1, q }; this.geo.set(h, g);
    if (this.geo.size > 6000) this.geo.delete(this.geo.keys().next().value);
    return g;
  }
  pointAt(h, s) { // metres along hop -> [lon, lat, heading deg]
    const g = this.hopGeo(h), c = g.cum, n = c.length; s = Math.max(0, Math.min(g.len, s));
    let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= s) lo = m; else hi = m; }
    const u = c[hi] > c[lo] ? (s - c[lo]) / (c[hi] - c[lo]) : 0, a = g.ll;
    const lon = a[2 * lo] + (a[2 * hi] - a[2 * lo]) * u, lat = a[2 * lo + 1] + (a[2 * hi + 1] - a[2 * lo + 1]) * u;
    const hd = Math.atan2((a[2 * hi] - a[2 * lo]) * Math.cos(lat * RAD), a[2 * hi + 1] - a[2 * lo + 1]) / RAD;
    return [lon, lat, (hd + 360) % 360];
  }
  runsOn(t, date) { // does train t start its run on date (yyyymmdd)?
    if (date < t.from || date > t.to) return false;
    const y = Math.floor(date / 1e4), m = Math.floor(date / 100) % 100, d = date % 100, dow = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
    return !!(t.days >> dow & 1);
  }
  // State of one train at time ms, or null if it is not running. start: yyyymmdd of the run to use (optional)
  state(t, ms, start) {
    const p = istParts(ms), live = this.delay.get(t.no), maxDl = Math.max(0, (live?.min || 0) * 60);
    const dates = start ? [start] : Array.from({ length: Math.ceil((t.last + maxDl) / DAY) + 1 }, (_, k) => addDays(p.date, -k));
    // long trains have two runs on the way at once: stay with the one we have a live report for until it finishes
    if (!start && live?.run && dates.includes(live.run)) dates.unshift(live.run);
    for (const date of dates) {
      if (!this.runsOn(t, date)) continue;
      const dl = live && (!live.run || live.run === date) ? live.min * 60 : 0; // a live delay belongs to one run
      const back = Math.round((Date.UTC(Math.floor(p.date / 1e4), Math.floor(p.date / 100) % 100 - 1, p.date % 100) - Date.UTC(Math.floor(date / 1e4), Math.floor(date / 100) % 100 - 1, date % 100)) / 864e5);
      const tau = p.sec + back * DAY - dl; // seconds since the run's start-day midnight, delay removed
      if (tau < t.first - 600 || tau > t.last + 300) { if (start) return null; continue; }
      return this.#at(t, tau, date, dl);
    }
    return null;
  }
  #at(t, tau, date, dl) {
    const n = t.st.length; let i = 0;
    while (i < n - 1 && t.arr[i + 1] <= tau) i++;
    const base = { t, run: date, delay: dl / 60, next: Math.min(i + 1, n - 1) };
    if (tau <= t.dep[i] || i === n - 1) { // waiting at a station (or before departure / after arrival)
      const s = this.stations[t.st[i]], h = i < n - 1 ? t.hop[i] : (i > 0 ? t.hop[i - 1] : -1);
      let hd = 0; if (h >= 0) hd = i < n - 1 ? this.pointAt(h, 0)[2] : this.pointAt(h, 1e9)[2];
      const lon = h >= 0 ? this.pointAt(h, i < n - 1 ? 0 : 1e9) : [s.lon, s.lat];
      return { ...base, at: i, lon: lon[0], lat: lon[1], hd, v: 0, seg: i, s: i < n - 1 ? 0 : (h >= 0 ? this.hopGeo(h).len : 0), hop: h, phase: tau < t.first ? 'ready' : i === n - 1 ? 'arrived' : 'halt' };
    }
    const T = t.arr[i + 1] - t.dep[i], u = tau - t.dep[i], h = t.hop[i];
    if (h < 0) { const a = this.stations[t.st[i]], b = this.stations[t.st[i + 1]], f = T > 0 ? u / T : 1;
      return { ...base, lon: a.lon + (b.lon - a.lon) * f, lat: a.lat + (b.lat - a.lat) * f, hd: 0, v: 0, seg: i, s: 0, hop: -1, phase: 'run' }; }
    const L = this.hopGeo(h).len, [s, v] = profile(L, T, u), [lon, lat, hd] = this.pointAt(h, s);
    return { ...base, lon, lat, hd, v: v * 3.6, seg: i, s, hop: h, phase: 'run' };
  }
  // All running trains at time ms
  running(ms, filter) {
    const out = []; for (const t of this.trains) { if (filter && !filter(t)) continue; const s = this.state(t, ms); if (s) out.push(s); }
    return out;
  }
  // Distance from origin in metres for a state (for progress bars, map-matching)
  routeLen(t) { if (t._len) return t._len; let L = 0, c = [0]; for (let i = 0; i < t.st.length - 1; i++) { L += t.hop[i] >= 0 ? this.hopGeo(t.hop[i]).len : 0; c.push(L); } t._cum = c; return t._len = L || 1; }
  along(st) { this.routeLen(st.t); return st.t._cum[st.seg] + st.s; }
  // Inverse: route metres -> { seg, s }
  segAt(t, m) { this.routeLen(t); const c = t._cum; let i = 0; while (i < c.length - 2 && c[i + 1] <= m) i++; return { seg: i, s: m - c[i] }; }
}

// Trapezoid speed profile: accelerate, cruise, brake, covering L metres in T seconds. Returns [metres, m/s] at time u.
export function profile(L, T, u, a = 0.3) {
  if (T <= 0) return [L, 0]; u = Math.max(0, Math.min(T, u));
  const disc = a * a * T * T - 4 * a * L;
  if (disc < 0) { const v = 2 * L / T, A = v / (T / 2); return u < T / 2 ? [A * u * u / 2, A * u] : [L - A * (T - u) ** 2 / 2, A * (T - u)]; }
  const v = (a * T - Math.sqrt(disc)) / 2, ta = v / a;
  if (u < ta) return [a * u * u / 2, a * u];
  if (u > T - ta) return [L - a * (T - u) ** 2 / 2, a * (T - u)];
  return [a * ta * ta / 2 + v * (u - ta), v];
}

export const fmtTime = sec => { sec = ((Math.round(sec / 60) * 60) % DAY + DAY) % DAY; return `${String(Math.floor(sec / 3600)).padStart(2, '0')}:${String(Math.floor(sec / 60) % 60).padStart(2, '0')}`; };
export const dayOf = sec => Math.floor(sec / DAY) + 1;
export const metres = (a, b) => { const x = (b[0] - a[0]) * RAD * Math.cos((a[1] + b[1]) / 2 * RAD), y = (b[1] - a[1]) * RAD; return Math.hypot(x, y) * R; };
