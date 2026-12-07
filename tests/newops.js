// Bohren, Gewindefräsen, Kontur, 3D-Tasche: Geometrie, Kollisionen, G-Code
import { Grid, rasterizeMesh, NEG } from '../src/core/grid.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { threadGeometry } from '../src/core/ops2.js';
import { initialStock, StockSim } from '../src/core/stocksim.js';
import { holePlate, demoPart } from '../src/core/testparts.js';
import { computeFaceGroups, meshBounds } from '../src/core/importers.js';
import { findHoles, suggestThread } from '../src/core/holes.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';
import { runPost } from '../src/core/post.js';
import { carveraAir, linuxcnc } from '../src/core/posts.js';
import { parseGcode } from '../src/core/gcode.js';
import { renderTop } from './render.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const OUT = process.env.OUT || '/tmp';
const pos = holePlate();
const groups = computeFaceGroups(pos);
const holes = findHoles(pos, groups);
const inner = holes.filter(h => h.internal), outer = holes.filter(h => !h.internal);
ok(inner.length === 3 && outer.length === 1, `Erkennung: ${inner.length} Bohrungen, ${outer.length} Zapfen`);
const h5 = inner.filter(h => Math.abs(h.r - 2.5) < 0.05), h68 = inner.find(h => Math.abs(h.r - 3.4) < 0.05);
ok(h5.length === 2 && h68 && Math.abs(h68.zmin - 4) < 0.01 && Math.abs(h68.zmax - 10) < 0.01, 'Durchmesser und Tiefe (Ø5 durch, Ø6,8 Tiefe 6) erkannt');
ok(Math.abs(outer[0].r - 4) < 0.05 && Math.abs(outer[0].zmax - 18) < 0.01, 'Zapfen Ø8 Höhe 8 erkannt');
ok(suggestThread(5, true)?.D === 6 && suggestThread(6.8, true)?.D === 8 && suggestThread(8, false)?.D === 8, 'Gewindevorschlag M6 (Ø5), M8 (Ø6,8), M8 außen');

const mb = meshBounds(pos);
const stock = { type: 'box', xmin: -2, ymin: -2, zmin: 0, xmax: 62, ymax: 42, zmax: 19 };
const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, 0.1, 12);
const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: mb };
let S = initialStock(grid, stock);
// Lochränder ausnehmen: die Testplatte hat eine Oberseite aus 0,5-mm-Quadraten, die über den Lochrand ragen
const rim = () => false;
const gouge = (Sx) => { let g = 0, m = 0; for (let k = 0; k < grid.n; k++) { if (Hc[k] <= NEG / 2 || rim(k)) continue; const d = Sx[k] - Hc[k]; if (d < -0.05) { g++; m = Math.max(m, -d); } } return [g, m]; };
const all = [];

// 1) Planen + Kontur (außen, durch, mit Haltestegen) mit Schaftfräser 3,175
const T1 = Object.assign(defaultTool('flat', 3.175), { number: 1, fluteLength: 22, shankDiameter: 3.175, stickout: 30 });
const face = defaultOp('face', T1); face.depth = 1;
let r = await computeOperation(ctx, face, T1, S); S = r.Sout; all.push(['Planen', T1, r]);
const prof = defaultOp('profile', T1);
prof.side = 'outer'; prof.bottomMode = 'stock'; prof.cutThrough = true; prof.throughDepth = 0.3; prof.stepdown = 3; prof.tabs = true; prof.tabCount = 4; prof.tabWidth = 3; prof.tabHeight = 1.5;
r = await computeOperation(ctx, prof, T1, S); all.push(['Kontur', T1, r]);
{
  // Abstand der Bahn zum Teilrand (außen): >= R
  let minD = Infinity, tabsUp = 0, cutZ = new Set();
  for (let o = 0; o < r.moves.length; o += STRIDE) {
    const t = r.moves[o], x = r.moves[o + 1], y = r.moves[o + 2], z = r.moves[o + 3];
    if (t !== MOVE.CUT && t !== MOVE.RAMP) continue;
    if (z < 10) { const dx = Math.max(0 - x, 0, x - 60), dy = Math.max(0 - y, 0, y - 40); const d = (x > 0 && x < 60 && y > 0 && y < 40) ? -Math.min(x, 60 - x, y, 40 - y) : Math.hypot(dx, dy); minD = Math.min(minD, d); }
    if (t === MOVE.CUT) cutZ.add(Math.round(z * 1000) / 1000);
    if (Math.abs(z - (-0.3 + 1.5)) < 1e-6) tabsUp++;
  }
  ok(minD >= 1.5875 - 0.03, `Kontur: Werkzeugmitte mind. R vom Teil entfernt (${minD.toFixed(3)} mm)`);
  ok(tabsUp > 0, `Haltestege vorhanden (${tabsUp} Punkte auf Steghöhe)`);
  const zs = [...cutZ].sort((a, b) => b - a);
  ok(zs.includes(-0.3), `Kontur schneidet durch (tiefste Ebene ${zs[zs.length - 1]})`);
  const [g, m] = gouge(r.Sout); ok(g === 0, `Kontur ohne Bauteilverletzung (${g}, ${m.toFixed(3)})`);
}
// 2) Bohren Ø5 (Tieflochbohren)
const T2 = Object.assign(defaultTool('drill', 5), { number: 2, fluteLength: 30, shankDiameter: 5, stickout: 35 });
const dr = defaultOp('drill', T2); dr.holeData = inner; dr.cycle = 'peck'; dr.peck = 2.5; dr.dwell = 0.3;
r = await computeOperation(ctx, dr, T2, S); S = r.Sout; all.push(['Bohren', T2, r]);
{
  const bottoms = [];
  for (let o = 0; o < r.moves.length; o += STRIDE) if (r.moves[o] === MOVE.PLUNGE) bottoms.push([r.moves[o + 1], r.moves[o + 2], r.moves[o + 3]]);
  const atH = (h) => bottoms.filter(([x, y]) => Math.hypot(x - h.cx, y - h.cy) < 1e-6);
  ok(h5.every(h => Math.min(...atH(h).map(b => b[2])) === -0.5), 'Durchgangsbohrungen: genau mittig, Tiefe bis 0,5 mm unter das Teil');
  ok(h5.every(h => atH(h).length >= 4), `Tieflochbohren in Stufen von 2,5 mm (${atH(h5[0]).length} Schritte)`);
  ok(r.warnings.some(w => w.includes('Ø6,8')), 'Hinweis: Ø6,8-Bohrung mit Ø5 nur vorgebohrt');
  let dw = 0; for (let o = 0; o < r.moves.length; o += STRIDE) if (r.moves[o] === MOVE.DWELL) dw++;
  ok(dw === 3, `Verweilzeit am Bohrungsgrund (${dw}×)`);
  const [g] = gouge(r.Sout); ok(g === 0, 'Bohren ohne Bauteilverletzung');
}
// Kernloch M8 (Ø6,8) mit passendem Bohrer
const T3 = Object.assign(defaultTool('drill', 6.8), { number: 3, fluteLength: 30, shankDiameter: 6.8, stickout: 35 });
const dr2 = defaultOp('drill', T3); dr2.holeData = [h68]; dr2.cycle = 'drill';
r = await computeOperation(ctx, dr2, T3, S); S = r.Sout; all.push(['Bohren 6,8', T3, r]);
ok(r.warnings.length === 0, 'Sackloch Ø6,8 ohne Warnung gebohrt');
// 2b) Anbohren / Vorbohren (13.11.2026): Fasenfräser 90° Ø6 (Spitze 0,5) macht nur einen Kegel an der Mitte – Größe als
// Anteil vom Bohrungs-Ø (70 % von Ø5 = Ø3,5 → Tiefe 1,5), als Tiefe oder als Ø; zu groß = Hinweis; Schaftfräser abgelehnt
{
  const TC = Object.assign(defaultTool('chamfer', 6), { number: 5, angle: 90, tipDiameter: 0.5, fluteLength: 6, shankDiameter: 6, stickout: 20 });
  const bottoms = (r) => { const b = []; for (let o = 0; o < r.moves.length; o += STRIDE) if (r.moves[o] === MOVE.PLUNGE) b.push([r.moves[o + 1], r.moves[o + 2], r.moves[o + 3]]); return b; };
  const sp = defaultOp('drill', TC); sp.holeData = inner; sp.cycle = 'spot'; sp.spotMode = 'ratio'; sp.spotRatio = 70;
  let rs = await computeOperation(ctx, sp, TC, S.slice());
  const b1 = bottoms(rs);
  ok(h5.every(h => b1.some(([x, y, z]) => Math.hypot(x - h.cx, y - h.cy) < 1e-6 && Math.abs(z - (h.zmax - 1.5)) < 1e-6)), 'Anbohren 70 %: Ø5-Bohrung → Kegel Ø3,5, Spitze 1,5 mm tief, genau mittig');
  ok(b1.length === inner.length && !rs.warnings.some(w => /übersprungen|kleiner/.test(w)), `Anbohren: jede Bohrung einmal (${b1.length}), kleine Bohrungen nicht abgelehnt`);
  const [gs] = gouge(rs.Sout); ok(gs === 0, 'Anbohren ohne Bauteilverletzung (Kegel liegt in der Bohrung)');
  sp.spotMode = 'depth'; sp.spotDepth = 0.4; rs = await computeOperation(ctx, sp, TC, S.slice());
  ok(bottoms(rs).every(([, , z]) => inner.some(h => Math.abs(z - (h.zmax - 0.4)) < 1e-6)), 'Anbohren Tiefe 0,4: Spitze 0,4 mm tief');
  sp.spotMode = 'dia'; sp.spotDia = 8; rs = await computeOperation(ctx, sp, TC, S.slice());
  ok(rs.warnings.some(w => /größer als die Bohrung/.test(w)) && rs.warnings.some(w => /Anbohrtiefe auf/.test(w)), 'Anbohren Ø8 mit Ø6-Fräser: Hinweis „größer als die Bohrung“ und Tiefe am Kegel begrenzt');
  const TF = Object.assign(defaultTool('flat', 3), { number: 6 });
  rs = await computeOperation(ctx, sp, TF, S.slice());
  ok(rs.moves.length === 0 && rs.warnings.some(w => /kegeliger Spitze/.test(w)), 'Anbohren mit Schaftfräser: abgelehnt mit Hinweis');
  const TD = Object.assign(defaultTool('drill', 4), { number: 7, angle: 118, fluteLength: 20, shankDiameter: 4, stickout: 30 });
  sp.spotMode = 'ratio'; rs = await computeOperation(ctx, sp, TD, S.slice());
  const bd = bottoms(rs), want = 3.5 / 2 / Math.tan(59 * Math.PI / 180);
  ok(bd.length === inner.length && h5.every(h => bd.some(([x, y, z]) => Math.hypot(x - h.cx, y - h.cy) < 1e-6 && Math.abs(z - (h.zmax - want)) < 1e-6)), `Anbohren mit Bohrer 118°: Tiefe aus Spitzenwinkel (${want.toFixed(3)} mm)`);
}

// 3) Gewindefräsen M6 innen (zwei Durchgangslöcher), M8 innen (Sackloch), M8 außen (Zapfen)
const TG = Object.assign(defaultTool('thread', 4.5), { number: 4, diameter: 4.5, pitch: 0, angle: 60, neckDiameter: 3, fluteLength: 14, shankDiameter: 6, stickout: 25 });
const check = (r, h, G, internal, right) => {
  const pts = [];
  for (let o = 0; o < r.moves.length; o += STRIDE) if (r.moves[o] === MOVE.THREAD) pts.push([r.moves[o + 1], r.moves[o + 2], r.moves[o + 3]]);
  const onC = pts.filter(([x, y]) => Math.abs(Math.hypot(x - h.cx, y - h.cy) - G.rFinal) < 0.002);
  // Steigung und Drehsinn aus den Punkten auf dem Bahnkreis
  let ang = 0, zs = onC.length ? onC[0][2] : 0, prev = null, ze = zs;
  for (const [x, y, z] of onC) {
    const a = Math.atan2(y - h.cy, x - h.cx);
    if (prev !== null) { let d = a - prev; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; if (Math.abs(d) < 0.5) ang += d; }
    prev = a; ze = z;
  }
  const pitch = (ze - zs) / (ang / (2 * Math.PI));
  const ccw = ang > 0, upward = ze > zs;
  return { n: onC.length, pitch, ccw, upward, zs, ze };
};
const th = defaultOp('thread', TG); th.threadDiameter = 6; th.pitch = 1; th.holeData = h5;
r = await computeOperation(ctx, th, TG, S); all.push(['Gewinde M6', TG, r]);
{
  const G = threadGeometry(th, TG, true);
  ok(Math.abs(G.rFinal - 0.75) < 1e-9, `M6×1 mit Ø4,5: Bahnradius (6−4,5)/2 = ${G.rFinal} mm`);
  const c = check(r, h5[0], G, true, true);
  ok(c.n > 50 && Math.abs(c.pitch - 1) < 0.01, `Steigung aus der Bahn: ${c.pitch.toFixed(4)} mm (soll 1)`);
  ok(c.ccw && c.upward, 'Rechtsgewinde innen, Gleichlauf: gegen Uhrzeigersinn (G3) von unten nach oben');
  ok(c.zs <= 0.01 && c.ze >= 10 - 1e-6, `Gewinde über volle Länge (Z ${c.zs.toFixed(2)} → ${c.ze.toFixed(2)})`);
  ok(r.warnings.length === 0, `keine Warnungen (${r.warnings.join(' | ')})`);
  const [g] = gouge(r.Sout); ok(g === 0, 'Gewinde: keine Bauteilverletzung');
}
const th8 = defaultOp('thread', TG); th8.threadDiameter = 8; th8.pitch = 1.25; th8.holeData = [h68];
r = await computeOperation(ctx, th8, TG, S); all.push(['Gewinde M8', TG, r]);
{
  const G = threadGeometry(th8, TG, true), c = check(r, h68, G, true, true);
  ok(Math.abs(c.pitch - 1.25) < 0.01 && c.ccw && c.upward && c.zs >= 4 + 0.15, `M8 Sackloch: Steigung ${c.pitch.toFixed(4)}, beginnt knapp über dem Grund (Z ${c.zs.toFixed(3)})`);
  let low = Infinity; for (let o = 0; o < r.moves.length; o += STRIDE) if (Math.hypot(r.moves[o + 1] - h68.cx, r.moves[o + 2] - h68.cy) < 3.4) low = Math.min(low, r.moves[o + 3]);
  ok(low >= 4 - 1e-6, `Sackloch: Werkzeug nie unter dem Grund (tiefster Punkt Z ${low.toFixed(3)})`);
}
const thL = defaultOp('thread', TG); thL.threadDiameter = 6; thL.pitch = 1; thL.hand = 'left'; thL.holeData = [h5[0]];
r = await computeOperation(ctx, thL, TG, S);
{ const c = check(r, h5[0], threadGeometry(thL, TG, true), true, false); ok(c.ccw && !c.upward && Math.abs(Math.abs(c.pitch) - 1) < 0.01, 'Linksgewinde innen, Gleichlauf: G3 von oben nach unten'); }
const thE = defaultOp('thread', TG); thE.threadDiameter = 8; thE.pitch = 1.25; thE.holeData = outer; thE.lengthMode = 'value'; thE.length = 6;
r = await computeOperation(ctx, thE, TG, S); all.push(['Gewinde M8 außen', TG, r]);
{
  const G = threadGeometry(thE, TG, false), c = check(r, outer[0], G, false, true);
  ok(Math.abs(G.rFinal - (8 - 1.226869 * 1.25 + 4.5) / 2) < 1e-9, `Außengewinde: Bahnradius (d3 + Dfräser)/2 = ${G.rFinal.toFixed(4)}`);
  ok(!c.ccw && !c.upward && Math.abs(Math.abs(c.pitch) - 1.25) < 0.01, 'Rechtsgewinde außen, Gleichlauf: im Uhrzeigersinn (G2) von oben nach unten');
}
const bad = defaultOp('thread', TG); bad.threadDiameter = 4; bad.pitch = 0.7; bad.holeData = [h5[0]];
r = await computeOperation(ctx, bad, TG, S);
ok(r.warnings.some(w => w.includes('passt nicht in das Kernloch')) && !r.moves.some((v, i) => i % STRIDE === 0 && v === MOVE.THREAD), 'zu großer Fräser für M4 wird abgelehnt');
// 3b) Maßkorrektur Ø (14.11.2026): + = mehr wegfräsen (am Durchmesser), altes radialAdjust (je Seite) zählt weiter;
// Vorschub der Mitte: innen r/(r+Rt) langsamer, außen r/(r−Rt) schneller
{
  const maxR = (r, h) => { let m = 0; for (let o = 0; o < r.moves.length; o += STRIDE) if (r.moves[o] === MOVE.THREAD) m = Math.max(m, Math.hypot(r.moves[o + 1] - h.cx, r.moves[o + 2] - h.cy)); return m; };
  const feeds = (r) => { const f = new Set(); for (let o = 0; o < r.moves.length; o += STRIDE) if (r.moves[o] === MOVE.THREAD) f.add(r.moves[o + 4]); return [...f]; };
  const ta = defaultOp('thread', TG); ta.threadDiameter = 6; ta.pitch = 1; ta.holeData = [h5[0]]; ta.diaAdjust = 0.1;
  let ra = await computeOperation(ctx, ta, TG, S);
  ok(Math.abs(threadGeometry(ta, TG, true).rFinal - 0.8) < 1e-9 && Math.abs(maxR(ra, h5[0]) - 0.8) < 0.003, `Gewinde Maßkorrektur +0,1 am Ø: Bahnradius 0,75 → ${maxR(ra, h5[0]).toFixed(3)} (soll 0,8)`);
  ta.diaAdjust = -0.1; ra = await computeOperation(ctx, ta, TG, S);
  ok(Math.abs(maxR(ra, h5[0]) - 0.7) < 0.003, `Gewinde Maßkorrektur −0,1: Bahnradius ${maxR(ra, h5[0]).toFixed(3)} (soll 0,7, strammer)`);
  const tOld = defaultOp('thread', TG); delete tOld.diaAdjust; tOld.radialAdjust = 0.05; tOld.threadDiameter = 6; tOld.pitch = 1; tOld.holeData = [h5[0]];
  ok(Math.abs(threadGeometry(tOld, TG, true).rFinal - 0.8) < 1e-9, 'altes Projekt (radialAdjust 0,05 je Seite) wirkt wie Maßkorrektur +0,1');
  const tx = defaultOp('thread', TG); tx.threadDiameter = 8; tx.pitch = 1.25; tx.holeData = outer; tx.lengthMode = 'value'; tx.length = 6; tx.diaAdjust = 0.1;
  ra = await computeOperation(ctx, tx, TG, S);
  const Gx = threadGeometry(tx, TG, false), fx = feeds(ra), want = Math.round(tx.feed * Gx.rFinal / (Gx.rFinal - 2.25));
  ok(Math.abs(Gx.rFinal - ((8 - 1.226869 * 1.25 + 4.5) / 2 - 0.05)) < 1e-9, `Außengewinde Maßkorrektur +0,1: Bahnradius 0,05 kleiner (dünner) = ${Gx.rFinal.toFixed(4)}`);
  ok(fx.length === 1 && Math.abs(fx[0] - want) <= 1, `Außengewinde: Mitte schneller als die Schneide, ${fx[0]} mm/min = ${tx.feed} × r/(r−Rt) (soll ${want})`);
  const fi = feeds(await computeOperation(ctx, th, TG, S)), wi = Math.round(th.feed * 0.75 / (0.75 + 2.25));
  ok(fi.length === 1 && Math.abs(fi[0] - wi) <= 1, `Innengewinde M6: Mitte langsamer, ${fi[0]} mm/min = ${th.feed} × r/(r+Rt) (soll ${wi})`);
}
// 3c) Helix-Bohrung Maßkorrektur Ø (14.11.2026): Ø5-Bohrung mit Ø3-Fräser → äußerster Kreis r = 1,0; +0,04 → 1,02; −0,2 → 0,9
{
  const TF3 = Object.assign(defaultTool('flat', 3), { number: 8, fluteLength: 25, shankDiameter: 3, stickout: 30 });
  const maxR = (r, h) => { let m = 0; for (let o = 0; o < r.moves.length; o += STRIDE) if (r.moves[o] === MOVE.RAMP) m = Math.max(m, Math.hypot(r.moves[o + 1] - h.cx, r.moves[o + 2] - h.cy)); return m; };
  const bo = defaultOp('bore', TF3); bo.holeData = [h5[0]]; bo.finishPass = false; bo.roughStock = 0;
  let rb = await computeOperation(ctx, bo, TF3, S.slice());
  ok(Math.abs(maxR(rb, h5[0]) - 1.0) < 1e-6 && !rb.warnings.length, `Helix ohne Korrektur: äußerster Kreis r = ${maxR(rb, h5[0]).toFixed(3)} (Ø5 − Ø3)/2`);
  bo.diaAdjust = 0.04; rb = await computeOperation(ctx, bo, TF3, S.slice());
  ok(Math.abs(maxR(rb, h5[0]) - 1.02) < 1e-6, `Helix Maßkorrektur +0,04 am Ø: r = ${maxR(rb, h5[0]).toFixed(3)} (Bohrung 0,04 größer)`);
  bo.diaAdjust = -0.2; bo.finishPass = true; bo.finishAllow = 0.1; rb = await computeOperation(ctx, bo, TF3, S.slice());
  ok(Math.abs(maxR(rb, h5[0]) - 0.9) < 1e-6 && !rb.warnings.length, `Helix Maßkorrektur −0,2 (Aufmaß zum Reiben) mit Schlichtrunde: r = ${maxR(rb, h5[0]).toFixed(3)}`);
  bo.diaAdjust = 1; rb = await computeOperation(ctx, bo, TF3, S.slice());
  ok(rb.warnings.some(w => /ungewöhnlich groß/.test(w)), 'Helix Maßkorrektur 1 mm: Hinweis „ungewöhnlich groß“');
  // Bohrung unter Material (06.12.2026, Holzarm: Senkung Ø4,5 von unten, darüber Ø2,4): von oben würde die Helix die
  // enge Stelle auf Ø4,5 aufweiten → überspringen und sagen. Normale Durchgangs- und Sacklöcher bleiben.
  {
    const hu = { cx: 20, cy: 10, r: 2.25, zmin: 0, zmax: 4, internal: true };
    const near = (r, h) => { let c = 0; for (let o = 0; o < r.moves.length; o += STRIDE) if (r.moves[o] !== MOVE.RAPID && Math.hypot(r.moves[o + 1] - h.cx, r.moves[o + 2] - h.cy) < h.r + 1.5) c++; return c; };
    const bu = Object.assign(defaultOp('bore', TF3), { holeData: [h5[0], h68, hu], finishPass: false, roughStock: 0 });
    const ru = await computeOperation(ctx, bu, TF3, S.slice());
    const wu = ru.warnings.filter(w => /unter Material/.test(w));
    ok(wu.length === 1 && /^1× Bohrung Ø4,5/.test(wu[0]) && !near(ru, hu) && near(ru, h5[0]) > 0 && near(ru, h68) > 0,
      `Helix: Bohrung unter Material übersprungen (${wu.join(' | ')}), Ø5 durch und Ø6,8 Sackloch gefräst`);
    const TD = Object.assign(defaultTool('drill', 4.5), { number: 11, fluteLength: 25, shankDiameter: 4.5, stickout: 30 });
    const rd = await computeOperation(ctx, Object.assign(defaultOp('drill', TD), { holeData: [hu] }), TD, S.slice());
    ok(rd.warnings.some(w => /unter Material/.test(w)) && !near(rd, hu), 'Bohren: Bohrung unter Material übersprungen');
  }
  // nie senkrecht eintauchen (15.11.2026, Einlassbuchse): Ø1-Fräser, große Zustellung – früher fiel der innerste Kreis
  // auf 0 und der Fräser tauchte senkrecht ins Volle. Jetzt: innerster Kreis Helix Ø 95 % des Fräsers, Abstände ≤ Zustellung
  {
    const TF1 = Object.assign(defaultTool('flat', 1), { number: 9, fluteLength: 25, shankDiameter: 3, stickout: 30 });
    const b1 = Object.assign(defaultOp('bore', TF1), { holeData: [h5[0]], finishPass: false, roughStock: 0.08, stepover: 0.95 });
    const r1 = await computeOperation(ctx, b1, TF1, S.slice()), h = h5[0];
    let plungeIn = 0; const radii = new Set();
    for (let o = 0; o < r1.moves.length; o += STRIDE) {
      // senkrecht ins Material: Rohteil vor der Operation (höchste Zelle über dem Modell im Fräserkreis) über dem Ende
      if (r1.moves[o] === MOVE.PLUNGE && r1.moves[o + 3] < h.zmax) {
        const g = ctx.grid, x = r1.moves[o + 1], y = r1.moves[o + 2], zc = r1.moves[o + 3]; let top = -Infinity;
        for (let k = 0; k < g.n; k++) if (Math.hypot(g.x0 + (k % g.nx + 0.5) * g.h - x, g.y0 + (Math.floor(k / g.nx) + 0.5) * g.h - y) <= 0.5 && S[k] > ctx.Hc[k] + 0.02) top = Math.max(top, S[k]);
        if (top > zc) plungeIn++;
      }
      if (r1.moves[o] === MOVE.RAMP) radii.add(+Math.hypot(r1.moves[o + 1] - h.cx, r1.moves[o + 2] - h.cy).toFixed(3));
    }
    const rs = [...radii].sort((a, b) => a - b), gaps = rs.slice(1).map((r, i) => r - rs[i]);
    ok(!plungeIn && Math.abs(rs[0] - 0.475) < 0.002 && Math.abs(rs[rs.length - 1] - 1.92) < 0.002 && gaps.every(g => g <= 0.95 + 1e-6),
      `Helix großer Kreis, kleiner Fräser: kein senkrechtes Eintauchen (${plungeIn}), Kreise ${rs.join(' / ')} (innen 0,475 = 95 % Ø, Abstand ≤ 0,95)`);
    // schon ausgeräumt bis 0,3 mm Wandaufmaß (03.12.2026): innere Kreise auslassen, gleiches Ergebnis, viel weniger Helix
    const g = ctx.grid, Sp = S.slice();
    for (let k = 0; k < g.n; k++) if (Math.hypot(g.x0 + (k % g.nx + 0.5) * g.h - h.cx, g.y0 + (Math.floor(k / g.nx) + 0.5) * g.h - h.cy) < h.r - 0.3) Sp[k] = Math.min(Sp[k], ctx.Hc[k]);
    const r2 = await computeOperation(ctx, b1, TF1, Sp.slice());
    const rampL = (r) => { let L = 0; for (let o = STRIDE; o < r.moves.length; o += STRIDE) if (r.moves[o] === MOVE.RAMP) L += Math.hypot(r.moves[o + 1] - r.moves[o - STRIDE + 1], r.moves[o + 2] - r.moves[o - STRIDE + 2], r.moves[o + 3] - r.moves[o - STRIDE + 3]); return L; };
    const Sa = S.slice(), Sb = Sp.slice(), pr1 = toolProfile(TF1);
    const sa = new StockSim(g, Sa, pr1), sb = new StockSim(g, Sb, pr1);
    sa.run(r1.moves, [r1.moves[1], r1.moves[2], r1.moves[3]]); sb.run(r2.moves, [r2.moves[1], r2.moves[2], r2.moves[3]]);
    // vorgeräumt darf nirgends mehr stehen bleiben als ohne Vorräumen
    let dmax = 0; for (let k = 0; k < g.n; k++) if (Math.hypot(g.x0 + (k % g.nx + 0.5) * g.h - h.cx, g.y0 + (Math.floor(k / g.nx) + 0.5) * g.h - h.cy) < h.r + 1) dmax = Math.max(dmax, Sb[k] - Sa[k]);
    ok(rampL(r2) < 0.7 * rampL(r1) && dmax < 0.01 && !sb.events.length,
      `Helix nach dem Ausräumen: Helix ${rampL(r2).toFixed(0)} statt ${rampL(r1).toFixed(0)} mm, Bohrung gleich (Abw. ${dmax.toFixed(3)}), Ereignisse ${sb.events.length}`);
  }
  // Durchgangsbohrung mit Bohrer: Spitze 118° von Ø5 ist 1,5 mm lang, „Durchbohren um“ 0,5 → voller Ø kommt nicht heraus
  ok(dr.breakthrough === 0.5 && all.find(a => a[0] === 'Bohren')[2].warnings.some(w => /volle Ø5 kommt unten nicht heraus/.test(w)), 'Bohren Ø5 durch, Durchbohren 0,5 < Spitze 1,5: Hinweis');
  const dT = Object.assign(defaultOp('drill', T2), { holeData: h5, cycle: 'drill', tipComp: true });
  const rT = await computeOperation(ctx, dT, T2, S.slice());
  ok(!rT.warnings.some(w => /kommt unten nicht heraus/.test(w)), 'Bohren mit „Spitze zugeben“: kein Hinweis');
  dT.tipComp = false; dT.breakthrough = 1.6;
  ok(!(await computeOperation(ctx, dT, T2, S.slice())).warnings.some(w => /kommt unten nicht heraus/.test(w)), 'Bohren mit Durchbohren 1,6 ≥ Spitze 1,5: kein Hinweis');
}

// 4) 3D-Tasche am Beispielteil
{
  const p2 = demoPart(), st2 = { type: 'box', xmin: -2, ymin: -2, zmin: 0, xmax: 52, ymax: 32, zmax: 21 };
  const g2 = Grid.around(-2, -2, 52, 32, 0.1, 8), R2 = rasterizeMesh(p2, g2);
  const c2 = { grid: g2, Hc: R2.center, Hk: R2.cons, meshPos: p2, stock: st2, modelBox: meshBounds(p2) };
  const T6 = Object.assign(defaultTool('flat', 6), { fluteLength: 18 });
  const po = defaultOp('pocket', T6); po.stepdown = 5;
  const t0 = Date.now();
  const rp = await computeOperation(c2, po, T6, initialStock(g2, st2));
  let gg = 0; for (let k = 0; k < g2.n; k++) if (R2.center[k] > NEG / 2 && rp.Sout[k] < R2.center[k] - 0.05) gg++;
  ok(gg === 0, `3D-Tasche ohne Bauteilverletzung (${Date.now() - t0} ms, ${rp.stats.count} Bewegungen, ${rp.stats.timeMin.toFixed(1)} min)`);
  let hi = 0; for (let k = 0; k < g2.n; k++) { const x = g2.cx(k % g2.nx), y = g2.cy((k / g2.nx) | 0); if (x > 9 && x < 25 && y > 9 && y < 21 && Math.hypot(x - 17, y - 15) > 8 && rp.Sout[k] > 4.3) hi++; }
  ok(hi === 0, `Taschenboden auf Aufmaß geräumt (${hi} Zellen zu hoch)`);
  renderTop(OUT + '/pocket.png', g2, rp.Sout, R2.center, rp.moves, { zmax: 21 });
}

// 5) G-Code (Carvera Air und LinuxCNC): Bögen/Schraubenlinien, Rücklesen, Simulation stimmt
for (const post of [carveraAir, linuxcnc]) {
  const job = { name: 'Lochplatte', origin: [stock.xmin, stock.ymin, stock.zmax], ops: all.map(([n, t, rr]) => ({ name: n, tool: t, moves: rr.moves, rpm: 9000 })) };
  const out = runPost(post, job, { arcs: true });
  const pg = parseGcode(out.text, { safeZ: 40 });
  const helix = out.text.split('\n').filter(l => /^G[23] .*Z/.test(l) || /^N?\d* ?G[23] .*Z/.test(l)).length;
  ok(pg.errors.length === 0, `${post.name}: G-Code fehlerfrei gelesen (${pg.errors.slice(0, 2).join('; ')})`);
  ok(helix > 10, `${post.name}: Gewinde als Schraubenlinie G2/G3 mit Z (${helix} Sätze)`);
  ok(/G4 [PX]0[.,]3/.test(out.text), `${post.name}: Verweilzeit ausgegeben`);
  // Rücklesen: Gewindepunkte gegen Original (nur Lage prüfen)
  let maxDev = 0;
  for (const [n, , rr] of all) { if (!n.startsWith('Gewinde')) continue; void rr; }
  if (post === carveraAir) {
    // Rückgelesene Gewindebahn gegen die Originalbahn (Abstand Punkt -> Polylinie)
    const orig = []; const rr = all.find(a => a[0] === 'Gewinde M6')[2].moves;
    for (let o = 0; o < rr.length; o += STRIDE) if (rr[o] === MOVE.THREAD && Math.hypot(rr[o + 1] - h5[0].cx, rr[o + 2] - h5[0].cy) < 1) orig.push([rr[o + 1], rr[o + 2], rr[o + 3]]);
    const segD = (p, a, b) => { const v = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [p[0] - a[0], p[1] - a[1], p[2] - a[2]]; const L2 = v[0] ** 2 + v[1] ** 2 + v[2] ** 2; let t = L2 ? (w[0] * v[0] + w[1] * v[1] + w[2] * v[2]) / L2 : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(w[0] - t * v[0], w[1] - t * v[1], w[2] - t * v[2]); };
    let cnt = 0;
    for (let o = 0; o < pg.moves.length; o += STRIDE) {
      const p = [pg.moves[o + 1] + stock.xmin, pg.moves[o + 2] + stock.ymin, pg.moves[o + 3] + stock.zmax];
      if (pg.moves[o] !== MOVE.CUT || Math.hypot(p[0] - h5[0].cx, p[1] - h5[0].cy) > 0.9 || p[2] > 10.5) continue;
      let best = Infinity; for (let i = 1; i < orig.length; i++) best = Math.min(best, segD(p, orig[i - 1], orig[i]));
      maxDev = Math.max(maxDev, best); cnt++;
    }
    ok(cnt > 50 && maxDev < 0.006, `Rückgelesene Gewindebahn = Originalbahn (${cnt} Punkte, Abweichung ${maxDev.toFixed(4)} mm)`);
  }
}
renderTop(OUT + '/holeplate.png', grid, S, Hc, all.flatMap(() => []).length ? null : all[1][2].moves, { zmax: 19 });
process.exit(fails ? 1 : 0);
