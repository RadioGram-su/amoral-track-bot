// DOM-интерфейс: экраны и HUD. Тексты по-русски, коротко.
import { CAMPAIGN } from '../core/campaign.js';
import { ABILITY_NAMES, ABILITY_ORDER, B, STRAIN_NAMES, PERSONALITY_NAMES, DIFFICULTY_NAMES } from '../core/balance.js';
import { CSS } from '../render/palette.js';
import { drawChart } from './chart.js';
import { generateMap } from '../core/map.js';

export const ICON = {
  pause: '<svg viewBox="0 0 24 24"><path d="M9 6v12M15 6v12"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M8 6l10 6-10 6z"/></svg>',
  soundOn: '<svg viewBox="0 0 24 24"><path d="M4 10h3l5-4v12l-5-4H4z"/><path d="M15.5 9.5a3.5 3.5 0 0 1 0 5M17.8 7.2a6.8 6.8 0 0 1 0 9.6"/></svg>',
  soundOff: '<svg viewBox="0 0 24 24"><path d="M4 10h3l5-4v12l-5-4H4z"/><path d="M16 10l4 4M20 10l-4 4"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M14 6l-6 6 6 6"/></svg>',
  dice: '<svg viewBox="0 0 24 24"><path d="M19 12a7 7 0 1 1-2.05-4.95"/><path d="M19 4v4h-4"/></svg>',
};

const star = (f) => `<svg class="star${f ? ' f' : ''}" viewBox="0 0 24 24"><path d="M12 3.5l2.6 5.6 6.1.7-4.5 4.2 1.2 6-5.4-3-5.4 3 1.2-6L3.3 9.8l6.1-.7z"/></svg>`;
export const stars = (n) => [0, 1, 2].map((i) => star(i < n)).join('');
const $ = (s, r = document) => r.querySelector(s);
const fmtTime = (t) => { const s = Math.max(0, Math.floor(t)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
export { fmtTime };

export function buildDOM(app) {
  const root = $('#app');
  root.insertAdjacentHTML('beforeend', `
  <div id="hud">
    <div class="top">
      <button class="icon" id="btnPause" aria-label="Пауза">${ICON.pause}</button>
      <div class="title"><span class="name" id="hudName"></span><span class="time" id="hudTime">0:00</span></div>
      <button class="icon txt" id="btnSpeed" aria-label="Скорость">×1</button>
      <button class="icon" id="btnSoundHud" aria-label="Звук"></button>
    </div>
    <div id="popbar"></div>
    <div class="bottom">
      <div class="row1">
        <div id="fraction"><span class="lbl">доля</span>${[25, 50, 75, 100].map((p) => `<button data-f="${p / 100}">${p}</button>`).join('')}</div>
        <i class="sep"></i>
        <div id="nutr">питание <b>0</b><span class="bar"><i></i></span></div>
      </div>
      <div id="abilities"></div>
    </div>
  </div>
  <div id="hint"></div>
  <div id="toast"></div>
  <button class="icon corner" id="btnSoundMenu" aria-label="Звук"></button>

  <section class="screen" id="menu">
    <div class="label">
      <div class="caps kicker">препарат · стратегия</div>
      <h1>Петри</h1>
      <div class="rule"></div>
      <p>Живая ткань под объективом. Окрась чашку своим штаммом.</p>
      <div class="meta"><span id="menuStars">★ 0/45</span><span id="menuBest">бой —</span></div>
    </div>
    <div class="menu-actions">
      <button class="btn" id="btnContinue">продолжить <span class="k" id="contK"></span></button>
      <div class="two"><button class="btn" id="btnCampaign">кампания</button><button class="btn" id="btnQuick">быстрый бой</button></div>
      <div class="menu-foot">Свайп от синей клетки к чужой — выпустить микробов. Тап по своей — рост.<br><span class="tap">Тапни по чашке, чтобы начать</span></div>
    </div>
  </section>

  <section class="screen veil" id="campaign">
    <div class="sheet">
      <header><h2>15 препаратов</h2><button class="icon" data-back aria-label="Назад">${ICON.back}</button></header>
      <div class="body" id="lvList"></div>
    </div>
  </section>

  <section class="screen veil" id="quick">
    <div class="sheet">
      <header><h2>Быстрый бой</h2><button class="icon" data-back aria-label="Назад">${ICON.back}</button></header>
      <div class="body form">
        <div class="field"><span>сид чашки</span><div class="seed"><input id="qSeed" class="mono" inputmode="numeric" maxlength="9"><button class="icon" id="qDice" aria-label="Случайный сид">${ICON.dice}</button></div></div>
        <div class="preview"><canvas id="qPrev" width="192" height="344"></canvas><div class="cap" id="qPrevCap">расстановка клеток по сиду: синяя — твоя, цветные — соперники</div></div>
        <div class="field"><span>соперников</span><div class="seg" data-k="enemies"><button data-v="1">1</button><button data-v="2">2</button><button data-v="3">3</button></div></div>
        <div class="field"><span>сложность</span><div class="seg" data-k="difficulty"><button data-v="easy">лёгкий</button><button data-v="medium">средний</button><button data-v="hard">сложный</button></div></div>
        <div class="field"><span>вне фокуса</span><div class="seg" data-k="fog"><button data-v="0">выкл</button><button data-v="1">вкл</button></div></div>
        <div class="field"><span>размер чашки</span><div class="seg" data-k="size"><button data-v="s">малая</button><button data-v="m">средняя</button><button data-v="l">большая</button></div></div>
      </div>
      <footer><button class="btn" id="qStart">начать</button></footer>
    </div>
  </section>

  <section class="screen veil" id="pause">
    <div class="card">
      <div class="caps dim">лампа приглушена</div>
      <h2>Пауза</h2>
      <button class="btn" id="pResume">продолжить</button>
      <button class="btn" id="pRestart">заново</button>
      <button class="btn link" id="pMenu">в меню</button>
      <button class="toggle" id="pSound">звук · вкл</button>
      <div class="resume-hint">или тапни по чашке</div>
    </div>
  </section>

  <section class="screen veil" id="journal">
    <div class="sheet">
      <header><h2>Журнал наблюдений</h2><span class="no" id="jNo"></span></header>
      <div class="body">
        <div class="entry" id="jEntry"></div>
        <div class="notes" id="jNotes"></div>
        <div class="fig"><canvas id="jChart"></canvas><div class="cap" id="jCap"></div></div>
      </div>
      <footer id="jFoot"><button class="btn" id="jNext">дальше</button><button class="btn" id="jRetry">заново</button><button class="btn link" id="jMenu">в меню</button></footer>
    </div>
  </section>`);

  // --- обработчики ---
  const click = (id, fn) => { const el = typeof id === 'string' ? $('#' + id) : id; el.addEventListener('click', (e) => { e.stopPropagation(); app.audio.unlock(); app.audio.ui(); app.haptic(8); fn(e); }); };
  click('btnPause', () => app.pause());
  click('btnSpeed', () => app.setSpeed(app.speed === 1 ? 2 : 1));
  click('btnSoundHud', () => app.toggleSound());
  click('btnSoundMenu', () => app.toggleSound());
  click('btnContinue', () => app.startCampaign(app.nextLevel()));
  click('btnCampaign', () => app.show('campaign'));
  click('btnQuick', () => app.show('quick'));
  document.querySelectorAll('[data-back]').forEach((b) => click(b, () => app.show('menu')));
  click('pResume', () => app.resume());
  click('pRestart', () => app.restart());
  click('pSound', () => app.toggleSound());
  click('pMenu', () => app.toMenu());
  click('jNext', () => app.journalNext());
  click('jRetry', () => app.restart());
  click('jMenu', () => app.toMenu());
  click('qDice', () => { $('#qSeed').value = String(Math.floor(Math.random() * 900000) + 100000); app.quick.seed = parseInt($('#qSeed').value, 10); drawPreview(app); });
  $('#qSeed').addEventListener('input', () => { const v = parseInt($('#qSeed').value, 10); if (v > 0) { app.quick.seed = v; drawPreview(app); } });
  click('qStart', () => {
    const q = app.quick;
    q.seed = parseInt($('#qSeed').value, 10) || 1;
    app.saveSettings();
    app.startQuick({ seed: q.seed, enemies: q.enemies, difficulty: q.difficulty, fog: q.fog, size: q.size });
  });
  document.querySelectorAll('#fraction button').forEach((b) => click(b, () => app.setFraction(parseFloat(b.dataset.f))));
  document.querySelectorAll('#quick .seg').forEach((seg) => {
    seg.querySelectorAll('button').forEach((b) => click(b, () => {
      const k = seg.dataset.k;
      let v = b.dataset.v;
      if (k === 'enemies') v = parseInt(v, 10);
      if (k === 'fog') v = v === '1';
      app.quick[k] = v;
      syncQuick(app);
      drawPreview(app);
    }));
  });
  $('#qSeed').addEventListener('pointerdown', (e) => e.stopPropagation());
  // пауза: тап по вуали продолжает
  $('#pause').addEventListener('click', (e) => { if (!e.target.closest('.card')) app.resume(); });
  // меню: тап по свободному месту — продолжить кампанию
  $('#menu').addEventListener('click', (e) => {
    if (e.target.closest('button') || e.target.closest('.label')) return;
    app.audio.unlock();
    app.startCampaign(app.nextLevel());
  });
  syncSound(app);
}

export function syncSound(app) {
  const ic = app.settings.sound ? ICON.soundOn : ICON.soundOff;
  $('#btnSoundHud').innerHTML = ic;
  $('#btnSoundMenu').innerHTML = ic;
  $('#pSound').textContent = app.settings.sound ? 'звук · вкл' : 'звук · выкл';
}

export function syncQuick(app) {
  const q = app.quick;
  $('#qSeed').value = String(q.seed);
  document.querySelectorAll('#quick .seg').forEach((seg) => {
    const k = seg.dataset.k;
    seg.querySelectorAll('button').forEach((b) => {
      let v = b.dataset.v;
      const cur = k === 'fog' ? (q.fog ? '1' : '0') : String(q[k]);
      b.classList.toggle('on', v === cur);
    });
  });
}

// превью чашки быстрого боя по сиду: та же генерация, что в игре
export function drawPreview(app) {
  const cv = $('#qPrev');
  if (!cv) return;
  const q = app.quick;
  const enemies = Math.max(1, Math.min(3, q.enemies));
  const cells = Math.max(10, Math.min(24, ({ s: 12, m: 17, l: 23 }[q.size] || 17) + (enemies - 1) * 2));
  let map;
  try { map = generateMap({ seed: q.seed >>> 0 || 1, H: 1800, cells, strains: enemies + 1, types: ['normal'] }); } catch (e) { return; }
  const ctx = cv.getContext('2d');
  const W = cv.width, H = cv.height, k = W / 1000;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  for (const c of map.cells) {
    const r = (B.radius[c.level] * k) * 1.15;
    ctx.beginPath(); ctx.arc(c.x * k, c.y * (H / 1800), r, 0, Math.PI * 2);
    if (c.owner >= 0) { ctx.fillStyle = CSS.strains[c.owner]; ctx.globalAlpha = 0.85; ctx.fill(); }
    else { ctx.globalAlpha = 0.9; ctx.lineWidth = 1.2; ctx.strokeStyle = CSS.neutral; ctx.stroke(); }
  }
  ctx.globalAlpha = 1;
  $('#qPrevCap').textContent = `${map.cells.length} клеток, ${enemies} ${enemies === 1 ? 'соперник' : 'соперника'}. Синяя — твоя стартовая клетка.`;
}

export function renderMenu(app) {
  const total = Object.values(app.progress.stars).reduce((a, b) => a + b, 0);
  $('#menuStars').textContent = `★ ${total}/45`;
  const best = app.progress.bestQuick;
  $('#menuBest').textContent = best ? `лучший бой ${fmtTime(best)}` : '';
  const n = app.nextLevel();
  $('#contK').textContent = `№${String(n).padStart(2, '0')}`;
  $('#btnContinue').firstChild.textContent = Object.keys(app.progress.stars).length ? 'продолжить ' : 'начать ';
}

export function renderCampaign(app) {
  const list = $('#lvList');
  list.innerHTML = CAMPAIGN.map((L) => {
    const st = app.progress.stars[L.n] || 0;
    const open = app.unlocked(L.n);
    const best = app.progress.best[L.n];
    return `<button class="lv${open ? '' : ' locked'}" data-n="${L.n}">
      <span class="no">${String(L.n).padStart(2, '0')}</span>
      <span class="t">${L.title}</span>
      <span class="st">${open ? stars(st) : '<span class="lock">ЗАКРЫТ</span>'}</span>
      <span class="d">${L.note}${best ? ` · <span class="mono">${fmtTime(best)}</span>` : ''}</span>
    </button>`;
  }).join('');
  list.querySelectorAll('.lv').forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation();
    const n = parseInt(b.dataset.n, 10);
    app.audio.unlock(); app.audio.ui();
    if (!app.unlocked(n)) { app.toast('сначала пройди предыдущий препарат'); return; }
    app.startCampaign(n);
  }));
}

export function setupHUD(app) {
  const sim = app.sim;
  const box = $('#abilities');
  const abs = ABILITY_ORDER.filter((a) => sim.abilities.includes(a));
  box.innerHTML = abs.map((a) => `<button data-a="${a}"><span class="n">${ABILITY_NAMES[a].replace('Питательная капля', 'Капля')}</span><span class="c">${B.abilities[a].cost}</span><i class="cd"></i></button>`).join('');
  box.querySelectorAll('button').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); app.audio.unlock(); app.armAbility(b.dataset.a); }));
  $('#nutr').style.visibility = abs.length ? 'visible' : 'hidden';
  $('#popbar').innerHTML = sim.strains.map((s, i) => `<i style="background:${CSS.strains[i]};flex-grow:1"></i>`).join('');
  // вне фокуса чужая численность неизвестна — полосу не показываем, чтобы не выдавать скрытое
  $('#popbar').style.visibility = sim.fog ? 'hidden' : 'visible';
  app.hudCache = {};
}

export function updateHUD(app) {
  const sim = app.sim;
  if (!sim) return;
  const c = app.hudCache || (app.hudCache = {});
  const name = app.mode === 'campaign' ? CAMPAIGN[app.level - 1].title : 'Быстрый бой';
  if (c.name !== name) { $('#hudName').textContent = name; c.name = name; }
  const t = `${app.mode === 'campaign' ? `№${app.level}` : `сид ${sim.cfg.seed}`} · ${fmtTime(sim.result ? sim.result.time : sim.time)}`;
  if (c.t !== t) { $('#hudTime').textContent = t; c.t = t; }
  const sp = `×${app.speed}`;
  if (c.sp !== sp) { $('#btnSpeed').textContent = sp; c.sp = sp; }
  const fr = app.fraction;
  if (c.fr !== fr) { document.querySelectorAll('#fraction button').forEach((b) => b.classList.toggle('on', parseFloat(b.dataset.f) === fr)); c.fr = fr; }
  const me = sim.strains[app.player];
  const nut = Math.floor(me.nutrition);
  if (c.nut !== nut) { $('#nutr b').textContent = nut; $('#nutr .bar i').style.width = `${nut}%`; c.nut = nut; }
  // кнопки способностей
  const btns = document.querySelectorAll('#abilities button');
  btns.forEach((b) => {
    const a = b.dataset.a;
    const A = B.abilities[a];
    const ready = sim.abilityReady(app.player, a);
    const key = `${ready}|${app.abilityMode === a}|${Math.ceil(me.cd[a])}`;
    if (b._k !== key) {
      b._k = key;
      b.classList.toggle('off', !ready && app.abilityMode !== a);
      b.classList.toggle('armed', app.abilityMode === a);
      b.querySelector('.c').textContent = me.cd[a] > 0 ? `${Math.ceil(me.cd[a])}\u202Fс` : `${A.cost}`;
    }
    // заливка — сколько осталось: кулдаун или недостающее питание
    const rest = me.cd[a] > 0 ? me.cd[a] / A.cd : (me.nutrition < A.cost ? 1 - me.nutrition / A.cost : 0);
    const w = Math.round(rest * 100);
    if (b._w !== w) { b._w = w; b.querySelector('.cd').style.width = `${w}%`; }
  });
  // полоса численности
  if ((c.popT || 0) <= sim.time - 0.5) {
    c.popT = sim.time;
    const bars = $('#popbar').children;
    sim.strains.forEach((s, i) => { if (bars[i]) bars[i].style.flexGrow = String(Math.max(0.001, sim.population(i))); });
  }
}

export function renderJournal(app, info) {
  const sim = app.sim;
  const r = sim.result;
  const L = app.mode === 'campaign' ? CAMPAIGN[app.level - 1] : null;
  const won = r && r.playerWon;
  const winName = r && r.winner >= 0 ? STRAIN_NAMES[r.winner] : '—';
  $('#jNo').textContent = `ЗАПИСЬ № ${String(app.progress.entries).padStart(4, '0')}`;
  const rows = [];
  rows.push(`<div class="bigrow"><div class="big">${won ? 'Чашка окрашена.' : 'Колония утрачена.'}</div><div class="stamp" id="jStamp">рекорд</div></div>`);
  rows.push(`<div class="row"><span>${L ? `препарат №${L.n}` : 'быстрый бой'}</span><b>${L ? L.title : `сид ${sim.cfg.seed}`}</b></div>`);
  rows.push(`<div class="row"><span>штамм-победитель</span><b><span class="chip" style="background:${r && r.winner >= 0 ? CSS.strains[r.winner] : CSS.ink2}"></span>${winName}</b></div>`);
  rows.push(`<div class="row"><span>время наблюдения</span><b class="mono">${fmtTime(r ? r.time : sim.time)}${info.best ? ` · рекорд ${fmtTime(info.best)}` : ''}</b></div>`);
  if (L) rows.push(`<div class="row"><span>оценка</span><b class="st" style="display:flex;gap:3px">${stars(info.stars)}</b></div>`);
  if (L) rows.push(`<div class="row"><span>условия звёзд</span><b class="dim" style="font-weight:400">победа · быстрее ${fmtTime(L.par)} · без потери стартовой клетки</b></div>`);
  const me = sim.strains[app.player];
  rows.push(`<div class="row"><span>клеток захвачено · потеряно</span><b class="mono">${me.captures} · ${me.lost}</b></div>`);
  rows.push(`<div class="row"><span>микробов выпущено</span><b class="mono">${me.sent}</b></div>`);
  const foes = sim.strains.filter((s) => s.id !== app.player).map((s) => `${STRAIN_NAMES[s.id].toLowerCase()} — ${PERSONALITY_NAMES[s.personality].toLowerCase()}, ${DIFFICULTY_NAMES[s.difficulty].toLowerCase()}`).join('; ');
  rows.push(`<div class="row"><span>соперники</span><b style="font-weight:400;font-size:14px">${foes}</b></div>`);
  $('#jEntry').innerHTML = rows.join('');
  const notes = journalNotes(app);
  $('#jNotes').innerHTML = notes.length ? `<div class="caps dim">наблюдения</div>${notes.map((n) => `<p>${n}</p>`).join('')}` : '';
  $('#jCap').textContent = 'Рис. 1. Численность штаммов (гарнизоны + микробы в среде) во времени. Штрихи под осью — захваты клеток, цвет — захвативший штамм.';
  const next = $('#jNext');
  next.style.display = L && won && L.n < 15 ? '' : 'none';
  const stamp = $('#jStamp');
  stamp.classList.remove('on');
  stamp.textContent = info.newRecord ? 'рекорд' : '';
  stamp.style.display = info.newRecord ? '' : 'none';
  const foot = $('#jFoot');
  foot.classList.add('wait');
  setTimeout(() => foot.classList.remove('wait'), 700);
  requestAnimationFrame(() => {
    drawChart($('#jChart'), sim, app.player);
    if (info.newRecord) setTimeout(() => stamp.classList.add('on'), 450);
  });
}

// 2–3 автоматических вывода: почему так вышло
function journalNotes(app) {
  const sim = app.sim, P = app.player, H = sim.history, out = [];
  const me = sim.strains[P];
  const foes = sim.strains.filter((s) => s.id !== P);
  const name = (s) => STRAIN_NAMES[s].toLowerCase();
  const lostStart = H.captures.find((c) => c.from === P && sim.cells[c.cell].startOwner === P);
  if (lostStart) out.push(`Стартовая клетка потеряна на ${fmtTime(lostStart.t)} — её взял ${name(lostStart.to)}.`);
  const i60 = H.t.findIndex((t) => t >= 60);
  if (i60 > 0) {
    let bestFoe = foes[0];
    for (const f of foes) if (H.cells[f.id][i60] > H.cells[bestFoe.id][i60]) bestFoe = f;
    const mine = H.cells[P][i60], theirs = H.cells[bestFoe.id][i60];
    if (theirs > mine) out.push(`К 1:00 у тебя ${mine} кл., у штамма «${name(bestFoe.id)}» — ${theirs}: он быстрее забрал нейтральные клетки.`);
    else if (mine > theirs) out.push(`К 1:00 у тебя ${mine} кл. против ${theirs} у сильнейшего соперника — быстрая экспансия окупилась.`);
  }
  if (sim.abilities.length && me.nutMaxT > 20) out.push(`Питание ${Math.round(me.nutMaxT)} с стояло на максимуме: способностей применено ${me.abUsed}.`);
  if (me.captures > 0 && out.length < 3) {
    const per = Math.round(me.sent / me.captures);
    const f = foes.reduce((a, b) => (b.captures > a.captures ? b : a));
    if (f.captures > 0) out.push(`На один захват ушло ≈${per} микробов (у штамма «${name(f.id)}» — ≈${Math.round(f.sent / f.captures)}).`);
  }
  return out.slice(0, 3);
}

let toastT = 0;
export function toast(msg, ms = 2600) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.remove('on'), ms);
}
