// ИИ штамма: решения раз в 0.8–1.5 с, видит только свой фокус (если туман включён).
// Оценка цели = ценность / стоимость (гарнизон с защитой и приростом за путь + расстояние).
// Атака — при запасе захвата ≥ margin характера, либо синхронный удар с нескольких клеток.
// Оборона — подкрепления в угрожаемую клетку. Экономика — апгрейды и специализация.
// Способности — по приоритетам (защита, антибиотик на скопление, токсин на быстрорастущих).
import { CHARACTERS, DIFFICULTY, CELL, MICROBE } from './balance.js';
import { isToxic, growthRate, defenseOf } from './cells.js';
import { inFocus } from './fog.js';

export function makeAI(id, character, diff, rng) {
  const df = DIFFICULTY[diff];
  return {
    id,
    ch: CHARACTERS[character],
    df,
    rng,
    next: rng.range(df.period[0], df.period[1]) * 0.5,
    mem: [],
    hits: {},   // цель → {t, n}: когда и сколько отправили на невидимую клетку
  };
}

const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

function updateKnowledge(st, s, ai) {
  if (ai.mem.length === 0) {
    // Нераскрытые клетки ИИ считает нейтральными с запасом (60% вместимости): без этого в тумане
    // расширение невозможно — дальние клетки никогда не попадают в фокус.
    for (const c of st.cells) ai.mem.push({ owner: -1, garrison: Math.round(CELL.cap[c.level] * 0.6), seen: -100 });
  }
  for (const c of st.cells) {
    const visible = c.owner === s || inFocus(st, s, c.x, c.y);
    if (visible) {
      ai.mem[c.id] = { owner: c.owner, garrison: c.garrison, seen: st.t };
    } else if (ai.hits[c.id] && st.t - ai.hits[c.id].t > 10) {
      // Невидимая клетка и наш удар не взял её: гарнизон не меньше отправленного объёма.
      const m = ai.mem[c.id];
      m.garrison = Math.min(CELL.cap[c.level], Math.max(m.garrison, Math.round(ai.hits[c.id].n * 1.1)));
    }
  }
}

// Прогноз гарнизона клетки к моменту прибытия через eta (с ошибкой по сложности).
function predict(st, ai, c, eta) {
  const m = ai.mem[c.id];
  let g;
  if (c.owner === ai.id) g = c.garrison;
  else if (m.owner >= 0) {
    g = m.garrison + (st.t - m.seen + eta) * 1.0;
    g = Math.min(g, CELL.cap[c.level]);
  } else {
    g = m.garrison;
  }
  return Math.max(0, g * (1 + ai.df.err * (ai.rng.next() * 2 - 1)));
}

function sortedOwn(st, s, x, y) {
  return st.cells
    .filter((c) => c.owner === s && !isToxic(st, c))
    .map((c) => ({ c, d: dist(c.x, c.y, x, y) }))
    .sort((a, b) => a.d - b.d);
}

export function aiDecide(st, s) {
  const strain = st.strains[s];
  const ai = strain.ai;
  const ch = ai.ch;
  const df = ai.df;
  const R = ai.rng;
  ai.next = st.t + R.range(df.period[0], df.period[1]);
  updateKnowledge(st, s, ai);
  const issue = (cmd) => {
    if (st.check(cmd).ok) st.issue(cmd);
  };

  // Угрозы: сколько чужих и своих стаек летит в каждую свою клетку.
  const inc = new Array(st.cells.length).fill(0);
  const incEta = new Array(st.cells.length).fill(0);
  const incOwn = new Array(st.cells.length).fill(0);
  for (const m of st.microbes) {
    if (m.dead) continue;
    if (m.s === s) {
      incOwn[m.to]++;
    } else if (st.cells[m.to].owner === s && inFocus(st, s, m.x, m.y)) {
      inc[m.to]++;
      const d = dist(m.x, m.y, st.cells[m.to].x, st.cells[m.to].y);
      incEta[m.to] = Math.max(incEta[m.to], d / MICROBE.speed);
    }
  }

  // 1. Оборона: клетка проигрывает прогнозу — подкрепляем из тыла.
  let did = false;
  for (const c of st.cells) {
    if (did || c.owner !== s || inc[c.id] < 3) continue;
    const eta = incEta[c.id] || 2;
    const g = c.garrison + growthRate(st, c) * eta - inc[c.id] / defenseOf(c) + incOwn[c.id];
    if (g >= 2) continue;
    const src = sortedOwn(st, s, c.x, c.y).find((e) => e.c.id !== c.id && inc[e.c.id] === 0 && e.c.garrison >= 12 && e.d < 520);
    if (src) {
      issue({ type: 'send', s, from: [src.c.id], to: c.id, share: 0.6 });
      did = true;
    }
  }

  // 2. Экономика: апгрейды в безопасности, специализация на уровне 3.
  const own = st.cells.filter((c) => c.owner === s);
  if (!did) {
    for (const c of own) {
      if (c.level >= 3 || inc[c.id] > 0) continue;
      const cost = CELL.upgradeCost[c.level];
      if (c.garrison >= cost + ch.upgradeReserve) {
        issue({ type: 'upgrade', s, cell: c.id });
        break;
      }
    }
  }
  for (const c of own) {
    if (c.level < 3 || c.spec || c.garrison < CELL.specCost + 8) continue;
    let nearest = Infinity;
    let nb = 0;
    for (const o of st.cells) {
      if (o === c) continue;
      const d = dist(c.x, c.y, o.x, o.y);
      if (o.owner !== s && o.owner !== -1 && d < nearest && inFocus(st, s, o.x, o.y)) nearest = d;
      if (o.owner === s && d <= CELL.symbiontRange) nb++;
    }
    let spec;
    if (nearest < 420) spec = ch.hotBonus > 1 ? 'phago' : 'capsule';
    else if (nb >= 2) spec = 'symbiont';
    else spec = 'capsule';
    issue({ type: 'spec', s, cell: c.id, spec });
    break;
  }

  // 3. Атака.
  // Фаза роста: до openAt характер не атакует (кроме ответа на угрозу выше).
  if (!ch.passive && st.t >= ch.openAt) {
    let best = null;
    const typeBonus = (t) => (t === 'dividing' ? 6 : t === 'chemo' ? 3 : t === 'flagellate' ? 2 : t === 'cyst' ? 1 : 0);
    for (const t of st.cells) {
      if (t.owner === s || !ai.mem[t.id]) continue;
      const known = ai.mem[t.id];
      // Атакуем только из клеток, набравших долю вместимости (или насыщенных): ИИ растит клетки.
      // Эскалация: затянувшийся бой (>5 мин) — ИИ торопится, порог источника и запас вдвое ниже.
      const esc = st.t > 300 ? 0.5 : 1;
      const srcs = sortedOwn(st, s, t.x, t.y).filter((e) => e.d < 900 && (e.c.garrison >= ch.minSource * esc * e.c.cap || e.c.garrison >= e.c.cap * 0.9));
      if (srcs.length === 0) continue;
      const dAvg = srcs[0].d;
      const eta = dAvg / (MICROBE.speed * 0.9) + srcs[0].c.queue.reduce((a, q) => a + q.n, 0) / 10;
      const g = predict(st, ai, t, eta);
      const need = g * defenseOf(t) * (1 + ch.attackMargin * esc + df.extraMargin) + 1;
      // Группа источников: ближайшие, суммарно достаточные для удара.
      let group = [];
      let avail = 0;
      for (const e of srcs) {
        const have = e.c.garrison * ch.attackShare;
        if (have < 1) continue;
        group.push(e);
        avail += have;
        if (avail >= need || group.length >= 6) break;
      }
      if (avail < need) continue;
      // Синхронный удар нужен только когда одна клетка не справляется; предпочитаем одиночные.
      const hot = st.t - st.lastCombat[known.owner] < 25 && known.owner >= 0 ? ch.hotBonus : 1;
      const weak = g < t.cap * 0.3 ? 1.4 : 1;
      const value = (10 + t.level * 6 + typeBonus(t.type) + (t.spec ? 3 : 0)) * hot * weak;
      const cost = need + dAvg / 30 + group.length * 4;
      const score = value / cost;
      // Насыщенная клетка (≥90% вместимости) растёт впустую — атакует почти при любой оценке.
      const saturated = group.some((e) => e.c.garrison >= e.c.cap * 0.9);
      const minScore = saturated ? 0.03 : ch.minScore * (1 + df.extraMargin);
      if (score < minScore) continue;
      if (!best || score > best.score) best = { t, group, need, score, g };
    }
    if (best && best.group.length > 0) {
      // Не дублируем удар: если уже летит достаточно — пропускаем.
      const already = incOwn[best.t.id];
      if (already < best.need * 0.8) {
        // Удар массой: источники отдают долю характера, а не ровно требуемое. Минимальный удар
        // даёт тонкий излишек после захвата — его тут же отбивают, и бой превращается в блуждание.
        let n = 0;
        for (const e of best.group) {
          if (st.check({ type: 'send', s, from: [e.c.id], to: best.t.id, share: ch.attackShare }).ok) n += Math.floor(e.c.garrison * ch.attackShare);
          issue({ type: 'send', s, from: [e.c.id], to: best.t.id, share: ch.attackShare });
        }
        if (n > 0) ai.hits[best.t.id] = { t: st.t, n: Math.max(n, ai.hits[best.t.id]?.n ?? 0) };
        ai.lastAttack = st.t;
      }
    }
  }

  // 5. Натиск: затянувшийся бой в тумане — ИИ давно не атаковал, бьёт сильнейшим источником по
  // ближайшей чужой клетке (даже невидимой). Иначе стороны стоят друг против друга вечно.
  if (!ch.passive && st.t > 240 && st.t - (ai.lastAttack ?? -100) > 30) {
    const src = own.filter((c) => c.garrison >= 20 && !isToxic(st, c)).sort((a, b) => b.garrison - a.garrison)[0];
    if (src) {
      let tgt = null;
      let td = Infinity;
      for (const t of st.cells) {
        if (t.owner === s) continue;
        const d = dist(src.x, src.y, t.x, t.y);
        if (d < td) {
          td = d;
          tgt = t;
        }
      }
      if (tgt) {
        issue({ type: 'send', s, from: [src.id], to: tgt.id, share: 1 });
        ai.hits[tgt.id] = { t: st.t, n: Math.floor(src.garrison) };
        ai.lastAttack = st.t;
      }
    }
  }

  // 4. Способности: приоритет — защита, затем скопления врага и токсин на быстрорастущих.
  if (R.next() < df.abilityChance) {
    const p = strain.nutrition;
    const ready = (id) => (strain.cd[id] ?? -1) <= st.t;
    const abil = st.abilitiesAvailable;
    let cast = null;
    const threatened = st.cells.find((c) => c.owner === s && inc[c.id] >= 6 && c.garrison < 18);
    if (abil.includes('nutrient') && threatened && ready('nutrient') && p >= 30) {
      cast = { type: 'ability', s, id: 'nutrient', target: threatened.id };
    }
    if (!cast && abil.includes('viscosity') && ready('viscosity') && p >= 50) {
      let incoming = 0;
      // Только видимые стайки: ИИ не жульничает с туманом.
      for (const m of st.microbes) if (!m.dead && m.s !== s && st.cells[m.to].owner === s && inFocus(st, s, m.x, m.y)) incoming++;
      if (incoming >= 25) cast = { type: 'ability', s, id: 'viscosity', target: null };
    }
    if (!cast && !ch.passive && abil.includes('antibiotic') && ready('antibiotic') && p >= 40) {
      let bestP = null;
      let bestN = 0;
      for (let i = 0; i < st.microbes.length; i += 3) {
        const pm = st.microbes[i];
        if (pm.dead || !inFocus(st, s, pm.x, pm.y)) continue;
        let n = 0;
        for (const m of st.microbes) {
          if (m.dead || m.s === s || !inFocus(st, s, m.x, m.y)) continue;
          if (dist(m.x, m.y, pm.x, pm.y) <= ABILITY_R) n++;
        }
        if (n > bestN) {
          bestN = n;
          bestP = pm;
        }
      }
      if (bestP && bestN >= 14 && own.some((c) => dist(c.x, c.y, bestP.x, bestP.y) < 500)) {
        cast = { type: 'ability', s, id: 'antibiotic', target: { x: bestP.x, y: bestP.y } };
      }
    }
    if (!cast && !ch.passive && abil.includes('toxin') && ready('toxin') && p >= 25) {
      let bt = null;
      let bv = 0;
      for (const t of st.cells) {
        if (t.owner < 0 || t.owner === s || isToxic(st, t)) continue;
        if (!inFocus(st, s, t.x, t.y)) continue;
        const near = own.some((c) => c.garrison >= 12 && dist(c.x, c.y, t.x, t.y) < 500);
        if (!near) continue;
        const v = growthRate(st, t) * (t.garrison + 5);
        if (v > bv) {
          bv = v;
          bt = t;
        }
      }
      if (bt && bv > 12) cast = { type: 'ability', s, id: 'toxin', target: bt.id };
    }
    if (cast) issue(cast);
  }
}

const ABILITY_R = 180;
