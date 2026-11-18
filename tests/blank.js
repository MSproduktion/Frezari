// Rohling fräsen (ohne Modell): G-Code erzeugen, zurücklesen, auf einem Rohteil nachsimulieren
// und die entstandene Form nachmessen (Maße, Tiefe, Haltestege, Planfläche, keine Eilgänge im Material).
import { Grid, NEG } from '../src/core/grid.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { StockSim } from '../src/core/stocksim.js';
import { generateBlank } from '../src/core/blank.js';
import { runPost } from '../src/core/post.js';
import { carveraAir } from '../src/core/posts.js';
import { parseGcode } from '../src/core/gcode.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';

let fails = 0;
const check = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };

// Rohmaterial: Platte 100 × 80 × 20 mm, Oberseite Z0, Mitte im Ursprung
function simulate(params, tool, plate = [100, 80, 20]) {
  const r = generateBlank(params, tool);
  if (r.error) return { r };
  const job = { name: 'Rohling', origin: [0, 0, 0], ops: r.ops.map(o => ({ name: o.name, tool: { ...tool, number: 1, typeName: 'Schaftfraeser' }, moves: o.moves, rpm: 12000, coolant: 'air' })) };
  const post = runPost(carveraAir, job, {});
  const zs = (r.zTop || 0) + 5;   // Start über dem Material
  const pg = parseGcode(post.text, { safeZ: zs });
  const sx = r.shift[0], sy = r.shift[1];
  const g = Grid.around(-plate[0] / 2 + sx, -plate[1] / 2 + sy, plate[0] / 2 + sx, plate[1] / 2 + sy, 0.1);
  const S = new Float32Array(g.n).fill(r.zTop || 0);   // Oberseite (Z0 unten: Materialdicke)
  const sim = new StockSim(g, S, toolProfile(tool));
  let pos = [0, 0, zs];
  for (const seg of pg.segments) if (seg.tool) pos = sim.run(pg.moves.slice(seg.start * STRIDE, seg.end * STRIDE), pos);
  // Leerweg und Eilgang im Material
  let cut = 0, air = 0;
  { const S2 = new Float32Array(g.n).fill(r.zTop || 0); const s2 = new StockSim(g, S2, toolProfile(tool)); s2.enablePathStats(); for (const seg of pg.segments) if (seg.tool) s2.run(pg.moves.slice(seg.start * STRIDE, seg.end * STRIDE), [0, 0, zs]); cut = s2.ps.cut; air = s2.ps.air; }
  const zAt = (x, y) => { const i = Math.floor((x - g.x0) / g.h), j = Math.floor((y - g.y0) / g.h); return S[j * g.nx + i]; };
  return { r, post, pg, S, g, zAt, events: sim.events, cut, air };
}
const T6 = defaultTool('flat', 6), T3 = defaultTool('flat', 3.175);
const near = (a, b, t = 0.03) => Math.abs(a - b) <= t;

// 1. Rechteck außen 50 × 30, Tiefe 5, rundherum 12 mm freiräumen, Ecke R3
{
  const s = simulate({ shape: 'rect', width: 50, length: 30, cornerR: 3, mode: 'outside', depth: 5, stepdown: 2, clearWidth: 12, stepoverPct: 40 }, T6);
  console.log(`Rechteck außen: ${s.pg.moves.length / STRIDE} Bewegungen, ${s.r.stats.timeMin.toFixed(1)} min, ${s.post.text.split('\n').length} Zeilen, leer ${(100 * s.air / s.cut).toFixed(0)} %`);
  check(!s.pg.errors.length, 'G-Code fehlerfrei gelesen');
  check(near(s.zAt(0, 0), 0) && near(s.zAt(24.8, 0), 0) && near(s.zAt(0, 14.8), 0), 'Rechteck bleibt stehen (Oberseite unberührt)');
  check(near(s.zAt(25.2, 0), -5) && near(s.zAt(0, -15.2), -5) && near(s.zAt(36.8, 0), -5) && near(s.zAt(0, 26.8), -5), 'rundherum 12 mm frei, Boden auf −5');
  check(near(s.zAt(38, 0), 0, 0.05), 'außerhalb von 12 mm bleibt das Material stehen (bis Fräserrand)');
  // Ecke R3: Punkt im Eckbogen außerhalb (Ecke des scharfen Rechtecks) muss weg sein
  check(near(s.zAt(24.7, 14.7), -5) && near(s.zAt(23.5, 13.5), 0), 'Eckenradius R3 stimmt');
  check(!s.events.some(e => e.type === 'eilgang'), 'kein Eilgang im Material');
  check(s.air / s.cut < 0.08, `wenig Leerweg (${(100 * s.air / s.cut).toFixed(1)} %)`);
  // Maße nachmessen: Kante in X auf Höhe y=0
  let edge = 0; for (let x = 24; x < 26; x += 0.01) if (s.zAt(x, 0) > -0.01) edge = x;
  check(near(edge, 25, 0.1), `Breite gemessen ${(2 * edge).toFixed(2)} mm (soll 50)`);
}
// 2. Zylinder Ø40 außen mit Haltestegen, durch 12 mm Platte (Tiefe 12,3), Nullpunkt Ecke links vorne
{
  const s = simulate({ shape: 'circle', diameter: 40, mode: 'outside', origin: 'corner', depth: 12.3, stepdown: 1.5, tabs: true, tabCount: 4, tabWidth: 5, tabHeight: 1.5 }, T6, [100, 80, 12]);
  const b = s.r.moves; let xmin = 1e9, ymin = 1e9; for (let o = 0; o < b.length; o += STRIDE) { xmin = Math.min(xmin, b[o + 1]); ymin = Math.min(ymin, b[o + 2]); }
  console.log(`Zylinder mit Stegen: ${s.r.stats.timeMin.toFixed(1)} min, leer ${(100 * s.air / s.cut).toFixed(0)} %, Hinweise: ${s.r.warnings.join(' | ')}`);
  check(near(xmin, -3, 0.01) && near(ymin, -3, 0.01), 'Nullpunkt Ecke links vorne: Werkzeugmitte bis −R');
  check(near(s.zAt(20, 20), 0), 'Mitte des Zylinders unberührt');
  // Haltesteg bei 0°/90°/180°/270° (Kreismitte bei 20/20), dazwischen durch
  const ang = (a, r) => [20 + r * Math.cos(a), 20 + r * Math.sin(a)];
  const zTab = s.zAt(...ang(0, 21.5)), zMid = s.zAt(...ang(Math.PI / 4, 21.5));
  check(near(zTab, -12.3 + 1.5, 0.05), `Haltesteg 1,5 mm hoch (Z ${zTab.toFixed(2)})`);
  check(near(zMid, -12.3, 0.05), `zwischen den Stegen ganz durch (Z ${zMid.toFixed(2)})`);
  let tabs = 0; for (let a = 0; a < 2 * Math.PI; a += 0.01) { const up = s.zAt(...ang(a, 21.5)) > -11; const up2 = s.zAt(...ang(a + 0.01, 21.5)) > -11; if (up2 && !up) tabs++; }
  check(tabs === 4, `4 Haltestege gefunden (${tabs})`);
  let rr = 0; for (let x = 19; x < 21; x += 0.01) if (s.zAt(20 + x, 20 + 0.0) > -0.01) rr = x;
  check(near(rr, 20, 0.1), `Durchmesser gemessen ${(2 * rr).toFixed(2)} mm (soll 40)`);
  check(!s.events.some(e => e.type === 'eilgang'), 'kein Eilgang im Material');
  check(/G2|G3/.test(s.post.text), 'Kreisbögen als G2/G3 ausgegeben');
}
// 3. Kreistasche Ø30, Tiefe 6, Schlichtzugabe 0,2 (mit Schlichtumlauf)
{
  const s = simulate({ shape: 'circle', diameter: 30, mode: 'pocket', depth: 6, stepdown: 2, stepoverPct: 45, allowance: 0.2 }, T6);
  console.log(`Kreistasche: ${s.r.stats.timeMin.toFixed(1)} min, leer ${(100 * s.air / s.cut).toFixed(0)} %`);
  let inside = true; for (let a = 0; a < 6.28; a += 0.2) for (let r = 0; r < 14.85; r += 0.5) if (!near(s.zAt(r * Math.cos(a), r * Math.sin(a)), -6)) inside = false;
  check(inside, 'Tasche innen überall auf −6');
  check(near(s.zAt(15.2, 0), 0) && near(s.zAt(0, -15.2), 0), 'außerhalb Ø30 unberührt');
  check(!s.events.some(e => e.type === 'eilgang'), 'kein Eilgang im Material');
  check(s.air / s.cut < 0.08, `wenig Leerweg (${(100 * s.air / s.cut).toFixed(1)} %)`);
}
// 4. Rechtecktasche 40 × 20 mit kleinem Fräser, Ecken R2
{
  const s = simulate({ shape: 'rect', width: 40, length: 20, cornerR: 2, mode: 'pocket', depth: 3, stepdown: 1, stepoverPct: 40 }, T3);
  let ok = true; for (let x = -19.8; x <= 19.8; x += 0.4) for (let y = -9.8; y <= 9.8; y += 0.4) { if (Math.abs(x) > 17.9 && Math.abs(y) > 7.9) continue; if (!near(s.zAt(x, y), -3)) ok = false; }
  check(ok, 'Rechtecktasche innen überall auf −3');
  check(near(s.zAt(20.2, 0), 0) && near(s.zAt(0, 10.2), 0), 'Wände an der richtigen Stelle');
  check(!s.events.some(e => e.type === 'eilgang'), 'kein Eilgang im Material');
}
// 5. Oberseite 1 mm planen + Rechteck außen, nur Kontur
{
  const s = simulate({ shape: 'rect', width: 60, length: 40, mode: 'outside', depth: 4, stepdown: 2, faceDepth: 1, clearWidth: 0 }, T6);
  check(near(s.zAt(0, 0), -1) && near(s.zAt(29.5, 19.5), -1) && near(s.zAt(-29.5, -19.5), -1), 'Oberseite auf −1 geplant');
  check(near(s.zAt(30.5, 0), -4) && near(s.zAt(0, -20.5), -4), 'Kontur auf −4');
  check(s.r.ops.length === 2 && s.r.ops[0].name === 'Oberseite planen', 'zwei Abschnitte: Planen, Kontur');
  check(!s.events.some(e => e.type === 'eilgang'), 'kein Eilgang im Material');
}
// 5b. tiefer planen als der Sicherheitsabstand (Prüfrunde 05.11.2026): Kontur außen nie per Eilgang ins ungeplante Material
{
  const s = simulate({ shape: 'rect', width: 60, length: 40, mode: 'outside', depth: 6, stepdown: 2, faceDepth: 3, clearWidth: 0 }, T6);
  check(!s.events.some(e => e.type === 'eilgang'), `Planen 3 mm, dann Kontur: kein Eilgang im Material (${s.events.filter(e => e.type === 'eilgang').length})`);
  check(near(s.zAt(30.5, 0), -6) && near(s.zAt(0, 0), -3), 'Kontur auf −6, Oberseite auf −3');
}
// 6. Fehler: Fräser zu groß
{
  const r = generateBlank({ shape: 'circle', diameter: 5, mode: 'pocket', depth: 2 }, T6);
  check(!!r.error, `Fehlermeldung bei zu großem Fräser (${r.error})`);
}
// 7. Abschneiden: Platte 100 × 50 × 10, senkrecht bei 40 mm von links, linkes Stück genau, 2 Haltestege
{
  const s = simulate({ shape: 'cut', stockW: 100, stockL: 50, stockT: 10, cutAxis: 'x', cutPos: 40, keep: 'low', cutThrough: 0.2, cutOrigin: 'corner', stepdown: 1.5, tabs: true, tabCount: 2, tabWidth: 5, tabHeight: 1 }, T6, [100, 50, 10]);
  console.log(`Abschneiden mit Stegen: ${s.r.stats.timeMin.toFixed(1)} min, Stücke ${s.r.pieces.map(v => v.toFixed(2)).join(' / ')}, Hinweise: ${s.r.warnings.join(' | ')}`);
  check(!s.pg.errors.length, 'G-Code fehlerfrei gelesen');
  check(near(s.zAt(39.8, 5), 0) && near(s.zAt(46.2, 5), 0), 'links bis 40 und rechts ab 46 unberührt');
  check(near(s.zAt(40.2, 5), -10.2) && near(s.zAt(45.8, 45), -10.2), 'Nut auf ganzer Breite durch (−10,2)');
  check(near(s.zAt(43, 12.5), -9.2, 0.05) && near(s.zAt(43, 37.5), -9.2, 0.05), 'zwei Haltestege 1 mm hoch bei Y 12,5 / 37,5');
  let edge = 0; for (let x = 39; x < 41; x += 0.01) if (s.zAt(x, 25) > -0.01) edge = x;
  check(near(edge, 40, 0.1), `Stück links gemessen ${edge.toFixed(2)} mm (soll 40)`);
  check(near(s.r.pieces[0], 40, 1e-6) && near(s.r.pieces[1], 54, 1e-6), 'Stückmaße 40 / 54 gemeldet');
  check(!s.events.some(e => e.type === 'eilgang'), 'kein Eilgang im Material');
  // Eintauchen nur außerhalb des Materials oder an den Stegkanten (Steg ± Stegbreite/2 + R)
  const m = s.r.moves, edges = [12.5 - 5.5, 12.5 + 5.5, 37.5 - 5.5, 37.5 + 5.5]; let inside = 0;
  for (let o = STRIDE; o < m.length; o += STRIDE) if (m[o] === MOVE.PLUNGE && m[o + 2] > 0 && m[o + 2] < 50 && !edges.some(e => near(m[o + 2], e, 1e-6))) inside++;
  check(inside === 0, 'senkrecht nur außerhalb des Materials oder an Stegen');
}
// 8. Abschneiden waagerecht, breiter Schnitt 9 mm, hinteres Stück genau, Nullpunkt Mitte
{
  const s = simulate({ shape: 'cut', stockW: 100, stockL: 50, stockT: 6, cutAxis: 'y', cutPos: 20, keep: 'high', kerf: 9, cutThrough: 0.2, cutOrigin: 'center', stepdown: 2, stepoverPct: 40 }, T6, [100, 50, 6]);
  check(near(s.zAt(0, -4.8), 0) && near(s.zAt(0, -14.2), 0), 'hinten ab Y 20 (Mitte −5) und vorne bis 11 (−14) unberührt');
  check(near(s.zAt(-49.9, -5.2), -6.2) && near(s.zAt(49.9, -13.8), -6.2) && near(s.zAt(0, -9.5), -6.2), '9 mm breite Nut durchgehend auf −6,2');
  check(near(s.r.kerf, 9, 1e-6) && near(s.r.pieces[1], 30, 1e-6), 'Schnittbreite 9, hinteres Stück 30');
  check(!s.events.some(e => e.type === 'eilgang'), 'kein Eilgang im Material');
}
// 10. Vielecke (3, 5, 6, 8 Ecken) außen und als Tasche: Maße, kein Eilgang im Material, Tasche ganz leer – auch bei 95 %
// seitlicher Zustellung (in spitzen Ecken wird sie begrenzt, sonst blieben Zacken stehen)
function inPoly(x, y, n, A, r, m) {   // im Vieleck (Inkreis A, Eckenradius r), m mm Rand
  const k = Math.PI / n, c = (A - r) / Math.cos(k);
  let inside = true, d = Infinity;
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + 2 * k * i; if (x * Math.cos(a) + y * Math.sin(a) > A - r) inside = false;
    const a0 = a + k, a1 = a - k, ax = c * Math.cos(a0), ay = c * Math.sin(a0), bx = c * Math.cos(a1), by = c * Math.sin(a1), vx = bx - ax, vy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy))); d = Math.min(d, Math.hypot(ax + vx * t - x, ay + vy * t - y));
  }
  return inside || d < r - m;
}
for (const n of [3, 5, 6, 8]) {
  const A = 15, P = { shape: 'poly', polySides: n, polyMeasure: 'flats', polySize: 2 * A, cornerR: 3, depth: 4, stepdown: 2 };
  const o = simulate(Object.assign({ mode: 'outside' }, P), T6);
  const names = { 3: 'Dreieck', 5: 'Fünfeck', 6: 'Sechseck', 8: 'Achteck' };
  check(!o.r.error && o.r.ops.some(q => q.name === names[n] + ' außen') && !o.events.some(e => e.type === 'eilgang'), `${names[n]} außen: G-Code, kein Eilgang im Material`);
  check(near(o.zAt(0, -A + 0.3), 0) && near(o.zAt(0, -A - 0.3), -4), `${names[n]} außen: Seite vorne genau bei −${A} (Inkreis-Ø ${2 * A})`);
  const t = simulate(Object.assign({ mode: 'pocket', stepoverPct: 95 }, P), T6);
  let rest = 0, cells = 0, over = 0;
  for (let k = 0; k < t.g.n; k++) {
    const x = t.g.cx(k % t.g.nx), y = t.g.cy((k / t.g.nx) | 0);
    if (inPoly(x, y, n, A, 3, 0.15)) { cells++; if (t.S[k] > -4 + 0.05) rest++; } else if (!inPoly(x, y, n, A + 0.15, 3.15, 0) && t.S[k] < -0.05) over++;
  }
  check(cells > 1000 && rest === 0 && over === 0, `${names[n]}tasche bei 95 %: ganz ausgeräumt (Rest ${rest} Zellen), nicht zu groß (${over})`);
  check(!t.events.some(e => e.type === 'eilgang'), `${names[n]}tasche: kein Eilgang im Material`);
}
// 11. Nullpunkt hinten rechts, 5 mm von rechts und 2 mm von hinten, Z0 an der Unterseite (Material 12 mm)
{
  const s = simulate({ shape: 'rect', width: 50, length: 30, mode: 'outside', depth: 5, stepdown: 2.5, origin: 'br', offX: 5, offY: 2, zOrigin: 'bottom', matT: 12 }, T6, [100, 80, 12]);
  check(near(s.r.zTop, 12, 1e-9), 'Z0 unten: Oberseite bei Z 12');
  // Nullpunkt liegt 5 mm innerhalb der rechten und 2 mm innerhalb der hinteren Kante: Kanten bei X +5 und Y +2
  check(near(s.zAt(4.6, -10), 12) && near(s.zAt(5.4, -10), 7) && near(s.zAt(-20, 2.4), 7) && near(s.zAt(-20, 1.6), 12), 'Rechteck reicht genau bis X +5 und Y +2, Boden auf Z 7');
  check(near(s.zAt(-44.6, -27.6), 12) && near(s.zAt(-45.4, -10), 7) && near(s.zAt(-20, -28.4), 7), 'linke Kante bei X −45, vordere bei Y −28');
}
// 12. Planen folgt der seitlichen Zustellung
{
  const P = { shape: 'rect', width: 40, length: 30, mode: 'outside', depth: 3, faceDepth: 1, clearWidth: 8 };
  const a = generateBlank(Object.assign({ stepoverPct: 30 }, P), T6), b = generateBlank(Object.assign({ stepoverPct: 80 }, P), T6);
  const lines = (r) => r.ops.find(q => q.name === 'Oberseite planen').moves.length / STRIDE;
  check(lines(a) > 2 * lines(b), `Planen: 30 % hat deutlich mehr Bahnen als 80 % (${lines(a)} / ${lines(b)} Bewegungen)`);
}
// 13. Tasche: Ecken freifräsen (Hundeknochen) – die Ecke der Form wird ganz frei, die Wände bleiben maßhaltig
for (const P of [{ shape: 'rect', width: 30, length: 20 }, { shape: 'rect', width: 30, length: 20, allowance: 0.2 }, { shape: 'rect', width: 30, length: 20, cornerR: 1 }]) {
  const base = Object.assign({ mode: 'pocket', depth: 3, stepdown: 1.5, stepoverPct: 40 }, P);
  const on = simulate(Object.assign({ cornerRelief: true }, base), T6), off = simulate(base, T6);
  const a = 15, b = 10, e = 0.15 + (P.cornerR ? P.cornerR * (1 - Math.SQRT1_2) : 0);   // knapp in der Ecke (bzw. auf dem Eckenradius)
  const corners = [[a, b], [-a, b], [a, -b], [-a, -b]].map(([x, y]) => on.zAt(x - Math.sign(x) * e, y - Math.sign(y) * e));
  const tag = `Ecken freifräsen ${JSON.stringify(P)}`;
  check(corners.every(z => z < -3 + 0.05), `${tag}: alle 4 Ecken frei (${corners.map(z => z.toFixed(2)).join(' ')})`);
  check(off.zAt(a - e, b - e) > -0.01, `${tag}: ohne Haken bleibt die Ecke stehen (${off.zAt(a - e, b - e).toFixed(2)})`);
  check(on.zAt(a - 0.1, 0) < -2.95 && on.zAt(a + 0.1, 0) > -0.01 && on.zAt(0, b + 0.1) > -0.01, `${tag}: Wände maßhaltig`);
  check(!on.r.warnings.some(w => w.includes('Innenecken')), `${tag}: kein Hinweis auf Fräserradius`);
}
{   // Sechseck-Tasche: Ecken frei
  const P = { shape: 'poly', polySides: 6, polySize: 30, mode: 'pocket', depth: 2, stepdown: 1, cornerRelief: true };
  const s = simulate(P, T6), A = 15, c = A / Math.cos(Math.PI / 6);
  const zs = [0, 1, 2, 3, 4, 5].map(i => { const t = -Math.PI / 2 + Math.PI / 6 + i * Math.PI / 3; return s.zAt((c - 0.2) * Math.cos(t), (c - 0.2) * Math.sin(t)); });
  check(zs.every(z => z < -2 + 0.05), `Ecken freifräsen Sechseck: alle 6 Ecken frei (${zs.map(z => z.toFixed(2)).join(' ')})`);
}
// 9. Fehler: Schnitt außerhalb
{
  const r = generateBlank({ shape: 'cut', stockW: 50, cutPos: 60 }, T6);
  check(!!r.error, `Fehlermeldung bei Schnitt außerhalb (${r.error})`);
}
console.log(fails ? `\n${fails} FEHLER` : '\nRohling-Tests bestanden.');
process.exit(fails ? 1 : 0);
void NEG; void MOVE;
