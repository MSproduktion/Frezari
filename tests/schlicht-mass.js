// Schlichten maßhaltig und ohne Eilgangtempo am Teil: Parallel und Wasserlinie gehen höchstens um die eingestellte
// Genauigkeit ins Teil (genau gegen das Dreiecksnetz geprüft, auch an Bohrungskanten), und schnell (Verbindungsvorschub)
// fahren sie nur, wo der Fräser mindestens 0,3 mm von jeder Fläche entfernt ist.
import { Grid, rasterizeMesh } from '../src/core/grid.js';
import { defaultTool, toolProfile, flatProf } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock, StockSim } from '../src/core/stocksim.js';
import { MeshQuery, cellEdgeOk } from '../src/core/finish.js';
import { holePlate } from '../src/core/testparts.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const pos = holePlate(), st = { type: 'box', xmin: -2, ymin: -2, zmin: 0, xmax: 62, ymax: 42, zmax: 19 };
const g = Grid.around(st.xmin, st.ymin, st.xmax, st.ymax, 0.1, 8), { center: Hc, cons: Hk } = rasterizeMesh(pos, g);
const ctx = { grid: g, Hc, Hk, meshPos: pos, stock: st, modelBox: { xmin: 0, ymin: 0, zmin: 0, xmax: 60, ymax: 40, zmax: 18 }, machine: { rapidFeed: 3000 } };
const flat = Object.assign(defaultTool('flat', 6), { fluteLength: 22 }), ball = Object.assign(defaultTool('ball', 3), { fluteLength: 22 });
const S0 = initialStock(g, st);
const rough = await computeOperation(ctx, Object.assign(defaultOp('adaptive', flat, 'alu'), { stockRadial: 0.2, stockAxial: 0.1, finish: false }), flat, S0.slice());
const S1 = S0.slice(); new StockSim(g, S1, toolProfile(flat)).run(rough.moves, [rough.moves[1], rough.moves[2], rough.moves[3]]);
// Prüfwerkzeug: Kugel um die Genauigkeit kleiner, gleicher Mittelpunkt (Spitze tol höher). Trifft es das Netz, steckt die
// echte Kugel mehr als tol im Teil – auch an senkrechten Wänden, wo die echte Kugel nur tangential anliegt.
const TOL = 0.01, mq = new MeshQuery(pos, toolProfile(defaultTool('ball', 3 - 2 * TOL)));

for (const type of ['parallel', 'waterline']) {
  const op = Object.assign(defaultOp(type, ball, 'alu'), { feed: 500, linkFeed: 3000, plunge: 4000, tolerance: 0.01, stockRadial: 0, stockAxial: 0 });
  const r = await computeOperation(ctx, op, ball, S1.slice(), { load: { stock: S1.slice(), material: 'alu' } });
  const m = r.moves;
  // 1) nicht zu tief: jede Fräserlage (alle 0,02 mm) mindestens auf der genau abgesenkten Höhe minus Genauigkeit
  let worst = 0, at = null, n = 0;
  for (let o = STRIDE; o < m.length; o += STRIDE) {
    const t = m[o]; if (t === MOVE.RAPID || t === MOVE.DWELL || t === MOVE.SPINDLE) continue;
    const ax = m[o - STRIDE + 1], ay = m[o - STRIDE + 2], az = m[o - STRIDE + 3], bx = m[o + 1], by = m[o + 2], bz = m[o + 3];
    const ns = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.02));
    for (let s = 0; s <= ns; s++) {
      const u = s / ns, x = ax + (bx - ax) * u, y = ay + (by - ay) * u, z = az + (bz - az) * u + TOL, d = mq.drop(x, y);
      n++; if (d - z > worst) { worst = d - z; at = [x, y, z].map(v => v.toFixed(2)); }
    }
  }
  ok(worst <= 1e-4, `${type}: nirgends mehr als ${TOL} mm im Teil (${worst > 1e-4 ? 'zu tief um ' + worst.toFixed(4) + ' mm' : 'ok'}, ${n} Lagen geprüft${at ? ', tiefste bei ' + at.join(' ') : ''})`);
  // 2) schnell nur frei: Rohteil nach der Bahn, Fräserkreis + 0,3 mm, Höhe bis 0,3 mm unter der Spitze
  const S = S1.slice(); new StockSim(g, S, toolProfile(ball)).run(m, [m[1], m[2], m[3]]);
  let fast = 0, fastTouch = 0;
  for (let o = 0; o < m.length; o += STRIDE) {
    if (m[o] !== MOVE.CUT || m[o + 4] <= op.feed * 1.05) continue;
    fast++;
    const gx = (m[o + 1] - g.x0) / g.h, gy = (m[o + 2] - g.y0) / g.h, rc = (1.5 + 0.25) / g.h;
    let touch = false;
    for (let j = Math.max(0, Math.ceil(gy - rc)); j <= Math.min(g.ny - 1, Math.floor(gy + rc)) && !touch; j++) for (let i = Math.max(0, Math.ceil(gx - rc)); i <= Math.min(g.nx - 1, Math.floor(gx + rc)); i++) if (Math.hypot(i + 0.5 - gx, j + 0.5 - gy) <= rc && S[j * g.nx + i] > m[o + 3] - 0.25) { touch = true; break; }
    if (touch) fastTouch++;
  }
  ok(fastTouch === 0, `${type}: ${fast} schnelle Schnitte, davon ${fastTouch} an einer Fläche`);
  ok(r.warnings.some(w => w.startsWith('Eintauchvorschub 4000')) || !m.some((v, o) => o % STRIDE === 0 && v === MOVE.PLUNGE), `${type}: Hinweis bei Eintauchvorschub 4000 > Schnittvorschub 500`);
}
// Prüfung: Kante ist keine Verletzung, eine echte Vertiefung in der Fläche schon (Lochplatte: Oberseite z 10, Außenkante x 60)
{
  const ptQ = new MeshQuery(pos, flatProf(1e-4)), top = ptQ.drop(5, 35);
  ok(Math.abs(top - 10) < 1e-6, `Prüfung: Oberseite der Lochplatte bei ${top}`);
  ok(!cellEdgeOk(ptQ, 5, 35, 0.08, 9.9, 0.024), 'Prüfung: 0,1 mm Vertiefung mitten in der Oberseite wird gemeldet');
  ok(!cellEdgeOk(ptQ, 59.9, 20, 0.08, 9.9, 0.024), 'Prüfung: auch kurz vor der Außenkante');
  ok(cellEdgeOk(ptQ, 60, 20, 0.08, 5, 0.024), 'Prüfung: Zelle genau auf der Außenkante ist keine Verletzung');
}
console.log(fails ? `\n${fails} FEHLER` : '\nSchlicht-Maß-Test bestanden.');
process.exit(fails ? 1 : 0);
