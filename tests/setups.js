// Aufspannungen in beliebiger Lage: Ausgangs-Rohteil aus den vorherigen (genau). Block 70 × 70 × 50, Aufspannung 1 fräst
// eine Tasche 30 × 30 × 20 und einen Durchbruch 10 × 10 in der Ecke. Gewendet um X: Tasche unsichtbar (unten), Durchbruch
// frei. Auf die Seite gekippt: der Durchbruch ist von oben bis 10 mm tief frei. Bis genau auf die Unterseite gefräst = frei.
import { Grid, NEG } from '../src/core/grid.js';
import { deriveStock, stockSpan } from '../src/core/setups.js';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const h = 0.2;
const st = { type: 'box', xmin: 0, xmax: 70, ymin: 0, ymax: 70, zmin: 0, zmax: 50 };
const g0 = Grid.around(0, 0, 70, 70, h, 2);
const S = new Float32Array(g0.n).fill(NEG);
for (let j = 0; j < g0.ny; j++) for (let i = 0; i < g0.nx; i++) {
  const x = g0.cx(i), y = g0.cy(j); if (!stockSpan(st, x, y)) continue;
  let v = 50; if (x > 20 && x < 50 && y > 20 && y < 50) v = 30; if (x < 10 && y < 10) v = 0; if (x > 60 && y > 60) v = NEG;
  S[j * g0.nx + i] = v;
}
const rows = (M, t) => M.map((r, k) => [...r, t[k]]);
const at = (D, g, x, y) => D[Math.floor((y - g.y0) / g.h) * g.nx + Math.floor((x - g.x0) / g.h)];
// gewendet um X: x0 = x, y0 = 70 − y, z0 = 50 − z
{
  const g1 = Grid.around(0, 0, 70, 70, h, 2), t0 = Date.now();
  const D = deriveStock(g1, st, [{ grid: g0, S, A: rows([[1, 0, 0], [0, -1, 0], [0, 0, -1]], [0, 70, 50]) }]);
  ok(Math.abs(at(D, g1, 35, 35) - 50) < 1e-3, `gewendet: über der Tasche volle Höhe (${at(D, g1, 35, 35)})`);
  ok(at(D, g1, 5, 65) <= NEG / 2, 'gewendet: bis genau auf die Unterseite gefräst = frei');
  ok(at(D, g1, 65, 5) <= NEG / 2, 'gewendet: Durchbruch frei');
  ok(Math.abs(at(D, g1, 35, 5) - 50) < 1e-3, `gewendet: sonst volle Höhe (${at(D, g1, 35, 5)}, ${Date.now() - t0} ms)`);
}
// auf die Seite gekippt (vordere Seite y0 = 0 nach oben): y0 = z, z0 = 50 − y (Rohteil 70 × 50 × 70)
{
  const st1 = { type: 'box', xmin: 0, xmax: 70, ymin: 0, ymax: 50, zmin: 0, zmax: 70 };
  const g1 = Grid.around(0, 0, 70, 50, h, 2);
  const D = deriveStock(g1, st1, [{ grid: g0, S, A: rows([[1, 0, 0], [0, 0, 1], [0, -1, 0]], [0, 0, 50]) }]);
  // Säule x = 65, y = 5 (z0 = 45): Durchbruch bei y0 > 60 → von oben (z = 70 ↔ y0 = 70) bis z = 60 frei
  ok(Math.abs(at(D, g1, 65, 5) - 60) < 0.05, `gekippt: über dem Durchbruch frei bis 10 mm Tiefe (${at(D, g1, 65, 5).toFixed(3)})`);
  // Säule x = 35, y = 10 (z0 = 40, in der Taschenhöhe 30 … 50): oben ist Material (y0 = 70 außerhalb der Tasche)
  ok(Math.abs(at(D, g1, 35, 10) - 70) < 1e-3, `gekippt: oben Material (${at(D, g1, 35, 10)})`);
  // zwei Aufspannungen: zusätzlich in Lage 2 oben 15 mm abgetragen → dort 55
  const S2 = new Float32Array(g1.n).fill(NEG); for (let k = 0; k < g1.n; k++) S2[k] = D[k] > NEG / 2 ? Math.min(D[k], 55) : NEG;
  const g2 = Grid.around(0, 0, 70, 70, h, 2);
  const D2 = deriveStock(g2, st, [{ grid: g0, S, A: rows([[1, 0, 0], [0, 1, 0], [0, 0, 1]], [0, 0, 0]) }, { grid: g1, S: S2, A: rows([[1, 0, 0], [0, 0, -1], [0, 1, 0]], [0, 50, 0]) }]);   // Lage 1 → Lage 2: y2 = 50 − z, z2 = y
  // zurück in Lage 1 von oben: wo y0 > 55 wurde in Lage 2 alles abgetragen → frei; sonst wie nach Aufspannung 1
  ok(at(D2, g2, 35, 60) <= NEG / 2 && Math.abs(at(D2, g2, 35, 35) - 30) < 0.05, `drei Aufspannungen: Abtrag aus beiden vorherigen (${at(D2, g2, 35, 60)}, ${at(D2, g2, 35, 35)?.toFixed(2)})`);
}
console.log(fails ? `${fails} FEHLER` : 'Aufspannungen (Rechenkern): bestanden.');
process.exit(fails ? 1 : 0);
