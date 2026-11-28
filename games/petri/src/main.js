// Точка входа: режимы (титул, меню, игра, пауза, итог), цикл с фиксированным шагом, звук по событиям,
// адаптация качества по FPS, тестовый хук window.__game.
import { app } from './state.js';
import { createMatch, step, command, checksum } from './core/match.js';
import { DT } from './core/balance.js';
import { campaignConfig, quickConfig, LEVELS } from './core/campaign.js';
import { createRenderer, resizeRenderer, bindMatch, drawFrame } from './render/renderer.js';
import { attachInput, pickAbility } from './ui/input.js';
import { mountHud, showHud, hideHud, updateHud, toast, setSpeedLabel, setSoundIcon } from './ui/hud.js';
import { mountRadial, renderRadial, closeRadial } from './ui/radial.js';
import { mountTutorial, startTutorial, skipTutorial, tutorialEvent, updateTutorial } from './ui/tutorial.js';
import * as screens from './ui/screens.js';
import { renderJournal } from './ui/journal.js';
import * as audio from './audio.js';
import * as storage from './storage.js';

const canvas = document.getElementById('scene');
const layer = document.getElementById('app');
const renderer = createRenderer(canvas);
app.cam = renderer.cam;
app.lowQ = false;

let dprBase = Math.min(2, window.devicePixelRatio || 1);
let dprCur = dprBase;
let serial = 0;
let demoTimer = 0;
let resultTimer = 0;
let acc = 0;
let lastCfg = null;
let lastMeta = null;
let lastNow = performance.now();
let fpsFrames = 0;
let fpsWindow = 0;
let lastFps = 60;

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  resizeRenderer(renderer, w, h, dprCur);
}

// ---------- Режимы ----------

function startDemo() {
  clearTimeout(demoTimer);
  demoTimer = 0;
  const seed = 'menu-' + Math.floor(Math.random() * 1e6);
  const cfg = quickConfig({ seed, enemies: 3, difficulty: 'medium', fog: false, size: 18 });
  cfg.strains.forEach((s, i) => {
    s.human = false;
    if (!s.character) s.character = ['colonizer', 'predator', 'scavenger', 'predator'][i];
    s.diff = 'medium';
  });
  app.kind = 'demo';
  app.st = createMatch(cfg);
  bindMatch(renderer, app.st, 'demo' + (++serial));
  app.radialCell = null;
}

function startMatch(cfg, meta) {
  lastCfg = cfg;
  lastMeta = meta;
  app.kind = meta.kind;
  app.meta = meta;
  app.level = meta.level || 0;
  app.st = createMatch(cfg);
  app.mode = 'game';
  app.speed = 1;
  app.share = app.share || 0.5;
  app.ability = null;
  app.hints = [];
  app.selected = [];
  app.preview = null;
  app.resultShown = false;
  acc = 0;
  clearTimeout(resultTimer);
  bindMatch(renderer, app.st, 'm' + (++serial));
  audio.ensure();
  closeRadial();
  screens.hideScreen();
  const title = meta.kind === 'campaign' ? `Препарат ${meta.level}` : 'Быстрый бой';
  showHud(app.st, title);
  setSpeedLabel();
  if (meta.kind === 'campaign') startTutorial(meta.level);
  else skipTutorial();
}

function goMenu() {
  app.mode = 'menu';
  hideHud();
  closeRadial();
  skipTutorial();
  screens.showMain();
  if (app.kind !== 'demo') startDemo();
}

function showResult() {
  if (!app.st || !app.st.over || app.mode === 'menu' || app.mode === 'title') return;
  app.mode = 'result';
  hideHud();
  closeRadial();
  skipTutorial();
  const el = screens.showRaw('result');
  const st = app.st;
  const won = !!(st.result && st.result.win);
  const campaign = app.kind === 'campaign';
  const hasNext = campaign && won && app.level < LEVELS.length;
  const btns = `${hasNext ? '<button class="btn primary" data-act="next">Дальше</button>' : ''}<button class="btn${hasNext ? '' : ' primary'}" data-act="restart">Заново</button><button class="btn" data-act="toMenu">В меню</button>`;
  renderJournal(el, st, app.meta, btns);
  audio.play(won ? 'win' : 'lose');
  app.actions.buzz(won ? 30 : 20);
}

// ---------- Действия (кнопки) ----------

app.actions = {
  goTitle() {
    app.mode = 'title';
    screens.showTitle();
  },
  goMenu,
  goCampaign() {
    app.mode = 'menu';
    screens.showCampaign();
  },
  goQuick() {
    app.mode = 'menu';
    screens.showQuick();
  },
  goSettings() {
    app.mode = 'menu';
    screens.showSettings();
  },
  goMain() {
    goMenu();
  },
  startCampaign(ds) {
    const n = Number(ds.n);
    const d = storage.data();
    const locked = n > 1 && !(d.campaign.stars[n - 2] > 0);
    if (locked) return;
    const cfg = campaignConfig(n);
    startMatch(cfg, { kind: 'campaign', level: n, par: LEVELS[n - 1].par });
  },
  startQuick() {
    const v = screens.quickValues();
    const cfg = quickConfig({ seed: v.seed, enemies: v.enemies, difficulty: v.difficulty, fog: v.fog, size: v.size });
    startMatch(cfg, { kind: 'quick', difficulty: v.difficulty, par: null });
  },
  qset(ds) {
    screens.quickSet(ds.k, ds.v);
  },
  qRandom() {
    screens.quickRandom();
  },
  toggleSound() {
    const s = storage.data().settings;
    s.sound = !s.sound;
    storage.save();
    audio.setOn(s.sound);
    audio.ensure();
    setSoundIcon();
    screens.setSoundLabels();
    if (app.mode === 'menu') screens.showSettings();
  },
  sound() {
    app.actions.toggleSound();
  },
  toggleHaptics() {
    const s = storage.data().settings;
    s.haptics = !s.haptics;
    storage.save();
    screens.showSettings();
  },
  resetProgress() {
    if (app.resetArmed) {
      storage.reset();
      app.resetArmed = false;
      toast('сохранения сброшены');
      screens.showSettings();
      return;
    }
    app.resetArmed = true;
    toast('нажми ещё раз, чтобы сбросить');
    setTimeout(() => (app.resetArmed = false), 3000);
  },
  pause() {
    if (app.mode !== 'game' || (app.st && app.st.over)) return;
    app.mode = 'pause';
    closeRadial();
    screens.showPause();
  },
  resume() {
    if (app.mode !== 'pause') return;
    app.mode = 'game';
    screens.hideScreen();
  },
  restart() {
    if (!lastCfg) return;
    // Конфиг заново: сид тот же — матч детерминирован.
    const cfg = JSON.parse(JSON.stringify(lastCfg));
    if (lastMeta.kind === 'campaign') {
      const fresh = campaignConfig(lastMeta.level);
      startMatch(fresh, lastMeta);
    } else {
      startMatch(cfg, lastMeta);
    }
  },
  toMenu() {
    goMenu();
  },
  next() {
    const n = app.level + 1;
    if (n <= LEVELS.length) app.actions.startCampaign({ n: String(n) });
  },
  speed() {
    app.speed = app.speed === 1 ? 2 : 1;
    setSpeedLabel();
  },
  skipTutorial() {
    skipTutorial();
  },
  pickAbility(id) {
    if (app.st) pickAbility(app.st, id);
  },
  issue(cmd) {
    if (app.st) {
      const v = command(app.st, cmd);
      if (!v.ok) toast(v.reason + (v.missing ? `: нужно ещё ${v.missing}` : ''));
      else tutorialEvent(cmd.type === 'upgrade' ? 'grow' : cmd.type === 'spec' ? 'spec' : cmd.type);
    }
  },
  toast(msg) {
    toast(msg);
  },
  buzz(ms) {
    audio.buzz(ms);
  },
  tutorialEvent(id, data) {
    tutorialEvent(id, data);
  },
  onSend() {},
};

// ---------- Ввод с клавиатуры (десктоп) и видимость вкладки ----------

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'Space') {
    e.preventDefault();
    if (app.mode === 'game') app.actions.pause();
    else if (app.mode === 'pause') app.actions.resume();
  } else if (e.code === 'Escape' && app.mode === 'game') {
    app.actions.pause();
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && app.mode === 'game') app.actions.pause();
});
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 150));

// ---------- Звук по событиям симуляции ----------

function sfx(st) {
  for (const e of st.events) {
    if (e.k === 'arrive') audio.play('arrive');
    else if (e.k === 'lysis') audio.play('lysis');
    else if (e.k === 'capture') {
      audio.play('capture', e.s === 0);
      if (e.s === 0) app.actions.buzz(18);
    } else if (e.k === 'levelup') audio.play('grow');
    else if (e.k === 'spec') audio.play('spec');
  }
}

// ---------- Цикл ----------

function uiState(st) {
  return {
    selected: app.selected,
    preview: app.preview,
    hints: app.hints || [],
    fog: !!st.fog && app.kind !== 'demo',
  };
}

function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.1, (now - lastNow) / 1000);
  lastNow = now;
  app.t += dt;
  fpsFrames++;
  fpsWindow += dt;
  if (fpsWindow >= 2) {
    lastFps = fpsFrames / fpsWindow;
    fpsFrames = 0;
    fpsWindow = 0;
    // Адаптация качества: ниже 45 fps — без размытия тумана; ниже 32 — меньше пикселей.
    if (lastFps < 45) {
      renderer.lowQ = true;
      app.lowQ = true;
    } else if (lastFps > 56) {
      renderer.lowQ = false;
      app.lowQ = false;
    }
    if (lastFps < 32 && dprCur > 1) {
      dprCur = Math.max(1, dprCur - 0.5);
      resize();
    }
  }
  const st = app.st;
  if (!st) return;
  if (app.mode === 'game' && !st.over) {
    acc += dt * app.speed;
    let n = 0;
    while (acc >= DT && n < 12) {
      step(st);
      acc -= DT;
      n++;
    }
    if (n >= 12) acc = 0;
  } else if (app.kind === 'demo' && !st.over) {
    acc += dt;
    let n = 0;
    while (acc >= DT && n < 12) {
      step(st);
      acc -= DT;
      n++;
    }
    if (n >= 12) acc = 0;
  }
  if (app.kind === 'demo' && st.over && !demoTimer) {
    demoTimer = setTimeout(() => {
      demoTimer = 0;
      if (app.kind === 'demo' && (app.mode === 'title' || app.mode === 'menu')) startDemo();
    }, 1500);
  }
  if (app.mode === 'game') {
    sfx(st);
    if (st.over && !app.resultShown) {
      app.resultShown = true;
      resultTimer = setTimeout(showResult, 1300);
    }
  }
  drawFrame(renderer, st, app.t, dt, uiState(st));
  if (app.mode === 'game') {
    updateHud(st);
    renderRadial(st, renderer.cam);
    updateTutorial(st, renderer.cam, app.t);
  }
}

// ---------- Старт ----------

function boot() {
  mountHud(layer);
  mountRadial(layer);
  mountTutorial(layer);
  screens.mountScreens(layer);
  audio.initFromStorage();
  resize();
  attachInput(canvas, renderer.cam);
  app.mode = 'title';
  startDemo();
  screens.showTitle();
  requestAnimationFrame((t) => {
    lastNow = t;
    tick(t);
  });
}

// Тестовый хук (см. test/smoke.cjs). Только чтение состояния и управление.
window.__game = {
  get screen() {
    return app.mode;
  },
  get state() {
    return app.st;
  },
  get fps() {
    return lastFps;
  },
  get lowQ() {
    return renderer.lowQ;
  },
  get dpr() {
    return dprCur;
  },
  checksum() {
    return app.st ? checksum(app.st) : 0;
  },
  startQuick(opts = {}) {
    const cfg = quickConfig({ seed: String(opts.seed ?? 1), enemies: opts.enemies ?? 1, difficulty: opts.difficulty ?? 'easy', fog: !!opts.fog, size: opts.size ?? 12 });
    startMatch(cfg, { kind: 'quick', difficulty: opts.difficulty ?? 'easy', par: null });
  },
  startCampaign(n) {
    app.actions.startCampaign({ n: String(n) });
  },
  command(cmd) {
    if (!app.st) return { ok: false, reason: 'нет матча' };
    const v = command(app.st, cmd);
    return v;
  },
  setSpeed(k) {
    app.speed = k;
    setSpeedLabel();
  },
  skipTutorial() {
    skipTutorial();
  },
  pause() {
    app.actions.pause();
  },
  resume() {
    app.actions.resume();
  },
  forceWin() {
    if (!app.st) return;
    for (const c of app.st.cells) if (c.owner !== 0) c.owner = -1;
    app.st.dirty = true;
  },
  forceLose() {
    if (!app.st) return;
    for (const c of app.st.cells) if (c.owner === 0) c.owner = -1;
    app.st.dirty = true;
  },
  // Экранные координаты (CSS px) → клетка/точка мира.
  cellAt(x, y) {
    const st = app.st;
    if (!st) return null;
    const cam = renderer.cam;
    const wx = cam.rot ? (y - cam.oy) / cam.s : (x - cam.ox) / cam.s;
    const wy = cam.rot ? (x - cam.ox) / cam.s : (y - cam.oy) / cam.s;
    let best = null;
    let bd = Infinity;
    for (const c of st.cells) {
      const d = Math.hypot(c.x - wx, c.y - wy);
      if (d < bd) {
        bd = d;
        best = c.id;
      }
    }
    return best;
  },
  screenOf(id) {
    const c = app.st && app.st.cells[id];
    if (!c) return null;
    const cam = renderer.cam;
    return cam.rot ? { x: cam.ox + c.y * cam.s, y: cam.oy + c.x * cam.s } : { x: cam.ox + c.x * cam.s, y: cam.oy + c.y * cam.s };
  },
  cells() {
    if (!app.st) return [];
    return app.st.cells.map((c) => ({ id: c.id, owner: c.owner, garrison: c.garrison, level: c.level, type: c.type, spec: c.spec, x: c.x, y: c.y, cap: c.cap }));
  },
  info() {
    const st = app.st;
    if (!st) return null;
    return {
      mode: app.mode,
      kind: app.kind,
      t: st.t,
      steps: st.steps,
      over: st.over,
      result: st.result,
      cellCount: st.cellCount.slice(),
      microbes: st.microbes.length,
      nutrition: st.strains.map((s) => s.nutrition),
      sent: st.stats.sent.slice(),
      captures: st.stats.captures.length,
      speed: app.speed,
      fog: st.fog,
    };
  },
};

boot();
