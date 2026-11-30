// Mehrere Teile in einem Rohteil anordnen (Einrichtung → Mehrere Teile, „nur das Modell“): Versatz zwischen den Teilen
// aus dem echten Umriss von oben (nicht aus dem umgebenden Rechteck), wahlweise jedes zweite Teil um 180° gedreht
// (dreht um die Mitte seines Rechtecks – so rücken z. B. Teile mit breitem Kopf und schmalem Schaft Kopf an Fuß).
//
// Umriss als Streifen-Profil: Das Modell wird quer zur Richtung in n gleich breite Streifen geteilt; je Streifen die
// kleinste und größte Lage in Richtung (jedes Dreieck exakt auf den Streifen zugeschnitten). Der Abstand zweier
// Streifen gilt als ihr kleinster möglicher Abstand – das Ergebnis ist eher etwas größer als nötig, nie kleiner.

// Profil in Richtung ax (0 = X: Streifen entlang Y; 1 = Y: Streifen entlang X)
export function footprint(pos, ax, maxBands = 800, minBand = 0.02) {
  const u = ax, v = 1 - ax;   // u = Richtung, v = quer dazu (Streifen)
  let v0 = Infinity, v1 = -Infinity, u0 = Infinity, u1 = -Infinity;
  for (let i = 0; i < pos.length; i += 3) { const a = pos[i + u], b = pos[i + v]; if (b < v0) v0 = b; if (b > v1) v1 = b; if (a < u0) u0 = a; if (a > u1) u1 = a; }
  const H = Math.max(1e-6, v1 - v0), n = Math.max(1, Math.min(maxBands, Math.ceil(H / minBand))), b = H / n;
  const lo = new Float64Array(n).fill(Infinity), hi = new Float64Array(n).fill(-Infinity);
  const P = [], Q = [];
  for (let t = 0; t < pos.length; t += 9) {
    const tri = [[pos[t + u], pos[t + v]], [pos[t + 3 + u], pos[t + 3 + v]], [pos[t + 6 + u], pos[t + 6 + v]]];
    const tv0 = Math.min(tri[0][1], tri[1][1], tri[2][1]), tv1 = Math.max(tri[0][1], tri[1][1], tri[2][1]);
    const k0 = Math.max(0, Math.min(n - 1, Math.floor((tv0 - v0) / b))), k1 = Math.max(0, Math.min(n - 1, Math.floor((tv1 - v0) / b)));
    for (let k = k0; k <= k1; k++) {
      const s0 = v0 + k * b, s1 = s0 + b;
      // Dreieck auf den Streifen s0 ≤ v ≤ s1 zuschneiden (Sutherland–Hodgman, zwei Halbebenen)
      P.length = 0; for (const p of tri) P.push(p);
      for (const [lim, keep] of [[s0, 1], [s1, -1]]) {
        Q.length = 0;
        for (let i = 0; i < P.length; i++) {
          const A = P[i], B = P[(i + 1) % P.length], ia = (A[1] - lim) * keep >= 0, ib = (B[1] - lim) * keep >= 0;
          if (ia) Q.push(A);
          if (ia !== ib) { const f = (lim - A[1]) / (B[1] - A[1]); Q.push([A[0] + f * (B[0] - A[0]), lim]); }
        }
        P.length = 0; for (const p of Q) P.push(p);
        if (!P.length) break;
      }
      for (const p of P) { if (p[0] < lo[k]) lo[k] = p[0]; if (p[0] > hi[k]) hi[k] = p[0]; }
    }
  }
  return { n, b, v0, v1, u0, u1, lo, hi };
}
// dasselbe Profil, um 180° um die Mitte des Rechtecks gedreht (Streifen k → n−1−k, Lage gespiegelt)
export function rotated(F) {
  const c2 = F.u0 + F.u1, lo = new Float64Array(F.n), hi = new Float64Array(F.n);
  for (let k = 0; k < F.n; k++) { const m = F.n - 1 - k; lo[m] = F.hi[k] === -Infinity ? Infinity : c2 - F.hi[k]; hi[m] = F.lo[k] === Infinity ? -Infinity : c2 - F.lo[k]; }
  return Object.assign({}, F, { lo, hi });
}
// kleinster Versatz in Richtung, damit Teil R (quer um dv verschoben) mindestens gap von Teil L entfernt bleibt;
// -Infinity: die beiden kommen sich quer gar nicht nahe
export function needOffset(L, R, dv, gap) {
  const n = L.n, b = L.b, g = Math.max(0, gap);
  let need = -Infinity;
  for (let k = 0; k < n; k++) {
    if (L.hi[k] === -Infinity) continue;
    const m0 = Math.max(0, Math.floor(k + (-dv - g - b) / b) - 1), m1 = Math.min(n - 1, Math.ceil(k + (-dv + g + b) / b) + 1);
    for (let m = m0; m <= m1; m++) {
      if (R.lo[m] === Infinity) continue;
      const d = Math.max(0, Math.abs((m - k) * b + dv) - b);   // kleinster Querabstand der beiden Streifen
      if (d > g || (g === 0 && Math.abs((m - k) * b + dv) >= b)) continue;
      const v = L.hi[k] - R.lo[m] + Math.sqrt(Math.max(0, g * g - d * d));
      if (v > need) need = v;
    }
  }
  return need;
}
// gedreht? flip: 'none' | 'x' (jede zweite Spalte) | 'y' (jede zweite Reihe) | 'xy' (schachbrettartig)
export function flipped(flip, i, j) { return flip === 'x' ? i % 2 === 1 : flip === 'y' ? j % 2 === 1 : flip === 'xy' ? (i + j) % 2 === 1 : false; }

// Profile eines Netzes (beide Richtungen, ungedreht und gedreht)
export function profiles(pos) {
  const X = footprint(pos, 0), Y = footprint(pos, 1);
  return { X: [X, rotated(X)], Y: [Y, rotated(Y)] };
}
const up3 = (v) => Math.ceil(v * 1000 - 1e-6) / 1000;
// Versatz je Teil [px, py] für Abstand gapX/gapY (kürzester Abstand der Umrisse), Anzahl nx/ny und Drehung
export function arrangePitch(pr, { gapX = 0, gapY = 0, nx = 2, ny = 2, flip = 'none' } = {}) {
  const pairs = (di, dj) => { const s = new Set(); for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) s.add(+flipped(flip, i, j) + ',' + +flipped(flip, i + di, j + dj)); return [...s].map(t => t.split(',').map(Number)); };
  const along = (P, gap, list, dv = 0) => Math.max(...list.map(([a, c]) => needOffset(P[a], P[c], dv, gap)));
  let px = nx > 1 ? along(pr.X, gapX, pairs(1, 0)) : 0, py = ny > 1 ? along(pr.Y, gapY, pairs(0, 1)) : 0;
  px = Math.max(0, px); py = Math.max(0, py);
  if (nx > 1 && ny > 1) {
    // schräg benachbarte Teile: falls sie sich zu nahe kommen, die Reihen weiter auseinander
    const gd = Math.min(gapX, gapY), diag = [];
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { diag.push([+flipped(flip, i, j), +flipped(flip, i + 1, j + 1), 1]); diag.push([+flipped(flip, i, j + 1), +flipped(flip, i + 1, j), -1]); }
    const step = pr.X[0].b;
    for (let it = 0; it < 4000 && diag.some(([a, c, s]) => needOffset(pr.X[a], pr.X[c], s * py, gd) > px + 1e-9); it++) py += step;
  }
  return [nx > 1 ? up3(px) : 0, ny > 1 ? up3(py) : 0];
}
// Abstand (gap) in Richtung ax, bei dem der Versatz höchstens target ist (größter solcher Abstand); null: passt nicht
export function gapForPitch(pr, cfg, ax, target) {
  const key = ax ? 'gapY' : 'gapX', pitch = (g) => arrangePitch(pr, Object.assign({}, cfg, { [key]: g }))[ax];
  if (pitch(0) > target + 1e-9) return null;
  let a = 0, b = Math.max(1, target);
  while (pitch(b) <= target + 1e-9 && b < 1e5) b *= 2;
  for (let it = 0; it < 50; it++) { const m = (a + b) / 2; if (pitch(m) <= target + 1e-9) a = m; else b = m; }
  return a;
}
