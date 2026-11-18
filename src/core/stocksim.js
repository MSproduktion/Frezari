// Materialabtrag-Simulation auf dem Höhenraster des Rohteils (3-Achs: von oben).
// Erkennt dabei: Eilgang im Material, Schaftberührung (Schnitt tiefer als Schneidenlänge).

import { NEG, diskMax } from './grid.js';
import { MOVE, STRIDE } from './toolpath.js';
import { kern } from './kern.js';

export class StockSim {
  // shrink (Zellen): Zelle erst abtragen, wenn sie ganz im Werkzeug liegt (Mitte bis R − shrink) – vorsichtiges Raster für
  // Eilgang- und Einfahrentscheidungen (sonst gilt eine Zelle als frei, obwohl in ihrer hinteren Hälfte Material steht)
  constructor(grid, S, prof, { tol = 0.02, shrink = 0 } = {}) {
    this.g = grid; this.S = S; this.prof = prof; this.tol = tol;
    this.R = prof.R; this.Rc = Math.max(0.5, prof.R / grid.h - shrink);
    this.stampStep = Math.max(grid.h * 0.7, Math.min(0.3, Math.sqrt(8 * prof.R * 0.003)));
    this.flat = prof.isFlat;
    const N = 1024; this.lutN = N;
    this.lut = new Float32Array(N + 2);
    for (let q = 0; q <= N + 1; q++) this.lut[q] = prof.p(Math.min(1, q / N) * prof.R);
    this.events = [];
    this.removed = 0;          // abgetragenes Volumen mm³
    this.eng = null;           // Umschlingungsstatistik (optional)
    this.dirtyBox = null;
    this.moveIndex = 0;
    this.opIndex = 0;
  }
  // Schnitttiefe (axial) bei waagerechten Schnitten: Fläche, auf der mehr als limit mm auf einmal abgetragen wird
  enableDepthStats(limit) { this.ap = { limit, over: 0, overLen: 0, max: 0, at: null, cutLen: 0 }; }
  enableEngagementStats() { this.eng = { n: 0, sum: 0, max: 0, hist: new Float64Array(40), at: null }; }

  markDirty(i0, j0, i1, j1) {
    const b = this.dirtyBox;
    if (!b) this.dirtyBox = [i0, j0, i1, j1];
    else { if (i0 < b[0]) b[0] = i0; if (j0 < b[1]) b[1] = j0; if (i1 > b[2]) b[2] = i1; if (j1 > b[3]) b[3] = j1; }
    // zweiter Bereich für die Abhebe-Karte (LiftMap.track), unabhängig von der Anzeige
    if (this.liftBox !== undefined) {
      const c = this.liftBox;
      if (!c) this.liftBox = [i0, j0, i1, j1];
      else { if (i0 < c[0]) c[0] = i0; if (j0 < c[1]) c[1] = j0; if (i1 > c[2]) c[2] = i1; if (j1 > c[3]) c[3] = j1; }
    }
  }

  // Zylinder-/Profilstempel an Position (x,y,z)
  stamp(x, y, z, kind) {
    const g = this.g, S = this.S, h = g.h, nx = g.nx;
    const gx = (x - g.x0) / h, gy = (y - g.y0) / h, Rc = this.Rc, R2 = Rc * Rc;
    let j0 = Math.ceil(gy - Rc - 0.5), j1 = Math.floor(gy + Rc - 0.5);
    if (j0 < 0) j0 = 0; if (j1 > g.ny - 1) j1 = g.ny - 1;
    let removed = 0, coll = 0, shank = 0, overCells = 0, apMax = 0;
    const apLim = this.ap && kind !== MOVE.RAPID ? this.ap.limit : Infinity;
    const flute = this.prof.flute, lut = this.lut, N = this.lutN, flat = this.flat;
    // Eilgang im Material: Zellen im äußersten Ring (¾ Zelle) zählen nicht – fährt der Fräser tangential an einer Wand
    // entlang, liegen dort Randzellen der Wand nur rasterbedingt im Kreis (wie die Randtoleranz der Bauteilprüfung)
    const rapid = kind === MOVE.RAPID, in2 = Math.max(0.5, Rc - 0.75) ** 2;   // ebenso für die Schaftberührung
    let mi0 = 1e9, mi1 = -1;
    for (let j = j0; j <= j1; j++) {
      const dy = j + 0.5 - gy, w2 = R2 - dy * dy;
      if (w2 < 0) continue;
      const w = Math.sqrt(w2);
      let i0 = Math.ceil(gx - w - 0.5), i1 = Math.floor(gx + w - 0.5);
      if (i0 < 0) i0 = 0; if (i1 > nx - 1) i1 = nx - 1;
      if (i0 < mi0) mi0 = i0; if (i1 > mi1) mi1 = i1;
      const o = j * nx;
      for (let i = i0; i <= i1; i++) {
        let zt = z;
        if (!flat) { const dx = i + 0.5 - gx; zt = z + lut[Math.min(N, (Math.sqrt(dx * dx + dy * dy) / Rc * N) | 0)]; }
        const s = S[o + i];
        if (s > zt) {
          const d = s - zt;
          removed += d;
          const inner = (i + 0.5 - gx) ** 2 + dy * dy <= in2;
          if (d > coll && (!rapid || inner)) coll = d;
          if (d > 0.02 && s - z > apLim) { overCells++; if (s - z > apMax) apMax = s - z; }
          if (s - z > flute + this.tol && s - z - flute > shank && inner) shank = s - z - flute;
          S[o + i] = zt;
        }
      }
    }
    if (mi1 >= 0) this.markDirty(mi0, j0, mi1, j1);
    this.removed += removed * h * h;
    if (overCells) { const A = this.ap; A.over += overCells * h * h; (A.kind ||= {})[kind] = (A.kind[kind] || 0) + overCells * h * h; if (apMax > A.max) { A.max = apMax; A.at = [+x.toFixed(2), +y.toFixed(2), +z.toFixed(2), kind]; } }
    if (kind === MOVE.RAPID && coll > this.tol) this.event('eilgang', x, y, z, coll);
    if (shank > 0.05) this.event('schaft', x, y, z, shank);
    return removed * h * h;
  }

  event(type, x, y, z, depth) {
    const ev = this.events;
    // gleiche Art in der Nähe zusammenfassen
    for (let q = Math.max(0, ev.length - 5); q < ev.length; q++) {
      const e = ev[q];
      if (e.type === type && e.op === this.opIndex && Math.hypot(e.x - x, e.y - y) < 2) { if (depth > e.depth) e.depth = depth; e.count++; return; }
    }
    if (ev.length < 500) ev.push({ type, x, y, z, depth, op: this.opIndex, move: this.moveIndex, count: 1 });
  }

  // Waagerechtes Segment: exakte Kapsel (Abstand zum Segment)
  capsule(x0, y0, x1, y1, z, kind) {
    const g = this.g, S = this.S, h = g.h, nx = g.nx;
    const ax = (x0 - g.x0) / h, ay = (y0 - g.y0) / h, bx = (x1 - g.x0) / h, by = (y1 - g.y0) / h;
    const Rc = this.Rc, R2 = Rc * Rc;
    const vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy;
    if (L2 < 1e-12) return this.stamp(x0, y0, z, kind);
    let j0 = Math.ceil(Math.min(ay, by) - Rc - 0.5), j1 = Math.floor(Math.max(ay, by) + Rc - 0.5);
    if (j0 < 0) j0 = 0; if (j1 > g.ny - 1) j1 = g.ny - 1;
    const L = Math.sqrt(L2), ux = vx / L, uy = vy / L;
    // Rechteck-Ecken
    const cx = [ax - uy * Rc, bx - uy * Rc, bx + uy * Rc, ax + uy * Rc];
    const cy = [ay + ux * Rc, by + ux * Rc, by - ux * Rc, ay - ux * Rc];
    let removed = 0, coll = 0, shank = 0, engCells = 0, overCells = 0, apMax = 0;
    const apLim = this.ap && kind !== MOVE.RAPID ? this.ap.limit : Infinity;
    const flute = this.prof.flute, lut = this.lut, N = this.lutN, flat = this.flat;
    const tolEng = 0.02, rapid = kind === MOVE.RAPID, in2 = Math.max(0.5, Rc - 0.75) ** 2;   // Eilgang: Randring zählt nicht (wie stamp)
    let mi0 = 1e9, mi1 = -1;
    for (let j = j0; j <= j1; j++) {
      const yc = j + 0.5;
      let lo = Infinity, hi = -Infinity;
      for (const [px, py] of [[ax, ay], [bx, by]]) {
        const dy = yc - py, w2 = R2 - dy * dy;
        if (w2 >= 0) { const w = Math.sqrt(w2); if (px - w < lo) lo = px - w; if (px + w > hi) hi = px + w; }
      }
      for (let e = 0; e < 4; e++) {
        const pxa = cx[e], pya = cy[e], pxb = cx[(e + 1) & 3], pyb = cy[(e + 1) & 3];
        if ((pya - yc) * (pyb - yc) <= 0 && pya !== pyb) {
          const xx = pxa + (yc - pya) / (pyb - pya) * (pxb - pxa);
          if (xx < lo) lo = xx; if (xx > hi) hi = xx;
        }
      }
      if (lo > hi) continue;
      let i0 = Math.ceil(lo - 0.5), i1 = Math.floor(hi - 0.5);
      if (i0 < 0) i0 = 0; if (i1 > nx - 1) i1 = nx - 1;
      if (i0 > i1) continue;
      if (i0 < mi0) mi0 = i0; if (i1 > mi1) mi1 = i1;
      const o = j * nx;
      for (let i = i0; i <= i1; i++) {
        let zt = z;
        if (!flat) {
          const px = i + 0.5 - ax, py = yc - ay;
          let t = (px * vx + py * vy) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
          const dx = px - t * vx, dy = py - t * vy;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d > Rc) continue;
          zt = z + lut[Math.min(N, (d / Rc * N) | 0)];
        }
        const s = S[o + i];
        if (s > zt) {
          const dd = s - zt;
          removed += dd;
          const sh = s - z > flute + this.tol && s - z - flute > shank;
          if ((dd > coll && rapid) || sh) {
            const px = i + 0.5 - ax, py = yc - ay; let t = (px * vx + py * vy) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t; const ex = px - t * vx, ey = py - t * vy;
            if (ex * ex + ey * ey <= in2) { if (dd > coll) coll = dd; if (sh) shank = s - z - flute; }
          } else if (dd > coll) coll = dd;
          if (dd > tolEng) { engCells++; if (s - z > apLim) { overCells++; if (s - z > apMax) apMax = s - z; } }
          S[o + i] = zt;
        }
      }
    }
    if (mi1 >= 0) this.markDirty(mi0, j0, mi1, j1);
    this.removed += removed * h * h;
    if (kind === MOVE.RAPID && coll > this.tol) this.event('eilgang', (x0 + x1) / 2, (y0 + y1) / 2, z, coll);
    if (shank > 0.05) this.event('schaft', x1, y1, z, shank);
    if (this.ap && kind !== MOVE.RAPID) {
      const A = this.ap; A.cutLen += L * h;
      if (overCells) { A.over += overCells * h * h; (A.kind ||= {})[kind] = (A.kind[kind] || 0) + overCells * h * h; if (overCells * h * h > 0.05) A.overLen += L * h; if (apMax > A.max) { A.max = apMax; A.at = [+x1.toFixed(2), +y1.toFixed(2), +z.toFixed(2), kind]; } }
    }
    if (this.eng && kind === MOVE.CUT && L * h >= 0.15) {
      // seitliche Zustellung ~ abgetragene Fläche / Weglänge (Endkappe abgezogen, grob)
      const ae = engCells * h * h / (L * h);
      const E = this.eng; E.n++; E.sum += ae; if (ae > E.max) { E.max = ae; E.at = [x1, y1, z]; }
      const b = Math.min(39, Math.floor(ae / (2 * this.R) * 40)); E.hist[b]++;
    }
    return removed * h * h;
  }

  segment(x0, y0, z0, x1, y1, z1, kind) {
    const dz = z1 - z0;
    const L = Math.hypot(x1 - x0, y1 - y0);
    if (Math.abs(dz) < 1e-6) return this.capsule(x0, y0, x1, y1, z1, kind);
    const h = this.g.h;
    if (L < h * 0.5) return this.stamp(dz < 0 ? x1 : x0, dz < 0 ? y1 : y0, Math.min(z0, z1), kind);
    // Stempelabstand: Rillen zwischen zwei Stempeln bleiben < 0,003 mm (s²/8R), mindestens 0,7 Zellen
    const n = Math.max(1, Math.ceil(L / this.stampStep));
    let r = 0;
    for (let s = 1; s <= n; s++) {
      const t = s / n;
      r += this.stamp(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z0 + dz * t, kind);
    }
    if (dz < 0) { /* Abwärts: Startpunkt muss nicht gestempelt werden (liegt höher) */ }
    return r;
  }

  // moves: Float64Array (STRIDE je Bewegung). Startposition = start [x,y,z]
  // Wegstatistik: Schnittweg mit/ohne Abtrag (Leerschnitt), Verbindungen, Eilgang (mm)
  enablePathStats() { this.ps = { cut: 0, air: 0, air0: 0, link: 0, rapid: 0, airRuns: 0, airKind: {} }; this._inAir = false; }

  // Viele Strecken auf einmal: seg = [x0, y0, z0, x1, y1, z1, Art] je Strecke, mi = Bewegungsnummer je Strecke (für die
  // Ereignisse, null: unverändert). Im Rechenkern (Rust) dieselbe Rechnung wie segment() der Reihe nach – dorthin geht
  // nur der betroffene Ausschnitt des Rohteils und wieder zurück. Liefert den Abtrag je Strecke (mm³).
  segments(seg, count, mi = null) {
    const out = new Float64Array(count);
    if (!kern || this.ap || count < 4 || !(this.S instanceof Float32Array)) {
      for (let q = 0, b = 0; q < count; q++, b += 7) { if (mi) this.moveIndex = mi[q]; out[q] = this.segment(seg[b], seg[b + 1], seg[b + 2], seg[b + 3], seg[b + 4], seg[b + 5], seg[b + 6]); }
      return out;
    }
    const K = kern, g = this.g, nx = g.nx, h = g.h, S = this.S;
    let xa = Infinity, xb = -Infinity, ya = Infinity, yb = -Infinity;
    for (let q = 0, b = 0; q < count; q++, b += 7) {
      const x0 = seg[b], y0 = seg[b + 1], x1 = seg[b + 3], y1 = seg[b + 4];
      if (x0 < xa) xa = x0; if (x0 > xb) xb = x0; if (x1 < xa) xa = x1; if (x1 > xb) xb = x1;
      if (y0 < ya) ya = y0; if (y0 > yb) yb = y0; if (y1 < ya) ya = y1; if (y1 > yb) yb = y1;
    }
    const i0 = Math.max(0, Math.floor((xa - g.x0) / h - this.Rc - 2)), i1 = Math.min(nx - 1, Math.ceil((xb - g.x0) / h + this.Rc + 2));
    const j0 = Math.max(0, Math.floor((ya - g.y0) / h - this.Rc - 2)), j1 = Math.min(g.ny - 1, Math.ceil((yb - g.y0) / h + this.Rc + 2));
    if (!(i0 <= i1 && j0 <= j1)) return out;
    const lutP = K.sim_cfg(nx, g.ny, g.x0, g.y0, h, this.Rc, this.flat ? 1 : 0, this.prof.flute, this.tol, this.stampStep, this.lutN);
    const segP = K.mem_alloc(count * 56), outP = K.mem_alloc(count * 8), engP = this.eng ? K.mem_alloc(count * 8) : 0;
    let buf = K.memory.buffer;
    new Float32Array(buf, lutP, this.lutN + 2).set(this.lut);
    let Sw = new Float32Array(buf, K.sim_s(), g.n);
    for (let j = j0; j <= j1; j++) Sw.set(S.subarray(j * nx + i0, j * nx + i1 + 1), j * nx + i0);
    new Float64Array(buf, segP, count * 7).set(seg.subarray ? seg.subarray(0, count * 7) : seg.slice(0, count * 7));
    const ne = K.sim_run(segP, count, outP, engP);
    buf = K.memory.buffer; Sw = new Float32Array(buf, K.sim_s(), g.n);
    out.set(new Float64Array(buf, outP, count));
    const d = new Float64Array(buf, K.sim_dirty(), 4);
    if (d[2] >= 0) {
      const a0 = d[0], b0 = d[1], a1 = d[2], b1 = d[3];
      for (let j = b0; j <= b1; j++) S.set(Sw.subarray(j * nx + a0, j * nx + a1 + 1), j * nx + a0);
      this.markDirty(a0, b0, a1, b1);
    }
    const ev = ne ? new Float64Array(buf, K.sim_ev(), ne * 6).slice() : null;
    const eng = engP ? new Float64Array(buf, engP, count).slice() : null;
    K.mem_free(segP, count * 56); K.mem_free(outP, count * 8); if (engP) K.mem_free(engP, count * 8);
    let sum = 0; for (let q = 0; q < count; q++) sum += out[q];
    this.removed += sum;
    for (let e = 0; e < ne; e++) {
      const b = e * 6;
      if (mi) this.moveIndex = mi[ev[b]];
      this.event(ev[b + 1] ? 'schaft' : 'eilgang', ev[b + 2], ev[b + 3], ev[b + 4], ev[b + 5]);
    }
    // Umschlingung wie in capsule(): seitliche Zustellung ~ abgetragene Fläche / Weglänge
    if (eng) for (let q = 0, b = 0; q < count; q++, b += 7) {
      if (eng[q] < 0 || seg[b + 6] !== MOVE.CUT) continue;
      const vx = (seg[b + 3] - g.x0) / h - (seg[b] - g.x0) / h, vy = (seg[b + 4] - g.y0) / h - (seg[b + 1] - g.y0) / h, L = Math.sqrt(vx * vx + vy * vy);
      if (L * h < 0.15) continue;
      const ae = eng[q] * h * h / (L * h), E = this.eng;
      E.n++; E.sum += ae; if (ae > E.max) { E.max = ae; E.at = [seg[b + 3], seg[b + 4], seg[b + 5]]; }
      E.hist[Math.min(39, Math.floor(ae / (2 * this.R) * 40))]++;
    }
    return out;
  }

  run(moves, start, i0 = 0, i1 = moves.length / STRIDE) {
    let px = start[0], py = start[1], pz = start[2];
    const P = this.ps;
    // alle Strecken auf einmal (Rechenkern), dann die Wegstatistik mit dem Abtrag je Strecke
    const cnt = i1 - i0, seg = new Float64Array(cnt * 7), mi = new Int32Array(cnt);
    let c = 0;
    for (let m = i0; m < i1; m++) {
      const o = m * STRIDE, kind = moves[o];
      if (kind !== MOVE.THREAD && kind !== MOVE.DWELL && kind !== MOVE.SPINDLE) {
        const b = c * 7;
        seg[b] = px; seg[b + 1] = py; seg[b + 2] = pz; seg[b + 3] = moves[o + 1]; seg[b + 4] = moves[o + 2]; seg[b + 5] = moves[o + 3]; seg[b + 6] = kind;
        mi[c++] = m;
      }
      px = moves[o + 1]; py = moves[o + 2]; pz = moves[o + 3];
    }
    const R = this.segments(seg, c, mi);
    if (P) {
      for (let q = 0; q < c; q++) {
        const b = q * 7, kind = seg[b + 6], r = R[q];
        this.moveIndex = mi[q];
        const qx = seg[b], qy = seg[b + 1], qz = seg[b + 2], x = seg[b + 3], y = seg[b + 4], z = seg[b + 5];
        const L = Math.hypot(x - qx, y - qy, z - qz);
        if (kind === MOVE.RAPID) P.rapid += L;
        else if (kind === MOVE.LINK) P.link += L;
        else if (kind === MOVE.CUT || kind === MOVE.RAMP || kind === MOVE.PLUNGE || kind === MOVE.LEAD) {
          P.cut += L;
          // Leerschnitt: weniger als 0,002 mm² Spanquerschnitt im Mittel
          const air = r < 0.002 * L;
          if (air) { P.air += L; P.airKind[kind] = (P.airKind[kind] || 0) + L; if (r === 0) P.air0 += L; if (!this._inAir && (P.airAt ||= []).length < 40) P.airAt.push([kind, +qx.toFixed(1), +qy.toFixed(1), +qz.toFixed(2), +x.toFixed(1), +y.toFixed(1), +z.toFixed(2), this.moveIndex]); if (!this._inAir && kind === MOVE.CUT) P.airRuns++; }
          this._inAir = air;
        }
      }
    }
    if (i1 > i0) this.moveIndex = i1 - 1;
    return [px, py, pz];
  }
}

// Rohmaterial für „nur Schlichten“ (Teil ist schon geschruppt): das 3D-Modell plus Aufmaß rundherum – seitlich um
// radial verbreitert, oben um axial erhöht. Unabhängig vom Rohteil der Einrichtung (z. B. Modell 40 mm, Aufmaß 0,1 →
// virtuell 40,2 mm, auch wenn das Rohteil genau so groß wie das Modell eingestellt ist). Abseits des Modells kein
// Material.
export function roughedStockFor(grid, Hc, S0, stock, radial, axial) {
  const rad = Math.max(0, +radial || 0), ax = Math.max(0, +axial || 0);
  // mindestens anderthalb Zellen: Ein Aufmaß unter einer Rasterzelle (z. B. 0,05 bei 0,06 mm Raster) verschwände sonst
  // ganz – das Schlichten fände an den Wänden kein Material und ließe sie aus
  const D = rad > 0 ? diskMax(Hc, grid.nx, grid.ny, Math.max(rad / grid.h, 1.5)) : Hc;
  const S = new Float32Array(grid.n);
  for (let k = 0; k < grid.n; k++) {
    if (D[k] > NEG / 2) S[k] = Math.max(D[k] + ax, stock.zmin);
    else S[k] = S0[k] <= NEG / 2 ? S0[k] : stock.zmin;
  }
  return S;
}
// Frei gedrehtes Rohteil (Typ 'solid': Quader oder Zylinder, Mitte c, Drehung R = Spalten sind die eigenen Achsen in
// Maschinenrichtung): Bereich [t0, t1] der senkrechten Linie durch (x, y), der im Körper liegt – oder null
export function solidSpan(st, x, y) {
  const R = st.R, px = x - st.c[0], py = y - st.c[1], pz = -st.c[2];
  let t0 = -Infinity, t1 = Infinity;
  // eigene Koordinate i entlang der Linie: a[i] + t·b[i]
  const a = [0, 1, 2].map(i => R[0][i] * px + R[1][i] * py + R[2][i] * pz), b = [R[2][0], R[2][1], R[2][2]];
  const slab = (i, h) => {
    if (Math.abs(b[i]) < 1e-12) { if (Math.abs(a[i]) > h) t0 = Infinity; return; }
    let u = (-h - a[i]) / b[i], v = (h - a[i]) / b[i]; if (u > v) [u, v] = [v, u];
    if (u > t0) t0 = u; if (v < t1) t1 = v;
  };
  if (st.shape === 'cyl') {
    slab(2, st.hl);
    // (a0 + t b0)² + (a1 + t b1)² <= r²
    const A = b[0] * b[0] + b[1] * b[1], B = 2 * (a[0] * b[0] + a[1] * b[1]), C = a[0] * a[0] + a[1] * a[1] - st.r * st.r;
    if (A < 1e-12) { if (C > 0) return null; }
    else {
      const D = B * B - 4 * A * C; if (D < 0) return null;
      const q = Math.sqrt(D), u = (-B - q) / (2 * A), v = (-B + q) / (2 * A);
      if (u > t0) t0 = u; if (v < t1) t1 = v;
    }
  } else { slab(0, st.h[0]); slab(1, st.h[1]); slab(2, st.h[2]); }
  return t0 <= t1 ? [t0, t1] : null;
}
// Frei gedrehtes Rohteil bauen: Mitte (cx, cy) von oben, Oberkante bei zTop; liefert auch den Quader drumherum
export function makeSolid(shape, dims, R, cx, cy, zTop) {
  const ext = (k) => shape === 'cyl'
    ? dims.hl * Math.abs(R[k][2]) + dims.r * Math.sqrt(Math.max(0, 1 - R[k][2] * R[k][2]))
    : Math.abs(R[k][0]) * dims.h[0] + Math.abs(R[k][1]) * dims.h[1] + Math.abs(R[k][2]) * dims.h[2];
  const ex = ext(0), ey = ext(1), ez = ext(2), cz = zTop - ez;
  return Object.assign({ type: 'solid', shape, R, c: [cx, cy, cz], xmin: cx - ex, xmax: cx + ex, ymin: cy - ey, ymax: cy + ey, zmin: cz - ez, zmax: zTop }, dims);
}
// Punkt im frei gedrehten Rohteil?
export function solidContains(st, x, y, z, tol = 1e-3) {
  const R = st.R, px = x - st.c[0], py = y - st.c[1], pz = z - st.c[2];
  const l = [0, 1, 2].map(i => R[0][i] * px + R[1][i] * py + R[2][i] * pz);
  if (st.shape === 'cyl') return Math.abs(l[2]) <= st.hl + tol && Math.hypot(l[0], l[1]) <= st.r + tol;
  return Math.abs(l[0]) <= st.h[0] + tol && Math.abs(l[1]) <= st.h[1] + tol && Math.abs(l[2]) <= st.h[2] + tol;
}

export function initialStock(grid, stock) {
  const S = new Float32Array(grid.n).fill(NEG);
  if (stock.type === 'solid') {
    for (let j = 0; j < grid.ny; j++) for (let i = 0; i < grid.nx; i++) {
      const sp = solidSpan(stock, grid.cx(i), grid.cy(j));
      if (sp) S[j * grid.nx + i] = sp[1];
    }
    return S;
  }
  for (let j = 0; j < grid.ny; j++) {
    const y = grid.cy(j);
    for (let i = 0; i < grid.nx; i++) {
      const x = grid.cx(i);
      let inside;
      if (stock.type === 'cyl') inside = Math.hypot(x - stock.cx, y - stock.cy) <= stock.r;
      else inside = x >= stock.xmin && x <= stock.xmax && y >= stock.ymin && y <= stock.ymax;
      if (!inside) continue;
      // liegendes Rundmaterial: gewölbte Oberseite
      if (stock.type === 'cylx' || stock.type === 'cyly') { const d = stock.type === 'cylx' ? y - stock.cy : x - stock.cx; S[j * grid.nx + i] = stock.zc + Math.sqrt(Math.max(0, stock.r * stock.r - d * d)); }
      else S[j * grid.nx + i] = stock.zmax;
    }
  }
  return S;
}

// Gleichmäßige Belastung (3-Achs): Bahn moves[from..to) im Höhenraster S abfahren (S wird dabei abgetragen) und je Stück von
// etwa 0,3 mm die Abtragsrate messen. Wo sie qMax (mm³/min) um mehr als 15 % übersteigt – Ecken, Ränder, Rest einer früheren
// Operation –, wird der Vorschub dort gesenkt. Ruhig statt zappelig: nur wenige feste Stufen, und schneller wird es erst
// wieder, wenn die höhere Stufe mindestens minUp mm lang gilt (sonst bleibt der Fräser auf der langsameren – kein Wechsel
// alle paar Zehntel). Bremsen geschieht immer sofort. Eilgang und Eintauchen bleiben.
// Liefert die neuen Bewegungen von from bis to und Weg, kleinsten Anteil und Mehrzeit (min) der Absenkung.
const LOAD_LEVELS = [1, 0.9, 0.8, 0.7, 0.55, 0.4, 0.3, 0.2, 0.12];
// airF > 0: Stücke, die nachweislich durch Luft gehen (kein Abtrag auf mindestens airMin mm, airMargin mm Abstand vor und
// nach dem Material), laufen mit airF statt mit dem Schnittvorschub. airSliver > 0: Als Luft zählt auch, wo die Abtragsrate
// mit airF höchstens airSliver × qMax erreicht (hauchdünne Reste, z. B. Tangente am runden Rohteil). airContact (mm) > 0: Als
// Luft zählt nur, was mindestens so weit von jeder Fläche entfernt ist – ein Leerdurchgang oder eine Bahn an schon fertiger
// Fläche trägt in der Simulation nichts ab, soll aber langsam bleiben.
export function limitLoad3(grid, S, moves, prof, qMax, { chunk = 0.3, fMin = 0.05, from = 0, to = moves.length / STRIDE, minUp = Math.max(2, 0.7 * prof.R), airF = 0, airMin = 5, airMargin = 1, airSliver = 0, airContact = 0 } = {}) {
  const st = { len: 0, worst: 1, addMin: 0, changes: 0, airLen: 0, airSaved: 0 }, out = [];
  const sim = new StockSim(grid, S, prof), lin = Math.min(chunk / 3, Math.max(grid.h, 0.05));
  chunk = Math.max(chunk, 3 * grid.h);   // grobes Raster: über mehr Weg messen (sonst Rasterrauschen)
  const k0 = Math.max(0, from - 1);
  let px = moves[k0 * STRIDE + 1], py = moves[k0 * STRIDE + 2], pz = moves[k0 * STRIDE + 3];
  // 1) abfahren und je Stück messen: items = Bewegungen; begrenzbare mit Stücken [u, Anteil nötig, Länge].
  // Erst alle Strecken sammeln, dann auf einmal abtragen (Rechenkern), dann je Stück auswerten – gleiche Reihenfolge.
  const items = [], seg = [];
  for (let k = from; k < to; k++) {
    const o = k * STRIDE, t = moves[o], x = moves[o + 1], y = moves[o + 2], z = moves[o + 3], f = moves[o + 4];
    if (t === MOVE.DWELL || t === MOVE.SPINDLE || t === MOVE.THREAD) { items.push({ o, lim: false }); if (t === MOVE.THREAD) { px = x; py = y; pz = z; } continue; }
    const L = Math.hypot(x - px, y - py, z - pz);
    const lim = (qMax > 0 || airF > 0) && k > 0 && f > 0 && (t === MOVE.CUT || t === MOVE.LINK || t === MOVE.LEAD || t === MOVE.RAMP);
    if (!lim) { seg.push(px, py, pz, x, y, z, t); items.push({ o, lim: false }); px = x; py = y; pz = z; continue; }
    const n = Math.max(1, Math.ceil(L / lin)), s0 = seg.length / 7;
    let qx = px, qy = py, qz = pz;
    // waagerecht: je Messstück eine Strecke (der Fräser überstreicht dieselbe Fläche wie mit den Teilstücken, gleicher
    // Abtrag); sonst je Teilstück (Rampen werden gestempelt)
    const flat = Math.abs(z - pz) < 1e-6;
    let cl = 0;
    for (let s2 = 1; s2 <= n; s2++) {
      const u = s2 / n, xs = px + (x - px) * u, ys = py + (y - py) * u, zs = pz + (z - pz) * u;
      cl += L / n;
      if (!flat || cl >= chunk || s2 === n) { seg.push(qx, qy, qz, xs, ys, zs, t); qx = xs; qy = ys; qz = zs; }
      if (cl >= chunk || s2 === n) cl = 0;
    }
    items.push({ o, lim: true, px, py, pz, x, y, z, L, n, s0, t, f, flat });
    px = x; py = y; pz = z;
  }
  const dvs = sim.segments(Float64Array.from(seg), seg.length / 7);
  // Fräserkreis (+ airContact + 1 Zelle) an (x, y, z): steht dort Rohteil höher als airContact unter der Spitze? Geprüft am Stand nach der Bahn –
  // fertige Wände und Böden stehen dann noch, Abgetragenes hat die Messung des Abtrags schon erfasst.
  const touches = (x, y, z) => {
    const gx = (x - grid.x0) / grid.h, gy = (y - grid.y0) / grid.h, rc = (prof.R + airContact) / grid.h + 1, r2 = rc * rc, zt = z - airContact;
    for (let j = Math.max(0, Math.ceil(gy - rc - 0.5)); j <= Math.min(grid.ny - 1, Math.floor(gy + rc - 0.5)); j++) {
      const dy = j + 0.5 - gy, w = Math.sqrt(Math.max(0, r2 - dy * dy)), o = j * grid.nx;
      for (let i = Math.max(0, Math.ceil(gx - w - 0.5)); i <= Math.min(grid.nx - 1, Math.floor(gx + w - 0.5)); i++) if (S[o + i] > zt) return true;
    }
    return false;
  };
  for (const it of items) {
    if (!it.lim) continue;
    const { L, n, s0, t, f, flat } = it, cuts = [];
    let dv = 0, cl = 0, q = s0;
    for (let s2 = 1; s2 <= n; s2++) {
      const u = s2 / n;
      cl += L / n;
      if (!flat || cl >= chunk || s2 === n) dv += dvs[q++];
      if (cl >= chunk || s2 === n) {
        cuts.push([u, qMax > 0 && cl > 1e-3 && dv > 1e-9 ? qMax * cl / (dv * f) : 1, cl]);
        const cc = cuts[cuts.length - 1];
        cc.air = t === MOVE.CUT && (dv < 1e-4 * Math.max(cl, 0.05) || (airF > 0 && airSliver > 0 && qMax > 0 && dv * airF <= airSliver * qMax * cl));
        if (cc.air && airContact && touches(it.px + (it.x - it.px) * u, it.py + (it.y - it.py) * u, it.pz + (it.z - it.pz) * u)) cc.air = false;
        cc.f = f; dv = 0; cl = 0;
      }
    }
    it.cuts = cuts;
  }
  // 2) je zusammenhängendem Stück Bahn: Stufe je Stück, dann kurze schnellere Stücke zwischen langsameren auffüllen
  const level = (need) => { if (need >= 0.87) return 1; for (const l of LOAD_LEVELS) if (l <= need) return Math.max(fMin, l); return fMin; };
  let i = 0;
  while (i < items.length) {
    if (!items[i].lim) { i++; continue; }
    let j = i; const C = [];
    while (j < items.length && items[j].lim) { for (const c of items[j].cuts) { if (c[1] < st.worst) st.worst = c[1]; c.push(level(c[1])); C.push(c); } j++; }
    // Läufe gleicher Stufe; ein Lauf, der schneller ist als beide Nachbarn und kürzer als minUp, bekommt die schnellere
    // der beiden Nachbarstufen (wiederholen, bis nichts mehr passt)
    for (let pass = 0; pass < 8; pass++) {
      const runs = []; let q = 0;
      while (q < C.length) { let r = q, len = 0; while (r < C.length && C[r][3] === C[q][3]) { len += C[r][2]; r++; } runs.push([q, r, C[q][3], len]); q = r; }
      let changed = false;
      for (let k = 0; k < runs.length; k++) {
        const [q0, q1, lv, len] = runs[k], L = k > 0 ? runs[k - 1][2] : null, R2 = k + 1 < runs.length ? runs[k + 1][2] : null;
        if (len >= minUp || (L === null && R2 === null)) continue;
        const lower = [L, R2].filter(v => v !== null && v < lv);
        if (lower.length < (L === null || R2 === null ? 1 : 2)) continue;   // nur echte Spitzen (am Rand: eine Seite genügt)
        const to2 = Math.max(...lower);
        for (let u = q0; u < q1; u++) C[u][3] = to2;
        runs[k][2] = to2; changed = true;
      }
      if (!changed) break;
    }
    // Luft: lange Stücke ohne Abtrag schneller, mit Abstand zum Material an beiden Enden
    if (airF > 0) {
      let q = 0;
      while (q < C.length) {
        if (!C[q].air) { q++; continue; }
        let r = q, len = 0; while (r < C.length && C[r].air) { len += C[r][2]; r++; }
        if (len >= airMin) {
          let d = 0;
          for (let u = q; u < r; u++) {
            const a = d, b = len - d - C[u][2]; d += C[u][2];
            if (a >= airMargin && b >= airMargin && airF > C[u].f * 1.05) { const lv = airF / C[u].f; st.airLen += C[u][2]; st.airSaved += C[u][2] / C[u].f - C[u][2] / airF; C[u][3] = lv; }
          }
        }
        q = r;
      }
    }
    i = j;
  }
  // 3) ausgeben: gleiche Stufen zusammenfassen
  let lastF = null;
  for (const it of items) {
    const o = it.o, t = moves[o], f = moves[o + 4];
    if (!it.lim) { for (let q = 0; q < STRIDE; q++) out.push(moves[o + q]); continue; }
    const x = moves[o + 1], y = moves[o + 2], z = moves[o + 3], cuts = it.cuts;
    for (let c2 = 0; c2 < cuts.length; c2++) {
      const c = cuts[c2], fv = c[3] * f;
      if (c[3] < 1) { st.len += c[2]; st.addMin += c[2] / fv - c[2] / f; }
      if (c2 + 1 < cuts.length && cuts[c2 + 1][3] === c[3]) continue;
      const u = c[0];
      out.push(t, it.px + (x - it.px) * u, it.py + (y - it.py) * u, it.pz + (z - it.pz) * u, fv);
      if (t === MOVE.CUT) { if (lastF !== null && Math.abs(fv - lastF) > 1e-6) st.changes++; lastF = fv; }
    }
  }
  return Object.assign({ moves: out, events: sim.events }, st);
}
