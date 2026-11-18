// Alle Steuerungen im NC-Fenster (Prüfung 18.11.2026, Nutzer hatte nur mit der Carvera Air gearbeitet):
// 4-Achs simultan (inverse Zeit G93 bzw. eigene Umrechnung), Rückzug vor dem Drehen der A-Achse, Drehzahlwechsel in
// 4-Achs-Operationen, Satznummern höchstens N99999, Fanuc-Kommentare/Programmnummer/G43 mit Z, Haas-Kühlung (M7 ist
// dort Flüssigkeit), GRBL ohne M7 ab Werk, G91.1 für Mach3/LinuxCNC, kein Laser auf Industriesteuerungen,
// eigene Maschine: Sicherheitshöhe über dem höchsten Programmpunkt. Jeder G-Code wird zusätzlich zurückgelesen.
import { runPost } from '../src/core/post.js';
import { BUILTIN_POSTS, carveraAir, grbl, linuxcnc, mach3, fanuc, haas, sinumerik, heidenhain } from '../src/core/posts.js';
import { parseGcode } from '../src/core/gcode.js';
import { defaultTool } from '../src/core/tools.js';
import { STRIDE, MOVE, partDist } from '../src/core/toolpath.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const T1 = Object.assign(defaultTool('flat', 6), { id: 'a', number: 1 }), T2 = Object.assign(defaultTool('ball', 3), { id: 'b', number: 2 });

// ---------------------------------------------------------------------------
// 4-Achs: Op 1 simultan (Schraubenlinie um die Achse, dazu reine Drehung), mit Drehzahlwechsel; Op 2 indexiert (A fest 90°)
const mk = () => {
  const m = [], A = [];
  const add = (t, x, y, z, f, a) => { m.push(t, x, y, z, f); A.push(a); };
  add(MOVE.RAPID, -5, 0, 30, 0, 0); add(MOVE.RAPID, -5, 0, 12, 0, 0);
  add(MOVE.PLUNGE, -5, 0, 10, 200, 0);
  for (let k = 1; k <= 36; k++) add(MOVE.CUT, -5 - k * 0.25, 0, 10, 600, k * 10);   // Schraube: 0,25 mm X je 10°
  for (let k = 1; k <= 9; k++) add(MOVE.CUT, -14, 0, 10, 600, 360 + k * 10);         // reine Drehung
  add(MOVE.SPINDLE, -14, 0, 10, 7000, 450);
  for (let k = 1; k <= 4; k++) add(MOVE.CUT, -14 - k, 0, 10, 600, 450);               // gerade, A fest
  add(MOVE.RAPID, -18, 0, 30, 0, 450);
  return { moves: Float64Array.from(m), A: Float64Array.from(A) };
};
const mkIdx = () => {
  const m = [], A = [];
  const add = (t, x, y, z, f) => { m.push(t, x, y, z, f); A.push(90); };
  add(MOVE.RAPID, -2, 5, 30, 0); add(MOVE.RAPID, -2, 5, 12, 0); add(MOVE.PLUNGE, -2, 5, 9, 200);
  for (let k = 1; k <= 6; k++) add(MOVE.CUT, -2 - k * 2, k % 2 ? -5 : 5, 9, 800);
  add(MOVE.RAPID, -14, 5, 30, 0);
  return { moves: Float64Array.from(m), A: Float64Array.from(A) };
};
const S1 = mk(), S2 = mkIdx();
const rotJob = { name: 'Rotor 4', origin: [0, 0, 0], zRange: [9, 30], rotary: { letter: 'A', sign: 1 },
  ops: [{ name: 'Simultan', tool: T1, moves: S1.moves, A: S1.A, rpm: 9000, coolant: 'off' }, { name: 'Indexiert', tool: T2, moves: S2.moves, A: S2.A, rpm: 12000, coolant: 'off' }] };
// gewünschte Zeit je Vorschubsatz der simultanen Operation: Weg der Spitze am Teil / Vorschub
const wantTimes = [];
{
  const m = S1.moves, A = S1.A;
  for (let k = 1; k < A.length; k++) {
    const t = m[k * STRIDE]; if (t === MOVE.RAPID || t === MOVE.SPINDLE || t === MOVE.DWELL) continue;
    const p = (k - 1) * STRIDE, q = k * STRIDE;
    const d = partDist(m[p + 1], m[p + 2], m[p + 3], A[k - 1], m[q + 1], m[q + 2], m[q + 3], A[k], 3);
    const L = Math.hypot(m[q + 1] - m[p + 1], m[q + 2] - m[p + 2], m[q + 3] - m[p + 3]);
    wantTimes.push({ d, L, da: Math.abs(A[k] - A[k - 1]), f: m[q + 4] });
  }
}
const retractRe = { grbl: /^G53 G0 Z/, linuxcnc: /^G53 G0 Z0$/, mach3: /^G53 G0 Z0$/, fanuc: /^G90$/, haas: /^G53 G0 Z0\.$/, sinumerik: /^G0 SUPA Z0$/, heidenhain: /^\d+ L Z\+\d+\.\d{3} R0 FMAX$/, 'carvera-air': /^G53 G0 Z-2\.$/, 'carvera-c1': /^G53 G0 Z-2\.$/ };
const strip = (l) => l.replace(/^N\d+\s+/, '');
for (const post of BUILTIN_POSTS) {
  const r = runPost(post, rotJob, {}), L = r.text.trim().split('\n').map(strip);
  const nm = post.name;
  // Rückzug unmittelbar vor jeder Drehung in Stellung (A-Satz ohne Vorschub vor der ersten Bewegung einer Operation)
  const aPos = L.map((l, i) => [l, i]).filter(([l]) => post.id === 'heidenhain' ? /^\d+ L A[+-][\d.]+ R0 FMAX$/.test(l) : post.rotaryPosition ? /^G92\.4 A/.test(l) : /^G0 A-?[\d.]+$/.test(l));
  ok(aPos.length >= 2 && aPos.every(([, i]) => retractRe[post.id].test(L[i - 1])), `${nm}: vor jedem Drehen der A-Achse erst ganz hoch (${aPos.map(([, i]) => L[i - 1]).slice(0, 1).join('')})`);
  // Drehzahlwechsel in der 4-Achs-Operation
  ok(post.id === 'heidenhain' ? L.some(l => /TOOL CALL Z S7000$/.test(l)) : L.some(l => /^S7000 M3$/.test(l)), `${nm}: Drehzahlwechsel in der 4-Achs-Operation ausgegeben (S7000)`);
  if (post.inverseTime) {
    // inverse Zeit: G93 … G94 nur um die simultane Operation, F in jedem Satz, Zeit je Satz = Spitzenweg / f
    const i93 = L.indexOf('G93'), i94 = L.indexOf('G94', i93);
    const blk = L.slice(i93 + 1, i94).filter(l => /^G1|^[XYZA]/.test(l) || /^G1 /.test(l));
    const feeds = L.slice(i93 + 1, i94).filter(l => /[XYZA]-?\d/.test(l) && !/^G0/.test(l) && !/^G53|^G91|^G28|SUPA/.test(l));
    const allF = feeds.every(l => /F[\d.]+$/.test(l));
    let worst = 0;
    feeds.forEach((l, i) => { const F = +l.match(/F([\d.]+)$/)[1], w = wantTimes[i]; if (w) worst = Math.max(worst, Math.abs(1 / F - w.d / w.f) / (w.d / w.f)); });
    ok(i93 > 0 && i94 > i93 && L.filter(l => l === 'G93').length === 1 && allF && feeds.length === wantTimes.length && worst < 0.002,
      `${nm}: 4-Achs simultan mit inverser Zeit G93 (${feeds.length} Sätze, alle mit F, Zeit je Satz = Spitzenweg/Vorschub, Abweichung ${(worst * 100).toFixed(2)} %), danach G94`);
    void blk;
    const after = L.slice(i94 + 1).filter(l => /^G1 .*F/.test(l) || /^G1 [XYZ]/.test(l));
    ok(after.length > 0 && !L.slice(i94 + 1).includes('G93'), `${nm}: indexierte Operation danach wieder normal (G94, F in mm/min)`);
  } else if (post.rotaryFeed) {
    ok(!L.includes('G93'), `${nm}: eigene 4-Achs-Vorschub-Umrechnung der Steuerung (kein G93)`);
  } else {
    ok(r.warnings.some(w => /zeitgleicher Vorschub/.test(w)) && !L.some(l => /G93/.test(l)), `${nm}: 4-Achs simultan als zeitgleicher Vorschub, mit Hinweis`);
  }
  if (post.id !== 'heidenhain') { const g = parseGcode(r.text, { safeZ: 30 }); ok(!g.errors.length && g.A, `${nm}: 4-Achs-G-Code fehlerfrei zurückgelesen (${g.errors.slice(0, 2).join('; ')})`); }
}
// Heidenhain zeitgleicher Vorschub: Satz mit X-Weg: F = f·L/d; reine Drehung: F = f·Δa/d (°/min)
{
  const L = runPost(heidenhain, rotJob, {}).text.trim().split('\n').map(l => l.replace(/^\d+ /, ''));
  const i0 = L.findIndex(l => /^L X-5\.250/.test(l));
  // F ist modal: ohne F im Satz gilt das letzte
  const lines = L.slice(i0).filter(l => /^L /.test(l) && !/FMAX/.test(l)).slice(0, wantTimes.length - 2);
  let worst = 0, F = null;
  lines.forEach((l, i) => { const m = l.match(/ F(\d+)/); if (m) F = +m[1]; const w = wantTimes[i + 1], exp = w.L > 1e-6 ? w.f * w.L / w.d : w.f * w.da / w.d; worst = Math.max(worst, Math.abs(F - exp) / exp); });
  ok(i0 > 0 && lines.length > 40 && worst < 0.01, `Heidenhain: zeitgleicher Vorschub stimmt (Abweichung ${(worst * 100).toFixed(2)} %)`);
}

// ---------------------------------------------------------------------------
// 3-Achs-Standardjob: Kreis, Verweilen, zwei Werkzeuge, Kühlung
const P = [], add = (t, x, y, z, f = 600) => P.push(t, x, y, z, f);
add(MOVE.RAPID, 0, 0, 15); add(MOVE.RAPID, 0, 0, 2); add(MOVE.PLUNGE, 0, 0, -1, 200);
for (let k = 1; k <= 60; k++) { const a = k / 60 * Math.PI * 2; add(MOVE.CUT, 10 * Math.sin(a), 10 - 10 * Math.cos(a), -1); }
add(MOVE.DWELL, 0, 0, -1, 1.5); add(MOVE.RAPID, 0, 0, 15);
const job3 = (cool1, cool2) => ({ name: 'Teil (Test) äöü 3', origin: [0, 0, 0], zRange: [-1, 15],
  ops: [{ name: 'Kreis', tool: T1, moves: Float64Array.from(P), rpm: 9000, coolant: cool1 }, { name: 'Kreis 2', tool: T2, moves: Float64Array.from(P), rpm: 12000, coolant: cool2 }] });

// Fanuc: Kommentare groß und nur erlaubte Zeichen, O-Nummer, G43 H immer mit Z
{
  const r = runPost(fanuc, job3('flood', 'off'), {}), L = r.text.trim().split('\n');
  const com = L.filter(l => /\(/.test(l)).map(l => l.slice(l.indexOf('(') + 1, l.lastIndexOf(')')));
  ok(com.length > 2 && com.every(c => /^[ A-Z0-9.,=_+\-*/:#]*$/.test(c)), `Fanuc: Kommentare nur Großbuchstaben und erlaubte Zeichen (${com[1]})`);
  ok(L[1] === 'O1001 (TEIL TEST AEOEUE 3)', `Fanuc: Programmkopf ${L[1]}`);
  const g43 = L.filter(l => /G43/.test(l));
  ok(g43.length === 2 && g43.every(l => /G0 G43 H\d Z\d+\.?\d*/.test(strip(l))), `Fanuc: Werkzeuglänge G43 H mit der ersten Z-Bewegung (${strip(g43[0] || '')})`);
  const r2 = runPost(fanuc, job3('off', 'off'), { programNumber: 123456 });
  ok(/^O1001/m.test(r2.text) && r2.warnings.some(w => /O0001 bis O9999/.test(w)), 'Fanuc: Programmnummer über 9999 → O1001 mit Hinweis');
}
// Satznummern: nie über N99999 (lange Programme)
{
  const big = []; big.push(MOVE.RAPID, 0, 0, 5, 0, MOVE.PLUNGE, 0, 0, -1, 100);
  for (let k = 1; k <= 22000; k++) big.push(MOVE.CUT, (k % 2) * 20, k * 0.01, -1, 900);
  const r = runPost(fanuc, { name: 'lang', origin: [0, 0, 0], ops: [{ name: 'Zeilen', tool: T1, moves: Float64Array.from(big), rpm: 8000 }] }, { arcs: false });
  const ns = r.text.split('\n').filter(l => /^N\d+/.test(l)).map(l => +l.match(/^N(\d+)/)[1]);
  ok(ns.length > 20000 && Math.max(...ns) <= 99999 && ns.some((n, i) => i && n < ns[i - 1]), `Fanuc: ${ns.length} Sätze, Satznummern höchstens N99999 (danach von vorn)`);
  const rs = runPost(sinumerik, { name: 'lang', origin: [0, 0, 0], ops: [{ name: 'Zeilen', tool: T1, moves: Float64Array.from(big), rpm: 8000 }] }, { arcs: false, lineNumbers: true });
  const ns2 = rs.text.split('\n').filter(l => /^N\d+/.test(l)).map(l => +l.match(/^N(\d+)/)[1]);
  ok(Math.max(...ns2) <= 99999, 'Sinumerik mit Satznummern: höchstens N99999');
}
// Haas: Luft = M83/M84, Kühlmittel M8/M9, nie M7 (Duschkühlung, Flüssigkeit); Nebel → M8 mit Hinweis
{
  const a = runPost(haas, job3('air', 'flood'), {}), L = a.text.split('\n').map(strip);
  const iA = L.indexOf('M83'), iOff = L.indexOf('M84'), i8 = L.indexOf('M8');
  ok(iA > 0 && iOff > iA && i8 > iOff && L.lastIndexOf('M9') > i8 && !L.includes('M7'), 'Haas: Luft M83 → aus M84, dann Kühlmittel M8 → aus M9, kein M7');
  const m = runPost(haas, job3('mist', 'off'), {});
  ok(m.text.split('\n').map(strip).includes('M8') && !/^M7$/m.test(m.text) && m.warnings.some(w => /Nebel/.test(w)), 'Haas: Nebel → M8 mit Hinweis');
}
// GRBL: M7 nur, wenn die Steuerung es kann; Werkzeugwechsel mit Hinweis Z neu nullen; 4-Achs-Hinweis
{
  const a = runPost(grbl, job3('mist', 'air'), {}).text, b = runPost(grbl, job3('mist', 'air'), { m7: true }).text;
  ok(!/^M7$/m.test(a) && /^M8$/m.test(a) && /^M7$/m.test(b), 'GRBL: ab Werk M8 statt M7 (GRBL 1.1 bricht bei M7 ab), mit Einstellung M7');
  ok(/\(Werkzeug T2 einsetzen, Z neu nullen, dann fortsetzen\)\nM5\nM0/.test(a), 'GRBL: Werkzeugwechsel mit Pause und Hinweis „Z neu nullen“');
  ok(runPost(grbl, rotJob, {}).warnings.some(w => /keine 4\. Achse/.test(w)), 'GRBL: Hinweis, dass GRBL 1.1 keine A-Achse hat');
}
// Mach3/LinuxCNC: I/J relativ ausdrücklich (G91.1)
for (const post of [linuxcnc, mach3]) ok(/ G91\.1 /.test(runPost(post, job3('off', 'off'), {}).text), `${post.name}: G91.1 im Kopf (I/J relativ)`);
// Laser: nicht auf Industriesteuerungen (dort liefe die Spindel mit M4 S…)
{
  const laser = Object.assign(defaultTool('flat', 0.2), { id: 'l', number: 9, type: 'laser' });
  const lj = { name: 'L', origin: [0, 0, 0], ops: [{ name: 'Laser', tool: laser, power: 50, moves: Float64Array.from([MOVE.RAPID, 0, 0, 0, 0, MOVE.CUT, 10, 0, 0, 500]), rpm: 0 }] };
  for (const post of [fanuc, haas, sinumerik, heidenhain]) { const r = runPost(post, lj, {}); ok(!/(^|\s)M[34](\s|$)/m.test(r.text) && r.warnings.some(w => /Laser/.test(w)), `${post.name}: Laser nicht ausgegeben, mit Hinweis`); }
  const g = runPost(grbl, lj, {}).text;
  ok(/^M4 S0$/m.test(g) && /G1 X10 F500 S500$/m.test(g), 'GRBL: Laser mit M4 und Leistung S an der Bewegung');
  ok(/^M321$/m.test(runPost(carveraAir, lj, {}).text), 'Carvera: Lasermodus M321');
}
// alle 3-Achs-Programme zurücklesen: fehlerfrei, gleicher Kreis
for (const post of BUILTIN_POSTS) {
  if (post.id === 'heidenhain') continue;
  const g = parseGcode(runPost(post, job3('flood', 'off'), {}).text, { safeZ: 15 });
  let rmax = 0; for (let k = 0; k < g.moves.length; k += STRIDE) if (g.moves[k + 3] < -0.5) rmax = Math.max(rmax, Math.abs(Math.hypot(g.moves[k + 1], g.moves[k + 2] - 10) - 10));
  ok(!g.errors.length && g.tools.length === (post.id === 'grbl' ? 0 : 2) && rmax < 0.01, `${post.name}: 3-Achs-G-Code fehlerfrei zurückgelesen, Kreis genau (${rmax.toFixed(4)} mm)`);
}

console.log(fails ? `\n${fails} FEHLER` : '\nAlle Prüfungen bestanden.');
process.exit(fails ? 1 : 0);
