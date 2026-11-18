// Alle mitgelieferten Postprozessoren: gleiche Bahn (Geraden, Kreis, Helix, Verweilen, Drehzahlwechsel, zwei Werkzeuge,
// Kühlung) ausgeben und prüfen – keine ungültigen Zahlen, Programmanfang/-ende, Werkzeugwechsel, Spindel vor dem
// Schnitt, Eigenheiten der Steuerung (Fanuc/Haas: Dezimalpunkt, Siemens: Kommentare mit „;“, Heidenhain: Klartext) und
// dass die gelesene Bahn wieder genau die gewünschten Punkte trifft (G-Code mit dem eigenen Leser, Klartext mit einem
// kleinen Heidenhain-Leser hier im Test). Dazu: höchste Drehzahl und Nullpunkt-Register G54 … G59.
import { runPost } from '../src/core/post.js';
import { BUILTIN_POSTS, heidenhain, haas, fanuc, sinumerik } from '../src/core/posts.js';
import { parseGcode } from '../src/core/gcode.js';
import { defaultTool } from '../src/core/tools.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const t1 = Object.assign(defaultTool('flat', 6), { id: 'a', number: 3 }), t2 = Object.assign(defaultTool('ball', 3), { id: 'b', number: 7 });
const P1 = [], P2 = [];
const add = (P, t, x, y, z, f = 600) => P.push(t, x, y, z, f);
// Werkzeug 1: Quadrat, Verweilen, Kreis Ø20 (Polylinie → Bögen), Helix (Polylinie mit sinkendem Z)
add(P1, MOVE.RAPID, 5, 5, 15); add(P1, MOVE.RAPID, 5, 5, 2); add(P1, MOVE.PLUNGE, 5, 5, -1, 200);
for (const [x, y] of [[25, 5], [25, 25], [5, 25], [5, 5]]) add(P1, MOVE.CUT, x, y, -1);
add(P1, MOVE.DWELL, 5, 5, -1, 1.5);
add(P1, MOVE.RAPID, 5, 5, 15); add(P1, MOVE.RAPID, 60, 15, 15); add(P1, MOVE.PLUNGE, 60, 15, -1, 200);
for (let k = 1; k <= 120; k++) { const a = k / 120 * Math.PI * 2; add(P1, MOVE.CUT, 50 + 10 * Math.cos(a), 15 + 10 * Math.sin(a), -1); }
add(P1, MOVE.SPINDLE, 60, 15, -1, 9000);
for (let k = 1; k <= 120; k++) { const a = k / 120 * Math.PI * 2; add(P1, MOVE.RAMP, 50 + 10 * Math.cos(a), 15 + 10 * Math.sin(a), -1 - k / 120, 300); }
add(P1, MOVE.RAPID, 60, 15, 15);
// Werkzeug 2: Zickzack
add(P2, MOVE.RAPID, 0, 40, 15); add(P2, MOVE.PLUNGE, 0, 40, -0.5, 200);
for (let k = 1; k <= 6; k++) { add(P2, MOVE.CUT, k % 2 ? 30 : 0, 40 + k - 1, -0.5, 800); add(P2, MOVE.CUT, k % 2 ? 30 : 0, 40 + k, -0.5, 800); }
add(P2, MOVE.RAPID, 0, 46, 15);
const O = [10, 20, 5];   // Nullpunkt (Modellkoordinaten)
const job = { name: 'Prüfteil Ä 1', origin: O, stockHeight: 20, zRef: 'Test', zRange: [-1, 15].map(z => z - O[2]),
  ops: [{ name: 'Kreis', tool: t1, moves: Float64Array.from(P1), rpm: 16000, coolant: 'flood' }, { name: 'Zickzack', tool: t2, moves: Float64Array.from(P2), rpm: 12000, coolant: 'off' }] };
// gewünschte Schnittpunkte (ab Nullpunkt), ohne Eilgänge/Verweilen/Drehzahl
const want = (P) => { const r = []; for (let k = 0; k < P.length; k += STRIDE) if (P[k] !== MOVE.RAPID && P[k] !== MOVE.DWELL && P[k] !== MOVE.SPINDLE) r.push([P[k + 1] - O[0], P[k + 2] - O[1], P[k + 3] - O[2]]); return r; };
const W = [...want(P1), ...want(P2)];
// jeder gewünschte Punkt muss auf der gelesenen Bahn liegen (Abstand zur nächsten Strecke)
const near = (pts, path) => {
  let worst = 0;
  for (const q of pts) {
    let best = Infinity;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i], d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
      const t = L > 0 ? Math.max(0, Math.min(1, ((q[0] - a[0]) * d[0] + (q[1] - a[1]) * d[1] + (q[2] - a[2]) * d[2]) / L)) : 0;
      best = Math.min(best, Math.hypot(a[0] + t * d[0] - q[0], a[1] + t * d[1] - q[1], a[2] + t * d[2] - q[2]));
    }
    worst = Math.max(worst, best);
  }
  return worst;
};

// kleiner Heidenhain-Klartext-Leser: L (FMAX/F), CC, C (DR±, in Stücke zerlegt), TOOL CALL, M-Funktionen
function readKlartext(text) {
  const lines = text.trim().split('\n'), path = [], errs = [];
  let x = 0, y = 0, z = 50, cc = null, spindle = false, f = null, fmaxOnly = false, cutsWithoutSpindle = 0, feedMissing = 0;
  lines.forEach((l, i) => {
    const m = l.match(/^(\d+) (.*)$/);
    if (!m || +m[1] !== i) { errs.push(`Satznummer ${i}: ${l}`); return; }
    const s = m[2], num = (k) => { const r = s.match(new RegExp('\\b' + k + '([+-]\\d+\\.\\d{3})\\b')); return r ? +r[1] : null; };
    if (/^;/.test(s) || /^(BEGIN|END) PGM \w+ MM$/.test(s) || /^CYCL DEF 9\.[01]/.test(s)) return;
    if (/^TOOL CALL/.test(s)) { if (!/^TOOL CALL( \d+)? Z S\d+$/.test(s)) errs.push('TOOL CALL: ' + s); return; }
    const ms = s.match(/M\d+/g) || [];
    if (ms.includes('M3')) spindle = true;
    if (ms.includes('M5') || ms.includes('M30')) spindle = false;
    if (/^L /.test(s)) {
      if (/\bG\d/.test(s)) errs.push('G-Wort: ' + s);
      const nx = num('X'), ny = num('Y'), nz = num('Z');
      const rapid = /\bFMAX\b/.test(s), F = s.match(/\bF(\d+)\b/);
      if (F) f = +F[1];
      if (rapid) fmaxOnly = true;
      else if (nx !== null || ny !== null || nz !== null) { if (fmaxOnly && !F) feedMissing++; fmaxOnly = false; if (!spindle) cutsWithoutSpindle++; }
      x = nx ?? x; y = ny ?? y; z = nz ?? z;
      if (!rapid) path.push([x, y, z]); else path.push(null);
      return;
    }
    if (/^CC /.test(s)) { cc = [num('X'), num('Y')]; return; }
    if (/^C /.test(s)) {
      const ex = num('X'), ey = num('Y'), cw = /DR-/.test(s);
      if (!cc || ex === null || ey === null || !/DR[+-]/.test(s)) { errs.push('Kreis: ' + s); return; }
      if (!spindle) cutsWithoutSpindle++;
      const r0 = Math.hypot(x - cc[0], y - cc[1]), r1 = Math.hypot(ex - cc[0], ey - cc[1]);
      if (Math.abs(r0 - r1) > 0.002) errs.push(`Kreis Radius ${r0} ≠ ${r1}`);
      let a0 = Math.atan2(y - cc[0 + 1], x - cc[0]), a1 = Math.atan2(ey - cc[1], ex - cc[0]);
      let da = a1 - a0; if (cw && da > 0) da -= 2 * Math.PI; if (!cw && da < 0) da += 2 * Math.PI;
      for (let k = 1; k <= 400; k++) path.push([cc[0] + r0 * Math.cos(a0 + da * k / 400), cc[1] + r0 * Math.sin(a0 + da * k / 400), z]);
      x = ex; y = ey;
      return;
    }
    errs.push('unbekannt: ' + s);
  });
  return { path, errs, cutsWithoutSpindle, feedMissing, lines };
}

for (const post of BUILTIN_POSTS) {
  const r = runPost(post, job, {});
  const T = r.text, L = T.trim().split('\n');
  ok(!/\b(NaN|undefined|Infinity|null)\b/.test(T), `${post.name}: keine ungültigen Werte`);
  if (post === heidenhain) {
    const k = readKlartext(T);
    ok(!k.errs.length, `Heidenhain: jeder Satz lesbar und lückenlos ab 0 nummeriert (${k.errs.slice(0, 3).join(' | ')})`);
    ok(/^0 BEGIN PGM Pruefteil_Ae_1 MM$/.test(L[0]) && /END PGM Pruefteil_Ae_1 MM$/.test(L[L.length - 1]), 'Heidenhain: BEGIN/END PGM mit gültigem Namen');
    ok(heidenhain.fileName('Prüfteil Ä 1') === 'Pruefteil_Ae_1', 'Heidenhain: Dateiname = Programmname');
    ok(/TOOL CALL 3 Z S12000/.test(T) && /TOOL CALL 7 Z S12000/.test(T) && /TOOL CALL Z S9000/.test(T), 'Heidenhain: TOOL CALL mit Nummer und Drehzahl, Drehzahlwechsel ohne Nummer');
    ok(k.cutsWithoutSpindle === 0, `Heidenhain: kein Schnitt ohne M3 (${k.cutsWithoutSpindle})`);
    ok(k.feedMissing === 0, `Heidenhain: nach FMAX steht im nächsten Schnittsatz wieder F (${k.feedMissing})`);
    ok(/ M8\b/.test(T) && / M9\b/.test(T) && /FMAX.* M30$/m.test(T), 'Heidenhain: Kühlung M8/M9 im L-Satz, Ende mit M30');
    ok(/CYCL DEF 9\.1 DWELL 1\.5/.test(T), 'Heidenhain: Verweilen als Zyklus 9');
    ok(/^\d+ CC X\+40\.000 Y-5\.000$/m.test(T) && /^\d+ C .* DR\+/m.test(T), 'Heidenhain: Kreis mit CC (Mittelpunkt ab Nullpunkt) und C … DR+');
    const cut = k.path.filter(Boolean);
    const d = near(W, cut.length ? cut : [[0, 0, 0]]);
    ok(d < 0.01, `Heidenhain: gelesene Bahn trifft alle Punkte (größte Abweichung ${d.toFixed(4)} mm)`);
    continue;
  }
  const g = parseGcode(T, { safeZ: 30 });
  ok(!g.errors.length, `${post.name}: G-Code fehlerfrei gelesen (${g.errors.slice(0, 2).join('; ')})`);
  ok(g.tools.length === 2 || post.id === 'grbl', `${post.name}: zwei Werkzeugwechsel (${g.tools.join(', ')})`);
  // gelesene Schnittbahn
  const mv = g.path?.moves || g.moves, cut = [];
  if (mv) for (let k = 0; k < mv.length; k += STRIDE) if (mv[k] !== MOVE.RAPID) cut.push([mv[k + 1], mv[k + 2], mv[k + 3]]);
  if (cut.length) { const d = near(W, cut); ok(d < 0.01, `${post.name}: gelesene Bahn trifft alle Punkte (größte Abweichung ${d.toFixed(4)} mm)`); }
  else ok(false, `${post.name}: keine Bahn gelesen`);
}
// Fanuc/Haas: jede Koordinate mit Dezimalpunkt (sonst 0,01 mm statt 10 mm)
for (const post of [fanuc, haas]) {
  const T = runPost(post, job, {}).text;
  const bad = T.split('\n').filter(l => !/^\(|^%|^O/.test(l)).flatMap(l => l.match(/\b[XYZIJ]-?\d+\b(?!\.)/g) || []);
  ok(!bad.length, `${post.name}: jede Koordinate mit Dezimalpunkt (${bad.slice(0, 4).join(' ')})`);
}
{
  const T = runPost(haas, job, {}).text;
  ok(/T3 M6\nS8100 M3\nG0 G90 G54/.test(T) && /G0 G43 H3 Z/.test(T), 'Haas: G43 H mit der ersten Z-Bewegung nach dem Wechsel');
  ok(/^%\nO01001 \(PR.*FTEIL  1\)/.test(T) || /^%\nO01001 \(/.test(T), 'Haas: % und Programmnummer O01001');
}
{
  const T = runPost(sinumerik, job, {}).text;
  ok(!/\(/.test(T), 'Siemens: keine Klammer-Kommentare');
  ok(/G0 SUPA Z0 D0\nT3 M6\nD1/.test(T) && /G4 F1\.5/.test(T) && /M30\n$/.test(T), 'Siemens: SUPA-Rückzug, T M6 mit D1, Verweilen G4 F, Ende M30');
  ok(!/SUPA/.test(runPost(sinumerik, job, { retractSupa: false }).text), 'Siemens: SUPA abschaltbar');
}
// höchste Drehzahl und Nullpunkt-Register für alle G-Code-Steuerungen
for (const post of BUILTIN_POSTS) {
  const r = runPost(post, job, { maxRpm: 10000, wcs: 'G56' });
  const S = [...r.text.matchAll(/S(\d+)/g)].map(m => +m[1]).filter(v => v > 100);
  ok(S.length && Math.max(...S) === 10000 && r.warnings.some(w => /Maschinengrenze 10000/.test(w)), `${post.name}: höchste Drehzahl 10000 eingehalten (${Math.max(...S)})`);
  if (post.wcs !== false) ok(/\bG56\b/.test(r.text) && !/\bG54\b/.test(r.text), `${post.name}: Nullpunkt-Register G56 statt G54`);
}
// 4-Achs X-Versatz der Maschine (13.11.2026): Carvera Air vorab 0,52 mm (Teil kam so viel zu lang), alle anderen 0;
// abschaltbar; im 3-Achs-Programm nie
{
  const { carveraAir, carveraC1, grbl } = await import('../src/core/posts.js');
  const P = []; add(P, MOVE.RAPID, -10, 0, 20); add(P, MOVE.RAPID, -10, 0, 16); add(P, MOVE.CUT, -20, 0, 15, 500); add(P, MOVE.CUT, -30, 0, 15, 500);
  const A = Float32Array.from([0, 0, 0, 90]);
  const rj = { name: 'rot', origin: [0, 0, 0], rotary: { letter: 'A', sign: 1 }, ops: [{ name: 'r', tool: t1, moves: Float64Array.from(P), A, rpm: 10000, coolant: 'off' }] };
  const xs = (T) => T.split('\n').filter(l => !/^\(/.test(l) && /X-?\d/.test(l) && !/^G53/.test(l)).map(l => +l.match(/X(-?[\d.]+)/)[1]);
  const a = runPost(carveraAir, rj, {});
  ok(xs(a.text).join(' ') === '-9.48 -19.48 -29.48' && a.notes.some(n => /X-Versatz 0[.,]520?/.test(n)) && /X-Versatz 0[.,]520? mm/.test(a.text), `Carvera Air 4-Achs: X um +0,52 verschoben (${xs(a.text).join(' ')})`);
  ok(xs(runPost(carveraAir, rj, { rotXOffset: 0 }).text).join(' ') === '-10 -20 -30', 'Carvera Air: X-Versatz 0 → unverschoben');
  ok(xs(runPost(carveraC1, rj, {}).text).join(' ') === '-10 -20 -30', 'Carvera C1: kein Versatz');
  ok(xs(runPost(grbl, rj, {}).text).join(' ') === '-10 -20 -30', 'GRBL: kein Versatz');
  const j3 = Object.assign({}, rj, { rotary: undefined, ops: [Object.assign({}, rj.ops[0], { A: undefined })] });
  ok(xs(runPost(carveraAir, j3, {}).text).join(' ') === '-10 -20 -30', 'Carvera Air 3-Achs: kein Versatz');
}
console.log(fails ? `\n${fails} FEHLER` : '\nAlle Prüfungen bestanden.');
process.exit(fails ? 1 : 0);
