// Fase: Kanten finden, Fasengröße, Stopp vor Wänden, Innenkanten, Kugelfräser in mehreren Bahnen, Rohmaterial, Bereich,
// G-Code. Prüfteil: Grundplatte mit Durchbruch, freistehender Zapfen, Absatz mit höherem Turm direkt an der Kante,
// sehr niedrige Stufe.
import { Grid, rasterizeMesh, NEG } from '../src/core/grid.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock, StockSim } from '../src/core/stocksim.js';
import { chamferAllowance, chamferPlan, chamferEdgeList } from '../src/core/chamfer.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';
import { runPost } from '../src/core/post.js';
import { carveraAir } from '../src/core/posts.js';
import { parseGcode } from '../src/core/gcode.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
function box(out, x0, y0, z0, x1, y1, z1) {
  const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  const f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  for (const t of f) for (const i of t) out.push(...v[i]);
}
const o = [];
// Grundplatte 70 × 45 × 5 mit Durchbruch 12 × 10 (x 4..16, y 30..40) aus vier Streifen
box(o, 0, 0, 0, 70, 30, 5); box(o, 0, 40, 0, 70, 45, 5); box(o, 0, 30, 0, 4, 40, 5); box(o, 16, 30, 0, 70, 40, 5);
box(o, 8, 8, 0, 26, 24, 12);          // Zapfen A, Oberseite 12
box(o, 35, 5, 0, 60, 25, 9);          // Absatz B, Oberseite 9
box(o, 35, 5, 0, 44, 13, 16);         // Turm T auf B, bündig mit B vorne und links (Oberseite 16)
box(o, 30, 32, 0, 50, 42, 5.2);       // niedrige Stufe (0,2 hoch) auf der Platte
const pos = new Float32Array(o);
const stock = { type: 'box', xmin: -2, ymin: -2, zmin: 0, xmax: 72, ymax: 47, zmax: 16 };
const grid = Grid.around(-2, -2, 72, 47, 0.05, 6);
const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: { xmin: 0, ymin: 0, zmin: 0, xmax: 70, ymax: 45, zmax: 16 }, machine: { rapidFeed: 3000 } };
// fertig geschruppt und geschlichtet: Rohteil = Modell
const Sfin = new Float32Array(grid.n); for (let k = 0; k < grid.n; k++) Sfin[k] = Hc[k] > NEG / 2 ? Hc[k] : NEG;
const cell = (x, y) => Math.floor((y - grid.y0) / grid.h) * grid.nx + Math.floor((x - grid.x0) / grid.h);
const cx = (x) => grid.x0 + (Math.floor((x - grid.x0) / grid.h) + 0.5) * grid.h;

async function run(tool, tweak = {}, Sin = Sfin) {
  const op = Object.assign(defaultOp('chamfer', tool, 'alu'), tweak);
  const r = await computeOperation(ctx, op, tool, Sin.slice());
  const S = Sin.slice(), sim = new StockSim(grid, S, toolProfile(tool));
  if (r.moves.length) sim.run(r.moves, [r.moves[1], r.moves[2], r.moves[3]]);
  return { r, S, op, events: sim.events };
}
// Abweichung vom Modell außerhalb der erlaubten Fase (so wie „Ergebnis prüfen“ rechnet)
function gouge(S, allow, prof) {
  const A = chamferAllowance(grid, Hc, allow, prof), tol = Math.max(0.02, grid.h * 0.3);
  let n = 0, mx = 0, at = null;
  for (let k = 0; k < grid.n; k++) { if (Hc[k] <= NEG / 2 || S[k] <= NEG / 2) continue; const d = Hc[k] - S[k] - A[k]; if (d > tol) { n++; if (d > mx) { mx = d; at = [grid.cx(k % grid.nx).toFixed(2), grid.cy((k / grid.nx) | 0).toFixed(2)]; } } }
  return { n, mx, at };
}

// --- 1. Fasenfräser 90°, Fase 0,5 mm
const cham = Object.assign(defaultTool('chamfer', 6), { angle: 90, tipDiameter: 0.5, fluteLength: 6, shankDiameter: 6 });
{
  const { r, S, op, events } = await run(cham);
  const I = r.info;
  console.log(`  Kanten ${I.edges}, Schnitt ${(I.cutLen / 1000).toFixed(2)} m, gestoppt ${I.stops}× (${I.stopLen.toFixed(1)} mm), niedrig ${I.lowLen.toFixed(1)} mm, Zeit ${r.stats.timeMin.toFixed(1)} min, ${r.calcMs} ms`);
  console.log('  Hinweise: ' + (r.warnings.join(' | ') || '-'));
  ok(op.chamferAngle === 45 && I.mode === 'single' && I.passes === 1, `Winkel vom Fräser übernommen (45°), eine Bahn je Kante (${I.mode}, ${I.passes})`);
  const zs = new Set(); for (let q = 0; q < r.moves.length; q += STRIDE) if (r.moves[q] === MOVE.CUT) zs.add(Math.round(r.moves[q + 3] * 1000) / 1000);
  // Spitzenabstand 0,2 an ALLEN Kanten gleich (Wunsch 13.11.2026: gleiche Fase überall, auch wenn der echte Fräser etwas
  // abweicht) – auch am Absatz vor dem Turm, wo ein tieferer Abstand nur ein paar Zehntel mehr Kante fasen würde
  ok([...zs].sort((a, b) => a - b).join(' ') === '4.3 8.3 11.3 15.3', `Schnitthöhen überall = Kante − 0,5 − Spitzenabstand 0,2 (${[...zs].sort((a, b) => a - b).join(' ')})`);
  ok(!r.warnings.some(w => /an allen Kanten|anderen Spitzenabstand/.test(w)), 'kein anderer Spitzenabstand, kein Hinweis dazu');
  // Fasengröße am Zapfen A (Kante x = 8 bei y = 16): Fasenfläche z = 12 − 0,5 + (x − 8) … außen an der Kante
  let maxErr = 0;
  for (const x of [8.2, 8.3, 8.4]) { const want = 12 - 0.5 + (cx(x) - 8); maxErr = Math.max(maxErr, Math.abs(S[cell(x, 16)] - want)); }
  ok(maxErr < 0.06, `Fase am Zapfen 0,5 × 45° (Abweichung ${maxErr.toFixed(3)} mm)`);
  ok(Math.abs(S[cell(8.7, 16)] - 12) < 0.01, 'Oberseite neben der Fase unberührt');
  // Durchbruch (Innenkante bei x = 16, y = 35 auf der Platte z = 5)
  ok(Math.abs(S[cell(16 + 0.25, 35)] - (5 - 0.5 + (cx(16.25) - 16))) < 0.06, 'Innenkante am Durchbruch gefast');
  // Absatz B vorne (y = 5) läuft gegen den Turm (x 35..44): weit weg gefast, am Turm gestoppt, Turm unberührt
  ok(S[cell(52, 5.1)] < 9 - 0.3, 'Absatz vorne: Kante gefast (weit weg vom Turm)');
  ok(Math.abs(S[cell(44.3, 5.1)] - 9) < 0.01, 'Absatz vorne: am Turm gestoppt (Kante dort scharf)');
  let towerHit = 0; for (let y = 5.7; y < 12.3; y += 0.1) for (let x = 35.7; x < 43.3; x += 0.1) if (S[cell(x, y)] < 16 - 0.01) towerHit++;
  let towerWall = 0; for (let z = 0; z < 1; z++) for (let y = 5.7; y < 12.3; y += 0.1) if (S[cell(44.03, y)] < 9 - 0.01) towerWall++;
  ok(towerHit === 0 && towerWall === 0, `Turm: Oberseite nur an der Kante gefast, Absatz vor der Turmwand unberührt (${towerHit}, ${towerWall})`);
  ok(I.stops >= 2, `Stopp vor der Turmwand erkannt (${I.stops}×)`);
  ok(I.lowLen > 1, `zu niedrige Stufe (0,2 mm) übersprungen (${I.lowLen.toFixed(1)} mm)`);
  ok(Math.abs(S[cell(40, 32.1)] - 5.2) < 0.01, 'niedrige Stufe unberührt');
  const gg = gouge(S, I.chamferAllow, toolProfile(cham));
  ok(gg.n === 0, `keine Verletzung außerhalb der Fase (${gg.n} Zellen, max ${gg.mx.toFixed(3)} bei ${gg.at})`);
  ok(!events.some(e => e.type === 'eilgang'), 'kein Eilgang im Material');
  // G-Code (Carvera Air) zurücklesen und nachsimulieren: trägt dasselbe ab
  const origin = [stock.xmin, stock.ymin, stock.zmax];
  const post = runPost(carveraAir, { name: 'Fase', origin, stockHeight: stock.zmax - stock.zmin, zRef: 'Stock Top', ops: [{ name: 'Fase', tool: cham, moves: r.moves, rpm: op.rpm, coolant: 'off' }] }, {});
  const pg = parseGcode(post.text, { safeZ: 30 });
  const Sg = Sfin.slice();
  for (const seg of pg.segments) {
    if (!seg.tool) continue;
    const mvs = pg.moves.slice(seg.start * STRIDE, seg.end * STRIDE);
    for (let q = 0; q < mvs.length; q += STRIDE) { mvs[q + 1] += origin[0]; mvs[q + 2] += origin[1]; mvs[q + 3] += origin[2]; }
    new StockSim(grid, Sg, toolProfile(cham)).run(mvs, [0, 0, 30]);
  }
  let diff = 0; for (let k = 0; k < grid.n; k++) if (Math.abs(Sg[k] - S[k]) > 0.01) diff++;
  ok(pg.errors.length === 0 && diff < 20, `G-Code gelesen (${pg.errors.length} Fehler), Nachsimulation = Bahnen (${diff} Zellen abweichend), ${post.text.split('\n').length} Zeilen`);
}

// --- 2. Kugelfräser: mehrere Bahnen, Rautiefe eingehalten
{
  const ball = Object.assign(defaultTool('ball', 3.175), { fluteLength: 12, shankDiameter: 3.175 });
  const { r, S } = await run(ball, { chamferAngle: 45, chamferDepth: 0.8, scallop: 0.02 });
  const I = r.info;
  console.log(`  Kugel: ${I.passes} Bahnen je Kante, Rautiefe ${I.scallop.toFixed(3)} mm, ${r.calcMs} ms`);
  ok(I.mode === 'multi' && I.passes >= 3 && I.scallop <= 0.0205, `Kugelfräser: ${I.passes} Bahnen, Rautiefe ${I.scallop.toFixed(3)} ≤ 0,02`);
  let maxErr = 0;
  for (const x of [8.2, 8.4, 8.6]) { const want = 12 - 0.8 + (cx(x) - 8); maxErr = Math.max(maxErr, Math.abs(S[cell(x, 16)] - want)); }
  ok(maxErr < 0.07, `Fase 0,8 × 45° mit Kugelfräser (Abweichung ${maxErr.toFixed(3)} mm)`);
  const gg = gouge(S, I.chamferAllow, toolProfile(ball));
  ok(gg.n === 0, `Kugel: keine Verletzung außerhalb der Fase (${gg.n} Zellen, max ${gg.mx.toFixed(3)} bei ${gg.at})`);
}

// --- 3. Fasenfräser 90° für eine 30°-Fase (Winkel weicht ab): mehrere Bahnen; Plan im Schnitt
{
  const plan = chamferPlan(cham, toolProfile(cham), { chamferDepth: 0.5, chamferAngle: 30, scallop: 0.01 });
  ok(plan.mode === 'multi' && plan.passes.length >= 2 && plan.scallop <= 0.0105, `Fasenfräser 90° für 30°: ${plan.passes.length} Bahnen, Rautiefe ${plan.scallop.toFixed(3)}`);
  const big = chamferPlan(cham, toolProfile(cham), { chamferDepth: 5, chamferAngle: 45, tipOffset: 0.2 });
  ok(big.notes.some(n => n.k === 'tooBig') && big.c < 3, `zu große Fase wird auf den Kegel begrenzt (${big.c.toFixed(2)} mm)`);
  const deep = chamferPlan(cham, toolProfile(cham), { chamferDepth: 1, chamferAngle: 45, depthPasses: 3, tipOffset: 0.2 });
  ok(deep.passes.length === 3 && Math.abs(deep.passes[2].dz + 1.2) < 1e-9, 'Tiefe in 3 Durchgängen');
}

// --- 4. Rohteil noch voll: „Teil gilt als fertig bearbeitet“ an fast trotzdem wie am fertigen Teil;
// aus (Standard seit 05.12.2026: Rohteil der Operationen davor zählt) nirgends fasen (Fräser würde ins volle Material fahren)
{
  const S0 = initialStock(grid, stock);
  const cuts = (r) => { let n = 0; for (let q = 0; q < r.moves.length; q += STRIDE) if (r.moves[q] === MOVE.CUT) n++; return n; };
  ok(defaultOp('chamfer', cham, 'alu').assumeMachined === false, 'Standard: Fase rechnet mit dem Rohteil der Operationen davor');
  const { r: rf } = await run(cham);
  const { r: ra, events: eva } = await run(cham, { assumeMachined: true }, S0);
  // An-/Abfahren nach dem echten Rohteil: kein Eilgang hinunter ins noch stehende Rohteil (bis 03.12.2026 nach min(S, Modell))
  ok(!eva.some(e => e.type === 'eilgang'), `volles Rohteil, als fertig angenommen: kein Eilgang im Rohteil (${eva.filter(e => e.type === 'eilgang').length})`);
  ok(cuts(ra) === cuts(rf) && Math.abs(ra.info.cutLen - rf.info.cutLen) < 1 && !ra.warnings.some(w => w.includes('Rohmaterial')), `volles Rohteil, als fertig angenommen: gleiche Fase wie am fertigen Teil (${cuts(ra)} / ${cuts(rf)} Schnitte)`);
  const { r } = await run(cham, {}, S0);
  ok(cuts(r) === 0 && r.warnings.some(w => w.includes('Rohmaterial')), `volles Rohteil, Standard (Annahme aus): keine Fase, Hinweis (${cuts(r)} Schnitte)`);
}

// --- Überlappung (03.12.2026): genau so viel mm über den Anfang hinaus – vorher eine ganze (vereinfachte) Seite
{
  const { r: r0 } = await run(cham, { overlap: 0 }), { r: r1 } = await run(cham, { overlap: 1 }), { r: r3 } = await run(cham, { overlap: 3 });
  const d1 = r1.info.cutLen - r0.info.cutLen, d3 = r3.info.cutLen - r0.info.cutLen, loops = Math.round(d3 / 3);
  ok(loops >= 1 && Math.abs(d1 - loops) < 0.05 * loops + 0.01 && Math.abs(d3 - 3 * loops) < 0.05 * loops + 0.01, `Überlappung 1 / 3 mm: +${d1.toFixed(2)} / +${d3.toFixed(2)} mm Schnitt bei ${loops} geschlossenen Kanten`);
}

// --- 5. Bereich: Rechteck um den Zapfen ausgespart; nur Außenkanten
{
  const { S } = await run(cham, { boundary: { shapes: [{ type: 'rect', mode: 'exclude', x0: 5, y0: 5, x1: 29, y1: 27 }], faces: [], facesEx: [], containment: 'center', offset: 0 } });
  ok(Math.abs(S[cell(8.2, 16)] - 12) < 0.01 && S[cell(52, 5.1)] < 8.8, 'ausgesparter Zapfen bleibt scharf, Rest gefast');
  const { S: S2 } = await run(cham, { innerEdges: false });
  ok(Math.abs(S2[cell(16.25, 35)] - 5) < 0.01 && S2[cell(8.2, 16)] < 11.8, 'Innenkanten aus: Durchbruch bleibt scharf, Zapfen gefast');
}

// --- 6. Kanten im Bild wählen: Liste, manuell, abwählen, Oberkante „Tiefe ab Modell oben“
{
  const op0 = defaultOp('chamfer', cham, 'alu');
  const L = chamferEdgeList(ctx, op0, cham);
  const top12 = L.filter(e => e.kind === 'flat' && Math.abs(e.Q[2] - 12) < 1e-6);
  ok(top12.length === 4 && top12.every(e => e.auto.every(v => v)), `Zapfen oben: 4 einzelne Kanten (an den Ecken geteilt), alle automatisch gefast (${top12.length})`);
  const front = top12.find(e => Math.abs(e.mid[1] - 8) < 0.05 && Math.abs(e.mid[0] - 17) < 0.5);
  ok(!!front, `Mitte der vorderen Zapfenkante (${front && front.mid.join(' ')})`);
  const tall = L.filter(e => e.kind === 'flat' && Math.abs(e.Q[2] - 16) < 1e-6);
  ok(tall.length >= 2, `Turm oben: Kanten in der Liste (${tall.length})`);
  // manuell: nur die vordere Zapfenkante
  const { S, r } = await run(cham, { edgeMode: 'manual', edgePick: [front.mid] });
  ok(S[cell(17, 8.1)] < 11.8 && Math.abs(S[cell(8.1, 16)] - 12) < 0.01 && Math.abs(S[cell(26.1 - 0.2, 16)] - 12) < 0.01 && Math.abs(S[cell(52, 5.1)] - 9) < 0.01,
    `manuell: nur die angeklickte Kante gefast (vorne ${S[cell(17, 8.1)].toFixed(2)}, links ${S[cell(8.1, 16)].toFixed(2)}, Absatz ${S[cell(52, 5.1)].toFixed(2)}) – ${r.info.edges} Stück`);
  const { r: r0 } = await run(cham, { edgeMode: 'manual', edgePick: [] });
  ok(!r0.moves.length && r0.warnings.some(w => w.includes('noch keine Kante')), 'manuell ohne Wahl: nichts gefräst, Hinweis');
  // automatisch, vordere Zapfenkante abgewählt
  const { S: S2 } = await run(cham, { edgeSkip: [front.mid] });
  ok(Math.abs(S2[cell(17, 8.1)] - 12) < 0.01 && S2[cell(8.1, 16)] < 11.8 && S2[cell(52, 5.1)] < 8.8, 'abgewählte Kante bleibt scharf, die anderen gefast');
  // Oberkante 5 mm unter Modell oben (16 – 5 = 11): Zapfen (12) und Turm (16) nicht, Absatz (9) gefast
  const { S: S3 } = await run(cham, { topMode: 'modelTop', topDepth: 5 });
  ok(Math.abs(S3[cell(17, 8.1)] - 12) < 0.01 && S3[cell(52, 5.1)] < 8.8, `Oberkante „Tiefe ab Modell oben“ 5 mm: nur Kanten darunter gefast (Zapfen ${S3[cell(17, 8.1)].toFixed(2)}, Absatz ${S3[cell(52, 5.1)].toFixed(2)})`);
  // dazu gewählt außerhalb des Höhenbereichs
  const { S: S4 } = await run(cham, { topMode: 'modelTop', topDepth: 5, edgePick: [front.mid] });
  ok(S4[cell(17, 8.1)] < 11.8 && Math.abs(S4[cell(8.1, 16)] - 12) < 0.01, 'dazu gewählte Kante über dem Höhenbereich wird trotzdem gefast');
}

// --- 7. Schmaler Absatz (1 mm) vor einer Wand: mit wenig Spitzenabstand stieße der Kegel oben an die Wand – tiefer
// eintauchen (höher am Kegel schneiden), dann passt es; die Wand bleibt unberührt (wie Bohrung Ø22 mit Senkung Ø24)
{
  const q = [];
  box(q, 0, 0, 0, 40, 10, 2);          // Boden vorne (tief)
  box(q, 0, 10, 0, 40, 11, 10);        // Absatz 1 mm breit, Oberseite 10, Kante bei y = 10
  box(q, 0, 11, 0, 40, 30, 15);        // Wand 1 mm hinter der Kante, bis 15 hoch
  const P = new Float32Array(q), g2 = Grid.around(-2, -2, 42, 32, 0.05, 6), R2 = rasterizeMesh(P, g2);
  const c2 = { grid: g2, Hc: R2.center, Hk: R2.cons, meshPos: P, stock: { type: 'box', xmin: -2, ymin: -2, zmin: 0, xmax: 42, ymax: 32, zmax: 15 }, modelBox: { xmin: 0, ymin: 0, zmin: 0, xmax: 40, ymax: 30, zmax: 15 }, machine: { rapidFeed: 3000 } };
  const Sf = new Float32Array(g2.n); for (let k = 0; k < g2.n; k++) Sf[k] = R2.center[k] > NEG / 2 ? R2.center[k] : NEG;
  const op = Object.assign(defaultOp('chamfer', cham, 'alu'), { chamferDepth: 0.6, tipOffset: 0.2, edgeMode: 'manual', edgePick: [[20, 10, 10]] });
  const r = await computeOperation(c2, op, cham, Sf.slice());
  const S = Sf.slice(); if (r.moves.length) new StockSim(g2, S, toolProfile(cham)).run(r.moves, [r.moves[1], r.moves[2], r.moves[3]]);
  const at = (x, y) => S[Math.floor((y - g2.y0) / g2.h) * g2.nx + Math.floor((x - g2.x0) / g2.h)];
  let wall = 0; for (let x = 2; x < 38; x += 0.5) for (const y of [11.03, 11.3, 12]) wall = Math.max(wall, 15 - at(x, y));
  ok(!r.warnings.some(w => w.includes('vor einer Wand')) && at(20, 10.05) < 9.6 && wall < 0.01, `schmaler Absatz vor Wand: gefast (Kante ${at(20, 10.05).toFixed(2)}), Wand unberührt (${wall.toFixed(3)} mm)`);
}

// --- 8. Gleicher Spitzenabstand an allen Kanten (Wunsch 13.11.2026, Pleuel: „verschiedene Fasen, obwohl nur eine Größe
// ausgewählt ist“): am Modell gibt jeder Abstand dieselbe Fase, am echten Fräser (Winkel/Spitze etwas anders) nicht.
// a) schmaler Absatz vor einer Wand (nur tief ganz frei) + freistehender Block: beide gleich tief, Hinweis
// b) Block auf einem Sockel 0,6 mm darunter (nur flach ganz frei) + Absatz: keiner passt für beide → Block flach,
//    nur der Absatz weicht ab, eigener Hinweis
// c) nur der Block: eingestellter Abstand, kein Hinweis
{
  const mk = (sockel) => {
    const q = [];
    box(q, 0, 0, 0, 40, 10, 2);          // Boden vorne (tief)
    box(q, 0, 10, 0, 40, 11, 10);        // Absatz 1 mm breit, Oberseite 10, Kante bei y = 10
    box(q, 0, 11, 0, 40, 30, 15);        // Wand 1 mm hinter der Kante, bis 15 hoch
    if (sockel) box(q, 46, 1, 0, 66, 19, 7.4);
    box(q, 50, 5, 0, 62, 15, 8);         // Block 12 × 10, Oberseite 8
    const P = new Float32Array(q), g2 = Grid.around(-2, -2, 68, 32, 0.05, 6), R2 = rasterizeMesh(P, g2);
    const c2 = { grid: g2, Hc: R2.center, Hk: R2.cons, meshPos: P, stock: { type: 'box', xmin: -2, ymin: -2, zmin: 0, xmax: 68, ymax: 32, zmax: 15 }, modelBox: { xmin: 0, ymin: 0, zmin: 0, xmax: 66, ymax: 30, zmax: 15 }, machine: { rapidFeed: 3000 } };
    const Sf = new Float32Array(g2.n); for (let k = 0; k < g2.n; k++) Sf[k] = R2.center[k] > NEG / 2 ? R2.center[k] : NEG;
    return { g2, c2, Sf };
  };
  const zsOf = (r) => { const m = new Map(); for (let q2 = 0; q2 < r.moves.length; q2 += STRIDE) if (r.moves[q2] === MOVE.CUT) { const z = +r.moves[q2 + 3].toFixed(3), x = r.moves[q2 + 1]; m.set(x > 45 ? 'block' : 'absatz', z); } return m; };
  const base = { chamferDepth: 0.5, tipOffset: 0.2, edgeMode: 'manual' };
  const both = [[20, 10, 10], [56, 5, 8], [56, 15, 8], [50, 10, 8], [62, 10, 8]];
  {
    const { g2, c2, Sf } = mk(false);
    const r = await computeOperation(c2, Object.assign(defaultOp('chamfer', cham, 'alu'), base, { edgePick: both }), cham, Sf.slice());
    const zs = zsOf(r);
    ok(zs.get('absatz') - 10 === zs.get('block') - 8 && zs.get('block') < 7.3 - 0.05, `a) Absatz und Block gleich tief unter der Kante (${zs.get('absatz')} / ${zs.get('block')})`);
    ok(r.warnings.some(w => /Spitzenabstand an allen Kanten/.test(w)), 'a) Hinweis: Spitzenabstand an allen Kanten geändert');
    const S = Sf.slice(); new StockSim(g2, S, toolProfile(cham)).run(r.moves, [r.moves[1], r.moves[2], r.moves[3]]);
    const at = (x, y) => S[Math.floor((y - g2.y0) / g2.h) * g2.nx + Math.floor((x - g2.x0) / g2.h)];
    const wOf = (x, y0, dy, z) => { for (let s2 = 0; s2 < 1.2; s2 += 0.01) if (at(x, y0 + dy * s2) >= z - 0.01) return s2; return 9; };
    const wA = wOf(20, 10, 1, 10), wB = wOf(56, 15, -1, 8);
    ok(Math.abs(wA - wB) < 0.08 && Math.abs(wB - 0.5) < 0.08, `a) Fasenbreite gleich: Absatz ${wA.toFixed(2)}, Block ${wB.toFixed(2)} (soll 0,5)`);
  }
  {
    const { c2, Sf } = mk(true);
    const r = await computeOperation(c2, Object.assign(defaultOp('chamfer', cham, 'alu'), base, { edgePick: both }), cham, Sf.slice());
    const zs = zsOf(r);
    ok(zs.get('block') >= 7.4 - 1e-6 && zs.get('absatz') < 9.3 - 0.05, `b) Block flach über dem Sockel (${zs.get('block')}), nur der Absatz tiefer (${zs.get('absatz')})`);
    ok(r.warnings.some(w => /1 Kante\(n\) \(Höhe 10\) brauchen einen anderen Spitzenabstand/.test(w)), 'b) Hinweis: eine Kante mit anderem Spitzenabstand');
  }
  {
    const { c2, Sf } = mk(false);
    const r = await computeOperation(c2, Object.assign(defaultOp('chamfer', cham, 'alu'), base, { edgePick: both.slice(1) }), cham, Sf.slice());
    ok(!r.warnings.some(w => /an allen Kanten|anderen Spitzenabstand/.test(w)) && zsOf(r).get('block') === 7.3, 'c) nur Block: eingestellter Abstand, kein Hinweis');
  }
}

// --- 9. Spitze mit leicht abgesenkter Oberseite (Grabsteinschild 05.12.2026): Im Netz sinkt die Oberseite an der Spitze
// um 0,01 mm (schmale, schräge Dreiecke). Vorher brach die waagerechte Kante dort ab, der Teil für schräge Kanten fuhr die
// Spitze mit bis zu 8 Bahnen (je eigenes Anfahren) und stieß mit dem Schaft an. Jetzt: eine Bahn, keine schräge Kante.
{
  const q = [], tri = (a, b, c) => q.push(...a, ...b, ...c);
  const A = [0, 0], B = [20, -3], C = [20, 3], D = [3, -0.45], E = [3, 0.45], zt = 5, zA = 4.99;
  const T = (p, z) => [p[0], p[1], z];
  tri(T(A, zA), T(D, zt), T(E, zt)); tri(T(D, zt), T(B, zt), T(C, zt)); tri(T(D, zt), T(C, zt), T(E, zt));   // Oberseite
  tri(T(A, 0), T(C, 0), T(B, 0));                                                                                // Unterseite
  const wall = (P0, z0, P1, z1) => { tri(T(P0, 0), T(P1, 0), T(P1, z1)); tri(T(P0, 0), T(P1, z1), T(P0, z0)); };
  wall(A, zA, D, zt); wall(D, zt, B, zt); wall(B, zt, C, zt); wall(C, zt, E, zt); wall(E, zt, A, zA);
  const P = new Float32Array(q), g2 = Grid.around(-4, -6, 24, 6, 0.05, 6), R2 = rasterizeMesh(P, g2);
  const c2 = { grid: g2, Hc: R2.center, Hk: R2.cons, meshPos: P, stock: { type: 'box', xmin: -4, ymin: -6, zmin: 0, xmax: 24, ymax: 6, zmax: 5 }, modelBox: { xmin: 0, ymin: -3, zmin: 0, xmax: 20, ymax: 3, zmax: 5 }, machine: { rapidFeed: 3000 } };
  const Sf = new Float32Array(g2.n); for (let k = 0; k < g2.n; k++) Sf[k] = R2.center[k] > NEG / 2 ? R2.center[k] : NEG;
  const tool = Object.assign(defaultTool('chamfer', 3.175), { angle: 90, tipDiameter: 0.5, fluteLength: 3.175, shankDiameter: 3.175 });
  const op = Object.assign(defaultOp('chamfer', tool, 'holz'), { chamferDepth: 0.3, tipOffset: 0.2 });
  const r = await computeOperation(c2, op, tool, Sf.slice());
  const L = chamferEdgeList(c2, op, tool);
  const S = Sf.slice(), sim = new StockSim(g2, S, toolProfile(tool)); sim.run(r.moves, [r.moves[1], r.moves[2], r.moves[3]]);
  let near = Infinity, zs = new Set();
  for (let k = 0; k < r.moves.length; k += STRIDE) if (r.moves[k] === MOVE.CUT) { near = Math.min(near, Math.hypot(r.moves[k + 1], r.moves[k + 2])); zs.add(r.moves[k + 3].toFixed(3)); }
  ok(!L.some(e => e.kind === '3d' && e.auto.some(Boolean)), `Spitze: keine schräge Kante neben der waagerechten (${L.filter(e => e.kind === '3d').length} schräge)`);
  ok(r.info.passes === 1 && zs.size === 1, `Spitze: eine Bahn auf einer Höhe (Bahnen ${r.info.passes}, Höhen ${[...zs].join(' ')})`);
  ok(!sim.events.some(e => e.type === 'schaft'), 'Spitze: Schaft frei');
  ok(near < 2.5, `Spitze: Fase reicht bis nah an die Spitze (${near.toFixed(2)} mm)`);
}

console.log(fails ? `\n${fails} FEHLER` : '\nAlle Prüfungen bestanden.');
process.exit(fails ? 1 : 0);
