// Restmaterial an einer schrägen Rinne (Boden steigt an, senkrechte Wände): Ein Schaftfräser kommt in die Kehle zwischen
// schrägem Boden und Wand grundsätzlich nicht ganz hinein – die Operation sagt das (wo, wie dick, welcher Fräser).
// Bei einer Rinne mit ebenem Boden bleibt nichts und es gibt keinen Hinweis. Dazu: Schlichten mit kleinerem Fräser
// taucht nie im Eilgang ins Material (Rampe beginnt an der Materialoberkante, nicht höchstens 5 mm über der Tiefe).
import { Grid, rasterizeMesh } from '../src/core/grid.js';
import { defaultTool } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock, StockSim } from '../src/core/stocksim.js';
import { toolProfile } from '../src/core/tools.js';
import { meshBounds } from '../src/core/importers.js';
import { STRIDE } from '../src/core/toolpath.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
// Höhenfeld als Dreiecke (Oberseite reicht für das 3-Achs-Höhenraster)
function heightMesh(f, x0, x1, y0, y1, d = 0.25) {
  const out = [], nx = Math.round((x1 - x0) / d), ny = Math.round((y1 - y0) / d);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const xa = x0 + i * d, xb = xa + d, ya = y0 + j * d, yb = ya + d;
    out.push(xa, ya, f(xa, ya), xb, ya, f(xb, ya), xb, yb, f(xb, yb), xa, ya, f(xa, ya), xb, yb, f(xb, yb), xa, yb, f(xa, yb));
  }
  return Float32Array.from(out);
}
const TOP = 20;
// Rinne 12 mm breit (x −6 … 6), vom Rand bis y = 20; Boden steigt um 0,8 mm je mm (schräg) bzw. bleibt bei 6 (eben)
const rinne = (slope) => (x, y) => (Math.abs(x) < 6 && y < 20 ? Math.min(TOP, 6 + slope * Math.max(0, y)) : TOP);
const T10 = Object.assign(defaultTool('flat', 10), { fluteLength: 40 }), T6 = Object.assign(defaultTool('flat', 6), { fluteLength: 20, id: 't6' }), T3 = Object.assign(defaultTool('flat', 3.175), { fluteLength: 40, id: 't3' });

async function run(slope) {
  const pos = heightMesh(rinne(slope), -15, 15, -10, 28), mb = meshBounds(pos);
  const stock = { type: 'box', xmin: mb.xmin, ymin: mb.ymin, zmin: 0, xmax: mb.xmax, ymax: mb.ymax, zmax: TOP };
  const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, 0.1, 8);
  const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
  const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: mb, machine: { rapidFeed: 3000 } };
  const S0 = initialStock(grid, stock);
  const o1 = Object.assign(defaultOp('adaptive', T10, 'alu'), { stepdown: 2, finish: true, finishSlopes: false });
  const r1 = await computeOperation(ctx, o1, T10, S0.slice());
  const S1 = S0.slice(); new StockSim(grid, S1, toolProfile(T10)).run(r1.moves, [r1.moves[1], r1.moves[2], r1.moves[3]]);
  const o2 = Object.assign(defaultOp('rest', T6, 'alu'), { stepdown: 2, finish: true, finishSlopes: true, finishScallop: 0.02 });
  const r2 = await computeOperation(ctx, o2, T6, S1);
  return { r2, w: r2.warnings.find(w => /^Restmaterial bleibt stehen/.test(w)) };
}
{
  const t0 = Date.now(), { w } = await run(0.8);
  console.log(`  schräge Rinne (${((Date.now() - t0) / 1000).toFixed(1)} s): ${w || '–'}`);
  const xs = w ? [...w.matchAll(/X (-?[\d,]+) Y/g)].map(m => +m[1].replace(',', '.')) : [];
  ok(!!w && /Ø6/.test(w) && xs.length && xs.every(x => Math.abs(x) > 3 && Math.abs(x) < 6), 'Schräge Rinne: Hinweis auf Restmaterial in der Kehle an den Wänden (Ø6 kommt nicht hin)');
}
{
  const { w } = await run(0);
  ok(!w, 'Rinne mit ebenem Boden: kein Hinweis auf Restmaterial');
}
// Schlichten mit Ø3,175 nach Ø10: kleine geschlossene Tasche (8 × 8 mm, 34 tief), in die der Ø10 nicht hineinpasst,
// neben einer großen Tasche – Schlicht-Zustellung 10 mm: Rampe ab der Oberkante statt Eilgang ins Material
{
  const TOP2 = 40, nut = (x, y) => ((Math.abs(x + 4) < 8 && y > 0 && y < 12) || (Math.abs(x - 11) < 4 && Math.abs(y - 6) < 4) ? 6 : TOP2);
  const pos = heightMesh(nut, -15, 15, -10, 30), mb = meshBounds(pos);
  const stock = { type: 'box', xmin: mb.xmin, ymin: mb.ymin, zmin: 0, xmax: mb.xmax, ymax: mb.ymax, zmax: TOP2 };
  const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, 0.1, 8);
  const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
  const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: mb, machine: { rapidFeed: 3000 } };
  const S0 = initialStock(grid, stock);
  const o = Object.assign(defaultOp('adaptive', T10, 'alu'), { stepdown: 2, finish: true, finishToolId: T3.id, finishStepdown: 10 });
  const r = await computeOperation(ctx, o, T10, S0.slice(), { finishTool: T3 });
  const S = S0.slice(), f = r.info.finishFrom, m = r.moves;
  new StockSim(grid, S, toolProfile(T10)).run(m.subarray(0, f * STRIDE), [m[1], m[2], m[3]]);
  const sim = new StockSim(grid, S, toolProfile(T3)); sim.run(m.subarray(f * STRIDE), [m[f * STRIDE + 1], m[f * STRIDE + 2], m[f * STRIDE + 3]]);
  const ev = sim.events.filter(e => e.type === 'eilgang');
  ok(f > 0 && !ev.length, `Schlichten Ø3,175 in der Nut (Ø10 passt nicht): kein Eilgang ins Material (${ev.length ? JSON.stringify(ev[0]) : 'frei'})`);
}
process.exit(fails ? 1 : 0);
