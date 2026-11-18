// Fangpunkte aus Höhenschnitten: Kreis, Halbkreis (Langloch, Ausschnitt), gerundete Ecken → gedachte scharfe Ecke
import { snapFeatures, snapFrames, edgeFeatures, lineIntersect, straightEdge } from '../src/core/snapgeo.js';
import { holePlate } from '../src/core/testparts.js';
import { transformMesh } from '../src/core/importers.js';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
// senkrechte Wände eines geschlossenen 2D-Umrisses (z 0..10) – für die Schnitte reichen die Wände
const walls = (out, P) => { for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; out.push(a[0], a[1], 0, b[0], b[1], 0, b[0], b[1], 10, a[0], a[1], 0, b[0], b[1], 10, a[0], a[1], 10); } };
const arc = (cx, cy, r, a0, a1, n) => { const o = []; for (let k = 0; k <= n; k++) { const a = a0 + (a1 - a0) * k / n; o.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } return o; };
const H = Math.PI / 2;
// gerundetes Rechteck 0..40 × 0..30, Radius 3 (8 Teile je Ecke)
const rr = [...arc(37, 3, 3, -H, 0, 8), ...arc(37, 27, 3, 0, H, 8), ...arc(3, 27, 3, H, 2 * H, 8), ...arc(3, 3, 3, 2 * H, 3 * H, 8)];
// Bohrung Ø10 bei (20, 15), 64 Teile (im Uhrzeigersinn wie ein Loch)
const hole = arc(20, 15, 5, 2 * Math.PI, 0, 64).slice(0, 64);
// Langloch 60..80 × 5..15 (Halbkreise Radius 5)
const slot = [...arc(75, 10, 5, -H, H, 16), ...arc(65, 10, 5, H, 3 * H, 16)];
const pos = []; walls(pos, rr); walls(pos, hole); walls(pos, slot);
const F = snapFeatures(new Float32Array(pos), [10]);
const full = F.arcs.filter(a => a.full), part = F.arcs.filter(a => !a.full);
ok(full.length === 1 && Math.abs(full[0].r - 5) < 0.01 && Math.hypot(full[0].cx - 20, full[0].cy - 15) < 0.01, `Kreis Ø10 erkannt (${full.map(a => (2 * a.r).toFixed(3))})`);
const q = part.filter(a => Math.abs(a.span - H) < 0.05), half = part.filter(a => Math.abs(a.span - Math.PI) < 0.05);
ok(q.length === 4 && q.every(a => Math.abs(a.r - 3) < 0.01), `4 gerundete Ecken R3 (Bögen 90°: ${q.length})`);
ok(half.length === 2 && half.every(a => Math.abs(a.r - 5) < 0.01) && half.some(a => Math.hypot(a.cx - 75, a.cy - 10) < 0.01), `Langloch: 2 Halbkreise R5 mit Mitte (${half.map(a => a.cx.toFixed(2) + '/' + a.cy.toFixed(2))})`);
const want = [[0, 0], [40, 0], [40, 30], [0, 30]];
ok(F.corners.length === 4 && want.every(([x, y]) => F.corners.some(c => Math.hypot(c.x - x, c.y - y) < 0.01)), `gedachte Ecken genau auf (0,0) (40,0) (40,30) (0,30): ${F.corners.map(c => c.x.toFixed(3) + '/' + c.y.toFixed(3)).join(' ')}`);
// alle Seiten: Lochplatte 90° um X aufgestellt – die Bohrungen Ø5 liegen waagerecht (Achse Y), Öffnungen vorne und hinten
const up = transformMesh(holePlate(), { rx: 90, ry: 0, rz: 0, scale: 1 });
const FR = snapFrames(up);
const side = (sgn) => FR.find(f => Math.abs(f.n[1] - sgn) < 1e-6);
const cnt = (f) => f ? f.arcs.filter(a => a.full && Math.abs(a.r - 2.5) < 0.01).length : 0;
ok(cnt(side(-1)) === 2 && cnt(side(1)) === 2, `aufgestellt: je 2 Bohrungen Ø5 vorne und hinten erkannt (${cnt(side(-1))}/${cnt(side(1))})`);
ok(!FR[0].arcs.some(a => a.full && Math.abs(a.r - 2.5) < 0.01), 'von oben keine (die Bohrungen zeigen nicht nach oben)');
// Formkanten eines Würfels: 12 Kanten, 8 Ecken, 12 Mitten – die Diagonalen der Seitenflächen zählen nicht
const cube = [], quad = (a, b, c, d) => cube.push(...a, ...b, ...c, ...a, ...c, ...d);
const P = (x, y, z) => [x * 10, y * 10, z * 10];
quad(P(0, 0, 0), P(0, 1, 0), P(1, 1, 0), P(1, 0, 0)); quad(P(0, 0, 1), P(1, 0, 1), P(1, 1, 1), P(0, 1, 1));
quad(P(0, 0, 0), P(1, 0, 0), P(1, 0, 1), P(0, 0, 1)); quad(P(1, 0, 0), P(1, 1, 0), P(1, 1, 1), P(1, 0, 1));
quad(P(1, 1, 0), P(0, 1, 0), P(0, 1, 1), P(1, 1, 1)); quad(P(0, 1, 0), P(0, 0, 0), P(0, 0, 1), P(0, 1, 1));
const E = edgeFeatures(new Float32Array(cube));
ok(E.seg.length / 6 === 12 && E.corners.length / 3 === 8 && E.mids.length / 3 === 12, `Würfel: ${E.seg.length / 6} Kanten, ${E.corners.length / 3} Ecken, ${E.mids.length / 3} Kantenmitten (12/8/12)`);
// Schnittpunkt zweier Kanten (Nullpunkt): Vorderkante oben und linke Kante oben einer Platte mit Fase 2 mm an der Ecke
// treffen sich verlängert in der gedachten Ecke (0, 0, 10)
const near = (r, q) => r && Math.hypot(r.p[0] - q[0], r.p[1] - q[1], r.p[2] - q[2]) < 1e-9;
const X1 = lineIntersect([2, 0, 10], [40, 0, 10], [0, 30, 10], [0, 2, 10]);
ok(near(X1, [0, 0, 10]) && X1.gap < 1e-9, `zwei Kanten über eine Fase hinweg: Schnittpunkt (0, 0, 10) (${X1?.p.map(v => v.toFixed(3))})`);
// Oberkante vorne und senkrechte Kante rechts vorne: Schnitt an der Ecke oben
ok(near(lineIntersect([0, 0, 10], [40, 0, 10], [40, 0, 0], [40, 0, 3]), [40, 0, 10]), 'waagerechte + senkrechte Kante: Ecke oben');
ok(lineIntersect([0, 0, 0], [10, 0, 0], [0, 5, 0], [20, 5, 0.1]) === null, 'parallele Kanten: kein Schnittpunkt');
const X3 = lineIntersect([0, 0, 10], [10, 0, 10], [5, 5, 0], [5, 8, 0]);
ok(near(X3, [5, 0, 5]) && Math.abs(X3.gap - 10) < 1e-9, `windschief (10 mm versetzt): Mitte dazwischen, Abstand 10 (${X3?.gap})`);
// ganze gerade Kante aus kurzen Stücken: 0..10 in 4 Stücken (eins umgedreht), ein Stück mit Lücke (15..20) und eine
// andere Kante zählen nicht
const SE = straightEdge([5, 0, 0, 7.5, 0, 0], [0, 0, 0, 2.5, 0, 0, 5, 0, 0, 2.5, 0, 0, 5, 0, 0, 7.5, 0, 0, 7.5, 0, 0, 10, 0, 0, 15, 0, 0, 20, 0, 0, 10, 0, 0, 10, 5, 0]);
ok(Math.abs(SE[0]) < 1e-9 && Math.abs(SE[3] - 10) < 1e-9 && SE.slice(1, 3).concat(SE.slice(4)).every(v => Math.abs(v) < 1e-9), `gerade Kante aus Stücken: 0 … 10 (${SE.map(v => +v.toFixed(3))})`);
console.log(fails ? `${fails} FEHLER` : 'Alle Prüfungen bestanden.');
process.exit(fails ? 1 : 0);
