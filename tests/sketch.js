// 2D-Zeichnungen: SVG/DXF lesen (Einheiten, Bögen, Kreise), Züge verbinden, Dreiecke (mit Loch), 3D-Teil hochziehen
import { parseSVG, parseDXF, triangulate, polyArea, extrudeSketch, nestPolys, polysBounds, rasterOutlines } from '../src/core/sketch.js';
import { isoContours } from '../src/core/contour.js';
import { Grid, rasterizeMesh, NEG } from '../src/core/grid.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const near = (a, b, t) => Math.abs(a - b) <= t;
// SVG: 100 × 60 mm, Rechteck 80 × 40 mit Loch Ø20, Pfad mit Bogen
const svg = `<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="60mm" viewBox="0 0 100 60">
  <g transform="translate(10,10)"><rect x="0" y="0" width="80" height="40"/><circle cx="20" cy="20" r="10"/></g>
  <path d="M 60 20 h 10 a 5 5 0 0 1 0 10 h -10 z"/></svg>`;
const S = parseSVG(svg);
const N = nestPolys(S), areas = N.map(c => Math.abs(polyArea(c.pts))).sort((a, b) => b - a);
ok(S.length === 3 && S.every(p => p.closed), `SVG: 3 geschlossene Züge (${S.length})`);
ok(near(areas[0], 3200, 0.5) && near(areas[1], Math.PI * 100, 0.5), `SVG: Flächen ${areas.map(a => a.toFixed(1)).join(', ')} (3200, 314,2, ${(100 + Math.PI * 12.5).toFixed(1)})`);
const b = polysBounds(S); ok(near(b.ymax, -10, 1e-6) && near(b.ymin, -50, 1e-6), `SVG: Y nach oben gespiegelt (y ${b.ymin}…${b.ymax})`);
ok(N.filter(c => c.depth === 1).length === 2, 'SVG: Kreis und Langloch liegen im Rechteck (Tiefe 1)');
// Dreiecke mit Loch
const outer = N[0], holes = outer.children.map(c => c.pts), t = triangulate(outer.pts, holes);
let A = 0; for (let k = 0; k < t.length; k += 6) A += Math.abs(polyArea(t.slice(k, k + 6)));
const want = areas[0] - areas[1] - areas[2];
ok(near(A, want, 0.5), `Dreiecke: Fläche ${A.toFixed(1)} (soll ${want.toFixed(1)})`);
// DXF in Zoll, LWPOLYLINE mit Bulge (Halbkreis), CIRCLE, Linien die zu einem Zug werden
const dxf = ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '1', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES',
  '0', 'LWPOLYLINE', '8', '0', '90', '2', '70', '1', '10', '0', '20', '0', '42', '1', '10', '2', '20', '0', '42', '1',
  '0', 'CIRCLE', '8', '0', '10', '5', '20', '5', '40', '0.5',
  '0', 'LINE', '10', '10', '20', '0', '11', '11', '21', '0', '0', 'LINE', '10', '11', '20', '0', '11', '11', '21', '1', '0', 'LINE', '10', '10', '20', '1', '11', '11', '21', '1', '0', 'LINE', '10', '10', '20', '0', '11', '10', '21', '1',
  '0', 'ENDSEC', '0', 'EOF'].join('\n');
const D = parseDXF(dxf), dA = D.map(p => Math.abs(polyArea(p.pts))).sort((a, b) => b - a);
ok(D.length === 3 && D.every(p => p.closed), `DXF: 3 geschlossene Züge (Linien verbunden) (${D.length})`);
ok(near(dA[0], Math.PI * 25.4 * 25.4, 2) && near(dA[1], 645.16, 0.3) && near(dA[2], Math.PI * 12.7 * 12.7, 0.6), `DXF: Zoll → mm, Flächen ${dA.map(a => a.toFixed(1)).join(', ')}`);
// Hochziehen: ausschneiden (Loch durch) und Taschen
const pos = extrudeSketch(S, { mode: 'cut', thick: 8 }), grid = Grid.around(0, -60, 100, 0, 0.25, 2), { center: H } = rasterizeMesh(pos, grid);
const hAt = (x, y) => H[grid.idx ? grid.idx(x, y) : (Math.floor((y - grid.y0) / grid.h) * grid.nx + Math.floor((x - grid.x0) / grid.h))];
ok(near(hAt(15, -15), 8, 1e-3) && hAt(30, -30) <= NEG / 2 && hAt(95, -55) <= NEG / 2, `ausschneiden: Teil 8 hoch, Loch frei, außen frei (${hAt(15, -15)}, ${hAt(30, -30)})`);
const pos2 = extrudeSketch(S, { mode: 'pocket', thick: 8, depth: 3 }), { center: H2 } = rasterizeMesh(pos2, grid);
const h2 = (x, y) => H2[Math.floor((y - grid.y0) / grid.h) * grid.nx + Math.floor((x - grid.x0) / grid.h)];
ok(near(h2(15, -15), 5, 1e-3) && near(h2(30, -30), 8, 1e-3) && near(h2(7, -7), 8, 1e-3), `Taschen: Rechteck 3 tief, Kreis bleibt als Insel oben, Rand oben (${h2(15, -15)}, ${h2(30, -30)}, ${h2(7, -7)})`);
// Umriss aus Raster (Text): Quadrat 20 × 20 px, 0,1 mm/px
const w = 40, hh = 30, img = new Float32Array(w * hh); for (let y = 5; y < 25; y++) for (let x = 10; x < 30; x++) img[y * w + x] = 1;
const R = rasterOutlines(img, w, hh, 0.1, isoContours);
ok(R.length === 1 && near(Math.abs(polyArea(R[0].pts)), 4, 0.1), `Raster-Umriss: 1 Zug, Fläche ${R.length ? Math.abs(polyArea(R[0].pts)).toFixed(2) : '-'} mm² (soll 4)`);
console.log(fails ? `${fails} Fehler` : 'Alle Zeichnungs-Tests bestanden.');
process.exit(fails ? 1 : 0);
