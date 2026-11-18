// Haltekörper (nur zum Fräsen): gewählte ebene Flächen des Modells werden entlang ihrer Richtung (nach außen) bis
// zum Rand des Rohteils verlängert. Beim Rechnen zählt der Körper wie Teil – dort bleibt ein Steg zum Rohteil stehen,
// an dem das Teil später gegriffen wird. Bohrungen/Öffnungen in der Fläche bleiben frei, außer sie sind „gefüllt“.
// Alles in Maschinenkoordinaten (Dreiecke [x,y,z]*, 9 Werte je Dreieck), Ergebnis ebenso.
import { ShapeUtils, Vector2 } from 'three';
import { frameOf } from './snapgeo.js';
import { solidContains } from './stocksim.js';

// Punkt im Rohteil (Quader, Rundmaterial stehend/liegend, frei gedreht)?
export function stockContains(st, x, y, z, t = 1e-3) {
  if (st.type === 'solid') return solidContains(st, x, y, z, t);
  if (st.type === 'cyl') return Math.hypot(x - st.cx, y - st.cy) <= st.r + t && z >= st.zmin - t && z <= st.zmax + t;
  if (st.type === 'cylx') return Math.hypot(y - st.cy, z - st.zc) <= st.r + t && Math.abs(x - st.cx) <= st.len / 2 + t;
  if (st.type === 'cyly') return Math.hypot(x - st.cx, z - st.zc) <= st.r + t && Math.abs(y - st.cy) <= st.len / 2 + t;
  return x >= st.xmin - t && x <= st.xmax + t && y >= st.ymin - t && y <= st.ymax + t && z >= st.zmin - t && z <= st.zmax + t;
}
// Weg vom Punkt p in Richtung n bis zum Rand des Rohteils (das Rohteil ist konvex: Halbierung); außerhalb 0
function exitDist(st, p, n) {
  if (!stockContains(st, p[0], p[1], p[2], 0.01)) return 0;
  let lo = 0, hi = 2 * Math.hypot(st.xmax - st.xmin, st.ymax - st.ymin, st.zmax - st.zmin) + 1;
  for (let k = 0; k < 26; k++) { const t = (lo + hi) / 2; if (stockContains(st, p[0] + n[0] * t, p[1] + n[1] * t, p[2] + n[2] * t, 0)) lo = t; else hi = t; }
  return lo;
}
const triNormal = (P, o) => {
  const ux = P[o + 3] - P[o], uy = P[o + 4] - P[o + 1], uz = P[o + 5] - P[o + 2], vx = P[o + 6] - P[o], vy = P[o + 7] - P[o + 1], vz = P[o + 8] - P[o + 2];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
};
// Strahl p + t·d (t > 0) gegen alle Dreiecke: Anzahl Treffer (Möller–Trumbore)
function rayHits(P, p, d) {
  let c = 0;
  for (let o = 0; o < P.length; o += 9) {
    const e1 = [P[o + 3] - P[o], P[o + 4] - P[o + 1], P[o + 5] - P[o + 2]], e2 = [P[o + 6] - P[o], P[o + 7] - P[o + 1], P[o + 8] - P[o + 2]];
    const q = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
    const a = e1[0] * q[0] + e1[1] * q[1] + e1[2] * q[2]; if (Math.abs(a) < 1e-12) continue;
    const f = 1 / a, s = [p[0] - P[o], p[1] - P[o + 1], p[2] - P[o + 2]];
    const u = f * (s[0] * q[0] + s[1] * q[1] + s[2] * q[2]); if (u < 0 || u > 1) continue;
    const r = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
    const v = f * (d[0] * r[0] + d[1] * r[1] + d[2] * r[2]); if (v < 0 || u + v > 1) continue;
    if (f * (e2[0] * r[0] + e2[1] * r[1] + e2[2] * r[2]) > 1e-6) c++;
  }
  return c;
}
const area2 = (L) => { let a = 0; for (let i = 0, j = L.length - 1; i < L.length; j = i++) a += (L[j][0] - L[i][0]) * (L[j][1] + L[i][1]); return a / 2; };
export const inPoly = (pt, L) => { let c = false; for (let i = 0, j = L.length - 1; i < L.length; j = i++) { const [xi, yi] = L[i], [xj, yj] = L[j]; if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) c = !c; } return c; };

// Ebene Fläche (Gruppe g): Richtung nach außen, lokale Achsen R (Zeilen u, v, n), Höhe w der Ebene entlang n und die
// Randlinien in (u, v): outer = Außenränder, holes = Öffnungen (je mit Index des Außenrands). null, wenn nicht eben.
const faceCache = new WeakMap();   // Netz → (Gruppe → Ergebnis): Anklicken prüft dieselben Flächen oft
export function planarFace(pos, groups, g) {
  let c = faceCache.get(pos); if (!c) { c = new Map(); faceCache.set(pos, c); }
  if (!c.has(g)) c.set(g, planarFaceCalc(pos, groups, g));
  return c.get(g);
}
function planarFaceCalc(pos, groups, g) {
  const tris = []; for (let t = 0; t < groups.length; t++) if (groups[t] === g) tris.push(t);
  if (!tris.length) return null;
  let N = [0, 0, 0];
  for (const t of tris) { const n = triNormal(pos, t * 9); N[0] += n[0]; N[1] += n[1]; N[2] += n[2]; }
  const ln = Math.hypot(...N); if (!(ln > 0)) return null;
  N = N.map(v => v / ln);
  for (const t of tris) { const n = triNormal(pos, t * 9), l = Math.hypot(...n); if (l > 0 && (n[0] * N[0] + n[1] * N[1] + n[2] * N[2]) / l < 0.9995) return null; }   // ~1,8°
  // nach außen? Kurz vor der Fläche starten und die Treffer zählen (ungerade = im Teil, Richtung umdrehen)
  const big = tris.reduce((b, t) => { const a = Math.hypot(...triNormal(pos, t * 9)); return a > b[1] ? [t, a] : b; }, [tris[0], 0])[0], o = big * 9;
  const c = [0, 1, 2].map(i => (pos[o + i] + pos[o + 3 + i] + pos[o + 6 + i]) / 3);
  const tilt = [N[0] + 0.0123, N[1] - 0.0071, N[2] + 0.0037], tl = Math.hypot(...tilt), dir = tilt.map(v => v / tl);
  if (rayHits(pos, c.map((v, i) => v + N[i] * 1e-3), dir) % 2 === 1) N = N.map(v => -v);
  const R = frameOf(N), loc = (x, y, z) => [R[0][0] * x + R[0][1] * y + R[0][2] * z, R[1][0] * x + R[1][1] * y + R[1][2] * z];
  const w = R[2][0] * c[0] + R[2][1] * c[1] + R[2][2] * c[2];
  // Randkanten: genau einmal benutzt
  const key = (o2) => `${Math.round(pos[o2] * 1e4)},${Math.round(pos[o2 + 1] * 1e4)},${Math.round(pos[o2 + 2] * 1e4)}`;
  const V = new Map(), E = new Map();
  const vid = (o2) => { const k = key(o2); let v = V.get(k); if (!v) { v = { id: V.size, p: loc(pos[o2], pos[o2 + 1], pos[o2 + 2]) }; V.set(k, v); } return v.id; };
  const P2 = [];
  for (const t of tris) {
    const ids = [vid(t * 9), vid(t * 9 + 3), vid(t * 9 + 6)];
    for (let k = 0; k < 3; k++) {
      const a = ids[k], b = ids[(k + 1) % 3]; if (a === b) continue;
      const ek = a < b ? a + '_' + b : b + '_' + a, e = E.get(ek);
      if (e) e.n++; else E.set(ek, { a, b, n: 1 });
    }
  }
  for (const v of V.values()) P2[v.id] = v.p;
  const next = new Map();
  for (const e of E.values()) if (e.n === 1) { (next.get(e.a) || next.set(e.a, []).get(e.a)).push(e.b); (next.get(e.b) || next.set(e.b, []).get(e.b)).push(e.a); }
  const loops = [], used = new Set();
  for (const s of next.keys()) {
    if (used.has(s)) continue;
    const L = [s]; used.add(s); let prev = -1, cur = s;
    for (;;) {
      const nb = (next.get(cur) || []).find(x => x !== prev && (!used.has(x) || (x === s && L.length > 2)));
      if (nb === undefined || nb === s) break;
      used.add(nb); L.push(nb); prev = cur; cur = nb;
    }
    if (L.length >= 3) loops.push(L.map(i => P2[i]));
  }
  // Verschachtelung: gerade Tiefe = Außenrand, ungerade = Öffnung im kleinsten umschließenden Außenrand
  const depth = loops.map((L, i) => loops.filter((M, j) => j !== i && Math.abs(area2(M)) > Math.abs(area2(L)) && inPoly(L[0], M)).length);
  const outer = [], holes = [];
  loops.forEach((L, i) => { if (depth[i] % 2 === 0) outer.push(L); });
  loops.forEach((L, i) => {
    if (depth[i] % 2 === 0) return;
    let best = -1, ba = Infinity;
    outer.forEach((M, j) => { const a = Math.abs(area2(M)); if (a > Math.abs(area2(L)) && a < ba && inPoly(L[0], M)) { ba = a; best = j; } });
    if (best >= 0) holes.push({ loop: L, outer: best });
  });
  if (!outer.length) return null;
  return { n: N, R, w, outer, holes };
}

// Randlinie gleichmäßig unterteilen (höchstens s mm je Stück)
function resample(L, s) {
  const out = [];
  for (let i = 0; i < L.length; i++) {
    const a = L[i], b = L[(i + 1) % L.length], k = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / s));
    for (let j = 0; j < k; j++) out.push([a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k]);
  }
  return out;
}

// Haltekörper aus items = [{ g, len, fill: [[x,y,z], …] }] (len: höchstens so weit in mm, sonst bis zum Rohteilrand; fill:
// Punkte in Öffnungen, die gefüllt werden sollen – ein Punkt gilt für die Öffnung, in die er entlang der Flächenrichtung
// fällt). Liefert { pos, faces: [{ g, ok, n, holes, filled, reach }] } (reach: größter Weg bis zum Rohteilrand).
export function holderMesh(pos, groups, items, st) {
  const out = [], faces = [];
  for (const it of items || []) {
    const F = planarFace(pos, groups, it.g);
    if (!F) { faces.push({ g: it.g, ok: false }); continue; }
    const { R, w, n } = F, [U, Vv] = R;
    const W = (u, v) => [U[0] * u + Vv[0] * v + n[0] * w, U[1] * u + Vv[1] * v + n[1] * w, U[2] * u + Vv[2] * v + n[2] * w];
    const fillUV = (it.fill || []).map(p => [U[0] * p[0] + U[1] * p[1] + U[2] * p[2], Vv[0] * p[0] + Vv[1] * p[1] + Vv[2] * p[2]]);
    const filled = F.holes.map(hh => fillUV.some(q => inPoly(q, hh.loop)));
    // Feinheit: gekrümmte Rohteilränder (Rundmaterial) brauchen dichte Punkte; große Flächen gröber
    let A = 0; for (const L of F.outer) A += Math.abs(area2(L));
    const s = Math.max(1.5, Math.sqrt(A / 6000));
    const cap = +it.len > 0 ? +it.len : Infinity;
    let reach = 0;
    const len = new Map(), L = (u, v) => { const k = Math.round(u * 1e4) + ',' + Math.round(v * 1e4); let d = len.get(k); if (d === undefined) { d = exitDist(st, W(u, v), n); if (d > reach) reach = d; d = Math.min(d, cap); len.set(k, d); } return d; };
    const far = (u, v) => { const p = W(u, v), d = L(u, v); return [p[0] + n[0] * d, p[1] + n[1] * d, p[2] + n[2] * d]; };
    const tri = (a, b, c) => out.push(...a, ...b, ...c);
    F.outer.forEach((O, oi) => {
      const contour = resample(O, s);
      const hs = F.holes.filter((hh, hi) => hh.outer === oi && !filled[hi]).map(hh => resample(hh.loop, s));
      // Ränder: Außenrand und offene Öffnungen als Wände (Fläche → Rohteilrand)
      for (const Lp of [contour, ...hs]) for (let i = 0; i < Lp.length; i++) {
        const a = Lp[i], b = Lp[(i + 1) % Lp.length], a0 = W(...a), b0 = W(...b), a1 = far(...a), b1 = far(...b);
        tri(a0, b0, b1); tri(a0, b1, a1);
      }
      // Stirnseite am Rohteilrand: Dreiecke so lange halbieren, bis jede Kante ≤ s (folgt gewölbten Rändern)
      const pts = contour.concat(...hs), T = ShapeUtils.triangulateShape(contour.map(([x, y]) => new Vector2(x, y)), hs.map(hh => hh.map(([x, y]) => new Vector2(x, y))));
      const stack = T.map(([i, j, k]) => [pts[i], pts[j], pts[k]]);
      let guard = 0;
      while (stack.length && guard++ < 400000) {
        const [a, b, c] = stack.pop();
        const ab = Math.hypot(b[0] - a[0], b[1] - a[1]), bc = Math.hypot(c[0] - b[0], c[1] - b[1]), ca = Math.hypot(a[0] - c[0], a[1] - c[1]), m = Math.max(ab, bc, ca);
        if (m <= s * 1.01) { tri(far(...a), far(...b), far(...c)); continue; }
        if (m === ab) { const q = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; stack.push([a, q, c], [q, b, c]); }
        else if (m === bc) { const q = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2]; stack.push([a, b, q], [a, q, c]); }
        else { const q = [(c[0] + a[0]) / 2, (c[1] + a[1]) / 2]; stack.push([a, b, q], [q, b, c]); }
      }
    });
    faces.push({ g: it.g, ok: true, n, holes: F.holes.length, filled: filled.filter(Boolean).length, reach });
  }
  return { pos: new Float32Array(out), faces };
}

// Welche Öffnung einer gewählten Fläche liegt unter dem Punkt p (entlang der Flächenrichtung)? → Index oder -1
export function holeAt(pos, groups, g, p) {
  const F = planarFace(pos, groups, g); if (!F) return -1;
  const [U, Vv] = F.R, q = [U[0] * p[0] + U[1] * p[1] + U[2] * p[2], Vv[0] * p[0] + Vv[1] * p[1] + Vv[2] * p[2]];
  return F.holes.findIndex(hh => inPoly(q, hh.loop));
}
// Mittelpunkt (Maschinenkoordinaten, in der Flächenebene) jeder Öffnung einer Fläche – zum Füllen aller Öffnungen
export function holeCenters(pos, groups, g) {
  const F = planarFace(pos, groups, g); if (!F) return [];
  const [U, Vv, n] = F.R;
  return F.holes.map(({ loop }) => {
    // ein Punkt sicher in der Öffnung: Mitte der Eckpunkte, sonst ein Punkt knapp neben einer Kante nach innen
    let u = 0, v = 0; for (const [a, b] of loop) { u += a; v += b; } u /= loop.length; v /= loop.length;
    if (!inPoly([u, v], loop)) {
      const [a, b] = [loop[0], loop[1]], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], d = [b[1] - a[1], a[0] - b[0]], l = Math.hypot(...d) || 1;
      for (const sg of [1, -1]) { const t = [m[0] + sg * d[0] / l * 0.01, m[1] + sg * d[1] / l * 0.01]; if (inPoly(t, loop)) { u = t[0]; v = t[1]; break; } }
    }
    return [U[0] * u + Vv[0] * v + n[0] * F.w, U[1] * u + Vv[1] * v + n[1] * F.w, U[2] * u + Vv[2] * v + n[2] * F.w];
  });
}
