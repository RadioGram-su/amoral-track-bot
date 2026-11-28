// Все числа баланса в одном месте. Единицы: мировые (поле 1000×1800), время — секунды.

export const W = 1000;
export const H = 1800;
export const DT = 1 / 60;          // фиксированный шаг симуляции
export const GRID = 8;             // шаг растра колоний (ед.)
export const GW = W / GRID;        // 125
export const GH = H / GRID;        // 225

export const CELL = {
  cap: [0, 40, 70, 110],           // вместимость гарнизона по уровню
  upgradeCost: [0, 20, 40],        // цена «Рост» с уровня L (индекс = уровень)
  specCost: 30,                    // специализация (один раз, уровень 3)
  growPerLevel: 0.2,               // +20% роста за каждый уровень выше первого
  radius: [0, 36, 40, 44],         // радиус мембраны по уровню (ед.)
  swell: 0.25,                     // набухание от заполненности до +25%
  neutralGarrison: [0, 5, 15, 30], // гарнизон нейтральной клетки по уровню
  emitRate: 10,                    // микробов в секунду из мембраны
  overflow: 25,                    // питательная капля: сверх вместимости до +25
  capsuleDef: 2,                   // капсула: защита ×2
  capsuleGrow: 1.5,                // капсула: рост гарнизона +50%
  symbiontRange: 300,              // симбионт: радиус связи
  symbiontBonus: 1.25,             // симбионт: +25% роста связанным клеткам
  colonyWeight: (lvl) => 1400 * lvl * lvl, // вес в диаграмме Вороного (power diagram)
  startGarrison: 3,
};

export const TYPES = {
  normal:     { name: 'Обычная',      grow: 1.0, def: 1.0 },
  cyst:       { name: 'Циста',        grow: 0.6, def: 1.6 },
  dividing:   { name: 'Делящаяся',    grow: 1.8, def: 0.8 },
  flagellate: { name: 'Жгутиковая',   grow: 0.9, def: 1.0, speed: 1.6 },
  chemo:      { name: 'Хеморецептор', grow: 0.8, def: 1.0, focus: 420 },
};

export const SPECS = {
  phago:    { name: 'Фагоцит' },
  capsule:  { name: 'Капсула' },
  symbiont: { name: 'Симбионт' },
};

export const MICROBE = {
  speed: 90,            // ед/с
  maxAccel: 320,        // ограничение ускорения (плавность)
  inertia: 3.0,         // как быстро скорость догоняет желаемую
  brownian: 40,         // броуновское дрожание (ед/с²)
  sepRadius: 9,
  flockRadius: 30,
  cohesionRadius: 42,
  lysisDist: 6,         // встречные стайки лопаются при сближении
  life: 28,             // с, потом микроб гибнет в среде
  obstacleMargin: 14,
  phagoRange: 160,
  phagoCooldown: 0.8,
  bucket: 30,           // шаг пространственного хеша
};

export const FOCUS = { radius: 260 };   // радиус фокуса вокруг своих клеток

export const NUTRITION = { tickSec: 5, perPct: 2, max: 100 };

export const ABILITIES = {
  toxin:      { name: 'Токсин',            cost: 25, cd: 20, dur: 6 },
  antibiotic: { name: 'Антибиотик',        cost: 40, cd: 30, radius: 180, microbeKill: 0.35, garrisonKill: 0.2, delay: 0.45 },
  nutrient:   { name: 'Питательная капля', cost: 30, cd: 25, add: 25 },
  viscosity:  { name: 'Вязкость',          cost: 50, cd: 45, dur: 5, factor: 1 / 3 },
};

// Характеры ИИ. attackMargin — запас захвата прогноза; attackShare — доля гарнизона в удар.
export const CHARACTERS = {
  predator:  { name: 'Хищник',       minSource: 0.50, openAt: 80, attackMargin: 0.08, attackShare: 0.9,  upgradeReserve: 25, hotBonus: 1.0, passive: false, minScore: 0.10, desc: 'частые атаки, мало роста' },
  colonizer: { name: 'Колонизатор',  minSource: 0.50, openAt: 80, attackMargin: 0.15, attackShare: 0.85, upgradeReserve: 6,  hotBonus: 1.0, passive: false, minScore: 0.14, desc: 'рост и оборона, редкие мощные удары' },
  scavenger: { name: 'Падальщик',    minSource: 0.50, openAt: 80, attackMargin: 0.12, attackShare: 0.85, upgradeReserve: 14, hotBonus: 1.5, passive: false, minScore: 0.12, desc: 'добивает ослабленных и того, кто только что воевал' },
  passive:   { name: 'Пассивный',    minSource: 1.0,  openAt: 0, attackMargin: 1.0,  attackShare: 0,    upgradeReserve: 8,  hotBonus: 1.0, passive: true,  minScore: 99,   desc: 'растёт и защищается, не атакует' },
};

export const DIFFICULTY = {
  easy:   { name: 'Лёгкий',   period: [1.4, 1.8], err: 0.20, abilityChance: 0.25, growth: 1.0, extraMargin: 0.25 },
  medium: { name: 'Средний',  period: [1.2, 1.6], err: 0.10, abilityChance: 0.7,  growth: 1.0, extraMargin: 0.0 },
  hard:   { name: 'Сложный',  period: [0.8, 1.2], err: 0.03, abilityChance: 1.0,  growth: 1.1, extraMargin: 0.0 },
};

// Затяжной бой: после 15 игровых минут без исхода решает площадь колоний (ничья при равенстве).
// Правило нужно, потому что два равных штамма могут бесконечно перехватывать одни и те же клетки.
export const TIME_LIMIT_SEC = 900;
export const PLAYER = 0;           // индекс штамма игрока
