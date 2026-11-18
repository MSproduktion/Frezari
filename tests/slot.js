// Enge Nut (kaum breiter als der Fräser): Standard = adaptiv mit konstanter Last (sticht dabei oft ein und hebt ab),
// Option „Enge Nuten am Stück durchfräsen“ = einmal schräg eintauchen (Zickzack-Rampe), dann als Vollnut durch.
import { Grid, rasterizeMesh, NEG } from '../src/core/grid.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock, StockSim } from '../src/core/stocksim.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const box = (o, x0, y0, z0, x1, y1, z1) => { const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]; for (const t of [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]) for (const i of t) o.push(...v[i]); };
// Platte 60 × 40 × 10 mit geschlossener Nut 40 × 7 mm, 6 mm tief (Boden auf Z 4)
const W = 7, p = [];
box(p, 0, 0, 0, 60, 40, 4); box(p, 0, 0, 4, 60, 20 - W / 2, 10); box(p, 0, 20 + W / 2, 4, 60, 40, 10); box(p, 0, 20 - W / 2, 4, 10, 20 + W / 2, 10); box(p, 50, 20 - W / 2, 4, 60, 20 + W / 2, 10);
const pos = new Float32Array(p);
const stock = { type: 'box', xmin: 0, ymin: 0, zmin: 0, xmax: 60, ymax: 40, zmax: 10 };
const grid = Grid.around(0, 0, 60, 40, 0.1, 8);
const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: { xmin: 0, ymin: 0, zmin: 0, xmax: 60, ymax: 40, zmax: 10 }, machine: { rapidFeed: 3000 } };
const tool = Object.assign(defaultTool('flat', 6), { fluteLength: 18 });
async function run(slot) {
  const op = defaultOp('adaptive', tool, 'alu'); op.stepdown = 2; op.optimalLoad = 0.8; op.stockRadial = 0.2; op.stockAxial = 0; op.slotThrough = slot;
  const r = await computeOperation(ctx, op, tool, initialStock(grid, stock));
  const m = r.moves; let lifts = 0, plunges = 0, ramps = 0;
  for (let o = STRIDE; o < m.length; o += STRIDE) { if (m[o + 3] > m[o + 3 - STRIDE] + 0.5) lifts++; if (m[o] === MOVE.PLUNGE) plunges++; if (m[o] === MOVE.RAMP) ramps++; }
  const sim = new StockSim(grid, initialStock(grid, stock), toolProfile(tool)); sim.enableDepthStats(op.stepdown * 1.25 + 0.05);
  sim.run(m, [m[1], m[2], m[3]]);
  let left = 0, gouge = 0;
  for (let k = 0; k < grid.n; k++) { const x = grid.cx(k % grid.nx), y = grid.cy((k / grid.nx) | 0); if (x > 13 && x < 47 && Math.abs(y - 20) < W / 2 - 0.4 && sim.S[k] > 4.3) left++; if (Hc[k] > NEG / 2 && sim.S[k] < Hc[k] - 0.05) gouge++; }
  console.log(`${slot ? 'am Stück   ' : 'Standard   '} ${r.stats.timeMin.toFixed(2)} min, Abheben ${lifts}, senkrecht ${plunges}, Rampe ${ramps} Punkte, Rest in der Nut ${(left * 0.01).toFixed(1)} mm², Überlast ${sim.ap.over.toFixed(1)} mm², Hinweise: ${r.warnings.join(' | ') || '-'}`);
  return { r, lifts, plunges, ramps, left, gouge, over: sim.ap.over, ev: sim.events };
}
const a = await run(false), b = await run(true);
ok(a.lifts > 4 * b.lifts, `Standard sticht in der engen Nut oft ein (${a.lifts}× Abheben, am Stück ${b.lifts}×)`);
ok(b.lifts <= 2 * 3 + 2, `am Stück: höchstens ~2× Abheben je Ebene (${b.lifts})`);
ok(b.ramps > 0 && b.plunges <= 3, `am Stück: Einstieg als Zickzack-Rampe statt senkrecht (${b.ramps} Rampenpunkte, ${b.plunges} senkrecht)`);
ok(!b.r.warnings.some(w => w.startsWith('Senkrechtes Eintauchen')), 'kein Hinweis „senkrechtes Eintauchen“ mehr');
ok(b.left === 0 && a.left === 0, 'Nut in beiden Fällen ganz ausgeräumt');
ok(b.gouge === 0 && a.gouge === 0, 'keine Bauteilverletzung');
ok(b.over <= 2, `am Stück: nie tiefer als eine Zustellung auf einmal (${b.over.toFixed(1)} mm²)`);
ok(!b.ev.some(e => e.type === 'eilgang'), 'kein Eilgang im Material');
ok(b.r.stats.timeMin < a.r.stats.timeMin * 0.8, `deutlich schneller (${b.r.stats.timeMin.toFixed(2)} statt ${a.r.stats.timeMin.toFixed(2)} min)`);

// Runde Nut 3,08 mm breit, 5 mm tief, innen ein Zapfen bis ganz oben (wie die Aufnahme einer Lagernase):
// gekrümmte Vollnut am Stück statt vieler Einstiche; Schaft zu dick für die Tiefe -> Hinweis auf die Schneidenlänge
{
  const ring = (o, r0, r1, z0, z1, n = 128) => {
    for (let k = 0; k < n; k++) {
      const a0 = k / n * Math.PI * 2, a1 = (k + 1) / n * Math.PI * 2, c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      o.push(r0 * c0, r0 * s0, z1, r1 * c0, r1 * s0, z1, r1 * c1, r1 * s1, z1, r0 * c0, r0 * s0, z1, r1 * c1, r1 * s1, z1, r0 * c1, r0 * s1, z1);
      o.push(r0 * c0, r0 * s0, z0, r0 * c1, r0 * s1, z0, r0 * c1, r0 * s1, z1, r0 * c0, r0 * s0, z0, r0 * c1, r0 * s1, z1, r0 * c0, r0 * s0, z1);
    }
  };
  const cyl = (o, r, z0, z1, n = 128) => ring(o, 0.001, r, z0, z1, n);
  const q = []; box(q, -27, -27, 0, 27, 27, 10); cyl(q, 17.45, 0, 20); ring(q, 20.53, 40, 0, 15);
  const posR = new Float32Array(q), st = { type: 'box', xmin: -27, ymin: -27, zmin: 0, xmax: 27, ymax: 27, zmax: 20 };
  const gR = Grid.around(-27, -27, 27, 27, 0.09, 8), rr = rasterizeMesh(posR, gR);
  const cR = { grid: gR, Hc: rr.center, Hk: rr.cons, meshPos: posR, stock: st, modelBox: { xmin: -27, ymin: -27, zmin: 0, xmax: 27, ymax: 27, zmax: 20 }, machine: { rapidFeed: 3000 } };
  const runR = async (D, flute) => {
    const t = Object.assign(defaultTool('flat', D), { fluteLength: flute, shankDiameter: 3.175, stickout: 18 });
    const op = defaultOp('adaptive', t, 'alu'); Object.assign(op, { stepdown: 3, stockRadial: 0.1, stockAxial: 0.1, slotThrough: true, optimalLoad: 0.5 });
    const r = await computeOperation(cR, op, t, initialStock(gR, st));
    const m = r.moves; let pl = 0;
    for (let o = STRIDE; o < m.length; o += STRIDE) { const rad = Math.hypot(m[o + 1], m[o + 2]); if (m[o] === MOVE.PLUNGE && m[o - STRIDE] !== MOVE.PLUNGE && rad > 17.3 && rad < 20.7 && m[o + 3] < 15) pl++; }
    const sim = new StockSim(gR, initialStock(gR, st), toolProfile(t)); sim.run(m, [m[1], m[2], m[3]]);
    let gouge = 0; for (let k = 0; k < gR.n; k++) if (Math.abs(gR.cx(k % gR.nx)) < 26.9 && Math.abs(gR.cy((k / gR.nx) | 0)) < 26.9 && rr.center[k] > NEG / 2 && sim.S[k] < rr.center[k] - 0.05) gouge++;
    console.log(`runde Nut Ø${D}, Schneide ${flute} mm: ${r.stats.timeMin.toFixed(2)} min, ${pl} Einstiche in der Nut, Verletzung ${gouge}, Ereignisse ${sim.events.length}, Hinweise: ${r.warnings.join(' | ') || '-'}`);
    return { r, pl, gouge, ev: sim.events };
  };
  const c = await runR(2.5, 12);
  ok(c.pl <= 20, `runde Nut Ø2,5: der Nut am Stück gefolgt (${c.pl} Einstiche in der Nut)`);
  ok(c.gouge === 0 && !c.ev.some(e => e.type === 'eilgang' || e.type === 'schaft'), 'runde Nut Ø2,5: keine Verletzung, kein Eilgang im Material, Schaft frei');
  const d = await runR(2, 6);
  ok(d.r.warnings.some(w => /Schaft .* stößt/.test(w) && /Schneidenlänge von etwa (9|10|10,5|11) mm/.test(w)), 'Ø2 mit 6 mm Schneide: Hinweis „Schaft stößt an, Schneidenlänge ≈ 10 mm nötig“');
  const e = await runR(2, 11);
  ok(e.pl <= 4 && !e.r.warnings.some(w => /Schaft|bleiben stehen/.test(w)), `Ø2 mit 11 mm Schneide: Nut ohne Einstiche, kein Hinweis auf Rest (Randpixel und ebene Flächen zählen nicht) (${e.pl})`);
}

// Nuten genau so breit wie der Fräser (Ø2 in 2,0-mm-Nuten, Aufmaß seitlich 0,1): Adaptiv passt nicht hinein. Mit „am Stück
// durchfräsen“ auf der genauen Mitte als Vollnut, je Ebene „Zustelltiefe in Nuten“; offene Nut von der Seite, geschlossene
// mit Rampe. Unterkante genau auf dem Nutboden, Aufmaß unten 0,05: Boden trotzdem bis Aufmaß gefräst.
{
  const q = []; box(q, 0, 0, 0, 40, 20, 5);
  box(q, 0, 0, 5, 40, 6, 10); box(q, 0, 8, 5, 40, 12, 10); box(q, 0, 14, 5, 40, 20, 10);   // Nut A y 6–8: offen an beiden Enden
  box(q, 0, 12, 5, 8, 14, 10); box(q, 32, 12, 5, 40, 14, 10);                             // Nut B y 12–14, x 8–32: geschlossen
  const posN = new Float32Array(q), st = { type: 'box', xmin: 0, ymin: 0, zmin: 0, xmax: 40, ymax: 20, zmax: 10 };
  const gN = Grid.around(0, 0, 40, 20, 0.1, 8), rn = rasterizeMesh(posN, gN);
  const cN = { grid: gN, Hc: rn.center, Hk: rn.cons, meshPos: posN, stock: st, modelBox: { xmin: 0, ymin: 0, zmin: 0, xmax: 40, ymax: 20, zmax: 10 }, machine: { rapidFeed: 3000 } };
  const t = Object.assign(defaultTool('flat', 2), { fluteLength: 8, shankDiameter: 3.175, stickout: 20 });
  const runN = async (slot) => {
    const op = defaultOp('adaptive', t, 'alu');
    Object.assign(op, { stepdown: 2, stockRadial: 0.1, stockAxial: 0.05, slotThrough: slot, slotStepdown: 0.5, finish: false, bottomMode: 'stockTop', bottomDepth: 5 });
    const r = await computeOperation(cN, op, t, initialStock(gN, st));
    // Schnitttiefe nur im Nutteil messen (Adaptiv davor schneidet an den offenen Plattenkanten mit 2 mm Zustellung)
    const sim = new StockSim(gN, initialStock(gN, st), toolProfile(Object.assign({}, t, { diameter: 1.98 }))), sF = r.info.slotFrom > 0 ? r.info.slotFrom : r.moves.length / STRIDE;
    sim.run(r.moves.subarray(0, sF * STRIDE), [r.moves[1], r.moves[2], r.moves[3]]);
    sim.enableDepthStats(0.5 * 1.25 + 0.05);
    if (sF < r.moves.length / STRIDE) sim.run(r.moves.subarray(sF * STRIDE), Array.from(r.moves.subarray((sF - 1) * STRIDE + 1, (sF - 1) * STRIDE + 4)));
    let left = 0, gouge = 0;
    for (let k = 0; k < gN.n; k++) {
      const x = gN.cx(k % gN.nx), y = gN.cy((k / gN.nx) | 0), inA = x > 0.5 && x < 39.5 && Math.abs(y - 7) < 0.8, inB = x > 9 && x < 31 && Math.abs(y - 13) < 0.8;
      if ((inA || inB) && sim.S[k] > 5.05 + 0.03) left++;
      if (rn.center[k] > NEG / 2 && sim.S[k] < rn.center[k] - 0.02) gouge++;
    }
    const m = r.moves; let rampA = 0, rampB = 0, zMin = Infinity;
    for (let o = STRIDE; o < m.length; o += STRIDE) { if (m[o] === MOVE.RAMP) { if (Math.abs(m[o + 2] - 7) < 0.5) rampA++; if (Math.abs(m[o + 2] - 13) < 0.5) rampB++; } if (m[o] === MOVE.CUT) zMin = Math.min(zMin, m[o + 3]); }
    console.log(`Nut = Fräser-Ø ${slot ? 'am Stück' : 'Standard'}: ${r.stats.timeMin.toFixed(2)} min, Rest ${left}, Verletzung ${gouge}, Rampe A ${rampA} / B ${rampB}, tiefster Schnitt ${zMin.toFixed(3)}, zu tief ${sim.ap.over.toFixed(2)} mm², Hinweise: ${r.warnings.join(' | ') || '-'}`);
    return { r, left, gouge, rampA, rampB, zMin, over: sim.ap.over };
  };
  const a0 = await runN(false), a1 = await runN(true);
  ok(a0.r.warnings.some(w => /bleiben stehen/.test(w)), 'Nut = Fräser-Ø ohne „am Stück“: Hinweis, dass Material stehen bleibt');
  ok(a1.left === 0 && !a1.r.warnings.some(w => /bleiben stehen/.test(w)), `Nut = Fräser-Ø am Stück: beide Nuten ganz ausgeräumt (${a1.left} Zellen Rest)`);
  ok(a1.gouge === 0, 'Nut = Fräser-Ø: keine Verletzung der Nutwände (geprüft mit Ø1,98)');
  ok(Math.abs(a1.zMin - 5.05) < 0.005, `Nut = Fräser-Ø: Boden auf Unterkante + Aufmaß unten (${a1.zMin.toFixed(3)})`);
  ok(a1.over <= 0.5, `Nut = Fräser-Ø: nie tiefer als die Zustelltiefe in Nuten (${a1.over.toFixed(2)} mm² zu tief)`);
  ok(a1.rampA === 0 && a1.rampB > 0, `Nut = Fräser-Ø: offene Nut von der Seite (Rampe ${a1.rampA}), geschlossene mit Rampe (${a1.rampB})`);
  ok(a1.r.info.slotStepdown === 0.5 && a1.r.info.slotLen > 10 * (39 + 22), `Nut = Fräser-Ø: 10 Ebenen je 0,5 mm (${Math.round(a1.r.info.slotLen)} mm Nutweg)`);
}
process.exit(fails ? 1 : 0);
