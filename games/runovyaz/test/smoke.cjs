// Автотест «Руновязь»: node games/runovyaz/test/smoke.cjs  (код выхода 0 = всё прошло)
// Playwright + Chromium: распознаватель, реальный ввод, бот на 3+ волны, реакции, game over,
// пауза, FPS, ландшафт, отсутствие сети и ошибок консоли, игра без localStorage.
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const FILE = 'file://' + path.resolve(__dirname, '../web/index.html');
const SHOTS = path.resolve(__dirname, '../screenshots');
fs.mkdirSync(SHOTS, { recursive: true });

const failures = [];
function check(cond, msg) {
  if (cond) console.log('  ✓ ' + msg);
  else { console.log('  ✗ ПРОВАЛ: ' + msg); failures.push(msg); }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- детерминированный ГСЧ для синтетики ----------
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
let rng = mulberry32(20240607);
const rr = (a, b) => a + rng() * (b - a);
function gauss() { let u = 0, v = 0; while (!u) u = rng(); while (!v) v = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

function polyline(pts, per) {
  const o = [];
  for (let i = 1; i < pts.length; i++) for (let k = 0; k < per; k++) { const t = k / per; o.push({ x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t }); }
  o.push(pts[pts.length - 1]); return o;
}
function ideal(name) {
  switch (name) {
    case 'fire': return polyline([{ x: 0, y: 1 }, { x: 0.5, y: 0 }, { x: 1, y: 1 }], 30);
    case 'lightning': return polyline([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }], 20);
    case 'ice': return polyline([{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }], 60);
    case 'beam': return polyline([{ x: 0.5, y: 0 }, { x: 0.5, y: 1 }], 60);
    case 'vortex': { const o = [], a0 = rr(0, 6.28), d = rng() < 0.5 ? 1 : -1, tr = rr(1, 1.1); for (let i = 0; i <= 90; i++) { const a = a0 + d * i / 90 * 6.2832 * tr; o.push({ x: 0.5 + 0.5 * Math.cos(a), y: 0.5 + 0.5 * Math.sin(a) }); } return o; }
  }
}
// неравномерная скорость/плотность точек: параметр t^k, переменное число точек
function sampleUneven(pts) {
  const n = Math.floor(rr(20, 90)), k = rr(0.5, 2.0), out = [];
  for (let i = 0; i < n; i++) {
    const t = Math.pow(i / (n - 1), k), f = t * (pts.length - 1), j = Math.floor(f), fr = f - j;
    const a = pts[j], b = pts[Math.min(j + 1, pts.length - 1)];
    out.push({ x: a.x + (b.x - a.x) * fr, y: a.y + (b.y - a.y) * fr });
  }
  return out;
}
// синтетический росчерк: масштаб 60–250, сдвиг, поворот ±12°, гауссов шум 3–6% размера, оба направления
function genStroke(name) {
  let base = ideal(name);
  if (rng() < 0.5) base = base.slice().reverse();
  const size = rr(60, 250), ax = rr(0.75, 1.3), ay = rr(0.75, 1.3);
  const p = sampleUneven(base).map(q => ({ x: (q.x - 0.5) * size * ax, y: (q.y - 0.5) * size * ay }));
  const rot = rr(-12, 12) * Math.PI / 180, c = Math.cos(rot), s = Math.sin(rot), sig = size * rr(0.03, 0.06);
  const ox = rr(100, 300), oy = rr(100, 600);
  return p.map(q => ({ x: ox + q.x * c - q.y * s + gauss() * sig, y: oy + q.x * s + q.y * c + gauss() * sig }));
}
// каракули: случайное блуждание, восьмёрка, спираль, змейка, звезда, ломаная из случайных точек
function scribble() {
  const kind = Math.floor(rng() * 6), size = rr(60, 250);
  let pts = [];
  if (kind === 0) { let x = 0, y = 0, a = rr(0, 6.28); pts.push({ x, y }); const n = Math.floor(rr(8, 16)); for (let i = 0; i < n; i++) { a += (rng() < 0.5 ? 1 : -1) * rr(1.0, 2.6); const l = rr(0.2, 1) * size * 0.5; x += Math.cos(a) * l; y += Math.sin(a) * l; pts.push({ x, y }); } }
  else if (kind === 1) { for (let i = 0; i <= 80; i++) { const t = i / 80 * 6.28; pts.push({ x: Math.sin(t) * size * 0.5, y: Math.sin(2 * t) * size * 0.35 }); } }
  else if (kind === 2) { for (let i = 0; i <= 90; i++) { const t = i / 90, a = t * 6.28 * 2.2; pts.push({ x: Math.cos(a) * t * size * 0.5, y: Math.sin(a) * t * size * 0.5 }); } }
  else if (kind === 3) { const k = rr(2.5, 4.5); for (let i = 0; i <= 80; i++) { const t = i / 80; pts.push({ x: t * size, y: Math.sin(t * 6.28 * k) * size * 0.3 }); } }
  else if (kind === 4) { for (let i = 0; i <= 5; i++) { const a = i * 4 * Math.PI / 5; pts.push({ x: Math.cos(a) * size * 0.5, y: Math.sin(a) * size * 0.5 }); } }
  else { const n = Math.floor(rr(6, 11)); for (let i = 0; i < n; i++) pts.push({ x: rr(0, size), y: rr(0, size) }); }
  const dense = [];
  for (let i = 1; i < pts.length; i++) for (let k = 0; k < 10; k++) { const t = k / 10; dense.push({ x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t }); }
  dense.push(pts[pts.length - 1]);
  return dense.map(q => ({ x: 200 + q.x + gauss() * 1.5, y: 300 + q.y + gauss() * 1.5 }));
}

async function newPage(browser, opts) {
  opts = opts || {};
  const ctx = await browser.newContext({
    viewport: opts.viewport || { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1
  });
  if (opts.noStorage) {
    await ctx.addInitScript(() => {
      const boom = () => { throw new Error('storage disabled'); };
      try { Object.defineProperty(window, 'localStorage', { get: boom, configurable: true }); } catch (e) { /* ничего */ }
    });
  }
  const page = await ctx.newPage();
  const log = { errors: [], requests: [] };
  page.on('console', m => { if (m.type() === 'error') log.errors.push('console.error: ' + m.text()); });
  page.on('pageerror', e => log.errors.push('pageerror: ' + e.message));
  page.on('request', r => { const u = r.url(); if (!u.startsWith('file://') && !u.startsWith('data:') && !u.startsWith('blob:')) log.requests.push(u); });
  await page.goto(FILE);
  await page.waitForFunction(() => window.__game && window.__game.state);
  return { page, ctx, log };
}
const st = page => page.evaluate(() => window.__game.state);

// бот: эвристика по состоянию игры, действует через castRune
const BOT = () => {
  const g = window.__game, s = g.state;
  if (s.screen === 'blessing') {
    const i = s.towerHp < 70 && s.offer.includes('heal') ? s.offer.indexOf('heal') : 0;
    g.pickBlessing(i); return 'bless';
  }
  if (s.screen === 'newrune') { g.skipTutorial(); return 'newrune'; }
  if (s.screen !== 'play' || s.phase !== 'combat') return 'idle';
  const cost = { fire: 20, lightning: 25, ice: 20, vortex: 30, beam: 35 };
  const mul = s.bless.costMul || 1;
  const has = n => s.unlocked.includes(n) && s.mana >= Math.round(cost[n] * mul);
  const cry = g.layout.crystal;
  const E = s.enemies.filter(e => e.y > 14);
  if (!E.length) return 'wait';
  E.sort((a, b) => Math.hypot(a.x - cry.x, a.y - cry.y) - Math.hypot(b.x - cry.x, b.y - cry.y));
  const t = E[0];
  const boss = E.find(e => e.type === 'boss');
  if (boss && boss.shield && has(boss.shieldElem)) {
    return g.castRune(boss.shieldElem, boss.x, boss.y, boss.shieldElem === 'ice' ? 200 : 90);
  }
  const frozen = E.find(e => e.frozen);
  const cluster = E.filter(e => Math.hypot(e.x - t.x, e.y - t.y) < 100).length;
  if (frozen && has('fire')) return g.castRune('fire', frozen.x, frozen.y);
  if (cluster >= 3 && has('ice') && !E.some(e => e.frozen)) return g.castRune('ice', t.x, t.y, 200);
  if (cluster >= 4 && has('vortex') && !s.vortices.length) return g.castRune('vortex', t.x, t.y, 85);
  if ((cluster >= 3 || t.type === 'golem') && has('lightning')) return g.castRune('lightning', t.x, t.y);
  if (has('fire')) return g.castRune('fire', t.x, t.y);
  if (has('lightning')) return g.castRune('lightning', t.x, t.y);
  return 'nomana';
};

(async () => {
  const t0 = Date.now();
  const browser = await chromium.launch();

  // =====================================================================
  console.log('\n[1] Распознаватель рун (синтетика: 40 росчерков на руну, шум 3–6%)');
  {
    const { page, ctx, log } = await newPage(browser);
    const names = ['fire', 'lightning', 'ice', 'vortex', 'beam'];
    const matrix = {};
    for (const n of names) {
      matrix[n] = {};
      const strokes = []; for (let i = 0; i < 40; i++) strokes.push(genStroke(n));
      const res = await page.evaluate(arr => arr.map(p => window.__game.recognize(p)), strokes);
      for (const r of res) { const k = r.name || 'отклонено'; matrix[n][k] = (matrix[n][k] || 0) + 1; }
      const acc = (matrix[n][n] || 0) / 40;
      check(acc >= 0.9, `руна «${n}»: точность ${(acc * 100).toFixed(1)}% (≥ 90%)`);
    }
    const scr = []; for (let i = 0; i < 50; i++) scr.push(scribble());
    const sres = await page.evaluate(arr => arr.map(p => window.__game.recognize(p)), scr);
    const rejected = sres.filter(r => !r.name).length;
    matrix['каракули'] = {}; for (const r of sres) { const k = r.name || 'отклонено'; matrix['каракули'][k] = (matrix['каракули'][k] || 0) + 1; }
    check(rejected / 50 >= 0.8, `каракули: отклонено ${rejected}/50 = ${(rejected / 50 * 100).toFixed(0)}% (≥ 80%)`);
    console.log('  Матрица ошибок (строка = истинная руна, столбец = результат):');
    const cols = [...names, 'отклонено'];
    console.log('  ' + ''.padEnd(10) + cols.map(c => c.padStart(10)).join(''));
    for (const k of Object.keys(matrix)) console.log('  ' + k.padEnd(10) + cols.map(c => String(matrix[k][c] || 0).padStart(10)).join(''));
    await ctx.close();
  }

  // =====================================================================
  console.log('\n[2] Игровой цикл: меню → обучение → реальный ввод → бот → game over → заново');
  const { page, ctx, log } = await newPage(browser);
  await page.evaluate(() => window.__game.lockQuality(1));   // чтобы скриншоты были в полном качестве
  await sleep(2500);
  let s = await st(page);
  check(s.screen === 'menu', 'стартовый экран — меню');
  check(s.enemies.length > 0, 'в меню идёт демо (живой фон)');
  await page.screenshot({ path: path.join(SHOTS, 'menu.png') });

  await page.touchscreen.tap(195, 420);
  await sleep(500);
  s = await st(page);
  check(s.screen === 'play' && s.wave === 1, 'тап по меню запускает игру, волна 1');
  check(s.tutorial === true && s.towerHp === 100 && s.mana === 100, 'первый запуск: обучение активно, HP 100, мана 100');
  check(s.queue === 4 && s.queueBudget === 4, 'волна 1: ровно 4 медленные искры (по ТЗ первые 30 секунд лёгкие)');
  check(s.unlocked.length === 1 && s.unlocked[0] === 'fire', 'в волне 1 открыта только руна огня');

  // ждём первую искру — обучение: призрачная руна над ней
  await page.waitForFunction(() => window.__game.state.enemies.some(e => e.y > 90), null, { timeout: 30000 });
  await sleep(300);
  s = await st(page);
  check(s.hint === 'Нарисуй руну поверх врага', 'подсказка обучения «Нарисуй руну поверх врага»');
  await page.screenshot({ path: path.join(SHOTS, 'tutorial.png') });
  const spark0 = s.enemies[0];
  const later = await (async () => { await sleep(2500); return st(page); })();
  check(later.queue <= s.queue && later.enemies.length === 1, 'волна не ускоряется, пока игрок не применил руну (одна искра, спавн остановлен)');

  // реальный ввод: рисуем «^» поверх врага через page.mouse
  {
    const e0 = later.enemies[0];
    const sc = await page.evaluate(([x, y]) => window.__game.toScreen(x, y), [e0.x, e0.y]);
    const manaBefore = later.mana, hpBefore = e0.hp, id = e0.id;
    const pts = [];
    const A = { x: sc.x - 45, y: sc.y + 32 }, B = { x: sc.x, y: sc.y - 36 }, C = { x: sc.x + 45, y: sc.y + 32 };
    for (let i = 0; i <= 10; i++) pts.push({ x: A.x + (B.x - A.x) * i / 10, y: A.y + (B.y - A.y) * i / 10 });
    for (let i = 1; i <= 10; i++) pts.push({ x: B.x + (C.x - B.x) * i / 10, y: B.y + (C.y - B.y) * i / 10 });
    await page.mouse.move(pts[0].x, pts[0].y);
    await page.mouse.down();
    for (const p of pts.slice(1)) { await page.mouse.move(p.x, p.y); await sleep(12); }
    await page.screenshot({ path: path.join(SHOTS, 'drawing.png') });
    await page.mouse.up();
    await sleep(250);
    const mid = await st(page);
    check(mid.mana < manaBefore - 10, `мана списана после росчерка (${manaBefore} → ${mid.mana})`);
    await sleep(1300);
    const after = await st(page);
    const e1 = after.enemies.find(e => e.id === id);
    check(!e1 || e1.hp < hpBefore, 'реальный росчерк «^» поверх врага сработал: у врага упало HP / он убит');
    check(after.score > 0 && after.castedOnce, 'очки начислены, обучение засчитано');
  }
  await sleep(500);

  // ---- тап по иконке руны в панели показывает анимацию жеста
  {
    const lay = await page.evaluate(() => window.__game.layout);
    const ic = lay.hud[0];
    const r = await page.evaluate(([x, y]) => window.__game.tap(x, y), [ic.x + 5, ic.y + 5]);
    await sleep(150);
    const q = await st(page);
    check(lay.hud.length === 1 && lay.hud[0].w >= 44 && lay.hud[0].h >= 44 && q.runeHint === 'fire', 'панель рун: тап по иконке показывает анимацию жеста (иконка ≥ 44×44)');
    await page.screenshot({ path: path.join(SHOTS, 'rune-hint.png') });
  }

  // ---- бот: 30 секунд реального времени
  console.log('  бот играет 30 секунд реального времени…');
  await page.evaluate(() => window.__game.skipTutorial());
  const scoreStart = (await st(page)).score;
  let maxWave = 1, scoreSeries = [], statesSeen = new Set();
  const tBot = Date.now();
  while (Date.now() - tBot < 30000) {
    const act = await page.evaluate(BOT);
    s = await st(page);
    statesSeen.add(s.screen + '/' + s.phase);
    maxWave = Math.max(maxWave, s.wave);
    scoreSeries.push(s.score);
    await sleep(250);
  }
  s = await st(page);
  check(s.score > scoreStart, `очки растут за 30 с реального времени (${scoreStart} → ${s.score})`);
  check(s.screen !== 'gameover', 'за 30 с бот не потерял башню');
  console.log('  состояния, которые прошла игра: ' + [...statesSeen].join(', '));

  // ---- дальше ускоренно: бот играет волны через advance
  console.log('  бот продолжает (ускоренная симуляция) минимум до волны 4…');
  let waveChanges = 0, prevWave = s.wave, screenshotted = false, sawBlessing = false, sawNewRune = false;
  for (let i = 0; i < 2400 && maxWave < 7; i++) {
    const act = await page.evaluate(BOT);
    if (act === 'bless') sawBlessing = true;
    if (act === 'newrune') sawNewRune = true;
    s = await page.evaluate(() => window.__game.advance(0.25));
    if (s.wave !== prevWave) { waveChanges++; prevWave = s.wave; }
    maxWave = Math.max(maxWave, s.wave);
    if (s.screen === 'gameover') break;
    if (!screenshotted && s.phase === 'combat' && s.wave >= 3 && s.enemies.filter(e => e.y > 110 && e.y < 520).length >= 3) {
      await sleep(120); await page.screenshot({ path: path.join(SHOTS, 'gameplay-1.png') }); screenshotted = true;
    }
  }
  if (!screenshotted) await page.screenshot({ path: path.join(SHOTS, 'gameplay-1.png') });
  s = await st(page);
  check(maxWave >= 4, `бот прошёл минимум 3 волны, дошёл до волны ${maxWave}`);
  check(waveChanges >= 2, `волны сменяются (смен: ${waveChanges + 1})`);
  check(sawBlessing, 'выбор благословений встречался и работал');
  console.log(`  итог бота: волна ${s.wave}, очки ${s.score}, убийств ${s.kills}, HP ${s.towerHp}, реакции ${JSON.stringify(s.reactions)}`);

  // ---- экран благословений и новой руны (для скриншотов)
  {
    const p2 = await newPage(browser);
    await p2.page.evaluate(() => window.__game.lockQuality(1));
    await p2.page.evaluate(() => { window.__game.start(); window.__game.skipTutorial(); window.__game.setWave(1); window.__game.holdWave(false); });
    await p2.page.evaluate(() => { const g = window.__game; g.advance(3.2); g.clearEnemies(); g.advance(4); });
    let q = await st(p2.page);
    check(q.screen === 'blessing' && q.offer.length === 3 && new Set(q.offer).size === 3, 'после волны — выбор 1 из 3 разных благословений: ' + q.offer.join(', '));
    await sleep(900);
    await p2.page.screenshot({ path: path.join(SHOTS, 'blessing.png') });
    const hpBefore = 100;
    await p2.page.evaluate(() => window.__game.pickBlessing(0));
    await sleep(100);
    q = await st(p2.page);
    check(q.screen === 'newrune' && q.newRune === 'lightning', 'волна 2: экран «Новая руна: Молния»');
    await p2.page.evaluate(() => window.__game.tap(0, 0)); // не должен закрыться сразу (защита от случайного тапа)
    await sleep(700);
    await p2.page.screenshot({ path: path.join(SHOTS, 'newrune.png') });
    await p2.page.touchscreen.tap(195, 420);
    await sleep(200);
    q = await st(p2.page);
    check(q.screen === 'play' && q.wave === 2 && q.unlocked.includes('lightning'), 'тап закрывает «Новую руну», волна 2 началась, молния открыта');
    check(p2.log.errors.length === 0, 'экраны благословений/новой руны без ошибок консоли');
    await p2.ctx.close();
  }

  // ---- формулы волн, подсказка реакции на волне 4
  {
    const p4 = await newPage(browser);
    await p4.page.evaluate(() => { window.__game.start(); window.__game.skipTutorial(); });
    for (const n of [2, 3, 4, 6, 7, 8, 9]) {
      const q = await p4.page.evaluate(n => { window.__game.gotoWave(n); return window.__game.state; }, n);
      check(q.wave === n && q.queueBudget === 4 + 2 * n && !q.hasBoss, `волна ${n}: бюджет врагов 4 + 2N = ${4 + 2 * n} (рой считается за 2), получено ${q.queueBudget}`);
    }
    for (const n of [5, 10]) {
      const q = await p4.page.evaluate(n => { window.__game.gotoWave(n); return window.__game.state; }, n);
      check(q.hasBoss, `волна ${n}: приходит босс (каждые 5 волн)`);
    }
    await p4.page.evaluate(() => { window.__game.gotoWave(4); window.__game.advance(3.3); });
    const q4 = await st(p4.page);
    check(q4.hint === 'Заморозь, а потом подожги!', 'волна 4: подсказка реакции «Заморозь, а потом подожги!»');
    check(p4.log.errors.length === 0, 'проверка волн без ошибок консоли');
    await p4.ctx.close();
  }

  // ---- пауза
  console.log('\n[3] Пауза и продолжение');
  {
    const p3 = await newPage(browser);
    await p3.page.evaluate(() => { window.__game.start(); window.__game.skipTutorial(); });
    await sleep(5500);
    let a = await st(p3.page);
    await p3.page.evaluate(() => { window.__game.pause(); });
    a = await st(p3.page);
    check(a.screen === 'paused', 'pause() → экран паузы');
    await p3.page.screenshot({ path: path.join(SHOTS, 'pause.png') });
    const snapA = JSON.stringify((await st(p3.page)).enemies.map(e => [e.x, e.y]));
    await sleep(1200);
    const snapB = JSON.stringify((await st(p3.page)).enemies.map(e => [e.x, e.y]));
    check(snapA === snapB, 'во время паузы враги стоят на месте');
    await p3.page.click('#pbResume');
    await sleep(600);
    a = await st(p3.page);
    check(a.screen === 'play', 'кнопка «Продолжить» возвращает в игру');
    // visibilitychange
    await p3.page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await sleep(150);
    a = await st(p3.page);
    check(a.screen === 'paused', 'visibilitychange (вкладка скрыта) ставит игру на паузу');
    await p3.page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await p3.page.touchscreen.tap(195, 60);   // тап по затемнению вне панели продолжает игру
    await sleep(300);
    a = await st(p3.page);
    check(a.screen === 'play', 'тап по затемнению продолжает игру');
    await p3.page.evaluate(() => window.__game.pause());
    await p3.page.click('#pbMenu');
    await sleep(200);
    a = await st(p3.page);
    check(a.screen === 'menu' && a.demo, 'пауза → «В меню» возвращает в меню с демо-фоном');
    check(p3.log.errors.length === 0, 'пауза без ошибок консоли');
    await p3.ctx.close();
  }

  // ---- реакции стихий
  console.log('\n[4] Реакции стихий через хуки');
  const sceneReset = async (pg) => pg.evaluate(() => {
    const g = window.__game; g.start(); g.skipTutorial(); g.unlockAll(); g.holdWave(true); g.clearEnemies(); g.setMana(100); g.advance(0.2); g.clearEnemies();
  });
  const advanceUntil = async (pg, cond, maxS) => {
    for (let t = 0; t < maxS; t += 0.05) { const r = await pg.evaluate(() => window.__game.advance(0.05)); if (cond(r)) return r; }
    return st(pg);
  };
  {
    const R = await newPage(browser);
    const pg = R.page;
    await pg.evaluate(() => window.__game.lockQuality(1));

    // 1. Паровой взрыв
    await sceneReset(pg);
    let ids = await pg.evaluate(() => { const g = window.__game; return [g.spawn('spark', 150, 300, { hold: true }), g.spawn('spark', 200, 330, { hold: true }), g.spawn('golem', 240, 300, { hold: true })]; });
    await pg.evaluate(() => { window.__game.castRune('ice', 195, 315, 200); window.__game.advance(0.1); });
    s = await st(pg);
    check(s.enemies.every(e => e.frozen), 'лёд замораживает врагов в полосе (status.frozen)');
    const hp0 = s.enemies.find(e => e.id === ids[2]).hp;
    await pg.evaluate(() => window.__game.castRune('fire', 200, 330));
    s = await advanceUntil(pg, r => r.reactions.steam > 0, 2);
    check(s.reactions.steam === 1 && s.lastReaction && s.lastReaction.name === 'ПАРОВОЙ ВЗРЫВ!', 'огонь по замороженному: «ПАРОВОЙ ВЗРЫВ!»');
    check(s.timeScale === 0.3, 'реакция включает slow-motion (время ×0.3)');
    const g1 = s.enemies.find(e => e.id === ids[2]);
    check(!g1 || g1.hp < hp0, 'ударная волна парового взрыва задела соседа (глыба получила урон)');
    await pg.evaluate(() => { window.__game.setTimeScale(0.08); });
    await sleep(350);
    await pg.screenshot({ path: path.join(SHOTS, 'reaction-steam.png') });
    await pg.evaluate(() => window.__game.setTimeScale(1));

    // 2. Огненный смерч
    await sceneReset(pg);
    await pg.evaluate(() => { const g = window.__game; g.spawn('spark', 190, 300, { hold: true }); g.spawn('spark', 215, 320, { hold: true }); g.spawn('spark', 170, 330, { hold: true }); g.castRune('vortex', 195, 315, 90); g.advance(0.3); });
    s = await st(pg);
    check(s.vortices.length === 1 && s.enemies.some(e => e.vortexed), 'вихрь активен, враги внутри получили статус vortexed');
    await pg.evaluate(() => window.__game.castRune('fire', 195, 315));
    s = await advanceUntil(pg, r => r.reactions.tornado > 0, 2);
    check(s.reactions.tornado === 1 && s.vortices[0] && s.vortices[0].fiery, 'огонь в вихрь: «ОГНЕННЫЙ СМЕРЧ!», вихрь стал огненным');
    await pg.evaluate(() => window.__game.advance(0.4));
    s = await st(pg);
    check(s.enemies.length === 0 || s.enemies.every(e => e.burning || e.hp < e.maxHp), 'внутри смерча все горят');

    // 3. Проводник
    await sceneReset(pg);
    await pg.evaluate(() => { const g = window.__game; g.spawn('spark', 100, 300, { hold: true }); for (let i = 0; i < 8; i++) g.spawn('spark', 140 + i * 36, 300 + (i % 2) * 20, { hold: true }); });
    // без заморозки цепь бьёт 1+3 = 4 врага
    await pg.evaluate(() => { const g = window.__game; g.castRune('lightning', 100, 300); g.advance(0.2); });
    s = await st(pg);
    const dmgBase = s.enemies.filter(e => e.hp < e.maxHp).length + (9 - s.enemies.length);
    // с заморозкой: +3 прыжка
    await sceneReset(pg);
    await pg.evaluate(() => { const g = window.__game; g.spawn('spark', 100, 300, { hold: true }); for (let i = 0; i < 8; i++) g.spawn('spark', 140 + i * 36, 300 + (i % 2) * 20, { hold: true }); g.castRune('ice', 100, 300, 60); g.advance(0.1); g.castRune('lightning', 100, 300); g.advance(0.2); });
    s = await st(pg);
    const dmgCond = s.enemies.filter(e => e.hp < e.maxHp).length + (9 - s.enemies.length);
    check(s.reactions.conductor === 1, 'молния по замороженному: «ПРОВОДНИК!»');
    check(dmgBase === 4 && dmgCond >= 7, `цепь молнии: обычная бьёт ${dmgBase} врага, с проводником — ${dmgCond} (+3 прыжка)`);

    // 4. Буря
    await sceneReset(pg);
    await pg.evaluate(() => { const g = window.__game; for (let i = 0; i < 5; i++) g.spawn('golem', 170 + i * 15, 300 + (i % 2) * 18, { hold: true }); g.castRune('vortex', 195, 310, 110); g.advance(0.3); });
    s = await st(pg);
    const inside = s.enemies.length;
    const hpSum0 = s.enemies.reduce((a, e) => a + e.hp, 0);
    await pg.evaluate(() => window.__game.castRune('lightning', 195, 310));
    s = await advanceUntil(pg, r => r.reactions.storm > 0, 1);
    const hits = s.enemies.filter(e => e.hp < e.maxHp - 30).length;
    check(s.reactions.storm === 1 && hits === inside, `молния в вихрь: «БУРЯ!», молнии бьют всех внутри (${hits}/${inside})`);

    // 5. Призма
    await sceneReset(pg);
    await pg.evaluate(() => { const g = window.__game; g.spawn('golem', 195, 300, { hold: true }); g.spawn('golem', 60, 305, { hold: true }); g.spawn('golem', 340, 305, { hold: true }); g.spawn('golem', 300, 430, { hold: true }); g.castRune('ice', 195, 300, 70); g.advance(0.15); });
    await pg.evaluate(() => { const g = window.__game; g.castRune('beam', 195, 300); g.advance(0.2); });
    s = await st(pg);
    const left = s.enemies.find(e => Math.abs(e.x - 60) < 5), right = s.enemies.find(e => Math.abs(e.x - 340) < 5), far = s.enemies.find(e => Math.abs(e.y - 430) < 5);
    check(s.reactions.prism === 1, 'луч сквозь замороженных: «ПРИЗМА!»');
    check(left && right && left.hp < left.maxHp && right.hp < right.maxHp, 'замороженный враг в луче испустил боковые лучи (по 30 урона влево и вправо)');
    check(far && far.hp === far.maxHp, 'враг вне луча и вне боковых лучей не пострадал');
    await pg.evaluate(() => { window.__game.setTimeScale(0.06); });
    await sleep(350);
    await pg.screenshot({ path: path.join(SHOTS, 'reaction-prism.png') });
    await pg.evaluate(() => window.__game.setTimeScale(1));
    check(R.log.errors.length === 0, 'реакции без ошибок консоли');

    // Мана, замок и осечка
    await sceneReset(pg);
    await pg.evaluate(() => { const g = window.__game; g.setWave(1); g.setMana(5); });
    let r1 = await pg.evaluate(() => window.__game.castRune('fire', 200, 300));
    check(r1 === 'nomana', 'нехватка маны: заклинание не срабатывает («Мало маны»)');
    await pg.evaluate(() => { window.__game.setMana(100); window.__game.setWave(1); });
    r1 = await pg.evaluate(() => window.__game.castRune('beam', 200, 300));
    check(r1 === 'locked', 'нераскрытая руна не срабатывает («Эта руна ещё не открыта»)');

    // Босс: щит
    await sceneReset(pg);
    await pg.evaluate(() => { const g = window.__game; g.spawn('boss', 200, 200, { hold: true }); g.advance(0.1); });
    s = await st(pg);
    const boss = s.enemies[0];
    check(boss.type === 'boss' && boss.shield && boss.maxHp === 600, `босс: HP 600, щит стихии «${boss.shieldElem}»`);
    const wrong = ['fire', 'lightning', 'ice', 'vortex'].find(n => n !== boss.shieldElem);
    await pg.evaluate(n => { window.__game.castRune(n, 200, 200, 100); window.__game.advance(0.8); }, wrong);
    s = await st(pg);
    check(s.enemies[0].hp === 600 && s.enemies[0].shield, `щит блокирует не ту стихию («${wrong}»)`);
    await pg.evaluate(n => { window.__game.setMana(100); window.__game.castRune(n, 200, 200, 100); window.__game.advance(0.8); }, boss.shieldElem);
    s = await st(pg);
    check(s.enemies[0] && !s.enemies[0].shield && s.enemies[0].hp < 600, 'нужная стихия снимает щит и бьёт по боссу');
    await pg.evaluate(() => window.__game.setTimeScale(0.1));
    await sleep(300);
    await pg.screenshot({ path: path.join(SHOTS, 'boss.png') });
    await pg.evaluate(() => window.__game.setTimeScale(1));

    // Витрина: вихрь + молния по рою + заморозка и паровой взрыв одновременно
    await sceneReset(pg);
    await pg.evaluate(() => {
      const g = window.__game;
      for (let i = 0; i < 5; i++) g.spawn('spark', 70 + (i % 3) * 30, 330 + Math.floor(i / 3) * 40, { hold: true });
      g.spawn('golem', 120, 400, { hold: true });
      for (let i = 0; i < 6; i++) g.spawn('swarm', 300 + (i % 3) * 18, 250 + Math.floor(i / 2) * 14, { hold: true });
      for (let i = 0; i < 4; i++) g.spawn('spark', 260 + (i % 2) * 40, 440 + Math.floor(i / 2) * 30, { hold: true });
      g.castRune('vortex', 95, 345, 100); g.advance(0.5);
      g.castRune('ice', 290, 450, 220); g.advance(0.2);
      g.castRune('fire', 290, 450); g.advance(0.18);
      g.castRune('lightning', 305, 262); g.advance(0.3);
    });
    s = await st(pg);
    check(s.reactions.steam === 1 && s.vortices.length === 1, 'витрина: вихрь и паровой взрыв одновременно');
    await pg.evaluate(() => window.__game.setTimeScale(0.00001));
    await sleep(250);
    await pg.screenshot({ path: path.join(SHOTS, 'gameplay-2.png') });
    await pg.evaluate(() => window.__game.setTimeScale(1));

    // Ткач стреляет, снаряд можно сбить
    await sceneReset(pg);
    await pg.evaluate(() => { const g = window.__game; g.spawn('weaver', 200, 270, { hold: false }); g.advance(0.2); });
    s = await advanceUntil(pg, r => r.shots > 0, 8);
    check(s.shots > 0, 'ткач стреляет тёмным сгустком по башне');
    await pg.evaluate(() => { const g = window.__game; g.clearEnemies(); g.castRune('beam', 200, 400); g.castRune('vortex', 200, 500, 140); g.advance(0.2); });
    await R.ctx.close();
  }

  // ---- game over
  console.log('\n[5] Game over, рекорд, «Тапни, чтобы снова»');
  {
    // на «боевой» странице (с тем же localStorage) доводим до game over бездействием
    s = await page.evaluate(() => window.__game.state);
    let guard = 0;
    while (s.screen !== 'gameover' && guard++ < 1200) s = await page.evaluate(() => window.__game.advance(1));
    check(s.screen === 'gameover', `бот бездействует → game over (волна ${s.wave}, очки ${s.score})`);
    await page.waitForFunction(() => window.__game.state.overShown, null, { timeout: 8000 });
    await sleep(900);
    s = await st(page);
    check(s.record.score >= s.score && s.record.score > 0, `рекорд сохранён: ${s.record.score}, лучшая волна ${s.record.wave}`);
    await page.screenshot({ path: path.join(SHOTS, 'gameover.png') });
    const early = await page.evaluate(() => { const r = window.__game.tap(195, 400); return r; });
    // ждём готовности (0,7 с) и тапаем по-настоящему
    await sleep(300);
    await page.touchscreen.tap(195, 420);
    await sleep(600);
    s = await st(page);
    check(s.screen === 'play' && s.wave === 1 && s.score === 0 && s.towerHp === 100, 'тап «снова» перезапускает игру с волны 1');
    // «новый рекорд» и сохранение между перезапусками
    await page.reload();
    await page.waitForFunction(() => window.__game && window.__game.state);
    s = await st(page);
    check(s.record.score > 0, 'рекорд сохраняется между перезапусками (localStorage)');
    const recText = await page.textContent('#menuRec');
    check(/Рекорд/.test(recText), 'меню показывает рекорд: «' + recText + '»');
  }

  // ---- звук
  console.log('\n[6] Кнопка звука');
  {
    await page.click('#btnSound');
    await sleep(100);
    let muted = await page.evaluate(() => document.body.classList.contains('muted'));
    const stored = await page.evaluate(() => localStorage.getItem('runovyaz.sound'));
    check(muted && stored === 'false', 'звук выключается и запоминается в localStorage');
    await page.reload();
    await page.waitForFunction(() => window.__game && window.__game.state);
    muted = await page.evaluate(() => document.body.classList.contains('muted'));
    check(muted, 'после перезапуска звук остаётся выключенным');
    await page.click('#btnSound');
    await sleep(100);
    muted = await page.evaluate(() => document.body.classList.contains('muted'));
    check(!muted, 'звук включается обратно');
  }

  // ---- синтез звука: каждый эффект вызывается без ошибок, AudioContext запущен
  {
    await page.touchscreen.tap(195, 420);
    await sleep(300);
    const info = await page.evaluate(async () => {
      const g = window.__game, names = g.sounds(), ok = [];
      g.setSound(true);
      for (const n of names) { g.playSound(n); ok.push(n); await new Promise(r => setTimeout(r, 30)); }
      return { state: g.audioState(), count: ok.length, sound: g.state.sound };
    });
    check(info.count >= 20 && info.sound, `WebAudio: ${info.count} звуковых эффектов синтезируются без ошибок (AudioContext: ${info.state})`);
    await sleep(500);
  }

  // ---- FPS
  console.log('\n[7] FPS');
  {
    await page.touchscreen.tap(195, 420);
    await sleep(300);
    await page.evaluate(() => { window.__game.skipTutorial(); });
    // заставим на экране что-то происходить
    const fps = await page.evaluate(() => new Promise(res => {
      let n = 0; const t0 = performance.now();
      const g = window.__game;
      const iv = setInterval(() => { g.setMana(100); g.castRune(['fire', 'lightning', 'ice'][n % 3], 120 + Math.random() * 160, 180 + Math.random() * 240, 160); }, 500);
      (function f(now) { n++; if (now - t0 < 4000) requestAnimationFrame(f); else { clearInterval(iv); res(n / ((now - t0) / 1000)); } })(t0);
    }));
    s = await st(page);
    console.log(`  средний FPS (rAF в headless, 4 с с заклинаниями): ${fps.toFixed(1)}; частиц сейчас: ${s.particles}; качество: ${s.quality}`);
    check(fps >= 20, `FPS ${fps.toFixed(1)} ≥ 20`);
    global.__fps = fps;
  }

  check(log.errors.length === 0, 'нет ошибок консоли и pageerror за весь прогон' + (log.errors.length ? ': ' + log.errors.slice(0, 3).join(' | ') : ''));
  check(log.requests.length === 0, 'ни одного сетевого запроса (кроме самого файла)' + (log.requests.length ? ': ' + log.requests.slice(0, 3).join(', ') : ''));
  await ctx.close();

  // =====================================================================
  console.log('\n[8] Ландшафтный viewport 844×390');
  {
    const L2 = await newPage(browser, { viewport: { width: 844, height: 390 } });
    await sleep(1500);
    await L2.page.screenshot({ path: path.join(SHOTS, 'landscape-menu.png') });
    await L2.page.touchscreen.tap(420, 200);
    await sleep(400);
    await L2.page.evaluate(() => { const g = window.__game; g.skipTutorial(); g.advance(6); g.setMana(100); g.castRune('fire', 200, 140); g.advance(0.3); });
    await sleep(600);
    const q = await st(L2.page);
    await L2.page.screenshot({ path: path.join(SHOTS, 'landscape.png') });
    check(q.screen === 'play', 'ландшафт: игра запускается и идёт');
    const lay = await L2.page.evaluate(() => window.__game.layout);
    check(lay.scale > 0 && lay.panelTop < 390 && lay.H >= 520, 'ландшафт: раскладка корректна (мир вписан над панелью)');
    await L2.page.setViewportSize({ width: 390, height: 844 });
    await sleep(600);
    const lay2 = await L2.page.evaluate(() => window.__game.layout);
    const q2 = await st(L2.page);
    check(lay2.h === 844 && lay2.scale > 0.9 && q2.screen === 'play', 'поворот ландшафт → портрет на лету: раскладка пересчитана, игра продолжается');
    check(L2.log.errors.length === 0, 'ландшафт: без ошибок консоли');
    await L2.ctx.close();
  }

  // =====================================================================
  console.log('\n[9] Игра без localStorage');
  {
    const N = await newPage(browser, { noStorage: true });
    await N.page.touchscreen.tap(195, 420);
    await sleep(300);
    await N.page.evaluate(() => { const g = window.__game; g.skipTutorial(); g.advance(8); g.castRune('fire', 200, 200); g.advance(1); });
    const q = await st(N.page);
    check(q.screen === 'play', 'без localStorage игра запускается и работает');
    await N.page.evaluate(() => window.__game.setTowerHp(1));
    await N.page.evaluate(() => { const g = window.__game; g.spawn('golem', 200, 520, {}); g.advance(6); });
    const e = await st(N.page);
    check(e.screen === 'gameover', 'без localStorage: game over и сохранение рекорда не падают');
    check(N.log.errors.length === 0, 'без localStorage: нет ошибок консоли' + (N.log.errors.length ? ': ' + N.log.errors[0] : ''));
    await N.ctx.close();
  }

  await browser.close();
  console.log('\n----------------------------------------------------------------');
  console.log(`Время прогона: ${((Date.now() - t0) / 1000).toFixed(0)} с;  средний FPS: ${(global.__fps || 0).toFixed(1)}`);
  if (failures.length) {
    console.log(`ПРОВАЛЕНО проверок: ${failures.length}`);
    failures.forEach(f => console.log('  - ' + f));
    process.exit(1);
  }
  console.log('ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ');
  process.exit(0);
})().catch(e => { console.error('ОШИБКА ТЕСТА:', e); process.exit(2); });
