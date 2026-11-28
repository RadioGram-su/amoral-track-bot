// Обучение (препараты 1–3): подсказки появляются по месту и исчезают после выполнения.
// Тексты короткие (одна строка), пипетка указывает на достижимую цель.
const DEF = { cyst: 1.6, dividing: 0.8 };

export class Tutorial {
  constructor(level) {
    this.level = level;
    this.step = 0;
    this.done = level > 3;
    this.t = 0;
    this.t2 = 0;
    this.flags = { sent: 0, chain: false, menu: false, upgraded: false, fraction: false, ability: false };
  }
  skip() { this.done = true; this.step = 99; }

  // Возвращает {text, pipette?, highlight?:'fraction'|'ability'|'speed'} для текущего состояния
  update(dt, g) {
    if (this.done) return null;
    this.t += dt;
    const sim = g.sim, hs = g.human;
    const mine = sim.cells.filter((c) => c.owner === hs);
    const neutral = sim.cells.filter((c) => c.owner < 0);
    // самая дешёвая цель: сколько микробов реально нужно принести (гарнизон × защита + 2)
    const cheapest = () => {
      let best = null;
      for (const m of mine) for (const n of neutral) {
        const need = Math.ceil(n.garrison * (DEF[n.type] || 1)) + 2;
        const d = Math.hypot(m.x - n.x, m.y - n.y);
        const key = need + d / 400;
        if (!best || key < best.key) best = { from: m, to: n, need, key };
      }
      return best;
    };
    const L = this.level;
    if (L === 1) {
      if (this.step === 0) {
        if (this.flags.sent >= 1) { this.step = 1; this.t = 0; }
        const p = cheapest();
        const send = p ? Math.floor(p.from.garrison * g.fraction) : 0;
        const pip = p ? { x0: p.from.x, y0: p.from.y, x1: p.to.x, y1: p.to.y } : null;
        if (p && send < p.need) return { text: 'Клетка крепкая: выбери долю 75 %', highlight: 'fraction', pipette: pip };
        return { text: 'Свайп от своей клетки к соседней', pipette: pip };
      }
      if (this.step === 1) {
        const rich = mine.slice().sort((a, b) => b.garrison - a.garrison)[0];
        if (this.flags.menu || this.t > 40) { this.step = 2; this.t = 0; }
        else if (this.t < 5) return { text: 'Микробы поплыли — ускорь время ×2', highlight: 'speed' };
        else if (!rich || rich.garrison < 20) return { text: 'Клетка копит микробов: ждём 20' };
        return { text: 'Тап по своей клетке — меню роста', pipette: rich ? { x0: rich.x, y0: rich.y, x1: rich.x, y1: rich.y, tap: true } : null };
      }
      if (this.step === 2) {
        if (this.flags.upgraded || this.t > 25) { this.step = 3; this.t = 0; this.flags.fraction = false; }
        return { text: 'Выбери «Рост»: полная клетка не растёт' };
      }
      if (this.step === 3) {
        if (this.flags.fraction || this.t > 14) { this.step = 4; this.t = 0; }
        return { text: 'Внизу — доля отправляемых микробов', highlight: 'fraction' };
      }
      if (this.step === 4) {
        if (this.t > 6) this.done = true;
        return { text: 'Захвати все клетки чужого штамма' };
      }
    }
    if (L === 2) {
      if (this.step === 0) {
        if (mine.length < 2) return { text: 'Расширяйся: вторая клетка даст цепь' };
        this.t2 += dt;
        if (this.flags.chain) { this.step = 1; this.t = 0; }
        if (this.t2 > 90) this.done = true;
        const a = mine.slice().sort((x, y) => y.garrison - x.garrison);
        const tgt = (() => { let best = null, bd = 1e9; for (const n of sim.cells) { if (n.owner === hs) continue; const d = Math.hypot(n.x - a[0].x, n.y - a[0].y); if (d < bd) { bd = d; best = n; } } return best; })();
        return { text: 'Цепь: через свои клетки — к цели', pipette: tgt ? { x0: a[1].x, y0: a[1].y, x1: tgt.x, y1: tgt.y } : null };
      }
      if (this.step === 1) { if (this.t > 4) this.done = true; return { text: 'Клетки цепи выпустили микробов разом' }; }
    }
    if (L === 3) {
      if (this.step === 0) {
        if (this.flags.ability) { this.step = 1; this.t = 0; }
        if (this.t > 150) this.done = true;
        const s = sim.strains[hs];
        if (s.nutrient < 25) return { text: 'Питание копится с площади колоний' };
        return { text: 'Тап по «Токсин», затем по чужой клетке', highlight: 'ability' };
      }
      if (this.step === 1) { if (this.t > 4) this.done = true; return { text: 'Клетка мутнеет: не растёт и не стреляет' }; }
    }
    return null;
  }
}
