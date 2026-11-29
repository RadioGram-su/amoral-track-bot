// «Петри» — точка входа: цикл, экраны, сохранения, тестовый хук.
import { createNoise2D, createNoise3D, createNoise4D } from 'simplex-noise';
import { Sim } from './core/sim.js';
import { DT, B, ABILITY_NAMES } from './core/balance.js';
import { CAMPAIGN, levelConfig, starsFor } from './core/campaign.js';
import { makeRng, hashSeed } from './core/rng.js';
import { View, worldHeightFor } from './render/view.js';
import { Scene } from './render/scene.js';
import { buildAtlas } from './render/atlas.js';
import { WebGLRenderer, makeNoiseData } from './render/webgl.js';
import { CanvasRenderer } from './render/canvas2d.js';
import { Overlay } from './render/overlay.js';
import { Audio } from './audio.js';
import { Input } from './ui/input.js';
import { Tutorial } from './ui/tutorial.js';
import { buildDOM, renderMenu, renderCampaign, setupHUD, updateHUD, renderJournal, syncSound, syncQuick, toast, drawPreview } from './ui/dom.js';

const store = {
  get(k, d) { try { const v = localStorage.getItem('petri.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('petri.' + k, JSON.stringify(v)); } catch (e) { /* хранилище недоступно — играем без него */ } },
};

const PERS = ['predator', 'colonizer', 'scavenger'];
const ABILITY_HINT = {
  toxin: 'Токсин: тапни по вражеской клетке — 6 с она не растёт и не выпускает',
  antibiotic: 'Антибиотик: веди пальцем и отпусти — −35 % чужих микробов и −20 % гарнизонов в круге',
  nutrient: 'Капля: тапни по своей клетке — +25 микробов, даже сверх вместимости',
};
const SIZES = { s: 12, m: 17, l: 23 };

class App {
  constructor() {
    this.screen = 'boot';
    this.mode = 'demo';
    this.level = 1;
    this.speed = 1;
    this.player = 0;
    this.sim = null;
    this.abilityMode = null;
    this.tutorial = null;
    this.attempt = 0;
    this.settings = Object.assign({ sound: true, fraction: 0.5 }, store.get('settings', {}));
    this.fraction = this.settings.fraction;
    this.quick = Object.assign({ seed: 482913, enemies: 1, difficulty: 'easy', fog: false, size: 'm' }, store.get('quick', {}));
    this.progress = Object.assign({ stars: {}, best: {}, bestQuick: null, entries: 0, tutorialDone: {} }, store.get('progress', {}));
    this.fps = 60; this.fpsAcc = 0; this.fpsN = 0; this.fpsWin = 0; this.lowFrames = 0;
    this.quality = 2;
    this.reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  init() {
    const noiseRng = makeRng(hashSeed('petri-visual'));
    this.noise2 = createNoise2D(noiseRng);
    this.noise3 = createNoise3D(noiseRng);
    const noise4 = createNoise4D(noiseRng);
    this.canvas = document.getElementById('gl');
    this.ovCanvas = document.getElementById('ov');
    this.view = new View();
    this.atlas = buildAtlas();
    const noiseData = makeNoiseData(noise4);
    const forceCanvas = /[?&]canvas\b/.test(location.search);
    this.noiseData = noiseData;
    this.renderer = forceCanvas ? null : WebGLRenderer.create(this.canvas, this.atlas, noiseData);
    if (!this.renderer) this.useCanvasFallback(!forceCanvas);
    this.bindContextEvents();
    this.overlay = new Overlay(this.ovCanvas);
    this.scene = new Scene(this.noise2, this.noise3);
    this.scene.reduced = this.reduced;
    this.audio = new Audio();
    this.audio.enabled = this.settings.sound;
    buildDOM(this);
    syncQuick(this);
    this.input = new Input(this, document.getElementById('touch'));
    window.addEventListener('resize', () => this.onResize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.onResize(), 120));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { if (this.screen === 'game') this.pause(); this.audio.suspend(); }
      else this.audio.resume();
    });
    this.onResize();
    this.startDemo();
    this.show('menu');
    this.last = performance.now();
    requestAnimationFrame((t) => this.frame(t));
  }

  // Canvas 2D на свежем канвасе: если WebGL уже занял старый, getContext('2d') вернул бы null
  useCanvasFallback(replace) {
    if (replace) {
      const c2 = this.canvas.cloneNode(false);
      this.canvas.replaceWith(c2);
      this.canvas = c2;
    }
    this.renderer = new CanvasRenderer(this.canvas);
  }

  bindContextEvents() {
    const cv = this.canvas;
    cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.ctxLost = true; });
    cv.addEventListener('webglcontextrestored', () => {
      const r = WebGLRenderer.create(this.canvas, this.atlas, this.noiseData);
      if (r) this.renderer = r; else this.useCanvasFallback(true);
      this.renderer.setQuality(this.quality);
      this.ctxLost = false;
      this.onResize();
    });
  }

  onResize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = window.innerWidth, h = window.innerHeight;
    // качество: разрешение препарата (интерфейс-оверлей всегда в полном DPR)
    const qs = [0.58, 0.78, 1][this.quality];
    const gdpr = Math.max(1, dpr * qs);
    this.canvas.width = Math.round(w * gdpr); this.canvas.height = Math.round(h * gdpr);
    this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
    this.ovCanvas.width = Math.round(w * dpr); this.ovCanvas.height = Math.round(h * dpr);
    this.ovCanvas.style.width = w + 'px'; this.ovCanvas.style.height = h + 'px';
    const cs = getComputedStyle(document.documentElement);
    const insets = { top: parseFloat(cs.getPropertyValue('--st')) || 0, bottom: parseFloat(cs.getPropertyValue('--sb')) || 0 };
    this.view.resize(w, h, dpr, this.sim ? this.sim.H : worldHeightFor(w, h), insets);
    this.renderer.resize(this.canvas.width, this.canvas.height);
  }

  // ---------- экраны ----------
  show(name) {
    this.screen = name;
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('on', s.id === name));
    document.getElementById('hud').classList.toggle('on', name === 'game' || name === 'pause');
    document.getElementById('hud').classList.toggle('paused', name === 'pause');
    document.getElementById('btnSoundMenu').style.display = name === 'menu' ? '' : 'none';
    if (name === 'menu') renderMenu(this);
    if (name === 'campaign') renderCampaign(this);
    if (name === 'quick') drawPreview(this);
    // на титульном листе демо-чашка вписывается в окно между карточкой и кнопками
    const field = name === 'menu' ? this.menuField() : null;
    if ((field && JSON.stringify(field) !== JSON.stringify(this.view.override)) || (!field && this.view.override)) {
      this.view.override = field;
      this.onResize();
    }
    if (name !== 'game' && name !== 'pause') { this.abilityMode = null; this.overlay.radial = null; this.input && this.input.reset(); }
    else if (name === 'pause') { this.overlay.closeRadial(); this.input && this.input.reset(); }
  }

  menuField() {
    const label = document.querySelector('#menu .label'), acts = document.querySelector('#menu .menu-actions');
    if (!label || !acts) return null;
    const a = label.getBoundingClientRect(), b = acts.getBoundingClientRect();
    if (b.top - a.bottom < 120) return null;
    return { top: Math.round(a.bottom + 16), bottom: Math.round(window.innerHeight - b.top + 16) };
  }

  toMenu() {
    this.tutorial && this.tutorial.show('');
    this.tutorial = null;
    this.overlay.pipette = null;
    this.startDemo();
    this.show('menu');
  }

  // ---------- матчи ----------
  newSim(cfg, { player = 0, mode, seed }) {
    cfg.H = cfg.H || worldHeightFor(this.view.cssW, this.view.cssH);
    this.sim = new Sim(cfg);
    this.player = player;
    this.mode = mode;
    this.view.resize(this.view.cssW, this.view.cssH, this.view.dpr, this.sim.H, { top: this.view.safeTop, bottom: this.view.safeBottom });
    this.scene.attach(this.sim, { player, fog: !!cfg.fog, seed: seed || 1 });
    this.acc = 0;
    this.resultShown = false;
    this.resultT = 0;
    this.abilityMode = null;
    this.overlay.radial = null;
    this.overlay.rings.clear();
    this.overlay.pipette = null;
    if (this.tutorial) this.tutorial.show('');
    this.tutorial = null;
  }

  startDemo() {
    const seed = 1 + Math.floor(Math.random() * 99999);
    const r = makeRng(seed);
    const p = PERS.slice().sort(() => r() - 0.5);
    this.newSim({ seed, cells: 15, fog: false, strains: [{ kind: 'ai', personality: p[0], difficulty: 'medium' }, { kind: 'ai', personality: p[1], difficulty: 'medium' }, { kind: 'ai', personality: p[2], difficulty: 'medium' }] }, { player: -1, mode: 'demo', seed });
    this.speed = 1;
    // немного прогреваем, чтобы чашка была уже «живой»
    for (let i = 0; i < 60 * 6; i++) this.sim.step();
    this.sim.drainEvents();
    this.scene.beforeStep();
  }

  startCampaign(n) {
    n = Math.max(1, Math.min(15, n | 0));
    if (!this.unlocked(n)) n = this.nextLevel();
    const L = CAMPAIGN[n - 1];
    this.level = n;
    this.attempt = (this.attempt + 1) % 1000;
    const cfg = levelConfig(L, { H: worldHeightFor(this.view.cssW, this.view.cssH), seedSalt: this.attempt + Math.floor(Math.random() * 1e6) });
    this.newSim(cfg, { player: 0, mode: 'campaign', seed: L.mapSeed });
    this.lastStart = { kind: 'campaign', n };
    this.speed = 1;
    setupHUD(this);
    this.show('game');
    if (L.tutorial && !this.progress.tutorialDone[L.tutorial]) { this.tutorial = new Tutorial(this, L.tutorial); this.tutorial.unlockText = L.unlock || ''; }
    else if (L.unlock) toast(L.unlock, 4500);
  }

  startQuick(o = {}) {
    const seed = (o.seed ?? this.quick.seed) >>> 0 || 1;
    const enemies = Math.max(1, Math.min(3, o.enemies ?? this.quick.enemies));
    const difficulty = o.difficulty || this.quick.difficulty;
    const fog = o.fog ?? this.quick.fog;
    const size = o.size || this.quick.size || 'm';
    const r = makeRng(hashSeed(`quick:${seed}`));
    const pers = PERS.slice().sort(() => r() - 0.5);
    const strains = [{ kind: 'human', startGarrison: 22 }];
    for (let i = 0; i < enemies; i++) strains.push({ kind: 'ai', personality: pers[i % 3], difficulty });
    const cells = o.cells || Math.max(10, Math.min(24, SIZES[size] + (enemies - 1) * 2));
    this.newSim({ seed, cells, fog, strains, types: ['normal', 'cyst', 'divider', 'flagellar', 'chemo'], specs: true }, { player: 0, mode: 'quick', seed });
    this.lastStart = { kind: 'quick', o: { seed, enemies, difficulty, fog, size, cells: o.cells } };
    this.speed = 1;
    setupHUD(this);
    this.show('game');
  }

  restart() {
    const s = this.lastStart;
    if (!s) return this.toMenu();
    if (s.kind === 'campaign') this.startCampaign(s.n); else this.startQuick(s.o);
  }

  journalNext() {
    if (this.mode === 'campaign' && this.level < 15) this.startCampaign(this.level + 1);
    else this.toMenu();
  }

  nextLevel() {
    for (let n = 1; n <= 15; n++) if (!this.progress.stars[n]) return n;
    return 15;
  }
  unlocked(n) { return n === 1 || !!this.progress.stars[n - 1]; }

  pause() {
    if (this.screen !== 'game') return;
    this.show('pause');
  }
  resume() {
    if (this.screen !== 'pause') return;
    this.show('game');
    this.last = performance.now();
  }

  setSpeed(k) { this.speed = k === 2 ? 2 : 1; }
  setFraction(f) {
    this.fraction = f; this.settings.fraction = f; this.saveSettings();
    if (this.tutorial) this.tutorial.onFraction();
  }

  toggleSound() {
    this.settings.sound = !this.settings.sound;
    this.audio.setEnabled(this.settings.sound);
    if (this.settings.sound) this.audio.unlock();
    this.saveSettings();
    syncSound(this);
  }

  haptic(ms) {
    if (!this.settings.sound) return;
    try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* нет вибро */ }
  }

  saveSettings() { store.set('settings', this.settings); store.set('quick', this.quick); }
  saveProgress() { store.set('progress', this.progress); }
  toast(m, ms) { toast(m, ms); }

  // ---------- команды игрока ----------
  command(cmd) {
    if (!this.sim) return false;
    const c = Object.assign({ strain: this.player }, cmd);
    if (c.type === 'send' && !Array.isArray(c.from)) c.from = [c.from];
    if (c.type === 'send' && c.fraction == null && c.count == null) c.fraction = this.fraction;
    this.sim.command(c);
    return true;
  }

  send(from, to) {
    this.command({ type: 'send', from, to });
    this.audio.send();
    this.haptic(10);
  }

  upgrade(cell, kind) {
    if (cell == null) return;
    const c = this.sim.cells[cell];
    if (!c || c.owner !== this.player) { this.overlay.closeRadial(); return; }
    const u = this.sim.canUpgrade(c, kind);
    if (!u.ok) { this.toast(c.upgrading ? 'клетка уже растёт' : `не хватает ${Math.ceil(u.cost - c.garrison)} микробов`); return; }
    this.command({ type: 'upgrade', cell, kind });
    this.audio.grow();
    this.haptic(12);
  }

  armAbility(a) {
    if (!this.sim || this.screen !== 'game') return;
    if (this.abilityMode === a) { this.abilityMode = null; return; }
    if (!this.sim.abilityReady(this.player, a)) {
      const s = this.sim.strains[this.player];
      this.toast(s.cd[a] > 0 ? `${ABILITY_NAMES[a]}: ещё ${Math.ceil(s.cd[a])} с` : `${ABILITY_NAMES[a]}: нужно питание ${B.abilities[a].cost}`);
      return;
    }
    this.audio.ui();
    if (a === 'viscosity') { this.command({ type: 'ability', ability: a }); this.audio.ability(a); this.haptic(12); this.toast('Вязкость: 5 с чужие стайки плывут втрое медленнее'); return; }
    this.abilityMode = a;
    this.overlay.closeRadial();
    this.toast(ABILITY_HINT[a], 3200);
  }

  useAbilityAt(px, py, cell) {
    const a = this.abilityMode;
    const sim = this.sim;
    let cmd = null;
    if (a === 'antibiotic') cmd = { type: 'ability', ability: a, x: this.view.wx(px), y: this.view.wy(py) };
    else if (cell && sim.abilityTargetOk(this.player, a, { target: cell.id })) cmd = { type: 'ability', ability: a, target: cell.id };
    if (!cmd) { this.toast(a === 'nutrient' ? 'выбери свою клетку' : 'выбери вражескую клетку'); return; }
    this.command(cmd);
    this.audio.ability(a);
    this.haptic(12);
    this.abilityMode = null;
  }

  // ---------- события симуляции → звук и вибро ----------
  onFx(e) {
    const P = this.player;
    if (this.mode === 'demo') return;
    if (this.tutorial) this.tutorial.onSimEvent(e, P);
    switch (e.type) {
      case 'release': if (e.strain === P) this.audio.bud(); break;
      case 'arrive': if (e.strain === P || this.sim.cells[e.cell].owner === P) this.audio.arrive(e.own); break;
      case 'lysis': if (this.audible(e.x, e.y)) this.audio.lysis(); break;
      case 'capture':
        if (e.to === P) { this.audio.capture(true); this.haptic(14); }
        else if (e.from === P) { this.audio.capture(false, true); this.haptic(24); }
        else if (this.audible(e.x, e.y)) this.audio.capture(false, false);
        break;
      case 'ability': {
        if (e.strain === P) break;
        const c = e.cell != null ? this.sim.cells[e.cell] : null;
        if (e.ability === 'viscosity' || this.audible(c ? c.x : e.x, c ? c.y : e.y)) this.audio.ability(e.ability);
        break;
      }
      case 'antibioticHit': if (e.strain === P || this.audible(e.x, e.y)) this.audio.splash(); break;
    }
  }

  // события вне фокуса не слышны (туман честный и для звука)
  audible(x, y) {
    if (!this.sim.fog || x == null) return true;
    return this.scene.colony.focusAt(x, y) > 0.5;
  }

  // ---------- кадр ----------
  frame(now) {
    requestAnimationFrame((t) => this.frame(t));
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (!(dt > 0)) dt = 0;
    dt = Math.min(dt, 0.1);
    this.trackFps(dt);
    const sim = this.sim;
    if (!sim) return;
    const running = this.screen === 'game' || this.screen === 'menu' || this.screen === 'campaign' || this.screen === 'quick' || this.screen === 'journal';
    if (running) {
      const sp = this.mode === 'demo' ? 0.8 : this.speed;
      this.acc += dt * sp;
      let n = 0;
      while (this.acc >= DT && n < 12) { this.scene.beforeStep(); sim.step(); this.acc -= DT; n++; }
      if (n >= 12) this.acc = 0;
      const evs = sim.drainEvents();
      if (evs.length) this.scene.onEvents(evs, (e) => this.onFx(e));
    }
    this.scene.update(this.screen === 'pause' ? dt * 0.15 : dt);
    if (!this.ctxLost) this.renderer.render(this.scene, this.view, Math.min(1, this.acc / DT));
    if (this.tutorial) this.tutorial.update(dt);
    this.overlay.draw(dt, this);
    if (this.screen === 'game' || this.screen === 'pause') updateHUD(this);
    // исходы
    if (sim.result) {
      if (this.mode === 'demo') {
        this.resultT += dt;
        if (this.resultT > 5 && this.screen === 'menu') this.startDemo();
      } else if (!this.resultShown) {
        this.resultT += dt;
        if (this.resultT > 2.4 || this.forceShow) this.showJournal();
      }
    }
  }

  trackFps(dt) {
    if (dt <= 0) return;
    this.fpsAcc += dt; this.fpsN++;
    if (this.fpsAcc >= 1) {
      this.fps = this.fpsN / this.fpsAcc;
      this.fpsAcc = 0; this.fpsN = 0;
      const inGame = !document.hidden && this.screen === 'game' && this.sim && this.sim.time > 2 && !this.qualityLock;
      if (inGame) {
        if (this.fps < 45) this.lowFrames++; else this.lowFrames = Math.max(0, this.lowFrames - 1);
        if (this.lowFrames >= 3 && this.quality > 0) {
          this.quality--;
          this.lowFrames = 0;
          this.renderer.setQuality(this.quality);
          this.scene.setQuality(this.quality);
          this.onResize();
        }
      }
    }
  }

  showJournal() {
    this.resultShown = true;
    this.forceShow = false;
    const sim = this.sim;
    const r = sim.result;
    const info = { stars: 0, best: null, newRecord: false };
    this.progress.entries = (this.progress.entries || 0) + 1;
    if (r.playerWon) this.audio.win(); else this.audio.lose();
    if (this.mode === 'campaign') {
      const L = CAMPAIGN[this.level - 1];
      const startLost = sim.cells.some((c) => c.startOwner === this.player && c.owner !== this.player) || sim.history.captures.some((c) => c.from === this.player && sim.cells[c.cell].startOwner === this.player);
      info.stars = starsFor(L, r, startLost);
      if (info.stars > (this.progress.stars[L.n] || 0)) this.progress.stars[L.n] = info.stars;
      if (r.playerWon) {
        const prev = this.progress.best[L.n];
        if (!prev || r.time < prev) { info.newRecord = true; this.progress.best[L.n] = r.time; }
        info.best = this.progress.best[L.n];
      }
    } else if (this.mode === 'quick' && r.playerWon) {
      // рекорд — для этих настроек (соперники, сложность, размер, туман); в меню — лучший из всех
      const o = this.lastStart.o;
      const key = `${o.enemies}|${o.difficulty}|${o.size}|${o.fog ? 1 : 0}`;
      const by = this.progress.bestQuickBy || (this.progress.bestQuickBy = {});
      const prev = by[key];
      if (!prev || r.time < prev) { info.newRecord = true; by[key] = r.time; }
      info.best = by[key];
      if (!this.progress.bestQuick || r.time < this.progress.bestQuick) this.progress.bestQuick = r.time;
    }
    this.saveProgress();
    this.tutorial && this.tutorial.show('');
    this.overlay.pipette = null;
    renderJournal(this, info);
    this.show('journal');
  }

  // ---------- состояние для теста ----------
  snapshot() {
    const sim = this.sim;
    const v = this.view;
    return {
      screen: this.screen, mode: this.mode, level: this.level, speed: this.speed, fraction: this.fraction,
      fps: Math.round(this.fps * 10) / 10, quality: this.quality, renderer: this.renderer.kind,
      time: sim ? Math.round(sim.time * 100) / 100 : 0,
      result: sim && sim.result ? { ...sim.result } : null,
      fog: sim ? sim.fog : false,
      strains: sim ? sim.strains.map((s) => ({ id: s.id, kind: s.kind, personality: s.personality, difficulty: s.difficulty, alive: s.alive, nutrition: Math.floor(s.nutrition), cells: sim.cells.filter((c) => c.owner === s.id).length, population: Math.round(sim.population(s.id)) })) : [],
      cells: sim ? sim.cells.map((c) => ({ id: c.id, x: c.x, y: c.y, sx: Math.round(v.sx(c.x)), sy: Math.round(v.sy(c.y)), r: Math.round(c.r * v.scale), owner: c.owner, garrison: Math.floor(c.garrison), level: c.level, type: c.type, spec: c.spec, upgrading: c.upgrading ? c.upgrading.kind : null, toxin: c.toxin > 0, out: sim.pendingOut(c) })) : [],
      swarms: sim ? sim.swarms().map((g) => ({ strain: g.strain, to: g.to, count: g.count })) : [],
      microbes: sim ? sim.mcount : 0,
      tutorial: this.tutorial ? { active: this.tutorial.active, step: this.tutorial.step } : null,
      radial: this.overlay.radial && !this.overlay.radial.closing ? { cell: this.overlay.radial.cell, items: this.overlay.radialLayout(this).map((L) => ({ kind: L.item.kind, label: L.item.label, x: Math.round(L.x), y: Math.round(L.y) })) } : null,
      abilityMode: this.abilityMode,
      abilities: sim ? sim.abilities.slice() : [],
      progress: JSON.parse(JSON.stringify(this.progress)),
    };
  }
}

function boot() {
  const app = new App();
  const fonts = document.fonts && document.fonts.load ? Promise.all(['400 14px "IBM Plex Mono"', '500 14px "IBM Plex Mono"', '300 16px "IBM Plex Sans"', '400 16px "IBM Plex Sans"', '500 16px "IBM Plex Sans"'].map((f) => document.fonts.load(f).catch(() => null))) : Promise.resolve();
  Promise.race([fonts, new Promise((r) => setTimeout(r, 800))]).then(() => app.init());
  window.__game = {
    get state() { return app.snapshot(); },
    app,
    start() { app.startCampaign(app.nextLevel()); },
    startQuick(o) { app.startQuick(o || {}); return app.snapshot(); },
    startCampaign(n) { app.progress.stars = app.progress.stars || {}; for (let i = 1; i < n; i++) if (!app.progress.stars[i]) app.progress.stars[i] = 1; app.startCampaign(n); return app.snapshot(); },
    command(cmd) { return app.command(cmd); },
    setSpeed(k) { app.setSpeed(k); },
    skipTutorial() { if (app.tutorial) app.tutorial.skip(); },
    // для теста: зафиксировать качество (скриншоты как на телефоне с GPU) или вернуть автоподстройку
    setQuality(q, lock = true) { app.quality = Math.max(0, Math.min(2, q | 0)); app.qualityLock = lock; app.renderer.setQuality(app.quality); app.scene.setQuality(app.quality); app.onResize(); },
    pause() { app.pause(); },
    resume() { app.resume(); },
    menu() { app.toMenu(); },
    tap(x, y) {
      const el = document.getElementById('touch');
      const opt = { clientX: x, clientY: y, pointerId: 7, bubbles: true, isPrimary: true, pointerType: 'touch' };
      el.dispatchEvent(new PointerEvent('pointerdown', opt));
      el.dispatchEvent(new PointerEvent('pointerup', opt));
    },
    forceWin() { if (!app.sim || app.mode === 'demo') return; for (const c of app.sim.cells) if (c.owner >= 0 && c.owner !== app.player) { c.owner = app.player; c.garrison = 5; app.sim.areaDirty = true; } app.forceShow = true; },
    forceLose() { if (!app.sim || app.mode === 'demo') return; for (const c of app.sim.cells) if (c.owner === app.player) { c.owner = 1; c.garrison = 5; app.sim.areaDirty = true; } app.forceShow = true; },
  };
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
