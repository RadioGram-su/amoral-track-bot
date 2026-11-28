// Рендер Pixi: сцена «препарата под микроскопом». Состояние симуляции читается только на чтение.
import 'pixi.js/unsafe-eval';   // без new Function: работает и под строгим CSP (Artifact, WebView)
import { Application, Container, Sprite, Texture, Rectangle, Graphics, CanvasSource } from 'pixi.js';
import { WORLD_W, WORLD_H, DT, CAP, TYPES, MICROBE } from '../core/balance.js';
import { EV } from '../core/sim.js';
import {
  PAL, hexNum, mkCanvas, makeBodyTexture, makeOutlineTexture, makeSoftBandTexture, makeNucleusTexture,
  makeGranuleTexture, makeMicrobeFrames, makePuffTexture, makeRingTexture, makeBubbleTexture, makeDropTexture,
  makeDigitCanvas, makeBackground, MICROBE_W, MICROBE_H, MICROBE_ANCHOR_X, mixHex,
} from './textures.js';
import { CellView } from './cell.js';
import { ColonyField } from './field.js';
import { makeLensFilter, makeFocusFilter } from './filters.js';

const TAU = Math.PI * 2;
const FRAMES = 12;
const MAXM = MICROBE.maxCount;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };

function srcFrom(canvas) { return new CanvasSource({ resource: canvas, scaleMode: 'linear' }); }
function texFrom(canvas) { return new Texture({ source: srcFrom(canvas) }); }

export class PixiRenderer {
  constructor() {
    this.kind = 'webgl';
    this.W = 390; this.H = 844; this.dpr = 1;
    this.layout = { top: 52, bottom: 96, left: 0, right: 0 };
    this.s = 0.38; this.ox = 0; this.oy = 0;
    this.shake = { x: 0, y: 0, vx: 0, vy: 0 };
    this.t = 0;
    this.quality = 1;
    this.fogOn = false; this.humanStrain = -1;
    this.ev = new Float32Array(6);
    this.views = [];
    this.puffs = []; this.ripples = []; this.fxList = []; this.drops = [];
    this.visc = 0;
  }

  async init(canvas, w, h, dpr) {
    this.canvas = canvas;
    this.app = new Application();
    await this.app.init({
      canvas, width: w, height: h, resolution: dpr, autoDensity: true, antialias: false,
      backgroundColor: 0xf1ebe0, preference: 'webgl', powerPreference: 'high-performance',
      autoStart: false, sharedTicker: false,
    });
    if (this.app.renderer.name !== 'webgl') throw new Error('no webgl');
    this.W = w; this.H = h; this.dpr = dpr;
    this.s = undefined;
    this.menuLayout = true;
    this._computeLayout();
    this._relayout(true);
    this._buildTextures();
    this._buildScene();
    this.resize(w, h, dpr);
    // пробный кадр: если шейдеры/GL не заработали — бросаем исключение, main включит Canvas 2D
    this.worldF.filters = [this.focus];   // шейдер расфокуса компилируем заранее, а не при первом тумане
    this.app.render();
    this.worldF.filters = [];
    this.app.render();
    const gl = this.app.renderer.gl;
    if (gl && gl.getError && gl.isContextLost && gl.isContextLost()) throw new Error('context lost');
    return this;
  }

  // ——— текстуры ———
  _buildTextures() {
    const T = {};
    T.body = texFrom(makeBodyTexture());
    T.outline = texFrom(makeOutlineTexture());
    T.softBand = texFrom(makeSoftBandTexture());
    T.nucleus = texFrom(makeNucleusTexture());
    T.granule = [0, 1, 2].map((k) => texFrom(makeGranuleTexture(k)));
    T.puff = texFrom(makePuffTexture());
    T.ring = texFrom(makeRingTexture());
    T.bubble = texFrom(makeBubbleTexture());
    T.drop = texFrom(makeDropTexture());
    // атлас микробов: строки — штаммы (0–3) и нейтральный (4), столбцы — кадры взмаха жгутика
    const ppu = clamp(this.s * this.dpr * 1.25, 1.0, 2.2);
    this.ppu = ppu;
    const fw = Math.round(MICROBE_W * ppu), fh = Math.round(MICROBE_H * ppu);
    const atlas = mkCanvas(fw * FRAMES, fh * 5);
    const ag = atlas.getContext('2d');
    const cols = [...PAL.strain, PAL.neutral];
    cols.forEach((col, r) => {
      const fr = makeMicrobeFrames(col, FRAMES, ppu);
      fr.forEach((c, f) => ag.drawImage(c, f * fw, r * fh));
    });
    const asrc = srcFrom(atlas);
    this.microbeFrames = cols.map((_, r) => Array.from({ length: FRAMES }, (_, f) =>
      new Texture({ source: asrc, frame: new Rectangle(f * fw, r * fh, fw, fh) })));
    this.microAnchor = { x: MICROBE_ANCHOR_X / MICROBE_W, y: 0.5 };
    this.microScale = 1.18 / ppu;
    this.cellMicroScale = 0.86 / ppu;
    // цифры
    const px = Math.round(14 * this.dpr * 1.6);
    const chars = '0123456789?';
    const cw = Math.ceil(px * 0.62) + 6, ch = Math.ceil(px * 1.25);
    const dc = mkCanvas(cw * chars.length, ch);
    const dg = dc.getContext('2d');
    for (let i = 0; i < chars.length; i++) dg.drawImage(makeDigitCanvas(chars[i], px), i * cw, 0);
    const dsrc = srcFrom(dc);
    this.digit = {};
    for (let i = 0; i < chars.length; i++) this.digit[chars[i]] = new Texture({ source: dsrc, frame: new Rectangle(i * cw, 0, cw, ch) });
    this.digitW = cw; this.digitH = ch; this.digitPx = px;
    this.tex = T;
    // маска фокуса (туман): мировые UV
    this.maskW = 50; this.maskH = 90;
    this.maskCanvas = mkCanvas(this.maskW, this.maskH);
    this.maskCtx = this.maskCanvas.getContext('2d');
    this.maskImg = this.maskCtx.createImageData(this.maskW, this.maskH);
    this.maskSrc = new CanvasSource({ resource: this.maskCanvas, scaleMode: 'linear' });
    this.maskTex = new Texture({ source: this.maskSrc });
    this.maskVal = new Float32Array(this.maskW * this.maskH).fill(1);
    this.maskTgt = new Float32Array(this.maskW * this.maskH).fill(1);
    this.maskT = 0;
  }

  _buildScene() {
    const app = this.app;
    this.root = new Container();
    app.stage.addChild(this.root);
    this.bg = new Sprite(); this.root.addChild(this.bg);
    this.worldRoot = new Container(); this.root.addChild(this.worldRoot);
    this.cover = new Graphics(); this.worldRoot.addChild(this.cover); this.coverS = 0;
    this.worldF = new Container(); this.worldRoot.addChild(this.worldF);
    this.field = new ColonyField();
    this.fieldTex = new Texture({ source: new CanvasSource({ resource: this.field.canvas, scaleMode: 'linear' }) });
    this.fieldSprite = new Sprite(this.fieldTex);
    this.fieldSprite.scale.set(this.field.scale);
    this.dyeLayer = new Container();
    this.microLayer = new Container();
    this.cellLayer = new Container();
    this.fxLayer = new Container();
    this.glassLayer = new Container();
    this.worldF.addChild(this.fieldSprite, this.dyeLayer, this.microLayer, this.cellLayer, this.fxLayer, this.glassLayer);
    this.symLayer = new Graphics(); this.cellLayer.addChild(this.symLayer);
    this.lineGfx = new Graphics(); this.dyeLayer.addChild(this.lineGfx); this.lineVer = -1;
    this.labelLayer = new Container();
    this.uiLayer = new Graphics();
    this.ownMicroLayer = new Container();
    this.worldRoot.addChild(this.ownMicroLayer, this.labelLayer, this.uiLayer);
    this.viscTint = new Sprite(this.tex.puff); this.viscTint.anchor.set(0.5); this.viscTint.alpha = 0; this.viscTint.tint = 0xd9b86a;
    this.viscTint.position.set(WORLD_W / 2, WORLD_H / 2); this.viscTint.scale.set(WORLD_W / 24, WORLD_H / 24);
    this.fxLayer.addChild(this.viscTint);
    // пул микробов
    this.msprites = []; this.msprites2 = [];
    this.mcount = 0; this.mcount2 = 0;
    // фильтры
    this.lens = makeLensFilter();
    this.lens.resolution = 'inherit';
    this.root.filters = [this.lens];
    this.focus = makeFocusFilter(this.maskTex);
    this.focus.resolution = 'inherit';
    this.worldF.filterArea = new Rectangle(0, 0, WORLD_W, WORLD_H);
    this.worldF.filters = [];
    // пузырьки
    this.bubbles = [];
    const bs = [[0.18, 0.2, 40, 0.8], [0.8, 0.55, 29, -0.6], [0.35, 0.82, 22, 0.5], [0.9, 0.12, 15, 0.4], [0.62, 0.34, 11, -0.3]];
    bs.forEach(([bx, by, br, sp], i) => {
      const sp2 = new Sprite(this.tex.bubble); sp2.anchor.set(0.5); sp2.alpha = 0.82;
      this.glassLayer.addChild(sp2);
      this.bubbles.push({ s: sp2, x: bx * WORLD_W, y: by * WORLD_H, r: br, vx: sp * 3.4, vy: 2.1 + i * 0.4, ph: i * 1.9 });
    });
    // метки
    this.labels = [];
  }

  _computeLayout() {
    const portrait = this.H >= this.W;
    this.layout.left = 0; this.layout.right = 0;
    if (this.menuLayout) { this.layout.top = 0; this.layout.bottom = 0; return; }
    this.layout.top = portrait ? 54 : 8;
    this.layout.bottom = portrait ? 100 : 8;
    if (!portrait && this.H < 560) { this.layout.left = 70; this.layout.right = 222; }
  }
  setMenuLayout(on) {
    if (this.menuLayout === on) return;
    this.menuLayout = on;
    this._relayout(false);
  }
  _relayout(instant) {
    this._computeLayout();
    const w = this.W, h = this.H;
    const availH = h - this.layout.top - this.layout.bottom;
    const availW = w - this.layout.left - this.layout.right;
    const s = Math.min(availW / WORLD_W, availH / WORLD_H) * (this.menuLayout ? 0.97 : 1);
    this.tgt = { s, ox: this.layout.left + (availW - WORLD_W * s) / 2, oy: this.layout.top + (availH - WORLD_H * s) / 2 };
    if (instant || this.s === undefined) { this.s = s; this.ox = this.tgt.ox; this.oy = this.tgt.oy; if (this.worldRoot) { this.worldRoot.scale.set(s); this._applyShake(); } }
  }

  resize(w, h, dpr) {
    this.W = w; this.H = h; this.dpr = dpr;
    this.app.renderer.resize(w, h, dpr);
    this._relayout(true); this._drawCover();
    // фон
    const bgc = makeBackground(w, h, Math.min(dpr, 2), null);
    if (this.bg.texture && this.bg.texture !== Texture.EMPTY && this.bg._own) this.bg.texture.destroy(true);
    this.bg.texture = texFrom(bgc); this.bg._own = true;
    this.bg.width = w; this.bg.height = h;
    this.lens.resources.lensUniforms.uniforms.uAber = clamp(0.55 + 0.2 * dpr, 0.7, 1.0);
  }

  // Покровное стекло: тонкая рамка, двойная линия кромки и мягкая тень преломления
  _drawCover() {
    this.coverS = this.s;
    const g = this.cover, px = 1 / this.s;
    g.clear();
    g.roundRect(-8 * px, -8 * px, WORLD_W + 16 * px, WORLD_H + 16 * px, 10 * px);
    g.fill({ color: 0xfffcf5, alpha: 0.06 });
    g.roundRect(-8 * px, -8 * px, WORLD_W + 16 * px, WORLD_H + 16 * px, 10 * px);
    g.stroke({ width: 1.1 * px, color: 0x23201c, alpha: 0.22 });
    g.roundRect(-5.2 * px, -5.2 * px, WORLD_W + 10.4 * px, WORLD_H + 10.4 * px, 8 * px);
    g.stroke({ width: 1.4 * px, color: 0xfffcf5, alpha: 0.6 });
    g.roundRect(-11 * px, -11 * px, WORLD_W + 22 * px, WORLD_H + 22 * px, 12 * px);
    g.stroke({ width: 5 * px, color: 0x23201c, alpha: 0.035 });
  }

  _applyShake() {
    this.worldRoot.position.set(this.ox + this.shake.x, this.oy + this.shake.y);
  }

  toWorld(cx, cy) { return { x: (cx - this.ox) / this.s, y: (cy - this.oy) / this.s }; }
  cssPxToWorld(px) { return px / this.s; }

  // ——— привязка к симуляции ———
  bind(sim, humanStrain, fog) {
    this.sim = sim;
    this.humanStrain = humanStrain;
    this.fogOn = !!fog && humanStrain >= 0;
    // чистим старое
    for (const v of this.views) { v.c.destroy({ children: true }); }
    this.views = [];
    this.cellLayer.removeChildren();
    this.cellLayer.addChild(this.symLayer);
    for (const l of this.labels) l.c.destroy({ children: true });
    this.labels = [];
    this.labelLayer.removeChildren();
    for (const p of this.puffs) p.s.destroy();
    for (const p of this.ripples) p.s.destroy();
    for (const f of this.fxList) { f.s?.destroy(); f.pale?.destroy(); f.rim?.destroy(); }
    for (const d of this.drops) d.s.destroy();
    this.puffs = []; this.ripples = []; this.fxList = []; this.drops = [];
    this.visc = 0;
    const texs = { ...this.tex, microbeFrames: this.microbeFrames };
    sim.cells.forEach((c, i) => {
      const v = new CellView(i, texs, i + 1);
      v.cx = c.x; v.cy = c.y; v.R = c.r;
      this.cellLayer.addChild(v.c);
      this.views.push(v);
      // подпись гарнизона: до 3 цифр
      const lc = new Container();
      const hs2 = [0, 1, 2].map(() => { const s = new Sprite(this.digit['0']); s.anchor.set(0.5); s.tint = 0xf3eee5; s.alpha = 0.75; lc.addChild(s); return s; });
      const ds = [0, 1, 2].map(() => { const s = new Sprite(this.digit['0']); s.anchor.set(0.5); lc.addChild(s); return s; });
      ds.halos = hs2;
      this.labelLayer.addChild(lc);
      this.labels.push({ c: lc, ds, shown: '', alpha: 0, lx: c.x, ly: c.y });
    });
    this.field.reset(sim.cells.map((c) => ({ x: c.x, y: c.y, r: c.r, owner: c.owner, level: c.level, type: c.type })));
    this.fieldTex.source.update();
    this.cellOwner = sim.cells.map((c) => c.owner);
    this.fogDeferred = new Map();
    this.cellLevel = sim.cells.map((c) => c.level);
    this.t0 = performance.now();
    this.maskVal.fill(this.fogOn ? 0 : 1);
    this.focus.resources.focusUniforms.uniforms.uOn = this.fogOn ? 1 : 0;
    this.worldF.filters = this.fogOn ? [this.focus] : [];
    this.sel = []; this.drag = null;
    this._ensureMicro(64, false);
  }

  // Мгновенная синхронизация с состоянием симуляции (после перемотки в тестах)
  resync() {
    const sim = this.sim;
    sim.evTail = sim.evHead;
    this.field.reset(sim.cells.map((c) => ({ x: c.x, y: c.y, r: c.r, owner: c.owner, level: c.level, type: c.type })));
    this.fieldTex.source.update();
    sim.cells.forEach((c, i) => { const v = this.views[i]; v.dye = null; v.mit = null; v.R = c.r; });
    this.maskVal.fill(this.fogOn ? 0 : 1);
  }

  _ensureMicro(n, own) {
    const arr = own ? this.msprites2 : this.msprites;
    const layer = own ? this.ownMicroLayer : this.microLayer;
    while (arr.length < n && arr.length < MAXM) {
      const s = new Sprite(this.microbeFrames[0][0]);
      s.anchor.set(this.microAnchor.x, this.microAnchor.y);
      s.scale.set(this.microScale);
      s.visible = false;
      layer.addChild(s);
      arr.push(s);
    }
    return arr;
  }

  // ——— события симуляции → отклик ———
  _consume(sim) {
    const e = this.ev;
    while (sim.evTail < sim.evHead) {
      sim.readEvent(sim.evTail, e); sim.evTail++;
      const k = e[0] | 0;
      if (this.onEvent) this.onEvent(k, e);
      switch (k) {
        case EV.LYSIS: this._puff(e[1], e[2], e[3] | 0, 1); break;
        case EV.ARRIVE: {
          const v = this.views[e[1] | 0]; if (!v) break;
          const ang = Math.atan2(e[3] - v.cy, e[2] - v.cx);
          if (e[5] > 0) { v.impulseAt(ang, -55, 0.55); this._puff(e[2], e[3], e[4] | 0, 0.55); }
          else v.impulseAt(ang, -16, 0.5);
          break;
        }
        case EV.SEND: { const v = this.views[e[1] | 0]; if (v) v.impulseAt(Math.atan2(e[3], e[2]), 70, 0.45); break; }
        case EV.CAPTURE: this._onCapture(e[1] | 0, e[2] | 0, e[3] | 0, e[4], e[5]); break;
        case EV.PHAGO: { const v = this.views[e[1] | 0]; if (v) v.addPhago(e[2], e[3]); this._puff(e[2], e[3], sim.cells[e[1] | 0].owner, 0.8); break; }
        case EV.UPGRADE: { const v = this.views[e[1] | 0]; if (v) v.startMitosis(); break; }
        case EV.UPGRADED: {
          const c = sim.cells[e[1] | 0]; this.field.setLevel(c.id, c.level, c.type);
          this._ripple(c.x, c.y, c.owner, c.r * 1.1, c.r * 3.2, 1.4, 0.35);
          break;
        }
        case EV.SPEC: { const c = sim.cells[e[1] | 0]; this._ripple(c.x, c.y, c.owner, c.r, c.r * 2.4, 1.1, 0.3); const v = this.views[c.id]; if (v) v.impulseAt(0, 0, 1), v.squeeze(-10); break; }
        case EV.ABILITY: this._onAbility(e[1] | 0, e[2], e[3], e[4] | 0, e[5] | 0); break;
        case EV.ELIMINATED: this._ripple(WORLD_W / 2, WORLD_H / 2, e[1] | 0, 100, 1100, 2.6, 0.14); break;
        case EV.TOXIN_END: break;
      }
    }
  }

  _onCapture(id, newOwner, oldOwner, x, y) {
    const sim = this.sim, c = sim.cells[id], v = this.views[id];
    // вне фокуса смена владельца чужой клетки не видна: показываем прошлого владельца, пока клетка не окажется в фокусе
    const hs0 = this.humanStrain;
    if (this.fogOn && newOwner !== hs0 && oldOwner !== hs0 && this.focusAt(c.x, c.y) < 0.5) {
      const d = this.fogDeferred.get(id);
      this.fogDeferred.set(id, { from: d ? d.from : oldOwner, to: newOwner, x, y });
      return;
    }
    this.field.setOwner(id, oldOwner, newOwner, x, y);
    this.field.setLevel(id, c.level, c.type);
    if (v) { v.startDye(oldOwner, newOwner, x, y); v.squeeze(110); v.impulseAt(Math.atan2(y - c.y, x - c.x), -90, 0.8); v.mit = null; }
    this.cellOwner[id] = newOwner;
    this._ripple(c.x, c.y, newOwner, c.r, c.r * 4.5, 1.8, 0.4);
    const mine = newOwner === this.humanStrain || oldOwner === this.humanStrain;
    const k = (mine ? 1.6 : 0.8) * (this.reduced ? 0.25 : 1);
    const ang = Math.atan2(c.y - WORLD_H / 2, c.x - WORLD_W / 2);
    this.shake.vx += Math.cos(ang) * k * 26; this.shake.vy += Math.sin(ang) * k * 26;
    this.onCapture && this.onCapture(id, newOwner, oldOwner, mine);
  }

  _onAbility(idx, x, y, strain, cellId) {
    const ab = ['toxin', 'antibiotic', 'nutrient', 'viscosity'][idx];
    if (ab === 'antibiotic') {
      this.fxList.push({ kind: 'abx', x, y, t: 0, r: 180, s: null, strain });
      this._dropSprite(x, y, 0.65, 1.7, 0.2);
    } else if (ab === 'nutrient') {
      const c = this.sim.cells[cellId];
      this._dropSprite(c.x, c.y - 120, 0.7, 0.9, 0.2, () => {
        const v = this.views[cellId]; if (v) { v.nutrientGlow = 1; v.squeeze(-70); }
        this._ripple(c.x, c.y, strain, c.r * 0.9, c.r * 2.6, 1.0, 0.35);
      }, c.x, c.y);
    } else if (ab === 'toxin') {
      const c = this.sim.cells[cellId];
      this._dropSprite(c.x, c.y - 100, 0.5, 0.8, 0.2, () => {
        const v = this.views[cellId]; if (v) { v.squeeze(80); }
        for (let i = 0; i < 6; i++) this._puff(c.x + (i % 3 - 1) * 14, c.y + ((i / 3 | 0) - 0.5) * 14, -2, 1.4);
      }, c.x, c.y);
    } else if (ab === 'viscosity') {
      this.fxList.push({ kind: 'visc', t: 0, dur: 5.2, strain });
    }
  }

  _dropSprite(x, y, dur, size, endScale, cb, toX, toY) {
    const s = new Sprite(this.tex.drop); s.anchor.set(0.5);
    this.fxLayer.addChild(s);
    this.drops.push({ s, x, y, t: 0, dur, size, endScale, cb, tx: toX ?? x, ty: toY ?? y });
  }

  _puff(x, y, strain, size) {
    if (this.puffs.length > 160 * this.quality) return;
    const s = new Sprite(this.tex.puff); s.anchor.set(0.5);
    s.tint = strain >= 0 ? hexNum(PAL.strain[strain]) : strain === -2 ? 0x4a3c28 : 0x7d8577;
    s.position.set(x + (Math.sin(x * 12.9 + y) * 3), y + (Math.cos(y * 7.3 + x) * 3));
    s.scale.set(0.04);
    this.dyeLayer.addChild(s);
    this.puffs.push({ s, t: 0, dur: 1.6 + size * 0.5, size: (5 + 11 * size) });
  }

  _ripple(x, y, strain, r0, r1, dur, alpha) {
    const s = new Sprite(this.tex.ring); s.anchor.set(0.5);
    s.tint = strain >= 0 ? hexNum(PAL.strain[strain]) : 0x23201c;
    s.position.set(x, y);
    this.fxLayer.addChild(s);
    this.ripples.push({ s, t: 0, dur, r0, r1, a: alpha });
  }

  // ——— маска фокуса ———
  _updateMask(dt) {
    if (!this.fogOn) return;
    const sim = this.sim, hs = this.humanStrain;
    this.maskT -= dt;
    if (this.maskT <= 0) {
      this.maskT = 0.1;
      const { maskW: mw, maskH: mh, maskTgt: tg } = this;
      tg.fill(0);
      for (const c of sim.cells) {
        if (c.owner !== hs) continue;
        const R = TYPES[c.type].focus;
        const j0 = Math.max(0, Math.floor((c.y - R - 90) / WORLD_H * mh)), j1 = Math.min(mh - 1, Math.ceil((c.y + R + 90) / WORLD_H * mh));
        const i0 = Math.max(0, Math.floor((c.x - R - 90) / WORLD_W * mw)), i1 = Math.min(mw - 1, Math.ceil((c.x + R + 90) / WORLD_W * mw));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const wx = (i + 0.5) / mw * WORLD_W, wy = (j + 0.5) / mh * WORLD_H;
          const d = Math.hypot(wx - c.x, wy - c.y);
          const v = 1 - smooth((d - (R - 50)) / 110);
          if (v > tg[j * mw + i]) tg[j * mw + i] = v;
        }
      }
      // колонии: окрашенное своим штаммом всегда в фокусе
      const L = this.field.L, fx = this.field.nx, fs = this.field.scale;
      for (let j = 0; j < mh; j++) for (let i = 0; i < mw; i++) {
        const wx = (i + 0.5) / mw * WORLD_W, wy = (j + 0.5) / mh * WORLD_H;
        const fi = Math.min(fx - 1, (wx / fs) | 0), fj = Math.min(this.field.ny - 1, (wy / fs) | 0);
        if (L[fj * fx + fi] === hs) tg[j * mw + i] = Math.max(tg[j * mw + i], 0.95);
      }
    }
    const k = 1 - Math.exp(-dt * 5);
    const d = this.maskImg.data, mv = this.maskVal, tg = this.maskTgt;
    for (let i = 0; i < mv.length; i++) {
      mv[i] += (tg[i] - mv[i]) * k;
      const b = clamp(mv[i], 0, 1) * 255;
      d[i * 4] = b; d[i * 4 + 1] = b; d[i * 4 + 2] = b; d[i * 4 + 3] = 255;
    }
    this.maskCtx.putImageData(this.maskImg, 0, 0);
    this.maskSrc.update();
  }

  focusAt(x, y) {
    if (!this.fogOn) return 1;
    const i = clamp((x / WORLD_W * this.maskW) | 0, 0, this.maskW - 1), j = clamp((y / WORLD_H * this.maskH) | 0, 0, this.maskH - 1);
    return this.maskVal[j * this.maskW + i];
  }

  // ——— кадр ———
  // ui: {selected:[ids], drag:{x,y}|null (мир), hover:id, mode:'send'|'ability', targets:[ids], tutorial:{cells:[...]}}
  frame(dt, alpha, ui) {
    const sim = this.sim;
    if (!sim) return;
    dt = Math.min(dt, 0.05);
    this.t += dt;
    const t = this.t;
    this._consume(sim);
    // плавный переход раскладки (пружина)
    if (this.tgt) {
      const k = 1 - Math.exp(-dt * 5.5), T = this.tgt;
      if (Math.abs(T.s - this.s) > 1e-5 || Math.abs(T.ox - this.ox) > 0.01 || Math.abs(T.oy - this.oy) > 0.01) {
        this.s += (T.s - this.s) * k; this.ox += (T.ox - this.ox) * k; this.oy += (T.oy - this.oy) * k;
        this.worldRoot.scale.set(this.s);
      }
    }
    if (Math.abs(this.coverS - this.s) > 0.0004) this._drawCover();
    const s = this.s, px = 1 / s;
    // тряска мира (пружина)
    const sh = this.shake;
    sh.vx += (-120 * sh.x - 11 * sh.vx) * dt; sh.vy += (-120 * sh.y - 11 * sh.vy) * dt;
    sh.x += sh.vx * dt * s * 0.07; sh.y += sh.vy * dt * s * 0.07;
    this._applyShake();

    // колония
    this.field.update(dt);
    if (this.field.texDirty) { this.fieldTex.source.update(); this.field.texDirty = false; }
    if (this.lineVer !== this.field.linesVersion || Math.abs((this.lineS || 0) - s) > 0.002) {
      this.lineVer = this.field.linesVersion; this.lineS = s;
      const g = this.lineGfx; g.clear();
      for (const l of this.field.lines) {
        g.moveTo(l[0], l[1]); for (let i = 2; i < l.length; i += 2) g.lineTo(l[i], l[i + 1]);
      }
      g.stroke({ width: 3.2 * px, color: 0xfffaf0, alpha: 0.35, cap: 'round', join: 'round' });
      for (const l of this.field.lines) {
        g.moveTo(l[0], l[1]); for (let i = 2; i < l.length; i += 2) g.lineTo(l[i], l[i + 1]);
      }
      g.stroke({ width: 1.1 * px, color: 0x23201c, alpha: 0.4, cap: 'round', join: 'round' });
    }
    this.fieldSprite.alpha = 0.96 + 0.04 * Math.sin(t * 0.7);
    this._updateMask(dt);

    // клетки
    const hs = this.humanStrain;
    const cells = sim.cells;
    const nb = [];
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i], v = this.views[i];
      nb.length = 0;
      for (let j = 0; j < cells.length; j++) {
        if (j === i) continue;
        const o = cells[j];
        const dx = o.x - c.x, dy = o.y - c.y, d = Math.hypot(dx, dy);
        const gap = c.r + o.r + 30 - d;
        if (gap > 0) nb.push({ ang: Math.atan2(dy, dx), gap });
      }
      const focused = this.fogOn ? this.focusAt(c.x, c.y) > 0.5 : true;
      let dispOwner = c.owner;
      if (this.fogOn && this.fogDeferred.size) {
        const df = this.fogDeferred.get(i);
        if (df) {
          if (focused || df.to === hs || df.from === hs) {          // клетка попала в фокус — краситель добегает до новой окраски
            this.fogDeferred.delete(i);
            this.field.setOwner(i, df.from, df.to, df.x, df.y);
            v.startDye(df.from, df.to, df.x, df.y);
          } else dispOwner = df.from;
        }
      }
      // выпуск микробов: мембрана ритмично выпячивается в сторону цели
      if (c.orders.length && c.toxin <= 0) {
        v.budT = (v.budT || 0) - dt;
        if (v.budT <= 0) { v.budT = 0.1; const o = cells[c.orders[0].to]; v.impulseAt(Math.atan2(o.y - c.y, o.x - c.x), 26, 0.32); }
      }
      let S = v.S;
      if (!S) S = v.S = { microbeFrames: this.microbeFrames, microbeScale: this.cellMicroScale };
      S.x = c.x; S.y = c.y; S.R = c.r; S.owner = dispOwner; S.level = c.level; S.type = c.type; S.spec = c.spec;
      S.garrison = c.garrison; S.cap = CAP[c.level]; S.toxin = c.toxin; S.px = px; S.neighbors = nb; S.low = this.quality < 0.75;
      v.update(dt, S);
      this._label(i, c, v, focused, dt, px);
    }
    this._symbiont(cells, t, px);

    // микробы
    this._microbes(sim, alpha, t);
    // эффекты
    this._fx(dt, t);
    // пузырьки
    for (const b of this.bubbles) {
      b.x += b.vx * dt + Math.sin(t * 0.3 + b.ph) * 0.06; b.y += b.vy * dt * 0.6;
      if (b.x < -60) b.x = WORLD_W + 60; if (b.x > WORLD_W + 60) b.x = -60;
      if (b.y > WORLD_H + 60) b.y = -60;
      b.s.position.set(b.x, b.y); b.s.scale.set(b.r * 2 / 192 * (1 + 0.012 * Math.sin(t * 0.8 + b.ph)));
    }
    // интерфейс на поле
    this._ui(ui, dt, t, px);
    // под титульным листом поле приглушено: без цифр и с пониженной контрастностью
    const wantA = this.menuLayout ? 0.5 : 1;
    this.worldF.alpha += (wantA - this.worldF.alpha) * Math.min(1, dt * 4);
    this.labelLayer.visible = !this.menuLayout;
    // линза
    const u = this.lens.resources.lensUniforms.uniforms;
    u.uTime = t; u.uBlur = this.quality >= 0.75 ? 0.38 + 0.34 * Math.sin(t * 0.33) : 0;
    this.visc += ((sim.anyVisc ? 1 : 0) - this.visc) * Math.min(1, dt * 2);
    u.uVisc = this.visc * 1.1;
    this.viscTint.alpha = this.visc * 0.07;
    this.app.render();
  }

  _label(i, c, v, focused, dt, px) {
    const L = this.labels[i];
    const owner = c.owner, hs = this.humanStrain;
    let str;
    if (this.fogOn && owner !== hs && !focused) str = '?';
    else str = String(Math.min(999, Math.max(0, Math.ceil(c.garrison - 1e-6))));
    if (str !== L.shown) {
      L.shown = str;
      const n = str.length;
      for (let k = 0; k < 3; k++) {
        const d = L.ds[k];
        if (k < n) { d.visible = true; d.texture = this.digit[str[k]]; L.ds.halos[k].visible = true; L.ds.halos[k].texture = this.digit[str[k]]; } else { d.visible = false; L.ds.halos[k].visible = false; }
      }
    }
    const fs = 14 * px;                       // размер шрифта в мировых единицах = 14 css px
    const sc = fs / this.digitPx;
    const n = str.length;
    const adv = 0.6 * fs;
    const tint = owner >= 0 ? hexNum(mixHex(PAL.ink, PAL.strain[owner], 0.22)) : 0x4a4740;
    for (let k = 0; k < n; k++) {
      const d = L.ds[k];
      d.scale.set(sc);
      d.position.set((k - (n - 1) / 2) * adv, 0);
      d.tint = tint;
      const h = L.ds.halos[k]; h.scale.set(sc * 1.32); h.position.set(d.position.x, 0);
    }
    const tx = c.x, ty = c.y + c.r + 20 * px + (v.d[8] || 0) * 0.3;
    L.lx += (tx - L.lx) * Math.min(1, dt * 10); L.ly += (ty - L.ly) * Math.min(1, dt * 10);
    L.c.position.set(L.lx + v.ox, L.ly + v.oy);
    L.c.alpha = (this.fogOn && !focused) ? 0.7 : 0.94;
  }

  _symbiont(cells, t, px) {
    const g = this.symLayer; g.clear();
    for (const a of cells) {
      if (a.owner < 0 || a.spec !== 3) continue;
      for (const b of cells) {
        if (b === a || b.owner !== a.owner) continue;
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (d > 300) continue;
        const ux = dx / d, uy = dy / d, nx = -uy, ny = ux;
        const x0 = a.x + ux * a.r, y0 = a.y + uy * a.r, x1 = b.x - ux * b.r, y1 = b.y - uy * b.r;
        const wob = Math.sin(t * 0.9 + a.id) * 7;
        g.moveTo(x0, y0);
        g.bezierCurveTo(x0 + (x1 - x0) * 0.3 + nx * wob, y0 + (y1 - y0) * 0.3 + ny * wob, x0 + (x1 - x0) * 0.7 - nx * wob, y0 + (y1 - y0) * 0.7 - ny * wob, x1, y1);
        g.stroke({ width: 3.2 * px, color: 0xfffaf0, alpha: 0.4, cap: 'round' });
        g.moveTo(x0, y0);
        g.bezierCurveTo(x0 + (x1 - x0) * 0.3 + nx * wob, y0 + (y1 - y0) * 0.3 + ny * wob, x0 + (x1 - x0) * 0.7 - nx * wob, y0 + (y1 - y0) * 0.7 - ny * wob, x1, y1);
        g.stroke({ width: 0.9 * px, color: hexNum(PAL.strain[a.owner]), alpha: 0.7, cap: 'round' });
      }
    }
  }

  _microbes(sim, alpha, t) {
    const n = sim.mc;
    const hs = this.humanStrain;
    const fog = this.fogOn;
    const fr = this.microbeFrames;
    let sp = this._ensureMicro(n + 32, false), sp2 = fog ? this._ensureMicro(n + 32, true) : this.msprites2;
    let ia = 0, ib = 0;
    for (let i = 0; i < n; i++) {
      const o = sim.mowner[i];
      const x = sim.mpx[i] + (sim.mx[i] - sim.mpx[i]) * alpha, y = sim.mpy[i] + (sim.my[i] - sim.mpy[i]) * alpha;
      let s;
      if (fog && o === hs) { s = sp2[ib++]; }                    // свои стайки всегда чёткие
      else {
        if (fog && this.focusAt(x, y) < 0.55) continue;           // чужие вне фокуса не видны
        s = sp[ia++];
      }
      if (!s) continue;
      s.visible = true;
      s.position.set(x, y);
      s.rotation = Math.atan2(sim.mvy[i], sim.mvx[i]);
      const slowF = sim.slowFactor(o) < 1 ? 0.45 : 1;
      s.texture = fr[o >= 0 && o < 4 ? o : 4][((t * 13 * slowF + sim.muid[i] * 0.618) % FRAMES) | 0];
      const doom = sim.mdoom[i];
      s.alpha = doom > 0 ? clamp((doom - sim.t) / 0.7, 0.15, 1) : 1;
    }
    for (let i = ia; i < this.mcount; i++) if (sp[i]) sp[i].visible = false;
    for (let i = ib; i < this.mcount2; i++) if (sp2[i]) sp2[i].visible = false;
    this.mcount = ia; this.mcount2 = ib;
  }

  _fx(dt, t) {
    // облачка красителя
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i]; p.t += dt;
      const u = p.t / p.dur;
      if (u >= 1) { p.s.destroy(); this.puffs.splice(i, 1); continue; }
      const e = 1 - Math.pow(1 - u, 2.2);
      p.s.scale.set((p.size * (0.4 + 1.5 * e)) / 32);
      p.s.alpha = 0.55 * Math.pow(1 - u, 1.6);
    }
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i]; r.t += dt;
      const u = r.t / r.dur;
      if (u >= 1) { r.s.destroy(); this.ripples.splice(i, 1); continue; }
      const e = 1 - Math.pow(1 - u, 2.6);
      const rad = r.r0 + (r.r1 - r.r0) * e;
      r.s.scale.set(rad * 2 / 256);
      r.s.alpha = r.a * Math.pow(1 - u, 1.4);
    }
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i]; d.t += dt;
      const u = d.t / d.dur;
      if (u >= 1) { d.s.destroy(); this.drops.splice(i, 1); d.cb && d.cb(); continue; }
      const e = u * u;
      const y = d.y + (d.ty - d.y) * e;
      d.s.position.set(d.x + (d.tx - d.x) * e, y);
      d.s.scale.set((d.size * (1 - e * (1 - d.endScale))) * 36 / 128 * (1 + 0.5 * (1 - e)));
      d.s.alpha = 0.95 * (u > 0.85 ? (1 - u) / 0.15 : 1);
    }
    for (let i = this.fxList.length - 1; i >= 0; i--) {
      const f = this.fxList[i]; f.t += dt;
      if (f.kind === 'abx') {
        // капля касается среды после падения (0.65 с), затем растекается кольцом с мениском
        const T0 = 0.65, spread = 1.3 + 0.1;
        if (!f.s) {
          if (f.t < T0) continue;
          f.s = new Sprite(this.tex.ring); f.s.anchor.set(0.5); f.s.position.set(f.x, f.y);
          f.s.tint = 0xf6f1e4; f.pale = new Sprite(this.tex.puff); f.pale.anchor.set(0.5); f.pale.position.set(f.x, f.y);
          f.pale.tint = 0xfff6e0; this.fxLayer.addChild(f.pale, f.s);
          f.rim = new Sprite(this.tex.ring); f.rim.anchor.set(0.5); f.rim.position.set(f.x, f.y); f.rim.tint = 0x23201c; this.fxLayer.addChild(f.rim);
          f.t0 = f.t;
        }
        const u = (f.t - f.t0) / spread;
        if (u >= 1.35) { f.s.destroy(); f.pale.destroy(); f.rim.destroy(); this.fxList.splice(i, 1); continue; }
        const e = 1 - Math.pow(1 - Math.min(1, u), 2.2);
        const rad = f.r * e + 4;
        f.s.scale.set(rad * 2 / 256 * 1.05); f.s.alpha = 0.9 * (1 - smooth((u - 0.7) / 0.65));
        f.rim.scale.set(rad * 2 / 256 * 1.012); f.rim.alpha = 0.36 * (1 - smooth((u - 0.6) / 0.75));
        f.pale.scale.set(rad * 2 / 32 * 1.05); f.pale.alpha = 0.34 * (1 - smooth((u - 0.2) / 1.1));
      } else if (f.kind === 'visc') {
        if (f.t > f.dur) this.fxList.splice(i, 1);
      }
    }
  }

  // ——— выделение, цепь, превью, цели ———
  _ui(ui, dt, t, px) {
    const g = this.uiLayer; g.clear();
    if (!ui || !this.sim) return;
    const cells = this.sim.cells;
    const col = this.humanStrain >= 0 ? hexNum(PAL.strain[this.humanStrain]) : 0x2d5f9e;
    const sel = ui.selected || [];
    for (const id of sel) {
      const c = cells[id]; const v = this.views[id];
      const r = c.r + 9 * px + Math.sin(t * 3 + id) * 1.2 * px;
      g.circle(c.x + v.ox, c.y + v.oy, r); g.stroke({ width: 1.6 * px, color: col, alpha: 0.7 });
      g.circle(c.x + v.ox, c.y + v.oy, r + 5 * px); g.stroke({ width: 1.2 * px, color: col, alpha: 0.22 });
    }
    // допустимые цели (способности/подсказки)
    if (ui.targets) for (const id of ui.targets) {
      const c = cells[id];
      const pulse = 0.5 + 0.5 * Math.sin(t * 4 + id);
      g.circle(c.x, c.y, c.r + (9 + pulse * 3) * px); g.stroke({ width: 1.4 * px, color: 0x23201c, alpha: 0.28 + 0.3 * pulse });
    }
    if (ui.hover != null && ui.hover >= 0 && ui.drag) {
      const c = cells[ui.hover];
      g.circle(c.x, c.y, c.r + 10 * px); g.stroke({ width: 1.6 * px, color: 0x23201c, alpha: 0.55 });
    }
    // превью-линии (тонкий пунктир)
    if (ui.drag && sel.length) {
      const tx = ui.drag.x, ty = ui.drag.y;
      for (const id of sel) {
        const c = cells[id];
        this._dashed(g, c.x, c.y, tx, ty, c.r, ui.hover >= 0 ? cells[ui.hover].r * 0.7 : 0, px, t, col);
      }
      g.circle(tx, ty, 3.2 * px); g.fill({ color: col, alpha: 0.85 });
      g.circle(tx, ty, 8 * px); g.stroke({ width: 1 * px, color: col, alpha: 0.45 });
    }
    if (ui.ring) {
      const r = ui.ring;
      g.circle(r.x, r.y, r.r); g.stroke({ width: 1.4 * px, color: 0x23201c, alpha: 0.4 });
      g.circle(r.x, r.y, r.r * 0.985); g.stroke({ width: 5 * px, color: 0xfffaf0, alpha: 0.16 });
      g.circle(r.x, r.y, 3 * px); g.fill({ color: 0x23201c, alpha: 0.6 });
    }
    if (ui.pipette) this._pipette(g, ui.pipette, t, px);
  }

  _dashed(g, x0, y0, x1, y1, r0, r1, px, t, col) {
    const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
    const a = r0 + 4 * px, b = L - r1;
    if (b <= a) return;
    const dash = 7 * px, gap = 6 * px, off = (t * 28 * px) % (dash + gap);
    for (let s = a - off; s < b; s += dash + gap) {
      const s0 = Math.max(a, s), s1 = Math.min(b, s + dash);
      if (s1 <= s0) continue;
      g.moveTo(x0 + ux * s0, y0 + uy * s0); g.lineTo(x0 + ux * s1, y0 + uy * s1);
    }
    g.stroke({ width: 1.3 * px, color: col, alpha: 0.7, cap: 'round' });
  }

  // Анимированная «пипетка-указатель» обучения: капля скользит по пути свайпа
  _pipette(g, p, t, px) {
    const u = (t * 0.55) % 1.6; const k = clamp(u / 1.1, 0, 1), e = smooth(k);
    const x = p.x0 + (p.x1 - p.x0) * (p.tap ? 0 : e), y = p.y0 + (p.y1 - p.y0) * (p.tap ? 0 : e);
    const fade = u < 1.1 ? 1 : 1 - (u - 1.1) / 0.5;
    if (!p.tap) {
      const k0 = Math.max(0, e - 0.35);
      g.moveTo(p.x0 + (p.x1 - p.x0) * k0, p.y0 + (p.y1 - p.y0) * k0); g.lineTo(x, y);
      g.stroke({ width: 5 * px, color: 0x23201c, alpha: 0.06 * fade, cap: 'round' });
    }
    const pulse = p.tap ? 0.5 + 0.5 * Math.sin(t * 5) : 1;
    g.circle(x, y, (p.tap ? 14 + pulse * 6 : 12) * px); g.stroke({ width: 1.8 * px, color: 0x23201c, alpha: 0.75 * fade });
    g.circle(x, y, (p.tap ? 20 + pulse * 9 : 17) * px); g.stroke({ width: 1 * px, color: 0x23201c, alpha: 0.28 * fade });
    g.circle(x, y, 5 * px); g.fill({ color: 0x23201c, alpha: 0.6 * fade });
    g.circle(x - 1.5 * px, y - 1.8 * px, 1.6 * px); g.fill({ color: 0xfffaf0, alpha: 0.9 * fade });
  }

  // ——— нагрузка ———
  setQuality(q) {
    this.quality = q;
    // облегчённая линза: без дыхания фокуса и аберрации
    const u = this.lens.resources.lensUniforms.uniforms;
    u.uQ = q >= 0.75 ? 1 : 0;
  }

  destroy() { try { this.app.destroy(false, { children: true }); } catch (e) { /* noop */ } }
}
