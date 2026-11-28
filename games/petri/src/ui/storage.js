// Сохранения: localStorage с защитой — игра обязана работать и без хранилища.
const KEY = 'petri.sonnet.v1';
let mem = null;
const defaults = () => ({ cleared: {}, settings: { sound: true, vibrate: true }, quick: { seed: '', enemies: 1, difficulty: 'medium', fog: false, size: 'm' }, bestQuick: null });

export function loadSave() {
  if (mem) return mem;
  let data = null;
  try { const raw = localStorage.getItem(KEY); if (raw) data = JSON.parse(raw); } catch (e) { data = null; }
  const d = defaults();
  if (data && typeof data === 'object') {
    for (const [k, v] of Object.entries(data.cleared || {})) if (v && Number.isFinite(v.stars) && Number.isFinite(v.best)) d.cleared[k] = { stars: v.stars | 0, best: v.best | 0 };
    Object.assign(d.settings, data.settings || {});
    Object.assign(d.quick, data.quick || {});
    d.bestQuick = data.bestQuick ?? null;
  }
  mem = d;
  return mem;
}
export function writeSave() {
  try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch (e) { /* хранилище недоступно */ }
}
export function recordResult(level, stars, time) {
  const s = loadSave();
  const prev = s.cleared[level] || { stars: 0, best: 0 };
  s.cleared[level] = { stars: Math.max(prev.stars, stars), best: prev.best ? Math.min(prev.best, Math.round(time)) : Math.round(time) };
  writeSave();
  return prev;
}
export function unlockedUpTo() {
  const s = loadSave();
  let n = 1;
  while (s.cleared[n]) n++;
  return Math.min(15, n);
}
