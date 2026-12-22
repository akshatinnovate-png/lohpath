// What makes a coach look lived in, added on top of the shapes in trainmodel.js:
//  - rooms behind the glass: berths, seats, curtains and people, traced per pixel behind the window so they shift with
//    true parallax. Layout follows the class; after 22:00 sleepers fold the middle berths out and turn the lights off.
//  - dirt where it really collects: brown brake dust around the bogies, rain streaks under the gutters, soot on the roof.
//  - wheels that turn, with the white witness marks painted across tyre and rim.
//  - lettering: class names in Hindi and English, coach numbers, route boards with the train's own ends, the LV board.
import * as THREE from 'three';

// shared by every train: hour of day (local) and daylight 0..1
export const skinU = { hour: { value: 12 }, dayl: { value: 1 } };
export const ROOM = { none: 0, chair: 1, acSleeper: 2, sleeper: 3, general: 4, metro: 5, kitchen: 6 };

export function roomOf(label, kind, clsKey) {
  if (kind === 'emu') return ROOM.metro;
  if (/EOG|VP|DPC/.test(label)) return ROOM.none;
  if (/PC/.test(label)) return ROOM.kitchen;
  if (/^(C|D|E)\d|^DTC/.test(label)) return ROOM.chair;
  if (/^(A|B|H|G)\d/.test(label)) return ROOM.acSleeper;
  if (/^S\d/.test(label)) return ROOM.sleeper;
  void clsKey; return ROOM.general;
}

const HASH = `
float sh1(float n) { return fract(sin(n * 127.1 + skSeed) * 43758.5453); }
float sh2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + skSeed) * 43758.5453); }
float sn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(sh2(i), sh2(i + vec2(1, 0)), f.x), mix(sh2(i + vec2(0, 1)), sh2(i + vec2(1, 1)), f.x), f.y); }`;

// q: (x along the car, y above rail, depth in from the glass). d: view ray in the same frame, d.z > 0
const ROOMS = `
vec3 cloth(float h) { return h < 0.2 ? vec3(0.75, 0.72, 0.65) : h < 0.38 ? vec3(0.55, 0.12, 0.14) : h < 0.52 ? vec3(0.12, 0.2, 0.42) : h < 0.66 ? vec3(0.75, 0.45, 0.1) : h < 0.8 ? vec3(0.1, 0.35, 0.28) : h < 0.9 ? vec3(0.62, 0.2, 0.42) : vec3(0.2, 0.2, 0.22); }
// a person from the chest up at (0, base); returns coverage, sets colour
float person(vec2 p, float h, float dir, out vec3 col) {      // dir: which way they face, seen in profile
  p.x = (p.x + (h - 0.5) * 0.12) * dir; p.y += 0.04 * sin(h * 50.0); float head = length((p - vec2(0.0, 0.70)) * vec2(1.12, 0.92)) - 0.115; head = min(head, length((p - vec2(0.105, 0.675)) * vec2(0.8, 1.0)) - 0.024);
  vec2 b = abs(p - vec2(0.0, 0.26)) - vec2(0.13, 0.2); float body = length(max(b, 0.0)) - 0.09;
  float neck = max(abs(p.x) - 0.05, abs(p.y - 0.57) - 0.08);
  float hair = step(0.765 - 0.55 * max(0.0, -p.x - 0.0), p.y) * step(p.x, 0.085) * step(0.6, p.y) + step(0.62, h) * step(p.x, -0.055) * step(0.42, p.y);
  col = head < 0.0 || neck < 0.0 ? mix(vec3(0.42, 0.25, 0.16) * (0.75 + 0.5 * h), vec3(0.03, 0.025, 0.025), min(1.0, hair)) : cloth(fract(h * 7.3)) * (0.9 + 0.2 * step(0.0, sin(p.x * 60.0 + p.y * 25.0 * step(0.5, fract(h * 13.0)))));
  float rr = head < 0.0 ? length(p - vec2(0.02, 0.72)) / 0.13 : abs(p.x) / 0.22; col *= 0.45 + 0.65 * sqrt(max(0.0, 1.0 - rr * rr * 0.9));
  return 1.0 - smoothstep(-0.008, 0.012, min(min(head, body), neck));
}
vec4 room(vec3 q, vec3 d, float kind, float late) {
  float pitch = kind < 1.5 ? 0.95 : kind < 4.5 ? 1.85 : kind < 5.5 ? 2.4 : 2.2;
  bool berths = kind > 1.5 && kind < 4.5; float acs = step(1.5, kind) * step(kind, 2.5);
  float cell = floor(q.x / pitch), bay = cell;
  vec3 wall = kind < 1.5 ? vec3(0.62, 0.6, 0.55) : kind < 2.5 ? vec3(0.6, 0.55, 0.46) : kind < 4.5 ? vec3(0.5, 0.56, 0.5) : vec3(0.6, 0.62, 0.64);
  vec3 rex = kind < 1.5 ? vec3(0.1, 0.16, 0.36) : kind < 2.5 ? vec3(0.3, 0.12, 0.12) : kind < 4.5 ? vec3(0.07, 0.18, 0.4) : vec3(0.12, 0.34, 0.36);
  vec3 col = wall; float thru = 0.0, T = 1e3, t;
  // shell: far side with its windows, floor, ceiling with tube lights, partitions between bays
  t = 3.05 / d.z; T = t; { vec3 h = q + d * t; float wx = abs(fract(h.x / (pitch * (kind < 1.5 ? 1.5 : 0.5))) - 0.5), win = step(wx, 0.36) * step(2.08, h.y) * step(h.y, 2.92); col = mix(wall * 0.55, vec3(0.62, 0.72, 0.8), win); thru = win; }
  if (d.y > 0.001) { t = (3.55 - q.y) / d.y; if (t < T) { T = t; vec3 h = q + d * t; col = wall * 0.9 + 0.9 * step(abs(h.z - 1.75), 0.09) * step(0.2, fract(h.x / 1.5)); thru = 0.0; } }
  if (d.y < -0.001) { t = (1.22 - q.y) / d.y; if (t < T) { T = t; col = vec3(0.2, 0.17, 0.15); thru = 0.0; } }
  if (kind > 1.5 && abs(d.x) > 0.001) { float e = (d.x > 0.0 ? cell + 1.0 : cell) * pitch; t = (e - q.x) / d.x; float z = q.z + d.z * t; if (t < T && (z < 2.0 || kind > 5.5)) { T = t; col = wall * (0.62 + 0.12 * step(0.5, fract(z * 2.0))); thru = 0.0; } }
  // layers parallel to the glass, from the far side to the near one
  for (int k = 2; k >= 0; k--) {
    float dep = kind < 1.5 ? (k == 0 ? 0.36 : k == 1 ? 0.86 : 2.35) : berths ? (k == 0 ? 0.3 : k == 1 ? 1.1 : 2.75) : (k == 0 ? 0.35 : k == 1 ? 1.35 : 2.6);
    t = dep / d.z; if (t > T) continue; vec3 h = q + d * t; float c = floor(h.x / pitch), u = h.x - (c + 0.5) * pitch, r = sh2(vec2(c, float(k) + 3.0)), sd = 1.0 - 0.16 * float(k); vec3 pc; float a = 0.0;
    if (kind < 1.5) {                                             // rows of seats all facing forward, high backs with a white headrest cloth
      vec2 p = vec2(u, h.y - 1.77); if (r < 0.82) { a = person(p, r, 1.0, pc); col = mix(col, pc * sd, a); if (a > 0.5) thru = 0.0; }
      float back = step(abs(u + 0.29 - 0.12 * (h.y - 1.6)), 0.085) * step(h.y, 2.56), head = step(2.32, h.y) * back; col = mix(col, mix(rex, vec3(0.75), head) * sd, back); if (back > 0.5) thru = 0.0;
      float seat = step(abs(u), 0.3) * step(h.y, 1.68); col = mix(col, rex * sd, seat); if (seat > 0.5) thru = 0.0;
    } else if (berths) {                                          // facing benches in a bay: lower berth, middle one folded up by day, upper
      float side = abs(u), onB = step(0.3, side) * step(side, pitch * 0.5);
      for (int j = 0; j < 3; j++) { float y = j == 0 ? 1.66 : j == 1 ? 2.3 : 2.96; if (j == 1 && late < 0.5) continue;
        float slab = onB * step(abs(h.y - y), 0.05); col = mix(col, rex * sd * 1.2, slab); if (slab > 0.5) thru = 0.0;
        if (late > 0.5) { float who = sh2(vec2(c * 3.0 + float(j), sign(u) + float(k))); float hump = onB * step(y, h.y) * step(h.y, y + 0.2 + 0.1 * who - 0.6 * (side - 0.6) * (side - 0.6)); if (who < 0.85) { col = mix(col, (acs > 0.5 ? vec3(0.5, 0.47, 0.42) : cloth(who)) * sd * (0.7 + 0.3 * sin(h.x * 40.0 + h.y * 30.0) * 0.4), hump); if (hump > 0.5) thru = 0.0; } } }
      if (late < 0.5) { float back = step(pitch * 0.5 - 0.1, side) * step(h.y, 2.42); col = mix(col, rex * sd, back); if (back > 0.5) thru = 0.0;
        for (int j = 0; j < 2; j++) { float s = j == 0 ? -1.0 : 1.0, who = sh2(vec2(c * 2.0 + s, float(k) + 11.0)); if (who < (kind > 3.5 ? 0.97 : 0.75)) { a = person(vec2(u - s * 0.58, h.y - 1.8), who, -s, pc); col = mix(col, pc * sd, a); if (a > 0.5) thru = 0.0; } }
        if (kind > 3.5) { float who = sh2(vec2(c, float(k) + 31.0)); if (who < 0.7) { a = person(vec2(u, h.y - 2.1), who, who < 0.35 ? 1.0 : -1.0, pc); col = mix(col, pc * sd * 0.8, a); if (a > 0.5) thru = 0.0; } } }
    } else if (kind < 5.5) {                                      // long bench under the window, standing crowd, rows of hanging grips
      float cu = mod(h.x, 0.5) - 0.25, ci = floor(h.x / 0.5), who = sh2(vec2(ci, float(k) + 5.0)); float stand = k == 1 ? 0.42 : 0.0;
      float grip = k == 1 ? step(abs(length(vec2(mod(h.x, 0.3) - 0.15, h.y - 2.86)) - 0.06), 0.014) + step(abs(mod(h.x, 0.3) - 0.15), 0.008) * step(2.9, h.y) : 0.0; col = mix(col, vec3(0.8), min(1.0, grip));
      if (who < (k == 1 ? 0.55 : 0.8)) { a = person(vec2(cu, h.y - 1.74 - stand), who, fract(who * 5.0) < 0.5 ? 1.0 : -1.0, pc); col = mix(col, pc * sd, a); if (a > 0.5) thru = 0.0; }
    } else {                                                      // pantry: steel counters, a boiler, a cook
      float steel = step(h.y, 2.12) * float(k == 1), boil = float(k == 1) * step(abs(u - 0.5), 0.26) * step(h.y, 2.7); col = mix(col, vec3(0.62, 0.64, 0.66) * (0.7 + 0.3 * step(0.5, fract(h.x * 1.7))), max(steel, boil)); if (max(steel, boil) > 0.5) thru = 0.0;
      if (k == 2 && r < 0.6) { a = person(vec2(u + 0.3, h.y - 1.95), r, 1.0, pc); col = mix(col, a > 0.0 && h.y < 2.5 ? vec3(0.8) : pc, a); if (a > 0.5) thru = 0.0; }
    }
  }
  // curtains gathered at the sides of AC windows, drawn further across at night
  if (acs > 0.5) { t = 0.05 / d.z; vec3 h = q + d * t; float wx = abs(h.x / 1.47 - floor(h.x / 1.47) - 0.5) * 2.0, r = sh1(floor(h.x / 1.47) + 60.0), open = mix(0.75, 0.12, late * step(0.25, r)) * (0.55 + 0.45 * r);
    float cur = smoothstep(open, open + 0.015, wx); col = mix(col, vec3(0.36, 0.13, 0.12) * (0.75 + 0.35 * sin(h.x * 75.0 + sin(h.y * 3.0))), cur); if (cur > 0.5) thru = 0.0; }
  // lit from the ceiling: faces and seats fall off toward the floor and away from the tubes
  col *= mix(1.0, 0.5 + 0.5 * smoothstep(1.7, 3.3, q.y + d.y * 0.6), 0.8); col = mix(vec3(dot(col, vec3(0.3, 0.59, 0.11))), col, 0.78);
  return vec4(col, thru);
}`;

// Body paint with rooms behind the windows and weathering. `off`: bogie distance from the car's middle
export function skinBody(mat, { room = 0, off = 8, dirt = 0.6, dd = false, top = 4.1, wob = 0.5 } = {}) {
  const u = { skRoom: { value: room }, skOff: { value: off }, skDirt: { value: dirt }, skDD: { value: dd ? 1 : 0 }, skTop: { value: top }, skWob: { value: wob }, skSeed: { value: Math.random() * 40 } };
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u, { skHour: skinU.hour, skDay: skinU.dayl });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSkP, vSkC, vSkX, vSkYv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSkP = position; vSkC = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz; vSkX = normalMatrix * vec3(1.0, 0.0, 0.0); vSkYv = normalMatrix * vec3(0.0, 1.0, 0.0);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vSkP, vSkC, vSkX, vSkYv; uniform float skRoom, skOff, skDirt, skDD, skTop, skWob, skSeed, skHour, skDay;${HASH}${ROOMS}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
float skGlass = smoothstep(0.12, 0.4, texture2D(emissiveMap, vEmissiveMapUv).r), skY = vSkP.y;
{ // brake dust thrown up around the bogies, road dirt along the sill, streaks under the gutter, soot along the roof
  float n = sn(vSkP.xy * vec2(1.7, 2.3) + sign(vSkP.z) * 9.0), fine = sn(vSkP.xy * vec2(9.0, 5.0));
  float bx = abs(vSkP.x) - skOff, dust = exp(-bx * bx / 5.5) * smoothstep(2.7, 1.1, skY) * (0.45 + 0.8 * n), sill = smoothstep(1.75, 1.1, skY) * (0.35 + 0.6 * fine);
  float streak = smoothstep(0.55, 0.95, sn(vec2(vSkP.x * 7.0 + sign(vSkP.z) * 31.0, skY * 0.5))) * smoothstep(2.2, 3.5, skY) * step(skY, skTop - 0.35);
  float soot = smoothstep(skTop - 0.55, skTop - 0.1, skY) * (0.35 + 0.65 * n);
  float g = 1.0 - 0.75 * skGlass;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.115, 0.066, 0.036), clamp((dust * 0.8 + sill * 0.4) * skDirt * g, 0.0, 0.8));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.046, 0.042), clamp((streak * 0.4 + soot * 0.5) * skDirt * g, 0.0, 0.7));
}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ // thin steel sheet is never quite flat: it dips between the frames, so reflections waver
  float e = 0.05; vec2 p = vSkP.xy * vec2(1.35, 1.1) + 7.0; float a = sn(p), bx2 = sn(p + vec2(e, 0.0)) - a, by2 = sn(p + vec2(0.0, e)) - a;
  normal = normalize(normal + (vSkX * bx2 + vSkYv * by2) * skWob * 0.5 * (1.0 - skGlass)); }`)
      .replace('#include <emissivemap_fragment>', `{ vec3 lamp = totalEmissiveRadiance; totalEmissiveRadiance = vec3(0.0);
  if (skRoom < 0.5) totalEmissiveRadiance = lamp * texture2D(emissiveMap, vEmissiveMapUv).rgb;
  else if (skGlass > 0.01) {
    float s = sign(vSkP.z), sy = 1.0, y0 = 0.0, wide = fwidth(vSkP.x); if (skDD > 0.5) { if (skY > 2.08) { sy = 0.7; y0 = 2.05 - 2.18 * 0.7; } else { sy = 1.1; y0 = 2.05 - 1.2 * 1.1; } }
    vec3 dv = vSkP - vSkC, q = vec3(vSkP.x + s * 50.0, skY * sy + y0, 0.0), d = normalize(vec3(dv.x, dv.y * sy, max(0.02, -s * dv.z)));
    float late = step(22.0, skHour) + step(skHour, 5.5), sleeps = step(1.5, skRoom) * step(skRoom, 3.5); late *= sleeps;
    vec4 rm = mix(room(q, d, skRoom, late), vec4(0.34, 0.31, 0.27, 0.15), smoothstep(0.05, 0.22, wide));
    float bay = floor(q.x / 1.85), on = late > 0.5 ? step(0.86, sh1(bay + 5.0)) : step(0.04, sh1(bay + 5.0));
    vec3 lit = mix(vec3(0.03, 0.045, 0.085), skRoom < 2.5 && skRoom > 1.5 ? vec3(1.0, 0.82, 0.58) : vec3(0.93, 1.0, 0.98), on);          // dim blue night lamps when the main lights are off
    vec3 inside = rm.rgb * (lit * lamp.r * 0.95 * (1.0 - rm.a) + skDay * (0.3 + rm.a * 1.1));
    float tint = skRoom < 1.5 || (skRoom > 1.5 && skRoom < 2.5) ? 0.75 : 1.0;                                                          // AC glass is tinted
    totalEmissiveRadiance = inside * tint * skGlass; diffuseColor.rgb *= 1.0 - 0.93 * skGlass;
  } }`);
  };
  mat.customProgramCacheKey = () => 'skin2';
  return mat;
}

// Wheels: vertices carry their axle (x, y), and the whole train shares one angle
export function wheelMaterial(base) {
  const m = base.clone(), spin = { value: 0 }; m.userData.spin = spin;
  m.onBeforeCompile = sh => { sh.uniforms.spin = spin;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 axle; uniform float spin; varying vec3 vWh;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nfloat cs = cos(spin), ss = sin(spin); objectNormal.xy = mat2(cs, -ss, ss, cs) * objectNormal.xy;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n{ vec2 r = position.xy - axle; vWh = vec3(r, position.z); transformed.xy = axle + mat2(cs, -ss, ss, cs) * r; }');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWh;')
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
float wr = length(vWh.xy), wa = atan(vWh.y, vWh.x), web = smoothstep(0.42, 0.40, wr);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.075, 0.045) * (0.85 + 0.12 * sin(wa * 3.0 + 1.0) + 0.1 * sin(wr * 90.0) + 0.06 * fract(sin(floor(wa * 40.0) * 91.7 + floor(wr * 90.0) * 13.1) * 437.5)), web * step(0.5, abs(vWh.z)));
float mark = step(abs(mod(wa, 1.5708) - 0.785) * wr, 0.016) * step(0.36, wr) * step(wr, 0.475) * step(0.8, abs(vWh.z)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.85, 0.83, 0.72), mark);
roughnessFactor = mix(roughnessFactor, 0.85, max(web, mark));`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.1, max(web, mark));'); };
  m.customProgramCacheKey = () => 'wheel1';
  return m;
}

// Window light thrown on the ballast beside the train at night: soft slanted patches, one per window
let SPILL = null;
export function spill() {
  if (SPILL) return SPILL;
  const c = document.createElement('canvas'); c.width = 1024; c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 128); g.filter = 'blur(7px)'; g.globalCompositeOperation = 'lighter';
  for (let x = 110; x < 920; x += 64) { const gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, 'rgba(255,232,190,.15)'); gr.addColorStop(0.3, 'rgba(255,232,190,.75)'); gr.addColorStop(0.95, 'rgba(255,232,190,0)'); g.fillStyle = gr; g.beginPath(); g.moveTo(x + 6, 0); g.lineTo(x + 46, 0); g.lineTo(x + 60, 128); g.lineTo(x - 8, 128); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const quad = s => new THREE.PlaneGeometry(1, 4.2).rotateX(-Math.PI / 2).rotateY(s < 0 ? Math.PI : 0).translate(0, 0.02, 0);
  const a = quad(-1).translate(0, 0, -3.75), b = quad(1).translate(0, 0, 3.75);
  const mat = () => new THREE.MeshBasicMaterial({ map: t, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0 });
  SPILL = { a, b, mat: mat(), sleep: mat() };       // sleeping coaches go dark after 22:00, and so does the ballast beside them
  return SPILL;
}

export function setSpill(night) { const s = spill(), h = skinU.hour.value; s.mat.opacity = night * 0.38; s.sleep.opacity = night * (h >= 22 || h < 5.5 ? 0.03 : 0.38); }

// ---------- lettering ----------
const HI = { NDLS: 'नई दिल्ली', DLI: 'दिल्ली', NZM: 'हज़रत निज़ामुद्दीन', ANVT: 'आनंद विहार', DEE: 'दिल्ली सराय रोहिल्ला', CSMT: 'मुंबई सीएसएमटी', MMCT: 'मुंबई सेंट्रल', BDTS: 'बांद्रा टर्मिनस', LTT: 'लोकमान्य तिलक ट.', PUNE: 'पुणे', HWH: 'हावड़ा', SDAH: 'सियालदह', KOAA: 'कोलकाता', PNBE: 'पटना', LKO: 'लखनऊ', LJN: 'लखनऊ',
  BSB: 'वाराणसी', BNRS: 'बनारस', PRYJ: 'प्रयागराज', CNB: 'कानपुर सेंट्रल', GKP: 'गोरखपुर', JP: 'जयपुर', JU: 'जोधपुर', AII: 'अजमेर', KOTA: 'कोटा', UDZ: 'उदयपुर सिटी', BKN: 'बीकानेर', ADI: 'अहमदाबाद', ST: 'सूरत', BRC: 'वडोदरा', RKMP: 'रानी कमलापति', BPL: 'भोपाल', INDB: 'इंदौर', JBP: 'जबलपुर', NGP: 'नागपुर', R: 'रायपुर', BSP: 'बिलासपुर', DURG: 'दुर्ग', VGLJ: 'वी. लक्ष्मीबाई झांसी', GWL: 'ग्वालियर', AGC: 'आगरा कैंट', ASR: 'अमृतसर', CDG: 'चंडीगढ़', UMB: 'अंबाला कैंट', KLK: 'कालका', SML: 'शिमला', DDN: 'देहरादून', HW: 'हरिद्वार', JAT: 'जम्मू तवी', SVDK: 'श्री माता वैष्णो देवी कटरा', FZR: 'फिरोज़पुर',
  RNC: 'रांची', TATA: 'टाटानगर', DHN: 'धनबाद', GAYA: 'गया', DBG: 'दरभंगा', MFP: 'मुजफ्फरपुर', RXL: 'रक्सौल', BGP: 'भागलपुर', GHY: 'गुवाहाटी', PURI: 'पुरी', BBS: 'भुवनेश्वर', VSKP: 'विशाखापट्टनम', BZA: 'विजयवाड़ा', HYB: 'हैदराबाद', SC: 'सिकंदराबाद', MAS: 'चेन्नई सेंट्रल', MS: 'चेन्नई एग्मोर', SBC: 'बेंगलूरु', TVC: 'तिरुवनंतपुरम', ERS: 'एर्णाकुलम', MAO: 'मडगांव', TPTY: 'तिरुपति', MDU: 'मदुरै', CAPE: 'कन्याकुमारी', RMM: 'रामेश्वरम' };
const NAMES = [[/^H\d/, 'वातानुकूलित प्रथम श्रेणी', 'FIRST AC'], [/^A\d/, 'वातानुकूलित 2 टियर', 'AC 2 TIER'], [/^(B|G)\d/, 'वातानुकूलित 3 टियर', 'AC 3 TIER'], [/^E\d/, 'एक्जीक्यूटिव कुर्सी यान', 'EXECUTIVE CHAIR CAR'], [/^(C\d|DTC)/, 'वातानुकूलित कुर्सी यान', 'AC CHAIR CAR'], [/^D\d/, 'कुर्सी यान', 'CHAIR CAR'], [/^S\d/, 'शयनयान', 'SLEEPER'],
  [/^GS/, 'सामान्य', 'GENERAL'], [/^PC/, 'रसोई यान', 'PANTRY CAR'], [/^EOG/, 'पावर कार', 'POWER CAR'], [/^SLR/, 'सामान / गार्ड', 'LUGGAGE · GUARD'], [/^VP/, 'पार्सल यान', 'PARCEL VAN'], [/^(DMC|MC|DPC)/, 'मोटर कोच', 'MOTOR COACH'], [/^TC/, 'द्वितीय श्रेणी', 'SECOND CLASS']];
const TYPE = { H: 'LWFAC', A: 'LWACCW', B: 'LWACCN', E: 'LWFCZAC', C: 'LWSCZAC', S: 'LWSCN', G: 'LWS', P: 'LWCBAC', D: 'LWSCZ' };
const TYPE_ICF = { H: 'WGFAC', A: 'WGACCW', B: 'WGACCN', C: 'WGSCZAC', D: 'WGSCZ', S: 'WGSCN', P: 'WGCB', V: 'VPU' };
const typeOf = (l, icf) => /^GS/.test(l) ? (icf ? 'GS' : 'LWS') : /^SLR/.test(l) ? (icf ? 'GSLR' : 'LSLRD') : /^EOG/.test(l) ? 'LWLRRM' : /^G\d/.test(l) ? 'WGACCN' : /^DTC|C$/.test(l) ? l : (icf ? TYPE_ICF : TYPE)[l[0]] || l;
const HF = '"Nirmala UI", "Mangal", "Segoe UI", sans-serif';
export const boardName = s => s.name.replace(/\s*\(.*\)/, '').replace(/\b(Junction|Jn|Terminus|Terminal)\b\.?/g, '').replace(/Puratchi.*Central/, 'Chennai Central').replace(/\s+/g, ' ').trim().toUpperCase();

// One sheet of lettering for a train; cell(name) gives the uv box. info: { no, name, from:{code,name}, to:{code,name} }
export function lettering(labels, info, ink, icf = false) {
  const W = 2048, H = 1024, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), at = new Map(); let x = 0, y = 0, rowH = 0;
  const cell = (key, w, h, draw) => { if (at.has(key)) return; if (x + w > W) { x = 0; y += rowH + 4; rowH = 0; } if (y + h > H) return; g.save(); g.translate(x, y); g.beginPath(); g.rect(0, 0, w, h); g.clip(); draw(w, h); g.restore();
    at.set(key, { u0: (x + 1) / W, u1: (x + w - 1) / W, v0: 1 - (y + h - 1) / H, v1: 1 - (y + 1) / H, a: w / h }); x += w + 4; rowH = Math.max(rowH, h); };
  const fit = (s, px, w, font) => { do { g.font = font(px); } while (g.measureText(s).width > w && --px > 8); }, mid = (s, X, Y) => { g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, X, Y); };
  if (info) { const A = boardName(info.from), B = boardName(info.to), a = HI[info.from.code], b = HI[info.to.code];
    // enamel route board, black on yellow: number and name above, the two ends below in Hindi and English
    cell('board', 900, 150, (w, h) => { g.fillStyle = '#16150f'; g.fillRect(0, 0, w, h); g.fillStyle = '#f3c51d'; g.fillRect(5, 5, w - 10, h - 10); g.fillStyle = '#15130c'; g.textBaseline = 'middle';
      fit(info.no, 56, 200, p => `800 ${p}px "Segoe UI", sans-serif`); mid(info.no, 112, h / 2); g.fillRect(212, 14, 4, h - 28);
      const hi = a && b ? `${a} – ${b}` : null, en = `${A} – ${B}`; if (hi) { fit(hi, 52, w - 250, p => `700 ${p}px ${HF}`); mid(hi, 212 + (w - 212) / 2, 50); fit(en, 44, w - 250, p => `700 ${p}px "Segoe UI", sans-serif`); mid(en, 212 + (w - 212) / 2, 108); } else { fit(en, 62, w - 250, p => `700 ${p}px "Segoe UI", sans-serif`); mid(en, 212 + (w - 212) / 2, h / 2); } });
    cell('led', 520, 64, (w, h) => { g.fillStyle = '#060606'; g.fillRect(0, 0, w, h); g.fillStyle = '#ff9a1f'; const s = `${info.no}  ${A} → ${B}`; fit(s, 40, w - 24, p => `700 ${p}px Consolas, monospace`); mid(s, w / 2, h / 2); g.fillStyle = '#060606'; for (let i = 0; i < w; i += 4) g.fillRect(i, 0, 1, h); for (let i = 0; i < h; i += 4) g.fillRect(0, i, w, 1); }); }
  cell('LV', 128, 128, (w, h) => { g.fillStyle = '#c4161c'; g.fillRect(0, 0, w, h); g.strokeStyle = '#fff'; g.lineWidth = 8; g.strokeRect(8, 8, w - 16, h - 16); g.fillStyle = '#fff'; g.font = '800 72px "Segoe UI", sans-serif'; mid('LV', w / 2, h / 2 + 4); });
  cell('X', 240, 240, (w, h) => { g.strokeStyle = '#f3c51d'; g.lineWidth = 26; g.beginPath(); g.moveTo(16, 16); g.lineTo(w - 16, h - 16); g.moveTo(w - 16, 16); g.lineTo(16, h - 16); g.stroke(); });
  cell('stripes', 128, 128, w => { g.fillStyle = '#f3c51d'; for (let i = -1; i < 5; i++) { g.beginPath(); g.moveTo(i * 44, w); g.lineTo(i * 44 + 20, w); g.lineTo(i * 44 + 20 + w, 0); g.lineTo(i * 44 + w, 0); g.fill(); } });
  cell('ir', 620, 60, (w, h) => { g.fillStyle = ink; fit('भारतीय रेल   INDIAN RAILWAYS', 44, w - 10, p => `600 ${p}px ${HF}`); mid('भारतीय रेल   INDIAN RAILWAYS', w / 2, h / 2); });
  for (const l of new Set(labels)) { const n = NAMES.find(([r]) => r.test(l)); if (!n) continue; cell('n' + n[2], 440, 92, (w, h) => { g.fillStyle = ink; fit(n[1], 44, w - 8, p => `700 ${p}px ${HF}`); mid(n[1], w / 2, 28); fit(n[2], 30, w - 8, p => `700 ${p}px "Segoe UI", sans-serif`); mid(n[2], w / 2, 72); }); }
  let seed = 7; for (const ch of info?.no || 'x') seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  labels.forEach((l, i) => { cell('l' + l, 132, 84, (w, h) => { g.fillStyle = '#f7f7f2'; g.beginPath(); g.roundRect(2, 2, w - 4, h - 4, 10); g.fill(); g.fillStyle = '#12203c'; fit(l, 62, w - 14, p => `800 ${p}px "Segoe UI", sans-serif`); mid(l, w / 2, h / 2 + 3); });
    // zone and number: the first two digits are the year built
    seed = (seed * 1664525 + 1013904223) >>> 0; const num = `${8 + seed % 17}`.padStart(2, '0') + String(1000 + (seed >>> 8) % 8999);
    cell('c' + i, 260, 60, (w, h) => { g.fillStyle = ink; const s = `${num}/${typeOf(l, icf)}`; fit(s, 34, w - 6, p => `700 ${p}px "Segoe UI", sans-serif`); mid(s, w / 2, h / 2); }); });
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const paint = new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 0.5, metalness: 0.05 }), glow = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.5, 1.5, 1.5) });
  return { at, tex, paint, glow, name: l => NAMES.find(([r]) => r.test(l))?.[2], dispose() { tex.dispose(); paint.dispose(); glow.dispose(); } };
}
// Quads on the car's sides: list of { key, x, y, h, sides } -> geometry. Text reads left to right on both sides
export function decals(L, list, sideZ) {
  const P = [], N = [], U = [], I = [];
  const quad = (pts, n, c) => { const b = P.length / 3; P.push(...pts.flat()); for (let i = 0; i < 4; i++) N.push(...n); U.push(c.u0, c.v0, c.u1, c.v0, c.u1, c.v1, c.u0, c.v1); I.push(b, b + 1, b + 2, b, b + 2, b + 3); };
  for (const d of list) { const c = L.at.get(d.key); if (!c) continue; const w = d.w || d.h * c.a, y0 = d.y - d.h / 2, y1 = d.y + d.h / 2, off = d.off || 0.012;
    if (d.end) { const x = d.end, z0 = d.z + w / 2, z1 = d.z - w / 2; quad(x > 0 ? [[x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0]] : [[x, y0, z1], [x, y0, z0], [x, y1, z0], [x, y1, z1]], [Math.sign(x), 0, 0], c); continue; }
    for (const s of [1, -1]) { const z = s * (sideZ + off), x = d.x * (d.mirror ? s : 1); quad([[x - s * w / 2, y0, z], [x + s * w / 2, y0, z], [x + s * w / 2, y1, z], [x - s * w / 2, y1, z]], [0, 0, s], c); } }
  if (!P.length) return null; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); return g;
}
