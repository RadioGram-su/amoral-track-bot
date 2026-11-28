// Клетки: мягкие тела (пружинная мембрана по кольцу узлов), ядро, органеллы (циклоз),
// типы и специализации, прокрашивание и мутация. Визуальная физика живёт только здесь.
import { CELL } from '../core/balance.js';
import { cellRadius } from '../core/cells.js';
import { dye, INK, INK_SOFT, mix, rgba } from './palette.js';

export const NODES = 32;

export function makeView(c, rng) {
  const N = NODES;
  const granules = [];
  const ng = 9;
  for (let i = 0; i < ng; i++) {
    granules.push({ a: rng.range(0, Math.PI * 2), r: rng.range(0.3, 0.72), sp: rng.range(0.25, 0.5) * (rng.next() < 0.5 ? -1 : 1), sz: rng.range(0.9, 1.7) });
  }
  return {
    id: c.id,
    cx: c.x,
    cy: c.y,
    R: cellRadius(c.level),
    Rv: 0,
    Rt: cellRadius(c.level),
    r: new Float32Array(N),     // радиальные смещения узлов
    rv: new Float32Array(N),
    tg: new Float32Array(N),    // целевые смещения (вмятины, выпячивания)
    pts: new Float32Array(N * 2),
    color: dye(c.owner),
    from: dye(c.owner),
    to: dye(c.owner),
    colorT: 1,
    granules,
    spin: rng.range(0, 6),
    mitosis: -1,
    mitoAxis: 0,
    toxin: 0,
    level: c.level,
    spec: null,
    seen: c.owner,
    specT: -1,
    shake: 0,
    rng,
  };
}

const dirs = new Array(NODES);
for (let i = 0; i < NODES; i++) dirs[i] = i * (Math.PI * 2 / NODES);

// Множитель движения: при prefers-reduced-motion импульсы мембран слабее.
export let motionScale = 1;
export function setMotionScale(k) {
  motionScale = k;
}

// Вмятина/выпячивание на угле ang: гауссова присыпка целевых смещений.
export function bump(v, ang, amp, width) {
  amp *= motionScale;
  for (let i = 0; i < NODES; i++) {
    let d = dirs[i] - ang;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    v.tg[i] += amp * Math.exp(-(d * d) / (2 * width * width));
  }
}

// Физика мембраны: два подшага на кадр. Пружина к целевому смещению + связь соседей (волны).
export function stepView(v, dt, t) {
  const K = 70;
  const Cd = 7;
  const KN = 90;
  const CS = 6;
  const steps = 2;
  const h = dt / steps;
  for (let s = 0; s < steps; s++) {
    // Радиус: пружина к целевому, с колебанием при сжатии.
    const aR = -K * 0.6 * (v.R - v.Rt) - CS * v.Rv;
    v.Rv += aR * h;
    v.R += v.Rv * h;
    for (let i = 0; i < NODES; i++) {
      const prev = v.r[(i + NODES - 1) % NODES];
      const next = v.r[(i + 1) % NODES];
      const a = -K * (v.r[i] - v.tg[i]) - Cd * v.rv[i] + KN * (prev + next - 2 * v.r[i]);
      v.rv[i] += a * h;
    }
    for (let i = 0; i < NODES; i++) v.r[i] += v.rv[i] * h;
  }
  // Целевые смещения затухают (вмятины уходят, выпячивания отпускают).
  const decay = Math.exp(-dt / 0.45);
  for (let i = 0; i < NODES; i++) v.tg[i] *= decay;
  // Прокрашивание и мутация.
  if (v.colorT < 1) v.colorT = Math.min(1, v.colorT + dt / 2.4);
  v.toxin = Math.max(0, v.toxin - dt / 0.8);
  if (v.mitosis >= 0) {
    v.mitosis += dt / 3;
    if (v.mitosis >= 1) v.mitosis = -1;
  }
  if (v.specT >= 0) {
    v.specT += dt / 1.6;
    if (v.specT >= 1) v.specT = -1;
  }
  v.shake = Math.max(0, v.shake - dt * 2.5);
}

// Узлы в мировых координатах.
export function nodes(v, cx, cy, wob) {
  const p = v.pts;
  for (let i = 0; i < NODES; i++) {
    const rr = v.R + v.r[i] + wob * Math.sin(dirs[i] * 3 + v.spin);
    p[i * 2] = cx + Math.cos(dirs[i]) * rr;
    p[i * 2 + 1] = cy + Math.sin(dirs[i]) * rr;
  }
  return p;
}

// Замкнутый сплайн Catmull-Rom → кубические кривые Безье.
export function smoothPath(ctx, p) {
  const n = p.length / 2;
  ctx.beginPath();
  ctx.moveTo(p[0], p[1]);
  for (let i = 0; i < n; i++) {
    const i0 = (i - 1 + n) % n;
    const i1 = i;
    const i2 = (i + 1) % n;
    const i3 = (i + 2) % n;
    const p0x = p[i0 * 2], p0y = p[i0 * 2 + 1];
    const p1x = p[i1 * 2], p1y = p[i1 * 2 + 1];
    const p2x = p[i2 * 2], p2y = p[i2 * 2 + 1];
    const p3x = p[i3 * 2], p3y = p[i3 * 2 + 1];
    ctx.bezierCurveTo(
      p1x + (p2x - p0x) / 6, p1y + (p2y - p0y) / 6,
      p2x - (p3x - p1x) / 6, p2y - (p3y - p1y) / 6,
      p2x, p2y,
    );
  }
  ctx.closePath();
}

// Рисование одной клетки. px — экранный размер одного пикселя в мировых ед.
export function drawCell(ctx, v, c, t, px, quality) {
  const col = v.colorT >= 1 ? v.color : mix(v.from, v.to, easeIO(v.colorT));
  const toxicK = Math.min(1, v.toxin);
  const tint = toxicK > 0 ? mix(col, INK_SOFT, 0.45 * toxicK) : col;
  const wob = 0.6 * Math.sin(t * 1.3 + v.id);
  const p = nodes(v, v.cx, v.cy, wob);
  const R = v.R;

  // Фазовый контраст: светлый ореол снаружи, тонкий тёмный контур.
  smoothPath(ctx, p);
  ctx.lineWidth = 6 * px;
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.stroke();

  // Цитоплазма — заливка красителем, гуще у мембраны.
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  const g = ctx.createRadialGradient(v.cx, v.cy, R * 0.05, v.cx, v.cy, R * 1.12);
  g.addColorStop(0, rgba(tint, 0.13));
  g.addColorStop(0.72, rgba(tint, 0.2));
  g.addColorStop(1, rgba(tint, 0.42));
  ctx.fillStyle = g;
  smoothPath(ctx, p);
  ctx.fill();
  // Мембрана — плотная полоса краски.
  ctx.lineWidth = (c.type === 'cyst' ? 6 : 3.5) * px;
  ctx.strokeStyle = rgba(tint, c.type === 'cyst' ? 0.5 : 0.4);
  smoothPath(ctx, p);
  ctx.stroke();
  if (c.type === 'cyst') {
    // Толстостенная циста: второй слой мембраны.
    ctx.lineWidth = 1.6 * px;
    ctx.strokeStyle = rgba(tint, 0.35);
    smoothPath(ctx, nodesScaled(p, v.cx, v.cy, 1.07));
    ctx.stroke();
  }
  ctx.restore();

  // Капсула: полупрозрачный слизистый слой.
  if (c.spec === 'capsule') {
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    smoothPath(ctx, nodesScaled(p, v.cx, v.cy, 1.22));
    ctx.lineWidth = 9 * px;
    ctx.strokeStyle = rgba(tint, 0.1);
    ctx.stroke();
    ctx.lineWidth = 0.8 * px;
    ctx.strokeStyle = rgba(INK, 0.2);
    ctx.stroke();
    ctx.restore();
  }

  // Контур: тонкая тушь.
  smoothPath(ctx, p);
  ctx.lineWidth = 1 * px;
  ctx.strokeStyle = rgba(INK, 0.6);
  ctx.stroke();

  // Уровень виден по структуре: 2-й уровень — внутренний контур, 3-й — реснички и больше гранул.
  if (v.level >= 2) {
    smoothPath(ctx, nodesScaled(p, v.cx, v.cy, 0.78));
    ctx.lineWidth = 0.8 * px;
    ctx.strokeStyle = rgba(INK, 0.16);
    ctx.stroke();
  }
  if (v.level >= 3 && quality > 0) {
    ctx.save();
    ctx.strokeStyle = rgba(INK, 0.3);
    ctx.lineWidth = 0.9 * px;
    ctx.setLineDash([2 * px, 3 * px]);
    smoothPath(ctx, nodesScaled(p, v.cx, v.cy, 1.1));
    ctx.stroke();
    ctx.restore();
  }

  // Ядро с ядрышком; при митозе — удваивается и сливается.
  const split = v.mitosis >= 0 ? Math.sin(v.mitosis * Math.PI) : 0;
  const ax = Math.cos(v.mitoAxis);
  const ay = Math.sin(v.mitoAxis);
  const nr = R * 0.3;
  const drawNucleus = (x, y) => {
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.beginPath();
    ctx.arc(x, y, nr, 0, Math.PI * 2);
    ctx.fillStyle = rgba(tint, 0.5);
    ctx.fill();
    ctx.lineWidth = 0.8 * px;
    ctx.strokeStyle = rgba(INK, 0.45);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x + nr * 0.18, y - nr * 0.12, nr * 0.34, 0, Math.PI * 2);
    ctx.fillStyle = rgba(INK, 0.4);
    ctx.fill();
    ctx.restore();
  };
  if (split > 0) {
    drawNucleus(v.cx - ax * split * R * 0.32, v.cy - ay * split * R * 0.32);
    drawNucleus(v.cx + ax * split * R * 0.32, v.cy + ay * split * R * 0.32);
  } else {
    drawNucleus(v.cx, v.cy);
  }

  // Органеллы: гранулы медленно движутся по кругу (циклоз) — замирают при отравлении.
  const cyc = toxicK > 0 ? 0 : 1;
  ctx.save();
  ctx.fillStyle = rgba(tint, 0.55);
  for (const gr of v.granules) {
    const a = gr.a + t * gr.sp * cyc;
    const rr = gr.r * R * (c.level >= 3 ? 1 : 0.95);
    ctx.beginPath();
    ctx.arc(v.cx + Math.cos(a) * rr, v.cy + Math.sin(a) * rr, gr.sz * px * 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
  // Вакуоли — светлые пузыри с тонким контуром.
  ctx.lineWidth = 0.8 * px;
  ctx.strokeStyle = rgba(INK, 0.25);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  const va = t * 0.07 * cyc + v.id;
  for (let k = 0; k < 2; k++) {
    const aa = va + k * 2.6;
    const vx = v.cx + Math.cos(aa) * R * 0.5;
    const vy = v.cy + Math.sin(aa * 1.3) * R * 0.45;
    ctx.beginPath();
    ctx.arc(vx, vy, R * 0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();

  // Типы клеток.
  if (c.type === 'dividing') {
    ctx.save();
    const sa = t * 0.4;
    const ox = Math.cos(sa) * R * 0.26;
    const oy = Math.sin(sa) * R * 0.26;
    ctx.strokeStyle = rgba(INK, 0.35);
    ctx.lineWidth = 0.8 * px;
    ctx.beginPath();
    ctx.moveTo(v.cx - ox * 1.6, v.cy - oy * 1.6);
    ctx.lineTo(v.cx + ox * 1.6, v.cy + oy * 1.6);
    ctx.stroke();
    ctx.fillStyle = rgba(INK, 0.55);
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(v.cx + ox * 1.6 * s, v.cy + oy * 1.6 * s, 1.5 * px, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  if (c.type === 'flagellate') {
    ctx.save();
    ctx.strokeStyle = rgba(tint, 0.85);
    ctx.lineWidth = 1.1 * px;
    ctx.lineCap = 'round';
    for (let k = 0; k < 2; k++) {
      const base = Math.PI * (0.55 + k * 0.6) + Math.sin(t * 0.5) * 0.12;
      const sx = v.cx + Math.cos(base) * R;
      const sy = v.cy + Math.sin(base) * R;
      ctx.beginPath();
      const L = R * 1.1;
      for (let s = 0; s <= 14; s++) {
        const f = s / 14;
        const wv = Math.sin(f * 7 - t * 9 + k * 2) * R * 0.09 * f;
        const x = sx + Math.cos(base) * L * f - Math.sin(base) * wv;
        const y = sy + Math.sin(base) * L * f + Math.cos(base) * wv;
        if (s === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }
  if (c.type === 'chemo') {
    ctx.save();
    ctx.strokeStyle = rgba(INK, 0.22);
    ctx.lineWidth = 0.8 * px;
    ctx.setLineDash([3 * px, 4 * px]);
    ctx.beginPath();
    ctx.arc(v.cx, v.cy, R * 1.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = rgba(INK, 0.5);
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI / 2 + t * 0.2;
      const sx = v.cx + Math.cos(a) * (R + 5);
      const sy = v.cy + Math.sin(a) * (R + 5);
      ctx.beginPath();
      ctx.arc(sx, sy, 1.4 * px, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Специализации: ложноножка, нити симбионта — отдельно в drawLinks/drawPseudo.
  if (c.spec === 'phago' && c.phagoAt && t - c.phagoAt.t < 0.5) {
    // Ложноножка к поглощённому микробу.
    ctx.save();
    ctx.strokeStyle = rgba(tint, 0.6);
    ctx.lineWidth = 2.6 * px;
    ctx.lineCap = 'round';
    const dx = c.phagoAt.x - v.cx;
    const dy = c.phagoAt.y - v.cy;
    const d = Math.hypot(dx, dy) || 1;
    const k = Math.min(1, (t - c.phagoAt.t) / 0.5);
    const reach = Math.min(d, R * 1.8) * Math.sin(k * Math.PI);
    ctx.beginPath();
    ctx.moveTo(v.cx + (dx / d) * R, v.cy + (dy / d) * R);
    ctx.quadraticCurveTo(v.cx + (dx / d) * (R + reach * 0.5), v.cy + (dy / d) * (R + reach * 0.5) + 3 * px, v.cx + (dx / d) * (R + reach), v.cy + (dy / d) * (R + reach));
    ctx.stroke();
    ctx.restore();
  }

  // Токсин: помутнение — затемнение ободка.
  if (toxicK > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    smoothPath(ctx, p);
    ctx.fillStyle = rgba(INK_SOFT, 0.14 * toxicK);
    ctx.fill();
    ctx.restore();
  }
}

export function nodesScaled(p, cx, cy, k) {
  const out = new Float32Array(p.length);
  for (let i = 0; i < p.length; i += 2) {
    out[i] = cx + (p[i] - cx) * k;
    out[i + 1] = cy + (p[i + 1] - cy) * k;
  }
  return out;
}

export function easeIO(t) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

// Симбионтные нити между своими клетками (под мембранами).
export function drawLinks(ctx, st, views, t, px) {
  ctx.save();
  ctx.lineWidth = 0.8 * px;
  for (const sym of st.cells) {
    if (sym.spec !== 'symbiont' || sym.owner < 0) continue;
    const v = views[sym.id];
    if (!v) continue;
    for (const o of st.cells) {
      if (o === sym || o.owner !== sym.owner || o.id < sym.id) continue;
      const dx = o.x - sym.x;
      const dy = o.y - sym.y;
      const d2 = dx * dx + dy * dy;
      if (d2 > CELL.symbiontRange * CELL.symbiontRange) continue;
      const ov = views[o.id];
      if (!ov) continue;
      ctx.strokeStyle = rgba(dye(sym.owner), 0.32);
      ctx.beginPath();
      ctx.moveTo(v.cx, v.cy);
      const mx = (v.cx + ov.cx) / 2 + Math.sin(t * 1.1 + sym.id) * 10;
      const my = (v.cy + ov.cy) / 2 + Math.cos(t * 0.9 + o.id) * 10;
      ctx.quadraticCurveTo(mx, my, ov.cx, ov.cy);
      ctx.stroke();
    }
  }
  ctx.restore();
}

