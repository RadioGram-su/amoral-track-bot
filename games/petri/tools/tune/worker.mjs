// Воркер: принимает задачи {pid, patch, spec}, применяет патч параметров и играет один матч.
import { parentPort, workerData } from 'node:worker_threads';
import { Sim } from '../../src/core/sim.js';
import { CHARACTERS, DIFFICULTY, AI_BASE } from '../../src/core/balance.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const ORIG = { AI_BASE: clone(AI_BASE), CHARACTERS: clone(CHARACTERS), DIFFICULTY: clone(DIFFICULTY) };
function reset() {
  for (const [name, tgt] of [['AI_BASE', AI_BASE], ['CHARACTERS', CHARACTERS], ['DIFFICULTY', DIFFICULTY]]) {
    for (const k of Object.keys(tgt)) delete tgt[k];
    Object.assign(tgt, clone(ORIG[name]));
  }
}
// ключи патча: 'base.x' | 'char.<id>.x' | 'diff.<id>.x'
function applyPatch(patch) {
  reset();
  for (const [k, v] of Object.entries(patch || {})) {
    const p = k.split('.');
    if (p[0] === 'base') AI_BASE[p[1]] = v;
    else if (p[0] === 'char') CHARACTERS[p[1]][p[2]] = v;
    else if (p[0] === 'diff') DIFFICULTY[p[1]][p[2]] = v;
  }
}

const ALL_AB = ['toxin', 'antibiotic', 'nutrient', 'viscosity'];
const ALL_TYPES = ['normal', 'cyst', 'dividing', 'flagellate', 'chemo'];
const SIZES = ['s', 'm', 'l'];
function cfgOf(seed, chars, diffs, o = {}) {
  return {
    seed, size: o.size ?? SIZES[seed % 3], unlockedTypes: ALL_TYPES, startCount: 1,
    fog: o.fog ?? (seed % 3 === 0),
    strains: chars.map((c, i) => ({ kind: 'ai', character: c, difficulty: diffs[i] ?? diffs[0], abilities: ALL_AB })),
  };
}

let curPid = null;
parentPort.on('message', (m) => {
  if (m.pid !== curPid) { applyPatch(m.patch); curPid = m.pid; }
  const s = m.spec;
  const sim = new Sim(cfgOf(s.seed, s.chars, s.diffs, s.o));
  const maxT = s.maxT || 1205;
  while (!sim.over && sim.t < maxT) sim.step();
  const over = sim.over;
  const st = sim.strains.map((x) => ({ att: x.ai.stats.attacks, up: x.ai.stats.upgrades, def: x.ai.stats.defends, caps: x.captures, losses: x.losses, cells: x.cellCount }));
  parentPort.postMessage({
    tid: m.tid, pid: m.pid, kind: s.kind, hardFirst: s.hardFirst, chars: s.chars, diffs: s.diffs,
    winner: over ? over.winner : -1, time: over && !over.timeout ? over.time : (over ? over.time : sim.t),
    timeout: !over || !!over.timeout, st,
  });
});
