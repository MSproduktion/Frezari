// Adaptives Ausräumen: unten bleiben statt abheben, wo der Weg auf der aktuellen Höhe schon frei ist.
// Vergleich mit „immer abheben“ (Unten bleiben bis 0): weniger Abheben, nicht langsamer, sicher (kein Eilgang
// im Material, keine Bauteilverletzung, Verbindungen streifen das Material höchstens).
import { Grid, rasterizeMesh, NEG } from '../src/core/grid.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock, StockSim } from '../src/core/stocksim.js';
import { demoPart, holePlate } from '../src/core/testparts.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
for (const [name, pos, box] of [['Prüfteil', demoPart(), [0, 0, 0, 50, 30, 20]], ['Lochplatte', holePlate(), [0, 0, 0, 60, 40, 18]]]) {
  const stock = { type: 'box', xmin: box[0] - 3, ymin: box[1] - 3, zmin: box[2], xmax: box[3] + 3, ymax: box[4] + 3, zmax: box[5] + 1 };
  const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, 0.08, 8);
  const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
  const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: { xmin: box[0], ymin: box[1], zmin: box[2], xmax: box[3], ymax: box[4], zmax: box[5] }, machine: { rapidFeed: 3000 } };
  const tool = Object.assign(defaultTool('flat', 3.175), { fluteLength: 12 });
  const run = async (stay) => {
    const op = defaultOp('adaptive', tool, 'alu'); op.stepdown = 3; op.stockRadial = 0.2; op.finish = false; op.maxStayDown = stay;
    const r = await computeOperation(ctx, op, tool, initialStock(grid, stock));
    const m = r.moves; let lifts = 0, linkVol = 0;
    const S = initialStock(grid, stock), sim = new StockSim(grid, S, toolProfile(tool));
    let p = [m[1], m[2], m[3]];
    for (let o = 0; o < m.length; o += STRIDE) {
      if (o && m[o] === MOVE.RAPID && m[o + 3] > m[o + 3 - STRIDE] + 0.5) lifts++;
      const v0 = sim.removed; p = sim.run(m, p, o / STRIDE, o / STRIDE + 1);
      if (m[o] === MOVE.LINK) linkVol += sim.removed - v0;
    }
    let gouge = 0; for (let k = 0; k < grid.n; k++) if (Hc[k] > NEG / 2 && S[k] < Hc[k] - 0.05) gouge++;
    return { r, lifts, linkVol, gouge, rapidIn: sim.events.filter(e => e.type === 'eilgang').length };
  };
  const a = await run(0), b = await run(defaultOp('adaptive', tool, 'alu').maxStayDown);
  console.log(`${name}: immer abheben ${a.lifts}× ${a.r.stats.timeMin.toFixed(2)} min · unten bleiben ${b.lifts}× ${b.r.stats.timeMin.toFixed(2)} min, Verbindungen streifen ${b.linkVol.toFixed(2)} mm³`);
  ok(b.lifts < a.lifts * 0.7, `${name}: deutlich weniger Abheben (${b.lifts} statt ${a.lifts})`);
  ok(b.r.stats.timeMin <= a.r.stats.timeMin * 1.001, `${name}: nicht langsamer`);
  ok(b.gouge === 0 && b.rapidIn === 0, `${name}: keine Bauteilverletzung, kein Eilgang im Material`);
  ok(b.linkVol < 0.02 * b.r.stats.timeMin * 60 + 5, `${name}: Verbindungen schneiden kaum Material (${b.linkVol.toFixed(2)} mm³)`);
}
console.log(fails ? `\n${fails} FEHLER` : '\nUnten-bleiben-Test bestanden.');
process.exit(fails ? 1 : 0);
