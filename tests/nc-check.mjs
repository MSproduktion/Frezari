// Prüft eine NC-Datei für die Carvera Air: lesbar, Grenzen, Drehzahl, Werkzeugwechsel, Programmende
// Aufruf: node tests/nc-check.mjs datei.cnc [Breite Tiefe Höhe des Rohteils]
import fs from 'node:fs';
import { parseGcode } from '../src/core/gcode.js';
const file = process.argv[2];
const [W, Dp, H] = process.argv.slice(3).map(Number);
const text = fs.readFileSync(file, 'utf8');
let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
ok(!/NaN|undefined|Infinity/.test(text), 'keine ungültigen Zahlen (NaN/undefined)');
const r = parseGcode(text, { safeZ: 5 });
ok(!r.errors.length, `G-Code fehlerfrei gelesen (${r.errors.slice(0, 3).join('; ')})`);
const lines = text.split(/\r?\n/);
const code = lines.map(l => l.replace(/\(.*?\)/g, '').trim()).filter(Boolean);
ok(/M30/.test(code[code.length - 1]), 'Programmende M30');
const tc = code.filter(l => /^T\d+M6$/.test(l));
ok(tc.length >= 1, `Werkzeugwechsel: ${tc.join(', ')}`);
// nach jedem Werkzeugwechsel: Spindel an, bevor geschnitten wird
let spindle = false, badCut = 0, maxS = 0, g0Low = 0, feedMissing = 0, feed = 0, zNow = 5;
for (const l of code) {
  if (/^T\d+M6/.test(l)) { spindle = false; continue; }
  const S = l.match(/S(\d+)/); if (S && /M3/.test(l)) { spindle = true; maxS = Math.max(maxS, +S[1]); }
  if (/M5\b/.test(l)) spindle = false;
  const F = l.match(/F([\d.]+)/); if (F) feed = +F[1];
  if (/^G[123]\b/.test(l) || (/^[XYZ]/.test(l) && !/^G0/.test(l))) { if (!spindle) badCut++; }
  if (/^G1(?!\d)/.test(l) && !feed) feedMissing++;
}
ok(badCut === 0, `kein Schnitt bei stehender Spindel (${badCut})`);
ok(maxS <= 13000 && maxS > 0, `Drehzahl max. ${maxS} U/min (Carvera Air ≤ 13 000)`);
ok(feedMissing === 0, 'jeder G1 hat einen Vorschub');
// Grenzen
const m = r.moves, ST = 5;
let b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
for (let i = 0; i < m.length; i += ST) for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], m[i + 1 + k]); b[k + 3] = Math.max(b[k + 3], m[i + 1 + k]); }
console.log(`Verfahrbereich X ${b[0].toFixed(2)} … ${b[3].toFixed(2)}, Y ${b[1].toFixed(2)} … ${b[4].toFixed(2)}, Z ${b[2].toFixed(2)} … ${b[5].toFixed(2)}`);
ok(b[3] - b[0] < 300 && b[4] - b[1] < 200, 'passt in den Arbeitsbereich 300 × 200 mm');
if (W) ok(b[0] > -15 && b[3] < W + 15 && b[1] > -15 && b[4] < Dp + 15, 'bleibt in der Nähe des Rohteils (±15 mm)');
if (H) ok(b[2] >= -H - 1, `nicht tiefer als Rohteilunterseite + 1 mm (${b[2].toFixed(2)} ≥ ${-H - 1})`);
console.log(`${lines.length} Zeilen, ${m.length / ST} Bewegungen`);
console.log(fails ? `${fails} FEHLER` : 'NC-Prüfung bestanden.');
process.exit(fails ? 1 : 0);
