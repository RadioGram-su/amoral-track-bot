// 15 препаратов кампании: данные уровней. Игрок — штамм 0, враги — ИИ.
import { PLAYER } from './balance.js';
import { makeRng, hashSeed } from './rng.js';

const TYPE_UNLOCK = { cyst: 3, dividing: 4, flagellate: 7, chemo: 8 };
const ABILITY_UNLOCK = { nutrient: 3, toxin: 5, antibiotic: 8, viscosity: 9 };

// Норматив «быстрее порога» для 2-й звезды (сек). Подстраивается по симуляциям баланса.
export const PAR = [240, 300, 330, 360, 390, 420, 420, 450, 480, 480, 510, 510, 540, 540, 570];

const L = (n, title, note, cells, fog, enemies) => ({ n, title, note, cells, fog, enemies, par: PAR[n - 1], seed: 'petri-prep-' + n });

export const LEVELS = [
  L(1, 'Первый мазок', 'Один пассивный штамм. Учимся выпускать стайку и растить клетку.', 8, false, [{ character: 'passive' }]),
  L(2, 'Цепочка', 'Тянем палец через свои клетки подряд.', 10, false, [{ character: 'colonizer', diff: 'easy' }]),
  L(3, 'Питание', 'Колонии кормят способности. Первая — питательная капля.', 12, false, [{ character: 'predator', diff: 'easy' }]),
  L(4, 'Деление', 'Делящиеся клетки быстро копят, но тонко защищены.', 14, false, [{ character: 'scavenger', diff: 'easy' }]),
  L(5, 'Два штамма', 'Два врага атакуют каждый по-своему. Токсин замедляет чужой рост.', 16, false, [{ character: 'predator', diff: 'easy' }, { character: 'colonizer', diff: 'easy' }]),
  L(6, 'Туман', 'Вне фокуса — размыто, чужие гарнизоны не видны.', 16, true, [{ character: 'colonizer', diff: 'medium' }]),
  L(7, 'Жгутики', 'Жгутиковые клетки выпускают стайки быстрее.', 18, false, [{ character: 'scavenger', diff: 'medium' }, { character: 'predator', diff: 'easy' }]),
  L(8, 'Хеморецептор', 'Антибиотик против скоплений. Хеморецептор видит дальше.', 18, true, [{ character: 'colonizer', diff: 'medium' }, { character: 'predator', diff: 'medium' }]),
  L(9, 'Вязкая среда', 'Вязкость тормозит чужие стайки.', 20, false, [{ character: 'predator', diff: 'medium' }, { character: 'scavenger', diff: 'medium' }]),
  L(10, 'Три штамма', 'Три штамма в тумане. Не дай им объединиться.', 20, true, [{ character: 'predator', diff: 'medium' }, { character: 'colonizer', diff: 'medium' }, { character: 'scavenger', diff: 'medium' }]),
  L(11, 'Глубокий фокус', 'Хищник на среднем, остальные — сложные.', 20, true, [{ character: 'predator', diff: 'medium' }, { character: 'colonizer', diff: 'hard' }, { character: 'scavenger', diff: 'medium' }]),
  L(12, 'Прокрашивание', 'Захваты меняют цвета колоний.', 22, true, [{ character: 'predator', diff: 'hard' }, { character: 'colonizer', diff: 'medium' }, { character: 'scavenger', diff: 'medium' }]),
  L(13, 'Сложная среда', 'Сложные штаммы, мало нейтральных клеток.', 22, true, [{ character: 'scavenger', diff: 'hard' }, { character: 'colonizer', diff: 'hard' }, { character: 'predator', diff: 'medium' }]),
  L(14, 'Ночная смена', 'Туман, вязкость и три сильных штамма.', 24, true, [{ character: 'predator', diff: 'hard' }, { character: 'scavenger', diff: 'hard' }, { character: 'colonizer', diff: 'medium' }]),
  L(15, 'Финальный препарат', 'Три штамма на Сложном против тебя. Удачи.', 24, true, [{ character: 'predator', diff: 'hard' }, { character: 'colonizer', diff: 'hard' }, { character: 'scavenger', diff: 'hard' }]),
];

export const LEVEL_COUNT = LEVELS.length;

export function unlockedTypes(n) {
  return ['normal', ...Object.keys(TYPE_UNLOCK).filter((k) => TYPE_UNLOCK[k] <= n)];
}
export function unlockedAbilities(n) {
  return Object.keys(ABILITY_UNLOCK).filter((k) => ABILITY_UNLOCK[k] <= n);
}

// human=false — игрок тоже ИИ (для симуляций баланса), диффикульти задаётся опцией.
export function campaignConfig(n, opts = {}) {
  const lv = LEVELS[n - 1];
  const playerDiff = opts.playerDiff || null;
  const strains = [{ human: opts.human !== false, character: opts.human === false ? 'colonizer' : null, diff: playerDiff }];
  for (const e of lv.enemies) strains.push({ character: e.character, diff: e.diff || null });
  return {
    seed: opts.seed ?? lv.seed,
    cells: lv.cells,
    fog: lv.fog,
    startCount: 2,
    types: unlockedTypes(n),
    abilities: unlockedAbilities(n),
    strains,
    level: lv,
  };
}

// Быстрый бой: случайная чашка по сиду, 1–3 врага, сложность, туман, размер.
export function quickConfig({ seed, enemies = 1, difficulty = 'medium', fog = false, size = 18 }) {
  const rng = makeRng(hashSeed('quick-' + seed));
  const chars = ['predator', 'colonizer', 'scavenger'];
  const strains = [{ human: true, character: null, diff: null }];
  for (let i = 0; i < enemies; i++) strains.push({ character: chars[(rng.int(3) + i) % 3], diff: difficulty });
  return {
    seed: 'quick-' + seed,
    cells: size,
    fog,
    startCount: 2,
    types: ['normal', 'cyst', 'dividing', 'flagellate', 'chemo'],
    abilities: ['nutrient', 'toxin', 'antibiotic', 'viscosity'],
    strains,
    level: null,
  };
}

export { PLAYER };
