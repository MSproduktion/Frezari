// Stützbolzen (Haltestege in 3D): Quader oder Zylinder vom Teil waagerecht nach außen zum Rohteilrand. Sie gehören für
// die Berechnung zum Modell – keine Bahn fräst hinein, das Teil bleibt nach beiden Seiten am Rohteil hängen (z. B.
// Propeller). Eine Stütze: { shape: 'box' | 'cyl', x, y, z (Ansatzpunkt am Teil, Mitte der Stütze), ang (Richtung in
// der XY-Ebene, Grad), len (Länge ab Ansatzpunkt nach außen), w (Breite bzw. Ø), hgt (Höhe, nur Quader), embed (so
// weit reicht sie ins Teil hinein) } in Maschinenlage von Seite 1.

// Dreiecke (Float32Array, je 9 Werte) aller Stützen
export function supportMesh(items) {
  const out = [];
  for (const s of items || []) {
    const L = Math.max(0.1, +s.len || 0), W = Math.max(0.1, +s.w || 0), H = s.shape === 'cyl' ? W : Math.max(0.1, +s.hgt || 0), e = Math.max(0, s.embed ?? Math.min(2, W / 2));
    const a = (+s.ang || 0) * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a), vx = -uy, vy = ux;
    const P = (u, v, z) => [s.x + u * ux + v * vx, s.y + u * uy + v * vy, s.z + z];
    if (s.shape === 'cyl') {
      // Achse waagerecht in Richtung ang, Querschnitt Kreis in (v, z)
      const n = 24, r = W / 2, ring = (u) => Array.from({ length: n }, (_, k) => P(u, r * Math.cos(2 * Math.PI * k / n), r * Math.sin(2 * Math.PI * k / n)));
      const A = ring(-e), B = ring(L), ca = P(-e, 0, 0), cb = P(L, 0, 0);
      for (let k = 0; k < n; k++) {
        const k2 = (k + 1) % n;
        out.push(...A[k], ...B[k], ...B[k2], ...A[k], ...B[k2], ...A[k2]);
        out.push(...ca, ...A[k2], ...A[k], ...cb, ...B[k], ...B[k2]);
      }
    } else {
      const c = [[-e, -W / 2, -H / 2], [L, -W / 2, -H / 2], [L, W / 2, -H / 2], [-e, W / 2, -H / 2], [-e, -W / 2, H / 2], [L, -W / 2, H / 2], [L, W / 2, H / 2], [-e, W / 2, H / 2]].map(q => P(...q));
      const f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
      for (const t of f) for (const i of t) out.push(...c[i]);
    }
  }
  return new Float32Array(out);
}

// Abstand vom Punkt (x, y) in Richtung (ux, uy) bis zum Rand des Rohteils (von oben gesehen); 0, wenn schon außerhalb
export function distToStockEdge(st, x, y, ux, uy) {
  if (st.type === 'cyl' || st.type === 'cylz') {
    const dx = x - st.cx, dy = y - st.cy, b = dx * ux + dy * uy, c = dx * dx + dy * dy - st.r * st.r, D = b * b - c;
    return D < 0 ? 0 : Math.max(0, -b + Math.sqrt(D));
  }
  // Quader (auch liegendes Rundmaterial und frei gedrehte Rohteile: umgebender Quader)
  let t = Infinity;
  if (ux > 1e-12) t = Math.min(t, (st.xmax - x) / ux); else if (ux < -1e-12) t = Math.min(t, (st.xmin - x) / ux);
  if (uy > 1e-12) t = Math.min(t, (st.ymax - y) / uy); else if (uy < -1e-12) t = Math.min(t, (st.ymin - y) / uy);
  return isFinite(t) ? Math.max(0, t) : 0;
}

// Höhenbereich des Teils über (x, y): senkrechter Strahl durch alle Dreiecke (unterste/oberste Fläche)
function zRangeAt(pos, x, y) {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < pos.length; i += 9) {
    const ax = pos[i], ay = pos[i + 1], bx = pos[i + 3], by = pos[i + 4], cx = pos[i + 6], cy = pos[i + 7];
    const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(d) < 1e-12) continue;
    const l1 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d, l2 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d, l3 = 1 - l1 - l2;
    if (l1 < -1e-9 || l2 < -1e-9 || l3 < -1e-9) continue;
    const z = l1 * pos[i + 2] + l2 * pos[i + 5] + l3 * pos[i + 8];
    if (z < lo) lo = z; if (z > hi) hi = z;
  }
  return hi >= lo ? [lo, hi] : null;
}
// Mitte des Teils von oben (Flächenschwerpunkt der nach oben zeigenden Dreiecke) – beim Propeller die Nabe
export function topCentroid(pos) {
  let A = 0, sx = 0, sy = 0;
  for (let i = 0; i < pos.length; i += 9) {
    const a = ((pos[i + 3] - pos[i]) * (pos[i + 7] - pos[i + 1]) - (pos[i + 6] - pos[i]) * (pos[i + 4] - pos[i + 1])) / 2;
    if (!(a > 0)) continue;
    A += a; sx += a * (pos[i] + pos[i + 3] + pos[i + 6]) / 3; sy += a * (pos[i + 1] + pos[i + 4] + pos[i + 7]) / 3;
  }
  return A > 0 ? [sx / A, sy / A] : null;
}

// Stütze an einen Punkt am Teil setzen: Richtung vom Teil weg (Mitte des Umrisses → Punkt), bis zum Rohteilrand
export function supportAt(pos, st, mb, px, py, o = {}) {
  const [cx, cy] = o.center || topCentroid(pos) || [(mb.xmin + mb.xmax) / 2, (mb.ymin + mb.ymax) / 2];
  let ang = o.ang;
  if (ang == null) ang = Math.atan2(py - cy, px - cx) * 180 / Math.PI;
  const a = ang * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a);
  // Ansatz am äußersten Teilpunkt in dieser Richtung (Umriss), etwas ins Teil hinein
  const w = Math.max(0.5, +o.w || 4);
  const rim = rimAlong(pos, px, py, ux, uy, w / 2);
  const ax = rim[0], ay = rim[1];
  // Dicke kurz innerhalb der Kante (Mitte und beide Ränder der Stütze; die dünnste Stelle zählt)
  const e0 = Math.min(1, w / 2);
  let zlo = -Infinity, zhi = Infinity;
  for (const q of [0, -w / 2 * 0.8, w / 2 * 0.8]) {
    const r = zRangeAt(pos, ax - ux * e0 - uy * q, ay - uy * e0 + ux * q);
    if (r) { zlo = Math.max(zlo, r[0]); zhi = Math.min(zhi, r[1]); }
  }
  if (!(zhi > zlo)) { const r = zRangeAt(pos, ax - ux * e0, ay - uy * e0) || [mb.zmin, mb.zmax]; zlo = r[0]; zhi = r[1]; }
  const thick = Math.max(0.2, zhi - zlo);
  const shape = o.shape === 'cyl' ? 'cyl' : 'box';
  const hgt = Math.min(Math.max(0.2, +o.hgt || 3), thick);
  const wEff = shape === 'cyl' ? Math.min(w, thick) : w;
  const z = o.z != null ? o.z : (zlo + zhi) / 2;
  const len = Math.max(0.5, distToStockEdge(st, ax, ay, ux, uy) + 0.5);
  return { shape, x: r3(ax), y: r3(ay), z: r3(z), ang: r3(((ang % 360) + 540) % 360 - 180), len: r3(len), w: r3(wEff), hgt: r3(hgt), embed: r3(Math.min(2, wEff / 2)) };
}
// äußerster Teilpunkt auf dem Strahl ab (px, py) in Richtung u: Kanten der Dreiecke im Streifen ±b um den Strahl
function rimAlong(pos, px, py, ux, uy, b) {
  let best = 0, found = false;
  const step = Math.max(0.05, b / 4);
  const at = (x, y) => { const dx = x - px, dy = y - py, t = dx * ux + dy * uy, s = -dx * uy + dy * ux; if (Math.abs(s) <= b && t > -b && t > best) { best = t; found = true; } };
  for (let i = 0; i < pos.length; i += 9) for (let e = 0; e < 3; e++) {
    const a = i + 3 * e, c = i + 3 * ((e + 1) % 3), L = Math.hypot(pos[c] - pos[a], pos[c + 1] - pos[a + 1]), m = Math.max(1, Math.ceil(L / step));
    for (let q = 0; q <= m; q++) at(pos[a] + (pos[c] - pos[a]) * q / m, pos[a + 1] + (pos[c + 1] - pos[a + 1]) * q / m);
  }
  return found ? [px + ux * best, py + uy * best] : [px, py];
}
const r3 = (v) => Math.round(v * 1000) / 1000;

// Automatisch: n Stützen an den am weitesten außen liegenden Stellen des Teils (bei Propellern die Blattspitzen),
// gleichmäßig verteilt; gibt es keine ausgeprägten Spitzen, gleichmäßig rundum
export function autoSupports(pos, st, mb, o = {}) {
  const n = Math.max(1, Math.min(24, Math.round(+o.count || 4)));
  const [cx, cy] = topCentroid(pos) || [(mb.xmin + mb.xmax) / 2, (mb.ymin + mb.ymax) / 2], B = 360;
  const rmax = new Float64Array(B).fill(-1);
  const add = (x, y) => {
    const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy);
    const k = ((Math.round(Math.atan2(dy, dx) * 180 / Math.PI) % B) + B) % B;
    if (r > rmax[k]) rmax[k] = r;
  };
  // Umriss von oben: Kanten der Dreiecke abtasten (Ecken allein lassen bei großen Dreiecken Lücken)
  const step = Math.max(0.2, Math.hypot(mb.xmax - mb.xmin, mb.ymax - mb.ymin) / 400);
  for (let i = 0; i < pos.length; i += 9) for (let e = 0; e < 3; e++) {
    const a = i + 3 * e, b = i + 3 * ((e + 1) % 3), L = Math.hypot(pos[b] - pos[a], pos[b + 1] - pos[a + 1]), m = Math.max(1, Math.ceil(L / step));
    for (let q = 0; q < m; q++) add(pos[a] + (pos[b] - pos[a]) * q / m, pos[a + 1] + (pos[b + 1] - pos[a + 1]) * q / m);
  }
  // Lücken füllen, glätten
  for (let pass = 0; pass < 2; pass++) for (let k = 0; k < B; k++) if (rmax[k] < 0) rmax[k] = Math.max(rmax[(k + B - 1) % B], rmax[(k + 1) % B], 0);
  const sm = new Float64Array(B);
  for (let k = 0; k < B; k++) { let s = 0; for (let d = -3; d <= 3; d++) s += rmax[(k + d + B) % B]; sm[k] = s / 7; }
  // Spitzen: lokale Maxima, deutlich über dem Mittel
  const mean = sm.reduce((a, b) => a + b, 0) / B, peaks = [];
  for (let k = 0; k < B; k++) {
    let isMax = true; for (let d = -8; d <= 8 && isMax; d++) if (d && sm[(k + d + B) % B] > sm[k]) isMax = false;
    if (isMax && sm[k] > mean * 1.08) peaks.push(k);
  }
  peaks.sort((a, b) => sm[b] - sm[a]);
  // Spitze mittig nehmen: Bereich, in dem der Umriss fast so weit außen liegt (eckige Blattspitze: zwischen den Ecken)
  for (let i = 0; i < peaks.length; i++) {
    const k = peaks[i], lim = sm[k] * 0.97;
    let l = 0, r = 0; while (l < 60 && sm[(k - l - 1 + B) % B] >= lim) l++; while (r < 60 && sm[(k + r + 1) % B] >= lim) r++;
    peaks[i] = ((Math.round(k + (r - l) / 2)) % B + B) % B;
  }
  const sep = 0.6 * 360 / n, pick = [];
  const adist = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };
  for (const k of peaks) if (pick.length < n && pick.every(q => adist(q, k) >= sep)) pick.push(k);
  // auffüllen: jeweils in die größte Lücke
  while (pick.length < n) {
    if (!pick.length) { pick.push(0); continue; }
    const s = pick.slice().sort((a, b) => a - b);
    let bg = -1, ba = 0;
    for (let i = 0; i < s.length; i++) { const a = s[i], b = i + 1 < s.length ? s[i + 1] : s[0] + 360, g = b - a; if (g > bg) { bg = g; ba = (a + g / 2) % 360; } }
    pick.push(Math.round(ba) % 360);
  }
  return pick.sort((a, b) => a - b).map(k => {
    const a = k * Math.PI / 180;
    return supportAt(pos, st, mb, cx + Math.cos(a) * sm[k] * 0.5, cy + Math.sin(a) * sm[k] * 0.5, { ang: k, shape: o.shape, w: o.w, hgt: o.hgt, center: [cx, cy] });
  });
}
