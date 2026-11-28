// Клетка как мягкое тело: кольцо узлов с радиальными пружинами (давление, волновая связь соседних узлов),
// рисуется мешами: заливка-веер с радиальным профилем окраски + лента фазового контраста.
// Внутри — ядро, органеллы (циклоз), микробы-гарнизон; митоз, захват, токсин, типы клеток.
import { Container, Mesh, MeshGeometry, Sprite, Graphics } from 'pixi.js';
import { PAL, hexNum, mixHex } from './textures.js';

export const NODES = 32;
const TAU = Math.PI * 2;
const COS = new Float32Array(NODES), SIN = new Float32Array(NODES);
for (let i = 0; i < NODES; i++) { COS[i] = Math.cos((i / NODES) * TAU); SIN[i] = Math.sin((i / NODES) * TAU); }

function fanIndices(n) {
  const idx = new Uint32Array(n * 3);
  for (let i = 0; i < n; i++) { idx[i * 3] = 0; idx[i * 3 + 1] = 1 + i; idx[i * 3 + 2] = 1 + ((i + 1) % n); }
  return idx;
}
function stripIndices(n) {
  const idx = new Uint32Array(n * 6);
  for (let i = 0; i < n; i++) {
    const a = i * 2, b = ((i + 1) % n) * 2;
    idx.set([a, a + 1, b, b, a + 1, b + 1], i * 6);
  }
  return idx;
}
const FAN_IDX = fanIndices(NODES), STRIP_IDX = stripIndices(NODES);

function mkFan(texture, n) {
  const pos = new Float32Array((n + 1) * 2), uv = new Float32Array((n + 1) * 2);
  uv[0] = 0.5; uv[1] = 0.5;
  for (let i = 0; i < n; i++) { uv[(i + 1) * 2] = 0.5 + 0.5 * COS[i]; uv[(i + 1) * 2 + 1] = 0.5 + 0.5 * SIN[i]; }
  const geo = new MeshGeometry({ positions: pos, uvs: uv, indices: FAN_IDX });
  const mesh = new Mesh({ geometry: geo, texture });
  return mesh;
}
function mkStrip(texture, n) {
  const pos = new Float32Array(n * 4), uv = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { uv[i * 4] = 0.5; uv[i * 4 + 1] = 0.02; uv[i * 4 + 2] = 0.5; uv[i * 4 + 3] = 0.98; }
  const geo = new MeshGeometry({ positions: pos, uvs: uv, indices: STRIP_IDX });
  return new Mesh({ geometry: geo, texture });
}
function touch(mesh) {
  const b = mesh.geometry.getBuffer('aPosition');
  b.update();
}

const SPECK_MAX = 14, GRAN_MAX = 20;

export class CellView {
  constructor(id, tex, seed) {
    this.id = id; this.tex = tex;
    this.c = new Container();
    this.seed = seed;
    // физика мембраны
    this.d = new Float32Array(NODES); this.v = new Float32Array(NODES); this.tg = new Float32Array(NODES);
    this.ox = 0; this.oy = 0; this.ovx = 0; this.ovy = 0;
    this.R = 40; this.owner = -1; this.level = 1; this.type = 'normal'; this.spec = 0;
    this.time = seed * 3.7;
    this.mit = null;              // митоз {t, dur, ax}
    this.dye = null;              // захват {from,to,t,x,y}
    this.toxin = 0;               // 0..1 — степень отравления
    this.phagos = [];             // псевдоподии
    this.nutrientGlow = 0;
    this.faceAng = (seed * 2.399) % TAU;
    this.pushX = 0; this.pushY = 0;
    this.activity = 0;            // «возбуждение» мембраны 0..1

    // меши
    this.capsule = mkStrip(tex.softBand, NODES); this.capsule.visible = false;
    this.fill = mkFan(tex.body, NODES);
    this.tox = mkFan(tex.body, NODES); this.tox.visible = false; this.tox.tint = 0x5a4a30;
    this.dyeFan = mkFan(tex.body, NODES); this.dyeFan.visible = false;
    this.inner = [mkStrip(tex.outline, NODES), mkStrip(tex.outline, NODES)];
    this.inner.forEach((m) => { m.visible = false; m.alpha = 0.55; });
    this.outline = mkStrip(tex.outline, NODES);
    this.glow = new Sprite(tex.puff); this.glow.anchor.set(0.5); this.glow.blendMode = 'normal'; this.glow.visible = false;

    this.insideLayer = new Container();
    // органеллы
    this.gran = [];
    const rng = mulberry(seed * 977 + 13);
    for (let i = 0; i < GRAN_MAX; i++) {
      const kind = i % 7 === 3 ? 1 : i % 5 === 4 ? 2 : 0;
      const s = new Sprite(tex.granule[kind]); s.anchor.set(0.5);
      s.visible = false;
      this.gran.push({ s, kind, rho: 0.22 + rng() * 0.52, ang: rng() * TAU, w: (0.25 + rng() * 0.35) * (rng() < 0.5 ? 1 : 1) , sc: 0.5 + rng() * 0.5, ph: rng() * TAU });
      this.insideLayer.addChild(s);
    }
    // ядро (две копии для митоза)
    this.nuc = [new Sprite(tex.nucleus), new Sprite(tex.nucleus)];
    this.nuc.forEach((n) => { n.anchor.set(0.5); this.insideLayer.addChild(n); });
    this.nuc[1].visible = false;
    // микробы-гарнизон внутри
    this.specks = [];
    for (let i = 0; i < SPECK_MAX; i++) {
      const s = new Sprite(); s.anchor.set(0.7, 0.5); s.visible = false;
      this.specks.push({ s, x: (rng() - 0.5) * 30, y: (rng() - 0.5) * 30, a: rng() * TAU, vx: 0, vy: 0 });
      this.insideLayer.addChild(s);
    }
    this.deco = new Graphics(); // жгутики, веретено, рецепторы, псевдоподии
    this.c.addChild(this.capsule, this.fill, this.tox, this.dyeFan, this.insideLayer, this.deco, this.inner[0], this.inner[1], this.outline, this.glow);
  }

  setLook(owner, level, type, spec) {
    if (owner !== this.owner) { this.owner = owner; }
    this.level = level; this.type = type; this.spec = spec;
  }

  // ——— воздействия ———
  impulseAt(ang, strength, width = 0.7) {
    for (let i = 0; i < NODES; i++) {
      let da = Math.atan2(SIN[i] * Math.cos(ang) - COS[i] * Math.sin(ang), COS[i] * Math.cos(ang) + SIN[i] * Math.sin(ang));
      const w = Math.exp(-(da * da) / (2 * width * width));
      this.v[i] += strength * w;
    }
    this.ovx -= Math.cos(ang) * strength * 0.012;
    this.ovy -= Math.sin(ang) * strength * 0.012;
    this.activity = Math.min(1, this.activity + Math.abs(strength) / 120);
  }
  squeeze(strength) { for (let i = 0; i < NODES; i++) this.v[i] -= strength; }
  startMitosis() { this.mit = { t: 0, dur: 3, ax: this.faceAng + 0.4 }; }
  startDye(from, to, x, y, dur = 2.6) { this.dye = { from, to, t: 0, dur, x, y }; }
  addPhago(tx, ty) {
    this.phagos.push({ tx, ty, t: 0 });
    if (this.phagos.length > 3) this.phagos.shift();
    this.impulseAt(Math.atan2(ty - this.cy, tx - this.cx), 40, 0.5);
  }

  // dx,dy — центр клетки в мире (для расчёта направлений); R — радиус из симуляции
  update(dt, S) {
    // S: {x,y,R,owner,level,type,spec,garrison,cap,toxin,up,px (мировая единица на css-пиксель),colors,neighbors:[{ang,gap}],t}
    this.time += dt;
    const t = this.time;
    this.cx = S.x; this.cy = S.y;
    const R = this.R += (S.R - this.R) * Math.min(1, dt * 8);
    const level = S.level;

    // цели узлов: дыхание + соседи + митоз
    const tg = this.tg;
    const wob = 0.014 * R * (1 + this.activity);
    for (let i = 0; i < NODES; i++) {
      const th = (i / NODES) * TAU;
      tg[i] = wob * (Math.sin(2 * th + t * 0.9 + this.seed) + 0.7 * Math.sin(3 * th - t * 0.65 + this.seed * 2.1) + 0.5 * Math.sin(5 * th + t * 1.3));
    }
    for (const nb of S.neighbors) {
      // соседи слегка отталкиваются: уплощение на стороне соседа
      const push = Math.max(0, nb.gap) * 0.32;
      if (push <= 0) continue;
      for (let i = 0; i < NODES; i++) {
        const th = (i / NODES) * TAU;
        const cs = Math.cos(th - nb.ang);
        if (cs > 0) tg[i] -= push * cs * cs * cs;
      }
    }
    // митоз
    let nucSplit = 0, mitK = 0;
    if (this.mit) {
      const m = this.mit; m.t += dt;
      const u = m.t / m.dur;
      // вытягивание → удержание → расслабление, ядро делится и сливается
      mitK = u < 0.4 ? smooth(u / 0.4) : u < 0.62 ? 1 : 1 - smooth((u - 0.62) / 0.38);
      nucSplit = u < 0.3 ? 0 : u < 0.72 ? smooth((u - 0.3) / 0.42) : 1 - smooth((u - 0.72) / 0.28);
      for (let i = 0; i < NODES; i++) {
        const th = (i / NODES) * TAU - m.ax;
        const stretch = Math.cos(2 * th);       // длинная ось
        const pinch = Math.exp(-Math.pow(Math.sin(th), 2) * 6) * 0; // перетяжка по экватору
        tg[i] += R * 0.30 * mitK * stretch - R * 0.06 * mitK * Math.cos(4 * th) + pinch;
      }
      if (m.t >= m.dur) {
        this.mit = null;
        this.squeeze(-14); // дрожание после деления
      }
    }
    // токсин
    this.toxin += ((S.toxin > 0 ? 1 : 0) - this.toxin) * Math.min(1, dt * 2.2);

    // интегрирование мембраны (2 подшага для устойчивости)
    const K = 150, C = 5.2, KN = 520, KP = 4;
    const sub = 2, h = dt / sub;
    const d = this.d, v = this.v;
    for (let s = 0; s < sub; s++) {
      let mean = 0;
      for (let i = 0; i < NODES; i++) mean += d[i];
      mean /= NODES;
      for (let i = 0; i < NODES; i++) {
        const l = d[(i + NODES - 1) % NODES], r = d[(i + 1) % NODES];
        const a = -K * (d[i] - tg[i]) - C * v[i] + KN * (l + r - 2 * d[i]) - KP * mean * 8;
        v[i] += a * h;
      }
      for (let i = 0; i < NODES; i++) d[i] += v[i] * h;
      // смещение центра
      this.ovx += (-60 * this.ox - 7 * this.ovx) * h; this.ovy += (-60 * this.oy - 7 * this.ovy) * h;
      this.ox += this.ovx * h; this.oy += this.ovy * h;
    }
    this.activity *= Math.exp(-dt * 1.6);

    // позиция контейнера
    this.c.position.set(S.x + this.ox, S.y + this.oy);

    // геометрия
    const px = S.px; // мировых единиц на css-пиксель
    const W = 8.6 * px; // ширина ленты фазового контраста
    const owner = S.owner;
    const ow = owner >= 0 ? hexNum(PAL.strain[owner]) : hexNum(PAL.neutral);
    const fp = this.fill.geometry.positions;
    const op = this.outline.geometry.positions;
    const thick = this.type === 'cyst' ? 1.3 : 1;
    const dyeFan = this.dyeFan, dp = dyeFan.geometry.positions;
    const dyeOn = !!this.dye;
    let dyeRho = 0, p0x = 0, p0y = 0;
    if (dyeOn) {
      const D = this.dye; D.t += dt;
      const u = Math.min(1, D.t / D.dur);
      dyeRho = (smooth(u) * 1.35) * (R * 2.2) + 2;
      p0x = D.x - S.x; p0y = D.y - S.y;
      const dl = Math.hypot(p0x, p0y);
      if (dl > R * 0.9) { p0x *= R * 0.9 / dl; p0y *= R * 0.9 / dl; }
      if (D.t >= D.dur) this.dye = null;
    }
    const dd = this.dye;
    fp[0] = 0; fp[1] = 0;
    if (dyeOn) { dp[0] = p0x; dp[1] = p0y; }
    for (let i = 0; i < NODES; i++) {
      const rr = R + d[i];
      const x = COS[i] * rr, y = SIN[i] * rr;
      fp[(i + 1) * 2] = x; fp[(i + 1) * 2 + 1] = y;
      // лента: наружу a, внутрь b
      const a = W * 0.55 * thick, b = W * 0.45 * thick;
      op[i * 4] = COS[i] * (rr + a); op[i * 4 + 1] = SIN[i] * (rr + a);
      op[i * 4 + 2] = COS[i] * (rr - b); op[i * 4 + 3] = SIN[i] * (rr - b);
      if (dyeOn) {
        // звёздчатый многоугольник от точки входа, ограниченный зашумлённым кругом краски
        const vx = x - p0x, vy = y - p0y, dl = Math.hypot(vx, vy) || 1;
        const wn = 1 + 0.22 * Math.sin(i * 1.7 + this.seed) * Math.sin(t * 0.7 + i * 0.5) + 0.12 * Math.sin(i * 3.1);
        const k = Math.min(1, (dyeRho * wn) / dl);
        dp[(i + 1) * 2] = p0x + vx * k; dp[(i + 1) * 2 + 1] = p0y + vy * k;
      }
    }
    touch(this.fill); touch(this.outline);
    this.fill.tint = ow;
    this.tox.visible = this.toxin > 0.02;
    if (this.tox.visible) {
      const tp = this.tox.geometry.positions; tp.set(fp); touch(this.tox);
      this.tox.alpha = 0.75 * this.toxin;
    }
    // Заливка: нейтральные — бледнее
    const baseAlpha = owner >= 0 ? 1 : 0.62;
    this.outline.alpha = owner >= 0 ? 1 : 0.78;
    this.fill.alpha = baseAlpha;
    dyeFan.visible = dyeOn;
    if (dyeOn) {
      touch(dyeFan);
      const u = Math.min(1, this.dye ? this.dye.t / this.dye.dur : 1);
      dyeFan.tint = dd && dd.to >= 0 ? hexNum(PAL.strain[dd.to]) : hexNum(PAL.neutral);
      dyeFan.alpha = 1;
      this.fill.tint = dd && dd.from >= 0 ? hexNum(PAL.strain[dd.from]) : hexNum(PAL.neutral);
      this.fill.alpha = baseAlpha * (1 - u * 0.9);
    }
    // дополнительные кольца цисты
    const cyst = this.type === 'cyst';
    for (let k = 0; k < 2; k++) {
      const m = this.inner[k]; m.visible = cyst;
      if (!cyst) continue;
      const ip = m.geometry.positions;
      const inset = (k + 1) * 6.2 * (R / 45) + 3;
      const w2 = W * 0.7;
      for (let i = 0; i < NODES; i++) {
        const rr = R + d[i] * (1 - 0.12 * (k + 1)) - inset;
        ip[i * 4] = COS[i] * (rr + w2 * 0.55); ip[i * 4 + 1] = SIN[i] * (rr + w2 * 0.55);
        ip[i * 4 + 2] = COS[i] * (rr - w2 * 0.45); ip[i * 4 + 3] = SIN[i] * (rr - w2 * 0.45);
      }
      touch(m);
    }
    // капсула — слизистая оболочка
    const cap = S.spec === 2;
    this.capsule.visible = cap;
    if (cap) {
      const cp = this.capsule.geometry.positions;
      const wide = 15 * (R / 45) + 4 * px;
      for (let i = 0; i < NODES; i++) {
        const rr = R + d[i] * 0.6 + 2;
        cp[i * 4] = COS[i] * (rr + wide); cp[i * 4 + 1] = SIN[i] * (rr + wide);
        cp[i * 4 + 2] = COS[i] * (rr - 2); cp[i * 4 + 3] = SIN[i] * (rr - 2);
      }
      touch(this.capsule);
      this.capsule.tint = ow; this.capsule.alpha = 0.38 + 0.08 * Math.sin(t * 1.1);
    }

    // внутреннее устройство
    this._inside(dt, S, R, ow, mitK, nucSplit, t);
    this._deco(dt, S, R, ow, t, px);
    // блик питательной капли
    if (this.nutrientGlow > 0.01) {
      this.nutrientGlow *= Math.exp(-dt * 1.6);
      this.glow.visible = true; this.glow.scale.set(R * 2.6 / 64); this.glow.alpha = this.nutrientGlow * 0.6; this.glow.tint = 0xfffaf0;
    } else this.glow.visible = false;
  }

  _inside(dt, S, R, ow, mitK, nucSplit, t) {
    const level = S.level;
    const frozen = this.toxin;
    const speed = 1 - 0.92 * frozen;
    const low = S.low;
    this.tick = (this.tick || 0) + 1;
    if (low && (this.tick & 1)) return;          // в облегчённом режиме внутренности — через кадр
    if (low) dt *= 2;
    const nTarget = (level === 1 ? 9 : level === 2 ? 14 : 20) >> (low ? 1 : 0);
    const nCols = mixHex(owner2hex(S.owner), PAL.ink, 0.35);
    const nTint = hexNum(nCols);
    // ядро
    const ns = R * (level === 1 ? 0.30 : level === 2 ? 0.34 : 0.38) / 64;
    const wob = Math.sin(t * 0.4 + this.seed) * R * 0.03;
    const sep = nucSplit * R * 0.36;
    const ax = this.mit ? this.mit.ax : 0;
    const cx = Math.cos(ax), cy = Math.sin(ax);
    const n0 = this.nuc[0], n1 = this.nuc[1];
    n0.position.set(wob + cx * sep, wob * 0.6 + cy * sep); n0.scale.set(ns * (1 - 0.25 * nucSplit)); n0.tint = nTint;
    const quiet = S.owner < 0 ? 0.6 : 1;     // нейтральные клетки тише окрашенных
    n0.alpha = (0.92 - 0.35 * frozen) * quiet;
    n1.visible = nucSplit > 0.02;
    n1.position.set(wob - cx * sep, wob * 0.6 - cy * sep); n1.scale.set(ns * (1 - 0.25 * nucSplit)); n1.tint = nTint; n1.alpha = n0.alpha;
    // органеллы (циклоз по кругу)
    const lt = hexNum(mixHex(owner2hex(S.owner), '#ffffff', 0.35));
    for (let i = 0; i < GRAN_MAX; i++) {
      const g = this.gran[i];
      if (i >= nTarget) { g.s.visible = false; continue; }
      g.s.visible = true;
      g.ang += g.w * dt * speed * (1.1 - g.rho * 0.6);
      const rho = g.rho * (1 + 0.5 * nucSplit * 0);
      const rr = (R - 8) * (0.2 + rho * 0.95) * (1 + 0.04 * Math.sin(t * 0.8 + g.ph));
      g.s.position.set(Math.cos(g.ang) * rr * (1 + 0.15 * mitK * Math.cos(2 * (g.ang - ax))), Math.sin(g.ang) * rr * (1 - 0.1 * mitK));
      const sc = R / 45 * 0.34 * g.sc * (g.kind === 1 ? 1.35 : 1);
      g.s.scale.set(sc); g.s.rotation = g.ang * 0.5; g.s.tint = g.kind === 1 ? 0xffffff : lt;
      g.s.alpha = 0.78 * (1 - 0.3 * frozen) * (S.owner < 0 ? 0.62 : 1);
    }
    // микробы-гарнизон
    const want = Math.min(SPECK_MAX, Math.round((S.garrison / Math.max(1, S.cap)) * SPECK_MAX * 1.15 + (S.garrison > 0 ? 1 : 0)));
    const frames = S.microbeFrames[S.owner < 0 ? 4 : S.owner];
    const lim = R * 0.72;
    for (let i = 0; i < SPECK_MAX; i++) {
      const sp = this.specks[i];
      if (i >= want) { sp.s.visible = false; continue; }
      if (!sp.s.visible) { sp.s.visible = true; sp.x = (Math.sin(i * 7.1) * 0.5) * lim; sp.y = (Math.cos(i * 3.3) * 0.5) * lim; }
      // броуновское блуждание
      sp.a += (Math.sin(t * 1.7 + i * 2.3) * 3 + Math.sin(t * 0.9 + i)) * dt * speed;
      const sx = Math.cos(sp.a), sy = Math.sin(sp.a);
      sp.vx += (sx * 22 - sp.vx) * dt * 3; sp.vy += (sy * 22 - sp.vy) * dt * 3;
      sp.x += sp.vx * dt * speed; sp.y += sp.vy * dt * speed;
      const rl = Math.hypot(sp.x, sp.y);
      if (rl > lim) { sp.x *= lim / rl; sp.y *= lim / rl; sp.a += 2.2; }
      sp.s.position.set(sp.x, sp.y); sp.s.rotation = sp.a;
      sp.s.texture = frames[(i * 5 + (t * 12 | 0)) % frames.length];
      sp.s.scale.set(S.microbeScale * 0.62);
      sp.s.alpha = 0.92;
    }
  }

  _deco(dt, S, R, ow, t, px) {
    const g = this.deco;
    const any = S.type === 'flagellate' || S.type === 'dividing' || S.type === 'chemo' || this.phagos.length > 0;
    if (!any) { if (this.decoDrawn) { g.clear(); this.decoDrawn = false; } return; }
    this.decoDrawn = true;
    g.clear();
    const col = owner2hex(S.owner);
    const ink = 0x23201c;
    const colN = hexNum(col);
    // жгутики
    if (S.type === 'flagellate') {
      for (let k = 0; k < 2; k++) {
        const base = this.faceAng + (k ? 0.42 : -0.42) + Math.PI;
        const bx = Math.cos(base) * (R * 0.98), by = Math.sin(base) * (R * 0.98);
        const nx = Math.cos(base), ny = Math.sin(base), tx = -ny, ty = nx;
        const L = R * 1.15;
        const pts = [];
        for (let s = 0; s <= 1.001; s += 0.1) {
          const w = Math.sin(s * 9 - t * (7 - this.toxin * 6.4) + k * 1.7) * (2 + s * 9) * 0.9;
          pts.push([bx + nx * s * L + tx * w, by + ny * s * L + ty * w]);
        }
        g.moveTo(pts[0][0], pts[0][1]); for (const p of pts) g.lineTo(p[0], p[1]);
        g.stroke({ width: 3.4 * px, color: 0xfffaf0, alpha: 0.5, cap: 'round', join: 'round' });
        g.moveTo(pts[0][0], pts[0][1]); for (const p of pts) g.lineTo(p[0], p[1]);
        g.stroke({ width: 1.1 * px, color: colN, alpha: 0.85, cap: 'round', join: 'round' });
      }
    }
    // веретено деления
    if (S.type === 'dividing') {
      const a = this.faceAng + t * 0.04;
      const ca = Math.cos(a), sa = Math.sin(a);
      const L = R * 0.55;
      for (let k = -2; k <= 2; k++) {
        const off = k * R * 0.085;
        g.moveTo(-ca * L, -sa * L);
        g.quadraticCurveTo(-sa * off * 2.2 + Math.sin(t * 0.8 + k) * 1.2, ca * off * 2.2, ca * L, sa * L);
      }
      g.stroke({ width: 1 * px, color: ink, alpha: 0.22 * (1 - this.toxin), cap: 'round' });
      g.circle(ca * L, sa * L, 1.8 * px * 1.2); g.circle(-ca * L, -sa * L, 1.8 * px * 1.2);
      g.fill({ color: ink, alpha: 0.35 });
    }
    // рецепторы хемотаксиса: частокол тонких ресничек
    if (S.type === 'chemo') {
      for (let i = 0; i < 30; i++) {
        const th = (i / 30) * TAU + 0.1;
        const rr = R + this.d[((i * NODES / 30) | 0) % NODES] + 0.5;
        const wv = Math.sin(t * 1.6 + i * 2.1) * 0.10;
        const len = 7 + 3 * Math.sin(i * 1.9);
        g.moveTo(Math.cos(th) * rr, Math.sin(th) * rr);
        g.quadraticCurveTo(Math.cos(th + wv * 0.5) * (rr + len * 0.55), Math.sin(th + wv * 0.5) * (rr + len * 0.55), Math.cos(th + wv) * (rr + len), Math.sin(th + wv) * (rr + len));
      }
      g.stroke({ width: 0.9 * px, color: ink, alpha: 0.5, cap: 'round' });
    }
    // псевдоподии фагоцита
    for (let i = this.phagos.length - 1; i >= 0; i--) {
      const p = this.phagos[i]; p.t += dt;
      if (p.t > 0.55) { this.phagos.splice(i, 1); continue; }
      const u = p.t / 0.55;
      const ext = u < 0.4 ? smooth(u / 0.4) : 1 - smooth((u - 0.4) / 0.6);
      const dx = p.tx - this.cx, dy = p.ty - this.cy, dl = Math.hypot(dx, dy) || 1;
      const ux = dx / dl, uy = dy / dl;
      const len = Math.min(dl - R, R * 1.5) * ext;
      const sx = ux * R * 0.9, sy = uy * R * 0.9;
      const ex = ux * (R * 0.9 + Math.max(0, len)), ey = uy * (R * 0.9 + Math.max(0, len));
      g.moveTo(sx, sy); g.lineTo(ex, ey);
      g.stroke({ width: R * 0.30 * (1 - 0.3 * u), color: colN, alpha: 0.35, cap: 'round' });
      g.moveTo(sx, sy); g.lineTo(ex, ey);
      g.stroke({ width: R * 0.30 * (1 - 0.3 * u) + 2.2 * px, color: ink, alpha: 0.18, cap: 'round' });
    }
  }
}

function owner2hex(o) { return o >= 0 ? PAL.strain[o] : PAL.neutral; }
function smooth(x) { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }
function mulberry(a) {
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
