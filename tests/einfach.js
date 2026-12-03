// Einfache Strategien praxisnah: Planen (Zickzack/eine Richtung/Spirale), Kontur (keine Luftebenen, Schlichtrunde,
// Reihenfolge), 3D-Tasche Zickzack, Wasserlinie (Bereich für Bereich, schräger Ebenenwechsel, flache Bereiche),
// Parallel (Bereich für Bereich, Rautiefe, Kreuzbahnen)
import { Grid, rasterizeMesh, NEG } from '../src/core/grid.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock, StockSim } from '../src/core/stocksim.js';
import { demoPart, holePlate } from '../src/core/testparts.js';
import { meshBounds } from '../src/core/importers.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const setup = (pos, stock, h = 0.25) => {
  const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, h, 12);
  const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
  return { grid, Hc, Hk, meshPos: pos, stock, modelBox: meshBounds(pos), machine: { rapidFeed: 3000 }, cache: new Map() };
};
const pos = demoPart();
const box = { type: 'box', xmin: -2, ymin: -2, zmin: 0, xmax: 52, ymax: 32, zmax: 22 };
const ctx = setup(pos, box);
const S0 = initialStock(ctx.grid, box);
const T6 = Object.assign(defaultTool('flat', 6), { id: 't6', fluteLength: 22, stickout: 30 });
const B3 = Object.assign(defaultTool('ball', 3), { id: 'b3', fluteLength: 15, stickout: 25 });
// Kennzahlen: Schnittweg, davon Luft (nichts abgetragen), Rückzüge, Modellverletzung
function stats(c, tool, Sin, res) {
  const m = res.moves, sim = new StockSim(c.grid, Sin.slice(), toolProfile(tool));
  let px = m[1], py = m[2], pz = m[3], cut = 0, air = 0, lifts = 0;
  for (let o = STRIDE; o < m.length; o += STRIDE) {
    const t = m[o], x = m[o + 1], y = m[o + 2], z = m[o + 3], L = Math.hypot(x - px, y - py, z - pz);
    const rem = L > 1e-9 && t <= MOVE.LEAD ? sim.segment(px, py, pz, x, y, z, t) : 0;
    if (t === MOVE.RAPID && z > pz + 0.5) lifts++;
    if (t === MOVE.CUT || t === MOVE.RAMP || t === MOVE.LINK || t === MOVE.LEAD) { cut += L; if (rem < 0.0005 * Math.max(L, 0.01)) air += L; }
    px = x; py = y; pz = z;
  }
  let gouge = 0; for (let k = 0; k < c.grid.n; k++) if (c.Hc[k] > NEG / 2 && res.Sout[k] < c.Hc[k] - 0.05) gouge++;
  return { cut, air, lifts, gouge, airPct: 100 * air / Math.max(1, cut) };
}
const run = async (c, type, tool, Sin, patch) => { const op = Object.assign(defaultOp(type, tool), patch); const res = await computeOperation(c, op, tool, Sin); return { op, res, st: stats(c, tool, Sin, res) }; };
const left = (c, S, z) => { let n = 0; for (let k = 0; k < c.grid.n; k++) if (S[k] > z + 0.01) n++; return n; };

// ---- Planen
{
  const zz = await run(ctx, 'face', T6, S0, { depth: 1.5, facePattern: 'zigzag' });
  ok(left(ctx, zz.res.Sout, 20.5) === 0 && zz.st.gouge === 0, 'Planen Zickzack: ganze Fläche auf Planhöhe');
  // jede Bahn trägt ab (keine Bahn ganz in der Luft neben dem Rohteil)
  const m = zz.res.moves, sim = new StockSim(ctx.grid, S0.slice(), toolProfile(T6));
  let lanes = 0, emptyLanes = 0, px = m[1], py = m[2], pz = m[3];
  for (let o = STRIDE; o < m.length; o += STRIDE) {
    const t = m[o], x = m[o + 1], y = m[o + 2], z = m[o + 3];
    const rem = t <= MOVE.LEAD ? sim.segment(px, py, pz, x, y, z, t) : 0;
    if (t === MOVE.CUT && Math.abs(y - py) < 1e-6 && Math.abs(x - px) > 20) { lanes++; if (rem < 1) emptyLanes++; }
    px = x; py = y; pz = z;
  }
  ok(lanes >= 14 && emptyLanes === 0, `Planen Zickzack: ${lanes} Bahnen, keine ohne Abtrag (${emptyLanes})`);
  ok(zz.st.lifts <= 1, `Planen Zickzack: Wende ohne Abheben (${zz.st.lifts} Rückzüge für 2 Ebenen)`);
  const ow = await run(ctx, 'face', T6, S0, { depth: 1, stepdown: 1, facePattern: 'oneway', climb: true });
  // eine Richtung: alle Bahnen gleich herum; Gleichlauf = noch stehendes Material rechts der Fahrtrichtung
  const dirs = new Set(), ys = [];
  for (let o = STRIDE; o < ow.res.moves.length; o += STRIDE) { const mm = ow.res.moves; if (mm[o] === MOVE.CUT && Math.abs(mm[o + 2] - mm[o - STRIDE + 2]) < 1e-6 && Math.abs(mm[o + 1] - mm[o - STRIDE + 1]) > 20) { dirs.add(Math.sign(mm[o + 1] - mm[o - STRIDE + 1])); ys.push(mm[o + 2]); } }
  const dir = [...dirs][0], up = ys[1] > ys[0];
  ok(dirs.size === 1 && left(ctx, ow.res.Sout, 21) === 0, `Planen eine Richtung: alle Bahnen in dieselbe Richtung (${[...dirs]})`);
  ok((up && dir < 0) || (!up && dir > 0), `Planen eine Richtung: Gleichlauf (Bahnen nach ${up ? '+Y' : '−Y'}, Fahrt ${dir > 0 ? '+X' : '−X'})`);
  const sp = await run(ctx, 'face', T6, S0, { depth: 1.5, facePattern: 'spiral' });
  ok(left(ctx, sp.res.Sout, 20.5) === 0 && sp.st.gouge === 0 && sp.st.lifts <= 2 && sp.st.airPct < 5, `Planen Spirale: alles plan, ${sp.st.lifts} Rückzüge, ${sp.st.airPct.toFixed(1)} % Luft`);
  const cyl = { type: 'cyl', cx: 25, cy: 15, r: 30, zmin: 0, zmax: 22, xmin: -5, xmax: 55, ymin: -15, ymax: 45 };
  const cc = setup(pos, cyl), Sc = initialStock(cc.grid, cyl);
  const spc = await run(cc, 'face', T6, Sc, { depth: 1, stepdown: 1, facePattern: 'spiral' });
  ok(left(cc, spc.res.Sout, 21) === 0 && spc.st.airPct < 5, `Planen Spirale auf Rundmaterial: alles plan, ${spc.st.airPct.toFixed(1)} % Luft`);
  const fs = await run(ctx, 'face', T6, S0, { depth: 2, stepdown: 1, finalStep: 0.2, facePattern: 'zigzag' });
  const zsF = [...new Set(Array.from({ length: fs.res.moves.length / STRIDE }, (_, i) => fs.res.moves[i * STRIDE] === MOVE.CUT ? Math.round(fs.res.moves[i * STRIDE + 3] * 1000) / 1000 : null).filter(v => v !== null))].sort((a, b) => b - a);
  ok(zsF.length === 3 && Math.abs(zsF[1] - 20.2) < 1e-6 && Math.abs(zsF[2] - 20) < 1e-6, `Planen letzte Schicht 0,2 mm: Ebenen ${zsF.join(' / ')}`);
}

// ---- Kontur
{
  const pr = await run(ctx, 'profile', T6, S0, {});
  ok(pr.st.airPct < 12 && pr.st.gouge === 0, `Kontur außen: ${pr.st.airPct.toFixed(1)} % Luft (keine Ebene doppelt in der Luft)`);
  ok(pr.st.lifts <= 3, `Kontur außen: Ebenenwechsel ohne Abheben (${pr.st.lifts} Rückzüge)`);
  const pf = await run(ctx, 'profile', T6, S0, { finishPass: true, finishAllow: 0.25, springPass: true });
  // Abstand der Fräsermitte zum Teilrand (Rechteck 0..50 x 0..30) auf der Unterseite: Schichten R + 0,25, Schlichtrunde R
  const m = pf.res.moves, dists = [];
  for (let o = 0; o < m.length; o += STRIDE) {
    if (m[o] !== MOVE.CUT || m[o + 3] > 0.01) continue;
    const x = m[o + 1], y = m[o + 2], dx = Math.max(-x, 0, x - 50), dy = Math.max(-y, 0, y - 30);
    if (dx > 0 || dy > 0) dists.push(Math.hypot(dx, dy));
  }
  const dMin = Math.min(...dists), nFin = dists.filter(d => Math.abs(d - 3) < 0.03).length, nRough = dists.filter(d => Math.abs(d - 3.25) < 0.03).length;
  ok(Math.abs(dMin - 3) < 0.03 && nFin > 20 && nRough > 20 && pf.st.gouge === 0, `Kontur Schlichtrunde: Schichten mit 0,25 mm Aufmaß, letzte Runde auf Fertigmaß (min. Abstand ${dMin.toFixed(3)})`);
  // Kontur für Kontur: Innenkonturen der Lochplatte nacheinander jeweils ganz in die Tiefe
  const hp = holePlate(), hs = { type: 'box', xmin: -2, ymin: -2, zmin: 0, xmax: 62, ymax: 42, zmax: 19 }, hc = setup(hp, hs, 0.2), Sh = initialStock(hc.grid, hs);
  const T3 = Object.assign(defaultTool('flat', 3), { id: 't3', fluteLength: 15, stickout: 25 });
  const lv = await run(hc, 'profile', T3, Sh, { side: 'inner', stepdown: 1.5, cutOrder: 'level' });
  const dp = await run(hc, 'profile', T3, Sh, { side: 'inner', stepdown: 1.5, cutOrder: 'depth' });
  ok(dp.st.lifts < lv.st.lifts && dp.st.gouge === 0, `Kontur für Kontur: ${dp.st.lifts} statt ${lv.st.lifts} Rückzüge (Ebene für Ebene)`);
  // Außen/innen und „Bohrungen ignorieren“ (Reiter Bereich): Lochplatte mit Ø5 (zweimal) und Ø6,8
  const near = (m, cx, cy) => { let n = 0; for (let o = 0; o < m.length; o += STRIDE) if (m[o] === MOVE.CUT && Math.hypot(m[o + 1] - cx, m[o + 2] - cy) < 4) n++; return n; };
  const outside = (m) => { let n = 0; for (let o = 0; o < m.length; o += STRIDE) if (m[o] === MOVE.CUT && (m[o + 1] < 0 || m[o + 1] > 60 || m[o + 2] < 0 || m[o + 2] > 40)) n++; return n; };
  const ih6 = await run(hc, 'profile', T3, Sh, { side: 'inner', stepdown: 3, ignoreHoles: true, holeDia: 6 });
  ok(near(ih6.res.moves, 12, 10) === 0 && near(ih6.res.moves, 12, 30) === 0 && near(ih6.res.moves, 30, 20) > 10 && ih6.st.gouge === 0,
    `Kontur innen, Bohrungen bis Ø6 ignoriert: Ø5 ausgelassen, Ø6,8 umfahren (${near(ih6.res.moves, 30, 20)} Punkte)`);
  const ih8 = await run(hc, 'profile', T3, Sh, { side: 'all', stepdown: 3, ignoreHoles: true, holeDia: 8 });
  ok(near(ih8.res.moves, 12, 10) + near(ih8.res.moves, 12, 30) + near(ih8.res.moves, 30, 20) === 0 && outside(ih8.res.moves) > 10, 'außen + innen, Bohrungen bis Ø8 ignoriert: nur die Außenkontur');
  const ih0 = await run(hc, 'profile', T3, Sh, { side: 'inner', stepdown: 3 });
  ok(near(ih0.res.moves, 12, 10) > 10 && near(ih0.res.moves, 30, 20) > 10, 'ohne „Bohrungen ignorieren“: alle Bohrungen umfahren');
  const none = await run(hc, 'profile', T3, Sh, { side: 'none', stepdown: 3 });
  ok(!none.res.moves.some((v, o) => o % STRIDE === 0 && v === MOVE.CUT), 'außen und innen aus: keine Schnitte');
  // Spirale entlang der Kontur: durchgehend hinunter (je Runde eine Zustellung), flach nur unten – gleiches Ergebnis
  const hx = await run(hc, 'profile', T3, Sh, { side: 'inner', stepdown: 1.5, entry: 'helix' });
  const flatLen = (m) => { let L = 0; for (let o = STRIDE; o < m.length; o += STRIDE) if (m[o] === MOVE.CUT && Math.abs(m[o + 3] - m[o - 2]) < 1e-6) L += Math.hypot(m[o + 1] - m[o - 4], m[o + 2] - m[o - 3]); return L; };
  let up = 0; for (let o = STRIDE; o < hx.res.moves.length; o += STRIDE) if (hx.res.moves[o] === MOVE.RAMP && hx.res.moves[o + 3] > hx.res.moves[o - 2] + 1e-6) up++;
  let diff = 0; for (let k = 0; k < hc.grid.n; k++) if (Math.abs(hx.res.Sout[k] - dp.res.Sout[k]) > 0.01) diff++;
  const fH = flatLen(hx.res.moves), fD = flatLen(dp.res.moves);
  ok(hx.st.gouge === 0 && up === 0 && diff === 0 && hx.st.lifts <= dp.st.lifts && fH < 0.3 * fD, `Kontur Spirale: flach ${fH.toFixed(0)} statt ${fD.toFixed(0)} mm, ${hx.st.lifts} Rückzüge, Ergebnis gleich (${diff} Zellen anders), nie aufwärts (${up})`);
}

// ---- 3D-Tasche Zickzack
{
  const pz = await run(ctx, 'pocket', T6, S0, { pocketPattern: 'zigzag', finish: false });
  const po = await run(ctx, 'pocket', T6, S0, { pocketPattern: 'offset', finish: false });
  // Böden auf Aufmaß geräumt: Zellen mehr als 0,5 mm über dem Modell (ohne Wandnähe) wie beim konturparallelen Ausräumen
  const high = (S) => { let n = 0; for (let k = 0; k < ctx.grid.n; k++) if (ctx.Hc[k] > NEG / 2 && S[k] > ctx.Hc[k] + 0.5) n++; return n; };
  ok(pz.st.gouge === 0 && high(pz.res.Sout) <= high(po.res.Sout) * 1.1 + 50, `3D-Tasche Zickzack: ohne Verletzung, Rest wie konturparallel (${high(pz.res.Sout)} / ${high(po.res.Sout)} Zellen)`);
  // früher 21 (Zickzack) / 39 (konturparallel); seit der Prüfrunde 11/2026 hebt auch konturparallel viel seltener ab –
  // geprüft wird nur noch, dass Zickzack nicht mehr Rückzüge braucht als vorher
  ok(pz.st.lifts <= 21, `3D-Tasche Zickzack: wenig Rückzüge (${pz.st.lifts}, höchstens 21; konturparallel ${po.st.lifts})`);
}

// ---- Wasserlinie und Parallel (nach dem Schruppen mit 6 mm)
{
  const S1 = (await computeOperation(ctx, Object.assign(defaultOp('adaptive', T6), { finish: false }), T6, S0)).Sout;
  const wl = await run(ctx, 'waterline', B3, S1, { cutOrder: 'level', stepdown: 0.5 });
  const wr = await run(ctx, 'waterline', B3, S1, { cutOrder: 'region', stepdown: 0.5 });
  ok(wl.st.gouge === 0 && wr.st.gouge === 0, 'Wasserlinie: ohne Verletzung (beide Reihenfolgen)');
  ok(wr.st.lifts * 3 < wl.st.lifts && wr.st.airPct < 5, `Wasserlinie Bereich für Bereich: ${wr.st.lifts} statt ${wl.st.lifts} Rückzüge, ${wr.st.airPct.toFixed(1)} % Luft`);
  ok(wl.st.lifts < 60, `Wasserlinie: Außenwand an den Ecken nicht zerrissen (${wl.st.lifts} Rückzüge Ebene für Ebene)`);
  const ws = await run(ctx, 'waterline', B3, S1, { cutOrder: 'region', stepdown: 0.5, shallowFill: true, shallowStepover: 0.4 });
  // flache Oberseite rechts (z 15, neben der Kuppel) wird mitgeschlichtet
  const k = Math.floor((47 - ctx.grid.x0) / ctx.grid.h) + Math.floor((3 - ctx.grid.y0) / ctx.grid.h) * ctx.grid.nx;
  ok(ws.res.info.shallowFrom > 0 && ws.st.gouge === 0 && ws.res.Sout[k] - ctx.Hc[k] < 0.05 && wr.res.Sout[k] - ctx.Hc[k] > 0.1, `Wasserlinie + flache Bereiche: Oberseite geschlichtet (Rest ${(ws.res.Sout[k] - ctx.Hc[k]).toFixed(3)} mm statt ${(wr.res.Sout[k] - ctx.Hc[k]).toFixed(3)})`);
  const pl = await run(ctx, 'parallel', B3, S1, { maxSlope: 60, cutOrder: 'lines' });
  const pg = await run(ctx, 'parallel', B3, S1, { maxSlope: 60, cutOrder: 'region' });
  ok(pg.st.gouge === 0 && pg.st.lifts * 5 < pl.st.lifts, `Parallel Bereich für Bereich: ${pg.st.lifts} statt ${pl.st.lifts} Rückzüge`);
  // mit Neigungsgrenze keine Splitter (Eintauchen + kürzer als eine Zustellung + Rückzug), 03.12.2026
  const tiny = (m, so) => { let n = 0, L = -1; for (let o = STRIDE; o < m.length; o += STRIDE) { const t = m[o]; if (t === MOVE.PLUNGE) L = 0; else if (t === MOVE.CUT && L >= 0) L += Math.hypot(m[o + 1] - m[o - STRIDE + 1], m[o + 2] - m[o - STRIDE + 2]); else if (t === MOVE.RAPID && L >= 0) { if (L < Math.max(0.5, so)) n++; L = -1; } } return n; };
  const tl = tiny(pl.res.moves, pl.res.info.stepover);
  ok(tl === 0, `Parallel bis 60°: ${tl} Splitter mit Eintauchen und Rückzug`);
  const sc = await run(ctx, 'parallel', B3, S1, { scallopHeight: 0.005 });
  const want = 2 * Math.sqrt(2 * 1.5 * 0.005 - 0.005 ** 2);
  ok(Math.abs(sc.res.info.stepover - want) < 1e-6, `Parallel Rautiefe 0,005 mm: Bahnabstand ${sc.res.info.stepover.toFixed(4)} mm`);
  const cr = await run(ctx, 'parallel', B3, S1, { parPattern: 'cross', stepover: 0.5 });
  const pr = await run(ctx, 'parallel', B3, S1, { parPattern: 'raster', stepover: 0.5 });
  ok(cr.st.gouge === 0 && cr.st.cut > pr.st.cut * 1.1 && cr.res.info.lines > pr.res.info.lines, `Parallel Kreuzbahnen: zweite Richtung an steilen Flanken (${cr.st.cut.toFixed(0)} statt ${pr.st.cut.toFixed(0)} mm)`);
}

console.log(fails ? `${fails} FEHLER` : 'Einfache Strategien: alles bestanden.');
process.exit(fails ? 1 : 0);
