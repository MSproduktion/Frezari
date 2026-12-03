// Restmaterial nimmt nur den echten Rest (Nutzermeldung 02.12.2026: Rest im Rechteck um einen Schriftzug fuhr Hunderte
// leere Mini-Stücke mit Verbindungen, schlichtete schon fertige Wände noch einmal, rechnete ewig):
//  - Teil wie ein erhabener Schriftzug: Platte (Boden 4,2), Buchstabe „O“ mit 4 × 6 mm Innenraum, „L“ mit Innenecke, 7,8 hoch.
//  - Vorher Adaptiv Ø6 mit Aufmaß 0,1 und Schlichten nur Wände (Böden aus – wie beim Nutzer: 0,1 bleibt auf allen Böden).
//  - Rest Ø2 (Aufmaß 0,05, „Rest ignorieren unter“ 0,1) im Rechteck um das „O“ samt 3D-Modell-Umriss.
// Geprüft: Innenraum des „O“ geräumt (dort kam Ø6 nicht hin), nichts außerhalb des Rechtecks, nie ins Modell, kaum leere
// Stücke (Schruppen und Schlichten), Bodenaufmaß der vorigen Operation (0,1 < 0,05 + 0,1) nicht als Rest; derselbe Fräser
// wie vorher: Schruppen fast leer. Dazu die Innenecke des „L“ mit Rest im ganzen Teil.
import { Grid, rasterizeMesh } from '../src/core/grid.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock, StockSim } from '../src/core/stocksim.js';
import { silhouetteShapes } from '../src/core/region.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const box = (o, x0, y0, z0, x1, y1, z1) => { const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]; for (const t of [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]) for (const i of t) o.push(...v[i]); };
const FL = 4.2, TOPL = 7.8;
const p = [];
box(p, 0, 0, 0, 40, 30, FL);
// „O“: Ring außen 10…20 × 8…20, Innenraum 13…17 × 11…17
box(p, 10, 8, FL, 20, 11, TOPL); box(p, 10, 17, FL, 20, 20, TOPL); box(p, 10, 11, FL, 13, 17, TOPL); box(p, 17, 11, FL, 20, 17, TOPL);
// „L“: Innenecke bei (28, 8)
box(p, 25, 5, FL, 28, 25, TOPL); box(p, 25, 5, FL, 36, 8, TOPL);
const pos = new Float32Array(p);
const stock = { type: 'box', xmin: 0, ymin: 0, zmin: 0, xmax: 40, ymax: 30, zmax: 8 };
const grid = Grid.around(-2, -2, 42, 32, 0.05, 6);
const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
const ctx = () => ({ grid, Hc, Hk, meshPos: pos, stock, modelBox: { xmin: 0, ymin: 0, zmin: 0, xmax: 40, ymax: 30, zmax: TOPL }, machine: { rapidFeed: 3000 }, cache: new Map() });
const S0 = initialStock(grid, stock);
const T6 = Object.assign(defaultTool('flat', 6), { id: 't6', fluteLength: 12 }), T2 = Object.assign(defaultTool('flat', 2), { id: 't2', fluteLength: 8 });
const at = (S, x, y) => S[Math.floor(grid.gy(y)) * grid.nx + Math.floor(grid.gx(x))];

// Vorher: Adaptiv Ø6, Aufmaß 0,1, Schlichten nur Wände
const o1 = Object.assign(defaultOp('adaptive', T6, 'alu'), { stepdown: 2, optimalLoad: 1, stockRadial: 0.1, stockAxial: 0.1, finish: true, finishWalls: true, finishFloors: false });
const r1 = await computeOperation(ctx(), o1, T6, S0);
const S1 = r1.Sout;
ok(at(S1, 15, 14) > TOPL, `vorher: Innenraum des „O“ (4 mm breit) mit Ø6 nicht geräumt (Z ${at(S1, 15, 14).toFixed(2)})`);
{ let fl = 0, fi = 0; for (let k = 0; k < grid.n; k++) if (Hc[k] === Hk[k] && Math.abs(Hc[k] - FL) < 1e-3) { fl++; if (Math.abs(S1[k] - FL - 0.1) < 0.02) fi++; }
  ok(fi > 0.2 * fl, `vorher: Böden mit 0,1 Aufmaß (${(100 * fi / fl).toFixed(0)} % der Bodenfläche)`); }

// Stücke einer Bahn (zwischen Eilgang/Verbindung) und was jedes abträgt
function pieces(mv, Sin, tool, from = 0, to = mv.length / STRIDE) {
  const S = Float32Array.from(Sin), sim = new StockSim(grid, S, toolProfile(tool)), { nx, h } = grid;
  const mg = tool.diameter / 2 + 0.2;
  const vol = (b) => { let v = 0; const i0 = Math.max(0, Math.floor((b[0] - mg - grid.x0) / h)), i1 = Math.min(nx - 1, Math.ceil((b[2] + mg - grid.x0) / h)), j0 = Math.max(0, Math.floor((b[1] - mg - grid.y0) / h)), j1 = Math.min(grid.ny - 1, Math.ceil((b[3] + mg - grid.y0) / h)); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) v += Math.max(-50, S[j * nx + i]); return v * h * h; };
  const out = []; let cur = null, px = mv[1], py = mv[2], pz = mv[3];
  const close = () => { if (!cur) return; const v0 = vol(cur.b); for (const q of cur.mv) sim.segment(...q); cur.v = v0 - vol(cur.b); out.push(cur); cur = null; };
  for (let m = 0; m < mv.length / STRIDE; m++) {
    const o = m * STRIDE, k = mv[o], x = mv[o + 1], y = mv[o + 2], z = mv[o + 3];
    if (k >= 6) continue;
    const cutting = k === MOVE.CUT || k === MOVE.RAMP || k === MOVE.PLUNGE || k === MOVE.LEAD;
    if (m >= from && m < to && cutting) { if (!cur) cur = { mv: [], b: [x, y, x, y] }; cur.mv.push([px, py, pz, x, y, z, k]); cur.b = [Math.min(cur.b[0], x, px), Math.min(cur.b[1], y, py), Math.max(cur.b[2], x, px), Math.max(cur.b[3], y, py)]; }
    else { close(); sim.segment(px, py, pz, x, y, z, k); }
    px = x; py = y; pz = z;
  }
  close();
  return out;
}
const restOp = (tool, shapes, extra = {}) => Object.assign(defaultOp('rest', tool, 'alu'), { stepdown: 1, optimalLoad: 0.3, stockRadial: 0.05, stockAxial: 0.05, minThickness: 0.1, finish: true, finishWalls: true, finishFloors: true, finishStockRadial: 0, finishStockAxial: 0 }, extra, { boundary: { shapes, faces: [], facesEx: [], containment: 'inside', offset: 0 } });
const sil = silhouetteShapes(pos, 3).map(pts => ({ type: 'poly', mode: 'include', pts, silhouette: true }));
const RX0 = 9, RX1 = 21, RY0 = 7, RY1 = 21;

// 1. Rest Ø2 im Rechteck um das „O“ (mit Modell-Umriss)
{
  const op = restOp(T2, [...sil, { type: 'rect', mode: 'include', x0: RX0, y0: RY0, x1: RX1, y1: RY1 }]);
  const t0 = Date.now(); const r = await computeOperation(ctx(), op, T2, S1); const dt = (Date.now() - t0) / 1000;
  const S2 = r.Sout, mv = r.moves, N = mv.length / STRIDE, ff = r.info?.finishFrom >= 0 ? r.info.finishFrom : N;
  ok(at(S2, 15, 14) < FL + 0.15, `Rest Ø2: Innenraum des „O“ geräumt (Z ${at(S2, 15, 14).toFixed(2)}, vorher ${at(S1, 15, 14).toFixed(2)})`);
  let outside = 0; for (let m = 0; m < N; m++) { const o = m * STRIDE, k = mv[o]; if (k !== MOVE.CUT && k !== MOVE.RAMP && k !== MOVE.PLUNGE && k !== MOVE.LEAD) continue; if (mv[o + 1] < RX0 - 0.01 || mv[o + 1] > RX1 + 0.01 || mv[o + 2] < RY0 - 0.01 || mv[o + 2] > RY1 + 0.01) outside++; }
  ok(outside === 0, `Rest Ø2: keine Schnittbewegung außerhalb des Rechtecks (${outside})`);
  let cutOut = 0; for (let k = 0; k < grid.n; k++) { const x = grid.cx(k % grid.nx), y = grid.cy(Math.floor(k / grid.nx)); if ((x < RX0 - 1.1 || x > RX1 + 1.1 || y < RY0 - 1.1 || y > RY1 + 1.1) && S2[k] < S1[k] - 0.005) cutOut++; }
  ok(cutOut === 0, `Rest Ø2: außerhalb des Rechtecks nichts abgetragen (${cutOut} Zellen, L-Innenecke bleibt)`);
  let gouge = 0; for (let k = 0; k < grid.n; k++) if (Hc[k] === Hk[k] && S2[k] < Hc[k] - 0.01) gouge++;
  ok(gouge === 0, `Rest Ø2: nie ins Modell (${gouge} Zellen)`);
  const pr = pieces(mv, S1, T2, 0, ff), pf = pieces(mv, S1, T2, ff, N);
  const emptyR = pr.filter(q => q.v < 0.01).length, emptyF = pf.filter(q => q.v < 0.01).length;
  console.log(`  Rest Ø2: ${dt.toFixed(1)} s, ${N} Bewegungen, Schruppen ${pr.length} Stücke (${emptyR} leer), Schlichten ${pf.length} (${emptyF} leer), Laufzeit ${(r.stats?.timeMin || 0).toFixed(2)} min`);
  ok(emptyR <= Math.max(2, 0.1 * pr.length), `Rest Ø2: beim Schruppen kaum leere Stücke (${emptyR} von ${pr.length})`);
  ok(emptyF <= Math.max(3, 0.25 * pf.length), `Rest Ø2: beim Schlichten kaum leere Runden (${emptyF} von ${pf.length})`);
  // Boden neben dem „O“ (0,1 Aufmaß vom Adaptiv) nicht vom Schruppen angefasst: Schruppen darf dort höchstens die
  // Schlichtrunde machen – also nirgends auf dem Boden außerhalb des Innenraums tiefer als 4,2 + 0,05 vor dem Schlichten
  const Sr = Float32Array.from(S1); { const sim = new StockSim(grid, Sr, toolProfile(T2)); let px = mv[1], py = mv[2], pz = mv[3]; for (let m = 0; m < ff; m++) { const o = m * STRIDE; if (mv[o] >= 6) continue; sim.segment(px, py, pz, mv[o + 1], mv[o + 2], mv[o + 3], mv[o]); px = mv[o + 1]; py = mv[o + 2]; pz = mv[o + 3]; } }
  let film = 0; for (let k = 0; k < grid.n; k++) { const x = grid.cx(k % grid.nx), y = grid.cy(Math.floor(k / grid.nx)); const inO = x > 12.9 && x < 17.1 && y > 10.9 && y < 17.1; if (!inO && Hc[k] === Hk[k] && Math.abs(Hc[k] - FL) < 1e-3 && S1[k] - Hc[k] < 0.15 && Sr[k] < S1[k] - 0.02) film++; }
  ok(film * grid.h * grid.h < 2, `Rest Ø2: dünnes Bodenaufmaß der vorigen Operation (0,1) nicht ausgeschruppt (${(film * grid.h * grid.h).toFixed(1)} mm²)`);
  ok(dt < 60, `Rest Ø2: schnell gerechnet (${dt.toFixed(1)} s)`);
}
// 2. derselbe Fräser wie vorher (Ø6): nichts Echtes übrig – Schruppen (fast) leer
{
  const op = restOp(T6, [...sil, { type: 'rect', mode: 'include', x0: RX0, y0: RY0, x1: RX1, y1: RY1 }], { finish: false });
  const r = await computeOperation(ctx(), op, T6, S1);
  const pr = pieces(r.moves, S1, T6);
  const real = pr.filter(q => q.v >= 0.01).length;
  console.log(`  Rest Ø6 nach Ø6: ${pr.length} Stücke, ${real} tragen etwas ab`);
  ok(pr.length - real <= 2, `Rest mit demselben Fräser: keine leeren Stücke (${pr.length - real} von ${pr.length})`);
}
// 3. Rest Ø2 im ganzen Teil: Innenecke des „L“ nachgearbeitet (Ø6 lässt bis ~1 mm diagonal stehen, Ø2 kommt bis ~0,35)
{
  const op = restOp(T2, sil, { finish: false });
  const r = await computeOperation(ctx(), op, T2, S1);
  const c1 = at(S1, 28.7, 8.7), c2 = at(r.Sout, 28.7, 8.7);
  ok(c1 > FL + 0.3 && c2 < FL + 0.3, `Rest Ø2 ganzes Teil: Innenecke des „L“ nachgearbeitet (Z ${c1.toFixed(2)} → ${c2.toFixed(2)})`);
  let gouge = 0; for (let k = 0; k < grid.n; k++) if (Hc[k] === Hk[k] && r.Sout[k] < Hc[k] - 0.01) gouge++;
  ok(gouge === 0, `Rest Ø2 ganzes Teil: nie ins Modell (${gouge})`);
}
// 4. „Bohrungen ignorieren bis Ø8“ füllt den Innenraum des „O“ zu: bleibt stehen, Hinweis nennt den Grund
{
  const op = restOp(T2, [...sil, { type: 'rect', mode: 'include', x0: RX0, y0: RY0, x1: RX1, y1: RY1 }], { finish: false, ignoreHoles: true, holeDia: 8 });
  const r = await computeOperation(ctx(), op, T2, S1);
  const w = (r.warnings || []).find(x => String(x).includes('Bohrungen ignorieren bis Ø8'));
  ok(at(r.Sout, 15, 14) > TOPL - 0.1 && !!w, `Rest mit „Bohrungen ignorieren bis Ø8“: Innenraum bleibt, Hinweis nennt den Grund (${w ? String(w).slice(0, 70) + ' …' : 'kein Hinweis'})`);
}
// 5. Schlichten nur, wo Rest stand (Nutzermeldung 03.12.2026: das Schlichten der Rest-Operation zog über jeden Boden und
//    jede Oberseite im Bereich und nahm dort nur das dünne Aufmaß der vorigen Operation – 56 Schlichtstücke für 3 Stücke Rest)
{
  const op = restOp(T2, sil);
  const r = await computeOperation(ctx(), op, T2, S1);
  const S2 = r.Sout, mv = r.moves, N = mv.length / STRIDE, ff = r.info?.finishFrom >= 0 ? r.info.finishFrom : N;
  ok(at(S2, 15, 14) < FL + 0.02, `Rest Ø2 mit Schlichten: Boden im „O“ fertig (Z ${at(S2, 15, 14).toFixed(3)})`);
  ok(at(S2, 28.7, 8.7) < FL + 0.3, `Rest Ø2 mit Schlichten: Innenecke des „L“ nachgearbeitet (Z ${at(S2, 28.7, 8.7).toFixed(2)})`);
  const f1 = at(S1, 5, 25), f2 = at(S2, 5, 25), t1 = at(S1, 26.5, 20), t2 = at(S2, 26.5, 20);
  ok(Math.abs(f2 - f1) < 0.005 && Math.abs(t2 - t1) < 0.005, `Rest Ø2 mit Schlichten: Bodenaufmaß fern vom Rest bleibt (Boden ${f1.toFixed(2)} → ${f2.toFixed(2)}, Oberseite „L“ ${t1.toFixed(2)} → ${t2.toFixed(2)})`);
  let gouge = 0; for (let k = 0; k < grid.n; k++) if (Hc[k] === Hk[k] && S2[k] < Hc[k] - 0.01) gouge++;
  ok(gouge === 0, `Rest Ø2 mit Schlichten: nie ins Modell (${gouge})`);
  const pf = pieces(mv, S1, T2, ff, N);
  console.log(`  Rest Ø2 ganzes Teil mit Schlichten: ${pf.length} Schlichtstücke (${pf.filter(q => q.v < 0.01).length} leer)`);
  if (process.env.FW_DETAIL) for (const q of pf) console.log(`    ${q.v.toFixed(2)} mm³ z ${Math.min(...q.mv.map(m => m[5])).toFixed(2)} bei ${q.b.map(v => v.toFixed(1)).join(" ")}`);
  // links vom „O“ (x < 8) kam schon Ø6 überall hin: dort liegt nur Aufmaß, keine Schlichtbahn (vorher 6 Bodenringe)
  const far = pf.filter(q => q.b[0] < 8).length;
  ok(far === 0, `Rest Ø2 mit Schlichten: keine Schlichtbahn, wo nur Aufmaß liegt (${far} von ${pf.length} Stücken links vom „O“)`);
  // derselbe Fräser: kein Rest → auch kein Schlichten
  const o6 = restOp(T6, sil), r6 = await computeOperation(ctx(), o6, T6, S1);
  const n6 = pieces(r6.moves, S1, T6).length;
  ok(n6 <= 2, `Rest Ø6 nach Ø6 mit Schlichten: (fast) keine Bahn (${n6} Stücke)`);
}
// 6. Bereich für Bereich (Nutzerwunsch 03.12.2026: „wenn sie einen Bereich anfängt, den zu Ende machen und dann zum
//    nächsten“): Rest Ø2 im ganzen Teil steht im „O“, im Spalt zwischen „O“ und „L“ und in der Innenecke des „L“. Das
//    Schruppen bleibt in einem Bereich, bis er fertig ist – vorher sprang es auf jeder Ebene zwischen allen Stellen.
{
  const op = restOp(T2, sil, { finish: false });
  const r = await computeOperation(ctx(), op, T2, S1);
  const mv = r.moves, N = mv.length / STRIDE;
  const area = (x, y) => x > 12.5 && x < 17.5 && y > 10.5 && y < 17.5 ? 'O' : x > 19.5 && x < 25.5 ? 'Spalt' : x > 27.5 && y < 11 ? 'L' : null;
  const seq = []; for (let m = 0; m < N; m++) { const o = m * STRIDE, k = mv[o]; if (k !== MOVE.CUT && k !== MOVE.RAMP && k !== MOVE.PLUNGE) continue; const a = area(mv[o + 1], mv[o + 2]); if (a && seq[seq.length - 1] !== a) seq.push(a); }
  const used = new Set(seq).size;
  console.log(`  Bereiche: ${r.info?.islands || 1} Inseln, Reihenfolge ${seq.join(' → ')}`);
  ok((r.info?.islands || 0) >= 2 && used >= 2 && seq.length <= used + 1, `Rest Ø2 ganzes Teil: Bereich für Bereich geschruppt (${seq.length} Wechsel-Abschnitte für ${used} Stellen)`);
  ok(at(r.Sout, 15, 14) < FL + 0.3 && at(r.Sout, 28.7, 8.7) < FL + 0.3, `Rest Ø2 Bereich für Bereich: „O“ und Ecke des „L“ trotzdem geräumt (Z ${at(r.Sout, 15, 14).toFixed(2)}, ${at(r.Sout, 28.7, 8.7).toFixed(2)})`);
  let gouge = 0; for (let k = 0; k < grid.n; k++) if (Hc[k] === Hk[k] && r.Sout[k] < Hc[k] - 0.01) gouge++;
  ok(gouge === 0, `Rest Ø2 Bereich für Bereich: nie ins Modell (${gouge})`);
}
// 7. Bereich für Bereich mit „Bohrungen ignorieren bis Ø8“ und Schlichten: Der zugefüllte Innenraum des „O“ wurde nie
//    geschruppt – das Schlichten darf dort nicht hinein (Durchsicht 03.12.2026: Schlichtgang mit „rough: false“ sah die
//    Bohrung offen)
{
  const op = restOp(T2, sil, { ignoreHoles: true, holeDia: 8 });
  const r = await computeOperation(ctx(), op, T2, S1);
  ok((r.info?.islands || 0) >= 2, `Bohrungen ignorieren + Schlichten: Bereich für Bereich (${r.info?.islands || 1} Inseln)`);
  ok(at(r.Sout, 15, 14) > TOPL - 0.1, `Bohrungen ignorieren + Schlichten: Innenraum des „O“ unberührt (Z ${at(r.Sout, 15, 14).toFixed(2)})`);
  ok(at(r.Sout, 28.7, 8.7) < FL + 0.3, `Bohrungen ignorieren + Schlichten: Ecke des „L“ geräumt (Z ${at(r.Sout, 28.7, 8.7).toFixed(2)})`);
}
// 8. Bereich mit Abstand nach innen (−1 mm): Der Ausschnitt einer Insel endet vor der Rechteckkante – die Grenze muss
//    trotzdem gelten (Durchsicht 03.12.2026: im Ausschnitt fehlte die Kante, Fräser schnitt in den Abstand)
{
  const BX0 = 19, BX1 = 33, BY0 = 3, BY1 = 27;
  const op = restOp(T2, [...sil, { type: 'rect', mode: 'include', x0: BX0, y0: BY0, x1: BX1, y1: BY1 }], { finish: false });
  op.boundary.offset = -1;
  const r = await computeOperation(ctx(), op, T2, S1);
  let strip = 0; for (let k = 0; k < grid.n; k++) { const x = grid.cx(k % grid.nx), y = grid.cy(Math.floor(k / grid.nx)); const inR = x > BX0 && x < BX1 && y > BY0 && y < BY1, edge = Math.min(x - BX0, BX1 - x, y - BY0, BY1 - y); if ((!inR || edge < 0.95) && r.Sout[k] < S1[k] - 0.005) strip++; }
  ok((r.info?.islands || 0) >= 2, `Abstand −1 mm: Bereich für Bereich (${r.info?.islands || 1} Inseln)`);
  ok(strip === 0, `Abstand −1 mm: im Streifen an der Kante nichts abgetragen (${strip} Zellen)`);
  ok(at(r.Sout, 28.7, 8.7) < FL + 0.3, `Abstand −1 mm: Ecke des „L“ geräumt (Z ${at(r.Sout, 28.7, 8.7).toFixed(2)})`);
}
console.log(fails ? `\n${fails} FEHLER` : '\nRest-Test bestanden.');
process.exit(fails ? 1 : 0);
