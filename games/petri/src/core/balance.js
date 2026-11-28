// Все числа баланса — здесь. Ядро нигде не хардкодит правила.
export const WORLD_W = 1000;
export const WORLD_H = 1800;
export const DT = 1 / 60;

// Уровни клетки (индекс = уровень)
export const CAP = [0, 40, 70, 110];
export const UPGRADE_COST = [0, 20, 40];      // стоимость перехода с уровня L → L+1
export const LEVEL_GROWTH = [0, 1.0, 1.2, 1.4];
export const LEVEL_RADIUS = [0, 34, 42, 50];
export const SWELL = 0.20;                    // набухание радиуса до +20% при полном гарнизоне
export const WEIGHT_K = 2.5;                  // вес power-диаграммы = K * r²
export const UPGRADE_TIME = 3.0;              // митоз, с
export const SPEC_COST = 30;
export const MIN_CELL_DIST = 150;

export const TYPES = {
  normal:     { id: 0, name: 'Обычная',      growth: 1.0, def: 1.0, speed: 1.0, focus: 260, radiusMul: 1.0 },
  cyst:       { id: 1, name: 'Циста',        growth: 0.6, def: 1.6, speed: 1.0, focus: 260, radiusMul: 1.08 },
  dividing:   { id: 2, name: 'Делящаяся',    growth: 1.8, def: 0.8, speed: 1.0, focus: 260, radiusMul: 0.96 },
  flagellate: { id: 3, name: 'Жгутиковая',   growth: 0.9, def: 1.0, speed: 1.6, focus: 260, radiusMul: 1.0 },
  chemo:      { id: 4, name: 'Хеморецептор', growth: 0.8, def: 1.0, speed: 1.0, focus: 420, radiusMul: 1.0 },
};
export const TYPE_ORDER = ['normal', 'cyst', 'dividing', 'flagellate', 'chemo'];

export const SPECS = {
  none:     { id: 0 },
  phago:    { id: 1, name: 'Фагоцит',  period: 0.8, range: 160 },
  capsule:  { id: 2, name: 'Капсула',  def: 2.0, growthMul: 1.5 },
  symbiont: { id: 3, name: 'Симбионт', range: 300, boost: 0.25 },
};
export const SPEC_ORDER = ['none', 'phago', 'capsule', 'symbiont'];

export const MICROBE = {
  speed: 90,
  emitRate: 10,        // микробов/с из клетки
  maxCount: 2600,
  meleeDist: 6.5,      // расстояние лизиса при встрече
  brownian: 14,
};

export const BASE_FOCUS = 260;
export const NUTRIENT_CAP = 100;
export const NUTRIENT_PERIOD = 5;
export const NUTRIENT_PER_2PCT = 1;

export const ABILITIES = {
  toxin:      { id: 'toxin',      name: 'Токсин',            cost: 25, cd: 20, dur: 6, target: 'enemyCell' },
  antibiotic: { id: 'antibiotic', name: 'Антибиотик',        cost: 40, cd: 30, r: 180, killMic: 0.35, killGar: 0.20, spread: 1.3, target: 'point' },
  nutrient:   { id: 'nutrient',   name: 'Питательная капля', cost: 30, cd: 25, amount: 25, overCap: 25, target: 'ownCell' },
  viscosity:  { id: 'viscosity',  name: 'Вязкость',          cost: 50, cd: 45, dur: 5, slow: 3, target: 'none' },
};
export const ABILITY_ORDER = ['toxin', 'antibiotic', 'nutrient', 'viscosity'];

// Сложность ИИ
export const DIFFICULTY = {
  easy:   { name: 'Лёгкий',  interval: 1.6, noise: 0.35, ability: 0.15, growth: 1.0,  marginAdd: 0.30, maxOps: 1, react: 0.5 },
  medium: { name: 'Средний', interval: 1.15, noise: 0.15, ability: 0.55, growth: 1.0,  marginAdd: 0.08, maxOps: 2, react: 0.8 },
  hard:   { name: 'Сложный', interval: 0.85, noise: 0.05, ability: 0.95, growth: 1.1,  marginAdd: 0.0,  maxOps: 3, react: 1.0 },
};

// Характеры штаммов
export const CHARACTERS = {
  predator:   { name: 'Хищник',      margin: 1.15, reserveMul: 0.45, reserveMin: 3,  sendFrac: 0.80, upFill: 0.97, intervalMul: 0.80, expand: 0.9, enemyBias: 1.35, fightBias: 0.0, patience: 1.0 },
  colonizer:  { name: 'Колонизатор', margin: 1.35, reserveMul: 1.0, reserveMin: 5,  sendFrac: 0.90, upFill: 0.82, intervalMul: 1.10, expand: 1.5, enemyBias: 0.95, fightBias: 0.0, patience: 1.0 },
  scavenger:  { name: 'Падальщик',   margin: 1.20, reserveMul: 0.7, reserveMin: 4,  sendFrac: 0.85, upFill: 0.9, intervalMul: 0.95, expand: 1.0, enemyBias: 1.1,  fightBias: 1.0, patience: 1.0 },
  passive:    { name: 'Пассивный',   margin: 9.0,  reserveMul: 2.0, reserveMin: 10, sendFrac: 0.0,  upFill: 0.85, intervalMul: 2.0,  expand: 0.0, enemyBias: 0.0,  fightBias: 0.0, patience: 0.0, passive: true },
};
export const CHARACTER_ORDER = ['predator', 'colonizer', 'scavenger'];

export const MAP_SIZES = { s: [10, 13], m: [14, 18], l: [19, 24] };
export const LIMIT_TIME = 20 * 60; // игровых секунд до «ничьей» в симуляциях
