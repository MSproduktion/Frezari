// Adaptiv „Bohrungen ignorieren“: Bohrungen bis Ø werden nicht ausgeräumt, größere schon
import { Grid, rasterizeMesh } from '../src/core/grid.js';
import { defaultTool } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock } from '../src/core/stocksim.js';
import { holePlate } from '../src/core/testparts.js';
import { meshBounds } from '../src/core/importers.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const pos = holePlate(), mb = meshBounds(pos);
const stock = { type: 'box', xmin: mb.xmin - 3, ymin: mb.ymin - 3, zmin: 0, xmax: mb.xmax + 3, ymax: mb.ymax + 3, zmax: mb.zmax + 1 };
const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, 0.1, 6);
const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: mb, machine: { rapidFeed: 3000 } };
const T = Object.assign(defaultTool('flat', 2), { fluteLength: 12 });
// Schnitte in einer Bohrung (Mitte cx/cy, Radius r) unterhalb der Plattenoberseite (Z 10)
const inHole = (m, cx, cy, r) => { let c = 0; for (let o = 0; o < m.length; o += STRIDE) if (m[o] !== MOVE.RAPID && m[o + 3] < 9.5 && Math.hypot(m[o + 1] - cx, m[o + 2] - cy) < r) c++; return c; };
const run = async (ign, dia) => { const o = defaultOp('adaptive', T, 'alu'); o.stepdown = 3; o.ignoreHoles = ign; o.holeDia = dia; return (await computeOperation(ctx, o, T, initialStock(grid, stock))).moves; };
const m0 = await run(false, 10), m1 = await run(true, 8), m2 = await run(true, 6);
const H = [[12, 10, 2.5], [12, 30, 2.5], [30, 20, 3.4]], cnt = (m) => H.map(([x, y, r]) => inHole(m, x, y, r));
const c0 = cnt(m0), c1 = cnt(m1), c2 = cnt(m2);
ok(c0.every(v => v > 0), `ohne Haken: alle Bohrungen ausgeräumt (${c0.join('/')} Punkte)`);
ok(c1.every(v => v === 0), `bis Ø8: keine Bohrung ausgeräumt (${c1.join('/')})`);
ok(c2[0] === 0 && c2[1] === 0 && c2[2] > 0, `bis Ø6: Ø5 ignoriert, Ø6,8 ausgeräumt (${c2.join('/')})`);
process.exit(fails ? 1 : 0);
