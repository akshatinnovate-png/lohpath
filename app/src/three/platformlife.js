// Life on the platforms, the way an Indian station looks:
//  - coach-position boards hung along the platform, red LED cells showing where each coach of the next train due will
//    stop (ENG, B1, B2, A1 ...), from that train's real consist; people gather under the board for their coach
//  - passengers by the hour: thin at 3 am, packed at the morning and evening peaks, more at busy junctions. White
//    kurtas and office shirts, saris and salwars in marigold, magenta and peacock blue, school kids, luggage; a few walk
//  - the yellow safety strip along the edge, platform-number boards at both ends, benches, a chai stall with its sign
//    and a tube light, and tube lights under the canopy that come on at night
// Where people stand and how many is made up from these rules, not counted: it is a typical scene.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const rnd = seed => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const gauss = r => (r() + r() + r() - 1.5) / 1.5;
const ni = g => { if (g.index) g = g.toNonIndexed(); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color', 'uv'].includes(k)) g.deleteAttribute(k); return g; };
const paint = (g, hex) => { g = ni(g); g.deleteAttribute('uv'); const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], 3 * i); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
const B = (w, h, d, x, y, z, c) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c);
const C = (r0, r1, h, x, y, z, c, s = 8) => paint(new THREE.CylinderGeometry(r0, r1, h, s).translate(x, y, z), c);

// clothes and skin, from what you actually see on a platform
const CLOTHES = ['#f2efe6', '#f2efe6', '#e9e4d8', '#ffffff', '#1f3a68', '#2b4f8c', '#6e7d91', '#8b1d2c', '#3d5a40', '#c9b28a', '#55463a', '#202226', '#b04a2a', '#d8cfb8'];
const SARIS = ['#e8930c', '#c2185b', '#00838f', '#2e7d32', '#ad1457', '#f2c230', '#6a1b9a', '#d84315', '#1565c0', '#e57373', '#f06292', '#ffb300'];
const SKIN = ['#8d5a3b', '#7a4a2e', '#a0694a', '#6b3f26', '#b07a55', '#5e3820', '#946043'];

let K = null;
export function personKit() { return kit(); }
function kit() {
  if (K) return K;
  // rounded limbs (capsules) and a chest a little flatter than it is wide, so figures read as people, not blocks
  const cap = (r, l, x, y, z, c, rz = 0, sx = 1, sz = 1) => paint(new THREE.CapsuleGeometry(r, l, 3, 8).scale(sx, 1, sz).rotateZ(rz).translate(x, y, z), c);
  const man = mergeGeometries([cap(0.075, 0.68, -0.09, 0.44, 0, 0x5a5a5a), cap(0.075, 0.68, 0.09, 0.44, 0, 0x5a5a5a),                  // legs, a shade darker than the shirt
    cap(0.19, 0.34, 0, 1.17, 0, 0xffffff, 0, 1, 0.68), cap(0.05, 0.5, -0.24, 1.13, 0, 0xffffff, 0.1), cap(0.05, 0.5, 0.24, 1.13, 0, 0xffffff, -0.1), C(0.05, 0.06, 0.1, 0, 1.5, 0, 0x8d5a3b)]);
  const woman = mergeGeometries([C(0.17, 0.3, 1.2, 0, 0.6, 0, 0xffffff, 14), cap(0.165, 0.22, 0, 1.22, 0, 0xffffff, 0, 1, 0.7),             // sari falling to the feet, blouse
    paint(new THREE.CylinderGeometry(0.2, 0.15, 0.7, 10, 1, true, 0, Math.PI).rotateZ(0.35).translate(0.05, 1.12, -0.02), 0xffffff),         // pallu over the left shoulder
    cap(0.045, 0.42, -0.22, 1.12, 0, 0x8d5a3b, 0.12), cap(0.045, 0.42, 0.22, 1.12, 0, 0xffffff, -0.12), C(0.045, 0.055, 0.1, 0, 1.5, 0, 0x8d5a3b)]);
  const head = mergeGeometries([paint(new THREE.SphereGeometry(0.1, 12, 10).scale(0.9, 1.1, 0.95).translate(0, 1.64, 0), 0xffffff),
    paint(new THREE.SphereGeometry(0.104, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.42).scale(0.92, 1.05, 1).translate(0, 1.66, -0.012), 0x141010)]);
  const bag = B(0.45, 0.6, 0.22, 0, 0.3, 0, 0xffffff);
  const vc = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  // the chai stall: counter, back shelves, roof, kettle and glass jars
  const stall = mergeGeometries([B(2.6, 1.05, 1.5, 0, 0.52, 0, 0x2e6f8e), B(2.7, 0.06, 1.6, 0, 1.08, 0, 0xc9c3b2), B(2.6, 2.4, 0.12, 0, 1.2, -0.7, 0x2e6f8e), B(2.9, 0.1, 1.9, 0, 2.45, 0.05, 0xb8352a),
    C(0.02, 0.02, 1.4, -1.3, 1.75, 0.65, 0x777777), C(0.02, 0.02, 1.4, 1.3, 1.75, 0.65, 0x777777), C(0.17, 0.2, 0.32, -0.8, 1.27, 0.1, 0xb8bcc2, 12), C(0.03, 0.03, 0.12, -0.6, 1.36, 0.1, 0xb8bcc2),
    ...[-0.2, 0.15, 0.5, 0.85].map(x => C(0.1, 0.1, 0.24, x, 1.23, 0.3, 0xe0c060, 8)), B(2.2, 0.05, 0.3, 0, 1.75, -0.5, 0x8a6a4a), B(2.2, 0.05, 0.3, 0, 2.05, -0.5, 0x8a6a4a)]);
  const bench = mergeGeometries([B(1.9, 0.06, 0.42, 0, 0.45, 0, 0x2f6d4a), B(1.9, 0.38, 0.05, 0, 0.7, -0.2, 0x2f6d4a), B(0.06, 0.45, 0.4, -0.85, 0.22, 0, 0x333333), B(0.06, 0.45, 0.4, 0.85, 0.22, 0, 0x333333)]);
  const pole = mergeGeometries([C(0.05, 0.05, 3.9, 0, 1.95, 0, 0x6d737a), B(1.5, 0.06, 0.06, 0, 3.86, 0, 0x6d737a)]);
  const signTex = (() => { const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d'); g.fillStyle = '#b8352a'; g.fillRect(0, 0, 256, 64);
    g.fillStyle = '#ffd34a'; g.textAlign = 'center'; g.font = 'bold 34px "Nirmala UI", "Mangal", sans-serif'; g.fillText('चाय · नाश्ता', 128, 30); g.font = 'bold 16px "Segoe UI", sans-serif'; g.fillText('TEA · SNACKS', 128, 54);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  K = { man, woman, head, bag, vc, stall, bench, pole, sign: new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.6 }),
    tube: new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xf2f6ff, emissiveIntensity: 0 }), edge: new THREE.MeshStandardMaterial({ color: 0xf0c419, roughness: 0.7 }),
    boardBox: new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.6, metalness: 0.3 }) };
  return K;
}

// a polyline with arc length: point and tangent at distance s
function along(pts) {
  const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const L = cum.at(-1);
  return { L, at: s => { s = Math.max(0, Math.min(L, s)); let i = 1; while (i < cum.length - 1 && cum[i] < s) i++; const a = pts[i - 1], b = pts[i], l = cum[i] - cum[i - 1] || 1, f = (s - cum[i - 1]) / l;
    return { x: a[0] + (b[0] - a[0]) * f, z: a[1] + (b[1] - a[1]) * f, tx: (b[0] - a[0]) / l, tz: (b[1] - a[1]) / l }; } };
}

// lines: [{ pts, top, w, canopy }] from buildPlatforms; sites: station sites ({ code, x, z, nx, nz, big, weekly })
export function buildPlatformLife({ lines, sites }) {
  const k = kit(), grp = new THREE.Group(), o = new THREE.Object3D(), plats = [];
  // which station each platform belongs to, and its number counted out from the station building
  for (const ln of lines) { const A = along(ln.pts); if (A.L < 40) continue; const m = A.at(A.L / 2);
    let st = null, bd = 700; for (const s of sites) { const d = Math.hypot(s.x - m.x, s.z - m.z); if (d < bd) { bd = d; st = s; } } if (!st) continue;
    plats.push({ ...ln, A, st, off: (m.x - st.x) * st.nx + (m.z - st.z) * st.nz }); }
  const byStation = new Map(); for (const p of plats) { const l = byStation.get(p.st.code) || []; l.push(p); byStation.set(p.st.code, l); }
  for (const l of byStation.values()) l.sort((a, b) => Math.abs(a.off) - Math.abs(b.off)).forEach((p, i) => { p.no = i + 1; });

  const edges = [], benches = [], stalls = [], signs = [], tubes = [], poles = [], numberBoards = [];
  const men = [], women = [], heads = [], bags = [];
  const r = rnd(97);
  for (const p of plats) {
    const { A, w, top } = p, half = w / 2;
    // yellow edge strips
    for (const sd of [-1, 1]) { const pos = [], idx = []; let n = 0;
      for (let s = 0; s <= A.L; s += Math.min(4, A.L)) { const q = A.at(s), nx = -q.tz, nz = q.tx, o1 = sd * (half - 0.55), o2 = sd * (half - 0.25);
        pos.push(q.x + nx * o1, top + 0.012, q.z + nz * o1, q.x + nx * o2, top + 0.012, q.z + nz * o2); if (n) { const a = 2 * n - 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } n++; }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); edges.push(g); }
    const put = (list, s, lat, yaw = 0, extra = {}) => { const q = A.at(s); list.push({ x: q.x - q.tz * lat, z: q.z + q.tx * lat, y: top, yaw: Math.atan2(q.tx, q.tz) + yaw, ...extra }); };
    // coach-position boards every 24 m along the middle of the platform, from the end the engine stops at
    p.boards = []; const nB = Math.min(26, Math.floor((A.L - 10) / 24) + 1), s0 = (A.L - (nB - 1) * 24) / 2;
    for (let i = 0; i < nB; i++) { put(poles, s0 + i * 24, 0, 0); p.boards.push(s0 + i * 24); }
    // tube lights under the canopy over the middle third
    if (p.canopy) for (let s = A.L / 3; s < A.L * 2 / 3; s += 6) put(tubes, s, 0, 0);
    // benches and stalls in the middle band, clear of the boards
    for (let s = s0 + 12; s < A.L - 10; s += 36) put(benches, s, (r() < 0.5 ? -1 : 1) * 0.8, Math.PI / 2 * (r() < 0.5 ? 1 : -1));
    for (const f of A.L > 90 ? [0.32, 0.71] : [0.5]) put(stalls, s0 + Math.round((A.L * f - s0) / 24) * 24 + 12, 0, r() < 0.5 ? Math.PI / 2 : -Math.PI / 2);
    // platform number boards at both ends
    for (const s of [3, A.L - 3]) put(numberBoards, s, 0, 0, { no: p.no });
    // passengers: up to 2.2 per board gap and metre of width at the busiest; drawn in a random order so fewer show off-peak
    const busy = Math.min(1, 0.25 + (p.st.weekly || 0) / 1500 + (p.st.big ? 0.35 : 0)), n = Math.round(nB * 24 * w * 0.09 * busy);
    for (let i = 0; i < n; i++) {
      const cluster = r() < 0.7, s = cluster ? p.boards[Math.floor(r() * nB)] + gauss(r) * 5 : r() * A.L, lat = (r() * 2 - 1) * (half - 0.9);
      const q = A.at(s), x = q.x - q.tz * lat, z = q.z + q.tx * lat, edge = Math.sign(lat) || 1, faceTrack = Math.atan2(-q.tz * edge, q.tx * edge);
      const kid = r() < 0.1, sc = kid ? 0.58 + r() * 0.12 : 0.92 + r() * 0.14, female = r() < 0.38, yaw = r() < 0.6 ? faceTrack + gauss(r) * 0.6 : r() * 6.28;
      const walk = !kid && r() < 0.08 ? { s, lat, dir: r() < 0.5 ? 1 : -1, v: 1.1 + r() * 0.5, A, top } : null;
      const col = kid ? (r() < 0.6 ? '#f2f2f2' : '#3f6fb5') : female ? SARIS[Math.floor(r() * SARIS.length)] : CLOTHES[Math.floor(r() * CLOTHES.length)];
      const rec = { x, z, y: top, yaw, sc, col, skin: SKIN[Math.floor(r() * SKIN.length)], walk, order: r() };
      (female ? women : men).push(rec); heads.push(rec); rec.female = female;
      if (!walk && !kid && r() < 0.22) bags.push({ x: x + Math.cos(yaw) * 0.35, z: z - Math.sin(yaw) * 0.35, y: top, yaw, sc: 1, col: ['#3a3f4a', '#7a2a2a', '#2a4a7a', '#55505a'][Math.floor(r() * 4)], order: rec.order });
    }
  }
  if (edges.length) { const m = new THREE.Mesh(mergeGeometries(edges), k.edge); m.receiveShadow = true; grp.add(m); }
  const inst = (geo, mat, list, colorOf) => { if (!list.length) return null; list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const m = new THREE.InstancedMesh(geo, mat, list.length); const c = new THREE.Color();
    list.forEach((q, i) => { o.position.set(q.x, q.y, q.z); o.rotation.set(0, q.yaw, 0); o.scale.setScalar(q.sc ?? 1); o.updateMatrix(); m.setMatrixAt(i, o.matrix); if (colorOf) m.setColorAt(i, c.set(colorOf(q))); });
    m.castShadow = true; m.receiveShadow = true; grp.add(m); return m; };
  const people = [[inst(k.man, k.vc, men, q => q.col), men], [inst(k.woman, k.vc, women, q => q.col), women], [inst(k.head, k.vc, heads, q => q.skin), heads], [inst(k.bag, k.vc, bags, q => q.col), bags]].filter(([m]) => m);
  inst(k.bench, k.vc, benches); inst(k.stall, k.vc, stalls);
  if (stalls.length) { const s = new THREE.InstancedMesh(new THREE.PlaneGeometry(2.4, 0.6).translate(0, 2.78, 0.96), k.sign, stalls.length); const s2 = new THREE.InstancedMesh(new THREE.BoxGeometry(1.2, 0.05, 0.08).translate(0, 2.36, 0.6), k.tube, stalls.length);
    stalls.forEach((q, i) => { o.position.set(q.x, q.y, q.z); o.rotation.set(0, q.yaw, 0); o.scale.setScalar(1); o.updateMatrix(); s.setMatrixAt(i, o.matrix); s2.setMatrixAt(i, o.matrix); }); grp.add(s, s2); }
  inst(k.pole, k.vc, poles);
  if (tubes.length) inst(new THREE.BoxGeometry(0.08, 0.05, 1.25).translate(0, 4.05, 0), k.tube, tubes);
  // platform number boards: yellow with the number big, "प्लेटफार्म" above
  for (const nb of numberBoards) { const c = document.createElement('canvas'); c.width = 128; c.height = 160; const g = c.getContext('2d'); g.fillStyle = '#f2c230'; g.fillRect(0, 0, 128, 160); g.strokeStyle = '#111'; g.lineWidth = 6; g.strokeRect(3, 3, 122, 154);
    g.fillStyle = '#111'; g.textAlign = 'center'; g.font = 'bold 22px "Nirmala UI", sans-serif'; g.fillText('प्लेटफार्म', 64, 32); g.font = 'bold 15px "Segoe UI", sans-serif'; g.fillText('PLATFORM', 64, 50); g.font = 'bold 92px "Segoe UI", sans-serif'; g.fillText(String(nb.no), 64, 140);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, side: THREE.DoubleSide });
    const m = new THREE.Mesh(mergeGeometries([new THREE.PlaneGeometry(1.0, 1.25).translate(0, 3.1, 0)]), mat); m.position.set(nb.x, nb.y, nb.z); m.rotation.y = nb.yaw + Math.PI / 2;
    const post = new THREE.Mesh(C(0.05, 0.05, 2.5, 0, 1.25, 0, 0x333333), k.vc); m.add(post); grp.add(m); }
  // coach-position boards: one LED strip texture per platform, each board shows its own cell
  for (const p of plats) { const n = p.boards.length, cv = document.createElement('canvas'); cv.width = 128 * n; cv.height = 48; const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.magFilter = THREE.LinearFilter;
    const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }), geos = [];
    p.boards.forEach((s, i) => { const q = p.A.at(s), yaw = Math.atan2(q.tx, q.tz) + Math.PI / 2;
      for (const side of [1, -1]) { const g = new THREE.PlaneGeometry(1.1, 0.4); const uv = g.attributes.uv; for (let j = 0; j < uv.count; j++) uv.setX(j, (i + (side > 0 ? uv.getX(j) : 1 - uv.getX(j))) / n);
        g.rotateY(side > 0 ? 0 : Math.PI).translate(0, 0, side * 0.07).rotateY(yaw).translate(q.x, p.top + 3.42, q.z); geos.push(g); } });
    const boxes = p.boards.map(s => { const q = p.A.at(s); return new THREE.BoxGeometry(1.25, 0.52, 0.12).rotateY(Math.atan2(q.tx, q.tz) + Math.PI / 2).translate(q.x, p.top + 3.42, q.z); });
    grp.add(new THREE.Mesh(mergeGeometries(boxes), k.boardBox), new THREE.Mesh(mergeGeometries(geos), mat));
    p.led = { cv, tex, n }; drawBoards(p, null); }

  // ---------- updates ----------
  let tHour = -1;
  grp.userData.update = (dt, hour, night) => {
    k.tube.emissiveIntensity = night * 2.2;
    // crowd by the hour: thin before dawn, peaks around 9 and 19
    if (Math.abs(hour - tHour) > 0.1) { tHour = hour; const f = 0.12 + 0.88 * Math.max(Math.exp(-((hour - 9) ** 2) / 6), Math.exp(-((hour - 19) ** 2) / 8), hour > 6 && hour < 22 ? 0.5 : 0);
      for (const [m, list] of people) m.count = Math.round(list.length * f); }
    // walkers stroll up and down
    for (const [m, list] of people) { let moved = false; for (let i = 0; i < m.count; i++) { const q = list[i]; if (!q.walk) continue; const wk = q.walk;
      wk.s += wk.dir * wk.v * dt; if (wk.s < 5 || wk.s > wk.A.L - 5) wk.dir *= -1; const a = wk.A.at(wk.s), bob = Math.abs(Math.sin(wk.s * 3.2)) * 0.04;
      o.position.set(a.x - a.tz * wk.lat, wk.top + bob, a.z + a.tx * wk.lat); o.rotation.set(0, Math.atan2(a.tx * wk.dir, a.tz * wk.dir), 0); o.scale.setScalar(q.sc); o.updateMatrix(); m.setMatrixAt(i, o.matrix); moved = true; }
      if (moved) m.instanceMatrix.needsUpdate = true; }
  };
  // trainsFor(code) -> [{ no, labels }] soonest first; each platform of a station shows the next train in turn
  grp.userData.setTrains = trainsFor => { for (const [code, list] of byStation) { const due = trainsFor(code) || []; list.forEach((p, i) => drawBoards(p, due[i] || null)); } };
  grp.userData.platforms = plats.length;
  return grp;
}

// Red dot-matrix cells: the train number on the end boards, a coach code on the rest
function drawBoards(p, train) {
  const { cv, tex, n } = p.led, g = cv.getContext('2d'); g.fillStyle = '#0b0b0c'; g.fillRect(0, 0, cv.width, cv.height);
  const labels = train ? train.labels : [];
  for (let i = 0; i < n; i++) { const txt = i < labels.length ? labels[i] : train && i === labels.length ? train.no : '';
    g.fillStyle = txt ? '#ff3a1c' : '#2a0d08'; g.font = `bold ${txt.length > 4 ? 26 : 34}px "Consolas", monospace`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt || '- -', i * 128 + 64, 25); }
  // the LED grid: dark gaps between dots
  g.fillStyle = 'rgba(0,0,0,.55)'; for (let x = 0; x < cv.width; x += 4) g.fillRect(x, 0, 1, cv.height); for (let y = 0; y < cv.height; y += 4) g.fillRect(0, y, cv.width, 1);
  tex.needsUpdate = true;
}
