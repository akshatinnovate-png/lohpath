// Train effects: diesel exhaust from the stack (thicker when pulling away), pantograph arcing at night (sparks and a
// blue-white flash, more often in rain and fog), all as world-space particles so the smoke trails behind a moving train.
import * as THREE from 'three';

class Pool {
  constructor(n, { additive, soft }) {
    this.n = n; this.p = new Float32Array(n * 3); this.v = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n); this.size = new Float32Array(n); this.grow = new Float32Array(n);
    this.col = new Float32Array(n * 3); this.alpha = new Float32Array(n); this.a0 = new Float32Array(n); this.drag = new Float32Array(n); this.grav = new Float32Array(n); this.next = 0;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.p, 3)); g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('tint', new THREE.BufferAttribute(this.col, 3)); g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1));
    this.u = { px: { value: 600 }, light: { value: 1 } };
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `#include <common>
#include <logdepthbuf_pars_vertex>
attribute float size, alpha; attribute vec3 tint; uniform float px; varying vec3 vC; varying float vA;
void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(size * px / -mv.z, 0.0, 300.0); vC = tint; vA = alpha;
#include <logdepthbuf_vertex>
}`,
      fragmentShader: `#include <common>
#include <logdepthbuf_pars_fragment>
uniform float light; varying vec3 vC; varying float vA;
void main() {
#include <logdepthbuf_fragment>
  vec2 q = gl_PointCoord - 0.5; float r = length(q) * 2.0; if (r > 1.0 || vA < 0.002) discard;
  float a = ${soft ? 'exp(-r * r * 2.5) * (0.75 + 0.25 * fract(sin(dot(floor(gl_PointCoord * 6.0), vec2(12.9, 78.2))) * 437.5))' : 'smoothstep(1.0, 0.0, r)'};
  gl_FragColor = vec4(vC * ${additive ? '1.0' : 'light'}, a * vA); }` }));
    this.points.frustumCulled = false;
  }
  emit(x, y, z, vx, vy, vz, life, size, grow, rgb, a0, drag = 0.5, grav = 0) {
    const i = this.next; this.next = (i + 1) % this.n;
    this.p.set([x, y, z], 3 * i); this.v.set([vx, vy, vz], 3 * i); this.life[i] = life; this.max[i] = life; this.size[i] = size; this.grow[i] = grow; this.col.set(rgb, 3 * i); this.a0[i] = a0; this.alpha[i] = a0; this.drag[i] = drag; this.grav[i] = grav;
  }
  step(dt, wind) {
    for (let i = 0; i < this.n; i++) { if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
      this.life[i] -= dt; const f = Math.max(0, this.life[i] / this.max[i]), d = Math.exp(-this.drag[i] * dt);
      this.v[3 * i] = this.v[3 * i] * d + wind.x * (1 - d); this.v[3 * i + 1] = this.v[3 * i + 1] * d - this.grav[i] * dt; this.v[3 * i + 2] = this.v[3 * i + 2] * d + wind.y * (1 - d);
      for (let k = 0; k < 3; k++) this.p[3 * i + k] += this.v[3 * i + k] * dt;
      this.size[i] += this.grow[i] * dt; this.alpha[i] = this.a0[i] * (this.grav[i] ? f : Math.min(1, (1 - f) * 6) * f); }
    const g = this.points.geometry; for (const k of ['position', 'size', 'alpha', 'tint']) g.attributes[k].needsUpdate = true;
  }
}

export class TrainFx {
  constructor(scene) {
    this.smoke = new Pool(1400, { additive: false, soft: true }); this.sparks = new Pool(500, { additive: true, soft: false });
    scene.add(this.smoke.points, this.sparks.points);
    this.flash = new THREE.PointLight(0xbfd8ff, 0, 60, 1.6); scene.add(this.flash); this.flashT = 0;
    this.wind = new THREE.Vector2(1.2, 0.4); this.prev = new Map(); this.v = new THREE.Vector3();
  }
  // models: the train models in view; camera for distance culling; k: { night, rain, fog, light }
  update(dt, models, camera, k) {
    dt = Math.min(dt, 0.1); const cam = camera.position;
    for (const m of models) {
      if (!m.group.visible) continue; const st = m.state, v = st?.v || 0;
      // throttle: how hard the engine works, from the change in speed (and a base load when moving)
      const pv = this.prev.get(m) ?? v, acc = (v - pv) / Math.max(dt, 1e-3); this.prev.set(m, v); const throttle = Math.max(0, Math.min(1, 0.25 + acc * 0.6 + (v > 5 ? 0.25 : 0)));
      for (const s of m.stacks) { const w = s.car.localToWorld(this.v.copy(s.pos)); if (w.distanceTo(cam) > 1500) continue;
        const rate = 18 + 70 * throttle, n = rate * dt + Math.random(); for (let i = 0; i < Math.floor(n); i++) { const g = 0.16 - 0.1 * throttle + Math.random() * 0.05;
          this.smoke.emit(w.x + (Math.random() - 0.5) * 0.3, w.y, w.z + (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.6, 3 + 3 * throttle, (Math.random() - 0.5) * 0.6, 3.5 + Math.random() * 2.5, 0.7, 1.6 + Math.random(), [g, g, g * 1.05], 0.55 + 0.3 * throttle, 0.6); } }
      // pantograph arcs: random, more in wet or foggy air and at speed; bright enough to matter mostly at night
      if (v > 8) for (const p of m.pans) { const w = p.car.localToWorld(this.v.copy(p.pos)); if (w.distanceTo(cam) > 900) continue;
        const chance = (0.05 + 0.6 * k.rain + 0.35 * k.fog) * dt * (0.4 + k.night);
        if (Math.random() < chance) { const n = 8 + Math.floor(Math.random() * 16);
          for (let i = 0; i < n; i++) this.sparks.emit(w.x, w.y, w.z, (Math.random() - 0.5) * 5, Math.random() * 3, (Math.random() - 0.5) * 5, 0.25 + Math.random() * 0.4, 0.09, 0, [1.6, 1.3 + Math.random() * 0.5, 0.9 + Math.random()], 1, 0.3, 9.8);
          if (w.distanceTo(cam) < 500) { this.flash.position.copy(w); this.flashT = 0.06 + Math.random() * 0.06; } } }
    }
    for (const m of this.prev.keys()) if (!models.includes(m)) this.prev.delete(m);
    this.flashT -= dt; this.flash.intensity = this.flashT > 0 ? 900 * (0.5 + 0.5 * Math.random()) * (0.3 + k.night) : 0;
    this.smoke.u.light.value = k.light; this.smoke.u.px.value = this.sparks.u.px.value = window.innerHeight * 0.9;
    this.smoke.step(dt, this.wind); this.sparks.step(dt, { x: 0, y: 0 });
  }
}
