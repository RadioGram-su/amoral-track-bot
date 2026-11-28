// Автотест (Playwright, Chromium из окружения). node test/smoke.cjs → код 0 при успехе.
// Открывает web/index.html через file://, эмулирует телефон 390×844, играет реальным вводом и ботом.
const { chromium } = require('playwright');
const path = require('path');

const FILE = 'file://' + path.resolve(__dirname, '../web/index.html');
const SHOTS = path.resolve(__dirname, '../screenshots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const failures = [];
const ok = (cond, msg) => {
  console.log(`  ${cond ? '[ok]  ' : '[FAIL]'} ${msg}`);
  if (!cond) failures.push(msg);
};

// Бот: каждые 0.5 с отправляет из своих клеток (гарнизон ≥ 8) к ближайшей чужой клетке.
async function botTick(page) {
  return page.evaluate(() => {
    const g = window.__game;
    const cells = g.cells();
    const own = cells.filter((c) => c.owner === 0 && c.garrison >= 8);
    const foes = cells.filter((c) => c.owner !== 0);
    let n = 0;
    for (const c of own) {
      if (foes.length === 0) break;
      let best = null;
      let bd = Infinity;
      for (const f of foes) {
        const d = Math.hypot(f.x - c.x, f.y - c.y);
        if (d < bd) {
          bd = d;
          best = f;
        }
      }
      const v = g.command({ type: 'send', s: 0, from: [c.id], to: best.id, share: 0.8 });
      if (v.ok) n++;
    }
    return n;
  });
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  const requests = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') errors.push(`console.${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('request', (r) => requests.push(r.url()));

  console.log('Петри — автотест');
  await page.goto(FILE);
  await sleep(1200);

  // 1. Титул и меню.
  ok(await page.evaluate(() => window.__game.screen === 'title'), 'стартовый экран — титул');
  await page.screenshot({ path: SHOTS + '/title.png' });
  await page.click('.titlehit');
  await sleep(300);
  ok(await page.evaluate(() => window.__game.screen === 'menu'), 'тап → главное меню');
  await page.screenshot({ path: SHOTS + '/menu.png' });

  // 2. Кампания: препарат 1, обучение.
  await page.click('[data-act="goCampaign"]');
  await sleep(250);
  await page.screenshot({ path: SHOTS + '/campaign.png' });
  await page.click('.prep[data-n="1"]');
  await sleep(600);
  let info = await page.evaluate(() => window.__game.info());
  ok(info && info.kind === 'campaign' && info.mode === 'game', 'препарат 1 запущен');
  ok(await page.evaluate(() => !!document.querySelector('.tut:not(.hidden) .tip')), 'обучение: подсказка по месту показана');

  // 3. Реальный ввод: свайп от своей клетки к нейтральной.
  const st0 = await page.evaluate(() => window.__game.info());
  const cells = await page.evaluate(() => window.__game.cells());
  const own = cells.filter((c) => c.owner === 0).sort((a, b) => b.garrison - a.garrison)[0];
  const neutral = cells.filter((c) => c.owner === -1).sort((a, b) => Math.hypot(a.x - own.x, a.y - own.y) - Math.hypot(b.x - own.x, b.y - own.y))[0];
  const pA = await page.evaluate((id) => window.__game.screenOf(id), own.id);
  const pB = await page.evaluate((id) => window.__game.screenOf(id), neutral.id);
  await page.mouse.move(pA.x, pA.y);
  await page.mouse.down();
  for (let i = 1; i <= 16; i++) {
    await page.mouse.move(pA.x + ((pB.x - pA.x) * i) / 16, pA.y + ((pB.y - pA.y) * i) / 16);
    await sleep(16);
  }
  await page.mouse.up();
  await sleep(120);
  const st1 = await page.evaluate(() => window.__game.info());
  ok(st1.sent[0] > st0.sent[0], 'свайп от своей клетки к нейтральной: стайка выпущена');
  const sentN = st1.sent[0] - st0.sent[0];
  await sleep(4000);
  const afterFlight = await page.evaluate((id) => window.__game.cells().find((c) => c.id === id), neutral.id);
  ok(afterFlight.owner === 0 || afterFlight.garrison < neutral.garrison, `стайка доплыла: цель изменилась (${sentN} микробов в пути)`);

  // 4. Тап по своей клетке → радиальное меню → «Рост».
  const tapOwn = await page.evaluate(() => {
    const c = window.__game.cells().filter((x) => x.owner === 0).sort((a, b) => b.garrison - a.garrison)[0];
    return c;
  });
  const pT = await page.evaluate((id) => window.__game.screenOf(id), tapOwn.id);
  await page.mouse.click(pT.x, pT.y);
  await sleep(250);
  ok(await page.evaluate(() => !!document.querySelector('.radial:not(.hidden) .ri')), 'тап по своей клетке открыл радиальное меню');
  await page.screenshot({ path: SHOTS + '/radial-menu.png' });
  // Ждём, пока гарнизон наберёт 20 (×2 ускорение).
  await page.evaluate(() => window.__game.setSpeed(2));
  await page.waitForFunction((id) => {
    const c = window.__game.cells().find((x) => x.id === id);
    return c && c.owner === 0 && c.garrison >= 20;
  }, tapOwn.id, { timeout: 40000 }).catch(() => {});
  const lvlBefore = (await page.evaluate((id) => window.__game.cells().find((x) => x.id === id), tapOwn.id)).level;
  await page.evaluate(() => {
    const cell = document.querySelector('.radial .ri[data-item="grow"]');
    if (cell) cell.click();
  });
  await sleep(200);
  const lvlAfter = (await page.evaluate((id) => window.__game.cells().find((x) => x.id === id), tapOwn.id)).level;
  ok(lvlAfter > lvlBefore || lvlBefore >= 2, `«Рост» поднял уровень клетки (${lvlBefore} → ${lvlAfter})`);

  // 5. Цепь: через две свои клетки на цель (отдельный матч, быстрый бой).
  await page.evaluate(() => window.__game.startQuick({ seed: 42, enemies: 1, difficulty: 'easy', size: 12 }));
  await sleep(500);
  const cc = await page.evaluate(() => window.__game.cells());
  const mine = cc.filter((c) => c.owner === 0);
  const foe = cc.filter((c) => c.owner !== 0).sort((a, b) => Math.hypot(a.x - mine[0].x, a.y - mine[0].y) - Math.hypot(b.x - mine[0].x, b.y - mine[0].y))[0];
  const chainStart = await page.evaluate(() => window.__game.info());
  if (mine.length >= 2) {
    const a = await page.evaluate((id) => window.__game.screenOf(id), mine[0].id);
    const b = await page.evaluate((id) => window.__game.screenOf(id), mine[1].id);
    const f = await page.evaluate((id) => window.__game.screenOf(id), foe.id);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    for (let i = 1; i <= 14; i++) {
      await page.mouse.move(a.x + ((b.x - a.x) * i) / 14, a.y + ((b.y - a.y) * i) / 14);
      await sleep(12);
    }
    for (let i = 1; i <= 14; i++) {
      await page.mouse.move(b.x + ((f.x - b.x) * i) / 14, b.y + ((f.y - b.y) * i) / 14);
      await sleep(12);
    }
    await page.screenshot({ path: SHOTS + '/chain-preview.png' });
    await page.mouse.up();
    await sleep(150);
    const chainEnd = await page.evaluate(() => window.__game.info());
    ok(chainEnd.sent[0] > chainStart.sent[0] + 1, 'цепь через 2 свои клетки: выпущены обе стайки');
  } else {
    ok(false, 'цепь: у игрока нет двух клеток на старте');
  }

  // 6. Способность: питательная капля на свою клетку (когда хватит питания).
  await page.waitForFunction(() => window.__game.info().nutrition[0] >= 30, null, { timeout: 60000 }).catch(() => {});
  const nut = await page.evaluate(() => window.__game.info().nutrition[0]);
  if (nut >= 30) {
    await page.click('.ab[data-ability="nutrient"]');
    await sleep(150);
    const target = (await page.evaluate(() => window.__game.cells().filter((c) => c.owner === 0)))[0];
    const pN = await page.evaluate((id) => window.__game.screenOf(id), target.id);
    await page.screenshot({ path: SHOTS + '/ability.png' });
    await page.mouse.click(pN.x, pN.y);
    await sleep(200);
    const after = await page.evaluate(() => window.__game.info().nutrition[0]);
    ok(after < nut, `способность применена: питание ${nut} → ${after}`);
  } else {
    ok(false, `способность: не набралось питание (${nut})`);
  }

  // 7. Туман: отдельный матч с включённым туманом, скриншот.
  await page.evaluate(() => window.__game.startQuick({ seed: 7, enemies: 2, difficulty: 'medium', fog: true, size: 18 }));
  await sleep(9000);
  await page.screenshot({ path: SHOTS + '/fog.png' });

  // 8. Бой ботом против Лёгкого на ×2 до победы + экран итога.
  await page.evaluate(() => window.__game.startQuick({ seed: 11, enemies: 1, difficulty: 'easy', fog: false, size: 12 }));
  await page.evaluate(() => window.__game.setSpeed(2));
  await sleep(300);
  await page.screenshot({ path: SHOTS + '/battle-early.png' });
  let captured = false;
  let mid = false;
  const deadline = Date.now() + 240000;
  let lastCap = 0;
  while (Date.now() < deadline) {
    await botTick(page);
    await sleep(500);
    const i = await page.evaluate(() => window.__game.info());
    if (!mid && i.t > 40) {
      await page.screenshot({ path: SHOTS + '/battle-mid.png' });
      mid = true;
    }
    if (i.captures > lastCap && !captured) {
      await page.screenshot({ path: SHOTS + '/capture.png' });
      captured = true;
    }
    lastCap = i.captures;
    if (i.over) break;
  }
  const endInfo = await page.evaluate(() => window.__game.info());
  ok(endInfo.over && endInfo.result && endInfo.result.win, `бот побеждает Лёгкого ИИ (исход: ${endInfo.result ? endInfo.result.reason : '—'}, t=${endInfo.t.toFixed(0)} с)`);
  await page.waitForSelector('.journal', { timeout: 10000 }).catch(() => {});
  await sleep(400);
  ok(await page.evaluate(() => !!document.querySelector('.journal')), 'экран итога (журнал) появился');
  await page.screenshot({ path: SHOTS + '/gameover.png' });
  const chart = await page.$('#jChart');
  if (chart) await chart.screenshot({ path: SHOTS + '/journal.png' });

  // 9. Заново: перезапуск матча.
  await page.click('[data-act="restart"]');
  await sleep(400);
  const re = await page.evaluate(() => window.__game.info());
  ok(re.mode === 'game' && re.t < 5 && !re.over, 'кнопка «Заново» перезапускает матч');

  // 10. Пауза: вручную и через visibilitychange; продолжение кнопкой.
  await page.evaluate(() => window.__game.pause());
  await sleep(200);
  const tPaused = (await page.evaluate(() => window.__game.info())).t;
  await sleep(600);
  const tPaused2 = (await page.evaluate(() => window.__game.info())).t;
  ok(tPaused === tPaused2 && (await page.evaluate(() => window.__game.screen)) === 'pause', 'пауза: время не идёт');
  await page.click('[data-act="resume"]');
  await sleep(400);
  const tRes = (await page.evaluate(() => window.__game.info())).t;
  ok(tRes > tPaused2 && (await page.evaluate(() => window.__game.screen)) === 'game', 'продолжение после паузы');
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await sleep(200);
  ok((await page.evaluate(() => window.__game.screen)) === 'pause', 'скрытие вкладки ставит на паузу');
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
  });
  await page.click('[data-act="resume"]');
  await sleep(200);

  // 11. FPS (requestAnimationFrame) и сеть.
  const fps = await page.evaluate(() => new Promise((res) => {
    let n = 0;
    const t0 = performance.now();
    const f = () => {
      n++;
      if (performance.now() - t0 < 3000) requestAnimationFrame(f);
      else res(n / ((performance.now() - t0) / 1000));
    };
    requestAnimationFrame(f);
  }));
  console.log(`  [info] средний FPS (rAF, headless): ${fps.toFixed(1)}`);
  ok(fps >= 20, `FPS не ниже 20 в headless (${fps.toFixed(1)})`);
  const external = requests.filter((u) => !u.startsWith('file://') && !u.startsWith('data:') && !u.startsWith('blob:'));
  ok(external.length === 0, `нет сетевых запросов кроме файла (${external.length})`);

  // 12. Ландшафт 844×390: ничего не ломается.
  await page.setViewportSize({ width: 844, height: 390 });
  await sleep(400);
  await page.evaluate(() => window.__game.startQuick({ seed: 5, enemies: 2, difficulty: 'easy', fog: false, size: 18 }));
  await sleep(3000);
  await page.screenshot({ path: SHOTS + '/landscape.png' });
  ok((await page.evaluate(() => window.__game.screen)) === 'game', 'ландшафт 844×390: игра работает');

  // Ошибки консоли: любая ошибка = провал.
  ok(errors.length === 0, `нет ошибок консоли и исключений (${errors.length})${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  await browser.close();
  if (failures.length) {
    console.log(`\nНЕ ПРОЙДЕНО (${failures.length}): ${failures.join('; ')}`);
    process.exit(1);
  }
  console.log('\nВсе проверки автотеста пройдены.');
})().catch((e) => {
  console.error('ОШИБКА АВТОТЕСТА:', e);
  process.exit(1);
});
