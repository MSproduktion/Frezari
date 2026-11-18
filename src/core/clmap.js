// Werkzeug-Höhenkarte ("CL-Karte"): für jede Rasterzelle die tiefste Höhe der
// Werkzeugspitze, bei der das Werkzeug (inkl. Schaft) das Modell nicht verletzt.
// CL(x) = max_d ( H(x+d) - p(|d|) ). Aufmaß radial vergrößert das Profil, axial hebt an.

import { NEG, diskMax } from './grid.js';
import { kern } from './kern.js';

export function computeCL(H, grid, prof, { radial = 0, axial = 0, includeShank = true } = {}) {
  const { nx, ny, h } = grid;
  const n = nx * ny;
  const Rcut = prof.R + radial;
  const Rall = includeShank && prof.hasShank ? Math.max(prof.Rmax + radial, Rcut) : Rcut;
  const half = 0.5 * h; // konservativ: Zelle gilt als berührt, wenn ihr naher Rand im Werkzeug liegt
  let out;
  if (prof.isFlat) {
    out = diskMax(H, nx, ny, Rcut / h + 0.5);
    if (includeShank && prof.hasShank) {
      const sh = diskMax(H, nx, ny, Rall / h + 0.5);
      const f = prof.flute;
      for (let k = 0; k < n; k++) { const v = sh[k] - f; if (v > out[k]) out[k] = v; }
    }
  } else {
    // Versätze nach Profilhöhe sortiert, frühzeitiger Abbruch über die Scheiben-Obergrenze
    const rc = Math.ceil(Rall / h + 1);
    const offs = [];
    for (let dy = -rc; dy <= rc; dy++) for (let dx = -rc; dx <= rc; dx++) {
      const d = Math.hypot(dx, dy) * h;
      const de = Math.max(0, d - half);
      if (de > Rall) continue;
      const rr = Math.max(0, de - radial);
      const pv = rr <= prof.R ? prof.p(rr) : prof.flute;
      offs.push([dx, dy, pv]);
    }
    offs.sort((a, b) => a[2] - b[2]);
    const pad = rc;
    const pw = nx + 2 * pad, ph = ny + 2 * pad;
    const Hp = new Float32Array(pw * ph).fill(NEG);
    for (let j = 0; j < ny; j++) Hp.set(H.subarray(j * nx, (j + 1) * nx), (j + pad) * pw + pad);
    const no = offs.length;
    const oIdx = new Int32Array(no), oP = new Float32Array(no);
    for (let q = 0; q < no; q++) { oIdx[q] = offs[q][1] * pw + offs[q][0]; oP[q] = offs[q][2]; }
    const upper = diskMax(H, nx, ny, Rall / h + 0.5);
    out = new Float32Array(n);
    if (kern) clKern(Hp, upper, out, nx, ny, pw, pad, oIdx, oP);   // Rechenkern (Rust): gleiche Schleife
    else for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        const ub = upper[k];
        if (ub <= NEG / 2) { out[k] = NEG; continue; }
        const base = (j + pad) * pw + (i + pad);
        let best = NEG;
        for (let q = 0; q < no; q++) {
          const pq = oP[q];
          if (ub - pq <= best) break;
          const v = Hp[base + oIdx[q]] - pq;
          if (v > best) best = v;
        }
        out[k] = best;
      }
    }
  }
  if (axial) for (let k = 0; k < n; k++) if (out[k] > NEG / 2) out[k] += axial;
  return out;
}

function clKern(Hp, upper, out, nx, ny, pw, pad, oIdx, oP) {
  const K = kern, n = nx * ny, no = oIdx.length;
  const a = K.mem_alloc(Hp.length * 4), b = K.mem_alloc(n * 4), c = K.mem_alloc(n * 4), d = K.mem_alloc(no * 4), e = K.mem_alloc(no * 4);
  let buf = K.memory.buffer;
  new Float32Array(buf, a, Hp.length).set(Hp); new Float32Array(buf, b, n).set(upper);
  new Int32Array(buf, d, no).set(oIdx); new Float32Array(buf, e, no).set(oP);
  K.cl_map(a, Hp.length, b, c, nx, ny, pw, pad, d, e, no);
  buf = K.memory.buffer;
  out.set(new Float32Array(buf, c, n));
  K.mem_free(a, Hp.length * 4); K.mem_free(b, n * 4); K.mem_free(c, n * 4); K.mem_free(d, no * 4); K.mem_free(e, no * 4);
}

// Werkzeug an beliebiger Position (x,y) auf das Höhenraster absenken.
// Jede Rasterzelle gilt als Säule über ihrer ganzen Fläche (konservativ, keine Interpolation):
// z = max über Zellen ( H - p(Abstand zur Zellfläche) ). Liefert NEG, wenn kein Modell erreichbar ist.
export function makeDropCutter(H, grid, prof, { radial = 0, axial = 0, includeShank = true } = {}) {
  const { nx, ny, h, x0, y0 } = grid;
  const Rcut = prof.R + radial;
  const Rall = includeShank && prof.hasShank ? Math.max(prof.Rmax + radial, Rcut) : Rcut;
  const R2 = Rall * Rall, half = h / 2;
  const N = 2048;
  const lut = new Float32Array(N + 2);
  for (let q = 0; q <= N + 1; q++) {
    const d = Math.min(1, q / N) * Rall;
    const rr = Math.max(0, d - radial);
    lut[q] = rr <= prof.R ? prof.p(rr) : prof.flute;
  }
  const pAt = (d) => lut[Math.min(N, (d / Rall * N) | 0)];
  // Blockmaxima (B x B Zellen) zum schnellen Überspringen
  const B = 8, nbx = Math.ceil(nx / B), nby = Math.ceil(ny / B);
  const Hb = new Float32Array(nbx * nby).fill(NEG);
  for (let j = 0; j < ny; j++) {
    const o = j * nx, ob = ((j / B) | 0) * nbx;
    for (let i = 0; i < nx; i++) { const v = H[o + i], q = ob + ((i / B) | 0); if (v > Hb[q]) Hb[q] = v; }
  }
  const bs = B * h;
  // Liefert das größte z (bzw. bricht ab, sobald limit überschritten ist)
  function drop(x, y, limit = Infinity) {
    let best = NEG;
    const bx0 = Math.max(0, Math.floor((x - Rall - x0) / bs)), bx1 = Math.min(nbx - 1, Math.floor((x + Rall - x0) / bs));
    const by0 = Math.max(0, Math.floor((y - Rall - y0) / bs)), by1 = Math.min(nby - 1, Math.floor((y + Rall - y0) / bs));
    // Block unter dem Punkt zuerst (liefert schnell einen guten Startwert)
    const cbx = Math.min(nbx - 1, Math.max(0, Math.floor((x - x0) / bs))), cby = Math.min(nby - 1, Math.max(0, Math.floor((y - y0) / bs)));
    for (let pass = 0; pass < 2; pass++) {
      for (let by = by0; by <= by1; by++) {
        for (let bx = bx0; bx <= bx1; bx++) {
          const isC = bx === cbx && by === cby;
          if ((pass === 0) !== isC) continue;
          const hb = Hb[by * nbx + bx];
          if (hb <= best) continue;
          const rx0 = x0 + bx * bs, ry0 = y0 + by * bs;
          let dx = x < rx0 ? rx0 - x : x > rx0 + bs ? x - rx0 - bs : 0;
          let dy = y < ry0 ? ry0 - y : y > ry0 + bs ? y - ry0 - bs : 0;
          dx = Math.max(0, dx - half); dy = Math.max(0, dy - half);
          const dmin2 = dx * dx + dy * dy;
          if (dmin2 > R2) continue;
          if (hb - pAt(Math.sqrt(dmin2)) <= best) continue;
          const i0 = bx * B, i1 = Math.min(nx - 1, i0 + B - 1), j0 = by * B, j1 = Math.min(ny - 1, j0 + B - 1);
          for (let j = j0; j <= j1; j++) {
            const cy = y0 + (j + 0.5) * h;
            let ey = Math.abs(y - cy) - half; if (ey < 0) ey = 0;
            const ey2 = ey * ey;
            if (ey2 > R2) continue;
            const o = j * nx;
            for (let i = i0; i <= i1; i++) {
              const v = H[o + i];
              if (v <= best) continue;
              const cx = x0 + (i + 0.5) * h;
              let ex = Math.abs(x - cx) - half; if (ex < 0) ex = 0;
              const d2 = ex * ex + ey2;
              if (d2 > R2) continue;
              const z = v - pAt(Math.sqrt(d2));
              if (z > best) { best = z; if (best + axial > limit) return best + axial; }
            }
          }
        }
      }
    }
    return best > NEG / 2 ? best + axial : NEG;
  }
  return drop;
}
