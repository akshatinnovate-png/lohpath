// Sound for the 3D view, all synthesised with Web Audio (no recordings):
//  - wheels: rumble that rises with speed, and the "da-dum ... da-dum" of axle pairs over rail joints. ICF coaches
//    on jointed rail click every 13 m; LHB stock rides welded rail, so the joints are rare and the hum is smoother
//  - the two-tone horn, sounded at whistle boards before level crossings (H plays it for the followed train)
//  - the rush of air when another train passes close, and the rain, thunder that arrives late from far strikes,
//    crickets at night, and on spring and summer mornings the rising call of the koel
// It starts on the first click or key press (browsers don't allow sound before that), and remembers on/off.
export class Sound {
  constructor() { this.on = localStorage.getItem('snd3d') !== 'off'; this.ac = null; this.t = 0; this.nextJoint = 0; this.nextKoel = 8; this.nextChirp = 0; }
  start() {
    if (this.ac || !this.on) return; const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const ac = this.ac = new AC(), out = this.out = ac.createGain(); out.gain.value = 0.9;
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 4; out.connect(comp).connect(ac.destination);
    // one long buffer each of white and brown noise, looped by every noise source
    const N = ac.sampleRate * 3, white = ac.createBuffer(1, N, ac.sampleRate), brown = ac.createBuffer(1, N, ac.sampleRate), w = white.getChannelData(0), b = brown.getChannelData(0);
    let last = 0; for (let i = 0; i < N; i++) { w[i] = Math.random() * 2 - 1; last = (last + 0.02 * w[i]) / 1.02; b[i] = last * 3.5; }
    this.white = white; this.brown = brown;
    const bed = (buf, type, f, q = 0.7) => { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; s.loopStart = Math.random(); const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = ac.createGain(); g.gain.value = 0; s.connect(fl).connect(g).connect(out); s.start(); return { fl, g }; };
    this.roll = bed(brown, 'lowpass', 300); this.hiss = bed(white, 'bandpass', 2200, 0.5); this.rain = bed(white, 'highpass', 900); this.rainLow = bed(brown, 'lowpass', 500);
    // crickets: a 4.6 kHz tone pulsed in trills
    const cr = ac.createOscillator(), am = ac.createOscillator(), amg = ac.createGain(), crg = ac.createGain(); cr.frequency.value = 4600; am.frequency.value = 28; amg.gain.value = 0.5;
    const off = ac.createConstantSource(); off.offset.value = 0.5; this.crick = ac.createGain(); this.crick.gain.value = 0; am.connect(amg).connect(crg.gain); off.connect(crg.gain); cr.connect(crg).connect(this.crick).connect(out); cr.start(); am.start(); off.start();
    const trill = ac.createOscillator(), tg = ac.createGain(), tr = ac.createGain(); trill.type = 'square'; trill.frequency.value = 1.6; tg.gain.value = 0.5; tr.gain.value = 0.5;
    crg.disconnect(); crg.connect(tr).connect(this.crick); trill.connect(tg).connect(tr.gain); trill.start();   // trills: on, off, on
  }
  toggle() { this.on = !this.on; localStorage.setItem('snd3d', this.on ? 'on' : 'off'); if (this.on) { this.start(); this.ac?.resume(); } else this.ac?.suspend(); return this.on; }
  #env(node, t0, a, peak, hold, rel) { const g = node.gain; g.cancelScheduledValues(t0); g.setValueAtTime(0.0001, t0); g.exponentialRampToValueAtTime(peak, t0 + a); g.setValueAtTime(peak, t0 + a + hold); g.exponentialRampToValueAtTime(0.0001, t0 + a + hold + rel); }
  #burst(t0, f, q, peak, dur, buf = this.white, type = 'bandpass') { const ac = this.ac, s = ac.createBufferSource(); s.buffer = buf; const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = ac.createGain();
    s.connect(fl).connect(g).connect(this.out); this.#env(g, t0, 0.002, peak, 0.004, dur); s.start(t0, Math.random() * 2); s.stop(t0 + dur + 0.1); return { fl, g }; }
  // a rail joint under one axle: a metallic tick and a low thump
  #click(t0, k) { this.#burst(t0, 1900 + Math.random() * 500, 2.5, 0.25 * k, 0.05); this.#burst(t0, 110, 1, 0.7 * k, 0.09, this.brown, 'lowpass'); }

  // Two-tone horn: a high blast then a lower one (long for crossings), quieter and duller with distance
  horn(dist = 0, long = true) {
    if (!this.ac || !this.on) return; const ac = this.ac, t0 = ac.currentTime + dist / 343, k = Math.min(1, 60 / (40 + dist)), lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900 + 3500 * k; lp.connect(this.out);
    const tone = (fs, t, d) => { const g = ac.createGain(); g.connect(lp); this.#env(g, t, 0.05, 0.16 * k, d, 0.18);
      for (const f of fs) for (const det of [-3, 4]) { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det; o.connect(g); o.start(t); o.stop(t + d + 0.3); } };
    tone([466, 587], t0, long ? 0.9 : 0.35); tone([370, 466], t0 + (long ? 1.0 : 0.45), long ? 1.3 : 0.4);
  }
  thunder(dist) {
    if (!this.ac || !this.on) return; const t0 = this.ac.currentTime + dist / 343, k = Math.min(1, 2500 / (dist + 800));
    if (dist < 2500) this.#burst(t0, 900, 0.6, 0.35 * k, 0.4);                      // the crack, only when close
    for (let i = 0; i < 5; i++) { const b = this.#burst(t0 + i * 0.35 + Math.random() * 0.3, 90 + Math.random() * 80, 0.8, 0.9 * k * (1 - i * 0.15), 1.6 + Math.random() * 1.5, this.brown, 'lowpass'); void b; }
  }
  whoosh(dist, v) {
    if (!this.ac || !this.on) return; const t0 = this.ac.currentTime, k = Math.min(1, 30 / (10 + dist)) * Math.min(1, v / 60), b = this.#burst(t0, 300, 0.7, 0.9 * k, 2.2, this.white, 'bandpass');
    b.fl.frequency.setValueAtTime(300, t0); b.fl.frequency.linearRampToValueAtTime(1400, t0 + 0.6); b.fl.frequency.linearRampToValueAtTime(250, t0 + 2.2);
  }
  // s: { v (km/h of the train nearest the camera), d (its distance), icf, rain, night, day, koel (season and hour fit) }
  update(dt, s) {
    if (!this.ac || !this.on) return; const ac = this.ac, now = ac.currentTime, set = (p, v) => p.setTargetAtTime(v, now, 0.25);
    const near = Math.min(1, 50 / (20 + s.d)), vv = Math.min(1, s.v / 130);
    set(this.roll.g.gain, 0.9 * near * Math.min(1, s.v / 25) * (0.4 + 0.6 * vv)); set(this.roll.fl.frequency, 140 + 380 * vv);
    set(this.hiss.g.gain, 0.12 * near * vv * vv); set(this.rain.g.gain, 0.22 * s.rain); set(this.rainLow.g.gain, 0.35 * s.rain);
    set(this.crick.gain, 0.012 * s.night * (1 - s.rain));
    // rail joints: count metres run by the nearest train
    const ms = s.v / 3.6; this.t += dt;
    if (ms > 1.5 && near > 0.08) { this.nextJoint -= ms * dt;
      if (this.nextJoint <= 0) { this.nextJoint += s.icf ? 13 : 130 + Math.random() * 120; const k = near * (s.icf ? 1 : 0.5) * Math.min(1, ms / 8), ax = 2.9 / ms, bg = 7.1 / ms;
        for (const dt0 of [0, ax, bg, bg + ax]) this.#click(now + 0.02 + dt0, k * (0.7 + 0.3 * Math.random())); } }
    else this.nextJoint = Math.random() * 13;
    // the koel: "ku-oo", each call higher and more urgent, then silence
    this.nextKoel -= dt;
    if (s.koel > 0 && s.rain < 0.2 && this.nextKoel <= 0) { this.nextKoel = 25 + Math.random() * 50; const n = 3 + Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i++) { const t0 = now + i * (1.1 - i * 0.07), f = 640 + i * 70, o = ac.createOscillator(), g = ac.createGain(); o.type = 'sine';
        o.frequency.setValueAtTime(f * 0.92, t0); o.frequency.linearRampToValueAtTime(f, t0 + 0.12); o.frequency.setValueAtTime(f * 1.32, t0 + 0.24); o.frequency.linearRampToValueAtTime(f * 1.36, t0 + 0.5);
        o.connect(g).connect(this.out); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.05 * s.koel, t0 + 0.05); g.gain.setValueAtTime(0.05 * s.koel, t0 + 0.16);
        g.gain.exponentialRampToValueAtTime(0.004, t0 + 0.21); g.gain.exponentialRampToValueAtTime(0.06 * s.koel, t0 + 0.27); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.55); o.start(t0); o.stop(t0 + 0.6); } }
    // small birds by day
    this.nextChirp -= dt;
    if (s.day > 0.5 && s.rain < 0.2 && this.nextChirp <= 0) { this.nextChirp = 2 + Math.random() * 7; const t0 = now, n = 2 + Math.floor(Math.random() * 4), f = 2800 + Math.random() * 1800;
      for (let i = 0; i < n; i++) { const o = ac.createOscillator(), g = ac.createGain(), t = t0 + i * 0.11; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 1.4, t + 0.06); o.connect(g).connect(this.out);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.018 * s.day, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08); o.start(t); o.stop(t + 0.1); } }
  }
}
