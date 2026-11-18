// Glatte Bahnen und Flächen statt Rasterstufen: Bogen-Zerlegung (arcPath), Wasserlinie und Kontur exakt an der Wand
// (kein Zickzack, nie im Modell), Adaptiv mit Kreisbögen im G-Code, Wände der Negativ-Aufnahme rund.
import { Grid, rasterizeMesh } from '../src/core/grid.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock } from '../src/core/stocksim.js';
import { demoPart } from '../src/core/testparts.js';
import { meshBounds } from '../src/core/importers.js';
import { STRIDE, MOVE, arcPath } from '../src/core/toolpath.js';
import { MeshQuery } from '../src/core/finish.js';
import { buildNest } from '../src/core/nest.js';
import { runPost } from '../src/core/post.js';
import { BUILTIN_POSTS } from '../src/core/posts.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };

// 1. arcPath: verrauschter Bogen -> Kreisbögen in der Toleranz, gleichmäßige Knicke
{
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
  const p = []; for (let k = 0; k <= 40; k++) { const a = k * 0.12; p.push(5 * Math.cos(a) + 0.01 * rnd(), 5 * Math.sin(a) + 0.01 * rnd()); }
  const out = arcPath(Float64Array.from(p), 0.01, 0.0015);
  let worst = 0;
  for (let k = 0; k < p.length; k += 2) {
    let best = Infinity;
    for (let q = 2; q < out.length; q += 2) { const ax = out[q - 2], ay = out[q - 1], vx = out[q] - ax, vy = out[q + 1] - ay, L2 = vx * vx + vy * vy; let t = L2 ? ((p[k] - ax) * vx + (p[k + 1] - ay) * vy) / L2 : 0; t = Math.max(0, Math.min(1, t)); best = Math.min(best, Math.hypot(p[k] - ax - t * vx, p[k + 1] - ay - t * vy)); }
    worst = Math.max(worst, best);
  }
  let rad = 0, n = 0; for (let q = 0; q < out.length; q += 2) { rad = Math.max(rad, Math.abs(Math.hypot(out[q], out[q + 1]) - 5)); n++; }
  ok(worst <= 0.0101 && out[0] === p[0] && out[out.length - 1] === p[p.length - 1], `arcPath: alle Punkte höchstens 0,01 mm von der Bahn (${worst.toFixed(4)}), Anfang und Ende bleiben`);
  ok(rad < 0.02, `arcPath: Bahn liegt auf dem Kreis (Abweichung ${rad.toFixed(4)} mm, ${n} Punkte)`);
}

// 2. Bearbeitungen am Prüfteil
const pos = demoPart(), mb = meshBounds(pos);
const stock = { type: 'box', xmin: -3, ymin: -3, zmin: 0, xmax: mb.xmax + 3, ymax: mb.ymax + 3, zmax: mb.zmax + 1 };
const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, 0.1, 8);
const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: mb, machine: { rapidFeed: 3000 } };
function kinks(m) {
  const n = m.length / STRIDE, turn = []; let alt = 0, same = 0, ps = 0;
  for (let i = 2; i < n; i++) {
    const o = i * STRIDE, q = o - STRIDE, qq = q - STRIDE;
    if (m[o] !== MOVE.CUT || m[q] !== MOVE.CUT || Math.abs(m[o + 3] - m[q + 3]) > 1e-4 || Math.abs(m[q + 3] - m[qq + 3]) > 1e-4) { ps = 0; continue; }
    if (Math.hypot(m[q + 1] - m[qq + 1], m[q + 2] - m[qq + 2]) < 1e-6 || Math.hypot(m[o + 1] - m[q + 1], m[o + 2] - m[q + 2]) < 1e-6) continue;
    let a = Math.atan2(m[o + 2] - m[q + 2], m[o + 1] - m[q + 1]) - Math.atan2(m[q + 2] - m[qq + 2], m[q + 1] - m[qq + 1]); a = Math.atan2(Math.sin(a), Math.cos(a));
    turn.push(Math.abs(a) * 180 / Math.PI);
    // sichtbares Zickzack: Richtungswechsel bei Knicken über 3° (Rasterstufen springen um 45°)
    if (Math.abs(a) > 3 * Math.PI / 180) { const sg = Math.sign(a); if (ps) { if (sg === ps) same++; else alt++; } ps = sg; }
  }
  turn.sort((a, b) => a - b);
  // Anteil der Bahnpunkte mit sichtbarem Hin und Her (Rasterstufen: fast jeder zweite Punkt)
  return { p90: turn[Math.floor(0.9 * (turn.length - 1))] || 0, zig: turn.length ? alt / turn.length : 0 };
}
function gouges(m, prof) {
  const mq = new MeshQuery(pos, Object.assign({}, prof, { R: prof.R - 0.002 }));
  let c = 0;
  for (let i = 1; i < m.length / STRIDE; i++) {
    const o = i * STRIDE; if (m[o] === MOVE.RAPID) continue;
    const ax = m[o - STRIDE + 1], ay = m[o - STRIDE + 2], az = m[o - STRIDE + 3], bx = m[o + 1], by = m[o + 2], bz = m[o + 3];
    const s = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.1));
    for (let q = 1; q <= s; q++) { const t = q / s; if (mq.drop(ax + (bx - ax) * t, ay + (by - ay) * t) > az + (bz - az) * t + 0.001) c++; }
  }
  return c;
}
const T6 = Object.assign(defaultTool('flat', 6), { fluteLength: 18 }), B6 = Object.assign(defaultTool('ball', 6), { fluteLength: 18 });
for (const [name, type, tool] of [['Wasserlinie (Kugel Ø6)', 'waterline', B6], ['Kontur (Schaft Ø6)', 'profile', T6]]) {
  const o = defaultOp(type, tool, 'alu');
  const r = await computeOperation(ctx, o, tool, initialStock(grid, stock));
  const k = kinks(r.moves), gz = gouges(r.moves, toolProfile(tool));
  ok(k.zig < 0.03 && k.p90 < 5, `${name}: glatt (Knick p90 ${k.p90.toFixed(1)}°, Zickzack an ${(100 * k.zig).toFixed(1)} % der Punkte; vorher Rasterstufen: Knicke 45°, Zickzack an 24–70 % der Punkte)`);
  ok(gz === 0, `${name}: nie im Modell (exakt geprüft, ${gz} Punkte)`);
}
{
  const o = defaultOp('adaptive', T6, 'alu');
  const r = await computeOperation(ctx, o, T6, initialStock(grid, stock));
  const nc = runPost(BUILTIN_POSTS.find(p => p.id === 'carvera-air'), { name: 'x', origin: [0, 0, 0], stockHeight: 16, zRef: 'Test', ops: [{ name: 'A', tool: T6, moves: r.moves, rpm: 10000, coolant: 'off' }] }, {});
  const code = typeof nc === 'string' ? nc : nc.code || nc.text || nc.nc || '';
  let arcs = 0, g1 = 0; for (const l of code.split('\n')) { if (/G0?[23]\b/.test(l)) arcs++; else if (/G0?1\b/.test(l)) g1++; }
  ok(arcs > 0.25 * (arcs + g1), `Adaptiv: viele Kreisbögen im G-Code (${arcs} G2/G3 von ${arcs + g1} Schnittzeilen)`);
}

// 3. Negativ-Aufnahme: runde Wand bleibt rund (keine Rasterstufen)
{
  const cyl = []; const N = 128, r0 = 10;
  for (let k = 0; k < N; k++) {
    const a0 = k / N * 2 * Math.PI, a1 = (k + 1) / N * 2 * Math.PI, c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
    cyl.push(0, 0, 10, r0 * c0, r0 * s0, 10, r0 * c1, r0 * s1, 10, 0, 0, 0, r0 * c1, r0 * s1, 0, r0 * c0, r0 * s0, 0);
    cyl.push(r0 * c0, r0 * s0, 0, r0 * c1, r0 * s1, 0, r0 * c1, r0 * s1, 10, r0 * c0, r0 * s0, 0, r0 * c1, r0 * s1, 10, r0 * c0, r0 * s0, 10);
  }
  const res = buildNest(new Float32Array(cyl), { depth: 5, gap: 0.05, reliefs: false, fillHoles: false }, 0);
  const p = res.pos, xy = [];
  for (let t = 0; t < p.length; t += 9) {
    const z = [p[t + 2], p[t + 5], p[t + 8]]; if (Math.max(...z) - Math.min(...z) < 1) continue;
    for (let v = 0; v < 3; v++) if (Math.hypot(p[t + 3 * v], p[t + 3 * v + 1]) < 12) xy.push([p[t + 3 * v], p[t + 3 * v + 1]]);
  }
  // Mittelpunkt der Wand (die Tasche sitzt mittig in ihrem Rasterfenster, nicht genau auf 0/0)
  const cx = xy.reduce((a, q) => a + q[0], 0) / xy.length, cy = xy.reduce((a, q) => a + q[1], 0) / xy.length;
  const rs = xy.map(q => Math.hypot(q[0] - cx, q[1] - cy));
  const mean = rs.reduce((a, b) => a + b, 0) / rs.length, rms = Math.sqrt(rs.reduce((a, b) => a + (b - mean) ** 2, 0) / rs.length);
  const rmin = Math.min(...rs);
  ok(rms < 0.016, `Aufnahme: Wand rund (Radius ${mean.toFixed(3)} mm, Streuung ±${rms.toFixed(4)} mm; Raster ${res.info.h} mm; vorher ±0,020)`);
  ok(rmin >= r0 + 0.05 - 0.005, `Aufnahme: Tasche nirgends enger als Teil + Spiel (kleinster Radius ${rmin.toFixed(4)} mm, nötig ${(r0 + 0.05).toFixed(3)})`);
}
console.log(fails ? `${fails} FEHLER` : 'Glätte-Test bestanden.');
process.exit(fails ? 1 : 0);
