// Детерминированная симуляция «Петри». Фиксированный шаг DT, сид-ГСЧ, без DOM и времени браузера.
import { B, DT, WORLD_W, ABILITY_ORDER } from './balance.js';
import { makeRng, hashSeed } from './rng.js';
import { generateMap } from './map.js';
import { AIController } from './ai.js';
import { cellCap, cellDefense, colonyWeight } from './rules.js';
export { cellCap, cellDefense, colonyWeight };

export const MAXM = 4096;
const GRID = 26;          // ячейка пространственной сетки микробов
const AREA_STEP = 20;     // шаг грубой сетки для площади колоний и видимости

export function baseRadius(c) { return B.radius[c.level]; }

export class Sim {
  /**
   * cfg: {
   *   seed, H, cells (число) | map (готовые клетки), strains: [{kind:'human'|'ai', personality, difficulty}],
   *   fog, types, abilities: [...], specs (bool), startGarrison, neutralBias, startLevel, events (bool)
   * }
   */
  constructor(cfg) {
    this.cfg = cfg;
    this.seed = cfg.seed >>> 0;
    this.W = WORLD_W;
    this.H = cfg.H || 1800;
    this.fog = !!cfg.fog;
    this.abilities = cfg.abilities || ABILITY_ORDER.slice();
    this.specsAllowed = cfg.specs !== false;
    this.emit = cfg.events !== false;
    this.rng = makeRng(hashSeed(`${this.seed}:sim`));
    this.time = 0;
    this.tick = 0;
    this.events = [];
    this.queue = [];
    this.result = null;

    const K = cfg.strains.length;
    const map = cfg.map || generateMap({
      seed: cfg.mapSeed ?? this.seed, H: this.H, cells: cfg.cells || 16, strains: K, types: cfg.types,
      startGarrison: cfg.startGarrison, neutralBias: cfg.neutralBias, startLevel: cfg.startLevel,
    });
    this.mapInfo = { attempt: map.attempt, fairness: map.fairness };
    this.cells = map.cells.map((m, i) => ({
      id: i, x: m.x, y: m.y, owner: m.owner, type: m.type, level: m.level,
      garrison: m.garrison, spec: null, upgrading: null, toxin: 0, outbox: [], relAcc: 1,
      phagoT: 0, r: B.radius[m.level], startOwner: m.owner, capT: -99, lastHitT: -99, lastHitBy: -1,
      lastSendT: -99, symBonus: 0,
    }));
    for (const c of this.cells) if (c.owner >= 0 && m0(cfg, c)) c.garrison = m0(cfg, c);

    this.strains = cfg.strains.map((s, i) => ({
      id: i, kind: s.kind || 'ai', personality: s.personality || 'balanced', difficulty: s.difficulty || 'medium',
      alive: true, nutrition: s.nutrition || 0, cd: { toxin: 0, antibiotic: 0, nutrient: 0, viscosity: 0 },
      area: 0, areaPct: 0, eliminatedAt: null, lastCombatT: -99, captures: 0, lost: 0,
      growthMul: (s.kind === 'human' ? 1 : B.difficulty[s.difficulty || 'medium'].growth) * (s.growthMul || 1),
      viscT: 0, sent: 0, killed: 0, nutMaxT: 0, abUsed: 0,
    }));
    this.humanStrain = this.strains.findIndex((s) => s.kind === 'human');

    // --- микробы: структура массивов ---
    this.mx = new Float64Array(MAXM); this.my = new Float64Array(MAXM);
    this.mvx = new Float64Array(MAXM); this.mvy = new Float64Array(MAXM);
    this.ms = new Int8Array(MAXM); this.mt = new Int16Array(MAXM); this.msrc = new Int16Array(MAXM);
    this.mspd = new Float32Array(MAXM); this.malive = new Uint8Array(MAXM);
    this.mdie = new Float32Array(MAXM); this.mage = new Float32Array(MAXM);
    this.mid = new Uint32Array(MAXM);
    this.mkill = new Uint8Array(MAXM);
    this.free = new Int32Array(MAXM);
    for (let i = 0; i < MAXM; i++) this.free[i] = MAXM - 1 - i;
    this.freeTop = MAXM;
    this.mhi = 0;           // верхняя граница занятых слотов
    this.mcount = 0;
    this.nextMid = 1;

    this.gw = Math.ceil(this.W / GRID); this.gh = Math.ceil(this.H / GRID);
    this.ghead = new Int32Array(this.gw * this.gh);
    this.gnext = new Int32Array(MAXM);

    // --- грубая сетка колоний ---
    this.aw = Math.ceil(this.W / AREA_STEP); this.ah = Math.ceil(this.H / AREA_STEP);
    this.areaOwner = new Int8Array(this.aw * this.ah).fill(-1);
    this.areaDirty = true;
    this.structDirty = true;

    this.antibiotics = [];   // падающие капли
    this.history = { t: [], pop: this.strains.map(() => []), cells: this.strains.map(() => []), captures: [] };
    this.nextHistory = 0;
    this.nextNutrition = B.nutritionInterval;

    this.ai = this.strains.map((s, i) => (s.kind === 'ai' ? new AIController(this, i, s.personality, s.difficulty) : null));
    this.updateArea();
    this.updateStruct();
    this.recordHistory();
  }

  // ---------- публичный API ----------
  command(cmd) { this.queue.push(cmd); }

  drainEvents() { const e = this.events; this.events = []; return e; }

  ev(e) { if (this.emit) this.events.push(e); }

  growthRate(c) {
    if (c.owner < 0) return 0;
    const t = B.types[c.type];
    let r = t.growth * B.levelGrowth[c.level];
    if (c.spec === 'capsule') r *= B.capsule.growth;
    r *= 1 + c.symBonus;
    return r * this.strains[c.owner].growthMul;
  }

  pendingOut(c) { let s = 0; for (const o of c.outbox) s += o.n; return s; }

  // ---------- шаг ----------
  step() {
    if (!this.emit) this.events.length = 0;
    // 1. команды, накопленные до этого шага
    if (this.queue.length) {
      const q = this.queue; this.queue = [];
      for (const cmd of q) this.apply(cmd);
    }
    // 2. ИИ
    for (let i = 0; i < this.ai.length; i++) {
      const a = this.ai[i];
      if (a && this.strains[i].alive) a.update(this);
    }
    // 3. таймеры
    this.updateTimers();
    // 4. рост
    for (const c of this.cells) {
      if (c.owner < 0 || c.toxin > 0) continue;
      const cap = cellCap(c);
      if (c.garrison < cap) c.garrison = Math.min(cap, c.garrison + this.growthRate(c) * DT);
    }
    // радиус (набухание) — нужен для прибытия и обтекания
    for (const c of this.cells) {
      const fill = Math.min(1, Math.max(0, c.garrison) / cellCap(c));
      c.r = B.radius[c.level] * (1 + B.swell * fill);
    }
    // 5. выпуск
    this.release();
    // 6. микробы
    this.moveMicrobes();
    // 7. фагоциты
    this.phagocytes();
    // 8. питание
    if (this.areaDirty) this.updateArea();
    if (this.structDirty) this.updateStruct();
    if (this.time >= this.nextNutrition) {
      this.nextNutrition += B.nutritionInterval;
      for (const s of this.strains) {
        if (!s.alive) continue;
        s.nutrition = Math.min(B.nutritionMax, s.nutrition + (s.areaPct / 2) * B.nutritionPer2pct);
      }
    }
    // 9. исходы
    this.checkElimination();
    // 10. история
    this.time += DT;
    this.tick++;
    if (this.time >= this.nextHistory) this.recordHistory();
  }

  run(seconds) { const n = Math.round(seconds / DT); for (let i = 0; i < n; i++) this.step(); }

  // ---------- команды ----------
  apply(cmd) {
    const s = this.strains[cmd.strain];
    if (!s || !s.alive) return false;
    if (cmd.type === 'send') return this.cmdSend(cmd);
    if (cmd.type === 'upgrade') return this.cmdUpgrade(cmd);
    if (cmd.type === 'ability') return this.cmdAbility(cmd);
    return false;
  }

  cmdSend(cmd) {
    const to = this.cells[cmd.to];
    if (!to) return false;
    let any = false;
    const from = Array.isArray(cmd.from) ? cmd.from : [cmd.from];
    for (const id of from) {
      const c = this.cells[id];
      if (!c || c.owner !== cmd.strain || id === cmd.to) continue;
      const avail = Math.floor(c.garrison) - this.pendingOut(c);
      if (avail < 1) continue;
      let n = cmd.count != null ? Math.floor(cmd.count) : Math.floor(avail * (cmd.fraction ?? 0.5));
      if (cmd.count == null && n < 1) n = 1;
      n = Math.min(n, avail);
      if (n < 1) continue;
      const ex = c.outbox.find((o) => o.to === cmd.to);
      if (ex) ex.n += n; else c.outbox.push({ to: cmd.to, n });
      c.lastSendT = this.time;
      this.strains[cmd.strain].sent += n;
      any = true;
      this.ev({ type: 'send', cell: id, to: cmd.to, n, strain: cmd.strain });
    }
    return any;
  }

  canUpgrade(c, kind) {
    if (c.owner < 0 || c.upgrading) return { ok: false, cost: 0 };
    if (kind === 'level') {
      if (c.level >= 3) return { ok: false, cost: 0 };
      const cost = B.upgradeCost[c.level];
      return { ok: c.garrison >= cost, cost };
    }
    if (!this.specsAllowed || c.level < 3 || c.spec) return { ok: false, cost: 0 };
    return { ok: c.garrison >= B.specCost, cost: B.specCost };
  }

  cmdUpgrade(cmd) {
    const c = this.cells[cmd.cell];
    if (!c || c.owner !== cmd.strain) return false;
    const kind = cmd.kind || 'level';
    if (kind !== 'level' && !['phago', 'capsule', 'symbiont'].includes(kind)) return false;
    const u = this.canUpgrade(c, kind);
    if (!u.ok) return false;
    c.garrison -= u.cost;
    c.upgrading = { kind, t: B.upgradeTime, total: B.upgradeTime };
    this.ev({ type: 'upgradeStart', cell: c.id, kind, strain: c.owner });
    return true;
  }

  abilityReady(strain, ab) {
    const s = this.strains[strain];
    return this.abilities.includes(ab) && s.alive && s.cd[ab] <= 0 && s.nutrition >= B.abilities[ab].cost;
  }

  abilityTargetOk(strain, ab, cmd) {
    if (ab === 'toxin') { const c = this.cells[cmd.target]; return !!c && c.owner >= 0 && c.owner !== strain; }
    if (ab === 'nutrient') { const c = this.cells[cmd.target]; return !!c && c.owner === strain; }
    if (ab === 'antibiotic') return Number.isFinite(cmd.x) && Number.isFinite(cmd.y);
    return true;
  }

  cmdAbility(cmd) {
    const ab = cmd.ability;
    if (!B.abilities[ab] || !this.abilityReady(cmd.strain, ab) || !this.abilityTargetOk(cmd.strain, ab, cmd)) return false;
    const s = this.strains[cmd.strain];
    const A = B.abilities[ab];
    s.nutrition -= A.cost;
    s.cd[ab] = A.cd;
    s.abUsed++;
    if (ab === 'toxin') {
      const c = this.cells[cmd.target];
      c.toxin = A.dur;
      this.ev({ type: 'ability', ability: ab, strain: cmd.strain, cell: c.id, x: c.x, y: c.y });
    } else if (ab === 'nutrient') {
      const c = this.cells[cmd.target];
      const cap = cellCap(c) + B.overflowNutrient;
      c.garrison = Math.max(c.garrison, Math.min(c.garrison + A.amount, cap));
      this.ev({ type: 'ability', ability: ab, strain: cmd.strain, cell: c.id, x: c.x, y: c.y });
    } else if (ab === 'antibiotic') {
      const x = Math.max(0, Math.min(this.W, cmd.x)), y = Math.max(0, Math.min(this.H, cmd.y));
      this.antibiotics.push({ strain: cmd.strain, x, y, t: A.fall });
      this.ev({ type: 'ability', ability: ab, strain: cmd.strain, x, y, fall: A.fall });
    } else if (ab === 'viscosity') {
      s.viscT = A.dur;
      this.ev({ type: 'ability', ability: ab, strain: cmd.strain });
    }
    return true;
  }

  // ---------- таймеры ----------
  updateTimers() {
    for (const s of this.strains) {
      if (s.alive && s.nutrition >= B.nutritionMax) s.nutMaxT += DT;
      for (const k in s.cd) if (s.cd[k] > 0) s.cd[k] = Math.max(0, s.cd[k] - DT);
      if (s.viscT > 0) s.viscT = Math.max(0, s.viscT - DT);
    }
    for (const c of this.cells) {
      if (c.toxin > 0) c.toxin = Math.max(0, c.toxin - DT);
      const u = c.upgrading;
      if (u) {
        u.t -= DT;
        if (u.t <= 0) {
          c.upgrading = null;
          if (u.kind === 'level') c.level = Math.min(3, c.level + 1);
          else c.spec = u.kind;
          this.areaDirty = true; this.structDirty = true;
          this.ev({ type: 'upgradeDone', cell: c.id, kind: u.kind, strain: c.owner });
        }
      }
    }
    for (let i = this.antibiotics.length - 1; i >= 0; i--) {
      const a = this.antibiotics[i];
      a.t -= DT;
      if (a.t <= 0) { this.antibiotics.splice(i, 1); this.applyAntibiotic(a); }
    }
  }

  applyAntibiotic(a) {
    const A = B.abilities.antibiotic;
    const R2 = A.radius * A.radius;
    let killed = 0;
    for (let i = 0; i < this.mhi; i++) {
      if (!this.malive[i] || this.ms[i] === a.strain) continue;
      const dx = this.mx[i] - a.x, dy = this.my[i] - a.y;
      if (dx * dx + dy * dy < R2 && this.rng() < A.medium) { this.lyse(i); killed++; }
    }
    for (const c of this.cells) {
      if (c.owner === a.strain) continue;
      const dx = c.x - a.x, dy = c.y - a.y;
      if (dx * dx + dy * dy < R2) {
        c.garrison = Math.max(0, c.garrison * (1 - A.garrison));
        c.lastHitT = this.time;
      }
    }
    this.ev({ type: 'antibioticHit', strain: a.strain, x: a.x, y: a.y, killed });
  }

  // ---------- выпуск ----------
  release() {
    for (const c of this.cells) {
      if (!c.outbox.length) { c.relAcc = Math.min(1, c.relAcc + B.releaseRate * DT); continue; }
      if (c.owner < 0 || c.toxin > 0) continue;
      c.relAcc += B.releaseRate * DT;
      while (c.relAcc >= 1 && c.outbox.length) {
        if (c.garrison < 1) { c.outbox.length = 0; break; }
        const o = c.outbox[0];
        if (!this.spawn(c, o.to)) break;
        c.garrison -= 1;
        c.relAcc -= 1;
        if (--o.n <= 0) c.outbox.shift();
      }
    }
  }

  spawn(c, to) {
    if (this.freeTop === 0) return false;
    const i = this.free[--this.freeTop];
    if (i >= this.mhi) this.mhi = i + 1;
    const t = this.cells[to];
    const base = Math.atan2(t.y - c.y, t.x - c.x);
    const a = base + (this.rng() - 0.5) * 1.1;
    const ca = Math.cos(a), sa = Math.sin(a);
    this.mx[i] = c.x + ca * (c.r + 2);
    this.my[i] = c.y + sa * (c.r + 2);
    const sp = B.speed * B.types[c.type].speed;
    this.mvx[i] = ca * sp * 0.55;
    this.mvy[i] = sa * sp * 0.55;
    this.ms[i] = c.owner; this.mt[i] = to; this.msrc[i] = c.id;
    this.mspd[i] = B.types[c.type].speed;
    this.malive[i] = 1; this.mdie[i] = 0; this.mage[i] = 0; this.mkill[i] = 0;
    this.mid[i] = this.nextMid++;
    this.mcount++;
    this.ev({ type: 'release', cell: c.id, a, slot: i, strain: c.owner });
    return true;
  }

  kill(i) {
    if (!this.malive[i]) return;
    this.malive[i] = 0;
    this.mcount--;
    this.free[this.freeTop++] = i;
    while (this.mhi > 0 && !this.malive[this.mhi - 1]) {
      // верхнюю границу ужимаем лениво: только если хвост пуст
      this.mhi--;
      if (this.mhi === 0) break;
    }
  }

  lyse(i) {
    this.ev({ type: 'lysis', x: this.mx[i], y: this.my[i], strain: this.ms[i], slot: i });
    this.kill(i);
  }

  // ---------- движение стай ----------
  moveMicrobes() {
    const { mx, my, mvx, mvy, ms, mt, malive, gw, gh, ghead, gnext } = this;
    ghead.fill(-1);
    const hi = this.mhi;
    for (let i = 0; i < hi; i++) {
      if (!malive[i]) continue;
      let gx = (mx[i] / GRID) | 0, gy = (my[i] / GRID) | 0;
      if (gx < 0) gx = 0; else if (gx >= gw) gx = gw - 1;
      if (gy < 0) gy = 0; else if (gy >= gh) gy = gh - 1;
      const k = gy * gw + gx;
      gnext[i] = ghead[k]; ghead[k] = i;
      this.mkill[i] = 0;
    }
    const cells = this.cells;
    const nc = cells.length;
    const boidR2 = B.boidR * B.boidR, sepR2 = B.sepR * B.sepR;
    const pad = B.avoidPad;
    const rng = this.rng;
    // вязкость: замедляет всех, кроме штамма, который её применил
    let anyVisc = false;
    for (const st of this.strains) if (st.viscT > 0) anyVisc = true;
    const steerK = Math.min(1, 3.2 * DT);

    for (let i = 0; i < hi; i++) {
      if (!malive[i]) continue;
      const s = ms[i];
      const x = mx[i], y = my[i];
      const T = cells[mt[i]];
      let dx = T.x - x, dy = T.y - y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      // прибытие
      if (d < T.r) { this.arrive(i, T); continue; }
      const ux = dx / d, uy = dy / d;
      let fx = ux, fy = uy;
      // стая
      let ax = 0, ay = 0, cx = 0, cy = 0, sx = 0, sy = 0, n = 0;
      let ed2 = boidR2, ex = 0, ey = 0;
      let gx = (x / GRID) | 0, gy = (y / GRID) | 0;
      const x0 = gx > 0 ? gx - 1 : 0, x1 = gx < gw - 1 ? gx + 1 : gw - 1;
      const y0 = gy > 0 ? gy - 1 : 0, y1 = gy < gh - 1 ? gy + 1 : gh - 1;
      const tgt = mt[i];
      for (let yy = y0; yy <= y1; yy++) {
        for (let xx = x0; xx <= x1; xx++) {
          for (let j = ghead[yy * gw + xx]; j >= 0; j = gnext[j]) {
            if (j === i) continue;
            const ox = mx[j] - x, oy = my[j] - y;
            const o2 = ox * ox + oy * oy;
            if (o2 > boidR2) continue;
            if (ms[j] !== s) {
              // встречная чужая стайка: микробы бросаются на ближайшего врага
              if (o2 < ed2 && malive[j]) { ed2 = o2; ex = ox; ey = oy; }
              continue;
            }
            if (o2 < sepR2 && o2 > 1e-6) { sx -= ox / o2; sy -= oy / o2; }
            if (mt[j] === tgt) { ax += mvx[j]; ay += mvy[j]; cx += ox; cy += oy; n++; }
          }
        }
      }
      if (n > 0) {
        const al = Math.sqrt(ax * ax + ay * ay) || 1;
        fx += (ax / al) * 0.35; fy += (ay / al) * 0.35;
        const cl = Math.sqrt(cx * cx + cy * cy);
        if (cl > 1e-3) { fx += (cx / cl) * 0.12; fy += (cy / cl) * 0.12; }
      }
      fx += sx * 4.2; fy += sy * 4.2;
      if (ed2 < boidR2) { const el = Math.sqrt(ed2) || 1; fx += (ex / el) * B.chase; fy += (ey / el) * B.chase; }
      // обтекание клеток
      const src = this.msrc[i];
      for (let k = 0; k < nc; k++) {
        if (k === tgt) continue;
        const c = cells[k];
        if (k === src && this.mage[i] < 1.2) continue;
        const ox = x - c.x, oy = y - c.y;
        const R = c.r + pad;
        const o2 = ox * ox + oy * oy;
        if (o2 >= R * R) continue;
        const od = Math.sqrt(o2) || 1;
        const nx = ox / od, ny = oy / od;
        let push = 1 - (od - c.r) / pad;
        if (push > 1.6) push = 1.6;
        // касательная — в сторону цели
        let tx = -ny, ty = nx;
        // если цель прямо за препятствием — сторона обхода фиксирована номером микроба
        // (знак берётся от непрерывной касательной, а не от проекции на цель: иначе микроб
        // качается поперёк оси «препятствие — цель» и застревает навсегда)
        const facing = -(nx * ux + ny * uy);
        if (facing > 0.96) { if (i & 1) { tx = -tx; ty = -ty; } }
        else if (tx * ux + ty * uy < 0) { tx = -tx; ty = -ty; }
        fx += nx * push * 1.5 + tx * push * 1.25;
        fy += ny * push * 1.5 + ty * push * 1.25;
      }
      // броуновское дрожание
      fx += (rng() - 0.5) * 0.9; fy += (rng() - 0.5) * 0.9;
      const fl = Math.sqrt(fx * fx + fy * fy) || 1;
      let sp = B.speed * this.mspd[i];
      if (anyVisc) {
        const strains = this.strains;
        for (let q = 0; q < strains.length; q++) if (strains[q].viscT > 0 && q !== s) { sp /= B.abilities.viscosity.slow; break; }
      }
      if (this.mdie[i] > 0) sp *= 0.5;
      const tvx = (fx / fl) * sp, tvy = (fy / fl) * sp;
      mvx[i] += (tvx - mvx[i]) * steerK;
      mvy[i] += (tvy - mvy[i]) * steerK;
      let nx = x + mvx[i] * DT, ny = y + mvy[i] * DT;
      if (nx < 4) nx = 4; else if (nx > this.W - 4) nx = this.W - 4;
      if (ny < 4) ny = 4; else if (ny > this.H - 4) ny = this.H - 4;
      mx[i] = nx; my[i] = ny;
      this.mage[i] += DT;
      if (this.mdie[i] > 0) {
        this.mdie[i] -= DT;
        if (this.mdie[i] <= 0) { this.lyse(i); }
      }
    }
    // встречные стайки: гибель попарно 1:1
    const k2 = B.killDist * B.killDist;
    for (let i = 0; i < hi; i++) {
      if (!malive[i] || this.mkill[i]) continue;
      const s = ms[i];
      const x = mx[i], y = my[i];
      let gx = (x / GRID) | 0, gy = (y / GRID) | 0;
      if (gx >= gw) gx = gw - 1; if (gy >= gh) gy = gh - 1;
      const x0 = gx > 0 ? gx - 1 : 0, x1 = gx < gw - 1 ? gx + 1 : gw - 1;
      const y0 = gy > 0 ? gy - 1 : 0, y1 = gy < gh - 1 ? gy + 1 : gh - 1;
      let hit = -1;
      for (let yy = y0; yy <= y1 && hit < 0; yy++) {
        for (let xx = x0; xx <= x1 && hit < 0; xx++) {
          for (let j = ghead[yy * gw + xx]; j >= 0; j = gnext[j]) {
            if (!malive[j] || this.mkill[j] || ms[j] === s) continue;
            const ox = mx[j] - x, oy = my[j] - y;
            if (ox * ox + oy * oy < k2) { hit = j; break; }
          }
        }
      }
      if (hit >= 0) {
        this.mkill[i] = 1; this.mkill[hit] = 1;
        this.strains[s].lastCombatT = this.time; this.strains[ms[hit]].lastCombatT = this.time;
        this.lyse(i); this.lyse(hit);
      }
    }
  }

  arrive(i, T) {
    const s = this.ms[i];
    const x = this.mx[i], y = this.my[i];
    if (this.mdie[i] > 0) { this.lyse(i); return; }
    if (T.owner === s) {
      T.garrison = Math.min(B.maxGarrison, T.garrison + 1);
      this.ev({ type: 'arrive', cell: T.id, strain: s, x, y, own: true });
    } else {
      T.garrison -= 1 / cellDefense(T);
      T.lastHitT = this.time; T.lastHitBy = s;
      this.strains[s].lastCombatT = this.time;
      if (T.owner >= 0) this.strains[T.owner].lastCombatT = this.time;
      this.ev({ type: 'arrive', cell: T.id, strain: s, x, y, own: false });
      if (T.garrison < 0) this.capture(T, s, x, y);
    }
    this.kill(i);
  }

  capture(T, s, x, y) {
    const prev = T.owner;
    T.owner = s;
    T.garrison = 1;
    T.level = Math.max(1, T.level - 1);
    T.spec = null;
    T.upgrading = null;
    T.outbox.length = 0;
    T.toxin = 0;
    T.capT = this.time;
    this.areaDirty = true; this.structDirty = true;
    this.strains[s].captures++;
    if (prev >= 0) this.strains[prev].lost++;
    this.history.captures.push({ t: this.time, cell: T.id, from: prev, to: s });
    this.ev({ type: 'capture', cell: T.id, from: prev, to: s, x, y });
  }

  phagocytes() {
    const R2 = B.phago.radius * B.phago.radius;
    for (const c of this.cells) {
      if (c.spec !== 'phago' || c.owner < 0) continue;
      if (c.phagoT > 0) { c.phagoT -= DT; continue; }
      let best = -1, bd = R2;
      for (let i = 0; i < this.mhi; i++) {
        if (!this.malive[i] || this.ms[i] === c.owner) continue;
        const dx = this.mx[i] - c.x, dy = this.my[i] - c.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < bd) { bd = d2; best = i; }
      }
      if (best >= 0) {
        this.ev({ type: 'phago', cell: c.id, x: this.mx[best], y: this.my[best], strain: this.ms[best] });
        this.kill(best);
        c.phagoT = B.phago.interval;
      } else c.phagoT = 0.1;
    }
  }

  // ---------- колонии: power diagram на грубой сетке ----------
  updateArea() {
    this.areaDirty = false;
    const aw = this.aw, ah = this.ah;
    const counts = new Array(this.strains.length).fill(0);
    const cells = this.cells;
    const ws = cells.map(colonyWeight);
    for (let gy = 0; gy < ah; gy++) {
      const y = (gy + 0.5) * AREA_STEP;
      for (let gx = 0; gx < aw; gx++) {
        const x = (gx + 0.5) * AREA_STEP;
        let best = -1, bv = 0;
        for (let k = 0; k < cells.length; k++) {
          const c = cells[k];
          const dx = x - c.x, dy = y - c.y;
          const v = ws[k] - dx * dx - dy * dy;
          if (v > bv) { bv = v; best = k; }
        }
        const o = best >= 0 ? cells[best].owner : -1;
        this.areaOwner[gy * aw + gx] = o;
        if (o >= 0) counts[o]++;
      }
    }
    const total = aw * ah;
    this.strains.forEach((s, i) => { s.area = counts[i]; s.areaPct = (100 * counts[i]) / total; });
  }

  updateStruct() {
    this.structDirty = false;
    const R2 = B.symbiont.radius * B.symbiont.radius;
    for (const c of this.cells) {
      c.symBonus = 0;
      if (c.owner < 0) continue;
      let n = 0;
      for (const o of this.cells) {
        if (o === c || o.owner !== c.owner || o.spec !== 'symbiont') continue;
        const dx = o.x - c.x, dy = o.y - c.y;
        if (dx * dx + dy * dy < R2) n++;
      }
      c.symBonus = B.symbiont.bonus * Math.min(n, B.symbiont.maxStack);
    }
  }

  // ---------- туман: что видит штамм ----------
  areaOwnerAt(x, y) {
    const gx = Math.min(this.aw - 1, Math.max(0, (x / AREA_STEP) | 0));
    const gy = Math.min(this.ah - 1, Math.max(0, (y / AREA_STEP) | 0));
    return this.areaOwner[gy * this.aw + gx];
  }

  visibleTo(strain, x, y) {
    if (!this.fog) return true;
    if (this.areaOwnerAt(x, y) === strain) return true;
    for (const c of this.cells) {
      if (c.owner !== strain) continue;
      const R = c.type === 'chemo' ? B.fogChemo : B.fogRadius;
      const dx = c.x - x, dy = c.y - y;
      if (dx * dx + dy * dy < R * R) return true;
    }
    return false;
  }

  // ---------- исходы ----------
  checkElimination() {
    const alive = this._alive || (this._alive = new Int32Array(this.strains.length));
    alive.fill(0);
    for (const c of this.cells) if (c.owner >= 0) alive[c.owner]++;
    for (const s of this.strains) {
      if (s.alive && alive[s.id] === 0) {
        s.alive = false;
        s.eliminatedAt = this.time;
        const [a, b] = B.dyingTime;
        for (let i = 0; i < this.mhi; i++) {
          if (this.malive[i] && this.ms[i] === s.id && this.mdie[i] <= 0) this.mdie[i] = a + this.rng() * (b - a);
        }
        this.ev({ type: 'eliminated', strain: s.id });
      }
    }
    if (this.result) return;
    let nLiving = 0, lastLiving = null;
    for (const s of this.strains) if (s.alive) { nLiving++; lastLiving = s; }
    const h = this.humanStrain;
    if (h >= 0) {
      if (!this.strains[h].alive) {
        // штамм-победитель для журнала — сильнейший из оставшихся
        let w = -1, best = -1;
        for (const s of this.strains) { if (!s.alive) continue; const p = this.population(s.id); if (p > best) { best = p; w = s.id; } }
        this.result = { winner: w, playerWon: false, time: this.time };
      } else if (nLiving === 1) {
        this.result = { winner: h, playerWon: true, time: this.time };
      }
    } else if (nLiving <= 1) {
      this.result = { winner: lastLiving ? lastLiving.id : -1, playerWon: false, time: this.time };
    }
    if (this.result) { this.recordHistory(); this.ev({ type: 'result', ...this.result }); }
  }

  population(strain) {
    let p = 0;
    for (const c of this.cells) if (c.owner === strain) p += c.garrison;
    for (let i = 0; i < this.mhi; i++) if (this.malive[i] && this.ms[i] === strain && this.mdie[i] <= 0) p++;
    return p;
  }

  recordHistory() {
    this.nextHistory = this.time + 1;
    const H = this.history;
    H.t.push(Math.round(this.time * 10) / 10);
    const pop = new Array(this.strains.length).fill(0);
    const cnt = new Array(this.strains.length).fill(0);
    for (const c of this.cells) if (c.owner >= 0) { pop[c.owner] += c.garrison; cnt[c.owner]++; }
    for (let i = 0; i < this.mhi; i++) if (this.malive[i] && this.mdie[i] <= 0) pop[this.ms[i]]++;
    for (let s = 0; s < pop.length; s++) { H.pop[s].push(Math.round(pop[s])); H.cells[s].push(cnt[s]); }
  }

  // ---------- сводки для UI/теста ----------
  swarms() {
    const map = new Map();
    for (let i = 0; i < this.mhi; i++) {
      if (!this.malive[i]) continue;
      const key = this.ms[i] * 100 + this.mt[i];
      let g = map.get(key);
      if (!g) { g = { strain: this.ms[i], to: this.mt[i], count: 0, x: 0, y: 0 }; map.set(key, g); }
      g.count++; g.x += this.mx[i]; g.y += this.my[i];
    }
    const out = [];
    for (const g of map.values()) { g.x /= g.count; g.y /= g.count; out.push(g); }
    return out;
  }

  // детерминистичный отпечаток состояния (для проверки детерминизма)
  fingerprint() {
    let h = 2166136261;
    const mix = (v) => { h ^= v | 0; h = Math.imul(h, 16777619); };
    for (const c of this.cells) { mix(c.owner + 7); mix(Math.round(c.garrison * 1000)); mix(c.level); }
    mix(this.mcount); mix(this.tick);
    for (const s of this.strains) mix(Math.round(s.nutrition * 100));
    return (h >>> 0).toString(16);
  }
}

function m0(cfg, c) {
  const s = cfg.strains[c.owner];
  return s && s.startGarrison != null ? s.startGarrison : null;
}
