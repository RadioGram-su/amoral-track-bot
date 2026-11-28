// HUD: верхняя линейка (препарат, время, скорость, звук, пауза), счётчики штаммов,
// доля отправки, питание, способности, масштаб «10 мкм», объектив «40×», тост.
import { app } from '../state.js';
import { ABILITIES } from '../core/balance.js';
import { dye } from '../render/palette.js';
import { esc, ICON } from './dom.js';
import * as audio from '../audio.js';

let root = null;
let built = null;
let toastTimer = 0;

// Короткие имена для панели (полные — в подсказках и журнале).
const SHORT = { nutrient: 'Капля', toxin: 'Токсин', antibiotic: 'Антибиот.', viscosity: 'Вязкость' };

export function mountHud(layer) {
  root = document.createElement('div');
  root.id = 'hud';
  root.className = 'hud hidden';
  layer.appendChild(root);
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-share]');
    if (b) {
      app.share = Number(b.dataset.share);
      app.actions.tutorialEvent('share');
      syncShare();
      return;
    }
    const ab = e.target.closest('[data-ability]');
    if (ab) {
      app.actions.pickAbility(ab.dataset.ability);
      return;
    }
    const act = e.target.closest('[data-act]');
    if (act) app.actions[act.dataset.act]();
  });
}

export function showHud(st, title) {
  built = null;
  root.classList.remove('hidden');
  root.innerHTML = `
    <div class="top">
      <div class="ttl">${esc(title)}</div>
      <div class="clock mono" id="hClock">00:00</div>
      <div class="tbtns">
        <button class="ibtn mono small" data-act="speed" id="hSpeed" aria-label="Скорость">×1</button>
        <button class="ibtn" data-act="sound" id="hSound" aria-label="Звук">${audio.isOn() ? ICON.soundOn : ICON.soundOff}</button>
        <button class="ibtn" data-act="pause" aria-label="Пауза">${ICON.pause}</button>
      </div>
    </div>
    <div class="strains mono" id="hStrains"></div>
    <div class="objective mono">40×</div>
    <div class="scale"><i></i><span class="mono">10 мкм</span></div>
    <div class="toast" id="hToast"></div>
    <div class="bottom">
      <div class="row">
        <span class="lbl mono">ДОЛЯ</span>
        <div class="share" id="hShare">
          ${[0.25, 0.5, 0.75, 1].map((v) => `<button data-share="${v}" class="mono">${Math.round(v * 100)}</button>`).join('')}
        </div>
      </div>
      <div class="row nutr">
        <span class="lbl mono">ПИТАНИЕ</span>
        <span class="mono val" id="hNutr">0/100</span>
        <div class="bar"><i id="hNutrBar"></i></div>
      </div>
      <div class="abil" id="hAbil"></div>
    </div>`;
  const abil = root.querySelector('#hAbil');
  for (const id of st.abilitiesAvailable) {
    const d = ABILITIES[id];
    const b = document.createElement('button');
    b.className = 'ab';
    b.dataset.ability = id;
    b.innerHTML = `<span class="an">${esc(SHORT[id] || d.name)}</span><span class="mono ac">${d.cost}</span><i class="cd"></i>`;
    abil.appendChild(b);
  }
  if (st.abilitiesAvailable.length === 0) abil.innerHTML = '<span class="mono hint">способности откроются по кампании</span>';
  syncShare();
  built = { st };
}

export function hideHud() {
  if (root) root.classList.add('hidden');
}

function syncShare() {
  const el = root && root.querySelector('#hShare');
  if (!el) return;
  for (const b of el.querySelectorAll('button')) {
    b.classList.toggle('on', Number(b.dataset.share) === app.share);
  }
}

export function setSpeedLabel() {
  const b = root && root.querySelector('#hSpeed');
  if (b) b.textContent = app.speed === 2 ? '×2' : '×1';
}

export function setSoundIcon() {
  const b = root && root.querySelector('#hSound');
  if (b) b.innerHTML = audio.isOn() ? ICON.soundOn : ICON.soundOff;
}

export function toast(msg) {
  const el = root && root.querySelector('#hToast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 1900);
}

const fmt = (s) => {
  const m = Math.floor(s / 60);
  const ss = Math.floor(s % 60);
  return String(m).padStart(2, '0') + ':' + String(ss).padStart(2, '0');
};

let frameTick = 0;
export function updateHud(st) {
  if (!root || !built) return;
  frameTick++;
  if (frameTick % 6 !== 0) return;
  const clock = root.querySelector('#hClock');
  clock.textContent = fmt(st.t);
  const cnt = st.cellCount;
  const strainsEl = root.querySelector('#hStrains');
  let html = '';
  st.strains.forEach((s, i) => {
    const name = s.human ? 'Вы' : 'ИИ ' + i;
    html += `<span class="sc${st.eliminated[i] ? ' out' : ''}"><i style="background:rgb(${dye(i).join(',')})"></i>${esc(name)} · <b>${cnt[i]}</b></span>`;
  });
  if (strainsEl.dataset.k !== html) {
    strainsEl.innerHTML = html;
    strainsEl.dataset.k = html;
  }
  const me = st.strains[0];
  const nut = root.querySelector('#hNutr');
  nut.textContent = `${Math.floor(me.nutrition)}/100`;
  root.querySelector('#hNutrBar').style.transform = `scaleX(${me.nutrition / 100})`;
  for (const b of root.querySelectorAll('.ab')) {
    const id = b.dataset.ability;
    const d = ABILITIES[id];
    const left = Math.max(0, (me.cd[id] ?? 0) - st.t);
    b.querySelector('.cd').style.transform = `scaleX(${left > 0 ? Math.min(1, left / d.cd) : 0})`;
    b.classList.toggle('lack', me.nutrition < d.cost);
    b.classList.toggle('aim', app.ability === id);
  }
}
