// Abhebehöhe begrenzen (Reiter „Höhen“): In allen Fräsarten geht keine Bewegung höher als die eingestellte Grenze über
// der Rohteil-Oberseite; die Bahnen bleiben sicher (kein Eilgang im Material, keine Bauteilverletzung).
import { Grid, rasterizeMesh, NEG } from '../src/core/grid.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { defaultOp, computeOperation, safeHeight } from '../src/core/ops.js';
import { initialStock, StockSim } from '../src/core/stocksim.js';
import { holePlate } from '../src/core/testparts.js';
import { computeFaceGroups } from '../src/core/importers.js';
import { findHoles } from '../src/core/holes.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const pos = holePlate(), groups = computeFaceGroups(pos);
const mb = { xmin: 0, ymin: 0, zmin: 0, xmax: 60, ymax: 40, zmax: 18 };
const stock = { type: 'box', xmin: -2, ymin: -2, zmin: 0, xmax: 62, ymax: 42, zmax: 19 };
const grid = Grid.around(-2, -2, 62, 42, 0.1, 8);
const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: mb, machine: { rapidFeed: 3000 } };
const S0 = initialStock(grid, stock);
const holes = findHoles(pos, groups);
const tools = { flat6: Object.assign(defaultTool('flat', 6), { fluteLength: 22 }), flat3: Object.assign(defaultTool('flat', 3), { fluteLength: 22 }), ball3: Object.assign(defaultTool('ball', 3), { fluteLength: 22 }),
  drill: Object.assign(defaultTool('drill', 3), { fluteLength: 25 }), thread: defaultTool('thread', 4) };
const cases = [['face', 'flat6'], ['adaptive', 'flat6'], ['pocket', 'flat6'], ['rest', 'flat3'], ['parallel', 'ball3'], ['waterline', 'flat3'], ['profile', 'flat6'], ['drill', 'drill'], ['thread', 'thread']];
for (const lim of [2, 0]) {
  for (const [type, tk] of cases) {
    const tool = tools[tk];
    const op = Object.assign(defaultOp(type, tool, 'alu'), { liftLimit: true, liftMax: lim, retract: 15, finish: type === 'adaptive' });
    if (type === 'drill') op.holeData = holes.filter(h => h.internal && h.r < 3).map(({ cx, cy, r, zmin, zmax, internal }) => ({ cx, cy, r, zmin, zmax, internal }));
    if (type === 'thread') { op.holeData = holes.filter(h => h.internal && Math.abs(h.r - 3.4) < 0.1).map(({ cx, cy, r, zmin, zmax, internal }) => ({ cx, cy, r, zmin, zmax, internal })); op.threadDiameter = 8; op.pitch = 1.25; }
    if (type === 'profile') op.stepdown = 6;
    const r = await computeOperation(ctx, op, tool, S0.slice());
    const m = r.moves, sh = safeHeight(stock, mb, op);
    let zmax = -Infinity; for (let o = 0; o < m.length; o += STRIDE) zmax = Math.max(zmax, m[o + 3]);
    const S = S0.slice(), sim = new StockSim(grid, S, toolProfile(tool)); if (m.length) sim.run(m, [m[1], m[2], m[3]]);
    let gouge = 0; for (let k = 0; k < grid.n; k++) if (Hc[k] > NEG / 2 && S[k] < Hc[k] - 0.05 && type !== 'thread') gouge++;
    const want = lim === 2 ? stock.zmax + 2 : Math.max(stock.zmax, mb.zmax) + sh.clr;
    ok(m.length > 0 && zmax <= want + 1e-6 && Math.abs(sh.safeZ - want) < 1e-9, `Grenze ${lim} mm, ${type}: höchste Bewegung ${(zmax - stock.zmax).toFixed(2)} mm über Rohteil (≤ ${(want - stock.zmax).toFixed(2)}), nachgeregelt ${r.info?.liftClamped ?? '-'}`);
    ok(!sim.events.some(e => e.type === 'eilgang') && gouge === 0, `Grenze ${lim} mm, ${type}: kein Eilgang im Material, keine Bauteilverletzung`);
    if (lim === 0) ok(r.warnings.some(w => w.startsWith('Abhebehöhe 0 mm ist zu niedrig')), `Grenze 0 mm, ${type}: Hinweis „zu niedrig“`);
  }
}
// ohne Begrenzung bleibt alles wie vorher (Sicherheitshöhe über Rohteil/Modell)
{
  const op = Object.assign(defaultOp('adaptive', tools.flat6, 'alu'), { retract: 15 });
  ok(Math.abs(safeHeight(stock, mb, op).safeZ - 34) < 1e-9, 'ohne Begrenzung: Sicherheitshöhe 15 mm über dem höchsten Punkt');
}
// Planen auf einem schon fertigen Teil (Rohteil = Modell, Zapfen ragt über die Planhöhe): nichts zu tun – das Modell
// zählt nicht als Material (03.12.2026; vorher Luftbahnen um den Zapfen)
{
  const Sf = new Float32Array(grid.n); for (let k = 0; k < grid.n; k++) Sf[k] = Hc[k] > NEG / 2 ? Hc[k] : NEG;
  const op = Object.assign(defaultOp('face', tools.flat6, 'alu'), { depth: 3 });
  const r = await computeOperation(ctx, op, tools.flat6, Sf.slice());
  ok(r.moves.length === 0, `Planen am fertigen Teil: ${r.moves.length / STRIDE} Bewegungen (${r.warnings.join(' | ').slice(0, 80)})`);
}
// 3D-Tasche: keine leeren Runden (03.12.2026) – Runden, deren Material die Runde davor schon weggenommen hat, entfallen
// (vorher 8 Runden von 44–64 mm ohne Abtrag hinter dem Rohteilrand)
{
  const op = defaultOp('pocket', tools.flat6, 'alu'), r = await computeOperation(ctx, op, tools.flat6, S0.slice());
  const S = S0.slice(), sim = new StockSim(grid, S, toolProfile(tools.flat6)), m = r.moves;
  let piece = null, empty = 0, p = [m[1], m[2], m[3]];
  for (let k = 0; k < m.length; k += STRIDE) {
    const t = m[k], q = [m[k + 1], m[k + 2], m[k + 3]], rem = sim.segment(p[0], p[1], p[2], q[0], q[1], q[2], t);
    if (t === MOVE.CUT) { piece ||= { L: 0, rem: 0 }; piece.L += Math.hypot(q[0] - p[0], q[1] - p[1]); piece.rem += rem; }
    else if (piece) { if (piece.rem < 1e-3 && piece.L > 5) empty++; piece = null; }
    p = q;
  }
  ok(!empty && !sim.events.length, `3D-Tasche: ${empty} leere Runden, Ereignisse ${sim.events.length}`);
}
console.log(fails ? `\n${fails} FEHLER` : '\nAbhebehöhe-Test bestanden.');
process.exit(fails ? 1 : 0);
void MOVE;
