// Симуляции баланса (headless, без рендера). Импортирует src/core напрямую.
// node test/sim.mjs — печатает таблицу и завершается кодом 1, если проверка не прошла.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const MAX_SEC = 1200;        // «ни один матч без исхода за 20 минут»
// SIM_QUICK=1 — меньше матчей для быстрой итерации; полный режим — по ТЗ.
const Q = process.env.SIM_QUICK === '1';
const N = (full, quick) => (Q ? quick : full);
const CHARS = ['predator', 'colonizer', 'scavenger'];

// ---------- Работа в воркере: прогон списка заданий ----------
async function workerMain(jobs) {
  const { createMatch, step, checksum } = await import('../src/core/match.js');
  const { campaignConfig, quickConfig } = await import('../src/core/campaign.js');
  const out = [];
  for (const job of jobs) {
    let cfg;
    if (job.kind === 'campaign') {
      cfg = campaignConfig(job.level, { human: false, playerDiff: 'medium', seed: job.seed });
    } else {
      cfg = quickConfig({ seed: job.seed, enemies: 1, size: job.cells, fog: job.fog });
      cfg.strains = job.strains.map((s) => ({ character: s.character, diff: s.diff }));
      cfg.cells = job.cells;
      cfg.fog = job.fog;
      cfg.seed = job.seed;
    }
    cfg.strains.forEach((s) => (s.human = false));
    const st = createMatch(cfg);
    let maxMicro = 0;
    let n = 0;
    const t0 = performance.now();
    while (!st.over && n < MAX_SEC * 60) {
      step(st);
      n++;
      if (st.microbes.length > maxMicro) maxMicro = st.microbes.length;
    }
    const ms = performance.now() - t0;
    out.push({
      id: job.id,
      winner: st.result ? st.result.winner : null,
      reason: st.result ? st.result.reason : 'unfinished',
      t: st.t,
      steps: n,
      ms,
      maxMicro,
      chk: checksum(st),
      lostStart: st.lostStart,
      cellsAtEnd: st.cellCount.slice(),
      hardSlot: job.hardSlot,
    });
  }
  return out;
}

// Раздача заданий пулу воркеров.
function runAll(jobs) {
  const N = Math.max(1, Math.min(os.cpus().length, 6));
  const chunks = Array.from({ length: N }, () => []);
  jobs.forEach((j, i) => chunks[i % N].push(j));
  return Promise.all(
    chunks.filter((c) => c.length).map(
      (chunk) =>
        new Promise((resolve, reject) => {
          const w = new Worker(SELF, { workerData: { jobs: chunk } });
          w.on('message', resolve);
          w.on('error', reject);
          w.on('exit', (code) => code !== 0 && reject(new Error('worker exit ' + code)));
        }),
    ),
  ).then((parts) => parts.flat());
}

// ---------- Задания ----------
function rnd(seedStr) {
  let a = 0;
  for (const ch of seedStr) a = (Math.imul(a, 31) + ch.charCodeAt(0)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function balancePool(count) {
  const jobs = [];
  const r = rnd('pool');
  const diffs = ['easy', 'medium', 'hard'];
  for (let i = 0; i < count; i++) {
    const n = 2 + Math.floor(r() * 3);          // 2–4 штамма
    const cells = 12 + Math.floor(r() * 13);    // 12–24 клетки
    const strains = [];
    for (let s = 0; s < n; s++) {
      strains.push({ character: CHARS[Math.floor(r() * 3)], diff: diffs[Math.floor(r() * 3)] });
    }
    jobs.push({ kind: 'quick', id: 'pool' + i, seed: 'pool-' + i, cells, fog: r() < 0.5, strains });
  }
  return jobs;
}

// 1×1 одинаковой сложности: все пары характеров, стороны чередуются.
function oneVsOne(diff, seeds) {
  const jobs = [];
  for (const a of CHARS) for (const b of CHARS) {
    for (let k = 0; k < seeds; k++) {
      for (const swap of [false, true]) {
        const s1 = { character: swap ? b : a, diff };
        const s2 = { character: swap ? a : b, diff };
        jobs.push({ kind: 'quick', id: `1v1-${a}-${b}-${k}-${swap ? 1 : 0}`, seed: `1v1-${a}-${b}-${k}`, cells: 14, fog: false, strains: [s1, s2], pair: [a, b], swap });
      }
    }
  }
  return jobs;
}

// Симметричные матчи: все штаммы одинаковы (характер и сложность) — эффект слота без характеров.
function symmetricJobs(count) {
  const jobs = [];
  const r = rnd('sym');
  for (let i = 0; i < count; i++) {
    const n = 2 + Math.floor(r() * 3);
    const c = CHARS[Math.floor(r() * 3)];
    const strains = Array.from({ length: n }, () => ({ character: c, diff: 'medium' }));
    jobs.push({ kind: 'quick', id: 'sym' + i, seed: 'sym-' + i, cells: 12 + Math.floor(r() * 13), fog: r() < 0.5, strains });
  }
  return jobs;
}

// Сложный против Лёгкого (случайные характеры).
function hardVsEasy(count) {
  const jobs = [];
  const r = rnd('hve');
  for (let k = 0; k < count; k++) {
    const a = CHARS[Math.floor(r() * 3)];
    const b = CHARS[Math.floor(r() * 3)];
    const swap = k % 2 === 1;
    const hard = { character: a, diff: 'hard' };
    const easy = { character: b, diff: 'easy' };
    jobs.push({ kind: 'quick', id: 'hve' + k, seed: 'hve-' + k, cells: 14, fog: false, strains: swap ? [easy, hard] : [hard, easy], hardSlot: swap ? 1 : 0 });
  }
  return jobs;
}

function campaignJobs(runs) {
  const jobs = [];
  for (let n = 1; n <= 15; n++) for (let k = 0; k < runs; k++) jobs.push({ kind: 'campaign', id: 'cmp' + n + '-' + k, level: n, seed: `petri-prep-${n}-run${k}` });
  return jobs;
}

// Детерминизм: один сид дважды → одинаковый результат.
function determinismJobs() {
  return [0, 1, 2].map((k) => ({ kind: 'quick', id: 'det' + k, seed: 'det-' + k, cells: 16, fog: true, strains: [{ character: 'predator', diff: 'medium' }, { character: 'scavenger', diff: 'hard' }, { character: 'colonizer', diff: 'easy' }] }));
}

// ---------- Производительность: 24 клетки, 600 микробов ----------
async function perfCheck() {
  const { createMatch, step } = await import('../src/core/match.js');
  const { quickConfig } = await import('../src/core/campaign.js');
  const cfg = quickConfig({ seed: 'perf', enemies: 3, difficulty: 'medium', fog: true, size: 24 });
  const st = createMatch(cfg);
  // Заполняем среду микробами: по 150 на штамм, летят к случайным клеткам.
  const r = rnd('perf-m');
  for (let i = 0; i < 600; i++) {
    const s = i % 4;
    const to = Math.floor(r() * st.cells.length);
    const from = st.cells[Math.floor(r() * st.cells.length)];
    st.spawnMicrobe(from, s, r() * Math.PI * 2, to, 1000 + Math.floor(i / 40), 1);
  }
  for (let i = 0; i < 60; i++) step(st);
  const t0 = performance.now();
  let n = 0;
  let maxM = 0;
  for (let i = 0; i < 600; i++) {
    if (st.over) break;
    step(st);
    n++;
    if (st.microbes.length > maxM) maxM = st.microbes.length;
  }
  const ms = (performance.now() - t0) / n;
  return { msPerStep: ms, microbes: maxM, cells: st.cells.length };
}

// ---------- Главный поток ----------
async function main() {
  const t0 = Date.now();
  const results = {};
  const log = (...a) => console.log(...a);
  log('Петри — симуляции баланса (headless)');

  // 1. Пул: 320 матчей ИИ против ИИ, 2–4 штамма, характеры, сложности, туман, 12–24 клетки.
  const pool = await runAll(balancePool(N(320, 90)));
  results.pool = pool;
  const sym = await runAll(symmetricJobs(N(600, 120)));

  // 2. 1×1 одинаковой сложности (medium), 3 характера, по 10 сидов на пару, стороны чередуются.
  const oneOne = await runAll(oneVsOne('medium', N(10, 2)));
  results.oneOne = oneOne;

  // 3. Сложный против Лёгкого: 60 матчей 1×1.
  const hve = await runAll(hardVsEasy(N(150, 60)));
  results.hve = hve;

  // 4. Детерминизм.
  const det1 = await runAll(determinismJobs());
  const det2 = await runAll(determinismJobs());
  results.det = det1.map((a, i) => ({ id: a.id, same: a.chk === det2[i].chk, a: a.chk, b: det2[i].chk }));

  // 5. Производительность.
  results.perf = await perfCheck();

  // 6. Кампания: ИИ-игрок Среднего уровня, 20 прогонов на препарат.
  const camp = await runAll(campaignJobs(N(20, 4)));
  results.camp = camp;

  // ---------- Проверки ----------
  const fails = [];
  const check = (ok, name, detail) => {
    log(`  ${ok ? '[PASS]' : '[FAIL]'} ${name}${detail ? ' — ' + detail : ''}`);
    if (!ok) fails.push(name);
  };
  const pct = (x) => (x * 100).toFixed(1) + '%';

  log('\n1. Матчи пула: ' + pool.length);
  const unfinished = pool.filter((m) => m.reason === 'unfinished').length;
  const durations = pool.filter((m) => m.reason !== 'unfinished').map((m) => m.t / 60).sort((a, b) => a - b);
  const median = durations[Math.floor(durations.length / 2)] || 0;
  const maxAll = Math.max(...pool.map((m) => m.t / 60));
  const byTime = pool.filter((m) => m.reason === 'time').length;
  log(`   медиана длительности: ${median.toFixed(2)} мин; макс.: ${maxAll.toFixed(1)} мин; без исхода: ${unfinished}; решено по площади (15 мин): ${byTime} из ${pool.length}`);
  check(median >= 3 && median <= 8, 'медианная длительность 3–8 мин', median.toFixed(2) + ' мин');
  check(unfinished === 0, 'ни одного матча без исхода за 20 минут', `без исхода: ${unfinished}`);

  // Слот-корреляция: для каждого числа штаммов — разброс побед по слотам.
  const slotStats = {};
  sym.forEach((m) => {
    if (m.winner === null) return;
    const n = m.cellsAtEnd.length;
    slotStats[n] = slotStats[n] || { wins: new Array(n).fill(0), total: 0 };
    slotStats[n].wins[m.winner]++;
    slotStats[n].total++;
  });
  let maxSpread = 0;
  for (const [n, s] of Object.entries(slotStats)) {
    const rates = s.wins.map((w) => w / s.total);
    const spread = Math.max(...rates) - Math.min(...rates);
    maxSpread = Math.max(maxSpread, spread);
    log(`   ${n} штамма: победы по слотам ${rates.map(pct).join(' / ')} (разброс ${(spread * 100).toFixed(1)} п.п.)`);
  }
  check(maxSpread <= 0.10, 'победитель не коррелирует со стартовым слотом (симметричные матчи, разброс ≤ 10 п.п.)', pct(maxSpread));

  log('\n2. 1×1 одинаковой сложности (medium): win-rate по характерам');
  const per = {};
  // Для каждого матча: характер победителя.
  const perChar = Object.fromEntries(CHARS.map((c) => [c, { w: 0, n: 0 }]));
  for (const m of oneOne) {
    const parts = m.id.split('-');
    const a = parts[1];
    const b = parts[2];
    const swap = parts[4] === '1';
    const strainChar = (slot) => (slot === 0 ? (swap ? b : a) : swap ? a : b);
    if (m.winner === null) continue;
    for (const slot of [0, 1]) {
      const c = strainChar(slot);
      perChar[c].n++;
      if (m.winner === slot) perChar[c].w++;
    }
  }
  for (const c of CHARS) {
    const rate = perChar[c].w / perChar[c].n;
    log(`   ${c}: ${pct(rate)} (${perChar[c].w}/${perChar[c].n})`);
    per[c] = rate;
  }
  const maxChar = Math.max(...Object.values(per));
  check(maxChar <= 0.6, 'ни один характер не выигрывает > 60% в равных матчах 1×1', pct(maxChar));

  log('\n3. Сложный против Лёгкого (1×1): ' + hve.length + ' матчей');
  const hardWins = hve.filter((m) => m.winner === m.hardSlot).length;
  const hveRate = hardWins / hve.length;
  check(hveRate >= 0.8, 'Сложный ИИ побеждает Лёгкого в ≥ 80%', pct(hveRate));

  log('\n4. Детерминизм (один сид → один результат)');
  const detOk = results.det.every((d) => d.same);
  check(detOk, 'одинаковые checksum при двух прогонах', results.det.map((d) => d.same ? 'ок' : 'расхождение').join(', '));

  log('\n5. Производительность шага');
  const p = results.perf;
  log(`   ${p.cells} клеток, до ${p.microbes} микробов: ${p.msPerStep.toFixed(3)} мс на шаг`);
  check(p.msPerStep <= 2.0, 'шаг симуляции укладывается в 60 fps (мобильный запас)', p.msPerStep.toFixed(3) + ' мс');

  log(`\n6. Кампания: ИИ-игрок Среднего, ${N(20, 4)} прогонов на препарат`);
  const bands = (n) => (n <= 5 ? [0.85, 1] : n <= 10 ? [0.5, 0.85] : [0.25, 0.6]);
  const bandNames = (n) => (n <= 5 ? '≥85%' : n <= 10 ? '50–85%' : '25–60%');
  const campRates = [];
  for (let n = 1; n <= 15; n++) {
    const runs = camp.filter((m) => m.id.startsWith('cmp' + n + '-'));
    const wins = runs.filter((m) => m.winner === 0).length;
    const rate = wins / runs.length;
    campRates.push(rate);
    const [lo, hi] = bands(n);
    const ok = rate >= lo && rate <= hi;
    log(`   препарат ${String(n).padStart(2)}: ${pct(rate).padStart(6)} (ожид. ${bandNames(n)}) ${ok ? '' : '<-- вне коридора'}`);
  }
  const campOk = campRates.every((r, i) => {
    const [lo, hi] = bands(i + 1);
    return r >= lo && r <= hi;
  });
  check(campOk, 'кампания: кривая в коридорах (1–5 ≥85%, 6–10 50–85%, 11–15 25–60%)');
  const campFinished = camp.filter((m) => m.reason !== 'unfinished').length;
  check(campFinished === camp.length, 'кампания: все прогоны с исходом', `${campFinished}/${camp.length}`);

  log(`\nВремя: ${((Date.now() - t0) / 1000).toFixed(0)} с`);
  if (process.env.SIM_OUT) (await import('node:fs')).writeFileSync(process.env.SIM_OUT, JSON.stringify(results));
  if (fails.length) {
    log('\nНЕ ПРОЙДЕНО: ' + fails.join('; '));
    process.exitCode = 1;
  } else {
    log('\nВсе проверки баланса пройдены.');
  }
  return results;
}

if (isMainThread) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
} else {
  workerMain(workerData.jobs).then((out) => parentPort.postMessage(out));
}
