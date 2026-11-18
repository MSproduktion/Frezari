// Werkzeugweg-Speicher: je Bewegung [Art, X, Y, Z, Vorschub]

export const STRIDE = 5;
// THREAD: Gewindefräsen (seitlicher Hinterschnitt, im Höhenraster nicht darstellbar)
// DWELL: Verweilzeit (Vorschubfeld = Sekunden, Position unverändert)
// SPINDLE: Drehzahlwechsel innerhalb der Operation (Vorschubfeld = U/min, Position unverändert)
export const MOVE = { RAPID: 0, CUT: 1, PLUNGE: 2, RAMP: 3, LINK: 4, LEAD: 5, THREAD: 6, DWELL: 7, SPINDLE: 8 };
export const MOVE_NAMES = ['Eilgang', 'Schnitt', 'Eintauchen', 'Rampe/Helix', 'Verbindung', 'An-/Abfahren', 'Gewinde', 'Verweilen', 'Drehzahl'];

// 4-Achs: Weg der Werkzeugspitze am Teil (im Teilrahmen, A in Grad) von Lage 0 nach Lage 1 – so schnell fährt die Schneide
// am Material. Nicht einfach XYZ-Weg und Bogen addieren: Folgt der Fräser der drehenden Fläche, heben sich beide teils auf.
// rMin (Fräserradius): Näher an der Drehachse schneidet der Fräserrand – dort zählt der Punkt im Abstand rMin.
export function partDist(x0, y0, z0, a0, x1, y1, z1, a1, rMin = 0) {
  const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / 2));
  let d = 0, qx = x0, qy = 0, qz = 0;
  for (let s = 0; s <= n; s++) {
    const u = s / n, x = x0 + (x1 - x0) * u, r = (a0 + (a1 - a0) * u) * Math.PI / 180;
    let y = y0 + (y1 - y0) * u, z = z0 + (z1 - z0) * u;
    const rr = Math.hypot(y, z); if (rr < rMin) { if (rr < 1e-9) { y = 0; z = rMin; } else { y *= rMin / rr; z *= rMin / rr; } }
    const c = Math.cos(r), sn = Math.sin(r), py = y * c + z * sn, pz = -y * sn + z * c;
    if (s) d += Math.hypot(x - qx, py - qy, pz - qz);
    qx = x; qy = py; qz = pz;
  }
  return d;
}

export class PathBuilder {
  constructor() { this.buf = new Float64Array(STRIDE * 4096); this.n = 0; this.x = NaN; this.y = NaN; this.z = NaN; }
  _grow() { const b = new Float64Array(this.buf.length * 2); b.set(this.buf); this.buf = b; }
  push(type, x, y, z, f = 0) {
    if (type !== MOVE.DWELL && type !== MOVE.SPINDLE && Math.abs(x - this.x) < 1e-6 && Math.abs(y - this.y) < 1e-6 && Math.abs(z - this.z) < 1e-6) return;
    if ((this.n + 1) * STRIDE > this.buf.length) this._grow();
    const o = this.n * STRIDE;
    this.buf[o] = type; this.buf[o + 1] = x; this.buf[o + 2] = y; this.buf[o + 3] = z; this.buf[o + 4] = f;
    this.n++; this.x = x; this.y = y; this.z = z;
  }
  rapid(x, y, z) { this.push(MOVE.RAPID, x, y, z, 0); }
  get pos() { return [this.x, this.y, this.z]; }
  get hasPos() { return !Number.isNaN(this.x); }
  result() { return this.buf.slice(0, this.n * STRIDE); }
}

// Weglänge und Laufzeit (min) schätzen
export function pathStats(moves, rapidFeed = 3000, start = null) {
  let px = start ? start[0] : NaN, py = start ? start[1] : NaN, pz = start ? start[2] : NaN;
  let len = { rapid: 0, cut: 0 }, time = 0;
  let zmin = Infinity, zmax = -Infinity, xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
  for (let o = 0; o < moves.length; o += STRIDE) {
    const t = moves[o], x = moves[o + 1], y = moves[o + 2], z = moves[o + 3], f = moves[o + 4];
    if (!Number.isNaN(px)) {
      const d = Math.hypot(x - px, y - py, z - pz);
      if (t === MOVE.DWELL) time += f / 60;
      else if (t === MOVE.SPINDLE) { /* nur Drehzahl */ }
      else if (t === MOVE.RAPID) { len.rapid += d; time += d / rapidFeed; }
      else { len.cut += d; time += d / Math.max(1, f); }
    }
    px = x; py = y; pz = z;
    if (z < zmin) zmin = z; if (z > zmax) zmax = z;
    if (x < xmin) xmin = x; if (x > xmax) xmax = x;
    if (y < ymin) ymin = y; if (y > ymax) ymax = y;
  }
  return { length: len, timeMin: time * 1.1, box: [xmin, ymin, zmin, xmax, ymax, zmax], count: moves.length / STRIDE };
}

// Douglas-Peucker für 2D/3D-Polylinien (flaches Array mit dim Werten je Punkt)
export function simplify(pts, dim, tol) {
  const n = pts.length / dim;
  if (n <= 2) return pts;
  const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  const t2 = tol * tol;
  while (stack.length) {
    const [a, b] = stack.pop();
    let best = -1, bd = t2;
    const ax = pts[a * dim], ay = pts[a * dim + 1], az = dim > 2 ? pts[a * dim + 2] : 0;
    const bx = pts[b * dim], by = pts[b * dim + 1], bz = dim > 2 ? pts[b * dim + 2] : 0;
    const vx = bx - ax, vy = by - ay, vz = bz - az, L2 = vx * vx + vy * vy + vz * vz;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i * dim] - ax, py = pts[i * dim + 1] - ay, pz = dim > 2 ? pts[i * dim + 2] - az : 0;
      let t = L2 > 0 ? (px * vx + py * vy + pz * vz) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = px - t * vx, dy = py - t * vy, dz = pz - t * vz;
      const d = dx * dx + dy * dy + dz * dz;
      if (d > bd) { bd = d; best = i; }
    }
    if (best >= 0) { keep[best] = 1; stack.push([a, best], [best, b]); }
  }
  let c = 0; for (let i = 0; i < n; i++) c += keep[i];
  const out = new Float64Array(c * dim);
  let w = 0;
  for (let i = 0; i < n; i++) if (keep[i]) { for (let d = 0; d < dim; d++) out[w * dim + d] = pts[i * dim + d]; w++; }
  return out;
}

// Bahn (2D, flaches Array) in Kreisbögen und Geraden zerlegen – Abweichung von den Punkten höchstens tol – und die Bögen
// fein abtasten (Sehnenfehler höchstens sag). Die Bahn wird rund statt eckig, und der Postprozessor erkennt die Bögen
// genau (G2/G3 statt vieler kurzer G1). ok(x, y): Punkt zulässig; ein Bogen mit unzulässigem Punkt wird nicht verwendet.
export function arcPath(pts, tol, sag, ok = null) {
  const n = pts.length / 2;
  if (n < 2) return pts;
  // Bögen werden fein abgetastet (Sehnenfehler sag): die Anpassung selbst darf nur tol − sag abweichen
  const ftol = Math.max(0.5 * tol, tol - sag);
  const X = (k) => pts[2 * k], Y = (k) => pts[2 * k + 1];
  // Kreis durch Anfang, Mitte, Ende (Mittelpunkt auf der Mittelsenkrechten von Anfang/Ende); alle Punkte im Band ±tol,
  // Winkel gleichsinnig fortschreitend
  const fit = (i, j) => {
    const m = (i + j) >> 1, ax = X(i), ay = Y(i), bx = X(m), by = Y(m), cx = X(j), cy = Y(j);
    const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    if (Math.abs(d) < 1e-12) return null;
    let ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
    let uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
    const mx = (ax + cx) / 2, my = (ay + cy) / 2, ex = cx - ax, ey = cy - ay, el = Math.hypot(ex, ey);
    if (el > 1e-9) { const nx = -ey / el, ny = ex / el, t = (ux - mx) * nx + (uy - my) * ny; ux = mx + nx * t; uy = my + ny * t; }
    const r = Math.hypot(ax - ux, ay - uy);
    if (!(r > ftol) || r > 1e6 * ftol) return null;
    const dir = Math.sign((bx - ax) * (cy - by) - (by - ay) * (cx - bx)) || 1;
    let prev = Math.atan2(ay - uy, ax - ux), sweep = 0;
    for (let k = i + 1; k <= j; k++) {
      if (Math.abs(Math.hypot(X(k) - ux, Y(k) - uy) - r) > ftol) return null;
      const a = Math.atan2(Y(k) - uy, X(k) - ux);
      let da = a - prev; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
      if (da * dir < -1e-9) return null;
      sweep += da; prev = a;
    }
    if (Math.abs(sweep) > 2 * Math.PI - 0.05) return null;
    return { ux, uy, r, a0: Math.atan2(ay - uy, ax - ux), sweep };
  };
  const out = [X(0), Y(0)];
  // Punkte ohne Bogen (beginnen mit dem letzten ausgegebenen Punkt): als Gerade(n) vereinfacht ausgeben
  let rest = [X(0), Y(0)];
  // Vereinfachen nur, wo die neue Sehne zulässig bleibt (an einer Außenrundung schnitte sie sonst bis tol ins Modell)
  const chordOk = (ax, ay, bx, by) => {
    if (!ok) return true;
    const L = Math.hypot(bx - ax, by - ay), k = Math.max(2, Math.ceil(L / Math.max(sag * 20, 1e-3)));
    for (let q = 1; q < k; q++) if (!ok(ax + (bx - ax) * q / k, ay + (by - ay) * q / k)) return false;
    return true;
  };
  const flushRest = () => {
    if (rest.length <= 2) return;
    const R = Float64Array.from(rest), s = simplify(R, 2, ftol);
    // jede Sehne der Vereinfachung prüfen; sonst die Originalpunkte dazwischen behalten
    let j = 0;
    for (let q = 2; q < s.length; q += 2) {
      let e = j + 1; while (e < R.length / 2 && (R[2 * e] !== s[q] || R[2 * e + 1] !== s[q + 1])) e++;
      if (e - j > 1 && !chordOk(R[2 * j], R[2 * j + 1], R[2 * e], R[2 * e + 1])) for (let t = j + 1; t < e; t++) out.push(R[2 * t], R[2 * t + 1]);
      out.push(s[q], s[q + 1]); j = e;
    }
  };
  let i = 0;
  while (i < n - 1) {
    // längsten Bogen ab i suchen: Länge verdoppeln, dann eingrenzen
    let good = -1, gc = null, lo = i + 4;
    if (lo <= n - 1 && (gc = fit(i, lo))) {
      good = lo; let step = 4;
      while (good + step <= n - 1) { const c = fit(i, good + step); if (!c) break; good += step; gc = c; step *= 2; }
      let a = good, b = Math.min(n - 1, good + step);
      while (b - a > 1) { const m = (a + b) >> 1, c = fit(i, m); if (c) { a = m; gc = c; } else b = m; }
      good = a;
    }
    if (good < 0) { rest.push(X(i + 1), Y(i + 1)); i++; continue; }
    const { ux, uy, r, a0, sweep } = gc;
    // fast gerade (Pfeilhöhe des ganzen Bogens unter sag): nur der Endpunkt
    const sagAll = r * (1 - Math.cos(Math.min(Math.PI, Math.abs(sweep)) / 2));
    const dA = Math.min(0.2, 2 * Math.acos(Math.max(-1, 1 - Math.min(1, sag / r)))), m = sagAll <= sag ? 1 : Math.max(2, Math.ceil(Math.abs(sweep) / dA));
    const arc = [];
    let okArc = true;
    for (let s = 1; s < m; s++) { const a = a0 + sweep * s / m, x = ux + r * Math.cos(a), y = uy + r * Math.sin(a); if (ok && !ok(x, y)) { okArc = false; break; } arc.push(x, y); }
    // auch die Sehnen dazwischen (bei fast geraden Stücken eine einzige lange Sehne) müssen zulässig sein
    if (okArc && ok) { let px = X(i), py = Y(i); for (let s = 0; s < arc.length + 2 && okArc; s += 2) { const qx = s < arc.length ? arc[s] : X(good), qy = s < arc.length ? arc[s + 1] : Y(good); if (!chordOk(px, py, qx, qy)) okArc = false; px = qx; py = qy; } }
    if (!okArc) { for (let k = i + 1; k <= good; k++) rest.push(X(k), Y(k)); i = good; continue; }
    flushRest();   // Gerade(n) bis zum Bogenanfang (rest endet immer mit Punkt i)
    for (const v of arc) out.push(v);
    out.push(X(good), Y(good));
    rest = [X(good), Y(good)];
    i = good;
  }
  flushRest();
  return Float64Array.from(out);
}
