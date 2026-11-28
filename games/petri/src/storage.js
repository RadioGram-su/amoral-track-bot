// Сохранения: localStorage. Каждое чтение и запись — в try/catch; без хранилища игра работает в памяти.
const KEY = 'petri.v1';
const DEFAULTS = {
  settings: { sound: true, haptics: true },
  campaign: { stars: [], best: [] },
  quick: { best: {}, last: { seed: '1', enemies: 1, difficulty: 'medium', fog: false, size: 18 } },
};
let mem = null;

function clone(o) {
  return JSON.parse(JSON.stringify(o));
}

export function data() {
  if (mem) return mem;
  let parsed = null;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) parsed = JSON.parse(raw);
  } catch (e) {
    parsed = null;
  }
  mem = Object.assign(clone(DEFAULTS), parsed || {});
  mem.settings = Object.assign({}, DEFAULTS.settings, mem.settings || {});
  return mem;
}

export function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(data()));
  } catch (e) {
    // Хранилища нет — играем без сохранения.
  }
}

export function reset() {
  mem = clone(DEFAULTS);
  save();
}
