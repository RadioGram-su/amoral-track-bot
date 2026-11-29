// Обучение по месту: пипетка-указатель + короткие подсказки, исчезают после выполнения.
import { Spring } from '../render/overlay.js';
import { B } from '../core/balance.js';

export class Tutorial {
  constructor(app, kind) {
    this.app = app;
    this.kind = kind;
    this.steps = kind === 'basics' ? ['swipe', 'captured', 'grow', 'fraction', 'done'] : kind === 'chain' ? ['second', 'chain', 'done'] : ['ability', 'done'];
    this.i = 0;
    this.t = 0;
    this.stepT = 0;
    this.active = true;
    this.el = document.getElementById('hint');
    this.pip = { a: new Spring(0, 90, 16), t: 0, visible: false, path: [{ x: 0, y: 0 }], period: 2.6 };
    app.overlay.pipette = this.pip;
    this.text = '';
  }

  get step() { return this.steps[this.i]; }

  next() {
    this.i++;
    this.stepT = 0;
    this.pip.visible = false;
    this.show('');
    if (this.i >= this.steps.length) this.finish();
  }

  finish() {
    this.active = false;
    this.pip.visible = false;
    this.show('');
    this.app.progress.tutorialDone[this.kind] = true;
    this.app.saveProgress();
    if (this.unlockText) this.app.toast(this.unlockText, 4500);
  }

  skip() { this.i = this.steps.length; this.finish(); }

  // шаги засчитываются по событиям ядра — только то, что действительно произошло
  onSimEvent(e, P) {
    if (!this.active) return;
    const s = this.step;
    // свайп засчитывается по первому захвату, а не по выпуску: игрок видит результат
    if ((s === 'swipe' || s === 'second') && e.type === 'capture' && e.to === P) { this.next(); return; }
    if (s === 'swipe' && e.type === 'send' && e.strain === P) { this.sentT = this.t; return; }
    if (e.strain !== P) return;
    else if (s === 'grow' && e.type === 'upgradeStart') this.next();
    else if (s === 'ability' && e.type === 'ability') this.next();
    else if (s === 'chain' && e.type === 'send') {
      // цепь: две и более клеток выпустили к одной цели в пределах кадра
      const now = this.t;
      if (this.lastSend && this.lastSend.to === e.to && this.lastSend.cell !== e.cell && now - this.lastSend.t < 0.05) this.next();
      this.lastSend = { to: e.to, cell: e.cell, t: now };
    }
  }
  onFraction() { if (this.active && this.step === 'fraction') this.next(); }

  // anchor: { x, y, r } — точка (клетка) рядом с которой показать подсказку, не перекрывая её
  show(text, x, y, r = 0) {
    const el = this.el;
    if (text !== this.text) {
      this.text = text;
      if (!text) { el.classList.remove('on'); return; }
      el.innerHTML = `${text}<br><span class="skip">пропустить обучение</span>`;
      el.querySelector('.skip').addEventListener('pointerdown', (e) => e.stopPropagation());
      el.querySelector('.skip').addEventListener('click', (e) => { e.stopPropagation(); this.skip(); });
      requestAnimationFrame(() => { if (this.text === text) el.classList.add('on'); });
    }
    if (text && x != null) {
      const v = this.app.view;
      const w = el.offsetWidth || 240, h = el.offsetHeight || 80;
      const top = v.oy + 6, bottom = v.cssH - 134 - h;
      const nx = Math.max(12, Math.min(v.cssW - w - 12, x - w / 2));
      // кандидаты: под якорем, над ним, сбоку; плашка никогда не накрывает якорь, из остальных — где меньше клеток рядом
      const sim = this.app.sim, scene = this.app.scene;
      const hitsBox = (bx, by, cx, cy, cr) => {
        const qx = Math.max(bx, Math.min(bx + w, cx)), qy = Math.max(by, Math.min(by + h, cy));
        return Math.hypot(cx - qx, cy - qy) < cr;
      };
      // плашка не накрывает якорь, свои клетки и путь пипетки; из остальных мест — где меньше клеток рядом
      const P = this.app.player;
      const score = (bx, by) => {
        if (r > 0 && hitsBox(bx, by, x, y, r + 8)) return 1e6;
        let n = 0;
        for (const c of sim.cells) {
          const cr = scene.bodies[c.id].R * v.scale;
          if (c.owner === P && hitsBox(bx, by, v.sx(c.x), v.sy(c.y), cr + 10)) n += 1e5;
          else if (hitsBox(bx, by, v.sx(c.x), v.sy(c.y), cr + 40)) n++;
        }
        if (this.pip.visible) for (const q of this.pip.path) if (hitsBox(bx, by, q.x, q.y, 34)) n += 1e5;
        return n;
      };
      const clampY = (yy) => Math.max(top, Math.min(bottom, yy));
      const cands = [
        [nx, clampY(y + r + 22)],
        [nx, clampY(y - r - 22 - h)],
        [Math.max(12, Math.min(v.cssW - w - 12, x + r + 16)), clampY(y - h / 2)],
        [Math.max(12, Math.min(v.cssW - w - 12, x - r - 16 - w)), clampY(y - h / 2)],
      ];
      let best = cands[0], bs = Infinity;
      for (const cnd of cands) { const sc = score(cnd[0], cnd[1]); if (sc < bs) { bs = sc; best = cnd; } }
      const [hx, ny] = best;
      el.style.left = `${hx}px`; el.style.top = `${ny}px`;
    }
  }

  // ближайшая нейтральная клетка, которую реально взять отправкой `send` микробов
  cheapTarget(from, send) {
    const sim = this.app.sim;
    let best = null, bd = Infinity, fall = null, fd = Infinity;
    for (const c of sim.cells) {
      if (c.owner !== -1) continue;
      const d = Math.hypot(c.x - from.x, c.y - from.y);
      const need = c.garrison * B.types[c.type].def + 2;
      if (need <= send && d < bd) { bd = d; best = c; }
      const score = need * 40 + d;
      if (score < fd) { fd = score; fall = c; }
    }
    return best || fall;
  }

  update(dt) {
    if (!this.active) return;
    const app = this.app;
    const sim = app.sim, v = app.view;
    if (!sim || app.screen !== 'game') { this.pip.visible = false; return; }
    this.t += dt; this.stepT += dt;
    const P = app.player;
    const own = sim.cells.filter((c) => c.owner === P);
    const sc = (c) => ({ x: v.sx(c.x), y: v.sy(c.y) });
    const pip = this.pip;
    const anchor = (c) => ({ x: v.sx(c.x), y: v.sy(c.y), r: app.scene.bodies[c.id].R * v.scale + 14 });
    switch (this.step) {
      case 'swipe': {
        if (this.stepT < 1.0 || !own.length) return;
        // выпустил, но захват не случился за 14 с — не держим игрока
        if (this.sentT != null && this.t - this.sentT > 14) { this.next(); return; }
        const a = own.reduce((x, y) => (y.garrison > x.garrison ? y : x));
        const best = this.cheapTarget(a, Math.floor(a.garrison * app.fraction));
        if (!best) { this.next(); return; }
        pip.path = [sc(a), sc(best)]; pip.period = 2.8; pip.visible = this.sentT == null;
        const p = anchor(a);
        this.show(this.sentT == null ? 'Проведи от своей синей клетки к бесцветной — выпустишь туда микробов.' : 'Стайка плывёт. Каждый микроб отнимает 1 от гарнизона цели.', p.x, p.y, p.r);
        break;
      }
      case 'captured': {
        pip.visible = false;
        const c = own[own.length - 1];
        const p = anchor(c);
        this.show('Захвачено! Цифра — микробы в клетке. Ушла в минус — клетка твоя и сама копит микробов.', p.x, p.y, p.r);
        if (this.stepT > 4.5) this.next();
        break;
      }
      case 'second': {
        if (own.length >= 2) { this.next(); return; }
        const a = own.reduce((x, y) => (y.garrison > x.garrison ? y : x), own[0]);
        if (!a) return;
        const best = this.cheapTarget(a, Math.floor(a.garrison * app.fraction));
        if (best && this.stepT > 1) { pip.path = [sc(a), sc(best)]; pip.period = 2.8; pip.visible = true; }
        const p = anchor(a);
        this.show('Сначала захвати вторую клетку — цепь собирают минимум из двух своих.', p.x, p.y, p.r);
        break;
      }
      case 'grow': {
        const c = own.find((x) => x.level < 3 && !x.upgrading && x.garrison >= B.upgradeCost[x.level] + 10);
        if (!c) { pip.visible = false; this.show(''); return; }
        const r = app.overlay.radial;
        if (r && !r.closing) {
          const lay = app.overlay.radialLayout(app);
          const L = lay.find((q) => q.item.kind === 'level');
          if (L) pip.path = [{ x: L.x, y: L.y }];
        } else pip.path = [sc(c)];
        pip.period = 1.6; pip.visible = true;
        const p = anchor(c);
        this.show('Тапни по своей клетке и выбери «Рост»: она станет больше, вместит и накопит больше.', p.x, p.y, r && !r.closing ? p.r + 90 : p.r);
        break;
      }
      case 'fraction': {
        const el = document.querySelector('#fraction button[data-f="0.75"]');
        if (!el) { this.next(); return; }
        const r = el.getBoundingClientRect();
        pip.path = [{ x: r.left + r.width / 2, y: r.top + r.height / 2 }]; pip.period = 1.8; pip.visible = true;
        this.show('Доля — сколько микробов уйдёт за свайп. Обычно хватает 50–75 %: клетке нужен запас.', r.left + 60, r.top - 10, 0);
        break;
      }
      case 'chain': {
        const ready = own.filter((c) => c.garrison >= 6);
        if (ready.length < 2) { pip.visible = false; this.show(''); return; }
        const [a, b] = ready;
        const best = this.cheapTarget(b, Math.floor((a.garrison + b.garrison) * app.fraction)) || this.cheapTarget(b, 999);
        if (!best) return;
        pip.path = [sc(a), sc(b), sc(best)]; pip.period = 3.4; pip.visible = true;
        const p = anchor(b);
        this.show('Проведи пальцем через две свои клетки к цели — выпустят обе.', p.x, p.y, p.r);
        break;
      }
      case 'ability': {
        const ab = sim.abilities[0];
        if (!ab) { this.next(); return; }
        if (!sim.abilityReady(P, ab)) { pip.visible = false; this.show(this.stepT > 3 ? `Питание копится от площади колоний. Токсин стоит ${B.abilities[ab].cost}.` : '', v.cssW / 2, v.cssH - 190); return; }
        const btn = document.querySelector(`#abilities button[data-a="${ab}"]`);
        const foe = sim.cells.find((c) => c.owner >= 0 && c.owner !== P);
        if (!btn || !foe) return;
        const r = btn.getBoundingClientRect();
        pip.path = app.abilityMode ? [sc(foe)] : [{ x: r.left + r.width / 2, y: r.top + r.height / 2 }];
        pip.period = 1.8; pip.visible = true;
        this.show('Токсин: тапни по способности, затем по вражеской клетке — 6 секунд она не растёт и не выпускает микробов.', r.left + r.width / 2 + 40, r.top - 10, 0);
        break;
      }
      case 'done': {
        pip.visible = false;
        const msg = this.kind === 'basics' ? 'Хорошо. Захвати все розовые клетки — тогда препарат твой.' : this.kind === 'chain' ? 'Цепи экономят время — всё прибывает разом.' : 'Способности открываются дальше по кампании.';
        this.show(msg, v.cssW / 2, v.oy + 20);
        if (this.stepT > 3.2) this.next();
        break;
      }
    }
  }
}
