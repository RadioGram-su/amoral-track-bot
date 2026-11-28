// График роста популяций для журнала — в духе рисунка из научной статьи.
import { CSS, CSS_TEXT } from '../render/palette.js';
import { STRAIN_NAMES } from '../core/balance.js';

const MONO = '"IBM Plex Mono", ui-monospace, monospace';
const SANS = '"IBM Plex Sans", system-ui, sans-serif';

function niceStep(max, n) {
  const raw = max / n;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}

export function drawChart(canvas, sim, player = 0) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth || 320, h = canvas.clientHeight || 220;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const H = sim.history;
  const n = H.t.length;
  if (n < 2) return;
  const K = H.pop.length;
  // легенда над полем: полные названия штаммов, по два в строке
  ctx.font = `400 14px ${SANS}`;
  ctx.textBaseline = 'middle';
  let lx = 4, ly = 9;
  for (let s = 0; s < K; s++) {
    const label = STRAIN_NAMES[s].toLowerCase() + (s === player ? ' (ты)' : '');
    const iw = 22 + ctx.measureText(label).width + 16;
    if (lx > 4 && lx + iw > w) { lx = 4; ly += 20; }
    ctx.strokeStyle = CSS.strains[s]; ctx.lineWidth = s === player ? 2 : 1.4;
    ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + 16, ly); ctx.stroke();
    ctx.fillStyle = CSS_TEXT[s];
    ctx.fillText(label, lx + 22, ly);
    lx += iw;
  }
  const legendH = ly + 11 + 22;
  const tEnd = Math.max(5, H.t[n - 1]);
  const secs = tEnd < 120;
  let pMax = 10;
  for (const arr of H.pop) for (const v of arr) pMax = Math.max(pMax, v);
  pMax *= 1.08;
  const L = 46, R = 12, T = legendH, Bm = 44;
  const x = (t) => L + (t / tEnd) * (w - L - R);
  const y = (p) => T + (1 - p / pMax) * (h - T - Bm);
  ctx.font = `400 14px ${MONO}`;
  ctx.fillStyle = CSS.ink2;
  ctx.strokeStyle = CSS.ink;
  ctx.lineWidth = 1;
  // подпись оси N
  ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
  ctx.fillText('N, микробов', 4, T - 4);
  // оси
  ctx.beginPath(); ctx.moveTo(L + 0.5, T); ctx.lineTo(L + 0.5, h - Bm + 0.5); ctx.lineTo(w - R, h - Bm + 0.5); ctx.stroke();
  // деления по времени: засечки наружу
  const unit = secs ? 1 : 60;
  const span = tEnd / unit;
  const ts = niceStep(span, 4) * unit;
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  for (let t = 0; t <= tEnd + 0.01; t += ts) {
    const xx = Math.round(x(t)) + 0.5;
    ctx.beginPath(); ctx.moveTo(xx, h - Bm + 0.5); ctx.lineTo(xx, h - Bm + 3.5); ctx.stroke();
    const v = t / unit;
    ctx.fillText(Number.isInteger(v) ? String(v) : v.toFixed(1), xx, h - Bm + 14);
  }
  ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
  ctx.fillText(secs ? 'с' : 'мин', w - R, h - 1);
  // деления по численности
  const ps = niceStep(pMax, 4);
  ctx.textBaseline = 'middle';
  for (let p = 0; p <= pMax; p += ps) {
    const yy = Math.round(y(p)) + 0.5;
    ctx.beginPath(); ctx.moveTo(L - 3, yy); ctx.lineTo(L, yy); ctx.stroke();
    ctx.fillText(String(Math.round(p)), L - 6, yy);
    if (p > 0) { ctx.save(); ctx.strokeStyle = 'rgba(35,32,28,0.08)'; ctx.beginPath(); ctx.moveTo(L + 1, yy); ctx.lineTo(w - R, yy); ctx.stroke(); ctx.restore(); }
  }
  // линии штаммов (игрок — поверх)
  ctx.save();
  ctx.beginPath(); ctx.rect(L + 1, T - 2, w - L - R, h - T - Bm + 2); ctx.clip();
  const order = H.pop.map((_, i) => i).sort((a, b) => (a === player ? 1 : 0) - (b === player ? 1 : 0));
  for (const s of order) {
    const arr = H.pop[s];
    ctx.strokeStyle = CSS.strains[s];
    ctx.lineWidth = s === player ? 1.8 : 1.2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < n; i++) { const xx = x(H.t[i]), yy = y(arr[i]); if (i) ctx.lineTo(xx, yy); else ctx.moveTo(xx, yy); }
    ctx.stroke();
  }
  ctx.restore();
  // отметки захватов: штрихи цвета захватчика под осью времени
  for (const c of H.captures) {
    const xx = Math.round(x(c.t)) + 0.5;
    ctx.strokeStyle = CSS.strains[c.to];
    ctx.lineWidth = c.from >= 0 ? 1.5 : 1;
    ctx.beginPath(); ctx.moveTo(xx, h - Bm + 5); ctx.lineTo(xx, h - Bm + (c.from >= 0 ? 12 : 9)); ctx.stroke();
  }
}
