// Звуковой движок «Петри»: весь звук синтезируется WebAudio, внешних файлов нет.
// Тёплый, тихий, «подводный» тембр: синусы, мягкие огибающие, никаких 8-бит и щелчков.
// Правила: атака >= 3 мс, спад экспоненциальный (до MIN, не до нуля), Math.random — только для вариаций звука.

const MIN = 0.0001;       // «ноль» для exponentialRamp (от нуля и к нулю рампа недопустима)
const MASTER = 0.7;       // мягкая мастер-громкость
const AMB = 0.12;         // уровень эмбиента (~12%)
const MAX_VOICES = 24;    // потолок одновременных звуков
const LOW_VOICES = 16;    // выше этого порога мелкие звуки прореживаются
const ST = [0, 1.5, -2, 3.5];                  // сдвиг высоты по штамму, полутона
const PENT = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3];  // пентатоника для капель «прибытия»
const MAJ = [1, 1.25, 1.5, 2];                 // мажорное трезвучие (+ октава)
const MINOR = [1.5, 1.2, 1, 0.5];              // минор вниз: E5 C5 A4 A3
const TRILL = [1, 1.25, 1.5, 1.875, 2.25];     // восходящая трель апгрейда
const WIN = [1, 1.25, 1.5, 2, 2.5];            // G4 B4 D5 G5 B5
const HUM = [[55, 0.6], [110.3, 0.6], [165.6, 0.3], [220.9, 0.12]];  // гармоники гула лампы

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const quiet = (p) => { if (p && typeof p.catch === 'function') p.catch(() => {}); };

// Источник доиграл: когда закончились все источники голоса, отключаем его шину (узлы уйдут в GC).
function ended() {
  const v = this._v;
  this._v = null;
  if (v && --v.n <= 0) { v.bus.disconnect(); if (v.pan) v.pan.disconnect(); }
}

// Рецепты звуков. gap — мин. интервал между вызовами (с), jit — разброс высоты, low — «мелкий» звук.
// f(e, v, t): e — движок, v — голос (v.k множитель высоты, v.s штамм, v.i номер), t — время старта.
const SOUNDS = {
  send: { gap: 0.125, jit: 0.1, low: 1, f(e, v, t) {          // мягкий «чпок»-бульк
    const k = v.k;
    e.tone(v, 'sine', 540 * k, 175 * k, t, 0.004, 0.13, 0.34);
    e.tone(v, 'sine', 1080 * k, 400 * k, t, 0.004, 0.06, 0.03 + 0.025 * v.s);  // обертон окрашивает штамм
    e.noise(v, t, 0.004, 0.05, 0.07, 'bandpass', 950, 450, 1.2);
  } },
  arrive: { gap: 1 / 18, jit: 0.14, low: 1, f(e, v, t) {      // тихий капельный щелчок
    const f = 820 * PENT[v.i % 5] * v.k;
    e.tone(v, 'sine', f * 1.5, f, t, 0.003, 0.05, 0.1);
    e.noise(v, t, 0.003, 0.02, 0.03, 'bandpass', 2600, 1800, 2);
  } },
  lysis: { gap: 1 / 18, jit: 0.2, low: 1, f(e, v, t) {        // едва слышное лопание
    e.noise(v, t, 0.004, 0.06, 0.07, 'lowpass', 800, 260, 0.7);
    e.tone(v, 'sine', 260 * v.k, 120 * v.k, t, 0.004, 0.07, 0.05);
  } },
  capture_win: { f(e, v, t) {                                  // стеклянный мажор
    for (let j = 0; j < 4; j++) e.glass(v, 392 * v.k * MAJ[j], t + j * 0.05, 1.5, j === 3 ? 0.09 : 0.12, 0.02, 0.18 + 0.04 * v.s);
  } },
  capture_loss: { f(e, v, t) {                                 // стеклянный минор вниз
    for (let j = 0; j < 4; j++) e.glass(v, 440 * v.k * MINOR[j], t + j * 0.07, 1.8, 0.11, 0.03, 0.14 + 0.04 * v.s);
  } },
  upgrade: { f(e, v, t) {                                      // восходящая мягкая трель
    const f = 440 * v.k * 2 ** ((v.i % 4) / 6);                // выше уровень — выше основа
    for (let j = 0; j < 5; j++) e.glass(v, f * TRILL[j], t + j * 0.055, 0.4, 0.09 + 0.008 * j, 0.008);
  } },
  spec: { f(e, v, t) {                                         // выбор специализации: два стеклянных тона
    e.glass(v, 523 * v.k, t, 1.1, 0.13);
    e.glass(v, 784 * v.k, t + 0.09, 1.4, 0.11);
    e.noise(v, t, 0.03, 0.25, 0.02, 'bandpass', 3200, 5200, 1.5);
  } },
  toxin: { f(e, v, t) {                                        // вязкое тёмное «уууу» вниз
    const k = v.k, fl = e.filt(v, 'lowpass', 520, 140, t, 1.0, 5);
    e.tone(v, 'sawtooth', 110 * k, 62 * k, t, 0.12, 0.8, 0.2, fl);
    e.tone(v, 'sawtooth', 112.5 * k, 63.5 * k, t, 0.12, 0.8, 0.16, fl);   // расстройка — «биения»
    e.tone(v, 'sine', 55 * k, 40 * k, t, 0.15, 0.7, 0.2);
  } },
  antibiotic: { f(e, v, t) {                                   // капля + всплеск
    const k = v.k;
    e.tone(v, 'sine', 1300 * k, 520 * k, t, 0.003, 0.12, 0.22);
    e.tone(v, 'sine', 330 * k, 190 * k, t + 0.07, 0.01, 0.25, 0.13);
    e.noise(v, t + 0.07, 0.01, 0.4, 0.12, 'bandpass', 2400, 800, 0.9);
  } },
  nutrient: { f(e, v, t) {                                     // питательная капля: «буль» вверх + звон
    const k = v.k;
    e.tone(v, 'sine', 380 * k, 760 * k, t, 0.004, 0.14, 0.28);
    e.glass(v, 1140 * k, t + 0.05, 0.5, 0.05, 0.01);
  } },
  viscosity: { f(e, v, t) {                                    // тягучее «уууу» с медленным фильтром
    const k = v.k, fl = e.filt(v, 'lowpass', 160, 650, t, 0.7, 4);
    fl.frequency.exponentialRampToValueAtTime(200, t + 1.4);
    e.tone(v, 'sawtooth', 92 * k, 74 * k, t, 0.3, 1.0, 0.18, fl);
    e.tone(v, 'triangle', 138 * k, 111 * k, t, 0.3, 1.0, 0.12, fl);
  } },
  phago: { low: 1, f(e, v, t) {                                // мягкий «глоток»
    const k = v.k;
    e.tone(v, 'sine', 300 * k, 120 * k, t, 0.008, 0.12, 0.26);
    e.tone(v, 'sine', 230 * k, 100 * k, t + 0.09, 0.008, 0.14, 0.2);
    e.noise(v, t, 0.01, 0.1, 0.07, 'lowpass', 600, 220, 0.7);
  } },
  ui_tap: { low: 1, gap: 0.03, f(e, v, t) { e.tone(v, 'sine', 700, 560, t, 0.003, 0.05, 0.1); } },
  ui_select: { f(e, v, t) {
    e.glass(v, 587, t, 0.25, 0.09, 0.006);
    e.glass(v, 880, t + 0.06, 0.35, 0.09, 0.006);
  } },
  deny: { f(e, v, t) {                                         // два глухих мягких «бум»
    const fl = e.filt(v, 'lowpass', 450, 450, t, 0.3, 0.7);
    e.tone(v, 'triangle', 190, 140, t, 0.008, 0.14, 0.26, fl);
    e.tone(v, 'triangle', 150, 110, t + 0.1, 0.008, 0.16, 0.22, fl);
  } },
  win: { f(e, v, t) {                                          // спокойная тема: G B D G B (стекло)
    for (let j = 0; j < 5; j++) e.glass(v, 392 * WIN[j], t + j * 0.15, j === 4 ? 2.4 : 1.0, j === 4 ? 0.13 : 0.11, 0.015);
    e.glass(v, 196, t + 0.6, 2.4, 0.08, 0.05);                 // тёплая основа под финальным звуком
  } },
  lose: { f(e, v, t) {                                         // спокойная грустная тема: E D C A + низкий A
    const L = [1.5, 4 / 3, 1.2, 1];
    for (let j = 0; j < 4; j++) e.glass(v, 440 * L[j], t + j * 0.22, j === 3 ? 2.6 : 0.9, 0.1, 0.03, 0.1);
    e.glass(v, 220, t + 0.66, 2.6, 0.09, 0.05, 0.1);
  } },
  menu_open: { f(e, v, t) {                                    // мягкий восходящий «вдох»
    e.noise(v, t, 0.04, 0.2, 0.09, 'bandpass', 350, 1100, 0.8);
    e.tone(v, 'sine', 330, 495, t, 0.01, 0.2, 0.08);
  } },
};

export class AudioEngine {
  constructor() {             // ничего не создаёт в AudioContext до unlock()
    this.ctx = null; this.bus = null; this.out = null;  // контекст, вход мастер-цепочки (компрессор), мастер-громкость
    this._muted = false; this._susp = false; this._tm = 0;
    this._int = 0; this._ai = 0;   // желаемая и применённая интенсивность
    this.amb = null;          // узлы эмбиента
    this.noiseBuf = null;     // общий буфер розового шума
    this.ends = [];           // времена окончания активных звуков (лимит полифонии)
    this.last = {};           // время последнего запуска по имени (троттлинг)
  }

  get muted() { return this._muted; }

  // Вызывать из обработчика pointerdown: создаёт/возобновляет контекст и запускает эмбиент. Идемпотентно.
  unlock() {
    try {
      if (!this.ctx) {
        const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!AC) return;
        let c;
        try { c = new AC({ latencyHint: 'interactive' }); } catch (_) { c = new AC(); }
        const comp = c.createDynamicsCompressor(), out = c.createGain();   // голоса/эмбиент → компрессор → мастер → выход
        comp.threshold.value = -20; comp.knee.value = 22; comp.ratio.value = 5;
        comp.attack.value = 0.006; comp.release.value = 0.25;
        out.gain.value = this._muted ? 0 : MASTER;
        comp.connect(out); out.connect(c.destination);
        this.noiseBuf = this._makeNoise(c);
        this.bus = comp; this.out = out; this.ctx = c;
      }
      if (this._susp) return;
      quiet(this.ctx.resume());                        // из жеста; также выводит из suspended/interrupted
      if (!this._muted) this._ambOn();
    } catch (_) { /* звук не должен ломать игру */ }
  }

  setMuted(m) {
    try {
      this._muted = !!m;
      if (!this.ctx) return;
      if (this._muted) { this._ramp(0); this._ambOff(); }
      else { if (!this._susp) this._ramp(MASTER); this._ambOn(); }
    } catch (_) {}
  }

  // Пауза/сворачивание: плавно глушим мастер и останавливаем контекст.
  suspend() {
    try {
      this._susp = true;
      const c = this.ctx;
      if (!c) return;
      this._ramp(0);
      clearTimeout(this._tm);
      this._tm = setTimeout(() => { if (this._susp) quiet(c.suspend()); }, 120);
    } catch (_) {}
  }

  resume() {
    try {
      this._susp = false;
      clearTimeout(this._tm);
      const c = this.ctx;
      if (!c) return;
      quiet(c.resume());
      if (!this._muted) { this._ramp(MASTER); this._ambOn(); }
    } catch (_) {}
  }

  // Интенсивность боя 0..1: фильтр шума приоткрывается, гул чуть растёт (плавно, без накопления событий).
  setIntensity(v) {
    try {
      this._int = clamp(+v || 0, 0, 1);
      const a = this.amb, t = a && this.ctx.currentTime;
      if (!a || Math.abs(this._int - this._ai) < 0.03) return;
      this._ai = this._int;
      a.lp.frequency.setTargetAtTime(420 + 480 * this._int, t, 0.6);
      a.hum.gain.setTargetAtTime(0.7 + 0.3 * this._int, t, 0.6);
    } catch (_) {}
  }

  // name — имя звука; o: {x 0..1000 → панорама, gain 0..1, strain 0..3, i — номер для вариаций}
  play(name, o) {
    try {
      const c = this.ctx, def = SOUNDS[name];
      if (!c || !def || this._muted || this._susp || c.state !== 'running') return;
      const now = c.currentTime;
      if (def.gap && now - (this.last[name] === undefined ? -9 : this.last[name]) < def.gap) return;  // троттлинг
      const busy = this._busy(now);
      if (busy >= MAX_VOICES || (def.low && busy >= LOW_VOICES)) return;                              // полифония
      this.last[name] = now;
      const v = this._voice(o, def, now + 0.005);
      def.f(this, v, v.t);
      this.ends.push(v.end);
    } catch (_) {}
  }

  // ---------- внутреннее ----------
  _ramp(to) {                  // плавное изменение мастера за 80 мс
    const p = this.out.gain, t = this.ctx.currentTime;
    p.cancelScheduledValues(t); p.setValueAtTime(p.value, t); p.linearRampToValueAtTime(to, t + 0.08);
  }

  _busy(now) {                 // убираем закончившиеся звуки (на месте), возвращаем число активных
    const e = this.ends;
    let j = 0;
    for (let i = 0; i < e.length; i++) if (e[i] > now) e[j++] = e[i];
    e.length = j;
    return j;
  }

  _voice(o, def, t) {          // шина голоса: громкость → (панорама) → компрессор
    const c = this.ctx, s = clamp((o && o.strain) | 0, 0, 3), bus = c.createGain();
    bus.gain.value = o && Number.isFinite(o.gain) ? clamp(o.gain, 0, 1) : 1;
    const pan = o && Number.isFinite(o.x) && c.createStereoPanner ? c.createStereoPanner() : null;
    if (pan) { pan.pan.value = clamp(o.x / 500 - 1, -1, 1) * 0.8; bus.connect(pan); pan.connect(this.bus); }
    else bus.connect(this.bus);
    const jit = def.jit ? 1 + (Math.random() - 0.5) * def.jit : 1;   // небольшая вариация высоты
    return { c, t, bus, pan, n: 0, end: t, s, i: Math.max(0, (o && o.i) | 0), k: 2 ** (ST[s] / 12) * jit };
  }

  _run(v, s, t0, t1, off) {    // старт/стоп источника, учёт его в голосе
    s._v = v; s.onended = ended;
    if (off === undefined) s.start(t0); else s.start(t0, off);
    s.stop(t1);
    v.n++;
    if (t1 > v.end) v.end = t1;
  }

  _env(c, t, a, d, g) {        // атака >= 3 мс (линейная), спад экспоненциальный до MIN
    const e = c.createGain(), p = e.gain;
    p.setValueAtTime(MIN, t); p.linearRampToValueAtTime(Math.max(g, MIN), t + a); p.exponentialRampToValueAtTime(MIN, t + a + d);
    return e;
  }

  // Тон: осциллятор f→f1 с огибающей; dest — общий фильтр (по умолчанию шина голоса).
  tone(v, type, f, f1, t, a, d, g, dest) {
    const c = v.c, o = c.createOscillator();
    a = Math.max(a, 0.003);
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (f1 !== f) o.frequency.exponentialRampToValueAtTime(f1, t + a + d);
    const e = this._env(c, t, a, d, g);
    o.connect(e); e.connect(dest || v.bus);
    this._run(v, o, t, t + a + d + 0.04);
  }

  // Шум из общего буфера (случайное смещение) через фильтр с огибающей.
  noise(v, t, a, d, g, type, f, f1, q) {
    const c = v.c, s = c.createBufferSource(), buf = this.noiseBuf;
    a = Math.max(a, 0.003);
    const e = this._env(c, t, a, d, g);
    s.buffer = buf;
    s.connect(this.filt(v, type, f, f1, t, a + d, q, e)); e.connect(v.bus);
    this._run(v, s, t, t + a + d + 0.04, Math.random() * Math.max(0, buf.duration - a - d - 0.2));
  }

  filt(v, type, f, f1, t, d, q, dest) {
    const fl = v.c.createBiquadFilter();
    fl.type = type; fl.Q.value = q; fl.frequency.setValueAtTime(f, t);
    if (f1 !== f) fl.frequency.exponentialRampToValueAtTime(f1, t + d);
    fl.connect(dest || v.bus);
    return fl;
  }

  // Стеклянная гармоника: чистая основа + тихий быстро гаснущий обертон (br — его доля).
  glass(v, f, t, d, g, a = 0.02, br = 0.2) {
    this.tone(v, 'sine', f, f, t, a, d, g);
    this.tone(v, 'sine', f * 2.005, f * 2.005, t, a, d * 0.45, g * br);
  }

  // Розовый шум (Пол Келлет) 3 с, края сшиты кроссфейдом — для бесшовного цикла эмбиента.
  _makeNoise(c) {
    const n = (c.sampleRate * 3) | 0, X = 4096, x = new Float32Array(n + X);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < x.length; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      x[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
    const buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
    d.set(x.subarray(0, n));
    for (let k = 0; k < X; k++) {
      const p = (k / X) * Math.PI / 2;
      d[k] = x[k] * Math.sin(p) + x[n + k] * Math.cos(p);
    }
    return buf;
  }

  // Эмбиент: гул лампы (гармоники сети через lowpass) + «подводный» розовый шум с медленной модуляцией.
  _ambOn() {
    const c = this.ctx;
    if (!c || this.amb) return;
    const t = c.currentTime, g = c.createGain(), srcs = [];
    g.gain.setValueAtTime(MIN, t);
    g.gain.exponentialRampToValueAtTime(AMB, t + 2.5);           // мягкое появление
    g.connect(this.bus);
    const start = (s, off) => { srcs.push(s); if (off === undefined) s.start(t); else s.start(t, off); };
    const lfo = (f, depth, param) => {                           // медленный LFO на параметр
      const o = c.createOscillator(), d = c.createGain();
      o.frequency.value = f; d.gain.value = depth;
      o.connect(d); d.connect(param); start(o);
    };
    const hum = c.createGain(), hl = c.createBiquadFilter();
    hum.gain.value = 0.7; hl.type = 'lowpass'; hl.frequency.value = 320; hl.connect(hum); hum.connect(g);
    for (const [f, lvl] of HUM) {
      const o = c.createOscillator(), og = c.createGain();
      o.frequency.value = f; og.gain.value = lvl;
      o.connect(og); og.connect(hl); start(o);
    }
    lfo(0.11, 0.12, hum.gain);                                   // лёгкая «дрожь» лампы
    const ns = c.createBufferSource(), lp = c.createBiquadFilter(), ng = c.createGain();
    ns.buffer = this.noiseBuf; ns.loop = true;
    lp.type = 'lowpass'; lp.frequency.value = 420; lp.Q.value = 0.8; ng.gain.value = 0.8;
    ns.connect(lp); lp.connect(ng); ng.connect(g);
    start(ns, Math.random() * 2);
    lfo(0.05, 140, lp.frequency);                                // «дыхание» среза
    lfo(0.083, 0.2, ng.gain);                                    // медленные «волны» громкости
    this.amb = { g, srcs, lp, hum };
    this._ai = -1;                                               // применить текущую интенсивность
    this.setIntensity(this._int);
  }

  _ambOff() {
    const a = this.amb, c = this.ctx;
    if (!a) return;
    this.amb = null;
    const t = c.currentTime, p = a.g.gain;
    p.cancelScheduledValues(t); p.setValueAtTime(Math.max(p.value, MIN), t); p.exponentialRampToValueAtTime(MIN, t + 0.08);
    a.srcs[0].onended = () => a.g.disconnect();
    for (const s of a.srcs) s.stop(t + 0.1);
  }
}
