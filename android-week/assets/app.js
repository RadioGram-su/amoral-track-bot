(function () {
  'use strict';
  const P = window.PLAN;
  const native = window.Android || null;
  const KEY = 'reboot.v1';
  const DAY = 86400000;
  const MEAL_TIMES = ['08:00', '13:00', '16:00', '19:00'];
  const MEAL_NAMES = ['🍳 Завтрак', '🥗 Обед', '🍏 Перекус', '🐟 Ужин'];

  const START = new Date(P.start[0], P.start[1], P.start[2]);
  const CIG_START = new Date(P.cigQuit[0], P.cigQuit[1], P.cigQuit[2]);

  // ---------- state ----------
  const defaults = {
    checks: {}, water: {}, steps: {}, cigs: {}, diary: {},
    urges: [], relapses: { weed: [], porn: [], cig: [] }, best: {},
    weights: [{ d: '2026-12-05', kg: 97 }],
    settings: {
      remind: true,
      groups: { morning: true, food: true, move: true, zeland: true, evening: true, special: true },
      packPrice: 250, packsPerDay: 1.5, weedPerDay: 300,
    },
  };
  let S;
  try { S = Object.assign({}, defaults, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { S = defaults; }
  S.settings = Object.assign({}, defaults.settings, S.settings);
  S.settings.groups = Object.assign({}, defaults.settings.groups, S.settings.groups);
  S.relapses = Object.assign({ weed: [], porn: [], cig: [] }, S.relapses);
  const save = () => localStorage.setItem(KEY, JSON.stringify(S));

  // ---------- helpers ----------
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const key = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dayIndex = (d) => Math.round((midnight(d) - START) / DAY);
  const dateOf = (i) => new Date(START.getFullYear(), START.getMonth(), START.getDate() + i);
  const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
  const MON = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const human = (d) => d.getDate() + ' ' + MON[d.getMonth()] + ', ' + WD[d.getDay()];
  const plural = (n, a, b, c) => { const m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 10 || h >= 20) ? b : c; };
  const money = (n) => Math.round(n).toLocaleString('ru-RU') + ' ₽';
  const vib = (ms) => { try { native && native.vibrate(ms); } catch (e) {} };

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast.h);
    toast.h = setTimeout(() => t.classList.remove('show'), 2200);
  }

  function confetti() {
    const colors = ['#7c5cff', '#22d3ee', '#34d399', '#fb923c', '#f472b6'];
    for (let i = 0; i < 40; i++) {
      const c = document.createElement('i');
      c.className = 'confetti';
      c.style.left = Math.random() * 100 + 'vw';
      c.style.background = colors[i % colors.length];
      c.style.animationDuration = 1.6 + Math.random() * 1.6 + 's';
      c.style.animationDelay = Math.random() * .4 + 's';
      document.body.appendChild(c);
      setTimeout(() => c.remove(), 3800);
    }
  }

  function ring(pct, size, stroke, inner) {
    const r = (size - stroke) / 2, c = 2 * Math.PI * r;
    return `<svg width="${size}" height="${size}"><defs><linearGradient id="g${size}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7c5cff"/><stop offset="1" stop-color="#22d3ee"/></linearGradient></defs>
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="rgba(255,255,255,.08)" stroke-width="${stroke}" fill="none"/>
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="url(#g${size})" stroke-width="${stroke}" fill="none" stroke-linecap="round"
        stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - Math.min(1, pct))}" style="transition:stroke-dashoffset .6s"/></svg>${inner || ''}`;
  }

  // ---------- plan per date ----------
  function dayPlan(i) {
    if (i < 0) return { prep: true, name: P.prep.title, emoji: '🧰', theme: P.prep.theme, tasks: P.prep.tasks.map((t) => [t[0], t[1]]), steps: 0, meals: null, extra: [] };
    if (i > 6) return { after: true, name: 'Дальше по курсу', emoji: '🛤', theme: 'Держу ритм. Каждый день — новый чистый кадр.', tasks: [['s1', 'Прогулка 60 минут или тренировка А'], ['s2', 'Слайды: 5 минут целевых картинок']], steps: 10000, meals: P.generic.meals, extra: [], zeland: P.zeland[i % P.zeland.length], cigLimit: 0 };
    return P.days[i];
  }
  function allTasks(i) {
    const p = dayPlan(i);
    return p.prep ? p.tasks : p.tasks.concat(P.daily.map((t) => [t[0], t[1]]));
  }
  function progress(i) {
    const k = key(dateOf(i)), list = allTasks(i), ch = S.checks[k] || {};
    const done = list.filter((t) => ch[t[0]]).length;
    return list.length ? done / list.length : 0;
  }

  // ---------- counters ----------
  const HABITS = {
    weed: { ico: '🌿', lbl: 'без травы', accent: '#34d399', start: START },
    porn: { ico: '🧠', lbl: 'без порно', accent: '#7c5cff', start: START },
    cig: { ico: '🫁', lbl: 'без сигарет', accent: '#22d3ee', start: CIG_START },
  };
  function since(h) {
    const r = S.relapses[h] || [];
    const base = HABITS[h].start.getTime();
    return Math.max(base, r.length ? r[r.length - 1] : 0);
  }
  function counterHTML(h) {
    const now = Date.now(), s = since(h), H = HABITS[h];
    let big, small;
    if (now < s) {
      const left = s - now;
      big = Math.floor(left / 3600000) + ' ч';
      small = 'до старта';
    } else {
      const d = now - s, days = Math.floor(d / DAY);
      big = days + ' ' + plural(days, 'день', 'дня', 'дней');
      small = pad(Math.floor(d % DAY / 3600000)) + ':' + pad(Math.floor(d % 3600000 / 60000)) + ':' + pad(Math.floor(d % 60000 / 1000));
    }
    return `<div class="ico">${H.ico}</div><div class="big">${big}</div><div class="small">${small}</div><div class="lbl">${H.lbl}</div>`;
  }
  function tickCounters() {
    for (const h in HABITS) { const el = document.getElementById('c-' + h); if (el) el.innerHTML = counterHTML(h); }
  }

  function savedMoney() {
    const now = Date.now(), st = S.settings;
    const cigDays = Math.max(0, (now - CIG_START) / DAY);
    const weedDays = Math.max(0, (now - START) / DAY);
    return cigDays * st.packsPerDay * st.packPrice + weedDays * st.weedPerDay;
  }

  // ---------- views ----------
  let tab = 'today';
  let timers = [];
  const clearTimers = () => { timers.forEach(clearInterval); timers = []; };

  function render() {
    clearTimers();
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    const v = $('#view');
    v.style.animation = 'none'; void v.offsetWidth; v.style.animation = '';
    v.innerHTML = ({ today: viewToday, week: viewWeek, sos: viewSOS, zeland: viewZeland, more: viewMore })[tab]();
    if (tab === 'today' || tab === 'more') timers.push(setInterval(tab === 'today' ? tickCounters : () => {
      const m = document.getElementById('money'); if (m) m.textContent = money(savedMoney());
    }, 1000));
    if (tab === 'sos') startSOS();
    window.scrollTo(0, 0);
  }

  function viewToday() {
    const now = new Date(), i = dayIndex(now), p = dayPlan(i), k = key(now), ch = S.checks[k] || {};
    const pct = progress(i);
    const title = p.prep ? 'Подготовка' : p.after ? 'День ' + (i + 1) : 'День ' + (i + 1) + ' из 7';
    const quote = P.quotes[((i % P.quotes.length) + P.quotes.length) % P.quotes.length];
    let h = `
      <div class="hero card">
        <div class="ring">${ring(pct, 108, 10, `<div class="val">${Math.round(pct * 100)}%<small>дня</small></div>`)}</div>
        <div>
          <span class="pill">${esc(human(now))}</span>
          <h1>${p.emoji} <span class="grad">${esc(title)}</span></h1>
          <div class="sub">${esc(p.name)} · ${esc(p.theme)}</div>
        </div>
      </div>
      <div class="counters">
        ${Object.keys(HABITS).map((x) => `<button class="counter" id="c-${x}" data-relapse="${x}" style="--accent:${HABITS[x].accent}">${counterHTML(x)}</button>`).join('')}
      </div>
      <div class="quote">«${esc(quote)}»</div>`;

    if (p.zeland) h += `<h2>Практика дня</h2><div class="card zel"><div class="t">🧬 ${esc(p.zeland.t)}</div><p>${esc(p.zeland.x)}</p></div>`;

    const dayTasks = p.prep ? p.tasks : p.tasks;
    h += `<h2>${p.prep ? 'Чек-лист на вечер' : 'Задачи дня'}</h2><div class="card">${dayTasks.map((t) => taskHTML(k, t, ch)).join('')}</div>`;
    if (!p.prep) h += `<h2>Каждый день</h2><div class="card">${P.daily.map((t) => taskHTML(k, t, ch)).join('')}</div>`;

    if (!p.prep) {
      const w = S.water[k] || 0, st = S.steps[k] || 0;
      h += `<h2>Трекеры</h2>
      <div class="card">
        <div class="row between"><b>💧 Вода</b><span class="sub">${w * 250} мл из 3000</span></div>
        <div class="glasses">${Array.from({ length: 12 }, (_, n) => `<button class="glass ${n < w ? 'on' : ''}" data-water="${n + 1}"></button>`).join('')}</div>
      </div>
      <div class="card">
        <div class="row between"><b>👟 Шаги</b><div class="stepper"><button data-steps="-1000">−</button><span class="n">${(st / 1000).toFixed(0)}к</span><button data-steps="1000">+</button></div></div>
        <div class="bar"><i style="width:${Math.min(100, st / p.steps * 100)}%"></i></div>
        <div class="sub" style="margin-top:6px">Цель: ${p.steps.toLocaleString('ru-RU')}</div>
      </div>`;
      if (p.cigLimit !== 0 && p.cigLimit !== undefined) {
        const c = S.cigs[k] || 0, lim = p.cigLimit;
        h += `<div class="card">
          <div class="row between"><b>🚬 Сигарет сегодня</b><div class="stepper"><button data-cig="-1">−</button><span class="n">${c}</span><button data-cig="1">+</button></div></div>
          ${lim ? `<div class="bar"><i style="width:${Math.min(100, c / lim * 100)}%;${c > lim ? 'background:var(--r)' : ''}"></i></div><div class="sub" style="margin-top:6px">Лимит: ${lim}. Перед каждой — 10 минут ожидания.</div>` : '<div class="sub" style="margin-top:6px">Записывай каждую и выжидай 10 минут перед ней.</div>'}
        </div>`;
      }
      h += `<h2>Питание · ~2200 ккал</h2><div class="card">${p.meals.map((m, n) => `<div class="meal"><div class="time">${MEAL_TIMES[n]}</div><div class="m">${esc(m)}</div></div>`).join('')}</div>`;
      if (p.tasks.some((t) => /Тренировка/.test(t[1]))) h += workoutHTML();
      h += `<h2>Дневник</h2><div class="card"><textarea id="diary" rows="4" placeholder="Тяги, победы, какой кадр задаю на завтра…">${esc(S.diary[k] || '')}</textarea></div>`;
    }
    return h;
  }

  function taskHTML(k, t, ch) {
    return `<div class="task ${ch[t[0]] ? 'done' : ''}" data-task="${t[0]}" data-k="${k}"><div class="box"></div><div class="t">${esc(t[1])}</div></div>`;
  }

  function workoutHTML() {
    return `<h2>Тренировка А · 20–25 мин</h2><div class="card">${P.workout.map((w) => `<div class="meal"><div class="m" style="flex:1">${esc(w[0])}</div><div class="time" style="width:auto">${w[1]}</div></div>`).join('')}
      <div class="sub" style="margin-top:8px">Темп — чтобы мог говорить. Задыхаешься — сбавь.</div></div>`;
  }

  function viewWeek() {
    const ti = dayIndex(new Date());
    let h = `<h1>🗓 <span class="grad">Неделя 1</span></h1><div class="sub">5 — 11 декабря · трава и порно с субботы, сигареты с понедельника</div><h2>Дни</h2>`;
    for (let i = 0; i < 7; i++) {
      const p = P.days[i], d = dateOf(i), pct = progress(i);
      h += `<div class="card day ${i === ti ? 'today' : i < ti ? 'past' : ''}" data-day="${i}">
        <div class="num">${p.emoji}</div>
        <div class="info"><b>День ${i + 1} · ${esc(p.name)}</b><span>${esc(human(d))} — ${esc(p.theme)}</span></div>
        <div class="mini">${ring(pct, 44, 5)}</div></div>`;
    }
    const last = S.weights[S.weights.length - 1];
    h += `<h2>Вес</h2><div class="card"><div class="row between"><div class="stat" style="text-align:left"><b>${last.kg} кг</b><span>старт 97 кг · цель 85</span></div>
      <div class="row" style="gap:8px"><input id="kg" type="number" step="0.1" inputmode="decimal" placeholder="кг" style="width:90px"><button class="chip on" id="addkg">Записать</button></div></div>
      <div class="bar"><i style="width:${Math.max(0, Math.min(100, (97 - last.kg) / 12 * 100))}%"></i></div></div>`;
    return h;
  }

  function dayModal(i) {
    const p = P.days[i], k = key(dateOf(i)), ch = S.checks[k] || {};
    openModal(`<h1>${p.emoji} День ${i + 1} · ${esc(p.name)}</h1><div class="sub">${esc(human(dateOf(i)))} · ${esc(p.theme)}</div>
      <h2>Задачи</h2><div class="card">${p.tasks.map((t) => taskHTML(k, t, ch)).join('')}</div>
      <h2>Практика</h2><div class="card zel"><div class="t">🧬 ${esc(p.zeland.t)}</div><p>${esc(p.zeland.x)}</p></div>
      <h2>Питание</h2><div class="card">${p.meals.map((m, n) => `<div class="meal"><div class="time">${MEAL_TIMES[n]}</div><div class="m">${esc(m)}</div></div>`).join('')}</div>
      <h2>Напоминания дня</h2><div class="card">${p.extra.map((e) => `<div class="meal"><div class="time">${pad(e[0])}:${pad(e[1])}</div><div class="m"><b>${esc(e[2])}</b><br><span class="sub">${esc(e[3])}</span></div></div>`).join('')}</div>
      <button class="btn ghost" data-close>Закрыть</button>`);
  }

  // ---------- SOS ----------
  let sosType = 'cig';
  function viewSOS() {
    const wins = S.urges.filter((u) => u.won).length;
    return `<h1>🆘 <span class="grad">Волна тяги</span></h1>
      <div class="sub">Маятник раскачивается. Ты не обязан на нём кататься.</div>
      <h2>Что тянет</h2>
      <div class="chips">${[['cig', '🚬 Сигарета'], ['weed', '🌿 Трава'], ['porn', '🧠 Порно'], ['other', '🌀 Другое']].map((c) => `<button class="chip ${sosType === c[0] ? 'on' : ''}" data-sos="${c[0]}">${c[1]}</button>`).join('')}</div>
      <div class="breath"><div class="orb" id="orb"></div><div class="lbl" id="blbl">Вдох<small>4</small></div></div>
      <div class="timer">Тяга живёт 3–5 минут<b id="sostimer">05:00</b></div>
      <div class="card"><ol class="steps-list">
        <li>«Проснись! Я вижу себя. Я вижу реальность.»</li>
        <li>«Маятник раскачивается. Вижу. Не моё.»</li>
        <li>Дыши с шаром: 4 вдох · 7 задержка · 8 выдох</li>
        <li>Стакан воды → 20 приседаний или выйди на улицу</li>
        <li>Сигарета тянет сильно — жвачка 2 мг</li>
      </ol></div>
      <button class="btn" id="won">💪 Волна прошла — я победил</button>
      <button class="btn ghost" id="slip">Сорвался…</button>
      <div class="grid2" style="margin-top:14px">
        <div class="card stat"><b>${wins}</b><span>побед над тягой</span></div>
        <div class="card stat"><b>${S.urges.length}</b><span>волн замечено</span></div>
      </div>`;
  }

  function startSOS() {
    const phases = [['Вдох', 4, 1], ['Задержка', 7, 1], ['Выдох', 8, .55]];
    let ph = 0, left = phases[0][1], total = 300;
    const orb = $('#orb'), lbl = $('#blbl'), tm = $('#sostimer');
    const apply = () => {
      const p = phases[ph];
      orb.style.transitionDuration = p[1] + 's';
      orb.style.transform = 'scale(' + p[2] + ')';
      lbl.innerHTML = p[0] + '<small>' + left + '</small>';
    };
    setTimeout(apply, 50);
    timers.push(setInterval(() => {
      left--;
      if (left <= 0) { ph = (ph + 1) % 3; left = phases[ph][1]; vib(40); }
      apply();
      if (total > 0) total--;
      tm.textContent = pad(Math.floor(total / 60)) + ':' + pad(total % 60);
      if (total === 0) { tm.textContent = 'Волна спала 🌊'; }
    }, 1000));
  }

  // ---------- Zeland ----------
  function viewZeland() {
    return `<h1>🧬 <span class="grad">Практики</span></h1><div class="sub">Трансерфинг и Тафти — управление вниманием, а не борьба</div>
      <button class="btn" id="braid" style="margin-top:16px">▶ Сессия косички · 3 минуты</button>
      <h2>Шесть инструментов</h2>
      ${P.zeland.map((z) => `<div class="card zel"><div class="t">${z.e} ${esc(z.t)}</div><p>${esc(z.x)}</p></div>`).join('')}
      <h2>Тренировка А</h2>${workoutHTML().replace(/^<h2>.*?<\/h2>/, '')}
      <div class="card"><div class="sub">Зеланд — инструмент для внимания и настроя. Он работает вместе с врачом, сном, едой и движением, а не вместо них.</div></div>`;
  }

  function braidSession() {
    const prompts = [
      'Сядь удобно. Закрой глаза. Три медленных выдоха.',
      'Перенеси внимание в точку чуть выше лопаток. Почувствуй её.',
      'Держи ощущение косички. Не напрягайся — просто держи.',
      'Включи целевой кадр: ты лёгкий, дышишь свободно, поднимаешься по лестнице.',
      'Не «хочу» — «так есть». Ты уже там. Рассмотри детали кадра.',
      'Добавь второй слайд: твой продукт работает, деньги приходят.',
      'Отпусти важность. Кадр задан — реальность подстроится.',
    ];
    let t = 180;
    openModal(`<h1>🧬 Косичка намерения</h1><div class="breath"><div class="orb" id="borb" style="transform:scale(.8)"></div><div class="lbl"><small id="bt">3:00</small></div></div>
      <p id="bp" style="text-align:center;font-size:17px;line-height:1.5;min-height:80px">${prompts[0]}</p><button class="btn ghost" data-close>Завершить</button>`);
    const iv = setInterval(() => {
      t--;
      const bt = document.getElementById('bt');
      if (!bt) { clearInterval(iv); return; }
      bt.textContent = Math.floor(t / 60) + ':' + pad(t % 60);
      document.getElementById('borb').style.transform = 'scale(' + (t % 8 < 4 ? .95 : .75) + ')';
      if (t % 26 === 0) document.getElementById('bp').textContent = prompts[Math.min(prompts.length - 1, Math.floor((180 - t) / 26))];
      if (t <= 0) { clearInterval(iv); vib(300); confetti(); document.getElementById('bp').textContent = 'Готово. Кадр задан. Иди в день.'; }
    }, 1000);
    modalTimer = iv;
  }

  // ---------- More ----------
  function viewMore() {
    const st = S.settings, g = st.groups;
    let status = null;
    try { status = native ? JSON.parse(native.status()) : null; } catch (e) {}
    const groups = [['morning', 'Утро', '07:00 подъём, 07:15 рамка и косичка'], ['food', 'Питание', '08:00 · 13:00 · 16:00 · 19:00'], ['move', 'Движение и вода', '10:30 · 12:00 · 15:00 — встань от ПК'], ['zeland', 'Практики', '11:30 и 16:30 — «Проснись»'], ['evening', 'Вечер', '21:30 дневник · 22:00 экраны · 22:45 отбой'], ['special', 'События дня', 'Уборка, пластырь, анализы, итоги…']];
    const best = (h) => { const cur = Math.max(0, Date.now() - since(h)); const b = Math.max(S.best[h] || 0, cur); return Math.floor(b / DAY); };
    return `<h1>⚙️ <span class="grad">Ещё</span></h1>
      <h2>Сэкономлено</h2><div class="card stat"><b id="money" class="grad" style="font-size:34px">${money(savedMoney())}</b><span>сигареты с пн + трава с сб</span></div>
      <h2>Напоминания</h2><div class="card">
        <div class="set"><div class="t">Все напоминания<small>${native ? (status && !status.notif ? '⚠️ Нет разрешения на уведомления' : status && status.next ? 'Следующее: ' + new Date(status.next).toLocaleString('ru-RU', { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : 'Включены') : 'Работают в Android-приложении'}</small></div><button class="switch ${st.remind ? 'on' : ''}" data-sw="remind"></button></div>
        ${groups.map((x) => `<div class="set"><div class="t">${x[1]}<small>${x[2]}</small></div><button class="switch ${g[x[0]] ? 'on' : ''}" data-grp="${x[0]}"></button></div>`).join('')}
      </div>
      <button class="btn" id="test">🔔 Проверить уведомление</button>
      ${native ? '<button class="btn ghost" id="nset">Настройки уведомлений Android</button>' : ''}
      <h2>Расходы до отказа</h2><div class="card">
        <div class="set"><div class="t">Цена пачки, ₽</div><input type="number" data-num="packPrice" value="${st.packPrice}"></div>
        <div class="set"><div class="t">Пачек в день</div><input type="number" step="0.1" data-num="packsPerDay" value="${st.packsPerDay}"></div>
        <div class="set"><div class="t">Трава, ₽ в день</div><input type="number" data-num="weedPerDay" value="${st.weedPerDay}"></div>
      </div>
      <h2>Рекорды</h2><div class="grid2">${Object.keys(HABITS).map((h) => `<div class="card stat"><b>${best(h)} д</b><span>${HABITS[h].ico} лучший ${HABITS[h].lbl}</span></div>`).join('')}<div class="card stat"><b>${S.urges.filter((u) => u.won).length}</b><span>🌊 побед над тягой</span></div></div>
      <h2>Важно</h2><div class="card"><div class="sub">Одышка, 1,5 пачки и лишний вес — запишись к терапевту на этой неделе. Боль в груди, одышка в покое, обмороки — к врачу сразу.</div></div>
      <button class="btn ghost" id="reset" style="margin-top:20px;color:var(--r)">Сбросить все данные</button>`;
  }

  // ---------- relapse ----------
  function relapseModal(h) {
    const H = HABITS[h];
    if (Date.now() < since(h)) { toast('Отсчёт ещё не начался — старт ' + human(new Date(since(h)))); return; }
    openModal(`<h1>${H.ico} Сорвался?</h1>
      <p style="line-height:1.5">Срыв — это кадр, а не приговор. Не раздувай важность: отметь, посмотри, какой был триггер, и продолжай со следующего часа. Твой лучший результат сохранится.</p>
      <button class="btn red" data-doRelapse="${h}">Отметить срыв и начать заново</button>
      <button class="btn ghost" data-close>Нет, я держусь 💪</button>`);
  }

  // ---------- modal ----------
  let modalTimer = null;
  function openModal(html) {
    const m = $('#modal');
    m.innerHTML = `<div class="sheet">${html}</div>`;
    m.classList.remove('hidden');
  }
  function closeModal() {
    clearInterval(modalTimer);
    $('#modal').classList.add('hidden');
    $('#modal').innerHTML = '';
  }

  // ---------- reminders ----------
  function buildSchedule() {
    const st = S.settings, g = st.groups, out = [];
    if (!st.remind) return out;
    const now = Date.now(), today = midnight(new Date());
    const add = (d, hh, mm, title, text, grp) => {
      if (!g[grp]) return;
      const t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hh, mm).getTime();
      if (t > now) out.push({ t, title, text });
    };
    for (let n = 0; n < 21; n++) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + n), i = dayIndex(d), p = dayPlan(i);
      if (p.prep) {
        add(d, 20, 0, '🧰 Подготовка к старту', 'Выкинь траву и всё для неё, поставь блокировщики, купи продукты и пластырь. Завтра — новый фильм.', 'special');
        add(d, 22, 30, '🌙 Завтра старт', 'Ляг пораньше. Задай кадр: «Завтра я просыпаюсь свободным».', 'evening');
        continue;
      }
      const label = p.after ? 'Новый день' : 'День ' + (i + 1) + ' · ' + p.name;
      add(d, 7, 0, '☀️ ' + label, 'Стакан воды 500 мл. Телефон — потом. ' + p.theme + '.', 'morning');
      add(d, 7, 15, '🧬 Рамка и косичка', (p.zeland ? p.zeland.t + ': ' : '') + 'задай рамку дня и прокрути целевой кадр. 10 минут.', 'morning');
      p.meals.forEach((m, k) => { const [hh, mm] = MEAL_TIMES[k].split(':').map(Number); add(d, hh, mm, MEAL_NAMES[k], m, 'food'); });
      add(d, 10, 30, '🚶 Встань от ПК', 'Пройдись, стакан воды, 15 приседаний, Кегель 15 раз.', 'move');
      add(d, 12, 0, '💧 Вода', 'Сколько стаканов уже? Цель — 12 за день. Отметь в приложении.', 'move');
      add(d, 15, 0, '🚶 Перерыв', 'Встань, разомнись, вода. Шаги: цель ' + p.steps.toLocaleString('ru-RU') + '.', 'move');
      add(d, 11, 30, '👁 Проснись', 'Я вижу себя. Я вижу реальность. Ты в кадре или в кинозале?', 'zeland');
      add(d, 16, 30, '👁 Проснись', 'Маятник раскачивается? Вижу. Не моё.', 'zeland');
      (p.extra || []).forEach((e) => add(d, e[0], e[1], e[2], e[3], 'special'));
      add(d, 21, 30, '📓 Дневник', '5 минут: тяги, победы, кадр на завтра.', 'evening');
      add(d, 22, 0, '📵 Экраны off', 'Телефон на зарядку не у кровати. Свет приглушить.', 'evening');
      add(d, 22, 45, '🌙 Отбой', 'Перед сном — косичка: целевой кадр как уже свершившийся.', 'evening');
    }
    return out.sort((a, b) => a.t - b.t);
  }
  function syncReminders() {
    if (!native) return;
    try { native.schedule(JSON.stringify(buildSchedule())); } catch (e) {}
  }

  // ---------- events ----------
  document.addEventListener('click', (e) => {
    const t = e.target.closest('button, .task, .day, [data-close]');
    if (!t) { if (e.target.id === 'modal') closeModal(); return; }
    const d = t.dataset;
    if (d.tab) {
      if (d.tab === 'sos') { sosType = 'cig'; S.urges.push({ t: Date.now(), type: sosType, won: false }); save(); }
      tab = d.tab; render(); return;
    }
    if (t.classList.contains('task')) {
      const ch = S.checks[d.k] = S.checks[d.k] || {};
      ch[d.task] = !ch[d.task];
      save(); vib(20);
      t.classList.toggle('done', ch[d.task]);
      if (ch[d.task]) {
        const i = dayIndex(new Date(d.k.replace(/-/g, '/')));
        if (progress(i) >= 1) { confetti(); toast('День закрыт на 100%. Мощно! 🔥'); }
      }
      if (tab === 'today' && t.closest('.sheet') === null) {
        const pct = progress(dayIndex(new Date()));
        const r = $('.hero .ring'); if (r) r.innerHTML = ring(pct, 108, 10, `<div class="val">${Math.round(pct * 100)}%<small>дня</small></div>`);
      }
      return;
    }
    if (t.classList.contains('day')) { dayModal(+d.day); return; }
    if ('close' in d) { closeModal(); if (tab !== 'sos') render(); return; }
    if (d.water) {
      const k = key(new Date()), n = +d.water;
      S.water[k] = (S.water[k] || 0) === n ? n - 1 : n; save(); vib(15);
      if (S.water[k] === 12) toast('3 литра! 💧');
      render(); return;
    }
    if (d.steps) { const k = key(new Date()); S.steps[k] = Math.max(0, (S.steps[k] || 0) + +d.steps); save(); render(); return; }
    if (d.cig) { const k = key(new Date()); S.cigs[k] = Math.max(0, (S.cigs[k] || 0) + +d.cig); save(); render(); return; }
    if (d.relapse) { relapseModal(d.relapse); return; }
    if (d.dorelapse) {
      const h = d.dorelapse, cur = Date.now() - since(h);
      S.best[h] = Math.max(S.best[h] || 0, cur);
      S.relapses[h].push(Date.now()); save(); closeModal(); tab = 'today'; render();
      toast('Отмечено. Новый кадр начинается сейчас.'); return;
    }
    if (d.sos) { sosType = d.sos; S.urges.length && (S.urges[S.urges.length - 1].type = sosType); save(); document.querySelectorAll('[data-sos]').forEach((b) => b.classList.toggle('on', b.dataset.sos === sosType)); return; }
    if (t.id === 'won') {
      const u = S.urges[S.urges.length - 1]; if (u) u.won = true; save();
      confetti(); vib(200); toast('Маятник погас. Ты сильнее волны 🌊'); tab = 'today'; setTimeout(render, 900); return;
    }
    if (t.id === 'slip') { relapseModal(sosType === 'other' ? 'cig' : sosType); return; }
    if (t.id === 'braid') { braidSession(); return; }
    if (d.sw) { S.settings.remind = !S.settings.remind; save(); syncReminders(); render(); return; }
    if (d.grp) { S.settings.groups[d.grp] = !S.settings.groups[d.grp]; save(); syncReminders(); render(); return; }
    if (t.id === 'test') {
      if (native) { native.testNotify('🔔 Перезагрузка', 'Напоминания работают. Маятник раскачивается? Вижу. Не моё.'); toast('Отправлено — проверь шторку'); }
      else toast('Уведомления работают в Android-приложении');
      return;
    }
    if (t.id === 'nset') { native.openSettings(); return; }
    if (t.id === 'addkg') {
      const v = parseFloat($('#kg').value.replace(',', '.'));
      if (v > 40 && v < 250) { S.weights.push({ d: key(new Date()), kg: v }); save(); toast('Записано: ' + v + ' кг'); render(); }
      return;
    }
    if (t.id === 'reset') {
      openModal(`<h1>Сбросить всё?</h1><p class="sub">Отметки, вода, дневник, срывы, вес — всё удалится.</p><button class="btn red" id="reset2">Да, сбросить</button><button class="btn ghost" data-close>Отмена</button>`);
      return;
    }
    if (t.id === 'reset2') { localStorage.removeItem(KEY); location.reload(); }
  });

  document.addEventListener('input', (e) => {
    if (e.target.id === 'diary') { S.diary[key(new Date())] = e.target.value; save(); }
    if (e.target.dataset.num) { const v = parseFloat(e.target.value); if (!isNaN(v)) { S.settings[e.target.dataset.num] = v; save(); } }
  });

  window.handleBack = function () {
    if (!$('#modal').classList.contains('hidden')) { closeModal(); return true; }
    if (tab !== 'today') { tab = 'today'; render(); return true; }
    return false;
  };

  // re-render when the app returns after midnight or from background
  let lastKey = key(new Date());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      syncReminders();
      if (key(new Date()) !== lastKey) { lastKey = key(new Date()); render(); }
    }
  });

  render();
  syncReminders();
})();
