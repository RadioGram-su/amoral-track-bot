// Бот для автотеста: играет только через команды (как игрок). Чистая функция: state → список команд.
// mem — изменяемая память бота между вызовами ({sent:{цель:время}}).
function botDecide(state, mem) {
  const cmds = [];
  const t = state.t;
  mem.sent = mem.sent || {};
  const cells = state.cells;
  const mine = cells.filter((c) => c.owner === 0);
  const CAP = [0, 40, 70, 110], UP = [0, 20, 40];
  const DEF = { cyst: 1.6, dividing: 0.8 };
  const used = new Set();
  // кандидаты по близости к фронту
  const spare = (m) => m.garrison - (m.level >= 2 ? 10 : 7);
  for (const m of mine.slice().sort((a, b) => b.garrison - a.garrison)) {
    if (m.up) continue;
    // экономика: апгрейд, когда клетка почти полна
    if (m.level < 3 && m.garrison >= UP[m.level] + 10 && m.garrison > CAP[m.level] * 0.88) { cmds.push({ type: 'upgrade', cell: m.id }); continue; }
    if (m.level === 3 && !m.spec && m.garrison >= 45) { cmds.push({ type: 'spec', cell: m.id, spec: 'capsule' }); continue; }
    const sp = spare(m);
    if (sp < 5) continue;
    let best = null, bs = -1e9;
    for (const c of cells) {
      if (c.owner === 0 || used.has(c.id)) continue;
      if (mem.sent[c.id] !== undefined && t - mem.sent[c.id] < 16) continue;
      const d = Math.hypot(c.x - m.x, c.y - m.y);
      const growth = c.owner > 0 ? (DEF[c.type] ? 1 : 1) * (d / 90) : 0;
      const need = (c.garrison + growth + 2) * (DEF[c.type] || 1) * (c.owner > 0 ? 1.3 : 1.15) + 2;
      if (sp * 0.9 < need) continue;
      const sc = (c.owner >= 0 ? 1.25 : 1.0) * 100 / (need + 12) - d / 500;
      if (sc > bs) { bs = sc; best = c; }
    }
    if (best) {
      const need = Math.ceil((best.garrison + 2) * (DEF[best.type] || 1) * 1.3 + 3);
      const send = Math.min(sp, Math.max(need, 6));
      cmds.push({ type: 'send', from: [m.id], to: best.id, frac: Math.min(1, (send + 0.01) / m.garrison) });
      mem.sent[best.id] = t; used.add(best.id);
    }
  }
  return cmds;
}
if (typeof module !== 'undefined') module.exports = { botDecide };
