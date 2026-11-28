// Headless-симуляции баланса «Петри»: ИИ против ИИ без рендера.
// Запуск: node test/sim.mjs [--suite all|pairs|diff|multi|det|perf|campaign] [--n 40] [--md out.md] [--quiet]
import fs from 'node:fs';
import { Sim } from '../src/core/sim.js';
import { LEVELS, levelConfig } from '../src/core/campaign.js';
import { CHARACTER_ORDER, CHARACTERS, LIMIT_TIME } from '../src/core/balance.js';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true) : d; };
const SUITE = opt('suite', 'all');
const N = +opt('n', 40);
const QUIET = !!opt('quiet', false);
const MD = opt('md', null);
const ALL_AB = ['toxin', 'antibiotic', 'nutrient', 'viscosity'];
const ALL_TYPES = ['normal', 'cyst', 'dividing', 'flagellate', 'chemo'];
const SIZES = ['s', 'm', 'l'];

const log = (...a) => { if (!QUIET) console.log(...a); };
const results = [];
let failed = 0;
const lines = [];
function check(name, ok, detail) {
  if (!ok) failed++;
  const s = `${ok ? '✔' : '✘'} ${name}${detail ? ' — ' + detail : ''}`;
  console.log(s); lines.push(s);
}
const pct = (a, b) => (b ? (100 * a / b) : 0);

export function runMatch(cfg, maxT = LIMIT_TIME + 5) {
  const sim = new Sim(cfg);
  while (!sim.over && sim.t < maxT) sim.step();
  return sim;
}

function aiCfg(seed, chars, diffs, o = {}) {
  return {
    seed, size: o.size ?? SIZES[seed % 3], unlockedTypes: o.types ?? ALL_TYPES, startCount: o.start ?? 1,
    fog: o.fog ?? (seed % 3 === 0),
    strains: chars.map((c, i) => ({ kind: 'ai', character: c, difficulty: diffs[i] ?? diffs[0], abilities: ALL_AB })),
  };
}

const durations = [];   // равные матчи (пары, зеркало, 3–4 штамма) — по ним медиана длительности
const durAll = [];      // все матчи — по ним проверка «исход есть»
function record(sim, fair = false) { const d = sim.over ? sim.over.time : LIMIT_TIME; durAll.push(d); if (fair) durations.push(d); }

// ——— 1. Равные матчи 1×1 между характерами ———
function suitePairs() {
  console.log('\n# Равные матчи 1×1 (Средний, симметричные чашки)');
  const win = {}, games = {}, slot = [0, 0], total = [0];
  const pair = {};
  for (const c of CHARACTER_ORDER) { win[c] = 0; games[c] = 0; }
  let n = 0, timeouts = 0;
  for (const a of CHARACTER_ORDER) for (const b of CHARACTER_ORDER) {
    if (a === b) continue;
    for (let s = 1; s <= N; s++) {
      const sim = runMatch(aiCfg(s * 7 + CHARACTER_ORDER.indexOf(a) * 3 + CHARACTER_ORDER.indexOf(b), [a, b], ['medium']));
      n++; record(sim, true);
      if (!sim.over || sim.over.timeout) { timeouts++; continue; }
      const w = sim.over.winner;
      win[w === 0 ? a : b]++; games[a]++; games[b]++;
      const key = a + '>' + b; pair[key] = pair[key] || [0, 0]; pair[key][0] += w === 0 ? 1 : 0; pair[key][1]++;
      slot[w]++; total[0]++;
    }
  }
  const tbl = [];
  for (const c of CHARACTER_ORDER) {
    const wr = pct(win[c], games[c]);
    tbl.push(`${CHARACTERS[c].name}: ${wr.toFixed(1)}% (${win[c]}/${games[c]})`);
    check(`Характер «${CHARACTERS[c].name}» ≤ 60%`, wr <= 60, wr.toFixed(1) + '%');
  }
  console.log('  ' + tbl.join(' | '));
  const pairLine = Object.entries(pair).map(([k, [w, g]]) => `${k} ${pct(w, g).toFixed(0)}%`).join(', ');
  console.log('  Пары (первый слот выигрывает):', pairLine);
  const s0 = pct(slot[0], total[0]), s1 = pct(slot[1], total[0]);
  check('Стартовый слот не решает (разброс ≤ 10 п.п.)', Math.abs(s0 - s1) <= 10, `слот0 ${s0.toFixed(1)}% / слот1 ${s1.toFixed(1)}%`);
  check('Нет матчей без исхода за 20 мин (пары)', timeouts === 0, `${timeouts} из ${n}`);
  return { win, games };
}

// ——— 2. Зеркальные матчи (один характер) → слот ———
function suiteMirror() {
  console.log('\n# Зеркальные матчи (один характер против себя)');
  let s0 = 0, tot = 0, timeouts = 0;
  for (const c of CHARACTER_ORDER) for (let s = 1; s <= N; s++) {
    const sim = runMatch(aiCfg(s * 11 + 5, [c, c], ['medium']));
    record(sim, true);
    if (!sim.over || sim.over.timeout) { timeouts++; continue; }
    tot++; if (sim.over.winner === 0) s0++;
  }
  const p0 = pct(s0, tot);
  check('Зеркало: слот 0 в 40–60%', p0 >= 40 && p0 <= 60, `${p0.toFixed(1)}% из ${tot}`);
  check('Нет матчей без исхода (зеркало)', timeouts === 0, `${timeouts}`);
}

// ——— 3. Сложность ———
function suiteDiff() {
  console.log('\n# Сложный против Лёгкого (оба слота)');
  let w = 0, tot = 0, timeouts = 0;
  for (const c of CHARACTER_ORDER) for (let s = 1; s <= Math.ceil(N / 2); s++) for (const hardFirst of [true, false]) {
    const sim = runMatch(aiCfg(s * 13 + 3, [c, c], hardFirst ? ['hard', 'easy'] : ['easy', 'hard']));
    record(sim);
    if (!sim.over || sim.over.timeout) { timeouts++; continue; }
    tot++; if (sim.over.winner === (hardFirst ? 0 : 1)) w++;
  }
  const p = pct(w, tot);
  check('Сложный бьёт Лёгкого ≥ 80%', p >= 80, `${p.toFixed(1)}% (${w}/${tot})`);
  console.log('\n# Сложный против Среднего');
  let w2 = 0, t2 = 0;
  for (const c of CHARACTER_ORDER) for (let s = 1; s <= Math.ceil(N / 3); s++) for (const hardFirst of [true, false]) {
    const sim = runMatch(aiCfg(s * 17 + 1, [c, c], hardFirst ? ['hard', 'medium'] : ['medium', 'hard']));
    record(sim);
    if (!sim.over || sim.over.timeout) continue;
    t2++; if (sim.over.winner === (hardFirst ? 0 : 1)) w2++;
  }
  console.log(`  Сложный бьёт Среднего: ${pct(w2, t2).toFixed(1)}% (${w2}/${t2})`);
}

// ——— 4. 3–4 штамма ———
function suiteMulti() {
  console.log('\n# Матчи на 3–4 штамма (случайные характеры и сложности)');
  let timeouts = 0, n = 0; const winSlot = [0, 0, 0, 0];
  const diffs = ['easy', 'medium', 'hard'];
  for (let s = 1; s <= Math.ceil(N / 2); s++) for (const k of [3, 4]) {
    const chars = [], dfs = [];
    for (let i = 0; i < k; i++) { chars.push(CHARACTER_ORDER[(s + i) % 3]); dfs.push(diffs[(s * 3 + i) % 3]); }
    const sim = runMatch(aiCfg(s * 19 + k, chars, dfs, { size: 'l' }));
    record(sim, true); n++;
    if (!sim.over || sim.over.timeout) { timeouts++; continue; }
    winSlot[sim.over.winner]++;
  }
  check('Нет матчей без исхода (3–4 штамма)', timeouts === 0, `${timeouts} из ${n}`);
  console.log('  Победы по слотам:', winSlot.join('/'));
}

// ——— 5. Детерминизм ———
function suiteDet() {
  console.log('\n# Детерминизм');
  let ok = true;
  for (const seed of [3, 17, 99]) {
    const run = () => { const s = runMatch(aiCfg(seed, ['predator', 'scavenger', 'colonizer'], ['medium', 'hard', 'easy'], { size: 'l', fog: true }), 400); return JSON.stringify([s.t.toFixed(3), s.over, s.mc, s.cells.map((c) => [c.owner, c.level, Math.round(c.garrison * 100)])]); };
    if (run() !== run()) ok = false;
  }
  check('Один сид → одинаковый результат при двух прогонах', ok);
}

// ——— 6. Производительность ———
function suitePerf() {
  console.log('\n# Время шага симуляции (24 клетки, ≥600 микробов в среде)');
  const cfg = { seed: 5, size: 24, unlockedTypes: ALL_TYPES, startCount: 3, fog: true, strains: [{ kind: 'human', abilities: [] }, { kind: 'human', abilities: [] }] };
  const sim = new Sim(cfg);
  const feed = () => {
    sim.over = null;
    if (sim.tick % 20 === 0) for (const c of sim.cells) if (c.owner >= 0) {
      if (c.garrison < 30) c.garrison = 60;
      let bt = -1, bd = 1e9;
      for (const o of sim.cells) if (o.owner !== c.owner) { const d = Math.hypot(o.x - c.x, o.y - c.y) + 200 * ((o.id * 7 + sim.tick) % 3); if (d < bd) { bd = d; bt = o.id; } }
      if (bt >= 0) sim.command({ type: 'send', strain: c.owner, from: [c.id], to: bt, frac: 0.5 });
    }
  };
  let guard = 0;
  while (sim.mc < 600 && guard++ < 30000) { feed(); sim.step(); }
  const T = 900, t0 = performance.now();
  let acc = 0, min = 1e9;
  for (let i = 0; i < T; i++) { feed(); sim.step(); acc += sim.mc; if (sim.mc < min) min = sim.mc; }
  const ms = (performance.now() - t0) / T;
  console.log(`  микробов: в среднем ${(acc / T) | 0}, минимум ${min}, клеток ${sim.nC}`);
  check('В замере ≥ 600 микробов', min >= 550, `минимум ${min}`);
  check('Шаг симуляции < 4 мс (запас на 60 fps при ×2 на телефоне)', ms < 4, `${ms.toFixed(3)} мс/шаг`);
}

// ——— 7. Кампания: бот Среднего уровня ———
function suiteCampaign() {
  const R = +opt('runs', 20);
  console.log(`\n# Кампания: «ИИ-игрок» Среднего уровня, ${R} прогонов на препарат`);
  const rows = [];
  for (const L of LEVELS) {
    let wins = 0, tsum = 0, tn = 0, stars = [0, 0, 0, 0];
    const only = opt('level', null);
    if (only && +only !== L.n) continue;
    for (let r = 0; r < R; r++) {
      const cfg = levelConfig(L.n, 'bot', { character: CHARACTER_ORDER[r % 3], difficulty: 'medium' });
      cfg.seed = L.seed + r * 7919; // разные чашки: проходимость не зависит от одной карты
      const sim = runMatch(cfg);
      record(sim);
      if (sim.over && !sim.over.timeout && sim.over.winner === 0) { wins++; tsum += sim.over.time; tn++; }
    }
    const wr = pct(wins, R);
    const lo = L.n <= 5 ? 85 : L.n <= 10 ? 50 : 25, hi = L.n <= 5 ? 100 : L.n <= 10 ? 85 : 60;
    rows.push({ n: L.n, name: L.name, wr, avg: tn ? tsum / tn : 0, lo, hi });
    check(`Препарат ${L.n} «${L.name}»: ${wr.toFixed(0)}% в коридоре ${lo}–${hi}%`, wr >= lo && wr <= hi, `среднее время победы ${(tn ? tsum / tn : 0).toFixed(0)} с`);
  }
  return rows;
}

const t0 = performance.now();
const want = (n) => SUITE === 'all' || SUITE === n;
let campaignRows = null;
if (want('pairs')) suitePairs();
if (want('pairs') || want('mirror')) suiteMirror();
if (want('diff')) suiteDiff();
if (want('multi')) suiteMulti();
if (want('det')) suiteDet();
if (want('perf')) suitePerf();
if (want('campaign')) campaignRows = suiteCampaign();

if (durAll.length) {
  const stat = (arr, name) => {
    const d = arr.slice().sort((a, b) => a - b);
    const q = (p) => d[Math.floor(d.length * p)];
    console.log(`\n# Длительность (${name}): n=${d.length}, медиана ${(d[d.length >> 1] / 60).toFixed(1)} мин, p10 ${(q(0.1) / 60).toFixed(1)}, p90 ${(q(0.9) / 60).toFixed(1)}, макс ${(d[d.length - 1] / 60).toFixed(1)} мин`);
    return d;
  };
  if (durations.length) {
    const d = stat(durations, 'равные матчи: пары, зеркало, 3–4 штамма');
    const med = d[d.length >> 1];
    check('Медиана длительности 3–8 минут', med >= 180 && med <= 480, (med / 60).toFixed(2) + ' мин');
  }
  const da = stat(durAll, 'все матчи, включая Сложный-vs-Лёгкий и кампанию');
  check('Ни одного матча без исхода за 20 минут', da[da.length - 1] < LIMIT_TIME, 'макс ' + (da[da.length - 1] / 60).toFixed(1) + ' мин');
}
console.log(`\nВсего матчей: ${durAll.length}; время прогона ${((performance.now() - t0) / 1000).toFixed(1)} с; провалено проверок: ${failed}`);
if (MD) fs.writeFileSync(MD, lines.join('\n') + '\n');
process.exit(failed ? 1 : 0);
