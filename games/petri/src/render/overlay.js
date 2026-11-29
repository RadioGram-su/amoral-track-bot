// Тонкий слой приборных надписей поверх препарата: гарнизоны, превью свайпа, радиальное меню, шкала, пипетка.
import { B, SPEC_NAMES } from '../core/balance.js';
import { CSS, CSS_TEXT } from './palette.js';
import { cellDefense } from '../core/rules.js';

const TAU = Math.PI * 2;
export const MONO = '"IBM Plex Mono", ui-monospace, "Roboto Mono", monospace';
export const SANS = '"IBM Plex Sans", system-ui, "Roboto", sans-serif';

// пружина для анимаций интерфейса
export class Spring {
  constructor(v = 0, k = 170, c = 22) { this.v = v; this.t = v; this.vel = 0; this.k = k; this.c = c; }
  // полунеявный Эйлер с подшагами ≤ 1/120 с: устойчиво при любом FPS
  step(dt) {
    const n = Math.min(24, Math.max(1, Math.ceil(dt * 120))), h = dt / n;
    for (let i = 0; i < n; i++) { this.vel += (this.k * (this.t - this.v) - this.c * this.vel) * h; this.v += this.vel * h; }
    if (!Number.isFinite(this.v) || !Number.isFinite(this.vel)) this.snap(this.t);
    return this.v;
  }
  snap(v) { this.v = this.t = v; this.vel = 0; }
}

export class Overlay {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.rings = new Map();   // cellId → Spring (выделение)
    this.radial = null;       // { cell, items, open: Spring, hover }
    this.labels = new Map();  // cellId → { shown, val }
    this.pipette = null;
    this.hint = null;
  }

  resize(w, h) { this.canvas.width = w; this.canvas.height = h; }

  ring(id) { let s = this.rings.get(id); if (!s) { s = new Spring(0, 220, 20); this.rings.set(id, s); } return s; }

  draw(dt, app) {
    const ctx = this.ctx;
    const v = app.view;
    const dpr = v.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const sim = app.sim, scene = app.scene;
    if (!sim || !scene || !scene.bodies) return;
    ctx.setTransform(dpr, 0, 0, dpr, scene.tremble.x * dpr, scene.tremble.y * dpr);
    const inGame = app.screen === 'game' || app.screen === 'pause';
    const fogOn = scene.fogOn;
    const player = scene.player;
    // --- выделение (цепь) и цели ---
    const inp = app.input;
    const chain = inp && inp.chain ? inp.chain : [];
    for (const b of scene.bodies) {
      const sp = this.ring(b.id);
      sp.t = chain.includes(b.id) && !(this.radial && this.radial.cell === b.id) ? 1 : 0;
      if (inp && inp.target === b.id && chain.length) sp.t = 1.2;
      const val = sp.step(dt);
      scene.highlight.set(b.id, Math.max(0, val) + (inp && inp.pressed === b.id ? 2 : 0));
      if (val < 0.02) continue;
      const x = v.sx(b.x), y = v.sy(b.y), r = b.R * v.scale + 6 + 3 * (1 - Math.min(1, val));
      ctx.globalAlpha = Math.min(1, val);
      ctx.lineWidth = 1;
      ctx.strokeStyle = CSS.ink;
      if (inp && inp.target === b.id && !chain.includes(b.id)) ctx.setLineDash([3, 3]); else ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1;
    // превью: тонкий пунктир от выбранных клеток к пальцу/цели
    if (chain.length && inp.pointer) {
      const tgt = inp.target != null ? sim.cells[inp.target] : null;
      const tx = tgt ? v.sx(tgt.x) : inp.pointer.x, ty = tgt ? v.sy(tgt.y) : inp.pointer.y;
      const tr = tgt ? scene.bodies[tgt.id].R * v.scale + 6 : 0;
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(35,32,28,0.7)';
      ctx.setLineDash([4, 4]);
      ctx.lineDashOffset = -(scene.time * 18) % 8;
      let total = 0, eta = 0;
      for (const id of chain) {
        if (tgt && id === tgt.id) continue;
        const c = sim.cells[id];
        const b = scene.bodies[id];
        const x0 = v.sx(c.x), y0 = v.sy(c.y);
        const dx = tx - x0, dy = ty - y0, d = Math.hypot(dx, dy);
        if (d < 4) continue;
        const r0 = b.R * v.scale + 6;
        if (d <= r0 + tr + 2) continue;
        ctx.beginPath();
        ctx.moveTo(x0 + (dx / d) * r0, y0 + (dy / d) * r0);
        ctx.lineTo(tx - (dx / d) * tr, ty - (dy / d) * tr);
        ctx.stroke();
        const avail = Math.floor(c.garrison) - sim.pendingOut(c);
        total += Math.max(avail >= 1 ? 1 : 0, Math.floor(avail * app.fraction));
        if (tgt) eta = Math.max(eta, Math.hypot(tgt.x - c.x, tgt.y - c.y) / (B.speed * B.types[c.type].speed));
      }
      ctx.setLineDash([]);
      if (tgt && total > 0) {
        // честный прогноз: защита цели и её прирост за время пути (вне фокуса — неизвестно)
        let label;
        if (tgt.owner === player) label = `+${total}`;
        else if (fogOn && scene.colony.focusAt(tgt.x, tgt.y) <= 0.55) label = `${total} → ?`;
        else {
          const need = (Math.max(0, tgt.garrison) + sim.growthRate(tgt) * (eta + total / B.releaseRate)) * cellDefense(tgt);
          label = total > need + 0.5 ? `${total} → захват` : `${total} · не хватит ≈${Math.ceil(need + 1 - total)}`;
        }
        ctx.font = `500 14px ${MONO}`;
        ctx.textAlign = 'center';
        const tw = ctx.measureText(label).width;
        ctx.fillStyle = 'rgba(246,242,234,0.92)';
        ctx.fillRect(tx - tw / 2 - 5, ty - tr - 25, tw + 10, 20);
        ctx.fillStyle = CSS.ink;
        ctx.fillText(label, tx, ty - tr - 14);
      }
    }
    // --- гарнизоны (в демо на титульном листе — без цифр) ---
    if (app.mode === 'demo') return;
    this.drawSwarmCounts(app);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const big = v.scale > 0.6;
    ctx.font = `500 ${big ? 15 : 14}px ${MONO}`;
    for (const b of scene.bodies) {
      const c = sim.cells[b.id];
      const x = v.sx(b.x), y = v.sy(b.y);
      const rr = b.R * v.scale;
      const own = c.owner === player;
      const vis = !fogOn || own || scene.colony.focusAt(b.x, b.y) > 0.55;
      const txt = vis ? String(Math.max(0, Math.floor(c.garrison))) : '?';
      ctx.fillStyle = c.owner >= 0 ? CSS_TEXT[c.owner] : CSS.ink2;
      ctx.globalAlpha = c.owner >= 0 ? 0.95 : 0.8;
      const lx = x + rr * 0.72 + 4, ly = y + rr * 0.72 + 5;
      ctx.fillText(txt, lx, ly);
      // прогресс роста/специализации — тонкая дуга
      if (c.upgrading && vis) {
        const p = 1 - c.upgrading.t / c.upgrading.total;
        ctx.globalAlpha = 0.55;
        ctx.strokeStyle = CSS.ink; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(x, y, rr + 11, -Math.PI / 2, -Math.PI / 2 + TAU * p); ctx.stroke();
      }
      if (c.toxin > 0 && vis) {
        ctx.globalAlpha = 0.6;
        ctx.strokeStyle = CSS.ink; ctx.lineWidth = 1; ctx.setLineDash([2, 3]);
        ctx.beginPath(); ctx.arc(x, y, rr + 11, -Math.PI / 2, -Math.PI / 2 + TAU * (c.toxin / B.abilities.toxin.dur)); ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    ctx.globalAlpha = 1;
    // --- выбор цели способности ---
    if (app.abilityMode && inGame) {
      const ab = app.abilityMode;
      const pulse = 0.5 + 0.5 * Math.sin(scene.time * 4);
      ctx.lineWidth = 1;
      for (const b of scene.bodies) {
        const c = sim.cells[b.id];
        if (!sim.abilityTargetOk(player, ab, { target: b.id, x: 0, y: 0 }) || ab === 'antibiotic' || ab === 'viscosity') continue;
        ctx.globalAlpha = 0.35 + 0.45 * pulse;
        ctx.strokeStyle = CSS.ink;
        ctx.setLineDash([2, 4]);
        ctx.beginPath(); ctx.arc(v.sx(b.x), v.sy(b.y), b.R * v.scale + 9 + 2 * pulse, 0, TAU); ctx.stroke();
        ctx.setLineDash([]);
        void c;
      }
      // прицел антибиотика: пока палец на поле (или мышь над ним) — круг R=180 следует за ним
      if (ab === 'antibiotic' && inp && inp.hover && (inp.aiming || inp.ptype === 'mouse')) {
        ctx.globalAlpha = 0.8;
        ctx.strokeStyle = CSS.ink; ctx.setLineDash([5, 4]);
        ctx.beginPath(); ctx.arc(inp.hover.x, inp.hover.y, B.abilities.antibiotic.radius * v.scale, 0, TAU); ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath(); ctx.moveTo(inp.hover.x - 5, inp.hover.y); ctx.lineTo(inp.hover.x + 5, inp.hover.y); ctx.moveTo(inp.hover.x, inp.hover.y - 5); ctx.lineTo(inp.hover.x, inp.hover.y + 5); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    // --- радиальное меню ---
    this.drawRadial(dt, app);
    // --- шкала и объектив ---
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (app.screen !== 'menu') this.drawScale(app);
    // --- обучение ---
    this.drawPipette(dt, app);
  }

  // число у центра видимой стайки (≥ 5 микробов): сила читается сразу
  drawSwarmCounts(app) {
    const sim = app.sim, scene = app.scene, v = app.view, ctx = this.ctx;
    const acc = this.swAcc || (this.swAcc = new Float64Array(4 * 64 * 3));
    acc.fill(0);
    for (let i = 0; i < sim.mhi; i++) {
      if (!sim.malive[i] || sim.mdie[i] > 0) continue;
      const s = sim.ms[i];
      if (scene.fogFade(sim.mx[i], sim.my[i], s) < 0.3) continue;
      const k = (s * 64 + sim.mt[i]) * 3;
      acc[k] += sim.mx[i]; acc[k + 1] += sim.my[i]; acc[k + 2]++;
    }
    ctx.font = `500 14px ${MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let k = 0; k < acc.length; k += 3) {
      const n = acc[k + 2];
      if (n < 5) continue;
      const s = Math.floor(k / 3 / 64);
      const x = v.sx(acc[k] / n), y = v.sy(acc[k + 1] / n) - 16;
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = CSS_TEXT[s];
      ctx.fillText(String(n), x, y);
    }
    ctx.globalAlpha = 1;
  }

  openRadial(app, cellId) {
    const sim = app.sim;
    const c = sim.cells[cellId];
    const items = [];
    if (c.level < 3) {
      items.push({ kind: 'level', label: `Рост → ур. ${c.level + 1}`, cost: B.upgradeCost[c.level], sub: `вмест. ${B.capacity[c.level]}→${B.capacity[c.level + 1]}` });
    } else if (!c.spec && sim.specsAllowed) {
      const SUB = { phago: 'ловит чужих', capsule: 'защита ×2', symbiont: 'соседям +25%' };
      for (const k of ['phago', 'capsule', 'symbiont']) items.push({ kind: k, label: SPEC_NAMES[k], cost: B.specCost, sub: SUB[k] });
    } else if (c.spec) {
      items.push({ kind: null, label: SPEC_NAMES[c.spec], cost: 0, sub: 'готово' });
    } else {
      items.push({ kind: null, label: 'Ур. 3', cost: 0, sub: 'максимум' });
    }
    this.radial = { cell: cellId, items, open: new Spring(0, 260, 24), closing: false, born: performance.now() };
    this.radial.open.t = 1;
  }

  closeRadial() { if (this.radial) { this.radial.closing = true; this.radial.open.t = 0; } }

  // геометрия пунктов меню в css px
  radialLayout(app) {
    const r = this.radial;
    if (!r) return [];
    const v = app.view;
    const c = app.sim.cells[r.cell];
    const b = app.scene.bodies[r.cell];
    const cx = v.sx(c.x), cy = v.sy(c.y);
    const n = r.items.length;
    const W = 118, H = 70, GAP = 6;
    const off = b.R * v.scale + 24 + H / 2;
    const out = [];
    // пункты — ряд над клеткой (или под ней у верхнего края); ряд целиком сдвигается в экран, не перекрываясь
    const up = cy - off - H / 2 > v.oy;
    const y = up ? cy - off : cy + off;
    const rowW = n * W + (n - 1) * GAP;
    let x0 = cx - rowW / 2;
    x0 = Math.max(8, Math.min(v.cssW - 8 - rowW, x0));
    for (let i = 0; i < n; i++) out.push({ x: x0 + W / 2 + i * (W + GAP), y, w: W, h: H, item: r.items[i] });
    return out;
  }

  drawRadial(dt, app) {
    const r = this.radial;
    if (!r) return;
    const ctx = this.ctx;
    const k = r.open.step(dt);
    if (r.closing && k < 0.02) { this.radial = null; return; }
    const v = app.view;
    const c = app.sim.cells[r.cell];
    const b = app.scene.bodies[r.cell];
    if (!c || !b) { this.radial = null; return; }
    // клетку захватили, пока меню открыто — закрываем
    if (c.owner !== app.player && !r.closing) this.closeRadial();
    const cx = v.sx(c.x), cy = v.sy(c.y);
    const lay = this.radialLayout(app);
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, k));
    ctx.lineWidth = 1;
    ctx.strokeStyle = CSS.ink;
    ctx.globalAlpha = Math.max(0, Math.min(1, k)) * 0.6;
    ctx.beginPath(); ctx.arc(cx, cy, b.R * v.scale + 10, 0, TAU); ctx.stroke();
    for (const L of lay) {
      const x = cx + (L.x - cx) * k, y = cy + (L.y - cy) * k;
      const it = L.item;
      const have = Math.floor(c.garrison);
      const ok = it.kind && !c.upgrading && have >= it.cost && (it.kind === 'level' || app.sim.specsAllowed);
      // тонкая «нить» от клетки к пункту
      const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy) || 1;
      ctx.globalAlpha = Math.max(0, Math.min(1, k)) * 0.5;
      ctx.beginPath(); ctx.moveTo(cx + (dx / d) * (b.R * v.scale + 10), cy + (dy / d) * (b.R * v.scale + 10)); ctx.lineTo(x - (dx / d) * 24, y - (dy / d) * 24); ctx.stroke();
      ctx.globalAlpha = Math.max(0, Math.min(1, k));
      // рамка пункта
      ctx.fillStyle = 'rgba(246,242,234,0.97)';
      roundRect(ctx, x - L.w / 2, y - L.h / 2, L.w, L.h, 3);
      ctx.fill();
      ctx.strokeStyle = ok ? CSS.ink : 'rgba(35,32,28,0.35)';
      ctx.stroke();
      if (L === lay.find((q) => q.item === r.hover)) { ctx.fillStyle = 'rgba(35,32,28,0.08)'; ctx.fill(); }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = ok ? CSS.ink : CSS.ink2;
      ctx.font = `500 14px ${SANS}`;
      ctx.fillText(it.label, x, y - 18);
      if (it.kind) {
        ctx.font = `400 14px ${SANS}`;
        ctx.fillStyle = CSS.ink2;
        ctx.fillText(it.sub, x, y + 1);
        ctx.font = `400 14px ${MONO}`;
        ctx.fillStyle = ok ? CSS.ink : CSS.ink2;
        const miss = it.cost - have;
        ctx.fillText(c.upgrading ? 'идёт…' : miss > 0 ? `нужно ещё ${miss}` : `${it.cost} микробов`, x, y + 20);
      } else { ctx.font = `400 14px ${MONO}`; ctx.fillText(it.sub, x, y + 4); }
    }
    ctx.restore();
  }

  hitRadial(app, px, py) {
    if (!this.radial || this.radial.closing) return undefined;
    let best = null, bd = Infinity;
    for (const L of this.radialLayout(app)) {
      if (Math.abs(px - L.x) <= L.w / 2 + 4 && Math.abs(py - L.y) <= L.h / 2 + 4) {
        const d = Math.hypot(px - L.x, py - L.y);
        if (d < bd) { bd = d; best = L.item; }
      }
    }
    return best;
  }

  drawScale(app) {
    const ctx = this.ctx;
    const v = app.view;
    const len = 50 * v.scale; // 10 мкм = 50 мировых единиц
    const x = Math.max(14, v.ox + 6), y = v.oy + v.worldH * v.scale + 14;
    ctx.globalAlpha = 0.75;
    ctx.strokeStyle = CSS.ink; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y); ctx.lineTo(x + len, y);
    ctx.moveTo(x, y - 3); ctx.lineTo(x, y + 3);
    ctx.moveTo(x + len, y - 3); ctx.lineTo(x + len, y + 3);
    ctx.stroke();
    ctx.fillStyle = CSS.ink;
    ctx.font = `400 14px ${MONO}`;
    ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
    ctx.fillText('10 мкм', x + len + 6, y + 5);
    ctx.textAlign = 'right';
    ctx.fillText('об. 40×/0,65', Math.min(v.cssW - 14, v.ox + 1000 * v.scale - 6), y + 5);
    ctx.globalAlpha = 1;
  }

  // полупрозрачная пипетка-указатель для обучения
  drawPipette(dt, app) {
    const p = this.pipette;
    const ctx = this.ctx;
    if (!p) return;
    p.a.t = p.visible ? 1 : 0;
    const a = p.a.step(dt);
    if (a < 0.01 && !p.visible) return;
    p.t += dt;
    let x, y, press = 0;
    const T = p.period;
    const ph = (p.t % T) / T;
    if (p.path.length === 1) {
      x = p.path[0].x; y = p.path[0].y;
      press = ph < 0.35 ? Math.sin((ph / 0.35) * Math.PI) : 0;
    } else {
      // плавное движение по пути с паузами в концах
      const move = Math.min(1, Math.max(0, (ph - 0.18) / 0.55));
      const e = move * move * (3 - 2 * move);
      const segs = p.path.length - 1;
      const f = e * segs;
      const i = Math.min(segs - 1, Math.floor(f));
      const t = f - i;
      x = p.path[i].x + (p.path[i + 1].x - p.path[i].x) * t;
      y = p.path[i].y + (p.path[i + 1].y - p.path[i].y) * t;
      press = ph > 0.12 && ph < 0.8 ? 1 : 0;
    }
    const fade = ph > 0.9 ? 1 - (ph - 0.9) / 0.1 : ph < 0.06 ? ph / 0.06 : 1;
    ctx.save();
    ctx.globalAlpha = a * 0.55 * fade;
    ctx.translate(x, y);
    ctx.rotate(-0.55);
    ctx.strokeStyle = CSS.ink; ctx.lineWidth = 1;
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    // кончик, трубка, груша
    const lift = 6 * (1 - press);
    ctx.translate(0, -lift);
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(-2.2, -16); ctx.lineTo(-4.5, -20); ctx.lineTo(-4.5, -58); ctx.lineTo(4.5, -58); ctx.lineTo(4.5, -20); ctx.lineTo(2.2, -16); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(0, -70, 8, 13, 0, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-4.5, -40); ctx.lineTo(4.5, -40); ctx.stroke();
    // капля-жидкость в трубке
    ctx.fillStyle = 'rgba(45,95,158,0.35)';
    ctx.fillRect(-3.6, -36, 7.2, 16);
    ctx.restore();
    if (press > 0.2) {
      ctx.save();
      ctx.globalAlpha = a * 0.5 * press * fade;
      ctx.strokeStyle = CSS.ink; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(x, y, 8 + 6 * (1 - press), 0, TAU); ctx.stroke();
      ctx.restore();
    }
  }
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y); ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r); ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h); ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r); ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}
