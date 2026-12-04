// Gewinde fräsen auf der Drehachse (4-Achs, seit 14.11.2026): Außengewinde mit beliebigem Profil und verschiedenen Fräsern.
// Geprüft: Normprofile (metrisch, Whitworth, Trapez, flach), Tiefe und Flankenlage je Fräser (spitzer V-Fräser, V-Fräser mit
// Spitze, schlanker V-Fräser, zu stumpfer Fräser, Schaftfräser, kegeliger Schaftfräser), keine Verletzung des Profils,
// Durchgänge (abnehmend/gleich, Schlichtzustellung, Leerdurchgang, Flankenzustellung), Schraubenlinie (Steigung,
// Rechts-/Linksgewinde, mehrgängig, immer gleiche Schnittrichtung), Anlauf/Auslauf, Bund, Futter, Spannmutter, Rohteil.
import fs from 'node:fs';
import { threadForm, threadPlan, rotThread, threadToolShape, threadRange, axialFaceFromTris, radialHoleFromTris, edgeNear } from '../src/core/rotthread.js';
import { rotSetup, computeRotOp, defaultRotOp, verifyRot, isRotType, mapBefore, mapAfter } from '../src/core/rotjob.js';
import { faceAxis, fitCircle2, checkGouge, toolBodyParts } from '../src/core/rotary.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const near = (a, b, t = 0.002) => Math.abs(a - b) <= t;
const vbit = (angle, tip = 0, D = 3.175) => Object.assign(defaultTool('vbit', D), { id: 'v' + angle, angle, tipDiameter: tip, diameter: D, fluteLength: 6, stickout: 15, shankDiameter: D });
const flat = (D) => Object.assign(defaultTool('flat', D), { id: 'f' + D, fluteLength: 6, stickout: 15, shankDiameter: 3.175 });
const base = { thrForm: 'metric', threadPreset: '6', threadDiameter: 6, pitch: 1, hand: 'right', starts: 1, passes: 6, infeedDist: 'area', infeed: 'radial', finishAllow: 0, springPasses: 0,
  rootMode: 'auto', thrScallop: 0.02, flankAdjust: 0, thrOffset: 0, thrLength: 10, thrDir: 'toChuck', leadIn: 2, runout: 90, startAngle: 0, feed: 300, plunge: 100, retract: 5, clearance: 1 };

// --- Profile
{
  const m = threadForm(base);
  ok(m.d === 6 && m.pitch === 1 && near(m.depth, 0.5413, 1e-4) && near(m.rootW, 0.25, 1e-4) && near(m.topW, 0.875, 1e-3) && m.angle === 60, `M6: Ø6 × 1, Tiefe ${m.depth.toFixed(4)}, Grund ${m.rootW.toFixed(3)}, außen ${m.topW.toFixed(3)} breit`);
  const w = threadForm(Object.assign({}, base, { thrForm: 'whitworth', threadDiameter: 6.35, pitch: 1.27 }));
  ok(w.angle === 55 && near(w.depth, 0.640327 * 1.27, 1e-4) && near(w.rootW, 1.27 / 6, 1e-3), `Whitworth: 55°, Tiefe ${w.depth.toFixed(4)}, Grund ${w.rootW.toFixed(4)} (P/6)`);
  const t = threadForm(Object.assign({}, base, { thrForm: 'trapez', threadDiameter: 10, pitch: 2 }));
  ok(t.angle === 30 && near(t.depth, 1.25, 1e-6) && near(t.rootW, 0.366 * 2 - 0.536 * 0.25, 2e-3), `Tr10×2: 30°, Tiefe ${t.depth}, Grund ${t.rootW.toFixed(3)}`);
  const q = threadForm(Object.assign({}, base, { thrForm: 'square', threadDiameter: 10, pitch: 2 }));
  ok(q.angle === 0 && q.depth === 1 && q.rootW === 1, 'Flachgewinde P2: Tiefe 1, Breite 1');
  const i = threadForm(Object.assign({}, base, { thrForm: 'inch', threadDiameter: 6.35, tpi: 20 }));
  ok(near(i.pitch, 1.27, 1e-9) && i.angle === 60, 'Zoll 1/4"-20: Steigung 1,27 mm');
  const c = threadForm(Object.assign({}, base, { thrForm: 'custom', threadDiameter: 8, pitch: 2, profAngle: 40, profDepth: 0.8, profRoot: 0.3, starts: 2, flankAdjust: 0.02 }));
  ok(c.angle === 40 && c.depth === 0.8 && near(c.rootW, 0.34, 1e-9) && c.lead === 4, 'eigenes Profil: Winkel, Tiefe, Grund (+ Flankenspiel), zweigängig → Steigung je Umdrehung 4');
}
// gefrästes Profil im Achsschnitt aus den Durchgängen (unabhängig vom Plan gerechnet)
function envelope(pl, prof, x) { let e = 0; for (const q of pl.passes) { const r = Math.abs(x - q.u); if (r <= prof.R) e = Math.max(e, q.t - prof.p(r)); } return e; }
function widthAt(pl, prof, depth) { let lo = null, hi = null; for (let x = -2; x <= 2; x += 0.0005) if (envelope(pl, prof, x) >= depth) { if (lo == null) lo = x; hi = x; } return lo == null ? 0 : hi - lo; }
function gouge(pl, prof) { const F = pl.form, T = pl.target, ht = Math.tan(F.angle / 2 * Math.PI / 180); let g = 0; for (let x = -3; x <= 3; x += 0.0005) { const ax = Math.abs(x) - T.rootW / 2, G = ax <= 0 ? T.D : ht > 1e-9 ? Math.max(0, T.D - ax / ht) : 0; g = Math.max(g, envelope(pl, prof, x) - G); } return g; }

// --- Fräser und Strategie
{
  const p60 = toolProfile(vbit(60, 0)), a = threadPlan(base, p60);
  ok(threadToolShape(p60).half != null && near(threadToolShape(p60).half, 30, 0.01) && threadToolShape(p60).rt < 1e-6, 'V-Fräser 60° erkannt (Kegel, spitz)');
  ok(a.mode === 'pattern' && a.deepened && near(a.depth, 0.7578, 1e-3) && a.passes.length === 6 && a.passes.every(q => q.u === 0), `M6, V 60° spitz: ein Durchgang je Tiefe, Tiefe ${a.depth.toFixed(4)} (0,758 × P), Kern-Ø ${a.core.toFixed(3)}`);
  ok(near(widthAt(a, p60, a.form.pitchLine), 0.5, 0.003) && gouge(a, p60) < 1e-3 && a.residual < 0.003, `Nut an der Flankenmitte ${widthAt(a, p60, a.form.pitchLine).toFixed(4)} mm breit (soll P/2 = 0,5), Profil nicht verletzt`);
  const d = a.levels.map((t, i) => t - (i ? a.levels[i - 1] : 0));
  ok(d.every((v, i) => !i || v < d[i - 1]) && near(a.levels[0], a.depth * Math.sqrt(1 / 6), 1e-6), `abnehmende Zustellung: ${d.map(v => v.toFixed(3)).join(' / ')}`);
  const ar = a.passes.map(q => q.area);
  ok(Math.max(...ar) / Math.min(...ar) < 1.02, `gleicher Spanquerschnitt je Durchgang (${Math.min(...ar).toFixed(4)} … ${Math.max(...ar).toFixed(4)} mm²)`);
  const e = threadPlan(Object.assign({}, base, { infeedDist: 'even', passes: 4, finishAllow: 0.05, springPasses: 2 }), p60);
  ok(e.levels.length === 4 && near(e.levels[3] - e.levels[2], 0.05, 1e-9) && near(e.levels[1] - e.levels[0], e.levels[0], 1e-9) && e.passes.length === 6 && e.passes.filter(q => q.spring).length === 2, `gleiche Zustellung, Schlichtzustellung 0,05, zwei Leerdurchgänge (${e.passes.length} Durchgänge)`);
  // Flankenzustellung: an einer Flanke entlang, letzter Durchgang mittig; wechselnd: abwechselnd links/rechts
  const f = threadPlan(Object.assign({}, base, { infeed: 'flank' }), p60), g = threadPlan(Object.assign({}, base, { infeed: 'alt' }), p60);
  ok(f.passes.slice(0, -1).every(q => q.u > 0) && f.passes[f.passes.length - 1].u === 0 && gouge(f, p60) < 1e-3 && near(widthAt(f, p60, f.form.pitchLine), 0.5, 0.003), 'Zustellung an der Flanke: Durchgänge seitlich versetzt, letzter mittig, Profil stimmt');
  ok(g.passes[0].u > 0 && g.passes[1].u < 0 && gouge(g, p60) < 1e-3 && near(widthAt(g, p60, g.form.pitchLine), 0.5, 0.003), 'wechselnde Flanke: abwechselnd rechts/links, Profil stimmt');
  // V-Fräser 60° mit Spitze 0,2: weniger tief, Flanken gleich
  const p60t = toolProfile(vbit(60, 0.2)), b = threadPlan(base, p60t);
  ok(near(b.depth, 0.5413 + 0.05 / 2 / Math.tan(Math.PI / 6), 1e-3) && near(widthAt(b, p60t, b.form.pitchLine), 0.5, 0.003) && gouge(b, p60t) < 1e-3, `V 60° mit Spitze 0,2: Tiefe ${b.depth.toFixed(4)}, Flankenmitte ${widthAt(b, p60t, b.form.pitchLine).toFixed(4)}`);
  // Normtiefe halten, Grund ausräumen: mehrere Lagen nebeneinander
  const b2 = threadPlan(Object.assign({}, base, { rootMode: 'flat' }), p60t);
  ok(near(b2.depth, 0.5413, 1e-3) && b2.mode === 'pattern' && new Set(b2.passes.map(q => q.u.toFixed(4))).size > 1 && Math.max(...b2.passes.map(q => Math.abs(q.u))) <= 0.0251 && gouge(b2, p60t) < 1e-3, `Grund ausräumen: Normtiefe ${b2.depth.toFixed(4)}, ${new Set(b2.passes.map(q => q.u.toFixed(4))).size} Lagen nebeneinander`);
  // Flankenspiel: +0,02 je Flanke → Nut 0,04 breiter
  const s = threadPlan(Object.assign({}, base, { flankAdjust: 0.02 }), p60);
  ok(near(widthAt(s, p60, s.form.pitchLine), 0.54, 0.003) && s.depth > a.depth, `Flankenspiel +0,02: Nut ${widthAt(s, p60, s.form.pitchLine).toFixed(4)} breit, tiefer (${s.depth.toFixed(4)})`);
  // schlanker V-Fräser 30° im 60°-Gewinde: Flanken in Stufen, nie im Profil
  const p30 = toolProfile(vbit(30, 0.1)), c = threadPlan(Object.assign({}, base, { passes: 12 }), p30);
  ok(c.mode === 'stairs' && gouge(c, p30) < 1e-3 && c.passes.length > 12 && near(c.depth, 0.5413, 1e-3) && c.residual < 0.06 && widthAt(c, p30, c.form.pitchLine) <= 0.501, `V 30° im 60°-Gewinde: Stufen, ${c.passes.length} Durchgänge, Rest bis ${c.residual.toFixed(3)} mm, Profil nicht verletzt`);
  const c2 = threadPlan(Object.assign({}, base, { passes: 30 }), p30);
  ok(c2.residual < c.residual * 0.6, `mehr Durchgänge → feinere Stufen (${c.residual.toFixed(3)} → ${c2.residual.toFixed(3)} mm)`);
  // zu stumpf: 90° im 60°-Gewinde
  const p90 = toolProfile(vbit(90, 0, 6)), x = threadPlan(base, p90);
  ok(x.warnings.some(w => /zu breit oder zu stumpf/.test(w)) && gouge(x, p90) < 1e-3, 'V 90° im 60°-Gewinde: Hinweis „zu stumpf“, trotzdem keine Verletzung');
  // Flachgewinde P2 mit Schaftfräser Ø1: passt genau – ein Durchgang je Tiefe; Ø0,6: je Tiefe nebeneinander
  const sq = Object.assign({}, base, { thrForm: 'square', threadDiameter: 10, pitch: 2, passes: 5 });
  const pf1 = toolProfile(flat(1)), q1 = threadPlan(sq, pf1);
  ok(q1.mode === 'pattern' && q1.passes.length === 5 && near(widthAt(q1, pf1, 0.5), 1, 0.002) && near(q1.depth, 1, 1e-6) && gouge(q1, pf1) < 1e-3, 'Flachgewinde mit passendem Schaftfräser Ø1: ein Durchgang je Tiefe, Nut 1,0 breit');
  const pf06 = toolProfile(flat(0.6)), q2 = threadPlan(sq, pf06);
  ok(q2.mode === 'pattern' && q2.passes.length === 10 && near(widthAt(q2, pf06, 0.5), 1, 0.002) && gouge(q2, pf06) < 1e-3, `Flachgewinde mit Ø0,6: je Tiefe zwei Lagen (${q2.passes.length} Durchgänge), Nut 1,0 breit`);
  ok(threadPlan(sq, toolProfile(flat(1.5))).warnings.some(w => /zu breit/.test(w)), 'Schaftfräser Ø1,5 für Nut 1,0: Hinweis „zu breit“');
  // Trapez Tr10×2: kegeliger Schaftfräser 15° je Seite passt (Grund in der Breite), Schaftfräser nur in Stufen
  const tr = Object.assign({}, base, { thrForm: 'trapez', threadDiameter: 10, pitch: 2, passes: 8 });
  const pt = toolProfile(Object.assign(defaultTool('taperflat', 3.175), { id: 'tf', taper: 15, tipDiameter: 0.4, fluteLength: 6, stickout: 15 })), t1 = threadPlan(tr, pt);
  ok(t1.mode === 'pattern' && near(t1.depth, 1.25, 1e-3) && near(widthAt(t1, pt, 0.5), 1, 0.004) && gouge(t1, pt) < 1e-3 && t1.residual < 0.01, `Tr10×2 mit kegeligem Fräser 30°: Flanken am Stück, Flankenmitte ${widthAt(t1, pt, 0.5).toFixed(4)} (soll 1,0), ${t1.passes.length} Durchgänge`);
  const t2 = threadPlan(tr, toolProfile(flat(0.5)));
  ok(t2.mode === 'stairs' && gouge(t2, toolProfile(flat(0.5))) < 1e-3 && t2.warnings.some(w => /in Stufen/.test(w)), `Tr10×2 mit Schaftfräser Ø0,5: Flanken in Stufen (Rest ${t2.residual.toFixed(3)} mm), Hinweis`);
  // Kugelfräser für ein rundes Profil (eigenes Profil, flach): keine Verletzung
  const pb = toolProfile(Object.assign(defaultTool('ball', 1), { id: 'b1', fluteLength: 4, stickout: 15 })), rb = threadPlan(Object.assign({}, base, { thrForm: 'custom', threadDiameter: 10, pitch: 2, profAngle: 60, profDepth: 0.5, profRoot: 0.5 }), pb);
  ok(rb.passes.length > 0 && gouge(rb, pb) < 1e-3, `Kugelfräser im eigenen Profil: ${rb.passes.length} Durchgänge, keine Verletzung (${rb.mode === 'stairs' ? 'Stufen' : 'am Stück'})`);
  // Profil breiter als die Steigung
  ok(threadPlan(Object.assign({}, base, { thrForm: 'custom', pitch: 1, profAngle: 60, profDepth: 1, profRoot: 0.3 }), p60).warnings.some(w => /mehr als die Steigung/.test(w)), 'Profil breiter als die Steigung: Hinweis');
}

// --- Bahnen: Zapfen Ø6 × 30 auf der Drehachse (X), wahlweise mit Bund Ø12 links
function cylinder(parts) {
  const out = [], N = 72;
  for (const [xa, xb, r] of parts) for (let k = 0; k < N; k++) {
    const a0 = k / N * 2 * Math.PI, a1 = (k + 1) / N * 2 * Math.PI, P = (x, a) => [x, r * Math.cos(a), r * Math.sin(a)];
    out.push(...P(xa, a0), ...P(xb, a0), ...P(xb, a1), ...P(xa, a0), ...P(xb, a1), ...P(xa, a1), xa, 0, 0, ...P(xa, a1), ...P(xa, a0), xb, 0, 0, ...P(xb, a0), ...P(xb, a1));
  }
  return Float32Array.from(out);
}
const setup = (parts, dia, extra = {}) => { const env = rotSetup(cylinder(parts), Object.assign({ axis: 'x', flip: false, diameter: dia, stockRight: 0, stockLeft: 12, chuckD: 70, holderD: 16, accuracy: 0.2 }, extra)); return env; };
const run = (env, op, tool) => rotThread(Object.assign({}, env, { tool }), op, toolProfile(tool));
const cuts = (r) => { const o = []; for (let k = 0, i = 0; k < r.moves.length; k += STRIDE, i++) o.push({ t: r.moves[k], x: r.moves[k + 1], y: r.moves[k + 2], z: r.moves[k + 3], f: r.moves[k + 4], a: r.A[i] }); return o; };
// Teilrahmen: Rx(−a)
const partPt = (m) => { const a = -m.a * Math.PI / 180; return [m.x, Math.cos(a) * m.y - Math.sin(a) * m.z, Math.sin(a) * m.y + Math.cos(a) * m.z]; };
{
  const env = setup([[0, 30, 3]], 6), T = vbit(60, 0);
  const r = run(env, base, T), M = cuts(r);
  ok(r.moves.length > 0 && r.warnings.length === 0 && r.A.length === r.moves.length / STRIDE && M.every(m => m.y === 0), `M6 × 10 mm: ${M.length} Bewegungen, keine Hinweise, Fräser immer über der Achse (Y 0)`);
  const cut = M.filter(m => m.t === MOVE.CUT), zmin = Math.min(...cut.map(m => m.z));
  ok(near(zmin, 3 - 0.7578, 1e-3) && near(r.info.thread.core, 6 - 2 * 0.7578, 2e-3), `tiefster Durchgang auf Kern-Ø ${(2 * zmin).toFixed(3)}`);
  // Schraubenlinie: je 360° genau eine Steigung, Rechtsgewinde (im Teilrahmen dreht der Winkel mit +X nach der Rechte-Hand-Regel)
  let okLead = true, okHand = true, okDir = true, n = 0;
  for (let i = 1; i < M.length; i++) {
    const a = M[i - 1], b = M[i]; if (b.t !== MOVE.CUT || a.t === MOVE.RAPID || Math.abs(b.z - a.z) > 1e-9 || a.t === MOVE.PLUNGE && false) continue;
    if (Math.abs(b.x - a.x) < 1e-9) continue;
    n++;
    if (!near((b.a - a.a) / 360 * 1, -(b.x - a.x), 1e-6)) okLead = false;
    if (!(b.x < a.x)) okDir = false;
    const pa = partPt(a), pb = partPt(b), psi = (q) => Math.atan2(q[2], q[1]); let d = psi(pb) - psi(pa); while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    if (!(d / (pb[0] - pa[0]) > 0)) okHand = false;
  }
  ok(n > 100 && okLead, `Steigung: je Umdrehung 1 mm in X (${n} Stücke)`);
  ok(okHand, 'Rechtsgewinde: Schraubenlinie am Teil rechtsgängig');
  ok(okDir, 'alle Durchgänge in derselben Richtung (zum Futter hin)');
  // jeder Durchgang beginnt am gleichen Punkt der Nut: Winkel am Gewindeanfang (x = 0) immer gleich (mod 360)
  const ph = []; for (let i = 1; i < M.length; i++) if (M[i].t === MOVE.CUT && M[i - 1].t === MOVE.PLUNGE) { const a = M[i - 1]; ph.push((((a.a + (a.x - 0) * 360) % 360) + 360) % 360); }
  ok(ph.length === 6 && ph.every(v => Math.min(Math.abs(v - ph[0]), 360 - Math.abs(v - ph[0])) < 1e-6), 'alle Durchgänge treffen dieselbe Nut (gleicher Winkel am Gewindeanfang)');
  // Anlauf 2 mm vor dem Teil-Ende in der Luft, Eintauchen dort; Auslauf: 90° weiter und dabei bis über den Außen-Ø
  const pl = M.filter(m => m.t === MOVE.PLUNGE);
  ok(pl.every(m => near(m.x, 2, 1e-9)) && Math.min(...cut.map(m => m.x)) < -10 && near(Math.min(...cut.map(m => m.x)), -10.25, 1e-6), 'Anlauf 2 mm vor dem Ende, Auslauf ¼ Umdrehung hinter dem Gewindeende (X −10,25)');
  const ends = M.filter((m, i) => m.t === MOVE.CUT && M[i + 1] && M[i + 1].t === MOVE.RAPID);
  ok(ends.length === 6 && ends.every(m => near(m.z, 3.3, 1e-9)), 'Auslauf endet 0,3 mm über dem Außen-Ø');
  ok(M[0].t === MOVE.RAPID && near(M[0].z, 3 + 5, 1e-9) && M[M.length - 1].t === MOVE.RAPID && near(M[M.length - 1].z, 8, 1e-9), 'Beginn und Ende auf Sicherheitshöhe');
  // Abtrag: Rohteil-Karte nach der Bahn – im Gewinde bis auf den Kern, hinter dem Auslauf unberührt
  const map = env.map.clone(); map.run(r.moves, r.A, toolProfile(T));
  const rAt = (x) => { const i = Math.floor((x - map.x0) / map.dx); let lo = Infinity, hi = 0; for (let j = 0; j < map.nth; j++) { const v = map.R[i * map.nth + j]; lo = Math.min(lo, v); hi = Math.max(hi, v); } return [lo, hi]; };
  let coreMin = Infinity; for (let x = -9; x <= -1; x += 0.1) coreMin = Math.min(coreMin, rAt(x)[0]);
  ok(coreMin < 3 - 0.6 && coreMin > 3 - 0.7578 - 0.02 && rAt(-5)[1] > 2.9 && rAt(-12)[0] > 2.99, `Simulation: Nut bis Radius ${coreMin.toFixed(3)} (Kern ${(3 - 0.7578).toFixed(3)}), Gewindespitzen stehen, hinter dem Gewinde unberührt`);
  // Linksgewinde, vom Futter weg, zweigängig
  const l = cuts(run(env, Object.assign({}, base, { hand: 'left' }), T));
  let lh = true; for (let i = 1; i < l.length; i++) { const a = l[i - 1], b = l[i]; if (b.t !== MOVE.CUT || a.t === MOVE.RAPID || Math.abs(b.x - a.x) < 1e-9) continue; if (!((b.a - a.a) * (b.x - a.x) > 0)) lh = false; }
  ok(lh, 'Linksgewinde: Drehachse läuft andersherum');
  const fc = cuts(run(env, Object.assign({}, base, { thrDir: 'fromChuck', leadIn: 0 }), T));
  let fd = true; for (let i = 1; i < fc.length; i++) { const a = fc[i - 1], b = fc[i]; if (b.t !== MOVE.CUT || a.t === MOVE.RAPID || Math.abs(b.x - a.x) < 1e-9) continue; if (!(b.x > a.x) || !((b.a - a.a) * (b.x - a.x) < 0)) fd = false; }
  ok(fd && fc.filter(m => m.t === MOVE.PLUNGE).every(m => near(m.x, -10, 1e-9)), 'vom Futter weg: beginnt am linken Gewindeende, läuft nach rechts, bleibt ein Rechtsgewinde');
  const r2 = run(env, Object.assign({}, base, { starts: 2, passes: 3 }), T), m2 = cuts(r2);
  const st = []; for (let i = 1; i < m2.length; i++) if (m2[i].t === MOVE.CUT && m2[i - 1].t === MOVE.PLUNGE) { const a = m2[i - 1]; st.push((((a.a + a.x * 360 / 2) % 360) + 360) % 360); }
  let l2 = true; for (let i = 1; i < m2.length; i++) { const a = m2[i - 1], b = m2[i]; if (b.t !== MOVE.CUT || a.t !== MOVE.CUT || Math.abs(b.z - a.z) > 1e-9 || Math.abs(b.x - a.x) < 1e-9) continue; if (!near((b.a - a.a) / 360 * 2, -(b.x - a.x), 1e-6)) l2 = false; }
  ok(st.length === 6 && l2 && near(Math.abs(st[1] - st[0]), 180, 1e-6), 'zweigängig: 2 mm je Umdrehung, zweiter Gang um 180° versetzt');
  // Gewinde beginnt mitten auf dem Zapfen: kein Anlauf durch das Teil
  const mid = run(env, Object.assign({}, base, { thrOffset: 5 }), T);
  ok(mid.warnings.some(w => /Anlauf weggelassen/.test(w)) && cuts(mid).filter(m => m.t === MOVE.PLUNGE).every(m => near(m.x, -5, 1e-9)), 'Beginn 5 mm vom Ende: Anlauf weggelassen, Eintauchen am Gewindeanfang');
  // falscher Ø im Modell
  ok(run(env, Object.assign({}, base, { threadPreset: '8' }), T).warnings.some(w => /Modell hat im Gewindebereich Ø 6/.test(w)), 'M8 auf Zapfen Ø6: Hinweis auf den Modell-Ø');
}
{
  // Rohteil noch dicker als das Gewinde
  const env = setup([[0, 30, 3]], 10), r = run(env, base, vbit(60, 0));
  ok(r.warnings.some(w => /Rohteil hat im Gewindebereich noch Ø 10/.test(w)), 'Rohteil Ø10 für M6: Hinweis „vorher auf den Außen-Ø fräsen“');
}
{
  // Bund Ø12 direkt am Gewindeende: der Kegel stößt an – Hinweis; 3 mm davor und ohne Auslauf: frei
  const parts = [[0, 10, 6], [10, 30, 3]], env = setup(parts, 12), T = vbit(60, 0);
  const stockDown = (e) => { for (let i = 0; i < e.map.nx; i++) { const x = e.map.x0 + (i + 0.5) * e.map.dx; if (x > -20) for (let j = 0; j < e.map.nth; j++) e.map.R[i * e.map.nth + j] = 3; } return e; };
  stockDown(env);
  const a = run(env, Object.assign({}, base, { thrLength: 20 }), T);
  ok(a.warnings.some(w => /stößt neben dem Gewinde ans Teil/.test(w)), 'Gewinde bis an den Bund: Hinweis „Fräser stößt ans Teil“');
  const b = run(env, Object.assign({}, base, { thrLength: 17, runout: 0 }), T);
  ok(!b.warnings.some(w => /stößt/.test(w)) && b.moves.length > 0, 'Gewinde endet 3 mm vor dem Bund (ohne Auslauf): frei');
  // Spannmutter: Fräser nur 2 mm ausgespannt neben dem Bund Ø12 → keine Bahn
  const c = run(env, Object.assign({}, base, { thrLength: 17, runout: 0 }), Object.assign(vbit(60, 0), { stickout: 2.9 }));
  ok(c.moves.length === 0 && c.warnings.some(w => /Spannmutter/.test(w)), 'zu kurz ausgespannt neben dem Bund: keine Bahn, Hinweis');
}
{
  // zu nah am Futter
  const env = setup([[0, 30, 3]], 6, { stockLeft: 1 }), r = run(env, Object.assign({}, base, { thrLength: 30 }), vbit(60, 0));
  ok(r.moves.length === 0 && r.warnings.some(w => /zu nah am Futter/.test(w)), 'Gewinde bis ans Futter: keine Bahn, Hinweis');
}
{
  // als Operation: Vorgaben, Berechnung mit Laufzeit, Prüfung (Eilgang, Schaft/Mutter, Futter)
  const env = setup([[0, 30, 3]], 6), T = vbit(60, 0), op = defaultRotOp('rotThread', T);
  ok(isRotType('rotThread') && op.thrForm === 'metric' && op.threadPreset === '6' && op.passes === 6 && op.loadLimit === false && op.feed > 0, 'Operation „4-Achs Gewinde“: Vorgabe M6, 6 Durchgänge');
  const r = await computeRotOp(env, op, T, env.map);
  ok(r.moves.length > 0 && r.A.length === r.moves.length / STRIDE && r.stats.timeMin > 0 && r.warnings.length === 0 && r.info.thread && near(r.info.thread.core, 6 - 2 * 0.7578, 2e-3), `gerechnet: ${r.moves.length / STRIDE} Bewegungen, ${r.stats.timeMin.toFixed(1)} min, Kern-Ø ${r.info.thread.core.toFixed(3)}, keine Hinweise`);
  const v = verifyRot(setup([[0, 30, 3]], 6), [{ id: 'a', ver: 1, name: 'Gewinde', type: 'rotThread', tool: T, moves: r.moves, A: r.A }]);
  ok(v.perOp[0].rapidIn === 0 && v.perOp[0].holder === 0 && v.perOp[0].gouge === 0 && !v.events.length && v.perOp[0].removed > 5, `Prüfung: kein Eilgang im Material, Schaft/Mutter und Futter frei, Abtrag ${v.perOp[0].removed.toFixed(1)} mm³`);
}
// --- Gewindebereich wählen (Reiter „Bereich“): ab Teil-Ende, ab Kante, Zylinderfläche, zwei Kanten, Werte
{
  // Bund Ø12 links (X −30 … −20), Zapfen Ø6 rechts (X −20 … 0)
  const env = setup([[0, 10, 6], [10, 30, 3]], 12), pos = env.pl.pos, E = { xPartR: env.xPartR, pos };
  const rg = (o) => threadRange(E, Object.assign({}, base, o));
  let r = rg({});
  ok(r.ok && r.xA === 0 && r.xB === -10, 'ab Teil-Ende: X −10 … 0');
  r = rg({ thrSel: 'edge', thrEdge: { dx: 0, r: 3 }, thrLength: 8, thrEdgeSide: 'auto' });
  ok(r.ok && near(r.xA, 0) && near(r.xB, -8) && r.side === 'toChuck', 'ab Kante am freien Ende, 8 mm: X −8 … 0 (automatisch nach links)');
  r = rg({ thrSel: 'edge', thrEdge: { dx: 20, r: 3 }, thrLength: 12, thrGap: 1.5, thrEdgeSide: 'auto' });
  ok(r.ok && r.side === 'toEnd' && near(r.xB, -18.5) && near(r.xA, -6.5), 'ab Kante am Bund (Zapfen geht rechts weiter), Abstand 1,5, 12 mm: X −18,5 … −6,5 (automatisch nach rechts)');
  r = rg({ thrSel: 'edge', thrEdge: { dx: 10, r: 3 }, thrLength: 5, thrEdgeSide: 'toEnd' });
  ok(r.ok && near(r.xB, -10) && near(r.xA, -5), 'Richtung fest „zum freien Ende“: X −10 … −5');
  ok(!rg({ thrSel: 'edge' }).ok && /noch keine Kante/.test(rg({ thrSel: 'edge' }).warnings[0]), 'ab Kante ohne Auswahl: Hinweis, kein Bereich');
  // Zylinderfläche des Zapfens (Dreiecke mit Radius 3)
  const side = []; for (let o = 0; o < pos.length; o += 9) { let all = true; for (let k = 0; k < 3; k++) if (Math.abs(Math.hypot(pos[o + 3 * k + 1], pos[o + 3 * k + 2]) - 3) > 1e-3) all = false; const xs = [pos[o], pos[o + 3], pos[o + 6]]; if (all && Math.max(...xs) - Math.min(...xs) > 1) for (let k = 0; k < 9; k++) side.push(pos[o + k]); }
  const fc = axialFaceFromTris(Float32Array.from(side), env.xPartR);
  ok(fc && near(fc.d0, 0, 1e-4) && near(fc.d1, 20, 1e-4) && near(fc.r, 3, 1e-3), `Zylinderfläche: X −20 … 0, Ø ${(2 * fc.r).toFixed(3)}`);
  r = rg({ thrSel: 'face', thrFace: fc, thrGapA: 1, thrGapB: 3 });
  ok(r.ok && near(r.xA, -1) && near(r.xB, -17), 'ganze Fläche mit Abstand 1 rechts und 3 links: X −17 … −1');
  // Stirnfläche ist keine Zylinderfläche
  const end = []; for (let o = 0; o < pos.length; o += 9) if (Math.abs(pos[o]) < 1e-6 && Math.abs(pos[o + 3]) < 1e-6 && Math.abs(pos[o + 6]) < 1e-6) for (let k = 0; k < 9; k++) end.push(pos[o + k]);
  ok(axialFaceFromTris(Float32Array.from(end), 0) === null, 'Stirnfläche: keine Zylinderfläche');
  r = rg({ thrSel: 'two', thrEdge: { dx: 20, r: 3 }, thrEdge2: { dx: 2, r: 3 }, thrGapB: 2 });
  ok(r.ok && near(r.xA, -2) && near(r.xB, -18), 'zwischen zwei Kanten (Abstand links 2): X −18 … −2');
  r = rg({ thrSel: 'manual', thrX0: -4, thrX1: -15 });
  ok(r.ok && r.xA === -4 && r.xB === -15, 'Werte: X −15 … −4');
  ok(!rg({ thrSel: 'two', thrEdge: { dx: 5, r: 3 }, thrEdge2: { dx: 5, r: 3 } }).ok, 'leerer Bereich: Hinweis');
  // Kante neben einer angeklickten Stelle: Absatz bei X −20 (größerer Radius 6), Stirnseite bei X 0
  const e1 = edgeNear(pos, -19.2), e2 = edgeNear(pos, -0.6), e3 = edgeNear(pos, -10);
  ok(e1 && near(e1.x, -20, 0.06) && near(e1.r, 6, 0.01) && e2 && near(e2.x, 0, 0.06) && e3 === null, `Kante neben dem Klick: Absatz X ${e1.x.toFixed(2)}, Stirnseite X ${e2.x.toFixed(2)}, mitten auf dem Zapfen keine`);
  // Bahn: Gewinde ab der Kante am Bund 10 mm nach rechts, vom Futter weg (Auslauf ins Freie Richtung Ende)
  for (let i = 0; i < env.map.nx; i++) { const x = env.map.x0 + (i + 0.5) * env.map.dx; if (x > -20) for (let j = 0; j < env.map.nth; j++) env.map.R[i * env.map.nth + j] = 3; }
  const T = vbit(60, 0), op = Object.assign({}, base, { thrSel: 'edge', thrEdge: { dx: 20, r: 3 }, thrLength: 10, thrGap: 3, thrDir: 'fromChuck', leadIn: 0, runout: 0 });
  const res = run(env, op, T), M = cuts(res).filter(m => m.t === MOVE.CUT || m.t === MOVE.PLUNGE);
  ok(M.length > 100 && near(Math.min(...M.map(m => m.x)), -17, 1e-6) && near(Math.max(...M.map(m => m.x)), -7, 1e-6) && !res.warnings.some(w => /stößt/.test(w)), `Bahn ab Kante: Schnitt von X ${Math.min(...M.map(m => m.x)).toFixed(2)} bis ${Math.max(...M.map(m => m.x)).toFixed(2)}`);
  const none = run(env, Object.assign({}, base, { thrSel: 'face' }), T);
  ok(none.moves.length === 0 && none.warnings.some(w => /noch keine Fläche/.test(w)), 'Fläche nicht gewählt: keine Bahn, Hinweis');
}
// --- Gewinde quer zur Drehachse (3 Achsen, Gewindefräser)
const tmill = Object.assign(defaultTool('thread', 4.5), { id: 'tm', angle: 60, pitch: 0, neckDiameter: 3, fluteLength: 12, shankDiameter: 6, stickout: 25, flutes: 3 });
{
  // Zapfen Ø8 auf der Achse mit zwei Zapfen Ø5 quer dazu: einer nach +Z (bei X −20), einer nach +Y (bei X −10)
  const N = 48, boss = (x0, dir) => { const o = []; for (let k = 0; k < N; k++) { const a0 = k / N * 2 * Math.PI, a1 = (k + 1) / N * 2 * Math.PI; const P = (s, a) => dir === 'z' ? [x0 + 2.5 * Math.cos(a), 2.5 * Math.sin(a), s] : [x0 + 2.5 * Math.cos(a), s, -2.5 * Math.sin(a)]; o.push(...P(3, a0), ...P(9, a1), ...P(9, a0), ...P(3, a0), ...P(3, a1), ...P(9, a1)); } return o; };   // Normalen nach außen
  const capOf = (x0, dir) => { const o = []; for (let k = 0; k < N; k++) { const a0 = k / N * 2 * Math.PI, a1 = (k + 1) / N * 2 * Math.PI; const P = (a) => dir === 'z' ? [x0 + 2.5 * Math.cos(a), 2.5 * Math.sin(a), 9] : [x0 + 2.5 * Math.cos(a), 9, -2.5 * Math.sin(a)]; const c = dir === 'z' ? [x0, 0, 9] : [x0, 9, 0]; o.push(...c, ...P(a0), ...P(a1)); } return o; };
  const bz = boss(10, 'z'), by = boss(20, 'y');
  const all = Float32Array.from([...cylinder([[0, 30, 4]]), ...bz, ...capOf(10, 'z'), ...by, ...capOf(20, 'y')]);
  const env = rotSetup(all, { axis: 'x', flip: false, center: [0, 0], diameter: 19, stockRight: 0, stockLeft: 12, chuckD: 70, holderD: 16, accuracy: 0.2 });
  const sh = env.pl.shift, place = (t) => Float32Array.from(t.map((v, i) => v + sh[i % 3]));
  const hz = radialHoleFromTris(place(bz), env.xPartR), hy = radialHoleFromTris(place(by), env.xPartR);
  ok(hz && !hz.internal && near(hz.r, 2.5, 1e-3) && near(hz.aDeg, 0, 1e-6) && near(hz.dx, 20, 1e-3) && near(hz.t, 0, 1e-3) && near(hz.s0, 3, 1e-3) && near(hz.s1, 9, 1e-3), `Zapfen nach +Z erkannt: außen, Ø ${(2 * hz.r).toFixed(2)}, A ${hz.aDeg}°, X ${(env.xPartR - hz.dx).toFixed(1)}, Höhe ${hz.s0}…${hz.s1}`);
  ok(hy && !hy.internal && near(hy.aDeg, 90, 1e-6) && near(hy.dx, 10, 1e-3) && near(hy.s1, 9, 1e-3), `Zapfen nach +Y erkannt: A ${hy.aDeg}° (dreht ihn nach oben)`);
  ok(radialHoleFromTris(place(cylinder([[0, 30, 4]]).slice(0, 18)), env.xPartR) === null, 'Mantel des Hauptzapfens: kein Quer-Gewinde');
  // Rohteil bis auf das Modell geschruppt (sonst stünde der Gewindefräser im vollen Rundmaterial)
  const map = mapBefore(env, env.map, { pre: 0 });
  const op = Object.assign(defaultRotOp('rotThread', tmill), { thrMethod: 'radial', qHoles: [hz, hy], qPreset: '5', qDiameter: 5, qPitch: 0.8, feed: 200, plunge: 100 });
  ok(op.qPasses === 1 && op.qLengthMode === 'hole' && Array.isArray(defaultRotOp('rotThread', tmill).qHoles), 'Vorgaben quer: eigene Werte (Durchgänge 1, ganze Länge)');
  const r = await computeRotOp(env, op, tmill, map);
  const M = cuts(r), th = M.filter(m => m.t === MOVE.THREAD);
  ok(r.moves.length > 0 && th.length > 100 && r.A.length === M.length && new Set(Array.from(r.A)).size === 2 && r.info.thread.holes === 2, `quer, zwei Zapfen: ${M.length} Bewegungen bei A ${[...new Set(Array.from(r.A))].join('° und ')}°`);
  // Außengewinde M5 × 0,8: Fräser läuft außen herum, Schneide innen auf dem Kern-Ø (d3 = d − 1,2269 P); unten endet es über
  // dem Wellenmantel neben dem Zapfen (Z 4), oben läuft es eine Windung über die Stirn aus
  const d3 = 5 - 1.2269 * 0.8, t0 = th.filter(m => m.a === 0), rmin = Math.min(...t0.map(m => Math.hypot(m.x - (env.xPartR - hz.dx), m.y - hz.t))) - 2.25;
  ok(near(rmin, d3 / 2, 0.02) && Math.min(...t0.map(m => m.z)) >= 4 - 0.01 && Math.max(...t0.map(m => m.z)) <= 9 + 1.7, `Zapfen 1: Schneide bis Kern-Ø ${(2 * rmin).toFixed(3)} (soll ${d3.toFixed(3)}), Höhe ${Math.min(...t0.map(m => m.z)).toFixed(2)} … ${Math.max(...t0.map(m => m.z)).toFixed(2)}`);
  // zweiter Zapfen: bei A 90° liegt er oben – Mitte bei Y 0
  // (Mitte nicht aus min/max: der Anfahrbogen von außen verschiebt sie – kleinster Abstand zur erwarteten Mitte)
  const t1 = th.filter(m => m.a === 90), cx = env.xPartR - hy.dx, cy = hy.t, rmin1 = Math.min(...t1.map(m => Math.hypot(m.x - cx, m.y - cy))) - 2.25;
  ok(t1.length > 50 && near(rmin1, d3 / 2, 0.02), `Zapfen 2 bei A 90°: Schneide um X ${cx.toFixed(2)} Y ${cy.toFixed(2)} bis Kern-Ø ${(2 * rmin1).toFixed(3)} (soll ${d3.toFixed(3)})`);
  // Drehen nur oben
  let low = false; for (let i = 1; i < M.length; i++) if (M[i].a !== M[i - 1].a && (M[i].z < 9.5 + 4.9 || M[i - 1].z < 9.5 + 4.9)) low = true;
  ok(!low, 'Drehachse dreht nur auf Sicherheitshöhe');
  const v = verifyRot(env, [{ id: 'q', ver: 1, name: 'Gewinde quer', type: 'rotThread', tool: tmill, moves: r.moves, A: r.A, pre: 0 }]);
  ok(v.perOp[0].rapidIn === 0 && v.perOp[0].holder === 0 && !v.events.some(e => e.type === 'futter'), 'Prüfung: kein Eilgang im Material, Schaft/Mutter und Futter frei');
  // Die Prüfung lässt Gewinde aus: hier gegen die Welle allein messen – ihr Mantel steht vorn/hinten am Zapfen höher (Z 4) als an
  // der Seite (3,1); das Gewindeende muss über der höchsten Stelle liegen (vorher 0,66 mm in die Welle, Prüfbericht 04.12.)
  { const pf = toolProfile(tmill), g = checkGouge(r.moves, r.A, place(cylinder([[0, 30, 4]])), pf, 0.01, 0.25, toolBodyParts(pf, tmill, 16));
    ok(g.ok, `Zapfen auf der Welle: Gewinde fräst nicht in die Welle${g.ok ? '' : ` (bis ${g.worst.toFixed(3)} mm)`}`); }
  // Länge als Wert, Linksgewinde, mehrere Durchgänge: läuft durch
  const r2 = await computeRotOp(env, Object.assign({}, op, { qHoles: [hz], qLengthMode: 'value', qLength: 3, qPasses: 2, qHand: 'left' }), tmill, map);
  const z2 = cuts(r2).filter(m => m.t === MOVE.THREAD).map(m => m.z);
  ok(r2.moves.length > 0 && Math.min(...z2) > 9 - 3 - 0.9, `Länge 3 mm: Gewinde nur oben (bis Z ${Math.min(...z2).toFixed(2)})`);
  // ohne Auswahl / falscher Fräser
  const r3 = await computeRotOp(env, Object.assign({}, op, { qHoles: [] }), tmill, map);
  ok(r3.moves.length === 0 && r3.warnings.some(w => /Keine Bohrung und kein Zapfen/.test(w)), 'quer ohne Auswahl: Hinweis');
  const r4 = await computeRotOp(env, op, vbit(60, 0), map);
  ok(r4.warnings.some(w => /braucht einen Gewindefräser/.test(w)), 'quer mit V-Fräser: Hinweis „Gewindefräser“');
}
{
  // Innengewinde: Kolben (STEP) mit Bolzenbohrung Ø6 quer zur Achse → M7 × 1 (Kernloch 6)
  const occt = await (await import('../node_modules/occt-import-js/dist/occt-import-js.js')).default();
  const res0 = occt.ReadStepFile(new Uint8Array(fs.readFileSync(new URL('./data/kolben.step', import.meta.url))), { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.0005, angularDeflection: 0.25 });
  const tri = [], faceOf = []; for (const m of res0.meshes) { const p = m.attributes.position.array, ix = m.index.array; const fo = new Int32Array(ix.length / 3).fill(-1); m.brep_faces.forEach((f, fi) => { for (let t = f.first; t <= f.last; t++) fo[t] = fi; }); for (let t = 0; t < ix.length / 3; t++) { faceOf.push(fo[t]); for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) tri.push(p[ix[t * 3 + k] * 3 + c]); } }
  const pos = Float32Array.from(tri), env = rotSetup(pos, { axis: 'z', flip: false, diameter: 26, stockRight: 0, stockLeft: 12, chuckD: 70, holderD: 16, accuracy: 0.2 });
  const P = env.pl.pos; let hole = null;
  for (const fi of new Set(faceOf)) {
    const ts = []; faceOf.forEach((f, t) => { if (f === fi) ts.push(t); });
    const T = new Float32Array(ts.length * 9); ts.forEach((t, i) => { for (let k = 0; k < 9; k++) T[i * 9 + k] = P[t * 9 + k]; });
    const h = radialHoleFromTris(T, env.xPartR, null, [0, 0, -1]);
    if (h && Math.abs(h.r - 3) < 0.02 && h.internal && (!hole || h.s1 > hole.s1)) hole = h;
  }
  ok(hole && hole.internal && near(hole.r, 3, 0.01), `Kolben: Bolzenbohrung erkannt – innen, Ø ${(2 * hole.r).toFixed(3)}, A ${hole.aDeg}°, Oberkante ${hole.s1.toFixed(2)}`);
  const op = Object.assign(defaultRotOp('rotThread', tmill), { thrMethod: 'radial', qHoles: [hole], qPreset: 'custom', qDiameter: 7, qPitch: 1, qLengthMode: 'value', qLength: 4, feed: 200, plunge: 100 });
  // volles Rundmaterial: Kernloch fehlt → Hinweis
  const r0 = await computeRotOp(env, op, tmill, env.map);
  ok(r0.warnings.some(w => /Kernloch .* ist noch nicht gebohrt/.test(w)), 'Bohrung noch nicht gebohrt: Hinweis „Kernloch“');
  // geschrupptes Teil (Rohteil = Modell): Gewinde in der Bohrung, Schneide außen auf dem Nenn-Ø 7
  const map = mapBefore(env, env.map, { pre: 0 });
  const r = await computeRotOp(env, op, tmill, map), th = cuts(r).filter(m => m.t === MOVE.THREAD);
  const cx = env.xPartR - hole.dx, rmax = Math.max(...th.map(m => Math.hypot(m.x - cx, m.y - hole.t))) + 2.25;
  ok(th.length > 50 && near(rmax, 3.5, 0.02) && !r.warnings.some(w => /Kernloch/.test(w)) && th.every(m => m.a === hole.aDeg), `Innengewinde M7 × 1: Schneide bis Ø ${(2 * rmax).toFixed(3)} (soll 7), kein Kernloch-Hinweis`);
  ok(Math.max(...th.map(m => m.z)) <= hole.s1 + 1.3 && Math.min(...th.map(m => m.z)) >= hole.s1 - 4 - 1.2, `Gewinde 4 mm ab Oberkante (Z ${Math.min(...th.map(m => m.z)).toFixed(2)} … ${Math.max(...th.map(m => m.z)).toFixed(2)})`);
}
console.log(fails ? `\n${fails} FEHLER` : '\nGewinde 4-Achs: alles bestanden.');
process.exit(fails ? 1 : 0);
