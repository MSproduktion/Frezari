// Verteiltes Abfahren der 4-Achs-Rohteilkarte (radpar.js, seit 04.12.2026): Mit gemeinsamem Speicher übernimmt jeder
// Kern Fenster aus Scheiben der Karte. Geprüft: bitgenau dasselbe wie der Reihe nach – Karte (R, Lücken), Zähler,
// Eilgang-Meldung, Lastprüfung und ganze 4-Achs-Operationen – mit 1 und mit 3 Hilfs-Workern.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseOBJ } from '../src/core/importers.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';
import { setRadPar, limitLoad } from '../src/core/rotary.js';
import { nodeRadPar } from './nodepool.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const here = path.dirname(fileURLToPath(import.meta.url));
const buf = fs.readFileSync(path.join(here, 'data', 'impeller.obj'));
const pos = () => parseOBJ(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)).pos;
const J = await import('../src/core/rotjob.js');
const same = (a, b) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false; return true; };

const T1 = Object.assign(defaultTool('flat', 3.175), { id: 't1', number: 1, fluteLength: 12, shankDiameter: 3.175, stickout: 18 });
const T2 = Object.assign(defaultTool('ball', 2), { id: 't2', number: 2, fluteLength: 12, shankDiameter: 3.175, stickout: 18 });
const par1 = await nodeRadPar(1), par3 = await nodeRadPar(3);

// 1. map.run direkt: Zickzack quer durchs Rundmaterial (Schnitt, Eintauchen, ein Eilgang durchs Material) bei mehreren A
const path1 = () => {
  const mv = [], A = [];
  const put = (t, x, y, z, a, f = 800) => { mv.push(t, x, y, z, f); A.push(a); };
  put(MOVE.RAPID, -40, -30, 30, 0, 0);
  for (const a of [0, 37, 90, 211]) {
    for (let k = 0; k < 12; k++) { const x = -38 + k * 2.6, z = 22 - (k % 4) * 3; put(MOVE.PLUNGE, x, -30, z, a, 300); put(MOVE.CUT, x, 30, z - 1.5, a); put(MOVE.CUT, x + 1.2, -30, z, a); }
    put(MOVE.RAPID, -20, 0, 18, a, 0);   // Eilgang durchs Material (soll gemeldet werden)
    put(MOVE.RAPID, -20, 0, 35, a, 0);
  }
  put(MOVE.CUT, -30, 0, 10, 300, 600);   // Bewegung mit Drehung
  return { moves: Float64Array.from(mv), A: Float64Array.from(A) };
};
for (const [T, name] of [[T1, 'Schaftfräser'], [T2, 'Kugelfräser']]) {
  const prof = toolProfile(T), { moves, A } = path1();
  setRadPar(null);
  const env0 = J.rotSetup(pos(), J.defaultRotary(pos()));
  const m0 = env0.map.clone(), e0 = m0.run(moves, A, prof);
  for (const [par, n] of [[par1, 1], [par3, 3]]) {
    setRadPar(par);
    const m1 = env0.map.clone(), shared = m1.R.buffer instanceof SharedArrayBuffer, e1 = m1.run(moves, A, prof);
    ok(shared && same(m0.R, m1.R) && same(m0.G0, m1.G0) && same(m0.G1, m1.G1) && m0.deep === m1.deep && m0.maxCut === m1.maxCut,
      `${name}, ${n} Hilfs-Worker: Karte bitgenau gleich (Abtrag ${(env0.map.volume() - m1.volume()).toFixed(0)} mm³, tiefe Zellen ${m1.deep})`);
    ok(e0.rapidIn > 0 && e0.rapidIn === e1.rapidIn && JSON.stringify(e0.rapidAt) === JSON.stringify(e1.rapidAt), `${name}, ${n} Hilfs-Worker: Eilgang im Material gleich gemeldet (${e1.rapidIn}, Bewegung ${e1.rapidAt?.[4]})`);
    // Lastprüfung (Volumen je Stück, Vorschub, Eilgang → Verbindung)
    setRadPar(null); const l0 = limitLoad(env0.map.clone(), moves, A, prof, 400, { fCut: 800 });
    setRadPar(par); const l1 = limitLoad(env0.map.clone(), moves, A, prof, 400, { fCut: 800 });
    ok(same(l0.moves, l1.moves) && same(l0.A, l1.A) && l0.len === l1.len && l0.slowed === l1.slowed && l0.slowed > 0, `${name}, ${n} Hilfs-Worker: Lastprüfung bitgenau gleich (${l1.moves.length / STRIDE} Bewegungen, ${l1.slowed} Eilgang-Stücke gebremst)`);
  }
}

// 2. ganze 4-Achs-Operationen im Bereich X −30 … −12 (kurz): der Reihe nach = verteilt
const reg = { regionAuto: false, xFrom: -30, xTo: -12, depthLimit: true, maxDepth: 5 };
const ops = [['rotRough', T1, { sides: 4, stepdown: 4 }], ['rotAdaptive', T1, {}], ['rotRoughSim', T1, {}], ['rotRadial', T2, { stepover: 1.2, stockAxial: 0.3, stepdown: 1.5 }]];
for (const [type, T, extra] of ops) {
  const res = [];
  for (const par of [null, par1, par3]) {
    setRadPar(par);
    const env = J.rotSetup(pos(), J.defaultRotary(pos()));
    const t0 = Date.now();
    const r = await J.computeRotOp(env, Object.assign(J.defaultRotOp(type, T), extra, reg), T, env.map);
    res.push({ r, ms: Date.now() - t0 });
  }
  const [a, b, c] = res;
  ok(a.r.moves.length > 0 && same(a.r.moves, b.r.moves) && same(a.r.moves, c.r.moves) && same(a.r.A, b.r.A) && same(a.r.A, c.r.A) && JSON.stringify(a.r.warnings) === JSON.stringify(c.r.warnings),
    `${type}: Bahnen bitgenau gleich (${a.r.moves.length / STRIDE} Bewegungen; der Reihe nach ${(a.ms / 1000).toFixed(1)} s, 1 Hilfs-Worker ${(b.ms / 1000).toFixed(1)} s, 3: ${(c.ms / 1000).toFixed(1)} s)`);
}
setRadPar(null); par1.terminate(); par3.terminate();
process.exit(fails ? 1 : 0);
