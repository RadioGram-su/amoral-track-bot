// Автотест «Петри» (Playwright): node games/petri/test/smoke.cjs
// Реальный ввод мышью/касанием, бот через window.__game.command, скриншоты в games/petri/screenshots/.
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const FILE = 'file://' + path.join(ROOT, 'web', 'index.html');
const SHOTS = path.join(ROOT, 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });

const fails = [];
const log = (...a) => console.log('  ', ...a);
function check(name, ok, detail = '') {
  console.log(`  [${ok ? 'OK' : 'FAIL'}] ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) fails.push(name);
}

async function newPage(browser, viewport, opts = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  if (opts.noStorage) await ctx.addInitScript(() => { Object.defineProperty(window, 'localStorage', { get() { throw new Error('storage denied'); } }); });
  const page = await ctx.newPage();
  const errors = [];
  const requests = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('request', (r) => { const u = r.url(); if (u !== FILE && !u.startsWith('data:') && !u.startsWith('blob:')) requests.push(u); });
  await page.goto(FILE);
  await page.waitForFunction(() => window.__game && window.__game.state.screen === 'menu', null, { timeout: 15000 });
  return { ctx, page, errors, requests };
}

const st = (page) => page.evaluate(() => window.__game.state);
// снимок после двух полных кадров
const frames2 = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const shot = async (page, name) => { await frames2(page); await page.screenshot({ path: path.join(SHOTS, name) }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitGame(page, cond, timeout = 60000, poll = 250) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const s = await st(page);
    if (cond(s)) return s;
    await sleep(poll);
  }
  return null;
}
async function swipe(page, pts, steps = 8) {
  await page.mouse.move(pts[0].x, pts[0].y);
  await page.mouse.down();
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    for (let k = 1; k <= steps; k++) { await page.mouse.move(a.x + ((b.x - a.x) * k) / steps, a.y + ((b.y - a.y) * k) / steps); await sleep(12); }
  }
  await page.mouse.up();
}
const nearest = (cells, from, pred) => {
  let best = null, bd = Infinity;
  for (const c of cells) { if (!pred(c)) continue; const d = Math.hypot(c.x - from.x, c.y - from.y); if (d < bd) { bd = d; best = c; } }
  return best;
};

// бот (test/bot.cjs) работает в странице только через __game.state / __game.command
const { petriBot } = require('./bot.cjs');
// бот ходит каждые 20 шагов симуляции (≈ 3 раза в игровую секунду) — не зависит от FPS headless-браузера
const BOT_SRC = `(() => {
  const petriBot = ${petriBot.toString()};
  const proto = Object.getPrototypeOf(window.__game.app.sim);
  if (!proto.__botWrapped) {
    const step = proto.step;
    proto.step = function () { step.call(this); if (window.__botOn && this === window.__game.app.sim && this.tick % 20 === 0) petriBot(window.__game); };
    proto.__botWrapped = true;
  }
  window.__botOn = true;
})()`;

(async () => {
  const t0 = Date.now();
  const browser = await chromium.launch();
  console.log('Петри · smoke-тест\n');
  const { ctx, page, errors, requests } = await newPage(browser, { width: 390, height: 844 });

  // скриншоты — в полном качестве (как на телефоне с GPU); FPS ниже меряется с автоподстройкой
  await page.evaluate(() => window.__game.setQuality(2, true));
  // ---------- 1. меню ----------
  await sleep(1500);
  let s = await st(page);
  check('меню открылось', s.screen === 'menu', `рендер: ${s.renderer}`);
  await shot(page, 'menu.png');
  // кампания: экран препаратов
  await page.click('#btnCampaign');
  await sleep(900);
  await shot(page, 'campaign.png');
  await page.click('#campaign [data-back]');
  await sleep(500);

  // ---------- 2. тап по чашке → препарат 1 с обучением ----------
  await page.mouse.click(195, 470);
  s = await waitGame(page, (x) => x.screen === 'game', 5000);
  check('тап по чашке начинает препарат 1', !!s && s.mode === 'campaign' && s.level === 1, s ? `обучение: ${JSON.stringify(s.tutorial)}` : '');
  await sleep(1800);
  await shot(page, 'tutorial.png');

  // ---------- 3. реальный свайп от своей клетки к нейтральной ----------
  s = await st(page);
  const own = s.cells.find((c) => c.owner === 0);
  const neu = nearest(s.cells, own, (c) => c.owner === -1);
  const g0 = neu.garrison;
  await swipe(page, [{ x: own.sx, y: own.sy }, { x: neu.sx, y: neu.sy }]);
  s = await waitGame(page, (x) => x.swarms.some((w) => w.strain === 0 && w.to === neu.id), 4000, 100);
  check('свайп: стайка выплыла к цели', !!s, s ? `микробов в пути: ${s.swarms.filter((w) => w.strain === 0).reduce((a, w) => a + w.count, 0)}` : '');
  await page.evaluate(() => window.__game.setSpeed(2));
  s = await waitGame(page, (x) => { const c = x.cells[neu.id]; return c.owner === 0 || c.garrison < g0; }, 20000);
  check('после прибытия гарнизон цели уменьшился или клетка захвачена', !!s, s ? `было ${g0}, стало ${s.cells[neu.id].garrison} (владелец ${s.cells[neu.id].owner})` : '');
  await page.evaluate(() => window.__game.setSpeed(1));

  // ---------- 4. тап → радиальное меню → «Рост» ----------
  s = await waitGame(page, (x) => x.cells.some((c) => c.owner === 0 && c.garrison >= 21 && !c.upgrading && c.level < 3), 40000);
  const grower = s.cells.find((c) => c.owner === 0 && c.garrison >= 21 && !c.upgrading && c.level < 3);
  await page.touchscreen.tap(grower.sx, grower.sy);
  s = await waitGame(page, (x) => !!x.radial, 2000, 80);
  check('тап по своей клетке открывает радиальное меню', !!s && s.radial.cell === grower.id, s ? s.radial.items.map((i) => i.label).join(', ') : '');
  await sleep(450);
  await shot(page, 'radial-menu.png');
  const item = s.radial.items.find((i) => i.kind === 'level');
  await page.touchscreen.tap(item.x, item.y);
  s = await waitGame(page, (x) => x.cells[grower.id].upgrading === 'level' || x.cells[grower.id].level > grower.level, 2000, 80);
  check('«Рост» запускает митоз (рост уровня)', !!s);
  await sleep(1300);
  await shot(page, 'mitosis.png');

  // ---------- 5. цепь: свайп через 2 свои клетки ----------
  await page.evaluate(() => window.__game.skipTutorial());
  await page.evaluate(() => window.__game.startQuick({ seed: 31337, enemies: 1, difficulty: 'easy', fog: false, size: 's' }));
  await sleep(400);
  // захватываем две ближайшие нейтральные клетки командами, чтобы было из чего строить цепь
  await page.evaluate(() => window.__game.setSpeed(2));
  s = await st(page);
  const home = s.cells.find((c) => c.owner === 0);
  const n1 = nearest(s.cells, home, (c) => c.owner === -1 && c.garrison <= 14);
  await page.evaluate(([a, b]) => window.__game.command({ type: 'send', from: [a], to: b, fraction: 1 }), [home.id, n1.id]);
  s = await waitGame(page, (x) => x.cells.filter((c) => c.owner === 0).length >= 2 && x.cells.filter((c) => c.owner === 0).every((c) => c.garrison >= 6), 60000);
  await page.evaluate(() => window.__game.setSpeed(1));
  const mine2 = s.cells.filter((c) => c.owner === 0).sort((a, b) => b.garrison - a.garrison);
  const A = mine2[0], Bc = mine2[1];
  const T = nearest(s.cells, Bc, (c) => c.owner !== 0);
  const sentBefore = await page.evaluate(() => window.__game.app.sim.strains[0].sent);
  await swipe(page, [{ x: A.sx, y: A.sy }, { x: Bc.sx, y: Bc.sy }, { x: T.sx, y: T.sy }], 10);
  await sleep(250);
  s = await st(page);
  const outs = s.cells.filter((c) => c.id === A.id || c.id === Bc.id).map((c) => c.out);
  const sentAfter = await page.evaluate(() => window.__game.app.sim.strains[0].sent);
  const srcs = await page.evaluate(([to]) => { const sim = window.__game.app.sim; const set = new Set(); for (let i = 0; i < sim.mhi; i++) if (sim.malive[i] && sim.ms[i] === 0 && sim.mt[i] === to) set.add(sim.msrc[i]); for (const c of sim.cells) if (c.outbox.some((o) => o.to === to)) set.add(c.id); return [...set]; }, [T.id]);
  check('цепь: выпускают обе клетки', srcs.includes(A.id) && srcs.includes(Bc.id), `источники к цели: ${srcs.join(',')}, ушло ${sentAfter - sentBefore}, в очереди ${outs.join('/')}`);

  // ---------- 6. способность: токсин на вражескую клетку (реальные тапы) ----------
  await page.evaluate(() => { window.__game.app.sim.strains[0].nutrition = 100; });
  await sleep(300);
  s = await st(page);
  const foe = s.cells.find((c) => c.owner === 1);
  await page.click('#abilities button[data-a="toxin"]');
  await sleep(250);
  s = await st(page);
  check('кнопка способности включает выбор цели', s.abilityMode === 'toxin');
  await page.touchscreen.tap(foe.sx, foe.sy);
  s = await waitGame(page, (x) => x.cells[foe.id].toxin, 1500, 60);
  check('токсин применён к вражеской клетке', !!s);
  // антибиотик — капля и растекание
  await page.click('#abilities button[data-a="antibiotic"]');
  await sleep(150);
  await page.touchscreen.tap(foe.sx, foe.sy + 30);
  await sleep(650);
  await shot(page, 'ability.png');
  s = await st(page);
  check('антибиотик потратил питание', s.strains[0].nutrition < 100 - 25 - 40 + 5, `питание ${s.strains[0].nutrition}`);

  // ---------- 7. туман: вне фокуса ----------
  await page.evaluate(() => window.__game.startQuick({ seed: 2024, enemies: 2, difficulty: 'medium', fog: true, size: 'm' }));
  await page.evaluate(() => window.__game.setSpeed(2));
  await sleep(6000);
  s = await st(page);
  check('туман включён в быстром бою', s.fog === true);
  await shot(page, 'fog.png');

  // ---------- 8. бот через command против Лёгкого ИИ на ×2 ----------
  await page.evaluate(() => window.__game.startQuick({ seed: 4321, enemies: 1, difficulty: 'easy', fog: false, size: 's' }));
  await page.evaluate(() => window.__game.setSpeed(2));
  await page.evaluate(BOT_SRC);
  const startPop = (await st(page)).strains[0].population;
  s = await waitGame(page, (x) => x.time >= 9, 30000);
  await shot(page, 'battle-early.png');
  await shot(page, 'gameplay-1.png');
  // FPS в бою: включаем автоподстройку качества и даём ей пару секунд
  await page.evaluate(() => window.__game.setQuality(2, false));
  await sleep(9000);
  const fps = await page.evaluate(async () => { const t0 = performance.now(); let n = 0; await new Promise((r) => { const f = () => { n++; if (performance.now() - t0 < 3000) requestAnimationFrame(f); else r(); }; requestAnimationFrame(f); }); return n / 3; });
  await page.evaluate(() => window.__game.setQuality(2, true));
  // момент прокрашивания: ждём свежий захват
  let capShot = false;
  const capStart = Date.now();
  let lastOwners = (await st(page)).cells.map((c) => c.owner).join(',');
  while (!capShot && Date.now() - capStart < 40000) {
    await sleep(120);
    const x = await st(page);
    const ow = x.cells.map((c) => c.owner).join(',');
    if (ow !== lastOwners && x.time > 12) { await sleep(500); await shot(page, 'capture.png'); capShot = true; }
    lastOwners = ow;
  }
  check('снят кадр прокрашивания при захвате', capShot);
  s = await waitGame(page, (x) => x.time >= 32, 60000);
  check('бот играет ≥ 30 с игрового времени', !!s, s ? `t=${s.time.toFixed(1)} c` : '');
  check('численность игрока растёт', s && s.strains[0].population > startPop && s.strains[0].cells > 1, s ? `было ${startPop}, стало ${s.strains[0].population}, клеток ${s.strains[0].cells}` : '');
  s = await waitGame(page, (x) => x.time >= 60 || !!x.result, 90000);
  await shot(page, 'battle-mid.png');
  await shot(page, 'gameplay-2.png');
  s = await waitGame(page, (x) => !!x.result, 300000, 500);
  check('бот побеждает Лёгкий ИИ', !!s && s.result.playerWon, s ? `время ${s.result.time.toFixed(0)} c` : 'нет исхода');
  s = await waitGame(page, (x) => x.screen === 'journal', 8000);
  check('итог: журнал с графиком', !!s);
  await sleep(1400);
  await shot(page, 'journal.png');
  await shot(page, 'gameover.png');
  await page.evaluate(() => { window.__botOn = false; });
  const prog = (await st(page)).progress;
  check('рекорд быстрого боя сохранён', !!prog.bestQuick, `${prog.bestQuick && prog.bestQuick.toFixed(1)} c`);

  // ---------- 9. «заново» ----------
  await sleep(300);
  await page.click('#jRetry');
  s = await waitGame(page, (x) => x.screen === 'game' && x.time < 3 && !x.result, 5000, 100);
  check('«заново» перезапускает бой', !!s);

  // ---------- 10. пауза (visibilitychange) и продолжение ----------
  await sleep(800);
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  s = await st(page);
  const tPause = s.time;
  check('сворачивание ставит паузу', s.screen === 'pause');
  await sleep(1000);
  s = await st(page);
  check('на паузе время стоит', Math.abs(s.time - tPause) < 0.05, `${tPause} → ${s.time}`);
  await shot(page, 'pause.png');
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.mouse.click(195, 140);
  s = await waitGame(page, (x) => x.screen === 'game', 2000, 100);
  check('тап продолжает игру', !!s);
  await sleep(800);
  check('после паузы время идёт', (await st(page)).time > tPause + 0.3);

  // ---------- 11. рекорд сохраняется между перезапусками ----------
  await page.reload();
  await page.waitForFunction(() => window.__game && window.__game.state.screen === 'menu');
  const prog2 = (await st(page)).progress;
  check('после перезапуска рекорд на месте', prog2.bestQuick === prog.bestQuick);
  const menuBest = await page.textContent('#menuBest');
  log('меню:', menuBest.trim());

  // ---------- 12. переход в меню и обратно ----------
  await page.evaluate(() => window.__game.startCampaign(5));
  await sleep(1500);
  s = await st(page);
  check('препарат 5 — два штамма', s.level === 5 && s.strains.length === 3);
  await page.click('#btnPause');
  await sleep(300);
  await page.click('#pMenu');
  s = await waitGame(page, (x) => x.screen === 'menu', 3000, 100);
  check('из паузы — в меню', !!s);
  await page.evaluate(() => window.__game.forceLose());
  await sleep(500);
  check('forceLose в меню ничего не ломает', (await st(page)).screen === 'menu');

  check('нет сетевых запросов', requests.length === 0, requests.slice(0, 3).join(', '));
  check('нет ошибок в консоли', errors.length === 0, errors.slice(0, 3).join(' | '));
  await ctx.close();

  // ---------- 13. ландшафт ----------
  {
    const L = await newPage(browser, { width: 844, height: 390 });
    await L.page.evaluate(() => window.__game.startQuick({ seed: 99, enemies: 2, difficulty: 'easy' }));
    await sleep(2500);
    const ls = await st(L.page);
    const dims = await L.page.evaluate(() => { const c = document.getElementById('gl'); return { w: c.clientWidth, h: c.clientHeight, hud: getComputedStyle(document.getElementById('hud')).opacity }; });
    const inside = ls.cells.every((c) => c.sx > 0 && c.sx < 844 && c.sy > 40 && c.sy < 390);
    check('ландшафт 844×390: канвас на весь экран, клетки в кадре', dims.w === 844 && dims.h === 390 && inside, JSON.stringify(dims));
    await L.page.screenshot({ path: path.join(SHOTS, 'landscape.png') });
    check('ландшафт: нет ошибок', L.errors.length === 0, L.errors.slice(0, 2).join(' | '));
    await L.ctx.close();
  }

  // ---------- 14. без localStorage ----------
  {
    const N = await newPage(browser, { width: 390, height: 844 }, { noStorage: true });
    await N.page.evaluate(() => window.__game.startQuick({ seed: 5, enemies: 1, difficulty: 'easy' }));
    await sleep(1500);
    await N.page.evaluate(() => { window.__game.forceWin(); });
    const ok = await waitGame(N.page, (x) => x.screen === 'journal', 8000);
    check('игра работает без localStorage', !!ok && N.errors.length === 0, N.errors.slice(0, 2).join(' | '));
    await N.ctx.close();
  }

  // ---------- 15. Canvas-фоллбэк ----------
  {
    const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const p2 = await ctx2.newPage();
    const e2 = [];
    p2.on('pageerror', (e) => e2.push(e.message));
    p2.on('console', (m) => { if (m.type() === 'error') e2.push(m.text()); });
    await p2.goto(FILE + '?canvas');
    await p2.waitForFunction(() => window.__game && window.__game.state.screen === 'menu');
    await p2.evaluate(() => window.__game.startQuick({ seed: 2024, enemies: 2, difficulty: 'easy', fog: true }));
    await sleep(3000);
    const r = await p2.evaluate(() => window.__game.state.renderer);
    await p2.screenshot({ path: path.join(SHOTS, 'canvas-fallback.png') });
    check('Canvas-фоллбэк работает', r === 'canvas' && e2.length === 0, e2.slice(0, 2).join(' | '));
    await ctx2.close();
  }

  await browser.close();
  console.log(`\n  FPS в бою (headless): ${fps.toFixed(1)}`);
  check('FPS в headless ≥ 20', fps >= 20, fps.toFixed(1));
  console.log(`\n  время теста: ${((Date.now() - t0) / 1000).toFixed(0)} с; скриншоты: ${fs.readdirSync(SHOTS).filter((f) => f.endsWith('.png')).join(', ')}`);
  if (fails.length) { console.log(`\nПРОВАЛ: ${fails.length}\n - ${fails.join('\n - ')}`); process.exit(1); }
  console.log('\nВСЁ ОК');
})().catch((e) => { console.error(e); process.exit(2); });
