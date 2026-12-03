// Nutzermeldung 03.12.2026 (test.fwk): An der Wand einer rechteckigen Tasche blieb nach Adaptiv Ø6 mit Schlichten ein
// 4 mm hoher Streifen Wandaufmaß stehen (Simulation: Rippe an der Wand). Die Wasserlinie einer langen geraden Wand ist ein
// einziges Stück (8 mm); dessen letzte Prüfstelle lag genau in der Innenecke, wo die Rasterzelle schon zur Nachbarwand
// gehört – das ganze Stück fiel weg. Jetzt: Stücke fein unterteilt, am Stückende auch die Normale des Endpunkts.
// Nachbau mit den Maßen des Nutzers (Tasche x −16…12, y 13,5…36, Boden 20, Oberseite 30, Rohteil 41, Raster 0,08, Rand 14).
// Geprüft: an keiner Wand (ohne Ecken) mehr als 0,25 mm Material über dem Modell, jede Wand auf jeder Schlichthöhe
// durchgehend, nie ins Modell. Alter Stand: 611 Wandzellen bis 6 mm hoch.
import { Grid, rasterizeMesh } from '../src/core/grid.js';
import { defaultTool } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock } from '../src/core/stocksim.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const box = (o, x0, y0, z0, x1, y1, z1) => { const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]; for (const t of [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]) for (const i of t) o.push(...v[i]); };
const PX0 = -16, PX1 = 12, PY0 = 13.5, PY1 = 36, FL = 20, TOP = 30;
// Boden als eigene Fläche (sonst sieht die Bodenerkennung ihn nicht: Schwerpunkt unter einer Wand)
const p = []; box(p, PX0, PY0, 0, PX1, PY1, FL); box(p, -20, -40, 0, PX0, 40, TOP); box(p, PX1, -40, 0, 20, 40, TOP); box(p, PX0, -40, 0, PX1, PY0, TOP); box(p, PX0, PY1, 0, PX1, 40, TOP);
const pos = new Float32Array(p);
const stock = { type: 'box', xmin: -22, ymin: -42, zmin: 0, xmax: 22, ymax: 42, zmax: 41 };
const grid = Grid.around(-22, -42, 22, 42, 0.08, 14);
const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: { xmin: -20, ymin: -40, zmin: 0, xmax: 20, ymax: 40, zmax: TOP }, machine: { rapidFeed: 3000 }, cache: new Map() };
const T6 = Object.assign(defaultTool('flat', 6), { id: 't6', fluteLength: 15 });
const rect = { type: 'rect', mode: 'include', x0: -16.83953334649964, y0: -9.5, x1: 30.1, y1: 36.92218329308708 };
const op = Object.assign(defaultOp('adaptive', T6, 'holz'), { stepdown: 5, optimalLoad: 3, stockRadial: 0.1, stockAxial: 0.1, rampAngle: 1, finish: true, finishWalls: true, finishFloors: false, finishStepdown: 4, finishStockRadial: -0.05, finishThick: true, finishSteepOnly: true, boundary: { shapes: [rect], faces: [], containment: 'inside', offset: 0, inner: true, outer: true, facesEx: [] } });
const S0 = initialStock(grid, stock);
const r = await computeOperation(ctx, op, T6, S0);
const S = r.Sout;
{ let bad = 0, mx = 0, g = 0;
  for (let k = 0; k < grid.n; k++) {
    if (Hc[k] !== Hk[k]) continue;
    const x = grid.cx(k % grid.nx), y = grid.cy((k / grid.nx) | 0);
    // ins Modell: abseits der Wandkanten (dort Rasterzellen, die die Wand schneidet)
    if (S[k] < Hc[k] - 0.07) { const i = k % grid.nx, j = (k / grid.nx) | 0; let near = false; for (let dj = -2; dj <= 2 && !near; dj++) for (let di = -2; di <= 2; di++) if (Math.abs(Hc[(j + dj) * grid.nx + i + di] - Hc[k]) > 0.5) { near = true; break; } if (!near) g++; }
    if (Hc[k] > FL + 0.5 || x < PX0 || x > PX1 || y < PY0 || y > PY1) continue;
    const dw = Math.min(x - PX0, PX1 - x, y - PY0, PY1 - y);
    const dc = Math.min(Math.hypot(x - PX0, y - PY0), Math.hypot(x - PX1, y - PY0), Math.hypot(x - PX0, y - PY1), Math.hypot(x - PX1, y - PY1));
    if (dw > 0.3 || dc < 4.5) continue;   // Ecken: Ø6 kommt nicht hinein (Restmaterial)
    const e = S[k] - Hc[k]; if (e > 0.25) { bad++; mx = Math.max(mx, e); }
  }
  ok(bad === 0, `Taschenwände sauber geschlichtet (${bad} Wandzellen mit mehr als 0,25 mm, bis ${mx.toFixed(2)} mm hoch)`);
  ok(g === 0, `nie ins Modell (${g} Zellen)`); }
// jede der vier Wände auf jeder Schlichthöhe 20/22/26 von Ecke zu Ecke (Fräsermitte 3 mm vor der Wand)
{ const m = r.moves, ff = r.info.finishFrom, R = 3, walls = { links: [PX0, 'x', 1, PY0, PY1], rechts: [PX1, 'x', -1, PY0, PY1], unten: [PY0, 'y', 1, PX0, PX1], oben: [PY1, 'y', -1, PX0, PX1] };
  const cov = {};
  for (let o = ff * STRIDE; o < m.length; o += STRIDE) {
    if (m[o] !== MOVE.CUT && m[o] !== MOVE.LEAD) continue;
    const x = m[o + 1], y = m[o + 2], z = m[o + 3];
    for (const [w, [pp, ax, sg]] of Object.entries(walls)) { const d = ((ax === 'x' ? x : y) - pp) * sg - R; if (Math.abs(d) < 0.2) { const key = w + ' ' + z.toFixed(0); const v = ax === 'x' ? y : x; const c = cov[key] || (cov[key] = [1e9, -1e9]); c[0] = Math.min(c[0], v); c[1] = Math.max(c[1], v); } }
  }
  const miss = [];
  for (const [w, [, , , a, b]] of Object.entries(walls)) for (const z of [20, 22, 26]) { const c = cov[w + ' ' + z]; if (!c || c[0] > a + R + 0.5 || c[1] < b - R - 0.5) miss.push(`${w} Z${z}${c ? ` ${c[0].toFixed(1)}…${c[1].toFixed(1)}` : ' fehlt'}`); }
  ok(!miss.length, `jede Wandbahn durchgehend von Ecke zu Ecke${miss.length ? ' – lückenhaft: ' + miss.join(', ') : ''}`); }
console.log(`Laufzeit ${r.stats.timeMin.toFixed(2)} min`);
console.log(fails ? `\n${fails} FEHLER` : '\nTest Taschenwand bestanden.');
process.exit(fails ? 1 : 0);
