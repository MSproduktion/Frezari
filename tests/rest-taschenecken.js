// Nutzermeldung 03.12.2026 (test.fwk): Rechteckige Tasche mit scharfen Ecken, Bereich = Rechteck um die Tasche, vorher
// Adaptiv Ø6, dann Restmaterial Ø3,175.
//  1. Der Rest sprang Ebene für Ebene von Ecke zu Ecke: Das Rohteil knapp außerhalb des gezeichneten Rechtecks (Abstand
//     R … R + h von den erlaubten Fräsermitten) zählte als Rest und verband alle vier Ecken zu einem Stück. Jetzt: jede
//     Ecke ein Bereich, erst ganz fertig, dann die nächste.
//  2. Das Schlichten des Adaptivs fuhr in einer Ecke eine 234 mm lange Zickzack-Rampe ab der Oberkante des Wandaufmaßes
//     (4 mm), obwohl im Kern des Fräserkreises nur eine 1 mm hohe Stufe lag. Jetzt: durch das schmale Wandaufmaß senkrecht,
//     die Rampe erst über dem Material im Kern.
// Geprüft: Ecken geräumt, nie ins Modell, nichts außerhalb des Rechtecks, Rampen beginnen nicht hoch über dem Kern.
import { Grid, rasterizeMesh } from '../src/core/grid.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock, StockSim } from '../src/core/stocksim.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const box = (o, x0, y0, z0, x1, y1, z1) => { const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]; for (const t of [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]) for (const i of t) o.push(...v[i]); };
// Maße wie beim Nutzer: Block 42 × 36, Oberseite 30; Tasche 8…33,6 × 7…28 bis Boden 20 (scharfe Ecken); Rohteil bis 41
const TOP = 30, FL = 20, PX0 = 8, PX1 = 33.6, PY0 = 7, PY1 = 28;
const p = [];
box(p, 0, 0, 0, 42, 36, FL);
box(p, 0, 0, FL, PX0, 36, TOP); box(p, PX1, 0, FL, 42, 36, TOP); box(p, PX0, 0, FL, PX1, PY0, TOP); box(p, PX0, PY1, FL, PX1, 36, TOP);
const pos = new Float32Array(p);
const stock = { type: 'box', xmin: 0, ymin: 0, zmin: 0, xmax: 42, ymax: 36, zmax: 41 };
const grid = Grid.around(-2, -2, 44, 38, 0.08, 6);
const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
const ctx = () => ({ grid, Hc, Hk, meshPos: pos, stock, modelBox: { xmin: 0, ymin: 0, zmin: 0, xmax: 42, ymax: 36, zmax: TOP }, machine: { rapidFeed: 3000 }, cache: new Map() });
const S0 = initialStock(grid, stock);
const at = (S, x, y) => S[Math.floor(grid.gy(y)) * grid.nx + Math.floor(grid.gx(x))];
// Bereich: Rechteck 0,6 mm größer als die Tasche (wie beim Nutzer – oben Rohteil über dem Modell, das stehen bleibt)
const rect = { type: 'rect', mode: 'include', x0: PX0 - 0.6, y0: PY0 - 0.6, x1: PX1 + 0.6, y1: PY1 + 0.6 };
const bnd = () => ({ shapes: [Object.assign({}, rect)], faces: [], containment: 'inside', offset: 0, inner: true, outer: true, facesEx: [] });
const T6 = Object.assign(defaultTool('flat', 6), { id: 't6', fluteLength: 15 }), T3 = Object.assign(defaultTool('flat', 3.175), { id: 't3', fluteLength: 25 });

// Vorher: Adaptiv Ø6 wie beim Nutzer (Zustellung 5, Aufmaß 0,1, Wände schlichten mit −0,05 und „Dicke Stellen trotzdem schlichten“, Böden nicht)
const o1 = Object.assign(defaultOp('adaptive', T6, 'holz'), { stepdown: 5, optimalLoad: 3, stockRadial: 0.1, stockAxial: 0.1, rampAngle: 1, finish: true, finishWalls: true, finishFloors: false, finishStepdown: 4, finishStockRadial: -0.05, finishThick: true, boundary: bnd() });
const r1 = await computeOperation(ctx(), o1, T6, S0);
const S1 = r1.Sout;
ok(at(S1, PX0 + 0.7, PY0 + 0.7) > FL + 1, `vorher: Ecke mit Ø6 nicht geräumt (Z ${at(S1, PX0 + 0.7, PY0 + 0.7).toFixed(2)})`);
// Rampen im Schlichten: Start nicht mehr als 0,15 über dem Material im Kern des Fräserkreises (R − 0,25 R)
{
  const m = r1.moves, n = m.length / STRIDE, f0 = r1.info.finishFrom, prof = toolProfile(T6);
  const S = S0.slice(), sim = new StockSim(grid, S, prof);
  let done = 1, pp = [m[1], m[2], m[3]];
  const upTo = (i) => { if (i > done) { pp = sim.run(m.subarray(done * STRIDE, i * STRIDE), pp); done = i; } };
  const topIn = (x, y, r) => { let t = -Infinity; const rc = r / grid.h, gx = (x - grid.x0) / grid.h, gy = (y - grid.y0) / grid.h;
    for (let j = Math.ceil(gy - rc - 0.5); j <= gy + rc - 0.5; j++) for (let i = Math.ceil(gx - rc - 0.5); i <= gx + rc - 0.5; i++) { if ((i + 0.5 - gx) ** 2 + (j + 0.5 - gy) ** 2 > rc * rc) continue; const k = j * grid.nx + i; if (S[k] > Hc[k] + 0.003) t = Math.max(t, S[k]); }
    return t; };
  let ramps = 0, high = 0, rampLen = 0;
  for (let i = Math.max(1, f0); i < n; i++) {
    if (m[i * STRIDE] !== MOVE.RAMP) continue;
    const a = (i - 1) * STRIDE; rampLen += Math.hypot(m[i * STRIDE + 1] - m[a + 1], m[i * STRIDE + 2] - m[a + 2]);
    if (m[a] === MOVE.RAMP) continue;
    upTo(i); ramps++;
    // Rampenstrecke: höchstes Kernmaterial entlang der ganzen Rampe
    let e = i, core = -Infinity; while (e < n && m[e * STRIDE] === MOVE.RAMP) { core = Math.max(core, topIn(m[e * STRIDE + 1], m[e * STRIDE + 2], 2.25)); e++; }
    core = Math.max(core, topIn(m[a + 1], m[a + 2], 2.25));
    if (m[a + 3] > core + 0.15) high++;
  }
  ok(high === 0, `Schlichten Ø6: Rampen beginnen über dem Material im Kern, nicht an der Oberkante des Wandaufmaßes (${ramps} Rampen, ${high} zu hoch, ${rampLen.toFixed(0)} mm Rampenweg)`);
}

// Rest Ø3,175 im selben Rechteck
const o2 = Object.assign(defaultOp('rest', T3, 'holz'), { stepdown: 4.76, optimalLoad: 0.79, stockRadial: 0.1, stockAxial: 0.1, minThickness: 0.1, rampAngle: 1, finish: true, finishWalls: true, finishFloors: true, finishStepdown: 2, restFromPrevious: true, boundary: bnd() });
const r2 = await computeOperation(ctx(), o2, T3, S1);
const S2 = r2.Sout, mv = r2.moves, N = mv.length / STRIDE, ff = r2.info?.finishFrom >= 0 ? r2.info.finishFrom : N;
ok((r2.info?.islands || 0) === 4, `Rest: vier Ecken = vier Bereiche (${r2.info?.islands || 1})`);
// Reihenfolge beim Schruppen: Ecke wechselt höchstens dreimal (eine Ecke nach der anderen)
{
  const cx = (PX0 + PX1) / 2, cy = (PY0 + PY1) / 2, seq = [];
  for (let m = 0; m < ff; m++) { const o = m * STRIDE; if (mv[o] !== MOVE.CUT && mv[o] !== MOVE.RAMP) continue; const c = (mv[o + 1] < cx ? 'L' : 'R') + (mv[o + 2] < cy ? 'u' : 'o'); if (seq[seq.length - 1] !== c) seq.push(c); }
  ok(seq.length <= 4, `Rest: Ecke für Ecke geschruppt (${seq.join(' → ')})`);
}
{ // 0,7 mm von beiden Wänden: Ø6 (Eckradius 3,1) kommt nicht hin, Ø3,175 (Eckradius 1,69) schon
  const cs = [[PX0 + 0.7, PY0 + 0.7], [PX1 - 0.7, PY0 + 0.7], [PX0 + 0.7, PY1 - 0.7], [PX1 - 0.7, PY1 - 0.7]].map(([x, y]) => at(S2, x, y));
  ok(cs.every(z => z < FL + 0.3), `Rest: alle vier Ecken geräumt (Z ${cs.map(z => z.toFixed(2)).join(', ')})`); }
{ let g = 0, out = 0;
  for (let k = 0; k < grid.n; k++) {
    if (Hc[k] === Hk[k] && S2[k] < Hc[k] - 0.06 && S1[k] >= Hc[k] - 0.06) g++;
    const x = grid.cx(k % grid.nx), y = grid.cy(Math.floor(k / grid.nx));
    if ((x < rect.x0 - 0.1 || x > rect.x1 + 0.1 || y < rect.y0 - 0.1 || y > rect.y1 + 0.1) && S2[k] < S1[k] - 0.005) out++;   // eine Rasterzelle (0,08) Spiel
  }
  ok(g === 0, `Rest: nie ins Modell (${g} Zellen)`);
  ok(out === 0, `Rest: nichts außerhalb des Rechtecks abgetragen (${out} Zellen)`); }
console.log(`Laufzeit Adaptiv ${r1.stats.timeMin.toFixed(2)} min, Rest ${r2.stats.timeMin.toFixed(2)} min`);
console.log(fails ? `\n${fails} FEHLER` : '\nTest Taschenecken bestanden.');
process.exit(fails ? 1 : 0);
