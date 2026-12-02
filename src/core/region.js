// Bearbeitungsbereich: gezeichnete Formen (Rechteck/Kreis/Polygon, einschließen/ausschließen)
// und gewählte Modellflächen -> Rastermaske. Danach Werkzeug-Begrenzung (innen/Mitte/außen).

import { Grid, edt, rasterPolygon } from './grid.js';
import { isoContours } from './contour.js';
import { simplify } from './toolpath.js';

export function shapeToPolygon(s) {
  if (s.type === 'rect') {
    const x0 = Math.min(s.x0, s.x1), x1 = Math.max(s.x0, s.x1), y0 = Math.min(s.y0, s.y1), y1 = Math.max(s.y0, s.y1);
    return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  }
  if (s.type === 'circle') {
    const n = Math.max(24, Math.min(256, Math.ceil(s.r * 4)));
    const p = [];
    for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2; p.push([s.cx + s.r * Math.cos(a), s.cy + s.r * Math.sin(a)]); }
    return p;
  }
  return s.pts || [];
}

// Dreiecke (Projektion) in Maske füllen
function rasterTriangles(pos, tris, grid, mask) {
  for (const t of tris) {
    const o = t * 9;
    rasterPolygon([[pos[o], pos[o + 1]], [pos[o + 3], pos[o + 4]], [pos[o + 6], pos[o + 7]]], grid, mask, 1);
  }
  // dünne senkrechte Flächen: Kanten mitnehmen
  for (const t of tris) {
    const o = t * 9;
    for (let e = 0; e < 3; e++) {
      const a = o + e * 3, b = o + ((e + 1) % 3) * 3;
      const L = Math.hypot(pos[b] - pos[a], pos[b + 1] - pos[a + 1]);
      const n = Math.max(1, Math.ceil(L / grid.h * 2));
      for (let s = 0; s <= n; s++) {
        const x = pos[a] + (pos[b] - pos[a]) * s / n, y = pos[a + 1] + (pos[b + 1] - pos[a + 1]) * s / n;
        const i = Math.floor(grid.gx(x)), j = Math.floor(grid.gy(y));
        if (i >= 0 && j >= 0 && i < grid.nx && j < grid.ny) mask[j * grid.nx + i] = 1;
      }
    }
  }
}

// Maske aus Modell-Dreiecken (Draufsicht), z. B. nur die Flächen einer Höhe (Fase: Kanten gewählter Flächen)
export function trianglesMask(pos, tris, grid) { const m = new Uint8Array(grid.n); rasterTriangles(pos, tris, grid, m); return m; }

// Positive Auswahl (bearbeiten: Formen + Flächen) und negative Auswahl (nicht bearbeiten: Formen + Flächen, facesEx)
// als getrennte Masken; inc = null: keine Einschränkung, exc = null: nichts ausgeschlossen.
// Der „3D-Modell-Umriss + Abstand“ (silhouette) ist die äußere Grenze: gezeichnete Formen und gewählte Flächen wählen
// darin aus (Schnittmenge), statt sich zu ihm zu addieren – sonst blieb beim Rechteck um einen Schriftzug trotzdem das
// ganze Modell im Bereich (Nutzermeldung 02.12.2026). Nur Umriss oder nur Formen: wie bisher.
export function regionMasks(boundary, grid, meshPos) {
  if (!boundary) return { inc: null, exc: null };
  const shapes = boundary.shapes || [], faces = boundary.faces || [], facesEx = boundary.facesEx || [];
  const incl = shapes.filter(s => s.mode !== 'exclude'), excl = shapes.filter(s => s.mode === 'exclude');
  const sil = incl.filter(s => s.silhouette), man = incl.filter(s => !s.silhouette);
  let inc = null, exc = null;
  if (man.length || faces.length) {
    inc = new Uint8Array(grid.n);
    for (const s of man) rasterPolygon(shapeToPolygon(s), grid, inc, 1);
    if (faces.length && meshPos) rasterTriangles(meshPos, faces, grid, inc);
  }
  if (sil.length) {
    const ms = new Uint8Array(grid.n);
    for (const s of sil) rasterPolygon(shapeToPolygon(s), grid, ms, 1);
    if (inc) { for (let k = 0; k < grid.n; k++) if (!ms[k]) inc[k] = 0; } else inc = ms;
  }
  if (excl.length || facesEx.length) {
    exc = new Uint8Array(grid.n);
    for (const s of excl) rasterPolygon(shapeToPolygon(s), grid, exc, 1);
    if (facesEx.length && meshPos) rasterTriangles(meshPos, facesEx, grid, exc);
  }
  return { inc, exc };
}
// Liefert Maske (1 = Bereich) oder null, wenn keine Einschränkung
export function regionMask(boundary, grid, meshPos) {
  const { inc, exc } = regionMasks(boundary, grid, meshPos);
  if (!inc && !exc) return null;
  const m = inc || new Uint8Array(grid.n).fill(1);
  if (exc) for (let k = 0; k < grid.n; k++) if (exc[k]) m[k] = 0;
  return m;
}

// Maske um dist (mm) vergrößern (>0) oder verkleinern (<0)
export function offsetMask(mask, grid, dist) {
  const n = grid.n, r = Math.abs(dist) / grid.h;
  if (r < 1e-6) return mask.slice();
  const out = new Uint8Array(n);
  if (dist > 0) {
    const d2 = edt(mask, grid.nx, grid.ny);
    const lim = r * r;
    for (let k = 0; k < n; k++) out[k] = d2[k] <= lim ? 1 : 0;
  } else {
    const inv = new Uint8Array(n);
    for (let k = 0; k < n; k++) inv[k] = mask[k] ? 0 : 1;
    const d2 = edt(inv, grid.nx, grid.ny);
    const lim = r * r;
    for (let k = 0; k < n; k++) out[k] = d2[k] > lim ? 1 : 0;
  }
  return out;
}

// Außen/innen je Ebene z: „innen“ = vom Modell ringsum umschlossene Bereiche (Taschen, Nuten, Vertiefungen
// oben im Modell), „außen“ = alles, was auf dieser Höhe von der Seite zugänglich ist. Filtert die erlaubten
// Werkzeugmitten A in place. Hc: Modellhöhe je Zelle. Liefert die Zahl der verbleibenden Zellen.
export function filterSides(A, Hc, grid, z, inner, outer) {
  const n = grid.n;
  if (inner && outer) { let c = 0; for (let k = 0; k < n; k++) c += A[k]; return c; }
  const { nx, ny } = grid, reach = new Uint8Array(n), st = [];
  const free = (k) => !(Hc[k] > z + 1e-4);
  const push = (k) => { if (!reach[k] && free(k)) { reach[k] = 1; st.push(k); } };
  for (let i = 0; i < nx; i++) { push(i); push((ny - 1) * nx + i); }
  for (let j = 0; j < ny; j++) { push(j * nx); push(j * nx + nx - 1); }
  while (st.length) {
    const k = st.pop(), i = k % nx, j = (k / nx) | 0;
    if (i > 0) push(k - 1); if (i < nx - 1) push(k + 1); if (j > 0) push(k - nx); if (j < ny - 1) push(k + nx);
  }
  let c = 0;
  for (let k = 0; k < n; k++) { if (A[k] && !(reach[k] ? outer : inner)) A[k] = 0; c += A[k]; }
  return c;
}

// Außen/innen aus dem Reiter „Bereich“: je Seite ein/aus und höchstens bis zu einer Tiefe ab Rohteil oben
// (innerLimit/innerDepth, outerLimit/outerDepth). at(z): welche Seiten auf Höhe z bearbeitet werden dürfen.
export function sideRule(boundary, stockTop) {
  const b = boundary || {}, inner = b.inner !== false, outer = b.outer !== false;
  const lim = (on, d) => (on ? stockTop - Math.max(0, +d || 0) : -Infinity);
  const zIn = inner ? lim(b.innerLimit, b.innerDepth) : -Infinity, zOut = outer ? lim(b.outerLimit, b.outerDepth) : -Infinity;
  // innen fräsen: 'pocket' nur Taschen (Fräser bis zum Boden, Standard – wie bis 02.12.), 'free' samt engen Ausläufern,
  // 'all' alles innerhalb des Randes (auch Rand und erhöhte flache Stellen)
  const innerMode = ['pocket', 'free', 'all'].includes(b.innerMode) ? b.innerMode : 'pocket';
  return { inner, outer, zIn, zOut, innerMode, all: inner && outer && zIn === -Infinity && zOut === -Infinity,
    limits: [zIn, zOut].filter(z => z > -Infinity),
    at: (z) => [inner && z >= zIn - 1e-4, outer && z >= zOut - 1e-4] };
}
// Tiefengrenze je Seite für Schlichtbahnen (Parallel, Wasserlinie): ban(k, z) = ein Punkt auf Zelle k in Höhe z liegt
// unter der Grenze seiner Seite. Die Seite gilt wie beim Schruppen auf Höhe der Grenze (vom Rohteilrand frei erreichbar
// = außen). Ohne Grenze: null.
export function sideBan(boundary, stockTop, Hc, grid) {
  const side = sideRule(boundary, stockTop), M = [];
  for (const [z, sd] of [[side.zIn, 'inner'], [side.zOut, 'outer']]) {
    if (!(z > -Infinity)) continue;
    const A = new Uint8Array(grid.n).fill(1); filterSides(A, Hc, grid, z, sd === 'inner', sd === 'outer');
    M.push([z, A]);
  }
  if (!M.length) return null;
  const ban = (k, z) => M.some(([zl, A]) => z < zl - 1e-4 && A[k]);
  ban.floor = (k) => { let f = -Infinity; for (const [zl, A] of M) if (A[k] && zl > f) f = zl; return f; };
  return ban;
}
// filterSides nach sideRule (nichts zu tun, wenn auf dieser Höhe beide Seiten erlaubt sind)
// CL (optional): Höhe der Werkzeugspitze je Zelle für diesen Fräser – entscheidet, welche Taschen für die Säule zählen.
export function filterRule(A, Hc, grid, z, rule, CL = null, toolR = 0) {
  const [i, o] = rule.at(z);
  if (!(i && !o)) return filterSides(A, Hc, grid, z, i, o);
  // nur innen: auch die Säule über einer Tasche zählt als innen (sonst bliebe über der Wandoberkante alles stehen und die
  // erste Ebene darunter trüge die ganze Höhe auf einmal ab). Säule = Zelle, die auf irgendeiner Höhe innen ist:
  // Höhe < Überlaufhöhe (niedrigste Höhe, ab der sie vom Rasterrand frei erreichbar ist).
  // Mit CL zählt nur eine Tasche, in die dieser Fräser tiefer als bis zum Taschenrand hineinkommt. Am Modell (Hc) allein
  // galten auch Raster-Gruben als Tasche, etwa einzelne Randzellen einer zugefüllten Bohrung (Mitte der Zelle im Loch,
  // Zelle selbst am Rand): Über den Schraubenlöchern im Flansch neben dem Kurbelgehäuse wurde dann die Luft bis zur
  // Rohteil-Oberseite als „innen“ geräumt, mit Rampen außen am Gehäuse, obwohl „Außen bearbeiten“ aus war (24.11.2026).
  //
  // Wie weit „innen“ reicht, wählt rule.innerMode (Reiter Bereich, „Innen fräsen“, Nutzerwunsch 02.12.2026):
  //  'pocket' – nur diese Säulen (Standard, wie bis 02.12.);
  //  'free'   – dazu die ganze freie Fläche der Tasche innerhalb ihres Randes, auch enge Ausläufer (Zacken),
  //             in die der Fräser nicht bis zum Boden kommt: dort bis auf Randhöhe;
  //  'all'    – alles innerhalb des Randes, auch Rand und erhöhte flache Stellen darin (Blatt mit breitem Rand);
  //             niedrigere Flansche außen nicht. Fräsermitten dann mindestens den Fräserradius vom Außenbereich weg.
  const n = grid.n, B = new Uint8Array(n); B.set(A);
  filterSides(B, Hc, grid, z, true, false);
  const H = CL && CL.length === n ? CL : Hc, sp = spillHeights(H, grid), mode = rule.innerMode || 'pocket';
  const col = mode === 'pocket' ? null : enclosedCols(Hc, H, grid, toolR, mode === 'all');
  let c = 0;
  for (let k = 0; k < n; k++) { if (A[k] && !B[k] && !(col && col[k]) && !(H[k] < sp[k] - 1e-4 && !(H[k] > z + 1e-4))) A[k] = 0; c += A[k]; }
  return c;
}
// Bereich innerhalb der Ränder der Taschen, in die der Fräser hineinkommt (H = Höhe der Fräserspitze je Zelle, tiefer als
// ihre Überlaufhöhe): am Modell selbst (Hc) – je Überlaufhöhe des Modells L die Zellen, die knapp unter L vom Rasterrand
// nicht frei erreichbar sind, zusammenhängend mit der Tasche. (An H gemessen läge der Umriss um den Fräserradius zu weit
// außen.) walls = false: nur die freien Zellen (Modell unter L) – die Tasche mit engen Ausläufern; walls = true: auch
// Rand und erhöhte Stellen, dann Fräsermitten mindestens toolR vom Außenbereich weg (sonst schnitte der Fräser über den
// Umriss hinaus nach außen). Zwischengespeichert je (Hc, H, toolR, walls).
const ENCL = new WeakMap();
export function enclosedCols(Hc, H, grid, toolR = 0, walls = true) {
  let per = ENCL.get(H); if (!per || per.Hc !== Hc) ENCL.set(H, per = { Hc, m: new Map() });
  const key = (walls ? 'w' : 'f') + toolR; if (per.m.has(key) && per.m.get(key).length === grid.n) return per.m.get(key);
  const { nx, ny } = grid, n = grid.n, sp = spillHeights(H, grid), spM = H === Hc ? sp : spillHeights(Hc, grid), r = new Uint8Array(n);
  // Taschenzellen je Überlaufhöhe (auf 0,001 mm), höchstens 64 Höhen – die größten zuerst
  const byL = new Map();
  for (let k = 0; k < n; k++) if (H[k] < sp[k] - 1e-4 && isFinite(spM[k]) && Hc[k] < spM[k] - 1e-4) { const L = Math.round(spM[k] * 1000) / 1000; let a = byL.get(L); if (!a) byL.set(L, a = []); a.push(k); }
  const levels = [...byL].sort((a, b) => b[1].length - a[1].length).slice(0, 64);
  const reach = new Uint8Array(n), seen = new Uint8Array(n), st = [], rW = new Uint8Array(n), rF = new Uint8Array(n);
  for (const [L, seeds] of levels) {
    // vom Rasterrand frei erreichbar knapp unter der Überlaufhöhe des Modells
    reach.fill(0);
    const free = (k) => !(Hc[k] > L - 1e-3);
    const push = (k) => { if (!reach[k] && free(k)) { reach[k] = 1; st.push(k); } };
    for (let i = 0; i < nx; i++) { push(i); push((ny - 1) * nx + i); }
    for (let j = 0; j < ny; j++) { push(j * nx); push(j * nx + nx - 1); }
    while (st.length) { const k = st.pop(), i = k % nx; if (i > 0) push(k - 1); if (i < nx - 1) push(k + 1); if (k >= nx) push(k - nx); if (k < n - nx) push(k + nx); }
    // von den Taschenzellen aus alles Nicht-Erreichbare dazu (rW, mit Rand), daneben nur die freien Zellen (rF)
    for (const [dst, wl] of [[rW, true], [rF, false]]) {
      seen.fill(0);
      for (const k0 of seeds) { if (seen[k0] || reach[k0]) continue; seen[k0] = 1; st.push(k0);
        while (st.length) { const k = st.pop(), i = k % nx; dst[k] = 1;
          for (const q of [i > 0 ? k - 1 : -1, i < nx - 1 ? k + 1 : -1, k >= nx ? k - nx : -1, k < n - nx ? k + nx : -1]) if (q >= 0 && !seen[q] && !reach[q] && (wl || free(q))) { seen[q] = 1; st.push(q); } } }
    }
  }
  // Fräsermitten mindestens toolR vom Außenbereich (außerhalb des Randes, auf keiner der Höhen eingeschlossen) – sonst
  // schnitte der Fräser über einem schmalen Rand nach außen
  if (toolR > 0) {
    const out = new Uint8Array(n); for (let k = 0; k < n; k++) out[k] = rW[k] ? 0 : 1;
    const d = edt(out, nx, ny), lim = (toolR / grid.h + 0.5) ** 2;
    for (let k = 0; k < n; k++) if (rW[k] && d[k] < lim) rW[k] = 0;
  }
  for (let k = 0; k < n; k++) r[k] = rW[k] && (walls || rF[k]) ? 1 : 0;
  per.m.set(key, r);
  return r;
}
// Überlaufhöhe je Zelle: kleinste Höhe, ab der ein Weg vom Rasterrand zur Zelle nirgends über das Modell führt
// (Minimum über alle Wege des Maximums der Modellhöhe; Priority-Flood). Gemerkt je Höhenkarte.
const SPILL = new WeakMap();
export function spillHeights(Hc, grid) {
  let r = SPILL.get(Hc); if (r && r.length === grid.n) return r;
  const { nx, ny } = grid, n = grid.n; r = new Float32Array(n).fill(Infinity);
  const done = new Uint8Array(n), hk = [], hz = [];
  const up = (i) => { while (i > 0) { const p = (i - 1) >> 1; if (hz[p] <= hz[i]) break; [hz[p], hz[i]] = [hz[i], hz[p]]; [hk[p], hk[i]] = [hk[i], hk[p]]; i = p; } };
  const down = (i) => { const m = hz.length; for (;;) { const l = 2 * i + 1, rr = l + 1; let b = i; if (l < m && hz[l] < hz[b]) b = l; if (rr < m && hz[rr] < hz[b]) b = rr; if (b === i) break; [hz[b], hz[i]] = [hz[i], hz[b]]; [hk[b], hk[i]] = [hk[i], hk[b]]; i = b; } };
  const push = (k, z) => { hk.push(k); hz.push(z); up(hk.length - 1); };
  const pop = () => { const k = hk[0], z = hz[0], lk = hk.pop(), lz = hz.pop(); if (hk.length) { hk[0] = lk; hz[0] = lz; down(0); } return [k, z]; };
  for (let i = 0; i < nx; i++) for (const k of [i, (ny - 1) * nx + i]) if (!done[k]) { done[k] = 1; r[k] = Hc[k]; push(k, Hc[k]); }
  for (let j = 0; j < ny; j++) for (const k of [j * nx, j * nx + nx - 1]) if (!done[k]) { done[k] = 1; r[k] = Hc[k]; push(k, Hc[k]); }
  while (hk.length) {
    const [k, z] = pop(), i = k % nx, j = (k / nx) | 0;
    const nb = (q) => { if (done[q]) return; done[q] = 1; r[q] = Math.max(z, Hc[q]); push(q, r[q]); };
    if (i > 0) nb(k - 1); if (i < nx - 1) nb(k + 1); if (j > 0) nb(k - nx); if (j < ny - 1) nb(k + nx);
  }
  SPILL.set(Hc, r);
  return r;
}

// Erlaubte Werkzeugmitten aus Bereich + Begrenzungsart. Die Begrenzungsart gilt für die positive Auswahl;
// ausgeschlossene Bereiche berührt der Fräser nie (um den Fräserradius vergrößert, egal welche Begrenzungsart).
export function centerMask(boundary, grid, meshPos, toolR) {
  const { inc, exc } = regionMasks(boundary, grid, meshPos);
  if (!inc && !exc) return null;
  const off = Number(boundary.offset || 0);
  const mode = boundary.containment || 'inside';
  let d = off;
  if (mode === 'inside') d = off - toolR;
  else if (mode === 'outside') d = off + toolR;
  const m = inc ? offsetMask(inc, grid, d) : new Uint8Array(grid.n).fill(1);
  if (exc) { const e = offsetMask(exc, grid, toolR + 0.5 * grid.h); for (let k = 0; k < grid.n; k++) if (e[k]) m[k] = 0; }
  return m;
}
// Vorzeichenbehafteter Abstand zu einem Vieleck mit vielen Ecken (z. B. 3D-Modell-Umriss eines Blatts, Tausende Ecken):
// dasselbe Ergebnis wie die einfache Schleife über alle Kanten, aber mit Kanten-Eimern – innen/außen nur über die Kanten
// im y-Streifen des Punkts, Abstand ringweise um den Punkt, bis kein näherer Eimer mehr kommen kann. Vorher kostete die
// Schlichtrunde einer Restbearbeitung im Rechteck um eine Schrift 118 von 129 s Rechenzeit (Nutzermeldung 02.12.2026).
function polySdFast(p) {
  const m = p.length;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, perim = 0;
  for (let i = 0, j = m - 1; i < m; j = i++) { const [xi, yi] = p[i]; x0 = Math.min(x0, xi); x1 = Math.max(x1, xi); y0 = Math.min(y0, yi); y1 = Math.max(y1, yi); perim += Math.hypot(p[j][0] - xi, p[j][1] - yi); }
  const cs = Math.max(1e-3, Math.min(Math.max(x1 - x0, y1 - y0) / 4, Math.max(4 * perim / m, Math.sqrt((x1 - x0) * (y1 - y0) / m) * 2, 0.05)));
  const nx = Math.max(1, Math.ceil((x1 - x0) / cs) + 1), ny = Math.max(1, Math.ceil((y1 - y0) / cs) + 1);
  const cells = new Map(), bands = Array.from({ length: ny }, () => []);
  for (let i = 0, j = m - 1; i < m; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    const ia = Math.floor((Math.min(xi, xj) - x0) / cs), ib = Math.floor((Math.max(xi, xj) - x0) / cs), ja = Math.floor((Math.min(yi, yj) - y0) / cs), jb = Math.floor((Math.max(yi, yj) - y0) / cs);
    for (let jj = ja; jj <= jb; jj++) { bands[jj].push(i); for (let ii = ia; ii <= ib; ii++) { const k = jj * nx + ii; let a = cells.get(k); if (!a) cells.set(k, a = []); a.push(i); } }
  }
  const segD = (i, x, y) => { const j = i === 0 ? m - 1 : i - 1, [xi, yi] = p[i], [xj, yj] = p[j], dx = xj - xi, dy = yj - yi, t = Math.max(0, Math.min(1, ((x - xi) * dx + (y - yi) * dy) / (dx * dx + dy * dy || 1e-12))); return Math.hypot(x - xi - t * dx, y - yi - t * dy); };
  return (x, y) => {
    // innen/außen: Strahl nach rechts, nur Kanten im Streifen (Kanten, die y überspannen, liegen alle in diesem Streifen)
    let c = false;
    const jb = Math.floor((y - y0) / cs);
    if (jb >= 0 && jb < ny) for (const i of bands[jb]) { const j = i === 0 ? m - 1 : i - 1, [xi, yi] = p[i], [xj, yj] = p[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; }
    // Abstand: Ringe um die Zelle des Punkts (auch außerhalb des Rasters geklemmt)
    const gi = Math.floor((x - x0) / cs), gj = Math.floor((y - y0) / cs);
    const ci = Math.max(0, Math.min(nx - 1, gi)), cj = Math.max(0, Math.min(ny - 1, gj));
    const off = Math.max(0, Math.hypot(Math.max(0, x0 - x, x - (x0 + nx * cs)), Math.max(0, y0 - y, y - (y0 + ny * cs))));
    let d = Infinity;
    for (let r = 0; r <= nx + ny; r++) {
      for (let jj = cj - r; jj <= cj + r; jj++) {
        if (jj < 0 || jj >= ny) continue;
        const edge = jj === cj - r || jj === cj + r;
        for (let ii = ci - r; ii <= ci + r; ii += edge ? 1 : 2 * r || 1) {
          if (ii < 0 || ii >= nx) continue;
          const a = cells.get(jj * nx + ii); if (a) for (const i of a) { const v = segD(i, x, y); if (v < d) d = v; }
        }
      }
      // weitere Ringe liegen mindestens so weit weg (Punkt außerhalb: rechter Winkel an der Projektion auf das Raster)
      if (d * d <= off * off + (r * cs) ** 2) break;
    }
    return c ? d : -d;
  };
}
// Genauer Abstand der Fräsermitte zur Grenze des erlaubten Bereichs (> 0 = erlaubt), dieselbe Regel wie centerMask,
// aber ohne Raster: Kreise exakt, sonst Vieleck. Nur gezeichnete Formen – mit Modellflächen im Bereich null.
export function centerMargin(boundary, toolR, h) {
  const shapes = boundary?.shapes || [];
  if (!shapes.length || (boundary.faces || []).length || (boundary.facesEx || []).length) return null;
  const sd = (s) => {   // vorzeichenbehafteter Abstand zum Rand der Form, > 0 innen
    if (s.type === 'circle') return (x, y) => s.r - Math.hypot(x - s.cx, y - s.cy);
    const p = shapeToPolygon(s); if (p.length < 3) return null;
    if (p.length > 64) return polySdFast(p);
    return (x, y) => {
      let d = Infinity, c = false;
      for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
        const [xi, yi] = p[i], [xj, yj] = p[j];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
        const dx = xj - xi, dy = yj - yi, t = Math.max(0, Math.min(1, ((x - xi) * dx + (y - yi) * dy) / (dx * dx + dy * dy || 1e-12)));
        d = Math.min(d, Math.hypot(x - xi - t * dx, y - yi - t * dy));
      }
      return c ? d : -d;
    };
  };
  const inc = shapes.filter(s => s.mode !== 'exclude' && !s.silhouette).map(sd), exc = shapes.filter(s => s.mode === 'exclude').map(sd);
  const sil = shapes.filter(s => s.mode !== 'exclude' && s.silhouette).map(sd);
  if (inc.some(f => !f) || exc.some(f => !f) || sil.some(f => !f)) return null;
  const off = Number(boundary.offset || 0), mode = boundary.containment || 'inside';
  const d = mode === 'inside' ? off - toolR : mode === 'outside' ? off + toolR : off, ex = toolR + 0.5 * h;
  return (x, y) => {
    let m = Infinity;
    // Umriss als äußere Grenze: Schnittmenge mit den gezeichneten Formen (regionMasks)
    if (inc.length) { let b = -Infinity; for (const f of inc) b = Math.max(b, f(x, y)); m = b + d; }
    if (sil.length) { let b = -Infinity; for (const f of sil) b = Math.max(b, f(x, y)); m = Math.min(m, b + d); }
    for (const f of exc) m = Math.min(m, -f(x, y) - ex);
    return m;
  };
}
// Punkt (x, y) in der positiven und nicht in der negativen Auswahl gezeichneter Formen (für Bohren/Gewinde: Bohrungsmitte)
export function pointInRegion(boundary, x, y) {
  const shapes = boundary?.shapes || [];
  const inPoly = (p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, yi] = p[i], [xj, yj] = p[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  const incl = shapes.filter(s => s.mode !== 'exclude'), excl = shapes.filter(s => s.mode === 'exclude');
  const sil = incl.filter(s => s.silhouette), man = incl.filter(s => !s.silhouette);
  if (man.length && !man.some(s => inPoly(shapeToPolygon(s)))) return false;
  if (sil.length && !sil.some(s => inPoly(shapeToPolygon(s)))) return false;
  return !excl.some(s => inPoly(shapeToPolygon(s)));
}

// Umriss des Modells von oben (Silhouette), um offset mm vergrößert, als Polygone (nur Außenkonturen,
// Durchbrüche im Modell gehören zum Bereich). Für die Schnellwahl „nur Modell“. offset < 0 verkleinert.
export function silhouetteShapes(pos, offset = 0, maxCells = 800) {
  let xmin = Infinity, ymin = Infinity, xmax = -Infinity, ymax = -Infinity;
  for (let i = 0; i < pos.length; i += 3) { const x = pos[i], y = pos[i + 1]; if (x < xmin) xmin = x; if (x > xmax) xmax = x; if (y < ymin) ymin = y; if (y > ymax) ymax = y; }
  if (!isFinite(xmin)) return [];
  const off = +offset || 0, grow = Math.max(0, off);   // < 0: Umriss nach innen verkleinert
  const h = Math.max(0.05, (Math.max(xmax - xmin, ymax - ymin) + 2 * grow) / maxCells);
  const grid = Grid.around(xmin - grow, ymin - grow, xmax + grow, ymax + grow, h, 3 * h);
  const m = new Uint8Array(grid.n);
  rasterTriangles(pos, Array.from({ length: pos.length / 9 }, (_, i) => i), grid, m);
  const mo = off ? offsetMask(m, grid, off) : m;
  const F = new Float32Array(grid.n);
  for (let k = 0; k < grid.n; k++) F[k] = mo[k] ? -1 : 1;
  const polys = [];
  for (const L of isoContours(F, grid.nx, grid.ny)) {
    if (!L.closed) continue;
    const q = simplify(L.pts, 2, 0.4);
    const p = []; for (let i = 0; i < q.length; i += 2) p.push([grid.wx(q[i]), grid.wy(q[i + 1])]);
    if (p.length > 3 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < 1e-6) p.pop();
    let a = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] - p[i][0]) * (p[j][1] + p[i][1]);
    if (Math.abs(a / 2) > 4 * h * h) polys.push(p);
  }
  const inside = (pt, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) c = !c; } return c; };
  return polys.filter((p, i) => !polys.some((o, j) => j !== i && inside(p[0], o)));
}
