// Stützbolzen: automatisch an den Blattspitzen eines Propellers, Größe/Länge bis zum Rohteilrand, keine Bearbeitung
// fräst hinein, die Fase sucht keine Kanten an den Stützen
import { Grid, rasterizeMesh } from '../src/core/grid.js';
import { defaultTool } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock } from '../src/core/stocksim.js';
import { meshBounds } from '../src/core/importers.js';
import { supportMesh, autoSupports, supportAt, distToStockEdge } from '../src/core/supports.js';
import { chamferEdgeList } from '../src/core/chamfer.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };

// Propeller: Nabe (Achteck-Prisma r 6, z 0..6) und 3 dünne Blätter (Länge 30, Breite 8, Dicke 2, z 2..4)
const o = [];
const quad = (a, b, c, d) => o.push(...a, ...b, ...c, ...a, ...c, ...d);
function prism(pts, z0, z1) {
  const n = pts.length;
  for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; quad([...a, z0], [...b, z0], [...b, z1], [...a, z1]); }
  for (let i = 1; i < n - 1; i++) { o.push(...pts[0], z1, ...pts[i], z1, ...pts[i + 1], z1); o.push(...pts[0], z0, ...pts[i + 1], z0, ...pts[i], z0); }
}
prism(Array.from({ length: 8 }, (_, k) => [6 * Math.cos(k * Math.PI / 4), 6 * Math.sin(k * Math.PI / 4)]), 0, 6);
for (const deg of [0, 120, 240]) {
  const a = deg * Math.PI / 180, u = [Math.cos(a), Math.sin(a)], v = [-u[1], u[0]];
  const P = (s, t) => [s * u[0] + t * v[0], s * u[1] + t * v[1]];
  prism([P(4, -4), P(34, -4), P(34, 4), P(4, 4)], 2, 4);
}
const part = new Float32Array(o), mb = meshBounds(part);
const stock = { type: 'box', xmin: -40, ymin: -40, zmin: -1, xmax: 40, ymax: 40, zmax: 7 };

// 1) automatisch: 3 Stützen an den Blattspitzen, waagerecht bis zum Rohteilrand, höchstens so dick wie das Blatt
const sup = autoSupports(part, stock, mb, { count: 3, shape: 'box', w: 4, hgt: 3 });
const angs = sup.map(s => ((s.ang % 360) + 360) % 360).sort((a, b) => a - b);
const near = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b)) < 6;
const cxm = 0, cym = 0;
ok(sup.length === 3 && near(angs[0], 0) && near(angs[1], 120) && near(angs[2], 240), `3 Stützen an den Blattspitzen (Richtungen ${angs.map(a => a.toFixed(0)).join(', ')}°)`);
ok(sup.every(s => Math.abs(s.z - 3) < 0.05 && s.hgt <= 2 + 1e-9), `mittig im Blatt (Z ${sup.map(s => s.z).join(', ')}), Höhe höchstens Blattdicke (${sup.map(s => s.hgt).join(', ')})`);
ok(sup.every(s => { const a = s.ang * Math.PI / 180; return Math.abs(distToStockEdge(stock, s.x, s.y, Math.cos(a), Math.sin(a)) + 0.5 - s.len) < 0.01 && Math.hypot(s.x - cxm, s.y - cym) > 30; }), 'Länge bis zum Rohteilrand, Ansatz an der Spitze');
const cy = supportAt(part, { type: 'cyl', cx: 0, cy: 0, r: 45, zmin: -1, zmax: 7 }, mb, 20, 0, { shape: 'cyl', w: 5 });
ok(cy.shape === 'cyl' && cy.w <= 2 + 1e-9 && Math.abs(cy.len - (45 - Math.hypot(cy.x, cy.y) + 0.5)) < 0.05, `Zylinder: Ø höchstens Blattdicke (${cy.w}), Länge bis Rundmaterial (${cy.len})`);
ok(supportMesh(sup).length === 3 * 12 * 9 && supportMesh([cy]).length > 0, 'Dreiecke der Stützen');

// 2) Ausräumen: die Stützen bleiben stehen (Höhenraster über jeder Stütze nicht unter ihrer Oberkante)
const pos = new Float32Array(part.length + supportMesh(sup).length); pos.set(part); pos.set(supportMesh(sup), part.length);
const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, 0.25, 8);
const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
const ctx = { grid, Hc, Hk, meshPos: pos, partPos: part, stock, modelBox: mb, machine: { rapidFeed: 3000 }, cache: new Map() };
const T3 = Object.assign(defaultTool('flat', 3), { id: 't3', fluteLength: 12, stickout: 20 });
const ad = Object.assign(defaultOp('adaptive', T3), { finish: false, stockRadial: 0.2, stockAxial: 0.1, bottomMode: 'value', bottom: 0 });
const r = await computeOperation(ctx, ad, T3, initialStock(grid, stock));
let worst = Infinity, cells = 0;
for (const s of sup) {
  const a = s.ang * Math.PI / 180;
  for (let t = 1; t < s.len - 1; t += 0.5) for (const q of [-s.w / 2 + 0.3, 0, s.w / 2 - 0.3]) {
    const x = s.x + Math.cos(a) * t - Math.sin(a) * q, y = s.y + Math.sin(a) * t + Math.cos(a) * q;
    if (x < stock.xmin + 0.3 || x > stock.xmax - 0.3 || y < stock.ymin + 0.3 || y > stock.ymax - 0.3) continue;
    const k = Math.floor((y - grid.y0) / grid.h) * grid.nx + Math.floor((x - grid.x0) / grid.h);
    worst = Math.min(worst, r.Sout[k] - (s.z + s.hgt / 2)); cells++;
  }
}
ok(cells > 100 && worst > -0.02, `Ausräumen: Stützen bleiben stehen (tiefste Stelle ${worst.toFixed(3)} mm unter/über Oberkante, ${cells} Punkte)`);
// zwischen den Stützen ist ausgeräumt (Teil hängt nur an den Stützen)
const kFree = Math.floor((25 * Math.sin(Math.PI / 3) - grid.y0) / grid.h) * grid.nx + Math.floor((25 * Math.cos(Math.PI / 3) - grid.x0) / grid.h);
ok(r.Sout[kFree] < 0.5, `zwischen den Blättern ausgeräumt (Z ${r.Sout[kFree].toFixed(2)})`);

// 3) Fase: keine Kanten an den Stützen (nur am Teil)
const ch = Object.assign(defaultOp('chamfer', Object.assign(defaultTool('chamfer', 6), { id: 'c6' })), { edgeMode: 'auto' });
const edges = chamferEdgeList(ctx, ch, Object.assign(defaultTool('chamfer', 6), { id: 'c6' }));
const onSup = edges.filter(e => { for (let i = 0; i < e.Q.length; i += 3) if (Math.hypot(e.Q[i] - cxm, e.Q[i + 1] - cym) > 36) return true; return false; }).length;
ok(edges.length > 0 && onSup === 0, `Fase: ${edges.length} Kanten am Teil, ${onSup} an den Stützen`);

console.log(fails ? `${fails} FEHLER` : 'Stützbolzen: alles bestanden.');
process.exit(fails ? 1 : 0);
