// Rail graph with direction-aware routing. Trains cannot turn sharply at switches, and prefer the left track.
export const R = 6371008.8, RAD = Math.PI / 180;
export const dist = (a, b) => { const x = (b[0]-a[0])*RAD*Math.cos((a[1]+b[1])/2*RAD), y = (b[1]-a[1])*RAD; return Math.hypot(x, y)*R; };
const head = (a, b) => Math.atan2((b[0]-a[0])*Math.cos(a[1]*RAD), b[1]-a[1]);
const angle = (a, b) => { let d = Math.abs(a-b) % (2*Math.PI); return d > Math.PI ? 2*Math.PI-d : d; };
const MAXTURN = 50*RAD, CELL = 0.01;
const key = (x, y) => Math.floor(x/CELL)*100000 + Math.floor(y/CELL);
class Heap { constructor(){this.k=[];this.v=[];} get size(){return this.k.length;}
  push(k,v){const K=this.k,V=this.v;let i=K.length;K.push(k);V.push(v);while(i){const p=(i-1)>>1;if(K[p]<=k)break;K[i]=K[p];V[i]=V[p];i=p;}K[i]=k;V[i]=v;}
  pop(){const K=this.k,V=this.v,r=V[0],rk=K[0],k=K.pop(),v=V.pop(),n=K.length;if(n){let i=0;for(;;){let c=2*i+1;if(c>=n)break;if(c+1<n&&K[c+1]<K[c])c++;if(K[c]>=k)break;K[i]=K[c];V[i]=V[c];i=c;}K[i]=k;V[i]=v;}this.lastKey=rk;return r;} }
export class RailGraph {
  // ways: [{n:[node index], t:{tags}}], xy(i) -> [lon,lat]
  constructor(ways, xy, { gap = 0 } = {}) {
    const use = new Map();
    for (const w of ways) w.n.forEach((n, i) => use.set(n, (use.get(n) || 0) + (i === 0 || i === w.n.length-1 ? 2 : 1)));
    this.e = []; this.out = new Map();
    for (const w of ways) { let s = 0;
      for (let i = 1; i < w.n.length; i++) if (i === w.n.length-1 || use.get(w.n[i]) > 1) { this.#add(w.n.slice(s, i+1), w, xy); s = i; } }
    this.gaps = gap > 0 ? this.#bridge(xy, gap) : 0;
    this.#grid(); this.#sides();
  }
  #add(n, w, xy) {
    const g = n.map(xy), c = [0]; for (let i = 1; i < g.length; i++) c.push(c[i-1]+dist(g[i-1], g[i]));
    const len = c.at(-1); if (!(len > 0)) return;
    // heading measured about 15 m in, so tiny digitising kinks at switches do not matter
    const at = d => { let i = 1; while (i < c.length-1 && c[i] < d) i++; return g[i]; }, ta = d => { let i = g.length-2; while (i > 0 && len-c[i] < d) i--; return g[i]; };
    const id = this.e.length, hs = head(g[0], at(15)), ht = head(ta(15), g.at(-1)), sv = w.t.service;
    const f = (sv === 'yard' ? 3 : sv === 'siding' ? 1.6 : sv === 'spur' ? 4 : sv === 'crossover' ? 1.1 : 1) * (w.t.usage === 'industrial' || w.t.usage === 'military' ? 3 : 1);
    this.e.push({ a: n[0], b: n.at(-1), g, c, len, hs, ht, f, w, left: 1, right: 1 });
    for (const [v, d] of [[n[0], id*2], [n.at(-1), id*2+1]]) { if (!this.out.has(v)) this.out.set(v, []); this.out.get(v).push(d); }
  }
  // Join track ends that stop just short of other track (mapping gaps), as dearer connector edges
  #bridge(xy, gap) { const ends = new Map(), k = p => key(p[0], p[1]); let n = 0;
    for (const [v, L] of this.out) { const p = xy(v), q = k(p); if (!ends.has(q)) ends.set(q, []); ends.get(q).push([v, p, L.length]); }
    for (const [v, L] of [...this.out]) { if (L.length !== 1) continue; const p = xy(v); let best = null;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [u, q] of ends.get(key(p[0]+i*CELL, p[1]+j*CELL)) || []) {
        if (u === v || this.end(L[0]) === u) continue; const d = dist(p, q); if (d <= gap && (!best || d < best[1])) best = [u, d]; }
      if (best) { this.#add([v, best[0]], { t: { connector: 1 } }, xy); this.e.at(-1).f = 2; n++; } }
    return n; }
  // directed edge d: even = drawn direction, odd = reversed
  hin(d) { const e = this.e[d>>1]; return d&1 ? e.ht+Math.PI : e.hs; }
  hout(d) { const e = this.e[d>>1]; return d&1 ? e.hs+Math.PI : e.ht; }
  end(d) { const e = this.e[d>>1]; return d&1 ? e.a : e.b; }
  cost(d) { const e = this.e[d>>1]; return e.len*e.f*(d&1 ? e.right : e.left); }
  #grid() { this.cells = new Map(); this.e.forEach((e, id) => { let last = null;
      for (let i = 1; i < e.g.length; i++) { const L = e.c[i]-e.c[i-1], k = Math.max(1, Math.ceil(L/300));
        for (let j = 0; j <= k; j++) { const q = key(e.g[i-1][0]+(e.g[i][0]-e.g[i-1][0])*j/k, e.g[i-1][1]+(e.g[i][1]-e.g[i-1][1])*j/k);
          if (q !== last) { let s = this.cells.get(q); if (!s) this.cells.set(q, s = new Set()); s.add(id); last = q; } } } }); }
  project(id, p) { const e = this.e[id], kx = Math.cos(p[1]*RAD)*RAD*R, ky = RAD*R; let best = { d: Infinity };
    for (let i = 1; i < e.g.length; i++) { const ax = (e.g[i-1][0]-p[0])*kx, ay = (e.g[i-1][1]-p[1])*ky, bx = (e.g[i][0]-p[0])*kx, by = (e.g[i][1]-p[1])*ky, dx = bx-ax, dy = by-ay, q = dx*dx+dy*dy;
      const t = q ? Math.max(0, Math.min(1, -(ax*dx+ay*dy)/q)) : 0, x = ax+t*dx, y = ay+t*dy, d = Math.hypot(x, y);
      if (d < best.d) best = { id, d, s: e.c[i-1]+t*(e.c[i]-e.c[i-1]), h: Math.atan2(dx, dy), x, y, p: [p[0]+x/kx, p[1]+y/ky] }; }
    return best; }
  near(p, r) { const n = Math.ceil(r/900), S = new Set(); for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) for (const id of this.cells.get(key(p[0]+i*CELL, p[1]+j*CELL)) || []) S.add(id);
    return [...S].map(id => this.project(id, p)).filter(q => q.d <= r).sort((a, b) => a.d-b.d); }
  // Left-hand running: make the right-hand track of a parallel pair slightly dearer in each direction
  #sides() { this.e.forEach((e, id) => { if (e.len < 60 || e.f !== 1) return;
      let L = 0, Rr = 0, n = 0; for (const u of [.25, .5, .75]) { const s = e.len*u; let i = 1; while (e.c[i] < s) i++; const t = (s-e.c[i-1])/(e.c[i]-e.c[i-1]||1);
        const p = [e.g[i-1][0]+t*(e.g[i][0]-e.g[i-1][0]), e.g[i-1][1]+t*(e.g[i][1]-e.g[i-1][1])], h = head(e.g[i-1], e.g[i]); n++;
        let l = 0, r = 0; for (const q of this.near(p, 14)) { if (q.id === id || q.d < 2.5 || this.e[q.id].f !== 1) continue; const a = angle(q.h, h); if (Math.min(a, Math.PI-a) > .15) continue;
          (q.x*Math.cos(h)-q.y*Math.sin(h) > 0) ? r = 1 : l = 1; } L += l; Rr += r; }
      e.left = 1+.08*L/n; e.right = 1+.08*Rr/n; }); }
  // Shortest legal run between two points. Either end may start in either direction (trains reverse at stations).
  route(A, B, { max = Infinity, radius = 350, maxTurn = MAXTURN } = {}) {
    let a = [], b = []; for (const r of [radius, 900, 2500]) { if (!a.length) a = this.near(A, r).slice(0, 24); if (!b.length) b = this.near(B, r).slice(0, 24); }
    if (!a.length || !b.length) return { fail: !a.length ? 'no track near start' : 'no track near end' };
    const goal = new Map(b.map(q => [q.id, q])), G = new Map(), from = new Map(), H = new Heap(), bp = B;
    const h = d => { const e = this.e[d>>1]; return Math.max(0, dist(d&1 ? e.g[0] : e.g.at(-1), bp)-2600); }; let best = { c: Infinity }, pops = 0;
    const relax = (d, c, p) => { if (c < (G.get(d) ?? Infinity)) { G.set(d, c); from.set(d, p); H.push(c+h(d), d); } };
    const finish = (d, c0, startS, p) => { const q = goal.get(d>>1); if (!q) return; const e = this.e[d>>1], pos = d&1 ? e.len-q.s : q.s; if (pos < startS) return;
      const c = c0+(pos-startS)*e.f*(d&1 ? e.right : e.left)+q.d*3; if (c < best.c) best = { c, d, p, q }; };
    const S = new Map(a.map(q => [q.id, q]));
    for (const q of a) for (const r of [0, 1]) { const e = this.e[q.id], d = q.id*2+r, s = r ? e.len-q.s : q.s; finish(d, q.d*3, s, -1); relax(d, q.d*3+(e.len-s)*this.cost(d)/e.len, -1); }
    while (H.size) { const d = H.pop(); if (H.lastKey >= best.c) break; const c = G.get(d); if (H.lastKey > c+h(d)+1e-6) continue; if (c > max || ++pops > 3e6) break;
      const ho = this.hout(d); for (const n of this.out.get(this.end(d)) || []) { if (n === (d^1) || angle(ho, this.hin(n)) > maxTurn) continue; finish(n, c, 0, d); relax(n, c+this.cost(n), d); } }
    if (best.c === Infinity) return { fail: 'no legal route' };
    const path = [best.d]; let p = best.p; while (p !== -1) { path.push(p); p = from.get(p); } path.reverse();
    const q0 = S.get(path[0]>>1), q1 = best.q, pts = []; let len = 0;
    path.forEach((d, i) => { const e = this.e[d>>1], rev = d&1; let s0 = i ? 0 : (rev ? e.len-q0.s : q0.s), s1 = i === path.length-1 ? (rev ? e.len-q1.s : q1.s) : e.len; len += s1-s0;
      if (!i) pts.push(q0.p); const N = e.g.length; for (let k = 0; k < N; k++) { const j = rev ? N-1-k : k, s = rev ? e.len-e.c[j] : e.c[j]; if (s > s0+.01 && s < s1-.01 || (s === e.len && i < path.length-1)) pts.push(e.g[j]); }
      if (i === path.length-1) pts.push(q1.p); });
    return { len, path, pts, snapA: q0.d, snapB: q1.d };
  }
}
