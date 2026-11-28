// Общее состояние приложения: режим, матч, ввод, выбор. Действия подключает main.js.
export const app = {
  mode: 'title',        // title | menu | game | pause | result
  st: null,             // текущий матч
  kind: null,           // campaign | quick | demo
  level: 0,             // номер препарата (кампания)
  quickCfg: null,
  speed: 1,
  share: 0.5,
  ability: null,        // id способности в режиме выбора цели
  selected: [],         // цепь выбранных своих клеток
  preview: null,        // точка превью отправки (мир)
  radialCell: null,
  tutorial: null,
  resultShown: false,
  t: 0,
  lowQ: false,
  actions: {},
};
