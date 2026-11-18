// Schlichten einer großen, tiefen Bohrung (Ø30, 25 tief) mit Schaftfräser Ø6 (Schneide 15): Wand bis ganz unten
// geschlichtet (kein Rest am Fuß), Boden einmal (keine doppelten Ringe), Leerdurchgang Wände/Böden getrennt.
import { Grid, rasterizeMesh } from '../src/core/grid.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock, StockSim } from '../src/core/stocksim.js';
import { meshBounds } from '../src/core/importers.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const tri = [], quad = (a, b, c, d) => tri.push(...a, ...b, ...c, ...a, ...c, ...d);
const W = 30, H = 30, RB = 15, ZB = 5, N = 128;
// Außenwände und Unterseite
const C = [[-W, -W], [W, -W], [W, W], [-W, W]];
for (let k = 0; k < 4; k++) { const a = C[k], b = C[(k + 1) % 4]; quad([...a, 0], [...b, 0], [...b, H], [...a, H]); }
quad([...C[3], 0], [...C[2], 0], [...C[1], 0], [...C[0], 0]);
for (let k = 0; k < N; k++) {
  const a0 = 2 * Math.PI * k / N, a1 = 2 * Math.PI * (k + 1) / N, p0 = [RB * Math.cos(a0), RB * Math.sin(a0)], p1 = [RB * Math.cos(a1), RB * Math.sin(a1)];
  // Bohrungswand (Normale nach innen), Boden, Deckfläche vom Kreis zum Quadratrand
  quad([...p1, ZB], [...p0, ZB], [...p0, H], [...p1, H]);
  tri.push(0, 0, ZB, ...p0, ZB, ...p1, ZB);
  const e0 = W / Math.max(Math.abs(p0[0]), Math.abs(p0[1])), e1 = W / Math.max(Math.abs(p1[0]), Math.abs(p1[1]));
  quad([...p0, H], [...p1, H], [p1[0] * e1, p1[1] * e1, H], [p0[0] * e0, p0[1] * e0, H]);
}
const pos = new Float32Array(tri), mb = meshBounds(pos);
const stock = { type: 'box', xmin: -W, xmax: W, ymin: -W, ymax: W, zmin: 0, zmax: H + 0.5 };
const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, 0.05, 6);
const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: mb, machine: { rapidFeed: 3000 } };
const T = Object.assign(defaultTool('flat', 6), { fluteLength: 15, shankDiameter: 6, stickout: 35 });
const S0 = initialStock(grid, stock);
const base = Object.assign(defaultOp('adaptive', T, 'alu'), { stepdown: 6, finish: true, finishStepdown: 5, stockRadial: 0.1, stockAxial: 0.1, bottomMode: 'value', bottom: ZB });

async function run(tweak) {
  const o = Object.assign({}, base, tweak);
  const r = await computeOperation(ctx, o, T, S0.slice());
  const S = S0.slice(); new StockSim(grid, S, toolProfile(T)).run(r.moves, [r.moves[1], r.moves[2], r.moves[3]]);
  return { r, S, ff: r.info.finishFrom };
}
const ring = (S, r0, r1) => { let mx = -Infinity, at = null; for (let j = 0; j < grid.ny; j++) for (let i = 0; i < grid.nx; i++) { const x = grid.cx(i), y = grid.cy(j), r = Math.hypot(x, y); if (r < r0 || r > r1) continue; const v = S[j * grid.nx + i]; if (v > mx) { mx = v; at = [x.toFixed(2), y.toFixed(2)]; } } return { mx, at }; };
// Schnittlänge im Schlichten auf Höhe z0..z1, Fräsermitte im Abstand r0..r1 von der Bohrungsachse
const finLen = (r, z0, z1, r0 = 0, r1 = RB, kind = MOVE.CUT) => { let L = 0; const m = r.moves; for (let k = Math.max(1, r.info.finishFrom); k < m.length / STRIDE; k++) { const o = k * STRIDE; if (m[o] !== kind) continue; const z = m[o + 3], rr = Math.hypot(m[o + 1], m[o + 2]); if (z < z0 || z > z1 || rr < r0 || rr > r1 || Math.abs(m[o - STRIDE + 3] - z) > 1e-6) continue; L += Math.hypot(m[o + 1] - m[o - STRIDE + 1], m[o + 2] - m[o - STRIDE + 2]); } return L; };

const A = await run({ finishSpring: false, finishSpringFloor: false });
console.log('  Hinweise: ' + (A.r.warnings.join(' | ') || '-'));
ok(!A.r.warnings.some(w => /zu viel Material/.test(w)), 'kein falscher Hinweis „zu viel Material“ (dünnes Aufmaß oben am Bohrungsrand ist keine Vollnut)');
const wall = ring(A.S, RB - 0.12, RB - 0.03);
ok(wall.mx <= ZB + 0.05, `Bohrungswand bis unten geschlichtet: höchster Rest am Wandfuß ${(wall.mx - ZB).toFixed(3)} mm über dem Boden (bei ${wall.at})`);
const fl = ring(A.S, 0, RB - 3.2);
ok(Math.abs(fl.mx - ZB) < 0.01, `Boden geschlichtet (Rest ${(fl.mx - ZB).toFixed(3)} mm)`);
const RW = RB - T.diameter / 2, wl = (r) => finLen(r, ZB + 1, H - 1, RW - 0.2, RW + 0.2), flo = (r) => finLen(r, ZB - 1e-3, ZB + 1e-3, 0, RW - 0.5);
const Lf = flo(A.r), Lw = wl(A.r);
const B = await run({ finishSpring: false, finishSpringFloor: true });
const C2 = await run({ finishSpring: true, finishSpringFloor: false });
const LfB = flo(B.r), LwC = wl(C2.r), LfC = flo(C2.r), LwB = wl(B.r);
ok(LfB > 1.8 * Lf && Math.abs(LwB - Lw) < 1, `Leerdurchgang Böden: Boden ${Lf.toFixed(0)} → ${LfB.toFixed(0)} mm, Wände unverändert (${Lw.toFixed(0)} / ${LwB.toFixed(0)})`);
ok(LwC > 1.8 * Lw && Math.abs(LfC - Lf) < 1, `Leerdurchgang Wände: Wände ${Lw.toFixed(0)} → ${LwC.toFixed(0)} mm, Boden kaum mehr (${Lf.toFixed(0)} / ${LfC.toFixed(0)})`);
// Am Boden der Bohrung: höchstens zwei Anfahrten (Ringe + Wandfuß), kein Abheben zwischen den Bodenringen
let ups = 0; { const m = A.r.moves; for (let k = A.r.info.finishFrom + 1; k < m.length / STRIDE; k++) { const o = k * STRIDE; if (m[o] === MOVE.RAPID && m[o + 3] > m[o - STRIDE + 3] + 1e-6 && Math.abs(m[o - STRIDE + 3] - ZB) < 0.05 && Math.hypot(m[o + 1], m[o + 2]) < RB) ups++; } }
ok(ups <= 2, `Boden der Bohrung: ${ups}× abgehoben`);

// „Bohrungen ignorieren“ beim Schlichten größer als die Bohrung, Schruppen ohne: Die Operation räumt die Bohrung selbst
// aus – dann wird sie auch geschlichtet (vorher sah das Schlichten nur die zugefüllte Oberseite: ein Ring oben, sonst nichts)
{
  const D = await run({ finishSpring: false, finishSpringFloor: false, ignoreHoles: false, finishIgnoreHoles: true, finishHoleDia: 40 });
  const w = ring(D.S, RB - 0.12, RB - 0.03), f = ring(D.S, 0, RB - 3.2);
  ok(w.mx <= ZB + 0.05 && Math.abs(f.mx - ZB) < 0.01, `ausgeschruppte Bohrung trotz „Bohrungen ignorieren bis Ø40“ geschlichtet (Wandfuß ${(w.mx - ZB).toFixed(3)}, Boden ${(f.mx - ZB).toFixed(3)} mm)`);
  ok(D.r.warnings.some(w => /wird deshalb mitgeschlichtet/.test(w)), 'Hinweis „wird deshalb mitgeschlichtet“');
  const E = await run({ finishSpring: false, finishSpringFloor: false, ignoreHoles: true, holeDia: 40, finishIgnoreHoles: true, finishHoleDia: 40 });
  ok(!E.r.warnings.some(w => /mitgeschlichtet/.test(w)) && ring(E.S, 0, RB - 3.2).mx >= H - 0.01, 'Bohrung auch beim Schruppen ignoriert: bleibt zu, kein Hinweis');
}
// Boden nicht genau auf einer runden Höhe (Modell 5,002) und Unterkante darunter: Die Bodenebene liegt auf der echten Höhe
// + Aufmaß (vorher auf 5,000 + Aufmaß gerundet – dort war keine Fräsermitte erlaubt, der Boden blieb eine Zustellung hoch)
{
  const ZB2 = ZB + 0.002, t2 = [], q2 = (a, b, c, d) => t2.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let k = 0; k < 4; k++) { const a = C[k], b = C[(k + 1) % 4]; q2([...a, 0], [...b, 0], [...b, H], [...a, H]); }
  q2([...C[3], 0], [...C[2], 0], [...C[1], 0], [...C[0], 0]);
  for (let k = 0; k < N; k++) {
    const a0 = 2 * Math.PI * k / N, a1 = 2 * Math.PI * (k + 1) / N, p0 = [RB * Math.cos(a0), RB * Math.sin(a0)], p1 = [RB * Math.cos(a1), RB * Math.sin(a1)];
    q2([...p1, ZB2], [...p0, ZB2], [...p0, H], [...p1, H]);
    t2.push(0, 0, ZB2, ...p0, ZB2, ...p1, ZB2);
    const e0 = W / Math.max(Math.abs(p0[0]), Math.abs(p0[1])), e1 = W / Math.max(Math.abs(p1[0]), Math.abs(p1[1]));
    q2([...p0, H], [...p1, H], [p1[0] * e1, p1[1] * e1, H], [p0[0] * e0, p0[1] * e0, H]);
  }
  const pos2 = new Float32Array(t2), r2 = rasterizeMesh(pos2, grid);
  const ctx2 = { grid, Hc: r2.center, Hk: r2.cons, meshPos: pos2, stock, modelBox: meshBounds(pos2), machine: { rapidFeed: 3000 } };
  const o = Object.assign({}, base, { finish: false, stockAxial: 0.05, bottom: ZB - 0.1 });
  const r = await computeOperation(ctx2, o, T, S0.slice());
  const S = S0.slice(); new StockSim(grid, S, toolProfile(T)).run(r.moves, [r.moves[1], r.moves[2], r.moves[3]]);
  const f = ring(S, 0, RB - 3.2);
  ok(f.mx <= ZB2 + 0.05 + 0.005, `Boden auf Z ${ZB2} mit Unterkante darunter geschruppt: Rest ${(f.mx - ZB2).toFixed(3)} mm (Aufmaß 0,05)`);
}
console.log(fails ? `${fails} FEHLER` : 'Alle Prüfungen bestanden.');
process.exit(fails ? 1 : 0);
