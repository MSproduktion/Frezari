// Leerfahrten beim Adaptiv: Verbindungen fahren nur dort mit Schnittvorschub, wo sie Material streifen; hauchdünne Reste
// bremsen beim Schruppen nicht; ein Leerdurchgang (kein Abtrag, aber Kontakt mit der Fläche) bleibt langsam.
import { Grid, rasterizeMesh } from '../src/core/grid.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { defaultOp, computeOperation, grazeRuns } from '../src/core/ops.js';
import { initialStock, limitLoad3, StockSim } from '../src/core/stocksim.js';
import { demoPart } from '../src/core/testparts.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };

// 1) Stücke einer streifenden Verbindung
{
  const hit = new Uint8Array(100); hit[50] = 1;   // 50 mm lang, 0,5 mm je Teilstrecke
  const r = grazeRuns(hit, 0.5);
  ok(r.length === 3 && !r[0][2] && r[1][2] && !r[2][2], 'Verbindung: nur das Stück in der Mitte ist langsam');
  ok(r[1][0] === 48 && r[1][1] === 53, `Verbindung: 1 mm Abstand vor und nach der Berührung (${r[1][0]}–${r[1][1]})`);
  const h2 = new Uint8Array(40); h2[10] = 1; h2[16] = 1;
  ok(grazeRuns(h2, 0.5).filter(x => x[2]).length === 1, 'Verbindung: kurze freie Lücke wird nicht einzeln schnell');
  ok(grazeRuns(new Uint8Array(20), 0.5).length === 1 && !grazeRuns(new Uint8Array(20), 0.5)[0][2], 'Verbindung: ganz frei bleibt frei');
}

// 2) Fräsbahn durch die Mitte: links und rechts dickes Material, dazwischen je Fall ein anderer Rest
const tool = Object.assign(defaultTool('flat', 3.175), { fluteLength: 12 }), prof = toolProfile(tool);
const grid = Grid.around(0, 0, 60, 40, 0.1, 2), yc = 20, F = 1000, AIR = 4000, Q = 400;
const moves = (() => { const a = [MOVE.RAPID, 0, yc, 0, 0]; for (let x = 1; x <= 60; x++) a.push(MOVE.CUT, x, yc, 0, F); return Float64Array.from(a); })();
function stock(low, fill) {
  const S = new Float32Array(grid.n).fill(low);
  for (let j = 0; j < grid.ny; j++) for (let i = 0; i < grid.nx; i++) {
    const x = grid.x0 + (i + 0.5) * grid.h, y = grid.y0 + (j + 0.5) * grid.h;
    if ((x < 5 || x > 55) && Math.abs(y - yc) < 0.6 * prof.R) S[j * grid.nx + i] = 1;
    else if (x >= 5 && x <= 55) fill(j * grid.nx + i, y, S);
  }
  return S;
}
const midF = (o) => { const r = limitLoad3(grid, o.S, moves, prof, Q, { airF: AIR, ...o.opt }); const m = r.moves; let lo = Infinity, hi = 0, px = 0; for (let k = 0; k < m.length; k += STRIDE) { const x = m[k + 1]; if (m[k] === MOVE.CUT && x > 15 && px < 45) { lo = Math.min(lo, m[k + 4]); hi = Math.max(hi, m[k + 4]); } px = x; } let end = 0; for (let k = 0; k < m.length; k += STRIDE) if (m[k] === MOVE.CUT && m[k + 1] <= 3) end = Math.max(end, m[k + 4]); return { lo, hi, end }; };
const edge = (y) => Math.abs(y - yc - prof.R + 0.05) <= 0.05;   // Zellreihe am Rand des Fräserkreises
{
  const sliver = () => stock(-5, (k, y, S) => { S[k] = edge(y) ? 0.1 : -5; });
  const a = midF({ S: sliver(), opt: { airSliver: 0.2 } });
  ok(a.lo >= AIR * 0.99, `Hauchdünner Rest beim Schruppen: schnell (F${Math.round(a.lo)})`);
  ok(a.end <= F, `Dickes Material am Anfang bleibt bei höchstens F${F} (F${Math.round(a.end)})`);
  const b = midF({ S: sliver(), opt: {} });
  ok(b.hi <= F, `Ohne die Regel: Rest bleibt beim Schnittvorschub (F${Math.round(b.hi)})`);
  const thick = midF({ S: stock(-5, (k, y, S) => { S[k] = Math.abs(y - yc) < 0.6 * prof.R ? 0.3 : -5; }), opt: { airSliver: 0.2 } });
  ok(thick.hi <= F, `Echter Schnitt wird nicht schneller (F${Math.round(thick.hi)})`);
  const wall = () => stock(-5, (k, y, S) => { if (y > yc + prof.R + 0.03) S[k] = 3; });
  const spring = midF({ S: wall(), opt: { airContact: 0.3 } });
  ok(spring.hi <= F, `Leerdurchgang an der Wand: bleibt langsam (F${Math.round(spring.hi)})`);
  const floor = midF({ S: stock(0, () => {}), opt: { airContact: 0.3 } });
  ok(floor.hi <= F, `Leerdurchgang auf dem Boden: bleibt langsam (F${Math.round(floor.hi)})`);
  const air = midF({ S: stock(-5, () => {}), opt: { airContact: 0.3 } });
  ok(air.lo >= AIR * 0.99, `Wirklich frei mit Kontaktprüfung: schnell (F${Math.round(air.lo)})`);
}

// 3) Ganzes Adaptiv mit Leerdurchgang: im Schlichten fährt nichts mit Kontakt schneller als der Schlichtvorschub
{
  const pos = demoPart(), st = { type: 'box', xmin: -3, ymin: -3, zmin: 0, xmax: 53, ymax: 33, zmax: 21 };
  const g = Grid.around(st.xmin, st.ymin, st.xmax, st.ymax, 0.1, 8), { center: Hc, cons: Hk } = rasterizeMesh(pos, g), S0 = initialStock(g, st);
  const ctx = { grid: g, Hc, Hk, meshPos: pos, stock: st, modelBox: { xmin: 0, ymin: 0, zmin: 0, xmax: 50, ymax: 30, zmax: 20 }, machine: { rapidFeed: 3000 } };
  const op = Object.assign(defaultOp('adaptive', tool, 'alu'), { stepdown: 4, stockRadial: 0.2, finish: true, finishSpring: true, finishFeed: 500, linkFeed: 4000 });
  const r = await computeOperation(ctx, op, tool, S0.slice(), { finishTool: tool, load: { stock: S0.slice(), material: 'alu' } });
  const m = r.moves, ff = r.info.finishFrom, S = S0.slice(), sim = new StockSim(g, S, prof);
  sim.run(m, [m[1], m[2], m[3]]);
  let n = 0, fast = 0;
  for (let k = ff; k < m.length / STRIDE; k++) {
    const o = k * STRIDE; if (m[o] !== MOVE.CUT) continue;
    n++;
    if (m[o + 4] <= 500 * 1.05) continue;
    const i = Math.floor((m[o + 1] - g.x0) / g.h), j = Math.floor((m[o + 2] - g.y0) / g.h), rc = Math.ceil(prof.R / g.h); let touch = false;
    for (let b = Math.max(0, j - rc); b <= Math.min(g.ny - 1, j + rc) && !touch; b++) for (let a = Math.max(0, i - rc); a <= Math.min(g.nx - 1, i + rc); a++) if (Math.hypot(a - i, b - j) <= rc - 1 && S[b * g.nx + a] > m[o + 3] + 0.05) { touch = true; break; }
    if (touch) fast++;
  }
  ok(n > 0 && fast === 0, `Adaptiv mit Leerdurchgang: ${n} Schlicht-Schnitte, davon ${fast} mit Kontakt zu schnell`);
}
console.log(fails ? `\n${fails} FEHLER` : '\nLeerfahrt-Test bestanden.');
process.exit(fails ? 1 : 0);
