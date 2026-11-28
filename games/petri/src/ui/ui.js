// Интерфейс — DOM поверх canvas. Минимализм лабораторного прибора: тонкие линии, моноширинные цифры.
import { LEVELS } from '../core/campaign.js';
import { ABILITIES, ABILITY_ORDER, CAP, UPGRADE_COST, SPEC_COST, TYPES, DIFFICULTY, CHARACTERS } from '../core/balance.js';
import { loadSave, writeSave, unlockedUpTo } from './storage.js';
import { buildGraphSVG, STRAIN_NAMES } from './journal.js';
import { PAL } from '../render/textures.js';

const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
// отметка прохождения — кольцо, как отметки захватов в журнале (не «звёздочка»)
const STAR = '<svg class="star %c" viewBox="0 0 14 14"><circle cx="7" cy="7" r="4.6"/></svg>';
const stars = (n, of = 3) => Array.from({ length: of }, (_, i) => STAR.replace('%c', i < n ? 'f' : '')).join('');
const SND_SVG = '<svg viewBox="0 0 24 24"><path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z"/><path class="wave" d="M15.2 9.2a4 4 0 0 1 0 5.6M17.8 6.8a7.5 7.5 0 0 1 0 10.4"/><path class="cross" d="M16 9.5l5 5M21 9.5l-5 5"/></svg>';

export class Ui {
  constructor(game) {
    this.g = game;
    this.root = document.getElementById('ui');
    this.save = loadSave();
    this.cur = null;
    this.hudCache = {};
    this._build();
  }

  _build() {
    const R = this.root;
    R.innerHTML = `
    <div class="scale" id="scale"><span>10 мкм</span><div class="bar" id="scalebar"></div><span>40×</span></div>
    <section class="screen" id="s-menu">
      <div class="veil-top"></div><div class="veil-bot"></div>
      <button class="snd hit" id="snd-menu" aria-label="Звук">${SND_SVG}</button>
      <div class="title">
        <div class="cap">Препарат № 0 · живая культура</div>
        <h1>Петри</h1>
        <div class="rule"></div>
        <p class="sub">Колонии под объективом. Выпускай микробов, прокрашивай чужие клетки, расти ткань.</p>
      </div>
      <nav class="nav">
        <button class="tbtn hit" data-act="campaign">Кампания</button>
        <button class="tbtn hit" data-act="quick">Быстрый бой</button>
        <div class="cap meta" id="menu-meta"></div>
      </nav>
    </section>
    <section class="screen" id="s-campaign"><div class="veil-full"></div><div class="sheet">
      <div class="head"><button class="tbtn hit" data-act="menu">← Меню</button><span class="cap">15 препаратов</span></div>
      <h2>Кампания</h2><p class="lead">Каталог препаратов. До трёх отметок за каждый.</p>
      <div class="list" id="clist"></div></div></section>
    <section class="screen" id="s-quick"><div class="veil-full"></div><div class="sheet">
      <div class="head"><button class="tbtn hit" data-act="menu">← Меню</button><span class="cap">быстрый бой</span></div>
      <h2>Свободная чашка</h2><p class="lead">Чашка генерируется по сиду — введи свой.</p>
      <div class="field"><label>Сид</label><input id="q-seed" inputmode="text" autocomplete="off" spellcheck="false" maxlength="14" placeholder="случайный"></div>
      <div class="field"><label>Противники</label><div class="seg" data-k="enemies"><button data-v="1">1</button><button data-v="2">2</button><button data-v="3">3</button></div></div>
      <div class="field"><label>Сложность</label><div class="seg" data-k="difficulty"><button data-v="easy">Лёгкий</button><button data-v="medium">Средний</button><button data-v="hard">Сложный</button></div></div>
      <div class="field"><label>Размер</label><div class="seg" data-k="size"><button data-v="s">S</button><button data-v="m">M</button><button data-v="l">L</button></div></div>
      <div class="field"><label>Туман (расфокус)</label><div class="seg" data-k="fog"><button data-v="0">Нет</button><button data-v="1">Да</button></div></div>
      <div class="foot"><span class="cap" id="q-note"></span><button class="tbtn hit" data-act="quick-go">Начать →</button></div></div></section>
    <section class="screen" id="s-hud">
      <div class="top">
        <button class="ic hit" id="b-pause" aria-label="Пауза"><svg viewBox="0 0 24 24"><path d="M9 6v12M15 6v12"/></svg></button>
        <div class="mid"><span class="cap" id="h-name">Препарат</span><span class="tm" id="h-time">0:00</span></div>
        <div class="right"><button class="tbtn spd hit" id="b-speed" aria-label="Скорость">×1</button><button class="snd hit" id="snd-hud" style="position:static" aria-label="Звук">${SND_SVG}</button></div>
      </div>
      <div class="hint" id="hint"></div>
      <div class="toast" id="toast"></div>
      <div class="bottom">
        <div class="brow"><div class="frac" id="frac"><span class="cap">доля</span><button data-f="25">25</button><button data-f="50">50</button><button data-f="75">75</button><button data-f="100">100</button></div><div class="nut" id="nut"><span class="cap">питание</span><span id="nut-v">0</span><i><b id="nut-b" style="transform:scaleX(0)"></b></i></div></div>
        <div class="abl" id="abl"></div>
      </div>
    </section>
    <div id="radial" style="display:none"></div>
    <div class="tip" id="tip"></div>
    <section class="screen" id="s-pause"><div class="veil-full" style="background:rgba(243,238,229,.86)"></div>
      <div class="center"><div class="cap">пауза</div>
        <button class="tbtn hit" data-act="resume">Продолжить</button><button class="tbtn hit" data-act="restart">Заново</button>
        <button class="tbtn hit" data-act="sound" id="p-sound">Звук: вкл</button><button class="tbtn hit" data-act="menu">В меню</button></div></section>
    <section class="screen" id="s-result"><div class="veil-full" style="background:rgba(243,238,229,.78)"></div><div class="jr" id="jr"></div></section>`;
    this.el = {};
    for (const id of ['menu', 'campaign', 'quick', 'hud', 'pause', 'result']) this.el[id] = $('#s-' + id);
    // действия
    R.addEventListener('click', (e) => {
      const t = e.target.closest('[data-act]');
      if (t) { this.g.audio?.play('ui_tap'); this._act(t.dataset.act, t); return; }
    });
    for (const id of ['snd-menu', 'snd-hud']) $('#' + id).addEventListener('click', () => this.g.toggleSound());
    $('#b-pause').addEventListener('click', () => { this.g.audio?.play('ui_tap'); this.g.pause(); });
    $('#b-speed').addEventListener('click', () => { this.g.audio?.play('ui_tap'); this.g.setSpeed(this.g.speed === 1 ? 2 : 1); });
    $('#frac').addEventListener('click', (e) => { const b = e.target.closest('button[data-f]'); if (b) { this.g.setFraction(+b.dataset.f / 100); this.g.audio?.play('ui_select'); } });
    // быстрый бой
    for (const seg of this.root.querySelectorAll('.seg')) seg.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      this.save.quick[seg.dataset.k] = seg.dataset.k === 'enemies' ? +b.dataset.v : seg.dataset.k === 'fog' ? b.dataset.v === '1' : b.dataset.v;
      this.g.audio?.play('ui_select'); this._quickSync();
    });
    $('#q-seed').addEventListener('input', (e) => { this.save.quick.seed = e.target.value; });
    // способности
    const abl = $('#abl');
    this.ablBtns = {};
    for (const id of ABILITY_ORDER) {
      const a = ABILITIES[id];
      const b = document.createElement('button');
      b.className = 'ab hit'; b.dataset.ab = id;
      const short = { toxin: 'Токсин', antibiotic: 'Антибиотик', nutrient: 'Капля', viscosity: 'Вязкость' }[id];
      b.innerHTML = `<span class="nm">${short}</span><span class="cs">${a.cost}</span><span class="cd"></span>`;
      b.addEventListener('click', () => this.g.abilityTap(id));
      b.style.display = 'none';
      abl.appendChild(b); this.ablBtns[id] = b;
    }
    this._scaleBar();
    window.addEventListener('resize', () => this._scaleBar());
  }

  _scaleBar() {
    const s = this.g.renderer?.s || 0.38;
    const bar = $('#scalebar');
    if (bar) bar.style.width = Math.round(100 * s) + 'px'; // 10 мкм = 100 единиц мира
  }

  _act(act, el) {
    const g = this.g;
    switch (act) {
      case 'campaign': g.showCampaign(); break;
      case 'quick': g.showQuick(); break;
      case 'menu': g.toMenu(); break;
      case 'resume': g.resume(); break;
      case 'restart': g.restart(); break;
      case 'sound': g.toggleSound(); break;
      case 'quick-go': g.startQuickFromUi(); break;
      case 'level': g.startCampaign(+el.dataset.n); break;
      case 'next': g.nextLevel(); break;
    }
  }

  show(name) {
    const on = { menu: ['menu'], campaign: ['campaign'], quick: ['quick'], play: ['hud'], pause: ['hud', 'pause'], result: ['result'] }[name] || [];
    for (const k in this.el) this.el[k].classList.toggle('on', on.includes(k));
    document.body.classList.toggle('menu', name === 'menu');
    this.cur = name;
    if (name === 'campaign') this._campaignList();
    if (name === 'quick') this._quickSync();
    if (name === 'menu') this._menuMeta();
    this._sndSync();
  }

  _menuMeta() {
    const s = this.save;
    const cleared = Object.keys(s.cleared).length;
    const total = Object.values(s.cleared).reduce((a, c) => a + c.stars, 0);
    $('#menu-meta').textContent = cleared ? `изучено ${cleared}/15 · отметок ${total}/45` : 'работает без сети';
  }

  _campaignList() {
    const up = unlockedUpTo();
    const el = $('#clist');
    el.innerHTML = LEVELS.map((L) => {
      const c = this.save.cleared[L.n];
      const lock = L.n > up;
      return `<button class="row hit${lock ? ' lock' : ''}${L.n === up && !c ? ' cur' : ''}" data-act="${lock ? '' : 'level'}" data-n="${L.n}"><span class="n">${String(L.n).padStart(2, '0')}</span>
        <span class="nm">${L.name}<span class="nt">${L.note}${L.fog ? ' · туман' : ''}</span></span>
        <span class="st">${c ? fmt(c.best) + ' ' : ''}${stars(c ? c.stars : 0)}</span></button>`;
    }).join('');
    const cur = el.querySelector(`[data-n="${up}"]`);
    if (cur) setTimeout(() => cur.scrollIntoView({ block: 'center' }), 30);
  }

  _quickSync() {
    const q = this.save.quick;
    for (const seg of this.root.querySelectorAll('.seg')) {
      const k = seg.dataset.k;
      const val = k === 'fog' ? (q.fog ? '1' : '0') : String(q[k]);
      for (const b of seg.children) b.classList.toggle('on', b.dataset.v === val);
    }
    $('#q-seed').value = q.seed;
    $('#q-note').textContent = '';
  }

  _sndSync() {
    const on = this.g.audio ? !this.g.audio.muted : this.save.settings.sound;
    for (const id of ['snd-menu', 'snd-hud']) $('#' + id).classList.toggle('off', !on);
    const ps = $('#p-sound'); if (ps) ps.textContent = 'Звук: ' + (on ? 'вкл' : 'выкл');
  }

  // ——— HUD ———
  setupHud(sim, info) {
    this.hudCache = {};
    $('#h-name').textContent = info.short || info.title;
    const s = sim.strains[sim.human];
    for (const id of ABILITY_ORDER) this.ablBtns[id].style.display = s.abilities.includes(id) ? '' : 'none';
    $('#abl').style.display = s.abilities.length ? '' : 'none';
    $('#nut').style.visibility = s.abilities.length ? 'visible' : 'hidden';
    this.setFracButtons(this.g.fraction);
    this.setSpeedLabel();
    this.setHint(null);
  }
  setFracButtons(f) { for (const b of $('#frac').querySelectorAll('button')) b.classList.toggle('on', +b.dataset.f === Math.round(f * 100)); }
  setSpeedLabel() { $('#b-speed').textContent = '×' + this.g.speed; }
  setHint(text, hl) {
    const h = $('#hint');
    if (text) { if (h.textContent !== text) h.textContent = text; h.classList.add('on'); } else h.classList.remove('on');
    $('#frac').classList.toggle('hl', hl === 'fraction');
    $('#b-speed').classList.toggle('hl', hl === 'speed');
    for (const id in this.ablBtns) this.ablBtns[id].classList.toggle('hl', hl === 'ability' && id === 'toxin');
  }
  toast(text, ms = 1900) {
    const t = $('#toast'); t.textContent = text; t.classList.add('on');
    clearTimeout(this._tt); this._tt = setTimeout(() => t.classList.remove('on'), ms);
  }
  // цена цели при свайпе: «нужно ≈N · шлёшь M»
  showTip(x, y, text) {
    const t = $('#tip'); if (t.textContent !== text) t.textContent = text;
    const w = window.innerWidth;
    t.style.left = Math.max(70, Math.min(w - 70, x)) + 'px'; t.style.top = Math.max(70, y - 34) + 'px';
    t.classList.add('on');
  }
  hideTip() { $('#tip').classList.remove('on'); }

  updateHud(sim) {
    const c = this.hudCache;
    const tm = fmt(sim.t);
    if (c.tm !== tm) { c.tm = tm; $('#h-time').textContent = tm; }
    const s = sim.strains[sim.human];
    const nv = Math.floor(s.nutrient);
    if (c.nv !== nv) { c.nv = nv; $('#nut-v').textContent = nv; $('#nut-b').style.transform = `scaleX(${nv / 100})`; }
    for (const id of s.abilities) {
      const b = this.ablBtns[id], a = ABILITIES[id];
      const cd = s.cd[id];
      const na = cd > 0 || s.nutrient < a.cost;
      const key = id + (na ? 1 : 0) + (this.g.armed === id ? 'a' : '') + Math.round((cd / a.cd) * 40);
      if (c[id] === key) continue;
      c[id] = key;
      b.classList.toggle('na', na);
      b.classList.toggle('armed', this.g.armed === id);
      b.querySelector('.cd').style.cssText = cd > 0 ? `width:${(cd / a.cd) * 100}%` : 'width:0';
      const need = a.cost - Math.floor(s.nutrient);
      b.querySelector('.cs').textContent = cd > 0 ? Math.ceil(cd) + ' с' : (need > 0 ? `ещё ${need}` : a.cost);
    }
  }

  // ——— радиальное меню ———
  showRadial(cell, sx, sy, sr, sim, onPick) {
    const el = $('#radial');
    const hs = sim.human, st = sim.strains[hs];
    const items = [];
    if (cell.up > 0) items.push({ id: null, l1: 'митоз…', l2: '', ok: false });
    else if (cell.level < 3) {
      const cost = UPGRADE_COST[cell.level];
      items.push({ id: 'grow', l1: 'Рост', l2: cell.garrison >= cost ? `−${cost}` : `ещё ${Math.ceil(cost - cell.garrison)}`, ok: cell.garrison >= cost });
    } else if (cell.spec === 0) {
      for (const [id, name] of [['phago', 'Фагоцит'], ['capsule', 'Капсула'], ['symbiont', 'Симбионт']]) {
        items.push({ id, l1: name, l2: cell.garrison >= SPEC_COST ? `−${SPEC_COST}` : `ещё ${Math.ceil(SPEC_COST - cell.garrison)}`, ok: cell.garrison >= SPEC_COST });
      }
    } else items.push({ id: null, l1: ['', 'Фагоцит', 'Капсула', 'Симбионт'][cell.spec], l2: 'уровень 3', ok: false });
    const W = window.innerWidth, H = window.innerHeight;
    const r0 = Math.max(34, sr + 8), r1 = r0 + 50;
    // центр направления — к центру экрана
    const toC = Math.atan2(H / 2 - sy, W / 2 - sx);
    const n = items.length;
    const span = n === 1 ? 118 : 66, gap = 4;
    const total = n * span + (n - 1) * gap;
    const start = (toC * 180) / Math.PI - total / 2;
    const size = (r1 + 70) * 2;
    let cx = sx, cy = sy;
    let svg = `<div class="scrim hit"></div><svg width="${size}" height="${size}" viewBox="${-size / 2} ${-size / 2} ${size} ${size}" style="left:${cx - size / 2}px;top:${cy - size / 2}px">`;
    items.forEach((it, i) => {
      const a0 = (start + i * (span + gap)) * Math.PI / 180, a1 = a0 + (span * Math.PI) / 180;
      const p = (r, a) => `${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`;
      const large = span > 180 ? 1 : 0;
      const d = `M${p(r0, a0)} A${r0} ${r0} 0 ${large} 1 ${p(r0, a1)} L${p(r1, a1)} A${r1} ${r1} 0 ${large} 0 ${p(r1, a0)}Z`;
      const am = (a0 + a1) / 2, rm = (r0 + r1) / 2;
      let tx = Math.cos(am) * rm, ty = Math.sin(am) * rm;
      tx = Math.max(38, Math.min(W - 38, sx + tx)) - sx; ty = Math.max(30, Math.min(H - 30, sy + ty)) - sy;
      svg += `<g data-i="${i}" class="zg"><path class="zone${it.ok ? '' : ' off'}" d="${d}"/><text class="l1" x="${tx.toFixed(1)}" y="${(ty - 2).toFixed(1)}" text-anchor="middle">${it.l1}</text><text class="l2" x="${tx.toFixed(1)}" y="${(ty + 14).toFixed(1)}" text-anchor="middle">${it.l2}</text></g>`;
    });
    const info = `${TYPES[cell.type].name} · ур. ${cell.level}${cell.spec ? ' · ' + ['', 'фагоцит', 'капсула', 'симбионт'][cell.spec] : ''}`;
    const iy = -Math.sin(toC) * (r1 + 20), ix = -Math.cos(toC) * 0;
    // подпись — на стороне зон, чтобы не залезать под HUD
    const ty0 = Math.sin(toC) * (r1 + 22) + (Math.sin(toC) > 0 ? 8 : -2), tx0 = Math.cos(toC) * (r1 + 22) * 0.4;
    svg += `<text class="info" x="${tx0.toFixed(1)}" y="${ty0.toFixed(1)}" text-anchor="middle">${info}</text>`;
    // справка по пунктам: что делает каждый
    const help = cell.up > 0 ? [] : cell.level < 3 ? [`Рост: вместимость ${CAP[cell.level + 1]}, рост +20 %`]
      : cell.spec === 0 ? ['Фагоцит: ловит чужих в радиусе 160', 'Капсула: защита ×2, рост +50 %', 'Симбионт: союзникам +25 % роста'] : [];
    help.forEach((h, i) => { svg += `<text class="help" x="${tx0.toFixed(1)}" y="${(ty0 + (Math.sin(toC) > 0 ? -18 : 18) * (i + 1)).toFixed(1)}" text-anchor="middle">${h}</text>`; });
    svg += '</svg>';
    el.innerHTML = svg; el.style.display = 'block';
    this._radialT = performance.now();
    el.querySelector('.scrim').onclick = () => { if (performance.now() - this._radialT > 380) this.hideRadial(); };
    el.querySelectorAll('.zg').forEach((gEl) => {
      const it = items[+gEl.dataset.i];
      gEl.addEventListener('click', (ev) => { ev.stopPropagation(); if (performance.now() - this._radialT < 380) return; if (it.id && it.ok) { this.hideRadial(); onPick(it.id); } else this.g.audio?.play('deny'); });
    });
    this.radialCell = cell.id;
  }
  hideRadial() { const el = $('#radial'); el.style.display = 'none'; el.innerHTML = ''; this.radialCell = null; this.g.onRadialClosed?.(); }
  radialOpen() { return this.radialCell != null; }

  // ——— итог: запись в лабораторном журнале ———
  showResult(sim, info) {
    const o = sim.over;
    const win = o.result === 'win';
    const jr = $('#jr');
    const hs = sim.human >= 0 ? sim.human : 0;
    const winnerName = STRAIN_NAMES[o.winner] || '—';
    const strains = sim.strains;
    const graph = buildGraphSVG(sim.hist, strains, Math.max(o.time, sim.t));
    const legend = strains.map((s) => `<span><i style="border-color:${PAL.strain[s.id]}"></i>${STRAIN_NAMES[s.id]}${s.id === hs ? ' (ты)' : ''}</span>`).join('');
    const caps = sim.hist.caps.length;
    jr.innerHTML = `
      <div class="hd"><span class="cap">Журнал наблюдений</span><span class="cap">${info.mode === 'campaign' ? '№ ' + String(info.level).padStart(2, '0') : 'сид ' + esc(info.seed ?? '')}</span></div>
      <h3>${win ? 'Культура зафиксирована' : (o.timeout ? 'Время наблюдения вышло' : 'Колония утрачена')}</h3>
      <div class="win">${esc(info.title)}. Победитель — штамм «${winnerName}».</div>
      <dl class="kv"><dt>Время</dt><dd>${fmt(o.time)}</dd><dt>Захватов</dt><dd>${caps}</dd>
        ${info.mode === 'campaign' ? `<dt>Оценка</dt><dd class="stars">${stars(info.stars)}</dd>` : `<dt>Сложность</dt><dd>${DIFFICULTY[info.difficulty]?.name || ''}</dd>`}</dl>
      <figure>${graph}<figcaption>Рис. 1. Рост популяций штаммов во времени; кольца на оси — захваты клеток.</figcaption><div class="leg">${legend}</div></figure>
      <table class="tb"><thead><tr><th>Штамм</th><th>клеток</th><th>захватов</th><th>потерь</th></tr></thead><tbody>${strains.map((s) => `<tr><td><i style="border-color:${PAL.strain[s.id]}"></i>${STRAIN_NAMES[s.id]}</td><td>${s.cellCount}</td><td>${s.captures}</td><td>${s.losses}</td></tr>`).join('')}</tbody></table>
      ${info.hint ? `<p class="win" style="margin:6px 0 0">${esc(info.hint)}</p>` : ''}
      <div class="acts">${win && info.hasNext ? '<button class="tbtn hit" data-act="next">Дальше →</button>' : '<button class="tbtn hit" data-act="restart">Заново</button>'}
        ${win && info.hasNext ? '<button class="tbtn hit" data-act="restart">Заново</button>' : '<button class="tbtn hit" data-act="menu">В меню</button>'}
        ${win && info.hasNext ? '<button class="tbtn hit" data-act="menu">В меню</button>' : ''}</div>`;
    this.show('result');
  }
}
