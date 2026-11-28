#!/usr/bin/env node
/* Автотест «Руновязь»: node games/runovyaz/test/smoke.cjs  (код выхода 0 = всё прошло) */
'use strict';
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const FILE_URL = 'file://' + path.join(ROOT, 'web', 'index.html');
const SHOTS = path.join(ROOT, 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, name) });

const failures = [];
function check(cond, msg) {
  if (cond) console.log('  [ok]   ' + msg);
  else { failures.push(msg); console.log('  [FAIL] ' + msg); }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const state = page => page.evaluate(() => window.__game.state);
/* Тап как на телефоне: между нажатием и отпусканием проходят кадры (проверяет задержку). */
async function tapSlow(page, x, y) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await sleep(140);
  await page.mouse.up();
}

/* ---------- генераторы синтетических росчерков (отдельно от эталонов игры) ---------- */
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const R = mulberry32(20260611);
const U = () => R();
const rr = (a, b) => a + (b - a) * U();
const N01 = () => { let u = 0, v = 0; while (!u) u = U(); while (!v) v = U(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
function densify(poly, dens) {
  const out = [];
  for (let i = 1; i < poly.length; i++) {
    const [x0, y0] = poly[i - 1], [x1, y1] = poly[i];
    const n = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) * dens));
    for (let k = 0; k < n; k++) { const t = (k + U() * 0.6) / n; out.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]); }
  }
  out.push(poly[poly.length - 1]);
  return out;
}
function circlePoly(a0, dir, ex, turns) {
  const out = [], N = 48;
  for (let i = 0; i <= N * turns; i++) { const a = a0 + dir * (i / N) * 2 * Math.PI; out.push([Math.cos(a) * ex, Math.sin(a)]); }
  return out;
}
const IDEAL = {
  fire: () => { const w = rr(0.8, 1.2), a = rr(0.8, 1.15), y0 = rr(0.2, 0.6); return [[-w, y0], [0, -a], [w, y0]]; },
  lightning: () => { const w1 = rr(0.7, 1.1), w2 = rr(0.7, 1.1); return [[-w1, -1], [w1, -1], [-w2, 1], [w2, 1]]; },
  ice: () => { const L = rr(0.6, 1), s = rr(-0.04, 0.04); return [[-L, -s], [L, s]]; },
  vortex: () => circlePoly(rr(0, 2 * Math.PI), U() < 0.5 ? 1 : -1, rr(0.85, 1.2), rr(1.0, 1.12)),
  beam: () => { const L = rr(0.6, 1), x = rr(-0.03, 0.03); return [[x, -L], [-x, L]]; }
};
function syntheticStroke(rune) {
  let poly = IDEAL[rune]();
  if (U() < 0.5) poly = poly.slice().reverse();
  const size = rr(60, 250), th = rr(-12, 12) * Math.PI / 180;
  const ox = rr(-200, 200), oy = rr(-200, 200), pct = rr(0.03, 0.06);
  const c = Math.cos(th), s = Math.sin(th);
  let pts = densify(poly, 90).map(([x, y]) => {
    const X = x * size / 2, Y = y * size / 2;
    return [X * c - Y * s + ox + N01() * pct * size, X * s + Y * c + oy + N01() * pct * size];
  });
  return pts.filter((_, i) => i === 0 || i === pts.length - 1 || U() > 0.35);   // неравномерная плотность
}
function scribble() {
  const n = 5 + Math.floor(U() * 9);
  const pts = []; let x = rr(0, 300), y = rr(0, 300);
  for (let i = 0; i < n; i++) { pts.push([x, y]); x += rr(-120, 120); y += rr(-120, 120); }
  return densify(pts, 0.5);
}

/* ---------- 1. распознаватель ---------- */
async function recognizerTests(browser) {
  console.log('== Распознаватель рун ($1, без поворота) ==');
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(FILE_URL);
  await page.waitForFunction(() => window.__game && window.__game.state.screen === 'menu');
  const RUNES = ['fire', 'lightning', 'ice', 'vortex', 'beam'];
  const sets = {};
  for (const r of RUNES) sets[r] = Array.from({ length: 40 }, () => syntheticStroke(r));
  sets.scribble = Array.from({ length: 50 }, scribble);
  const res = await page.evaluate(sets => {
    const out = {};
    for (const k of Object.keys(sets)) out[k] = sets[k].map(p => window.__game.recognize(p));
    return out;
  }, sets);
  const names = [...RUNES, 'none'];
  console.log('  матрица ошибок (строки — ввод, столбцы — распознано):');
  console.log('  ' + 'ввод'.padEnd(10) + names.map(n => n.padStart(10)).join(''));
  for (const r of RUNES) {
    const row = Object.fromEntries(names.map(n => [n, 0]));
    for (const x of res[r]) row[x.name || 'none']++;
    console.log('  ' + r.padEnd(10) + names.map(n => String(row[n]).padStart(10)).join(''));
    const acc = res[r].filter(x => x.name === r).length / res[r].length;
    check(acc >= 0.9, `руна «${r}»: точность ${(acc * 100).toFixed(0)}% (порог 90%)`);
  }
  const rej = res.scribble.filter(x => x.name === null).length / res.scribble.length;
  const row = {}; for (const x of res.scribble) row[x.name || 'none'] = (row[x.name || 'none'] || 0) + 1;
  console.log('  каракули (50): ' + JSON.stringify(row));
  check(rej >= 0.8, `каракули отклонены: ${(rej * 100).toFixed(0)}% (порог 80%)`);
  const tap = await page.evaluate(() => window.__game.recognize([[100, 100], [103, 101]]));
  check(tap.tap === true && tap.name === null, 'короткий росчерк (< 40 ед.) считается тапом');
  await page.close();
}

/* ---------- 2. полный цикл игры в портрете ---------- */
const BOT_PRIORITY = ['fire', 'vortex', 'freeze', 'beam', 'heal', 'regen', 'jump', 'cost'];
function pickIndex(choices) {
  for (const id of BOT_PRIORITY) { const i = choices.findIndex(c => c.id === id); if (i >= 0) return i; }
  return 0;
}
const pickY = i => 844 * 0.3 + i * (92 + 14) + 46;

async function botStep(page, s, ctl) {
  if (s.screen === 'menu') { await page.mouse.click(195, 420); return; }
  if (s.screen === 'pick') { await tapSlow(page, 195, pickY(pickIndex(s.choices))); return; }
  if (s.screen === 'unlock') { await tapSlow(page, 195, 420); return; }
  if (s.screen !== 'play' || !ctl.cast || s.phase !== 'fight') return;
  if (Date.now() - ctl.lastCast < 380) return;
  const inView = s.enemies.filter(e => e.y > 20 && e.y < s.crystal.y);
  if (!inView.length) return;
  const byCrystal = [...inView].sort((a, b) => dist(a, s.crystal) - dist(b, s.crystal));
  const has = n => s.unlocked.includes(n);
  const mana = s.mana;
  const boss = s.enemies.find(e => e.kind === 'boss' && e.status.includes('shield'));
  const frozen = inView.find(e => e.status.includes('frozen'));
  const cluster = inView.map(e => ({ e, n: inView.filter(o => dist(o, e) < 60).length })).sort((a, b) => b.n - a.n)[0];
  const golem = inView.find(e => e.kind === 'golem' && !e.status.includes('frozen'));
  const col = byCrystal[0];
  const colCount = inView.filter(e => Math.abs(e.x - col.x) < 22).length;
  let cast = null;
  if (boss && has(boss.aura) && mana >= 20) cast = [boss.aura, boss.x, boss.y, 120];
  else if (frozen && has('fire') && mana >= 20) cast = ['fire', frozen.x, frozen.y, 60];
  else if (cluster && cluster.n >= 3 && has('vortex') && mana >= 30) cast = ['vortex', cluster.e.x, cluster.e.y, 120];
  else if (golem && has('ice') && mana >= 20) cast = ['ice', golem.x, golem.y, 110];
  else if (colCount >= 3 && has('beam') && mana >= 35) cast = ['beam', col.x, col.y, 46];
  else if (has('lightning') && mana >= 25 && col.kind !== 'golem' && U() < 0.5) cast = ['lightning', col.x, col.y, 60];
  else if (has('fire') && mana >= 20) cast = ['fire', col.x, col.y, 60];
  else if (has('lightning') && mana >= 25) cast = ['lightning', col.x, col.y, 60];
  if (!cast) return;
  ctl.lastCast = Date.now();
  const r = await page.evaluate(([n, x, y, z]) => window.__game.castRune(n, x, y, z), cast);
  if (r.ok) ctl.casts++;
  if (ctl.afterCast) await ctl.afterCast(page, cast);
}
function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

async function runUntil(page, label, until, timeoutMs, ctl) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const s = await state(page);
    if (ctl.onState) await ctl.onState(s);
    if (until(s)) return s;
    await botStep(page, s, ctl);
    await sleep(110);
  }
  throw new Error('таймаут: ' + label);
}

async function gameFlow(browser) {
  console.log('== Полный цикл: меню → игра → пауза → game over → заново ==');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [], requests = [];
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('request', r => requests.push(r.url()));
  await page.goto(FILE_URL);
  await page.waitForFunction(() => window.__game && window.__game.state.screen === 'menu');
  await sleep(1600);
  await shot(page, 'menu.png');
  check((await state(page)).screen === 'menu', 'стартовый экран — меню');

  // звук: кнопка переключает и запоминает выбор (тап с задержкой, как на телефоне)
  await tapSlow(page, 300, 34);
  let s = await state(page);
  const stored = await page.evaluate(() => localStorage.getItem('runovyaz.sound'));
  check(s.sound === false && stored === '0', 'кнопка звука выключает звук и сохраняет выбор');
  await tapSlow(page, 300, 34);
  s = await state(page);
  check(s.sound === true, 'кнопка звука снова включает звук');

  // старт игры тапом
  await page.mouse.click(195, 420);
  await page.waitForFunction(() => window.__game.state.screen === 'play');
  check(true, 'тап по меню начинает игру');

  // ручная пауза кнопкой и продолжение кнопкой «Продолжить» (тапы с задержкой)
  await tapSlow(page, 352, 34);
  check((await state(page)).screen === 'pause', 'кнопка паузы ставит игру на паузу (тап с задержкой)');
  await tapSlow(page, 195, 397);
  check((await state(page)).screen === 'play', 'кнопка «Продолжить» снимает паузу (тап с задержкой)');

  // --- обучение: рисуем «^» поверх первой искры реальным вводом мыши ---
  await page.waitForFunction(() => {
    const s = window.__game.state;
    return s.screen === 'play' && s.phase === 'fight' && s.enemies.some(e => e.kind === 'spark' && e.y > 60);
  }, null, { timeout: 20000 });
  const tgt = await page.evaluate(() => {
    const s = window.__game.state;
    const e = s.enemies.find(e => e.kind === 'spark' && e.y > 60);
    return { id: e.id, hp: e.hp, mana: s.mana, p: window.__game.toScreen(e.x, e.y) };
  });
  const cx = tgt.p.x, cy = tgt.p.y;
  const caret = [];
  for (let i = 0; i <= 8; i++) caret.push([cx - 42 + 42 * i / 8, cy + 22 - 52 * i / 8]);
  for (let i = 1; i <= 8; i++) caret.push([cx + 42 * i / 8, cy - 30 + 52 * i / 8]);
  await page.mouse.move(caret[0][0], caret[0][1]);
  await page.mouse.down();
  for (const [x, y] of caret.slice(1)) { await page.mouse.move(x, y); await sleep(12); }
  await page.mouse.up();
  await sleep(250);
  const mid = await state(page);
  check(mid.mana < tgt.mana - 5, `реальный ввод «^»: мана ${tgt.mana.toFixed(0)} → ${mid.mana.toFixed(0)}`);
  await sleep(1000);
  const after = await state(page);
  const e2 = after.enemies.find(e => e.id === tgt.id);
  check(!e2 || e2.hp < tgt.hp, `реальный ввод «^»: у врага упало HP (${tgt.hp} → ${e2 ? e2.hp : 'уничтожен'})`);
  check(after.firstCast === true, 'обучение: первое применение руны снимает ожидание волны');
  await shot(page, 'gameplay-1.png');

  // --- бот: минимум 3 волны и 30 с игрового времени, очки растут ---
  const ctl = { cast: true, lastCast: 0, casts: 0, afterCast: null, onState: null };
  const waveScore = {};
  let pauseDone = false, fpsDone = null, shot2 = false;
  ctl.onState = async s => {
    if (s.screen === 'play' || s.screen === 'pause') waveScore[s.wave] = waveScore[s.wave] ?? s.score;
  };
  ctl.afterCast = async (pg, cast) => {
    const now = await state(pg);
    if (!shot2 && now.wave >= 2 && now.enemies.length >= 4) {
      shot2 = true;
      await sleep(260);
      await shot(pg, 'gameplay-2.png');
    }
  };
  const scoreStart = (await state(page)).score;
  await runUntil(page, 'волна 2', s => s.wave >= 2 && s.screen === 'play', 200000, ctl);
  // FPS в середине игры (бот не действует, кадры считаем в самой странице)
  fpsDone = await page.evaluate(() => new Promise(res => {
    let n = 0; const t0 = performance.now();
    const f = t => { n++; if (t - t0 < 3000) requestAnimationFrame(f); else res(n / ((t - t0) / 1000)); };
    requestAnimationFrame(f);
  }));
  // пауза: скрытие вкладки → пауза, время стоит; возврат → тап продолжает
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const p1 = await state(page);
  check(p1.screen === 'pause' && p1.pauseAuto === true, 'скрытие вкладки ставит игру на паузу');
  await sleep(1200);
  const p2 = await state(page);
  check(p2.screen === 'pause' && Math.abs(p2.time - p1.time) < 0.01, `во время паузы игровое время стоит (${p1.time} → ${p2.time})`);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await sleep(300);
  check((await state(page)).screen === 'pause', 'возврат во вкладку не снимает паузу сам (нужен тап)');
  await page.mouse.click(195, 500);
  await sleep(200);
  check((await state(page)).screen === 'play', 'тап продолжает игру после паузы');
  pauseDone = true;

  await runUntil(page, '3 волны и 30 с', s => s.wave >= 3 && s.time >= 30 && s.screen === 'play', 300000, ctl);
  const scoreMid = (await state(page)).score;
  check(Object.keys(waveScore).map(Number).filter(w => w >= 1).length >= 3, `волны сменяются: ${JSON.stringify(waveScore)}`);
  check(scoreMid > scoreStart && scoreMid > 0, `очки растут: ${scoreStart} → ${scoreMid}`);
  console.log(`  бот: ${ctl.casts} успешных заклинаний`);

  // бот бездействует до game over (благословения и «новые руны» по-прежнему выбираются)
  ctl.cast = false;
  await runUntil(page, 'game over', s => s.screen === 'over', 420000, ctl);
  await sleep(2600);
  const over = await state(page);
  await shot(page, 'gameover.png');
  check(over.screen === 'over', `game over наступил (волна ${over.wave}, очки ${over.score}, убийств ${over.kills})`);
  check(over.best.score >= over.score && over.best.wave >= over.wave, `рекорд сохранён: ${over.best.score} · волна ${over.best.wave}`);
  const stored2 = await page.evaluate(() => localStorage.getItem('runovyaz.bestScore'));
  check(stored2 !== null && Number(stored2) >= over.score, 'рекорд записан в localStorage');

  // заново
  await page.mouse.click(195, 500);
  await page.waitForFunction(() => window.__game.state.screen === 'play', null, { timeout: 5000 });
  const again = await state(page);
  check(again.wave === 1 && again.score === 0, 'тап «снова» перезапускает игру (волна 1, очки 0)');

  check(errors.length === 0, `ошибок в консоли и на странице: ${errors.length}${errors.length ? ' — ' + errors.slice(0, 3).join(' | ') : ''}`);
  const external = requests.filter(u => !u.startsWith(FILE_URL));
  check(external.length === 0, `сетевых запросов кроме самого файла: ${external.length}`);
  check(requests.length >= 1 && requests.every(u => u === FILE_URL), 'единственный запрос — index.html через file://');
  console.log(`  FPS (среднее, headless, 3 с в середине игры): ${fpsDone.toFixed(1)}`);
  check(fpsDone >= 20, `FPS ≥ 20 (фактически ${fpsDone.toFixed(1)}; на реальном устройстве целевой 60)`);
  await ctx.close();
  return pauseDone;
}

/* ---------- 3. реакции стихий через хуки ---------- */
async function reactionTests(browser) {
  console.log('== Реакции стихий (проверка через хуки) ==');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(FILE_URL);
  await page.waitForFunction(() => window.__game && window.__game.state.screen === 'menu');
  await page.mouse.click(195, 420);
  await page.waitForFunction(() => window.__game.state.screen === 'play');
  await page.evaluate(() => { __game.skipTutorial(); __game.unlockAll(); });
  const run = async (label, key, steps) => {
    await page.evaluate(() => { __game.clearEnemies(); __game.setMana(100); });
    await page.evaluate(steps);
    await sleep(1400);
    const s = await state(page);
    check(s.reactLog.includes(key) && s.lastReaction === key, `${label}: реакция «${key}» срабатывает (лог: ${s.reactLog.slice(-3).join(', ')})`);
    return s;
  };
  // 1. паровой взрыв: огонь по замороженному
  await run('Паровой взрыв', 'steam', () => {
    __game.spawn({ kind: 'spark', x: 200, y: 300, frozen: 3 });
    __game.castRune('fire', 200, 300, 60);
  });
  // 2. огненный смерч: огонь в активный вихрь
  await run('Огненный смерч', 'fire-tornado', () => {
    __game.spawn({ kind: 'spark', x: 200, y: 300 });
    __game.castRune('vortex', 200, 300, 120);
    setTimeout(() => __game.castRune('fire', 200, 300, 60), 0);
  });
  // 3. проводник: молния по замороженному
  await run('Проводник', 'conduit', () => {
    __game.spawn({ kind: 'spark', x: 200, y: 300, frozen: 3 });
    __game.castRune('lightning', 200, 300, 60);
  });
  // 4. буря: молния в активный вихрь
  await run('Буря', 'storm', () => {
    __game.spawn({ kind: 'spark', x: 200, y: 300 });
    __game.castRune('vortex', 200, 300, 120);
    __game.castRune('lightning', 200, 300, 60);
  });
  // 5. призма: луч сквозь замороженных
  await run('Призма', 'prism', () => {
    __game.spawn({ kind: 'spark', x: 200, y: 300, frozen: 3 });
    __game.castRune('beam', 200, 300, 46);
  });
  check(errors.length === 0, 'реакции не порождают ошибок страницы');
  await ctx.close();
}

/* ---------- 4. ландшафт ---------- */
async function landscapeTest(browser) {
  console.log('== Ландшафт 844×390 ==');
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(FILE_URL);
  await page.waitForFunction(() => window.__game && window.__game.state.screen === 'menu');
  await sleep(800);
  await page.mouse.click(422, 195);
  await page.waitForFunction(() => window.__game.state.screen === 'play');
  await page.evaluate(() => __game.skipTutorial());
  await sleep(4500);
  const s = await state(page);
  check(s.landscape === true && s.screen === 'play', `в ландшафте игра идёт (волна ${s.wave}, очки ${s.score})`);
  check(errors.length === 0, `в ландшафте нет ошибок: ${errors.length}`);
  await shot(page, 'landscape.png');
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  let exitCode = 0;
  try {
    await recognizerTests(browser);
    await gameFlow(browser);
    await reactionTests(browser);
    await landscapeTest(browser);
  } catch (e) {
    failures.push('исключение: ' + e.message);
    console.log('  [FAIL] исключение: ' + e.stack);
  } finally {
    await browser.close();
  }
  console.log('');
  if (failures.length) { console.log(`ИТОГ: ПРОВАЛ (${failures.length})`); failures.forEach(f => console.log(' - ' + f)); exitCode = 1; }
  else console.log('ИТОГ: все проверки пройдены');
  process.exit(exitCode);
})();
