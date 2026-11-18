// Kontur ab Kante: angeklickte Oberkanten (Bohrung, Linie, Bogen) – je Kante von ihrer Höhe so tief wie eingestellt;
// nur neben der gewählten Kante, an Ecken zusammenstoßende Kanten laufen in einem Zug um die Ecke.
import { Grid, rasterizeMesh } from '../src/core/grid.js';
import { defaultTool } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock } from '../src/core/stocksim.js';
import { holePlate } from '../src/core/testparts.js';
import { meshBounds } from '../src/core/importers.js';
import { contourEdges, edgeDistXY } from '../src/core/edges.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const pos = holePlate();                       // Platte 60 × 40 (z 0..10), Bohrungen Ø5 (12,10)/(12,30), Sackloch Ø6,8 (30,20), Zapfen Ø8 bis z 18 (48,20)
const stock = { type: 'box', xmin: -5, ymin: -5, zmin: 0, xmax: 65, ymax: 45, zmax: 18 };
const grid = Grid.around(stock.xmin, stock.ymin, stock.xmax, stock.ymax, 0.1, 12);
const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
const ctx = { grid, Hc, Hk, meshPos: pos, stock, modelBox: meshBounds(pos) };
const S0 = initialStock(grid, stock);
const T = Object.assign(defaultTool('flat', 3), { number: 1, fluteLength: 12, shankDiameter: 3, stickout: 25 });

const E = contourEdges(pos);
const kinds = E.map(e => e.kind).sort().join(',');
ok(E.length === 8 && kinds === 'circle,circle,circle,circle,line,line,line,line', `Kanten der Platte: 4 Linien außen, 3 Bohrungen, Zapfen (${kinds})`);
const circ = (cx, cy) => E.find(e => e.kind === 'circle' && Math.hypot(e.cx - cx, e.cy - cy) < 0.01);
const line = (x0, y0, x1, y1) => E.find(e => e.kind === 'line' && [[x0, y0, x1, y1], [x1, y1, x0, y0]].some(([a, b, c, d]) => Math.hypot(e.Q[0] - a, e.Q[1] - b) < 0.01 && Math.hypot(e.Q[e.Q.length - 3] - c, e.Q[e.Q.length - 2] - d) < 0.01));
ok(circ(48, 20)?.zTop === 18 && Math.abs(circ(48, 20).r - 4) < 0.01 && Math.abs(circ(12, 10).r - 2.5) < 0.01, 'Zapfen r 4 auf z 18, Bohrung r 2,5');
ok(!circ(48, 20).hole && circ(12, 10).hole && circ(30, 20).hole, 'Zapfen ist keine Bohrung, die Bohrungen schon');
ok(edgeDistXY(70, 0, line(0, 0, 60, 0).Q, false) === Infinity && Math.abs(edgeDistXY(30, -2, line(0, 0, 60, 0).Q, false) - 2) < 1e-9, 'Abstand zur Linie: nicht über das Ende hinaus');

async function run(sel, tweak = {}) {
  const op = Object.assign(defaultOp('profile', T), { contourFrom: 'edges', stepdown: 2, edgeDepth: 3 }, tweak);
  op.edgeChains = sel.map(([e, depth]) => ({ Q: e.Q, closed: e.closed, depth }));
  const r = await computeOperation(ctx, op, T, S0.slice());
  const cuts = [];
  for (let o = 0; o < r.moves.length; o += STRIDE) if (r.moves[o] === MOVE.CUT || r.moves[o] === MOVE.RAMP) cuts.push([r.moves[o + 1], r.moves[o + 2], r.moves[o + 3], r.moves[o]]);
  const flat = cuts.filter(c => c[3] === MOVE.CUT);
  const zs = [...new Set(flat.map(c => Math.round(c[2] * 100) / 100))].sort((a, b) => b - a);
  return { r, cuts, flat, zs };
}
{
  // Zapfen 3 mm ab seiner Oberkante (z 18): Ebenen 16 und 15, Fräsermitte auf r 4 + 1,5
  const { r, flat, zs, cuts } = await run([[circ(48, 20), null]]);
  ok(JSON.stringify(zs) === '[16,15]', `Zapfen: Ebenen ab Kante (${zs})`);
  const dr = flat.map(c => Math.hypot(c[0] - 48, c[1] - 20) - 5.5);
  ok(flat.length > 20 && Math.max(...dr.map(Math.abs)) < 0.05, `Zapfen: Bahn rund um den Zapfen (Abweichung ${Math.max(...dr.map(Math.abs)).toFixed(3)} mm)`);
  ok(cuts.every(c => Math.hypot(c[0] - 48, c[1] - 20) < 8), 'Zapfen: sonst nichts gefräst (keine Bohrung, kein Außenrand)');
  ok(!r.warnings.some(w => /ohne Bahn|keine Kante/.test(w)), 'keine Hinweise zur Kante: ' + (r.warnings.join(' | ') || '-'));
}
{
  // Bohrung Ø5 (12,10) 4 mm tief und Zapfen 3 mm: je Kante eigene Tiefe
  const { flat, zs } = await run([[circ(12, 10), 4], [circ(48, 20), null]]);
  ok(JSON.stringify(zs) === '[16,15,8,6]', `Bohrung 4 mm + Zapfen 3 mm: Ebenen ${zs}`);
  const inHole = flat.filter(c => Math.hypot(c[0] - 12, c[1] - 10) < 2.5);
  ok(inHole.length > 10 && inHole.every(c => c[2] >= 6 - 1e-6 && Math.abs(Math.hypot(c[0] - 12, c[1] - 10) - 1) < 0.05), `Bohrung: Fräsermitte auf r 1, bis z 6 (${inHole.length} Punkte)`);
  ok(!flat.some(c => Math.hypot(c[0] - 12, c[1] - 30) < 4), 'andere Bohrung bleibt unberührt');
}
{
  // eine gerade Außenkante (y = 0): Bahn nur neben dieser Kante, nicht um die Ecken
  const { flat, zs, r } = await run([[line(0, 0, 60, 0), 2]]);
  ok(JSON.stringify(zs) === '[8]', `Linie 2 mm: Ebene ${zs}`);
  ok(flat.length > 5 && flat.every(c => Math.abs(c[1] + 1.5) < 0.05 && c[0] > -0.1 && c[0] < 60.1), `Linie: nur entlang der Kante, Fräsermitte R daneben (x ${Math.min(...flat.map(c => c[0])).toFixed(2)}…${Math.max(...flat.map(c => c[0])).toFixed(2)})`);
  ok(!r.warnings.some(w => /ohne Bahn/.test(w)), 'Linie: kein Hinweis');
}
{
  // zwei Kanten, die an der Ecke (60, 0) zusammenstoßen: ein Zug um die Ecke
  const { flat, r } = await run([[line(0, 0, 60, 0), 2], [line(60, 0, 60, 40), 2]]);
  const corner = flat.filter(c => c[0] > 60.2 && c[1] < -0.2);
  ok(corner.length >= 2 && corner.every(c => Math.abs(Math.hypot(c[0] - 60, c[1]) - 1.5) < 0.06), `Ecke: Bahn läuft im Bogen um die Ecke (${corner.length} Punkte)`);
  const yMax = Math.max(...flat.filter(c => c[0] > 61).map(c => c[1]));
  ok(yMax > 39.5 && yMax < 40.05, `zweite Kante bis zu ihrem Ende, nicht um die nächste Ecke (y bis ${yMax.toFixed(2)})`);
  const xMin = Math.min(...flat.map(c => c[0]));
  ok(xMin > -0.05 && xMin < 0.05, `erste Kante ab ihrem Anfang (x ab ${xMin.toFixed(2)})`);
}
{
  // ein Bereich aus früherer Wahl (orange Form weit weg) schränkt die Kanten nicht ein
  const op = Object.assign(defaultOp('profile', T), { contourFrom: 'edges', stepdown: 2, edgeDepth: 3 });
  op.boundary = { shapes: [{ type: 'rect', mode: 'include', x0: 0, y0: 0, x1: 5, y1: 5 }], faces: [], facesEx: [], containment: 'center', offset: 0 };
  op.edgeChains = [{ Q: circ(48, 20).Q, closed: true, depth: null }];
  const r = await computeOperation(ctx, op, T, S0.slice());
  let n = 0; for (let o = 0; o < r.moves.length; o += STRIDE) if (r.moves[o] === MOVE.CUT) n++;
  ok(n > 20, `Bereich (Form/Fläche) gilt ab Kante nicht: Bahn am Zapfen (${n} Punkte)`);
}
{
  const { r, flat } = await run([]);
  ok(!flat.length && r.warnings.some(w => /keine Kante gewählt/.test(w)), 'ohne Kante: keine Bahn, Hinweis');
  const { r: r2 } = await run([[line(0, 0, 60, 0), 2]], { side: 'inner' });
  ok(r2.warnings.every(w => !/ohne Bahn/.test(w)), '„Welche Wände“ gilt nicht ab Kante');
}
{
  // ohne Schichten, mit Schlichtrunde je Endtiefe
  const { zs } = await run([[circ(48, 20), 3]], { multiDepth: false });
  ok(JSON.stringify(zs) === '[15]', `nicht in Schichten: nur Endtiefe (${zs})`);
  const { r } = await run([[circ(48, 20), 3], [circ(12, 10), 4]], { finishPass: true, finishAllow: 0.2 });
  let fin = 0; for (let o = 0; o < r.moves.length; o += STRIDE) if (r.moves[o] === MOVE.CUT && Math.abs(Math.hypot(r.moves[o + 1] - 48, r.moves[o + 2] - 20) - 5.5) < 0.03 && Math.abs(r.moves[o + 3] - 15) < 1e-6) fin++;
  ok(fin > 10, `Schlichtrunde auf Endtiefe der Kante (${fin} Punkte auf Fertigmaß)`);
}
{
  // Rohteil ignorieren: zwei Bohrungen (Kante z 10) im Rohteil bis z 18 – Rampen ab der Kante statt ab z 18,
  // Sicherheitshöhe 10 + 5 zwischen den Bohrungen, Anfang und Ende auf der normalen Höhe (18 + 5)
  const sel = [[circ(12, 10), 2], [circ(12, 30), 2]];
  const zs = (r, types) => { const z = []; for (let o = 0; o < r.moves.length; o += STRIDE) if (types.includes(r.moves[o])) z.push(r.moves[o + 3]); return z; };
  const { r: r0 } = await run(sel);
  const { r: r1 } = await run(sel, { ignoreStock: true, retractMode: 'full' });
  const { r: r1m } = await run(sel, { ignoreStock: true });
  const midM = Math.max(...zs(r1m, [MOVE.RAPID]).slice(1, -1));
  ok(midM < 12, `„nur so hoch wie nötig“: dazwischen knapp über dem Teil (${midM.toFixed(2)})`);
  const cut0 = Math.max(...zs(r0, [MOVE.CUT, MOVE.RAMP])), cut1 = Math.max(...zs(r1, [MOVE.CUT, MOVE.RAMP]));
  ok(cut0 > 17 && cut1 <= 10 + 1e-6, `Rampe ab Rohteil oben (${cut0.toFixed(2)}) bzw. ab der Kante (${cut1.toFixed(2)})`);
  const rp = zs(r1, [MOVE.RAPID]), mid = rp.slice(1, -1);
  ok(Math.abs(rp[0] - 23) < 1e-6 && Math.abs(rp[rp.length - 1] - 23) < 1e-6, `Anfang/Ende auf normaler Sicherheitshöhe (${rp[0]}, ${rp[rp.length - 1]})`);
  ok(mid.length && Math.max(...mid) <= 15 + 1e-6 && mid.some(z => Math.abs(z - 15) < 1e-6), `„immer auf Sicherheitshöhe“: dazwischen ab Kante ${Math.max(...mid).toFixed(2)} (= 10 + 5)`);
  ok(Math.max(...zs(r0, [MOVE.RAPID]).slice(1, -1)) >= 19, 'ohne Haken: dazwischen über dem Rohteil');
  // Bohrung und Zapfen: Weg dazwischen hebt über den Zapfen, auch wenn die Sicherheitshöhe ab Kante niedriger wäre
  const { r: r2 } = await run([[circ(12, 10), 2], [circ(48, 20), 2]], { ignoreStock: true });
  // jede Eilgangstrecke abtasten: Fräser (r 1,5) über dem Zapfen (r 4) nie unter z 18
  let bad = 0; const M = r2.moves;
  for (let o = STRIDE; o < M.length; o += STRIDE) if (M[o] === MOVE.RAPID) for (let t = 0; t <= 1; t += 0.02) {
    const x = M[o - STRIDE + 1] + (M[o + 1] - M[o - STRIDE + 1]) * t, y = M[o - STRIDE + 2] + (M[o + 2] - M[o - STRIDE + 2]) * t, z = M[o - STRIDE + 3] + (M[o + 3] - M[o - STRIDE + 3]) * t;
    if (Math.hypot(x - 48, y - 20) < 5.4 && z < 18) bad++;
  }
  ok(bad === 0, 'über dem Zapfen nie tiefer als seine Oberkante');
}
console.log(fails ? `${fails} FEHLER` : 'Kontur ab Kante: bestanden.');
process.exit(fails ? 1 : 0);
