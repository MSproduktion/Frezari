// Postprozessor-Kern: wandelt Werkzeugwege in G-Code. Die maschinenspezifischen
// Teile stehen in Post-Definitionen (siehe posts.js). Eigene Posts können als
// JS-Datei mit derselben Struktur ergänzt werden.

import { STRIDE, MOVE, partDist } from './toolpath.js';

export function fmtNum(v, dec) {
  if (!isFinite(v)) v = 0;
  const p = Math.pow(10, dec);
  let r = Math.round(v * p) / p;
  if (Object.is(r, -0) || Math.abs(r) < 0.5 / p) r = 0;
  let s = r.toFixed(dec);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  return s;
}

class Writer {
  constructor(post, props) {
    this.post = post; this.props = props;
    this.lines = [];
    this.f = Object.assign({ decimals: 3, feedDecimals: 0, sep: ' ', lineNumbers: false, lineStep: 10 }, post.format || {});
    this.n = this.f.lineStart || 10;
    this.modal = { motion: null, x: null, y: null, z: null, f: null, a: null };
  }
  num(v, dec = this.f.decimals) { return fmtNum(v, dec); }
  // Koordinate (X/Y/Z/A/I/J): forceDecimal – immer mit Punkt („10.“, Fanuc/Haas lesen „X10“ sonst als 0,01 mm),
  // fixedDecimals – feste Nachkommastellen, signed – mit Vorzeichen („X+10.000“, Heidenhain)
  coord(v) {
    const f = this.f;
    let s = fmtNum(v, f.decimals);
    if (f.fixedDecimals) s = (+s).toFixed(f.decimals);
    else if (f.forceDecimal && !s.includes('.')) s += '.';
    if (f.signed && s[0] !== '-') s = '+' + s;
    return s;
  }
  line(...words) {
    const w = words.flat().filter(s => s !== null && s !== undefined && s !== '');
    if (!w.length) return;
    let s = w.join(this.f.sep);
    if (this.f.lineNumbers) {
      // höchstens 5 Stellen (Fanuc/Haas: N1 … N99999, größere Nummern lösen einen Alarm aus) – danach von vorn
      if (this.n > 99999) this.n = this.f.lineStep;
      s = 'N' + this.n + this.f.sep + s; this.n += this.f.lineStep;
    }
    this.lines.push(s);
  }
  raw(s) { this.lines.push(s); }
  comment(t) {
    if (this.post.noComments || this.props.comments === false) return;
    let txt = String(t).replace(/[()]/g, '').replace(/[^\x20-\x7E]/g, c => DE_MAP[c] || '');
    if (this.post.commentFilter) txt = this.post.commentFilter(txt);
    this.lines.push(this.post.commentStyle === 'semicolon' ? '; ' + txt : '(' + txt + ')');
  }
  resetModal() { const a = this.modal.a; this.modal = { motion: null, x: null, y: null, z: null, f: null, a }; }
  // Bewegung mit modaler Unterdrückung (a: Drehachse in Grad, optional)
  move(g, x, y, z, f, a = null) {
    const m = this.modal, w = [];
    // ungültige Koordinate nie still als 0 ausgeben (Z0 wäre im Material)
    for (const v of [x, y, z, a]) if (v !== null && v !== undefined && !Number.isFinite(v)) throw new Error('NC-Ausgabe abgebrochen: ungültige Koordinate (NaN) in einem Werkzeugweg – bitte neu berechnen.');
    const gs = 'G' + g;
    const xs = x === null ? null : this.coord(x), ys = y === null ? null : this.coord(y), zs = z === null ? null : this.coord(z);
    const as = a === null ? null : this.coord(a);
    const words = [];
    if (xs !== null && xs !== m.x) words.push('X' + xs);
    if (ys !== null && ys !== m.y) words.push('Y' + ys);
    if (zs !== null && zs !== m.z) words.push('Z' + zs);
    if (as !== null && as !== m.a) { words.push((this.rotLetter || 'A') + as); m.a = as; }
    if (!words.length) return;
    let fw = null;
    if (g !== 0) {
      // G93 (inverse Zeit): F = 1 / Minuten für diesen Satz – in jedem Satz und mit Nachkommastellen
      const fs = this.invTime ? fmtNum(f, 4) : this.num(f, this.f.feedDecimals);
      if (fs !== m.f || this.invTime) { fw = 'F' + fs; m.f = fs; }
    }
    // eigene Satzform (z. B. Heidenhain „L X+… R0 FMAX“)
    if (this.post.moveLine) this.post.moveLine(this, g, words, fw);
    else {
      if (gs !== m.motion || this.f.forceMotion) w.push(gs);
      w.push(...words);
      if (fw) w.push(fw);
      this.line(w);
    }
    m.motion = gs;
    if (xs !== null) m.x = xs; if (ys !== null) m.y = ys; if (zs !== null) m.z = zs;
  }
  // Kreisbogen: i, j relativ zum Startpunkt, cx, cy Mittelpunkt absolut (für Steuerungen mit Kreismittelpunkt CC)
  arc(cw, x, y, z, i, j, f, cx = null, cy = null) {
    const m = this.modal;
    const gs = cw ? 'G2' : 'G3';
    const xs = this.coord(x), ys = this.coord(y), zs = this.coord(z);
    let fw = null;
    const fs = this.num(f, this.f.feedDecimals);
    if (fs !== m.f) { fw = 'F' + fs; m.f = fs; }
    if (this.post.arcLine) this.post.arcLine(this, cw, { xs, ys, zs: zs !== m.z ? zs : null, cx: this.coord(cx), cy: this.coord(cy), fw });
    else {
      const w = [gs, 'X' + xs, 'Y' + ys];
      if (zs !== m.z) w.push('Z' + zs);
      w.push('I' + this.coord(i), 'J' + this.coord(j));
      if (fw) w.push(fw);
      this.line(w);
    }
    m.motion = gs; m.x = xs; m.y = ys; m.z = zs;
  }
}
const DE_MAP = { 'ä': 'ae', 'ö': 'oe', 'ü': 'ue', 'Ä': 'Ae', 'Ö': 'Oe', 'Ü': 'Ue', 'ß': 'ss', 'Ø': 'D', '°': 'deg', '²': '2', '³': '3', '–': '-', '…': '...' };

// Kreisbögen in einer Folge von XY-Punkten (konstantes Z) erkennen.
// pts: [{x,y,z}], liefert Liste von {type:'line'|'arc', ...}
// helix = false: nur ebene Bögen (Steuerungen ohne Schraubenlinie im Bogenbefehl)
export function fitArcs(pts, tol = 0.005, minPts = 5, helix = true) {
  const out = [];
  let i = 0;
  const n = pts.length;
  while (i < n - 1) {
    let best = null;
    if (n - i >= minPts) {
      let j = i + minPts - 1;
      let lastOk = null;
      while (j < n) {
        const c = circleFit(pts, i, j, tol, helix);
        if (!c) break;
        lastOk = { j, c };
        j++;
      }
      if (lastOk) best = lastOk;
    }
    if (best) {
      out.push({ type: 'arc', from: i, to: best.j, cx: best.c.cx, cy: best.c.cy, cw: best.c.cw });
      i = best.j;
    } else {
      out.push({ type: 'line', from: i, to: i + 1 });
      i++;
    }
  }
  return out;
}
function circleFit(p, i, j, tol, helix = true) {
  const a = p[i], b = p[(i + j) >> 1], c = p[j];
  const helical = Math.abs(a.z - c.z) > 1e-6;
  if (helical && !helix) return null;
  const ax = a.x, ay = a.y, bx = b.x, by = b.y, cx = c.x, cy = c.y;
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-12) return null;
  let ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
  let uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
  // Mittelpunkt auf die Mittelsenkrechte von Start/Ende legen -> Start- und Endradius exakt gleich
  {
    const mx = (ax + cx) / 2, my = (ay + cy) / 2, ex = cx - ax, ey = cy - ay, el = Math.hypot(ex, ey);
    if (el > 1e-9) { const nx = -ey / el, ny = ex / el, t = (ux - mx) * nx + (uy - my) * ny; ux = mx + nx * t; uy = my + ny * t; }
  }
  const r = Math.hypot(ax - ux, ay - uy);
  if (r > 500 || r < 0.05) return null;
  // Drehsinn und Gesamtwinkel prüfen
  const cross = (bx - ax) * (cy - by) - (by - ay) * (cx - bx);
  const cw = cross < 0;
  let sweep = 0, prevA = Math.atan2(ay - uy, ax - ux);
  const angs = [];
  for (let k = i + 1; k <= j; k++) {
    const q = p[k];
    if (Math.abs(Math.hypot(q.x - ux, q.y - uy) - r) > tol) return null;
    const ang = Math.atan2(q.y - uy, q.x - ux);
    let da = ang - prevA;
    while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    if ((cw && da > 1e-9) || (!cw && da < -1e-9)) return null;
    // Sehnenmitte muss auch auf dem Kreis liegen (keine groben Polygone)
    const mx = (q.x + p[k - 1].x) / 2, my = (q.y + p[k - 1].y) / 2;
    if (r - Math.hypot(mx - ux, my - uy) > tol) return null;
    sweep += Math.abs(da);
    angs.push(sweep);
    prevA = ang;
  }
  if (sweep > Math.PI * 0.99) return null;
  // Schraubenlinie: Z muss linear mit dem Drehwinkel laufen, sonst Z konstant
  for (let k = i + 1; k <= j; k++) {
    const zExp = helical ? a.z + (c.z - a.z) * angs[k - i - 1] / sweep : a.z;
    if (Math.abs(p[k].z - zExp) > Math.max(tol, 1e-6)) return null;
  }
  return { cx: ux, cy: uy, r, cw };
}

// job: { name, origin:[x,y,z], ops:[{ name, tool, moves, rpm, coolant, feed }], stock, units }
// Umkehrspiel (Spiel in Kugelumlaufspindel/Mutter): Kehrt eine Achse die Richtung um, läuft der Antrieb erst das Spiel ab,
// bevor sich der Tisch bewegt. Ausgleich wie bei LinuxCNC: Jede Achse fährt um ± Spiel/2 in ihrer Fahrtrichtung versetzt.
// Beim Richtungswechsel während des Fräsens muss der Versatz um das Spiel springen:
//  - runde Bahn (Kreis, Helix, Kurve – die Achse wird dort ohnehin langsam und kehrt um): Der Versatz läuft auf einem kurzen
//    Bahnstück um die Umkehrstelle mit (Länge etwa 10 × Spiel, je zur Hälfte davor und dahinter). Die Bahn knickt dabei nur
//    um wenige Grad, die Maschine fährt durch. Rest-Abweichung höchstens ein Viertel des Spiels (mind. 0,002 mm).
//    (Seit 14.11.2026 – vorher an jeder Umkehrstelle eine eigene 0,01-mm-Bewegung quer zur Bahn: die Maschine hielt in
//    jedem Kreis viermal an, 3465 Halte im Kolben-Programm.)
//  - scharfe Ecke (die Maschine bremst dort sowieso): wie bisher eine kurze Ausgleichsbewegung nur dieser Achse im Stand.
// Eilgänge nehmen das Spiel unterwegs mit. moves in Modellkoordinaten; st = Zustand über die Operationen hinweg
// ({ dir: [x, y, z], last }). Liefert neue Bewegungen, die Zahl der Halte (takeups) und der fließenden Ausgleiche (blends).
export function compensateBacklash(moves, bl, st) {
  const nAll = moves.length / STRIDE, out = [];
  if (!st.dir) st.dir = [0, 0, 0];
  const dir = st.dir, start = st.last || null;
  // Bewegungen mit Ort (ohne Verweilen/Drehzahl); idx[j] = Nummer in moves
  const idx = [];
  for (let k = 0; k < nAll; k++) { const t = moves[k * STRIDE]; if (t !== MOVE.DWELL && t !== MOVE.SPINDLE) idx.push(k); }
  const n = idx.length;
  const P = (j, a) => moves[idx[j] * STRIDE + 1 + a];
  const S = (j, a) => (j > 0 ? P(j - 1, a) : start ? start[a] : P(0, a));
  // Vorschubbewegung = nicht Eilgang und nicht die erste der Operation (dort gibt es keinen Halt, das Spiel wird mitgenommen)
  const feed = (j) => j > 0 && moves[idx[j] * STRIDE] !== MOVE.RAPID;
  const Lc = new Float64Array(n), L0 = new Float64Array(n), rLo = new Float64Array(n), rHi = new Float64Array(n);
  for (let j = 0, l = 0; j < n; j++) { L0[j] = l; if (feed(j)) l += Math.hypot(P(j, 0) - S(j, 0), P(j, 1) - S(j, 1), P(j, 2) - S(j, 2)); Lc[j] = l; }
  for (let j = 0, lo = 0; j < n; j++) { if (!feed(j)) lo = Lc[j]; rLo[j] = lo; }
  for (let j = n - 1, hi = n ? Lc[n - 1] : 0; j >= 0; j--) { if (!feed(j)) hi = L0[j]; rHi[j] = hi; }
  if (!start && n > 1) for (let a = 0; a < 3; a++) if (bl[a] > 0) { const d = P(1, a) - P(0, a); if (Math.abs(d) > 1e-6) dir[a] = d > 0 ? 1 : -1; }
  const dir0 = dir.slice();
  // Richtung je Achse nach jeder Bewegung und die Wechsel
  const D = [0, 1, 2].map(() => new Int8Array(n)), ev = [[], [], []];
  for (let j = 0; j < n; j++) for (let a = 0; a < 3; a++) {
    const d = (j > 0 || start) ? P(j, a) - S(j, a) : 0;
    if (Math.abs(d) > 1e-6 && bl[a] > 0) { const nd = d > 0 ? 1 : -1; if (nd !== dir[a]) { ev[a].push({ j, from: dir[a], to: nd, l: L0[j], kind: feed(j) ? 'step' : 'jump' }); dir[a] = nd; } }
    D[a][j] = dir[a];
  }
  // Bahnlänge ab der Umkehrstelle (Beginn von Bewegung j, rückwärts oder vorwärts), auf der die Achse a höchstens tol fährt
  const reach = (j, a, back, cap, a0, tol) => {
    let h = 0, q = back ? j - 1 : j;
    while (q >= 0 && q < n && feed(q) && h < cap) {
      const len = Lc[q] - L0[q], near = Math.abs((back ? P(q, a) : S(q, a)) - a0), far = Math.abs((back ? S(q, a) : P(q, a)) - a0);
      if (far > tol) return Math.min(cap, h + len * Math.max(0, (tol - near) / (far - near)));
      h += len; q += back ? -1 : 1;
    }
    return Math.min(cap, h);
  };
  // fließend oder im Stand? Fließend, wenn es um die Umkehrstelle ein Bahnstück gibt, auf dem die Achse selbst fast nicht
  // fährt (höchstens tol): runde Umkehr, oder die Achse steht vor bzw. nach der Ecke. Das Stück liegt dann auf der Seite,
  // auf der die Achse ruht – der Antrieb läuft das Spiel ab, während die anderen Achsen weiterfahren.
  const ramps = [[], [], []];
  for (let a = 0; a < 3; a++) {
    const b = bl[a], tol = Math.max(0.25 * b, 0.002), sMax = Math.max(10 * b, 0.03), E = ev[a];
    for (let i = 0; i < E.length; i++) {
      const e = E[i];
      if (e.kind !== 'step' || e.from === 0) continue;
      let lo = rLo[e.j], hi = rHi[e.j];
      const p = E[i - 1], q = E[i + 1];
      if (p) lo = Math.max(lo, p.ramp ? p.ramp.w1 : p.l);
      if (q && q.l < hi - 1e-9) hi = (e.l + q.l) / 2;
      const a0 = S(e.j, a);
      const h0m = reach(e.j, a, true, Math.min(sMax, e.l - lo), a0, tol), h1m = reach(e.j, a, false, Math.min(sMax, hi - e.l), a0, tol);
      const W = Math.min(sMax, h0m + h1m);
      if (W < 4 * b * 0.999 || W < 1e-4) continue;            // zu wenig Platz: der Knick wäre selbst ein Halt → im Stand
      const h0 = Math.min(h0m, Math.max(W / 2, W - h1m));
      e.kind = 'ramp'; e.ramp = { w0: e.l - h0, w1: e.l + (W - h0), from: e.from, to: e.to }; ramps[a].push(e.ramp);
    }
  }
  // Ausgabe
  const ptr = [0, 0, 0];
  const off = (a, l, j) => {
    const R = ramps[a];
    while (ptr[a] < R.length && R[ptr[a]].w1 <= l) ptr[a]++;
    const r = R[ptr[a]];
    if (r && l > r.w0 && l < r.w1) return (r.from + (r.to - r.from) * (l - r.w0) / (r.w1 - r.w0)) * bl[a] / 2;
    return D[a][j] * bl[a] / 2;
  };
  let takeups = 0, blends = 0, lastOff = dir0.map((d, a) => d * bl[a] / 2), j = 0;
  const emit = (t, x, y, z, f, c) => { out.push(t, x + c[0], y + c[1], z + c[2], f); lastOff = c; };
  const stepAt = [0, 1, 2].map(a => new Set(ev[a].filter(e => e.kind === 'step').map(e => e.j)));
  for (const R of ramps) blends += R.length;
  for (let k = 0; k < nAll; k++) {
    const b = k * STRIDE, t = moves[b], f = moves[b + 4];
    if (t === MOVE.DWELL || t === MOVE.SPINDLE) { out.push(t, moves[b + 1] + lastOff[0], moves[b + 2] + lastOff[1], moves[b + 3] + lastOff[2], f); continue; }
    const s0 = [S(j, 0), S(j, 1), S(j, 2)], p1 = [P(j, 0), P(j, 1), P(j, 2)];
    if (feed(j)) {
      // Ausgleich im Stand an der Stelle, an der die Richtung wechselt
      if (stepAt[0].has(j) || stepAt[1].has(j) || stepAt[2].has(j)) { emit(t, s0[0], s0[1], s0[2], f, [0, 1, 2].map(a => off(a, L0[j], j))); takeups++; }
      // Anfang und Ende eines fließenden Ausgleichs mitten in dieser Bewegung: dort teilen
      const cuts = [], len = Lc[j] - L0[j];
      for (let a = 0; a < 3; a++) for (let q = ptr[a]; q < ramps[a].length && ramps[a][q].w0 < Lc[j]; q++) for (const w of [ramps[a][q].w0, ramps[a][q].w1]) if (w > L0[j] + 0.004 && w < Lc[j] - 0.004) cuts.push(w);
      cuts.sort((u, v) => u - v);
      let lastCut = -1;
      for (const w of cuts) {
        if (w - lastCut < 0.002) continue;
        lastCut = w;
        const u = (w - L0[j]) / len;
        emit(t, s0[0] + (p1[0] - s0[0]) * u, s0[1] + (p1[1] - s0[1]) * u, s0[2] + (p1[2] - s0[2]) * u, f, [0, 1, 2].map(a => off(a, w, j)));
      }
    }
    emit(t, p1[0], p1[1], p1[2], f, [0, 1, 2].map(a => off(a, Lc[j], j)));
    j++;
  }
  if (n) st.last = [P(n - 1, 0), P(n - 1, 1), P(n - 1, 2)];
  return { moves: Float64Array.from(out), takeups, blends };
}

// Auto-Leveling (Oberfläche abtasten): Bereich aller Schnittbewegungen ab Nullpunkt und Rasterpunkte (Abstand
// höchstens etwa 10 mm, 3–9 je Richtung). Die Carvera tastet beim Start ab („Auto Leveling“ in der Steuerung).
export function levelingPlan(ops, origin = [0, 0, 0], margin = 1) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const op of ops) {
    const mv = op.moves;
    for (let k = 0; k < mv.length; k += STRIDE) {
      if (mv[k] === MOVE.RAPID || mv[k] === MOVE.SPINDLE || mv[k] === MOVE.DWELL) continue;
      const x = mv[k + 1] - origin[0], y = mv[k + 2] - origin[1];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  if (!Number.isFinite(x0)) return null;
  x0 -= margin; y0 -= margin; x1 += margin; y1 += margin;
  const w = x1 - x0, l = y1 - y0, pts = (d) => Math.max(3, Math.min(9, Math.ceil(d / 10) + 1));
  return { x0, y0, w, l, nx: pts(w), ny: pts(l) };
}

export function runPost(post, job, userProps = {}) {
  // leere Operationen (z. B. keine Bohrungen gefunden): weder Werkzeugwechsel noch Eintrag in der Werkzeugliste
  job = Object.assign({}, job, { ops: (job.ops || []).filter(op => op.moves && op.moves.length >= STRIDE) });
  const props = {};
  for (const p of post.props || []) props[p.id] = userProps[p.id] !== undefined ? userProps[p.id] : p.default;
  const w = new Writer(post, props);
  const warnings = [];
  const o = (job.origin || [0, 0, 0]).slice();
  // für alle Maschinen: Nullpunkt-Register (G54 … G59; nicht bei Steuerungen ohne, z. B. Heidenhain)
  const wcs = post.wcs === false ? null : (/^G5[4-9]$/.test(userProps.wcs) ? userProps.wcs : 'G54');
  const ctx = { job, props, warnings, w, wcs, fmt: (v, d) => w.num(v, d) };
  post.header?.(ctx);
  const notes = [];
  let prevTool = null, prevCoolant = 'off', spindle = null;
  // höchste Drehzahl: eigene Angabe der Maschine, sonst Vorgabe der Steuerung
  const maxRpm = +userProps.maxRpm > 0 ? +userProps.maxRpm : post.machine?.maxRpm || Infinity;
  const useArcs = props.arcs !== undefined ? !!props.arcs : !!post.arcs;
  // Drehachse (4. Achse): job.rotary = { letter, sign }; Werte je Operation so verschoben, dass sie bei 0–360° beginnen
  const rot = job.rotary || null;
  if (rot) w.rotLetter = rot.letter || 'A';
  let curA = null;
  // 4-Achs: X-Versatz der Maschine (Einstellung je Maschine, mm; Carvera Air: Teil kam 0,52 mm zu lang, 13.11.2026).
  // Alle X im Programm um den Wert verschoben (positiv = zum freien Ende hin), damit X0 wirklich an der Stirnseite liegt.
  const rotX = rot ? Math.max(-5, Math.min(5, +props.rotXOffset || 0)) : 0;
  if (rotX) { o[0] -= rotX; w.comment(`4-Achs X-Versatz ${fmtNum(rotX, 3)} mm - Einstellung der Maschine`); }
  // Umkehrspiel-Ausgleich (Einstellung je Maschine, mm)
  const bl = ['backlashX', 'backlashY', 'backlashZ'].map(k => Math.max(0, Math.min(1, +userProps[k] || 0)));
  const blOn = bl.some(v => v > 0), blState = {};
  let blTake = 0, blBlend = 0;
  if (blOn && rot) warnings.push('Umkehrspiel-Ausgleich gilt nur für 3-Achs-Programme – hier nicht angewendet.');
  if (blOn && !rot) w.comment(`Umkehrspiel-Ausgleich X${fmtNum(bl[0], 3)} Y${fmtNum(bl[1], 3)} Z${fmtNum(bl[2], 3)} mm`);
  // Laser: Lasermodus an (Carvera: M321, sonst M4 S0), Leistung als S an jeder Schnittbewegung, danach aus (M322 / M5)
  const sMax = +(userProps.laserSMax ?? props.laserSMax ?? post.laserSMax ?? 1000);
  let laserOn = false;
  const laserOff = () => { if (!laserOn) return; if (post.laserOff) post.laserOff(ctx); else w.line('M5'); laserOn = false; };
  for (let oi = 0; oi < job.ops.length; oi++) {
    const op = job.ops[oi];
    const tool = op.tool;
    if (tool.type === 'laser') {
      if (rot) { warnings.push(`${op.name}: Laser nur in der 3-Achs-Einrichtung – übersprungen.`); continue; }
      if (post.noLaser) { warnings.push(`${op.name}: Laser wird für diese Steuerung nicht ausgegeben – übersprungen.`); continue; }
      if (prevTool && prevTool.type !== 'laser') { post.spindleOff?.(ctx); spindle = null; }
      w.raw('');
      post.opStart?.(ctx, op, oi);
      if (!laserOn) { if (post.laserOn) post.laserOn(ctx, tool); else w.line('M4', 'S0'); laserOn = true; w.resetModal(); }
      const cool = op.coolant || 'off';
      if (cool !== prevCoolant) { post.coolant?.(ctx, cool); prevCoolant = cool; }
      const S = Math.round(Math.max(0, Math.min(100, +op.power || 0)) / 100 * sMax * 1000) / 1000, mv = op.moves, n = mv.length / STRIDE;
      for (let k = 0; k < n; k++) {
        const b = k * STRIDE, t = mv[b], x = mv[b + 1] - o[0], y = mv[b + 2] - o[1], z = mv[b + 3] - o[2], f = mv[b + 4];
        if (t === MOVE.RAPID || k === 0) { w.move(0, x, y, z); continue; }
        const nl = w.lines.length; w.move(1, x, y, z, f); if (w.lines.length > nl) w.lines[w.lines.length - 1] += ' S' + fmtNum(S, 3);
      }
      post.opEnd?.(ctx, op, oi);
      prevTool = tool;
      continue;
    }
    if (laserOn) { laserOff(); prevTool = null; }
    const toolChange = !prevTool || prevTool.number !== tool.number || prevTool.id !== tool.id;
    if (op.rpm > maxRpm) warnings.push(`${op.name}: Drehzahl ${op.rpm} über Maschinengrenze ${maxRpm} – begrenzt.`);
    const rpm = Math.min(op.rpm, maxRpm);
    if (toolChange && prevTool) { post.spindleOff?.(ctx); spindle = null; }
    w.raw('');
    post.opStart?.(ctx, op, oi);
    if (toolChange) {
      if (prevCoolant !== 'off') { post.coolant?.(ctx, 'off'); prevCoolant = 'off'; }
      // Klartext vor jedem Werkzeugwechsel: welcher Fräser, wie groß, wofür (wer in den Code oder auf die Steuerung schaut,
      // sieht sofort, warum gewechselt wird)
      w.comment(`Werkzeug T${tool.number}: ${tool.name || tool.typeName || tool.type} - D${fmtNum(+tool.diameter || 0, 3)} mm - fuer ${op.name}`);
      post.toolChange?.(ctx, tool, prevTool, op);
      w.resetModal();
    }
    if (toolChange || spindle !== rpm) { post.spindleOn?.(ctx, rpm, tool); spindle = rpm; }
    if (toolChange) post.afterToolChange?.(ctx, tool, op);
    const cool = op.coolant || 'off';
    if (cool !== prevCoolant) { post.coolant?.(ctx, cool); prevCoolant = cool; }
    // Bewegungen (mit Umkehrspiel-Ausgleich; nach einem Werkzeugwechsel ist die Lage der Achsen im Spiel unbekannt)
    if (toolChange) { blState.dir = [0, 0, 0]; blState.last = null; }
    let mv = op.moves;
    if (blOn && !rot) { const r = compensateBacklash(mv, bl, blState); mv = r.moves; blTake += r.takeups; blBlend += r.blends; }
    const n = mv.length / STRIDE;
    const AA = rot && op.A ? op.A : null, sgn = rot?.sign === -1 ? -1 : 1;
    const ash = AA && AA.length ? Math.floor(AA[0] / 360) * 360 : 0;
    const aOf = (q) => (AA ? sgn * (AA[q] - ash) : null);
    // 4-Achs simultan (A ändert sich bei einer Vorschubbewegung): Vorschub so ausgeben, dass die Spitze am Teil mit f fährt.
    //  - eigene Umrechnung der Steuerung (Carvera: Firmware rechnet F auf den XYZ-Weg mit Mindestbogen),
    //  - inverse Zeit G93 (LinuxCNC, Mach, GRBL, Fanuc, Haas, Sinumerik): F = 1 / Minuten je Satz, eindeutig auf jeder Steuerung,
    //  - sonst zeitgleicher Vorschub nach RS274: F gilt für den XYZ-Weg, bei reiner Drehung in °/min.
    // Ohne das gilt F nur für XYZ: bei kurzem XYZ-Weg und großer Drehung dreht A viel zu schnell (Spitze ein Vielfaches von f).
    let simul = false;
    if (AA) for (let q = 1; q < n; q++) { const t = mv[q * STRIDE]; if (t !== MOVE.RAPID && t !== MOVE.DWELL && t !== MOVE.SPINDLE && Math.abs(AA[q] - AA[q - 1]) > 1e-9) { simul = true; break; } }
    const rf = !simul ? null : post.rotaryFeed ? 'post' : post.inverseTime ? 'g93' : 'time';
    if (rf === 'time') { const wmsg = `${post.name}: 4-Achs simultan – Vorschub als zeitgleicher Vorschub ausgegeben (F gilt für den Weg in X/Y/Z, bei reiner Drehung in °/min). Bitte an der Steuerung prüfen.`; if (!warnings.includes(wmsg)) warnings.push(wmsg); }
    let first = true;
    let k = 0;
    while (k < n) {
      const b = k * STRIDE;
      const t = mv[b], x = mv[b + 1] - o[0], y = mv[b + 2] - o[1], z = mv[b + 3] - o[2], f = mv[b + 4];
      const a = aOf(k);
      if (first) {
        // Drehachse vorab in Stellung (sicher oben), dann XY in sicherer Höhe, dann Z
        if (AA && (curA === null || Math.abs(curA - a) > 1e-6)) {
          // vor dem Drehen ganz hoch (Maschinenkoordinaten), damit das Teil beim Drehen nirgends anstößt
          if (post.rotaryPosition) post.rotaryPosition(ctx, a); else { post.retract?.(ctx); w.line('G0', w.rotLetter + w.coord(a)); }
          w.modal.a = w.coord(a); w.resetModal();
        }
        if (AA) curA = a;
        post.firstMove?.(ctx, x, y, z);
        w.move(0, x, y, null); w.move(0, null, null, z);
        first = false; k++; continue;
      }
      if (AA) {
        // Drehachse mit: keine Bögen; Vorschub so ausgleichen, dass die Spitze am Teil (Weg d im Teilrahmen) mit f fährt
        if (t === MOVE.RAPID) w.move(0, x, y, z, null, a);
        else if (t === MOVE.DWELL) { if (post.dwell) post.dwell(ctx, f); else w.line('G4', 'P' + w.num(f, 3)); }
        else if (t === MOVE.SPINDLE) {
          // Drehzahlwechsel (z. B. Schlichtgang im gedrehten 3-Achs-Rahmen) – wie bei 3-Achs
          const r2 = Math.min(f, maxRpm);
          if (f > maxRpm) warnings.push(`${op.name}: Drehzahl ${f} über Maschinengrenze ${maxRpm} – begrenzt.`);
          if (r2 !== spindle) { if (post.spindleSpeed) post.spindleSpeed(ctx, r2); else w.line('S' + Math.round(r2), 'M3'); spindle = r2; }
        } else {
          const pb = (k - 1) * STRIDE, pa = aOf(k - 1), da = Math.abs(a - pa);
          const L = Math.hypot(mv[b + 1] - mv[pb + 1], mv[b + 2] - mv[pb + 2], mv[b + 3] - mv[pb + 3]);
          const d = partDist(mv[pb + 1], mv[pb + 2], mv[pb + 3], AA[k - 1], mv[b + 1], mv[b + 2], mv[b + 3], AA[k], (+tool.diameter || 0) / 2);
          let fo = f;
          if (rf === 'post') fo = post.rotaryFeed(ctx, f, L, da, Math.hypot(y, z), d);
          else if (rf === 'g93') {
            if (!w.invTime) { w.line('G93'); w.invTime = true; }
            fo = f / Math.max(d > 1e-9 ? d : L, 1e-6);
          } else if (rf === 'time' && d > 1e-9) fo = L > 1e-6 ? f * L / d : f * da / d;
          w.move(1, x, y, z, fo, a);
        }
        curA = a; k++; continue;
      }
      if (t === MOVE.RAPID) { w.move(0, x, y, z); k++; continue; }
      if (t === MOVE.DWELL) { if (post.dwell) post.dwell(ctx, f); else w.line('G4', 'P' + w.num(f, 3)); k++; continue; }
      if (t === MOVE.SPINDLE) {
        // Drehzahlwechsel in der Operation (z. B. Schlichtgang): bei laufender Spindel ändert M3 mit neuem S nur die Drehzahl
        const r2 = Math.min(f, maxRpm);
        if (f > maxRpm) warnings.push(`${op.name}: Drehzahl ${f} über Maschinengrenze ${maxRpm} – begrenzt.`);
        if (r2 !== spindle) { if (post.spindleSpeed) post.spindleSpeed(ctx, r2); else w.line('S' + Math.round(r2), 'M3'); spindle = r2; }
        k++; continue;
      }
      if (useArcs && (t === MOVE.CUT || t === MOVE.LINK || t === MOVE.RAMP || t === MOVE.THREAD || t === MOVE.LEAD)) {
        // zusammenhängende Folge gleicher Art und Vorschub sammeln
        let e = k;
        while (e + 1 < n && mv[(e + 1) * STRIDE] === t && mv[(e + 1) * STRIDE + 4] === f) e++;
        if (e - k >= 4) {
          const pts = [];
          const pb = (k - 1) * STRIDE;
          pts.push({ x: mv[pb + 1] - o[0], y: mv[pb + 2] - o[1], z: mv[pb + 3] - o[2] });
          for (let q = k; q <= e; q++) pts.push({ x: mv[q * STRIDE + 1] - o[0], y: mv[q * STRIDE + 2] - o[1], z: mv[q * STRIDE + 3] - o[2] });
          const segs = fitArcs(pts, props.arcTolerance || 0.005, 5, post.helix !== false);
          for (const s of segs) {
            const P = pts[s.to];
            if (s.type === 'arc') { const S0 = pts[s.from]; w.arc(s.cw, P.x, P.y, P.z, s.cx - S0.x, s.cy - S0.y, f, s.cx, s.cy); }
            else w.move(1, P.x, P.y, P.z, f);
          }
          k = e + 1; continue;
        }
      }
      w.move(1, x, y, z, f);
      k++;
    }
    if (w.invTime) { w.line('G94'); w.invTime = false; w.modal.f = null; }
    post.opEnd?.(ctx, op, oi);
    prevTool = tool;
  }
  laserOff();
  if (prevCoolant !== 'off') post.coolant?.(ctx, 'off');
  if (rotX) notes.push(`4-Achs X-Versatz ${fmtNum(rotX, 3)} mm: alle X im Programm um diesen Wert verschoben (einstellbar unter Einrichtung → Werkstück-Nullpunkt).`);
  if (blOn && !rot) notes.push(`Umkehrspiel ausgeglichen (X ${fmtNum(bl[0], 3)} · Y ${fmtNum(bl[1], 3)} · Z ${fmtNum(bl[2], 3)} mm): ${blTake + blBlend} Richtungswechsel, davon ${blBlend} fließend in der Bahn und ${blTake} mit kurzem Halt an Ecken.`);
  post.footer?.(ctx);
  const nl = post.lineEnd || '\n';
  // Nacharbeit der Steuerung (z. B. Heidenhain: alle Sätze ab 0 durchnummerieren, keine Leerzeilen)
  const lines = post.finish ? post.finish(w.lines, ctx) : w.lines;
  return { text: lines.join(nl) + nl, warnings, notes, ext: post.ext || 'nc' };
}
