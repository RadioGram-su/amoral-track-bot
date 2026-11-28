// Процедурная генерация чашки: Poisson-disk (best-candidate), симметрия для 1×1,
// проверка честности стартов для 3–4 штаммов.
import { Rng, toSeed } from './rng.js';
import { WORLD_W, WORLD_H, MIN_CELL_DIST, MAP_SIZES, TYPE_ORDER } from './balance.js';

const MARGIN = 78;       // по X
const MARGIN_Y = 138;    // по Y: место под подписи гарнизона и подсказки, симметрично сверху и снизу
const CX = WORLD_W / 2, CY = WORLD_H / 2;

function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

function countFor(size, rng) {
  if (typeof size === 'number') return Math.max(8, Math.min(24, size | 0));
  const r = MAP_SIZES[size] || MAP_SIZES.m;
  return r[0] + rng.int(r[1] - r[0] + 1);
}

// Best-candidate: из K кандидатов берём самый удалённый от уже поставленных (≥ MIN_CELL_DIST)
// угол с масштабной шкалой («10 мкм») остаётся свободным; для симметричных чашек — и зеркальный угол
const inCorner = (p, sym) => (p.x > 720 && p.y > 1530) || (sym && p.x < 280 && p.y < 270);
function bestCandidate(rng, pts, ok, K = 28, sym = false) {
  let best = null, bd = -1;
  for (let k = 0; k < K; k++) {
    const p = { x: rng.range(MARGIN, WORLD_W - MARGIN), y: rng.range(MARGIN_Y, WORLD_H - MARGIN_Y) };
    if (inCorner(p, sym)) continue;
    if (ok && !ok(p)) continue;
    let md = Infinity;
    for (const q of pts) { const d = dist(p, q); if (d < md) md = d; }
    if (md < MIN_CELL_DIST) continue;
    // небольшое предпочтение краям: чашка должна быть заполнена равномерно
    if (md > bd) { bd = md; best = p; }
  }
  return best;
}

function pickLevel(rng) {
  const r = rng.next();
  return r < 0.58 ? 1 : r < 0.88 ? 2 : 3;
}
function neutralGarrison(level, rng) {
  const r = { 1: [7, 17], 2: [14, 24], 3: [22, 30] }[level];
  return Math.round(rng.range(r[0], r[1]));
}
function pickType(rng, unlocked, pSpecial) {
  const specials = unlocked.filter((t) => t !== 'normal');
  if (!specials.length || !rng.chance(pSpecial)) return 'normal';
  return rng.pick(specials);
}

// Сила стартового положения: сумма близости к клеткам (чем ближе добыча — тем сильнее)
function strengths(cells, startSets) {
  const out = [];
  for (const set of startSets) {
    let s = 0;
    for (let i = 0; i < cells.length; i++) {
      if (cells[i].start >= 0) continue;
      let md = Infinity;
      for (const si of set) { const d = dist(cells[i], cells[si]); if (d < md) md = d; }
      s += Math.exp(-md / 320);
    }
    out.push(s);
  }
  return out;
}

function build(seed, o, attempt) {
  const rng = new Rng((Math.imul(toSeed(seed), 2654435761) + Math.imul(attempt, 40503)) >>> 0);
  const n = countFor(o.size, rng);
  const k = o.strains;
  const sc = Math.max(1, o.startCount | 0);
  const unlocked = o.unlocked && o.unlocked.length ? o.unlocked : ['normal'];
  const pSpecial = unlocked.length > 1 ? 0.42 : 0;
  const pts = [];
  const symmetric = k === 2;

  if (symmetric) {
    const half = Math.floor(n / 2);
    const mirror = (p) => ({ x: WORLD_W - p.x, y: WORLD_H - p.y });
    const ok = (p) => {
      if (Math.hypot(p.x - CX, p.y - CY) < MIN_CELL_DIST / 2 + 4) return false;
      const m = mirror(p);
      for (const q of pts) if (dist(m, q) < MIN_CELL_DIST) return false;
      return true;
    };
    const top = [];
    // половина — в верхней половине чашки, зеркало — в нижней
    const okTop = (p) => p.y < CY - 20 && ok(p);
    let guard = 0;
    while (top.length < half && guard++ < 400) {
      const all = pts;
      const p = bestCandidate(rng, all, okTop, 28, true);
      if (!p) continue;
      pts.push(p); top.push(p);
      pts.push(mirror(p));
    }
    if (n % 2 === 1) pts.push({ x: CX, y: CY });
  } else {
    let guard = 0;
    while (pts.length < n && guard++ < 600) {
      const p = bestCandidate(rng, pts, null);
      if (p) pts.push(p);
    }
  }
  const cells = pts.map((p, i) => ({
    x: p.x, y: p.y, owner: -1, level: 1, type: 'normal', garrison: 10, start: -1,
  }));
  // уровни/типы/гарнизоны нейтральных; для симметрии зеркальные клетки идут парами (i, i+1)
  const M = cells.length;
  const setProps = (c, rng2) => {
    c.level = pickLevel(rng2);
    c.type = pickType(rng2, unlocked, pSpecial);
    c.garrison = neutralGarrison(c.level, rng2);
  };
  if (symmetric) {
    const pairs = Math.floor(M / 2);
    for (let i = 0; i < pairs; i++) {
      setProps(cells[2 * i], rng);
      cells[2 * i + 1].level = cells[2 * i].level;
      cells[2 * i + 1].type = cells[2 * i].type;
      cells[2 * i + 1].garrison = cells[2 * i].garrison;
    }
    if (M % 2 === 1) setProps(cells[M - 1], rng);
  } else {
    for (const c of cells) setProps(c, rng);
  }

  // старты
  const startSets = [];
  if (symmetric) {
    // верхняя половина: клетка с минимальным y и её ближайшие соседи
    const topIdx = [];
    for (let i = 0; i < M; i += 2) if (i + 1 < M && cells[i].y < CY) topIdx.push(i);
    topIdx.sort((a, b) => cells[a].y - cells[b].y);
    const first = topIdx[0];
    const near = [];
    for (let i = 0; i < M; i += 2) {
      if (i + 1 >= M || cells[i].y >= CY || i === first) continue;
      near.push(i);
    }
    near.sort((a, b) => dist(cells[a], cells[first]) - dist(cells[b], cells[first]));
    const A = [first, ...near.slice(0, sc - 1)];
    const B = A.map((i) => i + 1);
    startSets.push(B, A); // игрок (0) — снизу, враг (1) — сверху
  } else {
    const used = new Set();
    // игрок — самая нижняя клетка
    let first = 0;
    for (let i = 1; i < M; i++) if (cells[i].y > cells[first].y) first = i;
    const centers = [first];
    used.add(first);
    for (let s = 1; s < k; s++) {
      let bi = -1, bd = -1;
      for (let i = 0; i < M; i++) {
        if (used.has(i)) continue;
        let md = Infinity;
        for (const c of centers) md = Math.min(md, dist(cells[i], cells[c]));
        if (md > bd) { bd = md; bi = i; }
      }
      centers.push(bi); used.add(bi);
    }
    for (let s = 0; s < k; s++) {
      const set = [centers[s]];
      const cand = [];
      for (let i = 0; i < M; i++) if (!used.has(i)) cand.push(i);
      cand.sort((a, b) => dist(cells[a], cells[centers[s]]) - dist(cells[b], cells[centers[s]]));
      for (let j = 0; j < sc - 1 && j < cand.length; j++) { set.push(cand[j]); used.add(cand[j]); }
      startSets.push(set);
    }
  }
  startSets.forEach((set, s) => {
    for (const i of set) {
      cells[i].owner = s; cells[i].start = s; cells[i].level = 1; cells[i].type = 'normal';
      cells[i].garrison = o.startGarrison ?? 20;
    }
  });
  // пассивные/нейтральные «забытые» зоны не нужны: остальное нейтральное
  const st = strengths(cells, startSets);
  const fairness = Math.max(...st) / Math.min(...st) - 1;
  return { cells, startSets, fairness, attempt };
}

// o: {seed, size: 's'|'m'|'l'|число, strains: 2..4, startCount, unlocked: ['normal',...], startGarrison}
export function generateMap(o) {
  let best = null;
  for (let a = 0; a < 80; a++) {
    const m = build(o.seed, o, a);
    if (!best || m.fairness < best.fairness) best = m;
    if (m.fairness <= 0.10 && m.cells.length >= 8) { best = m; break; }
  }
  return best;
}

// Заготовка: поле «демо» для меню (без стартовых клеток игрока)
export function listTypes() { return TYPE_ORDER.slice(); }
