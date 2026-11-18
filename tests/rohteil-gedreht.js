// Frei gedrehtes Rohteil (Quader/Zylinder schräg in der Maschine): Oberseite im Höhenraster stimmt, Quader drumherum
// stimmt, und Planen fährt nur dort, wo Material ist (nicht im Quader um ein rundes/gedrehtes Rohteil in der Luft).
import { Grid, rasterizeMesh } from '../src/core/grid.js';
import { defaultTool } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock, makeSolid, solidSpan, solidContains } from '../src/core/stocksim.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const rot = (ax, deg) => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return ax === 0 ? [[1, 0, 0], [0, c, -s], [0, s, c]] : ax === 1 ? [[c, 0, s], [0, 1, 0], [-s, 0, c]] : [[c, -s, 0], [s, c, 0], [0, 0, 1]]; };
const near = (a, b, t = 1e-6) => Math.abs(a - b) < t;

// 1) Würfel 20 mm um X 45° gekippt, Oberkante 0: Grat oben bei y = 0, Quader drumherum ±10√2
const cube = makeSolid('box', { h: [10, 10, 10] }, rot(0, 45), 0, 0, 0);
const s2 = 10 * Math.SQRT2;
ok(near(cube.ymax, s2) && near(cube.xmax, 10) && near(cube.zmin, -2 * s2) && near(cube.zmax, 0), `Würfel 45°: Quader drumherum ±${s2.toFixed(2)} in Y, Höhe ${(2 * s2).toFixed(2)}`);
ok(near(solidSpan(cube, 0, 0)[1], 0) && near(solidSpan(cube, 0, s2 / 2)[1], -s2 / 2, 1e-9) && solidSpan(cube, 0, s2 + 0.01) === null && solidSpan(cube, 10.01, 0) === null, 'Würfel 45°: Dachform oben, außen nichts');
ok(solidContains(cube, 0, 0, -s2) && !solidContains(cube, 0, s2 * 0.9, -0.5), 'Punkt im Körper erkannt');

// 2) Rundmaterial liegend über die freie Drehung (Y 90°) = bisheriges liegendes Rundmaterial (gewölbte Oberseite)
const cyl = makeSolid('cyl', { r: 15, hl: 40 }, rot(1, 90), 5, 0, 30);
const grid = Grid.around(-60, -30, 60, 30, 0.5, 0);
const S = initialStock(grid, cyl);
const Sx = initialStock(grid, { type: 'cylx', cx: 5, cy: 0, r: 15, zc: 15, len: 80, xmin: -35, xmax: 45, ymin: -15, ymax: 15 });
let maxd = 0, diff = 0; for (let k = 0; k < grid.n; k++) { if ((S[k] > -1e8) !== (Sx[k] > -1e8)) diff++; else if (S[k] > -1e8) maxd = Math.max(maxd, Math.abs(S[k] - Sx[k])); }
ok(diff === 0 && maxd < 1e-3, `Zylinder Y 90° = liegend entlang X (Abweichung ${maxd.toExponential(1)}, ${diff} Randzellen anders)`);
// um Z 30° schräg auf dem Tisch: Oberkante bleibt 30, Achse schräg
const cyl30 = makeSolid('cyl', { r: 15, hl: 40 }, [rot(2, 30), rot(1, 90)].reduce((A, B) => A.map((r, i) => [0, 1, 2].map(j => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]))), 0, 0, 30);
const ax = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
ok(near(solidSpan(cyl30, 20 * ax[0], 20 * ax[1])[1], 30, 1e-9) && solidSpan(cyl30, 0, 20) === null && near(cyl30.zmax, 30), 'Zylinder schräg (Z 30°): Grat entlang der Achse oben, quer daneben nichts');

// 3) Planen auf rundem Rohteil (stehend Ø40) und schräg gedrehtem Quader: keine Schnitte weit weg vom Material
const flat = new Float32Array([-100, -100, -50, 100, -100, -50, 0, 100, -50]);   // Modell tief unten (stört nicht)
const g = Grid.around(-50, -50, 50, 50, 0.25, 8);
const { center: Hc, cons: Hk } = rasterizeMesh(flat, g);
const face = async (stock) => {
  const ctx = { grid: g, Hc, Hk, meshPos: flat, stock, modelBox: { xmin: -20, ymin: -20, zmin: -50, xmax: 20, ymax: 20, zmax: -50 }, machine: { rapidFeed: 3000 } };
  const tool = Object.assign(defaultTool('flat', 6), { fluteLength: 22 });
  const op = Object.assign(defaultOp('face', tool, 'alu'), { depth: 1, stepdown: 1, finish: false });
  const S0 = initialStock(g, stock);
  const r = await computeOperation(ctx, op, tool, S0.slice());
  const m = r.moves; let cut = 0, air = 0;
  for (let i = STRIDE; i < m.length; i += STRIDE) {
    if (m[i] !== MOVE.CUT) continue;
    const n = Math.max(1, Math.ceil(Math.hypot(m[i + 1] - m[i - STRIDE + 1], m[i + 2] - m[i - STRIDE + 2]) / 0.5));
    for (let s = 0; s <= n; s++) {
      const x = m[i - STRIDE + 1] + (m[i + 1] - m[i - STRIDE + 1]) * s / n, y = m[i - STRIDE + 2] + (m[i + 2] - m[i - STRIDE + 2]) * s / n;
      cut++;
      // Werkzeugmitte weiter als Überstand (1,5 R = 4,5) + 0,5 vom Material entfernt = Luft
      let hit = false; for (let a = 0; a < 16 && !hit; a++) { const sp = stock.type === 'solid' ? solidSpan(stock, x + 5 * Math.cos(a * Math.PI / 8), y + 5 * Math.sin(a * Math.PI / 8)) : Math.hypot(x + 5 * Math.cos(a * Math.PI / 8) - stock.cx, y + 5 * Math.sin(a * Math.PI / 8) - stock.cy) <= stock.r ? [0, 0] : null; if (sp) hit = true; }
      if (!hit && (stock.type !== 'solid' || !solidSpan(stock, x, y))) air++;
    }
  }
  return { cut, air };
};
const rc = await face({ type: 'cyl', cx: 0, cy: 0, r: 20, zmin: -60, zmax: 0, xmin: -20, xmax: 20, ymin: -20, ymax: 20 });
ok(rc.cut > 100 && rc.air === 0, `Planen auf Rundmaterial: ${rc.cut} Schnittpunkte, ${rc.air} in der Luft`);
const rb = await face(makeSolid('box', { h: [25, 10, 30] }, rot(2, 35), 0, 0, 0));
ok(rb.cut > 100 && rb.air === 0, `Planen auf schräg liegendem Quader (Z 35°): ${rb.cut} Schnittpunkte, ${rb.air} in der Luft`);

console.log(fails ? `${fails} FEHLER` : 'Gedrehtes Rohteil: alles bestanden.');
process.exit(fails ? 1 : 0);
