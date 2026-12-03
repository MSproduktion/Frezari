// Schlichten am Ende einer Schrupp-Operation (Reiter „Schlichten“): Das Aufmaß an Wänden (Wasserlinie)
// und auf ebenen Böden (konturparallel) wird auf Fertigmaß gefräst. Die Wandbahnen werden exakt gegen die
// Dreiecke des Modells gerechnet (Drop-Cutter wie OpenCAMLib: Werkzeug gegen Fläche, Kante, Ecke), nicht nur
// gegen das Rechenraster – so hält die Bahn die eingestellte Genauigkeit (z. B. 0,01 mm) ein.

import { Grid, NEG, edt, sampleBilinear } from './grid.js';
import { isoContours, isoContoursMulti } from './contour.js';
import { MOVE, STRIDE, simplify } from './toolpath.js';
import { sideRule, filterRule, centerMargin } from './region.js';
import { kern, kernMesh, freeQuery } from './kern.js';
import { toolProfile, profOffset, flatProf } from './tools.js';

const GR = (Math.sqrt(5) - 1) / 2;
const FIN_CHUNK = 2;   // Ebenen je Teilaufgabe beim Schlichten
const fmt = (v) => String(Math.round(v * 100) / 100).replace('.', globalThis.FW_DEC === '.' ? '.' : ',');

// ---------------------------------------------------------------------------
// Exakte Werkzeug-Absenkung auf das Dreiecksnetz. Gilt für alle Werkzeugformen mit konvexem Profil p(r)
// (Schaft-, Kugel-, Torus-, Fasen-, Kegelfräser): Dann ist z(Punkt) − p(Abstand) auf jedem Dreieck konkav,
// und das Maximum liegt am Flächenpunkt in Steigungsrichtung, auf einer Kante oder auf dem Werkzeugrand.
export class MeshQuery {
  constructor(pos, prof) {
    // Rechenkern (Rust), wenn die Werkzeugform dort beschrieben ist – gleiche Rechnung, etwa 4× schneller
    const d = kern && prof.desc;
    if (d && d.kind >= 0 && d.kind <= 4) {
      const K = kern, h = K.mq_new(kernMesh(pos), d.kind, d.a, d.b, d.c, d.d, d.flute, d.shift, d.clamp, prof.R, prof.isFlat ? 1 : 0);
      this.prof = prof; this.R = prof.R; this.flat = !!prof.isFlat; this.kh = h;
      this.hits = (x, y, z) => K.mq_hits(this.kh, x, y, z) !== 0;
      this.drop = (x, y, limit = Infinity) => K.mq_drop(this.kh, x, y, limit);
      freeQuery?.register(this, h);
      return;
    }
    const nt = (pos.length / 9) | 0;
    this.prof = prof; this.R = prof.R; this.flat = !!prof.isFlat;
    const p = this.p = prof.p;
    const R = this.R;
    this.T = Float64Array.from(pos.subarray ? pos.subarray(0, nt * 9) : pos.slice(0, nt * 9));
    const T = this.T;
    this.nt = nt;
    this.zmax = new Float64Array(nt);
    this.box = new Float64Array(nt * 4);
    this.pl = new Float64Array(nt * 4);   // a, b, c (z = a·x + b·y + c), 1 = nicht senkrecht
    this.ds = new Float64Array(nt);       // Abstand des Flächenpunkts vom Werkzeugmittelpunkt
    let xmin = Infinity, ymin = Infinity, xmax = -Infinity, ymax = -Infinity;
    for (let t = 0; t < nt; t++) {
      const o = t * 9;
      const ax = T[o], ay = T[o + 1], az = T[o + 2], bx = T[o + 3], by = T[o + 4], bz = T[o + 5], cx = T[o + 6], cy = T[o + 7], cz = T[o + 8];
      this.zmax[t] = Math.max(az, bz, cz);
      const x0 = Math.min(ax, bx, cx), x1 = Math.max(ax, bx, cx), y0 = Math.min(ay, by, cy), y1 = Math.max(ay, by, cy);
      this.box.set([x0, y0, x1, y1], t * 4);
      if (x0 < xmin) xmin = x0; if (x1 > xmax) xmax = x1; if (y0 < ymin) ymin = y0; if (y1 > ymax) ymax = y1;
      const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const nl = Math.hypot(nx, ny, nz);
      if (nl > 0 && Math.abs(nz) > 1e-9 * nl) {
        const a = -nx / nz, b = -ny / nz;
        this.pl.set([a, b, az - a * ax - b * ay, 1], t * 4);
        const g = Math.hypot(a, b);
        if (this.flat) this.ds[t] = g > 1e-12 ? R : 0;
        else if (g > 1e-12) {
          // Maximum von g·d − p(d) auf [0, R] (konkav) per Goldenem Schnitt
          let lo = 0, hi = R;
          for (let k = 0; k < 40; k++) { const m1 = hi - GR * (hi - lo), m2 = lo + GR * (hi - lo); if (g * m1 - p(m1) < g * m2 - p(m2)) lo = m1; else hi = m2; }
          this.ds[t] = (lo + hi) / 2;
        }
      }
    }
    if (!nt) { xmin = ymin = 0; xmax = ymax = 1; }
    // Eimer-Raster (Draufsicht); je Eimer Dreiecke nach höchstem Punkt absteigend -> frühes Abbrechen
    const B = this.B = Math.max(0.5, R);
    this.bx0 = xmin - B; this.by0 = ymin - B;
    this.nbx = Math.max(1, Math.ceil((xmax - xmin) / B) + 3); this.nby = Math.max(1, Math.ceil((ymax - ymin) / B) + 3);
    const nb = this.nbx * this.nby, cnt = new Uint32Array(nb + 1);
    const cells = (t, fn) => {
      const o = t * 4;
      const i0 = Math.floor((this.box[o] - this.bx0) / B), i1 = Math.floor((this.box[o + 2] - this.bx0) / B);
      const j0 = Math.floor((this.box[o + 1] - this.by0) / B), j1 = Math.floor((this.box[o + 3] - this.by0) / B);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * this.nbx + i);
    };
    for (let t = 0; t < nt; t++) cells(t, (q) => cnt[q + 1]++);
    for (let q = 0; q < nb; q++) cnt[q + 1] += cnt[q];
    const idx = new Uint32Array(cnt[nb]), fill = cnt.slice(0, nb);
    for (let t = 0; t < nt; t++) cells(t, (q) => { idx[fill[q]++] = t; });
    for (let q = 0; q < nb; q++) {
      const s = idx.subarray(cnt[q], cnt[q + 1]);
      if (s.length > 1) { const a = Array.from(s).sort((u, v) => this.zmax[v] - this.zmax[u]); s.set(a); }
    }
    this.start = cnt; this.idx = idx;
    this.mark = new Uint32Array(nt); this.stamp = 0;
  }
  // Punkt im Dreieck (Draufsicht)?
  inside(t, x, y) {
    const T = this.T, o = t * 9;
    const ax = T[o], ay = T[o + 1], bx = T[o + 3], by = T[o + 4], cx = T[o + 6], cy = T[o + 7];
    const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(d) < 1e-18) return false;
    const l1 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d, l2 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d;
    return l1 >= -1e-12 && l2 >= -1e-12 && 1 - l1 - l2 >= -1e-12;
  }
  // höchste Werkzeugspitze über Dreieck t (NEG: Dreieck nicht unter dem Werkzeug)
  tri(t, x, y, best) {
    const R = this.R, R2 = R * R, b = this.box, o4 = t * 4;
    const dx = Math.max(0, b[o4] - x, x - b[o4 + 2]), dy = Math.max(0, b[o4 + 1] - y, y - b[o4 + 3]);
    if (dx * dx + dy * dy > R2) return NEG;
    const p = this.p, pl = this.pl, T = this.T, o = t * 9;
    let m = NEG;
    if (pl[o4 + 3]) {
      const a = pl[o4], bb = pl[o4 + 1], c = pl[o4 + 2], g = Math.hypot(a, bb), zc = a * x + bb * y + c;
      if (g < 1e-12) { if (this.inside(t, x, y)) m = zc; }
      else {
        const ux = a / g, uy = bb / g, d1 = this.ds[t];
        if (this.inside(t, x + ux * d1, y + uy * d1)) m = Math.max(m, zc + g * d1 - p(d1));
        if (d1 < R - 1e-12 && this.inside(t, x + ux * R, y + uy * R)) m = Math.max(m, zc + g * R - p(R));
      }
    }
    for (let e = 0; e < 3; e++) {
      const i = o + 3 * e, j = o + 3 * ((e + 1) % 3);
      const px = T[i], py = T[i + 1], pz = T[i + 2], qx = T[j], qy = T[j + 1], qz = T[j + 2];
      if (Math.max(pz, qz) <= Math.max(m, best)) continue;
      const ex = qx - px, ey = qy - py, fx = px - x, fy = py - y;
      const A = ex * ex + ey * ey;
      if (A < 1e-18) {   // senkrechte Kante
        const d = Math.hypot(fx, fy);
        if (d <= R) m = Math.max(m, Math.max(pz, qz) - p(d));
        continue;
      }
      const Bq = 2 * (ex * fx + ey * fy), Cq = fx * fx + fy * fy - R2, disc = Bq * Bq - 4 * A * Cq;
      if (disc < 0) continue;
      const sq = Math.sqrt(disc);
      const t0 = Math.max(0, (-Bq - sq) / (2 * A)), t1 = Math.min(1, (-Bq + sq) / (2 * A));
      if (t0 > t1) continue;
      const ez = qz - pz;
      if (this.flat) { m = Math.max(m, pz + ez * (ez > 0 ? t1 : t0)); continue; }
      { // Schranke: höchster Kantenpunkt minus Profil am kleinsten Abstand der Kante
        let tc = -(ex * fx + ey * fy) / A; tc = tc < t0 ? t0 : tc > t1 ? t1 : tc;
        if (Math.max(pz + ez * t0, pz + ez * t1) - p(Math.hypot(fx + ex * tc, fy + ey * tc)) <= Math.max(m, best)) continue;
      }
      const f = (s) => pz + ez * s - p(Math.hypot(fx + ex * s, fy + ey * s));
      let lo = t0, hi = t1;
      for (let k = 0; k < 32 && hi - lo > 1e-9; k++) { const m1 = hi - GR * (hi - lo), m2 = lo + GR * (hi - lo); if (f(m1) < f(m2)) lo = m1; else hi = m2; }
      m = Math.max(m, f((lo + hi) / 2), f(t0), f(t1));
    }
    return m;
  }
  // Werkzeugspitze an (x, y) auf das Modell absenken; bricht ab, sobald limit überschritten ist
  drop(x, y, limit = Infinity) {
    const R = this.R, B = this.B;
    let best = NEG;
    const st = ++this.stamp;
    if (st > 4e9) { this.mark.fill(0); this.stamp = 1; }
    const i0 = Math.max(0, Math.floor((x - R - this.bx0) / B)), i1 = Math.min(this.nbx - 1, Math.floor((x + R - this.bx0) / B));
    const j0 = Math.max(0, Math.floor((y - R - this.by0) / B)), j1 = Math.min(this.nby - 1, Math.floor((y + R - this.by0) / B));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const q = j * this.nbx + i;
      for (let s = this.start[q], e = this.start[q + 1]; s < e; s++) {
        const t = this.idx[s];
        if (this.zmax[t] <= best) break;
        if (this.mark[t] === this.stamp) continue;
        this.mark[t] = this.stamp;
        const v = this.tri(t, x, y, best);
        if (v > best) { best = v; if (best > limit) return best; }
      }
    }
    return best;
  }
  // stößt das Werkzeug mit der Spitze auf Höhe z irgendwo ans Modell? Nur Dreiecke, die über z reichen können
  // (oberste Ecke minus Werkzeugprofil am kleinsten Abstand), werden genau gerechnet.
  hits(x, y, z) {
    const R = this.R, B = this.B, thr = z + 2e-4, p = this.p, b = this.box;
    const st = ++this.stamp;
    if (st > 4e9) { this.mark.fill(0); this.stamp = 1; }
    const i0 = Math.max(0, Math.floor((x - R - this.bx0) / B)), i1 = Math.min(this.nbx - 1, Math.floor((x + R - this.bx0) / B));
    const j0 = Math.max(0, Math.floor((y - R - this.by0) / B)), j1 = Math.min(this.nby - 1, Math.floor((y + R - this.by0) / B));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const q = j * this.nbx + i;
      for (let s = this.start[q], e = this.start[q + 1]; s < e; s++) {
        const t = this.idx[s];
        if (this.zmax[t] <= thr) break;
        if (this.mark[t] === this.stamp) continue;
        this.mark[t] = this.stamp;
        const o4 = t * 4, dx = Math.max(0, b[o4] - x, x - b[o4 + 2]), dy = Math.max(0, b[o4 + 1] - y, y - b[o4 + 3]), d = Math.hypot(dx, dy);
        if (d > R || (!this.flat && this.zmax[t] - p(d) <= thr)) continue;
        if (this.tri(t, x, y, thr) > thr) return true;
      }
    }
    return false;
  }
}

// Ebene Flächen (waagerechte Dreiecke, von oben sichtbar) mit ihrer exakten Höhe
export function exactFlats(pos, Hc, g, minArea) {
  const bins = new Map();
  for (let o = 0; o + 8 < pos.length; o += 9) {
    const az = pos[o + 2], bz = pos[o + 5], cz = pos[o + 8];
    if (Math.abs(az - bz) > 1e-5 || Math.abs(az - cz) > 1e-5) continue;
    const area = Math.abs((pos[o + 3] - pos[o]) * (pos[o + 7] - pos[o + 1]) - (pos[o + 6] - pos[o]) * (pos[o + 4] - pos[o + 1])) / 2;
    if (area < 1e-9) continue;
    const z = (az + bz + cz) / 3;
    // von oben sichtbar: Raster am Schwerpunkt zeigt diese Höhe
    const i = Math.floor(((pos[o] + pos[o + 3] + pos[o + 6]) / 3 - g.x0) / g.h), j = Math.floor(((pos[o + 1] + pos[o + 4] + pos[o + 7]) / 3 - g.y0) / g.h);
    if (i < 0 || j < 0 || i >= g.nx || j >= g.ny || Math.abs(Hc[j * g.nx + i] - z) > 0.01) continue;
    const key = Math.round(z * 1000);
    const b = bins.get(key) || { z: 0, w: 0 };
    b.z += z * area; b.w += area;
    bins.set(key, b);
  }
  const out = [];
  for (const b of bins.values()) if (b.w >= minArea) out.push(b.z / b.w);
  out.sort((a, b) => b - a);
  const merged = [];
  for (const z of out) if (!merged.length || merged[merged.length - 1] - z > 0.002) merged.push(z);
  return merged;
}

// ---------------------------------------------------------------------------
// Schlichtgang. Arbeitet auf dem Rohteil S (wird nachgeführt) und hängt die Bahnen an pb an.
// env: { ctx, op, prof, hts, S, pb, mv, sim, simPos, cmask, CLc, R, cb, warnings }
// Werkzeug (Aufmaß seitlich frad, unten fax) gegen das Netz, Schaft mitgeprüft; je ctx zwischengespeichert
export function finishHits(ctx, prof, frad, fax) {
  const key = [prof.R, prof.isFlat, prof.p(prof.R * 0.5), prof.p(prof.R * 0.9), frad, ctx.meshPos.length].join('|');
  if (!ctx.mq || ctx.mqKey !== key) { ctx.mq = new MeshQuery(ctx.meshPos, profOffset(prof, frad)); ctx.mqKey = key; }
  // Schaft breiter als die Schneide: als zweiter Flachzylinder ab Schneidenlänge prüfen
  if (prof.hasShank && (!ctx.mqS || ctx.mqSKey !== key)) { ctx.mqS = new MeshQuery(ctx.meshPos, flatProf(prof.Rmax + frad)); ctx.mqSKey = key; }
  const mq = ctx.mq, mqS = prof.hasShank ? ctx.mqS : null;
  return { mq, mqS, hits: (x, y, z) => mq.hits(x, y, z - fax) || (mqS !== null && mqS.hits(x, y, z - fax + prof.flute)) };
}

// Schlichten, Phase 1: Bahnen der Ebenen a … b−1 (nur Geometrie, Rohteil wird nur gelesen). Die Ebenen hängen nicht
// voneinander ab – sie laufen im Rechner-Pool auf mehreren Kernen; ohne Pool der Reihe nach (gleiches Ergebnis).
export function finishGeo(G, a, b) {
  const g = G.grid instanceof Grid ? G.grid : Grid.from(G.grid), h = g.h, n = g.n;
  const { Hc, S, CLc, cmask, op, frad, fax, tol, maxTh, so, walls, floors, list } = G;
  // aufgefüllte Bohrungen („Bohrungen ignorieren“): dort ist kein offener Rand – die Ringe kommen nur von außen
  const hole = G.hole || null;
  const prof = G.prof || toolProfile(G.tool), R = prof.R;
  const hits = G.hits || finishHits(G.mctx, prof, frad, fax).hits;
  const side = sideRule(op.boundary, G.stockZmax);
  const cellAt = (x, y) => { const i = Math.floor((x - g.x0) / h), j = Math.floor((y - g.y0) / h); return (i < 0 || j < 0 || i >= g.nx || j >= g.ny) ? -1 : j * g.nx + i; };
  // Bahnpunkte nahe der Grenze eines gezeichneten Bereichs (z. B. Ausschlusskreis) genau auf diese Grenze (eine Zelle
  // innen) legen – aus dem Raster gewonnen wackeln sie um eine halbe Zelle und haben kleine Stufen
  const marg = centerMargin(op.boundary, R, h);
  const snapReg = (w) => {
    if (!marg) return;
    const tg = 0.5 * h, band = 2.5 * h, e = 0.01;
    for (let i = 0; i < w.length; i += 2) {
      let x = w[i], y = w[i + 1], m = marg(x, y);
      if (!(Math.abs(m - tg) < band)) continue;
      for (let it = 0; it < 5 && Math.abs(m - tg) > 1e-4; it++) {
        const gx = (marg(x + e, y) - marg(x - e, y)) / (2 * e), gy = (marg(x, y + e) - marg(x, y - e)) / (2 * e), g2 = gx * gx + gy * gy;
        if (g2 < 0.25) break;
        x -= (m - tg) * gx / g2; y -= (m - tg) * gy / g2; m = marg(x, y);
      }
      if (Math.abs(m - tg) < 1e-3) { w[i] = x; w[i + 1] = y; }
    }
  };
  // Abstandsfeld/Seitenfilter je Höhe: erlaubte Mitten nach Bereich und innen/außen
  function allowMask(z) {
    const A = new Uint8Array(n);
    for (let k = 0; k < n; k++) A[k] = CLc[k] <= z + 1e-4 && (!cmask || cmask[k]) ? 1 : 0;
    // außen/innen am Modell entscheiden, nicht auf der Fräserhöhe: Bei negativem Bodenaufmaß liegt z unter dem Boden –
    // dort wäre der Boden selbst eine Mauer, alles dahinter gälte als „innen“ (Flansch neben einem Zylinder blieb so
    // bei „nur außen“ ganz ungeschlichtet)
    if (!side.all) filterRule(A, Hc, g, fax < 0 ? z - fax : z, side, CLc, R);
    return A;
  }
  const allowedAt = (A, x, y) => { const k = cellAt(x, y); return k >= 0 && !!A[k]; };

  // --- exakte Wandlage: Punkt entlang der Normalen (zur freien Seite) bis zur Berührung schieben
  const eps = tol / 8;
  function project(px, py, nx, ny, z) {
    let a = 1.5 * h;
    let hitIn = false, freeOut = false;
    for (let k = 0; k < 4; k++) {
      hitIn = hits(px - nx * a, py - ny * a, z); freeOut = !hits(px + nx * a, py + ny * a, z);
      if (hitIn && freeOut) break;
      a *= 2;
    }
    if (!(hitIn && freeOut)) {
      // keine Wand in der Nähe (z. B. flache Stelle): Punkt nur behalten, wenn er frei ist
      if (!hits(px, py, z)) {
        // Innenecke (Fräser berührt zwei Wände, z. B. Arm und Gabelzinke): zu beiden Seiten der Normalen Modell. Der
        // Rasterpunkt liegt dort etwas vor der Ecke – bis zur Berührung hineinschieben. Sonst galt er nicht als „an
        // einer senkrechten Wand“, fiel weg und mit ihm beide angrenzenden geraden Wandstücke (blieben ungeschlichtet)
        const a0 = 1.5 * h;
        if (hits(px - nx * a0, py - ny * a0, z)) {
          let lo = 0, hi = a0;
          while (hi - lo > eps) { const m = (lo + hi) / 2; if (hits(px - nx * m, py - ny * m, z)) hi = m; else lo = m; }
          return [px - nx * lo, py - ny * lo];
        }
        return [px, py];
      }
      for (let s = 1; s <= 16; s++) if (!hits(px + nx * h * s * 0.5, py + ny * h * s * 0.5, z)) return [px + nx * h * s * 0.5, py + ny * h * s * 0.5];
      return null;
    }
    let lo = -a, hi = a;
    while (hi - lo > eps) { const m = (lo + hi) / 2; if (hits(px + nx * m, py + ny * m, z)) lo = m; else hi = m; }
    return [px + nx * hi, py + ny * hi];
  }
  // „Nur senkrechte Wände und ebene Böden“: Berührt der Fräser an (x, y) eine senkrechte Wand? Ein Stück (δ) zur Wand
  // hin und um δ · tan 80° höher stößt er an einer senkrechten Wand noch an, an einer Rundung oder Schräge (flacher als
  // 80°) ist dort schon frei – solche Stellen bleiben für den Kugelfräser.
  const steepOnly = !!op.finishSteepOnly, dSteep = Math.max(0.02, 4 * eps), zSteep = dSteep * Math.tan(80 * Math.PI / 180);
  const steepAt = (x, y, nx, ny, z) => hits(x - nx * dSteep, y - ny * dSteep, z + zSteep);
  // Wasserlinie auf Höhe z: grobe Kontur aus dem Raster, dann jeder Punkt exakt, Sehnen bis zur Toleranz verfeinert
  function exactLoops(z, all = false) {
    const F = new Float32Array(n);
    // knapp über z: Auf Bodenhöhe ist der Boden frei (sonst gilt er als Wand, und die Kontur läuft am falschen Rand)
    for (let k = 0; k < n; k++) F[k] = CLc[k] > NEG / 2 ? CLc[k] - z - 1e-3 : -1;
    const loops = isoContours(F, g.nx, g.ny, null, 10 * h);
    const out = [];
    for (const L of loops) {
      const w = new Float64Array(L.pts.length);
      for (let q = 0; q < L.pts.length; q += 2) { w[q] = g.x0 + L.pts[q] * h; w[q + 1] = g.y0 + L.pts[q + 1] * h; }
      let s = simplify(w, 2, 0.3 * h);
      const closed = L.closed && s.length >= 8;
      const m = s.length / 2;
      if (m < 2) continue;
      // Normalen: links der Laufrichtung ist frei (Modell liegt rechts, siehe isoContours)
      const nrm = (i) => {
        const a = closed ? (i - 1 + (m - 1)) % (m - 1) : Math.max(0, i - 1), b = closed ? (i + 1) % (m - 1) : Math.min(m - 1, i + 1);
        const tx = s[2 * b] - s[2 * a], ty = s[2 * b + 1] - s[2 * a + 1], l = Math.hypot(tx, ty) || 1;
        return [-ty / l, tx / l];
      };
      const P = [];
      for (let i = 0; i < m; i++) {
        if (closed && i === m - 1) break;
        const [nx, ny] = nrm(i);
        const q = project(s[2 * i], s[2 * i + 1], nx, ny, z);
        P.push(q && !(steepOnly && !all && !steepAt(q[0], q[1], nx, ny, z)) ? { x: q[0], y: q[1], nx, ny } : null);
      }
      if (closed && P.length) P.push(P[0]);
      // in zusammenhängende Stücke teilen (Punkte ohne Lösung trennen)
      let cur = [];
      const pieces = [];
      for (const p of P) { if (p) cur.push(p); else { if (cur.length > 1) pieces.push(cur); cur = []; } }
      if (cur.length > 1) pieces.push(cur);
      const whole = closed && pieces.length === 1 && P.every(Boolean);
      for (const pc of pieces) {
        const res = [pc[0]];
        for (let i = 1; i < pc.length; i++) { refine(res, pc[i - 1], pc[i], z, 0); res.push(pc[i]); }
        out.push({ pts: res, closed: whole });
      }
    }
    return out;
  }
  function refine(res, a, b, z, depth) {
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    if (depth > 10 || L < Math.max(4 * eps, 0.01)) return;
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    let nx = a.nx + b.nx, ny = a.ny + b.ny; const nl = Math.hypot(nx, ny);
    if (nl < 1e-9) { nx = -(b.y - a.y) / L; ny = (b.x - a.x) / L; } else { nx /= nl; ny /= nl; }
    const q = project(mx, my, nx, ny, z);
    if (!q) return;
    const dev = Math.hypot(q[0] - mx, q[1] - my);
    // lange Sehnen zusätzlich prüfen (schmale Vorsprünge zwischen zwei Punkten)
    // Sehne nie ins Modell (auch nicht zwischen den Prüfpunkten, z. B. an Ecken eines Vielecks) und Abweichung in der Toleranz
    if (dev <= tol / 2) {
      const k = Math.max(4, Math.ceil(L / Math.min(2 * h, 0.1)));
      let ok = true;
      for (let s = 1; s < k && ok; s++) { const t = s / k; if (hits(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, z)) ok = false; }
      if (ok || depth > 10) return;
    }
    const pm = { x: q[0], y: q[1], nx, ny };
    refine(res, a, pm, z, depth + 1);
    res.push(pm);
    refine(res, pm, b, z, depth + 1);
  }

  // Punkt (Bodenbahn) exakt vom Modell weg schieben; null, wenn das nicht gelingt
  function pushFree(x, y, z) {
    for (let it = 0; it < 24 && hits(x, y, z); it++) {
      const gx = sampleBilinear(CLc, g, x + h, y) - sampleBilinear(CLc, g, x - h, y), gy = sampleBilinear(CLc, g, x, y + h) - sampleBilinear(CLc, g, x, y - h);
      const l = Math.hypot(gx, gy) || 1; x -= gx / l * h * 0.25; y -= gy / l * h * 0.25;
    }
    return hits(x, y, z) ? null : [x, y];
  }
  // Linienzug (x,y,x,y,…) frei vom Modell legen; null trennt Stücke. Lässt sich ein Punkt nicht freischieben, wird das
  // Stück bis knapp davor gekürzt (auf der Strecke zum letzten freien Punkt) – sonst fiele bei einer langen Geraden mit
  // nur zwei Punkten die ganze Strecke weg, wenn ihr Ende an der Wand liegt
  function freeLine(s2, z) {
    const pts = [];
    let prevRaw = null, prevFree = null;
    for (let i = 0; i < s2.length; i += 2) {
      const raw = [s2[i], s2[i + 1]], pq = pushFree(raw[0], raw[1], z);
      if (pq) {
        if (prevRaw && !prevFree) { const e = edgeFree(pq, prevRaw, z); if (e && Math.hypot(e[0] - pq[0], e[1] - pq[1]) > eps) pts.push(e); }
        if (pts.length && pts[pts.length - 1]) chordSafe(pts, pts[pts.length - 1], pq, z, 0);
        pts.push(pq);
      } else {
        const last = pts.length ? pts[pts.length - 1] : null;
        if (last) { const e = edgeFree(last, raw, z); if (e && Math.hypot(e[0] - last[0], e[1] - last[1]) > eps) { chordSafe(pts, last, e, z, 0); pts.push(e); } }
        pts.push(null);
      }
      prevRaw = raw; prevFree = pq;
    }
    return pts;
  }
  // wie freeLine, aber Punkte am Modell nicht seitlich wegschieben, sondern den Zug dort sauber abschneiden (Ringe von
  // außen nach innen, die in eine Wand laufen: sonst Haken und Zacken an der Wand entlang – die Wandrunde kommt danach)
  function trimLine(s2, z) {
    const pts = [];
    let prev = null, pf = false;
    const segFree = (a, b) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.ceil(L / Math.min(h, 0.05))); for (let s = 1; s < k; s++) if (hits(a[0] + (b[0] - a[0]) * s / k, a[1] + (b[1] - a[1]) * s / k, z)) return false; return true; };
    for (let i = 0; i < s2.length; i += 2) {
      const p = [s2[i], s2[i + 1]], fr = !hits(p[0], p[1], z);
      if (!prev) { if (fr) pts.push(p); }
      else if (fr && pf) { if (segFree(prev, p)) pts.push(p); else { const e1 = edgeFree(prev, p, z), e2 = edgeFree(p, prev, z); if (e1) pts.push(e1); pts.push(null); if (e2) pts.push(e2); pts.push(p); } }
      else if (fr) { const e = edgeFree(p, prev, z); if (e) pts.push(e); pts.push(p); }
      else if (pf) { const e = edgeFree(prev, p, z); if (e) pts.push(e); pts.push(null); }
      prev = p; pf = fr;
    }
    return pts;
  }
  // weitester freier Punkt auf der Strecke a (frei) → b (nicht frei)
  function edgeFree(a, b, z) {
    let lo = 0, hi = 1, best = null;
    for (let it = 0; it < 12; it++) { const t = (lo + hi) / 2, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t; if (hits(x, y, z)) hi = t; else { lo = t; best = [x, y]; } }
    return best;
  }
  // Sehne a–b darf das Modell nicht schneiden (z. B. Bogen um eine Kuppel): sonst Zwischenpunkte einfügen
  function chordSafe(out, a, b, z, depth) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(2, Math.ceil(L / Math.min(2 * h, 0.25)));
    let bad = false;
    for (let s = 1; s < k && !bad; s++) { const t = s / k; if (hits(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, z)) bad = true; }
    if (!bad || depth > 10 || L < 2 * eps) return;
    const m = pushFree((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, z);
    if (!m) return;
    chordSafe(out, a, m, z, depth + 1); out.push(m); chordSafe(out, m, b, z, depth + 1);
  }

  const tasks = [];
  for (let li = a; li < b; li++) {
    const { z, floor } = list[li];
    const A = allowMask(z);
    // Boden: konturparallele Ringe von außen nach innen, je zusammenhängender Fläche eine Aufgabe
    if (floor && floors) {
      const F = new Uint8Array(n); let cf = 0;
      // aufgefüllte Bohrung zählt wie Boden: Die Ringe laufen darüber hinweg (über der Luft fallen sie später weg)
      for (let k = 0; k < n; k++) if (Math.abs(Hc[k] + fax - z) < 0.002 && ((S[k] > z + 0.003 && S[k] <= z + maxTh) || (hole && hole[k]))) { F[k] = 1; cf++; }
      if (cf * h * h > 0.5) {
        const dF = edt(F, g.nx, g.ny), nearL = (R / h + 0.5) ** 2;
        const notA = new Uint8Array(n), notN = new Uint8Array(n);
        for (let k = 0; k < n; k++) { notA[k] = A[k] ? 0 : 1; notN[k] = (A[k] && dF[k] <= nearL) ? 0 : 1; }
        const dW = edt(notA, g.nx, g.ny), dO = edt(notN, g.nx, g.ny);
        // erster Bodenring knapp neben dem Wandaufmaß: Der Boden ist dann bis an die Wand frei, der Wandgang kommt
        // mit dem Anfahrbogen aus geräumtem Bereich und nimmt Wandaufmaß und den schmalen Bodenstreifen mit
        const shift = walls ? (Math.max(0, +op.stockRadial || 0) + 0.1) / h : 0;
        const D = new Float32Array(n); let dmax = 0;
        for (let k = 0; k < n; k++) { if (notN[k]) continue; const v = Math.min(Math.sqrt(dW[k]) - shift + 1, Math.sqrt(dO[k])); D[k] = v; if (v > dmax && v < 1e8) dmax = v; }
        // Flächen-Nummer je Zelle (zusammenhängende Bodenbereiche)
        const comp = new Int32Array(n).fill(-1); let nc = 0;
        for (let k0 = 0; k0 < n; k0++) {
          if (notN[k0] || comp[k0] >= 0) continue;
          const st = [k0]; comp[k0] = nc;
          while (st.length) {
            const k = st.pop(), i = k % g.nx;
            for (const q of [i > 0 ? k - 1 : -1, i < g.nx - 1 ? k + 1 : -1, k - g.nx, k + g.nx]) if (q >= 0 && q < n && !notN[q] && comp[q] < 0) { comp[q] = nc; st.push(q); }
          }
          nc++;
        }
        // Flächen mit offener Seite (Rand, an dem der Boden ins Freie endet – Flansch, Deckfläche): von außen nach innen,
        // Ring für Ring um den Bahnabstand weiter hinein, der Ring an der Wand zum Schluss. Sonst (geschlossene Tasche):
        // konturparallel von Wand und Rand zur Mitte wie bisher.
        // Stufen reg im Abstandsfeld Df (Zelle → Band idx, −1 = nicht dabei). Wo danach Zellen weiter als die ebene
        // Unterseite des Fräsers (Torus: R − Eckenradius) von jedem Ring entfernt liegen (Grat einer schmalen Stelle, Mitte
        // einer Fläche), je solcher Stelle ein Zusatzring knapp unter ihrer Kuppe – sonst bleibt dort ein Streifen stehen
        const fr = Math.max(0.2 * R, prof.desc?.kind === 2 ? Math.min(0.8 * R, prof.desc.a) : 0.8 * R) / h;
        const peakLevels = (D, idx, reg, dmin) => {
          const lev = reg.map(d => ({ d, own: null }));
          if (!reg.length) return lev;
          const ring = new Uint8Array(n);
          for (let k = 0; k < n; k++) {
            const ik = idx(k); if (ik < 0) continue; const i = k % g.nx;
            for (const q of [i > 0 ? k - 1 : -1, i < g.nx - 1 ? k + 1 : -1, k - g.nx, k + g.nx]) if (q < 0 || q >= n || idx(q) !== ik) { ring[k] = 1; break; }
          }
          const dR = edt(ring, g.nx, g.ny), lim = fr * fr, U = new Int32Array(n), stk = [], peaks = [0];
          for (let k0 = 0; k0 < n; k0++) {
            if (U[k0] || idx(k0) < 0 || !(dR[k0] > lim)) continue;
            const id = peaks.length; let m = 0; U[k0] = id; stk.push(k0);
            while (stk.length) {
              const k = stk.pop(), i = k % g.nx; if (D[k] > m) m = D[k];
              for (const q of [i > 0 ? k - 1 : -1, i < g.nx - 1 ? k + 1 : -1, k - g.nx, k + g.nx]) if (q >= 0 && q < n && !U[q] && idx(q) >= 0 && dR[q] > lim) { U[q] = id; stk.push(q); }
            }
            peaks.push(m);
          }
          const byE = new Map();   // Zusatzring eine halbe Flachbreite unter der Kuppe: Überdeckung mit dem Ring daneben
          for (let c = 1; c < peaks.length; c++) { const e = Math.round(Math.max(dmin, peaks[c] - 0.5 * fr) * 4) / 4; if (!byE.has(e)) byE.set(e, new Set()); byE.get(e).add(c); }
          for (const [e, ids] of byE) lev.push({ d: e, own: ids });
          // Nummern um die halbe Flachbreite ausdehnen: der Zusatzring liegt neben der nicht erfassten Stelle
          const rD = Math.ceil(0.5 * fr) + 2, dist = new Int16Array(n).fill(-1), qu = [];
          for (let k = 0; k < n; k++) if (U[k]) { dist[k] = 0; qu.push(k); }
          for (let qi = 0; qi < qu.length; qi++) {
            const k = qu[qi], i = k % g.nx; if (dist[k] >= rD) continue;
            for (const q of [i > 0 ? k - 1 : -1, i < g.nx - 1 ? k + 1 : -1, k - g.nx, k + g.nx]) if (q >= 0 && q < n && dist[q] < 0) { dist[q] = dist[k] + 1; U[q] = U[k]; qu.push(q); }
          }
          lev.U = U;
          return lev;
        };
        // Zusatzring nur dort, wo er eine nicht erfasste Stelle berührt
        const ownHit = (lv, L, U) => {
          const ids = lv.own; if (!ids) return true;
          for (let t = 0; t < L.pts.length; t += 2) { const gi = Math.floor(L.pts[t]), gj = Math.floor(L.pts[t + 1]); for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const ii = gi + di, jj = gj + dj; if (ii >= 0 && jj >= 0 && ii < g.nx && jj < g.ny && ids.has(U[jj * g.nx + ii])) return true; } }
          return false;
        };
        const byComp = new Map();
        const openM = new Uint8Array(n), openC = new Uint8Array(nc);
        for (let k = 0; k < n; k++) if (A[k] && notN[k]) openM[k] = 1;
        for (let k = 0; k < n; k++) {
          if (comp[k] < 0 || openC[comp[k]]) continue;
          const i = k % g.nx;
          if ((i > 0 && openM[k - 1]) || (i < g.nx - 1 && openM[k + 1]) || (k >= g.nx && openM[k - g.nx]) || (k + g.nx < n && openM[k + g.nx])) openC[comp[k]] = 1;
        }
        // Ring aus Rasterpunkten (Weltkoordinaten) in Stücke je erlaubter Zelle der passenden Flächen teilen, exakt an das
        // Modell legen und eintragen
        const addRing = (q, w, closed, keep, trim = false) => {
          snapReg(w);
          const pieces = []; let cur = [];
          // Zelle des Punkts oder eine Nachbarzelle (die Linie liegt zwischen Zellmitten, an der Wand oft knapp daneben)
          const ok = (c) => c >= 0 && (keep(c) || (c % g.nx > 0 && keep(c - 1)) || (c % g.nx < g.nx - 1 && keep(c + 1)) || (c >= g.nx && keep(c - g.nx)) || (c + g.nx < n && keep(c + g.nx)));
          for (let i = 0; i < w.length; i += 2) { const c = cellAt(w[i], w[i + 1]); if (ok(c)) cur.push(w[i], w[i + 1]); else { if (cur.length > 2) pieces.push(cur); cur = []; } }
          if (cur.length > 2) pieces.push(cur);
          const whole = pieces.length === 1 && pieces[0].length === w.length;
          // Fläche des Stücks: erste Zelle, die zur Fläche gehört (der Punkt selbst kann knapp in der Wandzelle liegen)
          const compOf = (pc) => { for (let i = 0; i < pc.length; i += 2) { const c = cellAt(pc[i], pc[i + 1]); if (c < 0) continue; for (const q of [c, c - 1, c + 1, c - g.nx, c + g.nx]) if (q >= 0 && q < n && keep(q)) return comp[q]; } return -1; };
          for (const pc of pieces) {
            const c0 = compOf(pc);
            const s2 = simplify(Float64Array.from(pc), 2, tol);
            const pts = trim ? trimLine(s2, z) : freeLine(s2, z);
            const rings = byComp.get(c0) || []; byComp.set(c0, rings);
            let cr = [];
            for (const pp of pts) { if (pp) cr.push(pp); else { if (cr.length > 1) rings.push({ k: q, pts: cr, closed: false }); cr = []; } }
            if (cr.length > 1) rings.push({ k: q, pts: cr, closed: closed && whole && cr.length === pts.length });
          }
        };
        const toW = (L) => { const w = []; for (let i = 0; i < L.pts.length; i += 2) w.push(g.x0 + L.pts[i] * h, g.y0 + L.pts[i + 1] * h); return w; };
        if (openC.some(Boolean)) {
          // Abstand von der offenen Seite; erster Ring greift um den Bahnabstand in die Fläche (Mitte R + ½ Zelle vor
          // dem freien Bereich = Fräser berührt den Rand gerade)
          const dOp = edt(openM, g.nx, g.ny), E = new Float32Array(n); let emax = 0;
          for (let k = 0; k < n; k++) { E[k] = Math.sqrt(dOp[k]); if (comp[k] >= 0 && openC[comp[k]] && E[k] > emax && E[k] < 1e8) emax = E[k]; }
          const keepO = (c) => !notN[c] && comp[c] >= 0 && !!openC[comp[c]];
          const d0 = Math.max(1, (so + 0.5 * h) / h), st = so / h, regO = []; for (let d = d0; d <= emax + 1e-6; d += st) regO.push(d);
          // Grat zwischen zwei Ringen (schmale Stelle) bekommt wie sonst einen Zusatzring knapp unter der Kuppe
          const levO = peakLevels(E, (k) => (!keepO(k) || E[k] < d0 ? -1 : Math.min(regO.length - 1, Math.floor((E[k] - d0) / st + 1e-9))), regO, d0);
          levO.sort((a, b) => a.d - b.d);
          const lvU = levO.map(l => l.d);
          if (lvU.length) { const po = isoContoursMulti(E, g.nx, g.ny, lvU); po.forEach((loops, q) => { for (const L of loops) if (ownHit(levO[q], L, levO.U)) addRing(q, toW(L), L.closed, keepO, !walls); }); }
          // zum Schluss der Ring an der Wand (nur entlang der Wände, nicht am offenen Rand)
          // Wände aus: exakt am Modell (Abstand Boden zur Wand), nicht aus dem Raster – sonst Treppenstufen an runden Wänden
          if (!walls) {
            for (const L of exactLoops(z, true)) { const w = []; for (const p of L.pts) w.push(p.x, p.y); addRing(lvU.length, w, L.closed, keepO); }
          } else {
            const Wd = new Float32Array(n);
            for (let k = 0; k < n; k++) Wd[k] = keepO(k) ? Math.sqrt(dW[k]) - shift + 1 : openM[k] ? 1e4 : 0;
            const pw = isoContoursMulti(Wd, g.nx, g.ny, [1]);
            for (const L of pw[0] || []) addRing(lvU.length, toW(L), L.closed, keepO);
          }
          // Abdeckung prüfen: Boden, der weiter als ein Fräserradius von jeder Bahn liegt (z. B. ein Ring fiel fast ganz in
          // einen ausgeschlossenen Bereich, oder die Fläche ist schmaler als der Bahnabstand) – dort ein Ring knapp unter
          // der höchsten Stelle dieses Rests, bis zu dreimal
          for (let it = 0; it < 3; it++) {
            const cov = new Uint8Array(n);
            for (const [c, rings] of byComp) if (c >= 0 && openC[c]) for (const r of rings) for (let i = 0; i < r.pts.length; i++) {
              const p = r.pts[i], q = i ? r.pts[i - 1] : p, m = Math.max(1, Math.ceil(Math.hypot(p[0] - q[0], p[1] - q[1]) / h));
              for (let s3 = 0; s3 <= m; s3++) { const cc = cellAt(q[0] + (p[0] - q[0]) * s3 / m, q[1] + (p[1] - q[1]) * s3 / m); if (cc >= 0) cov[cc] = 1; }
            }
            const dC = edt(cov, g.nx, g.ny), lim = (R / h + 1) ** 2, rR = (R / h - 1) ** 2, unc = new Uint8Array(n), kp = new Uint8Array(n);
            for (let k = 0; k < n; k++) if (keepO(k)) kp[k] = 1;
            const dK = edt(kp, g.nx, g.ny);
            // offener Boden, den eine Bahn im erlaubten Bereich noch erreicht (auch Boden im gesperrten Bereich, an den der
            // Fräser mit der Kante kommt)
            for (let k = 0; k < n; k++) if (F[k] && dC[k] > lim && dK[k] <= rR) unc[k] = 1;
            // je offene Stelle (zusammenhängend) ein eigener Ring: so tief wie möglich, aber ihre Stelle mit dem kleinsten
            // Abstand vom Rand noch erreichend
            const lab = new Int32Array(n).fill(-1), cl = [];
            for (let k0 = 0; k0 < n; k0++) {
              if (!unc[k0] || lab[k0] >= 0) continue;
              const id = cl.length, st = [k0], cells = []; lab[k0] = id;
              while (st.length) { const k = st.pop(), i = k % g.nx; cells.push(k); for (const q of [i > 0 ? k - 1 : -1, i < g.nx - 1 ? k + 1 : -1, k - g.nx, k + g.nx]) if (q >= 0 && q < n && unc[q] && lab[q] < 0) { lab[q] = id; st.push(q); } }
              cl.push(cells);
            }
            let added = 0;
            // zuerst die Runde an der Grenze des erlaubten Bereichs (Ausschluss, Seitenregel, Wand), nur wo sie offenen
            // Boden erreicht – ein Ring gleichen Randabstands passt dort oft nicht (Absatz in der Mitte schmaler als an
            // den Seiten)
            if (it === 0) {
              const nk = new Uint8Array(n); for (let k = 0; k < n; k++) nk[k] = kp[k] ? 0 : 1;
              const dN = edt(nk, g.nx, g.ny), Kd = new Float32Array(n), uAll = edt(unc, g.nx, g.ny);
              for (let k = 0; k < n; k++) Kd[k] = kp[k] ? Math.sqrt(dN[k]) : openM[k] ? 1e4 : 0;
              for (const L of isoContoursMulti(Kd, g.nx, g.ny, [1.5])[0] || []) {
                // nur die Stücke, die offenen Boden erreichen
                const w = toW(L), keepU = (c) => keepO(c) && uAll[c] <= lim;
                let any = false; for (let t = 0; t < w.length && !any; t += 2) { const c = cellAt(w[t], w[t + 1]); if (c >= 0 && keepU(c)) any = true; }
                if (any) { addRing(lvU.length + 1, w, L.closed, keepU, !walls); added++; }
              }
              if (added) continue;
            }
            for (const cells of cl.filter(c => c.length * h * h >= 0.5).sort((a, b) => b.length - a.length).slice(0, 12)) {
              const um = new Uint8Array(n); let eMinU = Infinity;
              for (const k of cells) { um[k] = 1; if (E[k] < eMinU) eMinU = E[k]; }
              if (!(eMinU < 1e8)) continue;
              const dU = edt(um, g.nx, g.ny);
              let eMaxK = 0; for (let k = 0; k < n; k++) if (kp[k] && dU[k] <= rR && E[k] < 1e8 && E[k] > eMaxK) eMaxK = E[k];
              const lvl = Math.max(1, Math.min(eMaxK - 1, eMinU + R / h - 1)), kq = lvU.length + 1 + it;
              // Schmaler Steg (schmaler als der Fräser, z. B. Gabelspitze): Knapp unter der Kuppe zerfällt die Linie in
              // lauter Krümel (je eine Zelle, später als zu kurz verworfen) und die Stelle bleibt stehen. Dann Zelle für
              // Zelle tiefer, bis richtige Ringe (keine Krümel) die ganze Stelle mit dem Fräser überdecken
              const crumb = 2 * Math.min(0.5, so) / h, rr = (R / h - 0.5) ** 2, nT = Math.ceil(R / h);
              const ringsAt = (lv) => {
                const all = [];
                for (const L of isoContoursMulti(E, g.nx, g.ny, [lv])[0] || []) {
                  let touch = false, len = 0;
                  for (let t = 0; t < L.pts.length && !touch; t += 2) { const q = Math.floor(L.pts[t + 1]) * g.nx + Math.floor(L.pts[t]); if (q >= 0 && q < n && dU[q] <= lim) touch = true; }
                  if (!touch) continue;
                  for (let t = 2; t < L.pts.length; t += 2) len += Math.hypot(L.pts[t] - L.pts[t - 2], L.pts[t + 1] - L.pts[t - 1]);
                  all.push({ L, len });
                }
                return all;
              };
              // Zellen der Stelle, die ein Ring (keine Krümel) mit dem Fräser erreicht; je Ring, ob er etwas davon erreicht
              const coverOf = (rs) => {
                let c = 0; const use = new Set();
                for (const k of cells) {
                  const cx = k % g.nx + 0.5, cy = Math.floor(k / g.nx) + 0.5;
                  for (const r of rs) {
                    if (r.len < crumb) continue;
                    const P = r.L.pts; let hit = false;
                    for (let t = 0; t < P.length; t += 2) if ((P[t] - cx) ** 2 + (P[t + 1] - cy) ** 2 <= rr) { hit = true; break; }
                    if (hit) { c++; use.add(r); break; }
                  }
                }
                return { c, use };
              };
              const first = ringsAt(lvl), c0 = first.length ? coverOf(first).c : cells.length;
              let pick = null;
              if (c0 < cells.length) {
                let best = c0;
                for (let tr = 1; tr <= nT && lvl - tr >= 1; tr++) {
                  const rs = ringsAt(lvl - tr), cv = coverOf(rs);
                  if (cv.c > best) { best = cv.c; pick = [...cv.use]; }
                  if (cv.c === cells.length) break;
                }
              }
              if (pick) for (const r of pick) { addRing(kq, toW(r.L), r.L.closed, keepO, !walls); added++; }
              else for (const r of first) { addRing(kq, toW(r.L), r.L.closed, keepO, !walls); added++; }
            }
            if (!added) break;
          }
        }
        // Ringe alle Bahnabstand. Wo danach Zellen weiter als die ebene Unterseite des Fräsers (Torus: R − Eckenradius) von
        // jedem Ring entfernt liegen (Grat einer schmalen Stelle, Mitte einer Fläche), je solcher Stelle ein Zusatzring
        // knapp unter ihrer Kuppe – sonst bleibt dort ein Streifen Aufmaß stehen
        const reg = []; for (let d = 1; d <= dmax + 1e-6; d += so / h) reg.push(d);
        const st2 = so / h;
        const lev = peakLevels(D, (k) => (notN[k] || !(D[k] < 1e8) || D[k] < 1 ? -1 : Math.min(reg.length - 1, Math.floor((D[k] - 1) / st2 + 1e-9))), reg, 1);
        lev.sort((a, b) => a.d - b.d);
        const per = lev.length ? isoContoursMulti(D, g.nx, g.ny, lev.map(l => l.d)) : [];
        for (let q = 0; q < per.length; q++) for (const L of per[q]) {
          const w = []; for (let i = 0; i < L.pts.length; i += 2) w.push(g.x0 + L.pts[i] * h, g.y0 + L.pts[i + 1] * h);
          const c0 = comp[cellAt(w[0], w[1])] ?? -1;
          if (c0 >= 0 && openC[c0]) continue;   // Fläche mit offener Seite: oben schon von außen nach innen
          if (lev[q].own) {   // Zusatzring nur dort, wo er eine nicht erfasste Stelle berührt
            const ids = lev[q].own, U = lev.U; let hit = false;
            for (let t = 0; t < L.pts.length && !hit; t += 2) { const gi = Math.floor(L.pts[t]), gj = Math.floor(L.pts[t + 1]); for (let dj = -1; dj <= 1 && !hit; dj++) for (let di = -1; di <= 1 && !hit; di++) { const ii = gi + di, jj = gj + dj; if (ii >= 0 && jj >= 0 && ii < g.nx && jj < g.ny && ids.has(U[jj * g.nx + ii])) hit = true; } }
            if (!hit) continue;
          }
          const s2 = simplify(Float64Array.from(w), 2, tol);
          const pts = freeLine(s2, z);
          const rings = byComp.get(c0) || []; byComp.set(c0, rings);
          let cur = [];
          for (const pp of pts) { if (pp) cur.push(pp); else { if (cur.length > 1) rings.push({ k: q, pts: cur, closed: false }); cur = []; } }
          if (cur.length > 1) rings.push({ k: q, pts: cur, closed: L.closed && cur.length === pts.length });
        }
        for (const rings of byComp.values()) if (rings.length) tasks.push({ kind: 0, z, rank: 2 * li, rings, xy: samplePts(rings.flatMap(r => r.pts)) });
      }
    }
    if (!walls) continue;
    // Wand: exakte Wasserlinie; Abschnitte außerhalb des Bereichs abtrennen
    let nearLen = 0, nearMin = 0;
    for (const L of exactLoops(z)) {
      // lange gerade Stücke fein unterteilen (wie emitWall): Eine Prüfstelle außerhalb – etwa genau in der Innenecke,
      // wo die Rasterzelle schon an der Nachbarwand liegt – verwarf sonst das ganze Stück (test.fwk: 8,3 mm Wandbahn
      // auf Bodenhöhe fehlte, 0,1–0,2 mm Aufmaß blieben 4 mm hoch stehen)
      const P = [L.pts[0]], stp = Math.max(h, R / 2);
      for (let i = 1; i < L.pts.length; i++) {
        const a = L.pts[i - 1], b = L.pts[i], k = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / stp);
        for (let j = 1; j < k; j++) P.push({ x: a.x + (b.x - a.x) * j / k, y: a.y + (b.y - a.y) * j / k, nx: a.nx, ny: a.ny, mid: true });
        P.push(b);
      }
      const m = P.length;
      const segOk = new Uint8Array(m);
      for (let i = 1; i < m; i++) {
        const a = P[i - 1], b = P[i], l = Math.hypot(b.x - a.x, b.y - a.y), k = Math.max(1, Math.ceil(l / Math.max(h, R / 2)));
        let ok = 1;
        // auch eine Zelle senkrecht zum Stück zur freien Seite: Die Normale des Anfangspunkts ist an einer Innenecke die
        // Winkelhalbierende und zeigt schräg zum folgenden Stück – dort lagen die Prüfpunkte noch in der Wandzelle, und
        // das ganze gerade Stück neben der Ecke fiel weg (Gabelzinke, blieb ungeschlichtet)
        const snx = l > 0 ? -(b.y - a.y) / l : a.nx, sny = l > 0 ? (b.x - a.x) / l : a.ny;
        // am Stückende auch die Normale des Endpunkts (in der Innenecke die Winkelhalbierende)
        for (let s3 = 0; s3 <= k && ok; s3++) { const t = s3 / k, x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t; if (!allowedAt(A, x + a.nx * h, y + a.ny * h) && !allowedAt(A, x, y) && !allowedAt(A, x + snx * h, y + sny * h) && !(s3 === k && allowedAt(A, x + b.nx * h, y + b.ny * h))) ok = 0; }
        segOk[i] = ok;
        // knapp im ausgeschlossenen Bereich (bis 1,5 mm): meist widersprechen sich Bereich und Aufmaß – melden
        if (!ok && marg) { const mm = marg((a.x + b.x) / 2, (a.y + b.y) / 2); if (mm < 0 && mm > -1.5) { nearLen += l; nearMin = Math.min(nearMin, mm); } }
      }
      let cur = null; const parts = [];
      for (let i = 1; i < m; i++) { if (segOk[i]) { if (!cur) cur = [P[i - 1]]; cur.push(P[i]); } else if (cur) { parts.push(cur); cur = null; } }
      if (cur) parts.push(cur);
      const whole = L.closed && parts.length === 1 && parts[0].length === m;
      if (L.closed && !whole && parts.length > 1 && segOk[1] && segOk[m - 1]) { const last = parts.pop(); parts[0] = last.concat(parts[0].slice(1)); }
      for (const pp of parts) if (pp.length > 1) tasks.push({ kind: 1, z, rank: 2 * li + 1, P: pp, closed: whole, xy: samplePts(pp.map(q => [q.x, q.y])) });
    }
    if (nearLen > 0) tasks.push({ kind: 2, z, len: nearLen, m: nearMin });
  }

  return tasks;

  function samplePts(pts) {
    const out = []; let px = Infinity, py = Infinity;
    for (const [x, y] of pts) if (Math.hypot(x - px, y - py) >= Math.max(0.5, R * 0.5)) { out.push([x, y]); px = x; py = y; }
    if (pts.length) out.push(pts[pts.length - 1]);
    return out;
  }
}

export async function finishPass(env) {
  const { ctx, op, prof, hts, S, pb, mv, sim, cmask, CLc, cb, warnings } = env;
  const g = ctx.grid, h = g.h, n = g.n, R = prof.R, Hc = ctx.Hc;
  const tol = Math.max(0.001, +op.finishTolerance || 0.01);
  const feed = +op.finishFeed || +op.feed;
  const walls = op.finishWalls !== false, floors = op.finishFloors !== false;
  const axial = Math.max(0, +op.stockAxial || 0);
  const climb = op.climb !== false;
  const rampTan = Math.tan(Math.max(0.5, Math.min(45, +op.rampAngle || 2)) * Math.PI / 180);
  const side = sideRule(op.boundary, ctx.stock.zmax);
  // Aufmaß beim Schlichten: seitlich = Werkzeug um frad dicker (Profil nach außen verschoben), Boden = Spitze fax höher
  const frad = +env.frad || 0, fax = +env.fax || 0;   // negativ: Werkzeug dünner bzw. Spitze tiefer (Maß korrigieren)
  cb.progress?.(0.9, 'Schlichten: Modell vorbereiten …');
  const { mq, mqS, hits } = finishHits(ctx, prof, frad, fax);
  const startN = pb.n;
  let simPos = env.simPos, simIdx = pb.n;
  const flush = () => { if (pb.n > simIdx) { simPos = sim.run(pb.buf.subarray(simIdx * STRIDE, pb.n * STRIDE), simPos || [pb.buf[simIdx * STRIDE + 1], pb.buf[simIdx * STRIDE + 2], hts.safeZ]); simIdx = pb.n; } };
  const cellAt = (x, y) => { const i = Math.floor((x - g.x0) / h), j = Math.floor((y - g.y0) / h); return (i < 0 || j < 0 || i >= g.nx || j >= g.ny) ? -1 : j * g.nx + i; };
  // Gezeichneter Bereich (z. B. Ausschlusskreis): Verbindungen am Boden nur durch erlaubte Fräsermitten – die Ringe
  // halten sich schon daran, Abkürzungen dazwischen bisher nicht (schnitten bis 0,24 mm in einen Ausschlusskreis)
  const regM = centerMargin(op.boundary, R, h);
  const regOk = (x, y) => {
    if (regM) return regM(x, y) >= -0.25 * h;
    if (!cmask) return true;
    const c = cellAt(x, y); if (c < 0) return false;
    const i = c % g.nx;
    return !!(cmask[c] || (i > 0 && cmask[c - 1]) || (i < g.nx - 1 && cmask[c + 1]) || (c >= g.nx && cmask[c - g.nx]) || (c + g.nx < n && cmask[c + g.nx]));
  };
  const segReg = (a, b) => {
    if (!regM && !cmask) return true;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.ceil(L / Math.min(h, 0.05)));
    for (let s = 0; s <= k; s++) if (!regOk(a[0] + (b[0] - a[0]) * s / k, a[1] + (b[1] - a[1]) * s / k)) return false;
    return true;
  };
  // Restmaterial (über dem Modell) unter dem Werkzeug an (x, y) höher als z?
  const matR = R + 0.5 * h;
  // Wandbahn: Material zählt nur, wo der Fräser es wirklich wegnimmt. Bei Rest (vom bearbeiteten Rohteil) standen
  // knapp außerhalb des Fräserkreises Rasterreste an den schon geschlichteten Wänden – jede Wand wurde noch einmal
  // umfahren, ohne etwas abzutragen (Nutzermeldung 02.12.2026: 117 von 147 Schlichtrunden leer)
  const wallMatR = op.restFromPrevious ? Math.max(h, R - 0.5 * h) : matR;
  // Rest: geschlichtet wird nur, wo vor der Operation echter Rest stand (env.restZone aus runFinish). Das Bodenaufmaß der
  // vorigen Operation (dünner als „Rest ignorieren unter“ + Aufmaß) zählt nicht als Material für Boden- und Wandbahnen –
  // sonst zog das Schlichten über jeden Boden und jede Oberseite im Bereich (Nutzermeldung 03.12.2026: 56 Schlichtstücke,
  // nur 3 Stücke Rest). Für Verbindungen und Einfahren zählt weiter alles Material.
  const restZone = env.restZone || null;
  function matAbove(x, y, z, r = matR) {
    const gx = (x - g.x0) / h, gy = (y - g.y0) / h, rc = r / h;
    const j0 = Math.max(0, Math.ceil(gy - rc - 0.5)), j1 = Math.min(g.ny - 1, Math.floor(gy + rc - 0.5));
    const i0 = Math.max(0, Math.ceil(gx - rc - 0.5)), i1 = Math.min(g.nx - 1, Math.floor(gx + rc - 0.5));
    let m = NEG;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = i + 0.5 - gx, dy = j + 0.5 - gy;
      if (dx * dx + dy * dy > rc * rc) continue;
      const k = j * g.nx + i, v = S[k];
      if (v > z + 0.003 && v > Hc[k] + fax + 0.003 && v > m) m = v;
    }
    return m;
  }
  // Höchstes Restmaterial (über dem Modell) in der vom Werkzeug überstrichenen Fläche (Kapsel um a–b, Radius r) –
  // genau die Zellen, die der Abtrag erfasst
  function capMax(ax, ay, bx, by, r, zone = null) {
    const gx0 = (Math.min(ax, bx) - r - g.x0) / h, gx1 = (Math.max(ax, bx) + r - g.x0) / h;
    const gy0 = (Math.min(ay, by) - r - g.y0) / h, gy1 = (Math.max(ay, by) + r - g.y0) / h;
    const i0 = Math.max(0, Math.ceil(gx0 - 0.5)), i1 = Math.min(g.nx - 1, Math.floor(gx1 - 0.5));
    const j0 = Math.max(0, Math.ceil(gy0 - 0.5)), j1 = Math.min(g.ny - 1, Math.floor(gy1 - 0.5));
    const vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy, r2 = r * r;
    let m = NEG;
    for (let j = j0; j <= j1; j++) {
      const cy = g.y0 + (j + 0.5) * h;
      for (let i = i0; i <= i1; i++) {
        const k = j * g.nx + i, v = S[k];
        if (v <= m || !(v > Hc[k] + fax + 0.003) || (zone && !zone[k])) continue;
        const cx = g.x0 + (i + 0.5) * h;
        let t = L2 > 0 ? ((cx - ax) * vx + (cy - ay) * vy) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const dx = cx - ax - t * vx, dy = cy - ay - t * vy;
        if (dx * dx + dy * dy <= r2) m = v;
      }
    }
    return m;
  }
  // Dicke des Materials, das der Fräser auf Höhe z in der Kapsel a–b auf einmal abtragen müsste: je Zelle vom
  // Rohteil bis hinunter zur Bahn bzw. zum Modell, wenn das höher liegt. Nicht die Höhe über z: Am Rand einer tiefen
  // Bohrung liegt oben noch das dünne Aufmaß der Deckfläche – das ist kein „dickes“ Material für die Wandbahn unten.
  function capThick(ax, ay, bx, by, r, z) {
    const gx0 = (Math.min(ax, bx) - r - g.x0) / h, gx1 = (Math.max(ax, bx) + r - g.x0) / h;
    const gy0 = (Math.min(ay, by) - r - g.y0) / h, gy1 = (Math.max(ay, by) + r - g.y0) / h;
    const i0 = Math.max(0, Math.ceil(gx0 - 0.5)), i1 = Math.min(g.nx - 1, Math.floor(gx1 - 0.5));
    const j0 = Math.max(0, Math.ceil(gy0 - 0.5)), j1 = Math.min(g.ny - 1, Math.floor(gy1 - 0.5));
    const vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy, r2 = r * r;
    let m = NEG;
    for (let j = j0; j <= j1; j++) {
      const cy = g.y0 + (j + 0.5) * h;
      for (let i = i0; i <= i1; i++) {
        const k = j * g.nx + i, v = S[k], base = Hc[k] + fax;
        if (!(v > base + 0.003)) continue;
        const d = v - Math.max(z, base); if (d <= m) continue;
        const cx = g.x0 + (i + 0.5) * h;
        let t = L2 > 0 ? ((cx - ax) * vx + (cy - ay) * vy) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const dx = cx - ax - t * vx, dy = cy - ay - t * vy;
        if (dx * dx + dy * dy <= r2) m = d;
      }
    }
    return m;
  }
  // --- Ausgabe-Hilfen
  const free = (x, y, z) => !hits(x, y, z) && matAbove(x, y, z) <= NEG / 2;
  function segFree(ax, ay, bx, by, z) {
    const L = Math.hypot(bx - ax, by - ay), k = Math.max(1, Math.ceil(L / Math.max(h, R / 3)));
    for (let s = 0; s <= k; s++) { const t = s / k; if (!free(ax + (bx - ax) * t, ay + (by - ay) * t, z)) return false; }
    return true;
  }
  // freier Weg von der aktuellen Lage zu (x, y, z): oben auf max(z, aktuelle Höhe) waagerecht, Ziel frei
  function hopFree(x, y, z) {
    const zl = Math.max(pb.z, z);
    return free(pb.x, pb.y, zl) && free(x, y, z) && segFree(pb.x, pb.y, x, y, zl);
  }
  // Viertelkreis zum Anfahren (an = true) bzw. Abfahren, auf der freien Seite. Liefert { pts, dz }: dz > 0, wenn
  // am Bogenanfang noch eine dünne Schicht liegt (z. B. Stufe der vorigen Ebene) – dann wird auf dem Bogen schräg
  // abgesenkt (Rampe), statt senkrecht einzutauchen.
  function leadArc(p, tx, ty, z, an) {
    const radii = [Math.min(2, Math.max(0.5, R * 0.5)) + Math.max(0, +op.stockRadial || 0), 0.5 * R, 0.25 * R];
    let thin = null;
    for (const rl of radii) {
      const cx = p.x + p.nx * rl, cy = p.y + p.ny * rl;
      const pts = [];
      for (let k = 0; k <= 8; k++) {
        const th = k / 8 * Math.PI / 2;
        // an: von −t nach −n; ab: von −n nach +t
        const vx = an ? Math.cos(th) * -tx + Math.sin(th) * -p.nx : Math.cos(th) * -p.nx + Math.sin(th) * tx;
        const vy = an ? Math.cos(th) * -ty + Math.sin(th) * -p.ny : Math.cos(th) * -p.ny + Math.sin(th) * ty;
        pts.push([cx + vx * rl, cy + vy * rl]);
      }
      if (!pts.every(([x, y]) => !hits(x, y, z))) continue;
      const far = an ? pts[0] : pts[8];
      const top = matAbove(far[0], far[1], z);
      if (top <= NEG / 2) return { pts, dz: 0 };
      const dz = top - z + 0.05;
      if (!thin && (an ? dz <= rl * Math.PI / 2 * rampTan : dz <= axial + 0.15)) thin = { pts, dz: an ? dz : 0 };
    }
    return thin;
  }
  // seitlich aus freiem Bereich gerade an den Bahnanfang fahren (beide Seiten, kurz bis Werkzeugradius)
  function sideLead(x0, y0, pts, z) {
    const j = pts.length > 1 ? 1 : 0, tx = pts[j][0] - x0, ty = pts[j][1] - y0, tl = Math.hypot(tx, ty) || 1;
    // daneben absenken: ganz frei oder nur dünnes Bodenaufmaß darunter (Böden: Bodenaufmaß + negatives Bodenaufmaß)
    const thinE = z + Math.max(0, +op.stockAxial || 0) + Math.max(0, -fax) + 0.1;
    for (const d of [0.5, 1, R, 1.5 * R]) for (const sg of [1, -1]) {
      const qx = x0 - ty / tl * d * sg, qy = y0 + tx / tl * d * sg;
      if (!segReg([qx, qy], [x0, y0])) continue;   // nicht in einem ausgeschlossenen Bereich absenken
      if (!free(qx, qy, z) && (hits(qx, qy, z) || matAbove(qx, qy, z, R) > thinE)) continue;
      let ok = true;
      for (let s = 1; s < 8 && ok; s++) if (hits(qx + (x0 - qx) * s / 8, qy + (y0 - qy) * s / 8, z)) ok = false;
      if (ok) return [[qx, qy], [x0, y0]];
    }
    return null;
  }
  // Zickzack-Rampe entlang des Bahnanfangs (wenn kein freier Platz zum Absenken ist). rc: Kernradius – Material nur am
  // Rand des Fräserkreises (Wandaufmaß, schmale Stufe der vorigen Ebene) wird senkrecht durchfahren, die Rampe beginnt erst
  // über dem höchsten Material im Kern entlang der ganzen Rampenstrecke (vorher ab der Oberkante des Wandaufmaßes: Ecke
  // einer Tasche, 1 mm Stufe im Kern, 4 mm Wandaufmaß am Rand → 234 mm Rampe durch Luft statt 57 mm)
  function rampIn(pts, zFrom, z, rc = 0) {
    let Lp = 0; for (let i = 1; i < pts.length; i++) Lp += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    const Lr = Math.min(0.9 * Lp, Math.max(2 * R, 4));
    const x0 = pts[0][0], y0 = pts[0][1];
    mv.transit(x0, y0, zFrom + hts.clr, zFrom);
    if (Lr < 0.2) { pb.push(MOVE.PLUNGE, x0, y0, z, op.plunge); return; }
    // Punkte bis Lr
    const run = [[x0, y0]]; let acc = 0;
    for (let i = 1; i < pts.length && acc < Lr; i++) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i], l = Math.hypot(bx - ax, by - ay);
      if (acc + l >= Lr) { const t = (Lr - acc) / l; run.push([ax + (bx - ax) * t, ay + (by - ay) * t]); acc = Lr; break; }
      run.push([bx, by]); acc += l;
    }
    let zc = zFrom, fwd = true, guard = 0;
    if (rc > 0) {
      let zk = z;
      for (let i = 1; i < run.length; i++) {
        const [ax, ay] = run[i - 1], [bx, by] = run[i], ns = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / h));
        for (let t = i === 1 ? 0 : 1; t <= ns; t++) zk = Math.max(zk, matAbove(ax + (bx - ax) * t / ns, ay + (by - ay) * t / ns, z, rc));
      }
      if (run.length === 1) zk = Math.max(zk, matAbove(x0, y0, z, rc));
      const zr = Math.max(z, zk + 0.05);
      if (zr < zFrom - 0.01) { pb.push(MOVE.PLUNGE, x0, y0, zr, Math.min(+op.plunge || feed, +op.rampFeed || feed)); zc = zr; }
    }
    while (zc > z + 1e-6 && guard++ < 5000) {
      const seq = fwd ? run.slice(1) : run.slice(0, -1).reverse();
      let px = pb.x, py = pb.y;
      for (const [x, y] of seq) { zc = Math.max(z, zc - Math.hypot(x - px, y - py) * rampTan); pb.push(MOVE.RAMP, x, y, zc, op.rampFeed || feed); px = x; py = y; }
      fwd = !fwd;
    }
    if (!fwd) for (const [x, y] of run.slice(0, -1).reverse()) pb.push(MOVE.CUT, x, y, z, feed);
  }
  // an den Anfang einer Bahn kommen: verbinden (unten), Anfahrbogen aus freiem Bereich oder Rampe
  function enter(x0, y0, z, pts, lead) {
    if (pb.hasPos && Math.abs(pb.z - z) < 1e-6 && Math.hypot(pb.x - x0, pb.y - y0) < 1e-4) return;
    // Schalter „Schräg eintauchen“ aus: nie Rampe/Spirale, sondern senkrecht absenken (Teil ist geschruppt, nur Aufmaß)
    const noRamp = op.finishRamp === false;
    let arc = lead ? lead.pts : null;
    if (!arc && !free(x0, y0, z)) {
      arc = sideLead(x0, y0, pts, z);
      if (!arc) {
        if (noRamp) { mv.transit(x0, y0, mv.enterHeight(x0, y0, z), z); return; }
        // Rampe nur, wo der Fräser wirklich in Material taucht: Material genau unter dem Fräser (Radius R, nicht mit
        // Rasterreserve), und nur, wenn es mehr als eine dünne Schicht (Bodenaufmaß) bzw. einen schmalen Rand
        // (Wandaufmaß) ist. Sonst senkrecht absenken: im Eilgang bis knapp darüber, durch das dünne Material langsam.
        const top = matAbove(x0, y0, z, R);
        if (top <= NEG / 2) { mv.transit(x0, y0, mv.enterHeight(x0, y0, z), z); return; }
        const rc = Math.max(h, R - Math.max(0.25 * R, Math.max(0, +op.stockRadial || 0) + 2 * h)), core = matAbove(x0, y0, z, rc);
        if (core <= z + axial + Math.max(0, -fax) + 0.15) {
          mv.transit(x0, y0, top + hts.clr, top + 0.05);
          pb.push(MOVE.PLUNGE, x0, y0, z, Math.min(+op.plunge || feed, +op.rampFeed || feed));
          return;
        }
        rampIn(pts, top + 0.05, z, rc); return;   // Rampe ab der Materialoberkante (vorher höchstens 5 mm über z: Eilgang ins Material)
      }
    }
    const dz = lead && !noRamp ? lead.dz : 0, zs = z + dz;   // dz > 0: dünne Schicht am Bogenanfang -> auf dem Bogen absenken
    const sx = arc ? arc[0][0] : x0, sy = arc ? arc[0][1] : y0;
    const d = pb.hasPos ? Math.hypot(pb.x - sx, pb.y - sy) : Infinity;
    if (!dz && pb.hasPos && Math.abs(pb.z - z) < 1e-6 && d <= 6 * R && segFree(pb.x, pb.y, sx, sy, z)) {
      pb.push(MOVE.LINK, sx, sy, z, op.linkFeed || feed);
    } else if (pb.hasPos && d <= 30 * R && hopFree(sx, sy, zs)) {
      // nächste Ebene/Bahn in der Nähe: auf der höheren der beiden Höhen frei hinüber, dann absenken – nicht über die
      // ganze Wand abheben (die Abhebekarte rechnet grob mit Sicherheitsrand)
      const zl = Math.max(pb.z, zs);
      if (zl > pb.z + 1e-6) pb.rapid(pb.x, pb.y, zl);
      pb.rapid(sx, sy, zl);
      if (zl > zs + 0.2) pb.rapid(sx, sy, zs + 0.2);
      if (pb.z > zs + 1e-6) pb.push(MOVE.PLUNGE, sx, sy, zs, op.plunge);
    } else mv.transit(sx, sy, dz ? zs + hts.clr : mv.enterHeight(sx, sy, z), zs);
    if (!arc) return;
    let L = 0; for (let k = 1; k < arc.length; k++) L += Math.hypot(arc[k][0] - arc[k - 1][0], arc[k][1] - arc[k - 1][1]);
    let acc = 0;
    for (let k = 1; k < arc.length; k++) {
      acc += Math.hypot(arc[k][0] - arc[k - 1][0], arc[k][1] - arc[k - 1][1]);
      if (dz) pb.push(MOVE.RAMP, arc[k][0], arc[k][1], z + dz * (1 - acc / L), op.rampFeed || feed);
      else pb.push(MOVE.LEAD, arc[k][0], arc[k][1], z, feed);
    }
  }


  // --- Höhen: Böden exakt aus dem Modell, Wände im Abstand der Zustelltiefe
  const minArea = Math.max(1, Math.PI * R * R * 0.25);
  // Bereich nach der Höhe der Fläche am Modell (Unterkante 10 → Boden auf 10 gehört dazu, auch wenn er mit negativem
  // Bodenaufmaß auf 9,9 geschlichtet wird – wie die Wände, die bis Unterkante + Aufmaß gehen)
  const flats = exactFlats(ctx.meshPos, Hc, g, minArea).filter(z => z <= hts.top + 1e-6 && z >= hts.bottom - 1e-6).map(z => z + fax);
  // Wandbahnen: ab der Oberkante des Modells im Abstand der Zustelltiefe (z. B. 10 -> erste Bahn 10 mm unter der Oberfläche),
  // höchstens Schneidenlänge (darüber würde der Schaft an der Wand reiben)
  let fstep = Math.max(0.05, +op.finishStepdown || +op.stepdown || 1);
  if (fstep > prof.flute + 1e-6) { warnings.push(`Schlichten: Zustelltiefe Wände auf Schneidenlänge ${fmt(prof.flute)} mm begrenzt.`); fstep = prof.flute; }
  const zTop = Math.min(hts.top, ctx.modelBox.zmax + fax);
  const slopes = walls && op.finishSlopes !== false && !op.finishSteepOnly;   // nur senkrechte Wände: keine Zwischenbahnen
  // Schlichten nimmt nur dünnes Material ab (Aufmaß, Stufen bis eine Zustellung). Dickeres steht an Stellen, die das
  // Schruppen nicht erreicht hat (zu eng) – das bliebe sonst als Vollnut für den Schlichtgang. Dort nicht fräsen.
  // „Dicke Stellen trotzdem schlichten“: nichts auslassen (der Nutzer entscheidet)
  // Stufen vom Schruppen sind höchstens eine Schrupp-Zustellung hoch – nicht eine Zustellung der Wände (die kann viel
  // größer sein, z. B. 5 mm bei 2 mm Schruppen: Dann fräste das Schlichten in zu engen Stellen 5 mm tiefe Vollnuten)
  const roughStep = op.rough !== false && +op.stepdown > 0 ? Math.min(fstep, +op.stepdown) : fstep;
  const maxTh = op.finishThick ? Infinity : roughStep + axial + Math.max(0, +op.stockRadial || 0) + 0.5;
  // Schaftfräser: geprüft wird ohne den Rand des Fräsers – dort liegt das Wandaufmaß (eine hohe, aber dünne Schicht)
  // und an Sehnen haarfeine Rasterreste, beides keine Vollnut. Kugel/Torus: ganzer Radius (der Rand schneidet höher)
  // Streifen an der Wand, den eine Bahn ohnehin mitnimmt: Rohmaterial seitlich, bei Abstand/Aufmaß unter null auch das
  // Stück Modell bis dorthin (Böden mit „Abstand Boden zur Wand“ < 0). Zählt nicht als „dickes Material“ – sonst
  // tauchte der Fräser von der Wandoberkante schräg ein (Rampen die ganze Wand hinunter) oder ließ Stücke weg.
  // (nur bei Wände aus – sonst nimmt die Wandbahn den Streifen, und Bodenverbindungen bleiben davon weg)
  const bandW = walls ? 0 : Math.max(0, Math.max(0, +op.stockRadial || 0) - frad), rrL = Math.max(h, R - 2 * h - bandW);
  const thickR = prof.isFlat ? Math.max(0.5 * R, R - Math.max(Math.max(0, +op.stockRadial || 0), bandW) - 1.5 * h) : R;
  let thickLen = 0;
  const levels = new Map();
  if (walls) for (let z = zTop - fstep; z > hts.bottom + 0.005; z -= fstep) {
    // nicht ins Bodenaufmaß legen (zwischen Boden und Boden + Aufmaß): dort fährt der Boden-Durchgang
    if (flats.some(f => z > f - 0.02 && z <= f + axial + 0.05)) continue;
    levels.set(Math.round(z * 1e6) / 1e6, { z, floor: false });
  }
  if (walls) levels.set(hts.bottom + fax, { z: hts.bottom + fax, floor: false });
  // Tiefengrenze einer Seite: Wand bis genau dorthin schlichten
  if (walls) for (const z of side.limits) if (z > hts.bottom + 0.005 && z < zTop) levels.set(Math.round(z * 1e6) / 1e6, { z, floor: false });
  for (const f of flats) {
    for (const [k, l] of levels) if (Math.abs(l.z - f) < 0.02) levels.delete(k);
    levels.set(f, { z: f, floor: true });
  }
  // Schrägen und Rundungen: Zwischenebenen, bis die Stufe zwischen zwei Wasserlinien klein genug ist.
  // Schaftfräser: Stufe = Δz · cos α; Kugel-/Torusfräser: Rautiefe w²/(8·r) mit w = Δz / sin α (r = Eckenradius).
  if (slopes) {
    const scal = Math.max(0.002, +op.finishScallop || 0.02), minStep = Math.max(0.01, scal);
    const rc = Math.max(0, +env.cornerR || 0);
    const cz = [], cg = [];
    for (let j = 1; j < g.ny - 1; j++) for (let i = 1; i < g.nx - 1; i++) {
      const k = j * g.nx + i, c = CLc[k];
      if (c <= NEG / 2 || !(S[k] > Hc[k] + fax + 0.003) || (cmask && !cmask[k])) continue;
      const l = CLc[k - 1], r = CLc[k + 1], d = CLc[k - g.nx], u = CLc[k + g.nx];
      if (l <= NEG / 2 || r <= NEG / 2 || d <= NEG / 2 || u <= NEG / 2) continue;
      const G = Math.hypot(r - l, u - d) / (2 * h);
      if (G > 20) continue;   // senkrechte Wand: keine Stufe
      cz.push(c); cg.push(G);
    }
    const cusp = (dz, G) => {
      const ca = 1 / Math.sqrt(1 + G * G), sa = G * ca;
      let v = dz * ca;
      if (rc > 0 && sa > 1e-6) { const w = dz / sa; if (w < 2 * rc) v = Math.min(v, w * w / (8 * rc)); }
      return v;
    };
    const need = (za, zb) => { for (let q = 0; q < cz.length; q++) if (cz[q] > zb + 1e-3 && cz[q] < za - 1e-3 && cusp(za - zb, cg[q]) > scal) return true; return false; };
    const zs = [zTop, ...[...levels.values()].map(l => l.z)].sort((a, b) => b - a);
    const split = (za, zb, depth) => {
      if (za - zb < 2 * minStep || depth > 12 || !need(za, zb)) return;
      const zm = (za + zb) / 2;
      levels.set(Math.round(zm * 1e6) / 1e6, { z: zm, floor: false });
      split(za, zm, depth + 1); split(zm, zb, depth + 1);
    };
    for (let i = 1; i < zs.length; i++) split(zs[i - 1], zs[i], 0);
  }
  // Ebenen knapp über einem Boden (im Bodenaufmaß) erst nach dem Boden fahren: Dann ist der Boden frei und der
  // Anfahrbogen setzt nicht auf dem Aufmaß auf
  const list = [];
  {
    const sorted = [...levels.values()].sort((a, b) => b.z - a.z), held = [];
    for (const l of sorted) {
      const f = !l.floor && flats.find(f => l.z > f && l.z <= f + axial + 0.05);
      if (f !== undefined && f !== false) { held.push(l); continue; }
      list.push(l);
      if (l.floor) for (let i = 0; i < held.length; i++) if (held[i].z > l.z && held[i].z <= l.z + axial + 0.05) { list.push(held[i]); held.splice(i--, 1); }
    }
    list.push(...held);
  }
  const so = Math.max(0.05, Math.min(+op.finishStepover || R, 1.8 * R));
  let nWall = 0, nFloor = 0, nLeadFail = 0, airRings = 0;

  // --- Phase 1: Bahnen aller Ebenen berechnen (nur Geometrie) – mit Rechner-Pool parallel in Stücken zu FIN_CHUNK Ebenen
  const G = { grid: g, Hc, S, CLc, cmask, hole: ctx.holeMask || null, op, prof, frad, fax, tol, maxTh, so, walls, floors, stockZmax: ctx.stock.zmax, list, hits };
  const chunks = [];
  for (let a = 0; a < list.length; a += FIN_CHUNK) chunks.push({ a, b: Math.min(list.length, a + FIN_CHUNK) });
  const tasks = [];
  if (ctx.pool && env.tool && chunks.length > 1) {
    const res = await ctx.pool.map('fin', { mesh: ctx.meshPos, Hc, S: S.slice(), CLc, cmask, hole: ctx.holeMask || null }, { grid: g.toJSON(), op, tool: env.tool, frad, fax, tol, maxTh, so, walls, floors, stockZmax: ctx.stock.zmax, list }, chunks,
      (d, N) => cb.progress?.(0.9 + 0.06 * d / N, `Schlichten: Ebenen ${Math.min(list.length, d * FIN_CHUNK)}/${list.length} (${ctx.pool.size} Kerne)`));
    for (const r of res) tasks.push(...r);
  } else for (const c of chunks) {
    cb.progress?.(0.9 + 0.06 * c.a / list.length, `Schlichten: Ebene ${c.a + 1}/${list.length} berechnen  Z=${list[c.a].z.toFixed(2)}`);
    tasks.push(...finishGeo(G, c.a, c.b));
  }

  // Wände knapp im ausgeschlossenen Bereich (Phase 1 meldet sie als kind 2): ein Hinweis statt stillschweigend nichts
  {
    const near = tasks.filter(t => t.kind === 2);
    for (let i = tasks.length - 1; i >= 0; i--) if (tasks[i].kind === 2) tasks.splice(i, 1);
    const len = near.reduce((s, t) => s + t.len, 0);
    if (len > 2) {
      const z0 = Math.min(...near.map(t => t.z)), z1 = Math.max(...near.map(t => t.z)), m = Math.min(...near.map(t => t.m));
      warnings.push(`Schlichten: ${Math.round(len)} mm Wand (Höhe ${fmt(z0)} bis ${fmt(z1)}) nicht geschlichtet – die Bahn läge bis ${fmt(Math.max(0.01, -m))} mm im ausgeschlossenen Bereich (Reiter „Bereich“). Bereich anpassen (z. B. Ausschlusskreis etwas kleiner) oder das Aufmaß seitlich prüfen (negativ = tiefer in die Wand).`);
    }
  }

  // --- Phase 2: Bereich für Bereich nach unten fräsen (wie „Reihenfolge nach Bereichen“ in Fusion 360). Eine Bahn ist
  // dran, wenn alle Bahnen früherer Ebenen in ihrer Nähe (Werkzeugweg berührt sich) fertig sind; von den freien die
  // nächstgelegene. So fährt der Fräser nicht auf jeder Ebene über das ganze Teil.
  {
    const cs = 2 * R + 1, key = (x, y) => Math.floor(x / cs) * 73856093 ^ Math.floor(y / cs) * 19349663;
    const cellsOf = tasks.map(t => { const set = new Set(); for (const [x, y] of t.xy) set.add(Math.floor(x / cs) + ',' + Math.floor(y / cs)); return [...set].map(c => c.split(',').map(Number)); });
    const buckets = new Map();
    tasks.forEach((t, i) => { for (const [cx, cy] of cellsOf[i]) { const kk = key(cx * cs, cy * cs); let b = buckets.get(kk); if (!b) buckets.set(kk, b = []); b.push(i); } });
    const indeg = new Int32Array(tasks.length), succ = tasks.map(() => []);
    for (let i = 0; i < tasks.length; i++) {
      const seen = new Set();
      for (const [cx, cy] of cellsOf[i]) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const b = buckets.get(key((cx + dx) * cs, (cy + dy) * cs)); if (!b) continue;
        for (const j of b) if (j !== i && !seen.has(j) && tasks[j].rank < tasks[i].rank) { seen.add(j); succ[j].push(i); indeg[i]++; }
      }
    }
    const ready = []; for (let i = 0; i < tasks.length; i++) if (!indeg[i]) ready.push(i);
    let done = 0;
    while (ready.length) {
      let bi = 0, bc = Infinity;
      for (let r = 0; r < ready.length; r++) {
        const t = tasks[ready[r]];
        let c = Infinity;
        if (pb.hasPos) { for (const [x, y] of t.xy) { const d = Math.hypot(x - pb.x, y - pb.y); if (d < c) c = d; } c += 0.5 * Math.abs(t.z - pb.z); } else c = -t.z;
        if (c < bc || (c === bc && t.rank < tasks[ready[bi]].rank)) { bc = c; bi = r; }
      }
      const ti = ready.splice(bi, 1)[0], t = tasks[ti];
      if (done++ % 20 === 0) cb.progress?.(0.96 + 0.03 * done / tasks.length, `Schlichten ${done}/${tasks.length}`);
      if (t.kind === 0) emitFloor(t); else emitWall(t);
      flush();
      for (const j of succ[ti]) if (--indeg[j] === 0) ready.push(j);
    }
    if (pb.n > startN) cb.chunk?.(pb.buf.slice(startN * STRIDE, pb.n * STRIDE));
  }
  // zum nächsten Bodenstück auf Bodenhöhe hinüberfahren statt abzuheben: kurz (bis 3 R), ohne das Modell zu berühren
  // und nur durch das dünne Bodenaufmaß (sonst Anfahren wie gewohnt)
  function floorLinkOk(x0, y0, z) {
    if (!pb.hasPos || Math.abs(pb.z - z) > 1e-6) return false;
    const d = Math.hypot(pb.x - x0, pb.y - y0);
    if (d > Math.max(3 * R, 4)) return false;
    if (!segReg([pb.x, pb.y], [x0, y0])) return false;
    const k = Math.max(2, Math.ceil(d / Math.min(h, 0.05)));   // genau prüfen: die Verbindung schneidet
    let bad = false;
    for (let s = 1; s < k && !bad; s++) if (hits(pb.x + (x0 - pb.x) * s / k, pb.y + (y0 - pb.y) * s / k, z)) bad = true;
    if (bad) {
      // an einer runden Wand: kurz an der Wand entlang (Zwischenpunkte vom Modell weg geschoben) statt Umweg mit Zacken
      if (walls || d > Math.max(R, 2 * so)) return false;   // Wände an: dort fährt danach ohnehin die Wandbahn
      const push = (x, y) => { for (let it = 0; it < 40 && hits(x, y, z); it++) { const gx = sampleBilinear(CLc, g, x + h, y) - sampleBilinear(CLc, g, x - h, y), gy = sampleBilinear(CLc, g, x, y + h) - sampleBilinear(CLc, g, x, y - h), l = Math.hypot(gx, gy) || 1; x -= gx / l * h * 0.25; y -= gy / l * h * 0.25; } return hits(x, y, z) ? null : [x, y]; };
      const along = (out, a, b, dep) => {
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]), kk = Math.max(2, Math.ceil(L / Math.min(h, 0.05)));
        let hit = false; for (let s = 1; s < kk && !hit; s++) if (hits(a[0] + (b[0] - a[0]) * s / kk, a[1] + (b[1] - a[1]) * s / kk, z)) hit = true;
        if (!hit || L < 0.1) return true;   // kurze Sehne: an einer runden Wand höchstens Tausendstel tief
        if (dep > 8) return false;
        // Mitte quer zur Sehne nach der freien Seite schieben (exakt geprüft; das Raster-Gefälle ist an der Wand zu grob)
        const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L;
        let m = null;
        for (let t = h / 8; t <= Math.max(0.5, L) && !m; t += h / 8) { if (!hits(mx + nx * t, my + ny * t, z)) m = [mx + nx * t, my + ny * t]; else if (!hits(mx - nx * t, my - ny * t, z)) m = [mx - nx * t, my - ny * t]; }
        if (!m) m = push(mx, my);
        if (!m) return false;
        if (!along(out, a, m, dep + 1)) return false; out.push(m); return along(out, m, b, dep + 1);
      };
      const way = [[pb.x, pb.y]]; if (!along(way, way[0], [x0, y0], 0)) return false; way.push([x0, y0]);
      for (let i = 1; i < way.length; i++) {
        if (!segReg(way[i - 1], way[i])) return false;
        const a = way[i - 1], b = way[i], kk = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / Math.min(h, 0.05)));
        // Radius ohne das Wandaufmaß, das der Ring selbst schon mitnimmt (Abstand zur Wand kleiner als Rohmaterial seitlich)
        if (capMax(a[0], a[1], b[0], b[1], rrL) > z + axial + Math.max(0, -fax) + 0.1) return false;
      }
      return way.slice(1);
    }
    // bis 1,6 Bahnabstände wie bisher (Nachbarring); weiter nur durch dünnes Bodenaufmaß
    // (Radius etwas kleiner: an der Wand steht im Raster das Wandaufmaß eine Zelle breiter – sonst Umweg mit Zacken)
    return d <= 1.6 * so || capMax(pb.x, pb.y, x0, y0, rrL) <= z + axial + Math.max(0, -fax) + 0.1;
  }
  // sonst kurzer flacher Sprung: knapp über das Bodenaufmaß anheben, hinüber, senkrecht absenken (nur dünnes Aufmaß
  // unter dem Fräser). Geprüft mit etwas kleinerem Radius: Der Fräser fährt dicht an der Wand, deren Rohmaterial im
  // Raster eine Zelle breiter ist – mit vollem Radius hob er für jeden Millimeter über die ganze Wand ab.
  function floorHop(x0, y0, z) {
    if (!pb.hasPos || Math.abs(pb.z - z) > 1e-6) return false;
    const d = Math.hypot(pb.x - x0, pb.y - y0);
    if (d > 30 * R) return false;
    const thin = Math.max(0, axial) + Math.max(0, -fax), zh = z + thin + Math.max(0.5, Math.min(2, +hts.clr || 1)), rr = rrL;
    if (matAbove(x0, y0, z, rr) > z + thin + 0.1) return false;
    // Weg auf zh: gerade, sonst um Wände herum (Mitte vom Modell weg schieben, geteilt bis frei)
    const okAt = (x, y) => !hits(x, y, zh) && !(matAbove(x, y, zh, rr) > NEG / 2) && regOk(x, y);
    const segOk = (a, b) => { const kk = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / Math.max(h, R / 3))); for (let s = 0; s <= kk; s++) if (!okAt(a[0] + (b[0] - a[0]) * s / kk, a[1] + (b[1] - a[1]) * s / kk)) return false; return true; };
    const route = (a, b, dep) => {
      if (segOk(a, b)) return [b];
      if (dep > 7 || Math.hypot(b[0] - a[0], b[1] - a[1]) < 2 * h) return null;
      let m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      for (let it = 0; it < 60 && !okAt(m[0], m[1]); it++) {
        const gx = sampleBilinear(CLc, g, m[0] + h, m[1]) - sampleBilinear(CLc, g, m[0] - h, m[1]), gy = sampleBilinear(CLc, g, m[0], m[1] + h) - sampleBilinear(CLc, g, m[0], m[1] - h), l = Math.hypot(gx, gy);
        if (!(l > 1e-9)) return null;
        m = [m[0] - gx / l * h, m[1] - gy / l * h];
      }
      if (!okAt(m[0], m[1])) return null;
      const p1 = route(a, m, dep + 1); if (!p1) return null;
      const p2 = route(m, b, dep + 1); return p2 ? p1.concat(p2) : null;
    };
    if (!okAt(pb.x, pb.y)) return false;
    // Start und Ziel liegen oft genau am Mindestabstand zur Wand: erst ein Stück von ihr weg, dann hinüber
    const away = (p, dist) => { let q = p; for (let t = 0; t < Math.ceil(dist / h); t++) { const gx = sampleBilinear(CLc, g, q[0] + h, q[1]) - sampleBilinear(CLc, g, q[0] - h, q[1]), gy = sampleBilinear(CLc, g, q[0], q[1] + h) - sampleBilinear(CLc, g, q[0], q[1] - h), l = Math.hypot(gx, gy); if (!(l > 1e-9)) break; const nq = [q[0] - gx / l * h, q[1] - gy / l * h]; if (!okAt(nq[0], nq[1])) break; q = nq; } return q; };
    let way = route([pb.x, pb.y], [x0, y0], 0);
    if (!way) {
      const a1 = away([pb.x, pb.y], 0.5), b1 = away([x0, y0], 0.5);
      const mid = segOk([pb.x, pb.y], a1) && segOk(b1, [x0, y0]) ? route(a1, b1, 0) : null;
      if (mid) way = [a1, ...mid, [x0, y0]];
    }
    if (!way) return false;
    let wl = 0, px = pb.x, py = pb.y; for (const [x, y] of way) { wl += Math.hypot(x - px, y - py); px = x; py = y; }
    if (wl > 3 * d + 10) return false;
    pb.rapid(pb.x, pb.y, zh); for (const [x, y] of way) pb.rapid(x, y, zh);
    pb.push(MOVE.PLUNGE, x0, y0, z, Math.min(+op.plunge || feed, +op.rampFeed || feed));
    return true;
  }
  // Böden: auf der Bodenhöhe bleiben (Nutzer 09.11.: jedes Abheben und Absenken kann einen kleinen Z-Fehler bringen). Weg
  // zum nächsten Stück auf Höhe z durch schon freie Bereiche suchen (auch außen herum), statt anzuheben. Grobes Raster
  // (A*), Zelle frei = Werkzeug berührt das Modell nicht und unter ihm steht kein Material mehr über z; danach Weg
  // gestrafft und Strecke für Strecke genau geprüft. Nur die letzten Millimeter (Einstieg in den Ring) dürfen durch
  // dünnes Bodenaufmaß. Klappt das nicht oder wird der Umweg zu lang, wie bisher Sprung bzw. Anfahren.
  function floorStay(x0, y0, z) {
    if (!pb.hasPos || Math.abs(pb.z - z) > 1e-6) return false;
    const stayCache = floorStay.cache || (floorStay.cache = new Map());   // (Funktion wird vor dieser Stelle aufgerufen)
    const d = Math.hypot(pb.x - x0, pb.y - y0);
    const thin = Math.max(0, axial) + Math.max(0, -fax), rr = rrL, clean = z + 0.02;
    const c = Math.max(h, Math.min(0.5, R / 4)), nx = Math.max(1, Math.floor(g.nx * h / c)), ny = Math.max(1, Math.floor(g.ny * h / c));
    const X = (i) => g.x0 + (i + 0.5) * c, Y = (j) => g.y0 + (j + 0.5) * c;
    // Modell frei (fest je Höhe, zwischengespeichert): CL in der Zelle nirgends über z
    let free = stayCache.get(z);
    if (!free) {
      free = new Uint8Array(nx * ny);
      const f = c / h;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        let ok = 1;
        const ia = Math.floor(i * f), ib = Math.min(g.nx - 1, Math.ceil((i + 1) * f)), ja = Math.floor(j * f), jb = Math.min(g.ny - 1, Math.ceil((j + 1) * f));
        for (let jj = ja; jj <= jb && ok; jj++) for (let ii = ia; ii <= ib; ii++) if (CLc[jj * g.nx + ii] > z + 1e-4) { ok = 0; break; }
        free[j * nx + i] = ok && regOk(X(i), Y(j)) ? 1 : 0;
      }
      stayCache.set(z, free);
      if (stayCache.size > 4) stayCache.delete(stayCache.keys().next().value);
    }
    const st = new Int8Array(nx * ny);   // 0 ungeprüft, 1 frei, -1 belegt (Material jetzt)
    const okN = (q) => { if (!free[q]) return false; if (!st[q]) st[q] = matAbove(X(q % nx), Y((q / nx) | 0), z, rr) <= clean ? 1 : -1; return st[q] > 0; };
    const segClean = (a, b) => {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.ceil(L / Math.min(h * 2, 0.1)));
      for (let s = 0; s <= k; s++) { const x = a[0] + (b[0] - a[0]) * s / k, y = a[1] + (b[1] - a[1]) * s / k; if (hits(x, y, z) || !regOk(x, y)) return false; if (s % 2 === 0 && matAbove(x, y, z, rr) > clean) return false; }
      return true;
    };
    // Anschluss an das Raster: nächste freie Rasterzelle, Strecke dorthin ohne Modell und höchstens dünnes Bodenaufmaß
    const conn = (p) => {
      const i0 = Math.floor((p[0] - g.x0) / c), j0 = Math.floor((p[1] - g.y0) / c), rmax = Math.ceil(Math.max(R, 2 * so) / c) + 1;
      let best = -1, bd = Infinity;
      for (let dj = -rmax; dj <= rmax; dj++) for (let di = -rmax; di <= rmax; di++) {
        const i = i0 + di, j = j0 + dj; if (i < 0 || j < 0 || i >= nx || j >= ny) continue;
        const q = j * nx + i, dd = Math.hypot(X(i) - p[0], Y(j) - p[1]); if (dd >= bd || dd > Math.max(R, 2 * so) + c || !okN(q)) continue;
        const L = Math.max(2, Math.ceil(dd / Math.min(h, 0.05))); let ok = true;
        for (let s = 1; s <= L && ok; s++) { const x = p[0] + (X(i) - p[0]) * s / L, y = p[1] + (Y(j) - p[1]) * s / L; if (hits(x, y, z) || !regOk(x, y)) ok = false; }
        if (ok && capMax(p[0], p[1], X(i), Y(j), rr) > z + thin + 0.1) ok = false;
        if (ok) { best = q; bd = dd; }
      }
      return best;
    };
    const qa = conn([pb.x, pb.y]), qb = conn([x0, y0]);
    if (qa < 0 || qb < 0) return false;
    // A* auf dem groben Raster (8 Nachbarn)
    const maxLen = Math.min(250, 5 * d + 50);
    const gS = new Float32Array(nx * ny).fill(Infinity), from = new Int32Array(nx * ny).fill(-1), done = new Uint8Array(nx * ny);
    const hx = X(qb % nx), hy = Y((qb / nx) | 0), heur = (q) => Math.hypot(X(q % nx) - hx, Y((q / nx) | 0) - hy);
    const heap = [];   // [f, q]
    const push = (f, q) => { heap.push([f, q]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    gS[qa] = 0; push(heur(qa), qa);
    let found = false, it = 0;
    while (heap.length && it++ < 200000) {
      const [f, q] = pop(); if (done[q]) continue; done[q] = 1;
      if (q === qb) { found = true; break; }
      if (f > maxLen) break;
      const i = q % nx, j = (q / nx) | 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue; const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue;
        const q2 = jj * nx + ii; if (done[q2] || !okN(q2)) continue;
        if (di && dj && (!okN(j * nx + ii) || !okN(jj * nx + i))) continue;   // keine Ecke abschneiden
        const g2 = gS[q] + (di && dj ? Math.SQRT2 : 1) * c;
        if (g2 < gS[q2]) { gS[q2] = g2; from[q2] = q; push(g2 + heur(q2), q2); }
      }
    }
    if (!found) return false;
    const cells = []; for (let q = qb; q >= 0; q = from[q]) { cells.push([X(q % nx), Y((q / nx) | 0)]); if (q === qa) break; }
    cells.reverse();
    // straffen: von jedem Punkt so weit wie möglich geradeaus (genau geprüft); Start und Ziel gehören dazu (Strecken
    // an ihnen dürfen wie der Anschluss durch dünnes Bodenaufmaß)
    const P = [[pb.x, pb.y], ...cells, [x0, y0]], last = P.length - 1;
    const segEnd = (a, b) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(2, Math.ceil(L / Math.min(h, 0.05))); for (let s = 1; s < k; s++) { const x = a[0] + (b[0] - a[0]) * s / k, y = a[1] + (b[1] - a[1]) * s / k; if (hits(x, y, z) || !regOk(x, y)) return false; } return capMax(a[0], a[1], b[0], b[1], rr) <= z + thin + 0.1; };
    const segOk = (ia, ib) => (ia === 0 || ib === last) ? (ib - ia === 1 || (Math.hypot(P[ib][0] - P[ia][0], P[ib][1] - P[ia][1]) <= Math.max(R, 2 * so) + c && segEnd(P[ia], P[ib])) || segClean(P[ia], P[ib])) : segClean(P[ia], P[ib]);
    const pts = [P[0]];
    for (let a = 0; a < last;) {
      let b = last;
      while (b > a + 1 && !segOk(a, b)) b--;
      if (b === a + 1 && a > 0 && b < last && !segClean(P[a], P[b])) return false;
      pts.push(P[b]); a = b;
    }
    let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (L > maxLen) return false;
    // schnell (Verbindungsvorschub) nur, wo der ganze Fräser frei ist; streift seine Kante noch Wandaufmaß: Schnittvorschub
    const lf = +op.linkFeed || feed;
    const allFree = (a, b) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.ceil(L / 0.2)); for (let s = 0; s <= k; s++) if (matAbove(a[0] + (b[0] - a[0]) * s / k, a[1] + (b[1] - a[1]) * s / k, z) > clean) return false; return true; };
    for (let i = 1; i < pts.length; i++) {
      const fast = allFree(pts[i - 1], pts[i]);   // auch Anfang/Ende: über fertigem Boden als Verbindung (Anzeige grün)
      pb.push(fast ? MOVE.LINK : MOVE.CUT, pts[i][0], pts[i][1], z, fast ? lf : feed);
    }
    return true;
  }
  function emitFloor(t) {
    const z = t.z;
    // Reihenfolge: Ein Ring kommt erst, wenn alle Ringe einer früheren Stufe in seiner Nähe (Fräserradius +
    // Bahnabstand) gefräst sind – so arbeitet sich jede Stelle von außen nach innen vor, und der Fräser springt nicht
    // für jede Stufe zwischen weit auseinanderliegenden Stellen (Senkungen, Seiten eines Flanschs) hin und her
    const items = t.rings.map((r, i) => Object.assign({}, r, { rid: i }));
    const pend = new Int32Array(items.length).fill(1), preds = items.map(() => []);
    {
      const reach = R + so, cs = Math.max(reach, 0.5), key = (x, y) => Math.floor(x / cs) + ',' + Math.floor(y / cs), H = new Map(), smp = [];
      items.forEach((it, i) => {
        const P = it.pts, sp = [];
        for (let j = 0; j < P.length; j++) { if (j > 0) { const l = Math.hypot(P[j][0] - P[j - 1][0], P[j][1] - P[j - 1][1]), m = Math.ceil(l / Math.max(0.25, so / 2)); for (let u = 1; u < m; u++) sp.push([P[j - 1][0] + (P[j][0] - P[j - 1][0]) * u / m, P[j - 1][1] + (P[j][1] - P[j - 1][1]) * u / m]); } sp.push(P[j]); }
        smp.push(sp);
        for (const p of sp) { const kk = key(p[0], p[1]); if (!H.has(kk)) H.set(kk, new Set()); H.get(kk).add(i); }
      });
      items.forEach((it, i) => {
        if (!it.k) return;
        const found = new Set();
        for (const p of smp[i]) {
          const gx = Math.floor(p[0] / cs), gy = Math.floor(p[1] / cs);
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) for (const o of H.get((gx + dx) + ',' + (gy + dy)) || []) {
            if (found.has(o) || items[o].k >= it.k) continue;
            if (smp[o].some(qq => Math.hypot(qq[0] - p[0], qq[1] - p[1]) <= reach)) found.add(o);
          }
        }
        preds[i] = [...found];
      });
    }
    const ready = (it) => preds[it.rid].every(o => pend[o] === 0);
    const finishPiece = (it) => { if (!items.some(o => o.rid === it.rid)) pend[it.rid] = 0; };
    // innerhalb einer Stufe: nächstgelegen. Außen ist schon gefräst (liegt rechts), das Material innen links:
    // für Gleichlauf umdrehen
    while (items.length) {
      {
        // nächstes freigegebene Stück; offene Stücke auch vom anderen Ende her (hin und zurück statt zurück zum Anfang)
        let bi = -1, bd = Infinity, brev = false;
        // Muss neu angefahren werden (noch nicht auf dieser Höhe): lieber an einem Ende anfangen, über dem nur dünnes
        // Bodenaufmaß steht – sonst taucht der Fräser an der Wand von deren Oberkante aus ein (Rampe die Wand hinunter)
        const near = pb.hasPos && Math.abs(pb.z - z) < 1e-6, thinE = z + Math.max(0, axial) + Math.max(0, -fax) + 0.1;
        const pen = (p) => near ? 0 : (!hits(p[0], p[1], z) && matAbove(p[0], p[1], z, rrL) <= thinE ? 0 : 1e6);
        items.forEach((it, i) => {
          if (!ready(it)) return;
          const P = it.pts, a = P[climb ? P.length - 1 : 0], b = P[climb ? 0 : P.length - 1];
          let d = (pb.hasPos ? Math.hypot(a[0] - pb.x, a[1] - pb.y) : it.k) + pen(a), rev = false;
          if (!it.closed && (pb.hasPos || !near)) { const d2 = (pb.hasPos ? Math.hypot(b[0] - pb.x, b[1] - pb.y) : it.k) + pen(b); if (d2 < d) { d = d2; rev = true; } }
          if (d < bd) { bd = d; bi = i; brev = rev; }
        });
        if (bi < 0) { let mk = Infinity; items.forEach((it, i) => { if (it.k < mk) { mk = it.k; bi = i; } }); }
        const it0 = items.splice(bi, 1)[0];
        let { pts, closed } = it0;
        const sub = (p) => ({ pts: p, closed: false, k: it0.k, rid: it0.rid });
        if (brev) { const rp = pts.slice().reverse(); rp.thinOk = pts.thinOk; rp.matOk = pts.matOk; pts = rp; }
        if (!pts.thinOk) {
          // zu dickes Material unter einem Ringstück: dort aussetzen, Rest als offene Stücke
          const bad = pts.map((pp, i) => i > 0 && capThick(pts[i - 1][0], pts[i - 1][1], pp[0], pp[1], thickR, z) > maxTh);
          if (bad.some(Boolean)) {
            let cur = [pts[0]];
            for (let i = 1; i < pts.length; i++) {
              if (bad[i]) { thickLen += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); if (cur.length > 1) { cur.thinOk = true; items.push(sub(cur)); } cur = [pts[i]]; }
              else cur.push(pts[i]);
            }
            if (cur.length > 1) { cur.thinOk = true; items.push(sub(cur)); }
            finishPiece(it0); continue;
          }
        }
        if (!pts.matOk) {
          // nur wo unter dem Fräser noch Bodenaufmaß steht (Stand jetzt): Ein Ring über schon geschlichtetem Boden – etwa
          // der zweite Ring auf einem schmalen Absatz oder der Ring am offenen Rand – fiele sonst doppelt bzw. in die
          // Luft. Kurze Lücken (bis gapF) werden überbrückt, damit der Fräser dort nicht abhebt.
          flush();
          const has = pts.map((pp, i) => i > 0 && capMax(pts[i - 1][0], pts[i - 1][1], pp[0], pp[1], R - 0.5 * h, restZone) > z + 0.005);
          if (!has.some(Boolean)) { airRings++; finishPiece(it0); continue; }
          if (has.indexOf(false, 1) > 0) {
            const gapF = Math.max(2, R), runs = [];
            let cur = null, gap = [], gl = 0;
            for (let i = 1; i < pts.length; i++) {
              const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
              if (has[i]) {
                if (!cur) cur = [pts[i - 1]];
                else if (gap.length) { if (gl <= gapF) cur.push(...gap); else { runs.push(cur); cur = [gap[gap.length - 1]]; } }
                gap = []; gl = 0; cur.push(pts[i]);
              } else if (cur) { gap.push(pts[i]); gl += l; }
            }
            if (cur) runs.push(cur);
            // geschlossener Ring: Stück über den Anfang hinweg zusammenhängen
            if (closed && runs.length > 1 && has[1] && has[pts.length - 1]) { const last = runs.pop(); runs[0] = last.concat(runs[0].slice(1)); }
            for (const r of runs) if (r.length > 1) { r.thinOk = true; r.matOk = true; items.push(sub(r)); }
            finishPiece(it0); continue;
          }
        }
        // Krümel (kürzer als ein halber Millimeter): Anfahren und Abheben lohnt nicht, das Stückchen nimmt der Nachbarring mit
        { let Lp = 0; for (let i = 1; i < pts.length; i++) Lp += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); if (Lp < Math.min(0.5, so)) { finishPiece(it0); continue; } }
        if (climb) pts = pts.slice().reverse();
        if (closed) {
          // Start: nächster Punkt, an dem das Werkzeug frei absenken kann (sonst der nächste überhaupt)
          const near = pb.hasPos && Math.abs(pb.z - z) < 1e-6;
          let best = 0, b2 = Infinity;
          for (let i = 0; i < pts.length - 1; i++) {
            const d = pb.hasPos ? Math.hypot(pts[i][0] - pb.x, pts[i][1] - pb.y) : 0;
            const pen = near && d <= Math.max(3 * R, 4) ? 0 : (free(pts[i][0], pts[i][1], z) ? 0 : 1e6);
            if (d + pen < b2) { b2 = d + pen; best = i; }
          }
          pts = pts.slice(best, -1).concat(pts.slice(0, best + 1));
        }
        flush();
        const [x0, y0] = pts[0];
        const lk = floorLinkOk(x0, y0, z);
        if (Array.isArray(lk)) for (const [lx, ly] of lk) pb.push(MOVE.CUT, lx, ly, z, feed);
        else if (lk) {
          // über schon fertigen Boden: als Verbindung (Verbindungsvorschub), erst wo wieder Aufmaß steht mit Schnittvorschub
          const ax = pb.x, ay = pb.y, L = Math.hypot(x0 - ax, y0 - ay), k = Math.max(1, Math.ceil(L / 0.2));
          let s = 0; while (s < k && matAbove(ax + (x0 - ax) * (s + 1) / k, ay + (y0 - ay) * (s + 1) / k, z, rrL) <= z + 0.02) s++;
          if (s * L / k > 1 && matAbove(ax, ay, z, rrL) <= z + 0.02) pb.push(MOVE.LINK, ax + (x0 - ax) * s / k, ay + (y0 - ay) * s / k, z, +op.linkFeed || feed);
          if (pb.x !== x0 || pb.y !== y0) pb.push(MOVE.CUT, x0, y0, z, feed);
        }
        else if (!floorStay(x0, y0, z) && !floorHop(x0, y0, z)) enter(x0, y0, z, pts, null);
        for (let i = 1; i < pts.length; i++) pb.push(MOVE.CUT, pts[i][0], pts[i][1], z, feed);
        // Leerdurchgang Böden: denselben Weg gleich zurück (ohne Abheben)
        if (op.finishSpringFloor) for (let i = pts.length - 2; i >= 0; i--) pb.push(MOVE.CUT, pts[i][0], pts[i][1], z, feed);
        nFloor++;
        finishPiece(it0);
      }
    }
  }
  function emitWall(t) {
    const z = t.z, P0 = t.P;
    // fein unterteilen (Zwischenpunkte liegen auf geprüften Sehnen), damit Material-/Dickenprüfung örtlich wirkt
    const P = [P0[0]], step = Math.max(h, R / 2);
    for (let i = 1; i < P0.length; i++) {
      const a = P0[i - 1], b = P0[i], k = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step);
      for (let j = 1; j < k; j++) P.push({ x: a.x + (b.x - a.x) * j / k, y: a.y + (b.y - a.y) * j / k, nx: a.nx, ny: a.ny, mid: true });
      P.push(b);
    }
    const m = P.length;
    // nur wo noch Material steht (Stand jetzt); kurze Lücken überbrücken (nicht abheben), lange trennen
    const segMat = new Uint8Array(m);   // 0 frei, 1 dünnes Material, 2 zu dick (nicht schlichten)
    for (let i = 1; i < m; i++) {
      const a = P[i - 1], b = P[i], l = Math.hypot(b.x - a.x, b.y - a.y), k = Math.max(1, Math.ceil(l / Math.max(h, R / 2)));
      void k;
      // dick: in der vom Werkzeug wirklich überstrichenen Fläche (Radius R) steht mehr als eine Schlichtzustellung
      if (capThick(a.x, a.y, b.x, b.y, thickR, z) > maxTh) { segMat[i] = 2; thickLen += l; }
      else if (capMax(a.x, a.y, b.x, b.y, wallMatR, restZone) > z + 0.003) segMat[i] = 1;
    }
    const gapMax = Math.max(3, 2 * R);
    let cur = null, gap = [], gapLen = 0;
    const runs = [];
    for (let i = 1; i < m; i++) {
      const l = Math.hypot(P[i].x - P[i - 1].x, P[i].y - P[i - 1].y);
      if (segMat[i] === 2) { if (cur) runs.push(cur); cur = null; gap = []; gapLen = 0; continue; }
      if (segMat[i]) {
        if (!cur) cur = [P[i - 1]];
        else if (gap.length) { if (gapLen <= gapMax) cur.push(...gap); else { runs.push(cur); cur = [gap[gap.length - 1]]; } }
        gap = []; gapLen = 0;
        cur.push(P[i]);
      } else if (cur) { gap.push(P[i]); gapLen += l; }
    }
    if (cur) runs.push(cur);
    const closed = t.closed && runs.length === 1 && runs[0].length === m && segMat.indexOf(2) < 0;
    // geschlossene Schleife mit Lücke am Anfang/Ende: Ende und Anfang zusammenhängen
    if (t.closed && runs.length > 1 && segMat.indexOf(2) < 0 && runs[0][0] === P[0] && runs[runs.length - 1][runs[runs.length - 1].length - 1] === P[m - 1]) {
      const last = runs.pop(); runs[0] = last.concat(runs[0].slice(1));
    }
    const pieces = runs.filter(r => r.length > 1).map(r => ({ pts: r, closed }));
    // Reihenfolge: nächstgelegen; Gleichlauf = Material rechts (so liefert isoContours die Richtung)
    while (pieces.length) {
      let bi = 0, bd = Infinity;
      if (pb.hasPos) pieces.forEach((it, i) => { const d = Math.hypot(it.pts[0].x - pb.x, it.pts[0].y - pb.y); if (d < bd) { bd = d; bi = i; } });
      let { pts, closed: cl } = pieces.splice(bi, 1)[0];
      if (!climb) pts = pts.slice().reverse();
      const arcAt = (i) => { const a = pts[i], b = pts[i + 1], l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return leadArc(a, (b.x - a.x) / l, (b.y - a.y) / l, z, true); };
      let arc = null;
      if (cl) {
        // Start am nächstgelegenen Punkt, an dem ein Anfahrbogen aus freiem Bereich passt (nicht in einer Ecke)
        const ref = pb.hasPos ? [pb.x, pb.y] : [pts[0].x, pts[0].y];
        const order = pts.slice(0, -1).map((pp, i) => [Math.hypot(pp.x - ref[0], pp.y - ref[1]), i]).sort((a, b) => a[0] - b[0]);
        let best = order[0][1], thin = null;
        for (let q = 0; q < Math.min(order.length, 40); q++) {
          const i = order[q][1], a = arcAt(i);
          if (a && a.dz === 0) { best = i; arc = a; break; }
          if (a && !thin) thin = [i, a];
        }
        if (!arc && thin) [best, arc] = thin;
        pts = pts.slice(best, -1).concat(pts.slice(0, best + 1));
        pts = pts.concat([pts[1]]);   // kleine Überlappung: keine Marke am Anfang
      } else arc = arcAt(0);
      flush();
      const p0 = pts[0];
      if (!arc) nLeadFail++;
      enter(p0.x, p0.y, z, pts.map(pp => [pp.x, pp.y]), arc);
      for (let i = 1; i < pts.length; i++) pb.push(MOVE.CUT, pts[i].x, pts[i].y, z, feed);
      // Leerdurchgang: dieselbe Bahn noch einmal (nimmt ab, was der Fräser beim ersten Mal weggedrückt hat)
      if (op.finishSpring) {
        if (cl) for (let i = 2; i < pts.length; i++) pb.push(MOVE.CUT, pts[i].x, pts[i].y, z, feed);
        else { flush(); enter(p0.x, p0.y, z, pts.map(pp => [pp.x, pp.y]), arc); for (let i = 1; i < pts.length; i++) pb.push(MOVE.CUT, pts[i].x, pts[i].y, z, feed); }
      }
      const pe = pts[pts.length - 1], pq = pts[pts.length - 2], te = Math.hypot(pe.x - pq.x, pe.y - pq.y) || 1;
      const out = leadArc(pe, (pe.x - pq.x) / te, (pe.y - pq.y) / te, z, false);
      if (out) for (let k = 1; k < out.pts.length; k++) pb.push(MOVE.LEAD, out.pts[k][0], out.pts[k][1], z, feed);
      nWall++;
    }
  }
  flush();
  // Kuppen und Spitzen: Ein Schaftfräser erreicht die Spitze einer Kuppel mit Wasserlinien nie (der Ring liegt
  // immer daneben), darüber bliebe ein schmaler Zapfen stehen. Kleine Reste deshalb mit einer geraden Bahn auf
  // Höhe der Spitze überfahren (Höhe exakt aus dem Modell, nie tiefer).
  let nPeak = 0;
  if (slopes) {
    const thr = Math.max(0.03, 2 * Math.max(0.002, +op.finishScallop || 0.02));
    const lab = new Int32Array(n).fill(-1);
    const stack = [];
    for (let k0 = 0; k0 < n; k0++) {
      if (lab[k0] >= 0 || Hc[k0] <= NEG / 2 || !(S[k0] > Hc[k0] + fax + thr) || (cmask && !cmask[k0]) || (restZone && !restZone[k0]) || Hc[k0] < hts.bottom - 1e-6) continue;
      // Zusammenhangskomponente
      const cells = []; stack.push(k0); lab[k0] = k0;
      while (stack.length) {
        const k = stack.pop(); cells.push(k);
        const i = k % g.nx, j = (k / g.nx) | 0;
        for (const q of [i > 0 ? k - 1 : -1, i < g.nx - 1 ? k + 1 : -1, j > 0 ? k - g.nx : -1, j < g.ny - 1 ? k + g.nx : -1]) {
          if (q < 0 || lab[q] >= 0 || Hc[q] <= NEG / 2 || !(S[q] > Hc[q] + fax + thr) || (cmask && !cmask[q]) || (restZone && !restZone[q])) continue;
          lab[q] = k0; stack.push(q);
        }
        if (cells.length > 40000) break;
      }
      stack.length = 0;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, smax = NEG;
      for (const k of cells) { const x = g.cx(k % g.nx), y = g.cy((k / g.nx) | 0); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); smax = Math.max(smax, S[k]); }
      if (Math.max(x1 - x0, y1 - y0) > 1.6 * R) continue;
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, L = R + 1;
      const line = []; for (let t = 0; t <= 40; t++) line.push([cx - L + 2 * L * t / 40, cy]);
      let zc = NEG;
      for (const [x, y] of line) { const d = mq.drop(x, y) + fax; if (d > zc) zc = d; if (mqS) { const d2 = mqS.drop(x, y) - prof.flute + fax; if (d2 > zc) zc = d2; } }
      if (zc <= NEG / 2 || zc < hts.bottom - 1e-6 || zc > smax - thr) continue;   // nichts abzutragen (z. B. Innenecke)
      zc += 1e-4;
      flush();
      enter(line[0][0], line[0][1], zc, line, null);
      pb.push(MOVE.CUT, line[line.length - 1][0], line[line.length - 1][1], zc, feed);
      nPeak++;
    }
    flush();
  }
  if (thickLen > Math.max(4 * R, 5)) warnings.push(`Schlichten: An engen Stellen (zusammen etwa ${Math.round(thickLen)} mm Bahn) steht noch zu viel Material – das Schruppen kam dort nicht hin. Dort wird nicht geschlichtet (sonst Vollnut). Restmaterial-Operation mit kleinerem Fräser davor einfügen oder „Dicke Stellen trotzdem schlichten“ einschalten.`);
  if (!(pb.n > startN)) warnings.push('Schlichten: nichts mehr zu tun (kein Aufmaß übrig).');
  return { simPos, startN, levels: list.length, wallPieces: nWall, floorPieces: nFloor, leadFail: nLeadFail, peaks: nPeak };
}

// ---------------------------------------------------------------------------
// Exakte Wandlage für Konturbahnen aus dem Raster (Wasserlinie, Kontur): Werkzeug (mit Aufmaß seitlich radial, unten
// axial) gegen die Dreiecke des Modells, Schaft mitgeprüft. Liefert hits(x, y, z) = Werkzeug berührt das Modell.
// Prüfung (Raster): Steht das Rohteil in einer Zelle tiefer als das Raster-Modell, kann das eine Kante sein – die Zellmitte
// liegt genau auf einer Wand oder Außenkante, das Raster nimmt dort die Höhe der Oberseite. Genau nachmessen an vier Punkten
// ¼ Zelle neben der Mitte (ptQ: MeshQuery mit Punkt-Werkzeug): true, wenn das Modell irgendwo in der Zelle nicht höher als
// z + tol ist oder dort endet – dann ist es keine Verletzung.
export function cellEdgeOk(ptQ, x, y, h, z, tol) {
  const q = h * 0.25;
  for (const [ox, oy] of [[-q, -q], [q, -q], [-q, q], [q, q]]) if (ptQ.drop(x + ox, y + oy) <= z + tol) return true;
  return false;
}

export function meshHits(ctx, prof, radial = 0, axial = 0) {
  const key = [prof.R, prof.isFlat, prof.p(prof.R * 0.5), prof.p(prof.R * 0.9), prof.flute, prof.Rmax, radial, ctx.meshPos.length].join('|');
  if (!ctx.mqCache) ctx.mqCache = new Map();
  let e = ctx.mqCache.get(key);
  if (!e) {
    const q = radial > 0 ? profOffset(prof, radial) : prof;
    e = { mq: new MeshQuery(ctx.meshPos, q), mqS: prof.hasShank ? new MeshQuery(ctx.meshPos, flatProf(prof.Rmax + radial)) : null };
    ctx.mqCache.set(key, e);
    if (ctx.mqCache.size > 4) ctx.mqCache.delete(ctx.mqCache.keys().next().value);
  }
  const { mq, mqS } = e;
  return (x, y, z) => mq.hits(x, y, z - axial) || (mqS !== null && mqS.hits(x, y, z - axial + prof.flute));
}

// Konturpunkte (Weltkoordinaten, aus dem Raster) exakt an die Wand legen: jeden Punkt entlang der Normalen (Gefälle der
// Werkzeug-Höhenkarte CL, zur freien Seite) bis zur Berührung schieben, dazwischen Punkte einfügen, bis die Sehnen in
// der Toleranz liegen und nirgends ins Modell gehen. Liefert [x, y, gültig, …] (gültig 0: dort keine sichere Lage).
export function exactContour(pts, z, hits, CL, g, tol) {
  const h = g.h, eps = Math.max(2e-5, tol / 50);   // fein: glatte Lage, Bögen lassen sich anpassen
  const normal = (x, y) => {
    const gx = sampleBilinear(CL, g, x + h, y) - sampleBilinear(CL, g, x - h, y), gy = sampleBilinear(CL, g, x, y + h) - sampleBilinear(CL, g, x, y - h);
    const l = Math.hypot(gx, gy);
    return l > 1e-9 ? [-gx / l, -gy / l] : null;
  };
  const project = (px, py, nx, ny) => {
    let a = 1.5 * h, hitIn = false, freeOut = false;
    for (let k = 0; k < 4; k++) {
      hitIn = hits(px - nx * a, py - ny * a, z); freeOut = !hits(px + nx * a, py + ny * a, z);
      if (hitIn && freeOut) break;
      a *= 2;
    }
    if (!(hitIn && freeOut)) return hits(px, py, z) ? null : [px, py];   // keine Wand in der Nähe: nur, wenn frei
    let lo = -a, hi = a;
    while (hi - lo > eps) { const m = (lo + hi) / 2; if (hits(px + nx * m, py + ny * m, z)) lo = m; else hi = m; }
    return [px + nx * hi, py + ny * hi];
  };
  const m = pts.length / 2, P = [];
  const TK = Math.max(1, Math.min(4, Math.round(0.25 / h)));   // Nachbarn für die Konturrichtung (etwa ±0,25 mm)
  // geschlossene Schleife (letzter = erster Punkt): Nachbarn ringsherum, sonst an den Enden einseitig
  const ring = m > 3 && pts[0] === pts[2 * m - 2] && pts[1] === pts[2 * m - 1], M1 = m - 1;
  const tangentAt = (i) => {
    let a, b;
    if (ring) { a = ((i - TK) % M1 + M1) % M1; b = (i + TK) % M1; } else { a = Math.max(0, i - TK); b = Math.min(m - 1, i + TK); }
    const tx = pts[2 * b] - pts[2 * a], ty = pts[2 * b + 1] - pts[2 * a + 1], tl = Math.hypot(tx, ty);
    return [tx, ty, tl];
  };
  for (let i = 0; i < m; i++) {
    const x = pts[2 * i], y = pts[2 * i + 1];
    // Normale: Gefälle der Höhenkarte; fehlt es (Ecken, ebene Stellen), senkrecht zur Kontur – beide Richtungen
    const cand = [], nn = normal(x, y);
    // Richtung der Kontur über mehrere Nachbarn (die Rohkontur ist eine Treppe aus Rasterzellen)
    const [tx, ty, tl] = tangentAt(i);
    // senkrecht zur Kontur zuerst (zur Seite, auf die das Gefälle zeigt): so bleibt die Reihenfolge der Punkte erhalten –
    // die Gefällerichtung allein steht an schrägen Stellen kleiner Bohrungen schief und vertauscht Punkte
    if (tl > 1e-9 && nn) { const px = -ty / tl, py = tx / tl, sg = px * nn[0] + py * nn[1] >= 0 ? 1 : -1; if (Math.abs(px * nn[0] + py * nn[1]) > 0.5) cand.push([px * sg, py * sg]); }
    if (nn) cand.push(nn);
    if (tl > 1e-9) cand.push([-ty / tl, tx / tl], [ty / tl, -tx / tl]);
    let q = null, used = null;
    for (const c of cand) { q = project(x, y, c[0], c[1]); if (q) { used = c; break; } }
    P.push(q ? { x: q[0], y: q[1], nx: used ? used[0] : 0, ny: used ? used[1] : 0 } : null);
  }
  const out = [], progIdx = [];
  const refine = (a, b, depth) => {
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    if (depth > 10 || L < Math.max(4 * eps, 0.01)) return;
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    let nx = a.nx + b.nx, ny = a.ny + b.ny; const nl = Math.hypot(nx, ny);
    if (nl < 1e-9) { nx = -(b.y - a.y) / L; ny = (b.x - a.x) / L; } else { nx /= nl; ny /= nl; }
    const q = project(mx, my, nx, ny);
    if (!q) return;
    // der neue Punkt muss zwischen a und b bleiben (nicht an der Wand entlang verrutscht, sonst Vor-und-zurück)
    const ex = b.x - a.x, ey = b.y - a.y, tq = ((q[0] - a.x) * ex + (q[1] - a.y) * ey) / (L * L);
    if (tq < 0.05 || tq > 0.95) return;
    if (Math.hypot(q[0] - mx, q[1] - my) <= tol / 2) {
      const k = Math.max(4, Math.ceil(L / Math.min(h, 0.05)));
      let ok = true;
      for (let s = 1; s < k && ok; s++) if (hits(a.x + (b.x - a.x) * s / k, a.y + (b.y - a.y) * s / k, z)) ok = false;
      if (ok) return;
    }
    const pm = { x: q[0], y: q[1], nx, ny };
    refine(a, pm, depth + 1); out.push(pm.x, pm.y, 1); refine(pm, b, depth + 1);
  };
  // Sehne a–b frei machen: Mitte exakt anlegen und beide Hälften prüfen; null, wenn das nicht gelingt
  const fixChord = (ax, ay, bx, by, depth) => {
    if (freeLine(ax, ay, bx, by)) return [];
    if (depth > 8) return null;
    const mx = (ax + bx) / 2, my = (ay + by) / 2, nn = normal(mx, my);
    // senkrecht zur Sehne verschieben (zur Seite des Gefälles) – so bleibt der neue Punkt zwischen a und b
    const cl = Math.hypot(bx - ax, by - ay);
    let dir = nn;
    if (nn && cl > 1e-9) { const px = -(by - ay) / cl, py = (bx - ax) / cl, sg = px * nn[0] + py * nn[1] >= 0 ? 1 : -1; dir = [px * sg, py * sg]; }
    let q = dir ? project(mx, my, dir[0], dir[1]) : null;
    if (!q && nn && dir !== nn) q = project(mx, my, nn[0], nn[1]);
    if (!q) return null;
    const l = fixChord(ax, ay, q[0], q[1], depth + 1); if (!l) return null;
    const r = fixChord(q[0], q[1], bx, by, depth + 1); if (!r) return null;
    return [...l, q[0], q[1], 1, ...r];
  };
  // Fortschritt entlang der Rohkontur: Bogenlänge bis zum Rohpunkt + Lage längs der Kontur. Die Rohkontur liegt bis
  // einige Zehntel neben der Wand; beim Anlegen können dadurch Punkte leicht schräg verrutschen und ihre Reihenfolge
  // tauschen (Vor-und-zurück in kleinen Bohrungen) – solche Punkte fallen weg.
  const sArc = new Float64Array(m), tan = new Float64Array(2 * m);
  for (let i = 1; i < m; i++) sArc[i] = sArc[i - 1] + Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]);
  for (let i = 0; i < m; i++) { const [tx, ty, tl0] = tangentAt(i), tl = tl0 || 1; tan[2 * i] = tx / tl; tan[2 * i + 1] = ty / tl; }
  const progOf = (x, y, i) => sArc[i] + (x - pts[2 * i]) * tan[2 * i] + (y - pts[2 * i + 1]) * tan[2 * i + 1];
  for (let i = 0; i < m; i++) {
    const p = P[i];
    if (!p) { out.push(pts[2 * i], pts[2 * i + 1], 0); continue; }
    const n0 = out.length;
    if (i > 0 && P[i - 1]) refine(P[i - 1], p, 0);
    out.push(p.x, p.y, 1);
    for (let q = n0; q < out.length; q += 3) progIdx.push(i);
  }
  // Punkte, die hinter den schon erreichten Fortschritt zurückfallen, weglassen
  {
    const keep = [], kp = []; let last = -Infinity, j = 0;
    for (let q = 0; q < out.length; q += 3) {
      if (!out[q + 2]) { keep.push(out[q], out[q + 1], 0); kp.push(-Infinity); last = -Infinity; continue; }
      const pr = progOf(out[q], out[q + 1], progIdx[j++]);
      if (q + 3 >= out.length) {
        // Schlusspunkt (bei Schleifen = Anfang) bleibt; davor liegende, die über ihn hinausgehen, fallen weg
        while (kp.length > 1 && kp[kp.length - 1] > pr + 1e-4) { kp.pop(); keep.length -= 3; }
      } else if (pr < last - 1e-4) continue;
      keep.push(out[q], out[q + 1], 1); kp.push(pr); last = pr;
    }
    out.length = 0; out.push(...keep);
  }
  // Rückläufer entfernen: An Außenecken landen benachbarte Rasterpunkte nach dem Anlegen oft fast am selben Ort und
  // leicht vertauscht – die Bahn liefe dort ein paar hundertstel Millimeter vor und zurück. Einen Punkt mit scharfem
  // Knick an einem kurzen Stück weglassen, wenn die Verbindung seiner Nachbarn frei ist.
  const short = Math.max(1.5 * h, 0.05);
  const sharp = (ax, ay, bx, by, cx, cy) => {
    const l1 = Math.hypot(bx - ax, by - ay), l2 = Math.hypot(cx - bx, cy - by);
    if (Math.min(l1, l2) > short) return false;
    const cos = l1 > 1e-12 && l2 > 1e-12 ? ((bx - ax) * (cx - bx) + (by - ay) * (cy - by)) / (l1 * l2) : -1;
    return cos <= 0.2;   // Knick über etwa 80° an einem kurzen Stück
  };
  const freeLine = (ax, ay, cx, cy) => {
    const L = Math.hypot(cx - ax, cy - ay), k = Math.max(2, Math.ceil(L / Math.min(h, 0.05)));
    for (let q = 1; q < k; q++) if (hits(ax + (cx - ax) * q / k, ay + (cy - ay) * q / k, z)) return false;
    return true;
  };
  const spike = (ax, ay, bx, by, cx, cy) => sharp(ax, ay, bx, by, cx, cy) && freeLine(ax, ay, cx, cy);
  for (let pass = 0; pass < 4; pass++) {
    let removed = 0;
    for (let i = 3; i + 3 < out.length; i += 3) {
      if (!out[i + 2] || !out[i - 1] || !out[i + 5]) continue;
      if (!sharp(out[i - 3], out[i - 2], out[i], out[i + 1], out[i + 3], out[i + 4])) continue;
      // Punkt weglassen; geht die Verbindung seiner Nachbarn ins Modell (Außenecke), den zurückliegenden Nachbarn
      if (freeLine(out[i - 3], out[i - 2], out[i + 3], out[i + 4])) { out.splice(i, 3); i -= 3; removed++; continue; }
      if (i + 6 < out.length && out[i + 8] && freeLine(out[i], out[i + 1], out[i + 6], out[i + 7])) { out.splice(i + 3, 3); i -= 3; removed++; }
    }
    // geschlossene Schleife: auch die Naht (erster = letzter Punkt)
    const N = out.length;
    if (N >= 15 && out[2] && out[N - 1] && out[N - 4] && out[5] && Math.hypot(out[0] - out[N - 3], out[1] - out[N - 2]) < 1e-9 && spike(out[N - 6], out[N - 5], out[0], out[1], out[3], out[4])) {
      out.splice(N - 3, 3); out.splice(0, 3); out.push(out[0], out[1], out[2]); removed++;
    }
    if (!removed) break;
  }
  // Schlussprüfung: keine Sehne zwischen zwei gültigen Punkten darf ins Modell gehen (z. B. wo das Verfeinern keine
  // Wandlage fand). Sonst dort trennen – ein ungültiger Zwischenpunkt teilt die Bahn.
  // Fast doppelte Punkte (an Außenecken häufen sie sich, Abstand unter 0,005 mm) zusammenfassen.
  const res = [];
  for (let i = 0; i < out.length; i += 3) {
    const r = res.length;
    if (r && out[i + 2] && res[r - 1] && i + 3 < out.length && Math.hypot(out[i] - res[r - 3], out[i + 1] - res[r - 2]) < 0.005) continue;
    // (winzige Sehne – höchstens 2 × Toleranz bzw. 0,01 mm: Der Fräser weicht dort höchstens L²/8R ab, unter einem
    // Tausendstel; sonst trennen Rundungsreste der Wandlage an Ecken die ganze Schleife in offene Stücke)
    if (r && out[i + 2] && res[r - 1] && Math.hypot(out[i] - res[r - 3], out[i + 1] - res[r - 2]) > Math.max(2 * tol, 0.01) && !freeLine(res[r - 3], res[r - 2], out[i], out[i + 1])) {
      const f = fixChord(res[r - 3], res[r - 2], out[i], out[i + 1], 0);
      if (f) res.push(...f); else res.push((res[r - 3] + out[i]) / 2, (res[r - 2] + out[i + 1]) / 2, 0);
    }
    res.push(out[i], out[i + 1], out[i + 2]);
  }
  return res;
}
