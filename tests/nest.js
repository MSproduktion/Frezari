// Negativ-Aufnahme: Tasche = gewendete obere „Tiefe“ des Modells + Spiel, Freistiche für den Fräser, Opferblock.
// Prüft: Teil passt hinein (jede Stelle tief genug), Fräser Ø3,175 kommt überall hin (mit Freistichen, ohne nicht),
// Blockmaße, Netz von oben dicht, und Adaptiv fräst die Aufnahme so, dass das Teil wirklich hineinpasst.
import { Grid, rasterizeMesh, NEG, diskMax, edt } from '../src/core/grid.js';
import { buildNest, nestDepth, nestTile, nestMesh } from '../src/core/nest.js';
import { computeCL } from '../src/core/clmap.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock, StockSim } from '../src/core/stocksim.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
function box(out, x0, y0, z0, x1, y1, z1) {
  const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  const f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  for (const t of f) for (const i of t) out.push(...v[i]);
}
// Teil: Platte 40 × 30 × 5, darauf L-Absatz (scharfe Ecken) bis 13
const o = []; box(o, 0, 0, 0, 40, 30, 5); box(o, 8, 8, 5, 30, 14, 13); box(o, 8, 14, 5, 14, 24, 13);
const part = new Float32Array(o);
const R = 3.175 / 2;
const cfg = { depth: 10, gap: 0.05, gapZ: 0, flip: 'x', reliefs: true, shape: 'box', size: 'auto', margin: 10, floor: 5 };
const t0 = Date.now();
const N = buildNest(part, cfg, R);
console.log(`  Aufnahme: ${N.block.sizeX} × ${N.block.sizeY} × ${N.block.sizeZ} mm, Tasche ${N.info.pocket.map(v => v.toFixed(2)).join(' × ')}, Tiefe ${N.info.maxDepth.toFixed(3)}, Freistiche ${N.info.reliefs}, ${N.info.triangles} Dreiecke, Raster ${N.info.h}, ${Date.now() - t0} ms; ${N.warnings.join(' | ') || '-'}`);
ok(Math.abs(N.block.sizeX - (N.info.pocket[0] + 20)) < 0.15 && Math.abs(N.block.sizeY - (N.info.pocket[1] + 20)) < 0.15 && Math.abs(N.block.sizeZ - 15) < 0.2 && N.info.pocket[0] < 41.5, `Opferblock = Tasche + 2 × 10 mm Rand, Dicke = Tiefe + 5 mm Boden (Tasche mit Freistichen ${N.info.pocket[0].toFixed(2)} mm)`);
ok(N.info.triangles < 150000, `Netz klein genug (${N.info.triangles} Dreiecke)`);
ok(N.info.reliefs >= 4, `Freistiche an den scharfen Ecken (${N.info.reliefs})`);
// Netz der Aufnahme von oben
const nb = (() => { const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]; for (let i = 0; i < N.pos.length; i += 3) for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], N.pos[i + k]); b[k + 3] = Math.max(b[k + 3], N.pos[i + k]); } return b; })();
const h = 0.05, g = Grid.around(nb[0], nb[1], nb[3], nb[4], h, 4);
const { center: Hn, cons: Hnk } = rasterizeMesh(N.pos, g);
let holes = 0; for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) { const x = g.cx(i), y = g.cy(j); if (x > nb[0] + 0.1 && x < nb[3] - 0.1 && y > nb[1] + 0.1 && y < nb[4] - 0.1 && !(Hn[j * g.nx + i] > NEG / 2)) holes++; }
ok(holes === 0, `Netz von oben dicht (${holes} Löcher)`);
const T = N.block.sizeZ;
// gefordert: das gewendete Teil (obere 10 mm) – Tiefe je Stelle. Teilmitte liegt in der Blockmitte (um X gewendet: y gespiegelt)
const pg = Grid.around(-2, -2, 42, 32, h, 0);
const { cons: Hp } = rasterizeMesh(part, pg);
const needInner = (x, y) => { const q = need(x, y); if (q <= 0) return 0; for (const [dx, dy] of [[0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2], [0.15, 0.15], [-0.15, 0.15], [0.15, -0.15], [-0.15, -0.15]]) if (Math.abs(need(x + dx, y + dy) - q) > 1e-3) return 0; return q; };
const need = (x, y) => { // x, y in Aufnahme-Koordinaten (Blockmitte = 0) -> Teil: x + 20, Spiegel in y
  const px = x + 20, py = 15 - y, i = Math.floor((px - pg.x0) / h), j = Math.floor((py - pg.y0) / h);
  if (i < 0 || j < 0 || i >= pg.nx || j >= pg.ny) return 0; const v = Hp[j * pg.nx + i]; return v > NEG / 2 ? Math.max(0, v - 3) : 0;
};
// Taschenmitte = Blockmitte: Teilumriss 40 × 30 liegt mittig
let tooShallow = 0, worst = 0;
for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) { const x = g.cx(i), y = g.cy(j), q = need(x, y); if (q <= 0) continue; const depth = T - Hn[j * g.nx + i]; if (depth < q - 0.02) { tooShallow++; worst = Math.max(worst, q - depth); } }
ok(tooShallow === 0, `gewendetes Teil passt hinein: überall tief genug (${tooShallow} Stellen, max ${worst.toFixed(3)} mm)`);
// Fräser erreicht die Tasche: ideal bearbeitete Fläche (Fräser Ø3,175 flach, Öffnung der Werkzeugkarte)
function machinable(Hm) {
  const prof = toolProfile(Object.assign(defaultTool('flat', 3.175), { fluteLength: 20, shankDiameter: 3.175 }));
  const CL = computeCL(Hm, g, prof, {});
  const neg = new Float32Array(g.n); for (let k = 0; k < g.n; k++) neg[k] = CL[k] > NEG / 2 ? -CL[k] : -1e6;
  const M = diskMax(neg, g.nx, g.ny, R / h);   // −(kleinste Werkzeughöhe in Reichweite)
  let bad = 0; for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) { const k = j * g.nx + i, x = g.cx(i), y = g.cy(j), q = needInner(x, y); if (q <= 0) continue; if (-M[k] > T - q + 0.06) bad++; }
  return bad;
}
const bad1 = machinable(Hnk);
ok(bad1 === 0, `mit Freistichen: Fräser Ø3,175 erreicht alles, was das Teil braucht (${bad1} Stellen im Inneren, 0,2 mm von den Kanten)`);
const N0 = buildNest(part, Object.assign({}, cfg, { reliefs: false }), R);
const { cons: Hn0 } = rasterizeMesh(N0.pos, g);
const bad0 = machinable(Hn0);
ok(bad0 > 20, `ohne Freistiche bleiben Ecken stehen – Teil läge nicht auf (${bad0} Stellen)`);
// um Y gewendet: gespiegelt in X
const Ny = buildNest(part, Object.assign({}, cfg, { flip: 'y' }), R);
ok(Ny.block.sizeX === N.block.sizeX && Ny.pos.length > 0, 'um Y wenden: gleicher Block, gespiegelte Tasche');
// Zylinder-Block
const Nc = buildNest(part, Object.assign({}, cfg, { shape: 'cyl' }), R);
ok(Nc.block.shape === 'cyl' && Nc.block.diameter > 50 + 20 - 0.5, `Rundmaterial: Ø${Nc.block.diameter} mm`);
// Adaptiv auf der Aufnahme: danach passt das Teil wirklich (Rohteil nach dem Fräsen tief genug)
{
  const gg = Grid.around(nb[0], nb[1], nb[3], nb[4], 0.1, 6);
  const { center: Hc, cons: Hk } = rasterizeMesh(N.pos, gg);
  const stock = { type: 'box', xmin: nb[0], ymin: nb[1], zmin: 0, xmax: nb[3], ymax: nb[4], zmax: T };
  const ctx = { grid: gg, Hc, Hk, meshPos: N.pos, stock, modelBox: { xmin: nb[0], ymin: nb[1], zmin: 0, xmax: nb[3], ymax: nb[4], zmax: T }, machine: { rapidFeed: 3000 } };
  const tool = Object.assign(defaultTool('flat', 3.175), { fluteLength: 12, shankDiameter: 3.175 });
  const op = Object.assign(defaultOp('adaptive', tool, 'alu'), { stockRadial: 0, stockAxial: 0, stepdown: 3 });
  const S0 = initialStock(gg, stock);
  const r = await computeOperation(ctx, op, tool, S0.slice());
  const S = S0.slice(); new StockSim(gg, S, toolProfile(tool)).run(r.moves, [r.moves[1], r.moves[2], r.moves[3]]);
  let shallow = 0, worst2 = 0;
  for (let j = 0; j < gg.ny; j++) for (let i = 0; i < gg.nx; i++) { const x = gg.cx(i), y = gg.cy(j), q = needInner(x, y); if (q <= 0.05) continue; const dd = T - S[j * gg.nx + i]; if (dd < q - 0.12) { shallow++; worst2 = Math.max(worst2, q - dd); } }
  console.log(`  Adaptiv Ø3,175: ${r.stats.timeMin.toFixed(1)} min, ${r.calcMs} ms, ${r.warnings.join(' | ') || '-'}`);
  ok(r.moves.length > 0 && shallow === 0, `nach Adaptiv passt das Teil (Raster 0,1; ${shallow} Stellen zu flach, max ${worst2.toFixed(3)} mm)`);
}
// Bohrungen ignorieren: Lochplatte (Bohrungen Ø5 bei 12|10 und 12|30, Ø6,8 bei 30|20, Zapfen Ø8) – Tiefe 9, um X gewendet
{
  const { holePlate } = await import('../src/core/testparts.js');
  const hp = holePlate();
  const at = (NN, px, py) => {   // Taschentiefe an der Stelle des Teils (px, py) – um X gewendet, Blockmitte = Taschenmitte
    const b = (() => { const q = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]; for (let i = 0; i < NN.pos.length; i += 3) for (let k = 0; k < 3; k++) { q[k] = Math.min(q[k], NN.pos[i + k]); q[k + 3] = Math.max(q[k + 3], NN.pos[i + k]); } return q; })();
    const gg = Grid.around(b[0], b[1], b[3], b[4], 0.05, 1), { center } = rasterizeMesh(NN.pos, gg);
    const x = px - 30, y = 20 - py, i = Math.floor((x - gg.x0) / 0.05), j = Math.floor((y - gg.y0) / 0.05);
    return NN.block.sizeZ - center[j * gg.nx + i];
  };
  const t1 = Date.now();
  const F = buildNest(hp, { depth: 9, fillHoles: true, fillDia: 6 }, R), K = buildNest(hp, { depth: 9, fillHoles: false }, R);
  const d5f = at(F, 12, 10), d5k = at(K, 12, 10), d68f = at(F, 30, 20), plate = at(F, 22, 10);
  console.log(`  Lochplatte: Tiefe an Ø5 ${d5k.toFixed(2)} → ${d5f.toFixed(2)} (Platte ${plate.toFixed(2)}), an Ø6,8 ${d68f.toFixed(2)}, aufgefüllt ${F.info.filled.toFixed(0)} mm², Dreiecke ${K.info.triangles} → ${F.info.triangles}, ${Date.now() - t1} ms`);
  ok(d5k < 0.05 && Math.abs(d5f - plate) < 0.05, 'Bohrungen Ø5 bis Ø6: aufgefüllt (Taschenboden glatt), ohne Haken Zapfen');
  ok(d68f < 0.05, 'Bohrung Ø6,8 größer als Ø6: bleibt als Zapfen');
  ok(F.info.triangles < K.info.triangles, 'weniger Netz, weniger Fräsarbeit');
}
// Umrisslinien nur an echten Stufen: Teil mit schräger Oberseite (Keil 30 × 20, Höhe 10 → 4) – die Tasche hat eine
// Schräge und einen Rand; Linien nur oben am Rand, keine Höhenlinien auf der Schräge
{
  const W = [], qd = (a, b, c, d) => W.push(...a, ...b, ...c, ...a, ...c, ...d);
  const A = [0, 0, 0], B = [30, 0, 0], C = [30, 20, 0], E = [0, 20, 0], A1 = [0, 0, 10], B1 = [30, 0, 4], C1 = [30, 20, 4], E1 = [0, 20, 10];
  qd(A, E, C, B); qd(A1, B1, C1, E1); qd(A, B, B1, A1); qd(B, C, C1, B1); qd(C, E, E1, C1); qd(E, A, A1, E1);
  const K = buildNest(new Float32Array(W), { depth: 10, gap: 0.05, reliefs: false, fillHoles: false }, 0);
  const T = K.block.sizeZ, zs = []; for (let i = 2; i < K.lines.length; i += 3) zs.push(K.lines[i]);
  ok(zs.length > 0 && zs.every(z => Math.abs(z - (T + 0.01)) < 0.02), `Keil: Linien nur an der Oberkante der Tasche (${zs.length / 2} Stücke, Höhen ${[...new Set(zs.map(z => z.toFixed(2)))].join(', ')})`);
}
// Freistiche an wandernden Ecken (Fase, Rundung): je 0,1 mm Tiefe prüfen, ob der Fräser in der fertigen Tasche überall
// hinkommt, wo das Teil ist – und dass keine Nut quer durch stehendes Material läuft (tiefer gefräst als irgendwo im
// Umkreis von 2 Freistich-Radien gefordert; so sah der Fehler mit falsch verbundenen Ecken aus)
function cornerCheck(pos, R) {
  const cfg = { depth: 10, gap: 0.05, fillHoles: false };
  const req = buildNest(pos, Object.assign({ reliefs: false }, cfg), R), fin = buildNest(pos, cfg, R);
  const h = 0.05, g = Grid.around(-35, -35, 35, 35, h, 0), T = req.block.sizeZ, rc = R / h;
  const depthOf = (N) => { const dx = N.info.center[0] - req.info.center[0], dy = N.info.center[1] - req.info.center[1], P = N.pos.slice(); for (let i = 0; i < P.length; i += 3) { P[i] += dx; P[i + 1] += dy; } return Float32Array.from(rasterizeMesh(P, g).center, v => v > NEG / 2 ? T - v : 0); };
  const Dq = depthOf(req), Df = depthOf(fin), M = diskMax(Dq, g.nx, g.ny, Math.ceil(2 * (R + 0.1) / h + 2));
  let over = 0; for (let k = 0; k < g.n; k++) if (Df[k] > M[k] + 0.1) over++;
  let miss = 0, lvMiss = 0;
  for (let L = 0.1; L < fin.info.maxDepth - 0.05; L += 0.1) {
    const notQ = new Uint8Array(g.n); for (let k = 0; k < g.n; k++) notQ[k] = Df[k] >= L - 0.01 ? 0 : 1;
    const dq = edt(notQ, g.nx, g.ny), C = new Uint8Array(g.n); for (let k = 0; k < g.n; k++) if (!notQ[k] && dq[k] > rc * rc) C[k] = 1;
    const dc = edt(C, g.nx, g.ny), notP = new Uint8Array(g.n); for (let k = 0; k < g.n; k++) notP[k] = Dq[k] >= L + 0.05 ? 0 : 1;
    const dp = edt(notP, g.nx, g.ny);
    // nur Ecken zählen: nahe einer Stelle, an die der Fräser in der geforderten Form passt (schmale Streifen wie der
    // Scheitel eines liegenden Rohrs erreicht kein Fräser dieser Größe – das ist keine Ecke)
    const fit = new Uint8Array(g.n); let nf = 0; for (let k = 0; k < g.n; k++) if (dp[k] > rc * rc) { fit[k] = 1; nf++; }
    if (!nf) continue;
    const df = edt(fit, g.nx, g.ny);
    let b = 0; for (let k = 0; k < g.n; k++) if (!notP[k] && dp[k] > 4 && dc[k] > (rc + 2) * (rc + 2) && df[k] <= 4 * rc * rc) b++;
    miss += b; if (b) lvMiss++;
  }
  return { over, miss, lvMiss, reliefs: fin.info.reliefs };
}
const tri3 = (W, a, b, c) => W.push(...a, ...b, ...c), qd = (W, a, b, c, d) => { tri3(W, a, b, c); tri3(W, a, c, d); };
{
  // Quader 30 × 20 × 10 mit 45°-Fase (4 mm) an einer Längskante: die Ecke zur Stirnwand wandert über 4 mm Tiefe
  const W = [], p = (x, y, z) => [x, y, z];
  qd(W, p(0, 0, 0), p(0, 20, 0), p(30, 20, 0), p(30, 0, 0));
  qd(W, p(0, 4, 10), p(30, 4, 10), p(30, 20, 10), p(0, 20, 10));
  qd(W, p(0, 0, 6), p(30, 0, 6), p(30, 4, 10), p(0, 4, 10));
  qd(W, p(0, 0, 0), p(30, 0, 0), p(30, 0, 6), p(0, 0, 6));
  qd(W, p(30, 20, 0), p(0, 20, 0), p(0, 20, 10), p(30, 20, 10));
  for (const x of [0, 30]) { tri3(W, p(x, 0, 0), p(x, 20, 0), p(x, 20, 10)); tri3(W, p(x, 0, 0), p(x, 20, 10), p(x, 4, 10)); tri3(W, p(x, 0, 0), p(x, 4, 10), p(x, 0, 6)); }
  const r = cornerCheck(new Float32Array(W), 3.175 / 2);
  ok(r.miss === 0, `Fase 45°: Freistich folgt der wandernden Ecke über die ganze Tiefe (${r.miss} Stellen auf ${r.lvMiss} Tiefen ohne Fräser, ${r.reliefs} Freistiche)`);
  ok(r.over === 0, `Fase 45°: keine Nut quer durchs Material (${r.over} Stellen)`);
}
{
  // liegendes Rohr Ø20 (Achse X) mit quer stehendem Flansch 5 mm – wie ein Lagergehäuse; falsch verbundene Ecken
  // ergaben hier lange schräge Schnitte quer durch die Tasche
  const W = [], N = 96, r = 10, box = (x0, y0, z0, x1, y1, z1) => { const p = (x, y, z) => [x, y, z];
    qd(W, p(x0, y0, z0), p(x0, y1, z0), p(x1, y1, z0), p(x1, y0, z0)); qd(W, p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1));
    qd(W, p(x0, y0, z0), p(x1, y0, z0), p(x1, y0, z1), p(x0, y0, z1)); qd(W, p(x1, y1, z0), p(x0, y1, z0), p(x0, y1, z1), p(x1, y1, z1));
    qd(W, p(x0, y1, z0), p(x0, y0, z0), p(x0, y0, z1), p(x0, y1, z1)); qd(W, p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1), p(x1, y0, z1)); };
  for (let k = 0; k < N; k++) {
    const a0 = k / N * 2 * Math.PI, a1 = (k + 1) / N * 2 * Math.PI, c0 = [r * Math.cos(a0), 10 + r * Math.sin(a0)], c1 = [r * Math.cos(a1), 10 + r * Math.sin(a1)];
    qd(W, [-20, ...c0], [20, ...c0], [20, ...c1], [-20, ...c1]);
    tri3(W, [-20, 0, 10], [-20, ...c1], [-20, ...c0]); tri3(W, [20, 0, 10], [20, ...c0], [20, ...c1]);
  }
  box(-14, -20, 0, -9, 20, 18);
  const q = cornerCheck(new Float32Array(W), 3.175 / 2);
  ok(q.over === 0, `Rohr mit Flansch: keine Nut quer durchs Material (${q.over} Stellen, ${q.reliefs} Freistiche)`);
  ok(q.miss === 0, `Rohr mit Flansch: Fräser erreicht die Ecken (${q.miss} Stellen auf ${q.lvMiss} Tiefen ohne Fräser)`);
}
// Innenecken am Teil gerundet (Nutzerwunsch 02.12.2026): Seite 1 mit Fräser R gefräst → das Teil hat in der Innenecke
// des L-Absatzes (14, 14) eine Rundung R. Die Tasche muss dort tief sein (Platz für die Rundung), sonst stößt das Teil an.
{
  const at = (dep, x, y) => { const g = dep.grid, i = Math.floor((x - g.x0) / g.h), j = g.ny - 1 - Math.floor((y - g.y0) / g.h); return dep.D[j * g.nx + i]; };
  const c0 = Object.assign({}, cfg, { reliefs: false });
  const off = nestDepth(part, c0, R, R), on = nestDepth(part, Object.assign({}, c0, { partRound: true }), R, R);
  ok(at(off, 14.25, 14.25) < 2.1 && at(on, 14.25, 14.25) > 9.9, `Innenecke gerundet: Tasche in der Rundung tief genug (aus ${at(off, 14.25, 14.25).toFixed(2)}, an ${at(on, 14.25, 14.25).toFixed(2)} mm)`);
  ok(at(on, 14.9, 14.9) < 2.1 && Math.abs(at(on, 20, 20) - at(off, 20, 20)) < 1e-6 && Math.abs(at(on, 11, 11) - 10) < 1e-6, `Innenecke gerundet: außerhalb der Rundung unverändert (${at(on, 14.9, 14.9).toFixed(2)}, ${at(on, 20, 20).toFixed(2)} mm)`);
  ok(on.info.partR === R && off.info.partR === 0, `Innenecke gerundet: Radius in der Auskunft (${on.info.partR})`);
}
// Mehrere Taschen (Nutzerwunsch 02.12.2026): 3 × 2 gleiche Taschen, Abstand 6 mm von Rand zu Rand, ein Opferblock
{
  const c1 = Object.assign({}, cfg), one = nestDepth(part, c1, R), cm = Object.assign({}, c1, { multi: true, multiX: 3, multiY: 2, multiGap: 6 });
  const T = nestTile(one, cm), t = T.info.tile, g1 = one.grid, gT = T.grid;
  const N1 = nestMesh(one, c1), NT = nestMesh(T, cm);
  // gleiche Tiefe an jeder Stelle jeder Tasche (verschoben um i · px, j · py)
  let bad = 0, n = 0;
  for (let j = 0; j < g1.ny; j += 3) for (let i = 0; i < g1.nx; i += 3) {
    const v = one.D[j * g1.nx + i]; if (!(v > 1e-4)) continue;
    for (let b = 0; b < 2; b++) for (let a = 0; a < 3; a++) { const ii = i + Math.round(a * t.px / g1.h), jj = j + Math.round(b * t.py / g1.h); n++; if (Math.abs(T.D[jj * gT.nx + ii] - v) > 1e-6) bad++; }
  }
  const pw = N1.info.pocket[0], pl = N1.info.pocket[1];
  ok(t.nx === 3 && t.ny === 2 && Math.abs(t.px - (pw + 6)) < 2 * g1.h && Math.abs(t.py - (pl + 6)) < 2 * g1.h, `Mehrere Taschen: 3 × 2, Raster ${t.px.toFixed(2)} × ${t.py.toFixed(2)} mm (Tasche ${pw.toFixed(2)} × ${pl.toFixed(2)} + 6 mm)`);
  ok(bad === 0 && n > 100, `Mehrere Taschen: jede Tasche gleich tief wie die eine (${n} Stellen, ${bad} abweichend)`);
  ok(Math.abs(NT.info.pocket[0] - (3 * pw + 2 * 6)) < 3 * g1.h && Math.abs(NT.block.sizeX - (NT.info.pocket[0] + 2 * cfg.margin)) < 0.15 && NT.block.sizeZ === N1.block.sizeZ, `Mehrere Taschen: ein Opferblock um alle (${NT.block.sizeX} × ${NT.block.sizeY} × ${NT.block.sizeZ} mm)`);
  ok(nestTile(one, Object.assign({}, cm, { multi: false })) === one, 'Haken „Mehrere Taschen“ aus: eine Tasche wie vorher');
}
console.log(fails ? `\n${fails} FEHLER` : '\nAlle Prüfungen bestanden.');
process.exit(fails ? 1 : 0);
