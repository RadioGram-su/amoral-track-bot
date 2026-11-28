// Поле колоний для рендера: та же power-диаграмма, что в ядре, но на более мелкой сетке,
// со знаковыми значениями по каналам штаммов и анимацией прокрашивания (фронт диффузии с шумом).
import { B } from '../core/balance.js';

const RES = 10;          // мировых единиц на тексель
const W0 = 230 * 230;    // нормировка значений
const BIG = W0 * 0.55;

export class ColonyField {
  constructor(W, H, noise2) {
    this.W = W; this.H = H;
    this.gw = Math.ceil(W / RES) + 1;
    this.gh = Math.ceil(H / RES) + 1;
    this.data = new Uint8Array(this.gw * this.gh * 4);
    this.noise = new Float32Array(this.gw * this.gh);
    for (let y = 0; y < this.gh; y++) for (let x = 0; x < this.gw; x++) {
      this.noise[y * this.gw + x] = noise2(x * 0.11, y * 0.11) * 0.7 + noise2(x * 0.31 + 17, y * 0.31) * 0.3;
    }
    this.cells = [];      // {x,y,owner,w,wt}
    this.anims = [];      // {id, from, to, ex, ey, t, dur, maxD}
    this.version = 0;
    this.full = true;
    this.boxes = [];
    // туман
    this.fw = Math.ceil(W / 20) + 1;
    this.fh = Math.ceil(H / 20) + 1;
    this.fog = new Float32Array(this.fw * this.fh).fill(1);
    this.fogBytes = new Uint8Array(this.fw * this.fh);
    this.fogT = 0;
  }

  weightOf(c) {
    const r = c.owner >= 0 ? B.colonyR[c.level] : B.neutralColonyR[c.level];
    return r * r;
  }

  sync(cells) {
    if (this.cells.length !== cells.length) {
      this.cells = cells.map((c) => ({ x: c.x, y: c.y, owner: c.owner, w: this.weightOf(c), wt: this.weightOf(c), level: c.level }));
      this.full = true;
      return;
    }
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i], v = this.cells[i];
      const wt = this.weightOf(c);
      if (v.owner !== c.owner && !this.anims.some((a) => a.id === i)) { v.owner = c.owner; this.boxes.push(i); }
      v.wt = wt;
    }
  }

  startCapture(id, from, to, ex, ey) {
    const c = this.cells[id];
    if (!c) return;
    this.anims = this.anims.filter((a) => a.id !== id);
    const maxD = Math.hypot(ex - c.x, ey - c.y) + Math.sqrt(Math.max(c.w, c.wt)) + 30;
    this.anims.push({ id, from, to, ex, ey, t: 0, dur: 2.7, maxD });
    c.owner = to;
  }

  update(dt) {
    let changed = false;
    for (let i = 0; i < this.cells.length; i++) {
      const v = this.cells[i];
      if (Math.abs(v.w - v.wt) > 4) {
        v.w += (v.wt - v.w) * Math.min(1, dt * 1.6);
        this.boxes.push(i);
      } else if (v.w !== v.wt) { v.w = v.wt; this.boxes.push(i); }
    }
    for (let i = this.anims.length - 1; i >= 0; i--) {
      const a = this.anims[i];
      a.t += dt;
      this.boxes.push(a.id);
      if (a.t >= a.dur) this.anims.splice(i, 1);
    }
    if (this.full) { this.compute(0, 0, this.gw - 1, this.gh - 1); this.full = false; this.boxes.length = 0; changed = true; }
    else if (this.boxes.length) {
      const seen = new Set();
      for (const id of this.boxes) {
        if (seen.has(id)) continue;
        seen.add(id);
        const v = this.cells[id];
        const r = Math.sqrt(Math.max(v.w, v.wt)) + 30;
        this.compute(Math.floor((v.x - r) / RES), Math.floor((v.y - r) / RES), Math.ceil((v.x + r) / RES), Math.ceil((v.y + r) / RES));
      }
      this.boxes.length = 0;
      changed = true;
    }
    if (changed) this.version++;
    return changed;
  }

  compute(x0, y0, x1, y1) {
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(this.gw - 1, x1); y1 = Math.min(this.gh - 1, y1);
    const cells = this.cells, n = cells.length;
    const anim = new Array(n).fill(null);
    for (const a of this.anims) anim[a.id] = a;
    const ch = [0, 0, 0, 0];
    const d = this.data;
    for (let gy = y0; gy <= y1; gy++) {
      const y = gy * RES;
      for (let gx = x0; gx <= x1; gx++) {
        const x = gx * RES;
        ch[0] = ch[1] = ch[2] = ch[3] = -W0;
        let neu = -W0;
        const nz = this.noise[gy * this.gw + gx];
        for (let k = 0; k < n; k++) {
          const c = cells[k];
          const dx = x - c.x, dy = y - c.y;
          const val = c.w - dx * dx - dy * dy;
          if (val < -W0 * 0.5) continue;
          const a = anim[k];
          if (a) {
            // фронт красителя от точки входа: ρ ~ t^0.6, край неровный (шум)
            const rho = a.maxD * Math.pow(Math.min(1, a.t / a.dur), 0.6);
            const de = Math.hypot(x - a.ex, y - a.ey) + nz * 34;
            const fr = Math.max(0, Math.min(1, (rho - de) / 46 + 0.5));
            if (a.to >= 0) { const v2 = val - (1 - fr) * BIG; if (v2 > ch[a.to]) ch[a.to] = v2; }
            else { const v2 = val - (1 - fr) * BIG; if (v2 > neu) neu = v2; }
            if (a.from >= 0) { const v1 = val - fr * BIG; if (v1 > ch[a.from]) ch[a.from] = v1; }
            else { const v1 = val - fr * BIG; if (v1 > neu) neu = v1; }
          } else if (c.owner >= 0) { if (val > ch[c.owner]) ch[c.owner] = val; }
          else if (val > neu) neu = val;
        }
        const sub = neu > 0 ? neu : 0;
        const o = (gy * this.gw + gx) * 4;
        for (let s = 0; s < 4; s++) {
          let v = (ch[s] - sub) / W0;
          v = v < -1 ? -1 : v > 1 ? 1 : v;
          d[o + s] = Math.round((v * 0.5 + 0.5) * 255);
        }
      }
    }
  }

  // значение канала штамма в точке (для фокуса и подсказок)
  valueAt(s, x, y) {
    const gx = Math.max(0, Math.min(this.gw - 1, Math.round(x / RES)));
    const gy = Math.max(0, Math.min(this.gh - 1, Math.round(y / RES)));
    return this.data[(gy * this.gw + gx) * 4 + s] / 127.5 - 1;
  }

  // маска фокуса игрока: 1 — резко, 0 — вне фокуса
  updateFog(dt, cells, strain, enabled) {
    const fw = this.fw, fh = this.fh;
    if (!enabled) {
      this.fog.fill(1); this.fogBytes.fill(255); return;
    }
    this.fogT -= dt;
    const target = this.fogT <= 0;
    if (target) this.fogT = 0.08;
    const own = cells.filter((c) => c.owner === strain);
    const k = Math.min(1, dt * 2.4);
    for (let gy = 0; gy < fh; gy++) {
      const y = gy * 20;
      for (let gx = 0; gx < fw; gx++) {
        const x = gx * 20;
        const i = gy * fw + gx;
        let f = 0;
        if (target || this._fogTarget === undefined) {
          for (const c of own) {
            const R = c.type === 'chemo' ? B.fogChemo : B.fogRadius;
            const dd = Math.hypot(x - c.x, y - c.y);
            const v = 1 - Math.max(0, Math.min(1, (dd - (R - 60)) / 110));
            if (v > f) { f = v * v * (3 - 2 * v); if (f >= 1) break; }
          }
          if (f < 1 && strain >= 0 && this.valueAt(strain, x, y) > 0.01) f = 1;
          if (!this._fogTarget) this._fogTarget = new Float32Array(fw * fh);
          this._fogTarget[i] = f;
        }
        this.fog[i] += (this._fogTarget[i] - this.fog[i]) * k;
        this.fogBytes[i] = Math.round(this.fog[i] * 255);
      }
    }
  }

  focusAt(x, y) {
    const fx = x / 20, fy = y / 20;
    const x0 = Math.max(0, Math.min(this.fw - 2, Math.floor(fx))), y0 = Math.max(0, Math.min(this.fh - 2, Math.floor(fy)));
    const tx = Math.max(0, Math.min(1, fx - x0)), ty = Math.max(0, Math.min(1, fy - y0));
    const f = this.fog, w = this.fw;
    const a = f[y0 * w + x0] * (1 - tx) + f[y0 * w + x0 + 1] * tx;
    const b = f[(y0 + 1) * w + x0] * (1 - tx) + f[(y0 + 1) * w + x0 + 1] * tx;
    return a * (1 - ty) + b * ty;
  }
}
