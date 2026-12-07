// Fase (Kanten brechen), 3-Achs.
// Findet die Kanten ebener Flächen (oben am Modell, an Absätzen, Bohrungen und Taschen) exakt am Dreiecksnetz, rechnet die
// Fräserlage im Schnitt quer zur Kante und prüft jede Bahnposition exakt gegen das Modell: Der Fräser darf nur das
// Fasendreieck an seiner Kante abtragen. Stößt er an eine höhere Wand, an den Boden darunter, an eine andere Kante oder an
// stehen gebliebenes Rohmaterial, endet die Bahn vorher (mit einstellbarem Abstand).
// Fräser: Fasenfräser/V-Stichel/Anbohrer mit passendem Winkel = eine Bahn (wie Fusion 360 „2D-Fase“). Anderer Winkel, Kugel-
// oder Schaftfräser = mehrere Bahnen auf der Fasenfläche, bis höchstens die Rautiefe stehen bleibt.

import { NEG } from './grid.js';
import { toolProfile, profOffset, profClamp, flatProf } from './tools.js';
import { MeshQuery, exactFlats } from './finish.js';
import { makeDropCutter } from './clmap.js';
import { regionMasks, offsetMask, trianglesMask } from './region.js';
import { PathBuilder, MOVE, STRIDE, simplify } from './toolpath.js';
import { StockSim } from './stocksim.js';
import { heights, LiftMap, Mover, cachedCL } from './ops.js';
import { findSharpEdges, sectionOf, sectionPasses, sectionScallop, splitZones } from './chamfer3d.js';

const D2R = Math.PI / 180;
function fmt(v) { return String(Math.round(v * 100) / 100).replace('.', globalThis.FW_DEC || ','); }

// Kegel-Halbwinkel (gegen die Fräserachse) und Spitzenradius; null = kein Kegelwerkzeug
export function coneOf(tool) {
  if (!tool) return null;
  const R = tool.diameter / 2;
  if (tool.type === 'chamfer' || tool.type === 'vbit') return { half: (+tool.angle || 90) / 2, tip: Math.min((+tool.tipDiameter || 0) / 2, R) };
  if (tool.type === 'spot') return { half: (+tool.angle || 90) / 2, tip: 0 };
  if (tool.type === 'taperflat') return { half: +tool.taper || 0, tip: Math.min((+tool.tipDiameter || 0) / 2, R) };
  return null;
}

// ---------------------------------------------------------------------------
// Schnitt quer zur Kante: s = Abstand von der Wand (s < 0 im Material), z relativ zur Kantenhöhe.
// Fase: z = −c − s·c/w zwischen s = −w (Oberseite) und s = 0 (Wand). Jede Bahn: u = Abstand Fräsermitte – Wand (nach außen),
// dz = Spitzenhöhe, pen = wie tief der Fräser in die (ungefaste) Kante greift – mehr darf die Prüfung am Modell nicht finden.
export function chamferPlan(tool, prof, op) {
  const c = Math.max(0.01, +op.chamferDepth || 0.5);
  const th = Math.min(85, Math.max(5, +op.chamferAngle || 45)), ta = Math.tan(th * D2R);
  const nd = Math.max(1, Math.min(20, Math.round(+op.depthPasses || 1)));
  const notes = [], passes = [], cone = coneOf(tool);
  if (cone && Math.abs(cone.half - th) <= 0.25) {
    // passender Kegel: eine Bahn je Tiefe. Spitze um den Spitzenabstand unter der Fase, damit die Kegelflanke die Fase
    // ganz schneidet (Spitze selbst schneidet schlecht).
    const tA = Math.tan(cone.half * D2R), cmax = Math.max(0.01, prof.cutH - 0.002);
    let cc = c;
    if (cc > cmax) { cc = cmax; notes.push({ k: 'tooBig', c, cmax }); }
    let to = Math.max(0, +op.tipOffset || 0);
    if (cc + to > cmax + 1e-9) { to = Math.max(0, cmax - cc); notes.push({ k: 'tip', to }); }
    for (let k = 1; k <= nd; k++) { const d = cc * k / nd; passes.push({ u: cone.tip + to * tA, dz: -d - to, pen: d, depth: k - 1 }); }
    return { mode: 'single', c: cc, w: cc * ta, theta: th, tipOff: to, cone, passes, notes, scallop: 0, gap: false };
  }
  const R = prof.R, pr = prof.p, sc = Math.max(0.002, +op.scallop || 0.02);
  const pf = (d) => (d <= R + 1e-9 ? pr(d) : Infinity);
  let worst = 0, gap = false;
  for (let k = 1; k <= nd; k++) {
    const d = c * k / nd, res = coverSection(pf, R, d, d * ta, sc);
    worst = Math.max(worst, res.worst); gap = gap || res.gap;
    for (const q of res.passes) passes.push(Object.assign(q, { depth: k - 1 }));
  }
  if (gap) notes.push({ k: 'gap', worst });
  return { mode: 'multi', c, w: c * ta, theta: th, tipOff: 0, cone, passes, notes, scallop: worst, gap };
}

// Bahnen im Schnitt so wählen, dass auf der Fasenfläche höchstens sc stehen bleibt (von oben nach unten, je Bahn
// möglichst weit). Jede Fräserlage ist im Schnitt auf die Zielform (Oberseite, Fase, Wand) abgesenkt – verletzt sie also nie.
function coverSection(pf, R, c, w, sc) {
  const sMin = -w - R - 1e-3;
  const ns = Math.max(200, Math.min(6000, Math.ceil(-sMin / 0.002)));
  const S = new Float64Array(ns + 1), T = new Float64Array(ns + 1);
  let k0 = 0;
  for (let k = 0; k <= ns; k++) { const s = sMin * (1 - k / ns); S[k] = s; T[k] = s <= -w ? 0 : -c - s * c / w; if (s < -w) k0 = k + 1; }
  const du = Math.max(0.001, Math.min(0.01, (w + 2 * R) / 1200));
  const cands = [];
  for (let u = -w - R; u <= R + 1e-9; u += du) {
    let zt = -Infinity;
    for (let k = 0; k <= ns; k++) { const d = Math.abs(S[k] - u); if (d > R) continue; const v = T[k] - pf(d); if (v > zt) zt = v; }
    if (!(zt > -Infinity)) continue;
    let a = -1, b = -1;
    for (let k = k0; k <= ns; k++) { const d = Math.abs(S[k] - u); if (d > R) continue; if (zt + pf(d) - T[k] <= sc + 1e-9) { if (a < 0) a = k; b = k; } }
    if (a >= 0) cands.push({ u, zt, a, b });
  }
  const out = [];
  let cur = k0, gap = false, guard = 0;
  while (cur <= ns && guard++ < 5000) {
    let best = null;
    for (const q of cands) if (q.a <= cur && q.b >= cur && (!best || q.b > best.b || (q.b === best.b && q.zt > best.zt))) best = q;
    if (!best) {
      gap = true;
      let nb = null; for (const q of cands) if (q.a > cur && (!nb || q.a < nb.a || (q.a === nb.a && q.b > nb.b))) nb = q;
      if (!nb) break;
      best = nb;
    }
    out.push(best); cur = best.b + 1;
  }
  let worst = 0;
  for (let k = k0; k <= ns; k++) {
    let m = Infinity;
    for (const q of out) { const d = Math.abs(S[k] - q.u); if (d <= R) m = Math.min(m, q.zt + pf(d)); }
    worst = Math.max(worst, m - T[k]);
  }
  const passes = out.map(q => ({ u: q.u, dz: q.zt, pen: q.u <= R ? Math.max(0, -q.zt - pf(Math.max(0, q.u))) : 0 }));
  return { passes, worst: isFinite(worst) ? worst : c, gap: gap || !isFinite(worst) };
}

// ---------------------------------------------------------------------------
// Netz-Hilfen

// Waagerechter Schnitt des Netzes auf Höhe z0 -> Linienzüge (geschlossen, wo das Netz dicht ist)
export function sliceMesh(pos, z0) {
  const nt = (pos.length / 9) | 0, segs = [];
  for (let t = 0; t < nt; t++) {
    const o = t * 9, z1 = pos[o + 2], z2 = pos[o + 5], z3 = pos[o + 8];
    const u1 = z1 > z0, u2 = z2 > z0, u3 = z3 > z0;
    if (u1 === u2 && u2 === u3) continue;
    const P = [];
    for (let e = 0; e < 3; e++) {
      let a = o + 3 * e, b = o + 3 * ((e + 1) % 3);
      if ((pos[a + 2] > z0) === (pos[b + 2] > z0)) continue;
      // feste Reihenfolge der Ecken: dieselbe Kante aus beiden Dreiecken ergibt genau denselben Punkt
      if (pos[a] > pos[b] || (pos[a] === pos[b] && (pos[a + 1] > pos[b + 1] || (pos[a + 1] === pos[b + 1] && pos[a + 2] > pos[b + 2])))) { const q = a; a = b; b = q; }
      const s = (z0 - pos[a + 2]) / (pos[b + 2] - pos[a + 2]);
      P.push(pos[a] + (pos[b] - pos[a]) * s, pos[a + 1] + (pos[b + 1] - pos[a + 1]) * s);
    }
    if (P.length === 4 && Math.hypot(P[2] - P[0], P[3] - P[1]) > 1e-7) segs.push(P);
  }
  const key = (x, y) => Math.round(x * 1e5) + ':' + Math.round(y * 1e5);
  const map = new Map();
  segs.forEach((s, i) => { for (let e = 0; e < 2; e++) { const k = key(s[2 * e], s[2 * e + 1]); const l = map.get(k); if (l) l.push(i); else map.set(k, [i]); } });
  const used = new Uint8Array(segs.length), loops = [];
  const walk = (x, y, out) => {
    for (;;) {
      const k = key(x, y), l = map.get(k);
      let nxt = -1; if (l) for (const j of l) if (!used[j]) { nxt = j; break; }
      if (nxt < 0) return;
      used[nxt] = 1;
      const s = segs[nxt], first = key(s[0], s[1]) === k;
      x = first ? s[2] : s[0]; y = first ? s[3] : s[1];
      out.push(x, y);
    }
  };
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const s = segs[i], fwd = [s[0], s[1], s[2], s[3]];
    walk(s[2], s[3], fwd);
    let closed = key(fwd[0], fwd[1]) === key(fwd[fwd.length - 2], fwd[fwd.length - 1]);
    let pts = fwd;
    if (!closed) {
      const back = []; walk(s[0], s[1], back);
      const rb = []; for (let k = back.length - 2; k >= 0; k -= 2) rb.push(back[k], back[k + 1]);
      pts = rb.concat(fwd);
    }
    pts = dedupe(pts, closed);
    if (pts.length >= 4) loops.push({ p: pts, closed });
  }
  return loops;
}

// Dreiecke auf zlo ≤ z ≤ zhi beschneiden (für die Prüfung: Material über der Kante / unter der Fase / dazwischen)
export function clipMesh(pos, zlo, zhi) {
  const out = [], nt = (pos.length / 9) | 0;
  const clip = (P, z0, sg) => {
    const o = [];
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length], da = sg * (a[2] - z0), db = sg * (b[2] - z0);
      if (da >= 0) o.push(a);
      if ((da >= 0) !== (db >= 0)) { const s = da / (da - db); o.push([a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, z0]); }
    }
    return o;
  };
  for (let t = 0; t < nt; t++) {
    const o = t * 9, z1 = pos[o + 2], z2 = pos[o + 5], z3 = pos[o + 8];
    const mn = Math.min(z1, z2, z3), mx = Math.max(z1, z2, z3);
    if (mx < zlo || mn > zhi) continue;
    if (mn >= zlo && mx <= zhi) { for (let i = 0; i < 9; i++) out.push(pos[o + i]); continue; }
    let P = [[pos[o], pos[o + 1], z1], [pos[o + 3], pos[o + 4], z2], [pos[o + 6], pos[o + 7], z3]];
    if (mn < zlo) P = clip(P, zlo, 1);
    if (P.length >= 3 && mx > zhi) P = clip(P, zhi, -1);
    for (let i = 1; i + 1 < P.length; i++) out.push(...P[0], ...P[i], ...P[i + 1]);
  }
  return Float64Array.from(out);
}

function dedupe(p, closed) {
  const out = [];
  for (let i = 0; i < p.length; i += 2) { const n = out.length; if (n && Math.hypot(p[i] - out[n - 2], p[i + 1] - out[n - 1]) < 1e-6) continue; out.push(p[i], p[i + 1]); }
  if (closed) while (out.length >= 6 && Math.hypot(out[0] - out[out.length - 2], out[1] - out[out.length - 1]) < 1e-6) out.length -= 2;
  return out;
}
function resample(p, closed, maxSeg) {
  const n = p.length / 2, m = closed ? n : n - 1, out = [];
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % n, ax = p[2 * i], ay = p[2 * i + 1], bx = p[2 * j], by = p[2 * j + 1];
    const k = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / maxSeg));
    for (let s = 0; s < k; s++) out.push(ax + (bx - ax) * s / k, ay + (by - ay) * s / k);
  }
  if (!closed) out.push(p[2 * (n - 1)], p[2 * (n - 1) + 1]);
  return out;
}
function polyLen(p, closed) {
  let L = 0; for (let i = 2; i < p.length; i += 2) L += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
  if (closed && p.length >= 4) L += Math.hypot(p[0] - p[p.length - 2], p[1] - p[p.length - 1]);
  return L;
}
// Zusammenhängende Indexfolgen mit ok(i) (geschlossen: über das Ende hinweg verbunden)
function runsOf(n, closed, ok) {
  const runs = [];
  let s0 = 0;
  if (closed) { while (s0 < n && ok(s0)) s0++; if (s0 >= n) return [Array.from({ length: n }, (_, i) => i)]; }
  let cur = [];
  for (let q = 0; q < n; q++) {
    const i = closed ? (s0 + 1 + q) % n : q;
    if (ok(i)) cur.push(i); else { if (cur.length) runs.push(cur); cur = []; }
  }
  if (cur.length) runs.push(cur);
  return runs;
}
function signedArea(p) { let A = 0; const n = p.length / 2; for (let i = 0; i < n; i++) { const j = (i + 1) % n; A += p[2 * i] * p[2 * j + 1] - p[2 * j] * p[2 * i + 1]; } return A / 2; }

// Rückwärts-Zacken entfernen: Der Versatz an sehr kurzen Kantenstücken (Netz) erzeugt winzige Rücksprünge (vor,
// 0,01 mm zurück, wieder vor). Die Maschine müsste dort jedes Mal fast anhalten – der Fräser ruckelt. Punkte mit Knick
// über 120° an einem Stück unter minLen fallen weg (Abweichung höchstens minLen).
export function dropBacksteps(q, minLen = 0.05) {
  for (let pass = 0; pass < 20 && q.length > 3; pass++) {
    const out = [q[0]];
    for (let i = 1; i < q.length - 1; i++) {
      const a = out[out.length - 1], b = q[i], c = q[i + 1];
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - b[0], vy = c[1] - b[1], vz = c[2] - b[2];
      const lu = Math.hypot(ux, uy, uz), lv = Math.hypot(vx, vy, vz);
      if (lu < 1e-6) continue;
      if ((lu < minLen || lv < minLen) && ux * vx + uy * vy + uz * vz < -0.5 * lu * lv) continue;
      out.push(b);
    }
    out.push(q[q.length - 1]);
    if (out.length === q.length) break;
    q = out;
  }
  return q;
}

// Linienzug (Material links, Luft rechts) um d versetzen: d > 0 nach rechts (in die Luft). Außen an Ecken Bögen, innen
// Schnittpunkt der Nachbarlinien. src = Index des Kantenpunkts, zu dem jeder Bahnpunkt gehört.
export function offsetPolyline(p, closed, d, tol) {
  const n = p.length / 2, m = closed ? n : n - 1;
  const nx = new Float64Array(m), ny = new Float64Array(m);
  for (let i = 0; i < m; i++) { const j = (i + 1) % n, dx = p[2 * j] - p[2 * i], dy = p[2 * j + 1] - p[2 * i + 1], L = Math.hypot(dx, dy) || 1; nx[i] = dy / L; ny[i] = -dx / L; }
  const pts = [], src = [], ad = Math.abs(d), sg = d < 0 ? -1 : 1;
  const astep = ad > tol ? 2 * Math.acos(Math.max(-1, 1 - tol / ad)) : Math.PI / 2;
  for (let i = 0; i < n; i++) {
    const x = p[2 * i], y = p[2 * i + 1];
    const ia = closed ? (i - 1 + m) % m : i - 1, ib = closed ? i % m : i;
    const hasA = closed || i > 0, hasB = closed || i < m;
    if (!hasA || !hasB) { const s = hasB ? ib : ia; pts.push(x + nx[s] * d, y + ny[s] * d); src.push(i); continue; }
    const ax = nx[ia], ay = ny[ia], bx = nx[ib], by = ny[ib];
    const cr = (ax * by - ay * bx) * sg, dot = ax * bx + ay * by;
    if (cr > 1e-9 && ad > 1e-9) {
      const a0 = Math.atan2(ay * sg, ax * sg);
      let sw = Math.atan2(by * sg, bx * sg) - a0;
      while (sw > Math.PI) sw -= 2 * Math.PI; while (sw < -Math.PI) sw += 2 * Math.PI;
      const k = Math.max(1, Math.ceil(Math.abs(sw) / astep));
      for (let s = 0; s <= k; s++) { const a = a0 + sw * s / k; pts.push(x + ad * Math.cos(a), y + ad * Math.sin(a)); src.push(i); }
    } else if (dot > -0.95) { const f = d / (1 + dot); pts.push(x + (ax + bx) * f, y + (ay + by) * f); src.push(i); }
    else { pts.push(x + ax * d, y + ay * d, x + bx * d, y + by * d); src.push(i, i); }
  }
  return { pts, src };
}

// Verbleibende Fasen-Zugabe je Rasterzelle für „Ergebnis prüfen“: So tief darf eine Fase unter das Modell gehen
// (Fasendreieck an jeder gefasten Kante). allow: [{ z, c, w, p: [x, y, …] }] aus info.chamferAllow.
export function chamferAllowance(grid, Hc, allow, prof = null) {
  const A = new Float32Array(grid.n), h = grid.h;
  for (const e of allow || []) {
    // Was der Fräser an seinen geprüften Lagen (t = Bahn der Fräsermitte, Höhe zt) im Kantenbereich abträgt – jede dieser
    // Lagen ist exakt gegen das Modell geprüft (nur das Fasendreieck, keine Wand, kein Boden). Deckt auch den Auslauf an
    // Stopp-Stellen und Übergänge zu tieferen Flächen ab.
    // 3D-Kanten: t3 = Fräserspitze je Punkt (x, y, z) – ohne Höhenband (die Lagen sind gegen das ganze Modell geprüft)
    if (prof && e.t3) {
      const t = e.t3, r = prof.R + h, step = Math.max(h, 0.08);
      const stamp3 = (ax, ay, az) => {
        const i0 = Math.max(0, Math.floor((ax - r - grid.x0) / h)), i1 = Math.min(grid.nx - 1, Math.floor((ax + r - grid.x0) / h));
        const j0 = Math.max(0, Math.floor((ay - r - grid.y0) / h)), j1 = Math.min(grid.ny - 1, Math.floor((ay + r - grid.y0) / h));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const k = j * grid.nx + i, hm = Hc[k];
          if (!(hm > az - 0.05)) continue;
          const d = Math.max(0, Math.hypot(grid.x0 + (i + 0.5) * h - ax, grid.y0 + (j + 0.5) * h - ay) - 0.75 * h);
          if (d > prof.R) continue;
          const v = hm - (az + prof.p(d));
          if (v > A[k]) A[k] = v;
        }
      };
      for (let q = 0; q + 2 < t.length; q += 3) {
        if (q + 5 >= t.length) { stamp3(t[q], t[q + 1], t[q + 2]); break; }
        const L = Math.hypot(t[q + 3] - t[q], t[q + 4] - t[q + 1]), ns = Math.max(1, Math.ceil(L / step));
        for (let s = 0; s < ns; s++) stamp3(t[q] + (t[q + 3] - t[q]) * s / ns, t[q + 1] + (t[q + 4] - t[q + 1]) * s / ns, t[q + 2] + (t[q + 5] - t[q + 2]) * s / ns);
      }
      continue;
    }
    if (prof && e.t && e.zt !== undefined) {
      const t = e.t, r = prof.R + h, step = Math.max(h, 0.08);
      const stamp = (ax, ay) => {
        const i0 = Math.max(0, Math.floor((ax - r - grid.x0) / h)), i1 = Math.min(grid.nx - 1, Math.floor((ax + r - grid.x0) / h));
        const j0 = Math.max(0, Math.floor((ay - r - grid.y0) / h)), j1 = Math.min(grid.ny - 1, Math.floor((ay + r - grid.y0) / h));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const k = j * grid.nx + i, hm = Hc[k];
          if (!(hm > e.z - e.c - 0.05 && hm < e.z + 0.05)) continue;
          const d = Math.max(0, Math.hypot(grid.x0 + (i + 0.5) * h - ax, grid.y0 + (j + 0.5) * h - ay) - 0.75 * h);
          if (d > prof.R) continue;
          const v = hm - (e.zt + prof.p(d));
          if (v > A[k]) A[k] = v;
        }
      };
      for (let q = 0; q + 1 < t.length; q += 2) {
        if (q + 3 >= t.length) { stamp(t[q], t[q + 1]); break; }
        const L = Math.hypot(t[q + 2] - t[q], t[q + 3] - t[q + 1]), n = Math.max(1, Math.ceil(L / step));
        for (let s = 0; s < n; s++) stamp(t[q] + (t[q + 2] - t[q]) * s / n, t[q + 1] + (t[q + 3] - t[q + 1]) * s / n);
      }
    }
    const { z, c, w } = e, p = prof && e.t ? [] : e.p || [];
    if (!(w > 0)) continue;
    const r = w + h, nseg = Math.max(1, p.length / 2 - 1);
    for (let s = 0; s < nseg && p.length >= 2; s++) {
      const q = 2 * s, ax = p[q], ay = p[q + 1], bx = p.length >= q + 4 ? p[q + 2] : ax, by = p.length >= q + 4 ? p[q + 3] : ay;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - r - grid.x0) / h)), i1 = Math.min(grid.nx - 1, Math.floor((Math.max(ax, bx) + r - grid.x0) / h));
      const j0 = Math.max(0, Math.floor((Math.min(ay, by) - r - grid.y0) / h)), j1 = Math.min(grid.ny - 1, Math.floor((Math.max(ay, by) + r - grid.y0) / h));
      const ex = bx - ax, ey = by - ay, L2 = ex * ex + ey * ey;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const k = j * grid.nx + i, hm = Hc[k];
        if (!(hm > z - c - 0.05 && hm < z + 0.05)) continue;
        const x = grid.x0 + (i + 0.5) * h, y = grid.y0 + (j + 0.5) * h;
        let t = L2 > 0 ? ((x - ax) * ex + (y - ay) * ey) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const d = Math.hypot(x - ax - ex * t, y - ay - ey * t);
        if (d >= w + 0.5 * h) continue;
        const v = c * Math.min(1, 1 - Math.max(0, d - 0.5 * h) / w);
        if (v > A[k]) A[k] = v;
      }
    }
  }
  return A;
}

// ---------------------------------------------------------------------------
// Operation

// ---------------------------------------------------------------------------
// Kanten finden und wählen.
// Kantenzüge werden an Ecken (Knick über 40°) in einzelne Kanten geteilt – wie in Fusion eine Kante bis zur nächsten Ecke,
// Rundungen bleiben ein Stück. Gewählte (op.edgePick) und abgewählte Kanten (op.edgeSkip) sind als Punkt auf der Kante
// gespeichert: die Wahl bleibt bei neuer Rechnung gültig und hängt nicht an STEP-Flächen (geht auch mit STL/OBJ).
// op.edgeMode 'manual': nur die gewählten Kanten; sonst alle gefundenen ohne die abgewählten, dazu die gewählten.
const CORNER_COS = Math.cos(40 * D2R);
export const EDGE_PICK_TOL = 0.15;

// Teilt einen Linienzug (d = 2 oder 3 Werte je Punkt) an Ecken; liefert je Kante die Liste ihrer Abschnitte (i -> i+1)
export function splitEdges(P, d, closed) {
  const n = P.length / d, m = closed ? n : n - 1;
  if (m < 1) return [];
  const dir = (s) => {
    const j = (s + 1) % n, v = []; let l = 0;
    for (let k = 0; k < d; k++) { const q = P[d * j + k] - P[d * s + k]; v.push(q); l += q * q; }
    l = Math.sqrt(l);
    return l > 1e-9 ? v.map(q => q / l) : null;
  };
  const corners = [];
  for (let i = closed ? 0 : 1; i < (closed ? n : n - 1); i++) {
    const a = dir((i - 1 + n) % n), b = dir(i);
    if (!a || !b) continue;
    let cs = 0; for (let k = 0; k < d; k++) cs += a[k] * b[k];
    if (cs < CORNER_COS) corners.push(i);
  }
  const all = Array.from({ length: m }, (_, s) => s);
  if (!corners.length) return [all];
  const out = [];
  if (closed) {
    for (let k = 0; k < corners.length; k++) {
      const a = corners[k], b = corners[(k + 1) % corners.length], e = [];
      for (let s = a; s !== b || !e.length; s = (s + 1) % m) { e.push(s); if (e.length > m) break; }
      out.push(e);
    }
  } else {
    const B = [0, ...corners, n - 1];
    for (let k = 0; k + 1 < B.length; k++) { const e = []; for (let s = B[k]; s < B[k + 1]; s++) e.push(s); if (e.length) out.push(e); }
  }
  return out;
}
// 3D-Punkte einer Kante (Abschnitte segs eines Linienzugs; d = 2: Höhe z)
function edgePoints(P, d, segs, z) {
  const n = P.length / d, Q = [];
  const put = (i) => Q.push(P[d * i], P[d * i + 1], d === 3 ? P[d * i + 2] : z);
  put(segs[0]); for (const s of segs) put((s + 1) % n);
  return Q;
}
// Liegt der Punkt pt auf der Kante Q (3D-Linienzug)?
export function onEdge(pt, Q, tol = EDGE_PICK_TOL) {
  for (let i = 3; i < Q.length; i += 3) {
    const ax = Q[i - 3], ay = Q[i - 2], az = Q[i - 1], dx = Q[i] - ax, dy = Q[i + 1] - ay, dz = Q[i + 2] - az;
    const L2 = dx * dx + dy * dy + dz * dz;
    const t = L2 > 0 ? Math.max(0, Math.min(1, ((pt[0] - ax) * dx + (pt[1] - ay) * dy + (pt[2] - az) * dz) / L2)) : 0;
    if (Math.hypot(ax + dx * t - pt[0], ay + dy * t - pt[1], az + dz * t - pt[2]) <= tol) return true;
  }
  return false;
}
// Punkt in der Mitte der Kante (halbe Länge) – so wird eine Wahl gespeichert
export function edgeMid(Q) {
  let L = 0; for (let i = 3; i < Q.length; i += 3) L += Math.hypot(Q[i] - Q[i - 3], Q[i + 1] - Q[i - 2], Q[i + 2] - Q[i - 1]);
  let acc = 0;
  for (let i = 3; i < Q.length; i += 3) {
    const l = Math.hypot(Q[i] - Q[i - 3], Q[i + 1] - Q[i - 2], Q[i + 2] - Q[i - 1]);
    if (acc + l >= L / 2 && l > 0) { const t = (L / 2 - acc) / l; return [0, 1, 2].map(k => Math.round((Q[i - 3 + k] + (Q[i + k] - Q[i - 3 + k]) * t) * 1000) / 1000); }
    acc += l;
  }
  return [Q[0], Q[1], Q[2]];
}
export function edgeSelection(op) {
  const pick = Array.isArray(op.edgePick) ? op.edgePick : [], skip = Array.isArray(op.edgeSkip) ? op.edgeSkip : [];
  const manual = op.edgeMode === 'manual';
  return { manual, pick, skip, state: (Q) => ({ picked: pick.some(p => onEdge(p, Q)), skipped: !manual && skip.some(p => onEdge(p, Q)) }) };
}

// Bereich: gezeichnete Formen / gewählte Flächen (nur ihre Kanten) / Ausschluss
function chamferArea(ctx, op) {
  const g = ctx.grid, h = g.h, pos = ctx.meshPos;
  const bd = op.boundary || {};
  const shapes = bd.shapes || [];
  const incSh = shapes.some(s => s.mode !== 'exclude') ? offsetMask(regionMasks({ shapes: shapes.filter(s => s.mode !== 'exclude'), faces: [] }, g, null).inc, g, h) : null;
  const facesSel = bd.faces || [];
  const { exc } = regionMasks({ shapes: shapes.filter(s => s.mode === 'exclude'), faces: [], facesEx: bd.facesEx || [] }, g, pos);
  const excEdge = exc ? offsetMask(exc, g, h) : null;
  const cellOn = (M, x, y) => { const i = Math.floor((x - g.x0) / h), j = Math.floor((y - g.y0) / h); return i >= 0 && j >= 0 && i < g.nx && j < g.ny && !!M[j * g.nx + i]; };
  return { incSh, facesSel, exc, excEdge, cellOn };
}

// Von außen erreichbare Luft unter der Höhe zr (Außen- oder Innenkante)
function reachMask(ctx, zr) {
  const g = ctx.grid, Hc = ctx.Hc, R0 = new Uint8Array(g.n), st = [];
  const push = (k) => { if (!R0[k] && !(Hc[k] > zr)) { R0[k] = 1; st.push(k); } };
  for (let i = 0; i < g.nx; i++) { push(i); push((g.ny - 1) * g.nx + i); }
  for (let j = 0; j < g.ny; j++) { push(j * g.nx); push(j * g.nx + g.nx - 1); }
  while (st.length) { const k = st.pop(), i = k % g.nx; if (i > 0) push(k - 1); if (i < g.nx - 1) push(k + 1); if (k >= g.nx) push(k - g.nx); if (k < g.n - g.nx) push(k + g.nx); }
  return R0;
}

// Sucht die Kanten. pieces: Stücke an waagerechten Flächen (2D auf Höhe zf), pieces3: schräge/gekrümmte Stücke (3D).
// list (nur mit listing): alle fasbaren Kanten mit 3D-Punkten Q und je Abschnitt: auto (ohne Wahl im Bild gefast).
function findEdges(ctx, op, area, { c, w, hts, info, cb = {}, listing = false }) {
  // Kanten nur am Teil suchen (nicht an Stützbolzen); geprüft wird später gegen Teil und Stützen
  const g = ctx.grid, h = g.h, pos = ctx.partPos || ctx.meshPos;
  const { incSh, facesSel, excEdge, cellOn } = area;
  const sel = edgeSelection(op);
  const needAll = listing || sel.manual || sel.pick.length > 0;
  if (!ctx.chamferCache) ctx.chamferCache = {};
  const CC = ctx.chamferCache;
  if (!CC.top || CC.pos !== pos) { CC.pos = pos; CC.top = new MeshQuery(pos, flatProf(1e-3)); CC.full = new Map(); CC.flats = null; CC.chains = new Map(); }
  const topAt = (x, y) => CC.top.drop(x, y);
  const inR = (z) => z <= hts.top + 1e-6 && z >= hts.bottom - 1e-6;
  const pieces = [], pieces3 = [], list = [];
  // Netze sind an Spitzen und schmalen Stellen oft nicht ganz eben: Die Oberseite sinkt dort um ein paar Hundertstel ab
  // (schmale, leicht geneigte Dreiecke; Grabsteinschild 05.12.2026: 0,01 mm an jeder Blattspitze). Solche Kanten gehören
  // zur waagerechten Kante: Schnitt etwas tiefer und Oberseite mit dieser Toleranz – sonst bricht die Kante dort ab, und
  // der Teil für schräge Kanten fast die Spitze mit mehreren Bahnen, eigenem Anfahren und Schaftberührung.
  const zSag = Math.min(0.015, 0.1 * c);
  const flatSegs = new Map();   // Kantenstücke waagerechter Kanten (Raster 0,5 mm), damit schräge Kanten sie nicht doppeln
  const fsKey = (x, y) => Math.floor(x / 0.5) + ',' + Math.floor(y / 0.5);
  const addFlatSeg = (ax, ay, bx, by, zf) => {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.5)), seen = new Set();
    for (let k = 0; k <= n; k++) { const key = fsKey(ax + (bx - ax) * k / n, ay + (by - ay) * k / n); if (seen.has(key)) continue; seen.add(key); const l = flatSegs.get(key); if (l) l.push([ax, ay, bx, by, zf]); else flatSegs.set(key, [[ax, ay, bx, by, zf]]); }
  };
  // liegt (x, y, z) innerhalb der Fasenbreite einer waagerechten Kante derselben Höhe (bis zur Senke darunter)?
  const nearFlat = (x, y, z) => {
    const dMax = Math.max(0.2, w), i0 = Math.floor(x / 0.5), j0 = Math.floor(y / 0.5);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      const l = flatSegs.get((i0 + di) + ',' + (j0 + dj)); if (!l) continue;
      for (const [ax, ay, bx, by, zf] of l) {
        if (z > zf + 0.003 || z < zf - zSag - 0.01) continue;
        const vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy, t = L2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / L2)) : 0;
        if (Math.hypot(ax + vx * t - x, ay + vy * t - y) <= dMax) return true;
      }
    }
    return false;
  };

  // Ebene Flächen (Kantenhöhen); außerhalb des Höhenbereichs nur, wenn dort Kanten gewählt sein können
  if (!CC.flats) CC.flats = exactFlats(pos, ctx.Hc, g, Math.max(0.02, h * h));
  const flatsIn = CC.flats.filter(inR);
  const flats = needAll ? CC.flats : flatsIn;
  if (!flatsIn.length && op.edgeKind === 'flat' && !needAll) return { warn: 'Keine ebenen Flächen im Höhenbereich gefunden – eine Fase braucht eine Kante an einer ebenen Fläche.', pieces, pieces3, list };
  if (sel.manual && !sel.pick.length && !listing) return { warn: 'Kanten „manuell“: noch keine Kante gewählt – im Reiter „Fase“ auf „Kanten im Bild wählen“ gehen und Kanten anklicken.', pieces, pieces3, list };

  for (let li = 0; li < flats.length; li++) {
    const zf = flats[li], zIn = inR(zf);
    cb.progress?.(0.4 * li / flats.length, `Fase: Kanten auf Z=${zf.toFixed(2)} suchen`);
    const z0 = zf - zSag;
    const loops = sliceMesh(pos, z0);
    if (!loops.length) continue;
    let fmask = null;
    if (facesSel.length) {
      // gewählte Flächen: ebene Flächen auf dieser Höhe und Wände, die an diese Höhe reichen
      const tris = facesSel.filter(t => { const o = t * 9, a = pos[o + 2], b = pos[o + 5], cc = pos[o + 8], mx = Math.max(a, b, cc), mn = Math.min(a, b, cc); return Math.abs(mx - zf) < 0.003 && (mx - mn < 0.003 || mn < z0); });
      fmask = tris.length ? offsetMask(trianglesMask(pos, tris, g), g, 2 * h) : new Uint8Array(g.n);
    }
    // außen = Luftseite von außen her erreichbar (tiefer als die halbe Fase), innen = Bohrung/Tasche
    const reach = op.outerEdges === false || op.innerEdges === false ? reachMask(ctx, zf - 0.5 * c) : null;
    const eta2 = Math.min(0.05, Math.max(0.01, 0.25 * w)), dOut = Math.max(0.05, 0.5 * w);
    for (const L0 of loops) {
      let p = resample(L0.p, L0.closed, 0.5);
      const n = p.length / 2;
      if (n < 2) continue;
      // Ausrichtung je Punkt: auf einer Seite die ebene Fläche auf Kantenhöhe, auf der anderen deutlich tiefer (Luft).
      // Mehrheit je Linienzug -> Material links, Luft rechts.
      const m = L0.closed ? n : n - 1;
      const bis = new Float64Array(2 * n), side = new Int8Array(n);
      const nrm = (s) => { const j = (s + 1) % n, dx = p[2 * j] - p[2 * s], dy = p[2 * j + 1] - p[2 * s + 1], Ls = Math.hypot(dx, dy) || 1; return [dy / Ls, -dx / Ls]; };
      let vl = 0, vr = 0;
      for (let i = 0; i < n; i++) {
        const ia = L0.closed ? (i - 1 + m) % m : Math.max(0, i - 1), ib = L0.closed ? i % m : Math.min(m - 1, i);
        const A = nrm(ia), B = nrm(ib);
        let ax = A[0] + B[0], ay = A[1] + B[1]; const al = Math.hypot(ax, ay); if (al < 1e-9) continue; ax /= al; ay /= al;
        bis[2 * i] = ax; bis[2 * i + 1] = ay;
        const x = p[2 * i], y = p[2 * i + 1];
        const tr = topAt(x + ax * eta2, y + ay * eta2), tl = topAt(x - ax * eta2, y - ay * eta2);
        const fl = tl <= zf + 0.003 && tl >= zf - zSag - 0.003, fr = tr <= zf + 0.003 && tr >= zf - zSag - 0.003;
        if (fl && tr < zf - 0.01) { side[i] = 1; vl++; } else if (fr && tl < zf - 0.01) { side[i] = -1; vr++; }
      }
      if (!vl && !vr) continue;
      const flip = vr > vl;
      if (flip) {
        const q = [], qb = new Float64Array(2 * n), qs = new Int8Array(n);
        for (let i = n - 1, k = 0; i >= 0; i--, k++) { q.push(p[2 * i], p[2 * i + 1]); qb[2 * k] = -bis[2 * i]; qb[2 * k + 1] = -bis[2 * i + 1]; qs[k] = -side[i]; }
        p = q; bis.set(qb); side.set(qs);
      }
      // waagerechte Kante hier (scharf, gerundet oder niedrig – das entscheidet dieser Teil, nicht der für schräge Kanten)
      for (let i = 0; i < m; i++) { const j = (i + 1) % n; if (side[i] === 1 && side[j] === 1) addFlatSeg(p[2 * i], p[2 * i + 1], p[2 * j], p[2 * j + 1], zf); }
      // Kantenpunkte: links ebene Fläche auf Kantenhöhe, rechts deutlich tiefer (scharfe Kante); filt = im Bereich
      const sharp = new Uint8Array(n), filt = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        if (side[i] !== 1) continue;
        const ax = bis[2 * i], ay = bis[2 * i + 1], x = p[2 * i], y = p[2 * i + 1];
        let f = zIn;
        if (f && (incSh || fmask)) { const inS = incSh && cellOn(incSh, x, y), inF = fmask && cellOn(fmask, x, y); if (!inS && !inF) f = false; }
        if (f && excEdge && cellOn(excEdge, x, y)) f = false;
        if (f && reach) { const out = cellOn(reach, x + ax * dOut, y + ay * dOut); if ((out && op.outerEdges === false) || (!out && op.innerEdges === false)) f = false; }
        const to1 = topAt(x + ax * dOut, y + ay * dOut);
        if (to1 > zf - 0.6 * c) {
          if (f) {
            const to2 = topAt(x + ax * (dOut + Math.max(0.2, 2 * w)), y + ay * (dOut + Math.max(0.2, 2 * w)));
            if (Math.abs(to2 - to1) < 0.01) info.lowLen += 0.5; else info.roundLen += 0.5;
          }
          continue;
        }
        sharp[i] = 1; filt[i] = f ? 1 : 0;
      }
      // je Kante (bis zur nächsten Ecke): gefast, wenn scharf und (manuell: gewählt / sonst: im Bereich und nicht abgewählt, oder gewählt)
      const segOn = new Uint8Array(m);
      for (const e of splitEdges(p, 2, L0.closed)) {
        const Q = edgePoints(p, 2, e, zf), st = sel.state(Q);
        const sh = e.map(s => sharp[s] && sharp[(s + 1) % n] ? 1 : 0), au = e.map(s => (sharp[s] && sharp[(s + 1) % n] && filt[s] && filt[(s + 1) % n] ? 1 : 0));
        e.forEach((s, k) => { segOn[s] = sh[k] && (sel.manual ? st.picked : (au[k] && !st.skipped) || st.picked) ? 1 : 0; });
        if (listing && sh.some(v => v)) list.push({ Q, sharp: sh, auto: au, kind: 'flat' });
      }
      // zusammenhängende Kantenstücke
      let all = true; for (let s = 0; s < m; s++) if (!segOn[s]) { all = false; break; }
      if (all && L0.closed) { pieces.push({ p, closed: true, zf }); continue; }
      for (const run of runsOf(m, L0.closed, (s) => !!segOn[s])) {
        const cur = []; for (const s of run) cur.push(p[2 * s], p[2 * s + 1]);
        const e = (run[run.length - 1] + 1) % n; cur.push(p[2 * e], p[2 * e + 1]);
        if (cur.length >= 4 && polyLen(cur, false) >= 0.2) pieces.push({ p: cur, closed: false, zf });
      }
    }
  }
  // Schräge und gekrümmte Kanten (scharfe Kanten des Netzes, nicht an waagerechten Flächen)
  if (op.edgeKind !== 'flat' || needAll) {
    cb.progress?.(0.42, 'Fase: schräge und gekrümmte Kanten suchen');
    const minA = Math.min(89, Math.max(5, +op.minEdgeAngle || 30));
    let chains = CC.chains.get(minA);
    if (!chains) { chains = findSharpEdges(pos, topAt, { minAngle: minA }); CC.chains.set(minA, chains); }
    const fsel = facesSel.length ? new Set(facesSel) : null;
    const reachCache = new Map();
    const reachAt = (zr) => { const key = Math.round(zr * 4); let R0 = reachCache.get(key); if (!R0) { R0 = reachMask(ctx, key / 4); reachCache.set(key, R0); } return R0; };
    for (const ch of chains) {
      const n = ch.P.length / 3, m = ch.closed ? n : n - 1, P = ch.P;
      // Stücke an einer waagerechten Kante (leicht abgesenkte Spitze) fast der Teil für waagerechte Kanten – nie doppelt
      const dup = new Uint8Array(m);
      for (let i = 0; i < m; i++) { const j = (i + 1) % n; dup[i] = nearFlat((P[3 * i] + P[3 * j]) / 2, (P[3 * i + 1] + P[3 * j + 1]) / 2, (P[3 * i + 2] + P[3 * j + 2]) / 2) ? 1 : 0; }
      const segOk = (i) => {
        if (op.edgeKind === 'flat' || dup[i]) return false;
        const j = (i + 1) % n, sg = ch.seg[i];
        const mx = (P[3 * i] + P[3 * j]) / 2, my = (P[3 * i + 1] + P[3 * j + 1]) / 2, mz = (P[3 * i + 2] + P[3 * j + 2]) / 2;
        if (!inR(mz)) return false;
        if (incSh || fsel) { const inS = incSh && cellOn(incSh, mx, my), inF = fsel && (fsel.has(sg.t1) || fsel.has(sg.t2)); if (!inS && !inF) return false; }
        if (excEdge && cellOn(excEdge, mx, my)) return false;
        if (op.outerEdges === false || op.innerEdges === false) {
          const h2 = [sg.n2[0], sg.n2[1]], lh = Math.hypot(h2[0], h2[1]) || 1, d0 = Math.max(0.1, c);
          const out = cellOn(reachAt(mz - 0.5 * c), mx + h2[0] / lh * d0, my + h2[1] / lh * d0);
          if ((out && op.outerEdges === false) || (!out && op.innerEdges === false)) return false;
        }
        return true;
      };
      const on = new Uint8Array(m);
      for (const e of splitEdges(P, 3, ch.closed)) {
        const Q = edgePoints(P, 3, e, 0), st = sel.state(Q);
        const au = e.map(s => (segOk(s) ? 1 : 0));
        e.forEach((s, k) => { on[s] = dup[s] ? 0 : sel.manual ? (st.picked ? 1 : 0) : (au[k] && !st.skipped) || st.picked ? 1 : 0; });
        if (listing && e.some(s => !dup[s])) list.push({ Q, sharp: e.map(s => (dup[s] ? 0 : 1)), auto: au, kind: '3d' });
      }
      for (const run of runsOf(m, ch.closed, (s) => !!on[s])) {
        const whole = ch.closed && run.length === m;
        const ids = whole ? run : run.concat([(run[run.length - 1] + 1) % n]);
        const Pp = []; for (const i of ids) Pp.push(P[3 * i], P[3 * i + 1], P[3 * i + 2]);
        let L = 0; for (let q = 3; q < Pp.length; q += 3) L += Math.hypot(Pp[q] - Pp[q - 3], Pp[q + 1] - Pp[q - 2], Pp[q + 2] - Pp[q - 1]);
        if (L < 0.2) continue;
        pieces3.push({ P: Pp, closed: whole, seg: run.map(i => ch.seg[i]) });
      }
    }
  }
  return { pieces, pieces3, list, manual: sel.manual };
}

// Alle fasbaren Kanten für die Auswahl im Bild: je Kante 3D-Punkte, Mitte und je Abschnitt scharf/automatisch gefast
export function chamferEdgeList(ctx, op, tool) {
  const prof = toolProfile(tool), plan = chamferPlan(tool, prof, op);
  const r = findEdges(ctx, op, chamferArea(ctx, op), { c: plan.c, w: plan.w, hts: heights(ctx, op), info: { lowLen: 0, roundLen: 0 }, listing: true });
  return r.list.map(e => ({ Q: e.Q.map(v => Math.round(v * 1000) / 1000), sharp: e.sharp, auto: e.auto, kind: e.kind, mid: edgeMid(e.Q) }));
}

export function opChamfer(ctx, op, tool, Sin, cb) {
  const g = ctx.grid, h = g.h, prof = toolProfile(tool), R = prof.R, warnings = [], pos = ctx.meshPos;
  const hts = heights(ctx, op);
  const pb = new PathBuilder();
  const CL = cachedCL(ctx, 'k', tool, prof, 0, 0);
  const lift = new LiftMap(g, CL, R); lift.setStock(Sin);
  const mv = new Mover(pb, op, hts, lift, Sin.slice(), g, R, ctx.Hc);
  const info = { edges: 0, cutLen: 0, stops: 0, stopLen: 0, floorLen: 0, stockLen: 0, extraLen: 0, roundLen: 0, lowLen: 0, shortLen: 0, passes: 0, mode: '', scallop: 0, chamferC: 0, chamferW: 0, tipOff: 0, chamferAllow: [] };
  const done = () => {
    mv.retract();
    const S2 = Sin.slice(), sim = new StockSim(g, S2, prof);
    if (pb.n) sim.run(pb.buf.subarray(0, pb.n * STRIDE), [pb.buf[1], pb.buf[2], pb.buf[3]]);
    info.simEvents = sim.events;
    return { moves: pb.result(), warnings, Sout: S2, info };
  };
  if (tool.type === 'drill' || tool.type === 'thread') { warnings.push('Mit Bohrer oder Gewindefräser lässt sich keine Fase fräsen – Fasenfräser, V-Stichel, Kugel- oder Schaftfräser wählen.'); return done(); }

  // Plan im Schnitt (bei passendem Kegel auch mit kleinerem Spitzenabstand, falls der Boden darunter nah ist)
  const plan = chamferPlan(tool, prof, op);
  const plans = [plan];
  if (plan.mode === 'single' && plan.tipOff > 1e-6) for (const f of [0.5, 0]) plans.push(chamferPlan(tool, prof, Object.assign({}, op, { tipOffset: plan.tipOff * f })));
  // tiefer eintauchen (höher am Kegel schneiden): Fräsermitte rückt von der Kante weg – passt neben eine nahe Wand
  if (plan.mode === 'single') {
    const toMax = chamferPlan(tool, prof, Object.assign({}, op, { tipOffset: 1e6 })).tipOff;
    for (const f of [1 / 3, 2 / 3, 1]) { const to = plan.tipOff + (toMax - plan.tipOff) * f; if (to > plan.tipOff + 0.05) plans.push(chamferPlan(tool, prof, Object.assign({}, op, { tipOffset: to }))); }
  }
  info.mode = plan.mode; info.passes = plan.passes.length; info.scallop = plan.scallop; info.chamferC = plan.c; info.chamferW = plan.w; info.tipOff = plan.tipOff;
  for (const nt of plan.notes) {
    if (nt.k === 'tooBig') warnings.push(`Fase ${fmt(nt.c)} mm ist zu groß für diesen Fräser – höchstens ${fmt(nt.cmax)} mm. Gefast wird ${fmt(nt.cmax)} mm.`);
    if (nt.k === 'tip') warnings.push(`Spitzenabstand auf ${fmt(nt.to)} mm verkleinert – der Kegel des Fräsers reicht sonst nicht bis zur Oberkante.`);
    if (nt.k === 'gap') warnings.push(`Mit diesem Fräser lässt sich die Fasenfläche nicht ganz erreichen – es bleiben bis ${fmt(nt.worst)} mm stehen (Fasenfräser mit passendem Winkel nehmen).`);
  }
  const c = plan.c, w = plan.w;
  const gap = Math.max(0, +op.wallGap || 0);
  const tol = Math.max(0.001, +op.tolerance || 0.01);
  const minLen = Math.max(0, +op.minLength || 0);

  // Rohmaterial für die Kantenprüfung: Eine Fase kommt am Schluss – standardmäßig gilt das Teil als fertig bearbeitet
  // (Rohteil = Modell), auch wenn davor keine oder nur eine Schrupp-Operation steht. An-/Abfahren und Eilgänge
  // richten sich weiter nach dem wirklichen Rohteil (sicher).
  let Sk = Sin;
  if (op.assumeMachined !== false && ctx.Hc) { Sk = new Float32Array(Sin.length); for (let k = 0; k < Sk.length; k++) Sk[k] = Math.min(Sin[k], ctx.Hc[k]); }
  // Kanten suchen (Bereich, Höhen, Auswahl im Bild)
  const area = chamferArea(ctx, op);
  const { cellOn } = area;
  const excTool = area.exc ? offsetMask(area.exc, g, R + gap + 0.5 * h) : null;
  const found = findEdges(ctx, op, area, { c, w, hts, info, cb });
  if (found.warn) { warnings.push(found.warn); return done(); }
  const { pieces, pieces3 } = found;

  // Abfragen am Netz
  const CC = ctx.chamferCache;
  const tkey = [tool.type, tool.diameter, tool.cornerRadius, tool.tipDiameter, tool.angle, tool.taper, tool.fluteLength, tool.shankDiameter].join('|');
  let mqFull = CC.full.get(tkey);
  if (!mqFull) { mqFull = new MeshQuery(pos, prof); CC.full.set(tkey, mqFull); if (CC.full.size > 3) CC.full.delete(CC.full.keys().next().value); }
  const profG = gap > 0 ? profOffset(prof, gap) : prof;
  const mqShank = prof.hasShank ? new MeshQuery(pos, flatProf(prof.Rmax + gap)) : null;
  const stockDrop = makeDropCutter(Sk, g, prof, {});
  // Absenken/Abheben im Eilgang nach dem wirklichen Rohteil (Sk ist nur für die Kantenprüfung; vorher Eilgang ins
  // Rohteil, wenn über dem Teil noch Rohteil stand – Prüfung 03.12.2026)
  const realDrop = Sk === Sin ? stockDrop : makeDropCutter(Sin, g, prof, {});
  if (!pieces.length && !pieces3.length) {
    warnings.push(found.manual
      ? 'Keine der gewählten Kanten lässt sich fasen.'
      : info.roundLen + info.lowLen > 0
        ? 'Keine scharfen Kanten zum Fasen gefunden – die Kanten sind schon gerundet/gefast oder die Stufen sind niedriger als die Fase.'
        : 'Keine Kanten zum Fasen gefunden (Höhen, Bereich, Außen-/Innenkanten, Auswahl im Bild prüfen).');
    return done();
  }

  // Prüf-Netze je Kantenhöhe: über der Kante (Wände), unter der Fase (Boden), dazwischen (Kante selbst)
  const levelQ = new Map();
  const qFor = (zf) => {
    let q = levelQ.get(zf);
    if (!q) {
      const hi = clipMesh(pos, zf + 0.002, Infinity), lo = clipMesh(pos, -Infinity, zf - c - 0.01), band = clipMesh(pos, zf - c - 0.01, zf + 0.002);
      q = { hi: hi.length ? new MeshQuery(hi, profG) : null, lo: lo.length ? new MeshQuery(lo, prof) : null, band: band.length ? new MeshQuery(band, prof) : null, bandPos: band, core: new Map(), zf };
      levelQ.set(zf, q);
    }
    return q;
  };
  // Prüfung einer Fräserlage: 0 frei, 1 Wand/Hindernis über der Kante, 2 Boden, 3 andere Kante, 4 Schaft, 5 Rohmaterial, 6 Bereich
  // Rohteil-Raster: Zellen gelten als Säulen über ihrer ganzen Fläche – um so viel scheint der Fräser tiefer zu greifen
  const pAt = (r) => prof.p(Math.min(R, Math.max(0, r)));
  const marginOf = (u) => Math.max(0.02, pAt(Math.max(0, u) + 1.06 * h) - pAt(u)) + 0.02;
  const coreFor = (Q, u) => {
    if (!Q.band || !(u > 0.03)) return null;
    const key = Math.round(u * 1000);
    let q = Q.core.get(key);
    if (!q) { const rc = u - 0.02; q = new MeshQuery(Q.bandPos, profClamp(prof, rc)); Q.core.set(key, q); }
    return q;
  };
  const check = (Q, x, y, zt, pen, mg, rec, core = null, u = 0) => {
    if (excTool && cellOn(excTool, x, y)) return 6;
    if (Q.hi && Q.hi.drop(x, y, zt + 0.003) > zt + 0.003) return 1;
    if (Q.lo && Q.lo.drop(x, y, zt + 0.003) > zt + 0.003) return 2;
    if (Q.band && Q.band.drop(x, y, zt + pen + 0.01) > zt + pen + 0.01) return 3;
    // innerhalb des Kantenabstands u (zur Fräsermitte hin) liegt an der richtigen Kante kein Material – sonst steht der
    // Fräser über der Fläche statt an der Kante (gleich tiefer Eingriff, darum eigene Prüfung)
    if (core && core.drop(x, y, zt + 0.003) > zt + 0.003) return 3;
    if (mqShank && mqShank.drop(x, y, zt + prof.flute - 0.003) > zt + prof.flute - 0.003) return 4;
    if (u > h) { const i = Math.floor((x - g.x0) / h), j = Math.floor((y - g.y0) / h); if (i >= 0 && j >= 0 && i < g.nx && j < g.ny && Sk[j * g.nx + i] > zt + 0.5 * (Q.zf - zt) + 0.02) return 5; }
    const e = stockDrop(x, y, Infinity) - (zt + pen);
    if (e > Math.max(0.5, c) + mg) return 5;
    if (rec && e > 0.05 + mg) rec.extra = true;
    return 0;
  };

  // Spitzenabstand: EINER für alle Kanten der Operation (Wunsch 13.11.2026, Pleuel: „verschiedene Fasen, obwohl nur eine
  // Größe ausgewählt ist“). Am Modell gibt jeder Spitzenabstand dieselbe Fase – am echten Fräser nicht: Weicht Winkel,
  // Spitze oder Kegellänge etwas ab, wird die Fase bei tieferer Spitze anders. Darum alle Kanten gleich tief fahren.
  // Gewählt wird der Abstand, mit dem die größte Kantenlänge GANZ frei gefast wird (bei Gleichstand der eingestellte bzw.
  // der ihm nächste) – ein paar Zehntel mehr Fase vor einer Wand sind keinen anderen Abstand wert. Nur wenn eine Kante
  // damit gesperrt wäre und ein anderer Abstand sie ganz frei fasen kann, weicht diese eine ab (Hinweis).
  const evalPlan = (pc, pl) => {
    const Q = qFor(pc.zf), pass = pl.passes[pl.passes.length - 1];
    const o = offsetPolyline(pc.p, pc.closed, pass.u, tol), np = o.pts.length / 2, mm = pc.closed ? np : np - 1;
    const zt = pc.zf + pass.dz, mg = marginOf(pass.u), core = coreFor(Q, pass.u);
    let bad = 0;
    for (let i = 0; i < mm || (!pc.closed && i === mm); i++) {
      const j = Math.min(np - 1, pc.closed ? (i + 1) % np : i + 1), ax = o.pts[2 * i], ay = o.pts[2 * i + 1], bx = o.pts[2 * j], by = o.pts[2 * j + 1];
      const k = i === mm ? 1 : Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.25));
      for (let s = 0; s < k; s++) { const cd = check(Q, ax + (bx - ax) * s / k, ay + (by - ay) * s / k, zt, pass.pen, mg, null, core, pass.u); if (cd >= 1 && cd <= 4) bad++; }
    }
    return bad;
  };
  const planOf = new Array(pieces.length).fill(plans[0]);
  let commonPlan = plans[0];
  const odd = [];   // Kanten mit eigenem Spitzenabstand
  if (plans.length > 1 && pieces.length) {
    const bads = pieces.map(pc => [evalPlan(pc, plans[0])]);
    if (bads.some(b => b[0] > 0)) {
      for (let pi = 0; pi < pieces.length; pi++) for (let q = 1; q < plans.length; q++) bads[pi][q] = evalPlan(pieces[pi], plans[q]);
      const lens = pieces.map(pc => polyLen(pc.p, pc.closed));
      let gi = 0, best = -1, bestD = Infinity;
      for (let q = 0; q < plans.length; q++) {
        let free = 0; for (let pi = 0; pi < pieces.length; pi++) if (bads[pi][q] === 0) free += lens[pi];
        const dq = Math.abs(plans[q].tipOff - plan.tipOff);
        if (free > best + 1e-6 || (Math.abs(free - best) <= 1e-6 && dq < bestD - 1e-9)) { best = free; bestD = dq; gi = q; }
      }
      commonPlan = plans[gi];
      for (let pi = 0; pi < pieces.length; pi++) {
        planOf[pi] = commonPlan;
        const b = bads[pi]; if (!(b[gi] > 0)) continue;
        let bq = gi; for (let q = 0; q < plans.length; q++) if (b[q] < b[bq]) bq = q;
        if (bq !== gi && b[bq] === 0) { planOf[pi] = plans[bq]; odd.push({ z: pieces[pi].zf, to: plans[bq].tipOff }); }
      }
    }
  }
  info.tipOff = commonPlan.tipOff; info.tipOdd = odd.length;
  if (plan.mode === 'single' && Math.abs(commonPlan.tipOff - plan.tipOff) > 1e-6)
    warnings.push(`Spitzenabstand an allen Kanten ${fmt(commonPlan.tipOff)} mm statt ${fmt(plan.tipOff)} mm – ${commonPlan.tipOff > plan.tipOff ? 'sonst stößt der Fräser an eine Wand neben der Kante' : 'sonst stößt die Spitze auf den Boden unter der Kante'}. Alle Kanten werden gleich gefahren, damit die Fasen gleich groß werden.`);
  if (odd.length) {
    const zs = [...new Set(odd.map(o => fmt(o.z)))].join(', ');
    warnings.push(`${odd.length} Kante(n) (Höhe ${zs}) brauchen einen anderen Spitzenabstand (${[...new Set(odd.map(o => fmt(o.to)))].join(', ')} mm statt ${fmt(commonPlan.tipOff)} mm), sonst stößt der Fräser an. Am Modell ist die Fase gleich groß – weicht der echte Fräser in Winkel oder Spitze ab, kann sie dort etwas anders ausfallen.`);
  }

  // Bahnen je Kantenstück
  const groups = [];
  const allowRuns = [];
  for (let pi = 0; pi < pieces.length; pi++) {
    const pc = pieces[pi];
    cb.progress?.(0.4 + 0.5 * pi / pieces.length, `Fase: Kante ${pi + 1}/${pieces.length}`);
    const Q = qFor(pc.zf);
    const nP = pc.p.length / 2;
    const edgeAt = (f) => { const i = Math.floor(f), t = f - i, j = Math.min(nP - 1, i + 1); return [pc.p[2 * i] + (pc.p[2 * j] - pc.p[2 * i]) * t, pc.p[2 * i + 1] + (pc.p[2 * j + 1] - pc.p[2 * i + 1]) * t]; };
    const lastDepth = use => use.passes[use.passes.length - 1].depth;
    const pathFor = (pass) => {
      const o = offsetPolyline(pc.p, pc.closed, pass.u, tol);
      // auf höchstens 0,25 mm unterteilen (jede Lage wird geprüft)
      const pts = [], src = [], np = o.pts.length / 2, mm = pc.closed ? np : np - 1;
      for (let i = 0; i < mm; i++) {
        const j = (i + 1) % np, ax = o.pts[2 * i], ay = o.pts[2 * i + 1], bx = o.pts[2 * j], by = o.pts[2 * j + 1];
        const k = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.25));
        for (let s = 0; s < k; s++) { pts.push(ax + (bx - ax) * s / k, ay + (by - ay) * s / k); const sa = o.src[i], sb = o.src[j]; src.push(sb === sa + 1 ? sa + s / k : sa); }
      }
      if (!pc.closed) { pts.push(o.pts[2 * (np - 1)], o.pts[2 * (np - 1) + 1]); src.push(o.src[np - 1]); }
      return { pts, src };
    };
    const evalPass = (pass) => {
      const P = pathFor(pass), n = P.pts.length / 2, code = new Uint8Array(n), mg = marginOf(pass.u), rec = { extra: false };
      const zt = pc.zf + pass.dz;
      const core = coreFor(Q, pass.u);
      for (let i = 0; i < n; i++) code[i] = check(Q, P.pts[2 * i], P.pts[2 * i + 1], zt, pass.pen, mg, rec, core, pass.u);
      return { P, code, zt, rec };
    };
    // Spitzenabstand: für alle Kanten gemeinsam gewählt (siehe oben)
    const use = planOf[pi];
    const items = [];
    for (let k = 0; k < use.passes.length; k++) {
      const pass = use.passes[k], ev = evalPass(pass), { P, code, zt } = ev, n = code.length;
      const final = k === use.passes.length - 1;
      // Statistik an der letzten Bahn: wo und warum gestoppt
      if (final) {
        let prev = 0;
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n, seg = (pc.closed || i < n - 1) ? Math.hypot(P.pts[2 * j] - P.pts[2 * i], P.pts[2 * j + 1] - P.pts[2 * i + 1]) : 0;
          const cd = code[i];
          if (cd === 1 || cd === 3 || cd === 4) { info.stopLen += seg; if (prev !== 1) info.stops++; prev = 1; }
          else { if (cd === 2) info.floorLen += seg; if (cd === 5) info.stockLen += seg; prev = 0; }
        }
        if (ev.rec.extra) info.extraLen += polyLen(pc.p, pc.closed);
      }
      // gültige Stücke
      const ok = (i) => code[i] === 0;
      let allOk = true; for (let i = 0; i < n; i++) if (!ok(i)) { allOk = false; break; }
      const runs = allOk && pc.closed ? [{ idx: Array.from({ length: n }, (_, i) => i), closed: true }]
        : runsOf(n, pc.closed, ok).filter(r => r.length >= 2).map(idx => ({ idx, closed: false }));
      for (const run of runs) {
        const flat = []; for (const i of run.idx) flat.push(P.pts[2 * i], P.pts[2 * i + 1]);
        const Ltot = polyLen(flat, run.closed);
        if (Ltot < Math.max(minLen, 0.05)) { if (final) info.shortLen += Ltot; continue; }
        if (pass.depth === lastDepth(use)) {
          // gefastes Kantenstück für „Ergebnis prüfen“ (Kantenpunkte zu den gültigen Bahnpunkten)
          const ep = []; for (const i of run.idx) { const e = edgeAt(P.src[i]); ep.push(e[0], e[1]); }
          if (run.closed) ep.push(ep[0], ep[1]);
          const r3 = (v) => Math.round(v * 1000) / 1000;
          const tp = []; for (const i of run.idx) tp.push(P.pts[2 * i], P.pts[2 * i + 1]);
          if (run.closed) tp.push(tp[0], tp[1]);
          allowRuns.push({ z: pc.zf, c: use.c, w: use.w, p: Array.from(simplify(Float64Array.from(ep), 2, 0.005)).map(r3),
            t: Array.from(simplify(Float64Array.from(tp), 2, 0.003)).map(r3), zt: r3(zt) });
        }
        let sp = run.closed ? flat : Array.from(simplify(Float64Array.from(flat), 2, tol));
        if (run.closed && flat.length > 8) { const s2 = Array.from(simplify(Float64Array.from(flat.concat([flat[0], flat[1]])), 2, tol)); s2.length -= 2; if (s2.length >= 6) sp = s2; }
        items.push({ p: sp, closed: run.closed, zt, pz: null, chk: (x, y) => check(Q, x, y, zt, pass.pen, marginOf(pass.u), null, coreFor(Q, pass.u), pass.u), k, c: use.c, w: use.w, zf: pc.zf });
      }
    }
    if (items.length) { groups.push({ items, Q, zf: pc.zf }); info.edges++; }
  }
  // --- Schräge und gekrümmte Kanten: Plan je Netzkante im Schnitt, Bahn mit Z entlang der Kante, Prüfung in der Kantenzone
  if (pieces3.length) {
    cb.progress?.(0.75, 'Fase: schräge und gekrümmte Kanten rechnen');
    const nd3 = Math.max(1, Math.min(20, Math.round(+op.depthPasses || 1)));
    const c3 = Math.max(0.01, +op.chamferDepth || 0.5), sc3 = Math.max(0.002, +op.scallop || 0.02), tip3 = Math.max(0, +op.tipOffset || 0);
    const cone = coneOf(tool), secCache = new Map(), passCache = new Map();
    const qk = (v) => Math.round(v * 500);
    const secFor = (sg, t3, ck) => {
      const l = Math.hypot(t3[0], t3[1], t3[2]) || 1, key = [...sg.n1, ...sg.n2, t3[0] / l, t3[1] / l, t3[2] / l].map(qk).join(',') + '|' + ck.toFixed(4);
      let S = secCache.get(key); if (!S) { S = { key, sec: sectionOf(sg.n1, sg.n2, t3, ck, op, cone) }; secCache.set(key, S); }
      return S;
    };
    const passesFor = (S, K, multi) => { const key = S.key + '|' + K + '|' + multi; if (!passCache.has(key)) passCache.set(key, S.sec ? sectionPasses(S.sec, prof, cone, tip3, K, multi) : null); return passCache.get(key); };
    // je Stück und Tiefe: Bahnfolge je Netzkante
    let wMax = c3;
    for (const pc of pieces3) {
      const n = pc.P.length / 3, m = pc.closed ? n : n - 1;
      pc.plans = [];
      for (let k = 1; k <= nd3; k++) {
        const ck = c3 * k / nd3, segs = [];
        for (let i = 0; i < m; i++) { const j = (i + 1) % n, t3 = [pc.P[3 * j] - pc.P[3 * i], pc.P[3 * j + 1] - pc.P[3 * i + 1], pc.P[3 * j + 2] - pc.P[3 * i + 2]]; segs.push(secFor(pc.seg[i], t3, ck)); }
        // passender Kegel überall: eine Bahn; sonst gleich viele Bahnen auf allen Kanten (Rautiefe an Stichproben)
        const single = segs.every(S => !S.sec || passesFor(S, 1, false)?.[0]?.single);
        let K = 1;
        if (!single) {
          const step = Math.max(1, Math.floor(segs.length / 8));
          for (let i = 0; i < segs.length; i += step) {
            const S = segs[i]; if (!S.sec) continue;
            let kk = Math.max(1, K);
            while (kk < 30) { const ps = passesFor(S, kk, true); if (ps && sectionScallop(S.sec, prof, ps) <= sc3) break; kk++; }
            K = Math.max(K, kk);
          }
          info.scallop = Math.max(info.scallop, sc3);
        }
        const per = segs.map(S => (S.sec ? passesFor(S, K, !single) : null));
        for (const S of segs) if (S.sec) wMax = Math.max(wMax, S.sec.w);
        pc.plans.push({ ck, K, single, segs, per });
      }
    }
    info.passes = Math.max(info.passes, ...pieces3.map(pc => pc.plans[pc.plans.length - 1].K));
    // Kantenzone und Prüf-Netze
    cb.progress?.(0.8, 'Fase: Kantenzone für die Prüfung aufbauen');
    const rho = Math.min(4 * c3, wMax) * 1.25 + gap + 0.1;
    const zones = splitZones(pos, pieces3.map(pc => ({ P: pc.P, closed: pc.closed })), rho);
    const Z = { far: zones.far.length ? new MeshQuery(zones.far, profG) : null, near: zones.near.length ? new MeshQuery(zones.near, prof) : null, core: new Map() };
    const core3 = (u) => {
      const uq = Math.floor((u - 0.02) / 0.05) * 0.05;
      if (!Z.near || !(uq >= 0.05)) return null;
      let q = Z.core.get(uq); if (!q) { q = new MeshQuery(zones.near, profClamp(prof, uq)); Z.core.set(uq, q); }
      return q;
    };
    const check3 = (x, y, zt, pen, u, zE, rec) => {
      if (excTool && cellOn(excTool, x, y)) return 6;
      if (Z.far && Z.far.drop(x, y, zt + 0.003) > zt + 0.003) return 1;
      if (Z.near && Z.near.drop(x, y, zt + pen + 0.01) > zt + pen + 0.01) return 3;
      const cq = core3(u); if (cq && cq.drop(x, y, zt + 0.003) > zt + 0.003) return 3;
      if (mqShank && mqShank.drop(x, y, zt + prof.flute - 0.003) > zt + prof.flute - 0.003) return 4;
      if (u > h) { const i = Math.floor((x - g.x0) / h), j = Math.floor((y - g.y0) / h); if (i >= 0 && j >= 0 && i < g.nx && j < g.ny && Sk[j * g.nx + i] > zt + 0.5 * (zE - zt) + 0.02) return 5; }
      const mg = marginOf(u), e = stockDrop(x, y, Infinity) - (zt + pen);
      if (e > Math.max(0.5, c3) + mg) return 5;
      if (rec && e > 0.05 + mg) rec.extra = true;
      return 0;
    };
    // Steigt die Kante entlang ihrer Richtung (tan φ), reicht der runde Fräser bergauf neben dem Schnitt etwas tiefer in die
    // Kante als im Schnitt gerechnet: max über t von t·tan φ − (p(√(u² + t²)) − p(u)). Die Fase wird dort minimal größer.
    const slopeCache = new Map();
    const penSlope = (u, tp) => {
      if (tp < 1e-4) return 0;
      const key = Math.round(Math.abs(u) * 200) + ':' + Math.round(tp * 200);
      let v = slopeCache.get(key);
      if (v === undefined) { v = 0; const ua = Math.abs(u), p0 = prof.p(Math.min(R, ua)); for (let k = 1; k <= 200; k++) { const t = R * k / 200, r = Math.hypot(ua, t); if (r > R) break; v = Math.max(v, t * tp - (prof.p(r) - p0)); } slopeCache.set(key, v); }
      return v;
    };
    // Bahnpunkte einer Bahn: je Ecke versetzt (Bogen außen, Schnittpunkt innen), Z folgt der Kante; Werte je Punkt
    const pathOf = (pc, pl, kp) => {
      const n = pc.P.length / 3, m = pc.closed ? n : n - 1, P = pc.P, out = [];
      const sv = (i) => {
        const S = pl.segs[i], q = pl.per[i]?.[kp]; if (!(S?.sec && q)) return null;
        const j = (i + 1) % n, dxy = Math.hypot(P[3 * j] - P[3 * i], P[3 * j + 1] - P[3 * i + 1]);
        return { nh: S.sec.nh, u: q.u, dz: q.dz, pen: q.pen + penSlope(q.u, dxy > 1e-9 ? Math.abs(P[3 * j + 2] - P[3 * i + 2]) / dxy : 0) };
      };
      const dir2 = (i) => { const j = (i + 1) % n, dx = P[3 * j] - P[3 * i], dy = P[3 * j + 1] - P[3 * i + 1], l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; };
      const add = (x, y, z, pen, u, zE, ok, nx = 0, ny = 0) => out.push({ x, y, z, pen, u, zE, ok, nx, ny });
      for (let j = 0; j < n; j++) {
        const E = [P[3 * j], P[3 * j + 1], P[3 * j + 2]];
        const ia = pc.closed ? (j - 1 + m) % m : j - 1, ib = pc.closed ? j % m : j;
        const a = ia >= 0 && ia < m ? sv(ia) : null, b = ib >= 0 && ib < m ? sv(ib) : null;
        if (!a && !b) { add(E[0], E[1], E[2], 0, 0, E[2], false); continue; }
        if (!a || !b) { const q = a || b; add(E[0] + q.nh[0] * q.u, E[1] + q.nh[1] * q.u, E[2] + q.dz, q.pen, q.u, E[2], true, q.nh[0], q.nh[1]); continue; }
        const turn = Math.atan2(a.nh[0] * b.nh[1] - a.nh[1] * b.nh[0], a.nh[0] * b.nh[0] + a.nh[1] * b.nh[1]);
        const uu = (a.u + b.u) / 2, dz = (a.dz + b.dz) / 2, pen = Math.max(a.pen, b.pen);
        if (Math.abs(turn) < 8 * D2R) { const nx = a.nh[0] + b.nh[0], ny = a.nh[1] + b.nh[1], l = Math.hypot(nx, ny) || 1; add(E[0] + nx / l * uu, E[1] + ny / l * uu, E[2] + dz, pen, uu, E[2], true, nx / l, ny / l); continue; }
        const dA = dir2(ia), convex = (b.nh[0] * dA[0] + b.nh[1] * dA[1]) * Math.sign(uu || 1) > 0;
        if (convex) {
          const a0 = Math.atan2(a.nh[1] * Math.sign(a.u || 1), a.nh[0] * Math.sign(a.u || 1));
          let sw = Math.atan2(b.nh[1] * Math.sign(b.u || 1), b.nh[0] * Math.sign(b.u || 1)) - a0;
          while (sw > Math.PI) sw -= 2 * Math.PI; while (sw < -Math.PI) sw += 2 * Math.PI;
          const ns = Math.max(2, Math.ceil(Math.abs(sw) / (8 * D2R)));
          for (let s = 0; s <= ns; s++) { const f = s / ns, r = Math.abs(a.u + (b.u - a.u) * f), an = a0 + sw * f; add(E[0] + r * Math.cos(an), E[1] + r * Math.sin(an), E[2] + a.dz + (b.dz - a.dz) * f, pen, a.u + (b.u - a.u) * f, E[2], true, a.nh[0] + (b.nh[0] - a.nh[0]) * f, a.nh[1] + (b.nh[1] - a.nh[1]) * f); }
        } else {
          const dd = 1 + a.nh[0] * b.nh[0] + a.nh[1] * b.nh[1];
          if (dd > 0.05) add(E[0] + (a.nh[0] + b.nh[0]) * uu / dd, E[1] + (a.nh[1] + b.nh[1]) * uu / dd, E[2] + dz, pen, uu, E[2], true, a.nh[0] + b.nh[0], a.nh[1] + b.nh[1]);
          else { add(E[0] + a.nh[0] * a.u, E[1] + a.nh[1] * a.u, E[2] + a.dz, a.pen, a.u, E[2], true, a.nh[0], a.nh[1]); add(E[0] + b.nh[0] * b.u, E[1] + b.nh[1] * b.u, E[2] + b.dz, b.pen, b.u, E[2], true, b.nh[0], b.nh[1]); }
        }
      }
      // auf höchstens 0,25 mm unterteilen (jede Lage wird geprüft)
      const res = [], M = pc.closed ? out.length : out.length - 1;
      for (let i = 0; i < M; i++) {
        const A0 = out[i], B0 = out[(i + 1) % out.length], L = Math.hypot(B0.x - A0.x, B0.y - A0.y, B0.z - A0.z), ns = Math.max(1, Math.ceil(L / 0.25));
        for (let s = 0; s < ns; s++) { const f = s / ns; res.push({ x: A0.x + (B0.x - A0.x) * f, y: A0.y + (B0.y - A0.y) * f, z: A0.z + (B0.z - A0.z) * f, pen: Math.max(A0.pen, B0.pen), u: A0.u + (B0.u - A0.u) * f, zE: A0.zE + (B0.zE - A0.zE) * f, ok: A0.ok && B0.ok, nx: A0.nx, ny: A0.ny }); }
      }
      if (!pc.closed && out.length) res.push(out[out.length - 1]);
      return res;
    };
    for (let pi = 0; pi < pieces3.length; pi++) {
      const pc = pieces3[pi];
      cb.progress?.(0.82 + 0.08 * pi / pieces3.length, `Fase: schräge Kante ${pi + 1}/${pieces3.length}`);
      const items = [];
      for (let di = 0; di < pc.plans.length; di++) {
        const pl = pc.plans[di], final = di === pc.plans.length - 1;
        for (let kp = 0; kp < pl.K; kp++) {
          const pts = pathOf(pc, pl, kp), n = pts.length, code = new Uint8Array(n), rec = { extra: false };
          for (let i = 0; i < n; i++) { const q = pts[i]; code[i] = q.ok ? check3(q.x, q.y, q.z, q.pen, q.u, q.zE, rec) : 7; }
          if (final && kp === pl.K - 1) {
            let prev = 0;
            for (let i = 0; i < n; i++) {
              const j = (i + 1) % n, seg = (pc.closed || i < n - 1) ? Math.hypot(pts[j].x - pts[i].x, pts[j].y - pts[i].y) : 0, cd = code[i];
              if (cd === 1 || cd === 3 || cd === 4) { info.stopLen += seg; if (prev !== 1) info.stops++; prev = 1; }
              else { if (cd === 5) info.stockLen += seg; if (cd === 7) info.angleLen = (info.angleLen || 0) + seg; prev = 0; }
            }
            if (rec.extra) info.extraLen += polyLen(pts.flatMap(q => [q.x, q.y]), pc.closed);
          }
          const ok = (i) => code[i] === 0;
          let allOk = true; for (let i = 0; i < n; i++) if (!ok(i)) { allOk = false; break; }
          const runs = allOk && pc.closed ? [{ idx: Array.from({ length: n }, (_, i) => i), closed: true }]
            : runsOf(n, pc.closed, ok).filter(r => r.length >= 2).map(idx => ({ idx, closed: false }));
          for (const run of runs) {
            const flat3 = []; for (const i of run.idx) flat3.push(pts[i].x, pts[i].y, pts[i].z);
            let Lr = 0; for (let q = 3; q < flat3.length; q += 3) Lr += Math.hypot(flat3[q] - flat3[q - 3], flat3[q + 1] - flat3[q - 2]);
            if (Lr < Math.max(minLen, 0.05)) { if (final) info.shortLen += Lr; continue; }
            const r3 = (v) => Math.round(v * 1000) / 1000;
            if (final) { const t3 = run.closed ? flat3.concat(flat3.slice(0, 3)) : flat3; allowRuns.push({ t3: Array.from(simplify(Float64Array.from(t3), 3, 0.003)).map(r3) }); }
            let sp = Array.from(simplify(Float64Array.from(run.closed ? flat3.concat(flat3.slice(0, 3)) : flat3), 3, tol));
            if (run.closed) sp.length -= 3;
            if (sp.length < 6) continue;
            const xy = [], pz = []; for (let q = 0; q < sp.length; q += 3) { xy.push(sp[q], sp[q + 1]); pz.push(sp[q + 2]); }
            const p0 = pts[run.idx[0]], p1 = pts[run.idx[run.idx.length - 1]], pn = pts[run.idx[1]];
            // Luft rechts der Bahnrichtung? (Richtung zur Luft aus dem Schnitt: rechte Normale · Luftrichtung > 0)
            const airRight = (pn.y - p0.y) * p0.nx - (pn.x - p0.x) * p0.ny > 0;
            items.push({ p: xy, pz, closed: run.closed, zt: pz[0], k: kp, three: true, airRight,
              chkS: (x, y, z) => check3(x, y, z, p0.pen, p0.u, p0.zE, null), chkE: (x, y, z) => check3(x, y, z, p1.pen, p1.u, p1.zE, null) });
          }
        }
      }
      if (items.length) { groups.push({ items }); info.edges++; info.edges3 = (info.edges3 || 0) + 1; }
    }
    if (info.mode === '' || pieces.length === 0) info.mode = pieces3.every(pc => pc.plans.every(pl => pl.single)) ? 'single' : 'multi';
  }
  info.chamferAllow = allowRuns;

  // Ausgeben: Kantenstück für Kantenstück (nächstgelegenes zuerst), je Stück die Bahnen von oben nach unten
  const climb = op.climb !== false;
  const feed = +op.feed || 300;
  const rl = Math.max(0, +op.leadRadius || 0);
  const overlap = Math.max(0, +op.overlap || 0);
  const enterZ = (x, y, zt) => Math.max(zt, mqFull.drop(x, y), realDrop(x, y, Infinity)) + hts.clr;
  const order = [];
  { const rest = groups.slice(); let px = NaN, py = NaN;
    while (rest.length) {
      let bi = 0, bd = Infinity;
      if (!Number.isNaN(px)) for (let i = 0; i < rest.length; i++) { const it = rest[i].items[0]; const d = Math.hypot(it.p[0] - px, it.p[1] - py); if (d < bd) { bd = d; bi = i; } }
      const gr = rest.splice(bi, 1)[0]; order.push(gr);
      const last = gr.items[gr.items.length - 1]; px = last.p[last.p.length - 2]; py = last.p[last.p.length - 1];
    }
  }
  const arcPts = (P, t, airSign, sgnIn) => {
    // Viertelkreis (Radius rl) auf der Luftseite, tangential an P in Richtung t; sgnIn: +1 Anfahren (endet in P), −1 Abfahren
    const nA = airSign > 0 ? [t[1], -t[0]] : [-t[1], t[0]];
    const C = [P[0] + nA[0] * rl, P[1] + nA[1] * rl], aP = Math.atan2(P[1] - C[1], P[0] - C[0]);
    const ccw = (-Math.sin(aP) * t[0] + Math.cos(aP) * t[1]) > 0 ? 1 : -1;
    const out = [];
    for (let k = 0; k <= 8; k++) { const a = sgnIn > 0 ? aP - ccw * Math.PI / 2 * (1 - k / 8) : aP + ccw * Math.PI / 2 * k / 8; out.push(C[0] + rl * Math.cos(a), C[1] + rl * Math.sin(a)); }
    return out;
  };
  // An-/Abfahrbogen frei? (gleiche Prüfung wie die Bahn an ihrem Anfang bzw. Ende)
  const arcOk = (pts, fn, z) => { for (let i = 0; i < pts.length; i += 2) if (fn(pts[i], pts[i + 1], z)) return false; return true; };
  let gi = 0;
  for (const gr of order) {
    cb.progress?.(0.9 + 0.1 * gi++ / order.length, 'Fase: Bahnen ausgeben');
    const mark = pb.n;
    for (const it of gr.items) {
      // Punkte mit Höhe (waagerechte Kanten: überall zt)
      let q = []; for (let i = 0; i < it.p.length / 2; i++) q.push([it.p[2 * i], it.p[2 * i + 1], it.pz ? it.pz[i] : it.zt]);
      // Gleichlauf: Material rechts der Fahrtrichtung. Waagerechte Kanten sind mit Material links aufgebaut; 3D-Kanten
      // haben eine beliebige Richtung -> Seite der Luft aus der Lage der Bahn zur Kante bestimmen (Prüfung am Anfang)
      const airRight = it.three ? it.airRight : true;
      if (climb === airRight) q.reverse();
      const airSign = climb ? -1 : 1;    // nach dem Umdrehen: +1 = Luft rechts der Fahrtrichtung
      let chkS = it.chk || it.chkS, chkE = it.chk || it.chkE;
      if (it.three && climb === airRight) { const t = chkS; chkS = chkE; chkE = t; }
      q = dropBacksteps(q);
      if (it.closed && pb.hasPos) {
        let bi = 0, bd = Infinity;
        for (let i = 0; i < q.length; i++) { const d = Math.hypot(q[i][0] - pb.x, q[i][1] - pb.y); if (d < bd) { bd = d; bi = i; } }
        q = q.slice(bi).concat(q.slice(0, bi));
      }
      if (it.closed) {
        // Überlappung: über den Anfang hinaus
        // genau „Überlappung“ mm: der letzte Punkt liegt auf der Strecke (gerade Seiten sind auf zwei Punkte vereinfacht – vorher
        // kam so die ganze Seite noch einmal dazu, Prüfung 03.12.2026: Platte 100 × 60 +24 % Luft). Die Strecke ist schon geprüft.
        let s = 0; const ext = [q[0]];
        for (let k = 1; k < q.length && s < overlap; k++) {
          const d = Math.hypot(q[k][0] - q[k - 1][0], q[k][1] - q[k - 1][1]);
          if (s + d > overlap + 1e-9) { const t = (overlap - s) / d; ext.push(q[k - 1].map((v, i) => v + (q[k][i] - v) * t)); break; }
          s += d; ext.push(q[k]);
        }
        q = q.concat(ext);
      }
      const n = q.length;
      const dir = (i, j) => { const dx = q[j][0] - q[i][0], dy = q[j][1] - q[i][1], L = Math.hypot(dx, dy) || 1; return [dx / L, dy / L]; };
      let lin = null, lout = null;
      if (op.entry !== 'plunge' && rl > 0 && n >= 2) {
        const a = arcPts([q[0][0], q[0][1]], dir(0, 1), airSign, 1); if (arcOk(a, chkS, q[0][2])) lin = a;
        const b = arcPts([q[n - 1][0], q[n - 1][1]], dir(n - 2, n - 1), airSign, -1); if (arcOk(b, chkE, q[n - 1][2])) lout = b;
      }
      // An-/Abfahrbögen sind wie die Bahn geprüft: für „Ergebnis prüfen“ mitgeben
      const r3 = (v) => Math.round(v * 1000) / 1000;
      if (lin) allowRuns.push(it.three ? { t3: lin.flatMap((v, i) => (i % 2 ? [v, q[0][2]] : [v])).map(r3) } : { z: it.zf, c: it.c, w: it.w, p: [], t: lin.map(r3), zt: r3(it.zt) });
      if (lout) allowRuns.push(it.three ? { t3: lout.flatMap((v, i) => (i % 2 ? [v, q[n - 1][2]] : [v])).map(r3) } : { z: it.zf, c: it.c, w: it.w, p: [], t: lout.map(r3), zt: r3(it.zt) });
      const z0 = q[0][2], sx = lin ? lin[0] : q[0][0], sy = lin ? lin[1] : q[0][1];
      mv.transit(sx, sy, enterZ(sx, sy, z0), z0);
      if (lin) for (let k = 2; k < lin.length; k += 2) pb.push(MOVE.LEAD, lin[k], lin[k + 1], z0, feed);
      pb.push(MOVE.CUT, q[0][0], q[0][1], q[0][2], feed);
      for (let k = 1; k < n; k++) { pb.push(MOVE.CUT, q[k][0], q[k][1], q[k][2], feed); info.cutLen += Math.hypot(q[k][0] - q[k - 1][0], q[k][1] - q[k - 1][1]); }
      const z1 = q[n - 1][2];
      if (lout) for (let k = 2; k < lout.length; k += 2) pb.push(MOVE.LEAD, lout[k], lout[k + 1], z1, feed);
      // senkrecht hoch ist immer frei (über der geprüften Lage steht kein Material)
      pb.rapid(pb.x, pb.y, Math.min(hts.safeZ, Math.max(pb.z, enterZ(pb.x, pb.y, z1))));
    }
    if (pb.n > mark) cb.chunk?.(pb.buf.slice(mark * STRIDE, pb.n * STRIDE));
  }
  if (!pb.n) warnings.push('Keine Fase möglich: An allen gefundenen Kanten stößt der Fräser an (Wand, Boden oder Rohmaterial).');
  if (info.stops) warnings.push(`Fase endet an ${info.stops} Stelle(n) vor einer Wand oder einem Hindernis (der Fräser würde anstoßen) – dort ${fmt(info.stopLen)} mm Kante nicht gefast.`);
  if (info.floorLen > 0.5) warnings.push(`Auf ${fmt(info.floorLen)} mm ist der Boden zu nah unter der Kante – dort wird nicht gefast (kleinere Fase oder kleineren Spitzenabstand wählen).`);
  if ((info.angleLen || 0) > 0.5) warnings.push(`Auf ${fmt(info.angleLen)} mm schräger Kanten passt die Fase nicht zur Form der Kante (Winkel) – dort keine Fase.`);
  if (info.stockLen > 0.5) warnings.push(`Auf ${fmt(info.stockLen)} mm steht an der Kante noch viel Rohmaterial – dort wird nicht gefast. Zuerst schruppen/schlichten (Operation davor) oder „Teil gilt als fertig bearbeitet“ einschalten.`);
  if (info.extraLen > 0.5) warnings.push('An manchen Kanten steht noch Aufmaß – die Fase wird dort etwas größer. Besser vorher schlichten.');
  void NEG;
  return done();
}
