// Weather and season for the 3D view, worked out from the place and the date.
// India's weather follows the calendar closely, so the view shows what is typical there and then:
//  - radiation fog over the Indo-Gangetic plain on winter nights and mornings (late December to January is the worst)
//  - the south-west monsoon arriving in Kerala around 1 June, covering the country by early July and withdrawing from
//    mid-September; heaviest on the west coast and in the north-east, lightest over the Thar; afternoon storms inland
//  - the north-east monsoon on the Tamil Nadu coast in October to December, pre-monsoon storms in the east in April-May
//  - dust haze over Rajasthan and the north-west on summer days, and winter haze over the northern plains
// Each place and hour gets a fixed roll of the dice, so everyone sees the same weather at the same place and time.
// It is typical weather, not a live report: the label in the view says so.
import * as THREE from 'three';

const hash = (...a) => { let h = 2166136261; for (const v of a) { h ^= Math.round(v * 1000) | 0; h = Math.imul(h, 16777619); h ^= h >>> 13; } return ((h >>> 0) % 100000) / 100000; };
const clamp01 = v => Math.max(0, Math.min(1, v));
const bump = (x, a, b, c, d) => x <= a || x >= d ? 0 : x < b ? (x - a) / (b - a) : x <= c ? 1 : (d - x) / (d - c); // trapezoid

export function climate(lat, lon, ms) {
  const t = new Date(ms + 5.5 * 3600e3), y0 = Date.UTC(t.getUTCFullYear(), 0, 1), doy = Math.floor((t - y0) / 864e5) + 1, hr = t.getUTCHours() + t.getUTCMinutes() / 60;
  const day = Math.floor((ms + 5.5 * 3600e3) / 864e5), block = Math.floor(hr / 3), cell = [Math.floor(lat / 2), Math.floor(lon / 2)];
  const igp = lat >= 23.8 && lat <= 31.8 && lon >= 73.5 && lon <= 89.5, thar = lon < 76.5 && lat > 23.5 && lat < 30.8, ne = lon > 88.5 && lat > 21.8,
    westCoast = (lon < 75.2 && lat > 12 && lat < 21.5) || (lon < 77.2 && lat <= 12), tnCoast = lat < 14.6 && lon > 78.6, north = lat > 22;
  const out = { fog: 0, rain: 0, dust: 0, haze: 0, cloud: 0.08 + 0.12 * hash(day, block, ...cell), storm: false, season: 'dry' };
  // fog: season peaks around 1 January (days from 28 Dec), and in the hours before and after dawn
  const dw = Math.min(Math.abs(doy - 362), Math.abs(doy + 3)), winter = clamp01(1 - dw / 38);
  const night = hr >= 21 ? (hr - 21) / 6 : hr < 10 ? (hr < 3 ? 0.5 + hr / 6 : hr <= 8 ? 1 : (10 - hr) / 2) : 0;
  if (winter > 0 && north) { const dense = hash(day, ...cell, 7) < (igp ? 0.72 : 0.35), k = igp ? 1 : 0.45;
    out.fog = clamp01(winter * Math.min(1, night * 1.4) * k * (dense ? 0.75 + 0.25 * hash(day, 3, ...cell) : 0.25)); }
  // the south-west monsoon: onset and withdrawal advance with latitude (day of year)
  const onset = 152 + Math.max(0, lat - 8.5) * 1.85 + (lon < 74 && lat > 22 ? 5 : 0) - (ne ? 8 : 0), withdraw = 262 + Math.max(0, 30 - lat) * 1.9;
  let p = 0;
  if (doy >= onset && doy <= withdraw) { out.season = 'monsoon';
    const base = westCoast ? 0.55 : ne ? 0.5 : thar ? 0.12 : igp ? 0.3 : 0.34, inland = !westCoast, diurnal = inland ? (hr >= 14 && hr <= 22 ? 1.4 : hr < 9 ? 0.7 : 1) : 1;
    const brk = hash(Math.floor(day / 4), ...cell, 11) < 0.25 ? 0.3 : 1;                            // monsoon breaks of a few days
    p = base * diurnal * brk; out.cloud = Math.max(out.cloud, 0.45 + 0.3 * brk); }
  else if (tnCoast && doy >= 288 && doy <= 355) { p = 0.3; out.season = 'ne-monsoon'; out.cloud = Math.max(out.cloud, 0.45); }
  else if (doy >= 91 && doy < onset && (ne || (lon > 85.5 && lat > 20.5 && lat < 27.5) || (lat < 12.5 && lon < 77.5))) { p = hr >= 14 && hr <= 21 ? 0.12 : 0.03; out.storm = true; out.season = 'pre-monsoon'; }
  else if (winter > 0.3 && lat > 27.5) p = 0.04;                                                      // western disturbances
  if (p > 0 && hash(day, block, ...cell, 5) < p) { out.rain = clamp01(0.25 + 0.75 * hash(day, block, 9, ...cell)); out.cloud = Math.max(out.cloud, 0.75 + 0.25 * out.rain);
    out.storm = out.storm || (out.season === 'monsoon' && out.rain > 0.6 && hash(day, block, 13) < 0.5); }
  // dust: Thar summer days, lighter over the northern plains
  const summer = bump(doy, 95, 115, 165, 182), daytime = bump(hr, 9, 11.5, 17.5, 19.5);
  if (!out.rain && summer && daytime) out.dust = clamp01(summer * daytime * (thar ? (hash(day, ...cell, 17) < 0.6 ? 0.55 + 0.4 * hash(day, 2) : 0.2) : igp ? 0.22 : 0));
  // winter haze over the plains by day
  if (!out.rain && !out.fog && igp && (doy > 305 || doy < 45)) out.haze = 0.3 * bump(hr, 7, 9, 16, 19);
  out.wet = out.rain;
  out.label = describe(out);
  return out;
}

export function describe(w) {
  if (w.fog > 0.55) return 'Dense fog'; if (w.fog > 0.2) return 'Fog'; if (w.fog > 0.05) return 'Mist';
  if (w.rain > 0.7) return w.storm ? 'Thunderstorm' : 'Heavy rain'; if (w.rain > 0.35) return 'Rain'; if (w.rain > 0) return 'Drizzle';
  if (w.dust > 0.45) return 'Dust haze'; if (w.dust > 0.1 || w.haze > 0.1) return 'Haze';
  if (w.cloud > 0.6) return 'Overcast'; if (w.cloud > 0.3) return 'Cloudy'; return 'Clear';
}

// Fixed presets for the weather button
export const PRESETS = {
  clear: { fog: 0, rain: 0, dust: 0, haze: 0, cloud: 0.1, storm: false, wet: 0 },
  fog: { fog: 0.85, rain: 0, dust: 0, haze: 0, cloud: 0.3, storm: false, wet: 0.15 },
  rain: { fog: 0, rain: 0.85, dust: 0, haze: 0, cloud: 0.95, storm: true, wet: 0.85 },
  dust: { fog: 0, rain: 0, dust: 0.8, haze: 0, cloud: 0.2, storm: false, wet: 0 },
};

// ---------- wet surfaces and puddles ----------
// One shared uniform drives every wettable material: darker, glossier surfaces and puddles in low spots on flat ground
export const wetU = { value: 0 };
const NOISE = `
float wh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(wh(i), wh(i + vec2(1, 0)), f.x), mix(wh(i + vec2(0, 1)), wh(i + vec2(1, 1)), f.x), f.y); }`;
export function wettable(mat, { puddles = true, darken = 0.28, pool = 0.58 } = {}) {
  if (mat.userData.wettable) return mat; mat.userData.wettable = true;
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey?.bind(mat);
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r); sh.uniforms.wet = wetU;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWetW;').replace('#include <fog_vertex>', '#include <fog_vertex>\n#ifdef USE_INSTANCING\nvWetW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;\n#else\nvWetW = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#endif');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWetW;\nuniform float wet;${NOISE}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
float pud = ${puddles ? `smoothstep(${pool.toFixed(2)}, ${(pool + 0.1).toFixed(2)}, wn(vWetW.xz * 0.11) * 0.7 + wn(vWetW.xz * 0.6) * 0.3) * smoothstep(0.3, 0.8, wet)` : '0.0'};
float flat_ = smoothstep(0.85, 0.97, abs(normalize(cross(dFdx(vWetW), dFdy(vWetW))).y)); pud *= flat_;
diffuseColor.rgb *= 1.0 - ${darken.toFixed(2)} * wet - 0.3 * pud;
roughnessFactor = mix(roughnessFactor, 0.04, max(pud, wet * 0.45));`);
  };
  mat.customProgramCacheKey = () => (key ? key() : '') + '|wet' + (puddles ? 'p' + pool : '');
  mat.needsUpdate = true; return mat;
}

// ---------- rain ----------
// Streaks in a box that follows the camera; positions wrap in world space so rain doesn't slide with the view
export class Rain {
  constructor(n = 12000) {
    const seed = new Float32Array(n * 2 * 3), end = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { const s = [Math.random(), Math.random(), Math.random()]; seed.set(s, 6 * i); seed.set(s, 6 * i + 3); end[2 * i] = 0; end[2 * i + 1] = 1; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(seed, 3)); g.setAttribute('end', new THREE.BufferAttribute(end, 1));
    this.u = { time: { value: 0 }, center: { value: new THREE.Vector3() }, amount: { value: 0 }, wind: { value: new THREE.Vector2(3, 1) }, light: { value: 1 } };
    this.mesh = new THREE.LineSegments(g, new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false,
      vertexShader: `#include <common>
#include <logdepthbuf_pars_vertex>
attribute float end; uniform float time, amount; uniform vec3 center; uniform vec2 wind; varying float vA;
void main() {
  vec3 B = vec3(110.0, 60.0, 110.0), s = position;
  vec2 xz = center.xz + mod(s.xz * B.xz - center.xz + vec2(wind.x, wind.y) * time, B.xz) - B.xz * 0.5;
  float y = center.y + B.y * 0.5 - mod(s.y * B.y + time * 21.0, B.y);
  vec3 vel = normalize(vec3(wind.x, -21.0, wind.y));
  vec3 p = vec3(xz.x, y, xz.y) - vel * end * (0.7 + 0.5 * s.x);
  vA = step(s.z, amount) * (0.5 + 0.5 * s.y);
  vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`,
      fragmentShader: `#include <common>
#include <logdepthbuf_pars_fragment>
uniform float light; varying float vA;
void main() {
#include <logdepthbuf_fragment>
  if (vA < 0.01) discard; gl_FragColor = vec4(vec3(0.72, 0.78, 0.86) * light, 0.32 * vA); }` }));
    this.mesh.frustumCulled = false; this.mesh.visible = false;
  }
  update(dt, camPos, amount, light) { this.u.time.value += dt; this.u.center.value.copy(camPos); this.u.amount.value = amount; this.u.light.value = light; this.mesh.visible = amount > 0.01; }
}

// ---------- fog and storm light over the sky ----------
// The Sky shader knows nothing of fog, so in thick fog it would stay blue above a white world. This blends the fog
// colour in from the horizon up (all of it in dense fog) and adds the lightning flash.
export const skyU = { fogSky: { value: 0 }, fogSkyCol: { value: new THREE.Color() }, flash: { value: 0 } };
export function fogTheSky(mat) {
  Object.assign(mat.uniforms, skyU);
  mat.fragmentShader = mat.fragmentShader.replace('void main() {', 'uniform float fogSky, flash; uniform vec3 fogSkyCol;\nvoid main() {')
    .replace('gl_FragColor = vec4( texColor, 1.0 );', `{ vec3 dd = normalize( vWorldPosition - cameraPosition );
      float w = fogSky * ( 1.0 - ( 1.0 - fogSky ) * smoothstep( -0.02, 0.5, dd.y ) );
      texColor = mix( texColor, fogSkyCol, w ) + flash * vec3( 0.8, 0.85, 1.0 ) * ( 0.4 + 0.6 * smoothstep( -0.1, 0.4, dd.y ) ); }
      gl_FragColor = vec4( texColor, 1.0 );`);
  mat.needsUpdate = true;
}

// ---------- cloud shadows ----------
// The same slow noise field, projected along the sun onto the ground: patches of shade drift over the fields.
export const cloudU = { cTime: { value: 0 }, cCover: { value: 0 }, cSun: { value: new THREE.Vector3(0, 1, 0) } };
export const CLOUD_SHADOW = `
float cwh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float cwn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(cwh(i), cwh(i + vec2(1, 0)), f.x), mix(cwh(i + vec2(0, 1)), cwh(i + vec2(1, 1)), f.x), f.y); }
float cloudShade(vec3 w) {
  if (cCover < 0.02 || cSun.y < 0.05) return 1.0;
  vec2 p = (w.xz + cSun.xz / cSun.y * (1800.0 - w.y)) / 2600.0 + vec2(0.021, 0.008) * cTime;
  float d = cwn(p) * 0.55 + cwn(p * 2.1 + 7.0) * 0.3 + cwn(p * 4.3 + 3.0) * 0.15;
  float c = smoothstep(1.0 - cCover, 1.0 - cCover + 0.22, d);
  return 1.0 - c * mix(0.55, 0.25, smoothstep(0.6, 1.0, cCover));   // under full overcast the light is already flat
}`;

// ---------- rain shafts ----------
// Grey curtains hanging under distant storm cells, drifting with the wind: you see the rain coming before it arrives.
export class RainShafts {
  constructor(n = 7) {
    this.u = { time: { value: 0 }, amount: { value: 0 }, col: { value: new THREE.Color(0.4, 0.43, 0.47) }, fogCol: { value: new THREE.Color() } };
    const mat = new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: `#include <common>
#include <logdepthbuf_pars_vertex>
varying vec2 vUv; varying float vSeed; attribute float seed;
void main() { vUv = uv; vSeed = seed; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
#include <logdepthbuf_vertex>
}`,
      fragmentShader: `#include <common>
#include <logdepthbuf_pars_fragment>
uniform float time, amount; uniform vec3 col, fogCol; varying vec2 vUv; varying float vSeed;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main() {
#include <logdepthbuf_fragment>
  float x = vUv.x, y = vUv.y;
  float body = n(vec2(x * 3.0 + vSeed * 9.0, y * 0.6 + time * 0.02)) * 0.7 + 0.3;               // denser and thinner columns
  float streak = n(vec2(x * 70.0 + vSeed * 31.0, y * 2.0 + time * 0.9)) * 0.5 + 0.5;            // fine falling texture
  float edge = smoothstep(0.0, 0.35, x) * smoothstep(1.0, 0.65, x) * smoothstep(0.35, 0.7, body + 0.2 * sin(y * 4.0 + vSeed * 6.0));
  float vert = smoothstep(0.0, 0.08, y) * smoothstep(1.0, 0.75, y);
  float a = amount * edge * vert * (0.55 + 0.45 * streak) * 0.55;
  gl_FragColor = vec4(mix(col, fogCol, 0.35), a); }` });
    const g = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), seed = new Float32Array(n).map(() => Math.random());
    g.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 1));
    this.mesh = new THREE.InstancedMesh(g, mat, n); this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 2;
    this.cells = Array.from({ length: n }, () => ({ x: 0, z: 0, w: 0, h: 0, set: false })); this.o = new THREE.Object3D();
  }
  // camera: for placing and facing; amount 0..1 (how stormy the region is); wind: m/s xz; ground(x,z) for the foot
  update(dt, camera, amount, wind, ground, fogCol) {
    this.u.time.value += dt; this.u.amount.value = amount; this.u.fogCol.value.copy(fogCol); this.u.col.value.copy(fogCol).multiplyScalar(0.62);   // a shade darker than the air around it, by day or night
    this.mesh.visible = amount > 0.02; if (!this.mesh.visible) return;
    const c = camera.position;
    this.cells.forEach((s, i) => { const d = Math.hypot(s.x - c.x, s.z - c.z);
      if (!s.set || d > 11000 || d < 1200) { const a = Math.random() * 6.283, r = 2500 + Math.random() * 7000; Object.assign(s, { x: c.x + Math.cos(a) * r, z: c.z + Math.sin(a) * r, w: 900 + Math.random() * 1800, h: 1700 + Math.random() * 500, set: true }); }
      s.x += wind.x * dt * 6; s.z += wind.y * dt * 6;
      this.o.position.set(s.x, ground(s.x, s.z) - 30, s.z); this.o.rotation.set(0, Math.atan2(c.x - s.x, c.z - s.z), 0); this.o.scale.set(s.w, s.h, 1); this.o.updateMatrix(); this.mesh.setMatrixAt(i, this.o.matrix); });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// ---------- lightning ----------
// A forked bolt from the cloud base to the ground a few km away, a double flicker of light over everything, and the
// distance so the thunder can arrive at the speed of sound.
export class Lightning {
  constructor() {
    this.mat = new THREE.LineBasicMaterial({ color: new THREE.Color(6, 6.5, 9), transparent: true, opacity: 1, depthWrite: false, fog: false });
    this.mesh = new THREE.LineSegments(new THREE.BufferGeometry(), this.mat); this.mesh.frustumCulled = false; this.mesh.visible = false;
    this.t = 0; this.next = 4 + Math.random() * 8; this.flash = 0;
  }
  // returns { dist } on a strike (for thunder), else null
  update(dt, camera, storm, ground) {
    this.t += dt; let strike = null;
    if (storm > 0 && this.t > this.next) { this.t = 0; this.next = (5 + Math.random() * 18) / storm;
      const c = camera.position, a = Math.random() * 6.283, r = 1500 + Math.random() * 6000, x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r, gy = ground(x, z), top = gy + 1600;
      const pts = []; const bolt = (x0, y0, z0, len, steps, spread, depth) => { let px = x0, py = y0, pz = z0; const dy = len / steps;
        for (let i = 0; i < steps && py > gy; i++) { const nx = px + (Math.random() - 0.5) * spread, ny = py - dy * (0.6 + Math.random() * 0.8), nz = pz + (Math.random() - 0.5) * spread; pts.push(px, py, pz, nx, Math.max(gy, ny), nz);
          if (depth < 2 && Math.random() < 0.12) bolt(nx, ny, nz, len * 0.35, Math.floor(steps * 0.35), spread * 0.9, depth + 1); px = nx; py = ny; pz = nz; } };
      bolt(x, top, z, top - gy, 34, 90, 0);
      this.mesh.geometry.dispose(); this.mesh.geometry = new THREE.BufferGeometry(); this.mesh.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      this.life = 0; strike = { dist: r }; }
    // flicker: on, off, on brighter, fade
    if (this.life != null) { this.life += dt; const L = this.life, f = L < 0.06 ? 1 : L < 0.11 ? 0.1 : L < 0.2 ? 1.3 : Math.max(0, 1.3 - (L - 0.2) * 5);
      this.flash = f; this.mesh.visible = f > 0.05; this.mat.opacity = Math.min(1, f); if (f <= 0) this.life = null; } else { this.flash = 0; this.mesh.visible = false; }
    return strike;
  }
}
