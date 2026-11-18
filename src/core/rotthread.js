// Gewinde fräsen auf der Drehachse (4-Achs, seit 14.11.2026): Außengewinde auf einem runden Zapfen. Der Fräser steht
// senkrecht über der Drehachse (Y = 0) und taucht mit der Spitze ins Material, das Teil dreht sich (A), X läuft je
// Umdrehung um die Steigung mit – so entsteht die Schraubenlinie. Üblich mit V-Fräser/Gravierstichel 60° (metrisch),
// 55° (Whitworth), kegeligem Fräser 30° (Trapez), Schaftfräser (Flachgewinde) oder Kugelfräser (Rundprofil).
//
// Beliebiges Profil mit beliebigem Fräser: Das Soll-Profil der Nut (Achsschnitt: Flankenwinkel, Tiefe, Breite im Grund)
// und die Form des Fräsers (toolProfile) werden gegeneinander gerechnet. Je Lage u quer zur Nut gibt es eine größte Tiefe
// T(u), bei der der Fräser das Profil gerade noch nicht verletzt.
//  - Passt der Fräser zu den Flanken (z. B. V-Fräser 60° im 60°-Gewinde, Schaftfräser im Flachgewinde): je Tiefe ein
//    Durchgang (oder mehrere nebeneinander, wenn der Grund breiter ist als die Fräserspitze) – die Flanken entstehen
//    am Stück. Zustellung radial, an einer Flanke oder wechselnd, wie beim Gewindedrehen.
//  - Passt er nicht (schlankerer V-Fräser, Schaftfräser im Trapezgewinde, Kugel): Die Nut wird je Tiefe in der Breite
//    ausgeräumt, die Flanken entstehen in Stufen (Stufe = Zustellung je Durchgang).
// Immer in derselben Richtung geschnitten (kein Hin und Her: Spiel der Drehachse würde die Gänge versetzen).
import { MOVE } from './toolpath.js';
import { Moves, toolBodyParts, chuckFloor, rotX, faceAxis, fitCircle2 } from './rotary.js';
import { STRIDE } from './toolpath.js';
import { METRIC_COARSE } from './holes.js';

const RAD = Math.PI / 180;
const num = (v, d = 0) => (Number.isFinite(+v) ? +v : d);
const fmtMM = (v, n = 2) => { const k = 10 ** n; return String(Math.round(v * k) / k).replace('.', globalThis.FW_DEC === '.' ? '.' : ','); };

// Soll-Profil aus den Einstellungen: { form, angle (Flankenwinkel gesamt, °), d (Außen-Ø), pitch, starts, lead,
// depth (Nenntiefe ab Außen-Ø), rootW (Breite im Grund), pitchLine (Tiefe der Flankenmitte), topW (Breite außen) }
export function threadForm(op) {
  const form = ['metric', 'inch', 'whitworth', 'trapez', 'square', 'custom'].includes(op.thrForm) ? op.thrForm : 'metric';
  let d = Math.max(0.5, num(op.threadDiameter, 6)), P = Math.max(0.05, num(op.pitch, 1));
  if (form === 'metric' && op.threadPreset !== 'custom') { const m = METRIC_COARSE.find(([D]) => String(D) === String(op.threadPreset)); if (m) { d = m[0]; P = m[1]; } }
  if (form === 'inch') P = 25.4 / Math.max(1, num(op.tpi, 20));
  let angle, depth, pitchLine;
  if (form === 'metric' || form === 'inch') { angle = 60; depth = 0.541266 * P; pitchLine = 0.324760 * P; }
  else if (form === 'whitworth') { angle = 55; depth = 0.640327 * P; pitchLine = 0.320164 * P; }
  else if (form === 'trapez') { const ac = P <= 1.5 ? 0.15 : P <= 5 ? 0.25 : P <= 12 ? 0.5 : 1; angle = 30; depth = 0.5 * P + ac; pitchLine = 0.25 * P; }
  else if (form === 'square') { angle = 0; depth = 0.5 * P; pitchLine = 0.25 * P; }
  else { angle = Math.max(0, Math.min(120, num(op.profAngle, 60))); depth = Math.max(0.02, num(op.profDepth, 0.6)); pitchLine = depth / 2; }
  const ht = Math.tan(angle / 2 * RAD);
  // Breite im Grund: an der Flankenmitte ist die Nut eine halbe Steigung breit
  let rootW = form === 'custom' ? Math.max(0, num(op.profRoot, 0.2)) : Math.max(0, P / 2 - 2 * (depth - pitchLine) * ht);
  // Flankenspiel: je Flanke so viel breiter (+) oder schmaler (−)
  rootW = Math.max(0, rootW + 2 * num(op.flankAdjust, 0));
  const starts = Math.max(1, Math.min(12, Math.round(num(op.starts, 1))));
  return { form, angle, d, pitch: P, starts, lead: P * starts, depth, rootW, pitchLine, topW: rootW + 2 * depth * ht, hand: op.hand === 'left' ? -1 : 1 };
}

// Fräserform für das Gewinde: Radius der ebenen Spitze, Kegel-Halbwinkel (null = kein Kegel), Zylinder (Schaftfräser)
export function threadToolShape(prof) {
  const R = prof.R, p = prof.p;
  let lo = 0, hi = R;
  if (p(R) < 1e-7) lo = R;
  else for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (p(m) < 1e-7) lo = m; else hi = m; }
  const rt = lo;
  let half = null;
  if (R - rt > 1e-4) {
    const r1 = rt + (R - rt) * 0.3, r2 = rt + (R - rt) * 0.6, r3 = rt + (R - rt) * 0.95;
    const s1 = (p(r2) - p(r1)) / (r2 - r1), s2 = (p(r3) - p(r2)) / (r3 - r2), s0 = p(r1) / (r1 - rt);
    if (s1 > 1e-6 && Math.abs(s2 - s1) < 0.01 * s1 && Math.abs(s0 - s1) < 0.01 * s1) half = Math.atan(1 / s1) / RAD;
  }
  return { rt, half, cyl: R - rt <= 1e-4 };
}

// Plan: welche Durchgänge (Lage u quer zur Nut, Tiefe t ab Außen-Ø) – ohne Maschine und Rohteil.
// Liefert { form, depth (gefräste Tiefe), core (Kern-Ø), mode ('pattern' | 'stairs'), passes: [{ u, t, level, spring, area }],
//   levels: [Tiefen], residual (größter Rest zum Soll-Profil, mm), deepened, warnings, toolShape }
export function threadPlan(op, prof) {
  const F = threadForm(op), warnings = [];
  const R = prof.R, p = prof.p, ts = threadToolShape(prof);
  const ht = Math.tan(F.angle / 2 * RAD);
  let D = F.depth, rootW = F.rootW, deepened = false;
  // spitzer Fräser mit passendem Winkel: den Flanken nach tiefer, bis die Nut so schmal ist wie die Fräserspitze
  // (ein Durchgang je Tiefe; so macht man es mit spitzen Gewindewerkzeugen – metrisch: Tiefe 0,758 × Steigung)
  const fits = ts.half != null && Math.abs(ts.half - F.angle / 2) <= 0.6 && ht > 0.05;
  const rootMode = op.rootMode === 'deep' || op.rootMode === 'flat' ? op.rootMode : (F.angle >= 45 ? 'deep' : 'flat');
  if (fits && rootMode === 'deep' && 2 * ts.rt < rootW - 1e-6) { D += (rootW - 2 * ts.rt) / 2 / ht; rootW = 2 * ts.rt; deepened = true; }
  const topW = rootW + 2 * D * ht;
  if (topW > F.pitch + 1e-6) warnings.push(`Das Profil ist außen ${fmtMM(topW)} mm breit – mehr als die Steigung ${fmtMM(F.pitch)} mm. Die Gewindespitzen werden weggefräst. Tiefe, Breite im Grund oder Flankenspiel kleiner wählen.`);
  // Soll-Tiefe der Nut an der Stelle x (quer zur Nut, 0 = Mitte)
  const G = (x) => { const ax = Math.abs(x) - rootW / 2; return ax <= 0 ? D : (ht > 1e-9 ? Math.max(0, D - ax / ht) : 0); };
  // größte Tiefe der Fräserspitze an der Lage u, ohne das Profil zu verletzen
  const dx = Math.max(0.0004, Math.min(0.002, F.pitch / 3000));
  const kinks = [-topW / 2, -rootW / 2, rootW / 2, topW / 2];
  const Tmax = (u) => {
    let t = Infinity;
    const a = u - R, b = u + R, n = Math.max(2, Math.ceil((b - a) / dx));
    for (let i = 0; i <= n; i++) { const x = a + (b - a) * i / n, v = G(x) + p(Math.abs(x - u)); if (v < t) t = v; }
    for (const x of kinks) if (x >= a && x <= b) { const v = G(x) + p(Math.abs(x - u)); if (v < t) t = v; }
    for (const e of [1e-7, -1e-7]) for (const x of kinks) { const xx = x + e; if (xx >= a && xx <= b) { const v = G(xx) + p(Math.abs(xx - u)); if (v < t) t = v; } }
    return t;
  };
  let Dfin = Math.min(D, Tmax(0));
  if (Dfin < D - 0.005) warnings.push(`Der Fräser ist für dieses Profil zu breit oder zu stumpf: Er kommt nur ${fmtMM(Dfin)} mm tief (Soll ${fmtMM(D)} mm), die Flanken stimmen nicht. Schlankeren oder spitzeren Fräser nehmen${ts.half != null ? ` (Fräser ${fmtMM(2 * ts.half, 0)}°, Profil ${fmtMM(F.angle, 0)}°)` : ''}.`);
  if (Dfin > (prof.flute || Infinity) + 1e-6) warnings.push(`Gewindetiefe ${fmtMM(Dfin)} mm ist größer als die Schneide des Fräsers (${fmtMM(prof.flute)} mm).`);
  if (!(Dfin > 0.005)) return { form: F, depth: 0, core: F.d, mode: 'pattern', passes: [], levels: [], residual: D, deepened, warnings, toolShape: ts, target: { D, rootW, topW } };
  // Rand der erlaubten Lagen auf Tiefe t (symmetrisch: −uR … +uR)
  const uR = (t) => { if (Tmax(0) < t - 1e-7) return 0; let lo = 0, hi = topW / 2 + R; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (Tmax(m) >= t - 1e-7) lo = m; else hi = m; } return lo; };
  // Abstand der Lagen nebeneinander: so, dass dazwischen höchstens die Rautiefe stehen bleibt
  const sc = Math.max(0.002, num(op.thrScallop, 0.02));
  let rs = R; if (p(R) > sc) { let lo = 0, hi = R; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (p(m) <= sc) lo = m; else hi = m; } rs = lo; }
  const stepSide = Math.max(0.005, Math.min(2 * rs, 1.6 * R));
  const cover = (w) => {   // Lagen von der Mitte nach außen, die Ränder (Flanken) zuletzt
    if (w < 1e-5) return [0];
    const m = Math.max(1, Math.ceil(2 * w / stepSide)), us = [];
    for (let i = 0; i <= m; i++) us.push(-w + 2 * w * i / m);
    return us.sort((a, b) => Math.abs(a) - Math.abs(b) || a - b);
  };
  // Simulation im Achsschnitt: E(x) = bisher gefräste Tiefe
  const X0 = -(topW / 2 + R + 0.05), NX = Math.max(400, Math.ceil(-2 * X0 / dx)), hx = -2 * X0 / NX, E = new Float64Array(NX + 1);
  const cut = (u, t) => {
    let area = 0;
    const i0 = Math.max(0, Math.ceil((u - R - X0) / hx)), i1 = Math.min(NX, Math.floor((u + R - X0) / hx));
    for (let i = i0; i <= i1; i++) { const v = t - p(Math.abs(X0 + i * hx - u)); if (v > E[i]) { area += (v - Math.max(0, E[i])) * hx; E[i] = v; } }
    return area;
  };
  // passt der Fräser zu den Flanken? Probe: alle Lagen der Endtiefe fein nebeneinander – bleibt (fast) nichts stehen?
  const wFin = uR(Dfin);
  const resid = () => { let r = 0; for (let i = 0; i <= NX; i++) { const g = Math.min(G(X0 + i * hx), Dfin); if (g - E[i] > r) r = g - E[i]; } return r; };
  { const m = 240; for (let i = 0; i <= m; i++) cut(wFin < 1e-5 ? 0 : -wFin + 2 * wFin * i / m, Dfin); }
  const probe = resid(); E.fill(0);
  const mode = probe <= Math.max(0.004, 0.2 * sc) ? 'pattern' : 'stairs';
  // Tiefen der Durchgänge
  const nAll = Math.max(1, Math.min(200, Math.round(num(op.passes, 6))));
  const fa = nAll > 1 ? Math.max(0, Math.min(num(op.finishAllow, 0), Dfin / 2)) : 0;
  const nR = fa > 0 ? nAll - 1 : nAll, Dr = Dfin - fa, even = mode === 'stairs' || op.infeedDist === 'even';
  const levels = [];
  for (let k = 1; k <= nR; k++) levels.push(even ? Dr * k / nR : Dr * Math.sqrt(k / nR));
  if (fa > 0) levels.push(Dfin);
  levels[levels.length - 1] = Dfin;
  // Durchgänge
  const passes = [], base = cover(wFin);
  const beta = op.infeed === 'flank' || op.infeed === 'alt' ? Math.max(0, F.angle / 2 - 1) * RAD : 0;
  levels.forEach((t, li) => {
    let us;
    if (mode === 'pattern') {
      // ganze Anordnung der Endtiefe, bei Flankenzustellung seitlich versetzt (letzter Durchgang mittig)
      let sh = (Dfin - t) * Math.tan(beta) * (op.infeed === 'alt' && li % 2 ? -1 : 1);
      if (sh) { const ok = (s) => base.every(u => Tmax(u + s) >= t - 1e-6); if (!ok(sh)) { let lo = 0, hi = sh; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (ok(m)) lo = m; else hi = m; } sh = lo; } }
      us = base.map(u => u + sh);
    } else us = cover(uR(t));
    for (const u of us) { const tt = Math.min(t, Tmax(u)); const area = cut(u, tt); if (area > 1e-7) passes.push({ u, t: tt, level: li, spring: false, area }); }
  });
  const residual = resid();
  // Leerdurchgänge: die Durchgänge der Endtiefe noch einmal
  const last = passes.filter(q => q.level === levels.length - 1), nSpring = Math.max(0, Math.min(10, Math.round(num(op.springPasses, 0))));
  for (let s = 0; s < nSpring; s++) for (const q of last) passes.push({ u: q.u, t: q.t, level: q.level, spring: true, area: 0 });
  if (mode === 'stairs' && residual > 0.03) warnings.push(`Der Fräser passt nicht zum Flankenwinkel: Die Flanken entstehen in Stufen, bis ${fmtMM(residual)} mm bleiben stehen. Mehr Durchgänge einstellen (feinere Stufen) oder einen Fräser mit ${fmtMM(F.angle, 0)}° nehmen.`);
  // Steigungswinkel: Der senkrechte Fräser macht die Nut um 1/cos(Steigungswinkel) breiter
  const d2 = Math.max(0.2, F.d - 2 * Math.min(F.pitchLine, Dfin)), lam = Math.atan(F.lead / (Math.PI * d2));
  const widen = Math.max(F.pitch / 4, ts.rt) * (1 / Math.cos(lam) - 1);
  if (widen > 0.01) warnings.push(`Steile Steigung (Steigungswinkel ${fmtMM(lam / RAD, 1)}°): Der senkrechte Fräser macht die Nut je Flanke etwa ${fmtMM(widen)} mm breiter. Bei Bedarf „Flankenspiel“ um diesen Wert negativ einstellen.`);
  return { form: F, depth: Dfin, core: F.d - 2 * Dfin, mode, passes, levels, residual, deepened, warnings, toolShape: ts, target: { D, rootW, topW }, maxArea: Math.max(0, ...passes.map(q => q.area)), lamDeg: lam / RAD };
}

// Größter Radius des Modells je Scheibe entlang X (Breite h): Stützpunkte (x, r) als flache Liste. Je Dreieck und
// Scheibe liegt der größte Radius an einer Ecke des Stücks in der Scheibe (Ecken des Dreiecks und Schnittpunkte der
// Kanten mit den Scheibengrenzen) – so zählen auch lange Dreiecke eines Zylinders in jeder Scheibe.
function modelSamples(pos, xa, xb, h = 0.05) {
  const n = Math.max(1, Math.ceil((xb - xa) / h)), Rm = new Float32Array(n);
  const put = (i, r) => { if (i >= 0 && i < n && r > Rm[i]) Rm[i] = r; };
  for (let o = 0; o + 8 < pos.length; o += 9) {
    const x0 = Math.min(pos[o], pos[o + 3], pos[o + 6]), x1 = Math.max(pos[o], pos[o + 3], pos[o + 6]);
    if (x1 < xa || x0 > xb) continue;
    for (let e = 0; e < 3; e++) {
      const a = o + 3 * e, b = o + 3 * ((e + 1) % 3), ax = pos[a], bx = pos[b];
      const ia = Math.floor((ax - xa) / h);
      put(ia, Math.hypot(pos[a + 1], pos[a + 2])); if (ax === xa + ia * h) put(ia - 1, Math.hypot(pos[a + 1], pos[a + 2]));
      if (Math.abs(bx - ax) < 1e-12) continue;
      const k0 = Math.max(0, Math.ceil((Math.min(ax, bx) - xa) / h)), k1 = Math.min(n, Math.floor((Math.max(ax, bx) - xa) / h));
      for (let k = k0; k <= k1; k++) { const t = (xa + k * h - ax) / (bx - ax), r = Math.hypot(pos[a + 1] + (pos[b + 1] - pos[a + 1]) * t, pos[a + 2] + (pos[b + 2] - pos[a + 2]) * t); put(k, r); put(k - 1, r); }
    }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (Rm[i] > 0) out.push(xa + (i + 0.5) * h, Rm[i]);
  return out;
}
// größter Rohteil-Radius zwischen xa und xb (alle Winkel)
function stockMax(map, xa, xb) {
  const i0 = Math.max(0, Math.floor((xa - map.x0) / map.dx)), i1 = Math.min(map.nx - 1, Math.floor((xb - map.x0) / map.dx));
  let r = 0;
  for (let i = i0; i <= i1; i++) for (let j = 0; j < map.nth; j++) { const v = map.R[i * map.nth + j]; if (v > r) r = v; }
  return r;
}

// Bahnen. env: { pl (Teil auf der Achse), map (Rohteil davor), xPartR, tool, chuck, holderD }, op: Einstellungen, prof: Fräserform
export function rotThread(env, op, prof, cb = {}) {
  const tool = env.tool, map = env.map, r0 = map.r0, R = prof.R, p = prof.p;
  const plan = threadPlan(op, prof), F = plan.form, warnings = plan.warnings.slice();
  const empty = () => ({ moves: new Float64Array(0), A: new Float64Array(0), warnings, info: { thread: planInfo(plan) } });
  if (!plan.passes.length) { if (!warnings.length) warnings.push('Kein Gewinde: Tiefe 0.'); return empty(); }
  const rMaj = F.d / 2, rTip = rMaj - plan.depth, L = F.lead;
  const pos = env.pl ? env.pl.pos : env.pos;
  const rg = threadRange({ xPartR: env.xPartR, pos }, op);
  for (const w of rg.warnings) warnings.push(w);
  if (!rg.ok) return empty();
  const xA = rg.xA, xB = rg.xB;
  const toChuck = op.thrDir !== 'fromChuck', dirX = toChuck ? -1 : 1;
  const xs0 = toChuck ? xA : xB, xe0 = toChuck ? xB : xA;
  const topW = plan.target.topW, uMax = Math.max(0, ...plan.passes.map(q => Math.abs(q.u)));
  if (rTip <= 0.05) { warnings.push(`Das Gewinde ist tiefer als der Zapfen dick ist (Ø ${fmtMM(F.d)} mm, Tiefe ${fmtMM(plan.depth)} mm).`); return empty(); }
  // Modell im Gewindebereich: stimmt der Außen-Ø?
  const S = modelSamples(pos, xB - R - L - 1, xA + R + L + num(op.leadIn, 0) + 1);
  { let rm = 0; for (let k = 0; k < S.length; k += 2) if (S[k] > xB + 0.05 && S[k] < xA - 0.05 && S[k + 1] > rm) rm = S[k + 1];
    if (rm > 0 && Math.abs(2 * rm - F.d) > 0.2) warnings.push(`Das Modell hat im Gewindebereich Ø ${fmtMM(2 * rm)} mm – eingestellt ist Außen-Ø ${fmtMM(F.d)} mm. Gewindegröße, Beginn oder Länge prüfen.`); }
  // Rohteil dort schon auf Außen-Ø?
  const rSt = stockMax(map, xB, xA);
  if (rSt > rMaj + 0.05) warnings.push(`Das Rohteil hat im Gewindebereich noch Ø ${fmtMM(2 * rSt)} mm (Gewinde Ø ${fmtMM(F.d)} mm): Der erste Durchgang schneidet so viel tiefer. Vorher auf den Außen-Ø fräsen (Schruppen, dann „Umfang“).`);
  // Auslauf: Schraubenlinie läuft weiter, der Fräser hebt dabei bis über den Außen-Ø ab
  const outDeg = Math.max(0, Math.min(720, num(op.runout, 90))), outLen = L * outDeg / 360, zOut = rMaj + 0.3;
  // Anlauf: vor dem Gewindeanfang; nur wo dort kein Modell über dem Kern steht (sonst Nut im Teil) – dann radial eintauchen
  let leadIn = Math.max(0, num(op.leadIn, 2));
  const hitModel = (xLo, xHi, zAt, exLo, exHi) => {   // Modellpunkt höher als der Fräser? (außerhalb des Gewindes alles, im Gewinde nur über dem Außen-Ø)
    let worst = 0, at = null;
    for (let k = 0; k < S.length; k += 2) {
      const x = S[k], r = S[k + 1];
      if (x >= exLo && x <= exHi && r <= rMaj + 0.03) continue;
      const xc = Math.max(xLo, Math.min(xHi, x)), rho = Math.abs(x - xc);
      if (rho >= R) continue;
      const pen = r - (zAt(xc) + p(rho));
      if (pen > worst) { worst = pen; at = [x, r]; }
    }
    return { worst, at };
  };
  const exLo = Math.min(xB, xe0 + dirX * outLen) - topW / 2 - uMax - 0.05, exHi = Math.max(xA, xe0 + dirX * outLen) + topW / 2 + uMax + 0.05;
  const zPath = (xc) => { const d = dirX * (xc - xe0); return d <= 0 || outLen <= 0 ? rTip : rTip + (zOut - rTip) * Math.min(1, d / outLen); };
  if (leadIn > 0) {
    const a = xs0 - dirX * leadIn, lo = Math.min(a, xs0) - uMax, hi = Math.max(a, xs0) + uMax;
    if (hitModel(lo, hi, () => rTip, xB - topW / 2 - uMax - 0.05, xA + topW / 2 + uMax + 0.05).worst > 0.02) {
      leadIn = 0; warnings.push('Anlauf weggelassen: Vor dem Gewindeanfang steht das Teil – der Fräser taucht am Gewindeanfang senkrecht ein.');
    }
  }
  const xLo = Math.min(xs0 - dirX * leadIn, xe0 + dirX * outLen) - uMax, xHi = Math.max(xs0 - dirX * leadIn, xe0 + dirX * outLen) + uMax;
  { const hm = hitModel(xLo, xHi, zPath, exLo, exHi);
    if (hm.worst > 0.02) warnings.push(`Der Fräser stößt neben dem Gewinde ans Teil (bei X ${fmtMM(hm.at[0])}, dort Ø ${fmtMM(2 * hm.at[1])} mm, bis ${fmtMM(hm.worst)} mm tief): Gewinde kürzer machen, einen Freistich vorsehen, den Auslauf kürzen oder einen schlankeren Fräser nehmen.`); }
  // Futter und Spannmutter
  const chZ = chuckFloor(Object.assign({}, env, { tool }), prof);
  if (chZ(xLo) > rTip + 1e-6) { warnings.push('Das Gewinde liegt zu nah am Futter: Fräser, Schaft oder Spannmutter kämen ans Futter. Mehr Abstand zum Futter einstellen oder das Gewinde weiter rechts beginnen. Keine Bahn erzeugt.'); return empty(); }
  for (const b of toolBodyParts(prof, tool, env.holderD).slice(1)) {
    const rs = stockMax(map, xLo - b.prof.R, xHi + b.prof.R);
    if (rTip + b.lift < rs + 0.5) { warnings.push(`Schaft oder Spannmutter kämen ans Material (neben dem Gewinde steht Ø ${fmtMM(2 * rs)} mm): Fräser weiter ausspannen (Ausspannlänge jetzt ${fmtMM(+tool.stickout || 0, 1)} mm) oder das Material daneben vorher wegfräsen. Keine Bahn erzeugt.`); return empty(); }
  }
  // Bahnen
  const feed = Math.max(1, num(op.feed, 300)), plunge = Math.max(1, num(op.plunge, 100));
  const safeZ = Math.max(r0, rSt, rMaj) + Math.max(0.5, num(op.retract, 5)), clr = Math.max(0.2, num(op.clearance, 1));
  const a0 = num(op.startAngle, 0), mv = new Moves();
  let curA = null;
  const total = plan.passes.length * F.starts;
  plan.passes.forEach((q, qi) => {
    for (let s = 0; s < F.starts; s++) {
      cb.progress?.((qi * F.starts + s) / total, `Gewinde: Durchgang ${qi + 1}/${plan.passes.length}`);
      const zc = rMaj - q.t, xS = xs0 - dirX * leadIn + q.u, xE = xe0 + q.u;
      // Winkel zur Lage: Nutmitte bei x = xA liegt bei a0 (+ Gang); Rechtsgewinde: X nimmt ab, wenn A zunimmt
      const aAt = (x) => a0 + s * 360 / F.starts + (xA + q.u - x) * 360 / (F.hand * L);
      let aS = aAt(xS);
      if (curA != null) aS += 360 * Math.round((curA - aS) / 360);
      const off = aS - aAt(xS), A = (x) => aAt(x) + off;
      mv.push(MOVE.RAPID, xS, 0, safeZ, aS, 0);
      const zApp = Math.max(stockMax(map, xS - R, xS + R), zc) + clr;
      if (zApp < safeZ) mv.push(MOVE.RAPID, xS, 0, zApp, aS, 0);
      mv.push(MOVE.PLUNGE, xS, 0, zc, aS, plunge);
      const nSeg = Math.max(1, Math.ceil(Math.abs(A(xE) - aS) / 30));
      for (let i = 1; i <= nSeg; i++) { const x = xS + (xE - xS) * i / nSeg; mv.push(MOVE.CUT, x, 0, zc, A(x), feed); }
      let xl = xE;
      if (outLen > 0 && zc < zOut) {
        const nO = Math.max(1, Math.ceil(outDeg / 15));
        for (let i = 1; i <= nO; i++) { xl = xE + dirX * outLen * i / nO; mv.push(MOVE.CUT, xl, 0, zc + (zOut - zc) * i / nO, A(xl), feed); }
      }
      curA = A(xl);
      mv.push(MOVE.RAPID, xl, 0, safeZ, curA, 0);
    }
  });
  // Anzeige: Die Bahn der Spitze liegt im Zapfen (das Modell ist dort meist glatt) – im Bild um die Gewindetiefe angehoben,
  // so liegt der tiefste Durchgang sichtbar auf der Oberfläche
  return { moves: Float64Array.from(mv.m), A: Float64Array.from(mv.A), warnings, info: { thread: planInfo(plan), viewLift: plan.depth + 0.03 }, range: null };
}
const planInfo = (pl) => ({ depth: pl.depth, core: pl.core, mode: pl.mode, passes: pl.passes.length, levels: pl.levels, residual: pl.residual, deepened: pl.deepened, maxArea: pl.maxArea || 0 });

// ---------------------------------------------------------------------------
// Gewindebereich entlang der Drehachse (Reiter „Bereich“, seit 15.11.2026): wo das Gewinde beginnt und endet.
//  'end'    – ab dem rechten Teil-Ende (Abstand + Länge)
//  'edge'   – ab einer angeklickten Kante (Kreis um die Drehachse): Länge ab der Kante, Richtung automatisch (dorthin, wo
//             der Zylinder der Kante weitergeht) oder gewählt, dazu ein Abstand von der Kante
//  'face'   – die ganze angeklickte Zylinderfläche (mit Abstand am Anfang und Ende)
//  'two'    – zwischen zwei angeklickten Kanten
//  'manual' – X von … bis (wie der Bereich der anderen 4-Achs-Operationen)
// Kanten und Flächen sind als Abstand vom rechten Teil-Ende gespeichert (dx) – so bleiben sie gültig, wenn sich die
// Zugabe rechts ändert. Liefert { ok, xA (rechtes Ende), xB (linkes Ende), warnings, side }.
export function threadRange(env, op) {
  const xr = env.xPartR, sel = ['edge', 'face', 'two', 'manual'].includes(op.thrSel) ? op.thrSel : 'end', warnings = [];
  const gA = Math.max(0, num(op.thrGapA, 0)), gB = Math.max(0, num(op.thrGapB, 0)), len = Math.max(0.1, num(op.thrLength, 10));
  let xA, xB, side = null;
  const none = (t) => ({ ok: false, xA: xr, xB: xr, warnings: [t], side: null });
  if (sel === 'edge') {
    if (!op.thrEdge) return none('Gewindebereich: noch keine Kante gewählt – im Reiter „Bereich“ eine Kante anklicken.');
    const xe = xr - num(op.thrEdge.dx, 0), gap = Math.max(0, num(op.thrGap, 0));
    side = op.thrEdgeSide === 'toChuck' || op.thrEdgeSide === 'toEnd' ? op.thrEdgeSide : edgeSide(env.pos, xe, num(op.thrEdge.r, 0));
    if (side === 'toEnd') { xB = xe + gap; xA = xB + len; } else { xA = xe - gap; xB = xA - len; }
  } else if (sel === 'face') {
    if (!op.thrFace) return none('Gewindebereich: noch keine Fläche gewählt – im Reiter „Bereich“ die Zylinderfläche anklicken.');
    xA = xr - num(op.thrFace.d0, 0) - gA; xB = xr - num(op.thrFace.d1, 0) + gB;
  } else if (sel === 'two') {
    if (!op.thrEdge || !op.thrEdge2) return none('Gewindebereich: zwei Kanten wählen – im Reiter „Bereich“ Anfang und Ende anklicken.');
    const a = xr - num(op.thrEdge.dx, 0), b = xr - num(op.thrEdge2.dx, 0);
    xA = Math.max(a, b) - gA; xB = Math.min(a, b) + gB;
  } else if (sel === 'manual') {
    const a = num(op.thrX0, 0), b = num(op.thrX1, -10);
    xA = Math.max(a, b); xB = Math.min(a, b);
  } else { xA = xr - Math.max(0, num(op.thrOffset, 0)); xB = xA - len; }
  if (!(xA - xB > 0.05)) return { ok: false, xA, xB, warnings: ['Gewindebereich ist leer (Anfang und Ende liegen aufeinander) – Auswahl oder Abstände im Reiter „Bereich“ prüfen.'], side };
  return { ok: true, xA, xB, warnings, side };
}
// Bereich entlang der Drehachse für Schruppen, Adaptiv, simultan und Umfang (seit 15.11.2026). Wie beim Gewinde am Modell
// gewählt und als Abstand vom rechten Teil-Ende gespeichert (bleibt richtig, wenn das Rohteil länger wird):
//  edge   = ab einer Kante nach rechts (zum freien Ende) oder links (zum Futter), so lang oder bis zum Ende
//  two    = zwischen zwei Kanten, face = so weit, wie die angeklickte Fläche reicht, manual = X von/bis (Werte)
// Zugabe rechts/links: + = Bereich größer, − = kleiner. Liefert { ok, xA (rechts), xB (links), side, warnings };
// ±Infinity = diese Seite bleibt offen.
// („ganzes Teil“ aus in älteren Projekten/Aufrufen ohne regSel oder mit der Vorgabe 'auto' → Werte; die Oberfläche hält
// regionAuto beim Umstellen von regSel mit)
export const regSelOf = (op) => (['edge', 'two', 'face', 'manual'].includes(op.regSel) ? op.regSel : op.regionAuto === false ? 'manual' : 'auto');
export function regionRange(env, op) {
  const xr = env.xPartR, sel = regSelOf(op);
  const none = (t) => ({ ok: false, xA: xr, xB: xr, warnings: [t], side: null });
  let xA, xB, side = null;
  if (sel === 'auto') return { ok: true, xA: Infinity, xB: -Infinity, warnings: [], side: null, auto: true };
  if (sel === 'manual') {
    const a = num(op.xFrom, 0), b = num(op.xTo, 0);
    xA = Math.max(a, b); xB = Math.min(a, b);
    if (!(xA - xB > 0.05)) return { ok: false, xA, xB, warnings: ['Bereich ist leer („X von“ und „X bis“ liegen aufeinander) – Werte im Reiter „Bereich“ prüfen.'], side };
    return { ok: true, xA, xB, warnings: [], side };
  }
  if (sel === 'edge') {
    if (!op.regEdge) return none('Bereich: noch keine Kante gewählt – im Reiter „Bereich“ eine Kante anklicken.');
    const xe = xr - num(op.regEdge.dx, 0), all = op.regLenMode !== 'value', len = Math.max(0.1, num(op.regLen, 10));
    side = op.regSide === 'toChuck' ? 'toChuck' : 'toEnd';
    if (side === 'toEnd') { xB = xe; xA = all ? Infinity : xe + len; } else { xA = xe; xB = all ? -Infinity : xe - len; }
  } else if (sel === 'two') {
    if (!op.regEdge || !op.regEdge2) return none('Bereich: zwei Kanten wählen – im Reiter „Bereich“ Anfang und Ende anklicken.');
    const a = xr - num(op.regEdge.dx, 0), b = xr - num(op.regEdge2.dx, 0);
    xA = Math.max(a, b); xB = Math.min(a, b);
  } else {
    if (!op.regFace) return none('Bereich: noch keine Fläche gewählt – im Reiter „Bereich“ eine Fläche anklicken.');
    xA = xr - num(op.regFace.d0, 0); xB = xr - num(op.regFace.d1, 0);
  }
  xA += num(op.regAddR, 0); xB -= num(op.regAddL, 0);
  if (!(xA - xB > 0.05)) return { ok: false, xA, xB, warnings: ['Bereich ist leer (die Zugaben machen ihn zu klein) – Auswahl oder Zugaben im Reiter „Bereich“ prüfen.'], side };
  return { ok: true, xA, xB, warnings: [], side };
}
// Angeklickte Fläche (beliebig): wie weit sie entlang der Drehachse reicht { d0, d1 (Abstand rechtes/linkes Ende vom
// Teil-Ende), r (größter Abstand von der Achse) }
export function faceXRange(tris, xPartR) {
  let x0 = Infinity, x1 = -Infinity, r = 0;
  for (let i = 0; i < tris.length; i += 3) { if (tris[i] < x0) x0 = tris[i]; if (tris[i] > x1) x1 = tris[i]; r = Math.max(r, Math.hypot(tris[i + 1], tris[i + 2])); }
  return isFinite(x0) ? { d0: xPartR - x1, d1: xPartR - x0, r } : null;
}
// Auf welcher Seite der Kante geht der Zylinder weiter? (Radius des Modells kurz links und rechts der Kante)
function edgeSide(pos, xe, r) {
  if (!pos || !(r > 0)) return 'toChuck';
  const S = modelSamples(pos, xe - 1.2, xe + 1.2);
  let rl = 0, rr = 0;
  for (let k = 0; k < S.length; k += 2) { const d = S[k] - xe; if (d < -0.15 && d > -1 && S[k + 1] > rl) rl = S[k + 1]; if (d > 0.15 && d < 1 && S[k + 1] > rr) rr = S[k + 1]; }
  const okL = Math.abs(rl - r) < 0.08, okR = Math.abs(rr - r) < 0.08;
  return okR && !okL ? 'toEnd' : 'toChuck';
}
// Angeklickte Stelle am Zapfen (ohne erkannten Kreis, z. B. an einer Fase): nächste Stufe im Radius des Modells im
// Umkreis win – dort ist eine Kante. Liefert { x, r } (r = größerer Radius an der Stufe) oder null.
export function edgeNear(pos, x, win = 1.5) {
  const S = modelSamples(pos, x - win - 0.2, x + win + 0.2);
  let best = null, bd = Infinity;
  for (let k = 2; k < S.length; k += 2) {
    if (S[k] - S[k - 2] > 0.11) continue;   // Lücke im Modell
    if (Math.abs(S[k + 1] - S[k - 1]) < 0.04) continue;
    const xe = (S[k] + S[k - 2]) / 2, d = Math.abs(xe - x);
    if (d < bd && d <= win) { bd = d; best = { x: xe, r: Math.max(S[k + 1], S[k - 1]) }; }
  }
  // Ende des Modells (Stirnseite) zählt auch als Kante
  if (S.length >= 2) for (const k of [0, S.length - 2]) { const xe = S[k] + (k ? 0.025 : -0.025), d = Math.abs(xe - x); if (d < bd && d <= win) { bd = d; best = { x: xe, r: S[k + 1] }; } }
  return best;
}
// Angeklickte Zylinderfläche um die Drehachse (Dreiecke im Rahmen der Einrichtung, 9 Werte je Dreieck):
// { d0, d1 (Abstand rechtes/linkes Ende vom Teil-Ende), r } oder null, wenn es keine solche Fläche ist
export function axialFaceFromTris(tris, xPartR) {
  const fa = faceAxis(tris);
  if (!fa || fa.kind !== 'round' || Math.abs(fa.dir[0]) < 0.999) return null;
  let x0 = Infinity, x1 = -Infinity; const pts = [];
  for (let i = 0; i < tris.length; i += 3) { if (tris[i] < x0) x0 = tris[i]; if (tris[i] > x1) x1 = tris[i]; pts.push([tris[i + 1], tris[i + 2]]); }
  const c = fitCircle2(pts);
  if (!c || Math.hypot(c.c[0], c.c[1]) > 0.1 + 0.02 * c.r) return null;   // nicht um die Drehachse
  return { d0: xPartR - x1, d1: xPartR - x0, r: c.r };
}
// Bohrungen quer zur Drehachse: siehe rotholes.js (hier weiter erreichbar)
export { radialHoleFromTris, rotThreadRadial } from './rotholes.js';
