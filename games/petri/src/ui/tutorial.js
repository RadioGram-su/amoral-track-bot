// Обучение (препараты 1–3): подсказки появляются по месту и исчезают после выполнения.
export class Tutorial {
  constructor(level) {
    this.level = level;
    this.step = 0;
    this.done = level > 3;
    this.t = 0;
    this.flags = { sent: 0, chain: false, menu: false, upgraded: false, fraction: false, ability: false };
    this.endShown = 0;
  }
  skip() { this.done = true; this.step = 99; }

  // Возвращает {text, pipette?, highlight?:'fraction'|'ability'} для текущего состояния
  update(dt, g) {
    if (this.done) return null;
    this.t += dt;
    const sim = g.sim, hs = g.human;
    const mine = sim.cells.filter((c) => c.owner === hs);
    const neutral = sim.cells.filter((c) => c.owner < 0);
    const nearestNeutral = () => {
      let best = null, bd = 1e9;
      for (const m of mine) for (const n of neutral) { const d = Math.hypot(m.x - n.x, m.y - n.y); if (d < bd) { bd = d; best = { from: m, to: n }; } }
      return best;
    };
    const L = this.level;
    if (L === 1) {
      if (this.step === 0) {
        if (this.flags.sent >= 1) { this.step = 1; this.t = 0; }
        const p = nearestNeutral();
        return { text: 'Проведи пальцем от своей клетки к соседней', pipette: p ? { x0: p.from.x, y0: p.from.y, x1: p.to.x, y1: p.to.y } : null };
      }
      if (this.step === 1) {
        if (this.flags.menu) { this.step = 2; this.t = 0; }
        else if (this.t < 4) return { text: 'Микробы поплыли. Подожди — клетка растёт сама' };
        const rich = mine.slice().sort((a, b) => b.garrison - a.garrison)[0];
        return { text: 'Тап по своей клетке открывает меню', pipette: rich ? { x0: rich.x, y0: rich.y, x1: rich.x, y1: rich.y, tap: true } : null };
      }
      if (this.step === 2) {
        if (this.flags.upgraded) { this.step = 3; this.t = 0; this.flags.fraction = false; }
        return { text: 'Выбери «Рост»: клетка поделится и станет сильнее' };
      }
      if (this.step === 3) {
        if (this.flags.fraction || this.t > 14) { this.step = 4; this.t = 0; }
        return { text: 'Внизу — доля микробов, которую отправляешь', highlight: 'fraction' };
      }
      if (this.step === 4) {
        if (this.t > 6) this.done = true;
        return { text: 'Захвати все клетки чужого штамма' };
      }
    }
    if (L === 2) {
      if (this.step === 0) {
        if (this.flags.chain) { this.step = 1; this.t = 0; }
        if (this.t > 40) this.done = true;
        const a = mine.slice().sort((x, y) => y.garrison - x.garrison);
        let ptr = null;
        if (a.length >= 2) {
          const tgt = (() => { let best = null, bd = 1e9; for (const n of sim.cells) { if (n.owner === hs) continue; const d = Math.hypot(n.x - a[0].x, n.y - a[0].y); if (d < bd) { bd = d; best = n; } } return best; })();
          if (tgt) ptr = { x0: a[1].x, y0: a[1].y, x1: tgt.x, y1: tgt.y };
        }
        return { text: 'Цепь: веди палец через несколько своих клеток и закончи на цели', pipette: ptr };
      }
      if (this.step === 1) { if (this.t > 4) this.done = true; return { text: 'Все выбранные клетки выпустили микробов разом' }; }
    }
    if (L === 3) {
      if (this.step === 0) {
        if (this.flags.ability) { this.step = 1; this.t = 0; }
        if (this.t > 60) this.done = true;
        const s = sim.strains[hs];
        if (s.nutrient < 25) return { text: 'Питание копится с площади колоний. Скоро хватит на токсин', highlight: null };
        return { text: 'Тап по «Токсин», затем по чужой клетке — она на 6 с перестанет расти', highlight: 'ability' };
      }
      if (this.step === 1) { if (this.t > 4) this.done = true; return { text: 'Цитоплазма мутнеет: клетка не растёт и не выпускает микробов' }; }
    }
    return null;
  }
}
