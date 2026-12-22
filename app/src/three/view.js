// The 3D view: one orbit camera around a train, real terrain and imagery, every nearby track, and every nearby train
// on its own line (so oncoming and overtaking trains are visible). Sun, sky and night lighting follow the clock.
import { prettyName } from '../ui.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Frame, tileOf, sun, rng } from './geo.js';
import { Dem, satellite } from './dem.js';
import { TrackPath, resample, profile, TrackField, buildTrack, buildPlatforms } from './track.js';
import { buildTrain, setNight, DETAIL_DIST, beamUniforms } from './trainmodel.js';
import { skinU, setSpill } from './trainskin.js';
import { climate, PRESETS, describe, wetU, wettable, Rain, RainShafts, Lightning, fogTheSky, skyU, cloudU, CLOUD_SHADOW } from './weather.js';
import { NightSky } from './sky.js';
import { TrainFx } from './fx.js';
import { buildLineside } from './lineside.js';
import { Sound } from './audio.js';
import { buildPlatformLife } from './platformlife.js';
import { buildStations } from './stations.js';
import { AOPass, GradePass } from './post.js';
import { buildScenery } from './scenery.js';
import { istParts, fmtTime, IST } from '../sim.js';
import { cls } from '../classes.js';

const R_IN = 2500, GRID = 12.5, R_OUT = 16000, OUTER = 125, RECENTER = 1100, MAX_TRAINS = 16, DEM_Z = 13, SAT_Z = 14;
const $ = s => document.querySelector(s), esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);


// Farm field patchwork on open ground near the camera: parcels in rotated blocks, crop tints, bunds and furrows.
// The 10 m imagery can't show these, and without them a plain has no texture gradient to read distance from.
// The season on the ground: the monsoon turns vegetation lush; in the northern winter some parcels are mustard in flower
const SEASON = `
{
  float veg = smoothstep(0.0, 0.06, diffuseColor.g - diffuseColor.r * 0.92);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.8, 1.12, 0.72), sGreen * (0.35 + 0.65 * veg));
  vec2 mb = floor(vW.xz / vec2(52.0, 75.0)); float mh = fract(sin(dot(mb, vec2(41.3, 289.1))) * 43758.5453);
  float lumM = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)), openM = smoothstep(0.03, 0.07, lumM) * (1.0 - smoothstep(0.3, 0.45, lumM));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.46, 0.38, 0.05) * (0.85 + 0.3 * mh), sMustard * step(0.8, mh) * openM * (1.0 - smoothstep(1500.0, 3500.0, length(vW - cameraPosition))) * 0.8);
}`;
const FIELDS = `
{
  float camD = length(vW - cameraPosition), nearF = 1.0 - smoothstep(1200.0, 3800.0, camD);
  vec2 blk = floor(vW.xz / 330.0); float ang = (fract(sin(dot(blk, vec2(12.9898, 78.233))) * 43758.5) - 0.5) * 1.3;
  vec2 fq = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * vW.xz;
  vec2 sz = vec2(38.0, 64.0) * (0.8 + 0.5 * fract(sin(dot(blk, vec2(3.1, 7.7))) * 9137.0));
  vec2 cell = floor(fq / sz), fr = fract(fq / sz);
  float h = fract(sin(dot(cell + blk * 17.0, vec2(127.1, 311.7))) * 43758.5453);
  vec3 tint = h < 0.28 ? vec3(0.78, 1.12, 0.66) : h < 0.4 ? vec3(1.15, 1.06, 0.62) : h < 0.68 ? vec3(1.02, 0.9, 0.8) : vec3(1.06, 1.02, 0.96);
  float edge = min(min(fr.x, 1.0 - fr.x) * sz.x, min(fr.y, 1.0 - fr.y) * sz.y), bund = 1.0 - smoothstep(0.3, 1.2, edge);
  float lumi = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)), open = smoothstep(0.03, 0.07, lumi) * (1.0 - smoothstep(0.3, 0.45, lumi));
  float k = nearF * open;
  diffuseColor.rgb *= mix(vec3(1.0), tint * (1.0 - 0.22 * bund), k * 0.8);
  float furrow = 0.5 + 0.5 * sin(fq.x * 2.4 + h * 30.0);
  diffuseColor.rgb *= mix(1.0, 0.9 + 0.1 * furrow, k * step(0.4, h) * (1.0 - smoothstep(150.0, 700.0, camD)));
}`;

export class View3D {
  constructor(canvas, ctx) {
    this.canvas = canvas; this.ctx = ctx; this.net = ctx.net; this.pack = ctx.pack; this.dem = new Dem();
    this.models = new Map(); this.world = null; this.building = false; this.focus = null; this.lightMode = 'real'; this.running = false; this.nearby = [];
    this.#indexWays();
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', logarithmicDepthBuffer: true });
    r.setPixelRatio(Math.min(devicePixelRatio, 1.5)); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.55;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene(); this.scene.fog = new THREE.FogExp2(0xb9c6d3, 1.0e-4); // aerial perspective: crisp near, hazy by 8 km
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.5, 80000);
    const c = this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(c, { enableDamping: true, dampingFactor: 0.08, minDistance: 6, maxDistance: 7000, maxPolarAngle: Math.PI * 0.495, zoomSpeed: 1.2, screenSpacePanning: false });
    c.addEventListener('start', () => { this.userMoved = performance.now(); $('#v3hint')?.classList.add('fade'); });
    // sky and sun
    this.sky = new Sky(); this.sky.scale.setScalar(70000); this.sky.material.depthWrite = false; this.sky.material.depthTest = false; this.sky.renderOrder = -1000; this.sky.frustumCulled = false; this.scene.add(this.sky); // drawn first as the background: its shader has no log depth, so depth-testing it washes the scene out
    const u = this.sky.material.uniforms; u.rayleigh.value = 1.4; u.mieCoefficient.value = 0.021; u.mieDirectionalG.value = 0.86;
    this.envScene = new THREE.Scene(); this.envSky = new Sky(); this.envSky.scale.setScalar(1000); this.envScene.add(this.envSky);
    for (const k of ['rayleigh', 'mieCoefficient', 'mieDirectionalG']) this.envSky.material.uniforms[k].value = u[k].value;
    fogTheSky(this.sky.material);
    // weather, the night sky, smoke and sparks, sound
    this.rain = new Rain(); this.shafts = new RainShafts(); this.bolt = new Lightning(); this.scene.add(this.rain.mesh, this.shafts.mesh, this.bolt.mesh);
    this.nightSky = new NightSky(this.scene); this.fx = new TrainFx(this.scene); this.sound = new Sound();
    this.wxMode = localStorage.getItem('wx3d') || 'auto'; this.wx = { ...PRESETS.clear, season: 'dry' }; this.wxT = { ...PRESETS.clear }; this.lastWx = -1e9; this.lastT = performance.now();
    this.terrU = { ...cloudU, sGreen: { value: 0 }, sMustard: { value: 0 } }; this.flashK = 0;
    const wake = () => { this.sound.start(); this.sound.ac?.resume(); }; canvas.addEventListener('pointerdown', wake); addEventListener('keydown', e => { if (!this.running) return; wake();
      if ((e.key === 'h' || e.key === 'H') && !e.target.closest?.('input,textarea')) this.sound.horn(this.focusDist ?? 0, true); });
    this.pmrem = new THREE.PMREMGenerator(r); this.envDir = new THREE.Vector3();
    this.sunLight = new THREE.DirectionalLight(0xfff2e0, 3); this.sunLight.castShadow = true;
    const sc = this.sunLight.shadow; sc.mapSize.set(4096, 4096); Object.assign(sc.camera, { left: -140, right: 140, top: 140, bottom: -140, near: 1, far: 3000 }); sc.bias = -0.0004; sc.normalBias = 0.5; sc.radius = 3; sc.blurSamples = 12;
    this.scene.add(this.sunLight, this.sunLight.target);
    this.hemi = new THREE.HemisphereLight(0xbcd2ee, 0x5b5243, 0.5); this.scene.add(this.hemi);
    this.moon = new THREE.DirectionalLight(0x9fb4e8, 0); this.moon.position.set(-0.4, 0.8, 0.45); this.scene.add(this.moon); // cool moonlight so night isn't black
    this.head = new THREE.SpotLight(0xfff1d6, 0, 700, 0.22, 0.6, 1.2); this.scene.add(this.head, this.head.target);
    // post: bloom for lamps and lit windows at night
    // post: ambient occlusion (things sit on the ground), bloom for lamps and lit windows, then a colour grade
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }); rt.depthTexture = new THREE.DepthTexture(1, 1, THREE.FloatType);
    this.composer = new EffectComposer(r, rt); this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.ao = new AOPass(this.camera, rt.depthTexture); this.composer.addPass(this.ao);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.2, 0.5, 2.5); this.composer.addPass(this.bloom); this.composer.addPass(new OutputPass());
    this.grade = new GradePass(); this.composer.addPass(this.grade);
    this.quality = +(localStorage.getItem('q3d') ?? 2); this.#applyQuality(); this.perf = { n: 0, t0: performance.now() };
    new ResizeObserver(() => this.#resize()).observe(canvas);
    this.#wireUi();
    canvas.addEventListener('dblclick', e => this.#pick(e));
  }

  // ---------- spatial index of the track network (0.05° cells) ----------
  #indexWays() {
    const ways = this.pack.network.ways, nb = this.pack.netBin, idx = this.wayCells = new Map();
    this.wayBox = new Float32Array(ways.length * 4);
    ways.forEach(([off, cnt], w) => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9;
      for (let i = 0; i < cnt; i++) { const x = nb[2 * (off + i)] / 1e6, y = nb[2 * (off + i) + 1] / 1e6; if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > d) d = y; }
      this.wayBox.set([a, b, c, d], 4 * w);
      for (let i = Math.floor(a * 20); i <= Math.floor(c * 20); i++) for (let j = Math.floor(b * 20); j <= Math.floor(d * 20); j++) { const k = i * 10000 + j; let l = idx.get(k); if (!l) idx.set(k, l = []); l.push(w); } });
  }
  #waysIn(a, b, c, d) { const out = new Set();
    for (let i = Math.floor(a * 20); i <= Math.floor(c * 20); i++) for (let j = Math.floor(b * 20); j <= Math.floor(d * 20); j++) for (const w of this.wayCells.get(i * 10000 + j) || []) {
      const B = this.wayBox; if (B[4 * w] <= c && B[4 * w + 2] >= a && B[4 * w + 1] <= d && B[4 * w + 3] >= b) out.add(w); }
    return [...out]; }
  async #platforms() {
    if (this.plats) return this.plats;
    try { const [idx, bin] = await Promise.all([fetch('pack/platforms.json').then(r => r.json()), fetch('pack/platforms.bin').then(r => r.arrayBuffer())]), nb = new Int32Array(bin);
      this.plats = idx.map(([off, cnt, closed]) => { const ll = new Float64Array(cnt * 2); for (let i = 0; i < cnt * 2; i++) ll[i] = nb[2 * off + i] / 1e6; ll.closed = !!closed; return ll; });
    } catch { this.plats = []; }
    return this.plats;
  }

  // ---------- open / close ----------
  async open(no) {
    const t = this.net.byNo.get(no); if (!t) return;
    this.focus = no; this.wasFocus = null; $('#v3load').hidden = false; $('#v3load').textContent = 'Loading terrain…';
    let st = this.ctx.stateOf(no);
    if (!st) { const s = this.net.stations[t.st[0]]; st = { t, lon: s.lon, lat: s.lat, hd: 0, v: 0, phase: 'ready', seg: 0, s: 0, idle: true };
      this.ctx.toast(`${no} is not running right now. Showing it at ${s.name}; change the time to see it move.`, 6000); }
    $('#v3name').textContent = `${t.no} ${prettyName(t.name)}`; $('#v3sub').textContent = cls(t.cls).label;
    this.running = true; this.#loop();
    while (this.building) await new Promise(r => setTimeout(r, 100));
    if (!this.world || Math.hypot(this.world.frame.x(st.lon), this.world.frame.z(st.lat)) > RECENTER) await this.#build(st.lon, st.lat);
    // camera: behind and to the side of the train, looking along it
    const f = this.world.frame, x = f.x(st.lon), z = f.z(st.lat), hd = st.hd * Math.PI / 180, dx = Math.sin(hd), dz = -Math.cos(hd), y = (this.world.field.nearest(x, z, 20)?.top ?? this.world.height(x, z)) + 2;
    this.controls.target.set(x, y, z); this.camera.position.set(x - dx * 70 + dz * 45, y + 28, z - dz * 70 - dx * 45); this.controls.update();
    this.#refreshTrains(true); $('#v3load').hidden = true;
  }
  // Open at a station rather than a train: the camera looks at the station building, trains come and go around it
  async openStation(code) {
    const s = this.net.stations[this.net.byCode.get(code)]; if (!s) return;
    this.focus = null; $('#v3load').hidden = false; $('#v3load').textContent = 'Loading terrain…';
    $('#v3name').textContent = s.name; $('#v3sub').textContent = `${s.code} · station`; $('#v3stn').textContent = ''; $('#v3eta').textContent = '';
    this.running = true; this.#loop();
    while (this.building) await new Promise(r => setTimeout(r, 100));
    if (!this.world || Math.hypot(this.world.frame.x(s.lon), this.world.frame.z(s.lat)) > 300) await this.#build(s.lon, s.lat);
    let g = null; this.world.group.traverse(o => { if (o.userData.station === code) g = o; });
    const f = this.world.frame, p = g ? g.position : new THREE.Vector3(f.x(s.lon), this.world.height(f.x(s.lon), f.z(s.lat)), f.z(s.lat)), a = g ? g.rotation.y : 0, nx = Math.sin(a), nz = Math.cos(a);
    this.controls.target.set(p.x + nx * 25, p.y + 8, p.z + nz * 25); this.camera.position.set(p.x + nx * 200 + Math.cos(a) * 130, p.y + 85, p.z + nz * 200 - Math.sin(a) * 130); this.controls.update();
    this.#refreshTrains(true); $('#v3load').hidden = true;
  }
  close() { this.running = false; cancelAnimationFrame(this.raf); }
  update() {} // the view runs its own animation loop

  // ---------- world ----------
  async #build(lon, lat) {
    if (this.building) return; this.building = true;
    try {
      const frame = new Frame(lon, lat), dem = this.dem, lo = d => frame.lon(d), la = d => frame.lat(d);
      await Promise.all([dem.ensure(lo(-R_IN - 300), la(R_IN + 300), lo(R_IN + 300), la(-R_IN - 300), DEM_Z), dem.ensure(lo(-R_OUT), la(R_OUT), lo(R_OUT), la(-R_OUT), 11)]);
      const ground = (x, z) => { const a = frame.lon(x), b = frame.lat(z); return dem.sample(a, b, DEM_Z) ?? dem.sample(a, b, 11) ?? 0; };
      const groundFar = (x, z) => dem.sample(frame.lon(x), frame.lat(z), 11) ?? 0;
      if ($('#v3load')) $('#v3load').textContent = 'Laying track…';
      await new Promise(r => setTimeout(r, 0));
      // tracks: every mapped line in the inner square
      const F = this.pack.network.flags, field = new TrackField(), paths = [], nb = this.pack.netBin, W = this.pack.network.ways;
      for (const w of this.#waysIn(lo(-R_IN), la(R_IN), lo(R_IN), la(-R_IN))) {
        const [off, cnt, fl] = W[w]; if (fl & F.construction) continue;
        const ll = new Float64Array(cnt * 2); for (let i = 0; i < cnt * 2; i++) ll[i] = nb[2 * off + i] / 1e6;
        const gauge = fl & F.narrow ? 0.762 : fl & F.metre ? 1.0 : 1.676;
        for (const piece of resample(ll, frame, R_IN)) { const n = piece.length / 2, x = new Float32Array(n), z = new Float32Array(n);
          for (let i = 0; i < n; i++) { x[i] = piece[2 * i]; z[i] = piece[2 * i + 1]; }
          const p = new TrackPath(x, z, fl, gauge); profile(p, ground); field.add(p); paths.push(p); }
      }
      field.blend(); for (const p of paths) p.classify(F);
      const sat = await this.#imagery(frame);
      if ($('#v3load')) $('#v3load').textContent = 'Shaping terrain…';
      await new Promise(r => setTimeout(r, 0));
      const group = new THREE.Group(), inner = this.#terrain(frame, field, paths, ground, sat.inner), outer = this.#outer(frame, groundFar, sat.outer);
      const plats = (await this.#platforms()).filter(ll => Math.abs(frame.x(ll[0])) < R_IN + 200 && Math.abs(frame.z(ll[1])) < R_IN + 200), pc = plats.map(ll => [frame.x(ll[0]), frame.z(ll[1])]);
      const hasPlatform = (x, z) => pc.some(([a, b]) => Math.hypot(a - x, b - z) < 160);
      const platG = buildPlatforms(plats, frame, field, R_IN); group.add(inner.mesh, outer, buildTrack(paths, F), platG);
      const stations = buildStations(this.net, frame, field, inner.height, R_IN, hasPlatform);
      const scenery = buildScenery({ frame, field, height: inner.height, sat: sat.inner, sites: stations.userData.sites || [], R: R_IN, paths }); group.add(stations, scenery); group.userData.scenery = scenery;
      try { const life = buildPlatformLife({ lines: [...(platG.userData.lines || []), ...(stations.userData.lines || [])], sites: stations.userData.sites || [] }); group.add(life); group.userData.life = life; this.lastBoards = 0; } catch (e) { console.warn('platform life', e); }
      try { const ls = buildLineside({ paths, F, field, sites: stations.userData.sites || [], height: inner.height, R: R_IN }); group.add(ls); group.userData.lineside = ls; } catch (e) { console.warn('lineside', e); }
      // rain darkens and glosses everything outdoors; puddles only on platforms and roads (flat, paved)
      group.traverse(o => { const m = o.material; if (o.isMesh && m?.isMeshStandardMaterial && !m.userData.wettable && !m.transparent) wettable(m, { puddles: false, darken: 0.22 }); });
      this.nightSky.setCities(this.#cities(frame, inner.height(0, 0)));
      // swap worlds, keeping the camera where it was in real space
      const old = this.world;
      if (old) { const dx = frame.x(old.frame.lon0), dz = frame.z(old.frame.lat0), shift = new THREE.Vector3(dx, 0, dz);
        this.camera.position.add(shift); this.controls.target.add(shift); this.scene.remove(old.group); dispose(old.group); }
      this.world = { frame, field, paths, group, height: inner.height }; this.builtAt = performance.now();
      this.scene.add(group); this.#refreshTrains(true);
    } finally { this.building = false; }
  }

  // Satellite imagery composed into one texture per ring; falls back to an earthy colour when offline and not cached
  async #imagery(frame) {
    const ring = async (R, z, maxTiles) => {
      const [x0f, y0f] = tileOf(frame.lon(-R), frame.lat(-R), z), [x1f, y1f] = tileOf(frame.lon(R), frame.lat(R), z);
      const x0 = Math.floor(x0f), x1 = Math.floor(x1f), y0 = Math.floor(y0f), y1 = Math.floor(y1f), nx = x1 - x0 + 1, ny = y1 - y0 + 1;
      if (nx * ny > maxTiles) return null;
      const c = document.createElement('canvas'); c.width = nx * 256; c.height = ny * 256; const g = c.getContext('2d', { willReadFrequently: true });
      g.fillStyle = '#7b7a55'; g.fillRect(0, 0, c.width, c.height); let got = 0;
      await Promise.all(Array.from({ length: nx * ny }, async (_, k) => { const bmp = await satellite(z, x0 + k % nx, y0 + Math.floor(k / nx)); if (bmp) { got++; g.drawImage(bmp, (k % nx) * 256, Math.floor(k / nx) * 256); bmp.close?.(); } }));
      if (!got) { const d = g.getImageData(0, 0, c.width, c.height), rnd = rng(7); for (let i = 0; i < d.data.length; i += 4) { const v = (rnd() - 0.5) * 30; d.data[i] = 118 + v; d.data[i + 1] = 116 + v; d.data[i + 2] = 82 + v; } g.putImageData(d, 0, 0); }
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy(); tex.generateMipmaps = true;
      return { tex, canvas: c, g, x0, y0, nx, ny, z, real: got > 0, uv: (lon, lat) => { const [tx, ty] = tileOf(lon, lat, z); return [(tx - x0) / nx, 1 - (ty - y0) / ny]; } };
    };
    // licensed high-resolution providers get two more zoom levels near the track (about 2.4 m per pixel at zoom 16)
    const zIn = Math.max(SAT_Z, Math.min(16, globalThis.__imagery?.max || SAT_Z)), cap = zIn > SAT_Z ? 400 : 64;
    const [inner, outer] = await Promise.all([ring(R_IN + 100, zIn, cap), ring(R_OUT, 11, 36)]);
    return { inner, outer };
  }

  #terrainMaterial(map) {
    const m = new THREE.MeshStandardMaterial({ map, roughness: 0.97, metalness: 0 });
    if (!View3D.detail) { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'), d = g.createImageData(256, 256), r = rng(3);
      for (let i = 0; i < 65536; i++) { const v = 128 + (r() - 0.5) * 120; d.data.set([v, v, v, 255], 4 * i); } g.putImageData(d, 0, 0); g.filter = 'blur(1px)'; g.drawImage(c, 0, 0);
      View3D.detail = new THREE.CanvasTexture(c); View3D.detail.wrapS = View3D.detail.wrapT = THREE.RepeatWrapping; }
    m.onBeforeCompile = sh => {
      sh.uniforms.detail = { value: View3D.detail }; Object.assign(sh.uniforms, this.terrU);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;\nuniform sampler2D detail;\nuniform float cTime, cCover, sGreen, sMustard; uniform vec3 cSun;' + CLOUD_SHADOW)
        .replace('#include <map_fragment>', '#include <map_fragment>\nfloat dd = texture2D(detail, vW.xz / 7.0).r * 0.55 + texture2D(detail, vW.xz / 61.0).r * 0.45;\nvec3 lum = vec3(dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)));\ndiffuseColor.rgb = max(mix(lum, diffuseColor.rgb, 1.3), 0.0) * 1.22 * (0.62 + 0.76 * dd);\n' + FIELDS + SEASON + '\ndiffuseColor.rgb *= cloudShade(vW);\n');
    };
    return wettable(m, { darken: 0.2, pool: 0.74 });   // puddles only in the lowest few hollows of a field
  }

  // Inner terrain: 12.5 m grid, cut and filled around the track, satellite imagery with ground detail
  #terrain(frame, field, paths, ground, sat) {
    const n = Math.round(2 * R_IN / GRID) + 1, H = new Float32Array(n * n), mask = new Uint8Array(n * n), at = v => (v + R_IN) / GRID;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) H[j * n + i] = ground(-R_IN + i * GRID, -R_IN + j * GRID);
    for (const p of paths) if (!(p.flags & 4)) for (let k = 0; k < p.n; k++) { const ci = Math.round(at(p.x[k])), cj = Math.round(at(p.z[k]));
      for (let b = -4; b <= 4; b++) for (let a = -4; a <= 4; a++) { const i = ci + a, j = cj + b; if (i >= 0 && j >= 0 && i < n && j < n) mask[j * n + i] = 1; } }
    for (let q = 0; q < n * n; q++) if (mask[q]) H[q] = field.shape(-R_IN + (q % n) * GRID, -R_IN + Math.floor(q / n) * GRID, H[q]);
    const pos = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2), idx = new Uint32Array((n - 1) * (n - 1) * 6);
    for (let j = 0, q = 0; j < n; j++) for (let i = 0; i < n; i++, q++) { const x = -R_IN + i * GRID, z = -R_IN + j * GRID; pos.set([x, H[q], z], 3 * q);
      uv.set(sat ? sat.uv(frame.lon(x), frame.lat(z)) : [i / n, j / n], 2 * q); }
    let k = 0; for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i, b = a + 1, c = a + n, d = c + 1; idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, this.#terrainMaterial(sat?.tex)); mesh.receiveShadow = true;
    const height = (x, z) => { const fx = Math.max(0, Math.min(n - 1.001, at(x))), fz = Math.max(0, Math.min(n - 1.001, at(z))), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, q = j * n + i;
      return (H[q] * (1 - u) + H[q + 1] * u) * (1 - v) + (H[q + n] * (1 - u) + H[q + n + 1] * u) * v; };
    return { mesh, height };
  }
  // Outer ring out to 16 km at 125 m, with a hole where the inner terrain is
  #outer(frame, ground, sat) {
    const n = Math.round(2 * R_OUT / OUTER) + 1, pos = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2), idx = [], inside = v => Math.abs(v) < R_IN - 2 * OUTER;
    for (let j = 0, q = 0; j < n; j++) for (let i = 0; i < n; i++, q++) { const x = -R_OUT + i * OUTER, z = -R_OUT + j * OUTER, under = Math.abs(x) < R_IN + OUTER && Math.abs(z) < R_IN + OUTER;
      pos.set([x, ground(x, z) - (under ? 6 : 0), z], 3 * q); uv.set(sat ? sat.uv(frame.lon(x), frame.lat(z)) : [0, 0], 2 * q); }
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const x = -R_OUT + (i + 0.5) * OUTER, z = -R_OUT + (j + 0.5) * OUTER; if (inside(x) && inside(z)) continue;
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1; idx.push(a, c, b, b, c, d); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = this.#terrainMaterial(sat?.tex); m.polygonOffset = true; m.polygonOffsetFactor = 2; m.polygonOffsetUnits = 4;
    const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; return mesh;
  }

  // ---------- trains ----------
  #refreshTrains(force) {
    if (!this.world) return; const ms = this.ctx.now(); if (!force && ms - (this.lastScan || 0) < 1000 && Math.abs(ms - (this.lastScanMs || 0)) < 120000) return;
    this.lastScan = ms; this.lastScanMs = ms;
    const f = this.world.frame, tg = this.controls.target, list = [];
    for (const st of this.net.running(ms)) { const x = f.x(st.lon), z = f.z(st.lat); if (Math.abs(x) > R_IN + 400 || Math.abs(z) > R_IN + 400) continue; list.push([Math.hypot(x - tg.x, z - tg.z), st.t.no]); }
    list.sort((a, b) => a[0] - b[0]); const want = new Set(list.slice(0, MAX_TRAINS).map(x => x[1])); if (this.focus) want.add(this.focus);
    for (const [no, m] of this.models) if (!want.has(no)) { this.scene.remove(m.group); disposeTrain(m); this.models.delete(no); }
    for (const no of want) if (!this.models.has(no)) { const t = this.net.byNo.get(no), S_ = this.net.stations, m = buildTrain(t.cls, { info: { no: t.no, name: t.name, from: S_[t.st[0]], to: S_[t.st.at(-1)] } }); m.t = t; m.group.userData.no = no; this.models.set(no, m); this.scene.add(m.group); }
  }
  // A point on a train's route by route metres, extended straight past either end
  #routePoint(t, mm) {
    const net = this.net, L = net.routeLen(t), f = this.world.frame;
    const at = m => { const { seg, s } = net.segAt(t, m), h = t.hop[seg]; if (h < 0) { const a = net.stations[t.st[seg]]; return [f.x(a.lon), f.z(a.lat)]; } const [lon, lat] = net.pointAt(h, s); return [f.x(lon), f.z(lat)]; };
    if (mm < 0) { const a = at(0), b = at(12), d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [a[0] + (a[0] - b[0]) / d * -mm, a[1] + (a[1] - b[1]) / d * -mm]; }
    if (mm > L) { const a = at(L), b = at(L - 12), d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [a[0] + (a[0] - b[0]) / d * (mm - L), a[1] + (a[1] - b[1]) / d * (mm - L)]; }
    return at(mm);
  }
  #y(x, z) { const t = this.world.field.nearest(x, z, 9); return t ? t.top : this.world.height(x, z) + 1.5; }
  #placeTrains(ms, night, dt = 0) {
    const out = [], fx = this.world.frame;
    // trains waiting at the same station go on neighbouring tracks (the followed train keeps the timetable track)
    const lanes = new Map(), order = [...this.models].sort(([a], [b]) => (b === this.focus) - (a === this.focus) || a.localeCompare(b));
    for (const [no, m] of order) {
      const st = no === this.focus ? this.ctx.stateOf(no) : this.net.state(m.t, ms);
      if (!st || st.seg == null) { m.group.visible = false; continue; }
      m.group.visible = true; m.state = st;
      let shift = 0; if (st.phase !== 'run') { const k = m.t.st[st.at ?? st.seg], n = lanes.get(k) || 0; lanes.set(k, n + 1); shift = n ? (n % 2 ? 1 : -1) * Math.ceil(n / 2) * 5.3 : 0; }
      const L = this.net.routeLen(m.t), front = Math.max(m.length, Math.min(L, this.net.along(st) + m.length / 2));
      m.roll?.((st.v || 0) / 3.6 * dt);
      let off = 0;
      for (const car of m.cars) {
        const c = front - off - car.len / 2, half = Math.max(1, car.len / 2 - 3.4), a = this.#routePoint(m.t, c + half), b = this.#routePoint(m.t, c - half);
        if (shift) { const ex = a[0] - b[0], ez = a[1] - b[1], el = Math.hypot(ex, ez) || 1, sx = -ez / el * shift, sz = ex / el * shift; a[0] += sx; a[1] += sz; b[0] += sx; b[1] += sz; }
        const ya = this.#y(a[0], a[1]), yb = this.#y(b[0], b[1]), dx = a[0] - b[0], dz = a[1] - b[1], dh = Math.hypot(dx, dz) || 1;
        // curvature from the heading change toward a point 12 m past the front bogie: coaches lean into curves on the
        // cant, bogies turn under the body, and at speed the car rocks and bounces a little (more over bridges)
        const ah = this.#routePoint(m.t, c + half + 12), y1 = Math.atan2(-dz, dx), y2 = Math.atan2(-(ah[1] - a[1]), ah[0] - a[0]);
        let dy = y2 - y1; dy -= Math.round(dy / (2 * Math.PI)) * 2 * Math.PI; const kap = dy / (half + 12), v = st.v || 0, sp = Math.min(1, v / 90), tt = performance.now() / 1000 + off * 0.37;
        car.kap = (car.kap ?? kap) + (kap - (car.kap ?? kap)) * Math.min(1, dt * 3); const onBridge = this.world.field.nearest(car.obj.position.x, car.obj.position.z, 6)?.kind === 1;
        const roll = Math.max(-0.085, Math.min(0.085, -car.kap * 42)) * Math.min(1, 0.4 + v / 50) + sp * (0.006 * Math.sin(tt * 1.3) + 0.003 * Math.sin(tt * 3.7)) * (onBridge ? 1.8 : 1);
        const bob = sp * (0.012 * Math.sin(tt * 5.1) + 0.006 * Math.sin(tt * 11.3)) * (onBridge ? 2.5 : 1) - (onBridge ? 0.02 * sp : 0);
        car.obj.position.set((a[0] + b[0]) / 2, (ya + yb) / 2 + bob, (a[1] + b[1]) / 2);
        const flip = car.obj.userData.flip ? Math.PI : 0, fs = flip ? -1 : 1;
        car.obj.rotation.set(roll * fs, y1 + flip, Math.atan2(ya - yb, dh) * fs, 'YZX');
        for (const bg of car.obj.userData.bogies || []) bg.rotation.y = car.kap * bg.userData.bx * fs * 0.9;
        const near = car.obj.position.distanceTo(this.camera.position) < DETAIL_DIST; if (car.obj.userData.detail.visible !== near) { car.obj.userData.detail.visible = near; car.obj.userData.low.visible = !near; }
        off += car.len + car.gap;
      }
      if (m.night !== night) { setNight(m, night); m.night = night; }
      out.push(m);
    }
    return out;
  }

  // ---------- frame loop ----------
  #loop() {
    cancelAnimationFrame(this.raf); if (!this.running) return;
    this.raf = requestAnimationFrame(() => this.#loop());
    if (!this.world) { this.renderer.render(this.scene, this.camera); return; }
    const ms = this.ctx.now();
    this.#refreshTrains(false);
    const nowT = performance.now(), dt = Math.min(0.1, (nowT - this.lastT) / 1000); this.lastT = nowT;
    const night = this.#light(ms, dt), trains = this.#placeTrains(ms, night, dt), w = this.wx, day = 1 - night;
    skinU.hour.value = this.lightMode === 'real' ? istParts(ms).sec / 3600 : this.lightMode === 'day' ? 12 : 21; skinU.dayl.value = day; setSpill(night);
    this.rain.update(dt, this.camera.position, w.rain, 0.2 + 0.8 * day + 3 * this.bolt.flash);
    this.shafts.update(dt, this.camera, Math.max(w.storm, w.rain * 0.8, this.wx.season === 'monsoon' || this.wxT.season === 'monsoon' ? THREE.MathUtils.smoothstep(w.cloud, 0.55, 0.9) * 0.7 : 0) * (1 - w.fog) * (0.25 + 0.75 * day), { x: 3, y: 1 }, this.world.height, this.scene.fog.color);
    const strike = this.bolt.update(dt, this.camera, w.storm, this.world.height); if (strike) this.sound.thunder(strike.dist);
    this.fx.update(dt, trains, this.camera, { night, rain: w.rain, fog: w.fog, light: 0.15 + 0.85 * day });
    this.#lineside(dt, trains);
    const life = this.world.group.userData.life;
    if (life) { life.userData.update(dt, istParts(ms).sec / 3600, night);
      if (performance.now() - this.lastBoards > 20000) { this.lastBoards = performance.now(); life.userData.setTrains(code => this.#due(code, ms)); } }
    // follow the focus train: move target and camera together so the orbit is kept
    const fm = this.models.get(this.focus);
    if (fm?.group.visible) { const lead = fm.cars[0].obj.position, mid = fm.cars[Math.min(fm.cars.length - 1, 2)].obj.position, want = new THREE.Vector3().lerpVectors(lead, mid, 0.5).add(new THREE.Vector3(0, 2, 0));
      const jump = want.distanceTo(this.controls.target) > 400, d = jump ? want.clone().sub(this.controls.target) : want.clone().sub(this.controls.target).multiplyScalar(0.2);
      this.controls.target.add(d); this.camera.position.add(d);
      if (!this.building && (Math.abs(want.x) > RECENTER || Math.abs(want.z) > RECENTER)) { const f = this.world.frame; this.#build(f.lon(want.x), f.lat(want.z)); }
      // headlight
      const c0 = fm.cars[0].obj, dir = new THREE.Vector3(1, 0, 0).applyQuaternion(c0.quaternion);
      this.head.position.copy(c0.position).addScaledVector(dir, fm.cars[0].len / 2).add(new THREE.Vector3(0, 3.6, 0)); this.head.target.position.copy(this.head.position).addScaledVector(dir, 60).add(new THREE.Vector3(0, -4, 0));
      this.head.intensity = night * 1800;
    }
    this.controls.update();
    // keep the camera above ground
    const ch = this.world.height(this.camera.position.x, this.camera.position.z) + 2; if (this.camera.position.y < ch) this.camera.position.y = ch;
    // shadows centred on what we're looking at
    this.sunLight.target.position.copy(this.controls.target); this.sunLight.position.copy(this.controls.target).addScaledVector(this.sunDir, 1500);
    const dist = this.camera.position.distanceTo(this.controls.target), sc = this.sunLight.shadow.camera, ext = Math.min(900, Math.max(80, dist * 1.4));
    if (Math.abs(sc.right - ext) > ext * 0.2) { sc.left = sc.bottom = -ext; sc.right = sc.top = ext; sc.updateProjectionMatrix(); }
    this.composer.render();
    // quality steps down on slow GPUs (measured while visible, after the world has loaded): 2 full, 1 no AO, 0 lowest
    const pf = this.perf; if (this.building || performance.now() - (this.builtAt || 0) < 3000) { pf.n = 0; pf.t0 = performance.now(); } pf.n++; const el = performance.now() - pf.t0;
    if (el > 4000) { const fps = pf.n * 1000 / el; pf.n = 0; pf.t0 = performance.now();
      if (document.visibilityState === 'visible' && !this.building && fps < 24 && this.quality > 0) { this.quality--; localStorage.setItem('q3d', this.quality); this.#applyQuality(); } }
    if (performance.now() - (this.lastUi || 0) > 250) { this.lastUi = performance.now(); this.#ui(ms, fm, trains); }
    this.#listen(dt, trains, fm, night);
  }
  // The next trains calling at a station, soonest first, with the coach order the boards show (engine end first)
  #due(code, ms) {
    const si = this.net.byCode.get(code); if (si == null) return [];
    const out = [];
    for (const st of this.net.running(ms)) { const t = st.t, k = t.st.indexOf(si); if (k < 0 || k < (st.at ?? st.seg)) continue;
      const eta = runStart(st.run) + ((k ? t.arr[k] : t.dep[k]) + (st.delay || 0) * 60) * 1000 - ms; if (eta < -120000 || eta > 3 * 3600e3) continue;
      const c = cls(t.cls), r = c.rake?.() || [], labels = c.kind === 'loco' || c.kind === 'toy' ? ['ENG', ...r, ...(c.push ? ['ENG'] : [])] : r;
      out.push({ no: t.no, labels, eta }); }
    return out.sort((a, b) => a.eta - b.eta);
  }
  // signals and crossings react to the trains in view; whistle boards sound the horn
  #lineside(dt, trains) {
    const ls = this.world.group.userData.lineside; if (!ls) return;
    const list = trains.filter(m => m.group.visible).map(m => { const c = m.cars, P = o => [o.position.x, o.position.z], front = c[0].obj, dir = new THREE.Vector3(c[0].obj.userData.flip ? -1 : 1, 0, 0).applyQuaternion(front.quaternion);
      const tip = front.position.clone().addScaledVector(dir, c[0].len / 2); return { no: m.t.no, v: m.state?.v || 0, pts: [[tip.x, tip.z], P(c[Math.floor(c.length / 2)].obj), P(c.at(-1).obj)], dir }; });
    ls.userData.update(dt, list);
    for (const e of ls.userData.whistles(list, performance.now())) this.sound.horn(Math.hypot(e.x - this.camera.position.x, e.z - this.camera.position.z), true);
    const me = list.find(t => t.no === this.focus); this.sigAhead = me ? ls.userData.ahead(me.pts[0][0], me.pts[0][1], me.dir.x, me.dir.z) : null;
  }
  // what the camera hears: the nearest moving train's wheels, passing trains, rain, night and morning
  #listen(dt, trains, fm, night) {
    const cam = this.camera.position; let best = null, bd = Infinity;
    for (const m of trains) { if (!m.group.visible) continue; let d = Infinity; for (const c of m.cars) d = Math.min(d, c.obj.position.distanceTo(cam)); m.camD = d;
      if (d < bd) { bd = d; best = m; } if (m === fm) this.focusDist = d;
      if (m.prevCamD != null && m.prevCamD > 60 && d <= 60 && (m.state?.v || 0) > 30) this.sound.whoosh(d, m.state.v); m.prevCamD = d; }
    this.sound.update(dt, { v: best?.state?.v || 0, d: bd, icf: !!best?.cars[0]?.obj.userData.icf || !!best?.cars[1]?.obj.userData.icf, rain: this.wx.rain, night, day: 1 - night, koel: this.season?.koel || 0 });
  }

  // Glow on the night horizon toward the big towns around: busy stations within 150 km, merged per town
  #cities(frame, y0) {
    if (!this.stnBusy) { this.stnBusy = new Map(); for (const t of this.net.trains) for (const s of t.st) this.stnBusy.set(s, (this.stnBusy.get(s) || 0) + 1); }
    const towns = [];
    for (const [si, n] of [...this.stnBusy].sort((a, b) => b[1] - a[1])) { if (n < 90) break; const s = this.net.stations[si], x = frame.x(s.lon), z = frame.z(s.lat), d = Math.hypot(x, z);
      if (d < 5000 || d > 150000) continue; const tw = towns.find(q => Math.hypot(q.x - x, q.z - z) < 15000); if (tw) { tw.n += n * 0.3; continue; } towns.push({ x, z, n, d }); }
    return towns.slice(0, 10).map(({ x, z, n, d }) => { const D = Math.min(d, 14500), k = D / d, size = Math.min(12000, (1500 + n * 22) * Math.min(1.6, 30000 / d) * (D / 14500 + 0.3));   // inside the terrain ring, so hills and the horizon hide the lower half
      return { x: x * k, z: z * k, y: y0, size }; });
  }
  // Weather: typical for the place, season and hour (or a preset), eased so changes roll in over a few seconds
  #weather(ms, dt) {
    const f = this.world.frame;
    if (performance.now() - this.lastWx > 10000 || this.wxDirty) { this.lastWx = performance.now(); this.wxDirty = false;
      const c = climate(f.lat0, f.lon0, ms); this.wxT = this.wxMode === 'auto' ? c : { ...PRESETS[this.wxMode], season: c.season };
      const p = istParts(ms), d = new Date(ms + IST), doy = Math.floor((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5) + 1, hr = p.sec / 3600;
      this.season = { green: c.season === 'monsoon' ? 1 : c.season === 'ne-monsoon' ? 0.5 : doy > 260 && doy < 320 ? 0.5 : 0,
        mustard: f.lat0 > 22.5 && (doy > 340 || doy < 50) ? 1 : 0, koel: doy > 60 && doy < 180 && hr > 5 && hr < 10 ? 1 : 0 };
      $('#v3wxl').textContent = describe(this.wxT); $('#v3wxs').textContent = this.wxMode === 'auto' ? 'typical here now · not live' : 'chosen by you · tap for auto'; $('#v3wx').classList.toggle('fixed', this.wxMode !== 'auto'); }
    const w = this.wx, T = this.wxT, k = 1 - Math.exp(-dt / 3);
    for (const key of ['fog', 'rain', 'dust', 'haze', 'cloud']) w[key] += ((T[key] || 0) - w[key]) * k;
    const wetT = Math.max(T.wet || 0, T.rain || 0); w.wet += (wetT - w.wet) * (wetT > w.wet ? k : 1 - Math.exp(-dt / 60));   // wets fast, dries slowly
    w.storm = T.storm && T.rain > 0.5 ? w.rain : 0;
    this.terrU.sGreen.value += (this.season.green - this.terrU.sGreen.value) * k; this.terrU.sMustard.value += (this.season.mustard - this.terrU.sMustard.value) * k;
    return w;
  }

  // Sun, sky, fog and exposure from the clock (or a fixed day / night)
  #light(ms, dt) {
    const f = this.world.frame; let { az, alt } = sun(ms, f.lon0, f.lat0); const w = this.#weather(ms, dt);
    if (this.lightMode === 'day') { az = 140; alt = 50; } else if (this.lightMode === 'night') { az = 300; alt = -25; }
    const A = az * Math.PI / 180, E = alt * Math.PI / 180, dir = this.sunDir = new THREE.Vector3(Math.sin(A) * Math.cos(E), Math.sin(E), -Math.cos(A) * Math.cos(E)).normalize();
    const day = THREE.MathUtils.smoothstep(alt, -6, 8), golden = 1 - THREE.MathUtils.smoothstep(alt, 2, 25), night = 1 - THREE.MathUtils.smoothstep(alt, -8, 2);
    this.sky.material.uniforms.sunPosition.value.copy(dir);
    if (dir.angleTo(this.envDir) > 0.01 || !this.scene.environment) { this.envDir.copy(dir); this.envSky.material.uniforms.sunPosition.value.copy(dir);
      this.scene.environment?.dispose(); this.scene.environment = this.pmrem.fromScene(this.envScene, 0.04).texture; }
    this.scene.environmentIntensity = 0.04 + 0.1 * day;
    // weather: cloud dims and flattens the sun, fog and dust swallow it; dust turns the light ochre
    const S = THREE.MathUtils.smoothstep, over = S(w.cloud, 0.35, 0.95), sunK = (1 - 0.85 * over) * (1 - 0.92 * w.fog) * (1 - 0.6 * w.dust) * (1 - 0.25 * w.haze);
    this.sunLight.intensity = 3.4 * S(alt, -1, 10) * sunK; this.sunLight.color.setRGB(1, 0.93 - 0.25 * golden - 0.12 * w.dust, 0.85 - 0.45 * golden - 0.3 * w.dust);
    const fl = this.bolt.flash * (0.25 + 0.75 * night);   // by day a strike barely lifts the light
    this.hemi.intensity = 0.06 + 0.2 * day + 0.22 * night + day * (0.3 * over + 0.35 * w.fog + 0.2 * w.dust) + 2.5 * fl; this.hemi.color.setRGB(0.45 + 0.3 * day, 0.55 + 0.27 * day, 0.75 + 0.18 * day);
    const fog = new THREE.Color().setRGB(0.03 + 0.7 * day, 0.04 + 0.74 * day, 0.07 + 0.78 * day); fog.lerp(new THREE.Color(0.95, 0.68, 0.48), golden * day * 0.5 * (1 - over));
    fog.lerp(new THREE.Color(0.66, 0.68, 0.7).multiplyScalar(0.05 + 0.95 * day), Math.max(w.fog, 0.85 * w.rain, 0.6 * over));
    fog.lerp(new THREE.Color(0.8, 0.62, 0.42).multiplyScalar(0.06 + 0.94 * day), w.dust);
    if (night > 0.5 && w.fog > 0.1) fog.lerp(new THREE.Color(0.075, 0.065, 0.055), w.fog * night * 0.7);   // fog at night glows faintly with lamps
    this.scene.fog.color.copy(fog); this.scene.fog.density = 1e-4 + 0.016 * Math.pow(w.fog, 1.6) + 0.0011 * w.rain + 0.0024 * w.dust + 0.0003 * w.haze;
    skyU.fogSky.value = Math.min(1, Math.max(0.3 * night, 1.7 * w.fog + 1.1 * w.dust + 0.7 * w.rain + 0.35 * over));   // at night: a faint glow low in the sky
    skyU.fogSkyCol.value.copy(fog).multiplyScalar(0.9 * (1 - 0.5 * w.rain) * (1 - 0.25 * over));   // storm skies are darker than the air below
    skyU.flash.value = 0.6 * fl;
    const su = this.sky.material.uniforms; su.cloudCoverage.value = (0.12 + 0.85 * w.cloud) * (1 - w.fog); su.cloudDensity.value = 0.35 + 0.55 * over; su.time.value += dt;
    cloudU.cCover.value = w.cloud * (1 - w.fog) * (1 - over * 0.5); cloudU.cTime.value += dt; cloudU.cSun.value.copy(dir);
    // the Moon lights the night in its real phase, from where it is in the sky
    const ns = this.nightSky; ns.update(ms, f.lon0, f.lat0, this.camera, dir, { night, cloud: over, fog: w.fog });
    this.moon.position.copy(ns.moonDir); this.moon.intensity = night * (0.1 + 0.75 * ns.moonLit * (1 - 0.8 * over) * (1 - w.fog));
    this.world.group?.userData?.scenery?.userData.setNight?.(night);
    wetU.value = w.wet; beamUniforms.k.value = night * (0.12 + 0.9 * w.fog + 0.35 * w.rain + 0.5 * w.dust) + 0.25 * w.fog * (1 - night);
    const g = this.grade.mat.uniforms; g.rain.value = 0.75 * w.rain * (0.3 + 0.7 * day); g.time.value += dt; g.aspect.value = this.camera.aspect; g.haze.value = 0.4 * w.dust + 0.2 * w.fog * day + 0.15 * w.haze;
    g.hazeColor.value.setRGB(0.85, 0.85, 0.85).lerp(new THREE.Color(0.95, 0.75, 0.5), w.dust / Math.max(0.01, w.dust + w.fog + w.haze));
    this.renderer.toneMappingExposure = 0.46 + 0.36 * night + 0.1 * over * day; this.ao.strength = (0.9 * day + 0.4) * (1 - 0.4 * over);
    this.bloom.strength = 0.035 + 0.415 * night; this.bloom.threshold = 2.5 - 1.6 * night; this.bloom.radius = 0.35;
    return Math.round(night * 20) / 20;
  }

  // ---------- bottom bar ----------
  // where the position comes from: a live report and its age, or the timetable alone
  #source(no) {
    const r = this.ctx.live?.()?.rec.get(no), min = r ? Math.max(0, Math.round((Date.now() - r.at) / 60000)) : 0;
    if (r && this.ctx.clock.live && min < 180) return `live · reported ${min < 1 ? 'just now' : min < 60 ? min + ' min ago' : Math.floor(min / 60) + ' h ago'}${r.diverted ? ' · diverted, shown on its normal route' : ''}`;
    return `timetable estimate · ${this.ctx.liveWhy?.() || 'no live report yet'}`;
  }
  #ui(ms, fm, trains) {
    const t = fm?.t || this.net.byNo.get(this.focus);
    if (!t) { $('#v3time').textContent = fmtTime(istParts(ms).sec) + (this.ctx.clock.live ? '' : ' ●'); $('#v3kmh').textContent = '–'; $('#v3near').innerHTML = ''; $('#v3rate').textContent = this.ctx.clock.live ? 'Live' : `${this.ctx.clock.rate}×`; return; } const st = fm?.state, p = istParts(ms), ob = this.ctx.onboard();
    $('#v3kmh').textContent = st ? Math.round(st.v) : '–'; $('#v3time').textContent = fmtTime(p.sec) + (this.ctx.clock.live ? '' : ' ●');
    $('#v3sub').textContent = `${cls(t.cls).label}${ob?.no === t.no ? ' · GPS' + (st?.estimating ? ' (estimating)' : '') : ' · ' + this.#source(t.no)}${st?.delay ? ` · ${st.delay > 0 ? '+' : ''}${Math.round(st.delay)} min` : ''}`;
    if (st) { const nx = st.phase === 'halt' || st.phase === 'ready' ? st.at ?? st.seg : st.next, s = this.net.stations[t.st[nx]], runMs = runStart(st.run), arr = runMs + ((nx ? t.arr[nx] : t.dep[nx]) + (st.delay || 0) * 60) * 1000, mins = Math.round((arr - ms) / 60000);
      $('#v3stn').textContent = s?.name || ''; $('#v3eta').textContent = st.phase === 'halt' ? `at platform · departs ${fmtTime((t.dep[nx] + (st.delay || 0) * 60) % 86400)}` : st.phase === 'arrived' ? 'arrived' : `${fmtTime(((arr - runMs) / 1000) % 86400)} · in ${mins < 60 ? mins + ' min' : Math.floor(mins / 60) + ' h ' + (mins % 60) + ' min'}`;
      if (!this.dragging) { const tau = (ms - runMs) / 1000 - (st.delay || 0) * 60; $('#v3prog').value = Math.round(1000 * Math.max(0, Math.min(1, (tau - t.first) / (t.last - t.first)))); } }
    // other trains near the focus, with oncoming ones called out
    if (fm?.group.visible) { const me = fm.cars[0].obj.position, dir = new THREE.Vector3(1, 0, 0).applyQuaternion(fm.cars[0].obj.quaternion), rows = [];
      for (const m of trains) { if (m === fm || !m.group.visible) continue; const q = m.cars[0].obj.position, d = q.distanceTo(me), od = new THREE.Vector3(1, 0, 0).applyQuaternion(m.cars[0].obj.quaternion);
        const ahead = dir.dot(q.clone().sub(me)) > 0, onc = od.dot(dir) < -0.5 && ahead && m.state?.v > 1; rows.push([d, m, onc]); }
      rows.sort((a, b) => a[0] - b[0]); this.nearby = rows.slice(0, 3);
      $('#v3near').innerHTML = this.nearby.map(([d, m, onc]) => `<div class="nr" data-no="${m.t.no}"><i style="background:${cls(m.t.cls).color}"></i><b>${m.t.no}</b> ${esc(m.t.name.slice(0, 22))}<span>${d < 1000 ? Math.round(d) + ' m' : (d / 1000).toFixed(1) + ' km'}${onc ? ' · <em>oncoming</em>' : ''}</span></div>`).join(''); }
    else $('#v3near').innerHTML = '';
    const sa = this.sigAhead; $('#v3sig').innerHTML = sa && sa.a >= 0 ? (sa.sem ? `<i class="${sa.a ? 'g' : 'r'}"></i>` : [sa.a === 2 ? 'y' : '', sa.a === 3 ? 'g' : '', sa.a === 1 || sa.a === 2 ? 'y' : '', sa.a === 0 ? 'r' : ''].map(c => `<i class="${c}"></i>`).join('')) +
      ` next signal ${['danger', 'caution', 'attention', 'clear'][sa.a]} · ${sa.d < 1000 ? Math.round(sa.d / 10) * 10 + ' m' : (sa.d / 1000).toFixed(1) + ' km'}` : '';
    $('#v3play').innerHTML = this.ctx.clock.paused ? '<svg viewBox="0 0 24 24"><path d="M7 5l12 7-12 7z"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></svg>';
    $('#v3rate').textContent = this.ctx.clock.live ? 'Live' : `${this.ctx.clock.rate}×`;
  }
  #wireUi() {
    const c = this.ctx, prog = $('#v3prog');
    $('#v3play').onclick = () => c.setClock({ live: false, paused: !c.clock.paused });
    $('#v3rate').onclick = () => { const R = [1, 10, 60, 300], i = c.clock.live ? 0 : (R.indexOf(c.clock.rate) + 1) % R.length; c.setClock({ live: false, rate: R[i], paused: false }); };
    $('#v3time').onclick = () => { c.setClock({ live: true, rate: 1, paused: false }); c.toast('Back to live time'); };
    $('#v3time').title = 'Back to live time';
    prog.oninput = () => { this.dragging = true; const m = this.models.get(this.focus), t = this.net.byNo.get(this.focus), st = m?.state || c.stateOf(this.focus);
      const run = st?.run || istParts(c.now()).date, tau = t.first + (t.last - t.first) * prog.value / 1000 + (st?.delay || 0) * 60; c.setClock({ live: false, at: runStart(run) + tau * 1000 }); };
    prog.onchange = () => { this.dragging = false; };
    $('#v3sun').onclick = () => { const L = ['real', 'day', 'night'], n = L[(L.indexOf(this.lightMode) + 1) % 3]; this.lightMode = n; c.toast(n === 'real' ? 'Lighting follows the clock' : n === 'day' ? 'Always daylight' : 'Always night'); };
    $('#v3snd').classList.toggle('off', !this.sound.on); $('#v3snd').onclick = () => { const on = this.sound.toggle(); $('#v3snd').classList.toggle('off', !on); c.toast(on ? 'Sound on · H sounds the horn' : 'Sound off'); };
    $('#v3wx').onclick = e => { e.stopPropagation(); let m = $('#wxmenu'); if (m) { m.remove(); return; }
      m = document.createElement('div'); m.id = 'wxmenu'; m.className = 'wxmenu glass';
      const L = [['auto', 'Typical for here and now', 'from season and hour'], ['clear', 'Clear', ''], ['fog', 'Winter fog', 'north India, Dec–Jan'], ['rain', 'Monsoon storm', 'Jun–Sep'], ['dust', 'Dust haze', 'Rajasthan, May–Jun']];
      m.innerHTML = L.map(([k, a, b]) => `<button data-k="${k}" class="${this.wxMode === k ? 'on' : ''}"><span>${a}</span><small>${b}</small></button>`).join('');
      m.onclick = ev => { const b = ev.target.closest('button'); if (!b) return; this.wxMode = b.dataset.k; localStorage.setItem('wx3d', this.wxMode); this.wxDirty = true; m.remove(); };
      $('#v3').appendChild(m); setTimeout(() => addEventListener('click', () => m.remove(), { once: true }), 0); };
    $('#v3full').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    $('#v3near').onclick = e => { const r = e.target.closest('.nr'); if (r) this.#follow(r.dataset.no); };
  }
  #follow(no) { this.focus = no; const t = this.net.byNo.get(no); $('#v3name').textContent = `${t.no} ${prettyName(t.name)}`; this.#refreshTrains(true); this.ctx.toast(`Following ${t.no} ${t.name}`); }
  #pick(e) {
    const r = this.canvas.getBoundingClientRect(), ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1), this.camera);
    const hit = ray.intersectObjects([...this.models.values()].map(m => m.group), true)[0]; if (!hit) return;
    let o = hit.object; while (o && o.userData.no == null) o = o.parent; if (o && o.userData.no !== this.focus) this.#follow(o.userData.no);
  }
  #applyQuality() {
    const q = this.quality, r = this.renderer, sh = this.sunLight.shadow, size = [1024, 2048, 4096][q];
    r.setPixelRatio(Math.min(devicePixelRatio, [0.8, 1, 1.5][q])); this.ao.enabled = q >= 2;
    if (sh.mapSize.x !== size) { sh.mapSize.set(size, size); sh.map?.dispose(); sh.map = null; }
    this.#resize();
  }
  #resize() { const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (!w || !h) return; this.renderer.setSize(w, h, false); this.composer.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
}

const runStart = run => Date.UTC(Math.floor(run / 1e4), Math.floor(run / 100) % 100 - 1, run % 100) - IST;
function dispose(o) { o.traverse(x => { x.geometry?.dispose(); const m = x.material; if (m) (Array.isArray(m) ? m : [m]).forEach(mm => { if (mm.map && !mm.map.userData?.shared) mm.map.dispose?.(); mm.dispose(); }); }); }
// only each car's own paint and the tail lamp are per train; running gear, detail geometry and textures are shared
function disposeTrain(m) { for (const c of m.cars) { c.obj.userData.mats.forEach(mm => mm.dispose()); c.obj.children[0]?.geometry?.dispose(); c.obj.children[1]?.geometry?.dispose(); c.obj.children[2]?.geometry?.dispose(); } m.tail?.material.dispose(); m.group.traverse(o => { if (o.userData.own) o.geometry.dispose(); }); m.letters?.dispose(); m.wheels?.forEach(w => w.dispose()); }
