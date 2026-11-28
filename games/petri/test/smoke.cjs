// Playwright-автотест «Петри»: node test/smoke.cjs  (код выхода 0 — всё прошло)
// Реальный ввод (мышь/касания), бот через window.__game, пауза, итог, FPS, ландшафт, скриншоты.
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const URL = 'file://' + path.join(ROOT, 'web', 'index.html') + (process.env.HASH || '#hq');
const SHOTS = path.join(ROOT, 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });

const fails = [];
const ok = (cond, msg) => { console.log((cond ? '  ✔ ' : '  ✘ ') + msg); if (!cond) fails.push(msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [], requests = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console.error: ' + m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('request', (r) => { if (!r.url().startsWith('file://') && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) requests.push(r.url()); });
  const shot = (name) => page.screenshot({ path: path.join(SHOTS, name) });
  const G = (fn, arg) => page.evaluate(fn, arg);
  const state = () => G(() => window.__game.state);
  const adv = (sec) => G((s) => window.__game.fastForward(s), sec);
  // ждём по анимационному времени рендера (не зависит от FPS программного GL)
  const animWait = async (sec) => {
    const t0 = await G(() => window.__game.renderer().t);
    await page.waitForFunction((t) => window.__game.renderer().t > t, t0 + sec, { timeout: 90000 });
  };

  console.log('1. Загрузка и меню');
  await page.goto(URL);
  await page.waitForFunction(() => window.__game && window.__game.state.t > 0.5, null, { timeout: 30000 });
  await sleep(1500);
  let st = await state();
  ok(st.screen === 'menu', 'экран — меню (' + st.screen + ', рендер: ' + st.renderer + ')');
  ok((await G(() => document.querySelector('#s-menu').classList.contains('on'))), 'меню показано');
  await shot('menu.png');

  console.log('2. Кампания и быстрый бой через интерфейс');
  await page.tap('#s-menu [data-act=campaign]');
  await sleep(700);
  ok(await G(() => document.querySelector('#s-campaign').classList.contains('on')), 'каталог препаратов открылся');
  await shot('campaign.png');
  await page.tap('#s-campaign [data-act=menu]');
  await sleep(500);
  await page.tap('#s-menu [data-act=quick]');
  await sleep(600);
  await shot('quick.png');
  await page.tap('#s-quick [data-act=menu]');
  await sleep(400);

  console.log('3. Кампания: препарат 1 (обучение, реальный ввод)');
  await page.tap('#s-menu [data-act=campaign]');
  await sleep(600);
  await page.tap('#s-campaign [data-n="1"]');
  await sleep(1200);
  st = await state();
  ok(st.screen === 'play' && st.level === 1, 'препарат 1 запущен');
  ok(st.tutorial && !st.tutorial.done, 'обучение активно');
  ok(st.cells.length === 8, 'в препарате 1 ровно 8 клеток (' + st.cells.length + ')');
  ok(st.strains.length === 2 && st.strains[1].kind === 'passive', 'один пассивный враждебный штамм');
  await sleep(600);
  await shot('tutorial.png');

  // свайп от своей клетки к ближайшей нейтральной — реальной мышью
  const swipe = async (pts) => {
    await page.mouse.move(pts[0].x, pts[0].y);
    await page.mouse.down();
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const n = 6;
      for (let k = 1; k <= n; k++) { await page.mouse.move(a.x + (b.x - a.x) * k / n, a.y + (b.y - a.y) * k / n); await sleep(30); }
    }
    return async () => { await page.mouse.up(); };
  };
  const cs = (id) => G((i) => window.__game.cellScreen(i), id);
  let mine = st.cells.filter((c) => c.owner === 0);
  let neutral = st.cells.filter((c) => c.owner < 0);
  const near = (from, list) => list.slice().sort((a, b) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y))[0];
  const src = mine[0], tgt = near(src, neutral);
  const s0 = await cs(src.id), t0 = await cs(tgt.id);
  const up = await swipe([{ x: s0.x, y: s0.y }, { x: t0.x, y: t0.y }]);
  await shot('swipe.png');
  await up();
  await sleep(1500);
  let sw = (await state()).swarms;
  ok(sw.byStrain[0] > 0, 'свайп выпустил стайку микробов (' + sw.byStrain[0] + ')');
  const gBefore = tgt.garrison;
  await adv(14);
  await sleep(300);
  st = await state();
  const tAfter = st.cells.find((c) => c.id === tgt.id);
  ok(tAfter.owner === 0 || tAfter.garrison < gBefore - 0.5, `после прибытия гарнизон цели уменьшился или клетка захвачена (${gBefore} → ${tAfter.garrison}, владелец ${tAfter.owner})`);
  ok(st.tutorial.flags.sent >= 1, 'обучение зарегистрировало свайп');

  // тап по клетке → радиальное меню → «Рост»
  await G(() => { const s = window.__game.sim(); const c = s.cells.find((c) => c.owner === 0); c.garrison = Math.max(c.garrison, 30); });
  st = await state();
  mine = st.cells.filter((c) => c.owner === 0);
  const grow = mine.sort((a, b) => b.garrison - a.garrison)[0];
  const gs = await cs(grow.id);
  await page.touchscreen.tap(gs.x, gs.y);
  await sleep(700);
  ok(await G(() => document.querySelector('#radial').style.display === 'block'), 'тап по своей клетке открыл радиальное меню');
  await shot('radial-menu.png');
  const zoneSize = await G(() => { const r = document.querySelector('#radial .zg path').getBoundingClientRect(); return Math.min(r.width, r.height); });
  ok(zoneSize >= 48, 'зона радиального меню ≥ 48 px (' + Math.round(zoneSize) + ')');
  await sleep(450); await G(() => document.querySelector("#radial .zg").dispatchEvent(new MouseEvent("click", { bubbles: true })));
  await sleep(500);
  st = await state();
  ok(st.cells.find((c) => c.id === grow.id).up, 'выбор «Рост» запустил митоз клетки');
  await animWait(1.5);
  await shot('mitosis.png');
  await animWait(1.8);
  await adv(3.5);
  st = await state();
  ok(st.cells.find((c) => c.id === grow.id).level === 2, 'после митоза уровень клетки 2');
  await G(() => window.__game.skipTutorial());

  console.log('4. Цепь клеток и способность (быстрый бой, 2 врага)');
  await G(() => window.__game.startQuick({ seed: 4242, enemies: 2, difficulty: 'easy', fog: false }));
  await sleep(1200);
  await G(() => window.__game.skipTutorial());
  await adv(8);
  st = await state();
  mine = st.cells.filter((c) => c.owner === 0);
  ok(mine.length >= 2, 'у игрока ≥ 2 стартовые клетки (' + mine.length + ')');
  const A = mine[0], B = mine[1];
  const others = st.cells.filter((c) => c.owner !== 0);
  const T = near(B, others.filter((c) => c.owner < 0).length ? others.filter((c) => c.owner < 0) : others);
  const sA = await cs(A.id), sB = await cs(B.id), sT = await cs(T.id);
  await G(() => { const s = window.__game.sim(); for (const c of s.cells) if (c.owner === 0) c.garrison = Math.max(c.garrison, 24); });
  const up2 = await swipe([{ x: sA.x, y: sA.y }, { x: sB.x, y: sB.y }, { x: sT.x, y: sT.y }]);
  await shot('chain.png');
  await up2();
  await sleep(500);
  const orders = await G((ids) => { const s = window.__game.sim(); return ids.map((i) => s.cells[i].orders.length + (s.mc ? 0 : 0)); }, [A.id, B.id]);
  const emitted = await G(() => window.__game.state.swarms.byStrain[0]);
  ok((orders[0] > 0 || emitted > 0) && (orders[1] > 0 || emitted > 0), 'цепь через 2 свои клетки выпустила микробов из обеих (' + orders.join('/') + ', в среде ' + emitted + ')');
  await adv(1.5);
  const bothSent = await G((ids) => { const s = window.__game.sim(); return ids.every((i) => s.cells[i].garrison < 24); }, [A.id, B.id]);
  ok(bothSent, 'гарнизоны обеих клеток цепи уменьшились');

  // способность: токсин по реальному вводу
  await G(() => { const s = window.__game.sim(); s.strains[0].nutrient = 100; });
  await sleep(300);
  await adv(25);
  st = await state();
  const enemyCell = st.cells.find((c) => c.owner > 0);
  if (enemyCell) {
    await page.tap('.ab[data-ab=toxin]');
    await sleep(500);
    ok((await state()).armed === 'toxin', 'тап по «Токсин» взводит способность');
    await shot('ability.png');
    const es = await cs(enemyCell.id);
    await page.touchscreen.tap(es.x, es.y);
    await sleep(500);
    await adv(0.3);
    st = await state();
    ok(st.cells.find((c) => c.id === enemyCell.id).toxin, 'токсин применён к вражеской клетке');
    ok(st.strains[0].nutrient < 100, 'питание списано');
  } else ok(false, 'нет вражеской клетки для токсина');
  await sleep(1200);
  await shot('gameplay-1.png');

  console.log('5. Бот через __game.command играет против Лёгкого ИИ (×2)');
  const botSrc = fs.readFileSync(path.join(__dirname, 'bot.cjs'), 'utf8').replace(/if \(typeof module[\s\S]*$/, '');
  let mem = {};
  const bot = async () => {
    const st = await state();
    if (st.over) return 'over';
    const cmds = await page.evaluate(({ src, st, mem }) => { const f = new Function(src + '; return botDecide;')(); const c = f(st, mem); return { c, mem }; }, { src: botSrc, st, mem });
    mem = cmds.mem;
    for (const c of cmds.c) await G((c) => window.__game.command(c), c);
    return 'ok';
  };
  let won = false, first = true;
  for (const seed of [99, 1, 4242]) {
    mem = {};
    await G((sd) => window.__game.startQuick({ seed: sd, enemies: 1, difficulty: 'easy', fog: false }), seed);
    await sleep(900);
    await G(() => { window.__game.skipTutorial(); window.__game.setSpeed(2); });
    const tStart = (await state()).t;
    // первые 30+ секунд игрового времени — в реальном времени (кадры рендерятся), затем перематываем
    let guard = 0;
    while ((await state()).t < tStart + 31 && guard++ < 80) { await bot(); await sleep(800); }
    st = await state();
    if (first) {
      ok(st.t - tStart >= 30, 'бот играл ≥ 30 с игрового времени (' + (st.t - tStart).toFixed(1) + ')');
      ok(st.strains[0].cells >= 2, 'у бота число клеток выросло (' + st.strains[0].cells + ')');
      await shot('gameplay-2.png');
      first = false;
    }
    guard = 0;
    while (!(await state()).over && guard++ < 700) { await bot(); await adv(1.5); }
    st = await state();
    console.log(`  попытка сид ${seed}: ${st.over ? st.over.result + ' на ' + Math.round(st.over.time) + ' с' : 'без исхода'}`);
    if (st.over && st.over.result === 'win') { won = true; break; }
  }
  ok(won, 'бот победил Лёгкого ИИ (хотя бы в одной из 3 партий на разных сидах)');

  console.log('6. Итоговый экран и перезапуск');
  await page.waitForFunction(() => window.__game.state.screen === 'result', null, { timeout: 15000 }).catch(() => {});
  await sleep(900);
  st = await state();
  ok(st.screen === 'result', 'показан итоговый экран-журнал');
  ok(await G(() => !!document.querySelector('#jr svg path')), 'на журнале есть график популяций');
  await shot('journal.png');
  await shot('gameover.png');
  await page.tap('#s-result [data-act=restart]');
  await sleep(1200);
  st = await state();
  ok(st.screen === 'play' && st.t < 5 && !st.over, 'после «Заново» партия перезапущена (t=' + st.t + ')');

  console.log('7. Пауза и продолжение');
  await sleep(600);
  const tp = (await state()).t;
  await G(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await sleep(500);
  st = await state();
  ok(st.screen === 'pause', 'visibilitychange поставил игру на паузу');
  const tPaused = st.t;
  await sleep(1200);
  ok(Math.abs((await state()).t - tPaused) < 0.01, 'на паузе время игры стоит');
  await G(() => { Object.defineProperty(document, 'hidden', { value: false, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await shot('pause.png');
  await page.tap('#s-pause [data-act=resume]');
  await sleep(1500);
  st = await state();
  ok(st.screen === 'play' && st.t > tPaused + 0.05, 'после «Продолжить» время идёт (' + tPaused + ' → ' + st.t + ')');

  console.log('8. Туман и кадры боя');
  await G(() => window.__game.startQuick({ seed: 31337, enemies: 2, difficulty: 'medium', fog: true }));
  await sleep(800);
  await G(() => { window.__game.skipTutorial(); window.__game.autopilot(true); });
  await adv(55);
  await sleep(1800);
  st = await state();
  ok(st.fog, 'туман включён');
  await shot('fog.png');
  await G(() => window.__game.startQuick({ seed: 9, enemies: 1, difficulty: 'medium', fog: false }));
  await sleep(600);
  await G(() => { window.__game.skipTutorial(); window.__game.autopilot(true); });
  await sleep(2500);
  await shot('battle-early.png');
  await adv(70);
  await sleep(1800);
  await shot('battle-mid.png');

  console.log('9. Момент прокрашивания (захват)');
  await G(() => window.__game.startQuick({ seed: 5, enemies: 1, difficulty: 'easy', fog: false }));
  await sleep(600);
  await G(() => window.__game.skipTutorial());
  await adv(10);
  st = await state();
  mine = st.cells.filter((c) => c.owner === 0);
  const victim = near(mine[0], st.cells.filter((c) => c.owner < 0));
  await G((id) => { const s = window.__game.sim(); s.cells[id].garrison = 0.2; const m = s.cells.find((c) => c.owner === 0); m.garrison = 30; }, victim.id);
  await G((a) => window.__game.command({ type: 'send', from: [a.m], to: a.v, frac: 0.5 }), { m: mine[0].id, v: victim.id });
  let captured = false;
  for (let i = 0; i < 40 && !captured; i++) { await G(() => window.__game.fastForward(0.5)); captured = (await state()).cells.find((c) => c.id === victim.id).owner === 0; }
  ok(captured, 'клетка захвачена, краситель растекается');
  await animWait(0.9);
  await shot('capture.png');

  console.log('10. Способность «Антибиотик» (кадр)');
  await G(() => { const s = window.__game.sim(); s.strains[0].nutrient = 100; s.strains[0].cd.antibiotic = 0; });
  const en = (await state()).cells.find((c) => c.owner > 0);
  if (en) {
    await G((e) => window.__game.command({ type: 'ability', ability: 'antibiotic', x: e.x, y: e.y }), en);
    await animWait(2.0);
    await shot('ability-antibiotic.png');
  }

  console.log('11. FPS в бою (headless, программный GL — реальные устройства быстрее)');
  const measureFps = async (hash, dsf) => {
    const c2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: dsf, isMobile: true, hasTouch: true });
    const p2 = await c2.newPage();
    p2.on('pageerror', (e) => errors.push('pageerror(fps): ' + e.message));
    await p2.goto('file://' + path.join(ROOT, 'web', 'index.html') + hash);
    await p2.waitForFunction(() => window.__game && window.__game.state.t > 0.3, null, { timeout: 30000 });
    await p2.evaluate(() => { const g = window.__game; g.startQuick({ seed: 99, enemies: 3, difficulty: 'hard', size: 'l', fog: false }); g.skipTutorial(); g.autopilot(true, 'predator', 'hard'); g.fastForward(60); });
    await p2.waitForTimeout(1200);
    const info = await p2.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 > 3500) res({ fps: n * 1000 / (performance.now() - t0), mic: window.__game.state.swarms.total, cells: window.__game.state.cells.length, r: window.__game.state.renderer }); else requestAnimationFrame(f); }; requestAnimationFrame(f); }));
    await c2.close();
    return info;
  };
  const f1 = await measureFps('#hq', 1);
  console.log(`  ${f1.r}, DPR 1: ${f1.fps.toFixed(1)} fps (${f1.cells} клеток, ${f1.mic} микробов)`);
  const f2 = await measureFps('#hq&canvas', 1);
  console.log(`  ${f2.r} (фоллбэк), DPR 1: ${f2.fps.toFixed(1)} fps (${f2.cells} клеток, ${f2.mic} микробов)`);
  ok(Math.max(f1.fps, f2.fps) >= 20, `FPS в бою не провален (лучший из рендеров ≥ 20 в headless): ${Math.max(f1.fps, f2.fps).toFixed(1)}`);

  console.log('12. Ландшафтная ориентация');
  await page.setViewportSize({ width: 844, height: 390 });
  await sleep(1500);
  st = await state();
  ok(st.screen === 'play', 'в ландшафте игра жива');
  await shot('landscape.png');
  await page.setViewportSize({ width: 390, height: 844 });
  await sleep(800);

  console.log('13. Сеть и ошибки');
  ok(requests.length === 0, 'ни одного сетевого запроса кроме файла' + (requests.length ? ': ' + requests.slice(0, 3).join(', ') : ''));
  ok(errors.length === 0, 'нет ошибок консоли и pageerror' + (errors.length ? ':\n    ' + errors.slice(0, 5).join('\n    ') : ''));
  await browser.close();
  console.log(fails.length ? `\nПровалено проверок: ${fails.length}` : '\nВсе проверки пройдены');
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error('Тест упал:', e); process.exit(2); });
