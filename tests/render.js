// Testbilder: Draufsicht mit Rohteil-Schattierung und Werkzeugweg
import { Canvas } from './png.js';
import { NEG } from '../src/core/grid.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';

const COL = { [MOVE.RAPID]: [255, 60, 60], [MOVE.CUT]: [60, 170, 255], [MOVE.PLUNGE]: [255, 220, 0], [MOVE.RAMP]: [255, 0, 255], [MOVE.LINK]: [60, 255, 120], [MOVE.LEAD]: [255, 160, 0] };

export function renderTop(file, grid, S, Hc, moves, { zmin = 0, zmax = 20, scale = 1, zFilter = null, gouge = true } = {}) {
  const W = Math.round(grid.nx * scale), H = Math.round(grid.ny * scale);
  const cv = new Canvas(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = Math.min(grid.nx - 1, (x / scale) | 0), j = Math.min(grid.ny - 1, (y / scale) | 0), k = j * grid.nx + i;
    const s = S[k];
    if (s <= NEG / 2) { cv.set(x, y, 15, 15, 20); continue; }
    // einfache Schattierung über Gradient
    const sx = S[Math.min(grid.n - 1, k + 1)] - s, sy = S[Math.min(grid.n - 1, k + grid.nx)] - s;
    const shade = Math.max(0.25, Math.min(1, 0.75 - (sx + sy) / grid.h * 0.25));
    const t = Math.max(0, Math.min(1, (s - zmin) / (zmax - zmin)));
    let r = (90 + 140 * t) * shade, g = (90 + 140 * t) * shade, b = (100 + 140 * t) * shade;
    if (gouge && Hc && Hc[k] > NEG / 2) {
      const d = s - Hc[k];
      if (d < -0.03) { r = 255; g = 0; b = 0; }
      else if (d > 0.5) { r *= 1.1; g *= 0.85; b *= 0.6; }
    }
    cv.set(x, y, r, g, b);
  }
  if (moves) {
    let px = null, py = null;
    for (let o = 0; o < moves.length; o += STRIDE) {
      const t = moves[o], x = (moves[o + 1] - grid.x0) / grid.h * scale, y = (moves[o + 2] - grid.y0) / grid.h * scale, z = moves[o + 3];
      if (px !== null && (!zFilter || Math.abs(z - zFilter) < 1e-3) && t !== MOVE.RAPID) cv.line(px, py, x, y, COL[t] || [255, 255, 255]);
      px = x; py = y;
    }
  }
  cv.save(file);
}
