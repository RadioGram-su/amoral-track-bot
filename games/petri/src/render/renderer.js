// Композитор кадра: фон → поле колоний → мембраны → микробы → эффекты → туман (размытие + маска) → подписи.
import { W, H, GW, GH, FOCUS, CELL } from '../core/balance.js';

const CELL_R = CELL.radius;
import { inFocus } from '../core/fog.js';
import { makeRng, hashSeed } from '../core/rng.js';
import { makeCamera, fitCamera, worldMatrix, toScreen } from './camera.js';
import { buildBackground, buildOverlay, roundRect } from './background.js';
import { makeField, paintField } from './field.js';
import { makeView, bump, stepView, drawCell, drawLinks, setMotionScale } from './cellview.js';
import { makeSprites, drawMicrobes } from './microbesview.js';
import { makeFX, addFX, stepFX, drawFX } from './fx.js';
import { dye, INK, INK_SOFT, rgba } from './palette.js';

const mk = (w, h) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  return c;
};

export function createRenderer(canvas) {
  if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) setMotionScale(0.35);
  const cam = makeCamera();
  const sprites = makeSprites();
  return {
    canvas,
    ctx: canvas.getContext('2d'),
    cam,
    dpr: 1,
    sprites,
    bg: null,
    overlay: null,
    scene: null,
    small: null,
    mask: null,
    maskSmall: null,
    temp: null,
    views: [],
    field: null,
    fx: null,
    seedKey: null,
    fieldDirty: true,
    frameNo: 0,
    bubbles: null,
    haze: null,
    hazePattern: null,
    lowQ: false,
    pendingRings: [],
    dyeWaves: [],
  };
}

export function resizeRenderer(r, cssW, cssH, dpr) {
  r.dpr = dpr;
  fitCamera(r.cam, cssW, cssH);
  r.canvas.width = Math.round(cssW * dpr);
  r.canvas.height = Math.round(cssH * dpr);
  r.bg = mk(r.canvas.width, r.canvas.height);
  buildBackground(r.bg, r.cam, dpr, 1234);
  r.overlay = mk(r.canvas.width, r.canvas.height);
  buildOverlay(r.overlay);
  r.scene = mk(r.canvas.width, r.canvas.height);
  r.small = mk(Math.ceil(r.canvas.width / 7), Math.ceil(r.canvas.height / 7));
  r.mask = mk(r.canvas.width, r.canvas.height);
  r.temp = mk(r.canvas.width, r.canvas.height);
  r.maskSmall = mk(GW, GH);
}

// Новый матч: сброс визуальных объектов.
export function bindMatch(r, st, seedKey) {
  if (r.seedKey === seedKey && r.views.length === st.cells.length) return;
  r.seedKey = seedKey;
  const rng = makeRng((hashSeed(String(seedKey)) ^ (st.cells.length * 7919)) >>> 0);
  r.views = st.cells.map((c) => makeView(c, rng.fork('cell' + c.id)));
  r.field = makeField(hashSeed(String(st.seed)));
  r.fx = makeFX(rng.fork('fx'));
  r.fieldDirty = true;
  r.dyeWaves = [];
  r.pendingRings = [];
  r.bubbles = [0, 1, 2, 3].map((i) => ({ x: 180 + i * 210 + rng.range(-60, 60), y: 260 + rng.range(0, 1200), r: rng.range(16, 30), ph: rng.range(0, 6), vx: rng.range(-3, 3), vy: rng.range(-2, 2) }));
  r.maskCtx = r.maskSmall.getContext('2d');
}

// События симуляции → анимации и поле.
function consume(r, st, t) {
  const evs = st.events.splice(0, st.events.length);
  for (const e of evs) {
    const v = e.c >= 0 ? r.views[e.c] : null;
    const c = e.c >= 0 ? st.cells[e.c] : null;
    switch (e.k) {
      case 'arrive':
        if (v) {
          bump(v, e.ang, -0.1 * v.R, 0.5);
          v.shake = 1;
        }
        break;
      case 'emit':
        if (v) bump(v, e.ang, 0.09 * v.R, 0.45);
        break;
      case 'send':
        if (v) {
          const tc = st.cells[e.to];
          bump(v, Math.atan2(tc.y - c.y, tc.x - c.x), 0.07 * v.R, 0.4);
        }
        break;
      case 'capture':
        if (v) {
          v.from = currentColor(v);
          v.to = dye(e.s);
          v.colorT = 0;
          v.Rv -= v.R * 0.9;
          for (let i = 0; i < 6; i++) bump(v, (i / 6) * Math.PI * 2, 0.12 * v.R, 0.9);
          v.shake = 1;
          v.color = dye(e.s);
          r.dyeWaves.push({ x: c.x, y: c.y, s: e.s, t0: t });
        }
        r.fieldDirty = true;
        break;
      case 'levelup':
        if (v) {
          v.mitosis = 0;
          v.mitoAxis = (c.id * 1.7) % 3;
          bump(v, v.mitoAxis, 0.2 * v.R, 0.9);
          bump(v, v.mitoAxis + Math.PI, 0.2 * v.R, 0.9);
        }
        r.fieldDirty = true;
        break;
      case 'spec':
        if (v) {
          v.spec = e.spec;
          v.specT = 0;
        }
        break;
      case 'toxin':
        if (v) v.toxin = 1;
        break;
      case 'nutrient':
        if (v) {
          bump(v, 0, 0.12 * v.R, 0.8);
          addFX(r.fx, 'nutrient', { x: c.x, y: c.y - 220, c: c.id }, t);
        }
        break;
      case 'phago':
        if (v) bump(v, Math.atan2(e.y - c.y, e.x - c.x), 0.08 * v.R, 0.35);
        break;
      case 'lysis':
      case 'fade':
        addFX(r.fx, e.k, e, t);
        break;
      case 'drop':
        addFX(r.fx, 'drop', e, t);
        r.pendingRings.push({ x: e.x, y: e.y, at: t + 0.45 });
        break;
      case 'ring':
        addFX(r.fx, 'ring', { x: e.x, y: e.y, r: e.r }, t);
        break;
      case 'viscosity':
        addFX(r.fx, 'viscosity', e, t);
        break;
      default:
        break;
    }
  }
  for (let i = r.pendingRings.length - 1; i >= 0; i--) {
    const pr = r.pendingRings[i];
    if (t >= pr.at) {
      addFX(r.fx, 'ring', { x: pr.x, y: pr.y, r: 180 }, t);
      r.pendingRings.splice(i, 1);
    }
  }
}

function currentColor(v) {
  return v.colorT >= 1 ? v.color : v.to;
}

// Один кадр. ui: { selected:[ids], preview:{x,y}|null, hints:[ids], fog:bool, demo:bool }.
export function drawFrame(r, st, t, dt, ui) {
  const ctx = r.ctx;
  r.frameNo++;
  consume(r, st, t);
  const dpr = r.dpr;
  const cam = r.cam;
  // Физика мембран и эффектов.
  for (let i = 0; i < st.cells.length; i++) {
    const c = st.cells[i];
    const v = r.views[i];
    if (!v) continue;
    v.cx += (c.x - v.cx) * Math.min(1, dt * 10);
    v.cy += (c.y - v.cy) * Math.min(1, dt * 10);
    v.Rt = cellRadiusOf(c) * (1 + 0.25 * Math.min(1, c.garrison / c.cap));
    if (v.spec !== c.spec && c.spec) {
      v.spec = c.spec;
    }
    v.level = c.level;
    stepView(v, dt, t);
  }
  stepFX(r.fx, t, dt);
  r.dyeWaves = r.dyeWaves.filter((w) => t - w.t0 < 2.8);
  r.fieldDirty = r.fieldDirty || r.dyeWaves.length > 0;
  if (r.fieldDirty) {
    r.field.waves = r.dyeWaves.map((w) => ({ x: w.x, y: w.y, s: w.s, r: ((t - w.t0) / 2.8) * 420, fade: 1 - (t - w.t0) / 2.8 }));
    paintField(r.field, st);
    r.fieldDirty = false;
  }

  // Фон.
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.drawImage(r.bg, 0, 0);

  const m = worldMatrix(cam).map((v) => v * dpr);
  const focusFn = (x, y) => (ui.fog ? inFocus(st, 0, x, y) : true);
  const useFog = ui.fog && !r.lowQ;
  const target = useFog ? r.scene : r.canvas;
  const sctx = target.getContext('2d');
  sctx.setTransform(1, 0, 0, 1, 0, 0);
  sctx.clearRect(0, 0, target.width, target.height);
  sctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
  drawWorld(r, st, t, sctx, ui, focusFn, dt);
  if (useFog) {
    composeFog(r, st, t, ui);
  }
  // Оверлей: подписи, выбор, прицел, виньетка.
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawOverlayWorld(r, st, t, ctx, ui);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.drawImage(r.overlay, 0, 0);
  drawDigits(r, st, ctx, ui, dpr);
}

function cellRadiusOf(c) {
  return CELL_R[c.level];
}

function drawWorld(r, st, t, ctx, ui, focusFn, dt) {
  // Всё содержимое обрезается по скруглённой чашке: заливки не кончаются прямыми линиями.
  ctx.save();
  roundRect(ctx, 0, 0, W, H, 70);
  ctx.clip();
  // Колонии.
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.globalCompositeOperation = 'multiply';
  ctx.globalAlpha = 0.9 + 0.1 * Math.sin(t * 0.6);
  ctx.drawImage(r.field.canvas, 0, 0, W, H);
  ctx.restore();
  // Связи симбионтов, мембраны.
  const px = 1 / r.cam.s;
  drawLinks(ctx, st, r.views, t, px);
  const order = st.cells.map((c) => c.id).sort((a, b) => st.cells[a].y - st.cells[b].y);
  for (const id of order) {
    const c = st.cells[id];
    const v = r.views[id];
    if (!v) continue;
    drawCell(ctx, v, c, t, px, r.lowQ ? 0 : 1);
  }
  // Микробы: вне фокуса скрыты (туман).
  drawMicrobes(ctx, st, r.sprites, (m) => focusFn(m.x, m.y));
  drawFX(ctx, r.fx, t, px);
  if (r.fx.haze > 0) {
    ctx.save();
    ctx.globalAlpha = 0.1 * r.fx.haze;
    ctx.fillStyle = rgba(INK_SOFT, 1);
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }
  // Пузырьки на стекле — впереди, слегка размыты (дыхание фокуса).
  drawBubbles(ctx, r, t, dt);
  ctx.restore();
}

function drawBubbles(ctx, r, t, dt) {
  const px = 1 / r.cam.s;
  ctx.save();
  const blur = 0.6 + 0.6 * Math.sin(t * 0.22);
  ctx.filter = `blur(${(blur * r.dpr).toFixed(2)}px)`;
  for (const b of r.bubbles) {
    b.x += b.vx * dt * 0.5;
    b.y += b.vy * dt * 0.5;
    const x = b.x + Math.sin(t * 0.3 + b.ph) * 6;
    const y = b.y + Math.cos(t * 0.25 + b.ph) * 4;
    const g = ctx.createRadialGradient(x - b.r * 0.3, y - b.r * 0.3, b.r * 0.1, x, y, b.r);
    g.addColorStop(0, 'rgba(255,255,255,0.05)');
    g.addColorStop(0.8, 'rgba(255,255,255,0.12)');
    g.addColorStop(1, 'rgba(255,255,255,0.45)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, b.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2.6 * px;
    ctx.strokeStyle = rgba(INK, 0.38);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, b.r - 2.4 * px, Math.PI * 1.1, Math.PI * 1.45);
    ctx.lineWidth = 2.2 * px;
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.stroke();
  }
  ctx.restore();
}

// Туман: размытая сцена + резкая сцена под маской фокуса (свои колонии и радиусы вокруг своих клеток).
function composeFog(r, st, t, ui) {
  const ctx = r.ctx;
  const dpr = r.dpr;
  const W2 = r.canvas.width;
  const H2 = r.canvas.height;
  // 1) Размытие: уменьшаем сцену (1/7) и растягиваем обратно.
  const sm = r.small.getContext('2d');
  sm.setTransform(1, 0, 0, 1, 0, 0);
  sm.clearRect(0, 0, r.small.width, r.small.height);
  sm.imageSmoothingEnabled = true;
  sm.imageSmoothingQuality = 'high';
  sm.drawImage(r.scene, 0, 0, r.small.width, r.small.height);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.drawImage(r.small, 0, 0, W2, H2);
  // Вуаль бумаги поверх размытого: вне фокуса заметно, но не грязно.
  ctx.fillStyle = 'rgba(243,238,229,0.22)';
  ctx.fillRect(0, 0, W2, H2);
  // 2) Маска фокуса.
  const mk2 = r.mask.getContext('2d');
  mk2.setTransform(1, 0, 0, 1, 0, 0);
  mk2.clearRect(0, 0, W2, H2);
  const m = worldMatrix(r.cam).map((v) => v * dpr);
  // Свои колонии — по растру (сглаженный край).
  const ms = r.maskSmall.getContext('2d');
  ms.clearRect(0, 0, GW, GH);
  const img = ms.createImageData(GW, GH);
  const reg = st.colony.map;
  for (let i = 0; i < GW * GH; i++) {
    const ri = reg[i];
    const own = ri >= 0 && st.cells[ri].owner === 0;
    img.data[i * 4 + 3] = own ? 255 : 0;
  }
  ms.putImageData(img, 0, 0);
  mk2.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
  mk2.imageSmoothingEnabled = true;
  mk2.imageSmoothingQuality = 'high';
  mk2.drawImage(r.maskSmall, 0, 0, W, H);
  // Радиусы вокруг своих клеток (мягкий край градиентом).
  for (const c of st.cells) {
    if (c.owner !== 0) continue;
    const rad = c.type === 'chemo' ? 420 : FOCUS.radius;
    const g = mk2.createRadialGradient(c.x, c.y, rad * 0.78, c.x, c.y, rad);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    mk2.fillStyle = g;
    mk2.beginPath();
    mk2.arc(c.x, c.y, rad, 0, Math.PI * 2);
    mk2.fill();
  }
  // 3) Резкая сцена, обрезанная маской.
  mk2.setTransform(1, 0, 0, 1, 0, 0);
  const tc = r.temp.getContext('2d');
  tc.setTransform(1, 0, 0, 1, 0, 0);
  tc.clearRect(0, 0, W2, H2);
  tc.drawImage(r.scene, 0, 0);
  tc.globalCompositeOperation = 'destination-in';
  tc.drawImage(r.mask, 0, 0);
  tc.globalCompositeOperation = 'source-over';
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(r.temp, 0, 0);
}

// Оверлей в мировых координатах: выбор, превью отправки, подсказки целей.
function drawOverlayWorld(r, st, t, ctx, ui) {
  const dpr = r.dpr;
  const m = worldMatrix(r.cam).map((v) => v * dpr);
  ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
  const px = 1 / r.cam.s;
  ctx.save();
  if (ui.selected && ui.selected.length) {
    for (const id of ui.selected) {
      const c = st.cells[id];
      if (!c) continue;
      ctx.beginPath();
      ctx.arc(c.x, c.y, r.views[id].R * 1.32, 0, Math.PI * 2);
      ctx.setLineDash([4 * px, 4 * px]);
      ctx.lineDashOffset = -t * 20 * px;
      ctx.lineWidth = 1 * px;
      ctx.strokeStyle = rgba(INK, 0.55);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    if (ui.preview) {
      ctx.setLineDash([3 * px, 5 * px]);
      ctx.lineDashOffset = -t * 30 * px;
      ctx.lineWidth = 0.9 * px;
      ctx.strokeStyle = rgba(INK, 0.5);
      for (const id of ui.selected) {
        const c = st.cells[id];
        if (!c) continue;
        ctx.beginPath();
        ctx.moveTo(c.x, c.y);
        ctx.lineTo(ui.preview.x, ui.preview.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
  }
  if (ui.hints && ui.hints.length) {
    for (const id of ui.hints) {
      const c = st.cells[id];
      if (!c) continue;
      const pulse = 0.5 + 0.5 * Math.sin(t * 3);
      ctx.beginPath();
      ctx.arc(c.x, c.y, r.views[id].R * (1.45 + pulse * 0.08), 0, Math.PI * 2);
      ctx.lineWidth = 1 * px;
      ctx.strokeStyle = rgba(INK, 0.3 + pulse * 0.25);
      ctx.stroke();
    }
  }
  ctx.restore();
}

// Подписи гарнизона — моноширинные цифры рядом с клеткой, «?» вне фокуса.
function drawDigits(r, st, ctx, ui, dpr) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.font = `${Math.round(12)}px "IBM Plex Mono", ui-monospace, monospace`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  for (const c of st.cells) {
    const v = r.views[c.id];
    if (!v) continue;
    const p = toScreen(r.cam, c.x, c.y);
    const rr = v.R * r.cam.s;
    const seen = c.owner === 0 || !ui.fog || inFocus(st, 0, c.x, c.y);
    const text = seen ? String(Math.floor(c.garrison)) : '?';
    ctx.fillStyle = rgba(INK, 0.85);
    ctx.fillText(text, p.x + rr + 4, p.y + 1);
  }
}

