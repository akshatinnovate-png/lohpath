// Procedural train models: every train type gets its own body shape, livery, nose, bogies and roof equipment.
// Car frame: x along the car (front +x), y up from rail top, z to the right of travel.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cls, LOCOS } from '../classes.js';

const SIDE_TOP = 3.5, FLOOR = 1.15, V_SIDE = 0.38;
const LEN = { lhb: 23.54, icf: 21.34, dd: 23.54, vb: 23.0, emu: 20.7, toy: 8.2, loco: 20.6 };

// Half cross-section (right side, bottom to roof centre): [z, y]. Mirrored for the left.
const PROFILES = {
  coach: [[1.62, FLOOR], [1.64, 1.6], [1.64, SIDE_TOP], [1.5, 3.82], [1.1, 4.0], [0.5, 4.08], [0, 4.1]],
  vb:    [[1.55, FLOOR + 0.05], [1.62, 1.5], [1.64, SIDE_TOP], [1.55, 3.78], [1.2, 3.98], [0.6, 4.06], [0, 4.08]],
  dd:    [[1.62, FLOOR - 0.25], [1.64, 1.6], [1.64, SIDE_TOP + 0.75], [1.45, 4.55], [0.8, 4.72], [0, 4.75]],
  loco:  [[1.55, FLOOR + 0.05], [1.58, 1.6], [1.58, SIDE_TOP + 0.3], [1.45, 4.0], [1.0, 4.12], [0, 4.15]],
  toy:   [[1.05, 0.75], [1.08, 1.0], [1.08, 2.35], [0.9, 2.62], [0, 2.72]],
};

// ---------- textures ----------
const texCache = new Map();
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
// Side art for one car, then wrapped around the body: right side normal, left side rotated 180°, roof band in between.
function bodyTexture(key, draw, roof, lenPx = 1024) {
  if (texCache.has(key)) return texCache.get(key);
  const H = 256, sideH = Math.round(H * V_SIDE), D = 195, [S, s] = canvas(lenPx, D), [E, e] = canvas(lenPx, D); // art is drawn at 195 px tall, then scaled in
  draw(s, e, lenPx, D);
  const [C, g] = canvas(lenPx, H), [CE, ge] = canvas(lenPx, H);
  g.fillStyle = roof; g.fillRect(0, 0, lenPx, H); ge.fillStyle = '#000'; ge.fillRect(0, 0, lenPx, H);
  for (const [ctx, src] of [[g, S], [ge, E]]) {
    ctx.drawImage(src, 0, H - sideH, lenPx, sideH);                                        // right side, v from 0 up
    ctx.save(); ctx.translate(lenPx, sideH); ctx.rotate(Math.PI); ctx.drawImage(src, 0, 0, lenPx, sideH); ctx.restore(); // left side
  }
  const mk = (c, srgb) => { const t = new THREE.CanvasTexture(c); t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  const r = { map: mk(C, true), emissive: mk(CE, true) }; texCache.set(key, r); return r;
}
const shade = (hex, f) => { const c = new THREE.Color(hex); c.multiplyScalar(f); return '#' + c.getHexString(); };

function windows(s, e, x0, x1, y0, y1, w, gap, lit = '#ffd89a', r = 4) {
  const glass = s.createLinearGradient(0, y0, 0, y1); glass.addColorStop(0, '#1b2433'); glass.addColorStop(0.45, '#46566e'); glass.addColorStop(1, '#0f151f');
  for (let x = x0; x + w <= x1; x += w + gap) { s.fillStyle = glass; s.beginPath(); s.roundRect(x, y0, w, y1 - y0, r); s.fill();
    s.strokeStyle = 'rgba(0,0,0,.35)'; s.lineWidth = 2; s.stroke(); e.fillStyle = lit; e.fillRect(x + 2, y0 + 2, w - 4, y1 - y0 - 4); }
}
function door(s, x, w, top, bottom, color) { s.fillStyle = shade(color, 0.82); s.fillRect(x, top, w, bottom - top); s.strokeStyle = 'rgba(0,0,0,.45)'; s.lineWidth = 2; s.strokeRect(x, top, w, bottom - top);
  s.fillStyle = '#26303d'; s.fillRect(x + w * 0.22, top + 10, w * 0.56, (bottom - top) * 0.32); }
const yOf = (m, H) => H * (1 - (m - FLOOR) / (SIDE_TOP - FLOOR)); // metres above rail -> canvas row on the side art

function coachArt(c, label, body, kind) {
  const L = c.livery, ac = /^(A|B|H|E|C|M|G|D)\d|EOG|^DTC|^E1/.test(label);
  return (s, e, W, H) => {
    s.fillStyle = L.base; s.fillRect(0, 0, W, H);
    const wy0 = yOf(2.95, H), wy1 = yOf(2.05, H), sleeper = /^(S|GS|G)\d?/.test(label) && !ac;
    s.fillStyle = L.band; s.fillRect(0, wy0 - 10, W, wy1 - wy0 + 20);                  // window band
    s.fillStyle = L.stripe; s.fillRect(0, yOf(1.6, H), W, 8); s.fillRect(0, wy0 - 18, W, 5);
    s.fillStyle = L.skirt; s.fillRect(0, H - 14, W, 14);
    if (/EOG|SLR|PC|VP/.test(label)) { windows(s, e, W * 0.12, W * 0.42, wy0, wy1, 34, 60, '#ffe9b8'); door(s, W * 0.5, 70, yOf(3.1, H), H - 16, L.base); door(s, W * 0.66, 70, yOf(3.1, H), H - 16, L.base); }
    else windows(s, e, W * 0.1, W * 0.9, wy0, wy1, sleeper ? 44 : body === 'dd' ? 46 : 52, sleeper ? 22 : 12, ac ? '#ffe2b0' : '#fff1c9');
    if (body === 'dd') windows(s, e, W * 0.1, W * 0.9, yOf(1.95, H) + 8, yOf(1.35, H), 46, 12, '#ffe2b0');
    door(s, 8, 56, yOf(3.15, H), H - 16, L.base); door(s, W - 64, 56, yOf(3.15, H), H - 16, L.base);
    s.font = 'bold 26px "Segoe UI", sans-serif'; s.fillStyle = L.stripe; s.textAlign = 'center';
    s.fillText(label, W * 0.08 + 40, yOf(3.3, H)); s.fillText(label, W * 0.92 - 40, yOf(3.3, H));
    s.font = '600 18px "Nirmala UI", "Segoe UI", sans-serif'; s.fillStyle = shade(L.stripe, 0.95); s.fillText('भारतीय रेल   INDIAN RAILWAYS', W * 0.5, H - 26);
    if (kind === 'vb' || kind === 'emu') { s.fillStyle = 'rgba(255,255,255,.08)'; for (let x = 0; x < W; x += 2) s.fillRect(x, 0, 1, H); }
  };
}
function locoArt(lc) {
  return (s, e, W, H) => {
    s.fillStyle = lc.body; s.fillRect(0, 0, W, H);
    s.fillStyle = lc.band; s.fillRect(0, yOf(2.1, H), W, 26); s.fillStyle = lc.stripe; s.fillRect(0, yOf(2.1, H) + 30, W, 8);
    for (const x of [W * 0.05, W * 0.88]) { s.fillStyle = '#1d2633'; s.beginPath(); s.roundRect(x, yOf(3.6, H), W * 0.07, yOf(2.7, H) - yOf(3.6, H), 6); s.fill(); }
    s.fillStyle = shade(lc.body, 0.75); for (let x = W * 0.25; x < W * 0.75; x += 46) s.fillRect(x, yOf(3.4, H), 30, yOf(2.4, H) - yOf(3.4, H)); // louvres
    s.font = 'bold 30px "Segoe UI", sans-serif'; s.fillStyle = lc.band; s.textAlign = 'center'; s.fillText(lc.label, W / 2, yOf(1.55, H));
    s.fillStyle = '#20242b'; s.fillRect(0, H - 12, W, 12);
  };
}
// Front face (cab end) art
function faceTexture(key, base, band, stripe, kind) {
  if (texCache.has('f' + key)) return texCache.get('f' + key);
  const [C, g] = canvas(256, 320), [E, e] = canvas(256, 320);
  g.fillStyle = base; g.fillRect(0, 0, 256, 320); e.fillStyle = '#000'; e.fillRect(0, 0, 256, 320);
  g.fillStyle = band; g.fillRect(0, 205, 256, 30); g.fillStyle = stripe; g.fillRect(0, 240, 256, 8);
  const glass = g.createLinearGradient(0, 60, 0, 150); glass.addColorStop(0, '#2c3a4f'); glass.addColorStop(1, '#0e141d'); g.fillStyle = glass;
  if (kind === 'emu') { g.beginPath(); g.roundRect(28, 60, 200, 92, 10); g.fill(); g.fillStyle = '#e9edf2'; g.fillRect(96, 30, 64, 22); g.fillStyle = '#1c2533'; g.font = 'bold 16px Segoe UI'; g.textAlign = 'center'; g.fillText('LOCAL', 128, 47); }
  else { g.beginPath(); g.roundRect(26, 64, 94, 80, 8); g.roundRect(136, 64, 94, 80, 8); g.fill(); }
  for (const x of [52, 204]) { g.fillStyle = '#fffbe6'; g.beginPath(); g.arc(x, 270, 13, 0, 7); g.fill(); e.fillStyle = '#fff6d0'; e.beginPath(); e.arc(x, 270, 13, 0, 7); e.fill(); }
  g.fillStyle = '#ff3b30'; g.beginPath(); g.arc(128, 292, 7, 0, 7); g.fill(); e.fillStyle = '#ff2a20'; e.beginPath(); e.arc(128, 292, 7, 0, 7); e.fill();
  g.fillStyle = '#fffbe6'; g.beginPath(); g.arc(128, 24, 10, 0, 7); g.fill(); e.fillStyle = '#ffffff'; e.beginPath(); e.arc(128, 24, 10, 0, 7); e.fill();
  const mk = (c, srgb) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  const r = { map: mk(C, true), emissive: mk(E, true) }; texCache.set('f' + key, r); return r;
}

// ---------- geometry ----------
// Body: profile swept along x with nx segments. nose: { front: bool, back: bool, len, kind } shapes the ends.
function bodyGeometry(prof, len, { noseF = 0, noseB = 0, noseKind = 'vb', nx = 24 } = {}) {
  const half = prof, full = [...half.map(([z, y]) => [z, y]), ...half.slice(0, -1).reverse().map(([z, y]) => [-z, y])], m = full.length;
  const vOf = j => { const k = j < half.length ? j : m - 1 - j, y = half[k][1], top = half.at(-1)[1], st = half[2][1], side = k < 3 ? (y - half[0][1]) / (st - half[0][1]) * V_SIDE : V_SIDE + (y - st) / (top - st) * (0.5 - V_SIDE);
    return j < half.length ? Math.min(0.5, side) : 1 - Math.min(0.5, side); };
  const pos = [], uv = [], idx = [], xs = [];
  const segs = noseF || noseB ? nx + 16 : nx;
  for (let i = 0; i <= segs; i++) { // denser near shaped ends
    let f = i / segs; if (noseF || noseB) f = f < 0.5 ? 0.5 * Math.pow(2 * f, 0.7) : 1 - 0.5 * Math.pow(2 * (1 - f), noseF && noseB ? 0.7 : 1); xs.push(-len / 2 + f * len); }
  for (const x of xs) {
    const tf = noseF ? Math.max(0, (x - (len / 2 - noseF)) / noseF) : 0, tb = noseB ? Math.max(0, ((-len / 2 + noseB) - x) / noseB) : 0, t = Math.max(tf, tb);
    for (let j = 0; j < m; j++) { let [z, y] = full[j], xx = x;
      if (t > 0) { if (noseKind === 'vb') { const k = Math.pow(t, 1.7), base = full[0][1];
          y = base + (y - base) * (1 - 0.62 * k) - 0.02 * k; z = z * (1 - 0.32 * Math.pow(t, 2.4)); }
        else { const k = Math.pow(t, 3); y = y - (y > 3.4 ? (y - 3.4) * 0.6 * k : 0); z = z * (1 - 0.05 * k); } }
      pos.push(xx, y, z); uv.push((x + len / 2) / len, vOf(j)); }
    if (xs.indexOf(x) > 0) { const r = (xs.indexOf(x)) * m; for (let j = 0; j < m - 1; j++) { const A = r - m + j, B = A + 1, C = r + j, D = C + 1; idx.push(A, C, B, B, C, D); } }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  // end caps: fan over the last ring at each end
  const cap = (ring, flip) => { const P = [], I = [], U = []; const o = ring * m; let cx = 0, cy = 0, cz = 0; for (let j = 0; j < m; j++) { cx += pos[3 * (o + j)]; cy += pos[3 * (o + j) + 1]; cz += pos[3 * (o + j) + 2]; }
    P.push(cx / m, cy / m, cz / m); U.push(0.5, 0.5); const ys = full.map(p => p[1]), yMin = Math.min(...ys), yMax = Math.max(...ys);
    for (let j = 0; j < m; j++) { P.push(pos[3 * (o + j)], pos[3 * (o + j) + 1], pos[3 * (o + j) + 2]); U.push(0.5 + pos[3 * (o + j) + 2] / 3.4 * (flip ? -1 : 1), (pos[3 * (o + j) + 1] - yMin) / (yMax - yMin)); }
    for (let j = 1; j < m; j++) flip ? I.push(0, j + 1, j) : I.push(0, j, j + 1);
    const c = new THREE.BufferGeometry(); c.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); c.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); c.setIndex(I); c.computeVertexNormals(); return c; };
  return { body: g, capF: cap(xs.length - 1, true), capB: cap(0, false) };
}

let shared = null;
function parts() {
  if (shared) return shared;
  const wheel = new THREE.CylinderGeometry(0.46, 0.46, 0.14, 18); wheel.rotateX(Math.PI / 2);
  const w = []; for (const dx of [-1.28, 1.28]) for (const dz of [-0.81, 0.81]) w.push(wheel.clone().translate(dx, 0.46, dz));
  const frame = new THREE.BoxGeometry(3.6, 0.42, 2.3).translate(0, 0.72, 0), spring = new THREE.CylinderGeometry(0.16, 0.16, 0.4, 8);
  const sp = [-1, 1].flatMap(dx => [-1, 1].map(dz => spring.clone().translate(dx * 0.9, 1.02, dz * 1.0)));
  const loco = []; for (const dx of [-1.9, 0, 1.9]) for (const dz of [-0.81, 0.81]) loco.push(wheel.clone().translate(dx, 0.5, dz));
  shared = {
    bogie: mergeGeometries([...w, frame, ...sp]), bogie3: mergeGeometries([...loco, new THREE.BoxGeometry(5.4, 0.5, 2.4).translate(0, 0.8, 0)]),
    under: new THREE.BoxGeometry(1, 0.55, 2.5).translate(0, 1.0, 0),
    gangway: new THREE.BoxGeometry(1, 2.4, 2.1).translate(0, 2.45, 0),
    ac: new THREE.BoxGeometry(2.4, 0.32, 1.7).translate(0, 4.15, 0),
    pan: panto(),
    dark: new THREE.MeshStandardMaterial({ color: 0x23262b, metalness: 0.5, roughness: 0.6 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x3b4048, metalness: 0.7, roughness: 0.45 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.9 }),
    roofKit: new THREE.MeshStandardMaterial({ color: 0xb5bac2, metalness: 0.6, roughness: 0.35 }),
    lamp: new THREE.MeshBasicMaterial({ color: 0xfff6d8 }),
  };
  return shared;
}
function panto() { const g = [], bar = (x0, y0, x1, y1) => { const L = Math.hypot(x1 - x0, y1 - y0), b = new THREE.BoxGeometry(L, 0.06, 0.06); b.rotateZ(Math.atan2(y1 - y0, x1 - x0)); b.translate((x0 + x1) / 2, (y0 + y1) / 2, 0); return b; };
  for (const z of [-0.5, 0.5]) { g.push(bar(-1.2, 0, 0, 0.9).translate(0, 0, z), bar(0, 0.9, -0.3, 1.55).translate(0, 0, z)); }
  g.push(new THREE.BoxGeometry(0.12, 0.08, 1.9).translate(-0.3, 1.58, 0), new THREE.BoxGeometry(1.4, 0.18, 1.2).translate(-0.6, 0, 0));
  const m = mergeGeometries(g); m.translate(0, 4.15, 0); return m; }

const paint = (tex, kind, glossy) => new THREE.MeshPhysicalMaterial({ map: tex.map, emissiveMap: tex.emissive, emissive: 0xffffff, emissiveIntensity: 0, roughness: glossy ? 0.28 : 0.5, metalness: 0.15, clearcoat: glossy ? 0.8 : 0.25, clearcoatRoughness: 0.15 });

function car({ prof, len, tex, face, glossy, noseF = 0, noseB = 0, noseKind, bogie = 'bogie', roof = [], pan = false, cabF = false, cabB = false }) {
  const p = parts(), grp = new THREE.Group(), g = bodyGeometry(PROFILES[prof], len, { noseF, noseB, noseKind }), mat = paint(tex, prof, glossy);
  const body = new THREE.Mesh(g.body, mat); grp.add(body);
  const capMatF = cabF && face ? paint(face, prof, glossy) : mat, capMatB = cabB && face ? paint(face, prof, glossy) : mat;
  grp.add(new THREE.Mesh(g.capF, capMatF), new THREE.Mesh(g.capB, capMatB));
  const bg = p[bogie], off = len / 2 - (bogie === 'bogie3' ? 4.2 : 3.4);
  for (const dx of [-off, off]) { const b = new THREE.Mesh(bg, p.steel); b.position.x = dx; grp.add(b); }
  const u = new THREE.Mesh(p.under, p.dark); u.scale.x = len * 0.55; grp.add(u);
  for (const x of roof) { const a = new THREE.Mesh(p.ac, p.roofKit); a.position.x = x; grp.add(a); }
  if (pan) { const q = new THREE.Mesh(p.pan, p.roofKit); q.position.x = len * 0.28; grp.add(q); }
  grp.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  grp.userData = { len, mats: [mat, capMatF, capMatB], cab: cabF || cabB };
  return grp;
}

// Build the whole consist for a train type. Returns { cars: [{ obj, len, gap }], length, lights: [Object3D] }
export function buildTrain(clsKey, { focus = false } = {}) {
  const c = cls(clsKey), L = c.livery, out = [];
  const add = (obj, gap = 0.9) => out.push({ obj, len: obj.userData.len, gap });
  if (c.kind === 'vb') {
    const r = c.rake(), tex = l => bodyTexture(`vb-${clsKey}-${l}`, coachArt(c, l, 'vb', 'vb'), L.roof);
    r.forEach((l, i) => { const first = i === 0, last = i === r.length - 1;
      add(car({ prof: 'vb', len: LEN.vb + (first || last ? 1.5 : 0), tex: tex(l), glossy: true, noseF: first ? 7.5 : 0, noseB: last ? 7.5 : 0, noseKind: 'vb', roof: [-6, 6], pan: !first && !last && i % 4 === 2 }), 0.55); });
  } else if (c.kind === 'emu') {
    const r = c.rake(), face = faceTexture(`emu-${clsKey}`, L.base, L.band, L.stripe, 'emu');
    r.forEach((l, i) => { const first = i === 0, last = i === r.length - 1;
      add(car({ prof: 'coach', len: LEN.emu, tex: bodyTexture(`emu-${clsKey}-${l}`, coachArt(c, l, 'emu', 'emu'), L.roof), face, cabF: first, cabB: last, noseF: first ? 1.2 : 0, noseB: last ? 1.2 : 0, noseKind: 'cab', pan: !c.diesel && /M|DM/.test(l) })); });
  } else {
    const lc = LOCOS[c.loco] || LOCOS.wap7, lface = faceTexture(`loco-${c.loco}`, lc.body, lc.band, lc.stripe, 'loco'), toy = c.kind === 'toy';
    const loco = () => car({ prof: toy ? 'toy' : 'loco', len: toy ? 6.5 : lc.len, tex: bodyTexture(`loco-${c.loco}`, locoArt(lc), '#5d636d'), face: lface, cabF: true, cabB: true, noseF: lc.cab === 'aero' ? 3 : 1.4, noseB: 1.4, noseKind: lc.cab === 'aero' ? 'vb' : 'cab', bogie: toy ? 'bogie' : 'bogie3', pan: !toy && lc.label !== 'WDP-4D' });
    add(loco(), 1.1);
    for (const l of c.rake()) add(car({ prof: toy ? 'toy' : c.body === 'dd' ? 'dd' : 'coach', len: toy ? LEN.toy : LEN[c.body] || LEN.icf, tex: bodyTexture(`${clsKey}-${l}`, coachArt(c, l, c.body, 'loco'), L.roof), glossy: c.body === 'lhb', roof: /^(A|B|H|C|E|G|D)\d|EOG/.test(l) && !toy ? [-7, 7] : [] }));
    if (c.push) { const b = loco(); b.userData.flip = true; add(b, 1.1); }
  }
  const length = out.reduce((a, x) => a + x.len + x.gap, 0);
  // headlight for the leading car (the scene decides whether to light it)
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), parts().lamp); lamp.position.set(out[0].len / 2 + 0.05, 1.9, 0); out[0].obj.add(lamp);
  const group = new THREE.Group(); out.forEach(x => group.add(x.obj));
  // gangways between cars
  return { group, cars: out, length, cls: clsKey };
}

// Night factor 0..1 lights the windows and lamps
export function setNight(train, k) { for (const x of train.cars) for (const m of x.obj.userData.mats) m.emissiveIntensity = k * 0.75; }
