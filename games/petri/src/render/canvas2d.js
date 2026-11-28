// Canvas 2D фоллбэк (если WebGL недоступен): тот же API, что у PixiRenderer, визуал проще, но аккуратный.
import { WORLD_W, WORLD_H, CAP, TYPES } from '../core/balance.js';
import { EV } from '../core/sim.js';
import { PAL, mkCanvas, makeMicrobeFrames, makeBackground, makeBubbleTexture, hex, mixHex, MICROBE_W, MICROBE_H, MICROBE_ANCHOR_X, FONT_MONO } from './textures.js';
import { ColonyField } from './field.js';

const TAU = Math.PI * 2;
const N = 28;
const FRAMES = 12;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const rgba = (c, a) => { const h = hex(c); return `rgba(${h[0]},${h[1]},${h[2]},${a})`; };

// Упрощённое мягкое тело: радиальные смещения узлов
class Soft {
  constructor(seed) { this.d = new Float32Array(N); this.v = new Float32Array(N); this.ox = 0; this.oy = 0; this.ovx = 0; this.ovy = 0; this.seed = seed; this.act = 0; this.dye = null; this.time = seed; }
  impulseAt(ang, k, w = 0.7) {
    for (let i = 0; i < N; i++) {
      const th = (i / N) * TAU; let da = Math.atan2(Math.sin(th - ang), Math.cos(th - ang));
      this.v[i] += k * Math.exp(-(da * da) / (2 * w * w));
    }
    this.ovx -= Math.cos(ang) * k * 0.012; this.ovy -= Math.sin(ang) * k * 0.012;
  }
  squeeze(k) { for (let i = 0; i < N; i++) this.v[i] -= k; }
  step(dt, R) {
    const d = this.d, v = this.v, t = (this.time += dt);
    for (let s = 0; s < 2; s++) {
      const h = dt / 2;
      for (let i = 0; i < N; i++) {
        const th = (i / N) * TAU;
        const tg = 0.014 * R * (Math.sin(2 * th + t * 0.9 + this.seed) + 0.7 * Math.sin(3 * th - t * 0.65 + this.seed * 2));
        const l = d[(i + N - 1) % N], r = d[(i + 1) % N];
        v[i] += (-150 * (d[i] - tg) - 5.2 * v[i] + 520 * (l + r - 2 * d[i])) * h;
      }
      for (let i = 0; i < N; i++) d[i] += v[i] * h;
      this.ovx += (-60 * this.ox - 7 * this.ovx) * h; this.ovy += (-60 * this.oy - 7 * this.ovy) * h;
      this.ox += this.ovx * h; this.oy += this.ovy * h;
    }
  }
}

export class Canvas2DRenderer {
  constructor() {
    this.kind = 'canvas';
    this.W = 390; this.H = 844; this.dpr = 1;
    this.layout = { top: 54, bottom: 100 };
    this.shake = { x: 0, y: 0, vx: 0, vy: 0 };
    this.t = 0; this.menuLayout = true;
    this.views = []; this.puffs = []; this.ripples = []; this.fx = [];
    this.fogOn = false; this.humanStrain = -1;
    this.ev = new Float32Array(6);
  }

  async init(canvas, w, h, dpr) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.W = w; this.H = h; this.dpr = dpr;
    this.s = undefined;
    this.field = new ColonyField();
    this._buildAssets();
    this.resize(w, h, dpr);
    return this;
  }

  _buildAssets() {
    const ppu = 1.3;
    const fw = Math.round(MICROBE_W * ppu), fh = Math.round(MICROBE_H * ppu);
    this.fw = fw; this.fh = fh; this.ppu = ppu;
    const atlas = mkCanvas(fw * FRAMES, fh * 5), g = atlas.getContext('2d');
    [...PAL.strain, PAL.neutral].forEach((col, r) => makeMicrobeFrames(col, FRAMES, ppu).forEach((c, f) => g.drawImage(c, f * fw, r * fh)));
    this.atlas = atlas;
    this.bubbleTex = makeBubbleTexture();
    this.bubbles = [[0.18, 0.2, 40, 0.8], [0.8, 0.55, 29, -0.6], [0.35, 0.82, 22, 0.5], [0.9, 0.12, 15, 0.4]].map(([x, y, r, sp], i) => ({ x: x * WORLD_W, y: y * WORLD_H, r, vx: sp * 3.4, vy: 2.1 + i * 0.4, ph: i * 1.9 }));
  }

  _relayout(instant) {
    const portrait = this.H >= this.W;
    const top = this.menuLayout ? 0 : (portrait ? 54 : 8), bot = this.menuLayout ? 0 : (portrait ? 100 : 8);
    const side = !this.menuLayout && !portrait && this.H < 560;
    const left = side ? 70 : 0, right = side ? 222 : 0;
    const availH = this.H - top - bot, availW = this.W - left - right;
    const s = Math.min(availW / WORLD_W, availH / WORLD_H) * (this.menuLayout ? 0.97 : 1);
    this.tgt = { s, ox: left + (availW - WORLD_W * s) / 2, oy: top + (availH - WORLD_H * s) / 2 };
    if (instant || this.s === undefined) { this.s = s; this.ox = this.tgt.ox; this.oy = this.tgt.oy; }
  }
  setMenuLayout(on) { if (this.menuLayout === on) return; this.menuLayout = on; this._relayout(false); }
  resize(w, h, dpr) {
    this.W = w; this.H = h; this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
    this._relayout(true);
    this.bg = makeBackground(w, h, dpr, null);
  }
  setQuality() {}
  toWorld(cx, cy) { return { x: (cx - this.ox) / this.s, y: (cy - this.oy) / this.s }; }

  bind(sim, humanStrain, fog) {
    this.sim = sim; this.humanStrain = humanStrain; this.fogOn = !!fog && humanStrain >= 0;
    this.views = sim.cells.map((c, i) => { const v = new Soft(i + 1); v.R = c.r; return v; });
    this.puffs = []; this.ripples = []; this.fx = [];
    this.field.reset(sim.cells.map((c) => ({ x: c.x, y: c.y, r: c.r, owner: c.owner, level: c.level, type: c.type })));
    this.focusCells = null;
  }
  resync() {
    const sim = this.sim; sim.evTail = sim.evHead;
    this.field.reset(sim.cells.map((c) => ({ x: c.x, y: c.y, r: c.r, owner: c.owner, level: c.level, type: c.type })));
  }

  focusAt(x, y) {
    if (!this.fogOn) return 1;
    return this.sim.inFocus(this.humanStrain, x, y) ? 1 : 0;
  }

  _consume(sim) {
    const e = this.ev;
    while (sim.evTail < sim.evHead) {
      sim.readEvent(sim.evTail, e); sim.evTail++;
      const k = e[0] | 0;
      if (this.onEvent) this.onEvent(k, e);
      if (k === EV.LYSIS) this.puffs.push({ x: e[1], y: e[2], s: e[3] | 0, t: 0, d: 1.5 });
      else if (k === EV.ARRIVE) { const v = this.views[e[1] | 0]; const c = sim.cells[e[1] | 0]; if (v) v.impulseAt(Math.atan2(e[3] - c.y, e[2] - c.x), e[5] > 0 ? -55 : -16, 0.55); }
      else if (k === EV.SEND) { const v = this.views[e[1] | 0]; if (v) v.impulseAt(Math.atan2(e[3], e[2]), 70, 0.45); }
      else if (k === EV.CAPTURE) {
        const id = e[1] | 0, c = sim.cells[id];
        this.field.setOwner(id, e[3] | 0, e[2] | 0, e[4], e[5]);
        this.field.setLevel(id, c.level, c.type);
        const v = this.views[id]; v.squeeze(110); v.dye = { from: e[3] | 0, to: e[2] | 0, t: 0, x: e[4], y: e[5] };
        this.ripples.push({ x: c.x, y: c.y, s: e[2] | 0, t: 0, d: 1.8, r0: c.r, r1: c.r * 4.5 });
        const ang = Math.atan2(c.y - WORLD_H / 2, c.x - WORLD_W / 2);
        this.shake.vx += Math.cos(ang) * 30; this.shake.vy += Math.sin(ang) * 30;
      } else if (k === EV.UPGRADE) { const v = this.views[e[1] | 0]; if (v) v.mit = { t: 0, dur: 3 }; }
      else if (k === EV.UPGRADED) { const c = sim.cells[e[1] | 0]; this.field.setLevel(c.id, c.level, c.type); this.ripples.push({ x: c.x, y: c.y, s: c.owner, t: 0, d: 1.4, r0: c.r, r1: c.r * 3.2 }); }
      else if (k === EV.ABILITY) {
        const ab = ['toxin', 'antibiotic', 'nutrient', 'viscosity'][e[1] | 0];
        if (ab === 'antibiotic') this.fx.push({ k: 'abx', x: e[2], y: e[3], t: 0 });
        else if (ab === 'viscosity') this.fx.push({ k: 'visc', t: 0 });
        else this.ripples.push({ x: e[2], y: e[3], s: e[4] | 0, t: 0, d: 1.1, r0: 20, r1: 90 });
      }
    }
  }

  frame(dt, alpha, ui) {
    const sim = this.sim; if (!sim) return;
    dt = Math.min(dt, 0.05); this.t += dt; const t = this.t;
    this._consume(sim);
    if (this.tgt) {
      const k = 1 - Math.exp(-dt * 5.5), T = this.tgt;
      this.s += (T.s - this.s) * k; this.ox += (T.ox - this.ox) * k; this.oy += (T.oy - this.oy) * k;
    }
    const sh = this.shake;
    sh.vx += (-120 * sh.x - 11 * sh.vx) * dt; sh.vy += (-120 * sh.y - 11 * sh.vy) * dt;
    sh.x += sh.vx * dt * 0.07 * this.s; sh.y += sh.vy * dt * 0.07 * this.s;
    this.field.update(dt);
    const g = this.ctx, d = this.dpr, s = this.s;
    g.setTransform(d, 0, 0, d, 0, 0);
    g.drawImage(this.bg, 0, 0, this.W, this.H);
    g.setTransform(d * s, 0, 0, d * s, d * (this.ox + sh.x), d * (this.oy + sh.y));
    const px = 1 / s;
    // покровное стекло
    g.beginPath(); g.roundRect ? g.roundRect(-8 * px, -8 * px, WORLD_W + 16 * px, WORLD_H + 16 * px, 10 * px) : g.rect(-8 * px, -8 * px, WORLD_W + 16 * px, WORLD_H + 16 * px);
    g.fillStyle = 'rgba(255,252,245,0.16)'; g.fill(); g.lineWidth = 1.1 * px; g.strokeStyle = 'rgba(35,32,28,0.22)'; g.stroke();
    // колонии
    for (const l of this.field.lines) {
      g.beginPath(); g.moveTo(l[0], l[1]); for (let i = 2; i < l.length; i += 2) g.lineTo(l[i], l[i + 1]);
      g.lineWidth = 1.1 * px; g.strokeStyle = 'rgba(35,32,28,0.4)'; g.stroke();
    }
    g.imageSmoothingEnabled = true;
    g.globalAlpha = 0.96;
    g.drawImage(this.field.canvas, 0, 0, this.field.nx * this.field.scale, this.field.ny * this.field.scale);
    g.globalAlpha = 1;
    // облачка и волны
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i]; p.t += dt; const u = p.t / p.d;
      if (u >= 1) { this.puffs.splice(i, 1); continue; }
      const r = 6 + 16 * (1 - Math.pow(1 - u, 2.2)), a = 0.5 * Math.pow(1 - u, 1.6);
      const col = p.s >= 0 ? PAL.strain[p.s] : PAL.neutral;
      const gr = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, r); gr.addColorStop(0, rgba(col, a)); gr.addColorStop(1, rgba(col, 0));
      g.fillStyle = gr; g.fillRect(p.x - r, p.y - r, r * 2, r * 2);
    }
    // микробы
    const fr = this.fw, fh = this.fh, A = this.atlas, ms = 1.18 / this.ppu;
    const hs = this.humanStrain, fog = this.fogOn;
    for (let i = 0; i < sim.mc; i++) {
      const o = sim.mowner[i];
      const x = sim.mpx[i] + (sim.mx[i] - sim.mpx[i]) * alpha;
      const yy = sim.mpy[i] + (sim.my[i] - sim.mpy[i]) * alpha;
      if (fog && o !== hs && this.focusAt(x, yy) < 0.5) continue;
      const row = o >= 0 && o < 4 ? o : 4;
      const f = ((t * 13 + sim.muid[i] * 0.618) % FRAMES) | 0;
      const a = Math.atan2(sim.mvy[i], sim.mvx[i]);
      const doom = sim.mdoom[i];
      g.globalAlpha = doom > 0 ? clamp((doom - sim.t) / 0.7, 0.15, 1) : 1;
      g.save(); g.translate(x, yy); g.rotate(a);
      g.drawImage(A, f * fr, row * fh, fr, fh, -MICROBE_ANCHOR_X * 1.18, -MICROBE_H / 2 * 1.18, fr / this.ppu * 1.18, fh / this.ppu * 1.18);
      g.restore();
    }
    g.globalAlpha = 1;
    // клетки
    for (let i = 0; i < sim.nC; i++) this._cell(g, sim.cells[i], this.views[i], dt, t, px, fog);
    // волны и способности
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i]; r.t += dt; const u = r.t / r.d;
      if (u >= 1) { this.ripples.splice(i, 1); continue; }
      const rad = r.r0 + (r.r1 - r.r0) * (1 - Math.pow(1 - u, 2.6));
      g.beginPath(); g.arc(r.x, r.y, rad, 0, TAU); g.lineWidth = 2 * px; g.strokeStyle = rgba(r.s >= 0 ? PAL.strain[r.s] : PAL.ink, 0.38 * Math.pow(1 - u, 1.4)); g.stroke();
    }
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i]; f.t += dt;
      if (f.k === 'abx') {
        const u = f.t / 1.6; if (u >= 1.3) { this.fx.splice(i, 1); continue; }
        const rad = 180 * (1 - Math.pow(1 - Math.min(1, u), 2.2));
        g.beginPath(); g.arc(f.x, f.y, rad, 0, TAU); g.fillStyle = rgba('#fff6e0', 0.2 * (1 - smooth(u / 1.3))); g.fill();
        g.lineWidth = 2.2 * px; g.strokeStyle = rgba('#23201c', 0.35 * (1 - smooth(u / 1.3))); g.stroke();
      } else if (f.t > 5) this.fx.splice(i, 1);
    }
    // пузырьки
    for (const b of this.bubbles) {
      b.x += b.vx * dt; b.y += b.vy * dt * 0.6;
      if (b.x < -60) b.x = WORLD_W + 60; if (b.x > WORLD_W + 60) b.x = -60; if (b.y > WORLD_H + 60) b.y = -60;
      g.globalAlpha = 0.8; g.drawImage(this.bubbleTex, b.x - b.r, b.y - b.r, b.r * 2, b.r * 2); g.globalAlpha = 1;
    }
    this._ui(g, ui, px, t);
    // подписи
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `500 ${14 * px}px ${FONT_MONO}`;
    for (const c of sim.cells) {
      const v = this.views[c.id];
      const vis = !fog || c.owner === hs || sim.cellVisible(hs, c);
      g.fillStyle = c.owner >= 0 ? mixHex(PAL.ink, PAL.strain[c.owner], 0.22) : '#4a4740';
      g.fillText(vis ? String(Math.max(0, Math.ceil(c.garrison - 1e-6))) : '?', c.x + v.ox, c.y + c.r + 20 * px);
    }
    // виньетка окуляра
    g.setTransform(d, 0, 0, d, 0, 0);
    const vg = g.createRadialGradient(this.W / 2, this.H / 2, Math.min(this.W, this.H) * 0.35, this.W / 2, this.H / 2, Math.hypot(this.W, this.H) * 0.58);
    vg.addColorStop(0, 'rgba(120,100,70,0)'); vg.addColorStop(1, 'rgba(120,100,70,0.2)');
    g.fillStyle = vg; g.fillRect(0, 0, this.W, this.H);
  }

  _cell(g, c, v, dt, t, px, fog) {
    v.step(dt, c.r);
    v.R += (c.r - v.R) * Math.min(1, dt * 8);
    const R = v.R, hs = this.humanStrain, sim = this.sim;
    const vis = !fog || c.owner === hs || sim.cellVisible(hs, c);
    const focused = !fog || this.focusAt(c.x, c.y) > 0.5;
    const cx = c.x + v.ox, cy = c.y + v.oy;
    let col = c.owner >= 0 ? PAL.strain[c.owner] : PAL.neutral;
    if (v.dye) { v.dye.t += dt; if (v.dye.t > 2.6) v.dye = null; }
    if (v.dye) { const u = smooth(v.dye.t / 2.6); col = mixHex(v.dye.from >= 0 ? PAL.strain[v.dye.from] : PAL.neutral, v.dye.to >= 0 ? PAL.strain[v.dye.to] : PAL.neutral, u); }
    const path = (extra) => {
      g.beginPath();
      for (let i = 0; i <= N; i++) {
        const th = ((i % N) / N) * TAU, r = R + v.d[i % N] + extra;
        const x = cx + Math.cos(th) * r, y = cy + Math.sin(th) * r;
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.closePath();
    };
    if (!focused) {
      // вне фокуса: мягкое размытое пятно без деталей
      const gr = g.createRadialGradient(cx, cy, 0, cx, cy, R * 1.5);
      gr.addColorStop(0, rgba(col, 0.55)); gr.addColorStop(0.7, rgba(col, 0.25)); gr.addColorStop(1, rgba(col, 0));
      g.fillStyle = gr; g.fillRect(cx - R * 1.5, cy - R * 1.5, R * 3, R * 3);
      return;
    }
    // заливка: гуще у мембраны
    path(0);
    const gr = g.createRadialGradient(cx, cy, 0, cx, cy, R);
    gr.addColorStop(0, rgba(col, 0.14)); gr.addColorStop(0.7, rgba(col, 0.3)); gr.addColorStop(1, rgba(col, 0.7));
    g.fillStyle = gr; g.fill();
    // ядро и органеллы
    const lv = c.level, nr = R * (0.3 + 0.04 * lv);
    g.beginPath(); g.arc(cx + Math.sin(t * 0.4 + v.seed) * R * 0.03, cy, nr, 0, TAU);
    g.fillStyle = rgba(mixHex(col, PAL.ink, 0.35), 0.8); g.fill(); g.lineWidth = 1.2 * px; g.strokeStyle = 'rgba(35,32,28,0.7)'; g.stroke();
    const ng = 5 + lv * 3;
    for (let i = 0; i < ng; i++) {
      const a = i * 2.4 + t * 0.3 * (1 - 0.9 * (c.toxin > 0 ? 1 : 0)), rr = R * (0.35 + 0.5 * ((i * 0.37) % 1));
      g.beginPath(); g.arc(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, R * 0.07, 0, TAU);
      g.fillStyle = 'rgba(245,242,235,0.85)'; g.fill(); g.lineWidth = 0.8 * px; g.strokeStyle = 'rgba(35,32,28,0.55)'; g.stroke();
    }
    if (c.toxin > 0) { path(0); g.fillStyle = 'rgba(90,74,48,0.4)'; g.fill(); }
    // контур фазового контраста: светлое гало снаружи, тёмная линия
    path(2.2 * px); g.lineWidth = 3 * px; g.strokeStyle = 'rgba(255,252,244,0.6)'; g.stroke();
    path(0); g.lineWidth = 1.2 * px; g.strokeStyle = 'rgba(35,32,28,0.85)'; g.stroke();
    if (c.type === 'cyst') { path(-6 * px); g.lineWidth = 1 * px; g.strokeStyle = 'rgba(35,32,28,0.45)'; g.stroke(); }
    if (c.spec === 2) { path(7 * px); g.lineWidth = 6 * px; g.strokeStyle = rgba(col, 0.2); g.stroke(); }
  }

  _ui(g, ui, px, t) {
    if (!ui || !this.sim) return;
    const cells = this.sim.cells;
    const col = this.humanStrain >= 0 ? PAL.strain[this.humanStrain] : PAL.strain[0];
    for (const id of ui.selected || []) {
      const c = cells[id], v = this.views[id];
      g.beginPath(); g.arc(c.x + v.ox, c.y + v.oy, c.r + 9 * px, 0, TAU); g.lineWidth = 1.6 * px; g.strokeStyle = rgba(col, 0.7); g.stroke();
    }
    if (ui.targets) for (const id of ui.targets) {
      const c = cells[id]; g.beginPath(); g.arc(c.x, c.y, c.r + 10 * px, 0, TAU); g.lineWidth = 1.4 * px; g.strokeStyle = `rgba(35,32,28,${0.3 + 0.25 * Math.sin(t * 4 + id)})`; g.stroke();
    }
    if (ui.drag && (ui.selected || []).length) {
      g.lineWidth = 1.3 * px; g.strokeStyle = rgba(col, 0.7); g.setLineDash([7 * px, 6 * px]); g.lineDashOffset = -t * 28 * px;
      for (const id of ui.selected) { const c = cells[id]; g.beginPath(); g.moveTo(c.x, c.y); g.lineTo(ui.drag.x, ui.drag.y); g.stroke(); }
      g.setLineDash([]);
      g.beginPath(); g.arc(ui.drag.x, ui.drag.y, 3.2 * px, 0, TAU); g.fillStyle = rgba(col, 0.85); g.fill();
    }
    if (ui.ring) { g.beginPath(); g.arc(ui.ring.x, ui.ring.y, ui.ring.r, 0, TAU); g.lineWidth = 1.4 * px; g.strokeStyle = 'rgba(35,32,28,0.4)'; g.stroke(); }
    if (ui.pipette) {
      const p = ui.pipette, u = (t * 0.55) % 1.6, k = smooth(clamp(u / 1.1, 0, 1));
      const x = p.x0 + (p.x1 - p.x0) * (p.tap ? 0 : k), y = p.y0 + (p.y1 - p.y0) * (p.tap ? 0 : k);
      g.beginPath(); g.arc(x, y, 12 * px, 0, TAU); g.lineWidth = 1.4 * px; g.strokeStyle = 'rgba(35,32,28,0.5)'; g.stroke();
      g.beginPath(); g.arc(x, y, 5 * px, 0, TAU); g.fillStyle = 'rgba(35,32,28,0.45)'; g.fill();
    }
  }
}
