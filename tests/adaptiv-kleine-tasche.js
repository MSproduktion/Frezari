// Nutzermeldung 06.12.2026 (OP.fwk, Restmaterial Ø1, Umschlingung 0,1 mm, Raster 0,16 mm): In kleinen geschlossenen
// Taschen tauchte der Fräser je Ebene mehrmals mit Helix ein („einmal eintauchen reicht doch für die Tasche“).
// Ursache: Das Soll je Schritt lag unter einer Rasterzelle; „kein Abtrag“ galt als nah genug am Soll, die Bahn nach der
// Helix fuhr ins Leere, brach ab, und die nächste Stelle wurde wieder eingestochen. Jetzt: je Ebene eine Helix, danach
// seitlich weiter. Geprüft: Helixe je Ebene, Tasche geräumt, nie ins Modell (Rust = JavaScript prüft tests/kern.js).
import { Grid, rasterizeMesh } from '../src/core/grid.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock, StockSim } from '../src/core/stocksim.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const box = (o, x0, y0, z0, x1, y1, z1) => { const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]; for (const t of [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]) for (const i of t) o.push(...v[i]); };
// Block 20 × 14, Oberseite 8 (= Rohteil oben), geschlossene Tasche 4,9 × 2,8 bis Boden 4 (wie die Innenräume der Ziffern)
const TOP = 8, FL = 4, PX0 = 7.5, PX1 = 12.4, PY0 = 5.6, PY1 = 8.4;
const p = [];
box(p, 0, 0, 0, 20, 14, FL);
box(p, 0, 0, FL, PX0, 14, TOP); box(p, PX1, 0, FL, 20, 14, TOP); box(p, PX0, 0, FL, PX1, PY0, TOP); box(p, PX0, PY1, FL, PX1, 14, TOP);
const pos = new Float32Array(p);
const stock = { type: 'box', xmin: 0, ymin: 0, zmin: 0, xmax: 20, ymax: 14, zmax: TOP };
const grid = Grid.around(0, 0, 20, 14, 0.16, 4);
const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
const ctx = () => ({ grid, Hc, Hk, meshPos: pos, stock, modelBox: { xmin: 0, ymin: 0, zmin: 0, xmax: 20, ymax: 14, zmax: TOP }, machine: { rapidFeed: 3000 }, cache: new Map() });
const S0 = initialStock(grid, stock);
const T1 = Object.assign(defaultTool('flat', 1), { id: 't1', fluteLength: 7 });
// Einstellungen wie beim Nutzer (Rest Ø1): Zustellung 0,5, Umschlingung 0,1, Helix Ø0,9 (min. 0,2), Aufmaß 0,1
const op = Object.assign(defaultOp('adaptive', T1, 'holz'), { stepdown: 0.5, optimalLoad: 0.1, helixDiameter: 0.9, helixMinDiameter: 0.2,
  stockRadial: 0.1, stockAxial: 0.1, allowPlunge: true, slotThrough: true, finish: false });

const run = async () => {
  const r = await computeOperation(ctx(), op, T1, S0);
  const mv = r.moves, n = mv.length / STRIDE, perZ = new Map();
  let prev = -1;
  for (let k = 0; k < n; k++) {
    const t = mv[k * STRIDE];
    if (t === MOVE.RAMP && prev !== MOVE.RAMP) {
      // Ebene = tiefster Punkt dieses Rampenstücks
      let zb = mv[k * STRIDE + 3]; for (let q = k; q < n && mv[q * STRIDE] === MOVE.RAMP; q++) zb = Math.min(zb, mv[q * STRIDE + 3]);
      const key = zb.toFixed(2); perZ.set(key, (perZ.get(key) || 0) + 1);
    }
    prev = t;
  }
  return { r, perZ };
};
const { r, perZ } = await run();
const levels = [...perZ.keys()].length, maxPer = Math.max(0, ...perZ.values()), total = [...perZ.values()].reduce((a, b) => a + b, 0);
ok(levels >= 7, `Helix auf jeder Ebene der Tasche (${levels} Ebenen)`);
ok(maxPer === 1, `je Ebene genau eine Helix (höchstens ${maxPer}, zusammen ${total}: ${JSON.stringify(Object.fromEntries(perZ))})`);
// Tasche geräumt bis Boden + Aufmaß (Mitte), nichts ins Modell (Simulation der Bahn gegen das Modell)
const S = S0.slice(); new StockSim(grid, S, toolProfile(T1)).run(r.moves, [r.moves[1], r.moves[2], r.moves[3]]);
const at = (x, y) => S[Math.floor(grid.gy(y)) * grid.nx + Math.floor(grid.gx(x))];
const zc = at((PX0 + PX1) / 2, (PY0 + PY1) / 2);
ok(zc < FL + 0.5, `Tasche bis unten geräumt (Mitte Z ${zc.toFixed(2)})`);
let gouge = 0; for (let k = 0; k < grid.n; k++) if (S[k] < Hc[k] - 0.02) gouge++;
ok(gouge === 0, `nie ins Modell (${gouge} Zellen)`);
console.log(fails ? `${fails} FEHLER` : 'alles OK');
process.exit(fails ? 1 : 0);
