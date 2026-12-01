// Einfahren ins Material (Nutzermeldung 05.11.2026, Drohnenrahmen): Kontur taucht nicht senkrecht ins Material (offene
// Stücke rampen hin und her), Bogen von außen fährt nie ins Modell (sonst kleinerer Bogen oder Rampe), 3D-Tasche rampt
// offene Stücke ebenso, Adaptiv räumt die Schicht über dem Modell (Rohteil-Oberseite weniger als eine Zustellung über
// dem Modell) und fährt die letzten Zehntel vor dem Material mit Vorschub statt mit Eil-/Verbindungsgang.
import { Grid, rasterizeMesh, NEG } from '../src/core/grid.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock, StockSim } from '../src/core/stocksim.js';
import { holePlate, demoPart } from '../src/core/testparts.js';
import { meshBounds } from '../src/core/importers.js';
import { contourEdges } from '../src/core/edges.js';
import { meshHits } from '../src/core/finish.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };

function setup(pos, stock, h = 0.1) {
  const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, h, 8);
  const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
  return { ctx: { grid, Hc, Hk, meshPos: pos, partPos: pos, stock, modelBox: meshBounds(pos), machine: { rapidFeed: 3000 } }, S0: initialStock(grid, stock) };
}
// Bahn gegen das mitgeführte Rohteil abfahren: senkrechtes Eintauchen ins Material (tiefer als 0,05 mm), Eil-/Verbindungsgang
// mit Materialkontakt; dazu Schnitt ins Modell (Prüffräser ringsum 0,01 mm kleiner, exakt am Netz)
function check(ctx, S0, tool, m, op) {
  const g = ctx.grid, prof = toolProfile(tool), S = S0.slice(), sim = new StockSim(g, S, prof), Hc = ctx.Hc;
  const mt = (x, y) => { let v = NEG; const r = prof.R - g.h, n = Math.ceil(r / g.h) + 1, ci = Math.floor((x - g.x0) / g.h), cj = Math.floor((y - g.y0) / g.h);
    for (let j = cj - n; j <= cj + n; j++) for (let i = ci - n; i <= ci + n; i++) { if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) continue; const k = j * g.nx + i, d = Math.hypot(g.x0 + (i + 0.5) * g.h - x, g.y0 + (j + 0.5) * g.h - y); if (d <= r && S[k] > Hc[k] + 0.02) v = Math.max(v, S[k] - prof.p(d)); } return v; };
  const hit = meshHits(Object.assign({}, ctx, { mqCache: null }), toolProfile(Object.assign({}, tool, { diameter: tool.diameter - 0.02 })), 0, 0);
  const res = { plunge: 0, plungeMax: 0, fast: 0, gouge: 0, ramps: 0 };
  let cur = null;
  for (let o = 0; o < m.length; o += STRIDE) {
    const t = m[o], x = m[o + 1], y = m[o + 2], z = m[o + 3];
    if (cur && t === MOVE.PLUNGE && z < cur[2] - 0.05) { const d = mt(x, y) - z; if (d > 0.05) { res.plunge++; res.plungeMax = Math.max(res.plungeMax, d); } }
    if (cur && (t === MOVE.RAPID || (t === MOVE.LINK && m[o + 4] > op.feed * 1.01)) && mt(x, y) > z + 0.05) res.fast++;
    if (t === MOVE.RAMP && (!o || m[o - STRIDE] !== MOVE.RAMP)) res.ramps++;
    if (cur && t !== MOVE.RAPID) {
      const n = Math.max(1, Math.ceil(Math.hypot(x - cur[0], y - cur[1]) / 0.05));
      for (let s = 0; s <= n; s++) { const u = s / n; if (hit(cur[0] + (x - cur[0]) * u, cur[1] + (y - cur[1]) * u, cur[2] + (z - cur[2]) * u + 0.01)) { res.gouge++; break; } }
    }
    if (cur) sim.run(m.subarray(o, o + STRIDE), cur);
    cur = [x, y, z];
  }
  return res;
}

// --- 1) Kontur ab Kante an einer offenen Linie (Außenkante der Lochplatte, y = 0): offenes Stück im vollen Rohteil
{
  const pos = holePlate();
  const { ctx, S0 } = setup(pos, { type: 'box', xmin: -5, ymin: -5, zmin: 0, xmax: 65, ymax: 45, zmax: 18 });
  const T = Object.assign(defaultTool('flat', 3), { number: 1, fluteLength: 12, shankDiameter: 3, stickout: 25 });
  const E = contourEdges(pos);
  const line = E.find(e => e.kind === 'line' && Math.abs(e.Q[1]) < 0.01 && Math.abs(e.Q[e.Q.length - 2]) < 0.01);
  const op = Object.assign(defaultOp('profile', T), { contourFrom: 'edges', stepdown: 1, edgeDepth: 3, rampAngle: 3 });
  op.edgeChains = [{ Q: line.Q, closed: false, depth: 3 }];
  const r = await computeOperation(ctx, op, T, S0.slice());
  const c = check(ctx, S0, T, r.moves, op);
  ok(c.plunge === 0, `Kontur, offenes Stück im Material: kein senkrechtes Eintauchen (${c.plunge}, bis ${c.plungeMax.toFixed(2)} mm)`);
  ok(c.ramps >= 3, `Kontur, offenes Stück: je Ebene eine Rampe hin und her (${c.ramps})`);
  ok(c.gouge === 0, 'Kontur, offenes Stück: nicht ins Modell');
}
// --- 2) Kontur innen mit „Bogen von außen“: Bohrung Ø5 mit Ø3 – der Bogen (Radius 2) passt nicht hinein
{
  const pos = holePlate();
  const { ctx, S0 } = setup(pos, { type: 'box', xmin: -5, ymin: -5, zmin: 0, xmax: 65, ymax: 45, zmax: 10 });
  const T = Object.assign(defaultTool('flat', 3), { number: 1, fluteLength: 12, shankDiameter: 3, stickout: 25 });
  const op = Object.assign(defaultOp('profile', T), { side: 'inner', stepdown: 2, entry: 'lead', leadRadius: 2 });
  const r = await computeOperation(ctx, op, T, S0.slice());
  const c = check(ctx, S0, T, r.moves, op);
  ok(c.gouge === 0, `Bogen von außen in enger Bohrung: nicht ins Modell (${c.gouge} Bewegungen)`);
  ok(c.plunge === 0, `Bogen von außen ohne freien Bereich: kein senkrechtes Eintauchen (${c.plunge})`);
  ok(r.warnings.some(w => /kein Platz für den Bogen/.test(w)), 'Hinweis: dort Rampe statt Bogen');
  // Bereich schon frei (Rohteil = Modell): Bogen von außen wird gefahren
  const Sfree = Float32Array.from(ctx.Hc, v => (v > NEG / 2 ? v : -1));
  const op2 = Object.assign(defaultOp('profile', T), { side: 'outer', stepdown: 10, multiDepth: false, entry: 'lead', leadRadius: 1.5 });
  const r2 = await computeOperation(ctx, op2, T, Sfree);
  let lead = 0; for (let o = 0; o < r2.moves.length; o += STRIDE) if (r2.moves[o] === MOVE.LEAD) lead++;
  ok(lead >= 12 && check(ctx, Sfree, T, r2.moves, op2).gouge === 0, `außen, Bereich frei: Bogen gefahren (${lead} Punkte), nicht ins Modell`);
}
// --- 3) Adaptiv und 3D-Tasche am Prüfteil (Kuppel bis z 20), Rohteil 1 mm über dem Modell, Zustellung 2 mm
{
  const pos = demoPart();
  const { ctx, S0 } = setup(pos, { type: 'box', xmin: -2, ymin: -2, zmin: 0, xmax: 52, ymax: 32, zmax: 21 });
  const T = Object.assign(defaultTool('flat', 3.175), { number: 1, fluteLength: 12, shankDiameter: 3.175, stickout: 25 });
  const restTip = (S) => { let v = 0; const g = ctx.grid; for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) { const x = g.x0 + (i + 0.5) * g.h, y = g.y0 + (j + 0.5) * g.h, k = j * g.nx + i; if (Math.hypot(x - 40, y - 15) < 0.8) v = Math.max(v, S[k] - ctx.Hc[k]); } return v; };
  for (const type of ['adaptive', 'pocket']) {
    const op = Object.assign(defaultOp(type, T), { stepdown: 2, finish: false });
    const r = await computeOperation(Object.assign({}, ctx, { clCache: null }), op, T, S0.slice());
    const S = S0.slice(); new StockSim(ctx.grid, S, toolProfile(T)).run(r.moves, [r.moves[1], r.moves[2], r.moves[3]]);
    const tip = restTip(S), ax = +op.stockAxial;
    ok(tip < ax + 0.15, `${type}: Schicht über der Kuppel geräumt – Rest auf der Spitze ${tip.toFixed(2)} mm (Aufmaß ${ax})`);
    if (type === 'adaptive') {
      const zl = r.info.levelZ;
      ok(zl.some(z => Math.abs(z - (20 + ax)) < 0.01) && zl.indexOf(19) < zl.findIndex(z => Math.abs(z - (20 + ax)) < 0.01), `Adaptiv: Ebene auf Modell-Oberkante + Aufmaß, nach der Ebene darunter (${zl.slice(0, 3).map(z => z.toFixed(2))} …)`);
    }
    const c = check(ctx, S0, T, r.moves, op);
    ok(c.plunge === 0 && c.fast === 0 && c.gouge === 0, `${type}: kein senkrechtes Eintauchen (${c.plunge}), kein Eil-/Verbindungsgang ins Material (${c.fast}), nicht ins Modell (${c.gouge})`);
    if (type === 'adaptive') {
      // Helix/Rampe: bis 0,5 mm über der rohen Rohteil-Oberseite höchstens Rampenvorschub
      let bad = 0; for (let o = 0; o < r.moves.length; o += STRIDE) if (r.moves[o] === MOVE.LINK && r.moves[o + 3] < 21.5 - 1e-6 && r.moves[o + 3] > 20.5 && r.moves[o + 4] > op.rampFeed) bad++;
      ok(bad === 0, `Adaptiv: die letzten 0,5 mm über der Rohteil-Oberseite mit Rampenvorschub (${bad} schnelle Bewegungen)`);
    }
  }
  // flache Oberseite (Lochplatte): keine zusätzliche Ebene – die Fläche räumt schon die Ebene der ebenen Fläche
  const hp = holePlate();
  const s2 = setup(hp, { type: 'box', xmin: -5, ymin: -5, zmin: 0, xmax: 65, ymax: 45, zmax: 19 });
  const op = Object.assign(defaultOp('adaptive', T), { stepdown: 2, finish: false });
  const r = await computeOperation(s2.ctx, op, T, s2.S0.slice());
  ok(r.info.levelZ.filter(z => Math.abs(z - (18 + op.stockAxial)) < 0.01).length === 1, `ebene Oberseite: genau eine Ebene auf Oberkante + Aufmaß (${r.info.levelZ.slice(0, 3).map(z => z.toFixed(2))} …)`);
}

// Nutzermeldung 01.12.2026 (Drohnenrahmen, Arme mit Gabel): Adaptiv rampte im Zickzack durch schon Geräumtes, obwohl
// daneben Platz zum freien Absenken war. Der Bahnanfang lag genau auf der Grenze des erlaubten Bereichs (eine halbe
// Zelle neben der letzten erlaubten Zellmitte) – dadurch fiel jede freie Stelle zum seitlichen Anfahren weg.
// Vorher 10 Rampen (363 mm), deren Fräserkreis innen kein Material traf.
{
  const tri = [];
  const box = (cx, cy, L, W, H, ang) => {
    const c = Math.cos(ang), s = Math.sin(ang), P = (u, v, z) => [cx + u * c - v * s, cy + u * s + v * c, z];
    const v = [P(-L / 2, -W / 2, 0), P(L / 2, -W / 2, 0), P(L / 2, W / 2, 0), P(-L / 2, W / 2, 0), P(-L / 2, -W / 2, H), P(L / 2, -W / 2, H), P(L / 2, W / 2, H), P(-L / 2, W / 2, H)];
    for (const [a, b, d] of [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]) tri.push(...v[a], ...v[b], ...v[d]);
  };
  for (let k = 0; k < 3; k++) { box(k * 18, 0, 4, 70, 6, 0); box(k * 18 - 4, 37, 3, 12, 6, Math.PI / 4); box(k * 18 + 4, 37, 3, 12, 6, -Math.PI / 4); }
  const pos = new Float32Array(tri), mb = meshBounds(pos);
  const { ctx, S0 } = setup(pos, { type: 'box', xmin: mb.xmin - 12, xmax: mb.xmax + 12, ymin: mb.ymin - 12, ymax: mb.ymax + 12, zmin: -10, zmax: 10 }, 0.18);
  const T = Object.assign(defaultTool('flat', 3.175), { fluteLength: 17, stickout: 30 }), R = T.diameter / 2, g = ctx.grid;
  const op = Object.assign(defaultOp('adaptive', T), { stepdown: 5, optimalLoad: 2, stockRadial: 0.05, stockAxial: 0.05, rampAngle: 10, helixDiameter: 2.86, helixMinDiameter: 0.64, finish: false, feed: 1500, rampFeed: 1500, linkFeed: 4000, plunge: 1500 });
  const r = await computeOperation(ctx, op, T, S0.slice());
  const S = S0.slice(), sim = new StockSim(g, S, toolProfile(T)), m = r.moves;
  // Material über der Spitze im inneren Fräserkreis (0,25 mm vom Rand), Stand vor der Bewegung
  const inner = (x, y, z) => { let mx = 0; const rc = Math.ceil(R / g.h) + 1, ci = Math.floor((x - g.x0) / g.h), cj = Math.floor((y - g.y0) / g.h);
    for (let j = cj - rc; j <= cj + rc; j++) for (let i = ci - rc; i <= ci + rc; i++) if (Math.hypot(g.x0 + (i + 0.5) * g.h - x, g.y0 + (j + 0.5) * g.h - y) <= R - 0.25) mx = Math.max(mx, S[j * g.nx + i] - z);
    return mx; };
  let px = m[1], py = m[2], pz = m[3], run = null, air = 0, airL = 0;
  for (let o = 0; o < m.length; o += STRIDE) {
    const k = m[o]; if (k >= MOVE.THREAD) continue;
    if (k === MOVE.RAMP) { run ||= { a: 0, L: 0 }; run.a = Math.max(run.a, inner(m[o + 1], m[o + 2], m[o + 3])); run.L += Math.hypot(m[o + 1] - px, m[o + 2] - py, m[o + 3] - pz); }
    else if (run) { if (run.a <= 0.05) { air++; airL += run.L; } run = null; }
    sim.segment(px, py, pz, m[o + 1], m[o + 2], m[o + 3], k); px = m[o + 1]; py = m[o + 2]; pz = m[o + 3];
  }
  ok(air === 0, `Gabel-Arme: keine Rampe durch schon Geräumtes (${air} Rampen, ${airL.toFixed(0)} mm) – daneben frei absenken, seitlich anfahren`);
  const c = check(ctx, S0, T, m, op);
  ok(c.plunge === 0 && c.fast === 0 && c.gouge === 0, `Gabel-Arme: kein senkrechtes Eintauchen (${c.plunge}), kein Eil-/Verbindungsgang ins Material (${c.fast}), nicht ins Modell (${c.gouge})`);
}

console.log(fails ? `${fails} FEHLER` : 'Einfahren-Test bestanden.');
process.exit(fails ? 1 : 0);
