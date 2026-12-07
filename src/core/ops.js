// Bearbeitungsoperationen: Adaptives Ausräumen (auch Restmaterial), Planen,
// Parallel-Schlichten, Wasserlinie (Z-Ebenen-Schlichten).

import { Grid, NEG, edt, diskMax, sampleBilinear, fillClosedHoles } from './grid.js';
const WL_CHUNK = 3;   // Ebenen je Teilaufgabe der Wasserlinie
import { toolProfile, suggestCutting, profOffset, flatProf } from './tools.js';
import { computeCL } from './clmap.js';
import { centerMask, sideRule, filterRule, filterSides, sideBan } from './region.js';
import { adaptiveClear, MinHeap } from './adaptive.js';
import { isoContours, isoContoursMulti } from './contour.js';
import { PathBuilder, MOVE, STRIDE, simplify, pathStats, arcPath } from './toolpath.js';
import { StockSim, limitLoad3 } from './stocksim.js';
import { opDrill, opThread, opProfile, opPocket, opBore } from './ops2.js';
import { finishPass, meshHits, exactContour, MeshQuery } from './finish.js';
import { opChamfer, coneOf } from './chamfer.js';
import { opFace } from './face.js';
import { opEngrave, opLaser } from './engrave.js';

export const OP_TYPES = {
  adaptive:  { name: 'Adaptives Ausräumen', short: 'Adaptiv' },
  rest:      { name: 'Restmaterial (Ecken nacharbeiten)', short: 'Rest' },
  face:      { name: 'Planen', short: 'Planen' },
  parallel:  { name: 'Parallel-Schlichten', short: 'Parallel' },
  waterline: { name: 'Wasserlinie (Z-Ebenen-Schlichten)', short: 'Wasserlinie' },
  pencil:    { name: 'Ecken nachfahren (Pencil)', short: 'Ecken' },
  engrave:   { name: 'Gravieren (Linien, Text, V-Carve)', short: 'Gravieren' },
  laser:     { name: 'Laser (Linien, Text, Füllen)', short: 'Laser' },
  pocket:    { name: '3D-Tasche (konturparallel)', short: 'Tasche' },
  profile:   { name: 'Kontur (2D-Profil)', short: 'Kontur' },
  drill:     { name: 'Bohren', short: 'Bohren' },
  bore:      { name: 'Bohrung fräsen (Helix)', short: 'Helix' },
  thread:    { name: 'Gewindefräsen', short: 'Gewinde' },
  chamfer:   { name: 'Fase (Kanten brechen)', short: 'Fase' },
  // 4-Achs (Drehachse A, rotjob.js)
  rotRough:  { name: '4-Achs Schruppen (3+1)', short: 'Schruppen 3+1', rot: true },
  rotAdaptive: { name: '4-Achs Adaptiv (abgewickelt)', short: 'Adaptiv 4-Achs', rot: true },
  rotRoughSim: { name: '4-Achs Schruppen simultan', short: 'Schruppen simultan', rot: true },
  rotRadial: { name: '4-Achs Umfang (Spirale)', short: 'Umfang', rot: true },
  rotFlank:  { name: '4-Achs Flanken', short: 'Flanken', rot: true },
  rotThread: { name: '4-Achs Gewinde', short: 'Gewinde 4-Achs', rot: true },
  rotDrill:  { name: '4-Achs Bohren', short: 'Bohren 4-Achs', rot: true },
  rotBore:   { name: '4-Achs Helix (Bohrung fräsen)', short: 'Helix 4-Achs', rot: true },
  rotPart:   { name: 'Abstechen', short: 'Abstechen', rot: true },
};

export function defaultOp(type, tool, materialKey = 'alu') {
  const c = tool ? suggestCutting(tool, materialKey) : { rpm: 10000, feed: 600, plunge: 200, ramp: 400, optimalLoad: 0.6, stepdown: 3, rampAngle: 2, finishStepover: 0.3 };
  const D = tool ? tool.diameter : 6;
  const base = {
    type, name: OP_TYPES[type].name, toolId: tool ? tool.id : null, enabled: true,
    rpm: c.rpm, feed: c.feed, plunge: c.plunge, rampFeed: c.ramp, linkFeed: linkFeedFor(c.feed), coolant: 'off',
    stockRadial: 0, stockAxial: 0,
    topMode: 'stock', top: 0, bottomMode: 'model', bottom: 0, ignoreHoles: false, holeDia: 10,
    retract: 5, clearance: 1, retractMode: 'minimal', liftLimit: false, liftMax: 10,
    tolerance: 0.01,
    boundary: { shapes: [], faces: [], containment: 'inside', offset: 0 },
    restFromPrevious: false,
  };
  if (type === 'adaptive' || type === 'rest') {
    Object.assign(base, {
      optimalLoad: c.optimalLoad, stepdown: c.stepdown, flatDetect: true,
      stockRadial: 0.3, stockAxial: 0.2, climb: true,
      helixDiameter: round(D * 0.9), helixMinDiameter: round(D * 0.2), rampAngle: c.rampAngle, allowPlunge: true, slotThrough: false, slotStepdown: slotStepDefault(D),
      maxStayDown: Math.max(20, D * 10), minThickness: 0.0,
      boundary: { shapes: [], faces: [], containment: 'outside', offset: 0 },
    }, finishDefaults(c, tool, D));
    if (type === 'rest') {
      // gleiches Aufmaß wie beim Schruppen -> nur echte Reste (Ecken, Stufen) werden bearbeitet
      base.restFromPrevious = true; base.minThickness = 0.1;
      // Stufen an Schrägen (axial), die der größere Fräser stehen ließ: feine Zwischenebenen
      base.fineStepdown = round(Math.max(0.2, Math.min(1, base.stepdown / 4)));
      base.stockRadial = 0.3; base.stockAxial = 0.2; base.flatDetect = true;
    }
  }
  if (type === 'face') Object.assign(base, { stepover: round(D * 0.7), stepdown: 1, depth: 0.5, angle: 0, overhang: 0.5, facePattern: 'zigzag', climb: true, finalStep: 0, topMode: 'stock', boundary: { shapes: [], faces: [], containment: 'outside', offset: 0 } });
  if (type === 'parallel') Object.assign(base, { stepover: c.finishStepover, scallopHeight: 0, angle: 45, zigzag: true, parPattern: 'raster', crossSlope: 30, cutOrder: 'region', centerMode: 'auto', centerX: 0, centerY: 0, radialInner: 0, minSlope: 0, maxSlope: 90, onlyModel: true, restOnly: false, restThreshold: 0.05, bottomMode: 'model', boundary: { shapes: [], faces: [], containment: 'center', offset: 0 } });
  if (type === 'pocket') Object.assign(base, finishDefaults(c, tool, D), { stepover: round(D * 0.4), stepdown: c.stepdown, stockRadial: 0.3, stockAxial: 0.2, flatDetect: true, rampAngle: Math.max(2, c.rampAngle), climb: true, pocketPattern: 'offset', angle: 0, boundary: { shapes: [], faces: [], containment: 'outside', offset: 0 } });
  if (type === 'profile') Object.assign(base, { restFromPrevious: true, side: 'outer', stepdown: Math.min(c.stepdown, round(D)), multiDepth: true, cutThrough: false, throughDepth: 0.3, entry: 'ramp', rampAngle: 3, leadRadius: round(Math.min(D / 2, 2)), overlap: 1, tabs: false, tabCount: 4, tabWidth: 4, tabHeight: 1, passes: 1, passStepover: round(D * 0.25), climb: true, cutOrder: 'level', finishPass: false, finishAllow: 0.2, springPass: false, edgeDepth: 2, edgeSel: [], ignoreStock: false, boundary: { shapes: [], faces: [], containment: 'center', offset: 0 } });
  if (type === 'drill') Object.assign(base, { restFromPrevious: true, feed: c.plunge, cycle: 'peck', peck: round(Math.max(0.5, D)), dwell: 0, depthMode: 'hole', depth: 5, breakthrough: 0.5, tipComp: false, clearance: 2, holes: [], spotMode: 'ratio', spotRatio: 70, spotDia: 1, spotDepth: 0.5 });
  if (type === 'bore') Object.assign(base, { restFromPrevious: true, helixPitch: round(Math.max(0.1, Math.min(1, D * 0.15))), stepover: round(D * 0.4), finishPass: true, roughStock: 0.1, finishPitch: 0, finishStock: 0, climb: true, depthMode: 'hole', depth: 5, breakthrough: 0.3, holes: [] });
  if (type === 'thread') Object.assign(base, { restFromPrevious: true, feed: Math.round(c.feed * 0.5 / 10) * 10, threadPreset: '6', threadDiameter: 6, pitch: 1, hand: 'right', climb: true, passes: 1, springPass: false, diaAdjust: 0, lengthMode: 'hole', length: 8, topOffset: 0, clearance: 2, holes: [] });
  if (type === 'chamfer') {
    // Winkel vom Fasenfräser (Kegel-Halbwinkel), sonst 45°; Bogen höchstens so groß wie der Fräserradius
    const cone = coneOf(tool);
    Object.assign(base, { restFromPrevious: true, chamferDepth: 0.5, chamferAngle: cone ? cone.half : 45, angleFromTool: true, tipOffset: 0.2, scallop: 0.02, depthPasses: 1,
      edgeMode: 'auto', edgePick: [], edgeSkip: [], assumeMachined: false, edgeKind: 'all', minEdgeAngle: 30, outerEdges: true, innerEdges: true, wallGap: 0.2, minLength: 1, entry: 'arc', leadRadius: round(Math.max(0.3, Math.min(1, D / 4))), overlap: 1, climb: true,
      boundary: { shapes: [], faces: [], containment: 'center', offset: 0 } });
  }
  if (type === 'waterline') Object.assign(base, { stepdown: round(Math.max(0.1, D * 0.1)), minSlope: 30, climb: true, cutOrder: 'region', shallowFill: false, shallowStepover: round(Math.max(0.05, D * 0.1)), shallowAngle: 45, restOnly: false, restThreshold: 0.05, boundary: { shapes: [], faces: [], containment: 'center', offset: 0 } });
  if (type === 'pencil') Object.assign(base, { pencilAngle: 30, pencilMinLen: 1, restOnly: false, restThreshold: 0.05, boundary: { shapes: [], faces: [], containment: 'center', offset: 0 } });
  // Zeichnung bzw. Text, Lage auf dem Rohteil (Mitte X/Y vom Rohteil-Mittelpunkt bzw. Lage der Zeichnung), Drehung, Maßstab
  const sketchDef = { source: 'text', text: 'Frezari', font: 'sans-serif', bold: false, textHeight: 8, posX: 0, posY: 0, rotate: 0, scale: 100, follow: true, boundary: { shapes: [], faces: [], containment: 'center', offset: 0 } };
  if (type === 'engrave') {
    const cone = coneOf(tool);
    Object.assign(base, sketchDef, { engraveMode: cone ? 'vcarve' : 'line', depth: 0.3, stepdown: 0.3, vMaxDepth: 0, stepover: round(Math.max(0.05, D * 0.4)), resolution: 0.05, feed: Math.round(Math.min(c.feed, 800) / 10) * 10, plunge: Math.round(Math.min(c.plunge, 150) / 10) * 10 });
  }
  if (type === 'laser') Object.assign(base, sketchDef, { laserMode: 'line', power: 50, passes: 1, hatch: 0.1, hatchAngle: 0, laserZ: 0, feed: 1000, plunge: 1000, rpm: 0, coolant: 'air', retract: 3 });
  if (['adaptive', 'rest', 'pocket'].includes(type)) base.rough = true;
  if (LOAD_TYPES.has(type)) base.loadLimit = true;
  return base;
}
function round(v) { return Math.round(v * 100) / 100; }
// Schlichtgang am Ende einer Schrupp-Operation (Adaptiv, Tasche). Eigener Fräser möglich (cb.finishTool): Dann endet
// das Schruppen auf Sicherheitshöhe, ab finishFrom gehört die Bahn zum Schlichtfräser (Werkzeugwechsel im G-Code).
// Gleicher Fräser mit anderer Drehzahl: Drehzahlwechsel (MOVE.SPINDLE) ohne Stopp.
export async function runFinish(ctx, op, tool, prof, hts, S, pb, mv, sim, cb, warnings, Sin = null) {
  const extraFloor = ctx.extraFloor || null;
  // Rest in Inseln (opRestIslands): Rest-Zone vom Rohteil vor der ganzen Operation
  const restSin = ctx.restSin || Sin;
  ctx = finishCtx(ctx, op);
  if (Sin) ctx = unfillRoughed(ctx, Sin, S, op, warnings);
  const g = ctx.grid;
  const ft = op.finishToolId && cb.finishTool && cb.finishTool.id === op.finishToolId ? cb.finishTool : tool;
  const newTool = ft.id !== tool.id;
  const fprof = newTool ? toolProfile(ft) : prof;
  // Aufmaß darf negativ sein (Maß korrigieren): seitlich höchstens bis 90 % des Fräserradius
  let frad = Math.max(-0.5, -0.9 * fprof.R, +op.finishStockRadial || 0);
  const fax = Math.max(-0.5, +op.finishStockAxial || 0);
  // nur Böden (Wände aus): Die Bodenbahnen bleiben an der Wand, wie sie jetzt ist (Rohmaterial seitlich) – mit negativem
  // Seitenaufmaß schnitten sie sonst die ganze Schneidenlänge hoch in die Wand (Schaft reibt, Rampen von der Wandoberkante)
  // (im Raster mindestens anderthalb Zellen wie in roughedStockFor, dazu eine halbe Zelle Rasterrand)
  // Einstellung „Abstand Boden zur Wand“ (finishFloorGap): so weit bleiben die Bodenbahnen vom Modell weg (0 = bis an die
  // Wand, dann wird das Wandaufmaß unten mitgenommen); ältere Projekte ohne den Wert wie bisher
  if (op.finishWalls === false) {
    const sr = Math.max(0, +op.stockRadial || 0), gap = op.finishFloorGap;
    if (gap !== undefined && gap !== null && gap !== '' && isFinite(+gap)) frad = Math.max(-0.5, -0.9 * fprof.R, +gap);
    else frad = Math.max(frad, sr > 0 ? Math.max(sr, 1.5 * g.h) + 0.5 * g.h : 0);
  }
  const rpm = +op.finishRpm > 0 ? +op.finishRpm : +op.rpm;
  if (op.finishToolId && op.finishToolId !== tool.id && !newTool) warnings.push('Schlichten: Der gewählte Schlichtfräser fehlt in der Bibliothek – es wird mit dem Schruppfräser geschlichtet.');
  if (newTool || rpm !== +op.rpm) mv.retract();
  if (!newTool && rpm !== +op.rpm && pb.hasPos) pb.push(MOVE.SPINDLE, pb.x, pb.y, pb.z, rpm);
  const startN = pb.n;
  // eigene Werte fürs Schlichten: Eintauch-/Rampenvorschub, Gleichlauf
  const fop = Object.assign({}, op, { plunge: +op.finishPlunge || op.plunge, rampFeed: +op.finishRampFeed || op.rampFeed, climb: op.finishClimb !== undefined ? op.finishClimb : op.climb });
  let CLc = cachedCL(ctx, 'c', ft, fprof, frad, fax);
  // zusätzliche Untergrenze je Zelle (4-Achs 3+1: Spannmutter über dem Material, Futter) – wie beim Schruppen. Ohne das
  // fuhr die Schlichtrunde die Mutter bis 2 mm ins Material (Kolben, Ausspannlänge 7, 14.11.2026).
  if (extraFloor) { CLc = CLc.slice(); for (let k = 0; k < CLc.length; k++) if (extraFloor[k] > CLc[k]) CLc[k] = extraFloor[k]; }
  const flift = new LiftMap(g, CLc, fprof.R); flift.setStock(S);
  // Negatives Aufmaß (Maß korrigieren): der Streifen bis ins Bauteil wird noch abgetragen – fürs Einfahren im Eilgang ist
  // er Material. Bauteilhöhe dafür seitlich um das Aufmaß verkleinert (Kreis-Minimum) und um das Höhen-Aufmaß gesenkt.
  let Hpart = ctx.Hc;
  if (frad < 0 || fax < 0) {
    const neg = new Float32Array(g.n); for (let k = 0; k < g.n; k++) neg[k] = -ctx.Hc[k];
    const e = diskMax(neg, g.nx, g.ny, Math.max(0, -frad) / g.h + 0.5), dz = Math.min(0, fax);
    Hpart = new Float32Array(g.n); for (let k = 0; k < g.n; k++) Hpart[k] = -e[k] + dz;
  }
  const fmv = new Mover(pb, fop, hts, flift, S, g, fprof.R, Hpart);
  const fsim = newTool ? new StockSim(g, S, fprof) : sim;
  const cmask = centerMask(op.boundary, g, ctx.meshPos, fprof.R);
  // Rest (vom bearbeiteten Rohteil): Zellen, auf denen vor der Operation echter Rest stand – mehr als Aufmaß + „Rest
  // ignorieren unter“ über dem Modell (wie restMin beim Schruppen). Nur dort schlichten (finishPass: restZone).
  let restZone = null;
  if (op.restFromPrevious && restSin && !ctx.CL) {
    const restMin = Math.max(0.02, Math.max(0, +op.stockAxial || 0) + Math.max(0, +op.minThickness || 0));
    const Hc = ctx.Hc, Hk = ctx.Hk;
    // nur erreichbarer Rest: tiefste Spitze des Schlichtfräsers über der Zelle (Minimum der Fräsermitten-Höhen im Radius,
    // für Kugel/Radius eher zu tief – dann wird lieber geschlichtet). Rest in Spalten, in die der Fräser nicht passt,
    // hielt sonst ganze Ringe oben auf den Nachbarflächen am Leben (dort lag nur das dünne Aufmaß).
    const neg = new Float32Array(g.n); for (let k = 0; k < g.n; k++) neg[k] = -CLc[k];
    const reach = diskMax(neg, g.nx, g.ny, fprof.R / g.h + 0.5);
    restZone = new Uint8Array(g.n);
    for (let k = 0; k < g.n; k++) if (restSin[k] > Math.max(Hc[k], Hk ? Hk[k] : Hc[k], -reach[k]) + restMin) restZone[k] = 1;
  }
  const r = await finishPass({ ctx, op: fop, prof: fprof, tool: ft, hts, S, pb, mv: fmv, sim: fsim, cornerR: cornerOf(ft), simPos: pb.hasPos ? pb.pos : null, cmask, CLc, cb, warnings, frad, fax, restZone });
  fmv.retract();
  if (fsim !== sim) for (const e of fsim.events) sim.events.push(e);
  return Object.assign(r, { startN, newTool, CLc, fprof, frad, fax, ft });
}
// Nach dem Schlichten: Stellen, an denen diese Operation Material abgetragen hat, aber mehr als 0,3 mm über dem Modell
// stehen bleibt, weil der Fräser dort grundsätzlich nicht hinkommt (an keiner Lage der Fräsermitte tief genug – etwa wo
// ein schräger Boden an eine steile Wand stößt oder eine Rundung enger ist als der Fräser). Stellen, die nur außerhalb
// des Bereichs lägen oder noch nicht bearbeitet sind, zählen nicht.
function unreachableRest(ctx, Sin, S, fin, hts, op) {
  const g = ctx.grid, h = g.h, nx = g.nx, ny = g.ny, Hc = ctx.Hc, { CLc, fprof, frad, fax } = fin;
  // Tiefengrenze je Seite (Reiter „Bereich“): darunter bleibt das Material gewollt stehen (Seite auf Höhe der Grenze)
  let F = null;
  const side = sideRule(op.boundary, ctx.stock.zmax);
  for (const [z, sd] of [[side.zIn, 'inner'], [side.zOut, 'outer']]) {
    if (!(z > -Infinity)) continue;
    const A = new Uint8Array(g.n).fill(1); filterSides(A, Hc, g, z, sd === 'inner', sd === 'outer');
    if (!F) F = new Float32Array(g.n).fill(NEG);
    for (let k = 0; k < g.n; k++) if (A[k] && z > F[k]) F[k] = z;
  }
  const R = fprof.R, rd = Math.max(1, Math.ceil((Math.max(0, frad) + h) / h)), LIM = 0.3;
  const s = Math.max(1, Math.round(0.2 / h)), rc = Math.ceil(R / h / s) * s;   // auf etwa 0,2 mm geprüft (Rechenzeit)
  const disk = []; for (let dj = -rc; dj <= rc; dj += s) for (let di = -rc; di <= rc; di += s) { const d = Math.hypot(di, dj) * h; if (d <= R) disk.push(dj * nx + di, di, dj, fprof.p(d)); }
  const bad = new Uint8Array(nx * ny), th = new Float32Array(nx * ny);
  let cand = 0;
  for (let j = rd; j < ny - rd; j += s) for (let i = rd; i < nx - rd; i += s) {
    const k = j * nx + i;
    if (!(Sin[k] - S[k] > 0.05) || Hc[k] >= hts.top) continue;
    // Soll: Modell (+ seitliches Aufmaß als Nachbarschaft) + Bodenaufmaß, nicht unter die Endtiefe
    let m = Hc[k]; if (S[k] <= m + LIM) continue;
    for (let dj = -rd; dj <= rd; dj++) for (let di = -rd; di <= rd; di++) { const v = Hc[k + dj * nx + di]; if (v > m) m = v; }
    const want = Math.max(m + Math.max(0, fax), hts.bottom, F ? F[k] : NEG);
    if (S[k] <= want + LIM) continue;
    if (++cand > 200000) break;
    // tiefste Höhe, auf die irgendeine Fräserlage diese Stelle bringt
    let best = Infinity;
    for (let q = 0; q < disk.length && best > want + LIM; q += 4) {
      const ii = i + disk[q + 1], jj = j + disk[q + 2]; if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue;
      const z = CLc[k + disk[q]] + disk[q + 3]; if (z < best) best = z;
    }
    if (best > want + LIM) { bad[k] = 1; th[k] = Math.min(S[k], best) - want; }
  }
  // zusammenhängende Stellen
  const lab = new Int32Array(nx * ny), st = [], parts = [];
  for (let k = 0; k < bad.length; k++) {
    if (!bad[k] || lab[k]) continue;
    let n = 0, sx = 0, sy = 0, mx = 0; lab[k] = parts.length + 1; st.push(k);
    while (st.length) {
      const c = st.pop(), i = c % nx, j = (c / nx) | 0; n++; sx += i; sy += j; if (th[c] > mx) mx = th[c];
      for (const q of [c - s, c + s, c - s * nx, c + s * nx]) if (q >= 0 && q < bad.length && bad[q] && !lab[q] && Math.abs((q % nx) - i) <= s) { lab[q] = lab[k]; st.push(q); }
    }
    parts.push({ a: n * s * s * h * h, x: g.x0 + (sx / n + 0.5) * h, y: g.y0 + (sy / n + 0.5) * h, mx });
  }
  const big = parts.filter(p => p.a >= 0.5).sort((a, b) => b.a - a.a);
  const area = big.reduce((t, p) => t + p.a, 0);
  if (area < 2) return null;
  const where = big.slice(0, 3).map(p => `X ${fmtN(p.x)} Y ${fmtN(p.y)}`).join('; ');
  return `Restmaterial bleibt stehen (etwa ${Math.round(area)} mm², bis ${fmtN(Math.max(...big.map(p => p.mx)))} mm dick, bei ${where}): Der Fräser Ø${fmtN(2 * R)} kommt dort grundsätzlich nicht hin – etwa wo ein schräger Boden an eine steile Wand stößt oder eine Rundung enger ist als der Fräser. Mit kleinerem Fräser (Restmaterial) oder einem Kugelfräser („Parallel“, Bereich auf die Stelle begrenzen) nacharbeiten.`;
}
// Nur Schlichten (Schalter „Schruppen“ aus): kein Ausräumen. Der Schlichtgang startet vom Rohteil, wie es die
// vorherigen Operationen hinterlassen haben (Sin), mit eigenem Fräser/Drehzahl aus dem Reiter „Schlichten“.
export async function finishOnly(ctx, op, tool, Sin, cb) {
  const ctx0 = ctx, restSin = ctx.restSin || Sin;   // runFinish liest Insel und Rest-Rohteil aus ctx0 (opRestIslands)
  ctx = finishCtx(ctx, op);
  const g = ctx.grid, prof = toolProfile(tool), warnings = [], S = Sin.slice(), hts = heights(ctx, op);
  const pb = new PathBuilder();
  const lift = new LiftMap(g, cachedCL(ctx, 'k', tool, prof, 0, 0), prof.R); lift.setStock(S);
  const mv = new Mover(pb, op, hts, lift, S, g, prof.R, ctx.Hc);
  const sim = new StockSim(g, S, prof);
  let fin = null;
  if (!op.finish) warnings.push('Schruppen und Schlichten sind beide aus – es wird nichts gefräst.');
  else fin = await runFinish(ctx0, Object.assign({}, op, { rpm: +op.finishRpm || op.rpm }), tool, prof, hts, S, pb, mv, sim, cb, warnings, ctx0.restSin || null);
  mv.retract();
  const ur = fin && unreachableRest(ctx, restSin, S, fin, hts, op); if (ur) warnings.push(ur);
  return { moves: pb.result(), warnings, Sout: S, info: { levels: 0, finishFrom: fin ? 0 : -1, finishLevels: fin?.levels || 0, finishTool: fin?.newTool ? op.finishToolId : null, finishOnly: true, simEvents: sim.events } };
}
// Eckenradius für die Rautiefe beim Schlichten (Kugel: Radius, Torus: Eckenradius, sonst 0)
export function cornerOf(t) { return t.type === 'ball' ? t.diameter / 2 : (t.type === 'bull' || t.type === 'face') ? (+t.cornerRadius || 0) : t.type === 'taperball' ? (+t.tipDiameter || 0) / 2 : 0; }
// Reiter „Schlichten“ (Adaptiv, Tasche): aus bis zum Einschalten
export function finishDefaults(c, tool, D) {
  const ball = tool && ['ball', 'taperball'].includes(tool.type);
  return {
    finish: false, finishToolId: '', finishWalls: true, finishFloors: true, finishIgnoreHoles: false, finishHoleDia: 10, finishFloorGap: null,
    finishRpm: c.rpm, finishFeed: c.feed, finishPlunge: c.plunge, finishRampFeed: c.ramp,
    finishStepdown: c.stepdown, finishSlopes: true, finishSteepOnly: false, finishScallop: 0.02, finishStepover: ball ? c.finishStepover : round(D * 0.5),
    finishTolerance: 0.01, finishStockRadial: 0, finishStockAxial: 0, finishClimb: true, finishStart: 'auto', finishRamp: true,
  };
}
// Verbindungen (unten durch schon Geräumtes, schneiden nicht): mit dem höchsten Vorschub, wie „High Feedrate“ in
// Fusion 360. Carvera Air: 3000 mm/min. Nie langsamer als der Schnittvorschub.
export function linkFeedFor(feed) { return Math.max(3000, Math.round(+feed || 0)); }
function fmtN(v) { return String(Math.round(v * 100) / 100).replace('.', globalThis.FW_DEC === '.' ? '.' : ','); }

// ---------------------------------------------------------------------------
// Gemeinsame Hilfen

// Höchste Höhe, auf die der Fräser abhebt (Sicherheitshöhe). Mit „Abhebehöhe begrenzen“ höchstens liftMax mm über der
// Rohteil-Oberseite (z. B. langer Fräser: Maschine soll nicht an die Z-Endlage) – aber nie tiefer als Rohteil bzw.
// Modell oben + Sicherheitsabstand (low = gewünschte Grenze war zu niedrig).
export function safeHeight(st, mb, op) {
  const top = Math.max(st.zmax, mb.zmax), clr = Math.max(0.2, +op.clearance || 1);
  let safeZ = top + Math.max(0.5, +op.retract || 5), low = false;
  if (op.liftLimit) {
    const cap = st.zmax + Math.max(0, +op.liftMax || 0);
    if (cap < top + clr - 1e-9) low = true;
    safeZ = Math.min(safeZ, Math.max(cap, top + clr));
  }
  return { safeZ, low, clr };
}
function heights(ctx, op) {
  const st = ctx.stock, mb = ctx.modelBox;
  // stockTop/modelTop: Tiefe (mm) unter der Rohteil- bzw. Modell-Oberkante
  const top = op.topMode === 'value' ? +op.top : op.topMode === 'model' ? mb.zmax
    : op.topMode === 'stockTop' ? st.zmax - (+op.topDepth || 0) : op.topMode === 'modelTop' ? mb.zmax - (+op.topDepth || 0) : st.zmax;
  const bottom = op.bottomMode === 'value' ? +op.bottom : op.bottomMode === 'stock' ? st.zmin
    : op.bottomMode === 'stockTop' ? st.zmax - (+op.bottomDepth || 0) : op.bottomMode === 'modelTop' ? mb.zmax - (+op.bottomDepth || 0) : mb.zmin;
  const { safeZ, clr } = safeHeight(st, mb, op);
  return { top, bottom: Math.min(bottom, top), safeZ, clr };
}

// Teil einer maxPool-Karte (grobe Zellen ci0…ci1 × cj0…cj1) neu aus src
function poolUpdate(src, nx, ny, f, P, ci0, cj0, ci1, cj1) {
  ci0 = Math.max(0, ci0); cj0 = Math.max(0, cj0); ci1 = Math.min(P.nx - 1, ci1); cj1 = Math.min(P.ny - 1, cj1);
  for (let cj = cj0; cj <= cj1; cj++) for (let ci = ci0; ci <= ci1; ci++) {
    let m = NEG;
    const jm = Math.min(ny, (cj + 1) * f), im = Math.min(nx, (ci + 1) * f);
    for (let j = cj * f; j < jm; j++) { const o = j * nx; for (let i = ci * f; i < im; i++) { const v = src[o + i]; if (v > m) m = v; } }
    P.map[cj * P.nx + ci] = m;
  }
}
// diskMax(src, r) neu für alle Zellen, die von Änderungen in ci0…ci1 × cj0…cj1 betroffen sind (Umkreis r), in out
function diskMaxWindow(src, nx, ny, r, out, ci0, cj0, ci1, cj1) {
  const R = Math.ceil(r);
  const oi0 = Math.max(0, ci0 - R), oj0 = Math.max(0, cj0 - R), oi1 = Math.min(nx - 1, ci1 + R), oj1 = Math.min(ny - 1, cj1 + R);
  if (oi0 > oi1 || oj0 > oj1) return;
  const wi0 = Math.max(0, oi0 - R), wj0 = Math.max(0, oj0 - R), wi1 = Math.min(nx - 1, oi1 + R), wj1 = Math.min(ny - 1, oj1 + R);
  const ww = wi1 - wi0 + 1, wh = wj1 - wj0 + 1, sub = new Float32Array(ww * wh);
  for (let j = 0; j < wh; j++) sub.set(src.subarray((j + wj0) * nx + wi0, (j + wj0) * nx + wi1 + 1), j * ww);
  const d = diskMax(sub, ww, wh, r);
  for (let j = oj0; j <= oj1; j++) out.set(d.subarray((j - wj0) * ww + oi0 - wi0, (j - wj0) * ww + oi1 - wi0 + 1), j * nx + oi0);
}
function maxPool(src, nx, ny, f) {
  const mx = Math.ceil(nx / f), my = Math.ceil(ny / f);
  const out = new Float32Array(mx * my).fill(NEG);
  for (let j = 0; j < ny; j++) {
    const o = j * nx, oo = ((j / f) | 0) * mx;
    for (let i = 0; i < nx; i++) { const v = src[o + i], q = oo + ((i / f) | 0); if (v > out[q]) out[q] = v; }
  }
  return { map: out, nx: mx, ny: my, f };
}

// Hindernis-Höhe für Verbindungswege (Werkzeug muss darüber)
class LiftMap {
  constructor(grid, CL, R) {
    this.g = grid;
    this.f = Math.max(1, Math.floor(R / grid.h / 3));
    this.rc = R / (grid.h * this.f) + 1.5;
    this.cl = maxPool(CL, grid.nx, grid.ny, this.f);
    this.st = null;
  }
  // Mit track(sim) wird nur der Bereich neu gerechnet, den die Simulation seit dem letzten Mal geändert hat (gleiches
  // Ergebnis: ein Maximum hängt nur von den Zellen im Umkreis ab). q(r): zweite Karte (Maximum im Radius r) dazu.
  track(sim) { this.sim = sim; sim.liftBox = null; }
  setStock(S) {
    const g = this.g, f = this.f, sim = this.sim;
    if (sim && this.pool && this.S === S && sim.liftBox !== undefined) {
      const b = sim.liftBox; if (!b) return;
      sim.liftBox = null;
      const P = this.pool, ci0 = Math.floor(b[0] / f), cj0 = Math.floor(b[1] / f), ci1 = Math.floor(b[2] / f), cj1 = Math.floor(b[3] / f);
      poolUpdate(S, g.nx, g.ny, f, P, ci0, cj0, ci1, cj1);
      diskMaxWindow(P.map, P.nx, P.ny, this.rc, this.st.map, ci0, cj0, ci1, cj1);
      for (const Q of this.qs.values()) diskMaxWindow(P.map, P.nx, P.ny, Q.r, Q.map, ci0, cj0, ci1, cj1);
      return;
    }
    if (sim) sim.liftBox = null;
    const P = maxPool(S, g.nx, g.ny, f);
    this.pool = P; this.S = S; this.qs = new Map();
    this.st = { map: diskMax(P.map, P.nx, P.ny, this.rc), nx: P.nx, ny: P.ny, f };
  }
  q(r) {
    let Q = this.qs.get(r);
    if (!Q) { Q = { r, map: diskMax(this.pool.map, this.pool.nx, this.pool.ny, r) }; this.qs.set(r, Q); }
    return Q.map;
  }
  at(x, y) {
    const f = this.f, g = this.g;
    const i = Math.floor((x - g.x0) / g.h / f), j = Math.floor((y - g.y0) / g.h / f);
    let m = NEG;
    for (const P of [this.cl, this.st]) {
      if (!P) continue;
      for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) {
        if (a < 0 || b < 0 || a >= P.nx || b >= P.ny) continue;
        const v = P.map[b * P.nx + a]; if (v > m) m = v;
      }
    }
    return m;
  }
  along(x0, y0, x1, y1) {
    const L = Math.hypot(x1 - x0, y1 - y0);
    const step = this.g.h * this.f;
    const n = Math.max(1, Math.ceil(L / step));
    let m = NEG;
    for (let s = 0; s <= n; s++) { const t = s / n; const v = this.at(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t); if (v > m) m = v; }
    return m;
  }
}

// höchste Stelle von echtem Restmaterial (über dem Bauteil) innerhalb Radius r
function materialTop(S, Hc, grid, x, y, r) {
  // Zellen, die den Kreis berühren können (Mitte bis r + 0,75 Zellen): kein Eilgang auf einen schmalen Grat am Rand
  const h = grid.h, gx = (x - grid.x0) / h, gy = (y - grid.y0) / h, rc = r / h + 0.75;
  let m = NEG;
  const j0 = Math.max(0, Math.ceil(gy - rc - 0.5)), j1 = Math.min(grid.ny - 1, Math.floor(gy + rc - 0.5));
  const i0 = Math.max(0, Math.ceil(gx - rc - 0.5)), i1 = Math.min(grid.nx - 1, Math.floor(gx + rc - 0.5));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const dx = i + 0.5 - gx, dy = j + 0.5 - gy;
    if (dx * dx + dy * dy > rc * rc) continue;
    const k = j * grid.nx + i, v = S[k];
    if (v > m && v > Hc[k] + 0.02) m = v;
  }
  return m;
}

function localMax(S, grid, x, y, r) {
  const h = grid.h, gx = (x - grid.x0) / h, gy = (y - grid.y0) / h, rc = r / h + 0.7;
  let m = NEG;
  const j0 = Math.max(0, Math.floor(gy - rc)), j1 = Math.min(grid.ny - 1, Math.ceil(gy + rc));
  const i0 = Math.max(0, Math.floor(gx - rc)), i1 = Math.min(grid.nx - 1, Math.ceil(gx + rc));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const dx = i + 0.5 - gx, dy = j + 0.5 - gy;
    if (dx * dx + dy * dy > rc * rc) continue;
    const v = S[j * grid.nx + i]; if (v > m) m = v;
  }
  return m;
}

// Verbindungs-/Anfahrlogik
class Mover {
  constructor(pb, op, hts, lift, S, grid, R, Hc = null) {
    this.pb = pb; this.op = op; this.h = hts; this.lift = lift; this.S = S; this.g = grid; this.R = R; this.Hc = Hc;
  }
  // Ab aktueller Position sicher über (x,y) fahren, dann bis zEnter im Eilgang, dann mit Eintauchvorschub auf zCut
  transit(x, y, zEnter, zCut) {
    const pb = this.pb, H = this.h;
    if (!pb.hasPos) {
      pb.rapid(x, y, H.safeZ0 ?? H.safeZ);
    } else {
      const dist = Math.hypot(x - pb.x, y - pb.y);
      let zl;
      if (this.stay && dist > 1e-6) this.freshLift();
      // Sicherheitshöhe ab der Kontur (Rohteil ignoriert): „nur so hoch wie nötig“ knapp über dem Teil, „immer auf
      // Sicherheitshöhe“ auf Kontur + Sicherheitshöhe; über höheren Stellen des Teils dazwischen immer so hoch wie nötig
      if (H.above) { const need = this.lift ? this.lift.along(pb.x, pb.y, x, y) + H.clr : H.safeZ0; zl = Math.max(this.op.retractMode === 'full' ? H.safeZ : -Infinity, need, zEnter); }
      else if (this.op.retractMode === 'full' || !this.lift) zl = H.safeZ;
      else zl = Math.min(H.safeZ, Math.max(this.lift.along(pb.x, pb.y, x, y) + H.clr, zEnter));
      if (dist < 1e-6) zl = Math.max(pb.z, zEnter);
      zl = Math.max(zl, zEnter, pb.z);
      // unten bleiben statt abheben, wenn es einen freien Weg auf der aktuellen Höhe gibt und er nicht länger dauert
      if (this.stay && zl > Math.max(pb.z, zCut) + 1e-6 && dist > 1e-6 && this.stayDown(x, y, zl, zEnter, zCut)) return;
      if (zl > pb.z + 1e-6) pb.rapid(pb.x, pb.y, zl);
      pb.rapid(x, y, zl);
    }
    if (zEnter < pb.z - 1e-6) pb.rapid(x, y, zEnter);
    if (zCut < pb.z - 1e-6) pb.push(MOVE.PLUNGE, x, y, zCut, this.op.plunge);
  }
  // Bis hierhin darf im Eilgang abgesenkt werden: über dem höchsten Restmaterial unter dem Fräser.
  // Das Bauteil selbst ist durch die Werkzeug-Höhenkarte (z >= CL) schon ausgeschlossen.
  enterHeight(x, y, z) {
    const S = this.Sc || this.S;
    // exact: nur Zellen, die das adaptive Raster selbst als erreichbares Material führt (bis R − 1,2 Zellen; der Aufrufer
    // prüft danach jede Bewegung exakt), sonst mit Reserve für Randzellen
    const r = this.exact ? this.R - 1.25 * this.g.h : this.R;
    const top = this.Hc ? materialTop(S, this.Hc, this.g, x, y, r) : localMax(S, this.g, x, y, r + this.g.h);
    return Math.max(z, top) + this.h.clr;
  }
  retract() { const pb = this.pb, z = this.h.safeZ0 ?? this.h.safeZ; if (pb.hasPos && pb.z < z) pb.rapid(pb.x, pb.y, z); }
  // „Unten bleiben“ einschalten (adaptives Ausräumen): CL = Werkzeug-Höhenkarte (fein), Geschwindigkeiten in mm/min
  enableStay(CL, vRapid, vLink, lenient, cmask = null) { this.stay = { CL, vRapid: Math.max(1, vRapid), vLink: Math.max(1, vLink), lenient, cmask, n: -1 }; }
  // Abhebe-Karte auf den aktuellen Rohteil-Stand bringen (sonst hält sie schon Freigeräumtes für Material)
  freshLift() {
    const st = this.stay, L = this.lift;
    if (!L || st.n === this.pb.n) return;
    L.setStock(this.S); st.n = this.pb.n;
    // grobe Karte für die Wegsuche (sicher: Fräserradius + 1,5 Zellen); der gefundene Weg wird danach genau geprüft
    const g = this.g, f = L.f, cs = g.h * f, P = L.pool;
    st.Q = L.q(this.R / cs + 1.5);
    if (!st.P) {
      st.P = new Float32Array(P.nx * P.ny);
      for (let j = 0; j < P.ny; j++) for (let i = 0; i < P.nx; i++) {
        const fi = Math.min(g.nx - 1, i * f + (f >> 1)), fj = Math.min(g.ny - 1, j * f + (f >> 1));
        st.P[j * P.nx + i] = st.CL[fj * g.nx + fi];
      }
    }
    st.pnx = P.nx; st.pny = P.ny;
  }
  // Werkzeug auf Höhe z zwischen zwei Punkten frei? Werkzeugmitte gegen das Bauteil (mit Aufmaß), Fräserkreis gegen den
  // Rohteil-Stand. Streifen bis 1/2 Rasterzelle am Rand zählen nicht: Entlang einer eben gefrästen Wand berührt der
  // Fräser das Aufmaß nur tangential – das ist kein Schnitt.
  segFree(xa, ya, xb, yb, z, matOnly = false) {
    const g = this.g, h = g.h, CL = this.stay.CL, S = this.S;
    const L = Math.hypot(xb - xa, yb - ya), ns = Math.max(1, Math.ceil(L / (0.5 * h)));
    const rc = Math.max(0.5, this.R / h - 0.5), r2 = rc * rc;
    const zt = z + 0.05;
    let R = this._rows;
    if (!R || R.st.length !== g.ny) R = this._rows = { st: new Int32Array(g.ny), lo: new Int32Array(g.ny), hi: new Int32Array(g.ny), n: 0 };
    const stamp = ++R.n;
    // Reihenfolge der Prüfpunkte: erst jeder 8., dann 4., 2., 1. – frei ist die Strecke nur, wenn alle frei sind (gleiches
    // Ergebnis), ein Hindernis mitten auf einer langen Strecke wird aber viel früher gefunden (Fadenziehen)
    // Durchgang 0: 0, 8, 16, … und der letzte Punkt; danach die ungeraden Vielfachen von 4, 2, 1 – jeder Punkt kommt dran
    for (let pass = 0, step = ns >= 16 ? 8 : 1; step >= 1; pass++, step >>= 1) {
     const start = pass === 0 ? 0 : step, inc = pass === 0 ? step : 2 * step, end = ns + (pass === 0 && ns % step ? step : 0);
     for (let tt = start; tt <= end; tt += inc) {
      const t = Math.min(tt, ns);
      const x = xa + (xb - xa) * t / ns, y = ya + (yb - ya) * t / ns;
      const gx = (x - g.x0) / h, gy = (y - g.y0) / h, i = Math.floor(gx), j = Math.floor(gy);
      if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) return false;
      // Bereich (positive/negative Auswahl): Werkzeugmitte nur, wo sie erlaubt ist
      if (!matOnly && this.stay.cmask && !this.stay.cmask[j * g.nx + i]) return false;
      if (!matOnly && !(CL[j * g.nx + i] <= z + 1e-3)) {
        // Punkte auf der Wandbahn liegen bis eine halbe Zelle neben der letzten erlaubten Zellmitte (wie beim Schneiden):
        // erlaubt, wenn eine erlaubte Zellmitte höchstens 0,75 Zellen entfernt ist und das Aufmaß das abdeckt
        let near = false;
        if (this.stay.lenient) for (let b = Math.floor(gy - 1.25); b <= Math.floor(gy + 0.25) && !near; b++) for (let a = Math.floor(gx - 1.25); a <= Math.floor(gx + 0.25); a++) {
          if (a < 0 || b < 0 || a >= g.nx || b >= g.ny || !(CL[b * g.nx + a] <= z + 1e-3)) continue;
          if (Math.abs(a + 0.5 - gx) <= 0.75 && Math.abs(b + 0.5 - gy) <= 0.75) { near = true; break; }
        }
        if (!near) return false;
      }
      // Fräserkreis an diesem Punkt: je Zeile ein Abschnitt. Die Kreise der Punkte überlappen fast ganz – je Zeile wird
      // der schon geprüfte Bereich gemerkt und nur Neues geprüft (gleiches Ergebnis wie Kreis für Kreis)
      for (let jj = Math.max(0, Math.ceil(gy - rc - 0.5)); jj <= Math.min(g.ny - 1, Math.floor(gy + rc - 0.5)); jj++) {
        const dy = jj + 0.5 - gy, w = Math.sqrt(Math.max(0, r2 - dy * dy)), o = jj * g.nx;
        const i0 = Math.max(0, Math.ceil(gx - w - 0.5)), i1 = Math.min(g.nx - 1, Math.floor(gx + w - 0.5));
        if (i0 > i1) continue;
        let lo = i1 + 1, hi = i1;   // schon geprüft: [lo, hi] (leer, wenn die Zeile neu ist)
        if (R.st[jj] === stamp) { lo = R.lo[jj]; hi = R.hi[jj]; }
        if (R.st[jj] === stamp && i1 >= lo - 1 && i0 <= hi + 1) {
          for (let ii = i0; ii < lo; ii++) if (S[o + ii] > zt) return false;
          for (let ii = Math.max(i0, hi + 1); ii <= i1; ii++) if (S[o + ii] > zt) return false;
          if (i0 < lo) R.lo[jj] = i0; if (i1 > hi) R.hi[jj] = i1;
        } else {
          for (let ii = i0; ii <= i1; ii++) if (S[o + ii] > zt) return false;
          if (R.st[jj] !== stamp) { R.st[jj] = stamp; R.lo[jj] = i0; R.hi[jj] = i1; }
        }
      }
     }
    }
    return true;
  }
  // Weg auf der aktuellen Höhe durch freigeräumte Bereiche suchen (A* auf der groben Abhebe-Karte, dann Faden ziehen,
  // zum Schluss genau prüfen). Genommen wird er, wenn er höchstens 25 % länger dauert als Abheben, Rüberfahren und
  // Absenken – weniger Z-Bewegungen, ruhigerer Lauf. Sonst false (es wird normal abgehoben).
  stayDown(x, y, zl, zEnter, zCut) {
    // Höhe des Wegs: die aktuelle – oder, wenn die nächste Bahn höher liegt, erst senkrecht auf deren Höhe
    const pb = this.pb, L = this.lift, st = this.stay, zc = Math.max(pb.z, zCut), up = zc - pb.z;
    const tLift = ((zl - pb.z) + Math.hypot(x - pb.x, y - pb.y) + (zl - Math.max(zEnter, zCut))) / st.vRapid;
    const maxLen = 1.25 * tLift * st.vLink;
    if (Math.hypot(x - pb.x, y - pb.y) > maxLen) return false;
    let path = null;
    if (this.segFree(pb.x, pb.y, x, y, zc)) path = [[pb.x, pb.y], [x, y]];
    else if (L && st.Q) {
      const P = st.P, Q = st.Q, nx = st.pnx, ny = st.pny, cs = this.g.h * L.f, g = this.g;
      const ci = (px, py) => [Math.min(nx - 1, Math.max(0, Math.floor((px - g.x0) / cs))), Math.min(ny - 1, Math.max(0, Math.floor((py - g.y0) / cs)))];
      const [si, sj] = ci(pb.x, pb.y), [ti, tj] = ci(x, y), s = sj * nx + si, t = tj * nx + ti;
      // um Start und Ziel ist die grobe Karte zu vorsichtig (Fräser steht direkt an der Wand): dort je Zelle genau prüfen
      const nr = Math.ceil(this.R / cs) + 3, exact = new Map();
      const near = (i, j) => (Math.abs(i - si) <= nr && Math.abs(j - sj) <= nr) || (Math.abs(i - ti) <= nr && Math.abs(j - tj) <= nr);
      const pass = (i, j) => {
        const q = j * nx + i;
        if (P[q] <= zc + 0.02 && Q[q] <= zc + 0.05) return true;
        if (!near(i, j)) return false;
        let v = exact.get(q);
        if (v === undefined) { const px = g.x0 + (i + 0.5) * cs, py = g.y0 + (j + 0.5) * cs; v = this.segFree(px, py, px, py, zc); exact.set(q, v); }
        return v;
      };
      const gS = new Float32Array(nx * ny).fill(Infinity), prev = new Int32Array(nx * ny).fill(-1);
      const heap = new MinHeap(), maxC = maxLen / cs;
      gS[s] = 0; heap.push(s, 0);
      let found = false, guard = 0;
      while (heap.size && guard++ < 200000) {
        const q = heap.pop();
        if (q === t) { found = true; break; }
        const qi = q % nx, qj = (q / nx) | 0;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const a = qi + di, b = qj + dj;
          if (a < 0 || b < 0 || a >= nx || b >= ny || !pass(a, b)) continue;
          const r = b * nx + a, ng = gS[q] + (di && dj ? 1.4142 : 1);
          if (ng < gS[r] && ng <= maxC) { gS[r] = ng; prev[r] = q; heap.push(r, ng + Math.hypot(a - ti, b - tj)); }
        }
      }
      if (!found) return false;
      const raw = [[pb.x, pb.y]];
      const cells = []; for (let q = prev[t]; q !== -1 && q !== s; q = prev[q]) cells.push(q);
      for (let c = cells.length - 1; c >= 0; c--) raw.push([g.x0 + (cells[c] % nx + 0.5) * cs, g.y0 + (((cells[c] / nx) | 0) + 0.5) * cs]);
      raw.push([x, y]);
      // Faden ziehen (genau geprüft)
      path = [raw[0]];
      let i = 0;
      while (i < raw.length - 1) {
        let j = raw.length - 1;
        while (j > i + 1 && !this.segFree(raw[i][0], raw[i][1], raw[j][0], raw[j][1], zc)) j--;
        if (j === i + 1 && !this.segFree(raw[i][0], raw[i][1], raw[j][0], raw[j][1], zc)) return false;
        path.push(raw[j]); i = j;
      }
    }
    if (!path) return false;
    let Ls = 0; for (let k = 1; k < path.length; k++) Ls += Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]);
    if (Ls / st.vLink + up / st.vRapid > 1.25 * tLift) return false;
    const f = +this.op.linkFeed || this.op.feed;
    if (up > 1e-6) pb.rapid(pb.x, pb.y, zc);
    for (let k = 1; k < path.length; k++) pb.push(MOVE.LINK, path[k][0], path[k][1], zc, f);
    if (zCut < zc - 1e-6) {
      if (zEnter < zc - 1e-6) pb.rapid(x, y, zEnter);
      pb.push(MOVE.PLUNGE, x, y, zCut, this.op.plunge);
    }
    this.stayCount = (this.stayCount || 0) + 1;
    return true;
  }
}

// Stücke einer Verbindung aus gleich langen Teilstrecken (hit[i] = streift Material, Länge dL): [von, bis, langsam].
// Langsam fährt, was streift, mit margin mm Abstand davor und danach; freie Lücken unter minGap mm lohnen keinen Vorschubwechsel.
export function grazeRuns(hit, dL, margin = 1, minGap = 2) {
  const n = hit.length, slow = new Uint8Array(n), mar = Math.ceil(margin / dL);
  for (let i = 0; i < n; i++) if (hit[i]) for (let q = Math.max(0, i - mar); q <= Math.min(n - 1, i + mar); q++) slow[q] = 1;
  for (let i = 0; i < n;) {
    let j = i; while (j < n && slow[j] === slow[i]) j++;
    if (!slow[i] && (j - i) * dL < minGap && i > 0 && j < n) slow.fill(1, i, j);
    i = j;
  }
  const runs = [];
  for (let i = 0; i < n;) { let j = i; while (j < n && slow[j] === slow[i]) j++; runs.push([i, j, !!slow[i]]); i = j; }
  return runs;
}

function smoothPolyline(pts, A, nx, ny, iters) {
  const n = pts.length / 2;
  if (n < 3) return pts;
  let cur = Float64Array.from(pts);
  const ok = (x, y) => {
    const i0 = Math.floor(x - 0.5), j0 = Math.floor(y - 0.5);
    if (i0 < 0 || j0 < 0 || i0 + 1 >= nx || j0 + 1 >= ny) return false;
    const q = j0 * nx + i0;
    return A[q] && A[q + 1] && A[q + nx] && A[q + nx + 1];
  };
  for (let it = 0; it < iters; it++) {
    const nxt = Float64Array.from(cur);
    for (let i = 1; i < n - 1; i++) {
      const x = 0.25 * cur[2 * i - 2] + 0.5 * cur[2 * i] + 0.25 * cur[2 * i + 2];
      const y = 0.25 * cur[2 * i - 1] + 0.5 * cur[2 * i + 1] + 0.25 * cur[2 * i + 3];
      if (ok(x, y)) { nxt[2 * i] = x; nxt[2 * i + 1] = y; }
    }
    cur = nxt;
  }
  return cur;
}

function openMask(M, grid, r) {
  // morphologisches Öffnen: Stege dünner als 2r entfernen
  const n = grid.n;
  if (r < 0.5) return M;
  const inv = new Uint8Array(n);
  for (let k = 0; k < n; k++) inv[k] = M[k] ? 0 : 1;
  const d1 = edt(inv, grid.nx, grid.ny);
  const E = new Uint8Array(n);
  const r2 = r * r;
  for (let k = 0; k < n; k++) E[k] = d1[k] > r2 ? 1 : 0;
  const d2 = edt(E, grid.nx, grid.ny);
  const out = new Uint8Array(n);
  for (let k = 0; k < n; k++) out[k] = (M[k] && d2[k] <= r2 + 1e-6) ? 1 : 0;
  return out;
}

function flatLevels(Hc, grid, zlo, zhi, minCells) {
  const { nx, ny } = grid;
  // je Klasse (0,005 mm) Anzahl und höchster Wert: Die Ebene liegt auf der echten Flächenhöhe, nicht auf der gerundeten –
  // ein Boden bei 12,002 bekäme sonst die Ebene 12,000 (+ Aufmaß), dort wäre keine Werkzeugmitte erlaubt und der
  // ganze Boden bliebe eine Zustellung hoch stehen
  const bins = new Map(), top = new Map();
  for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const k = j * nx + i, v = Hc[k];
    if (v <= NEG / 2) continue;
    if (Math.abs(v - Hc[k - 1]) > 0.003 || Math.abs(v - Hc[k + 1]) > 0.003 || Math.abs(v - Hc[k - nx]) > 0.003 || Math.abs(v - Hc[k + nx]) > 0.003) continue;
    const b = Math.round(v / 0.005);
    bins.set(b, (bins.get(b) || 0) + 1);
    if (!(top.get(b) >= v)) top.set(b, v);
  }
  const res = [];
  for (const [b, c] of bins) {
    if (c < minCells) continue;
    const z = top.get(b);
    if (z > zlo + 1e-3 && z < zhi - 1e-3) res.push(z);
  }
  res.sort((a, b) => b - a);
  const merged = [];
  for (const z of res) if (!merged.length || merged[merged.length - 1] - z > 0.05) merged.push(z);
  return merged;
}

// Ebenen strikt im Abstand der Zustelltiefe (wie Fusion 360): oben - k * Zustellung, zuletzt die
// Unterkante (Rest). Mit even = true werden die Schichten gleichmäßig verteilt (nie dicker als step).
export function stepLevels(top, bottom, step, even = false) {
  step = Math.max(0.01, step);
  const out = [];
  if (top - bottom < 0.001) return [bottom];
  if (even) {
    const n = Math.max(1, Math.ceil((top - bottom) / step - 1e-9));
    for (let k = 1; k <= n; k++) out.push(top - (top - bottom) * k / n);
    return out;
  }
  for (let z = top - step; z > bottom + 0.005; z -= step) out.push(Math.round(z * 1e6) / 1e6);
  out.push(bottom);
  return out;
}

// Zusatzebenen (ebene Flächen) erst nach der regulären Ebene direkt darunter fahren: Dann ist ringsum schon frei
// geräumt und der Fräser kommt seitlich an die Fläche statt per Rampe/Helix. Die Schicht über der Fläche ist dabei
// höchstens so dick wie eine Zustellung (sie liegt zwischen zwei regulären Ebenen).
export function flatAfterNext(lv, only = null) {
  const out = [], pending = [];
  for (const l of lv) {
    if (l.flat && isFinite(l.zNext) && (!only || only(l))) { pending.push(l); continue; }
    out.push(l);
    if (!l.flat) {
      // feine Zwischenebenen von oben nach unten (jede trägt nur eine feine Schicht ab), danach die ebenen Flächen wie bisher
      const fine = pending.filter(p => p.fine && Math.abs(p.zNext - l.z) < 1e-9).sort((a, b) => b.z - a.z);
      out.push(...fine);
      for (let i = pending.length - 1; i >= 0; i--) if (Math.abs(pending[i].zNext - l.z) < 1e-9) { if (!pending[i].fine) out.push(pending[i]); pending.splice(i, 1); }
    }
  }
  return out.concat(pending);
}

// Adaptiv: reguläre Ebenen + Zusatzdurchgänge auf ebenen Flächen. Ein Flächendurchgang räumt nur dort,
// wo das Werkzeug bei der nächsten regulären Ebene nicht mehr hinkommt (der Boden der ebenen Fläche).
export function adaptiveLevels(top, bottom, step, flats, even, zTopModel = null, fine = 0) {
  const reg = stepLevels(top, bottom, step, even);
  const lv = reg.map(z => ({ z, flat: false }));
  for (const zf of flats) {
    if (zf >= top - 1e-6 || zf <= bottom + 1e-6) continue;
    if (reg.some(z => Math.abs(z - zf) < 0.02)) continue;
    const zNext = reg.filter(z => z < zf).reduce((a, b) => Math.max(a, b), -Infinity);
    lv.push({ z: zf, flat: true, zNext });
  }
  // Schicht über dem Modell: Liegt die Modell-Oberkante (+ Aufmaß) weniger als eine Zustellung unter der Rohteil-Oberseite,
  // läge die erste Ebene schon unter ihr – über dem Modell bliebe dann die ganze Schicht bis zur Rohteil-Oberseite stehen
  // (bei runder oder schräger Oberseite, die nicht als ebene Fläche erkannt wird). Dann eine Zusatzebene genau dort – wie
  // bei ebenen Flächen nach der Ebene darunter und nur über dem Modell (wo der Fräser bei der nächsten Ebene nicht hinkommt).
  if (zTopModel != null && zTopModel < top - 0.3 && zTopModel > bottom + 0.02 && reg[0] < zTopModel - 0.02 && !lv.some(l => Math.abs(l.z - zTopModel) < 0.05)) {
    lv.push({ z: zTopModel, flat: true, band: true, fine: true, zNext: reg.filter(z => z < zTopModel).reduce((a, b) => Math.max(a, b), -Infinity) });
  }
  // Feine Zustellung: zwischen zwei Ebenen alle `fine` mm eine Zwischenebene, die nur die Stufen an Schrägen und
  // Rundungen abträgt (wo der Fräser bei der nächsten Ebene nicht hinkommt) – von oben nach unten, nach der Ebene darunter
  if (fine > 0.01 && fine < step - 0.01) {
    const zs = [Math.min(top, zTopModel != null && reg[0] < zTopModel - 0.02 ? zTopModel : top), ...reg];
    for (let i = 1; i < zs.length; i++) {
      const za = zs[i - 1], zb = zs[i];
      for (let z = za - fine; z > zb + Math.min(0.1, fine / 2); z -= fine) {
        const zr = Math.round(z * 1e6) / 1e6;
        if (!lv.some(l => Math.abs(l.z - zr) < 0.02)) lv.push({ z: zr, flat: true, band: true, fine: true, zNext: zb });
      }
    }
  }
  lv.sort((a, b) => b.z - a.z);
  return lv;
}
// höchste Werkzeugmitte auf dem Modell im Bereich (Werkzeug-Höhenkarte mit Aufmaß; Maske der Werkzeugmitten): Modell-
// Oberkante + Aufmaß, so wie der Fräser dort aufsetzt
export function modelTopIn(CL, cmask) {
  let m = -Infinity;
  for (let k = 0; k < CL.length; k++) if (CL[k] > m && (!cmask || cmask[k])) m = CL[k];
  if (!(m > NEG / 2)) return null;
  // auf 1 µm runden (glatte Höhe im G-Code); die Ebenen erlauben ohnehin 0,1 µm Spiel (CL ≤ z + 1e-4)
  const r = Math.round(m * 1000) / 1000;
  return r < m - 1e-4 ? r + 0.001 : r;
}

// Tiefengrenzen je Seite (Reiter „Bereich“) als reguläre Ebenen einfügen: Dort endet die Seite genau auf der Grenze.
// Zusatzebenen ebener Flächen bekommen danach die neue nächste Ebene darunter.
export function withLimits(lv, zs, hts) {
  const reg = lv.filter(l => !l.flat).map(l => l.z);
  let add = false;
  for (const z of zs) if (z < hts.top - 1e-6 && z > hts.bottom + 1e-6 && !reg.some(r => Math.abs(r - z) < 0.02)) { reg.push(z); lv.push({ z, flat: false }); add = true; }
  if (!add) return lv;
  for (const l of lv) if (l.flat) l.zNext = reg.filter(z => z < l.z).reduce((a, b) => Math.max(a, b), -Infinity);
  return lv.sort((a, b) => b.z - a.z);
}

function equalU8(a, b) { if (!a || !b || a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; }

// Werkzeug-Höhenkarte zwischenspeichern (gleicher Fräser + Aufmaß in mehreren Operationen)
function cachedCL(ctx, which, tool, prof, radial, axial) {
  const key = [which, tool.type, tool.diameter, tool.cornerRadius, tool.tipDiameter, tool.angle, tool.taper, tool.fluteLength, tool.shankDiameter, radial, axial].join('|');
  if (!ctx.clCache) ctx.clCache = new Map();
  let v = ctx.clCache.get(key);
  if (!v) {
    // Ausschnitt (opRestIslands): Karte des ganzen Rasters ausschneiden – am Rand des Ausschnitts fehlte sonst das Modell
    // daneben, die Fräserhöhe läge dort zu tief
    if (ctx.crop) v = cropGrid(cachedCL(ctx.crop.ctx, which, tool, prof, radial, axial), ctx.crop);
    else v = computeCL(which === 'k' ? ctx.Hk : ctx.Hc, ctx.grid, prof, { radial, axial });
    ctx.clCache.set(key, v);
    if (ctx.clCache.size > 6) ctx.clCache.delete(ctx.clCache.keys().next().value);
  }
  return v;
}

// Schlichten: eigene Einstellung „Bohrungen ignorieren“ (Reiter Schlichten). Schruppt die Operation selbst und lässt dabei
// Bohrungen aus, bleiben sie auch beim Schlichten zu (sonst schlichtete es in ungeräumtes Material) – der größere Ø gilt.
export function finishHoleDia(op) {
  return Math.max(op.rough !== false && op.ignoreHoles ? +op.holeDia || 0 : 0, op.finishIgnoreHoles ? +op.finishHoleDia || 0 : 0);
}
function finishCtx(ctx, op) {
  const base = ctx.holeBase || ctx, dia = finishHoleDia(op);
  return dia > 0 && !base.CL ? holeFilledCtx(base, dia) : base;
}

// „Bohrungen ignorieren“ beim Schlichten: Eine „Bohrung“, die diese Operation gerade selbst ausgeschruppt hat (Rohteil
// darin deutlich unter der Auffüllhöhe abgetragen), wird trotzdem geschlichtet. Sonst blieb z. B. eine Senkung Ø19,5
// bei „Bohrungen ignorieren bis Ø30“ ganz ungeschlichtet – das Schlichten sah dort nur die zugefüllte Oberseite.
function unfillRoughed(c, Sin, S, op, warnings) {
  const M = c.holeMask, base = c.holeBase;
  if (!M || !base) return c;
  const g = c.grid, nx = g.nx, n = g.n, dz = Math.max(0, +op.stockAxial || 0) + 0.1, minCells = Math.max(4, 1 / (g.h * g.h));
  const seen = new Uint8Array(n), drop = [];
  for (let k0 = 0; k0 < n; k0++) {
    if (!M[k0] || seen[k0]) continue;
    const comp = [k0], st = [k0]; seen[k0] = 1; let cut = 0;
    while (st.length) {
      const k = st.pop(), i = k % nx;
      if (S[k] < c.Hc[k] - dz && Sin[k] - S[k] > 0.05) cut++;
      for (const q of [i > 0 ? k - 1 : -1, i < nx - 1 ? k + 1 : -1, k >= nx ? k - nx : -1, k < n - nx ? k + nx : -1]) if (q >= 0 && M[q] && !seen[q]) { seen[q] = 1; st.push(q); comp.push(q); }
    }
    if (cut >= minCells) drop.push(comp);
  }
  if (!drop.length) return c;
  const Hc = c.Hc.slice(), Hk = c.Hk.slice(), mask = M.slice();
  let cells = 0;
  for (const comp of drop) for (const k of comp) { Hc[k] = base.Hc[k]; Hk[k] = (base.Hk || base.Hc)[k]; mask[k] = 0; cells++; }
  warnings.push(drop.length === 1 ? 'Schlichten: Eine Vertiefung innerhalb „Bohrungen beim Schlichten ignorieren“ wurde gerade ausgeschruppt – wird deshalb mitgeschlichtet.'
    : `Schlichten: ${drop.length} Vertiefungen innerhalb „Bohrungen beim Schlichten ignorieren“ wurden gerade ausgeschruppt – werden deshalb mitgeschlichtet.`);
  return Object.assign({}, c, { Hc, Hk, holeMask: mask, holesFilled: Math.max(0, (c.holesFilled || 0) - cells), clCache: null, mqCache: null, holeCtx: null });
}

// Bohrungen ignorieren: Modell-Höhenkarten mit aufgefüllten Bohrungen bis Ø dia (eigener Zwischenspeicher je Ø)
function holeFilledCtx(ctx, dia) {
  if (!(dia > 0)) return ctx;
  if (!ctx.holeCtx) ctx.holeCtx = new Map();
  let c = ctx.holeCtx.get(dia);
  if (!c) {
    const g = ctx.grid, Hk = (ctx.Hk || ctx.Hc).slice(), fill = new Uint8Array(g.n);
    const filled = fillClosedHoles(Hk, g.nx, g.ny, dia / 2 / g.h + 0.5, fill);
    const Hc = ctx.Hc.slice();
    for (let k = 0; k < g.n; k++) if (fill[k] && Hk[k] > Hc[k]) Hc[k] = Hk[k];
    c = Object.assign({}, ctx, { Hc, Hk, clCache: null, mqCache: null, holeCtx: null, holesFilled: filled, holeMask: fill, holeBase: ctx });
    ctx.holeCtx.set(dia, c);
    if (ctx.holeCtx.size > 3) ctx.holeCtx.delete(ctx.holeCtx.keys().next().value);
  }
  return c;
}

// ---------------------------------------------------------------------------
// Einstieg

export async function computeOperation(ctx, op, tool, Sin, cb = {}) {
  const t0 = Date.now();
  let res;
  if (op.ignoreHoles && (op.type === 'adaptive' || op.type === 'rest') && op.rough !== false && !ctx.CL) ctx = holeFilledCtx(ctx, +op.holeDia || 0);
  switch (op.type) {
    case 'adaptive': res = await opAdaptive(ctx, op, tool, Sin, cb); break;
    case 'rest': res = (await opRestIslands(ctx, op, tool, Sin, cb)) || await opAdaptive(ctx, op, tool, Sin, cb); break;
    case 'face': res = opFace(ctx, op, tool, Sin, cb); break;
    case 'parallel': res = opParallel(ctx, op, tool, Sin, cb); break;
    case 'waterline': res = await opWaterline(ctx, op, tool, Sin, cb); break;
    case 'pencil': res = opPencil(ctx, op, tool, Sin, cb); break;
    case 'engrave': res = opEngrave(ctx, op, tool, Sin, cb); break;
    case 'laser': res = opLaser(ctx, op, tool, Sin, cb); break;
    case 'pocket': res = await opPocket(ctx, op, tool, Sin, cb); break;
    case 'profile': res = opProfile(ctx, op, tool, Sin, cb); break;
    case 'drill': res = opDrill(ctx, op, tool, Sin, cb); break;
    case 'bore': res = opBore(ctx, op, tool, Sin, cb); break;
    case 'thread': res = opThread(ctx, op, tool, Sin, cb); break;
    case 'chamfer': res = opChamfer(ctx, op, tool, Sin, cb); break;
    default: throw new Error('Unbekannte Operation: ' + op.type);
  }
  // Rest mit „Bohrungen ignorieren“: Vertiefungen unter dem Ø gelten als Bohrung und werden zugefüllt – auch der Innenraum
  // von Buchstaben („o“, „e“) oder schmale Taschen. Steht dort nachher noch Material, sagen, woran es liegt (der Hinweis
  // „Fräser kommt nicht hin“ wäre falsch; Nutzermeldung 02.12.2026: Innenraum im Schriftzug blieb stehen).
  if (op.type === 'rest' && ctx.holeMask && ctx.holeBase && res.Sout) {
    const M = ctx.holeMask, Hb = ctx.holeBase.Hc, S = res.Sout, g = ctx.grid, cm = centerMask(op.boundary, g, ctx.meshPos, 0);
    let cells = 0; for (let k = 0; k < g.n; k++) if (M[k] && (!cm || cm[k]) && S[k] > Hb[k] + 0.3) cells++;
    const a = cells * g.h * g.h;
    if (a >= 1) res.warnings = [...(res.warnings || []), `In Vertiefungen, die „Bohrungen ignorieren bis Ø${fmtN(+op.holeDia || 0)}“ als Bohrung zufüllt, bleiben etwa ${Math.round(a)} mm² Material stehen (z. B. Innenraum von Buchstaben, schmale Taschen). Soll die Restbearbeitung dort hinein: „Bohrungen ignorieren“ ausschalten oder einen kleineren Ø einstellen.`];
  }
  // Eintauchen schneller als Fräsen (z. B. Eintauchvorschub 4000 bei Schlichtvorschub 500): Das senkrechte Absenken auf die
  // Bahn läuft dann teils schneller als der Eilgang. Nur Hinweis – die Einstellung bleibt, wie sie ist.
  {
    const m = res.moves; let pl = 0;
    for (let o = 0; o < m.length; o += STRIDE) if (m[o] === MOVE.PLUNGE && m[o + 4] > pl) pl = m[o + 4];
    const fRef = Math.max(+op.feed || 0, op.finish && +op.finishFeed ? +op.finishFeed : 0);
    if (fRef > 0 && pl > 1.5 * fRef) res.warnings = [...(res.warnings || []), `Eintauchvorschub ${fmtN(pl)} mm/min ist viel höher als der Schnittvorschub ${fmtN(fRef)} mm/min: Das senkrechte Absenken auf die Bahn läuft schneller als das Fräsen. Steht dort mehr Material als erwartet, kann der Fräser brechen. Üblich ist etwa ein Drittel bis die Hälfte des Schnittvorschubs.`];
  }
  // Außen und innen beide aus (Reiter Bereich): Alles ist gesperrt – das klar sagen statt „kein Material“
  if (op.boundary?.inner === false && op.boundary?.outer === false && !res.moves.length) res.warnings = ['Außen und innen sind beide aus (Reiter „Bereich“) – es wird nichts bearbeitet. Mindestens eines einschalten. Zum Abschalten des Schruppens gibt es den Schalter „Schruppen“ im Reiter „Schlichten“.'];
  // gleiche Meldungen (z. B. je Bohrung) zusammenfassen: „… (4×)“
  if (res.warnings?.length) {
    const cnt = new Map();
    for (const w of res.warnings) cnt.set(w, (cnt.get(w) || 0) + 1);
    res.warnings = [...cnt].map(([w, k]) => (k > 1 ? `${w} (${k}×)` : w));
  }
  // Abhebehöhe begrenzt: zur Sicherheit keine Bewegung über die Grenze (darüber ist nie Material – Rohteil und Modell
  // liegen tiefer). Die Bahnen halten sich schon daran; das hier fängt jede Ausnahme ab.
  if (op.liftLimit && res.moves.length) {
    const sh = safeHeight(ctx.stock, ctx.modelBox, op), m = res.moves;
    let clamped = 0;
    for (let o = 0; o < m.length; o += STRIDE) if (m[o + 3] > sh.safeZ + 1e-6) { m[o + 3] = sh.safeZ; clamped++; }
    res.info = Object.assign(res.info || {}, { liftClamped: clamped, liftZ: sh.safeZ });
    if (sh.low) res.warnings = [...(res.warnings || []), `Abhebehöhe ${fmtN(+op.liftMax || 0)} mm ist zu niedrig: Über dem höchsten Punkt von Rohteil und Modell braucht es mindestens den Sicherheitsabstand. Der Fräser hebt deshalb ${fmtN(sh.safeZ - ctx.stock.zmax)} mm über die Rohteil-Oberseite ab.`];
  }
  // gleichmäßige Belastung: Bahn gegen das echte Rohteil (nach den vorherigen Operationen) abfahren und dort langsamer
  // fahren, wo mehr Material steht als eingestellt (nur wenn der Aufrufer das Rohteil mitgibt: cb.load = { stock, material })
  if (cb.load && op.loadLimit !== false && LOAD_TYPES.has(op.type)) {
    if (res.moves.length) applyLoadLimit(ctx, op, tool, res, cb);
    res.info = Object.assign(res.info || {}, { loadChecked: true });   // Ergebnis mit Belastungsprüfung (ältere gelten als veraltet)
  }
  res.stats = pathStats(res.moves, ctx.machine?.rapidFeed || 3000);
  res.calcMs = Date.now() - t0;
  return res;
}

// Arten mit Belastungsbegrenzung (Bohren, Gewinde, Gravieren und Laser nicht: eigene Vorschübe bzw. kein Abtrag)
export const LOAD_TYPES = new Set(['adaptive', 'rest', 'pocket', 'face', 'profile', 'parallel', 'waterline', 'pencil', 'chamfer']);
// Eingestellte Abtragsrate (mm³/min). Schruppen: Zustelltiefe × seitliche Zustellung bzw. Bahnabstand × Vorschub, Kontur:
// Zustelltiefe × Durchmesser (Nut) × Vorschub. Schlichten hat keine eigene Rate: Grenze ist, was der Fräser im Werkstoff beim
// Schruppen verkraftet (Vorschlag aus der Werkstofftabelle) – so bricht er nicht, wo zu viel Rest steht.
export function loadQ3(op, tool, prof, finish = false, material = 'alu') {
  if (!LOAD_TYPES.has(op.type)) return 0;
  const sd = Math.min(+op.stepdown || 0, prof.flute || Infinity), f = +op.feed || 0;
  if (!finish) {
    if (op.type === 'adaptive' || op.type === 'rest') return sd * (+op.optimalLoad || 0) * f;
    if (op.type === 'pocket' || op.type === 'face') return sd * (+op.stepover || 0) * f;
    if (op.type === 'profile') return op.multiDepth === false ? 0 : sd * 2 * prof.R * f;
  }
  const c = suggestCutting(tool, material);
  return c.stepdown * c.optimalLoad * (finish && FIN_FEED_TYPES.has(op.type) && +op.finishFeed ? +op.finishFeed : f);
}
// Nur diese Arten fahren ihren Schlichtgang mit dem eigenen Schlichtvorschub (finishFeed). Parallel, Wasserlinie, Ecken,
// Fase … schlichten mit dem normalen Vorschub – ein dort gespeicherter (unsichtbarer) finishFeed darf nicht als Maßstab
// gelten (15.11.2026: Parallel mit Vorschub 1200 und altem finishFeed 300 wurde 4× zu stark gebremst, bis auf 5 %).
export const FIN_FEED_TYPES = new Set(['adaptive', 'rest', 'pocket']);
const fmtMM3 = (v) => String(Math.round(v * 10) / 10).replace('.', globalThis.FW_DEC === '.' ? '.' : ',');
function applyLoadLimit(ctx, op, tool, res, cb) {
  const n = res.moves.length / STRIDE, S = cb.load.stock.slice(), mat = cb.load.material || 'alu';
  // Fase „Teil gilt als fertig bearbeitet“: Belastung am fertigen Teil messen, nicht am rohen Rohteil
  if (op.type === 'chamfer' && op.assumeMachined !== false && ctx.Hc) for (let k = 0; k < S.length; k++) if (ctx.Hc[k] < S[k]) S[k] = ctx.Hc[k];
  // Schruppen und Schlichten (ggf. mit eigenem Schlichtfräser) getrennt; nur Schlichten: alles Schlichten
  const roughTypes = ['adaptive', 'rest', 'pocket', 'face', 'profile'].includes(op.type);
  let ff = op.rough === false ? 0 : res.info?.finishFrom > 0 ? res.info.finishFrom : roughTypes ? n : 0;
  const ftool = res.info?.finishTool && cb.finishTool ? cb.finishTool : tool;
  let parts = [[0, ff, tool, false], [ff, n, ftool, true]].filter(p => p[1] > p[0]);
  // enge Nuten (Vollnut auf der Mittellinie): eigene Rate = Zustelltiefe in Nuten × Fräser-Ø × Vorschub
  // Rest Bereich für Bereich (opRestIslands): Nuten jeder Insel als eigene Abschnitte (info.slots), sonst bremste die
  // Lastbegrenzung die Nuten ab der zweiten Insel mit der Adaptiv-Rate (Optimale Last statt Fräser-Ø)
  const slots = (res.info?.slots || [[res.info?.slotFrom ?? -1, res.info?.slotTo ?? -1, res.info?.slotStepdown || 0]]).filter(([a, b]) => a >= 0 && b > a && b <= ff).sort((x, y) => x[0] - y[0]);
  if (slots.length) {
    parts = []; let c = 0;
    for (const [a, b, sd] of slots) { if (a > c) parts.push([c, a, tool, false]); parts.push([a, b, tool, false, sd * tool.diameter * (+op.feed || 0)]); c = b; }
    if (ff > c) parts.push([c, ff, tool, false]);
    if (n > ff) parts.push([ff, n, ftool, true]);
  }
  const out = [], sum = { len: 0, worst: 1, addMin: 0, shank: 0 };
  let newFf = -1;
  cb.progress?.(0.99, 'Belastung prüfen …');
  for (const [a, b, t, fin, qSlot] of parts) {
    const prof = toolProfile(t), q = qSlot > 0 ? qSlot : loadQ3(op, t, prof, fin, mat);
    if (fin && a > 0) newFf = out.length / STRIDE;
    // Luftschnitte im Verbindungsvorschub (wie „Feed Optimization“ in Fusion), abschaltbar
    const airF = op.airFeed === false ? 0 : Math.max(+op.feed || 0, +op.linkFeed || linkFeedFor(op.feed));
    // Schlichten und Kontur: „kein Abtrag“ in der Simulation heißt nicht Luft. Der Fräser fährt dort an der fertigen Fläche
    // entlang (Leerdurchgang, schon geschlichtete Wand, Raster-Ungenauigkeit) – bliebe in Wirklichkeit etwas stehen, schnitte
    // er im Eilgangtempo. Schnell nur, was mindestens 0,3 mm frei von jeder Fläche ist. Hauchdünne Reste fahren nur beim
    // Schruppen schnell durch.
    const touchOnly = fin || op.type === 'profile';
    const ll = limitLoad3(ctx.grid, S, res.moves, prof, q, { from: a, to: b, airF, airContact: touchOnly ? 0.3 : 0, airSliver: touchOnly ? 0 : 0.2 });
    for (const v of ll.moves) out.push(v);
    for (const e of ll.events) if (e.type === 'schaft' && e.depth > sum.shank) sum.shank = e.depth;
    if (ll.len > 0) { const pf = fin && FIN_FEED_TYPES.has(op.type) && +op.finishFeed ? +op.finishFeed : +op.feed || 0; sum.fMin = Math.min(sum.fMin ?? Infinity, pf * Math.max(0.05, ll.worst)); }
    sum.len += ll.len; sum.addMin += ll.addMin; sum.worst = Math.min(sum.worst, ll.worst); sum.airLen = (sum.airLen || 0) + ll.airLen; sum.airSaved = (sum.airSaved || 0) + ll.airSaved;
  }
  res.moves = Float64Array.from(out);
  if (newFf >= 0) res.info.finishFrom = newFf;
  res.warnings = res.warnings || [];
  if (sum.len > 1) {
    const fmtLen = (mm) => mm >= 1000 ? `${fmtMM3(mm / 1000)} m` : `${Math.round(mm)} mm`, over = 0.05 / sum.worst;
    res.warnings.push(`Gleichmäßige Belastung: Auf ${fmtLen(sum.len)} Weg steht mehr Material als eingestellt – dort fährt die Maschine langsamer als der eingestellte Vorschub, stellenweise nur ${Math.round(sum.fMin ?? 0)} mm/min (${Math.round(Math.max(0.05, sum.worst) * 100)} %), Laufzeit +${Math.max(1, Math.round(sum.addMin * 1.1))} min.`);
    if (over > 1.2) res.warnings.push(`Gleichmäßige Belastung: Stellenweise steht so viel Material, dass die Last trotzdem bis ${fmtMM3(over)}-fach steigt – dort vorher schruppen (Adaptiv) oder die Einstellungen anpassen.`);
  }
  // gleich mitgemessen: Schaft im Material (Schnitt tiefer als die Schneide lang ist, z. B. an der Rohteilwand am Rand des
  // Bereichs) – sonst sähe man das erst bei „Ergebnis prüfen“
  if (sum.shank > 0.2) res.warnings.push(`Schneide zu kurz: Der Schaft reibt stellenweise bis ${fmtMM3(sum.shank)} mm hoch am Material (Schnitt tiefer als die Schneidenlänge, z. B. an der stehenbleibenden Wand am Rand des Bereichs). Weniger tief fräsen oder einen Fräser mit längerer Schneide nehmen.`);
  res.load = sum;
}

// ---------------------------------------------------------------------------
// Adaptives Ausräumen

// Rechteckiger Ausschnitt eines Rasterfelds (cr: { nx des ganzen Rasters, i0, j0, grid des Ausschnitts }) und zurück
function cropGrid(A, cr) {
  const sg = cr.grid, o = new A.constructor(sg.n);
  for (let j = 0; j < sg.ny; j++) o.set(A.subarray((cr.j0 + j) * cr.nx + cr.i0, (cr.j0 + j) * cr.nx + cr.i0 + sg.nx), j * sg.nx);
  return o;
}
function uncropGrid(sub, cr, A) {
  const sg = cr.grid;
  for (let j = 0; j < sg.ny; j++) A.set(sub.subarray(j * sg.nx, (j + 1) * sg.nx), (cr.j0 + j) * cr.nx + cr.i0);
}
const opR0 = (op) => Object.assign({}, op, { finish: false });
// Bereichsmaske mit einer zweiten verschneiden (null = keine Einschränkung)
function andMask(a, b, n) {
  if (!b) return a;
  if (!a) return b;
  const m = new Uint8Array(n); for (let k = 0; k < n; k++) m[k] = a[k] && b[k] ? 1 : 0;
  return m;
}
// Restmaterial in getrennten Bereichen (Inseln, Nutzerwunsch 03.12.2026: „wenn sie einen Bereich anfängt, den zu Ende
// machen und dann zum nächsten“): Sonst schruppt das Adaptiv Ebene für Ebene und springt auf jeder Ebene zwischen allen
// Restbereichen hin und her. Inseln = einzelne Reststücke (erreichbar ohne Aufmaß, wie beim Schlichten), jede mit den
// Fräsermitten, die ihr am nächsten liegen (islandMask). Jede Insel wird ganz geschruppt (nächste zuerst), danach einmal
// geschlichtet (finishPass arbeitet selbst Bereich für Bereich nach unten). Erste Fassung (Inseln nur, wo der Rest mehr
// als 2 · (2R + h) auseinander liegt) verschmolz am Schriftzug fast alles zu einem Bereich; nur ein Ring R + h um den Rest
// war schlechter (kein Platz zum Einfahren: mehr Weg), eine erzwungene Insel-Reihenfolge beim Schlichten auch.
async function opRestIslands(ctx, op, tool, Sin, cb) {
  if (!op.restFromPrevious || ctx.CL || op.rough === false || ctx.islandMask || ctx.extraFloor || ctx.noMat) return null;
  const g = ctx.grid, n = g.n, h = g.h, nx = g.nx, ny = g.ny;
  const prof = toolProfile(tool), R = prof.R;
  const sa = Math.max(0, +op.stockAxial || 0);
  // Erreichbarkeit ohne Aufmaß (wie das Schlichten): auch der Rest, den erst die Schlichtbahn an der Wand nimmt, gehört
  // zu einer Insel – sonst kamen diese Wandstücke zuletzt verstreut über alle Inseln
  const CL = cachedCL(ctx, 'c', tool, prof, 0, 0);
  const restMin = Math.max(0.02, sa + Math.max(0, +op.minThickness || 0));
  const hts = heights(ctx, op);
  // tiefste Spitze über jeder Zelle (Minimum der Fräsermitten im Radius) und Einflussbereich der erlaubten Mitten
  const neg = new Float32Array(n); for (let k = 0; k < n; k++) neg[k] = -CL[k];
  const reach = diskMax(neg, nx, ny, R / h + 0.5);
  const cm = centerMask(op.boundary, g, ctx.meshPos, R);
  // nur Rest, in den der Fräser von einer erlaubten Mitte aus wirklich schneidet (bis R − h/2): Rohteil knapp außerhalb
  // einer gezeichneten Grenze (Abstand R … R + h) verband sonst alle Ecken einer Tasche zu einem Stück (test.fwk: 4 Ecken
  // über den Randstreifen = 1 Stück → Ebene für Ebene alle Ecken statt Ecke für Ecke)
  const dC = cm ? edt(cm, nx, ny) : null, rIn = Math.max(0, R / h - 0.5) ** 2;
  const M = new Uint8Array(n), Hc = ctx.Hc, Hk = ctx.Hk || ctx.Hc;
  let cntM = 0;
  for (let k = 0; k < n; k++) {
    const s = Sin[k];
    if (s > Math.max(Hc[k], Hk[k]) + restMin && s > -reach[k] + restMin && s > hts.bottom + 1e-3 && (!dC || dC[k] <= rIn)) { M[k] = 1; cntM++; }
  }
  if (!cntM) return null;
  // Reststücke: Rest, der näher als R beieinander liegt, gehört zusammen. Sind es zu viele für die Rechenzeit (jedes
  // Stück rechnet das Adaptiv einmal), wächst der Abstand. Bereich der Fräsermitten: Zellen bis 2R + h vom Rest, jede
  // Zelle beim nächstgelegenen Stück (Ausbreitung von allen Stücken zugleich) – ein Stück endet also zwischen zwei Resten
  // in der Mitte. Das Adaptiv sieht seine Fläche als gewöhnliche Bereichsgrenze; Material eines anderen Stücks, das es
  // dabei schon mitnimmt, fehlt dort später einfach (Rohteil läuft durch).
  const dM = edt(M, nx, ny), rZ = ((2 * R + h) / h) ** 2;
  const nb = (k, f) => { const i = k % nx, j = (k / nx) | 0; if (i > 0) f(k - 1); if (i < nx - 1) f(k + 1); if (j > 0) f(k - nx); if (j < ny - 1) f(k + nx); };
  let lab, nIsl = 0;
  for (let rad = R / 2; ; rad *= 2) {
    const rC = (rad / h + 0.5) ** 2;
    lab = new Int32Array(n).fill(-1); nIsl = 0;
    const st = [];
    for (let k0 = 0; k0 < n; k0++) {
      if (!M[k0] || lab[k0] >= 0) continue;
      lab[k0] = nIsl; st.push(k0);
      while (st.length) { const k = st.pop(); nb(k, (q) => { if (lab[q] < 0 && dM[q] <= rC) { lab[q] = nIsl; st.push(q); } }); }
      nIsl++;
    }
    if (nIsl <= 40 || rad > 2 * R + h) break;
  }
  // Krümel (wenige Zellen, z. B. am Rand einer gezeichneten Grenze) sind kein eigener Bereich: zum nächsten großen Stück
  // (sonst eigene Anfahrt je Krümel; test.fwk-Nachbau: 4 Ecken + 2 Krümel mit 5 und 10 Zellen)
  if (nIsl > 1) {
    const minC = Math.max(4, Math.ceil(0.05 * (R / h) ** 2)), cnt = new Float64Array(nIsl), sx = new Float64Array(nIsl), sy = new Float64Array(nIsl);
    for (let k = 0; k < n; k++) { const l = lab[k]; if (l >= 0 && M[k]) { cnt[l]++; sx[l] += k % nx; sy[l] += (k / nx) | 0; } }
    const big = []; for (let l = 0; l < nIsl; l++) if (cnt[l] >= minC) big.push(l);
    if (big.length && big.length < nIsl) {
      const map = new Int32Array(nIsl);
      for (let l = 0; l < nIsl; l++) {
        if (cnt[l] >= minC) { map[l] = big.indexOf(l); continue; }
        const x = sx[l] / Math.max(1, cnt[l]), y = sy[l] / Math.max(1, cnt[l]);
        let bi = 0, bd = Infinity; for (let b = 0; b < big.length; b++) { const L = big[b], d = (sx[L] / cnt[L] - x) ** 2 + (sy[L] / cnt[L] - y) ** 2; if (d < bd) { bd = d; bi = b; } }
        map[l] = bi;
      }
      for (let k = 0; k < n; k++) if (lab[k] >= 0) lab[k] = map[lab[k]];
      nIsl = big.length;
    }
  }
  if (nIsl < 2) return null;
  // Fläche der Fräsermitten aufteilen: Ausbreitung von allen Stücken zugleich (Breitensuche), nur bis 2R + h vom Rest
  { let fr = []; for (let k = 0; k < n; k++) if (lab[k] >= 0) fr.push(k);
    while (fr.length) { const nx2 = []; for (const k of fr) nb(k, (q) => { if (lab[q] < 0 && dM[q] <= rZ) { lab[q] = lab[k]; nx2.push(q); } }); fr = nx2; } }
  const isl = Array.from({ length: nIsl }, () => ({ cells: [], sx: 0, sy: 0, m: 0 }));
  for (let k = 0; k < n; k++) { const l = lab[k]; if (l < 0) continue; const it = isl[l]; it.cells.push(k); if (M[k]) { it.sx += k % nx; it.sy += (k / nx) | 0; it.m++; } }
  if (isl.length < 2) return null;
  // Reihenfolge: links unten anfangen, dann immer die nächste Insel (Schwerpunkt des Rests)
  for (const it of isl) { it.x = g.x0 + (it.sx / it.m + 0.5) * h; it.y = g.y0 + (it.sy / it.m + 0.5) * h; }
  const order = [];
  { let cur = isl.reduce((a, b) => (b.x + b.y < a.x + a.y ? b : a)); const left = new Set(isl);
    while (cur) { order.push(cur); left.delete(cur); let best = null, bd = Infinity; for (const o of left) { const d = Math.hypot(o.x - cur.x, o.y - cur.y); if (d < bd) { bd = d; best = o; } } cur = best; } }
  const maskOf = (it) => { const m = new Uint8Array(n); for (const k of it.cells) m[k] = 1; return m; };
  const parts = [], warnings = [], info = { levels: 0, levelsDone: 0, passes: 0, reused: 0, cleanups: 0, helixSkipped: 0, simEvents: [], islands: isl.length, slots: [], slotFrom: -1, slotTo: -1, slotLen: 0, slotStepdown: 0 };
  let S = Sin.slice(), N = 0;
  const total = order.length + (op.finish ? 1 : 0);
  const sub = (i) => Object.assign({}, cb, { progress: cb.progress ? (f, t) => cb.progress((i + Math.max(0, Math.min(1, f))) / total, i < order.length ? `Bereich ${i + 1}/${order.length}: ${t || ''}` : t) : undefined });
  // Werkzeug-Höhenkarten gelten für alle Inseln (sonst rechnete jede Insel sie neu)
  if (!ctx.clCache) ctx.clCache = new Map();
  // Jede Insel rechnet nur ihren Ausschnitt (Rechteck um ihre Fräsermitten + Fräserradius + Rand): Das Adaptiv geht je
  // Ebene über das ganze Raster – mit vielen Inseln rechnete der Rest sonst 27 statt 11 s. Innen/außen-Regel (Flutung vom
  // Rasterrand) hinge vom Ausschnitt ab: dann im Ganzen.
  // Rand: Fräserkreis und die Verlängerung enger Nuten über die Insel hinaus (slotPass: bis R + h + 0,1 hinter den Rest)
  const side = sideRule(op.boundary, ctx.stock.zmax), mg = Math.ceil((2 * R + 2 * h + 0.2) / h) + 3;
  // Bereich (gezeichnet/Flächen) auf dem ganzen Raster in die Inselmaske: im Ausschnitt fehlte sonst eine Grenze, die
  // außerhalb liegt (Abstand nach innen schrumpft nur an Grenzen im Raster) – der Ausschnitt rechnet ohne eigene Formen
  const opCrop = Object.assign({}, opR0(op), { boundary: Object.assign({}, op.boundary, { shapes: [], faces: [], facesEx: [] }) });
  const islCtx = (it) => {
    const mask = maskOf(it);
    if (cm) for (let k = 0; k < n; k++) if (!cm[k]) mask[k] = 0;
    if (!side.all) return { c: Object.assign({}, ctx, { islandMask: mask }), cr: null, op: opR0(op) };
    let i0 = nx, i1 = -1, j0 = ny, j1 = -1;
    for (const k of it.cells) { const i = k % nx, j = (k / nx) | 0; if (i < i0) i0 = i; if (i > i1) i1 = i; if (j < j0) j0 = j; if (j > j1) j1 = j; }
    i0 = Math.max(0, i0 - mg); j0 = Math.max(0, j0 - mg); i1 = Math.min(nx - 1, i1 + mg); j1 = Math.min(ny - 1, j1 + mg);
    const cr = { ctx, nx, i0, j0, grid: new Grid(g.x0 + i0 * h, g.y0 + j0 * h, h, i1 - i0 + 1, j1 - j0 + 1) };
    const c = Object.assign({}, ctx, { grid: cr.grid, Hc: cropGrid(ctx.Hc, cr), Hk: ctx.Hk ? cropGrid(ctx.Hk, cr) : null, islandMask: cropGrid(mask, cr),
      clCache: new Map(), crop: cr, holeMask: null, holeBase: null, holeCtx: null, mq: null, mqS: null, mqCache: null });
    return { c, cr, op: opCrop };
  };
  const add = (r, cr = null) => {
    parts.push(r.moves);
    for (const w of r.warnings || []) warnings.push(w);
    if (r.info?.simEvents) for (const e of r.info.simEvents) info.simEvents.push(e);
    if (cr) uncropGrid(r.Sout, cr, S); else S = r.Sout;
    N += r.moves.length / STRIDE;
  };
  for (let i = 0; i < order.length; i++) {
    const { c, cr, op: oi } = islCtx(order[i]);
    const r = await opAdaptive(c, oi, tool, cr ? cropGrid(S, cr) : S, sub(i));
    const ri = r.info || {};
    info.levels = Math.max(info.levels, ri.levels || 0); info.levelsDone += ri.levelsDone || 0; info.passes += ri.passes || 0;
    info.reused += ri.reused || 0; info.cleanups += ri.cleanups || 0; info.helixSkipped += ri.helixSkipped || 0;
    if (ri.slotFrom >= 0 && ri.slotTo > ri.slotFrom) {
      info.slots.push([N + ri.slotFrom, N + ri.slotTo, ri.slotStepdown || 0]); info.slotLen += ri.slotLen || 0;
      if (info.slotFrom < 0) { info.slotFrom = N + ri.slotFrom; info.slotTo = N + ri.slotTo; info.slotStepdown = ri.slotStepdown; }
    }
    add(r, cr);
  }
  info.finishFrom = -1; info.finishLevels = 0; info.finishTool = null;
  if (op.finish && N) {
    // op unverändert (nicht rough: false): „Bohrungen ignorieren“ beim Schlichten und die Dickengrenze hängen am Schruppen
    const ff = N;
    const r = await finishOnly(Object.assign({}, ctx, { restSin: Sin }), op, tool, S, sub(order.length));
    info.finishLevels = r.info?.finishLevels || 0;
    if (r.info?.finishTool) info.finishTool = r.info.finishTool;
    add(r);
    if (N > ff) {
      info.finishFrom = ff;
      // gleicher Fräser, andere Drehzahl: Drehzahlwechsel am Übergang (wie runFinish im Ganzen)
      const rpmF = +op.finishRpm > 0 ? +op.finishRpm : +op.rpm;
      if (!info.finishTool && rpmF !== +op.rpm) {
        const roughEnd = (() => { let c = 0; for (const a of parts) { if (c + a.length / STRIDE >= ff) return a.subarray((ff - c - 1) * STRIDE, (ff - c) * STRIDE); c += a.length / STRIDE; } return null; })();
        if (roughEnd) { const sp = Float64Array.of(MOVE.SPINDLE, roughEnd[1], roughEnd[2], roughEnd[3], rpmF); let c = 0, at = 0; for (; at < parts.length; at++) { c += parts[at].length / STRIDE; if (c >= ff) break; } parts.splice(at + 1, 0, sp); N++; }
      }
    }
  }
  // Hinweise der Inseln zusammenfassen: gleiche Art (Zahlen weggelassen) nur einmal, die mit der größten ersten Zahl
  const num = (w) => { const m = String(w).match(/\d+(?:[.,]\d+)?/); return m ? parseFloat(m[0].replace(',', '.')) : 0; };
  const groups = new Map();
  for (const w of warnings) { if (N && /nichts zu tun|nichts mehr zu tun/.test(String(w))) continue; const key = String(w).replace(/\d+(?:[.,]\d+)?/g, '#'); const o = groups.get(key); if (!o) groups.set(key, { w, sum: num(w), n: 1 }); else { if (num(w) > num(o.w)) o.w = w; o.sum += num(w); o.n++; } }
  // Flächen („etwa 31 mm²“) über alle Inseln zusammenzählen
  const fmtN = (v) => String(Math.round(v)).replace('.', ',');
  const merged = [...groups.values()].map(o => o.n > 1 && /^(Etwa|Restmaterial bleibt stehen \(etwa) \d+ mm²/.test(String(o.w)) ? String(o.w).replace(/\d+(?:[.,]\d+)?(?= mm²)/, fmtN(o.sum)) : o.w);
  const moves = new Float64Array(N * STRIDE); { let o = 0; for (const a of parts) { moves.set(a, o); o += a.length; } }
  return { moves, warnings: merged, Sout: S, info };
}

async function opAdaptive(ctx, op, tool, Sin, cb) {
  if (op.rough === false) return finishOnly(ctx, op, tool, Sin, cb);
  const g = ctx.grid, h = g.h, n = g.n;
  const prof = toolProfile(tool);
  const R = prof.R;
  const warnings = [];
  const S = Sin.slice();
  const hts = heights(ctx, op);
  cb.progress?.(0.02, 'Werkzeugform auf Modell absenken …');
  // ctx.CL: fertige Werkzeug-Höhenkarte (4-Achs abgewickelt: exakt je Drehwinkel gerechnet)
  let CL = ctx.CL || cachedCL(ctx, 'k', tool, prof, Math.max(0, +op.stockRadial || 0), Math.max(0, +op.stockAxial || 0));
  // zusätzliche Untergrenze je Zelle (z. B. Spannmutter muss über dem Material bleiben – 4-Achs-Schruppen)
  if (ctx.extraFloor) { CL = CL.slice(); const F = ctx.extraFloor; for (let k = 0; k < CL.length; k++) if (F[k] > CL[k]) CL[k] = F[k]; }
  const cmask = andMask(centerMask(op.boundary, g, ctx.meshPos, R), ctx.islandMask, n);
  const step = Math.min(+op.stepdown || prof.flute, prof.flute);
  if (+op.stepdown > prof.flute + 1e-6) warnings.push(`Zustelltiefe auf Schneidenlänge ${prof.flute} mm begrenzt.`);
  // ebene Flächen bis hinunter zur Unterkante: liegt die Unterkante genau auf einem Boden, steht dessen Ebene um das Aufmaß
  // unten darüber (sonst hätte die unterste Ebene keine erlaubte Werkzeugmitte und der Boden bliebe eine Zustellung hoch stehen)
  const extra = op.flatDetect ? flatLevels(ctx.Hc, g, hts.bottom - Math.max(0, +op.stockAxial || 0), hts.top, Math.max(20, Math.PI * (R / h) * (R / h) * 0.25)).map(z => z + Math.max(0, +op.stockAxial || 0)) : [];
  const side = sideRule(op.boundary, ctx.stock.zmax);
  // Schicht über dem Modell nicht beim 4-Achs-Schruppen (3+1: rundes Rohteil; abgewickelt: ctx.CL)
  const levels = flatAfterNext(withLimits(adaptiveLevels(hts.top, hts.bottom, step, extra, !!op.evenStepdown, op.noTopBand || ctx.CL ? null : modelTopIn(CL, cmask), op.noTopBand || ctx.CL ? 0 : Math.max(0, +op.fineStepdown || 0)), side.limits, hts));
  let reused = 0;
  const pb = new PathBuilder();
  const lift = new LiftMap(g, CL, R);
  // vorsichtiges Rohteil-Raster für Eilgang/Einfahren (Zelle erst frei, wenn ganz abgetragen)
  const Sc = Sin.slice(), simC = new StockSim(g, Sc, prof, { shrink: 0.71 });
  const mv = new Mover(pb, op, hts, lift, S, g, R, ctx.Hc);
  // Einfahrhöhe (Eilgang hinunter) mit dem vorsichtigen Raster – außer der Aufrufer prüft jede Bewegung danach selbst
  // exakt (4-Achs abgewickelt: Eilgang mit Materialkontakt wird dort zum Eintauchen mit Vorschub)
  if (!ctx.exactEnter) mv.Sc = Sc; else mv.exact = true;
  if (op.retractMode !== 'full' && +op.maxStayDown > 0) mv.enableStay(CL, ctx.machine?.rapidFeed || 3000, +op.linkFeed || +op.feed, Math.max(0, +op.stockRadial || 0) >= 0.75 * h, cmask);
  const sim = new StockSim(g, S, prof);
  lift.track(sim);   // Abhebe-Karte nur dort neu, wo die Simulation Material abgetragen hat
  const W = (fx) => g.x0 + fx * h, Wy = (fy) => g.y0 + fy * h;
  const tolC = Math.max(0.001, +op.tolerance || 0.01) / h;
  // Bögen der Bahn fein abtasten (Sehnenfehler 0,0015 mm): rund statt eckig, im G-Code als G2/G3
  const sagC = 0.0015 / h;
  const climb = op.climb !== false;
  let simPos = null, levelsDone = 0, passes = 0, unreachCells = 0, matCells = 0, cleanups = 0, vertPlunges = 0, frayed = 0;
  let restDropped = 0;
  const minTh = Math.max(0, +op.minThickness || 0);
  const minH = Math.max(0.005, +op.minHeight || 0);
  // Rest (vom bearbeiteten Rohteil aus): „Rest ignorieren unter“ (minThickness) gilt auch für die Dicke – Material ist
  // nur, was mehr als Aufmaß + diesen Wert über dem Modell steht. Sonst nahm die Restbearbeitung z. B. das Bodenaufmaß
  // der vorigen Operation (0,1) bis aufs eigene (0,05) ab: Hunderte Mini-Stücke über den Buchstaben, Verbindungen
  // dazwischen (Nutzermeldung 02.12.2026: 247 Stücke à 0,06 mm, „unnötige grüne Linien“). Die Breite prüft openMask.
  const restMin = op.restFromPrevious && !ctx.CL ? Math.max(0.02, Math.max(0, +op.stockAxial || 0) + minTh) : 0;
  // ebenso über der Ebene: dünner als „Rest ignorieren unter“ (z. B. 0,05 über dem Aufmaß einer Oberseite) ist kein Rest
  // Modellhöhe dafür: die höhere aus Zellmitte und ganzer Zelle (Hk) – an Kanten liegt die Zellmitte unten, der Rand der
  // Zelle schon auf dem Teil; dort „steht“ im Raster Material, das kein Fräser erreicht (leere Mini-Stücke)
  const restTop = restMin ? (ctx.Hk ? ctx.Hc.map((v, k) => Math.max(v, ctx.Hk[k])) : ctx.Hc) : null;
  // ctx.noMat: Zellen, deren Material hier nie bearbeitet wird (4-Achs: Reste über der Schicht, die der Fräser nicht berührt)
  const noMat = ctx.noMat || null;   // dünnere Reste über einer Ebene gelten als frei (4-Achs: nach anderem Schruppen)
  const helixR = Math.max(0, (+op.helixDiameter || 0) / 2), helixRMin = Math.max(0, (+op.helixMinDiameter || 0) / 2);
  const rampTan = Math.tan(Math.max(0.5, Math.min(45, +op.rampAngle || 2)) * Math.PI / 180);
  // Einfahren ins Material nie mit Verbindungs- oder Eilganggeschwindigkeit bis direkt an die Kante: Das echte Rohteil
  // ist nie ganz genau so hoch/breit wie gerechnet (gesägt, angetastet). Die letzten approachZ mm über der Oberkante (Helix,
  // Rampe; an der rohen Rohteil-Oberseite mehr als über schon gefrästen Flächen) und die letzten approachXY mm vor dem
  // Material (Eilgang/Verbindung auf Schnitthöhe) mit Vorschub.
  const approachZ = (zTop) => Math.min(hts.clr, zTop >= ctx.stock.zmax - 0.01 ? 0.5 : 0.15), approachXY = 0.5;
  let helixSkipped = 0;
  if (!prof.centerCutting && op.allowPlunge) warnings.push('Werkzeug schneidet nicht über Mitte: senkrechtes Eintauchen vermeiden.');

  // --- Phase 1: je Ebene erlaubte Werkzeugmitten (A) und Material (M). Beides hängt nur vom
  // Eingangs-Rohteil ab (darüberliegende Ebenen schneiden nie tiefer als ihre eigene Höhe),
  // deshalb lassen sich die Ebenen unabhängig – auch parallel – berechnen.
  const rr = Math.max(0, R / h - 1.2) ** 2;
  const tasks = [];
  const sideAll = side.all;
  // Zusatzebene: Werkzeugmitten, die erst auf dieser Höhe (nicht auf der nächsten regulären Ebene) hinkommen –
  // und nur dort, wo das Werkzeug wirklich über der ebenen Fläche steht. Sonst entstünden an schrägen oder runden
  // Kanten schmale Ringe, die einzeln angefahren werden müssten.
  const axF = Math.max(0, +op.stockAxial || 0);
  function flatSeeds(A, lv) {
    // Schicht über dem Modell (band): alle Werkzeugmitten, die bei der nächsten Ebene nicht erlaubt sind (über dem Modell)
    if (lv.band) { const fl = new Uint8Array(n); for (let k = 0; k < n; k++) if (A[k] && !(CL[k] <= lv.zNext + 1e-4)) fl[k] = 1; return fl; }
    const face = new Uint8Array(n), zf = lv.z - axF;
    for (let k = 0; k < n; k++) if (Math.abs(ctx.Hc[k] - zf) < 0.006) face[k] = 1;
    const dF = edt(face, g.nx, g.ny), lim = (R / h + 1) ** 2;
    const fl = new Uint8Array(n);
    for (let k = 0; k < n; k++) if (A[k] && !(CL[k] <= lv.zNext + 1e-4) && dF[k] <= lim) fl[k] = 1;
    return fl;
  }
  const leftMask = new Uint8Array(n), tightMask = new Uint8Array(n), axTight = Math.max(0, +op.stockAxial || 0);
  for (let li = 0; li < levels.length; li++) {
    const lv = levels[li], z = lv.z;
    cb.progress?.(0.03 + 0.07 * li / levels.length, `Ebenen vorbereiten ${li + 1}/${levels.length}`);
    const A = new Uint8Array(n);
    let cntA = 0;
    for (let k = 0; k < n; k++) { const a = CL[k] <= z + 1e-4 && (!cmask || cmask[k]) ? 1 : 0; A[k] = a; cntA += a; }
    if (!side.all) cntA = filterRule(A, ctx.Hc, g, z, side, CL, R);
    if (!cntA) continue;
    let reach;
    if (lv.flat) {
      // nur der Boden der ebenen Fläche: Positionen, die bei der nächsten Ebene nicht erlaubt sind
      const fl = flatSeeds(A, lv);
      let cf = 0; for (let k = 0; k < n; k++) cf += fl[k];
      if (!cf) continue;
      reach = edt(fl, g.nx, g.ny);
    } else reach = edt(A, g.nx, g.ny);
    let M = new Uint8Array(n);
    let cntM = 0;
    for (let k = 0; k < n; k++) { const m = (Sin[k] > z + (restMin ? Math.max(minH, minTh) : minH) && reach[k] <= rr && !(noMat && noMat[k]) && !(restMin && !(Sin[k] > restTop[k] + restMin))) ? 1 : 0; M[k] = m; cntM += m; }
    if (!cntM) continue;
    if (minTh > 0) { M = openMask(M, g, minTh / 2 / h); cntM = 0; for (let k = 0; k < n; k++) cntM += M[k]; if (!cntM) continue; }
    if (lv.flat) {
      // Zusatzebene für eine ebene Fläche: Sie räumt nur ihre Fläche (M). Übriges Material über dieser Höhe steht
      // noch (die nächste reguläre Ebene liegt tiefer) – es ist Hindernis, keine Luft. Sonst setzt der Fräser dort an
      // und sticht senkrecht ins volle Material.
      const O = new Uint8Array(n); let co = 0;
      const farR = (R / h + 1) ** 2;   // außerhalb der Reichweite der Flächen-Werkzeugmitten: bleibt auf dieser Ebene stehen
      // Die Zusatzebene läuft erst nach der regulären Ebene darunter (zNext): was die schon abgetragen hat, ist frei.
      let nextReach = null;
      if (isFinite(lv.zNext)) {
        const An = new Uint8Array(n);
        for (let k = 0; k < n; k++) An[k] = CL[k] <= lv.zNext + 1e-4 && (!cmask || cmask[k]) ? 1 : 0;
        if (!side.all) filterRule(An, ctx.Hc, g, lv.zNext, side, CL, R);
        nextReach = edt(An, g.nx, g.ny);
      }
      const rNext = (R / h - 1.2) ** 2;
      for (let k = 0; k < n; k++) if (Sin[k] > z + 0.005 && !M[k] && reach[k] > farR && !(nextReach && nextReach[k] <= rNext)) { O[k] = 1; co++; }
      if (co) {
        const dO = edt(O, g.nx, g.ny), lim = (R / h + 0.5) ** 2;
        for (let k = 0; k < n; k++) if (A[k] && dO[k] <= lim) { A[k] = 0; cntA--; }
        if (cntA <= 0) continue;
      }
    }
    const prev = tasks[tasks.length - 1];
    // gleiche Kontur und gleiches Material wie die Ebene darüber -> Bahnen eine Etage tiefer übernehmen
    const same = prev && equalU8(A, prev.A) && equalU8(M, prev.M);
    tasks.push({ li, lv, A: same ? prev.A : A, M: same ? prev.M : M, reuseOf: same ? (prev.reuseOf ?? tasks.length - 1) : null });
  }
  // --- Phase 2: 2D-Bahnen je eindeutiger Ebene (parallel, falls ein Rechner-Pool vorhanden ist)
  const params = { nx: g.nx, ny: g.ny, R: R / h, load: Math.max(0.01, +op.optimalLoad) / h, climb,
    helixR: helixR / h, helixRMin: helixRMin / h, allowPlunge: !!op.allowPlunge, slot: !!op.slotThrough, maxStayDown: Math.max(0, +op.maxStayDown || 0) / h, start: null };
  const unique = tasks.filter(t => t.reuseOf === null);
  // Abheben kostet etwa hoch bis über Rohteil/Modell und wieder runter (in Feinzellen) – für die Wahl „unten bleiben“
  const zClear = Math.max(ctx.stock.zmax, ctx.modelBox.zmax) + hts.clr;
  const liftCostAt = (z) => Math.max(0, 2 * (zClear - z)) / h;
  reused = tasks.length - unique.length;
  let solved;
  const solve = ctx.solveAdaptive || (ctx.pool ? (t, p, d) => ctx.pool.map('adaptive', {}, p, t, d) : null);
  if (solve && unique.length > 1) {
    solved = await solve(unique.map(t => ({ A: t.A, M: t.M, liftCost: liftCostAt(t.lv.z) })), params, (d) => cb.progress?.(0.1 + 0.6 * d / unique.length, `Bahnen ${d}/${unique.length} Ebenen (parallel)`));
  } else {
    solved = [];
    for (let i = 0; i < unique.length; i++) {
      cb.progress?.(0.1 + 0.6 * i / unique.length, `Bahnen Ebene ${i + 1}/${unique.length}`);
      solved.push(adaptiveClear(Object.assign({}, params, { A: unique[i].A, M: unique[i].M, liftCost: liftCostAt(unique[i].lv.z) })));
    }
  }
  unique.forEach((t, i) => { t.res = solved[i]; });
  for (const r of solved) {
    for (const w of r.warnings) if (!warnings.includes(w)) warnings.push(w);
    passes += r.passes || 0;
    unreachCells += r.remainingCells || 0; matCells += r.initialCells || 0;
  }
  // --- Phase 3: Bahnen in 3D erzeugen und Rohteil nachführen (der Reihe nach)
  for (let ti = 0; ti < tasks.length; ti++) {
    const task = tasks[ti], lv = task.lv, z = lv.z, A = task.A;
    // Rasterpunkt (Zellkoordinaten) zulässig – wie bei der Glättung: alle vier umliegenden Zellen erlaubt
    const okA = (x, y) => { const i0 = Math.floor(x - 0.5), j0 = Math.floor(y - 0.5); if (i0 < 0 || j0 < 0 || i0 + 1 >= g.nx || j0 + 1 >= g.ny) return false; const q = j0 * g.nx + i0; return !!(A[q] && A[q + 1] && A[q + g.nx] && A[q + g.nx + 1]); };
    cb.progress?.(0.7 + 0.28 * ti / tasks.length, `Ebene ${ti + 1}/${tasks.length}  Z=${z.toFixed(2)}${lv.flat ? ' (ebene Fläche)' : ''}`);
    const segs = (task.reuseOf === null ? task.res : tasks[task.reuseOf].res).segs;
    lift.setStock(S);
    const mark = pb.n;
    const startPos = pb.hasPos ? pb.pos : null;
    let firstInLevel = true;
    // Rohteil laufend nachführen, damit Anfahrhöhen den aktuellen Stand kennen
    let simIdx = mark, simCur = startPos;
    const flushSim = () => {
      if (pb.n <= simIdx) return;
      const st0 = simCur || [pb.buf[simIdx * STRIDE + 1], pb.buf[simIdx * STRIDE + 2], hts.safeZ]; simC.run(pb.buf.subarray(simIdx * STRIDE, pb.n * STRIDE), st0); simCur = sim.run(pb.buf.subarray(simIdx * STRIDE, pb.n * STRIDE), st0);
      simIdx = pb.n;
    };
    // Zickzack-Rampe: von der aktuellen Lage über q[0] schräg vor und zurück entlang der Bahn q (Weltpunkte)
    // bis auf z eintauchen, endet wieder über q[0] auf z. false, wenn die Bahn dafür zu kurz ist.
    const zigzagIn = (q, z) => {
      let Lp = 0; for (let i = 1; i < q.length; i++) Lp += Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]);
      const Lr = Math.min(Lp * 0.9, 4 * R);
      if (Lr < R) return false;
      const [x, y] = q[0], ze = mv.enterHeight(x, y, z);
      const fw = [[x, y, 0]]; let acc = 0;
      for (let i = 1; i < q.length && acc < Lr; i++) {
        const d = Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]);
        if (acc + d >= Lr) { const t = (Lr - acc) / d; fw.push([q[i - 1][0] + (q[i][0] - q[i - 1][0]) * t, q[i - 1][1] + (q[i][1] - q[i - 1][1]) * t, Lr]); acc = Lr; break; }
        acc += d; fw.push([q[i][0], q[i][1], acc]);
      }
      // Material, das die Rampe wirklich schneidet: Rohteil (aktueller Stand) deutlich innerhalb des Fräserkreises entlang
      // der Rampenstrecke. Was den Fräser nur am Rand berührt (Wand daneben, Rest außerhalb des Bereichs), zählt nicht –
      // sonst begänne die Rampe hoch über schon Freigeräumtem und führe minutenlang schräg durch die Luft.
      let zTop = NEG;
      const topAt = (px, py) => { const v = ctx.Hc ? materialTop(S, ctx.Hc, g, px, py, R - h) : localMax(S, g, px, py, R - 2 * h); if (v > zTop) zTop = v; };
      for (let i = 0; i < fw.length; i++) {
        if (!i) { topAt(fw[0][0], fw[0][1]); continue; }
        const [ax, ay] = fw[i - 1], [bx, by] = fw[i], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (0.5 * R)));
        for (let s = 1; s <= n; s++) topAt(ax + (bx - ax) * s / n, ay + (by - ay) * s / n);
      }
      const zt = Math.max(z, zTop);
      mv.transit(x, y, ze, ze);
      const back = fw.slice(0, -1).reverse();
      const zAir0 = ze - hts.clr + approachZ(ze - hts.clr), airFeed = Math.max(+op.rampFeed || 0, +op.linkFeed || +op.feed || 0);
      const zAir = Math.min(zAir0, zt + approachZ(zt));
      // bis knapp über das geschnittene Material senkrecht absenken: durch schon Freigeräumtes (höchstens Berührung am
      // Fräserrand), daher kein Eintauchen, sondern Verbindung mit Rampenvorschub
      if (zAir < zAir0 - 1e-6) {
        if (pb.z > zAir0 + 1e-6) pb.push(MOVE.LINK, x, y, zAir0, airFeed);
        if (!(zTop > z + 0.05)) { pb.push(MOVE.LINK, x, y, z, op.rampFeed); return true; }
        pb.push(MOVE.LINK, x, y, zAir, op.rampFeed);
      }
      let zc = pb.z, guard = 0;
      while (zc > z + 1e-6 && guard++ < 2000) {
        for (const leg of [fw.slice(1), back]) {
          let prevS = leg === back ? fw[fw.length - 1][2] : 0;
          // oberhalb der Materialoberkante (Einfahrhöhe − Sicherheitsabstand) ist frei: dort Verbindungsvorschub
          for (const [px, py, sv] of leg) { zc = Math.max(z, zc - Math.abs(sv - prevS) * rampTan); prevS = sv; if (zc > zAir) pb.push(MOVE.LINK, px, py, zc, airFeed); else pb.push(MOVE.RAMP, px, py, zc, op.rampFeed); }
        }
      }
      return true;
    };
    // Verbindung zulässig, wenn sie im erlaubten Bereich bleibt (Werkzeugmitte). Enge Bereiche fransen im Raster
    // aus (Löcher von 1–2 Zellen); dort reicht eine erlaubte Zelle in der Nähe, solange das Aufmaß das abdeckt.
    const lenient = Math.max(0, +op.stockRadial || 0) >= 0.75 * h;
    const okSeg = (ax, ay, bx, by) => {
      const ns = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.5));
      for (let t = 0; t <= ns; t++) {
        const x = ax + (bx - ax) * t / ns, y = ay + (by - ay) * t / ns, i = Math.floor(x), j = Math.floor(y);
        if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) return false;
        if (A[j * g.nx + i]) continue;
        // Punkte auf der Grenzlinie liegen bis eine halbe Zelle neben der letzten erlaubten Zellmitte (wie die
        // Wandbahn selbst): erlaubt, wenn eine erlaubte Zellmitte höchstens 0,75 Zellen entfernt ist und das
        // seitliche Aufmaß diese Rasterungenauigkeit abdeckt.
        if (!lenient) return false;
        let near = false;
        for (let b = Math.floor(y - 1.25); b <= Math.floor(y + 0.25) && !near; b++) for (let a2 = Math.floor(x - 1.25); a2 <= Math.floor(x + 0.25); a2++) {
          if (a2 < 0 || b < 0 || a2 >= g.nx || b >= g.ny || !A[b * g.nx + a2]) continue;
          if (Math.abs(a2 + 0.5 - x) <= 0.75 && Math.abs(b + 0.5 - y) <= 0.75) { near = true; break; }
        }
        if (!near) return false;
      }
      return true;
    };
    // Punkt im erlaubten Bereich oder auf dessen Grenze (erlaubte Zellmitte höchstens 0,75 Zellen entfernt)
    const nearA = (x, y) => {
      const i = Math.floor(x), j = Math.floor(y);
      if (i >= 0 && j >= 0 && i < g.nx && j < g.ny && A[j * g.nx + i]) return true;
      for (let b = Math.floor(y - 1.25); b <= Math.floor(y + 0.25); b++) for (let a2 = Math.floor(x - 1.25); a2 <= Math.floor(x + 0.25); a2++)
        if (a2 >= 0 && b >= 0 && a2 < g.nx && b < g.ny && A[b * g.nx + a2] && Math.abs(a2 + 0.5 - x) <= 0.75 && Math.abs(b + 0.5 - y) <= 0.75) return true;
      return false;
    };
    // Einfahren an (x0,y0) auf Höhe z, danach geht es entlang path (Weltpunkte [[x,y],…]) weiter:
    // 1. kein Material darüber -> im Freien absenken; 2. von einer freien Stelle daneben seitlich anfahren (wie
    // von außen ans Rohteil – schnell, keine Rampe nötig); 3. Zickzack-Rampe entlang der Bahn; 4. sonst senkrecht
    // (gezählt) – oder, mit mayskip, gar nicht (Rückgabe false: Stück auslassen, die Nachräum-Sicherung holt es).
    const enterAt = (x0, y0, path, mayskip = false) => {
      const ze = mv.enterHeight(x0, y0, z);
      if (!(ze - hts.clr > z + 0.05)) { mv.transit(x0, y0, ze, z); return true; }
      const gx0 = (x0 - g.x0) / h, gy0 = (y0 - g.y0) / h;
      let best = null, bestD = Infinity;
      for (const f of [0.6, 1, 1.4, 2]) {
        for (let a = 0; a < 16; a++) {
          const gx = gx0 + f * R / h * Math.cos(a * Math.PI / 8), gy = gy0 + f * R / h * Math.sin(a * Math.PI / 8);
          const i = Math.floor(gx), j = Math.floor(gy);
          if (i < 0 || j < 0 || i >= g.nx || j >= g.ny || !A[j * g.nx + i]) continue;
          const lx = W(gx), ly = Wy(gy), zl = mv.enterHeight(lx, ly, z);
          // Der Bahnanfang liegt oft genau auf der Grenze des erlaubten Bereichs (Wandbahn eine halbe Zelle neben der
          // letzten erlaubten Zellmitte): das letzte Stück bis dorthin wie die Bahn selbst zulassen, sonst fiele jede freie
          // Stelle daneben weg und es gäbe eine Zickzack-Rampe, wo man frei absenken und seitlich anfahren kann
          const dl = Math.hypot(gx0 - gx, gy0 - gy), te = dl > 0.75 ? 1 - 0.75 / dl : 0;
          if (zl - hts.clr > z + 0.05 || !okSeg(gx, gy, gx + (gx0 - gx) * te, gy + (gy0 - gy) * te) || !nearA(gx0, gy0)) continue;
          // am liebsten in Bahnrichtung zurück (dann geht es geradeaus weiter), sonst die nächste freie Stelle
          let dd = f; if (path && path.length > 1) { const tx = path[1][0] - x0, ty = path[1][1] - y0, tl = Math.hypot(tx, ty) || 1; dd -= 0.3 * (-(Math.cos(a * Math.PI / 8) * tx + Math.sin(a * Math.PI / 8) * ty) / tl); }
          if (dd < bestD) { bestD = dd; best = [lx, ly, zl]; }
        }
        if (best) break;
      }
      if (best) { mv.transit(best[0], best[1], best[2], z); pb.push(MOVE.CUT, x0, y0, z, op.feed); return true; }
      if (path && path.length > 1 && zigzagIn(path, z)) return true;
      // keine Bahn dahinter (z. B. Eintauch-Stelle aus dem Rechenkern): gerade Rampe in die längste freie Richtung (bis 4R)
      if (!(path && path.length > 1)) {
        let bl = 0, ba = 0;
        for (let a = 0; a < 16; a++) {
          const c = Math.cos(a * Math.PI / 8), sn = Math.sin(a * Math.PI / 8);
          let L = 0; for (let t = R; t <= 4 * R + 1e-9; t += R / 2) { const gx = gx0 + t / h * c, gy = gy0 + t / h * sn, i = Math.floor(gx), j = Math.floor(gy); if (i < 0 || j < 0 || i >= g.nx || j >= g.ny || !A[j * g.nx + i] || !okSeg(gx0, gy0, gx, gy)) break; L = t; }
          if (L > bl) { bl = L; ba = a; }
        }
        if (bl >= 1.2 * R && zigzagIn([[x0, y0], [x0 + bl * Math.cos(ba * Math.PI / 8), y0 + bl * Math.sin(ba * Math.PI / 8)]], z)) return true;
      }
      if (mayskip) return false;
      mv.transit(x0, y0, ze, z); vertPlunges++;
      return true;
    };
    // Strecke auf Höhe z völlig frei? Rohteil (aktueller Stand) im Fräserkreis nirgends über z, Werkzeugmitte überall
    // zulässig (Bauteil + Aufmaß). Nur dann darf im Eilgang gefahren werden.
    const fpRows = { st: new Int32Array(g.ny), lo: new Int32Array(g.ny), hi: new Int32Array(g.ny), n: 0 };
    const freePath = (xa, ya, xb, yb) => {
      const L = Math.hypot(xb - xa, yb - ya), ns = Math.max(1, Math.ceil(L / (0.5 * h)));
      const Rr = fpRows, stamp = ++Rr.n, zt = z + 0.015;
      // Prüfpunkte grob vor fein (wie Mover.segFree): gleiches Ergebnis, Hindernisse werden früher gefunden
      for (let pass = 0, step = ns >= 16 ? 8 : 1; step >= 1; pass++, step >>= 1) {
       const start = pass === 0 ? 0 : step, inc = pass === 0 ? step : 2 * step, end = ns + (pass === 0 && ns % step ? step : 0);
       for (let tt = start; tt <= end; tt += inc) {
        const t = Math.min(tt, ns);
        const x = xa + (xb - xa) * t / ns, y = ya + (yb - ya) * t / ns;
        const i = Math.floor((x - g.x0) / h), j = Math.floor((y - g.y0) / h);
        if (i < 0 || j < 0 || i >= g.nx || j >= g.ny || !(CL[j * g.nx + i] <= z + 1e-3)) return false;
        // voller Fräserkreis (wie die Abtragsprüfung): auch Streifen an der eben gefrästen Wand verhindern den Eilgang
        // Zellen, die den Fräserkreis auch nur berühren können (Mitte bis R + 0,71 Zellen) und Rand zwischen den Prüfpunkten:
        // so bleibt auch ein schmaler Grat, den der vorige Durchgang knapp verfehlt hat, kein Eilgang-Hindernis.
        // Die Kreise der Prüfpunkte überlappen fast ganz: je Zeile nur den noch nicht geprüften Teil (wie Mover.segFree)
        const gx = (x - g.x0) / h, gy = (y - g.y0) / h, rc = R / h + 1.0, r2 = rc * rc;
        for (let jj = Math.max(0, Math.ceil(gy - rc - 0.5)); jj <= Math.min(g.ny - 1, Math.floor(gy + rc - 0.5)); jj++) {
          const dy = jj + 0.5 - gy, w = Math.sqrt(Math.max(0, r2 - dy * dy)), o = jj * g.nx;
          const i0 = Math.max(0, Math.ceil(gx - w - 0.5)), i1 = Math.min(g.nx - 1, Math.floor(gx + w - 0.5));
          if (i0 > i1) continue;
          if (Rr.st[jj] === stamp && i1 >= Rr.lo[jj] - 1 && i0 <= Rr.hi[jj] + 1) {
            const lo = Rr.lo[jj], hi = Rr.hi[jj];
            for (let ii = i0; ii < lo; ii++) if (Sc[o + ii] > zt) return false;
            for (let ii = Math.max(i0, hi + 1); ii <= i1; ii++) if (Sc[o + ii] > zt) return false;
            if (i0 < lo) Rr.lo[jj] = i0; if (i1 > hi) Rr.hi[jj] = i1;
          } else {
            for (let ii = i0; ii <= i1; ii++) if (Sc[o + ii] > zt) return false;
            if (Rr.st[jj] !== stamp) { Rr.st[jj] = stamp; Rr.lo[jj] = i0; Rr.hi[jj] = i1; }
          }
        }
       }
      }
      return true;
    };
    // Verbindung, die irgendwo Material streift: nur dort Schnittvorschub, der Rest bleibt Verbindung
    const grazeLink = (x1, y1) => {
      const xa = pb.x, ya = pb.y, L = Math.hypot(x1 - xa, y1 - ya), ns = Math.max(1, Math.ceil(L / 0.5)), at = (i) => [xa + (x1 - xa) * i / ns, ya + (y1 - ya) * i / ns];
      const hit = new Uint8Array(ns);
      for (let i = 0; i < ns; i++) { const [ax, ay] = at(i), [bx, by] = at(i + 1); hit[i] = mv.segFree(ax, ay, bx, by, z, true) ? 0 : 1; }
      for (const [, i1, slow] of grazeRuns(hit, L / ns)) { const [ex, ey] = at(i1); if (slow) pb.push(MOVE.CUT, ex, ey, z, op.feed); else pb.push(MOVE.LINK, ex, ey, z, +op.linkFeed || op.feed); }
    };
    // schnell (fast) über die Punkte pts bis approach mm vor dem letzten Punkt, den Rest mit Schnittvorschub
    const moveApproach = (pts, approach, fast) => {
      let L = 0, px = pb.x, py = pb.y;
      for (const [x, y] of pts) { L += Math.hypot(x - px, y - py); px = x; py = y; }
      if (!(approach > 0) || L <= approach + 1e-6) { if (approach > 0) { for (const [x, y] of pts) pb.push(MOVE.CUT, x, y, z, op.feed); } else for (const [x, y] of pts) fast(x, y); return; }
      let acc = 0; px = pb.x; py = pb.y;
      const lim = L - approach;
      for (const [x, y] of pts) {
        const d = Math.hypot(x - px, y - py);
        if (acc + d <= lim) fast(x, y);
        else if (acc >= lim) pb.push(MOVE.CUT, x, y, z, op.feed);
        else { const t = (lim - acc) / d; fast(px + (x - px) * t, py + (y - py) * t); pb.push(MOVE.CUT, x, y, z, op.feed); }
        acc += d; px = x; py = y;
      }
    };
    // Rest (vom bearbeiteten Rohteil): Bahnstücke, unter deren Fräserkreis kein Material mehr steht (mehr als restMin über
    // dem Modell, über der Ebene), weglassen – sonst entstanden Hunderte Mini-Schnitte mit Eilgängen und Verbindungen
    // dazwischen (Nutzermeldung 02.12.2026: 247 Stücke à 0,06 mm, nichts abgetragen).
    const keepSeg = (s) => {
      if (!restMin || s.type !== 'cut') return true;
      // nur Zellen, die der Fräser wirklich überstreicht (Rasterreste knapp außerhalb an Wänden zählen nicht)
      const rc = Math.max(1, R / h - 0.5), rc2 = rc * rc, zt = z + Math.max(0.01, minH, minTh), p = s.pts;
      const matAt = (fx, fy) => {
        const i0 = Math.max(0, Math.floor(fx - rc)), i1 = Math.min(g.nx - 1, Math.ceil(fx + rc)), j0 = Math.max(0, Math.floor(fy - rc)), j1 = Math.min(g.ny - 1, Math.ceil(fy + rc));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const dx = i + 0.5 - fx, dy = j + 0.5 - fy; if (dx * dx + dy * dy > rc2) continue; const k = j * g.nx + i; if (S[k] > zt && S[k] > restTop[k] + restMin) return true; }
        return false;
      };
      for (let t = 0; t < p.length; t += 2) {
        if (matAt(p[t], p[t + 1])) return true;
        if (t + 2 < p.length) { const L = Math.hypot(p[t + 2] - p[t], p[t + 3] - p[t + 1]), m = Math.ceil(L / Math.max(1, rc / 2)); for (let u = 1; u < m; u++) if (matAt(p[t] + (p[t + 2] - p[t]) * u / m, p[t + 1] + (p[t + 3] - p[t + 1]) * u / m)) return true; }
      }
      return false;
    };
    // laufend geprüft (Stand nach allen schon ausgegebenen Stücken): Verbindungen, Helix, Eintauchen vor einem leeren Stück
    // fallen mit weg; „unten bleiben“-Verbindungen nach einem weggelassenen Stück werden zu Abheben + sicherem Anfahren
    let restSkip = false, keepMemo = -1, keepVal = true;
    const emitSegs = (segs) => { for (let si = 0; si < segs.length; si++) {
      flushSim();
      let s = segs[si];
      if (restMin) {
        let jn = si; while (jn < segs.length && segs[jn].type !== 'cut') jn++;
        if (jn >= segs.length) { if (restSkip) continue; }
        else {
          if (keepMemo !== jn) { keepMemo = jn; keepVal = keepSeg(segs[jn]); }
          if (!keepVal) { restSkip = true; restDropped++; continue; }
          if (restSkip && s.type === 'link' && s.mode === 'stay') s = Object.assign({}, s, { mode: 'lift' });
        }
        if (s.type === 'cut') { restSkip = false; keepMemo = -1; }
      }
      if (s.type === 'link') {
        const p = s.pts;
        const tx = W(p[p.length - 2]), ty = Wy(p[p.length - 1]);
        const nextSeg = segs[si + 1];
        if (s.mode === 'stay' && pb.hasPos) {
          if (Math.abs(pb.z - z) > 1e-6) {
            // Ebenenwechsel: im Eilgang nur bis über das Material an dieser Stelle (bei unebener Oberseite, z. B. rundem
            // Rohteil oder Rest nach einer vorigen Operation, kann dort noch etwas über der Ebene stehen); steht noch
            // Material über der Ebene, sicher einsteigen (seitlich/Rampe) statt senkrecht
            const ze = mv.enterHeight(pb.x, pb.y, z);
            if (ze - hts.clr > z + 0.05) enterAt(pb.x, pb.y, null);
            else { if (pb.z > ze) pb.rapid(pb.x, pb.y, ze); pb.push(MOVE.PLUNGE, pb.x, pb.y, z, op.plunge); }
          }
          for (let q = 2; q < p.length; q += 2) {
            const x1 = W(p[q]), y1 = Wy(p[q + 1]), lastQ = q + 2 >= p.length && nextSeg?.type === 'cut';
            // ganz durch freien Raum (kein Material im Fräserkreis, kein Bauteil in Reichweite): Eilgang statt Vorschub;
            // das letzte Stück vor dem Schnitt (dort beginnt Material) mit Vorschub
            if (freePath(pb.x, pb.y, x1, y1)) moveApproach([[x1, y1]], lastQ ? approachXY : 0, (x, y) => pb.rapid(x, y, z));
            // streift der Weg mehr als nur tangential Material: dort mit Schnittvorschub (Verbindungsvorschub wäre zu schnell)
            else if (mv.stay && !mv.segFree(pb.x, pb.y, x1, y1, z, true)) grazeLink(x1, y1);
            else moveApproach([[x1, y1]], lastQ ? approachXY : 0, (x, y) => pb.push(MOVE.LINK, x, y, z, +op.linkFeed || op.feed));
          }
        } else {
          // anheben; das Ziel-Eintauchen erledigt das folgende Segment
          if (nextSeg && nextSeg.type === 'cut') { if (!(mv.enterHeight(tx, ty, z) - hts.clr > z + 0.05)) mv.transit(tx, ty, mv.enterHeight(tx, ty, z), z); }
          else if (!nextSeg) mv.transit(tx, ty, mv.enterHeight(tx, ty, z), z);
          // helix/plunge: Transit erfolgt dort
        }
        firstInLevel = false;
        continue;
      }
      if (s.type === 'helix') {
        const cx = W(s.cx), cy = Wy(s.cy), rad = s.r * h;
        const sx = cx + rad, sy = cy;
        const zTop = materialTop(S, ctx.Hc, g, cx, cy, rad + R), zs = Math.max(z, zTop) + hts.clr;
        // dort ist schon alles frei (z. B. von der Ebene darüber oder einer Operation davor): ohne Helix absenken
        if (!(zTop > z + 0.05)) { mv.transit(sx, sy, mv.enterHeight(sx, sy, z), z); helixSkipped++; firstInLevel = false; continue; }
        mv.transit(sx, sy, zs, zs);
        // über dem Material schneller (Verbindungsvorschub), ab approachZ über der Oberkante mit Rampenvorschub
        emitHelix(pb, cx, cy, rad, zs, z, s.dir, rampTan, op.rampFeed, zTop + approachZ(zTop), Math.max(+op.rampFeed || 0, +op.linkFeed || +op.feed || 0));
        firstInLevel = false;
        continue;
      }
      if (s.type === 'plunge') {
        const x = W(s.x), y = Wy(s.y);
        const nx = segs[si + 1];
        // statt senkrecht einzustechen: Rampe entlang der folgenden Bahn bzw. seitlich anfahren
        const q = []; if (nx?.type === 'cut' && Math.hypot(nx.pts[0] - s.x, nx.pts[1] - s.y) < 0.5) for (let i = 0; i < nx.pts.length; i += 2) q.push([W(nx.pts[i]), Wy(nx.pts[i + 1])]);
        enterAt(x, y, q);
        firstInLevel = false;
        continue;
      }
      if (s.type === 'cut') {
        let p = smoothPolyline(s.pts, A, g.nx, g.ny, 2);
        p = arcPath(p, tolC, sagC, okA);
        const x0 = W(p[0]), y0 = Wy(p[1]);
        if (!pb.hasPos || Math.hypot(pb.x - x0, pb.y - y0) > 1e-4 || Math.abs(pb.z - z) > 1e-6) {
          if (pb.hasPos && Math.hypot(pb.x - x0, pb.y - y0) <= 1e-4 && pb.z > z && !(mv.enterHeight(x0, y0, z) - hts.clr > z + 0.05)) {
            // direkt darüber (z.B. nach Ebenenwechsel)
            const ze = mv.enterHeight(x0, y0, z);
            if (pb.z > ze) pb.rapid(x0, y0, ze);
            pb.push(MOVE.PLUNGE, x0, y0, z, op.plunge);
          } else {
            const qw = []; for (let t = 0; t < p.length; t += 2) qw.push([W(p[t]), Wy(p[t + 1])]);
            enterAt(x0, y0, qw);
          }
        }
        // freie Abschnitte innerhalb der Bahn (kein Material im Fräserkreis, z. B. am Rand des Rohteils): ab 3 mm
        // Länge im Eilgang statt mit Vorschub
        let q0 = 2;
        while (q0 < p.length) {
          let q1 = q0, Lf = 0;
          while (q1 < p.length && freePath(W(p[q1 - 2]), Wy(p[q1 - 1]), W(p[q1]), Wy(p[q1 + 1]))) { Lf += Math.hypot(p[q1] - p[q1 - 2], p[q1 + 1] - p[q1 - 1]) * h; q1 += 2; }
          if (Lf >= 3) {
            // gerade abkürzen nur, wenn auch die Gerade frei ist – sonst den freien Bahnpunkten folgen. Geht es danach
            // wieder ins Material, die letzten approachXY mm mit Vorschub (nicht im Eilgang bis an die Kante)
            const pts = freePath(W(p[q0 - 2]), Wy(p[q0 - 1]), W(p[q1 - 2]), Wy(p[q1 - 1])) ? [[W(p[q1 - 2]), Wy(p[q1 - 1])]] : [];
            if (!pts.length) for (let q = q0; q < q1; q += 2) pts.push([W(p[q]), Wy(p[q + 1])]);
            moveApproach(pts, q1 < p.length ? approachXY : 0, (x, y) => pb.rapid(x, y, z));
            q0 = q1; continue;
          }
          for (let q = q0; q < Math.max(q1, q0 + 2); q += 2) pb.push(MOVE.CUT, W(p[q]), Wy(p[q + 1]), z, op.feed);
          q0 = Math.max(q1, q0 + 2);
        }
        firstInLevel = false;
      }
    } };
    emitSegs(segs);
    void firstInLevel;
    // Rohteil dieser Ebene nachführen
    flushSim(); simPos = simCur;
    let reach;
    if (lv.flat) reach = edt(flatSeeds(A, lv), g.nx, g.ny);
    else reach = edt(A, g.nx, g.ny);
    // Wandumlauf: Reste an Wänden/Begrenzung, die die adaptiven Bahnen nicht ganz erreicht haben
    {
      const rFull = (R / h) * (R / h);
      const resid = new Uint8Array(n);
      let cntR = 0;
      for (let k = 0; k < n; k++) if (S[k] > z + Math.max(0.02, minH) && reach[k] <= rFull && !(noMat && noMat[k]) && !(restMin && !(S[k] > restTop[k] + restMin))) { resid[k] = 1; cntR++; }
      if (cntR > 0) {
        const dR = edt(resid, g.nx, g.ny);
        const lim = (R / h + 1.5) ** 2;
        const F = new Float32Array(n);
        // nur innen/außen: Stellen der anderen Seite sind wie Wände (die Wandbahn liefe sonst außen um das Teil herum)
        for (let k = 0; k < n; k++) F[k] = (cmask && !cmask[k]) || (!sideAll && !A[k] && CL[k] <= z) ? 1 : CL[k] - z;
        const loops = isoContours(F, g.nx, g.ny);
        const m2 = pb.n, sp2 = pb.hasPos ? pb.pos : null;
        const all = [];   // Stücke in Rasterkoordinaten: { q, len (mm), closed }
        for (const L of loops) {
          const p = L.pts, m = p.length / 2;
          let cur = null;
          const pieces = [];
          for (let q = 0; q < m; q++) {
            const i = Math.min(g.nx - 1, Math.max(0, Math.floor(p[2 * q]))), j = Math.min(g.ny - 1, Math.max(0, Math.floor(p[2 * q + 1])));
            if (dR[j * g.nx + i] <= lim) { if (!cur) { cur = []; pieces.push(cur); } cur.push(p[2 * q], p[2 * q + 1]); } else cur = null;
          }
          // geschlossene Schleife: letztes und erstes Stück nur verbinden, wenn das letzte wirklich bis zum
          // Schleifenende läuft (cur noch offen) und das erste am Anfang beginnt – sonst entstünde ein Sprung quer übers Teil
          if (L.closed && pieces.length > 1 && cur && dR[Math.floor(p[1]) * g.nx + Math.floor(p[0])] <= lim) {
            const last = pieces.pop(); pieces[0] = last.concat(pieces[0]);
          }
          for (const pc of pieces) {
            if (pc.length < 4) continue;
            const q = arcPath(Float64Array.from(pc), tolC, sagC, okA);
            let len = 0; for (let t = 2; t < q.length; t += 2) len += Math.hypot(q[t] - q[t - 2], q[t + 1] - q[t - 1]);
            // geschlossen nur, wenn das Stück die ganze Schleife umfasst (sonst würde Drehen Ende und Anfang verbinden)
            all.push({ q, len: len * h, closed: L.closed && pieces.length === 1 && pc.length === p.length });
          }
        }
        // Stücke verketten: immer das nächstgelegene; liegt der Weg dorthin im erlaubten Bereich (kurz, gleiche Höhe),
        // unten weiterfahren statt abheben. In sehr engen Nuten zerfällt die Wandbahn sonst in hunderte Stückchen,
        // und jedes hieße Abheben und Einstechen.
        const used = new Uint8Array(all.length), maxGap = 2 * R / h;
        let curP = pb.hasPos && Math.abs(pb.z - z) < 1e-6 ? [(pb.x - g.x0) / h, (pb.y - g.y0) / h] : null, chain = null;
        const flushChain = () => {
          if (!chain || chain.length < 4) { chain = null; return; }
          const x0 = W(chain[0]), y0 = Wy(chain[1]);
          if (!(pb.hasPos && Math.abs(pb.z - z) < 1e-6 && Math.hypot(pb.x - x0, pb.y - y0) < 1e-3)) {
            const qw = []; for (let t = 0; t < chain.length; t += 2) qw.push([W(chain[t]), Wy(chain[t + 1])]);
            if (!enterAt(x0, y0, qw, true)) { chain = null; return; }
          }
          for (let t = 2; t < chain.length; t += 2) pb.push(MOVE.CUT, W(chain[t]), Wy(chain[t + 1]), z, op.feed);
          chain = null;
        };
        for (let guard = 0; guard < all.length; guard++) {
          let best = -1, bd = Infinity, mode = 0, at = 0;
          for (let i = 0; i < all.length; i++) {
            if (used[i]) continue;
            const { q, len, closed } = all[i], np = q.length / 2;
            if (!curP) { best = i; mode = 0; break; }
            const d0 = Math.hypot(q[0] - curP[0], q[1] - curP[1]);
            if (d0 < bd) { bd = d0; best = i; mode = 0; }
            if (closed) {   // geschlossene Schleife: am nächsten Punkt beginnen
              for (let t = 1; t < np; t++) { const d = Math.hypot(q[2 * t] - curP[0], q[2 * t + 1] - curP[1]); if (d < bd) { bd = d; best = i; mode = 2; at = t; } }
            } else if (len < R) {   // kurzes offenes Stück darf auch rückwärts gefahren werden
              const d1 = Math.hypot(q[q.length - 2] - curP[0], q[q.length - 1] - curP[1]);
              if (d1 < bd) { bd = d1; best = i; mode = 1; }
            }
          }
          if (best < 0) break;
          used[best] = 1;
          const q = all[best].q, np = q.length / 2;
          let pp;
          if (mode === 1) { pp = []; for (let t = np - 1; t >= 0; t--) pp.push(q[2 * t], q[2 * t + 1]); }
          else if (mode === 2) { pp = []; for (let t = 0; t < np; t++) { const u = (at + t) % (np - 1); pp.push(q[2 * u], q[2 * u + 1]); } pp.push(pp[0], pp[1]); }
          else pp = Array.from(q);
          if (chain && curP && bd <= maxGap && okSeg(curP[0], curP[1], pp[0], pp[1])) chain.push(...pp);
          else { if (chain && bd <= maxGap) frayed++; flushChain(); chain = pp; }
          curP = [pp[pp.length - 2], pp[pp.length - 1]];
        }
        flushChain();
        if (pb.n > m2) { const st0 = sp2 || [pb.buf[m2 * STRIDE + 1], pb.buf[m2 * STRIDE + 2], hts.safeZ]; simC.run(pb.buf.subarray(m2 * STRIDE, pb.n * STRIDE), st0); sim.run(pb.buf.subarray(m2 * STRIDE, pb.n * STRIDE), st0); }
      }
    }
    simIdx = pb.n; simCur = pb.hasPos ? pb.pos : simCur;
    // Material über dem Modell, das auf dieser Ebene weiter als 1,45 × Radius von jeder erlaubten Werkzeugmitte
    // entfernt ist: Der Fräser passt dort nicht hinein (normale Innenecken liegen näher und zählen nicht)
    // nur Zellen ganz neben dem Modell (auch das vorsichtige Raster tiefer): Randpixel an Wänden sind kein Material in einer Nut.
    // Nicht auf Ebenen ebener Flächen: Dort zählt die Reichweite nur ab der Fläche, alles andere wirkte unerreichbar.
    if (!lv.flat) { const Hc = ctx.Hc, Hk = ctx.Hk || Hc, far = (1.45 * R / h) ** 2;
      for (let k = 0; k < n; k++) if (!tightMask[k] && Hc[k] > NEG / 2 && Hc[k] + axTight < z - 0.05 && Hk[k] + axTight < z - 0.05 && (!cmask || cmask[k]) && S[k] > z + 0.3 && reach[k] > far) tightMask[k] = 1; }
    // Sicherung gleichmäßige Last: Was die Bahnen auf dieser Ebene stehen gelassen haben, noch hier
    // adaptiv nachräumen. Sonst nähme es erst die nächste Ebene mit – mit doppelter Schnitttiefe.
    {
      let M2 = new Uint8Array(n), c2 = 0;
      for (let k = 0; k < n; k++) if (S[k] > z + Math.max(0.05, minH) && reach[k] <= rr && !(noMat && noMat[k]) && !(restMin && !(S[k] > restTop[k] + restMin))) { M2[k] = 1; c2++; }
      if (minTh > 0 && c2) { M2 = openMask(M2, g, minTh / 2 / h); c2 = 0; for (let k = 0; k < n; k++) c2 += M2[k]; }
      if (c2 * h * h > 0.5) {
        const r2 = adaptiveClear(Object.assign({}, params, { A, M: M2, start: pb.hasPos ? [(pb.x - g.x0) / h, (pb.y - g.y0) / h] : null, liftCost: liftCostAt(z) }));
        if (r2.segs.length) { emitSegs(r2.segs); flushSim(); cleanups++; }
      }
    }
    // was danach in Reichweite noch über der Ebene steht (für den Hinweis „nicht erreichbar“)
    for (let k = 0; k < n; k++) if (!leftMask[k] && S[k] > z + 0.3 && reach[k] <= rr) leftMask[k] = 1;
    if (pb.n > mark) cb.chunk?.(pb.buf.slice(mark * STRIDE, pb.n * STRIDE));
    levelsDone++;
  }
  // Nuten so breit wie der Fräser: auf der genauen Mittellinie als Vollnut (eigene Zustelltiefe)
  let slot = null;
  if (op.slotThrough && sideAll && !ctx.CL) {
    cb.progress?.(0.9, 'Enge Nuten …');
    const s0 = pb.n;
    slot = slotPass(ctx, op, tool, prof, hts, S, pb, mv, [simC, sim], cmask, step, rampTan, approachZ);
    if (slot && pb.n > s0) { slot.from = s0; slot.to = pb.n; cb.chunk?.(pb.buf.slice(s0 * STRIDE, pb.n * STRIDE)); } else slot = null;
  }
  // Schlichten (Reiter „Schlichten“): Aufmaß an Wänden und Böden exakt auf Fertigmaß
  const fin = op.finish && pb.n ? await runFinish(ctx, op, tool, prof, hts, S, pb, mv, sim, cb, warnings, Sin) : null;
  mv.retract();
  // alle Einstiche als Zickzack-Rampe gefahren -> Hinweis auf senkrechtes Eintauchen entfällt
  if (!vertPlunges) { const i = warnings.indexOf('Senkrechtes Eintauchen nötig (zu wenig Platz für Helix).'); if (i >= 0) warnings.splice(i, 1); }
  // Material über dem Modell, in das der Fräser gar nicht hineinpasst (z. B. Nut schmaler als Ø + 2 × Aufmaß)
  // nur was am Ende wirklich noch über dem Modell steht (spätere Ebenen können es noch abgetragen haben)
  let tight = 0;
  for (let k = 0; k < n; k++) if (tightMask[k] && S[k] > Math.max(ctx.Hc[k] + axTight, hts.bottom) + 0.3) tight++;
  const need = 2 * R + 2 * Math.max(0, +op.stockRadial || 0);
  // Liegt es am Schaft? Ohne Schaft käme der Fräser hin (Schneide schmal genug), aber der dickere Schaft stößt oben an
  // eine hohe Wand daneben – dann hilft eine längere Schneide, kein kleinerer Fräser.
  let shankMsg = null;
  if (sideAll && pb.n && prof.hasShank && tight * h * h > Math.max(4, 0.5 * R * R)) {
    const radial = Math.max(0, +op.stockRadial || 0), tNo = Object.assign({}, tool, { shankDiameter: 0 });
    const CLn = cachedCL(ctx, 'k', tNo, toolProfile(tNo), radial, axTight), Hc = ctx.Hc;
    const rc = Math.ceil(R / h), rc2 = (R / h) ** 2, rs = (prof.Rmax + radial) / h, rs2 = rs * rs;
    let total = 0, blocked = 0, needH = 0;
    for (let k = 0; k < n; k++) {
      if (!(tightMask[k] && S[k] > Math.max(Hc[k] + axTight, hts.bottom) + 0.3)) continue;
      total++;
      const fl = Math.max(Hc[k] + axTight, hts.bottom), i0 = k % g.nx, j0 = (k / g.nx) | 0;
      let c = -1;
      for (let dj = -rc; dj <= rc && c < 0; dj++) for (let di = -rc; di <= rc; di++) {
        if (di * di + dj * dj > rc2) continue;
        const i = i0 + di, j = j0 + dj;
        if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) continue;
        const q = j * g.nx + i;
        if (CLn[q] <= fl + 0.05 && CL[q] > fl + 0.05) { c = q; break; }
      }
      if (c < 0) continue;
      blocked++;
      if (blocked % 16 !== 1) continue;
      // nötige Schneidenlänge: höchste Modellstelle unter dem Schaft über dem Boden dieser Stelle
      const ci = c % g.nx, cj = (c / g.nx) | 0, rr = Math.ceil(rs);
      let top = -Infinity;
      for (let dj = -rr; dj <= rr; dj++) for (let di = -rr; di <= rr; di++) {
        if (di * di + dj * dj > rs2) continue;
        const i = ci + di, j = cj + dj;
        if (i >= 0 && j >= 0 && i < g.nx && j < g.ny && Hc[j * g.nx + i] > top) top = Hc[j * g.nx + i];
      }
      needH = Math.max(needH, top - fl);
    }
    if (blocked > 0.5 * total && needH > prof.flute) shankMsg = `Etwa ${Math.round(tight * h * h)} mm² über dem Modell bleiben stehen: Der Schaft (Ø${fmtN(2 * prof.Rmax)}) stößt dort an eine hohe Wand – die Schneidenlänge ${fmtN(prof.flute)} mm reicht für diese Tiefe nicht. Mit einer Schneidenlänge von etwa ${fmtN(Math.ceil((needH + 0.5) * 2) / 2)} mm passt der Fräser hinein.`;
  }
  if (shankMsg) warnings.push(shankMsg);
  else if (sideAll && pb.n && tight * h * h > Math.max(4, 0.5 * R * R)) {
    warnings.push(`Etwa ${Math.round(tight * h * h)} mm² über dem Modell bleiben stehen: Der Fräser passt dort nicht hinein (Nut oder Tasche schmaler als Ø + 2 × Aufmaß seitlich = ${fmtN(need)} mm). Kleineren Fräser (Rest-Operation) oder weniger Aufmaß nehmen.`);
    if (!op.slotThrough) warnings.push('Ist die Nut genau so breit wie der Fräser: im Reiter „Verbinden“ „Enge Nuten am Stück durchfräsen“ einschalten – dann fräst er sie ohne Aufmaß seitlich auf der Nutmitte durch.');
  }
  if (frayed > 40 && h > 0.035) warnings.push(`Sehr enge Stellen: Der Spielraum für den Fräser ist dort nur wenige Rasterzellen breit (${fmtN(h)} mm), die Bahn zerfällt in viele Stücke mit Eintauchen. Unter Einrichtung „Rechengenauigkeit“ feiner stellen (z. B. 0,03–0,05 mm), dann wird dort am Stück gefräst.`);
  if (!pb.n) warnings.push('Kein Material im Bereich gefunden – nichts zu tun.');
  const ur = fin && !shankMsg && !warnings.some(w => /über dem Modell bleiben stehen/.test(w)) ? unreachableRest(ctx, Sin, S, fin, hts, op) : null;
  if (ur) warnings.push(ur);
  let left = 0; for (let k = 0; k < n; k++) left += leftMask[k];
  if (!pb.n) { /* oben */ }
  else if (!(tight * h * h > Math.max(4, 0.5 * R * R)) && left > 0.03 * matCells && left * h * h > 4 * R * R) warnings.push(`Etwa ${Math.round(left * h * h)} mm² Material waren mit diesem Fräser nicht erreichbar (enge Stellen) – eine Restmaterial-Operation mit kleinerem Fräser anschließen.`);
  void simPos;
  return { moves: pb.result(), warnings, Sout: S, info: { levels: levels.length, levelsDone, passes, reused, cleanups, levelZ: levels.map(l => l.z), levelFlat: levels.map(l => l.flat), helixSkipped, simEvents: sim.events, finishFrom: fin ? fin.startN : -1, finishLevels: fin?.levels || 0, finishTool: fin?.newTool ? op.finishToolId : null, slotFrom: slot ? slot.from : -1, slotTo: slot ? slot.to : -1, slotLen: slot ? slot.len : 0, slotStepdown: slot ? slot.sd : 0 } };
}

// ---------------------------------------------------------------------------
// Nuten so breit wie der Fräser (Option „Enge Nuten am Stück durchfräsen“): Adaptiv kommt dort nicht hinein (Aufmaß
// seitlich, Raster). Was nach dem Schruppen in so einer Nut über dem Modell steht, wird auf der genauen Mittellinie als
// Vollnut gefräst: Mittellinie des Rests (Verdünnen), jeder Punkt quer zur Nut genau mittig zwischen die Wände geschoben
// (exaktes Absenken mit einem um SLOT_SLACK je Seite schmaleren Fräser – die Nut darf so viel schmaler sein als der
// Fräser), seitliches Aufmaß entfällt dort. Je Ebene eigene „Zustelltiefe in Nuten“ (voller Fräser im Eingriff): kurze
// Zickzack-Rampe am Anfang, dann die ganze Nut auf dieser Höhe; die nächste Ebene vom anderen Ende zurück.
const SLOT_SLACK = 0.02;
export const slotStepDefault = (D) => Math.max(0.05, Math.round(D * 0.25 * 100) / 100);
// Stummel der Mittellinie (zu den Ecken eines Nutendes) entfernen: Endpunkte iter Mal abtragen. Verschwände dabei eine
// ganze Linie (kurze Nut), bleibt sie unverändert.
function pruneSpurs(M, nx, ny, iter) {
  const n = M.length, lab = new Int32Array(n).fill(-1), sizes = [];
  const N8 = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];
  for (let k = 0; k < n; k++) {
    if (!M[k] || lab[k] >= 0) continue;
    const id = sizes.length, st = [k]; lab[k] = id; let c = 0;
    while (st.length) { const q = st.pop(); c++; const i = q % nx, j = (q / nx) | 0; for (const [di, dj] of N8) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= nx || b >= ny) continue; const p = b * nx + a; if (M[p] && lab[p] < 0) { lab[p] = id; st.push(p); } } }
    sizes.push(c);
  }
  const orig = M.slice(), deg = (q) => { const i = q % nx, j = (q / nx) | 0; let d = 0; for (const [di, dj] of N8) { const a = i + di, b = j + dj; if (a >= 0 && b >= 0 && a < nx && b < ny && M[b * nx + a]) d++; } return d; };
  let ends = []; for (let k = 0; k < n; k++) if (M[k] && deg(k) <= 1) ends.push(k);
  for (let it = 0; it < iter && ends.length; it++) {
    for (const k of ends) M[k] = 0;
    const next = new Set();
    for (const k of ends) { const i = k % nx, j = (k / nx) | 0; for (const [di, dj] of N8) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= nx || b >= ny) continue; const p = b * nx + a; if (M[p] && deg(p) <= 1) next.add(p); } }
    ends = [...next];
  }
  const left = new Int32Array(sizes.length);
  for (let k = 0; k < n; k++) if (M[k]) left[lab[k]]++;
  for (let k = 0; k < n; k++) if (orig[k] && !left[lab[k]]) M[k] = 1;
  return M;
}
function slotPass(ctx, op, tool, prof, hts, S, pb, mv, sims, cmask, step, rampTan, approachZ) {
  const g = ctx.grid, h = g.h, nx = g.nx, ny = g.ny, n = g.n, R = prof.R, Hc = ctx.Hc;
  const sa = Math.max(0, +op.stockAxial || 0), sr = Math.max(0, +op.stockRadial || 0);
  const sd = Math.max(0.02, Math.min(step, +op.slotStepdown > 0 ? +op.slotStepdown : slotStepDefault(2 * R)));
  // Rest über dem Modell nach dem Schruppen
  const rem = new Uint8Array(n); let cnt = 0;
  for (let k = 0; k < n; k++) if (Hc[k] > NEG / 2 && (!cmask || cmask[k]) && S[k] > Math.max(Hc[k] + sa, hts.bottom) + 0.3) { rem[k] = 1; cnt++; }
  if (cnt * h * h < Math.max(0.5, 0.25 * R * R)) return null;
  const M = thinMask(rem.slice(), nx, ny);
  pruneSpurs(M, nx, ny, Math.round(1.2 * R / h));
  const chains = traceSkeleton(M, nx, ny);
  if (!chains.length) return null;
  // genaues Absenken: Fräser je Seite SLOT_SLACK schmaler, Schaft (dicker als die Schneide) ab Schneidenlänge mitgeprüft
  const tS = Object.assign({}, tool, { diameter: Math.max(0.01, 2 * (R - SLOT_SLACK)) });
  const mq = new MeshQuery(ctx.meshPos, toolProfile(tS));
  const mqS = prof.hasShank ? new MeshQuery(ctx.meshPos, flatProf(prof.Rmax)) : null;
  const drop = (x, y) => { let v = mq.drop(x, y); if (mqS) { const w = mqS.drop(x, y); if (w > NEG / 2 && w - prof.flute > v) v = w - prof.flute; } return v; };
  const floorAt = (x, y) => { const v = drop(x, y); return v > NEG / 2 ? Math.max(v + sa, hts.bottom) : hts.bottom; };
  // quer zur Nut: Bereich, in dem der (schmalere) Fräser ganz unten steht, und dessen Mitte. Keine Wand auf einer Seite
  // innerhalb ±W: keine enge Nut (das schafft Adaptiv) -> null
  const W = 2 * h + sr + 0.05, st = 0.015, ns = Math.ceil(W / st), zs = new Float64Array(2 * ns + 1);
  const center = (px, py, mx, my) => {
    let zmin = Infinity;
    for (let s = 0; s <= 2 * ns; s++) { const t = (s - ns) * st, z = drop(px + mx * t, py + my * t); zs[s] = z; if (z < zmin) zmin = z; }
    if (!(zmin > NEG / 2)) return null;
    const ok = (z) => z <= zmin + 0.003;
    let best = -1, bd = Infinity;
    for (let s = 0; s <= 2 * ns; s++) if (ok(zs[s]) && Math.abs(s - ns) < bd) { bd = Math.abs(s - ns); best = s; }
    let a = best, b = best;
    while (a > 0 && ok(zs[a - 1])) a--;
    while (b < 2 * ns && ok(zs[b + 1])) b++;
    if (a === 0 || b === 2 * ns) return null;
    const edge = (tIn, tOut) => { for (let it = 0; it < 7; it++) { const t = (tIn + tOut) / 2; if (ok(drop(px + mx * t, py + my * t))) tIn = t; else tOut = t; } return tIn; };
    const ta = edge((a - ns) * st, (a - 1 - ns) * st), tb = edge((b - ns) * st, (b + 1 - ns) * st), t = (ta + tb) / 2;
    return [px + mx * t, py + my * t];
  };
  // Mittellinie -> Züge genau auf der Nutmitte (Punkte alle ~0,2 mm)
  const tol = Math.max(0.001, Math.min(SLOT_SLACK / 2, (+op.tolerance || 0.01) / 2));
  const stepN = Math.max(1, Math.round(0.2 / h)), polys = [];
  for (const c of chains) {
    if (c.length < 2) continue;
    const P = c.map(k => [g.cx(k % nx), g.cy((k / nx) | 0)]);
    let cur = [];
    for (let q = 0; q < P.length; q++) {
      if (q % stepN && q !== P.length - 1) continue;
      const A = P[Math.max(0, q - 3)], B = P[Math.min(P.length - 1, q + 3)];
      let tx = B[0] - A[0], ty = B[1] - A[1]; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      const p = center(P[q][0], P[q][1], -ty, tx);
      if (p) cur.push(p); else { if (cur.length > 1) polys.push(cur); cur = []; }
    }
    if (cur.length > 1) polys.push(cur);
  }
  // Enden gerade weiter, bis der Fräser an der Stirnwand steht (Rückzug um SLOT_SLACK) oder ganz aus dem Rest heraus ist
  const restNear = (x, y, z) => { const r = (R + h) / h, gx = (x - g.x0) / h, gy = (y - g.y0) / h; for (let j = Math.max(0, Math.floor(gy - r)); j <= Math.min(ny - 1, Math.ceil(gy + r)); j++) for (let i = Math.max(0, Math.floor(gx - r)); i <= Math.min(nx - 1, Math.ceil(gx + r)); i++) { const k = j * nx + i; if (rem[k] && (i - gx) ** 2 + (j - gy) ** 2 <= r * r && S[k] > z + 0.05) return true; } return false; };
  const extend = (p) => {
    const e = p[p.length - 1], f = p[Math.max(0, p.length - 4)];
    let dx = e[0] - f[0], dy = e[1] - f[1]; const L = Math.hypot(dx, dy); if (L < 1e-6) return; dx /= L; dy /= L;
    const z0 = floorAt(e[0], e[1]) + 0.003, sStep = 0.1, sMax = 4 * R + 1;
    let good = 0, bad = -1;
    for (let s = sStep; s <= sMax + 1e-9; s += sStep) {
      if (floorAt(e[0] + dx * s, e[1] + dy * s) > z0) { bad = s; break; }
      good = s;
      if (!restNear(e[0] + dx * s, e[1] + dy * s, z0)) break;
    }
    if (bad > 0) { let lo = good, hi = bad; for (let it = 0; it < 8; it++) { const m = (lo + hi) / 2; if (floorAt(e[0] + dx * m, e[1] + dy * m) <= z0) lo = m; else hi = m; } good = Math.max(0, lo - SLOT_SLACK); }
    if (good > 1e-3) p.push([e[0] + dx * good, e[1] + dy * good]);
  };
  const lenOf = (p) => { let L = 0; for (let q = 1; q < p.length; q++) L += Math.hypot(p[q][0] - p[q - 1][0], p[q][1] - p[q - 1][1]); return L; };
  const paths = [];
  for (let p of polys) {
    const closed = p.length > 3 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < 2.5 * h * stepN;
    if (!closed) { extend(p); p.reverse(); extend(p); }
    else p.push([p[0][0], p[0][1]]);
    if (lenOf(p) < Math.max(0.5, R)) continue;
    const flat = simplify(p.flat(), 2, tol), pts = [];
    for (let q = 0; q < flat.length; q += 2) pts.push([flat[q], flat[q + 1]]);
    // Boden je Strecke: höchste Stelle entlang (alle ½ Zelle)
    const fl = [];
    for (let q = 1; q < pts.length; q++) {
      const [ax, ay] = pts[q - 1], [bx, by] = pts[q], m = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (0.5 * h)));
      let z = -Infinity; for (let s = 0; s <= m; s++) z = Math.max(z, floorAt(ax + (bx - ax) * s / m, ay + (by - ay) * s / m));
      fl.push(z);
    }
    paths.push({ pts, fl, fMin: Math.min(...fl) });
  }
  if (!paths.length) return null;
  // der Reihe nach: nächstes Ende zuerst
  let len = 0, levelsN = 0;
  const done = new Uint8Array(paths.length);
  for (let it = 0; it < paths.length; it++) {
    const px = pb.hasPos ? pb.x : paths[0].pts[0][0], py = pb.hasPos ? pb.y : paths[0].pts[0][1];
    let bi = -1, rev = false, bd = Infinity;
    paths.forEach((P, i) => { if (done[i]) return; const a = P.pts[0], b = P.pts[P.pts.length - 1], da = Math.hypot(a[0] - px, a[1] - py), db = Math.hypot(b[0] - px, b[1] - py); if (da < bd) { bd = da; bi = i; rev = false; } if (db < bd) { bd = db; bi = i; rev = true; } });
    done[bi] = 1;
    const P = paths[bi];
    // Material darüber (Stand jetzt – an Kreuzungen hat eine andere Nut schon etwas weggenommen; nur über dem Modell)
    P.top = NEG;
    for (let q = 1; q < P.pts.length; q++) {
      const [ax, ay] = P.pts[q - 1], [bx, by] = P.pts[q], m = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (0.5 * R)));
      for (let s = 0; s <= m; s++) P.top = Math.max(P.top, materialTop(S, Hc, g, ax + (bx - ax) * s / m, ay + (by - ay) * s / m, R - h));
    }
    if (!(P.top > P.fMin + 0.05)) continue;
    const fwd = { pts: P.pts, fl: P.fl }, bwd = { pts: P.pts.slice().reverse(), fl: P.fl.slice().reverse() };
    // Ende frei bis zur Ebene (dort steht nichts mehr, z. B. Nut endet am Außenrand): von der Seite hinein, keine Rampe
    const other = (d) => (d === fwd ? bwd : fwd);
    const freeAt = (d, zi) => materialTop(S, Hc, g, d.pts[0][0], d.pts[0][1], R - h) <= Math.max(zi, d.fl[0]) + 0.05;
    const nL = Math.max(1, Math.ceil((P.top - P.fMin) / sd - 1e-6)), zAt = (li) => P.top - (P.top - P.fMin) * li / nL;
    let dir = rev ? bwd : fwd;
    if (!freeAt(dir, zAt(1)) && freeAt(other(dir), zAt(1))) dir = other(dir);
    // Rohteil (und damit Eilgang-/Abhebehöhen) nach jeder Ebene nachführen
    let mSync = pb.n, pSync = pb.hasPos ? [pb.x, pb.y, pb.z] : [dir.pts[0][0], dir.pts[0][1], hts.safeZ];
    const sync = () => { if (pb.n > mSync) { for (const s of sims) s.run(pb.buf.subarray(mSync * STRIDE, pb.n * STRIDE), pSync); mSync = pb.n; pSync = [pb.x, pb.y, pb.z]; } };
    const airF = Math.max(+op.rampFeed || 0, +op.linkFeed || +op.feed || 0);
    const goStart = (zi) => {
      const [x0, y0] = dir.pts[0], top0 = Math.max(zi, materialTop(S, Hc, g, x0, y0, R - h)), ze = mv.enterHeight(x0, y0, top0);
      if (Math.hypot(pb.x - x0, pb.y - y0) > 1e-6 || !pb.hasPos) mv.transit(x0, y0, ze, ze);
      const za = Math.min(pb.z, top0 + approachZ(top0));
      if (pb.z > za + 1e-6) pb.push(MOVE.LINK, x0, y0, za, airF);
    };
    goStart(P.top);
    let zc = pb.z;
    for (let li = 1; li <= nL; li++) {
      const zi = zAt(li);
      // hier nicht frei, aber am anderen Ende: dorthin (über die eben gefräste Nut bzw. abgehoben) statt Rampe
      if (li > 1 && !freeAt(dir, zi) && freeAt(other(dir), zi)) { dir = other(dir); goStart(zAt(li - 1)); }
      if (freeAt(dir, zi)) {
        // senkrecht in der Luft auf die Ebene, dann waagrecht ins Material
        const z = Math.max(zi, dir.fl[0]);
        if (pb.z > z + 1e-6) pb.push(MOVE.LINK, pb.x, pb.y, z, op.rampFeed);
      }
      zc = pb.z;
      // Zickzack-Rampe auf den ersten Lr mm, bis zi erreicht ist; dann zurück an den Anfang
      const Lr = Math.max(2 * R, 3), Q = [dir.pts[0]], QF = [];
      for (let q = 1, acc = 0; q < dir.pts.length && acc < Lr; q++) {
        const a = dir.pts[q - 1], b = dir.pts[q], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (acc + d > Lr) { const f = (Lr - acc) / d; Q.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]); QF.push(dir.fl[q - 1]); acc = Lr; }
        else { Q.push(b); QF.push(dir.fl[q - 1]); acc += d; }
      }
      let guard = 0, atEnd = false;
      while (zc > Math.max(zi, QF[0]) + 1e-6 && guard++ < 4000) {
        const seq = atEnd ? Q.slice().reverse() : Q, fs = atEnd ? QF.slice().reverse() : QF;
        for (let q = 1; q < seq.length; q++) {
          const [ax, ay] = seq[q - 1], [bx, by] = seq[q], d = Math.hypot(bx - ax, by - ay), zf = Math.max(zi, fs[q - 1]);
          const zt = Math.max(zf, zc - d * rampTan);
          if (zt < zc - 1e-6) { pb.push(MOVE.RAMP, bx, by, zt, op.rampFeed); zc = zt; }
          else pb.push(MOVE.CUT, bx, by, zc, op.feed);
        }
        atEnd = !atEnd;
      }
      if (atEnd) for (let q = Q.length - 2; q >= 0; q--) pb.push(MOVE.CUT, Q[q][0], Q[q][1], Math.max(zc, QF[q]), op.feed);
      // ganze Nut auf dieser Höhe (an höherem Boden darüber: erst hoch, dann weiter; an tieferem: erst weiter, dann hinunter)
      for (let q = 1; q < dir.pts.length; q++) {
        const z = Math.max(zi, dir.fl[q - 1]), [bx, by] = dir.pts[q];
        if (z > pb.z + 1e-6) pb.push(MOVE.LINK, pb.x, pb.y, z, op.feed);
        else if (z < pb.z - 1e-6) pb.push(MOVE.PLUNGE, pb.x, pb.y, z, op.plunge);
        pb.push(MOVE.CUT, bx, by, z, op.feed); len += Math.hypot(bx - dir.pts[q - 1][0], by - dir.pts[q - 1][1]);
      }
      levelsN++;
      sync();
      dir = other(dir);   // nächste Ebene vom anderen Ende zurück
      zc = pb.z;
    }
  }
  return { len, paths: paths.length, levels: levelsN, sd };
}

// zAir/airFeed: oberhalb von zAir liegt sicher kein Material (höchste Stelle im ganzen Helix-Bereich + Fräserradius) –
// dieser Teil der Spirale fährt mit dem schnellen Verbindungsvorschub, erst darunter mit Rampenvorschub
function emitHelix(pb, cx, cy, r, zs, ze, dir, rampTan, feed, zAir = Infinity, airFeed = feed) {
  const dz = Math.max(1e-6, r * rampTan); // Absenkung je Radiant
  const total = (zs - ze) / dz;          // Gesamtwinkel bis Zielhöhe
  const maxStep = r > 0.01 ? Math.min(Math.PI / 18, 2 * Math.acos(Math.max(-1, 1 - 0.005 / r))) : Math.PI / 18;
  const nSteps = Math.max(8, Math.ceil(total / maxStep));
  const turns = Math.ceil(total / (2 * Math.PI));
  const totalA = turns * 2 * Math.PI; // ganze Umdrehungen -> endet wieder bei Winkel 0
  const ns = Math.max(nSteps, Math.ceil(totalA / maxStep));
  for (let k = 1; k <= ns; k++) {
    const a = totalA * k / ns;
    const zk = zs - (zs - ze) * k / ns;
    if (zk > zAir) pb.push(MOVE.LINK, cx + r * Math.cos(dir * a), cy + r * Math.sin(dir * a), zk, airFeed);
    else pb.push(MOVE.RAMP, cx + r * Math.cos(dir * a), cy + r * Math.sin(dir * a), zk, feed);
  }
  // Bodenumlauf
  const nc = Math.max(12, Math.ceil(2 * Math.PI / maxStep));
  for (let k = 1; k <= nc; k++) {
    const a = 2 * Math.PI * k / nc;
    pb.push(MOVE.RAMP, cx + r * Math.cos(dir * a), cy + r * Math.sin(dir * a), ze, feed);
  }
}

// ---------------------------------------------------------------------------
// Raster-Helfer: Linien in Richtung angle über Bereich, je Linie Abschnitte, in denen ok(x,y) gilt

function rasterLines(box, angleDeg, spacing, sampleStep) {
  const a = angleDeg * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a), vx = -uy, vy = ux;
  const corners = [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]];
  let umin = Infinity, umax = -Infinity, vmin = Infinity, vmax = -Infinity;
  for (const [x, y] of corners) {
    const u = x * ux + y * uy, v = x * vx + y * vy;
    umin = Math.min(umin, u); umax = Math.max(umax, u); vmin = Math.min(vmin, v); vmax = Math.max(vmax, v);
  }
  const lines = [];
  const nv = Math.max(1, Math.round((vmax - vmin) / spacing));
  const dv = (vmax - vmin) / nv;
  const nu = Math.max(2, Math.ceil((umax - umin) / sampleStep));
  for (let li = 0; li <= nv; li++) {
    const v = vmin + li * dv;
    const pts = new Float64Array((nu + 1) * 2);
    for (let q = 0; q <= nu; q++) {
      const u = umin + (umax - umin) * q / nu;
      pts[2 * q] = u * ux + v * vx; pts[2 * q + 1] = u * uy + v * vy;
    }
    lines.push(pts);
  }
  return lines;
}

function cellOf(g, x, y) {
  const i = Math.floor((x - g.x0) / g.h), j = Math.floor((y - g.y0) / g.h);
  if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) return -1;
  return j * g.nx + i;
}

function reversePairs(a) {
  const n = a.length / 2;
  for (let i = 0; i < n / 2; i++) {
    const j = n - 1 - i;
    const tx = a[2 * i], ty = a[2 * i + 1];
    a[2 * i] = a[2 * j]; a[2 * i + 1] = a[2 * j + 1]; a[2 * j] = tx; a[2 * j + 1] = ty;
  }
}

// Restbereich-Maske für Schlichtoperationen: Material liegt noch über der Werkzeug-Endlage
function restMaskFor(Sin, CL, g, R, thr, zFloor) {
  const Smax = diskMax(Sin, g.nx, g.ny, R / g.h + 0.5);
  const m = new Uint8Array(g.n);
  for (let k = 0; k < g.n; k++) {
    if (Smax[k] <= NEG / 2) continue;
    const zt = Math.max(CL[k], zFloor);
    m[k] = Smax[k] - zt > thr ? 1 : 0;
  }
  // etwas wachsen lassen, damit Bahnen zusammenhängend bleiben
  const d = edt(m, g.nx, g.ny);
  const r2 = Math.pow(R / g.h * 0.5 + 1, 2);
  for (let k = 0; k < g.n; k++) m[k] = d[k] <= r2 ? 1 : 0;
  return m;
}

// ---------------------------------------------------------------------------
// Parallel-Schlichten

function opParallel(ctx, op, tool, Sin, cb) {
  const g = ctx.grid, prof = toolProfile(tool), R = prof.R, h = g.h;
  const warnings = [];
  const hts = heights(ctx, op);
  cb.progress?.(0.02, 'Werkzeugform auf Modell absenken …');
  const CL = cachedCL(ctx, 'c', tool, prof, +op.stockRadial || 0, +op.stockAxial || 0);
  const cmask = centerMask(op.boundary, g, ctx.meshPos, R);
  const rest = op.restOnly ? restMaskFor(Sin, CL, g, R, Math.max(0.005, +op.restThreshold || 0.05), heights(ctx, op).bottom) : null;
  // genau auf das Dreiecksnetz absenken (wie Ecken und Wasserlinie): Das Raster (Zellmitten) verfehlt an steilen Wänden,
  // z. B. in Bohrungen, Kanten zwischen zwei Zellen – die Kugel ginge dort bis zu einigen Hundertstel ins Teil
  const sr = +op.stockRadial || 0, sa = +op.stockAxial || 0;
  if (sr < 0) warnings.push('Negatives Aufmaß seitlich wirkt bei „Parallel“ und „Wasserlinie“ nicht – die Wände werden auf Maß gefräst. Für ein Untermaß Adaptiv-Schlichten oder „Ecken“ nehmen.');
  const mq = new MeshQuery(ctx.meshPos, sr > 0 ? profOffset(prof, sr) : prof);
  const mqS = prof.hasShank ? new MeshQuery(ctx.meshPos, flatProf(prof.Rmax + sr)) : null;
  const drop = (x, y) => { let v = mq.drop(x, y); if (mqS) { const w = mqS.drop(x, y); if (w > NEG / 2 && w - prof.flute > v) v = w - prof.flute; } return v > NEG / 2 ? v + sa : v; };
  const S = Sin.slice();
  const pb = new PathBuilder();
  const lift = new LiftMap(g, CL, R);
  lift.setStock(Sin);
  const mv = new Mover(pb, op, hts, lift, S, g, R, ctx.Hc);
  mv.drop = drop;
  const st = ctx.stock, mb = ctx.modelBox;
  const box = [Math.max(st.type === 'cyl' ? st.cx - st.r : st.xmin, mb.xmin - R) - R, Math.max(st.type === 'cyl' ? st.cy - st.r : st.ymin, mb.ymin - R) - R,
    Math.min(st.type === 'cyl' ? st.cx + st.r : st.xmax, mb.xmax + R) + R, Math.min(st.type === 'cyl' ? st.cy + st.r : st.ymax, mb.ymax + R) + R];
  // Bahnabstand aus der gewünschten Rautiefe (Kugel/Eckenradius r): a = 2·√(2·r·t − t²)
  const rc = cornerOf(tool), scallop = Math.max(0, +op.scallopHeight || 0);
  const stepover = scallop > 0 && rc > 0 ? Math.max(0.01, 2 * Math.sqrt(Math.max(0, 2 * rc * Math.min(scallop, rc) - Math.min(scallop, rc) ** 2))) : Math.max(0.01, +op.stepover || R * 0.2);
  // grob abtasten, dann nur dort verfeinern, wo die Fläche gekrümmt ist (spart viele Absenkrechnungen)
  const coarse = Math.max(h, Math.min(0.3, R / 3, stepover * 2));
  const ang = +op.angle || 0;
  const lines = rasterLines(box, ang, stepover, coarse);
  // Kreuzbahnen: zweite Richtung quer dazu, nur wo die Fläche quer zur ersten Richtung steil ist (dort lägen die
  // ersten Bahnen auf der Fläche weit auseinander)
  const cross = op.parPattern === 'cross';
  const linesX = cross ? rasterLines(box, ang + 90, stepover, coarse) : [];
  const vX = [-Math.sin(ang * Math.PI / 180), Math.cos(ang * Math.PI / 180)], tCross = Math.tan(Math.max(1, Math.min(89, +op.crossSlope || 30)) * Math.PI / 180);
  const tMin = Math.tan(Math.max(0, Math.min(89.9, +op.minSlope || 0)) * Math.PI / 180);
  const tMax = Math.tan(Math.max(0.1, Math.min(90, +op.maxSlope ?? 90)) * Math.PI / 180);
  const useSlope = (+op.minSlope || 0) > 0 || (+op.maxSlope ?? 90) < 90;
  const zFloor = hts.bottom;
  const ban = sideBan(op.boundary, ctx.stock.zmax, ctx.Hc, g);   // Tiefe je Seite (innen/außen)
  const tol = Math.max(0.001, +op.tolerance || 0.01);
  // Schaftschutz: Steht im Fräserkreis Material höher als die Schneide lang ist (z. B. in einer engen Bohrung, die
  // vorher nicht ganz ausgeräumt wurde), würde der Schaft schneiden. Dort die Bahn so weit anheben, dass nur die
  // Schneide arbeitet. Sin = Rohteil nach den Operationen davor (vorsichtig: während der Operation wird es nur weniger).
  const shankTop = diskMax(Sin, g.nx, g.ny, R / h + 0.75);   // wie die Prüfung (Fräserkreis), plus Rasterrand
  let shankLifted = 0;
  const shankMin = (x, y) => { const k = cellOf(g, x, y); return k < 0 || shankTop[k] <= NEG / 2 ? NEG : shankTop[k] - prof.flute + 0.02; };
  const evalP = (x, y, noBan = false) => {
    const k = cellOf(g, x, y);
    if (k < 0 || (cmask && !cmask[k]) || (rest && !rest[k])) return null;
    const c = drop(x, y);
    if (op.onlyModel !== false && c <= NEG / 2) return null;
    const zs = shankMin(x, y);
    if (zs > Math.max(c, zFloor) + 0.01) shankLifted++;
    const z = Math.max(c, zFloor, zs);
    if (z > hts.top + 1e-6) return null;
    if (ban && !noBan && ban(k, z)) return null;
    if (useSlope) {
      const gx = (sampleBilinear(CL, g, x + h, y) - sampleBilinear(CL, g, x - h, y)) / (2 * h);
      const gy = (sampleBilinear(CL, g, x, y + h) - sampleBilinear(CL, g, x, y - h)) / (2 * h);
      const sl = Math.hypot(gx, gy);
      if (!(sl >= tMin - 1e-9 && sl <= tMax + 1e-9)) return null;
    }
    return z;
  };
  // Zwischenpunkte: nie unter die Tiefengrenze ihrer Seite (dort nur Luft darüber)
  const zAt = (x, y) => { const z = Math.max(drop(x, y), zFloor, shankMin(x, y)); if (!ban) return z; const k = cellOf(g, x, y); return k < 0 || !ban(k, z) ? z : Math.max(z, ban.floor(k)); };
  // auch die kurzen Verbindungen zwischen den Bahnen; nie unter die Tiefe je Seite (dort steht noch Material)
  mv.zMin = ban ? (x, y) => { const k = cellOf(g, x, y); return Math.max(shankMin(x, y), k < 0 ? NEG : ban.floor(k)); } : shankMin;
  // Zwischenpunkte, bis die Gerade höchstens tol/2 von der Fläche abweicht. An steilen Kanten (z. B. Bohrungsrand: mehrere mm
  // Höhe auf Hundertstel Breite) schnitte die schräge Gerade die Kante an: Ist das Stück zu kurz zum weiteren Teilen und
  // läge die Gerade noch im Teil, geht es über Eck – auf der sicheren Höhe waagerecht, dann senkrecht (über einem exakt
  // abgesenkten Punkt ist jede höhere Lage frei).
  const refine = (out, ax, ay, az, bx, by, bz, depth) => {
    const L = Math.hypot(bx - ax, by - ay);
    if (L < 1e-9) return;
    const mx = (ax + bx) / 2, my = (ay + by) / 2, mz = zAt(mx, my), dz = mz - (az + bz) / 2;
    // Mitte gut: auch die Viertel prüfen (an Kanten liegt der tiefste Punkt der Geraden oft nicht in der Mitte)
    if (Math.abs(dz) <= tol * 0.5 && [0.25, 0.75].every(t => zAt(ax + (bx - ax) * t, ay + (by - ay) * t) - (az + (bz - az) * t) <= tol * 0.5)) return;
    if (depth > 12 || L < 0.002) {
      if (dz > -tol * 0.5) { const zc = Math.max(az, bz, mz); if (zc > az + 1e-9) out.push(ax, ay, zc); if (zc > bz + 1e-9) out.push(bx, by, zc); }
      return;
    }
    refine(out, ax, ay, az, mx, my, mz, depth + 1);
    out.push(mx, my, mz);
    refine(out, mx, my, mz, bx, by, bz, depth + 1);
  };
  mv.refine = refine;
  // Lauf-Ende genauer suchen (zwischen gültigem und ungültigem Punkt halbieren). Endet der Lauf nur an der Tiefe je
  // Seite, läuft er bis dorthin weiter (zAt hebt auf die Grenze): die Wand wird so bis zur Grenze geschlichtet.
  const edge = (gx, gy, bx, by) => {
    let ax = gx, ay = gy, cx = bx, cy = by;
    for (let it = 0; it < 6 && Math.hypot(cx - ax, cy - ay) > h * 0.5; it++) {
      const mx = (ax + cx) / 2, my = (ay + cy) / 2;
      if (evalP(mx, my, true) !== null) { ax = mx; ay = my; } else { cx = mx; cy = my; }
    }
    return [ax, ay];
  };
  const evalX = (x, y) => {
    const z = evalP(x, y);
    if (z === null) return null;
    const gv = (sampleBilinear(CL, g, x + vX[0] * h, y + vX[1] * h) - sampleBilinear(CL, g, x - vX[0] * h, y - vX[1] * h)) / (2 * h);
    return Math.abs(gv) >= tCross ? z : null;
  };
  // Spirale / Radial / Konturparallel (3D): andere Bahnformen, gleiche Prüfung gegen das Modell
  const pat = op.parPattern;
  let shaped = null;
  if (pat === 'spiral' || pat === 'radial' || pat === 'offset') shaped = patternLines(pat);
  const allLines = shaped ? shaped.map(l => [l, evalP]) : lines.map(l => [l, evalP]).concat(linesX.map(l => [l, evalX]));
  function patternLines(kind) {
    // Mitte: Bereichsmitte (Modell im Bereich) oder Wert
    let cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2;
    if (op.centerMode === 'value') { cx = +op.centerX || 0; cy = +op.centerY || 0; }
    else {
      let sx = 0, sy = 0, c = 0;
      for (let j = 0; j < g.ny; j += 2) for (let i = 0; i < g.nx; i += 2) { const k = j * g.nx + i; if (ctx.Hc[k] > NEG / 2 && (!cmask || cmask[k])) { sx += g.cx(i); sy += g.cy(j); c++; } }
      if (c) { cx = sx / c; cy = sy / c; }
    }
    const rmax = Math.max(...[[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]].map(([x, y]) => Math.hypot(x - cx, y - cy)));
    const out = [];
    if (kind === 'spiral') {
      // archimedische Spirale von innen nach außen, Windungsabstand = Bahnabstand
      const a = stepover / (2 * Math.PI), pts = [];
      let th = 0;
      while (a * th <= rmax) { const r = a * th; pts.push(cx + r * Math.cos(th), cy + r * Math.sin(th)); th += coarse / Math.max(r, coarse); }
      out.push(Float64Array.from(pts));
    } else if (kind === 'radial') {
      // Strahlen von der Mitte; innen ausgedünnt (jede Verdopplung beginnt erst dort, wo der Abstand wieder passt)
      const r0 = Math.max(2 * stepover, +op.radialInner || 0), N0 = Math.max(4, Math.ceil(2 * Math.PI * r0 / stepover));
      let Lmax = 0; while (N0 * 2 ** Lmax * stepover < 2 * Math.PI * rmax) Lmax++;
      const N = N0 * 2 ** Lmax;
      for (let k = 0; k < N; k++) {
        let t = 0; if (k === 0) t = Lmax; else while (t < Lmax && k % 2 ** (t + 1) === 0) t++;
        const lev = Lmax - t, rs = Math.max(+op.radialInner || 0, lev === 0 ? 0 : r0 * 2 ** (lev - 1));
        const a = 2 * Math.PI * k / N, ca = Math.cos(a), sa = Math.sin(a), pts = [];
        for (let r = rs; r <= rmax + 1e-9; r += coarse) pts.push(cx + r * ca, cy + r * sa);
        if (pts.length >= 4) out.push(Float64Array.from(pts));
      }
    } else {
      // Konturparallel: Ringe im Bahnabstand vom Rand des Bereichs (Modell im Bereich) nach innen
      const M = new Uint8Array(g.n);
      for (let k = 0; k < g.n; k++) M[k] = ctx.Hc[k] > NEG / 2 && (!cmask || cmask[k]) ? 1 : 0;
      const inv = new Uint8Array(g.n); for (let k = 0; k < g.n; k++) inv[k] = M[k] ? 0 : 1;
      const d2 = edt(inv, g.nx, g.ny), D = new Float32Array(g.n); let dm = 0;
      for (let k = 0; k < g.n; k++) { D[k] = M[k] ? Math.sqrt(d2[k]) * h : 0; if (D[k] > dm) dm = D[k]; }
      const lev = []; for (let d = Math.min(stepover / 2, dm / 2); d < dm; d += stepover) lev.push(d);
      if (!lev.length) return out;
      const per = isoContoursMulti(D, g.nx, g.ny, lev);
      for (const rings of per) for (const L of rings) {
        // Ringe gleichmäßig abtasten (Rasterpunkte -> Abstand coarse)
        const raw = []; for (let i = 0; i < L.pts.length; i += 2) raw.push(g.x0 + L.pts[i] * h, g.y0 + L.pts[i + 1] * h);
        const pts = [raw[0], raw[1]]; let acc = 0;
        for (let i = 2; i < raw.length; i += 2) { acc += Math.hypot(raw[i] - raw[i - 2], raw[i + 1] - raw[i - 1]); if (acc >= coarse || i === raw.length - 2) { pts.push(raw[i], raw[i + 1]); acc = 0; } }
        if (pts.length >= 6) out.push(Float64Array.from(pts));
      }
    }
    return out;
  }
  const runsAll = [];
  let flip = false;
  for (let li = 0; li < allLines.length; li++) {
    if (li % 20 === 0) cb.progress?.(0.1 + 0.7 * li / allLines.length, `Bahn ${li + 1}/${allLines.length}`);
    const [line, ev] = allLines[li];
    if (li === lines.length) flip = false;
    const nS = line.length / 2;
    const zs = new Array(nS);
    for (let q = 0; q < nS; q++) zs[q] = ev(line[2 * q], line[2 * q + 1]);
    const runs = [];
    for (let q = 0; q < nS; q++) {
      if (zs[q] === null) continue;
      let e = q; while (e + 1 < nS && zs[e + 1] !== null) e++;
      const out = [];
      let sx = line[2 * q], sy = line[2 * q + 1];
      if (q > 0) { [sx, sy] = edge(sx, sy, line[2 * q - 2], line[2 * q - 1]); }
      let px = sx, py = sy, pz = (q > 0) ? zAt(sx, sy) : zs[q];
      out.push(px, py, pz);
      if (q > 0 && Math.hypot(px - line[2 * q], py - line[2 * q + 1]) > 1e-9) { refine(out, px, py, pz, line[2 * q], line[2 * q + 1], zs[q], 0); out.push(line[2 * q], line[2 * q + 1], zs[q]); px = line[2 * q]; py = line[2 * q + 1]; pz = zs[q]; }
      for (let t = q + 1; t <= e; t++) {
        const x = line[2 * t], y = line[2 * t + 1], z = zs[t];
        refine(out, px, py, pz, x, y, z, 0);
        out.push(x, y, z); px = x; py = y; pz = z;
      }
      if (e + 1 < nS) {
        const [ex, ey] = edge(px, py, line[2 * e + 2], line[2 * e + 3]);
        if (Math.hypot(ex - px, ey - py) > 1e-9) { const ez = zAt(ex, ey); refine(out, px, py, pz, ex, ey, ez, 0); out.push(ex, ey, ez); }
      }
      runs.push(out);
      q = e;
    }
    if (op.zigzag !== false && flip && pat !== 'spiral' && pat !== 'offset') { runs.reverse(); for (const r of runs) reverseTriples(r); }
    flip = !flip;
    // nur mit Neigungsgrenze: Splitter kürzer als eine Zustellung (an steilen Kanten erscheint die Neigung im Raster
    // stellenweise flach) weglassen – je ein Rückzug und Eintauchen für 0,08 mm Schnitt (Prüfung 03.12.2026)
    const xyLen = (r) => { let L = 0; for (let q = 3; q < r.length; q += 3) L += Math.hypot(r[q] - r[q - 3], r[q + 1] - r[q - 2]); return L; };
    for (const r0 of runs) if (r0.length >= 6 && !(useSlope && xyLen(r0) < Math.max(0.5, stepover))) runsAll.push({ li, r: simplify(Float64Array.from(r0), 3, tol * 0.5) });   // halbe Genauigkeit: Zwischenpunkte (tol/2) + Weglassen (tol/2) bleiben zusammen in tol
  }
  // Reihenfolge: „Bahn für Bahn“ wie gerechnet, oder „Bereich für Bereich“: immer das nächste Bahnstück, das sich
  // ohne Abheben anschließen lässt (bei Hin und zurück auch umgedreht) – ein Bereich nach dem anderen statt über
  // Wände hin und her
  const byRegion = op.cutOrder === 'region';
  const link = stepover * 2.5;
  const used = new Uint8Array(runsAll.length);
  // Sicherheit (13.11.2026, Zündkerzen-Kopf, Halbkugel mit Bohrung in der Mitte): Bei „Bereich für Bereich“ kam der
  // Fräser nach der unteren Hälfte auf der oberen Hälfte an einem Stück an, dessen Nachbarlinie noch nicht gefräst war –
  // dort greift er in voller Breite ins Geschruppte statt nur um den Bahnabstand (dünner Fräser: Bruchgefahr). Darum
  // kommt ein Bahnstück erst dran, wenn ein Stück der Nachbarlinie daneben (gleiche Richtung, überlappend) schon
  // gefräst ist; nur wenn nichts mehr anschließt, beginnt ein neuer Bereich. Nur bei geraden Linien (Raster/Kreuz).
  const straight = pat !== 'spiral' && pat !== 'radial' && pat !== 'offset';
  const famOf = (q) => (q.li >= lines.length ? 1 : 0);
  const ext = runsAll.map(q => {
    const a = (ang + (famOf(q) ? 90 : 0)) * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a), r = q.r;
    let t0 = Infinity, t1 = -Infinity;
    for (let k = 0; k < r.length; k += 3) { const t = r[k] * dx + r[k + 1] * dy; if (t < t0) t0 = t; if (t > t1) t1 = t; }
    return { f: famOf(q), li: q.li, t0, t1 };
  });
  const byLine = new Map();
  ext.forEach((e, j) => { const key = e.f + ':' + e.li; if (!byLine.has(key)) byLine.set(key, []); byLine.get(key).push(j); });
  const allowed = new Uint8Array(runsAll.length);
  const markUsed = (j) => {
    used[j] = 1;
    const e = ext[j];
    for (const d of [-1, 1]) for (const k of byLine.get(e.f + ':' + (e.li + d)) || []) { const b = ext[k]; if (Math.min(e.t1, b.t1) - Math.max(e.t0, b.t0) > -stepover * 0.5) allowed[k] = 1; }
  };
  for (let cnt = 0, nxt = 0; cnt < runsAll.length; cnt++) {
    let bi = -1, rev = false;
    if (!byRegion || !pb.hasPos) { while (used[nxt]) nxt++; bi = nxt; }
    else {
      const pick = (strict) => {
        let bd = Infinity;
        for (let j = 0; j < runsAll.length; j++) {
          if (used[j] || (strict && !allowed[j])) continue;
          const r = runsAll[j].r, L = r.length;
          const d0 = Math.hypot(r[0] - pb.x, r[1] - pb.y), d1 = Math.hypot(r[L - 3] - pb.x, r[L - 2] - pb.y);
          // gleich gute Kandidaten: Kreuzbahnen erst nach den ersten Bahnen desselben Bereichs
          const pen = (runsAll[j].li >= lines.length) ? link : 0;
          if (d0 + pen < bd) { bd = d0 + pen; bi = j; rev = false; }
          if (op.zigzag !== false && d1 + pen < bd) { bd = d1 + pen; bi = j; rev = true; }
        }
      };
      if (straight) pick(true);
      if (bi < 0) pick(false);
    }
    markUsed(bi);
    let r = runsAll[bi].r;
    if (rev) { r = r.slice(); reverseTriples(r); }
    connectOrTransit(pb, mv, lift, CL, g, r[0], r[1], r[2], link, zFloor, op);
    for (let q = 3; q < r.length; q += 3) pb.push(MOVE.CUT, r[q], r[q + 1], r[q + 2], op.feed);
  }
  mv.retract();
  cb.progress?.(0.95, 'Rohteil nachführen …');
  const sim = new StockSim(g, S, prof);
  sim.run(pb.buf.subarray(0, pb.n * STRIDE), [pb.buf[1], pb.buf[2], hts.safeZ]);
  if (!pb.n) warnings.push('Keine Bahnen erzeugt (Bereich/Steigung/Restmaterial prüfen).');
  if (shankLifted) warnings.push(`Schneide zu kurz: An ${shankLifted} Stellen wird die Bahn angehoben, damit der Schaft nicht im Material reibt (z. B. in einer nicht ganz ausgeräumten Bohrung). Dort bleibt Material stehen – vorher ausräumen oder einen Fräser mit längerer Schneide nehmen.`);
  return { moves: pb.result(), warnings, Sout: S, info: { lines: lines.length + linesX.length, simEvents: sim.events, shankLifted, stepover } };
}
// ---------------------------------------------------------------------------
// Ecken nachfahren (Pencil): eine Bahn entlang jeder Innenkante bzw. Kehle, in der der Fräser zwei Flächen zugleich
// berührt (bewährt: Fusion „Pencil“, Mastercam „Pencil“). Dort knickt die Fläche der Fräserspitze (CL) nach innen.
// Knickzellen → Mittellinie (Verdünnen nach Zhang-Suen) → Züge; jeder Punkt wird quer zur Bahn genau auf den Knick
// geschoben, z kommt aus dem exakten Absenken – die Bahn verletzt das Modell also nie.
export function thinMask(M, nx, ny) {
  const at = (i, j) => (i < 0 || j < 0 || i >= nx || j >= ny ? 0 : M[j * nx + i]);
  let changed = true;
  const del = [];
  while (changed) {
    changed = false;
    for (let pass = 0; pass < 2; pass++) {
      del.length = 0;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        if (!M[j * nx + i]) continue;
        const p = [at(i, j - 1), at(i + 1, j - 1), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1), at(i - 1, j + 1), at(i - 1, j), at(i - 1, j - 1)];
        const B = p.reduce((a, b) => a + b, 0); if (B < 2 || B > 6) continue;
        let A = 0; for (let q = 0; q < 8; q++) if (!p[q] && p[(q + 1) % 8]) A++;
        if (A !== 1) continue;
        if (pass === 0 ? (p[0] * p[2] * p[4] || p[2] * p[4] * p[6]) : (p[0] * p[2] * p[6] || p[0] * p[4] * p[6])) continue;
        del.push(j * nx + i);
      }
      for (const k of del) M[k] = 0;
      if (del.length) changed = true;
    }
  }
  return M;
}
// Mittellinie in Züge zerlegen (Zellindizes): von Enden aus, dann die geschlossenen Ringe
export function traceSkeleton(M, nx, ny) {
  const nb = (k) => { const i = k % nx, j = (k / nx) | 0, out = []; for (const [di, dj] of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]]) { const a = i + di, b = j + dj; if (a >= 0 && b >= 0 && a < nx && b < ny && M[b * nx + a]) out.push(b * nx + a); } return out; };
  const seen = new Uint8Array(M.length), chains = [];
  const walk = (k0) => { const c = [k0]; seen[k0] = 1; let k = k0; for (;;) { const nx2 = nb(k).filter(q => !seen[q]); if (!nx2.length) break; k = nx2[0]; seen[k] = 1; c.push(k); } return c; };
  for (let k = 0; k < M.length; k++) if (M[k] && !seen[k] && nb(k).length === 1) chains.push(walk(k));
  for (let k = 0; k < M.length; k++) if (M[k] && !seen[k]) { const c = walk(k); if (c.length > 2 && nb(c[c.length - 1]).includes(c[0])) c.push(c[0]); chains.push(c); }
  return chains;
}
function opPencil(ctx, op, tool, Sin, cb) {
  const g = ctx.grid, prof = toolProfile(tool), R = prof.R, h = g.h, nx = g.nx, ny = g.ny, n = g.n;
  const warnings = [];
  const hts = heights(ctx, op), zFloor = hts.bottom;
  cb.progress?.(0.02, 'Werkzeugform auf Modell absenken …');
  const sr = +op.stockRadial || 0, sa = +op.stockAxial || 0;
  const CL = cachedCL(ctx, 'c', tool, prof, sr, sa);
  // genaues Absenken auf das Dreiecksnetz (Aufmaß seitlich: Profil verschoben, Boden: angehoben)
  const mq = new MeshQuery(ctx.meshPos, profOffset(prof, sr));
  // Schaft (dicker als die Schneide, ab Schneidenlänge) darf nicht ins Material – wie beim Schlichten
  const mqS = prof.hasShank ? new MeshQuery(ctx.meshPos, flatProf(prof.Rmax + sr)) : null;
  const drop = (x, y) => { let v = mq.drop(x, y); if (mqS) { const w = mqS.drop(x, y); if (w > NEG / 2 && w - prof.flute > v) v = w - prof.flute; } return v > NEG / 2 ? v + sa : v; };
  const cmask = centerMask(op.boundary, g, ctx.meshPos, R);
  const rest = op.restOnly ? restMaskFor(Sin, CL, g, R, Math.max(0.005, +op.restThreshold || 0.05), zFloor) : null;
  // Schaftschutz auch gegen das Rohteil (wie Parallel; drop prüft nur das Modell): Steht im Fräserkreis Material höher
  // als die Schneide (z. B. Schrupp-Aufmaß an einer hohen Wand), dort keine Ecke fahren (Prüfung 03.12.2026: Kugel Ø2,
  // Schneide 6 – 4–17 Schaftberührungen, Bahn lief außen ums Teil)
  const shankTop = prof.flute ? diskMax(Sin, g.nx, g.ny, Math.max(R, prof.Rmax || R) / h + 0.75) : null;   // Schaftradius
  const shankMin = (x, y) => { if (!shankTop) return NEG; const k = cellOf(g, x, y); return k < 0 || shankTop[k] <= NEG / 2 ? NEG : shankTop[k] - prof.flute + 0.02; };
  let shankSkip = 0;
  // 1. Knick nach innen: Steigung davor/danach in vier Richtungen (Winkel zwischen beiden ≥ Mindestwinkel)
  const minA = Math.max(5, Math.min(89, +op.pencilAngle || 30)) * Math.PI / 180;
  const M = new Uint8Array(n);
  const dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];
  for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const k = j * nx + i, c = CL[k];
    if (c <= NEG / 2 || c < zFloor - 1e-6 || c > hts.top + 1e-6 || (cmask && !cmask[k]) || (rest && !rest[k])) continue;
    // Fräser hängt hoch über dem Modell (z. B. diagonal in einer Taschenecke auf beiden Oberkanten): keine Innenkante
    if (ctx.Hc[k] > NEG / 2 && c - ctx.Hc[k] > R + sa + 2 * h) continue;
    // über eine und zwei Zellen (liegt der Knick genau zwischen zwei Zellen, sieht ihn eine Zelle nur halb)
    let hit = false;
    for (const [di, dj] of dirs) for (let s = 1; s <= 2 && !hit; s++) {
      const ia = i - s * di, ja = j - s * dj, ib = i + s * di, jb = j + s * dj;
      if (ia < 0 || ib < 0 || ia >= nx || ib >= nx || ja < 0 || jb < 0 || ja >= ny || jb >= ny) continue;
      const a = CL[ja * nx + ia], b = CL[jb * nx + ib]; if (a <= NEG / 2 || b <= NEG / 2) continue;
      const d = s * h * Math.hypot(di, dj);
      if (Math.atan((b - c) / d) - Math.atan((c - a) / d) > minA) hit = true;
    }
    if (hit) M[k] = 1;
  }
  cb.progress?.(0.3, 'Ecken suchen …');
  thinMask(M, nx, ny);
  const chains = traceSkeleton(M, nx, ny);
  // 2. Punkte quer zur Bahn auf den Knick schieben (feines Abtasten mit dem exakten Absenken)
  const minLen = Math.max(0, +op.pencilMinLen || 0);
  const polys = [];
  for (let ci = 0; ci < chains.length; ci++) {
    if (ci % 50 === 0) cb.progress?.(0.35 + 0.45 * ci / chains.length, `Ecke ${ci + 1}/${chains.length}`);
    const c = chains[ci];
    if (c.length < 2) continue;
    // höchstens alle 0,2 mm ein Punkt (die Mittellinie hat einen je Zelle); Enden bleiben
    const P0 = c.map(k => [g.cx(k % nx), g.cy((k / nx) | 0)]), stepN = Math.max(1, Math.round(0.2 / h)), P = P0.filter((_, q) => q % stepN === 0 || q === P0.length - 1);
    const out = [];
    for (let q = 0; q < P.length; q++) {
      const A = P[Math.max(0, q - 1)], B = P[Math.min(P.length - 1, q + 1)];
      let tx = B[0] - A[0], ty = B[1] - A[1]; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      const mx = -ty, my = tx, [px, py] = P[q];
      // quer zur Bahn abtasten: grob (±5 Zellen, Schritt h/4, auch Ecken der Mittellinie erreichen die Ecke), dann fein
      // um den besten Punkt (Schritt h/32). Knick = zweite Differenz über ±2 Schritte; bei gleich starkem Knick
      // (senkrechte Wand: Sprung) der Punkt am weitesten zur Wand hin.
      const zt = (t) => drop(px + mx * t, py + my * t);
      const up = Math.sign(zt(5 * h) - zt(-5 * h)) || 1;
      const search = (t0, t1, st) => {
        const ns = Math.round((t1 - t0) / st), zs = []; for (let s = -2; s <= ns + 2; s++) zs.push(zt(t0 + s * st));
        let best = -Infinity, bt = (t0 + t1) / 2; const ks = [];
        for (let s = 0; s <= ns; s++) { const kk = zs[s + 4] + zs[s] - 2 * zs[s + 2]; ks.push([t0 + s * st, kk]); if (kk > best) best = kk; }
        let first = true; for (const [t, kk] of ks) if (kk >= 0.9 * best && (first || t * up > bt * up)) { bt = t; first = false; }
        return best > 0 ? bt : null;
      };
      let bt = search(-5 * h, 5 * h, h / 4);
      if (bt === null) bt = 0; else bt = search(bt - h / 4, bt + h / 4, h / 32) ?? bt;
      const x = px + mx * bt, y = py + my * bt, zm = drop(x, y), zz = Math.max(zm, zFloor);
      // kein Modell unter dem Fräser (neben dem Teil) bzw. Schaft am Rohteil: Stück hier beenden – vorher ging es auf
      // die Tiefengrenze hinunter und wieder hoch bzw. der Schaft rieb im Aufmaß
      const shk = shankMin(x, y) > zz + 0.01;
      if (shk) shankSkip++;
      if (zz > hts.top + 1e-6 || zm <= NEG / 2 || shk) { if (out.length > 1) polys.push(out.splice(0)); else out.length = 0; continue; }
      out.push([x, y, zz]);
    }
    if (out.length > 1) polys.push(out);
  }
  // zu kurze Stücke weglassen, dann der Reihe nach (nächstes Ende zuerst) fahren
  const len = (p) => { let L = 0; for (let q = 1; q < p.length; q++) L += Math.hypot(p[q][0] - p[q - 1][0], p[q][1] - p[q - 1][1]); return L; };
  // Ecken der Bahn (Taschenecke): Die Mittellinie schneidet sie ab. Schnittpunkt der Geraden davor und danach einfügen,
  // wenn der Fräser dort noch auf gleicher Höhe in der Kehle sitzt (nicht an der Wand hochsteigt).
  const corners = (p) => {
    const o = [p[0]];
    for (let q = 1; q < p.length; q++) {
      if (q >= 2 && q + 1 < p.length) {
        const [a, b, c, d] = [p[q - 2], p[q - 1], p[q], p[q + 1]];
        const ux = b[0] - a[0], uy = b[1] - a[1], vx = d[0] - c[0], vy = d[1] - c[1], den = ux * vy - uy * vx;
        const turn = Math.abs(Math.atan2(den, ux * vx + uy * vy));
        if (turn > 0.5 && Math.abs(den) > 1e-12) {
          const t = ((c[0] - b[0]) * vy - (c[1] - b[1]) * vx) / den, x = b[0] + ux * t, y = b[1] + uy * t;
          if (t > 0 && Math.hypot(x - b[0], y - b[1]) < 4 * h + 0.2) {
            // genau in der Ecke berührt der Fräser beide Wände nur tangential – bis knapp davor (Halbieren)
            const zMax = Math.max(b[2], c[2]) + tol, okAt = (f) => { const xf = b[0] + (x - b[0]) * f, yf = b[1] + (y - b[1]) * f; return Math.max(drop(xf, yf), zFloor, shankMin(xf, yf)) <= zMax; };
            let lo = 0, hi = 1; if (okAt(1)) lo = 1; else for (let it = 0; it < 10; it++) { const m = (lo + hi) / 2; if (okAt(m)) lo = m; else hi = m; }
            if (lo > 0.5) { const xx = b[0] + (x - b[0]) * lo, yy = b[1] + (y - b[1]) * lo; o.push([xx, yy, Math.max(drop(xx, yy), zFloor)]); }
          }
        }
      }
      o.push(p[q]);
    }
    return o;
  };
  const tol = Math.max(0.001, +op.tolerance || 0.01);
  // zwischen zwei Punkten nie unter die Fläche. Liegt die Mitte höher (Bogen um einen Zapfen: die Sehne schneidet
  // nach innen), den Mittelpunkt quer zur Sehne zurück in die Kehle schieben; geht das nicht, bleibt er oben, und an
  // einem Sprung fährt der Fräser erst senkrecht hoch bzw. erst waagrecht und dann hinunter.
  const dense = (p) => {
    const o = [p[0]];
    const sub = (a, b, d) => {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]), zc = (a[2] + b[2]) / 2;
      let x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2, z = Math.max(drop(x, y), zFloor, shankMin(x, y));
      if (!(z > zc + 0.002) && (d >= 2 || L <= h)) return;
      if (z > zc + 0.002 && L > 0.01) {
        const nx2 = -(b[1] - a[1]) / (L || 1), ny2 = (b[0] - a[0]) / (L || 1);
        for (let q = 1; q <= 16; q++) {
          const t = q * Math.max(L, h) / 16; let hit = false;
          for (const sg of [1, -1]) { const xx = x + nx2 * t * sg, yy = y + ny2 * t * sg, zz = Math.max(drop(xx, yy), zFloor, shankMin(xx, yy)); if (zz <= zc + 0.002) { x = xx; y = yy; z = zz; hit = true; break; } }
          if (hit) break;
        }
      }
      if (d > 10 || L < 0.01) {
        // Sprung auf kurzem Stück: über die höhere Ecke fahren statt schräg durch die Kante
        if (Math.abs(a[2] - b[2]) > 0.002) o.push(a[2] < b[2] ? [a[0], a[1], b[2]] : [b[0], b[1], a[2]]);
        return;
      }
      const m = [x, y, z]; sub(a, m, d + 1); o.push(m); sub(m, b, d + 1);
    };
    for (let q = 1; q < p.length; q++) { sub(p[q - 1], p[q], 0); o.push(p[q]); }
    return o;
  };
  let todo = polys.filter(p => len(p) >= Math.max(minLen, 2 * h)).map(corners).map(dense);
  const S = Sin.slice(), pb = new PathBuilder(), lift = new LiftMap(g, CL, R);
  lift.setStock(Sin);
  const mv = new Mover(pb, op, hts, lift, S, g, R, ctx.Hc);
  mv.drop = drop; mv.zMin = shankMin;
  let cx = 0, cy = 0, first = true;
  while (todo.length) {
    let bi = 0, rev = false, bd = Infinity;
    if (!first) for (let q = 0; q < todo.length; q++) {
      const p = todo[q], d0 = Math.hypot(p[0][0] - cx, p[0][1] - cy), d1 = Math.hypot(p[p.length - 1][0] - cx, p[p.length - 1][1] - cy);
      if (d0 < bd) { bd = d0; bi = q; rev = false; } if (d1 < bd) { bd = d1; bi = q; rev = true; }
    }
    first = false;
    const p = todo.splice(bi, 1)[0]; if (rev) p.reverse();
    const r = simplify(Float64Array.from(p.flat()), 3, tol);
    connectOrTransit(pb, mv, lift, CL, g, r[0], r[1], r[2], R, zFloor, op);
    for (let q = 3; q < r.length; q += 3) pb.push(MOVE.CUT, r[q], r[q + 1], r[q + 2], op.feed);
    cx = r[r.length - 3]; cy = r[r.length - 2];
  }
  mv.retract();
  cb.progress?.(0.95, 'Rohteil nachführen …');
  const sim = new StockSim(g, S, prof);
  if (pb.n) sim.run(pb.buf.subarray(0, pb.n * STRIDE), [pb.buf[1], pb.buf[2], hts.safeZ]);
  if (!pb.n) warnings.push('Keine Ecken gefunden (Knickwinkel, Bereich oder Restmaterial prüfen).');
  if (shankSkip) warnings.push(`Schneide zu kurz: An ${shankSkip} Stellen fehlt die Eckenbahn, weil der Schaft dort das Rohteil berühren würde (z. B. Aufmaß an einer hohen Wand). Vorher genauer schlichten oder einen Fräser mit längerer Schneide nehmen.`);
  return { moves: pb.result(), warnings, Sout: S, info: { chains: polys.length, simEvents: sim.events } };
}
function reverseTriples(a) {
  const n = a.length / 3;
  for (let i = 0; i < n / 2; i++) {
    const j = n - 1 - i;
    for (let d = 0; d < 3; d++) { const t = a[3 * i + d]; a[3 * i + d] = a[3 * j + d]; a[3 * j + d] = t; }
  }
}
// Kurze Verbindung entlang der Oberfläche, sonst anheben
function connectOrTransit(pb, mv, lift, CL, g, x, y, z, maxDist, zFloor, op) {
  if (pb.hasPos) {
    const d = Math.hypot(x - pb.x, y - pb.y);
    if (d <= maxDist && d > 1e-6) {
      // entlang der CL-Fläche verbinden, wenn das Material nicht höher ist als die Bahn
      const n = Math.max(2, Math.ceil(d / g.h));
      const pts = [];
      const ok = true;
      let qx = pb.x, qy = pb.y, qz = pb.z;
      for (let s = 1; s <= n; s++) {
        const t = s / n, px = pb.x + (x - pb.x) * t, py = pb.y + (y - pb.y) * t;
        // kurze Verbindung folgt der Fläche wie eine Schlichtbahn (schneidet höchstens Aufmaß)
        const c = s === n ? z : Math.max(mv.drop ? mv.drop(px, py) : sampleBilinear(CL, g, px, py), zFloor, mv.zMin ? mv.zMin(px, py) : NEG);
        // genaue Zwischenpunkte wie in der Bahn (Kanten nicht anschneiden)
        if (mv.refine) mv.refine(pts, qx, qy, qz, px, py, c, 0);
        if (s < n) pts.push(px, py, c);
        qx = px; qy = py; qz = c;
      }
      if (ok) {
        for (let q = 0; q < pts.length; q += 3) pb.push(MOVE.LINK, pts[q], pts[q + 1], pts[q + 2], op.feed);
        pb.push(MOVE.LINK, x, y, z, op.feed);
        return;
      }
    } else if (d <= 1e-6 && Math.abs(pb.z - z) < 1e-6) return;
  }
  mv.transit(x, y, Math.max(z, mv.enterHeight(x, y, z)), z);
}

// Schräg einfahren entlang einer Bahn (x,y-Paare): hin und her auf dem ersten Stück (höchstens Lr), bis z erreicht ist,
// dann zurück zum Bahnanfang. Für Stellen, an denen über der Bahn noch dickes Material steht (statt senkrecht hinein).
export function rampAlong(pb, P, zFrom, z, rampTan, feed, rampFeed, Lr) {
  const run = [[P[0], P[1]]]; let acc = 0;
  for (let i = 2; i < P.length && acc < Lr; i += 2) {
    const ax = P[i - 2], ay = P[i - 1], bx = P[i], by = P[i + 1], l = Math.hypot(bx - ax, by - ay);
    if (acc + l >= Lr) { const t = (Lr - acc) / l; run.push([ax + (bx - ax) * t, ay + (by - ay) * t]); acc = Lr; break; }
    run.push([bx, by]); acc += l;
  }
  if (acc < 0.2) { pb.push(MOVE.PLUNGE, P[0], P[1], z, rampFeed); return; }
  let zc = zFrom, fwd = true, guard = 0;
  while (zc > z + 1e-6 && guard++ < 5000) {
    const seq = fwd ? run.slice(1) : run.slice(0, -1).reverse();
    let px = pb.x, py = pb.y;
    for (const [x, y] of seq) { zc = Math.max(z, zc - Math.hypot(x - px, y - py) * rampTan); pb.push(MOVE.RAMP, x, y, zc, rampFeed); px = x; py = y; }
    fwd = !fwd;
  }
  if (!fwd) for (const [x, y] of run.slice(0, -1).reverse()) pb.push(MOVE.CUT, x, y, z, feed);
}

// ---------------------------------------------------------------------------
// Wasserlinie

// Wasserlinie: Bahnen der Ebenen a … b−1. Die Ebenen hängen nicht voneinander ab – sie laufen im Rechner-Pool auf
// mehreren Kernen; ohne Pool der Reihe nach (gleiche Stücke, gleiches Ergebnis).
export function wlLevels(W, a, b) {
  const { CL, cmask, rest, op, levels } = W, g = W.grid instanceof Grid ? W.grid : Grid.from(W.grid);
  const prof = toolProfile(W.tool), R = prof.R, h = g.h, n = g.n;
  const hitsW = meshHits(W.mctx, prof, Math.max(0, +op.stockRadial || 0), Math.max(0, +op.stockAxial || 0));
  const tMin = Math.tan(Math.max(0, Math.min(89, +op.minSlope || 0)) * Math.PI / 180);
  const tol = Math.max(0.001, +op.tolerance || 0.01);
  const F = new Float32Array(n);
  const climb = op.climb !== false;
  // Steigung der Werkzeug-Höhenkarte: größter Anstieg in 8 Richtungen (an Außenecken liegen beide Punkte einer
  // Mittendifferenz sonst auf derselben Seite der Wand, die Wand gälte dort als flach und die Bahn risse ab)
  const steepness = (x, y) => {
    const c = sampleBilinear(CL, g, x, y);
    let m = Math.hypot((sampleBilinear(CL, g, x + h, y) - sampleBilinear(CL, g, x - h, y)) / (2 * h), (sampleBilinear(CL, g, x, y + h) - sampleBilinear(CL, g, x, y - h)) / (2 * h));
    for (let a = 0; a < 8; a++) { const dx = Math.cos(a * Math.PI / 4) * h, dy = Math.sin(a * Math.PI / 4) * h; m = Math.max(m, Math.abs(sampleBilinear(CL, g, x + dx, y + dy) - c) / h); }
    return m;
  };
  let prevMask = null, prevLoops = null;
  const all = [];
  // Konturen dürfen nur übernommen werden, wenn ihre Punkte an senkrechten Sprüngen liegen
  // (dort ist die Lage unabhängig von z); bei schrägen Flächen ändert sie sich mit z.
  const wallOnly = (L) => !!L && L.soft === 0;
  // Ebene genau auf einer ebenen Fläche (z. B. Fuß einer Kuppel auf einer Oberseite): dort berührt der Fräser Fläche
  // und Wand zugleich, die Kontur zerfiele in Stücke – knapp darüber legen
  const zAt = (li) => { const z = levels[li]; let flat = 0; for (let k = 0; k < n; k++) if (Math.abs(CL[k] - z) < 0.002) flat++; return flat > 20 ? z + 0.01 : z; };
  const maskAt = (z) => { const mask = new Uint8Array(n); for (let k = 0; k < n; k++) mask[k] = CL[k] > z ? 1 : 0; return mask; };
  // gleiche Kontur wie eine Ebene höher (senkrechte Wände)? Dann Konturen übernehmen
  const loopsAt = (z, mask) => {
    if (prevMask && equalU8(mask, prevMask) && wallOnly(prevLoops)) return prevLoops;
    // knapp über z: Auf Bodenhöhe ist der Boden frei (sonst gilt er als Wand, und die Kontur läuft am falschen Rand)
    for (let k = 0; k < n; k++) F[k] = CL[k] > NEG / 2 ? CL[k] - z - 1e-3 : -1;
    prevLoops = isoContours(F, g.nx, g.ny, null, 10 * h); prevMask = mask;
    return prevLoops;
  };
  // Stand der übernommenen Konturen wie bei der Rechnung von oben her: zurück bis zum Anfang der gleichen Ebenen,
  // von dort aus vorwärts (so liefert jede Aufteilung der Ebenen dasselbe Ergebnis)
  if (a > 0) {
    const mA = maskAt(zAt(a - 1));
    let r = a - 1;
    while (r > 0 && equalU8(maskAt(zAt(r - 1)), mA)) r--;
    for (let li = r; li < a; li++) loopsAt(zAt(li), mA);
  }
  for (let li = a; li < b; li++) {
    const z = zAt(li), loops = loopsAt(z, maskAt(z));
    // Punkte filtern (Bereich, Steigung, Rest) -> offene/geschlossene Züge
    const pieces = [];
    for (const L of loops) {
      const p = L.pts, m = p.length / 2;
      let cur = null;
      const keep = [], base = [];
      for (let q = 0; q < m; q++) {
        const x = g.x0 + p[2 * q] * h, y = g.y0 + p[2 * q + 1] * h;
        const k = cellOf(g, x, y);
        const okB = k >= 0 && (!cmask || cmask[k]) && (!rest || rest[k]);
        base.push(okB);
        keep.push(okB && !(tMin > 0 && steepness(x, y) < tMin));
      }
      // kurze Stellen, die nur wegen der Neigung fehlen (z. B. am Fuß einer Kuppel), mitnehmen statt die Bahn dort zu
      // trennen: sonst hebt der Fräser für ein paar Zehntel ab
      if (tMin > 0) for (let q = 0; q < m; q++) {
        if (keep[q] || !base[q] || q === 0 || !keep[q - 1]) continue;
        let e = q, len = 0;
        while (e < m && !keep[e] && base[e]) { len += Math.hypot(p[2 * e] - p[2 * e - 2], p[2 * e + 1] - p[2 * e - 1]) * h; e++; }
        if (e < m && keep[e] && len <= Math.max(1, R)) for (let f = q; f < e; f++) keep[f] = true;
        q = e - 1;
      }
      for (let q = 0; q < m; q++) {
        if (keep[q]) { if (!cur) { cur = []; pieces.push(cur); } cur.push(g.x0 + p[2 * q] * h, g.y0 + p[2 * q + 1] * h); } else cur = null;
      }
      // geschlossene Schleife: erstes und letztes Stück verbinden
      if (L.closed && keep[0] && keep[keep.length - 1] && pieces.length >= 2 && !keep.every(Boolean)) {
        const last = pieces.pop(), first = pieces.find(pp => pp.length && pp[0] === g.x0 + p[0] * h && pp[1] === g.y0 + p[1] * h);
        if (first) { const merged = last.concat(first.slice(2)); first.length = 0; first.push(...merged); } else pieces.push(last);
      }
    }
    // jeden Punkt exakt an die Wand legen (Werkzeug gegen die Dreiecke des Modells, nicht nur gegen das Raster):
    // glatt statt treppig, dazwischen Punkte bis zur Toleranz. Punkte ohne sichere Lage fallen weg.
    // ungültige Punkte trennen den Zug (nie über eine Lücke hinweg verbinden)
    for (const pp of pieces.splice(0)) {
      const ex = exactContour(pp, z, hitsW, CL, g, tol);
      let cur = [];
      for (let q = 0; q < ex.length; q += 3) { if (ex[q + 2]) cur.push(ex[q], ex[q + 1]); else { if (cur.length >= 4) pieces.push(cur); cur = []; } }
      if (cur.length >= 4) pieces.push(cur);
    }
    // Splitter (kürzer als R/2, mindestens 0,5 mm) weglassen: dort lässt sich weder sinnvoll schlichten noch schräg einfahren
    const minLen = Math.max(0.5, R / 2);
    for (const pp of pieces) if (pp.length >= 4 && (() => { let L = 0; for (let q = 2; q < pp.length && L < minLen; q += 2) L += Math.hypot(pp[q] - pp[q - 2], pp[q + 1] - pp[q - 1]); return L >= minLen; })()) {
      let a = Float64Array.from(pp);
      if (!climb) { const b = new Float64Array(a.length); for (let q = 0; q < a.length / 2; q++) { b[2 * q] = a[a.length - 2 - 2 * q]; b[2 * q + 1] = a[a.length - 1 - 2 * q]; } a = b; }
      const P = arcPath(a, tol, 0.0015, (x, y) => !hitsW(x, y, z));
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let q = 0; q < P.length; q += 2) { if (P[q] < x0) x0 = P[q]; if (P[q] > x1) x1 = P[q]; if (P[q + 1] < y0) y0 = P[q + 1]; if (P[q + 1] > y1) y1 = P[q + 1]; }
      all.push({ li, z, P, box: [x0, y0, x1, y1] });
    }
  }
  return all;
}

async function opWaterline(ctx, op, tool, Sin, cb) {
  const g = ctx.grid, prof = toolProfile(tool), R = prof.R, h = g.h, n = g.n;
  const warnings = [];
  if (+op.stockRadial < 0) warnings.push('Negatives Aufmaß seitlich wirkt bei „Parallel“ und „Wasserlinie“ nicht – die Wände werden auf Maß gefräst. Für ein Untermaß Adaptiv-Schlichten oder „Ecken“ nehmen.');
  const hts = heights(ctx, op);
  cb.progress?.(0.02, 'Werkzeugform auf Modell absenken …');
  const CL = cachedCL(ctx, 'c', tool, prof, +op.stockRadial || 0, +op.stockAxial || 0);
  const cmask = centerMask(op.boundary, g, ctx.meshPos, R);
  const rest = op.restOnly ? restMaskFor(Sin, CL, g, R, Math.max(0.005, +op.restThreshold || 0.05), heights(ctx, op).bottom) : null;
  cb.progress?.(0.03, 'Modell für die exakte Wandlage vorbereiten …');
  const hitsW = meshHits(ctx, prof, Math.max(0, +op.stockRadial || 0), Math.max(0, +op.stockAxial || 0));
  const S = Sin.slice();
  const pb = new PathBuilder();
  const lift = new LiftMap(g, CL, R);
  lift.setStock(Sin);
  const mv = new Mover(pb, op, hts, lift, S, g, R, ctx.Hc);
  const levels = stepLevels(hts.top, hts.bottom, Math.max(0.01, +op.stepdown || 0.2));
  // Ebenen in Stücken zu WL_CHUNK: mit Rechner-Pool parallel, sonst der Reihe nach
  const chunks = [];
  for (let a = 0; a < levels.length; a += WL_CHUNK) chunks.push({ a, b: Math.min(levels.length, a + WL_CHUNK) });
  const all = [];
  if (ctx.pool && chunks.length > 1) {
    const res = await ctx.pool.map('wl', { mesh: ctx.meshPos, CL, cmask, rest }, { grid: g.toJSON(), op, tool, levels }, chunks,
      (d, N) => cb.progress?.(0.05 + 0.85 * d / N, `Ebenen ${Math.min(levels.length, d * WL_CHUNK)}/${levels.length} (${ctx.pool.size} Kerne)`));
    for (const r of res) all.push(...r);
  } else {
    const W = { grid: g, CL, cmask, rest, op, tool, levels, mctx: ctx };
    for (const c of chunks) { cb.progress?.(0.05 + 0.85 * c.a / levels.length, `Ebene ${c.a + 1}/${levels.length}`); all.push(...wlLevels(W, c.a, c.b)); }
  }
  // Tiefe je Seite (innen/außen): Bahnstücke unter der Grenze ihrer Seite weglassen
  const ban = sideBan(op.boundary, ctx.stock.zmax, ctx.Hc, g);
  if (ban) {
    const keep = [];
    for (const it of all) {
      const P = it.P, m = P.length / 2, ok = new Uint8Array(m);
      let nOk = 0;
      for (let q = 0; q < m; q++) { const k = cellOf(g, P[2 * q], P[2 * q + 1]); ok[q] = k < 0 || !ban(k, it.z) ? 1 : 0; nOk += ok[q]; }
      if (nOk === m) { keep.push(it); continue; }
      const closed = m > 3 && Math.hypot(P[0] - P[P.length - 2], P[1] - P[P.length - 1]) < 1e-6;
      const runs = [];
      for (let q = 0; q < m; q++) { if (!ok[q]) continue; let e = q; while (e + 1 < m && ok[e + 1]) e++; runs.push([q, e]); q = e; }
      // geschlossene Schleife: Stück über den Anfang hinweg zusammenhängen
      if (closed && runs.length > 1 && runs[0][0] === 0 && runs[runs.length - 1][1] === m - 1) {
        const [a, b] = runs.pop(), [, e0] = runs.shift();
        const pts = [...P.subarray(2 * a, 2 * b + 2), ...P.subarray(2, 2 * e0 + 2)];
        if (pts.length >= 4) keep.push(Object.assign({}, it, { P: Float64Array.from(pts) }));
      }
      for (const [a, b] of runs) if (b > a) keep.push(Object.assign({}, it, { P: P.slice(2 * a, 2 * b + 2) }));
    }
    all.length = 0; all.push(...keep);
  }
  // Reihenfolge: „Ebene für Ebene“ (nächstgelegener Zug je Ebene) oder „Bereich für Bereich“ (ein Bereich erst ganz
  // nach unten, dann der nächste – weniger Wege zwischen weit auseinander liegenden Inseln)
  const byRegion = op.cutOrder === 'region';
  const startOf = (P, x, y) => {
    // geschlossene Schleife: Abstand zum nächstgelegenen Punkt
    const closed = Math.hypot(P[0] - P[P.length - 2], P[1] - P[P.length - 1]) < 1e-6 && P.length > 6;
    if (!closed) return Math.hypot(P[0] - x, P[1] - y);
    let bd = Infinity; for (let q = 0; q < P.length - 2; q += 2) { const d = Math.hypot(P[q] - x, P[q + 1] - y); if (d < bd) bd = d; }
    return bd;
  };
  const stepZ = Math.max(0.01, +op.stepdown || 0.2);
  const used = new Uint8Array(all.length);
  // Ebenenwechsel schräg: liegt der Anfang der nächsten Ebene direkt unter dem Fräser, ohne Abheben schräg hinunter
  const freeLink3 = (ax, ay, az, bx, by, bz) => { const L = Math.hypot(bx - ax, by - ay, bz - az), k = Math.max(2, Math.ceil(L / 0.02)); for (let q = 1; q < k; q++) { const t = q / k; if (hitsW(ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t)) return false; } return true; };
  // Viertelkreis (Radius d) von der freien Seite, endet tangential am Bahnanfang; Startpunkt ohne Material unter dem Fräser
  const leadArc = (P, z) => {
    if (P.length < 4) return null;
    const x0 = P[0], y0 = P[1];
    let tx = P[2] - x0, ty = P[3] - y0; const tl = Math.hypot(tx, ty); if (tl < 1e-9) return null; tx /= tl; ty /= tl;
    for (const d of [Math.min(R, 1.5), 0.5 * R]) for (const sg of [1, -1]) {
      const nx = -ty * sg, ny = tx * sg;   // zur freien Seite
      if (hitsW(x0 + nx * 0.3 * d, y0 + ny * 0.3 * d, z)) continue;
      const cx = x0 + nx * d, cy = y0 + ny * d, pts = [];
      let ok = true;
      for (let k = 0; k <= 8 && ok; k++) {
        const ph = Math.PI / 2 * k / 8, x = cx + d * (-Math.cos(ph) * tx - Math.sin(ph) * nx), y = cy + d * (-Math.cos(ph) * ty - Math.sin(ph) * ny);
        if (k < 8 && hitsW(x, y, z)) ok = false;
        pts.push(x, y);
      }
      if (ok && materialTop(Sin, ctx.Hc, g, pts[0], pts[1], R) <= z + 0.02) return pts;
    }
    return null;
  };
  for (let cnt = 0; cnt < all.length; cnt++) {
    let bi = -1, bd = Infinity, bl = Infinity, bp = 3;
    for (let j = 0; j < all.length; j++) {
      if (used[j]) continue;
      const it = all[j], d = pb.hasPos ? startOf(it.P, pb.x, pb.y) : 0;
      if (!byRegion) { if (it.li < bl || (it.li === bl && d < bd)) { bi = j; bd = d; bl = it.li; } continue; }
      // erst nahe Stücke derselben Ebene (sonst nähme der Kugelfräser von unten schon weg, was oben noch kommt),
      // dann gleich darunter weiter, sonst oberste offene Ebene, dort nächstgelegen
      const nearBy = pb.hasPos && d <= 2 * R + 3 * h;
      const pr = nearBy && Math.abs(it.z - pb.z) < 1e-6 ? 0 : nearBy && it.z < pb.z - 1e-6 && it.z >= pb.z - 1.5 * stepZ - 1e-6 ? 1 : 2;
      if (pr < bp || (pr === bp && (pr < 2 ? d < bd : (it.li < bl || (it.li === bl && d < bd))))) { bi = j; bd = d; bl = it.li; bp = pr; }
    }
    if (bi < 0) break;
    used[bi] = 1;
    const { z } = all[bi];
    let P = all[bi].P;
    // geschlossene Schleife: am nächstgelegenen Punkt beginnen
    const closed = Math.hypot(P[0] - P[P.length - 2], P[1] - P[P.length - 1]) < 1e-6 && P.length > 6;
    if (closed && pb.hasPos) {
      let best = 0, bdd = Infinity;
      for (let q = 0; q < P.length / 2 - 1; q++) { const d = Math.hypot(P[2 * q] - pb.x, P[2 * q + 1] - pb.y); if (d < bdd) { bdd = d; best = q; } }
      if (best > 0) {
        const m = P.length / 2 - 1, R2 = new Float64Array(P.length);
        for (let q = 0; q <= m; q++) { const s = (best + q) % m; R2[2 * q] = P[2 * s]; R2[2 * q + 1] = P[2 * s + 1]; }
        P = R2;
      }
    }
    const x0 = P[0], y0 = P[1];
    // kurze Verbindung unten nur, wenn sie exakt frei ist (an Außenecken schnitte die Gerade sonst ins Modell)
    const freeLink = (ax, ay, bx, by) => { const L = Math.hypot(bx - ax, by - ay), k = Math.max(2, Math.ceil(L / 0.02)); for (let q = 1; q < k; q++) if (hitsW(ax + (bx - ax) * q / k, ay + (by - ay) * q / k, z)) return false; return true; };
    const sameLevelClose = pb.hasPos && Math.abs(pb.z - z) < 1e-6 && Math.hypot(pb.x - x0, pb.y - y0) < 3 * h && freeLink(pb.x, pb.y, x0, y0);
    // schräg; an gewölbten Flächen (Sehne ginge ins Modell) erst waagerecht, dann senkrecht – oder umgekehrt
    let stepDown = null;
    if (!sameLevelClose && pb.hasPos && z < pb.z - 1e-6 && pb.z - z <= 1.5 * stepZ + 1e-6 && Math.hypot(pb.x - x0, pb.y - y0) <= Math.max(3 * h, R)) {
      const ax = pb.x, ay = pb.y, az = pb.z;
      if (freeLink3(ax, ay, az, x0, y0, z)) stepDown = [];
      else if (freeLink3(ax, ay, az, x0, y0, az) && freeLink3(x0, y0, az, x0, y0, z)) stepDown = [x0, y0, az];
      else if (freeLink3(ax, ay, az, ax, ay, z) && freeLink3(ax, ay, z, x0, y0, z)) stepDown = [ax, ay, z];
    }
    if (stepDown) { if (stepDown.length) pb.push(MOVE.LINK, stepDown[0], stepDown[1], stepDown[2], op.feed); pb.push(MOVE.LINK, x0, y0, z, op.feed); }
    else if (sameLevelClose) pb.push(MOVE.LINK, x0, y0, z, op.feed);
    else {
      // Anfahrbogen: auf der freien Seite absenken (nicht senkrecht durch das Wandaufmaß) und tangential einfahren
      const arc = leadArc(P, z);
      const top = arc ? NEG : materialTop(Sin, ctx.Hc, g, x0, y0, R);
      if (arc) { mv.transit(arc[0], arc[1], mv.enterHeight(arc[0], arc[1], z), z); for (let q = 2; q < arc.length; q += 2) pb.push(MOVE.LEAD, arc[q], arc[q + 1], z, op.feed); }
      else if (top > z + Math.max(0.3, (+op.stockAxial || 0) + 0.2)) {
        // dickes Material über dem Bahnanfang (zu wenig geschruppt): entlang der Bahn schräg hinein statt senkrecht
        mv.transit(x0, y0, top + hts.clr, top + 0.05);
        rampAlong(pb, P, top + 0.05, z, Math.tan(Math.max(1, Math.min(30, +op.rampAngle || 3)) * Math.PI / 180), op.feed, op.rampFeed || op.feed, Math.max(2 * R, 4));
      } else mv.transit(x0, y0, mv.enterHeight(x0, y0, z), z);
    }
    for (let q = 2; q < P.length; q += 2) pb.push(MOVE.CUT, P[q], P[q + 1], z, op.feed);
  }
  mv.retract();
  cb.progress?.(0.95, 'Rohteil nachführen …');
  const sim = new StockSim(g, S, prof);
  if (pb.n) sim.run(pb.buf.subarray(0, pb.n * STRIDE), [pb.buf[1], pb.buf[2], hts.safeZ]);
  if (!pb.n && !op.shallowFill) warnings.push('Keine Bahnen erzeugt (Steigung/Bereich prüfen).');
  // flache Bereiche (unter „Ab Steigung“) gleich mit parallelen Bahnen schlichten – steil + flach in einem Arbeitsgang
  if (op.shallowFill && (+op.minSlope || 0) > 0) {
    const pop = Object.assign({}, op, { type: 'parallel', minSlope: 0, maxSlope: Math.min(90, (+op.minSlope || 0) + 2), stepover: Math.max(0.01, +op.shallowStepover || R * 0.2), angle: +op.shallowAngle || 0, zigzag: true, onlyModel: true, restOnly: !!op.restOnly, cutOrder: 'region', parPattern: 'raster', scallopHeight: 0 });
    const par = opParallel(ctx, pop, tool, S, { progress: (f, t) => cb.progress?.(0.95 + 0.05 * f, t) });
    const a = pb.result(), b = par.moves, m = new a.constructor(a.length + b.length);
    m.set(a); m.set(b, a.length);
    if (!m.length) warnings.push('Keine Bahnen erzeugt (Steigung/Bereich prüfen).');
    return { moves: m, warnings: warnings.concat(par.warnings.filter(w => !/^Keine Bahnen/.test(w))), Sout: par.Sout, info: { levels: levels.length, simEvents: sim.events.concat(par.info?.simEvents || []), shallowFrom: a.length / STRIDE } };
  }
  return { moves: pb.result(), warnings, Sout: S, info: { levels: levels.length, simEvents: sim.events } };
}

// für weitere Operationen (ops2.js)
export { heights, LiftMap, Mover, cachedCL, materialTop, equalU8, openMask, cellOf, flatLevels, emitHelix, smoothPolyline };
export { opDrill, opThread, opProfile, opPocket };
