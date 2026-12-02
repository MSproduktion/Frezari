// Schlichten (Reiter „Schlichten“): Bahn exakt am Modell, nie hinein, nur dünnes Material, Aufmaß weg.
// Prüft am Prüfteil (Tasche, Zapfen, Kuppel) mit Schaft- und Kugelfräser sowie die 3D-Tasche.
import { Grid, rasterizeMesh, NEG } from '../src/core/grid.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock, StockSim, roughedStockFor } from '../src/core/stocksim.js';
import { demoPart } from '../src/core/testparts.js';
import { meshBounds } from '../src/core/importers.js';
import { MeshQuery } from '../src/core/finish.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';
import { runPost } from '../src/core/post.js';
import { BUILTIN_POSTS } from '../src/core/posts.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const pos = demoPart(), mb = meshBounds(pos);
const stock = { type: 'box', xmin: -3, ymin: -3, zmin: 0, xmax: mb.xmax + 3, ymax: mb.ymax + 3, zmax: mb.zmax + 1 };
const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, 0.1, 8);
const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: mb, machine: { rapidFeed: 3000 } };
const S0 = initialStock(grid, stock);

// exakte Prüfung: Bahn nie im Modell (Werkzeug 0,002 mm kleiner gegen Rechenrauschen), Abstand der Wandpunkte
function exactCheck(r, prof, tol) {
  const m = r.moves, n = m.length / STRIDE, f0 = r.info.finishFrom;
  const mqG = new MeshQuery(pos, Object.assign({}, prof, { R: prof.R - 0.002 })), mq = new MeshQuery(pos, prof);
  let gouge = 0, wall = 0, worst = 0;
  for (let i = Math.max(1, f0); i < n; i++) {
    const o = i * STRIDE; if (m[o] === MOVE.RAPID) continue;
    const ax = m[o - STRIDE + 1], ay = m[o - STRIDE + 2], az = m[o - STRIDE + 3], bx = m[o + 1], by = m[o + 2], bz = m[o + 3];
    const s = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.1));
    for (let q = 1; q <= s; q++) { const t = q / s; if (mqG.drop(ax + (bx - ax) * t, ay + (by - ay) * t) > az + (bz - az) * t + 0.001) gouge++; }
    if (m[o] !== MOVE.CUT || Math.abs(mq.drop(bx, by) - bz) < 0.001 || i % 3) continue;
    // Wandpunkt: kleinster waagerechter Abstand bis zur Berührung
    let best = Infinity;
    for (let a = 0; a < 16; a++) {
      const c = Math.cos(a * Math.PI / 8), sn = Math.sin(a * Math.PI / 8);
      if (!mq.hits(bx + c * 0.2, by + sn * 0.2, bz)) continue;
      let lo = 0, hi = 0.2; for (let it = 0; it < 16; it++) { const mm = (lo + hi) / 2; if (mq.hits(bx + c * mm, by + sn * mm, bz)) hi = mm; else lo = mm; }
      best = Math.min(best, lo);
    }
    if (best < Infinity) { wall++; worst = Math.max(worst, best); }
  }
  return { gouge, wall, worst };
}
function stockAfter(moves, prof, Sin, fromIdx = 0, depthLim = 0) {
  const S = Sin.slice(), sim = new StockSim(grid, S, prof);
  if (depthLim) sim.enableDepthStats(depthLim);
  sim.run(fromIdx ? moves.subarray((fromIdx - 1) * STRIDE) : moves, fromIdx ? [moves[(fromIdx - 1) * STRIDE + 1], moves[(fromIdx - 1) * STRIDE + 2], moves[(fromIdx - 1) * STRIDE + 3]] : [moves[1], moves[2], moves[3]]);
  return { S, sim };
}
const corners0 = 4 * 9 * (1 - Math.PI / 4) / (grid.h * grid.h);
const over = (S, thr) => { let c = 0; for (let k = 0; k < grid.n; k++) if (Hc[k] > NEG / 2 && S[k] > Hc[k] + thr) c++; return c; };
const gougeCells = (S) => { let c = 0; for (let k = 0; k < grid.n; k++) if (Hc[k] > NEG / 2 && S[k] < Hc[k] - 0.05) c++; return c; };

for (const [name, type, tt] of [['Adaptiv Ø6 Schaftfräser', 'adaptive', 'flat'], ['3D-Tasche Ø6 Schaftfräser', 'pocket', 'flat'], ['Adaptiv Ø6 Kugelfräser', 'adaptive', 'ball']]) {
  const T = Object.assign(defaultTool(tt, 6), { fluteLength: 18 }), prof = toolProfile(T);
  const o = defaultOp(type, T, 'alu'); o.stepdown = 3; o.finish = true; o.finishScallop = 0.05; o.finishStepdown = 3;
  const t0 = Date.now();
  const r = await computeOperation(ctx, o, T, S0.slice());
  const f0 = r.info.finishFrom;
  console.log(`${name}: ${r.stats.timeMin.toFixed(1)} min, Schlichten ab Bewegung ${f0}, ${r.info.finishLevels} Ebenen, Rechenzeit ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  ok(f0 > 0 && f0 < r.moves.length / STRIDE, `${name}: Schlichtgang erzeugt`);
  const ex = exactCheck(r, prof, o.finishTolerance);
  ok(ex.gouge === 0, `${name}: Bahn nie im Modell (exakt geprüft, ${ex.gouge} Punkte)`);
  if (tt === 'flat') ok(ex.wall > 50 && ex.worst <= o.finishTolerance, `${name}: Wandbahn höchstens ${o.finishTolerance} mm neben der Wand (${ex.wall} Punkte, größter Abstand ${ex.worst.toFixed(4)} mm)`);
  const rough = stockAfter(r.moves.subarray(0, f0 * STRIDE), prof, S0);
  const all = stockAfter(r.moves, prof, rough.S, f0, 3 + 0.2 + 0.3 + 0.5 + 0.05);
  ok(gougeCells(all.S) === 0, `${name}: keine Bauteilverletzung im Raster`);
  ok(!all.sim.events.some(e => e.type === 'schaft'), `${name}: Schaft berührt nirgends`);
  ok(all.sim.ap.over <= 1, `${name}: Schlichten nimmt nie mehr als eine Zustellung auf einmal (${all.sim.ap.over.toFixed(1)} mm² darüber)`);
  const before = over(rough.S, 0.1), after = over(all.S, 0.1);
  // was übrig bleibt: Schaftfräser nur die scharfen Innenecken der Tasche (Ø6 passt nicht hinein, je ≈ R² (1 − π/4));
  // Kugelfräser zusätzlich die Hohlkehle (Radius R) zwischen Wand und Boden – Geometrie, kein Fehler
  const corners = 4 * 9 * (1 - Math.PI / 4) / (grid.h * grid.h);
  if (tt === 'flat') ok(after <= corners * 1.05 + 20, `${name}: Aufmaß weg (Zellen > 0,1 mm über Modell: ${before} → ${after}, Innenecken ≈ ${Math.round(corners)})`);
  else ok(after < before * 0.35, `${name}: Aufmaß weitgehend weg, Rest = Hohlkehlen (Zellen > 0,1 mm: ${before} → ${after})`);
}

// Eigener Schlichtfräser (Kugel Ø4 nach Schaftfräser Ø6): Schruppen endet oben, Schlichten mit dem Kugelfräser, im
// G-Code zwei Werkzeugwechsel (Stopp zum Wechseln)
{
  const T6 = Object.assign(defaultTool('flat', 6), { fluteLength: 18, number: 1 }), B4 = Object.assign(defaultTool('ball', 4), { fluteLength: 16, number: 2, id: 'kugel4' });
  const o = defaultOp('adaptive', T6, 'alu'); o.stepdown = 3; o.finish = true; o.finishToolId = B4.id; o.finishScallop = 0.05; o.finishStepdown = 3; o.finishRpm = 12000;
  const r = await computeOperation(ctx, o, T6, S0.slice(), { finishTool: B4 });
  const f0 = r.info.finishFrom, m = r.moves;
  ok(r.info.finishTool === B4.id && f0 > 0, 'Schlichtfräser: Ergebnis kennt den zweiten Fräser');
  ok(m[(f0 - 1) * STRIDE] === MOVE.RAPID && m[(f0 - 1) * STRIDE + 3] > mb.zmax, 'Schlichtfräser: Schruppen endet auf Sicherheitshöhe (Werkzeugwechsel möglich)');
  const ex = exactCheck(r, toolProfile(B4), 0.01);
  ok(ex.gouge === 0, `Schlichtfräser: Kugelfräser-Bahn nie im Modell (${ex.gouge} Punkte)`);
  const post = BUILTIN_POSTS.find(p => p.id === 'carvera-air');
  const job = { name: 'Test', origin: [0, 0, 0], ops: [{ name: 'Schruppen', tool: T6, moves: m.slice(0, f0 * STRIDE), rpm: o.rpm, coolant: 'off' }, { name: 'Schlichten', tool: B4, moves: m.slice(f0 * STRIDE), rpm: o.finishRpm, coolant: 'off' }] };
  const txt = runPost(post, job, {}).text;
  ok(/T1M6/.test(txt) && /T2M6/.test(txt) && txt.indexOf('T1M6') < txt.indexOf('T2M6') && /S12000 M3/.test(txt), 'Schlichtfräser: G-Code wechselt von T1 auf T2 (Stopp) mit Schlicht-Drehzahl');
}
// Gleicher Fräser, andere Drehzahl: Drehzahlwechsel ohne Werkzeugwechsel
{
  const T6 = Object.assign(defaultTool('flat', 6), { fluteLength: 18, number: 1 });
  const o = defaultOp('adaptive', T6, 'alu'); o.stepdown = 3; o.finish = true; o.finishSlopes = false; o.finishStepdown = 10; o.rpm = 10000; o.finishRpm = 12500;
  const r = await computeOperation(ctx, o, T6, S0.slice());
  const m = r.moves, sp = []; for (let i = 0; i < m.length; i += STRIDE) if (m[i] === MOVE.SPINDLE) sp.push(m[i + 4]);
  ok(sp.length === 1 && sp[0] === 12500, `gleicher Fräser: ein Drehzahlwechsel auf 12500 (${sp.join(',')})`);
  const txt = runPost(BUILTIN_POSTS.find(p => p.id === 'carvera-air'), { name: 'Test', origin: [0, 0, 0], ops: [{ name: 'Adaptiv', tool: T6, moves: m, rpm: o.rpm, coolant: 'off' }] }, {}).text;
  ok((txt.match(/M6/g) || []).length === 1 && /S10000 M3/.test(txt) && /S12500 M3/.test(txt), 'gleicher Fräser: G-Code ohne zweiten Werkzeugwechsel, Drehzahl 10000 -> 12500');
  // Zustelltiefe Wände 10, ohne Zwischenbahnen: Modell oben 20 -> Wandbahn bei 10, dazu die Böden (15, 11, 4) und unten (0)
  ok(r.info.finishLevels <= 5, `Zustelltiefe 10 ohne Zwischenbahnen: ${r.info.finishLevels} Schlichtebenen (statt vieler)`);
  const ex = exactCheck(r, toolProfile(T6), 0.01);
  ok(ex.gouge === 0, 'Zustelltiefe 10: Bahn nie im Modell');
}
// Schlicht-Aufmaß 0,05 mm seitlich und am Boden: Wandbahnen genau 0,05 mm weiter weg, Böden 0,05 mm höher
{
  const T6 = Object.assign(defaultTool('flat', 6), { fluteLength: 18 }), prof = toolProfile(T6);
  const o = defaultOp('adaptive', T6, 'alu'); o.stepdown = 3; o.finish = true; o.finishSlopes = false; o.finishStepdown = 3; o.finishStockRadial = 0.05; o.finishStockAxial = 0.05;
  const r = await computeOperation(ctx, o, T6, S0.slice());
  const mq = new MeshQuery(pos, prof), m = r.moves; let wall = [], fl = 0, bad = 0;
  for (let i = r.info.finishFrom; i < m.length / STRIDE; i++) {
    const q = i * STRIDE; if (m[q] !== MOVE.CUT) continue;
    const x = m[q + 1], y = m[q + 2], z = m[q + 3], d = mq.drop(x, y);
    if (d > z - 0.05 + 0.001) bad++;                 // nie näher als das Aufmaß
    if (Math.abs(d - (z - 0.05)) < 0.001) fl++;       // Boden: genau 0,05 darüber
    else if (i % 5 === 0) { let lo = 0, hi = 0.3; if (mq.hits(x + 0.3, y, z) || mq.hits(x - 0.3, y, z) || mq.hits(x, y + 0.3, z) || mq.hits(x, y - 0.3, z)) { for (const [c, sn] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { if (!mq.hits(x + c * 0.3, y + sn * 0.3, z)) continue; lo = 0; hi = 0.3; for (let it = 0; it < 16; it++) { const mm = (lo + hi) / 2; if (mq.hits(x + c * mm, y + sn * mm, z)) hi = mm; else lo = mm; } wall.push(lo); } } }
  }
  wall.sort((a, b) => a - b);
  const med = wall.length ? wall[wall.length >> 1] : -1;
  ok(bad === 0 && fl > 50 && med > 0.045 && med < 0.065, `Schlicht-Aufmaß 0,05: nie näher, Böden 0,05 darüber (${fl}), Wandabstand Median ${med.toFixed(3)} mm`);
}
// Getrennt: Operation 1 nur Schruppen, Operation 2 nur Schlichten (Schalter „Schruppen“ aus) – vom Rohteil nach Operation 1
{
  const T6 = Object.assign(defaultTool('flat', 6), { fluteLength: 18 }), prof = toolProfile(T6);
  const a = defaultOp('adaptive', T6, 'alu'); a.stepdown = 3; a.finish = false;
  const ra = await computeOperation(ctx, a, T6, S0.slice());
  const b = defaultOp('adaptive', T6, 'alu'); b.rough = false; b.finish = true; b.finishScallop = 0.05; b.finishStepdown = 6;
  const rb = await computeOperation(ctx, b, T6, ra.Sout.slice());
  ok(rb.info.finishOnly && rb.info.finishFrom === 0 && rb.moves.length / STRIDE > 100, `nur Schlichten: eigene Operation ohne Schruppen (${rb.moves.length / STRIDE} Bewegungen, ${rb.stats.timeMin.toFixed(1)} min)`);
  ok(exactCheck(rb, prof, 0.01).gouge === 0, 'nur Schlichten: Bahn nie im Modell');
  const after = stockAfter(rb.moves, prof, ra.Sout, 0, 6 + 0.2 + 0.3 + 0.5 + 0.05);
  ok(after.sim.ap.over <= 1 && !after.sim.events.some(e => e.type === 'schaft'), 'nur Schlichten: keine zu dicke Schicht, kein Schaftkontakt');
  const corners = 4 * 9 * (1 - Math.PI / 4) / (grid.h * grid.h);
  ok(over(after.S, 0.1) <= corners * 1.05 + 400, `nur Schlichten: Aufmaß weg (Zellen > 0,1 mm: ${over(ra.Sout, 0.1)} → ${over(after.S, 0.1)})`);
  // ohne Schruppen davor: nichts als Vollnut fräsen, Hinweis
  const rc = await computeOperation(ctx, b, T6, S0.slice());
  const rest0 = stockAfter(rc.moves.length ? rc.moves : new Float64Array([0, 0, 0, 30, 0]), prof, S0, 0, 6 + 0.2 + 0.3 + 0.5 + 0.05);
  ok(rest0.sim.ap.over <= 1 && rc.warnings.some(w => /zu viel Material/.test(w)), 'nur Schlichten ohne Schruppen davor: keine Vollnut, Hinweis');
  // „Dicke Stellen trotzdem schlichten“: der Nutzer entscheidet – dann wird auch dort geschlichtet, ohne Hinweis
  const rt = await computeOperation(ctx, Object.assign({}, b, { finishThick: true }), T6, S0.slice());
  ok(rt.moves.length > rc.moves.length * 1.05 && !rt.warnings.some(w => /zu viel Material/.test(w)) && exactCheck(rt, prof, 0.01).gouge === 0, `trotzdem schlichten: ${rc.moves.length / STRIDE} → ${rt.moves.length / STRIDE} Bewegungen, kein Hinweis, nie im Modell`);
  const rd = await computeOperation(ctx, Object.assign({}, b, { finish: false }), T6, S0.slice());
  ok(!rd.moves.length && rd.warnings.some(w => /beide aus/.test(w)), 'Schruppen und Schlichten aus: nichts, mit Hinweis');
}
// Nur Schlichten an einem schon geschruppten Teil (außerhalb des Projekts): Rohteil = Modell + Aufmaß; mit und ohne
// schräges Eintauchen. Keine Hinweise auf „zu viel Material“, keine Rampen, wenn ausgeschaltet.
{
  const T6 = Object.assign(defaultTool('flat', 6), { fluteLength: 18 }), prof = toolProfile(T6);
  const Sr = roughedStockFor(grid, Hc, S0, stock, 0.3, 0.2);
  for (const ramp of [true, false]) {
    const o = defaultOp('adaptive', T6, 'alu'); Object.assign(o, { rough: false, finish: true, finishScallop: 0.05, finishStepdown: 6, finishRamp: ramp, stockRadial: 0.3, stockAxial: 0.2 });
    const r = await computeOperation(ctx, o, T6, Sr.slice());
    let ramps = 0; for (let i = 0; i < r.moves.length; i += STRIDE) if (r.moves[i] === MOVE.RAMP) ramps++;
    const after = stockAfter(r.moves, prof, Sr, 0, 6 + 0.2 + 0.3 + 0.5 + 0.05);
    ok(exactCheck(r, prof, 0.01).gouge === 0 && after.sim.ap.over <= 1 && !r.warnings.some(w => /zu viel Material/.test(w)), `schon geschruppt, Rampe ${ramp ? 'an' : 'aus'}: sauber, keine Hinweise (${r.stats.timeMin.toFixed(1)} min, ${ramps} Rampenbewegungen)`);
    if (!ramp) ok(ramps === 0, 'Schräg eintauchen aus: keine Rampen');
    ok(over(after.S, 0.1) <= corners0 * 1.05 + 400, `schon geschruppt, Rampe ${ramp ? 'an' : 'aus'}: Aufmaß weg (Zellen > 0,1 mm: ${over(Sr, 0.1)} → ${over(after.S, 0.1)})`);
  }
}
// Schlichten taucht nur schräg ein, wo wirklich Material ist: keine Rampe beginnt über dem Material unter dem Fräser
// (Luft), keine Zickzack-Rampe in nur dünnem Bodenaufmaß (dort senkrecht und langsam absenken).
for (const [name, tt, ax] of [['Ø6 Schaftfräser', 'flat', 0.2], ['Ø6 Schaftfräser, Boden 0,1', 'flat', 0.1], ['Ø6 Kugelfräser', 'ball', 0.2]]) {
  const T = Object.assign(defaultTool(tt, 6), { fluteLength: 18 }), prof = toolProfile(T);
  const o = defaultOp('adaptive', T, 'alu'); Object.assign(o, { stepdown: 3, finish: true, finishScallop: 0.05, finishStepdown: 3, stockAxial: ax });
  const r = await computeOperation(ctx, o, T, S0.slice());
  const m = r.moves, n = m.length / STRIDE, f0 = r.info.finishFrom;
  const S = S0.slice(), sim = new StockSim(grid, S, prof);
  let at = 1, p = [m[1], m[2], m[3]];
  const upTo = (i) => { if (i > at) { p = sim.run(m.subarray(at * STRIDE, i * STRIDE), p); at = i; } };
  const topUnder = (x, y) => {   // höchstes Restmaterial über dem Modell genau unter dem Fräser (Radius R)
    let t = -Infinity; const rc = prof.R / grid.h, gx = (x - grid.x0) / grid.h, gy = (y - grid.y0) / grid.h;
    for (let j = Math.ceil(gy - rc - 0.5); j <= gy + rc - 0.5; j++) for (let i = Math.ceil(gx - rc - 0.5); i <= gx + rc - 0.5; i++) {
      if ((i + 0.5 - gx) ** 2 + (j + 0.5 - gy) ** 2 > rc * rc) continue;
      const k = j * grid.nx + i; if (S[k] > Hc[k] + 0.003) t = Math.max(t, S[k]);
    }
    return t;
  };
  let ramps = 0, air = 0, thin = 0;
  for (let i = Math.max(1, f0); i < n; i++) {
    if (m[i * STRIDE] !== MOVE.RAMP || m[(i - 1) * STRIDE] === MOVE.RAMP) continue;
    upTo(i); ramps++;
    const o0 = (i - 1) * STRIDE, z0 = m[o0 + 3], top = topUnder(m[o0 + 1], m[o0 + 2]);
    let e = i; while (e < n && m[e * STRIDE] === MOVE.RAMP) e++;
    const z1 = m[(e - 1) * STRIDE + 3];
    let back = false;   // Zickzack: Richtung kehrt um
    for (let q = i + 1; q < e && !back; q++) { const a = (q - 1) * STRIDE, b = q * STRIDE, c = (q - 2) * STRIDE; if ((m[b + 1] - m[a + 1]) * (m[a + 1] - m[c + 1]) + (m[b + 2] - m[a + 2]) * (m[a + 2] - m[c + 2]) < 0) back = true; }
    if (z0 > top + 0.1) air++;
    if (back && z0 - z1 <= ax + 0.15 + 0.06) thin++;
  }
  ok(air === 0 && thin === 0, `Schlichten ${name}: Rampen nur in Material (${ramps} Rampen, ${air} über Luft, ${thin} Zickzack im dünnen Bodenaufmaß)`);
}
// Nutzermeldung 02.12.2026 (Drohnenrahmen, Arme mit dünnen Gabelzinken 1,4 mm, Fräser Ø3,175): Auf den Zinken blieben
// oben die 0,3 mm Aufmaß stehen (die Bodenlinie zerfiel knapp unter der Kuppe in lauter verworfene Krümel), und neben
// den Innenecken Arm/Zinke blieben 0,3 mm Wandaufmaß über die ganze Höhe stehen (Eckpunkt fiel weg, mit ihm die
// geraden Wandstücke daneben). Vorher etwa 12 mm² oben und 33 mm² an Wand/Boden.
{
  const tri = [];
  const box = (cx, cy, L, W, H, ang) => {
    const c = Math.cos(ang), s = Math.sin(ang), P = (u, v, z) => [cx + u * c - v * s, cy + u * s + v * c, z];
    const v = [P(-L / 2, -W / 2, 0), P(L / 2, -W / 2, 0), P(L / 2, W / 2, 0), P(-L / 2, W / 2, 0), P(-L / 2, -W / 2, H), P(L / 2, -W / 2, H), P(L / 2, W / 2, H), P(-L / 2, W / 2, H)];
    for (const [a, b, d] of [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]) tri.push(...v[a], ...v[b], ...v[d]);
  };
  for (let k = 0; k < 4; k++) { const x = k * 20, y = (k % 2) * 0.07; box(x, 5 + y, 4, 82, 6, 0); box(x - 4, 32.19 + y, 11.31, 1.414, 6, 3 * Math.PI / 4); box(x + 4, 32.19 + y, 11.31, 1.414, 6, Math.PI / 4); }
  const gp = new Float32Array(tri), gb = meshBounds(gp);
  const gs = { type: 'box', xmin: gb.xmin - 8, xmax: gb.xmax + 8, ymin: gb.ymin - 8, ymax: gb.ymax + 8, zmin: -10, zmax: 10 };
  const g = Grid.around(gs.xmin, gs.ymin, gs.xmax, gs.ymax, 0.18, 8), { center: gH, cons: gK } = rasterizeMesh(gp, g);
  const gctx = { grid: g, Hc: gH, Hk: gK, meshPos: gp, partPos: gp, stock: gs, modelBox: gb, machine: { rapidFeed: 3000 } };
  const T = Object.assign(defaultTool('flat', 3.175), { fluteLength: 17, stickout: 30 }), prof = toolProfile(T), R = prof.R;
  const o = Object.assign(defaultOp('adaptive', T), { stepdown: 3, optimalLoad: 1, stockRadial: 0.3, stockAxial: 0.3, finish: true, finishWalls: true, finishFloors: true, finishStepdown: 4, finishStepover: 3, finishSteepOnly: true, finishStockRadial: 0, finishStockAxial: 0, finishThick: true, bottomMode: 'model' });
  const gS0 = initialStock(g, gs), r = await computeOperation(gctx, o, T, gS0.slice());
  const S = gS0.slice(); new StockSim(g, S, prof).run(r.moves, [r.moves[1], r.moves[2], r.moves[3]]);
  // erreichbar mit dem Schaftfräser: Spitzenhöhe D = höchstes Modell im Fräserkreis, Ziel = kleinstes D, das die Zelle trifft
  const { nx, ny, h } = g, rc = Math.ceil(R / h), off = [];
  for (let b = -rc; b <= rc; b++) for (let a = -rc; a <= rc; a++) if ((a * h) ** 2 + (b * h) ** 2 <= R * R) off.push(b * nx + a);
  const Hm = new Float32Array(nx * ny); for (let q = 0; q < Hm.length; q++) Hm[q] = Math.max(gH[q], 0);
  const filt = (src, mx) => { const out = new Float32Array(nx * ny); for (let j = rc; j < ny - rc; j++) for (let i = rc; i < nx - rc; i++) { const q = j * nx + i; let v = mx ? -1e9 : 1e9; for (const d of off) { const w = src[q + d]; if (mx ? w > v : w < v) v = w; } out[q] = v; } return out; };
  const Id = filt(filt(Hm, true), false), rest = (q) => S[q] - Math.max(Id[q], Hm[q]);
  let top = 0, wall = 0;
  for (let j = rc + 2; j < ny - rc - 2; j++) for (let i = rc + 2; i < nx - rc - 2; i++) {
    const q = j * nx + i; if (!(rest(q) > 0.1)) continue;
    // nicht mitzählen: Rand der Innenrundung (Fräserradius) und einzelne Treppenzellen an schrägen Wänden (Rasterrauschen)
    let edge = false; for (const d of [-1, 1, -nx, nx, -nx - 1, -nx + 1, nx - 1, nx + 1]) if (Id[q + d] > Hm[q + d] + 0.05) edge = true;
    let nb = 0; for (const d of [-1, 1, -nx, nx]) if (rest(q + d) > 0.1) nb++;
    if (edge || nb < 2) continue;
    if (Hm[q] > 5.9) top++; else wall++;
  }
  const mq = new MeshQuery(gp, Object.assign({}, prof, { R: R - 0.002 })), m = r.moves;
  let gouge = 0;
  for (let i = STRIDE; i < m.length; i += STRIDE) { if (m[i] === MOVE.RAPID || m[i] >= MOVE.THREAD) continue; const s = Math.max(1, Math.ceil(Math.hypot(m[i + 1] - m[i - STRIDE + 1], m[i + 2] - m[i - STRIDE + 2]) / 0.1));
    for (let q = 1; q <= s; q++) { const t = q / s; if (mq.drop(m[i - STRIDE + 1] + (m[i + 1] - m[i - STRIDE + 1]) * t, m[i - STRIDE + 2] + (m[i + 2] - m[i - STRIDE + 2]) * t) > m[i - STRIDE + 3] + (m[i + 3] - m[i - STRIDE + 3]) * t + 0.001) { gouge++; break; } } }
  ok(top * h * h <= 0.5, `dünne Gabelzinken: oben geschlichtet (Rest ${(top * h * h).toFixed(2)} mm², vorher ~12)`);
  ok(wall * h * h <= 1.5, `Innenecke Arm/Zinke: Wand ganz geschlichtet (Rest ${(wall * h * h).toFixed(2)} mm², vorher ~33)`);
  ok(gouge === 0, `dünne Gabelzinken: nie ins Modell (${gouge})`);
}
process.exit(fails ? 1 : 0);
