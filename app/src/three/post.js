// Post effects for depth: screen-space ambient occlusion from the (logarithmic) depth buffer, a depth-aware blur,
// and a final grade (contrast, saturation, vignette). Written for three's EffectComposer.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

const linear = /* glsl */`
uniform sampler2D tDepth; uniform float logFar; uniform mat4 projInv; uniform vec2 res;
// logarithmic depth buffer: depth = log2(1 + w) / log2(far + 1)  ->  w = (far + 1)^depth - 1
float viewZ(vec2 uv) { float d = texture2D(tDepth, uv).x; return exp2(d * logFar) - 1.0; }
vec3 viewPos(vec2 uv) { float w = viewZ(uv); vec4 p = projInv * vec4(uv * 2.0 - 1.0, 0.5, 1.0); p.xyz /= p.w; return p.xyz * (w / -p.z); }
`;

const aoFrag = /* glsl */`
varying vec2 vUv; uniform float radius, strength, time; uniform mat4 proj; ${linear}
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  float d = texture2D(tDepth, vUv).x; if (d >= 0.9999) { gl_FragColor = vec4(1.0); return; }
  vec3 P = viewPos(vUv), N = normalize(cross(dFdx(P), dFdy(P)));
  float r = radius * clamp(-P.z / 60.0, 0.25, 12.0);             // world radius grows with distance: contact shading near, valleys far
  vec4 c = proj * vec4(P + vec3(r, 0.0, 0.0), 1.0); float sr = abs(c.x / c.w * 0.5 + 0.5 - vUv.x);
  float ao = 0.0, a0 = hash(gl_FragCoord.xy) * 6.2831;
  for (int i = 0; i < 12; i++) {
    float f = (float(i) + 0.5) / 12.0, a = a0 + float(i) * 2.39996;
    vec2 uv = vUv + vec2(cos(a), sin(a)) * sr * f;
    vec3 S = viewPos(uv) - P; float l = length(S);
    ao += max(0.0, dot(N, S / l) - 0.08) * smoothstep(1.0, 0.0, l / (r * 1.6));
  }
  gl_FragColor = vec4(vec3(clamp(1.0 - strength * ao / 12.0 * 2.2, 0.0, 1.0)), 1.0);
}`;

const blurFrag = /* glsl */`
varying vec2 vUv; uniform sampler2D tAO, tColor; uniform float exposureAO; ${linear}
void main() {
  float z0 = viewZ(vUv), sum = 0.0, wsum = 0.0;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    vec2 uv = vUv + vec2(x, y) * 1.5 / res; float z = viewZ(uv), w = 1.0 / (1e-3 + abs(z - z0) / max(z0, 1.0) * 40.0);
    sum += texture2D(tAO, uv).r * w; wsum += w; }
  float ao = sum / wsum; vec4 col = texture2D(tColor, vUv);
  gl_FragColor = vec4(col.rgb * mix(1.0, ao, exposureAO), col.a);
}`;

const vert = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

export class AOPass extends Pass {
  constructor(camera, depthTexture) {
    super(); this.camera = camera; this.depth = depthTexture; this.enabled = true; this.strength = 1;
    const common = () => ({ tDepth: { value: depthTexture }, logFar: { value: 1 }, projInv: { value: new THREE.Matrix4() }, res: { value: new THREE.Vector2(1, 1) } });
    this.aoMat = new THREE.ShaderMaterial({ uniforms: { ...common(), radius: { value: 2.2 }, strength: { value: 1 }, time: { value: 0 }, proj: { value: new THREE.Matrix4() } }, vertexShader: vert, fragmentShader: aoFrag });
    this.blurMat = new THREE.ShaderMaterial({ uniforms: { ...common(), tAO: { value: null }, tColor: { value: null }, exposureAO: { value: 1 } }, vertexShader: vert, fragmentShader: blurFrag });
    this.rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    this.quad = new FullScreenQuad(this.aoMat);
  }
  setSize(w, h) { this.rt.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1)); for (const m of [this.aoMat, this.blurMat]) m.uniforms.res.value.set(w, h); }
  render(renderer, writeBuffer, readBuffer) {
    const cam = this.camera;
    for (const m of [this.aoMat, this.blurMat]) { m.uniforms.tDepth.value = readBuffer.depthTexture; m.uniforms.logFar.value = Math.log2(cam.far + 1); m.uniforms.projInv.value.copy(cam.projectionMatrixInverse); }
    this.aoMat.uniforms.strength.value = this.strength; this.aoMat.uniforms.proj.value.copy(cam.projectionMatrix);
    renderer.setRenderTarget(this.rt); this.quad.material = this.aoMat; this.quad.render(renderer);
    this.blurMat.uniforms.tAO.value = this.rt.texture; this.blurMat.uniforms.tColor.value = readBuffer.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.quad.material = this.blurMat; this.quad.render(renderer);
  }
}

// Final grade in display space: gentle S-curve, saturation, warm/cool split and a vignette
export class GradePass extends Pass {
  constructor() {
    super();
    // rain: drops on the lens that refract the picture and slide down; haze: flatter contrast and a tint (fog, dust)
    this.mat = new THREE.ShaderMaterial({ uniforms: { tColor: { value: null }, contrast: { value: 1.1 }, saturation: { value: 1.12 }, vignette: { value: 0.28 }, warm: { value: 0.03 },
      rain: { value: 0 }, time: { value: 0 }, aspect: { value: 1 }, haze: { value: 0 }, hazeColor: { value: new THREE.Color(0.8, 0.8, 0.8) } }, vertexShader: vert,
      fragmentShader: /* glsl */`varying vec2 vUv; uniform sampler2D tColor; uniform float contrast, saturation, vignette, warm, rain, time, aspect, haze; uniform vec3 hazeColor;
      float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      vec3 drops(vec2 uv, vec2 grid, float speed, float density) {          // xy: refraction offset, z: drop mask
        vec2 g = uv * grid, id = floor(g), f = fract(g) - 0.5; float h = h1(id);
        if (h > density) return vec3(0.0);
        float slide = fract(h1(id + 3.7) * 7.0 - time * speed * (0.2 + h));   // slow drops creep, some run
        vec2 c = vec2((h1(id + 1.3) - 0.5) * 0.6, 0.45 - slide * 0.9);
        vec2 d = (f - c) * vec2(1.0, 1.35); float r = 0.13 + 0.12 * h1(id + 9.1), m = smoothstep(r, r * 0.55, length(d));
        float trail = 0.0;
        return vec3(d * m * 0.9 / grid, max(m, trail)); }
      void main() {
        vec2 uv = vUv; float dm = 0.0;
        if (rain > 0.01) { vec2 a = vec2(aspect, 1.0); vec3 d1 = drops(uv * a, vec2(9.0, 5.0), 0.05, rain * 0.22), d2 = drops(uv * a + 4.0, vec2(22.0, 12.0), 0.1, rain * 0.28);
          uv -= (d1.xy + d2.xy) * 1.1; dm = max(d1.z, d2.z * 0.7); }   // a drop is a small lens: it shows the scene bent and flipped
        vec3 c = texture2D(tColor, uv).rgb;
        if (rain > 0.01) { c = mix(c, c * 1.04 + 0.015, dm * 0.35); }   // out of focus: just a faint, slightly brighter smear
        c = mix(c, hazeColor * (0.55 + 0.45 * dot(c, vec3(0.33))), haze);
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, saturation * (1.0 - 0.35 * haze));
        c = clamp((c - 0.5) * contrast * (1.0 - 0.25 * haze) + 0.5, 0.0, 1.0); c = mix(c, c * c * (3.0 - 2.0 * c), 0.25);
        c += vec3(warm, warm * 0.3, -warm) * (l - 0.35);                     // warm highlights, cool shadows
        vec2 q = vUv - 0.5; c *= 1.0 - vignette * smoothstep(0.25, 0.85, dot(q, q) * 2.2);
        gl_FragColor = vec4(c, 1.0); }` });
    this.quad = new FullScreenQuad(this.mat);
  }
  render(renderer, writeBuffer, readBuffer) { this.mat.uniforms.tColor.value = readBuffer.texture; renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.quad.render(renderer); }
}
