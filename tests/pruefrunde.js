// Prüfrunde 05./06.11.2026: Fehler aus den Prüfberichten bleiben behoben.
// 3D-Tasche über dem Modell, Bodenringe auf schmalen Flächen (Torus), kürzeste A-Drehung bei Eilgängen (4-Achs).
import { Grid, rasterizeMesh } from '../src/core/grid.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock, StockSim, roughedStockFor } from '../src/core/stocksim.js';
import { demoPart } from '../src/core/testparts.js';
import { meshBounds } from '../src/core/importers.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';
import { shortRapidA } from '../src/core/rotjob.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const pos = demoPart(), mb = meshBounds(pos);
const mk = (zTop) => {
  const stock = { type: 'box', xmin: mb.xmin - 3, ymin: mb.ymin - 3, zmin: mb.zmin, xmax: mb.xmax + 3, ymax: mb.ymax + 3, zmax: zTop };
  const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, 0.1, 8), { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
  return { grid, Hc, Hk, meshPos: pos, stock, modelBox: mb, machine: { rapidFeed: 3000 } };
};
{ // 3D-Tasche: Rohteil 6 mm über dem Modell, Zustellung 3 – die Ebenen darüber werden gefräst, nie mehr als eine Zustellung auf einmal
  const ctx = mk(mb.zmax + 6), T = Object.assign(defaultTool('flat', 6), { fluteLength: 20, stickout: 30 });
  const S = initialStock(ctx.grid, ctx.stock), op = Object.assign(defaultOp('pocket', T, 'alu'), { stepdown: 3, stockRadial: 0.3, stockAxial: 0.3 });
  const r = await computeOperation(ctx, op, T, S.slice());
  const zs = new Set(); for (let o = 0; o < r.moves.length; o += STRIDE) if (r.moves[o] === MOVE.CUT) zs.add(+r.moves[o + 3].toFixed(2));
  const above = [...zs].filter(z => z > mb.zmax + 0.5).sort((a, b) => b - a);
  const sim = new StockSim(ctx.grid, S.slice(), toolProfile(T)); sim.run(r.moves, [r.moves[1], r.moves[2], r.moves[3]]);
  const eil = sim.events.filter(e => e.type === 'eilgang').length;
  ok(above.length >= 1 && eil === 0, `Tasche: Ebenen über dem Modell gefräst (${above.join(', ')}), kein Eilgang im Material (${eil})`);
}
{ // Torusfräser Ø4 R0,5, Bahnabstand 2: schmale Wandoberseite (4 mm) bekommt einen Ring auf dem Grat
  const ctx = mk(mb.zmax + 1), g = ctx.grid, S0 = initialStock(g, ctx.stock);
  const T = Object.assign(defaultTool('bull', 4), { cornerRadius: 0.5, fluteLength: 15, stickout: 25 });
  const Sr = roughedStockFor(g, ctx.Hc, S0, ctx.stock, 0.3, 0.2);
  const op = Object.assign(defaultOp('adaptive', T, 'alu'), { rough: false, finish: true, stockRadial: 0.3, stockAxial: 0.2, stepdown: 3, finishStepdown: 3 });
  const r = await computeOperation(ctx, op, T, Sr.slice());
  const S = Sr.slice(); new StockSim(g, S, toolProfile(T)).run(r.moves, [r.moves[1], r.moves[2], r.moves[3]]);
  let mx = 0; for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) { const x = g.cx(i), y = g.cy(j); if (x < 0.3 || x > 3.7 || y < 8 || y > 22) continue; const k = j * g.nx + i; mx = Math.max(mx, S[k] - ctx.Hc[k]); }
  ok(mx < 0.05, `Wandoberseite 4 mm, Torus Ø4: kein Streifen Aufmaß (Rest höchstens ${mx.toFixed(3)} mm)`);
}
{ // nur Schlichten, angenommenes Aufmaß kleiner als eine Rasterzelle (0,05 bei 0,1 mm): Wände trotzdem geschlichtet
  const ctx = mk(mb.zmax + 1), g = ctx.grid, S0 = initialStock(g, ctx.stock);
  const T = Object.assign(defaultTool('flat', 3), { fluteLength: 15, stickout: 25 });
  const len = async (rad) => {
    const Sr = roughedStockFor(g, ctx.Hc, S0, ctx.stock, rad, 0.05);
    const op = Object.assign(defaultOp('adaptive', T, 'alu'), { rough: false, finish: true, finishFloors: false, stockRadial: rad, stockAxial: 0.05, stepdown: 3, finishStepdown: 3 });
    const r = await computeOperation(ctx, op, T, Sr.slice()), m = r.moves;
    let L = 0; for (let o = STRIDE; o < m.length; o += STRIDE) if (m[o] === MOVE.CUT) L += Math.hypot(m[o + 1] - m[o - 4], m[o + 2] - m[o - 3]);
    return L;
  };
  const a = await len(0.05), b = await len(0.3);
  ok(a > 0.95 * b, `nur Schlichten, Aufmaß 0,05 (Raster 0,1): Wände ${a.toFixed(0)} mm (bei 0,3: ${b.toFixed(0)} mm)`);
}
{ // nur Schlichten, Rohteil genau so groß wie das Modell (Aufmaß 0): die Außenwände am Rohteilrand werden trotzdem
  // geschlichtet („schon geschruppt“ = auch dort steht das Aufmaß) – vorher fehlten sie ganz (Nutzerprojekt 08.11.)
  const T = Object.assign(defaultTool('flat', 3), { fluteLength: 15, stickout: 25 });
  const len = async (pad) => {
    const ctx = mk(mb.zmax), g = ctx.grid;
    Object.assign(ctx.stock, { xmin: mb.xmin - pad, ymin: mb.ymin - pad, xmax: mb.xmax + pad, ymax: mb.ymax + pad });
    const S0 = initialStock(g, ctx.stock), Sr = roughedStockFor(g, ctx.Hc, S0, ctx.stock, 0.2, 0.05);
    const op = Object.assign(defaultOp('adaptive', T, 'alu'), { rough: false, finish: true, finishFloors: false, stockRadial: 0.2, stockAxial: 0.05, stepdown: 3, finishStepdown: 3 });
    const r = await computeOperation(ctx, op, T, Sr.slice()), m = r.moves;
    // nur außen: Mittelpunkt außerhalb des Modell-Umrisses
    let L = 0; for (let o = STRIDE; o < m.length; o += STRIDE) if (m[o] === MOVE.CUT && (m[o + 1] < mb.xmin || m[o + 1] > mb.xmax || m[o + 2] < mb.ymin || m[o + 2] > mb.ymax)) L += Math.hypot(m[o + 1] - m[o - 4], m[o + 2] - m[o - 3]);
    return L;
  };
  const a = await len(0), b = await len(3);
  ok(b > 100 && a > 0.95 * b, `nur Schlichten, Rohteil = Modellgröße: Außenwände ${a.toFixed(0)} mm (Rohteil 3 mm größer: ${b.toFixed(0)} mm)`);
}
{ // Rohmaterial am Modell unabhängig vom Rohteil: Rohteil-Oberkante = Modell-Oberkante, Aufmaß oben 0,1 → auf dem
  // Modell 0,1 mm Material (vorher am Rohteil abgeschnitten: Oberseite ohne Material, nicht geschlichtet)
  const ctx = mk(mb.zmax), g = ctx.grid, S0 = initialStock(g, ctx.stock), Sr = roughedStockFor(g, ctx.Hc, S0, ctx.stock, 0.1, 0.1);
  let k0 = -1, hmax = -Infinity; for (let k = 0; k < g.n; k++) if (ctx.Hc[k] > hmax) { hmax = ctx.Hc[k]; k0 = k; }
  // Rohteil-Ecke, 3 mm neben dem Modell: kein Material
  const kc = Math.floor((ctx.stock.ymin + 0.5 - g.y0) / g.h) * g.nx + Math.floor((ctx.stock.xmin + 0.5 - g.x0) / g.h), far = Sr[kc] - ctx.stock.zmin;
  ok(Math.abs(Sr[k0] - (hmax + 0.1)) < 1e-4 && S0[kc] > -1e3 && Math.abs(far) < 1e-6, `Rohmaterial 0,1 auf der Oberseite trotz Rohteil = Modellhöhe (${(Sr[k0] - hmax).toFixed(3)} mm), abseits des Modells kein Material (${far})`);
}
{ // nur Schlichten, Böden mit negativem Bodenaufmaß (−0,2), nur außen bearbeiten: Flansch neben einem Zylinder wird ganz
  // geschlichtet. Vorher galt der Flansch auf der Schlichthöhe (0,2 unter dem Boden) als „innen“ (der Boden selbst
  // sperrte den Weg von außen) und blieb stehen; mit Unterkante genau auf dem Flansch fehlte die Ebene ganz (Nutzer 09.11.)
  const o = [];
  const box = (x0, y0, z0, x1, y1, z1) => { const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]; for (const t of [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]) for (const i of t) o.push(...v[i]); };
  for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) box(2 * i, 2 * j, 0, 2 * i + 2, 2 * j + 2, 10);   // Flansch 40 × 40 × 10
  for (let k = 0; k < 64; k++) {   // Zylinder Ø24 bis Z 30
    const a0 = k / 64 * 2 * Math.PI, a1 = (k + 1) / 64 * 2 * Math.PI, p0 = [20 + 12 * Math.cos(a0), 20 + 12 * Math.sin(a0)], p1 = [20 + 12 * Math.cos(a1), 20 + 12 * Math.sin(a1)];
    o.push(20, 20, 30, ...p0, 30, ...p1, 30, ...p0, 10, ...p1, 10, ...p1, 30, ...p0, 10, ...p1, 30, ...p0, 30);
  }
  const fpos = new Float32Array(o), fb = meshBounds(fpos);
  const stock = { type: 'box', xmin: fb.xmin, ymin: fb.ymin, zmin: 0, xmax: fb.xmax, ymax: fb.ymax, zmax: fb.zmax };
  const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, 0.1, 8), { center: Hc, cons: Hk } = rasterizeMesh(fpos, grid);
  const ctx = { grid, Hc, Hk, meshPos: fpos, stock, modelBox: fb, machine: { rapidFeed: 3000 } };
  const T = Object.assign(defaultTool('flat', 6), { fluteLength: 15, stickout: 30 });
  const S0 = initialStock(grid, stock), Sr = roughedStockFor(grid, Hc, S0, stock, 0.05, 0.15);
  let lastM = null;
  const rest = async (extra) => {
    const op = Object.assign(defaultOp('adaptive', T, 'alu'), { rough: false, finish: true, finishWalls: false, finishFloors: true, stockRadial: 0.05, stockAxial: 0.15,
      finishStockRadial: 0, finishStockAxial: -0.2, finishStepover: 0.5, finishThick: true, boundary: { shapes: [], faces: [], containment: 'inside', offset: 0, inner: false, outer: true } }, extra);
    const r = await computeOperation(ctx, op, T, Sr.slice());
    lastM = r.moves;
    const S = Sr.slice(); new StockSim(grid, S, toolProfile(T)).run(r.moves, [r.moves[1], r.moves[2], r.moves[3]]);
    // Flansch (3 mm neben dem Zylinder bis 1 mm vor dem Rand): Anteil, der auf 0,2 unter dem Boden geschlichtet ist
    let n = 0, done = 0;
    for (let k = 0; k < grid.n; k++) { const x = grid.cx(k % grid.nx), y = grid.cy(Math.floor(k / grid.nx)), rr = Math.hypot(x - 20, y - 20); if (rr < 15 || x < 1 || y < 1 || x > 39 || y > 39) continue; n++; if (S[k] <= 9.81) done++; }
    return done / n;
  };
  const a = await rest({}), b = await rest({ finishWalls: true, bottomMode: 'modelTop', bottomDepth: 20 });
  // Bahnabstand 6 (= Fräser Ø) und Ausschlusskreis um den Zylinder: Der Ring bei 6 mm fiel fast ganz in den gesperrten
  // Bereich, der Absatz blieb in der Mitte stehen (Nutzer 09.11.) – Abdeckungsprüfung legt dort einen Ring
  const c6 = await rest({ finishStepover: 6, boundary: { shapes: [{ type: 'circle', cx: 20, cy: 20, r: 14.5, mode: 'exclude' }], faces: [], containment: 'inside', offset: 0, inner: false, outer: true } });
  ok(c6 > 0.98, `Bahnabstand 6 mit Ausschlusskreis: Flansch geschlichtet ${(c6 * 100).toFixed(1)} %`);
  // keine Bahn und keine Verbindung am Boden in den Ausschlusskreis (Fräsermitte ≥ 14,5 + 3): Abkürzungen zwischen
  // den Ringen schnitten vorher bis 0,24 mm hinein (Nutzer 09.11.)
  {
    let rmin = Infinity;
    for (let o = STRIDE; o < lastM.length; o += STRIDE) {
      if (lastM[o] === MOVE.RAPID || lastM[o + 3] > 10.5) continue;
      for (const t of [0.5, 1]) rmin = Math.min(rmin, Math.hypot(lastM[o - STRIDE + 1] + (lastM[o + 1] - lastM[o - STRIDE + 1]) * t - 20, lastM[o - STRIDE + 2] + (lastM[o + 2] - lastM[o - STRIDE + 2]) * t - 20));
    }
    ok(rmin >= 17.5 - 0.01, `Ausschlusskreis eingehalten: Fräsermitte mindestens ${rmin.toFixed(3)} mm von der Mitte (Grenze 17,5)`);
  }
  ok(a > 0.98 && b > 0.98, `nur Schlichten, Bodenaufmaß −0,2, nur außen: Flansch geschlichtet ${(a * 100).toFixed(1)} % (mit Wänden und Unterkante auf dem Flansch: ${(b * 100).toFixed(1)} %)`);
  // nur Böden, Seitenaufmaß −0,4: Bodenbahnen bleiben an der Wand (Rohmaterial 0,05) – vorher schnitten sie 0,45 mm die
  // ganze Schneidenlänge hoch in den Zylinder (Schaft reibt, Rampen von der Zylinderoberkante)
  {
    const op = Object.assign(defaultOp('adaptive', T, 'alu'), { rough: false, finish: true, finishWalls: false, finishFloors: true, stockRadial: 0.05, stockAxial: 0.15,
      finishStockRadial: -0.4, finishStockAxial: -0.2, finishStepover: 0.5, finishThick: true, boundary: { shapes: [], faces: [], containment: 'inside', offset: 0, inner: false, outer: true } });
    const r = await computeOperation(ctx, op, T, Sr.slice()), m = r.moves;
    let rmin = Infinity, ramps = 0;
    for (let q = 0; q < m.length; q += STRIDE) { if (m[q] !== MOVE.RAPID && m[q + 3] < 29) rmin = Math.min(rmin, Math.hypot(m[q + 1] - 20, m[q + 2] - 20)); if (m[q] === MOVE.RAMP && m[q + 3] > 12 && m[q + 3] < 29) ramps++; }
    // von außen nach innen: jeder Bodenring nimmt höchstens etwa einen Bahnabstand (0,5) seitlich – vorher fuhr zuerst
    // der Ring an der Wand und nahm die volle Fräserbreite
    const sim = new StockSim(grid, Sr.slice(), toolProfile(T)); sim.enableEngagementStats(); sim.run(m, [m[1], m[2], m[3]]);
    const E = sim.eng, bw = 2 * toolProfile(T).R / 40; let wide = 0; for (let b = 0; b < 40; b++) if ((b + 1) * bw > 1.2) wide += E.hist[b];
    // „Abstand Boden zur Wand“: 0 = bis an die Zylinderwand (Achse 12 + Fräserradius 3), 0,3 = 0,3 mm davor
    const rminGap = async (gap) => {
      const op2 = Object.assign({}, op, { finishFloorGap: gap }), r2 = await computeOperation(ctx, op2, T, Sr.slice()), m2 = r2.moves;
      let rm = Infinity; for (let q = 0; q < m2.length; q += STRIDE) if (m2[q] !== MOVE.RAPID && Math.abs(m2[q + 3] - 9.8) < 0.01) rm = Math.min(rm, Math.hypot(m2[q + 1] - 20, m2[q + 2] - 20));
      return rm;
    };
    // negativer Abstand (−0,36, Bahnabstand 6): keine Rampen die Zylinderwand hinunter (Nutzer 09.11.: rosa Zickzack)
    for (const so of [0.5, 6]) {
      const r3 = await computeOperation(ctx, Object.assign({}, op, { finishFloorGap: -0.36, finishStepover: so }), T, Sr.slice()), m3 = r3.moves;
      let rp = 0, rm = Infinity; for (let q = 0; q < m3.length; q += STRIDE) { if (m3[q] === MOVE.RAMP && m3[q + 3] > 12 && m3[q + 3] < 29.5) rp++; if (m3[q] !== MOVE.RAPID && Math.abs(m3[q + 3] - 9.8) < 0.01) rm = Math.min(rm, Math.hypot(m3[q + 1] - 20, m3[q + 2] - 20)); }
      ok(rp === 0 && Math.abs(rm - 14.64) < 0.06, `Abstand Boden zur Wand −0,36, Bahnabstand ${so}: keine Rampe an der Zylinderwand (${rp}), Fräsermitte ${rm.toFixed(3)} (14,64)`);
    }
    const g0 = await rminGap(0), g3 = await rminGap(0.3);
    ok(Math.abs(g0 - 15) < 0.06 && Math.abs(g3 - 15.3) < 0.06, `Abstand Boden zur Wand: 0 → Fräsermitte ${g0.toFixed(3)} (15,0), 0,3 → ${g3.toFixed(3)} (15,3)`);
    ok(wide / Math.max(1, E.n) < 0.03, `nur Böden: von außen nach innen, seitliche Zustellung meist ≤ 1,2 mm (breiter: ${(100 * wide / Math.max(1, E.n)).toFixed(1)} % der Schnitte, mittel ${(E.sum / Math.max(1, E.n)).toFixed(2)} mm)`);
    // auf der Bodenhöhe bleiben: zwischen den Stücken einer Ebene kein Abheben (außer zum Wechsel der Höhe)
    let lifts = 0; for (let q = STRIDE; q < m.length; q += STRIDE) if (m[q] === MOVE.RAPID && m[q + 3] > m[q - 2] + 0.05 && Math.abs(m[q - 2] - 9.8) < 0.01) lifts++;
    ok(lifts <= 1, `nur Böden: auf Bodenhöhe bleiben, Abheben vom Flansch ${lifts}× (höchstens 1)`);
    ok(rmin > 15.04 && !r.warnings.some(w => /Schaft reibt/.test(w)) && ramps === 0, `nur Böden, Seitenaufmaß −0,4: Fräser bleibt an der Zylinderwand (Abstand Achse ${rmin.toFixed(3)} ≥ 15,05), kein Schaftreiben, keine Rampe von oben (${ramps})`);
  }
}
{ // „Bohrungen beim Schlichten ignorieren“ (Reiter Schlichten): Platte 40 × 40 mit Bohrung ≈ Ø12 in der Mitte, nur Böden.
  // Aus: Ringe auch vom Bohrungsrand her (Fräsermitte über der Bohrung). An: nur von außen nach innen, Mitte bleibt
  // außerhalb der Bohrung, Platte trotzdem ganz geschlichtet (Nutzer 09.11.: „fährt teilweise in die Bohrung rein“)
  const o = [];
  const box = (x0, y0, z0, x1, y1, z1) => { const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]; for (const t of [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]) for (const q of t) o.push(...v[q]); };
  for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) if (Math.hypot(2 * i + 1 - 20, 2 * j + 1 - 20) > 6) box(2 * i, 2 * j, 0, 2 * i + 2, 2 * j + 2, 10);
  const fpos = new Float32Array(o), fb = meshBounds(fpos);
  const stock = { type: 'box', xmin: fb.xmin, ymin: fb.ymin, zmin: 0, xmax: fb.xmax, ymax: fb.ymax, zmax: fb.zmax };
  const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, 0.1, 8), { center: Hc, cons: Hk } = rasterizeMesh(fpos, grid);
  const ctx = { grid, Hc, Hk, meshPos: fpos, stock, modelBox: fb, machine: { rapidFeed: 3000 } };
  const T = Object.assign(defaultTool('flat', 6), { fluteLength: 15, stickout: 30 });
  const Sr = roughedStockFor(grid, Hc, initialStock(grid, stock), stock, 0.05, 0.15);
  const run = async (ign) => {
    const op = Object.assign(defaultOp('adaptive', T, 'alu'), { rough: false, finish: true, finishWalls: false, finishFloors: true, stockRadial: 0.05, stockAxial: 0.15,
      finishStockRadial: 0, finishStockAxial: -0.2, finishStepover: 0.5, finishIgnoreHoles: ign, finishHoleDia: 20 });
    const r = await computeOperation(ctx, op, T, Sr.slice()), m = r.moves;
    let rmin = Infinity; for (let q = 0; q < m.length; q += STRIDE) if (m[q] === MOVE.CUT && Math.abs(m[q + 3] - 9.8) < 0.01) rmin = Math.min(rmin, Math.hypot(m[q + 1] - 20, m[q + 2] - 20));
    const S = Sr.slice(); new StockSim(grid, S, toolProfile(T)).run(m, [m[1], m[2], m[3]]);
    let n = 0, done = 0;
    for (let k = 0; k < grid.n; k++) { if (Math.abs(Hc[k] - 10) > 0.01) continue; const x = grid.cx(k % grid.nx), y = grid.cy(Math.floor(k / grid.nx)); if (x < 1 || y < 1 || x > 39 || y > 39) continue; n++; if (S[k] <= 9.81) done++; }
    return { rmin, done: done / n };
  };
  const off = await run(false), on = await run(true);
  ok(off.rmin < 5 && on.rmin > 6.5 && on.done > 0.99 && off.done > 0.99, `Bohrungen beim Schlichten ignorieren: Fräsermitte ab Bohrungsachse aus ${off.rmin.toFixed(2)} / an ${on.rmin.toFixed(2)} mm (an: > 6,5), Platte geschlichtet ${(on.done * 100).toFixed(1)} % (aus: ${(off.done * 100).toFixed(1)} %)`);
}
{ // 4-Achs: Eilgang über dem Rohteil dreht höchstens 180°, Schnitte behalten ihre Drehung
  const m = [], A = [];
  const p = (t, z, a) => { m.push(t, 0, 0, z, 0); A.push(a); };
  p(MOVE.CUT, 5, 0); p(MOVE.CUT, 5, 720); p(MOVE.RAPID, 15, 720); p(MOVE.RAPID, 15, 8341); p(MOVE.CUT, 5, 8341); p(MOVE.CUT, 5, 8701);
  const out = shortRapidA(Float64Array.from(m), Float64Array.from(A), 10);
  ok(Math.abs(out[3] - out[2]) <= 180 && Math.abs((out[3] - 8341) % 360) < 1e-9 && out[5] - out[4] === 360 && out[1] === 720, `A: Eilgang ${(out[3] - out[2]).toFixed(0)}° statt 7621°, Schnitt danach weiter 360°`);
  const low = shortRapidA(Float64Array.from([MOVE.RAPID, 0, 0, 5, 0, MOVE.RAPID, 0, 0, 5, 0]), Float64Array.from([0, 300]), 10);
  ok(low[1] === 300, 'A: Eilgang im Rohteil-Radius bleibt unverändert');
}
console.log(fails ? `${fails} FEHLER` : 'Prüfrunden-Test bestanden.');
process.exit(fails ? 1 : 0);
