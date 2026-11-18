// Schruppen 3+1 mit Schlichtrunde (seit 14.11.2026): Nutzer maß die Bolzenbohrung Ø6 eines Kolbens (eine Seite, A 90°,
// Aufmaß 0) zu klein. Ursache: 3+1 schruppt im Raster der Einrichtung (0,2 mm) – Ø5,86 statt 6. Mit „Schlichten“ werden
// die Wände je Seite exakt am Modell gefräst. Geprüft: Maß mit/ohne Schlichten, Aufmaß nach Schlichten, nur Schlichten,
// beide aus, Hinweis, keine Verletzung der Bohrungswand.
import fs from 'node:fs';
import { rotSetup, computeRotOp, defaultRotOp, defaultRotary, verifyRot } from '../src/core/rotjob.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';
import { fitCircle2, faceAxis } from '../src/core/rotary.js';
import { defaultTool } from '../src/core/tools.js';
const occtimportjs = (await import('../node_modules/occt-import-js/dist/occt-import-js.js')).default;

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const occt = await occtimportjs();
const res0 = occt.ReadStepFile(new Uint8Array(fs.readFileSync(new URL('./data/kolben.step', import.meta.url))), { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.0005, angularDeflection: 0.25 });
const tri = [], faceOf = []; for (const m of res0.meshes) { const p = m.attributes.position.array, ix = m.index.array; const fo = new Int32Array(ix.length / 3).fill(-1); m.brep_faces.forEach((f, fi) => { for (let t = f.first; t <= f.last; t++) fo[t] = fi; }); for (let t = 0; t < ix.length / 3; t++) { faceOf.push(fo[t]); for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) tri.push(p[ix[t * 3 + k] * 3 + c]); } }
const pos = Float32Array.from(tri);
const tool = Object.assign(defaultTool('flat', 3.175), { id: 't2', fluteLength: 12, stickout: 18, shankDiameter: 3.175 });
const R = tool.diameter / 2;
const rot = Object.assign(defaultRotary(pos, 'z'), { diameter: 26, stockRight: 0, stockLeft: 12 });
const base = { sides: 1, angleStart: 90, stepdown: 2, optimalLoad: 0.3, stockRadial: 0, stockAxial: 0, depthLimit: true, maxDepth: 6, rampAngle: 10, rpm: 13000, feed: 500 };
ok((d => d.finish === false && d.rough === true && d.finishSteepOnly === true && d.finishStockRadial === 0)(defaultRotOp('rotRough', tool)), 'Vorgabe: Schlichten aus, Schruppen an, nur Wände/Böden, Aufmaß 0');
// Bohrung: Mitte und Radius in Maschinenlage bei A 90° (Kreis durch die Wandpunkte nahe der Bahn)
async function run(extra) {
  const env = rotSetup(pos, rot);
  const op = Object.assign(defaultRotOp('rotRough', tool), base, extra);
  const r = await computeRotOp(env, op, tool, env.map);
  return { r, env };
}
// gefräster Ø an der Bohrungswand zwischen Z 7,5 und 12: an jeder Höhe schneidet jede Fräserlage, deren Spitze darunter liegt
function boreDia(mv, cx, cy, zz) {
  let best = 0;
  for (let k = 0; k < mv.length; k += STRIDE) { if (mv[k] === MOVE.RAPID) continue; const z = mv[k + 3]; if (z > zz || zz - z > tool.fluteLength) continue; const d = Math.hypot(mv[k + 1] - cx, mv[k + 2] - cy); if (d < 2.9) best = Math.max(best, d + R); }
  return 2 * best;
}
// Bohrungsmitte aus dem Modell (A 90°: Maschine = Rx(90°)·Teil)
const { env: e0 } = await run({ finish: false });
// Bolzenbohrung = CAD-Fläche: rund, Achse quer zur Kolbenachse, kleinster Kreis; Punkte in Maschinenlage bei A 90°
const P = e0.pl.pos; let pts = [];
for (const fi of new Set(faceOf)) {
  const ts = []; faceOf.forEach((f, t) => { if (f === fi) ts.push(t); });
  const T = new Float32Array(ts.length * 9); ts.forEach((t, i) => { for (let k = 0; k < 9; k++) T[i * 9 + k] = P[t * 9 + k]; });
  const fa = faceAxis(T); if (!fa || fa.kind !== 'round' || Math.abs(fa.dir[0]) > 0.01) continue;
  const q = []; for (let i = 0; i < T.length; i += 3) q.push([T[i], -T[i + 2]]);   // Maschine bei A 90°: y = −z_Teil
  const c = fitCircle2(q); if (c && Math.abs(c.r - 3) < 0.05 && c.c[1] * 0 === 0 && (!pts.length || c.r < fitCircle2(pts).r) && T.some((v, i) => i % 3 === 1 && v > 5)) pts = q;
}
const fc = fitCircle2(pts), mx = fc.c[0], my = fc.c[1];
const rr = pts.map(q => Math.hypot(q[0] - mx, q[1] - my)), rMod = fc.r;
ok(Math.abs(rMod - 3) < 0.01, `Modell: Bolzenbohrung Ø ${(2 * rMod).toFixed(3)} bei X ${mx.toFixed(2)}`);
const zs = [8, 9.5, 11, 12];
const dias = async (extra) => { const { r } = await run(extra); return { r, d: zs.map(z => boreDia(r.moves, mx, my, z)) }; };
const A = await dias({ finish: false });
ok(Math.max(...A.d) < 5.95 && A.r.warnings.some(w => /Raster der Einrichtung/.test(w)), `nur Schruppen: Ø ${A.d.map(v => v.toFixed(3)).join(' / ')} (zu klein, wie gemessen) und Hinweis „Schlichten einschalten“`);
const B = await dias({ finish: true });
ok(B.d.every(v => Math.abs(v - 2 * rMod) < 0.02) && !B.r.warnings.some(w => /Raster der Einrichtung/.test(w)), `mit Schlichten: Ø ${B.d.map(v => v.toFixed(3)).join(' / ')} (Modell ${(2 * rMod).toFixed(3)})`);
// rundum gemessen (je 2° der größte gefräste Radius): Die Bohrung ist überall innerhalb 0,02 mm am Modell und nie zu groß.
// (Der Wert oben ist der beste Punkt; rundum fehlen wegen der Dreiecke des STEP-Netzes bis etwa 0,017 mm im Ø.)
{
  const mv = B.r.moves, NB = 180, bin = new Float64Array(NB);
  for (let k = STRIDE; k < mv.length; k += STRIDE) { if (mv[k] === MOVE.RAPID || Math.max(mv[k + 3], mv[k - STRIDE + 3]) > 9) continue;
    for (let q = 0; q <= 20; q++) { const u = q / 20, x = mv[k - STRIDE + 1] + (mv[k + 1] - mv[k - STRIDE + 1]) * u, y = mv[k - STRIDE + 2] + (mv[k + 2] - mv[k - STRIDE + 2]) * u, d = Math.hypot(x - mx, y - my); if (d < 2.9) { const b = Math.floor((Math.atan2(y - my, x - mx) + Math.PI) / (2 * Math.PI) * NB) % NB; bin[b] = Math.max(bin[b], d + R); } } }
  const lo = 2 * Math.min(...bin), hi = 2 * Math.max(...bin);
  ok(lo > 2 * rMod - 0.025 && hi < 2 * rMod + 0.003, `Bohrung rundum: Ø ${lo.toFixed(3)} … ${hi.toFixed(3)} (Modell ${(2 * rMod).toFixed(3)})`);
}
ok(B.r.moves.length / STRIDE < 5000, `Schlichten nur Wände/Böden: ${B.r.moves.length / STRIDE} Bewegungen (Rundungen machen Umfang/Flanken)`);
// keine Verletzung: keine Fräserlage tiefer in der Wand als das Modell
let over = 0; for (let k = 0; k < B.r.moves.length; k += STRIDE) { if (B.r.moves[k] === MOVE.RAPID) continue; const z = B.r.moves[k + 3]; if (z < 7.4 || z > 12.5) continue; const d = Math.hypot(B.r.moves[k + 1] - mx, B.r.moves[k + 2] - my); if (d < 2.9) over = Math.max(over, d + R - Math.max(...rr)); }
ok(over < 0.005, `Schlichten verletzt die Bohrungswand nicht (größtes Übermaß ${over.toFixed(4)} mm)`);
const C = await dias({ finish: true, finishStockRadial: 0.05 });
ok(C.d.every(v => Math.abs(v - (2 * rMod - 0.1)) < 0.02), `Aufmaß nach Schlichten 0,05: Ø ${C.d.map(v => v.toFixed(3)).join(' / ')}`);
const D = await dias({ rough: false, finish: true });
ok(D.d.every(v => Math.abs(v - 2 * rMod) < 0.02), `nur Schlichten (Schruppen aus): Ø ${D.d.map(v => v.toFixed(3)).join(' / ')}`);
const { r: E } = await run({ rough: false, finish: false });
ok(E.moves.length === 0 && E.warnings.some(w => /beide aus/.test(w)), 'Schruppen und Schlichten aus: keine Bahn, Hinweis');
// gleiche Drehzahl, kein Werkzeugwechsel: keine Drehzahl-Bewegung in der Bahn, A bleibt 90
ok(![...Array(B.r.moves.length / STRIDE).keys()].some(i => B.r.moves[i * STRIDE] === MOVE.SPINDLE) && B.r.A.every(a => a === 90), 'Schlichten mit gleicher Drehzahl, A bleibt 90°');
// Spannmutter: Mit kurzer Ausspannlänge (7 mm, Rohteil-Radius 13, Tiefe 9) darf auch die Schlichtrunde die Mutter nicht
// ins Material fahren (vor dem 14.11.2026 abends: 379 Stellen, Mutter bis 2 mm im Modell – nur das Schruppen hielt die Grenze)
{
  const t7 = Object.assign({}, tool, { fluteLength: 8, stickout: 7 });
  const env = rotSetup(pos, rot), op = Object.assign(defaultRotOp('rotRough', t7), base, { maxDepth: 9, finish: true });
  const r = await computeRotOp(env, op, t7, env.map);
  const v = verifyRot(rotSetup(pos, rot), [{ name: 'S', type: 'rotRough', tool: t7, moves: r.moves, A: r.A, op }]);
  const r0 = await computeRotOp(rotSetup(pos, rot), Object.assign({}, op, { finish: false }), t7, rotSetup(pos, rot).map);
  const fin = r.moves.length > r0.moves.length + 50 * STRIDE;
  ok(fin && v.perOp[0].holder === 0 && v.perOp[0].gouge === 0 && !v.events.some(e => e.type === 'futter'), `kurze Ausspannlänge: Schlichtrunde hält die Mutter-Grenze (Mutter an ${v.perOp[0].holder} Stellen im Material, Verletzung ${v.perOp[0].gouge.toFixed(3)} mm)`);
  ok(r.warnings.some(w => /Schlichten: Die Spannmutter begrenzt/.test(w)), 'Hinweis: Spannmutter begrenzt das Schlichten');
  ok(!B.r.warnings.some(w => /Spannmutter begrenzt/.test(w)), 'normale Ausspannlänge: kein Mutter-Hinweis');
}
console.log(fails ? `\n${fails} FEHLER` : '\nSchruppen 3+1 mit Schlichten: alles bestanden.');
process.exit(fails ? 1 : 0);
