// Статичный фон: лампа, стекло, чашка, пылинки, царапины, виньетка и хроматическая кайма.
import { W, H } from '../core/balance.js';
import { makeRng } from '../core/rng.js';
import { PAPER, PAPER_EDGE, rgba, INK } from './palette.js';
import { worldMatrix } from './camera.js';

// Рисуем фон в offscreen-канвас размером с экран (device px).
export function buildBackground(canvas, cam, dpr, seed) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // Лампа: тёплый центр → края.
  const g = ctx.createRadialGradient(w / 2, h * 0.45, 0, w / 2, h * 0.45, Math.max(w, h) * 0.75);
  g.addColorStop(0, rgba(PAPER, 1));
  g.addColorStop(1, rgba(PAPER_EDGE, 1));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // Мировая плоскость (чашка): рисуется в мировых координатах.
  const m = worldMatrix(cam).map((v) => v * dpr);
  ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
  // Тонкий мениск по краю чашки и лёгкое затемнение к краям.
  roundRect(ctx, 0, 0, W, H, 70);
  ctx.fillStyle = 'rgba(255,253,248,0.22)';
  ctx.fill();
  roundRect(ctx, 6, 6, W - 12, H - 12, 64);
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.stroke();
  roundRect(ctx, 0.5, 0.5, W - 1, H - 1, 70);
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = 'rgba(110,98,80,0.35)';
  ctx.stroke();

  const rng = makeRng(seed ^ 0x9e3779b9);
  // Пылинки и волокна на стекле.
  for (let i = 0; i < 46; i++) {
    const x = rng.range(20, W - 20);
    const y = rng.range(20, H - 20);
    const r = rng.range(0.6, 1.8);
    ctx.fillStyle = `rgba(${INK[0]},${INK[1]},${INK[2]},${rng.range(0.05, 0.14)})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 5; i++) {
    const x = rng.range(100, W - 100);
    const y = rng.range(100, H - 100);
    const a = rng.range(0, Math.PI);
    ctx.strokeStyle = 'rgba(90,80,64,0.09)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + Math.cos(a) * 90, y + Math.sin(a) * 90 + 20, x + Math.cos(a + 0.7) * 170, y + Math.sin(a + 0.7) * 170);
    ctx.stroke();
  }
  // Царапины на стекле — едва заметные.
  for (let i = 0; i < 3; i++) {
    const x = rng.range(0, W);
    const y = rng.range(0, H);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + rng.range(-120, 120), y + rng.range(-40, 40));
    ctx.stroke();
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

export function buildOverlay(canvas, dpr) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  // Виньетка окуляра: мягкая, без жёсткого круга.
  const r = Math.max(w, h) * 0.75;
  const v = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, r);
  v.addColorStop(0, 'rgba(60,46,30,0)');
  v.addColorStop(0.7, 'rgba(60,46,30,0.06)');
  v.addColorStop(1, 'rgba(60,46,30,0.30)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, w, h);
  // Хроматическая аберрация у самых краёв (1–2 px): цветная кайма, сильнее у краёв.
  const ca = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.46, w / 2, h / 2, Math.max(w, h) * 0.6);
  ca.addColorStop(0, 'rgba(255,60,60,0)');
  ca.addColorStop(0.9, 'rgba(255,60,60,0)');
  ca.addColorStop(1, 'rgba(255,60,60,0.035)');
  ctx.fillStyle = ca;
  ctx.fillRect(0, 0, w, h);
  const cb = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.46, w / 2, h / 2, Math.max(w, h) * 0.6);
  cb.addColorStop(0, 'rgba(60,110,255,0)');
  cb.addColorStop(0.9, 'rgba(60,110,255,0)');
  cb.addColorStop(1, 'rgba(60,110,255,0.035)');
  ctx.fillStyle = cb;
  ctx.fillRect(0, 0, w, h);
  void dpr;
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
