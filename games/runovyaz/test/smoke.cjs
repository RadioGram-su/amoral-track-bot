#!/usr/bin/env node
/* Автотест «Руновязи»: Playwright + Chromium, без сети.
   Запуск: node games/runovyaz/test/smoke.cjs  (код выхода 0 — всё хорошо) */
'use strict';
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const HTML = path.join(ROOT, 'web', 'index.html');
const FILE_URL = pathToFileURL(HTML).href;
const SHOTS = path.join(ROOT, 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });

const failures = [];
function check(cond, msg) {
  if (cond) console.log('  ✓ ' + msg);
  else { failures.push(msg); console.log('  ✗ ' + msg); }
  return cond;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(page, fn, arg, timeout, every) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const v = await page.evaluate(fn, arg);
    if (v) return v;
    await sleep(every || 100);
  }
  return null;
}
const state = page => page.evaluate(() => window.__game.state);

// ---------- Синтетические росчерки для теста распознавателя ----------
function makeRng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function strokeFactory(rng) {
  const R = (a, b) => a + (b - a) * rng();
  const gauss = () => { let u = 0; while (u === 0) u = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng()); };
  function polyFn(v) {
    const seg = []; let total = 0;
    for (let i = 0; i < v.length - 1; i++) { const l = Math.hypot(v[i + 1][0] - v[i][0], v[i + 1][1] - v[i][1]); seg.push(l); total += l; }
    return t => {
      let d = t * total;
      for (let i = 0; i < seg.length; i++) {
        if (d <= seg[i] || i === seg.length - 1) { const k = seg[i] ? Math.min(1, d / seg[i]) : 0; return [v[i][0] + (v[i + 1][0] - v[i][0]) * k, v[i][1] + (v[i + 1][1] - v[i][1]) * k]; }
        d -= seg[i];
      }
    };
  }
  function shape(name) {
    switch (name) {
      case 'fire': { const a = R(0.7, 1.5), ap = R(0.4, 0.6); return polyFn([[0, 1], [ap * a, 0], [a, 1]]); }
      case 'lightning': { const a = R(0.7, 1.4), s1 = R(-0.06, 0.06), s2 = R(-0.06, 0.06); return polyFn([[0, s1], [a, -s1], [R(-0.05, 0.08), 1 + s2], [a, 1 - s2]]); }
      case 'ice': { const sag = R(-0.04, 0.04); return t => [t, Math.sin(t * Math.PI) * sag]; }
      case 'beam': { const sag = R(-0.04, 0.04); return t => [Math.sin(t * Math.PI) * sag, t]; }
      case 'vortex': { const st = R(0, Math.PI * 2), sw = R(5.9, 6.8), asp = R(0.8, 1.25); return t => [Math.cos(st + sw * t) * asp, Math.sin(st + sw * t)]; }
      default: { // каракули: сплайн Катмулла-Рома через 4–8 случайных точек
        const k = 4 + Math.floor(rng() * 5), asp = R(0.5, 2), c = [];
        for (let i = 0; i < k; i++) c.push([R(0, asp), R(0, 1)]);
        return t => {
          const f = t * (k - 1), i = Math.min(k - 2, Math.floor(f)), u = f - i;
          const p0 = c[Math.max(0, i - 1)], p1 = c[i], p2 = c[i + 1], p3 = c[Math.min(k - 1, i + 2)];
          const cr = (a, b, cc, d) => 0.5 * ((2 * b) + (-a + cc) * u + (2 * a - 5 * b + 4 * cc - d) * u * u + (-a + 3 * b - 3 * cc + d) * u * u * u);
          return [cr(p0[0], p1[0], p2[0], p3[0]), cr(p0[1], p1[1], p2[1], p3[1])];
        };
      }
    }
  }
  return function stroke(name) {
    const f = shape(name), rev = rng() < 0.5;                 // оба направления рисования
    const n = 18 + Math.floor(rng() * 70);                      // разная плотность точек
    const w1 = R(-0.35, 0.35), w2 = R(-0.2, 0.2);               // неравномерная скорость
    const raw = [];
    for (let i = 0; i < n; i++) {
      let t = i / (n - 1);
      t = Math.min(1, Math.max(0, t + w1 * Math.sin(Math.PI * t) * t * (1 - t) + w2 * Math.sin(2 * Math.PI * t) / (2 * Math.PI)));
      raw.push(f(rev ? 1 - t : t));
    }
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of raw) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const size = R(60, 250), k = size / (Math.max(x1 - x0, y1 - y0) || 1);       // масштаб 60–250
    const rot = R(-12, 12) * Math.PI / 180, cs = Math.cos(rot), sn = Math.sin(rot); // поворот ±12°
    const ox = R(50, 350), oy = R(100, 700), noise = R(0.03, 0.06) * size;        // сдвиг и шум 3–6%
    return raw.map(([x, y]) => {
      const X = (x - (x0 + x1) / 2) * k, Y = (y - (y0 + y1) / 2) * k;
      return [ox + X * cs - Y * sn + gauss() * noise, oy + X * sn + Y * cs + gauss() * noise];
    });
  };
}

// ---------- Бот: простая эвристика по состоянию игры ----------
async function botTick(page, idle) {
  return page.evaluate(idle => {
    const g = window.__game, s = g.state;
    if (s.screen === 'blessing') { g.pickBlessing(Math.floor(Math.random() * 3)); return 'bless'; }
    if (s.screen === 'runeIntro') { g.closeIntro(); return 'intro'; }
    if (s.screen !== 'play' || idle) return s.screen;
    const W = window.__botMem || (window.__botMem = {});
    const cr = s.world.crystal;
    const en = s.enemies.filter(e => e.y > 0 && e.x > 0 && e.x < 400 && !(W[e.id] && s.time - W[e.id] < 0.9));
    if (!en.length) return 'idle';
    en.sort((a, b) => Math.hypot(a.x - cr.x, a.y - cr.y) - Math.hypot(b.x - cr.x, b.y - cr.y));
    const t = en[0];
    const base = { fire: 20, lightning: 25, ice: 20, vortex: 30, beam: 35 };
    const has = n => s.unlocked.includes(n) && s.mana >= Math.round(base[n] * s.mods.cost);
    const near = s.enemies.filter(e => Math.hypot(e.x - t.x, e.y - t.y) < 75).length;
    let rune = null;
    if (t.type === 'boss' && t.shield) rune = has(t.shield) ? t.shield : null;
    else if (t.frozen && has('fire')) rune = 'fire';
    else if (near >= 4 && has('vortex')) rune = 'vortex';
    else if (near >= 3 && has('lightning')) rune = 'lightning';
    else if (t.type === 'golem' && has('ice')) rune = 'ice';
    else if (t.type === 'weaver' && has('beam')) rune = 'beam';
    else if (has('fire')) rune = 'fire';
    else if (has('lightning')) rune = 'lightning';
    if (!rune) return 'nomana';
    const sp = { spark: 55, swarm: 70, golem: 22, weaver: 0, boss: 15 }[t.type] * (1 + 0.04 * (s.wave - 1));
    const d = Math.hypot(cr.x - t.x, cr.y - t.y) || 1, lead = t.frozen ? 0 : 0.55;
    const ax = t.x + (cr.x - t.x) / d * sp * lead, ay = t.y + (cr.y - t.y) / d * sp * lead;
    const r = g.castRune(rune, ax, ay, rune === 'ice' ? 170 : rune === 'vortex' ? 190 : 100);
    if (r.ok) for (const e of s.enemies) if (Math.hypot(e.x - t.x, e.y - t.y) < 60) W[e.id] = s.time;
    return rune + (r.ok ? '' : ':' + r.reason);
  }, !!idle);
}

async function main() {
  const browser = await chromium.launch();
  const errors = [];
  const foreign = [];
  function watch(page, tag) {
    page.on('console', m => { if (m.type() === 'error') errors.push(`[${tag}] console: ${m.text()}`); });
    page.on('pageerror', e => errors.push(`[${tag}] pageerror: ${e.message}`));
    page.on('request', r => { const u = r.url(); if (u !== FILE_URL) foreign.push(`[${tag}] ${u}`); });
  }
  const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 };
  const ctx = await browser.newContext(phone);
  const page = await ctx.newPage();
  watch(page, 'main');

  console.log('\n[1] Загрузка и меню');
  await page.goto(FILE_URL);
  await page.waitForFunction(() => window.__game && window.__game.state.screen === 'menu', null, { timeout: 10000 });
  check((await state(page)).screen === 'menu', 'стартовый экран — меню');
  const hasDoc = await page.evaluate(() => document.doctype && document.doctype.name === 'html' && document.documentElement.lang === 'ru' && !!document.querySelector('meta[name=viewport]'));
  check(hasDoc, 'полноценный HTML-документ (doctype, lang=ru, viewport)');

  console.log('\n[2] Распознаватель рун (синтетические росчерки)');
  const rng = makeRng(20261128), mk = strokeFactory(rng);
  const names = ['fire', 'lightning', 'ice', 'vortex', 'beam'];
  const batch = [];
  for (const n of names) for (let i = 0; i < 40; i++) batch.push([n, mk(n)]);
  for (let i = 0; i < 50; i++) batch.push(['scribble', mk('scribble')]);
  const results = await page.evaluate(b => b.map(([, pts]) => window.__game.recognize(pts)), batch);
  const cols = [...names, null];
  const matrix = {};
  for (const n of [...names, 'scribble']) { matrix[n] = {}; for (const c of cols) matrix[n][String(c)] = 0; }
  batch.forEach(([n], i) => { matrix[n][String(results[i].name)]++; });
  const pad = (s, w) => String(s).padStart(w);
  console.log('  матрица ошибок (строка — что рисовали, столбец — что распознано; null = отклонено):');
  console.log('  ' + pad('', 10) + cols.map(c => pad(String(c), 10)).join(''));
  for (const n of [...names, 'scribble']) console.log('  ' + pad(n, 10) + cols.map(c => pad(matrix[n][String(c)], 10)).join(''));
  for (const n of names) check(matrix[n][n] / 40 >= 0.9, `руна ${n}: точность ${(matrix[n][n] / 40 * 100).toFixed(1)}% (≥ 90%)`);
  check(matrix.scribble.null / 50 >= 0.8, `каракули отклонены: ${(matrix.scribble.null / 50 * 100).toFixed(1)}% (≥ 80%)`);

  // меню со «живым» демо-боем
  await waitFor(page, () => window.__game.state.particles > 160, null, 8000, 100);
  await sleep(150);
  await page.screenshot({ path: path.join(SHOTS, 'menu.png') });

  console.log('\n[3] Старт, обучение и реальный ввод пальцем (page.mouse)');
  await page.touchscreen.tap(195, 520);
  await sleep(300);
  let s = await state(page);
  check(s.screen === 'play' && s.wave === 1, 'тап по меню запускает игру (волна 1)');
  check(s.tutorial === 'first', 'первый запуск — интерактивное обучение');
  const held = await waitFor(page, () => { const s = window.__game.state; const e = s.enemies.find(q => q.type === 'spark'); return e && e.y > s.world.h * 0.29 ? e : null; }, null, 15000, 150);
  check(!!held, 'первая искра остановилась, ждёт руну');
  await sleep(400);
  await page.screenshot({ path: path.join(SHOTS, 'tutorial.png') });
  s = await state(page);
  const manaBefore = s.mana;
  const spark = s.enemies.find(e => e.type === 'spark');
  const scr = await page.evaluate(([x, y]) => window.__game.worldToScreen(x, y), [spark.x, spark.y]);
  // рисуем «^» поверх врага: down → серия move → up
  const sc = s.scale;
  const A = [scr.x - 44 * sc, scr.y + 34 * sc], B = [scr.x, scr.y - 40 * sc], C = [scr.x + 44 * sc, scr.y + 34 * sc];
  await page.mouse.move(A[0], A[1]);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(A[0] + (B[0] - A[0]) * i / 12, A[1] + (B[1] - A[1]) * i / 12);
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(B[0] + (C[0] - B[0]) * i / 12, B[1] + (C[1] - B[1]) * i / 12);
    if (i === 8) await page.screenshot({ path: path.join(SHOTS, 'stroke.png') });
  }
  await page.mouse.up();
  await sleep(60);
  s = await state(page);
  check(s.mana < manaBefore - 10, `руна распознана, мана уменьшилась (${manaBefore} → ${s.mana})`);
  await sleep(900);
  const after = await page.evaluate(id => window.__game.debug.enemy(id), spark.id);
  s = await state(page);
  check(!after || after.hp < spark.hp, `огненный шар попал: HP искры ${spark.hp} → ${after ? after.hp.toFixed(1) : 'уничтожена'}`);
  check(s.tutorial !== 'first', 'обучение продвинулось после первой руны');

  console.log('\n[4] Бот играет (≥ 30 с игрового времени при нормальной скорости, затем ускорение)');
  await page.evaluate(() => {
    window.__fpsProbe = { frames: 0, t0: performance.now() };
    const tick = () => { window.__fpsProbe.frames++; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  const t0 = (await state(page)).time;
  const score0 = (await state(page)).score;
  const screensSeen = new Set();
  let shotBless = false, shotIntro = false, shot1 = false, idle1 = 0, staged1 = false;
  while (true) {
    s = await state(page);
    screensSeen.add(s.screen);
    if (s.screen === 'blessing' && !shotBless) { await sleep(500); await page.screenshot({ path: path.join(SHOTS, 'blessing.png') }); shotBless = true; }
    if (s.screen === 'runeIntro' && !shotIntro) { await sleep(900); await page.screenshot({ path: path.join(SHOTS, 'rune-intro.png') }); shotIntro = true; await page.touchscreen.tap(195, 600); await sleep(150); continue; }
    const vis1 = s.enemies.filter(q => q.y > s.world.h * 0.18 && q.y < s.world.h * 0.6 && q.x > 30 && q.x < 370);
    if (!shot1 && s.screen === 'play' && s.wave >= 2 && s.unlocked.includes('lightning') && vis1.length >= 3) {
      // кадр в пике: огненный шар + молния одновременно
      vis1.sort((a, b) => b.y - a.y);
      const A = vis1[0], B = vis1[vis1.length - 1];
      await page.evaluate(([x, y]) => { const g = window.__game; g.debug.setMana(100); g.castRune('fire', x, y + 20, 100); }, [A.x, A.y]);
      await sleep(110);
      await page.evaluate(([x, y]) => { const g = window.__game; g.debug.setMana(100); g.castRune('lightning', x, y, 100); }, [B.x, B.y]);
      await sleep(400);
      await page.screenshot({ path: path.join(SHOTS, 'gameplay-1.png') });
      shot1 = true;
    }
    // перед кадром бот не колдует, пока враги не наберутся в кадре (через 12 с — подкидываем рой)
    const wantShot1 = !shot1 && s.screen === 'play' && s.wave >= 2 && s.unlocked.includes('lightning');
    if (wantShot1) {
      if (!idle1) idle1 = Date.now();
      if (Date.now() - idle1 > 12000 && !staged1) { staged1 = true; await page.evaluate(() => { const g = window.__game; g.debug.spawn('swarm', 120, g.state.world.h * 0.3); g.debug.spawn('spark', 290, g.state.world.h * 0.34, {}); }); }
    } else await botTick(page);
    if (s.time - t0 >= 32 && s.wave >= 2 && (shot1 || s.time - t0 > 90)) break;
    if (s.time - t0 > 120) break;
    await sleep(160);
  }
  const fps = await page.evaluate(() => { const p = window.__fpsProbe; return p.frames / ((performance.now() - p.t0) / 1000); });
  s = await state(page);
  console.log(`  средний FPS (rAF в странице): ${fps.toFixed(1)}; FPS по оценке игры: ${s.fps}; уровень качества: ${s.quality}`);
  check(s.time - t0 >= 30, `сыграно ${(s.time - t0).toFixed(1)} с игрового времени`);
  check(fps >= 20, `FPS ≥ 20 (${fps.toFixed(1)})`);
  check(s.score > score0, `очки растут (${score0} → ${s.score})`);

  await page.evaluate(() => window.__game.debug.speed(3));
  let shot2 = false, idle2 = 0, staged2 = false;
  const tw = Date.now();
  let waveMax = s.wave;
  while (Date.now() - tw < 150000) {
    s = await state(page);
    screensSeen.add(s.screen);
    waveMax = Math.max(waveMax, s.wave);
    if (s.screen === 'runeIntro') { if (!shotIntro) { await page.screenshot({ path: path.join(SHOTS, 'rune-intro.png') }); shotIntro = true; } await page.evaluate(() => window.__game.closeIntro()); continue; }
    if (s.screen === 'blessing' && !shotBless) { await sleep(400); await page.screenshot({ path: path.join(SHOTS, 'blessing.png') }); shotBless = true; }
    if (!shot2 && s.screen === 'play' && s.wave >= 4 && s.unlocked.includes('vortex')) {
      const vis = s.enemies.filter(q => q.y > s.world.h * 0.22 && q.y < s.world.h * 0.55 && q.x > 50 && q.x < 350 && q.type !== 'boss');
      const cl = vis.map(a => [a, vis.filter(b => Math.hypot(a.x - b.x, a.y - b.y) < 90).length]).sort((a, b) => b[1] - a[1])[0];
      if (cl && cl[1] >= 3) {
        await page.evaluate(() => window.__game.debug.speed(1));
        const c = cl[0];
        await page.evaluate(([x, y]) => { const g = window.__game; g.debug.setMana(100); g.castRune('ice', x, y, 230); }, [c.x, c.y]);
        await sleep(600);
        await page.evaluate(([x, y]) => { const g = window.__game; g.debug.setMana(100); g.castRune('vortex', x, y - 6, 200); }, [c.x, c.y]);
        await sleep(470);
        await page.evaluate(([x, y]) => { const g = window.__game; g.debug.setMana(100); g.castRune('fire', x, y, 100); g.debug.setMana(100); g.castRune('lightning', x + 10, y - 10, 100); }, [c.x, c.y]);
        await sleep(520);
        await page.screenshot({ path: path.join(SHOTS, 'gameplay-2.png') });
        shot2 = true;
        await page.evaluate(() => window.__game.debug.speed(3));
      }
    }
    const wantShot2 = !shot2 && s.screen === 'play' && s.wave >= 4 && s.unlocked.includes('vortex');
    if (wantShot2) {
      if (!idle2) { idle2 = Date.now(); await page.evaluate(() => window.__game.debug.speed(1)); }
      if (Date.now() - idle2 > 12000 && !staged2) { staged2 = true; await page.evaluate(() => { const g = window.__game; g.debug.spawn('swarm', 200, g.state.world.h * 0.34); g.debug.spawn('golem', 160, g.state.world.h * 0.3, {}); }); }
    } else await botTick(page);
    if (waveMax >= 5 && shot2) break;
    if (s.screen === 'dying' || s.screen === 'gameover') break;
    await sleep(110);
  }
  s = await state(page);
  console.log(`  достигнута волна ${waveMax}, очки ${s.score}, убийств ${s.kills}, башня ${s.towerHp} HP, реакции ${JSON.stringify(s.reactions)}`);
  check(waveMax >= 4, `бот прошёл минимум 3 волны (макс. волна ${waveMax})`);
  check(screensSeen.has('blessing'), 'после волны показывается выбор благословения');
  check(shot1 && shot2, 'сделаны игровые скриншоты gameplay-1 и gameplay-2');

  console.log('\n[5] Пауза через visibilitychange и продолжение по тапу');
  if (s.screen === 'blessing') await page.evaluate(() => window.__game.pickBlessing(0));
  if (s.screen === 'runeIntro') await page.evaluate(() => window.__game.closeIntro());
  await page.evaluate(() => window.__game.debug.speed(1));
  await waitFor(page, () => window.__game.state.screen === 'play', null, 5000);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await sleep(150);
  s = await state(page);
  check(s.screen === 'paused', 'скрытие вкладки ставит игру на паузу');
  const tPause = s.time;
  await sleep(600);
  check((await state(page)).time === tPause, 'на паузе время игры стоит');
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.screenshot({ path: path.join(SHOTS, 'pause.png') });
  await page.tap('#pResume');
  await sleep(250);
  s = await state(page);
  check(s.screen === 'play' && s.time > tPause, 'тап «Продолжить» возвращает игру');
  // пауза через хук и кнопку звука
  check(await page.evaluate(() => window.__game.pause()), 'пауза через хук');
  await page.tap('#pSound');
  const soundOff = await page.evaluate(() => window.__game.state.sound);
  await page.tap('#pSound');
  const soundOn = await page.evaluate(() => window.__game.state.sound);
  const stored = await page.evaluate(() => localStorage.getItem('runovyaz.sound'));
  check(soundOff === false && soundOn === true && stored === '1', 'кнопка звука переключает и запоминает состояние');
  await page.evaluate(() => window.__game.resume());

  console.log('\n[6] Бот бездействует до game over');
  await page.evaluate(() => window.__game.debug.speed(4));
  const tg = Date.now();
  while (Date.now() - tg < 240000) {
    s = await state(page);
    if (s.screen === 'gameover') break;
    await botTick(page, true);
    await sleep(150);
  }
  check(s.screen === 'gameover', 'башня пала — итоговый экран');
  await page.evaluate(() => window.__game.debug.speed(1));
  await sleep(1300);
  await page.screenshot({ path: path.join(SHOTS, 'gameover.png') });
  s = await state(page);
  const finalScore = s.score;
  check(s.best.score >= finalScore && s.best.score > 0, `рекорд сохранён (${s.best.score})`);
  const stBest = await page.evaluate(() => localStorage.getItem('runovyaz.bestScore'));
  check(+stBest === s.best.score, 'рекорд записан в localStorage');
  await page.touchscreen.tap(195, 400);
  await sleep(300);
  s = await state(page);
  check(s.screen === 'play' && s.wave === 1 && s.score === 0, 'тап «снова» перезапускает игру');
  check(s.tutorial === 'off', 'обучение не повторяется при перезапуске');

  console.log('\n[7] Рекорд переживает перезагрузку');
  await page.reload();
  await page.waitForFunction(() => window.__game && window.__game.state.screen === 'menu');
  s = await state(page);
  check(s.best.score === finalScore || s.best.score >= finalScore, `после перезагрузки рекорд = ${s.best.score}`);

  console.log('\n[8] Реакции стихий через хуки');
  await page.evaluate(() => { const g = window.__game; g.start(); g.skipTutorial(); g.debug.noSpawn(true); g.debug.god(true); g.debug.unlockAll(); });
  await sleep(2600);
  await page.evaluate(() => window.__game.debug.clear());
  async function reactionCase(name, plan, extraCheck) {
    await page.evaluate(() => { window.__game.debug.clear(); });
    const ids = await page.evaluate(() => [window.__game.debug.spawn('golem', 200, 320, { still: true, hp: 5000 }), window.__game.debug.spawn('golem', 330, 320, { still: true, hp: 5000 })]);
    const before = (await state(page)).reactions[name];
    for (const [rune, x, y, size, wait] of plan) {
      await page.evaluate(([r, x, y, sz]) => { window.__game.debug.setMana(100); return window.__game.castRune(r, x, y, sz); }, [rune, x, y, size]);
      await sleep(wait);
    }
    const st = await state(page);
    const ok = check(st.reactions[name] > before, `реакция «${name}» сработала (${before} → ${st.reactions[name]})`);
    if (extraCheck) await extraCheck(ids);
    await sleep(500);
    return ok;
  }
  await reactionCase('steam', [['ice', 230, 320, 260, 700], ['fire', 200, 320, 90, 900]]);
  await reactionCase('firestorm', [['vortex', 200, 320, 200, 480], ['fire', 200, 320, 90, 560]], async () => {
    await page.screenshot({ path: path.join(SHOTS, 'reactions.png') });
    await sleep(500);
  });
  await reactionCase('conductor', [['ice', 230, 320, 260, 700], ['lightning', 200, 320, 90, 700]]);
  await reactionCase('storm', [['vortex', 200, 320, 200, 480], ['lightning', 200, 320, 90, 600]]);
  await reactionCase('prism', [['ice', 230, 320, 260, 700], ['beam', 200, 320, 200, 600]], async ids => {
    const e2 = await page.evaluate(id => window.__game.debug.enemy(id), ids[1]);
    check(e2 && e2.hp < 5000, 'боковой луч призмы задел соседа');
  });

  console.log('\n[9] Сеть и ошибки (основная сессия)');
  check(foreign.length === 0, 'нет сетевых запросов, кроме самого файла' + (foreign.length ? ': ' + foreign.slice(0, 5).join(', ') : ''));
  await ctx.close();

  console.log('\n[10] Ландшафт 844×390');
  const lctx = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  const lp = await lctx.newPage();
  watch(lp, 'landscape');
  await lp.goto(FILE_URL);
  await lp.waitForFunction(() => window.__game && window.__game.state.screen === 'menu');
  await sleep(1200);
  await lp.screenshot({ path: path.join(SHOTS, 'landscape-menu.png') });
  await lp.evaluate(() => { const g = window.__game; g.start(); g.skipTutorial(); g.debug.unlockAll(); });
  await sleep(4000);
  for (let i = 0; i < 12; i++) { await botTick(lp); await sleep(250); }
  await lp.evaluate(() => { const g = window.__game; g.debug.setMana(100); const e = g.state.enemies[0]; if (e) g.castRune('vortex', e.x, e.y, 200); });
  await sleep(500);
  await lp.screenshot({ path: path.join(SHOTS, 'landscape.png') });
  s = await state(lp);
  const cv = await lp.evaluate(() => { const c = document.getElementById('game'); return { w: c.clientWidth, h: c.clientHeight }; });
  check(cv.w === 844 && cv.h === 390, 'холст занимает весь экран в ландшафте');
  check(s.screen === 'play' && s.offset.x >= 0 && s.offset.y >= 0 && s.world.h >= 560, 'игровое поле вписано в ландшафтный экран');
  await lctx.close();

  console.log('\n[11] Без localStorage игра не падает');
  const nctx = await browser.newContext(phone);
  await nctx.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new Error('SecurityError: storage disabled'); } });
  });
  const np = await nctx.newPage();
  watch(np, 'no-storage');
  await np.goto(FILE_URL);
  await np.waitForFunction(() => window.__game && window.__game.state.screen === 'menu');
  await np.evaluate(() => { const g = window.__game; g.start(); g.skipTutorial(); });
  await sleep(3000);
  await np.evaluate(() => { const g = window.__game; g.debug.setTowerHp(1); g.debug.spawn('spark', 200, g.state.world.crystal.y - 60, {}); });
  const goNo = await waitFor(np, () => window.__game.state.screen === 'gameover', null, 15000, 200);
  check(!!goNo, 'игра доходит до game over без хранилища');
  await nctx.close();

  console.log('\n[12] Итог');
  check(errors.length === 0, 'нет ошибок в консоли и pageerror' + (errors.length ? ':\n    ' + errors.slice(0, 10).join('\n    ') : ''));
  check(foreign.length === 0, 'нет посторонних сетевых запросов');
  await browser.close();
  const shots = fs.readdirSync(SHOTS).filter(f => f.endsWith('.png'));
  console.log('  скриншоты: ' + shots.join(', '));
  if (failures.length) { console.log(`\nПРОВАЛ: ${failures.length} проверок не прошли`); process.exit(1); }
  console.log('\nВСЕ ПРОВЕРКИ ПРОЙДЕНЫ');
}
main().catch(e => { console.error(e); process.exit(1); });
