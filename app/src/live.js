// Live delays within a monthly request budget. The server proxies the provider (the key never reaches the page) and counts
// requests; here we decide which train to ask about next: the one you opened first, then trains around you in 3D,
// then running trains on screen, least recently updated first. The train you opened never waits for the hourly budget, and on
// a small plan (the free 500 a month) it is the only one we ask about: spending requests on passers-by would leave it none.
import { scheduledAt, project } from './onboard.js';
import { istParts } from './sim.js';
export class LiveFeed {
  constructor({ api, net, onUpdate }) {
    Object.assign(this, { api, net, onUpdate });
    this.rec = new Map();          // no -> { min, run, at, src }
    this.tried = new Map();        // no -> last request time, hit or miss
    this.tokens = 3; this.last = 0; this.usage = null; this.plan = 500; this.paused = ''; this.failed = new Map();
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
  retry() { this.tried.clear(); this.failed.clear(); this.paused = ''; }
  history(no) { return this.hist[no] || {}; }
  pruneHist() { const old = Date.now() - 60 * 864e5; for (const no in this.hist) { for (const r in this.hist[no]) if (this.hist[no][r].at < old) delete this.hist[no][r]; if (!Object.keys(this.hist[no]).length) delete this.hist[no]; } }
  fresh(no, maxAge = 30 * 60e3) { const r = this.rec.get(no); return r && Date.now() - r.at < maxAge ? r : null; }
  // pick({ selected, around: [no], visible: [{no, run}] }) is called about once a second
  async step(want, settings) {
    if (!settings.liveKey || settings.offline) return;
    this.plan = settings.livePlan || 500;
    const t = Date.now(), dt = (t - (this.lastStep || t)) / 3600e3; this.lastStep = t;
    this.tokens = Math.min(4, this.tokens + dt * this.perHour());
    if (this.busy || t - this.last < 2100) return;   // 2.1 s apart keeps under 30 a minute
    const small = this.plan < 5000;
    const age = no => t - (this.tried.get(no) || 0);
    const cands = [];
    if (want.selected) cands.push({ ...want.selected, need: this.failed.get(want.selected.no) || (small ? 5 * 60e3 : 90e3) });
    if (!small && this.tokens >= 1) for (const x of want.around || []) cands.push({ ...x, need: 5 * 60e3 });
    if (!small && this.tokens >= 1) for (const x of (want.visible || []).slice().sort((a, b) => age(b.no) - age(a.no))) cands.push({ ...x, need: 20 * 60e3 });
    const c = cands.find(x => age(x.no) > x.need); if (!c) return;
    this.busy = true; this.last = t; this.tokens = Math.max(0, this.tokens - 1); this.tried.set(c.no, t); if (c.no === want.selected?.no && c.no !== this.asked) { this.asked = c.no; this.paused = ''; }
    try { await this.fetch(c.no, c.run, settings); } finally { this.busy = false; }
  }
  async fetch(no, run, settings = {}) {
    const date = run ? `${String(run).slice(0, 4)}-${String(run).slice(4, 6)}-${String(run).slice(6, 8)}` : '';
    const r = await this.api(`api/live?no=${encodeURIComponent(no)}${date ? '&date=' + date : ''}`).catch(e => ({ error: String(e) }));
    this.failed.delete(no);
    if (r?.usage) this.usage = r.usage; if (r?.plan) settings.livePlan = r.plan;
    const d = r?.data;
    if (d && typeof d.delayMinutes === 'number') {
      const pin = anchor(this.net, this.net.byNo.get(no), run, d);
      const rec = { min: pin ? pin.min : d.delayMinutes, pinned: !!pin, at: pin?.at || Date.parse(d.lastUpdatedAt || '') || Date.now(), run, src: 'RailRadar', updated: d.lastUpdatedAt || null, status: d.status || null, mode: d.trackingMode || null,
        diverted: d.currentLocation?.isDiverted ? d.currentLocation.stationName || true : null };
      this.rec.set(no, rec); this.net.setDelay(no, rec.min, run, rec.at);
      this.saved[no] = rec; for (const k in this.saved) if (Date.now() - this.saved[k].at > 12 * 3600e3) delete this.saved[k];
      localStorage.setItem('live', JSON.stringify(this.saved)); this.paused = '';
      if (run) { (this.hist[no] ||= {})[run] = { min: rec.min, at: rec.at }; this.pruneHist(); localStorage.setItem('hist', JSON.stringify(this.hist)); }
      this.onUpdate?.(no, rec);
    } else {
      this.paused = why(r); if (/reach|having trouble/.test(this.paused)) this.failed.set(no, 60e3);   // try again in a minute
        // the attempt is in this.tried, so we don't ask again straight away
    }
  }
}

// What went wrong, in words the person can act on
export function why(r) {
  const e = r?.error, code = typeof e === 'object' ? e?.code || '' : String(e || '');
  if (code === 'offline') return 'offline mode is on';
  if (code === 'no key') return 'no live key saved';
  if (/UNAUTHORIZED/.test(code)) return 'RailRadar does not recognise this key';
  if (/^FORBIDDEN/.test(code)) return 'this key is not active on RailRadar';
  if (/TRAIN_NOT_RUNNING/.test(code)) return 'RailRadar has no run of this train on this date';
  if (/NOT_FOUND|UNAVAILABLE|NOT_AVAILABLE/.test(code) && !/^(SERVICE|JOURNEY)/.test(code)) return 'RailRadar has no live report for this train';
  if (/monthly/.test(code)) return "this month's requests are used up";
  if (/TOO_MANY/.test(code)) return 'too many requests · waiting';
  if (typeof e === 'string' && e) return 'could not reach RailRadar';
  return e ? 'RailRadar is having trouble' : 'no live report in the answer';
}

// Turn a live report into the delay that puts the simulated train exactly where the report says it was, at the time
// it was reported. Map and 3D both read the simulation, so both then show the reported position, moving on from there
// at timetable speed until the next report. Returns { min, at } or null when the report can't be placed on our route.
export function anchor(net, t, run, d) {
  const loc = d.currentLocation, at = Date.parse(d.lastUpdatedAt || '');
  if (!t || !loc?.stationCode || !run || !Number.isFinite(at) || loc.isDiverted) return null;   // a diverted train is not on our route
  const stop = code => { const i = net.byCode.get(code); return i == null ? -1 : t.st.indexOf(i); }, k = stop(loc.stationCode);
  const p = istParts(at), runMs = Date.UTC(Math.floor(run / 1e4), Math.floor(run / 100) % 100 - 1, run % 100), dayMs = Date.UTC(Math.floor(p.date / 1e4), Math.floor(p.date / 100) % 100 - 1, p.date % 100);
  const tau = p.sec + Math.round((dayMs - runMs) / 864e5) * 86400;      // report time in seconds after the run's start-day midnight
  const reported = (loc.delayMinutes ?? d.delayMinutes) * 60;
  // isHalt only says the train is booked to stop there; status says whether it is standing there now
  if (k >= 0 && loc.status === 'at-station') {
    // standing at stop k: any delay that keeps the report time between (late) arrival and (late) departure fits; keep the one closest to the reported delay
    const last = k === t.st.length - 1, lo = last ? -Infinity : tau - t.dep[k], hi = k === 0 ? Infinity : tau - t.arr[k];
    return { min: Math.min(hi, Math.max(lo, reported)) / 60, at };
  }
  net.routeLen(t); const c = t._cum, a = stop(d.previousHalt?.stationCode), b = stop(d.nextHalt?.stationCode), between = a >= 0 && b > a, q = loc.coordinates;
  let m = null;
  // best: the reported coordinates, put on our track between the stops it is between
  if (Number.isFinite(q?.lat) && Number.isFinite(q?.lng)) { const p = project(net, t, [q.lng, q.lat], between ? c[a] - 3000 : 0, between ? c[b] + 3000 : c.at(-1)); if (p.d < 2000) m = p.m; }
  // else: how far it is between those two stops (it usually reports small stations it only passes, which our timetable leaves out)
  if (m == null && between) { const A = d.previousHalt.distance, B = d.nextHalt.distance, x = loc.distanceFromOriginKm; if (B > A && x >= A && x <= B) m = c[a] + (c[b] - c[a]) * (x - A) / (B - A); }
  if (m == null && k >= 0 && k < t.st.length - 1) m = c[k] + Math.min((c[k + 1] - c[k]) * 0.98, (loc.distanceFromLastStationKm || 0) * 1000);
  if (m == null) return null;
  return { min: (tau - scheduledAt(net, t, m)) / 60, at };
}
