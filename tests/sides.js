// Außen / innen getrennt (Adaptiv, 3D-Tasche): Block 40 × 30 × 10 mit geschlossener Tasche oben (20 × 10, 3 tief),
// Rohteil ringsum 8 mm größer. Innen = Tasche, außen = Rand um den Block. Dazu Hinweis „Fräser passt nicht hinein“.
import { Grid, rasterizeMesh } from '../src/core/grid.js';
import { defaultTool } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock } from '../src/core/stocksim.js';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const box = (o, x0, y0, z0, x1, y1, z1) => { const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]; for (const t of [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]) for (const i of t) o.push(...v[i]); };
const make = (pw) => {   // Taschenbreite pw (Y)
  const p = [];
  box(p, 0, 0, 0, 40, 30, 7);
  box(p, 0, 0, 7, 10, 30, 10); box(p, 30, 0, 7, 40, 30, 10); box(p, 10, 0, 7, 30, 15 - pw / 2, 10); box(p, 10, 15 + pw / 2, 7, 30, 30, 10);
  const pos = new Float32Array(p);
  const stock = { type: 'box', xmin: -8, ymin: -8, zmin: 0, xmax: 48, ymax: 38, zmax: 10 };
  const grid = Grid.around(-8, -8, 48, 38, 0.1, 8);
  const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
  return { grid, Hc, Hk, meshPos: pos, stock, modelBox: { xmin: 0, ymin: 0, zmin: 0, xmax: 40, ymax: 30, zmax: 10 }, machine: { rapidFeed: 3000 } };
};
const tool = Object.assign(defaultTool('flat', 6), { fluteLength: 18 });
async function run(ctx, type, inner, outer, extra = {}) {
  const op = defaultOp(type, tool, 'alu'); op.stepdown = 2; op.optimalLoad = 1; op.stockRadial = 0.2; op.stockAxial = 0.2; op.bottomMode = 'value'; op.bottom = 3;
  Object.assign(op.boundary, { inner, outer }); Object.assign(op, extra);
  const r = await computeOperation(ctx, op, tool, initialStock(ctx.grid, ctx.stock));
  const g = ctx.grid, at = (x, y) => r.Sout[Math.floor(g.gy(y)) * g.nx + Math.floor(g.gx(x))];
  return { r, pocket: at(20, 15), outside: at(-4, 15), time: r.stats.timeMin };
}
const ctx = make(10);
for (const type of ['adaptive', 'pocket']) {
  const both = await run(ctx, type, true, true), inn = await run(ctx, type, true, false), out = await run(ctx, type, false, true), none = await run(ctx, type, false, false);
  console.log(`${type}: beide ${both.time.toFixed(1)} min, innen ${inn.time.toFixed(1)}, außen ${out.time.toFixed(1)}; Tasche/Rand Z: beide ${both.pocket.toFixed(1)}/${both.outside.toFixed(1)}, innen ${inn.pocket.toFixed(1)}/${inn.outside.toFixed(1)}, außen ${out.pocket.toFixed(1)}/${out.outside.toFixed(1)}`);
  ok(both.pocket < 7.5 && both.outside < 3.5, `${type}: beide an – Tasche und Rand geräumt`);
  ok(inn.pocket < 7.5 && inn.outside > 9.9, `${type}: nur innen – Tasche geräumt, Rand bleibt`);
  ok(out.pocket > 9.9 && out.outside < 3.5, `${type}: nur außen – Rand geräumt, Tasche bleibt`);
  ok(none.r.moves.length === 0, `${type}: beide aus – nichts`);
}
// Tasche schmaler als Ø + 2 × Aufmaß (6,4 mm): Hinweis
const narrow = await run(make(6.3), 'adaptive', true, true);
ok(narrow.pocket > 9.9 && narrow.r.warnings.some(w => w.includes('passt dort nicht hinein') && w.includes('6,4 mm')), `zu enge Tasche: Hinweis „Fräser passt nicht hinein“ (${narrow.r.warnings.join(' | ')})`);
// Tasche nur knapp breiter als Ø + 2 × Aufmaß (Spielraum 0,3 mm = 3 Rasterzellen): wird ausgeräumt,
// die Wandbahn bleibt zusammenhängend (wenige Einstiche, Einstieg schräg statt senkrecht)
{
  const { MOVE, STRIDE } = await import('../src/core/toolpath.js');
  const c2 = make(6.5);
  const t = await run(c2, 'adaptive', true, true, { stockRadial: 0.1, slotThrough: true });
  let pl = 0, ramp = 0; const m = t.r.moves;
  for (let o = STRIDE; o < m.length; o += STRIDE) { const x = m[o + 1], y = m[o + 2]; if (x > 12 && x < 28 && Math.abs(y - 15) < 3) { if (m[o] === MOVE.PLUNGE && m[o + 3] < 9.99) pl++; if (m[o] === MOVE.RAMP) ramp++; } }
  console.log(`enge Tasche 6,5 mm: Boden Z ${t.pocket.toFixed(2)}, senkrecht ${pl}, Rampe ${ramp}, Hinweise: ${t.r.warnings.join(' | ') || '-'}`);
  ok(t.pocket < 7.5, 'enge Tasche (Spielraum 0,3 mm) wird ausgeräumt');
  ok(pl <= 12, `dabei höchstens wenige senkrechte Einstiche (${pl})`);
}
// Zusatzebene über der ersten regulären Ebene (Taschenboden 7 + 0,2 liegt über 10 − 4 = 6): Der Fräser darf nie
// senkrecht ins volle Rohteil stechen – er taucht per Helix/Rampe ein oder kommt seitlich aus schon Geräumtem.
{
  const { MOVE, STRIDE } = await import('../src/core/toolpath.js');
  const { StockSim } = await import('../src/core/stocksim.js');
  const { toolProfile } = await import('../src/core/tools.js');
  const c3 = make(12);
  const t = await run(c3, 'adaptive', true, true, { stepdown: 4, bottom: 0 });
  const m = t.r.moves, sim = new StockSim(c3.grid, initialStock(c3.grid, c3.stock), toolProfile(tool));
  let p = [m[1], m[2], m[3]], bad = 0, first = null;
  for (let i = 0; i < m.length / STRIDE; i++) {
    const before = sim.removed; p = sim.run(m, p, i, i + 1);
    const k = m[i * STRIDE], rem = sim.removed - before;
    if (first === null && rem > 0.05) first = k;
    if ((k === MOVE.PLUNGE || k === MOVE.RAPID) && rem > 0.5) { bad++; if (process.env.V) console.log('  senkrecht', i, k, m[i * STRIDE + 1].toFixed(2), m[i * STRIDE + 2].toFixed(2), m[i * STRIDE + 3 - STRIDE].toFixed(2), '->', m[i * STRIDE + 3].toFixed(2), rem.toFixed(2)); }
  }
  console.log(`Zusatzebene zuerst: erster Abtrag durch ${['Eilgang', 'Schnitt', 'senkrecht', 'Rampe/Helix'][first]}, senkrecht ins Material ${bad}×`);
  ok(first === MOVE.RAMP || first === MOVE.CUT, `erster Eingriff ins Material schräg oder seitlich (${['Eilgang', 'Schnitt', 'senkrecht', 'Rampe/Helix'][first]})`);
  ok(bad === 0, 'nie senkrecht ins volle Material');
}
process.exit(fails ? 1 : 0);
