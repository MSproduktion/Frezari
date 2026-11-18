// Wege und Belastung: Helix-Bohrung, kürzeste Bohrreihenfolge, Luftschnitte schneller, Wasserlinie ohne senkrechtes
// Eintauchen ins Material, Vorschub in Innenkreisen, Spirale/Radial/Konturparallel, Kontur-Einstieg an freier Stelle
import { Grid, rasterizeMesh, NEG } from '../src/core/grid.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { tourOrder } from '../src/core/ops2.js';
import { initialStock, StockSim } from '../src/core/stocksim.js';
import { demoPart, holePlate } from '../src/core/testparts.js';
import { meshBounds, computeFaceGroups } from '../src/core/importers.js';
import { findHoles } from '../src/core/holes.js';
import { STRIDE, MOVE, pathStats } from '../src/core/toolpath.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const setup = (pos, stock, h = 0.2) => {
  const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, h, 12);
  const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
  return { grid, Hc, Hk, meshPos: pos, stock, modelBox: meshBounds(pos), machine: { rapidFeed: 3000 }, cache: new Map() };
};
const gouge = (c, S) => { let n = 0; for (let k = 0; k < c.grid.n; k++) if (c.Hc[k] > NEG / 2 && S[k] < c.Hc[k] - 0.05) n++; return n; };
const T3 = Object.assign(defaultTool('flat', 3), { id: 't3', fluteLength: 25, stickout: 30 });
const T6 = Object.assign(defaultTool('flat', 6), { id: 't6', fluteLength: 22, stickout: 30 });
const B3 = Object.assign(defaultTool('ball', 3), { id: 'b3', fluteLength: 15, stickout: 25 });
const run = (c, type, tool, S, patch = {}, load = true) => { const op = Object.assign(defaultOp(type, tool), patch); return computeOperation(c, op, tool, S, { load: load ? { stock: S, material: 'alu' } : null }).then(r => Object.assign(r, { op })); };

// 1) Helix-Bohrung: Bohrungen bis zur Wand frei, Teil unverletzt, Vorschub an der Schneide
{
  const pos = holePlate(), st = { type: 'box', xmin: -2, ymin: -2, zmin: 0, xmax: 62, ymax: 42, zmax: 19 }, c = setup(pos, st, 0.1);
  const holes = findHoles(pos, computeFaceGroups(pos)).filter(h => h.internal);
  const r = await run(c, 'bore', T3, initialStock(c.grid, st), { holeData: holes });
  let open = 0, tot = 0;
  for (const hh of holes) for (let a = 0; a < 24; a++) for (const f of [0.3, 0.85]) {
    const x = hh.cx + hh.r * f * Math.cos(a * Math.PI / 12), y = hh.cy + hh.r * f * Math.sin(a * Math.PI / 12);
    const k = Math.floor((y - c.grid.y0) / c.grid.h) * c.grid.nx + Math.floor((x - c.grid.x0) / c.grid.h);
    tot++; if (r.Sout[k] <= hh.zmin + 0.05) open++;
  }
  ok(open === tot && gouge(c, r.Sout) === 0, `Helix-Bohrung: ${open}/${tot} Punkte in den Bohrungen frei, Teil unverletzt`);
  let fMax = 0; for (let o = 0; o < r.moves.length; o += STRIDE) if (r.moves[o] === MOVE.RAMP) fMax = Math.max(fMax, r.moves[o + 4]);
  ok(fMax > 0 && fMax < r.op.feed * 0.9, `Helix: Mitte langsamer als der Vorschub an der Schneide (${Math.round(fMax)} < ${r.op.feed} mm/min)`);
  // Kontur innen: Kreise mit angepasstem Vorschub
  const pi = await run(c, 'profile', T3, initialStock(c.grid, st), { side: 'inner', stepdown: 3 }, false);
  let fIn = Infinity; for (let o = 0; o < pi.moves.length; o += STRIDE) if (pi.moves[o] === MOVE.CUT) fIn = Math.min(fIn, pi.moves[o + 4]);
  ok(fIn < pi.op.feed * 0.9, `Kontur innen: Vorschub in kleinen Kreisen an der Schneide gerechnet (${Math.round(fIn)} < ${pi.op.feed})`);
}

// 2) kürzeste Rundreise (Bohrungen): nie länger als „nächster zuerst“, bei einem Zickzack-Raster kürzer
{
  const pts = []; for (let i = 0; i < 6; i++) for (let j = 0; j < 5; j++) pts.push([i * 10 + (j % 2) * 3, j * 7 + (i % 3)]);
  const len = (o) => { let L = Math.hypot(o[0][0], o[0][1]); for (let i = 1; i < o.length; i++) L += Math.hypot(o[i][0] - o[i - 1][0], o[i][1] - o[i - 1][1]); return L; };
  const nn = []; { const rest = pts.slice(); let p = [0, 0]; while (rest.length) { let bi = 0, bd = Infinity; rest.forEach((q, i) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < bd) { bd = d; bi = i; } }); p = rest.splice(bi, 1)[0]; nn.push(p); } }
  const t = tourOrder(pts, (q) => q, null);
  ok(t.length === pts.length && new Set(t).size === pts.length && len(t) <= len(nn) + 1e-9, `Bohrreihenfolge 2-opt: ${len(t).toFixed(0)} mm statt ${len(nn).toFixed(0)} mm (nächster zuerst)`);
}

// 3) Luftschnitte schneller, Wasserlinie ohne senkrechtes Eintauchen, neue Schlichtmuster
{
  const pos = demoPart(), st = { type: 'box', xmin: -2, ymin: -2, zmin: 0, xmax: 52, ymax: 32, zmax: 22 }, c = setup(pos, st, 0.25);
  const S0 = initialStock(c.grid, st);
  const a1 = await run(c, 'adaptive', T6, S0, { finish: false });
  const a0 = await run(c, 'adaptive', T6, S0, { finish: false, airFeed: false });
  const fast = (() => { let n = 0; for (let o = 0; o < a1.moves.length; o += STRIDE) if (a1.moves[o] === MOVE.CUT && a1.moves[o + 4] > a1.op.feed * 1.05) n++; return n; })();
  const t1 = pathStats(a1.moves).timeMin, t0 = pathStats(a0.moves).timeMin;
  ok(fast > 0 && t1 < t0 && gouge(c, a1.Sout) === 0, `Adaptiv: Luftschnitte im Verbindungsvorschub (${fast} Stücke, ${t0.toFixed(2)} → ${t1.toFixed(2)} min)`);
  const S1 = a1.Sout;
  const wl = await run(c, 'waterline', B3, S1, {}, false);
  const sim = new StockSim(c.grid, S1.slice(), toolProfile(B3));
  let plunge = 0, leads = 0, m = wl.moves;
  for (let o = STRIDE; o < m.length; o += STRIDE) {
    const rem = m[o] <= MOVE.LEAD ? sim.segment(m[o - STRIDE + 1], m[o - STRIDE + 2], m[o - STRIDE + 3], m[o + 1], m[o + 2], m[o + 3], m[o]) : 0;
    if (m[o] === MOVE.PLUNGE) plunge += rem;
    if (m[o] === MOVE.LEAD) leads++;
  }
  ok(plunge < 1 && gouge(c, wl.Sout) === 0, `Wasserlinie: kein senkrechtes Eintauchen ins Material (${plunge.toFixed(2)} mm³), ${leads} Anfahrbogen-Punkte`);
  const raster = await run(c, 'parallel', B3, S1, { parPattern: 'raster' }, false);
  const tr0 = pathStats(raster.moves).timeMin;
  for (const pat of ['offset', 'spiral', 'radial']) {
    const r = await run(c, 'parallel', B3, S1, { parPattern: pat }, false);
    const t = pathStats(r.moves).timeMin;
    ok(r.moves.length > 1000 && gouge(c, r.Sout) === 0 && (pat !== 'offset' || t < tr0), `Parallel „${pat}“: ${t.toFixed(1)} min (Parallel ${tr0.toFixed(1)} min), Teil unverletzt`);
  }
  // Kontur mit Rohteil bündig an einer Seite: Ebenenwechsel über die freie Stelle statt langer Rampe
  const stF = { type: 'box', xmin: 0, ymin: -2, zmin: 0, xmax: 52, ymax: 32, zmax: 22 }, cF = setup(pos, stF, 0.25);
  const pf = await run(cF, 'profile', T6, initialStock(cF.grid, stF), {}, false);
  let ramp = 0; for (let o = STRIDE; o < pf.moves.length; o += STRIDE) if (pf.moves[o] === MOVE.RAMP) ramp += Math.hypot(pf.moves[o + 1] - pf.moves[o - STRIDE + 1], pf.moves[o + 2] - pf.moves[o - STRIDE + 2]);
  const pr = await run(c, 'profile', T6, S0, {}, false);
  let ramp0 = 0; for (let o = STRIDE; o < pr.moves.length; o += STRIDE) if (pr.moves[o] === MOVE.RAMP) ramp0 += Math.hypot(pr.moves[o + 1] - pr.moves[o - STRIDE + 1], pr.moves[o + 2] - pr.moves[o - STRIDE + 2]);
  ok(ramp < ramp0 * 0.7 && gouge(cF, pf.Sout) === 0, `Kontur: freie Seite zum Absenken genutzt (Rampe ${ramp.toFixed(0)} statt ${ramp0.toFixed(0)} mm)`);
}

console.log(fails ? `${fails} FEHLER` : 'Optimierungen: alles bestanden.');
process.exit(fails ? 1 : 0);
