// Ecken nachfahren (Pencil): Kugelfräser fährt genau die Innenkanten ab.
//   Tasche 16 × 16, Boden Z 5 in Block Z 10: Bahn auf dem Boden, Abstand zur Wand = Kugelradius (Ecke voll erreicht)
//   V-Rinne (Flanken 30°): Bahn genau in der Rinne
import { Grid, rasterizeMesh } from '../src/core/grid.js';
import { defaultTool } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock } from '../src/core/stocksim.js';
import { meshBounds } from '../src/core/importers.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';
import { holePlate } from '../src/core/testparts.js';
import { NEG } from '../src/core/grid.js';
import { StockSim } from '../src/core/stocksim.js';
import { toolProfile, defaultLibrary } from '../src/core/tools.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
// Höhenfeld z(x, y) als Dreiecksnetz (Raster d), Seiten offen – reicht für die Höhenkarte
const field = (f, a, d) => { const t = [], n = Math.round(2 * a / d); for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
  const x0 = -a + i * d, y0 = -a + j * d, x1 = x0 + d, y1 = y0 + d, P = (x, y) => [x, y, f(x, y)];
  t.push(...P(x0, y0), ...P(x1, y0), ...P(x1, y1), ...P(x0, y0), ...P(x1, y1), ...P(x0, y1)); } return new Float32Array(t); };
const T = Object.assign(defaultTool('ball', 4), { fluteLength: 12 }), R = 2;
const run = async (pos, op = {}) => {
  const mb = meshBounds(pos), stock = { type: 'box', xmin: mb.xmin, xmax: mb.xmax, ymin: mb.ymin, ymax: mb.ymax, zmin: 0, zmax: mb.zmax };
  const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, 0.05, 6), { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
  const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: mb, machine: { rapidFeed: 3000 } };
  const o = Object.assign(defaultOp('pencil', T, 'alu'), op), r = await computeOperation(ctx, o, T, initialStock(grid, stock));
  const pts = []; for (let k = 0; k < r.moves.length; k += STRIDE) if (r.moves[k] === MOVE.CUT) pts.push([r.moves[k + 1], r.moves[k + 2], r.moves[k + 3]]);
  return { r, pts };
};
{ // Tasche mit senkrechten Wänden
  const t = [], quad = (a, b, c, d) => t.push(...a, ...b, ...c, ...a, ...c, ...d), C = [[-8, -8], [8, -8], [8, 8], [-8, 8]], O = [[-15, -15], [15, -15], [15, 15], [-15, 15]];
  quad([...C[0], 5], [...C[1], 5], [...C[2], 5], [...C[3], 5]);
  for (let q = 0; q < 4; q++) { const a = C[q], b = C[(q + 1) % 4], A = O[q], B = O[(q + 1) % 4]; quad([...a, 5], [...a, 10], [...b, 10], [...b, 5]); quad([...a, 10], [...A, 10], [...B, 10], [...b, 10]); }
  const { r, pts } = await run(new Float32Array(t));
  const floor = pts.filter(p => Math.abs(p[2] - 5) < 0.02 && Math.max(Math.abs(p[0]), Math.abs(p[1])) > 4);
  let dev = 0; for (const [x, y] of floor) dev = Math.max(dev, Math.abs(Math.max(Math.abs(x), Math.abs(y)) - (8 - R)));
  ok(floor.length >= 4 && floor.length === pts.length, `Tasche: ${pts.length} Punkte, ${floor.length} auf dem Boden an der Wand (${r.warnings.join(' ') || 'keine Hinweise'})`);
  const cor = [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([sx, sy]) => Math.min(...pts.map(p => Math.hypot(p[0] - sx * (8 - R), p[1] - sy * (8 - R))))), cm = Math.max(...cor);
  ok(cm < 0.05, `Tasche: alle vier Ecken angefahren (höchstens ${cm.toFixed(3)} mm daneben)`);
  ok(dev < 0.04, `Tasche: Abstand zur Wand ${(8 - R).toFixed(2)} ± ${dev.toFixed(3)} mm`);
}
{ // Schaft gegen das Rohteil (03.12.2026): Tasche mit 0,3 mm Aufmaß überall, Kugel Ø4 mit Schaft Ø6 – Schneide 6 reicht
  // (Schaft beginnt über der Wandoberkante + Aufmaß), Schneide 4 nicht: dann keine Eckenbahn, Hinweis, nie Schaftberührung
  const t = [], quad = (a, b, c, d) => t.push(...a, ...b, ...c, ...a, ...c, ...d), C = [[-8, -8], [8, -8], [8, 8], [-8, 8]], O = [[-15, -15], [15, -15], [15, 15], [-15, 15]];
  quad([...C[0], 5], [...C[1], 5], [...C[2], 5], [...C[3], 5]);
  for (let q = 0; q < 4; q++) { const a = C[q], b = C[(q + 1) % 4], A = O[q], B = O[(q + 1) % 4]; quad([...a, 5], [...a, 10], [...b, 10], [...b, 5]); quad([...a, 10], [...A, 10], [...B, 10], [...b, 10]); }
  const pos = new Float32Array(t), mb = meshBounds(pos), stock = { type: 'box', xmin: mb.xmin, xmax: mb.xmax, ymin: mb.ymin, ymax: mb.ymax, zmin: 0, zmax: 10.3 };
  const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, 0.1, 6), { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
  const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: mb, machine: { rapidFeed: 3000 } };
  const Sin = new Float32Array(grid.n); for (let k = 0; k < grid.n; k++) Sin[k] = Hc[k] > NEG / 2 ? Hc[k] + 0.3 : NEG;
  for (const fl of [6, 4]) {
    const Ts = Object.assign(defaultTool('ball', 4), { fluteLength: fl, shankDiameter: 6 });
    const r = await computeOperation(ctx, defaultOp('pencil', Ts, 'alu'), Ts, Sin.slice());
    const sim = new StockSim(grid, Sin.slice(), toolProfile(Ts)); if (r.moves.length) sim.run(r.moves, [r.moves[1], r.moves[2], r.moves[3]]);
    // Eckenbahn = Punkte nahe der Wand (Abstand Kugelradius); die Runde 3 mm vor der Wand (Rand der Schaft-Anhebung durch
    // das Modell selbst) zählt nicht
    let cut = 0; for (let k = 0; k < r.moves.length; k += STRIDE) if (r.moves[k] === MOVE.CUT && Math.max(Math.abs(r.moves[k + 1]), Math.abs(r.moves[k + 2])) > 5.5) cut++;
    const sh = sim.events.filter(e => e.type === 'schaft').length, warn = r.warnings.some(w => /Schaft dort das Rohteil/.test(w));
    ok(!sh && (fl === 6 ? cut > 4 && !warn : !cut && warn), `Schaft gegen Rohteil, Schneide ${fl}: ${cut} Schnitte, Schaftberührung ${sh}, Hinweis ${warn}`);
  }
}
{ // V-Rinne entlang Y
  const tn = Math.tan(30 * Math.PI / 180), { pts } = await run(field((x) => 5 + Math.abs(x) * tn, 10, 0.25));
  let dx = 0, dz = 0; for (const [x, y, z] of pts) { if (Math.abs(y) > 9) continue; dx = Math.max(dx, Math.abs(x)); dz = Math.max(dz, Math.abs(z - (5 + R / Math.cos(30 * Math.PI / 180) - R))); }
  ok(pts.length > 2 && dx < 0.03 && dz < 0.03, `V-Rinne: Bahn in der Rinne (x ± ${dx.toFixed(3)}, z ± ${dz.toFixed(3)} mm, ${pts.length} Punkte)`);
}
{ // glatte Fläche ohne Kante: keine Bahn
  const { pts } = await run(field((x, y) => 5 + 0.02 * (x * x + y * y), 10, 0.25));
  ok(pts.length === 0, `glatte Mulde ohne Kante: keine Bahn (${pts.length} Punkte)`);
}
{ // Lochplatte (Zapfen Ø8 auf Z 10, Bohrungen): Bahn um den Zapfen am Fuß, Modell nirgends verletzt (Raster 0,05)
  const pos = holePlate(), mb = meshBounds(pos), Tb = defaultLibrary().find(t => t.type === 'ball'), Rb = Tb.diameter / 2;
  const stock = { type: 'box', xmin: -3, xmax: 63, ymin: -3, ymax: 43, zmin: 0, zmax: 19 };
  const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, 0.05, 6), { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
  const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: mb, machine: { rapidFeed: 3000 } }, S0 = initialStock(grid, stock);
  const r = await computeOperation(ctx, defaultOp('pencil', Tb, 'alu'), Tb, S0), S = S0.slice();
  new StockSim(grid, S, toolProfile(Tb)).run(r.moves, [r.moves[1], r.moves[2], 50]);
  let bad = 0; for (let k = 0; k < grid.n; k++) if (Hc[k] > NEG / 2 && S[k] > NEG / 2 && S[k] - Hc[k] < -0.02) bad++;
  let lo = 0, hi = 0; for (let k = 0; k < r.moves.length; k += STRIDE) { if (r.moves[k] !== MOVE.CUT) continue; if (Math.abs(Math.hypot(r.moves[k + 1] - 48, r.moves[k + 2] - 20) - (4 + Rb)) < 0.05) { if (r.moves[k + 3] < 10.01) lo++; else hi++; } }
  ok(bad === 0, `Lochplatte: Modell nirgends verletzt (${bad} Zellen)`);
  ok(lo > 20 && hi === 0, `Lochplatte: Bahn um den Zapfen am Fuß (${lo} Punkte unten, ${hi} oben)`);
}
console.log(fails ? `${fails} Fehler` : 'Alle Pencil-Tests bestanden.');
process.exit(fails ? 1 : 0);
