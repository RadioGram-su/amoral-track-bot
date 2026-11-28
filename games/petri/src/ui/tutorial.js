// Обучение по месту (препараты 1–3): подсказки у объектов, полупрозрачная «пипетка» показывает свайп.
import { app } from '../state.js';
import { toScreen } from '../render/camera.js';
import { esc } from './dom.js';

const STEPS = {
  1: [
    { id: 'send', text: 'Проведи палец от своей клетки к нейтральной', pip: true },
    { id: 'radial', text: 'Тапни по своей клетке — откроется меню' },
    { id: 'grow', text: 'Выбери «Рост»: клетка вмещает больше микробов' },
    { id: 'share', text: 'Доля отправки: 25, 50, 75 или 100%' },
  ],
  2: [{ id: 'chain', text: 'Проведи через две свои клетки подряд и отпусти на цели' }],
  3: [{ id: 'ability', text: 'Тапни «Питательную каплю», затем свою клетку' }],
};

let root = null;
let step = 0;

export function mountTutorial(layer) {
  root = document.createElement('div');
  root.className = 'tut hidden';
  layer.appendChild(root);
  root.addEventListener('click', (e) => {
    if (e.target.closest('[data-act="skipTut"]')) {
      app.actions.skipTutorial();
    }
  });
}

export function startTutorial(level) {
  const steps = STEPS[level];
  if (!steps) {
    app.tutorial = null;
    root.classList.add('hidden');
    return;
  }
  app.tutorial = { level, steps, i: 0 };
  lastKey = '';
  root.classList.remove('hidden');
  render();
}

export function skipTutorial() {
  lastKey = '';
  app.tutorial = null;
  root.classList.add('hidden');
  root.innerHTML = '';
}

function current() {
  return app.tutorial ? app.tutorial.steps[app.tutorial.i] : null;
}

export function tutorialEvent(id, data) {
  const cur = current();
  if (!cur || cur.id !== id) return;
  if (id === 'chain' && !(data && data.from && data.from.length >= 2)) return;
  app.tutorial.i++;
  if (app.tutorial.i >= app.tutorial.steps.length) {
    skipTutorial();
    app.actions.toast('Так и играется');
    return;
  }
  render();
}

let lastKey = '';
function render() {
  const cur = current();
  if (!cur) return;
  const key = app.tutorial.level + ':' + app.tutorial.i;
  if (key === lastKey) return;
  lastKey = key;
  root.innerHTML = `<div class="tip" id="tipBox"><span class="ttext">${esc(cur.text)}</span>
    <button class="tskip mono" data-act="skipTut">пропустить</button></div>${cur.pip ? '<svg class="pip" id="pip" viewBox="-8 -40 16 54" width="16" height="54" aria-hidden="true"><path d="M0 -36 L0 6" stroke="rgba(35,32,28,.55)" stroke-width="1.2" stroke-linecap="round"/><path d="M-3.5 6 L3.5 6 L0 12z" fill="rgba(35,32,28,.45)"/><path d="M-3 -38 L-3 -34 M3 -38 L3 -34" stroke="rgba(35,32,28,.55)" stroke-width="1.2"/><circle cx="0" cy="-30" r="0" fill="none"/><ellipse cx="0" cy="-42" rx="4" ry="2" fill="none" stroke="rgba(35,32,28,.4)" stroke-width="1"/></svg>' : ''}`;
}

// Позиционирование подсказок у объектов (каждый кадр).
export function updateTutorial(st, cam, t) {
  if (!app.tutorial || !root) return;
  const cur = current();
  if (!cur) return;
  const box = root.querySelector('#tipBox');
  const own = st.cells.filter((c) => c.owner === 0);
  const neutral = st.cells.filter((c) => c.owner < 0);
  let anchor = null;
  if (cur.id === 'send') {
    const a = own.slice().sort((p, q) => q.garrison - p.garrison)[0];
    const b = a ? neutral.slice().sort((p, q) => (p.level - q.level) * 400 + Math.hypot(p.x - a.x, p.y - a.y) - Math.hypot(q.x - a.x, q.y - a.y))[0] : null;
    anchor = a ? toScreen(cam, a.x, a.y) : null;
    if (a && b) {
      const pa = toScreen(cam, a.x, a.y);
      const pb = toScreen(cam, b.x, b.y);
      const ph = (t % 2.6) / 2.6;
      const e = ph < 0.5 ? 2 * ph * ph : 1 - Math.pow(-2 * ph + 2, 2) / 2;
      const pip = root.querySelector('#pip');
      if (pip) {
        const ang = Math.atan2(pb.y - pa.y, pb.x - pa.x) * 180 / Math.PI + 90;
        const x = pa.x + (pb.x - pa.x) * e;
        const y = pa.y + (pb.y - pa.y) * e;
        pip.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${ang.toFixed(1)}deg)`;
        pip.style.opacity = String(Math.sin(ph * Math.PI) * 0.8 + 0.1);
      }
    }
  } else if (cur.id === 'radial' || cur.id === 'grow') {
    const a = own[0];
    if (a) anchor = toScreen(cam, a.x, a.y);
  } else if (cur.id === 'chain') {
    const a = own[0];
    if (a) anchor = toScreen(cam, a.x, a.y);
  }
  if (box) {
    if (anchor) {
      const top = Math.max(70, Math.min(anchor.y - 74, window.innerHeight - 220));
      box.style.transform = `translate(${Math.max(12, Math.min(anchor.x - 110, window.innerWidth - (box.offsetWidth || 250) - 12)).toFixed(0)}px, ${top.toFixed(0)}px)`;
    } else {
      box.style.transform = 'translate(12px, 70px)';
    }
  }
}
