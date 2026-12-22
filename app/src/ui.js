// Glass interface over the map: the train card that slides up when you pick a train, floating widgets around it
// (journey gauge, speed profile, next stops), network widgets when nothing is picked, and the phone-style details sheet.
import { fmtTime, istParts, DAY } from './sim.js';
import { cls } from './classes.js';

const $ = s => document.querySelector(s), esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const fmtIn = m => m < 1 ? 'now' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
// The timetable cuts names at 15 characters; finish the common words it cuts
export const prettyName = n => n.replace(/\bRaj$/i, 'Rajdhani').replace(/\bAc\b/g, 'AC').replace(/\bSf Exp\b/i, 'Superfast Express').replace(/\bExpres?$|\bExp$|\bExpr$/i, 'Express').replace(/\bSupfst\b|\bSf\b/gi, 'Superfast').replace(/\bSpl$/i, 'Special').replace(/\bPass$|\bPassen?g?e?r?$/i, 'Passenger').replace(/\bJn\b/g, 'Junction');
const short = n => n.replace(/\bJunction\b/, 'Jn').replace(/\bTerminus\b/, 'T').replace(/\bCentral\b/, 'Ctrl');
const delayWord = d => d == null ? 'Timetable' : Math.abs(d) < 1 ? 'On time' : d > 0 ? `+${Math.round(d)} min` : `${Math.round(d)} min`;
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ymd = d => ({ y: Math.floor(d / 1e4), m: Math.floor(d / 100) % 100, d: d % 100 });
const addDays = (d, k) => { const p = ymd(d), x = new Date(Date.UTC(p.y, p.m - 1, p.d + k)); return x.getUTCFullYear() * 1e4 + (x.getUTCMonth() + 1) * 100 + x.getUTCDate(); };
const dateLabel = d => { const p = ymd(d), x = new Date(Date.UTC(p.y, p.m - 1, p.d)); return { dow: DOW[(x.getUTCDay() + 6) % 7], day: p.d, mon: MON[p.m - 1] }; };

// ---------- small SVG pieces ----------
export function gauge(pct, { color = 'var(--gold)', size = 190 } = {}) {
  const r = 78, c = Math.PI * r, p = Math.max(0, Math.min(1, pct / 100)), a = Math.PI * (1 - p), kx = 100 + r * Math.cos(a), ky = 96 - r * Math.sin(a);
  return `<svg class="gauge" viewBox="0 0 200 110" style="width:${size}px">
    <path d="M22 96 A78 78 0 0 1 178 96" stroke="rgba(255,255,255,.16)" stroke-width="2" stroke-dasharray="3 5" fill="none"/>
    <path d="M22 96 A78 78 0 0 1 178 96" style="stroke:${color}" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-dasharray="${c * p} ${c}"/>
    <circle cx="${kx}" cy="${ky}" r="5" fill="#fff"/><circle cx="${kx}" cy="${ky}" r="10" fill="#fff" opacity=".18"/></svg>`;
}
// Catmull-Rom through points -> smooth SVG path
function smooth(pts) {
  if (pts.length < 2) return ''; let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) { const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    d += ` C${(p1[0] + (p2[0] - p0[0]) / 6).toFixed(1)} ${(p1[1] + (p2[1] - p0[1]) / 6).toFixed(1)} ${(p2[0] - (p3[0] - p1[0]) / 6).toFixed(1)} ${(p2[1] - (p3[1] - p1[1]) / 6).toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`; }
  return d;
}

export function createUi(ctx) {
  const { net, now, stateOf, live } = ctx;
  let cur = null, lastFull = 0, profile = null, netPulse = null, pulseAt = 0;

  // ---------- train card ----------
  function showTrain(no) {
    const t = net.byNo.get(no); if (!t) return; cur = no; profile = speedProfile(t);
    document.body.classList.add('has-train');
    $('#tcard').innerHTML = `
      <div class="tc-head"><span class="tc-dot" style="background:${cls(t.cls).color}"></span>
        <div class="tc-t"><div class="tc-title">${esc(prettyName(t.name))}</div><div class="tc-sub" id="tc-sub"></div></div>
        <button class="tc-ico" id="tc-open" title="All details">↗</button><button class="tc-ico" id="tc-x" title="Close">✕</button></div>
      <div class="tc-route" id="tc-route"></div>
      <div class="tc-grid">
        <div><small>Speed</small><b id="tc-v">–</b><i>km/h</i></div>
        <div><small>Status</small><b id="tc-d">–</b><i id="tc-src"></i></div>
        <div><small>Next stop</small><b id="tc-n">–</b><i id="tc-eta"></i></div>
        <div><small>Covered</small><b id="tc-km">–</b><i id="tc-of"></i></div>
      </div>
      <div class="tc-actions"><button class="primary" id="tc-3d">3D view</button><button id="tc-follow">Follow</button><button id="tc-more">Details & history</button></div>`;
    $('#tc-x').onclick = () => ctx.deselect();
    $('#tc-open').onclick = $('#tc-more').onclick = () => openSheet(no);
    $('#tc-3d').onclick = () => ctx.open3d(no);
    $('#tc-follow').onclick = () => { ctx.toggleFollow(); update(true); };
    update(true);
  }
  function hideTrain() { cur = null; document.body.classList.remove('has-train'); closeSheet(); }

  function update(full) {
    if (!cur) { networkWidgets(); return; }
    const t = net.byNo.get(cur), s = stateOf(cur), total = net.routeLen(t), done = s ? net.along(s) : 0, pct = 100 * done / total, lv = live.fresh(cur, 3 * 3600e3), onb = ctx.onboard();
    const delay = onb ? s?.delay : lv && (!lv.run || lv.run === s?.run) ? lv.min : null;
    const nx = s ? (s.phase === 'halt' || s.phase === 'ready' ? (s.at ?? s.seg) : s.next) : null, nst = nx != null ? net.stations[t.st[nx]] : null;
    const runMs = s ? Date.UTC(Math.floor(s.run / 1e4), Math.floor(s.run / 100) % 100 - 1, s.run % 100) - 5.5 * 3600e3 : 0;
    const eta = s && nst ? runMs + ((nx ? t.arr[nx] : t.dep[nx]) + (s.delay || 0) * 60) * 1000 : 0, mins = Math.max(0, Math.round((eta - now()) / 60000));
    $('#tc-v').textContent = s ? Math.round(s.v) : '–';
    $('#tc-d').textContent = delayWord(delay); $('#tc-d').className = delay > 1 ? 'late' : delay != null ? 'ontime' : '';
    $('#tc-src').textContent = onb ? 'from your GPS' : delay != null ? `live · ${new Date(lv.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}` : 'estimate';
    $('#tc-n').textContent = s ? (s.phase === 'arrived' ? 'Arrived' : short(nst?.name || '')) : 'Not running';
    $('#tc-eta').textContent = s && s.phase !== 'arrived' ? (s.phase === 'halt' ? 'at platform now' : `${fmtTime(((eta - runMs) / 1000) % DAY)} · in ${fmtIn(mins)}`) : '';
    $('#tc-km').textContent = Math.round(done / 1000).toLocaleString('en-IN'); $('#tc-of').textContent = `of ${Math.round(total / 1000).toLocaleString('en-IN')} km`;
    $('#tc-follow').classList.toggle('on', ctx.isFollow()); $('#tc-follow').textContent = ctx.isFollow() ? 'Following' : 'Follow';
    if (!full && performance.now() - lastFull < 1000) { moveMarkers(t, s, pct); return; }
    lastFull = performance.now();
    const p = s ? istParts(runMs + 6 * 3600e3) : null, dl = p ? dateLabel(s.run) : null;
    $('#tc-sub').textContent = `${t.no} · ${cls(t.cls).label}${dl ? ` · ${dl.day} ${dl.mon}` : ''}`;
    const mids = majorStops(t, 1, s); $('#tc-route').innerHTML = [t.st[0], ...mids, t.st.at(-1)].map(i => esc(short(net.stations[i].name))).join(' <em>→</em> ');
    // left: journey gauge
    $('#w-left').innerHTML = `<div class="w glass wg"><div class="w-h">Journey</div><div class="w-s">${esc(short(net.stations[t.st[0]].name))} to ${esc(short(net.stations[t.st.at(-1)].name))}</div>
      <div class="wg-g">${gauge(pct, { color: delay > 15 ? 'var(--late)' : 'var(--ok)' })}<div class="wg-v" id="wg-v">${pct.toFixed(1)}<small>%</small></div></div></div>`;
    // right: speed profile and next stops
    $('#w-right').innerHTML = `<div class="w glass wp"><div class="w-h">Speed profile</div><div class="w-big"><span id="wp-v">${s ? Math.round(s.v) : '–'}</span><small>km/h now</small></div>${profileSvg(profile, done)}</div>
      <div class="w glass wn"><div class="w-h">Next stops <span class="pill">${t.st.length - (nx ?? t.st.length)}</span></div>${nextStops(t, s, nx, runMs)}</div>`;
    moveMarkers(t, s, pct);
  }
  function moveMarkers(t, s, pct) {
    const v = $('#wg-v'); if (v) v.innerHTML = `${pct.toFixed(1)}<small>%</small>`;
    const wv = $('#wp-v'); if (wv && s) wv.textContent = Math.round(s.v);
    const mk = $('#wp-mk'); if (mk && profile && s) { const x = 8 + 284 * net.along(s) / profile.total; mk.setAttribute('transform', `translate(${x.toFixed(1)},0)`); }
  }
  function majorStops(t, n, s) {
    const mid = [...t.st].slice(1, -1).map((i, k) => [i, k + 1]).sort((a, b) => net.stations[b[0]].n - net.stations[a[0]].n).slice(0, n).sort((a, b) => a[1] - b[1]);
    return mid.map(([i]) => i);
  }
  function nextStops(t, s, nx, runMs) {
    if (nx == null || !s) return '<div class="w-s">Not running now</div>';
    const rows = [];
    for (let i = nx; i < t.st.length && rows.length < 4; i++) {
      const st = net.stations[t.st[i]], at = (i ? t.arr[i] : t.dep[i]) + (s.delay || 0) * 60, ms = runMs + at * 1000, d = dateLabel(istParts(ms).date), halt = i && i < t.st.length - 1 ? Math.round((t.dep[i] - t.arr[i]) / 60) : 0;
      rows.push(`<div class="ns"><div class="ns-d"><small>${d.dow}</small>${fmtTime(at % DAY)}</div><div class="ns-n"><div>${esc(short(st.name))}</div><small>${st.code}${halt ? ` · ${halt} min halt` : i === t.st.length - 1 ? ' · terminus' : ''}</small></div><div class="ns-in">${fmtIn(Math.max(0, Math.round((ms - now()) / 60000)))}</div></div>`);
    }
    return rows.join('');
  }
  // planned speed between stops along the route (from the timetable), for the profile chart
  function speedProfile(t) {
    const total = net.routeLen(t), c = t._cum, pts = [], bars = [];
    for (let i = 0; i < t.st.length - 1; i++) { const L = c[i + 1] - c[i], T = t.arr[i + 1] - t.dep[i]; if (L <= 0 || T <= 0) continue; pts.push([(c[i] + c[i + 1]) / 2, L / T * 3.6]); }
    const vmax = Math.max(60, ...pts.map(p => p[1])), labels = majorStops(t, 3).map(i => ({ name: net.stations[i].code, m: c[t.st.indexOf(i)] }));
    for (let k = 0; k < 70; k++) { const m = total * (k + 0.5) / 70; let v = 0; for (let i = 0; i < t.st.length - 1; i++) if (c[i] <= m && m < c[i + 1]) { const T = t.arr[i + 1] - t.dep[i]; v = T > 0 ? (c[i + 1] - c[i]) / T * 3.6 : 0; break; } bars.push(v); }
    return { total, pts, vmax, labels, bars };
  }
  function profileSvg(P, done) {
    if (!P || !P.pts.length) return '';
    const X = m => 8 + 284 * m / P.total, Y = v => 92 - 70 * v / P.vmax;
    const bars = P.bars.map((v, k) => `<line x1="${(8 + 284 * (k + 0.5) / 70).toFixed(1)}" x2="${(8 + 284 * (k + 0.5) / 70).toFixed(1)}" y1="96" y2="${Y(v * (0.55 + 0.45 * ((k * 37) % 10) / 10)).toFixed(1)}" stroke="rgba(255,255,255,${X(P.total * (k + 0.5) / 70) < X(done) ? 0.22 : 0.08})" stroke-width="1.4"/>`).join('');
    const line = smooth([[8, Y(P.pts[0][1])], ...P.pts.map(([m, v]) => [X(m), Y(v)]), [292, Y(P.pts.at(-1)[1])]]);
    return `<svg class="wp-svg" viewBox="0 0 300 122">${bars}
      <path d="${line}" style="stroke:var(--gold)" stroke-width="1.8" fill="none"/>
      ${P.labels.map(l => `<text x="${X(l.m).toFixed(1)}" y="118" text-anchor="middle">${esc(l.name)}</text>`).join('')}
      <g id="wp-mk" transform="translate(${X(done).toFixed(1)},0)"><line y1="12" y2="96" style="stroke:var(--accent)" stroke-width="1.4"/><circle cy="12" r="4" style="fill:var(--accent)"/><circle cy="12" r="9" style="fill:var(--accent)" opacity=".25"/></g></svg>`;
  }

  // ---------- network widgets (nothing selected) ----------
  function networkWidgets() {
    if (performance.now() - lastFull < 2000) return; lastFull = performance.now();
    const t0 = now();
    if (!netPulse || Math.abs(t0 - pulseAt) > 10 * 60e3) { pulseAt = t0; netPulse = null; setTimeout(() => { // trains running at each hour of the last day, from the timetable
      const p = istParts(t0), midnight = t0 - p.sec * 1000, pts = []; for (let h = 0; h <= 24; h++) pts.push(net.running(midnight + h * 3600e3).length); netPulse = pts; lastFull = 0; }, 50); }
    const run = ctx.running(), moving = run.filter(s => s.phase === 'run').length, liveN = run.filter(s => live.fresh(s.t.no)).length, cov = run.length ? 100 * liveN / run.length : 0;
    const P = netPulse, hNow = istParts(t0).sec / 3600;
    let chart = '';
    if (P) { const mx = Math.max(...P), X = h => 8 + 284 * h / 24, Y = v => 92 - 66 * v / mx;
      chart = `<svg class="wp-svg" viewBox="0 0 300 122">${P.map((v, h) => `<line x1="${X(h)}" x2="${X(h)}" y1="96" y2="${Y(v)}" stroke="rgba(255,255,255,.1)" stroke-width="5"/>`).join('')}
        <path d="${smooth(P.map((v, h) => [X(h), Y(v)]))}" style="stroke:var(--gold)" stroke-width="1.8" fill="none"/>
        ${[0, 6, 12, 18, 24].map(h => `<text x="${X(h)}" y="118" text-anchor="middle">${String(h % 24).padStart(2, '0')}:00</text>`).join('')}
        <g transform="translate(${X(hNow).toFixed(1)},0)"><line y1="12" y2="96" style="stroke:var(--accent)" stroke-width="1.4"/><circle cy="12" r="4" style="fill:var(--accent)"/></g></svg>`; }
    $('#w-left').innerHTML = `<div class="w glass wg"><div class="w-h">Live coverage</div><div class="w-s">${liveN ? `${liveN.toLocaleString('en-IN')} train${liveN === 1 ? '' : 's'} with a live report` : ctx.liveHint()}</div>
      <div class="wg-g">${gauge(cov, { color: 'var(--ok)' })}<div class="wg-v">${cov.toFixed(1)}<small>%</small></div></div></div>`;
    $('#w-right').innerHTML = `<div class="w glass wp"><div class="w-h">India now</div><div class="w-big"><span>${run.length.toLocaleString('en-IN')}</span><small>trains on the network · ${moving.toLocaleString('en-IN')} moving</small></div>${chart}</div>`;
  }

  // ---------- details sheet (phone-style) ----------
  async function openSheet(no) {
    const t = net.byNo.get(no); if (!t) return;
    document.body.classList.add('sheet-open'); $('#sheet').hidden = false;
    $('#sh-title').textContent = 'Train details'; $('#sh-hero').innerHTML = `<div class="sh-shimmer"></div>`;
    $('#sheet').dataset.no = no;
    ctx.renderDetails(true);
    $('#sh-scroll').scrollTop = 0;
    try { const { heroImage } = await import('./three/hero.js'); const url = await heroImage(t.cls);
      if ($('#sheet').dataset.no === no) $('#sh-hero').innerHTML = `<img src="${url}" alt=""><div class="sh-cap"><b>${esc(prettyName(t.name))}</b><span>${t.no} · ${cls(t.cls).label}</span></div>`; } catch (e) { console.warn('hero', e); $('#sh-hero').innerHTML = ''; }
  }
  // a station's board uses the same sheet
  function openStation(st) {
    cur = null; document.body.classList.remove('has-train'); document.body.classList.add('sheet-open'); lastFull = 0;
    $('#sheet').hidden = false; $('#sheet').dataset.no = ''; $('#sh-title').textContent = 'Station'; $('#sh-hero').innerHTML = ''; $('#sh-scroll').scrollTop = 0;
  }
  function closeSheet() { $('#sheet').dataset.no = ''; document.body.classList.remove('sheet-open'); $('#sheet').hidden = true; }

  // previous runs of this train: timetable dates, with the live delay we recorded for each run (stored on this PC)
  function historyTab(t) {
    const today = istParts(now()).date, rows = [], H = live.history(t.no);
    for (let k = 0; k < 21 && rows.length < 14; k++) { const d = addDays(today, -k); if (!net.runsOn(t, d)) continue; const r = H[d], dl = dateLabel(d), s = stateOf(t.no);
      const running = s && s.run === d && s.phase !== 'arrived', w = r ? Math.min(100, Math.abs(r.min) / 1.2) : 0;
      rows.push(`<div class="hr"><div class="ns-d"><small>${dl.dow}</small>${dl.day} ${dl.mon}</div><div class="hr-b"><i class="${r && r.min > 15 ? 'late' : 'ok'}" style="width:${r ? Math.max(4, w) : 0}%"></i></div>
        <div class="hr-v ${r ? (r.min > 1 ? 'late' : 'ontime') : ''}">${r ? delayWord(r.min) : running ? 'Running' : 'No report'}</div></div>`); }
    return `<div class="note">Runs in the last three weeks. Delays come from live reports this PC received, kept for 60 days. Full history for every train needs the provider's history plan.</div>${rows.join('') || '<div class="note">This train did not run in the last three weeks.</div>'}`;
  }

  $('#sh-back').onclick = closeSheet; $('#sheet').onclick = e => { if (e.target.id === 'sheet') closeSheet(); };
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet(); });
  return { showTrain, hideTrain, update, openSheet, openStation, closeSheet, historyTab, get current() { return cur; } };
}
