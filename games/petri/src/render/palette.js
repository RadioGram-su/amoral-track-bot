// Палитра: лабораторные красители на светлом поле. Цвета — [r,g,b] 0..1 и css.
const hex = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];

export const CSS = {
  lampCenter: '#f3eee5',
  lampEdge: '#e2dacb',
  ink: '#23201c',
  ink2: '#6f6a60',
  neutral: '#7d8577',
  strains: ['#2d5f9e', '#c94f7c', '#c8642c', '#2e8a68'],
  // тон биоплёнки в центре колонии на свету лампы (краситель, разведённый в среде)
  tints: ['#cdd9e8', '#f1cfdc', '#f2d3bb', '#d2e6db'],
};
export const RGB = {
  lampCenter: hex(CSS.lampCenter),
  lampEdge: hex(CSS.lampEdge),
  ink: hex(CSS.ink),
  ink2: hex(CSS.ink2),
  neutral: hex(CSS.neutral),
  strains: CSS.strains.map(hex),
  tints: CSS.tints.map(hex),
};
// более тёмные версии красителя для цифр на светлом фоне
export const CSS_TEXT = ['#244d82', '#a53c63', '#a14d1f', '#226b51'];
export function strainRGB(s) { return s >= 0 ? RGB.strains[s] : RGB.neutral; }
export function mixRGB(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
