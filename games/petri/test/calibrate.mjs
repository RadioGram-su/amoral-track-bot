// Калибровка кампании: для каждого препарата перебирает кандидатов состава противников
// и печатает долю побед ИИ-игрока Среднего (хищник) по 20 прогонам. node test/calibrate.mjs [номера препаратов через запятую]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
const SELF = fileURLToPath(import.meta.url);
const CANDS = {
  2: [{ cells: 10, fog: false, en: [['passive', null]] }],
  3: [{ cells: 14, fog: false, en: [['passive', null]] }, { cells: 12, fog: false, en: [['passive', null], ['passive', null]] }],
  4: [{ cells: 14, fog: false, en: [['passive', null], ['passive', null]] }, { cells: 14, fog: false, en: [['passive', null], ['scavenger', 'easy']] }],
  5: [{ cells: 16, fog: false, en: [['passive', null], ['passive', null]] }, { cells: 16, fog: false, en: [['passive', null], ['colonizer', 'easy']] }],
  9: [{ cells: 20, fog: false, en: [['predator', 'medium'], ['scavenger', 'medium']] }, { cells: 20, fog: false, en: [['colonizer', 'medium'], ['scavenger', 'easy']] }],
  10: [{ cells: 20, fog: true, en: [['predator', 'medium'], ['colonizer', 'medium'], ['scavenger', 'medium']] }, { cells: 20, fog: true, en: [['predator', 'easy'], ['colonizer', 'medium'], ['scavenger', 'medium']] }],
  11: [{ cells: 20, fog: true, en: [['predator', 'medium'], ['colonizer', 'hard'], ['scavenger', 'medium']] }, { cells: 20, fog: true, en: [['predator', 'medium'], ['colonizer', 'medium'], ['scavenger', 'medium']] }],
  12: [{ cells: 22, fog: true, en: [['predator', 'hard'], ['colonizer', 'medium'], ['scavenger', 'medium']] }, { cells: 22, fog: true, en: [['predator', 'medium'], ['colonizer', 'medium'], ['scavenger', 'medium']] }],
  13: [{ cells: 22, fog: true, en: [['scavenger', 'hard'], ['colonizer', 'hard'], ['predator', 'medium']] }, { cells: 22, fog: true, en: [['scavenger', 'medium'], ['colonizer', 'medium'], ['predator', 'medium']] }],
  14: [{ cells: 24, fog: true, en: [['predator', 'hard'], ['scavenger', 'hard'], ['colonizer', 'medium']] }, { cells: 24, fog: true, en: [['predator', 'medium'], ['scavenger', 'medium'], ['colonizer', 'medium']] }],
  15: [{ cells: 24, fog: true, en: [['predator', 'hard'], ['colonizer', 'hard'], ['scavenger', 'hard']] }, { cells: 24, fog: true, en: [['predator', 'hard'], ['scavenger', 'medium'], ['colonizer', 'medium']] }],
};
const CHARS = { predator: 1, colonizer: 1, scavenger: 1, passive: 1 };

async function workerMain(jobs) {
  const { createMatch, step } = await import('../src/core/match.js');
  const out = [];
  for (const j of jobs) {
    const strains = [{ human: false, character: 'predator', diff: 'medium' }];
    for (const [c, d] of j.en) strains.push({ human: false, character: c, diff: d });
    const st = createMatch({ seed: j.seed, cells: j.cells, startCount: 2, fog: j.fog, types: ['normal'], abilities: j.abil, strains });
    let n = 0;
    while (!st.over && n < 60 * 1200) { step(st); n++; }
    out.push({ key: j.key, won: st.result && st.result.winner === 0, reason: st.result ? st.result.reason : 'unfinished', t: st.t });
  }
  return out;
}

async function main() {
  const lv = (process.argv[2] || Object.keys(CANDS).join(',')).split(',').map(Number);
  const jobs = [];
  for (const n of lv) {
    CANDS[n].forEach((c, ci) => {
      for (let k = 0; k < 20; k++) jobs.push({ key: `L${n}c${ci}`, seed: `cal-${n}-${ci}-${k}`, cells: c.cells, fog: c.fog, en: c.en, abil: n >= 8 ? ['nutrient', 'toxin', 'antibiotic'] : n >= 5 ? ['nutrient', 'toxin'] : n >= 3 ? ['nutrient'] : [] });
    });
  }
  const N = Math.max(1, Math.min(os.cpus().length, 6));
  const chunks = Array.from({ length: N }, () => []);
  jobs.forEach((j, i) => chunks[i % N].push(j));
  const parts = await Promise.all(chunks.filter((c) => c.length).map((c) => new Promise((res, rej) => {
    const w = new Worker(SELF, { workerData: { jobs: c } });
    w.on('message', res); w.on('error', rej);
  })));
  const res = parts.flat();
  for (const n of lv) {
    for (let ci = 0; ci < CANDS[n].length; ci++) {
      const r = res.filter((x) => x.key === `L${n}c${ci}`);
      const wins = r.filter((x) => x.won).length;
      const tl = r.filter((x) => x.reason === 'time').length;
      console.log(`препарат ${n} кандидат ${ci}: ${(wins / r.length * 100).toFixed(0)}% побед (по времени ${tl}/${r.length}) ${JSON.stringify(CANDS[n][ci].en)} клеток ${CANDS[n][ci].cells}${CANDS[n][ci].fog ? ' туман' : ''}`);
    }
  }
}

if (isMainThread) main().catch((e) => { console.error(e); process.exit(1); });
else workerMain(workerData.jobs).then((o) => parentPort.postMessage(o));
