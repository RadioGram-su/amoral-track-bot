// График роста популяций — оформлен как рисунок из научной статьи (тонкие линии цветов красителей, отметки захватов).
import { PAL } from '../render/textures.js';

export const STRAIN_NAMES = ['метиленовый синий', 'эозин', 'сафранин', 'малахитовый зелёный'];

function nice(max) {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(1, max))));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= max) return m * p;
  return 10 * p;
}
function fmtT(s) { const m = Math.floor(s / 60), r = Math.round(s % 60); return `${m}:${String(r).padStart(2, '0')}`; }

export function buildGraphSVG(hist, strains, endT, W = 320, H = 190) {
  const m = { l: 36, r: 10, t: 12, b: 28 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const T = Math.max(20, endT);
  let maxY = 10;
  for (const s of strains) for (const v of hist.pop[s.id]) if (v > maxY) maxY = v;
  const Y = nice(maxY * 1.05);
  const xs = (t) => m.l + (t / T) * iw;
  const ys = (v) => m.t + ih - (v / Y) * ih;
  const ink = PAL.ink, ink2 = PAL.ink2;
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="График роста популяций">`;
  // сетка и оси
  for (let i = 0; i <= 4; i++) {
    const y = m.t + (ih * i) / 4, v = Y * (1 - i / 4);
    svg += `<line x1="${m.l}" y1="${y}" x2="${W - m.r}" y2="${y}" stroke="${ink}" stroke-opacity="${i === 4 ? 0.7 : 0.1}" stroke-width="${i === 4 ? 1 : 0.7}"/>`;
    svg += `<text x="${m.l - 5}" y="${y + 3.5}" text-anchor="end" font-family="IBM Plex Mono, monospace" font-size="10" fill="${ink2}">${Math.round(v)}</text>`;
  }
  svg += `<line x1="${m.l}" y1="${m.t}" x2="${m.l}" y2="${m.t + ih}" stroke="${ink}" stroke-opacity="0.7"/>`;
  const step = T > 400 ? 120 : T > 200 ? 60 : T > 90 ? 30 : 15;
  for (let t = 0; t <= T + 0.1; t += step) {
    const x = xs(t);
    svg += `<line x1="${x}" y1="${m.t + ih}" x2="${x}" y2="${m.t + ih + 4}" stroke="${ink}" stroke-opacity="0.7"/>`;
    svg += `<text x="${x}" y="${m.t + ih + 15}" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="10" fill="${ink2}">${fmtT(t)}</text>`;
  }
  svg += `<text x="${m.l + iw / 2}" y="${H - 2}" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="10" fill="${ink2}">t, мин:с</text>`;
  svg += `<text x="9" y="${m.t + ih / 2}" text-anchor="middle" transform="rotate(-90 9 ${m.t + ih / 2})" font-family="IBM Plex Mono, monospace" font-size="10" fill="${ink2}">N, особей</text>`;
  // линии штаммов
  for (const s of strains) {
    const col = PAL.strain[s.id];
    const ts = hist.t, vs = hist.pop[s.id];
    let d = '';
    for (let i = 0; i < ts.length; i++) d += (i ? 'L' : 'M') + xs(ts[i]).toFixed(1) + ' ' + ys(vs[i]).toFixed(1);
    svg += `<path d="${d}" fill="none" stroke="${col}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/>`;
  }
  // отметки захватов: маленькие кольца на оси времени
  for (const c of hist.caps) {
    if (c.strain < 0) continue;
    const x = xs(Math.min(T, c.t));
    svg += `<circle cx="${x.toFixed(1)}" cy="${m.t + ih - 3}" r="2.2" fill="${PAL.bg0}" stroke="${PAL.strain[c.strain]}" stroke-width="1.1"/>`;
  }
  svg += '</svg>';
  return svg;
}
