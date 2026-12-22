// Lohpath app controller: data, clock, map, panels, live data, onboard mode, and the way into 3D.
import { Network, fmtTime, dayOf, istParts, metres, DAY } from './sim.js';
import { createMap } from './map.js';
import { CLASSES, cls } from './classes.js';
import { suggest, Tracker } from './onboard.js';
import { LiveFeed } from './live.js';
import { createUi, prettyName } from './ui.js';
import './styles.css';

const $ = s => document.querySelector(s), esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const api = (p, o) => fetch(p, o).then(r => r.json());
const toast = (msg, ms = 3500) => { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => t.hidden = true, ms); };

// ---------- data ----------
async function loadPack() {
  const j = f => fetch(`pack/${f}`).then(r => r.json()), b = f => fetch(`pack/${f}`).then(r => r.arrayBuffer());
  const [stations, trains, hops, hopsBin, network, netBin, india, states, meta] = await Promise.all(
    [j('stations.json'), j('trains.json'), j('hops.json'), b('hops.bin'), j('network.json'), b('network.bin'), j('india.geojson'), j('states.geojson'), j('meta.json')]);
  const nb = new Int32Array(netBin), F = network.flags, features = [];
  for (const [off, cnt, f, , name] of network.ways) {
    const c = []; for (let i = 0; i < cnt; i++) c.push([nb[2 * (off + i)] / 1e6, nb[2 * (off + i) + 1] / 1e6]);
    features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: c }, properties: { elec: !!(f & F.electrified), bridge: !!(f & F.bridge), tunnel: !!(f & F.tunnel), svc: !!(f & F.service), narrow: !!(f & F.narrow), metre: !!(f & F.metre), metro: !!(f & F.metro), cons: !!(f & F.construction), name } });
  }
  const stationsGeo = { type: 'FeatureCollection', features: stations.map(([code, name, lat, lon, n]) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { code, name, n } })) };
  return { stations, trains, hops, hopsBin: new Int32Array(hopsBin), network, netBin: nb, tracks: { type: 'FeatureCollection', features }, india, states, stationsGeo, meta };
}

// ---------- state ----------
const S = {
  clock: { live: true, base: Date.now(), at: Date.now(), rate: 1, paused: false },
  hidden: new Set(JSON.parse(localStorage.getItem('hidden') || '["parcel"]')),
  sel: null, follow: false, station: null, tab: 'stops',
  settings: {}, onboard: null, // { tracker, no }
  gpsFix: null, gpsStatus: 'off',
};
const now = () => { const c = S.clock; return c.live ? Date.now() : c.paused ? c.at : c.at + (Date.now() - c.base) * c.rate; };
const setClock = o => { const t = now(); Object.assign(S.clock, { at: t, base: Date.now() }, o); };

let net, M, pack;
let live, ui;

async function boot() {
  pack = await loadPack();
  net = new Network(pack);
  live = new LiveFeed({ api, net, onUpdate: no => { lastFull = 0; if (no === S.sel) renderTrain(true); } });
  M = createMap($('#map'), pack, { onTrain: no => no ? select(no) : S.sel && ui.openSheet(S.sel), onStation: code => showStation(code), onMove: () => {} });
  updateCredit();
  $('#about').onclick = e => { e.preventDefault(); about(); };
  S.settings = await api('api/settings').catch(() => ({}));
  if (S.settings.imageryInfo) { M.setImagery(S.settings.imageryInfo); window.__imagery = S.settings.imageryInfo; updateCredit(); }
  ui = createUi({ net, now, stateOf, live, onboard: () => S.onboard, open3d, deselect, running: () => running.filter(s => !S.hidden.has(s.t.cls)),
    liveHint: () => S.settings.offline ? 'Offline mode is on · timetable positions' : S.settings.liveKey ? 'Open a train to get its live delay' : 'Timetable positions · add a live key in Settings',
    toggleFollow: () => { S.follow = !S.follow; }, isFollow: () => S.follow, renderDetails: renderTrain });
  wire(); tick(); setInterval(tick, 250); // the clock runs even before the map has drawn (or while it is hidden behind 3D)
  M.map.on('load', () => { lastFull = 0; tick(); });
  gpsStream(); setInterval(liveStep, 1000);
  if (location.hash.startsWith('#train=')) select(location.hash.slice(7));
}

// ---------- main loop ----------
let lastFull = 0, running = [];
function tick() {
  const t = now(), p = istParts(t);
  $('#clock').textContent = fmtTime(p.sec);
  if (t - lastFull > 900 || !S.clock.live) { running = net.running(t); lastFull = t; }
  else if (S.sel) { const i = running.findIndex(s => s.t.no === S.sel); const s = net.state(net.byNo.get(S.sel), t); if (i >= 0 && s) running[i] = s; }
  const own = S.onboard?.tracker.state(t);
  const feats = [];
  let shown = 0;
  for (let s of running) {
    if (own && s.t.no === S.onboard.no) s = own;
    const hide = S.hidden.has(s.t.cls) && s.t.no !== S.sel; if (hide) continue; shown++;
    feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
      properties: { no: s.t.no, cls: CLASSES[s.t.cls] ? s.t.cls : 'express', color: cls(s.t.cls).color, hd: s.hd, sel: s.t.no === S.sel, kmh: `~${Math.round(s.v)} km/h`, z: s.phase === 'run' ? 1 : 0, dim: s.phase !== 'run' && s.t.no !== S.sel } });
  }
  if (own && !running.some(s => s.t.no === own.t.no)) feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [own.lon, own.lat] }, properties: { no: own.t.no, cls: own.t.cls, hd: own.hd, sel: own.t.no === S.sel, kmh: `${Math.round(own.v)} km/h`, z: 2 } });
  M.setTrains({ type: 'FeatureCollection', features: feats });
  M.setMe(S.gpsFix && S.onboard ? [S.gpsFix.lon, S.gpsFix.lat] : null);
  $('#count').textContent = `${shown.toLocaleString('en-IN')} trains ${S.clock.live ? 'now' : 'at ' + fmtTime(p.sec)}`;
  $('#liveDot').className = 'dot' + (S.settings.offline ? ' off' : live.rec.size ? '' : ' sched');
  $('#liveDot').title = liveTitle();
  if (S.sel) { renderTrain(false); const s = stateOf(S.sel); M.setSelected(s ? [s.lon, s.lat] : null); }
  ui.update(false); $('#sh-time').textContent = fmtTime(p.sec);
  if (S.follow && S.sel) { const s = stateOf(S.sel); if (s) M.map.easeTo({ center: [s.lon, s.lat], duration: 240, easing: x => x }); }
  view3d?.update?.(t);
}
const stateOf = no => (S.onboard?.no === no && S.onboard.tracker.state(now())) || net.state(net.byNo.get(no), now());

// ---------- search ----------
function search(q) {
  q = q.trim().toLowerCase(); const out = $('#results'); if (!q) { out.innerHTML = ''; return; }
  const T = [], St = [];
  for (const t of net.trains) { const sc = t.no === q ? 0 : t.no.startsWith(q) ? 1 : t.name.toLowerCase().includes(q) ? 3 : -1; if (sc >= 0) T.push([sc, t]); }
  for (const s of net.stations) { const n = s.name.toLowerCase(), sc = s.code.toLowerCase() === q ? 0 : n.startsWith(q) ? 1 : n.includes(q) ? 2 : -1; if (sc >= 0) St.push([sc - Math.min(s.n, 500) / 1000, s]); }
  T.sort((a, b) => a[0] - b[0] || a[1].no.localeCompare(b[1].no)); St.sort((a, b) => a[0] - b[0]);
  const t = now();
  out.innerHTML = [...St.slice(0, 4).map(([, s]) => `<div class="res" data-s="${s.code}"><span class="no">${esc(s.code)}</span><div><div>${esc(s.name)}</div><div class="meta">Station · ${s.n} trains${s.state ? ' · ' + esc(s.state) : ''}</div></div></div>`),
    ...T.slice(0, 12).map(([, x]) => { const st = net.state(x, t); const c = cls(x.cls);
      return `<div class="res" data-t="${x.no}"><span class="no">${x.no}</span><div style="flex:1"><div>${esc(prettyName(x.name))}</div><div class="meta">${esc(net.stations[x.st[0]].name)} → ${esc(net.stations[x.st.at(-1)].name)}${st ? ' · running' : ''}</div></div><span class="badge" style="background:${c.color}">${c.label}</span></div>`; })].join('')
    || '<div class="note" style="padding:12px 16px">No trains or stations match.</div>';
}

// ---------- train panel ----------
function select(no, { fly = true } = {}) {
  const t = net.byNo.get(no); if (!t) return toast(`Train ${no} is not in the timetable.`);
  if (S.sel !== no) S.follow = false; ui.closeSheet(); $('#pop').hidden = true;
  S.sel = no; S.station = null; $('#results').innerHTML = ''; $('#q').value = '';
  history.replaceState(null, '', `#train=${no}`);
  const s = stateOf(no);
  drawRoute(t, s);
  // cinematic approach: swoop down and tilt toward the train, looking along its direction of travel
  if (fly) { if (s) M.map.flyTo({ center: [s.lon, s.lat], zoom: 12.6, pitch: 56, bearing: (s.hd + 330) % 360, duration: 3600, curve: 1.7, essential: true, padding: { bottom: 220, top: 0, left: 0, right: 0 } }); else fitRoute(t); }
  renderTrain(true); ui.showTrain(no);
}
function deselect() {
  S.sel = null; S.follow = false; $('#detail').innerHTML = ''; M.setRoute({ type: 'FeatureCollection', features: [] }); M.setSelected(null); history.replaceState(null, '', '#'); lastSeg = -1;
  ui.hideTrain(); M.map.easeTo({ pitch: 0, bearing: 0, zoom: Math.min(M.map.getZoom(), 7), duration: 1600, padding: { bottom: 0, top: 0, left: 0, right: 0 } });
}
function fitRoute(t) { const ll = [...t.st].map(i => [net.stations[i].lon, net.stations[i].lat]); const lo = ll.map(p => p[0]), la = ll.map(p => p[1]);
  M.map.fitBounds([[Math.min(...lo), Math.min(...la)], [Math.max(...lo), Math.max(...la)]], { padding: { left: 420, right: 60, top: 80, bottom: 60 }, duration: 1000 }); }
function drawRoute(t, s) {
  const f = [];
  for (let i = 0; i < t.st.length - 1; i++) { const h = t.hop[i]; if (h < 0) continue; const g = net.hopGeo(h), c = [];
    for (let k = 0; k < g.cum.length; k++) c.push([g.ll[2 * k], g.ll[2 * k + 1]]);
    f.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: c }, properties: { done: !!s && i < s.seg, approx: g.q === 3 } }); }
  M.setRoute({ type: 'FeatureCollection', features: f });
}
const delayTxt = d => d == null ? '' : Math.abs(d) < 1 ? 'On time' : d > 0 ? `+${Math.round(d)}m` : `${Math.round(d)}m`;
let lastSeg = -1;
let lastSrc = '';
function renderTrain(full) {
  const t = net.byNo.get(S.sel), s = stateOf(S.sel), c = cls(t.cls), from = net.stations[t.st[0]], to = net.stations[t.st.at(-1)];
  const total = net.routeLen(t), done = s ? net.along(s) : 0, pct = Math.min(100, 100 * done / total), lv = live.fresh(t.no, 3 * 3600e3), lvRun = lv && (!lv.run || lv.run === s?.run) ? lv : null;
  if (s && s.seg !== lastSeg) { lastSeg = s.seg; drawRoute(t, s); }
  const here = s && (s.phase === 'halt' || s.phase === 'ready') ? s.at ?? s.seg : -1,
    next = s ? net.stations[t.st[here >= 0 ? here : s.next]] : null, nextT = s ? (here >= 0 ? t.dep[here] : t.arr[s.next]) + (s.delay || 0) * 60 : 0, etaTxt = m => `${here >= 0 ? 'departs ' : ''}${fmtTime(nextT)} · in ${fmtIn(m)}`;
  const runStart = s ? s.run : null, onb = S.onboard?.no === t.no;
  const inMin = s ? Math.max(0, Math.round((nextT - secsIntoRun(s.run)) / 60)) : 0;
  const delay = onb ? s?.delay : lvRun ? lvRun.min : null;
  if (!full && $('#d-speed')) { // fast path: just the numbers
    $('#d-speed').textContent = s ? `≈${Math.round(s.v)}` : '–';
    $('#d-prog').style.width = pct + '%'; $('#d-knob').style.left = pct + '%'; $('#d-km').textContent = `${Math.round(done / 1000).toLocaleString('en-IN')} of ${Math.round(total / 1000).toLocaleString('en-IN')} km`;
    if (next) { $('#d-next').textContent = next.name; $('#d-eta').textContent = s.phase === 'arrived' ? '' : etaTxt(inMin); $('#d-nl').textContent = here >= 0 ? 'At platform' : s.phase === 'arrived' ? 'Arrived' : 'Next stop'; }
    if (onb) $('#d-gps').innerHTML = gpsLine(s);
    const src = sourceLine(t, lvRun, onb); if (src !== lastSrc) $('#d-src').innerHTML = lastSrc = src;
    return;
  }
  const status = !s ? (nextRun(t) || 'Not running now') : s.phase === 'ready' ? `Departs ${fmtTime(t.dep[0])}` : s.phase === 'arrived' ? 'Arrived' : '';
  $('#detail').innerHTML = `
  <div class="dhead">
    <div class="dtop"><span><span class="badge" style="background:${c.color}">${t.no}</span> &nbsp;${s ? runDate(s.run) : ''}</span>
      <span><button id="d-share" title="Copy link">⤴</button><button id="d-close" title="Close">✕</button></span></div>
    <div class="dname">${esc(prettyName(t.name))}</div>
    <div class="dline">${c.label} · runs ${days(t.days)}</div>
    <div class="ends"><span>${esc(from.name)}</span><span>→</span><span>${esc(to.name)}</span></div>
    <div class="prog"><i id="d-prog" style="width:${pct}%"></i><b id="d-knob" style="left:${pct}%"></b><s></s></div>
    <div class="endtimes"><span>${fmtTime(t.dep[0])}</span><span id="d-km">${Math.round(done / 1000).toLocaleString('en-IN')} of ${Math.round(total / 1000).toLocaleString('en-IN')} km</span><span>${fmtTime(t.last)}${dayOf(t.last) > 1 ? `<sup>+${dayOf(t.last) - 1}</sup>` : ''}</span></div>
  </div>
  ${onb ? `<div class="onboard-banner"><b>Onboard · GPS only</b> <span id="d-gps">${gpsLine(s)}</span></div>` : ''}
  <div class="stats">
    <div><b id="d-speed">${s ? `≈${Math.round(s.v)}` : '–'}</b><small>km/h</small></div>
    <div><small id="d-nl">${here >= 0 ? 'At platform' : s?.phase === 'arrived' ? 'Arrived' : 'Next stop'}</small><b id="d-next" style="font-size:16px">${next ? esc(next.name) : status}</b><small id="d-eta">${next && s?.phase !== 'arrived' ? etaTxt(inMin) : ''}</small></div>
    <div><b class="${delay > 1 ? 'late' : 'ontime'}">${delay == null ? '–' : delayTxt(delay)}</b><small>${onb ? 'from GPS' : lvRun ? 'Live report' : 'Timetable'}</small></div>
  </div>
  <div class="actions">
    <button id="d-follow" class="${S.follow ? 'on' : ''}">${S.follow ? 'Following' : 'Follow'}</button>
    <button id="d-board" class="${onb ? 'on' : ''}">${onb ? 'On board ✓' : "I'm on this train"}</button>
    <button id="d-3d" class="primary">Ride 3D</button>
  </div>
  <div class="src" id="d-src">${lastSrc = sourceLine(t, lvRun, onb)}</div>
  <div class="tabs">${['stops', 'coaches', 'stats', 'history'].map(k => `<button data-tab="${k}" class="${S.tab === k ? 'on' : ''}">${{ stops: 'Stops', coaches: 'Coaches', stats: 'Stats', history: 'History' }[k]}</button>`).join('')}</div>
  <div class="tab">${S.tab === 'stops' ? stopsTab(t, s) : S.tab === 'coaches' ? coachesTab(t) : S.tab === 'history' ? ui.historyTab(t) : statsTab(t, s)}</div>`;
  $('#d-close').onclick = () => ui.closeSheet();
  $('#d-share').onclick = () => { navigator.clipboard?.writeText(`lohpath://train/${t.no}`); toast('Link copied'); };
  $('#d-follow').onclick = () => { S.follow = !S.follow; renderTrain(true); };
  $('#d-board').onclick = () => onb ? leaveTrain() : boardTrain(t.no);
  $('#d-3d').onclick = () => open3d(t.no);
  document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => { S.tab = b.dataset.tab; renderTrain(true); });
  document.querySelectorAll('.stop[data-s]').forEach(e => e.onclick = () => showStation(e.dataset.s));
  const cur = $('.stop.cur'), tab = $('.tab'); if (cur && tab) tab.scrollTop = cur.offsetTop - tab.offsetTop - tab.clientHeight / 2 + 20;
  $('#detail').scrollTop = 0;
}
const fmtIn = m => m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`;
const days = d => d === 127 ? 'daily' : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].filter((_, i) => d >> i & 1).join(', ');
const runDate = r => new Date(Date.UTC(Math.floor(r / 1e4), Math.floor(r / 100) % 100 - 1, r % 100)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
function secsIntoRun(run) { const base = Date.UTC(Math.floor(run / 1e4), Math.floor(run / 100) % 100 - 1, run % 100) - 5.5 * 3600e3; return (now() - base) / 1000; }
function nextRun(t) { const p = istParts(now()); for (let k = 0; k < 8; k++) { const d = new Date(Date.UTC(Math.floor(p.date / 1e4), Math.floor(p.date / 100) % 100 - 1, p.date % 100 + k)), ds = d.getUTCFullYear() * 1e4 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
  if (net.runsOn(t, ds) && (k > 0 || p.sec < t.dep[0])) return `Next run ${k ? d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : 'today'} ${fmtTime(t.dep[0])}`; } return 'No run in the next week'; }
function sourceLine(t, rec, onb) {
  if (onb) return 'Position from your GPS only · works with no internet';
  if (rec) return `<span class="dot" style="display:inline-block"></span> Live · ${esc(rec.src)} · reported ${new Date(rec.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}${rec.diverted ? `<br>Diverted${rec.diverted === true ? '' : ', last near ' + esc(rec.diverted)} · drawn on its normal route` : ''}`;
  if (S.settings.offline) return `Timetable estimate · offline mode is on${S.settings.liveKey ? ' <button class="btn" data-golive>Go live</button>' : ''}`;
  return S.settings.liveKey ? `Timetable estimate · ${esc(live.paused || 'asking RailRadar…')}` : 'Timetable estimate · add a live data key in Settings';
}
function gpsLine(s) { if (!s?.gps) return 'Waiting for a GPS fix · showing the timetable position'; return s.estimating ? `No signal for ${Math.round(s.gpsAge)} s · estimating from last speed` : `Fix ${Math.round(s.gpsAge)} s ago · ${Math.round(s.offTrack)} m from track`; }
function stopsTab(t, s) {
  const delay = s?.delay || 0;
  return [...t.st].map((si, i) => { const st = net.stations[si], doneI = s && (i < s.seg || (i === s.seg && s.phase === 'run') || s.phase === 'arrived'), cur = s && i === (s.phase === 'halt' ? s.seg : s.next) && s.phase !== 'arrived';
    const a = t.arr[i], d = t.dep[i], first = i === 0, last = i === t.st.length - 1, approx = !last && t.hop[i] >= 0 && net.hops[t.hop[i]][3] === 3;
    return `<div class="stop ${doneI ? 'done' : ''} ${cur ? 'cur' : ''}" data-s="${st.code}"><i class="rail"></i><i class="pin"></i>
      <div><div class="sn">${esc(st.name)}</div><div class="sc">${st.code} · day ${dayOf(first ? d : a)}${!first && !last ? ` · ${Math.round((d - a) / 60)} min halt` : ''}${approx ? ' · approximate track' : ''}</div></div>
      <div class="tm">${first ? fmtTime(d) : fmtTime(a)}${delay > 1 && !doneI ? `<small class="late">exp ${fmtTime((first ? d : a) + delay * 60)}</small>` : ''}</div></div>`; }).join('');
}
function coachesTab(t) {
  const c = cls(t.cls), r = c.rake(), loco = c.kind === 'loco' ? (c.loco || 'wap7').toUpperCase().replace(/(\D+)(\d+)/, '$1-$2') : null;
  return `<div class="sect">${c.label}</div><div class="note">${c.kind === 'vb' ? `${r.length}-car Vande Bharat trainset` : c.kind === 'emu' ? `${r.length}-car ${c.label} unit` : `Hauled by a ${loco}${c.push ? ' with another at the rear (push-pull)' : ''}`}. Typical coach order; the real order varies by train and day.</div>
    <div class="coaches">${loco ? `<span style="background:#c8202f">ENG</span>` : ''}${r.map(x => `<span style="background:${/^(A|H|B|E|M)\d|^C\d/.test(x) ? 'rgba(59,130,246,.35)' : /^S\d/.test(x) ? 'rgba(245,158,11,.3)' : /GS|GEN/.test(x) ? 'rgba(148,163,184,.25)' : 'rgba(255,255,255,.08)'}">${x}</span>`).join('')}${c.push ? `<span style="background:#c8202f">ENG</span>` : ''}</div>
    <div class="kv"><span>Train type</span><span>${c.label}</span></div><div class="kv"><span>Coaches</span><span>${r.length}</span></div><div class="kv"><span>Timetable class</span><span>${t.cls.replace(/_/g, ' ')}</span></div>`;
}
function statsTab(t, s) {
  const total = net.routeLen(t) / 1000, dur = (t.last - t.dep[0]) / 3600; let br = 0, tu = 0, approx = 0, rev = 0;
  for (let i = 0; i < t.st.length - 1; i++) { const h = t.hop[i]; if (h < 0) continue; const q = net.hops[h][3]; if (q === 3) approx++; if (q === 2) rev++; }
  return `<div class="kv"><span>Rail distance</span><span>${Math.round(total).toLocaleString('en-IN')} km</span></div>
    <div class="kv"><span>Journey time</span><span>${Math.floor(dur / 24) ? Math.floor(dur / 24) + 'd ' : ''}${Math.floor(dur % 24)}h ${Math.round(dur * 60 % 60)}m</span></div>
    <div class="kv"><span>Average speed</span><span>${Math.round(total / dur)} km/h</span></div>
    <div class="kv"><span>Stops</span><span>${t.st.length}</span></div>
    ${s ? `<div class="kv"><span>Heading</span><span>${['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(s.hd / 45) % 8]} · ${Math.round(s.hd)}°</span></div><div class="kv"><span>Location</span><span>${s.lat.toFixed(4)}° N, ${s.lon.toFixed(4)}° E</span></div>` : ''}
    <div class="kv"><span>Track shown</span><span>${approx ? `${approx} section${approx > 1 ? 's' : ''} approximate` : 'all on mapped track'}${rev ? `, ${rev} with a reversal` : ''}</span></div>
    <div class="note">Speeds between stops are modelled from the timetable: acceleration, cruising and braking. Live reports and GPS replace the model when available.</div>`;
}

// ---------- station board ----------
function showStation(code) {
  const i = net.byCode.get(code), st = net.stations[i]; if (!st) return;
  S.station = code; S.sel = null; S.follow = false; M.setSelected(null); $('#results').innerHTML = ''; $('#q').value = ''; $('#pop').hidden = true;
  history.replaceState(null, '', '#'); ui.openStation(st); M.setRoute({ type: 'FeatureCollection', features: [] });
  M.map.flyTo({ center: [st.lon, st.lat], zoom: Math.max(M.map.getZoom(), 11), duration: 1000 });
  const t0 = now(), p = istParts(t0), rows = [];
  for (const t of net.trains) { const k = t.st.indexOf(i); if (k < 0) continue;
    for (let back = 0; back <= Math.ceil(t.last / DAY); back++) { const d = new Date(Date.UTC(Math.floor(p.date / 1e4), Math.floor(p.date / 100) % 100 - 1, p.date % 100 - back)), ds = d.getUTCFullYear() * 1e4 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
      if (!net.runsOn(t, ds)) continue; const when = (k ? t.arr[k] : t.dep[k]) - back * DAY - p.sec + (net.delay.get(t.no)?.run === ds ? net.delay.get(t.no).min : 0) * 60;
      if (when > -600 && when < 4 * 3600) rows.push({ t, k, when, at: p.sec + when }); } }
  rows.sort((a, b) => a.when - b.when);
  $('#results').innerHTML = '';
  $('#detail').innerHTML = `<div class="dhead"><div class="dtop"><span class="badge" style="background:#475569">${st.code}</span><span><button id="d-close">✕</button></span></div>
    <div class="dname">${esc(st.name)}</div><div class="dline">${st.n} trains a week pass through${st.state ? ' · ' + esc(st.state) : ''}${st.osm ? '' : ' · position approximate'}</div><div class="acts" style="margin-top:10px"><button class="btn primary" id="st-3d">View in 3D</button></div></div>
    <div class="sect">Next 4 hours</div>${rows.slice(0, 60).map(r => { const c = cls(r.t.cls), last = r.k === r.t.st.length - 1;
      return `<div class="res" data-t="${r.t.no}"><span class="no">${fmtTime(r.at)}</span><div style="flex:1"><div>${r.t.no} ${esc(prettyName(r.t.name))}</div><div class="meta">${last ? 'from ' + esc(net.stations[r.t.st[0]].name) : 'to ' + esc(net.stations[r.t.st.at(-1)].name)}${r.when < 0 ? ' · now' : ''}</div></div><span class="badge" style="background:${c.color}">${c.label}</span></div>`; }).join('') || '<div class="note">No trains in the next 4 hours.</div>'}`;
  $('#d-close').onclick = () => ui.closeSheet();
  $('#st-3d').onclick = () => open3d(null, code);
  document.querySelectorAll('#detail .res').forEach(e => e.onclick = () => select(e.dataset.t));
}

// ---------- live data ----------
document.addEventListener('click', async e => { if (!e.target.closest?.('[data-golive]')) return;
  S.settings = await api('api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ offline: false }) });
  live.retry(); $('#pop').hidden = true; toast('Live data is on'); if (S.sel) renderTrain(true); });
function liveStep() {
  if (!net || !S.settings.liveKey || S.settings.offline || !S.clock.live) return;
  const focus = document.body.classList.contains('in3d') && view3d?.focus || S.sel; // in 3D the followed train comes first
  const sel = focus && S.onboard?.no !== focus ? stateOf(focus) : null;
  const around = (view3d?.nearby || []).map(([, m]) => stateOf(m.t.no)).filter(Boolean).map(s => ({ no: s.t.no, run: s.run }));
  let visible = [];
  if (!document.body.classList.contains('in3d') && M.map.getZoom() >= 6) { const b = M.map.getBounds();
    visible = running.filter(s => s.phase === 'run' && b.contains([s.lon, s.lat])).slice(0, 400).map(s => ({ no: s.t.no, run: s.run })); }
  live.step({ selected: sel && { no: focus, run: sel.run }, around, visible }, S.settings);
}
function liveTitle() {
  if (S.settings.offline) return 'Offline';
  if (!S.settings.liveKey) return 'Timetable only. Add a live data key in Settings.';
  return `${live.rec.size} trains with a live report${live.usage ? ` · ${live.usage.n} requests used this month` : ''} · about ${live.perHour().toFixed(1)} requests an hour available${live.paused ? ' · ' + live.paused : ''}`;
}

// ---------- onboard (GPS only) ----------
function gpsStream() {
  try { const es = new EventSource('api/gps'); es.onmessage = e => { const m = JSON.parse(e.data); if (m.status) S.gpsStatus = m.status; if (m.fix) onFix(m.fix); }; } catch {}
}
let suggested = false;
function onFix(fix) {
  S.gpsFix = fix;
  if (S.onboard) { S.onboard.tracker.update(fix, now()); return; }
  if (!suggested && fix.valid !== false) { suggested = true; const r = suggest(net, fix, now());
    if (r.length) toast(`GPS connected. You may be on ${r[0].t.no} ${r[0].t.name}. Open it and tap "I'm on this train".`, 8000); }
}
function boardTrain(no) {
  const t = net.byNo.get(no), s = net.state(t, now()); const run = s?.run || istParts(now()).date;
  S.onboard = { no, tracker: new Tracker(net, t, run) }; S.follow = true;
  if (S.gpsFix) S.onboard.tracker.update(S.gpsFix, now());
  if (S.settings.gps?.kind === 'none' || !S.settings.gps?.kind) toast('No GPS source set. Open Settings to connect your phone, or use the demo.', 7000);
  renderTrain(true);
}
function leaveTrain() { S.onboard = null; demo.stop(); renderTrain(true); }
// Demo GPS: replays a train's timetable as noisy fixes, with a 90 s tunnel, through the same tracker
const demo = { h: null, stop() { clearInterval(this.h); this.h = null; },
  start(no) { this.stop(); const t = net.byNo.get(no); let k = 0;
    this.h = setInterval(() => { const s = net.state(t, now()); if (!s) return; k++; if (k % 120 > 90) return; // tunnel: 30 s of every 2 min without fixes
      const j = () => (Math.random() - 0.5) * 0.00012; onFix({ valid: true, lat: s.lat + j(), lon: s.lon + j(), kmh: s.v * (0.97 + Math.random() * 0.06), course: s.hd, sats: 9 }); }, 1000); } };

// ---------- 3D ----------
let view3d = null;
async function open3d(no, station) {
  ui.closeSheet(); $('#pop').hidden = true;
  $('#v3load').hidden = false; $('#v3').hidden = false; $('#three').hidden = false;
  const { View3D } = await import('./three/view.js');
  view3d = view3d || new View3D($('#three'), { net, pack, now, stateOf, setClock, clock: S.clock, toast, onboard: () => S.onboard, live: () => live, liveWhy: () => S.settings.offline ? 'offline mode is on' : !S.settings.liveKey ? 'no live key' : live.paused || 'asking RailRadar…' });
  document.body.classList.add('in3d'); await (station ? view3d.openStation(station) : view3d.open(no));
}
function close3d() { view3d?.close(); $('#v3').hidden = true; $('#three').hidden = true; document.body.classList.remove('in3d'); }

// ---------- popovers ----------
function popover(which) {
  const pop = $('#pop'); if (!pop.hidden && pop.dataset.which === which) { pop.hidden = true; return; }
  pop.dataset.which = which; pop.hidden = false;
  if (which === 'time') {
    const p = istParts(now()), v = new Date(now() + 5.5 * 3600e3).toISOString().slice(0, 16);
    pop.innerHTML = `<h3>Time</h3><label><input type="radio" name="tm" value="live" ${S.clock.live ? 'checked' : ''}> Live (now)</label><label><input type="radio" name="tm" value="set" ${S.clock.live ? '' : 'checked'}> Pick a time (IST)</label>
      <input type="datetime-local" id="tm-at" value="${v}"><h4>Playback speed</h4><div class="chips">${[1, 10, 60, 300, 1800].map(r => `<button class="chip ${S.clock.rate === r && !S.clock.live ? 'on' : ''}" data-r="${r}">${r}×</button>`).join('')}</div>`;
    pop.querySelectorAll('input[name=tm]').forEach(r => r.onchange = () => { if (r.value === 'live') setClock({ live: true, rate: 1 }); else setClock({ live: false }); lastFull = 0; });
    $('#tm-at').onchange = e => { const t = Date.parse(e.target.value + ':00Z') - 5.5 * 3600e3; Object.assign(S.clock, { live: false, at: t, base: Date.now() }); lastFull = 0; popover('time'); popover('time'); };
    pop.querySelectorAll('[data-r]').forEach(b => b.onclick = () => { setClock({ live: false, rate: +b.dataset.r, paused: false }); popover('time'); popover('time'); });
  } else if (which === 'filter') {
    const counts = {}; for (const s of running) counts[s.t.cls] = (counts[s.t.cls] || 0) + 1;
    pop.innerHTML = `<h3>Show trains</h3><div class="chips">${Object.entries(CLASSES).map(([k, c]) => `<button class="chip ${S.hidden.has(k) ? '' : 'on'}" data-k="${k}"><i style="background:${c.color}"></i>${c.label} <small>${counts[k] || 0}</small></button>`).join('')}</div>
      <p><button class="btn" id="f-all">Show all</button> <button class="btn" id="f-long">Long-distance only</button></p>`;
    const save = () => { localStorage.setItem('hidden', JSON.stringify([...S.hidden])); popover('filter'); popover('filter'); };
    pop.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { S.hidden.has(b.dataset.k) ? S.hidden.delete(b.dataset.k) : S.hidden.add(b.dataset.k); save(); });
    $('#f-all').onclick = () => { S.hidden.clear(); save(); }; $('#f-long').onclick = () => { S.hidden = new Set(['emu', 'memu', 'demu', 'passenger', 'parcel', 'toy_train']); save(); };
  } else if (which === 'layers') {
    const L = [['sat', `Satellite imagery (${esc((S.settings.imageryInfo?.name || 'Sentinel-2').split(' · ')[0])})`], ['hills', 'Terrain shading'], ['tracks', 'Railway tracks'], ['stations', 'Stations'], ['station-labels', 'Station names'], ['states', 'State borders']];
    pop.innerHTML = `<h3>Map layers</h3>${L.map(([id, n]) => `<label><input type="checkbox" data-l="${id}" ${M.map.getLayoutProperty(id, 'visibility') !== 'none' ? 'checked' : ''}> ${n}</label>`).join('')}<p>Imagery and terrain are saved on this PC as you look around, so they work offline later. Download a whole region in Settings.</p>`;
    pop.querySelectorAll('[data-l]').forEach(c => c.onchange = () => { M.layer(c.dataset.l, c.checked); if (c.dataset.l === 'tracks') M.layer('tracks-case', c.checked); });
  } else if (which === 'settings') settingsPop(pop);
}
async function settingsPop(pop) {
  const st = S.settings, g = st.gps || {}, job = await api('api/offline').catch(() => ({}));
  pop.innerHTML = `<h3>Settings</h3>
    <h4>Live train data</h4><p>Optional. A RailRadar API key adds live delays. Lohpath spreads your plan's requests over the month: first the train you open, and on bigger plans the trains around it and on screen.${live.usage ? ` Used ${live.usage.n} this month.` : ''}</p>
    <label>Requests a month on your plan <select id="s-plan">${[[500, 'Free · 500'], [30000, 'Developer · 30,000'], [100000, 'Growth · 100,000']].map(([v, n]) => `<option value="${v}" ${+(st.livePlan || 500) === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <input type="password" id="s-key" placeholder="${st.liveKey ? 'Key saved (' + esc(st.liveKey) + ')' : 'RailRadar API key'}">
    <p id="s-kstat">${st.offline && st.liveKey ? 'Not live: offline mode is on. <button class="btn" data-golive>Go live</button>' : st.liveKey ? esc(live.paused ? 'Last request: ' + live.paused : live.usage ? 'Working' : '') : ''}</p>
    <h4>Satellite imagery</h4><p>Sentinel-2 is free at 10 m. For street-level detail use a licensed provider. Bhuvan imagery is owned by NRSC/ISRO and is for viewing only unless NRSC authorises other use in writing; they provide the service address, layer and key with that authorisation. The key stays on this PC and is never shown to the page.</p>
    <select id="s-imp">${Object.entries(st.providers || { sentinel: { name: 'Sentinel-2' } }).map(([k, v]) => `<option value="${k}">${esc(v.name)}</option>`).join('')}</select>
    <div id="s-imx"><input type="text" id="s-imurl" placeholder="Tile address with {z} {x} {y}, or WMS with {bbox} and {layer}" value="${esc(st.imagery?.url || '')}">
    <div class="row" style="margin-top:8px"><input type="text" id="s-imlayer" placeholder="Layer name" value="${esc(st.imagery?.layer || '')}"><input type="number" id="s-immax" placeholder="Top zoom" value="${esc(st.imagery?.max || '')}"></div>
    <div class="row" style="margin-top:8px"><input type="password" id="s-imkey" placeholder="${st.imagery?.key ? 'Key saved (' + esc(st.imagery.key) + ')' : 'Access key or token'}"><input type="text" id="s-imhdr" placeholder="Key header (blank: key goes in {key})" value="${esc(st.imagery?.keyHeader || '')}"></div>
    <input type="text" id="s-imattr" placeholder="Credit line shown on the map" value="${esc(st.imagery?.attribution || '')}" style="margin-top:8px"></div>
    <p><button class="btn" id="s-imtest">Save and test imagery</button> <span id="s-imres"></span></p>
    <h4>GPS for onboard mode</h4><p>Turn on your phone's hotspot and connect this PC to it. Use an Android app that shares GPS as NMEA over the network (for example "Share GPS"), then pick how it connects.</p>
    <select id="s-gk"><option value="none">Off</option><option value="tcp">Phone is a TCP server (we connect to it)</option><option value="udp">Phone sends UDP to this PC</option></select>
    <div class="row" style="margin-top:8px"><input type="text" id="s-host" placeholder="Phone IP" value="${esc(g.host || '192.168.43.1')}"><input type="number" id="s-port" placeholder="Port" value="${esc(g.port || 50000)}"><input type="number" id="s-udp" placeholder="UDP port" value="${esc(g.udpPort || 10110)}"></div>
    <p id="s-gstat">Status: ${esc(S.gpsStatus)}${S.gpsFix ? ` · last fix ${S.gpsFix.lat.toFixed(4)}, ${S.gpsFix.lon.toFixed(4)}` : ''}</p>
    <p><button class="btn" id="s-demo">${demo.h ? 'Stop demo GPS' : 'Demo GPS on the selected train'}</button></p>
    <h4>Offline</h4><label><input type="checkbox" id="s-off" ${st.offline ? 'checked' : ''}> Offline mode: never use the internet (also stops live delays)</label><p>Download terrain and satellite imagery for the map view (zoom 3–9, about 250 MB) and for 3D along the selected train's route.</p>
    <p><button class="btn" id="s-dl-india">All India, map detail</button> <button class="btn" id="s-dl-route" ${S.sel ? '' : 'disabled'}>Selected train's route, 3D detail</button></p>
    <p id="s-job">${job.running ? `Downloading ${job.done} of ${job.total}…` : job.total ? `Last download: ${job.done - job.failed} of ${job.total} tiles` : ''}</p>
    <p><button class="btn primary" id="s-save">Save</button></p>`;
  $('#s-gk').value = g.kind || 'none';
  $('#s-imp').value = st.imagery?.provider || 'sentinel';
  const imx = () => { $('#s-imx').hidden = $('#s-imp').value === 'sentinel'; const P = st.providers?.[$('#s-imp').value]; $('#s-imurl').placeholder = P?.url ? 'Default: ' + P.url.slice(0, 60) + '…' : 'Tile address with {z} {x} {y}, or WMS with {bbox} and {layer}'; };
  $('#s-imp').onchange = imx; imx();
  const imBody = () => { const b = { provider: $('#s-imp').value, url: $('#s-imurl').value.trim(), layer: $('#s-imlayer').value.trim(), max: +$('#s-immax').value || 0, keyHeader: $('#s-imhdr').value.trim(), attribution: $('#s-imattr').value.trim() };
    if ($('#s-imkey').value.trim()) b.key = $('#s-imkey').value.trim(); return b; };
  $('#s-imtest').onclick = async () => { $('#s-imres').textContent = 'Testing…';
    S.settings = await api('api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ imagery: imBody() }) });
    const r = await api('api/imagery-test').catch(e => ({ ok: false, error: String(e) }));
    $('#s-imres').textContent = r.ok ? `Working · zoom ${r.zoom} tile received` : r.note === 'placeholder' ? 'Not working · the provider answered "data not available" (this address needs NRSC authorisation, or has no imagery here)' : `Not working · ${r.status ? 'server answered ' + r.status + (r.status === 401 || r.status === 403 ? ' (needs authorisation or a key)' : '') : r.error || 'no answer'}`;
    if (r.ok) { M.setImagery(S.settings.imageryInfo); window.__imagery = S.settings.imageryInfo; updateCredit(); } };
  $('#s-save').onclick = async () => { const body = { imagery: imBody(), offline: $('#s-off').checked, livePlan: +$('#s-plan').value, gps: { kind: $('#s-gk').value, host: $('#s-host').value.trim(), port: +$('#s-port').value, udpPort: +$('#s-udp').value } };
    if ($('#s-key').value.trim()) { body.liveKey = $('#s-key').value.trim(); body.offline = false; }   // adding a key means you want live data
    S.settings = await api('api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); M.setImagery(S.settings.imageryInfo); window.__imagery = S.settings.imageryInfo; updateCredit(); if (body.liveKey) live.retry(); toast(body.liveKey ? 'Key saved · open a running train to see its live delay' : 'Settings saved'); pop.hidden = true; };
  $('#s-demo').onclick = () => { if (demo.h) { demo.stop(); toast('Demo GPS stopped'); } else if (!S.sel) toast('Open a running train first'); else { demo.start(S.sel); boardTrain(S.sel); toast('Demo GPS: replaying this train with noise and tunnels'); } pop.hidden = true; };
  const dl = body => api('api/offline', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(() => { toast('Download started; it continues in the background'); pop.hidden = true; });
  $('#s-dl-india').onclick = () => dl({ bbox: [68, 6.5, 97.5, 37.2], zooms: [3, 4, 5, 6, 7, 8, 9], sources: ['terrain', 'satellite'] });
  $('#s-dl-route').onclick = () => { const t = net.byNo.get(S.sel); const ll = [...t.st].map(i => [net.stations[i].lon, net.stations[i].lat]);
    dl({ bbox: [Math.min(...ll.map(p => p[0])) - .05, Math.min(...ll.map(p => p[1])) - .05, Math.max(...ll.map(p => p[0])) + .05, Math.max(...ll.map(p => p[1])) + .05], zooms: [10, 11], sources: ['terrain', 'satellite'] }); };
}
// Credits line: map data, borders, terrain and whichever satellite imagery is in use
function updateCredit() {
  const im = S.settings?.imageryInfo, sat = im?.id && im.id !== 'sentinel' ? (im.attribution || 'Imagery: licensed provider') : 'Imagery: Sentinel-2 cloudless (EOX)';
  $('#attrib').innerHTML = `© OpenStreetMap contributors · Borders: DataMeet / Survey of India · Terrain: Mapzen · ${esc(sat)} · <a href="#" id="about" style="color:#7fb2ff">About</a>`;
  $('#about').onclick = e => { e.preventDefault(); about(); };
}
function about() {
  const m = pack.meta, pop = $('#pop'); pop.hidden = false; pop.dataset.which = 'about';
  pop.innerHTML = `<h3>About Lohpath</h3><p>${m.trains.toLocaleString('en-IN')} trains, ${m.stations.toLocaleString('en-IN')} stations. Timetable version ${esc(m.timetable_version)}.</p>
  <p>Positions are estimated from the timetable unless a live report or your GPS is available. Not affiliated with Indian Railways, CRIS or IRCTC. Check official sources before you travel.</p>
  <h4>Data</h4>${m.attribution.map(a => `<p>${esc(a)}</p>`).join('')}<p>Terrain: Mapzen Terrarium on AWS Open Data. Imagery: ${esc(S.settings.imageryInfo?.attribution || 'Sentinel-2 cloudless 2016 by EOX IT Services GmbH (CC BY 4.0, contains modified Copernicus Sentinel data 2016)')}. Live data: RailRadar, when you add a key.</p>`;
}

// ---------- wiring ----------
function wire() {
  const q = $('#q'); q.oninput = () => search(q.value);
  q.onkeydown = e => { if (e.key === 'Enter') { const f = $('#results .res'); if (f) f.click(); } if (e.key === 'Escape') { q.value = ''; search(''); } };
  $('#results').onclick = e => { const r = e.target.closest('.res'); if (!r) return; r.dataset.t ? select(r.dataset.t) : showStation(r.dataset.s); };
  document.addEventListener('keydown', e => { if (e.key === '/' && $('#v3').hidden && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName)) { e.preventDefault(); q.focus(); } if (e.key === 'Escape' && !$('#v3').hidden) close3d(); });
  $('#clockBtn').onclick = () => popover('time'); $('#filterBtn').onclick = () => popover('filter'); $('#layersBtn').onclick = () => popover('layers'); $('#settingsBtn').onclick = () => popover('settings');
  $('#indiaBtn').onclick = () => M.map.flyTo({ center: [80.5, 22.8], zoom: 4.3, pitch: 0, bearing: 0 });
  $('#nearBtn').onclick = () => { if (S.gpsFix) M.map.flyTo({ center: [S.gpsFix.lon, S.gpsFix.lat], zoom: 11 }); else toast('No GPS yet. Connect your phone in Settings.'); };
  $('#v3back').onclick = close3d;
  M.map.on('dragstart', () => { if (S.follow) { S.follow = false; toast('Stopped following'); } }); // dragging the map means you want to look elsewhere
  M.map.on('click', e => { if (!e.originalEvent.cancelBubble) $('#pop').hidden = true; });
  window.addEventListener('hashchange', () => { if (location.hash.startsWith('#train=') && location.hash.slice(7) !== S.sel) select(location.hash.slice(7)); });
  window.lohpath?.onOpenTrain?.(no => select(no));
}
window.__lohpath = { hero: async (...a) => (await import('./three/hero.js')).heroImage(...a), S, select, open3d, close3d, get view() { return view3d; }, get net() { return net; }, get map() { return M?.map; }, demo };
boot().catch(e => { console.error(e); document.body.insertAdjacentHTML('beforeend', `<div class="toast">Could not start: ${esc(e.message)}</div>`); });
