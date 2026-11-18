// Bohrungen und Zapfen im Modell erkennen: senkrechte Zylinderflächen (Flächengruppen),
// Kreis nach kleinsten Quadraten, Innen (Bohrung) oder Außen (Zapfen) über die Normalen.

function solve3(M, b) {
  const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const D = det(M); if (Math.abs(D) < 1e-12) return null;
  const r = [];
  for (let c = 0; c < 3; c++) r.push(det(M.map((row, i) => row.map((v, j) => (j === c ? b[i] : v)))) / D);
  return r;
}

// Liefert je Flächengruppe die Zylinderdaten (oder null)
export function groupCylinders(pos, groups) {
  const byG = new Map();
  for (let t = 0; t < groups.length; t++) { const g = groups[t]; let a = byG.get(g); if (!a) byG.set(g, a = []); a.push(t); }
  const out = new Map();
  for (const [g, tris] of byG) {
    if (tris.length < 4) continue;
    let ok = true, zmin = Infinity, zmax = -Infinity;
    const xs = [], ys = [], nrm = [];
    for (const t of tris) {
      const o = t * 9;
      const ux = pos[o + 3] - pos[o], uy = pos[o + 4] - pos[o + 1], uz = pos[o + 5] - pos[o + 2];
      const vx = pos[o + 6] - pos[o], vy = pos[o + 7] - pos[o + 1], vz = pos[o + 8] - pos[o + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz);
      if (l < 1e-12) continue;
      if (Math.abs(nz / l) > 0.08) { ok = false; break; }
      const cx = (pos[o] + pos[o + 3] + pos[o + 6]) / 3, cy = (pos[o + 1] + pos[o + 4] + pos[o + 7]) / 3;
      nrm.push([cx, cy, nx / l, ny / l]);
      for (let k = 0; k < 3; k++) { xs.push(pos[o + k * 3]); ys.push(pos[o + k * 3 + 1]); const z = pos[o + k * 3 + 2]; if (z < zmin) zmin = z; if (z > zmax) zmax = z; }
    }
    if (!ok || xs.length < 12 || zmax - zmin < 0.05) continue;
    let sxx = 0, sxy = 0, syy = 0, sx = 0, sy = 0, sz = 0, sxz = 0, syz = 0; const n = xs.length;
    for (let i = 0; i < n; i++) { const x = xs[i], y = ys[i], z = x * x + y * y; sxx += x * x; sxy += x * y; syy += y * y; sx += x; sy += y; sz += z; sxz += x * z; syz += y * z; }
    const sol = solve3([[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]], [-sxz, -syz, -sz]);
    if (!sol) continue;
    const cx = -sol[0] / 2, cy = -sol[1] / 2, r = Math.sqrt(Math.max(0, cx * cx + cy * cy - sol[2]));
    if (!(r > 0.1) || r > 500) continue;
    let err = 0; for (let i = 0; i < n; i++) err = Math.max(err, Math.abs(Math.hypot(xs[i] - cx, ys[i] - cy) - r));
    if (err > Math.max(0.02, r * 0.01)) continue;
    // Bogenabdeckung (mind. ~150°, sonst ist es eher eine Rundung)
    const angs = nrm.map(([x, y]) => Math.atan2(y - cy, x - cx)).sort((a, b) => a - b);
    let gap = 0; for (let i = 0; i < angs.length; i++) gap = Math.max(gap, (i ? angs[i] - angs[i - 1] : angs[0] + 2 * Math.PI - angs[angs.length - 1]));
    const cover = 2 * Math.PI - gap;
    // Innen oder außen: zeigen die Normalen zur Achse?
    let dot = 0; for (const [x, y, nx, ny] of nrm) dot += (x - cx) * nx + (y - cy) * ny;
    out.set(g, { cx, cy, r, zmin, zmax, internal: dot < 0, cover });
  }
  return out;
}

// Zylindergruppen zu Bohrungen/Zapfen zusammenfassen (STEP teilt Zylinder oft in zwei Halbschalen)
export function findHoles(pos, groups) {
  const cyl = groupCylinders(pos, groups);
  const holes = [];
  for (const [g, c] of cyl) {
    let h = holes.find(o => o.internal === c.internal && Math.hypot(o.cx - c.cx, o.cy - c.cy) < 0.02 && Math.abs(o.r - c.r) < 0.02);
    if (h) {
      h.groups.push(g); h.zmin = Math.min(h.zmin, c.zmin); h.zmax = Math.max(h.zmax, c.zmax); h.cover = Math.min(2 * Math.PI, h.cover + c.cover);
    } else holes.push({ cx: c.cx, cy: c.cy, r: c.r, zmin: c.zmin, zmax: c.zmax, internal: c.internal, cover: c.cover, groups: [g] });
  }
  for (const h of holes) h.full = h.cover > Math.PI * 1.6;
  return holes.filter(h => h.cover > Math.PI * 0.8).sort((a, b) => a.cx - b.cx || a.cy - b.cy);
}

// ISO-Regelgewinde (metrisch): Nenndurchmesser und Steigung
export const METRIC_COARSE = [
  [1.6, 0.35], [2, 0.4], [2.5, 0.45], [3, 0.5], [3.5, 0.6], [4, 0.7], [5, 0.8], [6, 1], [8, 1.25], [10, 1.5],
  [12, 1.75], [14, 2], [16, 2], [18, 2.5], [20, 2.5], [22, 2.5], [24, 3], [27, 3], [30, 3.5],
];
// Kernlochdurchmesser (Bohrer) ~ D - P; Gewinde aus Bohrungsdurchmesser vorschlagen
export function suggestThread(holeDia, internal = true) {
  let best = null, bd = Infinity;
  for (const [D, P] of METRIC_COARSE) {
    const ref = internal ? D - P : D;
    const d = Math.abs(ref - holeDia);
    if (d < bd) { bd = d; best = { D, P }; }
  }
  return bd < Math.max(0.35, holeDia * 0.08) ? best : null;
}
