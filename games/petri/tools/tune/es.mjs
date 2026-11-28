// (1+λ)-ES с адаптивным шагом по параметрам ИИ. Запуск: node es.mjs <label> <minutes> [startPatch.json] [lambda]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool, evaluate, fmt, CH } from './lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LABEL = process.argv[2] || 'run';
const MINUTES = +process.argv[3] || 20;
const START = process.argv[4] && process.argv[4] !== '-' ? JSON.parse(fs.readFileSync(process.argv[4], 'utf8')) : {};
const LAMBDA = +process.argv[5] || 8;
const EVAL = { np: +(process.env.NP || 8), nm: +(process.env.NM || 6), nd: +(process.env.ND || 2), nh: 0 };

// пространство поиска: [lo, hi, int?]
const PC = {
  margin: [1.0, 2.2], neutralMargin: [1.05, 1.6], reserveMin: [0, 40], reserveMul: [0, 3], sendFrac: [0.4, 1.0],
  upFill: [0.4, 1.0], intervalMul: [0.6, 2.0], expand: [0.3, 3.0], enemyBias: [0.3, 3.0], fightBias: [0, 2.5],
  patience: [0.3, 3.0], defPool: [0, 1], takeMax: [2, 8, 1], enemyCd: [0, 12], warmup: [0, 150],
};
const SPACE = {};
for (const c of CH) for (const [k, r] of Object.entries(PC)) SPACE[`char.${c}.${k}`] = r;
SPACE['base.patStart'] = [60, 400]; SPACE['base.patSpan'] = [150, 900]; SPACE['base.marginStart'] = [60, 400]; SPACE['base.marginSpan'] = [150, 900];
SPACE['base.patFloor'] = [0.05, 0.8]; SPACE['base.thrW'] = [0.3, 1.2]; SPACE['base.marginMin'] = [1.0, 1.3];
SPACE['diff.medium.interval'] = [0.7, 2.5];
SPACE['diff.medium.maxOps'] = [1, 3, 1];
SPACE['diff.medium.marginAdd'] = [0, 0.4];
const KEYS = Object.keys(SPACE);

const clamp = (v, [lo, hi, int]) => { v = Math.min(hi, Math.max(lo, v)); return int ? Math.round(v) : +v.toFixed(3); };
const gauss = () => { let s = 0; for (let i = 0; i < 6; i++) s += Math.random(); return (s - 3) * 1.4142; };

// порядок характеров по стилю (мягкие штрафы): Хищник <= Падальщик <= Колонизатор по осторожности
const ORD = {
  margin: ['predator', 'scavenger', 'colonizer'], reserveMin: ['predator', 'scavenger', 'colonizer'], reserveMul: ['predator', 'scavenger', 'colonizer'],
  intervalMul: ['predator', 'scavenger', 'colonizer'], expand: ['predator', 'scavenger', 'colonizer'], enemyCd: ['predator', 'scavenger', 'colonizer'],
  enemyBias: ['colonizer', 'scavenger', 'predator'],
};
function stylePenalty(patch, get) {
  let pen = 0;
  for (const [k, order] of Object.entries(ORD)) {
    const [r] = [PC[k]]; const span = r[1] - r[0];
    for (let i = 0; i < 2; i++) {
      const a = get(`char.${order[i]}.${k}`), b = get(`char.${order[i + 1]}.${k}`);
      if (a > b) pen += Math.min(3, (a - b) / (0.08 * span)) * 0.5;
    }
  }
  // Падальщик — «добивает ослабленных»: fightBias выше, чем у остальных
  const f = (c) => get(`char.${c}.fightBias`);
  if (f('scavenger') < Math.max(f('predator'), f('colonizer')) + 0.3) pen += 1.5;
  // Колонизатор апгрейдит охотнее
  if (get('char.colonizer.upFill') > get('char.predator.upFill')) pen += 1;
  return pen;
}

const base = {};
const setBase = (patch) => { for (const k of KEYS) base[k] = patch[k]; };
// значения по умолчанию из balance (читаем в главном потоке)
const { CHARACTERS, DIFFICULTY, AI_BASE } = await import('../../src/core/balance.js');
function defaultOf(key) {
  const p = key.split('.');
  if (p[0] === 'diff') return DIFFICULTY[p[1]][p[2]];
  if (p[0] === 'base') return AI_BASE[p[1]];
  const v = CHARACTERS[p[1]][p[2]];
  return v !== undefined ? v : AI_BASE[p[2]];
}
const full = (patch) => { const o = {}; for (const k of KEYS) o[k] = patch[k] !== undefined ? patch[k] : defaultOf(k); return o; };

const pool = new Pool(4);
const outDir = path.join(HERE, 'runs'); fs.mkdirSync(outDir, { recursive: true });
const logf = path.join(outDir, LABEL + '.log');
const log = (s) => { fs.appendFileSync(logf, s + '\n'); console.log(s); };

let best = full(START);
let sigma = 0.25;
let epoch = 0, so = 3000 + epoch * 3000;
const deadline = Date.now() + MINUTES * 60000;
const score = (m, p) => m.fit + stylePenalty(p, (k) => p[k]);

let [bm] = await evaluate(pool, [best], { ...EVAL, so });
let bestFit = score(bm, best);
log(`start fit ${bestFit.toFixed(1)} :: ${fmt(bm)}`);
let gen = 0, sinceImp = 0;
while (Date.now() < deadline) {
  gen++;
  const kids = [];
  for (let i = 0; i < LAMBDA; i++) {
    const kid = { ...best };
    const nmut = 1 + Math.floor(Math.random() * Math.random() * 8);
    for (let j = 0; j < nmut; j++) {
      const k = KEYS[Math.floor(Math.random() * KEYS.length)];
      const r = SPACE[k];
      kid[k] = clamp(kid[k] + gauss() * sigma * (r[1] - r[0]) * (r[2] ? 0.6 : 1) * 0.5, r);
    }
    kids.push(kid);
  }
  const ms = await evaluate(pool, kids, { ...EVAL, so });
  let bi = -1, bf = bestFit;
  ms.forEach((m, i) => { const f = score(m, kids[i]); if (f < bf) { bf = f; bi = i; } });
  if (bi >= 0) {
    best = kids[bi]; bestFit = bf; bm = ms[bi]; sinceImp = 0; sigma = Math.min(0.5, sigma * 1.15);
    log(`gen ${gen} IMPROVED fit ${bestFit.toFixed(1)} sigma ${sigma.toFixed(2)} :: ${fmt(bm)}`);
    fs.writeFileSync(path.join(outDir, LABEL + '.best.json'), JSON.stringify(best, null, 1));
  } else {
    sinceImp++; sigma = Math.max(0.05, sigma * 0.93);
    if (gen % 3 === 0) log(`gen ${gen} no improvement (best ${bestFit.toFixed(1)}, sigma ${sigma.toFixed(2)})`);
  }
  // смена набора сидов каждые 10 поколений: пересчёт инкумбента, чтобы не переобучаться на сидах
  if (gen % 10 === 0) {
    epoch++; so = 3000 + (epoch % 8) * 3000 + 99999;
    [bm] = await evaluate(pool, [best], { ...EVAL, so });
    bestFit = score(bm, best);
    log(`-- epoch ${epoch} new seeds so=${so}: re-eval incumbent fit ${bestFit.toFixed(1)} :: ${fmt(bm)}`);
  }
}
fs.writeFileSync(path.join(outDir, LABEL + '.best.json'), JSON.stringify(best, null, 1));
log('done. best fit ' + bestFit.toFixed(1));
pool.close();
