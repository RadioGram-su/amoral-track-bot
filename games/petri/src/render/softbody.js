// Мягкое тело мембраны: кольцо узлов с радиальными пружинами, натяжением (лапласиан по кольцу)
// и внутренним давлением (сохранение площади). Плюс внутренняя «жизнь» клетки: ядро, органеллы, циклоз.
import { B } from '../core/balance.js';

const TAU = Math.PI * 2;

function srand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class CellBody {
  constructor(cell, nodes, noise2) {
    this.id = cell.id;
    this.x = cell.x; this.y = cell.y;
    this.noise = noise2;
    this.N = nodes;
    this.u = new Float32Array(nodes);   // радиальное смещение
    this.v = new Float32Array(nodes);   // скорость
    this.f = new Float32Array(nodes);   // внешняя сила этого шага
    this.M = nodes * 2;
    this.pts = new Float32Array(this.M * 2);  // гладкий контур (мир)
    this.nrm = new Float32Array(this.M * 2);  // нормали
    this.R = cell.r; this.Rv = 0; this.Rt = cell.r;
    this.press = 0; this.pressT = 0;
    this.neighbors = [];
    this.phase = (cell.id * 1.618) % 1;
    const rnd = srand(cell.id * 7919 + 13);
    this.rnd = rnd;
    // органеллы: гранулы, вакуоли, палочки; циклоз — общее направление течения
    this.organelles = [];
    for (let i = 0; i < 18; i++) {
      const kind = i < 9 ? 0 : i < 14 ? 1 : 2;
      this.organelles.push({ a: rnd() * TAU, r: 0.36 + rnd() * 0.44, w: (0.18 + rnd() * 0.22) * (rnd() < 0.85 ? 1 : -0.6), kind, s: 0.6 + rnd() * 0.7, ph: rnd() * TAU, rot: rnd() * TAU });
    }
    this.flow = 1;      // множитель циклоза (токсин гасит)
    this.inner = [];    // мельтешение микробов внутри
    for (let i = 0; i < 22; i++) this.inner.push({ x: (rnd() - 0.5) * 0.9, y: (rnd() - 0.5) * 0.9, a: rnd() * TAU, ph: rnd() * TAU, vis: 0 });
    const na = rnd() * TAU, nd = 0.12 + rnd() * 0.07;
    this.nuc = { x: Math.cos(na) * nd, y: Math.sin(na) * nd, bx: Math.cos(na) * nd, by: Math.sin(na) * nd, a: rnd() * TAU };
    // постоянная неровность контура 2.5–3.5 % R: гармоники 2–4 с медленно плывущей фазой
    this.harm = [2, 3, 4].map((k) => ({ k, amp: (k === 2 ? 0.016 : k === 3 ? 0.011 : 0.007) * (0.7 + rnd() * 0.6), ph: rnd() * TAU, w: (rnd() - 0.5) * 0.12 }));
    this.tNow = 0;
    this.mitosis = null;     // { t, dur, phi }
    this.pods = [];          // ложноножки фагоцита { a, t, len }
    this.food = [];          // пищевые вакуоли
    this.capture = null;     // { t, from, to, ea } — прокрашивание клетки от точки входа
    this.owner = cell.owner;
    this.toxinVis = 0;
    this.levelVis = cell.level;
    this.specVis = cell.spec;
    this.flagPh = 0;
    this.nodeAng = new Float32Array(nodes);
    for (let i = 0; i < nodes; i++) this.nodeAng[i] = (i / nodes) * TAU;
  }

  setNodes(n) {
    if (n === this.N) return;
    this.N = n; this.M = n * 2;
    this.u = new Float32Array(n); this.v = new Float32Array(n); this.f = new Float32Array(n);
    this.pts = new Float32Array(this.M * 2); this.nrm = new Float32Array(this.M * 2);
    this.nodeAng = new Float32Array(n);
    for (let i = 0; i < n; i++) this.nodeAng[i] = (i / n) * TAU;
  }

  // импульс к мембране: amp > 0 — выпячивание, < 0 — вмятина
  impulse(angle, amp, width = 0.35) {
    const N = this.N;
    for (let i = 0; i < N; i++) {
      let d = this.nodeAng[i] - angle;
      d -= Math.round(d / TAU) * TAU;
      this.v[i] += amp * Math.exp(-(d * d) / (2 * width * width));
    }
  }
  pulseAll(amp) { for (let i = 0; i < this.N; i++) this.v[i] += amp; }

  startMitosis(dur) { this.mitosis = { t: 0, dur, phi: this.rnd() * Math.PI }; }

  // форма покоя в направлении a (митоз, ложноножки)
  restShape(a) {
    let k = 1;
    for (const h of this.harm) k += h.amp * Math.cos(h.k * a + h.ph + h.w * this.tNow);
    const m = this.mitosis;
    if (m) {
      const p = m.t / m.dur;
      const s = Math.pow(Math.sin(Math.PI * Math.min(1, p)), 1.3);
      const c2 = Math.cos(2 * (a - m.phi));
      const pinch = smooth(0.22, 0.48, p) * (1 - smooth(0.58, 0.86, p));
      k *= 1 + 0.2 * s * c2;
      k *= 1 - 0.3 * pinch * Math.pow(Math.max(0, -c2), 6);
    }
    return k;
  }

  podShape(a) {
    let add = 0;
    for (const p of this.pods) {
      let d = a - p.a;
      d -= Math.round(d / TAU) * TAU;
      const e = p.t < 0.22 ? p.t / 0.22 : Math.max(0, 1 - (p.t - 0.22) / 0.45);
      add += p.len * easeOut(e) * Math.exp(-(d * d) / (2 * 0.12 * 0.12));
    }
    return add;
  }

  physics(dt, time, cell) {
    const N = this.N, u = this.u, v = this.v, f = this.f;
    this.tNow = time;
    // радиус: пружина к целевому (набухание с гарнизоном)
    this.Rt = cell.r * (1 - 0.05 * this.press);
    const kR = 38, cR = 9;
    this.Rv += (kR * (this.Rt - this.R) - cR * this.Rv) * dt;
    this.R += this.Rv * dt;
    // соседи: мягкое отталкивание
    f.fill(0);
    const R = this.R;
    for (const nb of this.neighbors) {
      const dx = nb.x - this.x, dy = nb.y - this.y;
      const dd = Math.hypot(dx, dy);
      const gap = dd - R - nb.R - 10;
      if (gap > 6) continue;
      const na = Math.atan2(dy, dx);
      for (let i = 0; i < N; i++) {
        let d = this.nodeAng[i] - na;
        d -= Math.round(d / TAU) * TAU;
        if (Math.abs(d) > 0.9) continue;
        f[i] -= (6 - gap) * 14 * Math.cos(d) ** 4;
      }
    }
    // «дыхание»: медленный шум по кольцу
    const nz = this.noise;
    const t = time * 0.35;
    let mean = 0;
    for (let i = 0; i < N; i++) mean += u[i];
    mean /= N;
    const K = 55, T = 160 * (N / 32) * (N / 32), C = 5.5, P = 30;
    for (let i = 0; i < N; i++) {
      const ip = i + 1 === N ? 0 : i + 1, im = i === 0 ? N - 1 : i - 1;
      const a = this.nodeAng[i];
      const breath = nz(Math.cos(a) * 0.9 + this.id * 3.1, Math.sin(a) * 0.9 + t) * 26;
      const acc = -K * u[i] + T * (u[ip] + u[im] - 2 * u[i]) - C * v[i] - P * mean + breath + f[i];
      v[i] += acc * dt;
    }
    for (let i = 0; i < N; i++) {
      u[i] += v[i] * dt;
      if (u[i] < -R * 0.35) { u[i] = -R * 0.35; v[i] *= -0.3; }
      if (u[i] > R * 0.4) { u[i] = R * 0.4; v[i] *= -0.3; }
    }
    if (this.mitosis) {
      this.mitosis.t += dt;
      if (this.mitosis.t >= this.mitosis.dur) {
        this.mitosis = null;
        for (let i = 0; i < N; i++) this.v[i] += (this.rnd() - 0.5) * 30;
      }
    }
    for (let i = this.pods.length - 1; i >= 0; i--) { this.pods[i].t += dt; if (this.pods[i].t > 0.7) this.pods.splice(i, 1); }
  }

  // гладкий контур: 4-точечная схема подразделения (Catmull-Rom в середине отрезка)
  buildOutline() {
    const N = this.N, M = this.M, pts = this.pts, nrm = this.nrm;
    const R = this.R;
    if (!this.tmpX || this.tmpX.length !== N) { this.tmpX = new Float32Array(N); this.tmpY = new Float32Array(N); }
    const px = this.tmpX, py = this.tmpY;
    for (let i = 0; i < N; i++) {
      const a = this.nodeAng[i];
      const r = R * this.restShape(a) + this.u[i] + this.podShape(a);
      px[i] = this.x + Math.cos(a) * r;
      py[i] = this.y + Math.sin(a) * r;
    }
    for (let i = 0; i < N; i++) {
      const i0 = (i - 1 + N) % N, i2 = (i + 1) % N, i3 = (i + 2) % N;
      pts[4 * i] = px[i]; pts[4 * i + 1] = py[i];
      pts[4 * i + 2] = (-px[i0] + 9 * px[i] + 9 * px[i2] - px[i3]) / 16;
      pts[4 * i + 3] = (-py[i0] + 9 * py[i] + 9 * py[i2] - py[i3]) / 16;
    }
    for (let j = 0; j < M; j++) {
      const a = (j - 1 + M) % M, b = (j + 1) % M;
      const tx = pts[2 * b] - pts[2 * a], ty = pts[2 * b + 1] - pts[2 * a + 1];
      const l = Math.hypot(tx, ty) || 1;
      nrm[2 * j] = ty / l; nrm[2 * j + 1] = -tx / l;
    }
    // ориентация: нормаль должна смотреть наружу
    const cx = pts[0] - this.x, cy = pts[1] - this.y;
    if (cx * nrm[0] + cy * nrm[1] < 0) for (let j = 0; j < 2 * M; j++) nrm[j] = -nrm[j];
  }

  // радиус контура в направлении a (для расстановки жгутиков и т.п.)
  radiusAt(a) {
    const N = this.N;
    let x = ((a % TAU) + TAU) % TAU / TAU * N;
    const i = Math.floor(x) % N, j = (i + 1) % N;
    const fr = x - Math.floor(x);
    return this.R * this.restShape(a) + this.u[i] * (1 - fr) + this.u[j] * fr + this.podShape(a);
  }
}

export function smooth(a, b, x) { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
export function easeOut(t) { return 1 - (1 - t) * (1 - t); }
export const CAPACITY = B.capacity;
