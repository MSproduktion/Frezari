// Automatisch planen: Kette aus Bibliothek und Modell anlegen, ganz durchrechnen – Teil unverletzt, kaum Rest, Bohrungen frei
import { Grid, rasterizeMesh, NEG } from '../src/core/grid.js';
import { defaultLibrary, toolProfile } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock, StockSim } from '../src/core/stocksim.js';
import { demoPart, holePlate } from '../src/core/testparts.js';
import { meshBounds, computeFaceGroups } from '../src/core/importers.js';
import { findHoles } from '../src/core/holes.js';
import { autoPlan, analyseModel } from '../src/core/autoplan.js';
import { pathStats } from '../src/core/toolpath.js';
import { nodePool } from './nodepool.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const lib = defaultLibrary();
const pool = nodePool();

// gewölbtes Teil: Halbkugel auf einer Platte
function domePart() {
  const P = [], tri = (a, b, c) => P.push(...a, ...b, ...c);
  const box = (x0, y0, z0, x1, y1, z1) => { const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]; for (const [a, b, c, d] of [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]) { tri(v[a], v[b], v[c]); tri(v[a], v[c], v[d]); } };
  box(0, 0, 0, 40, 40, 6);
  const R = 14, cx = 20, cy = 20, N = 32, M = 12;
  const pt = (i, j) => { const th = (i / N) * 2 * Math.PI, ph = (j / M) * Math.PI / 2; return [cx + R * Math.cos(ph) * Math.cos(th), cy + R * Math.cos(ph) * Math.sin(th), 6 + R * Math.sin(ph)]; };
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = pt(i, j), b = pt(i + 1, j), c = pt(i + 1, j + 1), d = pt(i, j + 1); tri(a, b, c); if (j < M - 1) tri(a, c, d); }
  return Float32Array.from(P);
}

const parts = [
  ['Prüfteil', demoPart(), { type: 'box', xmin: -2, ymin: -2, zmin: 0, xmax: 52, ymax: 32, zmax: 22 }],
  ['Lochplatte', holePlate(), { type: 'box', xmin: -2, ymin: -2, zmin: 0, xmax: 62, ymax: 42, zmax: 19 }],
  ['Kuppel', domePart(), { type: 'box', xmin: -2, ymin: -2, zmin: 0, xmax: 42, ymax: 42, zmax: 21 }],
];
for (const [name, pos, st] of parts) {
  const mb = meshBounds(pos), holes = findHoles(pos, computeFaceGroups(pos));
  const plan = autoPlan({ pos, modelBox: mb, stock: st, holes, tools: lib });
  const grid = Grid.around(st.xmin, st.ymin, st.xmax, st.ymax, 0.2, 12);
  const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
  const ctx = { grid, Hc, Hk, meshPos: pos, stock: st, modelBox: mb, machine: { rapidFeed: 3000 }, cache: new Map(), pool };
  const S0 = initialStock(grid, st);
  let S = S0, tMin = 0, gouge = 0;
  const kept = [];
  for (const s of plan.steps) {
    const tool = lib.find(t => t.id === s.toolId);
    const op = Object.assign(defaultOp(s.type, tool), s.patch || {});
    if (s.holes) op.holeData = holes.filter(h => s.holes.includes(h.groups[0]));
    const Sin = op.restFromPrevious || ['parallel', 'pencil', 'waterline', 'rest'].includes(op.type) ? S : S0;   // wie im Rechen-Worker
    const r = await computeOperation(ctx, op, tool, Sin, { load: { stock: S, material: 'alu' } });
    const st2 = pathStats(r.moves);
    if (st2.length.cut < 1) continue;   // ohne Arbeit: fällt weg
    kept.push(s.type); tMin += st2.timeMin;
    const S2 = S.slice(); new StockSim(grid, S2, toolProfile(tool)).run(r.moves, [r.moves[1], r.moves[2], r.moves[3]]); S = S2;
  }
  let rest = 0, cells = 0;
  for (let k = 0; k < grid.n; k++) { if (Hc[k] <= NEG / 2 || S0[k] <= NEG / 2) continue; cells++; if (S[k] < Hc[k] - 0.05) gouge++; if (S[k] > Hc[k] + 0.1) rest++; }
  const restPct = 100 * rest / cells;
  ok(gouge === 0 && restPct < (name === 'Kuppel' ? 3 : 6) && kept.length >= 1, `${name}: ${plan.analysis.curved ? 'gewölbt' : 'kantig'} → ${kept.join(' → ')}; ${tMin.toFixed(1)} min, Rest > 0,1 mm auf ${restPct.toFixed(1)} % der Fläche, Teil unverletzt (${gouge})`);
  if (name === 'Kuppel') ok(plan.analysis.curved && plan.steps.some(s => s.type === 'waterline' && lib.find(t => t.id === s.toolId).type === 'ball'), 'Kuppel: Kugelfräser mit Wasserlinie + flachen Bereichen');
  if (name === 'Lochplatte') ok(plan.steps.some(s => s.type === 'bore' || s.type === 'drill') && plan.steps.find(s => s.type === 'adaptive').patch.ignoreHoles, 'Lochplatte: kleine Bohrungen gebohrt/Helix, Adaptiv lässt sie aus');
}
// ohne Schaftfräser: klarer Hinweis statt Fehler
{ const r = autoPlan({ pos: demoPart(), modelBox: meshBounds(demoPart()), stock: parts[0][2], tools: lib.filter(t => t.type === 'ball') }); ok(!r.steps.length && /Schaftfräser/.test(r.notes[0]), 'Ohne Schaftfräser: Hinweis'); }
pool.close();
console.log(fails ? `${fails} FEHLER` : 'Automatisch planen: alles bestanden.');
process.exit(fails ? 1 : 0);
