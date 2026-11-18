// Kanten für die Kontur „ab Kante“: Oberkanten von Wänden (Bohrung, gerade Linie, geschwungene Linie).
// Gesucht werden scharfe, nach außen gewölbte Kanten (Knick > 30°) zwischen einer nach oben zeigenden Fläche und einer
// steilen Wand darunter; senkrechte Kanten (Wandecken) zählen nicht. Die Stücke werden zu Linien verbunden und an
// Ecken (Knick > 40°) und Abzweigungen geteilt. Ergebnis je Kante: Q (Punkte x,y,z …), geschlossen, Art und Maße.
const CACHE = new WeakMap();

export function contourEdges(pos) {
  if (!pos) return [];
  const hit = CACHE.get(pos); if (hit) return hit;
  const nt = (pos.length / 9) | 0, vid = new Map(), V = [], tv = new Int32Array(nt * 3), N = new Float64Array(nt * 3), C = new Float64Array(nt * 3), ok = new Uint8Array(nt);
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
    for (let k = 0; k < 3; k++) C[t * 3 + k] = (pos[o + k] + pos[o + 3 + k] + pos[o + 6 + k]) / 3;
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
  // je Stück die Richtung der Wand (Normale zeigt vom Material weg): Bohrung oder Zapfen
  const cos30 = Math.cos(30 * Math.PI / 180), adj = new Map(), wn = new Map(), wk = (a, b) => (a < b ? a + ',' + b : b + ',' + a);
  const link = (a, b) => { const l = adj.get(a); if (l) l.push(b); else adj.set(a, [b]); };
  for (const [key, ts] of E) {
    if (ts.length > 2) continue;
    const a = Math.floor(key / 4194304), b = key % 4194304;
    const dx = V[b * 3] - V[a * 3], dy = V[b * 3 + 1] - V[a * 3 + 1], dz = V[b * 3 + 2] - V[a * 3 + 2];
    if (Math.abs(dz) > 0.7 * Math.hypot(dx, dy, dz)) continue;   // (fast) senkrecht: Wandecke
    if (ts.length === 1) {
      // Netz ohne gemeinsame Punkte (Wand und Deckel getrennt): Oberrand einer steilen Wand, dritter Punkt tiefer
      const t = ts[0], c = tv[t * 3] + tv[t * 3 + 1] + tv[t * 3 + 2] - a - b;
      if (Math.abs(N[t * 3 + 2]) < 0.6 && V[c * 3 + 2] < Math.min(V[a * 3 + 2], V[b * 3 + 2]) - 1e-4) { link(a, b); link(b, a); wn.set(wk(a, b), [N[t * 3], N[t * 3 + 1]]); }
      continue;
    }
    const [p, q] = ts;
    if (N[p * 3] * N[q * 3] + N[p * 3 + 1] * N[q * 3 + 1] + N[p * 3 + 2] * N[q * 3 + 2] >= cos30) continue;
    // nach außen gewölbt: die Nachbarfläche liegt hinter der Ebene der anderen
    const mx = (V[a * 3] + V[b * 3]) / 2, my = (V[a * 3 + 1] + V[b * 3 + 1]) / 2, mz = (V[a * 3 + 2] + V[b * 3 + 2]) / 2;
    if (N[p * 3] * (C[q * 3] - mx) + N[p * 3 + 1] * (C[q * 3 + 1] - my) + N[p * 3 + 2] * (C[q * 3 + 2] - mz) > -1e-9) continue;
    // Oberkante einer Wand: eine Fläche zeigt nach oben, die andere ist steil
    const zp = N[p * 3 + 2], zq = N[q * 3 + 2];
    if (!(Math.max(zp, zq) > 0.3 && Math.min(Math.abs(zp), Math.abs(zq)) < 0.6)) continue;
    link(a, b); link(b, a);
    const w = Math.abs(zp) < Math.abs(zq) ? p : q; wn.set(wk(a, b), [N[w * 3], N[w * 3 + 1]]);
  }
  const dir = (a, b) => { const x = V[b * 3] - V[a * 3], y = V[b * 3 + 1] - V[a * 3 + 1], z = V[b * 3 + 2] - V[a * 3 + 2], l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
  const cos40 = Math.cos(40 * Math.PI / 180);
  const isBreak = (v) => { const l = adj.get(v); if (l.length !== 2) return true; const d1 = dir(l[0], v), d2 = dir(v, l[1]); return d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2] < cos40; };
  const brk = new Set(); for (const v of adj.keys()) if (isBreak(v)) brk.add(v);
  const used = new Set(), ek = wk, out = [];
  const walk = (s, n) => {
    const ids = [s]; let prev = s, cur = n; used.add(ek(s, n));
    while (true) {
      ids.push(cur);
      if (cur === s || brk.has(cur)) break;
      const nx = adj.get(cur).find(w => w !== prev && !used.has(ek(cur, w)));
      if (nx === undefined) break;
      used.add(ek(cur, nx)); prev = cur; cur = nx;
    }
    return ids;
  };
  for (const s of brk) for (const n of adj.get(s)) if (!used.has(ek(s, n))) out.push(walk(s, n));
  for (const s of adj.keys()) for (const n of adj.get(s)) if (!used.has(ek(s, n))) out.push(walk(s, n));   // Ringe ohne Ecke
  const res = out.map(ids => describe(ids.flatMap(i => [V[i * 3], V[i * 3 + 1], V[i * 3 + 2]]), ids[0] === ids[ids.length - 1], wn.get(wk(ids[0], ids[1])))).filter(e => e.len > 1e-3);
  CACHE.set(pos, res);
  return res;
}

// Art (Kreis/Linie/Bogen), Länge, Höhe; bei Kreisen: Bohrung (Wand zeigt zur Mitte) oder Zapfen
function describe(Q, closed, w) {
  const n = Q.length / 3;
  let len = 0, zTop = -Infinity, zBot = Infinity;
  for (let i = 0; i < n; i++) { zTop = Math.max(zTop, Q[i * 3 + 2]); zBot = Math.min(zBot, Q[i * 3 + 2]); if (i) len += Math.hypot(Q[i * 3] - Q[i * 3 - 3], Q[i * 3 + 1] - Q[i * 3 - 2], Q[i * 3 + 2] - Q[i * 3 - 1]); }
  const e = { Q, closed, len, zTop, zBot, kind: closed ? 'loop' : 'curve', sharp: new Array(n - 1).fill(1) };
  if (closed && n >= 7) {
    let cx = 0, cy = 0; for (let i = 0; i < n - 1; i++) { cx += Q[i * 3]; cy += Q[i * 3 + 1]; }
    cx /= n - 1; cy /= n - 1;
    let r = 0; for (let i = 0; i < n - 1; i++) r += Math.hypot(Q[i * 3] - cx, Q[i * 3 + 1] - cy); r /= n - 1;
    let round = zTop - zBot < 0.01 && r > 1e-3;
    for (let i = 0; round && i < n - 1; i++) if (Math.abs(Math.hypot(Q[i * 3] - cx, Q[i * 3 + 1] - cy) - r) > 0.03 * r + 0.005) round = false;
    if (round) Object.assign(e, { kind: 'circle', cx, cy, r, hole: !!w && w[0] * (cx - (Q[0] + Q[3]) / 2) + w[1] * (cy - (Q[1] + Q[4]) / 2) > 0 });
  } else if (!closed) {
    const ax = Q[0], ay = Q[1], az = Q[2], bx = Q[n * 3 - 3], by = Q[n * 3 - 2], bz = Q[n * 3 - 1], L = Math.hypot(bx - ax, by - ay, bz - az);
    let straight = L > 1e-6;
    for (let i = 1; straight && i < n - 1; i++) {
      const px = Q[i * 3] - ax, py = Q[i * 3 + 1] - ay, pz = Q[i * 3 + 2] - az;
      const t = (px * (bx - ax) + py * (by - ay) + pz * (bz - az)) / (L * L);
      if (Math.hypot(px - t * (bx - ax), py - t * (by - ay), pz - t * (bz - az)) > 0.01) straight = false;
    }
    if (straight) e.kind = 'line';
  }
  return e;
}

// Abstand in der Draufsicht von (x, y) zur Kante; an offenen Enden nicht darüber hinaus (über das Ende hinaus
// höchstens „over“ mm) – sonst liefe die Bahn um die Ecke an der nächsten Wand weiter
export function edgeDistXY(x, y, Q, closed, over = 0) {
  let best = Infinity;
  const n = Q.length / 3;
  for (let i = 1; i < n; i++) {
    const ax = Q[i * 3 - 3], ay = Q[i * 3 - 2], dx = Q[i * 3] - ax, dy = Q[i * 3 + 1] - ay, L2 = dx * dx + dy * dy;
    if (L2 < 1e-12) continue;
    let t = ((x - ax) * dx + (y - ay) * dy) / L2;
    if (!closed) {
      const L = Math.sqrt(L2);
      if (i === 1 && t < 0 && -t * L > over) continue;
      if (i === n - 1 && t > 1 && (t - 1) * L > over) continue;
    }
    t = Math.max(0, Math.min(1, t));
    const d = Math.hypot(ax + dx * t - x, ay + dy * t - y);
    if (d < best) best = d;
  }
  return best;
}
