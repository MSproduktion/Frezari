// Rasterbasis für alle Berechnungen: Höhenraster (Draufsicht), Abstandstransformation,
// gleitendes Maximum. Alles in mm, Zelle (i,j) hat ihren Mittelpunkt bei
// x = x0 + (i + 0.5) * h, y = y0 + (j + 0.5) * h. Index = j * nx + i.

import { kern } from './kern.js';

export const NEG = -1e9; // "kein Material / kein Modell"

export class Grid {
  constructor(x0, y0, h, nx, ny) {
    this.x0 = x0; this.y0 = y0; this.h = h; this.nx = nx; this.ny = ny; this.n = nx * ny;
  }
  static around(xmin, ymin, xmax, ymax, h, margin = 0) {
    const x0 = xmin - margin, y0 = ymin - margin;
    const nx = Math.max(2, Math.ceil((xmax - xmin + 2 * margin) / h));
    const ny = Math.max(2, Math.ceil((ymax - ymin + 2 * margin) / h));
    return new Grid(x0, y0, h, nx, ny);
  }
  cx(i) { return this.x0 + (i + 0.5) * this.h; }
  cy(j) { return this.y0 + (j + 0.5) * this.h; }
  // Weltkoordinate -> kontinuierliche Rasterkoordinate (Zellmittelpunkt = k + 0.5)
  gx(x) { return (x - this.x0) / this.h; }
  gy(y) { return (y - this.y0) / this.h; }
  wx(gx) { return this.x0 + gx * this.h; }
  wy(gy) { return this.y0 + gy * this.h; }
  toJSON() { return { x0: this.x0, y0: this.y0, h: this.h, nx: this.nx, ny: this.ny }; }
  static from(o) { return new Grid(o.x0, o.y0, o.h, o.nx, o.ny); }
}

// Dreiecksnetz (nicht indiziert, 9 Werte pro Dreieck) von oben rastern.
// center: Höhe am Zellmittelpunkt (für Prüfung/Anzeige).
// cons:   zusätzlich Kanten abgetastet -> senkrechte Wände und dünne Stege
//         werden sicher erfasst (für die Werkzeug-Kollisionsrechnung).
export function rasterizeMesh(pos, grid, { conservative = true } = {}) {
  const { nx, ny, h, x0, y0 } = grid;
  const center = new Float32Array(grid.n).fill(NEG);
  const cons = conservative ? new Float32Array(grid.n).fill(NEG) : null;
  const nt = pos.length / 9;
  const inv = 1 / h;
  for (let t = 0; t < nt; t++) {
    const o = t * 9;
    const ax = pos[o], ay = pos[o + 1], az = pos[o + 2];
    const bx = pos[o + 3], by = pos[o + 4], bz = pos[o + 5];
    const cx = pos[o + 6], cy = pos[o + 7], cz = pos[o + 8];
    // Innenpunkte über Baryzentrik
    const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(d) > 1e-14) {
      let i0 = Math.floor((Math.min(ax, bx, cx) - x0) * inv - 0.5);
      let i1 = Math.ceil((Math.max(ax, bx, cx) - x0) * inv - 0.5);
      let j0 = Math.floor((Math.min(ay, by, cy) - y0) * inv - 0.5);
      let j1 = Math.ceil((Math.max(ay, by, cy) - y0) * inv - 0.5);
      if (i0 < 0) i0 = 0; if (j0 < 0) j0 = 0;
      if (i1 > nx - 1) i1 = nx - 1; if (j1 > ny - 1) j1 = ny - 1;
      const invd = 1 / d;
      const eps = -1e-9;
      for (let j = j0; j <= j1; j++) {
        const py = y0 + (j + 0.5) * h;
        for (let i = i0; i <= i1; i++) {
          const px = x0 + (i + 0.5) * h;
          const l1 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) * invd;
          if (l1 < eps) continue;
          const l2 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) * invd;
          if (l2 < eps) continue;
          const l3 = 1 - l1 - l2;
          if (l3 < eps) continue;
          const z = l1 * az + l2 * bz + l3 * cz;
          const k = j * nx + i;
          if (z > center[k]) center[k] = z;
        }
      }
    }
    if (cons) {
      edge(ax, ay, az, bx, by, bz);
      edge(bx, by, bz, cx, cy, cz);
      edge(cx, cy, cz, ax, ay, az);
    }
  }
  function edge(ax, ay, az, bx, by, bz) {
    const len = Math.hypot(bx - ax, by - ay);
    const steps = Math.max(1, Math.ceil(len * inv * 2));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const i = Math.floor((ax + (bx - ax) * t - x0) * inv);
      const j = Math.floor((ay + (by - ay) * t - y0) * inv);
      if (i < 0 || j < 0 || i >= nx || j >= ny) continue;
      const z = az + (bz - az) * t;
      const k = j * nx + i;
      if (z > cons[k]) cons[k] = z;
    }
  }
  if (cons) for (let k = 0; k < grid.n; k++) if (center[k] > cons[k]) cons[k] = center[k];
  return { center, cons };
}

// Quadrierte euklidische Abstandstransformation (Felzenszwalb/Huttenlocher).
// Liefert für jede Zelle den quadrierten Abstand (in Zellen) zur nächsten Zelle mit mask[k] != 0.
// Große Raster rechnet der Rust-Kern (gleiches Ergebnis, schneller); edtJS ist die JavaScript-Fassung.
export function edt(mask, nx, ny, out) {
  const n = nx * ny;
  if (!kern || n < 4096) return edtJS(mask, nx, ny, out);
  const pm = kern.mem_alloc(n), po = kern.mem_alloc(n * 4);
  const m8 = new Uint8Array(kern.memory.buffer, pm, n);
  if (mask instanceof Uint8Array) m8.set(mask); else for (let k = 0; k < n; k++) m8[k] = mask[k] ? 1 : 0;
  kern.edt(pm, nx, ny, po);
  const f = out || new Float32Array(n);
  f.set(new Float32Array(kern.memory.buffer, po, n));
  kern.mem_free(pm, n); kern.mem_free(po, n * 4);
  return f;
}
export function edtJS(mask, nx, ny, out) {
  const INF = 1e20;
  const f = out || new Float32Array(nx * ny);
  const N = Math.max(nx, ny);
  const tmp = new Float64Array(N), d = new Float64Array(N), z = new Float64Array(N + 1);
  const v = new Int32Array(N);
  for (let k = 0; k < nx * ny; k++) f[k] = mask[k] ? 0 : INF;
  // Spalten
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) tmp[j] = f[j * nx + i];
    dt1(tmp, ny, d, v, z);
    for (let j = 0; j < ny; j++) f[j * nx + i] = d[j];
  }
  // Zeilen
  for (let j = 0; j < ny; j++) {
    const o = j * nx;
    for (let i = 0; i < nx; i++) tmp[i] = f[o + i];
    dt1(tmp, nx, d, v, z);
    for (let i = 0; i < nx; i++) f[o + i] = d[i];
  }
  return f;
}
function dt1(f, n, d, v, z) {
  const INF = 1e20;
  let k = -1;
  for (let q = 0; q < n; q++) {
    if (f[q] >= INF) continue;
    if (k < 0) { k = 0; v[0] = q; z[0] = -Infinity; z[1] = Infinity; continue; }
    let s;
    for (;;) {
      const p = v[k];
      s = ((f[q] + q * q) - (f[p] + p * p)) / (2 * q - 2 * p);
      if (s <= z[k] && k > 0) k--; else break;
    }
    if (s <= z[k]) { v[k] = q; z[k] = -Infinity; z[k + 1] = Infinity; } // k == 0
    else { k++; v[k] = q; z[k] = s; z[k + 1] = Infinity; }
  }
  if (k < 0) { for (let q = 0; q < n; q++) d[q] = INF; return; }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const p = v[k];
    d[q] = (q - p) * (q - p) + f[p];
  }
}

// Gleitendes Maximum je Zeile, Fensterhalbbreite w (van Herk / Gil-Werman), O(n).
export function rowMax(src, nx, ny, w, dst, bufG, bufH) {
  if (w <= 0) { dst.set(src); return dst; }
  const L = 2 * w + 1;
  const g = bufG || new Float32Array(nx + 2 * w + L);
  const hh = bufH || new Float32Array(nx + 2 * w + L);
  const m = nx + 2 * w;
  for (let j = 0; j < ny; j++) {
    const o = j * nx;
    // gepolsterte Zeile: Index q in [0,m) entspricht x = q - w
    for (let q = 0; q < m; q++) {
      const x = q - w;
      const val = (x >= 0 && x < nx) ? src[o + x] : NEG;
      if (q % L === 0) g[q] = val; else g[q] = val > g[q - 1] ? val : g[q - 1];
    }
    for (let q = m - 1; q >= 0; q--) {
      const x = q - w;
      const val = (x >= 0 && x < nx) ? src[o + x] : NEG;
      if (q === m - 1 || (q + 1) % L === 0) hh[q] = val; else hh[q] = val > hh[q + 1] ? val : hh[q + 1];
    }
    for (let i = 0; i < nx; i++) {
      // Fenster x in [i-w, i+w] -> q in [i, i+2w]
      const a = hh[i], b = g[i + 2 * w];
      dst[o + i] = a > b ? a : b;
    }
  }
  return dst;
}

// Maximum über eine Kreisscheibe (Radius r in Zellen), zerlegt in Zeilenfenster. Große Raster im Rust-Kern.
export function diskMax(src, nx, ny, r, dst) {
  const n = nx * ny;
  if (!kern || n < 4096 || r < 1.5) return diskMaxJS(src, nx, ny, r, dst);
  const ps = kern.mem_alloc(n * 4), po = kern.mem_alloc(n * 4);
  new Float32Array(kern.memory.buffer, ps, n).set(src.length === n ? src : src.subarray(0, n));
  kern.disk_max(ps, nx, ny, r, po);
  const out = dst || new Float32Array(n);
  out.set(new Float32Array(kern.memory.buffer, po, n));
  kern.mem_free(ps, n * 4); kern.mem_free(po, n * 4);
  return out;
}
export function diskMaxJS(src, nx, ny, r, dst) {
  const out = dst || new Float32Array(nx * ny);
  out.fill(NEG);
  const R = Math.floor(r);
  const tmp = new Float32Array(nx * ny);
  const bufG = new Float32Array(nx + 4 * R + 4), bufH = new Float32Array(nx + 4 * R + 4);
  for (let dy = 0; dy <= R; dy++) {
    const w = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)) + 1e-9);
    const rm = rowMax(src, nx, ny, w, tmp, bufG, bufH);
    for (const s of dy === 0 ? [0] : [dy, -dy]) {
      for (let j = 0; j < ny; j++) {
        const js = j + s;
        if (js < 0 || js >= ny) continue;
        const o = j * nx, os = js * nx;
        for (let i = 0; i < nx; i++) { const v = rm[os + i]; if (v > out[o + i]) out[o + i] = v; }
      }
    }
  }
  return out;
}

// Bilineare Abfrage (Weltkoordinaten); außerhalb -> NEG
export function sampleBilinear(map, grid, x, y) {
  const gx = (x - grid.x0) / grid.h - 0.5, gy = (y - grid.y0) / grid.h - 0.5;
  let i = Math.floor(gx), j = Math.floor(gy);
  const fx = gx - i, fy = gy - j;
  const nx = grid.nx, ny = grid.ny;
  const at = (a, b) => (a < 0 || b < 0 || a >= nx || b >= ny) ? NEG : map[b * nx + a];
  const v00 = at(i, j), v10 = at(i + 1, j), v01 = at(i, j + 1), v11 = at(i + 1, j + 1);
  // Bei Sprüngen (Kante) konservativ das Maximum der Nachbarn nehmen
  const mx = Math.max(v00, v10, v01, v11), mn = Math.min(v00, v10, v01, v11);
  if (mx - mn > 5 * grid.h || mn <= NEG / 2) return mx;
  return (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy;
}

// Maximum der 4 Nachbarzellen (konservativ) an Weltposition
export function sampleMax(map, grid, x, y) {
  const gx = (x - grid.x0) / grid.h - 0.5, gy = (y - grid.y0) / grid.h - 0.5;
  const i = Math.floor(gx), j = Math.floor(gy);
  let m = NEG;
  for (let b = j; b <= j + 1; b++) for (let a = i; a <= i + 1; a++) {
    if (a < 0 || b < 0 || a >= grid.nx || b >= grid.ny) continue;
    const v = map[b * grid.nx + a]; if (v > m) m = v;
  }
  return m;
}

// Polygon (Weltkoordinaten) in Maske rastern (Gerade-Ungerade-Regel), Zellmittelpunkte.
export function rasterPolygon(pts, grid, mask, value = 1) {
  const { nx, ny } = grid;
  const n = pts.length;
  if (n < 3) return mask;
  const xs = [];
  for (let j = 0; j < ny; j++) {
    const y = grid.cy(j);
    xs.length = 0;
    for (let a = 0, b = n - 1; a < n; b = a++) {
      const ya = pts[a][1], yb = pts[b][1];
      if ((ya > y) !== (yb > y)) {
        xs.push(pts[a][0] + (y - ya) / (yb - ya) * (pts[b][0] - pts[a][0]));
      }
    }
    xs.sort((p, q) => p - q);
    for (let s = 0; s + 1 < xs.length; s += 2) {
      let i0 = Math.ceil(grid.gx(xs[s]) - 0.5), i1 = Math.floor(grid.gx(xs[s + 1]) - 0.5);
      if (i0 < 0) i0 = 0; if (i1 > nx - 1) i1 = nx - 1;
      const o = j * nx;
      for (let i = i0; i <= i1; i++) mask[o + i] = value;
    }
  }
  return mask;
}

// Bohrungen auffüllen: rundum geschlossene Vertiefungen bis Durchmesser 2·r (r in Zellen) in der Höhenkarte A auf die
// umgebende Höhe heben (Schließen = Maximum, dann Minimum über eine Kreisscheibe; auf gröberem Raster mit Minimum je
// Block: füllt nie mehr als das genaue Schließen). Offene Innenecken und Schlitze vom Rand her bleiben. Ändert A,
// liefert die Zahl der gefüllten Zellen; fill (Uint8Array) markiert sie, wenn angegeben.
export function fillClosedHoles(A, nx, ny, r, fill = null) {
  const n = nx * ny, f = Math.max(1, Math.ceil(r / 25)), cx = Math.ceil(nx / f), cy = Math.ceil(ny / f);
  const C = new Float32Array(cx * cy).fill(Infinity);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const q = ((j / f) | 0) * cx + ((i / f) | 0), v = A[j * nx + i]; if (v < C[q]) C[q] = v; }
  const rc = Math.max(1, r / f - 1), dil = diskMax(C, cx, cy, rc), neg = new Float32Array(cx * cy);
  for (let k = 0; k < neg.length; k++) neg[k] = -dil[k];
  const ero = diskMax(neg, cx, cy, rc);
  const V = new Float32Array(n), cand = new Uint8Array(n);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i, v = -ero[((j / f) | 0) * cx + ((i / f) | 0)]; V[k] = v; if (v > A[k] + 1e-4) cand[k] = 1; }
  const seen = new Uint8Array(n);
  let filled = 0;
  for (let k0 = 0; k0 < n; k0++) {
    if (!cand[k0] || seen[k0]) continue;
    const comp = [k0], st = [k0]; seen[k0] = 1; let open = false;
    while (st.length) {
      const k = st.pop(), i = k % nx;
      for (const q of [i > 0 ? k - 1 : -1, i < nx - 1 ? k + 1 : -1, k >= nx ? k - nx : -1, k < n - nx ? k + nx : -1]) {
        if (q < 0) { open = true; continue; }
        if (cand[q]) { if (!seen[q]) { seen[q] = 1; st.push(q); comp.push(q); } }
        else if (A[q] < V[k] - 0.01) open = true;
      }
    }
    if (open) continue;
    for (const k of comp) { A[k] = V[k]; if (fill) fill[k] = 1; filled++; }
  }
  return filled;
}
