// Все числа баланса в одном месте. Симуляции (test/sim.mjs) подстраивают именно этот файл.

export const DT = 1 / 60;          // фиксированный шаг ядра
export const WORLD_W = 1000;

export const B = {
  // --- клетки ---
  capacity: [0, 40, 70, 110],      // вместимость по уровню
  levelGrowth: [0, 1.0, 1.2, 1.44],// +20% роста за уровень
  radius: [0, 42, 52, 62],         // базовый радиус клетки (мировые ед.): уровень читается по размеру
  swell: 0.16,                     // набухание при полном гарнизоне (+16% радиуса)
  colonyR: [0, 165, 215, 265],     // «радиус» колонии: вес power-диаграммы = colonyR² (рост заметно расширяет колонию и питание)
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
  killDist: 10,                    // встречные микробы гибнут попарно на этой дистанции
  chase: 0.9,                      // тяга к ближайшему чужому микробу в радиусе boidR (стайки сшибаются)
  boidR: 26,
  sepR: 14,                        // разделение шире — стайка облаком, а не гуськом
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
    // aggression: множитель привлекательности атак; econ: склонность к росту (горизонт окупаемости);
    // reserve: доля угрозы, оставляемая дома; homeFrac: минимум гарнизона фронтовой клетки (доля вместимости);
    // support: учёт подкреплений врага; margin: доп. запас удара; minScore: порог выгоды удара по врагу;
    // maxSources: клеток в синхронном ударе; scav: бонус за ослабленные цели; enemyBias: ценность вражеской
    // клетки сверх нейтральной; danger: страх контратаки по захваченной клетке; attacks: ударов по врагу за
    // одно «думание»; expand: тяга к нейтралам; econFirst: рост раньше атаки; lend: щедрость подкреплений из
    // резерва; counter: тяга к контрудару по клетке, только что бившей по нам
    predator:   { support: 0.3, aggression: 1.35, econ: 0.55, homeFrac: 0.31, reserve: 0.58, margin: 0.0,  minScore: 0.35, maxSources: 4, scav: 0.0, enemyBias: 1.25, danger: 0.35, attacks: 2, expand: 1.0, counter: 0.3 },
    colonizer:  { support: 0.4, aggression: 0.85, econ: 1.1,  homeFrac: 0.31, reserve: 0.58, margin: 0.2,  minScore: 0.6,  maxSources: 5, scav: 0.0, enemyBias: 0.9, danger: 0.6, attacks: 1, expand: 1.1, econFirst: true, lend: 1.6, counter: 1.0 },
    scavenger:  { support: 0.4, aggression: 1.05, econ: 0.9,  homeFrac: 0.34, reserve: 0.68,  margin: 0.05, minScore: 0.45, maxSources: 4, scav: 1.0, enemyBias: 1.1, danger: 0.6, attacks: 1, expand: 0.95, counter: 0.5 },
    balanced:   { support: 0.4, aggression: 1.0,  econ: 1.0,  homeFrac: 0.3,  reserve: 0.6, margin: 0.08, minScore: 0.45, maxSources: 4, scav: 0.4, enemyBias: 1.0, danger: 0.6, attacks: 1, expand: 1.0, counter: 0.5 },
    passive:    { support: 1, aggression: 0.0,  econ: 0.6,  homeFrac: 0.5,  reserve: 1.0,  margin: 9,    minScore: 99,   maxSources: 1, scav: 0.0, enemyBias: 0, danger: 1, attacks: 0, expand: 0, counter: 0 },
  },

  // оценка угрозы: вражеский гарнизон в радиусе near учитывается полностью, дальше far — не учитывается;
  // front — дальность «фронтовой» клетки; reserveCap — резерв не выше этой доли вместимости
  aiThreat: { near: 260, far: 800, front: 650, reserveCap: 0.85, rest: 0.5 },
  aiMinScoreNeutral: 0.3,           // порог оценки для захвата нейтрала
  // контрудар по клетке, только что ударившей по нам: окно (с) и прибавка ценности (×1 + counter·value)
  aiCounter: { window: 8, value: 0.8 },
  // дебют: до until с порог оценки атаки на врага ×minScoreK
  aiOpening: { until: 90, minScoreK: 2 },
  aiSaveWait: 6,                    // с — сколько ИИ готов копить на лучший нейтрал
  // оборона: какую долю своего резерва соседняя фронтовая / тыловая клетка отдаёт на подмогу;
  // streamK — сколько ещё ждать от источника, который продолжает выпускать (доля уже летящих)
  aiDefense: { frontLend: 0.4, rearLend: 0.9, streamK: 1.0 },
  // рост клеток ИИ: окупаемость пути (с) сравнивается с горизонтом horizon·econ (на фронте ×frontK,
  // у полной клетки ×fullK, если рядом дешёвые нейтралы ×cheapK); phagoGain — условная «польза» фагоцита, микробов/с
  aiEcon: { horizon: 100, frontK: 0.4, fullK: 2, cheapK: 0.5, buffer: 2, phagoGain: 0.6 },

  // анти-пат: с start с настойчивость растёт на perMin в минуту до max; при настойчивости 1: резервы ×0.3,
  // маржа ×0.4 (но не ниже 15%/8%), +sources источников удара, вера в подкрепления врага ×(1−support),
  // одалживание резерва в обороне ×(1−lend), лидер по силам дожимает (резерв/атака ×(r^press))
  impatience: { start: 240, perMin: 0.15, max: 1.0, sources: 5, support: 0.6, lend: 0.8, press: 1.5 },
};

export const STRAIN_NAMES = ['Метиленовый синий', 'Эозин', 'Сафранин', 'Малахитовый зелёный'];
export const STRAIN_SHORT = ['метилен.', 'эозин', 'сафранин', 'малахит'];
export const PERSONALITY_NAMES = { predator: 'Хищник', colonizer: 'Колонизатор', scavenger: 'Падальщик', balanced: 'Уравновешенный', passive: 'Пассивный' };
export const DIFFICULTY_NAMES = { easy: 'Лёгкий', medium: 'Средний', hard: 'Сложный' };
export const TYPE_NAMES = { normal: 'Обычная', cyst: 'Циста', divider: 'Делящаяся', flagellar: 'Жгутиковая', chemo: 'Хеморецептор' };
export const SPEC_NAMES = { phago: 'Фагоцит', capsule: 'Капсула', symbiont: 'Симбионт' };
export const ABILITY_NAMES = { toxin: 'Токсин', antibiotic: 'Антибиотик', nutrient: 'Питательная капля', viscosity: 'Вязкость' };
export const ABILITY_ORDER = ['toxin', 'antibiotic', 'nutrient', 'viscosity'];
