// 4-Achs am Verdichterrad (T28, Ø60, Schaufeln an einer Rückscheibe, Nabenbohrung Ø6) – nur wenn die Datei da ist.
// Geprüft: 3+1 ohne Fehlalarm „Eilgang im Material“ (Hohlräume, die andere Seiten schon ausgeräumt haben, sind frei),
// Flanken fahren die Nabenbohrung nicht an.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseSTL } from '../src/core/importers.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { defaultRotary, rotSetup, defaultRotOp, computeRotOp, verifyRot } from '../src/core/rotjob.js';
import { finishFlanks } from '../src/core/flank4.js';
import { STRIDE, MOVE, partDist } from '../src/core/toolpath.js';
import { rotLoadQ } from '../src/core/rotjob.js';
import { checkGouge, toolBodyParts, VOL_UNIT } from '../src/core/rotary.js';   // cutV zählt ganzzahlig in 1/VOL_UNIT mm³

let fails = 0, adapt = null;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const file = process.env.FW_TURBO || path.join(os.homedir(), '3D Modelle', 'OBJ', 'SW3dPS-turbo_t28_T28_Comp_Wheelflat.stl');
if (!fs.existsSync(file)) { console.log('Verdichterrad nicht gefunden – übersprungen.'); process.exit(0); }
const b = fs.readFileSync(file), pos = parseSTL(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)).pos;
const rot = { axis: 'x', diameter: 61, stockRight: 0.5, stockLeft: 12, chuckD: 70, holderD: 16, accuracy: 0.2 };
const T2 = Object.assign(defaultTool('flat', 3.175), { id: 't2', number: 2, fluteLength: 12, shankDiameter: 3.175, stickout: 18 });
const T5 = Object.assign(defaultTool('ball', 3.175), { id: 't5', number: 5, fluteLength: 12, shankDiameter: 3.175, stickout: 18 });
{
  const env = rotSetup(pos, Object.assign(defaultRotary(pos, 'x'), rot));
  const op = Object.assign(defaultRotOp('rotRough', T2, 'alu'), { id: 'r' });
  const r = await computeRotOp(env, op, T2, env.map);
  const v = verifyRot(env, [{ id: 'r', ver: 1, name: '3+1', type: 'rotRough', tool: T2, moves: r.moves, A: r.A }]);
  ok(v.gouge === 0 && !v.events.length, `3+1: Modell frei, kein Eilgang im Material, Mutter/Futter frei (${v.events.map(e => e.type).join(',') || 'keine Ereignisse'}, ${r.stats.timeMin.toFixed(0)} min)`);
}
{
  const env = rotSetup(pos, Object.assign(defaultRotary(pos, 'x'), rot));
  const op = Object.assign(defaultRotOp('rotFlank', T5, 'alu'), { stepover: 1, flankMode: 'plane' });
  const fl = finishFlanks({ pos: env.pl.pos, map: null, r0: env.r0, tool: T5, holderD: env.holderD }, op, toolProfile(T5));
  let bore = 0; for (let i = 0; i < fl.skipPts.length; i += 3) if (Math.hypot(fl.skipPts[i + 1], fl.skipPts[i + 2]) < 3.5) bore++;
  ok(bore === 0, `Flanken: Nabenbohrung (r 3) wird nicht angefahren (${bore} Punkte dort)`);
}
{
  // Projekt Turbo_Wheelflat: Adaptiv T2, Zustellung 2, quer 0,3, Haltesteg links Ø2. Früher wuchs an der Naht (x −3,5)
  // eine Spitze, die der Schlusslauf auf einmal abfräste (11-fach), und der Schlusslauf ging in Lücken und in der Nut am
  // Steg bis 18 mm tief. Jetzt: jede einzelne Bewegung höchstens 1,3-fach der eingestellten Abtragsrate.
  const env = rotSetup(pos, Object.assign(defaultRotary(pos, 'x'), rot));
  const op = Object.assign(defaultRotOp('rotAdaptive', T2, 'alu'), { feed: 830, optimalLoad: 0.3, stepdown: 2, fineStep: 2, stockRadial: 0.1, stockAxial: 0.1, holdWeb: true, holdSide: 'left', holdDia: 2 });
  const r = await computeRotOp(Object.assign({ pos: env.pl.pos }, env), op, T2, env.map);
  const prof = toolProfile(T2), q = rotLoadQ(op, prof), map = env.map.clone(), mv = r.moves, A = r.A;
  map.cutV = 0;
  let worst = 0, over = 0, px = mv[1], py = mv[2], pz = mv[3], pa = A[0];
  for (let k = 1; k < A.length; k++) {
    const o = k * STRIDE, x = mv[o + 1], y = mv[o + 2], z = mv[o + 3], a = A[k];
    const n = Math.max(1, Math.ceil(Math.hypot(x - px, y - py, z - pz) / 0.1), Math.ceil(Math.abs(a - pa) * Math.PI / 180 * Math.max(Math.hypot(y, z), 1) / 0.1)), v0 = map.cutV;
    for (let s = 1; s <= n; s++) { const u = s / n, zs = pz + (z - pz) * u; if (zs < map.r0) map.stamp(prof, px + (x - px) * u, py + (y - py) * u, zs, (pa + (a - pa) * u) * Math.PI / 180); }
    const L = partDist(px, py, pz, pa, x, y, z, a, prof.R), t = mv[o];
    if (t !== MOVE.RAPID && t !== MOVE.PLUNGE && L > 0.05) { const ratio = (map.cutV - v0) / VOL_UNIT / (L / mv[o + 4]) / q; if (ratio > worst) worst = ratio; if (ratio > 1.3) over += L; }
    px = x; py = y; pz = z; pa = a;
  }
  ok(worst < 1.5 && over < 5, `Adaptiv (Projekt): jede Bewegung ≤ ${worst.toFixed(2).replace('.', ',')} × eingestellte Last, über 1,3-fach ${over.toFixed(1)} mm Weg (${r.stats.timeMin.toFixed(0)} min)`);
  ok(!r.warnings.some(w => /trotzdem/.test(w)), 'Adaptiv (Projekt): kein Hinweis „trotzdem bis …-fach“');
  adapt = { env, map: (() => { const m = env.map.clone(); m.run(r.moves, r.A, prof); return m; })() };
}
{
  // Flanken am Projekt (Kugel Ø3,175, Bahnabstand 0,25, „ganz herum, Ring für Ring“). Die Schaufeln hängen an Rückscheibe und
  // Nabe: Früher wurde daraus ein Ring quer zur Achse um alle Schaufeln samt Nabe (~600 Rückzüge), dann am Fuß offene Linien
  // entlang der Schaufel. Jetzt: Schichten gleichen Abstands über der Nabe – geschlossene Ringe um jede Schaufel; wo er nicht
  // herum kann, seitenweise. Rückscheibe und Nabe fährt die Flanke nicht ab.
  const { env, map } = adapt, prof = toolProfile(T5);
  const op = Object.assign(defaultRotOp('rotFlank', T5, 'alu'), { stepover: 0.25, pointStep: 0.15, flankLoop: 'ring', feed: 500 });
  const r = await computeRotOp(Object.assign({ pos: env.pl.pos }, env), op, T5, map.clone());
  let up = 0, onPlate = 0, n = r.A.length; const plateBins = new Set();
  for (let k = 1; k < n; k++) { const o = k * STRIDE; if (r.moves[o] === MOVE.RAPID && r.moves[o + 3] > env.r0 + 1) up++; }
  // Kugelmitten im Teil: keine Bahn um den Rand der Rückscheibe (x −25…−24, r 30) – nur an den 12 Hinterkanten (Ring um die Kante)
  const ctr = (k) => { const o = k * STRIDE, a = -r.A[k] * Math.PI / 180, z = r.moves[o + 3] + prof.R; return [r.moves[o + 1], Math.cos(a) * r.moves[o + 2] - Math.sin(a) * z, Math.sin(a) * r.moves[o + 2] + Math.cos(a) * z]; };
  for (let k = 0; k < n; k++) if (r.moves[k * STRIDE] === MOVE.CUT) { const c = ctr(k); if (c[0] < env.xPartL + 1.2 && Math.hypot(c[1], c[2]) > 30.3) { onPlate++; plateBins.add(Math.floor((Math.atan2(c[2], c[1]) + Math.PI) / (Math.PI / 36))); } }
  const g = checkGouge(r.moves, r.A, env.pl.pos, prof, 0.01, 0.25, toolBodyParts(prof, T5, env.holderD));
  ok(r.info.mode === 'hub', `Flanken (Projekt): automatisch Ringe um jede Schaufel über der Nabe (${r.info.mode})`);
  ok(up < 950, `Flanken (Projekt, mit Nabe): ${up} Eilgänge oben (Schaufeln allein ~660, Ringe quer zur Achse ~600 – unten an der Nabe kommt er bei 4-Achs nicht um die Kanten; der Grund in engen Kanälen setzt mehrmals an), ${r.stats.timeMin.toFixed(0)} min`);
  ok(plateBins.size <= 24, `Flanken (Projekt): kein Umlauf um die Rückscheibe (${onPlate} Punkte am Rand, nur in ${plateBins.size} von 72 Winkelbereichen = an den Hinterkanten)`);
  ok(g.ok, `Flanken (Projekt): Modell nicht verletzt (max ${(g.worst || 0).toFixed(4)} mm)`);
}
process.exit(fails ? 1 : 0);
