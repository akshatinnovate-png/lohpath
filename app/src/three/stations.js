// Station buildings for the 3D view, generated for every station from its name and size:
//  - small stations (not junctions): a single-storey building with a tiled roof, verandah and platform
//  - junctions, termini and big stations: a two-storey building with a clock tower, porch, foot overbridge and platform canopy
//  - four stations get their own design: CSMT, Howrah, LTT and Tatanagar
// Name boards (yellow, as on Indian platforms) carry each station's own name and code.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const SPECIAL = { CSMT: csmt, HWH: howrah, LTT: ltt, TATA: tatanagar };
export const isJunction = s => /junction|terminus|central|\bjn\b/i.test(s.name) || s.n > 250;

let MAT = null;
function mats() {
  if (MAT) return MAT;
  const m = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...o });
  MAT = {
    wall: m(0xe9dcbc), trim: m(0x8c2f2a), roof: m(0x9b4a33), roofGrey: m(0x5f6873, { metalness: 0.4, roughness: 0.55 }), base: m(0x8d8478),
    glass: m(0x1c2633, { metalness: 0.4, roughness: 0.12 }), stone: m(0xd2bf98), stoneDark: m(0xa89474), brick: m(0xa8452f), white: m(0xf2efe6),
    steel: m(0x9aa3ad, { metalness: 0.7, roughness: 0.35 }), dome: m(0x6d9483, { metalness: 0.3, roughness: 0.5 }), dark: m(0x2a2b2e), post: m(0x3d4148, { metalness: 0.5 }),
    platform: m(0xcfc8ba, { roughness: 0.8 }), clock: m(0xfaf7ee, { emissive: 0xfff3d0, emissiveIntensity: 0.15 }),
  };
  return MAT;
}

// A kit of shapes in the station's local frame: x along the track, y up, z away from the tracks (s mirrors the side)
function kit(s) {
  const bins = {}, add = (k, g) => (bins[k] ||= []).push(g.index ? g.toNonIndexed() : g);
  const K = {
    bins,
    box: (k, w, h, d, x, y, z) => add(k, new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z * s)),
    cyl: (k, r1, r2, h, x, y, z, seg = 16) => add(k, new THREE.CylinderGeometry(r1, r2, h, seg).translate(x, y + h / 2, z * s)),
    pyramid: (k, w, h, x, y, z, seg = 4) => add(k, new THREE.ConeGeometry(w, h, seg).rotateY(seg === 4 ? Math.PI / 4 : 0).translate(x, y + h / 2, z * s)),
    dome: (k, r, x, y, z) => add(k, new THREE.SphereGeometry(r, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2).translate(x, y, z * s)),
    gable: (k, w, d, h, x, y, z) => { const sh = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, h)]);
      add(k, new THREE.ExtrudeGeometry(sh, { depth: w, bevelEnabled: false }).translate(0, 0, -w / 2).rotateY(Math.PI / 2).translate(x, y, z * s)); },
    disc: (k, r, x, y, z) => add(k, new THREE.CylinderGeometry(r, r, 0.3, 24).rotateX(Math.PI / 2).translate(x, y, z * s)),
    vault: (k, r, len, x, y, z) => add(k, new THREE.CylinderGeometry(r, r, len, 24, 1, true, -Math.PI / 2, Math.PI).rotateZ(Math.PI / 2).scale(1, Math.min(1, 14 / r), 1).translate(x, y, z * s)),
    // a row of windows on both long faces of a block (front face at z0 - d/2, back at z0 + d/2)
    windows: (k, n, x0, x1, y, w, h, z0, d) => { for (let i = 0; i < n; i++) { const x = x0 + (x1 - x0) * (i + 0.5) / n; for (const f of [-1, 1]) add(k, new THREE.BoxGeometry(w, h, 0.3).translate(x, y + h / 2, (z0 + f * d / 2) * s)); } },
  };
  return K;
}
function finish(K) {
  const m = mats(), g = new THREE.Group();
  for (const [k, list] of Object.entries(K.bins)) { for (const x of list) x.deleteAttribute('uv');
    const mesh = new THREE.Mesh(mergeGeometries(list), m[k]); mesh.castShadow = mesh.receiveShadow = true; g.add(mesh); list.forEach(x => x.dispose()); }
  return g;
}

// Yellow name board texture for one station
function boardTex(s) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d');
  g.fillStyle = '#f5c518'; g.fillRect(0, 0, 512, 128); g.strokeStyle = '#111'; g.lineWidth = 8; g.strokeRect(4, 4, 504, 120); g.fillStyle = '#111'; g.textAlign = 'center';
  let size = 58; g.font = `bold ${size}px "Segoe UI", sans-serif`; while (g.measureText(s.name).width > 480 && size > 22) g.font = `bold ${--size}px "Segoe UI", sans-serif`;
  g.fillText(s.name, 256, 64 + size * 0.15); g.font = '600 24px "Segoe UI", sans-serif'; g.fillText(s.code, 256, 112);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
// A board facing both ways; local position, width in metres
function board(grp, tex, s, w, x, y, z, posts = true) {
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }), p = new THREE.Group();
  for (const r of [0, Math.PI]) { const f = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 4), mat); f.rotation.y = r; f.position.z = r ? -0.03 : 0.03; p.add(f); }
  const back = new THREE.Mesh(new THREE.BoxGeometry(w + 0.2, w / 4 + 0.2, 0.05), mats().dark); p.add(back); p.position.set(x, y, z * s); grp.add(p);
  if (posts) for (const dx of [-w * 0.4, w * 0.4]) { const q = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, y, 6), mats().post); q.position.set(x + dx, y / 2, z * s); q.castShadow = true; grp.add(q); }
  return p;
}

// ---------- designs (all lengths in metres; z = 0 is the edge of the outermost track on the station side) ----------
function small(K, ctx) {
  const L = 28, D = 9, z0 = 13 + D / 2;
  K.box('base', L + 1, 0.6, D + 1, 0, -0.6, z0); K.box('wall', L, 4.2, D, 0, 0, z0); K.box('trim', L + 0.1, 0.5, D + 0.1, 0, 3.0, z0); K.box('trim', L + 0.1, 0.6, D + 0.1, 0, 0, z0);
  K.windows('glass', 6, -L / 2, L / 2, 1.1, 1.3, 1.7, z0, D); K.gable('roof', L + 1.2, D + 2.4, 2.6, 0, 4.2, z0);
  K.box('roof', L + 6, 0.2, 4.2, 0, 3.5, 13 - 2.1); for (let x = -L / 2 - 2; x <= L / 2 + 2; x += 5) K.cyl('post', 0.1, 0.1, 3.5, x, 0, 13 - 4);
  ctx.platform(ctx.L || 260, 2, 11);
  ctx.boards([-(ctx.L || 260) / 2 + 12, (ctx.L || 260) / 2 - 12]); ctx.facade(0, 6.2, z0 - D / 2 - 0.2, 7);
}
function junction(K, ctx) {
  const L = 72, D = 16, z0 = 14 + D / 2;
  K.box('base', L + 1, 0.8, D + 1, 0, -0.8, z0); K.box('wall', L, 10, D, 0, 0, z0);
  for (const y of [0, 4.6, 9.4]) K.box('trim', L + 0.12, 0.55, D + 0.12, 0, y, z0);
  K.windows('glass', 12, -L / 2, L / 2, 1.3, 1.6, 2.5, z0, D); K.windows('glass', 12, -L / 2, L / 2, 5.8, 1.6, 2.5, z0, D);
  for (let x = -L / 2; x <= L / 2; x += 3) K.box('trim', 1.2, 0.9, 0.6, x, 10, z0 - D / 2); // parapet
  K.box('wall', 11, 21, 11, 0, 0, z0); K.box('trim', 11.2, 0.6, 11.2, 0, 15, z0); K.pyramid('roofGrey', 8.6, 6, 0, 21, z0);
  for (const f of [-1, 1]) K.disc('clock', 2, 0, 17.5, z0 + f * 5.6); // clock faces
  K.box('wall', 22, 5, 8, 0, 0, z0 + D / 2 + 4); K.box('trim', 24, 0.6, 10, 0, 5, z0 + D / 2 + 4); // porch on the road side
  const PL = ctx.L || 500; ctx.platform(PL, 2, 12); K.box('roofGrey', PL * 0.55, 0.25, 8, 0, 4.4, 7); for (let x = -PL * 0.27; x <= PL * 0.27; x += 9) K.cyl('post', 0.14, 0.14, 4.4, x, 0, 7);
  // foot overbridge across all tracks, with stair towers
  const far = ctx.far - 6, fx = PL * 0.2; K.box('steel', 4, 1.0, 12 - far, fx, 7.5, (12 + far) / 2); K.box('roofGrey', 4.6, 0.2, 12 - far, fx, 10.4, (12 + far) / 2);
  for (const z of [far, 12]) { K.box('wall', 5, 10.6, 5, fx, 0, z); } for (let z = far + 4; z < 9; z += 9) K.cyl('steel', 0.25, 0.25, 7.5, fx, 0, z);
  ctx.boards([-PL / 2 + 15, 0, PL / 2 - 15]); ctx.facade(0, 12.2, z0 - D / 2 - 0.25, 14); ctx.facade(0, 12.2, z0 + D / 2 + 0.25, 14);
}
function csmt(K, ctx) { // Gothic stone terminus with a central dome
  const L = 150, D = 24, z0 = 22 + D / 2;
  K.box('stoneDark', L + 2, 1, D + 2, 0, -1, z0); K.box('stone', L, 16, D, 0, 0, z0);
  for (const y of [0, 5.5, 11]) { K.box('stoneDark', L + 0.2, 0.5, D + 0.2, 0, y, z0); K.windows('glass', 26, -L / 2, L / 2, y + 1.2, 1.6, 3.4, z0, D); }
  K.gable('roofGrey', L, D + 1, 6, 0, 16, z0);
  for (let x = -L / 2; x <= L / 2; x += 15) { K.cyl('stone', 1.2, 1.2, 20, x, 0, z0 - D / 2, 8); K.pyramid('roofGrey', 1.6, 5, x, 20, z0 - D / 2, 8); }
  K.box('stone', 30, 26, 30, 0, 0, z0); K.box('stoneDark', 30.4, 0.8, 30.4, 0, 25, z0); K.cyl('stone', 11, 11, 9, 0, 26, z0, 8);
  K.dome('dome', 11, 0, 35, z0); K.cyl('stone', 0.6, 0.2, 8, 0, 45, z0, 8);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { K.cyl('stone', 2.2, 2.2, 30, sx * 15, 0, z0 + sz * 15, 8); K.pyramid('roofGrey', 2.8, 8, sx * 15, 30, z0 + sz * 15, 8); }
  for (const x of [-L / 2, L / 2]) { K.box('stone', 18, 22, D + 6, x, 0, z0); K.pyramid('roofGrey', 11, 10, x, 22, z0); }
  const PL = ctx.L || 600; ctx.platform(PL, 2, 20); shed(K, PL, ctx.far, 20);
  ctx.boards([-PL / 2 + 15, PL / 2 - 15]); ctx.facade(0, 18.5, z0 - D / 2 - 0.3, 22); ctx.facade(0, 18.5, z0 + D / 2 + 0.3, 22);
}
function howrah(K, ctx) { // red brick with eight square towers
  const L = 170, D = 26, z0 = 22 + D / 2;
  K.box('base', L + 2, 1, D + 2, 0, -1, z0); K.box('brick', L, 15, D, 0, 0, z0);
  for (const y of [0, 7, 14.4]) K.box('white', L + 0.2, 0.6, D + 0.2, 0, y, z0);
  K.windows('glass', 30, -L / 2, L / 2, 1.5, 1.8, 4, z0, D); K.windows('glass', 30, -L / 2, L / 2, 8.4, 1.8, 4, z0, D);
  for (let i = 0; i < 8; i++) { const x = -L / 2 + 8 + i * (L - 16) / 7; K.box('brick', 11, 25, 11, x, 0, z0 - D / 2 + 3); K.box('white', 11.3, 0.7, 11.3, x, 18, z0 - D / 2 + 3);
    K.windows('glass', 2, x - 5, x + 5, 19.5, 1.4, 3, z0 - D / 2 + 3, 11); K.pyramid('roofGrey', 8.2, 7, x, 25, z0 - D / 2 + 3); }
  K.box('roofGrey', L, 0.4, D, 0, 15, z0);
  const PL = ctx.L || 600; ctx.platform(PL, 2, 20); shed(K, PL, ctx.far, 20);
  ctx.boards([-PL / 2 + 15, PL / 2 - 15]); ctx.facade(0, 16.5, z0 - D / 2 - 0.3, 22); ctx.facade(0, 16.5, z0 + D / 2 + 0.3, 22);
}
function ltt(K, ctx) { // modern terminal: white concourse, glass front, long vaulted roof over the platforms
  const L = 110, D = 30, z0 = 20 + D / 2;
  K.box('base', L + 2, 0.8, D + 2, 0, -0.8, z0); K.box('white', L, 12, D, 0, 0, z0); K.box('glass', L - 8, 9, 0.4, 0, 1.5, z0 - D / 2 - 0.1); K.box('glass', L - 8, 9, 0.4, 0, 1.5, z0 + D / 2 + 0.1);
  for (let x = -L / 2 + 4; x <= L / 2 - 4; x += 8) for (const f of [-1, 1]) K.box('steel', 0.4, 9.6, 0.7, x, 1.5, z0 + f * (D / 2 + 0.2));
  K.box('roofGrey', L + 8, 0.8, D + 10, 0, 12, z0);
  const PL = ctx.L || 600; ctx.platform(PL, 2, 18);
  const w = 18 - ctx.far + 8, zc = (18 + ctx.far - 8) / 2; K.vault('roofGrey', w / 2, PL * 0.7, 0, 9, zc);
  for (let x = -PL * 0.35; x <= PL * 0.35; x += 18) for (const z of [ctx.far - 8, 18]) K.cyl('steel', 0.3, 0.3, 9, x, 0, z, 8);
  ctx.boards([-PL / 2 + 15, PL / 2 - 15]); ctx.facade(0, 14.2, z0 - D / 2 - 0.4, 22); ctx.facade(0, 14.2, z0 + D / 2 + 0.4, 22);
}
function tatanagar(K, ctx) { // castle-like front: gate tower, round turrets, battlements
  const L = 96, D = 18, z0 = 16 + D / 2;
  K.box('base', L + 1, 0.8, D + 1, 0, -0.8, z0); K.box('wall', L, 11, D, 0, 0, z0);
  for (const y of [0, 5.2, 10.4]) K.box('trim', L + 0.12, 0.6, D + 0.12, 0, y, z0);
  K.windows('glass', 14, -L / 2, L / 2, 1.4, 1.6, 2.8, z0, D); K.windows('glass', 14, -L / 2, L / 2, 6.6, 1.6, 2.8, z0, D);
  const merlons = (x0, x1, y, z, d) => { for (let x = x0; x <= x1; x += 2.4) for (const f of [-1, 1]) K.box('trim', 1.2, 1.2, 0.8, x, y, z + f * d / 2); };
  merlons(-L / 2, L / 2, 11, z0, D);
  K.box('wall', 16, 20, 16, 0, 0, z0); K.box('trim', 16.2, 0.7, 16.2, 0, 13, z0); merlons(-8, 8, 20, z0, 16); K.box('dark', 6, 7, 0.4, 0, 0, z0 - 8.1);
  for (const x of [-L / 2, L / 2]) { K.cyl('wall', 4.5, 4.5, 17, x, 0, z0, 20); K.box('trim', 9.2, 0.6, 9.2, x, 12, z0); K.pyramid('trim', 5.2, 7, x, 17, z0, 20); }
  const PL = ctx.L || 520; ctx.platform(PL, 2, 14); K.box('roofGrey', PL * 0.5, 0.25, 8, 0, 4.4, 8); for (let x = -PL * 0.25; x <= PL * 0.25; x += 9) K.cyl('post', 0.14, 0.14, 4.4, x, 0, 8);
  ctx.boards([-PL / 2 + 15, PL / 2 - 15]); ctx.facade(0, 21.6, z0 - 8.3, 12); ctx.facade(0, 21.6, z0 + 8.3, 12);
}
// Train shed over the platforms of a big terminus
function shed(K, PL, far, near) { const w = near - far + 6, zc = (near + far) / 2;
  for (let x = -PL * 0.3; x <= PL * 0.3; x += 24) { K.gable('roofGrey', 22, w, 7, x, 10, zc); }
  for (let x = -PL * 0.3; x <= PL * 0.3; x += 12) for (const z of [far - 2, near - 2]) K.cyl('steel', 0.3, 0.3, 10, x, 0, z, 8); }

// Build every station in the square of half-size R. height(x, z): terrain; hasPlatform(x, z): OSM platform nearby
export function buildStations(net, frame, field, height, R, hasPlatform) {
  const all = new THREE.Group();
  for (const s of net.stations) {
    const cx = frame.x(s.lon), cz = frame.z(s.lat); if (Math.abs(cx) > R - 150 || Math.abs(cz) > R - 150) continue;
    const t = field.nearest(cx, cz, 150); if (!t) continue;
    // track direction at the station, and how far the tracks spread on each side
    const p = t.p, i0 = Math.max(0, t.i - 3), i1 = Math.min(p.n - 1, t.i + 3), ux0 = p.x[i1] - p.x[i0], uz0 = p.z[i1] - p.z[i0], ul = Math.hypot(ux0, uz0) || 1, ux = ux0 / ul, uz = uz0 / ul, nx = -uz, nz = ux;
    const ox = p.x[t.i], oz = p.z[t.i]; let lo = 0, hi = 0;
    for (let a = -250; a <= 250; a += 25) for (let b = -60; b <= 60; b += 8) { const x = ox + ux * a + nx * b, z = oz + uz * a + nz * b, q = field.nearest(x, z, 5);
      if (q) { const d = (q.p.x[q.i] - ox) * nx + (q.p.z[q.i] - oz) * nz; if (Math.abs((q.p.x[q.i] - ox) * ux + (q.p.z[q.i] - oz) * uz) < 260) { lo = Math.min(lo, d); hi = Math.max(hi, d); } } }
    const side = hi <= -lo ? 1 : -1, edge = side > 0 ? hi : -lo, far = side > 0 ? lo : -hi; // local z: tracks span [far, edge]
    const big = isJunction(s), design = SPECIAL[s.code] || (big ? junction : small), K = kit(side), grp = new THREE.Group(), tex = boardTex(s), y0 = t.top;
    const ctx = { L: big ? 520 : 260, far: far - edge,
      platform: (len, z0, z1) => { if (hasPlatform(ox + nx * side * (edge + 6), oz + nz * side * (edge + 6))) return; ctx.made = { len, z0, z1 }; K.box('platform', len, 0.84 + 1.5, z1 - z0, 0, -1.5, (z0 + z1) / 2); K.box('white', len, 0.02, 0.3, 0, 0.84, z0 + 0.2); },
      boards: xs => xs.forEach(x => board(grp, tex, side, 5.5, x, 3.0, 6)),
      facade: (x, y, z, w) => { const b = board(grp, tex, side, w, x, y, z, false); b.position.y = y; },
    };
    design(K, ctx);
    const body = finish(K); grp.add(body);
    // place: local x along the track, local z across it (mirrored by side), origin at the track edge on the station side
    grp.position.set(ox + nx * edge * side, y0 - 0.3, oz + nz * edge * side);
    grp.rotation.y = Math.atan2(-uz, ux);
    grp.userData.station = s.code; all.add(grp);
    if (ctx.made) { const { len, z0, z1 } = ctx.made, c = (z0 + z1) / 2, x = grp.position.x + nx * side * c, z = grp.position.z + nz * side * c;   // its centre line, for the people on it
      (all.userData.lines ||= []).push({ pts: [[x - ux * len / 2, z - uz * len / 2], [x + ux * len / 2, z + uz * len / 2]], top: y0 - 0.3 + 0.84, w: z1 - z0, canopy: big }); }
    (all.userData.sites ||= []).push({ code: s.code, x: grp.position.x, z: grp.position.z, ux, uz, nx: nx * side, nz: nz * side, big, weekly: s.n });
  }
  return all;
}
