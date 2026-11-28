// Кампания «15 препаратов»: уровни — данные.
// ab — накопительный список способностей, types — открытые типы клеток, fog — туман с 6-го.
// o — рычаги настройки: garrison (стартовый гарнизон), growthMul (множитель роста)
const E = (character, difficulty = 'medium', o = {}) => ({ character, difficulty, ...o });

export const LEVELS = [
  { n: 1,  name: 'Первый мазок',        note: 'Одна спокойная культура',            seed: 101, size: 8,  start: 1, types: ['normal'],                                         ab: [],                                                   fog: false, par: 110, enemies: [E('passive', 'easy')] },
  { n: 2,  name: 'Двойной посев',       note: 'Цепь из нескольких клеток',          seed: 202, size: 10, start: 1, types: ['normal', 'cyst'],                                 ab: [],                                                   fog: false, par: 170, enemies: [E('colonizer', 'easy', { growthMul: 0.9 })] },
  { n: 3,  name: 'Токсическая проба',   note: 'Первая способность — токсин',        seed: 303, size: 11, start: 1, types: ['normal', 'cyst'],                                 ab: ['toxin'],                                            fog: false, par: 190, enemies: [E('predator', 'easy', { growthMul: 0.85 })] },
  { n: 4,  name: 'Питательный агар',    note: 'Делящиеся клетки и капля питания',   seed: 404, size: 12, start: 1, types: ['normal', 'cyst', 'dividing'],                     ab: ['toxin', 'nutrient'],                                fog: false, par: 210, enemies: [E('scavenger', 'easy')] },
  { n: 5,  name: 'Две колонии',         note: 'Два чужих штамма и хеморецептор',    seed: 505, size: 14, start: 1, types: ['normal', 'cyst', 'dividing', 'chemo'],            ab: ['toxin', 'nutrient'],                                fog: false, par: 260, enemies: [E('colonizer', 'easy', { growthMul: 0.85 }), E('predator', 'easy', { growthMul: 0.85 })] },
  { n: 6,  name: 'Расфокус',            note: 'Всё вне фокуса размыто',      seed: 606, size: 14, start: 1, types: ['normal', 'cyst', 'dividing', 'chemo'],            ab: ['toxin', 'nutrient', 'antibiotic'],                  fog: true,  par: 280, enemies: [E('predator', 'medium', { growthMul: 0.92 })] },
  { n: 7,  name: 'Жгутиковый посев',    note: 'Быстрые жгутиковые клетки',          seed: 707, size: 15, start: 1, types: ['normal', 'cyst', 'dividing', 'chemo', 'flagellate'], ab: ['toxin', 'nutrient', 'antibiotic'],               fog: true,  par: 300, enemies: [E('colonizer', 'medium')] },
  { n: 8,  name: 'Вязкая среда',        note: 'Вязкость: тягучие стайки',           seed: 808, size: 16, start: 1, types: ['normal', 'cyst', 'dividing', 'chemo', 'flagellate'], ab: ['toxin', 'nutrient', 'antibiotic', 'viscosity'],  fog: true,  par: 320, enemies: [E('scavenger', 'medium', { growthMul: 0.84 }), E('colonizer', 'easy', { growthMul: 0.9 })] },
  { n: 9,  name: 'Мутный срез',         note: 'Сильный соперник',                   seed: 909, size: 16, start: 2, types: ['normal', 'cyst', 'dividing', 'chemo', 'flagellate'], ab: ['toxin', 'nutrient', 'antibiotic', 'viscosity'],  fog: true,  par: 330, enemies: [E('predator', 'medium', { growthMul: 0.87 })] },
  { n: 10, name: 'Три штамма',          note: 'Тройная окраска препарата',          seed: 1010, size: 18, start: 2, types: ['normal', 'cyst', 'dividing', 'chemo', 'flagellate'], ab: ['toxin', 'nutrient', 'antibiotic', 'viscosity'], fog: true,  par: 380, enemies: [E('colonizer', 'easy', { growthMul: 0.92 }), E('predator', 'easy', { growthMul: 0.92 }), E('scavenger', 'easy', { growthMul: 0.92 })] },
  { n: 11, name: 'Спорообразование',    note: 'Толстостенные цисты',                seed: 1111, size: 18, start: 2, types: ['normal', 'cyst', 'dividing', 'chemo', 'flagellate'], ab: ['toxin', 'nutrient', 'antibiotic', 'viscosity'], fog: true,  par: 360, enemies: [E('colonizer', 'hard'), E('scavenger', 'medium')] },
  { n: 12, name: 'Резистентность',      note: 'Враги отвечают способностями',       seed: 1212, size: 19, start: 2, types: ['normal', 'cyst', 'dividing', 'chemo', 'flagellate'], ab: ['toxin', 'nutrient', 'antibiotic', 'viscosity'], fog: true,  par: 400, enemies: [E('scavenger', 'hard', { growthMul: 0.93 }), E('predator', 'medium'), E('colonizer', 'medium')] },
  { n: 13, name: 'Кислая среда',        note: 'Один, но очень опытный штамм',       seed: 1313, size: 20, start: 2, types: ['normal', 'cyst', 'dividing', 'chemo', 'flagellate'], ab: ['toxin', 'nutrient', 'antibiotic', 'viscosity'], fog: true,  par: 400, enemies: [E('colonizer', 'medium', { growthMul: 1.04 })] },
  { n: 14, name: 'Конкуренция',         note: 'Два сильных штамма',                 seed: 1414, size: 21, start: 2, types: ['normal', 'cyst', 'dividing', 'chemo', 'flagellate'], ab: ['toxin', 'nutrient', 'antibiotic', 'viscosity'], fog: true,  par: 420, enemies: [E('predator', 'hard', { growthMul: 0.95 }), E('scavenger', 'hard', { growthMul: 0.95 })] },
  { n: 15, name: 'Финальный препарат',  note: 'Три штамма на Сложном',              seed: 1515, size: 22, start: 2, types: ['normal', 'cyst', 'dividing', 'chemo', 'flagellate'], ab: ['toxin', 'nutrient', 'antibiotic', 'viscosity'], fog: true,  par: 480, you: { garrison: 28 }, enemies: [E('predator', 'hard', { growthMul: 0.86, garrison: 14 }), E('colonizer', 'hard', { growthMul: 0.86, garrison: 14 }), E('scavenger', 'hard', { growthMul: 0.86, garrison: 14 })] },
];

// Конфиг Sim для препарата. role: 'human' | 'bot'
export function levelConfig(n, role = 'human', botCfg = {}) {
  const L = LEVELS[n - 1];
  const strains = [
    role === 'human'
      ? { kind: 'human', abilities: L.ab, garrison: L.you?.garrison, growthMul: L.you?.growthMul }
      : { kind: 'bot', character: botCfg.character || 'scavenger', difficulty: botCfg.difficulty || 'medium', abilities: L.ab, garrison: L.you?.garrison, growthMul: L.you?.growthMul },
    ...L.enemies.map((e) => ({
      kind: e.character === 'passive' ? 'passive' : 'ai', character: e.character, difficulty: e.difficulty, abilities: L.ab,
      garrison: e.garrison, growthMul: e.growthMul,
    })),
  ];
  return {
    seed: L.seed, size: L.size, strains, startCount: L.start, unlockedTypes: L.types, fog: L.fog,
    startGarrison: 20, level: n, parTime: L.par,
  };
}

// Звёзды: победа; быстрее порога; ни одной потерянной стартовой клетки
export function starsFor(sim, n) {
  if (!sim.over || sim.over.result !== 'win') return 0;
  const L = LEVELS[n - 1];
  let s = 1;
  if (sim.over.time <= L.par) s++;
  if (sim.strains[0].startLost === 0) s++;
  return s;
}
