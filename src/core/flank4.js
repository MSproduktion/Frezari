// 4-Achs „Flanken“ (Kugelfräser, Drehachse A um X): Schlichten der ganzen Fläche von Schaufeln, Stegen und Tragflächen.
//
// Bauweise: Das Modell wird in dichten Schnittlinien (Ringen) geschnitten – quer zur Achse (Ebenen x = const, für lange
// Blätter wie Propeller) oder auf Zylindern r = const (für radial stehende Schaufeln wie Impeller). Jeder Ring ist eine
// geschlossene Kontur um das Blatt. Er wird an seiner schärfsten Kante (Abströmkante) geöffnet und gleichmäßig abgetastet;
// die Ringe werden abwechselnd hin und zurück gefahren (Zickzack), so dass der Übergang zum nächsten Ring an der Kante liegt
// und nur ein kurzer Schritt entlang der Achse ist. Kugelmitte = Flächenpunkt + (R + Aufmaß) · Normale; an konvexen Kanten
// rollt die Kugel über die Kante (die Normale dreht auf der Stelle weiter).
//
// Die A-Achse wird nicht Punkt für Punkt gewählt (das gibt Zacken), sondern als ganzer Verlauf je Ring: Dynamische
// Programmierung über die erlaubten Winkel (Fräser stößt nirgends an, auch Schaft und Spannmutter nicht) mit den Kosten
// „weg von der Flächennormalen + gewünschte Neigung“ und „Winkeländerung je Weg“ – das ergibt einen glatten Verlauf, der
// nur dort von der Normalen abweicht, wo es nötig ist (Nachbarschaufel, Nabe, Kante).
import { NEG } from './grid.js';
import { MOVE } from './toolpath.js';
import { ToolBody, toolBodyParts, erodedParts, Moves } from './rotary.js';

const TAU = Math.PI * 2, D2R = Math.PI / 180, R2D = 180 / Math.PI;
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// ---------------------------------------------------------------------------
// Netz vorbereiten: gemeinsame Ecken (exakt gleiche Koordinaten) bekommen eine Nummer – so findet das Verketten der
// Schnittkanten ohne Rundungsfehler zusammen. Normalen nach außen (bei umgekehrter Umlaufrichtung wird gedreht).
export function prepMesh(pos) {
  const nt = (pos.length / 9) | 0, vid = new Int32Array(nt * 3), ids = new Map(), TN = new Float64Array(nt * 3);
  for (let t = 0; t < nt * 3; t++) {
    const k = pos[3 * t] + ',' + pos[3 * t + 1] + ',' + pos[3 * t + 2];
    let id = ids.get(k); if (id === undefined) ids.set(k, id = ids.size);
    vid[t] = id;
  }
  let vol = 0;
  for (let t = 0; t < nt; t++) {
    const o = t * 9, ax = pos[o], ay = pos[o + 1], az = pos[o + 2], bx = pos[o + 3] - ax, by = pos[o + 4] - ay, bz = pos[o + 5] - az, cx = pos[o + 6] - ax, cy = pos[o + 7] - ay, cz = pos[o + 8] - az;
    const nx = by * cz - bz * cy, ny = bz * cx - bx * cz, nz = bx * cy - by * cx, l = Math.hypot(nx, ny, nz);
    if (l > 1e-14) { TN[3 * t] = nx / l; TN[3 * t + 1] = ny / l; TN[3 * t + 2] = nz / l; }
    vol += (ax * (pos[o + 4] * pos[o + 8] - pos[o + 5] * pos[o + 7]) + pos[o + 1] * (pos[o + 5] * pos[o + 6] - pos[o + 3] * pos[o + 8]) + pos[o + 2] * (pos[o + 3] * pos[o + 7] - pos[o + 4] * pos[o + 6])) / 6;
  }
  const xlo = new Float32Array(nt), xhi = new Float32Array(nt), rlo = new Float32Array(nt), rhi = new Float32Array(nt);
  for (let t = 0; t < nt; t++) {
    const o = t * 9, x0 = pos[o], x1 = pos[o + 3], x2 = pos[o + 6], q0 = pos[o + 1] ** 2 + pos[o + 2] ** 2, q1 = pos[o + 4] ** 2 + pos[o + 5] ** 2, q2 = pos[o + 7] ** 2 + pos[o + 8] ** 2;
    xlo[t] = Math.min(x0, x1, x2); xhi[t] = Math.max(x0, x1, x2); rlo[t] = Math.min(q0, q1, q2); rhi[t] = Math.max(q0, q1, q2);
  }
  const flipped = vol < 0;
  if (flipped) for (let i = 0; i < TN.length; i++) TN[i] = -TN[i];
  return { pos, nt, vid, nv: ids.size, TN, flipped, xlo, xhi, rlo, rhi };
}

// Schnitt des Netzes mit einer Fläche: f(Index in pos) liefert die vorzeichenbehaftete Lage der Ecke, cut(i, j, fi, fj) den
// Schnittpunkt auf der Kante i–j. Ergebnis: Linien { pts (n+1), segN (n Normalen), closed }.
function sections(M, f, cut, skip) {
  const { pos, nt, vid, TN } = M, segs = [], cache = new Map(), K = M.nv + 1;
  for (let t = 0; t < nt; t++) {
    if (skip && skip(t)) continue;   // Dreieck liegt ganz auf einer Seite (Vorfilter über den Wertebereich)
    const o = t * 9, f0 = f(o), f1 = f(o + 3), f2 = f(o + 6), n0 = f0 < 0, n1 = f1 < 0, n2 = f2 < 0;
    if (n0 === n1 && n1 === n2) continue;
    if (TN[3 * t] === 0 && TN[3 * t + 1] === 0 && TN[3 * t + 2] === 0) continue;
    const fs = [f0, f1, f2], ng = [n0, n1, n2], pts = [], keys = [];
    for (let e = 0; e < 3; e++) {
      const u = e, v = (e + 1) % 3;
      if (ng[u] === ng[v]) continue;
      const a = vid[3 * t + u], b = vid[3 * t + v], key = a < b ? a * K + b : b * K + a;
      let p = cache.get(key);
      if (!p) { p = a < b ? cut(o + 3 * u, o + 3 * v, fs[u], fs[v]) : cut(o + 3 * v, o + 3 * u, fs[v], fs[u]); cache.set(key, p); }
      pts.push(p); keys.push(key);
    }
    if (pts.length === 2) segs.push({ a: pts[0], b: pts[1], ka: keys[0], kb: keys[1], n: [TN[3 * t], TN[3 * t + 1], TN[3 * t + 2]] });
  }
  const ends = new Map();
  for (let i = 0; i < segs.length; i++) {
    const g = segs[i];
    let la = ends.get(g.ka); if (!la) ends.set(g.ka, la = []); la.push(i);
    let lb = ends.get(g.kb); if (!lb) ends.set(g.kb, lb = []); lb.push(i);
  }
  const used = new Uint8Array(segs.length), loops = [];
  for (let i0 = 0; i0 < segs.length; i0++) {
    if (used[i0]) continue;
    used[i0] = 1;
    const pts = [segs[i0].a, segs[i0].b], segN = [segs[i0].n], bp = [], bn = [];
    let kStart = segs[i0].ka, kEnd = segs[i0].kb;
    for (const dir of [1, -1]) {
      for (let guard = 0; guard < segs.length; guard++) {
        const kCur = dir > 0 ? kEnd : kStart, list = ends.get(kCur);
        if (!list) break;
        let cand = -1;
        for (let q = 0; q < list.length; q++) if (!used[list[q]]) { cand = list[q]; break; }
        if (cand < 0) break;
        used[cand] = 1;
        const g = segs[cand], fwd = g.ka === kCur, nx = fwd ? g.b : g.a, kNx = fwd ? g.kb : g.ka;
        if (dir > 0) { pts.push(nx); segN.push(g.n); kEnd = kNx; } else { bp.push(nx); bn.push(g.n); kStart = kNx; }
      }
    }
    if (bp.length) { bp.reverse(); bn.reverse(); pts.unshift(...bp); segN.unshift(...bn); }
    loops.push({ pts, segN, closed: pts.length > 3 && kStart === kEnd });
  }
  return loops;
}

// Ebene x = xc
export function planeSections(M, xc) {
  const p = M.pos;
  return sections(M, (i) => p[i] - xc, (i, j, fi, fj) => {
    const u = fi / (fi - fj);
    return [p[i] + (p[j] - p[i]) * u, p[i + 1] + (p[j + 1] - p[i + 1]) * u, p[i + 2] + (p[j + 2] - p[i + 2]) * u];
  }, (t) => xc < M.xlo[t] || xc > M.xhi[t]);
}
// Zylinder um die X-Achse mit Radius r (exakte quadratische Lösung y(m)² + z(m)² = r²)
export function cylSections(M, r) {
  const p = M.pos, r2 = r * r;
  return sections(M, (i) => p[i + 1] * p[i + 1] + p[i + 2] * p[i + 2] - r2, (i, j, si) => {
    const y0 = p[i + 1], z0 = p[i + 2], dy = p[j + 1] - y0, dz = p[j + 2] - z0, A = dy * dy + dz * dz, B = y0 * dy + z0 * dz;
    let m = 0.5;
    if (A > 1e-18) { const sq = Math.sqrt(Math.max(0, B * B - A * si)); m = Math.max(0, Math.min(1, (si < 0 ? -B + sq : -B - sq) / A)); }
    return [p[i] + (p[j] - p[i]) * m, y0 + dy * m, z0 + dz * m];
  }, (t) => r2 < M.rlo[t] || r2 > M.rhi[t]);
}

// ---------------------------------------------------------------------------
// Kontur → geordnete Abtastpunkte [x, y, z, n, fan] ab der Startkante, mit Rollen über konvexe Kanten.
const CORNER = 20 * D2R, FAN_STEP = 5 * D2R, SPARSE = 1.3;
function slerp(a, b, t) {
  const c = Math.max(-1, Math.min(1, dot3(a, b))), th = Math.acos(c);
  if (th < 1e-6) return a;
  const s = Math.sin(th), w0 = Math.sin((1 - t) * th) / s, w1 = Math.sin(t * th) / s;
  return unit3([a[0] * w0 + b[0] * w1, a[1] * w0 + b[1] * w1, a[2] * w0 + b[2] * w1]);
}
// Kontur geordnet: Umlaufsinn vereinheitlichen, geschlossene Linien an der schärfsten Kante öffnen (nahe `hint`, wenn
// mehrere gleich scharf sind), `reverse` = andersherum fahren. Liefert { pts, segN } (erster Punkt = Startkante).
export function orderLoop(L, area, hint, reverse) {
  let pts = L.pts.slice(), segN = L.segN.slice();
  if (area < 0) { pts.reverse(); segN.reverse(); }
  const M = segN.length;
  let startK = 0;
  if (L.closed && M > 3) {
    const turn = new Float64Array(M);
    let tmax = 0;
    for (let k = 0; k < M; k++) {
      const n0 = segN[(k - 1 + M) % M], n1 = segN[k], nx = [pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1], pts[k + 1][2] - pts[k][2]];
      turn[k] = dot3(nx, n0) <= 0 ? Math.acos(Math.max(-1, Math.min(1, dot3(n0, n1)))) : 0;   // nur konvexe Kanten (an konkaven rollt der Fräser nicht)
      if (turn[k] > tmax) tmax = turn[k];
    }
    const thr = hint ? Math.max(tmax * 0.5, 25 * D2R) : Math.max(tmax - 8 * D2R, 30 * D2R);   // mit Vorgänger: die Naht bleibt an derselben Kante
    let best = -1, bd = Infinity;
    for (let k = 0; k < M; k++) {
      if (turn[k] < thr) continue;
      const d = hint ? dist3(pts[k], hint) : -turn[k];
      if (d < bd) { bd = d; best = k; }
    }
    if (best < 0) {   // keine scharfe Kante: Punkt nahe am Startpunkt des Rings davor
      for (let k = 0; k < M; k++) { const d = hint ? dist3(pts[k], hint) : k; if (d < bd) { bd = d; best = k; } }
    }
    startK = best;
    pts = [...pts.slice(startK, M), ...pts.slice(0, startK), pts[startK]];
    segN = [...segN.slice(startK), ...segN.slice(0, startK)];
  }
  if (reverse) { pts.reverse(); segN.reverse(); }
  return { pts, segN, closed: L.closed };
}

// Abtastung: gleichmäßig nach Bogenlänge (Abstand ds), dichter nur, wo sich die Normale schnell dreht (höchstens maxTurn je
// Schritt). An konvexen Kanten bleibt der Punkt stehen und die Normale dreht weiter (Rollen), an konkaven Kanten fehlt der
// Eckpunkt. Normalen: Phong (zwischen den Eckennormalen gemischt), damit sie nicht von Dreieck zu Dreieck springen.
export function sampleLoop(O, ds, maxTurnDeg = 3) {
  const { pts, segN } = O, M = segN.length;
  if (M < 1) return [];
  const len = new Float64Array(M), cum = new Float64Array(M + 1);
  for (let k = 0; k < M; k++) { len[k] = dist3(pts[k], pts[k + 1]); cum[k + 1] = cum[k] + len[k]; }
  const startN = new Array(M), endN = new Array(M), corner = new Uint8Array(M + 1);   // corner: 1 konvex, 2 konkav
  startN[0] = segN[0]; endN[M - 1] = segN[M - 1];
  for (let k = 1; k < M; k++) {
    const a = segN[k - 1], b = segN[k], th = Math.acos(Math.max(-1, Math.min(1, dot3(a, b))));
    if (th > CORNER) {
      endN[k - 1] = a; startN[k] = b;
      const nx = [pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1], pts[k + 1][2] - pts[k][2]];
      corner[k] = dot3(nx, a) <= 0 ? 1 : 2;
    } else {
      const la = len[k - 1] || 1e-9, lb = len[k] || 1e-9;
      const vn = unit3([a[0] * la + b[0] * lb, a[1] * la + b[1] * lb, a[2] * la + b[2] * lb]);
      endN[k - 1] = vn; startN[k] = vn;
    }
  }
  const out = [];
  const emit = (p, n, fan) => out.push([p[0], p[1], p[2], n, !!fan]);
  const at = (j, u) => {   // Punkt und Normale im Segment j bei Anteil u
    const p0 = pts[j], p1 = pts[j + 1], a = startN[j], b = endN[j];
    return [[p0[0] + (p1[0] - p0[0]) * u, p0[1] + (p1[1] - p0[1]) * u, p0[2] + (p1[2] - p0[2]) * u], unit3([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u])];
  };
  const fan = (k) => {
    const p = pts[k], a = endN[k - 1], b = startN[k], th = Math.acos(Math.max(-1, Math.min(1, dot3(a, b)))), ns = Math.max(1, Math.ceil(th / FAN_STEP));
    emit(p, a);
    for (let s = 1; s < ns; s++) emit(p, slerp(a, b, s / ns), true);
    emit(p, b);
  };
  // Stücke zwischen Ecken (und den Enden)
  const brk = [0]; for (let k = 1; k < M; k++) if (corner[k]) brk.push(k); brk.push(M);
  for (let bi = 0; bi + 1 < brk.length; bi++) {
    const k0 = brk[bi], k1 = brk[bi + 1], s0 = cum[k0], Lp = cum[k1] - s0;
    if (bi === 0) emit(pts[0], startN[0]); else if (corner[k0] === 1) fan(k0);
    let s = 0, j = k0, step = ds;
    while (true) {
      while (j < k1 - 1 && s0 + s >= cum[j + 1]) j++;
      const th = Math.acos(Math.max(-1, Math.min(1, dot3(startN[j], endN[j])))), rate = th / (len[j] || 1e-9);
      step = Math.min(ds * SPARSE, rate > 1e-9 ? maxTurnDeg * D2R / rate : ds * SPARSE);   // gerade Stücke dünner, Kurven wie bisher
      step = Math.max(step, ds * 0.15);
      if (!Number.isFinite(Lp) || s + step >= Lp - 0.35 * Math.min(step, ds * SPARSE)) break;
      s += step;
      while (j < k1 - 1 && s0 + s >= cum[j + 1]) j++;
      const u = len[j] > 1e-12 ? (s0 + s - cum[j]) / len[j] : 0, [p, n] = at(j, Math.max(0, Math.min(1, u)));
      emit(p, n);
    }
    if (bi === brk.length - 2) emit(pts[M], endN[M - 1]);   // Ende der Kontur
  }
  // Rauschen der Dreiecksnormalen glätten (die Kugelmitte folgt ihnen 1 : R): wenige Durchgänge, an Kanten und Rollpunkten
  // nicht, höchstens 3° Abweichung vom Original – die Kugel berührt dann nur etwas seitlich, der Abstand zur Fläche bleibt
  const nS = out.length;
  if (nS > 4) {
    let cur = out.map(o => o[3]);
    const orig = cur;
    for (let pass = 0; pass < 6; pass++) {
      const nx = cur.slice();
      for (let k = 1; k < nS - 1; k++) {
        if (out[k][4] || out[k - 1][4] || out[k + 1][4]) continue;
        const a = cur[k - 1], b = cur[k], c = cur[k + 1];
        if (dot3(a, b) < 0.94 || dot3(b, c) < 0.94) continue;   // Ecke (> 20°): nicht verwischen
        const v = unit3([a[0] + 2 * b[0] + c[0], a[1] + 2 * b[1] + c[1], a[2] + 2 * b[2] + c[2]]);
        nx[k] = dot3(v, orig[k]) > 0.9986 ? v : orig[k];   // > 3° vom Original: lassen
      }
      cur = nx;
    }
    for (let k = 0; k < nS; k++) out[k][3] = cur[k];
  }
  return out;
}

// Geschlossener Ring im gleichen Umlaufsinn: Am Ende (= Naht an der Kante) rollt die Kugel um die Kante weiter bis zur
// Normalen am Anfang des nächsten Rings (bzw. des eigenen) – so liegt der Fräser schon auf der richtigen Seite (keine Wende,
// kein Abheben). Die Normalen der Dreiecke direkt an der Kante stehen oft etwas zurück (Ende) bzw. schießen über (Anfang):
// dann ab der Normalen davor bzw. bis zur Normalen danach – sonst pendelt A an der Naht.
const angN = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot3(a, b))));
export function seamEnds(seq) {
  const n = seq.length;
  if (n < 12 || dist3(seq[0], seq[n - 1]) > 1e-6) return seq;
  const K = 6, set = (i, nn) => { const p = seq[i]; seq[i] = [p[0], p[1], p[2], nn, p[4]]; };
  // Ende: zur Kante hin nähert sich die Normale der am Anfang (oder bleibt) – zurückstehende übernehmen die davor
  const s0 = seq[0][3];
  for (let i = n - K; i < n - 1; i++) if (angN(seq[i + 1][3], s0) > angN(seq[i][3], s0) && angN(seq[i + 1][3], seq[i][3]) < 30 * D2R) set(i + 1, seq[i][3]);
  // Anfang: von der Kante weg entfernt sich die Normale von der am Ende – überschießende übernehmen die danach
  const e = seq[n - 1][3];
  for (let i = K; i > 0; i--) if (angN(e, seq[i - 1][3]) > angN(e, seq[i][3]) && angN(seq[i - 1][3], seq[i][3]) < 30 * D2R) set(i - 1, seq[i][3]);
  return seq;
}
export function rollToStart(seq, target = null) {
  const e = seq[seq.length - 1];
  if (seq.length < 4 || dist3(e, seq[0]) > 1e-6) return seq;
  const tn = target || seq[0][3], th = angN(e[3], tn);
  if (th < 2 * D2R || th > 175 * D2R) return seq;
  const ns = Math.max(1, Math.ceil(th / FAN_STEP));
  for (let k = 1; k <= ns; k++) seq.push([e[0], e[1], e[2], k < ns ? slerp(e[3], tn, k / ns) : tn, k < ns]);
  return seq;
}

// Spirale: Ring a geht in einem Umlauf stetig in Ring b über (gleiche Naht, gleicher Umlaufsinn). Zu jedem Punkt von a
// gehört der Punkt von b mit der nächsten Kugelmitte (nur vorwärts gesucht, so bleibt die Reihenfolge); die Mitte beim
// Bruchteil u des Umlaufs ist (1 − u) · a + u · b. Die Zuordnung nach dem nächsten Nachbarn hält Kanten und Schaufeln
// beieinander, auch wenn sich die Ringe von Schnitt zu Schnitt verschieben (verdrehte Schaufeln). Wo die Mischung ins
// Modell ragt, hebt das Absenken den Fräser an – die Fläche wird nicht verletzt.
export function blendLoops(a, b, off) {
  const ctr = (S) => S.map(s => [s[0] + s[3][0] * off, s[1] + s[3][1] * off, s[2] + s[3][2] * off]);
  const ca = ctr(a), cb = ctr(b), na = a.length, nb = b.length;
  const t = new Float64Array(na); for (let i = 1; i < na; i++) t[i] = t[i - 1] + dist3(ca[i - 1], ca[i]);
  const tot = t[na - 1] || 1, out = [];
  let j = 0;
  for (let i = 0; i < na; i++) {
    if (i === na - 1) j = nb - 1;
    else {   // vorwärts suchen, solange es näher wird (mit etwas Spielraum über kleine Buckel)
      let best = j, bd = dist3(ca[i], cb[j]);
      for (let q = j + 1, worse = 0; q < nb - 1 && worse < 12; q++) { const d = dist3(ca[i], cb[q]); if (d < bd) { bd = d; best = q; worse = 0; } else worse++; }
      j = best;
    }
    const u = t[i] / tot, A = a[i], B = b[j];
    const n = unit3([A[3][0] * (1 - u) + B[3][0] * u, A[3][1] * (1 - u) + B[3][1] * u, A[3][2] * (1 - u) + B[3][2] * u]);
    const c = [ca[i][0] * (1 - u) + cb[j][0] * u, ca[i][1] * (1 - u) + cb[j][1] * u, ca[i][2] * (1 - u) + cb[j][2] * u];
    out.push([c[0] - n[0] * off, c[1] - n[1] * off, c[2] - n[2] * off, n, u < 0.5 ? A[4] : B[4]]);
  }
  return out;
}

// Teile einer Schnittlinie mit Radius ≥ rCap (die Kopfkante einer radialen Schaufel): offene Linien von Flanke über die Kante
// zur anderen Flanke, alle im gleichen Umlaufsinn um die Achse
export function clipTop(L, rCap, minLen = 0.3) {
  const n = L.segN.length, rad = (p) => Math.hypot(p[1], p[2]), out = [];
  let start = 0;
  if (L.closed) { start = -1; for (let k = 0; k < n; k++) if (rad(L.pts[k]) < rCap) { start = k; break; } }
  const lerp = (p, q, u) => [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u, p[2] + (q[2] - p[2]) * u];
  const run = start < 0 ? { pts: [L.pts[0]], segN: [] } : null;
  let cur = run;
  const total = start < 0 ? n : (L.closed ? n : n);
  for (let j = 0; j < total; j++) {
    const k = start < 0 ? j : (L.closed ? (start + j) % n : j), p0 = L.pts[k], p1 = L.pts[k + 1], r0 = rad(p0), r1 = rad(p1), in0 = r0 >= rCap, in1 = r1 >= rCap, nn = L.segN[k];
    if (in0 && in1) { if (!cur) cur = { pts: [p0], segN: [] }; cur.pts.push(p1); cur.segN.push(nn); }
    else if (in0 && !in1) { if (!cur) cur = { pts: [p0], segN: [] }; cur.pts.push(lerp(p0, p1, (r0 - rCap) / (r0 - r1))); cur.segN.push(nn); out.push(cur); cur = null; }
    else if (!in0 && in1) { cur = { pts: [lerp(p0, p1, (rCap - r0) / (r1 - r0))], segN: [] }; cur.pts.push(p1); cur.segN.push(nn); }
  }
  if (cur) out.push(cur);
  const res = [];
  for (const c of out) {
    let len = 0; for (let i = 0; i + 1 < c.pts.length; i++) len += dist3(c.pts[i], c.pts[i + 1]);
    if (c.segN.length < 1 || len < minLen) continue;
    const a0 = Math.atan2(c.pts[0][2], c.pts[0][1]), a1 = Math.atan2(c.pts[c.pts.length - 1][2], c.pts[c.pts.length - 1][1]);
    if (((a1 - a0 + Math.PI * 3) % TAU) - Math.PI < 0) { c.pts.reverse(); c.segN.reverse(); }
    res.push({ pts: c.pts, segN: c.segN, closed: false });
  }
  return res;
}

// Schaufeln an Nabe oder Rückscheibe (Verdichterrad): Der Zylinderschnitt ist dann ein einziger Ring um die Achse – er
// läuft von Schaufel zu Schaufel über Nabe bzw. Rückscheibe. Diese Stücke (Drehfläche: Normale ohne Anteil um die Achse,
// länger als minLen) werden herausgeschnitten; übrig bleibt je Schaufel eine offene Linie vom Fuß um die freie Kante
// (Eintrittskante bzw. Kopf) zurück zum Fuß. Ringe, die nicht um die Achse laufen (freie Schaufel), bleiben, wie sie sind.
const loopSpan = (L) => { const a = L.pts.map(p => Math.atan2(p[2], p[1])).sort((u, v) => u - v); let gap = 0; for (let i = 1; i < a.length; i++) gap = Math.max(gap, a[i] - a[i - 1]); return TAU - Math.max(gap, a[0] + TAU - a[a.length - 1]); };
export function splitAtRoot(L, minLen = 2.5) {
  if (!L.closed || L.segN.length < 4 || loopSpan(L) < Math.PI) return [L];
  const n = L.segN.length, root = new Uint8Array(n);
  for (let k = 0; k < n; k++) {
    const p = L.pts[k], q = L.pts[k + 1], y = (p[1] + q[1]) / 2, z = (p[2] + q[2]) / 2, r = Math.hypot(y, z) || 1, nn = L.segN[k];
    root[k] = Math.abs((-z * nn[1] + y * nn[2]) / r) < 0.12 ? 1 : 0;   // Normale ohne Anteil um die Achse: Nabe, Scheibe, Stirn (schräge Schaufeln im Eintritt haben noch ≥ 0,2)
  }
  // nur lange Stücke zählen (kurze sind Kanten der Schaufel, z. B. die Rundung der Eintrittskante)
  const cut = new Uint8Array(n);
  let any = false;
  for (let k = 0; k < n; k++) {
    if (!root[k] || (k > 0 && root[k - 1]) || (k === 0 && root[n - 1])) continue;
    let len = 0, j = k, c = 0;
    while (root[j % n] && c < n) { len += dist3(L.pts[j % n], L.pts[j % n + 1]); j++; c++; }
    if (len >= minLen) { for (let i = k; i < k + c; i++) cut[i % n] = 1; any = true; }
  }
  if (root.every(v => v)) return [];   // ganz auf einer Drehfläche (Bohrung, Rand der Scheibe): keine Flanke
  if (!any) return [L];
  let s0 = 0; while (!cut[s0]) s0++;   // Anfang: erstes Stück nach einem Schnitt
  const out = [];
  let cur = null;
  for (let j = 1; j <= n; j++) {
    const k = (s0 + j) % n;
    if (cut[k]) { if (cur) { out.push(cur); cur = null; } continue; }
    if (!cur) cur = { pts: [L.pts[k]], segN: [], closed: false, root: true };
    cur.pts.push(L.pts[k + 1]); cur.segN.push(L.segN[k]);
  }
  if (cur) out.push(cur);
  return out.filter(c => { let len = 0; for (let i = 0; i + 1 < c.pts.length; i++) len += dist3(c.pts[i], c.pts[i + 1]); return len >= 1 && c.segN.length >= 3; });
}
// Radiusbereich der Schaufeln, wenn sie an Nabe/Rückscheibe hängen (autoFlankRange findet dort keine getrennten Ringe):
// von außen nach innen, solange der Zylinderschnitt nach dem Trennen am Fuß mindestens zwei Schaufeln ergibt.
export function autoRootRange(M, rmax, R = 0.5) {
  const rTop = Math.max(0, rmax - 0.05);
  let rLow = null;
  for (let r = rTop; r > 0.5; r -= 0.25) {
    const pcs = cylSections(M, r).filter(l => l.pts.length >= 4).flatMap(l => splitAtRoot(l));
    if (pcs.length >= 2 && pcs.every(l => loopSpan(l) < Math.PI)) rLow = r; else if (rLow !== null) break;
  }
  return rLow === null ? null : { rTop, rBot: Math.min(rTop, rLow + Math.max(0.5, R * 0.65)) };
}

// Schichten über der Nabe (Verdichterrad, Schaufeln an Nabe und Rückscheibe): Die Nabe im Meridianschnitt (x, r) ist je
// X-Scheibe der kleinste Außenradius über alle Winkel – zwischen den Schaufeln liegt dort die Nabe, an der Rückscheibe deren
// Vorderseite (Sprung im Verlauf). Jede Fläche gleichen Abstands zur Nabe schneidet jede Schaufel in einem geschlossenen Ring
// (Vorderkante – Seite – Hinterkante – Seite) und berührt Nabe und Scheibe nicht.
export function hubProfile(M, step = 0.1, nb = 360) {
  const pos = M.pos;
  let xa = Infinity, xb = -Infinity; for (let i = 0; i < pos.length; i += 3) { if (pos[i] < xa) xa = pos[i]; if (pos[i] > xb) xb = pos[i]; }
  const prof = [];
  for (let x = xa + step / 2; x < xb; x += step) {
    const mx = new Float64Array(nb).fill(-1);
    for (const L of planeSections(M, x)) for (let i = 0; i + 1 < L.pts.length; i++) {
      const p = L.pts[i], q = L.pts[i + 1], n = Math.max(1, Math.ceil(dist3(p, q) / 0.05));
      for (let k = 0; k <= n; k++) {
        const y = p[1] + (q[1] - p[1]) * k / n, z = p[2] + (q[2] - p[2]) * k / n, b = Math.floor(((Math.atan2(z, y) + TAU) % TAU) / TAU * nb) % nb, r = Math.hypot(y, z);
        if (r > mx[b]) mx[b] = r;
      }
    }
    let h = Infinity, full = 0; for (let b = 0; b < nb; b++) if (mx[b] >= 0) { full++; if (mx[b] < h) h = mx[b]; }
    if (full >= 0.9 * nb) prof.push([x, h, mx]);   // rundum Material: hier gibt es eine Nabe (mx: Außenradius je Winkel)
  }
  return prof;
}
// Grund zwischen den Schaufeln (Nabe, Vorderseite der Rückscheibe) als Bahnen: Stationen im Abstand dr entlang des
// Nabenverlaufs (Meridian), je Station Bögen um die Achse, wo keine Schaufel steht. Bögen gleicher Lücke (Kanal zwischen
// zwei Schaufeln) über die Stationen zu einer Spur verkettet – so fährt der Fräser je Kanal im Zickzack quer über den Grund.
// Ergebnis wie die Schaufelspuren: [{ ang, items: [{ lv, L: { pts, segN, closed }, area, floor }] }]
export function hubFloorTracks(prof, hd, dr, ds) {
  const n = prof.length, nb = prof[0][2].length, tol = 0.3;
  const blade = prof.map(p => { let m = false; for (let b = 0; b < nb; b++) if (p[2][b] > p[1] + tol) { m = true; break; } return m; });
  const k0 = blade.indexOf(true); if (k0 < 0) return [];   // ab der ersten Scheibe mit Schaufeln (davor: Rand der Rückscheibe, Spannseite) bis zur Spitze
  const cum = [0]; for (let k = k0 + 1; k < n; k++) cum.push(cum[cum.length - 1] + Math.hypot(prof[k][0] - prof[k - 1][0], prof[k][1] - prof[k - 1][1]));
  const tot = cum[cum.length - 1], tracks = [];
  let seg = 0;
  for (let m = dr / 2; m <= tot - dr / 4; m += dr) {
    while (seg < cum.length - 2 && cum[seg + 1] < m) seg++;
    const a = prof[k0 + seg], b = prof[k0 + seg + 1], L = cum[seg + 1] - cum[seg], u = L > 0 ? (m - cum[seg]) / L : 0;
    const x = a[0] + (b[0] - a[0]) * u, r = a[1] + (b[1] - a[1]) * u;
    if (r < 1) continue;
    let tx = (b[0] - a[0]) / (L || 1), tr = (b[1] - a[1]) / (L || 1), nx = -tr, nr = tx;   // Normale im Meridian, nach außen
    if (hd(x + 0.05 * nx, r + 0.05 * nr) < hd(x - 0.05 * nx, r - 0.05 * nr)) { nx = -nx; nr = -nr; }
    const sl = prof[Math.round(u) ? k0 + seg + 1 : k0 + seg], free = (bb) => sl[2][(bb % nb + nb) % nb] <= sl[1] + tol;
    // Bögen über freie Winkel (rundum frei: geschlossener Ring)
    const arcs = [];
    if ([...Array(nb).keys()].every(free)) arcs.push([0, nb, true]);
    else {
      let st = 0; while (free(st)) st++;   // Anfang: erster Winkel nach einer Schaufel
      for (let j = 1, a0 = -1; j <= nb; j++) { const bb = st + j; if (free(bb)) { if (a0 < 0) a0 = bb; } else if (a0 >= 0) { arcs.push([a0, bb, false]); a0 = -1; } }
    }
    for (const [b0, b1, closed] of arcs) {
      const th0 = b0 / nb * TAU, th1 = b1 / nb * TAU, np = Math.max(2, Math.ceil((th1 - th0) * r / ds)), pts = [], segN = [];
      for (let i = 0; i <= np; i++) { const th = th0 + (th1 - th0) * i / np; pts.push([x, r * Math.cos(th), r * Math.sin(th)]); }
      for (let i = 0; i < np; i++) { const th = th0 + (th1 - th0) * (i + 0.5) / np; segN.push([nx, nr * Math.cos(th), nr * Math.sin(th)]); }
      if (closed) pts[np] = pts[0];
      const mid = (th0 + th1) / 2, item = { lv: m, L: { pts, segN, closed }, area: 1, floor: true };
      let best = null, bd = Infinity;
      for (const t of tracks) {
        if (t.closed !== closed || m - t.lastM > 2.5 * dr) continue;
        const da = Math.abs(((mid - t.ang + Math.PI * 3) % TAU) - Math.PI);
        if (da < Math.max(0.5 * (th1 - th0), 0.5 * t.span) && da < bd) { bd = da; best = t; }
      }
      if (best && best.lastM !== m) { best.items.push(item); Object.assign(best, { ang: mid, span: th1 - th0, lastM: m }); }
      else tracks.push({ ang: mid, span: th1 - th0, lastM: m, closed, items: [item] });
    }
  }
  return tracks;
}
// Abstand (x, r) zum Nabenverlauf, negativ in Nabe und Scheibe (unter dem Verlauf bzw. hinter der Scheibe)
export function hubDistance(prof) {
  const n = prof.length, x0 = prof[0][0], st = n > 1 ? (prof[n - 1][0] - x0) / (n - 1) : 1;
  return (x, r) => {
    let best = Infinity;
    const c = Math.max(0, Math.min(n - 1, Math.round((x - x0) / st)));
    const seg = (k) => { const a = prof[k], b = prof[k + 1], dx = b[0] - a[0], dr = b[1] - a[1], L2 = dx * dx + dr * dr, u = L2 > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (r - a[1]) * dr) / L2)) : 0; return Math.hypot(x - a[0] - dx * u, r - a[1] - dr * u); };
    for (let k = c; k >= 0 && k < n - 1; k++) { if (prof[k][0] - x > best) break; const d = seg(k); if (d < best) best = d; }
    for (let k = c - 1; k >= 0; k--) { if (x - prof[k + 1][0] > best) break; const d = seg(k); if (d < best) best = d; }
    if (n === 1) best = Math.hypot(x - prof[0][0], r - prof[0][1]);
    let inside;
    if (x < x0) inside = true;
    else if (x > prof[n - 1][0]) inside = false;
    else { const k = Math.min(n - 2, Math.floor((x - x0) / st)), u = (x - prof[k][0]) / st; inside = r < prof[k][1] + (prof[k + 1][1] - prof[k][1]) * u; }
    return inside ? -best : best;
  };
}
// Schnitt mit der Fläche „Abstand d zur Nabe“ (D: Abstand je Ecke, lo/hi je Dreieck)
export function hubSections(M, D, lo, hi, d) {
  const p = M.pos;
  return sections(M, (i) => D[i / 3] - d, (i, j, fi, fj) => {
    const u = fi / (fi - fj);
    return [p[i] + (p[j] - p[i]) * u, p[i + 1] + (p[j + 1] - p[i + 1]) * u, p[i + 2] + (p[j + 2] - p[i + 2]) * u];
  }, (t) => d < lo[t] || d > hi[t]);
}

// ---------------------------------------------------------------------------
// Betriebsart automatisch: Ebenen quer zur Achse, wenn die Flächennormalen meist senkrecht zur Achse stehen (Tragfläche,
// Propeller), Zylinder, wenn sie meist tangential stehen (radiale Schaufeln). Mittel von n_x² bzw. n_r² (flächengewichtet).
export function autoFlankMode(M, rLo = 0, rHi = Infinity) {
  const { pos, nt, TN } = M;
  let sx = 0, sr = 0, wsum = 0;
  for (let t = 0; t < nt; t++) {
    const o = t * 9, ux = pos[o + 3] - pos[o], uy = pos[o + 4] - pos[o + 1], uz = pos[o + 5] - pos[o + 2], vx = pos[o + 6] - pos[o], vy = pos[o + 7] - pos[o + 1], vz = pos[o + 8] - pos[o + 2];
    const a = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    const cy = (pos[o + 1] + pos[o + 4] + pos[o + 7]) / 3, cz = (pos[o + 2] + pos[o + 5] + pos[o + 8]) / 3, rr = Math.hypot(cy, cz);
    const nx = TN[3 * t], ny = TN[3 * t + 1], nz = TN[3 * t + 2];
    if (rr < rLo || rr > rHi) continue;
    const nr = rr > 1e-6 ? (ny * cy + nz * cz) / rr : 0;
    sx += a * nx * nx; sr += a * nr * nr; wsum += a;
  }
  return { mode: sx < 0.6 * sr ? 'plane' : 'radius', nx2: sx / (wsum || 1), nr2: sr / (wsum || 1) };   // nur bei klarem Unterschied Ebenen (sonst der bewährte Zylinderschnitt)
}

// ---------------------------------------------------------------------------
export function finishFlanks(env, op, prof, cb = {}) {
  const { pos } = env, map = env.map || null, r0 = map ? map.r0 : env.r0, R = prof.R, warnings = [];
  const stock = Math.max(0, +op.stockRadial || 0), dr = Math.max(0.02, +op.stepover || 0.3), ds = Math.max(0.03, +op.pointStep || 0.15);
  const parts = toolBodyParts(prof, env.tool, env.holderD), tolL = Math.max(0.005, +op.tolerance || 0.01);
  // Schaft/Spannmutter gegen das Rohteil, mit 0,08 mm Sicherheit (ein streifender Strahl zwischen zwei Rechenpunkten genügt der Prüfung sonst)
  // Futter (links): kein Werkzeugteil, das über die Futterseite reicht, näher an der Achse als Futterradius + 1 mm
  const ch = env.chuck, chuckFree = (x, y, z) => !ch || parts.every(pt => x - pt.prof.R >= ch.x + 1 || Math.hypot(z + pt.lift, Math.max(0, Math.abs(y) - pt.prof.R)) >= ch.r + 1);
  const bodyFree = (x, y, z, a) => chuckFree(x, y, z) && (!map || parts.slice(1).every(pt => z + pt.lift - 0.08 >= map.r0 || !map.stamp(pt.prof, x, y, z + pt.lift - 0.08, a * D2R, true)));
  // Verbindungen werden mit einem um 60 % der Toleranz verkleinerten Werkzeug geprüft: so bleibt Luft bis zur Prüfung des Programms
  const dq = new ToolBody(pos, parts), dqE = new ToolBody(dq.M, erodedParts(parts, Math.max(0.003, tolL * 0.6)));
  let phase = 'sonst';
  if (cb.timing) for (const [nm, o] of [['dq', dq], ['dqE', dqE]]) { const f = o.drop.bind(o); o.drop = (...a) => { const t = performance.now(), r = f(...a); const T = cb.timing; T['n_' + nm + '_' + phase] = (T['n_' + nm + '_' + phase] || 0) + 1; T['t_' + nm + '_' + phase] = (T['t_' + nm + '_' + phase] || 0) + performance.now() - t; return r; }; }
  let rmaxM = 0; for (let i = 0; i < pos.length; i += 3) rmaxM = Math.max(rmaxM, Math.hypot(pos[i + 1], pos[i + 2]));   // Sicherheitshöhe auch über dem Modell, falls das Rohteil kleiner eingestellt ist
  let chTop = 0, pxMin = Infinity; for (let i = 0; i < pos.length; i += 3) pxMin = Math.min(pxMin, pos[i]);
  if (ch) for (const pt of parts) if (pxMin - R - stock - pt.prof.R < ch.x + 1) chTop = Math.max(chTop, ch.r + 1 - pt.lift);   // nur, was über das Futter reichen kann
  const safeZ = Math.max(Math.max(r0, rmaxM) + Math.max(0.5, +op.retract || 5), chTop + 0.5), feed = +op.feed || 800, plunge = +op.plunge || 200, clr = Math.max(0.5, +op.clearance || 1.5);
  const adj = Math.max(0.005, +op.maxAdjust || 0.1), rootLift = Math.max(adj, R * 0.95), off = R + stock;
  const tilt = Number.isFinite(+op.tilt) ? +op.tilt : 5;         // gewünschte Neigung der Fräserachse zur Normalen (Grad)
  const mv = new Moves(), tags = [];
  let curTag = 0;
  { const push = mv.push.bind(mv); mv.push = (...a) => { push(...a); tags.push(curTag); }; }
  const M = prepMesh(pos);
  let mode = op.flankMode === 'plane' || op.flankMode === 'radius' || op.flankMode === 'hub' ? op.flankMode : null;
  if (!mode) { const rb = +op.rBot > 0 && +op.rTop > +op.rBot ? [+op.rBot, +op.rTop + 0.5] : [0, Infinity]; mode = autoFlankMode(M, rb[0], rb[1]).mode; }
  if (M.flipped) warnings.push('Netz hatte nach innen zeigende Normalen – automatisch gedreht.');

  // ---- Ringe schneiden und zu Bahnen je Blatt verketten
  let xa = Infinity, xb = -Infinity; for (let i = 0; i < pos.length; i += 3) { if (pos[i] < xa) xa = pos[i]; if (pos[i] > xb) xb = pos[i]; }
  const levels = [];
  let hub = null;
  if (mode === 'hub') {
    const prof = hubProfile(M), hd = prof.length ? hubDistance(prof) : null, nV = pos.length / 3;
    if (!hd) { mode = 'radius'; warnings.push('Keine Nabe gefunden – Ringe auf Zylindern.'); }
    else {
      const D = new Float64Array(nV), lo = new Float64Array(M.nt), hi = new Float64Array(M.nt);
      let dMax = 0;
      for (let v = 0; v < nV; v++) { D[v] = hd(pos[3 * v], Math.hypot(pos[3 * v + 1], pos[3 * v + 2])); if (D[v] > dMax) dMax = D[v]; }
      for (let t = 0; t < M.nt; t++) { const a = D[3 * t], b = D[3 * t + 1], c = D[3 * t + 2]; lo[t] = Math.min(a, b, c); hi[t] = Math.max(a, b, c); }
      hub = { hd, D, lo, hi, prof };
      // von der Schaufelspitze bis knapp über die Nabe (darunter erreicht die Kugel die Schaufel nicht mehr)
      const dTop = dMax - 0.02, dBot = Math.min(dTop, Math.max(0.2, R * 0.5)), nl = Math.max(1, Math.round((dTop - dBot) / dr));
      for (let k = 0; k <= nl; k++) levels.push(dTop - (dTop - dBot) * k / nl);
    }
  }
  if (mode === 'plane') {
    const manual = op.flankAuto === false && +op.flankX1 > +op.flankX0, x0 = manual ? +op.flankX0 : xa + 0.02, x1 = manual ? +op.flankX1 : xb - 0.02;
    const nl = Math.max(1, Math.round((x1 - x0) / dr));
    for (let k = 0; k <= nl; k++) levels.push(x0 + (x1 - x0) * k / nl);
  } else if (mode === 'radius') {
    const capOn = op.flankCap !== false, rCap0 = Math.max(+op.rBot + 0.5, +op.rTop - Math.max(0.3, 2 * dr));
    const rTop = capOn ? Math.max(+op.rBot, rCap0) : +op.rTop, rBot = +op.rBot, nl = Math.max(1, Math.round((rTop - rBot) / dr));   // mit Kopfkante: die Ringe darüber übernehmen die Längsbahnen
    for (let k = 0; k <= nl; k++) levels.push(rTop - (rTop - rBot) * k / nl);
  }
  const tracks = [];
  levels.forEach((lv, li) => {
    if (li % 8 === 0) cb.progress?.(li / levels.length * 0.1, `Flanken: Schnitt ${li + 1}/${levels.length}`);
    const loops = mode === 'plane' ? planeSections(M, lv) : mode === 'hub' ? hubSections(M, hub.D, hub.lo, hub.hi, lv) : cylSections(M, lv).flatMap(L => splitAtRoot(L));
    for (const L of loops) {
      if (L.pts.length < 4) continue;
      if (mode === 'hub' && loopSpan(L) >= Math.PI) continue;   // Ring um die Achse (Bohrung, Stirn): keine Schaufel
      // Bohrung (Normalen zeigen zur Achse, z. B. Nabenbohrung): ist keine Flanke und für den Fräser nicht erreichbar
      if (mode === 'plane') {
        let sr = 0, sl = 0;
        for (let i = 0; i < L.segN.length; i++) { const p = L.pts[i], q = L.pts[i + 1], l = dist3(p, q), r = Math.hypot(p[1], p[2]) || 1; sr += l * (L.segN[i][1] * p[1] + L.segN[i][2] * p[2]) / r; sl += l; }
        if (sl > 0 && sr / sl < -0.5) continue;
      }
      let cx = 0, cy = 0, cz = 0; const n = L.pts.length - (L.closed ? 1 : 0);
      for (let i = 0; i < n; i++) { const p = L.pts[i]; cx += p[0]; cy += p[1]; cz += p[2]; }
      cx /= n; cy /= n; cz /= n;
      let size = 0; for (let i = 0; i < n; i++) size = Math.max(size, Math.hypot(L.pts[i][1] - cy, L.pts[i][2] - cz, mode === 'plane' ? 0 : (L.pts[i][0] - cx) * (mode === 'hub' ? 1 : 0.2)));
      // Fläche der Kontur (Umlaufsinn), in (y, z) bei Ebenen, in (x, Weg um die Achse) bei Zylindern
      const ang = Math.atan2(cz, cy);
      let area = 0;
      if (mode === 'hub') {
        // Umlaufsinn: Vektorfläche der Kontur in Richtung „weg von der Nabe“ (Gefälle des Abstands an der Mitte)
        const va = [0, 0, 0];
        for (let i = 0; i < L.pts.length - 1; i++) { const a = L.pts[i], b = L.pts[i + 1]; va[0] += a[1] * b[2] - a[2] * b[1]; va[1] += a[2] * b[0] - a[0] * b[2]; va[2] += a[0] * b[1] - a[1] * b[0]; }
        const rc = Math.hypot(cy, cz) || 1, e = 0.05, gx = (hub.hd(cx + e, rc) - hub.hd(cx - e, rc)) / (2 * e), gr = (hub.hd(cx, rc + e) - hub.hd(cx, rc - e)) / (2 * e);
        area = 0.5 * (va[0] * gx + (va[1] * cy + va[2] * cz) / rc * gr);
      }
      else for (let i = 0; i < L.pts.length - 1; i++) {
        const p0 = L.pts[i], p1 = L.pts[i + 1];
        if (mode === 'plane') area += p0[1] * p1[2] - p1[1] * p0[2];
        else {
          const u0 = lv * (((Math.atan2(p0[2], p0[1]) - ang) + Math.PI * 3) % TAU - Math.PI), u1 = lv * (((Math.atan2(p1[2], p1[1]) - ang) + Math.PI * 3) % TAU - Math.PI);
          area += (p1[0] - p0[0]) * (u1 + u0);
        }
      }
      let best = null, bd = Infinity;
      for (const tr of tracks) {
        if (tr.lastLv === lv) continue;
        let d, okm;
        if (mode === 'hub') { d = Math.hypot(cx - tr.cx, cy - tr.cy, cz - tr.cz); okm = Math.abs(lv - tr.lastLv) <= 3 * dr + 1e-9 && d < 0.5 * Math.max(size, tr.size) + 2 * dr; }
        else if (mode === 'plane') { d = Math.hypot(cy - tr.cy, cz - tr.cz); okm = Math.abs(lv - tr.lastLv) <= 3 * dr + 1e-9 && d < 0.4 * Math.max(size, tr.size) + 1.5 * dr && Math.abs(Math.abs(area) - tr.areaAbs) < 0.35 * Math.max(Math.abs(area), tr.areaAbs) + 1; }
        else { const da = ((ang - tr.ang + Math.PI * 3) % TAU) - Math.PI; d = Math.hypot(cx - tr.cx, lv * da, lv - tr.lastLv); okm = Math.abs(da) < 0.6 && Math.abs(lv - tr.lastLv) <= 3 * dr + 1e-9; }
        if (okm && d < bd) { bd = d; best = tr; }
      }
      const item = { lv, L, area };
      if (best) { Object.assign(best, { cx, cy, cz, ang, size, areaAbs: Math.abs(area), lastLv: lv }); best.items.push(item); }
      else tracks.push({ cx, cy, cz, ang, size, areaAbs: Math.abs(area), lastLv: lv, items: [item] });
    }
  });
  // Reihenfolge: je Blatt vom freien Ende (kleiner Querschnitt) zur Nabe; Blätter nach Lage
  for (const tr of tracks) {
    if (mode === 'plane' && tr.items.length > 1 && Math.abs(tr.items[0].area) > Math.abs(tr.items[tr.items.length - 1].area)) tr.items.reverse();
  }
  tracks.sort((a, b) => mode === 'plane' ? a.items[0].lv - b.items[0].lv : a.ang - b.ang);
  // Kopfkante radialer Schaufeln (Fläche mit radialer Normale, von den Zylinderringen nicht erfasst): Schnitte quer zur Achse,
  // nur das Stück über rCap (Flanke – Kante – Flanke). Statt Sprossen quer (A schwenkt je Sprosse um >100°) fährt der Fräser
  // Längsbahnen entlang der Kante: Station j jeder Sprosse (gleicher Bruchteil der Länge) ergibt eine Bahn, A bleibt fast konstant.
  if (mode === 'radius' && op.flankCap !== false && levels.length) {
    const rCap = Math.max(+op.rBot + 0.5, +op.rTop - Math.max(0.3, 2 * dr)), cap = [], nl = Math.max(1, Math.round((xb - xa - 0.04) / dr));
    for (let k = 0; k <= nl; k++) {
      const x = xa + 0.02 + (xb - xa - 0.04) * k / nl;
      if (k % 16 === 0) cb.progress?.(0.1 + 0.05 * k / nl, `Flanken: Kopfkante ${k + 1}/${nl + 1}`);
      for (const L0 of planeSections(M, x)) for (const L of clipTop(L0, rCap)) {
        const f = L.pts[0], l = L.pts[L.pts.length - 1];
        let best = null, bd = Infinity;
        for (const tr of cap) {   // gleiches Blatt: beide Enden der Sprosse liegen nahe an denen der vorigen
          if (tr.lastLv === x || Math.abs(x - tr.lastLv) > 3 * dr + 1e-9) continue;
          const d = Math.max(Math.hypot(f[1] - tr.f[1], f[2] - tr.f[2]), Math.hypot(l[1] - tr.l[1], l[2] - tr.l[2]));
          if (d < 1.5 + 2 * dr && d < bd) { bd = d; best = tr; }
        }
        const item = { lv: x, L };
        if (best) { Object.assign(best, { f, l, lastLv: x }); best.items.push(item); }
        else cap.push({ f, l, ang: Math.atan2((f[2] + l[2]) / 2, (f[1] + l[1]) / 2), lastLv: x, items: [item] });
      }
    }
    // Stationen je Sprosse (gleiche Bogenlängenbruchteile), Normalen leicht über die Segmentgrenzen gemischt
    const stations = (L, K) => {
      const n = L.segN.length, cum = [0]; for (let i = 0; i < n; i++) cum.push(cum[i] + dist3(L.pts[i], L.pts[i + 1]));
      const tot = cum[n], out = []; let sg = 0;
      for (let j = 0; j < K; j++) {
        const sj = tot * j / (K - 1); while (sg < n - 1 && sj > cum[sg + 1]) sg++;
        const len = cum[sg + 1] - cum[sg], fr = len > 1e-12 ? Math.max(0, Math.min(1, (sj - cum[sg]) / len)) : 0, p0 = L.pts[sg], p1 = L.pts[sg + 1];
        let nn = L.segN[sg];
        const nb = fr < 0.5 ? L.segN[sg - 1] : L.segN[sg + 1], w = fr < 0.5 ? 0.5 - fr : fr - 0.5;
        if (nb && dot3(nb, nn) > 0.94) nn = unit3([nn[0] * (1 - w) + nb[0] * w, nn[1] * (1 - w) + nb[1] * w, nn[2] * (1 - w) + nb[2] * w]);
        out.push([p0[0] + (p1[0] - p0[0]) * fr, p0[1] + (p1[1] - p0[1]) * fr, p0[2] + (p1[2] - p0[2]) * fr, nn, false]);
      }
      return out;
    };
    const longTracks = [];
    for (const tr of cap) {
      if (tr.items.length < 3) continue;
      let maxLen = 0; for (const it of tr.items) { let len = 0; for (let i = 0; i + 1 < it.L.pts.length; i++) len += dist3(it.L.pts[i], it.L.pts[i + 1]); maxLen = Math.max(maxLen, len); }
      const K = Math.max(3, Math.min(80, Math.ceil(maxLen / dr) + 1)), st = tr.items.map(it => stations(it.L, K)), passes = [];
      for (let j = 0; j < K; j++) {
        let cur = [];
        for (let r = 0; r < st.length; r++) {
          if (cur.length && Math.abs(tr.items[r].lv - tr.items[r - 1].lv) > 3 * dr + 1e-9) { if (cur.length > 1) passes.push({ lv: j, pre: cur }); cur = []; }
          cur.push(st[r][j]);
        }
        if (cur.length > 1) passes.push({ lv: j, pre: cur });
      }
      if (passes.length) longTracks.push({ ang: tr.ang, items: passes });
    }
    longTracks.sort((a, b) => a.ang - b.ang);
    // je Blatt zuerst die Kopfkante, dann die Ringe von oben nach unten (kein zweiter Besuch, kurze Wege)
    const main = tracks.slice(), used = new Set(), order2 = [];
    for (const tr of main) {
      let best = null, bd = 0.6;
      for (const c of longTracks) { if (used.has(c)) continue; const da = Math.abs(((c.ang - tr.ang + Math.PI * 3) % TAU) - Math.PI); if (da < bd) { bd = da; best = c; } }
      if (best) { used.add(best); order2.push(best); }
      order2.push(tr);
    }
    for (const c of longTracks) if (!used.has(c)) order2.push(c);
    tracks.length = 0; tracks.push(...order2);
  }
  // Grund zwischen den Schaufeln mitschlichten (Haken „Nabe mitschlichten“): nach den Schaufeln, je Kanal
  if (op.flankHub !== false && mode !== 'plane') {
    const prof = hub ? hub.prof : hubProfile(M);
    if (prof.length > 1) for (const t of hubFloorTracks(prof, hub ? hub.hd : hubDistance(prof), dr, ds)) tracks.push(t);
  }
  let nPasses = 0; for (const tr of tracks) nPasses += tr.items.length;

  // ---- Prüfungen
  const segFree = (a0, b0) => {
    const L = dist3(a0, b0), rr = Math.max(Math.hypot(a0[1], a0[2]), Math.hypot(b0[1], b0[2]), 1);
    // Abstand der Prüfpunkte höchstens 0,05 mm: Über dünne Schaufelkanten (0,2 mm Kante) streifte die Kugel zwischen
    // gröberen Punkten bis 0,04 mm ins Modell
    const linRun = Math.max(0.02, Math.min(0.05, R * 0.1));
    const nRun = Math.max(1, Math.ceil(L / linRun), Math.ceil(Math.abs(b0[3] - a0[3]) * D2R * rr / linRun));
    const n = Math.max(2, nRun, Math.ceil(Math.abs(b0[3] - a0[3]) / 0.25));
    for (let k = 1; k < n; k++) {
      const u = k / n, z = a0[2] + (b0[2] - a0[2]) * u, x = a0[0] + (b0[0] - a0[0]) * u, y = a0[1] + (b0[1] - a0[1]) * u, a = a0[3] + (b0[3] - a0[3]) * u;
      if (dqE.drop(a, x, y, z, z) > z) return false;
      if (!bodyFree(x, y, z, a)) return false;
    }
    return bodyFree(a0[0], a0[1], a0[2], a0[3]) && bodyFree(b0[0], b0[1], b0[2], b0[3]);
  };
  // Strecke zwischen zwei Lagen (nahe beieinander) innen frei? Drei Zwischenpunkte, Werkzeug (um die Toleranz verkleinert)
  // gegen das Modell und Schaft/Mutter gegen das Rohteil – fängt Kerben und Hohlkehlen zwischen den Rechenpunkten ab
  // Abstand zweier Lagen im Teilrahmen (Kugelmitten) – nur das zählt für die Sehnenabweichung; die Drehung steckt im Winkelschritt
  const blended = op.flankLoop === 'spiral';
  const partCenter = (q) => { const a = -q[3] * D2R, c = Math.cos(a), sn = Math.sin(a), z = q[2] + R; return [q[0], c * q[1] - sn * z, sn * q[1] + c * z]; };
  const partDist = (a0, b0) => dist3(partCenter(a0), partCenter(b0));
  const LIM = Math.sqrt(8 * R * 0.003);   // Sehne der Mittenbahn (Radius ≥ R) weicht höchstens 0,003 mm ab
  const inner = (a0, b0) => {
    if (!blended && a0[4] <= 0.01 && b0[4] <= 0.01 && Math.abs(a0[3] - b0[3]) <= MAXDA && partDist(a0, b0) <= 0.25) {   // glatte Strecke auf der Fläche (kein Abheben): Mitte genügt (nicht bei der Spirale: gemischte Punkte liegen nur nahe an der Fläche)
      const z = (a0[2] + b0[2]) / 2, x = (a0[0] + b0[0]) / 2, y = (a0[1] + b0[1]) / 2, a = (a0[3] + b0[3]) / 2;
      return dqE.drop(a, x, y, z, z) <= z && bodyFree(x, y, z, a);
    }
    for (const u of [0.5, 0.25, 0.75, 1 / 6, 5 / 6, 1 / 3, 2 / 3]) {
      const z = a0[2] + (b0[2] - a0[2]) * u, x = a0[0] + (b0[0] - a0[0]) * u, y = a0[1] + (b0[1] - a0[1]) * u, a = a0[3] + (b0[3] - a0[3]) * u;
      if ((u === 0.5 || u === 0.25 || u === 0.75) && dqE.drop(a, x, y, z, z) > z) return false;
      if (!bodyFree(x, y, z, a)) return false;
    }
    // längere Strecken bzw. größere Drehung: Fräser zusätzlich alle 0,05 mm (im Teilrahmen) bzw. 0,25° prüfen – in engen
    // Stellen zwischen Schaufeln streifte die Kugel sonst zwischen den drei Punkten bis 0,03 mm ins Modell
    const n = Math.max(Math.ceil(partDist(a0, b0) / 0.05), Math.ceil(Math.abs(b0[3] - a0[3]) / 0.25));
    if (n > 4) for (let k = 1; k < n; k++) {
      if (4 * k % n === 0) continue;   // Viertel schon geprüft
      const u = k / n, z = a0[2] + (b0[2] - a0[2]) * u, x = a0[0] + (b0[0] - a0[0]) * u, y = a0[1] + (b0[1] - a0[1]) * u, a = a0[3] + (b0[3] - a0[3]) * u;
      if (dqE.drop(a, x, y, z, z) > z) return false;
    }
    return true;
  };
  // Wende am Ringende (Zickzack): statt eines scharfen Knicks ein Halbkreis (Radius = halber Ringabstand) in der Luft hinter
  // der Kante, in der Ebene aus Fahrtrichtung und Ringabstand
  const uTurn = (E, S, P) => {
    if (!P) return null;
    const w = [E[0] - S[0], E[1] - S[1], E[2] - S[2]], dd = Math.hypot(w[0], w[1], w[2]);
    if (dd < 0.05 || dd > 3 || Math.abs(E[3] - S[3]) > 15) return null;
    const u = [w[0] / dd, w[1] / dd, w[2] / dd], v0 = [E[0] - P[0], E[1] - P[1], E[2] - P[2]], dv = v0[0] * u[0] + v0[1] * u[1] + v0[2] * u[2];
    const v = [v0[0] - dv * u[0], v0[1] - dv * u[1], v0[2] - dv * u[2]], lv = Math.hypot(v[0], v[1], v[2]);
    if (lv < 1e-6) return null;
    const m = [(E[0] + S[0]) / 2, (E[1] + S[1]) / 2, (E[2] + S[2]) / 2], r = dd / 2, k = 12, out = [];
    for (let i = 1; i < k; i++) {
      const f = Math.PI * i / k, c = Math.cos(f), sn = Math.sin(f) * r / lv;
      const pt = [m[0] + r * c * u[0] + sn * v[0], m[1] + r * c * u[1] + sn * v[1], m[2] + r * c * u[2] + sn * v[2], E[3] + (S[3] - E[3]) * i / k];
      if (dqE.drop(pt[3], pt[0], pt[1], pt[2], pt[2]) > pt[2] || !bodyFree(pt[0], pt[1], pt[2], pt[3])) return null;
      out.push(pt);
    }
    return out;
  };
  // Übergang zwischen zwei Lagen mit kleinem Abstand im Teilrahmen, aber großem Winkelunterschied: A in Schritten drehen, die
  // Kugelmitte läuft geradlinig mit (Maschine: Rx(A) · Mitte); jede Zwischenlage frei von Modell und Rohteil
  const turnBridge = (E, S) => {
    const cE = partCenter(E), cS = partCenter(S), dd = dist3(cE, cS), dA = S[3] - E[3];
    if (dd > 1.5 || Math.abs(dA) > 45) return null;
    const rr = Math.max(0.5, Math.hypot(cE[1], cE[2]), Math.hypot(cS[1], cS[2])), dAmax = Math.min(MAXDA, 2 * Math.acos(Math.max(0, 1 - SAG / rr)) * R2D);
    const n = Math.max(Math.ceil(Math.abs(dA) / dAmax), Math.ceil(dd / LIM)), out = [];
    for (let k = 1; k < n; k++) {
      const u = k / n, a = E[3] + dA * u, c = [cE[0] + (cS[0] - cE[0]) * u, cE[1] + (cS[1] - cE[1]) * u, cE[2] + (cS[2] - cE[2]) * u];
      const ar = a * D2R, co = Math.cos(ar), si = Math.sin(ar), y = co * c[1] - si * c[2], zc = si * c[1] + co * c[2], z = zc - R;
      if (dqE.drop(a, c[0], y, z, z) > z || !bodyFree(c[0], y, z, a)) return null;
      out.push([c[0], y, z, a]);
    }
    const full = [E, ...out, S];
    for (let k = 0; k + 1 < full.length; k++) if (!inner(full[k], full[k + 1])) return null;   // auch zwischen den Zwischenlagen frei
    return out;
  };
  const approach = (q) => {
    const cur = mv.last();
    if (cur) {
      const pd = partDist(cur, q), hop = pd < 1.5 ? Math.min(clr, 0.6) : clr;   // kurzer Satz: niedriger Hüpfer
      const up = [cur[0], cur[1], cur[2] + hop, cur[3]], over = [q[0], q[1], q[2] + hop, q[3]];
      if (cur[2] < safeZ - 1e-6 && pd < 6 && Math.abs(q[3] - cur[3]) < 90 && segFree(cur, up) && segFree(up, over) && segFree(over, q)) {
        mv.push(MOVE.LINK, ...up, feed); mv.push(MOVE.LINK, ...over, feed); mv.push(MOVE.PLUNGE, ...q, Math.max(plunge, feed * 0.5)); return;
      }
      if (cur[2] < safeZ) mv.push(MOVE.RAPID, cur[0], cur[1], safeZ, cur[3], 0);
    }
    mv.push(MOVE.RAPID, q[0], q[1], safeZ, q[3], 0);
    const top = map ? map.footTop(q[0], q[1], q[3], R + 0.2) : NEG;
    const zr = Math.max(q[2], top) + clr;
    if (zr < safeZ) mv.push(MOVE.RAPID, q[0], q[1], zr, q[3], 0);
    mv.push(MOVE.PLUNGE, ...q, Math.max(plunge, feed * 0.5));
  };
  // Lage für Abtastpunkt s = [x, y, z, n] bei Winkel a (Maschine: [x, y, z_spitze, a, Abhebung]) oder null bei Anstoß
  const poseAt = (s, a, maxL) => {
    const n = s[3], cx = s[0] + n[0] * off, cy = s[1] + n[1] * off, cz = s[2] + n[2] * off;
    const ar = a * D2R, co = Math.cos(ar), si = Math.sin(ar), cyM = co * cy - si * cz, tip = si * cy + co * cz - R;
    const d = dq.drop(a, cx, cyM, tip + maxL, tip);
    if (d > tip + maxL) return null;
    const z = Math.max(tip, d);
    if (!bodyFree(cx, cyM, z, a)) return null;
    return [cx, cyM, z, a, Math.max(0, d - tip)];
  };

  // ---- A-Verlauf je Bahn (Dynamische Programmierung auf Ankerpunkten, dazwischen geglättet)
  const WBAND = Math.max(10, Math.min(80, Number.isFinite(+op.maxTilt) && +op.maxTilt > 0 ? +op.maxTilt : 50)) * D2R, L0 = Number.isFinite(+op.swingW) && +op.swingW > 0 ? +op.swingW : 4;   // L0: Länge, über die die Drehung gespreizt wird (größer = weniger A-Weg, mehr Neigung)
  const GRID = 6, ANCH = 0.5, RATE = 70, SIGA = 1.2, RAMP = 4, MAXDA = 4, SAG = 0.004;
  let lastA = 0, skipped = 0, placed = 0;
  const skipPts = [];
  const TM = cb.timing || null, tick = () => (TM ? performance.now() : 0), tock = (k, t) => { if (TM) TM[k] = (TM[k] || 0) + performance.now() - t; };
  const planA = (seq, seamA = null) => {
    const n = seq.length, aN = new Float64Array(n), rel = new Uint8Array(n), mm = new Float64Array(n);
    for (let i = 0; i < n; i++) { const nn = seq[i][3]; mm[i] = Math.hypot(nn[1], nn[2]); aN[i] = Math.atan2(nn[1], nn[2]) * R2D; rel[i] = mm[i] >= 0.2 ? 1 : 0; }
    // stetig machen (um 360° versetzt zum Vorgänger), unsichere Stellen (Normale fast parallel zur Achse) aus den Nachbarn
    let prev = lastA, any = false;
    for (let i = 0; i < n; i++) if (rel[i]) { aN[i] += 360 * Math.round((prev - aN[i]) / 360); prev = aN[i]; any = true; }
    if (!any) {   // Pol (Blattspitze, Normale ≈ Achsrichtung): A bleibt für den ganzen Ring konstant, Richtung zur Mitte der Kontur
      let cy = 0, cz = 0; for (const q of seq) { cy += q[1]; cz += q[2]; }
      let a0 = Math.atan2(cy, cz) * R2D; a0 += 360 * Math.round((prev - a0) / 360);
      for (let i = 0; i < n; i++) { aN[i] = a0; rel[i] = 1; }
    }
    else {
      let k0 = -1;
      for (let i = 0; i < n; i++) {
        if (rel[i]) { if (k0 >= 0 && i - k0 > 1) for (let j = k0 + 1; j < i; j++) aN[j] = aN[k0] + (aN[i] - aN[k0]) * (j - k0) / (i - k0); else if (k0 < 0) for (let j = 0; j < i; j++) aN[j] = aN[i]; k0 = i; }
      }
      for (let j = k0 + 1; j < n; j++) aN[j] = aN[k0];
    }
    // Weg der Kugelmitte
    const S = new Float64Array(n);
    for (let i = 1; i < n; i++) { const p = seq[i - 1], q = seq[i], a = p[3], b = q[3]; S[i] = S[i - 1] + Math.hypot(q[0] + b[0] * off - p[0] - a[0] * off, q[1] + b[1] * off - p[1] - a[1] * off, q[2] + b[2] * off - p[2] - a[2] * off); }
    const anchors = [0];
    for (let i = 1; i < n; i++) {
      const l = anchors[anchors.length - 1];
      if (i === n - 1 || S[i] - S[l] >= ANCH || dot3(seq[i][3], seq[l][3]) < Math.cos(8 * D2R)) anchors.push(i);
    }
    // Bezugsverlauf aS: Normalenwinkel entlang des Mittenwegs gaußsch geglättet (σ = SIGA) und im erlaubten Band um die
    // Normale gehalten – das nimmt das Rauschen der Dreiecksnormalen weg
    const wBand = new Float64Array(n);
    for (let i = 0; i < n; i++) wBand[i] = mm[i] > Math.cos(WBAND) ? Math.min(Math.PI / 2, Math.acos(Math.cos(WBAND) / mm[i])) * R2D : 90;
    let aS = Float64Array.from(aN);
    for (let it = 0; it < 3; it++) {
      const nx = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        let sw = 0, sa = 0;
        for (let j = i; j >= 0 && S[i] - S[j] < 2.5 * SIGA; j--) { const w = Math.exp(-0.5 * ((S[i] - S[j]) / SIGA) ** 2); sw += w; sa += w * aS[j]; }
        for (let j = i + 1; j < n && S[j] - S[i] < 2.5 * SIGA; j++) { const w = Math.exp(-0.5 * ((S[j] - S[i]) / SIGA) ** 2); sw += w; sa += w * aS[j]; }
        nx[i] = sa / sw;
      }
      for (let i = 0; i < n; i++) aS[i] = Math.max(Math.min(nx[i], aN[i] + wBand[i] - tilt - 2), aN[i] - wBand[i] - tilt + 2);
    }
    let tt = tick(); phase = 'anker';
    // je Anker: erlaubte Winkel (Raster um den Bezugsverlauf). Wo der Bezugswinkel samt Nachbarwinkeln frei ist, gibt es nur
    // ihn (kein Rauschen durch das Raster); nur nahe an Engstellen (± RAMP Anker) wird das ganze Band geprüft.
    const na = anchors.length, cand = new Array(na), need = new Uint8Array(na);
    const one = (ai, k) => { const i = anchors[ai], d = (aS[i] - aN[i]) + tilt + k * GRID; if (Math.abs(d) > wBand[i] + 1e-9) return null; const q = poseAt(seq[i], aN[i] + d, rootLift); return q ? { a: aN[i] + d, d: k * GRID, lift: q[4] } : null; };
    for (let ai = 0; ai < na; ai++) {
      const c0 = one(ai, 0);
      if (c0 && c0.lift <= adj && !(ai === 0 && seamA !== null && Math.abs(c0.a - seamA) > 1.5)) { cand[ai] = [c0]; continue; }
      for (let t = Math.max(0, ai - RAMP); t <= Math.min(na - 1, ai + RAMP); t++) need[t] = 1;
      cand[ai] = null;
    }
    for (let ai = 0; ai < na; ai++) {
      if (!need[ai] && cand[ai]) continue;
      const list = [];
      for (let k = -12; k <= 12; k++) { const c = k === 0 && cand[ai] ? cand[ai][0] : one(ai, k); if (c) list.push(c); }
      cand[ai] = list;
    }
    tock('anker', tt); tt = tick(); phase = 'fein';
    // Viterbi je zusammenhängendem Stück lebender Anker
    const choice = new Float64Array(na).fill(NaN);
    let ai = 0;
    while (ai < na) {
      if (!cand[ai].length) { ai++; continue; }
      let bj = ai; while (bj + 1 < na && cand[bj + 1].length) bj++;
      let cost = null, back = [];
      for (let t = ai; t <= bj; t++) {
        const list = cand[t], lenT = Math.max(0.05, ((t < na - 1 ? S[anchors[t + 1]] : S[anchors[t]]) - (t > 0 ? S[anchors[t - 1]] : S[anchors[t]])) / 2);
        const node = list.map(c => lenT * c.d * c.d + (c.lift > adj ? lenT * (4e3 * (c.lift - adj) / R + 400) : 0) + (t === 0 && seamA !== null ? 0.5 * (c.a - seamA) ** 2 : 0));   // Naht: am Ringanfang nahe am Winkel des Ringendes davor
        if (t === ai) { cost = node; back.push(null); continue; }
        const pl = cand[t - 1], Lab = Math.max(S[anchors[t]] - S[anchors[t - 1]], 0.15), cap = 8 + RATE * Lab, nc = new Array(list.length), bk = new Array(list.length);
        for (let j = 0; j < list.length; j++) {
          let bestC = Infinity, bestK = -1;
          for (let k = 0; k < pl.length; k++) { const da = list[j].a - pl[k].a; if (Math.abs(da) > cap) continue; const c = cost[k] + L0 * L0 * da * da / Lab; if (c < bestC) { bestC = c; bestK = k; } }
          if (bestK < 0) { // kein Übergang erlaubt: Sprung zulassen (am Ende wird dort neu angefahren)
            for (let k = 0; k < pl.length; k++) { const da = list[j].a - pl[k].a, c = cost[k] + 1e4 + da * da; if (c < bestC) { bestC = c; bestK = k; } }
          }
          nc[j] = bestC + node[j]; bk[j] = bestK;
        }
        cost = nc; back.push(bk);
      }
      let bk = 0; for (let j = 1; j < cost.length; j++) if (cost[j] < cost[bk]) bk = j;
      for (let t = bj; t >= ai; t--) { choice[t] = cand[t][bk].a; if (t > ai) bk = back[t - ai][bk]; }
      ai = bj + 1;
    }
    // Feinpunkte: Bezugsverlauf + zwischen den Ankern verteilte Abweichung
    const A = new Float64Array(n).fill(NaN), dev = (t) => choice[t] - (aS[anchors[t]] + tilt);
    for (let t = 0; t < na; t++) A[anchors[t]] = choice[t];
    for (let t = 0; t < na - 1; t++) {
      const i0 = anchors[t], i1 = anchors[t + 1];
      if (!Number.isFinite(choice[t]) || !Number.isFinite(choice[t + 1])) continue;
      const span = S[i1] - S[i0], d0 = dev(t), d1 = dev(t + 1);
      for (let i = i0 + 1; i < i1; i++) A[i] = aS[i] + tilt + (span > 1e-9 ? d0 + (d1 - d0) * (S[i] - S[i0]) / span : d0);
    }
    tock('viterbi', tt); tt = tick();
    // Lagen bestimmen; wo der Winkel nicht passt, in der Nähe suchen
    const OFFS = [0, 2, -2, 4, -4, 6, -6, 9, -9, 13, -13, 18, -18, 25, -25, 35, -35];
    let hint = Number.isFinite(choice.find(v => Number.isFinite(v))) ? choice.find(v => Number.isFinite(v)) : aN[0] + tilt;
    let Q = new Array(n).fill(null);
    for (let i = 0; i < n; i++) {
      const base = Number.isFinite(A[i]) ? A[i] : hint;
      for (const o of OFFS) { const q = poseAt(seq[i], base + o, rootLift); if (q) { Q[i] = q; hint = q[3]; break; } }
    }
    tock('fein', tt); tt = tick(); phase = 'verdichten';
    if (cb.debug) cb.debug({ seq, aN, aS, anchors, cand, choice, S, A, Q, wBand });
    // Verdichten: Die Maschine fährt X, Y, Z und A geradlinig – bei großem Winkelschritt weicht die Bahn am Teil vom Kreis
    // ab (Pfeilhöhe ρ·(1 − cos(ΔA/2))). Darum zwischen zwei Lagen mit zu großem Schritt Punkte einfügen.
    let vok = new Uint8Array(seq.length);   // Verbindung i → i+1 schon geprüft und gut
    for (let pass = 0; pass < 6; pass++) {
      const seq2 = [], Q2 = [], v2 = []; let added = 0;
      for (let i = 0; i < seq.length; i++) {
        seq2.push(seq[i]); Q2.push(Q[i]);
        if (i + 1 >= seq.length) { v2.push(0); continue; }
        if (!Q[i] || !Q[i + 1] || vok[i]) { v2.push(1); continue; }
        const a = Q[i], b = Q[i + 1], rr = Math.max(0.5, Math.hypot(a[1], a[2] + R), Math.hypot(b[1], b[2] + R)), dd = partDist(a, b);
        const dAmax = Math.min(MAXDA, 2 * Math.acos(Math.max(0, 1 - SAG / rr)) * R2D);
        if (TM) { const T = TM; if (Math.abs(b[3] - a[3]) > dAmax) T.d_dA = (T.d_dA || 0) + 1; else if (dd > LIM) T.d_dist = (T.d_dist || 0) + 1; else if (dd >= 0.03 && !inner(a, b)) T.d_inner = (T.d_inner || 0) + 1; else T.d_ok = (T.d_ok || 0) + 1; }
        if (Math.abs(b[3] - a[3]) <= dAmax && dd <= LIM && (dd < 0.03 || inner(a, b))) { v2.push(1); continue; }
        const p = seq[i], q = seq[i + 1], n = unit3([p[3][0] + q[3][0], p[3][1] + q[3][1], p[3][2] + q[3][2]]);
        const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2, n, p[4] && q[4]];
        const qm = poseAt(m, (a[3] + b[3]) / 2, rootLift) || poseAt(m, (a[3] + b[3]) / 2 + 2, rootLift) || poseAt(m, (a[3] + b[3]) / 2 - 2, rootLift);
        seq2.push(m); Q2.push(qm); v2.push(0, 0); added++;
      }
      seq = seq2; Q = Q2; vok = Uint8Array.from(v2);
      if (!added) break;
    }
    tock('verdichten', tt); phase = 'sonst';
    return { seq, Q, vok };
  };

  // ---- Bahnen fahren
  // Umlauf: zickzack (Ringe abwechselnd hin und zurück, Wende hinter der Kante), ring (jeder Ring ganz herum im gleichen Sinn,
  // dann ein kurzer Schritt zum nächsten) oder spiral (ein Umlauf geht stetig in den nächsten Ring über, kein Absatz)
  const loopMode = op.flankLoop === 'ring' || op.flankLoop === 'spiral' ? op.flankLoop : 'zigzag', alt = loopMode === 'zigzag';
  if (!alt) for (const tr of tracks) {
    const out = []; let chain = null, hint = null;
    for (const it of tr.items) {
      if (it.pre || !it.L.closed) { chain = null; out.push(it); continue; }
      const cont = chain && Math.abs(it.lv - chain.lv) <= 3 * dr + 1e-9;
      const order = orderLoop(it.L, it.area, cont ? hint : null, false); hint = order.pts[0];
      const ring = seamEnds(sampleLoop(order, ds));
      if (cont) { chain.rings.push(ring); chain.lv = it.lv; } else out.push(chain = { lv: it.lv, rings: [ring], floor: it.floor });
    }
    for (const c of out) if (c.rings) {
      const seq = [];
      // Ring: bis zur Anfangsnormalen des nächsten Rings rollen; Spirale: bis zur eigenen (die Mischung endet am nächsten Ring)
      c.rings.forEach((r, k) => rollToStart(r, loopMode === 'ring' && c.rings[k + 1] ? c.rings[k + 1][0][3] : null));
      c.rings.forEach((r, k) => {
        const sp = loopMode === 'spiral' && k + 1 < c.rings.length;
        const part = sp ? blendLoops(r, c.rings[k + 1], off) : r;
        seq.push(...(k > 0 && loopMode === 'spiral' ? part.slice(1) : part));
      });
      c.seq = seq; delete c.rings;
    }
    tr.items = out;
  }
  let nItems = 0; for (const tr of tracks) nItems += tr.items.length;
  let prev = null, hintStart = null, ti = 0, doneP = 0, tailPrev = null;
  const appLog = []; let endPt = null;
  // Bahn fahren: Lagen nacheinander, Anschluss an die vorige Lage (direkt, Bogen, Drehbrücke oder neu anfahren)
  const emit = (seq, Q, vok, li, lv) => {
    let gap = 0, firstOfPass = true, t1 = null, t2 = null;   // t1, t2: die letzten beiden Lagen dieses Rings
    for (let i = 0; i < seq.length; i++) {
      const q = Q[i] && Q[i].slice(0, 4);
      curTag = seq[i][4] ? 1 : (i === 0 || i === seq.length - 1 ? 2 : 0);
      if (!q) { skipped++; gap++; if (skipPts.length < 60000) skipPts.push(seq[i][0], seq[i][1], seq[i][2]); continue; }
      placed++; lastA = q[3];
      let linked = false, why = prev ? 'abstand' : 'start';
      const cur = prev;
      if (cur && mv.last()) {
        const last = mv.last(), dA = Math.abs(q[3] - last[3]), d = dist3(q, last);
        const arc = alt && firstOfPass && li > 0 ? uTurn(last, q, tailPrev) : null;
        if (alt && firstOfPass && li > 0 && !arc) why = 'wende';
        else if (gap) why = 'luecke';
        else if (dA > MAXDA + 0.5 || d > 0.5) why = 'sprung';
        else why = 'pruefung';
        if (arc) { for (const pt of arc) mv.push(MOVE.CUT, pt[0], pt[1], pt[2], pt[3], feed); linked = true; }
        else if (!gap && i > 0 && vok[i - 1]) linked = true;   // Verbindung beim Verdichten schon geprüft
        else if (!gap && dA <= MAXDA + 0.5 && d <= 0.5) linked = inner(last, q);
        else if (dA <= 30 && d <= 5 && segFree(last, q)) linked = true;
        if (!linked && !arc) { const br = turnBridge(last, q); if (br) { for (const pt of br) mv.push(MOVE.CUT, pt[0], pt[1], pt[2], pt[3], feed); linked = true; } }
      }
      if (linked) mv.push(MOVE.CUT, q[0], q[1], q[2], q[3], feed); else { if (appLog.length < 2000) appLog.push([q[0], q[1], q[2], q[3], why, firstOfPass ? 1 : 0, lv, mv.last() ? Math.abs(q[3] - mv.last()[3]) : 0, mv.last() ? dist3(q, mv.last()) : 0, mv.last() ? partDist(q, mv.last()) : 0, mv.last() ? (segFree(mv.last(), q) ? 1 : 0) : 0]); approach(q); }
      prev = true; gap = 0; firstOfPass = false; t2 = t1; t1 = q;
    }
    tailPrev = t2;   // Richtung am Ringende für die Wende des nächsten Rings
  };
  // gesammelte Lagen seitenweise: Stücke nach Seite der Schaufel (Normale um die Achse + oder −), je Seite im Zickzack
  let block = [];
  const flush = () => {
    if (!block.length) return;
    const side = [[], [], []];
    for (const b of block) b.runs.forEach(([i0, i1], ri) => {
      let t = 0; for (let i = i0; i < i1; i++) { const p = b.seq[i], r = Math.hypot(p[1], p[2]) || 1; t += (-p[2] * p[3][1] + p[1] * p[3][2]) / r; }
      t /= (i1 - i0);
      side[t > 0.05 ? 0 : t < -0.05 ? 1 : 2].push({ seq: b.seq.slice(i0, i1), Q: b.Q.slice(i0, i1), vok: b.vok.slice(i0, i1), lv: b.lvs[ri] });
    });
    // je Seite von außen nach innen (wie die Ringe: so trägt auch die Rohteil-Karte der Simulation richtig ab), jedes Stück in
    // der Richtung, deren Anfang näher am Ende des vorigen liegt (Kugelmitte im Teil, Drehung zählt mit)
    let k = 0;
    const shifted = (r, last) => { const sh = last ? 360 * Math.round((last[3] - (r.Q[0][3] + r.Q[r.Q.length - 1][3]) / 2) / 360) : 0; return sh ? r.Q.map(q => { const c = q.slice(); c[3] += sh; return c; }) : r.Q; };
    for (const list of side) {
      // nur unter den obersten noch offenen Lagen (zwei Schnittabstände) das nächstgelegene Stück
      while (list.length) {
        const last = mv.last(), top = Math.max(...list.map(r => r.lv));
        let bi = -1, rev = false, bc = Infinity;
        list.forEach((r, j) => {
          if (r.lv < top - 2.5 * dr) return;
          if (!last) { if (bi < 0) bi = j; return; }
          const Qs = shifted(r, last), a0 = Qs[0], a1 = Qs[Qs.length - 1];
          const c0 = partDist(last, a0) + 0.03 * Math.abs(a0[3] - last[3]), c1 = partDist(last, a1) + 0.03 * Math.abs(a1[3] - last[3]);
          if (c0 < bc) { bc = c0; bi = j; rev = false; }
          if (c1 < bc) { bc = c1; bi = j; rev = true; }
        });
        const r = list.splice(bi, 1)[0];
        r.Q = shifted(r, last);
        if (rev) { r.seq = r.seq.slice().reverse(); r.Q = r.Q.slice().reverse(); r.vok = new Uint8Array(r.Q.length); }   // andersherum: Verbindungen neu prüfen
        emit(r.seq, r.Q, r.vok, k++, r.lv);
      }
    }
    block = [];
  };
  let sided = false;
  const levelOf = (p) => mode === 'hub' ? hub.hd(p[0], Math.hypot(p[1], p[2])) : mode === 'plane' ? p[0] : Math.hypot(p[1], p[2]);   // Lage (Schicht) eines Punkts
  for (const tr of tracks) {
    sided = false;
    tr.items.forEach((it, li) => {
      if (doneP++ % 6 === 0) cb.progress?.(0.1 + 0.9 * doneP / nItems, `Flanken: Kontur ${doneP}/${nItems}`);
      let seq;
      if (it.pre) {   // vorberechnete Längsbahn: Richtung nach Nähe zum Ende der vorigen, sonst abwechselnd
        const fwd = it.pre, rev = fwd.slice().reverse();
        const useRev = li > 0 && endPt ? dist3(rev[0], endPt) < dist3(fwd[0], endPt) - 1e-9 : !!(li & 1);
        seq = (useRev ? rev : fwd).map(q => [q[0], q[1], q[2], q[3], false]);
        endPt = seq[seq.length - 1];
      } else if (it.seq) {   // Ringe hintereinander (Umlauf „ring“/„spiral“): eine durchgehende Bahn, A in einem Zug geplant
        seq = it.seq; hintStart = seq[0]; endPt = seq[seq.length - 1];
      } else {
      let order = orderLoop(it.L, it.area, li === 0 ? null : hintStart, !!(li & 1));
      if (!it.L.closed && li > 0 && endPt) {   // offene Linie (Sprosse): die Richtung, deren Anfang näher am Ende der vorigen liegt
        const o2 = orderLoop(it.L, it.area, null, !(li & 1));
        if (dist3(o2.pts[0], endPt) < dist3(order.pts[0], endPt) - 1e-9) order = o2;
      }
      hintStart = order.pts[0]; endPt = order.pts[order.pts.length - 1];
      seq = sampleLoop(order, ds);
      }
      if (seq.length < 2) return;
      const n0 = seq.length;
      let Q, vok; ({ seq, Q, vok } = planA(seq, li > 0 ? lastA : null));
      if (cb.timing) { cb.timing.n_roh = (cb.timing.n_roh || 0) + n0; cb.timing.n_nach = (cb.timing.n_nach || 0) + seq.length; }
      // Ring um eine Schaufel (Schichten über der Nabe) bzw. am Fuß getrennte Linie: Schafft der Fräser ihn nicht ganz herum
      // (Lücke – 4-Achs: an der Kante müsste der Schaft durch die Nachbarschaufel schwenken), fährt er diese Schaufel ab dort
      // seitenweise zu Ende – eine Seite über alle Lagen, dann die andere – statt bei jedem Ring an jeder Kante umzusetzen
      if (!it.floor && (it.L ? (it.L.root || mode === 'hub') : (it.seq && mode === 'hub'))) {
        let runs = [], r0 = -1;
        for (let i = 0; i <= seq.length; i++) {
          const ok = i < seq.length && Q[i];
          if (ok && r0 >= 0 && Math.abs(Q[i][3] - Q[i - 1][3]) > 30) { runs.push([r0, i]); r0 = -1; }   // Sprung in A: dort setzt er ohnehin um
          if (ok) { if (r0 < 0) r0 = i; } else if (r0 >= 0) { runs.push([r0, i]); r0 = -1; }
        }
        let from = 0;
        if (!sided && runs.length >= 2) {
          sided = true;
          if (it.seq) {   // Ringe hintereinander: bis zur ersten Lücke noch ganz herum
            from = runs[0][1];
            flush(); emit(seq.slice(0, from), Q.slice(0, from), vok.slice(0, from), li, it.lv);
            runs = runs.slice(1);
          }
        }
        if (sided) {
          for (let i = from; i < seq.length; i++) if (!Q[i]) { skipped++; if (skipPts.length < 60000) skipPts.push(seq[i][0], seq[i][1], seq[i][2]); }
          // an den Kanten teilen (Seite = Vorzeichen der Normalen um die Achse, mit Spielraum, damit Rauschen nicht teilt)
          const tg = (i) => { const p = seq[i], r = Math.hypot(p[1], p[2]) || 1; return (-p[2] * p[3][1] + p[1] * p[3][2]) / r; };
          const pieces = [];
          for (const [i0, i1] of runs) {
            let st = 0, z = i0, a0 = i0;
            for (let i = i0; i < i1; i++) {
              const t = tg(i);
              if (i > i0 && (tg(i - 1) > 0) !== (t > 0)) z = i;
              if (st === 0) { if (Math.abs(t) > 0.2) st = Math.sign(t); }
              else if (t * st < -0.2) { if (z - a0 >= 2) { pieces.push([a0, z]); a0 = z; } st = -st; }
            }
            if (i1 - a0 >= 2) pieces.push([a0, i1]);
          }
          block.push({ seq, Q, vok, runs: pieces, lvs: pieces.map(([i0, i1]) => { let v = 0; for (let i = i0; i < i1; i++) v += levelOf(seq[i]); return v / (i1 - i0); }) });
          return;
        }
      }
      flush();
      emit(seq, Q, vok, li, it.lv);
    });
    flush();
    ti++;
  }
  if (skipped) warnings.push(`${skipped} von ${skipped + placed} Punkten an den Flanken nicht erreichbar (Fräser stößt in jeder Neigung an).`);
  curTag = 3;
  const last = mv.last(); if (last && last[2] < safeZ) mv.push(MOVE.RAPID, last[0], last[1], safeZ, last[3], 0);
  // Sätze zusammenfassen: Folgen kurzer Schnittsätze, die auf einer Sehne liegen (Abweichung ≤ 0,004 mm, Winkelschritt wie beim
  // Verdichten, Sehne innen frei), werden ein Satz – 3 bis 5 mal weniger Zeilen für die Steuerung. Kantenrollen und Ringenden bleiben.
  const before = mv.A.length;
  if (op.simplify !== false) {
    const m = mv.m, A = mv.A, N = A.length, keep = new Uint8Array(N).fill(1), TOL = 0.004;
    const P = (k) => [m[5 * k + 1], m[5 * k + 2], m[5 * k + 3], A[k]], rad = (k) => Math.max(0.5, Math.hypot(m[5 * k + 2], m[5 * k + 3] + R));
    const ok = (k) => m[5 * k] === MOVE.CUT && !tags[k];
    let i = 0;
    while (i < N - 2) {
      if (!ok(i) || !ok(i + 1) || !ok(i + 2)) { i++; continue; }
      let best = i + 1, e = i + 2;
      const cum = [0, Math.hypot(m[5 * (i + 1) + 1] - m[5 * i + 1], m[5 * (i + 1) + 2] - m[5 * i + 2], m[5 * (i + 1) + 3] - m[5 * i + 3], (A[i + 1] - A[i]) * D2R * rad(i + 1))];
      while (e < N && ok(e) && e - i <= 60) {
        const k = e - 1; cum.push(cum[cum.length - 1] + Math.hypot(m[5 * e + 1] - m[5 * k + 1], m[5 * e + 2] - m[5 * k + 2], m[5 * e + 3] - m[5 * k + 3], (A[e] - A[k]) * D2R * rad(e)));
        const a = P(i), b = P(e), tot = cum[cum.length - 1], dAmax = Math.min(MAXDA, 2 * Math.acos(Math.max(0, 1 - SAG / rad(e))) * R2D);
        if (Math.abs(b[3] - a[3]) > dAmax || dist3(a, b) > 1.0) break;
        let fine = true;
        for (let q = i + 1; q < e && fine; q++) {
          const u = tot > 0 ? cum[q - i] / tot : 0;
          if (Math.hypot(m[5 * q + 1] - (a[0] + (b[0] - a[0]) * u), m[5 * q + 2] - (a[1] + (b[1] - a[1]) * u), m[5 * q + 3] - (a[2] + (b[2] - a[2]) * u), (A[q] - (a[3] + (b[3] - a[3]) * u)) * D2R * rad(q)) > TOL) fine = false;
        }
        if (!fine) break;
        best = e; e++;
      }
      while (best > i + 1 && !inner(P(i), P(best))) best = i + 1 + ((best - i - 1) >> 1);   // Sehne innen frei? sonst kürzer
      if (best > i + 1) { for (let q = i + 1; q < best; q++) keep[q] = 0; i = best; } else i++;
    }
    const m2 = [], A2 = [], t2 = [];
    for (let k = 0; k < N; k++) if (keep[k]) { for (let c = 0; c < 5; c++) m2.push(m[5 * k + c]); A2.push(A[k]); t2.push(tags[k]); }
    mv.m = m2; mv.A = A2; tags.length = 0; for (const t of t2) tags.push(t);
  }
  return { moves: Float64Array.from(mv.m), A: Float64Array.from(mv.A), warnings, levels: levels.length, passes: nPasses, mode, movesBefore: before, tags: Uint8Array.from(tags), skipPts: Float32Array.from(skipPts), approaches: appLog };
}
