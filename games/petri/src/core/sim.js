// Детерминированная симуляция «Петри». Без DOM, без Math.random, без времени браузера.
// Шаг фиксированный (DT = 1/60 с). Все действия — команды.
import {
  WORLD_W, WORLD_H, DT, CAP, UPGRADE_COST, LEVEL_GROWTH, LEVEL_RADIUS, SWELL, UPGRADE_TIME, SPEC_COST,
  TYPES, SPECS, MICROBE, NUTRIENT_CAP, NUTRIENT_PERIOD, NUTRIENT_PER_2PCT, ABILITIES, DIFFICULTY, CHARACTERS,
  LIMIT_TIME,
} from './balance.js';
import { Rng, toSeed } from './rng.js';
import { generateMap } from './map.js';
import { createDiagram, buildDiagram, diagramAt, cellWeight } from './voronoi.js';
import { AIController } from './ai.js';

// Коды событий для рендера: [kind, a, b, c, d, e]
export const EV = {
  LYSIS: 1,     // x, y, strain
  ARRIVE: 2,    // cell, x, y, strain, hit(1) / reinforce(0)
  CAPTURE: 3,   // cell, newOwner, oldOwner, x, y
  SEND: 4,      // cell, dirX, dirY, strain
  PHAGO: 5,     // cell, x, y, strain
  ABILITY: 6,   // abilityIndex, x, y, strain, cell
  UPGRADE: 7,   // cell (начало митоза)
  UPGRADED: 8,  // cell
  SPEC: 9,      // cell, spec
  ELIMINATED: 10, // strain
  TOXIN_END: 11,  // cell
};
const EV_SIZE = 6;
const EV_CAP = 4096;
const MAXM = MICROBE.maxCount;
const MAXC = 40;
const HASH = 36;
const HW = Math.ceil(WORLD_W / HASH), HH = Math.ceil(WORLD_H / HASH);

export class Sim {
  // cfg: {seed, size, strains:[{kind:'human'|'ai'|'bot'|'passive', character, difficulty, abilities:[]}],
  //       startCount, unlockedTypes, fog, startGarrison, map?, parTime?}
  constructor(cfg) {
    this.cfg = cfg;
    this.seed = toSeed(cfg.seed);
    this.rng = new Rng(this.seed ^ 0xa5a5a5a5);
    this.t = 0;
    this.tick = 0;
    this.fog = !!cfg.fog;
    this.over = null;
    this.speedScale = 1;

    const nS = cfg.strains.length;
    const map = cfg.map || generateMap({
      seed: this.seed, size: cfg.size ?? 'm', strains: nS, startCount: cfg.startCount ?? 1,
      unlocked: cfg.unlockedTypes || ['normal'], startGarrison: cfg.startGarrison ?? 20,
    });
    this.mapInfo = { fairness: map.fairness, attempt: map.attempt, startSets: map.startSets };
    this.cells = map.cells.map((c, i) => this._makeCell(c, i));
    this.nC = this.cells.length;

    this.strains = cfg.strains.map((s, i) => ({
      id: i,
      kind: s.kind || 'ai',
      character: s.character || 'colonizer',
      difficulty: s.difficulty || 'medium',
      abilities: s.abilities || [],
      alive: true,
      nutrient: s.nutrient ?? 0,
      nutAcc: 0,
      cd: { toxin: 0, antibiotic: 0, nutrient: 0, viscosity: 0 },
      visc: 0,
      growthMul: (DIFFICULTY[s.difficulty || 'medium']?.growth || 1) * (s.growthMul || 1),
      cellCount: 0,
      startLost: 0,
      captures: 0, losses: 0,
      lastFight: -999,
      ai: null,
      eliminatedAt: -1,
    }));
    this.human = this.strains.findIndex((s) => s.kind === 'human');
    // индивидуальный стартовый гарнизон штамма (рычаг настройки кампании)
    for (const c of this.cells) {
      if (c.startOwner >= 0 && cfg.strains[c.startOwner].garrison != null) c.garrison = cfg.strains[c.startOwner].garrison;
    }

    // микробы (SoA)
    this.mc = 0;
    this.mx = new Float32Array(MAXM); this.my = new Float32Array(MAXM);
    this.mpx = new Float32Array(MAXM); this.mpy = new Float32Array(MAXM);
    this.mvx = new Float32Array(MAXM); this.mvy = new Float32Array(MAXM);
    this.mowner = new Int8Array(MAXM);
    this.mtarget = new Int16Array(MAXM);
    this.mspeed = new Float32Array(MAXM);
    this.mdoom = new Float32Array(MAXM);
    this.muid = new Int32Array(MAXM);
    this.malive = new Uint8Array(MAXM);
    this.uidCounter = 1;
    this.flight = new Int32Array(8 * MAXC); // [strain*MAXC + target]
    this.hHead = new Int32Array(HW * HH);
    this.hNext = new Int32Array(MAXM);
    this.deadPending = 0;

    // события
    this.recordEvents = false;
    this.ev = new Float32Array(EV_CAP * EV_SIZE);
    this.evHead = 0; this.evTail = 0;

    // зоны антибиотика, слизь вязкости
    this.zones = [];
    this.cmds = [];

    // диаграмма
    this.diag = createDiagram();
    this._wx = new Float32Array(MAXC); this._wy = new Float32Array(MAXC); this._ww = new Float32Array(MAXC);
    this.diagDirty = true;
    this._rebuildDiagram();

    // фокус (туман) по штамму: видимость клеток
    this.visCells = this.strains.map(() => new Uint8Array(MAXC));
    this._visTimer = 0;
    this._symTimer = 0;
    this._winTimer = 0;
    this._histTimer = 0;
    this.hist = { t: [], pop: this.strains.map(() => []), area: this.strains.map(() => []), caps: [] };
    this._recomputeSym();
    this._countCells();
    this._updateVis();
    this._sampleHistory();

    // ИИ
    for (const s of this.strains) {
      if (s.kind === 'human') continue;
      const ch = s.kind === 'passive' ? 'passive' : s.character;
      s.ai = new AIController(this, s.id, ch, s.difficulty, this.rng.fork('ai' + s.id));
    }
  }

  _makeCell(c, i) {
    const type = c.type || 'normal';
    const level = c.level || 1;
    return {
      id: i, x: c.x, y: c.y, owner: c.owner ?? -1, level, type, spec: 0,
      garrison: c.garrison ?? 10, r: this._baseR(level, type) * (1 + SWELL * 0.5),
      emitAcc: 0, orders: [], toxin: 0, up: 0, phagoCd: 0, symBoost: 0,
      startOwner: c.start ?? -1, lastHit: -999, growthRate: 0,
    };
  }
  _baseR(level, type) { return LEVEL_RADIUS[level] * (TYPES[type].radiusMul || 1); }

  // ——— события ———
  _ev(kind, a = 0, b = 0, c = 0, d = 0, e = 0) {
    if (!this.recordEvents) return;
    let h = this.evHead;
    const o = (h % EV_CAP) * EV_SIZE;
    const ev = this.ev;
    ev[o] = kind; ev[o + 1] = a; ev[o + 2] = b; ev[o + 3] = c; ev[o + 4] = d; ev[o + 5] = e;
    this.evHead = ++h;
    if (this.evHead - this.evTail > EV_CAP) this.evTail = this.evHead - EV_CAP;
  }
  // renderer: while (sim.evTail < sim.evHead) { read(sim.evTail); sim.evTail++ }
  readEvent(idx, out) {
    const o = (idx % EV_CAP) * EV_SIZE;
    for (let k = 0; k < EV_SIZE; k++) out[k] = this.ev[o + k];
    return out;
  }

  // ——— доступ ———
  cellCap(c) { return CAP[c.level]; }
  cellDef(c) {
    return TYPES[c.type].def * (c.spec === 2 ? SPECS.capsule.def : 1);
  }
  cellGrowth(c) {
    if (c.owner < 0) return 0;
    const st = this.strains[c.owner];
    return TYPES[c.type].growth * LEVEL_GROWTH[c.level] * (c.spec === 2 ? SPECS.capsule.growthMul : 1)
      * (1 + c.symBoost) * st.growthMul;
  }
  focusRadius(c) { return TYPES[c.type].focus; }

  inFocus(strain, x, y) {
    if (!this.fog) return true;
    const cs = this.cells;
    for (let i = 0; i < this.nC; i++) {
      const c = cs[i];
      if (c.owner !== strain) continue;
      const dx = x - c.x, dy = y - c.y, R = this.focusRadius(c);
      if (dx * dx + dy * dy < R * R) return true;
    }
    const o = diagramAt(this.diag, x, y);
    return cs[o].owner === strain;
  }
  cellVisible(strain, c) {
    if (!this.fog) return true;
    return this.visCells[strain][c.id] === 1;
  }
  flightCount(strain, target) { return this.flight[strain * MAXC + target]; }
  areaShare(strain) {
    let a = 0;
    for (let i = 0; i < this.nC; i++) if (this.cells[i].owner === strain) a += this.diag.area[i];
    return a;
  }
  population(strain) {
    let p = 0;
    for (let i = 0; i < this.nC; i++) if (this.cells[i].owner === strain) p += this.cells[i].garrison;
    for (let i = 0; i < this.mc; i++) if (this.mowner[i] === strain) p++;
    return p;
  }

  // ——— команды ———
  command(cmd) { this.cmds.push(cmd); }

  _exec(cmd) {
    const s = this.strains[cmd.strain];
    if (!s || !s.alive || this.over) return false;
    switch (cmd.type) {
      case 'send': return this._send(s, cmd);
      case 'upgrade': return this._upgrade(s, cmd);
      case 'spec': return this._spec(s, cmd);
      case 'ability': return this._ability(s, cmd);
    }
    return false;
  }

  _send(s, cmd) {
    const to = this.cells[cmd.to];
    if (!to) return false;
    const frac = cmd.frac ?? 0.5;
    let any = false;
    for (const fid of cmd.from) {
      const c = this.cells[fid];
      if (!c || c.owner !== s.id || fid === cmd.to) continue;
      const n = Math.max(1, Math.floor(c.garrison * frac + 1e-6));
      if (c.garrison < 1) continue;
      const amount = Math.min(n, Math.floor(c.garrison));
      // слить с уже существующим приказом на ту же цель
      let merged = false;
      for (const o of c.orders) if (o.to === cmd.to) { o.left += amount; merged = true; break; }
      if (!merged) c.orders.push({ to: cmd.to, left: amount });
      // выпячивание мембраны в сторону цели
      const dx = to.x - c.x, dy = to.y - c.y, d = Math.hypot(dx, dy) || 1;
      this._ev(EV.SEND, c.id, dx / d, dy / d, s.id);
      any = true;
    }
    return any;
  }

  _upgrade(s, cmd) {
    const c = this.cells[cmd.cell];
    if (!c || c.owner !== s.id || c.level >= 3 || c.up > 0) return false;
    const cost = UPGRADE_COST[c.level];
    if (c.garrison < cost) return false;
    c.garrison -= cost;
    c.up = UPGRADE_TIME;
    this._ev(EV.UPGRADE, c.id, c.level + 1);
    return true;
  }

  _spec(s, cmd) {
    const c = this.cells[cmd.cell];
    if (!c || c.owner !== s.id || c.level < 3 || c.spec !== 0 || c.up > 0) return false;
    const id = { phago: 1, capsule: 2, symbiont: 3 }[cmd.spec];
    if (!id || c.garrison < SPEC_COST) return false;
    c.garrison -= SPEC_COST;
    c.spec = id;
    this._symDirty = true;
    this._ev(EV.SPEC, c.id, id);
    return true;
  }

  canUseAbility(s, id) {
    const a = ABILITIES[id];
    return !!a && s.abilities.includes(id) && s.cd[id] <= 0 && s.nutrient >= a.cost;
  }

  _ability(s, cmd) {
    const id = cmd.ability;
    const a = ABILITIES[id];
    if (!this.canUseAbility(s, id)) return false;
    const aIdx = ['toxin', 'antibiotic', 'nutrient', 'viscosity'].indexOf(id);
    if (id === 'toxin') {
      const c = this.cells[cmd.cell];
      if (!c || c.owner < 0 || c.owner === s.id) return false;
      c.toxin = a.dur;
      this._ev(EV.ABILITY, aIdx, c.x, c.y, s.id, c.id);
    } else if (id === 'antibiotic') {
      const x = cmd.x, y = cmd.y;
      if (!(x >= 0 && x <= WORLD_W && y >= 0 && y <= WORLD_H)) return false;
      this._antibiotic(s, x, y, a);
      this._ev(EV.ABILITY, aIdx, x, y, s.id, -1);
    } else if (id === 'nutrient') {
      const c = this.cells[cmd.cell];
      if (!c || c.owner !== s.id) return false;
      const target = Math.min(c.garrison + a.amount, CAP[c.level] + a.overCap);
      if (target > c.garrison) c.garrison = target;
      this._ev(EV.ABILITY, aIdx, c.x, c.y, s.id, c.id);
    } else if (id === 'viscosity') {
      s.visc = a.dur;
      this._ev(EV.ABILITY, aIdx, WORLD_W / 2, WORLD_H / 2, s.id, -1);
    }
    s.nutrient -= a.cost;
    s.cd[id] = a.cd;
    return true;
  }

  _antibiotic(s, x, y, a) {
    const r2 = a.r * a.r;
    for (let i = 0; i < this.mc; i++) {
      if (this.mowner[i] === s.id) continue;
      const dx = this.mx[i] - x, dy = this.my[i] - y, d2 = dx * dx + dy * dy;
      if (d2 < r2 && this.rng.next() < a.killMic) {
        this.mdoom[i] = this.t + 0.15 + (Math.sqrt(d2) / a.r) * a.spread;
      }
    }
    for (const c of this.cells) {
      if (c.owner < 0 || c.owner === s.id) continue;
      const d = Math.hypot(c.x - x, c.y - y);
      if (d < a.r + c.r * 0.4) {
        // урон гарнизону растёт вместе с кольцом
        c.pendingKill = (c.pendingKill || 0) + 1;
        c.garrison *= 1 - a.killGar;
        this.strains[c.owner].lastFight = this.t;
      }
    }
    this.zones.push({ x, y, r: a.r, t0: this.t, dur: a.spread + 0.6, strain: s.id });
  }

  // ——— спаун микробов ———
  _spawn(c, to, owner) {
    if (this.mc >= MAXM) return -1;
    const t = this.cells[to];
    const dx = t.x - c.x, dy = t.y - c.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
    const jit = (this.rng.next() - 0.5) * 0.7;
    const ang = Math.atan2(dy, dx) + jit;
    const ux = Math.cos(ang), uy = Math.sin(ang);
    const i = this.mc++;
    const px = c.x + ux * c.r * 0.92, py = c.y + uy * c.r * 0.92;
    this.mx[i] = px; this.my[i] = py; this.mpx[i] = px; this.mpy[i] = py;
    this.mvx[i] = ux * 30; this.mvy[i] = uy * 30;
    this.mowner[i] = owner; this.mtarget[i] = to;
    this.mspeed[i] = TYPES[c.type].speed;
    this.mdoom[i] = 0; this.malive[i] = 1; this.muid[i] = this.uidCounter++;
    this.flight[owner * MAXC + to]++;
    return i;
  }

  _kill(i, lysis) {
    if (!this.malive[i]) return;
    this.malive[i] = 0;
    this.deadPending++;
    this.flight[this.mowner[i] * MAXC + this.mtarget[i]]--;
    if (lysis) this._ev(EV.LYSIS, this.mx[i], this.my[i], this.mowner[i]);
  }

  _compact() {
    let w = 0;
    const n = this.mc;
    for (let i = 0; i < n; i++) {
      if (!this.malive[i]) continue;
      if (w !== i) {
        this.mx[w] = this.mx[i]; this.my[w] = this.my[i];
        this.mpx[w] = this.mpx[i]; this.mpy[w] = this.mpy[i];
        this.mvx[w] = this.mvx[i]; this.mvy[w] = this.mvy[i];
        this.mowner[w] = this.mowner[i]; this.mtarget[w] = this.mtarget[i];
        this.mspeed[w] = this.mspeed[i]; this.mdoom[w] = this.mdoom[i];
        this.muid[w] = this.muid[i]; this.malive[w] = 1;
      }
      w++;
    }
    this.mc = w;
    this.deadPending = 0;
  }

  // ——— шаг ———
  step() {
    const dt = DT;
    this.t += dt; this.tick++;
    if (this.cmds.length) {
      const q = this.cmds; this.cmds = [];
      for (const c of q) this._exec(c);
    }
    if (!this.over) {
      for (const s of this.strains) if (s.ai && s.alive) s.ai.update(dt);
    }
    this._cells(dt);
    this._strainTimers(dt);
    this._microbes(dt);
    if (this.deadPending) this._compact();
    if (this.diagDirty) this._rebuildDiagram();
    this._symTimer += dt;
    if (this._symTimer >= 0.5 || this._symDirty) { this._symTimer = 0; this._symDirty = false; this._recomputeSym(); }
    this._visTimer += dt;
    if (this._visTimer >= 0.2) { this._visTimer = 0; this._updateVis(); }
    this._histTimer += dt;
    if (this._histTimer >= 2) { this._histTimer = 0; this._sampleHistory(); }
    this._winTimer += dt;
    if (this._winTimer >= 0.25) { this._winTimer = 0; this._checkOver(); }
  }

  _cells(dt) {
    for (let k = 0; k < this.nC; k++) {
      const c = this.cells[k];
      if (c.toxin > 0) { c.toxin -= dt; if (c.toxin <= 0) { c.toxin = 0; this._ev(EV.TOXIN_END, c.id); } }
      if (c.pendingKill) c.pendingKill = 0;
      // митоз
      if (c.up > 0) {
        c.up -= dt;
        if (c.up <= 0) {
          c.up = 0; c.level++;
          this.diagDirty = true;
          this._ev(EV.UPGRADED, c.id);
        }
      }
      if (c.owner >= 0) {
        const cap = CAP[c.level];
        c.growthRate = this.cellGrowth(c);
        if (c.toxin <= 0 && c.garrison < cap) {
          c.garrison += c.growthRate * dt;
          if (c.garrison > cap) c.garrison = cap;
        }
        // выпуск микробов
        if (c.orders.length && c.toxin <= 0) {
          c.emitAcc += dt * MICROBE.emitRate;
          while (c.emitAcc >= 1 && c.orders.length) {
            const o = c.orders[0];
            if (c.garrison < 1 || o.left <= 0) {
              c.orders.shift();
              continue;
            }
            c.emitAcc -= 1;
            if (this._spawn(c, o.to, c.owner) < 0) { c.emitAcc = 0; break; }
            c.garrison -= 1; o.left--;
            if (o.left <= 0) c.orders.shift();
          }
        } else if (!c.orders.length) c.emitAcc = 0;
        // фагоцит
        if (c.spec === 1) {
          c.phagoCd -= dt;
          if (c.phagoCd <= 0 && c.toxin <= 0) this._phago(c);
        }
      }
      // набухание радиуса
      const fill = Math.min(1, c.garrison / CAP[c.level]);
      const target = this._baseR(c.level, c.type) * (1 + SWELL * fill) * (c.up > 0 ? 1.08 : 1);
      c.r += (target - c.r) * Math.min(1, dt * 3);
    }
  }

  _phago(c) {
    const range = SPECS.phago.range, r2 = range * range;
    let bi = -1, bd = r2;
    for (let i = 0; i < this.mc; i++) {
      if (this.mowner[i] === c.owner || !this.malive[i]) continue;
      const dx = this.mx[i] - c.x, dy = this.my[i] - c.y, d2 = dx * dx + dy * dy;
      if (d2 < bd) { bd = d2; bi = i; }
    }
    if (bi >= 0) {
      c.phagoCd = SPECS.phago.period;
      this._ev(EV.PHAGO, c.id, this.mx[bi], this.my[bi], c.owner);
      this.strains[this.mowner[bi]].lastFight = this.t;
      this._kill(bi, false);
    } else {
      c.phagoCd = 0.1;
    }
  }

  _strainTimers(dt) {
    let anyVisc = false;
    for (const s of this.strains) {
      if (s.visc > 0) { s.visc -= dt; anyVisc = true; if (s.visc < 0) s.visc = 0; }
      for (const k in s.cd) if (s.cd[k] > 0) s.cd[k] = Math.max(0, s.cd[k] - dt);
      if (!s.alive) continue;
      s.nutAcc += dt;
      if (s.nutAcc >= NUTRIENT_PERIOD) {
        s.nutAcc -= NUTRIENT_PERIOD;
        const share = this.areaShare(s.id) * 100;
        s.nutrient = Math.min(NUTRIENT_CAP, s.nutrient + (share / 2) * NUTRIENT_PER_2PCT);
      }
    }
    this.anyVisc = anyVisc;
    for (let i = this.zones.length - 1; i >= 0; i--) {
      if (this.t - this.zones[i].t0 > this.zones[i].dur) this.zones.splice(i, 1);
    }
  }

  slowFactor(owner) {
    if (!this.anyVisc) return 1;
    for (const s of this.strains) if (s.visc > 0 && s.id !== owner) return 1 / ABILITIES.viscosity.slow;
    return 1;
  }

  _microbes(dt) {
    const n = this.mc;
    if (n === 0) return;
    const { mx, my, mvx, mvy, mowner, mtarget, mspeed, malive, mdoom, hHead, hNext, cells } = this;
    const nC = this.nC;
    const rng = this.rng;
    hHead.fill(-1);
    for (let i = 0; i < n; i++) {
      let gx = (mx[i] / HASH) | 0, gy = (my[i] / HASH) | 0;
      if (gx < 0) gx = 0; else if (gx >= HW) gx = HW - 1;
      if (gy < 0) gy = 0; else if (gy >= HH) gy = HH - 1;
      const b = gy * HW + gx;
      hNext[i] = hHead[b]; hHead[b] = i;
    }
    const slow = [1, 1, 1, 1, 1, 1, 1, 1];
    for (let s = 0; s < this.strains.length; s++) slow[s] = this.slowFactor(s);
    const mel2 = MICROBE.meleeDist * MICROBE.meleeDist;
    const sepR2 = 12 * 12, cohR2 = 40 * 40;
    const baseSp = MICROBE.speed;
    const fade = [];
    for (const s of this.strains) fade.push(!s.alive);
    const tNow = this.t;
    for (let i = 0; i < n; i++) {
      if (!malive[i]) continue;
      const own = mowner[i];
      // отравленные антибиотиком
      if (mdoom[i] > 0 && tNow >= mdoom[i]) { this._kill(i, true); continue; }
      // вымирающие штаммы
      if (fade[own] && rng.next() < dt * 0.8) { this._kill(i, true); continue; }
      const x = mx[i], y = my[i];
      this.mpx[i] = x; this.mpy[i] = y;
      const tg = cells[mtarget[i]];
      let dx = tg.x - x, dy = tg.y - y;
      let d2t = dx * dx + dy * dy;
      // прибытие
      const ar = tg.r * 0.9;
      if (d2t < ar * ar) { this._arrive(i, tg); continue; }
      const dt_ = Math.sqrt(d2t) || 1;
      let ax = dx / dt_, ay = dy / dt_;
      let vx = mvx[i], vy = mvy[i];
      // соседи
      let sepX = 0, sepY = 0, cohX = 0, cohY = 0, alX = 0, alY = 0, nn = 0, scanned = 0;
      let gx = (x / HASH) | 0, gy = (y / HASH) | 0;
      if (gx < 0) gx = 0; else if (gx >= HW) gx = HW - 1;
      if (gy < 0) gy = 0; else if (gy >= HH) gy = HH - 1;
      let fought = false;
      for (let oy = -1; oy <= 1 && !fought; oy++) {
        const yy = gy + oy; if (yy < 0 || yy >= HH) continue;
        for (let ox = -1; ox <= 1; ox++) {
          const xx = gx + ox; if (xx < 0 || xx >= HW) continue;
          for (let j = hHead[yy * HW + xx]; j >= 0; j = hNext[j]) {
            if (j === i || !malive[j]) continue;
            const ex = mx[j] - x, ey = my[j] - y, e2 = ex * ex + ey * ey;
            if (mowner[j] !== own) {
              if (e2 < mel2 && !fade[mowner[j]]) {
                // лизис 1:1
                this._kill(i, true); this._kill(j, true);
                this.strains[own].lastFight = tNow; this.strains[mowner[j]].lastFight = tNow;
                fought = true; break;
              }
              continue;
            }
            if (e2 < cohR2 && scanned < 14) {
              scanned++;
              if (e2 < sepR2 && e2 > 0.01) {
                const inv = 1 / Math.sqrt(e2);
                const w = (1 - Math.sqrt(e2) / 12);
                sepX -= ex * inv * w; sepY -= ey * inv * w;
              }
              cohX += ex; cohY += ey; alX += mvx[j]; alY += mvy[j]; nn++;
            }
          }
          if (fought) break;
        }
      }
      if (fought) continue;
      if (nn > 0) {
        const il = 1 / nn;
        ax += sepX * 1.6 + cohX * il * 0.004;
        const vl = Math.sqrt(alX * alX + alY * alY);
        if (vl > 1) { ax += (alX / vl) * 0.18; ay += (alY / vl) * 0.18; }
        ay += sepY * 1.6 + cohY * il * 0.004;
      }
      // обход препятствий (все клетки, кроме цели)
      for (let c = 0; c < nC; c++) {
        if (c === mtarget[i]) continue;
        const cc = cells[c];
        const ox = x - cc.x, oy = y - cc.y;
        const R = cc.r + 16;
        const lim = R + 26;
        const od2 = ox * ox + oy * oy;
        if (od2 > lim * lim) continue;
        const od = Math.sqrt(od2) || 1;
        const push = (lim - od) / (lim - R + 1);
        const nx = ox / od, ny = oy / od;
        // касательная: обходим с той стороны, куда уже смотрит курс
        const cross = ax * (-oy) - ay * (-ox);
        const tx = cross > 0 ? -ny : ny, ty = cross > 0 ? nx : -nx;
        const kk = Math.min(1.6, push) * 1.8;
        ax += nx * kk * 0.9 + tx * kk * 1.1;
        ay += ny * kk * 0.9 + ty * kk * 1.1;
      }
      // границы чаши
      if (x < 30) ax += (30 - x) * 0.05; else if (x > WORLD_W - 30) ax -= (x - (WORLD_W - 30)) * 0.05;
      if (y < 30) ay += (30 - y) * 0.05; else if (y > WORLD_H - 30) ay -= (y - (WORLD_H - 30)) * 0.05;
      // броуновское дрожание
      ax += (rng.next() - 0.5) * 0.9; ay += (rng.next() - 0.5) * 0.9;
      const al = Math.sqrt(ax * ax + ay * ay) || 1;
      const sp = baseSp * mspeed[i] * slow[own];
      const dvx = (ax / al) * sp, dvy = (ay / al) * sp;
      const k = Math.min(1, 5 * dt);
      vx += (dvx - vx) * k; vy += (dvy - vy) * k;
      mvx[i] = vx; mvy[i] = vy;
      mx[i] = x + vx * dt; my[i] = y + vy * dt;
    }
  }

  _arrive(i, tg) {
    const own = this.mowner[i];
    const x = this.mx[i], y = this.my[i];
    const ownerStrain = this.strains[own];
    this._kill(i, false);
    if (!ownerStrain.alive) return;
    if (tg.owner === own) {
      tg.garrison += 1;
      this._ev(EV.ARRIVE, tg.id, x, y, own, 0);
      return;
    }
    // удар по чужой/нейтральной клетке
    const dmg = 1 / this.cellDef(tg);
    tg.garrison -= dmg;
    tg.lastHit = this.t;
    ownerStrain.lastFight = this.t;
    if (tg.owner >= 0) this.strains[tg.owner].lastFight = this.t;
    this._ev(EV.ARRIVE, tg.id, x, y, own, 1);
    if (tg.garrison < 0) this._capture(tg, own, x, y);
  }

  _capture(c, newOwner, x, y) {
    const old = c.owner;
    c.owner = newOwner;
    c.garrison = 1;
    c.level = Math.max(1, c.level - 1);
    c.spec = 0; c.up = 0; c.toxin = 0; c.orders.length = 0; c.emitAcc = 0; c.symBoost = 0;
    this.diagDirty = true; this._symDirty = true;
    const ns = this.strains[newOwner];
    ns.captures++;
    if (old >= 0) {
      const os = this.strains[old];
      os.losses++;
      if (c.startOwner === old) os.startLost++;
    }
    this._ev(EV.CAPTURE, c.id, newOwner, old, x, y);
    this.hist.caps.push({ t: this.t, strain: newOwner, from: old, cell: c.id });
    this._countCells();
    this._checkOver();
  }

  _countCells() {
    for (const s of this.strains) s.cellCount = 0;
    for (const c of this.cells) if (c.owner >= 0) this.strains[c.owner].cellCount++;
  }

  _rebuildDiagram() {
    this.diagDirty = false;
    for (let i = 0; i < this.nC; i++) {
      const c = this.cells[i];
      this._wx[i] = c.x; this._wy[i] = c.y; this._ww[i] = cellWeight(c.level, c.type);
    }
    buildDiagram(this.diag, this._wx, this._wy, this._ww, this.nC);
  }

  _recomputeSym() {
    for (const c of this.cells) c.symBoost = 0;
    for (const a of this.cells) {
      if (a.owner < 0 || a.spec !== 3) continue;
      const R = SPECS.symbiont.range;
      for (const b of this.cells) {
        if (b === a || b.owner !== a.owner) continue;
        const dx = a.x - b.x, dy = a.y - b.y;
        if (dx * dx + dy * dy < R * R) b.symBoost = SPECS.symbiont.boost;
      }
    }
  }

  _updateVis() {
    for (let s = 0; s < this.strains.length; s++) {
      const v = this.visCells[s];
      for (let i = 0; i < this.nC; i++) {
        const c = this.cells[i];
        v[i] = (!this.fog || this.inFocus(s, c.x, c.y)) ? 1 : 0;
      }
    }
  }

  _sampleHistory() {
    this.hist.t.push(Math.round(this.t * 10) / 10);
    for (const s of this.strains) {
      this.hist.pop[s.id].push(Math.round(this.population(s.id)));
      this.hist.area[s.id].push(Math.round(this.areaShare(s.id) * 1000) / 10);
    }
  }

  _checkOver() {
    if (this.over) return;
    this._countCells();
    for (const s of this.strains) {
      if (s.alive && s.cellCount === 0) {
        s.alive = false; s.eliminatedAt = this.t;
        this._ev(EV.ELIMINATED, s.id);
      }
    }
    const alive = this.strains.filter((s) => s.alive);
    if (this.human >= 0) {
      if (!this.strains[this.human].alive) {
        this.over = { result: 'lose', winner: alive.length ? alive[0].id : -1, time: this.t };
      } else if (alive.length === 1) {
        this.over = { result: 'win', winner: this.human, time: this.t };
      }
    } else if (alive.length <= 1) {
      this.over = { result: 'end', winner: alive.length ? alive[0].id : -1, time: this.t };
    }
    if (!this.over && this.t >= LIMIT_TIME) {
      let best = -1, ba = -1;
      for (const s of alive) { const a = this.areaShare(s.id); if (a > ba) { ba = a; best = s.id; } }
      this.over = { result: this.human >= 0 ? 'timeout' : 'end', winner: best, time: this.t, timeout: true };
    }
    if (this.over) this._sampleHistory();
  }

  // Принудительный итог (только для теста экранов)
  force(result) {
    this._sampleHistory();
    const w = result === 'win' ? Math.max(0, this.human) : (this.strains.find((s) => s.id !== this.human)?.id ?? 0);
    this.over = { result, winner: w, time: this.t, forced: true };
  }

  // Сводка для UI/теста
  snapshot() {
    return {
      t: this.t, over: this.over,
      strains: this.strains.map((s) => ({
        id: s.id, kind: s.kind, character: s.character, alive: s.alive, nutrient: Math.floor(s.nutrient),
        cells: s.cellCount, pop: Math.round(this.population(s.id)), area: Math.round(this.areaShare(s.id) * 100),
      })),
      cells: this.cells.map((c) => ({
        id: c.id, owner: c.owner, g: Math.floor(c.garrison), level: c.level, type: c.type, spec: c.spec,
        x: Math.round(c.x), y: Math.round(c.y),
      })),
      microbes: this.mc,
    };
  }
}
