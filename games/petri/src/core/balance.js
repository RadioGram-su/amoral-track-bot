// Все числа баланса в одном месте. Симуляции (test/sim.mjs) подстраивают именно этот файл.

export const DT = 1 / 60;          // фиксированный шаг ядра
export const WORLD_W = 1000;

export const B = {
  // --- клетки ---
  capacity: [0, 40, 70, 110],      // вместимость по уровню
  levelGrowth: [0, 1.0, 1.2, 1.44],// +20% роста за уровень
  radius: [0, 40, 47, 54],         // базовый радиус клетки (мировые ед.)
  swell: 0.2,                      // набухание при полном гарнизоне (+20% радиуса)
  colonyR: [0, 165, 195, 225],     // «радиус» колонии: вес power-диаграммы = colonyR²
  neutralColonyR: [0, 120, 135, 150],
  upgradeCost: [0, 20, 40],        // 1→2, 2→3
  specCost: 30,
  upgradeTime: 3,                  // с, анимация митоза и задержка эффекта
  startGarrison: 20,
  maxGarrison: 999,
  overflowNutrient: 25,            // питательная капля может превысить вместимость на столько

  types: {
    normal:    { growth: 1.0, def: 1.0, speed: 1.0, vision: 260 },
    cyst:      { growth: 0.6, def: 1.6, speed: 1.0, vision: 260 },
    divider:   { growth: 1.8, def: 0.8, speed: 1.0, vision: 260 },
    flagellar: { growth: 0.9, def: 1.0, speed: 1.6, vision: 260 },
    chemo:     { growth: 0.8, def: 1.0, speed: 1.0, vision: 420 },
  },

  neutralGarrison: [[0, 0], [5, 12], [12, 20], [20, 30]],

  // --- специализации ---
  phago: { interval: 0.8, radius: 160 },
  capsule: { def: 2.0, growth: 1.5 },
  symbiont: { radius: 300, bonus: 0.25, maxStack: 2 },

  // --- микробы ---
  speed: 90,                       // ед/с
  releaseRate: 10,                 // микробов/с из одной клетки
  killDist: 9,                     // встречные микробы гибнут попарно на этой дистанции
  boidR: 26,
  sepR: 11,
  avoidPad: 34,                    // обтекание клеток: зона отталкивания за мембраной
  dyingTime: [0.6, 3.6],           // микробы выбывшего штамма гибнут за это время

  // --- питание ---
  nutritionInterval: 5,            // с
  nutritionPer2pct: 1,             // +1 за каждые 2% площади
  nutritionMax: 100,

  abilities: {
    toxin:      { cost: 25, cd: 20, dur: 6 },
    antibiotic: { cost: 40, cd: 30, radius: 180, medium: 0.35, garrison: 0.2, fall: 0.55 },
    nutrient:   { cost: 30, cd: 25, amount: 25 },
    viscosity:  { cost: 50, cd: 45, dur: 5, slow: 3 },
  },

  // --- туман ---
  fogRadius: 260,
  fogChemo: 420,

  // --- сложность ---
  difficulty: {
    easy:   { think: [1.25, 1.5], noise: 0.25, ability: 0.35, growth: 1.0, sync: false, topK: 3, margin: 0.25 },
    medium: { think: [1.0, 1.3],  noise: 0.10, ability: 0.75, growth: 1.0, sync: true,  topK: 2, margin: 0.18 },
    hard:   { think: [0.8, 1.05], noise: 0.02, ability: 1.0,  growth: 1.1, sync: true,  topK: 1, margin: 0.15 },
  },

  // --- характеры ИИ ---
  personality: {
    // aggression: множитель привлекательности атак; econ: склонность к росту; reserve: доля угрозы, оставляемая дома
    predator:   { support: 0.2, aggression: 1.35, econ: 0.55, homeFrac: 0.12, reserve: 0.35, margin: 0.0,  minScore: 0.35, maxSources: 4, scav: 0.0, enemyBias: 1.25 },
    colonizer:  { support: 0.45, aggression: 0.85, econ: 1.35, homeFrac: 0.35, reserve: 0.75, margin: 0.2,  minScore: 0.6,  maxSources: 5, scav: 0.0, enemyBias: 0.9 },
    scavenger:  { support: 0.3, aggression: 1.05, econ: 0.9,  homeFrac: 0.22, reserve: 0.5,  margin: 0.05, minScore: 0.45, maxSources: 4, scav: 1.0, enemyBias: 1.1 },
    balanced:   { support: 0.35, aggression: 1.0,  econ: 1.0,  homeFrac: 0.22, reserve: 0.55, margin: 0.08, minScore: 0.45, maxSources: 4, scav: 0.4, enemyBias: 1.0 },
    passive:    { support: 1, aggression: 0.0,  econ: 0.6,  homeFrac: 0.5,  reserve: 1.0,  margin: 9,    minScore: 99,   maxSources: 1, scav: 0.0, enemyBias: 0 },
  },

  // мягкий анти-пат: со временем ИИ становится настойчивее
  impatience: { start: 150, perMin: 0.12, max: 0.6 },
};

export const STRAIN_NAMES = ['Метиленовый синий', 'Эозин', 'Сафранин', 'Малахитовый зелёный'];
export const STRAIN_SHORT = ['метилен.', 'эозин', 'сафранин', 'малахит'];
export const PERSONALITY_NAMES = { predator: 'Хищник', colonizer: 'Колонизатор', scavenger: 'Падальщик', balanced: 'Уравновешенный', passive: 'Пассивный' };
export const DIFFICULTY_NAMES = { easy: 'Лёгкий', medium: 'Средний', hard: 'Сложный' };
export const TYPE_NAMES = { normal: 'Обычная', cyst: 'Циста', divider: 'Делящаяся', flagellar: 'Жгутиковая', chemo: 'Хеморецептор' };
export const SPEC_NAMES = { phago: 'Фагоцит', capsule: 'Капсула', symbiont: 'Симбионт' };
export const ABILITY_NAMES = { toxin: 'Токсин', antibiotic: 'Антибиотик', nutrient: 'Питательная капля', viscosity: 'Вязкость' };
export const ABILITY_ORDER = ['toxin', 'antibiotic', 'nutrient', 'viscosity'];
