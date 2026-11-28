// Headless-симуляции баланса «Петри». Импортирует src/core напрямую, без рендера.
// Запуск: node test/sim.mjs [--quick] [--json out.json]
// Переопределение баланса для экспериментов: PETRI_BAL='{"personality.predator.reserve":0.3}' node test/sim.mjs
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Sim } from '../src/core/sim.js';
import { B, DT } from '../src/core/balance.js';
import { CAMPAIGN, levelConfig } from '../src/core/campaign.js';
import { hashSeed, makeRng } from '../src/core/rng.js';
import { generateMap } from '../src/core/map.js';

const LIMIT = 20 * 60; // 20 минут игрового времени

function applyOverrides(json) {
  if (!json) return;
  const o = JSON.parse(json);
  for (const [path, val] of Object.entries(o)) {
    const parts = path.split('.');
    let t = B;
    for (let i = 0; i < parts.length - 1; i++) t = t[parts[i]];
    t[parts[parts.length - 1]] = val;
  }
}

function runMatch(job) {
  let cfg;
  if (job.campaign) {
    cfg = levelConfig(CAMPAIGN[job.campaign - 1], { H: 1800, seedSalt: job.run });
    // ИИ-игрок занимает место человека, но с его стартовым гарнизоном (раньше гарнизон препарата терялся)
    cfg.strains[0] = { ...cfg.strains[0], kind: 'ai', personality: 'balanced', difficulty: 'medium' };
  } else {
    cfg = { seed: job.seed, H: job.H || 1800, cells: job.cells, fog: !!job.fog, strains: job.strains, types: job.types || ['normal', 'cyst', 'divider', 'flagellar', 'chemo'] };
  }
  cfg.events = false;
  const t0 = performance.now();
  const s = new Sim(cfg);
  // для кампании «победа» = победа игрока (штамм 0) — считаем как в игре
  const limit = job.limit || LIMIT;
  while (!s.result && s.time < limit) {
    s.step();
    if (job.campaign && !s.strains[0].alive) break;
    if (job.campaign && s.strains.slice(1).every((x) => !x.alive)) break;
  }
  const ms = performance.now() - t0;
  let winner = s.result ? s.result.winner : -1;
  if (job.campaign) winner = s.strains.slice(1).every((x) => !x.alive) ? 0 : (s.strains[0].alive ? -1 : 1);
  const startLost = s.cells.some((c) => c.startOwner === 0 && c.owner !== 0 && job.campaign);
  return { id: job.id, winner, time: s.result ? s.result.time : s.time, resolved: !!s.result || (job.campaign && winner !== -1), ms, steps: s.tick, fp: s.fingerprint(), startLost };
}

if (!isMainThread) {
  applyOverrides(workerData.overrides);
  parentPort.on('message', (job) => {
    if (job === 'exit') process.exit(0);
    parentPort.postMessage(runMatch(job));
  });
} else {
  main();
}

async function pool(jobs, overrides) {
  const n = Math.max(1, Math.min(os.cpus().length, 8));
  const results = new Array(jobs.length);
  let next = 0, done = 0;
  const file = fileURLToPath(import.meta.url);
  await new Promise((resolve) => {
    for (let w = 0; w < n; w++) {
      const worker = new Worker(file, { workerData: { overrides } });
      const feed = () => {
        if (next < jobs.length) { const j = jobs[next++]; worker.postMessage(j); }
        else worker.postMessage('exit');
      };
      worker.on('message', (r) => {
        results[r.id] = r; done++;
        if (process.stdout.isTTY) process.stdout.write(`\r  ${done}/${jobs.length}`);
        if (done === jobs.length) resolve();
        feed();
      });
      worker.on('error', (e) => { console.error(e); process.exit(2); });
      feed();
    }
  });
  if (process.stdout.isTTY) process.stdout.write('\r');
  return results;
}

const pct = (a, b) => (b ? (100 * a) / b : 0);
const fmt = (v) => v.toFixed(1).padStart(5);

async function main() {
  const args = process.argv.slice(2);
  const quick = args.includes('--quick');
  const only = (args.find((a) => a.startsWith('--only=')) || '').slice(7);
  const jsonOut = args.includes('--json') ? args[args.indexOf('--json') + 1] : null;
  const overrides = process.env.PETRI_BAL || '';
  applyOverrides(overrides);
  const rng = makeRng(hashSeed('balance-suite'));
  const PERS = ['predator', 'colonizer', 'scavenger'];
  const jobs = [];
  const add = (j) => { j.id = jobs.length; jobs.push(j); return j; };
  const sizes = [12, 16, 20, 24];
  const S = quick ? 0.35 : 1;

  // A. 1×1 разных характеров, равная сложность, оба порядка слотов на одной чашке
  const A = [];
  if (!only || only.includes('A')) {
    const pairs = [['predator', 'colonizer'], ['predator', 'scavenger'], ['colonizer', 'scavenger']];
    const diffs = ['easy', 'medium', 'hard'];
    for (const [p, q] of pairs) {
      for (let i = 0; i < Math.round(30 * S); i++) {
        const seed = 1000 + i * 7 + pairs.indexOf(pairs.find((x) => x[0] === p && x[1] === q)) * 1000;
        const d = diffs[i % 3];
        const cells = sizes[i % 4];
        A.push(add({ kind: 'A', seed, cells, strains: [{ personality: p, difficulty: d }, { personality: q, difficulty: d }], pers: [p, q] }));
        A.push(add({ kind: 'A', seed, cells, strains: [{ personality: q, difficulty: d }, { personality: p, difficulty: d }], pers: [q, p] }));
      }
    }
  }
  // B. Сложный против Лёгкого
  const Bj = [];
  if (!only || only.includes('B')) {
    for (let i = 0; i < Math.round(30 * S); i++) {
      const p = PERS[i % 3], q = PERS[(i + 1 + (i >> 2)) % 3];
      const seed = 5000 + i * 13;
      const cells = sizes[i % 4];
      Bj.push(add({ kind: 'B', seed, cells, strains: [{ personality: p, difficulty: 'hard' }, { personality: q, difficulty: 'easy' }], hard: 0 }));
      Bj.push(add({ kind: 'B', seed, cells, strains: [{ personality: q, difficulty: 'easy' }, { personality: p, difficulty: 'hard' }], hard: 1 }));
    }
  }
  // C. Свободные матчи: 2–4 штамма, случайные характеры/сложности/размеры/туман
  const C = [];
  if (!only || only.includes('C')) {
    for (let i = 0; i < Math.round(90 * S); i++) {
      const K = 2 + (i % 3);
      const strains = [];
      for (let k = 0; k < K; k++) strains.push({ personality: rng.pick(PERS), difficulty: rng.pick(['easy', 'medium', 'hard']) });
      C.push(add({ kind: 'C', seed: 9000 + i * 31, cells: Math.max(K * 4, rng.pick(sizes)), fog: i % 4 === 0, strains, H: rng.pick([1500, 1650, 1800, 1950]) }));
    }
    // зеркальные матчи для проверки слотов: одинаковые штаммы, отличается только слот
    for (let i = 0; i < Math.round(60 * S); i++) {
      const K = 2 + (i % 3);
      const p = PERS[i % 3], d = ['easy', 'medium', 'hard'][(i >> 1) % 3];
      const strains = [];
      for (let k = 0; k < K; k++) strains.push({ personality: p, difficulty: d });
      C.push(add({ kind: 'M', seed: 15000 + i * 17, cells: Math.max(K * 4, sizes[i % 4]), fog: i % 5 === 0, strains }));
    }
    // дополнительные зеркальные матчи на 3–4 штамма: слоты 2 и 3 встречаются только в них, без этого
    // разброс по слотам меряется с шумом ±5–6 п.п. на слот
    for (let i = 0; i < Math.round(120 * S); i++) {
      const K = 3 + (i % 2);
      const p = PERS[i % 3], d = ['easy', 'medium', 'hard'][(i >> 1) % 3];
      const strains = [];
      for (let k = 0; k < K; k++) strains.push({ personality: p, difficulty: d });
      C.push(add({ kind: 'M', seed: 25000 + i * 23, cells: Math.max(K * 4, sizes[(i >> 1) % 4]), fog: i % 5 === 0, strains }));
    }
  }
  // D. Детерминизм: те же сиды дважды
  const Dj = [];
  if (!only || only.includes('D')) {
    for (let i = 0; i < 6; i++) {
      const j = { kind: 'D', seed: 777 + i, cells: 14 + i * 2, fog: i % 2 === 1, strains: [{ personality: PERS[i % 3], difficulty: 'medium' }, { personality: PERS[(i + 1) % 3], difficulty: 'hard' }, { personality: PERS[(i + 2) % 3], difficulty: 'easy' }] };
      Dj.push([add({ ...j }), add({ ...j })]);
    }
  }
  // E. Кампания: ИИ-игрок Среднего уровня × 20 прогонов на каждый препарат
  const E = [];
  if (!only || only.includes('E')) {
    const runs = quick ? 8 : 20;
    for (const L of CAMPAIGN) for (let r = 0; r < runs; r++) E.push(add({ kind: 'E', campaign: L.n, run: r }));
  }

  const t0 = performance.now();
  const res = await pool(jobs, overrides);
  const wall = (performance.now() - t0) / 1000;
  const checks = [];
  const check = (name, ok, detail) => { checks.push({ name, ok, detail }); };
  const report = { jobs: jobs.length, wall };

  console.log(`\nПетри · симуляции баланса: ${jobs.length} матчей, ${wall.toFixed(1)} с (воркеров: ${Math.min(os.cpus().length, 8)})\n`);
  const versus = res.filter((r, i) => jobs[i].kind !== 'E' && jobs[i].kind !== 'D');

  if (A.length) {
    const win = {}, games = {}, pw = {};
    for (const j of A) {
      const r = res[j.id];
      for (let k = 0; k < 2; k++) {
        const p = j.pers[k];
        games[p] = (games[p] || 0) + 1;
        if (r.winner === k) win[p] = (win[p] || 0) + 1;
        const key = `${p}>${j.pers[1 - k]}`;
        pw[key] = pw[key] || [0, 0];
        pw[key][1]++;
        if (r.winner === k) pw[key][0]++;
      }
    }
    console.log('1×1, равная сложность (разные характеры):');
    let maxRate = 0;
    for (const p of PERS) {
      const rate = pct(win[p] || 0, games[p] || 0);
      maxRate = Math.max(maxRate, rate);
      console.log(`  ${p.padEnd(10)} побед ${fmt(rate)}%  (${win[p] || 0}/${games[p] || 0})`);
    }
    let maxPair = 0;
    for (const [k, [w, g]] of Object.entries(pw)) { const r = pct(w, g); maxPair = Math.max(maxPair, r); console.log(`    ${k.padEnd(22)} ${fmt(r)}%`); }
    report.personality = { win, games, pairs: pw };
    check('ни один характер не выигрывает > 60% в 1×1', maxRate <= 60, `макс. ${maxRate.toFixed(1)}%`);
    check('попарно ни один характер не > 60% (строже ТЗ)', maxPair <= 60, `макс. пара ${maxPair.toFixed(1)}%`);
  }
  if (Bj.length) {
    let w = 0;
    for (const j of Bj) if (res[j.id].winner === j.hard) w++;
    const r = pct(w, Bj.length);
    console.log(`\nСложный против Лёгкого: ${r.toFixed(1)}% побед Сложного (${w}/${Bj.length})`);
    report.hardVsEasy = r;
    check('Сложный ИИ побеждает Лёгкого ≥ 80%', r >= 80, `${r.toFixed(1)}%`);
  }
  if (versus.length) {
    const times = versus.filter((r) => r.resolved).map((r) => r.time).sort((a, b) => a - b);
    const med = times[Math.floor(times.length / 2)] / 60;
    const unresolved = versus.filter((r) => !r.resolved).length;
    const q = (p) => (times[Math.floor((times.length - 1) * p)] / 60).toFixed(1);
    console.log(`\nДлительность (мин): медиана ${med.toFixed(2)}, p10 ${q(0.1)}, p90 ${q(0.9)}, макс ${q(1)}; без исхода за 20 мин: ${unresolved}`);
    report.duration = { median: med, p10: +q(0.1), p90: +q(0.9), max: +q(1), unresolved };
    check('медианная длительность 3–8 мин', med >= 3 && med <= 8, `${med.toFixed(2)} мин`);
    check('ни одного матча без исхода за 20 мин', unresolved === 0, `${unresolved}`);
    // слоты: доля побед слота относительно ожидаемой 1/K
    const slot = [0, 0, 0, 0], slotN = [0, 0, 0, 0];
    for (let i = 0; i < res.length; i++) {
      const j = jobs[i];
      if (j.kind === 'E' || j.kind === 'D') continue;
      const K = j.strains.length;
      for (let k = 0; k < K; k++) { slotN[k] += 1; slot[k] += (res[i].winner === k ? 1 : 0) - 1 / K; }
    }
    const ex = slot.map((v, k) => (slotN[k] ? (100 * v) / slotN[k] : null)).filter((v) => v != null);
    const spread = Math.max(...ex) - Math.min(...ex);
    console.log(`Слоты (отклонение доли побед от ожидаемой, п.п.): ${ex.map((v) => v.toFixed(1)).join(' / ')} → разброс ${spread.toFixed(1)}`);
    report.slots = { excess: ex, spread };
    check('победитель не зависит от слота (разброс ≤ 10 п.п.)', spread <= 10, `${spread.toFixed(1)} п.п.`);
  }
  if (Dj.length) {
    let same = 0;
    for (const [a, b] of Dj) if (res[a.id].fp === res[b.id].fp && res[a.id].winner === res[b.id].winner && res[a.id].steps === res[b.id].steps) same++;
    console.log(`\nДетерминизм: ${same}/${Dj.length} пар совпали побитово`);
    check('детерминизм: один сид → один результат', same === Dj.length, `${same}/${Dj.length}`);
  }

  // производительность шага: 24 клетки, 600 микробов
  {
    const s = new Sim({ seed: 4242, H: 1800, cells: 24, strains: [{ personality: 'predator' }, { personality: 'colonizer' }, { personality: 'scavenger' }, { personality: 'balanced' }], events: false });
    s.ai = s.ai.map(() => null); // меряем чистую физику и бой
    const r2 = makeRng(5);
    let k = 0;
    while (s.mcount < 600 && k < 5000) {
      const from = s.cells[Math.floor(r2() * 24)], to = s.cells[Math.floor(r2() * 24)];
      if (from.owner < 0) { from.owner = Math.floor(r2() * 4); }
      from.garrison = 200;
      s.command({ type: 'send', strain: from.owner, from: [from.id], to: to.id, count: 40 });
      s.step(); k++;
    }
    const steps = 600;
    let micro = 0;
    const t1 = performance.now();
    for (let i = 0; i < steps; i++) {
      for (const c of s.cells) if (c.owner >= 0 && c.outbox.length === 0 && s.mcount < 620) { c.garrison = 200; c.outbox.push({ to: (c.id + 7) % 24, n: 20 }); }
      s.step(); micro += s.mcount;
    }
    const per = (performance.now() - t1) / steps;
    // ИИ-мышление: средняя стоимость одного шага с четырьмя ИИ
    const s2 = new Sim({ seed: 99, H: 1800, cells: 24, strains: [{ personality: 'predator' }, { personality: 'colonizer' }, { personality: 'scavenger' }, { personality: 'balanced' }], events: false, fog: true });
    for (let i = 0; i < 60 * 60; i++) s2.step();
    const t2 = performance.now();
    for (let i = 0; i < 60 * 30; i++) s2.step();
    const perAI = (performance.now() - t2) / (60 * 30);
    console.log(`\nШаг ядра: ${per.toFixed(3)} мс при 24 клетках и ~${Math.round(micro / steps)} микробах; полный шаг с 4 ИИ и туманом ${perAI.toFixed(3)} мс`);
    const phone = per * 4; // телефон среднего класса ≈ в 4 раза медленнее десктопного Node
    console.log(`  оценка для телефона (×4): ${phone.toFixed(2)} мс из 16.7 мс кадра`);
    report.perf = { stepMs: per, microbes: Math.round(micro / steps), stepWithAI: perAI };
    check('шаг при 24 клетках и 600 микробах позволяет 60 fps', phone < 6, `${per.toFixed(3)} мс (×4 = ${phone.toFixed(2)} мс)`);
  }

  // генерация чашек (информация, не проверка): время и доля карт с перекосом стартов > 10%
  {
    const opts = [];
    for (const j of jobs) {
      if (j.kind === 'D') continue;
      if (j.campaign) {
        const c = levelConfig(CAMPAIGN[j.campaign - 1], { H: 1800, seedSalt: j.run });
        if (j.run === 0) opts.push({ seed: c.mapSeed, H: c.H, cells: c.cells, strains: c.strains.length, types: c.types });
      } else opts.push({ seed: j.seed, H: j.H || 1800, cells: j.cells, strains: j.strains.length, types: j.types || ['normal', 'cyst', 'divider', 'flagellar', 'chemo'] });
    }
    for (let i = 0; i < 20; i++) generateMap(opts[i % opts.length]); // прогрев JIT
    let maxMs = 0, sumMs = 0, skewed = 0, maxSkew = 0, attempts = 0;
    for (const o of opts) {
      const t = performance.now();
      const m = generateMap(o);
      const dt = performance.now() - t;
      maxMs = Math.max(maxMs, dt); sumMs += dt; attempts += m.attempt + 1;
      const sk = Math.max(m.fairness.econSkew, m.fairness.distSkew);
      maxSkew = Math.max(maxSkew, sk);
      if (sk > 0.10) skewed++;
    }
    console.log(`\nГенерация чашек: ${opts.length} карт, среднее ${(sumMs / opts.length).toFixed(1)} мс, макс ${maxMs.toFixed(1)} мс, попыток в среднем ${(attempts / opts.length).toFixed(1)}; перекос стартов > 10%: ${skewed} (макс ${(100 * maxSkew).toFixed(1)}%)`);
    report.mapgen = { maps: opts.length, avgMs: sumMs / opts.length, maxMs, skewed, maxSkew };
  }

  if (E.length) {
    console.log('\nКампания: ИИ-игрок Среднего уровня, прогонов на препарат:', E.length / CAMPAIGN.length);
    const byL = {};
    for (const j of E) { const r = res[j.id]; byL[j.campaign] = byL[j.campaign] || { w: 0, n: 0, t: 0, nolost: 0 }; byL[j.campaign].n++; if (r.winner === 0) { byL[j.campaign].w++; byL[j.campaign].t += r.time; if (!r.startLost) byL[j.campaign].nolost++; } }
    const corridor = (n) => (n <= 5 ? [85, 100] : n <= 10 ? [50, 85] : [25, 60]);
    let allOk = true;
    report.campaign = [];
    for (const L of CAMPAIGN) {
      const b = byL[L.n];
      const r = pct(b.w, b.n);
      const [lo, hi] = corridor(L.n);
      const ok = r >= lo && r <= hi;
      if (!ok) allOk = false;
      const avgT = b.w ? b.t / b.w / 60 : 0;
      console.log(`  №${String(L.n).padStart(2)} ${L.title.padEnd(26)} ${fmt(r)}%  коридор ${lo}–${hi}%  ${ok ? 'ок' : 'ВНЕ'}  ср. время победы ${avgT.toFixed(1)} мин`);
      report.campaign.push({ n: L.n, title: L.title, win: r, lo, hi, ok, avgWinMin: +avgT.toFixed(2) });
    }
    check('кампания: проходимость в коридорах 1–5 ≥85%, 6–10 50–85%, 11–15 25–60%', allOk, '');
  }

  console.log('\nПроверки:');
  let fail = 0;
  for (const c of checks) { console.log(`  [${c.ok ? 'OK' : 'FAIL'}] ${c.name} — ${c.detail}`); if (!c.ok && !c.name.includes('строже')) fail++; }
  report.checks = checks;
  if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(report, null, 1));
  process.exit(fail ? 1 : 0);
}
