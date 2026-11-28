// Кампания «15 препаратов» — только данные + сборка конфигурации симуляции.
import { hashSeed } from './rng.js';

const T1 = ['normal'];
const T2 = ['normal', 'cyst'];
const T3 = ['normal', 'cyst', 'divider'];
const T4 = ['normal', 'cyst', 'divider', 'chemo'];
const T5 = ['normal', 'cyst', 'divider', 'chemo', 'flagellar'];

const A0 = [];
const A1 = ['toxin'];
const A2 = ['toxin', 'nutrient'];
const A3 = ['toxin', 'antibiotic', 'nutrient'];
const A4 = ['toxin', 'antibiotic', 'nutrient', 'viscosity'];

const e = (personality, difficulty, extra = {}) => ({ personality, difficulty, ...extra });

export const CAMPAIGN = [
  { n: 1, title: 'Первое окрашивание', note: 'Один пассивный штамм. Научись выпускать микробов.', mapSeed: 1101, cells: 8, enemies: [e('passive', 'easy')], fog: false, types: T1, abilities: A0, specs: false, par: 150, tutorial: 'basics', unlock: 'Свайп от своей клетки — выпуск микробов. Тап — рост.' },
  { n: 2, title: 'Цепь клеток', note: 'Проведи пальцем через несколько своих клеток.', mapSeed: 1217, cells: 10, enemies: [e('colonizer', 'easy', { growthMul: 0.85 })], fog: false, types: T2, abilities: A0, specs: false, par: 210, tutorial: 'chain', unlock: 'Новый тип: циста — толстая стенка, защита ×1.6.' },
  { n: 3, title: 'Токсин', note: 'Первая способность — останови рост врага.', mapSeed: 1333, cells: 11, enemies: [e('predator', 'easy', { growthMul: 0.85 })], fog: false, types: T2, abilities: A1, specs: false, par: 230, tutorial: 'ability', unlock: 'Способность: токсин.' },
  { n: 4, title: 'Специализация', note: 'Клетка третьего уровня выбирает судьбу.', mapSeed: 1409, cells: 12, enemies: [e('scavenger', 'easy', { growthMul: 0.9 })], fog: false, types: T3, abilities: A2, specs: true, par: 300, unlock: 'Делящаяся клетка, специализации и питательная капля.' },
  { n: 5, title: 'Два штамма', note: 'Эозин и сафранин делят чашку — и тебя.', mapSeed: 1531, cells: 14, enemies: [e('colonizer', 'easy', { growthMul: 0.7 }), e('predator', 'easy', { growthMul: 0.7 })], fog: false, types: T3, abilities: A2, specs: true, par: 320 },
  { n: 6, title: 'Вне фокуса', note: 'Дальше объектива — только размытые силуэты.', mapSeed: 1607, cells: 14, enemies: [e('predator', 'medium', { growthMul: 1.05 })], fog: true, types: T4, abilities: A3, specs: true, par: 320, unlock: 'Туман: вне фокуса гарнизоны скрыты. Хеморецептор и антибиотик.' },
  { n: 7, title: 'Жгутики', note: 'Жгутиковые клетки выпускают быстрых микробов.', mapSeed: 1723, cells: 15, enemies: [e('colonizer', 'medium', { growthMul: 0.75 }), e('scavenger', 'easy', { growthMul: 0.75 })], fog: true, types: T5, abilities: A3, specs: true, par: 360, unlock: 'Жгутиковая клетка: микробы плывут в 1.6 раза быстрее.' },
  { n: 8, title: 'Слепое пятно', note: 'Падальщик ждёт в тумане, пока ты ослабнешь.', mapSeed: 1811, cells: 16, enemies: [e('scavenger', 'medium', { growthMul: 0.87 })], fog: true, types: T5, abilities: A4, specs: true, par: 360, unlock: 'Способность: вязкость.' },
  { n: 9, title: 'Капсулы', note: 'Два опытных штамма. Береги тыл.', mapSeed: 1907, cells: 16, enemies: [e('colonizer', 'medium', { growthMul: 0.75 }), e('predator', 'medium', { growthMul: 0.75 })], fog: true, types: T5, abilities: A4, specs: true, par: 420 },
  { n: 10, title: 'Три штамма в тумане', note: 'Всё размыто, и все против всех.', mapSeed: 2003, cells: 18, enemies: [e('predator', 'easy', { growthMul: 0.9 }), e('colonizer', 'medium', { growthMul: 0.85 }), e('scavenger', 'medium', { growthMul: 0.85 })], fog: true, types: T5, abilities: A4, specs: true, par: 480 },
  { n: 11, title: 'Нашествие', note: 'Сложный хищник. Он не ждёт.', mapSeed: 2111, cells: 18, enemies: [e('predator', 'hard', { growthMul: 0.87 })], fog: true, types: T5, abilities: A4, specs: true, par: 420 },
  { n: 12, title: 'Тонкий срез', note: 'Колонизатор строит крепость, падальщик ищет щель.', mapSeed: 2203, cells: 20, enemies: [e('colonizer', 'hard', { growthMul: 0.87 }), e('scavenger', 'medium', { growthMul: 0.87 })], fog: true, types: T5, abilities: A4, specs: true, par: 480 },
  { n: 13, title: 'Симбиоз', note: 'Три штамма тянут нити друг к другу.', mapSeed: 2309, cells: 20, enemies: [e('predator', 'medium', { growthMul: 0.74 }), e('colonizer', 'medium', { growthMul: 0.74 }), e('scavenger', 'hard', { growthMul: 0.74 })], fog: true, types: T5, abilities: A4, specs: true, par: 540 },
  { n: 14, title: 'Перекрёстное окрашивание', note: 'Два сложных штамма против тебя.', mapSeed: 2411, cells: 22, enemies: [e('scavenger', 'hard', { growthMul: 0.64 }), e('predator', 'hard', { growthMul: 0.64 })], fog: true, types: T5, abilities: A4, specs: true, par: 540 },
  { n: 15, title: 'Финальный препарат', note: 'Три сложных штамма. Вся чашка против тебя.', mapSeed: 2503, cells: 24, enemies: [e('predator', 'hard', { growthMul: 0.74 }), e('colonizer', 'hard', { growthMul: 0.74 }), e('scavenger', 'hard', { growthMul: 0.74 })], fog: true, types: T5, abilities: A4, specs: true, par: 600 },
];

export const PLAYER_START = { garrison: 22 };

/** Конфигурация симуляции для препарата. attempt/seedSalt меняет поведение ИИ, но не карту. */
export function levelConfig(L, { H = 1800, seedSalt = 0 } = {}) {
  return {
    seed: hashSeed(`lvl${L.n}:${seedSalt}`),
    mapSeed: L.mapSeed,
    H,
    cells: L.cells,
    fog: L.fog,
    types: L.types,
    abilities: L.abilities,
    specs: L.specs,
    strains: [
      { kind: 'human', startGarrison: L.playerGarrison ?? PLAYER_START.garrison },
      ...L.enemies.map((x) => ({ kind: 'ai', personality: x.personality, difficulty: x.difficulty, growthMul: x.growthMul || 1, startGarrison: x.startGarrison })),
    ],
  };
}

export function starsFor(L, result, startLost) {
  if (!result || !result.playerWon) return 0;
  let s = 1;
  if (result.time <= L.par) s++;
  if (!startLost) s++;
  return s;
}
