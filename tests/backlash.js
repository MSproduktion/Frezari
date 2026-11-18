// Umkehrspiel-Ausgleich im Postprozessor: Eine simulierte Maschine mit echtem Spiel (Totband je Achse) fährt den
// erzeugten G-Code. Mit Ausgleich muss der Tisch genau der gewünschten Bahn folgen (Quadrat, Kreis als Bögen und als
// Linien, Zickzack), ohne Ausgleich weicht er um das halbe Spiel ab. Spiel 0 = G-Code unverändert.
// Seit 14.11.2026: In runden Bahnen darf der Ausgleich die Maschine nicht anhalten (kein Knick über 20° mehr als ohne
// Ausgleich) – vorher hielt sie in jedem Kreis viermal an („fährt, stoppt, fährt weiter“).
import { runPost } from '../src/core/post.js';
import { carveraAir, BUILTIN_POSTS } from '../src/core/posts.js';
import { parseGcode } from '../src/core/gcode.js';
import { defaultTool } from '../src/core/tools.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const tool = defaultTool('flat', 3.175);
// Bahn: anfahren, Quadrat 10 mm (gegen den Uhrzeigersinn), Kreis Ø8 (Polylinie), Zickzack in X
const P = [];
const add = (t, x, y, z, f = 600) => P.push(t, x, y, z, f);
add(MOVE.RAPID, 0, 0, 5); add(MOVE.RAPID, 0, 0, 1); add(MOVE.PLUNGE, 0, 0, -1, 200);
for (const [x, y] of [[10, 0], [10, 10], [0, 10], [0, 0]]) add(MOVE.CUT, x, y, -1);
add(MOVE.RAPID, 0, 0, 5); add(MOVE.RAPID, 29, 5, 5); add(MOVE.PLUNGE, 29, 5, -1, 200);
for (let k = 1; k <= 144; k++) { const a = k / 144 * Math.PI * 2; add(MOVE.CUT, 25 + 4 * Math.cos(a), 5 + 4 * Math.sin(a), -1); }
add(MOVE.RAPID, 25 + 4, 5, 5); add(MOVE.RAPID, 40, 0, 5); add(MOVE.PLUNGE, 40, 0, -1, 200);
for (let k = 1; k <= 6; k++) { add(MOVE.CUT, k % 2 ? 50 : 40, 0, -1); add(MOVE.CUT, k % 2 ? 50 : 40, k, -1); }
add(MOVE.RAPID, 40, 6, 5);
const moves = Float64Array.from(P);
const job = (name) => ({ name, origin: [0, 0, 0], stockHeight: 10, zRef: 'Test', ops: [{ name: 'Bahn', tool, moves, rpm: 10000, coolant: 'off' }] });

// Maschine mit Spiel: Motor M, Tisch T je Achse; der Tisch folgt erst, wenn der Motor das halbe Spiel überschritten hat
function machine(text, b) {
  const pg = parseGcode(text, { safeZ: 50 });
  const M = [0, 0, 50], T = [0, 0, 50], out = [];
  for (let q = 0; q < pg.moves.length; q += STRIDE) {
    const t = pg.moves[q], Q = [pg.moves[q + 1], pg.moves[q + 2], pg.moves[q + 3]];
    const L = Math.hypot(Q[0] - M[0], Q[1] - M[1], Q[2] - M[2]), n = Math.max(1, Math.ceil(L / 0.005)), M0 = M.slice();
    for (let s = 1; s <= n; s++) {
      for (let a = 0; a < 3; a++) { M[a] = M0[a] + (Q[a] - M0[a]) * s / n; if (M[a] - T[a] > b[a] / 2) T[a] = M[a] - b[a] / 2; else if (T[a] - M[a] > b[a] / 2) T[a] = M[a] + b[a] / 2; }
      if (t !== MOVE.RAPID) out.push(T[0], T[1], T[2]);
    }
  }
  return { pts: out, err: pg.errors.length };
}
// Abstand jedes Tischpunkts (beim Schneiden, unten) zur gewünschten Bahn
function deviation(pts) {
  const segs = [];
  for (let q = STRIDE; q < moves.length; q += STRIDE) if (moves[q] === MOVE.CUT) segs.push([moves[q - 4], moves[q - 3], moves[q + 1], moves[q + 2]]);
  let mx = 0;
  for (let i = 0; i < pts.length; i += 3) {
    if (pts[i + 2] > -0.9) continue;
    let d = Infinity;
    for (const [ax, ay, bx, by] of segs) { const ex = bx - ax, ey = by - ay, L2 = ex * ex + ey * ey; let t = L2 ? ((pts[i] - ax) * ex + (pts[i + 1] - ay) * ey) / L2 : 0; t = Math.max(0, Math.min(1, t)); d = Math.min(d, Math.hypot(pts[i] - ax - ex * t, pts[i + 1] - ay - ey * t)); }
    mx = Math.max(mx, d);
  }
  return mx;
}
// Halte: Stellen, an denen die Bahn beim Fräsen um mehr als 20° knickt (dort bremst die Steuerung fast bis zum Stand)
function halts(text, box = null) {
  const pg = parseGcode(text, { safeZ: 50 }), m = pg.moves;
  let cnt = 0, prev = null, last = null;
  for (let q = 0; q < m.length; q += STRIDE) {
    const Q = [m[q + 1], m[q + 2], m[q + 3]];
    if (m[q] === MOVE.RAPID || !last) { prev = null; last = Q; continue; }
    const d = [Q[0] - last[0], Q[1] - last[1], Q[2] - last[2]], L = Math.hypot(...d);
    if (L < 1e-9) continue;
    if (prev) { const c = (d[0] * prev[0] + d[1] * prev[1] + d[2] * prev[2]) / L; if (c < Math.cos(20 * Math.PI / 180) && (!box || (last[0] > box[0] && last[0] < box[1]))) cnt++; }
    prev = d.map(v => v / L); last = Q;
  }
  return cnt;
}
const b = [0.02, 0.02, 0.01];
for (const arcs of [false, true]) {
  const plain = runPost(carveraAir, job('ohne'), { arcs });
  const comp = runPost(carveraAir, job('mit'), { arcs, backlashX: b[0], backlashY: b[1], backlashZ: b[2] });
  const m0 = machine(plain.text, b), m1 = machine(comp.text, b);
  const d0 = deviation(m0.pts), d1 = deviation(m1.pts);
  console.log(`  Bögen ${arcs ? 'an' : 'aus'}: ohne Ausgleich ${d0.toFixed(4)} mm, mit Ausgleich ${d1.toFixed(4)} mm; ${comp.notes.join(' ')}`);
  ok(m1.err === 0 && d0 > 0.008, `Bögen ${arcs ? 'an' : 'aus'}: Maschine mit 0,02 mm Spiel weicht ohne Ausgleich ab (${d0.toFixed(4)} mm)`);
  ok(d1 < (arcs ? 0.0075 : 0.003), `Bögen ${arcs ? 'an' : 'aus'}: mit Ausgleich folgt der Tisch der Bahn (${d1.toFixed(4)} mm${arcs ? ', Bogentoleranz 0,005' : ''})`);
  const h0 = halts(plain.text), h1 = halts(comp.text), k1 = halts(comp.text, [20.5, 29.5]);
  console.log(`  Halte (Knick über 20°): ohne Ausgleich ${h0}, mit Ausgleich ${h1}, davon im Kreis ${k1}`);
  ok(k1 === halts(plain.text, [20.5, 29.5]), `Bögen ${arcs ? 'an' : 'aus'}: im Kreis hält der Ausgleich die Maschine nicht an (${k1} Knicke)`);
  const st = +(/(\d+) mit kurzem Halt/.exec(comp.notes.join(' ')) || [0, 99])[1], fl = +(/(\d+) fließend/.exec(comp.notes.join(' ')) || [0, 0])[1];
  ok(st <= h0 && fl >= 4, `Bögen ${arcs ? 'an' : 'aus'}: Halt im Stand nur an Ecken, an denen die Bahn ohnehin knickt (${st} Halte bei ${h0} Ecken), Kreis fließend (${fl})`);
  ok(/fließend in der Bahn/.test(comp.notes.join(' ')), 'Hinweis nennt fließende Ausgleiche und Halte');
  ok(/Umkehrspiel-Ausgleich/.test(comp.text), 'G-Code nennt den Ausgleich im Kopf');
}
// Spiel 0: G-Code unverändert, für alle Maschinen
for (const post of BUILTIN_POSTS) {
  const a = runPost(post, job('x'), {}), c = runPost(post, job('x'), { backlashX: 0, backlashY: 0, backlashZ: 0 });
  ok(a.text === c.text, `${post.name}: Spiel 0 ändert nichts`);
}
console.log(fails ? `\n${fails} FEHLER` : '\nAlle Prüfungen bestanden.');
process.exit(fails ? 1 : 0);
