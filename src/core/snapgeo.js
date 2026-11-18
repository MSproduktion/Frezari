// Fangpunkte am Modell (Nullpunkt antippen, Messen): Kreise, Bögen (z. B. Halbkreise) und gerundete Ecken mit ihrer
// gedachten scharfen Ecke (verlängerte Kanten). Gesucht wird in waagerechten Schnitten des Netzes knapp unter jeder
// Oberseite – unabhängig davon, wie die Flächen gruppiert sind (glatt anschließende Rundungen gehören oft zur selben
// Fläche wie die Wände). Funktioniert für STEP, STL und OBJ gleich.
import { sliceMesh } from './chamfer.js';
import { simplify } from './toolpath.js';

const TURN_MIN = 0.2 * Math.PI / 180, TURN_MAX = 40 * Math.PI / 180;

// Höhen der nach oben zeigenden waagerechten Flächen (absteigend, höchstens max Stück, größte Flächen zuerst gewählt)
export function topLevels(pos, max = 40) {
  const area = new Map(), nt = (pos.length / 9) | 0;
  let zTop = -Infinity;
  for (let t = 0; t < nt; t++) {
    const o = t * 9;
    const ux = pos[o + 3] - pos[o], uy = pos[o + 4] - pos[o + 1], vx = pos[o + 6] - pos[o], vy = pos[o + 7] - pos[o + 1];
    const uz = pos[o + 5] - pos[o + 2], vz = pos[o + 8] - pos[o + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz);
    zTop = Math.max(zTop, pos[o + 2], pos[o + 5], pos[o + 8]);
    if (!(l > 0) || nz / l < 0.995) continue;
    const z = Math.round((pos[o + 2] + pos[o + 5] + pos[o + 8]) / 3 * 100) / 100;
    area.set(z, (area.get(z) || 0) + l / 2);
  }
  if (!area.size && isFinite(zTop)) area.set(zTop, 1);
  return [...area.entries()].sort((a, b) => b[1] - a[1]).slice(0, max).map(e => e[0]).sort((a, b) => b - a);
}

// Kreis durch Punkte (kleinste Quadrate, Kasa); null bei zu großer Abweichung
function fitCircle(P) {
  let sxx = 0, sxy = 0, syy = 0, sx = 0, sy = 0, sz = 0, sxz = 0, syz = 0; const n = P.length;
  // um den Schwerpunkt verschoben rechnen (genauer bei großen Koordinaten)
  let mx = 0, my = 0; for (const [x, y] of P) { mx += x; my += y; } mx /= n; my /= n;
  for (const [X, Y] of P) { const x = X - mx, y = Y - my, z = x * x + y * y; sxx += x * x; sxy += x * y; syy += y * y; sx += x; sy += y; sz += z; sxz += x * z; syz += y * z; }
  const M = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]], b = [-sxz, -syz, -sz];
  const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const D = det(M); if (Math.abs(D) < 1e-18) return null;
  const s = []; for (let c = 0; c < 3; c++) s.push(det(M.map((row, i) => row.map((v, j) => (j === c ? b[i] : v)))) / D);
  const cx = -s[0] / 2, cy = -s[1] / 2, r = Math.sqrt(Math.max(0, cx * cx + cy * cy - s[2]));
  let err = 0; for (const [x, y] of P) err = Math.max(err, Math.abs(Math.hypot(x - mx - cx, y - my - cy) - r));
  return { cx: cx + mx, cy: cy + my, r, err };
}

// Bögen und gerundete Ecken eines Linienzugs (p = [x, y, …]) auf Höhe z
export function loopFeatures(p, closed, z) {
  const arcs = [], corners = [];
  // Schnittpunkte auf den Diagonalen der Wanddreiecke liegen auf der Geraden zwischen ihren Nachbarn – weg damit
  p = Array.from(simplify(Float64Array.from(closed ? p.concat([p[0], p[1]]) : p), 2, 0.0005));
  if (closed) p.length -= 2;
  let n = p.length / 2;
  if (n < 4) return { arcs, corners };
  let P = []; for (let i = 0; i < n; i++) P.push([p[2 * i], p[2 * i + 1]]);
  const turnAt = (Q, i) => {
    const a = Q[(i - 1 + Q.length) % Q.length], b = Q[i], c = Q[(i + 1) % Q.length];
    const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
    return Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  };
  // Bogenpunkt: gleichsinnige kleine Drehung und ähnlich lange Nachbarstücke (Übergang Bogen → Gerade ist keiner)
  const lenAt = (Q, i) => { const a = Q[i], b = Q[(i + 1) % Q.length]; return Math.hypot(b[0] - a[0], b[1] - a[1]); };
  const arcV = (Q, i, t) => { if (!(Math.abs(t) > TURN_MIN && Math.abs(t) < TURN_MAX)) return false; const l0 = lenAt(Q, (i - 1 + Q.length) % Q.length), l1 = lenAt(Q, i); return Math.max(l0, l1) < 2.5 * Math.min(l0, l1); };
  if (closed) {
    // ganzer Linienzug ein Kreis?
    const T = P.map((_, i) => turnAt(P, i));
    if (T.every((t, i) => arcV(P, i, t) && Math.sign(t) === Math.sign(T[0]))) {
      const c = fitCircle(P);
      if (c && c.r > 0.05 && c.err < Math.max(0.01, c.r * 0.004)) { arcs.push({ cx: c.cx, cy: c.cy, r: c.r, a0: 0, span: 2 * Math.PI, full: true, z }); return { arcs, corners }; }
    }
    // Start an eine Ecke legen, damit kein Bogen über den Anfang läuft
    let k0 = T.findIndex((t, i) => !arcV(P, i, t)); if (k0 < 0) k0 = 0;
    P = P.slice(k0).concat(P.slice(0, k0));
  }
  n = P.length;
  const T = P.map((_, i) => (closed || (i > 0 && i < n - 1)) ? turnAt(P, i) : 0);
  const isArcTurn = (t, i) => arcV(P, i, t);
  const segLen = (i) => { const a = P[i], b = P[(i + 1) % n]; return Math.hypot(b[0] - a[0], b[1] - a[1]); };
  let i = closed ? 0 : 1;
  const last = closed ? n - 1 : n - 2;
  while (i <= last) {
    if (!isArcTurn(T[i], i)) { i++; continue; }
    const sg = Math.sign(T[i]); let j = i, tot = 0;
    while (j <= last && isArcTurn(T[j], j) && Math.sign(T[j]) === sg) { tot += T[j]; j++; }
    // Bogen: Punkte i-1 … j (Ecken i … j-1 drehen gleichsinnig)
    if (j - i >= 2 && Math.abs(tot) >= 8 * Math.PI / 180) {
      const pts = []; for (let k = i - 1; k <= j; k++) pts.push(P[(k + n) % n]);
      const c = fitCircle(pts);
      if (c && c.r > 0.05 && c.r < 2000 && c.err < Math.max(0.01, c.r * 0.004)) {
        const s = pts[0], e = pts[pts.length - 1];
        const as = Math.atan2(s[1] - c.cy, s[0] - c.cx), ae = Math.atan2(e[1] - c.cy, e[0] - c.cx);
        // überdeckter Winkel aus Anfangs- und Endpunkt (die Übergangspunkte liegen auf dem Bogen)
        let span = sg > 0 ? ae - as : as - ae; while (span <= 0) span += 2 * Math.PI;
        if (Math.abs(tot) > 1.5 * Math.PI && span < Math.PI) span += 2 * Math.PI;
        span = Math.min(2 * Math.PI, span);
        // a0: Anfang gegen den Uhrzeigersinn
        const a0 = sg > 0 ? as : ae;
        const arc = { cx: c.cx, cy: c.cy, r: c.r, a0, span, full: span > 5.9, z };
        arcs.push(arc);
        // gerundete Ecke: Kanten vor und nach dem Bogen verlängern und schneiden
        // nur wenn beide Enden weich (tangential) in eine gerade Kante übergehen – sonst ist es ein Stück einer
        // angeschnittenen Bohrung o. Ä., keine Rundung
        const soft = (k) => { const t = Math.abs(T[(k + n) % n]); return t < 20 * Math.PI / 180; };
        // typische Eckrundung: Bogen etwa 55–125° (sonst z. B. tangential auslaufende Bohrung)
        if (span > 0.96 && span < 2.18 && (closed || (i - 1 > 0 && j < n - 1)) && soft(i - 1) && soft(j)) {
          const kb = (i - 2 + n) % n, ka = j % n;     // Strecke kb→i-1 vor, j→j+1 nach dem Bogen
          const A0 = P[kb], A1 = P[(i - 1 + n) % n], B0 = P[ka], B1 = P[(ka + 1) % n];
          const okB = closed || (i - 2 >= 0), okA = closed || (j + 1 < n);
          let X = null;
          if (okA && okB && segLen(kb) > 0.3 * c.r && segLen(ka) > 0.3 * c.r) {
            const d1x = A1[0] - A0[0], d1y = A1[1] - A0[1], d2x = B1[0] - B0[0], d2y = B1[1] - B0[1];
            const den = d1x * d2y - d1y * d2x;
            if (Math.abs(den) > 1e-9 * Math.hypot(d1x, d1y) * Math.hypot(d2x, d2y)) {
              const t = ((B0[0] - A0[0]) * d2y - (B0[1] - A0[1]) * d2x) / den;
              X = [A0[0] + d1x * t, A0[1] + d1y * t];
            }
          }
          // sonst: Tangenten an den Bogenenden (Rundung schließt tangential an)
          if (!X || Math.hypot(X[0] - c.cx, X[1] - c.cy) > 4 * c.r) { const bis = a0 + span / 2, d = c.r / Math.cos(span / 2); X = [c.cx + d * Math.cos(bis), c.cy + d * Math.sin(bis)]; }
          if (okA && okB) corners.push({ x: X[0], y: X[1], z, arc, e0: [c.cx + c.r * Math.cos(a0), c.cy + c.r * Math.sin(a0)], e1: [c.cx + c.r * Math.cos(a0 + span), c.cy + c.r * Math.sin(a0 + span)] });
        }
      }
    }
    i = j + 1;
  }
  return { arcs, corners };
}

// Alle Kreise/Bögen und gerundeten Ecken des Netzes. Gleiche Kreise auf mehreren Höhen werden zusammengefasst (oberste
// Höhe zählt, zmin = tiefster Schnitt, in dem sie noch vorkommen).
export function snapFeatures(pos, levels = null) {
  const L = levels || topLevels(pos);
  const arcs = [], corners = [];
  const same = (a, b) => Math.hypot(a.cx - b.cx, a.cy - b.cy) < 0.02 && Math.abs(a.r - b.r) < 0.02 && Math.abs(a.span - b.span) < 0.2;
  for (const zl of L) {
    const zs = zl - 0.02;
    for (const lp of sliceMesh(pos, zs)) {
      const f = loopFeatures(lp.p, lp.closed, zl);
      for (const a of f.arcs) {
        const o = arcs.find(b => same(a, b));
        if (o) { o.zmin = Math.min(o.zmin, zs); if (zl > o.z) o.z = zl; } else arcs.push(Object.assign(a, { zmin: zs, zmax: zl }));
      }
      for (const c of f.corners) if (!corners.some(d => Math.hypot(d.x - c.x, d.y - c.y) < 0.02 && Math.abs(d.z - c.z) < 0.02)) corners.push(c);
    }
  }
  for (const a of arcs) a.zmax = a.z;
  return { arcs, corners };
}

// Alle Seiten: dieselbe Suche für jede Richtung, in die ebene Flächen zeigen (oben, unten, Seiten, schräg). Das Netz
// wird dafür so gedreht, dass die Richtung nach oben zeigt. Je Richtung: R (Zeilen = lokale Achsen u, v, n; lokal =
// R · Welt), arcs und corners in lokalen Koordinaten (z = Höhe entlang n).
export function frameOf(n) {
  if (n[2] > 0.999999) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const a = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  let u = [a[1] * n[2] - a[2] * n[1], a[2] * n[0] - a[0] * n[2], a[0] * n[1] - a[1] * n[0]];
  const l = Math.hypot(...u); u = u.map(x => x / l);
  const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  return [u, v, [...n]];
}
// Richtungen der ebenen Flächen, größte Fläche zuerst; +Z (oben) immer dabei
export function planeDirs(pos, max = 10) {
  const nt = (pos.length / 9) | 0, acc = new Map();
  let total = 0;
  for (let t = 0; t < nt; t++) {
    const o = t * 9;
    const ux = pos[o + 3] - pos[o], uy = pos[o + 4] - pos[o + 1], uz = pos[o + 5] - pos[o + 2];
    const vx = pos[o + 6] - pos[o], vy = pos[o + 7] - pos[o + 1], vz = pos[o + 8] - pos[o + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz);
    if (!(l > 0)) continue;
    total += l / 2;
    const k = `${Math.round(nx / l * 300)},${Math.round(ny / l * 300)},${Math.round(nz / l * 300)}`;
    const e = acc.get(k); if (e) { e.a += l / 2; e.n[0] += nx / 2; e.n[1] += ny / 2; e.n[2] += nz / 2; } else acc.set(k, { a: l / 2, n: [nx / 2, ny / 2, nz / 2] });
  }
  const out = [[0, 0, 1]];
  for (const e of [...acc.values()].sort((a, b) => b.a - a.a)) {
    if (out.length >= max || e.a < total * 0.004) break;
    const l = Math.hypot(...e.n), n = e.n.map(x => x / l);
    if (!out.some(d => d[0] * n[0] + d[1] * n[1] + d[2] * n[2] > 0.999)) out.push(n);
  }
  return out;
}
export function snapFrames(pos, max = 10) {
  return planeDirs(pos, max).map((n) => {
    const R = frameOf(n), [u, v, w] = R;
    let loc = pos;
    if (n[2] <= 0.999999) {
      loc = new Float32Array(pos.length);
      for (let i = 0; i < pos.length; i += 3) {
        const x = pos[i], y = pos[i + 1], z = pos[i + 2];
        loc[i] = u[0] * x + u[1] * y + u[2] * z; loc[i + 1] = v[0] * x + v[1] * y + v[2] * z; loc[i + 2] = w[0] * x + w[1] * y + w[2] * z;
      }
    }
    const f = snapFeatures(loc);
    return { R, n, arcs: f.arcs, corners: f.corners };
  });
}

// Formkanten (wie im Bild gezeichnet: Knick > 30° oder offener Rand): Strecken seg [x0,y0,z0,x1,y1,z1]*, echte Ecken
// corners [x,y,z]* (Knick im Kantenzug > 30° oder Kanten-Ende/-Abzweig) und Mitten mids [x,y,z]* gerader Kanten
// zwischen zwei echten Ecken – beide nur aus geschlossenen Kanten. Unsichtbare Dreieckskanten (Diagonalen in ebenen
// Flächen) zählen nicht.
export function edgeFeatures(pos, angleDeg = 30) {
  const nt = (pos.length / 9) | 0, vid = new Map(), V = [], tv = new Int32Array(nt * 3), N = new Float64Array(nt * 3), ok = new Uint8Array(nt);
  for (let t = 0; t < nt; t++) {
    for (let k = 0; k < 3; k++) {
      const o = t * 9 + k * 3, s = `${Math.round(pos[o] * 1e4)},${Math.round(pos[o + 1] * 1e4)},${Math.round(pos[o + 2] * 1e4)}`;
      let id = vid.get(s); if (id === undefined) { id = V.length / 3; vid.set(s, id); V.push(pos[o], pos[o + 1], pos[o + 2]); }
      tv[t * 3 + k] = id;
    }
    const o = t * 9;
    const ux = pos[o + 3] - pos[o], uy = pos[o + 4] - pos[o + 1], uz = pos[o + 5] - pos[o + 2];
    const vx = pos[o + 6] - pos[o], vy = pos[o + 7] - pos[o + 1], vz = pos[o + 8] - pos[o + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz);
    if (l > 1e-12 && tv[t * 3] !== tv[t * 3 + 1] && tv[t * 3 + 1] !== tv[t * 3 + 2] && tv[t * 3] !== tv[t * 3 + 2]) { ok[t] = 1; N[t * 3] = nx / l; N[t * 3 + 1] = ny / l; N[t * 3 + 2] = nz / l; }
  }
  const E = new Map();
  for (let t = 0; t < nt; t++) {
    if (!ok[t]) continue;
    for (let k = 0; k < 3; k++) {
      const a = tv[t * 3 + k], b = tv[t * 3 + (k + 1) % 3], key = a < b ? a * 4194304 + b : b * 4194304 + a;
      const e = E.get(key); if (e) e.push(t); else E.set(key, [t]);
    }
  }
  const cosT = Math.cos(angleDeg * Math.PI / 180), adj = new Map(), seg = [];
  const link = (a, b) => { const l = adj.get(a); if (l) l.push(b); else adj.set(a, [b]); };
  for (const [key, ts] of E) {
    let sharp = ts.length !== 2;
    if (!sharp) { const [p, q] = ts; sharp = N[p * 3] * N[q * 3] + N[p * 3 + 1] * N[q * 3 + 1] + N[p * 3 + 2] * N[q * 3 + 2] < cosT; }
    if (!sharp) continue;
    const a = Math.floor(key / 4194304), b = key % 4194304;
    // Ecken und Mitten nur aus geschlossenen Kanten (zwei Flächen); offene Netzränder sind Lücken im Netz
    if (ts.length === 2) { link(a, b); link(b, a); }
    seg.push(V[a * 3], V[a * 3 + 1], V[a * 3 + 2], V[b * 3], V[b * 3 + 1], V[b * 3 + 2]);
  }
  const dir = (a, b) => { const x = V[b * 3] - V[a * 3], y = V[b * 3 + 1] - V[a * 3 + 1], z = V[b * 3 + 2] - V[a * 3 + 2], l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const cosC = Math.cos(30 * Math.PI / 180), isCorner = (v) => { const l = adj.get(v); if (l.length !== 2) return true; return dot(dir(l[0], v), dir(v, l[1])) < cosC; };
  const corners = [], mids = [], cset = new Set();
  for (const v of adj.keys()) if (isCorner(v)) { cset.add(v); corners.push(V[v * 3], V[v * 3 + 1], V[v * 3 + 2]); }
  // gerade Kante: von einer Ecke aus geradeaus (< 1° Abweichung) bis zur nächsten Ecke
  const cos1 = Math.cos(Math.PI / 180), seen = new Set();
  for (const c of cset) for (const nb of adj.get(c)) {
    const d0 = dir(c, nb); let prev = c, cur = nb, ok2 = true;
    while (!cset.has(cur)) {
      const l = adj.get(cur), nx = l[0] === prev ? l[1] : l[0];
      if (dot(dir(cur, nx), d0) < cos1) { ok2 = false; break; }
      prev = cur; cur = nx;
    }
    if (!ok2 || dot(dir(c, cur), d0) < cos1) continue;
    const key = c < cur ? c * 4194304 + cur : cur * 4194304 + c;
    if (seen.has(key)) continue; seen.add(key);
    mids.push((V[c * 3] + V[cur * 3]) / 2, (V[c * 3 + 1] + V[cur * 3 + 1]) / 2, (V[c * 3 + 2] + V[cur * 3 + 2]) / 2);
  }
  return { seg: Float32Array.from(seg), corners: Float32Array.from(corners), mids: Float32Array.from(mids) };
}

// Schnittpunkt zweier Geraden (Nullpunkt aus zwei Kanten): je Gerade zwei Punkte a, b ([x,y,z]). Auch verlängert (z. B.
// über eine Fase oder Rundung hinweg). Liegen die Geraden nicht in einer Ebene: Mitte der kürzesten Verbindung, gap =
// deren Länge. Parallel (unter 1°): null.
export function lineIntersect(a1, b1, a2, b2) {
  const d1 = [b1[0] - a1[0], b1[1] - a1[1], b1[2] - a1[2]], d2 = [b2[0] - a2[0], b2[1] - a2[1], b2[2] - a2[2]];
  const w = [a1[0] - a2[0], a1[1] - a2[1], a1[2] - a2[2]], dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const a = dot(d1, d1), b = dot(d1, d2), c = dot(d2, d2), d = dot(d1, w), e = dot(d2, w), den = a * c - b * b;
  if (!(a > 1e-18 && c > 1e-18) || den <= a * c * Math.sin(Math.PI / 180) ** 2) return null;
  const s = (b * e - c * d) / den, t = (a * e - b * d) / den;
  const P = [a1[0] + s * d1[0], a1[1] + s * d1[1], a1[2] + s * d1[2]], Q = [a2[0] + t * d2[0], a2[1] + t * d2[1], a2[2] + t * d2[2]];
  return { p: [(P[0] + Q[0]) / 2, (P[1] + Q[1]) / 2, (P[2] + Q[2]) / 2], gap: Math.hypot(P[0] - Q[0], P[1] - Q[1], P[2] - Q[2]) };
}

// ganze gerade Kante zu einem Kantenstück seg ([x0,y0,z0,x1,y1,z1]) aus allen Formkanten segs (flach, je 6 Werte):
// alle Stücke auf derselben Geraden (0,01 mm), die lückenlos an seg anschließen. Ergebnis [x0,y0,z0,x1,y1,z1].
export function straightEdge(seg, segs, tol = 0.01) {
  const a = seg.slice(0, 3), d = [seg[3] - a[0], seg[4] - a[1], seg[5] - a[2]], L = Math.hypot(...d);
  if (!(L > 1e-9)) return seg.slice();
  const u = d.map(v => v / L), iv = [];
  const off = (x, y, z) => { const wx = x - a[0], wy = y - a[1], wz = z - a[2], t = wx * u[0] + wy * u[1] + wz * u[2]; return [t, Math.hypot(wx - t * u[0], wy - t * u[1], wz - t * u[2])]; };
  for (let i = 0; i + 5 < segs.length; i += 6) {
    const [t0, e0] = off(segs[i], segs[i + 1], segs[i + 2]); if (e0 > tol) continue;
    const [t1, e1] = off(segs[i + 3], segs[i + 4], segs[i + 5]); if (e1 > tol) continue;
    iv.push(t0 < t1 ? [t0, t1] : [t1, t0]);
  }
  iv.sort((p, q) => p[0] - q[0]);
  let lo = 0, hi = L, grow = true;
  while (grow) { grow = false; for (const [s, e] of iv) if (s <= hi + tol && e >= lo - tol && (s < lo - 1e-9 || e > hi + 1e-9)) { lo = Math.min(lo, s); hi = Math.max(hi, e); grow = true; } }
  return [a[0] + lo * u[0], a[1] + lo * u[1], a[2] + lo * u[2], a[0] + hi * u[0], a[1] + hi * u[1], a[2] + hi * u[2]];
}
