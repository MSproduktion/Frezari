// Schnelltest: adaptives Ausräumen auf dem Prüfteil, Zeit + Plausibilität
import { Grid, rasterizeMesh, NEG } from '../src/core/grid.js';
import { defaultTool } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock } from '../src/core/stocksim.js';
import { demoPart } from '../src/core/testparts.js';

const h = +(process.argv[2] || 0.1);
const pos = demoPart();
const stock = { type: 'box', xmin: -2, ymin: -2, zmin: 0, xmax: 52, ymax: 32, zmax: 21 };
const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, h, 8);
let t = Date.now();
const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
console.log('Raster', grid.nx, 'x', grid.ny, Date.now() - t, 'ms');
const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: { xmin: 0, ymin: 0, zmin: 0, xmax: 50, ymax: 30, zmax: 20 }, machine: { rapidFeed: 3000 } };
const S0 = initialStock(grid, stock);
const tool = defaultTool('flat', 6); tool.fluteLength = 18;
const op = defaultOp('adaptive', tool, 'alu');
op.stepdown = 5; op.optimalLoad = 0.8;
t = Date.now();
const res = await computeOperation(ctx, op, tool, S0, { progress: (f, s) => process.stdout.write(`\r${(f * 100).toFixed(0)}% ${s}      `) });
console.log('\nAdaptiv:', Date.now() - t, 'ms', res.info, res.warnings, 'Bewegungen', res.stats.count, 'Zeit', res.stats.timeMin.toFixed(1), 'min');
// Rest prüfen
let maxRest = 0, gouge = 0;
for (let k = 0; k < grid.n; k++) {
  if (Hc[k] <= NEG / 2) continue;
  const d = res.Sout[k] - Hc[k];
  if (d < -0.05) gouge++;
}
console.log('Gouges(>0.05)', gouge, 'Events', res.info.simEvents.length);
import { renderTop } from './render.js';
import { StockSim } from '../src/core/stocksim.js';
import { toolProfile } from '../src/core/tools.js';
const out = process.env.OUT || '/tmp';
renderTop(out + '/adaptive_all.png', grid, res.Sout, Hc, res.moves, { zmax: 21 });
renderTop(out + '/adaptive_z6.png', grid, res.Sout, Hc, res.moves, { zmax: 21, zFilter: 6 });
// unabhängige Nachsimulation mit Umschlingungsstatistik
const S2 = initialStock(grid, stock);
const sim = new StockSim(grid, S2, toolProfile(tool));
sim.enableEngagementStats();
sim.run(res.moves, [res.moves[1], res.moves[2], 30]);
const E = sim.eng;
console.log('Zustellung seitlich: Mittel', (E.sum / E.n).toFixed(3), 'max', E.max.toFixed(3), 'bei', E.at?.map(v => v.toFixed(1)), 'n', E.n);
const hist = Array.from(E.hist).map((v, i) => `${(i / 40 * 6).toFixed(2)}:${v}`).filter(s => !s.endsWith(':0'));
console.log(hist.join(' '));
