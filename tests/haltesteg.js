// 4-Achs Schruppen mit Haltesteg: neben dem Teil bleibt ein Zapfen Ø holdDia stehen (links zum Futter, rechts zum
// Reitstock), auf der anderen Seite geht es bis zur Achse. Teil: Walze Ø14 × 20 in Rundmaterial Ø20.
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { defaultRotary, rotSetup, defaultRotOp, computeRotOp, verifyRot } from '../src/core/rotjob.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const T1 = Object.assign(defaultTool('flat', 3.175), { id: 't1', number: 1, fluteLength: 12, shankDiameter: 3.175, stickout: 18 }), P1 = toolProfile(T1);
// Walze entlang z, Ø14, z 0..20
const pos = [];
{ const n = 64, r = 7, P = (k) => [r * Math.cos(k * 2 * Math.PI / n), r * Math.sin(k * 2 * Math.PI / n)];
  for (let k = 0; k < n; k++) { const [a, b] = P(k), [c, d] = P(k + 1);
    pos.push(a, b, 0, c, d, 0, a, b, 20, c, d, 0, c, d, 20, a, b, 20, 0, 0, 0, c, d, 0, a, b, 0, 0, 0, 20, a, b, 20, c, d, 20); } }
const P = new Float32Array(pos);
// größter Radius des Rohteils in x-Streifen [xa, xb]
const rMax = (map, xa, xb) => { let m = 0; for (let i = 0; i < map.nx; i++) { const x = map.x0 + (i + 0.5) * map.dx; if (x < xa || x > xb) continue; for (let j = 0; j < map.nth; j++) m = Math.max(m, map.R[i * map.nth + j]); } return m; };
const rMin = (map, xa, xb) => { let m = Infinity; for (let i = 0; i < map.nx; i++) { const x = map.x0 + (i + 0.5) * map.dx; if (x < xa || x > xb) continue; for (let j = 0; j < map.nth; j++) m = Math.min(m, map.R[i * map.nth + j]); } return m; };

for (const type of ['rotAdaptive', 'rotRoughSim', 'rotRough']) {
  for (const side of ['left', 'right']) {
    const env = rotSetup(P, Object.assign(defaultRotary(P, 'z'), { diameter: 20, stockLeft: 15, stockRight: side === 'right' ? 10 : 0.5 }));
    const op = Object.assign(defaultRotOp(type, T1, 'alu'), { id: 'a', holdWeb: true, holdSide: side, holdDia: 6 });
    const r = await computeRotOp(env, op, T1, env.map), m = env.map.clone(); m.run(r.moves, r.A, P1);
    const v = verifyRot(env, [{ id: 'a', ver: 1, name: op.name, type, tool: T1, moves: r.moves, A: r.A }]);
    const xStockR = env.map.x0 + env.map.nx * env.map.dx;
    const [wa, wb] = side === 'left' ? [env.x0 + 9, env.xPartL - 2] : [env.xPartR + 2, xStockR - 2];
    const hi = rMax(m, wa, wb), lo = rMin(m, wa, wb);
    // 3+1 mit 4 Seiten: um den Steg bleibt ein Quadrat (Ecken bei Ø 6·√2)
    ok(hi < (type === 'rotRough' ? 3 * Math.SQRT2 + 0.5 : 3.6) && lo > 2.9, `${type}, Steg ${side}: Steg steht mit Ø ${(2 * lo).toFixed(2)}–${(2 * hi).toFixed(2)} (soll 6)`);
    ok(v.gouge === 0 && !v.events.length, `${type}, Steg ${side}: Modell frei, kein Eilgang im Material, Futter frei (${v.events.map(e => e.type).join(',') || 'keine Ereignisse'})`);
    if (side === 'right') ok(rMax(m, env.x0, env.xPartL - 1.5) > 9.9, `${type}, Steg rechts: links bleibt das Rohteil (Abstand zum Abstich) voll`);
  }
}
// ohne Steg, Bereich bis zum Futter: links geht es bis zur Achse (so wie bisher) – der Steg ist also nötig
{
  const env = rotSetup(P, Object.assign(defaultRotary(P, 'z'), { diameter: 20, stockLeft: 15 }));
  const op = Object.assign(defaultRotOp('rotAdaptive', T1, 'alu'), { id: 'b', regionAuto: false, xFrom: env.x0 + 7.5, xTo: 2 });
  const r = await computeRotOp(env, op, T1, env.map), m = env.map.clone(); m.run(r.moves, r.A, P1);
  ok(rMax(m, env.x0 + 9.5, env.xPartL - 2) < 0.5, 'ohne Steg: links vom Teil bis zur Achse ausgeräumt');
}
// keine Lippe am linken Rand: Adaptiv ohne Steg (Rest links bleibt stehen) – direkt rechts davon ist alles bis auf
// Modell + Aufmaß weg; mit Steg links: bis zum Steg und an der Teilstirn ebenso
for (const hold of [false, true]) {
  const env = rotSetup(P, Object.assign(defaultRotary(P, 'z'), { diameter: 20, stockLeft: 15 }));
  const op = Object.assign(defaultRotOp('rotAdaptive', T1, 'alu'), { id: 'c', holdWeb: hold, holdDia: 6 });
  const r = await computeRotOp(env, op, T1, env.map), m = env.map.clone(); m.run(r.moves, r.A, P1);
  const lim = 7 + op.stockAxial + 0.15, hi = rMax(m, env.xPartL + 0.05, env.xPartL + 1.5);
  ok(hi < lim, `Adaptiv${hold ? ' mit Steg' : ''}: an der linken Stirn keine Lippe (höchstens r ${hi.toFixed(2)}, Modell + Aufmaß ${(7 + op.stockAxial).toFixed(2)})`);
  if (hold) { const h2 = rMax(m, env.x0 + 9, env.xPartL - 1); ok(h2 < 3.7, `Adaptiv mit Steg: links vom Teil bis auf den Steg (r ${h2.toFixed(2)})`); }
}
console.log(fails ? `${fails} Fehler` : 'Alle Haltesteg-Tests bestanden.');
process.exit(fails ? 1 : 0);
