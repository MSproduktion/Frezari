// 4-Achs-Bearbeitung mit Drehachse A um X (Carvera Air mit 4.-Achs-Modul, später allgemein).
//
// Koordinaten: Teil (Modell) liegt mit seiner Drehachse auf X, Y0/Z0 auf der Achse. Bei A = a liegt ein Teilpunkt p in
// der Maschine bei Rx(a)·p (Rechte-Hand-Regel um +X, Firmware ≥ 0.9.6). Das Werkzeug steht immer senkrecht (Spitze nach
// unten). Jede A-Stellung ist damit eine 3-Achs-Aufgabe im „Rahmen“ a: Modell um a gedreht, Werkzeug von oben.
//
// Rohteil-Zustand: Außenradius-Karte R(x, θ) – je Scheibe x und Teilwinkel θ der äußerste Materialradius. Abtrag von
// außen macht ihn kleiner; Hohlräume unter Überhängen bleiben „voll“ (vorsichtig: höchstens Luft fräsen, nie anstoßen).

import { NEG } from './grid.js';
import { MOVE, STRIDE, partDist } from './toolpath.js';
import { MeshQuery } from './finish.js';
import { flatProf as flatKern, profOffset } from './tools.js';
import { diskMax } from './grid.js';

// Werkzeugkörper für Kollisionen: Schneide, Schaft (falls dicker als die Schneide, ab Schneidenlänge) und Spannmutter
// (ab Ausspannlänge). Carvera Air: ER11-Mutter, Ø 16 mm. Jeder Teil gilt nach oben als unendlich lang (sicher).
export const HOLDER_D = 16;
const flatProf = (R) => ({ kind: 'flat', R, p: () => 0, isFlat: true, flute: 1e9, desc: flatKern(R).desc });
export function toolBodyParts(prof, tool, holderD = HOLDER_D) {
  const parts = [{ prof, lift: 0 }];
  const Rs = Math.max(0, (+tool?.shankDiameter || 0) / 2);
  if (Rs > prof.R + 1e-6) parts.push({ prof: flatProf(Rs), lift: prof.flute });
  const st = +tool?.stickout || 0;
  if (st > 0 && holderD / 2 > Math.max(prof.R, Rs) + 1e-6) parts.push({ prof: flatProf(holderD / 2), lift: st });
  return parts;
}

const TAU = Math.PI * 2;
// Werkzeugform seitlich um d vergrößert (seitliches Aufmaß beim Absenken)
export function grownProf(prof, d) {
  if (!(d > 0)) return prof;
  if (prof.isFlat) return flatProf(prof.R + d);
  const p = prof.p;
  return { kind: 'grown', R: prof.R + d, p: (r) => p(Math.max(0, r - d)), isFlat: false, flute: prof.flute, desc: prof.desc ? profOffset(prof, d).desc : null };
}

// Netz um X drehen (Maschine = Rx(a)·Teil)
export function rotX(pos, a, out = null) {
  const n = pos.length / 3, c = Math.cos(a), s = Math.sin(a), r = out || new Float32Array(pos.length);
  for (let i = 0; i < n; i++) {
    const y = pos[3 * i + 1], z = pos[3 * i + 2];
    r[3 * i] = pos[3 * i]; r[3 * i + 1] = c * y - s * z; r[3 * i + 2] = s * y + c * z;
  }
  return r;
}
// Achsen-Basis: Zeilen = Richtungen der Datei, die zu X (Drehachse), Y und Z der Maschine werden (rechtshändig).
// axis 'x' | 'y' | 'z' = Achse der Datei; 'dir' mit dir = [dx, dy, dz] = beliebige Richtung (z. B. aus einer angeklickten Fläche).
export function axisBasis(axis = 'z', dir = null) {
  if (axis === 'dir' && Array.isArray(dir) && Math.hypot(dir[0], dir[1], dir[2]) > 1e-9) {
    const l = Math.hypot(dir[0], dir[1], dir[2]), X = dir.map(v => v / l);
    // Y quer dazu: möglichst nah an der Achse der Datei, die sonst Y würde (stabile Wahl, keine Sprünge bei kleinen Kippungen)
    const ref = Math.abs(X[2]) > 0.9 ? [1, 0, 0] : Math.abs(X[0]) > 0.9 ? [0, 1, 0] : [0, 0, 1];
    let Z = [X[1] * ref[2] - X[2] * ref[1], X[2] * ref[0] - X[0] * ref[2], X[0] * ref[1] - X[1] * ref[0]];
    const lz = Math.hypot(Z[0], Z[1], Z[2]); Z = Z.map(v => v / lz);
    const Y = [Z[1] * X[2] - Z[2] * X[1], Z[2] * X[0] - Z[0] * X[2], Z[0] * X[1] - Z[1] * X[0]];
    return [X, Y, Z];
  }
  if (axis === 'x') return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  if (axis === 'y') return [[0, 1, 0], [0, 0, 1], [1, 0, 0]];
  return [[0, 0, 1], [1, 0, 0], [0, 1, 0]];
}
// Modell mit seiner Drehachse (Modellachse 'x' | 'y' | 'z' oder 'dir', flip = andersherum) auf X legen, Y/Z auf die Achse
// (Mitte der Umgrenzung quer zur Achse), Teil-Ende rechts bei x = xRight.
// opt (seit 14.11.2026, alle frei lassbar): dir – Richtung bei axis 'dir'; center – [y, z] Mitte quer zur Achse in der
// Basis (statt Mitte der Umgrenzung, z. B. Kreismitte eines Zapfens); off – [y, z] Teil außermittig verschieben (mm);
// angle – Teil um die Drehachse drehen (Grad, Lage bei A = 0: was oben liegt).
export function placeOnAxis(pos, axis = 'z', flip = false, xRight = 0, opt = {}) {
  const n = pos.length / 3, out = new Float32Array(pos.length);
  const B = axisBasis(axis, opt.dir), [bx, by, bz] = B;
  for (let i = 0; i < n; i++) {
    const x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2];
    // rechtshändige Umordnung: Achse -> X
    let X = bx[0] * x + bx[1] * y + bx[2] * z, Y = by[0] * x + by[1] * y + by[2] * z, Z = bz[0] * x + bz[1] * y + bz[2] * z;
    if (flip) { X = -X; Y = -Y; }
    out[3 * i] = X; out[3 * i + 1] = Y; out[3 * i + 2] = Z;
  }
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < n; i++) { const X = out[3 * i], Y = out[3 * i + 1], Z = out[3 * i + 2]; if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y; if (Z < z0) z0 = Z; if (Z > z1) z1 = Z; }
  const ctr = Array.isArray(opt.center) && opt.center.every(Number.isFinite) ? opt.center : null;
  const off = Array.isArray(opt.off) ? opt.off.map(v => +v || 0) : [0, 0];
  const dy = ctr ? -(flip ? -ctr[0] : ctr[0]) : -(y0 + y1) / 2, dz = ctr ? -ctr[1] : -(z0 + z1) / 2;
  const dx = xRight - x1, ang = (+opt.angle || 0) * Math.PI / 180, ca = Math.cos(ang), sa = Math.sin(ang), turn = Math.abs(ang) > 1e-12;
  let rmax = 0;
  for (let i = 0; i < n; i++) {
    out[3 * i] += dx;
    let Y = out[3 * i + 1] + dy, Z = out[3 * i + 2] + dz;
    if (turn) { const t = ca * Y - sa * Z; Z = sa * Y + ca * Z; Y = t; }
    Y += off[0]; Z += off[1];   // außermittig: in Maschinenrichtung bei A0 (nach der Drehung um die Achse)
    out[3 * i + 1] = Y; out[3 * i + 2] = Z;
    rmax = Math.max(rmax, Math.hypot(Y, Z));
  }
  return { pos: out, xmin: x0 + dx, xmax: x1 + dx, rmax, shift: [dx, dy + off[0], dz + off[1]], basis: B };
}
// Angeklickte Fläche (Dreiecke tris als Float32Array, 9 Werte je Dreieck, Koordinaten der Datei) für die Drehachse:
// eben → { kind: 'plane', dir: Flächennormale } (die Fläche wird die rechte Stirnseite);
// gewölbt (Zylinder, Bohrung, Kegel) → { kind: 'round', dir: Achse (Richtung, zu der alle Normalen quer stehen) }.
export function faceAxis(tris) {
  const N = [0, 0, 0], C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; let area = 0;
  for (let o = 0; o + 8 < tris.length; o += 9) {
    const ux = tris[o + 3] - tris[o], uy = tris[o + 4] - tris[o + 1], uz = tris[o + 5] - tris[o + 2], vx = tris[o + 6] - tris[o], vy = tris[o + 7] - tris[o + 1], vz = tris[o + 8] - tris[o + 2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], a = Math.hypot(n[0], n[1], n[2]);
    if (a < 1e-12) continue;
    area += a; for (let i = 0; i < 3; i++) { N[i] += n[i]; for (let j = 0; j < 3; j++) C[i][j] += n[i] * n[j] / a; }
  }
  if (!area) return null;
  const ln = Math.hypot(N[0], N[1], N[2]);
  if (ln > 0.98 * area) return { kind: 'plane', dir: N.map(v => v / ln) };
  // kleinster Eigenvektor von C (Potenzverfahren auf trace·I − C)
  const tr = C[0][0] + C[1][1] + C[2][2];
  let v = [1, 0.7, 0.3];
  for (let it = 0; it < 200; it++) {
    const w = [0, 1, 2].map(i => tr * v[i] - (C[i][0] * v[0] + C[i][1] * v[1] + C[i][2] * v[2]));
    const l = Math.hypot(w[0], w[1], w[2]); if (l < 1e-15) break; v = w.map(x => x / l);
  }
  return { kind: 'round', dir: v };
}
// Kreis durch Punkte (2D, je [y, z]) – Ausgleichskreis (Kasa); liefert { c: [y, z], r } oder null
export function fitCircle2(pts) {
  const n = pts.length; if (n < 3) return null;
  let my = 0, mz = 0; for (const p of pts) { my += p[0]; mz += p[1]; } my /= n; mz /= n;
  let Suu = 0, Suv = 0, Svv = 0, Suuu = 0, Svvv = 0, Suvv = 0, Svuu = 0;
  for (const p of pts) { const u = p[0] - my, v = p[1] - mz; Suu += u * u; Suv += u * v; Svv += v * v; Suuu += u * u * u; Svvv += v * v * v; Suvv += u * v * v; Svuu += v * u * u; }
  const det = Suu * Svv - Suv * Suv; if (Math.abs(det) < 1e-12) return null;
  const b1 = (Suuu + Suvv) / 2, b2 = (Svvv + Svuu) / 2;
  const uc = (b1 * Svv - b2 * Suv) / det, vc = (Suu * b2 - Suv * b1) / det;
  return { c: [uc + my, vc + mz], r: Math.sqrt(uc * uc + vc * vc + (Suu + Svv) / n) };
}

// ---------------------------------------------------------------------------
// Außenradius-Karte R(x, θ) mit Lücke (radiales Dexel-Modell, bewährt in der Abtragssimulation)
// Je Strahl (x-Scheibe, Teilwinkel): Material = [0, R] – oder, wenn eine Lücke besteht (G1 > G0), [0, G0] ∪ [G1, R].
// Die Lücke entsteht, wenn ein Schaftfräser einen Strahl in der Mitte durchschneidet, die äußere Spitze aber stehen
// lässt (Fräser steht tief, Strahl liegt am Rand seines Streifens). Mehr als eine Lücke je Strahl wird vorsichtig
// zusammengefasst (es bleibt eher zu viel Material als zu wenig). R ist immer der äußerste Materialradius.
// ---------------------------------------------------------------------------
// Verteiltes Abfahren (seit 04.12.2026): Mit gemeinsamem Speicher (SharedArrayBuffer) liegt die Karte für alle
// Prozessorkerne im selben Speicher. Jeder Kern übernimmt Fenster aus je RAD_WIN Scheiben und fährt darin alle
// Fräserstellungen in derselben Reihenfolge ab wie allein – jede Zelle sieht dieselben Abträge, das Ergebnis ist
// bitgenau gleich, egal wie viele Kerne (tests/radpar.js). Zähler sind ganzzahlig (Summen unabhängig von der Reihenfolge).
let PAR = null;
export function setRadPar(p) { PAR = p; }
export const RAD_WIN = 32;   // Scheiben je Fenster (Vielfaches von 8 = Block der Vorauswahl)
export const VOL_UNIT = 1e9; // Abtragsvolumen ganzzahlig in 1e-9 mm³ (cutV)
const SAB = typeof SharedArrayBuffer === 'function' ? SharedArrayBuffer : null;
const useShared = () => !!(PAR && SAB);
const newArr = (C, n) => useShared() ? new C(new SAB(n * C.BYTES_PER_ELEMENT)) : new C(n);
const copyArr = (a) => { if (!useShared()) return a.slice(); const c = new a.constructor(new SAB(a.byteLength)); c.set(a); return c; };
let RAD_SEQ = 0;

export class RadMap {
  // x0..x1 Länge des Rohteils (x0 = Futterseite links), dx Scheibenbreite, nth Winkelschritte, r0 Rohteilradius
  constructor(x0, x1, dx, nth, r0) {
    this.x0 = x0; this.dx = dx; this.nx = Math.max(1, Math.ceil((x1 - x0) / dx)); this.nth = nth; this.dth = TAU / nth; this.r0 = r0;
    this.id = ++RAD_SEQ; this.lo = 0; this.hi = this.nx;   // lo/hi: Fenster (verteiltes Abfahren), sonst alle Scheiben
    this.R = newArr(Float32Array, this.nx * nth).fill(r0);
    this.G0 = newArr(Float32Array, this.nx * nth); this.G1 = newArr(Float32Array, this.nx * nth);   // Lücke (G1 > G0)
    this.deep = 0; this.minDeep = 0.03; this.maxCut = 0;   // Abtrag dicker als minDeep (mm) zählt als echter Materialkontakt
    this.cos0 = newArr(Float64Array, nth); this.sin0 = newArr(Float64Array, nth);
    for (let j = 0; j < nth; j++) { const th = (j + 0.5) * this.dth; this.cos0[j] = Math.cos(th); this.sin0[j] = Math.sin(th); }
    this.maxR = newArr(Float32Array, this.nx).fill(r0);
    this.dirty = newArr(Uint8Array, this.nx);
    this._rayJ = new Int32Array(nth);
    this._rayCp = new Float64Array(nth); this._raySp = new Float64Array(nth); this._rayInvCp = new Float64Array(nth);
    this._rayTz0 = new Float64Array(nth); this._rayTz1 = new Float64Array(nth);
    // Vorauswahl der Strahlen (nur Tempo, Ergebnis bitgenau gleich): BM = obere Schranke des Radius je Block aus 8 Scheiben
    // und Strahl. Abtragen senkt R nur – die Schranke bleibt gültig; BL markiert Einträge, die enger gerechnet werden können.
    // Wer R von außen erhöht (Stand zurücksetzen), ruft invalidate().
    this.nb = Math.ceil(this.nx / 8);
    this.BM = newArr(Float32Array, this.nb * nth).fill(r0); this.BL = newArr(Uint8Array, this.nb * nth);
  }
  invalidate() { this.dirty.fill(1); this.BL.fill(1); }
  // Feinkarte: Strahl k mit bis zu K Lücken – Lücke 0 in G0/G1, weitere in GX (je Strahl 2·(K−1) Werte, leer: g1 ≤ g0).
  // Abtrag [t0, t1] (t1 ≥ R: alles ab t0). Gibt die abgetragene Materiallänge zurück (dry: nur rechnen).
  // Mehr als K Lücken: die kleinste wird wieder gefüllt (vorsichtig: lieber Material zeigen als zu wenig).
  _cutMulti(k, t0, t1, Rc, dry) {
    const K = this.K, GX = this.GX, gx = k * 2 * (K - 1), A = this._ga || (this._ga = new Float64Array(2 * K + 2));
    let n = 0;
    if (this.G1[k] > this.G0[k]) { A[0] = this.G0[k]; A[1] = this.G1[k]; n = 1; }
    for (let q = 0; q < K - 1; q++) { const a = GX[gx + 2 * q], b = GX[gx + 2 * q + 1]; if (b > a) { A[2 * n] = a; A[2 * n + 1] = b; n++; } }
    // abgetragene Länge: [t0, min(t1, R)] ohne Lücken
    const te = t1 < Rc ? t1 : Rc;
    let rem = te - t0;
    for (let q = 0; q < n; q++) { const a = A[2 * q] > t0 ? A[2 * q] : t0, b = A[2 * q + 1] < te ? A[2 * q + 1] : te; if (b > a) rem -= b - a; }
    if (rem <= 1e-6 || dry) return rem;
    let R2 = Rc;
    if (t1 >= Rc) {
      // alles ab t0 weg; liegt t0 in einer Lücke, endet das Material an deren Unterkante
      R2 = t0;
      for (let again = true; again;) { again = false; for (let q = 0; q < n; q++) if (A[2 * q] < R2 && A[2 * q + 1] >= R2) { R2 = A[2 * q]; again = true; } }
      let m = 0; for (let q = 0; q < n; q++) if (A[2 * q + 1] < R2) { A[2 * m] = A[2 * q]; A[2 * m + 1] = A[2 * q + 1]; m++; }
      n = m;
    } else {
      let n0 = t0, n1 = t1, m = 0, touch = false;
      for (let q = 0; q < n; q++) { const a = A[2 * q], b = A[2 * q + 1]; if (a <= n1 && b >= n0) touch = true; }
      if (!touch && n1 - n0 < 0.005) return 0;
      for (let q = 0; q < n; q++) { const a = A[2 * q], b = A[2 * q + 1]; if (a <= n1 && b >= n0) { if (a < n0) n0 = a; if (b > n1) n1 = b; } else { A[2 * m] = a; A[2 * m + 1] = b; m++; } }
      n = m;
      if (n1 >= R2) {
        R2 = n0;
        for (let again = true; again;) { again = false; for (let q = 0; q < n; q++) if (A[2 * q] < R2 && A[2 * q + 1] >= R2) { R2 = A[2 * q]; again = true; } }
        let w = 0; for (let q = 0; q < n; q++) if (A[2 * q + 1] < R2) { A[2 * w] = A[2 * q]; A[2 * w + 1] = A[2 * q + 1]; w++; }
        n = w;
      } else { A[2 * n] = n0; A[2 * n + 1] = n1; n++; }
      while (n > K) { this.gapDrop = (this.gapDrop || 0) + 1; let s = 0; for (let q = 1; q < n; q++) if (A[2 * q + 1] - A[2 * q] < A[2 * s + 1] - A[2 * s]) s = q; for (let q = s; q < n - 1; q++) { A[2 * q] = A[2 * q + 2]; A[2 * q + 1] = A[2 * q + 3]; } n--; }
    }
    // aufsteigend zurückschreiben
    for (let q = 1; q < n; q++) { const a = A[2 * q], b = A[2 * q + 1]; let w = q - 1; while (w >= 0 && A[2 * w] > a) { A[2 * w + 2] = A[2 * w]; A[2 * w + 3] = A[2 * w + 1]; w--; } A[2 * w + 2] = a; A[2 * w + 3] = b; }
    this.R[k] = R2;
    if (n > 0) { this.G0[k] = A[0]; this.G1[k] = A[1]; } else { this.G0[k] = 0; this.G1[k] = 0; }
    for (let q = 0; q < K - 1; q++) { if (q + 1 < n) { GX[gx + 2 * q] = A[2 * q + 2]; GX[gx + 2 * q + 1] = A[2 * q + 3]; } else { GX[gx + 2 * q] = 0; GX[gx + 2 * q + 1] = 0; } }
    return rem;
  }
  // Lücken des Strahls k (aufsteigend) nach out (Paare), Anzahl zurück
  gapsOf(k, out) {
    let n = 0;
    if (this.G1[k] > this.G0[k]) { out[0] = this.G0[k]; out[1] = this.G1[k]; n = 1; }
    if (this.GX) { const gx = k * 2 * (this.K - 1); for (let q = 0; q < this.K - 1; q++) { const a = this.GX[gx + 2 * q], b = this.GX[gx + 2 * q + 1]; if (b > a) { out[2 * n] = a; out[2 * n + 1] = b; n++; } } }
    return n;
  }
  // größter Radius im Block b (Scheiben 8b … 8b+7) auf Strahl j (obere Schranke, bei Bedarf neu gerechnet)
  blockMax(b, j) {
    const q = b * this.nth + j;
    if (this.BL[q]) {
      const M = this.R, nth = this.nth, e = Math.min(this.nx, 8 * b + 8) * nth;
      let m = 0; for (let k = 8 * b * nth + j; k < e; k += nth) if (M[k] > m) m = M[k];
      this.BM[q] = m; this.BL[q] = 0;
    }
    return this.BM[q];
  }
  clone() {
    const c = Object.create(RadMap.prototype); Object.assign(c, this);
    c.id = ++RAD_SEQ; c.lo = 0; c.hi = this.nx;
    c.R = copyArr(this.R); c.G0 = copyArr(this.G0); c.G1 = copyArr(this.G1);
    c.maxR = copyArr(this.maxR); c.dirty = copyArr(this.dirty); c.BM = copyArr(this.BM); c.BL = copyArr(this.BL);
    if (this.GX) c.GX = copyArr(this.GX);
    c._rayJ = new Int32Array(this.nth);
    c._rayCp = new Float64Array(this.nth); c._raySp = new Float64Array(this.nth); c._rayInvCp = new Float64Array(this.nth);
    c._rayTz0 = new Float64Array(this.nth); c._rayTz1 = new Float64Array(this.nth);
    return c;
  }
  xc(i) { return this.x0 + (i + 0.5) * this.dx; }
  sliceMax(i) {
    if (this.dirty[i]) {
      const M = this.R, base = i * this.nth, end = base + this.nth;
      let m = 0; for (let k = base; k < end; k++) if (M[k] > m) m = M[k];
      this.maxR[i] = m; this.dirty[i] = 0;
    }
    return this.maxR[i];
  }
  // Abtrag eines senkrechten Werkzeugs (Profil prof: R, p(d) konvex) mit Spitze (xt, yt, zt) bei A = a.
  // dry: nur prüfen (Strahlen mit Abtrag dicker als minDeep), nichts ändern.
  stamp(prof, xt, yt, zt, a, dry = false) {
    if (zt >= this.r0) return 0;
    const Rt = prof.R, p = prof.p, flat = prof.isFlat, nth = this.nth, dth = this.dth, M = this.R, G0 = this.G0, G1 = this.G1;
    const i0 = Math.max(this.lo, Math.floor((xt - Rt - this.x0) / this.dx)), i1 = Math.min(this.hi - 1, Math.floor((xt + Rt - this.x0) / this.dx));
    if (i0 > i1) return 0;
    let rMax = 0;
    for (let i = i0; i <= i1; i++) {
      let rm = this.maxR[i];
      if (dry && this.dirty[i] && zt < rm) rm = this.sliceMax(i);
      if (rm > rMax) rMax = rm;
    }
    if (zt >= rMax) return 0;
    // Winkelbereich (Maschine), in dem die Werkzeugzone (Streifen |y−yt| ≤ R, z ≥ zt) im Rohteil liegen kann
    const rng = angRange(yt, zt, Rt, this.r0);
    if (!rng) return 0;
    const jA = Math.floor((rng[0] - a) / dth), jB = Math.min(jA + nth - 1, Math.ceil((rng[1] - a) / dth));
    const ca = Math.cos(a), sa = Math.sin(a), cos0 = this.cos0, sin0 = this.sin0;
    const rayJ = this._rayJ, rayCp = this._rayCp, raySp = this._raySp, rayInvCp = this._rayInvCp, rayTz0 = this._rayTz0, rayTz1 = this._rayTz1;
    let nRays = 0, minTz0 = Infinity;
    const b0 = i0 >> 3, b1 = i1 >> 3;
    for (let jj = jA; jj <= jB; jj++) {
      const j = ((jj % nth) + nth) % nth;
      const c0 = cos0[j], s0 = sin0[j], cp = c0 * ca - s0 * sa, sp = s0 * ca + c0 * sa;
      let tz0 = 0, tz1 = Infinity;
      if (sp > 1e-12) { tz0 = Math.max(0, zt / sp); if (tz0 >= rMax) continue; }
      else if (sp < -1e-12) { if (zt > 0) continue; tz1 = zt / sp; if (tz1 <= 0) continue; }
      else if (zt > 0) continue;
      if (Math.abs(cp) <= 1e-12 && Math.abs(yt) > Rt) continue;
      // Vorauswahl: Abschnitt mit dem breitesten Streifen (w = Rt) – jede Scheibe hat w ≤ Rt, ihr Abschnitt liegt darin.
      // Liegt er ganz über dem größten Radius dieses Strahls in den Scheiben i0 … i1, trägt der Strahl nirgends ab.
      {
        let w0 = tz0, w1 = tz1;
        if (Math.abs(cp) > 1e-12) {
          const inv = 1 / cp, ra = (yt - Rt) * inv, rb = (yt + Rt) * inv;
          if (ra < rb) { if (ra > w0) w0 = ra; if (rb < w1) w1 = rb; } else { if (rb > w0) w0 = rb; if (ra < w1) w1 = ra; }
          if (w1 < w0 - 1e-7) continue;
        }
        let bm = 0; for (let b = b0; b <= b1 && bm <= w0; b++) { const v = this.blockMax(b, j); if (v > bm) bm = v; }
        if (w0 - 1e-7 >= bm) continue;
      }
      rayJ[nRays] = j; rayCp[nRays] = cp; raySp[nRays] = sp;
      rayInvCp[nRays] = Math.abs(cp) > 1e-12 ? 1 / cp : 0;
      rayTz0[nRays] = tz0; rayTz1[nRays] = tz1;
      if (tz0 < minTz0) minTz0 = tz0;
      nRays++;
    }
    if (!nRays) return 0;
    let changed = 0;
    // Zähler lokal (gleiche Rechnung, gleiche Reihenfolge – nur ohne Eigenschaftszugriffe in der innersten Schleife)
    const hasV = this.cutV !== undefined, dxm = this.dx, minDeep = this.minDeep, BL = this.BL, GX = this.GX, GK = GX ? 2 * (this.K - 1) : 0;
    let cutV = hasV ? this.cutV : 0, deep = this.deep, maxCut = this.maxCut;
    for (let i = i0; i <= i1; i++) {
      if (minTz0 >= this.maxR[i]) continue;
      const ddx = this.xc(i) - xt; if (Math.abs(ddx) > Rt) continue;
      const w = Math.sqrt(Rt * Rt - ddx * ddx), dx2 = ddx * ddx, base = i * nth, smax = this.maxR[i];
      const yLo = yt - w, yHi = yt + w, yIn = Math.abs(yt) <= w;
      let markDirty = 0;
      for (let r = 0; r < nRays; r++) {
        const j = rayJ[r], k = base + j, Rc = M[k];
        let t0 = rayTz0[r];
        if (t0 >= Rc) continue;
        const invCp = rayInvCp[r];
        let t1 = rayTz1[r];
        // Abschnitt [t0, t1] des Strahls im Werkzeug: Streifen |r·cosφ − yt| ≤ w und r·sinφ ≥ zt (+ Profil)
        if (invCp !== 0) {
          const ra = yLo * invCp, rb = yHi * invCp;
          if (ra < rb) { if (ra > t0) t0 = ra; if (rb < t1) t1 = rb; }
          else { if (rb > t0) t0 = rb; if (ra < t1) t1 = ra; }
        } else if (!yIn) continue;
        if (!(t1 > t0) || t0 >= Rc) continue;
        if (!flat) {
          const cp = rayCp[r], sp = raySp[r];
          const f = (rad) => { const dy = rad * cp - yt; return rad * sp - zt - p(Math.sqrt(dx2 + dy * dy)); };
          if (GX) {
            // Feinkarte fürs Bild: genau. Der Fräser (Profil konvex, Schaft darüber) ist ein konvexer Körper – auf dem Strahl
            // liegt er auf einem Stück [u0, u1], f ist dort konkav. Auch Schnitte, bei denen der äußerste Punkt des Strahls
            // nicht im Fräser liegt (seitlich unter Überhänge: Flanken, Bohren), sonst bliebe im Bild Material stehen.
            const te = Rc < t1 ? Rc : t1;
            if (!(te > t0)) continue;
            if (f(te) >= 0) {
              if (f(t0) < 0) { let a0 = t0, b0 = te; for (let it = 0; it < 26; it++) { const m = (a0 + b0) / 2; if (f(m) >= 0) b0 = m; else a0 = m; } t0 = b0; }
              t1 = te < Rc ? te : Infinity;
            } else {
              if (Math.max(t0 * sp, te * sp) - zt - p(Math.sqrt(dx2)) < 0) continue;   // kann den Fräser nicht treffen
              let a0 = t0, b0 = te;   // Höchstwert von f (konkav): Dreiteilung
              for (let it = 0; it < 40 && b0 - a0 > 1e-6; it++) { const m1 = a0 + (b0 - a0) / 3, m2 = b0 - (b0 - a0) / 3; if (f(m1) < f(m2)) a0 = m1; else b0 = m2; }
              const rm = (a0 + b0) / 2;
              if (f(rm) < 0) continue;
              let lo1 = rm, hi1 = te; for (let it = 0; it < 26; it++) { const m = (lo1 + hi1) / 2; if (f(m) >= 0) lo1 = m; else hi1 = m; }
              if (f(t0) < 0) { let lo0 = t0, hi0 = rm; for (let it = 0; it < 26; it++) { const m = (lo0 + hi0) / 2; if (f(m) >= 0) hi0 = m; else lo0 = m; } t0 = hi0; }
              t1 = lo1;
            }
          } else {
            // gewölbtes Profil: nur, wenn der äußerste Punkt im Werkzeug liegt (Eintritt per Bisektion) – vorsichtig, so rechnen
            // die Bahnen und die Prüfung
            if (Rc > t1 || f(Rc) < 0) continue;
            if (f(t0) < 0) { let a0 = t0, b0 = Rc; for (let it = 0; it < 22; it++) { const m = (a0 + b0) / 2; if (f(m) >= 0) b0 = m; else a0 = m; } t0 = b0; }
            t1 = Infinity;
          }
        }
        // Feinkarte (mehrere Lücken je Strahl, nur Anzeige): eigener Abtrag, wenn der Strahl schon Zusatzlücken hat oder
        // eine zweite Lücke entstünde – sonst ist der übliche Weg unten genau gleich (und schneller)
        if (GX && (GX[k * GK + 1] > GX[k * GK] || (G1[k] > G0[k] && t1 < Rc && !(t0 <= G1[k] && t1 >= G0[k])))) {
          const rem = this._cutMulti(k, t0, t1, Rc, dry);
          if (rem <= 1e-6) continue;
          if (dry) { if (rem > minDeep) return 1; continue; }
          changed++;
          const R2 = M[k];
          if (R2 < Rc) { BL[(i >> 3) * nth + j] = 1; if (Rc >= smax - 1e-5) markDirty = 1; }
          if (rem > minDeep) deep++; if (rem > maxCut) maxCut = rem;
          continue;
        }
        const g0 = G0[k], g1 = G1[k], gap = g1 > g0;
        // Materialstück im Werkzeug (Länge auf dem Strahl)
        let rem;
        if (gap) {
          const a1 = g0 < t1 ? g0 : t1, b1 = 0 > t0 ? 0 : t0;
          const a2 = Rc < t1 ? Rc : t1, b2 = g1 > t0 ? g1 : t0;
          rem = (a1 > b1 ? a1 - b1 : 0) + (a2 > b2 ? a2 - b2 : 0);
        } else {
          const a1 = Rc < t1 ? Rc : t1;
          rem = a1 > t0 ? a1 - t0 : 0;
        }
        if (rem <= 1e-6) continue;
        if (dry) { if (rem > minDeep) return 1; continue; }
        let R2 = Rc, n0 = g0, n1 = g1;
        if (t1 >= Rc) {
          // alles ab t0 weg (wie bisher); liegt t0 in der Lücke oder darunter, ist das obere Stück ganz weg
          if (!gap) R2 = t0;
          else if (t0 <= g1) { R2 = Math.min(g0, t0); n0 = n1 = 0; }
          else R2 = t0;
        } else if (!gap) {
          if (t1 - t0 < 0.005) continue;
          n0 = t0; n1 = t1;   // Strahl in der Mitte durchgeschnitten: Spitze bleibt
        } else if (t0 <= g1 && t1 >= g0) { n0 = Math.min(g0, t0); n1 = Math.max(g1, t1); }   // Lücke wächst
        else if (t1 - t0 > g1 - g0) { n0 = t0; n1 = t1; }   // zweite Lücke: die größere behalten (vorsichtig)
        else continue;
        if (n1 > n0 && n1 >= R2) { R2 = Math.min(R2, n0); n0 = n1 = 0; }
        if (R2 < Rc - 1e-6 || n0 !== g0 || n1 !== g1) {
          if (hasV) cutV += Math.round(0.5 * ((Rc * Rc - (gap ? g1 * g1 - g0 * g0 : 0)) - (R2 * R2 - (n1 > n0 ? n1 * n1 - n0 * n0 : 0))) * dth * dxm * VOL_UNIT);   // Abtragsvolumen (limitLoad), ganzzahlig
          M[k] = R2; G0[k] = n0; G1[k] = n1; changed++;
          if (R2 < Rc) BL[(i >> 3) * nth + j] = 1;
          if (R2 < Rc && Rc >= smax - 1e-5) markDirty = 1;
          if (rem > minDeep) deep++; if (rem > maxCut) maxCut = rem;
        }
      }
      if (markDirty) this.dirty[i] = 1;
    }
    if (hasV) this.cutV = cutV;
    this.deep = deep; this.maxCut = maxCut;
    return changed;
  }
  // Bewegungen (Maschine, STRIDE) mit A-Werten (Grad je Bewegung) abfahren; Eilgang im Material wird gezählt
  run(moves, A, prof, start = null, checkParts = null) {
    // verteilt, wenn es sich lohnt (ohne Prüfung von Schaft/Mutter – die bleibt der Reihe nach)
    if (!checkParts && PAR && moves.length >= 64 * STRIDE && SAB && this.R.buffer instanceof SAB) {
      const pd = parProf(prof);
      if (pd) return PAR.run(this, moves, A, pd, start);
    }
    return this.runSeq(moves, A, prof, start, checkParts);
  }
  runSeq(moves, A, prof, start = null, checkParts = null) {
    const ev = { rapidIn: 0, rapidAt: null, holder: 0, holderAt: null };
    let px = start ? start[0] : moves[1], py = start ? start[1] : moves[2], pz = start ? start[2] : moves[3], pa = start ? start[3] : A[0];
    const lin = Math.max(0.05, Math.min(0.2, prof.R * 0.3));
    for (let k = 0, o = 0; o < moves.length; o += STRIDE, k++) {
      const t = moves[o], x = moves[o + 1], y = moves[o + 2], z = moves[o + 3], a = A[k];
      if (t === MOVE.DWELL || t === MOVE.SPINDLE) continue;
      if (![x, y, z, a].every(Number.isFinite)) throw new Error(`Ungültige Zahl in Bewegung ${k}`);
      const L = Math.hypot(x - px, y - py, z - pz), rr = Math.max(Math.hypot(py, pz), Math.hypot(y, z), 1);
      const da = (a - pa) * Math.PI / 180;
      const n = Math.max(1, Math.ceil(L / lin), Math.ceil(Math.abs(da) * rr / lin));
      for (let s = 1; s <= n; s++) {
        const u = s / n, xs = px + (x - px) * u, ys = py + (y - py) * u, zs = pz + (z - pz) * u, as = (pa + (a - pa) * u) * Math.PI / 180;
        // Schaft/Spannmutter dürfen kein Material berühren (vor dem Abtrag dieser Stelle prüfen)
        // (schnell: liegt der Teil über dem Rohteilradius, kann er nichts berühren)
        if (checkParts) for (const pt of checkParts) { if (zs + pt.lift >= this.r0) continue; const h = this.stamp(pt.prof, xs, ys, zs + pt.lift, as, true); if (h) { ev.holder += h; if (!ev.holderAt) ev.holderAt = [xs, ys, zs, as * 180 / Math.PI, k]; } }
        const d0 = this.deep, c = zs >= this.r0 ? 0 : this.stamp(prof, xs, ys, zs, as), dc = this.deep - d0;
        if (c && dc && t === MOVE.RAPID) { ev.rapidIn += dc; if (!ev.rapidAt) ev.rapidAt = [x, y, z, a, k]; }
      }
      px = x; py = y; pz = z; pa = a;
    }
    return ev;
  }
  // Draufsicht-Höhenraster im Rahmen a (oberste Materialhöhe je Zelle) für die 3-Achs-Rechnung; Zellen ohne Material: NEG
  heightfield(grid, a) {
    const H = new Float32Array(grid.n).fill(NEG), nth = this.nth, M = this.R;
    const ca = Math.cos(a), sa = Math.sin(a), cos0 = this.cos0, sin0 = this.sin0;
    const cp = new Float64Array(nth), sp = new Float64Array(nth);
    for (let j = 0; j < nth; j++) { cp[j] = cos0[j] * ca - sin0[j] * sa; sp[j] = sin0[j] * ca + cos0[j] * sa; }
    const col = new Float32Array(grid.nx > 0 ? grid.ny : 0);
    for (let gi = 0; gi < grid.nx; gi++) {
      const x = grid.cx(gi);
      // Scheiben, die diese Rasterspalte berühren (vorsichtig: größter Radius)
      const xa = x - grid.h / 2, xb = x + grid.h / 2;
      const i0 = Math.floor((xa - this.x0) / this.dx), i1 = Math.floor((xb - this.x0) / this.dx);
      if (i1 < 0 || i0 >= this.nx) continue;
      col.fill(NEG);
      for (let i = Math.max(0, i0); i <= Math.min(this.nx - 1, i1); i++) {
        const base = i * nth;
        // Rand des Querschnitts: Punkte (R cosφ, R sinφ); je Kante die Höhe über den Spalten
        let qy = M[base] * cp[0], qz = M[base] * sp[0];
        for (let j = 1; j <= nth; j++) {
          const jj = j === nth ? 0 : j, r = M[base + jj];
          const y = r * cp[jj], z = r * sp[jj];
          edgeTop(col, grid, qy, qz, y, z);
          qy = y; qz = z;
        }
      }
      for (let gj = 0; gj < grid.ny; gj++) H[gj * grid.nx + gi] = col[gj];
    }
    return H;
  }
  // oberste Materialhöhe in einer Spalte (x, y) im Rahmen a (Grad) – für sicheres Anfahren
  columnTop(x, y, aDeg) {
    const i = Math.floor((x - this.x0) / this.dx); if (i < 0 || i >= this.nx || Math.abs(y) > this.maxR[i]) return NEG;
    const a = aDeg * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), nth = this.nth, M = this.R, base = i * nth;
    const cos0 = this.cos0, sin0 = this.sin0;
    let top = NEG, r0 = M[base], qy = r0 * (cos0[0] * ca - sin0[0] * sa), qz = r0 * (sin0[0] * ca + cos0[0] * sa);
    for (let j = 1; j <= nth; j++) {
      const jj = j === nth ? 0 : j, r = M[base + jj], c0 = cos0[jj], s0 = sin0[jj];
      const py = r * (c0 * ca - s0 * sa), pz = r * (s0 * ca + c0 * sa);
      if ((qy - y) * (py - y) <= 0) { const t = Math.abs(py - qy) > 1e-12 ? (y - qy) / (py - qy) : 0; const z = qz + (pz - qz) * t; if (z > top) top = z; }
      qy = py; qz = pz;
    }
    return top;
  }
  // höchste Materialstelle unter dem ganzen Fräserkreis (Mitte x, y, Radius R) – für Eilgänge hinunter
  // Abtastung höchstens 0,1 mm (Scheibenbreite): gröber fielen dünne Schaufeln (0,3–1 mm) zwischen die Punkte
  footTop(x, y, aDeg, R) {
    let top = NEG; const st = Math.max(0.05, Math.min(this.dx, 0.1, R / 4));
    for (let u = -R; u <= R + 1e-9; u += st) { const w = Math.sqrt(Math.max(0, R * R - u * u)) + st * 0.5; for (let v = -w; v <= w + 1e-9; v += st) { const t = this.columnTop(x + u, y + v, aDeg); if (t > top) top = t; } }
    return top;
  }
  // Material (mm³) über einer Mindesthöhe – für Messungen
  volume() {
    let v = 0;
    for (let k = 0; k < this.R.length; k++) { const r = this.R[k], g0 = this.G0[k], g1 = this.G1[k]; v += 0.5 * (r * r - (g1 > g0 ? g1 * g1 - g0 * g0 : 0)) * this.dth * this.dx; }
    if (this.GX) for (let q = 0; q < this.GX.length; q += 2) { const a = this.GX[q], b = this.GX[q + 1]; if (b > a) v -= 0.5 * (b * b - a * a) * this.dth * this.dx; }
    return v;
  }
}
// Spalten-Oberkante entlang einer Kante (y0,z0)-(y1,z1) (Kanten des sternförmigen Querschnitts)
function edgeTop(col, grid, y0, z0, y1, z1) {
  const ya = Math.min(y0, y1), yb = Math.max(y0, y1);
  const j0 = Math.max(0, Math.ceil((ya - grid.y0) / grid.h - 0.5)), j1 = Math.min(grid.ny - 1, Math.floor((yb - grid.y0) / grid.h - 0.5));
  for (let j = j0; j <= j1; j++) {
    const y = grid.y0 + (j + 0.5) * grid.h, t = yb - ya > 1e-12 ? (y - y0) / (y1 - y0) : 0;
    const z = z0 + (z1 - z0) * Math.max(0, Math.min(1, t));
    if (z > col[j]) col[j] = z;
  }
  // sehr schmale Kanten zwischen zwei Spaltenmitten: beide Endpunkte der nächsten Spalte zuordnen (vorsichtig)
  const ja = Math.floor((y0 - grid.y0) / grid.h); if (ja >= 0 && ja < grid.ny && z0 > col[ja]) col[ja] = z0;
  const jb = Math.floor((y1 - grid.y0) / grid.h); if (jb >= 0 && jb < grid.ny && z1 > col[jb]) col[jb] = z1;
}
const _angOut = [0, 0], _angAll = [-Math.PI, Math.PI], _angY = new Float64Array(8), _angZ = new Float64Array(8);
// Winkelbereich (Maschine) der Zone {|y−yt| ≤ R, z ≥ zt, y²+z² ≤ r0²} von der Achse aus; null = leer
// Profil für das verteilte Abfahren: aus desc (Form wie im Rechenkern) neu gebaut. Nur wenn es an vielen Stellen
// bitgenau dieselben Werte liefert wie prof.p – sonst null (dann rechnet die Karte der Reihe nach).
const _parProf = new WeakMap();
export function profFromDesc(R, isFlat, d) {
  if (isFlat) return { R, isFlat: true, p: () => 0 };
  const { kind, a, b, c, d: e, flute, shift, clamp } = d;
  const base = kind === 1 ? (r) => (r >= a ? a : a - Math.sqrt(a * a - r * r))
    : kind === 2 ? (r) => { if (r <= a) return 0; const u = Math.min(r - a, b); return b - Math.sqrt(Math.max(0, b * b - u * u)); }
      : kind === 3 ? (r) => (r <= a ? 0 : (r - a) / b)
        : kind === 4 ? (r) => (r <= b ? a - Math.sqrt(Math.max(0, a * a - r * r)) : c + (r - b) / e) : () => 0;
  return { R, isFlat: false, p: (r) => { const q = r < clamp ? r : clamp; if (q <= shift) return 0; const v = base(q - shift); return v < flute ? v : flute; } };
}
export function parProf(prof) {
  if (!prof || !(prof.R > 0)) return null;
  if (_parProf.has(prof)) return _parProf.get(prof);
  let out = null;
  if (prof.isFlat) out = { R: prof.R, isFlat: true };
  else if (prof.desc && typeof prof.p === 'function') {
    const d = prof.desc, q = profFromDesc(prof.R, false, d);
    let same = true;
    for (let k = 0; k <= 400 && same; k++) { const r = prof.R * k / 400 * 1.02; if (!Object.is(q.p(r), prof.p(r))) same = false; }
    if (same) out = { R: prof.R, isFlat: false, desc: { kind: d.kind, a: d.a, b: d.b, c: d.c, d: d.d, flute: d.flute, shift: d.shift, clamp: d.clamp } };
  }
  _parProf.set(prof, out);
  return out;
}
// Ansicht einer (gemeinsamen) Karte für einen Rechenfaden: gleiche Felder, eigene Zähler und Hilfsfelder
export function radView(m) {
  const v = Object.create(RadMap.prototype);
  for (const k of ['id', 'x0', 'dx', 'nx', 'nth', 'dth', 'r0', 'R', 'G0', 'G1', 'cos0', 'sin0', 'maxR', 'dirty', 'nb', 'BM', 'BL', 'minDeep', 'GX', 'K']) v[k] = m[k];
  v.lo = 0; v.hi = v.nx; v.deep = 0; v.maxCut = 0;
  v._rayJ = new Int32Array(v.nth);
  v._rayCp = new Float64Array(v.nth); v._raySp = new Float64Array(v.nth); v._rayInvCp = new Float64Array(v.nth);
  v._rayTz0 = new Float64Array(v.nth); v._rayTz1 = new Float64Array(v.nth);
  return v;
}
// Eine Fensteraufgabe: Scheiben lo … hi−1 der Ansicht v, alle Bewegungen der Reihe nach (gleiche Zwischenpunkte wie
// run bzw. limitLoad). out: Ergebniszeile dieses Rechenfadens.
//  'run': out[0] += tiefe Abträge, out[1] = max. Schnitttiefe, out[2] += tiefe Abträge im Eilgang, out[3] = erste solche Bewegung
//  'll' : out[s] += Abtragsvolumen (ganzzahlig) je Zwischenpunkt s (fortlaufend ab der ersten Bewegung des Stücks)
export function radWindowTask(kind, v, P, lo, hi, out) {
  const { moves, A, start, tick } = P, prof = P.prof, R = prof.R, r0 = v.r0;
  v.lo = lo; v.hi = hi;
  const xa = v.x0 + lo * v.dx - R - v.dx, xb = v.x0 + hi * v.dx + R + v.dx;
  const ll = kind === 'll', lin = ll ? Math.max(0.05, Math.min(0.1, R * 0.2)) : Math.max(0.05, Math.min(0.2, R * 0.3));
  let px = start ? start[0] : moves[1], py = start ? start[1] : moves[2], pz = start ? start[2] : moves[3], pa = start ? start[3] : A[0];
  let si = 0, deep = 0, rapidIn = 0, rapidK = Infinity;
  for (let k = 0, o = 0; o < moves.length; o += STRIDE, k++) {
    if (tick && (k & 4095) === 0) tick();
    const t = moves[o], x = moves[o + 1], y = moves[o + 2], z = moves[o + 3], a = A[k];
    if (t === MOVE.DWELL || t === MOVE.SPINDLE) continue;
    const L = Math.hypot(x - px, y - py, z - pz), rr = Math.max(Math.hypot(py, pz), Math.hypot(y, z), 1), da = (a - pa) * Math.PI / 180;
    const n = Math.max(1, Math.ceil(L / lin), Math.ceil(Math.abs(da) * rr / lin));
    if ((px > x ? px : x) < xa || (px < x ? px : x) > xb) { si += n; px = x; py = y; pz = z; pa = a; continue; }
    for (let s = 1; s <= n; s++, si++) {
      const u = s / n, xs = px + (x - px) * u, ys = py + (y - py) * u, zs = pz + (z - pz) * u, as = (pa + (a - pa) * u) * Math.PI / 180;
      if (ll) {
        if (zs < r0) { v.cutV = 0; v.stamp(prof, xs, ys, zs, as); if (v.cutV) out[si] += v.cutV; }
      } else {
        const d0 = v.deep, c = zs >= r0 ? 0 : v.stamp(prof, xs, ys, zs, as), dc = v.deep - d0;
        if (c && dc && t === MOVE.RAPID) { rapidIn += dc; if (k < rapidK) rapidK = k; }
      }
    }
    px = x; py = y; pz = z; pa = a;
  }
  if (ll) v.cutV = undefined;
  else { out[0] += v.deep; if (v.maxCut > out[1]) out[1] = v.maxCut; out[2] += rapidIn; if (rapidK < out[3]) out[3] = rapidK; v.deep = 0; v.maxCut = 0; }
}

function angRange(yt, zt, R, r0) {
  if (zt >= r0) return null;
  if (yt === 0 && zt > 0) {
    const ym = Math.min(R, Math.sqrt(r0 * r0 - zt * zt)), th = Math.atan2(zt, ym);
    _angOut[0] = th - 1e-6; _angOut[1] = Math.PI - th + 1e-6;
    return _angOut;
  }
  // Zone enthält die Achse -> alle Winkel
  if (Math.abs(yt) <= R && zt <= 0) return _angAll;
  const r02 = r0 * r0 + 1e-9;
  let np = 0;
  for (let s = -1; s <= 1; s += 2) {
    const y = yt + s * R, yy = y * y;
    if (yy + zt * zt <= r02) { _angY[np] = y; _angZ[np++] = zt; }
    const zz = r0 * r0 - yy;
    if (zz >= 0) {
      const z = Math.sqrt(zz);
      if (z >= zt) { _angY[np] = y; _angZ[np++] = z; }
      if (-z >= zt) { _angY[np] = y; _angZ[np++] = -z; }
    }
  }
  const yy = r0 * r0 - zt * zt;
  if (yy >= 0) {
    const y = Math.sqrt(yy);
    if (y >= yt - R && y <= yt + R) { _angY[np] = y; _angZ[np++] = zt; }
    if (-y >= yt - R && -y <= yt + R) { _angY[np] = -y; _angZ[np++] = zt; }
  }
  if (!np) return null;
  // Winkel um die Richtung der Zonenmitte (kein Sprung bei ±π)
  let cy = 0, cz = 0; for (let i = 0; i < np; i++) { cy += _angY[i]; cz += _angZ[i]; }
  const c0 = Math.atan2(cz, cy);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < np; i++) {
    let d = Math.atan2(_angZ[i], _angY[i]) - c0;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    if (d < lo) lo = d;
    if (d > hi) hi = d;
  }
  // die Zone ist konvex; ihr Bogen am Rohteilrand liegt zwischen den Eckpunkten
  _angOut[0] = c0 + lo - 1e-6; _angOut[1] = c0 + hi + 1e-6;
  return _angOut;
}

// ---------------------------------------------------------------------------
// Exaktes Absenken je Rahmen (gedrehtes Modell), Rahmen nach Winkel zwischengespeichert
export class FrameQuery {
  constructor(pos, prof, stepDeg = 0.25, maxFrames = 64) { this.pos = pos; this.prof = prof; this.step = stepDeg; this.max = maxFrames; this.cache = new Map(); }
  key(aDeg) { return Math.round(aDeg / this.step); }
  angle(aDeg) { return this.key(aDeg) * this.step; }   // tatsächlich verwendeter (gerasteter) Winkel
  get(aDeg) {
    const k = this.key(aDeg);
    let q = this.cache.get(k);
    if (q) { this.cache.delete(k); this.cache.set(k, q); return q; }
    q = new MeshQuery(rotX(this.pos, k * this.step * Math.PI / 180), this.prof);
    this.cache.set(k, q);
    if (this.cache.size > this.max) this.cache.delete(this.cache.keys().next().value);
    return q;
  }
  drop(aDeg, x, y) { return this.get(aDeg).drop(x, y); }
}

// Prüfung: verletzt eine Bewegung das Modell? (Werkzeugspitze unter der exakten Absenkhöhe im jeweiligen Rahmen)
// Zwischenpunkte alle 0,25 mm bzw. 0,25°; gerechnet winkelweise (jeder Rahmen wird nur einmal aufgebaut).
// Gemessen wird die Eindringtiefe: Ein rundum um tol verkleinertes Werkzeug (gleiche Mitte) darf das Modell nicht
// berühren. (Der Höhenunterschied allein wäre irreführend: eine Kante, die den Schaftrand nur streift, gäbe sonst
// einen großen Sprung.)
export function erodedProfile(prof, d) {
  const R = Math.max(1e-3, prof.R - d), p = prof.p, R0 = prof.R;
  // Kugel/Torus/Kegel: Profil des verkleinerten Werkzeugs um d angehoben; flach: kleinerer Radius
  if (prof.isFlat) return Object.assign({}, prof, { R, p: () => 0, lift: d, desc: flatKern(R).desc });
  if (prof.kind === 'ball') return Object.assign({}, prof, { R, p: (r) => R - Math.sqrt(Math.max(0, R * R - r * r)), lift: d, desc: { kind: 1, a: R, b: 0, c: 0, d: 0, flute: Infinity, shift: 0, clamp: Infinity } });
  return Object.assign({}, prof, { R, p: (r) => Math.max(0, p(Math.min(R0, r * R0 / R)) * (R / R0)), lift: d, desc: null });
}
export function checkGouge(moves, A, pos, prof0, tol = 0.005, stepDeg = 0.25, parts = null) {
  const pp = parts || [{ prof: prof0, lift: 0 }];
  const dq = new ToolBody(pos, erodedParts(pp, tol)), lift = 0;
  // Schnellprüfung: größter Modellradius je X-Scheibe (0,1 mm). Liegt jedes Werkzeugteil höher als der größte Radius
  // unter ihm, kann es das Modell bei keinem Winkel berühren – dann entfällt das genaue Absenken.
  let mx0 = Infinity, mx1 = -Infinity; for (let i = 0; i < pos.length; i += 3) { if (pos[i] < mx0) mx0 = pos[i]; if (pos[i] > mx1) mx1 = pos[i]; }
  const cdx = 0.1, ncol = Math.max(1, Math.ceil((mx1 - mx0) / cdx) + 1), rcol = new Float64Array(ncol);
  for (let t = 0; t + 8 < pos.length; t += 9) {
    let xa = Infinity, xb = -Infinity, rr = 0;
    for (let v = 0; v < 9; v += 3) { const x = pos[t + v]; if (x < xa) xa = x; if (x > xb) xb = x; rr = Math.max(rr, Math.hypot(pos[t + v + 1], pos[t + v + 2])); }
    for (let i = Math.floor((xa - mx0) / cdx); i <= Math.floor((xb - mx0) / cdx); i++) if (rr > rcol[i]) rcol[i] = rr;
  }
  const clear = (x, z) => {
    for (const pt of pp) {
      const R = pt.prof.R, i0 = Math.max(0, Math.floor((x - R - mx0) / cdx)), i1 = Math.min(ncol - 1, Math.floor((x + R - mx0) / cdx));
      if (i1 < i0) continue;
      let m = 0; for (let i = i0; i <= i1; i++) if (rcol[i] > m) m = rcol[i];
      if (z + pt.lift <= m + 0.02) return false;
    }
    return true;
  };
  let px = moves[1], py = moves[2], pz = moves[3], pa = A[0], n = 0, worst = 0, at = null;
  for (let k = 0, o = 0; o < moves.length; o += STRIDE, k++) {
    const x = moves[o + 1], y = moves[o + 2], z = moves[o + 3], a = A[k];
    const L = Math.hypot(x - px, y - py, z - pz), steps = Math.max(1, Math.ceil(L / 0.25), Math.ceil(Math.abs(a - pa) / stepDeg));
    for (let s = 1; s <= steps; s++) {
      const u = s / steps, xa = px + (x - px) * u, ya = py + (y - py) * u, za = pz + (z - pz) * u, aa = pa + (a - pa) * u;
      if (!Number.isFinite(za) || !Number.isFinite(aa) || !Number.isFinite(xa) || !Number.isFinite(ya)) { worst = Infinity; at = [xa, ya, za, aa]; n++; continue; }
      if (clear(xa, za)) continue;
      const d = dq.drop(aa, xa, ya, Infinity, za + lift + worst) - (za + lift); n++;
      if (d > worst) { worst = d; at = [xa, ya, za, aa]; }
    }
    px = x; py = y; pz = z; pa = a;
  }
  return { worst, at, ok: worst <= 1e-6, samples: n };
}

// ---------------------------------------------------------------------------
// Schruppen 3+1 (indexiert): A dreht auf feste Winkel, je Winkel rechnet das vorhandene Adaptiv von oben im gedrehten
// Rahmen – mit dem Rohteil-Stand nach den Seiten davor. Zwischen den Seiten: sicher hoch, dann A drehen.
// env: { pos (Teil auf der Achse), map (RadMap), xPartL, xPartR, h (Rasterweite), machine, solveAdaptive? }
// op:  Adaptiv-Einstellungen + angles (Grad), sideDepth (wie tief je Seite unter die Achsebene, mm), leftKeep (mm links
//      vom Teil, die beim Schruppen stehen bleiben – das Teil hängt daran, bis abgestochen wird)
export async function roughIndexed(env, op, tool, prof, computeOperation, Grid, rasterizeMesh, cb = {}) {
  const { pos, map } = env, r0 = map.r0, warnings = [], parts = [];
  // Bereich: links ab xL (sonst „Abstand zum Abstich“), rechts bis op.xRight (sonst offen über das freie Ende hinaus)
  // eingestellter Bereich: um eine Rasterzelle enger (das Raster lässt den Fräser sonst bis eine Zelle über die Grenze)
  const xR = map.x0 + map.nx * map.dx, xL = op.xLeft != null ? +op.xLeft + env.h : env.xPartL - Math.max(0, +op.leftKeep || 0);
  const xRgt = op.xRight != null ? +op.xRight - env.h : null;
  const angles = (op.angles && op.angles.length ? op.angles : [0, 90, 180, 270]).map(Number);
  // Spannmutter (und dickerer Schaft) müssen über dem Material bleiben: je Zelle Untergrenze für die Spitze
  const body = toolBodyParts(prof, tool, env.holderD).slice(1), margin = 1;
  // Futter: nahe am Futter tiefste Spitze je x (Mutter/Schaft über dem Futterradius); auch die Sicherheitshöhe darüber
  const chZ = chuckFloor(Object.assign({}, env, { tool }), prof);
  let chTop = 0; for (let i = 0; i <= 50; i++) chTop = Math.max(chTop, chZ(xL + (xR - xL) * i / 50));
  const out = [], outA = [];
  let last = null, holderLimited = false, chuckLimited = false, finishLimited = false;
  for (let si = 0; si < angles.length; si++) {
    const aDeg = angles[si], a = aDeg * Math.PI / 180;
    const meshA = rotX(pos, a);
    let mx0 = Infinity, mx1 = -Infinity, my0 = Infinity, my1 = -Infinity, mz0 = Infinity, mz1 = -Infinity;
    for (let i = 0; i < meshA.length; i += 3) { const x = meshA[i], y = meshA[i + 1], z = meshA[i + 2]; if (x < mx0) mx0 = x; if (x > mx1) mx1 = x; if (y < my0) my0 = y; if (y > my1) my1 = y; if (z < mz0) mz0 = z; if (z > mz1) mz1 = z; }
    const gm = prof.R + 3 + (body.length ? Math.max(...body.map(b => b.prof.R)) : 0);
    const grid = Grid.around(xL, -r0, xR, r0, env.h, gm);
    const { center: Hc, cons: Hk } = rasterizeMesh(meshA, grid);
    const safeZ = Math.max(Math.max(r0, mz1) + Math.max(0.5, +op.retract || 5), chTop + 0.5);
    // Untergrenze für die Spitze aus Spannmutter/Schaft (über dem jetzigen Material) und Futter
    const floorFor = (Sin) => {
      let floor = null, limited = false;
      if (body.length) {
        floor = new Float32Array(grid.n).fill(NEG);
        for (const b of body) {
          const D = diskMax(Sin, grid.nx, grid.ny, b.prof.R / grid.h + 0.75);
          for (let k = 0; k < grid.n; k++) if (D[k] > NEG / 2) { const v = D[k] - b.lift + margin; if (v > floor[k]) floor[k] = v; }
        }
        for (let k = 0; k < grid.n; k++) if (floor[k] > -Math.max(0, +op.sideDepth || 0) + 0.01 && floor[k] > Hc[k]) { limited = true; break; }
      }
      if (chTop > 0) {
        if (!floor) floor = new Float32Array(grid.n).fill(NEG);
        for (let i = 0; i < grid.nx; i++) { const zc = chZ(grid.x0 + (i + 0.5) * grid.h); if (zc <= 0) continue; for (let j = 0; j < grid.ny; j++) { const k = j * grid.nx + i; if (zc > floor[k]) { floor[k] = zc; if (zc > Hc[k] && zc > -Math.max(0, +op.sideDepth || 0)) chuckLimited = true; } } }
      }
      return { floor, limited };
    };
    const append = (m) => {
      // Drehen/Wechseln nur oben: erst auf Sicherheitshöhe, dann A, dann über den Startpunkt
      if (last) {
        if (last[2] < safeZ) { out.push(MOVE.RAPID, last[0], last[1], safeZ, 0); outA.push(last[3]); }
        if (last[3] !== aDeg) { out.push(MOVE.RAPID, last[0], last[1], safeZ, 0); outA.push(aDeg); }
        out.push(MOVE.RAPID, m[1], m[2], safeZ, 0); outA.push(aDeg);
      }
      const from = out.length / STRIDE;
      for (let o = 0; o < m.length; o += STRIDE) { for (let k = 0; k < STRIDE; k++) out.push(m[o + k]); outA.push(aDeg); }
      map.run(Float64Array.from(out.slice(from * STRIDE)), outA.slice(from), prof);
      const e = out.length - STRIDE; last = [out[e + 1], out[e + 2], out[e + 3], aDeg];
      return from;
    };
    const ctxFor = (floor) => ({ grid, Hc, Hk, meshPos: meshA, stock: { type: 'box', xmin: xL, xmax: xR, ymin: -r0, ymax: r0, zmin: -r0, zmax: r0 },
      modelBox: { xmin: mx0, xmax: mx1, ymin: my0, ymax: my1, zmin: mz0, zmax: mz1 }, machine: env.machine || { rapidFeed: 3000 }, solveAdaptive: env.solveAdaptive, extraFloor: floor });
    const sop = Object.assign({}, op, { retract: safeZ - r0, type: 'adaptive', finish: false, rough: true, noTopBand: true, topMode: 'stock', bottomMode: 'value', bottom: op.zBottom != null ? Math.max(+op.zBottom, -Math.max(0, +op.sideDepth || 0)) : -Math.max(0, +op.sideDepth || 0),
      boundary: { shapes: [{ type: 'rect', mode: 'include', x0: xL, y0: -r0 - gm, x1: xRgt != null ? xRgt : xR + gm, y1: r0 + gm }], faces: [], facesEx: [], containment: 'inside', offset: 0, inner: true, outer: true } });
    // Tiefenstufen: nach jeder Stufe Rohteil neu, solange die Mutter-Grenze etwas zurückgehalten hat
    let dv0 = 0;
    for (let band = 0; op.rough !== false && band < 8; band++) {
      cb.progress?.((si + band / 8) / angles.length, `Seite ${si + 1}/${angles.length} (A ${aDeg}°)`);
      const Sin = map.heightfield(grid, a);
      const { floor, limited } = floorFor(Sin);
      const res = await computeOperation(ctxFor(floor), sop, tool, Sin, { progress: (f, t) => cb.progress?.((si + (band + f) / 8) / angles.length, `Seite ${si + 1}/${angles.length}, Stufe ${band + 1}: ${t}`) });
      for (const w of res.warnings || []) if (!warnings.includes(w) && !/Kein Material im Bereich/.test(w)) warnings.push(w);
      const m = res.moves;
      if (!m.length) break;
      // Rohteil mit den Bahnen dieser Stufe nachführen – bei vielen Bahnen dauert das (vorher stand die Anzeige still)
      cb.progress?.((si + (band + 1) / 8) / angles.length, `Seite ${si + 1}/${angles.length}, Stufe ${band + 1}: Rohteil nachführen …`);
      const v0 = map.volume(), n0 = out.length, last0 = last, keep = band > 0 ? [map.R.slice(), map.G0.slice(), map.G1.slice()] : null;
      const from = append(m), dv = v0 - map.volume();
      // weitere Stufe, die fast nichts mehr abträgt (die Mutter-Grenze hält dort weiter zurück): nicht anhängen –
      // sonst fuhr dieselbe Bahn noch einmal durch Luft (Turbo: 45 von 228 min)
      if (keep && dv < Math.max(5, 0.002 * dv0)) { out.length = n0; outA.length = n0 / STRIDE; map.R.set(keep[0]); map.G0.set(keep[1]); map.G1.set(keep[2]); map.invalidate(); last = last0; break; }
      if (band === 0) dv0 = dv;
      parts.push({ angle: aDeg, band, from, to: out.length / STRIDE, time: res.stats?.timeMin || 0 });
      if (limited) holderLimited = true;
      if (!limited || dv < 1) break;
    }
    // Schlichtrunde je Seite (seit 14.11.2026): Wände und ebene Böden auf Fertigmaß, Bahnen exakt am Modell gerechnet
    // (das Schruppen arbeitet im Raster der Einrichtung, z. B. 0,2 mm – Maße weichen dort bis etwa eine Zelle ab).
    // Gleicher Fräser und gleiche Drehzahl (kein Werkzeug- oder Drehzahlwechsel mitten in der 4-Achs-Operation).
    if (op.finish) {
      cb.progress?.((si + 0.9) / angles.length, `Seite ${si + 1}/${angles.length}: Schlichten`);
      // Grenze Spannmutter/Futter gilt auch hier (ops.js runFinish nimmt extraFloor in die Werkzeug-Höhenkarte)
      const Sin = map.heightfield(grid, a), { floor } = floorFor(Sin);
      const fop = Object.assign({}, sop, { rough: false, finish: true, finishToolId: '', finishRpm: +op.rpm, rpm: +op.rpm, finishStart: 'prev' });
      const res = await computeOperation(ctxFor(floor), fop, tool, Sin, { progress: (f, t) => cb.progress?.((si + 0.9 + 0.1 * f) / angles.length, `Seite ${si + 1}/${angles.length}, Schlichten: ${t}`) });
      for (const w of res.warnings || []) if (!warnings.includes(w) && !/Kein Material im Bereich|Schruppen und Schlichten sind beide aus/.test(w)) warnings.push(w);
      // Hinweis nur, wenn die Mutter-Grenze wirklich etwas zurückhält: Dort steht noch Material über dem Ziel (Modell bzw.
      // eingestellte Tiefe), und die Grenze liegt höher als das Ziel
      if (floor && body.length && !finishLimited) for (let k = 0; k < grid.n; k++) { const want = Math.max(Hc[k], sop.bottom); if (floor[k] > want + 0.05 && Sin[k] > want + 0.05 && Hc[k] > NEG / 2) { finishLimited = true; break; } }
      if (res.moves.length) { cb.progress?.((si + 1) / angles.length, `Seite ${si + 1}/${angles.length}, Schlichten: Rohteil nachführen …`); const from = append(res.moves); parts.push({ angle: aDeg, band: 'finish', from, to: out.length / STRIDE, time: res.stats?.timeMin || 0 }); }
    }
  }
  if (op.rough === false && !op.finish) warnings.push('Schruppen und Schlichten sind beide aus – es wird nichts gefräst.');
  else if (!op.finish && Math.max(0, +op.stockRadial || 0) < env.h) warnings.push(`Schruppen 3+1 rechnet im Raster der Einrichtung (${String(env.h).replace('.', globalThis.FW_DEC === '.' ? '.' : ',')} mm): Wände und Bohrungen können bis etwa so viel zu klein bleiben. Für Fertigmaß „Schlichten“ einschalten.`);
  if (chuckLimited) warnings.push('Futter: nahe am Futter bleibt der Fräser höher (Spannmutter käme sonst ans Futter) – dort bleibt Material stehen. Mehr Abstand zum Futter einstellen.');
  if (finishLimited) warnings.push('Schlichten: Die Spannmutter begrenzt die Tiefe – wo sie ans Material käme, bleibt Material stehen. Fräser weiter ausspannen (Ausspannlänge in der Werkzeugbibliothek).');
  if (holderLimited) warnings.push(`Spannmutter: Je Seite wurde in Stufen geschruppt, damit die Mutter (Ø${env.holderD || HOLDER_D}, Ausspannlänge ${tool.stickout} mm) nicht ins Material fährt.`);
  return { moves: Float64Array.from(out), A: Float64Array.from(outA), parts, warnings };
}

// ---------------------------------------------------------------------------
// Schlichten simultan „Umfang“: Fräser zeigt auf die Drehachse (Y = 0), das Teil dreht sich, X wandert je Umdrehung um
// die Zustellung weiter (Spirale) – X, Z und A gleichzeitig. Z = exaktes Absenken im jeweiligen Rahmen. Gerechnet
// winkelweise (ein Rahmen je Winkel), damit jeder Rahmen nur einmal aufgebaut wird.
// op: { stepover (mm je Umdrehung), angStep (°), xFrom, xTo (Bereich auf der Achse), feed, plunge, retract, stockAxial (Aufmaß),
//       hubOnly (nur die Nabe, Schaufeln auslassen), hubTol (Nabe: bis so viel über dem tiefsten Punkt der Umdrehung) }
export function finishRadial(env, op, prof, cb = {}) {
  const { pos } = env, map = env.map || null, r0 = map ? map.r0 : env.r0;
  // Winkelschritt höchstens so groß, dass am äußersten Punkt des Teils zwischen zwei Rechenpunkten nur ¼ des
  // Fräserradius liegt – dazwischen kann sonst eine dünne Kante (Schaufel) unbemerkt liegen
  let rOut = 0; for (let i = 0; i < pos.length; i += 3) rOut = Math.max(rOut, Math.hypot(pos[i + 1], pos[i + 2]));
  const dAcap = Math.max(0.05, (0.25 * prof.R / Math.max(rOut, 1)) * 180 / Math.PI);
  const step = Math.max(0.01, +op.stepover || 0.2), dA0 = Math.max(0.05, Math.min(+op.angStep || 0.5, dAcap)), dA = 360 / Math.ceil(360 / dA0);
  const xa = +op.xFrom, xb = +op.xTo;
  const revs = Math.max(1, Math.ceil((xb - xa) / step));
  const nA = Math.round(360 / dA), N = revs * nA + 1;
  const Z = new Float64Array(N).fill(NEG);
  const allow = Math.max(0, +op.stockAxial || 0), clr = Math.max(0.5, +op.clearance || 1);
  // Spirale von rechts (freies Ende) nach links: Punkt k bei Winkel k·dA, x = xb − k/nA·step
  const xOf = (k) => Math.max(xa, xb - (k / nA) * step);   // letzte Umdrehung endet am Bereichsrand
  const rMin = Math.max(0, +op.rMin || 0);                    // Tiefengrenze (Radius)
  const parts = toolBodyParts(prof, env.tool, env.holderD), dqx = new ToolBody(pos, parts), chZ = chuckFloor(env, prof);
  let byChuck = 0;
  for (let j = 0; j < nA; j++) {
    if (j % 20 === 0) cb.progress?.(j / nA * 0.8, `Umfang: Winkel ${Math.round(j * dA)}°`);
    const aDeg = j * dA;
    for (let k = j; k < N; k += nA) Z[k] = dqx.drop(aDeg, xOf(k), 0);
  }
  // Nur Nabe: je Umdrehung ist der tiefste Rechenpunkt die Nabe (Zylinder/Kegel unter den Schaufeln), dazu alles bis hubTol
  // darüber; was deutlich höher liegt, ist Schaufel und wird ausgelassen. Umdrehungen, in denen weniger als ein Fünftel der
  // Punkte Nabe sind, haben keine Nabe (z. B. Propellerblatt) – dort wird gar nicht gefräst.
  let hub = null, hubRev = null, revsNone = 0, hops = 0;
  if (op.hubOnly) {
    const tol = Math.max(0.05, +op.hubTol || 0.3);
    hub = new Uint8Array(N); hubRev = new Uint8Array(revs + 1);
    for (let k0 = 0, r = 0; k0 < N; k0 += nA, r++) {
      const k1 = Math.min(N, k0 + nA);
      let zmin = Infinity; for (let k = k0; k < k1; k++) if (Z[k] > NEG / 2 && Z[k] < zmin) zmin = Z[k];
      if (zmin === Infinity) continue;   // kein Modell unter dem Fräser
      let n = 0; for (let k = k0; k < k1; k++) if (Z[k] > NEG / 2 && Z[k] <= zmin + tol) { hub[k] = 1; n++; }
      if (n < 0.2 * (k1 - k0)) { hub.fill(0, k0, k1); revsNone++; } else hubRev[r] = 1;
    }
  }
  const isHub = (k) => !hub || hub[k] === 1;
  // Durchgänge: so viele, dass je Durchgang höchstens die Zustelltiefe abgetragen wird (Restmaterial aus der Rohteilkarte)
  // Mehr Material neben der Bahn (Fräserrand) fängt „Gleichmäßige Belastung“ mit weniger Vorschub ab – billiger als ganze
  // zusätzliche Umdrehungen.
  let restMax = 0;
  if (map) for (let k = 0; k < N; k += 7) if (Z[k] > NEG / 2 && isHub(k)) restMax = Math.max(restMax, map.columnTop(xOf(k), 0, k * dA) - (Z[k] + allow));
  const sd = Math.max(0.05, +op.stepdown || Infinity), nPass = Math.max(1, Math.min(400, Math.ceil(restMax / sd - 1e-9)));   // Deckel nur gegen Unsinn: bei 20 nahm der erste Durchgang sonst den ganzen Überschuss (15 mm statt 0,5)
  let chTop = -Infinity; for (let i = 0; i <= 50; i++) chTop = Math.max(chTop, chZ(xa + (xb - xa) * i / 50));
  const moves = [], A = [], safeZ = Math.max(r0 + Math.max(0.5, +op.retract || 5), chTop);
  const push = (t, x, y, z, f, a) => { moves.push(t, x, y, z, f); A.push(a); };
  const feed = +op.feed || 800, plunge = +op.plunge || 200, upFeed = Math.max(feed, +op.linkFeed || 1500);
  // Schaft und Spannmutter gegen das Rohteil (nicht nur gegen das Modell): eigene Karte, nach jedem Durchgang nachgeführt.
  // Wo sie anstoßen würden, bleibt der Fräser höher (Rest bleibt stehen, Hinweis).
  const work = map ? map.clone() : null, body = parts.slice(1), zFree = r0 - Math.min(...body.map(b => b.lift));
  const bodyOk = (x, z, a) => body.every(b => z + b.lift >= r0 || !work.stamp(b.prof, x, 0, z + b.lift, a * Math.PI / 180, true));
  const bodyZ = (x, z, a) => {
    if (!work || z >= zFree || bodyOk(x, z, a)) return z;
    let lo = z, hi = zFree;
    while (hi - lo > 0.05) { const m = (lo + hi) / 2; if (bodyOk(x, m, a)) hi = m; else lo = m; }
    raised++; return hi;
  };
  let raised = 0;
  // Umdrehungen ohne Material über der Bahn eines Durchgangs werden übersprungen (Vorschlichten nur, wo nötig)
  const needs = (k0, off) => { if (!map) return true; for (let k = k0; k < Math.min(N, k0 + nA); k += 3) if (Z[k] > NEG / 2 && isHub(k) && map.columnTop(xOf(k), 0, k * dA) > Z[k] + off + 0.05) return true; return false; };
  for (let pass = nPass - 1; pass >= 0; pass--) {
    const off = allow + (pass ? pass * sd : 0), m0 = moves.length / STRIDE;
    let started = false, pz = 0, need = true, kp = 0;
    for (let k = 0; k < N; k++) {
      if (k % nA === 0 && (pass > 0 || map || hub)) {
        need = (pass === 0 && !map ? true : needs(k, off)) && (!hubRev || hubRev[k / nA] === 1);
        if (!need && started) { const n0 = moves.length - STRIDE; push(MOVE.RAPID, moves[n0 + 1], 0, safeZ, 0, A[A.length - 1]); started = false; }
      }
      if (!need || Z[k] <= NEG / 2 || !isHub(k)) continue;
      const x = xOf(k), a = k * dA, zc = chZ(x), z = bodyZ(x, Math.max(Z[k] + off, rMin, zc), a);
      if (zc > Z[k] + off && zc > rMin) byChuck++;
      if (started && hub && k - kp > 1) {
        // Nur Nabe: Schaufel (oder Stelle ohne Modell) übersprungen – am alten Winkel hoch über die höchste übersprungene Stelle
        // (Modell mit dem ganzen Fräser, Rohteil in Fräsermitte) plus Sicherheitsabstand, dort drehen, am neuen Winkel wieder
        // hinunter. Mit Vorschub, nicht im Eilgang: über der Schaufel kann noch Aufmaß stehen.
        let top = Math.max(pz, z);
        for (let q = kp + 1; q < k; q++) { if (Z[q] > top) top = Z[q]; if (work) { const t = work.columnTop(xOf(q), 0, q * dA); if (t > top) top = t; } }
        const zh = Math.min(safeZ, top + clr), n0 = moves.length - STRIDE;
        push(MOVE.LINK, moves[n0 + 1], 0, zh, upFeed, A[A.length - 1]);   // senkrecht hoch trägt nichts ab
        push(MOVE.CUT, x, 0, zh, feed, a);
        const zr = work ? Math.max(z, work.footTop(x, 0, a, prof.R + 0.2)) + clr : zh;   // wie beim Einstieg: schnell bis über das Material
        if (zr < zh - 0.05) push(MOVE.LINK, x, 0, zr, upFeed, a);
        push(MOVE.PLUNGE, x, 0, z, plunge, a);
        hops++; pz = z; kp = k; continue;
      }
      kp = k;
      if (!started) {
        if (moves.length) { const n0 = moves.length - STRIDE; push(MOVE.RAPID, moves[n0 + 1], 0, safeZ, 0, A[A.length - 1]); }
        push(MOVE.RAPID, x, 0, safeZ, 0, a);
        const top = map ? work.footTop(x, 0, a, prof.R + 0.2) : z;
        const zr = Math.max(z, top) + clr;
        if (zr < safeZ) push(MOVE.RAPID, x, 0, zr, 0, a);
        push(MOVE.PLUNGE, x, 0, z, plunge, a); started = true; pz = z; continue;
      }
      holdStep(push, moves, A, x, 0, z, a, pz, feed, upFeed);
      pz = z;
    }
    if (started) { const n = moves.length - STRIDE; push(MOVE.RAPID, moves[n + 1], 0, safeZ, 0, A[A.length - 1]); }
    if (work && pass > 0 && moves.length / STRIDE > m0) work.run(Float64Array.from(moves.slice(m0 * STRIDE)), Float64Array.from(A.slice(m0)), prof);
  }
  const warnings = raised ? [`Schaft/Spannmutter: an ${raised} Stellen höher geblieben (Material bleibt dort stehen)`] : [];
  if (byChuck) warnings.push('Futter: nahe am Futter bleibt der Fräser höher (Spannmutter käme sonst ans Futter) – dort bleibt Material stehen. Mehr Abstand zum Futter einstellen.');
  if (revsNone) warnings.push(`Nur Nabe: in ${revsNone} Umdrehungen keine Nabe gefunden (keine Fläche rundum auf gleicher Tiefe) – dort nichts gefräst.`);
  return { moves: Float64Array.from(moves), A: Float64Array.from(A), revs, points: N, passes: nPass, restMax, warnings, hops, revsNone };
}

// Schritt zum nächsten Punkt bei gleichzeitiger Drehung: Zwischen zwei Rechenpunkten kann die Fläche steil springen
// (z. B. Nabe -> Schaufel). Die gerade Verbindung würde dann durch die Flanke schneiden. Deshalb: steigt die Höhe, erst
// am alten Winkel hochfahren und dann drehen; fällt sie, erst auf der alten Höhe drehen und dann hinunter. Sicher,
// solange der Drehschritt am Werkzeug klein gegen den Fräser-Ø ist (das Absenken berücksichtigt den ganzen Fräserkreis).
// Das senkrechte Hochfahren trägt nichts ab (der Fräser räumt nur den eigenen Platz): als Verbindung mit upFeed.
function holdStep(push, moves, A, x, y, z, a, pz, feed, upFeed = feed, thr = 0.02) {
  const n = moves.length - STRIDE, px = moves[n + 1], py = moves[n + 2], pa = A[A.length - 1];
  if (z > pz + thr) { push(upFeed > feed ? MOVE.LINK : MOVE.CUT, px, py, z, upFeed, pa); push(MOVE.CUT, x, y, z, feed, a); }
  else if (z < pz - thr) { push(MOVE.CUT, x, y, pz, feed, a); push(MOVE.CUT, x, y, z, feed, a); }
  else push(MOVE.CUT, x, y, z, feed, a);
}

// Wie genau ist geschlichtet? Für Kugelfräser: Punkt q der Fläche ist fertig, wenn ein Kugelmittelpunkt (im Teil) höchstens
// R + tol von ihm entfernt ist. Liefert je Flächenpunkt den Abstand (Restaufmaß) – exakt, unabhängig vom Raster.
export function ballCoverage(moves, A, R, samplePts, cell = 0.5) {
  // Kugelmittelpunkte im Teil: Maschine (x, y, z + R) bei A = a -> Teil = Rx(−a)·(x, y, z + R); entlang der Bahn dicht
  const hash = new Map(), key = (i, j, k) => (i * 73856093) ^ (j * 19349663) ^ (k * 83492791);
  const add = (x, y, z) => { const i = Math.floor(x / cell), j = Math.floor(y / cell), k = Math.floor(z / cell), h = key(i, j, k); let b = hash.get(h); if (!b) hash.set(h, b = []); b.push(x, y, z); };
  let px = moves[1], py = moves[2], pz = moves[3], pa = A[0];
  for (let k = 0, o = 0; o < moves.length; o += STRIDE, k++) {
    const t = moves[o], x = moves[o + 1], y = moves[o + 2], z = moves[o + 3], a = A[k];
    if (t !== MOVE.RAPID) {
      const n = Math.max(1, Math.ceil(Math.hypot(x - px, y - py, z - pz) / 0.05), Math.ceil(Math.abs(a - pa) * Math.PI / 180 * Math.max(Math.hypot(y, z + R), 1) / 0.05));
      for (let s = 1; s <= n; s++) {
        const u = s / n, xa = px + (x - px) * u, ya = py + (y - py) * u, za = pz + (z - pz) * u + R, aa = -(pa + (a - pa) * u) * Math.PI / 180;
        const c = Math.cos(aa), sn = Math.sin(aa);
        add(xa, c * ya - sn * za, sn * ya + c * za);
      }
    }
    px = x; py = y; pz = z; pa = a;
  }
  const out = new Float64Array(samplePts.length / 3);
  for (let q = 0; q < out.length; q++) {
    const x = samplePts[3 * q], y = samplePts[3 * q + 1], z = samplePts[3 * q + 2];
    const i0 = Math.floor(x / cell), j0 = Math.floor(y / cell), k0 = Math.floor(z / cell), rr = Math.ceil((R + 0.5) / cell);
    let best = Infinity;
    for (let i = i0 - rr; i <= i0 + rr; i++) for (let j = j0 - rr; j <= j0 + rr; j++) for (let k = k0 - rr; k <= k0 + rr; k++) {
      const b = hash.get(key(i, j, k)); if (!b) continue;
      for (let m = 0; m < b.length; m += 3) { const d = Math.hypot(b[m] - x, b[m + 1] - y, b[m + 2] - z); if (d < best) best = d; }
    }
    out[q] = best - R;
  }
  return out;
}
// Gleichmäßig verteilte Punkte auf dem Netz (für Messungen), Abstand etwa d
export function surfaceSamples(pos, d = 0.5, filter = null) {
  const pts = [];
  for (let t = 0; t < pos.length; t += 9) {
    const ax = pos[t], ay = pos[t + 1], az = pos[t + 2], bx = pos[t + 3] - ax, by = pos[t + 4] - ay, bz = pos[t + 5] - az, cx = pos[t + 6] - ax, cy = pos[t + 7] - ay, cz = pos[t + 8] - az;
    const area = 0.5 * Math.hypot(by * cz - bz * cy, bz * cx - bx * cz, bx * cy - by * cx);
    const n = Math.max(1, Math.round(area / (d * d)));
    for (let s = 0; s < n; s++) {
      let u = (s + 0.5) / n, v = ((s * 0.618034) % 1);
      if (u + v > 1) { u = 1 - u; v = 1 - v; }
      const x = ax + bx * u + cx * v, y = ay + by * u + cy * v, z = az + bz * u + cz * v;
      if (!filter || filter(x, y, z)) pts.push(x, y, z);
    }
  }
  return Float64Array.from(pts);
}

// ---------------------------------------------------------------------------
// Schlichten simultan „Flanken“ (Kugelfräser) steht in flank4.js. Hier bleibt der Zylinderschnitt: Das Modell wird mit dem
// Zylinder r geschnitten – um jede Schaufel entsteht eine geschlossene Kontur (autoFlankRange sucht damit den Bereich).
export function cylinderSections(pos, r) {
  const segs = [], r2 = r * r;
  const rad2 = (i) => pos[i + 1] * pos[i + 1] + pos[i + 2] * pos[i + 2];
  const cut = (i, j, si) => {   // Kante i–j schneidet Zylinder r: exakte quadratische Lösung y(m)² + z(m)² = r²
    const y0 = pos[i + 1], z0 = pos[i + 2], dy = pos[j + 1] - y0, dz = pos[j + 2] - z0;
    const A = dy * dy + dz * dz, B = y0 * dy + z0 * dz, C = si;
    let m = 0.5;
    if (A > 1e-18) {
      const disc = Math.max(0, B * B - A * C), sq = Math.sqrt(disc);
      m = Math.max(0, Math.min(1, (si < 0 ? -B + sq : -B - sq) / A));
    }
    return [pos[i] + (pos[j] - pos[i]) * m, y0 + dy * m, z0 + dz * m];
  };
  const key = (p) => `${Math.round(p[0] * 1e4)},${Math.round(p[1] * 1e4)},${Math.round(p[2] * 1e4)}`;
  for (let t = 0; t < pos.length; t += 9) {
    const s0 = rad2(t) - r2, s1 = rad2(t + 3) - r2, s2 = rad2(t + 6) - r2;
    if ((s0 > 0 && s1 > 0 && s2 > 0) || (s0 < 0 && s1 < 0 && s2 < 0)) continue;
    const pts = [];
    if ((s0 < 0) !== (s1 < 0)) pts.push(cut(t, t + 3, s0));
    if ((s1 < 0) !== (s2 < 0)) pts.push(cut(t + 3, t + 6, s1));
    if ((s2 < 0) !== (s0 < 0)) pts.push(cut(t + 6, t, s2));
    if (pts.length !== 2) continue;
    const ux = pos[t + 3] - pos[t], uy = pos[t + 4] - pos[t + 1], uz = pos[t + 5] - pos[t + 2], wx = pos[t + 6] - pos[t], wy = pos[t + 7] - pos[t + 1], wz = pos[t + 8] - pos[t + 2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, l = Math.hypot(nx, ny, nz) || 1;
    const a = pts[0], b = pts[1], ka = key(a), kb = key(b);
    segs.push({ a, b, ka, kb, n: [nx / l, ny / l, nz / l] });
  }
  // zu Linien verketten (Endpunkte auf 1e-4 mm gleich)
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
    const pts = [segs[i0].a, segs[i0].b], nrm = [segs[i0].n, segs[i0].n];
    let kStart = segs[i0].ka, kEnd = segs[i0].kb;
    for (const dir of [1, -1]) {
      for (let guard = 0; guard < segs.length; guard++) {
        const kCur = dir > 0 ? kEnd : kStart, list = ends.get(kCur);
        if (!list) break;
        let cand = -1;
        for (let q = 0; q < list.length; q++) if (!used[list[q]]) { cand = list[q]; break; }
        if (cand < 0) break;
        used[cand] = 1;
        const g = segs[cand], forward = g.ka === kCur, nx = forward ? g.b : g.a, kNx = forward ? g.kb : g.ka;
        if (dir > 0) { pts.push(nx); nrm.push(g.n); kEnd = kNx; } else { pts.unshift(nx); nrm[0] = g.n; nrm.unshift(g.n); kStart = kNx; }
      }
    }
    const closed = pts.length > 3 && kStart === kEnd;
    loops.push({ pts, nrm, closed });
  }
  return loops;
}
// Bewegungsliste mit A (push(Art, x, y, z, a, f))
export class Moves {
  constructor() { this.m = []; this.A = []; }
  push(t, x, y, z, a, f) { this.m.push(t, x, y, z, f); this.A.push(a); }
  last() { const n = this.m.length; return n ? [this.m[n - 4], this.m[n - 3], this.m[n - 2], this.A[this.A.length - 1]] : null; }
}

// ---------------------------------------------------------------------------
// Exaktes Absenken bei beliebigem Winkel ohne Rahmenaufbau: nur die Dreiecke im X-Streifen unter dem Fräser werden für
// die Abfrage gedreht und wie im Drop-Cutter gegen Fläche, Kante und Ecke gerechnet (gleiche Mathematik wie MeshQuery).
const GRC = (Math.sqrt(5) - 1) / 2;
export class DirQuery {
  constructor(pos, prof) {
    this.prof = prof; this.R = prof.R; this.p = prof.p; this.flat = !!prof.isFlat; this.ball = prof.kind === 'ball';
    if (pos && pos.T) {
      this.M = pos;
      return;
    }
    const nt = (pos.length / 9) | 0;
    const T = Float64Array.from(pos.subarray ? pos.subarray(0, nt * 9) : pos.slice(0, nt * 9));
    let x0 = Infinity, x1 = -Infinity, maxR = 0;
    const bx = new Float64Array(nt * 2), rmax = new Float64Array(nt);
    const cy = new Float64Array(nt), cz = new Float64Array(nt), cr = new Float64Array(nt), TN = new Float64Array(nt * 3);
    for (let t = 0; t < nt; t++) {
      const o = t * 9;
      const ax = T[o], ay = T[o + 1], az = T[o + 2], bx0 = T[o + 3], by = T[o + 4], bz = T[o + 5], cx = T[o + 6], cy0 = T[o + 7], cz0 = T[o + 8];
      const xa = Math.min(ax, bx0, cx), xb = Math.max(ax, bx0, cx);
      bx[2 * t] = xa; bx[2 * t + 1] = xb;
      if (xa < x0) x0 = xa; if (xb > x1) x1 = xb;
      const rm = Math.max(Math.hypot(ay, az), Math.hypot(by, bz), Math.hypot(cy0, cz0));
      rmax[t] = rm; if (rm > maxR) maxR = rm;
      const my = (Math.min(ay, by, cy0) + Math.max(ay, by, cy0)) * 0.5, mz = (Math.min(az, bz, cz0) + Math.max(az, bz, cz0)) * 0.5;
      cy[t] = my; cz[t] = mz;
      cr[t] = Math.max(Math.hypot(ay - my, az - mz), Math.hypot(by - my, bz - mz), Math.hypot(cy0 - my, cz0 - mz)) + 1e-9;
      const ux = bx0 - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy0 - ay, vz = cz0 - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, nl = Math.hypot(nx, ny, nz);
      if (nl > 0) { const inv = 1 / nl; TN[3 * t] = nx * inv; TN[3 * t + 1] = ny * inv; TN[3 * t + 2] = nz * inv; }
    }
    if (!nt) { x0 = 0; x1 = 1; }
    const B = Math.max(0.5, this.R), xBase = x0 - B, nb = Math.max(1, Math.ceil((x1 - x0) / B) + 3);
    const cnt = new Uint32Array(nb + 1);
    const cells = (t, fn) => { for (let i = Math.floor((bx[2 * t] - xBase) / B); i <= Math.floor((bx[2 * t + 1] - xBase) / B); i++) fn(i); };
    for (let t = 0; t < nt; t++) cells(t, (i) => cnt[i + 1]++);
    for (let i = 0; i < nb; i++) cnt[i + 1] += cnt[i];
    const idx = new Uint32Array(cnt[nb]), fill = cnt.slice(0, nb);
    for (let t = 0; t < nt; t++) cells(t, (i) => { idx[fill[i]++] = t; });
    const bmaxR = new Float64Array(nb);
    for (let i = 0; i < nb; i++) {
      const s = idx.subarray(cnt[i], cnt[i + 1]);
      if (s.length > 1) { const a = Array.from(s).sort((u, v) => rmax[v] - rmax[u]); s.set(a); }
      bmaxR[i] = s.length ? rmax[s[0]] : 0;
    }
    // Zusatzgitter (x × y × z im Teilrahmen): die Abfrage durchsucht nur die Zellen im Streifen unter dem Werkzeug statt der
    // ganzen x-Scheibe. Zellgröße quer: 1,5 × Fräserradius, mindestens 1 mm.
    const Bc = Math.max(1, 1.5 * this.R);
    let ymin = Infinity, ymax = -Infinity, zmin = Infinity, zmax = -Infinity;
    for (let t = 0; t < nt; t++) for (let v = 0; v < 3; v++) { const yy = T[t * 9 + 3 * v + 1], zz = T[t * 9 + 3 * v + 2]; if (yy < ymin) ymin = yy; if (yy > ymax) ymax = yy; if (zz < zmin) zmin = zz; if (zz > zmax) zmax = zz; }
    if (!nt) { ymin = ymax = zmin = zmax = 0; }
    const gy0 = ymin - 1e-6, gz0 = zmin - 1e-6, gny = Math.max(1, Math.ceil((ymax - gy0) / Bc) + 1), gnz = Math.max(1, Math.ceil((zmax - gz0) / Bc) + 1), ncell = nb * gny * gnz;
    const gcnt = new Uint32Array(ncell + 1);
    const cellsOf = (t, fn) => {
      const o = t * 9, y1 = Math.min(T[o + 1], T[o + 4], T[o + 7]), y2 = Math.max(T[o + 1], T[o + 4], T[o + 7]), z1 = Math.min(T[o + 2], T[o + 5], T[o + 8]), z2 = Math.max(T[o + 2], T[o + 5], T[o + 8]);
      const ja = Math.floor((y1 - gy0) / Bc), jb = Math.floor((y2 - gy0) / Bc), ka = Math.floor((z1 - gz0) / Bc), kb = Math.floor((z2 - gz0) / Bc);
      for (let i = Math.floor((bx[2 * t] - xBase) / B); i <= Math.floor((bx[2 * t + 1] - xBase) / B); i++) for (let j = ja; j <= jb; j++) for (let k = ka; k <= kb; k++) fn((i * gny + j) * gnz + k);
    };
    for (let t = 0; t < nt; t++) cellsOf(t, (c) => gcnt[c + 1]++);
    for (let c = 0; c < ncell; c++) gcnt[c + 1] += gcnt[c];
    const gidx = new Uint32Array(gcnt[ncell]), gfill = gcnt.slice(0, ncell);
    for (let t = 0; t < nt; t++) cellsOf(t, (c) => { gidx[gfill[c]++] = t; });
    const gmaxR = new Float64Array(ncell);
    for (let c = 0; c < ncell; c++) {
      const sl = gidx.subarray(gcnt[c], gcnt[c + 1]);
      if (sl.length > 1) { const a = Array.from(sl).sort((u, v) => rmax[v] - rmax[u]); sl.set(a); }
      gmaxR[c] = sl.length ? rmax[sl[0]] : 0;
    }
    this.M = {
      G: { Bc, y0: gy0, z0: gz0, ny: gny, nz: gnz, start: gcnt, idx: gidx, maxR: gmaxR },
      T, nt, bx, rmax, cy, cz, cr, TN, maxR, B, x0: xBase, nb, bmaxR, start: cnt, idx,
      mark: new Uint32Array(nt), stamp: 0, curA: NaN, ca: 1, sa: 0, rtag: 0,
      rotTag: new Uint32Array(nt), RV: new Float64Array(nt * 9),
      ry0: new Float64Array(nt), ry1: new Float64Array(nt), rz1: new Float64Array(nt),
      plTag: new Uint32Array(nt), pl: new Float64Array(nt * 6),
    };
  }
  // Abstand des Flächenpunkts vom Werkzeugmittelpunkt, an dem g·d − p(d) am größten ist
  dsOf(g) {
    const R = this.R, p = this.p;
    if (g < 1e-12) return 0;
    if (this.flat) return R;
    if (this.ball) return Math.min(R, R * g / Math.sqrt(1 + g * g));
    let lo = 0, hi = R;
    for (let k = 0; k < 40; k++) { const m1 = hi - GRC * (hi - lo), m2 = lo + GRC * (hi - lo); if (g * m1 - p(m1) < g * m2 - p(m2)) lo = m1; else hi = m2; }
    return (lo + hi) / 2;
  }
  drop(aDeg, x, y, limit = Infinity, minZ = NEG) {
    const M = this.M;
    if (minZ >= M.maxR) return NEG;
    if (aDeg !== M.curA) {
      M.curA = aDeg;
      const a = aDeg * Math.PI / 180; M.ca = Math.cos(a); M.sa = Math.sin(a);
      if (++M.rtag > 4e9) { M.rotTag.fill(0); M.plTag.fill(0); M.rtag = 1; }
    }
    const c = M.ca, s = M.sa, rtag = M.rtag, R = this.R, B = M.B, T = M.T, RV = M.RV;
    const bx = M.bx, rmax = M.rmax, cy = M.cy, cz = M.cz, cr = M.cr, rotTag = M.rotTag, ry0 = M.ry0, ry1 = M.ry1, rz1 = M.rz1, mark = M.mark;
    let best = minZ, res = NEG;
    const st = ++M.stamp; if (st > 4e9) { mark.fill(0); M.stamp = 1; }
    const i0 = Math.max(0, Math.floor((x - R - M.x0) / B)), i1 = Math.min(M.nb - 1, Math.floor((x + R - M.x0) / B));
    const G = M.G, Rs = R + 0.7072 * G.Bc + 1e-9, nyz = G.ny * G.nz;
    for (let i = i0; i <= i1; i++) {
     if (M.bmaxR[i] <= best) continue;
     for (let j = 0; j < G.ny; j++) {
      const pyc = G.y0 + (j + 0.5) * G.Bc, base = c * pyc - y;
      let k0 = 0, k1 = G.nz - 1;
      if (Math.abs(s) < 1e-7) { if (Math.abs(base) > Rs) continue; }
      else { const za = (base - Rs) / s, zb = (base + Rs) / s; k0 = Math.max(0, Math.floor((Math.min(za, zb) - G.z0) / G.Bc - 0.5)); k1 = Math.min(G.nz - 1, Math.ceil((Math.max(za, zb) - G.z0) / G.Bc - 0.5)); }
      for (let k = k0; k <= k1; k++) {
       const cell = (i * G.ny + j) * G.nz + k;
       if (G.maxR[cell] <= best) continue;
       for (let q = G.start[cell], e = G.start[cell + 1]; q < e; q++) {
        const t = G.idx[q];
        if (rmax[t] <= best) break;
        if (mark[t] === st) continue; mark[t] = st;
        if (bx[2 * t] > x + R || bx[2 * t + 1] < x - R) continue;
        if (rotTag[t] !== rtag) {
          const crt = cr[t], cyt = cy[t], czt = cz[t];
          const cyr = c * cyt - s * czt;
          if (cyr > y + R + crt || cyr < y - R - crt) continue;
          const czr = s * cyt + c * czt;
          if (czr + crt <= best) continue;
          const o = t * 9;
          const y0 = T[o + 1], z0 = T[o + 2], yr0 = c * y0 - s * z0, zr0 = s * y0 + c * z0;
          const y1 = T[o + 4], z1 = T[o + 5], yr1 = c * y1 - s * z1, zr1 = s * y1 + c * z1;
          const y2 = T[o + 7], z2 = T[o + 8], yr2 = c * y2 - s * z2, zr2 = s * y2 + c * z2;
          RV[o] = T[o]; RV[o + 1] = yr0; RV[o + 2] = zr0;
          RV[o + 3] = T[o + 3]; RV[o + 4] = yr1; RV[o + 5] = zr1;
          RV[o + 6] = T[o + 6]; RV[o + 7] = yr2; RV[o + 8] = zr2;
          ry0[t] = Math.min(yr0, yr1, yr2);
          ry1[t] = Math.max(yr0, yr1, yr2);
          rz1[t] = Math.max(zr0, zr1, zr2);
          rotTag[t] = rtag;
        }
        if (ry0[t] > y + R || ry1[t] < y - R || rz1[t] <= best) continue;
        const v = this.tri(t, x, y, best);
        if (v > best) { best = res = v; if (best > limit) return res; }
       }
      }
     }
    }
    return res;
  }
  // Vergleichsfassung ohne Zellgitter (für Tests)
  dropRef(aDeg, x, y, limit = Infinity, minZ = NEG) {
    const M = this.M;
    if (minZ >= M.maxR) return NEG;
    if (aDeg !== M.curA) {
      M.curA = aDeg;
      const a = aDeg * Math.PI / 180; M.ca = Math.cos(a); M.sa = Math.sin(a);
      if (++M.rtag > 4e9) { M.rotTag.fill(0); M.plTag.fill(0); M.rtag = 1; }
    }
    const c = M.ca, s = M.sa, rtag = M.rtag, R = this.R, B = M.B, T = M.T, RV = M.RV;
    const bx = M.bx, rmax = M.rmax, cy = M.cy, cz = M.cz, cr = M.cr, rotTag = M.rotTag, ry0 = M.ry0, ry1 = M.ry1, rz1 = M.rz1, mark = M.mark;
    let best = minZ, res = NEG;
    const st = ++M.stamp; if (st > 4e9) { mark.fill(0); M.stamp = 1; }
    const i0 = Math.max(0, Math.floor((x - R - M.x0) / B)), i1 = Math.min(M.nb - 1, Math.floor((x + R - M.x0) / B));
    for (let i = i0; i <= i1; i++) {
      if (M.bmaxR[i] <= best) continue;
      for (let q = M.start[i], e = M.start[i + 1]; q < e; q++) {
        const t = M.idx[q];
        if (rmax[t] <= best) break;
        if (mark[t] === st) continue; mark[t] = st;
        if (bx[2 * t] > x + R || bx[2 * t + 1] < x - R) continue;
        if (rotTag[t] !== rtag) {
          const crt = cr[t], cyt = cy[t], czt = cz[t];
          const cyr = c * cyt - s * czt;
          if (cyr > y + R + crt || cyr < y - R - crt) continue;
          const czr = s * cyt + c * czt;
          if (czr + crt <= best) continue;
          const o = t * 9;
          const y0 = T[o + 1], z0 = T[o + 2], yr0 = c * y0 - s * z0, zr0 = s * y0 + c * z0;
          const y1 = T[o + 4], z1 = T[o + 5], yr1 = c * y1 - s * z1, zr1 = s * y1 + c * z1;
          const y2 = T[o + 7], z2 = T[o + 8], yr2 = c * y2 - s * z2, zr2 = s * y2 + c * z2;
          RV[o] = T[o]; RV[o + 1] = yr0; RV[o + 2] = zr0;
          RV[o + 3] = T[o + 3]; RV[o + 4] = yr1; RV[o + 5] = zr1;
          RV[o + 6] = T[o + 6]; RV[o + 7] = yr2; RV[o + 8] = zr2;
          ry0[t] = Math.min(yr0, yr1, yr2);
          ry1[t] = Math.max(yr0, yr1, yr2);
          rz1[t] = Math.max(zr0, zr1, zr2);
          rotTag[t] = rtag;
        }
        if (ry0[t] > y + R || ry1[t] < y - R || rz1[t] <= best) continue;
        const v = this.tri(t, x, y, best);
        if (v > best) { best = res = v; if (best > limit) return res; }
      }
    }
    return res;
  }
  tri(t, x, y, best) {
    const M = this.M, R = this.R, R2 = R * R, p = this.p, RV = M.RV, o = t * 9;
    const dx = Math.max(0, M.bx[2 * t] - x, x - M.bx[2 * t + 1]), dy = Math.max(0, M.ry0[t] - y, y - M.ry1[t]);
    const d2 = dx * dx + dy * dy;
    if (d2 > R2) return NEG;
    if (!this.flat && d2 > 0 && M.rz1[t] - (this.ball ? R - Math.sqrt(R2 - d2) : p(Math.sqrt(d2))) <= best) return NEG;
    const ax = RV[o], ay = RV[o + 1], az = RV[o + 2], bx = RV[o + 3], by = RV[o + 4], bz = RV[o + 5], cx = RV[o + 6], cy = RV[o + 7], cz = RV[o + 8];
    const po = t * 6, pl = M.pl;
    if (M.plTag[t] !== M.rtag) {
      M.plTag[t] = M.rtag;
      const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      pl[po + 5] = Math.abs(d) >= 1e-18 ? 1 / d : 0;
      const nx = M.TN[3 * t], ny0 = M.TN[3 * t + 1], nz0 = M.TN[3 * t + 2];
      const ny = M.ca * ny0 - M.sa * nz0, nz = M.sa * ny0 + M.ca * nz0;
      if (Math.abs(nz) > 1e-9) {
        const A = -nx / nz, Bb = -ny / nz, C = az - A * ax - Bb * ay, g = Math.hypot(A, Bb);
        pl[po] = A; pl[po + 1] = Bb; pl[po + 2] = C; pl[po + 3] = g; pl[po + 4] = g / Math.sqrt(1 + g * g);
      } else pl[po + 3] = -1;
    }
    const invD = pl[po + 5], g = pl[po + 3];
    let m = NEG;
    if (g >= 0 && invD !== 0) {
      const A = pl[po], Bb = pl[po + 1], C = pl[po + 2], zc = A * x + Bb * y + C;
      const inside = (px, py) => {
        const l1 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) * invD;
        if (l1 < -1e-12 || l1 > 1 + 1e-12) return false;
        const l2 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) * invD;
        return l2 >= -1e-12 && 1 - l1 - l2 >= -1e-12;
      };
      if (g < 1e-12) { if (inside(x, y)) m = zc; }
      else {
        const invG = 1 / g, ex = A * invG, ey = Bb * invG;
        const d1 = this.flat ? R : this.ball ? Math.min(R, R * pl[po + 4]) : this.dsOf(g);
        if (inside(x + ex * d1, y + ey * d1)) m = Math.max(m, zc + g * d1 - p(d1));
        if (d1 < R - 1e-12 && inside(x + ex * R, y + ey * R)) m = Math.max(m, zc + g * R - p(R));
      }
    }
    for (let e = 0; e < 3; e++) {
      const i = o + 3 * e, j = o + 3 * ((e + 1) % 3);
      const px = RV[i], py = RV[i + 1], pz = RV[i + 2], qx = RV[j], qy = RV[j + 1], qz = RV[j + 2];
      if (Math.max(pz, qz) <= Math.max(m, best)) continue;
      const ex = qx - px, ey = qy - py, fx = px - x, fy = py - y, A2 = ex * ex + ey * ey;
      if (A2 < 1e-18) { const d = Math.hypot(fx, fy); if (d <= R) m = Math.max(m, Math.max(pz, qz) - p(d)); continue; }
      const Bq = 2 * (ex * fx + ey * fy), Cq = fx * fx + fy * fy - R2, disc = Bq * Bq - 4 * A2 * Cq;
      if (disc < 0) continue;
      const sq = Math.sqrt(disc), inv2A = 0.5 / A2, t0 = Math.max(0, (-Bq - sq) * inv2A), t1 = Math.min(1, (-Bq + sq) * inv2A);
      if (t0 > t1) continue;
      const ez = qz - pz;
      if (this.flat) { m = Math.max(m, pz + ez * (ez > 0 ? t1 : t0)); continue; }
      if (this.ball) {
        const u = Math.max(t0, Math.min(t1, (-Bq + ez * sq / Math.sqrt(A2 + ez * ez)) * inv2A));
        m = Math.max(m, pz + ez * u - R + Math.sqrt(Math.max(0, -Cq - u * (Bq + A2 * u))));
        continue;
      }
      let tc = -Bq * inv2A; tc = tc < t0 ? t0 : tc > t1 ? t1 : tc;
      if (Math.max(pz + ez * t0, pz + ez * t1) - p(Math.hypot(fx + ex * tc, fy + ey * tc)) <= Math.max(m, best)) continue;
      const f = (u) => pz + ez * u - p(Math.hypot(fx + ex * u, fy + ey * u));
      let lo = t0, hi = t1;
      for (let k = 0; k < 32 && hi - lo > 1e-9; k++) { const m1 = hi - GRC * (hi - lo), m2 = lo + GRC * (hi - lo); if (f(m1) < f(m2)) lo = m1; else hi = m2; }
      m = Math.max(m, f((lo + hi) / 2), f(t0), f(t1));
    }
    return m;
  }
}

// ---------------------------------------------------------------------------
// Abstechen (immer zuletzt): Einstich mit Schaftfräser links vom Teil, Fräser radial (Y = 0), A dreht, Z fällt je Umdrehung
// um die Zustellung (Spirale). partAllow: so viel Material bleibt links am Teil stehen (Abstand Teil-Stirnfläche bis zur
// Schnittkante); webDia: Reststeg-Ø (0 = ganz durch; ohne Reitstock fällt das Teil dann ab).
export function parting(env, op, prof) {
  const r0 = env.map ? env.map.r0 : env.r0, R = prof.R, warnings = [];
  const xc = env.xPartL - Math.max(0, +op.partAllow || 0) - R;
  let zEnd = Math.max(0, (+op.webDia || 0) / 2);
  // Schaft/Spannmutter dürfen neben der Nut kein Material berühren: tiefste Spitze, bei der sie frei bleiben
  const map = env.map, body = toolBodyParts(prof, env.tool, env.holderD).slice(1), margin = 0.5;
  let zBody = -Infinity;
  // Das Teil dreht sich beim Abstechen ganz herum: jede Materialstelle kommt einmal oben unter das Werkzeug – also zählt je
  // Scheibe unter dem Werkzeugteil der größte Radius
  if (map) for (const b of body) {
    const Rb = b.prof.R, i0 = Math.max(0, Math.floor((xc - Rb - map.x0) / map.dx)), i1 = Math.min(map.nx - 1, Math.floor((xc + Rb - map.x0) / map.dx));
    for (let i = i0; i <= i1; i++) {
      if (Math.abs(map.xc(i) - xc) <= R + 0.1) continue;   // die Nut selbst ist an dieser Stelle schon ausgefräst
      let rm = 0; for (let j = 0; j < map.nth; j++) rm = Math.max(rm, map.R[i * map.nth + j]);
      zBody = Math.max(zBody, rm - b.lift + margin);
    }
  }
  // Futter (links, Radius chuck.r): kein Werkzeugteil, das über die Futterseite reicht, tiefer als der Futterradius
  let byChuck = false;
  if (env.chuck) for (const b of toolBodyParts(prof, env.tool, env.holderD)) if (xc - b.prof.R < env.chuck.x + margin) { const v = env.chuck.r - b.lift + margin; if (v > zBody) { zBody = v; byChuck = true; } }
  if (zBody > zEnd && byChuck) {
    warnings.push(`Abstechen nur bis Ø ${fmtMM(2 * zBody)} mm: Fräser bzw. Spannmutter kämen sonst ans Futter. Mehr Abstand zum Futter einstellen (Rohteil länger ausspannen) und neu rechnen.`);
    zEnd = zBody;
  }
  if (zBody > zEnd) {
    const need = Math.ceil((+env.tool?.stickout || 0) + (zBody - zEnd));
    warnings.push(`Abstechen nur bis Ø ${fmtMM(2 * zBody)} mm: tiefer stieße die Spannmutter (bzw. der Schaft) neben der Nut ans Material. Reststeg mit der Säge trennen – oder den Fräser länger ausspannen (etwa ${need} mm, Schneidenlänge beachten) und neu rechnen.`);
    zEnd = zBody;
  }
  const step = Math.max(0.05, Math.min(+op.stepdown || 0.5, prof.flute)), dA = 2;
  const feed = +op.feed || 300, plunge = +op.plunge || 150, safeZ = Math.max(r0 + Math.max(0.5, +op.retract || 5), byChuck ? zBody : -Infinity);
  const mv = new Moves();
  // erst knapp über dem höchsten Material in der Nut beginnen (nach dem Schruppen steht dort oft viel weniger als r0)
  let rTop = r0;
  if (map) { rTop = 0; const i0 = Math.max(0, Math.floor((xc - R - map.x0) / map.dx)), i1 = Math.min(map.nx - 1, Math.floor((xc + R - map.x0) / map.dx)); for (let i = i0; i <= i1; i++) for (let j = 0; j < map.nth; j++) rTop = Math.max(rTop, map.R[i * map.nth + j]); rTop = Math.min(r0, rTop); }
  const zStart = rTop + 0.5;
  // am Futter gar nicht bis ins Material: keine Bahn (sonst Eilgang hinunter und Schnitt in der Luft), nur der Hinweis
  if (zEnd >= zStart - 1e-9) return { moves: new Float64Array(0), A: new Float64Array(0), warnings, x: xc, zEnd };
  mv.push(MOVE.RAPID, xc, 0, safeZ, 0, 0);
  mv.push(MOVE.RAPID, xc, 0, zStart, 0, 0);
  // Spirale: je 360° um step tiefer, am Ende eine volle Runde auf zEnd
  let a = 0, z = zStart;
  while (z > zEnd + 1e-9) { a += dA; z = Math.max(zEnd, zStart - (a / 360) * step); mv.push(MOVE.CUT, xc, 0, z, a, feed); }
  for (let k = 0; k < 360 / dA; k++) { a += dA; mv.push(MOVE.CUT, xc, 0, zEnd, a, feed); }
  mv.push(MOVE.RAPID, xc, 0, safeZ, a, 0);
  if (zEnd <= 1e-9) warnings.push('Abstechen ganz durch: Ohne Reitstock fällt das Teil am Ende ab – auffangen oder einen Reststeg (Ø) einstellen.');
  void zBody;
  if (r0 - zEnd > prof.flute) warnings.push(`Abstechtiefe ${fmtMM(r0 - zEnd)} mm ist größer als die Schneidenlänge ${fmtMM(prof.flute)} mm – der Schaft reibt in der Nut.`);
  void plunge;
  return { moves: Float64Array.from(mv.m), A: Float64Array.from(mv.A), warnings, x: xc, zEnd };
}
const fmtMM = (v) => String(Math.round(v * 100) / 100).replace('.', globalThis.FW_DEC === '.' ? '.' : ',');

// Laufzeit mit Drehachse: Vorschub gilt für den Weg am Werkzeug (XYZ und Bogen am Radius der Werkzeugspitze);
// Eilgang: XYZ mit rapidFeed, A mit aRapid (°/min) – das Langsamere zählt.
export function rotaryStats(moves, A, { rapidFeed = 3000, aRapid = 2400, rTool = 0 } = {}) {
  let t = 0, cut = 0, rapid = 0, px = moves[1], py = moves[2], pz = moves[3], pa = A[0];
  for (let k = 0, o = 0; o < moves.length; o += STRIDE, k++) {
    const ty = moves[o], x = moves[o + 1], y = moves[o + 2], z = moves[o + 3], f = moves[o + 4], a = A[k];
    const L = Math.hypot(x - px, y - py, z - pz), da = Math.abs(a - pa);
    if (ty === MOVE.DWELL) t += f / 60;
    else if (ty === MOVE.SPINDLE) { /* keine Bewegung */ }
    else if (ty === MOVE.RAPID) { t += Math.max(L / rapidFeed, da / aRapid); rapid += L; }
    else { const d = partDist(px, py, pz, pa, x, y, z, a, rTool); t += d / Math.max(1, f); cut += d; }
    px = x; py = y; pz = z; pa = a;
  }
  return { timeMin: t * 1.1, length: { cut, rapid } };
}

// Gleichmäßige Belastung: Die Bahn läuft gegen die Rohteil-Karte (Stand vor der Operation; map wird dabei verändert). Wo
// der Fräser mehr Material je Minute abtragen würde als qMax (mm³/min, aus den Einstellungen der Operation), wird der
// Vorschub dort gesenkt – die Bewegung wird dazu in Stücke von etwa chunk mm geteilt. Zeit: Weg der Spitze am Teil / F
// (so rechnet der Post den Vorschub um). Eilgang und Eintauchen bleiben (kein Schnitt bzw. eigener Vorschub) – außer sie
// berühren Material (fCut, unten).
// Vorschub nie unter fMin × F (darunter reiben die Schneiden nur); worst = kleinster nötiger Anteil (ohne Untergrenze).
// fCut (Schnittvorschub): Verbindungen, Eintauchen und Eilgänge, die laut Karte Material abtragen, fahren höchstens damit –
// ein Eilgang mit Materialkontakt wird dort zur Verbindung mit Vorschub. Die Bahnen fahren schnell nur durch Freigeräumtes;
// das Raster beim Rechnen hält aber schmale Grate am Zellrand schon für weg (Laufbuchse, 3+1: Eilgang auf 1 mm über der
// Ebene durch einen 1 mm hohen Rest, Verbindungen mit 1400 mm/min durch 0,3 mm Wand – zwei Ø2-Fräser gebrochen).
// Auch ohne qMax (Gleichmäßige Belastung aus) aktiv.
export function limitLoad(map, moves, A, prof, qMax, { chunk = 0.3, fMin = 0.05, fCut = 0, touch = 0.0005, progress = null } = {}) {
  const st = { len: 0, worst: 1, addMin: 0, slowed: 0, slowedLen: 0 };
  if (!(qMax > 0) && !(fCut > 0) || moves.length < 2 * STRIDE) return Object.assign({ moves, A }, st);
  const out = [], outA = [], lin = Math.max(0.05, Math.min(0.1, prof.R * 0.2)), cuts = [];
  map.cutV = 0;
  // Abtragsvolumen je Zwischenpunkt (ganzzahlig, VOL_UNIT): verteilt stückweise vorab (gleiche Zwischenpunkte, gleiche
  // Karte – gleiche Werte), sonst hier der Reihe nach
  const pd = PAR && SAB && map.R.buffer instanceof SAB ? parProf(prof) : null;
  const nOf = (o, px, py, pz, pa) => {
    const x = moves[o + 1], y = moves[o + 2], z = moves[o + 3], a = A[o / STRIDE];
    const L = Math.hypot(x - px, y - py, z - pz), rr = Math.max(Math.hypot(py, pz), Math.hypot(y, z), 1), da = (a - pa) * Math.PI / 180;
    return Math.max(1, Math.ceil(L / lin), Math.ceil(Math.abs(da) * rr / lin));
  };
  let vol = null, vEnd = 0, vi = 0, cv = 0;
  let px = moves[1], py = moves[2], pz = moves[3], pa = A[0];
  for (let k = 0, o = 0; o < moves.length; o += STRIDE, k++) {
    if (progress && k % 20000 === 0) progress(o / moves.length);   // lange Bahnen: Fortschritt (ändert nichts an der Bahn)
    const t = moves[o], x = moves[o + 1], y = moves[o + 2], z = moves[o + 3], f = moves[o + 4], a = A[k];
    if (t === MOVE.DWELL || t === MOVE.SPINDLE) { for (let q = 0; q < STRIDE; q++) out.push(moves[o + q]); outA.push(a); continue; }
    if (pd && k >= vEnd) {
      // nächstes Stück: Bewegungen k … vEnd−1 mit zusammen etwa 250 000 Zwischenpunkten
      let ns = 0, e = k, qx = px, qy = py, qz = pz, qa = pa;
      for (let oo = o; oo < moves.length && (ns < 250000 || e === k); oo += STRIDE, e++) {
        const tt = moves[oo]; if (tt === MOVE.DWELL || tt === MOVE.SPINDLE) continue;
        ns += nOf(oo, qx, qy, qz, qa); qx = moves[oo + 1]; qy = moves[oo + 2]; qz = moves[oo + 3]; qa = A[oo / STRIDE];
      }
      vol = PAR.ll(map, moves.subarray(o, e * STRIDE), A.subarray(k, e), pd, [px, py, pz, pa], ns); vEnd = e; vi = 0;
    }
    const L = Math.hypot(x - px, y - py, z - pz), rr = Math.max(Math.hypot(py, pz), Math.hypot(y, z), 1), da = (a - pa) * Math.PI / 180;
    const n = Math.max(1, Math.ceil(L / lin), Math.ceil(Math.abs(da) * rr / lin));
    // schnell (Verbindung, Eintauchen, Eilgang): bei Materialkontakt höchstens Schnittvorschub
    const fast = fCut > 0 && k > 0 && (t === MOVE.LINK || t === MOVE.PLUNGE || t === MOVE.RAPID || (t === MOVE.LEAD && f > fCut));
    const lim = k > 0 && (fast || (qMax > 0 && f > 0 && (t === MOVE.CUT || t === MOVE.LINK || t === MOVE.LEAD || t === MOVE.RAMP)));
    cuts.length = 0;
    let v0 = cv, cl = 0;
    for (let s = 1; s <= n; s++) {
      const u = s / n, xs = px + (x - px) * u, ys = py + (y - py) * u, zs = pz + (z - pz) * u, as = (pa + (a - pa) * u) * Math.PI / 180;
      if (vol) cv += vol[vi++];
      else if (zs < map.r0) { const c0 = map.cutV; map.stamp(prof, xs, ys, zs, as); cv += map.cutV - c0; }
      if (!lim) continue;
      cl += partDist(px + (x - px) * (s - 1) / n, py + (y - py) * (s - 1) / n, pz + (z - pz) * (s - 1) / n, pa + (a - pa) * (s - 1) / n, xs, ys, zs, pa + (a - pa) * u, prof.R);
      if (cl >= chunk || s === n) { cuts.push([u, (cv - v0) / VOL_UNIT, cl]); v0 = cv; cl = 0; }
    }
    // Vorschub je Stück (in 5-%-Stufen, damit gleiche Stücke zusammenbleiben); bis 15 % über der Einstellung bleibt er
    // c = [u, Volumen, Weg, Vorschub, Art]
    let any = false;
    for (const c of cuts) {
      let fc = f, tc = t;
      if (fast && c[1] > touch) {
        // schnelle Bewegung durch Material: mit Schnittvorschub (Eilgang wird zur Verbindung)
        if (t === MOVE.RAPID) { tc = MOVE.LINK; fc = fCut; } else fc = Math.min(f, fCut);
        any = true; if (t === MOVE.RAPID || f > fCut) { st.slowed++; st.slowedLen += c[2]; }
      }
      const need = qMax > 0 && fc > 0 && tc !== MOVE.PLUNGE && tc !== MOVE.RAPID && c[2] > 1e-3 && c[1] > 1e-9 ? qMax * c[2] / (c[1] * fc) : 1;
      if (need < 0.87) { any = true; if (need < st.worst) st.worst = need; fc = Math.max(fMin, Math.floor(need * 20) / 20) * fc; }
      c.push(fc, tc);
    }
    if (!any) { for (let q = 0; q < STRIDE; q++) out.push(moves[o + q]); outA.push(a); }
    else for (let i = 0; i < cuts.length; i++) {
      const c = cuts[i];
      if (c[4] === t && t !== MOVE.RAPID && c[3] < f) { st.len += c[2]; st.addMin += c[2] / c[3] - c[2] / f; }
      if (i + 1 < cuts.length && cuts[i + 1][3] === c[3] && cuts[i + 1][4] === c[4]) continue;
      const u = c[0];
      out.push(c[4], px + (x - px) * u, py + (y - py) * u, pz + (z - pz) * u, c[3]); outA.push(pa + (a - pa) * u);
    }
    px = x; py = y; pz = z; pa = a;
  }
  return Object.assign({ moves: Float64Array.from(out), A: Float64Array.from(outA) }, st);
}

// Werkzeugkörper aus mehreren Teilen (je Teil eigenes exaktes Absenken, um seine Höhe über der Spitze versetzt)
export class ToolBody {
  constructor(pos, parts) {
    let m = pos && pos.T ? pos : null;
    this.q = parts.map(pt => { const dq = new DirQuery(m || pos, pt.prof); if (!m) m = dq.M; return { dq, lift: pt.lift }; });
    this.M = m;
  }
  drop(aDeg, x, y, limit = Infinity, minZ = NEG) {
    let best = minZ, res = NEG;
    for (const { dq, lift } of this.q) {
      const floor = best > NEG / 2 ? best + lift : NEG;
      const d = dq.drop(aDeg, x, y, limit + lift, floor);
      if (d > NEG / 2) {
        const v = d - lift;
        if (v > best) { best = res = v; if (best > limit) return res; }
      }
    }
    return res;
  }
}
// um d verkleinerter Werkzeugkörper (für die Prüfung der Eindringtiefe)
export const erodedParts = (parts, d) => parts.map(pt => ({ prof: erodedProfile(pt.prof, d), lift: pt.lift + d }));

// Prüfung Schruppen 3+1: je Seite/Stufe ein exaktes Höhenraster im gedrehten Rahmen (Start: vorsichtiger Stand der Karte,
// feiner als beim Rechnen). Meldet Eilgänge im Material (wie die 3-Achs-Prüfung); die Karte wird mitgeführt.
// Die Karte allein wäre hier zu vorsichtig: senkrechte Wände im gedrehten Rahmen stellt sie schräg dar.
export function verifyIndexed(env, rough, prof, Grid, StockSim, h = 0.1, checkParts = null) {
  const { map } = env, r0 = map.r0, xR = map.x0 + map.nx * map.dx;
  const events = [], hold = { holder: 0, holderAt: null };
  const runMap = (a, b) => {
    const ev = map.run(rough.moves.subarray(a * STRIDE, b * STRIDE), rough.A.subarray(a, b), prof, a > 0 ? [rough.moves[(a - 1) * STRIDE + 1], rough.moves[(a - 1) * STRIDE + 2], rough.moves[(a - 1) * STRIDE + 3], rough.A[a - 1]] : null, checkParts);
    if (ev.holder) { hold.holder += ev.holder; if (!hold.holderAt) hold.holderAt = ev.holderAt; }
  };
  let prev = 0;
  for (const part of rough.parts) {
    // Bewegungen zwischen den Abschnitten (Drehen oben) auf der Karte
    if (part.from > prev) runMap(prev, part.from);
    const a = part.angle * Math.PI / 180;
    const grid = Grid.around(env.xPartL - 3, -r0, xR, r0, h, prof.R + 3);
    const S = map.heightfield(grid, a), sim = new StockSim(grid, S, prof);
    const mv = rough.moves.subarray(part.from * STRIDE, part.to * STRIDE);
    sim.run(mv, [mv[1], mv[2], r0 + 10]);
    // Das Höhenraster sieht nur von oben: Hohlräume, die andere Seiten schon ausgeräumt haben, hält es für Material. Ein
    // Eilgang zählt darum nur, wenn auch die Karte (Stand vor dieser Bewegung) unter dem Fräser Material zeigt.
    let done = part.from;
    for (const e of sim.events.filter(e => e.type === 'eilgang').sort((p, q) => p.move - q.move)) {
      const k = part.from + e.move;
      if (k < 1) continue;
      if (k > done) { runMap(done, k); done = k; }
      const o0 = (k - 1) * STRIDE, o1 = k * STRIDE, n = Math.max(2, Math.ceil(Math.hypot(rough.moves[o1 + 1] - rough.moves[o0 + 1], rough.moves[o1 + 2] - rough.moves[o0 + 2], rough.moves[o1 + 3] - rough.moves[o0 + 3]) / 0.2));
      let hit = 0;
      for (let q = 0; q <= n; q++) {
        const u = q / n, x = rough.moves[o0 + 1] + (rough.moves[o1 + 1] - rough.moves[o0 + 1]) * u, y = rough.moves[o0 + 2] + (rough.moves[o1 + 2] - rough.moves[o0 + 2]) * u, z = rough.moves[o0 + 3] + (rough.moves[o1 + 3] - rough.moves[o0 + 3]) * u;
        hit = Math.max(hit, map.footTop(x, y, part.angle, prof.R) - z);
      }
      if (hit > 0.05) events.push(Object.assign({ angle: part.angle }, e, { depth: Math.min(e.depth, hit) }));
    }
    runMap(done, part.to);
    prev = part.to;
  }
  if (prev < rough.A.length) runMap(prev, rough.A.length);
  return { events, rapidIn: events.length, holder: hold.holder, holderAt: hold.holderAt };
}

// Rohteil-Karte als Dreiecksnetz (Teilrahmen) für die Anzeige: Mantel aus den Strahlen (vergröbert um fi × fj) und
// beide Stirnseiten. Liefert Positionen (je Dreieck 9 Werte), wie die übrigen Netze.
// radMapGrid: nur das Radienraster (Scheibe × Winkelblock) – für die Simulation, die ihr Netz im Bild nur nachführt.
// „Teil ist schon geschruppt“: größter Radius des Modells je Strahl (x, θ) plus Aufmaß allow (über die Nachbarstrahlen
// ausgeweitet, eher etwas mehr). Links vom Teil (Spannseite) bleibt das Rohteil, rechts davon ist es weg.
// Liefert die Grenzradien im Raster der Karte (für clipMap).
export function roughedRadii(map, pos, allow = 0.3) {
  const { nx, nth, dx, dth, x0 } = map, M = new Float32Array(nx * nth), h = Math.min(0.05, dx / 2);
  let xmin = Infinity;
  for (let t = 0; t < pos.length; t += 3) if (pos[t] < xmin) xmin = pos[t];
  const put = (x, y, z) => {
    const i = Math.floor((x - x0) / dx); if (i < 0 || i >= nx) return;
    let th = Math.atan2(z, y); if (th < 0) th += TAU;
    const k = i * nth + Math.min(nth - 1, Math.floor(th / dth)), r = Math.hypot(y, z);
    if (r > M[k]) M[k] = r;
  };
  for (let t = 0; t < pos.length; t += 9) {
    const ax = pos[t], ay = pos[t + 1], az = pos[t + 2], bx = pos[t + 3], by = pos[t + 4], bz = pos[t + 5], cx = pos[t + 6], cy = pos[t + 7], cz = pos[t + 8];
    const L = Math.max(Math.hypot(bx - ax, by - ay, bz - az), Math.hypot(cx - ax, cy - ay, cz - az), Math.hypot(cx - bx, cy - by, cz - bz));
    const n = Math.max(1, Math.ceil(L / h));
    for (let u = 0; u <= n; u++) for (let v = 0; u + v <= n; v++) {
      const a = u / n, b = v / n, c = 1 - a - b;
      put(ax * c + bx * a + cx * b, ay * c + by * a + cy * b, az * c + bz * a + cz * b);
    }
  }
  // ausweiten: in x um (allow + h), im Winkel je nach Radius um (allow + h) / r, dann + allow
  const g = allow + h, rx = Math.ceil(g / dx), W = new Float32Array(nx * nth);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nth; j++) {
    let m = 0; for (let ii = Math.max(0, i - rx); ii <= Math.min(nx - 1, i + rx); ii++) { const v = M[ii * nth + j]; if (v > m) m = v; }
    W[i * nth + j] = m;
  }
  for (let i = 0; i < nx; i++) {
    const base = i * nth, row = W.subarray(base, base + nth), out = new Float32Array(nth);
    for (let j = 0; j < nth; j++) {   // jeder Strahl breitet sich um ± g / r aus (Bogen g auf seinem Radius)
      const r = row[j]; if (!(r > 0)) continue;
      const rj = Math.min(nth >> 1, Math.ceil(g / Math.max(r, g) / dth));
      for (let d = -rj; d <= rj; d++) { const jj = ((j + d) % nth + nth) % nth; if (r > out[jj]) out[jj] = r; }
    }
    for (let j = 0; j < nth; j++) M[base + j] = out[j] > 0 ? out[j] + allow : 0;
    if (x0 + (i + 1) * dx <= xmin) M.fill(map.r0, base, base + nth);
  }
  return M;
}
// Karte auf die Grenzradien C zuschneiden (min je Strahl), Lücken darüber entfallen
export function clipMap(map, C) {
  const m = map.clone(), R = m.R, G0 = m.G0, G1 = m.G1;
  for (let k = 0; k < R.length; k++) {
    if (C[k] >= R[k]) continue;
    R[k] = C[k];
    if (G1[k] > G0[k]) { if (G0[k] >= R[k]) { G0[k] = 0; G1[k] = 0; } else if (G1[k] > R[k]) G1[k] = R[k]; }
    if (m.GX) { const K1 = m.K - 1, gx = k * 2 * K1; for (let q = 0; q < K1; q++) { const o = gx + 2 * q; if (m.GX[o + 1] > m.GX[o]) { if (m.GX[o] >= R[k]) { m.GX[o] = 0; m.GX[o + 1] = 0; } else if (m.GX[o + 1] > R[k]) m.GX[o + 1] = R[k]; } } }
  }
  m.invalidate();
  return m;
}
// Feinkarte für die Anzeige (Simulation, Prüfung): Kopie mit bis zu K Lücken je Strahl. Die Bahnen rechnen weiter mit
// einer Lücke (vorsichtig); beim Schruppen 3+1 von mehreren Seiten schneidet ein Strahl aber oft zwei Taschen – mit nur
// einer Lücke bliebe im Bild Material stehen, das längst weg ist (Schräge in der Tasche, 04.12.2026).
export function withGaps(map, K = 4) {
  if (map.GX && map.K >= K) return map.clone();
  const c = map.clone();
  c.K = K; c.GX = newArr(Float32Array, map.nx * map.nth * 2 * (K - 1));
  if (map.GX) { const K0 = map.K - 1; for (let k = 0; k < map.R.length; k++) for (let q = 0; q < 2 * K0; q++) c.GX[k * 2 * (K - 1) + q] = map.GX[k * 2 * K0 + q]; }
  return c;
}
export function radMapGrid(map, fi = 2, fj = 4) {
  const nx = Math.ceil(map.nx / fi) + 1, nj = Math.ceil(map.nth / fj), dth = map.dth * fj;
  const xs = new Float32Array(nx), R = new Float32Array(nx * nj);
  for (let a = 0; a < nx; a++) {
    const i = Math.min(map.nx - 1, a * fi);
    xs[a] = a === nx - 1 ? map.x0 + map.nx * map.dx : map.x0 + a * fi * map.dx;
    for (let b = 0; b < nj; b++) {
      // größter Radius im Block (sicher: lieber zu viel Material zeigen)
      let r = 0; for (let jj = b * fj; jj < Math.min(map.nth, (b + 1) * fj); jj++) { const v = map.R[i * map.nth + jj]; if (v > r) r = v; }
      R[a * nj + b] = r;
    }
  }
  return { nx, nj, dth, xs, R };
}
export function radMapMesh(map, fi = 2, fj = 4) {
  const { nx, nj, dth, xs, R } = radMapGrid(map, fi, fj), V = new Float32Array(nx * nj * 2);
  for (let a = 0; a < nx; a++) for (let b = 0; b < nj; b++) {
    const r = R[a * nj + b], phi = (b + 0.5) * dth;
    V[(a * nj + b) * 2] = r * Math.cos(phi); V[(a * nj + b) * 2 + 1] = r * Math.sin(phi);
  }
  const out = new Float32Array((nx - 1) * nj * 18 + 2 * nj * 9);
  let o = 0;
  const put = (x, k) => { out[o++] = x; out[o++] = V[k * 2]; out[o++] = V[k * 2 + 1]; };
  for (let a = 0; a < nx - 1; a++) for (let b = 0; b < nj; b++) {
    const b1 = (b + 1) % nj, k00 = a * nj + b, k01 = a * nj + b1, k10 = (a + 1) * nj + b, k11 = (a + 1) * nj + b1;
    put(xs[a], k00); put(xs[a + 1], k11); put(xs[a + 1], k10);   // Umlaufsinn: Normale nach außen
    put(xs[a], k00); put(xs[a], k01); put(xs[a + 1], k11);
  }
  for (const [a, s] of [[0, -1], [nx - 1, 1]]) for (let b = 0; b < nj; b++) {
    const b1 = (b + 1) % nj;
    out[o++] = xs[a]; out[o++] = 0; out[o++] = 0;
    if (s > 0) { put(xs[a], a * nj + b); put(xs[a], a * nj + b1); } else { put(xs[a], a * nj + b1); put(xs[a], a * nj + b); }
  }
  return out;
}

// Radiusbereich der Flanken (Schaufeln o. ä.) automatisch: von außen nach innen, solange der Zylinderschnitt aus mehreren
// getrennten Stücken besteht (jedes deutlich kürzer als ein halber Umfang). Darunter beginnt die Nabe.
export function autoFlankRange(pos, rmax, R = 0.5) {
  const span = (l) => { const a = l.pts.map(p => Math.atan2(p[2], p[1])).sort((u, v) => u - v); let gap = 0; for (let i = 1; i < a.length; i++) gap = Math.max(gap, a[i] - a[i - 1]); return TAU - Math.max(gap, a[0] + TAU - a[a.length - 1]); };
  const rTop = Math.max(0, rmax - 0.05);
  let rLow = null;
  for (let r = rTop; r > 0.5; r -= 0.25) {
    const sp = cylinderSections(pos, r).filter(l => l.pts.length >= 4).map(span).filter(s => s > 0.02);
    if (sp.length >= 2 && sp.every(s => s < Math.PI)) rLow = r; else if (rLow !== null) break;
  }
  return rLow === null ? null : { rTop, rBot: Math.min(rTop, rLow + Math.max(0.5, R * 0.65)) };
}

// ---------------------------------------------------------------------------
// Schruppen simultan (4-Achs, „Rotary roughing“): Fräser zeigt auf die Drehachse (Y = 0), abgetragen wird in
// zylindrischen Schichten von außen nach innen (je Schicht höchstens die Zustelltiefe). Je Schicht zwei bewährte
// Bahnformen: Spirale (X und A gleichzeitig, gleichmäßiger Schnitt) oder Zeilen entlang X (A schaltet weiter, Zickzack);
// „auto“ nimmt je Schicht die schnellere. Wo die Schicht das Modell erreicht, folgt der Fräser dem Modell + Aufmaß.
// Restmaterial: Es wird nur gefräst, wo laut Rohteil-Karte (Stand nach den Operationen davor und den Schichten davor)
// noch Material unter dem Fräser liegt; kurze Luftstücke werden durchfahren, lange übersprungen. Einstieg: im Freien
// neben dem Material (von der Seite); geht das nicht, schräg als Rampe um die Achse.
// op: { stepdown, stepover, pattern: 'auto'|'spiral'|'axial', stockAxial (Aufmaß), xFrom/xTo (Bereich, der Fräser bleibt
//      ganz innerhalb), rMin (tiefste Stelle = Radius), finalPass (letzte Bahn auf Modell + Aufmaß), feed, plunge, rampAngle }
// Futter (links, Radius chuck.r): tiefste erlaubte Spitze je Fräsermitte x – kein Werkzeugteil (Schneide, Schaft, Mutter),
// das über die Futterseite reicht, kommt tiefer als der Futterradius (+ Abstand). Ohne Futter: immer 0.
export function chuckFloor(env, prof, margin = 1) {
  if (!env.chuck) return () => 0;
  const parts = toolBodyParts(prof, env.tool, env.holderD), cx = env.chuck.x + margin, cr = env.chuck.r + margin;
  return (x) => { let z = 0; for (const b of parts) if (x - b.prof.R < cx) z = Math.max(z, cr - b.lift); return z; };
}
export function roughRotary(env, op, prof, cb = {}) {
  const { pos, map } = env, r0 = map.r0, R = prof.R, warnings = [];
  const parts = toolBodyParts(prof, env.tool, env.holderD), body = parts.slice(1);
  const allow = Math.max(0, +op.stockAxial || 0), clr = Math.max(0.5, +op.clearance || 1);
  const sd = Math.max(0.05, Math.min(+op.stepdown || 1, prof.flute || Infinity)), so = Math.max(0.02, +op.stepover || R * 0.8);
  const feed = +op.feed || 500, plunge = +op.plunge || 150, safeZ = r0 + Math.max(0.5, +op.retract || 5);
  const linkFeed = Math.max(feed, +op.linkFeed || 1500);
  const rampTan = Math.tan(Math.max(0.5, Math.min(45, +op.rampAngle || 3)) * Math.PI / 180);
  const xa = +op.xFrom + R, xb = +op.xTo - R;                       // Fräsermitte: ganz im Bereich
  const rMin = Math.max(0, +op.rMin || 0), chZ = chuckFloor(env, prof);
  if (!(xb > xa)) return { moves: new Float64Array(0), A: new Float64Array(0), warnings: ['Bereich schmaler als der Fräser – nichts zu fräsen.'], layers: 0 };
  let rOut = 0; for (let i = 0; i < pos.length; i += 3) rOut = Math.max(rOut, Math.hypot(pos[i + 1], pos[i + 2]));
  // seitliches Aufmaß: beim Absenken gegen das Modell ein um das Aufmaß dickerer Fräser
  // (ohne eigenen Wert gilt das eingestellte Aufmaß auch seitlich – sonst blieb an steilen Flanken fast nichts stehen)
  const srL = op.stockRadial != null && op.stockRadial !== '' ? +op.stockRadial : Math.max(0, +op.stockAxial || 0);
  const dropParts = srL > 0 ? [{ prof: grownProf(prof, srL), lift: 0 }, ...parts.slice(1)] : parts;
  const dqx = new ToolBody(pos, dropParts);
  // exaktes Absenken (Modell, mit Schaft und Mutter) je Winkel über ToolBody (mit gecachten gedrehten Dreiecken)
  const drops = (angles, xsOf, label, f0, f1) => {
    const out = angles.map(() => null);
    angles.forEach((aDeg, j) => {
      if (j % 20 === 0) cb.progress?.(f0 + (f1 - f0) * j / angles.length, `${label}: Winkel ${Math.round(aDeg)}°`);
      const xs = xsOf(j), row = new Float64Array(xs.length);
      for (let i = 0; i < xs.length; i++) row[i] = dqx.drop(aDeg, xs[i], 0);
      out[j] = row;
    });
    return out;
  };
  // Spirale: Winkelschritt so, dass am Außendurchmesser höchstens ¼ R zwischen zwei Punkten liegt
  const dAs = 360 / Math.ceil(360 / Math.max(0.05, (0.25 * R / Math.max(rOut, r0 * 0.5, 1)) * 180 / Math.PI));
  const nAs = Math.round(360 / dAs), revs = Math.max(1, Math.ceil((xb - xa) / so)), Ns = revs * nAs + 1;
  const xS = (k) => Math.max(xa, xb - (k / nAs) * so);
  // Zeilen: gemeinsames Winkelraster (Abstand am Außendurchmesser = Bahnabstand), X-Raster ¼ R
  const dAg = 360 / Math.ceil(360 / Math.max(0.2, (so / Math.max(r0, 1)) * 180 / Math.PI)), nAg = Math.round(360 / dAg);
  const px = Math.max(0.05, Math.min(0.25 * R, 0.5)), nX = Math.max(2, Math.ceil((xb - xa) / px) + 1), xAx = (i) => xb - (xb - xa) * i / (nX - 1);
  const pat = op.pattern || 'auto';
  let ZS = null, ZA = null;
  if (pat !== 'axial') {
    const zz = drops(Array.from({ length: nAs }, (_, j) => j * dAs), (j) => { const xs = []; for (let k = j; k < Ns; k += nAs) xs.push(xS(k)); return xs; }, 'Spirale', 0, pat === 'auto' ? 0.4 : 0.6);
    ZS = new Float64Array(Ns); for (let k = 0; k < Ns; k++) ZS[k] = zz[k % nAs][Math.floor(k / nAs)];
  }
  if (pat !== 'spiral') ZA = drops(Array.from({ length: nAg }, (_, j) => j * dAg), () => Array.from({ length: nX }, (_, i) => xAx(i)), 'Zeilen', pat === 'auto' ? 0.4 : 0, 0.6);
  // Schichten: vom höchsten Material im Bereich bis zur tiefsten erreichbaren Stelle
  const work = map.clone();
  let top = 0; { const i0 = Math.max(0, Math.floor((xa - R - work.x0) / work.dx)), i1 = Math.min(work.nx - 1, Math.floor((xb + R - work.x0) / work.dx)); for (let i = i0; i <= i1; i++) for (let j = 0; j < work.nth; j++) top = Math.max(top, work.R[i * work.nth + j]); }
  let zLow = Infinity; for (const z of ZS || []) if (z > NEG / 2) zLow = Math.min(zLow, z); if (ZA) for (const row of ZA) for (const z of row) if (z > NEG / 2) zLow = Math.min(zLow, z);
  zLow = Math.max(rMin, zLow + allow);
  let zHiFinal = zLow; if (ZA) for (const row of ZA) for (const z of row) if (z > NEG / 2 && z + allow > zHiFinal) zHiFinal = z + allow;
  zHiFinal = Math.min(zHiFinal, top);
  // stepDeep (Schlusslauf nach dem Adaptiv): Wo über der letzten Bahn mehr als die Zustelltiefe steht (die Schichten kamen
  // dort nicht hin – enge Lücken, Nut am Steg), fährt der Fräser das Stück erst hin und her, je eine Zustelltiefe tiefer,
  // ohne abzuheben. Sonst nähme die letzte Bahn dort alles auf einmal (tiefer Vollschnitt, auch über die Schneide hinaus).
  const stepDeep = !!op.finalOnly && !!op.stepDeep;
  const levels = []; if (!op.finalOnly) for (let r = top - sd; r > zLow + 1e-6; r -= sd) levels.push(r);
  if (op.finalPass !== false || !levels.length) levels.push(-Infinity);   // letzte Bahn: Modell + Aufmaß (bzw. Tiefengrenze)
  // Material unter dem Fräser (radial, Spitze z bei A = a)? – Rohteil-Karte, Abtrag dicker als 0,03 mm zählt
  const need = (x, z, a) => z < work.r0 && work.stamp(prof, x, 0, z, a * Math.PI / 180, true) > 0;
  const zFree = body.length ? r0 - Math.min(...body.map(b => b.lift)) : Infinity;
  let raised = 0;
  // Schaft/Mutter mit 0,2 mm Luft prüfen (zwischen den Bahnpunkten dreht sich das Teil weiter, die Prüfung tastet feiner)
  const bodyG = body.map(b => ({ lift: b.lift - 0.2, prof: Object.assign({}, b.prof, { R: b.prof.R + 0.3 }) }));
  const bodyOk = (x, z, a) => bodyG.every(b => z + b.lift >= r0 || !work.stamp(b.prof, x, 0, z + b.lift, a * Math.PI / 180, true));
  const bodyZ = (x, z, a) => {
    if (z >= zFree || bodyOk(x, z, a)) return z;
    let lo = z, hi = zFree; while (hi - lo > 0.05) { const m = (lo + hi) / 2; if (bodyOk(x, m, a)) hi = m; else lo = m; }
    raised++; return hi;
  };
  const moves = [], A = [];
  const push = (t, x, y, z, f, a) => { moves.push(t, x, y, z, f); A.push(a); };
  const last = () => { const n = moves.length - STRIDE; return n >= 0 ? [moves[n + 1], moves[n + 2], moves[n + 3], A[A.length - 1]] : null; };
  // Weg nach oben und zum Startpunkt: hoch, im Eilgang hinüber (A dreht mit), Einstieg
  const retract = () => { const l = last(); if (l && l[2] < safeZ) push(MOVE.RAPID, l[0], 0, safeZ, 0, l[3]); };
  // Einstieg an Punkt (x, z, a): neben Material (prev frei) senkrecht im Freien; sonst Rampe um die Achse (A rückwärts)
  const enter = (x, z, a, freeBefore) => {
    retract();
    let t = Math.max(z, work.footTop(x, 0, a, R + 0.2));
    if (freeBefore || t <= z + 0.05) {
      // unter dem Fräser selbst ist frei (Rohteil-Karte): im Eilgang bis knapp über die Schnitthöhe, Rest mit Eintauchvorschub
      const tIn = Math.max(z, work.footTop(x, 0, a, R + 0.05));
      push(MOVE.RAPID, x, 0, safeZ, 0, a);
      const zr = Math.min(safeZ, (freeBefore ? Math.max(z, Math.min(t, tIn)) : t) + 0.3);
      if (zr < safeZ - 1e-6) push(MOVE.RAPID, x, 0, zr, 0, a);
      push(MOVE.PLUNGE, x, 0, z, plunge, a); return;
    }
    // Rampe: Höhe t + clr → z über den Winkel Δ (Bogen am Radius z bzw. R), jede Stelle exakt gegen das Modell geprüft
    const rr = Math.max(z, R, 1), dDeg = Math.min(330, (t + clr - z) / rampTan / rr * 180 / Math.PI), n = Math.max(2, Math.ceil(dDeg / 2));
    for (let d = 0; d <= dDeg; d += 5) t = Math.max(t, work.footTop(x, 0, a - d, R + 0.2));   // Material über den ganzen Rampenwinkel
    const h0 = t + clr;
    push(MOVE.RAPID, x, 0, safeZ, 0, a - dDeg);
    push(MOVE.RAPID, x, 0, h0, 0, a - dDeg);
    let pz = h0;
    for (let s = 1; s <= n; s++) {
      const u = s / n, aa = a - dDeg * (1 - u), zl = h0 + (z - h0) * u, zm = dqx.drop(aa, x, 0) + allow;
      const zz = Math.max(zl, zm, z);
      if (zz > pz + 0.02) push(MOVE.RAMP, x, 0, zz, feed, A[A.length - 1]);
      push(MOVE.RAMP, x, 0, zz, +op.rampFeed || feed * 0.6, aa); pz = zz;
    }
  };
  // Eine Folge von Punkten [x, zBahn, a] einer Schicht abfahren: nur Stücke mit Material, Luftstücke ≤ gap durchfahren
  // connected: der Fräser steht schon unten auf P[0] (Zickzack-Wechsel) – dann ohne neuen Einstieg weiter
  // dk (stepDeep, letzte Bahn): eigene Karte, die mitläuft – daraus die Zahl der Zwischenbahnen je Punkt
  const runPoints = (P, gapPts, connected = false, dk = null) => {
    const n = P.length; if (!n) return;
    const hit = P.map(p => p[3]);
    let k = connected ? 0 : -1;
    while (k < n) {
      let s0, pz;
      if (k === 0 && connected) { s0 = 0; pz = last()[2]; }
      else {
        k = Math.max(k, 0);
        while (k < n && !hit[k]) k++;
        if (k >= n) break;
        // Einstieg einen Punkt vorher, wenn dort frei (von der Seite)
        s0 = k > 0 ? k - 1 : k;
        enter(P[s0][0], P[s0][1], P[s0][2], k > 0 && !hit[k - 1]);
        pz = P[s0][1];
      }
      let e = s0;   // Ende des Stücks (mit überbrückten Lücken)
      for (let q = s0 + 1; q < n; q++) { if (hit[q]) e = q; else if (q - e > gapPts) break; }
      // Stücke zwischen zwei Luftpunkten (kein Material am Anfang und am Ende) mit Verbindungsvorschub
      const qEnd = Math.min(n - 1, e + 1);
      let deepEnd = -1;
      for (let q = s0 + 1; q <= qEnd; q++) {
        if (dk && hit[q] && q > deepEnd) {
          // Zwischenbahnen: Stück q..q1 mit Material mehr als Zustelltiefe über der Bahn (kurze Lücken bis 3 Punkte
          // überbrückt); gerade Zahl, damit die letzte rückwärts bei q endet und die Bahn dort normal weitergeht
          const J = (t) => { dk.flush(); const p = P[t]; let j = 0; while (j < 15 && p[1] + (j + 1) * sd < dk.map.r0 && dk.map.stamp(prof, p[0], 0, p[1] + (j + 1) * sd, p[2] * Math.PI / 180, true)) j++; return j; };
          let m = J(q);
          if (m > 0) {
            let q1 = q;
            for (let t = q + 1, miss = 0; t <= qEnd && miss <= 3; t++) { const jt = hit[t] ? J(t) : 0; if (jt > 0) { q1 = t; miss = 0; if (jt > m) m = jt; } else miss++; }
            if (m % 2) m++;
            for (let j = m; j >= 1; j--) {
              const fwd = j % 2 === 0;
              for (let i = 0; i <= q1 - q; i++) {
                const t = fwd ? q + i : q1 - i, zj = P[t][1] + j * sd;
                if (i === 0 && j < m) push(MOVE.PLUNGE, P[t][0], 0, zj, plunge, P[t][2]);
                else holdStep(push, moves, A, P[t][0], 0, zj, P[t][2], pz, feed, linkFeed);
                pz = zj;
              }
            }
            push(MOVE.PLUNGE, P[q][0], 0, P[q][1], plunge, P[q][2]); pz = P[q][1];
            deepEnd = q1; continue;
          }
        }
        const air = !hit[q] && !hit[q - 1], m0 = moves.length;
        holdStep(push, moves, A, P[q][0], 0, P[q][1], P[q][2], pz, feed, linkFeed); pz = P[q][1];
        if (air) for (let o = m0; o < moves.length; o += STRIDE) { moves[o] = MOVE.LINK; moves[o + 4] = linkFeed; }
      }
      k = e + 2;
    }
  };
  // ohne Modell unter dem Fräser (z. B. rechts vom Teil): Schicht, zuletzt nicht tiefer als die tiefste Modellstelle
  const layerZ = (lev, zm, x, a) => bodyZ(x, Math.max(chZ(x), zm <= NEG / 2 ? Math.max(isFinite(lev) ? lev : zLow, rMin) : Math.max(lev, zm + allow, rMin)), a);
  // Karte für stepDeep: Kopie, die die neuen Bewegungen nachfährt (je Versuch eigene – „auto“ rechnet beide Muster)
  const deepMap = (lev) => {
    if (!stepDeep || isFinite(lev)) return null;
    const dk = { map: work.clone(), applied: moves.length / STRIDE };
    dk.flush = () => {
      if (moves.length <= dk.applied * STRIDE) return;
      const a0 = dk.applied, st = a0 > 0 ? [moves[(a0 - 1) * STRIDE + 1], moves[(a0 - 1) * STRIDE + 2], moves[(a0 - 1) * STRIDE + 3], A[a0 - 1]] : null;
      dk.map.run(Float64Array.from(moves.slice(a0 * STRIDE)), Float64Array.from(A.slice(a0)), prof, st);
      dk.applied = moves.length / STRIDE;
    };
    return dk;
  };
  const genSpiral = (lev, aOff) => {
    const P = [];
    for (let k = 0; k < Ns; k++) { const x = xS(k), a = aOff + k * dAs, z = layerZ(lev, ZS[k], x, a); P.push([x, z, a, need(x, z, a)]); }
    const m0 = moves.length; runPoints(P, Math.ceil(nAs / 2), false, deepMap(lev)); return m0;   // Lücken bis ½ Umdrehung mit Verbindungsvorschub
  };
  const genAxial = (lev, aOff) => {
    // Zeilenabstand = Bahnabstand auf dem Radius der Schicht; die letzte Bahn (Modell + Aufmaß) reicht von der Nabe bis
    // nach außen – dort zählt der größte Radius, den sie erreicht (sonst lägen die Zeilen außen weiter als der Fräser)
    const r = Math.max(isFinite(lev) ? lev : zHiFinal, zLow, 1), m = Math.max(1, Math.floor((so / r) * 180 / Math.PI / dAg)), lines = [];
    for (let j = 0; j < nAg; j += m) lines.push(j);
    const m0 = moves.length, dk = deepMap(lev);
    let dir = 0;
    for (const j of lines) {
      const P = [];
      for (let ii = 0; ii < nX; ii++) { const i = dir ? nX - 1 - ii : ii, x = xAx(i), a = aOff + j * dAg, z = layerZ(lev, ZA[j][i], x, a); P.push([x, z, a, need(x, z, a)]); }
      if (!P.some(p => p[3])) continue;
      // Zickzack: nächste Zeile beginnt am Ende der vorigen; kurzer Wechsel unten (A weiter), wenn beide Enden Material haben
      const l = last();
      const first = P.findIndex(p => p[3]);
      if (l && first >= 0 && Math.abs(P[first][0] - l[0]) < 2 * px && Math.abs(P[first][2] - l[3]) <= m * dAg + 1e-6 && l[2] < safeZ && turnFree(P[first][0], Math.max(l[2], P[first][1]), l[3], P[first][2])) {
        holdStep(push, moves, A, P[first][0], 0, P[first][1], P[first][2], l[2], feed, linkFeed);
        runPoints(P.slice(first), Math.ceil(5 / px), true, dk);
      } else runPoints(P, Math.ceil(5 / px), false, dk);
      dir ^= 1;
    }
    return m0;
  };
  // Drehen unten von a0 nach a1 auf Höhe z bei x: frei vom Modell (exakt, alle 0,25°) und Schaft/Mutter frei vom Rohteil?
  const turnFree = (x, z, a0, a1) => { const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / 0.25)), thr = z - 0.005; for (let s = 0; s <= n; s++) { const aa = a0 + (a1 - a0) * s / n; if (dqx.drop(aa, x, 0, thr, thr) > thr || !bodyOk(x, z, aa)) return false; } return true; };
  // Zeit einer Bewegungsfolge (für „auto“)
  const timeOf = (m0) => rotaryStats(Float64Array.from(moves.slice(m0)), Float64Array.from(A.slice(m0 / STRIDE)), { rTool: R }).timeMin;
  const stats = { spiral: 0, axial: 0 };
  levels.forEach((lev, li) => {
    cb.progress?.(0.6 + 0.4 * li / levels.length, `Schicht ${li + 1}/${levels.length}${isFinite(lev) ? ` (r ${lev.toFixed(1)})` : ' (Modell + Aufmaß)'}`);
    const l0 = last(), aOff = l0 ? Math.ceil(l0[3] / 360) * 360 : 0;
    let use = pat;
    if (pat === 'auto') {
      const m0 = moves.length, a0 = A.length, r0s = raised;
      genSpiral(lev, aOff); const tS = timeOf(m0); moves.length = m0; A.length = a0;
      genAxial(lev, aOff); const tA = timeOf(m0); moves.length = m0; A.length = a0; raised = r0s;
      use = tS <= tA * 1.05 ? 'spiral' : 'axial';   // bei Gleichstand die Spirale (gleichmäßiger Schnitt)
    }
    const m0 = use === 'spiral' ? genSpiral(lev, aOff) : genAxial(lev, aOff);
    if (moves.length > m0) { stats[use]++; work.run(Float64Array.from(moves.slice(m0)), Float64Array.from(A.slice(m0 / STRIDE)), prof); }
  });
  retract();
  if (raised) warnings.push(`Schaft/Spannmutter: an ${raised} Stellen höher geblieben (Material bleibt dort stehen)`);
  return { moves: Float64Array.from(moves), A: Float64Array.from(A), warnings, layers: levels.length, patterns: stats };
}
