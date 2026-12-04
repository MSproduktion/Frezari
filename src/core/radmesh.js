// Bild des 4-Achs-Rohteils (Simulation, Prüfung) aus der Rohteil-Karte RadMap – mit Lücken (seit 04.12.2026).
// Je Strahl (Scheibe x, Winkel θ) liegt Material auf [0, G0] und [G1, R] (ohne Lücke [0, R]). Früher zeigte das Bild nur
// R: Eine Wand, die nicht auf die Drehachse zeigt (z. B. senkrechte Taschenwand beim Schruppen 3+1), steckt aber in der
// Lücke (Strahl läuft durch die Tasche und trifft die Wand bei G1) – im Bild erschien eine Schräge vom Taschenboden zur
// Oberkante. Jetzt: geschlossene Oberfläche („Surface Nets“) im Raster Spalte × Winkel × Radius; Durchgänge entlang des
// Strahls liegen exakt auf R, G0, G1, quer dazu in der Mitte zwischen zwei Spalten.
// Spalten: Block aus fi Scheiben × fj Strahlen; R = größter Wert im Block, Lücke = Schnitt der Lücken (im Zweifel mehr
// Material zeigen). Gebaut wird in Abschnitten aus CH Spalten entlang X; nur geänderte Abschnitte neu.

export const CH = 16, NS = 8;   // Spalten je Abschnitt

// Spalten der Karte (na × nb): xs = X der Spaltenmitte, R je Spalte, Lücken: GN Anzahl, GA Paare (KC je Spalte, aufsteigend).
// Mit prev und xr = [xa, xb]: nur die Spalten in diesem X-Bereich neu, der Rest aus prev (Abspielen: nur dort hat der
// Fräser etwas geändert); ra = neu berechnete Spalten für changedChunks.
// mk(Typ, n): Felder anlegen (gemeinsamer Speicher, damit die Hilfs-Worker die Abschnitte bauen können)
export function radColumns(map, fi = 1, fj = 1, prev = null, xr = null, mk = (T, n) => new T(n)) {
  const na = Math.ceil(map.nx / fi), nb = Math.ceil(map.nth / fj), nth = map.nth, KC = map.GX ? map.K : 1;
  const part = !!(prev && xr && prev.na === na && prev.nb === nb && prev.fi === fi && prev.fj === fj && prev.KC === KC);
  const xs = part ? prev.xs : new Float64Array(na);
  const R = mk(Float32Array, na * nb), GN = mk(Uint8Array, na * nb), GA = mk(Float32Array, na * nb * 2 * KC);
  if (part) { R.set(prev.R); GN.set(prev.GN); GA.set(prev.GA); }
  const cur = new Float64Array(2 * KC + 2), ray = new Float64Array(2 * KC + 2), tmp = new Float64Array(4 * KC * KC + 4);
  let A0 = 0, A1 = na;
  if (part) { A0 = Math.max(0, Math.floor((xr[0] - map.x0) / map.dx / fi) - 1); A1 = Math.min(na, Math.ceil((xr[1] - map.x0) / map.dx / fi) + 1); if (A1 < A0) A1 = A0; }
  for (let a = A0; a < A1; a++) {
    const i0 = a * fi, i1 = Math.min(map.nx, i0 + fi);
    xs[a] = map.x0 + (i0 + i1) * 0.5 * map.dx;
    for (let b = 0; b < nb; b++) {
      const j0 = b * fj, j1 = Math.min(nth, j0 + fj);
      let r = 0, nc = -1;   // nc: Lücken im Block (Schnitt über alle Strahlen; −1 = noch keiner)
      for (let i = i0; i < i1; i++) for (let j = j0; j < j1; j++) {
        const k = i * nth + j, v = map.R[k]; if (v > r) r = v;
        if (nc === 0) continue;
        const nr = map.gapsOf(k, ray);
        if (nc < 0) { for (let q = 0; q < 2 * nr; q++) cur[q] = ray[q]; nc = nr; continue; }
        // Schnitt zweier Listen (beide aufsteigend, je disjunkt – das Ergebnis ist es auch)
        let m = 0;
        for (let p = 0; p < nc; p++) for (let q = 0; q < nr; q++) {
          const lo = Math.max(cur[2 * p], ray[2 * q]), hi = Math.min(cur[2 * p + 1], ray[2 * q + 1]);
          if (hi > lo) { tmp[2 * m] = lo; tmp[2 * m + 1] = hi; m++; }
        }
        while (m > KC) { let s = 0; for (let q = 1; q < m; q++) if (tmp[2 * q + 1] - tmp[2 * q] < tmp[2 * s + 1] - tmp[2 * s]) s = q; for (let q = s; q < m - 1; q++) { tmp[2 * q] = tmp[2 * q + 2]; tmp[2 * q + 1] = tmp[2 * q + 3]; } m--; }
        for (let q = 0; q < 2 * m; q++) cur[q] = tmp[q];
        nc = m;
      }
      const o = a * nb + b;
      R[o] = r;
      let w = 0;
      for (let q = 0; q < Math.max(0, nc); q++) { const g0 = cur[2 * q], g1 = Math.min(cur[2 * q + 1], r); if (g1 > g0 && g0 < r) { GA[(o * KC + w) * 2] = g0; GA[(o * KC + w) * 2 + 1] = g1; w++; } }
      for (let q = 2 * w; q < 2 * KC; q++) GA[o * KC * 2 + q] = 0;   // freie Plätze leeren (Vergleich in changedChunks)
      GN[o] = w;
    }
  }
  return { na, nb, fi, fj, xs, dth: map.dth * fj, th0: 0.5 * map.dth * fj, R, GN, GA, KC, r0: map.r0, dx: map.dx * fi, ra: part ? [A0, A1] : null };
}

// Abschnitt c als Dreiecksnetz: { pos, nrm, idx }. Abschnitte teilen die Walze längs (CH Spalten in X) und im Winkel
// (NS Stücke): Beim Abspielen ändert eine Fräserstellung meist nur die Seite, auf die der Fräser zeigt – nur diese
// Stücke werden neu gebaut. c = cx·NS + sb. dr: Rasterweite entlang des Strahls
export const chunkCount = (C) => Math.ceil(C.na / CH) * NS;
const sector = (nb, sb) => [Math.floor(sb * nb / NS), Math.floor((sb + 1) * nb / NS)];
export function radChunkMesh(C, c, dr) {
  const { na, nb, xs, R, GN, GA, KC } = C, dth = C.dth, th0 = C.th0;
  const nk = Math.ceil(C.r0 / dr) + 2;   // Ecken k = 0 … nk (r = k·dr), darüber leer
  const cx = Math.floor(c / NS), [B0, B1] = sector(nb, c % NS), BW = B1 - B0, fullB = BW + 3 >= nb;
  const A0 = cx * CH, A1 = Math.min(na, A0 + CH);   // Würfel a ∈ [A0, A1) erzeugen Vierecke; a = −1 … na−1 möglich
  // Punkte für Würfel lo … hi (je Seite eine Spalte Rand, damit die Normalen an der Abschnittsgrenze vollständig sind);
  // Vierecke mit unterstem Würfel lo … qHi (für die Normalen), ausgegeben nur eA … A1−1 (Abschnitt 0 auch die linke Stirnseite).
  // Im Winkel genauso: Punkte B0−1 … B1+1, Vierecke B0−1 … B1, ausgegeben B0 … B1−1 (ringsum, θ ist periodisch)
  const lo = Math.max(-1, A0 - 1), hi = Math.min(na - 1, A1 + 1), qHi = Math.min(hi, A1), eA = cx === 0 ? -1 : A0;
  const W = hi - lo + 1;
  // Punktnummer je Würfel (a−lo, b, k): kleine Streutabelle statt dichtem Feld (das wären je Abschnitt Millionen Einträge,
  // die meisten leer – Anlegen und Füllen kostete mehr als das Netz selbst)
  let hcap = 1 << 15, hmask = hcap - 1, hK = new Int32Array(hcap).fill(-1), hV = new Int32Array(hcap), hN = 0;
  const hidx = (q) => { let h = Math.imul(q ^ (q >>> 16), 0x45d9f3b); h ^= h >>> 16; return h & hmask; };
  const hget = (q) => { for (let i = hidx(q); ; i = (i + 1) & hmask) { const kk = hK[i]; if (kk === q) return hV[i]; if (kk === -1) return -1; } };
  const hset = (q, v) => {
    if (2 * (hN + 1) > hcap) {
      const oK = hK, oV = hV; hcap *= 2; hmask = hcap - 1; hK = new Int32Array(hcap).fill(-1); hV = new Int32Array(hcap); hN = 0;
      for (let i = 0; i < oK.length; i++) if (oK[i] !== -1) hset(oK[i], oV[i]);
    }
    for (let i = hidx(q); ; i = (i + 1) & hmask) { const kk = hK[i]; if (kk === -1) { hK[i] = q; hV[i] = v; hN++; return; } if (kk === q) { hV[i] = v; return; } }
  };
  let P = new Float64Array(3 * 65536), N = new Float64Array(3 * 65536), nP = 0;   // Punkte (kartesisch), Normalen
  const act = [];   // aktive Würfel (a−lo, b, k) als Schlüssel ((a−lo)·nb + b)·nk + k
  const pxa = (a) => (a < 0 ? xs[0] - C.dx : a >= na ? xs[na - 1] + C.dx : xs[a]);
  // Spalte als k-Intervalle (Material): [0, kR) ohne die Lücken [ga, gb) – Grenzen genau wie solidK (k·dr ≤ r;
  // Lücke g0 < k·dr < g1), sonst fehlen an Rundungsgrenzen Würfel. out = [Anzahl, s0, e0, s1, e1, …]
  const colK = (a, b, out) => {
    if (a < 0 || a >= na) { out[0] = 0; return; }   // keine Intervalle
    const o = a * nb + b, r = R[o];
    if (!(r >= 0)) { out[0] = 0; return; }
    let kR = Math.floor(r / dr) + 1; while (kR > 0 && (kR - 1) * dr > r) kR--; while (kR * dr <= r) kR++;   // Material für k < kR
    let n = 0, s = 0;
    for (let q = 0; q < GN[o]; q++) {
      const g0 = GA[(o * KC + q) * 2], g1 = GA[(o * KC + q) * 2 + 1];
      let ga = Math.floor(g0 / dr) + 1; while (ga > 0 && (ga - 1) * dr > g0) ga--; while (ga * dr <= g0) ga++;   // erstes k mit k·dr > g0
      let gb = Math.ceil(g1 / dr); while (gb > 0 && (gb - 1) * dr >= g1) gb--; while (gb * dr < g1) gb++;       // erstes k mit k·dr ≥ g1
      if (ga >= gb || ga >= kR) continue;
      if (ga > s) { out[1 + 2 * n] = s; out[2 + 2 * n] = ga; n++; }
      s = Math.max(s, gb);
    }
    if (s < kR) { out[1 + 2 * n] = s; out[2 + 2 * n] = kR; n++; }
    out[0] = n;
  };
  const solidK = (a, b, k) => {
    if (a < 0 || a >= na || k < 0) return false;
    const o = a * nb + b, r = R[o], rk = k * dr;
    if (!(rk <= r)) return false;
    for (let q = 0; q < GN[o]; q++) if (rk > GA[(o * KC + q) * 2] && rk < GA[(o * KC + q) * 2 + 1]) return false;
    return true;
  };
  // Durchgang auf dem Strahl der Spalte (a, b) zwischen k und k+1: R oder eine Lückengrenze in (r_k, r_k+1]
  const crossR = (a, b, k) => {
    const o = a * nb + b, r0 = k * dr, r1 = r0 + dr;
    let s = 0, n = 0;
    const v0 = R[o]; if (v0 >= r0 && v0 <= r1) { s += v0; n++; }
    for (let q = 0; q < 2 * GN[o]; q++) { const v = GA[o * KC * 2 + q]; if (v >= r0 && v <= r1) { s += v; n++; } }
    return n ? s / n : r0 + 0.5 * dr;
  };
  const occ = new Uint8Array(8);
  const LK = 2 * KC + 3;
  const ka = new Float64Array(LK), kb = new Float64Array(LK), kc = new Float64Array(LK), kd = new Float64Array(LK);
  const ev = new Int32Array(8 * KC + 16);
  // Ecke eines Würfels: aktive Würfel einer Würfelspalte (a, b) über die Ereignisse der vier Eckspalten
  const activeK = (a, b, emit) => {
    const b1 = (b + 1) % nb;
    colK(a, b, ka); colK(a + 1, b, kb); colK(a, b1, kc); colK(a + 1, b1, kd);
    const cols = [ka, kb, kc, kd];
    let ne = 0;
    for (const cl of cols) for (let q = 0; q < cl[0]; q++) { ev[ne++] = cl[1 + 2 * q]; ev[ne++] = cl[2 + 2 * q]; }
    if (!ne) return;
    // sortieren (wenige Werte)
    for (let i = 1; i < ne; i++) { const v = ev[i]; let j = i - 1; while (j >= 0 && ev[j] > v) { ev[j + 1] = ev[j]; j--; } ev[j + 1] = v; }
    const pat = (k) => { let m = 0; for (let q = 0; q < 4; q++) { const cl = cols[q]; for (let t = 0; t < cl[0]; t++) if (k >= cl[1 + 2 * t] && k < cl[2 + 2 * t]) { m |= 1 << q; break; } } return m; };
    let last = -2;
    const mark = (k0, k1) => { k0 = Math.max(k0, 0, last + 1); k1 = Math.min(k1, nk - 1); for (let k = k0; k <= k1; k++) emit(k); if (k1 > last) last = k1; };
    // Abschnitte zwischen Ereignissen: Muster konstant
    let prev = pat(0) , start = 0;
    if (prev !== 0 && prev !== 15) mark(0, 0);
    for (let i = 0; i <= ne; i++) {
      const e = i < ne ? ev[i] : nk + 1;
      if (e <= start) continue;
      // Abschnitt [start, e) mit Muster prev
      if (prev !== 0 && prev !== 15) mark(start - 1, e - 1);
      if (i === ne) break;
      const p = pat(e);
      if (p !== prev) mark(e - 1, e - 1);
      prev = p; start = e;
    }
  };
  // Ecke (Würfel) → Punkt: Mittel der Durchgänge auf den 12 Kanten (Zylinderkoordinaten a, θ-Index, r)
  const vertex = (a, b, k) => {
    const b1 = (b + 1) % nb;
    let sa = 0, sb = 0, sr = 0, n = 0;
    for (let da = 0; da < 2; da++) for (let db = 0; db < 2; db++) for (let dk = 0; dk < 2; dk++) occ[da * 4 + db * 2 + dk] = solidK(a + da, db ? b1 : b, k + dk) ? 1 : 0;
    const O = (da, db, dk) => occ[da * 4 + db * 2 + dk];
    // Kanten entlang r
    for (let da = 0; da < 2; da++) for (let db = 0; db < 2; db++) if (O(da, db, 0) !== O(da, db, 1)) { sa += da; sb += db; sr += crossR(a + da, db ? b1 : b, k); n++; }
    // entlang a
    for (let db = 0; db < 2; db++) for (let dk = 0; dk < 2; dk++) if (O(0, db, dk) !== O(1, db, dk)) { sa += 0.5; sb += db; sr += (k + dk) * dr; n++; }
    // entlang θ
    for (let da = 0; da < 2; da++) for (let dk = 0; dk < 2; dk++) if (O(da, 0, dk) !== O(da, 1, dk)) { sa += da; sb += 0.5; sr += (k + dk) * dr; n++; }
    if (!n) return -1;
    const fa = sa / n, fb = sb / n, r = sr / n;
    const x = pxa(a) + (pxa(a + 1) - pxa(a)) * fa, th = th0 + (b + fb) * dth;
    if (3 * nP + 3 > P.length) { const Q = new Float64Array(2 * P.length); Q.set(P); P = Q; const M = new Float64Array(2 * N.length); M.set(N); N = M; }
    P[3 * nP] = x; P[3 * nP + 1] = r * Math.cos(th); P[3 * nP + 2] = r * Math.sin(th);
    return nP++;
  };
  // 1) Punkte aller aktiven Würfel lo … hi
  for (let a = lo; a <= hi; a++) for (let t = fullB ? 0 : -1, tE = fullB ? nb - 1 : BW + 1; t <= tE; t++) {
    const b = fullB ? t : (B0 + t + nb) % nb, base = ((a - lo) * nb + b) * nk;
    activeK(a, b, (k) => { if (hget(base + k) < 0) { const v = vertex(a, b, k); if (v >= 0) { hset(base + k, v); act.push(base + k); } } });
  }
  const V = (a, b, k) => (a < lo || a > hi || k < 0 || k >= nk ? -1 : hget(((a - lo) * nb + ((b + nb) % nb)) * nk + k));
  // 2) Vierecke: je Würfel (a, b, k) die drei Kanten an seiner Ecke (a+1, b+1, k+1); Normale aus der Fläche
  const idx = [];
  const quad = (v0, v1, v2, v3, sx, sy, sz, emit) => {
    if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0) return;
    // Normale (Diagonalen) – Richtung: von Material nach außen (s)
    const d1x = P[3 * v2] - P[3 * v0], d1y = P[3 * v2 + 1] - P[3 * v0 + 1], d1z = P[3 * v2 + 2] - P[3 * v0 + 2];
    const d2x = P[3 * v3] - P[3 * v1], d2y = P[3 * v3 + 1] - P[3 * v1 + 1], d2z = P[3 * v3 + 2] - P[3 * v1 + 2];
    let nx = d1y * d2z - d1z * d2y, ny = d1z * d2x - d1x * d2z, nz = d1x * d2y - d1y * d2x;
    const flip = nx * sx + ny * sy + nz * sz < 0;
    if (flip) { nx = -nx; ny = -ny; nz = -nz; }
    N[3 * v0] += nx; N[3 * v0 + 1] += ny; N[3 * v0 + 2] += nz; N[3 * v1] += nx; N[3 * v1 + 1] += ny; N[3 * v1 + 2] += nz;
    N[3 * v2] += nx; N[3 * v2 + 1] += ny; N[3 * v2 + 2] += nz; N[3 * v3] += nx; N[3 * v3 + 1] += ny; N[3 * v3 + 2] += nz;
    if (!emit) return;
    const o1 = flip ? v3 : v1, o3 = flip ? v1 : v3;
    // kürzere Diagonale teilen
    const L02 = d1x * d1x + d1y * d1y + d1z * d1z, L13 = d2x * d2x + d2y * d2y + d2z * d2z;
    if (L02 <= L13) idx.push(v0, o1, v2, v0, v2, o3); else idx.push(v0, o1, o3, o1, v2, o3);
  };
  // Richtung entlang r an Spalte b: (0, cos θ, sin θ); entlang θ von b nach b+1 (Höhe r): Tangente (0, −sin θ, cos θ)
  const cs = new Float64Array(nb), sn = new Float64Array(nb);
  for (let b = 0; b < nb; b++) { const th = th0 + (b + 0.5) * dth; cs[b] = Math.cos(th); sn[b] = Math.sin(th); }
  for (const q of act) {
    const k = q % nk, ab = (q - k) / nk, b = ab % nb, a = (ab - b) / nb + lo;
    if (a > qHi) continue;
    const rel = (b - B0 + nb) % nb;
    if (!fullB && rel > BW && rel !== nb - 1) continue;
    const emit = a >= eA && a < A1 && (fullB || rel < BW), b1 = (b + 1) % nb;
    {
      {
        // Kante entlang r an Spalte (a+1, b+1), k → k+1
        const s0 = solidK(a + 1, b1, k), s1 = solidK(a + 1, b1, k + 1);
        if (s0 !== s1) { const sg = s0 ? 1 : -1, th = th0 + b1 * dth; quad(V(a, b, k), V(a + 1, b, k), V(a + 1, b + 1, k), V(a, b + 1, k), 0, Math.cos(th) * sg, Math.sin(th) * sg, emit); }
        // Kante entlang a: (a, b+1, k+1) → (a+1, b+1, k+1)
        const t0 = solidK(a, b1, k + 1), t1 = solidK(a + 1, b1, k + 1);
        if (t0 !== t1) quad(V(a, b, k), V(a, b + 1, k), V(a, b + 1, k + 1), V(a, b, k + 1), t0 ? 1 : -1, 0, 0, emit);
        // Kante entlang θ: (a+1, b, k+1) → (a+1, b+1, k+1)
        const u0 = solidK(a + 1, b, k + 1), u1 = solidK(a + 1, b1, k + 1);
        if (u0 !== u1) { const sg = u0 ? 1 : -1; quad(V(a, b, k), V(a + 1, b, k), V(a + 1, b, k + 1), V(a, b, k + 1), 0, -sn[b] * sg, cs[b] * sg, emit); }
      }
    }
  }
  // nur benutzte Punkte ausgeben
  const used = new Int32Array(nP).fill(-1);
  let nv = 0; for (const v of idx) if (used[v] < 0) used[v] = nv++;
  const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), out = new Uint32Array(idx.length);
  for (let v = 0; v < used.length; v++) {
    const u = used[v]; if (u < 0) continue;
    pos[3 * u] = P[3 * v]; pos[3 * u + 1] = P[3 * v + 1]; pos[3 * u + 2] = P[3 * v + 2];
    const l = Math.hypot(N[3 * v], N[3 * v + 1], N[3 * v + 2]) || 1;
    nrm[3 * u] = N[3 * v] / l; nrm[3 * u + 1] = N[3 * v + 1] / l; nrm[3 * u + 2] = N[3 * v + 2] / l;
  }
  for (let i = 0; i < idx.length; i++) out[i] = used[idx[i]];
  return { pos, nrm, idx: out };
}

// Abschnitte, die sich gegenüber prev (frühere Spalten gleicher Größe) geändert haben
export function changedChunks(C, prev) {
  const nx = Math.ceil(C.na / CH), nb = C.nb, out = [];
  if (!prev || prev.na !== C.na || prev.nb !== C.nb || C.KC !== prev.KC) { for (let c = 0; c < nx * NS; c++) out.push(c); return out; }
  // nur neu berechnete Spalten können sich geändert haben
  const c0 = C.ra ? Math.max(0, Math.floor((C.ra[0] - 2) / CH)) : 0, c1 = C.ra ? Math.min(nx, Math.floor((C.ra[1] + 2) / CH) + 1) : nx;
  const KC2 = 2 * C.KC, dB = new Uint8Array(nb);
  for (let cx = c0; cx < c1; cx++) {
    // Abschnitt hängt an den Spalten cx·CH−2 … cx·CH+CH+1 und B0−2 … B1+1 (Rand für Würfel und Normalen)
    const a0 = Math.max(0, cx * CH - 2), a1 = Math.min(C.na, cx * CH + CH + 2);
    dB.fill(0);
    let any = false;
    for (let a = a0; a < a1; a++) for (let b = 0; b < nb; b++) {
      if (dB[b]) continue;
      const o = a * nb + b;
      let d = C.R[o] !== prev.R[o] || C.GN[o] !== prev.GN[o];
      for (let q = o * KC2; !d && q < (o + 1) * KC2; q++) if (C.GA[q] !== prev.GA[q]) d = true;
      if (d) { dB[b] = 1; any = true; }
    }
    if (!any) continue;
    for (let sb = 0; sb < NS; sb++) {
      const [B0, B1] = sector(nb, sb);
      let d = false;
      for (let t = -2; t < B1 - B0 + 2 && !d; t++) if (dB[(B0 + t + nb) % nb]) d = true;
      if (d) out.push(cx * NS + sb);
    }
  }
  return out;
}
