// Prüfteile für Tests und als Beispiel im Programm (Vereinigung einfacher Körper).

function box(out, x0, y0, z0, x1, y1, z1) {
  const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  const f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  for (const t of f) for (const i of t) out.push(...v[i]);
}
function cylinder(out, cx, cy, r, z0, z1, n = 64) {
  for (let k = 0; k < n; k++) {
    const a0 = k / n * Math.PI * 2, a1 = (k + 1) / n * Math.PI * 2;
    const p0 = [cx + r * Math.cos(a0), cy + r * Math.sin(a0)], p1 = [cx + r * Math.cos(a1), cy + r * Math.sin(a1)];
    out.push(cx, cy, z1, p0[0], p0[1], z1, p1[0], p1[1], z1);
    out.push(cx, cy, z0, p1[0], p1[1], z0, p0[0], p0[1], z0);
    out.push(p0[0], p0[1], z0, p1[0], p1[1], z0, p1[0], p1[1], z1);
    out.push(p0[0], p0[1], z0, p1[0], p1[1], z1, p0[0], p0[1], z1);
  }
}
function dome(out, cx, cy, r, z0, hgt, n = 48, m = 24) {
  // Kugelkappe über Kreis (Radius r) mit Höhe hgt auf z0
  const Rs = (r * r + hgt * hgt) / (2 * hgt), zc = z0 + hgt - Rs;
  const amax = Math.asin(Math.min(1, r / Rs));
  const P = (a, t) => [cx + Rs * Math.sin(t) * Math.cos(a), cy + Rs * Math.sin(t) * Math.sin(a), zc + Rs * Math.cos(t)];
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
    const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2, t0 = j / m * amax, t1 = (j + 1) / m * amax;
    const p00 = P(a0, t0), p10 = P(a1, t0), p01 = P(a0, t1), p11 = P(a1, t1);
    out.push(...p00, ...p01, ...p11, ...p00, ...p11, ...p10);
  }
}

// Platte 50x30x15 mit Tasche (Innenecken scharf), Zapfen in der Tasche, Kuppel und Schräge
export function demoPart() {
  const o = [];
  box(o, 0, 0, 0, 50, 30, 4);              // Boden
  box(o, 0, 0, 0, 50, 4, 15);              // Wand vorne
  box(o, 0, 26, 0, 50, 30, 15);            // Wand hinten
  box(o, 0, 0, 0, 4, 30, 15);              // Wand links
  box(o, 30, 0, 0, 50, 30, 15);            // rechter Block (Tasche: x 4..30, y 4..26)
  cylinder(o, 17, 15, 3.5, 0, 11);         // Zapfen in der Tasche
  dome(o, 40, 15, 8, 15, 5);               // Kuppel auf dem rechten Block
  return new Float32Array(o);
}

export function toBinarySTL(pos) {
  const nt = pos.length / 9;
  const buf = new ArrayBuffer(84 + nt * 50);
  const dv = new DataView(buf);
  dv.setUint32(80, nt, true);
  let o = 84;
  for (let t = 0; t < nt; t++) {
    const a = t * 9;
    const ux = pos[a + 3] - pos[a], uy = pos[a + 4] - pos[a + 1], uz = pos[a + 5] - pos[a + 2];
    const vx = pos[a + 6] - pos[a], vy = pos[a + 7] - pos[a + 1], vz = pos[a + 8] - pos[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    dv.setFloat32(o, nx, true); dv.setFloat32(o + 4, ny, true); dv.setFloat32(o + 8, nz, true); o += 12;
    for (let k = 0; k < 9; k++) { dv.setFloat32(o, pos[a + k], true); o += 4; }
    o += 2;
  }
  return new Uint8Array(buf);
}

// Platte 60 x 40 x 10 mit Bohrungen und Zapfen (für Bohren/Gewinde/Kontur-Tests)
// Durchgangsbohrungen Ø5 (Kernloch M6) bei (12,10) und (12,30), Sackloch Ø6,8 (Kernloch M8) Tiefe 6 bei (30,20),
// Zapfen Ø8 (M8 außen) Höhe 8 bei (48,20)
export function holePlate() {
  const o = [];
  const W = 60, Hh = 40, T = 10;
  const holes = [[12, 10, 2.5, 0], [12, 30, 2.5, 0], [30, 20, 3.4, T - 6]];
  const boss = [48, 20, 4, T, T + 8];
  // Quadrat überlappt eine Bohrung, wenn eine Ecke oder die Mitte innerhalb liegt (Oberseite ragt dann nicht in die Bohrung)
  const inHole = (x, y) => holes.some(([cx, cy, r]) => [[-0.25, -0.25], [0.25, -0.25], [0.25, 0.25], [-0.25, 0.25], [0, 0]].some(([dx, dy]) => Math.hypot(x + dx - cx, y + dy - cy) < r + 0.01) || Math.hypot(x - cx, y - cy) < r + 0.36);
  const s = 0.5;
  // Oberseite als Raster (ohne Lochflächen), Unterseite voll
  for (let y = 0; y < Hh - 1e-9; y += s) for (let x = 0; x < W - 1e-9; x += s) {
    const cxq = x + s / 2, cyq = y + s / 2;
    if (!inHole(cxq, cyq)) o.push(x, y, T, x + s, y, T, x + s, y + s, T, x, y, T, x + s, y + s, T, x, y + s, T);
    // Unterseite: keine Fläche, die in eine Durchgangsbohrung ragt (sonst Boden im Loch); Lücken unter der Oberseite stören nicht
    if (!holes.some(([hx, hy, r, zb]) => zb === 0 && Math.hypot(cxq - hx, cyq - hy) < r + 0.36)) o.push(x, y, 0, x + s, y + s, 0, x + s, y, 0, x, y, 0, x, y + s, 0, x + s, y + s, 0);
  }
  // Außenwände
  const quad = (a, b, c, d) => o.push(...a, ...b, ...c, ...a, ...c, ...d);
  quad([0, 0, 0], [W, 0, 0], [W, 0, T], [0, 0, T]);
  quad([W, 0, 0], [W, Hh, 0], [W, Hh, T], [W, 0, T]);
  quad([W, Hh, 0], [0, Hh, 0], [0, Hh, T], [W, Hh, T]);
  quad([0, Hh, 0], [0, 0, 0], [0, 0, T], [0, Hh, T]);
  // Bohrungswände (Normalen nach innen) und Sacklochboden
  const N = 48;
  for (const [cx, cy, r, zb] of holes) {
    for (let k = 0; k < N; k++) {
      const a0 = k / N * Math.PI * 2, a1 = (k + 1) / N * Math.PI * 2;
      const p0 = [cx + r * Math.cos(a0), cy + r * Math.sin(a0)], p1 = [cx + r * Math.cos(a1), cy + r * Math.sin(a1)];
      // nach innen zeigende Normale: Umlauf umgekehrt
      o.push(p1[0], p1[1], zb, p0[0], p0[1], zb, p0[0], p0[1], T);
      o.push(p1[0], p1[1], zb, p0[0], p0[1], T, p1[0], p1[1], T);
      if (zb > 0) o.push(cx, cy, zb, p0[0], p0[1], zb, p1[0], p1[1], zb);
    }
  }
  // Zapfen (Normalen nach außen) mit Deckel
  const [bx, by, br, bz0, bz1] = boss;
  for (let k = 0; k < N; k++) {
    const a0 = k / N * Math.PI * 2, a1 = (k + 1) / N * Math.PI * 2;
    const p0 = [bx + br * Math.cos(a0), by + br * Math.sin(a0)], p1 = [bx + br * Math.cos(a1), by + br * Math.sin(a1)];
    o.push(p0[0], p0[1], bz0, p1[0], p1[1], bz0, p1[0], p1[1], bz1);
    o.push(p0[0], p0[1], bz0, p1[0], p1[1], bz1, p0[0], p0[1], bz1);
    o.push(bx, by, bz1, p0[0], p0[1], bz1, p1[0], p1[1], bz1);
  }
  return new Float32Array(o);
}
