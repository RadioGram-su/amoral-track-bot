// Генерация чашки: Poisson-disk (Bridson), симметрия стартов, нейтральные клетки.
import { W, H, CELL } from './balance.js';
import { makeRng, hashSeed } from './rng.js';

const MIN_DIST = 150;
const MARGIN = 80;

// Bridson: равномерные точки с минимальным расстоянием r.
export function poissonDisk(rng, r = MIN_DIST, margin = MARGIN) {
  const cs = r / Math.SQRT2;
  const gw = Math.ceil(W / cs);
  const gh = Math.ceil(H / cs);
  const grid = new Int32Array(gw * gh).fill(-1);
  const pts = [];
  const active = [];
  const add = (x, y) => {
    const id = pts.length;
    pts.push({ x, y });
    active.push(id);
    grid[Math.floor(y / cs) * gw + Math.floor(x / cs)] = id;
  };
  const ok = (x, y) => {
    if (x < margin || y < margin || x > W - margin || y > H - margin) return false;
    const gx = Math.floor(x / cs);
    const gy = Math.floor(y / cs);
    for (let j = Math.max(0, gy - 2); j <= Math.min(gh - 1, gy + 2); j++) {
      for (let i = Math.max(0, gx - 2); i <= Math.min(gw - 1, gx + 2); i++) {
        const id = grid[j * gw + i];
        if (id < 0) continue;
        const dx = pts[id].x - x;
        const dy = pts[id].y - y;
        if (dx * dx + dy * dy < r * r) return false;
      }
    }
    return true;
  };
  add(rng.range(margin, W - margin), rng.range(margin, H - margin));
  while (active.length) {
    const ai = rng.int(active.length);
    const p = pts[active[ai]];
    let placed = false;
    for (let k = 0; k < 30; k++) {
      const a = rng.range(0, Math.PI * 2);
      const d = rng.range(r, 2 * r);
      const x = p.x + Math.cos(a) * d;
      const y = p.y + Math.sin(a) * d;
      if (ok(x, y)) {
        add(x, y);
        placed = true;
        break;
      }
    }
    if (!placed) active.splice(ai, 1);
  }
  return pts;
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// strains: [{ startCount }] — порядок = индекс штамма (0 — игрок).
// Возвращает массив спецификаций клеток: {x, y, owner, level, garrison, type, start}.
export function buildLayout({ seed, count, strains, neutralTypes = ['normal'] }) {
  const base = makeRng(hashSeed(seed));
  const pool = poissonDisk(base.fork('poisson'));
  const startTotal = strains.reduce((a, s) => a + s.startCount, 0);
  if (count < startTotal) throw new Error('мало клеток для стартов');
  let best = null;

  for (let attempt = 0; attempt < 200; attempt++) {
    const rng = base.fork('attempt' + attempt);
    const order = rng.shuffle(pool.map((p, i) => i));
    // Стартовые точки — farthest-point sampling: штаммы разнесены максимально.
    const chosen = [order[0]];
    while (chosen.length < startTotal) {
      let bi = -1;
      let bd = -1;
      for (const i of order) {
        if (chosen.includes(i)) continue;
        let md = Infinity;
        for (const c of chosen) md = Math.min(md, dist(pool[i], pool[c]));
        if (md > bd) {
          bd = md;
          bi = i;
        }
      }
      chosen.push(bi);
    }
    // Назначение групп штаммам случайно, но с учётом симметрии проверяем ниже.
    const groups = [];
    const shuffled = rng.shuffle(chosen.slice());
    let k = 0;
    for (const s of strains) {
      groups.push(shuffled.slice(k, k + s.startCount));
      k += s.startCount;
    }
    const startSet = new Set(chosen);
    const neutralNeed = count - startTotal;
    const rest = order.filter((i) => !startSet.has(i));
    const neutrals = rest.slice(0, neutralNeed);

    // Проверка симметрии: средняя дистанция до врагов и число нейтралов рядом.
    const meanD = [];
    const near = [];
    strains.forEach((_, s) => {
      let sum = 0;
      let n = 0;
      for (const a of groups[s]) {
        for (let o = 0; o < strains.length; o++) {
          if (o === s) continue;
          for (const b of groups[o]) {
            sum += dist(pool[a], pool[b]);
            n++;
          }
        }
      }
      meanD.push(n ? sum / n : 0);
      let nc = 0;
      for (const a of groups[s]) for (const ni of neutrals) if (dist(pool[a], pool[ni]) < 320) nc++;
      near.push(nc);
    });
    const dSkew = Math.max(...meanD) / Math.max(1, Math.min(...meanD));
    const nSkew = (Math.max(...near) + 1) / (Math.min(...near) + 1);
    const skew = Math.max(dSkew, nSkew);
    if (!best || skew < best.skew) best = { skew, groups, neutrals, pool };
    if (dSkew <= 1.1 && nSkew <= 1.1) break;
  }

  const cells = [];
  best.groups.forEach((g, s) => {
    for (const i of g) {
      cells.push({ x: best.pool[i].x, y: best.pool[i].y, owner: s, level: 1, garrison: CELL.startGarrison, type: 'normal', start: true });
    }
  });
  const nrng = base.fork('neutral');
  for (const i of best.neutrals) {
    const roll = nrng.next();
    const level = roll < 0.4 ? 1 : roll < 0.8 ? 2 : 3;
    cells.push({ x: best.pool[i].x, y: best.pool[i].y, owner: -1, level, garrison: CELL.neutralGarrison[level], type: nrng.pick(neutralTypes), start: false });
  }
  return { cells, skew: best.skew };
}
