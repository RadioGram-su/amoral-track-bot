// Матч: состояние, шаг симуляции (фиксированный DT), команды, туман, условия конца.
// Без DOM, без Math.random, без времени браузера: один сид → один результат.
import { DT, CELL, MICROBE, NUTRITION, TIME_LIMIT_SEC, GW, GH, DIFFICULTY } from './balance.js';
import { makeRng, hashSeed } from './rng.js';
import { buildLayout } from './map.js';
import { makeCell, growthRate, isToxic, stepEmission, canUpgrade, doUpgrade, canSpecialize, doSpecialize } from './cells.js';
import { makeColony, recomputeColony } from './colony.js';
import { makeMicrobeGrid, stepMicrobes, spawnMicrobe } from './microbes.js';
import { validateAbility, castAbility, runEffects } from './abilities.js';
import { makeAI, aiDecide } from './ai.js';
import { inFocus as focusFn } from './fog.js';

const EVENT_CAP = 600;

// cfg: { seed, cells, startCount=2, fog=false, types=['normal'], abilities=[...],
//        strains: [{ human?: bool, character?: key, diff?: key }] — индекс = id штамма }
export function createMatch(cfg) {
  const rng = makeRng(hashSeed(cfg.seed));
  const strainsCfg = cfg.strains;
  const layout = buildLayout({
    seed: cfg.seed,
    count: cfg.cells,
    strains: strainsCfg.map(() => ({ startCount: cfg.startCount ?? 2 })),
    neutralTypes: cfg.types || ['normal'],
  });
  const st = {
    seed: cfg.seed,
    fog: !!cfg.fog,
    abilitiesAvailable: cfg.abilities || [],
    t: 0,
    steps: 0,
    rng,
    nextId: 1,
    flockSeq: 1,
    cells: [],
    microbes: [],
    mgrid: makeMicrobeGrid(),
    colony: makeColony(),
    dirty: true,
    effects: [],
    viscous: { until: -1, by: -1, factor: 1 },
    strains: [],
    eliminated: [],
    cellCount: [],
    lastCombat: [],
    stats: { captures: [], lysis: 0, arrived: 0, phago: 0, casts: [], sent: [], hist: [] },
    events: [],
    pending: [],
    lostStart: false,
    result: null,
    over: false,
    nextNutr: NUTRITION.tickSec,
    nextHist: 1,
    skew: layout.skew,
    ev(c, k, d) {
      if (st.events.length < EVENT_CAP) st.events.push(Object.assign({ c, k, t: st.t }, d));
    },
    spawnMicrobe(cell, s, ang, to, flock, spd) {
      return spawnMicrobe(st, cell, s, ang, to, flock, spd);
    },
    issue(cmd) {
      return applyCommand(st, cmd);
    },
    check(cmd) {
      return validateCommand(st, cmd);
    },
    inFocus(s, x, y) {
      return focusFn(st, s, x, y);
    },
  };

  strainsCfg.forEach((sc, id) => {
    const d = sc.diff ? DIFFICULTY[sc.diff] : null;
    st.strains.push({
      id,
      human: !!sc.human,
      character: sc.character || null,
      diff: sc.diff || null,
      growMult: d ? d.growth : 1,
      nutrition: 0,
      cd: {},
      ai: null,
    });
    st.stats.casts.push(0);
    st.stats.sent.push(0);
    st.eliminated.push(false);
    st.cellCount.push(0);
    st.lastCombat.push(-100);
    if (sc.character) st.strains[id].ai = makeAI(id, sc.character, sc.diff || 'medium', rng.fork('ai' + id));
  });

  layout.cells.forEach((spec, id) => {
    const c = makeCell(id, spec);
    st.cells.push(c);
  });
  // Нейтральные клетки получают типы из пула (стартовые — обычные, для симметрии).
  st.cells.forEach((c) => {
    if (c.owner < 0 && cfg.types) c.type = layout.cells[c.id].type;
  });
  recountCells(st);
  recomputeColony(st.cells, strainsCfg.length, st.colony);
  st.dirty = false;
  return st;
}

function recountCells(st) {
  for (let s = 0; s < st.strains.length; s++) st.cellCount[s] = 0;
  for (const c of st.cells) if (c.owner >= 0) st.cellCount[c.owner]++;
  for (let s = 0; s < st.strains.length; s++) st.eliminated[s] = st.cellCount[s] === 0;
}

// ---------- Команды ----------

// cmd: {type:'send', s, from:[ids], to, share} | {type:'upgrade', s, cell} |
//      {type:'spec', s, cell, spec} | {type:'ability', s, id, target}
export function validateCommand(st, cmd) {
  const s = cmd.s;
  if (cmd.type === 'send') {
    const target = st.cells[cmd.to];
    if (!target) return { ok: false, reason: 'нет цели' };
    const share = cmd.share ?? 0.5;
    const sends = [];
    let toxicSkipped = false;
    for (const id of cmd.from) {
      const c = st.cells[id];
      if (!c || c.owner !== s || c.id === target.id) continue;
      if (isToxic(st, c)) {
        toxicSkipped = true;
        continue;
      }
      const n = Math.floor(c.garrison * share + 1e-9);
      if (n >= 1) sends.push({ from: id, n });
    }
    if (sends.length === 0) {
      return { ok: false, reason: toxicSkipped ? 'клетка отравлена' : 'нечего отправлять' };
    }
    return { ok: true, sends };
  }
  if (cmd.type === 'upgrade') return canUpgrade(st.cells[cmd.cell], s);
  if (cmd.type === 'spec') return canSpecialize(st.cells[cmd.cell], s);
  if (cmd.type === 'ability') {
    if (!st.abilitiesAvailable.includes(cmd.id)) return { ok: false, reason: 'способность не открыта' };
    return validateAbility(st, s, cmd.id, cmd.target);
  }
  return { ok: false, reason: 'неизвестная команда' };
}

export function applyCommand(st, cmd) {
  const v = validateCommand(st, cmd);
  if (!v.ok) return v;
  if (cmd.type === 'send') {
    const target = cmd.to;
    for (const { from, n } of v.sends) {
      const c = st.cells[from];
      c.garrison -= n;
      c.queue.push({ to: target, n, flock: st.flockSeq++, s: cmd.s });
      st.stats.sent[cmd.s] += n;
      st.ev(from, 'send', { to: target, n });
    }
  } else if (cmd.type === 'upgrade') {
    doUpgrade(st, st.cells[cmd.cell]);
  } else if (cmd.type === 'spec') {
    doSpecialize(st, st.cells[cmd.cell], cmd.spec);
  } else if (cmd.type === 'ability') {
    castAbility(st, cmd.s, cmd.id, cmd.target);
  }
  return v;
}

// Публичный вход для игрока: проверка сразу (для UI), исполнение на следующем шаге.
export function command(st, cmd) {
  const v = validateCommand(st, cmd);
  if (!v.ok) return v;
  st.pending.push(cmd);
  return v;
}

export { inFocus } from './fog.js';

// ---------- Шаг ----------

function computeSymbionts(st) {
  for (const c of st.cells) c.symBoost = false;
  for (const sym of st.cells) {
    if (sym.spec !== 'symbiont' || sym.owner < 0) continue;
    for (const o of st.cells) {
      if (o === sym || o.owner !== sym.owner) continue;
      const dx = o.x - sym.x;
      const dy = o.y - sym.y;
      if (dx * dx + dy * dy <= CELL.symbiontRange * CELL.symbiontRange) o.symBoost = true;
    }
  }
}

function phago(st, c) {
  if (c.spec !== 'phago' || c.owner < 0) return;
  if (c.phagoCd > 0) c.phagoCd -= DT;
  if (c.phagoCd > 0) return;
  const R2 = MICROBE.phagoRange * MICROBE.phagoRange;
  let best = null;
  let bd = Infinity;
  for (const m of st.microbes) {
    if (m.dead || m.s === c.owner) continue;
    const dx = m.x - c.x;
    const dy = m.y - c.y;
    const d2 = dx * dx + dy * dy;
    if (d2 <= R2 && d2 < bd) {
      bd = d2;
      best = m;
    }
  }
  if (best) {
    best.dead = true;
    c.phagoCd = MICROBE.phagoCooldown;
    c.phagoAt = { x: best.x, y: best.y, t: st.t };
    st.stats.phago++;
    st.ev(c.id, 'phago', { x: best.x, y: best.y });
  }
}

function checkEnd(st) {
  if (st.result) return;
  const alive = [];
  for (let s = 0; s < st.strains.length; s++) if (st.cellCount[s] > 0) alive.push(s);
  const humans = st.strains.filter((x) => x.human);
  if (st.t >= TIME_LIMIT_SEC) {
    // Затяжной бой: побеждает штамм с наибольшей площадью колоний (ничья при равенстве).
    const area = st.colony.counts;
    let best = -1;
    let bestN = -1;
    let tie = false;
    for (let s = 0; s < st.strains.length; s++) {
      const n = area[s] || 0;
      if (st.cellCount[s] === 0) continue;
      if (n > bestN) {
        bestN = n;
        best = s;
        tie = false;
      } else if (n === bestN) tie = true;
    }
    const winner = tie || best < 0 ? null : best;
    st.result = { winner, win: humans.length > 0 && winner === humans[0].id, reason: 'time', t: st.t };
  } else if (humans.length) {
    const h = humans[0].id;
    if (!alive.includes(h)) st.result = { winner: alive[0] ?? null, win: false, reason: 'lose', t: st.t };
    else if (alive.length === 1) st.result = { winner: h, win: true, reason: 'win', t: st.t };
  } else if (alive.length <= 1) {
    st.result = { winner: alive[0] ?? null, win: false, reason: 'last', t: st.t };
  }
  if (st.result) st.over = true;
}

export function step(st) {
  if (st.over) return;
  // 1. Команды игрока, накопленные с прошлого шага.
  if (st.pending.length) {
    for (const cmd of st.pending) applyCommand(st, cmd);
    st.pending.length = 0;
  }
  // 2. Колонии (пересчёт только при изменениях).
  if (st.dirty) {
    recomputeColony(st.cells, st.strains.length, st.colony);
    st.dirty = false;
  }
  recountCells(st);
  // 3. ИИ: решения раз в 0.8–1.5 с (джиттер), видит только фокус.
  // Порядок обхода вращается по номеру шага: нет систематического первого хода у штамма 0.
  const ns = st.strains.length;
  const soff = st.steps % ns;
  for (let k = 0; k < ns; k++) {
    const strain = st.strains[(k + soff) % ns];
    if (strain.ai && st.t >= strain.ai.next) aiDecide(st, strain.id);
  }
  // 4. Отложенные эффекты, симбионты.
  runEffects(st);
  computeSymbionts(st);
  // 5. Рост, выпуск, фагоциты.
  const nc = st.cells.length;
  const coff = st.steps % nc;
  for (let k = 0; k < nc; k++) {
    const c = st.cells[(k + coff) % nc];
    if (c.owner >= 0 && !isToxic(st, c) && c.garrison < c.cap) {
      c.garrison = Math.min(c.cap, c.garrison + growthRate(st, c) * DT);
    }
    stepEmission(st, c);
    phago(st, c);
  }
  // 6. Микробы: движение, лизис, прибытие.
  stepMicrobes(st);
  // 7. Питание и история.
  if (st.t + 1e-9 >= st.nextNutr) {
    const total = GW * GH;
    for (const strain of st.strains) {
      const pct = (st.colony.counts[strain.id] / total) * 100;
      strain.nutrition = Math.min(NUTRITION.max, strain.nutrition + Math.floor(pct / NUTRITION.perPct));
    }
    st.nextNutr += NUTRITION.tickSec;
  }
  if (st.t + 1e-9 >= st.nextHist) {
    const row = { t: +st.t.toFixed(2), garrison: [], cells: [], micro: [] };
    for (const strain of st.strains) {
      const s = strain.id;
      let g = 0;
      for (const c of st.cells) if (c.owner === s) g += Math.floor(c.garrison);
      row.garrison.push(g);
      row.cells.push(st.cellCount[s]);
      row.micro.push(0);
    }
    for (const m of st.microbes) row.micro[m.s]++;
    st.stats.hist.push(row);
    st.nextHist += 1;
  }
  st.t += DT;
  st.steps++;
  // Итог считается по счётчикам конца шага (захваты этого шага уже учтены).
  recountCells(st);
  checkEnd(st);
}

// Полный снимок для проверки детерминизма.
export function checksum(st) {
  let h = 2166136261;
  const mix = (v) => {
    h ^= Math.round(v * 1000) | 0;
    h = Math.imul(h, 16777619) >>> 0;
  };
  for (const c of st.cells) {
    mix(c.owner);
    mix(c.garrison);
    mix(c.level);
  }
  for (const m of st.microbes) {
    mix(m.x);
    mix(m.y);
  }
  mix(st.steps);
  return h >>> 0;
}

export function cellsOf(st, s) {
  return st.cells.filter((c) => c.owner === s);
}

