// Fase an schrägen und gekrümmten Kanten: Keil mit schräger Oberseite (Kanten steigen/fallen) und schräg abgeschnittener
// Zylinder (elliptische Kante, Z ändert sich ringsum). Prüft: Kanten gefunden, Fase da, unabhängige Grenze für den Abtrag
// (nie tiefer als die Fase an der Kante, weiter weg gar nichts), Oberseite in der Mitte unberührt, G-Code.
import { Grid, rasterizeMesh, NEG } from '../src/core/grid.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { StockSim } from '../src/core/stocksim.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';
import { runPost } from '../src/core/post.js';
import { carveraAir } from '../src/core/posts.js';
import { parseGcode } from '../src/core/gcode.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const o = [];
const tri = (a, b, c) => o.push(...a, ...b, ...c);
const quad = (a, b, c, d) => { tri(a, b, c); tri(a, c, d); };
// Keil x 0..30, y 0..20, Oberseite z = 8 + 0,2·x (außen gewickelt)
const zt = (x) => 8 + 0.2 * x;
{
  const p = (x, y, z) => [x, y, z];
  const b = [p(0, 0, 0), p(30, 0, 0), p(30, 20, 0), p(0, 20, 0)], t = [p(0, 0, zt(0)), p(30, 0, zt(30)), p(30, 20, zt(30)), p(0, 20, zt(0))];
  quad(b[0], b[3], b[2], b[1]); quad(t[0], t[1], t[2], t[3]);
  quad(b[0], b[1], t[1], t[0]); quad(b[1], b[2], t[2], t[1]); quad(b[2], b[3], t[3], t[2]); quad(b[3], b[0], t[0], t[3]);
}
// Zylinder r 6 um (50|10), oben schräg abgeschnitten: z = 10 + 0,25·(x − 50)
const zc = (x) => 10 + 0.25 * (x - 50);
{
  const N = 96, C = [50, 10], top = [], bot = [];
  for (let k = 0; k < N; k++) { const a = k / N * 2 * Math.PI, x = C[0] + 6 * Math.cos(a), y = C[1] + 6 * Math.sin(a); top.push([x, y, zc(x)]); bot.push([x, y, 0]); }
  for (let k = 0; k < N; k++) { const j = (k + 1) % N; tri([C[0], C[1], zc(C[0])], top[k], top[j]); tri([C[0], C[1], 0], bot[j], bot[k]); quad(bot[k], bot[j], top[j], top[k]); }
}
const pos = new Float32Array(o);
const stock = { type: 'box', xmin: -2, ymin: -2, zmin: 0, xmax: 58, ymax: 22, zmax: 15 };
const grid = Grid.around(-2, -2, 58, 22, 0.04, 6);
const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: { xmin: 0, ymin: 0, zmin: 0, xmax: 56, ymax: 20, zmax: 14 }, machine: { rapidFeed: 3000 } };
const Sfin = new Float32Array(grid.n); for (let k = 0; k < grid.n; k++) Sfin[k] = Hc[k] > NEG / 2 ? Hc[k] : NEG;
const cell = (x, y) => Math.floor((y - grid.y0) / grid.h) * grid.nx + Math.floor((x - grid.x0) / grid.h);
// unabhängige Kantenlinien (für die Grenze): Keil-Oberkanten und Ellipse
const edges = [];
const line = (a, b, n = 60) => { for (let k = 0; k < n; k++) edges.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n, a[2] + (b[2] - a[2]) * k / n]); };
line([0, 0, zt(0)], [30, 0, zt(30)], 600); line([30, 0, zt(30)], [30, 20, zt(30)], 400); line([30, 20, zt(30)], [0, 20, zt(0)], 600); line([0, 20, zt(0)], [0, 0, zt(0)], 400);
for (let k = 0; k < 1200; k++) { const a = k / 1200 * 2 * Math.PI, x = 50 + 6 * Math.cos(a); edges.push([x, 10 + 6 * Math.sin(a), zc(x)]); }
const dEdge = (x, y, z) => { let m = Infinity; for (const e of edges) { const d = Math.hypot(x - e[0], y - e[1], z - e[2]); if (d < m) m = d; } return m; };

async function run(tool, tweak = {}) {
  const op = Object.assign(defaultOp('chamfer', tool, 'alu'), tweak);
  const r = await computeOperation(ctx, op, tool, Sfin.slice());
  const S = Sfin.slice(), sim = new StockSim(grid, S, toolProfile(tool));
  if (r.moves.length) sim.run(r.moves, [r.moves[1], r.moves[2], r.moves[3]]);
  return { r, S, op, events: sim.events };
}
// Grenze: an einer Kante höchstens c tief (plus Spitzenabstand-Rand und Raster), mit dem Abstand schnell weniger
function bound(S, c) {
  let bad = 0, mx = 0, at = null;
  for (let k = 0; k < grid.n; k += 1) {
    if (Hc[k] <= NEG / 2) continue;
    const rem = Hc[k] - S[k]; if (rem < 0.02) continue;
    const x = grid.cx(k % grid.nx), y = grid.cy((k / grid.nx) | 0), d = dEdge(x, y, Hc[k]);
    const allow = Math.max(0, c + 0.06 - 0.8 * d);
    if (rem > allow + 0.03) { bad++; if (rem - allow > mx) { mx = rem - allow; at = [x.toFixed(2), y.toFixed(2), Hc[k].toFixed(2), d.toFixed(2)]; } }
  }
  return { bad, mx, at };
}
const cham = Object.assign(defaultTool('chamfer', 6), { angle: 90, tipDiameter: 0.5, fluteLength: 6, shankDiameter: 6 });
{
  const { r, S, events } = await run(cham, { chamferDepth: 0.5 });
  const I = r.info;
  console.log(`  Kanten ${I.edges} (schräg/gekrümmt ${I.edges3 || 0}), Schnitt ${(I.cutLen / 1000).toFixed(2)} m, gestoppt ${I.stops}×, ${r.calcMs} ms, ${r.warnings.join(' | ') || '-'}`);
  ok((I.edges3 || 0) >= 2, `schräge und gekrümmte Kanten gefunden (${I.edges3 || 0})`);
  // Keil vorne (y = 0, Kante steigt mit x): Fase an mehreren Stellen ~0,5 tief direkt an der Wand
  let depthErr = 0;
  for (const x of [5, 15, 25]) { const k = cell(x, 0.02), rem = Hc[k] - S[k]; depthErr = Math.max(depthErr, Math.abs(rem - 0.48)); }
  ok(depthErr < 0.08, `Keil vorne: Fase ≈ 0,5 entlang der steigenden Kante (Abweichung ${depthErr.toFixed(3)})`);
  // Keil links (x = 0) und rechts (x = 30): Oberseite schräg zur Kante – Fase vorhanden
  ok(Hc[cell(0.1, 10)] - S[cell(0.1, 10)] > 0.2 && Hc[cell(29.9, 10)] - S[cell(29.9, 10)] > 0.2, 'Keil links und rechts gefast (Oberseite schräg zur Kante)');
  // Zylinder ringsum
  let miss = 0;
  for (let k = 0; k < 16; k++) { const a = k / 16 * 2 * Math.PI, x = 50 + 5.85 * Math.cos(a), y = 10 + 5.85 * Math.sin(a); if (!(Hc[cell(x, y)] - S[cell(x, y)] > 0.08)) miss++; }
  ok(miss <= 1, `schräg abgeschnittener Zylinder: Fase ringsum (${16 - miss}/16 Stellen)`);
  ok(Math.abs(Hc[cell(15, 10)] - S[cell(15, 10)]) < 0.01 && Math.abs(Hc[cell(50, 10)] - S[cell(50, 10)]) < 0.01, 'Oberseiten in der Mitte unberührt');
  const bd = bound(S, 0.5);
  ok(bd.bad === 0, `nie mehr als die Fase abgetragen (${bd.bad} Zellen, max ${bd.mx.toFixed(3)} bei ${bd.at})`);
  ok(!events.some(e => e.type === 'eilgang'), 'kein Eilgang im Material');
  // G-Code zurücklesen und nachsimulieren
  const origin = [stock.xmin, stock.ymin, stock.zmax];
  const post = runPost(carveraAir, { name: 'Fase3D', origin, stockHeight: 15, zRef: 'Stock Top', ops: [{ name: 'Fase', tool: cham, moves: r.moves, rpm: 10000, coolant: 'off' }] }, {});
  const pg = parseGcode(post.text, { safeZ: 30 }), Sg = Sfin.slice();
  for (const seg of pg.segments) { if (!seg.tool) continue; const mv = pg.moves.slice(seg.start * STRIDE, seg.end * STRIDE); for (let q = 0; q < mv.length; q += STRIDE) { mv[q + 1] += origin[0]; mv[q + 2] += origin[1]; mv[q + 3] += origin[2]; } new StockSim(grid, Sg, toolProfile(cham)).run(mv, [0, 0, 30]); }
  let diff = 0, dmax = 0; for (let k = 0; k < grid.n; k++) { const d = Math.abs(Sg[k] - S[k]); if (d > 0.01) diff++; if (d > dmax) dmax = d; }
  ok(pg.errors.length === 0 && dmax < 0.03, `G-Code gelesen, Nachsimulation = Bahnen (${diff} Zellen > 0,01 mm, höchstens ${dmax.toFixed(3)} mm – Bogentoleranz 0,005)`);
  let zs = new Set(); for (let q = 0; q < r.moves.length; q += STRIDE) if (r.moves[q] === MOVE.CUT) zs.add(r.moves[q + 3].toFixed(2));
  ok(zs.size > 20, `Fräserhöhe folgt der Kante (${zs.size} verschiedene Schnitthöhen)`);
}
// Kugelfräser: mehrere Bahnen auf den schrägen Kanten
{
  const ball = Object.assign(defaultTool('ball', 3.175), { fluteLength: 12, shankDiameter: 3.175 });
  const { r, S } = await run(ball, { chamferDepth: 0.8, chamferAngle: 45, angleFromTool: false, scallop: 0.03 });
  console.log(`  Kugel: ${r.info.passes} Bahnen, ${r.calcMs} ms, ${r.warnings.join(' | ') || '-'}`);
  ok(r.info.passes >= 2 && (r.info.edges3 || 0) >= 2, `Kugelfräser: ${r.info.passes} Bahnen je Kante`);
  const bd = bound(S, 0.8);
  ok(bd.bad === 0, `Kugel: nie mehr als die Fase abgetragen (${bd.bad} Zellen, max ${bd.mx.toFixed(3)} bei ${bd.at})`);
  ok(Hc[cell(15, 0.05)] - S[cell(15, 0.05)] > 0.4, 'Kugel: Keil vorne gefast');
}
// nur waagerechte Kanten: an diesem Teil keine Fase
{
  const { r } = await run(cham, { edgeKind: 'flat' });
  let cut = 0; for (let q = 0; q < r.moves.length; q += STRIDE) if (r.moves[q] === MOVE.CUT) cut++;
  ok(cut === 0, `„nur waagerechte Flächen“: keine Fase an schrägen Kanten (${cut} Schnitte)`);
}
console.log(fails ? `\n${fails} FEHLER` : '\nAlle Prüfungen bestanden.');
process.exit(fails ? 1 : 0);
