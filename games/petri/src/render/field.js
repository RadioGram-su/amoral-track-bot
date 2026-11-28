// Колонии: растр диаграммы Вороного → цветная биоплёнка с органичными краями (domain warp),
// линии демаркации между врагами, волна прокрашивания (диффузия красителя) после захвата.
import { GW, GH, GRID } from '../core/balance.js';
import { makeRng } from '../core/rng.js';
import { createNoise2D } from 'simplex-noise';
import { dye, INK } from './palette.js';

export function makeField(seed) {
  const canvas = document.createElement('canvas');
  canvas.width = GW;
  canvas.height = GH;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(GW, GH);
  const rng = makeRng(seed ^ 0x51ed270b);
  const n2 = createNoise2D(() => rng.next());
  const N = GW * GH;
  const warpX = new Float32Array(N);
  const warpY = new Float32Array(N);
  const fine = new Float32Array(N);
  for (let gy = 0; gy < GH; gy++) {
    for (let gx = 0; gx < GW; gx++) {
      const x = gx * GRID;
      const y = gy * GRID;
      const i = gy * GW + gx;
      warpX[i] = n2(x * 0.011, y * 0.011) * 15 + n2(x * 0.04, y * 0.04) * 4;
      warpY[i] = n2(x * 0.011 + 91, y * 0.011 - 37) * 15 + n2(x * 0.04 + 13, y * 0.04) * 4;
      fine[i] = 0.5 + 0.5 * n2(x * 0.09 + 7, y * 0.09 - 3);
    }
  }
  return { canvas, ctx, img, warpX, warpY, fine, noise: n2, waves: [], lastT: -1, lastDirty: -1 };
}

// Пишет поле в canvas. st — состояние матча, fieldState — из makeField.
export function paintField(f, st) {
  const region = st.colony.map;
  const owner = (i) => (region[i] >= 0 ? st.cells[region[i]].owner : -1);
  const data = f.img.data;
  const waves = f.waves;
  for (let gy = 0; gy < GH; gy++) {
    for (let gx = 0; gx < GW; gx++) {
      const i = gy * GW + gx;
      const o = i;
      const x = gx * GRID + GRID / 2;
      const y = gy * GRID + GRID / 2;
      const wx = x + f.warpX[i];
      const wy = y + f.warpY[i];
      const gx2 = Math.min(GW - 1, Math.max(0, Math.floor(wx / GRID)));
      const gy2 = Math.min(GH - 1, Math.max(0, Math.floor(wy / GRID)));
      const ow = owner(gy2 * GW + gx2);
      const p = o * 4;
      if (ow < 0) {
        data[p + 3] = 0;
        data[p] = data[p + 1] = data[p + 2] = 0;
        continue;
      }
      let c = dye(ow);
      let a = 0.36 * (0.82 + 0.18 * f.fine[i]);
      // Прокрашивание: тёмный фронт диффузии, гаснущий со временем.
      for (let k = 0; k < waves.length; k++) {
        const wv = waves[k];
        if (wv.s !== ow) continue;
        const dx = x - wv.x;
        const dy = y - wv.y;
        const d = Math.hypot(dx, dy) + f.fine[i] * 30;
        const front = wv.r;
        const edge = Math.abs(d - front);
        if (d < front + 40) {
          const k2 = Math.max(0, 1 - edge / 34) * wv.fade;
          c = mixC(c, [40, 30, 60], k2 * 0.7);
          a += k2 * 0.25;
        }
      }
      // Демаркация: граница между разными врагами — тонкая тушь.
      const right = gx < GW - 1 ? owner(i + 1) : -1;
      const down = gy < GH - 1 ? owner(i + GW) : -1;
      if ((right >= 0 && right !== ow) || (down >= 0 && down !== ow)) {
        c = mixC(c, INK, 0.7);
        a = Math.min(0.9, a + 0.28);
      }
      data[p] = c[0];
      data[p + 1] = c[1];
      data[p + 2] = c[2];
      data[p + 3] = Math.round(255 * Math.min(1, a));
    }
  }
  f.ctx.putImageData(f.img, 0, 0);
}

function mixC(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
