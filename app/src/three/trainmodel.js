// Procedural train models: every train type gets its own body shape, livery, nose, bogies and roof equipment.
// Car frame: x along the car (front +x), y up from rail top, z to the right of travel.
//
// Close up, each car shows sculpted running gear (profiled wheels with flanges, axles, brake discs, sprung bogie
// frames, dampers), couplers and buffers, underframe equipment, steps and handrails, roof equipment and gangway
// bellows. Surfaces carry normal and roughness maps made from the same artwork as the livery, so window rubber,
// door seams, panel joints and rivets catch the light and glass is glossy. Beyond ~260 m a light version is shown.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cls, LOCOS } from '../classes.js';
import { skinBody, wheelMaterial, roomOf, ROOM, lettering, decals, spill } from './trainskin.js';

const SIDE_TOP = 3.5, FLOOR = 1.15, V_SIDE = 0.38;
const LEN = { lhb: 23.54, icf: 21.34, dd: 23.54, vb: 23.0, emu: 20.7, toy: 8.2, loco: 20.6 };
export const DETAIL_DIST = 260;
const TOY = 0.66;

// Half cross-section (right side, bottom to roof centre): [z, y]. Mirrored for the left.
const PROFILES = {
  coach: [[1.62, FLOOR], [1.64, 1.6], [1.64, SIDE_TOP], [1.5, 3.82], [1.1, 4.0], [0.5, 4.08], [0, 4.1]],
  vb:    [[1.55, FLOOR + 0.05], [1.62, 1.5], [1.64, SIDE_TOP], [1.55, 3.78], [1.2, 3.98], [0.6, 4.06], [0, 4.08]],
  dd:    [[1.62, FLOOR - 0.25], [1.64, 1.6], [1.64, SIDE_TOP + 0.75], [1.45, 4.55], [0.8, 4.72], [0, 4.75]],
  loco:  [[1.55, FLOOR + 0.05], [1.58, 1.6], [1.58, SIDE_TOP + 0.3], [1.45, 4.0], [1.0, 4.12], [0, 4.15]],
  hood:  [[1.08, FLOOR + 0.45], [1.1, 1.9], [1.1, SIDE_TOP + 0.1], [0.98, 3.85], [0.6, 3.95], [0, 3.97]],
  toy:   [[1.05, 0.75], [1.08, 1.0], [1.08, 2.35], [0.9, 2.62], [0, 2.72]],
};

// ---------- textures ----------
const texCache = new Map();
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: true })]; }
const shade = (hex, f) => { const c = new THREE.Color(hex); c.multiplyScalar(f); return '#' + c.getHexString(); };
const grey = v => `rgb(${v},${v},${v})`;

// Tangent-space normal map from a height canvas (white = raised)
function normalFrom(cv, strength = 2.5) {
  const w = cv.width, h = cv.height, src = cv.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data, [N, n] = canvas(w, h), out = n.createImageData(w, h), d = out.data;
  const H = (x, y) => src[4 * (Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x)))] / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const nx = -(H(x + 1, y) - H(x - 1, y)) * strength, ny = (H(x, y + 1) - H(x, y - 1)) * strength, l = Math.hypot(nx, ny, 1), q = 4 * (y * w + x);
    d[q] = (nx / l * 0.5 + 0.5) * 255; d[q + 1] = (ny / l * 0.5 + 0.5) * 255; d[q + 2] = (1 / l * 0.5 + 0.5) * 255; d[q + 3] = 255; }
  n.putImageData(out, 0, 0); return N;
}
const mkTex = (c, srgb, aniso = 8) => { const t = new THREE.CanvasTexture(c); t.anisotropy = aniso; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };

// Side art for one car, wrapped around the body: right side normal, left side rotated 180°, roof band in between.
// draw(c, W, H) paints four layers at once: c.s colour, c.e lit windows, c.h height (relief), c.r roughness.
function bodyTexture(key, draw, roof, { lenPx = 1024, roofRibs = 0, rough = 140, post = null } = {}) {
  if (texCache.has(key)) return texCache.get(key);
  const H = 256, sideH = Math.round(H * V_SIDE), D = 195;
  const Q = 2, L = { s: canvas(lenPx * Q, D * Q), e: canvas(lenPx * Q, D * Q),   // colour and window mask at twice the size of the relief
    h: canvas(lenPx, D), r: canvas(lenPx, D) };
  L.h[1].fillStyle = grey(128); L.h[1].fillRect(0, 0, lenPx, D); L.r[1].fillStyle = grey(rough); L.r[1].fillRect(0, 0, lenPx, D);
  L.s[1].scale(Q, Q); L.e[1].scale(Q, Q);
  draw({ s: L.s[1], e: L.e[1], h: L.h[1], r: L.r[1] }, lenPx, D);
  const out = {};
  for (const [k, fill] of [['s', roof], ['e', '#000'], ['h', grey(128)], ['r', grey(150)]]) {
    const q = k === 's' || k === 'e' ? Q : 1, [C, g] = canvas(lenPx * q, H * q); g.scale(q, q); g.fillStyle = fill; g.fillRect(0, 0, lenPx, H);
    if (k === 'h' && roofRibs) { g.fillStyle = grey(150); for (let x = 0; x < lenPx; x += roofRibs) g.fillRect(x, sideH, 3, H - 2 * sideH); }
    if (k === 's') { g.fillStyle = 'rgba(0,0,0,.08)'; for (let x = 0; x < lenPx; x += roofRibs || 64) g.fillRect(x, sideH, 2, H - 2 * sideH); }
    const src = L[k][0];
    g.drawImage(src, 0, H - sideH, lenPx, sideH);
    g.save(); g.translate(lenPx, sideH); g.rotate(Math.PI); g.drawImage(src, 0, 0, lenPx, sideH); g.restore(); post?.(g, k, lenPx, H);
    out[k] = C;
  }
  const r = { map: mkTex(out.s, true), emissive: mkTex(out.e, true, 2), normal: mkTex(normalFrom(out.h, 3), false), rough: mkTex(out.r, false, 2) };
  texCache.set(key, r); return r;
}

function windows(c, x0, x1, y0, y1, w, gap, lit = '#ffd89a', rad = 4) {
  const glass = c.s.createLinearGradient(0, y0, 0, y1); glass.addColorStop(0, '#1b2433'); glass.addColorStop(0.45, '#46566e'); glass.addColorStop(1, '#0f151f');
  for (let x = x0; x + w <= x1; x += w + gap) {
    c.s.fillStyle = glass; c.s.beginPath(); c.s.roundRect(x, y0, w, y1 - y0, rad); c.s.fill();
    c.s.strokeStyle = 'rgba(10,10,12,.7)'; c.s.lineWidth = 3; c.s.stroke();
    c.s.fillStyle = 'rgba(255,255,255,.10)'; c.s.fillRect(x + 4, y0 + 3, w * 0.35, (y1 - y0) * 0.28);          // sky reflection
    c.e.fillStyle = lit; c.e.fillRect(x + 2, y0 + 2, w - 4, y1 - y0 - 4);
    c.h.fillStyle = grey(175); c.h.beginPath(); c.h.roundRect(x - 3, y0 - 3, w + 6, y1 - y0 + 6, rad + 2); c.h.fill();  // rubber gasket stands proud
    c.h.fillStyle = grey(70); c.h.beginPath(); c.h.roundRect(x + 2, y0 + 2, w - 4, y1 - y0 - 4, rad); c.h.fill();       // glass sits back
    c.r.fillStyle = grey(225); c.r.beginPath(); c.r.roundRect(x - 3, y0 - 3, w + 6, y1 - y0 + 6, rad + 2); c.r.fill();
    c.r.fillStyle = grey(14); c.r.beginPath(); c.r.roundRect(x + 2, y0 + 2, w - 4, y1 - y0 - 4, rad); c.r.fill();
  }
}
function door(c, x, w, top, bottom, color) {
  c.s.fillStyle = shade(color, 0.86); c.s.fillRect(x, top, w, bottom - top); c.s.strokeStyle = 'rgba(0,0,0,.5)'; c.s.lineWidth = 2; c.s.strokeRect(x, top, w, bottom - top);
  c.s.fillStyle = '#26303d'; c.s.fillRect(x + w * 0.22, top + 10, w * 0.56, (bottom - top) * 0.32);
  c.s.fillStyle = '#c9ccd2'; c.s.fillRect(x + w * 0.78, top + (bottom - top) * 0.5, 4, 16);                       // handle
  c.h.strokeStyle = grey(40); c.h.lineWidth = 3; c.h.strokeRect(x, top, w, bottom - top);                           // door gap
  c.h.fillStyle = grey(90); c.h.fillRect(x + w * 0.22, top + 10, w * 0.56, (bottom - top) * 0.32);
  c.r.fillStyle = grey(20); c.r.fillRect(x + w * 0.22, top + 10, w * 0.56, (bottom - top) * 0.32);
}
const yOf = (m, H) => H * (1 - (m - FLOOR) / (SIDE_TOP - FLOOR)); // metres above rail -> canvas row on the side art
// Panel joints every `every` px and, on older steel coaches, rows of rivets
function panels(c, W, H, every, rivets) {
  c.h.fillStyle = grey(95); for (let x = every; x < W; x += every) c.h.fillRect(x, 0, 2, H);
  c.s.fillStyle = 'rgba(0,0,0,.07)'; for (let x = every; x < W; x += every) c.s.fillRect(x, 0, 1, H);
  if (rivets) { c.h.fillStyle = grey(190); for (const y of [yOf(1.45, H), yOf(3.38, H)]) for (let x = 6; x < W; x += 11) { c.h.beginPath(); c.h.arc(x, y, 1.6, 0, 7); c.h.fill(); } }
}

// nose: +1 / -1 when the car's front / back third is the streamlined nose, so windows and doors stay clear of it
function coachArt(cl, label, body, kind, nose = 0) {
  const L = cl.livery, ac = /^(A|B|H|E|C|M|G|D)\d|EOG|^DTC|^E1/.test(label);
  return (c, W, H) => {
    const s = c.s; s.fillStyle = L.base; s.fillRect(0, 0, W, H);
    const wy0 = yOf(2.95, H), wy1 = yOf(2.05, H), sleeper = /^(S|GS|G)\d?/.test(label) && !ac;
    panels(c, W, H, body === 'icf' ? 46 : body === 'vb' ? 128 : 88, body === 'icf');
    s.fillStyle = L.band; s.fillRect(0, wy0 - 10, W, wy1 - wy0 + 20);                  // window band
    s.fillStyle = L.stripe; s.fillRect(0, yOf(1.6, H), W, 8); s.fillRect(0, wy0 - 18, W, 5);
    c.h.fillStyle = grey(150); c.h.fillRect(0, yOf(1.6, H), W, 3);                      // waist moulding
    s.fillStyle = L.skirt; s.fillRect(0, H - 14, W, 14);
    if (/EOG|SLR|PC|VP/.test(label)) { windows(c, W * 0.12, W * 0.42, wy0, wy1, 34, 60, '#ffe9b8'); door(c, W * 0.5, 70, yOf(3.1, H), H - 16, L.base); door(c, W * 0.66, 70, yOf(3.1, H), H - 16, L.base);
      if (/EOG/.test(label)) { c.s.fillStyle = shade(L.base, 0.7); for (let x = W * 0.8; x < W * 0.9; x += 10) { c.s.fillRect(x, yOf(3.2, H), 5, yOf(2.2, H) - yOf(3.2, H)); c.h.fillStyle = grey(70); c.h.fillRect(x, yOf(3.2, H), 5, yOf(2.2, H) - yOf(3.2, H)); } } }
    else { if (body === 'vb') { const a = nose < 0 ? 0.36 : 0.085, b = nose > 0 ? 0.64 : 0.915; s.fillStyle = '#10141b'; s.fillRect(W * a, wy0 - 6, W * (b - a), wy1 - wy0 + 12); c.r.fillStyle = grey(30); c.r.fillRect(W * a, wy0 - 6, W * (b - a), wy1 - wy0 + 12); }   // one dark ribbon of glass
      windows(c, W * (nose < 0 ? 0.37 : 0.1), W * (nose > 0 ? 0.63 : 0.9), wy0, wy1, sleeper ? 44 : body === 'dd' ? 46 : 52, sleeper ? 22 : 12, ac ? '#ffe2b0' : '#fff1c9', body === 'icf' ? 3 : 6); }
    if (/^(GS|S\d)/.test(label)) { s.strokeStyle = 'rgba(30,30,30,.55)'; s.lineWidth = 2; for (let x = W * 0.1; x < W * 0.9; x += 66) for (let k = 1; k < 4; k++) { s.beginPath(); s.moveTo(x, wy0 + k * (wy1 - wy0) / 4); s.lineTo(x + 44, wy0 + k * (wy1 - wy0) / 4); s.stroke(); c.e.fillStyle = '#000'; c.e.fillRect(x, wy0 + k * (wy1 - wy0) / 4 - 1, 44, 2); } } // window bars
    if (body === 'dd') windows(c, W * 0.1, W * 0.9, yOf(1.95, H) + 8, yOf(1.35, H), 46, 12, '#ffe2b0');
    const dl = nose < 0 ? W * 0.345 - 56 : 8, dr = nose > 0 ? W * 0.655 : W - 64;
    door(c, dl, 56, yOf(3.15, H), H - 16, L.base); door(c, dr, 56, yOf(3.15, H), H - 16, L.base);
    // general and sleeper coaches run with their doors open: a dark doorway you can see into
    if (/^(GS|S\d?$)/.test(label) || kind === 'emu') for (const x of [dl, dr]) { s.fillStyle = '#0c0d0f'; s.fillRect(x + 4, yOf(3.12, H), 48, H - 16 - yOf(3.12, H)); c.e.fillStyle = '#fff1c9'; c.e.fillRect(x + 6, yOf(3.1, H), 44, H - 18 - yOf(3.1, H)); }
    if (kind === 'vb' || kind === 'emu') { s.fillStyle = 'rgba(255,255,255,.08)'; for (let x = 0; x < W; x += 2) s.fillRect(x, 0, 1, H); }
    // weathering: a little grime low down and streaks below the windows
    const gr = s.createLinearGradient(0, H * 0.7, 0, H); gr.addColorStop(0, 'rgba(40,30,20,0)'); gr.addColorStop(1, 'rgba(40,30,20,.22)'); s.fillStyle = gr; s.fillRect(0, H * 0.7, W, H * 0.3);
  };
}
const locoNo = lc => String(30000 + (lc.label.charCodeAt(2) * 7919 + lc.len * 370 | 0) % 9999);
function locoArt(lc) {
  const num = locoNo(lc);
  return (c, W, H) => {
    const s = c.s; s.fillStyle = lc.body; s.fillRect(0, 0, W, H); panels(c, W, H, 120, false);
    s.fillStyle = lc.band; s.fillRect(0, yOf(2.1, H), W, 26); s.fillStyle = lc.stripe; s.fillRect(0, yOf(2.1, H) + 30, W, 8);
    for (const x of [W * 0.05, W * 0.88]) { windows(c, x, x + W * 0.07, yOf(3.6, H), yOf(2.7, H), W * 0.07, 0, '#2a3340', 6); door(c, x + W * (x < W / 2 ? 0.085 : -0.06), 40, yOf(3.5, H), H - 16, lc.body); }
    // louvres: dark slots that sit back, with a raised frame
    for (let x = W * 0.25; x < W * 0.75; x += 46) { s.fillStyle = shade(lc.body, 0.62); s.fillRect(x, yOf(3.4, H), 30, yOf(2.4, H) - yOf(3.4, H));
      c.h.fillStyle = grey(170); c.h.fillRect(x - 3, yOf(3.4, H) - 3, 36, yOf(2.4, H) - yOf(3.4, H) + 6); for (let y = yOf(3.4, H); y < yOf(2.4, H); y += 6) { c.h.fillStyle = grey(60); c.h.fillRect(x, y, 30, 3); c.h.fillStyle = grey(140); c.h.fillRect(x, y + 3, 30, 3); } }
    s.font = 'bold 25px "Segoe UI", sans-serif'; s.fillStyle = lc.band; s.textAlign = 'center'; s.fillText(lc.label, W / 2, yOf(1.42, H));
    s.font = '700 17px "Nirmala UI", "Segoe UI", sans-serif'; for (const x of [W * 0.2, W * 0.8]) s.fillText(`${num}  भा.रे. IR`, x, yOf(1.42, H)); s.font = '600 13px "Nirmala UI", "Segoe UI", sans-serif'; s.fillText('गाज़ियाबाद · GZB', W * 0.62, yOf(1.42, H));
    s.fillStyle = '#20242b'; s.fillRect(0, H - 12, W, 12);
  };
}
// Front face (cab end) art
function faceTexture(key, base, band, stripe, kind, num) {
  if (texCache.has('f' + key)) return texCache.get('f' + key);
  const [C, g] = canvas(256, 320), [E, e] = canvas(256, 320), [Hc, h] = canvas(256, 320), [R, r] = canvas(256, 320);
  g.fillStyle = base; g.fillRect(0, 0, 256, 320); e.fillStyle = '#000'; e.fillRect(0, 0, 256, 320); h.fillStyle = grey(128); h.fillRect(0, 0, 256, 320); r.fillStyle = grey(130); r.fillRect(0, 0, 256, 320);
  g.fillStyle = band; g.fillRect(0, 205, 256, 30); g.fillStyle = stripe; g.fillRect(0, 240, 256, 8);
  // safety chevrons on the lower front
  g.save(); g.beginPath(); g.rect(0, 250, 256, 40); g.clip(); for (let x = -40; x < 300; x += 28) { g.fillStyle = '#f2c230'; g.beginPath(); g.moveTo(x, 290); g.lineTo(x + 14, 290); g.lineTo(x + 54, 250); g.lineTo(x + 40, 250); g.fill(); } g.restore();
  const glass = g.createLinearGradient(0, 60, 0, 150); glass.addColorStop(0, '#3a4a62'); glass.addColorStop(0.5, '#1a2433'); glass.addColorStop(1, '#0e141d');
  const pane = (x, y, w, hh, rr) => { g.fillStyle = glass; g.beginPath(); g.roundRect(x, y, w, hh, rr); g.fill(); 
    g.save(); g.beginPath(); g.roundRect(x, y, w, hh, rr); g.clip();                                                   // the desk, a seat back and the crew, dim behind the glass
    g.fillStyle = 'rgba(8,10,13,.75)'; g.fillRect(x, y + hh * 0.82, w, hh); const cx = x + w * (kind === 'emu' ? 0.28 : 0.5); g.fillStyle = 'rgba(96,66,48,.55)'; g.beginPath(); g.ellipse(cx, y + hh * 0.42, 9, 11, 0, 0, 7); g.fill();
    g.fillStyle = 'rgba(150,170,195,.4)'; g.beginPath(); g.roundRect(cx - 19, y + hh * 0.56, 38, hh, 9); g.fill(); g.restore();
    g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(x + 6, y + 5, w * 0.4, hh * 0.25);
    h.fillStyle = grey(180); h.beginPath(); h.roundRect(x - 4, y - 4, w + 8, hh + 8, rr + 3); h.fill(); h.fillStyle = grey(60); h.beginPath(); h.roundRect(x, y, w, hh, rr); h.fill();
    r.fillStyle = grey(10); r.beginPath(); r.roundRect(x, y, w, hh, rr); r.fill(); };
  if (kind === 'emu') { pane(28, 60, 200, 92, 10); g.fillStyle = '#10161f'; g.fillRect(96, 26, 64, 26); e.fillStyle = '#ff9a2a'; e.font = 'bold 15px Segoe UI'; e.textAlign = 'center'; e.fillText('LOCAL', 128, 45); }
  else { pane(26, 64, 94, 80, 8); pane(136, 64, 94, 80, 8); }
  const lamp = (x, y, rr, col, ecol) => { h.fillStyle = grey(200); h.beginPath(); h.arc(x, y, rr + 4, 0, 7); h.fill(); h.fillStyle = grey(90); h.beginPath(); h.arc(x, y, rr, 0, 7); h.fill();
    g.fillStyle = '#2a2d33'; g.beginPath(); g.arc(x, y, rr + 4, 0, 7); g.fill(); g.fillStyle = col; g.beginPath(); g.arc(x, y, rr, 0, 7); g.fill(); e.fillStyle = ecol; e.beginPath(); e.arc(x, y, rr, 0, 7); e.fill(); r.fillStyle = grey(15); r.beginPath(); r.arc(x, y, rr, 0, 7); r.fill(); };
  lamp(52, 272, 13, '#fffbe6', '#fff6d0'); lamp(204, 272, 13, '#fffbe6', '#fff6d0'); lamp(128, 296, 7, '#ff3b30', '#ff2a20'); lamp(110, 24, 9, '#fffbe6', '#ffffff'); lamp(146, 24, 9, '#fffbe6', '#ffffff');
  // number plate
  g.fillStyle = '#f4f4f0'; g.fillRect(98, 168, 60, 22); g.fillStyle = '#111'; g.font = 'bold 15px Segoe UI'; g.textAlign = 'center'; g.fillText(num || String(10000 + (key.length * 7919) % 9999), 128, 185);
  const out = { map: mkTex(C, true), emissive: mkTex(E, true, 2), normal: mkTex(normalFrom(Hc, 3), false), rough: mkTex(R, false, 2) }; texCache.set('f' + key, out); return out;
}
// The blunt tip of a streamlined nose: body colour, a dark lamp band wrapping across, LED strips and the coupler hatch
function noseTexture(key, base, band) {
  if (texCache.has('n' + key)) return texCache.get('n' + key);
  const [C, g] = canvas(256, 320), [E, e] = canvas(256, 320), [Hc, h] = canvas(256, 320), [R, r] = canvas(256, 320);
  g.fillStyle = base; g.fillRect(0, 0, 256, 320); e.fillStyle = '#000'; e.fillRect(0, 0, 256, 320); h.fillStyle = grey(128); h.fillRect(0, 0, 256, 320); r.fillStyle = grey(110); r.fillRect(0, 0, 256, 320);
  g.fillStyle = '#0b0e13'; g.fillRect(0, 208, 256, 42); r.fillStyle = grey(15); r.fillRect(0, 208, 256, 42); g.fillStyle = band; g.fillRect(0, 252, 256, 6);
  for (const x of [48, 208]) { g.fillStyle = '#e8eef6'; g.fillRect(x - 14, 242, 28, 4); e.fillStyle = '#ffffff'; e.fillRect(x - 14, 242, 28, 4); }
  g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 3; g.strokeRect(92, 264, 72, 48); h.strokeStyle = grey(50); h.lineWidth = 3; h.strokeRect(92, 264, 72, 48);
  const out = { map: mkTex(C, true), emissive: mkTex(E, true, 2), normal: mkTex(normalFrom(Hc, 3), false), rough: mkTex(R, false, 2) }; texCache.set('n' + key, out); return out;
}
// Coach end wall (where the gangway joins): a doorway with a glass panel, handrails and a step
function endTexture(base) {
  const key = 'end' + base; if (texCache.has(key)) return texCache.get(key);
  const [C, g] = canvas(256, 320), [Hc, h] = canvas(256, 320), [R, r] = canvas(256, 320), [E, e] = canvas(64, 64);
  g.fillStyle = shade(base, 0.8); g.fillRect(0, 0, 256, 320); h.fillStyle = grey(128); h.fillRect(0, 0, 256, 320); r.fillStyle = grey(150); r.fillRect(0, 0, 256, 320); e.fillStyle = '#000'; e.fillRect(0, 0, 64, 64);
  g.fillStyle = '#3a3f47'; g.fillRect(82, 40, 92, 240); h.fillStyle = grey(55); h.fillRect(82, 40, 92, 240);
  g.fillStyle = '#1b2230'; g.fillRect(96, 60, 64, 70); r.fillStyle = grey(15); r.fillRect(96, 60, 64, 70);
  for (const x of [66, 186]) { g.fillStyle = '#c9ccd2'; g.fillRect(x, 70, 5, 180); h.fillStyle = grey(220); h.fillRect(x, 70, 5, 180); }
  const out = { map: mkTex(C, true), emissive: mkTex(E, true, 1), normal: mkTex(normalFrom(Hc, 3), false), rough: mkTex(R, false, 1) }; texCache.set(key, out); return out;
}

// ---------- geometry helpers ----------
const ni = g => { if (g.index) g = g.toNonIndexed(); for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); return g; };
const merge = list => { const m = mergeGeometries(list.map(ni)); list.forEach(g => g.dispose()); return m; };
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const cylX = (r, len, x, y, z, seg = 12) => new THREE.CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2).translate(x, y, z);
const cylY = (r, h, x, y, z, seg = 10, r2 = r) => new THREE.CylinderGeometry(r, r2, h, seg).translate(x, y + h / 2, z);
const cylZ = (r, len, x, y, z, seg = 12) => new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2).translate(x, y, z);
function rod(a, b, r, seg = 6) { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), g = new THREE.CylinderGeometry(r, r, d.length(), seg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize())); return g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2); }
function helix(r, wire, turns, h, x, y, z) { const pts = [], n = Math.round(turns * 10); for (let i = 0; i <= n; i++) { const a = i / 10 * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * r, i / n * h, Math.sin(a) * r)); }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n * 2, wire, 5, false).translate(x, y, z); }

// A railway wheel: tread with a coning flange on the inside, thin web and a hub (axis along z, flange toward -z)
function wheelGeo(r = 0.46, seg = 24) {
  const k = r / 0.46, P = [[0.12, -0.075], [0.2, -0.075], [0.23, -0.025], [0.41, -0.025], [0.5, -0.07], [0.508, -0.05], [0.47, -0.035], [0.462, 0.0], [0.455, 0.065], [0.425, 0.07], [0.24, 0.03], [0.2, 0.085], [0.12, 0.085]].map(([a, b]) => new THREE.Vector2(a * k, b));
  return new THREE.LatheGeometry(P, seg).rotateX(Math.PI / 2);
}
// Shared running gear, built once. Each entry is { matName: geometry } in the bogie's own frame (centre at rail level)
let SH = null;
function shared() {
  if (SH) return SH;
  const M = (o) => new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.4, ...o });
  const mats = {
    frame: M({ color: 0x2b2e33, metalness: 0.35, roughness: 0.62 }), wheel: M({ color: 0x8d9198, metalness: 0.9, roughness: 0.32 }), spring: M({ color: 0x4a2f22, metalness: 0.5, roughness: 0.5 }),
    under: M({ color: 0x26282c, metalness: 0.3, roughness: 0.7 }), chrome: M({ color: 0xd4d7dc, metalness: 1, roughness: 0.18 }), roofKit: M({ color: 0xb5bac2, metalness: 0.6, roughness: 0.35 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.95, side: THREE.DoubleSide }), insul: M({ color: 0x7d4b3a, metalness: 0.1, roughness: 0.35 }), yellow: M({ color: 0xf2c230, metalness: 0.1, roughness: 0.5 }), red: M({ color: 0xb3261c, metalness: 0.1, roughness: 0.5 }), folk: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }),
    lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.8, 3.4) }), tail: new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.1, 0.05) }),
  };
  const wl = wheelGeo(0.46), wlLoco = wheelGeo(0.54);
  // bogie: axles at ±wb/2. kind 'lhb' (FIAT: brake discs, gooseneck frame), 'icf' (dashpots, straight frame), 'loco' (3 axles, traction motors)
  const bogie = (kind) => {
    const g = { frame: [], wheel: [], spring: [] }, axOf = [], three = kind === 'loco', wb = three ? 2.0 : kind === 'icf' ? 1.448 : 1.28, axles = three ? [-wb, 0, wb] : [-wb, wb], R = three ? 0.54 : 0.46, W = three ? wlLoco : wl;
    for (const x of axles) { for (const s of [1, -1]) { const w = W.clone(); if (s < 0) w.rotateY(Math.PI); g.wheel.push(w.translate(x, R, s * 0.81)); }
      g.wheel.push(cylZ(0.085, 2.0, x, R, 0, 10));
      if (kind === 'lhb') for (const z of [-0.36, 0.36]) { g.wheel.push(cylZ(0.31, 0.09, x, R, z, 22)); g.frame.push(box(0.16, 0.22, 0.12, x + 0.3, R + 0.12, z)); }   // brake discs and calipers
      for (const z of [-1.04, 1.04]) { g.frame.push(box(0.36, 0.3, 0.26, x, R, z)); g.spring.push(helix(0.1, 0.022, 4, 0.3, x + (three ? 0 : 0.27 * Math.sign(x)), R + 0.15, z)); } }
    const len = (three ? 2 * wb : 2 * wb) + 0.9;
    for (const z of [-1.04, 1.04]) {
      const sh = new THREE.Shape(), a = len / 2;
      if (kind === 'lhb') { sh.moveTo(-a, 0.74); sh.lineTo(-a + 0.35, 0.98); sh.lineTo(a - 0.35, 0.98); sh.lineTo(a, 0.74); sh.lineTo(a, 0.64); sh.lineTo(wb + 0.2, 0.64); sh.lineTo(wb - 0.25, 0.52); sh.lineTo(-wb + 0.25, 0.52); sh.lineTo(-wb - 0.2, 0.64); sh.lineTo(-a, 0.64); }
      else { sh.moveTo(-a, 0.78); sh.lineTo(a, 0.78); sh.lineTo(a, 0.6); sh.lineTo(-a, 0.6); }
      g.frame.push(new THREE.ExtrudeGeometry(sh, { depth: 0.16, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 1 }).translate(0, three ? 0.12 : 0, z - 0.08));
    }
    for (const x of three ? [-1, 1] : [-0.5, 0.5]) g.frame.push(box(0.26, 0.24, 2.1, x, 0.66, 0));                                  // transoms
    if (!three) { for (const z of [-1.04, 1.04]) g.spring.push(helix(0.17, 0.034, 3.5, 0.32, 0, 0.84, z));                                 // secondary (flexicoil) springs
      g.frame.push(box(0.5, 0.18, 2.5, 0, 1.02, 0)); for (const s of [-1, 1]) g.frame.push(rod([0.15, 0.95, 1.2 * s], [1.5, 0.82, 1.2 * s], 0.05, 8), rod([-0.35, 0.95, 1.12 * s], [-0.6, 0.5, 1.12 * s], 0.045, 8)); } // yaw and vertical dampers
    if (kind === 'icf') for (const x of axles) for (const z of [-1.04, 1.04]) g.frame.push(cylY(0.11, 0.36, x + 0.42 * Math.sign(x), 0.56, z, 10));      // dashpots
    if (three) for (const x of axles) g.frame.push(cylZ(0.38, 1.1, x + 0.55, R + 0.05, 0, 14));                                        // traction motors
    if (three) for (const x of [-wb - 0.6, wb + 0.6]) for (const z of [-1.0, 1.0]) g.frame.push(box(0.3, 0.45, 0.3, x, 1.0, z));          // sand boxes
    for (const w of g.wheel) axOf.push([axles.reduce((a, x) => { w.computeBoundingSphere(); const c = w.boundingSphere.center.x; return Math.abs(x - c) < Math.abs(a - c) ? x : a; }), R, (w.index || w.attributes.position).count]);
    const out = Object.fromEntries(Object.entries(g).map(([k, v]) => [k, merge(v)])), ax = new Float32Array(out.wheel.attributes.position.count * 2); let p = 0;
    for (const [x, y, n] of axOf) for (let i = 0; i < n; i++) { ax[p++] = x; ax[p++] = y; }
    out.wheel.setAttribute('axle', new THREE.BufferAttribute(ax, 2)); return out;
  };
  const lowBogie = (three) => { const R = three ? 0.54 : 0.46, wb = three ? 2.0 : 1.3, list = [box(2 * wb + 0.9, 0.36, 2.25, 0, 0.72, 0)];
    for (const x of three ? [-wb, 0, wb] : [-wb, wb]) for (const z of [-0.81, 0.81]) list.push(cylZ(R, 0.14, x, R, z, 10)); return merge(list); };
  // gangway bellows, 1 m long (scaled to the gap), open both ends
  const bellows = (() => { const P = [], I = [], hw = 0.66, hh = 1.18, ring = [], n = 9; for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), k = 1 / Math.max(Math.abs(c) / hw, Math.abs(s) / hh); ring.push([c * k * 0.97, s * k]); }
    for (let k = 0; k <= n; k++) { const sc = k % 2 ? 1.06 : 0.98; for (const [z, y] of ring) P.push(-k / n, 2.45 + y * sc, z * sc); }
    for (let k = 0; k < n; k++) for (let i = 0; i < 24; i++) { const a = k * 24 + i, b = k * 24 + (i + 1) % 24, c = a + 24, d = b + 24; I.push(a, b, c, b, d, c); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); return g; })();
  // pantograph: base frame on insulators, lower and upper arms, collector head with horns. raised: arms up to the wire
  const panto = (raised) => { const g = [], ins = [], up = raised ? 0.9 : 0.32, knee = raised ? 0.62 : 0.2; // raised head meets the contact wire 5.5 m above rail
    g.push(box(1.6, 0.12, 1.3, 0, 0.42, 0)); for (const x of [-0.65, 0.65]) for (const z of [-0.55, 0.55]) { for (let k = 0; k < 4; k++) ins.push(cylY(0.09, 0.05, x, 0.08 + k * 0.08, z, 10)); ins.push(cylY(0.04, 0.34, x, 0.06, z, 6)); }
    for (const z of [-0.42, 0.42]) { g.push(rod([-0.55, 0.5, z], [0.35, 0.5 + knee, z * 0.6], 0.045), rod([0.35, 0.5 + knee, z * 0.6], [-0.15, 0.5 + up, 0], 0.035)); }
    g.push(rod([-0.55, 0.5, 0], [0.35, 0.5 + knee, 0], 0.03)); const hy = 0.5 + up;
    g.push(box(0.12, 0.06, 1.5, -0.15, hy, 0), box(0.12, 0.06, 1.5, 0.05, hy, 0)); for (const s of [-1, 1]) g.push(rod([-0.05, hy, 0.75 * s], [-0.05, hy - 0.22, 1.0 * s], 0.03));
    return { roofKit: merge(g), insul: merge(ins) }; };
  SH = { mats, bogie: { lhb: bogie('lhb'), icf: bogie('icf'), loco: bogie('loco') }, low: { two: lowBogie(false), three: lowBogie(true) }, bellows, panUp: panto(true), panDown: panto(false), cache: new Map() };
  return SH;
}

// Per-car detail (underframe, couplers, buffers, steps, handrails, gutters, roof gear), merged by material and cached by kind
function carDetail(key, o) {
  const S = shared(); if (S.cache.has(key)) return S.cache.get(key);
  const g = { under: [], frame: [], chrome: [], roofKit: [], rubber: [], insul: [], yellow: [], red: [] }, L = o.len, half = L / 2, top = PROFILES[o.prof].at(-1)[1], sw = PROFILES[o.prof][2][0];
  let seed = 0; for (const ch of key) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const nose = o.nose || 0;                                   // +1 / -1: that end is a streamlined nose
  // underframe: sole bars, brake pipes, equipment boxes and tanks between the bogies
  g.under.push(box(L * 0.96, 0.22, 0.12, 0, FLOOR - 0.05, 1.42), box(L * 0.96, 0.22, 0.12, 0, FLOOR - 0.05, -1.42));
  for (const z of [-0.95, 0.95]) g.under.push(cylX(0.03, L * 0.92, 0, 1.0, z, 6));
  const span = Math.max(o.loco ? 0.7 : -9, half - (o.loco ? 4.6 : 3.9) - 1.4);
  if (o.loco === 'electric') { g.under.push(box(span * 1.4, 0.85, 2.3, 0, FLOOR - 0.45, 0)); for (const x of [-span * 0.85, span * 0.85]) g.under.push(cylX(0.32, 1.6, x, 0.9, 0.8, 14), cylX(0.32, 1.6, x, 0.9, -0.8, 14)); }
  else if (o.loco === 'diesel') { g.under.push(box(span * 1.6, 1.0, 2.6, 0, FLOOR - 0.15, 0)); g.yellow.push(box(0.3, 0.3, 0.05, span * 0.5, 1.0, 1.32)); }
  else if (o.prof !== 'toy') for (let x = -span; x < span - 0.6;) { const w = 0.8 + rnd() * 1.8, kind = rnd();
    if (kind < 0.22) g.under.push(cylX(0.42, w + 0.8, x + (w + 0.8) / 2, 0.68, (rnd() - 0.5) * 0.8, 16));
    else g.under.push(box(w, 0.35 + rnd() * 0.25, 0.7 + rnd() * 1.1, x + w / 2, FLOOR - 0.28, (rnd() - 0.5) * 0.9));
    x += w + 0.3 + rnd() * 0.9; }
  // couplers (centre buffer coupler) and, on loco-hauled ICF stock and locos, side buffers
  for (const s of [1, -1]) { const x = s * half; if (s === nose) continue; g.frame.push(box(0.5, 0.18, 0.2, x + s * 0.2, 1.05, 0), box(0.22, 0.32, 0.36, x + s * 0.48, 1.05, 0));
    if (o.buffers) for (const z of [-0.86, 0.86]) { g.frame.push(cylX(0.16, 0.38, x + s * 0.19, 1.05, z, 12)); g.chrome.push(cylX(0.3, 0.05, x + s * 0.4, 1.05, z, 18)); }
    g.frame.push(box(0.12, 0.42, 2.7, x + s * 0.04, 1.02, 0)); }                                                                       // headstock
  if (o.prof !== 'toy' && !o.loco) {
    // door steps and grab handles at each end, both sides
    for (const sx of [1, -1]) for (const sz of [1, -1]) { const xd = sx === nose ? sx * (L * 0.155 + 0.63) : sx * (half - 0.82), z = sz * (sw + 0.04);
      for (const y of [0.98, 0.66]) g.frame.push(box(0.72, 0.05, 0.3, xd, y, sz * (sw - 0.06)));
      g.frame.push(box(0.05, 0.36, 0.05, xd - 0.36, 0.82, sz * (sw - 0.02)), box(0.05, 0.36, 0.05, xd + 0.36, 0.82, sz * (sw - 0.02)));
      for (const dx of [-0.42, 0.42]) g.chrome.push(cylY(0.018, 1.45, xd + dx, 1.35, z + sz * 0.03, 6)); }
    // rain gutters
    for (const s of [1, -1]) g.under.push(box(L * (nose ? 0.66 : 0.97), 0.05, 0.07, -nose * L * 0.155, SIDE_TOP + (o.prof === 'dd' ? 1.0 : 0.33), s * (sw - 0.12)));
  }
  // roof equipment
  if (o.roof === 'ac') for (const x of [-half * 0.55, half * 0.55]) { g.roofKit.push(box(2.6, 0.34, 1.75, x, top - 0.02, 0)); for (const dx of [-0.6, 0.6]) { g.under.push(cylY(0.34, 0.05, x + dx, top + 0.15, 0, 18)); g.roofKit.push(cylY(0.36, 0.03, x + dx, top + 0.2, 0, 18, 0.36)); } }
  if (o.roof === 'vent') for (let x = -half + 1.6; x < half - 1.4; x += 1.75) for (const z of [-0.55, 0.55]) { g.roofKit.push(cylY(0.12, 0.13, x, top - 0.08, z, 8), cylY(0.2, 0.06, x, top + 0.05, z, 10, 0.16)); }
  if (o.roof === 'vb') { for (const dx of [-0.2, 0.2]) { const x = dx * L - nose * 2.6; g.roofKit.push(box(4.2, 0.24, 1.7, x, top + 0.04, 0), box(4.6, 0.1, 1.95, x, top - 0.02, 0)); for (const e of [-1.3, 0, 1.3]) { g.under.push(cylY(0.4, 0.03, x + e, top + 0.15, 0, 20)); g.roofKit.push(new THREE.TorusGeometry(0.42, 0.025, 6, 22).rotateX(Math.PI / 2).translate(x + e, top + 0.18, 0), box(0.8, 0.02, 0.03, x + e, top + 0.19, 0), box(0.03, 0.02, 0.8, x + e, top + 0.19, 0)); } }
    if (nose) { // the skirt under the nose, raked back to clear the rails, with a hatch over the coupler
      const sh = new THREE.Shape(); sh.moveTo(-2.6, 1.22); sh.lineTo(0.06, 1.22); sh.quadraticCurveTo(0.1, 0.8, -0.35, 0.36); sh.lineTo(-2.2, 0.36); sh.closePath();
      const p = new THREE.ExtrudeGeometry(sh, { depth: 1.9, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.16, bevelSegments: 3 }).translate(0, 0, -0.95); if (nose < 0) p.rotateY(Math.PI); g.under.push(p.translate(nose * half, 0, 0));
      for (const z of [-0.72, 0.72]) g.under.push(rod([nose * (half - 2.62), 3.18, z * 0.5], [nose * (half - 1.75), 2.78, z * 0.18], 0.016, 5)); } }
  if (o.roof === 'water') for (const x of [-half * 0.6, half * 0.6]) g.roofKit.push(cylX(0.35, 2.4, x, top + 0.12, 0, 14));
  if (o.loco === 'electric') { // roof bus bars on insulators, circuit breaker, horns, headlight housing
    g.roofKit.push(cylX(0.04, L * 0.55, 0, top + 0.55, 0, 6)); for (const x of [-L * 0.27, 0, L * 0.27]) { for (let k = 0; k < 5; k++) g.insul.push(cylY(0.1, 0.05, x, top + 0.05 + k * 0.09, 0, 10)); g.insul.push(cylY(0.045, 0.5, x, top, 0, 6)); }
    g.roofKit.push(box(1.2, 0.5, 0.9, -L * 0.12, top + 0.05, 0.4));
    for (const s of [1, -1]) { const half = L / 2 - (o.aero && s > 0 ? 2.2 : 0); g.roofKit.push(cylX(0.07, 0.45, s * (half - 1.4), top + 0.12, 0.35, 10), cylX(0.09, 0.4, s * (half - 1.5), top + 0.12, -0.35, 10)); } }
  if (o.loco === 'diesel') { g.under.push(cylY(0.28, 0.5, -L * 0.06, top - 0.05, 0, 14)); g.under.push(cylY(0.22, 0.02, -L * 0.06, top + 0.46, 0, 14));
    for (const x of [-L * 0.3, -L * 0.2]) g.under.push(cylY(0.6, 0.06, x, top - 0.03, 0, 24));                                           // radiator fans
    if (o.prof === 'hood') { g.frame.push(box(L * 0.98, 0.14, 3.1, 0, FLOOR + 0.38, 0)); for (const s of [1, -1]) { for (let x = -half + 0.5; x < half - 4; x += 1.6) g.yellow.push(cylY(0.025, 1.0, x, FLOOR + 0.45, s * 1.45, 6)); g.yellow.push(cylX(0.025, L - 4.5, -2, FLOOR + 1.45, s * 1.45, 6)); } } }
  for (const s of o.cabs || (o.loco ? [1, -1] : [])) { const x = s * (half + 0.08); // pilot (cow catcher), buffer beam stripes, steps up to the cab
    // cattle guard: raked bars between a toe plate and the headstock
    g.frame.push(box(0.05, 0.16, 2.5, x + s * 0.5, 0.2, 0), box(0.06, 0.1, 2.5, x + s * 0.04, 0.76, 0)); for (let z = -1.2; z <= 1.21; z += 0.2) g.frame.push(rod([x + s * 0.5, 0.16, z], [x + s * 0.04, 0.78, z], 0.022, 5));
    for (const z of [-0.8, 0.8]) g.frame.push(rod([x + s * 0.46, 0.24, z], [x - s * 0.4, 0.8, z], 0.035, 6));
    // air hoses looped below the coupler: red brake pipe, yellow feed pipe, each with a steel gland
    for (const [z, m] of [[0.36, 'red'], [0.52, 'yellow'], [-0.36, 'yellow'], [-0.52, 'red']]) { const q = (a, b, c) => new THREE.Vector3(x + s * a, b, z + c);
      g.rubber.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([q(0.1, 0.98, 0), q(0.3, 0.94, 0), q(0.36, 0.7, 0.02), q(0.28, 0.5, 0.05), q(0.16, 0.6, 0.07)]), 14, 0.026, 6)); g[m].push(cylX(0.042, 0.1, x + s * 0.12, 0.98, z, 8)); g.chrome.push(box(0.07, 0.09, 0.05, x + s * 0.15, 0.62, z + 0.07)); }
    g.frame.push(box(0.16, 0.36, 0.1, x + s * 0.58, 1.07, 0.12), box(0.14, 0.36, 0.08, x + s * 0.55, 1.07, -0.14), cylY(0.03, 0.5, x + s * 0.55, 0.82, 0.06, 8));                 // knuckle and its pin
    if (!(o.aero && s > 0)) { const f = s * half, hd = o.prof === 'hood' ? 0.7 : 1;                                           // the face: lamp housing, brow over the glass, wipers, grab rails, jumper sockets
      const pr = PROFILES[o.prof], yt = Math.min(3.66, pr.at(-1)[1] - 0.45);
      g.frame.push(box(0.5, 0.36, 0.84, f - s * 0.14, yt + 0.12, 0)); for (const z of [-0.2, 0.2]) g.chrome.push(new THREE.TorusGeometry(0.15, 0.022, 8, 20).rotateY(Math.PI / 2).translate(f + s * 0.12, yt + 0.12, z));
      for (const z of [-1.05, 1.05]) g.chrome.push(cylX(0.18, 0.1, f + s * 0.02, 1.55, z * hd, 18));
      g.frame.push(box(0.16, 0.035, 2.6 * hd, f + s * 0.07, 3.27, 0));
      for (const z of [-0.72, 0.72]) { g.under.push(rod([f + s * 0.05, 3.22, z * hd], [f + s * 0.045, 2.86, (z + 0.24) * hd], 0.013, 5), rod([f + s * 0.035, 3.08, (z + 0.12) * hd], [f + s * 0.035, 2.64, (z + 0.36) * hd], 0.011, 4)); g.under.push(cylX(0.03, 0.06, f + s * 0.03, 3.22, z * hd, 8)); }
      for (const z of [-1.44, 1.44]) g.chrome.push(rod([f + s * 0.08, 1.75, z * hd], [f + s * 0.08, 2.5, z * hd], 0.018, 6)); g.chrome.push(rod([f + s * 0.08, 2.55, -1.3 * hd], [f + s * 0.08, 2.55, 1.3 * hd], 0.018, 6));
      for (const z of [-0.62, 0.62]) { g.frame.push(box(0.12, 0.16, 0.2, f + s * 0.05, 1.42, z)); g.rubber.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0.1, 1.4, z], [0.26, 1.3, z * 0.95], [0.24, 1.12, z * 0.8]].map(([a, b, c]) => new THREE.Vector3(f + s * a, b, c))), 8, 0.03, 6)); } }
    g.yellow.push(box(0.04, 0.3, 2.6, x + s * 0.1, 1.15, 0)); if (!o.cabs) for (const z of [-1, 1]) { for (const y of [0.55, 0.95, 1.35]) g.frame.push(box(0.5, 0.05, 0.28, s * (half - 1.2), y, z * 1.5)); if (!(o.aero && s > 0)) g.chrome.push(cylY(0.02, 1.7, s * (half - 0.85), 1.6, z * 1.62, 6)); } }
  const out = Object.fromEntries(Object.entries(g).filter(([, v]) => v.length).map(([k, v]) => [k, merge(v)])); S.cache.set(key, out); return out;
}

// ---------- body ----------
// Profile swept along x with nx segments. noseF / noseB: shaped length at the front / back
function bodyGeometry(prof, len, { noseF = 0, noseB = 0, noseKind = 'vb', nx = 24 } = {}) {
  const half = prof, full = [...half.map(([z, y]) => [z, y]), ...half.slice(0, -1).reverse().map(([z, y]) => [-z, y])], m = full.length;
  const vOf = j => { const k = j < half.length ? j : m - 1 - j, y = half[k][1], top = half.at(-1)[1], st = half[2][1], side = k < 3 ? (y - half[0][1]) / (st - half[0][1]) * V_SIDE : V_SIDE + (y - st) / (top - st) * (0.5 - V_SIDE);
    return j < half.length ? Math.min(0.5, side) : 1 - Math.min(0.5, side); };
  const pos = [], uv = [], idx = [], xs = [];
  const segs = noseF || noseB ? nx + 24 : nx;
  for (let i = 0; i <= segs; i++) { let f = i / segs; if (noseF || noseB) f = f < 0.5 ? 0.5 * Math.pow(2 * f, 0.7) : 1 - 0.5 * Math.pow(2 * (1 - f), noseF && noseB ? 0.7 : 1); xs.push(-len / 2 + f * len); }
  for (const x of xs) {
    const tf = noseF ? Math.max(0, (x - (len / 2 - noseF)) / noseF) : 0, tb = noseB ? Math.max(0, ((-len / 2 + noseB) - x) / noseB) : 0, t = Math.max(tf, tb);
    for (let j = 0; j < m; j++) { let [z, y] = full[j];
      if (t > 0) { if (noseKind === 'vb') { const k = Math.pow(t, 1.7), base = full[0][1]; y = base + (y - base) * (1 - 0.62 * k) - 0.02 * k; z = z * (1 - 0.32 * Math.pow(t, 2.4)); }
        else { const k = Math.pow(t, 3); y = y - (y > 3.4 ? (y - 3.4) * 0.6 * k : 0); z = z * (1 - 0.05 * k); } }
      pos.push(x, y, z); uv.push((x + len / 2) / len, vOf(j)); }
    const i = xs.indexOf(x); if (i > 0) { const r = i * m; for (let j = 0; j < m - 1; j++) { const A = r - m + j, B = A + 1, C = r + j, D = C + 1; idx.push(A, C, B, B, C, D); } }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const cap = (ring, flip) => { const P = [], I = [], U = []; const o = ring * m; let cx = 0, cy = 0, cz = 0; for (let j = 0; j < m; j++) { cx += pos[3 * (o + j)]; cy += pos[3 * (o + j) + 1]; cz += pos[3 * (o + j) + 2]; }
    P.push(cx / m, cy / m, cz / m); const ys = full.map(p => p[1]), yMin = Math.min(...ys), yMax = Math.max(...ys);
    U.push(0.5, (cy / m - yMin) / (yMax - yMin));
    for (let j = 0; j < m; j++) { P.push(pos[3 * (o + j)], pos[3 * (o + j) + 1], pos[3 * (o + j) + 2]); U.push(0.5 + pos[3 * (o + j) + 2] / 3.4 * (flip ? -1 : 1), (pos[3 * (o + j) + 1] - yMin) / (yMax - yMin)); }
    for (let j = 1; j <= m; j++) { const n = j % m + 1; flip ? I.push(0, n, j) : I.push(0, j, n); }     // the last one closes the fan along the floor
    const c = new THREE.BufferGeometry(); c.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); c.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); c.setIndex(I); c.computeVertexNormals(); return c; };
  return { body: g, capF: cap(xs.length - 1, true), capB: cap(0, false) };
}

const paint = (tex, glossy) => new THREE.MeshPhysicalMaterial({ map: tex.map, emissiveMap: tex.emissive, emissive: 0xffffff, emissiveIntensity: 0, normalMap: tex.normal, normalScale: new THREE.Vector2(0.9, 0.9),
  roughnessMap: tex.rough, roughness: glossy ? 0.75 : 1, metalness: 0.15, clearcoat: glossy ? 0.85 : 0.3, clearcoatRoughness: 0.12 });

function car({ prof, len, tex, face, end, glossy, noseF = 0, noseB = 0, noseKind, bogie = 'lhb', roof = 'none', pan = 0, cabF = false, cabB = false, buffers = false, loco = null, key, room = 0, dirt = 0.6, wob = 0.5, wheel = null, aero = false }) {
  const S = shared(), grp = new THREE.Group(), detail = new THREE.Group(), low = new THREE.Group(), g = bodyGeometry(PROFILES[prof], len, { noseF, noseB, noseKind }), mat = skinBody(paint(tex, glossy), { room, dirt, wob, dd: prof === 'dd', top: PROFILES[prof].at(-1)[1], off: len / 2 - (bogie === 'loco' ? 4.2 : 3.4) });
  const body = new THREE.Mesh(g.body, mat); grp.add(body);
  const capMatF = cabF && face ? paint(face, glossy) : end ? paint(end, false) : mat, capMatB = cabB && face ? paint(face, glossy) : end ? paint(end, false) : mat;
  grp.add(new THREE.Mesh(g.capF, capMatF), new THREE.Mesh(g.capB, capMatB));
  // running gear: detailed bogies near the camera, simple ones far away
  const three = bogie === 'loco', off = len / 2 - (three ? 4.2 : bogie === 'icf' ? 3.4 : 3.4), toy = prof === 'toy';
  for (const dx of [-off, off]) {
    const B = S.bogie[toy ? 'icf' : bogie]; for (const [k, geo] of Object.entries(B)) { const m = new THREE.Mesh(geo, k === 'wheel' && wheel || S.mats[k]); m.position.x = dx; m.userData.bx = dx; if (toy) m.scale.set(0.6, 0.6, 0.55); detail.add(m); }
    const lm = new THREE.Mesh(S.low[three ? 'three' : 'two'], S.mats.frame); lm.position.x = dx; if (toy) lm.scale.set(0.6, 0.6, 0.55); low.add(lm); }
  const D = carDetail(key || `${prof}-${len}-${bogie}-${roof}-${buffers}-${loco}`, { prof, len, roof, buffers, loco, aero, nose: noseKind === 'vb' && !loco ? (noseF ? 1 : noseB ? -1 : 0) : 0, cabs: noseKind === 'cab' && !(loco && cabF && cabB) ? [...(cabF ? [1] : []), ...(cabB ? [-1] : [])] : null });
  for (const [k, geo] of Object.entries(D)) detail.add(new THREE.Mesh(geo, S.mats[k]));
  const u = new THREE.Mesh(new THREE.BoxGeometry(len * 0.6, 0.5, 2.4).translate(0, 0.92, 0), S.mats.under); low.add(u);
  const pans = [];
  if (pan) { // locos carry two pantographs and run on the rear one; multiple units have one per motor car
    const top = PROFILES[prof].at(-1)[1], spots = pan === 2 ? [-len * 0.3, len * 0.3] : [len * 0.28];
    spots.forEach((x, i) => { const P = i === 0 ? S.panUp : S.panDown;
      for (const [k, geo] of Object.entries(P)) { const m = new THREE.Mesh(geo, S.mats[k]); m.position.set(x, top - 0.05, 0); grp.add(m); }
      if (i === 0) pans.push(new THREE.Vector3(x - 0.1, top + 1.35, 0)); }); }
  grp.add(detail, low);
  grp.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  if (room !== ROOM.none) { const sp = spill(), k = noseF > 5 || noseB > 5 ? 0.66 : 1; for (const g of [sp.a, sp.b]) { const m = new THREE.Mesh(g, room >= ROOM.acSleeper && room <= ROOM.sleeper ? sp.sleep : sp.mat); m.scale.x = len * k; m.position.x = noseF > 5 ? -len * 0.17 : noseB > 5 ? len * 0.17 : 0; m.userData.spill = true; m.renderOrder = 4; detail.add(m); } }
  grp.userData = { len, mats: [mat, capMatF, capMatB], cab: cabF || cabB, cabF, cabB, detail, low, pans, bogies: detail.children.filter(m => m.userData.bx != null), icf: bogie === 'icf' };
  return grp;
}

// People riding in the open doorway of general and sleeper coaches: standing with a hand on the rail, or sitting on the
// step with their feet over the ballast. Vertex coloured, facing out along +z from the door line
function rider(sit, shirt, trouser, skin) {
  const P = (g, c) => { g = g.toNonIndexed(); g.deleteAttribute('uv'); const k = new THREE.Color(c), n = g.attributes.position.count, a = new Float32Array(3 * n); for (let i = 0; i < n; i++) a.set([k.r, k.g, k.b], 3 * i); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
  const limb = (a, b, r, c) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), g = new THREE.CapsuleGeometry(r, d.length(), 3, 8); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); return P(g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2), c); };
  const hip = sit ? 0.1 : 0.84, L = [limb([0, hip + 0.12, 0], [0, hip + 0.48, 0.02], 0.15, shirt), limb([0, hip + 0.62, 0.02], [0, hip + 0.68, 0.02], 0.045, skin), P(new THREE.SphereGeometry(0.1, 12, 10).scale(0.9, 1.12, 0.98).translate(0, hip + 0.79, 0.03), skin), P(new THREE.SphereGeometry(0.106, 12, 8, 0, 7, 0, 1.45).translate(0, hip + 0.82, 0.01), 0x15100e)];
  if (sit) for (const x of [-0.1, 0.1]) L.push(limb([x, hip, 0.05], [x * 1.1, hip + 0.02, 0.42], 0.075, trouser), limb([x * 1.1, hip, 0.44], [x * 1.2, hip - 0.42, 0.4 + x], 0.055, trouser), limb([x * 1.2, hip - 0.5, 0.4 + x], [x * 1.2, hip - 0.5, 0.52 + x], 0.04, 0x2a2320));
  else for (const x of [-0.09, 0.09]) L.push(limb([x, 0.08, 0], [x, hip, 0], 0.07, trouser), limb([x, 0.04, 0], [x, 0.04, 0.14], 0.045, 0x2a2320));
  const sh = hip + 0.5; L.push(limb([0.18, sh, 0.02], [0.3, sh - (sit ? 0.2 : -0.02), 0.08], 0.05, shirt), limb([0.3, sh - (sit ? 0.2 : -0.02), 0.08], [0.42, sh + (sit ? 0.02 : 0.12), 0.06], 0.036, skin), limb([-0.18, sh, 0.02], [-0.23, sh - 0.26, 0.08], 0.05, shirt), limb([-0.23, sh - 0.28, 0.08], [-0.15, sh - (sit ? 0.42 : 0.5), sit ? 0.28 : 0.12], 0.036, skin));
  return mergeGeometries(L);
}
const SHIRTS = [0xe8e4da, 0x8fb0d0, 0xb5442e, 0x2f5d50, 0xd7a13a, 0x5a3f6e, 0x34506e, 0xc9788a], SKIN = [0x8d5a3b, 0x744627, 0xa36f4c, 0x5f3a24];
function doorRiders(len, sideZ, seed) {
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296), L = [];
  for (const sx of [1, -1]) for (const sz of [1, -1]) { if (rnd() > 0.42) continue; const sit = rnd() < 0.45, n = sit && rnd() < 0.4 ? 2 : 1;
    for (let i = 0; i < n; i++) { const g = rider(sit, SHIRTS[rnd() * 8 | 0], rnd() < 0.5 ? 0x26303f : 0x55483a, SKIN[rnd() * 4 | 0]); if (rnd() < 0.5 || n > 1 && i) g.rotateY((rnd() - 0.5) * 0.5);
      if (sz < 0) g.rotateY(Math.PI); L.push(g.translate(sx * (len / 2 - 0.82) + (n > 1 ? (i - 0.5) * 0.46 : 0), 1.2, sz * (sideZ - 0.02))); } }
  return L.length ? mergeGeometries(L) : null;
}
// Lettering for one car, plus the open-door riders. Meshes made here belong to this train and are freed with it
function dressCar(o, L, l, i, { kind, body, base, last }) {
  const len = o.userData.len, half = len / 2, S = shared(), D = o.userData.detail, own = (g, m) => { if (!g) return; const x = new THREE.Mesh(g, m); x.userData.own = true; x.receiveShadow = true; D.add(x); return x; };
  const both = (key, x, y, h) => [{ key, x, y, h }, { key, x: -x, y, h }], list = [], nose = body === 'vb' && /DTC/.test(l), name = L.name(l), k = body === 'dd' ? 1.425 : 1, Y = y => body === 'dd' ? 0.9 + (y - 1.15) * k : y;
  if (!nose) { list.push(...both('l' + l, half - 1.9, Y(3.3), 0.34)); if (name) list.push(...both('n' + name, half - 5.4, Y(3.32), 0.3)); list.push(...both('c' + i, body === 'dd' ? half - 8.4 : half - 4.6, Y(body === 'dd' ? 3.33 : 1.36), 0.2)); }
  if (kind !== 'emu' && body !== 'dd') list.push({ key: 'ir', x: 0, y: Y(1.36), h: 0.2 });
  if (/^(GS|SLR)/.test(l)) list.push(...both('stripes', half - 0.82, Y(3.33), 0.3));
  if (/^EOG|^VP|^PC/.test(l) === false && !nose && kind !== 'emu' && body === 'icf') list.push({ key: 'board', x: 0, y: 1.83, h: 0.32, off: 0.035 });
  if (last) list.push({ key: 'X', end: -half - 0.03, z: 0, y: 2.55, h: 1.7 }, { key: 'LV', end: -half - 0.05, z: -1.12, y: 1.62, h: 0.36 });
  own(decals(L, list, 1.64), L.paint);
  if (body !== 'icf' && !nose && !/^(EOG|VP|PC)/.test(l) && kind !== 'emu') own(decals(L, [{ key: 'led', x: 0, y: Y(3.33), h: 0.2 }], 1.64), L.glow);
  if (/^(GS|S\d)/.test(l)) { const m = own(doorRiders(len, 1.64, i * 977 + (L.seed || 1)), S.mats.folk); if (m) m.castShadow = true; }
  void base;
}

// Build the whole consist for a train type. Returns { group, cars: [{ obj, len, gap }], length, beam, tail, stacks, pans }
export function buildTrain(clsKey, { focus = false, info = null } = {}) {
  void focus;
  const c = cls(clsKey), L = c.livery, out = [], S = shared();
  const add = (obj, gap = 0.9) => out.push({ obj, len: obj.userData.len, gap });
  const wheel = wheelMaterial(S.mats.wheel), wheelBack = wheelMaterial(S.mats.wheel), kindOf = l => l.replace(/\d+$/, ''), labels = c.rake(), dressed = [];
  const lum = new THREE.Color(L.base), dark = lum.r * 0.3 + lum.g * 0.6 + lum.b * 0.1 < 0.3, L_ = c.kind === 'toy' ? null : lettering(labels, info, dark ? '#f5ecd2' : '#16244a', c.body === 'icf');
  if (L_) { let sd = 1; for (const ch of info?.no || clsKey) sd = (sd * 31 + ch.charCodeAt(0)) >>> 0; L_.seed = sd; }
  // the black glass mask over a streamlined nose: windscreen on the roof band of the art, running down to the lamps
  const mask = (dir, len, nf, t0, t1, col) => (g, k, W, H) => { if (k === 'h' || k === 'e') return; const X = t => dir > 0 ? W * (1 - (1 - t) * nf / len) : W * (1 - t) * nf / len, a = X(t0), b = X(t1);
    if (k === 's') { g.fillStyle = col; const e = X(0.02), f = dir > 0 ? W : 0; g.fillRect(Math.min(e, f), H * 0.379, Math.abs(f - e), H * 0.242); }
    g.fillStyle = k === 's' ? '#0b0e13' : grey(12); for (const [y0, y1] of [[0.365, 0.635]]) { g.beginPath(); g.moveTo(a, H * 0.41); g.quadraticCurveTo(a, H * y0, a + (b - a) * 0.35, H * y0); g.lineTo(b, H * (y0 + 0.02)); g.lineTo(b, H * (y1 - 0.02)); g.lineTo(a + (b - a) * 0.35, H * y1); g.quadraticCurveTo(a, H * y1, a, H * 0.59); g.closePath(); g.fill(); } };
  const end = endTexture(L.base); let diesel = false;
  if (c.kind === 'vb') {
    const vface = noseTexture(clsKey, L.base, L.band);
    const r = labels, tex = (l, n) => bodyTexture(`vb-${clsKey}-${kindOf(l)}-${n}`, coachArt(c, l, 'vb', 'vb', n), L.roof, { roofRibs: 0, rough: 110, post: n ? mask(n, LEN.vb + 1.5, 7.5, 0.2, 0.86, L.base) : null });
    r.forEach((l, i) => { const first = i === 0, last = i === r.length - 1;
      add(car({ prof: 'vb', len: LEN.vb + (first || last ? 1.5 : 0), tex: tex(l, first ? 1 : last ? -1 : 0), face: vface, cabF: first, cabB: last, end, glossy: true, wheel, room: roomOf(l), dirt: 0.3, wob: 0.2, noseF: first ? 7.5 : 0, noseB: last ? 7.5 : 0, noseKind: 'vb', roof: 'vb', pan: !first && !last && i % 4 === 2 ? 1 : 0, bogie: 'lhb', key: `vb${first}${last}` }), 0.55); dressed.push([out.at(-1).obj, l, i, 'vb', false]); });
  } else if (c.kind === 'emu') {
    const r = labels, face = faceTexture(`emu-${clsKey}`, L.base, L.band, L.stripe, 'emu'); diesel = !!c.diesel;
    r.forEach((l, i) => { const first = i === 0, last = i === r.length - 1;
      add(car({ prof: 'coach', len: LEN.emu, tex: bodyTexture(`emu-${clsKey}-${l}`, coachArt(c, l, 'emu', 'emu'), L.roof, { roofRibs: 40 }), face, end, wheel, room: roomOf(l, 'emu'), dirt: 0.9, wob: 0.7, cabF: first, cabB: last, noseF: first ? 1.2 : 0, noseB: last ? 1.2 : 0, noseKind: 'cab', pan: !c.diesel && /M|DM/.test(l) ? 1 : 0, bogie: 'icf', roof: c.diesel && /DPC/.test(l) ? 'none' : 'vent', loco: c.diesel && /DPC/.test(l) ? 'diesel' : null, key: `emu${first}${last}${l}${c.diesel}` })); dressed.push([out.at(-1).obj, l, i, 'emu', false]); });
  } else {
    const lk = c.loco, lc = LOCOS[lk] || LOCOS.wap7, lface = faceTexture(`loco-${lk}`, lc.body, lc.band, lc.stripe, 'loco', locoNo(lc)), toy = c.kind === 'toy', hood = lc.cab === 'hood';
    diesel = hood || lk === 'zdm';
    const aero = lc.cab === 'aero', loco = w => car({ wheel: w, dirt: 0.75, wob: 0.6, aero, prof: hood ? 'hood' : 'loco', len: toy ? 6.5 / TOY : lc.len, tex: bodyTexture(`loco-${lk}`, locoArt(lc), '#5d636d', { roofRibs: 0, rough: 120, post: aero ? mask(1, lc.len, 3, 0.1, 0.78, lc.body) : null }), face: lface, cabF: true, cabB: true, noseF: lc.cab === 'aero' ? 3 : 1.4, noseB: 1.4, noseKind: lc.cab === 'aero' ? 'vb' : 'cab', bogie: toy ? 'icf' : 'loco', pan: !toy && !diesel ? 2 : 0, buffers: !toy, loco: toy ? 'diesel' : diesel ? 'diesel' : 'electric', key: `loco-${lk}` });
    const head = loco(wheel); if (toy) { head.scale.setScalar(TOY); head.userData.len = 6.5; }     // the narrow-gauge loco is the same build at two-thirds size
    add(head, toy ? 0.7 : 1.1);
    for (const [i, l] of labels.entries()) { const acCoach = /^(A|B|H|C|E|G|D)\d|EOG/.test(l) && !toy, lhb = c.body === 'lhb';
      add(car({ prof: toy ? 'toy' : c.body === 'dd' ? 'dd' : 'coach', len: toy ? LEN.toy : LEN[c.body] || LEN.icf, wheel, room: roomOf(l), dirt: clsKey === 'parcel' ? 1.2 : lhb ? 0.55 : 1, wob: lhb ? 0.35 : 0.9, tex: bodyTexture(`${clsKey}-${kindOf(l)}`, coachArt(c, l, c.body, 'loco'), L.roof, { roofRibs: lhb ? 0 : 42, rough: lhb ? 120 : 150 }), end, glossy: lhb,
        roof: toy ? 'none' : acCoach ? 'ac' : lhb ? 'water' : 'vent', bogie: lhb || c.body === 'dd' ? 'lhb' : 'icf', buffers: !lhb && !toy, key: `${c.body}-${acCoach ? 'ac' : 'n'}-${l.replace(/\d+/g, '')}` })); dressed.push([out.at(-1).obj, l, i, c.body, i === labels.length - 1 && !c.push]); }
    if (c.push) { const b = loco(wheelBack); b.userData.flip = true; add(b, 1.1); }
  }
  if (L_) for (const [o, l, i, body, last] of dressed) dressCar(o, L_, l, i, { kind: c.kind, body, last });
  const length = out.reduce((a, x) => a + x.len + x.gap, 0);
  // gangway bellows between coaches (not next to a loco)
  out.forEach((x, i) => { const nx = out[i + 1]; if (!nx || x.obj.userData.cabB || nx.obj.userData.cabF || /toy/.test(clsKey)) return;
    const b = new THREE.Mesh(S.bellows, S.mats.rubber); b.position.x = -x.len / 2; b.scale.x = x.gap + 0.1; b.castShadow = true; x.obj.userData.detail.add(b); });
  // lamps: twin headlights and ditch lights at the front, a flashing red tail lamp at the back
  const f0 = out[0].obj, slick = c.kind === 'vb' || LOCOS[c.loco]?.cab === 'aero' && c.kind === 'loco', lead = out[0].len / 2 / (c.kind === 'toy' ? TOY : 1) + (slick ? 0 : 0.09), lampGeo = new THREE.SphereGeometry(0.12, 14, 10).scale(0.4, 1, 1);
  const hood = LOCOS[c.loco]?.cab === 'hood' && c.kind === 'loco', top = slick ? 2.0 : hood ? 3.64 : 3.78, lz = slick ? 0.5 : 0.2;
  for (const [y, z] of [[top, -lz], [top, lz], [1.55, hood ? -0.74 : slick ? -0.86 : -1.05], [1.55, hood ? 0.74 : slick ? 0.86 : 1.05]]) { const m = new THREE.Mesh(lampGeo, S.mats.lamp); m.position.set(lead, y, z); f0.add(m); }
  const lastCar = out.at(-1), tail = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), S.mats.tail.clone()); tail.position.set(-lastCar.len / 2 - 0.08, 1.6, 0.7); lastCar.obj.add(tail);
  // headlight beam: a soft cone of light, visible at night and in fog
  const beam = new THREE.Mesh(beamGeo(), beamMat()); beam.position.set(lead + 0.2, top - 0.2, 0); beam.renderOrder = 5; f0.add(beam);
  const stacks = diesel ? out.filter(x => x.obj.userData.cab || /toy/.test(clsKey)).slice(0, 1).map(x => ({ car: x.obj, pos: new THREE.Vector3(-x.len * 0.06, 4.5, 0) })) : [];
  const pans = out.flatMap(x => x.obj.userData.pans.map(p => ({ car: x.obj, pos: p })));
  const group = new THREE.Group(); out.forEach(x => group.add(x.obj));
  return { group, cars: out, length, cls: clsKey, beam, tail, stacks, pans, diesel, letters: L_, wheels: [wheel, wheelBack],
    roll(metres) { const a = metres / 0.46; wheel.userData.spin.value = (wheel.userData.spin.value + a) % (2 * Math.PI); wheelBack.userData.spin.value = -wheel.userData.spin.value; } };
}

// Headlight beam cone along +x from the lamp, fading with distance and toward the edges
let BEAM = null;
function beamGeo() { if (BEAM) return BEAM; const g = new THREE.ConeGeometry(7, 70, 24, 1, true).translate(0, -35, 0).rotateZ(Math.PI / 2); BEAM = g; return g; }
export const beamUniforms = { k: { value: 0 } };
let BMAT = null;
function beamMat() {
  if (BMAT) return BMAT;
  BMAT = new THREE.ShaderMaterial({ uniforms: beamUniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: `#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vP; varying vec3 vN; varying vec3 vV;
void main() { vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv;
#include <logdepthbuf_vertex>
}`,
    fragmentShader: `#include <common>
#include <logdepthbuf_pars_fragment>
uniform float k; varying vec3 vP; varying vec3 vN; varying vec3 vV;
void main() {
#include <logdepthbuf_fragment>
  float along = clamp(vP.x / 70.0, 0.0, 1.0), edge = pow(abs(dot(vN, vV)), 1.5), a = k * (1.0 - along) * (1.0 - along) * edge * 0.16; gl_FragColor = vec4(vec3(1.0, 0.93, 0.8) * a, a); }` });
  return BMAT;
}

// Night factor 0..1 lights the windows and lamps
export function setNight(train, k) { for (const x of train.cars) for (const m of x.obj.userData.mats) m.emissiveIntensity = k * 0.75; }
