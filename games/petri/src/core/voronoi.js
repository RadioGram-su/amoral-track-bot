// Взвешенная диаграмма Вороного (power diagram): расстояние² − вес.
// Считается растром на сетке низкого разрешения; пересчёт — только при изменении уровней.
import { WORLD_W, WORLD_H, WEIGHT_K, LEVEL_RADIUS, TYPES } from './balance.js';

export const GRID_RES = 5; // единиц мира на пиксель поля
export const GRID_W = Math.ceil(WORLD_W / GRID_RES);
export const GRID_H = Math.ceil(WORLD_H / GRID_RES);

export function cellWeight(level, type) {
  const r = LEVEL_RADIUS[level] * (TYPES[type]?.radiusMul || 1);
  return WEIGHT_K * r * r;
}

// owner[i] = индекс клетки (Uint8) для пикселя; area[c] = доля площади чашки
export function createDiagram(res = GRID_RES) {
  const nx = Math.ceil(WORLD_W / res), ny = Math.ceil(WORLD_H / res);
  return {
    nx, ny, res,
    owner: new Uint8Array(nx * ny),
    area: new Float32Array(64),
    count: new Uint32Array(64),
  };
}

// xs, ys, ws — массивы координат и весов клеток (длина n)
export function buildDiagram(diag, xs, ys, ws, n) {
  const { nx, ny, res, owner, count, area } = diag;
  count.fill(0);
  for (let j = 0; j < ny; j++) {
    const py = (j + 0.5) * res;
    for (let i = 0; i < nx; i++) {
      const px = (i + 0.5) * res;
      let best = 0, bd = Infinity;
      for (let c = 0; c < n; c++) {
        const dx = px - xs[c], dy = py - ys[c];
        const d = dx * dx + dy * dy - ws[c];
        if (d < bd) { bd = d; best = c; }
      }
      owner[j * nx + i] = best;
      count[best]++;
    }
  }
  const total = nx * ny;
  for (let c = 0; c < n; c++) area[c] = count[c] / total;
  return diag;
}

export function diagramAt(diag, x, y) {
  let i = (x / diag.res) | 0, j = (y / diag.res) | 0;
  if (i < 0) i = 0; else if (i >= diag.nx) i = diag.nx - 1;
  if (j < 0) j = 0; else if (j >= diag.ny) j = diag.ny - 1;
  return diag.owner[j * diag.nx + i];
}
