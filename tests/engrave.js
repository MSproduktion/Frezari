// Gravieren und Laser: Linie auf Tiefe, V-Carve (Tiefe folgt der Breite), Ausräumen, Laser-Schraffur
import { Grid, rasterizeMesh } from '../src/core/grid.js';
import { defaultTool } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock, StockSim } from '../src/core/stocksim.js';
import { toolProfile } from '../src/core/tools.js';
import { meshBounds } from '../src/core/importers.js';
import { extrudeSketch } from '../src/core/sketch.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';
import { runPost, levelingPlan } from '../src/core/post.js';
import { carveraAir, grbl } from '../src/core/posts.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const rect = (x0, y0, x1, y1) => ({ pts: [x0, y0, x1, y0, x1, y1, x0, y1], closed: true });
const pos = extrudeSketch([rect(0, 0, 40, 30)], { mode: 'plate', thick: 6, margin: 0 }), mb = meshBounds(pos);
const stock = { type: 'box', xmin: mb.xmin, xmax: mb.xmax, ymin: mb.ymin, ymax: mb.ymax, zmin: 0, zmax: 6 };
const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, 0.1, 4), { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: mb, machine: { rapidFeed: 3000 } };
const cuts = (r) => { const o = []; for (let k = 0; k < r.moves.length; k += STRIDE) if (r.moves[k] === MOVE.CUT) o.push([r.moves[k + 1], r.moves[k + 2], r.moves[k + 3]]); return o; };
const run = (type, tool, op) => computeOperation(ctx, Object.assign(defaultOp(type, tool, 'alu'), op), tool, initialStock(grid, stock));
{ // Linie: alles auf 6 − 0,5, zwei Schichten
  const T = Object.assign(defaultTool('flat', 1), { fluteLength: 3 });
  const r = await run('engrave', T, { source: 'drawing', paths: [{ pts: [5, 5, 35, 5, 35, 25], closed: false }], engraveMode: 'line', depth: 0.5, stepdown: 0.25 }), c = cuts(r);
  const zs = [...new Set(c.map(p => p[2].toFixed(3)))].sort();
  ok(zs.join(' ') === '5.500 5.750', `Linie: Schichten Z ${zs.join(', ')} (soll 5,75 und 5,5)`);
}
{ // V-Carve: Streifen 2 mm breit, 90°-Stichel: in der Mitte 1 mm tief, nirgends tiefer
  const T = Object.assign(defaultTool('vbit', 6), { angle: 90, tipDiameter: 0, fluteLength: 5 });
  const r = await run('engrave', T, { source: 'drawing', paths: [rect(10, 10, 30, 12)], engraveMode: 'vcarve', depth: 3, stepdown: 3 }), c = cuts(r);
  const zmin = Math.min(...c.map(p => p[2])), mid = c.filter(p => p[2] < 5.1);
  ok(Math.abs(zmin - 5) < 0.01 && mid.length >= 1 && mid.every(p => Math.abs(p[1] - 11) < 0.06), `V-Carve: tiefste Stelle Z ${zmin.toFixed(3)} (soll 5,0), Mitte auf der Mittellinie (${mid.length} Punkte)`);
  const r2 = await run('engrave', T, { source: 'drawing', paths: [rect(10, 14, 20, 24)], engraveMode: 'vcarve', depth: 3, stepdown: 3, vMaxDepth: 1, stepover: 0.3 }), c2 = cuts(r2);
  ok(Math.abs(Math.min(...c2.map(p => p[2])) - 5) < 0.02 && c2.some(p => Math.abs(p[0] - 15) < 0.4 && Math.abs(p[1] - 19) < 0.4), `V-Carve mit Grenze 1 mm: nicht tiefer, innen ausgeräumt`);
}
{ // V-Carve mit Voreinstellung (verstecktes Feld Tiefe 0,3, Zustellung 0,3): trotzdem bis zur Tiefe aus der Breite
  const T = Object.assign(defaultTool('vbit', 6), { angle: 90, tipDiameter: 0, fluteLength: 5 });
  const r = await run('engrave', T, { source: 'drawing', paths: [rect(10, 10, 30, 12)], engraveMode: 'vcarve', depth: 0.3, stepdown: 0.3 }), c = cuts(r);
  const zmin = Math.min(...c.map(p => p[2]));
  ok(Math.abs(zmin - 5) < 0.01 && r.info.passes === 4, `V-Carve Tiefe 0,3 im versteckten Feld: tiefste Stelle Z ${zmin.toFixed(3)} (soll 5,0), ${r.info.passes} Schichten (soll 4)`);
  // tiefere Schichten nur dort, wo es tiefer wird (03.12.2026): gleiche Rille wie in einer Schicht, kein Eilgang im
  // Material, deutlich weniger Schnittweg als 4 volle Durchgänge
  // Quadrat 6 × 6: in der Mitte 3 mm tief, außen flach – 6 Schichten zu 0,5 gegen eine
  const sq = { source: 'drawing', paths: [rect(10, 14, 16, 20)], engraveMode: 'vcarve', depth: 3 };
  const r6 = await run('engrave', T, Object.assign({ stepdown: 0.5 }, sq)), r1 = await run('engrave', T, Object.assign({ stepdown: 3 }, sq));
  const simOf = (rr) => { const S = initialStock(grid, stock), sim = new StockSim(grid, S, toolProfile(T)); sim.run(rr.moves, [rr.moves[1], rr.moves[2], rr.moves[3]]); return { S, ev: sim.events }; };
  const len = (rr) => { let L = 0; for (let k = STRIDE; k < rr.moves.length; k += STRIDE) if (rr.moves[k] === MOVE.CUT) L += Math.hypot(rr.moves[k + 1] - rr.moves[k - STRIDE + 1], rr.moves[k + 2] - rr.moves[k - STRIDE + 2]); return L; };
  const a6 = simOf(r6), a1 = simOf(r1); let dm = 0; for (let k = 0; k < grid.n; k++) dm = Math.max(dm, a6.S[k] - a1.S[k]);
  // (Abw. = höchstens so viel mehr stehen geblieben; bis ~0,03 in den Graten zwischen den Ringen, die selbst bis 0,3 hoch sind)
  ok(dm < 0.05 && !a6.ev.length && len(r6) < 4 * len(r1), `V-Carve 6 Schichten: Rille wie in einer Schicht (höchstens ${dm.toFixed(3)} mm mehr stehen), Ereignisse ${a6.ev.length}, Schnitt ${len(r6).toFixed(0)} mm (eine Schicht ${len(r1).toFixed(0)} mm)`);
}
{ // Ausräumen: Quadrat 10 × 10, Fräser Ø2: Bahn nie näher als R am Rand
  const T = Object.assign(defaultTool('flat', 2), { fluteLength: 6 });
  const r = await run('engrave', T, { source: 'drawing', paths: [rect(22, 14, 32, 24)], engraveMode: 'fill', depth: 1, stepdown: 1, stepover: 0.8 }), c = cuts(r);
  const dmin = Math.min(...c.map(p => Math.min(p[0] - 22, 32 - p[0], p[1] - 14, 24 - p[1])));
  ok(c.length > 10 && dmin > 0.95 && dmin < 1.1, `Ausräumen: Abstand zum Rand ${dmin.toFixed(3)} (soll 1,0)`);
}
{ // Laser: Schraffur 0,5 mm in 10 × 10 → etwa 20 Zeilen auf der Oberfläche
  const T = Object.assign(defaultTool('flat', 0.2), { type: 'laser', fluteLength: 1 });
  const r = await run('laser', T, { source: 'drawing', paths: [rect(5, 5, 15, 15)], laserMode: 'fill', hatch: 0.5 }), c = cuts(r);
  const ys = new Set(c.map(p => p[1].toFixed(2)));
  ok(ys.size >= 19 && ys.size <= 21 && c.every(p => Math.abs(p[2] - 6) < 1e-6), `Laser: ${ys.size} Schraffurzeilen auf Z 6`);
  // Form für Form (03.12.2026): zwei Quadrate nebeneinander und ein Rahmen mit Loch – erst das eine fertig, dann das
  // andere (Eilgang kurz), Loch bleibt frei
  const frame = [rect(20, 5, 30, 15), rect(23, 8, 27, 12)];
  const r2 = await run('laser', T, { source: 'drawing', paths: [rect(5, 5, 15, 15), ...frame], laserMode: 'fill', hatch: 0.5 }), c2 = cuts(r2);
  let rap = 0; for (let k = STRIDE; k < r2.moves.length; k += STRIDE) if (r2.moves[k] === MOVE.RAPID) rap += Math.hypot(r2.moves[k + 1] - r2.moves[k - STRIDE + 1], r2.moves[k + 2] - r2.moves[k - STRIDE + 2]);
  const inHole = c2.filter(p => p[0] > 23.05 && p[0] < 26.95 && p[1] > 8.05 && p[1] < 11.95).length;
  ok(rap < 80 && !inHole, `Laser zwei Formen: Eilgang ${rap.toFixed(0)} mm (Zeile für Zeile über beide: 142), Loch frei (${inHole} Punkte darin)`);
  // G-Code: Lasermodus an, Leistung an jedem G1, nie an G0, vor dem nächsten Fräser aus
  const M = Object.assign(defaultTool('flat', 2), { number: 2 });
  const job = { name: 'L', origin: [0, 0, 6], ops: [{ name: 'Laser', tool: Object.assign({}, T, { number: 9 }), moves: r.moves, power: 50, coolant: 'air' }, { name: 'Fräsen', tool: M, moves: new Float64Array([0, 0, 0, 10, 0, 1, 1, 0, 5, 300]), rpm: 10000, coolant: 'air' }] };
  const g = runPost(carveraAir, job).text.split('\n');
  const iOn = g.indexOf('M321'), iOff = g.indexOf('M322'), iT = g.findIndex(l => /^T2M6/.test(l));
  ok(iOn > 0 && iOff > iOn && iT > iOff && !g.slice(iOn, iOff).some(l => /^M3\b|^T\d/.test(l)), `Carvera: M321 … M322 vor T2M6, kein M3/Werkzeugwechsel im Lasermodus`);
  let mode = null; const g1 = [], g0 = [];
  for (const l of g.slice(iOn, iOff)) { const m = /^G([01])\b/.exec(l); if (m) mode = m[1]; if (!/^(G[01]\b|X|Y|Z)/.test(l)) continue; (mode === '1' ? g1 : g0).push(l); }
  ok(g1.length > 10 && g1.every(l => / S0\.5$/.test(l)) && g0.every(l => !/ S/.test(l)), `Carvera: jede Schnittzeile mit S0.5 (${g1.length}), Eilgang ohne S (${g0.length})`);
  const gg = runPost(grbl, job).text;
  ok(/M4 S0/.test(gg) && / S500\b/.test(gg), 'GRBL: M4-Lasermodus, Leistung S500 von 1000');
}
{ // Laser über eine Erhebung: zwischen zwei Zügen nicht knapp über der Oberfläche durch den Block
  const pos2 = extrudeSketch([rect(0, 0, 40, 30)], { mode: 'plate', thick: 6, margin: 0 }), blk = extrudeSketch([rect(18, 0, 22, 30)], { mode: 'plate', thick: 10, margin: 0 });
  const all = new Float32Array(pos2.length + blk.length); all.set(pos2); all.set(blk, pos2.length);
  const mb2 = meshBounds(all), st2 = Object.assign({}, stock, { zmax: 10 });
  const g2 = Grid.around(st2.xmin, st2.ymin, st2.xmax, st2.ymax, 0.1, 4), { center: H2, cons: K2 } = rasterizeMesh(all, g2);
  const c2 = { grid: g2, Hc: H2, Hk: K2, meshPos: all, stock: st2, modelBox: mb2, machine: { rapidFeed: 3000 } };
  const T = Object.assign(defaultTool('flat', 0.2), { type: 'laser', fluteLength: 1 });
  const r = await computeOperation(c2, Object.assign(defaultOp('laser', T, 'alu'), { source: 'drawing', paths: [{ pts: [5, 10, 15, 10], closed: false }, { pts: [25, 10, 35, 10], closed: false }], laserMode: 'line' }), T, initialStock(g2, st2));
  let bad = 0; const m = r.moves;
  for (let o = STRIDE; o < m.length; o += STRIDE) for (let u = 0; u <= 1; u += 0.01) { const x = m[o - STRIDE + 1] + (m[o + 1] - m[o - STRIDE + 1]) * u, z = m[o - STRIDE + 3] + (m[o + 3] - m[o - STRIDE + 3]) * u; if (x > 18.1 && x < 21.9 && z < 10) bad++; }
  ok(bad === 0, `Laser: Sprung über den 10 mm hohen Block oberhalb (${bad} Punkte darunter)`);
}
{ // GRBL/LinuxCNC: vor dem ersten Werkzeug Z in Maschinenkoordinaten hoch (Z steht beim Start irgendwo), leere Op ohne Wechsel
  const M = Object.assign(defaultTool('flat', 2), { number: 2 }), E = Object.assign(defaultTool('flat', 3), { number: 3 });
  const job = { name: 'P', origin: [0, 0, 0], ops: [{ name: 'Leer', tool: E, moves: new Float64Array(0), rpm: 10000 }, { name: 'F', tool: M, moves: new Float64Array([0, 20, 20, 10, 0, 1, 20, 25, 0, 300]), rpm: 10000 }] };
  const gg = runPost(grbl, job).text.split('\n'), iZ = gg.findIndex(l => /^G53 G0 Z/.test(l)), iX = gg.findIndex(l => /^G0 X/.test(l));
  ok(iZ >= 0 && iX > iZ, 'GRBL: G53 G0 Z vor dem ersten Eilgang in XY');
  ok(!gg.some(l => /T3\b/.test(l)), 'leere Operation: kein Werkzeugwechsel, nicht in der Werkzeugliste');
  let thrown = false; try { runPost(grbl, { name: 'N', origin: [0, 0, 0], ops: [{ name: 'F', tool: M, moves: new Float64Array([0, 1, 1, 5, 0, 1, NaN, 2, 0, 300]), rpm: 10000 }] }); } catch { thrown = true; }
  ok(thrown, 'ungültige Koordinate (NaN): Abbruch statt still X0');
}
{ // Auto-Leveling: Bereich der Schnitte ab Nullpunkt (+1 mm), Punkte je ≤ 10 mm, 3…9
  const mv = new Float64Array([0, 0, 0, 20, 0, 1, 10, 5, 0, 500, 1, 45, 25, 0, 500]), L = levelingPlan([{ moves: mv }], [5, 5, 0]);
  ok(L && L.x0 === 4 && L.y0 === -1 && L.w === 37 && L.l === 22 && L.nx === 5 && L.ny === 4, `Auto-Leveling-Bereich ${JSON.stringify(L)}`);
}
console.log(fails ? `${fails} Fehler` : 'Alle Gravier-Tests bestanden.');
process.exit(fails ? 1 : 0);
