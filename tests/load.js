// Gleichmäßige Last: Bei Strategien mit Zustelltiefe darf kein waagerechter Schnitt mehr als eine
// Schichtdicke auf einmal abtragen. Reste einer Ebene, die erst eine Ebene tiefer mitgenommen werden,
// bedeuten doppelte Schnitttiefe. Gemessen per Abtragssimulation (Fläche über Grenze, größte Tiefe).
// Modell: Prüfteil, oder FW_MODEL=… (.obj/.stl). FW_OPS=adaptive,pocket,… schränkt ein.
import fs from 'node:fs';
import { Grid, rasterizeMesh, NEG } from '../src/core/grid.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock, StockSim } from '../src/core/stocksim.js';
import { demoPart } from '../src/core/testparts.js';
import { parseOBJ, parseSTL, meshBounds } from '../src/core/importers.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
let pos;
if (process.env.FW_MODEL) {
  const b = fs.readFileSync(process.env.FW_MODEL);
  const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
  pos = /\.obj$/i.test(process.env.FW_MODEL) ? parseOBJ(ab) : parseSTL(ab);
  pos = pos.pos || pos;
  const mb = meshBounds(pos); for (let i = 0; i < pos.length; i += 3) { pos[i] -= mb.xmin; pos[i + 1] -= mb.ymin; pos[i + 2] -= mb.zmin; }
} else pos = demoPart();
const mb = meshBounds(pos);
const m = +(process.env.FW_MARGIN || 3);
const stock = { type: 'box', xmin: -m, ymin: -m, zmin: 0, xmax: mb.xmax + m, ymax: mb.ymax + m, zmax: mb.zmax + 1 };
const h = +(process.env.H || 0.1);
const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, h, 8);
const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: mb, machine: { rapidFeed: 3000 } };
const S0 = initialStock(grid, stock);
console.log(`Modell ${mb.xmax.toFixed(1)} × ${mb.ymax.toFixed(1)} × ${mb.zmax.toFixed(1)} mm, Raster ${grid.nx} × ${grid.ny}`);

const DD = +(process.env.FW_D || 6), T6 = Object.assign(defaultTool('flat', DD), { fluteLength: DD * 3 }), T3 = Object.assign(defaultTool('flat', 3), { fluteLength: 12 });
const only = process.env.FW_OPS ? process.env.FW_OPS.split(',') : null;
function measure(name, op, tool, Sin) {
  if (only && !only.includes(op.type)) return null;
  return computeOperation(ctx, op, tool, Sin.slice()).then(r => {
    const sim = new StockSim(grid, Sin.slice(), toolProfile(tool));
    const step = +op.stepdown;
    sim.enableDepthStats(step * 1.25 + 0.05);
    // je Bewegung: senkrechtes Eintauchen (oder Eilgang) ins volle Material zählen
    let pos = [r.moves[1], r.moves[2], r.moves[3]], plunges = 0;
    for (let i = 0; i < r.moves.length / 5; i++) { const before = sim.removed; pos = sim.run(r.moves, pos, i, i + 1); const k = r.moves[i * 5]; if ((k === 0 || k === 2) && sim.removed - before > 0.5) plunges++; }
    const A = sim.ap;
    let g = 0; for (let k = 0; k < grid.n; k++) if (Hc[k] > NEG / 2 && sim.S[k] < Hc[k] - 0.05) g++;
    console.log(`${name.padEnd(28)} Zustellung ${step} mm: ${r.stats.timeMin.toFixed(1)} min, Fläche über ${(step * 1.25 + 0.05).toFixed(2)} mm Tiefe: ${A.over.toFixed(1)} mm² (${A.overLen.toFixed(0)} von ${A.cutLen.toFixed(0)} mm Weg), größte Tiefe ${A.max.toFixed(2)} mm ${A.at ? "bei " + A.at.join("/") : ""} ${JSON.stringify(A.kind || {})}, Verletzung ${g}, Nachräumen ${r.info?.cleanups}, senkrecht ins Material ${plunges}×`);
    return { r, A, g, S: sim.S, plunges };
  });
}
const lim = +(process.env.FW_LIMIT || 2);   // mm² Überlast-Fläche, die noch als Rasterrauschen gilt
const res = {};
{ const o = defaultOp('adaptive', T6, 'alu'); o.stepdown = +(process.env.FW_STEP || 3); o.optimalLoad = +(process.env.FW_LOAD || 0.8); res.adaptive = await measure('Adaptiv Ø6', o, T6, S0); }
{ const o = defaultOp('adaptive', T6, 'alu'); o.stepdown = +(process.env.FW_STEP || 3); o.optimalLoad = +(process.env.FW_LOAD || 0.8); o.boundary = { shapes: [{ type: 'rect', x0: mb.xmax * 0.2, y0: mb.ymax * 0.2, x1: mb.xmax * 0.8, y1: mb.ymax * 0.8 }], faces: [], containment: 'inside', offset: 0 }; res.adaptiveB = await measure('Adaptiv Ø6 im Bereich', o, T6, S0); }
{ const o = defaultOp('pocket', T6, 'alu'); o.stepdown = 3; res.pocket = await measure('3D-Tasche Ø6', o, T6, S0); }
{ const o = defaultOp('face', T6, 'alu'); o.stepdown = 0.5; o.depth = 1.5; res.face = await measure('Planen Ø6', o, T6, S0); }
{ const o = defaultOp('profile', T6, 'alu'); o.stepdown = 2; o.restFromPrevious = false; res.profile = await measure('Kontur Ø6', o, T6, S0); }
if (res.adaptive) { const o = defaultOp('waterline', T6, 'alu'); res.waterline = await measure('Wasserlinie Ø6 nach Adaptiv', o, T6, res.adaptive.r.Sout); }
if (res.adaptive) { const o = defaultOp('rest', T3, 'alu'); o.stepdown = 1.5; o.optimalLoad = 0.4; res.rest = await measure('Rest Ø3 nach Adaptiv', o, T3, res.adaptive.r.Sout); }
// Wasserlinie ist Schlichten: sie folgt der Wand und trifft dabei die Stufen, die das Schruppen
// stehen lässt (dünne Sicheln, kleine Spanbreite) – nur zur Info, nicht Teil der Prüfung.
for (const [k, v] of Object.entries(res)) if (v) {
  if (k !== 'waterline') ok(v.A.over <= lim, `${k}: keine doppelte Schnitttiefe (${v.A.over.toFixed(1)} mm²)`);
  ok(v.g === 0, `${k}: keine Bauteilverletzung`);
  if (['adaptive', 'adaptiveB', 'rest', 'pocket'].includes(k)) ok(v.plunges === 0, `${k}: nie senkrecht ins volle Material (${v.plunges}×)`);
}
process.exit(fails ? 1 : 0);
