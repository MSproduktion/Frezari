// 4-Achs Flanken (flank4.js): Propeller (lange Tragflächenblätter entlang der Achse) und Impeller (radiale Schaufeln).
// Geprüft: Betriebsart automatisch, Modell nicht verletzt (mit Schaft und Spannmutter), ganze Blattfläche abgedeckt,
// glatte Bahn (kein Rauschen im Winkelverlauf, keine Knicke außer an den Wendepunkten), wenige Einstiche, Schnittlinien
// ohne Rundungsfehler (geschlossene Konturen), Aufruf über rotjob (Operation „rotFlank“).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseOBJ, parseSTL } from '../src/core/importers.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';
import { placeOnAxis, RadMap, checkGouge, ballCoverage, toolBodyParts, autoFlankRange } from '../src/core/rotary.js';
import { finishFlanks, prepMesh, planeSections, cylSections, autoFlankMode, sampleLoop, orderLoop, hubProfile, hubDistance } from '../src/core/flank4.js';
import { defaultRotary, rotSetup, defaultRotOp, computeRotOp, verifyRot } from '../src/core/rotjob.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const here = path.dirname(fileURLToPath(import.meta.url));
const home = os.homedir();
const load = (f) => { const b = fs.readFileSync(f), ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); return /\.obj$/i.test(f) ? parseOBJ(ab).pos : parseSTL(ab).pos; };
const propFile = process.env.FW_PROP || path.join(home, '3D Modelle', 'OBJ', '1804_PROP_130_40kmh_4°.obj');
const impFile = process.env.FW_IMPELLER || path.join(here, 'data', 'impeller.obj');
const T2 = Object.assign(defaultTool('ball', 2), { id: 't2', number: 2, fluteLength: 12, shankDiameter: 3.175, stickout: 18 }), P2 = toolProfile(T2), parts2 = toolBodyParts(P2, T2);

// Rohteil-Stand nach Schruppen/Vorschlichten (Näherung): Modell + 0,3 mm, links vom Teil voll
function stockAround(pl, r0, pre = 0.3) {
  const map = new RadMap(pl.xmin - 12, 0, 0.1, 1440, r0), nth = map.nth, M = map.R;
  M.fill(0);
  const rx = Math.ceil(pre / map.dx) + 1, pos = pl.pos;
  for (let t = 0; t < pos.length; t += 9) for (const [u, v] of [[0, 0], [1, 0], [0, 1], [.5, .5], [1 / 3, 1 / 3]]) {
    const w = 1 - u - v, x = pos[t] * w + pos[t + 3] * u + pos[t + 6] * v, y = pos[t + 1] * w + pos[t + 4] * u + pos[t + 7] * v, z = pos[t + 2] * w + pos[t + 5] * u + pos[t + 8] * v, r = Math.hypot(y, z);
    if (r < 1e-6) continue;
    let th = Math.atan2(z, y); if (th < 0) th += Math.PI * 2;
    const i = Math.floor((x - map.x0) / map.dx), j = Math.floor(th / map.dth), rj = Math.ceil(pre / r / map.dth) + 1;
    for (let ii = i - rx; ii <= i + rx; ii++) { if (ii < 0 || ii >= map.nx) continue; for (let jj = j - rj; jj <= j + rj; jj++) { const k = ii * nth + ((jj % nth) + nth) % nth; if (r + pre > M[k]) M[k] = Math.min(r0, r + pre); } }
  }
  for (let i = 0; i < map.nx; i++) if (map.x0 + i * map.dx < pl.xmin - 0.5) for (let j = 0; j < nth; j++) M[i * nth + j] = r0;
  map.dirty?.fill(1);
  return map;
}
// gleichmäßig über die Fläche verteilte Messpunkte (je ~d² mm² einer)
function samples(pos, d, keep) {
  const pts = []; let seed = 7; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let t = 0; t < pos.length; t += 9) {
    const ax = pos[t], ay = pos[t + 1], az = pos[t + 2], bx = pos[t + 3] - ax, by = pos[t + 4] - ay, bz = pos[t + 5] - az, cx = pos[t + 6] - ax, cy = pos[t + 7] - ay, cz = pos[t + 8] - az;
    const e = 0.5 * Math.hypot(by * cz - bz * cy, bz * cx - bx * cz, bx * cy - by * cx) / (d * d), n = Math.floor(e) + (rnd() < e - Math.floor(e) ? 1 : 0);
    for (let s = 0; s < n; s++) { let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; } const x = ax + bx * u + cx * v, y = ay + by * u + cy * v, z = az + bz * u + cz * v; if (!keep || keep(x, y, z)) pts.push(x, y, z); }
  }
  return Float64Array.from(pts);
}
// Kennzahlen der Bahn im Teilrahmen: Knick der Kugelmitte, Winkelschritt, zweite Differenz von A (nur gewöhnliche Schnittpunkte)
function smooth(r, R, inBlade) {
  const N = r.A.length, tg = r.tags, C = [];
  for (let k = 0; k < N; k++) { const o = k * STRIDE, a = -r.A[k] * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), y = r.moves[o + 2], z = r.moves[o + 3] + R; C.push({ t: r.moves[o], x: r.moves[o + 1], y: c * y - s * z, z: s * y + c * z, a: r.A[k] }); }
  let dAmax = 0, dd2 = [], plunges = 0, nCut = 0, at = -1;
  for (let k = 1; k < N - 1; k++) {
    if (C[k].t === MOVE.PLUNGE) plunges++;
    if (C[k].t !== MOVE.CUT || C[k - 1].t !== MOVE.CUT || C[k + 1].t !== MOVE.CUT || tg[k - 1] || tg[k] || tg[k + 1] || !inBlade(C[k].x)) continue;
    if (Math.hypot(C[k + 1].x - C[k].x, C[k + 1].y - C[k].y, C[k + 1].z - C[k].z) > 0.4) continue;   // Übergang zwischen Ringen
    nCut++;
    if (Math.abs(C[k + 1].a - C[k].a) > dAmax) { dAmax = Math.abs(C[k + 1].a - C[k].a); at = k; }
    dd2.push(Math.abs(C[k + 1].a - 2 * C[k].a + C[k - 1].a));
  }
  dd2.sort((a, b) => a - b);
  return { dAmax, dd2p99: dd2[Math.floor(dd2.length * 0.99)] ?? 0, plunges, nCut, at, ctx: at < 0 ? '' : [at - 2, at - 1, at, at + 1, at + 2].map(k => `${C[k]?.t}/${tg[k]}/${C[k]?.a.toFixed(1)}@${C[k]?.x.toFixed(2)},${C[k]?.y.toFixed(2)},${C[k]?.z.toFixed(2)}`).join(' | ') };
}

// ---------------------------------------------------------------------------------------------------------------------
// 1. Schnittlinien: exakt geschlossen, Normalen nach außen (Würfel und Propeller)
{
  const V = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]];
  const F = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];   // außen herum
  const box = Float32Array.from(F.flatMap(f => f.flatMap(i => V[i])));
  const M = prepMesh(box), L = planeSections(M, 0.37);
  ok(L.length === 1 && L[0].closed && L[0].pts.length === 9, `Würfel: ein geschlossener Schnitt (4 Seiten à 2 Dreiecke = 8 Segmente; ${L.length} Linien, ${L[0]?.pts.length} Punkte)`);
}
let pl;
if (fs.existsSync(propFile)) {
  pl = placeOnAxis(load(propFile), 'x', false, -0.5);
  const M = prepMesh(pl.pos);
  ok(!M.flipped, 'Propeller: Normalen zeigen nach außen');
  let allClosed = true, n = 0;
  for (let x = pl.xmin + 3; x < pl.xmax - 3; x += 7.3) for (const L of planeSections(M, x)) { n++; if (!L.closed) allClosed = false; }
  ok(allClosed && n > 10, `Propeller: alle ${n} Schnittlinien quer zur Achse geschlossen`);
  // Schnittlinie → Abtastpunkte: gleichmäßig, Normalen genau einmal rund (Gesamtdrehung ≈ 360°)
  const L = planeSections(M, -98.7)[0];
  let area = 0; for (let i = 0; i < L.pts.length - 1; i++) area += L.pts[i][1] * L.pts[i + 1][2] - L.pts[i + 1][1] * L.pts[i][2];
  const O = orderLoop(L, area, null, false), seq = sampleLoop(O, 0.15);
  let maxStep = 0, minStep = 1e9;
  for (let i = 1; i < seq.length; i++) { const d = Math.hypot(seq[i][0] - seq[i - 1][0], seq[i][1] - seq[i - 1][1], seq[i][2] - seq[i - 1][2]); if (seq[i][4] || seq[i - 1][4] || d < 1e-9) continue; maxStep = Math.max(maxStep, d); }
  ok(maxStep <= 0.15 * 1.8, `Abtastung: Schritt höchstens 1,8 · ds (geradlinig dünner, am Ende zusammengelegt) (${maxStep.toFixed(3)} mm)`);
  ok(Math.hypot(seq[0][0] - seq[seq.length - 1][0], seq[0][1] - seq[seq.length - 1][1], seq[0][2] - seq[seq.length - 1][2]) < 1e-6, 'Kontur beginnt und endet an derselben Kante (Abströmkante)');
}

// ---------------------------------------------------------------------------------------------------------------------
// 2. Propeller: ganze Blattfläche, glatt, ohne Verletzung
if (pl) {
  const r0 = Math.ceil(pl.rmax + 1), map = stockAround(pl, r0), R = P2.R;
  const M = prepMesh(pl.pos), ar = autoFlankRange(pl.pos, pl.rmax, R);
  ok(autoFlankMode(M, ar.rBot, ar.rTop + 0.5).mode === 'plane', 'Propeller: Betriebsart automatisch = Ringe quer zur Achse');
  const t0 = Date.now();
  const op = { rTop: ar.rTop, rBot: ar.rBot, stepover: 0.4, pointStep: 0.15, feed: 800, plunge: 200 };
  const fl = finishFlanks({ pos: pl.pos, map, r0, tool: T2 }, op, P2);
  console.log(`Propeller: ${fl.moves.length / STRIDE} Bewegungen, ${fl.passes} Ringe, ${((Date.now() - t0) / 1000).toFixed(1)} s, ${fl.warnings.join(' ')}`);
  ok(fl.mode === 'plane' && fl.passes > 300, `Ringe quer zur Achse: ${fl.passes} Ringe`);
  const g = checkGouge(fl.moves, fl.A, pl.pos, P2, 0.01, 0.25, parts2);
  ok(g.ok, `Modell nicht verletzt (max ${g.worst.toFixed(4)} mm)`);
  // Abdeckung: die Blätter (ohne Nabe und Wurzel, x −125 … −85 und −50 … −8)
  const blade = (x) => (x > -125 && x < -85) || (x > -50 && x < -8);
  const S = samples(pl.pos, 0.3, (x) => blade(x));
  const cov = ballCoverage(fl.moves, fl.A, R, S);
  let c02 = 0, c05 = 0, big = 0; for (const v of cov) { if (v <= 0.02) c02++; if (v <= 0.05) c05++; if (v > 0.3) big++; }
  console.log(`Abdeckung Blätter: ${(100 * c02 / cov.length).toFixed(2)} % ≤ 0,02 mm, ${(100 * c05 / cov.length).toFixed(2)} % ≤ 0,05 mm, > 0,3 mm: ${big}`);
  ok(c05 / cov.length > 0.995 && big === 0, `ganze Blattfläche abgedeckt (${S.length / 3} Punkte)`);
  const sm = smooth(fl, R, blade);
  console.log(`Glätte: größter Winkelschritt ${sm.dAmax.toFixed(2)}°, 2. Differenz (99 %) ${sm.dd2p99.toFixed(2)}°, ${sm.plunges} Einstiche`);
  ok(sm.dAmax <= 4.5, `Winkelverlauf glatt: kein Schritt über ${sm.dAmax.toFixed(2)}° (Pfeilhöhe der Maschinen-Geraden ≤ 0,005 mm)`);
  ok(sm.dd2p99 < 2.5, `kein Rauschen im Winkelverlauf (2. Differenz ${sm.dd2p99.toFixed(2)}°)`);
  ok(sm.plunges < 120, `Bahn reißt kaum ab: ${sm.plunges} Einstiche für ${fl.passes} Ringe`);
  // Wenden: Halbkreis statt Knick – nach jedem Ringende folgt kein 180°-Knick von zwei gewöhnlichen Punkten
  let hooks = 0, N = fl.A.length;
  for (let k = 2; k < N - 2; k++) {
    if (fl.moves[k * STRIDE] !== MOVE.CUT || fl.tags[k - 1] || fl.tags[k] || fl.tags[k + 1]) continue;
    const u = [fl.moves[k * STRIDE + 1] - fl.moves[(k - 1) * STRIDE + 1], fl.moves[k * STRIDE + 2] - fl.moves[(k - 1) * STRIDE + 2], fl.moves[k * STRIDE + 3] - fl.moves[(k - 1) * STRIDE + 3]];
    const v = [fl.moves[(k + 1) * STRIDE + 1] - fl.moves[k * STRIDE + 1], fl.moves[(k + 1) * STRIDE + 2] - fl.moves[k * STRIDE + 2], fl.moves[(k + 1) * STRIDE + 3] - fl.moves[k * STRIDE + 3]];
    const lu = Math.hypot(...u), lv = Math.hypot(...v);
    if (lu > 0.03 && lv > 0.03 && (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (lu * lv) < -0.5 && blade(fl.moves[k * STRIDE + 1])) hooks++;
  }
  ok(hooks <= fl.passes * 0.6, `Umkehrknicke (>120°) in der Blattmitte: ${hooks} bei ${fl.passes} Ringen (nur an den Ringenden)`);
  const nSkip = (fl.skipPts.length / 3) | 0;
  const inBlade = [...Array(nSkip).keys()].filter(i => blade(fl.skipPts[3 * i])).length;
  ok(inBlade === 0, `im Blatt bleibt kein Punkt unerreichbar (${inBlade}; ${nSkip} an der Nabe)`);
}

// ---------------------------------------------------------------------------------------------------------------------
// 3. Impeller (radiale Schaufeln): Betriebsart Zylinder, wie bisher gleich gute Abdeckung, glatter
{
  const plI = placeOnAxis(load(impFile), 'z', false, -0.5), M = prepMesh(plI.pos), R = P2.R;
  const ar = autoFlankRange(plI.pos, plI.rmax, R);
  ok(autoFlankMode(M, ar.rBot, ar.rTop + 0.5).mode === 'radius', 'Impeller: Betriebsart automatisch = Ringe auf Zylindern');
  const r0 = 27, map = stockAround(plI, r0);
  const fl = finishFlanks({ pos: plI.pos, map, r0, tool: T2 }, { rTop: ar.rTop, rBot: ar.rBot, stepover: 0.6, pointStep: 0.3, feed: 800, plunge: 200 }, P2);
  const g = checkGouge(fl.moves, fl.A, plI.pos, P2, 0.01, 0.25, parts2);
  ok(fl.mode === 'radius' && g.ok, `Impeller: ${fl.moves.length / STRIDE} Bewegungen, Modell nicht verletzt (max ${g.worst.toFixed(4)} mm)`);
  const S = samples(plI.pos, 0.6, (x, y, z) => { const r = Math.hypot(y, z); return r > ar.rBot + 1.7 && x > plI.xmin + 0.6; });
  const cov = ballCoverage(fl.moves, fl.A, R, S);
  let c1 = 0, big = 0; for (const v of cov) { if (v <= 0.2) c1++; if (v > 0.3) big++; }
  console.log(`Impeller Abdeckung: ${(100 * c1 / cov.length).toFixed(1)} % ≤ 0,2 mm (Bahnabstand 0,6, mit Kopfkante), > 0,3 mm: ${(100 * big / cov.length).toFixed(2)} %`);
  ok(c1 / cov.length > 0.9 && big / cov.length < 0.02, 'Impeller: Schaufelflanken abgedeckt');
  const sm = smooth(fl, R, () => true);
  ok(sm.dAmax <= 4.5 && sm.dd2p99 < 2.5, `Impeller: Winkelverlauf glatt (Schritt ${sm.dAmax.toFixed(2)}°, 2. Differenz ${sm.dd2p99.toFixed(2)}°)`);
}

// ---------------------------------------------------------------------------------------------------------------------
// 4. Über die Operation „rotFlank“ (wie im Programm): Propeller ohne getrennte Radien -> automatisch quer zur Achse
if (pl) {
  const raw = load(propFile), rot = Object.assign(defaultRotary(raw, 'x'), { axis: 'x' }), env = rotSetup(raw, rot);
  const op = Object.assign(defaultRotOp('rotFlank', T2, 'alu'), { stepover: 0.6, pointStep: 0.2 });
  ok(op.flankMode === 'auto' && op.tilt === 5, 'Vorgaben der Operation: Bahnen automatisch, Neigung 5°');
  const t0 = Date.now();
  const r = await computeRotOp(env, op, T2, env.map);
  ok(r.info.mode === 'plane' && r.stats.count > 5000 && !r.warnings.some(w => /Keine Flanken/.test(w)), `rotFlank am Propeller: ${r.stats.count} Bewegungen, ${r.stats.timeMin.toFixed(1)} min, Ringe quer zur Achse (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  const op2 = Object.assign({}, op, { flankMode: 'radius', flankAuto: false, rTop: 6.6, rBot: 4.5 });
  const r2 = await computeRotOp(env, op2, T2, env.map);
  ok(r2.info.mode === 'radius' && r2.stats.count > 100, `rotFlank mit erzwungenen Zylindern: ${r2.stats.count} Bewegungen`);
  const op3 = Object.assign({}, op, { flankMode: 'plane', flankAuto: false, flankX0: -100, flankX1: -90 });
  const r3 = await computeRotOp(env, op3, T2, env.map);
  let xa = Infinity, xb = -Infinity; for (let o = 0; o < r3.moves.length; o += STRIDE) if (r3.moves[o] === MOVE.CUT) { xa = Math.min(xa, r3.moves[o + 1]); xb = Math.max(xb, r3.moves[o + 1]); }
  ok(xa > -102 && xb < -88 && r3.stats.count > 500, `rotFlank mit Bereich X −100 … −90: Bahnen von ${xa.toFixed(1)} bis ${xb.toFixed(1)}`);
  // Flanken sind für Kugelfräser gerechnet: mit flachem Fräser ein Hinweis (sonst Streifen ohne Erklärung, 04.12.2026)
  const Tf = Object.assign({}, T2, { type: 'flat', id: 'tf' }), r4 = await computeRotOp(env, op3, Tf, env.map);
  ok(!r3.warnings.some(w => /für Kugelfräser/.test(w)) && r4.warnings.some(w => /für Kugelfräser/.test(w)), 'Flacher Fräser: Hinweis „für Kugelfräser gerechnet“, Kugel: keiner');
}

// ---------------------------------------------------------------------------------------------------------------------
// 5. Impeller über die Operation: automatisch Ringe über der Nabe – sie folgen der Nabe bis an den Fuß (die Zylinder endeten
// über der höchsten Stelle der Nabe; wo sie zur Spitze hin abfällt, blieb am Fuß ein Streifen stehen). „Nabe mitschlichten“
// fährt danach den Grund zwischen den Schaufeln ab, ohne Haken nicht.
{
  const raw = load(impFile), env = rotSetup(raw, Object.assign(defaultRotary(raw, 'z'), { axis: 'z' })), pos = env.pl.pos, R = P2.R;
  const map = stockAround(env.pl, env.r0), hd = hubDistance(hubProfile(prepMesh(pos)));
  const op = Object.assign(defaultRotOp('rotFlank', T2, 'alu'), { stepover: 0.6, pointStep: 0.3, flankLoop: 'ring' });
  ok(op.flankHub === true, 'Vorgabe: Nabe mitschlichten an');
  const run = (o) => computeRotOp(Object.assign({ pos }, env), o, T2, map.clone());
  const on = await run(op), off = await run(Object.assign({}, op, { flankHub: false })), cyl = await run(Object.assign({}, op, { flankMode: 'radius', flankHub: false }));
  const foot = samples(pos, 0.4, (x, y, z) => { const h = hd(x, Math.hypot(y, z)); return h > 0.4 && h < 1.2; });
  const floor = samples(pos, 0.4, (x, y, z) => Math.abs(hd(x, Math.hypot(y, z))) < 0.03);
  const share = (r, S, tol) => { const c = ballCoverage(r.moves, r.A, R, S); let n = 0; for (const v of c) if (v <= tol) n++; return n / c.length; };
  const fOn = share(on, foot, 0.05), fCyl = share(cyl, foot, 0.05), fOff = share(off, foot, 0.05), gOn = share(on, floor, 0.05), gOff = share(off, floor, 0.05);
  console.log(`Impeller Fuß (0,4–1,2 mm über der Nabe): Ringe über der Nabe ${(100 * fOff).toFixed(0)} % (mit Nabe ${(100 * fOn).toFixed(0)} %), Zylinder ${(100 * fCyl).toFixed(0)} %; Grund: mit Haken ${(100 * gOn).toFixed(0)} %, ohne ${(100 * gOff).toFixed(0)} % (≤ 0,05 mm)`);
  ok(on.info.mode === 'hub', `Impeller über die Operation: automatisch Ringe über der Nabe (${on.info.mode})`);
  // unter ~R über der Nabe kommt eine Kugel an der scharfen Ecke grundsätzlich nicht ganz hin (Rundung mit Radius R bleibt)
  ok(fOff >= fCyl && fOn > fCyl + 0.05, 'Impeller: Fuß der Schaufeln mindestens so nah an der Nabe wie mit Zylindern, mit Nabe näher');
  ok(gOn > 0.8 && gOff < 0.3, 'Impeller: „Nabe mitschlichten“ schlichtet den Grund, ohne Haken nicht');
  const g = checkGouge(on.moves, on.A, pos, P2, 0.01, 0.25, parts2);
  ok(g.ok, `Impeller mit Nabe: Modell nicht verletzt (max ${g.worst.toFixed(4)} mm)`);
  // ohne Schruppen davor (volles Rohteil) kommt die Mutter nicht an Nabe/Spitze: Meldung nennt den Grund
  const full = await computeRotOp(Object.assign({ pos }, env), Object.assign({}, op, { loadLimit: false }), T2, env.map);
  const isRaw = (r) => r.warnings.some(w => /unbearbeitete Rohteil/.test(w));
  ok(isRaw(full) && !isRaw(on), 'Impeller: nicht erreichte Punkte unter unbearbeitetem Rohteil werden gemeldet („vorher schruppen“), nach Schruppen nicht');
  // „Teil ist schon geschruppt“ (nur schlichten): Rohteil = Modell + Aufmaß, die Mutter kommt wieder überall hin
  const skipN = (r) => +(r.warnings.find(w => /nicht erreichbar/.test(w)) || '0').match(/^\d+/)[0];
  const pre = await computeRotOp(Object.assign({ pos }, env), Object.assign({}, op, { loadLimit: false, assumeRoughed: 0.3 }), T2, env.map);
  console.log(`Impeller volles Rohteil: ${skipN(full)} Punkte nicht erreicht, „schon geschruppt“: ${skipN(pre)}, nach Schruppen (Näherung): ${skipN(on)}`);
  ok(pre.info.pre === 0.3 && !isRaw(pre) && skipN(pre) < 0.5 * skipN(full), 'Impeller „schon geschruppt“: rechnet mit Modell + Aufmaß, Nabe/Spitze wieder erreichbar');
  const vp = verifyRot(env, [{ id: 'p', ver: 1, tool: T2, moves: pre.moves, A: pre.A, type: 'rotFlank', name: 'F', pre: 0.3 }]);
  ok(!vp.events.some(e => e.type === 'schaft') && vp.gouge === 0, `Impeller „schon geschruppt“: Prüfung mit demselben Ausgangszustand ohne Mutter-/Schaftkontakt (${vp.events.length} Ereignisse)`);
}
process.exit(fails ? 1 : 0);
