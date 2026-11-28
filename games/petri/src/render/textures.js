// Процедурные текстуры «препарата»: всё рисуется кодом на Canvas2D и один раз превращается в текстуры.
import { Rng } from '../core/rng.js';

export const PAL = {
  bg0: '#f3eee5', bg1: '#e2dacb',
  ink: '#23201c', ink2: '#6f6a60',
  // красители: метиленовый синий, эозин, сафранин, малахитовый зелёный
  strain: ['#2d5f9e', '#dc6a93', '#b4521a', '#2a8a60'],
  neutral: '#7d8577',
};
export const FONT_SANS = '"IBM Plex Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
export const FONT_MONO = '"IBM Plex Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace';

export function mkCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  return c;
}
export function hex(c) {
  const v = parseInt(c.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
export function mixHex(a, b, t) {
  const A = hex(a), B = hex(b);
  const r = Math.round(A[0] + (B[0] - A[0]) * t), g = Math.round(A[1] + (B[1] - A[1]) * t), bl = Math.round(A[2] + (B[2] - A[2]) * t);
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1);
}
export function hexNum(c) { return parseInt(c.slice(1), 16); }

// Тело клетки: радиальный профиль окраски (гуще у мембраны, светлее в цитоплазме) + пятнистость.
// Белый цвет с альфой — реальный цвет придаёт tint штамма.
export function makeBodyTexture() {
  const S = 256, c = mkCanvas(S, S), g = c.getContext('2d');
  const grad = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grad.addColorStop(0.00, 'rgba(255,255,255,0.15)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.22)');
  grad.addColorStop(0.72, 'rgba(255,255,255,0.36)');
  grad.addColorStop(0.90, 'rgba(255,255,255,0.62)');
  grad.addColorStop(0.985, 'rgba(255,255,255,0.70)');
  grad.addColorStop(1.00, 'rgba(255,255,255,0.0)');
  g.fillStyle = grad; g.fillRect(0, 0, S, S);
  // неравномерное прокрашивание: мягкие пятна
  const rng = new Rng(77);
  g.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 46; i++) {
    const a = rng.range(0, Math.PI * 2), r = Math.sqrt(rng.next()) * S * 0.42;
    const x = S / 2 + Math.cos(a) * r, y = S / 2 + Math.sin(a) * r, rr = rng.range(10, 34);
    const gg = g.createRadialGradient(x, y, 0, x, y, rr);
    const dark = rng.chance(0.5);
    gg.addColorStop(0, dark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.0)');
    gg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gg; g.fillRect(x - rr, y - rr, rr * 2, rr * 2);
  }
  return c;
}

// Контур фазового контраста: поперёк ленты (v: 0 — снаружи, 1 — внутри):
// светлое гало снаружи → тёмная тонкая линия → мягкая внутренняя тень
export function makeOutlineTexture() {
  const W = 4, H = 128, c = mkCanvas(W, H), g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0.00, 'rgba(255,252,244,0)');
  grad.addColorStop(0.20, 'rgba(255,252,244,0.34)');
  grad.addColorStop(0.36, 'rgba(255,252,244,0.62)');
  grad.addColorStop(0.43, 'rgba(60,52,44,0.30)');
  grad.addColorStop(0.47, 'rgba(35,32,28,0.88)');
  grad.addColorStop(0.52, 'rgba(35,32,28,0.60)');
  grad.addColorStop(0.60, 'rgba(35,32,28,0.16)');
  grad.addColorStop(0.78, 'rgba(35,32,28,0.04)');
  grad.addColorStop(1.00, 'rgba(35,32,28,0)');
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  return c;
}

// Мягкий ореол (капсула, пятна): радиальный альфа-спад по ширине ленты
export function makeSoftBandTexture() {
  const W = 4, H = 64, c = mkCanvas(W, H), g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0.0, 'rgba(255,255,255,0)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.28)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.40)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  return c;
}

// Ядро: плотное пятно, тёмный ободок, ядрышко. Серое — окрашивается tint'ом.
export function makeNucleusTexture() {
  const S = 128, c = mkCanvas(S, S), g = c.getContext('2d');
  let gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2 - 4);
  gr.addColorStop(0, 'rgba(255,255,255,0.80)');
  gr.addColorStop(0.7, 'rgba(255,255,255,0.92)');
  gr.addColorStop(1, 'rgba(255,255,255,0.98)');
  g.fillStyle = gr; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 4, 0, Math.PI * 2); g.fill();
  // хроматин: тёмные хлопья
  const rng = new Rng(5);
  g.globalCompositeOperation = 'multiply';
  for (let i = 0; i < 26; i++) {
    const a = rng.range(0, 6.283), r = Math.sqrt(rng.next()) * (S / 2 - 16);
    const x = S / 2 + Math.cos(a) * r, y = S / 2 + Math.sin(a) * r, rr = rng.range(4, 10);
    const q = g.createRadialGradient(x, y, 0, x, y, rr);
    q.addColorStop(0, 'rgba(120,120,120,0.55)'); q.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = q; g.fillRect(x - rr, y - rr, rr * 2, rr * 2);
  }
  // ядрышко
  g.globalCompositeOperation = 'source-over';
  const n = g.createRadialGradient(S * 0.44, S * 0.46, 0, S * 0.44, S * 0.46, 15);
  n.addColorStop(0, 'rgba(90,90,90,0.95)'); n.addColorStop(0.7, 'rgba(110,110,110,0.8)'); n.addColorStop(1, 'rgba(110,110,110,0)');
  g.fillStyle = n; g.beginPath(); g.arc(S * 0.44, S * 0.46, 15, 0, 6.283); g.fill();
  // контур
  g.lineWidth = 3.2; g.strokeStyle = 'rgba(35,32,28,0.82)';
  g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 5, 0, 6.283); g.stroke();
  g.lineWidth = 3; g.strokeStyle = 'rgba(255,252,244,0.65)';
  g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 2, 0, 6.283); g.stroke();
  return c;
}

// Органеллы: гранула, вакуоль, митохондрия-палочка
export function makeGranuleTexture(kind) {
  const S = 48, c = mkCanvas(S, S), g = c.getContext('2d');
  if (kind === 0) { // гранула
    const q = g.createRadialGradient(S / 2 - 3, S / 2 - 3, 1, S / 2, S / 2, 15);
    q.addColorStop(0, 'rgba(255,255,255,0.95)'); q.addColorStop(1, 'rgba(210,210,210,0.95)');
    g.fillStyle = q; g.beginPath(); g.arc(S / 2, S / 2, 14, 0, 6.283); g.fill();
    g.lineWidth = 2.6; g.strokeStyle = 'rgba(35,32,28,0.75)'; g.stroke();
  } else if (kind === 1) { // вакуоль (светлая, с бликом)
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.arc(S / 2, S / 2, 17, 0, 6.283); g.fill();
    g.lineWidth = 2.4; g.strokeStyle = 'rgba(35,32,28,0.6)'; g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.9)'; g.beginPath(); g.ellipse(S / 2 - 6, S / 2 - 7, 5, 3, -0.7, 0, 6.283); g.fill();
  } else { // палочка
    g.save(); g.translate(S / 2, S / 2); g.rotate(-0.4);
    g.fillStyle = 'rgba(235,235,235,0.95)';
    g.beginPath(); g.ellipse(0, 0, 18, 8, 0, 0, 6.283); g.fill();
    g.lineWidth = 2.4; g.strokeStyle = 'rgba(35,32,28,0.72)'; g.stroke();
    g.lineWidth = 1.6; g.strokeStyle = 'rgba(35,32,28,0.4)';
    g.beginPath(); g.moveTo(-9, 0); g.bezierCurveTo(-5, -4, -2, 4, 2, 0); g.bezierCurveTo(5, -4, 8, 3, 11, 0); g.stroke();
    g.restore();
  }
  return c;
}

// Микроб: палочка + бьющийся жгутик; frames кадров волны. Размеры в мировых единицах → ppu пикселей на единицу.
export const MICROBE_W = 46, MICROBE_H = 22, MICROBE_ANCHOR_X = 33; // слева жгутик, справа «голова»
export function makeMicrobeFrames(color, frames, ppu) {
  const W = Math.round(MICROBE_W * ppu), H = Math.round(MICROBE_H * ppu);
  const out = [];
  const dark = mixHex(color, '#23201c', 0.55);
  const light = mixHex(color, '#fffaf0', 0.45);
  for (let f = 0; f < frames; f++) {
    const c = mkCanvas(W, H), g = c.getContext('2d');
    g.scale(ppu, ppu);
    const cx = MICROBE_ANCHOR_X, cy = MICROBE_H / 2;
    const ph = (f / frames) * Math.PI * 2;
    // жгутик: бегущая волна, амплитуда растёт к концу
    g.lineCap = 'round'; g.lineJoin = 'round';
    const path = () => {
      g.beginPath();
      for (let s = 0; s <= 1.001; s += 0.05) {
        const x = cx - 5 - s * 25;
        const y = cy + Math.sin(s * 8.2 - ph) * (1.2 + s * 4.6) * 0.8;
        if (s === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
    };
    path(); g.strokeStyle = 'rgba(255,250,240,0.55)'; g.lineWidth = 2.5; g.stroke();   // ореол
    path(); g.strokeStyle = dark; g.globalAlpha = 0.85; g.lineWidth = 0.9; g.stroke(); g.globalAlpha = 1;
    // тело
    const body = () => { g.beginPath(); g.ellipse(cx, cy, 7.8, 3.4, 0, 0, Math.PI * 2); };
    body(); g.strokeStyle = 'rgba(255,250,240,0.6)'; g.lineWidth = 2.2; g.stroke();     // гало фазового контраста
    const gr = g.createLinearGradient(0, cy - 3.4, 0, cy + 3.4);
    gr.addColorStop(0, light); gr.addColorStop(0.5, color); gr.addColorStop(1, dark);
    body(); g.globalAlpha = 0.9; g.fillStyle = gr; g.fill(); g.globalAlpha = 1;
    body(); g.strokeStyle = 'rgba(35,32,28,0.78)'; g.lineWidth = 0.75; g.stroke();
    // блик и нуклеоид
    g.fillStyle = 'rgba(255,250,240,0.55)'; g.beginPath(); g.ellipse(cx + 2, cy - 1.2, 2.6, 0.8, 0, 0, 6.283); g.fill();
    g.fillStyle = 'rgba(35,32,28,0.32)'; g.beginPath(); g.ellipse(cx - 2.2, cy + 0.3, 1.6, 1.0, 0, 0, 6.283); g.fill();
    out.push(c);
  }
  return out;
}

export function makePuffTexture() {
  const S = 64, c = mkCanvas(S, S), g = c.getContext('2d');
  const q = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  q.addColorStop(0, 'rgba(255,255,255,0.9)'); q.addColorStop(0.45, 'rgba(255,255,255,0.35)'); q.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = q; g.fillRect(0, 0, S, S);
  return c;
}

// Кольцо с мягким спадом (волна, мениск капли)
export function makeRingTexture() {
  const S = 256, c = mkCanvas(S, S), g = c.getContext('2d');
  const q = g.createRadialGradient(S / 2, S / 2, S * 0.30, S / 2, S / 2, S / 2);
  q.addColorStop(0.00, 'rgba(255,255,255,0)');
  q.addColorStop(0.55, 'rgba(255,255,255,0.10)');
  q.addColorStop(0.86, 'rgba(255,255,255,0.80)');
  q.addColorStop(0.93, 'rgba(255,255,255,0.40)');
  q.addColorStop(1.00, 'rgba(255,255,255,0)');
  g.fillStyle = q; g.fillRect(0, 0, S, S);
  return c;
}

// Пузырёк воздуха под покровным стеклом: толстый тёмный контур, светлый блик, тонкая преломлённая кайма
export function makeBubbleTexture() {
  const S = 192, c = mkCanvas(S, S), g = c.getContext('2d');
  const R = S / 2 - 6;
  const inner = g.createRadialGradient(S / 2 - R * 0.2, S / 2 - R * 0.25, R * 0.1, S / 2, S / 2, R);
  inner.addColorStop(0, 'rgba(255,253,246,0.55)'); inner.addColorStop(0.7, 'rgba(250,246,236,0.30)'); inner.addColorStop(1, 'rgba(225,215,196,0.5)');
  g.fillStyle = inner; g.beginPath(); g.arc(S / 2, S / 2, R, 0, 6.283); g.fill();
  // толстая тёмная кайма с неравномерной толщиной
  const rim = g.createRadialGradient(S / 2, S / 2, R - 11, S / 2, S / 2, R + 3);
  rim.addColorStop(0, 'rgba(35,32,28,0)'); rim.addColorStop(0.6, 'rgba(35,32,28,0.62)'); rim.addColorStop(0.85, 'rgba(35,32,28,0.78)'); rim.addColorStop(1, 'rgba(35,32,28,0)');
  g.fillStyle = rim; g.beginPath(); g.arc(S / 2, S / 2, R + 3, 0, 6.283); g.fill();
  // светлая внутренняя линия
  g.lineWidth = 2; g.strokeStyle = 'rgba(255,253,246,0.8)'; g.beginPath(); g.arc(S / 2, S / 2, R - 12, 0, 6.283); g.stroke();
  // блик
  g.fillStyle = 'rgba(255,255,255,0.95)';
  g.beginPath(); g.ellipse(S / 2 - R * 0.42, S / 2 - R * 0.42, R * 0.18, R * 0.08, -0.78, 0, 6.283); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.5)';
  g.beginPath(); g.ellipse(S / 2 + R * 0.35, S / 2 + R * 0.45, R * 0.12, R * 0.04, -0.78, 0, 6.283); g.fill();
  return c;
}

// Капля (способности): прозрачная с бликом и мениском
export function makeDropTexture() {
  const S = 128, c = mkCanvas(S, S), g = c.getContext('2d');
  const R = S / 2 - 5;
  const q = g.createRadialGradient(S / 2 - 8, S / 2 - 10, 2, S / 2, S / 2, R);
  q.addColorStop(0, 'rgba(255,255,255,0.75)'); q.addColorStop(0.65, 'rgba(255,255,255,0.22)'); q.addColorStop(1, 'rgba(255,255,255,0.42)');
  g.fillStyle = q; g.beginPath(); g.arc(S / 2, S / 2, R, 0, 6.283); g.fill();
  g.lineWidth = 2.2; g.strokeStyle = 'rgba(35,32,28,0.7)'; g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.95)'; g.beginPath(); g.ellipse(S / 2 - 22, S / 2 - 24, 14, 6, -0.8, 0, 6.283); g.fill();
  return c;
}

// Атлас цифр гарнизона
export function makeDigitCanvas(ch, px) {
  const w = Math.ceil(px * 0.62) + 6, h = Math.ceil(px * 1.25);
  const c = mkCanvas(w, h), g = c.getContext('2d');
  g.font = `500 ${px}px ${FONT_MONO}`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#ffffff'; g.fillText(ch, w / 2, h / 2 + 1); // цвет задаёт tint
  return c;
}

// Фон препарата: лампа, покровное стекло, пылинки, волокна, царапины
export function makeBackground(W, H, dpr, rect) {
  const c = mkCanvas(W * dpr, H * dpr), g = c.getContext('2d');
  g.scale(dpr, dpr);
  const rg = g.createRadialGradient(W * 0.5, H * 0.46, 0, W * 0.5, H * 0.5, Math.hypot(W, H) * 0.62);
  rg.addColorStop(0, PAL.bg0); rg.addColorStop(0.55, '#ebe5d8'); rg.addColorStop(1, PAL.bg1);
  g.fillStyle = rg; g.fillRect(0, 0, W, H);
  const rng = new Rng(2024);
  // царапины
  g.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    const sx = rng.range(0, W), sy = rng.range(0, H), len = rng.range(40, 140), a = rng.range(0, 3.14);
    g.strokeStyle = `rgba(35,32,28,${rng.range(0.035, 0.07)})`; g.lineWidth = 0.7;
    g.beginPath(); g.moveTo(sx, sy);
    g.quadraticCurveTo(sx + Math.cos(a) * len * 0.5 + rng.range(-6, 6), sy + Math.sin(a) * len * 0.5 + rng.range(-6, 6), sx + Math.cos(a) * len, sy + Math.sin(a) * len);
    g.stroke();
    g.strokeStyle = 'rgba(255,252,245,0.35)'; g.lineWidth = 0.6;
    g.beginPath(); g.moveTo(sx + 0.8, sy + 0.8);
    g.quadraticCurveTo(sx + Math.cos(a) * len * 0.5 + 1, sy + Math.sin(a) * len * 0.5 + 1, sx + Math.cos(a) * len + 0.8, sy + Math.sin(a) * len + 0.8);
    g.stroke();
  }
  // волокна
  for (let i = 0; i < 4; i++) {
    const sx = rng.range(0, W), sy = rng.range(0, H);
    g.strokeStyle = `rgba(70,62,52,${rng.range(0.10, 0.18)})`; g.lineWidth = rng.range(0.6, 1);
    g.beginPath(); g.moveTo(sx, sy);
    g.bezierCurveTo(sx + rng.range(-40, 40), sy + rng.range(-30, 30), sx + rng.range(-50, 50), sy + rng.range(-60, 60), sx + rng.range(-60, 60), sy + rng.range(-70, 70));
    g.stroke();
  }
  // пылинки
  for (let i = 0; i < 70; i++) {
    const px = rng.range(0, W), py = rng.range(0, H), r = rng.range(0.5, 1.9) * (rng.chance(0.1) ? 1.8 : 1);
    g.fillStyle = `rgba(255,252,245,0.55)`; g.beginPath(); g.arc(px + 0.4, py + 0.4, r + 0.7, 0, 6.283); g.fill();
    g.fillStyle = `rgba(48,42,36,${rng.range(0.16, 0.34)})`; g.beginPath(); g.arc(px, py, r, 0, 6.283); g.fill();
  }
  // едва заметное зерно
  const grain = g.getImageData(0, 0, c.width, c.height);
  const d = grain.data; let s = 1234567;
  for (let i = 0; i < d.length; i += 4) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const n = ((s >>> 24) - 128) * 0.035;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  g.putImageData(grain, 0, 0);
  return c;
}

function roundRect(g, x, y, w, h, r) {
  g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y);
}
export { roundRect };
