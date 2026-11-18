// 4-Achs-Bearbeitung (A um X) am Impeller: Schruppen 3+1, Vorschlichten, Schlichten Umfang + Flanken, Abstechen,
// Carvera-G-Code. Geprüft: keine Verletzung des Modells (Eindringtiefe), kein Eilgang im Material, Schaft/Spannmutter
// berühren kein Material, Abdeckung, Abstich, G-Code zurückgelesen = Bahnen, Nachsimulation aus dem G-Code.
// Für die Testdauer gröbere Werte als in der Praxis (Bahnabstände); FW_FULL=1 rechnet mit Praxiswerten.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseOBJ } from '../src/core/importers.js';
import { Grid, rasterizeMesh } from '../src/core/grid.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';
import { runPost } from '../src/core/post.js';
import { carveraAir } from '../src/core/posts.js';
import { parseGcode } from '../src/core/gcode.js';
import { StockSim } from '../src/core/stocksim.js';
import { finishFlanks } from '../src/core/flank4.js';
import { placeOnAxis, RadMap, verifyIndexed, roughIndexed, finishRadial, parting, checkGouge, ballCoverage, surfaceSamples, rotaryStats, toolBodyParts } from '../src/core/rotary.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const FULL = !!process.env.FW_FULL;
const here = path.dirname(fileURLToPath(import.meta.url));
const file = process.env.FW_IMPELLER || path.join(here, 'data', 'impeller.obj');
const buf = fs.readFileSync(file);
const pl = placeOnAxis(parseOBJ(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)).pos, 'z', false, -0.5);
ok(Math.abs(pl.xmax + 0.5) < 1e-6 && Math.abs(pl.xmin + 38.5) < 1e-3 && pl.rmax < 26.7, `Impeller auf der Achse: x ${pl.xmin.toFixed(2)} … ${pl.xmax.toFixed(2)}, r max ${pl.rmax.toFixed(2)}`);

const r0 = 27, map = new RadMap(-60, 0, 0.1, 1440, r0);
const T1 = Object.assign(defaultTool('flat', 3.175), { number: 1, fluteLength: 12, shankDiameter: 3.175, stickout: 18 });
const T2 = Object.assign(defaultTool('ball', 2), { number: 2, fluteLength: 12, shankDiameter: 3.175, stickout: 18 });
const P1 = toolProfile(T1), P2 = toolProfile(T2);
const parts1 = toolBodyParts(P1, T1), parts2 = toolBodyParts(P2, T2);
const env = { pos: pl.pos, map, xPartL: pl.xmin, xPartR: pl.xmax, h: FULL ? 0.1 : 0.2 };
const t0 = Date.now();

// 1. Schruppen 3+1
const opR = Object.assign(defaultOp('adaptive', T1, 'alu'), { stepdown: FULL ? 3 : 4, stockRadial: 0.3, stockAxial: 0.3, angles: FULL ? [0, 45, 90, 135, 180, 225, 270, 315] : [0, 90, 180, 270], sideDepth: 0.5, leftKeep: 0.5 });
const v0 = map.volume();
const rough = await roughIndexed(env, opR, T1, P1, computeOperation, Grid, rasterizeMesh);
console.log(`Schruppen: ${rough.parts.length} Stufen, ${(rough.moves.length / STRIDE)} Bewegungen, ${rotaryStats(rough.moves, rough.A).timeMin.toFixed(1)} min, ${((v0 - map.volume()) / 1000).toFixed(1)} cm³ – ${((Date.now() - t0) / 1000).toFixed(0)} s`);
ok(rough.moves.length > 1000, 'Schruppen erzeugt Bahnen');
const mapRough = map.clone();

// 2. Vorschlichten: Schaftfräser radial mit 0,3 mm Aufmaß, höchstens 1,5 mm je Durchgang
const semi = finishRadial({ pos: pl.pos, map, tool: T1 }, { stepover: 1.2, angStep: 1, xFrom: pl.xmin + 0.5, xTo: pl.xmax + P1.R, stockAxial: 0.3, stepdown: 1.5, feed: 600, plunge: 200 }, P1);
console.log(`Vorschlichten: ${semi.passes} Durchgänge (Rest bis ${semi.restMax.toFixed(1)} mm), ${rotaryStats(semi.moves, semi.A).timeMin.toFixed(1)} min`);
map.run(semi.moves, semi.A, P1);

// 3. Schlichten Umfang + Flanken (Kugel Ø2)
const fin = finishRadial({ pos: pl.pos, map, tool: T2 }, { stepover: FULL ? 0.3 : 0.6, angStep: 0.5, xFrom: pl.xmin + 0.5, xTo: pl.xmax + P2.R, feed: 800, plunge: 200 }, P2);
map.run(fin.moves, fin.A, P2);
const fl = finishFlanks({ pos: pl.pos, map, tool: T2 }, { rTop: 26.3, rBot: 16.1, stepover: FULL ? 0.3 : 0.8, pointStep: FULL ? 0.15 : 0.3, feed: 800, plunge: 200 }, P2);
console.log(`Schlichten: Umfang ${rotaryStats(fin.moves, fin.A).timeMin.toFixed(1)} min, Flanken ${rotaryStats(fl.moves, fl.A).timeMin.toFixed(1)} min`, fl.warnings.join(' '));
map.run(fl.moves, fl.A, P2);

// 4. Abstechen (Zugabe 0,3 mm am Teil, ganz durch)
const mapBefore = map.clone();
const pt = parting({ pos: pl.pos, map, xPartL: pl.xmin, tool: T1 }, { partAllow: 0.3, webDia: 0, stepdown: 0.5, feed: 300 }, P1);
map.run(pt.moves, pt.A, P1);
{
  const iL = Math.floor((pt.x - P1.R + 0.15 - map.x0) / map.dx), iR = Math.floor((pt.x + P1.R - 0.15 - map.x0) / map.dx);
  let through = true; for (let i = iL; i <= iR; i++) for (let j = 0; j < map.nth; j++) if (map.R[i * map.nth + j] > pt.zEnd + 0.05) through = false;
  let partSame = true; const iP = Math.floor((pl.xmin - 0.3 + 0.05 - map.x0) / map.dx);
  for (let i = iP; i < map.nx; i++) for (let j = 0; j < map.nth; j++) if (Math.abs(map.R[i * map.nth + j] - mapBefore.R[i * map.nth + j]) > 1e-4) partSame = false;
  ok(through && partSame, `Abstechen: Nut bei x ${pt.x.toFixed(2)} bis Ø ${(2 * pt.zEnd).toFixed(1)} frei, Teil (ab ${(pl.xmin - 0.3).toFixed(2)}) unberührt`);
  ok(pt.zEnd > 1 && pt.warnings.some(w => /Spannmutter/.test(w)), `Abstechen: Mutter (Ausspannlänge 18) begrenzt die Tiefe – Hinweis mit Reststeg Ø ${(2 * pt.zEnd).toFixed(1)}`);
}

// 5. Verletzung (Eindringtiefe ≥ 0,01 mm, mit Schaft und Spannmutter) je Operation
for (const [name, r, P, parts] of [['Schruppen', rough, P1, parts1], ['Vorschlichten', semi, P1, parts1], ['Umfang', fin, P2, parts2], ['Flanken', fl, P2, parts2], ['Abstechen', pt, P1, parts1]]) {
  if (name === 'Abstechen') continue;   // schneidet absichtlich links vom Teil, nie ins Modell
  const g = checkGouge(r.moves, r.A, pl.pos, P, 0.01, 0.25, parts);
  ok(g.ok, `${name}: Modell nicht verletzt (max ${g.worst.toFixed(4)} mm${g.at ? ' bei ' + g.at.map(v => v.toFixed(2)).join('/') : ''})`);
}

// 6. Nachsimulation aller Operationen am Rohteil: kein Eilgang im Material, Schaft/Mutter ohne Materialkontakt
{
  const m = new RadMap(-60, 0, 0.1, 1440, r0);
  for (const [name, r, P, parts] of [['Schruppen', rough, P1, parts1], ['Vorschlichten', semi, P1, parts1], ['Umfang', fin, P2, parts2], ['Flanken', fl, P2, parts2], ['Abstechen', pt, P1, parts1]]) {
    const ev = m.run(r.moves, r.A, P, null, parts.slice(1));
    // 3+1: Eilgänge je Seite im genauen Höhenraster prüfen (die Karte stellt Wände im gedrehten Rahmen schräg dar)
    if (name === 'Schruppen') ev.rapidIn = verifyIndexed({ map: new RadMap(-60, 0, 0.1, 1440, r0), xPartL: pl.xmin }, rough, P1, Grid, StockSim, 0.1).rapidIn;
    ok(ev.rapidIn === 0 && ev.holder === 0, `${name}: kein Eilgang im Material (${ev.rapidIn}), Schaft/Mutter frei (${ev.holder}${ev.holderAt ? ' bei ' + ev.holderAt.map(v => v.toFixed(1)).join('/') : ''})`);
  }
}

// 7. Abdeckung der Fläche (Kugel): außer an der Wurzel ohne Rundung (r < 16,2) praktisch alles fertig
{
  const S = surfaceSamples(pl.pos, 0.6, (x, y, z) => x > pl.xmin + 0.6 && Math.hypot(y, z) > 16.2);
  const all = { m: Float64Array.from([...fin.moves, ...fl.moves]), A: Float64Array.from([...fin.A, ...fl.A]) };
  const c = ballCoverage(all.m, all.A, P2.R, S);
  let ok02 = 0, big = 0; for (const v of c) { if (v <= 0.05) ok02++; if (v > 0.3) big++; }
  console.log(`Abdeckung ohne Wurzel: ${(100 * ok02 / c.length).toFixed(1)} % ≤ 0,05 mm, > 0,3 mm: ${(100 * big / c.length).toFixed(2)} %`);
  ok(ok02 / c.length > (FULL ? 0.97 : 0.9) && big / c.length < 0.01, 'Schlichten deckt die Flächen ab');
}

// 8. Carvera-G-Code: A-Achse, zurücklesen = Bahnen, Nachsimulation aus dem G-Code
{
  const ops = [['Schruppen 3+1', T1, rough], ['Vorschlichten', T1, semi], ['Schlichten Umfang', T2, fin], ['Schlichten Flanken', T2, fl], ['Abstechen', T1, pt]]
    .map(([name, tool, r]) => ({ name, tool: Object.assign({}, tool, { typeName: tool.type }), moves: r.moves, A: r.A, rpm: 12000, coolant: 'air' }));
  const job = { name: 'Impeller 4-Achs', origin: [0, 0, 0], rotary: { letter: 'A', sign: 1 }, ops };
  const out = runPost(carveraAir, job, {});
  const txt = out.text;
  fs.writeFileSync('/tmp/frezari-impeller.cnc', txt);
  ok(/G92\.4 A[\d.]+ R0/.test(txt) && /G53 G0 Z-2\./.test(txt) && /\bA-?\d/.test(txt.split('\n').filter(l => l.startsWith('G1')).join('\n')), 'G-Code: A positionieren (G53 Z-2, G92.4 … R0) und A in den Bewegungen');
  ok(!/NaN|undefined|Infinity/.test(txt) && !/G2|G3/.test(txt.split('\n').filter(l => /A-?\d/.test(l)).join('\n')), 'G-Code ohne ungültige Zahlen, keine Bögen bei Drehbewegung');
  const pg = parseGcode(txt, { safeZ: r0 + 30 });
  // Carvera Air: 4-Achs X-Versatz der Maschine (0,52 mm, 13.11.2026) steht im NC – vor Vergleich und Nachsimulation abziehen
  const xo = +((txt.match(/4-Achs X-Versatz (-?[\d.]+) mm/) || [0, '0'])[1]);
  if (xo) for (let o = 0; o < pg.moves.length; o += STRIDE) pg.moves[o + 1] -= xo;
  ok(!pg.errors.length && pg.A && pg.A.length === pg.moves.length / STRIDE, `G-Code fehlerfrei gelesen (${pg.errors.slice(0, 2).join('; ')})`);
  // je Operation (Werkzeugabschnitt) die Bahnen vergleichen: gleiche Punkte (bis auf A-Verschiebung um 360°·k)
  let maxD = 0, maxA = 0, compared = 0;
  const pts = []; for (let o = 0, k = 0; o < pg.moves.length; o += STRIDE, k++) if (pg.moves[o] !== MOVE.RAPID) pts.push([pg.moves[o + 1], pg.moves[o + 2], pg.moves[o + 3], pg.A[k]]);
  const orig = []; for (const op of ops) for (let o = 0, k = 0; o < op.moves.length; o += STRIDE, k++) if (op.moves[o] !== MOVE.RAPID) orig.push([op.moves[o + 1], op.moves[o + 2], op.moves[o + 3], op.A[k]]);
  // Reihenfolge stimmt; doppelte Punkte (modal unterdrückt) überspringen
  let j = 0;
  for (const q of pts) {
    while (j < orig.length && Math.hypot(orig[j][0] - q[0], orig[j][1] - q[1], orig[j][2] - q[2]) > 0.002) j++;
    if (j >= orig.length) break;
    const da = Math.abs(((orig[j][3] - q[3]) % 360 + 540) % 360 - 180);
    maxD = Math.max(maxD, Math.hypot(orig[j][0] - q[0], orig[j][1] - q[1], orig[j][2] - q[2])); maxA = Math.max(maxA, da); compared++; j++;
  }
  ok(compared > pts.length * 0.99 && maxD < 0.002 && maxA < 0.002, `G-Code = Bahnen: ${compared}/${pts.length} Punkte, Abweichung ${maxD.toFixed(4)} mm / ${maxA.toFixed(4)}°`);
  // Nachsimulation aus dem G-Code (je Werkzeugabschnitt mit dem passenden Fräser)
  const m2 = new RadMap(-60, 0, 0.1, 1440, r0);
  let rapidIn = 0;
  for (const seg of pg.segments) {
    const P = seg.tool === 2 ? P2 : P1;
    const ev = m2.run(pg.moves.subarray(seg.start * STRIDE, seg.end * STRIDE), pg.A.subarray(seg.start, seg.end), P, [pg.moves[seg.start * STRIDE + 1], pg.moves[seg.start * STRIDE + 2], r0 + 30, pg.A[seg.start]]);
    rapidIn += ev.rapidIn;
  }
  // gleiches Ergebnis: Strahlen, die die Fräserkante nur streifen, kippen schon durch die Rundung im G-Code (3 Stellen) –
  // deshalb Anteil abweichender Strahlen und Volumen vergleichen
  let bad = 0; for (let i = 0; i < m2.R.length; i++) if (Math.abs(m2.R[i] - map.R[i]) > 0.05) bad++;
  const dv = Math.abs(m2.volume() - map.volume());
  // Eilgänge im G-Code: jeder liegt ganz über dem Rohteil oder entspricht genau einem Eilgang der geprüften Bahnen
  // (die Bahnen sind oben exakt geprüft – Schruppen je Seite im feinen Raster). So fügt der Postprozessor nichts Ungeprüftes hinzu.
  // Eilgänge der Bahnen nach Zielpunkt einsortieren (1-mm-Zellen), dann mit Toleranz 0,005 mm / 0,01° vergleichen
  const cell = (x, y, z) => [x, y, z].map(Math.floor).join(',');
  const okRapid = new Map();
  for (const op of ops) { let px = op.moves[1], py = op.moves[2], pz = op.moves[3], pa = op.A[0]; for (let o = 0, k = 0; o < op.moves.length; o += STRIDE, k++) { const x = op.moves[o + 1], y = op.moves[o + 2], z = op.moves[o + 3], a = op.A[k]; if (op.moves[o] === MOVE.RAPID) { const c = cell(x, y, z); if (!okRapid.has(c)) okRapid.set(c, []); okRapid.get(c).push([px, py, pz, pa, x, y, z, a]); } px = x; py = y; pz = z; pa = a; } }
  const dA = (u, v) => Math.abs(((u - v) % 360 + 540) % 360 - 180);
  const near = (p0, p1) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let l = -1; l <= 1; l++) for (const r of okRapid.get(cell(p1[0] + i * 0.5, p1[1] + j * 0.5, p1[2] + l * 0.5)) || [])
    if (Math.hypot(r[0] - p0[0], r[1] - p0[1], r[2] - p0[2]) < 0.005 && Math.hypot(r[4] - p1[0], r[5] - p1[1], r[6] - p1[2]) < 0.005 && dA(r[3], p0[3]) < 0.01 && dA(r[7], p1[3]) < 0.01) return true; return false; };
  let extra = 0, extraAt = null;
  for (let o = STRIDE, k = 1; o < pg.moves.length; o += STRIDE, k++) {
    if (pg.moves[o] !== MOVE.RAPID) continue;
    const p0 = [pg.moves[o - STRIDE + 1], pg.moves[o - STRIDE + 2], pg.moves[o - STRIDE + 3], pg.A[k - 1]], p1 = [pg.moves[o + 1], pg.moves[o + 2], pg.moves[o + 3], pg.A[k]];
    if (Math.min(p0[2], p1[2]) >= r0 + 0.5) continue;                                 // über dem Rohteil
    if (p0.every((v, i) => Math.abs(v - p1[i]) < 1e-6)) continue;                     // keine Bewegung
    if (near(p0, p1)) continue;
    extra++; if (!extraAt) extraAt = [...p0, ...p1].map(v => +v.toFixed(3));
  }
  void rapidIn;
  ok(extra === 0 && bad < m2.R.length * 5e-4 && dv < 5, `Nachsimulation aus dem G-Code: keine ungeprüften Eilgänge (${extra}${extraAt ? ' ' + extraAt.join('/') : ''}), gleiches Ergebnis (${bad} von ${m2.R.length} Strahlen > 0,05 mm, Volumen ±${dv.toFixed(2)} mm³)`);
  // Vorschub-Ausgleich: reine A-Drehung um 90° bei r = 20: gewünscht 600 mm/min am Werkzeug
  const fo = carveraAir.rotaryFeed({}, 600, 0, 90, 20), arc = Math.PI / 2 * 20, fw = 90 / 360 * (2 * Math.PI * 20 + 30);
  ok(Math.abs(fw / fo - arc / 600) < 1e-9, `Vorschub mit A: Firmware braucht ${(fw / fo * 60).toFixed(2)} s = gewünschte ${(arc / 600 * 60).toFixed(2)} s`);
  console.log(`G-Code: ${txt.split('\n').length} Zeilen, gesamt ${(ops.reduce((s, o) => s + rotaryStats(o.moves, o.A).timeMin, 0)).toFixed(0)} min (geschätzt)`);
}
// 9. Schruppen simultan (Schichten, Spirale/Zeilen, nur wo Material) vom vollen Rundmaterial – und mit Bereich
{
  const J = await import('../src/core/rotjob.js');
  const env2 = J.rotSetup(parseOBJ(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)).pos, J.defaultRotary(parseOBJ(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)).pos));
  const T = Object.assign({}, T1, { id: 't1' }), parts = toolBodyParts(P1, T, env2.holderD);
  const t1 = Date.now();
  const sim = await J.computeRotOp(env2, J.defaultRotOp('rotRoughSim', T), T, env2.map);
  const m = env2.map.clone(), v0 = m.volume(), ev = m.run(sim.moves, sim.A, P1, null, parts.slice(1));
  const g = checkGouge(sim.moves, sim.A, env2.pl.pos, P1, 0.01, 0.25, parts);
  console.log(`Schruppen simultan: ${sim.stats.timeMin.toFixed(1)} min, ${((v0 - m.volume()) / 1000).toFixed(1)} cm³ – ${((Date.now() - t1) / 1000).toFixed(0)} s`);
  ok(g.ok && ev.rapidIn === 0 && ev.holder === 0 && !J.chuckHit(env2, sim.moves, sim.A, parts), `Schruppen simultan: Modell frei (${g.worst.toFixed(4)}), kein Eilgang im Material (${ev.rapidIn}), Schaft/Mutter (${ev.holder}) und Futter frei`);
  // (3+1 ist seit dem Umschlingungs-Ausgleich im Adaptiv-Kern selbst schneller: 295 → 204 min)
  ok(v0 - m.volume() > 55000 && sim.stats.timeMin < rotaryStats(rough.moves, rough.A).timeMin * 0.67, `Schruppen simultan: trägt mindestens so viel ab wie 3+1 in höchstens ⅔ der Zeit (${sim.stats.timeMin.toFixed(1)} / ${rotaryStats(rough.moves, rough.A).timeMin.toFixed(1)} min)`);
  // Bereich: X −30 … −12, höchstens 5 mm tief – außerhalb bleibt alles, nie tiefer als r0 − 5
  const reg = { regionAuto: false, xFrom: -30, xTo: -12, depthLimit: true, maxDepth: 5 };
  for (const [type, extra] of [['rotRoughSim', {}], ['rotAdaptive', {}], ['rotRough', { sides: 4, stepdown: 4 }], ['rotRadial', { stepover: 1.2, stockAxial: 0.3, stepdown: 1.5 }]]) {
    const r = await J.computeRotOp(env2, Object.assign(J.defaultRotOp(type, T), extra, reg), T, env2.map);
    const mm = env2.map.clone(); mm.run(r.moves, r.A, P1);
    let outside = 0, minR = Infinity;
    // tiefste bearbeitete Stelle: Außenradius bzw. Unterkante einer Lücke (Strahl in der Mitte durchgeschnitten)
    for (let i = 0; i < mm.nx; i++) { const x = mm.xc(i); for (let j = 0; j < mm.nth; j++) { const k = i * mm.nth + j, gap = mm.G1[k] > mm.G0[k], rr = gap ? Math.min(mm.R[k], mm.G0[k]) : mm.R[k]; if ((mm.R[k] < mm.r0 - 1e-4 || gap) && (x < reg.xFrom - 0.05 || x > reg.xTo + 0.05)) outside++; minR = Math.min(minR, rr); } }
    ok(r.moves.length > 0 && outside === 0 && minR >= mm.r0 - reg.maxDepth - 1e-3, `Bereich ${type}: außerhalb unverändert (${outside}), nie tiefer als Radius ${(mm.r0 - reg.maxDepth).toFixed(1)} (kleinster ${minR.toFixed(2)})`);
  }
}
console.log(`Rechenzeit gesamt ${((Date.now() - t0) / 1000).toFixed(0)} s`);
console.log(fails ? `\n${fails} FEHLER` : '\n4-Achs-Test bestanden.');
process.exit(fails ? 1 : 0);
void mapRough;
