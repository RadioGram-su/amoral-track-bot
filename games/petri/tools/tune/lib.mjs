import { Worker } from 'node:worker_threads';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CH = ['predator', 'colonizer', 'scavenger'];

export class Pool {
  constructor(n = 4) {
    this.workers = [];
    for (let i = 0; i < n; i++) this.workers.push(new Worker(path.join(HERE, 'worker.mjs')));
  }
  close() { for (const w of this.workers) w.terminate(); }
  run(tasks) {
    return new Promise((resolve) => {
      const res = new Array(tasks.length);
      let next = 0, done = 0;
      const feed = (w) => {
        if (next >= tasks.length) return;
        const i = next++;
        const t = tasks[i];
        w.once('message', (r) => { res[i] = r; done++; if (done === tasks.length) resolve(res); else feed(w); });
        w.postMessage({ tid: i, pid: t.pid, patch: t.patch, spec: t.spec });
      };
      if (!tasks.length) resolve(res);
      for (const w of this.workers) feed(w);
    });
  }
}

// набор матчей для одной проверки. o: {np, nm, nd, nh, so}
export function buildSpecs(o) {
  const specs = [];
  const so = o.so ?? 3000;
  for (let ia = 0; ia < 3; ia++) for (let ib = 0; ib < 3; ib++) {
    if (ia === ib) continue;
    for (let s = 1; s <= o.np; s++) specs.push({ kind: 'pair', seed: so + s * 7 + ia * 3 + ib, chars: [CH[ia], CH[ib]], diffs: ['medium'], maxT: 1205 });
  }
  for (let ic = 0; ic < 3; ic++) for (let s = 1; s <= o.nm; s++) specs.push({ kind: 'mirror', seed: so + s * 11 + 5, chars: [CH[ic], CH[ic]], diffs: ['medium'], maxT: 1205 });
  for (let ic = 0; ic < 3; ic++) for (let s = 1; s <= o.nd; s++) for (const hf of [true, false]) {
    specs.push({ kind: 'diff', hardFirst: hf, seed: so + s * 13 + 3, chars: [CH[ic], CH[ic]], diffs: hf ? ['hard', 'easy'] : ['easy', 'hard'], maxT: 900 });
  }
  for (let ic = 0; ic < 3; ic++) for (let s = 1; s <= (o.nh || 0); s++) for (const hf of [true, false]) {
    specs.push({ kind: 'hvm', hardFirst: hf, seed: so + s * 17 + 1, chars: [CH[ic], CH[ic]], diffs: hf ? ['hard', 'medium'] : ['medium', 'hard'], maxT: 1205 });
  }
  return specs;
}

const q = (arr, p) => { const a = arr.slice().sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.floor(a.length * p))] : 0; };

export function aggregate(results) {
  const m = { wr: {}, games: {}, pair: {}, slot0: 0, slotN: 0, mir0: 0, mirN: 0, dur: [], timeouts: 0, N: results.length, diffW: 0, diffN: 0, hvmW: 0, hvmN: 0, att: {}, up: {}, caps: {}, durBy: {} };
  for (const c of CH) { m.wr[c] = 0; m.games[c] = 0; m.att[c] = 0; m.up[c] = 0; m.caps[c] = 0; m.durBy[c] = []; }
  const pw = {};
  let styN = {};
  for (const r of results) {
    const dur = r.timeout ? 1200 : r.time;
    m.dur.push(dur);
    if (r.timeout) m.timeouts++;
    if (r.kind === 'pair') {
      const [a, b] = r.chars;
      if (r.timeout) continue;
      m.slotN++; if (r.winner === 0) m.slot0++;
      const w = r.winner === 0 ? a : b;
      m.wr[w]++; m.games[a]++; m.games[b]++;
      const key = [a, b].sort().join('-');
      pw[key] = pw[key] || { w: 0, n: 0 };
      pw[key].n++; if (w === key.split('-')[0]) pw[key].w++;
      for (let i = 0; i < 2; i++) {
        const c = r.chars[i]; const mins = dur / 60;
        m.att[c] += r.st[i].att / mins; m.up[c] += r.st[i].up / mins; m.caps[c] += r.st[i].caps; styN[c] = (styN[c] || 0) + 1;
        m.durBy[c].push(dur);
      }
    } else if (r.kind === 'mirror') {
      if (r.timeout) continue;
      m.mirN++; if (r.winner === 0) m.mir0++;
    } else if (r.kind === 'diff') {
      if (r.timeout) continue;
      m.diffN++; if (r.winner === (r.hardFirst ? 0 : 1)) m.diffW++;
    } else if (r.kind === 'hvm') {
      if (r.timeout) continue;
      m.hvmN++; if (r.winner === (r.hardFirst ? 0 : 1)) m.hvmW++;
    }
  }
  for (const c of CH) { if (m.games[c]) m.wrPct = m.wrPct || {}; }
  m.wrPct = {};
  for (const c of CH) { m.wrPct[c] = m.games[c] ? 100 * m.wr[c] / m.games[c] : 50; if (styN[c]) { m.att[c] /= styN[c]; m.up[c] /= styN[c]; m.caps[c] /= styN[c]; } }
  m.pairPct = {};
  for (const [k, v] of Object.entries(pw)) m.pairPct[k] = 100 * v.w / v.n; // % первого в ключе
  m.slotPct = m.slotN ? 100 * m.slot0 / m.slotN : 50;
  m.mirPct = m.mirN ? 100 * m.mir0 / m.mirN : 50;
  m.diffPct = m.diffN ? 100 * m.diffW / m.diffN : 100;
  m.hvmPct = m.hvmN ? 100 * m.hvmW / m.hvmN : 0;
  // длительности: только 1x1 равные матчи
  const eq = results.filter((r) => r.kind === 'pair' || r.kind === 'mirror').map((r) => (r.timeout ? 1200 : r.time));
  m.med = q(eq, 0.5); m.p10 = q(eq, 0.1); m.p90 = q(eq, 0.9); m.max = Math.max(...eq);
  return m;
}

const h2 = (x) => x * x;
export function fitness(m, w = {}) {
  let P = 0; const parts = {};
  const add = (k, v) => { parts[k] = v; P += v; };
  // характеры ≤ 60 (цель ~55 в поиске, чтобы запас на шум)
  let pc = 0;
  for (const c of CH) pc += h2(Math.max(0, m.wrPct[c] - 54) / 5);
  add('char', pc * 1.5);
  let pp = 0;
  for (const [k, v] of Object.entries(m.pairPct)) pp += h2(Math.max(0, Math.abs(v - 50) - 13) / 5);
  add('pair', pp * 0.6);
  const slotAll = (m.slot0 + m.mir0) / Math.max(1, m.slotN + m.mirN) * 100;
  add('slot', 0.6 * h2(Math.max(0, Math.abs(slotAll - 50) - 6) / 5));
  // медиана: цель 4-5 мин (240-300), допустимо 190-420
  const med = m.med;
  add('med', 3 * h2(Math.max(0, 250 - med) / 40) + h2(Math.max(0, med - 420) / 50) + 0.2 * h2((med - 300) / 60));
  add('p90', h2(Math.max(0, m.p90 - 560) / 80));
  add('p10', h2(Math.max(0, 110 - m.p10) / 30));
  add('timeouts', 6 * m.timeouts);
  add('diff', h2(Math.max(0, 88 - m.diffPct) / 5));
  if (m.hvmN) add('hvm', h2(Math.max(0, 70 - m.hvmPct) / 8) * 0.5);
  // стиль: Хищник атакует чаще, Колонизатор апгрейдит чаще и атакует реже
  const st = (m.att.predator > m.att.scavenger * 1.05 ? 0 : 1) + (m.att.scavenger > m.att.colonizer * 1.0 ? 0 : 0.5) + (m.up.colonizer > m.up.predator * 1.2 ? 0 : 1);
  add('style', st * (w.style ?? 1));
  m.parts = parts;
  return P;
}

let PID = 1;
export async function evaluate(pool, patches, o) {
  const specs = buildSpecs(o);
  const tasks = [];
  const base = PID; PID += patches.length;
  patches.forEach((patch, i) => { for (const s of specs) tasks.push({ pid: base + i, patch, spec: s }); });
  const res = await pool.run(tasks);
  const byP = patches.map(() => []);
  res.forEach((r) => byP[r.pid - base].push(r));
  return byP.map((rs) => { const m = aggregate(rs); m.fit = fitness(m); return m; });
}

export function fmt(m) {
  const p = (x) => x.toFixed(0);
  return `fit ${m.fit.toFixed(1)} | wr P${p(m.wrPct.predator)} C${p(m.wrPct.colonizer)} S${p(m.wrPct.scavenger)} | pairs ` +
    Object.entries(m.pairPct).map(([k, v]) => k.split('-').map((x) => x[0].toUpperCase()).join('') + p(v)).join(' ') +
    ` | slot ${p(m.slotPct)}/${p(m.mirPct)} | med ${(m.med / 60).toFixed(1)}m p10 ${(m.p10 / 60).toFixed(1)} p90 ${(m.p90 / 60).toFixed(1)} to ${m.timeouts} | H>E ${p(m.diffPct)}` +
    (m.hvmN ? ` H>M ${p(m.hvmPct)}` : '') +
    ` | att/min P${m.att.predator.toFixed(1)} C${m.att.colonizer.toFixed(1)} S${m.att.scavenger.toFixed(1)} up/min P${m.up.predator.toFixed(2)} C${m.up.colonizer.toFixed(2)} S${m.up.scavenger.toFixed(2)}`;
}
