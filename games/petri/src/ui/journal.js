// Итог матча — запись в лабораторном журнале. График роста популяций по штаммам
// (по dataviz: тонкие линии, прямые подписи — серий ≤ 4, отметки захватов, таблица рядом).
import { app } from '../state.js';
import { DIFFICULTY } from '../core/balance.js';
import { LEVELS } from '../core/campaign.js';
import { dye, INK, INK_SOFT, rgba } from '../render/palette.js';
import * as storage from '../storage.js';
import { esc, ICON } from './dom.js';

const fmt = (s) => {
  const m = Math.floor(s / 60);
  const ss = Math.floor(s % 60);
  return String(m).padStart(2, '0') + ':' + String(ss).padStart(2, '0');
};

export function starsOf(st, meta) {
  const win = !!(st.result && st.result.win);
  if (!win) return 0;
  let n = 1;
  if (meta.par && st.t <= meta.par) n++;
  if (!st.lostStart) n++;
  return n;
}

// Записывает прогресс и возвращает, был ли новый рекорд.
export function recordResult(st, meta) {
  const d = storage.data();
  const stars = starsOf(st, meta);
  let record = false;
  if (meta.kind === 'campaign') {
    const i = meta.level - 1;
    d.campaign.stars[i] = Math.max(d.campaign.stars[i] || 0, stars);
    if (st.result && st.result.win) {
      const prev = d.campaign.best[i];
      if (prev === undefined || st.t < prev) {
        record = prev !== undefined;
        d.campaign.best[i] = Math.round(st.t * 10) / 10;
      }
    }
  } else if (meta.kind === 'quick' && st.result && st.result.win) {
    const key = meta.difficulty;
    const prev = d.quick.best[key];
    if (prev === undefined || st.t < prev) {
      record = prev !== undefined;
      d.quick.best[key] = Math.round(st.t * 10) / 10;
    }
  }
  storage.save();
  return { stars, record };
}

function starRow(n) {
  return `<span class="stars" aria-label="звёзд: ${n} из 3">${[0, 1, 2].map((i) => `<span class="${i < n ? 'on' : ''}">${ICON.star(i < n)}</span>`).join('')}</span>`;
}

export function renderJournal(root, st, meta, actionsHtml) {
  const win = !!(st.result && st.result.win);
  const { stars, record } = recordResult(st, meta);
  const title = meta.kind === 'campaign' ? `Препарат ${meta.level} · ${esc(LEVELS[meta.level - 1].title)}` : `Быстрый бой · ${esc(DIFFICULTY[meta.difficulty].name)}`;
  const byArea = st.result && st.result.reason === 'time';
  const outcome = (win ? 'Победа' : st.result && st.result.winner === null ? 'Ничья' : 'Поражение') + (byArea ? ' по площади' : '');
  const rows = st.strains.map((s, i) => {
    const sent = st.stats.sent[i] || 0;
    const caps = st.stats.captures.filter((c) => c.s === i).length;
    const name = s.human ? 'Вы' : `ИИ ${i}`;
    return `<tr><td><i class="sw" style="background:rgb(${dye(i).join(',')})"></i>${esc(name)}</td><td class="mono">${st.cellCount[i]}</td><td class="mono">${caps}</td><td class="mono">${sent}</td></tr>`;
  });
  root.innerHTML = `
    <div class="sheet journal">
      <div class="kicker mono">ЖУРНАЛ · ЗАПИСЬ № ${(storage.data().journalNo = (storage.data().journalNo || 0) + 1)}</div>
      <h2 class="ttl-m">${title}</h2>
      <div class="jres"><span class="${win ? 'win' : 'lose'}">${outcome}</span><span class="mono">${fmt(st.t)}</span>${starRow(stars)}${record ? '<span class="newrec mono">Новый рекорд!</span>' : ''}</div>
      <canvas id="jChart" class="chart"></canvas>
      <p class="fig">Рис. 1. Динамика популяций: суммарный гарнизон штаммов по времени (мин). Отметки внизу — захваты.</p>
      <table class="jtab mono"><thead><tr><th>штамм</th><th>клеток</th><th>захватов</th><th>выпущено</th></tr></thead><tbody>${rows.join('')}</tbody></table>
      <div class="jbtns">${actionsHtml}</div>
    </div>`;
  drawChart(root.querySelector('#jChart'), st);
  storage.save();
}

// График: одна ось Y (без двойных осей), тонкие линии, прямые подписи, отметки захватов.
function drawChart(canvas, st) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cssW = Math.min(340, canvas.parentElement.clientWidth - 8);
  const cssH = 190;
  canvas.style.width = cssW + 'px';
  canvas.style.height = cssH + 'px';
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const pad = { l: 34, r: 56, t: 10, b: 24 };
  const pw = cssW - pad.l - pad.r;
  const ph = cssH - pad.t - pad.b;
  const hist = st.stats.hist;
  const tMax = Math.max(1, st.t);
  let yMax = 1;
  for (const row of hist) for (const g of row.garrison) yMax = Math.max(yMax, g);
  yMax = Math.ceil(yMax / 50) * 50;
  const X = (t) => pad.l + (t / tMax) * pw;
  const Y = (v) => pad.t + ph - (v / yMax) * ph;
  ctx.clearRect(0, 0, cssW, cssH);
  // Сетка и оси — почти незаметные.
  ctx.font = '11px "IBM Plex Mono", ui-monospace, monospace';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = rgba(INK_SOFT, 1);
  ctx.strokeStyle = rgba(INK, 0.08);
  ctx.lineWidth = 1;
  for (let k = 0; k <= 4; k++) {
    const v = (yMax / 4) * k;
    const y = Y(v);
    ctx.beginPath();
    ctx.moveTo(pad.l, y + 0.5);
    ctx.lineTo(pad.l + pw, y + 0.5);
    ctx.stroke();
    ctx.textAlign = 'right';
    ctx.fillText(String(Math.round(v)), pad.l - 6, y);
  }
  ctx.strokeStyle = rgba(INK, 0.45);
  ctx.beginPath();
  ctx.moveTo(pad.l + 0.5, pad.t);
  ctx.lineTo(pad.l + 0.5, pad.t + ph);
  ctx.lineTo(pad.l + pw, pad.t + ph + 0.5);
  ctx.stroke();
  ctx.textAlign = 'center';
  for (let m = 0; m * 60 <= tMax + 1; m++) {
    const x = X(m * 60);
    ctx.fillStyle = rgba(INK_SOFT, 1);
    ctx.fillText(String(m), x, pad.t + ph + 12);
  }
  // Линии популяций (1.5 px), прямые подписи в конце линии.
  st.strains.forEach((s, i) => {
    const color = dye(i);
    ctx.strokeStyle = rgba(color, 0.95);
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    let last = null;
    hist.forEach((row, k) => {
      const x = X(row.t);
      const y = Y(row.garrison[i] + (row.micro[i] || 0));
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      last = { x, y };
    });
    if (hist.length === 0) last = { x: X(0), y: Y(0) };
    ctx.stroke();
    if (last) {
      ctx.fillStyle = rgba(color, 1);
      ctx.fillRect(last.x + 4, last.y - 3, 6, 6);
      ctx.fillStyle = rgba(INK, 0.9);
      ctx.textAlign = 'left';
      ctx.fillText(s.human ? 'Вы' : `ИИ ${i}`, last.x + 13, last.y);
    }
  });
  // Отметки захватов: треугольники у оси (цвет захватившего).
  for (const c of st.stats.captures) {
    const x = X(c.t);
    ctx.fillStyle = rgba(dye(c.s), 0.9);
    ctx.beginPath();
    ctx.moveTo(x, pad.t + ph - 1);
    ctx.lineTo(x - 4, pad.t + ph - 8);
    ctx.lineTo(x + 4, pad.t + ph - 8);
    ctx.closePath();
    ctx.fill();
  }
}
