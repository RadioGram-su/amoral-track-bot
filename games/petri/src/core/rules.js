// Общие правила-формулы (без состояния), чтобы sim.js и ai.js не импортировали друг друга.
import { B } from './balance.js';

export function cellCap(c) { return B.capacity[c.level]; }
export function cellDefense(c) {
  return B.types[c.type].def * (c.spec === 'capsule' ? B.capsule.def : 1);
}
export function colonyWeight(c) {
  const r = c.owner >= 0 ? B.colonyR[c.level] : B.neutralColonyR[c.level];
  return r * r;
}
export function baseGrowth(c) {
  let r = B.types[c.type].growth * B.levelGrowth[c.level];
  if (c.spec === 'capsule') r *= B.capsule.growth;
  return r;
}
