// Колонии: биоплёнка цвета штамма на поле низкого разрешения. Края — органичные (шум, мягкое затухание),
// между враждующими колониями — тонкая линия демаркации. Захват: краситель растекается диффузией от точки входа.
import { createNoise2D } from 'simplex-noise';
import { Rng } from '../core/rng.js';
import { WORLD_W, WORLD_H } from '../core/balance.js';
import { createDiagram, buildDiagram, cellWeight } from '../core/voronoi.js';
import { LEVEL_RADIUS, TYPES } from '../core/balance.js';
import { PAL, hex, mixHex, mkCanvas } from './textures.js';

const RES = 6;

export class ColonyField {
  constructor() {
    this.diag = createDiagram(RES);
    this.nx = this.diag.nx; this.ny = this.diag.ny;
    const n = this.nx * this.ny;
    this.canvas = mkCanvas(this.nx, this.ny);
    this.ctx = this.canvas.getContext('2d');
    this.img = this.ctx.createImageData(this.nx, this.ny);
    this.L = new Int8Array(n);
    this.dist = new Float32Array(n);
    this.noiseA = new Float32Array(n);   // плотность плёнки
    this.noiseB = new Float32Array(n);   // смещение края
    const rng = new Rng(9001);
    const noise = createNoise2D(() => rng.next());
    for (let j = 0; j < this.ny; j++) for (let i = 0; i < this.nx; i++) {
      const x = i * RES, y = j * RES;
      const a = noise(x * 0.0065, y * 0.0065) * 0.6 + noise(x * 0.02, y * 0.02) * 0.4;
      const b = noise(x * 0.011 + 40, y * 0.011 + 17) * 0.65 + noise(x * 0.035, y * 0.035 + 9) * 0.35;
      this.noiseA[j * this.nx + i] = 0.5 + 0.5 * a;
      this.noiseB[j * this.nx + i] = 0.5 + 0.5 * b;
    }
    this.col = PAL.strain.map((c) => hex(mixHex(c, '#fffaf0', 0.10)));
    this.xs = new Float32Array(64); this.ys = new Float32Array(64); this.ws = new Float32Array(64);
    this.dispW = []; this.tgtW = []; this.reach = []; this.reachT = []; this.ff = new Float32Array(n);
    this.owner = []; this.dye = [];
    this.n = 0;
    this.dirty = true; this.rebuildT = 0; this.drawT = 0;
    this.lines = []; this.linesVersion = 0; this.linesDirty = true;
  }

  // Инициализация по состоянию симуляции
  reset(cells) {
    this.n = cells.length;
    this.owner = cells.map((c) => c.owner);
    this.dispW = cells.map((c) => cellWeight(c.level, c.type));
    this.tgtW = this.dispW.slice();
    this.reach = cells.map((c) => reachOf(c.level, c.type)); this.reachT = this.reach.slice();
    this.dye = cells.map(() => null);
    this.cx = cells.map((c) => c.x); this.cy = cells.map((c) => c.y); this.cr = cells.map((c) => c.r);
    this._rebuildDiagram();
    this.dirty = true;
    this.draw(0);
  }

  setLevel(i, level, type) { this.tgtW[i] = cellWeight(level, type); this.reachT[i] = reachOf(level, type); }
  setOwner(i, from, to, x, y) {
    this.owner[i] = to;
    this.dye[i] = { from, to, t: 0, x, y, dur: 2.9 };
    this.dirty = true;
  }

  // power diagram с запоминанием второй по близости клетки и расстояния до границы территории
  _rebuildDiagram() {
    const n = this.n, { nx, ny, owner } = this.diag;
    for (let i = 0; i < n; i++) { this.xs[i] = this.cx[i]; this.ys[i] = this.cy[i]; this.ws[i] = this.dispW[i]; }
    const xs = this.xs, ys = this.ys, ws = this.ws;
    if (!this.second) { this.second = new Uint8Array(nx * ny); this.bdist = new Float32Array(nx * ny); }
    const second = this.second, bdist = this.bdist;
    for (let j = 0; j < ny; j++) {
      const py = (j + 0.5) * RES;
      for (let i = 0; i < nx; i++) {
        const px = (i + 0.5) * RES;
        let b1 = 0, d1 = Infinity, b2 = 0, d2 = Infinity;
        for (let c = 0; c < n; c++) {
          const dx = px - xs[c], dy = py - ys[c];
          const d = dx * dx + dy * dy - ws[c];
          if (d < d1) { d2 = d1; b2 = b1; d1 = d; b1 = c; } else if (d < d2) { d2 = d; b2 = c; }
        }
        const p = j * nx + i;
        owner[p] = b1; second[p] = b2;
        const dd = Math.hypot(xs[b1] - xs[b2], ys[b1] - ys[b2]) || 1;
        bdist[p] = (d2 - d1) / (2 * dd);
      }
    }
    this.linesDirty = true;
  }

  // Линия демаркации: радикальная ось между территориями враждующих колоний, тонкая и чуть дрожащая
  buildLines() {
    this.linesDirty = false;
    const out = [];
    const n = this.n, own = this.diag.owner, { nx, ny } = this.diag;
    const at = (x, y) => { const i = Math.max(0, Math.min(nx - 1, (x / RES) | 0)), j = Math.max(0, Math.min(ny - 1, (y / RES) | 0)); return own[j * nx + i]; };
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
      const sa = this.owner[a], sb = this.owner[b];
      if (sa < 0 || sb < 0 || sa === sb) continue;
      const dx = this.cx[b] - this.cx[a], dy = this.cy[b] - this.cy[a], d = Math.hypot(dx, dy);
      if (d > this.reach[a] + this.reach[b]) continue;
      const nxv = dx / d, nyv = dy / d;
      const t = (d * d + this.dispW[a] - this.dispW[b]) / (2 * d);
      const mx = this.cx[a] + nxv * t, my = this.cy[a] + nyv * t;
      const ux = -nyv, uy = nxv;
      let cur = null;
      for (let s = -420; s <= 420; s += 9) {
        const x = mx + ux * s, y = my + uy * s;
        let ok = x > 4 && x < WORLD_W - 4 && y > 4 && y < WORLD_H - 4;
        if (ok) ok = at(x - nxv * 5, y - nyv * 5) === a && at(x + nxv * 5, y + nyv * 5) === b;
        if (ok) ok = Math.hypot(x - this.cx[a], y - this.cy[a]) < this.reach[a] * 0.92 && Math.hypot(x - this.cx[b], y - this.cy[b]) < this.reach[b] * 0.92;
        if (!ok) { cur = null; continue; }
        const w = 3.2 * Math.sin(s * 0.040 + a * 1.7) + 1.6 * Math.sin(s * 0.093 + b * 2.3);
        if (!cur) { cur = []; out.push(cur); }
        cur.push(x + nxv * w, y + nyv * w);
      }
    }
    this.lines = out.filter((l) => l.length >= 6);
    this.linesVersion = (this.linesVersion || 0) + 1;
  }

  update(dt) {
    // плавное изменение весов диаграммы (территории растут вместе с клеткой)
    let moving = false;
    for (let i = 0; i < this.n; i++) {
      const d = this.tgtW[i] - this.dispW[i];
      if (Math.abs(d) > 4) { this.dispW[i] += d * Math.min(1, dt * 1.3); moving = true; }
    }
    for (let i = 0; i < this.n; i++) {
      const d = this.reachT[i] - this.reach[i];
      if (Math.abs(d) > 0.3) { this.reach[i] += d * Math.min(1, dt * 1.1); moving = true; this.dirty = true; }
    }
    this.rebuildT += dt;
    if (moving && this.rebuildT > 0.07) { this.rebuildT = 0; this._rebuildDiagram(); this.dirty = true; }
    let dyeing = false;
    for (let i = 0; i < this.n; i++) {
      const D = this.dye[i];
      if (D) { D.t += dt; dyeing = true; if (D.t >= D.dur + 0.3) this.dye[i] = null; }
    }
    if (dyeing || this.dirty) {
      this.drawT += dt;
      if (this.drawT > 0.035 || this.dirty && !dyeing) { this.drawT = 0; this.draw(dt); }
    }
  }

  draw() {
    const { nx, ny, L, dist, diag } = this;
    const own = diag.owner;
    // 1. метки штаммов с учётом диффузии краски
    for (let j = 0; j < ny; j++) {
      const py = (j + 0.5) * RES;
      for (let i = 0; i < nx; i++) {
        const p = j * nx + i, c = own[p];
        const D = this.dye[c];
        let s = this.owner[c];
        if (D) {
          const px = (i + 0.5) * RES;
          const dx = px - D.x, dy = py - D.y;
          const u = Math.min(1, D.t / D.dur);
          const e = u * u * (3 - 2 * u);
          const rho = e * 330 + 4;
          const front = Math.sqrt(dx * dx + dy * dy) + (this.noiseB[p] - 0.5) * 80;
          s = front < rho ? D.to : D.from;
        }
        L[p] = s;
      }
    }
    // 2. цвет и прозрачность: органичное пятно вокруг клетки внутри её территории
    const data = this.img.data, ff = this.ff;
    for (let j = 0; j < ny; j++) {
      const py = (j + 0.5) * RES;
      for (let i = 0; i < nx; i++) {
        const p = j * nx + i, o = p * 4;
        const s = L[p];
        if (s < 0) { ff[p] = 0; data[o + 3] = 0; continue; }
        const c = own[p];
        const dxc = (i + 0.5) * RES - this.cx[c], dyc = py - this.cy[c];
        const d = Math.sqrt(dxc * dxc + dyc * dyc);
        const rr = this.reach[c] * (0.80 + 0.40 * this.noiseB[p]);
        let f = (rr - d) / (rr * 0.5);
        f = f < 0 ? 0 : f > 1 ? 1 : f;
        let fe = f * f * (3 - 2 * f);
        // у границы с нейтральной территорией плёнка истончается (иначе виден прямой край многоугольника)
        const sc2 = this.second[p];
        if (this.owner[sc2] < 0) {
          let k = this.bdist[p] / (22 + 22 * this.noiseB[p]);
          k = k < 0 ? 0 : k > 1 ? 1 : k;
          fe *= k * k * (3 - 2 * k);
        }
        ff[p] = fe;
        const near = Math.exp(-(d * d) / (rr * rr * 0.28));
        const a = (0.10 + 0.07 * this.noiseA[p] + 0.15 * near) * fe;
        const col = this.col[s];
        data[o] = col[0]; data[o + 1] = col[1]; data[o + 2] = col[2];
        data[o + 3] = Math.min(255, a * 255);
      }
    }
    // «мокрый» фронт краски — чуть плотнее
    for (let c = 0; c < this.n; c++) {
      const D = this.dye[c];
      if (!D) continue;
      const u = Math.min(1, D.t / D.dur), e = u * u * (3 - 2 * u), rho = e * 330 + 4;
      if (u >= 1) continue;
      const i0 = Math.max(0, ((D.x - rho - 30) / RES) | 0), i1 = Math.min(nx - 1, ((D.x + rho + 30) / RES) | 0);
      const j0 = Math.max(0, ((D.y - rho - 30) / RES) | 0), j1 = Math.min(ny - 1, ((D.y + rho + 30) / RES) | 0);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const p = j * nx + i;
        if (own[p] !== c || L[p] < 0) continue;
        const dx = (i + 0.5) * RES - D.x, dy = (j + 0.5) * RES - D.y;
        const front = Math.sqrt(dx * dx + dy * dy) + (this.noiseB[p] - 0.5) * 80;
        const k = Math.exp(-Math.pow((front - rho) / 20, 2)) * (1 - u);
        if (k > 0.02) data[p * 4 + 3] = Math.min(255, data[p * 4 + 3] + k * 70);
      }
    }
    this.ctx.putImageData(this.img, 0, 0);
    if (this.linesDirty) this.buildLines();
    this.dirty = false;
    this.texDirty = true;
  }

  get scale() { return RES; }
  // Доля поля, окрашенная штаммом (для HUD)
  ownerAtWorld(x, y) {
    const i = Math.max(0, Math.min(this.nx - 1, (x / RES) | 0)), j = Math.max(0, Math.min(this.ny - 1, (y / RES) | 0));
    return this.L[j * this.nx + i];
  }
}

function reachOf(level, type) { return LEVEL_RADIUS[level] * (TYPES[type]?.radiusMul || 1) * 4.3; }
