// График роста популяций для журнала — в духе рисунка из научной статьи.
import { CSS, CSS_TEXT } from '../render/palette.js';
import { STRAIN_SHORT } from '../core/balance.js';

const MONO = '"IBM Plex Mono", ui-monospace, monospace';

function niceStep(max, n) {
  const raw = max / n;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}

export function drawChart(canvas, sim, player = 0) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth || 320, h = canvas.clientHeight || 200;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const H = sim.history;
  const n = H.t.length;
  if (n < 2) return;
  const tMax = Math.max(60, H.t[n - 1]);
  let pMax = 10;
  for (const arr of H.pop) for (const v of arr) pMax = Math.max(pMax, v);
  const L = 40, R = 10, T = 12, Bm = 32;
  const x = (t) => L + (t / tMax) * (w - L - R);
  const y = (p) => T + (1 - p / (pMax * 1.08)) * (h - T - Bm);
  ctx.font = `400 14px ${MONO}`;
  ctx.fillStyle = CSS.ink2;
  ctx.strokeStyle = CSS.ink;
  ctx.lineWidth = 1;
  // оси
  ctx.beginPath(); ctx.moveTo(L + 0.5, T); ctx.lineTo(L + 0.5, h - Bm + 0.5); ctx.lineTo(w - R, h - Bm + 0.5); ctx.stroke();
  // деления по времени (минуты)
  const ts = tMax > 600 ? 120 : tMax > 300 ? 60 : 30;
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  for (let t = 0; t <= tMax + 0.1; t += ts) {
    const xx = Math.round(x(t)) + 0.5;
    ctx.beginPath(); ctx.moveTo(xx, h - Bm); ctx.lineTo(xx, h - Bm + 4); ctx.stroke();
    ctx.fillText(ts >= 60 ? `${t / 60}` : `${(t / 60).toFixed(1).replace('.0', '')}`, xx, h - Bm + 6);
  }
  ctx.textAlign = 'right';
  ctx.fillText('мин', w - R, h - 15);
  // деления по численности
  const ps = niceStep(pMax, 4);
  ctx.textBaseline = 'middle';
  for (let p = 0; p <= pMax * 1.05; p += ps) {
    const yy = Math.round(y(p)) + 0.5;
    ctx.beginPath(); ctx.moveTo(L - 4, yy); ctx.lineTo(L, yy); ctx.stroke();
    ctx.fillText(String(Math.round(p)), L - 7, yy);
    if (p > 0) { ctx.save(); ctx.strokeStyle = 'rgba(35,32,28,0.08)'; ctx.beginPath(); ctx.moveTo(L + 1, yy); ctx.lineTo(w - R, yy); ctx.stroke(); ctx.restore(); }
  }
  // линии штаммов
  const order = H.pop.map((_, i) => i).sort((a, b) => (a === player ? 1 : 0) - (b === player ? 1 : 0));
  for (const s of order) {
    const arr = H.pop[s];
    ctx.strokeStyle = CSS.strains[s];
    ctx.lineWidth = s === player ? 1.6 : 1.2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < n; i++) { const xx = x(H.t[i]), yy = y(arr[i]); if (i) ctx.lineTo(xx, yy); else ctx.moveTo(xx, yy); }
    ctx.stroke();
  }
  // отметки захватов: штрихи цвета захватчика над осью времени
  for (const c of H.captures) {
    const xx = Math.round(x(c.t)) + 0.5;
    ctx.strokeStyle = CSS.strains[c.to];
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(xx, h - Bm - 1); ctx.lineTo(xx, h - Bm - (c.from >= 0 ? 9 : 5)); ctx.stroke();
  }
  // легенда
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  let lx = L + 8;
  const ly = T + 6;
  for (let s = 0; s < H.pop.length; s++) {
    ctx.strokeStyle = CSS.strains[s]; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + 12, ly); ctx.stroke();
    ctx.fillStyle = CSS_TEXT[s];
    const label = STRAIN_SHORT[s];
    ctx.fillText(label, lx + 16, ly);
    lx += 22 + ctx.measureText(label).width + 10;
  }
}
