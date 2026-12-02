// Bereich: positive und negative Auswahl (Formen und Modellflächen) in allen Fräsarten.
// Negativ ausgewählte Stellen dürfen nicht angerührt werden – auch nicht vom Fräserrand.
import { Grid, rasterizeMesh } from '../src/core/grid.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock, StockSim } from '../src/core/stocksim.js';
import { regionMasks } from '../src/core/region.js';
import { demoPart } from '../src/core/testparts.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const pos = demoPart();
const stock = { type: 'box', xmin: -3, ymin: -3, zmin: 0, xmax: 53, ymax: 33, zmax: 21 };
const grid = Grid.around(-3, -3, 53, 33, 0.1, 8);
const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: { xmin: 0, ymin: 0, zmin: 0, xmax: 50, ymax: 30, zmax: 20 }, machine: { rapidFeed: 3000 } };
const S0 = initialStock(grid, stock);
// Flächen links (alle Ecken x ≤ 12) als negative Auswahl
const leftTris = []; for (let t = 0; t < pos.length / 9; t++) { let ok2 = true; for (let k = 0; k < 3; k++) if (pos[t * 9 + k * 3] > 12) ok2 = false; if (ok2) leftTris.push(t); }
const run = async (type, boundary, toolD = 6, tweak = {}) => {
  const tool = Object.assign(defaultTool(type === 'parallel' ? 'ball' : 'flat', toolD), { fluteLength: 22 });
  const op = Object.assign(defaultOp(type, tool, 'alu'), { finish: false }, tweak);
  op.boundary = Object.assign({}, op.boundary, boundary);
  const r = await computeOperation(ctx, op, tool, S0.slice());
  const S = S0.slice(), sim = new StockSim(grid, S, toolProfile(tool));
  const m = r.moves; if (m.length) sim.run(m, [m[1], m[2], m[3]]);
  return { r, S, R: tool.diameter / 2, events: sim.events };
};
// berührt? Zellen der negativen Auswahl, die tiefer als vorher sind
const touched = (S, exc) => { let n = 0; for (let k = 0; k < grid.n; k++) if (exc[k] && S[k] < S0[k] - 0.01) n++; return n; };
const removedOutside = (S, exc) => { let v = 0; for (let k = 0; k < grid.n; k++) if (!exc[k] && S[k] < S0[k] - 0.01) v += S0[k] - S[k]; return v * grid.h * grid.h; };
const exRect = { type: 'rect', mode: 'exclude', x0: 18, y0: -10, x1: 32, y1: 40 };
for (const [type, tweak] of [['adaptive', { stepdown: 5 }], ['pocket', { stepdown: 5 }], ['face', {}], ['parallel', { stepover: 1 }], ['waterline', { stepdown: 1 }], ['profile', { stepdown: 5, bottomMode: 'stock' }]]) {
  // 1. gezeichnetes Rechteck „nicht bearbeiten“ quer über das Teil
  const a = await run(type, { shapes: [exRect], faces: [], facesEx: [] }, 6, tweak);
  const exc = regionMasks({ shapes: [exRect] }, grid, pos).exc;
  const t1 = touched(a.S, exc), out1 = removedOutside(a.S, exc);
  ok(t1 === 0 && out1 > 1, `${type}: Rechteck ausgespart – darin nichts abgetragen (${t1} Zellen), außerhalb ${out1.toFixed(0)} mm³`);
  ok(!a.events.some(e => e.type === 'eilgang'), `${type}: kein Eilgang im Material`);
}
// 2. Modellflächen „nicht bearbeiten“ (Adaptiv, Parallel)
for (const type of ['adaptive', 'parallel']) {
  const a = await run(type, { shapes: [], faces: [], facesEx: leftTris }, 6, type === 'parallel' ? { stepover: 1 } : { stepdown: 5 });
  const exc = regionMasks({ facesEx: leftTris }, grid, pos).exc;
  const t1 = touched(a.S, exc), out1 = removedOutside(a.S, exc);
  ok(leftTris.length > 10 && t1 === 0 && out1 > 1, `${type}: ${leftTris.length} Dreiecke links ausgespart – darüber nichts abgetragen (${t1} Zellen)`);
}
// 3. gemischt: positives Rechteck rechts, darin ein negativer Kreis
{
  const inc = { type: 'rect', mode: 'include', x0: 25, y0: -10, x1: 60, y1: 40 }, exC = { type: 'circle', mode: 'exclude', cx: 40, cy: 15, r: 5 };
  const a = await run('adaptive', { shapes: [inc, exC], faces: [], facesEx: [], containment: 'outside' }, 6, { stepdown: 5 });
  const m = regionMasks({ shapes: [exC] }, grid, pos).exc;
  let leftCut = 0; for (let k = 0; k < grid.n; k++) if (grid.cx(k % grid.nx) < 18 && a.S[k] < S0[k] - 0.01) leftCut++;
  ok(touched(a.S, m) === 0 && leftCut === 0 && removedOutside(a.S, m) > 1, 'Adaptiv gemischt: nur rechts gefräst, der Kreis darin bleibt stehen (auch bei Begrenzung „außerhalb“)');
}
// 4. Modell-Umriss + gezeichnetes Rechteck: der Umriss ist die äußere Grenze, das Rechteck wählt darin aus
//    (Schnittmenge, nicht Summe – Nutzermeldung 02.12.2026: Rechteck um die Schrift, trotzdem ganzes Blatt gefräst)
{
  const { silhouetteShapes, regionMask, centerMargin, pointInRegion } = await import('../src/core/region.js');
  const sil = silhouetteShapes(pos, 3).map(pts => ({ type: 'poly', mode: 'include', pts, silhouette: true }));
  const rect = { type: 'rect', mode: 'include', x0: 30, y0: 5, x1: 70, y1: 25 };
  const mS = regionMask({ shapes: sil, faces: [], facesEx: [] }, grid, pos), mB = regionMask({ shapes: [...sil, rect], faces: [], facesEx: [] }, grid, pos);
  let nS = 0, nB = 0, outR = 0, beyond = 0;
  for (let k = 0; k < grid.n; k++) { const x = grid.cx(k % grid.nx), y = grid.cy(Math.floor(k / grid.nx)); nS += mS[k]; nB += mB[k];
    if (mB[k] && (x < 29.9 || y < 4.9 || y > 25.1)) outR++; if (mB[k] && !mS[k]) beyond++; }
  ok(sil.length > 0 && nB > 0 && nB < nS * 0.6 && outR === 0 && beyond === 0, `Umriss + Rechteck: nur das Rechteck innerhalb des Umrisses (${nB} von ${nS} Zellen, ${outR} außerhalb des Rechtecks, ${beyond} außerhalb des Umrisses)`);
  const cm = centerMargin({ shapes: [...sil, rect] }, 1, grid.h);
  ok(cm && cm(10, 15) < 0 && cm(40, 15) > 0 && cm(60, 15) < 0, 'Umriss + Rechteck: genaue Grenze (centerMargin) ebenso – links und rechts außerhalb des Umrisses nicht erlaubt');
  ok(!pointInRegion({ shapes: [...sil, rect] }, 10, 15) && pointInRegion({ shapes: [...sil, rect] }, 40, 15) && !pointInRegion({ shapes: [...sil, rect] }, 65, 15), 'Umriss + Rechteck: Bohrungsmitte nur im Rechteck und im Umriss');
  const a = await run('adaptive', { shapes: [...sil, rect], faces: [], facesEx: [], containment: 'inside' }, 6, { stepdown: 5 });
  let cutOut = 0; for (let k = 0; k < grid.n; k++) if (grid.cx(k % grid.nx) < 29 && a.S[k] < S0[k] - 0.01) cutOut++;
  ok(cutOut === 0, `Adaptiv Umriss + Rechteck: links vom Rechteck nichts gefräst (${cutOut} Zellen)`);
}
console.log(fails ? `\n${fails} FEHLER` : '\nBereichs-Test bestanden.');
process.exit(fails ? 1 : 0);
void STRIDE; void MOVE;
