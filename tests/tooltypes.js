// Alle Fräsertypen: Profil plausibel, Schlichten/Planen ohne Bauteilverletzung
import { Grid, rasterizeMesh, NEG } from '../src/core/grid.js';
import { defaultTool, toolProfile, TOOL_TYPE_ORDER } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock, StockSim } from '../src/core/stocksim.js';
import { demoPart } from '../src/core/testparts.js';
import { meshBounds } from '../src/core/importers.js';
let fails = 0;
const pos = demoPart();
const stock = { type: 'box', xmin: -2, ymin: -2, zmin: 0, xmax: 52, ymax: 32, zmax: 21 };
const grid = Grid.around(-2, -2, 52, 32, 0.15, 14);
const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: meshBounds(pos) };
const S0 = initialStock(grid, stock);
const gougeOf = (S) => { let g = 0, m = 0; for (let k = 0; k < grid.n; k++) { if (Hc[k] <= NEG / 2) continue; const d = S[k] - Hc[k]; if (d < -0.05) { g++; m = Math.max(m, -d); } } return [g, m]; };
for (const type of TOOL_TYPE_ORDER) {
  const t = defaultTool(type, type === 'face' ? 16 : 4);
  const pr = toolProfile(t);
  let mono = true; for (let r = 0; r < pr.R; r += pr.R / 50) if (pr.p(r + pr.R / 50) + 1e-9 < pr.p(r)) mono = false;
  const op = defaultOp('parallel', t, 'alu'); op.stepover = Math.max(0.5, t.diameter * 0.3); op.bottomMode = 'value'; op.bottom = 2;
  const t0 = Date.now();
  const r = await computeOperation(ctx, op, t, S0);
  const [g, m] = gougeOf(r.Sout);
  const ok = mono && g === 0 && r.moves.length > 0;
  if (!ok) fails++;
  console.log(`${ok ? 'OK    ' : 'FEHLER'} ${t.name.padEnd(34)} R=${pr.R.toFixed(3)} Profil steigend=${mono} Parallel ${Date.now() - t0} ms, Verletzung ${g} (${m.toFixed(3)})`);
}
{
  const t = defaultTool('face', 22);
  const op = defaultOp('face', t, 'alu'); op.depth = 1;
  const r = await computeOperation(ctx, op, t, S0);
  let zmin = Infinity; for (let o = 0; o < r.moves.length; o += 5) if (r.moves[o] === 1) zmin = Math.min(zmin, r.moves[o + 3]);
  const [g] = gougeOf(r.Sout);
  let top = -Infinity; for (let k = 0; k < grid.n; k++) if (S0[k] > NEG / 2 && Hc[k] < 19) top = Math.max(top, r.Sout[k]);
  const ok = Math.abs(zmin - 20) < 1e-6 && g === 0 && top <= 20.001;
  if (!ok) fails++;
  console.log(`${ok ? 'OK    ' : 'FEHLER'} Planen 1 mm: tiefster Schnitt Z=${zmin}, Rohteil danach max ${top.toFixed(3)}, Verletzung ${g}`);
}
// Gewindefräser-Umriss (13.11.2026): Hals dn, Zahn mit Spitzen-Ø D an der Spitze, Schaft – nicht mehr ein glatter Zylinder
{
  const { toolOutline, defaultTool } = await import('../src/core/tools.js');
  const t = Object.assign(defaultTool('thread', 4), { neckDiameter: 2.8, fluteLength: 15, shankDiameter: 3.175, stickout: 24, pitch: 0 });
  const o = toolOutline(t), rMax = Math.max(...o.map(q => q[0])), tip = o.find(q => Math.abs(q[0] - 2) < 1e-9);
  const neck = o.filter(q => Math.abs(q[0] - 1.4) < 1e-9).length;
  const ok1 = rMax === 2 && tip && tip[1] > 0 && tip[1] < 1 && neck >= 3 && o.some(q => Math.abs(q[0] - 1.5875) < 1e-9 && q[1] === 15);
  if (!ok1) fails++;
  console.log(`${ok1 ? 'OK    ' : 'FEHLER'} Gewindefräser-Umriss: Zahn Ø4 bei z ${tip?.[1].toFixed(2)}, Hals Ø2,8 (${neck} Punkte), Schaft ab 15`);
  t.pitch = 1; const o2 = toolOutline(t), nT = o2.filter(q => Math.abs(q[0] - 2) < 1e-9).length;
  if (nT < 10) fails++;
  console.log(`${nT >= 10 ? 'OK    ' : 'FEHLER'} Gewindefräser P1: ${nT} Zähne über 15 mm`);
}
process.exit(fails ? 1 : 0);
