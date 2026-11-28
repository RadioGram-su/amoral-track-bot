// Детерминированный ГСЧ (mulberry32). Никакого Math.random в ядре.
export function hashStr(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

// Любой ввод (число или строка) → 32-битный сид
export function toSeed(v) {
  if (typeof v === 'number' && isFinite(v)) return (Math.floor(v) >>> 0);
  const s = String(v).trim();
  if (/^\d{1,9}$/.test(s)) return Number(s) >>> 0;
  return hashStr(s);
}

export class Rng {
  constructor(seed) {
    this.s = toSeed(seed) || 0x9e3779b9;
  }
  next() {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a, b) { return a + (b - a) * this.next(); }
  int(n) { return Math.floor(this.next() * n); }
  chance(p) { return this.next() < p; }
  pick(arr) { return arr[this.int(arr.length)]; }
  // грубая гауссиана (сумма 4 равномерных), среднее 0, σ≈1
  gauss() { return (this.next() + this.next() + this.next() + this.next() - 2) * 1.732; }
  fork(salt) { return new Rng((this.s ^ Math.imul(toSeed(salt) + 1, 0x9e3779b1)) >>> 0); }
}
