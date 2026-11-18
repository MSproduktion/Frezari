// Parallel-Schlichten „Bereich für Bereich“ (13.11.2026, Zündkerzen-Kopf): Halbkugel-Tasche mit Bohrung in der Mitte
// teilt die Linien in zwei Hälften. Jedes Bahnstück darf erst gefräst werden, wenn ein Stück der Nachbarlinie daneben
// schon gefräst ist – sonst greift der Fräser in voller Breite ins Geschruppte (dünner Fräser bricht). Erlaubt ist nur
// der allererste Start. Prüfung wie an der gespeicherten Bahn des Nutzers (dort 16 Starts ohne Nachbar).
import { Grid, rasterizeMesh, NEG } from '../src/core/grid.js';
import { defaultTool } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
// Klotz 30 × 30 × 20, Kugelkalotte (R 12, 6 tief) in der Mitte, Bohrung Ø6 durch – als Höhenfeld-Netz plus Wände
const Rs = 12, depth = 6, cx = 15, cy = 15, zc = 20 + Rs - depth, rHole = 2.5, rBowl = Math.sqrt(Rs * Rs - (Rs - depth) ** 2);
const f = (x, y) => { const r = Math.hypot(x - cx, y - cy); return r < rBowl ? zc - Math.sqrt(Rs * Rs - r * r) : 20; };
const tri = [], push = (a, b, c) => tri.push(...a, ...b, ...c);
const d = 0.25, N = Math.round(30 / d);
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const x0 = i * d, x1 = x0 + d, y0 = j * d, y1 = y0 + d;
  if (Math.hypot(x0 + d / 2 - cx, y0 + d / 2 - cy) < rHole) {
    // Bohrungswand: Zellkanten, die an die Bohrung grenzen, senkrecht bis zum Boden
    for (const [ax, ay, bx, by] of [[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]]) {
      const mx = (ax + bx) / 2 + (ay === by ? 0 : (ax > cx ? d / 2 : -d / 2)), my = (ay + by) / 2 + (ax === bx ? 0 : (ay > cy ? d / 2 : -d / 2));
      if (Math.hypot(mx - cx, my - cy) >= rHole) { const za = f(ax, ay), zb = f(bx, by); push([ax, ay, 0], [bx, by, 0], [bx, by, zb]); push([ax, ay, 0], [bx, by, zb], [ax, ay, za]); }
    }
    continue;
  }
  push([x0, y0, f(x0, y0)], [x1, y0, f(x1, y0)], [x1, y1, f(x1, y1)]); push([x0, y0, f(x0, y0)], [x1, y1, f(x1, y1)], [x0, y1, f(x0, y1)]);
}
// Außenwände und Boden
for (const [ax, ay, bx, by] of [[0, 0, 30, 0], [30, 0, 30, 30], [30, 30, 0, 30], [0, 30, 0, 0]]) { push([ax, ay, 0], [bx, by, 0], [bx, by, 20]); push([ax, ay, 0], [bx, by, 20], [ax, ay, 20]); }
// Boden je Zelle, unter der Bohrung keiner (durchgehend – dort endet die Bahn, kein Modell)
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x0 = i * d, x1 = x0 + d, y0 = j * d, y1 = y0 + d; if (Math.hypot(x0 + d / 2 - cx, y0 + d / 2 - cy) < rHole) continue; push([x0, y0, 0], [x1, y1, 0], [x1, y0, 0]); push([x0, y0, 0], [x0, y1, 0], [x1, y1, 0]); }
const pos = new Float32Array(tri);
const stock = { type: 'box', xmin: 0, ymin: 0, zmin: 0, xmax: 30, ymax: 30, zmax: 20 };
const grid = Grid.around(0, 0, 30, 30, 0.05, 4);
const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: { xmin: 0, ymin: 0, zmin: 0, xmax: 30, ymax: 30, zmax: 20 }, machine: { rapidFeed: 3000 } };
// Rohteil = grob geschruppt: Modell + 0,3 mm (wie nach Adaptiv mit Aufmaß)
const S0 = new Float32Array(grid.n); for (let k = 0; k < grid.n; k++) S0[k] = Hc[k] > NEG / 2 ? Math.min(20, Hc[k] + 0.3) : NEG;
const ball = Object.assign(defaultTool('ball', 3.175), { fluteLength: 8, shankDiameter: 3.175, stickout: 20 });   // wie beim Nutzer (T2)

// Läufe aus den Bewegungen (zusammenhängende Schnitte); Start ohne gefräste Nachbarbahn = kein früherer Lauf auf der
// Nachbarlinie (|Δx| ≤ 1,6 × Bahnabstand) mit überlappendem y-Bereich
function freshStarts(moves, stepover) {
  const runs = []; let cur = null;
  for (let i = 0; i < moves.length / STRIDE; i++) {
    const o = i * STRIDE, k = moves[o];
    if (k === MOVE.CUT) { if (!cur) cur = { xs: [], ys: [], i }; cur.xs.push(moves[o + 1]); cur.ys.push(moves[o + 2]); }
    else if (cur) { runs.push(cur); cur = null; }
  }
  if (cur) runs.push(cur);
  const ext = runs.map(r => ({ x: r.xs.reduce((a, b) => a + b, 0) / r.xs.length, y0: Math.min(...r.ys), y1: Math.max(...r.ys), i: r.i }));
  const fresh = [];
  for (let k = 0; k < ext.length; k++) {
    const a = ext[k]; let has = false;
    for (let j = 0; j < k && !has; j++) { const b = ext[j]; if (Math.abs(a.x - b.x) <= stepover * 1.6 && Math.abs(a.x - b.x) > stepover * 0.4 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > -stepover) has = true; }
    if (!has) fresh.push(a);
  }
  if (process.env.FW_DBG) { let t = ''; for (const e of ext) t += e.x.toFixed(1) + (e.y0 > cy - 0.5 ? '↑' : e.y1 < cy + 0.5 ? '↓' : '|') + ' '; console.log('   ' + t); }
  return { runs: ext.length, fresh };
}
// mehrere Varianten (Zickzack-Richtung an der Bohrung hängt von Bahnabstand und Rand ab): mit der alten Reihenfolge
// scheitern einige (Start auf der zweiten Hälfte neben der Bohrung), mit der neuen keine
for (const [order, stepover, rb] of [['region', 0.25, rBowl - 0.5], ['region', 0.3, rBowl - 0.5], ['region', 0.25, rBowl - 0.3], ['region', 0.2, rBowl - 0.7], ['region', 0.35, rBowl - 0.4], ['lines', 0.25, rBowl - 0.5]]) {
  const op = Object.assign(defaultOp('parallel', ball, 'alu'), { angle: 90, stepover, zigzag: true, parPattern: 'raster', cutOrder: order, onlyModel: true, restFromPrevious: false, bottomMode: 'stockTop', bottomDepth: 6.5,   // Unterkante wie beim Nutzer: Linien enden, wo die Kugel in die Bohrung sinkt
    boundary: { shapes: [{ type: 'circle', cx, cy, r: rb, mode: 'include' }], faces: [], containment: 'center', offset: 0, facesEx: [] } });
  const r = await computeOperation(ctx, op, ball, S0.slice());
  const { runs, fresh } = freshStarts(r.moves, stepover);
  const split = fresh.filter(a => Math.abs(a.x - cx) < rHole + 1);
  console.log(`  ${order} a${stepover} r${rb.toFixed(1)}: ${runs} Läufe, ${fresh.length} Start(s) ohne Nachbar: ${fresh.slice(0, 6).map(a => `x ${a.x.toFixed(1)} y ${a.y0.toFixed(1)}..${a.y1.toFixed(1)}`).join(' | ')}`);
  ok(runs > 40, `${order} a${stepover}: Linien durch die Bohrung geteilt (${runs} Läufe)`);
  ok(fresh.length <= 1 && split.length === 0, `${order} a${stepover}: nur der allererste Start ohne gefräste Nachbarbahn (${fresh.length}), keiner neben der Bohrung (${split.length})`);
}
console.log(fails ? `\n${fails} FEHLER` : '\nAlle Prüfungen bestanden.');
process.exit(fails ? 1 : 0);
