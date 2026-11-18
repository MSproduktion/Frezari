// Gesamttest: Prüfteil -> Schruppen (adaptiv) -> Restmaterial -> Schlichten -> Post (Carvera Air)
// -> G-Code zurücklesen -> unabhängige Simulation -> Prüfungen
import { Grid, rasterizeMesh, NEG } from '../src/core/grid.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock, StockSim } from '../src/core/stocksim.js';
import { demoPart } from '../src/core/testparts.js';
import { runPost } from '../src/core/post.js';
import { carveraAir } from '../src/core/posts.js';
import { parseGcode } from '../src/core/gcode.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';
import { renderTop } from './render.js';
import fs from 'node:fs';

const OUT = process.env.OUT || '/tmp';
const h = +(process.env.H || 0.1);
let fails = 0;
const check = (ok, msg) => { console.log((ok ? '  OK   ' : '  FEHLER ') + msg); if (!ok) fails++; };

const pos = demoPart();
const stock = { type: 'box', xmin: -2, ymin: -2, zmin: 0, xmax: 52, ymax: 32, zmax: 21 };
const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, h, 8);
const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: { xmin: 0, ymin: 0, zmin: 0, xmax: 50, ymax: 30, zmax: 20 }, machine: { rapidFeed: 3000 } };
const S0 = initialStock(grid, stock);

const T1 = Object.assign(defaultTool('flat', 6), { number: 1, fluteLength: 18, shankDiameter: 6 });
const T2 = Object.assign(defaultTool('flat', 2), { number: 2, fluteLength: 8, shankDiameter: 3.175 });
const T3 = Object.assign(defaultTool('ball', 3.175), { number: 3, fluteLength: 12, shankDiameter: 3.175 });

const ops = [];
const o1 = defaultOp('adaptive', T1, 'alu'); o1.name = 'Schruppen T1'; o1.stepdown = 5; o1.optimalLoad = 0.8; o1.bottomMode = 'value'; o1.bottom = 1;
ops.push([o1, T1]);
const o2 = defaultOp('rest', T2, 'alu'); o2.name = 'Restmaterial T2'; o2.stepdown = 2; o2.optimalLoad = 0.3; o2.bottomMode = 'value'; o2.bottom = 1;
ops.push([o2, T2]);
const o3 = defaultOp('parallel', T3, 'alu'); o3.name = 'Parallel T3'; o3.stepover = 0.4; o3.angle = 0; o3.maxSlope = 60; o3.bottomMode = 'value'; o3.bottom = 1;
ops.push([o3, T3]);
const o4 = defaultOp('waterline', T3, 'alu'); o4.name = 'Wasserlinie T3'; o4.stepdown = 0.5; o4.minSlope = 45; o4.bottomMode = 'value'; o4.bottom = 1;
ops.push([o4, T3]);

let S = S0;
const results = [];
for (const [op, tool] of ops) {
  const t = Date.now();
  const r = await computeOperation(ctx, op, tool, op.restFromPrevious ? S : (op.type === 'adaptive' ? S0 : S), {});
  console.log(`${op.name}: ${Date.now() - t} ms, ${r.stats.count} Bewegungen, ${r.stats.timeMin.toFixed(1)} min, Warnungen: ${r.warnings.join(' | ') || '-'}`);
  results.push({ op, tool, r });
  S = r.Sout;
  { let g = 0, mg = 0, at = null; for (let k = 0; k < grid.n; k++) { if (Hc[k] <= NEG / 2 || Hc[k] < 1) continue; const d = S[k] - Hc[k]; if (d < -0.03) { g++; if (-d > mg) { mg = -d; at = [grid.cx(k % grid.nx).toFixed(2), grid.cy((k / grid.nx) | 0).toFixed(2), Hc[k].toFixed(2)]; } } }
    console.log(`   nach ${op.name}: Verletzungen ${g}, max ${mg.toFixed(3)} bei ${at}`); }
  renderTop(`${OUT}/pipe_${op.type}.png`, grid, r.Sout, Hc, r.moves, { zmax: 21 });
}

// --- Post: Carvera Air, Nullpunkt Rohteil oben vorne links ---
const origin = [stock.xmin, stock.ymin, stock.zmax];
const job = {
  name: 'Pruefteil', origin, stockHeight: stock.zmax - stock.zmin, zRef: 'Stock Top',
  ops: results.map(({ op, tool, r }) => ({ name: op.name, tool, moves: r.moves, rpm: op.rpm, coolant: 'off' })),
};
const t = Date.now();
const post = runPost(carveraAir, job, {});
fs.writeFileSync(`${OUT}/pruefteil.cnc`, post.text);
console.log(`Post: ${Date.now() - t} ms, ${post.text.split('\n').length} Zeilen, ${(post.text.length / 1024).toFixed(0)} KB, Warnungen: ${post.warnings.join(' | ') || '-'}`);

// --- G-Code zurücklesen und mit den Werkzeugen nachsimulieren ---
const pg = parseGcode(post.text, { safeZ: 30 });
check(pg.errors.length === 0, `G-Code fehlerfrei gelesen (${pg.errors.slice(0, 3).join('; ')})`);
check(JSON.stringify(pg.tools) === JSON.stringify([1, 2, 3]), `Werkzeugwechsel T1,T2,T3 erkannt (${pg.tools})`);
const toolsByNr = { 1: T1, 2: T2, 3: T3 };
const Sg = initialStock(grid, stock);
// G-Code ist in Werkstück-Koordinaten -> zurück ins Modell verschieben
const events = [];
let pos0 = [0, 0, 30];
for (const seg of pg.segments) {
  if (!seg.tool) continue;
  const mv = pg.moves.slice(seg.start * STRIDE, seg.end * STRIDE);
  for (let o = 0; o < mv.length; o += STRIDE) { mv[o + 1] += origin[0]; mv[o + 2] += origin[1]; mv[o + 3] += origin[2]; }
  const sim = new StockSim(grid, Sg, toolProfile(toolsByNr[seg.tool]));
  pos0 = sim.run(mv, pos0);
  events.push(...sim.events);
}
const rapid = events.filter(e => e.type === 'eilgang'), shank = events.filter(e => e.type === 'schaft');
check(rapid.length === 0, `keine Eilgänge im Material (${rapid.length}) ${rapid.slice(0, 3).map(e => `[${e.x.toFixed(1)},${e.y.toFixed(1)},${e.z.toFixed(2)} tief ${e.depth.toFixed(2)}]`).join(' ')}`);
check(shank.length === 0, `kein Schaftkontakt (${shank.length})`);
// Vergleich Fertigteil
let gouge = 0, maxG = 0, restMax = 0, restCells = 0, modelCells = 0, diff = 0;
for (let k = 0; k < grid.n; k++) {
  if (Math.abs(Sg[k] - S[k]) > 0.02 && S[k] > NEG / 2) diff++;
  if (Hc[k] <= NEG / 2) continue;
  const x = grid.cx(k % grid.nx), y = grid.cy((k / grid.nx) | 0);
  if (x < 0.2 || y < 0.2 || x > 49.8 || y > 29.8) continue; // Rand: Rasterunschärfe
  if (Hc[k] < 1) continue; // unterhalb der Bearbeitungsgrenze
  modelCells++;
  const d = Sg[k] - Hc[k];
  // Zellen genau an einer senkrechten Wand: Schon die Bogentoleranz des Postprozessors (0,005 mm waagerecht) senkt dort
  // die ganze Zelle ab – echte Verletzungen reichen tiefer in die Wand und treffen auch die Zellen dahinter
  const i = k % grid.nx, wallEdge = [k - 1, k + 1, k - grid.nx, k + grid.nx].some(q => q >= 0 && q < grid.n && (q % grid.nx === i || Math.abs(q % grid.nx - i) === 1) && Hc[q] < Hc[k] - 0.5);
  if (d < -0.03 && !wallEdge) { gouge++; if (-d > maxG) maxG = -d; }
  if (d > 0.1) restCells++;
  if (d > restMax) restMax = d;
}
check(gouge === 0, `keine Verletzung des Bauteils (Zellen ${gouge}, max ${maxG.toFixed(3)} mm)`);
check(diff / grid.n < 0.002, `G-Code-Simulation = interne Simulation (${diff} abweichende Zellen)`);
console.log(`  Restmaterial > 0,1 mm auf ${(100 * restCells / modelCells).toFixed(1)} % der Bauteilfläche, max ${restMax.toFixed(2)} mm`);
renderTop(`${OUT}/pipe_gcode_final.png`, grid, Sg, Hc, null, { zmax: 21 });
console.log(fails ? `\n${fails} FEHLER` : '\nAlle Prüfungen bestanden.');
process.exit(fails ? 1 : 0);
