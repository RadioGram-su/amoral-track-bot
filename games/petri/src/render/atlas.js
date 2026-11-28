// Атлас спрайтов, нарисованный кодом при запуске. Каждый спрайт — три маски:
// R — плотность красителя (тонируется цветом штамма), G — тёмный контур (тушь), B — светлый ореол фазового контраста.
const TAU = Math.PI * 2;

function srand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rodPath(ctx, x0, y0, len, w) {
  const r = w / 2;
  ctx.beginPath();
  ctx.moveTo(x0 + r, y0 - r);
  ctx.lineTo(x0 + len - r, y0 - r);
  ctx.arc(x0 + len - r, y0, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(x0 + r, y0 + r);
  ctx.arc(x0 + r, y0, r, Math.PI / 2, Math.PI * 1.5);
  ctx.closePath();
}

// описания спрайтов: размер в px атласа, мировой размер, опорная точка (в px), рисовалки по каналам
function defs() {
  const D = [];
  const PX = 4; // px атласа на мировую единицу для мелочи
  // микроб: тело-палочка + окрашенный жгутик (~1.4 длины тела, 8 фаз биения), смотрит вдоль +x
  for (let f = 0; f < 8; f++) {
    D.push({
      name: 'microbe' + f, w: 112, h: 30, ux: 84, uy: 15, scale: PX,
      draw(ctx, ch) {
        const bx = 64, by = 15, len = 40, wd = 15;
        const flag = (lw, alpha) => {
          const ph = (f / 8) * TAU;
          let px = bx + 2, py = by;
          for (let i = 1; i <= 48; i++) {
            const t = i / 48;
            const x = bx + 2 - t * 58;
            const y = by + Math.sin(t * 10.5 - ph) * (0.8 + t * 5.5);
            ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(x, y);
            ctx.lineWidth = lw * (1 - t * 0.55); ctx.lineCap = 'round'; ctx.strokeStyle = `rgba(255,255,255,${alpha})`; ctx.stroke();
            px = x; py = y;
          }
        };
        if (ch === 'dye') {
          rodPath(ctx, bx, by, len, wd);
          const g = ctx.createLinearGradient(bx, 0, bx + len, 0);
          // биполярное окрашивание: полюса гуще
          g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.22, 'rgba(255,255,255,0.62)');
          g.addColorStop(0.5, 'rgba(255,255,255,0.5)'); g.addColorStop(0.78, 'rgba(255,255,255,0.62)'); g.addColorStop(1, 'rgba(255,255,255,0.95)');
          ctx.fillStyle = g; ctx.fill();
          flag(2.6, 0.6);
        } else if (ch === 'ink') {
          rodPath(ctx, bx, by, len, wd);
          ctx.lineWidth = 2.2; ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.stroke();
          flag(1.2, 0.3);
        } else {
          rodPath(ctx, bx - 3, by, len + 6, wd + 7);
          ctx.filter = 'blur(2.4px)'; ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.fill(); ctx.filter = 'none';
        }
      },
    });
  }
  // маленький микроб внутри клетки
  D.push({ name: 'inner', w: 28, h: 14, ux: 14, uy: 7, scale: PX, draw(ctx, ch) {
    rodPath(ctx, 4, 7, 20, 8);
    if (ch === 'dye') { ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fill(); }
    else if (ch === 'ink') { ctx.lineWidth = 1.2; ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.stroke(); }
  } });
  // гранула
  D.push({ name: 'granule', w: 20, h: 20, ux: 10, uy: 10, scale: PX, draw(ctx, ch) {
    ctx.beginPath(); ctx.arc(10, 10, ch === 'halo' ? 7 : 3.6, 0, TAU);
    if (ch === 'dye') { ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fill(); }
    else if (ch === 'ink') { ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.fill(); }
    else { ctx.filter = 'blur(1.5px)'; ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fill(); ctx.filter = 'none'; }
  } });
  // вакуоль: светлая внутри, тонкий тёмный край
  D.push({ name: 'vacuole', w: 36, h: 36, ux: 18, uy: 18, scale: PX, draw(ctx, ch) {
    if (ch === 'ink') { ctx.beginPath(); ctx.arc(18, 18, 12, 0, TAU); ctx.lineWidth = 1.6; ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.stroke(); }
    else if (ch === 'halo') { ctx.beginPath(); ctx.arc(18, 18, 10.5, 0, TAU); const g = ctx.createRadialGradient(15, 15, 1, 18, 18, 11); g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(1, 'rgba(255,255,255,0.45)'); ctx.fillStyle = g; ctx.fill(); }
  } });
  // палочковидная органелла
  D.push({ name: 'rod', w: 30, h: 14, ux: 15, uy: 7, scale: PX, draw(ctx, ch) {
    rodPath(ctx, 4, 7, 22, 8);
    if (ch === 'dye') { ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.fill(); }
    else if (ch === 'ink') { ctx.lineWidth = 1.1; ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.stroke(); }
  } });
  // ядра трёх уровней сложности
  for (let L = 1; L <= 3; L++) {
    D.push({ name: 'nucleus' + L, w: 96, h: 96, ux: 48, uy: 48, scale: 4, draw(ctx, ch) {
      const rnd = srand(L * 31);
      const R = 36;
      const shape = () => {
        ctx.beginPath();
        for (let i = 0; i <= 48; i++) {
          const a = (i / 48) * TAU;
          const lob = L === 3 ? 0.09 * Math.cos(3 * a + 0.6) + 0.04 * Math.cos(5 * a) : L === 2 ? 0.06 * Math.cos(2 * a) + 0.025 * Math.cos(5 * a + 1) : 0.04 * Math.cos(2 * a + 0.4) + 0.025 * Math.cos(3 * a);
          const r = R * (1 + lob);
          const x = 48 + Math.cos(a) * r, y = 48 + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.closePath();
      };
      if (ch === 'dye') {
        shape(); ctx.fillStyle = 'rgba(255,255,255,0.72)'; ctx.fill();
        // хроматин: мелкие сгустки
        ctx.save(); shape(); ctx.clip();
        for (let i = 0; i < 70 + L * 30; i++) {
          const a = rnd() * TAU, r = Math.sqrt(rnd()) * R;
          ctx.beginPath(); ctx.arc(48 + Math.cos(a) * r, 48 + Math.sin(a) * r, 1.2 + rnd() * 2.6, 0, TAU);
          ctx.fillStyle = `rgba(255,255,255,${0.15 + rnd() * 0.3})`; ctx.fill();
        }
        // ядрышки
        const nn = L;
        for (let i = 0; i < nn; i++) {
          const a = i * 2.3 + 0.7, r = nn === 1 ? 11 : 13;
          ctx.beginPath(); ctx.arc(48 + Math.cos(a) * r, 48 + Math.sin(a) * r, 8 - L, 0, TAU);
          ctx.fillStyle = 'rgba(255,255,255,1)'; ctx.fill();
        }
        ctx.restore();
      } else if (ch === 'ink') {
        shape(); ctx.lineWidth = 2.2; ctx.strokeStyle = 'rgba(255,255,255,0.65)'; ctx.stroke();
        for (let i = 0; i < L; i++) {
          const a = i * 2.3 + 0.7, r = L === 1 ? 11 : 13;
          ctx.beginPath(); ctx.arc(48 + Math.cos(a) * r, 48 + Math.sin(a) * r, 8 - L, 0, TAU);
          ctx.lineWidth = 1.4; ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.stroke();
        }
      } else {
        ctx.save(); ctx.translate(48, 48); ctx.scale(1.12, 1.12); ctx.translate(-48, -48); shape(); ctx.restore();
        ctx.lineWidth = 5; ctx.filter = 'blur(2px)'; ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.stroke(); ctx.filter = 'none';
      }
    } });
  }
  // пузырёк воздуха под покровным стеклом: толстый тёмный край, светлое нутро, блик
  D.push({ name: 'bubble', w: 168, h: 168, ux: 84, uy: 84, scale: 2, draw(ctx, ch) {
    const c = 84, R = 74, wd = 15;
    if (ch === 'ink') {
      // толстое кольцо: резкий наружный край, мягкий внутренний
      const g = ctx.createRadialGradient(c, c, R - wd - 6, c, c, R);
      g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.3, 'rgba(255,255,255,0.55)');
      g.addColorStop(0.75, 'rgba(255,255,255,0.92)'); g.addColorStop(0.97, 'rgba(255,255,255,0.8)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.beginPath(); ctx.arc(c, c, R, 0, TAU); ctx.arc(c, c, R - wd - 6, 0, TAU, true); ctx.fillStyle = g; ctx.fill();
    } else if (ch === 'halo') {
      ctx.beginPath(); ctx.arc(c, c, R - wd - 2, 0, TAU);
      const g = ctx.createRadialGradient(c - 8, c - 10, 4, c, c, R - wd);
      g.addColorStop(0, 'rgba(255,255,255,0.75)'); g.addColorStop(1, 'rgba(255,255,255,0.3)');
      ctx.fillStyle = g; ctx.fill();
      ctx.beginPath(); ctx.ellipse(c - 20, c - 22, 15, 8, -0.75, 0, TAU); ctx.filter = 'blur(2px)'; ctx.fillStyle = 'rgba(255,255,255,1)'; ctx.fill(); ctx.filter = 'none';
      ctx.beginPath(); ctx.arc(c, c, R + 3, 0, TAU); ctx.lineWidth = 4; ctx.filter = 'blur(2.5px)'; ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.stroke(); ctx.filter = 'none';
    }
  } });
  // пылинки
  for (let k = 0; k < 3; k++) D.push({ name: 'dust' + k, w: 40, h: 40, ux: 20, uy: 20, scale: 3, draw(ctx, ch) {
    const rnd = srand(100 + k);
    ctx.beginPath();
    const n = 9, R = 6 + k * 3;
    for (let i = 0; i <= n; i++) { const a = (i / n) * TAU, r = R * (0.6 + rnd() * 0.6); const x = 20 + Math.cos(a) * r, y = 20 + Math.sin(a) * r; if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
    ctx.closePath();
    if (ch === 'ink') { ctx.filter = 'blur(1.2px)'; ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fill(); ctx.filter = 'none'; }
    else if (ch === 'halo') { ctx.lineWidth = 4; ctx.filter = 'blur(2.5px)'; ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.stroke(); ctx.filter = 'none'; }
  } });
  // волокно
  D.push({ name: 'fiber', w: 320, h: 40, ux: 160, uy: 20, scale: 2, draw(ctx, ch) {
    const rnd = srand(7);
    ctx.beginPath();
    let y = 20;
    for (let i = 0; i <= 64; i++) { const x = 8 + i * 4.75; y += (rnd() - 0.5) * 2.2; y = Math.max(10, Math.min(30, y)); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
    if (ch === 'ink') { ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.filter = 'blur(0.8px)'; ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.stroke(); ctx.filter = 'none'; }
    else if (ch === 'halo') { ctx.lineWidth = 7; ctx.lineCap = 'round'; ctx.filter = 'blur(2.5px)'; ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.stroke(); ctx.filter = 'none'; }
  } });
  // царапина на стекле
  D.push({ name: 'scratch', w: 320, h: 12, ux: 160, uy: 6, scale: 2, draw(ctx, ch) {
    ctx.beginPath(); ctx.moveTo(4, 7); ctx.quadraticCurveTo(160, 4, 316, 6);
    if (ch === 'halo') { ctx.lineWidth = 1.6; ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.stroke(); }
    else if (ch === 'ink') { ctx.lineWidth = 0.8; ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.translate(0, 1.5); ctx.stroke(); ctx.setTransform(1, 0, 0, 1, 0, 0); }
  } });
  // облачко красителя (лизис) — мягкий гауссиан
  D.push({ name: 'puff', w: 64, h: 64, ux: 32, uy: 32, scale: 2, draw(ctx, ch) {
    if (ch !== 'dye') return;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 31);
    for (let i = 0; i <= 8; i++) { const t = i / 8; g.addColorStop(t, `rgba(255,255,255,${Math.exp(-t * t * 4.5).toFixed(3)})`); }
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  } });
  // мениск растекающейся капли: тёмная кромка и светлая полоса внутри (в мировых ед.: R=118)
  D.push({ name: 'ring', w: 256, h: 256, ux: 128, uy: 128, scale: 1, draw(ctx, ch) {
    if (ch === 'ink') { ctx.beginPath(); ctx.arc(128, 128, 118, 0, TAU); ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(255,255,255,1)'; ctx.stroke(); }
    else if (ch === 'halo') { ctx.beginPath(); ctx.arc(128, 128, 113.5, 0, TAU); ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(255,255,255,1)'; ctx.stroke(); }
  } });
  // прозрачная капля с бликом
  D.push({ name: 'drop', w: 128, h: 128, ux: 64, uy: 64, scale: 2, draw(ctx, ch) {
    ctx.beginPath(); ctx.arc(64, 64, 54, 0, TAU);
    if (ch === 'ink') {
      const g = ctx.createRadialGradient(64, 64, 40, 64, 64, 56);
      g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.85, 'rgba(255,255,255,0.5)'); g.addColorStop(1, 'rgba(255,255,255,0.75)');
      ctx.fillStyle = g; ctx.fill();
    } else if (ch === 'halo') {
      const g = ctx.createRadialGradient(54, 50, 2, 64, 64, 54);
      g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.6, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0.15)');
      ctx.fillStyle = g; ctx.fill();
      ctx.beginPath(); ctx.ellipse(46, 42, 12, 7, -0.6, 0, TAU); ctx.filter = 'blur(1.5px)'; ctx.fillStyle = 'rgba(255,255,255,1)'; ctx.fill(); ctx.filter = 'none';
    }
  } });
  // длинный жгутик клетки (8 фаз): окрашен, к концу тоньше; мировая длина 40 ед. (масштабируется по R)
  for (let f = 0; f < 8; f++) D.push({ name: 'flag' + f, w: 160, h: 40, ux: 2, uy: 20, scale: 4, draw(ctx, ch) {
    const ph = (f / 8) * TAU;
    const pts = [];
    for (let i = 0; i <= 60; i++) { const t = i / 60; pts.push([2 + t * 150, 20 + Math.sin(t * 15.7 - ph) * (0.8 + t * 9)]); }
    const stroke = (w0, w1, alpha, blur) => {
      if (blur) ctx.filter = `blur(${blur}px)`;
      for (let i = 1; i < pts.length; i++) {
        const t = i / pts.length;
        ctx.beginPath(); ctx.moveTo(pts[i - 1][0], pts[i - 1][1]); ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.lineWidth = w0 + (w1 - w0) * t; ctx.lineCap = 'round'; ctx.strokeStyle = `rgba(255,255,255,${alpha})`; ctx.stroke();
      }
      ctx.filter = 'none';
    };
    if (ch === 'dye') stroke(11, 5, 0.85, 0);
    else if (ch === 'ink') stroke(2.4, 1.2, 0.5, 0);
    else stroke(16, 8, 0.3, 2);
  } });
  // ресничка (щетинка хеморецептора)
  D.push({ name: 'cilium', w: 28, h: 12, ux: 1, uy: 6, scale: 4, draw(ctx, ch) {
    if (ch === 'halo') return;
    ctx.beginPath(); ctx.moveTo(2, 6); ctx.quadraticCurveTo(14, 3.5, 26, 6); ctx.lineCap = 'round';
    ctx.lineWidth = ch === 'dye' ? 6 : 1.6; ctx.strokeStyle = `rgba(255,255,255,${ch === 'dye' ? 0.85 : 0.5})`; ctx.stroke();
  } });
  // тонкая линия (нити симбионта, веретено)
  D.push({ name: 'line', w: 32, h: 8, ux: 0, uy: 4, scale: 4, draw(ctx, ch) {
    if (ch === 'ink') { ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.fillRect(0, 3.2, 32, 1.6); }
    else if (ch === 'dye') { ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.fillRect(0, 2, 32, 4); }
    else { ctx.filter = 'blur(1.5px)'; ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.fillRect(0, 1, 32, 6); ctx.filter = 'none'; }
  } });
  // мягкое пятно
  D.push({ name: 'soft', w: 32, h: 32, ux: 16, uy: 16, scale: 4, draw(ctx, ch) {
    if (ch === 'dye') { const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 15); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, 32, 32); }
    else if (ch === 'ink') { ctx.beginPath(); ctx.arc(16, 16, 9, 0, TAU); ctx.lineWidth = 1.2; ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.stroke(); }
  } });
  // крошечная вспышка лопания (тонкое кольцо)
  D.push({ name: 'pop', w: 32, h: 32, ux: 16, uy: 16, scale: 4, draw(ctx, ch) {
    if (ch !== 'ink') return;
    ctx.beginPath(); ctx.arc(16, 16, 12, 0, TAU); ctx.lineWidth = 1.4; ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.stroke();
  } });
  return D;
}

export function buildAtlas() {
  const SIZE = 1024;
  const list = defs();
  // упаковка полками
  let x = 2, y = 2, rowH = 0;
  for (const d of list) {
    if (x + d.w + 2 > SIZE) { x = 2; y += rowH + 3; rowH = 0; }
    d.x = x; d.y = y; x += d.w + 3; rowH = Math.max(rowH, d.h);
  }
  const H = 1 << Math.ceil(Math.log2(y + rowH + 4));
  const mk = () => { const c = document.createElement('canvas'); c.width = SIZE; c.height = H; return c; };
  const chans = { dye: mk(), ink: mk(), halo: mk() };
  for (const [ch, cv] of Object.entries(chans)) {
    const ctx = cv.getContext('2d');
    for (const d of list) {
      ctx.save();
      ctx.beginPath(); ctx.rect(d.x, d.y, d.w, d.h); ctx.clip();
      ctx.translate(d.x, d.y);
      d.draw(ctx, ch);
      ctx.restore();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
  }
  const out = mk();
  const octx = out.getContext('2d');
  const img = octx.createImageData(SIZE, H);
  const a = chans.dye.getContext('2d').getImageData(0, 0, SIZE, H).data;
  const b = chans.ink.getContext('2d').getImageData(0, 0, SIZE, H).data;
  const c = chans.halo.getContext('2d').getImageData(0, 0, SIZE, H).data;
  const o = img.data;
  for (let i = 0; i < o.length; i += 4) {
    o[i] = a[i + 3]; o[i + 1] = b[i + 3]; o[i + 2] = c[i + 3];
    o[i + 3] = Math.max(a[i + 3], b[i + 3], c[i + 3]);
  }
  octx.putImageData(img, 0, 0);
  const sprites = {};
  for (const d of list) {
    sprites[d.name] = {
      u0: d.x / SIZE, v0: d.y / H, u1: (d.x + d.w) / SIZE, v1: (d.y + d.h) / H,
      w: d.w / d.scale, h: d.h / d.scale, px: d.ux / d.scale, py: d.uy / d.scale,
    };
  }
  return { canvas: out, data: img, width: SIZE, height: H, sprites, channels: chans };
}
