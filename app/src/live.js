// Live delays within a monthly request budget. The server proxies the provider (the key never reaches the page) and counts
// requests; here we decide which train to ask about next: the one you opened first, then trains around you in 3D,
// then running trains on screen, least recently updated first.
import { scheduledAt } from './onboard.js';
import { istParts } from './sim.js';
export class LiveFeed {
  constructor({ api, net, onUpdate }) {
    Object.assign(this, { api, net, onUpdate });
    this.rec = new Map();          // no -> { min, run, at, src }
    this.tried = new Map();        // no -> last request time, hit or miss
    this.tokens = 3; this.last = 0; this.usage = null; this.plan = 500; this.paused = '';
    this.saved = JSON.parse(localStorage.getItem('live') || '{}');
    this.hist = JSON.parse(localStorage.getItem('hist') || '{}');   // no -> { run: { min, at } }, for the running history
    for (const [no, r] of Object.entries(this.saved)) if (Date.now() - r.at < 12 * 3600e3) { this.rec.set(no, r); this.tried.set(no, r.at); net.setDelay(no, r.min, r.run, r.at); }
  }
  // requests per hour we may spend so the month's plan lasts to the end of the month
  perHour() {
    const n = new Date(Date.now() + 5.5 * 3600e3), end = Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + 1, 1);
    const hoursLeft = Math.max(1, (end - n.getTime()) / 3600e3), left = Math.max(0, this.plan - (this.usage?.n || 0));
    return left / hoursLeft;
  }
  history(no) { return this.hist[no] || {}; }
  pruneHist() { const old = Date.now() - 60 * 864e5; for (const no in this.hist) { for (const r in this.hist[no]) if (this.hist[no][r].at < old) delete this.hist[no][r]; if (!Object.keys(this.hist[no]).length) delete this.hist[no]; } }
  fresh(no, maxAge = 30 * 60e3) { const r = this.rec.get(no); return r && Date.now() - r.at < maxAge ? r : null; }
  // pick({ selected, around: [no], visible: [{no, run}] }) is called about once a second
  async step(want, settings) {
    if (!settings.liveKey || settings.offline) return;
    this.plan = settings.livePlan || 500;
    const t = Date.now(), dt = (t - (this.lastStep || t)) / 3600e3; this.lastStep = t;
    this.tokens = Math.min(4, this.tokens + dt * this.perHour());
    if (this.busy || this.tokens < 1 || t - this.last < 2100) return;   // 2.1 s apart keeps under 30 a minute
    const age = no => t - (this.tried.get(no) || 0);
    const cands = [];
    if (want.selected) cands.push({ ...want.selected, need: 90e3 });
    for (const x of want.around || []) cands.push({ ...x, need: 5 * 60e3 });
    for (const x of (want.visible || []).slice().sort((a, b) => age(b.no) - age(a.no))) cands.push({ ...x, need: 20 * 60e3 });
    const c = cands.find(x => age(x.no) > x.need); if (!c) return;
    this.busy = true; this.last = t; this.tokens--; this.tried.set(c.no, t);
    try { await this.fetch(c.no, c.run); } finally { this.busy = false; }
  }
  async fetch(no, run) {
    const date = run ? `${String(run).slice(0, 4)}-${String(run).slice(4, 6)}-${String(run).slice(6, 8)}` : '';
    const r = await this.api(`api/live?no=${encodeURIComponent(no)}${date ? '&date=' + date : ''}`).catch(e => ({ error: String(e) }));
    if (r?.usage) this.usage = r.usage;
    const d = r?.data;
    if (d && typeof d.delayMinutes === 'number') {
      const pin = anchor(this.net, this.net.byNo.get(no), run, d);
      const rec = { min: pin ? pin.min : d.delayMinutes, pinned: !!pin, at: pin?.at || Date.now(), run, src: 'RailRadar', updated: d.lastUpdatedAt || null, status: d.status || null };
      this.rec.set(no, rec); this.net.setDelay(no, rec.min, run, rec.at);
      this.saved[no] = rec; for (const k in this.saved) if (Date.now() - this.saved[k].at > 12 * 3600e3) delete this.saved[k];
      localStorage.setItem('live', JSON.stringify(this.saved)); this.paused = '';
      if (run) { (this.hist[no] ||= {})[run] = { min: rec.min, at: rec.at }; this.pruneHist(); localStorage.setItem('hist', JSON.stringify(this.hist)); }
      this.onUpdate?.(no, rec);
    } else {
      if (r?.error) this.paused = r.error;   // the attempt is in this.tried, so we don't ask again straight away
    }
  }
}

// Turn a live report into the delay that puts the simulated train exactly where the report says it was, at the time
// it was reported. Map and 3D both read the simulation, so both then show the reported position, moving on from there
// at timetable speed until the next report. Returns { min, at } or null when the report can't be placed on our route.
export function anchor(net, t, run, d) {
  const loc = d.currentLocation, at = Date.parse(d.lastUpdatedAt || '');
  if (!t || !loc?.stationCode || !run || !Number.isFinite(at)) return null;
  const i = net.byCode.get(loc.stationCode), k = i == null ? -1 : t.st.indexOf(i);
  if (k < 0) return null;
  const p = istParts(at), runMs = Date.UTC(Math.floor(run / 1e4), Math.floor(run / 100) % 100 - 1, run % 100), dayMs = Date.UTC(Math.floor(p.date / 1e4), Math.floor(p.date / 100) % 100 - 1, p.date % 100);
  const tau = p.sec + Math.round((dayMs - runMs) / 864e5) * 86400;      // report time in seconds after the run's start-day midnight
  const reported = (loc.delayMinutes ?? d.delayMinutes) * 60;
  if (loc.isHalt || loc.status === 'at-station' || !(loc.distanceFromLastStationKm > 0)) {
    // standing at stop k: any delay that keeps the report time between (late) arrival and (late) departure fits; keep the one closest to the reported delay
    const last = k === t.st.length - 1, lo = last ? -Infinity : tau - t.dep[k], hi = k === 0 ? Infinity : tau - t.arr[k];
    return { min: Math.min(hi, Math.max(lo, reported)) / 60, at };
  }
  if (k >= t.st.length - 1) return null;
  net.routeLen(t); const c = t._cum, L = c[k + 1] - c[k];
  const m = c[k] + Math.min(L * 0.98, loc.distanceFromLastStationKm * 1000);
  return { min: (tau - scheduledAt(net, t, m)) / 60, at };
}
