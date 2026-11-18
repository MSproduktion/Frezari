// Reiter „Bereich“: Tiefe je Seite begrenzen. Klotz mit geschlossener Tasche (innen) auf einem großen Rohteil (außen):
// innen höchstens 20 mm, außen höchstens 30 mm ab Rohteil oben – Schruppen, Schlichten und 3D-Tasche bleiben darüber,
// und genau auf der Grenze ist abgetragen.
import { Grid, rasterizeMesh } from '../src/core/grid.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock, StockSim } from '../src/core/stocksim.js';
import { meshBounds } from '../src/core/importers.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';
import { MeshQuery } from '../src/core/finish.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
function heightMesh(f, x0, x1, y0, y1, d = 0.25) {
  const out = [], nx = Math.round((x1 - x0) / d), ny = Math.round((y1 - y0) / d);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const xa = x0 + i * d, xb = xa + d, ya = y0 + j * d, yb = ya + d;
    out.push(xa, ya, f(xa, ya), xb, ya, f(xb, ya), xb, yb, f(xb, yb), xa, ya, f(xa, ya), xb, yb, f(xb, yb), xa, yb, f(xa, yb));
  }
  return Float32Array.from(out);
}
const TOP = 40, part = (x, y) => (Math.abs(x) < 6 && Math.abs(y) < 6 ? 5 : Math.abs(x) < 12 && Math.abs(y) < 12 ? TOP : 0);
const pos = heightMesh(part, -24, 24, -24, 24), mb = meshBounds(pos);
const stock = { type: 'box', xmin: mb.xmin, ymin: mb.ymin, zmin: 0, xmax: mb.xmax, ymax: mb.ymax, zmax: TOP };
const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, 0.2, 8);
const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: mb, machine: { rapidFeed: 3000 } };
const S0 = initialStock(grid, stock), T6 = Object.assign(defaultTool('flat', 6), { fluteLength: 45 });
const at = (S, x, y) => S[Math.floor((y - grid.y0) / grid.h) * grid.nx + Math.floor((x - grid.x0) / grid.h)];
// tiefster Punkt der Bahn innen (Tasche) bzw. außen (um den Klotz)
function lows(m) {
  let zi = Infinity, zo = Infinity;
  for (let o = 0; o < m.length; o += STRIDE) { const x = Math.abs(m[o + 1]), y = Math.abs(m[o + 2]), z = m[o + 3]; if (x < 6 && y < 6) zi = Math.min(zi, z); else if (x > 12 || y > 12) zo = Math.min(zo, z); }
  return [zi, zo];
}
async function run(type, lim) {
  const op = Object.assign(defaultOp(type, T6, 'alu'), { stepdown: 3, finish: type === 'adaptive', stockAxial: 0, stockRadial: 0.2 });
  Object.assign(op.boundary, lim);
  const r = await computeOperation(ctx, op, T6, S0.slice());
  const S = S0.slice(); new StockSim(grid, S, toolProfile(T6)).run(r.moves, [r.moves[1], r.moves[2], r.moves[3]]);
  return { r, S, low: lows(r.moves) };
}
{
  const { S, low } = await run('adaptive', {});
  ok(low[0] < 6 && low[1] < 1 && at(S, 0, 0) < 5.5 && at(S, 18, 0) < 0.5, `ohne Grenze: innen bis Taschenboden, außen bis unten (${low.map(z => z.toFixed(2))})`);
}
for (const type of ['adaptive', 'pocket']) {
  const { r, S, low } = await run(type, { innerLimit: true, innerDepth: 20, outerLimit: true, outerDepth: 30 });
  ok(low[0] > 20 - 0.01 && low[1] > 10 - 0.01, `${type}: Bahn innen ≥ 20, außen ≥ 10 (${low.map(z => z.toFixed(3))})`);
  ok(Math.abs(at(S, 0, 0) - 20) < 0.05 && Math.abs(at(S, 18, 0) - 10) < 0.05 && Math.abs(at(S, 18, 18) - 10) < 0.05, `${type}: abgetragen genau bis zur Grenze (innen ${at(S, 0, 0).toFixed(3)}, außen ${at(S, 18, 0).toFixed(3)})`);
  // gewollt stehen gelassenes Material unter der Grenze ist kein Rest; die Innenecken der Tasche (Ø6) darüber schon
  const th = r.warnings.map(w => /bleibt stehen \(.*?bis ([\d,]+) mm dick/.exec(w)).filter(Boolean).map(m => +m[1].replace(',', '.'));
  ok(!r.warnings.some(w => /nicht erreichbar|bleiben stehen/.test(w)) && th.every(t => t <= 20.5), `${type}: Hinweise nur auf echten Rest über der Grenze (${r.warnings.join(' | ') || '–'})`);
}
{
  const { S, low } = await run('adaptive', { outerLimit: true, outerDepth: 15 });
  ok(low[0] < 6 && low[1] > 25 - 0.01 && at(S, 0, 0) < 5.5, `nur außen begrenzt: innen bis zum Boden, außen ≥ 25 (${low.map(z => z.toFixed(2))})`);
}
// Parallel und Wasserlinie (Kugelfräser): Schlichtbahnen enden innen/außen an der Grenze, darüber unverändert
const B6 = Object.assign(defaultTool('ball', 6), { fluteLength: 45 });
// tiefster Punkt aller Bewegungen (auch Verbindungen: unter der Grenze steht noch Material)
function cutLows(m) {
  let zi = Infinity, zo = Infinity;
  for (let o = 0; o < m.length; o += STRIDE) { const x = Math.abs(m[o + 1]), y = Math.abs(m[o + 2]), z = m[o + 3]; if (x < 6 && y < 6) zi = Math.min(zi, z); else if (x > 12 || y > 12) zo = Math.min(zo, z); }
  return [zi, zo];
}
for (const type of ['parallel', 'waterline']) {
  const make = (lim) => { const op = Object.assign(defaultOp(type, B6, 'alu'), { stepover: 1, stepdown: 1, stockAxial: 0, stockRadial: 0 }); Object.assign(op.boundary, lim); return op; };
  const a = await computeOperation(ctx, make({}), B6, S0.slice()), la = cutLows(a.moves);
  ok(la[0] < 6 && la[1] < 1, `${type} ohne Grenze: innen bis Taschenboden, außen bis unten (${la.map(z => z.toFixed(2))})`);
  const b = await computeOperation(ctx, make({ innerLimit: true, innerDepth: 20, outerLimit: true, outerDepth: 30 }), B6, S0.slice()), lb = cutLows(b.moves);
  ok(lb[0] > 20 - 0.01 && lb[0] < 21.5 && lb[1] > 10 - 0.01 && lb[1] < 11.5, `${type}: innen bis 20, außen bis 10 (${lb.map(z => z.toFixed(3))})`);
  // nie im Modell (die Wände dieses Testnetzes sind 0,25 mm breite Schrägen – so viel Spiel seitlich)
  const mq = new MeshQuery(pos, Object.assign({}, toolProfile(B6), { R: 2.75 }));
  const gouges = (m, inner) => { let n = 0; for (let o = STRIDE; o < m.length; o += STRIDE) if (m[o] !== MOVE.RAPID && (!inner || (Math.abs(m[o + 1]) < 6 && Math.abs(m[o + 2]) < 6)) && mq.drop(m[o + 1], m[o + 2]) > m[o + 3] + 0.002) n++; return n; };
  const gi = gouges(b.moves, true), gb = gouges(b.moves, false), ga = gouges(a.moves, false);
  ok(gi === 0 && gb <= ga, `${type} mit Grenze: nie im Modell (Tasche ${gi}, gesamt ${gb} ≤ ohne Grenze ${ga})`);
  const c = await computeOperation(ctx, make({ outerLimit: true, outerDepth: 15 }), B6, S0.slice()), lc = cutLows(c.moves);
  ok(lc[0] < 6 && lc[1] > 25 - 0.01, `${type} nur außen begrenzt: innen bis zum Boden, außen ≥ 25 (${lc.map(z => z.toFixed(2))})`);
}
process.exit(fails ? 1 : 0);
