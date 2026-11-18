// Marching Squares: Isolinie F = 0 auf Zellmittelpunkten, verkettet zu Polylinien.
// Ausrichtung: Bereich F > 0 liegt rechts der Laufrichtung.
// Rückgabe: [{ pts: Float64Array (x,y in Feinraster-Koordinaten), closed }]

export function isoContours(F, nx, ny, valid = null, jump = Infinity) {
  let soft = 0; // Schnittpunkte auf flachen Übergängen (Lage hängt von z ab)
  // Kanten-IDs: horizontale Kante zwischen (i,j)-(i+1,j): 2*(j*nx+i); vertikale (i,j)-(i,j+1): 2*(j*nx+i)+1
  const next = new Map();     // Start-Kante -> End-Kante (gerichtet)
  const pt = new Map();       // Kante -> [x, y]
  const val = (i, j) => F[j * nx + i];
  function edgePoint(e) {
    let p = pt.get(e);
    if (p) return p;
    const base = e >> 1, vert = e & 1;
    const i = base % nx, j = (base / nx) | 0;
    const a = val(i, j), b = vert ? val(i, j + 1) : val(i + 1, j);
    if (Math.abs(a - b) <= jump) soft++;
    let t = a === b ? 0.5 : a / (a - b); t = t < 0 ? 0 : t > 1 ? 1 : t;
    // Punkt immer auf der zulässigen Hälfte (F <= 0) halten: sicher auch an senkrechten Wänden
    if (a > 0 && t < 0.5) t = 0.5; else if (b > 0 && t > 0.5) t = 0.5;
    p = vert ? [i + 0.5, j + 0.5 + t] : [i + 0.5 + t, j + 0.5];
    pt.set(e, p);
    return p;
  }
  const H = (i, j) => 2 * (j * nx + i), V = (i, j) => 2 * (j * nx + i) + 1;
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      if (valid && !(valid[j * nx + i] && valid[j * nx + i + 1] && valid[(j + 1) * nx + i] && valid[(j + 1) * nx + i + 1])) continue;
      // Ecken: 0=(i,j) 1=(i+1,j) 2=(i+1,j+1) 3=(i,j+1); Bit gesetzt wenn F > 0
      const c0 = val(i, j) > 0, c1 = val(i + 1, j) > 0, c2 = val(i + 1, j + 1) > 0, c3 = val(i, j + 1) > 0;
      const code = (c0 ? 1 : 0) | (c1 ? 2 : 0) | (c2 ? 4 : 0) | (c3 ? 8 : 0);
      if (code === 0 || code === 15) continue;
      const eB = H(i, j), eR = V(i + 1, j), eT = H(i, j + 1), eL = V(i, j);
      // Segmente so, dass F>0 rechts liegt (y nach oben, x nach rechts)
      const add = (a, b) => { edgePoint(a); edgePoint(b); next.set(a, b); };
      switch (code) {
        case 1: add(eL, eB); break;          // nur Ecke 0 positiv
        case 2: add(eB, eR); break;
        case 3: add(eL, eR); break;
        case 4: add(eR, eT); break;
        case 5: { // Sattel: Mittelwert entscheidet
          const m = (val(i, j) + val(i + 1, j) + val(i + 1, j + 1) + val(i, j + 1)) / 4;
          if (m > 0) { add(eL, eT); add(eR, eB); } else { add(eL, eB); add(eR, eT); }
          break;
        }
        case 6: add(eB, eT); break;
        case 7: add(eL, eT); break;
        case 8: add(eT, eL); break;
        case 9: add(eT, eB); break;
        case 10: {
          const m = (val(i, j) + val(i + 1, j) + val(i + 1, j + 1) + val(i, j + 1)) / 4;
          if (m > 0) { add(eB, eL); add(eT, eR); } else { add(eB, eR); add(eT, eL); }
          break;
        }
        case 11: add(eT, eR); break;
        case 12: add(eR, eL); break;
        case 13: add(eR, eB); break;
        case 14: add(eB, eL); break;
      }
    }
  }
  // Verketten
  const prevOf = new Map();
  for (const [a, b] of next) prevOf.set(b, a);
  const used = new Set();
  const out = [];
  for (const startE of next.keys()) {
    if (used.has(startE)) continue;
    let s = startE, guard = 0;
    while (prevOf.has(s) && prevOf.get(s) !== startE && guard++ < 1e7) s = prevOf.get(s);
    const arr = [];
    let e = s, closed = false;
    for (;;) {
      used.add(e);
      const p = pt.get(e); arr.push(p[0], p[1]);
      const nE = next.get(e);
      if (nE === undefined) break;
      if (nE === s) { closed = true; arr.push(arr[0], arr[1]); break; }
      if (used.has(nE)) break;
      e = nE;
    }
    if (arr.length >= 4) out.push({ pts: Float64Array.from(arr), closed });
  }
  out.soft = soft;
  return out;
}

// Mehrere Isolinien des Feldes D auf einmal (z. B. Abstandsringe einer Tasche).
// Für jede Stufe L: Linie D = L, Bereich D < L liegt rechts der Laufrichtung.
export function isoContoursMulti(D, nx, ny, levels) {
  const nl = levels.length;
  const per = levels.map(() => ({ next: new Map(), pt: new Map() }));
  const val = (i, j) => D[j * nx + i];
  const H = (i, j) => 2 * (j * nx + i), V = (i, j) => 2 * (j * nx + i) + 1;
  const lmin = levels[0], lmax = levels[nl - 1];
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const d0 = val(i, j), d1 = val(i + 1, j), d2 = val(i + 1, j + 1), d3 = val(i, j + 1);
      const lo = Math.min(d0, d1, d2, d3), hi = Math.max(d0, d1, d2, d3);
      if (hi < lmin || lo >= lmax) continue;
      // Stufen im Bereich (lo, hi]
      let q0 = 0; while (q0 < nl && levels[q0] <= lo) q0++;
      for (let q = q0; q < nl && levels[q] <= hi; q++) {
        const L = levels[q], P = per[q];
        const c0 = L - d0 > 0, c1 = L - d1 > 0, c2 = L - d2 > 0, c3 = L - d3 > 0;
        const code = (c0 ? 1 : 0) | (c1 ? 2 : 0) | (c2 ? 4 : 0) | (c3 ? 8 : 0);
        if (code === 0 || code === 15) continue;
        const eB = H(i, j), eR = V(i + 1, j), eT = H(i, j + 1), eL = V(i, j);
        const ep = (e) => {
          if (P.pt.has(e)) return;
          const base = e >> 1, vert = e & 1, ii = base % nx, jj = (base / nx) | 0;
          const a = L - val(ii, jj), b = L - (vert ? val(ii, jj + 1) : val(ii + 1, jj));
          let t = a === b ? 0.5 : a / (a - b); t = t < 0 ? 0 : t > 1 ? 1 : t;
          P.pt.set(e, vert ? [ii + 0.5, jj + 0.5 + t] : [ii + 0.5 + t, jj + 0.5]);
        };
        const add = (a, b) => { ep(a); ep(b); P.next.set(a, b); };
        const m = L - (d0 + d1 + d2 + d3) / 4;
        switch (code) {
          case 1: add(eL, eB); break; case 2: add(eB, eR); break; case 3: add(eL, eR); break; case 4: add(eR, eT); break;
          case 5: if (m > 0) { add(eL, eT); add(eR, eB); } else { add(eL, eB); add(eR, eT); } break;
          case 6: add(eB, eT); break; case 7: add(eL, eT); break; case 8: add(eT, eL); break; case 9: add(eT, eB); break;
          case 10: if (m > 0) { add(eB, eL); add(eT, eR); } else { add(eB, eR); add(eT, eL); } break;
          case 11: add(eT, eR); break; case 12: add(eR, eL); break; case 13: add(eR, eB); break; case 14: add(eB, eL); break;
        }
      }
    }
  }
  return per.map((P) => chain(P.next, P.pt));
}

function chain(next, pt) {
  const prevOf = new Map();
  for (const [a, b] of next) prevOf.set(b, a);
  const used = new Set();
  const out = [];
  for (const startE of next.keys()) {
    if (used.has(startE)) continue;
    let s = startE, guard = 0;
    while (prevOf.has(s) && prevOf.get(s) !== startE && guard++ < 1e7) s = prevOf.get(s);
    const arr = [];
    let e = s, closed = false;
    for (;;) {
      used.add(e);
      const p = pt.get(e); arr.push(p[0], p[1]);
      const nE = next.get(e);
      if (nE === undefined) break;
      if (nE === s) { closed = true; arr.push(arr[0], arr[1]); break; }
      if (used.has(nE)) break;
      e = nE;
    }
    if (arr.length >= 4) out.push({ pts: Float64Array.from(arr), closed });
  }
  return out;
}

// Vorzeichenbehaftete Fläche (positiv = gegen den Uhrzeigersinn)
export function polyArea(p) {
  let a = 0; const n = p.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) a += (p[2 * j] * p[2 * i + 1] - p[2 * i] * p[2 * j + 1]);
  return a / 2;
}
export function pointInPoly(x, y, p) {
  let inside = false; const n = p.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = p[2 * i], yi = p[2 * i + 1], xj = p[2 * j], yj = p[2 * j + 1];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
