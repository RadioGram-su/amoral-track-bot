// Ввод: свайп от своей клетки (цепь через свои клетки) к цели, тап по своей клетке — меню,
// выбор цели способности. Радиус захвата касания ≥ 40 px CSS. Pointer Events.
import { app } from '../state.js';
import { toWorld } from '../render/camera.js';
import { command } from '../core/match.js';
import { ABILITIES } from '../core/balance.js';
import * as audio from '../audio.js';
import { openRadial, closeRadial, isOpen } from './radial.js';
import { toast } from './hud.js';

const HIT_PX = 40;

// Ближайшая клетка, в радиусе (мах(радиус мембраны, 40 px)).
export function pickCell(st, cam, wx, wy) {
  const hit = HIT_PX / cam.s;
  let best = null;
  let bd = Infinity;
  for (const c of st.cells) {
    const d = Math.hypot(c.x - wx, c.y - wy);
    const r = Math.max(hit, (c.level === 1 ? 36 : c.level === 2 ? 40 : 44) * 1.05);
    if (d <= r && d < bd) {
      bd = d;
      best = c.id;
    }
  }
  return best;
}

export function attachInput(canvas, cam) {
  let g = null;
  const local = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  canvas.addEventListener('pointerdown', (e) => {
    if (app.mode !== 'game' || !app.st || g) return;
    audio.ensure();
    const st = app.st;
    const p = local(e);
    const w = toWorld(cam, p.x, p.y);
    if (app.ability) {
      useAbility(st, w);
      return;
    }
    if (isOpen()) closeRadial();
    const id = pickCell(st, cam, w.x, w.y);
    g = { pid: e.pointerId, sx: p.x, sy: p.y, moved: false, startId: null, chain: [] };
    if (id !== null && st.cells[id].owner === 0) {
      g.startId = id;
      g.chain = [id];
      app.selected = [id];
    }
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch (err) {
      // Захват не поддержан — ввод работает и без него.
    }
    e.preventDefault();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!g || e.pointerId !== g.pid || !app.st) return;
    const p = local(e);
    const w = toWorld(cam, p.x, p.y);
    if (Math.hypot(p.x - g.sx, p.y - g.sy) > 10) g.moved = true;
    app.preview = w;
    if (g.moved && g.startId !== null) {
      const id = pickCell(app.st, cam, w.x, w.y);
      if (id !== null && app.st.cells[id].owner === 0 && !g.chain.includes(id)) {
        g.chain.push(id);
        app.selected = g.chain.slice();
        audio.play('tap');
      }
    }
  });

  const finish = (e) => {
    if (!g || e.pointerId !== g.pid) return;
    const st = app.st;
    const p = local(e);
    const w = toWorld(cam, p.x, p.y);
    if (st && app.mode === 'game') {
      if (!g.moved && g.startId !== null) {
        openRadial(st, g.startId);
        audio.play('tap');
        app.actions.buzz(10);
      } else if (g.moved && g.chain.length > 0) {
        const target = pickCell(st, cam, w.x, w.y);
        if (target === null) {
          toast('Отпусти палец на клетке');
        } else {
          const from = g.chain.filter((id) => id !== target);
          if (from.length === 0) {
            toast('Нужна другая клетка');
          } else {
            const v = command(st, { type: 'send', s: 0, from, to: target, share: app.share });
            if (!v.ok) {
              toast(v.reason);
            } else {
              audio.play('send');
              app.actions.buzz(8);
              app.actions.tutorialEvent('send', { from, to: target });
              if (from.length >= 2) app.actions.tutorialEvent('chain', { from });
            }
          }
        }
      }
    }
    app.selected = [];
    app.preview = null;
    g = null;
  };
  canvas.addEventListener('pointerup', finish);
  canvas.addEventListener('pointercancel', (e) => {
    if (g && e.pointerId === g.pid) {
      app.selected = [];
      app.preview = null;
      g = null;
    }
  });
}

// Способность с выбором цели.
function useAbility(st, w) {
  const id = app.ability;
  let target;
  if (id === 'antibiotic') {
    target = { x: w.x, y: w.y };
  } else {
    target = pickCell(st, app.cam, w.x, w.y);
    if (target === null) {
      toast('Выбери клетку');
      return;
    }
  }
  const v = command(st, { type: 'ability', s: 0, id, target });
  if (!v.ok) {
    toast(v.reason);
    return;
  }
  app.ability = null;
  app.hints = [];
  audio.play('ability');
  app.actions.buzz(15);
  app.actions.tutorialEvent('ability', { id });
}

export function pickAbility(st, id) {
  if (app.ability === id) {
    app.ability = null;
    app.hints = [];
    return;
  }
  const me = st.strains[0];
  const d = ABILITIES[id];
  if (me.nutrition < d.cost) {
    toast(`не хватает питания: нужно ещё ${Math.ceil(d.cost - me.nutrition)}`);
    return;
  }
  if ((me.cd[id] ?? -1) > st.t) {
    toast(`перезарядка ${Math.ceil(me.cd[id] - st.t)} с`);
    return;
  }
  if (id === 'viscosity') {
    const v = command(st, { type: 'ability', s: 0, id, target: null });
    if (v.ok) {
      audio.play('viscosity');
      app.actions.tutorialEvent('ability', { id });
    } else toast(v.reason);
    return;
  }
  app.ability = id;
  app.hints = st.cells.filter((c) => (id === 'toxin' ? c.owner >= 0 && c.owner !== 0 : id === 'nutrient' ? c.owner === 0 : false)).map((c) => c.id);
  toast(id === 'antibiotic' ? 'Тапни точку на чашке' : 'Выбери цель');
}
