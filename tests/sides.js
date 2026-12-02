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
// Nur innen, Rohteil über dem Modell, Flansch mit Schraubenlöchern neben dem Block (wie Kurbelgehäuse 08a, 24.11.2026):
// Die Randzellen der zugefüllten Löcher (Zellmitte im Loch, Zelle am Rand) galten als Tasche – die Luft darüber bis zur
// Rohteil-Oberseite wurde als „innen“ geräumt, mit langen Rampen außen am Block. Außen darf nichts abgetragen werden.
{
  const { MOVE, STRIDE } = await import('../src/core/toolpath.js');
  const p = [], N = 48, ring = (cx, cy, r0, r1, z0, z1) => {   // Ring (Lochrand r0 … Außenrand r1) als Flanschstück
    for (let k = 0; k < N; k++) {
      const a0 = 2 * Math.PI * k / N, a1 = 2 * Math.PI * (k + 1) / N, P = (r, a, z) => [cx + r * Math.cos(a), cy + r * Math.sin(a), z];
      p.push(...P(r0, a0, z1), ...P(r1, a0, z1), ...P(r1, a1, z1), ...P(r0, a0, z1), ...P(r1, a1, z1), ...P(r0, a1, z1));
      p.push(...P(r0, a0, z0), ...P(r1, a1, z0), ...P(r1, a0, z0), ...P(r0, a0, z0), ...P(r0, a1, z0), ...P(r1, a1, z0));
      p.push(...P(r0, a0, z0), ...P(r0, a0, z1), ...P(r0, a1, z1), ...P(r0, a0, z0), ...P(r0, a1, z1), ...P(r0, a1, z0));
    }
  };
  box(p, 0, 0, 0, 40, 30, 7);
  box(p, 0, 0, 7, 10, 30, 10); box(p, 30, 0, 7, 40, 30, 10); box(p, 10, 0, 7, 30, 10, 10); box(p, 10, 20, 7, 30, 30, 10);
  for (const [cx, cy] of [[-6.13, 7.37], [-6.13, 22.63], [46.07, 7.41], [46.07, 22.59]]) ring(cx, cy, 2.75, 5.5, 0, 3);
  const pos = new Float32Array(p);
  const stock = { type: 'box', xmin: -14, ymin: -6, zmin: 0, xmax: 54, ymax: 36, zmax: 14 };
  const grid = Grid.around(-14, -6, 54, 36, 0.1, 8);
  const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
  const c4 = { grid, Hc, Hk, meshPos: pos, stock, modelBox: { xmin: -11.63, ymin: 0, zmin: 0, xmax: 51.57, ymax: 30, zmax: 10 }, machine: { rapidFeed: 3000 } };
  const t = await run(c4, 'adaptive', true, false, { ignoreHoles: true, holeDia: 8, bottom: 7, stockRadial: 0.05, stockAxial: 0.05, rampAngle: 1 });
  const m = t.r.moves; let outMoves = 0;
  for (let o = 0; o < m.length; o += STRIDE) { const x = m[o + 1]; if (m[o] !== MOVE.RAPID && m[o + 3] < 13.9 && (x < -0.5 || x > 40.5)) outMoves++; }
  const S0 = initialStock(grid, stock); let vOut = 0;
  for (let k = 0; k < grid.n; k++) { const x = (k % grid.nx) * grid.h + grid.x0; if (x < -0.5 || x > 40.5) vOut += Math.max(0, S0[k] - t.r.Sout[k]) * grid.h * grid.h; }
  console.log(`nur innen, Flansch mit Löchern: Tasche Z ${t.pocket.toFixed(2)}, Bahnpunkte außen ${outMoves}, außen abgetragen ${vOut.toFixed(1)} mm³`);
  ok(t.pocket < 7.5, 'nur innen mit Flansch: Tasche geräumt');
  ok(outMoves === 0 && vOut < 1, `nur innen mit Flansch: über den Schraubenlöchern außen nichts geräumt (${outMoves} Bahnpunkte, ${vOut.toFixed(1)} mm³)`);
}
// Nur innen, Rohteil 3 mm über einem Rand (Nutzermeldung 02.12.2026, Blatt mit Rand und Zacken): Platte 40 × 30 × 4 mit
// Rand 2 mm breit bis 5 hoch und einer Zwischenwand, die eine schmale Rinne (5 mm < Ø6 + Aufmaß) abtrennt. Der ganze
// Bereich innerhalb des Randes gehört zur Innenseite: über Rand und Rinne wird bis auf Randhöhe geräumt. Vorher blieb dort
// das Rohteil in voller Höhe stehen (nur die Säule über der breiten Tasche zählte als innen). Außen bleibt unberührt.
{
  const p = [];
  box(p, 0, 0, 0, 40, 30, 4);
  box(p, 0, 0, 4, 40, 2, 5); box(p, 0, 28, 4, 40, 30, 5); box(p, 0, 2, 4, 2, 28, 5); box(p, 38, 2, 4, 40, 28, 5);
  box(p, 2, 7, 4, 30, 9, 5);   // Zwischenwand: Rinne y 2 … 7 (5 mm), Tasche y 9 … 28
  box(p, 28, 14, 4, 38, 24, 5);   // breite erhöhte Fläche auf Randhöhe innen am Rand (wie die Blattmitte am Stiel)
  const pos = new Float32Array(p);
  const stock = { type: 'box', xmin: -8, ymin: -8, zmin: 0, xmax: 48, ymax: 38, zmax: 8 };
  const grid = Grid.around(-8, -8, 48, 38, 0.1, 8), { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
  const c2 = { grid, Hc, Hk, meshPos: pos, stock, modelBox: { xmin: 0, ymin: 0, zmin: 0, xmax: 40, ymax: 30, zmax: 5 }, machine: { rapidFeed: 3000 } };
  // „Innen fräsen“: nur Taschen / Taschen mit engen Ausläufern (Standard) / alles innerhalb des Randes
  const S0r = initialStock(grid, stock);
  for (const [mode, want] of [['pocket', { rinne: false, flaeche: false }], ['free', { rinne: true, flaeche: false }], ['all', { rinne: true, flaeche: true }]]) {
    const op = defaultOp('adaptive', tool, 'alu'); Object.assign(op, { stepdown: 2, optimalLoad: 1, stockRadial: 0.2, stockAxial: 0.2, finish: false }); Object.assign(op.boundary, { inner: true, outer: false, innerMode: mode });
    const r = await computeOperation(c2, op, tool, initialStock(grid, stock));
    const at = (x, y) => r.Sout[Math.floor(grid.gy(y)) * grid.nx + Math.floor(grid.gx(x))];
    const v = { tasche: at(20, 18), randOben: at(20, 29), rinne: at(15, 4.5), flaeche: at(34, 19), aussen: at(-4, 15) };
    let vOutR = 0;
    for (let k = 0; k < grid.n; k++) { const x = (k % grid.nx + 0.5) * grid.h + grid.x0, y = Math.floor(k / grid.nx) * grid.h + grid.y0; if (x < -0.3 || x > 40.3 || y < -0.3 || y > 30.3) vOutR += Math.max(0, S0r[k] - r.Sout[k]) * grid.h * grid.h; }
    console.log(`  innen fräsen „${mode}“:`, JSON.stringify(Object.fromEntries(Object.entries(v).map(([k, x]) => [k, +x.toFixed(2)]))), `außerhalb ${vOutR.toFixed(1)} mm³`);
    ok(v.tasche < 4.5, `innen „${mode}“: Tasche geräumt (Z ${v.tasche.toFixed(2)})`);
    ok(want.rinne ? v.rinne < 5.5 : v.rinne > 7.9, `innen „${mode}“: schmale Rinne ${want.rinne ? 'bis auf Randhöhe geräumt' : 'bleibt (nur Taschen)'} (Z ${v.rinne.toFixed(2)})`);
    ok(want.flaeche ? v.flaeche < 5.5 : v.flaeche > 7.9, `innen „${mode}“: breite erhöhte Fläche ${want.flaeche ? 'bis auf ihre Höhe geräumt' : 'bleibt'} (Z ${v.flaeche.toFixed(2)})`);
    ok(v.aussen > 7.9 && vOutR < 1, `innen „${mode}“: außen und außerhalb des Umrisses nichts abgetragen (Z ${v.aussen.toFixed(2)}, ${vOutR.toFixed(1)} mm³)`);
  }
}
process.exit(fails ? 1 : 0);
