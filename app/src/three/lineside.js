// Things beside the line that make it feel alive:
//  - signals in automatic block sections (about every 1.2 km) and at station approaches. Electrified lines get
//    four-aspect colour-light signals (red, yellow, double yellow, green) worked by the real trains in view: a train
//    in the next block shows red behind it, then yellow, double yellow and green as it moves away. Other lines get
//    lower-quadrant semaphores whose arm drops for "clear". Signals stand on the left of the track (India drives left).
//  - level crossings: a road over the line, lifting barriers that come down when a train is near, a gate lodge,
//    and autos, bikes, a tractor and a truck waiting while the gates are shut; "W/L" whistle boards before them
//  - kilometre and 100 m posts, and telegraph poles with sagging wires on lines without overhead electrification
// Crossings and boards are placed by rule where the map has no data for them, so they are typical, not surveyed.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { wettable } from './weather.js';
import { personKit } from './platformlife.js';

const BLOCK = 250;                       // samples (4 m each): 1 km blocks
const at = (p, i) => { const i0 = Math.max(0, i - 2), i1 = Math.min(p.n - 1, i + 2), dx = p.x[i1] - p.x[i0], dz = p.z[i1] - p.z[i0], L = Math.hypot(dx, dz) || 1;
  return { x: p.x[i], y: p.y[i], z: p.z[i], tx: dx / L, tz: dz / L, rx: -dz / L, rz: dx / L }; };
const hash = (a, b) => { let h = Math.imul((a * 73856093) ^ (b * 19349663), 2654435761); h ^= h >>> 15; return (h >>> 0) / 4294967296; };
const ni = g => { if (g.index) g = g.toNonIndexed(); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k); return g; };
const paintGeo = (g, hex) => { g = ni(g); const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], 3 * i); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
const B = (w, h, d, x, y, z, col) => paintGeo(new THREE.BoxGeometry(w, h, d).translate(x, y, z), col);
const C = (r, h, x, y, z, col, seg = 10, rot) => { const g = new THREE.CylinderGeometry(r, r, h, seg); if (rot === 'z') g.rotateZ(Math.PI / 2); if (rot === 'x') g.rotateX(Math.PI / 2); return paintGeo(g.translate(x, y, z), col); };

let K = null;
function kit() {
  if (K) return K;
  const tex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  const boom = tex(256, 16, (g, w, h) => { for (let x = 0; x < w; x += 32) { g.fillStyle = (x / 32) % 2 ? '#f4f4f0' : '#d62a1e'; g.fillRect(x, 0, 32, h); } });
  const wl = tex(128, 128, (g) => { g.fillStyle = '#f2f2ee'; g.fillRect(0, 0, 128, 128); g.strokeStyle = '#111'; g.lineWidth = 6; g.strokeRect(3, 3, 122, 122); g.fillStyle = '#111'; g.textAlign = 'center';
    g.font = 'bold 44px "Segoe UI", sans-serif'; g.fillText('W/L', 64, 58); g.font = 'bold 34px "Nirmala UI", sans-serif'; g.fillText('सी/फा', 64, 104); });
  const km = tex(64, 96, (g) => { g.fillStyle = '#f0eee6'; g.fillRect(0, 0, 64, 96); g.fillStyle = '#e9b82a'; g.fillRect(0, 0, 64, 26); });
  K = {
    vc: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.2 }),
    lamp: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    boom: new THREE.MeshStandardMaterial({ map: boom, roughness: 0.5 }),
    wl: new THREE.MeshStandardMaterial({ map: wl, roughness: 0.6 }), km: new THREE.MeshStandardMaterial({ map: km, roughness: 0.8 }),
    road: wettable(new THREE.MeshStandardMaterial({ color: 0x3b3d40, roughness: 0.9, side: THREE.DoubleSide })),
    wire: new THREE.LineBasicMaterial({ color: 0x1d1d1d, transparent: true, opacity: 0.7 }),
  };
  // colour-light signal: post, head with hoods and a backplate; lamps (top to bottom) Y, G, Y, R
  K.signalPost = mergeGeometries([C(0.09, 5.2, 0, 2.6, 0, 0x8e949c), B(0.6, 0.1, 0.6, 0, 0.05, 0, 0x777777), C(0.02, 3.6, 0.0, 2.6, -0.16, 0xcfcfcf), B(0.36, 0.42, 0.04, 0, 3.0, 0.1, 0xf2f2ee)]);
  K.signalHead = mergeGeometries([B(0.46, 1.62, 0.3, 0, 5.7, 0, 0x16171a), B(0.86, 1.9, 0.04, 0, 5.7, -0.17, 0x111111), B(0.9, 0.08, 0.05, 0, 6.66, -0.17, 0xf2f2ee), B(0.9, 0.08, 0.05, 0, 4.74, -0.17, 0xf2f2ee),
    ...[6.3, 5.9, 5.5, 5.1].map(y => paintGeo(new THREE.CylinderGeometry(0.2, 0.2, 0.28, 12, 1, true, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(0, y + 0.05, 0.3), 0x16171a))]);
  K.lampGeo = new THREE.CircleGeometry(0.12, 16).translate(0, 0, 0.16);
  K.LAMPS = [6.3, 5.9, 5.5, 5.1];
  // semaphore: lattice-ish post, ladder, arm on a pivot (red with a white band), spectacle lamp
  K.semPost = mergeGeometries([B(0.22, 7.2, 0.22, 0, 3.6, 0, 0x9aa0a6), B(0.7, 0.1, 0.7, 0, 0.05, 0, 0x777777), B(0.05, 6, 0.05, 0.25, 3, 0, 0xcccccc), B(0.05, 6, 0.05, 0.45, 3, 0, 0xcccccc),
    ...Array.from({ length: 12 }, (_, k) => B(0.25, 0.04, 0.04, 0.35, 0.5 + k * 0.5, 0, 0xcccccc)), C(0.12, 0.3, 0, 7.35, 0, 0x333333)]);
  K.semArm = mergeGeometries([B(1.3, 0.26, 0.05, -0.72, 0, 0.14, 0xc8241c), B(0.12, 0.24, 0.055, -1.05, 0, 0.142, 0xf4f4f0), B(0.32, 0.5, 0.03, 0.12, -0.05, 0.12, 0x1a1a1a)]);
  // vehicles waiting at crossings, as single vertex-coloured meshes (front toward +x)
  const wheel = (x, z, r = 0.3, w = 0.2) => C(r, w, x, r, z, 0x141414, 12, 'x');
  K.cars = {
    auto: (c) => mergeGeometries([B(1.6, 1.0, 1.3, 0, 1.0, 0, c), B(1.5, 0.08, 1.35, -0.05, 1.55, 0, 0x1a1a1a), B(0.9, 0.5, 1.2, 0.35, 0.45, 0, 0x222222), wheel(0.9, 0, 0.23), wheel(-0.6, 0.55, 0.23), wheel(-0.6, -0.55, 0.23), B(0.05, 0.55, 1.1, 0.78, 1.15, 0, 0x2a3540)]),
    bike: (c) => mergeGeometries([B(1.4, 0.35, 0.3, 0, 0.6, 0, c), wheel(0.62, 0, 0.3, 0.1), wheel(-0.62, 0, 0.3, 0.1), B(0.3, 0.75, 0.35, -0.1, 1.15, 0, 0x6b4b3a), C(0.13, 0.26, -0.1, 1.66, 0, 0x2a2018)]),
    tractor: (c) => mergeGeometries([B(1.6, 0.8, 0.9, 0.6, 1.05, 0, c), B(1.0, 1.3, 1.1, -0.6, 1.6, 0, 0x2c3a44), C(0.62, 0.42, -0.6, 0.62, 0.78, 0x161616, 16, 'x'), C(0.62, 0.42, -0.6, 0.62, -0.78, 0x161616, 16, 'x'), wheel(1.1, 0.6, 0.36, 0.22), wheel(1.1, -0.6, 0.36, 0.22), C(0.05, 0.8, 1.0, 1.8, 0.2, 0x333333)]),
    truck: (c) => mergeGeometries([B(2.0, 1.9, 2.3, 2.3, 1.7, 0, c), B(4.6, 1.6, 2.4, -1.1, 1.9, 0, 0xc9762a), B(0.05, 0.8, 2.0, 3.31, 2.1, 0, 0x2a3540), ...[2.4, -0.8, -2.4].flatMap(x => [wheel(x, 1.05, 0.48, 0.3), wheel(x, -1.05, 0.48, 0.3)])]),
  };
  K.vehicleMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.25 });
  return K;
}

export function buildLineside({ paths, F, field, sites = [], height, R }) {
  const k = kit(), grp = new THREE.Group(), o = new THREE.Object3D();
  const nearSite = (x, z, d) => sites.some(s => Math.hypot(s.x - x, s.z - z) < d);
  const inside = (x, z, m = 60) => Math.abs(x) < R - m && Math.abs(z) < R - m;
  const main = paths.filter(p => p.n > 120);

  // ---------- signals ----------
  const sigs = [];
  for (const [pi, p] of main.entries()) {
    const electric = !!(p.flags & F.electrified), sem = !electric, cand = new Set();
    const ph = Math.floor(hash(pi, p.n) * BLOCK * 1.2);
    for (let i = ph + 40; i < p.n - 40; i += Math.round(BLOCK * 1.2)) cand.add(i);
    // home signals about 420 m out from each station
    let prevD = null; for (let i = 0; i < p.n; i += 5) { const d = Math.min(...sites.map(s => Math.hypot(s.x - p.x[i], s.z - p.z[i])), 1e9); if (prevD != null && (prevD - 420) * (d - 420) < 0) cand.add(i); prevD = d; }
    for (const i of [...cand].sort((a, b) => a - b)) { const q = at(p, i); if (p.kinds[i] || !inside(q.x, q.z) || nearSite(q.x, q.z, 260)) continue;
      if (sigs.some(s => s.p === p && Math.abs(s.i - i) < 60)) continue;
      sigs.push({ p, i, dir: 1, sem, state: -1 }); }
  }
  const pose = s => { const q = at(s.p, s.i), side = -s.dir * 3.4;  // left of the direction of travel, facing oncoming trains
    o.position.set(q.x + q.rx * side, q.y - 1.45 + 0.0, q.z + q.rz * side); o.rotation.set(0, Math.atan2(-q.tx * s.dir, -q.tz * s.dir), 0); o.scale.set(1, 1, 1); o.updateMatrix(); return o.matrix.clone(); };
  const cl = sigs.filter(s => !s.sem), sm = sigs.filter(s => s.sem);
  const postI = new THREE.InstancedMesh(k.signalPost, k.vc, Math.max(1, cl.length)), headI = new THREE.InstancedMesh(k.signalHead, k.vc, Math.max(1, cl.length)), lampI = new THREE.InstancedMesh(k.lampGeo, k.lamp, Math.max(1, cl.length * 4));
  const semI = new THREE.InstancedMesh(k.semPost, k.vc, Math.max(1, sm.length)), armI = new THREE.InstancedMesh(k.semArm, k.vc, Math.max(1, sm.length)), specI = new THREE.InstancedMesh(new THREE.CircleGeometry(0.11, 14).translate(0.12, 0, 0.14), k.lamp, Math.max(1, sm.length));
  postI.count = headI.count = cl.length; lampI.count = cl.length * 4; semI.count = armI.count = specI.count = sm.length;
  for (const m of [postI, headI, semI, armI]) { m.castShadow = true; m.receiveShadow = true; }
  const place = () => {
    cl.forEach((s, n) => { const M = pose(s); postI.setMatrixAt(n, M); headI.setMatrixAt(n, M); k.LAMPS.forEach((y, j) => { const L = M.clone().multiply(new THREE.Matrix4().makeTranslation(0, y, 0)); lampI.setMatrixAt(n * 4 + j, L); }); s.M = M; });
    sm.forEach((s, n) => { const M = pose(s); semI.setMatrixAt(n, M); s.M = M; });
    for (const m of [postI, headI, lampI, semI]) m.instanceMatrix.needsUpdate = true; };
  place();
  const OFF = new THREE.Color(0.06, 0.06, 0.06), RED = new THREE.Color(5, 0.15, 0.08), YEL = new THREE.Color(4.5, 2.6, 0.2), GRN = new THREE.Color(0.2, 4, 1.6);
  for (let n = 0; n < cl.length * 4; n++) lampI.setColorAt(n, OFF);
  for (let n = 0; n < sm.length; n++) specI.setColorAt(n, RED);
  grp.add(postI, headI, lampI, semI, armI, specI);
  const setAspect = (s, n, a) => { // a: 0 red, 1 yellow, 2 double yellow, 3 green
    if (s.state === a) return; s.state = a;
    if (!s.sem) { const L = [a === 2 ? YEL : OFF, a === 3 ? GRN : OFF, a === 1 || a === 2 ? YEL : OFF, a === 0 ? RED : OFF]; L.forEach((c, j) => lampI.setColorAt(n * 4 + j, c)); lampI.instanceColor.needsUpdate = true; }
    else { s.target = a === 0 ? 0 : 0.75;   // lower quadrant: the arm drops to clear
      specI.setColorAt(n, a === 0 ? RED : GRN); specI.instanceColor.needsUpdate = true; } };
  sigs.forEach(s => { s.arm = 0; s.target = 0; });

  // ---------- level crossings ----------
  const xings = [];
  for (const [pi, p] of main.entries()) {
    if (p.gauge < 1) continue;
    for (let i = 60 + Math.floor(hash(pi, 7) * 400); i < p.n - 60; i += 650 + Math.floor(hash(pi, i) * 350)) {
      const q = at(p, i); if (p.kinds[i] || !inside(q.x, q.z, 120) || nearSite(q.x, q.z, 650) || xings.some(x => Math.hypot(x.x - q.x, x.z - q.z) < 900)) continue;
      // keep clear of bridges and tunnels on any nearby track
      let ok = true; for (let a = -30; a <= 30 && ok; a += 6) { const t = field.nearest(q.x + q.rx * a, q.z + q.rz * a, 8); if (t && t.kind) ok = false; } if (!ok) continue;
      xings.push({ p, i, x: q.x, z: q.z, y: q.y, rx: q.rx, rz: q.rz, tx: q.tx, tz: q.tz, closed: false, ang: 1.35, near: new Map() });
    }
  }
  const roads = [], booms = [], lodges = [], wlb = [];
  // how far the tracks reach on each side of a crossing: gates, huts and traffic go beyond the outermost one
  for (const X of xings) { const span = s => { let last = 3; for (let d = 3; d < 45; d++) if (field.nearest(X.x + X.rx * s * d, X.z + X.rz * s * d, 2.4)) last = d; return last; }; X.sp = { [-1]: span(-1), 1: span(1) }; }
  for (const X of xings) {
    // the road: rail level across the tracks, sloping down to the ground on either side
    const pts = [], W = 3.2; for (let s = -(X.sp[-1] + 30); s <= X.sp[1] + 30; s += 3) { const x = X.x + X.rx * s, z = X.z + X.rz * s, t = field.nearest(x, z, 9), g = height(x, z) + 0.12, top = t ? t.top - 0.05 : null;
      const y = top != null ? top : (() => { const f = Math.min(1, Math.max(0, (Math.abs(s) - X.sp[Math.sign(s) || 1] - 3) / 18)); return (X.y - 0.05) * (1 - f) + g * f; })(); pts.push([x, Math.max(y, g), z]); }
    const pos = [], idx = []; pts.forEach(([x, y, z], j) => { pos.push(x - X.tx * W, y, z - X.tz * W, x + X.tx * W, y, z + X.tz * W); if (j) { const a = 2 * j - 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } });
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); rg.setIndex(idx); rg.computeVertexNormals(); roads.push(rg);
    // barriers: one each side, pivot on the left kerb as you approach
    for (const s of [-1, 1]) { const bd = X.sp[s] + 4.5, px = X.x + X.rx * s * bd + X.tx * s * 3.6, pz = X.z + X.rz * s * bd + X.tz * s * 3.6; booms.push({ X, s, x: px, z: pz, y: height(px, pz) });
      lodges.push(B(0.3, 1.1, 0.3, 0, 0.55, 0, 0xf2c230).applyMatrix4(new THREE.Matrix4().makeTranslation(px, height(px, pz), pz))); }
    const lx = X.x + X.rx * (X.sp[1] + 9) + X.tx * 9, lz = X.z + X.rz * (X.sp[1] + 9) + X.tz * 9, ly = height(lx, lz), yaw = Math.atan2(X.tx, X.tz);
    const hut = mergeGeometries([B(3.2, 2.6, 2.6, 0, 1.3, 0, 0xe7dcc0), B(3.8, 0.18, 3.2, 0, 2.7, 0, 0x8c3a2c), B(0.9, 1.9, 0.05, 0.6, 0.95, 1.31, 0x5a4636), B(0.8, 0.7, 0.05, -0.8, 1.5, 1.31, 0x2a3540), C(0.07, 4, -1.8, 2, 1.2, 0x666666), B(0.5, 0.3, 0.3, -1.8, 4.0, 1.2, 0xeeeeee)]);
    hut.rotateY(yaw).translate(lx, ly, lz); lodges.push(hut);
    // vehicles queued outside each barrier, shown while the gates are shut
    const vs = []; for (const s of [-1, 1]) { const kinds = ['auto', 'bike', 'tractor', 'auto', 'truck', 'bike'], n = 2 + Math.floor(hash(X.i, s) * 4); let d = X.sp[s] + 8.5;
      for (let j = 0; j < n; j++) { const kd = kinds[Math.floor(hash(X.i * 3 + j, s * 7) * kinds.length)], len = { auto: 2.8, bike: 1.8, tractor: 3.6, truck: 7.2 }[kd], col = [0xf2c230, 0x2f8b3e, 0x1f5fbf, 0xc8202f, 0xe8e8e8][Math.floor(hash(j, X.i) * 5)];
        const dd = d + len / 2, x = X.x + X.rx * s * dd - X.tx * s * 1.6, z = X.z + X.rz * s * dd - X.tz * s * 1.6;
        const g = k.cars[kd](kd === 'auto' ? (hash(j, 3) < 0.5 ? 0x2f8b3e : 0xf2c230) : col).rotateY(Math.atan2(-X.rz * s, X.rx * s) + 0).translate(x, height(x, z), z); vs.push(g); d += len + 1.2; } }
    X.queue = new THREE.Mesh(mergeGeometries(vs), k.vehicleMat); X.queue.castShadow = X.queue.receiveShadow = true; X.queue.visible = false; grp.add(X.queue);
    // whistle boards 600 m out on each side, on the left of the approaching train
    for (const d of [-1, 1]) { const j = X.i - d * 150; if (j < 2 || j > X.p.n - 3) continue; const q = at(X.p, j), side = -d * 3.8, bx = q.x + q.rx * side, bz = q.z + q.rz * side;
      wlb.push({ x: bx, z: bz, y: height(bx, bz), yaw: Math.atan2(-q.tx * d, -q.tz * d) }); }
  }
  if (roads.length) { const m = new THREE.Mesh(mergeGeometries(roads), k.road); m.receiveShadow = true; grp.add(m); }
  if (lodges.length) { const m = new THREE.Mesh(mergeGeometries(lodges), k.vc); m.castShadow = m.receiveShadow = true; grp.add(m); }
  const boomGeo = new THREE.BoxGeometry(7.4, 0.14, 0.14).translate(3.7, 0, 0), boomI = new THREE.InstancedMesh(boomGeo, k.boom, Math.max(1, booms.length)); boomI.count = booms.length; boomI.castShadow = true; grp.add(boomI);
  const placeBooms = () => { booms.forEach((b, n) => { const X = b.X, yaw = Math.atan2(X.rz * b.s, -X.rx * b.s); // boom points across the road (toward -t*s)
    o.position.set(b.x, b.y + 1.05, b.z); o.rotation.set(0, Math.atan2(X.tz * b.s, -X.tx * b.s), X.ang, 'YXZ'); void yaw; o.scale.set(1, 1, 1); o.updateMatrix(); boomI.setMatrixAt(n, o.matrix); }); boomI.instanceMatrix.needsUpdate = true; };
  placeBooms();
  if (wlb.length) { const post = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.05, 2.2, 6).translate(0, 1.1, 0), k.vc, wlb.length), face = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.9, 0.9).translate(0, 2.4, 0.03), k.wl, wlb.length);
    wlb.forEach((w, n) => { o.position.set(w.x, w.y, w.z); o.rotation.set(0, w.yaw, 0); o.scale.set(1, 1, 1); o.updateMatrix(); post.setMatrixAt(n, o.matrix); face.setMatrixAt(n, o.matrix); });
    post.geometry = paintGeo(post.geometry, 0x333333); post.castShadow = face.castShadow = true; grp.add(post, face); }

  // ---------- kilometre posts, 100 m posts and telegraph poles ----------
  const kms = [], hms = [], poles = [], wires = [];
  // one set of posts per corridor: skip a line that runs within 40 m of a longer one already chosen
  const longest = []; for (const p of [...main].sort((a, b) => b.n - a.n)) { const m = Math.floor(p.n / 2); if (!longest.some(q => { for (let i = 0; i < q.n; i += 10) if (Math.hypot(q.x[i] - p.x[m], q.z[i] - p.z[m]) < 40) return true; return false; })) longest.push(p); }
  for (const p of longest.slice(0, 6)) for (let i = 25; i < p.n - 5; i += 25) { const q = at(p, i), side = -4.2; if (p.kinds[i] || !inside(q.x, q.z, 20)) continue;
    const x = q.x + q.rx * side, z = q.z + q.rz * side; (i % 250 === 0 ? kms : hms).push({ x, z, y: height(x, z), yaw: Math.atan2(q.tx, q.tz) }); }
  for (const p of main) { if (p.flags & F.electrified) continue; let prev = null;
    for (let i = 0; i < p.n; i += 15) { const q = at(p, i), side = -9; if (p.kinds[i] || !inside(q.x, q.z, 20)) { prev = null; continue; }
      const x = q.x + q.rx * side, z = q.z + q.rz * side, y = height(x, z); if (field.nearest(x, z, 4)) { prev = null; continue; }
      poles.push({ x, z, y, yaw: Math.atan2(q.tx, q.tz) });
      if (prev) for (const off of [-0.45, 0, 0.45]) for (let s = 0; s < 6; s++) { const f0 = s / 6, f1 = (s + 1) / 6, sag = f => 0.55 * 4 * f * (1 - f);
        const P = f => [prev.x + (x - prev.x) * f + q.tx * 0 + q.rx * off, prev.y + 6.6 + (y - prev.y) * f - sag(f), prev.z + (z - prev.z) * f + q.rz * off]; wires.push(...P(f0), ...P(f1)); }
      prev = { x, y, z }; } }
  const inst = (geo, mat, list, shadow = true) => { if (!list.length) return; const m = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((q, n) => { o.position.set(q.x, q.y, q.z); o.rotation.set(0, q.yaw, 0); o.scale.set(1, 1, 1); o.updateMatrix(); m.setMatrixAt(n, o.matrix); }); m.castShadow = shadow; m.receiveShadow = true; grp.add(m); };
  inst(new THREE.BoxGeometry(0.42, 0.75, 0.14).translate(0, 0.32, 0), k.km, kms);
  inst(paintGeo(new THREE.BoxGeometry(0.14, 0.42, 0.1).translate(0, 0.18, 0), 0xe9e4d6), k.vc, hms, false);
  inst(mergeGeometries([C(0.11, 7.2, 0, 3.4, 0, 0x6d665c), B(1.3, 0.1, 0.1, 0, 6.7, 0, 0x5a4636), ...[-0.45, 0, 0.45].map(x => C(0.04, 0.12, x, 6.8, 0, 0x2a5a8a))]).rotateY(Math.PI / 2), k.vc, poles);
  if (wires.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3)); grp.add(new THREE.LineSegments(g, k.wire)); }

  // ---------- cattle and children ----------
  // Small herds grazing near the line (white zebu with a hump, grey cows, black buffalo), and at each crossing a few
  // children on the road who wave when a train comes by.
  const cap = (r, l, c, f) => { const g = paintGeo(new THREE.CapsuleGeometry(r, l, 3, 8), c); f(g); return g; };
  const cow = col => mergeGeometries([cap(0.38, 1.1, col, g => g.rotateZ(Math.PI / 2).scale(1, 1, 0.85).translate(0, 1.0, 0)), cap(0.2, 0.15, col, g => g.translate(-0.35, 1.45, 0)),          // body, hump
    cap(0.16, 0.42, col, g => g.rotateZ(-0.9).translate(1.02, 1.15, 0)), cap(0.06, 0.16, 0x2a2a2a, g => g.rotateZ(0.5).translate(1.2, 1.45, 0.12)), cap(0.06, 0.16, 0x2a2a2a, g => g.rotateZ(0.5).translate(1.2, 1.45, -0.12)),
    ...[[0.55, 0.22], [0.55, -0.22], [-0.55, 0.22], [-0.55, -0.22]].map(([x, z]) => cap(0.07, 0.55, col, g => g.translate(x, 0.36, z))), cap(0.03, 0.6, col, g => g.rotateZ(0.25).translate(-0.85, 0.75, 0))]);
  const herds = [], cattle = [];
  for (const [pi, p] of main.entries()) for (let i = 80 + Math.floor(hash(pi, 31) * 300); i < p.n - 80; i += 380 + Math.floor(hash(pi, i) * 400)) {
    const q = at(p, i), d = (hash(i, pi) < 0.5 ? -1 : 1) * (35 + hash(pi, i * 3) * 110), cx = q.x + q.rx * d, cz = q.z + q.rz * d;
    if (!inside(cx, cz, 80) || nearSite(cx, cz, 400) || field.nearest(cx, cz, 18)) continue; herds.push([cx, cz]);
    const n = 3 + Math.floor(hash(i, 5) * 6), buff = hash(i, 9) < 0.3;
    for (let j = 0; j < n; j++) { const x = cx + (hash(i, j) - 0.5) * 30, z = cz + (hash(j, i) - 0.5) * 30; if (field.nearest(x, z, 8)) continue;
      cattle.push({ x, z, y: height(x, z), yaw: hash(i + j, 7) * 6.28, col: buff ? 0x24221f : [0xeeeae0, 0xdcd6c8, 0xb9b2a6, 0x8a6a4a][Math.floor(hash(j, i + 1) * 4)] }); } }
  if (cattle.length) { const geo = cow(0xffffff), m = new THREE.InstancedMesh(geo, k.vehicleMat, cattle.length), c = new THREE.Color();
    cattle.forEach((q, n) => { o.position.set(q.x, q.y, q.z); o.rotation.set(0, q.yaw, 0); o.scale.setScalar(0.95 + (n % 5) * 0.03); o.updateMatrix(); m.setMatrixAt(n, o.matrix); m.setColorAt(n, c.set(q.col)); });
    m.castShadow = m.receiveShadow = true; grp.add(m); }
  // children: body from the platform kit, a separate arm that swings overhead to wave
  const kids = [], pk = personKit();
  for (const X of xings) for (let j = 0; j < 2 + Math.floor(hash(X.i, 3) * 3); j++) { const s = hash(X.i, j) < 0.5 ? -1 : 1, d = X.sp[s] + 7 + j * 1.3, x = X.x + X.rx * s * d + X.tx * (2.2 + hash(j, X.i) * 3), z = X.z + X.rz * s * d + X.tz * (2.2 + hash(j, X.i) * 3);
    kids.push({ x, z, y: height(x, z), yaw: Math.atan2(-X.rx * s, -X.rz * s), X, sc: 0.55 + hash(j, 4) * 0.15, col: ['#f2f2f2', '#3f6fb5', '#d84315', '#2e7d32', '#f2c230'][Math.floor(hash(j, X.i + 2) * 5)], ph: hash(X.i, j + 9) * 6 }); }
  let kidBody = null, kidHead = null, kidArm = null;
  if (kids.length) { const c = new THREE.Color(); kidBody = new THREE.InstancedMesh(pk.man, pk.vc, kids.length); kidHead = new THREE.InstancedMesh(pk.head, pk.vc, kids.length);
    kidArm = new THREE.InstancedMesh(paintGeo(new THREE.CapsuleGeometry(0.05, 0.5, 3, 6).translate(0, -0.3, 0), 0xffffff), pk.vc, kids.length);
    kids.forEach((q, n) => { o.position.set(q.x, q.y, q.z); o.rotation.set(0, q.yaw, 0); o.scale.setScalar(q.sc); o.updateMatrix(); kidBody.setMatrixAt(n, o.matrix); kidHead.setMatrixAt(n, o.matrix);
      kidBody.setColorAt(n, c.set(q.col)); kidHead.setColorAt(n, c.set(['#8d5a3b', '#7a4a2e', '#a0694a'][n % 3])); kidArm.setColorAt(n, c.set('#8d5a3b')); });
    for (const m of [kidBody, kidHead, kidArm]) { m.castShadow = true; grp.add(m); } }
  const placeArms = (t, near) => { if (!kidArm) return; const M = new THREE.Matrix4(), A = new THREE.Matrix4();
    kids.forEach((q, n) => { const wave = near.has(q.X) ? 1 : 0; o.position.set(q.x, q.y, q.z); o.rotation.set(0, q.yaw, 0); o.scale.setScalar(q.sc); o.updateMatrix(); M.copy(o.matrix);
      // shoulder at (0.26, 1.4); resting the arm hangs, waving it swings above the head
      const ang = wave ? Math.PI * 0.85 + 0.45 * Math.sin(t * 9 + q.ph) : 0.08; A.makeTranslation(0.26, 1.4, 0).multiply(new THREE.Matrix4().makeRotationZ(ang)); kidArm.setMatrixAt(n, M.clone().multiply(A)); });
    kidArm.instanceMatrix.needsUpdate = true; };
  placeArms(0, new Set());
  let waveT = 0, waving = new Set();

  // ---------- updates ----------
  // trains: [{ pts: [[x, z], ...], v, no }] sampled along each train; returns events (horn at whistle boards)
  let acc = 0;
  grp.userData.update = (dt, trains) => {
    acc += dt;
    // semaphore arms swing toward their target
    if (sm.length) { let moved = false; sm.forEach((s, n) => { if (Math.abs(s.arm - s.target) > 0.005) { s.arm += Math.sign(s.target - s.arm) * Math.min(Math.abs(s.target - s.arm), dt * 0.9); moved = true; }
      const M = s.M.clone().multiply(new THREE.Matrix4().makeTranslation(0.12, 6.7, 0)).multiply(new THREE.Matrix4().makeRotationZ(s.arm)); armI.setMatrixAt(n, M); specI.setMatrixAt(n, M); });
      if (moved || !grp.userData.armsSet) { armI.instanceMatrix.needsUpdate = specI.instanceMatrix.needsUpdate = true; grp.userData.armsSet = true; } }
    // barriers swing
    let bm = false; for (const X of xings) { const want = X.closed ? 0 : 1.35; if (Math.abs(X.ang - want) > 0.002) { X.ang += Math.sign(want - X.ang) * Math.min(Math.abs(want - X.ang), dt * 0.45); bm = true; } X.queue.visible = X.closed || X.ang < 1.2; }
    if (bm) placeBooms();
    waveT += dt; if (waving.size || grp.userData.wasWaving) { placeArms(waveT, waving); grp.userData.wasWaving = waving.size > 0; }
    if (acc < 0.25) return; acc = 0;
    // where each train is on each path: sample points -> (path, index)
    const on = trains.map(t => ({ t, hits: t.pts.map(([x, z]) => field.nearest(x, z, 6)).filter(Boolean) }));
    // the direction trains really run on each path turns its signals to face them
    for (const { t, hits } of on) { if (t.v < 2 || hits.length < 2) continue; const a = hits[0], b = hits[hits.length - 1]; if (a.p !== b.p) continue; const dir = Math.sign(a.i - b.i) || 1;
      const path = a.p; if (path.sigDir === dir) continue; path.sigDir = dir; let flipped = false; for (const s of sigs) if (s.p === path && s.dir !== dir) { s.dir = dir; s.state = -1; flipped = true; } if (flipped) place(); }
    sigs.forEach(s => { let ahead = Infinity; for (const { hits } of on) for (const h of hits) if (h.p === s.p) { const d = (h.i - s.i) * s.dir; if (d > -3 && d < ahead) ahead = d; }
      const a = ahead < BLOCK ? 0 : ahead < 2 * BLOCK ? 1 : ahead < 3 * BLOCK ? 2 : 3; setAspect(s, s.sem ? sm.indexOf(s) : cl.indexOf(s), s.sem ? Math.min(a, 1) * 3 : a); });
    // crossings close when a train is within 1.1 km and coming closer, or right on it
    for (const X of xings) { let close = false;
      for (const { t } of on) { let dmin = Infinity; for (const [x, z] of t.pts) dmin = Math.min(dmin, Math.hypot(x - X.x, z - X.z)); const prev = X.near.get(t.no) ?? dmin; X.near.set(t.no, dmin);
        if (dmin < 70 || (dmin < 1100 && dmin <= prev + 0.5 && t.v > 1)) close = true; }
      X.closed = close; }
    // children wave while a train is within 250 m of their crossing
    waving = new Set(xings.filter(X => trains.some(t => t.v > 5 && t.pts.some(([x, z]) => Math.hypot(x - X.x, z - X.z) < 250))));
  };
  // whistle boards: a train's front passing one sounds the horn (each board once a minute at most)
  const blown = new Map();
  grp.userData.whistles = (trains, now) => { const out = [];
    for (const t of trains) { if (t.v < 5) continue; const [x, z] = t.pts[0];
      wlb.forEach((w, n) => { if (Math.abs(w.x - x) < 25 && Math.abs(w.z - z) < 25 && Math.hypot(w.x - x, w.z - z) < 14 && now - (blown.get(n) || -1e9) > 60000) { blown.set(n, now); out.push({ no: t.no, x, z }); } }); }
    return out; };
  // the next signal ahead of a point heading (hx, hz): { a: aspect 0 red .. 3 green, d: metres, sem }
  grp.userData.ahead = (x, z, hx, hz) => { const h = field.nearest(x, z, 8); if (!h) return null; const q = at(h.p, h.i), dir = q.tx * hx + q.tz * hz > 0 ? 1 : -1; let best = null;
    for (const s of sigs) if (s.p === h.p && s.dir === dir) { const d = (s.i - h.i) * dir; if (d > 0 && d < 900 && (!best || d < best.d)) best = { a: s.state, d, sem: s.sem }; }
    return best && { ...best, d: best.d * 4 }; };
  grp.userData.crossings = xings; grp.userData.whistle = wlb;
  grp.userData.counts = { signals: sigs.length, crossings: xings.length, kmPosts: kms.length, poles: poles.length, cattle: cattle.length, herds: herds.length, kids: kids.length };
  return grp;
}
