// ИИ штамма. Видит только то, что в его фокусе (память о последнем виденном — как у игрока).
// Решения раз в ~1 с: оборона → экономика → атака (в т.ч. синхронный удар) → способности.
import {
  CAP, UPGRADE_COST, LEVEL_GROWTH, TYPES, SPEC_COST, MICROBE, ABILITIES, CHARACTERS, DIFFICULTY, AI_BASE,
  WORLD_W, WORLD_H,
} from './balance.js';

const TYPE_VALUE = { normal: 1.0, cyst: 0.85, dividing: 1.5, flagellate: 1.1, chemo: 1.15 };

export class AIController {
  constructor(sim, id, charKey, diffKey, rng) {
    this.sim = sim; this.id = id; this.rng = rng;
    this.ch = { ...AI_BASE, ...(CHARACTERS[charKey] || CHARACTERS.colonizer) };
    this.df = DIFFICULTY[diffKey] || DIFFICULTY.medium;
    this.passive = !!this.ch.passive;
    this.timer = rng.range(0.6, 2.2);
    this.queue = [];
    this.know = [];
    this.noise = [];
    this.inc = new Float32Array(64);
    this.committed = new Float32Array(64);
    this.reserveCache = [];
    this.eta = new Float32Array(64);
    this.opsActive = 0;
    this.lastLog = null;
    this.stats = { attacks: 0, defends: 0, upgrades: 0, abilities: 0, sync: 0 };
    this.lostAt = [];       // когда потеряна клетка (для контрудара)
    this.prevOwn = [];
    this.lastEnemyOp = -999;
  }

  update(dt) {
    const sim = this.sim;
    if (this.queue.length) {
      for (let i = this.queue.length - 1; i >= 0; i--) {
        const q = this.queue[i];
        if (q.t <= sim.t) { this.queue.splice(i, 1); sim.command(q.cmd); }
      }
    }
    this.timer -= dt;
    if (this.timer <= 0) {
      this.decide();
      const base = this.df.interval * this.ch.intervalMul;
      this.timer = base * this.rng.range(0.75, 1.3);
    }
  }

  // ——— восприятие ———
  perceive() {
    const sim = this.sim, id = this.id, cells = sim.cells;
    this.mine = [];
    // уже обещанное: отложенные команды ещё не списали гарнизон
    this.committed.fill(0);
    this.reserveCache.length = 0;
    for (const q of this.queue) if (q.cmd.type === 'send') this.committed[q.cmd.from[0]] += q.amt || 0;
    for (const c of cells) {
      if (c.owner === id) this.mine.push(c);
      else if (this.prevOwn[c.id]) this.lostAt[c.id] = sim.t;
      this.prevOwn[c.id] = c.owner === id;
      const vis = sim.cellVisible(id, c);
      this.noise[c.id] = 1 + this.df.noise * this.rng.gauss();
      if (vis) {
        this.know[c.id] = { owner: c.owner, g: c.garrison, level: c.level, type: c.type, spec: c.spec, t: sim.t, seen: true, cap: CAP[c.level] };
      } else if (!this.know[c.id]) {
        this.know[c.id] = { owner: -1, g: 16, level: 1, type: 'normal', spec: 0, t: -1, seen: false, cap: 40 };
      }
    }
    // входящие вражеские стайки: направление движения → какая из своих клеток цель
    this.inc.fill(0); this.eta.fill(99);
    this.incTotal = 0; this.incMinEta = 99;
    const mine = this.mine;
    for (let i = 0; i < sim.mc; i++) {
      const o = sim.mowner[i];
      if (o === id || !sim.strains[o].alive) continue;
      const x = sim.mx[i], y = sim.my[i];
      if (!sim.inFocus(id, x, y)) continue;
      const vx = sim.mvx[i], vy = sim.mvy[i];
      const sp = Math.sqrt(vx * vx + vy * vy);
      if (sp < 12) continue;
      // цель стайки — ближайшая клетка по ходу движения
      let best = null, bd = 1e9;
      for (const m of sim.cells) {
        const dx = m.x - x, dy = m.y - y, d = Math.sqrt(dx * dx + dy * dy) || 1;
        if (d >= bd) continue;
        const cs = (vx * dx + vy * dy) / (sp * d);
        if (cs > 0.93 + Math.min(0.05, 20 / d * 0.01)) { bd = d; best = m; }
      }
      if (best && best.owner !== id) best = null;
      if (best) {
        this.inc[best.id]++;
        this.incTotal++;
        const e = Math.max(0, bd - best.r) / sp;
        if (e < this.eta[best.id]) this.eta[best.id] = e;
        if (e < this.incMinEta) this.incMinEta = e;
      }
    }
  }

  defOf(k) { return TYPES[k.type].def * (k.spec === 2 ? 2 : 1); }
  growthOf(k) {
    if (k.owner < 0) return 0;
    return TYPES[k.type].growth * LEVEL_GROWTH[k.level] * (k.spec === 2 ? 1.5 : 1);
  }
  estG(c, tau) {
    const k = this.know[c.id];
    if (c.owner === this.id) return c.garrison;
    let g = k.g;
    if (k.owner >= 0) {
      const el = k.seen && k.t === this.sim.t ? 0 : Math.max(0, this.sim.t - k.t);
      g = Math.min(k.cap, g + this.growthOf(k) * (el + tau));
    }
    return Math.max(0, g * this.noise[c.id]);
  }

  // Сколько гарнизона держим дома: пропорционально силам известных врагов поблизости
  localThreat(c) {
    const ch = this.ch;
    let th = 0;
    for (const e of this.sim.cells) {
      const k = this.know[e.id];
      if (e === c || k.owner < 0 || k.owner === this.id) continue;
      const d = Math.hypot(e.x - c.x, e.y - c.y);
      if (d < ch.thrRange) th += this.estG(e, 0) * (1 - d / ch.thrFall) * ch.thrW;
    }
    return th;
  }
  reserveOf(c) {
    if (this.inc[c.id] > 0) {
      if (!(this.ch.lockSmart > 0)) return c.garrison;
      // под ударом держим только то, что нужно для обороны (с запасом), остальное свободно для контрудара
      const def = TYPES[c.type].def * (c.spec === 2 ? 2 : 1);
      const need = this.inc[c.id] / def - this.sim.cellGrowth(c) * this.eta[c.id];
      return Math.min(c.garrison, Math.max(0, need) * this.ch.lockMul + this.ch.lockBuf);
    }
    if (this.reserveCache[c.id] !== undefined) return this.reserveCache[c.id];
    const cap = CAP[c.level];
    const ch = this.ch;
    const patience = this.impatience();
    const r = Math.min(cap * ch.reserveCap, ch.reserveMin + ch.reserveMul * this.localThreat(c) * patience);
    this.reserveCache[c.id] = r;
    return r;
  }
  // 1 → patFloor: чем дольше партия, тем решительнее ИИ (меньше пауз между ударами и резерв)
  impatience() {
    const ch = this.ch, pt = Math.max(0.05, ch.patience);
    return Math.max(ch.patFloor, 1 - Math.max(0, this.sim.t - ch.patStart * pt) / (ch.patSpan * pt));
  }
  spare(c) { return Math.max(0, Math.floor(this.avail(c) - this.reserveOf(c))); }
  // сколько клетка готова отдать на оборону соседа: пул обороны ослабляет собственный резерв донора
  giveOf(c) {
    const ch = this.ch;
    if (this.inc[c.id] > 0 && !(ch.lockSmart > 0)) return 0;
    const floor = this.reserveOf(c) * (1 - ch.defPool) + ch.defMin * ch.defPool;
    return Math.max(0, Math.floor(this.avail(c) - floor));
  }

  frontDist(c) {
    let md = 9999;
    for (const o of this.sim.cells) {
      const k = this.know[o.id];
      if (o === c || k.owner < 0 || k.owner === this.id) continue;
      const d = Math.hypot(o.x - c.x, o.y - c.y);
      if (d < md) md = d;
    }
    return md;
  }

  // ——— решение ———
  decide() {
    const sim = this.sim;
    this.perceive();
    if (!this.mine.length) return;
    if (this.passive) { this.economy(); return; }
    this.defend();
    this.offense();
    this.economy();
    this.abilities();
  }

  exec(cmd, delay = 0, amt = 0) {
    cmd.strain = this.id;
    if (cmd.type === 'send') this.committed[cmd.from[0]] += amt;
    if (delay > 0.25) this.queue.push({ t: this.sim.t + delay, cmd, amt });
    else this.sim.command(cmd);
  }
  avail(c) { return c.garrison - this.committed[c.id]; }

  // ——— оборона ———
  defend() {
    const sim = this.sim;
    for (const c of this.mine) {
      const inc = this.inc[c.id];
      if (inc <= 0) continue;
      const eta = this.eta[c.id];
      const def = TYPES[c.type].def * (c.spec === 2 ? 2 : 1);
      const dmg = inc / def;
      const proj = c.garrison + sim.cellGrowth(c) * eta - dmg;
      if (proj > 3) continue;
      const need = dmg - c.garrison - sim.cellGrowth(c) * eta + 4;
      const donors = this.mine.filter((d) => d !== c && this.giveOf(d) > 2)
        .map((d) => ({ d, dist: Math.hypot(d.x - c.x, d.y - c.y) }))
        .sort((a, b) => a.dist - b.dist);
      let got = 0;
      for (const { d, dist } of donors) {
        const tau = dist / (MICROBE.speed * TYPES[d.type].speed);
        if (tau > eta + this.ch.defReach) continue;
        const a = Math.min(this.giveOf(d), Math.ceil(need - got));
        if (a <= 0) break;
        this.exec({ type: 'send', from: [d.id], to: c.id, frac: (a + 0.01) / d.garrison }, 0, a);
        got += a;
        if (got >= need) break;
      }
      if (got > 0) this.stats.defends++;
    }
  }

  // ——— экономика ———
  economy() {
    const sim = this.sim;
    const list = this.mine.slice().sort((a, b) => b.garrison - a.garrison);
    let did = 0;
    for (const c of list) {
      if (c.up > 0 || did >= this.ch.upMax) continue;
      const cap = CAP[c.level], av = this.avail(c), fill = av / cap;
      const keep = this.ch.upKeep;
      if (c.level < 3) {
        const cost = UPGRADE_COST[c.level];
        if (av < cost + keep) continue;
        const want = fill >= this.ch.upFill && this.inc[c.id] === 0;
        if (want) {
          this.exec({ type: 'upgrade', cell: c.id });
          this.stats.upgrades++; did++;
        }
      } else if (c.spec === 0 && av >= SPEC_COST + keep && fill > 0.45) {
        const fd = this.frontDist(c);
        let allies = 0;
        for (const o of this.mine) if (o !== c && Math.hypot(o.x - c.x, o.y - c.y) < 300) allies++;
        let spec;
        if (fd < 330) spec = (this.rng.chance(this.ch.phagoP) && sim.cfg.noPhago !== true) ? 'phago' : 'capsule';
        else spec = allies >= 2 ? 'symbiont' : 'capsule';
        this.exec({ type: 'spec', cell: c.id, spec });
        did++;
      }
    }
  }

  // ——— атака ———
  targetValue(c) {
    const sim = this.sim;
    const k = this.know[c.id];
    const tv = TYPE_VALUE[k.type] * (k.type === 'chemo' && sim.fog ? 1.25 : 1);
    const lvl = 1 + 0.35 * (k.level - 1);
    const area = sim.diag.area[c.id] * 10;
    const base = 10 * (tv * lvl + (k.spec ? 0.4 : 0) + area);
    if (k.owner < 0) return base * this.ch.expand;
    let v = base * this.ch.enemyBias * 1.2;
    if (this.ch.recapBonus > 0 && sim.t - (this.lostAt[c.id] ?? -999) < this.ch.recapWin) v *= 1 + this.ch.recapBonus;
    if (this.ch.fightBias > 0) {
      const st = sim.strains[k.owner];
      if (sim.t - st.lastFight < this.ch.fightWin) v *= 1 + this.ch.fightHot * this.ch.fightBias;
      const w = k.g / k.cap;
      if (w < this.ch.weakThr) v *= 1 + this.ch.weakMul * this.ch.fightBias;
    }
    return v;
  }

  pathLoss(src, tgt, amount) {
    let loss = 0;
    const ax = src.x, ay = src.y, bx = tgt.x, by = tgt.y;
    const vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy || 1;
    for (const o of this.sim.cells) {
      const k = this.know[o.id];
      if (k.spec !== 1 || k.owner === this.id || k.owner < 0) continue;
      let t = ((o.x - ax) * vx + (o.y - ay) * vy) / L2;
      t = Math.max(0, Math.min(1, t));
      const px = ax + vx * t, py = ay + vy * t;
      const d = Math.hypot(o.x - px, o.y - py);
      if (d < 160) loss += 1.25 * (2 * Math.sqrt(160 * 160 - d * d) / MICROBE.speed + amount / 10);
    }
    return loss;
  }

  offense() {
    const sim = this.sim;
    const df = this.df, ch = this.ch;
    const t = sim.t;
    const pt = Math.max(0.05, ch.patience);
    const margin = Math.max(ch.marginMin, ch.margin + df.marginAdd - Math.max(0, t - ch.marginStart * pt) / (ch.marginSpan * pt));
    // источники: свои клетки с запасом
    const srcs = [];
    for (const c of this.mine) {
      const sp = this.spare(c);
      if (sp >= ch.srcMin) srcs.push({ c, sp, amount: Math.max(2, Math.floor(sp * ch.sendFrac)) });
    }
    if (!srcs.length) return;
    const targets = sim.cells.filter((c) => c.owner !== this.id);
    const plans = [];
    for (const tg of targets) {
      const k = this.know[tg.id];
      const def = this.defOf(k);
      // нейтральные не контратакуют и не растут — достаточно небольшого запаса
      const mg = k.owner < 0 ? Math.min(margin, ch.neutralMargin) : margin;
      const lst = srcs.map((s) => {
        const dist = Math.hypot(s.c.x - tg.x, s.c.y - tg.y) - tg.r * 0.8;
        const tau = Math.max(0.5, dist / (MICROBE.speed * TYPES[s.c.type].speed));
        return { s, dist, tau };
      }).sort((a, b) => a.tau - b.tau);
      const committed = sim.flightCount(this.id, tg.id);
      let sum = 0, tauMax = 0, take = [];
      for (const e of lst) {
        if (take.length >= ch.takeMax) break;
        take.push(e); sum += e.s.amount; tauMax = e.tau;
        const g = this.estG(tg, tauMax);
        const loss = this.pathLoss(e.s.c, tg, sum);
        const need = g * def * mg + 2 + loss - committed;
        if (need <= 0) { sum = 1e9; break; }
        if (sum >= need) break;
      }
      const g = this.estG(tg, tauMax);
      const loss = take.length ? this.pathLoss(take[0].s.c, tg, sum) : 0;
      const need = g * def * mg + 2 + loss - committed;
      if (need <= 0) continue; // уже достаточно сил в пути
      if (sum < need) continue;
      // не слать лишнего: берём минимально достаточные доли
      const value = this.targetValue(tg);
      let score = value / (need + ch.costOff) / (1 + tauMax / ch.distScale);
      const k2 = this.know[tg.id];
      if (k2.owner >= 0 && this.inc.some((v) => v > 0)) score *= ch.pressure; // под давлением — бьём источник
      plans.push({ tg, take, need, tauMax, score, sum });
    }
    plans.sort((a, b) => b.score - a.score);
    const usedSrc = new Set();
    let ops = 0, expOps = 0, enOps = 0;
    for (const p of plans) {
      if (ops >= df.maxOps) break;
      if (p.take.some((e) => usedSrc.has(e.s.c.id))) continue;
      const neutral = this.know[p.tg.id].owner < 0;
      if (neutral) { if (ch.expandOps > 0 && expOps >= ch.expandOps) continue; }
      else {
        if (t < ch.warmup && this.incTotal === 0 && !(t - (this.lostAt[p.tg.id] ?? -999) < 30)) continue; // «разгон»: пока не тронули — не лезем
        if (ch.enemyOps > 0 && enOps >= ch.enemyOps) continue;
        if (t - this.lastEnemyOp < ch.enemyCd * this.impatience()) continue;
        if (p.need < ch.enemyMinSum) continue;
      }
      // доли: распределяем need между источниками (ближайшие — первыми)
      let left = p.need;
      const sends = [];
      let emitMax = 0;
      for (const e of p.take) {
        if (left <= 0) break;
        const a = Math.min(e.s.amount, Math.ceil(left));
        sends.push({ e, a }); left -= a;
        emitMax = Math.max(emitMax, a / MICROBE.emitRate);
      }
      if (left > 0.5 && sends.length) {
        // добираем с остатка последнего источника
        const last = sends[sends.length - 1];
        last.a = Math.min(last.e.s.sp, last.a + Math.ceil(left));
      }
      const tauMax = Math.max(...sends.map((s) => s.e.tau + s.a / MICROBE.emitRate / 2));
      for (const { e, a } of sends) {
        const delay = tauMax - (e.tau + a / MICROBE.emitRate / 2);
        this.exec({ type: 'send', from: [e.s.c.id], to: p.tg.id, frac: (a + 0.01) / e.s.c.garrison }, delay, a);
        usedSrc.add(e.s.c.id);
      }
      if (sends.length > 1) this.stats.sync++;
      this.stats.attacks++;
      this.lastTarget = p.tg;
      ops++;
      if (neutral) expOps++; else { enOps++; this.lastEnemyOp = t; }
    }
  }

  // ——— способности ———
  can(id) { return this.sim.canUseAbility(this.sim.strains[this.id], id); }

  abilities() {
    const sim = this.sim;
    const df = this.df;
    const s = sim.strains[this.id];
    if (!s.abilities.length) return;
    if (this.rng.next() > df.ability) return;
    // вязкость: много чужих микробов идёт на нас
    if (this.can('viscosity') && this.incTotal >= 22 && this.incMinEta > 1.5) {
      this.exec({ type: 'ability', ability: 'viscosity' }); this.stats.abilities++; return;
    }
    // питательная капля: клетка под ударом либо перед своим выпадом
    if (this.can('nutrient')) {
      let pick = null, worst = 1e9;
      for (const c of this.mine) {
        const inc = this.inc[c.id];
        if (inc <= 0) continue;
        const proj = c.garrison + sim.cellGrowth(c) * this.eta[c.id] - inc / sim.cellDef(c);
        if (proj < 0 && proj < worst) { worst = proj; pick = c; }
      }
      if (pick) { this.exec({ type: 'ability', ability: 'nutrient', cell: pick.id }); this.stats.abilities++; return; }
    }
    // антибиотик: плотное скопление чужих микробов или клеток
    if (this.can('antibiotic')) {
      const R = ABILITIES.antibiotic.r;
      const pts = [];
      const step = Math.max(1, Math.floor(sim.mc / 50));
      for (let i = 0; i < sim.mc; i += step) {
        if (sim.mowner[i] === this.id || !sim.strains[sim.mowner[i]].alive) continue;
        if (!sim.inFocus(this.id, sim.mx[i], sim.my[i])) continue;
        pts.push({ x: sim.mx[i], y: sim.my[i] });
      }
      for (const c of sim.cells) {
        const k = this.know[c.id];
        if (k.owner >= 0 && k.owner !== this.id) pts.push({ x: c.x, y: c.y });
      }
      let best = null, bv = 0;
      for (const p of pts) {
        let v = 0;
        for (let i = 0; i < sim.mc; i += 1) {
          if (sim.mowner[i] === this.id) continue;
          const dx = sim.mx[i] - p.x, dy = sim.my[i] - p.y;
          if (dx * dx + dy * dy < R * R && sim.inFocus(this.id, sim.mx[i], sim.my[i])) v += 0.35;
        }
        for (const c of sim.cells) {
          const k = this.know[c.id];
          if (k.owner < 0 || k.owner === this.id) continue;
          if (Math.hypot(c.x - p.x, c.y - p.y) < R) v += 0.2 * this.estG(c, 0);
        }
        // не бить по своим
        for (const c of this.mine) if (Math.hypot(c.x - p.x, c.y - p.y) < R * 0.6) v -= 6;
        if (v > bv) { bv = v; best = p; }
      }
      if (best && bv >= 11) {
        this.exec({ type: 'ability', ability: 'antibiotic', x: best.x, y: best.y });
        this.stats.abilities++; return;
      }
    }
    // токсин: цель атаки или самый сильный соседний чужой гарнизон
    if (this.can('toxin')) {
      let tgt = null;
      if (this.lastTarget && this.lastTarget.owner >= 0 && this.lastTarget.owner !== this.id && this.estG(this.lastTarget, 0) >= 12) tgt = this.lastTarget;
      if (!tgt) {
        let bg = 14;
        for (const c of sim.cells) {
          const k = this.know[c.id];
          if (k.owner < 0 || k.owner === this.id || c.toxin > 0) continue;
          let near = false;
          for (const m of this.mine) if (Math.hypot(m.x - c.x, m.y - c.y) < 380) { near = true; break; }
          if (!near) continue;
          const g = this.estG(c, 0);
          if (g > bg) { bg = g; tgt = c; }
        }
      }
      if (tgt && tgt.toxin <= 0) { this.exec({ type: 'ability', ability: 'toxin', cell: tgt.id }); this.stats.abilities++; this.lastTarget = null; return; }
    }
    // питательная капля на своём источнике атаки — когда запас питания переполнен
    if (this.can('nutrient') && s.nutrient >= 70) {
      let pick = null, bg = -1;
      for (const c of this.mine) if (c.garrison > bg && c.garrison < CAP[c.level]) { bg = c.garrison; pick = c; }
      if (pick && pick.garrison > CAP[pick.level] * 0.5) { this.exec({ type: 'ability', ability: 'nutrient', cell: pick.id }); this.stats.abilities++; }
    }
  }
}
