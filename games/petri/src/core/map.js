// Процедурная чашка: Poisson-disk, выбор стартов, проверка честности стартов.
import { B, WORLD_W } from './balance.js';
import { makeRng, hashSeed } from './rng.js';

const MARGIN_X = 88;
const MARGIN_Y = 96;
const MIN_DIST = 150;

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

function chooseStarts(rng, pts, K, H) {
  // перебор случайных наборов: максимизируем минимальную попарную дистанцию с небольшой случайностью
  let best = null, bestScore = -1;
  const tries = K === 2 ? 60 : 160;
  for (let t = 0; t < tries; t++) {
    const set = [Math.floor(rng() * pts.length)];
    while (set.length < K) {
      // следующая — самая удалённая от уже выбранных (с джиттером)
      let bi = -1, bd = -1;
      for (let i = 0; i < pts.length; i++) {
        if (set.includes(i)) continue;
        let md = Infinity;
        for (const j of set) md = Math.min(md, dist(pts[i], pts[j]));
        md *= 0.88 + rng() * 0.24;
        if (md > bd) { bd = md; bi = i; }
      }
      set.push(bi);
    }
    let md = Infinity;
    for (let a = 0; a < K; a++) for (let b = a + 1; b < K; b++) md = Math.min(md, dist(pts[set[a]], pts[set[b]]));
    const sc = md * (0.9 + rng() * 0.2);
    if (sc > bestScore) { bestScore = sc; best = set; }
  }
  // порядок выбора не должен определять слот: «первый» старт случаен, а последние по построению ближе
  // к центру (их зажимают со всех сторон) — перемешиваем назначение стартов штаммам
  for (let i = best.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = best[i]; best[i] = best[j]; best[j] = t;
  }
  return best;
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
  for (let attempt = 0; attempt < 400; attempt++) {
    const rng = makeRng(hashSeed(`${opts.seed}:${attempt}`));
    let pts = poissonDisk(rng, W, H, r, MARGIN_X, MARGIN_Y);
    if (pts.length < N) { r = Math.max(MIN_DIST, r * 0.95); continue; }
    if (pts.length > N * 1.6) r *= 1.03;
    // отбрасываем лишние точки случайно (минимальная дистанция сохраняется)
    while (pts.length > N) pts.splice(Math.floor(rng() * pts.length), 1);
    const startIdx = chooseStarts(rng, pts, K, H);
    const cells = pts.map((p, i) => ({ x: Math.round(p.x), y: Math.round(p.y), owner: -1, type: 'normal', level: 1, garrison: 0 }));
    startIdx.forEach((pi, k) => {
      const c = cells[pi];
      c.owner = k;
      c.type = 'normal';
      c.level = opts.startLevel || 1;
      c.garrison = opts.startGarrison ?? B.startGarrison;
    });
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
    const f = fairness(cells, K);
    const sk = Math.max(f.econSkew, f.distSkew * 0.8, f.expoSkew * 0.7);
    const okDist = f.minDist >= minStartDist(K, H);
    if (okDist && sk < bestSkew) { bestSkew = sk; best = { W, H, cells, seed: opts.seed, attempt, fairness: f }; }
    if (okDist && f.econSkew <= 0.10 && f.distSkew <= 0.12 && f.expoSkew <= 0.14) break;
  }
  if (!best) throw new Error('map generation failed');
  return best;
}
