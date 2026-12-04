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
      const op = Object.assign(defaultRotOp(type, T1, 'alu'), { id: type, ver: 1 }, type === 'rotAdaptive' || type === 'rotRoughSim' ? { stockRadial: 0 } : {});
      const r = await computeRotOp(E, op, T1, map); const m = map.clone(); m.run(r.moves, r.A, P1);
      out.push({ id: op.id, ver: 1, name: op.name, type, tool: T1, moves: r.moves, A: r.A, r, removed: map.volume() - m.volume() });
      time += r.stats.timeMin; map = m;
    }
    return { out, time, map };
  };
  const a = await chain(['rotAdaptive', 'rotRadial']), s = await chain(['rotRoughSim', 'rotRadial']);
  const ad = a.out[0];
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
