// 4-Achs gleichmäßige Belastung: Jede Operation wird gegen das Rohteil nachgefahren (unabhängig von der Rechnung, Weg am
// Teil im Teilrahmen). Abtragsrate je Bewegung (mm³/min) darf die eingestellte (Zustelltiefe × seitliche Zustellung bzw.
// Bahnabstand × Vorschub) nicht übersteigen – Eintauchen ausgenommen (eigener Vorschub), gemittelt über 0,5 mm Weg.
// Kette am Impeller: 3+1 bzw. simultan bzw. Adaptiv → Umfang → Flanken → Abstechen.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseOBJ } from '../src/core/importers.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';
import { defaultRotary, rotSetup, defaultRotOp, computeRotOp, rotLoadQ } from '../src/core/rotjob.js';
import { VOL_UNIT } from '../src/core/rotary.js';   // cutV zählt ganzzahlig in 1/VOL_UNIT mm³

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const here = path.dirname(fileURLToPath(import.meta.url));
const b = fs.readFileSync(path.join(here, 'data', 'impeller.obj'));
const pos = parseOBJ(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)).pos;
const env = rotSetup(pos, Object.assign(defaultRotary(pos), { diameter: 54 })), E = Object.assign({ pos: env.pl.pos }, env);
const T17 = Object.assign(defaultTool('flat', 3.175), { id: 't17', number: 17, fluteLength: 25, shankDiameter: 3.175, stickout: 42, flutes: 1 });
const T5 = Object.assign(defaultTool('ball', 3.175), { id: 't5', number: 5, fluteLength: 12, shankDiameter: 3.175, stickout: 18, flutes: 2 });

// Abtrag je Bewegung: [Art, Volumen, Weg am Teil, F]
function measure(map, moves, A, prof) {
  const rows = [], lin = Math.max(0.03, Math.min(0.1, prof.R * 0.2));
  const part = (y, z, a) => { const rr = Math.hypot(y, z); if (rr < prof.R) { if (rr < 1e-9) { y = 0; z = prof.R; } else { y *= prof.R / rr; z *= prof.R / rr; } } const r = a * Math.PI / 180, c = Math.cos(r), s = Math.sin(r); return [y * c + z * s, -y * s + z * c]; };   // nahe der Achse: Fräserrand
  map.cutV = 0;
  let px = moves[1], py = moves[2], pz = moves[3], pa = A[0];
  for (let k = 0, o = 0; o < moves.length; o += STRIDE, k++) {
    const t = moves[o], x = moves[o + 1], y = moves[o + 2], z = moves[o + 3], a = A[k];
    if (t === MOVE.DWELL || t === MOVE.SPINDLE) continue;
    const n = Math.max(1, Math.ceil(Math.hypot(x - px, y - py, z - pz) / lin), Math.ceil(Math.abs(a - pa) * Math.PI / 180 * Math.max(Math.hypot(y, z), Math.hypot(py, pz), 1) / lin));
    const v0 = map.cutV; let L = 0, [qy, qz] = part(py, pz, pa), qx = px;
    for (let s = 1; s <= n; s++) {
      const u = s / n, xs = px + (x - px) * u, ys = py + (y - py) * u, zs = pz + (z - pz) * u, as = pa + (a - pa) * u;
      const [ey, ez] = part(ys, zs, as); L += Math.hypot(xs - qx, ey - qy, ez - qz); qx = xs; qy = ey; qz = ez;
      if (zs < map.r0) map.stamp(prof, xs, ys, zs, as * Math.PI / 180);
    }
    rows.push([t, (map.cutV - v0) / VOL_UNIT, L, moves[o + 4]]);
    px = x; py = y; pz = z; pa = a;
  }
  return rows;
}
// größtes Verhältnis Abtragsrate / eingestellt, gemittelt über ≥ 0,5 mm Weg
function worst(rows, q) {
  const c = rows.filter(r => r[0] !== MOVE.RAPID && r[0] !== MOVE.PLUNGE && r[2] > 1e-4 && r[3] > 0);
  let w = 0, i0 = 0, vs = 0, ts = 0, ls = 0;
  for (let i = 0; i < c.length; i++) {
    vs += c[i][1]; ts += c[i][2] / c[i][3]; ls += c[i][2];
    while (ls - c[i0][2] > 0.5 && i0 < i) { vs -= c[i0][1]; ts -= c[i0][2] / c[i0][3]; ls -= c[i0][2]; i0++; }
    if (ls >= 0.5 && vs / ts / q > w) w = vs / ts / q;
  }
  return w;
}
const run = async (type, tool, map, extra = {}) => {
  const op = Object.assign(defaultRotOp(type, tool, 'alu'), { id: type }, extra), prof = toolProfile(tool);
  const r = await computeRotOp(E, op, tool, map), m = map.clone();
  const rows = measure(m, r.moves, r.A, prof), q = rotLoadQ(op, prof), w = worst(rows, q);
  const capped = r.warnings.some(x => /trotzdem bis/.test(x));
  ok(w < 1.3 || capped, `${op.name}: Abtragsrate höchstens ${w.toFixed(2).replace('.', ',')} × eingestellt (${q.toFixed(0)} mm³/min)${capped ? ' – Untergrenze Vorschub, Hinweis gegeben' : ''}, ${r.stats.timeMin.toFixed(0)} min`);
  // schnelle Bewegungen (Eilgang, Verbindung, Eintauchen) mit Materialkontakt höchstens mit Schnittvorschub (Laufbuchse:
  // Eilgang durch 1 mm hohen Rest, Verbindungen mit 1400 mm/min durch dünne Wand – Ø2-Fräser gebrochen)
  const fastHit = rows.filter(x => (x[0] === MOVE.RAPID || x[0] === MOVE.LINK || x[0] === MOVE.PLUNGE) && x[1] / Math.max(1, Math.ceil(x[2] / 0.3)) > 0.002 && (x[3] <= 0 || x[3] > +op.feed + 1e-6));
  ok(!fastHit.length, `${op.name}: keine schnelle Bewegung durch Material (${fastHit.length}${fastHit.length ? `, größte ${Math.max(...fastHit.map(x => x[1])).toFixed(3)} mm³` : ''})`);
  for (const x of r.warnings.filter(x => /Belastung|Sicherheit/.test(x))) console.log('      ' + x);
  return { m, r, w };
};
await run('rotRough', T17, env.map);
await run('rotRoughSim', T17, env.map);
let map = (await run('rotAdaptive', T17, env.map)).m;
map = (await run('rotRadial', T5, map)).m;
map = (await run('rotFlank', T5, map, { stepover: 0.5 })).m;
await run('rotPart', T17, map);
// ausgeschaltet: Bahn bleibt wie gerechnet
{
  const op = Object.assign(defaultRotOp('rotRadial', T5, 'alu'), { loadLimit: false });
  const r = await computeRotOp(E, op, T5, env.map);
  ok(!r.warnings.some(x => /Belastung/.test(x)), 'Ausgeschaltet: kein Eingriff, kein Hinweis');
}
// Laufbuchse (Messing, Ø2, 3+1, 4 Seiten): im Projekt vom 12.11.2026 fuhr ein Eilgang auf 1 mm über der Ebene durch einen
// 1 mm hohen Rest (A180, große Tasche). Jetzt: keine schnelle Bewegung mit Materialkontakt, Prüfung ohne Eilgang im Material.
{
  const f = path.join(here, 'data', 'laufbuchse.obj');
  if (!fs.existsSync(f)) console.log('      (Laufbuchse: tests/data/laufbuchse.obj fehlt – übersprungen)');
  else {
    const { verifyRot } = await import('../src/core/rotjob.js');
    const lb = fs.readFileSync(f), lpos = parseOBJ(lb.buffer.slice(lb.byteOffset, lb.byteOffset + lb.byteLength)).pos;
    const lenv = rotSetup(lpos, { axis: 'z', flip: false, diameter: 30, stockRight: 0, stockLeft: 12, chuckD: 70, holderD: 16, accuracy: 0.2 });
    lenv.machine = { rapidFeed: 3000 };
    const T23 = Object.assign(defaultTool('flat', 2), { id: 't23', number: 23, fluteLength: 8, shankDiameter: 3.175, stickout: 24, flutes: 1 });
    const op = Object.assign(defaultRotOp('rotRough', T23, 'alu'), { id: 'lb', rpm: 15000, feed: 300, plunge: 4000, rampFeed: 120, linkFeed: 4000, stepdown: 1, optimalLoad: 0.3, stockRadial: 0.3, stockAxial: 0.3, sideDepth: 0.5, leftKeep: 0.5, depthLimit: true, maxDepth: 6, sides: 4 });
    const r = await computeRotOp(lenv, op, T23, lenv.map), prof = toolProfile(T23);
    const rows = measure(lenv.map.clone(), r.moves, r.A, prof);
    const fastHit = rows.filter(x => (x[0] === MOVE.RAPID || x[0] === MOVE.LINK || x[0] === MOVE.PLUNGE) && x[1] / Math.max(1, Math.ceil(x[2] / 0.3)) > 0.002 && (x[3] <= 0 || x[3] > 300 + 1e-6));
    const v = verifyRot(lenv, [{ name: op.name, type: op.type, tool: T23, moves: r.moves, A: r.A, op }]);
    ok(!fastHit.length && !v.events.length && !v.gougeMax, `Laufbuchse 3+1: keine schnelle Bewegung durch Material (${fastHit.length}), Prüfung ${v.events.length} Ereignisse, Modell ${v.gougeMax ? 'verletzt' : 'heil'}, ${r.stats.timeMin.toFixed(1).replace('.', ',')} min`);
    for (const x of r.warnings.filter(x => /Sicherheit/.test(x))) console.log('      ' + x);
  }
}
process.exit(fails ? 1 : 0);
