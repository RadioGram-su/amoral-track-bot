// Раскладка экрана: где чашка (мир 1000×H) на экране, и пересчёт координат.
export const HUD_TOP = 54;
export const HUD_BOTTOM = 92;

export function worldHeightFor(cssW, cssH) {
  const fw = cssW - 16, fh = cssH - HUD_TOP - HUD_BOTTOM;
  const h = Math.round((1000 * fh) / Math.max(1, fw) / 50) * 50;
  return Math.max(1300, Math.min(2000, h));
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
    const top = HUD_TOP + this.safeTop, bottom = HUD_BOTTOM + this.safeBottom;
    const fw = cssW - 16, fh = cssH - top - bottom;
    this.scale = Math.min(fw / 1000, fh / this.worldH);
    this.ox = (cssW - 1000 * this.scale) / 2;
    this.oy = top + (fh - this.worldH * this.scale) / 2;
  }
  // мир → css px
  sx(x) { return this.ox + x * this.scale; }
  sy(y) { return this.oy + y * this.scale; }
  // css px → мир
  wx(px) { return (px - this.ox) / this.scale; }
  wy(py) { return (py - this.oy) / this.scale; }
}
