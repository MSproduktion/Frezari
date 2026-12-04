// 4-Achs-Aufträge (Drehachse A um X): Einrichtung, Operationsarten, Berechnung je Operation und Rohteil nach einer
// Folge von Operationen. Wird vom Rechen-Worker und von den Tests benutzt (ohne Oberfläche).
//
// Lage: Teil mit seiner Achse auf X, Y0/Z0 auf der Drehachse. X0 = rechte Stirnseite des Rohteils (freies Ende), das
// Futter ist links. Rohteil: Rundmaterial Ø d von x = −(Teillänge + Zugabe rechts + Abstand zum Futter) bis 0.

import { Grid, rasterizeMesh } from './grid.js';
import { StockSim } from './stocksim.js';
import { toolProfile, suggestCutting } from './tools.js';
import { computeOperation, OP_TYPES, linkFeedFor, finishDefaults, defaultOp } from './ops.js';
import { STRIDE, MOVE } from './toolpath.js';
import { roughRotaryAdaptive, chipThin } from './rotadaptive.js';
import { finishFlanks, prepMesh, autoRootRange, autoFlankMode } from './flank4.js';
import { rotThread, regionRange, regSelOf } from './rotthread.js';
import { rotThreadRadial, rotHoleOp, DRILL_KEYS, BORE_KEYS } from './rotholes.js';
import { placeOnAxis, RadMap, roughedRadii, clipMap, roughIndexed, roughRotary, finishRadial, parting, rotaryStats, toolBodyParts, checkGouge, verifyIndexed, autoFlankRange, limitLoad, HOLDER_D } from './rotary.js';

export const ROT_TYPES = Object.fromEntries(Object.entries(OP_TYPES).filter(([, v]) => v.rot));
export const isRotType = (t) => !!ROT_TYPES[t];

// Einrichtung: Vorgaben aus dem Modell (Achse, Ø des Rundmaterials)
export function defaultRotary(pos, axis = null) {
  // Achse: die Richtung, quer zu der das Modell am rundesten ist (beide Querabmessungen etwa gleich)
  let b = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let c = 0; c < 3; c++) { const v = pos[i + c]; if (v < b[2 * c]) b[2 * c] = v; if (v > b[2 * c + 1]) b[2 * c + 1] = v; }
  const ext = [b[1] - b[0], b[3] - b[2], b[5] - b[4]];
  if (!axis) {
    const score = (k) => { const q = [0, 1, 2].filter(c => c !== k).map(c => ext[c]); return Math.abs(q[0] - q[1]) / Math.max(q[0], q[1], 1e-9); };
    axis = ['x', 'y', 'z'].sort((u, v) => score(['x', 'y', 'z'].indexOf(u)) - score(['x', 'y', 'z'].indexOf(v)) || (v === 'z') - (u === 'z'))[0];
  }
  const pl = placeOnAxis(pos, axis, false, 0);
  return { axis, flip: false, diameter: Math.ceil(2 * pl.rmax + 0.5), stockRight: 0.5, stockLeft: 12, chuckD: 70,   // links Platz für Fräser + Spannmutter (Ø16/2) beim Abstechen
    holderD: HOLDER_D, accuracy: 0.2 };
}

// Lage-Einstellungen der Einrichtung für placeOnAxis (seit 14.11.2026: freie Achse, Mitte, außermittig, Drehung um die Achse)
export const placeOpt = (rot) => ({ dir: rot.axis === 'dir' ? rot.dir : null, center: rot.center || null, off: [+rot.offY || 0, +rot.offZ || 0], angle: +rot.angle || 0 });
// Teil auf die Achse legen und Rohteil-Karte anlegen
export function rotSetup(pos, rot) {
  const pl = placeOnAxis(pos, rot.axis || 'z', !!rot.flip, -Math.max(0, +rot.stockRight || 0), placeOpt(rot));
  const r0 = Math.max(1, (+rot.diameter || 2 * pl.rmax + 1) / 2);
  const x0 = pl.xmin - Math.max(1, +rot.stockLeft || 0);
  const map = new RadMap(x0, 0, 0.1, 1440, r0);
  return { pl, map, r0, x0, xPartL: pl.xmin, xPartR: pl.xmax, holderD: +rot.holderD || HOLDER_D, chuck: { x: x0, r: Math.max(r0, (+rot.chuckD || 70) / 2) }, h: Math.max(0.05, +rot.accuracy || 0.2) };
}

// Vorgaben je Operationsart
export function defaultRotOp(type, tool, materialKey = 'alu') {
  const c = tool ? suggestCutting(tool, materialKey) : { rpm: 10000, feed: 600, plunge: 200, ramp: 400, optimalLoad: 0.3, stepdown: 3, rampAngle: 2, finishStepover: 0.3 };
  const D = tool ? tool.diameter : 3.175;
  const base = { type, name: ROT_TYPES[type].name, toolId: tool ? tool.id : null, enabled: true, rpm: c.rpm, feed: c.feed, plunge: c.plunge, coolant: 'air', retract: 5, clearance: 1, loadLimit: true,
    boundary: { shapes: [], faces: [], facesEx: [], containment: 'center', offset: 0 } };   // Bereich gilt hier nicht (einheitliche Form)
  if (type === 'rotRough') Object.assign(base, { sides: 4, angleStart: 0, stepdown: Math.min(c.stepdown, 4), optimalLoad: c.optimalLoad, stockRadial: 0.3, stockAxial: 0.3, sideDepth: 0.5, leftKeep: 0.5,
    rampFeed: c.ramp, linkFeed: Math.max(c.feed, 1500), helixDiameter: Math.round(D * 0.9 * 100) / 100, helixMinDiameter: Math.round(D * 0.2 * 100) / 100, rampAngle: c.rampAngle, allowPlunge: true, maxStayDown: Math.max(20, D * 10), retractMode: 'minimal', climb: true, flatDetect: true, minThickness: 0  }, finishDefaults(c, tool, D), { rough: true, finishToolId: '', finishTolerance: 0.005, finishSteepOnly: true, finishSlopes: false, finishSpring: false });   // Schlichtrunde je Seite (aus bis zum Einschalten; Rundungen machen Umfang/Flanken)
  if (type === 'rotRoughSim') Object.assign(base, { pattern: 'auto', stepdown: Math.round(Math.min(1.5, D * 0.5) * 100) / 100, stepover: Math.round(D * 0.4 * 100) / 100, stockAxial: 0.3, finalPass: true,
    leftKeep: 0.5, rampAngle: 3, rampFeed: c.ramp, linkFeed: Math.max(c.feed, 1500) });
  if (type === 'rotAdaptive') {
    // Hochleistungs-Schruppen: wenig seitlich (Umschlingung ≈ 10 % Ø), dafür tief (2 × Ø, höchstens 90 % der Schneide);
    // Vorschub um die Spanausdünnung erhöht (gleiche Spandicke wie im Vollschnitt)
    // Ausgleichslauf an (gehört zum Schruppen, hält das Schrupp-Aufmaß), eigener Schlichtlauf standardmäßig aus (04.12.2026)
    const fl = tool ? +tool.fluteLength || 12 : 12, sd = Math.round(Math.min(0.9 * fl, 2 * D) * 100) / 100;
    Object.assign(base, { optimalLoad: c.optimalLoad, stepdown: sd, fineStep: Math.round(sd / 3 * 100) / 100, finalPass: true, finalFinish: false,
      feed: Math.min(3000, Math.round(c.feed / chipThin(c.optimalLoad / D) / 10) * 10),
      stockRadial: 0.3, stockAxial: 0.3, leftKeep: 0.5, climb: true, rampFeed: c.ramp, linkFeed: linkFeedFor(c.feed), helixDiameter: Math.round(D * 0.9 * 100) / 100,
      helixMinDiameter: Math.round(D * 0.2 * 100) / 100, rampAngle: c.rampAngle, allowPlunge: true, maxStayDown: Math.max(20, D * 10), tolerance: 0.01 });
  }
  // Bereich entlang der Drehachse (seit 15.11.2026 auch am Modell anklicken): regSel = auto | edge | two | face | manual
  if (REGION_TYPES.includes(type)) Object.assign(base, { regionAuto: true, regSel: 'auto', regSide: 'toEnd', regLenMode: 'all', regLen: 10, regAddR: 0, regAddL: 0, regContain: 'inside',
    xFrom: 0, xTo: 0, depthLimit: false, depthBy: 'depth', maxDepth: 5, minDia: 0 });
  if (HOLD_TYPES.includes(type)) Object.assign(base, { holdWeb: false, holdSide: 'left', holdDia: 6 });
  if (type === 'rotRadial') Object.assign(base, { stepover: Math.round(Math.min(D * 0.4, 1.2) * 100) / 100, angStep: 1, stockAxial: 0.3, stepdown: 1.5, leftMargin: 0.5, hubOnly: false, hubTol: 0.3 });
  if (type === 'rotFlank') Object.assign(base, { stepover: Math.max(0.1, Math.round(c.finishStepover * 100) / 100), pointStep: 0.15, stockRadial: 0, flankMode: 'auto', flankLoop: 'zigzag', cutDepth: 0.5, tilt: 5, maxTilt: 50, flankCap: true, flankHub: true, finishStart: 'auto', preAllow: 0.3, flankAuto: true, rTop: 0, rBot: 0, flankX0: 0, flankX1: 0, maxAdjust: 0.1 });
  // Gewinde auf der Drehachse: M6, V-Fräser; Vorschub wie vorgeschlagen (für V-Fräser ohnehin vorsichtig)
  if (type === 'rotThread') Object.assign(base, { thrForm: 'metric', threadPreset: '6', threadDiameter: 6, pitch: 1, tpi: 20, starts: 1, hand: 'right', profAngle: 60, profDepth: 0.6, profRoot: 0.2,
    thrMethod: 'axial', thrSel: 'end', thrEdgeSide: 'auto', thrGap: 0, thrGapA: 0, thrGapB: 0, thrX0: 0, thrX1: -10,
    // quer zur Drehachse (3 Achsen, Gewindefräser): eigene Werte
    qHoles: [], qPreset: '6', qDiameter: 6, qPitch: 1, qHand: 'right', qClimb: true, qPasses: 1, qSpring: false, qDiaAdjust: 0, qLengthMode: 'hole', qLength: 8, qTopOffset: 0,
    thrOffset: 0, thrLength: 10, passes: 6, infeedDist: 'area', finishAllow: 0.03, springPasses: 1, infeed: 'radial', rootMode: 'auto', thrScallop: 0.02, flankAdjust: 0, thrDir: 'toChuck', leadIn: 2, runout: 90, startAngle: 0,
    loadLimit: false });
  // Bohren / Helix quer zur Drehachse: Werte wie bei den 3-Achs-Operationen „Bohren“ und „Bohrung fräsen (Helix)“
  if (type === 'rotDrill' || type === 'rotBore') {
    const d3 = defaultOp(type === 'rotDrill' ? 'drill' : 'bore', tool, materialKey);
    for (const k of type === 'rotDrill' ? DRILL_KEYS : BORE_KEYS) base[k] = d3[k];
    Object.assign(base, { feed: d3.feed, plunge: d3.plunge, rHoles: [], loadLimit: false, mhDx: 10, mhA: 0, mhOff: 0, mhDia: Math.round(D * 100) / 100, mhDepth: 5 }, type === 'rotDrill' ? { bothSides: false } : {});
  }
  if (type === 'rotPart') Object.assign(base, { partAllow: 0.3, webDia: 0, stepdown: 0.5, feed: Math.round(c.feed * 0.5 / 10) * 10 });
  return base;
}

// Haltesteg (Schruppen): neben dem Teil bleibt ein Zapfen Ø holdDia stehen – links zum Futter, rechts zum Reitstock
// oder beides. Das Teil hängt daran, bis es geschlichtet und abgestochen ist. Auf der anderen Seite geht es bis 0.
export const HOLD_TYPES = ['rotRough', 'rotRoughSim', 'rotAdaptive'];
export const holdLeft = (op) => HOLD_TYPES.includes(op.type) && !!op.holdWeb && op.holdSide !== 'right';
export const holdRight = (op) => HOLD_TYPES.includes(op.type) && !!op.holdWeb && (op.holdSide === 'right' || op.holdSide === 'both');
// Zylinder auf der X-Achse als Dreiecke (wie das Modell), Vieleck außen um den Kreis (der Steg wird nie dünner)
function cylTris(xa, xb, r, n = 96) {
  const rc = r / Math.cos(Math.PI / n), out = [], P = (k) => [rc * Math.cos(k * 2 * Math.PI / n), rc * Math.sin(k * 2 * Math.PI / n)];
  for (let k = 0; k < n; k++) {
    const [y0, z0] = P(k), [y1, z1] = P(k + 1);
    out.push(xa, y0, z0, xb, y0, z0, xb, y1, z1, xa, y0, z0, xb, y1, z1, xa, y1, z1, xa, 0, 0, xa, y1, z1, xa, y0, z0, xb, 0, 0, xb, y0, z0, xb, y1, z1);
  }
  return out;
}
// Modell für das Schruppen: Teil + Haltesteg(e). Der Steg zählt wie Modell (Aufmaß davon abgezogen, so bleibt Ø holdDia).
export function holdPos(env, op) {
  const L = holdLeft(op), Rt = holdRight(op);
  if (!L && !Rt) return env.pl.pos;
  const r = Math.max(0.3, (+op.holdDia || 6) / 2 - Math.max(0, +op.stockAxial || 0)), xStockR = env.map.x0 + env.map.nx * env.map.dx, extra = [];
  if (L) extra.push(...cylTris(env.x0 - 2, env.xPartL + 0.01, r));
  if (Rt && xStockR > env.xPartR) extra.push(...cylTris(env.xPartR - 0.01, xStockR + 2, r));
  const pos = new Float32Array(env.pl.pos.length + extra.length);
  pos.set(env.pl.pos); pos.set(extra, env.pl.pos.length);
  return pos;
}

// Bearbeitungsbereich einer Operation (Grenzen entlang X, der Fräser bleibt ganz innerhalb; tiefste Stelle als Radius).
// Automatisch: vom Abstich (links, „Abstand zum Abstich“) bis über das freie Ende des Rohteils hinaus. Mit Haltesteg
// links bis kurz vor das Futter.
export const holdChuckGap = (env, R) => Math.max(0, (env.holderD || HOLDER_D) / 2 - R) + 1;
export const REGION_TYPES = ['rotRough', 'rotRoughSim', 'rotRadial', 'rotAdaptive'];
// Bereich: automatisch (ganzes Teil) oder gewählt (Kante, zwei Kanten, Fläche, Werte). Gewählt: autoL/autoR = diese Seite
// bleibt offen wie beim ganzen Teil („ab Kante bis zum Ende“). „Fräser bleibt“: innerhalb (ganzer Fräser), Mitte auf der
// Grenze oder bis ganz darüber hinaus (wie „Werkzeug innerhalb/Mitte/außerhalb“ bei den 3-Achs-Bereichen).
// Tiefe: höchstens so tief (vom Rundmaterial) oder bis zu einem kleinsten Durchmesser.
export function rotRegion(env, op, R) {
  const xStockR = env.map.x0 + env.map.nx * env.map.dx;
  const sel = regSelOf(op), auto = sel === 'auto';
  // Adaptiv und simultan halten das Futter selbst frei (Mindesthöhe je x aus Futterradius und Werkzeugteilen) und dürfen
  // bis kurz davor; 3+1 bleibt eine Mutterbreite davor
  const fromAuto = holdLeft(op) ? env.x0 + (op.type === 'rotRough' ? holdChuckGap(env, R) : 0.5) : env.xPartL - Math.max(0, +op.leftKeep || 0);
  const toAuto = xStockR + R;
  let xFrom = fromAuto, xTo = toAuto, autoL = auto, autoR = auto, empty = false, warning = null;
  if (!auto) {
    const rr = regionRange({ xPartR: env.xPartR, pos: env.pl ? env.pl.pos : env.pos }, op);
    if (!rr.ok) { empty = true; warning = rr.warnings[0]; }
    else {
      const ext = op.regContain === 'center' ? R : op.regContain === 'outside' ? 2 * R : 0;
      autoL = !isFinite(rr.xB); autoR = !isFinite(rr.xA);
      if (!autoL) xFrom = rr.xB - ext;
      if (!autoR) xTo = rr.xA + ext;
    }
  }
  const rMin = !op.depthLimit ? 0 : op.depthBy === 'dia' ? Math.max(0, (+op.minDia || 0) / 2) : Math.max(0, env.map.r0 - Math.max(0, +op.maxDepth || 0));
  return { xFrom, xTo, rMin, auto, autoL, autoR, empty, warning };
}

// Eine Operation rechnen. map = Rohteil davor (wird nicht verändert). Liefert Bahnen mit A, Hinweise, Laufzeit.
export async function computeRotOp(env, op, tool, map, cb = {}) {
  const pre = op.type === 'rotFlank' && op.assumeRoughed != null && op.assumeRoughed !== false ? Math.max(0, +op.assumeRoughed || 0) : null;
  if (pre != null) map = clipMap(map, preRadii(env, pre));   // Teil ist schon geschruppt: nur Modell + Aufmaß
  const prof = toolProfile(tool), m = map.clone(), t0 = Date.now();
  const e = Object.assign({}, env, { map: m, pos: holdPos(env, op), tool });
  let res;
  if (REGION_TYPES.includes(op.type)) {
    const rg = rotRegion(env, op, prof.R);
    if (rg.empty) return { moves: new Float64Array(0), A: new Float64Array(0), warnings: [rg.warning], stats: { timeMin: 0, count: 0 }, info: {}, calcMs: Date.now() - t0 };
  }
  if (op.type === 'rotRough') {
    const n = Math.max(1, Math.min(24, Math.round(+op.sides || 4))), a0 = +op.angleStart || 0;
    const angles = Array.from({ length: n }, (_, i) => ((a0 + i * 360 / n) % 360 + 360) % 360);
    const rg = rotRegion(env, op, prof.R);
    res = await roughIndexed(e, Object.assign({}, op, { angles }, (!rg.autoL || holdLeft(op)) ? { xLeft: rg.xFrom } : {}, rg.autoR ? {} : { xRight: rg.xTo }, op.depthLimit ? { zBottom: rg.rMin } : {}), tool, prof, computeOperation, Grid, rasterizeMesh, cb);
  } else if (op.type === 'rotRoughSim') {
    const rg = rotRegion(env, op, prof.R);
    res = roughRotary(e, Object.assign({}, op, { xFrom: rg.xFrom, xTo: rg.xTo, rMin: rg.rMin }), prof, cb);
  } else if (op.type === 'rotAdaptive') {
    // automatischer Bereich: rechts ganz ins Freie (Fräser neben dem Rohteil-Ende), dort beginnt das Ausräumen von der Seite
    const rg = rotRegion(env, op, prof.R);
    // automatischer Bereich: links ein Stück (Rasterzelle + 0,1 mm) in den stehenden Rest hinein, damit an der Wand keine
    // Lippe stehen bleibt
    res = await roughRotaryAdaptive(e, Object.assign({}, op, { xFrom: rg.xFrom, xTo: rg.autoR ? rg.xTo + prof.R + 1 : rg.xTo, rMin: rg.rMin, overL: rg.autoL ? Math.max(0.05, Math.min(0.5, +env.h || 0.2)) + 0.1 : 0 }), prof, computeOperation, cb);
  } else if (op.type === 'rotRadial') {
    const rg = rotRegion(env, op, prof.R);
    // Nur Nabe: der Fräser bleibt ganz rechts vom linken Teilende (Abstand mindestens R) – sonst schneidet die Kugel bei der
    // tiefen Nabe in die stehende Rohteilwand links vom Teil (Spannseite, die erst „Abstechen“ trennt)
    const lm = Math.max(0, +op.leftMargin || 0, op.hubOnly ? prof.R : 0);
    res = finishRadial(e, Object.assign({}, op, { xFrom: rg.autoL ? env.xPartL + lm : rg.xFrom + prof.R, xTo: rg.autoR ? env.xPartR + prof.R : rg.xTo - prof.R, rMin: rg.rMin }), prof, cb);
  } else if (op.type === 'rotFlank') {
    let rTop = +op.rTop, rBot = +op.rBot, fop = op;
    let ar = autoFlankRange(env.pl.pos, env.pl.rmax, prof.R), root = false;
    // Schaufeln hängen an Nabe/Rückscheibe (Verdichterrad): getrennte Schaufeln erst nach dem Trennen am Fuß
    if (!ar && op.flankMode !== 'plane') { ar = autoRootRange(prepMesh(env.pl.pos), env.pl.rmax, prof.R); root = !!ar; }
    if (op.flankAuto !== false || !(rTop > rBot)) { if (ar) { rTop = ar.rTop; rBot = ar.rBot; } }
    // ohne getrennte Schaufeln im Radiusbereich (Tragfläche, Propeller) gibt es nur die Schnitte quer zur Achse
    if (!ar && op.flankMode !== 'radius') fop = Object.assign({}, op, { flankMode: 'plane' });
    // am Fuß getrennt: Ringe auf Zylindern um jede Schaufel (die Kopfkante liegt schon darin; Kopfbahnen quer liefen sonst um die Rückscheibe)
    else if (root && op.flankMode !== 'radius') fop = Object.assign({}, op, { flankMode: 'hub' });
    // radiale Schaufeln auf einer Nabe (Impeller): automatisch Ringe über der Nabe – sie folgen der Nabe bis an den Fuß (die
    // Zylinder endeten über der höchsten Stelle der Nabe; wo sie zur Spitze hin abfällt, blieb am Fuß ein Streifen stehen)
    else if (ar && op.flankMode !== 'plane' && op.flankMode !== 'radius' && op.flankMode !== 'hub') {
      const M = prepMesh(env.pl.pos);
      if (autoFlankMode(M, ar.rBot, ar.rTop + 0.5).mode === 'radius') fop = Object.assign({}, op, { flankMode: 'hub' });
    }
    else if (root) fop = Object.assign({}, op, { flankCap: false });
    else if (!(rTop > rBot) && (op.flankMode === 'radius' || (op.flankMode !== 'plane' && !ar))) return { moves: new Float64Array(0), A: new Float64Array(0), warnings: ['Keine Flanken gefunden (kein Bereich mit getrennten Schaufeln/Stegen).'], stats: { timeMin: 0, count: 0 }, calcMs: Date.now() - t0 };
    res = finishFlanks(e, Object.assign({}, fop, { rTop, rBot }), prof, cb);
    // Die Flanken sind für Kugelfräser gerechnet (Kugelmitte im Abstand R über der Fläche). Ein flacher Fräser steht dabei
    // schräg zur Fläche und lässt Sägezahn-Streifen stehen (Turbo, Ø3,175 flach: 19 % der berührten Flankenpunkte > 0,06 mm, Kugel 9 %)
    if (tool.type !== 'ball') res.warnings.unshift('Flanken sind für Kugelfräser gerechnet: Mit diesem Fräser bleiben auf den Flanken Streifen stehen (der Fräser steht schräg zur Fläche). Für saubere Flanken einen Kugelfräser wählen.');
    res.range = res.mode === 'radius' ? [rTop, rBot] : null;
    const raw = rawOver(map, res.skipPts, 2), at = (o) => `bis ${fmtMM(o.max)} mm dick, X ${fmtMM(o.x0)} … ${fmtMM(o.x1)}`;
    if (raw.un.n) res.warnings.push(`Davon ${raw.un.n} Punkte, weil dort noch das unbearbeitete Rohteil steht (${at(raw.un)}): Die Spannmutter käme nicht hin. Vorher schruppen (Schruppen 3+1 oder Adaptiv 4-Achs) – oder, wenn das Teil schon geschruppt ist, „Ausgangszustand: Teil ist schon geschruppt“ wählen.`);
    if (raw.rest.n && pre == null) res.warnings.push(`Davon ${raw.rest.n} Punkte, weil das Schruppen dort Material stehen ließ (${at(raw.rest)}, zu eng für den Schruppfräser): kleineren Fräser zum Schruppen nehmen.`);
  } else if (op.type === 'rotThread') {
    res = op.thrMethod === 'radial' ? await rotThreadRadial(e, op, tool, prof, { computeOperation, Grid, rasterizeMesh, defaultOp }, cb) : rotThread(e, op, prof, cb);
  } else if (op.type === 'rotDrill' || op.type === 'rotBore') {
    res = await rotHoleOp(e, op, tool, prof, { computeOperation, Grid, rasterizeMesh, defaultOp }, cb);
  } else if (op.type === 'rotPart') {
    res = parting(e, op, prof);
  } else throw new Error('Unbekannte 4-Achs-Operation ' + op.type);
  // gleichmäßige Belastung: wo mehr Material steht als eingestellt, Vorschub dort senken
  // dazu immer: schnelle Bewegungen (Verbindung, Eintauchen, Eilgang) durch Material höchstens mit Schnittvorschub
  // Bohrungen quer zur Achse: die Rundmaterial-Karte kennt keine Löcher (je Richtung nur der äußere Radius) – das Werkzeug
  // stünde dort scheinbar immer im Material. Die 3-Achs-Operation im gedrehten Rahmen fährt schon sicher.
  const holeOp = op.type === 'rotDrill' || op.type === 'rotBore' || (op.type === 'rotThread' && op.thrMethod === 'radial');
  const q = op.loadLimit !== false && !holeOp ? rotLoadQ(op, prof) : 0, fCut = holeOp ? 0 : +op.feed || 0;
  if ((q > 0 || fCut > 0) && res.moves.length) {
    cb.progress?.(0.99, 'Belastung prüfen …');
    const ll = limitLoad(map.clone(), res.moves, res.A, prof, q, { fCut, progress: (f) => cb.progress?.(0.99, `Belastung prüfen … ${Math.round(100 * f)} %`) });
    res.moves = ll.moves; res.A = ll.A; res.warnings = res.warnings || [];
    if (ll.slowed) res.warnings.push(`Sicherheit: ${ll.slowed === 1 ? 'Ein Stück Verbindungs-/Eilgangweg streift' : `${ll.slowed} Stücke Verbindungs-/Eilgangweg streifen`} Restmaterial (${ll.slowedLen >= 10 ? fmtLen(ll.slowedLen) : fmtMM(ll.slowedLen) + ' mm'}) – dort mit Schnittvorschub statt schnell.`);
    if (ll.len > 1) {
      const pct = Math.round(Math.max(0.05, ll.worst) * 100), over = 0.05 / ll.worst;
      res.warnings.push(`Gleichmäßige Belastung: Auf ${fmtLen(ll.len)} Weg steht mehr Material als eingestellt – dort fährt die Maschine langsamer als der eingestellte Vorschub, stellenweise nur ${Math.round((+op.feed || 0) * Math.max(0.05, ll.worst))} mm/min (${pct} %), Laufzeit +${Math.max(1, Math.round(ll.addMin * 1.1))} min.`);
      if (over > 1.2) res.warnings.push(`Gleichmäßige Belastung: Stellenweise steht so viel Material, dass die Last trotzdem bis ${fmtMM(over)}-fach steigt – dort vorher schruppen (Adaptiv) oder die Einstellungen anpassen.`);
    }
    if (q > 0) res.load = { q, len: ll.len, worst: ll.worst };
  }
  if (res.moves.length) res.A = shortRapidA(res.moves, res.A, map.r0);
  const st = rotaryStats(res.moves, res.A, { rTool: prof.R });
  return { moves: res.moves, A: res.A, warnings: res.warnings || [], stats: { timeMin: st.timeMin, count: res.moves.length / STRIDE, length: st.length }, info: Object.assign(res.range ? { range: res.range, mode: res.mode } : (res.info || (res.mode ? { mode: res.mode } : {})), op.type === 'rotFlank' && tool.type === 'ball' ? { viewLift: prof.R } : {}, pre != null ? { pre } : {}), calcMs: Date.now() - t0 };
}

// Nicht erreichte Flankenpunkte (x, y, z), über denen noch mehr als lim mm Material steht: un = Rohteil noch ganz
// unbearbeitet (keine Operation davor), rest = vorher geschruppt, aber dort Material stehen geblieben
function rawOver(map, pts, lim) {
  const un = { n: 0, max: 0, x0: Infinity, x1: -Infinity }, rest = Object.assign({}, un);
  if (!pts) return { un, rest };
  let fresh = true; for (let k = 0; k < map.R.length && fresh; k++) if (map.R[k] < map.r0 - 0.01) fresh = false;
  for (let k = 0; k < pts.length; k += 3) {
    const i = Math.floor((pts[k] - map.x0) / map.dx); if (i < 0 || i >= map.nx) continue;
    let th = Math.atan2(pts[k + 2], pts[k + 1]); if (th < 0) th += 2 * Math.PI;
    const r = map.R[i * map.nth + Math.min(map.nth - 1, Math.floor(th / map.dth))], t = r - Math.hypot(pts[k + 1], pts[k + 2]);
    if (t <= lim) continue;
    const o = fresh ? un : rest;
    o.n++; o.max = Math.max(o.max, t); o.x0 = Math.min(o.x0, pts[k]); o.x1 = Math.max(o.x1, pts[k]);
  }
  return { un, rest };
}

// Eingestellte Belastung als Abtragsrate (mm³/min): Spanquerschnitt aus Zustelltiefe und seitlicher Zustellung (bzw.
// Bahnabstand) mal Vorschub. Schlichten „Flanken“: Bahnabstand × größte Schnitttiefe.
export function rotLoadQ(op, prof) {
  const f = +op.feed || 0, sd = Math.min(+op.stepdown || 0, prof.flute || Infinity);
  if (op.type === 'rotRough' || op.type === 'rotAdaptive') return sd * (+op.optimalLoad || 0) * f;
  if (op.type === 'rotRoughSim' || op.type === 'rotRadial') return sd * (+op.stepover || 0) * f;
  if (op.type === 'rotFlank') return Math.max(0.05, +op.cutDepth || 0.5) * (+op.stepover || 0) * f;
  if (op.type === 'rotPart') return 2 * prof.R * (+op.stepdown || 0) * f;
  return 0;
}
const fmtMM = (v) => String(Math.round(v * 10) / 10).replace('.', globalThis.FW_DEC === '.' ? '.' : ',');
const fmtLen = (mm) => mm >= 1000 ? `${fmtMM(mm / 1000)} m` : `${Math.round(mm)} mm`;

// Rohteil nach einer Folge berechneter Operationen (chain: [{ id, ver, tool, moves, A }]), mit Zwischenspeicher
export const chainKey = (c) => c.id + ':' + c.ver + (c.pre != null ? '~' + c.pre : '');
// Rohteil vor Operation c: rechnet sie mit schon geschrupptem Teil (c.pre = Aufmaß), auf Modell + Aufmaß zuschneiden
export const mapBefore = (env, map, c) => (c.pre != null ? clipMap(map, preRadii(env, c.pre)) : map);
// Grenzradien „schon geschruppt“ je Aufmaß (einmal je Einrichtung)
export function preRadii(env, allow) {
  const cache = env.preCache || (env.preCache = new Map()), k = String(allow);
  if (!cache.has(k)) { cache.set(k, roughedRadii(env.map, env.pl.pos, allow)); if (cache.size > 3) cache.delete(cache.keys().next().value); }
  return cache.get(k);
}
export function mapAfter(env, chain, cache = null) {
  let map = env.map, start = 0;
  if (cache) for (let i = chain.length; i > 0; i--) { const k = chain.slice(0, i).map(chainKey).join('|'); if (cache.has(k)) { map = cache.get(k); start = i; break; } }
  for (let i = start; i < chain.length; i++) {
    const c = chain[i], m = c.pre != null ? mapBefore(env, map, c) : map.clone();
    if (c.moves.length) m.run(c.moves, c.A, toolProfile(c.tool));
    if (cache) { cache.set(chain.slice(0, i + 1).map(chainKey).join('|'), m); if (cache.size > 12) cache.delete(cache.keys().next().value); }
    map = m;
  }
  return map;
}

// Futter: kein Teil des Werkzeugs (Schneide, Schaft, Mutter) darf links über die Futterseite hinaus tiefer als der
// Futterradius kommen. Liefert die erste Verletzung oder null.
export function chuckHit(env, moves, A, parts) {
  const { chuck } = env;
  for (let o = 0, k = 0; o < moves.length; o += STRIDE, k++) {
    const x = moves[o + 1], y = moves[o + 2], z = moves[o + 3];
    for (const pt of parts) if (x - pt.prof.R < chuck.x && z + pt.lift < chuck.r && Math.abs(y) < chuck.r + pt.prof.R) return [x, y, z, A[k], k];
  }
  return null;
}

// Prüfung aller Operationen: Modell nicht verletzt (Eindringtiefe), kein Eilgang im Material, Schaft/Mutter ohne
// Materialkontakt, Futter frei. chain wie bei mapAfter, dazu name und type.
export function verifyRot(env, chain, cb = {}) {
  const events = [], perOp = [];
  let map = env.map.clone();
  for (let i = 0; i < chain.length; i++) {
    const c = chain[i], prof = toolProfile(c.tool), parts = toolBodyParts(prof, c.tool, env.holderD);
    map = mapBefore(env, map, c);
    cb.progress?.(i / chain.length, `Prüfe ${c.name} …`);
    const v0 = map.volume();
    let rapidIn = 0, ev;
    if (c.type === 'rotRough') {
      const parts3 = [];   // Abschnitte gleicher Seite (A fest)
      let from = 0;
      for (let k = 1; k <= c.A.length; k++) if (k === c.A.length || c.A[k] !== c.A[k - 1]) { if (k - from > 2) parts3.push({ angle: c.A[from], from, to: k }); from = k; }
      // je Seite im genauen Höhenraster (Eilgänge); die Karte läuft dabei mit (Schaft/Mutter)
      const vi = verifyIndexed({ map, xPartL: env.xPartL }, { moves: c.moves, A: c.A, parts: parts3 }, prof, Grid, StockSim, 0.1, parts.slice(1));
      rapidIn = vi.rapidIn;
      for (const e of vi.events.slice(0, 20)) events.push({ type: 'eilgang', opName: c.name, x: e.x, y: e.y, z: e.z, a: e.angle, depth: e.depth });
      ev = { rapidIn: 0, holder: vi.holder, holderAt: vi.holderAt };
    } else ev = map.run(c.moves, c.A, prof, null, parts.slice(1));
    if (c.type !== 'rotRough' && ev.rapidIn) { rapidIn = ev.rapidIn; events.push({ type: 'eilgang', opName: c.name, x: ev.rapidAt[0], y: ev.rapidAt[1], z: ev.rapidAt[2], a: ev.rapidAt[3], depth: 0 }); }
    if (ev.holder) events.push({ type: 'schaft', opName: c.name, x: ev.holderAt[0], y: ev.holderAt[1], z: ev.holderAt[2], a: ev.holderAt[3], depth: 0, count: ev.holder });
    const ch = chuckHit(env, c.moves, c.A, parts);
    if (ch) events.push({ type: 'futter', opName: c.name, x: ch[0], y: ch[1], z: ch[2], a: ch[3], depth: 0 });
    let g = { ok: true, worst: 0 };
    // Abstechen und Gewinde schneiden gewollt ins Modell (das Gewinde ist dort meist nur ein glatter Zapfen), ebenso
    // Bohrungen von Hand (die gibt es im Modell nicht)
    if (c.type !== 'rotPart' && c.type !== 'rotThread' && !c.noGouge) { cb.progress?.((i + 0.5) / chain.length, `Prüfe ${c.name}: Modell …`); g = checkGouge(c.moves, c.A, env.pl.pos, prof, 0.01 + Math.max(0, +c.under || 0), 0.25, parts); }
    perOp.push({ name: c.name, removed: v0 - map.volume(), gouge: g.ok ? 0 : g.worst, gougeAt: g.at || null, rapidIn, holder: ev.holder || 0 });
  }
  return { events, perOp, gouge: perOp.filter(p => p.gouge > 0).length, gougeMax: Math.max(0, ...perOp.map(p => p.gouge)), map };
}

// Eilgänge außerhalb des Rohteils (beide Enden über dem Rohteil-Radius): A auf dem kürzesten Weg drehen (höchstens 180°).
// Die Bahnen erzeugen A als fortlaufenden Spiralwinkel – nach Luftstücken dreht ein Eilgang sonst viele volle Umdrehungen.
// Danach alle folgenden Winkel um dieselben vollen Umdrehungen verschoben (gleiche Lage, weniger Weg).
export function shortRapidA(moves, A, rSafe) {
  const n = moves.length / STRIDE, out = Float64Array.from(A);
  let off = 0;
  for (let k = 0; k < n; k++) {
    out[k] = A[k] + off;
    if (k === 0 || moves[k * STRIDE] !== MOVE.RAPID) continue;
    if (moves[(k - 1) * STRIDE + 3] < rSafe - 1e-6 || moves[k * STRIDE + 3] < rSafe - 1e-6) continue;
    const d = out[k] - out[k - 1];
    if (Math.abs(d) > 180) { const turns = Math.round(d / 360); off -= 360 * turns; out[k] -= 360 * turns; }
  }
  return out;
}
