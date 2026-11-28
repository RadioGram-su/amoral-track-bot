// Визуальное состояние препарата (общее для WebGL и Canvas): мягкие тела, микробы, эффекты, стекло.
import { MAXM } from '../core/sim.js';
import { B } from '../core/balance.js';
import { CellBody, smooth, easeOut } from './softbody.js';
import { ColonyField } from './colony.js';
import { RGB, strainRGB, mixRGB } from './palette.js';

const TAU = Math.PI * 2;
const WHITE = [1, 1, 1];
const MURK = [0.33, 0.3, 0.25];

function srand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// таблицы спрайтов по номеру кадра — без склейки строк в горячем цикле
function spr(S, base, i) {
  const k = '_' + base;
  let t = S[k];
  if (!t) { t = S[k] = []; for (let j = 0; j < 9; j++) t[j] = S[base + j]; }
  return t[i];
}

// растекание капли: критически демпфированная пружина, ~1.2 с
function spread(t) { const w = 5; return Math.max(0.06, 1 - (1 + w * t) * Math.exp(-w * t)); }

// старение эффектов: удаление перестановкой с концом (без splice), мёртвые — обратно в пул
function ageArr(arr, life, dt, pool) {
  for (let i = arr.length - 1; i >= 0; i--) {
    const e = arr[i];
    e.t += dt;
    if (e.t > life) { arr[i] = arr[arr.length - 1]; arr.pop(); if (pool) pool.push(e); }
  }
}

function angDiff(a, b) { let d = a - b; d -= Math.round(d / TAU) * TAU; return d; }

export class Scene {
  constructor(noise2, noise3) {
    this.noise2 = noise2; this.noise3 = noise3;
    this.sim = null;
    this.time = 0;
    this.quality = 2;
    this.player = 0;
    this.fogOn = false;
    // микробы
    this.px = new Float64Array(MAXM); this.py = new Float64Array(MAXM);
    this.ang = new Float32Array(MAXM); this.ph = new Float32Array(MAXM);
    this.seen = new Uint32Array(MAXM); this.born = new Float32Array(MAXM);
    this.pale = new Float32Array(MAXM);
    // эффекты
    this.puffs = []; this.pops = []; this.drops = []; this.rings = []; this.nutr = []; this.ghosts = [];
    this.waves = []; this.lenses = [];
    this.tremble = { x: 0, y: 0, vx: 0, vy: 0 };
    this.visc = 0; this.viscT = 0;
    this.highlight = new Map();
    this.hooks = { capture: null };
    this.decor = [];
    this.reduced = false;
  }

  attach(sim, { player = 0, fog = false, seed = 1 } = {}) {
    this.sim = sim;
    this.player = player;
    this.fogOn = fog;
    const nodes = this.quality >= 2 ? 32 : 22;
    this.bodies = sim.cells.map((c) => new CellBody(c, nodes, this.noise2));
    for (const b of this.bodies) {
      b.neighbors = this.bodies.filter((o) => o !== b && Math.hypot(o.x - b.x, o.y - b.y) < 220);
      b.owner = sim.cells[b.id].owner;
    }
    this.colony = new ColonyField(sim.W, sim.H, this.noise2);
    this.colony.sync(sim.cells);
    this.colony.update(0);
    this.colony.updateFog(1, sim.cells, player, fog);
    this.colony.fog.set(this.colony._fogTarget || this.colony.fog);
    this.seen.fill(0);
    this.puffs.length = this.pops.length = this.drops.length = this.rings.length = this.nutr.length = this.ghosts.length = this.waves.length = 0;
    this.visc = 0; this.viscT = 0;
    this.makeDecor(seed);
    this.beforeStep();
  }

  setQuality(q) {
    this.quality = q;
    const nodes = q >= 2 ? 32 : 22;
    if (this.bodies) for (const b of this.bodies) b.setNodes(nodes);
  }

  // стекло: в мировых координатах и только внутри чашки; пузырьки не ложатся на клетки
  makeDecor(seed) {
    const r = srand(seed * 13 + 5);
    const W = this.sim.W, H = this.sim.H, cells = this.sim.cells;
    this.decor = [];
    const free = (x, y, rad) => cells.every((c) => Math.hypot(c.x - x, c.y - y) > rad + B.radius[3] * 1.2 + 8);
    const place = (rad, tries, edgeBias) => {
      for (let t = 0; t < tries; t++) {
        let x = rad + r() * (W - 2 * rad), y = rad + r() * (H - 2 * rad);
        if (edgeBias) x = r() < 0.5 ? rad + 4 + r() * 30 : W - rad - 4 - r() * 30;
        if (free(x, y, rad)) return { x, y };
      }
      return null;
    };
    const big = 1.0 + r() * 0.45;
    let p = place(36.5 * big, 60, true);
    if (p) this.decor.push({ kind: 'bubble', x: p.x, y: p.y, s: big, rot: 0, ph: r() * 6 });
    for (let i = 0; i < 2; i++) {
      const sm = 0.2 + r() * 0.18;
      p = place(36.5 * sm, 40, false);
      if (p) this.decor.push({ kind: 'bubble', x: p.x, y: p.y, s: sm, rot: 0, ph: r() * 6 });
    }
    for (let i = 0; i < 16; i++) this.decor.push({ kind: 'dust' + (i % 3), x: 10 + r() * (W - 20), y: 10 + r() * (H - 20), s: 0.5 + r() * 1.1, rot: r() * TAU, ph: 0 });
    for (let i = 0; i < 2; i++) this.decor.push({ kind: 'fiber', x: 150 + r() * (W - 300), y: 150 + r() * (H - 300), s: 0.8 + r() * 0.6, rot: r() * TAU, ph: 0 });
    for (let i = 0; i < 2; i++) this.decor.push({ kind: 'scratch', x: 180 + r() * (W - 360), y: 120 + r() * (H - 240), s: 1.0 + r() * 1.1, rot: (r() - 0.5) * 1.2, ph: 0 });
  }

  // копия позиций до шага симуляции — для интерполяции
  beforeStep() {
    const s = this.sim;
    if (!s) return;
    const n = s.mhi;
    const px = this.px, py = this.py, mx = s.mx, my = s.my;
    for (let i = 0; i < n; i++) { px[i] = mx[i]; py[i] = my[i]; }
    this.prevHi = n;
  }

  cellColor(b) {
    const c = this.sim.cells[b.id];
    let col = strainRGB(c.owner);
    if (b.capture) {
      const p = Math.min(1, b.capture.t / 1.5);
      col = mixRGB(strainRGB(b.capture.from), strainRGB(b.capture.to), smooth(0.2, 0.95, p));
    }
    return col;
  }

  onEvents(evs, fx) {
    const s = this.sim;
    for (const e of evs) {
      switch (e.type) {
        case 'release': {
          const b = this.bodies[e.cell];
          b.impulse(e.a, 34, 0.26);
          this.born[e.slot] = this.time;
          this.seen[e.slot] = s.mid[e.slot];
          this.ang[e.slot] = e.a;
          this.px[e.slot] = s.mx[e.slot]; this.py[e.slot] = s.my[e.slot];
          break;
        }
        case 'arrive': {
          const b = this.bodies[e.cell];
          const a = Math.atan2(e.y - b.y, e.x - b.x);
          b.impulse(a, e.own ? -10 : -24, 0.3);
          if (!e.own) this.puff(e.x, e.y, e.strain, 0.45);
          break;
        }
        case 'lysis':
          this.puff(e.x, e.y, e.strain, 1);
          this.pop(e.x, e.y);
          break;
        case 'capture': {
          const b = this.bodies[e.cell];
          b.pulseAll(-60);
          b.capture = { t: 0, from: e.from, to: e.to, ea: Math.atan2(e.y - b.y, e.x - b.x) };
          this.colony.startCapture(e.cell, e.from, e.to, e.x, e.y);
          const big = e.from >= 0 || s.cells[e.cell].level >= 2;
          if (big && !this.reduced) {
            const a = Math.random() * TAU;
            this.tremble.vx += Math.cos(a) * 30; this.tremble.vy += Math.sin(a) * 30;
            this.waves.push({ x: b.x, y: b.y, t: 0 });
          }
          break;
        }
        case 'upgradeStart': {
          const b = this.bodies[e.cell];
          if (e.kind === 'level') b.startMitosis(B.upgradeTime);
          else { b.pulseAll(20); b.specGrow = 0; }
          break;
        }
        case 'upgradeDone': {
          const b = this.bodies[e.cell];
          for (let i = 0; i < b.N; i++) b.v[i] += (Math.random() - 0.5) * 26;
          b.Rv += 18;
          break;
        }
        case 'ability':
          if (e.ability === 'antibiotic') { this.drops.push({ x: e.x, y: e.y, t: 0, fall: e.fall }); }
          else if (e.ability === 'nutrient') { this.nutr.push({ cell: e.cell, t: 0 }); }
          else if (e.ability === 'viscosity') { this.viscT = B.abilities.viscosity.dur; this.viscStrain = e.strain; }
          else if (e.ability === 'toxin') { const b = this.bodies[e.cell]; b.pulseAll(-14); }
          break;
        case 'antibioticHit': {
          this.rings.push({ x: e.x, y: e.y, t: 0 });
          const R2 = B.abilities.antibiotic.radius ** 2;
          for (let i = 0; i < s.mhi; i++) {
            if (!s.malive[i] || s.ms[i] === e.strain) continue;
            const dx = s.mx[i] - e.x, dy = s.my[i] - e.y;
            if (dx * dx + dy * dy < R2) this.pale[i] = 1;
          }
          for (const b of this.bodies) {
            const c = s.cells[b.id];
            if (c.owner !== e.strain && Math.hypot(b.x - e.x, b.y - e.y) < B.abilities.antibiotic.radius) b.pulseAll(-22);
          }
          break;
        }
        case 'phago': {
          const b = this.bodies[e.cell];
          const a = Math.atan2(e.y - b.y, e.x - b.x);
          const d = Math.hypot(e.x - b.x, e.y - b.y) - b.R;
          b.pods.push({ a, t: 0, len: Math.min(30, Math.max(8, d * 0.55)) });
          this.ghosts.push({ x: e.x, y: e.y, cell: e.cell, t: 0, strain: e.strain, a: Math.random() * TAU });
          break;
        }
      }
      if (fx) fx(e);
    }
  }

  // пулы: без аллокаций в бою
  puff(x, y, strain, k) {
    if (this.puffs.length > 420) return;
    const p = (this.puffPool || (this.puffPool = [])).pop() || {};
    p.x = x + (Math.random() - 0.5) * 3; p.y = y + (Math.random() - 0.5) * 3; p.t = 0; p.s = strain; p.k = k;
    this.puffs.push(p);
  }
  pop(x, y) {
    if (this.pops.length > 120) return;
    const p = (this.popPool || (this.popPool = [])).pop() || {};
    p.x = x; p.y = y; p.t = 0;
    this.pops.push(p);
  }

  // реальное время кадра (не зависит от ×2)
  update(dt, simDt) {
    const s = this.sim;
    if (!s) return;
    this.time += dt;
    const time = this.time;
    this.colony.sync(s.cells);
    this.colony.update(dt);
    this.colony.updateFog(dt, s.cells, this.player, this.fogOn);
    // мембраны: фиксированный шаг 1/120
    this.physAcc = (this.physAcc || 0) + Math.min(dt, 0.05);
    const h = 1 / 120;
    while (this.physAcc >= h) {
      this.physAcc -= h;
      for (const b of this.bodies) b.physics(h, time, s.cells[b.id]);
    }
    for (const b of this.bodies) {
      const c = s.cells[b.id];
      const hl = this.highlight.get(b.id) || 0;
      b.press += ((hl > 1.5 ? 1 : 0) - b.press) * Math.min(1, dt * 14);
      b.toxinVis += ((c.toxin > 0 ? 1 : 0) - b.toxinVis) * Math.min(1, dt * 2.2);
      b.flow = 1 - b.toxinVis;
      for (const o of b.organelles) { o.a += o.w * b.flow * dt; o.ph += dt * (0.6 + o.s); }
      if (b.capture) { b.capture.t += dt; if (b.capture.t > 1.8) b.capture = null; }
      if (b.specGrow != null) { b.specGrow += dt / B.upgradeTime; if (b.specGrow >= 1) b.specGrow = null; }
      // мельтешение внутри: броуновское движение
      const want = Math.min(b.inner.length, Math.round(2 + Math.max(0, c.garrison) / 5));
      for (let i = 0; i < b.inner.length; i++) {
        const m = b.inner[i];
        m.vis += ((i < want ? 1 : 0) - m.vis) * Math.min(1, dt * 3);
        const k = b.flow * 0.75 + 0.25;
        m.x += (Math.random() - 0.5) * dt * 0.9 * k + Math.cos(m.a) * dt * 0.09 * k;
        m.y += (Math.random() - 0.5) * dt * 0.9 * k + Math.sin(m.a) * dt * 0.09 * k;
        m.a += (Math.random() - 0.5) * dt * 6;
        const rr = Math.hypot(m.x, m.y);
        if (rr > 0.62) { m.x *= 0.62 / rr; m.y *= 0.62 / rr; m.a += Math.PI * 0.5; }
        m.ph += dt * 12;
      }
      b.nuc.x = b.nuc.bx + 0.05 * this.noise2(b.id * 1.7, time * 0.05);
      b.nuc.y = b.nuc.by + 0.05 * this.noise2(b.id * 1.7 + 40, time * 0.05);
      b.flagPh += dt * 16 * (0.3 + 0.7 * b.flow);
      for (let i = b.food.length - 1; i >= 0; i--) { b.food[i].t += dt; if (b.food[i].t > 3.2) b.food.splice(i, 1); }
      if (b.owner !== c.owner) b.owner = c.owner;
    }
    // микробы в среде
    const n = s.mhi;
    const k = Math.min(1, dt * 9);
    for (let i = 0; i < n; i++) {
      if (!s.malive[i]) continue;
      if (this.seen[i] !== s.mid[i]) { this.seen[i] = s.mid[i]; this.born[i] = time; this.ang[i] = Math.atan2(s.mvy[i], s.mvx[i]); this.pale[i] = 0; }
      const vx = s.mvx[i], vy = s.mvy[i];
      const sp = Math.hypot(vx, vy);
      if (sp > 4) this.ang[i] += angDiff(Math.atan2(vy, vx), this.ang[i]) * k;
      this.ph[i] += dt * (5 + sp * 0.16);
      if (this.pale[i] > 0) this.pale[i] = Math.max(0, this.pale[i] - dt * 0.8);
    }
    // эффекты
    ageArr(this.puffs, 3.2, dt, this.puffPool || (this.puffPool = []));
    ageArr(this.pops, 0.25, dt, this.popPool || (this.popPool = []));
    ageArr(this.rings, 4.2, dt, null); ageArr(this.waves, 1.4, dt, null);
    for (let i = this.drops.length - 1; i >= 0; i--) { const d = this.drops[i]; d.t += dt; if (d.t > d.fall + 0.05) this.drops.splice(i, 1); }
    for (let i = this.nutr.length - 1; i >= 0; i--) {
      const d = this.nutr[i]; const prev = d.t; d.t += dt;
      if (prev < 0.55 && d.t >= 0.55) { const b = this.bodies[d.cell]; b.Rv += 55; b.pulseAll(16); }
      if (d.t > 1.1) this.nutr.splice(i, 1);
    }
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      const g = this.ghosts[i]; g.t += dt;
      const b = this.bodies[g.cell];
      const e = Math.min(1, g.t / 0.55);
      g.x += (b.x - g.x) * Math.min(1, dt * (2 + e * 6));
      g.y += (b.y - g.y) * Math.min(1, dt * (2 + e * 6));
      if (g.t > 0.6) { b.food.push({ t: 0, a: Math.random() * TAU, r: 0.35 + Math.random() * 0.3 }); this.ghosts.splice(i, 1); }
    }
    if (this.viscT > 0) this.viscT -= dt;
    this.visc += ((this.viscT > 0 ? 1 : 0) - this.visc) * Math.min(1, dt * 1.8);
    // дрожь чашки: пружина
    const T = this.tremble;
    const tn = Math.min(24, Math.max(1, Math.ceil(dt * 120))), th = dt / tn;
    for (let i = 0; i < tn; i++) {
      T.vx += (-170 * T.x - 13 * T.vx) * th; T.vy += (-170 * T.y - 13 * T.vy) * th;
      T.x += T.vx * th; T.y += T.vy * th;
    }
    if (!Number.isFinite(T.x + T.y + T.vx + T.vy)) { T.x = T.y = T.vx = T.vy = 0; }
    T.x = Math.max(-2, Math.min(2, T.x)); T.y = Math.max(-2, Math.min(2, T.y));
    // пузырьки едва заметно покачиваются под покровным стеклом
    for (const d of this.decor) if (d.kind === 'bubble') d.ph += dt * 0.15;
    for (const b of this.bodies) b.buildOutline();
  }

  // ---------- выдача спрайтов: q(sprite, x, y, rot, sx, sy, rgb, dye, ink, halo, fade) ----------
  emitUnder(q, S) {
    const s = this.sim;
    // облачка красителя: диффузия — радиус ~ √t, плотность ~ 1/r²
    for (const p of this.puffs) {
      const r = 3 + 8.2 * Math.sqrt(p.t);
      const a = Math.min(1, p.t / 0.08) * 0.62 * p.k * (3 * 3 * 2.2) / (r * r + 3 * 3 * 1.2);
      const f = this.fogFade(p.x, p.y, p.s);
      if (f > 0.02) q(S.puff, p.x, p.y, 0, r / 10, r / 10, strainRGB(p.s), a, 0, 0, f);
    }
    // след антибиотика: среда светлеет внутри диска
    for (const r of this.rings) {
      const R = B.abilities.antibiotic.radius * spread(r.t);
      const fade = r.t < 3 ? 1 : Math.max(0, 1 - (r.t - 3) / 1.2);
      q(S.puff, r.x, r.y, 0, (R * 1.12) / 16, (R * 1.12) / 16, WHITE, 0.2 * fade, 0, 0, 1);
    }
    // нити симбионтов
    const cells = s.cells;
    for (const b of this.bodies) {
      const c = cells[b.id];
      if (c.owner < 0) continue;
      const col = this.cellColor(b);
      if (c.spec === 'symbiont' || (c.upgrading && c.upgrading.kind === 'symbiont')) {
        const grow = c.spec === 'symbiont' ? 1 : 1 - c.upgrading.t / c.upgrading.total;
        for (const o of this.bodies) {
          if (o === b || cells[o.id].owner !== c.owner) continue;
          const d = Math.hypot(o.x - b.x, o.y - b.y);
          if (d > B.symbiont.radius) continue;
          this.thread(q, S, b, o, col, grow);
        }
      }
      const f = this.fogFade(b.x, b.y, c.owner);
      // жгутики жгутиковой клетки
      if (c.type === 'flagellar') {
        for (let j = 0; j < 3; j++) {
          const a = j * 2.09 + b.id * 0.7 + 0.22 * Math.sin(this.time * 0.35 + j * 1.7);
          const r = b.radiusAt(a) - 1;
          const fr = Math.floor((b.flagPh + j * 2.7) % 8 + 8) % 8;
          const len = (1.35 + 0.15 * j) * b.R;
          q(spr(S, 'flag', fr), b.x + Math.cos(a) * r, b.y + Math.sin(a) * r, a, len / 38, 0.8, col, 0.7, 0.3, 0.35, f);
        }
      }
      // реснички хеморецептора: метахрональная волна
      if (c.type === 'chemo') {
        const nC = this.quality >= 2 ? 22 : 14;
        for (let j = 0; j < nC; j++) {
          const a0 = (j / nC) * TAU + b.id;
          const r = b.radiusAt(a0) - 0.5;
          const a = a0 + 0.4 * Math.sin(this.time * 5 - j * 0.9);
          q(S.cilium, b.x + Math.cos(a0) * r, b.y + Math.sin(a0) * r, a, (b.R * 0.17) / 7, 0.75, col, 0.65, 0.4, 0.2, f);
        }
      }
    }
  }

  thread(q, S, a, b, col, grow) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const d = Math.hypot(dx, dy);
    const ux = dx / d, uy = dy / d;
    const L = (d - a.R - b.R) * grow;
    if (L < 2) return;
    const x0 = a.x + ux * a.R, y0 = a.y + uy * a.R;
    for (let k = 0; k < 2; k++) {
      const off = (k - 0.5) * 7;
      const segs = 8;
      let lx = x0 - uy * off, ly = y0 + ux * off;
      for (let i = 1; i <= segs; i++) {
        const t = i / segs;
        const w = Math.sin(t * Math.PI) * (5 + 2 * Math.sin(this.time * 0.8 + k * 2 + a.id)) * (k ? 1 : -1);
        const nx = x0 + ux * L * t - uy * (off * (1 - t * 0.7) + w), ny = y0 + uy * L * t + ux * (off * (1 - t * 0.7) + w);
        const sl = Math.hypot(nx - lx, ny - ly);
        q(S.line, lx, ly, Math.atan2(ny - ly, nx - lx), sl / 8, 0.55, col, 0.45, 0.35, 0.2, 0.85);
        lx = nx; ly = ny;
      }
    }
  }

  fogFade(x, y, strain) {
    if (!this.fogOn || strain === this.player) return 1;
    return Math.max(0, Math.min(1, (this.colony.focusAt(x, y) - 0.25) / 0.6));
  }

  emitInterior(q, S) {
    const s = this.sim;
    const t = this.time;
    for (const b of this.bodies) {
      const c = s.cells[b.id];
      const col = c.owner >= 0 || b.capture ? this.cellColor(b) : RGB.neutral;
      const neutral = c.owner < 0 && !b.capture;
      const dens = neutral ? 0.35 : 1;
      const R = b.R;
      const lvl = c.level;
      const tox = b.toxinVis;
      const ocol = tox > 0 ? mixRGB(col, MURK, tox * 0.5) : col;
      // органеллы (циклоз)
      const nOrg = this.quality >= 2 ? [0, 8, 12, 18][lvl] : [0, 5, 8, 11][lvl];
      for (let i = 0; i < nOrg; i++) {
        const o = b.organelles[i];
        const rr = o.r * R * (1 + 0.04 * Math.sin(o.ph));
        const x = b.x + Math.cos(o.a) * rr, y = b.y + Math.sin(o.a) * rr;
        if (o.kind === 0) q(S.granule, x, y, 0, o.s * 1.05, o.s * 1.05, ocol, 0.95 * dens, 0.62 * dens, 0.3, 1);
        else if (o.kind === 1) q(S.vacuole, x, y, 0, o.s * 0.85, o.s * 0.85, ocol, 0, 0.5 * dens, 0.65, 1);
        else q(S.rod, x, y, o.a + 1.3 + o.rot, o.s * 1.1, o.s * 1.1, ocol, 0.75 * dens, 0.42 * dens, 0, 1);
      }
      // осадок при токсине
      if (tox > 0.05) {
        for (let i = 0; i < 7; i++) {
          const a = i * 2.4 + b.id, rr = (0.25 + ((i * 0.37) % 0.5)) * R;
          q(S.granule, b.x + Math.cos(a) * rr, b.y + Math.sin(a) * rr, 0, 0.7, 0.7, MURK, 0.7 * tox, 0.4 * tox, 0, 1);
        }
      }
      // мельтешение микробов внутри
      if (!neutral) {
        for (const m of b.inner) {
          if (m.vis < 0.02) continue;
          q(S.inner, b.x + m.x * R, b.y + m.y * R, m.a, 1.25, 1.25, col, 0.85 * m.vis, 0.45 * m.vis, 0, 1);
        }
      }
      // пищевые вакуоли фагоцита
      for (const fd of b.food) {
        const e = 1 - fd.t / 3.2;
        q(S.soft, b.x + Math.cos(fd.a) * fd.r * R, b.y + Math.sin(fd.a) * fd.r * R, 0, 0.35 + 0.25 * e, 0.35 + 0.25 * e, col, 0.6 * e, 0.4 * e, 0, 1);
      }
      // веретено деления (делящийся тип и во время митоза)
      const m = b.mitosis;
      const spindle = c.type === 'divider' ? 0.8 : 0;
      const mp = m ? Math.sin(Math.PI * Math.min(1, m.t / m.dur)) : 0;
      const sp = Math.max(spindle, mp);
      const phi = m ? m.phi : t * 0.07 + b.id;
      if (sp > 0.05) {
        const pole = R * (0.42 + 0.12 * mp);
        const ax = Math.cos(phi) * pole, ay = Math.sin(phi) * pole;
        for (let k = -3; k <= 3; k++) {
          const bulge = k * R * 0.07;
          const mx = b.x - Math.sin(phi) * bulge, my = b.y + Math.cos(phi) * bulge;
          for (let sgn = -1; sgn <= 1; sgn += 2) {
            const x0 = b.x + ax * sgn, y0 = b.y + ay * sgn;
            const L = Math.hypot(mx - x0, my - y0);
            q(S.line, x0, y0, Math.atan2(my - y0, mx - x0), L / 8, 0.28, col, 0.25 * sp * dens, 0.3 * sp * dens, 0, 1);
          }
        }
      }
      // ядро; при митозе — два, расходятся и снова сливаются
      const nucR = R * (0.3 + 0.03 * lvl);
      const ns = nucR / 9;
      const nx = b.x + b.nuc.x * R, ny = b.y + b.nuc.y * R;
      const nucCol = tox > 0 ? mixRGB(col, MURK, tox * 0.6) : col;
      const nd = (neutral ? 0.45 : 1) * (1 + tox * 0.3);
      const nucSpr = spr(S, 'nucleus', lvl);
      if (m) {
        const p = m.t / m.dur;
        const sep = R * 0.44 * smooth(0.12, 0.42, p) * (1 - smooth(0.62, 0.92, p));
        const sc = ns * (1 - 0.22 * smooth(0.12, 0.42, p) * (1 - smooth(0.62, 0.92, p)));
        q(nucSpr, nx + Math.cos(phi) * sep, ny + Math.sin(phi) * sep, b.id, sc, sc, nucCol, nd, 0.7 * nd, 0.35, 1);
        if (sep > 0.5) q(nucSpr, nx - Math.cos(phi) * sep, ny - Math.sin(phi) * sep, b.id + 2, sc, sc, nucCol, nd, 0.7 * nd, 0.35, 1);
      } else {
        q(nucSpr, nx, ny, b.id + Math.sin(t * 0.1 + b.id) * 0.2, ns, ns, nucCol, nd, 0.7 * nd, 0.35, 1);
      }
    }
  }

  emitMicrobes(q, S, alpha) {
    const s = this.sim;
    const n = s.mhi;
    const t = this.time;
    for (let i = 0; i < n; i++) {
      if (!s.malive[i]) continue;
      const st = s.ms[i];
      let x = s.mx[i], y = s.my[i];
      if (i < this.prevHi && this.seen[i] === s.mid[i]) { x = this.px[i] + (x - this.px[i]) * alpha; y = this.py[i] + (y - this.py[i]) * alpha; }
      const f = this.fogFade(x, y, st);
      if (f <= 0.01) continue;
      const age = t - this.born[i];
      const e = Math.min(1, age / 0.3);
      const sc = 1.55 * (0.55 + 0.45 * easeOut(e));
      let col = strainRGB(st);
      if (this.pale[i] > 0) col = mixRGB(col, WHITE, this.pale[i] * 0.7);
      const fr = Math.floor((this.ph[i] / TAU) * 8) & 7;
      const dying = s.mdie[i] > 0 ? 0.6 : 1;
      q(spr(S, 'microbe', fr), x, y, this.ang[i], sc, sc, col, 0.95 * dying, 0.85, 0.65, f * easeOut(e));
    }
    for (const g of this.ghosts) {
      const e = Math.max(0, 1 - g.t / 0.6);
      q(S.microbe0, g.x, g.y, g.a + g.t * 4, 1.1 * e + 0.2, 1.1 * e + 0.2, strainRGB(g.strain), 0.8, 0.6, 0.3, e);
    }
  }

  emitTop(q, S, view) {
    for (const p of this.pops) {
      const e = p.t / 0.25;
      q(S.pop, p.x, p.y, 0, 0.12 + e * 0.35, 0.12 + e * 0.35, RGB.ink, 0, 0.6 * (1 - e), 0, 1);
    }
    // капля антибиотика падает: из-за фокуса — большая и бледная, затем собирается
    for (const d of this.drops) {
      const p = Math.min(1, d.t / d.fall);
      const sc = (2.2 - 1.3 * p * p) * 1.1;
      q(S.drop, d.x, d.y, 0, sc, sc, WHITE, 0, 0.12 + 0.18 * p, 0.35 + 0.35 * p, 0.3 + 0.7 * p);
    }
    // мениск растекающейся капли
    for (const r of this.rings) {
      const R = B.abilities.antibiotic.radius * spread(r.t);
      const fade = r.t < 1.4 ? 1 : Math.max(0, 1 - (r.t - 1.4) / 1.4);
      const sc = R / 118;
      if (fade > 0) q(S.ring, r.x, r.y, 0, sc, sc, WHITE, 0, 0.45 * fade, 0.3 * fade, 1);
    }
    // питательная капля
    for (const d of this.nutr) {
      const b = this.bodies[d.cell];
      const p = d.t;
      const sc = p < 0.55 ? (b.R / 27) * (1.5 - 0.6 * easeOut(p / 0.55)) : (b.R / 27) * 0.9 * (1 - (p - 0.55) / 0.55);
      const a = p < 0.55 ? 0.3 + 0.7 * easeOut(p / 0.55) : Math.max(0, 1 - (p - 0.55) / 0.55);
      if (sc > 0) q(S.drop, b.x - 4, b.y - 6 + (p < 0.55 ? -18 * (1 - p / 0.55) : 0), 0, sc, sc, WHITE, 0, 0.55, 0.75, a);
    }
    // стекло: пузырьки, пылинки, волокна, царапины (внутри чашки)
    void view;
    for (const d of this.decor) {
      const x = d.x + (d.kind === 'bubble' ? Math.sin(d.ph) * 1.5 : 0), y = d.y + (d.kind === 'bubble' ? Math.cos(d.ph * 0.8) * 1.2 : 0);
      if (d.kind === 'bubble') q(S.bubble, x, y, 0, d.s, d.s, WHITE, 0, 0.72, 0.85, 0.9);
      else if (d.kind === 'fiber') q(S.fiber, x, y, d.rot, d.s, d.s, RGB.ink, 0, 0.32, 0.5, 1);
      else if (d.kind === 'scratch') q(S.scratch, x, y, d.rot, d.s, d.s, WHITE, 0, 0.18, 0.55, 1);
      else q(S[d.kind], x, y, d.rot, d.s, d.s, RGB.ink, 0, 0.42, 0.55, 1);
    }
  }
}
