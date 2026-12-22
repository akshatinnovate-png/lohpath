// Track in 3D. Every mapped track near the view is drawn (so trains on other lines show up on their own track).
// Each line gets a buildable height profile (gradient-limited, so valleys become bridges and ridges tunnels),
// then ballast, rails, embankments, bridges, tunnel portals, overhead masts and wires, and platforms.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const STEP = 4;
const GRADE = 0.02, CELL = 32;

// One track line as samples every STEP metres: x, z, ground g, top-of-rail y
export class TrackPath {
  constructor(x, z, flags, gauge) { this.x = x; this.z = z; this.n = x.length; this.g = new Float32Array(this.n); this.y = new Float32Array(this.n); this.flags = flags; this.gauge = gauge; this.kinds = new Uint8Array(this.n); }
  classify(F) { // per sample: 0 ground, 1 bridge, 2 tunnel
    const k = this.kinds;
    for (let i = 0; i < this.n; i++) { const d = this.y[i] - this.g[i]; k[i] = (this.flags & F.tunnel) || d < -8 ? 2 : (this.flags & F.bridge) || d > 4 ? 1 : 0; }
    if (this.flags & (F.bridge | F.tunnel)) return;
    let a = 0; // fold very short runs into their neighbours so there is no 10 m bridge every few hundred metres
    for (let i = 1; i <= this.n; i++) if (i === this.n || k[i] !== k[a]) { if (i - a < 6 && a > 0 && i < this.n && k[a - 1] === k[i]) k.fill(k[i], a, i); a = i; }
  }
}

// Resample a lon/lat polyline every STEP metres, keeping the parts inside a square of half-size R around the frame origin
export function resample(ll, frame, R) {
  const out = []; let cur = null, carry = 0;
  for (let i = 0; i + 3 < ll.length; i += 2) {
    const ax = frame.x(ll[i]), az = frame.z(ll[i + 1]), bx = frame.x(ll[i + 2]), bz = frame.z(ll[i + 3]), L = Math.hypot(bx - ax, bz - az);
    if (!L) continue;
    let s = carry;
    for (; s <= L; s += STEP) { const x = ax + (bx - ax) * s / L, z = az + (bz - az) * s / L;
      if (Math.abs(x) > R || Math.abs(z) > R) { if (cur && cur.length >= 6) out.push(cur); cur = null; continue; }
      (cur ||= []).push(x, z); }
    carry = s - L;
  }
  if (cur && cur.length >= 6) out.push(cur);
  return out;
}

export function profile(p, ground) {
  const n = p.n; for (let i = 0; i < n; i++) p.g[i] = ground(p.x[i], p.z[i]);
  const sm = box(p.g, 5), F = new Float32Array(n), B = new Float32Array(n), d = GRADE * STEP;
  F[0] = sm[0]; for (let i = 1; i < n; i++) F[i] = Math.min(F[i - 1] + d, Math.max(F[i - 1] - d, sm[i]));
  B[n - 1] = sm[n - 1]; for (let i = n - 2; i >= 0; i--) B[i] = Math.min(B[i + 1] + d, Math.max(B[i + 1] - d, sm[i]));
  const top = box(F.map((f, i) => Math.max(f, B[i])), 10);
  for (let i = 0; i < n; i++) p.y[i] = top[i] + 1.5;
}
function box(a, r) { const n = a.length, o = new Float32Array(n), q = new Float64Array(n + 1); for (let i = 0; i < n; i++) q[i + 1] = q[i] + a[i];
  for (let i = 0; i < n; i++) { const lo = Math.max(0, i - r), hi = Math.min(n, i + r + 1); o[i] = (q[hi] - q[lo]) / (hi - lo); } return o; }

// Spatial index of all track samples: train heights, terrain shaping, keeping trees off the line
export class TrackField {
  constructor() { this.cells = new Map(); }
  #key(i, j) { return (i + 32768) * 65536 + (j + 32768); }
  add(p) { for (let i = 0; i < p.n; i++) { const k = this.#key(Math.floor(p.x[i] / CELL), Math.floor(p.z[i] / CELL)); let c = this.cells.get(k); if (!c) this.cells.set(k, c = []); c.push(p, i); } }
  nearest(x, z, r = 30) { let bp = null, bi = 0, bd = r * r; const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL), k = Math.ceil(r / CELL);
    for (let a = -k; a <= k; a++) for (let b = -k; b <= k; b++) { const c = this.cells.get(this.#key(ci + a, cj + b)); if (!c) continue;
      for (let q = 0; q < c.length; q += 2) { const p = c[q], i = c[q + 1], dx = p.x[i] - x, dz = p.z[i] - z, dd = dx * dx + dz * dz; if (dd < bd) { bd = dd; bp = p; bi = i; } } }
    if (!bp) return null;
    // interpolate the height along the line for smooth motion
    const j = bi + 1 < bp.n ? bi + 1 : bi - 1, ux = bp.x[j] - bp.x[bi], uz = bp.z[j] - bp.z[bi], L2 = ux * ux + uz * uz || 1, f = Math.max(0, Math.min(1, ((x - bp.x[bi]) * ux + (z - bp.z[bi]) * uz) / L2));
    return { p: bp, i: bi, d: Math.sqrt(bd), top: bp.y[bi] + (bp.y[j] - bp.y[bi]) * f, kind: bp.kinds[bi] }; }
  // Average heights where lines meet or run side by side, so junctions and parallel tracks line up
  blend() { const upd = [];
    for (const c of this.cells.values()) for (let q = 0; q < c.length; q += 2) { const p = c[q], i = c[q + 1]; let s = 0, w = 0;
      this.#each(p.x[i], p.z[i], 8, (pp, j, d) => { const k = 1 - d / 8; s += pp.y[j] * k; w += k; }); upd.push(p, i, s / w); }
    for (let q = 0; q < upd.length; q += 3) upd[q].y[upd[q + 1]] = upd[q + 2]; }
  #each(x, z, r, fn) { const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const c = this.cells.get(this.#key(ci + a, cj + b)); if (!c) continue;
      for (let q = 0; q < c.length; q += 2) { const p = c[q], i = c[q + 1], d = Math.hypot(p.x[i] - x, p.z[i] - z); if (d < r) fn(p, i, d); } } }
  // Terrain height after earthworks: cut or fill to the formation with 1:1.6 side slopes. Bridges and tunnels keep the real ground.
  shape(x, z, h) { const t = this.nearest(x, z, 45); if (!t || t.kind) return h; const bed = t.top - 1.6;
    if (t.d < 7.5) return bed;
    const w = (t.d - 7.5) / 1.6; return h > bed ? Math.min(h, bed + w) : Math.max(h, bed - w); }
}

// ---------- materials ----------
let M = null;
export function materials() {
  if (M) return M;
  const tex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  const grit = (g, w, h, base, spread) => { const d = g.createImageData(w, h); for (let i = 0; i < w * h; i++) { const v = (Math.random() - 0.5) * spread;
    d.data[4 * i] = base[0] + v; d.data[4 * i + 1] = base[1] + v; d.data[4 * i + 2] = base[2] + v; d.data[4 * i + 3] = 255; } g.putImageData(d, 0, 0); };
  // Ballast with concrete sleepers painted in: one repeat along the track = 3 m = 5 sleepers
  const ballast = tex(256, 512, (g, w, h) => { grit(g, w, h, [128, 122, 114], 110);
    for (let k = 0; k < 5; k++) { const y = (k + 0.5) * h / 5; g.fillStyle = '#a19f99'; g.fillRect(w * 0.12, y - 20, w * 0.76, 40); g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(w * 0.12, y + 17, w * 0.76, 6);
      g.fillStyle = '#34353a'; for (const x of [0.3, 0.7]) g.fillRect(w * x - 8, y - 13, 16, 26); } });
  const earth = tex(128, 128, (g, w, h) => grit(g, w, h, [124, 108, 84], 50));
  const concrete = tex(128, 128, (g, w, h) => grit(g, w, h, [176, 170, 160], 30));
  M = {
    ballast: new THREE.MeshStandardMaterial({ map: ballast, roughness: 0.95 }),
    earth: new THREE.MeshStandardMaterial({ map: earth, roughness: 1, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 }),
    rail: new THREE.MeshStandardMaterial({ color: 0xc9cdd3, metalness: 0.95, roughness: 0.22 }),
    railWeb: new THREE.MeshStandardMaterial({ color: 0x5b4334, metalness: 0.4, roughness: 0.8 }),
    concrete: new THREE.MeshStandardMaterial({ map: concrete, roughness: 0.85 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x8b96a3, metalness: 0.65, roughness: 0.4 }),
    arch: new THREE.MeshStandardMaterial({ color: 0xa33a2c, metalness: 0.5, roughness: 0.45 }),
    truss: new THREE.MeshStandardMaterial({ color: 0x9ea6ae, metalness: 0.55, roughness: 0.5 }),   // the silver-grey of Indian river girders
    mast: new THREE.MeshStandardMaterial({ color: 0xa2a8b0, metalness: 0.75, roughness: 0.35 }),
    wire: new THREE.LineBasicMaterial({ color: 0x252525, transparent: true, opacity: 0.8 }),
    portal: new THREE.MeshStandardMaterial({ map: concrete, color: 0xc4b8a6, roughness: 0.9 }),
    dark: new THREE.MeshBasicMaterial({ color: 0x030303 }),
    platform: new THREE.MeshStandardMaterial({ map: concrete, color: 0xd8d2c6, roughness: 0.8 }),
    roof: new THREE.MeshStandardMaterial({ color: 0x6f7c8a, metalness: 0.5, roughness: 0.5, side: THREE.DoubleSide }),
  };
  return M;
}

// Sweep a cross-section along samples [a, b]. prof: [[offset to the right, dy]]. v coordinate in metres / vScale; u by profile index or offset / uScale.
function sweep(p, prof, a, b, vScale = 1, uScale = 0) {
  const pos = [], uv = [], idx = [], m = prof.length; let row = 0;
  for (let i = a; i <= b; i++) {
    const i0 = Math.max(0, i - 1), i1 = Math.min(p.n - 1, i + 1), dx = p.x[i1] - p.x[i0], dz = p.z[i1] - p.z[i0], L = Math.hypot(dx, dz) || 1, rx = -dz / L, rz = dx / L;
    for (let j = 0; j < m; j++) { const [o, dy] = prof[j]; pos.push(p.x[i] + rx * o, p.y[i] + dy, p.z[i] + rz * o); uv.push(uScale ? o / uScale : j / (m - 1), i * STEP / vScale); }
    if (row) for (let j = 0; j < m - 1; j++) { const A = (row - 1) * m + j, B = A + 1, C = row * m + j, D = C + 1; idx.push(A, B, C, B, D, C); }
    row++;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
const runsOf = p => { const r = []; let a = 0; for (let i = 1; i <= p.n; i++) if (i === p.n || p.kinds[i] !== p.kinds[a]) { r.push([p.kinds[a], a, Math.min(p.n - 1, i)]); a = i; } return r; };

// Every mesh for a set of paths, merged by material so the scene stays at a few dozen draw calls
export function buildTrack(paths, F) {
  const m = materials(), bins = { ballast: [], earth: [], rail: [], railWeb: [], concrete: [], steel: [], arch: [], portal: [], truss: [] }, wires = [], masts = [], arms = [], darks = [];
  for (const p of paths) {
    const hw = p.gauge / 2 + 0.036, bw = Math.min(1, p.gauge / 1.676 + 0.25);
    for (const [kind, a, b] of runsOf(p)) {
      if (b - a < 1) continue;
      if (kind === 2) { if (a > 0) portal(p, a, 1, bins, darks); if (b < p.n - 1) portal(p, b, -1, bins, darks); continue; }
      bins.ballast.push(sweep(p, [[-3.3 * bw, -1.45], [-2.0 * bw, -0.2], [2.0 * bw, -0.2], [3.3 * bw, -1.45]], a, b, 3));
      for (const o of [-hw, hw]) {
        bins.rail.push(sweep(p, [[o - 0.037, -0.045], [o - 0.037, 0], [o + 0.037, 0], [o + 0.037, -0.045]], a, b, 10));
        bins.railWeb.push(sweep(p, [[o - 0.014, -0.2], [o - 0.014, -0.045], [o + 0.014, -0.045], [o + 0.014, -0.2]], a, b, 10)); }
      if (kind === 0) bins.earth.push(sweep(p, [[-11, -7.6], [-3.3, -1.45], [3.3, -1.45], [11, -7.6]], a, b, 20, 10));
      else bridge(p, a, b, bins);
    }
    if (p.flags & F.electrified) catenary(p, masts, arms, wires);
  }
  const grp = new THREE.Group();
  for (const [k, list] of Object.entries(bins)) if (list.length) { const mesh = new THREE.Mesh(mergeGeometries(list), m[k]); mesh.receiveShadow = true; mesh.castShadow = ['concrete', 'steel', 'arch', 'portal', 'truss'].includes(k); grp.add(mesh); list.forEach(g => g.dispose()); }
  if (darks.length) grp.add(new THREE.Mesh(mergeGeometries(darks), m.dark));
  const inst = (geo, list) => { if (!list.length) return; const im = new THREE.InstancedMesh(geo, m.mast, list.length); list.forEach((mx, i) => im.setMatrixAt(i, mx)); im.castShadow = true; grp.add(im); };
  inst(new THREE.BoxGeometry(0.28, 9, 0.28).translate(0, 4.5 - 1.8, 0), masts); inst(new THREE.BoxGeometry(0.1, 0.1, 3.4).translate(0, 0, 1.7), arms);
  if (wires.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3)); grp.add(new THREE.LineSegments(g, m.wire)); }
  return grp;
}

// Masts every ~56 m on the left of the line, cantilever arm over the track, zig-zag contact wire and sagging catenary
function catenary(p, masts, arms, wires) {
  const every = 14, o = new THREE.Object3D();
  const right = k => { const k0 = Math.max(0, k - 1), k1 = Math.min(p.n - 1, k + 1), dx = p.x[k1] - p.x[k0], dz = p.z[k1] - p.z[k0], L = Math.hypot(dx, dz) || 1; return [-dz / L, dx / L, Math.atan2(dx, dz)]; };
  for (let i = 0; i < p.n; i += every) { if (p.kinds[i] === 2) continue; const [rx, rz, yaw] = right(i);
    o.position.set(p.x[i] - rx * 3.2, p.y[i], p.z[i] - rz * 3.2); o.rotation.set(0, yaw, 0); o.updateMatrix(); masts.push(o.matrix.clone());
    o.position.set(p.x[i] - rx * 3.2, p.y[i] + 6.6, p.z[i] - rz * 3.2); o.rotation.set(0, yaw + Math.PI / 2, 0); o.updateMatrix(); arms.push(o.matrix.clone()); }
  const sag = k => 0.45 * Math.sin(Math.PI * (k % every) / every), zig = k => 0.2 * Math.sin(Math.PI * k / every);
  for (let i = 0; i + 1 < p.n; i++) { if (p.kinds[i] === 2 && p.kinds[i + 1] === 2) continue; const j = i + 1, [ax, az] = right(i), [bx, bz] = right(j);
    wires.push(p.x[i] + ax * zig(i), p.y[i] + 5.5, p.z[i] + az * zig(i), p.x[j] + bx * zig(j), p.y[j] + 5.5, p.z[j] + bz * zig(j));
    wires.push(p.x[i], p.y[i] + 6.55 - sag(i), p.z[i], p.x[j], p.y[j] + 6.55 - sag(j), p.z[j]); }
}

// Deck plus piers every ~24 m; a deep valley (over 60 m) gets a steel arch under the deck
function bridge(p, a, b, bins) {
  bins.concrete.push(sweep(p, [[-3.5, -1.45], [3.5, -1.45], [3.5, -2.9], [-3.5, -2.9], [-3.5, -1.45]], Math.max(0, a - 1), Math.min(p.n - 1, b + 1), 10));
  bins.steel.push(sweep(p, [[-3.62, -1.4], [-3.62, -0.3], [-3.5, -0.3], [-3.5, -1.4]], a, b, 10), sweep(p, [[3.5, -1.4], [3.5, -0.3], [3.62, -0.3], [3.62, -1.4]], a, b, 10));
  let deep = 0; for (let i = a; i <= b; i++) deep = Math.max(deep, p.y[i] - p.g[i]);
  const len = (b - a) * STEP, arch = deep > 60 && len > 200 && len < 2500, i0 = a + Math.round((b - a) * 0.1), i1 = b - Math.round((b - a) * 0.1);
  if (len > 110 && deep < 30) return truss(p, a, b, bins);   // long and low: a river crossing
  for (let i = a + 3; i < b - 1; i += 6) { const h = p.y[i] - 2.9 - p.g[i]; if (h < 1) continue;
    if (arch && i > i0 && i < i1) { const foot = archY(p, i, i0, i1); if (p.y[i] - 3 - foot < 2) continue;
      for (const s of [-1, 1]) bins.steel.push(column(p, i, s * 2.6, foot, p.y[i] - 2.9, 0.7)); continue; }
    const w = 1.6 + Math.min(3, h * 0.03); bins.concrete.push(column(p, i, 0, p.g[i] - 3, p.y[i] - 2.9, w, 5.2)); }
  if (arch) for (const s of [-1, 1]) { const pts = [];
    for (let k = 0; k <= 64; k++) { const i = Math.round(i0 + (i1 - i0) * k / 64); pts.push(new THREE.Vector3(...side(p, i, s * 3.0, archY(p, i, i0, i1)))); }
    bins.arch.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 128, 1.3, 8, false)); }
}
// River crossings: through-truss spans of about 48 m (Pratt pattern: verticals, diagonals falling toward mid-span,
// inclined end posts, portal frames and X-bracing overhead) on wide piers standing in the riverbed
function truss(p, a, b, bins) {
  const n = Math.max(1, Math.round((b - a) / 12)), span = (b - a) / n, H = 8.4, O = 3.95, B = -1.0;
  const P = (i, o, y) => { const k = Math.max(0, Math.min(p.n - 1, Math.round(i))); return new THREE.Vector3(...side(p, k, o, p.y[k] + y)); };
  const up = new THREE.Vector3(0, 1, 0), alt = new THREE.Vector3(1, 0, 0), m = new THREE.Matrix4();
  const mem = (A, C, w = 0.42, h = 0.42) => { const L = A.distanceTo(C); if (L < 0.2) return; const g = new THREE.BoxGeometry(w, h, L);
    const dir = C.clone().sub(A).normalize(); m.lookAt(A, C, Math.abs(dir.y) > 0.95 ? alt : up); m.setPosition(A.clone().add(C).multiplyScalar(0.5)); bins.truss.push(g.applyMatrix4(m)); };
  for (let s = 0; s < n; s++) { const i0 = a + s * span, I = k => i0 + span * k / 6;
    for (const o of [-O, O]) {
      for (let k = 0; k < 6; k++) mem(P(I(k), o, B), P(I(k + 1), o, B), 0.5, 0.7);                      // bottom chord
      for (let k = 1; k < 5; k++) mem(P(I(k), o, H), P(I(k + 1), o, H), 0.55, 0.55);                     // top chord
      mem(P(I(0), o, B), P(I(1), o, H), 0.55, 0.55); mem(P(I(6), o, B), P(I(5), o, H), 0.55, 0.55);       // end posts
      for (let k = 1; k < 6; k++) mem(P(I(k), o, B), P(I(k), o, H), 0.32, 0.32);                         // verticals
      for (const k of [1, 2]) mem(P(I(k), o, H), P(I(k + 1), o, B), 0.3, 0.3);                           // diagonals
      for (const k of [4, 5]) mem(P(I(k), o, H), P(I(k - 1), o, B), 0.3, 0.3); }
    for (let k = 1; k < 6; k++) mem(P(I(k), -O, H), P(I(k), O, H), 0.25, 0.35);                          // top struts
    for (let k = 1; k < 5; k++) { mem(P(I(k), -O, H), P(I(k + 1), O, H), 0.14, 0.14); mem(P(I(k), O, H), P(I(k + 1), -O, H), 0.14, 0.14); }
    for (const k of [1, 5]) { mem(P(I(k), -O, H - 1.1), P(I(k), O, H - 1.1), 0.3, 0.9);                  // portal frames with knee braces
      for (const o of [-1, 1]) mem(P(I(k), o * O, H - 2.6), P(I(k), o * (O - 1.4), H - 1.5), 0.2, 0.2); }
    // a pier with a pointed cutwater at each span joint
    const j = Math.round(i0), h = p.y[j] - 2.9 - p.g[j]; if (h > 0.5) bins.concrete.push(column(p, j, 0, p.g[j] - 3, p.y[j] - 2.9, 3.0, 9.5));
  }
  const j = b, h = p.y[j] - 2.9 - p.g[j]; if (h > 0.5) bins.concrete.push(column(p, j, 0, p.g[j] - 3, p.y[j] - 2.9, 3.0, 9.5));
}
const archY = (p, i, i0, i1) => { const f = (i - i0) / (i1 - i0), foot = Math.min(p.g[i0], p.g[i1]) + 2, crown = Math.min(p.y[i0], p.y[Math.round((i0 + i1) / 2)], p.y[i1]) - 6; return foot + (crown - foot) * (1 - (2 * f - 1) ** 2); };
function side(p, i, o, y) { const i0 = Math.max(0, i - 1), i1 = Math.min(p.n - 1, i + 1), dx = p.x[i1] - p.x[i0], dz = p.z[i1] - p.z[i0], L = Math.hypot(dx, dz) || 1; return [p.x[i] - dz / L * o, y, p.z[i] + dx / L * o]; }
function column(p, i, o, y0, y1, w, d = w) { const i0 = Math.max(0, i - 1), i1 = Math.min(p.n - 1, i + 1), g = new THREE.BoxGeometry(w, Math.max(0.5, y1 - y0), d);
  g.rotateY(Math.atan2(p.x[i1] - p.x[i0], p.z[i1] - p.z[i0]) + Math.PI / 2); const [x, , z] = side(p, i, o, 0); g.translate(x, (y0 + y1) / 2, z); return g; }

function portal(p, i, dir, bins, darks) {
  const j = Math.max(0, Math.min(p.n - 1, i - dir * 2)), yaw = Math.atan2(p.x[j] - p.x[i], p.z[j] - p.z[i]);
  const s = new THREE.Shape(); s.moveTo(-8, -3); s.lineTo(8, -3); s.lineTo(8, 12); s.lineTo(-8, 12); s.closePath();
  const hole = new THREE.Path(); hole.moveTo(-3.6, -1.5); hole.lineTo(3.6, -1.5); hole.lineTo(3.6, 4.4); hole.absarc(0, 4.4, 3.6, 0, Math.PI, false); hole.closePath(); s.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(s, { depth: 1.5, bevelEnabled: false }), back = new THREE.PlaneGeometry(7.2, 8.4).translate(0, 2.7, -4);
  const mx = new THREE.Matrix4().makeRotationY(yaw + Math.PI).setPosition(p.x[i], p.y[i] - 1.3, p.z[i]);
  g.applyMatrix4(mx); back.applyMatrix4(mx); bins.portal.push(g); darks.push(back);
}

// Platforms from OSM: closed outlines are extruded; centre lines become 7 m wide platforms, 0.84 m above rail
export function buildPlatforms(list, frame, field, R) {
  const m = materials(), geos = [], roofs = [], lines = [];
  for (const ll of list) {
    const pts = []; for (let i = 0; i < ll.length; i += 2) pts.push([frame.x(ll[i]), frame.z(ll[i + 1])]);
    if (pts.every(([x, z]) => Math.abs(x) > R || Math.abs(z) > R)) continue;
    const c = pts.reduce((a, q) => [a[0] + q[0] / pts.length, a[1] + q[1] / pts.length], [0, 0]), t = field.nearest(c[0], c[1], 45); if (!t) continue;
    const top = t.top + 0.84;
    let shape;
    if (ll.closed && pts.length >= 4) { shape = new THREE.Shape(pts.slice(0, -1).map(([x, z]) => new THREE.Vector2(x, -z)));
      // the outline's long axis stands in for a centre line
      let sxx = 0, szz = 0, sxz = 0; for (const [x, z] of pts) { sxx += (x - c[0]) ** 2; szz += (z - c[1]) ** 2; sxz += (x - c[0]) * (z - c[1]); }
      const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz), ux = Math.cos(ang), uz = Math.sin(ang); let lo = 0, hi = 0, wlo = 0, whi = 0;
      for (const [x, z] of pts) { const u = (x - c[0]) * ux + (z - c[1]) * uz, v = -(x - c[0]) * uz + (z - c[1]) * ux; lo = Math.min(lo, u); hi = Math.max(hi, u); wlo = Math.min(wlo, v); whi = Math.max(whi, v); }
      if (hi - lo > 40) lines.push({ pts: [[c[0] + ux * lo, c[1] + uz * lo], [c[0] + ux * hi, c[1] + uz * hi]], top, w: Math.min(14, whi - wlo), canopy: false }); }
    else if (pts.length >= 2) { const L = [], Rr = []; for (let i = 0; i < pts.length; i++) { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
        L.push(new THREE.Vector2(pts[i][0] + dz / l * 3.5, -(pts[i][1] - dx / l * 3.5))); Rr.push(new THREE.Vector2(pts[i][0] - dz / l * 3.5, -(pts[i][1] + dx / l * 3.5))); }
      shape = new THREE.Shape([...L, ...Rr.reverse()]);
      const len = pts.slice(1).reduce((a, q, i) => a + Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]), 0);
      if (len > 40) lines.push({ pts, top, w: 7, canopy: len > 120 });
      if (len > 120) { // a canopy over the middle third of long platforms
        const mid = Math.floor(pts.length / 2), a = pts[Math.max(0, mid - 1)], b = pts[Math.min(pts.length - 1, mid + 1)], yaw = Math.atan2(b[0] - a[0], b[1] - a[1]), cl = Math.min(160, len / 3);
        roofs.push(new THREE.BoxGeometry(6.5, 0.15, cl).rotateY(yaw).translate(pts[mid][0], top + 4.2, pts[mid][1]));
        for (let k = -2; k <= 2; k++) roofs.push(new THREE.CylinderGeometry(0.12, 0.12, 4.2, 6).translate(pts[mid][0] + Math.sin(yaw) * k * cl / 5, top + 2.1, pts[mid][1] + Math.cos(yaw) * k * cl / 5)); } }
    if (!shape) continue;
    const g = new THREE.ExtrudeGeometry(shape, { depth: 2.2, bevelEnabled: false }); g.rotateX(-Math.PI / 2); g.translate(0, top - 2.2, 0); g.deleteAttribute('uv'); geos.push(g);
  }
  const grp = new THREE.Group();
  if (geos.length) { const mesh = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshStandardMaterial({ color: 0xcfc8ba, roughness: 0.8 })); mesh.receiveShadow = mesh.castShadow = true; grp.add(mesh); }
  if (roofs.length) { const r = new THREE.Mesh(mergeGeometries(roofs.map(g => (g.deleteAttribute('uv'), g))), m.roof); r.castShadow = r.receiveShadow = true; grp.add(r); }
  grp.userData.lines = lines;
  return grp;
}
