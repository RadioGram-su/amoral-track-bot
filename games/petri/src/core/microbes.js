// Стайки микробов: boids (разделение, выравнивание, сцепление), притяжение к цели,
// обход чужих клеток, броуновское дрожание, лизис встречных стаек, прибытие.
import { W, H, DT, MICROBE } from './balance.js';
import { arrive, cellRadius } from './cells.js';

const B = MICROBE.bucket;
const NX = Math.ceil(W / B) + 1;
const NY = Math.ceil(H / B) + 1;

export function makeMicrobeGrid() {
  return { head: new Int32Array(NX * NY), next: new Int32Array(1024) };
}

export function spawnMicrobe(st, cell, s, ang, to, flock, spd) {
  const sp = MICROBE.speed * 0.6;
  const m = {
    id: st.nextId++,
    s,
    x: cell.x + Math.cos(ang) * (cellRadius(cell.level) + 3),
    y: cell.y + Math.sin(ang) * (cellRadius(cell.level) + 3),
    vx: Math.cos(ang) * sp,
    vy: Math.sin(ang) * sp,
    to,
    flock,
    spd,
    side: st.rng.next() < 0.5 ? -1 : 1,
    age: 0,
    life: MICROBE.life,
    dead: false,
    ph: st.rng.next() * Math.PI * 2,
  };
  st.microbes.push(m);
  return m;
}

// Скорость стайки с учётом вязкости (чужие стайки замедлены).
function speedOf(st, m) {
  let v = MICROBE.speed * m.spd;
  if (st.viscous.until > st.t && m.s !== st.viscous.by) v *= st.viscous.factor;
  return v;
}

export function stepMicrobes(st) {
  const M = st.microbes;
  const n = M.length;
  if (n === 0) return;
  const g = st.mgrid;
  if (g.next.length < n) g.next = new Int32Array(n * 2);
  g.head.fill(-1);
  for (let i = 0; i < n; i++) {
    const m = M[i];
    const bx = Math.min(NX - 1, Math.max(0, Math.floor(m.x / B)));
    const by = Math.min(NY - 1, Math.max(0, Math.floor(m.y / B)));
    const idx = by * NX + bx;
    g.next[i] = g.head[idx];
    g.head[idx] = i;
  }
  const cells = st.cells;
  const rng = st.rng;
  const sepR = MICROBE.sepRadius;
  const flockR2 = MICROBE.flockRadius * MICROBE.flockRadius;
  const lysis2 = MICROBE.lysisDist * MICROBE.lysisDist;

  for (let i = 0; i < n; i++) {
    const m = M[i];
    if (m.dead) continue;
    const target = cells[m.to];
    const tr = cellRadius(target.level);
    const bx = Math.min(NX - 1, Math.max(0, Math.floor(m.x / B)));
    const by = Math.min(NY - 1, Math.max(0, Math.floor(m.y / B)));
    let sx = 0, sy = 0, ax = 0, ay = 0, cx = 0, cy = 0, nf = 0;
    for (let dy = -1; dy <= 1; dy++) {
      const yy = by + dy;
      if (yy < 0 || yy >= NY) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const xx = bx + dx;
        if (xx < 0 || xx >= NX) continue;
        let j = g.head[yy * NX + xx];
        while (j >= 0) {
          if (j !== i) {
            const o = M[j];
            if (!o.dead) {
              const ex = m.x - o.x;
              const ey = m.y - o.y;
              const d2 = ex * ex + ey * ey;
              if (o.s !== m.s) {
                if (d2 < lysis2) {
                  m.dead = true;
                  o.dead = true;
                  st.ev(-1, 'lysis', { x: (m.x + o.x) / 2, y: (m.y + o.y) / 2, s: m.s });
                  st.stats.lysis++;
                  break;
                }
              } else if (d2 < sepR * sepR && d2 > 1e-6) {
                const d = Math.sqrt(d2);
                const k = (sepR - d) / sepR;
                sx += (ex / d) * k;
                sy += (ey / d) * k;
              }
              if (!o.dead && o.s === m.s && o.flock === m.flock && d2 < flockR2) {
                ax += o.vx;
                ay += o.vy;
                cx += o.x;
                cy += o.y;
                nf++;
              }
            }
          }
          j = g.next[j];
        }
        if (m.dead) break;
      }
      if (m.dead) break;
    }
    if (m.dead) continue;

    // Желаемая скорость: к цели с учётом вязкости и характера стайки.
    const vmax = speedOf(st, m);
    let tx = target.x - m.x;
    let ty = target.y - m.y;
    const td = Math.hypot(tx, ty) || 1;
    const dvx = (tx / td) * vmax;
    const dvy = (ty / td) * vmax;
    let fx = (dvx - m.vx) * MICROBE.inertia;
    let fy = (dvy - m.vy) * MICROBE.inertia;
    fx += sx * 90;
    fy += sy * 90;
    if (nf > 0) {
      fx += (ax / nf - m.vx) * 1.2;
      fy += (ay / nf - m.vy) * 1.2;
      const cdx = cx / nf - m.x;
      const cdy = cy / nf - m.y;
      const cd = Math.hypot(cdx, cdy);
      if (cd > 10) {
        fx += (cdx / cd) * Math.min(cd, 40) * 0.7;
        fy += (cdy / cd) * Math.min(cd, 40) * 0.7;
      }
    }
    // Обход чужих клеток как препятствий (касательный обход с выбранной стороной).
    for (let c = 0; c < cells.length; c++) {
      const oc = cells[c];
      if (oc.owner === m.s || c === m.to) continue;
      const ox = m.x - oc.x;
      const oy = m.y - oc.y;
      const od = Math.hypot(ox, oy);
      const reach = cellRadius(oc.level) + MICROBE.obstacleMargin;
      if (od < reach && od > 1e-4) {
        const nx = ox / od;
        const ny = oy / od;
        const push = (reach - od) / MICROBE.obstacleMargin;
        const tx2 = -ny * m.side;
        const ty2 = nx * m.side;
        fx += nx * push * 420 + tx2 * push * 260;
        fy += ny * push * 420 + ty2 * push * 260;
      }
    }
    fx += (rng.next() * 2 - 1) * MICROBE.brownian;
    fy += (rng.next() * 2 - 1) * MICROBE.brownian;
    const fm = Math.hypot(fx, fy);
    const fl = 900;
    if (fm > fl) {
      fx = (fx / fm) * fl;
      fy = (fy / fm) * fl;
    }
    m.vx += fx * DT;
    m.vy += fy * DT;
    const sp = Math.hypot(m.vx, m.vy);
    const sm = vmax * 1.15;
    if (sp > sm) {
      m.vx = (m.vx / sp) * sm;
      m.vy = (m.vy / sp) * sm;
    }
    m.x += m.vx * DT;
    m.y += m.vy * DT;
    if (m.x < 12) { m.x = 12; m.vx = Math.abs(m.vx); }
    if (m.x > W - 12) { m.x = W - 12; m.vx = -Math.abs(m.vx); }
    if (m.y < 12) { m.y = 12; m.vy = Math.abs(m.vy); }
    if (m.y > H - 12) { m.y = H - 12; m.vy = -Math.abs(m.vy); }
    m.ph += DT * (6 + sp * 0.08);
    m.age += DT;
    if (st.eliminated[m.s]) m.life = Math.min(m.life, m.age + 1.5);
    if (m.age >= m.life) {
      m.dead = true;
      st.ev(-1, 'fade', { x: m.x, y: m.y, s: m.s });
      continue;
    }
    // Прибытие в цель.
    const dt2 = Math.hypot(m.x - target.x, m.y - target.y);
    if (dt2 < tr + 2) {
      m.dead = true;
      st.stats.arrived++;
      arrive(st, target, m);
    }
  }
  // Компактация массива (без аллокаций).
  let w = 0;
  for (let i = 0; i < M.length; i++) {
    if (!M[i].dead) M[w++] = M[i];
  }
  M.length = w;
}

