// Туман войны = вне фокуса. Фокус: свои колонии + радиус 260 вокруг своих клеток (хеморецептор — 420).
import { FOCUS, TYPES, GW, GH, GRID } from './balance.js';

export function inFocus(st, s, x, y) {
  if (!st.fog) return true;
  for (const c of st.cells) {
    if (c.owner !== s) continue;
    const r = c.type === 'chemo' ? TYPES.chemo.focus : FOCUS.radius;
    const dx = x - c.x;
    const dy = y - c.y;
    if (dx * dx + dy * dy <= r * r) return true;
  }
  const gx = Math.min(GW - 1, Math.max(0, Math.floor(x / GRID)));
  const gy = Math.min(GH - 1, Math.max(0, Math.floor(y / GRID)));
  const reg = st.colony.map[gy * GW + gx];
  return reg >= 0 && st.cells[reg].owner === s;
}
