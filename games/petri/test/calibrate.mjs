// Калибровка кампании: для каждого препарата перебирает кандидатов состава противников
// и печатает долю побед ИИ-игрока Среднего (хищник) по 20 прогонам. node test/calibrate.mjs [номера препаратов через запятую]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
const SELF = fileURLToPath(import.meta.url);
const CANDS = {
  7: [{ cells: 18, fog: false, en: [['scavenger', 'easy'], ['colonizer', 'easy']] }, { cells: 18, fog: false, en: [['colonizer', 'easy']] }, { cells: 18, fog: false, en: [['scavenger', 'easy'], ['passive', null]] }],
  8: [{ cells: 18, fog: true, en: [['colonizer', 'medium']] }, { cells: 18, fog: true, en: [['colonizer', 'easy'], ['scavenger', 'easy']] }],
  9: [{ cells: 20, fog: false, en: [['colonizer', 'medium'], ['scavenger', 'easy']] }, { cells: 20, fog: false, en: [['colonizer', 'easy'], ['scavenger', 'easy']] }],
  10: [{ cells: 20, fog: true, en: [['scavenger', 'easy'], ['passive', null], ['passive', null]] }, { cells: 20, fog: true, en: [['scavenger', 'easy'], ['colonizer', 'easy'], ['passive', null]] }],
  15: [{ cells: 24, fog: true, en: [['predator', 'medium'], ['scavenger', 'medium'], ['colonizer', 'easy']] }, { cells: 24, fog: true, en: [['predator', 'medium'], ['scavenger', 'easy'], ['passive', null]] }, { cells: 24, fog: true, en: [['predator', 'medium'], ['colonizer', 'easy'], ['scavenger', 'easy']] }],
};
const CHARS = { predator: 1, colonizer: 1, scavenger: 1, passive: 1 };

async function workerMain(jobs) {
  const { createMatch, step } = await import('../src/core/match.js');
  const { unlockedTypes, unlockedAbilities } = await import('../src/core/campaign.js');
  const out = [];
  for (const j of jobs) {
    const strains = [{ human: false, character: 'predator', diff: 'medium' }];
    for (const [c, d] of j.en) strains.push({ human: false, character: c, diff: d });
    const st = createMatch({ seed: j.seed, cells: j.cells, startCount: 2, fog: j.fog, types: unlockedTypes(j.n), abilities: unlockedAbilities(j.n), strains });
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
      for (let k = 0; k < 20; k++) jobs.push({ key: `L${n}c${ci}`, seed: `cal2-${n}-${ci}-${k}`, n, cells: c.cells, fog: c.fog, en: c.en });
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
