// Onboard mode: your own train's position comes only from GPS, snapped to its route. No network needed.
import { profile, istParts } from './sim.js';

const RAD = Math.PI / 180, R = 6371008.8;

// Nearest point on train t's route to [lon,lat], searching route metres [m0, m1]. -> { m, d (metres off track), hd }
export function project(net, t, p, m0 = 0, m1 = Infinity) {
  net.routeLen(t); const cum = t._cum, kx = Math.cos(p[1] * RAD) * RAD * R, ky = RAD * R; let best = { d: Infinity };
  for (let i = 0; i < t.st.length - 1; i++) {
    const h = t.hop[i]; if (h < 0 || cum[i + 1] < m0 || cum[i] > m1) continue;
    const g = net.hopGeo(h), a = g.ll;
    for (let k = 1; k < g.cum.length; k++) {
      const ax = (a[2 * k - 2] - p[0]) * kx, ay = (a[2 * k - 1] - p[1]) * ky, bx = (a[2 * k] - p[0]) * kx, by = (a[2 * k + 1] - p[1]) * ky, dx = bx - ax, dy = by - ay, q = dx * dx + dy * dy;
      const u = q ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / q)) : 0, d = Math.hypot(ax + u * dx, ay + u * dy);
      if (d < best.d) best = { d, m: cum[i] + g.cum[k - 1] + u * (g.cum[k] - g.cum[k - 1]), hd: (Math.atan2(dx, dy) / RAD + 360) % 360 };
    }
  }
  return best;
}

// Scheduled time (seconds after the run's start-day midnight) when the train should be at route metres m
export function scheduledAt(net, t, m) {
  net.routeLen(t); const c = t._cum; let i = 0; while (i < c.length - 2 && c[i + 1] <= m) i++;
  const L = c[i + 1] - c[i], T = t.arr[i + 1] - t.dep[i], s = m - c[i];
  if (L <= 0 || T <= 0) return t.dep[i];
  let lo = 0, hi = T; for (let k = 0; k < 30; k++) { const mid = (lo + hi) / 2; if (profile(L, T, mid)[0] < s) lo = mid; else hi = mid; }
  return t.dep[i] + lo;
}

// Which train am I on? Trains running now whose route passes close to the fix, in the direction of travel.
export function suggest(net, fix, ms, limit = 5) {
  const out = [];
  for (const st of net.running(ms)) {
    if (Math.abs(st.lat - fix.lat) > 0.3 || Math.abs(st.lon - fix.lon) > 0.35) continue;
    const m = net.along(st), pr = project(net, st.t, [fix.lon, fix.lat], m - 40000, m + 40000);
    if (pr.d > 250) continue;
    let score = pr.d / 50 + Math.abs(pr.m - m) / 4000;                      // close to the track, close to where the timetable says
    if (fix.course != null && fix.kmh > 8) { const a = Math.abs(((fix.course - pr.hd) % 360 + 540) % 360 - 180); score += a > 90 ? 50 : a / 30; }
    out.push({ t: st.t, run: st.run, score, offTrack: pr.d, m: pr.m });
  }
  return out.sort((a, b) => a.score - b.score).slice(0, limit);
}

// Smooths fixes along the route; keeps going on the last speed through tunnels and GPS gaps.
export class Tracker {
  constructor(net, t, run) { this.net = net; this.t = t; this.run = run; this.m = null; this.v = 0; this.last = 0; this.fixAt = 0; this.off = 0; }
  update(fix, ms = Date.now()) {
    const win = this.m == null ? [0, Infinity] : [this.m - 15000, this.m + 15000];
    const pr = project(this.net, this.t, [fix.lon, fix.lat], ...win);
    if (pr.d > 400) { this.off = pr.d; return false; }               // not on this train's route (or a bad fix)
    const dt = this.last ? Math.max(0.05, (ms - this.last) / 1000) : 0;
    if (this.m == null || dt > 120) { this.m = pr.m; this.v = (fix.kmh || 0) / 3.6; }
    else {
      const pred = this.m + this.v * dt, err = pr.m - pred, a = 0.5, b = 0.25;
      this.m = pred + a * err; this.v = Math.max(0, this.v + b * err / dt);
      if (fix.kmh != null) this.v = 0.6 * this.v + 0.4 * fix.kmh / 3.6;  // receiver speed (Doppler) is good: blend it in
    }
    this.last = this.fixAt = ms; this.off = pr.d; return true;
  }
  // Current state in the same shape as Network.state, plus how fresh the GPS is
  state(ms = Date.now()) {
    if (this.m == null) return null;
    const gap = (ms - this.fixAt) / 1000, coast = gap < 180 ? this.v : 0;   // dead reckoning for up to 3 minutes
    const total = this.net.routeLen(this.t), m = Math.min(total, this.m + coast * Math.max(0, (ms - this.last) / 1000));
    const { seg, s } = this.net.segAt(this.t, m), h = this.t.hop[seg], [lon, lat, hd] = h >= 0 ? this.net.pointAt(h, s) : [0, 0, 0];
    const p = istParts(ms), d0 = Math.floor(this.run / 1e4), base = Date.UTC(d0, Math.floor(this.run / 100) % 100 - 1, this.run % 100) - 5.5 * 3600e3;
    const tau = (ms - base) / 1000, delay = (tau - scheduledAt(this.net, this.t, m)) / 60;
    return { t: this.t, run: this.run, lon, lat, hd, v: coast * 3.6, seg, s, hop: h, next: Math.min(seg + 1, this.t.st.length - 1), phase: coast > 0.5 ? 'run' : 'halt', delay, gps: true, gpsAge: gap, estimating: gap > 5, offTrack: this.off, now: p };
  }
}
