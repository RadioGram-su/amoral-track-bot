// Правила клеток: рост, гарнизон, выпуск стайки, прибытие, захват, апгрейды.
import { CELL, TYPES, DT, SPECS } from './balance.js';

export const capOf = (level) => CELL.cap[level];

export function makeCell(id, spec) {
  return {
    id,
    x: spec.x,
    y: spec.y,
    owner: spec.owner,
    level: spec.level,
    cap: CELL.cap[spec.level],
    type: spec.type,
    spec: null,
    garrison: spec.garrison,
    start: !!spec.start,
    toxinUntil: -1,
    queue: [],          // очередь выпусков: {to, n, flock, s}
    emitAcc: 0,
    phagoCd: 0,
    phagoAt: null,      // {x, y, t} — для анимации ложноножки
    symBoost: false,
    hit: -1,            // время последнего удара (для вмятины)
    hitAng: 0,
  };
}

export const cellRadius = (level) => CELL.radius[level];
export const isToxic = (st, c) => c.toxinUntil > st.t;
export const defenseOf = (c) => TYPES[c.type].def * (c.spec === 'capsule' ? CELL.capsuleDef : 1);

export function growthRate(st, c) {
  const T = TYPES[c.type];
  let r = T.grow * (1 + CELL.growPerLevel * (c.level - 1));
  if (c.symBoost) r *= CELL.symbiontBonus;
  if (c.spec === 'capsule') r *= CELL.capsuleGrow;
  if (c.owner >= 0) r *= st.strains[c.owner].growMult;
  return r;
}

// Прибытие одного микроба в клетку.
export function arrive(st, c, mic) {
  if (c.owner === mic.s) {
    if (c.garrison < c.cap) c.garrison += 1;
    st.ev(c.id, 'arrive', { s: mic.s, ang: Math.atan2(mic.y - c.y, mic.x - c.x) });
    return;
  }
  const d = defenseOf(c);
  c.garrison -= 1 / d;
  c.hit = st.t;
  c.hitAng = Math.atan2(mic.y - c.y, mic.x - c.x);
  st.ev(c.id, 'arrive', { s: mic.s, ang: c.hitAng });
  if (c.garrison < 0) {
    const surplus = -c.garrison * d;
    capture(st, c, mic.s, surplus);
  }
}

export function capture(st, c, s, surplus) {
  const prev = c.owner;
  if (prev === 0 && c.start && st.strains[0].human) st.lostStart = true;
  c.owner = s;
  c.level = Math.max(1, c.level - 1);
  c.cap = CELL.cap[c.level];
  c.spec = null;
  c.queue.length = 0;
  c.toxinUntil = -1;
  c.garrison = Math.min(surplus, c.cap);
  c.emitAcc = 0;
  st.dirty = true;
  st.lastCombat[s] = st.t;
  if (prev >= 0) st.lastCombat[prev] = st.t;
  st.stats.captures.push({ t: st.t, cell: c.id, s, prev });
  st.ev(c.id, 'capture', { s, prev });
}

export function canUpgrade(c, s) {
  if (c.owner !== s) return { ok: false, reason: 'не твоя клетка' };
  if (c.level >= 3) return { ok: false, reason: 'максимальный уровень' };
  const cost = CELL.upgradeCost[c.level];
  if (c.garrison < cost) return { ok: false, reason: 'не хватает микробов', missing: Math.ceil(cost - c.garrison) };
  return { ok: true, cost };
}

export function doUpgrade(st, c) {
  const cost = CELL.upgradeCost[c.level];
  c.garrison -= cost;
  c.level += 1;
  c.cap = CELL.cap[c.level];
  st.dirty = true;
  st.ev(c.id, 'levelup', { level: c.level });
}

export function canSpecialize(c, s) {
  if (c.owner !== s) return { ok: false, reason: 'не твоя клетка' };
  if (c.level < 3) return { ok: false, reason: 'нужен уровень 3' };
  if (c.spec) return { ok: false, reason: 'уже специализирована' };
  if (c.garrison < CELL.specCost) return { ok: false, reason: 'не хватает микробов', missing: Math.ceil(CELL.specCost - c.garrison) };
  return { ok: true };
}

export function doSpecialize(st, c, spec) {
  c.garrison -= CELL.specCost;
  c.spec = spec;
  st.ev(c.id, 'spec', { spec, name: SPECS[spec].name });
}

// Очередь выпуска: до 10 микробов/с из мембраны, пока клетка не токсична.
export function stepEmission(st, c) {
  if (c.queue.length === 0 || c.owner < 0) return;
  if (isToxic(st, c)) return;
  c.emitAcc = Math.min(1.5, c.emitAcc + DT * CELL.emitRate);
  while (c.emitAcc >= 1 && c.queue.length > 0) {
    c.emitAcc -= 1;
    const item = c.queue[0];
    const target = st.cells[item.to];
    const ang = Math.atan2(target.y - c.y, target.x - c.x) + st.rng.range(-0.25, 0.25);
    st.spawnMicrobe(c, item.s, ang, item.to, item.flock, TYPES[c.type].speed || 1);
    st.ev(c.id, 'emit', { ang, s: item.s });
    item.n -= 1;
    if (item.n <= 0) c.queue.shift();
  }
}
