// Aufspannungen in beliebiger Lage: das Ausgangs-Rohteil einer Aufspannung aus allen vorherigen.
// Jede 3-Achs-Aufspannung j trägt von oben ab: danach liegt das Material in ihrem Rahmen unter ihrer Höhenkarte Sj
// (Rohteil nach ihren Bahnen). Das Material vor Aufspannung k ist darum genau
//   Rohteil ∩ { p : z_j(p) ≤ Sj(x_j(p), y_j(p)) } für alle j < k,
// und das Ausgangs-Rohteil von k ist je Säule (x, y) die oberste Stelle dieses Körpers. Gesucht wird von oben nach unten
// in Schritten von höchstens einer Zelle, dann genau halbiert. Weniger als 0,02 mm Material zählt als frei.
import { NEG } from './grid.js';
import { solidSpan } from './stocksim.js';

// Bereich [unten, oben] der senkrechten Linie durch (x, y) im Rohteil, sonst null
export function stockSpan(st, x, y) {
  if (st.type === 'solid') return solidSpan(st, x, y);
  if (st.type === 'cyl') return Math.hypot(x - st.cx, y - st.cy) <= st.r ? [st.zmin, st.zmax] : null;
  if (st.type === 'cylx' || st.type === 'cyly') {
    const d = st.type === 'cylx' ? y - st.cy : x - st.cx, a = st.type === 'cylx' ? Math.abs(x - st.cx) : Math.abs(y - st.cy);
    if (a > st.len / 2 || Math.abs(d) > st.r) return null;
    const w = Math.sqrt(st.r * st.r - d * d); return [st.zc - w, st.zc + w];
  }
  return x >= st.xmin && x <= st.xmax && y >= st.ymin && y <= st.ymax ? [st.zmin, st.zmax] : null;
}

// grid, st: Raster und Rohteil der neuen Aufspannung k. prev: [{ grid, S, A }] – Höhenkarte Sj nach Aufspannung j (in
// deren Raster) und A = Abbildung Maschinenkoordinaten k → j (Zeilen [a b c d]: q_i = a x + b y + c z + d). Liefert die
// Höhenkarte (NEG = kein Material).
export function deriveStock(grid, st, prev) {
  const { nx, ny, h } = grid, out = new Float32Array(grid.n).fill(NEG);
  const P = prev.map(({ grid: g, S, A }) => ({ x0: g.x0, y0: g.y0, inv: 1 / g.h, nx: g.nx, ny: g.ny, S, A, b: [0, 0, 0] }));
  // je Säule: q(z) = b + z · A[:,2] – ohne neue Felder je Probe
  const ok = (z) => {
    for (const c of P) {
      const A = c.A, qx = c.b[0] + A[0][2] * z, qy = c.b[1] + A[1][2] * z, qz = c.b[2] + A[2][2] * z;
      const i = Math.floor((qx - c.x0) * c.inv), j = Math.floor((qy - c.y0) * c.inv);
      if (i < 0 || j < 0 || i >= c.nx || j >= c.ny) return false;
      const v = c.S[j * c.nx + i];
      if (!(v > NEG / 2) || qz > v - 0.02) return false;   // dünner als 0,02 mm (z. B. bis genau auf die Unterseite gefräst): frei
    }
    return true;
  };
  const dz = Math.max(0.02, Math.min(h, 0.25));
  for (let j = 0; j < ny; j++) {
    const y = grid.cy(j);
    for (let i = 0; i < nx; i++) {
      const x = grid.cx(i), sp = stockSpan(st, x, y);
      if (!sp) continue;
      for (const c of P) for (let r = 0; r < 3; r++) c.b[r] = c.A[r][0] * x + c.A[r][1] * y + c.A[r][3];
      const [lo, hi] = sp;
      let z = hi, prevZ = null;
      if (ok(z)) { out[j * nx + i] = z; continue; }
      for (z = hi - dz; z >= lo - 1e-9; z -= dz) { if (ok(z)) { prevZ = z + dz; break; } }
      if (prevZ === null) { if (ok(lo)) out[j * nx + i] = lo; continue; }
      // genau: zwischen z (Material) und prevZ (frei) halbieren
      let a = z, b = prevZ;
      for (let k = 0; k < 10; k++) { const m = (a + b) / 2; if (ok(m)) a = m; else b = m; }
      out[j * nx + i] = a;
    }
  }
  return out;
}
