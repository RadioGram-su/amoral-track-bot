// Камера: мировые 1000×1800 → экран. Портрет — вписываем по ширине и высоте HUD; ландшафт — поворот на 90°.
import { W, H } from '../core/balance.js';

export function makeCamera() {
  return { s: 1, rot: false, ox: 0, oy: 0, cssW: 390, cssH: 844, top: 56, bottom: 104 };
}

export function fitCamera(cam, cssW, cssH) {
  cam.cssW = cssW;
  cam.cssH = cssH;
  cam.rot = cssW > cssH * 1.25;
  if (cam.rot) {
    // Ландшафт: высота мира (1800) — по горизонтали экрана, ширина (1000) — по вертикали.
    // Внизу — место под панель способностей; поле центрируется над ней.
    cam.top = 0;
    cam.bottom = 120;
    const avail = cssH - cam.bottom;
    cam.s = Math.min(cssW / H, avail / W) * 0.94;
    cam.ox = (cssW - H * cam.s) / 2;
    cam.oy = (avail - W * cam.s) / 2;
  } else {
    cam.top = 56;
    cam.bottom = 150;
    const plateH = Math.max(120, cssH - cam.top - cam.bottom);
    cam.s = Math.min(cssW / W, plateH / H) * 0.98;
    cam.ox = (cssW - W * cam.s) / 2;
    cam.oy = cam.top + (plateH - H * cam.s) / 2;
  }
  return cam;
}

// Матрица: экран = [a c e; b d f] · мир. Для ландшафта оси переставлены.
export function worldMatrix(cam) {
  if (cam.rot) return [0, cam.s, cam.s, 0, cam.ox, cam.oy];
  return [cam.s, 0, 0, cam.s, cam.ox, cam.oy];
}

export function toScreen(cam, x, y) {
  return cam.rot
    ? { x: cam.ox + y * cam.s, y: cam.oy + x * cam.s }
    : { x: cam.ox + x * cam.s, y: cam.oy + y * cam.s };
}

export function toWorld(cam, sx, sy) {
  return cam.rot
    ? { x: (sy - cam.oy) / cam.s, y: (sx - cam.ox) / cam.s }
    : { x: (sx - cam.ox) / cam.s, y: (sy - cam.oy) / cam.s };
}

export const worldToPx = (cam, v) => v / cam.s;
