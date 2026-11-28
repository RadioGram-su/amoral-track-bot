// Красители штаммов и тушь. Окраска полупрозрачная, режим наложения — multiply (как настоящий краситель).
export const INK = [35, 32, 28];           // #23201c — тушь
export const INK_SOFT = [111, 106, 96];    // #6f6a60
export const PAPER = [243, 238, 229];      // #f3eee5 — центр лампы
export const PAPER_EDGE = [226, 218, 203]; // #e2dacb — края
export const BG = '#f1ebe0';
// 0 — метиленовый синий (игрок), далее — эозин, сафранин (охра), малахитовый зелёный.
// Проверено scripts/validate_palette.js (dataviz): все проверки PASS, нормальное зрение ΔE ≥ 15.
export const DYES = [
  [45, 95, 158],
  [207, 83, 121],
  [184, 116, 31],
  [46, 138, 104],
];
export const NEUTRAL_OLIVE = [125, 133, 119]; // #7d8577
// Нейтральные клетки (owner < 0) — серо-оливковые, не четвёртый краситель.
export const dye = (s) => (s < 0 ? NEUTRAL_OLIVE : DYES[((s % 4) + 4) % 4]);
export const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
