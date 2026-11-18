// 3-Achs gleichmäßige Belastung: Jede Operation wird gegen das echte Rohteil (nach den vorherigen Operationen) nachgefahren.
// Abtragsrate (mm³/min) je 0,5 mm Weg darf die eingestellte nicht übersteigen (Schruppen: Zustelltiefe × seitliche Zustellung
// bzw. Bahnabstand × Vorschub; Kontur: Nut; Schlichten: was der Fräser beim Schruppen verkraftet) – oder der Hinweis
// „trotzdem bis …-fach“ steht da (Untergrenze Vorschub 5 %). Eintauchen und Eilgang ausgenommen.
// Modell: Prüfteil, oder FW_MODEL=… (.obj/.stl). FW_OPS=adaptive,pocket,… schränkt ein.
import fs from 'node:fs';
import { Grid, rasterizeMesh } from '../src/core/grid.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { defaultOp, computeOperation, loadQ3 } from '../src/core/ops.js';
import { initialStock, StockSim } from '../src/core/stocksim.js';
import { demoPart } from '../src/core/testparts.js';
import { parseOBJ, parseSTL, meshBounds } from '../src/core/importers.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
let pos;
if (process.env.FW_MODEL) { const b = fs.readFileSync(process.env.FW_MODEL), ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.length); pos = /\.obj$/i.test(process.env.FW_MODEL) ? parseOBJ(ab) : parseSTL(ab); pos = pos.pos || pos; const mb = meshBounds(pos); for (let i = 0; i < pos.length; i += 3) { pos[i] -= mb.xmin; pos[i + 1] -= mb.ymin; pos[i + 2] -= mb.zmin; } }
else pos = demoPart();
const mb = meshBounds(pos);
const stock = { type: 'box', xmin: -3, ymin: -3, zmin: 0, xmax: mb.xmax + 3, ymax: mb.ymax + 3, zmax: mb.zmax + 1 };
const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, 0.1, 8);
const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: mb, machine: { rapidFeed: 3000 } };
const S0 = initialStock(grid, stock);
const T6 = Object.assign(defaultTool('flat', 6), { fluteLength: 18 }), T3 = Object.assign(defaultTool('flat', 3), { fluteLength: 12 }), B3 = Object.assign(defaultTool('ball', 3), { fluteLength: 12 });
const only = process.env.FW_OPS ? process.env.FW_OPS.split(',') : null;

// größtes Verhältnis Abtragsrate / eingestellt, gemittelt über ≥ 0,5 mm Weg (Schruppteil und Schlichtteil getrennt)
function worst(mv, from, to, S, prof, q) {
  const sim = new StockSim(grid, S, prof);
  let p = from > 0 ? [mv[from * STRIDE - 4], mv[from * STRIDE - 3], mv[from * STRIDE - 2]] : [mv[1], mv[2], mv[3]];
  let w = 0, at = null, vs = 0, ts = 0, ls = 0;
  const win = [];
  for (let i = from; i < to; i++) {
    const o = i * STRIDE, t = mv[o], L = Math.hypot(mv[o + 1] - p[0], mv[o + 2] - p[1], mv[o + 3] - p[2]), v0 = sim.removed;
    p = sim.run(mv, p, i, i + 1);
    if (t === MOVE.RAPID || t === MOVE.PLUNGE || t === MOVE.DWELL || t === MOVE.SPINDLE || t === MOVE.THREAD || L < 1e-4 || !(mv[o + 4] > 0)) continue;
    const r = [sim.removed - v0, L, L / mv[o + 4]]; win.push(r); vs += r[0]; ls += r[1]; ts += r[2];
    while (win.length > 1 && ls - win[0][1] > 0.5) { const x = win.shift(); vs -= x[0]; ls -= x[1]; ts -= x[2]; }
    if (ls >= 0.5 && vs / ts / q > w) { w = vs / ts / q; at = [mv[o + 1], mv[o + 2], mv[o + 3]].map(v => +v.toFixed(1)); }
  }
  return { w, at };
}
async function run(name, op, tool, Sin, Sreal, finishTool = null) {
  if (only && !only.includes(op.type)) return null;
  const r = await computeOperation(ctx, op, tool, Sin.slice(), { load: { stock: Sreal, material: 'alu' }, finishTool });
  const n = r.moves.length / STRIDE, ff = op.rough === false ? 0 : r.info?.finishFrom > 0 ? r.info.finishFrom : ['parallel', 'waterline', 'pencil', 'chamfer'].includes(op.type) ? 0 : n;
  const S = Sreal.slice(), parts = [[0, ff, tool, false], [ff, n, r.info?.finishTool && finishTool ? finishTool : tool, true]].filter(p => p[1] > p[0]);
  const capped = r.warnings.some(x => /trotzdem bis/.test(x));
  let w = 0, at = null;
  for (const [a, b, t, fin] of parts) { const prof = toolProfile(t), x = worst(r.moves, a, b, S, prof, loadQ3(op, t, prof, fin)); if (x.w > w) { w = x.w; at = x.at; } }
  ok(w < 1.3 || capped, `${name}: Abtragsrate höchstens ${w.toFixed(2).replace('.', ',')} × eingestellt${at ? ' (bei ' + at.join('/') + ')' : ''}${capped ? ' – Untergrenze Vorschub, Hinweis gegeben' : ''}, ${r.stats.timeMin.toFixed(1)} min`);
  for (const x of r.warnings.filter(x => /Belastung/.test(x))) console.log('      ' + x);
  const sim = new StockSim(grid, Sreal.slice(), toolProfile(tool)); sim.run(r.moves, [r.moves[1], r.moves[2], r.moves[3]]);
  return { r, S: sim.S };
}
const noFin = (o) => Object.assign(o, { finish: false });
let S = S0;
const ad = await run('Adaptiv Ø6', noFin(defaultOp('adaptive', T6, 'alu')), T6, S0, S0); if (ad) S = ad.S;
const rs = await run('Rest Ø3', noFin(defaultOp('rest', T3, 'alu')), T3, S, S); if (rs) S = rs.S;
await run('Wasserlinie Kugel Ø3 nach Rest', defaultOp('waterline', B3, 'alu'), B3, S0, S);
await run('Parallel Kugel Ø3 nach Rest', defaultOp('parallel', B3, 'alu'), B3, S, S);
await run('Ecken (Pencil) Kugel Ø3 nach Rest', defaultOp('pencil', B3, 'alu'), B3, S, S);
{ const F6 = Object.assign(defaultTool('chamfer', 6), { id: 'f6' }); await run('Fase Fasenfräser Ø6 nach Rest', defaultOp('chamfer', F6, 'alu'), F6, S, S); }
await run('Tasche Ø6', noFin(defaultOp('pocket', T6, 'alu')), T6, S0, S0);
await run('Tasche Ø6 mit Schlichten Kugel Ø3', Object.assign(defaultOp('pocket', T6, 'alu'), { finish: true, finishToolId: 'b3' }), T6, S0, S0, Object.assign({}, B3, { id: 'b3' }));
await run('Planen Ø6', Object.assign(defaultOp('face', T6, 'alu'), { depth: 1.5 }), T6, S0, S0);
await run('Kontur Ø6', Object.assign(defaultOp('profile', T6, 'alu'), { restFromPrevious: false }), T6, S0, S0);
// ausgeschaltet: Bahn bleibt wie gerechnet
if (!only || only.includes('pocket')) {
  const o = Object.assign(noFin(defaultOp('pocket', T6, 'alu')), { loadLimit: false });
  const r = await computeOperation(ctx, o, T6, S0.slice(), { load: { stock: S0, material: 'alu' } });
  ok(!r.warnings.some(x => /Belastung/.test(x)), 'Ausgeschaltet: kein Eingriff, kein Hinweis');
}
// Maßstab beim Schlichten (15.11.2026, Pleuel): Parallel & Co. fahren mit dem normalen Vorschub – ein alter, unsichtbarer
// finishFeed (300 bei Vorschub 1200) darf die Grenze nicht senken (sonst 4× zu stark gebremst). Adaptiv-Schlichten nutzt ihn.
{
  const pr = toolProfile(T6), base = Object.assign(defaultOp('parallel', T6, 'alu'), { feed: 1200 });
  const qA = loadQ3(Object.assign({}, base, { finishFeed: 300 }), T6, pr, true), qB = loadQ3(Object.assign({}, base, { finishFeed: undefined }), T6, pr, true);
  const ad = Object.assign(defaultOp('adaptive', T6, 'alu'), { feed: 1200, finishFeed: 300, finish: true });
  const qAd = loadQ3(ad, T6, pr, true), qAdR = loadQ3(Object.assign({}, ad, { finishFeed: 1200 }), T6, pr, true);
  ok(qA > 0 && Math.abs(qA - qB) < 1e-9 && Math.abs(qAd * 4 - qAdR) < 1e-6, `Grenze Schlichten: Parallel ohne finishFeed (${qA.toFixed(0)} = ${qB.toFixed(0)} mm³/min), Adaptiv-Schlichten mit finishFeed (${qAd.toFixed(0)})`);
  if (!only || only.includes('parallel')) {
    const o = Object.assign({}, base, { finishFeed: 300 });
    const r = await computeOperation(ctx, o, T6, S0.slice(), { load: { stock: S0, material: 'alu' } });
    const w = r.warnings.find(x => /^Gleichmäßige Belastung: Auf/.test(x)) || '';
    const m = w.match(/stellenweise nur (\d+) mm\/min \((\d+) %\)/);
    ok(!w || (m && Math.abs(+m[1] - 1200 * +m[2] / 100) <= 12), `Hinweis nennt den echten Vorschub an der Maschine: „${w.slice(0, 160)}…“`);
  }
}
process.exit(fails ? 1 : 0);
