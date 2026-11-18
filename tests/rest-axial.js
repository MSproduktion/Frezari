// Restmaterial auch axial (Nutzerwunsch 05.11.2026): Was ein größerer Fräser unten stehen ließ – Bodenaufmaß und Stufen
// an Schrägen/Rundungen – nimmt die Restbearbeitung mit „Feine Zustellung“ ab (Zwischenebenen nur an den Stufen).
import { Grid, rasterizeMesh } from '../src/core/grid.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { defaultOp, computeOperation, adaptiveLevels, flatAfterNext } from '../src/core/ops.js';
import { initialStock, StockSim } from '../src/core/stocksim.js';
import { demoPart } from '../src/core/testparts.js';
import { meshBounds } from '../src/core/importers.js';
import { meshHits } from '../src/core/finish.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };

// Ebenen: Zwischenebenen alle 0,5 mm zwischen den Schichten, je nach der Schicht darunter von oben nach unten
{
  const L = flatAfterNext(adaptiveLevels(10, 0, 2, [], false, null, 0.5));
  const z = L.map(l => l.z);
  ok(JSON.stringify(z.slice(0, 5)) === '[8,9.5,9,8.5,6]', `Ebenen: 8, dann 9,5 / 9 / 8,5 (fein, von oben), dann 6 … (${z.slice(0, 6).join(', ')})`);
  ok(L.filter(l => l.fine).every(l => l.band && l.zNext < l.z), 'feine Ebenen räumen nur über der nächsten Schicht (band)');
  ok(adaptiveLevels(10, 0, 2, [], false, null, 0).length === 5, 'feine Zustellung 0: wie bisher');
}
const pos = demoPart();
const stock = { type: 'box', xmin: -2, ymin: -2, zmin: 0, xmax: 52, ymax: 32, zmax: 21 };
const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, 0.1, 6);
const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
const ctx = { grid, Hc, Hk, meshPos: pos, partPos: pos, stock, modelBox: meshBounds(pos), machine: { rapidFeed: 3000 } };
const S0 = initialStock(grid, stock);
const T6 = Object.assign(defaultTool('flat', 6), { id: 't6', number: 1, fluteLength: 20, shankDiameter: 6, stickout: 30 });
const T2 = Object.assign(defaultTool('flat', 2), { id: 't2', number: 2, fluteLength: 8, shankDiameter: 3.175, stickout: 20 });
const r1 = await computeOperation(ctx, Object.assign(defaultOp('adaptive', T6, 'alu'), { stepdown: 3, stockAxial: 0.3, stockRadial: 0.3, finish: false }), T6, S0.slice());
const S1 = S0.slice(); new StockSim(grid, S1, toolProfile(T6)).run(r1.moves, [r1.moves[1], r1.moves[2], r1.moves[3]]);
const rest = (S, f) => { let mx = 0, sum = 0, n = 0; for (let j = 0; j < grid.ny; j++) for (let i = 0; i < grid.nx; i++) { const x = grid.x0 + (i + 0.5) * grid.h, y = grid.y0 + (j + 0.5) * grid.h, k = j * grid.nx + i; if (!f(x, y)) continue; const d = S[k] - Hc[k]; mx = Math.max(mx, d); sum += d; n++; } return { mx, avg: sum / n }; };
const dome = (x, y) => Math.hypot(x - 40, y - 15) < 6.5, floor = (x, y) => x > 6 && x < 28 && y > 6 && y < 24 && Math.hypot(x - 17, y - 15) > 5.5;
const res = {};
for (const fine of [0, null]) {
  const op = defaultOp('rest', T2, 'alu'); if (fine !== null) op.fineStepdown = fine;
  const r = await computeOperation(Object.assign({}, ctx, { clCache: null }), op, T2, S1.slice());
  const S2 = S1.slice(); new StockSim(grid, S2, toolProfile(T2)).run(r.moves, [r.moves[1], r.moves[2], r.moves[3]]);
  // ins Modell? (Prüffräser 0,01 mm kleiner, exakt am Netz)
  const hit = meshHits(Object.assign({}, ctx, { mqCache: null }), toolProfile(Object.assign({}, T2, { diameter: T2.diameter - 0.02 })), 0, 0);
  let g = 0; const m = r.moves;
  for (let o = STRIDE; o < m.length; o += STRIDE) { if (m[o] === MOVE.RAPID && m[o + 3] > 21) continue; const n = Math.max(1, Math.ceil(Math.hypot(m[o + 1] - m[o - STRIDE + 1], m[o + 2] - m[o - STRIDE + 2]) / 0.1)); for (let s = 0; s <= n; s++) { const u = s / n; if (hit(m[o - STRIDE + 1] + (m[o + 1] - m[o - STRIDE + 1]) * u, m[o - STRIDE + 2] + (m[o + 2] - m[o - STRIDE + 2]) * u, m[o - STRIDE + 3] + (m[o + 3] - m[o - STRIDE + 3]) * u + 0.01)) { g++; break; } } }
  res[fine === 0 ? 'off' : 'on'] = { dome: rest(S2, dome), floor: rest(S2, floor), t: r.stats.timeMin, g, fine: op.fineStepdown };
}
const { off, on } = res;
console.log(`  Kuppel: vorher ${rest(S1, dome).mx.toFixed(2)} mm, Rest ohne feine Zustellung ${off.dome.mx.toFixed(2)} (Mittel ${off.dome.avg.toFixed(2)}), mit ${on.fine} mm: ${on.dome.mx.toFixed(2)} (Mittel ${on.dome.avg.toFixed(2)}); Zeit ${off.t.toFixed(1)} → ${on.t.toFixed(1)} min`);
ok(on.fine > 0, `Restmaterial: feine Zustellung standardmäßig an (${on.fine} mm)`);
ok(on.dome.avg < 0.8 * off.dome.avg && on.dome.mx < off.dome.mx - 0.3, 'Stufen an der Kuppel deutlich kleiner');
ok(on.floor.mx <= 0.2 + 0.02, `ebener Boden: bis aufs eigene Aufmaß abgetragen (${on.floor.mx.toFixed(2)} mm, vorher 0,3)`);
ok(on.g === 0 && off.g === 0, 'nicht ins Modell');
ok(on.t < off.t * 1.5, 'Laufzeit: höchstens 50 % mehr');

console.log(fails ? `${fails} FEHLER` : 'Rest-axial-Test bestanden.');
process.exit(fails ? 1 : 0);
