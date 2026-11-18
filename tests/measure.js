// Messen zwischen Punkt, Kante und Fläche: Abstand, nächste Punkte, Winkel, parallel, Rand zu Rand bei Kreisen
import { measureEntities, entityInfo } from '../src/core/measure.js';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const nr = (a, b, t = 1e-6) => Math.abs(a - b) <= t;
const P = (p) => ({ type: 'pt', p }), L = (a, b) => ({ type: 'line', a, b }), F = (q, n, p = q) => ({ type: 'plane', q, n, p });
// Platte 0..60 × 0..40 × 0..10, Tasche 20 breit (x 20..40), 6 tief
const top = F([5, 5, 10], [0, 0, 1]), bot = F([30, 20, 0], [0, 0, -1]), floor = F([30, 20, 4], [0, 0, 1]);
const wl = F([20, 20, 7], [1, 0, 0]), wr = F([40, 25, 6], [-1, 0, 0]), front = F([30, 0, 5], [0, -1, 0]);
let r = measureEntities(top, bot);
ok(r.parallel && nr(r.dist, 10) && nr(r.pb[2], 0) && nr(r.pb[0], 5), `Oberseite – Unterseite: parallel, 10 mm (${r.dist})`);
r = measureEntities(wl, wr);
ok(r.parallel && nr(r.dist, 20), `Taschenwände links – rechts: Breite 20 mm (${r.dist})`);
r = measureEntities(top, floor);
ok(r.parallel && nr(r.dist, 6), `Oberseite – Taschenboden: Tiefe 6 mm (${r.dist})`);
r = measureEntities(top, front);
ok(r.meet && nr(r.ang, 90) && !r.parallel, `Oberseite – Vorderseite: Winkel 90° (${r.ang})`);
const fase = F([0, 0, 10], [0, -1, 1]);
ok(nr(measureEntities(top, fase).ang, 45), 'Fase 45° zur Oberseite');
ok(nr(entityInfo(fase).tilt, 45) && nr(entityInfo(top).tilt, 0) && nr(entityInfo(front).tilt, 90), 'Neigung: Fase 45°, oben 0°, Seite 90°');
// Punkt – Fläche, Punkt – Kante (verlängert)
r = measureEntities(P([10, 10, 10]), floor);
ok(nr(r.dist, 6) && nr(r.pb[2], 4) && nr(r.pb[0], 10), `Ecke – Boden: 6 mm senkrecht (${r.dist})`);
r = measureEntities(L([0, 0, 10], [60, 0, 10]), P([70, 15, 10]));
ok(nr(r.dist, 15) && nr(r.pa[0], 70) && nr(r.pb[1], 15), `Kante vorne – Punkt neben der Kante: 15 mm, nächster Punkt auf der verlängerten Kante (${r.pa})`);
// Kante – Kante: parallel, windschief, schneidend
r = measureEntities(L([0, 0, 10], [60, 0, 10]), L([0, 40, 10], [60, 40, 10]));
ok(r.parallel && nr(r.dist, 40), `Kanten vorne – hinten: parallel, 40 mm (${r.dist})`);
r = measureEntities(L([0, 0, 10], [60, 0, 10]), L([0, 0, 10], [0, 40, 10]));
ok(r.meet && nr(r.ang, 90) && nr(r.dist, 0), 'Kanten an einer Ecke: schneiden sich, 90°');
r = measureEntities(L([0, 0, 10], [60, 0, 10]), L([30, 5, 0], [30, 30, 0]));
ok(!r.meet && nr(r.dist, Math.hypot(0, 10)) && nr(r.ang, 90), `windschief: kürzester Abstand 10 mm (${r.dist})`);
ok(nr(entityInfo(L([0, 0, 0], [30, 40, 0])).length, 50), 'Kantenlänge 50');
// Kante – Fläche: parallel = Abstand, sonst Winkel
r = measureEntities(L([0, 0, 10], [60, 0, 10]), floor);
ok(r.parallel && nr(r.dist, 6), `Oberkante – Taschenboden: parallel, 6 mm (${r.dist})`);
r = measureEntities(front, L([60, 0, 0], [60, 0, 10]));
ok(r.parallel && nr(r.dist, 0), 'senkrechte Kante liegt in der Vorderseite: 0 mm');
r = measureEntities(L([0, 0, 0], [10, 0, 10]), top);
ok(r.meet && nr(r.ang, 45) && nr(r.pa[2], 10), `schräge Kante – Oberseite: 45°, Durchstoßpunkt auf z 10 (${r.pa})`);
// Reihenfolge egal: pa gehört immer zum ersten Ding
r = measureEntities(floor, P([10, 10, 10]));
ok(nr(r.pa[2], 4) && nr(r.pb[2], 10), 'umgekehrte Reihenfolge: pa auf dem ersten Ding');
// Kreise: Bohrungen Ø5 bei (12|10) und (12|30): Mitte 20, Rand zu Rand 15; Bohrung – Vorderkante: 10 − 2,5 = 7,5
const h1 = { type: 'pt', p: [12, 10, 10], circle: { r: 2.5, n: [0, 0, 1] } }, h2 = { type: 'pt', p: [12, 30, 10], circle: { r: 2.5, n: [0, 0, 1] } };
r = measureEntities(h1, h2);
ok(nr(r.dist, 20) && nr(r.rim, 15), `zwei Bohrungen Ø5: Mitte 20, Rand zu Rand 15 (${r.rim})`);
r = measureEntities(h1, L([0, 0, 0], [60, 0, 0]));
ok(nr(r.rim, 7.5), `Bohrung – untere Vorderkante: Rand bis Kante 7,5 (in der Kreisebene) (${r.rim})`);
r = measureEntities(h1, front);
ok(nr(r.rim, 7.5) && nr(r.dist, 10), `Bohrung – Vorderseite: Mitte 10, Rand 7,5 (${r.rim})`);
ok(measureEntities(h1, top).rim === undefined, 'Bohrung – Oberseite: kein „Rand“-Wert (Fläche quer zur Achse)');
console.log(fails ? `${fails} FEHLER` : 'Alle Prüfungen bestanden.');
process.exit(fails ? 1 : 0);
