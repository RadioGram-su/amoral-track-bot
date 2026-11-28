// Звук: только синтез WebAudio. Мягко, органично: гул лампы, «подводный» шум, бульки, стеклянная гармоника.
export class Audio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.last = {};
  }

  // вызывать из обработчика жеста
  unlock() {
    if (!this.enabled) return;
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        const c = this.ctx;
        this.comp = c.createDynamicsCompressor();
        this.comp.threshold.value = -20; this.comp.knee.value = 18; this.comp.ratio.value = 4;
        this.comp.attack.value = 0.004; this.comp.release.value = 0.25;
        this.master = c.createGain(); this.master.gain.value = 0.8;
        this.master.connect(this.comp); this.comp.connect(c.destination);
        this.startAmbient();
      }
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    } catch (e) { this.ctx = null; }
  }

  setEnabled(on) {
    this.enabled = on;
    if (!this.ctx) { if (on) this.unlock(); return; }
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(on ? 0.8 : 0, t, 0.08);
    // выключенный звук не должен держать аудиоконтекст (батарея): мягко гасим и останавливаем
    clearTimeout(this.offT);
    if (!on) this.offT = setTimeout(() => this.suspend(), 400); else this.resume();
  }

  suspend() { try { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => {}); } catch (e) { /* ignore */ } }
  resume() { try { if (this.ctx && this.enabled && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); } catch (e) { /* ignore */ } }

  ok(key, gap) {
    if (!this.ctx || !this.enabled || this.ctx.state !== 'running') return false;
    const t = this.ctx.currentTime;
    if (gap && this.last[key] && t - this.last[key] < gap) return false;
    this.last[key] = t;
    return true;
  }

  noiseBuffer(sec, pink) {
    const c = this.ctx;
    const n = Math.floor(c.sampleRate * sec);
    const buf = c.createBuffer(1, n, c.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      if (!pink) { d[i] = w; continue; }
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
    }
    // мягкая склейка концов петли
    const f = Math.min(2000, n >> 3);
    for (let i = 0; i < f; i++) { const k = i / f; d[i] = d[i] * k + d[n - f + i] * (1 - k); }
    return buf;
  }

  startAmbient() {
    const c = this.ctx;
    this.white = this.noiseBuffer(1.5, false);
    const src = c.createBufferSource();
    src.buffer = this.noiseBuffer(6, true); src.loop = true;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520; lp.Q.value = 0.4;
    const g = c.createGain(); g.gain.value = 0.12;
    const lfo = c.createOscillator(); lfo.frequency.value = 0.06;
    const lfoG = c.createGain(); lfoG.gain.value = 180;
    lfo.connect(lfoG); lfoG.connect(lp.frequency);
    src.connect(lp); lp.connect(g); g.connect(this.master);
    // тёплый гул лампы
    const hum = c.createOscillator(); hum.type = 'sine'; hum.frequency.value = 100;
    const hum2 = c.createOscillator(); hum2.type = 'sine'; hum2.frequency.value = 200.4;
    const hg = c.createGain(); hg.gain.value = 0.012;
    const hg2 = c.createGain(); hg2.gain.value = 0.004;
    hum.connect(hg); hum2.connect(hg2); hg.connect(this.master); hg2.connect(this.master);
    const t = c.currentTime;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.12, t + 3);
    src.start(); lfo.start(); hum.start(); hum2.start();
    this.amb = g;
  }

  tone(freq, dur, { type = 'sine', gain = 0.1, attack = 0.005, glide = 0, delay = 0, pan = 0 } = {}) {
    const c = this.ctx;
    const t = c.currentTime + delay;
    const o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (glide) o.frequency.exponentialRampToValueAtTime(Math.max(30, glide), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let out = g;
    if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; g.connect(p); out = p; }
    o.connect(g); out.connect(this.master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  noise(dur, { freq = 1200, q = 1, type = 'bandpass', gain = 0.05, delay = 0 } = {}) {
    const c = this.ctx;
    const t = c.currentTime + delay;
    const s = c.createBufferSource(); s.buffer = this.white;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master);
    s.start(t, Math.random() * 1.0); s.stop(t + dur + 0.05);
  }

  // стеклянная гармоника: чистые синусы с мягкой атакой и вибрато
  glass(freqs, { gain = 0.05, dur = 1.8, delay = 0 } = {}) {
    const c = this.ctx;
    const t = c.currentTime + delay;
    freqs.forEach((f, i) => {
      const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      const vib = c.createOscillator(); vib.frequency.value = 4.6 + i * 0.3;
      const vg = c.createGain(); vg.gain.value = f * 0.003;
      vib.connect(vg); vg.connect(o.frequency);
      const g = c.createGain();
      const tt = t + i * 0.035;
      g.gain.setValueAtTime(0.0001, tt);
      g.gain.exponentialRampToValueAtTime(gain / (1 + i * 0.35), tt + 0.09);
      g.gain.exponentialRampToValueAtTime(0.0001, tt + dur);
      o.connect(g); g.connect(this.master);
      o.start(tt); vib.start(tt); o.stop(tt + dur + 0.1); vib.stop(tt + dur + 0.1);
    });
  }

  // ---- игровые события ----
  send() { if (!this.ok('send', 0.06)) return; this.tone(430 + Math.random() * 60, 0.13, { gain: 0.16, glide: 150, attack: 0.006 }); this.noise(0.06, { freq: 900, q: 1.4, gain: 0.025 }); }
  bud() { if (!this.ok('bud', 0.09)) return; this.tone(680 + Math.random() * 120, 0.05, { gain: 0.022, glide: 380 }); }
  arrive(own) { if (!this.ok('arr', 0.07)) return; this.tone((own ? 1500 : 1900) + Math.random() * 700, 0.03, { gain: own ? 0.018 : 0.028, glide: 1100 }); }
  lysis() { if (!this.ok('lys', 0.05)) return; this.noise(0.02, { freq: 3400, q: 2, gain: 0.018 }); }
  capture(mine, lost) {
    if (!this.ok('cap', 0.15)) return;
    if (mine) this.glass([523.25, 659.25, 783.99, 1046.5], { gain: 0.06 });
    else if (lost) this.glass([440, 523.25, 659.25, 880], { gain: 0.055 });
    else this.glass([392, 587.33], { gain: 0.018, dur: 1.2 });
  }
  grow() { if (!this.ok('grow', 0.2)) return; [587, 659, 784, 880, 1175].forEach((f, i) => this.tone(f, 0.16, { gain: 0.035, delay: i * 0.07, attack: 0.02 })); }
  ability(kind) {
    if (!this.ok('ab', 0.1)) return;
    if (kind === 'toxin') { this.tone(190, 0.5, { gain: 0.1, glide: 80, attack: 0.03 }); this.noise(0.4, { freq: 300, q: 0.7, type: 'lowpass', gain: 0.05 }); }
    else if (kind === 'antibiotic') { this.tone(950, 0.12, { gain: 0.06, glide: 1500 }); }
    else if (kind === 'nutrient') { this.tone(560, 0.16, { gain: 0.08, glide: 880, attack: 0.01 }); this.tone(330, 0.3, { gain: 0.05, glide: 220, delay: 0.5 }); }
    else if (kind === 'viscosity') {
      const c = this.ctx, t = c.currentTime;
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 98;
      const o2 = c.createOscillator(); o2.type = 'sine'; o2.frequency.value = 147;
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 6;
      f.frequency.setValueAtTime(220, t); f.frequency.linearRampToValueAtTime(900, t + 0.7); f.frequency.linearRampToValueAtTime(200, t + 1.8);
      const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.06, t + 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + 2);
      o.connect(f); o2.connect(f); f.connect(g); g.connect(this.master);
      o.start(t); o2.start(t); o.stop(t + 2.1); o2.stop(t + 2.1);
    }
  }
  splash() { if (!this.ok('spl', 0.1)) return; this.noise(0.5, { freq: 1800, q: 0.6, gain: 0.07 }); this.tone(220, 0.3, { gain: 0.05, glide: 120 }); }
  ui() { if (!this.ok('ui', 0.04)) return; this.tone(1250, 0.035, { gain: 0.03, glide: 900 }); }
  win() { if (!this.ok('end')) return; [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => this.glass([f], { gain: 0.05, dur: 2.2, delay: i * 0.18 })); }
  lose() { if (!this.ok('end')) return; [659.25, 523.25, 440, 349.23].forEach((f, i) => this.glass([f, f * 1.5], { gain: 0.04, dur: 2.2, delay: i * 0.24 })); }
}
