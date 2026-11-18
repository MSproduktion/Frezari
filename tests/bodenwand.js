// Schlichten: Wand am Fuß (Wandbahn auf Bodenhöhe) liegt genau an der Wand. Vorher galt der Boden auf seiner eigenen
// Höhe als Wand: Die Bahn lief am falschen Rand, an der Wand blieb nur der erste Bodenring (0,2 mm zu weit weg).
import { Grid, rasterizeMesh } from '../src/core/grid.js';
import { defaultTool } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock } from '../src/core/stocksim.js';
import { meshBounds } from '../src/core/importers.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';
// Teil wie das Prüfstück „Test_Körper“: Zylinder Ø34 (Z 3–10), darauf Würfel 23 × 23 (Z 10–15)
const tri = [];
const quad = (a, b, c, d) => tri.push(...a, ...b, ...c, ...a, ...c, ...d);
const N = 96, R0 = 17;
for (let k = 0; k < N; k++) {
  const a0 = 2 * Math.PI * k / N, a1 = 2 * Math.PI * (k + 1) / N, p0 = [R0 * Math.cos(a0), R0 * Math.sin(a0)], p1 = [R0 * Math.cos(a1), R0 * Math.sin(a1)];
  quad([...p0, 3], [...p1, 3], [...p1, 10], [...p0, 10]);
  tri.push(0, 0, 3, ...p1, 3, ...p0, 3);
  // Deckfläche Z 10 außerhalb des Würfels: Fächer vom Würfelrand (Strahl durch die Würfelkante) zum Kreis
  const e0 = 11.5 / Math.max(Math.abs(p0[0]), Math.abs(p0[1])) * 1, e1 = 11.5 / Math.max(Math.abs(p1[0]), Math.abs(p1[1]));
  // außen 1e-6 tiefer (wie in echten STEP-Dateien: Rundung im letzten Bit), damit die Bodenhöhe knapp unter 10 liegt
  quad([p0[0] * e0, p0[1] * e0, 10], [p1[0] * e1, p1[1] * e1, 10], [...p1, 10 - 1e-6], [...p0, 10 - 1e-6]);
}
const s2 = 11.5, C = [[-s2, -s2], [s2, -s2], [s2, s2], [-s2, s2]];
for (let k = 0; k < 4; k++) { const a = C[k], b = C[(k + 1) % 4]; quad([...a, 10], [...b, 10], [...b, 15], [...a, 15]); }
quad([...C[0], 15], [...C[1], 15], [...C[2], 15], [...C[3], 15]);
const pos = new Float32Array(tri);
const mb = meshBounds(pos), ZF = 10;
const stock = { type: 'cyl', cx: 0, cy: 0, r: 17.5, zmax: 16, zmin: -10, xmin: -17.5, xmax: 17.5, ymin: -17.5, ymax: 17.5 };
const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, 0.05, 6);
const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: mb, machine: { rapidFeed: 3000 } };
const T = Object.assign(defaultTool('flat', 3.175), { fluteLength: 12 });
const o = defaultOp('adaptive', T, 'alu'); o.stepdown = 3; o.finish = true; o.finishStepdown = 8;
const m = (await computeOperation(ctx, o, T, initialStock(grid, stock))).moves;
// Würfel: Abstand der Bahn auf Z 10 an den Seitenmitten (Soll 11,5 + R)
const wallDist = (m) => { let dmin = Infinity;
for (let i = 1; i < m.length / STRIDE; i++) {
  const o2 = i * STRIDE; if (m[o2] === MOVE.RAPID || Math.abs(m[o2 + 3] - ZF) > 1e-3 || Math.abs(m[o2 - STRIDE + 3] - ZF) > 1e-3) continue;
  const ax = m[o2 - STRIDE + 1], ay = m[o2 - STRIDE + 2], bx = m[o2 + 1], by = m[o2 + 2];
  for (let q = 0; q <= 20; q++) { const x = ax + (bx - ax) * q / 20, y = ay + (by - ay) * q / 20; if (Math.min(Math.abs(x), Math.abs(y)) < 8) dmin = Math.min(dmin, Math.max(Math.abs(x), Math.abs(y))); }
} return dmin; };
const dmin = wallDist(m);
const soll = 11.5 + T.diameter / 2, ok = Math.abs(dmin - soll) < 0.015;
console.log((ok ? 'OK    ' : 'FEHLER ') + `Wandbahn am Fuß des Würfels: Abstand ${dmin.toFixed(4)} mm, Soll ${soll.toFixed(4)} (vorher etwa +0,2 mm)`);
// Leerdurchgang: jede Wandbahn zweimal (Schnittlänge auf Z 10 an den Würfelseiten etwa doppelt)
const wallLen = (mv) => { let L = 0; for (let i = 1; i < mv.length / STRIDE; i++) { const o2 = i * STRIDE; if (mv[o2] !== MOVE.CUT || Math.abs(mv[o2 + 3] - ZF) > 1e-3 || Math.abs(mv[o2 - STRIDE + 3] - ZF) > 1e-3) continue;
  const x = mv[o2 + 1], y = mv[o2 + 2]; if (Math.abs(Math.max(Math.abs(x), Math.abs(y)) - 13.0875) < 0.01) L += Math.hypot(x - mv[o2 - STRIDE + 1], y - mv[o2 - STRIDE + 2]); } return L; };
o.finishSpring = true;
const m2 = (await computeOperation(ctx, o, T, initialStock(grid, stock))).moves, l1 = wallLen(m), l2 = wallLen(m2), ok2 = l2 > 1.8 * l1 && l1 > 50;
console.log((ok2 ? 'OK    ' : 'FEHLER ') + `Leerdurchgang Wände: Wandbahn an den Würfelseiten ${l1.toFixed(0)} → ${l2.toFixed(0)} mm`);
// negatives Aufmaß seitlich (Maß korrigieren): Bahn 0,05 näher an der Wand
o.finishSpring = false; o.finishStockRadial = -0.05;
const d3 = wallDist((await computeOperation(ctx, o, T, initialStock(grid, stock))).moves), ok3 = Math.abs(d3 - (soll - 0.05)) < 0.015;
console.log((ok3 ? 'OK    ' : 'FEHLER ') + `Aufmaß seitlich −0,05: Abstand ${d3.toFixed(4)} mm, Soll ${(soll - 0.05).toFixed(4)}`);
process.exit(ok && ok2 && ok3 ? 0 : 1);
