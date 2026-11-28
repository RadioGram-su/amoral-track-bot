// Звук: только синтез WebAudio, мягкий и органичный. Контекст — по первому жесту пользователя.
// Вибрация — navigator.vibrate в try/catch; отключается настройкой.
import * as storage from './storage.js';

let ctx = null;
let master = null;
let ambientGain = null;
let lastPlay = {};
let on = true;

export function ensure() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    master = ctx.createGain();
    master.gain.value = on ? 0.9 : 0;
    master.connect(comp);
    comp.connect(ctx.destination);
    startAmbient();
  } catch (e) {
    ctx = null;
  }
  return ctx;
}

function startAmbient() {
  // Тихий гул лампы и подводный розовый шум через lowpass с медленной модуляцией (~12% громкости).
  const len = ctx.sampleRate * 2;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 260;
  ambientGain = ctx.createGain();
  ambientGain.gain.value = 0.12;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.07;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 0.04;
  lfo.connect(lfoGain);
  lfoGain.connect(ambientGain.gain);
  src.connect(lp);
  lp.connect(ambientGain);
  ambientGain.connect(master);
  const hum = ctx.createOscillator();
  hum.type = 'sine';
  hum.frequency.value = 50;
  const hg = ctx.createGain();
  hg.gain.value = 0.012;
  hum.connect(hg);
  hg.connect(master);
  src.start();
  lfo.start();
  hum.start();
}

export function setOn(v) {
  on = v;
  if (master && ctx) master.gain.setTargetAtTime(v ? 0.9 : 0, ctx.currentTime, 0.05);
}

function tone(freq, dur, vol, type = 'sine', when = 0, glideTo = null) {
  if (!ctx || !on) return;
  const t0 = ctx.currentTime + when;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t0 + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g);
  g.connect(master);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}

function noise(dur, vol, hp = 1200) {
  if (!ctx || !on) return;
  const t0 = ctx.currentTime;
  const b = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate * dur)), ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const s = ctx.createBufferSource();
  s.buffer = b;
  const f = ctx.createBiquadFilter();
  f.type = 'highpass';
  f.frequency.value = hp;
  const g = ctx.createGain();
  g.gain.value = vol;
  s.connect(f);
  f.connect(g);
  g.connect(master);
  s.start(t0);
}

const SOUNDS = {
  tap: () => tone(1200, 0.03, 0.02),
  send: () => { tone(420, 0.16, 0.05, 'sine', 0, 180); noise(0.05, 0.015, 2400); },
  arrive: () => tone(1400 + Math.random() * 700, 0.06, 0.02),
  lysis: () => noise(0.035, 0.012, 1800),
  capture: (own) => {
    const base = own ? [523.25, 659.25, 783.99] : [440, 523.25, 659.25];
    base.forEach((f, i) => tone(f, 1.8, 0.035, 'sine', i * 0.06));
    tone(base[0] * 2, 1.4, 0.012, 'sine', 0.05);
  },
  grow: () => [523.25, 659.25, 783.99].forEach((f, i) => tone(f, 0.22, 0.03, 'sine', i * 0.09)),
  spec: () => tone(392, 0.5, 0.03, 'sine', 0, 330),
  ability: () => { tone(900, 0.28, 0.04, 'sine', 0, 300); noise(0.12, 0.02, 800); },
  viscosity: () => tone(110, 1.3, 0.02, 'triangle', 0, 96),
  win: () => [392, 523.25, 659.25, 783.99].forEach((f, i) => tone(f, 1.2, 0.04, 'sine', i * 0.18)),
  lose: () => [329.63, 293.66, 261.63].forEach((f, i) => tone(f, 1.2, 0.035, 'sine', i * 0.3)),
  ui: () => tone(660, 0.05, 0.02),
};

export function play(name, arg) {
  if (!on || !ctx) return;
  const now = performance.now();
  const gap = name === 'arrive' ? 60 : name === 'lysis' ? 50 : 30;
  if (lastPlay[name] && now - lastPlay[name] < gap) return;
  lastPlay[name] = now;
  const f = SOUNDS[name];
  if (f) f(arg);
}

export function buzz(ms) {
  if (!storage.data().settings.haptics) return;
  try {
    if (navigator.vibrate) navigator.vibrate(ms);
  } catch (e) {
    // Вибрация недоступна — игнорируем.
  }
}

export function isOn() {
  return on;
}

export function initFromStorage() {
  on = storage.data().settings.sound !== false;
}
