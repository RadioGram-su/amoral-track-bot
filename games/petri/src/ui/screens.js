// Экраны меню: титул, главное меню, кампания (15 препаратов), быстрый бой, настройки, пауза.
import { app } from '../state.js';
import { LEVELS, LEVEL_COUNT } from '../core/campaign.js';
import { DIFFICULTY } from '../core/balance.js';
import * as storage from '../storage.js';
import * as audio from '../audio.js';
import { esc, ICON } from './dom.js';

let screenEl = null;
const quickForm = { seed: '', enemies: 1, difficulty: 'medium', fog: false, size: 18 };

export function mountScreens(layer) {
  screenEl = document.createElement('div');
  screenEl.className = 'screen hidden';
  layer.appendChild(screenEl);
  screenEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (b && app.actions[b.dataset.act]) app.actions[b.dataset.act](b.dataset);
  });
  screenEl.addEventListener('input', (e) => {
    if (e.target.id === 'qSeed') quickForm.seed = e.target.value.replace(/[^0-9]/g, '').slice(0, 8);
  });
  const d = storage.data().quick.last;
  Object.assign(quickForm, d, { seed: String(d.seed ?? '1') });
}

export function hideScreen() {
  screenEl.classList.add('hidden');
  screenEl.innerHTML = '';
}

function show(html, cls = '') {
  screenEl.className = 'screen ' + cls;
  screenEl.innerHTML = html;
}

export function showRaw(cls) {
  screenEl.className = 'screen ' + cls;
  screenEl.innerHTML = '';
  return screenEl;
}

export function showTitle() {
  show(`
    <button class="titlehit" data-act="goMenu" aria-label="Начать">
      <div class="kicker mono">ПРЕПАРАТ · ОБЪЕКТИВ 40×</div>
      <h1 class="ttl-big">Петри</h1>
      <p class="sub">стратегия в живой ткани</p>
      <p class="tap mono">Тапни, чтобы начать</p>
    </button>`, 'title');
}

export function showMain() {
  const d = storage.data();
  const passed = d.campaign.stars.filter((s) => s > 0).length;
  const quick = d.quick.best;
  const best = Object.keys(quick).length ? Object.entries(quick).map(([k, v]) => `${DIFFICULTY[k].name} ${fmtT(v)}`).join(' · ') : 'пока нет побед';
  show(`
    <div class="sheet">
      <div class="kicker mono">Петри</div>
      <h2 class="ttl-m">Главное меню</h2>
      <nav class="menu">
        <button class="mbtn" data-act="goCampaign"><span>Кампания</span><span class="mono">${passed}/${LEVEL_COUNT}</span></button>
        <button class="mbtn" data-act="goQuick"><span>Быстрый бой</span><span class="mono">случайная чашка</span></button>
        <button class="mbtn" data-act="goSettings"><span>Настройки</span><span class="mono">звук · вибрация</span></button>
      </nav>
      <p class="rec mono">Лучшие времена побед: ${esc(best)}</p>
    </div>`, 'menu');
}

function fmtT(s) {
  const m = Math.floor(s / 60);
  const ss = Math.floor(s % 60);
  return `${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

function starsHtml(n) {
  return `<span class="stars small">${[0, 1, 2].map((i) => `<span class="${i < n ? 'on' : ''}">${ICON.star(i < n)}</span>`).join('')}</span>`;
}

export function showCampaign() {
  const d = storage.data();
  let cards = '';
  for (let n = 1; n <= LEVEL_COUNT; n++) {
    const stars = d.campaign.stars[n - 1] || 0;
    const locked = n > 1 && !(d.campaign.stars[n - 2] > 0);
    cards += `<button class="prep${locked ? ' locked' : ''}" ${locked ? 'disabled' : `data-act="startCampaign" data-n="${n}"`}>
      <span class="pn mono">${String(n).padStart(2, '0')}</span>
      <span class="pt">${esc(LEVELS[n - 1].title)}</span>
      <span class="pl mono">до ${fmtT(LEVELS[n - 1].par)}</span>
      ${locked ? '<span class="mono pl">закрыт</span>' : starsHtml(stars)}
    </button>`;
  }
  show(`
    <div class="sheet wide">
      <div class="kicker mono">Кампания · 15 препаратов</div>
      <div class="grid">${cards}</div>
      <p class="rec mono">Открой следующий, победив текущий. ★ победа · ★ быстрее порога · ★ без потерь стартовых клеток.</p>
      <button class="btn" data-act="goMenu">назад</button>
    </div>`, 'campaign');
}

const seg = (name, opts, cur) =>
  `<div class="seg">${opts.map(([v, label]) => `<button data-act="qset" data-k="${name}" data-v="${v}" class="${String(cur) === String(v) ? 'on' : ''}">${label}</button>`).join('')}</div>`;

export function showQuick() {
  const best = storage.data().quick.best;
  const rec = best[quickForm.difficulty] !== undefined ? fmtT(best[quickForm.difficulty]) : '—';
  show(`
    <div class="sheet">
      <div class="kicker mono">Быстрый бой</div>
      <h2 class="ttl-m">Случайная чашка</h2>
      <label class="field"><span class="mono lbl">СИД</span>
        <span class="seedrow"><input id="qSeed" class="mono" inputmode="numeric" maxlength="8" value="${esc(quickForm.seed)}"><button class="btn small" data-act="qRandom">случайно</button></span></label>
      <div class="field"><span class="mono lbl">ВРАГОВ</span>${seg('enemies', [[1, '1'], [2, '2'], [3, '3']], quickForm.enemies)}</div>
      <div class="field"><span class="mono lbl">СЛОЖНОСТЬ</span>${seg('difficulty', [['easy', 'Лёгкий'], ['medium', 'Средний'], ['hard', 'Сложный']], quickForm.difficulty)}</div>
      <div class="field"><span class="mono lbl">ТУМАН</span>${seg('fog', [[false, 'выкл'], [true, 'вкл']], quickForm.fog)}</div>
      <div class="field"><span class="mono lbl">РАЗМЕР</span>${seg('size', [[12, 'малая'], [18, 'средняя'], [24, 'большая']], quickForm.size)}</div>
      <p class="rec mono">Лучшее время победы (${esc(DIFFICULTY[quickForm.difficulty].name)}): ${rec}</p>
      <div class="jbtns"><button class="btn primary" data-act="startQuick">Начать</button><button class="btn" data-act="goMenu">назад</button></div>
    </div>`, 'quick');
}

export function quickSet(k, v) {
  if (k === 'enemies' || k === 'size') quickForm[k] = Number(v);
  else if (k === 'fog') quickForm.fog = v === 'true';
  else quickForm[k] = v;
  storage.data().quick.last = { ...quickForm };
  storage.save();
  showQuick();
}

export function quickRandom() {
  quickForm.seed = String(1 + Math.floor(Math.random() * 99999999));
  showQuick();
}

export function quickValues() {
  const seed = (quickForm.seed || '1').replace(/[^0-9]/g, '') || '1';
  return { seed, enemies: quickForm.enemies, difficulty: quickForm.difficulty, fog: quickForm.fog, size: quickForm.size };
}

export function showSettings() {
  const s = storage.data().settings;
  show(`
    <div class="sheet">
      <div class="kicker mono">Настройки</div>
      <h2 class="ttl-m">Звук и отклик</h2>
      <div class="field row2"><span>Звук</span><button class="btn small mono" data-act="toggleSound">${s.sound ? 'вкл' : 'выкл'}</button></div>
      <div class="field row2"><span>Вибрация</span><button class="btn small mono" data-act="toggleHaptics">${s.haptics ? 'вкл' : 'выкл'}</button></div>
      <div class="field row2"><span>Сохранения</span><button class="btn small mono" data-act="resetProgress">сбросить</button></div>
      <p class="rec">Сохраняется в браузере: пройденные препараты, звёзды, лучшие времена.</p>
      <button class="btn" data-act="goMenu">назад</button>
    </div>`, 'settings');
}

export function showPause() {
  show(`
    <div class="sheet">
      <div class="kicker mono">Пауза</div>
      <h2 class="ttl-m">Препарат на столике</h2>
      <nav class="menu">
        <button class="mbtn" data-act="resume"><span>Продолжить</span></button>
        <button class="mbtn" data-act="restart"><span>Заново</span></button>
        <button class="mbtn" data-act="toggleSound"><span>Звук</span><span class="mono">${audio.isOn() ? 'вкл' : 'выкл'}</span></button>
        <button class="mbtn" data-act="toMenu"><span>В меню</span></button>
      </nav>
    </div>`, 'pause');
}

export function setSoundLabels() {
  // Перерисовать текущий экран после переключения звука.
  if (app.mode === 'pause') showPause();
  if (app.mode === 'menu' && screenEl) showSettingsIfOpen();
}
function showSettingsIfOpen() {
  if (screenEl.querySelector('[data-act="toggleSound"]')) showSettings();
}

export function getScreenEl() {
  return screenEl;
}
