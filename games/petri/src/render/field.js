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
    this.cellsRef = null;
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

  _rebuildDiagram() {
    for (let i = 0; i < this.n; i++) { this.xs[i] = this.cx[i]; this.ys[i] = this.cy[i]; this.ws[i] = this.dispW[i]; }
    buildDiagram(this.diag, this.xs, this.ys, this.ws, this.n);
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
        const fe = f * f * (3 - 2 * f);
        ff[p] = fe;
        const near = Math.exp(-(d * d) / (rr * rr * 0.28));
        const a = (0.10 + 0.07 * this.noiseA[p] + 0.15 * near) * fe;
        const col = this.col[s];
        data[o] = col[0]; data[o + 1] = col[1]; data[o + 2] = col[2];
        data[o + 3] = Math.min(255, a * 255);
      }
    }
    // тонкая линия демаркации между враждующими колониями
    for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const p = j * nx + i, s = L[p];
      if (s < 0 || ff[p] < 0.12) continue;
      let q = -1;
      if (L[p - 1] >= 0 && L[p - 1] !== s && ff[p - 1] > 0.12) q = p - 1;
      else if (L[p + 1] >= 0 && L[p + 1] !== s && ff[p + 1] > 0.12) q = p + 1;
      else if (L[p - nx] >= 0 && L[p - nx] !== s && ff[p - nx] > 0.12) q = p - nx;
      else if (L[p + nx] >= 0 && L[p + nx] !== s && ff[p + nx] > 0.12) q = p + nx;
      if (q < 0) continue;
      const k = Math.min(ff[p], ff[q]);
      const o = p * 4;
      data[o] = data[o] * 0.4 + 35 * 0.6; data[o + 1] = data[o + 1] * 0.4 + 32 * 0.6; data[o + 2] = data[o + 2] * 0.4 + 28 * 0.6;
      data[o + 3] = Math.min(255, data[o + 3] + 70 * k);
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
