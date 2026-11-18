// 4-Achs Bohren und Helix quer zur Drehachse (seit 15.11.2026) und Bereich entlang der Drehachse am Modell gewählt.
// Geprüft: Bohrungen im Modell suchen (Durchgangs- und Sacklöcher, Zapfen), Bohrtiefe (durch / Sackloch), Bohren von beiden
// Seiten (Treffen in der Mitte mit vollem Ø), Helix (Bahnradius, Tiefe), Bohrung von Hand (Oberfläche aus dem Modell),
// Drehen nur oben, Prüfung (kein Eilgang im Material, Modell nicht verletzt); Bereich: ab Kante, zwei Kanten, Fläche,
// Werte, Zugaben, „Fräser bleibt“, Tiefe bis Ø, leerer Bereich, alte Projekte (regionAuto).
import { rotSetup, computeRotOp, defaultRotOp, verifyRot, mapBefore, rotRegion } from '../src/core/rotjob.js';
import { findRadialHoles, manualHole, surfaceAt, sameHoleLine } from '../src/core/rotholes.js';
import fs from 'node:fs';
import { regionRange, faceXRange, regSelOf } from '../src/core/rotthread.js';
import { holePlate } from '../src/core/testparts.js';
import { defaultTool } from '../src/core/tools.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const near = (a, b, t = 0.002) => Math.abs(a - b) <= t;
const cuts = (r) => { const o = []; for (let k = 0, i = 0; k < r.moves.length; k += STRIDE, i++) o.push({ t: r.moves[k], x: r.moves[k + 1], y: r.moves[k + 2], z: r.moves[k + 3], f: r.moves[k + 4], a: r.A[i] }); return o; };
const drill = (D) => Object.assign(defaultTool('drill', D), { id: 'd' + D, diameter: D, angle: 118, fluteLength: 25, stickout: 30, shankDiameter: D });
const flat = (D) => Object.assign(defaultTool('flat', D), { id: 'f' + D, diameter: D, fluteLength: 12, stickout: 25, shankDiameter: Math.max(3, D) });

// Platte 60 × 40 × 10 (Lochplatte der 3-Achs-Tests) liegt mit ihrer Länge auf der Drehachse: Durchgangsbohrungen Ø5 bei
// X 12 (zwei, Y 10 und 30), Sackloch Ø6,8 × 6 bei X 30, Zapfen Ø8 × 8 bei X 48 – alle quer zur Drehachse (nach +Z).
const raw = holePlate();
const env = rotSetup(raw, { axis: 'x', flip: false, diameter: 44, stockRight: 0, stockLeft: 12, chuckD: 70, holderD: 16, accuracy: 0.2 });
const P = env.pl.pos;
// Flächengruppen wie beim Import: jede Bohrungswand / der Zapfen eine Gruppe, sonst jedes Dreieck für sich
const sh = env.pl.shift;
const walls = [[12, 10, 2.5], [12, 30, 2.5], [30, 20, 3.4], [48, 20, 4]];
const groups = new Int32Array(raw.length / 9);
for (let t = 0; t < groups.length; t++) {
  const cx = (raw[t * 9] + raw[t * 9 + 3] + raw[t * 9 + 6]) / 3, cy = (raw[t * 9 + 1] + raw[t * 9 + 4] + raw[t * 9 + 7]) / 3;
  const zs = [raw[t * 9 + 2], raw[t * 9 + 5], raw[t * 9 + 8]], vert = Math.max(...zs) - Math.min(...zs) > 0.5;
  const w = walls.findIndex(([x, y, r]) => vert && Math.abs(Math.hypot(cx - x, cy - y) - r) < 0.2);
  groups[t] = w >= 0 ? w + 1 : 100 + t;
}
ok(near(env.xPartL, env.xPartR - 60, 1e-4), `Platte liegt auf der Achse (Teil-Ende rechts X ${env.xPartR.toFixed(2)}, links ${env.xPartL.toFixed(2)})`);
const X = (px) => env.xPartR - 60 + px;   // Platten-X → Maschinen-X

// --- Bohrungen suchen
const found = findRadialHoles(P, groups, env.xPartR);
const inn = found.filter(h => h.internal), out = found.filter(h => !h.internal);
ok(found.length === 4 && inn.length === 3 && out.length === 1, `Suchen: ${inn.length} Bohrungen, ${out.length} Zapfen gefunden`);
const thr = inn.filter(h => near(h.r, 2.5, 0.01)), blind = inn.find(h => near(h.r, 3.4, 0.01));
ok(thr.length === 2 && thr.every(h => near(env.xPartR - h.dx, X(12), 0.01) && near(h.s1 - h.s0, 10, 0.01) && (near(h.aDeg, 0, 1e-6) || near(h.aDeg, 180, 1e-6))), `Durchgangsbohrungen Ø5 bei X ${X(12).toFixed(2)}, 10 mm lang, senkrecht (A ${thr.map(h => h.aDeg).join('/')}°)`);
// Platte liegt nicht mittig (Zapfen zählt zur Umgrenzung): die Öffnung ist hier das Ende näher an der Achse – von oben in die
// Bohrung geschaut trifft der Strahl den Grund
const bot = blind ? surfaceAt(P, env.xPartR - blind.dx, blind.t, blind.aDeg) : null;
ok(blind && near(blind.s1 - blind.s0, 6, 0.01) && bot != null && near(bot, blind.s0, 0.01) && near(env.xPartR - blind.dx, X(30), 0.01), `Sackloch Ø6,8 × 6: Öffnung oben bei A ${blind.aDeg}°, von Z ${blind.s1} bis ${blind.s0} (von oben gesehen: Grund bei ${bot?.toFixed(2)})`);
ok(findRadialHoles(P, null, env.xPartR).length === 0, 'ohne Flächengruppen (STL): nichts gefunden, kein Fehler');
// Halbschalen (STEP teilt Zylinder): zwei Gruppen je Bohrung werden zu einer
const g2 = Int32Array.from(groups, (g, t) => (g >= 1 && g <= 4 && t % 2 ? g + 50 : g));
ok(findRadialHoles(P, g2, env.xPartR).length === 4, 'Halbschalen derselben Bohrung zusammengefasst');

// --- Bohren
const map = mapBefore(env, env.map, { pre: 0 });   // Rohteil = Modell (Platte schon freigefräst)
const D5 = drill(5);
{
  const op = Object.assign(defaultRotOp('rotDrill', D5), { rHoles: found, cycle: 'peck', peck: 3, breakthrough: 0.5, feed: 150 });
  ok(op.cycle === 'peck' && Array.isArray(defaultRotOp('rotDrill', D5).rHoles) && defaultRotOp('rotDrill', D5).bothSides === false, 'Vorgaben: Tieflochbohren, keine Bohrungen, nicht von beiden Seiten');
  const r = await computeRotOp(env, op, D5, map), M = cuts(r), pl = M.filter(m => m.t === MOVE.PLUNGE);
  ok(r.warnings.some(w => /Zapfen \d: ist ein Zapfen/.test(w)), 'Zapfen wird beim Bohren ausgelassen (Hinweis)');
  ok(r.info.holes.done === 3 && r.info.holes.kind === 'drill', `3 Bohrungen gebohrt (${pl.length} Bohrstufen)`);
  // Durchgang: bis −5 − 0,5; Sackloch: bis −1 (Grund im Modell)
  const at = (x, y) => pl.filter(m => near(m.x, x, 0.01) && near(Math.abs(m.y), Math.abs(y), 0.01));
  const zT = Math.min(...at(X(12), thr[0].t).map(m => m.z)), zB = Math.min(...at(X(30), blind.t).map(m => m.z));
  ok(near(zT, thr[0].s0 - 0.5, 0.01) && near(zB, blind.s0, 0.01), `Bohrtiefe: Durchgang bis Z ${zT.toFixed(2)} (soll ${(thr[0].s0 - 0.5).toFixed(2)}), Sackloch bis Z ${zB.toFixed(2)} (soll ${blind.s0.toFixed(2)})`);
  let low = false; for (let i = 1; i < M.length; i++) if (M[i].a !== M[i - 1].a && Math.min(M[i].z, M[i - 1].z) < 22) low = true;
  ok(!low, 'Drehachse dreht nur auf Sicherheitshöhe');
  const v = verifyRot(env, [{ id: 'b', ver: 1, name: 'Bohren', type: 'rotDrill', tool: D5, moves: r.moves, A: r.A, pre: 0 }]);
  ok(v.perOp[0].rapidIn === 0 && v.perOp[0].holder === 0 && !v.events.some(e => e.type === 'futter') && v.perOp[0].gouge === 0, `Prüfung: kein Eilgang im Material, Mutter/Futter frei, Modell nicht verletzt (${v.perOp[0].gouge})`);
  // von beiden Seiten: zwei Winkel je Durchgangsbohrung, je Seite voller Ø bis 0,3 über die Mitte (Spitze zugegeben)
  const r2 = await computeRotOp(env, Object.assign({}, op, { rHoles: thr, bothSides: true }), D5, map), M2 = cuts(r2), pl2 = M2.filter(m => m.t === MOVE.PLUNGE);
  const angs = [...new Set(pl2.map(m => m.a))], tip = 2.5 / Math.tan(59 * Math.PI / 180);
  const deep = angs.map(a => Math.min(...pl2.filter(m => m.a === a).map(m => m.z)));
  // Mitte der Bohrung: (s0 + s1) / 2 → bei A und A + 180° liegt sie auf ±mid
  const mid = (thr[0].s0 + thr[0].s1) / 2, want = angs.map(a => (a === thr[0].aDeg ? mid : -mid) - 0.3 - tip);
  ok(angs.length === 2 && near(Math.abs(angs[0] - angs[1]), 180, 1e-6) && deep.every((z, i) => near(z, want[i], 0.01)) && r2.info.holes.total === 4, `beide Seiten: A ${angs.join('° und ')}°, je bis Z ${deep.map(z => z.toFixed(2)).join(' / ')} (soll ${want.map(z => z.toFixed(2)).join(' / ')}: 0,3 über die Mitte, Spitze zugegeben)`);
  const v2 = verifyRot(env, [{ id: 'b2', ver: 1, name: 'Bohren', type: 'rotDrill', tool: D5, moves: r2.moves, A: r2.A, pre: 0 }]);
  ok(v2.perOp[0].gouge === 0 && v2.perOp[0].rapidIn === 0, 'beide Seiten: Modell nicht verletzt, kein Eilgang im Material');
  const r3 = await computeRotOp(env, Object.assign({}, op, { rHoles: [blind], bothSides: true }), D5, map);
  ok(r3.warnings.some(w => /keine Durchgangsbohrung/.test(w)) && r3.info.holes.total === 1, 'Sackloch mit „beide Seiten“: nur von oben (Hinweis)');
  const r4 = await computeRotOp(env, Object.assign({}, op, { rHoles: [] }), D5, map);
  ok(r4.moves.length === 0 && r4.warnings.some(w => /Keine Bohrung gewählt/.test(w)), 'ohne Bohrung: Hinweis');
}
// --- Helix
{
  const F3 = flat(3);
  const op = Object.assign(defaultRotOp('rotBore', F3), { rHoles: [blind], feed: 400 });
  const r = await computeRotOp(env, op, F3, map), M = cuts(r).filter(m => m.t !== MOVE.RAPID);
  const cx = env.xPartR - blind.dx, rr = M.reduce((a, m) => Math.max(a, Math.hypot(m.x - cx, m.y - blind.t)), 0);
  const zl = M.reduce((a, m) => Math.min(a, m.z), Infinity);
  ok(M.length > 50 && near(rr, 3.4 - 1.5, 0.01) && near(zl, blind.s0, 0.01), `Helix im Sackloch Ø6,8 mit Ø3: Bahnradius ${rr.toFixed(3)} (soll 1,9), bis Z ${zl.toFixed(2)} (Grund ${blind.s0})`);
  const v = verifyRot(env, [{ id: 'h', ver: 1, name: 'Helix', type: 'rotBore', tool: F3, moves: r.moves, A: r.A, pre: 0 }]);
  ok(v.perOp[0].gouge === 0 && v.perOp[0].rapidIn === 0, 'Helix: Modell nicht verletzt, kein Eilgang im Material');
  // Schlichtrunde (Nutzer 15.11.2026): eigene Steigung und Aufmaß nach dem Schlichten (+/−)
  const fin = (res) => { const m = cuts(res).filter(q => q.t !== MOVE.RAPID); return m.filter(q => Math.abs(Math.hypot(q.x - cx, q.y - blind.t) - m.reduce((a, w) => Math.max(a, Math.hypot(w.x - cx, w.y - blind.t)), 0)) < 0.002); };
  const rP = await computeRotOp(env, Object.assign({}, op, { finishPitch: 0.25 }), F3, map), fP = fin(rP);
  // Steigung: Höhe auf dem Schlichtkreis je Umdrehung (Weg am Umfang 2π·1,9)
  let dz = 0, len = 0; for (let i = 1; i < fP.length; i++) { const d = Math.hypot(fP[i].x - fP[i - 1].x, fP[i].y - fP[i - 1].y); if (d < 1 && fP[i].z < fP[i - 1].z) { dz += fP[i - 1].z - fP[i].z; len += d; } }
  const pitchMeas = dz / len * 2 * Math.PI * 1.9;
  ok(near(pitchMeas, 0.25, 0.01), `Steigung Schlichtrunde 0,25: gemessen ${pitchMeas.toFixed(3)} mm je Umdrehung`);
  for (const [st, want] of [[-0.05, 1.95], [0.1, 1.8]]) {
    const rs = await computeRotOp(env, Object.assign({}, op, { finishStock: st }), F3, map);
    const rmax = cuts(rs).filter(q => q.t !== MOVE.RAPID).reduce((a, q) => Math.max(a, Math.hypot(q.x - cx, q.y - blind.t)), 0);
    ok(near(rmax, want, 0.002), `Aufmaß nach dem Schlichten ${st > 0 ? '+' : ''}${st}: Bahnradius ${rmax.toFixed(3)} (soll ${want})`);
    if (st < 0) {
      const vs = verifyRot(env, [{ id: 'h2', ver: 1, name: 'Helix', type: 'rotBore', tool: F3, moves: rs.moves, A: rs.A, pre: 0, under: 0.05 }]);
      ok(vs.perOp[0].gouge === 0, 'Minus-Aufmaß gewollt: Prüfung meldet keine Verletzung');
    }
  }
  // Aufmaß Schruppen (gilt auch ohne Schlichtrunde): ohne Schlichtrunde bleibt es stehen; mit: Schruppen r − Aufmaß, Schlichten r
  const rad = (res, t) => cuts(res).filter(q => q.t === t).reduce((a, q) => Math.max(a, Math.hypot(q.x - cx, q.y - blind.t)), 0);
  const rN = await computeRotOp(env, Object.assign({}, op, { finishPass: false, roughStock: 0.2 }), F3, map);
  const rmN = cuts(rN).filter(q => q.t !== MOVE.RAPID).reduce((a, q) => Math.max(a, Math.hypot(q.x - cx, q.y - blind.t)), 0);
  ok(near(rmN, 1.7, 0.002), `Aufmaß Schruppen 0,2 ohne Schlichtrunde: Bahnradius ${rmN.toFixed(3)} (soll 1,7 – Aufmaß bleibt stehen)`);
  const rY = await computeRotOp(env, Object.assign({}, op, { finishPass: true, roughStock: 0.2 }), F3, map), MY = cuts(rY).filter(q => q.t !== MOVE.RAPID);
  const radii = [...new Set(MY.map(q => Math.round(Math.hypot(q.x - cx, q.y - blind.t) * 1000) / 1000))].filter(v => v > 1.5).sort((a, b) => a - b);
  ok(near(radii.at(-1), 1.9, 0.002) && radii.some(v => near(v, 1.7, 0.002)), `mit Schlichtrunde: Schruppen bis 1,7, Schlichten 1,9 (Radien ${radii.join(', ')})`);
  // alte Projekte (finishAllow statt roughStock): gleiches Ergebnis wie vorher
  const old = Object.assign({}, op, { finishAllow: 0.1 }); delete old.roughStock;
  const rO = await computeRotOp(env, old, F3, map);
  ok(rO.moves.length === r.moves.length, 'alte Einstellung (Aufmaß für die Schlichtrunde) rechnet wie vorher')
}
// --- Bohrung von Hand: Querbohrung in die Seitenfläche (A 90°: Plattenkante Y 40 zeigt nach oben)
{
  const h = manualHole(P, env.xPartR, env.map.r0, { dx: 25, aDeg: 90, t: 0, dia: 3, depth: 4 });
  ok(h.internal && h.manual && near(h.s1, 20, 0.01) && near(h.s0, 16, 0.01) && h.aDeg === 90, `von Hand: Oberfläche aus dem Modell Z ${h.s1} (Seitenfläche), Grund ${h.s0}`);
  ok(near(surfaceAt(P, X(12), -10, 0) ?? -99, -99) || surfaceAt(P, X(12), -10, 0) === null, 'Strahl in der Durchgangsbohrung trifft nichts');
  const D3 = drill(3), op = Object.assign(defaultRotOp('rotDrill', D3), { rHoles: [h], cycle: 'drill' });
  const r = await computeRotOp(env, op, D3, map), pl = cuts(r).filter(m => m.t === MOVE.PLUNGE);
  ok(pl.length === 1 && near(pl[0].z, 16, 0.01) && near(pl[0].x, env.xPartR - 25, 0.01) && pl[0].a === 90, `von Hand gebohrt: X ${pl[0]?.x.toFixed(2)}, bis Z ${pl[0]?.z.toFixed(2)} bei A 90°`);
}

// --- Bereich entlang der Drehachse
{
  const xr = env.xPartR, e = { xPartR: xr, pos: P };
  const edge = (px) => ({ dx: 60 - px, r: 20 });
  let rr = regionRange(e, { regSel: 'edge', regEdge: edge(40), regSide: 'toEnd', regLenMode: 'all' });
  ok(rr.ok && near(rr.xB, X(40)) && rr.xA === Infinity, 'ab Kante nach rechts bis zum Ende');
  rr = regionRange(e, { regSel: 'edge', regEdge: edge(40), regSide: 'toChuck', regLenMode: 'value', regLen: 15, regAddL: 1 });
  ok(rr.ok && near(rr.xA, X(40)) && near(rr.xB, X(24)), `ab Kante nach links 15 mm, Zugabe links 1: X ${rr.xB.toFixed(2)} … ${rr.xA.toFixed(2)}`);
  rr = regionRange(e, { regSel: 'two', regEdge: edge(50), regEdge2: edge(20), regAddR: -2, regAddL: -2 });
  ok(rr.ok && near(rr.xA, X(48)) && near(rr.xB, X(22)), 'zwei Kanten (Reihenfolge egal), Zugabe −2 je Seite');
  const fr = faceXRange(P.slice(0, 9 * 4), xr);
  rr = regionRange(e, { regSel: 'face', regFace: fr });
  ok(rr.ok && near(rr.xA, xr - fr.d0) && near(rr.xB, xr - fr.d1), 'Fläche: so weit, wie sie reicht');
  ok(!regionRange(e, { regSel: 'two', regEdge: edge(50) }).ok && !regionRange(e, { regSel: 'edge', regEdge: edge(30), regLenMode: 'value', regLen: 1, regAddL: -2 }).ok, 'zweite Kante fehlt / Zugaben zu groß: leer mit Hinweis');
  ok(regSelOf({ regionAuto: false }) === 'manual' && regSelOf({}) === 'auto' && regSelOf({ regSel: 'two', regionAuto: true }) === 'two', 'alte Projekte: „Ganzes Teil“ aus → Werte');
  // rotRegion: Fräser bleibt innerhalb / Mitte / außerhalb, Tiefe bis Ø
  const R = 1.5, base = { type: 'rotRadial', regSel: 'two', regEdge: edge(50), regEdge2: edge(20) };
  const gi = rotRegion(env, base, R), gc = rotRegion(env, Object.assign({}, base, { regContain: 'center' }), R), go = rotRegion(env, Object.assign({}, base, { regContain: 'outside' }), R);
  ok(near(gi.xFrom, X(20)) && near(gi.xTo, X(50)) && near(gc.xFrom, X(20) - R) && near(go.xTo, X(50) + 2 * R) && !gi.autoL && !gi.autoR, 'Fräser innerhalb / Mitte auf der Grenze / ganz darüber hinaus');
  const gd = rotRegion(env, Object.assign({}, base, { depthLimit: true, depthBy: 'dia', minDia: 30 }), R), gm = rotRegion(env, Object.assign({}, base, { depthLimit: true, maxDepth: 4 }), R);
  ok(near(gd.rMin, 15) && near(gm.rMin, env.map.r0 - 4), 'Tiefe bis Ø 30 → Radius 15; Tiefe 4 → Rundmaterial − 4');
  const ge = rotRegion(env, { type: 'rotRadial', regSel: 'edge', regEdge: edge(40), regSide: 'toEnd' }, R);
  ok(near(ge.xFrom, X(40)) && ge.autoR && !ge.autoL, 'ab Kante bis zum Ende: rechts offen wie „ganzes Teil“');
  // Bahnen bleiben im Bereich (Umfang, Spirale)
  const F2 = flat(2), op = Object.assign(defaultRotOp('rotRadial', F2), base, { stockAxial: 0 });
  const r = await computeRotOp(env, op, F2, env.map), M = cuts(r).filter(m => m.t !== MOVE.RAPID && m.z < env.map.r0);
  const x0 = M.reduce((a, m) => Math.min(a, m.x), Infinity), x1 = M.reduce((a, m) => Math.max(a, m.x), -Infinity);
  ok(M.length > 100 && x0 >= X(20) + 1 - 0.01 && x1 <= X(50) - 1 + 0.01, `Umfang zwischen zwei Kanten: Fräsermitte X ${x0.toFixed(2)} … ${x1.toFixed(2)} (ganzer Fräser in ${X(20).toFixed(2)} … ${X(50).toFixed(2)})`);
  const rE = await computeRotOp(env, Object.assign({}, op, { regEdge2: null }), F2, env.map);
  ok(rE.moves.length === 0 && rE.warnings.some(w => /zwei Kanten wählen/.test(w)), 'Bereich unvollständig: keine Bahn, Hinweis');
}
// --- Kolben (STEP): Bolzenbohrung Ø6 links und rechts auf derselben Achse – zwei Bohrungen, je von ihrer Seite (Nutzer
// 15.11.2026: zweite angeklickte Bohrung ersetzte die erste, „Alle suchen“ machte eine 25 mm lange daraus)
{
  const occt = await (await import('../node_modules/occt-import-js/dist/occt-import-js.js')).default();
  const res0 = occt.ReadStepFile(new Uint8Array(fs.readFileSync(new URL('./data/kolben.step', import.meta.url))), { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.0005, angularDeflection: 0.25 });
  const tri = [], faceOf = []; for (const m of res0.meshes) { const p = m.attributes.position.array, ix = m.index.array; const fo = new Int32Array(ix.length / 3).fill(-1); m.brep_faces.forEach((f, fi) => { for (let t = f.first; t <= f.last; t++) fo[t] = fi; }); for (let t = 0; t < ix.length / 3; t++) { faceOf.push(fo[t]); for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) tri.push(p[ix[t * 3 + k] * 3 + c]); } }
  const kenv = rotSetup(Float32Array.from(tri), { axis: 'z', flip: false, diameter: 26, stockRight: 0, stockLeft: 12, chuckD: 70, holderD: 16, accuracy: 0.2 });
  const kh = findRadialHoles(kenv.pl.pos, Int32Array.from(faceOf), kenv.xPartR).filter(h => h.internal && Math.abs(h.r - 3) < 0.02);
  const ang = kh.map(h => h.aDeg).sort((a, b) => a - b);
  ok(kh.length === 2 && near(ang[1] - ang[0], 180, 0.01) && kh.every(h => h.s1 - h.s0 < 10), `Kolben: Bolzenbohrung als zwei Bohrungen (A ${ang.join('° und ')}°, je ${kh.map(h => (h.s1 - h.s0).toFixed(2)).join(' / ')} mm)`);
  ok(kh.length === 2 && !sameHoleLine(kh[0], kh[1]) && sameHoleLine(kh[0], kh[0]) && sameHoleLine(kh[0], Object.assign({}, kh[0], { d: kh[0].d.map(v => -v), t: -kh[0].t, s0: -kh[0].s1, s1: -kh[0].s0, aDeg: (kh[0].aDeg + 180) % 360 })), 'gleiche Bohrung von der anderen Seite erkannt, die gegenüberliegende Bohrung nicht');
  const F3 = flat(3), km = mapBefore(kenv, kenv.map, { pre: 0 });
  const r = await computeRotOp(kenv, Object.assign(defaultRotOp('rotBore', F3), { rHoles: kh, feed: 400 }), F3, km);
  const as = [...new Set(Array.from(r.A))].sort((a, b) => a - b);
  ok(r.info.holes.done === 2 && as.length === 2 && near(as[1] - as[0], 180, 0.01), `Kolben Helix: beide Bohrungen gefräst, bei A ${as.join('° und ')}° (${r.warnings.length} Hinweise)`);
}
console.log(fails ? `\n${fails} FEHLER` : '\nBohren/Helix 4-Achs und Bereich: alles bestanden.');
process.exit(fails ? 1 : 0);
