// The night sky over the 3D view: stars and the Milky Way where they really are for the place and time (they turn with
// sidereal time), the Moon in its real position and phase (lit by the Sun's direction, so the phase and tilt come out
// right), and the glow of nearby cities on the horizon. Faded out by day, cloud and fog.
import * as THREE from 'three';

const RAD = Math.PI / 180;
const days = ms => ms / 864e5 + 2440587.5 - 2451545.0;
// galactic -> equatorial (J2000), the transpose of the standard equatorial -> galactic matrix
const G2E = [[-0.0548755604, -0.8734370902, -0.4838350155], [0.4941094279, -0.4448296300, 0.7469822445], [-0.8676661490, -0.1980763734, 0.4559837762]];
const gauss = r => { let s = 0; for (let i = 0; i < 4; i++) s += r(); return (s - 2) / 0.577; };

// Moon position (low precision, about 0.3°): returns right ascension and declination in radians
export function moonRaDec(ms) {
  const d = days(ms), L = (218.316 + 13.176396 * d) * RAD, M = (134.963 + 13.064993 * d) * RAD, F = (93.272 + 13.229350 * d) * RAD;
  const lam = L + 6.289 * RAD * Math.sin(M), bet = 5.128 * RAD * Math.sin(F), e = 23.439 * RAD;
  return { ra: Math.atan2(Math.sin(lam) * Math.cos(e) - Math.tan(bet) * Math.sin(e), Math.cos(lam)), dec: Math.asin(Math.sin(bet) * Math.cos(e) + Math.cos(bet) * Math.sin(e) * Math.sin(lam)) };
}
// Equatorial frame -> local world (x east, y up, z south) for a place and time, as a 3x3 basis in a Matrix4
export function celestial(ms, lon, lat, out = new THREE.Matrix4()) {
  const d = days(ms), lst = (((18.697374558 + 24.06570982441908 * d) % 24) * 15 + lon) * RAD, la = lat * RAD, c = Math.cos(lst), s = Math.sin(lst);
  const E0 = new THREE.Vector3(0, Math.cos(la), Math.sin(la)), East = new THREE.Vector3(1, 0, 0), P = new THREE.Vector3(0, Math.sin(la), -Math.cos(la));
  // world = [E0 East P] * R(lst) * q,  R = [[c, s, 0], [-s, c, 0], [0, 0, 1]]
  const cx = E0.clone().multiplyScalar(c).addScaledVector(East, -s), cy = E0.clone().multiplyScalar(s).addScaledVector(East, c);
  return out.makeBasis(cx, cy, P);
}
const eq = (ra, dec) => new THREE.Vector3(Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec));

const pointsShader = (extra = '') => ({
  vertexShader: `#include <common>
attribute float size; attribute vec3 tint; uniform float opacity, time; varying vec3 vC; varying float vA;
void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_Position.z = gl_Position.w * 0.99999;
  float tw = 0.85 + 0.15 * sin(time * (2.0 + fract(position.x * 13.7) * 5.0) + position.y);
  gl_PointSize = size * 1.7; vC = tint * 1.9; vA = opacity * ${extra || 'tw'}; }`,
  fragmentShader: `uniform float soft; varying vec3 vC; varying float vA;
void main() { vec2 q = gl_PointCoord - 0.5; float r = length(q) * 2.0; float a = soft > 0.5 ? exp(-r * r * 3.0) : smoothstep(1.0, 0.2, r); if (a * vA < 0.003) discard; gl_FragColor = vec4(vC * a * vA, 1.0); }`,
});

export class NightSky {
  constructor(scene, seed = 9) {
    let s = seed; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    this.group = new THREE.Group(); this.group.matrixAutoUpdate = false; scene.add(this.group);   // no group order: three sorts by group first, which would put the stars under the sky
    // stars: a uniform sky plus extra along the galactic plane, brighter toward the centre in Sagittarius
    const N = 7000, pos = [], size = [], tint = [], R = 30000;
    const push = (v, m) => { pos.push(v.x * R, v.y * R, v.z * R); const b = Math.pow(r(), 6); size.push(1.0 + b * 3.2 * m); const t = r(); tint.push(...(t < 0.15 ? [1, 0.82, 0.65] : t < 0.3 ? [0.75, 0.85, 1] : [1, 0.97, 0.92]).map(c => c * (0.35 + 0.65 * b + 0.25 * r()))); };
    const gal = (l, b) => { const g = [Math.cos(b) * Math.cos(l), Math.cos(b) * Math.sin(l), Math.sin(b)]; return new THREE.Vector3(...G2E.map(row => row[0] * g[0] + row[1] * g[1] + row[2] * g[2])); };
    for (let i = 0; i < N; i++) { if (i < N * 0.6) { const z = r() * 2 - 1, a = r() * 6.283; push(new THREE.Vector3(Math.sqrt(1 - z * z) * Math.cos(a), Math.sqrt(1 - z * z) * Math.sin(a), z), 1); }
      else push(gal(r() * 6.283, gauss(r) * 0.12), 0.8); }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); sg.setAttribute('size', new THREE.Float32BufferAttribute(size, 1)); sg.setAttribute('tint', new THREE.Float32BufferAttribute(tint, 3));
    this.starU = { opacity: { value: 0 }, time: { value: 0 }, soft: { value: 0 } };
    this.stars = new THREE.Points(sg, new THREE.ShaderMaterial({ uniforms: this.starU, ...pointsShader(), blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false }));
    // the Milky Way: thousands of large, faint, soft puffs along the plane, with dark lanes and a bright bulge
    const mp = [], ms = [], mt = [];
    for (let i = 0; i < 9000; i++) { const l = r() * 6.283, w = 0.07 + 0.1 * Math.exp(-(Math.min(l, 6.283 - l) ** 2) * 1.2), b = gauss(r) * w, v = gal(l, b), bulge = Math.exp(-(Math.min(l, 6.283 - l) ** 2) * 2.5) * Math.exp(-b * b * 40);
      const lane = Math.abs(b + 0.01 * Math.sin(l * 9)) < 0.012 && r() < 0.7 ? 0.25 : 1; mp.push(v.x * R, v.y * R, v.z * R); ms.push(30 + r() * 50); const k = (0.05 + 0.13 * bulge + 0.03 * r()) * lane; mt.push(k * 0.95, k * 0.92, k); }
    const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.Float32BufferAttribute(mp, 3)); mg.setAttribute('size', new THREE.Float32BufferAttribute(ms, 1)); mg.setAttribute('tint', new THREE.Float32BufferAttribute(mt, 3));
    this.milkyU = { opacity: { value: 0 }, time: { value: 0 }, soft: { value: 1 } };
    this.milky = new THREE.Points(mg, new THREE.ShaderMaterial({ uniforms: this.milkyU, ...pointsShader('1.0'), blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false }));
    this.stars.renderOrder = this.milky.renderOrder = -999; this.stars.frustumCulled = this.milky.frustumCulled = false; this.group.add(this.milky, this.stars);
    // the Moon: a billboard shaded as a sphere lit from the Sun's direction, with darker maria
    this.moonU = { sun: { value: new THREE.Vector3() }, right: { value: new THREE.Vector3() }, up: { value: new THREE.Vector3() }, back: { value: new THREE.Vector3() }, k: { value: 0 } };
    this.moon = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ uniforms: this.moonU, depthTest: false, depthWrite: false, transparent: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w * 0.99998; }',
      fragmentShader: `uniform vec3 sun, right, up, back; uniform float k; varying vec2 vUv;
float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
void main(){ vec2 q = vUv * 2.0 - 1.0; float rr = dot(q, q); if (rr > 1.0) discard;
  vec3 nrm = normalize(right * q.x + up * q.y + back * sqrt(1.0 - rr));
  float lit = smoothstep(-0.03, 0.08, dot(nrm, sun));
  float maria = n(q * 2.6 + 3.0) * 0.6 + n(q * 6.0) * 0.4; float albedo = 0.72 + 0.28 * smoothstep(0.35, 0.65, maria);
  float limb = 0.75 + 0.25 * sqrt(1.0 - rr);
  vec3 c = vec3(1.0, 0.97, 0.9) * albedo * limb * (lit * 2.4 + 0.035);
  gl_FragColor = vec4(c * k * smoothstep(1.0, 0.96, rr), 1.0); }` }));
    this.moon.renderOrder = -998; this.moon.frustumCulled = false; scene.add(this.moon);
    this.cities = new THREE.Group(); scene.add(this.cities);
    this.M = new THREE.Matrix4(); this.moonDir = new THREE.Vector3(0, 1, 0); this.moonLit = 0;
  }
  // Glows on the horizon toward big stations' towns, nearest and largest brightest
  setCities(list) {
    for (const c of [...this.cities.children]) { this.cities.remove(c); c.material.dispose(); }
    if (!NightSky.glowTex) { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 2, 64, 64, 64);   // fades out before every edge: no hard rim
      gr.addColorStop(0, 'rgba(255,190,120,1)'); gr.addColorStop(0.4, 'rgba(255,150,80,.45)'); gr.addColorStop(1, 'rgba(255,120,60,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); NightSky.glowTex = new THREE.CanvasTexture(c); }
    for (const { x, z, y, size } of list) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: NightSky.glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false, opacity: 0 }));
      sp.position.set(x, y + size * 0.04, z); sp.scale.set(size * 2.4, size * 0.7, 1); sp.userData.k = Math.min(1, size / 9000); this.cities.add(sp); }
  }
  update(ms, lon, lat, camera, sunDir, { night, cloud, fog }) {
    const clear = (1 - cloud) * (1 - cloud) * (1 - fog);   // overcast hides the stars completely
    celestial(ms, lon, lat, this.M); this.group.matrix.copy(this.M).setPosition(camera.position); this.group.matrixWorldNeedsUpdate = true;
    const t = performance.now() / 1000; this.starU.time.value = t;
    const moonWash = 1 - 0.6 * this.moonLit;   // a bright Moon drowns the faint stars and the Milky Way
    this.starU.opacity.value = night * clear * 1.6 * (0.6 + 0.4 * moonWash); this.milkyU.opacity.value = night * night * clear * 0.08 * moonWash * moonWash;   // thousands of overlapping puffs: keep each one very faint
    const { ra, dec } = moonRaDec(ms), md = eq(ra, dec).applyMatrix4(new THREE.Matrix4().extractRotation(this.M)).normalize(); this.moonDir.copy(md);
    const D = 26000, size = D * Math.tan(0.26 * RAD) * 2 * 2.6; this.moon.position.copy(camera.position).addScaledVector(md, D); this.moon.scale.setScalar(size); this.moon.quaternion.copy(camera.quaternion);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion), up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion), back = new THREE.Vector3(0, 0, 1).applyQuaternion(camera.quaternion);
    this.moonU.right.value.copy(right); this.moonU.up.value.copy(up); this.moonU.back.value.copy(back); this.moonU.sun.value.copy(sunDir);
    const above = THREE.MathUtils.smoothstep(md.y, -0.02, 0.04); this.moonU.k.value = above * (1 - cloud * 0.85) * (1 - fog * 0.9) * (0.25 + 0.75 * night);
    this.moon.visible = above > 0;
    this.moonLit = above * (1 - md.dot(sunDir)) / 2;   // illuminated fraction from the Sun-Moon angle
    for (const sp of this.cities.children) sp.material.opacity = night * sp.userData.k * (1 - fog * 0.7) * (0.45 + 0.3 * cloud) * 0.7;
  }
}
