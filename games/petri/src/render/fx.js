// Эффекты: лизис (облачко красителя), капля антибиотика, мениск-кольцо, туман вязкости.
import { dye, rgba, INK } from './palette.js';

export function makeFX(rng) {
  return { puffs: [], rings: [], drops: [], drift: [], rng, haze: 0, hazeT: 0 };
}

export function addFX(fx, kind, d, t) {
  if (kind === 'lysis' || kind === 'fade') {
    if (fx.puffs.length > 140) fx.puffs.shift();
    fx.puffs.push({ x: d.x, y: d.y, s: d.s, t0: t, life: kind === 'lysis' ? 0.9 : 0.5, amp: kind === 'lysis' ? 1 : 0.4, r: 4 + fx.rng.next() * 3 });
  } else if (kind === 'drop') {
    fx.drops.push({ x: d.x, y: d.y, t0: t, dur: 0.45 });
  } else if (kind === 'ring') {
    fx.rings.push({ x: d.x, y: d.y, t0: t, R: d.r, life: 1.4 });
  } else if (kind === 'nutrient') {
    fx.drops.push({ x: d.x, y: d.y, t0: t, dur: 0.5, nut: true, cell: d.c });
  } else if (kind === 'viscosity') {
    fx.haze = 1;
  }
}

export function stepFX(fx, t, dt) {
  fx.puffs = fx.puffs.filter((p) => t - p.t0 < p.life);
  fx.rings = fx.rings.filter((r) => t - r.t0 < r.life);
  fx.drops = fx.drops.filter((d) => t - d.t0 < d.dur + 0.01);
  fx.haze = Math.max(0, fx.haze - dt / 5);
}

const easeOut = (u) => 1 - Math.pow(1 - u, 3);

export function drawFX(ctx, fx, t, px, sprites) {
  // Облачка красителя: диффузия — радиус растёт, цвет блёкнет.
  for (const p of fx.puffs) {
    const u = (t - p.t0) / p.life;
    const r = (p.r + (p.r * 2.2) * easeOut(u)) * px;
    const a = (1 - u) * (1 - u) * 0.42 * p.amp;
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
    g.addColorStop(0, rgba(dye(p.s), a));
    g.addColorStop(1, rgba(dye(p.s), 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Мениск: тонкое кольцо, расходящееся от точки падения.
  for (const r of fx.rings) {
    const u = (t - r.t0) / r.life;
    const rad = r.R * easeOut(Math.min(1, u * 1.4));
    ctx.globalAlpha = 1 - u;
    ctx.beginPath();
    ctx.arc(r.x, r.y, rad, 0, Math.PI * 2);
    ctx.lineWidth = 1.4 * px;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.stroke();
    ctx.lineWidth = 0.6 * px;
    ctx.strokeStyle = rgba(INK, 0.35);
    ctx.beginPath();
    ctx.arc(r.x, r.y, rad - 1.6 * px, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  // Капли: падают с эффектом ускорения.
  for (const d of fx.drops) {
    const u = Math.min(1, (t - d.t0) / d.dur);
    const k = u * u;
    const y = d.y - 220 * (1 - k);
    const sc = (1 + (d.nut ? 0.2 : 0)) * px;
    ctx.save();
    ctx.globalAlpha = 0.5 * (1 - u * 0.6);
    ctx.fillStyle = d.nut ? 'rgba(255,255,255,0.7)' : rgba(dye(0), 0.5);
    ctx.strokeStyle = rgba(INK, 0.5);
    ctx.lineWidth = 0.9 * px;
    ctx.beginPath();
    ctx.moveTo(d.x, y - 9 * sc);
    ctx.quadraticCurveTo(d.x + 6 * sc, y + 1 * sc, d.x, y + 4 * sc);
    ctx.quadraticCurveTo(d.x - 6 * sc, y + 1 * sc, d.x, y - 9 * sc);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.arc(d.x - 2 * sc, y - 1 * sc, 1.2 * sc, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  void sprites;
}
