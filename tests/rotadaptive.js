// 4-Achs Adaptiv (abgewickelt) – Sicherheit und Nutzen an zwei Laufrädern:
//   Impeller (tests/data/impeller.obj, Ø54) und – falls vorhanden – Turbolader-Verdichterrad T28 (Ø59 in Ø60,
//   FW_TURBO=Pfad oder ~/3D Modelle/OBJ/T28_Verdichterrad_D59.stl).
// Geprüft wie in der Oberfläche („Ergebnis prüfen“): Modell nicht verletzt, kein Eilgang im Material, Schaft und
// Spannmutter ohne Materialkontakt, Futter frei. Dazu: die Kette Adaptiv + Vorschlichten ist schneller als
// Schruppen simultan + Vorschlichten (gleicher Endzustand: Modell + Aufmaß), und das Adaptiv hält die
// Querzustellung ein (gemessener Abtrag je mm Schnittweg).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseOBJ, parseSTL } from '../src/core/importers.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';
import { defaultRotary, rotSetup, defaultRotOp, computeRotOp, verifyRot } from '../src/core/rotjob.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const here = path.dirname(fileURLToPath(import.meta.url));
const load = (f) => { const b = fs.readFileSync(f), ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); return /\.obj$/i.test(f) ? parseOBJ(ab).pos : parseSTL(ab).pos; };
const T1 = Object.assign(defaultTool('flat', 3.175), { id: 't1', number: 1, fluteLength: 12, shankDiameter: 3.175, stickout: 18 }), P1 = toolProfile(T1);
const turbo = process.env.FW_TURBO || path.join(os.homedir(), '3D Modelle', 'OBJ', 'T28_Verdichterrad_D59.stl');
const parts = [['Impeller', path.join(here, 'data', 'impeller.obj'), 54, null]];
if (fs.existsSync(turbo)) parts.push(['Verdichterrad T28', turbo, 60, 'x']); else console.log('(Verdichterrad nicht gefunden – nur Impeller)');

for (const [name, file, dia, axis] of parts) {
  const pos = load(file), env = rotSetup(pos, Object.assign(defaultRotary(pos, axis), { diameter: dia }));
  const E = Object.assign({ pos: env.pl.pos }, env), t0 = Date.now();
  const chain = async (types) => {
    let map = env.map, time = 0; const out = [];
    for (const type of types) {
      // gleiches Aufmaß für beide (seitlich 0, radial 0,3) – sonst wäre der Endzustand verschieden (simultan lässt seit 04.12.2026
      // ohne eigenen Wert das Aufmaß auch seitlich stehen)
      const op = Object.assign(defaultRotOp(type, T1, 'alu'), { id: type, ver: 1 }, type === 'rotAdaptive' ? { stockRadial: 0 } : type === 'rotRoughSim' ? { stockRadial: 0 } : {});
      const r = await computeRotOp(E, op, T1, map); const m = map.clone(); m.run(r.moves, r.A, P1);
      out.push({ id: op.id, ver: 1, name: op.name, type, tool: T1, moves: r.moves, A: r.A, r, removed: map.volume() - m.volume() });
      time += r.stats.timeMin; map = m;
    }
    return { out, time, map };
  };
  const a = await chain(['rotAdaptive', 'rotRadial']), s = await chain(['rotRoughSim', 'rotRadial']);
  const ad = a.out[0];
  // Ausgleichslauf (gehört zum Schruppen, Standard an) und eigener Schlichtlauf (Standard aus, 04.12.2026)
  if (name === 'Impeller') {
    // Aufmaß nachprüfen: dieselbe Bahn mit einem rundum um s dickeren Fräser (Torus Ø+2s, Eckenradius s, Spitze s tiefer)
    // darf das Modell nicht berühren
    const grownGouge = (rr, sg) => { const mv = Float64Array.from(rr.moves); for (let o = 0; o < mv.length; o += STRIDE) mv[o + 3] -= sg;
      const T = Object.assign({}, T1, { type: 'bull', diameter: T1.diameter + 2 * sg, cornerRadius: sg, shankDiameter: T1.shankDiameter + 2 * sg });
      return verifyRot(E, [{ id: 'g', ver: 1, name: 'g', type: 'rotAdaptive', tool: T, moves: mv, A: rr.A, r: rr }]).perOp[0].gouge; };
    const verifyOne = (rr, op) => verifyRot(E, [{ id: op.id, ver: 1, name: op.name, type: op.type, tool: T1, moves: rr.moves, A: rr.A, r: rr }]).perOp[0];
    // Standard: Ausgleichslauf an, Schlichtlauf aus – Schrupp-Aufmaß 0,3 bleibt überall
    const opDef = Object.assign(defaultRotOp('rotAdaptive', T1, 'alu'), { id: 'def', ver: 1 });
    const rDef = await computeRotOp(E, opDef, T1, env.map);
    ok(opDef.finalPass === true && opDef.finalFinish === false && rDef.info?.finalPass && !rDef.info?.finish && grownGouge(rDef, opDef.stockAxial - 0.02) === 0,
      `${name}: Standard – Ausgleichslauf an, Schlichtlauf aus, Schrupp-Aufmaß ${opDef.stockAxial} eingehalten (Fräser rundum ${(opDef.stockAxial - 0.02).toFixed(2)} dicker berührt nichts)`);
    // Schlichtlauf mit eigenem Aufmaß 0,1 (Schruppen 0,3): 0,1 bleibt, aber nicht mehr (bei 0,15 berührt er – das eigene
    // Aufmaß wirkt wirklich); eigener Bahnabstand 0,6 und Vorschub 333: Schnitt im Schlichtlauf nie schneller
    const opFin = Object.assign(defaultRotOp('rotAdaptive', T1, 'alu'), { id: 'fin', ver: 1, finalFinish: true, finalStockRadial: 0.1, finalStockAxial: 0.1, finalStepover: 0.6, finalFeed: 333 });
    const rFin = await computeRotOp(E, opFin, T1, env.map), nF = rFin.info?.finish?.moves || 0;
    let fMax = 0; for (let k = rFin.moves.length / STRIDE - nF; k < rFin.moves.length / STRIDE; k++) if (rFin.moves[k * STRIDE] === MOVE.CUT) fMax = Math.max(fMax, rFin.moves[k * STRIDE + 4]);
    const vf = verifyOne(rFin, opFin), g08 = grownGouge(rFin, 0.08), g15 = grownGouge(rFin, 0.15);
    ok(nF > 0 && fMax > 0 && fMax <= 333 + 1e-9 && vf.gouge === 0 && vf.rapidIn === 0 && vf.holder === 0,
      `${name}: Schlichtlauf (Bahnabstand 0,6, Vorschub 333) – ${nF} Bewegungen, Schnitt höchstens ${fMax.toFixed(0)} mm/min, Modell und Spannmutter frei`);
    ok(g08 === 0 && g15 > 0, `${name}: Schlichtlauf mit eigenem Aufmaß 0,1 (Schruppen 0,3) – 0,08 frei, 0,15 berührt (${g15.toFixed(1)})`);
  }
  console.log(`${name}: Adaptiv ${ad.r.stats.timeMin.toFixed(1)} min (${(ad.removed / 1000).toFixed(1)} cm³) + Vorschlichten ${a.out[1].r.stats.timeMin.toFixed(1)} min = ${a.time.toFixed(1)} min | simultan + Vorschlichten = ${s.time.toFixed(1)} min – ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  // Prüfung wie „Ergebnis prüfen“
  const v = verifyRot(E, a.out);
  const pa = v.perOp[0];
  ok(pa.gouge === 0 && pa.rapidIn === 0 && pa.holder === 0 && !v.events.some(e => e.opName === ad.name), `${name}: Adaptiv – Modell frei, kein Eilgang im Material, Schaft/Mutter und Futter frei (${v.events.length} Ereignisse)`);
  ok(v.perOp.every(p => p.gouge === 0 && p.rapidIn === 0 && p.holder === 0) && !v.events.length, `${name}: Vorschlichten danach ebenso frei`);
  // gleicher Endzustand (Modell + Aufmaß) – Abtrag innerhalb 2 %
  const va = env.map.volume() - a.map.volume(), vs = env.map.volume() - s.map.volume();
  ok(Math.abs(va - vs) < 0.02 * vs, `${name}: gleicher Endzustand (Abtrag ${(va / 1000).toFixed(2)} / ${(vs / 1000).toFixed(2)} cm³)`);
  // (bis 04.12.2026 15 %: seitdem fährt auch das simultane Schruppen das senkrechte Hochfahren als Verbindung und ist selbst
  // ~15 % schneller; Adaptiv-Kette jetzt 12–14 % schneller)
  ok(a.time < 0.9 * s.time, `${name}: Adaptiv-Kette mindestens 10 % schneller (${a.time.toFixed(1)} statt ${s.time.toFixed(1)} min)`);
  // Querzustellung: mittlerer Abtrag je mm Schnittweg der Hauptschicht ≤ Zustelltiefe × Querzustellung (+ 10 %)
  {
    const op = defaultRotOp('rotAdaptive', T1, 'alu'), M = ad.moves, A = ad.A;
    let L = 0, px = M[1], pz = M[3], pa2 = A[0];
    for (let k = 1; k < A.length; k++) { const o = k * STRIDE; if (M[o] === MOVE.CUT) L += Math.hypot(M[o + 1] - px, M[o + 3] - pz, (A[k] - pa2) * Math.PI / 180 * M[o + 3]); px = M[o + 1]; pz = M[o + 3]; pa2 = A[k]; }
    const maxSec = op.stepdown * op.optimalLoad * 1.1;
    ok(ad.removed / L < maxSec, `${name}: mittlerer Spanquerschnitt ${(ad.removed / L).toFixed(2)} mm² ≤ ${maxSec.toFixed(2)} mm² (Zustellung × Querzustellung)`);
  }
}
console.log(fails ? `\n${fails} FEHLER` : '\n4-Achs Adaptiv bestanden.');
process.exit(fails ? 1 : 0);
