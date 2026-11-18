// Kontur entlang einer gezeichneten Form (Reiter „Bereich“): außen, innen, auf der Linie – auch neben dem Modell;
// Stellen, an denen der Fräser ins Modell schneiden würde, fallen weg.
import { Grid, rasterizeMesh } from '../src/core/grid.js';
import { defaultTool } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock } from '../src/core/stocksim.js';
import { holePlate } from '../src/core/testparts.js';
import { meshBounds } from '../src/core/importers.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const pos = holePlate();                       // Platte 60 × 40 (z 0..10) mit Zapfen
const stock = { type: 'box', xmin: -2, ymin: -2, zmin: 0, xmax: 100, ymax: 42, zmax: 19 };
const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, 0.1, 12);
const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: meshBounds(pos) };
const S0 = initialStock(grid, stock);
const T = Object.assign(defaultTool('flat', 6), { number: 1, fluteLength: 22, shankDiameter: 6, stickout: 30 });

async function run(shapes, tweak = {}) {
  const op = Object.assign(defaultOp('profile', T), { contourFrom: 'shape', bottomMode: 'value', bottom: 15, stepdown: 2 }, tweak);
  op.boundary = { shapes, faces: [], facesEx: [], containment: 'center', offset: 0 };
  const r = await computeOperation(ctx, op, T, S0.slice());
  let bb = [Infinity, Infinity, -Infinity, -Infinity], n = 0, zs = new Set(), turn = 0, prev = null;
  for (let o = 0; o < r.moves.length; o += STRIDE) {
    if (r.moves[o] !== MOVE.CUT) { prev = null; continue; }
    const x = r.moves[o + 1], y = r.moves[o + 2]; n++; zs.add(Math.round(r.moves[o + 3] * 100) / 100);
    bb = [Math.min(bb[0], x), Math.min(bb[1], y), Math.max(bb[2], x), Math.max(bb[3], y)];
    if (prev) turn += prev[0] * y - x * prev[1];
    prev = [x, y];
  }
  return { r, bb, n, zs: [...zs].sort((a, b) => b - a), turn };
}
const near = (a, b, t = 0.06) => Math.abs(a - b) < t;
const rect = { type: 'rect', mode: 'include', x0: 70, y0: 10, x1: 90, y1: 30 };
{
  const { bb, n, zs, turn, r } = await run([rect], { shapeSide: 'outside' });
  ok(n > 10 && near(bb[0], 67) && near(bb[2], 93) && near(bb[1], 7) && near(bb[3], 33), `außen: Fräsermitte R neben dem Rechteck (${bb.map(v => v.toFixed(2))})`);
  ok(zs.length === 2 && zs[zs.length - 1] === 15, `Tiefen in Schichten bis 15 (${zs})`);
  ok(turn < 0, 'außen im Gleichlauf: im Uhrzeigersinn');
  ok(!r.warnings.length, 'keine Hinweise: ' + (r.warnings.join(' | ') || '-'));
}
{
  const { bb, n, turn } = await run([rect], { shapeSide: 'inside' });
  ok(n > 10 && near(bb[0], 73) && near(bb[2], 87) && near(bb[1], 13) && near(bb[3], 27), `innen: Fräsermitte R innerhalb (${bb.map(v => v.toFixed(2))})`);
  ok(turn > 0, 'innen im Gleichlauf: gegen den Uhrzeigersinn');
}
{
  const { bb } = await run([rect], { shapeSide: 'on' });
  ok(near(bb[0], 70) && near(bb[2], 90), `auf der Linie: Fräsermitte auf dem Rechteck (${bb.map(v => v.toFixed(2))})`);
  const { bb: bc } = await run([{ type: 'circle', mode: 'include', cx: 80, cy: 20, r: 8 }], { shapeSide: 'outside' });
  ok(near(bc[0], 69, 0.08) && near(bc[2], 91, 0.08), `Kreis außen: Radius 8 + 3 (${bc.map(v => v.toFixed(2))})`);
  const { n: ns, r: rs } = await run([{ type: 'circle', mode: 'include', cx: 80, cy: 20, r: 2 }], { shapeSide: 'inside' });
  ok(ns === 0 && rs.warnings.some(w => w.includes('zu klein')), 'Kreis Ø4 innen mit Ø6-Fräser: keine Bahn, Hinweis');
}
{
  // Rechteck über die Platte (x 50..80): Teil der Bahn läge im Modell -> ausgelassen, Rest gefräst
  const { r, n, bb } = await run([{ type: 'rect', mode: 'include', x0: 50, y0: 10, x1: 80, y1: 30 }], { shapeSide: 'outside', bottom: 9 });
  let bad = 0; for (let o = 0; o < r.moves.length; o += STRIDE) if (r.moves[o] === MOVE.CUT && r.moves[o + 1] < 60 + 3 - 0.05 && r.moves[o + 3] < 10 - 0.02) bad++;
  ok(n > 10 && bad === 0 && r.warnings.some(w => w.includes('ins 3D-Modell')), `über dem Modell: ausgelassen, Hinweis (${bad} Punkte im Modell, x bis ${bb[2].toFixed(1)})`);
  const { r: r0 } = await run([]);
  ok(r0.warnings.some(w => w.includes('keine Form')), 'ohne Form: Hinweis');
}
console.log(fails ? `${fails} FEHLER` : 'Alle Prüfungen bestanden.');
process.exit(fails ? 1 : 0);
