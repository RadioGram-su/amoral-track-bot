// Микробы: предрендеренные спрайты (тело + жгутик, 8 фаз биения) для каждого штамма.
import { dye, INK, rgba } from './palette.js';

const PHASES = 8;
const U = 6;       // пикселей на мировую единицу в спрайте
const LW = 22;     // длина спрайта (ед.) — тело ~10 + жгутик
const LH = 9;
const SC = 1.35;   // масштаб спрайта на экране: микробы читаются на телефоне

export function makeSprites() {
  const out = [];
  for (let s = 0; s < 4; s++) {
    const frames = [];
    for (let k = 0; k < PHASES; k++) {
      const cv = document.createElement('canvas');
      cv.width = LW * U;
      cv.height = LH * U;
      const ctx = cv.getContext('2d');
      ctx.scale(U, U);
      const cy = LH / 2;
      const bx = 8;
      // Жгутик: волна, бегущая от заднего конца.
      ctx.beginPath();
      for (let i = 0; i <= 16; i++) {
        const f = i / 16;
        const x = 3 + f * (LW - 4);
        const y = cy + Math.sin(f * 7 - (k / PHASES) * Math.PI * 2) * 1.5 * f;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.lineCap = 'round';
      ctx.lineWidth = 0.7;
      ctx.strokeStyle = rgba(dye(s), 0.7);
      ctx.stroke();
      // Тело: эллипс красителя + светлый ореол + тонкий тёмный контур (фазовый контраст).
      ctx.beginPath();
      ctx.ellipse(bx, cy, 4.6, 2.2, 0, 0, Math.PI * 2);
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.stroke();
      ctx.fillStyle = rgba(dye(s), 0.9);
      ctx.fill();
      ctx.lineWidth = 0.45;
      ctx.strokeStyle = rgba(INK, 0.55);
      ctx.stroke();
      frames.push(cv);
    }
    out.push(frames);
  }
  return out;
}

// Рисует микробы; ctx уже в мировых координатах.
export function drawMicrobes(ctx, st, sprites, inFocusFn) {
  const M = st.microbes;
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  for (let i = 0; i < M.length; i++) {
    const m = M[i];
    if (!inFocusFn(m) && m.s !== 0) continue;
    const frames = sprites[m.s % 4];
    const fr = frames[Math.floor(((m.ph % (Math.PI * 2)) / (Math.PI * 2)) * PHASES) % PHASES];
    const ang = Math.atan2(m.vy, m.vx);
    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.rotate(ang);
    ctx.drawImage(fr, -8 * SC, (-LH / 2) * SC, LW * SC, LH * SC);
    ctx.restore();
  }
  ctx.restore();
}

