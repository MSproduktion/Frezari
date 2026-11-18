// Zustelltiefe strikt einhalten, ebene Flächen nur örtlich, gleiche Ebenen übernehmen
import { Grid, rasterizeMesh, NEG } from '../src/core/grid.js';
import { defaultTool } from '../src/core/tools.js';
import { defaultOp, computeOperation, stepLevels, adaptiveLevels } from '../src/core/ops.js';
import { initialStock } from '../src/core/stocksim.js';
import { demoPart } from '../src/core/testparts.js';
import { meshBounds } from '../src/core/importers.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const near = (a, b) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 1e-6);
ok(near(stepLevels(21, 0, 5), [16, 11, 6, 1, 0]), 'strikt: 21 → 16, 11, 6, 1, Rest 0');
ok(near(stepLevels(21, 0, 5, true), [16.8, 12.6, 8.4, 4.2, 0]), 'gleichmäßig (Option): 5 gleiche Schichten');
const L = adaptiveLevels(21, 0, 5, [15.2, 4.2], false);
ok(near(L.filter(l => !l.flat).map(l => l.z), [16, 11, 6, 1, 0]), 'ebene Flächen verschieben die regulären Ebenen nicht');
ok(L.filter(l => l.flat).every(l => l.zNext < l.z), 'Flächenebene kennt die nächste reguläre Ebene');

// Prüfteil: jede reguläre Schicht genau 5 mm (außer Rest), Flächenebenen nur am Boden der Fläche
const pos = demoPart();
const stock = { type: 'box', xmin: -2, ymin: -2, zmin: 0, xmax: 52, ymax: 32, zmax: 21 };
const grid = Grid.around(-2, -2, 52, 32, 0.1, 8);
const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: meshBounds(pos) };
const tool = Object.assign(defaultTool('flat', 6), { fluteLength: 18 });
const op = defaultOp('adaptive', tool, 'alu'); op.stepdown = 5; op.optimalLoad = 0.8;
const r = await computeOperation(ctx, op, tool, initialStock(grid, stock));
const reg = r.info.levelZ.filter((z, i) => !r.info.levelFlat[i]);
ok(near(reg, [16, 11, 6, 1, 0]), `Ebenen strikt im 5-mm-Abstand: ${reg.join(', ')}`);
// Schnitt-Höhen in den Bahnen: nur Ebenenhöhen (keine Zwischenhöhen)
const zs = new Set(); for (let o = 0; o < r.moves.length; o += STRIDE) if (r.moves[o] === MOVE.CUT) zs.add(Math.round(r.moves[o + 3] * 1000) / 1000);
ok([...zs].every(z => r.info.levelZ.some(l => Math.abs(l - z) < 1e-6)), 'Schnitte nur auf Ebenenhöhen');
// Flächenebene 15,2 (Oberseite + Aufmaß): nur dort, wo die Oberseite ist
let flatOutside = 0;
for (let o = 0; o < r.moves.length; o += STRIDE) {
  if (r.moves[o] !== MOVE.CUT || Math.abs(r.moves[o + 3] - 15.2) > 1e-6) continue;
  const x = r.moves[o + 1], y = r.moves[o + 2];
  if (x < -6 || x > 56 || y < -6 || y > 36) flatOutside++;   // weit außerhalb des Teils hätte die Ebene nichts zu suchen
}
ok(flatOutside === 0, `Flächenebene 15,2 bleibt am Teil (${flatOutside} Punkte außerhalb)`);
let g = 0; for (let k = 0; k < grid.n; k++) if (Hc[k] > NEG / 2 && r.Sout[k] < Hc[k] - 0.05) g++;
ok(g === 0, 'keine Bauteilverletzung');

// Gerade Wände: Ebenen werden übernommen statt neu gerechnet, Ergebnis gleich
const box = (o, x0, y0, z0, x1, y1, z1) => { const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]; for (const t of [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]) for (const i of t) o.push(...v[i]); };
const pp = []; box(pp, 0, 0, 0, 40, 30, 3); box(pp, 0, 0, 0, 40, 5, 20); box(pp, 0, 25, 0, 40, 30, 20); box(pp, 0, 0, 0, 5, 30, 20); box(pp, 35, 0, 0, 40, 30, 20);
const P2 = new Float32Array(pp);
const st2 = { type: 'box', xmin: -2, ymin: -2, zmin: 0, xmax: 42, ymax: 32, zmax: 20 };
const g2 = Grid.around(-2, -2, 42, 32, 0.1, 8);
const R2 = rasterizeMesh(P2, g2);
const ctx2 = { grid: g2, Hc: R2.center, Hk: R2.cons, meshPos: P2, stock: st2, modelBox: meshBounds(P2) };
const op2 = defaultOp('adaptive', tool, 'alu'); op2.stepdown = 2; op2.optimalLoad = 0.8; op2.flatDetect = true;
const t0 = Date.now();
const r2 = await computeOperation(ctx2, op2, tool, initialStock(g2, st2));
ok(r2.info.reused >= 4, `Tasche mit geraden Wänden: ${r2.info.reused} von ${r2.info.levels} Ebenen übernommen (${Date.now() - t0} ms)`);
let g3 = 0, rest = 0; for (let k = 0; k < g2.n; k++) { if (R2.center[k] <= NEG / 2) continue; const d = r2.Sout[k] - R2.center[k]; if (d < -0.05) g3++; }
ok(g3 === 0, 'übernommene Ebenen: keine Bauteilverletzung');
// Tasche (5..35 x 5..25) unten bis 3+0,2 ausgeräumt (außer Ecken)
for (let k = 0; k < g2.n; k++) { const x = g2.cx(k % g2.nx), y = g2.cy((k / g2.nx) | 0); if (x > 9 && x < 31 && y > 9 && y < 21 && r2.Sout[k] > 3.25) rest++; }
ok(rest === 0, `Taschenboden komplett ausgeräumt (${rest} Zellen zu hoch)`);
process.exit(fails ? 1 : 0);
