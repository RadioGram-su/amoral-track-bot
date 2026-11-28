// Раскладка экрана: где чашка (мир 1000×H) на экране, и пересчёт координат.
export const HUD_TOP = 54;
export const HUD_BOTTOM = 106;

export const SIDE_HUD = 214;
// низкий ландшафт: нижняя панель HUD уезжает в правую колонку (см. style.css, тот же медиа-запрос)
export const LANDSCAPE_MQ = '(orientation: landscape) and (max-height: 600px)';
export function isSideLayout() {
  try { return typeof window !== 'undefined' && window.matchMedia && window.matchMedia(LANDSCAPE_MQ).matches; } catch (e) { return false; }
}
function field(cssW, cssH, safeTop = 0, safeBottom = 0, override = null) {
  if (override) return { top: override.top, bottom: override.bottom, left: 8, fw: cssW - 16, fh: cssH - override.top - override.bottom };
  const side = isSideLayout();
  // снизу под чашкой — полоса 22 px для шкалы «10 мкм» и подписи объектива
  const top = HUD_TOP + safeTop, bottom = (side ? 30 : HUD_BOTTOM + 22) + safeBottom;
  return { top, bottom, left: 8, fw: cssW - 16 - (side ? SIDE_HUD : 0), fh: cssH - top - bottom };
}

// Высота чашки — всего два варианта (1800 и 1500 для коротких экранов): один и тот же сид даёт
// одинаковую чашку почти на всех телефонах, а симуляции баланса считаются на тех же 1800.
export function worldHeightFor(cssW, cssH) {
  const { fw, fh } = field(cssW, cssH);
  const ideal = (1000 * fh) / Math.max(1, fw);
  return ideal < 1600 ? 1500 : 1800;
}

export class View {
  constructor() {
    this.cssW = 1; this.cssH = 1; this.dpr = 1;
    this.worldH = 1800;
    this.scale = 0.39; this.ox = 0; this.oy = 0;
    this.safeTop = 0; this.safeBottom = 0;
  }
  resize(cssW, cssH, dpr, worldH, insets = {}) {
    this.cssW = cssW; this.cssH = cssH; this.dpr = dpr;
    if (worldH) this.worldH = worldH;
    this.safeTop = insets.top || 0; this.safeBottom = insets.bottom || 0;
    const { top, fw, fh, left } = field(cssW, cssH, this.safeTop, this.safeBottom, this.override);
    this.scale = Math.min(fw / 1000, fh / this.worldH);
    this.ox = left + (fw - 1000 * this.scale) / 2;
    this.oy = top + (fh - this.worldH * this.scale) / 2;
  }
  // мир → css px
  sx(x) { return this.ox + x * this.scale; }
  sy(y) { return this.oy + y * this.scale; }
  // css px → мир
  wx(px) { return (px - this.ox) / this.scale; }
  wy(py) { return (py - this.oy) / this.scale; }
}
