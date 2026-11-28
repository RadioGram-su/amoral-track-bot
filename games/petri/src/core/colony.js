// Колонии = взвешенная диаграмма Вороного (power diagram) на растре GRID.
import { GRID, GW, GH, CELL } from './balance.js';

// Пересчёт карты областей: region[idx] = индекс клетки-владельца области (или -1).
export function recomputeColony(cells, nStrains, out) {
  const n = cells.length;
  const px = new Float64Array(n);
  const py = new Float64Array(n);
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    px[i] = cells[i].x;
    py[i] = cells[i].y;
    w[i] = CELL.colonyWeight(cells[i].level);
  }
  const counts = new Array(nStrains).fill(0);
  const map = out.map;
  for (let gy = 0; gy < GH; gy++) {
    const y = gy * GRID + GRID / 2;
    for (let gx = 0; gx < GW; gx++) {
      const x = gx * GRID + GRID / 2;
      let best = Infinity;
      let bi = -1;
      for (let i = 0; i < n; i++) {
        const dx = x - px[i];
        const dy = y - py[i];
        const v = dx * dx + dy * dy - w[i];
        if (v < best) {
          best = v;
          bi = i;
        }
      }
      const id = gy * GW + gx;
      map[id] = bi;
      if (bi >= 0 && cells[bi].owner >= 0) counts[cells[bi].owner]++;
    }
  }
  out.counts = counts;
  return out;
}

export function makeColony() {
  return { map: new Int16Array(GW * GH).fill(-1), counts: [], total: GW * GH };
}
