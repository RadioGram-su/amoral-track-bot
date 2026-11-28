// ИИ штамма. Видит только то, что в его фокусе (если туман включён), отдаёт обычные команды.
import { B } from './balance.js';
import { makeRng, hashSeed } from './rng.js';
import { cellCap, cellDefense, baseGrowth } from './rules.js';

const NEUTRAL_PRIOR = [0, 8.5, 16, 25];

function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

// расстояние от точки до отрезка (для фагоцитов на пути)
function segDist(px, py, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay;
  const L2 = vx * vx + vy * vy || 1;
  let t = ((px - ax) * vx + (py - ay) * vy) / L2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(ax + vx * t - px, ay + vy * t - py);
}

export class AIController {
  constructor(sim, strain, personality, difficulty) {
    this.strain = strain;
    this.pers = personality;
    this.diff = difficulty;
    this.P = B.personality[personality] || B.personality.balanced;
    this.D = B.difficulty[difficulty] || B.difficulty.medium;
    this.rng = makeRng(hashSeed(`${sim.seed}:ai:${strain}:${personality}:${difficulty}`));
    this.next = 0.6 + this.rng() * 0.9;
    this.plans = [];
    this.mem = new Map();
    this.lastAttackOn = new Map();
    this.log = []; // последние решения (для отладки/README)
  }

  update(sim) {
    if (this.plans.length) {
      for (let i = this.plans.length - 1; i >= 0; i--) {
        const p = this.plans[i];
        if (p.at > sim.time) continue;
        this.plans.splice(i, 1);
        const c = sim.cells[p.from];
        if (c.owner !== this.strain) continue;
        const avail = Math.floor(c.garrison) - sim.pendingOut(c) - 1;
        const n = Math.min(p.count, avail);
        if (n >= 2) sim.command({ type: 'send', strain: this.strain, from: [p.from], to: p.to, count: n });
      }
    }
    if (sim.time >= this.next) {
      this.think(sim);
      const [a, b] = this.D.think;
      this.next = sim.time + a + this.rng() * (b - a);
    }
  }

  // что штамм знает о клетке
  see(sim, c) {
    const me = this.strain;
    if (c.owner === me) return { owner: me, level: c.level, type: c.type, spec: c.spec, g: c.garrison, visible: true, toxin: c.toxin };
    const vis = !sim.fog || sim.visibleTo(me, c.x, c.y);
    if (vis) {
      this.mem.set(c.id, { owner: c.owner, g: c.garrison, t: sim.time, spec: c.spec, type: c.type, level: c.level });
      const noise = this.D.noise * (this.rng() + this.rng() - 1);
      return { owner: c.owner, level: c.level, type: c.type, spec: c.spec, g: Math.max(0, c.garrison * (1 + noise)), visible: true, toxin: c.toxin, outbox: c.outbox.length > 0 };
    }
    // вне фокуса: видны (размыто) положение, цвет и размер, но не гарнизон и не специализация
    const m = this.mem.get(c.id);
    let g;
    if (m && m.owner === c.owner) {
      g = m.g + (c.owner >= 0 ? baseGrowth({ type: m.type, level: c.level, spec: m.spec }) * (sim.time - m.t) : 0);
      g = Math.min(g, Math.max(m.g, cellCap(c)));
    } else g = c.owner < 0 ? NEUTRAL_PRIOR[c.level] : cellCap(c) * 0.6 + 8;
    return { owner: c.owner, level: c.level, type: m ? m.type : 'normal', spec: m && m.owner === c.owner ? m.spec : null, g, visible: false, toxin: 0 };
  }

  think(sim) {
    const me = this.strain;
    const P = this.P, D = this.D;
    const cells = sim.cells;
    const n = cells.length;
    const now = sim.time;
    const my = cells.filter((c) => c.owner === me);
    if (!my.length) return;
    const view = cells.map((c) => this.see(sim, c));

    // --- потоки в среде ---
    const incHost = new Float64Array(n), incOwn = new Float64Array(n), incOther = new Float64Array(n);
    const etaSum = new Float64Array(n);
    const srcCount = new Map();
    const vis = [];
    for (let i = 0; i < sim.mhi; i++) {
      if (!sim.malive[i] || sim.mdie[i] > 0) continue;
      const t = sim.mt[i], s = sim.ms[i];
      if (s === me) { incOwn[t]++; continue; }
      if (sim.fog && !sim.visibleTo(me, sim.mx[i], sim.my[i])) continue;
      vis.push(sim.mx[i], sim.my[i]);
      if (cells[t].owner === me) {
        incHost[t]++;
        const d = Math.hypot(cells[t].x - sim.mx[i], cells[t].y - sim.my[i]);
        etaSum[t] += d / (B.speed * sim.mspd[i]);
        const k = t * 64 + sim.msrc[i];
        srcCount.set(k, (srcCount.get(k) || 0) + 1);
      } else if (cells[t].owner !== s) incOther[t]++;
    }

    // --- оценка своих клеток ---
    const info = new Map();
    const elapsed = now;
    const imp = Math.min(B.impatience.max, Math.max(0, (elapsed - B.impatience.start) / 60 * B.impatience.perMin));
    for (const c of my) {
      let threat = 0, near = Infinity;
      for (let k = 0; k < n; k++) {
        const v = view[k];
        if (v.owner < 0 || v.owner === me) continue;
        const d = dist(c, cells[k]);
        near = Math.min(near, d);
        if (d < 700) threat += v.g * (1 - d / 700);
      }
      threat /= cellDefense(c);
      const pend = sim.pendingOut(c);
      const home = near < 700 ? cellCap(c) * P.homeFrac : 0;
      const reserve = Math.max(3, home, P.reserve * threat * (1 - imp * 0.5)) + (incHost[c.id] > 0 ? incHost[c.id] / cellDefense(c) : 0);
      info.set(c.id, { c, threat, pend, reserve, surplus: Math.floor(c.garrison - pend - reserve), doomed: false, rate: sim.growthRate(c) });
    }

    const wasting = my.filter((c) => c.garrison >= cellCap(c) * 0.95).length / my.length;
    const ability = (p) => this.rng() < D.ability * p;

    // ================= 1. ОБОРОНА =================
    for (const c of my) {
      const h = incHost[c.id];
      if (h <= 0) continue;
      const I = info.get(c.id);
      const eta = etaSum[c.id] / h;
      const def = cellDefense(c);
      const predicted = c.garrison - I.pend + I.rate * eta + incOwn[c.id] - h / def;
      if (predicted >= 3) continue;
      let need = 5 - predicted;
      const helpers = my.filter((o) => o !== c).sort((a, b) => dist(a, c) - dist(b, c));
      for (const o of helpers) {
        if (need <= 0) break;
        const J = info.get(o.id);
        if (incHost[o.id] > 0) continue;
        const t = dist(o, c) / (B.speed * B.types[o.type].speed) * 1.1;
        if (t > eta + 1.5) continue;
        const give = Math.min(J.surplus, Math.ceil(need * 1.15));
        if (give >= 2) {
          sim.command({ type: 'send', strain: me, from: [o.id], to: c.id, count: give });
          J.surplus -= give;
          need -= give;
        }
      }
      if (need > 0) {
        // способности в обороне
        const src = this.mainSource(srcCount, c.id);
        if (src >= 0 && view[src].outbox && sim.abilityReady(me, 'toxin') && ability(1)) {
          sim.command({ type: 'ability', strain: me, ability: 'toxin', target: src });
          need -= 6;
        } else if (h >= 16 && eta > 1.4 && sim.abilityReady(me, 'viscosity') && ability(1)) {
          sim.command({ type: 'ability', strain: me, ability: 'viscosity' });
          need -= 8;
        } else if (need <= B.abilities.nutrient.amount + 2 && sim.abilityReady(me, 'nutrient') && ability(1)) {
          sim.command({ type: 'ability', strain: me, ability: 'nutrient', target: c.id });
          need -= B.abilities.nutrient.amount;
        } else if (h >= 14 && sim.abilityReady(me, 'antibiotic') && ability(0.8)) {
          const p = this.swarmCenter(sim, c.id);
          if (p) { sim.command({ type: 'ability', strain: me, ability: 'antibiotic', x: p.x, y: p.y }); need -= h * 0.3; }
        }
      }
      if (need > 6 && predicted < -4) I.doomed = true; // клетку не удержать — пустим гарнизон в дело
      I.surplus = I.doomed ? Math.floor(c.garrison - I.pend) : Math.min(I.surplus, Math.floor(c.garrison - I.pend - (h / def)));
    }

    // ================= 2. ЭКОНОМИКА =================
    for (const c of my) {
      const I = info.get(c.id);
      if (c.upgrading || I.doomed || incHost[c.id] > 0) continue;
      const safe = I.threat < Math.max(8, c.garrison * 0.6);
      const full = c.garrison >= cellCap(c) * 0.9;
      if (c.level < 3) {
        const cost = B.upgradeCost[c.level];
        const wants = P.econ >= 1.2 ? safe || full : P.econ >= 0.9 ? safe && c.garrison >= cellCap(c) * 0.6 || full : full;
        const buffer = P.econ >= 1.2 ? 2 : P.econ >= 0.9 ? 5 : 0;
        if (wants && c.garrison - cost >= I.reserve + buffer && this.rng() < Math.min(1, P.econ * 0.75 + (full ? 0.4 : 0))) {
          sim.command({ type: 'upgrade', strain: me, cell: c.id, kind: 'level' });
          I.surplus -= cost;
        }
      } else if (!c.spec && sim.specsAllowed && c.garrison - B.specCost >= I.reserve + 6 && (safe || full) && this.rng() < Math.min(1, P.econ * 0.6 + (full ? 0.3 : 0))) {
        sim.command({ type: 'upgrade', strain: me, cell: c.id, kind: this.chooseSpec(sim, c, view) });
        I.surplus -= B.specCost;
      }
    }

    // ================= 3. АТАКА =================
    const aggr = P.aggression * (1 + imp) * (1 + wasting * 0.35);
    if (aggr > 0) {
      const attacks = this.pers === 'predator' ? 2 : 1;
      for (let a = 0; a < attacks; a++) {
        const plan = this.bestAttack(sim, view, info, incOwn, incOther, aggr, now);
        if (!plan) break;
        this.execute(sim, plan, info, now);
      }
    }

    // ================= 4. ЛОГИСТИКА =================
    if (my.length > 1 && P.aggression > 0) {
      const front = (c) => {
        let md = Infinity;
        for (let k = 0; k < n; k++) if (view[k].owner >= 0 && view[k].owner !== me) md = Math.min(md, dist(c, cells[k]));
        return md;
      };
      const fd = new Map(my.map((c) => [c.id, front(c)]));
      for (const c of my) {
        const I = info.get(c.id);
        if (c.garrison < cellCap(c) * 0.92 || I.surplus < 10 || incHost[c.id] > 0) continue;
        let best = null, bd = fd.get(c.id) - 160;
        for (const o of my) {
          if (o === c) continue;
          const f = fd.get(o.id);
          if (f < bd && o.garrison < cellCap(o) * 1.6 && dist(o, c) < 700) { bd = f; best = o; }
        }
        if (best) {
          const give = Math.floor(I.surplus * 0.7);
          sim.command({ type: 'send', strain: me, from: [c.id], to: best.id, count: give });
          I.surplus -= give;
        }
      }
    }

    // ================= 5. СПОСОБНОСТИ (наступательные) =================
    this.offensiveAbilities(sim, view, my, ability, vis);
  }

  mainSource(srcCount, target) {
    let best = -1, bc = 0;
    for (const [k, v] of srcCount) {
      if (Math.floor(k / 64) !== target) continue;
      if (v > bc) { bc = v; best = k % 64; }
    }
    return best;
  }

  swarmCenter(sim, target) {
    let sx = 0, sy = 0, k = 0;
    for (let i = 0; i < sim.mhi; i++) {
      if (!sim.malive[i] || sim.ms[i] === this.strain || sim.mt[i] !== target) continue;
      if (sim.fog && !sim.visibleTo(this.strain, sim.mx[i], sim.my[i])) continue;
      sx += sim.mx[i]; sy += sim.my[i]; k++;
    }
    return k ? { x: sx / k, y: sy / k } : null;
  }

  chooseSpec(sim, c, view) {
    const me = this.strain;
    let enemyNear = Infinity, ownNear = 0;
    for (let k = 0; k < sim.cells.length; k++) {
      const o = sim.cells[k];
      const d = dist(o, c);
      if (view[k].owner >= 0 && view[k].owner !== me) enemyNear = Math.min(enemyNear, d);
      if (o !== c && o.owner === me && d < B.symbiont.radius) ownNear++;
    }
    if (enemyNear < 430) return enemyNear < 300 || this.pers === 'colonizer' ? 'capsule' : 'phago';
    if (ownNear >= 2) return 'symbiont';
    return enemyNear < 650 ? 'phago' : 'capsule';
  }

  bestAttack(sim, view, info, incOwn, incOther, aggr, now) {
    const me = this.strain;
    const P = this.P, D = this.D;
    const cells = sim.cells;
    const my = cells.filter((c) => c.owner === me);
    const sources = my.filter((c) => info.get(c.id).surplus >= 3);
    if (!sources.length) return null;
    const cands = [];
    const phagos = cells.filter((c, k) => view[k].owner >= 0 && view[k].owner !== me && view[k].spec === 'phago');
    for (let k = 0; k < cells.length; k++) {
      const T = cells[k];
      const v = view[k];
      if (v.owner === me) continue;
      // нейтрал, который вот-вот возьмёт кто-то другой — не трогаем (кроме падальщика)
      if (v.owner < 0 && incOther[k] > v.g * 0.8 && P.scav < 0.5) continue;
      const last = this.lastAttackOn.get(k);
      if (last != null && now - last < 2.5 && incOwn[k] > 0) continue;
      const def = B.types[v.type].def * (v.spec === 'capsule' ? B.capsule.def : 1);
      // подкрепления, которые хозяин цели успеет прислать
      let support = 0;
      if (v.owner >= 0) {
        for (let j = 0; j < cells.length; j++) {
          if (j === k || view[j].owner !== v.owner) continue;
          const d = dist(cells[j], T);
          if (d < 460) support += view[j].g * (1 - d / 460);
        }
        support *= P.support;
      }
      const rT = v.owner >= 0 && v.toxin <= 0 ? baseGrowth({ type: v.type, level: v.level, spec: v.spec }) * sim.strains[v.owner].growthMul : 0;
      // источники по времени пути
      const src = sources
        .map((c) => {
          const d = dist(c, T);
          let loss = 0;
          for (const ph of phagos) {
            const sd = segDist(ph.x, ph.y, c.x, c.y, T.x, T.y);
            if (sd < B.phago.radius && ph !== T) loss += (2 * Math.sqrt(B.phago.radius ** 2 - sd * sd)) / B.speed / B.phago.interval;
          }
          return { c, t: (d / (B.speed * B.types[c.type].speed)) * 1.12, s: info.get(c.id).surplus, loss };
        })
        .filter((o) => o.t < 26)
        .sort((a, b) => a.t - b.t);
      if (!src.length) continue;
      const used = [];
      let total = 0, tmax = 0, loss = 0, ok = false, need = 0;
      const maxS = D.sync ? P.maxSources : 1;
      for (const o of src) {
        if (used.length >= maxS) break;
        used.push(o);
        total += o.s;
        loss += o.loss;
        tmax = Math.max(tmax, o.t);
        const relT = Math.max(...used.map((u) => u.s)) / B.releaseRate;
        const margin = Math.max(used.length > 1 ? 0.08 : 0.15, D.margin + P.margin);
        need = (v.g + support + rT * (tmax + relT)) * def * (1 + margin) + 1.5 + loss - incOwn[k];
        if (total >= need) { ok = true; break; }
      }
      if (!ok || need < 1) continue;
      // ценность
      const nl = v.owner >= 0 ? Math.max(1, v.level - 1) : v.level;
      const prod = B.types[v.type].growth * B.levelGrowth[nl];
      let V = 26 * prod + 0.2 * B.capacity[nl] + 4;
      if (v.owner >= 0) V += P.enemyBias * (12 * baseGrowth({ type: v.type, level: v.level, spec: v.spec }) + 6);
      if (v.type === 'chemo' && sim.fog) V += 6;
      if (v.spec === 'phago') V += 6;
      if (v.spec === 'symbiont') V += 4;
      let dn = Infinity;
      for (const c of my) dn = Math.min(dn, dist(c, T));
      V *= 1.25 - Math.min(0.5, dn / 1300);
      let danger = 0;
      for (let j = 0; j < cells.length; j++) {
        if (j === k || view[j].owner < 0 || view[j].owner === me) continue;
        const d = dist(cells[j], T);
        if (d < 480) danger += view[j].g * (1 - d / 480);
      }
      const dc = this.pers === 'predator' ? 0.35 : this.pers === 'colonizer' ? 0.9 : 0.6;
      V /= 1 + (dc * danger) / 90;
      if (P.scav > 0 && v.owner >= 0) {
        const st = sim.strains[v.owner];
        const weak = v.g < cellCap(T) * 0.35 || now - T.lastHitT < 6 || now - st.lastCombatT < 6;
        if (weak) V *= 1 + P.scav * 0.9;
      }
      if (P.scav > 0 && v.owner < 0 && incOther[k] > 0) V *= 1 + P.scav * 0.4;
      const cost = need + tmax * 1.2;
      const score = (V * aggr) / (cost + 10);
      cands.push({ k, score, used, need, tmax, total });
    }
    if (!cands.length) return null;
    cands.sort((a, b) => b.score - a.score);
    const top = cands.slice(0, D.topK);
    const pick = top[Math.floor(this.rng() * top.length)];
    if (pick.score < P.minScore) return null;
    return pick;
  }

  execute(sim, plan, info, now) {
    const me = this.strain;
    let remaining = Math.ceil(plan.need);
    const maxT = Math.max(...plan.used.map((u) => u.t));
    this.lastAttackOn.set(plan.k, now);
    // распределяем: ближние дают сколько могут, синхронизируем прибытие
    for (const u of plan.used) {
      if (remaining <= 0) break;
      const give = Math.min(u.s, remaining + (plan.used.length === 1 ? 1 : 0));
      if (give < 2) continue;
      remaining -= give;
      info.get(u.c.id).surplus -= give;
      const delay = this.D.sync ? Math.max(0, maxT - u.t - 0.3) : 0;
      if (delay < 0.25) sim.command({ type: 'send', strain: me, from: [u.c.id], to: plan.k, count: give });
      else this.plans.push({ at: now + delay, from: u.c.id, to: plan.k, count: give });
    }
    if (this.log.length > 30) this.log.shift();
    this.log.push({ t: Math.round(now), target: plan.k, sources: plan.used.length, need: Math.round(plan.need), score: +plan.score.toFixed(2) });
  }

  offensiveAbilities(sim, view, my, ability, vis) {
    const me = this.strain;
    const s = sim.strains[me];
    const cells = sim.cells;
    const rich = s.nutrition >= 85;
    // антибиотик: лучшая точка по скоплению видимых чужих микробов и гарнизонов
    if (sim.abilityReady(me, 'antibiotic') && ability(rich ? 1 : 0.6)) {
      const A = B.abilities.antibiotic;
      const R2 = A.radius * A.radius;
      let best = null, bv = rich ? 9 : 14;
      const pts = [];
      const nv = vis.length / 2;
      const stepv = Math.max(1, Math.floor(nv / 36));
      for (let i = 0; i < nv; i += stepv) pts.push({ x: vis[2 * i], y: vis[2 * i + 1] });
      for (let k = 0; k < cells.length; k++) if (view[k].owner !== me && view[k].visible) pts.push({ x: cells[k].x, y: cells[k].y });
      for (const p of pts) {
        let v = 0;
        for (let i = 0; i < vis.length; i += 2) {
          const dx = vis[i] - p.x, dy = vis[i + 1] - p.y;
          if (dx * dx + dy * dy < R2) v += A.medium;
        }
        let ownHit = false;
        for (let k = 0; k < cells.length; k++) {
          const c = cells[k];
          const dx = c.x - p.x, dy = c.y - p.y;
          if (dx * dx + dy * dy >= R2) continue;
          if (c.owner === me) { ownHit = true; continue; }
          if (view[k].visible) v += view[k].g * A.garrison * (view[k].owner >= 0 ? 1 : 0.6);
        }
        if (ownHit) v *= 0.9;
        if (v > bv) { bv = v; best = p; }
      }
      if (best) { sim.command({ type: 'ability', strain: me, ability: 'antibiotic', x: best.x, y: best.y }); return; }
    }
    // токсин: на сильную вражескую клетку у моего фронта, особенно ту, что сейчас выпускает микробов
    if (sim.abilityReady(me, 'toxin') && ability(rich ? 1 : 0.5)) {
      let best = -1, bv = rich ? 18 : 30;
      for (let k = 0; k < cells.length; k++) {
        const v = view[k];
        if (v.owner < 0 || v.owner === me || !v.visible || v.toxin > 0) continue;
        let dn = Infinity;
        for (const c of my) dn = Math.min(dn, dist(c, cells[k]));
        if (dn > 600) continue;
        const val = v.g * (1 - dn / 900) + (v.outbox ? 20 : 0) + baseGrowth(cells[k]) * 8;
        if (val > bv) { bv = val; best = k; }
      }
      if (best >= 0) { sim.command({ type: 'ability', strain: me, ability: 'toxin', target: best }); return; }
    }
    // питательная капля: не даём питанию простаивать у максимума — в клетку с запасом места на фронте
    if (sim.abilityReady(me, 'nutrient') && (rich || s.nutrition >= 60) && ability(rich ? 1 : 0.4)) {
      let best = null, bv = -Infinity;
      for (const c of my) {
        const room = cellCap(c) + B.overflowNutrient - c.garrison;
        if (room < 12) continue;
        const v = room + (c.upgrading ? 0 : 5);
        if (v > bv) { bv = v; best = c; }
      }
      if (best) { sim.command({ type: 'ability', strain: me, ability: 'nutrient', target: best.id }); return; }
    }
    // вязкость: наша крупная атака в пути, а враг шлёт подмогу; или просто тратим при избытке
    if (sim.abilityReady(me, 'viscosity') && rich && ability(0.7)) {
      if (vis.length / 2 >= 20) sim.command({ type: 'ability', strain: me, ability: 'viscosity' });
    }
  }
}
