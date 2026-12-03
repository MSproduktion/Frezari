// Gravieren (2D-Linien aus DXF/SVG oder Text) und Laser.
//   Gravieren „Auf der Linie“: Fräsermitte fährt die Linien ab, in Schichten bis zur Tiefe.
//   V-Carve: geschlossene Formen mit dem V-Stichel; die Tiefe folgt der Breite (bewährt: Vectric, Fusion „Engrave“).
//            Bahn auf der Mittellinie der Form, Tiefe = (Abstand zum Rand − Spitzenradius) / tan(halber Winkel).
//            Mit Tiefengrenze: zusätzlich Ringe auf der Grenztiefe, innen ausgeräumt.
//   Ausräumen: Form auf Tiefe ausfräsen (Ringe von außen nach innen, Schaftfräser).
//   Laser: Linien abfahren bzw. Flächen mit Schraffur füllen; kein Abtrag in der Simulation.
// op.paths: Linienzüge in Maschinenlage (Welt), { pts: [x, y, …], closed }. Z bezieht sich auf die Oberfläche unter dem
// Punkt (Modell, sonst Rohteil-Oberseite) – auf Wunsch eben auf der höchsten Stelle des Modells.

import { NEG, edt } from './grid.js';
import { toolProfile } from './tools.js';
import { PathBuilder, MOVE, STRIDE, simplify } from './toolpath.js';
import { StockSim } from './stocksim.js';
import { isoContours } from './contour.js';
import { coneOf } from './chamfer.js';
import { thinMask, traceSkeleton } from './ops.js';

// geschlossene Formen auf ein feines Raster (gerade/ungerade: Löcher und Inseln wie in der Zeichnung)
function fillMask(paths, res, pad) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of paths) for (let k = 0; k < p.pts.length; k += 2) { x0 = Math.min(x0, p.pts[k]); x1 = Math.max(x1, p.pts[k]); y0 = Math.min(y0, p.pts[k + 1]); y1 = Math.max(y1, p.pts[k + 1]); }
  x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
  const nx = Math.max(3, Math.ceil((x1 - x0) / res)), ny = Math.max(3, Math.ceil((y1 - y0) / res));
  if (nx * ny > 2.5e7) return null;
  const M = new Uint8Array(nx * ny), xs = [];
  for (let j = 0; j < ny; j++) {
    const y = y0 + (j + 0.5) * res; xs.length = 0;
    for (const p of paths) { const q = p.pts; for (let i = 0, m = q.length - 2; i < q.length; m = i, i += 2) { const ya = q[m + 1], yb = q[i + 1]; if ((ya > y) !== (yb > y)) xs.push(q[m] + (y - ya) * (q[i] - q[m]) / (yb - ya)); } }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil((xs[k] - x0) / res - 0.5)), i1 = Math.min(nx - 1, Math.floor((xs[k + 1] - x0) / res - 0.5));
      for (let i = i0; i <= i1; i++) M[j * nx + i] ^= 1;
    }
  }
  return { M, nx, ny, x0, y0, res };
}
// Abstand jeder Innenzelle zum Rand (mm)
function insideDist(F) {
  const out = new Uint8Array(F.M.length); for (let k = 0; k < out.length; k++) out[k] = F.M[k] ? 0 : 1;
  const d2 = edt(out, F.nx, F.ny), D = new Float32Array(out.length);
  for (let k = 0; k < D.length; k++) D[k] = F.M[k] ? Math.max(0, Math.sqrt(d2[k]) - 0.5) * F.res : 0;
  return D;
}
const bil = (F, D, x, y) => {
  const u = (x - F.x0) / F.res - 0.5, v = (y - F.y0) / F.res - 0.5, i = Math.max(0, Math.min(F.nx - 2, Math.floor(u))), j = Math.max(0, Math.min(F.ny - 2, Math.floor(v))), a = Math.max(0, Math.min(1, u - i)), b = Math.max(0, Math.min(1, v - j));
  const k = j * F.nx + i;
  return (D[k] * (1 - a) + D[k + 1] * a) * (1 - b) + (D[k + F.nx] * (1 - a) + D[k + F.nx + 1] * a) * b;
};
// Ringe im Abstand r vom Rand (Linien D = r, Material innen)
function rings(F, D, r) {
  const G = new Float32Array(D.length); for (let k = 0; k < G.length; k++) G[k] = F.M[k] ? D[k] - r : -1;
  return isoContours(G, F.nx, F.ny).map(l => { const q = []; for (let k = 0; k < l.pts.length; k += 2) q.push(F.x0 + l.pts[k] * F.res, F.y0 + l.pts[k + 1] * F.res); return { pts: q, closed: l.closed }; });
}
// Punkte eines Zugs höchstens step auseinander
function densify(q, closed, step) {
  const o = [], n = q.length / 2, m = closed ? n : n - 1;
  for (let i = 0; i < m; i++) {
    const ax = q[2 * i], ay = q[2 * i + 1], b = (i + 1) % n, bx = q[2 * b], by = q[2 * b + 1], s = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let t = 0; t < s; t++) o.push(ax + (bx - ax) * t / s, ay + (by - ay) * t / s);
  }
  if (closed) o.push(q[0], q[1]); else o.push(q[q.length - 2], q[q.length - 1]);
  return o;
}

function surfaceFn(ctx, op) {
  const g = ctx.grid, Hc = ctx.Hc, st = ctx.stock, mb = ctx.modelBox;
  const flatZ = op.follow === false ? Math.max(mb ? mb.zmax : -Infinity, NEG) : null;
  const top = st ? st.zmax : (mb ? mb.zmax : 0);
  const f = (x, y) => {
    if (flatZ !== null && flatZ > NEG / 2) return flatZ;
    const i = Math.floor((x - g.x0) / g.h), j = Math.floor((y - g.y0) / g.h);
    if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) return top;
    const v = Hc[j * g.nx + i];
    return v > NEG / 2 ? v : top;
  };
  // höchste Stelle (Modell, sonst Rohteil oben) im Rechteck, um die Werkzeugbreite R vergrößert – für kurze Sprünge
  f.R = 0; f.S = null;   // S: Restmaterial (Rohteil-Höhen) – Sprünge auch darüber
  f.box = (xa, ya, xb, yb) => {
    if (flatZ !== null && flatZ > NEG / 2) return flatZ;
    const i0 = Math.max(0, Math.floor((xa - f.R - g.x0) / g.h)), i1 = Math.min(g.nx - 1, Math.floor((xb + f.R - g.x0) / g.h));
    const j0 = Math.max(0, Math.floor((ya - f.R - g.y0) / g.h)), j1 = Math.min(g.ny - 1, Math.floor((yb + f.R - g.y0) / g.h));
    let m = -Infinity;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * g.nx + i, v = Hc[k]; m = Math.max(m, v > NEG / 2 ? v : top); if (f.S && f.S[k] > m) m = f.S[k]; }
    return Number.isFinite(m) ? m : top;
  };
  return f;
}

// Züge (je [x, y, z, …]) nacheinander fahren: Eintauchen, Schnitt. Nahe Starts (bis 5 mm) nur knapp über die
// Oberfläche entlang des Wegs anheben, weiter weg auf Sicherheitshöhe.
function emit(pb, list, op, safeZ, clear, surf, join = 0) {
  const feed = +op.feed || 500, plunge = +op.plunge || 150;
  for (const r of list) {
    if (r.length < 6) continue;
    const x0 = r[0], y0 = r[1], z0 = r[2];
    // Anschluss direkt daneben (Stücke der Mittellinie an einer Verzweigung): ohne Abheben weiterfräsen
    if (pb.hasPos && Math.hypot(pb.x - x0, pb.y - y0) <= join && Math.abs(pb.z - z0) <= join) pb.push(MOVE.CUT, x0, y0, z0, feed);
    else if (!(pb.hasPos && Math.hypot(pb.x - x0, pb.y - y0) < 1e-6 && Math.abs(pb.z - z0) < 1e-6)) {
      const d = pb.hasPos ? Math.hypot(pb.x - x0, pb.y - y0) : Infinity;
      let hop = safeZ;
      if (d <= 5) {
        hop = Math.min(safeZ, surf.box(Math.min(pb.x, x0), Math.min(pb.y, y0), Math.max(pb.x, x0), Math.max(pb.y, y0)) + clear);
      }
      if (pb.hasPos) pb.push(MOVE.RAPID, pb.x, pb.y, hop, 0);
      pb.push(MOVE.RAPID, x0, y0, hop, 0);
      // r.pre: so tief ist die Rille hier schon (Schicht davor, gleicher Fräser an derselben Stelle) – bis knapp darüber
      // im Eilgang statt mit Eintauchvorschub durch die leere Rille (Prüfung 03.12.2026)
      if (hop > z0 + clear + 1e-6) pb.push(MOVE.RAPID, x0, y0, Math.max(z0 + clear, surf(x0, y0) - (r.pre || 0) + clear), 0);
      pb.push(MOVE.PLUNGE, x0, y0, z0, plunge);
    }
    for (let k = 3; k < r.length; k += 3) pb.push(MOVE.CUT, r[k], r[k + 1], r[k + 2], feed);
  }
  if (pb.hasPos) pb.push(MOVE.RAPID, pb.x, pb.y, safeZ, 0);
}
// Reihenfolge: nächstes Ende zuerst (offene Züge dürfen umgedreht werden)
function order(list) {
  const out = [], todo = list.slice();
  let cx = 0, cy = 0, first = true;
  while (todo.length) {
    let bi = 0, rev = false, bd = Infinity;
    if (!first) for (let q = 0; q < todo.length; q++) {
      const r = todo[q].pts, n = r.length;
      const d0 = Math.hypot(r[0] - cx, r[1] - cy); if (d0 < bd) { bd = d0; bi = q; rev = false; }
      if (!todo[q].closed) { const d1 = Math.hypot(r[n - 3] - cx, r[n - 2] - cy); if (d1 < bd) { bd = d1; bi = q; rev = true; } }
    }
    first = false;
    const it = todo.splice(bi, 1)[0];
    let r = it.pts;
    if (rev) { const o = []; for (let k = r.length - 3; k >= 0; k -= 3) o.push(r[k], r[k + 1], r[k + 2]); r = o; }
    r.pre = rev ? it.pre1 : it.pre0;
    out.push(r); cx = r[r.length - 3]; cy = r[r.length - 2];
  }
  return out;
}

export function opEngrave(ctx, op, tool, Sin, cb = {}) {
  const warnings = [], prof = toolProfile(tool), R = prof.R;
  const paths = (op.paths || []).filter(p => p.pts && p.pts.length >= 4);
  const empty = (w) => ({ moves: new Float64Array(0), warnings: [w], Sout: Sin, info: {} });
  if (!paths.length) return empty(op.source === 'text' ? 'Kein Text eingegeben.' : 'Keine Zeichnung: zuerst eine DXF- oder SVG-Datei importieren (Importieren → 2D-Zeichnung) oder „Text“ wählen.');
  const surf = surfaceFn(ctx, op); surf.R = R + 0.5; surf.S = Sin;
  const depth = Math.max(0.01, +op.depth || 0.3), sd = Math.max(0.01, +op.stepdown || depth);
  const tol = Math.max(0.002, +op.tolerance || 0.01), clear = Math.max(0.2, +op.clearance || 1);
  const safeZ = Math.max(ctx.stock?.zmax ?? -Infinity, ctx.modelBox?.zmax ?? -Infinity) + Math.max(0.5, +op.retract || 5);
  const mode = op.engraveMode || 'line', step = op.follow === false ? 2 : 0.25;
  // Züge mit Tiefe je Punkt: depthAt(x, y) ≤ endgültige Tiefe; je Schicht höchstens L
  let tracks = [];   // { pts: [x, y, dEnd, …], closed }
  if (mode === 'line') {
    for (const p of paths) { const q = densify(p.pts, p.closed, step), t = []; for (let k = 0; k < q.length; k += 2) t.push(q[k], q[k + 1], depth); tracks.push({ pts: t, closed: p.closed }); }
  } else {
    const closed = paths.filter(p => p.closed);
    if (!closed.length) return empty('V-Carve und Ausräumen brauchen geschlossene Formen (die Zeichnung hat nur offene Linien).');
    if (paths.length > closed.length) warnings.push(`${paths.length - closed.length} offene Linien übergangen (nur geschlossene Formen werden ausgefräst).`);
    const res = Math.max(0.02, Math.min(0.1, +op.resolution || 0.05)), F = fillMask(closed, res, 2 * res);
    if (!F) return empty('Zeichnung zu groß für die Rechengenauigkeit.');
    const D = insideDist(F);
    if (mode === 'vcarve') {
      const cone = coneOf(tool);
      if (!cone || cone.half <= 0 || cone.half >= 89) return empty('V-Carve braucht einen V-Stichel oder Fasenfräser (Werkzeug mit Spitzenwinkel).');
      const tn = Math.tan(cone.half * Math.PI / 180), rt = cone.tip, maxD = op.vMaxDepth > 0 ? +op.vMaxDepth : Infinity;
      const dOf = (d) => Math.min(maxD, Math.max(0, (d - rt) / tn));
      // Mittellinie: Rand der Form so weit verdünnen, bis eine Zelle breite Linien bleiben
      cb.progress?.(0.2, 'Mittellinie suchen …');
      const S = F.M.slice(); thinMask(S, F.nx, F.ny);
      // Abstand zum Rand genau aus den Kanten (das Raster wäre um bis zu eine halbe Zelle zu flach); Kanten in Fächern
      const segs = []; for (const p of closed) { const q = p.pts; for (let i = 0, m = q.length - 2; i < q.length; m = i, i += 2) segs.push(q[m], q[m + 1], q[i], q[i + 1]); }
      const B = 2, bins = new Map(), key = (i, j) => i * 100003 + j;
      for (let k = 0; k < segs.length; k += 4) {
        const i0 = Math.floor(Math.min(segs[k], segs[k + 2]) / B), i1 = Math.floor(Math.max(segs[k], segs[k + 2]) / B), j0 = Math.floor(Math.min(segs[k + 1], segs[k + 3]) / B), j1 = Math.floor(Math.max(segs[k + 1], segs[k + 3]) / B);
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const kk = key(i, j); let a = bins.get(kk); if (!a) bins.set(kk, a = []); a.push(k); }
      }
      const exact = (x, y, guess) => {
        let best = Infinity; const rr = Math.ceil((guess + F.res * 2) / B) + 1, ci = Math.floor(x / B), cj = Math.floor(y / B);
        for (let i = ci - rr; i <= ci + rr; i++) for (let j = cj - rr; j <= cj + rr; j++) {
          const a = bins.get(key(i, j)); if (!a) continue;
          for (const k of a) {
            const ax = segs[k], ay = segs[k + 1], vx = segs[k + 2] - ax, vy = segs[k + 3] - ay, L2 = vx * vx + vy * vy;
            const t = L2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / L2)) : 0, d = Math.hypot(x - ax - t * vx, y - ay - t * vy);
            if (d < best) best = d;
          }
        }
        return isFinite(best) ? best : guess;
      };
      for (const c of traceSkeleton(S, F.nx, F.ny)) {
        if (c.length < 2) continue;
        const t = [];
        for (const k of c) {
          // auf die Mittellinie schieben: in Richtung des Abstandsgefälles den Punkt mit dem größten Randabstand nehmen
          let x = F.x0 + (k % F.nx + 0.5) * F.res, y = F.y0 + (((k / F.nx) | 0) + 0.5) * F.res, d = exact(x, y, D[k]);
          const gx = bil(F, D, x + F.res, y) - bil(F, D, x - F.res, y), gy = bil(F, D, x, y + F.res) - bil(F, D, x, y - F.res), gl = Math.hypot(gx, gy);
          if (gl > 1e-9) { const ux = gx / gl, uy = gy / gl; let bx = x, by = y; for (let q = -8; q <= 8; q++) { const xx = x + ux * q * F.res / 8, yy = y + uy * q * F.res / 8, dd = exact(xx, yy, d); if (dd > d + 1e-9) { d = dd; bx = xx; by = yy; } } x = bx; y = by; }
          t.push(x, y, dOf(d));
        }
        tracks.push({ pts: t, closed: false });
      }
      // spitze Ecken: von der Ecke entlang der Winkelhalbierenden nach innen, bis eine andere Kante näher kommt
      // (die verdünnte Mittellinie reicht nicht ganz in die Ecken)
      const inside = (x, y) => { const i = Math.floor((x - F.x0) / F.res), j = Math.floor((y - F.y0) / F.res); return i >= 0 && j >= 0 && i < F.nx && j < F.ny && F.M[j * F.nx + i] === 1; };
      for (const p of closed) {
        const q = p.pts, n = q.length / 2;
        for (let i = 0; i < n; i++) {
          const a = (i + n - 1) % n, b = (i + 1) % n, vx = q[2 * i], vy = q[2 * i + 1];
          let e1x = q[2 * a] - vx, e1y = q[2 * a + 1] - vy, e2x = q[2 * b] - vx, e2y = q[2 * b + 1] - vy;
          const l1 = Math.hypot(e1x, e1y), l2 = Math.hypot(e2x, e2y); if (l1 < 1e-9 || l2 < 1e-9) continue;
          e1x /= l1; e1y /= l1; e2x /= l2; e2y /= l2;
          const th = Math.acos(Math.max(-1, Math.min(1, e1x * e2x + e1y * e2y)));
          if (th > 170 * Math.PI / 180) continue;
          let bx = e1x + e2x, by = e1y + e2y; const bl = Math.hypot(bx, by); if (bl < 1e-9) continue; bx /= bl; by /= bl;
          if (!inside(vx + bx * 1.5 * F.res, vy + by * 1.5 * F.res)) continue;   // einspringende Ecke: kein Ast
          const sn = Math.sin(th / 2), t = [vx, vy, 0];
          for (let st = F.res / 2; st < 1000; st += F.res / 2) {
            const x = vx + bx * st, y = vy + by * st, d = exact(x, y, st * sn);
            if (d < st * sn - 0.25 * F.res) break;
            t.push(x, y, dOf(d));
          }
          if (t.length >= 6) tracks.push({ pts: t, closed: false });
        }
      }
      // Tiefengrenze: Ring auf der Grenztiefe und innen ausräumen (V-Stichel, Bahnabstand)
      if (isFinite(maxD)) {
        const r0 = rt + maxD * tn, so = Math.max(0.02, +op.stepover || Math.max(0.05, 2 * rt * 0.8 || 0.1));
        for (let r = r0, n = 0; n < 2000; r += so, n++) {
          const rg = rings(F, D, r); if (!rg.length) break;
          for (const p of rg) { const q = densify(p.pts, p.closed, step), tt = []; for (let k = 0; k < q.length; k += 2) tt.push(q[k], q[k + 1], maxD); tracks.push({ pts: tt, closed: p.closed }); }
        }
      }
    } else {
      // Ausräumen mit Schaftfräser: Ringe ab R, dann alle Bahnabstand nach innen
      const so = Math.max(0.01, +op.stepover || 0.4 * 2 * R);
      for (let r = R, n = 0; n < 5000; r += so, n++) {
        const rg = rings(F, D, r);
        if (!rg.length) { if (n === 0) warnings.push('Fräser zu dick für die Form – Teile bleiben stehen (kleineren Fräser nehmen).'); break; }
        for (const p of rg) { const q = densify(p.pts, p.closed, step), tt = []; for (let k = 0; k < q.length; k += 2) tt.push(q[k], q[k + 1], depth); tracks.push({ pts: tt, closed: p.closed }); }
      }
    }
  }
  if (!tracks.length) return empty('Nichts zu fräsen (Formen zu klein für die Rechengenauigkeit).');
  // Schichten bis zur tiefsten Stelle: V-Carve-Tiefe kommt aus der Breite (nicht aus dem versteckten Feld „Tiefe“)
  let target = depth;
  if (mode === 'vcarve') { target = 0; for (const tr of tracks) for (let k = 2; k < tr.pts.length; k += 3) if (tr.pts[k] > target) target = tr.pts[k]; target = Math.max(0.01, target); }
  const passes = []; for (let L = Math.min(sd, target); ; L = Math.min(target, L + sd)) { passes.push(L); if (L >= target - 1e-9) break; }
  // Schichten: je Schicht alle Züge, Tiefe = min(Ziel, L); Z an der Oberfläche
  cb.progress?.(0.6, 'Bahnen …');
  const pb = new PathBuilder();
  // Ab der zweiten Schicht nur die Stücke, deren Endtiefe tiefer als die Schicht davor liegt, mit je einem Nachbarpunkt
  // (dort ist die Rille schon fertig – Ein-/Ausfahren durch Luft). Vorher fuhr V-Carve jede Schicht alle Züge ganz ab
  // (Prüfung 03.12.2026: 189 von 612 mm Schnitt ohne Abtrag). Linie/Ausräumen: Endtiefe überall gleich → wie bisher.
  let Lprev = 0;
  for (const L of passes) {
    const list = [];
    for (const tr of tracks) {
      const q = tr.pts, nq = q.length / 3, runs = [];
      if (!(Lprev > 0)) runs.push([0, nq - 1, tr.closed]);
      else {
        let a = -1;
        for (let i = 0; i < nq; i++) {
          const deep = q[3 * i + 2] > Lprev + 1e-6;
          if (deep && a < 0) a = i;
          if (a >= 0 && (!deep || i === nq - 1)) { runs.push([Math.max(0, a - 1), i, false]); a = -1; }
        }
        if (runs.length === 1 && runs[0][0] === 0 && runs[0][1] === nq - 1) runs[0][2] = tr.closed;
      }
      for (const [i0, i1, cl] of runs) {
        const out = [];
        for (let i = i0; i <= i1; i++) out.push(q[3 * i], q[3 * i + 1], surf(q[3 * i], q[3 * i + 1]) - Math.min(q[3 * i + 2], L));
        const s = simplify(Float64Array.from(out), 3, tol);
        if (s.length >= 6) list.push({ pts: Array.from(s), closed: cl, pre0: Math.min(q[3 * i0 + 2], Lprev), pre1: Math.min(q[3 * i1 + 2], Lprev) });
      }
    }
    emit(pb, order(list), op, safeZ, clear, surf, mode === 'line' ? 0 : 3 * Math.max(0.02, Math.min(0.1, +op.resolution || 0.05)));
    Lprev = L;
  }
  const S = Sin.slice(), sim = new StockSim(ctx.grid, S, prof);
  if (pb.n) sim.run(pb.buf.subarray(0, pb.n * STRIDE), [pb.buf[1], pb.buf[2], safeZ]);
  return { moves: pb.result(), warnings, Sout: S, info: { tracks: tracks.length, passes: passes.length, engrave: true } };
}

// Laser: Linien bzw. Schraffur, je Durchgang gleich; Z = Oberfläche + Fokusabstand. Kein Abtrag (Simulation).
export function opLaser(ctx, op, tool, Sin, cb = {}) {
  const warnings = [];
  const paths = (op.paths || []).filter(p => p.pts && p.pts.length >= 4);
  if (!paths.length) return { moves: new Float64Array(0), warnings: [op.source === 'text' ? 'Kein Text eingegeben.' : 'Keine Zeichnung: zuerst eine DXF- oder SVG-Datei importieren oder „Text“ wählen.'], Sout: Sin, info: {} };
  const surf = surfaceFn(ctx, Object.assign({}, op, { follow: op.follow !== false })), dz = +op.laserZ || 0;
  const safeZ = Math.max(ctx.stock?.zmax ?? -Infinity, ctx.modelBox?.zmax ?? -Infinity) + Math.max(0.5, +op.retract || 3);
  const tracks = [];
  const mode = op.laserMode || 'line';
  if (mode === 'line' || mode === 'both') for (const p of paths) { const q = densify(p.pts, p.closed, 1), t = []; for (let k = 0; k < q.length; k += 2) t.push(q[k], q[k + 1], surf(q[k], q[k + 1]) + dz); tracks.push({ pts: t, closed: p.closed }); }
  if (mode === 'fill' || mode === 'both') {
    const closed = paths.filter(p => p.closed), sp = Math.max(0.02, +op.hatch || 0.1), a = (+op.hatchAngle || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    // Schraffur im gedrehten Rahmen: Zeilen v = const, Schnitte mit allen Rändern (gerade/ungerade)
    const rot = closed.map(p => { const q = []; for (let k = 0; k < p.pts.length; k += 2) q.push(c * p.pts[k] + s * p.pts[k + 1], -s * p.pts[k] + c * p.pts[k + 1]); return q; });
    // Form für Form (03.12.2026; vorher lief jede Zeile über alle Formen – Eilgang hin und her, 6 Formen: −21 % Zeit):
    // Umrisse mit sich überschneidenden Rechtecken gehören zusammen (Buchstabe mit Loch). Gerade/ungerade bleibt richtig:
    // ein Umriss, dessen Rechteck einen Punkt nicht enthält, schneidet die Zeile links davon gerade oft.
    const bb = rot.map(q => { let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity; for (let k = 0; k < q.length; k += 2) { a0 = Math.min(a0, q[k]); a1 = Math.max(a1, q[k]); b0 = Math.min(b0, q[k + 1]); b1 = Math.max(b1, q[k + 1]); } return [a0, a1, b0, b1]; });
    const par = rot.map((_, i) => i), root = (i) => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
    for (let i = 0; i < bb.length; i++) for (let j = i + 1; j < bb.length; j++) if (bb[i][0] <= bb[j][1] && bb[j][0] <= bb[i][1] && bb[i][2] <= bb[j][3] && bb[j][2] <= bb[i][3]) par[root(i)] = root(j);
    const groups = new Map(); rot.forEach((q, i) => { const r = root(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(i); });
    const todo = [...groups.values()].map(ix => { const g = [Infinity, -Infinity, Infinity, -Infinity]; for (const i of ix) { g[0] = Math.min(g[0], bb[i][0]); g[1] = Math.max(g[1], bb[i][1]); g[2] = Math.min(g[2], bb[i][2]); g[3] = Math.max(g[3], bb[i][3]); } return { ix, g }; });
    let pu = -Infinity, pv = -Infinity;
    while (todo.length) {
      let bi = 0, bd = Infinity;
      for (let q = 0; q < todo.length; q++) { const g = todo[q].g, d = isFinite(pu) ? Math.hypot((g[0] + g[1]) / 2 - pu, g[2] - pv) : g[2] * 1e6 + g[0]; if (d < bd) { bd = d; bi = q; } }
      const { ix, g } = todo.splice(bi, 1)[0], grp = ix.map(i => rot[i]);
      hatchRows(grp, g[2], g[3]);
      if (tracks.length) { const t = tracks[tracks.length - 1].pts, n = t.length; pu = c * t[n - 3] + s * t[n - 2]; pv = -s * t[n - 3] + c * t[n - 2]; }
    }
    function hatchRows(rotG, v0, v1) {
    let flip = false;
    for (let v = v0 + sp / 2; v < v1; v += sp) {
      const xs = [];
      for (const q of rotG) for (let i = 0, m = q.length - 2; i < q.length; m = i, i += 2) { const ya = q[m + 1], yb = q[i + 1]; if ((ya > v) !== (yb > v)) xs.push(q[m] + (v - ya) * (q[i] - q[m]) / (yb - ya)); }
      xs.sort((p, q) => p - q);
      const segs = []; for (let k = 0; k + 1 < xs.length; k += 2) segs.push([xs[k], xs[k + 1]]);
      if (flip) { segs.reverse(); for (const g of segs) g.reverse(); }
      flip = !flip;
      for (const [ua, ub] of segs) {
        const t = [], n = Math.max(1, Math.ceil(Math.abs(ub - ua) / (op.follow === false ? 1e9 : 1)));
        for (let k = 0; k <= n; k++) { const u = ua + (ub - ua) * k / n, x = c * u - s * v, y = s * u + c * v; t.push(x, y, surf(x, y) + dz); }
        tracks.push({ pts: t, closed: false, hatch: true });
      }
    }
    }
    if (!closed.length) warnings.push('Füllen braucht geschlossene Formen (die Zeichnung hat nur offene Linien).');
  }
  const pb = new PathBuilder(), feed = +op.feed || 1000, passes = Math.max(1, Math.round(+op.passes || 1));
  for (let ps = 0; ps < passes; ps++) {
    // Schraffur in Zeilenreihenfolge, Linien nach nächstem Ende
    const hatch = tracks.filter(t => t.hatch).map(t => t.pts), lines = order(tracks.filter(t => !t.hatch));
    for (const r of hatch.concat(lines)) {
      const q = simplify(Float64Array.from(r), 3, 0.005);
      if (!(pb.hasPos && Math.hypot(pb.x - q[0], pb.y - q[1]) < 1e-6 && Math.abs(pb.z - q[2]) < 1e-6)) {
        if (!pb.hasPos) pb.push(MOVE.RAPID, q[0], q[1], safeZ, 0);
        else {
          // quer über höhere Stellen: vorher anheben (sonst Eilgang knapp über der Oberfläche durch die Erhebung)
          const L = Math.hypot(q[0] - pb.x, q[1] - pb.y), n = Math.min(2000, Math.ceil(L / Math.max(0.05, ctx.grid.h)));
          let h = -Infinity, hit = false;
          for (let k = 1; k < n; k++) { const u = k / n, sz = surf(pb.x + (q[0] - pb.x) * u, pb.y + (q[1] - pb.y) * u); h = Math.max(h, sz); if (sz + dz > pb.z + (q[2] - pb.z) * u + 0.05) hit = true; }
          if (hit) { const zh = Math.max(pb.z, q[2], Math.min(safeZ, h + 1 + dz)); pb.push(MOVE.RAPID, pb.x, pb.y, zh, 0); pb.push(MOVE.RAPID, q[0], q[1], zh, 0); }
        }
        pb.push(MOVE.RAPID, q[0], q[1], q[2], 0);
      }
      for (let k = 3; k < q.length; k += 3) pb.push(MOVE.CUT, q[k], q[k + 1], q[k + 2], feed);
    }
  }
  if (pb.hasPos) pb.push(MOVE.RAPID, pb.x, pb.y, safeZ, 0);
  cb.progress?.(1, 'Laser fertig');
  return { moves: pb.result(), warnings, Sout: Sin, info: { laser: true, power: +op.power || 0, tracks: tracks.length } };
}
