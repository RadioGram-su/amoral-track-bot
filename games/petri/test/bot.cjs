// Тестовый бот: играет только через window.__game.state и window.__game.command (как игрок).
// Экспортируется строкой, чтобы его можно было и вставить в страницу, и проверить в Node.
function petriBot(g) {
  const DEF = { normal: 1, cyst: 1.6, divider: 0.8, flagellar: 1, chemo: 1 };
  const GROW = { normal: 1, cyst: 0.6, divider: 1.8, flagellar: 0.9, chemo: 0.8 };
  const LG = [0, 1, 1.2, 1.44], CAP = [0, 40, 70, 110], UP = [0, 20, 40];
  const s = g.state;
  if (s.screen !== 'game' || s.result) return;
  const mine = s.cells.filter((c) => c.owner === 0);
  if (!mine.length) return;
  const inc = {}, own = {};
  for (const w of s.swarms) { if (w.strain === 0) own[w.to] = (own[w.to] || 0) + w.count; else inc[w.to] = (inc[w.to] || 0) + w.count; }
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const def = (c) => (DEF[c.type] || 1) * (c.spec === 'capsule' ? 2 : 1);
  const avail = {};
  for (const c of mine) {
    // резерв против соседних вражеских клеток
    let threat = 0;
    for (const o of s.cells) if (o.owner > 0) { const d = dist(o, c); if (d < 520) threat += o.garrison * (1 - d / 520); }
    avail[c.id] = Math.floor(c.garrison - c.out - Math.max(2, (inc[c.id] || 0) / def(c) * 1.1, threat * 1.2 / def(c)));
  }
  // оборона: подкрепления к клетке под угрозой
  for (const c of mine) {
    const need = (inc[c.id] || 0) / def(c) - c.garrison - (own[c.id] || 0) + 3;
    if (need <= 0) continue;
    let left = need;
    for (const h of mine.filter((o) => o !== c && avail[o.id] > 3 && dist(o, c) < 650).sort((a, b) => dist(a, c) - dist(b, c))) {
      const k = Math.min(avail[h.id], Math.ceil(left));
      g.command({ type: 'send', from: [h.id], to: c.id, count: k });
      avail[h.id] -= k; left -= k;
      if (left <= 0) break;
    }
  }
  // рост, когда клетка полна и в безопасности
  for (const c of mine) {
    if (c.upgrading || c.level >= 3 || inc[c.id]) continue;
    if (c.garrison >= CAP[c.level] * 0.9 && c.garrison - UP[c.level] >= 8) { g.command({ type: 'upgrade', cell: c.id, kind: 'level' }); avail[c.id] -= UP[c.level]; }
  }
  // атаки: дешёвые и близкие цели в первую очередь, удар сразу с нескольких клеток
  const targets = s.cells.filter((c) => c.owner !== 0).map((t) => {
    const near = mine.reduce((a, b) => (dist(a, t) < dist(b, t) ? a : b));
    const eta = dist(near, t) / 90;
    let cost = t.garrison * def(t) + (t.owner > 0 ? (GROW[t.type] || 1) * LG[t.level] * eta * def(t) + 4 : 2) - (own[t.id] || 0);
    for (const o of s.cells) if (o.owner === t.owner && t.owner > 0 && o.id !== t.id && dist(o, t) < 400) cost += o.garrison * 0.15;
    const val = (GROW[t.type] || 1) * LG[t.level] * (t.owner > 0 ? 1.6 : 1.2);
    return { t, cost, score: val / (Math.max(cost, 1) + dist(near, t) / 70) };
  }).filter((x) => x.cost > 0).sort((a, b) => b.score - a.score);
  for (const { t, cost } of targets) {
    const src = mine.filter((c) => avail[c.id] >= 4).sort((a, b) => dist(a, t) - dist(b, t)).slice(0, 4);
    let sum = 0; const use = [];
    for (const c of src) { use.push(c); sum += avail[c.id]; if (sum >= cost * 1.2 + 3) break; }
    if (sum < cost * 1.2 + 3) continue;
    let left = Math.ceil(cost * 1.2 + 3);
    for (const c of use) {
      const k = Math.min(avail[c.id], left);
      if (k <= 0) break;
      g.command({ type: 'send', from: [c.id], to: t.id, count: k });
      avail[c.id] -= k; left -= k;
    }
  }
}
module.exports = { petriBot };
