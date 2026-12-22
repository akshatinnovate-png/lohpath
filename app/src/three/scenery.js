// Scenery that gives the flat plains depth and scale: trees by species (round neem/mango crowns, tall eucalyptus,
// palms), tree lines along the railway boundary, trackside shrubs, and a town of houses behind every station.
// Everything is instanced; placement is deterministic for a place, so the same spot always looks the same.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng } from './geo.js';

// A lumpy crown: a few overlapping puffs, smooth-shaded, darker underneath (fake occlusion in vertex colour)
function crownGeo(seed, puffs, stretch = 1, detail = 1) {
  const r = rng(seed), parts = [];
  for (let k = 0; k < puffs; k++) {
    // jitter as a function of position so shared corners move together and the crown stays smooth
    const ico = new THREE.IcosahedronGeometry(0.55 + r() * 0.25, detail); ico.deleteAttribute('normal'); ico.deleteAttribute('uv');
    const g = mergeVertices(ico), p = g.attributes.position, ph = r() * 50;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = 1 + 0.09 * Math.sin(x * 9 + ph) * Math.sin(y * 8 + ph * 0.7) + 0.06 * Math.sin(z * 13 + x * 5 + ph); p.setXYZ(i, x * n, y * n, z * n); }
    const a = (k / puffs) * 6.283 + r(), d = k ? 0.35 + r() * 0.2 : 0; g.translate(Math.cos(a) * d, (k ? (r() - 0.3) * 0.4 : 0.15) * stretch, Math.sin(a) * d);
    parts.push(g);
  }
  const g = mergeGeometries(parts); g.scale(1, stretch, 1); g.computeVertexNormals();
  const p = g.attributes.position, c = new Float32Array(p.count * 3); let lo = 1e9, hi = -1e9;
  for (let i = 0; i < p.count; i++) { lo = Math.min(lo, p.getY(i)); hi = Math.max(hi, p.getY(i)); }
  for (let i = 0; i < p.count; i++) { const h = (p.getY(i) - lo) / (hi - lo), v = (0.42 + 0.58 * Math.pow(h, 0.8)) * (0.84 + 0.32 * r()); c.set([v, v * (0.97 + 0.06 * r()), v], 3 * i); } // darker underneath, leafy speckle
  g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.translate(0, -lo, 0); g.scale(1, 1 / (hi - lo), 1); // base at 0, height 1
  return g;
}
function palmGeo() {
  const parts = [];
  for (let k = 0; k < 9; k++) { const f = new THREE.ConeGeometry(0.09, 1, 4, 1, true); f.translate(0, 0.5, 0); f.rotateZ(-1.25 - (k % 3) * 0.12); f.rotateY(k * 0.698); f.translate(0, 0.92, 0); parts.push(f.toNonIndexed()); }
  const g = mergeGeometries(parts); g.computeVertexNormals();
  const c = new Float32Array(g.attributes.position.count * 3).fill(0.85); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g;
}

// Pick ground cover from the satellite colour under a point: 'green' vegetation, 'soil', 'water', 'built'
export function sampler(sat, frame) {
  if (!sat?.real) return () => 'soil';
  const W = sat.canvas.width, H = sat.canvas.height, pix = sat.g.getImageData(0, 0, W, H).data;
  return (x, z) => { const [u, v] = sat.uv(frame.lon(x), frame.lat(z)), px = Math.min(W - 1, Math.max(0, Math.floor(u * W))), py = Math.min(H - 1, Math.max(0, Math.floor((1 - v) * H))), q = 4 * (py * W + px);
    const R = pix[q], G = pix[q + 1], B = pix[q + 2], s = R + G + B;
    if (B > R * 1.08 && B > G * 0.95 && s < 330) return 'water';
    if (G > R * 1.02 && G > B * 1.08 && s < 360) return 'green';
    if (s > 470 && Math.abs(R - B) < 40) return 'built';
    return 'soil'; };
}

export function buildScenery({ frame, field, height, sat, sites = [], R, paths = [] }) {
  const grp = new THREE.Group(), r = rng((Math.round(frame.lon0 * 997) * 31) ^ Math.round(frame.lat0 * 991)), cover = sampler(sat, frame);
  const nearStation = (x, z, d) => sites.some(s => Math.abs(s.x - x) < d && Math.abs(s.z - z) < d);
  const clearOfTrack = (x, z, d) => !field.nearest(x, z, d);
  const inside = (x, z) => Math.abs(x) < R - 40 && Math.abs(z) < R - 40;

  // ---- trees ----
  const species = [
    { geo: crownGeo(11, 5), far: crownGeo(11, 1, 1, 1), hue: [0.24, 0.3], sat: [0.35, 0.5], lit: [0.16, 0.24], h: [6, 13], w: [0.6, 0.85], trunk: 0.32, list: [] },   // neem / mango
    { geo: crownGeo(23, 4, 1.4), far: crownGeo(23, 1, 1.4, 1), hue: [0.2, 0.26], sat: [0.25, 0.38], lit: [0.2, 0.28], h: [12, 22], w: [0.3, 0.42], trunk: 0.45, list: [] }, // eucalyptus
    { geo: crownGeo(37, 6), far: crownGeo(37, 1, 1, 1), hue: [0.26, 0.33], sat: [0.4, 0.55], lit: [0.12, 0.18], h: [10, 18], w: [0.75, 0.98], trunk: 0.3, list: [] },   // banyan / peepal, wide and dark
    { geo: palmGeo(), hue: [0.22, 0.26], sat: [0.45, 0.6], lit: [0.2, 0.26], h: [7, 13], w: [0.45, 0.6], trunk: 0.85, palm: true, list: [] },
  ];
  const pickSpecies = () => { const u = r(); return u < 0.55 ? 0 : u < 0.78 ? 1 : u < 0.9 ? 2 : 3; };
  const addTree = (x, z, sp = pickSpecies()) => {
    if (!inside(x, z)) return; const S = species[sp], h = S.h[0] + r() * (S.h[1] - S.h[0]), w = h * (S.w[0] + r() * (S.w[1] - S.w[0]));
    S.list.push({ x, z, y: height(x, z), h, w, rot: r() * 6.283, c: new THREE.Color().setHSL(S.hue[0] + r() * (S.hue[1] - S.hue[0]), S.sat[0] + r() * (S.sat[1] - S.sat[0]), S.lit[0] + r() * (S.lit[1] - S.lit[0])) });
  };
  // scattered trees, denser where the imagery is green, groves in clumps
  for (let k = 0; k < 26000; k++) {
    const x = (r() * 2 - 1) * R, z = (r() * 2 - 1) * R, c = cover(x, z);
    if (c === 'water' || c === 'built' || (c === 'soil' && r() > 0.12) || !clearOfTrack(x, z, 14) || nearStation(x, z, 140)) continue;
    const sp = pickSpecies(), n = c === 'green' && r() < 0.35 ? 2 + Math.floor(r() * 5) : 1;
    for (let j = 0; j < n; j++) { const a = r() * 6.283, d = j ? 6 + r() * 14 : 0, tx = x + Math.cos(a) * d, tz = z + Math.sin(a) * d; if (clearOfTrack(tx, tz, 12)) addTree(tx, tz, j ? sp : pickSpecies()); }
  }
  // tree lines along the railway boundary (both sides, 18-35 m out) and shrubs on the cess
  const shrubs = [];
  // walk along every track, dropping points either side
  const along = []; for (const p of paths) for (let k = 0; k < p.n; k += 2) along.push([p.x[k], p.z[k], p.x[Math.min(p.n - 1, k + 1)] - p.x[Math.max(0, k - 1)], p.z[Math.min(p.n - 1, k + 1)] - p.z[Math.max(0, k - 1)]]);
  for (let k = 0; k < Math.min(30000, along.length * 3); k++) {
    const [px, pz, dx, dz] = along[Math.floor(r() * along.length)], l = Math.hypot(dx, dz) || 1, off = (r() < 0.5 ? -1 : 1) * (5 + r() * 34);
    const x = px - dz / l * off, z = pz + dx / l * off, t = field.nearest(x, z, 40); if (!t || t.kind !== 0 || nearStation(x, z, 220)) continue;
    const d = t.d; if (cover(x, z) === 'water' || r() < 0.4) continue;
    if (d > 18 && d < 36 && r() < 0.5) addTree(x, z, r() < 0.5 ? 1 : 0);
    else if (d > 6.5 && d < 30 && inside(x, z)) shrubs.push({ x, z, y: height(x, z), s: 0.8 + r() * 1.8, c: new THREE.Color().setHSL(0.2 + r() * 0.08, 0.3 + r() * 0.2, 0.14 + r() * 0.12) });
  }
  const o = new THREE.Object3D();
  const leaf = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
  // leaf clusters: world-space value noise darkens gaps between clumps and bends the normal, so a crown reads as foliage
  leaf.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLeafW;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvLeafW = (modelMatrix * (instanceMatrix * vec4(transformed, 1.0))).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vLeafW;
float lh(vec3 p) { return fract(sin(dot(p, vec3(17.1, 113.3, 71.7))) * 43758.5453); }
float ln(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(lh(i), lh(i + vec3(1,0,0)), f.x), mix(lh(i + vec3(0,1,0)), lh(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(lh(i + vec3(0,0,1)), lh(i + vec3(1,0,1)), f.x), mix(lh(i + vec3(0,1,1)), lh(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float leafN = ln(vLeafW * 1.7) * 0.6 + ln(vLeafW * 4.3) * 0.4;
diffuseColor.rgb *= 0.55 + 0.75 * smoothstep(0.25, 0.8, leafN);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ float n0 = ln(vLeafW * 1.7); normal = normalize(normal + 0.9 * vec3(dFdx(n0), dFdy(n0), 0.0) * 12.0); }`);
  };
  const bark = new THREE.MeshStandardMaterial({ color: 0x5a4636, roughness: 1 }), trunkGeo = new THREE.CylinderGeometry(0.07, 0.13, 1, 6).translate(0, 0.5, 0);
  // level of detail: full crowns (a few hundred triangles) within NEAR of the centre, one puff beyond, and only near trees cast shadows
  const NEAR = 850, palmMat = leaf.clone(); palmMat.side = THREE.DoubleSide; palmMat.onBeforeCompile = leaf.onBeforeCompile;
  for (const S0 of species) for (const near of [true, false]) {
    const list = S0.list.filter(t => (Math.hypot(t.x, t.z) < NEAR) === near); if (!list.length) continue;
    const S = { ...S0, list }, cm = new THREE.InstancedMesh(near || S.palm ? S.geo : S.far, S.palm ? palmMat : leaf, list.length), tm = new THREE.InstancedMesh(trunkGeo, bark, list.length);
    S.list.forEach((t, i) => {
      const ch = S.palm ? t.h * 0.25 : t.h * (1 - S.trunk);
      o.position.set(t.x, t.y + t.h * S.trunk - (S.palm ? 0 : ch * 0.08), t.z); o.rotation.set(0, t.rot, 0); o.scale.set(t.w, S.palm ? t.h * 0.35 : ch, t.w); o.updateMatrix(); cm.setMatrixAt(i, o.matrix); cm.setColorAt(i, t.c);
      o.position.set(t.x, t.y - 0.3, t.z); o.scale.set(S.palm ? 2.2 : 1.6 + t.w * 0.08, t.h * S.trunk + 0.6 + (S.palm ? 0.4 : 0), S.palm ? 2.2 : 1.6 + t.w * 0.08); o.updateMatrix(); tm.setMatrixAt(i, o.matrix);
    });
    cm.castShadow = tm.castShadow = near; cm.receiveShadow = true; grp.add(cm, tm);
  }
  if (shrubs.length) {
    const sm = new THREE.InstancedMesh(crownGeo(51, 3), leaf, shrubs.length);
    shrubs.forEach((b, i) => { o.position.set(b.x, b.y - 0.2, b.z); o.rotation.set(0, r() * 6.283, 0); o.scale.set(b.s * 1.3, b.s, b.s * 1.3); o.updateMatrix(); sm.setMatrixAt(i, o.matrix); sm.setColorAt(i, b.c); });
    sm.castShadow = sm.receiveShadow = true; grp.add(sm);
  }

  // ---- station towns: houses on the station side, along lanes running away from the line ----
  const houses = [], tanks = [];
  const paints = [0xe8d9b8, 0xf1e6cf, 0xe7c48f, 0xd9a6a0, 0xb9d3de, 0xcfe0c3, 0xf2f2ee, 0xa65a45, 0x9c9a94, 0xe0b8d0, 0xc9b28c];
  for (const s of sites) {
    const n = Math.min(520, Math.round((s.big ? 160 : 40) + Math.sqrt(s.weekly || 0) * (s.big ? 9 : 4)));
    for (let k = 0, tries = 0; k < n && tries < n * 12; tries++) {
      // distance behind the station (along the side normal) and along the line, denser close in
      const back = 32 + Math.pow(r(), 2.2) * (s.big ? 850 : 380), along = (r() * 2 - 1) * (s.big ? 700 : 300) * (0.35 + back / 900);
      const lane = Math.round(along / 22) * 22 + (r() - 0.5) * 5;                      // houses in rows along lanes
      const x = s.x + s.nx * back + s.ux * lane, z = s.z + s.nz * back + s.uz * lane;
      if (!inside(x, z) || !clearOfTrack(x, z, 22) || cover(x, z) === 'water') continue;
      const w = 6 + r() * 7, d = 7 + r() * 8, fl = r() < 0.55 ? 1 : r() < 0.8 ? 2 : 3 + Math.floor(r() * 2), h = fl * 3.1 + 0.6, y = height(x, z);
      houses.push({ x, z, y, w, d, h, rot: Math.atan2(-s.uz, s.ux) + (r() < 0.85 ? 0 : 0.5 * (r() - 0.5)), c: new THREE.Color(paints[Math.floor(r() * paints.length)]).offsetHSL(0, (r() - 0.5) * 0.05, (r() - 0.5) * 0.06) });
      if (r() < 0.35) tanks.push({ x: x + (r() - 0.5) * w * 0.5, z: z + (r() - 0.5) * d * 0.5, y: y + h, c: r() < 0.7 ? 0x1f1f1f : 0xe8e8e8 });
      k++;
    }
  }
  if (houses.length) {
    // box with a parapet lip, windows painted darker via a simple texture
    const body = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), lip = new THREE.BoxGeometry(1.04, 0.08, 1.04).translate(0, 1.0, 0);
    const geo = mergeGeometries([body, lip]);
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 64; const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#4b4f57'; for (let yy = 0; yy < 2; yy++) for (let xx = 0; xx < 3; xx++) g.fillRect(6 + xx * 20, 10 + yy * 30, 10, 13); g.fillStyle = '#d8d2c4'; g.fillRect(0, 60, 64, 4);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    // emissive map: the same windows, lit warm at night; about half the houses have their lights on
    const ev = document.createElement('canvas'); ev.width = ev.height = 64; const eg = ev.getContext('2d'); eg.fillStyle = '#000'; eg.fillRect(0, 0, 64, 64);
    eg.fillStyle = '#fff'; for (let yy = 0; yy < 2; yy++) for (let xx = 0; xx < 3; xx++) eg.fillRect(6 + xx * 20, 10 + yy * 30, 10, 13);
    const etex = new THREE.CanvasTexture(ev); etex.wrapS = etex.wrapT = THREE.RepeatWrapping;
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, emissiveMap: etex, emissive: 0xffb866, emissiveIntensity: 0 });
    grp.userData.setNight = k => { mat.emissiveIntensity = k * 1.5; };
    // tile windows by world size: scale UVs in the shader by instance scale
    mat.onBeforeCompile = sh => { sh.vertexShader = sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_INSTANCING\nvec3 isc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));\nvMapUv *= (abs(normal.x) > 0.5 ? vec2(isc.z, isc.y) : abs(normal.z) > 0.5 ? vec2(isc.x, isc.y) : vec2(0.0)) / vec2(6.5, 3.1);\nvEmissiveMapUv = vMapUv;\nvLit = step(0.45, fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453));\n#endif')
      .replace('#include <common>', '#include <common>\nvarying float vLit;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLit;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vLit;'); };
    const hm = new THREE.InstancedMesh(geo, mat, houses.length);
    houses.forEach((h, i) => { o.position.set(h.x, h.y - 0.4, h.z); o.rotation.set(0, h.rot, 0); o.scale.set(h.w, h.h + 0.4, h.d); o.updateMatrix(); hm.setMatrixAt(i, o.matrix); hm.setColorAt(i, h.c); });
    hm.castShadow = hm.receiveShadow = true; grp.add(hm);
  }
  if (tanks.length) {
    const tm = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.7, 0.7, 1.3, 10).translate(0, 0.65, 0), new THREE.MeshStandardMaterial({ roughness: 0.6 }), tanks.length);
    tanks.forEach((t, i) => { o.position.set(t.x, t.y, t.z); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); o.updateMatrix(); tm.setMatrixAt(i, o.matrix); tm.setColorAt(i, new THREE.Color(t.c)); });
    tm.castShadow = true; grp.add(tm);
  }
  grp.userData.counts = { trees: species.reduce((a, s) => a + s.list.length, 0), shrubs: shrubs.length, houses: houses.length };
  return grp;
}
