// ИИ штамма. Видит только то, что в его фокусе (если туман включён): клетки через sim.visibleTo и память,
// стайки — только видимые. Отдаёт обычные команды send/upgrade/ability.
//
// Каждые 0.8–1.5 с (джиттер по сложности) штамм «думает»:
//   0. разведка — потоки в среде (кто куда плывёт), угроза каждой своей клетке, резерв по угрозе,
//      соотношение сил с сильнейшим соперником, «настойчивость» по времени матча;
//   1. оборона — прогноз гарнизона к прибытию видимой стайки (с поправкой на ещё выпускающий источник),
//      подкрепления от соседей (в т.ч. из их резерва), способности; обречённую клетку пускает в дело;
//   2. экономика — рост и специализация по окупаемости (в тылу охотнее, у полной клетки — почти бесплатно);
//      фагоцит на фронте, в тылу симбионт или капсула;
//   3. атака — ценность цели против стоимости (гарнизон×защита, рост за время пути и выпуска, подкрепления,
//      которые враг успеет прислать за наш путь, фагоциты на пути); запас ≥ 15% для одной клетки и ≥ 8% для
//      синхронного удара с нескольких; нейтралы — с накоплением на лучшую цель; контрудар по источнику атаки;
//   4. логистика — излишки тыла к фронтовым клеткам, где гарнизон ниже резерва угрозы;
//   5. наступательные способности.
// Сложность O(клетки² + микробы) на одно «думание» (с малым множителем: ≤ 4 решения об атаке, ≤ maxSources источников).
import { B } from './balance.js';
import { makeRng, hashSeed } from './rng.js';
import { cellCap, cellDefense, baseGrowth } from './rules.js';

const NEUTRAL_PRIOR = [0, 8.5, 16, 25];
const MAX_TRIP = 20;        // с — дальше этого не идём за нейтралом
const MAX_TRIP_ENEMY = 16;  // с — дальше этого не атакуем врага (успеет подтянуть подкрепления)
const STALE_OWN = 45;       // с — свои микробы старше этого в расчёт «уже в пути» не берём

function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

// расстояние от точки до отрезка (для фагоцитов на пути)
function segDist(px, py, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay;
  const L2 = vx * vx + vy * vy || 1;
  let t = ((px - ax) * vx + (py - ay) * vy) / L2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(ax + vx * t - px, ay + vy * t - py);
}

// время пути стайки (с обтеканием)
function trip(from, to) { return (dist(from, to) / (B.speed * B.types[from.type].speed)) * 1.12 + 0.3; }

// вес угрозы от вражеской клетки на расстоянии d
function threatW(d) {
  const T = B.aiThreat;
  return d <= T.near ? 1 : d >= T.far ? 0 : 1 - (d - T.near) / (T.far - T.near);
}

export class AIController {
  constructor(sim, strain, personality, difficulty) {
    this.strain = strain;
    this.pers = personality;
    this.diff = difficulty;
    this.P = B.personality[personality] || B.personality.balanced;
    this.D = B.difficulty[difficulty] || B.difficulty.medium;
    this.rng = makeRng(hashSeed(`${sim.seed}:ai:${strain}:${personality}:${difficulty}`));
    this.next = 0.6 + this.rng() * 0.9;
    this.plans = [];
    this.mem = new Map();
    this.lastAttackOn = new Map();
    this.attackedBy = new Map();
    this.log = []; // последние решения (для отладки/README)
  }

  update(sim) {
    if (this.plans.length) {
      for (let i = this.plans.length - 1; i >= 0; i--) {
        const p = this.plans[i];
        if (p.at > sim.time) continue;
        this.plans.splice(i, 1);
        const c = sim.cells[p.from];
        if (c.owner !== this.strain) continue;
        const avail = Math.floor(c.garrison) - sim.pendingOut(c) - 1;
        const n = Math.min(p.count, avail);
        if (n >= 2) sim.command({ type: 'send', strain: this.strain, from: [p.from], to: p.to, count: n });
      }
    }
    if (sim.time >= this.next) {
      this.think(sim);
      const [a, b] = this.D.think;
      this.next = sim.time + a + this.rng() * (b - a);
    }
  }

  // что штамм знает о клетке
  see(sim, c) {
    const me = this.strain;
    if (c.owner === me) return { owner: me, level: c.level, type: c.type, spec: c.spec, g: c.garrison, visible: true, toxin: c.toxin };
    const vis = !sim.fog || sim.visibleTo(me, c.x, c.y);
    if (vis) {
      this.mem.set(c.id, { owner: c.owner, g: c.garrison, t: sim.time, spec: c.spec, type: c.type, level: c.level });
      const noise = this.D.noise * (this.rng() + this.rng() - 1);
      return { owner: c.owner, level: c.level, type: c.type, spec: c.spec, g: Math.max(0, c.garrison * (1 + noise)), visible: true, toxin: c.toxin, outbox: c.outbox.length > 0 };
    }
    // вне фокуса: видны (размыто) положение, цвет и размер, но не гарнизон и не специализация
    const m = this.mem.get(c.id);
    let g;
    if (m && m.owner === c.owner) {
      g = m.g + (c.owner >= 0 ? baseGrowth({ type: m.type, level: c.level, spec: m.spec }) * (sim.time - m.t) : 0);
      g = Math.min(g, Math.max(m.g, cellCap(c)));
    } else g = c.owner < 0 ? NEUTRAL_PRIOR[c.level] : cellCap(c) * 0.6 + 8;
    return { owner: c.owner, level: c.level, type: m ? m.type : 'normal', spec: m && m.owner === c.owner ? m.spec : null, g, visible: false, toxin: 0 };
  }

  // настойчивость, растущая со временем матча (анти-пат): 0 → 1
  impatience(now) {
    const I = B.impatience;
    return Math.min(I.max, Math.max(0, ((now - I.start) / 60) * I.perMin));
  }

  think(sim) {
    const me = this.strain;
    const P = this.P, D = this.D;
    const cells = sim.cells;
    const n = cells.length;
    const now = sim.time;
    const my = cells.filter((c) => c.owner === me);
    if (!my.length) return;
    const view = cells.map((c) => this.see(sim, c));
    const imp = this.impatience(now);

    // --- потоки в среде ---
    const incHost = new Float64Array(n), incOwn = new Float64Array(n), incOther = new Float64Array(n), incFriend = new Float64Array(n);
    const etaSum = new Float64Array(n);
    const srcCount = new Map();
    const busy = new Float64Array(sim.strains.length);
    const vis = [];
    for (let i = 0; i < sim.mhi; i++) {
      if (!sim.malive[i] || sim.mdie[i] > 0) continue;
      const t = sim.mt[i], s = sim.ms[i];
      if (s === me) { if (sim.mage[i] < STALE_OWN) incOwn[t]++; continue; }
      if (sim.fog && !sim.visibleTo(me, sim.mx[i], sim.my[i])) continue;
      vis.push(sim.mx[i], sim.my[i]);
      const o = cells[t].owner;
      if (o === me) {
        incHost[t]++;
        const d = Math.hypot(cells[t].x - sim.mx[i], cells[t].y - sim.my[i]);
        etaSum[t] += d / (B.speed * sim.mspd[i]);
        const k = t * 64 + sim.msrc[i];
        srcCount.set(k, (srcCount.get(k) || 0) + 1);
      } else if (o === s) incFriend[t]++;
      else {
        incOther[t]++;
        // штамм s воюет с третьим (не со мной) — для падальщика это «только что воевал»
        if (o >= 0) { busy[s]++; busy[o]++; }
      }
    }
    // поток ещё идёт: видимая клетка-источник продолжает выпускать к нам — ждём примерно столько же ещё
    const streamExtra = new Float64Array(n);
    for (const [k, cnt] of srcCount) {
      const t = Math.floor(k / 64), src = k % 64;
      if (cnt >= 4) this.attackedBy.set(src, now); // запомним, кто бил: после отражения — контрудар по опустевшему источнику
      const v = view[src];
      if (!v.visible || !v.outbox || v.owner === me || v.owner < 0) continue;
      streamExtra[t] += Math.min(v.g * 0.8, cnt * B.aiDefense.streamK);
    }

    // --- соотношение сил: я против сильнейшего видимого соперника (по клеткам и гарнизонам) ---
    const powE = new Float64Array(sim.strains.length);
    let powMe = 0;
    for (let k = 0; k < n; k++) {
      const v = view[k];
      if (v.owner === me) powMe += cells[k].garrison + 12 * sim.growthRate(cells[k]);
      else if (v.owner >= 0) powE[v.owner] += v.g + 12 * baseGrowth({ type: v.type, level: v.level, spec: v.spec });
    }
    let powMax = 1;
    for (let e = 0; e < powE.length; e++) if (e !== me && powE[e] > powMax) powMax = powE[e];
    // лидер со временем дожимает (меньше резервы, больше атак), отстающий — держится
    const dom = Math.pow(Math.min(3, Math.max(0.4, powMe / powMax)), imp * B.impatience.press);

    // --- оценка своих клеток ---
    const info = new Map();
    let wastingN = 0;
    for (const c of my) {
      // угроза: сильнейшая вражеская клетка в досягаемости + часть остальных (враг не может ударить всем сразу везде)
      let tsum = 0, tmax = 0, near = Infinity;
      for (let k = 0; k < n; k++) {
        const v = view[k];
        if (v.owner < 0 || v.owner === me) continue;
        const d = dist(c, cells[k]);
        if (d < near) near = d;
        const w = v.g * threatW(d);
        tsum += w;
        if (w > tmax) tmax = w;
      }
      let threat = tmax + B.aiThreat.rest * (tsum - tmax);
      const def = cellDefense(c);
      const cap = cellCap(c);
      threat /= def;
      const pend = sim.pendingOut(c);
      const front = near < B.aiThreat.front;
      let reserve = (P.reserve * threat * (1 - imp * 0.7)) / dom;
      reserve = Math.min(reserve, cap * B.aiThreat.reserveCap);
      reserve = Math.max(reserve, front ? (cap * P.homeFrac * (1 - imp * 0.5)) / dom : 0, 2);
      if (incHost[c.id] > 0) reserve += (incHost[c.id] + streamExtra[c.id]) / def;
      const full = c.garrison >= cap * 0.95;
      if (full) wastingN++;
      info.set(c.id, { c, threat, near, front, pend, reserve, def, cap, full, surplus: Math.floor(c.garrison - pend - reserve), doomed: false, rate: sim.growthRate(c) });
    }
    const wasting = wastingN / my.length;
    const ability = (p) => this.rng() < D.ability * p;

    // ================= 1. ОБОРОНА =================
    for (const c of my) {
      const h0 = incHost[c.id];
      if (h0 <= 0) continue;
      const I = info.get(c.id);
      const h = h0 + streamExtra[c.id];
      const eta = etaSum[c.id] / h0 + (streamExtra[c.id] / B.releaseRate) * 0.5;
      const def = I.def;
      const predicted = c.garrison - I.pend + I.rate * eta + incOwn[c.id] - h / def;
      const safety = 2 + h * 0.06;
      if (predicted >= safety) { I.surplus = Math.min(I.surplus, Math.floor(predicted - safety)); continue; }
      let need = safety + 2 - predicted;
      const helpers = my.filter((o) => o !== c && incHost[o.id] <= 0).sort((a, b) => dist(a, c) - dist(b, c));
      for (const o of helpers) {
        if (need <= 0) break;
        const J = info.get(o.id);
        if (J.doomed) continue;
        const t = trip(o, c);
        if (t > eta + 1.2) continue;
        // резерв для того и копится: соседняя клетка, которую саму не атакуют, отдаёт и его часть
        // (с затяжкой матча штамм всё больше думает об ударе, а не о спасении каждой клетки)
        const lend = Math.min(1, (J.front ? B.aiDefense.frontLend : B.aiDefense.rearLend) * (P.lend || 1));
        const extra = Math.floor(J.reserve * lend * (1 - imp * B.impatience.lend));
        const give = Math.min(J.surplus + extra, Math.ceil(need * 1.15));
        if (give >= 2) {
          sim.command({ type: 'send', strain: me, from: [o.id], to: c.id, count: give });
          J.surplus -= give;
          need -= give;
        }
      }
      if (need > 0) {
        // способности в обороне
        const src = this.mainSource(srcCount, c.id);
        if (src >= 0 && view[src].outbox && sim.abilityReady(me, 'toxin') && ability(1)) {
          sim.command({ type: 'ability', strain: me, ability: 'toxin', target: src });
          need -= 6;
        } else if (h >= 16 && eta > 1.4 && sim.abilityReady(me, 'viscosity') && ability(1)) {
          sim.command({ type: 'ability', strain: me, ability: 'viscosity' });
          need -= 8;
        } else if (need <= B.abilities.nutrient.amount + 2 && sim.abilityReady(me, 'nutrient') && ability(1)) {
          sim.command({ type: 'ability', strain: me, ability: 'nutrient', target: c.id });
          need -= B.abilities.nutrient.amount;
        } else if (h >= 14 && sim.abilityReady(me, 'antibiotic') && ability(0.8)) {
          const p = this.swarmCenter(sim, c.id);
          if (p) { sim.command({ type: 'ability', strain: me, ability: 'antibiotic', x: p.x, y: p.y }); need -= h * 0.3; }
        }
      }
      if (need > 6 && predicted < -4) I.doomed = true; // клетку не удержать — пустим гарнизон в дело
      I.surplus = I.doomed ? Math.floor(c.garrison - I.pend) : Math.min(I.surplus, 0);
    }

    // ================= 2–3. ЭКОНОМИКА и АТАКА =================
    // «экономный» характер сначала растит клетки, «хищный» — сначала бьёт, а растит на остатки
    const econFirst = !!P.econFirst;
    if (econFirst) this.economy(sim, my, view, info, incHost, incOther);
    const aggr = P.aggression * (1 + imp) * (1 + wasting * 0.35) * dom;
    if (aggr > 0) {
      const ctx = { view, info, incOwn, incOther, incFriend, aggr, now, imp, wasting, busy };
      // захваты нейтралов не ограничены числом атак (до 4 решений за раз), удары по врагу — P.attacks
      let hits = 0;
      for (let a = 0; a < 4; a++) {
        ctx.allowEnemy = hits < (P.attacks || 1);
        const plan = this.bestAttack(sim, ctx);
        if (!plan) break;
        if (plan.enemyT) hits++;
        this.execute(sim, plan, info, now);
      }
    }
    if (!econFirst) this.economy(sim, my, view, info, incHost, incOther);

    // ================= 4. ЛОГИСТИКА =================
    if (my.length > 1 && P.aggression > 0) this.logistics(sim, my, info, incHost);

    // ================= 5. СПОСОБНОСТИ (наступательные) =================
    this.offensiveAbilities(sim, view, my, ability, vis);
  }

  // Экономика: рост уровня/специализация окупается за pathCost/pathGain секунд (весь путь до ур. 3 со
  // специализацией). Растим, если окупаемость короче «горизонта» характера: в тылу — дальше, на фронте — короче,
  // у клетки, упёршейся в вместимость, — длиннее (её рост всё равно пропадает).
  economy(sim, my, view, info, incHost, incOther) {
    const me = this.strain;
    const P = this.P;
    const cells = sim.cells;
    // дешёвые нейтралы рядом — экспансия выгоднее роста уровня
    let cheap = 0;
    for (let k = 0; k < cells.length; k++) {
      const v = view[k];
      if (v.owner >= 0 || v.g > 16 || incOther[k] > v.g * 0.8) continue;
      for (const c of my) if (dist(c, cells[k]) < 480) { cheap++; break; }
    }
    const E = B.aiEcon;
    for (const c of my) {
      const I = info.get(c.id);
      if (c.upgrading || I.doomed || incHost[c.id] > 0) continue;
      const rear = I.near >= B.aiThreat.front;
      const safe = rear || I.threat < c.garrison * 0.5;
      if (!safe && !I.full) continue;
      // клетка у вместимости теряет рост — вложить излишек в рост почти бесплатно (держим половину резерва)
      const avail = I.full ? Math.floor(c.garrison - I.pend - I.reserve * 0.5) : I.surplus;
      const tg = B.types[c.type].growth * (1 + c.symBonus);
      let kind, costNow, pathCost, pathGain;
      if (c.level < 3) {
        kind = 'level';
        costNow = B.upgradeCost[c.level];
        pathCost = c.level === 1 ? B.upgradeCost[1] + B.upgradeCost[2] : B.upgradeCost[2];
        pathGain = tg * (B.levelGrowth[3] - B.levelGrowth[c.level]);
        if (sim.specsAllowed) {
          const sp = this.specChoice(sim, c, view, 3);
          pathCost += B.specCost;
          pathGain += sp.gain;
        }
      } else if (!c.spec && sim.specsAllowed) {
        const sp = this.specChoice(sim, c, view, 3);
        kind = sp.kind;
        costNow = pathCost = B.specCost;
        pathGain = sp.gain;
      } else continue;
      const payback = pathCost / Math.max(0.01, pathGain);
      const horizon = E.horizon * P.econ * (rear ? 1 : E.frontK) * (I.full ? E.fullK : 1) * (cheap > 0 && !I.full ? E.cheapK : 1);
      if (payback > horizon || avail < costNow + E.buffer) continue;
      sim.command({ type: 'upgrade', strain: me, cell: c.id, kind });
      I.surplus -= costNow;
    }
  }

  logistics(sim, my, info, incHost) {
    const me = this.strain;
    // нехватка у фронтовых клеток (гарнизон ниже резерва угрозы)
    const needy = [];
    for (const c of my) {
      const I = info.get(c.id);
      if (!I.front || I.doomed || incHost[c.id] > 0) continue;
      const lack = I.reserve - (c.garrison - I.pend);
      if (lack > 4) needy.push({ c, lack });
    }
    needy.sort((a, b) => b.lack - a.lack);
    for (const { c, lack } of needy) {
      let rest = lack;
      const donors = my.filter((o) => o !== c && !info.get(o.id).front && info.get(o.id).surplus >= 8).sort((a, b) => dist(a, c) - dist(b, c));
      for (const o of donors) {
        if (rest <= 0) break;
        if (dist(o, c) > 750) break;
        const J = info.get(o.id);
        const give = Math.min(J.surplus, Math.ceil(rest));
        if (give < 5) continue;
        sim.command({ type: 'send', strain: me, from: [o.id], to: c.id, count: give });
        J.surplus -= give;
        rest -= give;
      }
    }
    // полные тыловые клетки — излишек ближе к фронту
    for (const c of my) {
      const I = info.get(c.id);
      if (!I.full || I.surplus < 10 || incHost[c.id] > 0) continue;
      let best = null, bd = I.near - 160;
      for (const o of my) {
        if (o === c) continue;
        const J = info.get(o.id);
        if (J.near < bd && o.garrison < J.cap * 1.6 && dist(o, c) < 700) { bd = J.near; best = o; }
      }
      if (best) {
        const give = Math.floor(I.surplus * 0.7);
        sim.command({ type: 'send', strain: me, from: [c.id], to: best.id, count: give });
        I.surplus -= give;
      }
    }
  }

  mainSource(srcCount, target) {
    let best = -1, bc = 0;
    for (const [k, v] of srcCount) {
      if (Math.floor(k / 64) !== target) continue;
      if (v > bc) { bc = v; best = k % 64; }
    }
    return best;
  }

  swarmCenter(sim, target) {
    let sx = 0, sy = 0, k = 0;
    for (let i = 0; i < sim.mhi; i++) {
      if (!sim.malive[i] || sim.ms[i] === this.strain || sim.mt[i] !== target) continue;
      if (sim.fog && !sim.visibleTo(this.strain, sim.mx[i], sim.my[i])) continue;
      sx += sim.mx[i]; sy += sim.my[i]; k++;
    }
    return k ? { x: sx / k, y: sy / k } : null;
  }

  // специализация: фагоцит/капсула на фронте, в тылу — симбионт, если вокруг есть кому расти, иначе капсула.
  // gain — прирост роста (микробов/с) для оценки окупаемости
  specChoice(sim, c, view, level = c.level) {
    const me = this.strain;
    let enemyNear = Infinity, symGain = 0;
    for (let k = 0; k < sim.cells.length; k++) {
      const o = sim.cells[k];
      const d = dist(o, c);
      if (view[k].owner >= 0 && view[k].owner !== me) enemyNear = Math.min(enemyNear, d);
      if (o !== c && o.owner === me && d < B.symbiont.radius && o.symBonus < B.symbiont.bonus * B.symbiont.maxStack - 1e-6) {
        symGain += B.symbiont.bonus * B.types[o.type].growth * B.levelGrowth[o.level];
      }
    }
    const capGain = (B.capsule.growth - 1) * B.types[c.type].growth * B.levelGrowth[level] * (1 + c.symBonus);
    if (enemyNear < B.aiThreat.front) return { kind: 'phago', gain: B.aiEcon.phagoGain };
    return symGain > capGain ? { kind: 'symbiont', gain: symGain } : { kind: 'capsule', gain: capGain };
  }

  chooseSpec(sim, c, view) { return this.specChoice(sim, c, view).kind; }

  bestAttack(sim, ctx) {
    const { view, info, incOwn, incOther, incFriend, aggr, now, imp, wasting, busy } = ctx;
    const me = this.strain;
    const P = this.P, D = this.D;
    const cells = sim.cells;
    const my = cells.filter((c) => c.owner === me);
    const sources = my.filter((c) => info.get(c.id).surplus >= 3);
    if (!sources.length) return null;
    const cands = [];
    const phagos = cells.filter((c, k) => view[k].owner >= 0 && view[k].owner !== me && view[k].spec === 'phago');
    // осада: со временем — больше источников, меньше веры в подкрепления врага и страха контратаки
    const maxS = (D.sync ? P.maxSources : 2) + Math.floor(imp * B.impatience.sources);
    const supK = 1 - imp * B.impatience.support;
    const costK = 1 - 0.6 * wasting;
    for (let k = 0; k < cells.length; k++) {
      const T = cells[k];
      const v = view[k];
      if (v.owner === me) continue;
      const enemyT = v.owner >= 0;
      if (enemyT && !ctx.allowEnemy) continue;
      // нейтрал, который вот-вот возьмёт кто-то другой — не трогаем (кроме падальщика)
      if (v.owner < 0 && incOther[k] > v.g * 0.8 && P.scav < 0.5) continue;
      const last = this.lastAttackOn.get(k);
      if (last != null && now - last < 2.5 && incOwn[k] > 0) continue;
      const def = B.types[v.type].def * (v.spec === 'capsule' ? B.capsule.def : 1);
      // подкрепления, которые хозяин цели успеет прислать за время нашего пути (чем дольше летим — тем больше),
      // плюс уже летящие к нему
      const helpers = [];
      if (enemyT) {
        for (let j = 0; j < cells.length; j++) {
          if (j === k || view[j].owner !== v.owner) continue;
          helpers.push({ t: trip(cells[j], T), g: view[j].g });
        }
      }
      const supportAt = (t) => {
        let s = 0;
        for (const h of helpers) if (h.t < t - 0.6) s += h.g * Math.min(1, (t - 0.6 - h.t) / 3);
        return s * P.support * supK + incFriend[k];
      };
      let support = enemyT ? incFriend[k] : 0;
      const rT = v.owner >= 0 && v.toxin <= 0 && v.g < cellCap(T) ? baseGrowth({ type: v.type, level: v.level, spec: v.spec }) * sim.strains[v.owner].growthMul : 0;
      // источники по времени пути
      const src = [];
      for (const c of sources) {
        const t = trip(c, T);
        if (t < (enemyT ? MAX_TRIP_ENEMY : MAX_TRIP)) src.push({ c, t, s: info.get(c.id).surplus, loss: 0 });
      }
      if (!src.length) continue;
      src.sort((a, b) => a.t - b.t);
      const used = [];
      let total = 0, tmax = 0, loss = 0, ok = false, need = 0, smax = 0, rateSum = 0;
      for (const o of src) {
        if (used.length >= maxS) break;
        // потери на фагоцитах вдоль пути — только для реально задействованных источников (≤ maxS)
        for (const ph of phagos) {
          if (ph === T) continue;
          const sd = segDist(ph.x, ph.y, o.c.x, o.c.y, T.x, T.y);
          if (sd < B.phago.radius) o.loss += (2 * Math.sqrt(B.phago.radius ** 2 - sd * sd)) / B.speed / B.phago.interval;
        }
        used.push(o);
        total += o.s;
        rateSum += info.get(o.c.id).rate;
        loss += o.loss;
        if (o.t > tmax) { tmax = o.t; if (enemyT) support = supportAt(tmax); }
        if (o.s > smax) smax = o.s;
        const margin = Math.max(used.length > 1 ? 0.08 : 0.15, enemyT ? (D.margin + P.margin) * (1 - imp * 0.6) : D.margin);
        const need0 = (v.g + support + rT * tmax) * def * (1 + margin) + 1.5 + loss - incOwn[k];
        const relT = Math.min(smax, Math.max(0, need0)) / B.releaseRate;
        need = (v.g + support + rT * (tmax + relT)) * def * (1 + margin) + 1.5 + loss - incOwn[k];
        if (total >= need) { ok = true; break; }
      }
      // нейтрал чуть дороже, чем есть сейчас: копим, если ждать недолго (не размениваемся на дальние дешёвые)
      let wait = 0;
      if (!ok && !enemyT && used.length) {
        wait = (need - total) / Math.max(0.3, rateSum);
        if (wait > B.aiSaveWait) continue;
      } else if (!ok) continue;
      if (need < 1) continue;
      // ценность: при захвате уровень −1
      const nl = Math.max(1, v.level - 1);
      const prod = B.types[v.type].growth * B.levelGrowth[nl];
      let V = 26 * prod + 0.2 * B.capacity[nl] + 4;
      if (enemyT) V += P.enemyBias * (12 * baseGrowth({ type: v.type, level: v.level, spec: v.spec }) + 6);
      if (v.type === 'chemo' && sim.fog) V += 6;
      if (v.spec === 'phago') V += 6;
      if (v.spec === 'symbiont') V += 4;
      // позиция: насколько цель «на нашей территории» (ближе к нам, чем к остальным врагам)
      let dn = Infinity, de = Infinity, danger = 0;
      for (const c of my) dn = Math.min(dn, dist(c, T));
      for (let j = 0; j < cells.length; j++) {
        if (j === k || view[j].owner < 0 || view[j].owner === me) continue;
        const d = dist(cells[j], T);
        if (d < de) de = d;
        if (d < 480) danger += view[j].g * (1 - d / 480);
      }
      const terr = de === Infinity ? 1 : de / (dn + de);
      V *= (0.55 + 0.9 * terr) * (1.15 - Math.min(0.4, dn / 2000));
      V /= 1 + (P.danger * supK * danger) / 90;
      // падальщик: добивает ослабленную клетку, ту, что только что била третья сторона, и штамм, занятый войной с другим
      if (P.scav > 0 && enemyT && v.visible) {
        const hitByOther = T.lastHitBy >= 0 && T.lastHitBy !== me && now - T.lastHitT < 6;
        const weak = v.g < cellCap(T) * 0.35 || hitByOther || busy[v.owner] >= 8;
        if (weak) V *= 1 + P.scav * 0.9;
      }
      if (P.scav > 0 && !enemyT && incOther[k] > 0) V *= 1 + P.scav * 0.4;
      // контрудар: клетка, которая только что выпустила по нам стайку, сейчас пуста
      const counter = enemyT && now - (this.attackedBy.get(k) ?? -99) < B.aiCounter.window;
      if (counter) V *= 1 + P.counter * B.aiCounter.value;
      let score;
      if (enemyT) score = (V * aggr) / (need * costK + tmax * 1.2 + 10);
      else score = (V * P.expand * (1 + imp * 0.5)) / (need + (tmax + wait) * 2 + 8);
      cands.push({ k, score, used, need, tmax, total, enemyT, wait, counter });
    }
    if (!cands.length) return null;
    cands.sort((a, b) => b.score - a.score);
    const top = cands.slice(0, D.topK);
    const pick = top[Math.floor(this.rng() * top.length)];
    // дебют: пока есть что колонизировать, на чужие клетки идём только при явной выгоде
    const opening = pick.enemyT && now < B.aiOpening.until ? B.aiOpening.minScoreK : 1;
    const minScore = opening * (pick.enemyT ? P.minScore * (pick.counter ? 1 - 0.5 * P.counter : 1) : B.aiMinScoreNeutral) * (1 - 0.6 * wasting) * (1 - 0.7 * imp);
    if (pick.score < minScore) return null;
    if (pick.wait > 0) { ctx.saving = true; return null; }
    return pick;
  }

  execute(sim, plan, info, now) {
    const me = this.strain;
    let remaining = Math.ceil(plan.need);
    const maxT = Math.max(...plan.used.map((u) => u.t));
    this.lastAttackOn.set(plan.k, now);
    // распределяем: ближние дают сколько могут, синхронизируем прибытие
    for (const u of plan.used) {
      if (remaining <= 0) break;
      const give = Math.min(u.s, remaining + (plan.used.length === 1 ? 1 : 0));
      if (give < 2) continue;
      remaining -= give;
      info.get(u.c.id).surplus -= give;
      const delay = this.D.sync ? Math.max(0, maxT - u.t - 0.3) : 0;
      if (delay < 0.25) sim.command({ type: 'send', strain: me, from: [u.c.id], to: plan.k, count: give });
      else this.plans.push({ at: now + delay, from: u.c.id, to: plan.k, count: give });
    }
    if (this.log.length > 30) this.log.shift();
    this.log.push({ t: Math.round(now), target: plan.k, sources: plan.used.length, need: Math.round(plan.need), score: +plan.score.toFixed(2) });
  }

  offensiveAbilities(sim, view, my, ability, vis) {
    const me = this.strain;
    const s = sim.strains[me];
    const cells = sim.cells;
    const rich = s.nutrition >= 85;
    // антибиотик: лучшая точка по скоплению видимых чужих микробов и гарнизонов
    if (sim.abilityReady(me, 'antibiotic') && ability(rich ? 1 : 0.6)) {
      const A = B.abilities.antibiotic;
      const R2 = A.radius * A.radius;
      let best = null, bv = rich ? 9 : 14;
      const pts = [];
      const nv = vis.length / 2;
      const stepv = Math.max(1, Math.floor(nv / 36));
      for (let i = 0; i < nv; i += stepv) pts.push({ x: vis[2 * i], y: vis[2 * i + 1] });
      for (let k = 0; k < cells.length; k++) if (view[k].owner !== me && view[k].visible) pts.push({ x: cells[k].x, y: cells[k].y });
      for (const p of pts) {
        let v = 0;
        for (let i = 0; i < vis.length; i += 2) {
          const dx = vis[i] - p.x, dy = vis[i + 1] - p.y;
          if (dx * dx + dy * dy < R2) v += A.medium;
        }
        let ownHit = false;
        for (let k = 0; k < cells.length; k++) {
          const c = cells[k];
          const dx = c.x - p.x, dy = c.y - p.y;
          if (dx * dx + dy * dy >= R2) continue;
          if (c.owner === me) { ownHit = true; continue; }
          if (view[k].visible) v += view[k].g * A.garrison * (view[k].owner >= 0 ? 1 : 0.6);
        }
        if (ownHit) v *= 0.9;
        if (v > bv) { bv = v; best = p; }
      }
      if (best) { sim.command({ type: 'ability', strain: me, ability: 'antibiotic', x: best.x, y: best.y }); return; }
    }
    // токсин: на сильную вражескую клетку у моего фронта, особенно ту, что сейчас выпускает микробов
    if (sim.abilityReady(me, 'toxin') && ability(rich ? 1 : 0.5)) {
      let best = -1, bv = rich ? 18 : 30;
      for (let k = 0; k < cells.length; k++) {
        const v = view[k];
        if (v.owner < 0 || v.owner === me || !v.visible || v.toxin > 0) continue;
        let dn = Infinity;
        for (const c of my) dn = Math.min(dn, dist(c, cells[k]));
        if (dn > 600) continue;
        const val = v.g * (1 - dn / 900) + (v.outbox ? 20 : 0) + baseGrowth(cells[k]) * 8;
        if (val > bv) { bv = val; best = k; }
      }
      if (best >= 0) { sim.command({ type: 'ability', strain: me, ability: 'toxin', target: best }); return; }
    }
    // питательная капля: не даём питанию простаивать у максимума — в клетку с запасом места на фронте
    if (sim.abilityReady(me, 'nutrient') && (rich || s.nutrition >= 60) && ability(rich ? 1 : 0.4)) {
      let best = null, bv = -Infinity;
      for (const c of my) {
        const room = cellCap(c) + B.overflowNutrient - c.garrison;
        if (room < 12) continue;
        const v = room + (c.upgrading ? 0 : 5);
        if (v > bv) { bv = v; best = c; }
      }
      if (best) { sim.command({ type: 'ability', strain: me, ability: 'nutrient', target: best.id }); return; }
    }
    // вязкость: наша крупная атака в пути, а враг шлёт подмогу; или просто тратим при избытке
    if (sim.abilityReady(me, 'viscosity') && rich && ability(0.7)) {
      if (vis.length / 2 >= 20) sim.command({ type: 'ability', strain: me, ability: 'viscosity' });
    }
  }
}
