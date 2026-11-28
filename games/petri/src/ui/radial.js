// Радиальное меню своей клетки: крупные зоны (≥48 px), тонкие линии, моноширинные цены.
import { app } from '../state.js';
import { CELL, SPECS } from '../core/balance.js';
import { canUpgrade, canSpecialize } from '../core/cells.js';
import { toScreen } from '../render/camera.js';
import { $, esc, h } from './dom.js';

let el = null;
let shownFor = -1;

export function mountRadial(layer) {
  el = document.createElement('div');
  el.className = 'radial hidden';
  layer.appendChild(el);
  el.addEventListener('click', (e) => {
    const it = e.target.closest('[data-item]');
    if (!it) {
      if (e.target.classList.contains('rcenter')) closeRadial();
      return;
    }
    if (it.classList.contains('off')) {
      app.actions.toast(it.dataset.why || 'пока недоступно');
      return;
    }
    const cell = app.st.cells[app.radialCell];
    const item = it.dataset.item;
    if (item === 'grow') app.actions.issue({ type: 'upgrade', s: 0, cell: cell.id });
    else if (item.startsWith('spec:')) app.actions.issue({ type: 'spec', s: 0, cell: cell.id, spec: item.slice(5) });
    closeRadial();
  });
}

export function openRadial(st, cellId) {
  app.radialCell = cellId;
  shownFor = -1;
  el.classList.remove('hidden');
  app.actions.tutorialEvent('radial');
}

export function closeRadial() {
  app.radialCell = null;
  el.classList.add('hidden');
  el.innerHTML = '';
  shownFor = -1;
}

export function isOpen() {
  return app.radialCell !== null;
}

// Пункты: «Рост» на уровнях 1–2; на уровне 3 — три специализации (один раз).
function items(st, c) {
  const out = [];
  if (c.level < 3) {
    const q = canUpgrade(c, 0);
    const cost = CELL.upgradeCost[c.level];
    out.push({ key: 'grow', name: 'Рост', price: String(cost), ok: q.ok, why: q.ok ? '' : `нужно ещё ${q.missing} микробов` });
  } else if (!c.spec) {
    for (const k of ['phago', 'capsule', 'symbiont']) {
      const q = canSpecialize(c, 0);
      out.push({ key: 'spec:' + k, name: SPECS[k].name, price: String(CELL.specCost), ok: q.ok, why: q.ok ? '' : `нужно ещё ${q.missing} микробов` });
    }
  } else {
    out.push({ key: 'max', name: SPECS[c.spec].name, price: 'ОК', ok: false, why: 'специализация уже выбрана', static: true });
  }
  return out;
}

export function renderRadial(st, cam) {
  if (app.radialCell === null) return;
  const c = st.cells[app.radialCell];
  if (!c || c.owner !== 0) {
    closeRadial();
    return;
  }
  const p = toScreen(cam, c.x, c.y);
  const list = items(st, c);
  const key = c.id + ':' + c.level + ':' + (c.spec || '-') + ':' + list.map((x) => x.ok + x.price).join('|');
  if (key !== shownFor) {
    shownFor = key;
    const R = 92;
    const n = list.length;
    let html = `<div class="rcenter mono">${c.level}</div>`;
    list.forEach((it, i) => {
      const a = -Math.PI / 2 + (n === 1 ? 0 : (i - (n - 1) / 2) * (Math.PI * 2 / Math.max(3, n)));
      const x = Math.cos(a) * R;
      const y = Math.sin(a) * R;
      const cls = (it.ok ? '' : ' off') + (it.static ? ' static' : '');
      const pr = it.ok ? it.price : it.static ? 'ОК' : `+${String(it.why).match(/\d+/)?.[0] || ''}`;
      html += `<button class="ri${cls}" data-item="${esc(it.key)}" data-why="${esc(it.why)}" style="transform:translate(${x.toFixed(1)}px,${y.toFixed(1)}px)">
        <span class="rn">${esc(it.name)}</span><span class="mono rp">${it.ok ? esc(it.price) : esc(pr)}</span></button>`;
    });
    el.innerHTML = `<div class="rhead mono">КЛЕТКА · ур. ${c.level}</div>` + html;
  }
  el.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px)`;
}
