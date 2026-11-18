// Fase an schrägen und gekrümmten Kanten (3-Achs, Fräser senkrecht).
// Kanten: scharfe, nach außen gewölbte Kanten des Dreiecksnetzes (Winkel der Nachbarflächen ≥ Kantenwinkel), von oben
// erreichbar. Je Netzkante wird im senkrechten Schnitt quer zur Kante gerechnet: obere Fläche F1, Wand F2, Fase von B (Tiefe c
// auf der Wand) bis A (auf F1) – passender Kegel: eine Bahn, sonst mehrere Bahnen mit Berührpunkten gleichmäßig auf der Fase.
// Die Fräserhöhe folgt der Kante (Z ändert sich entlang der Bahn).
// Prüfung wie bei waagerechten Kanten, aber nach Abstand statt nach Höhe: Dreiecke nahe einer Fasenkante („Kantenzone“)
// darf der Fräser höchstens so tief wie geplant anschneiden, alles andere gar nicht (mit Wandabstand).

import { MeshQuery } from './finish.js';

const D2R = Math.PI / 180;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// ---------------------------------------------------------------------------
// Scharfe Kanten finden. Liefert Kantenzüge: { P: [x,y,z,…], closed, seg: [{ n1, n2, t1, t2 }] } (seg[i] = Kante P_i → P_i+1)
export function findSharpEdges(pos, topAt, { minAngle = 30, skipFlat = true } = {}) {
  const nt = (pos.length / 9) | 0;
  const key = (o) => Math.round(pos[o] * 1e4) + ',' + Math.round(pos[o + 1] * 1e4) + ',' + Math.round(pos[o + 2] * 1e4);
  const vid = new Map(), V = [], TV = new Int32Array(nt * 3), N = new Float64Array(nt * 3);
  for (let t = 0; t < nt; t++) {
    for (let k = 0; k < 3; k++) { const o = t * 9 + 3 * k, kk = key(o); let id = vid.get(kk); if (id === undefined) { id = V.length / 3; vid.set(kk, id); V.push(pos[o], pos[o + 1], pos[o + 2]); } TV[3 * t + k] = id; }
    const o = t * 9, n = cross([pos[o + 3] - pos[o], pos[o + 4] - pos[o + 1], pos[o + 5] - pos[o + 2]], [pos[o + 6] - pos[o], pos[o + 7] - pos[o + 1], pos[o + 8] - pos[o + 2]]);
    const l = Math.hypot(n[0], n[1], n[2]); if (l > 1e-12) { N[3 * t] = n[0] / l; N[3 * t + 1] = n[1] / l; N[3 * t + 2] = n[2] / l; }
  }
  // Wicklung prüfen: von oben sichtbare, nach oben zeigende Dreiecke sollen nach außen (oben) zeigen
  let up = 0, down = 0;
  for (let t = 0; t < nt; t += Math.max(1, (nt / 4000) | 0)) {
    if (Math.abs(N[3 * t + 2]) < 0.3) continue;
    const o = t * 9, cx = (pos[o] + pos[o + 3] + pos[o + 6]) / 3, cy = (pos[o + 1] + pos[o + 4] + pos[o + 7]) / 3, cz = (pos[o + 2] + pos[o + 5] + pos[o + 8]) / 3;
    if (Math.abs(topAt(cx, cy) - cz) > 0.01) continue;
    if (N[3 * t + 2] > 0) up++; else down++;
  }
  const flip = down > up ? -1 : 1;
  for (let i = 0; i < N.length; i++) N[i] *= flip;
  // Kanten mit genau zwei Dreiecken
  const E = new Map();
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
    const a = TV[3 * t + k], b = TV[3 * t + (k + 1) % 3]; if (a === b) continue;
    const kk = a < b ? a + ':' + b : b + ':' + a, l = E.get(kk);
    if (l) l.push(t); else E.set(kk, [t]);
  }
  const cosMin = Math.cos(minAngle * D2R), feat = new Map();   // Ecke -> [Kanten]
  const fe = [];
  for (const [kk, ts] of E) {
    if (ts.length !== 2) continue;
    const [t1, t2] = ts, n1 = [N[3 * t1], N[3 * t1 + 1], N[3 * t1 + 2]], n2 = [N[3 * t2], N[3 * t2 + 1], N[3 * t2 + 2]];
    if (dot(n1, n2) > cosMin) continue;
    const [a, b] = kk.split(':').map(Number);
    const pa = [V[3 * a], V[3 * a + 1], V[3 * a + 2]], pb = [V[3 * b], V[3 * b + 1], V[3 * b + 2]], mid = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2, (pa[2] + pb[2]) / 2];
    // nach außen gewölbt: das zweite Dreieck liegt hinter der Ebene des ersten
    const o2 = t2 * 9, c2 = [(pos[o2] + pos[o2 + 3] + pos[o2 + 6]) / 3, (pos[o2 + 1] + pos[o2 + 4] + pos[o2 + 7]) / 3, (pos[o2 + 2] + pos[o2 + 5] + pos[o2 + 8]) / 3];
    if (dot(sub(c2, mid), n1) > -1e-7) continue;
    // obere Fläche (F1) = die mehr nach oben zeigende; sie muss nach oben zeigen, die Wand darf nicht überhängen
    const top = n1[2] >= n2[2] ? 0 : 1, N1 = top ? n2 : n1, N2 = top ? n1 : n2;
    if (N1[2] < 0.05 || N2[2] < -0.05) continue;
    // waagerechte Kanten an waagerechten Flächen macht der bewährte Teil (Schnitt je Höhe)
    if (skipFlat && N1[2] > 0.9998 && Math.abs(pa[2] - pb[2]) < 1e-4) continue;
    // von oben sichtbar
    if (topAt(mid[0], mid[1]) > mid[2] + 0.01) continue;
    const rec = { a, b, n1: N1, n2: N2, t1: top ? t2 : t1, t2: top ? t1 : t2 };
    fe.push(rec);
    for (const v of [a, b]) { const l = feat.get(v); if (l) l.push(rec); else feat.set(v, [rec]); }
  }
  // zu Kantenzügen verketten (durch Ecken mit genau zwei Kanten)
  const used = new Set(), chains = [];
  const other = (e, v) => (e.a === v ? e.b : e.a);
  for (const e0 of fe) {
    if (used.has(e0)) continue;
    used.add(e0);
    const fwd = [e0], back = [];
    const grow = (list, v) => {
      for (;;) {
        const l = feat.get(v); if (!l || l.length !== 2) return v;
        const nx = l[0] === list[list.length - 1] ? l[1] : l[0];
        if (used.has(nx)) return v;
        used.add(nx); list.push(nx); v = other(nx, v);
      }
    };
    const vEnd = grow(fwd, e0.b), vStart = grow(back, e0.a);
    const es = back.reverse().concat(fwd);
    // Eckenfolge
    let v = es.length > 1 ? (es[0].a === es[1].a || es[0].a === es[1].b ? es[0].b : es[0].a) : e0.a;
    const P = [V[3 * v], V[3 * v + 1], V[3 * v + 2]], seg = [];
    for (const e of es) { const w = other(e, v); P.push(V[3 * w], V[3 * w + 1], V[3 * w + 2]); seg.push({ n1: e.n1, n2: e.n2, t1: e.t1, t2: e.t2 }); v = w; }
    const closed = es.length > 2 && vStart === vEnd && Math.hypot(P[0] - P[P.length - 3], P[1] - P[P.length - 2], P[2] - P[P.length - 1]) < 1e-6;
    if (closed) P.length -= 3;
    chains.push({ P, closed, seg });
  }
  return chains;
}

// ---------------------------------------------------------------------------
// Schnitt quer zur Kante. Liefert die Geometrie im Schnitt (s waagerecht zur Luft, z senkrecht, Ursprung = Kante) oder null.
export function sectionOf(n1, n2, t3, c, op, cone) {
  let th = [t3[0], t3[1], 0]; const lh = Math.hypot(th[0], th[1]);
  if (lh < 0.2 * Math.hypot(t3[0], t3[1], t3[2])) return null;             // fast senkrechte Kante
  th = [th[0] / lh, th[1] / lh, 0];
  let nh = [th[1], -th[0], 0];
  if (dot(nh, n2) + 0.25 * dot(nh, n1) < 0) nh = [-nh[0], -nh[1], 0];
  const tr = (v) => [dot(v, nh), v[2]];
  let v1 = tr(cross(n1, th)); if (v1[0] > 0) v1 = [-v1[0], -v1[1]];
  let v2 = tr(cross(n2, th)); if (Math.abs(v2[1]) > 0.1 ? v2[1] > 0 : v2[0] < 0) v2 = [-v2[0], -v2[1]];
  const l1 = Math.hypot(v1[0], v1[1]), l2 = Math.hypot(v2[0], v2[1]);
  if (l1 < 1e-9 || l2 < 1e-9) return null;
  v1 = [v1[0] / l1, v1[1] / l1]; v2 = [v2[0] / l2, v2[1] / l2];
  const B = [c * v2[0], c * v2[1]];
  let d;
  if (cone && op.angleFromTool !== false) { const a = cone.half * D2R; d = [-Math.sin(a), Math.cos(a)]; }
  else { const t = Math.min(85, Math.max(5, +op.chamferAngle || 45)) * D2R, u = [-v2[0], -v2[1]]; d = [u[0] * Math.cos(t) - u[1] * Math.sin(t), u[0] * Math.sin(t) + u[1] * Math.cos(t)]; }
  // A = Schnitt der Fasenlinie (von B in Richtung d) mit F1 (λ·v1)
  const det = d[0] * (-v1[1]) - (-v1[0]) * d[1];
  if (Math.abs(det) < 1e-9) return null;
  const mu = ((-B[0]) * (-v1[1]) - (-v1[0]) * (-B[1])) / det, lam = (d[0] * (-B[1]) - d[1] * (-B[0])) / det;
  if (!(mu > 1e-6 && lam > 1e-6) || lam > 20 * c) return null;
  return { nh, v1, v2, A: [lam * v1[0], lam * v1[1]], B, d, w: lam };
}

// Fräserlagen im Schnitt: K Bahnen (Berührpunkt gleichmäßig auf A–B) oder eine Bahn beim passenden Kegel.
// Liefert [{ u, dz, pen }] (u = Abstand Fräsermitte von der Kante waagerecht zur Luft, dz = Spitze unter der Kante).
export function sectionPasses(sec, prof, cone, tipOff, K, forceMulti = false) {
  const R = prof.R, pf = (r) => (r <= R + 1e-9 ? prof.p(Math.max(0, r)) : Infinity);
  const { A, B, v1, v2, d } = sec;
  // Zielrand (Material darunter/dahinter) als Punktfolge: F1 von innen bis A, Fase A–B, Wand ab B nach unten
  const pts = [];
  const lin = (P, Q, n) => { for (let k = 0; k <= n; k++) pts.push([P[0] + (Q[0] - P[0]) * k / n, P[1] + (Q[1] - P[1]) * k / n]); };
  const far1 = [A[0] + v1[0] * (R + 1), A[1] + v1[1] * (R + 1)], far2 = [B[0] + v2[0] * (R + 1), B[1] + v2[1] * (R + 1)];
  lin(far1, A, 400); const iA = pts.length - 1; lin(A, B, 400); const iB = pts.length - 1; lin(B, far2, 400);
  const corner = []; { const E = [0, 0]; for (let k = 0; k <= 300; k++) { const t = (R + 1) * k / 300; corner.push([E[0] + v1[0] * t, E[1] + v1[1] * t], [E[0] + v2[0] * t, E[1] + v2[1] * t]); } }
  const drop = (u) => { let best = -Infinity, bi = -1; for (let i = 0; i < pts.length; i++) { const r = Math.abs(pts[i][0] - u); if (r > R) continue; const v = pts[i][1] - pf(r); if (v > best) { best = v; bi = i; } } return [best, bi]; };
  const penOf = (u, zt) => { let m = 0; for (const q of corner) { const r = Math.abs(q[0] - u); if (r > R) continue; m = Math.max(m, q[1] - zt - pf(r)); } return m; };
  if (cone && !forceMulti) {
    const a = cone.half * D2R;
    if (Math.abs(Math.atan2(-d[0], d[1]) - a) < 0.25 * D2R) {
      // passender Kegel: Flanke durch A und B, Spitze um den Spitzenabstand unter B
      let to = Math.max(0, tipOff);
      const need = (t) => cone.tip + (A[1] - (B[1] - t)) * Math.tan(a);
      if (need(to) > R - 1e-6) to = Math.max(0, (R - cone.tip) / Math.tan(a) - (A[1] - B[1]));
      if (need(to) > R - 1e-6) return null;
      const u = B[0] + cone.tip + to * Math.tan(a), zt = B[1] - to;
      return [{ u, dz: zt, pen: penOf(u, zt), single: true }];
    }
  }
  // Berührpunkt je Bahn: u so, dass der höchste Berührpunkt des abgesenkten Fräsers auf P_k liegt (Halbierung)
  const out = [];
  for (let k = 0; k < K; k++) {
    const target = iA + (iB - iA) * (k + 0.5) / K;
    let lo = Math.min(A[0], B[0]) - R, hi = Math.max(A[0], B[0]) + R;
    for (let it = 0; it < 40; it++) { const m = (lo + hi) / 2, [, bi] = drop(m); if (bi < target) lo = m; else hi = m; }
    const u = (lo + hi) / 2, [zt] = drop(u);
    if (!isFinite(zt)) return null;
    out.push({ u, dz: zt, pen: penOf(u, zt) });
  }
  return out;
}
// stehen bleibende Rautiefe auf der Fase für eine Bahnfolge
export function sectionScallop(sec, prof, passes) {
  const R = prof.R, pf = (r) => (r <= R + 1e-9 ? prof.p(Math.max(0, r)) : Infinity);
  let worst = 0;
  for (let k = 0; k <= 200; k++) {
    const s = sec.A[0] + (sec.B[0] - sec.A[0]) * k / 200, z = sec.A[1] + (sec.B[1] - sec.A[1]) * k / 200;
    let m = Infinity; for (const q of passes) { const r = Math.abs(s - q.u); if (r <= R) m = Math.min(m, q.dz + pf(r)); }
    worst = Math.max(worst, m - z);
  }
  return worst;
}

// ---------------------------------------------------------------------------
// Kantenzone: Dreiecke (fein unterteilt) näher als rho an einer Fasenkante -> near, sonst far.
export function splitZones(pos, polys, rho) {
  const cs = Math.max(1, rho * 2), hash = new Map(), segs = [];
  for (const { P, closed } of polys) {
    const n = P.length / 3, m = closed ? n : n - 1;
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % n, a = [P[3 * i], P[3 * i + 1], P[3 * i + 2]], b = [P[3 * j], P[3 * j + 1], P[3 * j + 2]], si = segs.length;
      segs.push([a, b]);
      const x0 = Math.floor((Math.min(a[0], b[0]) - rho) / cs), x1 = Math.floor((Math.max(a[0], b[0]) + rho) / cs);
      const y0 = Math.floor((Math.min(a[1], b[1]) - rho) / cs), y1 = Math.floor((Math.max(a[1], b[1]) + rho) / cs);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const k = x + ':' + y, l = hash.get(k); if (l) l.push(si); else hash.set(k, [si]); }
    }
  }
  const dSeg = (p, s) => { const [a, b] = s, ab = sub(b, a), L2 = dot(ab, ab); let t = L2 > 0 ? dot(sub(p, a), ab) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t; return Math.hypot(p[0] - a[0] - ab[0] * t, p[1] - a[1] - ab[1] * t, p[2] - a[2] - ab[2] * t); };
  const near = [], far = [];
  const nt = (pos.length / 9) | 0;
  const rec = (T, cand, depth) => {
    const c = [(T[0] + T[3] + T[6]) / 3, (T[1] + T[4] + T[7]) / 3, (T[2] + T[5] + T[8]) / 3];
    let rt = 0; for (let k = 0; k < 9; k += 3) rt = Math.max(rt, Math.hypot(T[k] - c[0], T[k + 1] - c[1], T[k + 2] - c[2]));
    let dc = Infinity; for (const si of cand) dc = Math.min(dc, dSeg(c, segs[si]));
    if (dc - rt > rho) { far.push(...T); return; }
    if (dc + rt <= rho) { near.push(...T); return; }
    if (rt < 0.06 || depth > 14) { (dc <= rho ? near : far).push(...T); return; }
    const m = (i, j) => [(T[i] + T[j]) / 2, (T[i + 1] + T[j + 1]) / 2, (T[i + 2] + T[j + 2]) / 2];
    const a = T.slice(0, 3), b = T.slice(3, 6), cc = T.slice(6, 9), ab = m(0, 3), bc = m(3, 6), ca = m(6, 0);
    for (const q of [[...a, ...ab, ...ca], [...ab, ...b, ...bc], [...ca, ...bc, ...cc], [...ab, ...bc, ...ca]]) rec(q, cand, depth + 1);
  };
  for (let t = 0; t < nt; t++) {
    const o = t * 9, T = Array.from(pos.subarray ? pos.subarray(o, o + 9) : pos.slice(o, o + 9));
    const x0 = Math.floor((Math.min(T[0], T[3], T[6]) - rho) / cs), x1 = Math.floor((Math.max(T[0], T[3], T[6]) + rho) / cs);
    const y0 = Math.floor((Math.min(T[1], T[4], T[7]) - rho) / cs), y1 = Math.floor((Math.max(T[1], T[4], T[7]) + rho) / cs);
    const cand = new Set();
    for (let y = y0; y <= y1 && cand.size < 4000; y++) for (let x = x0; x <= x1; x++) { const l = hash.get(x + ':' + y); if (l) for (const si of l) cand.add(si); }
    if (!cand.size) { far.push(...T); continue; }
    rec(T, [...cand], 0);
  }
  return { near: Float64Array.from(near), far: Float64Array.from(far) };
}

export { MeshQuery };
