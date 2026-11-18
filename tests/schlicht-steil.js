// Schlichten „Rundungen und Schrägen auslassen“: nur senkrechte Wände und ebene Böden; die Kuppel bleibt für den
// Kugelfräser, Tasche und Zapfen werden wie bisher geschlichtet.
import { Grid, rasterizeMesh } from '../src/core/grid.js';
import { defaultTool } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock } from '../src/core/stocksim.js';
import { demoPart } from '../src/core/testparts.js';
import { meshBounds } from '../src/core/importers.js';
import { MeshQuery } from '../src/core/finish.js';
import { toolProfile } from '../src/core/tools.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const pos = demoPart(), mb = meshBounds(pos);   // Tasche x 4..30 / y 4..26 (Boden z 4), Zapfen r 3,5 bei (17,15) bis z 11, Kuppel r 8 bei (40,15) z 15..20
const stock = { type: 'box', xmin: -3, ymin: -3, zmin: 0, xmax: mb.xmax + 3, ymax: mb.ymax + 3, zmax: mb.zmax + 1 };
const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, 0.1, 8);
const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: mb, machine: { rapidFeed: 3000 } };
const S0 = initialStock(grid, stock);
const T6 = Object.assign(defaultTool('flat', 6), { fluteLength: 18, number: 1 });

async function run(steep) {
  const o = Object.assign(defaultOp('adaptive', T6, 'alu'), { stepdown: 3, finish: true, finishStepdown: 2, finishSteepOnly: steep });
  const r = await computeOperation(ctx, o, T6, S0.slice());
  const m = r.moves, f0 = r.info.finishFrom, c = { dome: 0, boss: 0, pocket: 0 };
  for (let i = f0; i < m.length / STRIDE; i++) {
    const o2 = i * STRIDE; if (m[o2] !== MOVE.CUT) continue;
    const x = m[o2 + 1], y = m[o2 + 2], z = m[o2 + 3];
    if (z > 15.05 && Math.hypot(x - 40, y - 15) < 11.5) c.dome++;
    else if (z > 4.05 && Math.abs(Math.hypot(x - 17, y - 15) - 6.5) < 0.05) c.boss++;
    else if (z > 4.05 && z < 15 && (Math.abs(x - 7) < 0.05 || Math.abs(y - 7) < 0.05 || Math.abs(y - 23) < 0.05)) c.pocket++;
  }
  // nie im Modell
  const mqG = new MeshQuery(pos, Object.assign({}, toolProfile(T6), { R: 2.998 }));
  let gouge = 0;
  for (let i = Math.max(1, f0); i < m.length / STRIDE; i++) { const o2 = i * STRIDE; if (m[o2] !== MOVE.RAPID && mqG.drop(m[o2 + 1], m[o2 + 2]) > m[o2 + 3] + 0.001) gouge++; }
  return { c, gouge, r };
}
const a = await run(false), b = await run(true);
console.log('  ohne:', JSON.stringify(a.c), 'mit:', JSON.stringify(b.c), 'Ebenen', a.r.info.finishLevels, '→', b.r.info.finishLevels);
ok(a.c.dome > 50 && b.c.dome === 0, `Kuppel: ohne Haken geschlichtet (${a.c.dome}), mit Haken ausgelassen (${b.c.dome})`);
ok(b.c.boss > 20 && b.c.boss >= 0.8 * a.c.boss, `Zapfen (senkrecht) weiter geschlichtet (${a.c.boss} → ${b.c.boss})`);
ok(b.c.pocket > 20 && b.c.pocket >= 0.8 * a.c.pocket, `Taschenwände (senkrecht) weiter geschlichtet (${a.c.pocket} → ${b.c.pocket})`);
ok(b.r.info.finishLevels < a.r.info.finishLevels, 'keine Zwischenbahnen für die Kuppel');
ok(a.gouge === 0 && b.gouge === 0, `nie im Modell (${a.gouge}/${b.gouge})`);
console.log(fails ? `${fails} FEHLER` : 'Schlichten ohne Rundungen: bestanden.');
process.exit(fails ? 1 : 0);
