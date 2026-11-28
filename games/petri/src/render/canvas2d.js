// Canvas 2D-фоллбэк, если WebGL недоступен: проще, но в том же стиле (светлое поле, красители, фазовый контур).
import { CSS, RGB, strainRGB } from './palette.js';

const TAU = Math.PI * 2;
const rgba = (c, a) => `rgba(${(c[0] * 255) | 0},${(c[1] * 255) | 0},${(c[2] * 255) | 0},${a.toFixed(3)})`;

export class CanvasRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.kind = 'canvas';
    this.ctx = canvas.getContext('2d');
    this.colCanvas = document.createElement('canvas');
    this.fogCanvas = document.createElement('canvas');
    this.tmp = document.createElement('canvas');
    this.small = document.createElement('canvas');
    this.colVersion = -1;
    this.quality = 2;
  }
  setQuality(q) { this.quality = q; }
  resize(w, h) {
    this.tmp.width = w; this.tmp.height = h;
    this.small.width = Math.max(2, Math.round(w / 6)); this.small.height = Math.max(2, Math.round(h / 6));
  }

  buildColony(col) {
    const cv = this.colCanvas;
    if (cv.width !== col.gw || cv.height !== col.gh) { cv.width = col.gw; cv.height = col.gh; }
    const ctx = cv.getContext('2d');
    if (!this.colImg || this.colImg.width !== col.gw || this.colImg.height !== col.gh) this.colImg = ctx.createImageData(col.gw, col.gh);
    const img = this.colImg;
    const d = col.data, o = img.data;
    for (let i = 0; i < col.gw * col.gh; i++) {
      let best = -1, bv = -1, sec = -1;
      for (let s = 0; s < 4; s++) { const v = d[i * 4 + s] / 127.5 - 1; if (v > bv) { sec = bv; bv = v; best = s; } else if (v > sec) sec = v; }
      if (bv <= 0) { o[i * 4 + 3] = 0; continue; }
      const c = RGB.tints[best];
      const ring = Math.exp(-bv * 22);
      let a = Math.min(1, bv / 0.05) * (0.8 + 0.1 * ring);
      let r = c[0], g = c[1], b = c[2];
      if (sec > -0.002 && bv - sec < 0.012) { r = g = b = 0.14; a = 0.32; }
      o[i * 4] = r * 255; o[i * 4 + 1] = g * 255; o[i * 4 + 2] = b * 255; o[i * 4 + 3] = a * 255;
    }
    ctx.putImageData(img, 0, 0);
    this.colVersion = col.version;
  }

  render(scene, view, alpha) {
    const ctx = this.ctx;
    const sim = scene.sim;
    const W = this.canvas.width, H = this.canvas.height;
    const dpr = W / view.cssW;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const g = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.hypot(W, H) * 0.55);
    g.addColorStop(0, CSS.lampCenter); g.addColorStop(1, CSS.lampEdge);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const k = view.scale * dpr;
    ctx.setTransform(k, 0, 0, k, (view.ox + scene.tremble.x) * dpr, (view.oy + scene.tremble.y) * dpr);
    const col = scene.colony;
    if (this.colVersion !== col.version || this.colRef !== col) { this.colRef = col; this.buildColony(col); }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.colCanvas, -5, -5, col.gw * 10, col.gh * 10);
    // облачка лизиса
    for (const p of scene.puffs) {
      const r = 2.4 + 6.5 * Math.sqrt(p.t);
      const a = 0.4 * p.k * (2.4 * 2.4 * 2.2) / (r * r + 7);
      ctx.fillStyle = rgba(strainRGB(p.s), Math.min(0.5, a));
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
    }
    // клетки
    for (const b of scene.bodies) {
      const c = sim.cells[b.id];
      const colr = c.owner >= 0 ? scene.cellColor(b) : RGB.neutral;
      const pts = b.pts, M = b.M;
      ctx.beginPath();
      ctx.moveTo(pts[0], pts[1]);
      for (let j = 1; j < M; j++) ctx.lineTo(pts[2 * j], pts[2 * j + 1]);
      ctx.closePath();
      if (c.spec === 'capsule') { ctx.lineWidth = b.R * 0.5; ctx.strokeStyle = rgba(colr, 0.08); ctx.stroke(); }
      ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.stroke();
      ctx.fillStyle = rgba(colr, c.owner >= 0 ? 0.26 + 0.12 * b.toxinVis : 0.06); ctx.fill();
      ctx.lineWidth = c.type === 'divider' ? 1.1 : 1.6; ctx.strokeStyle = c.owner >= 0 ? 'rgba(35,32,28,0.75)' : 'rgba(35,32,28,0.5)'; ctx.stroke();
      if (c.type === 'cyst') { ctx.save(); ctx.translate(b.x, b.y); ctx.scale(0.9, 0.9); ctx.translate(-b.x, -b.y); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(35,32,28,0.4)'; ctx.stroke(); ctx.restore(); }
      // ядро и органеллы
      const lvl = c.level;
      const nr = b.R * (0.27 + 0.035 * lvl);
      ctx.fillStyle = rgba(colr, c.owner >= 0 ? 0.55 : 0.18);
      ctx.beginPath(); ctx.arc(b.x + b.nuc.x * b.R, b.y + b.nuc.y * b.R, nr, 0, TAU); ctx.fill();
      ctx.lineWidth = 0.9; ctx.strokeStyle = 'rgba(35,32,28,0.45)'; ctx.stroke();
      ctx.fillStyle = 'rgba(35,32,28,0.55)';
      ctx.beginPath(); ctx.arc(b.x + b.nuc.x * b.R + 2, b.y + b.nuc.y * b.R - 1, nr * 0.25, 0, TAU); ctx.fill();
      const nOrg = [0, 6, 9, 13][lvl];
      for (let i = 0; i < nOrg; i++) {
        const o = b.organelles[i];
        const x = b.x + Math.cos(o.a) * o.r * b.R, y = b.y + Math.sin(o.a) * o.r * b.R;
        ctx.fillStyle = o.kind === 1 ? 'rgba(255,255,255,0.6)' : rgba(colr, 0.7);
        ctx.beginPath(); ctx.arc(x, y, o.kind === 1 ? 2.6 : 1.5, 0, TAU); ctx.fill();
      }
      if (c.type === 'flagellar') {
        ctx.strokeStyle = 'rgba(35,32,28,0.5)'; ctx.lineWidth = 0.9;
        for (let j = 0; j < 4; j++) {
          const a = j * 1.57 + b.id;
          const r0 = b.radiusAt(a);
          ctx.beginPath();
          for (let s = 0; s <= 12; s++) {
            const t = s / 12, rr = r0 + t * 28, w = Math.sin(t * 9 - b.flagPh) * t * 4;
            const x = b.x + Math.cos(a) * rr - Math.sin(a) * w, y = b.y + Math.sin(a) * rr + Math.cos(a) * w;
            if (s) ctx.lineTo(x, y); else ctx.moveTo(x, y);
          }
          ctx.stroke();
        }
      }
    }
    // микробы
    const n = sim.mhi;
    for (let i = 0; i < n; i++) {
      if (!sim.malive[i]) continue;
      let x = sim.mx[i], y = sim.my[i];
      if (i < scene.prevHi && scene.seen[i] === sim.mid[i]) { x = scene.px[i] + (x - scene.px[i]) * alpha; y = scene.py[i] + (y - scene.py[i]) * alpha; }
      const f = scene.fogFade(x, y, sim.ms[i]);
      if (f < 0.05) continue;
      const a = scene.ang[i];
      ctx.save(); ctx.translate(x, y); ctx.rotate(a);
      ctx.globalAlpha = f;
      ctx.fillStyle = rgba(strainRGB(sim.ms[i]), 0.85);
      ctx.beginPath(); ctx.ellipse(0, 0, 6, 2.4, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(35,32,28,0.5)'; ctx.lineWidth = 0.7;
      ctx.beginPath(); ctx.moveTo(-6, 0); ctx.quadraticCurveTo(-9, Math.sin(scene.ph[i]) * 2.5, -12, 0); ctx.stroke();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    // эффекты способностей
    for (const r of scene.rings) {
      const e = Math.min(1, r.t / 0.75);
      ctx.strokeStyle = `rgba(255,255,255,${0.6 * (1 - r.t / 2.6)})`; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(r.x, r.y, 180 * (1 - (1 - e) * (1 - e)), 0, TAU); ctx.stroke();
    }
    for (const d of scene.drops) {
      const p = Math.min(1, d.t / d.fall);
      ctx.strokeStyle = `rgba(35,32,28,${0.2 + 0.4 * p})`; ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(d.x, d.y, 60 - 30 * p, 0, TAU); ctx.fill(); ctx.stroke();
    }
    // пузырьки
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const d of scene.decor) {
      if (d.kind !== 'bubble') continue;
      const x = ((d.u % 1) + 1) % 1 * view.cssW, y = ((d.v % 1) + 1) % 1 * view.cssH;
      const r = 30 * d.s * view.scale;
      ctx.lineWidth = r * 0.25; ctx.strokeStyle = 'rgba(35,32,28,0.45)';
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fill();
    }
    // туман: размытая копия поверх областей вне фокуса
    if (scene.fogOn) {
      const sm = this.small, sctx = sm.getContext('2d');
      sctx.imageSmoothingEnabled = true;
      sctx.drawImage(this.canvas, 0, 0, sm.width, sm.height);
      const t = this.tmp, tctx = t.getContext('2d');
      tctx.globalCompositeOperation = 'source-over';
      tctx.clearRect(0, 0, t.width, t.height);
      tctx.imageSmoothingEnabled = true;
      tctx.imageSmoothingQuality = 'high';
      tctx.filter = 'blur(5px)';
      tctx.drawImage(sm, 0, 0, t.width, t.height);
      tctx.filter = 'none';
      tctx.fillStyle = 'rgba(240,235,226,0.18)'; tctx.fillRect(0, 0, t.width, t.height);
      // маска: альфа = 1 − фокус
      const fc = this.fogCanvas;
      if (fc.width !== col.fw || fc.height !== col.fh) { fc.width = col.fw; fc.height = col.fh; }
      const fctx = fc.getContext('2d');
      if (!this.fogImg || this.fogImg.width !== col.fw || this.fogImg.height !== col.fh) this.fogImg = fctx.createImageData(col.fw, col.fh);
      const img = this.fogImg;
      for (let i = 0; i < col.fw * col.fh; i++) { img.data[i * 4 + 3] = 255 - col.fogBytes[i]; }
      fctx.putImageData(img, 0, 0);
      tctx.globalCompositeOperation = 'destination-in';
      tctx.setTransform(view.scale * dpr * 20, 0, 0, view.scale * dpr * 20, view.ox * dpr - 10 * view.scale * dpr, view.oy * dpr - 10 * view.scale * dpr);
      tctx.drawImage(fc, 0, 0);
      tctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(t, 0, 0);
    }
    // виньетка
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.45, W / 2, H / 2, Math.hypot(W, H) * 0.6);
    v.addColorStop(0, 'rgba(60,50,40,0)'); v.addColorStop(1, 'rgba(60,50,40,0.16)');
    ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  }
}
