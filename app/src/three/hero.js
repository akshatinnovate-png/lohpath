// A hero picture of a train type for the details sheet: our own model of that class (loco and livery), rendered once
// in a studio at golden hour on a stretch of ballasted track, then kept as an image. No photos, so nothing to license.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildTrain, setNight } from './trainmodel.js';

const cache = new Map();
let renderer;

export async function heroImage(clsKey, { w = 1280, h = 720, from = [14, 4.2, 15.5], look = [-10, 2.4, 0], fov = 30, night = 0, cars = 5, info = null } = {}) {
  const key = JSON.stringify([clsKey, w, h, from, look, fov, night, cars, info]); if (cache.has(key)) return cache.get(key);
  renderer ||= new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: false });
  const r = renderer; r.setPixelRatio(1); r.setSize(w, h, false); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.95;
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene(), pm = new THREE.PMREMGenerator(r);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.55;

  // backdrop: deep teal gradient with a warm glow low behind the train
  const bg = document.createElement('canvas'); bg.width = 16; bg.height = 256; const g = bg.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#0b1d1a'); gr.addColorStop(0.55, '#24413a'); gr.addColorStop(0.72, '#6b5a43'); gr.addColorStop(1, '#0b1512'); g.fillStyle = gr; g.fillRect(0, 0, 16, 256);
  const bgt = new THREE.CanvasTexture(bg); bgt.colorSpace = THREE.SRGBColorSpace; scene.background = bgt;
  scene.fog = new THREE.Fog(0x1c2f2a, 60, 190);

  // ground, ballast bed and rails
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshStandardMaterial({ color: 0x2c3a2f, roughness: 1 })); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  const bed = new THREE.Mesh(new THREE.BoxGeometry(400, 0.5, 5.2), new THREE.MeshStandardMaterial({ color: 0x6f6a62, roughness: 1 })); bed.position.y = 0.25; bed.receiveShadow = true; scene.add(bed);
  const sl = new THREE.InstancedMesh(new THREE.BoxGeometry(0.26, 0.18, 2.75), new THREE.MeshStandardMaterial({ color: 0x5c5650, roughness: 0.95 }), 640);
  const o = new THREE.Object3D(); for (let i = 0; i < 640; i++) { o.position.set(-200 + i * 0.625, 0.56, 0); o.updateMatrix(); sl.setMatrixAt(i, o.matrix); } sl.receiveShadow = true; scene.add(sl);
  for (const z of [-0.84, 0.84]) { const rail = new THREE.Mesh(new THREE.BoxGeometry(400, 0.17, 0.08), new THREE.MeshStandardMaterial({ color: 0xb9bcc2, metalness: 0.9, roughness: 0.3 })); rail.position.set(0, 0.74, z); scene.add(rail); }

  // the train: loco and the first coaches, laid along +x with the nose toward the camera
  const tr = buildTrain(clsKey, { focus: true, info }); let x = 0; if (night) setNight(tr, night);
  tr.cars.slice(...(cars < 0 ? [cars] : [0, cars])).forEach(c => { c.obj.position.set(x - c.len / 2, 0.83, 0); if (c.obj.userData.flip) c.obj.rotation.y = Math.PI; c.obj.userData.low.visible = false; c.obj.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } }); scene.add(c.obj); x -= c.len + c.gap; });

  // golden-hour key from behind-left, cool fill, rim
  const sun = new THREE.DirectionalLight(0xffc58a, 3.4); sun.position.set(-40, 22, -30); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -60, right: 30, top: 25, bottom: -25, near: 1, far: 150 }); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.04;
  const fill = new THREE.DirectionalLight(0x9fc6d8, 0.9); fill.position.set(30, 14, 40);
  const rim = new THREE.DirectionalLight(0xfff0dd, 1.4); rim.position.set(-10, 8, 30);
  scene.add(sun, fill, rim, new THREE.HemisphereLight(0x9cb8c0, 0x2a2a22, 0.35));

  const cam = new THREE.PerspectiveCamera(fov, w / h, 0.1, 600); cam.position.set(...from); cam.lookAt(...look);
  r.render(scene, cam);
  const url = r.domElement.toDataURL('image/jpeg', 0.92);
  // train materials are shared with the 3D view, so only the studio's own resources are freed
  scene.environment.dispose(); pm.dispose(); bgt.dispose();
  cache.set(key, url); return url;
}
