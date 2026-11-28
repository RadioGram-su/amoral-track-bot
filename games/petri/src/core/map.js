// Процедурная чашка: Poisson-disk, выбор стартов, проверка честности стартов.
import { B, WORLD_W } from './balance.js';
import { makeRng, hashSeed } from './rng.js';

const MARGIN_X = 88;
const MARGIN_Y = 96;
const MIN_DIST = 150;
const MAX_ATTEMPTS = 60;       // жёсткий бюджет попыток генерации (затем — лучшая найденная)

// Bridson: равномерное «пуассоновское» облако точек с минимальной дистанцией r
export function poissonDisk(rng, W, H, r, mx, my, k = 30) {
  const cs = r / Math.SQRT2;
  const gw = Math.ceil((W - 2 * mx) / cs) + 1;
  const gh = Math.ceil((H - 2 * my) / cs) + 1;
  const grid = new Int32Array(gw * gh).fill(-1);
  const pts = [];
  const active = [];
  const r2 = r * r;
  const put = (x, y) => {
    const i = pts.length;
    pts.push({ x, y });
    active.push(i);
    grid[Math.floor((y - my) / cs) * gw + Math.floor((x - mx) / cs)] = i;
  };
  put(rng.range(mx, W - mx), rng.range(my, H - my));
  while (active.length) {
    const ai = Math.floor(rng() * active.length);
    const p = pts[active[ai]];
    let found = false;
    for (let t = 0; t < k; t++) {
      const a = rng() * Math.PI * 2;
      const d = r * (1 + rng());
      const x = p.x + Math.cos(a) * d;
      const y = p.y + Math.sin(a) * d;
      if (x < mx || x > W - mx || y < my || y > H - my) continue;
      const gx = Math.floor((x - mx) / cs);
      const gy = Math.floor((y - my) / cs);
      let ok = true;
      for (let yy = Math.max(0, gy - 2); yy <= Math.min(gh - 1, gy + 2) && ok; yy++) {
        for (let xx = Math.max(0, gx - 2); xx <= Math.min(gw - 1, gx + 2); xx++) {
          const j = grid[yy * gw + xx];
          if (j >= 0) {
            const dx = pts[j].x - x, dy = pts[j].y - y;
            if (dx * dx + dy * dy < r2) { ok = false; break; }
          }
        }
      }
      if (ok) { put(x, y); found = true; break; }
    }
    if (!found) active.splice(ai, 1);
  }
  return pts;
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Старты по симметричному шаблону (со случайным отражением и сдвигом), а не перебором точек:
// K=2 — центральная симметрия; K=3 — равносторонний треугольник (две вершины у одной стенки, третья у другой);
// K=4 — прямоугольник у углов. Дистанции до ближайшего соперника и «открытость» у всех стартов равны.
function startAnchors(rng, K, W, H) {
  const x0 = MARGIN_X, x1 = W - MARGIN_X, y0 = MARGIN_Y, y1 = H - MARGIN_Y;
  let pts;
  if (K === 2) {
    const x = x0 + rng() * (x1 - x0);
    const y = y0 + rng() * (y1 - y0) * 0.1;
    pts = [{ x, y }, { x: W - x, y: H - y }];
  } else if (K === 3) {
    const inset = rng() * 50;
    const s = (x1 - x0 - 2 * inset) / (Math.sqrt(3) / 2);
    const c = H / 2 + (rng() - 0.5) * Math.max(0, y1 - y0 - s);
    pts = [{ x: x0 + inset, y: c - s / 2 }, { x: x1 - inset, y: c }, { x: x0 + inset, y: c + s / 2 }];
  } else {
    // 4 (и больше — по углам и серединам длинных сторон)
    const a = rng() * 60, b = 40 + rng() * Math.min(200, (y1 - y0) * 0.15);
    pts = [{ x: x0 + a, y: y0 + b }, { x: x1 - a, y: y0 + b }, { x: x0 + a, y: y1 - b }, { x: x1 - a, y: y1 - b }];
    for (let k = 4; k < K; k++) pts.push({ x: k % 2 ? x1 - a : x0 + a, y: H / 2 });
  }
  const fx = rng() < 0.5, fy = rng() < 0.5;
  for (const p of pts) { if (fx) p.x = W - p.x; if (fy) p.y = H - p.y; }
  // порядок шаблона не должен определять слот штамма
  for (let i = pts.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = pts[i]; pts[i] = pts[j]; pts[j] = t;
  }
  return pts;
}

// вклад нейтрала в «экономику» старта и доли близости к каждому старту
function neutralValue(c) {
  const tv = B.types[c.type];
  return (tv.growth * B.levelGrowth[c.level] * 12 + B.capacity[c.level] * 0.15) / (c.garrison * tv.def + 6);
}
function shares(c, starts) {
  const w = starts.map((s) => Math.exp(-dist(s, c) / 190));
  const sum = w.reduce((a, b) => a + b, 0) || 1;
  return w.map((x) => x / sum);
}

// выравнивание экономики стартов: гарнизоны нейтралов «богатого» старта чуть выше, «бедного» — чуть ниже
// (в пределах диапазона гарнизонов своего уровня)
function equalizeEconomy(cells, K) {
  const starts = [];
  for (let k = 0; k < K; k++) starts.push(cells.find((c) => c.owner === k));
  const neutrals = cells.filter((c) => c.owner === -1).map((c) => ({ c, sh: shares(c, starts) }));
  for (let it = 0; it < 160; it++) {
    const econ = new Array(K).fill(0);
    for (const { c, sh } of neutrals) { const v = neutralValue(c); for (let k = 0; k < K; k++) econ[k] += v * sh[k]; }
    const mean = econ.reduce((a, b) => a + b, 0) / K;
    let rich = 0, poor = 0;
    for (let k = 1; k < K; k++) { if (econ[k] > econ[rich]) rich = k; if (econ[k] < econ[poor]) poor = k; }
    if (mean <= 0 || (econ[rich] - econ[poor]) / mean <= 0.05) return;
    let moved = false;
    // богатому — поднять гарнизон самого «его» нейтрала, у которого есть запас
    let bi = null, bs = 0.35;
    for (const q of neutrals) if (q.sh[rich] > bs && q.c.garrison < B.neutralGarrison[q.c.level][1]) { bs = q.sh[rich]; bi = q; }
    if (bi) { bi.c.garrison++; moved = true; }
    let pi = null, ps = 0.35;
    for (const q of neutrals) if (q.sh[poor] > ps && q.c.garrison > B.neutralGarrison[q.c.level][0]) { ps = q.sh[poor]; pi = q; }
    if (pi) { pi.c.garrison--; moved = true; }
    if (!moved) return;
  }
}

// «Сила» старта: сколько доступной экономики рядом (доля нейтралов по близости) и удалённость от соперника
export function fairness(cells, K) {
  const starts = [];
  for (let k = 0; k < K; k++) starts.push(cells.find((c) => c.owner === k));
  const econ = new Array(K).fill(0);
  for (const c of cells) {
    if (c.owner !== -1) continue;
    const tv = B.types[c.type];
    const v = (tv.growth * B.levelGrowth[c.level] * 12 + B.capacity[c.level] * 0.15) / (c.garrison * tv.def + 6);
    const w = starts.map((s) => Math.exp(-dist(s, c) / 190));
    const sum = w.reduce((a, b) => a + b, 0) || 1;
    for (let k = 0; k < K; k++) econ[k] += v * w[k] / sum;
  }
  const near = starts.map((s, k) => {
    let md = Infinity;
    for (let j = 0; j < K; j++) if (j !== k) md = Math.min(md, dist(s, starts[j]));
    return md;
  });
  // «открытость» старта: сколько соперников рядом (в свалке на троих-четверых центральный старт бьют со всех сторон)
  const expo = starts.map((s, k) => {
    let e = 0;
    for (let j = 0; j < K; j++) if (j !== k) e += Math.exp(-dist(s, starts[j]) / 450);
    return e;
  });
  const skew = (arr) => {
    const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
    return mean > 0 ? (Math.max(...arr) - Math.min(...arr)) / mean : 0;
  };
  return { econ, near, expo, econSkew: skew(econ), distSkew: skew(near), expoSkew: K > 2 ? skew(expo) : 0, minDist: Math.min(...near) };
}

function minStartDist(K, H) {
  if (K === 2) return H * 0.62;
  if (K === 3) return 640;
  return 560;
}

/**
 * opts: { seed, H, cells, strains, types: [...], startGarrison, neutralBias (сдвиг уровней нейтралов), startLevel }
 */
export function generateMap(opts) {
  const W = WORLD_W;
  const H = opts.H;
  const N = Math.max(opts.strains + 2, Math.min(24, opts.cells));
  const K = opts.strains;
  const types = opts.types && opts.types.length ? opts.types : ['normal'];
  const area = (W - 2 * MARGIN_X) * (H - 2 * MARGIN_Y);
  let best = null, bestSkew = Infinity;
  let r = Math.max(MIN_DIST, Math.sqrt(area / N) * 0.92);
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const rng = makeRng(hashSeed(`${opts.seed}:${attempt}`));
    const anchors = startAnchors(rng, K, W, H);
    // облако точек, из которого убраны точки ближе MIN_DIST к стартам; старты — ровно по шаблону
    let pts = poissonDisk(rng, W, H, r, MARGIN_X, MARGIN_Y).filter((p) => anchors.every((a) => dist(a, p) >= MIN_DIST));
    if (pts.length + K < N) { r = Math.max(MIN_DIST, r * 0.95); continue; }
    if (pts.length + K > N * 1.6) r *= 1.03;
    // отбрасываем лишние точки случайно (минимальная дистанция сохраняется)
    while (pts.length + K > N) pts.splice(Math.floor(rng() * pts.length), 1);
    const cells = anchors.map((p, k) => ({ x: Math.round(p.x), y: Math.round(p.y), owner: k, type: 'normal', level: opts.startLevel || 1, garrison: opts.startGarrison ?? B.startGarrison }));
    for (const p of pts) cells.push({ x: Math.round(p.x), y: Math.round(p.y), owner: -1, type: 'normal', level: 1, garrison: 0 });
    // порядок клеток не выдаёт старты: перемешиваем
    for (let i = cells.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = cells[i]; cells[i] = cells[j]; cells[j] = t;
    }
    const bias = opts.neutralBias || 0;
    for (const c of cells) {
      if (c.owner !== -1) continue;
      const roll = rng() + bias;
      c.level = roll < 0.58 ? 1 : roll < 0.9 ? 2 : 3;
      const [a, b] = B.neutralGarrison[c.level];
      c.garrison = rng.int(a, b);
      if (types.length > 1 && rng() < 0.45) c.type = types[1 + Math.floor(rng() * (types.length - 1))];
      else c.type = types[0] === 'normal' ? 'normal' : rng.pick(types);
    }
    equalizeEconomy(cells, K);
    const f = fairness(cells, K);
    const sk = Math.max(f.econSkew, f.distSkew * 0.8, f.expoSkew * 0.7);
    const okDist = f.minDist >= minStartDist(K, H);
    if (okDist && sk < bestSkew) { bestSkew = sk; best = { W, H, cells, seed: opts.seed, attempt, fairness: f }; }
    if (okDist && f.econSkew <= 0.10 && f.distSkew <= 0.12 && f.expoSkew <= 0.14) break;
  }
  if (!best) throw new Error('map generation failed');
  return best;
}
