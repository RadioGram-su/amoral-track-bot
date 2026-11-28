// Способности: проверка цели и стоимости, применение (антибиотик — с задержкой падения капли).
import { ABILITIES, CELL } from './balance.js';
import { isToxic } from './cells.js';

export function abilityDef(id) {
  return ABILITIES[id];
}

// target: cellId | {x, y} | null. Возвращает {ok, reason}.
export function validateAbility(st, s, id, target) {
  const def = ABILITIES[id];
  if (!def) return { ok: false, reason: 'нет такой способности' };
  const strain = st.strains[s];
  if ((strain.cd[id] ?? -1) > st.t) {
    return { ok: false, reason: 'перезарядка ' + Math.ceil(strain.cd[id] - st.t) + ' с' };
  }
  if (strain.nutrition < def.cost) {
    return { ok: false, reason: 'не хватает питания', missing: Math.ceil(def.cost - strain.nutrition) };
  }
  if (id === 'toxin') {
    const c = typeof target === 'number' ? st.cells[target] : null;
    if (!c || c.owner < 0 || c.owner === s) return { ok: false, reason: 'цель — чужая клетка' };
    if (isToxic(st, c)) return { ok: false, reason: 'клетка уже отравлена' };
  }
  if (id === 'nutrient') {
    const c = typeof target === 'number' ? st.cells[target] : null;
    if (!c || c.owner !== s) return { ok: false, reason: 'цель — своя клетка' };
  }
  if (id === 'antibiotic') {
    if (!target || typeof target !== 'object') return { ok: false, reason: 'укажи точку' };
  }
  return { ok: true };
}

export function castAbility(st, s, id, target) {
  const def = ABILITIES[id];
  const strain = st.strains[s];
  strain.nutrition -= def.cost;
  strain.cd[id] = st.t + def.cd;
  st.stats.casts[s]++;
  if (id === 'toxin') {
    const c = st.cells[target];
    c.toxinUntil = st.t + def.dur;
    st.ev(c.id, 'toxin', { s });
  } else if (id === 'nutrient') {
    const c = st.cells[target];
    c.garrison = Math.min(c.garrison + def.add, c.cap + CELL.overflow);
    st.ev(c.id, 'nutrient', {});
  } else if (id === 'antibiotic') {
    st.effects.push({ at: st.t + def.delay, kind: 'antibiotic', x: target.x, y: target.y, s });
    st.ev(-1, 'drop', { x: target.x, y: target.y });
  } else if (id === 'viscosity') {
    st.viscous = { until: st.t + def.dur, by: s, factor: def.factor };
    st.ev(-1, 'viscosity', { s });
  }
}

// Отложенные эффекты (падение антибиотика).
export function runEffects(st) {
  const def = ABILITIES.antibiotic;
  for (let i = st.effects.length - 1; i >= 0; i--) {
    const e = st.effects[i];
    if (e.at > st.t) continue;
    st.effects.splice(i, 1);
    const r2 = def.radius * def.radius;
    for (const m of st.microbes) {
      if (m.dead || m.s === e.s) continue;
      const dx = m.x - e.x;
      const dy = m.y - e.y;
      if (dx * dx + dy * dy <= r2 && st.rng.next() < def.microbeKill) {
        m.dead = true;
        st.ev(-1, 'lysis', { x: m.x, y: m.y, s: m.s });
      }
    }
    for (const c of st.cells) {
      if (c.owner === e.s) continue;
      const dx = c.x - e.x;
      const dy = c.y - e.y;
      if (dx * dx + dy * dy <= r2) {
        c.garrison *= 1 - def.garrisonKill;
        c.hit = st.t;
        c.hitAng = Math.atan2(dy, dx);
      }
    }
    st.ev(-1, 'ring', { x: e.x, y: e.y, r: def.radius });
  }
}
