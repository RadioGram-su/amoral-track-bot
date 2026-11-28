// Игровой контроллер «Петри»: цикл с фиксированным шагом, ввод (Pointer Events), экраны, звук, тестовый хук.
import { Sim, EV } from './core/sim.js';
import { DT, ABILITIES, CHARACTER_ORDER, TYPE_ORDER, SPEC_COST, UPGRADE_COST, WORLD_W, WORLD_H, TYPES } from './core/balance.js';
import { LEVELS, levelConfig, starsFor } from './core/campaign.js';
import { Rng, toSeed } from './core/rng.js';
import { AIController } from './core/ai.js';
import { PixiRenderer } from './render/renderer.js';
import { Canvas2DRenderer } from './render/canvas2d.js';
import { AudioEngine } from './audio.js';
import { Ui } from './ui/ui.js';
import { Tutorial } from './ui/tutorial.js';
import { loadSave, writeSave, recordResult } from './ui/storage.js';

const ALL_AB = ['toxin', 'antibiotic', 'nutrient', 'viscosity'];
const ALL_TYPES = TYPE_ORDER.slice();
const HQ = /[#&?]hq\b/.test(location.hash + location.search);
const REDUCED = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

class Game {
  constructor() {
    this.save = loadSave();
    this.audio = new AudioEngine();
    this.audio.setMuted(!this.save.settings.sound);
    this.screen = 'menu';
    this.mode = 'demo';
    this.sim = null; this.human = -1;
    this.speed = 1; this.paused = false;
    this.fraction = 0.5;
    this.armed = null;
    this.gesture = null; this.uiState = { selected: [], drag: null, hover: -1 };
    this.acc = 0; this.last = 0; this.fps = 60; this.fpsAcc = 0; this.fpsN = 0; this.lowT = 0; this.qLevel = 0;
    this.info = null; this.tut = null; this.resultT = 0; this.shown = false;
    this.demoSeed = 7;
    this.cfg = null;
  }

  async init() {
    const canvas = document.getElementById('stage');
    this.canvas = canvas;
    const w = window.innerWidth, h = window.innerHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.dpr0 = dpr;
    try {
      if (/[#&?]canvas\b/.test(location.hash)) throw new Error('forced canvas');
      try { await document.fonts.load('500 20px "IBM Plex Mono"'); await document.fonts.load('300 20px "IBM Plex Sans"'); } catch (fe) { /* системный фоллбэк */ }
      this.renderer = await new PixiRenderer().init(canvas, w, h, dpr);
    } catch (e) {
      console.warn('WebGL недоступен, включаю Canvas 2D:', e && e.message);
      const c2 = document.createElement('canvas'); c2.id = 'stage';
      canvas.replaceWith(c2); this.canvas = c2;
      this.renderer = await new Canvas2DRenderer().init(c2, w, h, dpr);
    }
    this.ui = new Ui(this);
    this.renderer.reduced = REDUCED;
    this._hookEvents();
    this._bindInput();
    this.ui._sndSync();
    this.startDemo();
    this.ui.show('menu');
    const deb = () => { clearTimeout(this._rt); this._rt = setTimeout(() => this._resize(), 140); };
    window.addEventListener('resize', deb);
    window.addEventListener('orientationchange', deb);
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.audio.suspend(); if (this.screen === 'play') this.pause(); } else if (this.screen !== 'pause') this.audio.resume(); });
    this.last = performance.now();
    requestAnimationFrame((t) => this._loop(t));
    this._exposeHook();
  }

  _resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.resize(w, h, Math.min(this.dpr0, [2, 1.5, 1.25, 1][this.qLevel]));
    this.ui._scaleBar();
  }

  // ——— события симуляции → звук и вибрация ———
  _hookEvents() {
    const au = this.audio;
    this.renderer.onEvent = (k, e) => {
      const hs = this.human;
      switch (k) {
        case EV.LYSIS: au.play('lysis', { x: e[1], strain: e[3] }); break;
        case EV.ARRIVE: if (e[5] > 0) au.play('arrive', { x: e[2], strain: e[4], i: (e[1] | 0) + (this.sim.tick >> 3) }); break;
        case EV.SEND: { const c = this.sim.cells[e[1] | 0]; au.play('send', { x: c.x, strain: e[4] ?? 0, gain: e[4] === hs ? 1 : 0.5 }); if (e[4] === hs) this.vib(8); break; }
        case EV.CAPTURE: {
          if (e[2] === hs) { au.play('capture_win', { x: e[4] }); this.vib(14); }
          else if (e[3] === hs) { au.play('capture_loss', { x: e[4] }); this.vib([18, 40, 18]); }
          else au.play('capture_win', { x: e[4], gain: 0.25 });
          break;
        }
        case EV.UPGRADE: au.play('upgrade', { x: this.sim.cells[e[1] | 0].x, i: e[2] | 0 }); this.vib(10); break;
        case EV.SPEC: au.play('spec', { x: this.sim.cells[e[1] | 0].x }); this.vib(10); break;
        case EV.ABILITY: au.play(['toxin', 'antibiotic', 'nutrient', 'viscosity'][e[1] | 0], { x: e[2] }); this.vib(12); break;
        case EV.PHAGO: au.play('phago', { x: e[2] }); break;
      }
    };
    this.renderer.onCapture = null;
  }
  vib(p) { try { if (this.save.settings.vibrate && navigator.vibrate && this.audio && !this.audio.muted) navigator.vibrate(p); } catch (e) { /* noop */ } }

  toggleSound() {
    const m = !this.audio.muted;
    this.audio.unlock();
    this.audio.setMuted(m);
    this.save.settings.sound = !m; writeSave();
    this.ui._sndSync();
    if (!m) this.audio.play('ui_select');
  }

  // ——— запуск режимов ———
  _newSim(cfg, human) {
    const sim = new Sim(cfg);
    sim.recordEvents = true;
    this.sim = sim; this.human = sim.human;
    this.acc = 0; this.paused = false; this.armed = null; this.gesture = null;
    this.uiState = { selected: [], drag: null, hover: -1 };
    this.renderer.bind(sim, sim.human, sim.fog && sim.human >= 0);
    return sim;
  }

  startDemo() {
    this.mode = 'demo';
    const seed = (this.demoSeed = (this.demoSeed * 31 + 11) % 9973);
    const cfg = {
      seed, size: 'm', unlockedTypes: ALL_TYPES, startCount: 1, fog: false,
      strains: [
        { kind: 'ai', character: 'colonizer', difficulty: 'medium', abilities: ALL_AB },
        { kind: 'ai', character: 'predator', difficulty: 'medium', abilities: ALL_AB },
      ],
    };
    this._newSim(cfg);
    this.renderer.setMenuLayout(true);
    this.screen = 'menu';
  }

  startCampaign(n) {
    const cfg = levelConfig(n, 'human');
    const L = LEVELS[n - 1];
    this.cfg = cfg;
    this.info = { mode: 'campaign', level: n, title: `Препарат ${n} · ${L.name}`, short: `Препарат ${n}`, hasNext: n < 15 };
    this._begin(cfg);
    this.tut = n <= 3 ? new Tutorial(n) : null;
    const prev = n > 1 ? LEVELS[n - 2] : null;
    const nw = [];
    if (prev) {
      for (const t of L.types) if (!prev.types.includes(t)) nw.push(TYPES[t].name);
      for (const a of L.ab) if (!prev.ab.includes(a)) nw.push(ABILITIES[a].name);
      if (L.fog && !prev.fog) nw.push('туман');
    }
    const parTxt = `${Math.floor(L.par / 60)}:${String(L.par % 60).padStart(2, '0')}`;
    this.ui.toast(`${L.name}${nw.length ? '\nНовое: ' + nw.join(', ') : ''}\nОтметки: быстрее ${parTxt} · без потери стартовых`, 4600);
  }

  startQuick(o = {}) {
    const q = { ...this.save.quick, ...o };
    const seedStr = String(q.seed ?? '').trim();
    let seed = seedStr ? toSeed(seedStr) : Math.floor(Math.random() * 900000) + 100000;
    const nE = Math.max(1, Math.min(3, q.enemies | 0 || 1));
    const rnd = new Rng(seed ^ 0x5bd1e995);
    const strains = [{ kind: 'human', abilities: ALL_AB }];
    for (let i = 0; i < nE; i++) strains.push({ kind: 'ai', character: CHARACTER_ORDER[(rnd.int(3) + i) % 3], difficulty: q.difficulty || 'medium', abilities: ALL_AB });
    const cfg = { seed, size: q.size || 'm', unlockedTypes: ALL_TYPES, startCount: nE > 1 ? 2 : 1, fog: !!q.fog, strains, startGarrison: 20 };
    this.cfg = cfg;
    this.info = { mode: 'quick', title: `Быстрый бой · сид ${seedStr || seed}`, short: `Сид ${seedStr || seed}`, seed: seedStr || seed, difficulty: q.difficulty || 'medium', hasNext: false };
    this._begin(cfg);
    this.tut = null;
  }

  startQuickFromUi() {
    const o = {};
    this.save.quick.seed = (document.getElementById('q-seed').value || '').trim();
    writeSave();
    this.audio.unlock();
    this.startQuick(o);
  }

  _begin(cfg) {
    this.mode = this.info.mode;
    const sim = this._newSim(cfg);
    this.speed = 1; this.fraction = 0.5;
    this.shown = false; this.resultT = 0;
    this.screen = 'play';
    this.renderer.setMenuLayout(false);
    this.ui.setupHud(sim, this.info);
    this.ui.hideRadial();
    this.ui.show('play');
    this.ui.setSpeedLabel();
    this.ui._scaleBar();
    setTimeout(() => this.ui._scaleBar(), 700);
    this.audio.resume();
    this.audio.play('menu_open');
  }

  restart() { if (this.cfg) { this.audio.unlock(); this._begin(this.cfg); this.tut = (this.info.mode === 'campaign' && this.info.level <= 3) ? new Tutorial(this.info.level) : null; } }
  nextLevel() { if (this.info && this.info.mode === 'campaign' && this.info.level < 15) this.startCampaign(this.info.level + 1); }
  toMenu() { if ((this.screen === 'menu' || this.screen === 'campaign' || this.screen === 'quick') && this.sim && !this.sim.over && this.mode === 'demo') { this.screen = 'menu'; this.ui.show('menu'); return; } this.ui.hideRadial(); this.armed = null; this.startDemo(); this.ui.show('menu'); this.audio.setIntensity(0); }
  showCampaign() { this.screen = 'campaign'; this.ui.show('campaign'); }
  showQuick() { this.screen = 'quick'; this.ui.show('quick'); }

  _clearGesture() { this.ui.hideTip(); this.gesture = null; this.uiState.selected = []; this.uiState.drag = null; this.uiState.hover = -1; }
  pause() { if (this.screen !== 'play') return; this._clearGesture(); this.paused = true; this.screen = 'pause'; this.ui.hideRadial(); this.ui.show('pause'); this.audio.suspend(); }
  resume() { if (this.screen !== 'pause') return; this.paused = false; this.screen = 'play'; this.ui.show('play'); this.audio.resume(); this.last = performance.now(); }
  setSpeed(k) { this.speed = k; this.ui.setSpeedLabel(); }
  setFraction(f) { this.fraction = f; this.ui.setFracButtons(f); if (this.tut) this.tut.flags.fraction = true; }

  // ——— способности ———
  abilityTap(id) {
    if (this.screen !== 'play' || !this.sim || this.sim.over) return;
    const sim = this.sim, s = sim.strains[this.human];
    this.audio.unlock();
    if (this.armed === id) { this.armed = null; this.uiState.targets = null; this.uiState.ring = null; return; }
    if (!sim.canUseAbility(s, id)) {
      this.audio.play('deny');
      const a = ABILITIES[id];
      this.ui.toast(s.cd[id] > 0 ? `${a.name}: перезарядка ${Math.ceil(s.cd[id])} с` : `${a.name}: нужно ещё ${Math.ceil(a.cost - s.nutrient)} питания`);
      return;
    }
    if (id === 'viscosity') { this._cast({ ability: id }); return; }
    this.armed = id;
    this.audio.play('ui_select');
    this._armTargets();
  }
  _armTargets() {
    const sim = this.sim, id = this.armed;
    if (id === 'toxin') this.uiState.targets = sim.cells.filter((c) => c.owner >= 0 && c.owner !== this.human && sim.cellVisible(this.human, c)).map((c) => c.id);
    else if (id === 'nutrient') this.uiState.targets = sim.cells.filter((c) => c.owner === this.human).map((c) => c.id);
    else this.uiState.targets = null;
    this.uiState.ring = id === 'antibiotic' ? { x: WORLD_W / 2, y: WORLD_H / 2, r: ABILITIES.antibiotic.r } : null;
  }
  _cast(c) {
    this.sim.command({ type: 'ability', strain: this.human, ...c });
    if (this.tut && c.ability === 'toxin') this.tut.flags.ability = true;
    this.armed = null; this.uiState.targets = null; this.uiState.ring = null;
  }

  // ——— ввод ———
  _pointerWorld(e) {
    const r = this.canvas.getBoundingClientRect();
    return this.renderer.toWorld(e.clientX - r.left, e.clientY - r.top);
  }
  // ближайшая клетка по расстоянию до мембраны; порог в css-пикселях
  pickCell(wx, wy, cssPx) {
    const lim = cssPx / this.renderer.s;
    let best = null, bd = 1e9;
    for (const c of this.sim.cells) {
      const d = Math.hypot(wx - c.x, wy - c.y) - c.r;
      if (d < bd) { bd = d; best = c; }
    }
    return bd <= lim ? best : null;
  }
  cellScreen(id) {
    const c = this.sim.cells[id], r = this.renderer;
    return { x: r.ox + c.x * r.s, y: r.oy + c.y * r.s, r: c.r * r.s };
  }

  _bindCanvasInput() {
    const cv = this.canvas;
    const opt = { passive: false };
    cv.addEventListener('pointerdown', (e) => this._down(e), opt);
    cv.addEventListener('pointermove', (e) => this._move(e), opt);
    cv.addEventListener('pointerup', (e) => this._up(e), opt);
    cv.addEventListener('pointercancel', (e) => this._cancel(e), opt);
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // Аварийный переход на Canvas 2D, если WebGL-рендер падает во время игры (потеря контекста, шейдеры)
  async _fallbackToCanvas(err) {
    if (this._fb) return;
    this._fb = true;
    console.warn('WebGL-рендер упал, перехожу на Canvas 2D:', err && err.message);
    try {
      const c2 = document.createElement('canvas'); c2.id = 'stage';
      const old = this.canvas; old.replaceWith(c2); this.canvas = c2;
      this.renderer = await new Canvas2DRenderer().init(c2, window.innerWidth, window.innerHeight, Math.min(this.dpr0, 1.5));
      this.renderer.reduced = REDUCED;
      this._hookEvents();
      this._bindCanvasInput();
      if (this.sim) this.renderer.bind(this.sim, this.human, this.sim.fog && this.human >= 0);
      this.renderer.setMenuLayout(this.screen === 'menu');
      this.renderErr = 0;
    } catch (e) { console.error('Canvas 2D тоже не запустился', e); }
  }

  _bindInput() {
    this._bindCanvasInput();
    window.addEventListener('keydown', (e) => {
      if ((e.target instanceof HTMLInputElement) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === ' ' || e.key === 'Escape' || e.key === 'p') { e.preventDefault(); if (this.screen === 'play') this.pause(); else if (this.screen === 'pause') this.resume(); }
      else if (this.screen === 'play') {
        if (e.key === '1') this.setFraction(0.25); else if (e.key === '2') this.setFraction(0.5); else if (e.key === '3') this.setFraction(0.75); else if (e.key === '4') this.setFraction(1);
        else if (e.key === 'ArrowUp') this.setSpeed(2); else if (e.key === 'ArrowDown') this.setSpeed(1);
      }
    });
    // iOS: контекст иногда размораживается только на pointerup
    window.addEventListener('pointerup', () => this.audio.unlock(), { passive: true });
    window.addEventListener('pointerdown', () => this.audio.unlock(), { passive: true });
  }

  _down(e) {
    e.preventDefault();
    this.audio.unlock();
    if (!e.isPrimary) return;                                   // второй палец жест не ломает
    if (this.screen !== 'play' || !this.sim || this.sim.over) return;
    if (this.ui.radialOpen()) return;
    const p = this._pointerWorld(e);
    if (this.armed) { this._armedDown(p, e); return; }
    const c = this.pickCell(p.x, p.y, 40);
    if (!c || c.owner !== this.human) { this.gesture = null; return; }
    try { this.canvas.setPointerCapture(e.pointerId); } catch (er) { /* noop */ }
    this.gesture = { chain: [c.id], t0: performance.now(), sx: e.clientX, sy: e.clientY, moved: false, id: e.pointerId };
    this.uiState.selected = [c.id];
    this.uiState.drag = null;
    const v = this.renderer.views?.[c.id];
    if (v) v.impulseAt(Math.atan2(p.y - c.y, p.x - c.x), -34, 0.7);
    this.audio.play('ui_tap', { x: c.x });
    this.vib(9);
  }

  _armedDown(p, e) {
    const id = this.armed, sim = this.sim;
    if (id === 'antibiotic') {
      this.gesture = { armed: true, id: e.pointerId };
      this.uiState.ring = { x: p.x, y: p.y, r: ABILITIES.antibiotic.r };
      try { this.canvas.setPointerCapture(e.pointerId); } catch (er) { /* noop */ }
      return;
    }
    const c = this.pickCell(p.x, p.y, 40);
    if (c && this.uiState.targets && this.uiState.targets.includes(c.id)) {
      this._cast({ ability: id, cell: c.id });
    } else {
      this.armed = null; this.uiState.targets = null; this.uiState.ring = null;
      this.audio.play('deny');
    }
  }

  _move(e) {
    const gs = this.gesture;
    if (!gs || gs.id !== e.pointerId || !this.sim) return;
    e.preventDefault();
    const p = this._pointerWorld(e);
    if (gs.armed) { this.uiState.ring = { x: p.x, y: p.y, r: ABILITIES.antibiotic.r }; return; }
    if (!gs.moved && Math.hypot(e.clientX - gs.sx, e.clientY - gs.sy) > 10) gs.moved = true;
    if (!gs.moved) return;
    const sim = this.sim;
    let hover = this.pickCell(p.x, p.y, 40);
    // цепочка: заход в свою клетку добавляет её; возврат на предыдущую — снимает
    if (hover && hover.owner === this.human) {
      const inside = Math.hypot(p.x - hover.x, p.y - hover.y) < hover.r + 8 / this.renderer.s;
      const idx = gs.chain.indexOf(hover.id);
      if (idx < 0 && inside) {
        gs.chain.push(hover.id);
        this.audio.play('ui_select', { x: hover.x }); this.vib(7);
        const v = this.renderer.views?.[hover.id]; if (v) v.impulseAt(Math.atan2(p.y - hover.y, p.x - hover.x), -30, 0.7);
      } else if (idx >= 0 && idx === gs.chain.length - 2 && inside) {
        gs.chain.pop();
      }
    }
    const last = gs.chain[gs.chain.length - 1];
    // превью-линии идут из всех выбранных, кроме клетки под пальцем (она станет целью)
    const srcs = gs.chain.filter((id) => !(hover && id === hover.id && gs.chain.length > 1 && id === last));
    this.uiState.selected = srcs.length ? srcs : gs.chain;
    this.uiState.drag = { x: p.x, y: p.y };
    this.uiState.hover = hover ? hover.id : -1;
    this._dragTip(hover, srcs, e);
    // мембрана цели «тянется» навстречу
    if (hover) { const v = this.renderer.views?.[hover.id]; if (v && Math.random() < 0.08) v.impulseAt(Math.atan2(p.y - hover.y, p.x - hover.x), 14, 0.6); }
  }

  // «нужно ≈N · шлёшь M»: сколько микробов надо принести к цели (гарнизон × защита) и сколько уйдёт сейчас
  _dragTip(hover, srcs, e) {
    if (!hover || !srcs.length || hover.owner === this.human) { this.ui.hideTip(); return; }
    const sim = this.sim;
    let send = 0;
    for (const id of srcs) { const c = sim.cells[id]; send += Math.max(1, Math.floor(c.garrison * this.fraction)); }
    const known = sim.cellVisible(this.human, hover);
    const def = sim.cellDef(hover);
    const need = known ? Math.ceil(Math.max(0, hover.garrison) * def) + 1 : null;
    this.ui.showTip(e.clientX, e.clientY, `нужно ${need == null ? '?' : '≈' + need} · шлёшь ${send}`);
  }

  _up(e) {
    const gs = this.gesture;
    if (!gs || gs.id !== e.pointerId) return;
    this.gesture = null; this.ui.hideTip();
    try { this.canvas.releasePointerCapture(e.pointerId); } catch (er) { /* noop */ }
    if (this.screen !== 'play') { this._clearGesture(); return; }
    const p = this._pointerWorld(e);
    if (gs.armed) {
      this._cast({ ability: 'antibiotic', x: p.x, y: p.y });
      return;
    }
    const sim = this.sim;
    const dur = performance.now() - gs.t0;
    this.uiState.drag = null; this.uiState.hover = -1;
    const target = this.pickCell(p.x, p.y, 40);
    const srcs = target ? gs.chain.filter((id) => id !== target.id) : [];
    if (gs.moved && target && srcs.length) {
      this.sim.command({ type: 'send', strain: this.human, from: srcs, to: target.id, frac: this.fraction });
      if (this.tut) { this.tut.flags.sent++; if (srcs.length > 1) this.tut.flags.chain = true; }
      this.audio.play('ui_select', { x: target.x });
      this.uiState.selected = [];
      const v = this.renderer.views?.[target.id]; if (v) v.impulseAt(Math.atan2(p.y - target.y, p.x - target.x), 22, 0.7);
      return;
    }
    this.uiState.selected = [];
    // тап по своей клетке — радиальное меню
    if (!gs.moved && dur < 600) {
      const c = sim.cells[gs.chain[0]];
      if (c && c.owner === this.human) this._openRadial(c);
    }
  }
  _cancel(e) {
    const gs = this.gesture;
    if (!gs || gs.id !== e.pointerId) return;
    this.gesture = null; this.ui.hideTip(); this.uiState.selected = []; this.uiState.drag = null; this.uiState.hover = -1;
    if (gs.armed) { this.uiState.ring = null; this.armed = null; }
  }

  _openRadial(c) {
    const sc = this.cellScreen(c.id);
    this.uiState.selected = [c.id];
    this.ui.showRadial(c, sc.x, sc.y, sc.r, this.sim, (pick) => {
      if (pick === 'grow') { this.sim.command({ type: 'upgrade', strain: this.human, cell: c.id }); if (this.tut) this.tut.flags.upgraded = true; }
      else this.sim.command({ type: 'spec', strain: this.human, cell: c.id, spec: pick });
      this.audio.play('ui_select', { x: c.x });
    });
    if (this.tut) this.tut.flags.menu = true;
    this.audio.play('menu_open');
    this.vib(8);
  }
  onRadialClosed() { this.uiState.selected = []; }

  // ——— главный цикл ———
  _loop(ts) {
    requestAnimationFrame((t) => this._loop(t));
    let dt = (ts - this.last) / 1000; this.last = ts;
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.1);
    // FPS и авто-снижение качества
    this.fpsAcc += dt; this.fpsN++;
    if (this.fpsAcc >= 0.5) {
      const f = this.fpsN / this.fpsAcc; this.fps = this.fps * 0.6 + f * 0.4; this.fpsAcc = 0; this.fpsN = 0;
      if (!HQ && this.screen === 'play' && this.fps < 45) { this.lowT += 0.5; if (this.lowT >= 4 && this.qLevel < 3) { this.qLevel++; this.lowT = 0; this._resize(); this.renderer.setQuality(1 - this.qLevel * 0.25); } }
      else this.lowT = Math.max(0, this.lowT - 0.25);
    }
    const sim = this.sim;
    if (!sim) return;
    let steps = 0;
    const demoScreen = this.screen === 'menu' || this.screen === 'campaign' || this.screen === 'quick';
    const running = (this.screen === 'play' || demoScreen) && !this.paused;
    if (running && !sim.over) {
      this.acc += dt * (this.screen === 'play' ? this.speed : 1);
      while (this.acc >= DT && steps < 8) { sim.step(); this.acc -= DT; steps++; }
      if (steps === 8) this.acc = 0;
    }
    const alpha = this.acc / DT;
    // демо перезапускается по завершении
    if (demoScreen && (sim.over || sim.t > 300)) { const sc = this.screen; this.startDemo(); this.screen = sc; return; }
    // подсказки обучения
    if (this.screen === 'play' && this.tut && !sim.over) {
      const h = this.tut.update(dt, this);
      this.ui.setHint(h ? h.text : null, h && h.highlight);
      this.uiState.pipette = h && h.pipette ? h.pipette : null;
      if (this.tut.done) { this.ui.setHint(null); this.uiState.pipette = null; }
    } else if (this.uiState.pipette) { this.uiState.pipette = null; }
    if (this.screen === 'play') {
      this.ui.updateHud(sim);
      this.audio.setIntensity(Math.min(1, sim.mc / 160));
    }
    const vdt = this.paused ? dt * 0.15 : dt * (this.screen === 'play' ? Math.min(this.speed, 2) : 1);
    if (this._fb && !this.renderer.sim && this.sim) return;      // переключение рендера ещё идёт
    try {
      this.renderer.frame(vdt, alpha, this.screen === 'play' || this.screen === 'pause' ? this.uiState : null);
      this.renderErr = 0;
    } catch (e) {
      this.renderErr = (this.renderErr || 0) + 1;
      if (this.renderErr >= 3 && this.renderer.kind === 'webgl') this._fallbackToCanvas(e);
      else if (this.renderErr === 1) console.error('Ошибка кадра', e);
    }
    // итог
    if (this.screen === 'play' && sim.over && !this.shown) {
      this.resultT += dt;
      if (this.resultT > (sim.over.forced ? 0.2 : 1.8)) this._showResult();
    }
  }

  _showResult() {
    this.shown = true;
    const sim = this.sim, o = sim.over, info = this.info;
    let stars = 0, hint = '';
    if (info.mode === 'campaign' && o.result === 'win') {
      stars = starsFor(sim, info.level);
      const prev = recordResult(info.level, stars, o.time);
      if (!prev.best || o.time < prev.best) hint = prev.best ? 'Новый лучший результат.' : '';
      const par = LEVELS[info.level - 1].par;
      const parTxt = `${Math.floor(par / 60)}:${String(par % 60).padStart(2, '0')}`;
      const need = [];
      if (o.time > par) need.push(`быстрее ${parTxt}`);
      if (sim.strains[0].startLost > 0) need.push('без потери стартовых клеток');
      if (need.length) hint += (hint ? ' ' : '') + 'Больше звёзд: ' + need.join(' и ') + '.';
    }
    if (info.mode === 'quick' && o.result === 'win') {
      const prev = this.save.bestQuick;
      if (!prev || o.time < prev) { this.save.bestQuick = Math.round(o.time); writeSave(); hint = prev ? 'Новый рекорд быстрого боя.' : 'Первый рекорд быстрого боя записан.'; }
    }
    this.audio.play(o.result === 'win' ? 'win' : 'lose');
    this.vib(o.result === 'win' ? [20, 60, 20] : [40]);
    this.ui.hideRadial();
    this.ui.showResult(sim, { ...info, stars, hint });
    this.screen = 'result';
  }

  // ——— тестовый хук ———
  // «Назад» в Android-обёртке: игра → пауза, пауза → продолжить, экраны меню → главное меню. true — обработано
  _back() {
    if (this.ui.radialOpen()) { this.ui.hideRadial(); return true; }
    if (this.armed) { this.armed = null; this.uiState.targets = null; this.uiState.ring = null; return true; }
    if (this.screen === 'play') { this.pause(); return true; }
    if (this.screen === 'pause') { this.resume(); return true; }
    if (this.screen === 'campaign' || this.screen === 'quick') { this.ui.show('menu'); return true; }
    if (this.screen === 'result') { this.toMenu(); return true; }
    return false;
  }

  _exposeHook() {
    const g = this;
    window.__petriBack = () => g._back();
    window.__game = {
      get state() {
        const sim = g.sim;
        return {
          screen: g.screen, mode: g.mode, level: g.info?.level ?? 0, speed: g.speed, paused: g.paused, fps: Math.round(g.fps * 10) / 10,
          renderer: g.renderer.kind, quality: g.qLevel, fraction: g.fraction, armed: g.armed,
          t: sim ? Math.round(sim.t * 100) / 100 : 0, over: sim ? sim.over : null, fog: sim ? sim.fog : false, human: g.human,
          tutorial: g.tut ? { step: g.tut.step, done: g.tut.done, flags: g.tut.flags } : null,
          strains: sim ? sim.strains.map((s) => ({ id: s.id, kind: s.kind, character: s.character, alive: s.alive, nutrient: Math.floor(s.nutrient), cells: s.cellCount, pop: Math.round(sim.population(s.id)), area: Math.round(sim.areaShare(s.id) * 100), abilities: s.abilities, cd: s.cd, startLost: s.startLost })) : [],
          cells: sim ? sim.cells.map((c) => ({ id: c.id, owner: c.owner, garrison: Math.floor(c.garrison * 10) / 10, level: c.level, type: c.type, spec: c.spec, x: Math.round(c.x), y: Math.round(c.y), r: Math.round(c.r), up: c.up > 0, toxin: c.toxin > 0 })) : [],
          swarms: sim ? { total: sim.mc, byStrain: sim.strains.map((s) => { let n = 0; for (let i = 0; i < sim.mc; i++) if (sim.mowner[i] === s.id) n++; return n; }) } : null,
          hist: sim ? { points: sim.hist.t.length, caps: sim.hist.caps.length } : null,
        };
      },
      sim: () => g.sim,
      startQuick: (o) => { g.audio.unlock(); g.startQuick(o || {}); },
      startCampaign: (n) => { g.audio.unlock(); g.startCampaign(n); },
      command: (cmd) => g.sim.command({ strain: g.human, ...cmd }),
      setSpeed: (k) => g.setSpeed(k),
      setFraction: (f) => g.setFraction(f),
      skipTutorial: () => { if (g.tut) g.tut.skip(); g.ui.setHint(null); g.uiState.pipette = null; },
      forceWin: () => { if (g.sim && g.screen === 'play') g.sim.force('win'); },
      forceLose: () => { if (g.sim && g.screen === 'play') g.sim.force('lose'); },
      pause: () => g.pause(), resume: () => g.resume(),
      toMenu: () => g.toMenu(),
      cellScreen: (id) => g.cellScreen(id),
      worldToScreen: (x, y) => ({ x: g.renderer.ox + x * g.renderer.s, y: g.renderer.oy + y * g.renderer.s }),
      abilityTap: (id) => g.abilityTap(id),
      renderer: () => g.renderer,
      // только для тестов: перемотка симуляции и автопилот игрока
      fastForward: (sec) => { const sim = g.sim; const n = Math.round(sec / DT); for (let i = 0; i < n && !sim.over; i++) { sim.step(); sim.evTail = sim.evHead; } g.renderer.resync(); },
      autopilot: (on, character = 'scavenger', difficulty = 'medium') => {
        const sim = g.sim, st = sim.strains[g.human];
        st.ai = on ? new AIController(sim, g.human, character, difficulty, new Rng(777)) : null;
      },
    };
  }
}

const game = new Game();
game.init().catch((e) => {
  console.error('Ошибка запуска', e);
  const pre = document.createElement('pre');
  pre.style.cssText = 'position:fixed;top:0;left:0;z-index:9;color:#a00;font:12px monospace;white-space:pre-wrap';
  pre.textContent = String((e && e.stack) || e);
  document.body.appendChild(pre);
});
