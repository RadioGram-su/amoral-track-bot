// node evalcli.mjs '{"char.predator.margin":1.4}' [np] [nm] [nd] [nh] [so]
import { Pool, evaluate, fmt } from './lib.mjs';
const patch = JSON.parse(process.argv[2] || '{}');
const a = process.argv.slice(3).map(Number);
const d = (i, v) => (Number.isFinite(a[i]) ? a[i] : v);
const pool = new Pool(4);
const t0 = Date.now();
const [m] = await evaluate(pool, [patch], { np: d(0, 10), nm: d(1, 8), nd: d(2, 4), nh: d(3, 0), so: d(4, 3000) });
console.log(fmt(m));
console.log('parts', JSON.stringify(Object.fromEntries(Object.entries(m.parts).map(([k, v]) => [k, +v.toFixed(1)]))), 'N', m.N, 'time', ((Date.now() - t0) / 1000).toFixed(1) + 's', 'mirror slot0', m.mir0 + '/' + m.mirN, 'pair slot0', m.slot0 + '/' + m.slotN);
pool.close();
