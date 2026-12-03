// Planen: Oberseite des Rohteils eben fräsen. Drei Bahnarten wie in der Praxis üblich:
//  zigzag  – Zickzack, Wende außerhalb des Rohteils im Bogen (schnellste Variante, abwechselnd Gleich-/Gegenlauf)
//  oneway  – immer in eine Richtung im Gleichlauf, Rückweg angehoben (gleichmäßigste Oberfläche)
//  spiral  – Ringe entlang des Rohteilrands von außen nach innen, durchgehend im Gleichlauf, kaum Luftwege
// Bahnen liegen so, dass schon die erste und die letzte Bahn genau einen Bahnabstand tief ins Material greifen
// (keine Bahn ganz in der Luft); in Bahnrichtung fährt der Fräser um den Überstand ganz aus dem Rohteil heraus.

import { NEG, edt } from './grid.js';
import { toolProfile } from './tools.js';
import { centerMask } from './region.js';
import { isoContoursMulti } from './contour.js';
import { PathBuilder, MOVE, STRIDE, simplify, arcPath } from './toolpath.js';
import { StockSim } from './stocksim.js';
import { heights, LiftMap, Mover, cachedCL, stepLevels } from './ops.js';

const fmt = (v) => String(Math.round(v * 100) / 100).replace('.', globalThis.FW_DEC === '.' ? '.' : ',');

// Ebenen: gleiche Zustellung, auf Wunsch eine dünne letzte Schicht (Schlichtschicht)
export function faceLevels(top, bottom, step, final = 0) {
  final = Math.max(0, +final || 0);
  if (final > 0.001 && top - bottom > final + 0.001) return stepLevels(top, bottom + final, step).concat([bottom]);
  return stepLevels(top, bottom, step);
}

// Bahnmitten quer zur Fahrtrichtung: erste/letzte Bahn greift einen Bahnabstand tief, mindestens 0,1 R über den Rand
export function lanePositions(vmin, vmax, R, so) {
  const k = Math.max(2 * R - so, 0.1 * R);
  const c0 = vmin + R - k, c1 = vmax - R + k;
  if (c1 <= c0 + 1e-6) return [(vmin + vmax) / 2];
  const n = Math.max(1, Math.ceil((c1 - c0) / so - 1e-9));
  const out = [];
  for (let i = 0; i <= n; i++) out.push(c0 + (c1 - c0) * i / n);
  return out;
}

export function opFace(ctx, op, tool, Sin, cb) {
  const g = ctx.grid, prof = toolProfile(tool), R = prof.R, h = g.h, n = g.n;
  const st = ctx.stock, warnings = [];
  const hts = heights(ctx, op);
  const top = st.zmax, bottomZ = st.zmax - Math.max(0, +op.depth || 0);
  const CL = cachedCL(ctx, 'k', tool, prof, +op.stockRadial || 0, +op.stockAxial || 0);
  const cmask = centerMask(op.boundary, g, ctx.meshPos, R);
  const levels = faceLevels(top, bottomZ, Math.max(0.05, +op.stepdown || 1), op.finalStep);
  const pattern = ['oneway', 'spiral'].includes(op.facePattern) ? op.facePattern : 'zigzag';
  const climb = op.climb !== false;
  const S = Sin.slice();
  const pb = new PathBuilder();
  const lift = new LiftMap(g, CL, R);
  const mv = new Mover(pb, op, hts, lift, S, g, R, ctx.Hc);
  const sim = new StockSim(g, S, prof);
  const so = Math.max(0.05, Math.min(+op.stepover || R, 2 * R * 0.98));
  if ((+op.stepover || 0) > 2 * R) warnings.push(`Bahnabstand ${fmt(+op.stepover)} mm ist größer als der Fräser (Ø${fmt(2 * R)}) – auf ${fmt(so)} mm begrenzt, sonst blieben Stege stehen.`);
  const ov = R * (1 + Math.max(0, +op.overhang || 0));
  const feed = +op.feed || 500, tol = Math.max(0.002, +op.tolerance || 0.01);
  const T = new Uint8Array(n), A = new Uint8Array(n);
  const ix = (x) => Math.floor((x - g.x0) / h), jx = (y) => Math.floor((y - g.y0) / h);
  const cell = (x, y) => { const i = ix(x), j = jx(y); return i < 0 || j < 0 || i >= g.nx || j >= g.ny ? -1 : j * g.nx + i; };
  // Verbindung auf Schnitthöhe nur, wo weder Bauteil noch stehendes Material (über z) im Weg ist
  let curDT = null;
  const clrC = Math.max(0, R / h - 1) ** 2;
  const freeAt = (x, y) => { const k = cell(x, y); return k >= 0 && !!A[k] && curDT[k] >= clrC; };
  const freeLine = (ax, ay, bx, by) => { const L = Math.hypot(bx - ax, by - ay), m = Math.max(1, Math.ceil(L / h)); for (let s = 0; s <= m; s++) if (!freeAt(ax + (bx - ax) * s / m, ay + (by - ay) * s / m)) return false; return true; };
  const clFree = (ax, ay, bx, by, z) => {
    const L = Math.hypot(bx - ax, by - ay), m = Math.max(1, Math.ceil(L / h));
    for (let s = 0; s <= m; s++) { const k = cell(ax + (bx - ax) * s / m, ay + (by - ay) * s / m); if (k < 0 || !A[k]) return false; }
    return true;
  };
  let li = 0;
  for (const z of levels) {
    cb.progress?.(li++ / levels.length, `Planen Z=${z.toFixed(2)}`);
    // T: Material über der Ebene (aktueller Stand), A: Fräsermitte darf hier auf z (Bauteil, Bereich)
    let cntT = 0;
    for (let k = 0; k < n; k++) {
      // das Modell selbst (Insel über der Planhöhe) ist kein Material – vorher Luftbahnen statt „nichts zu tun“ (Prüfung 03.12.2026)
      T[k] = S[k] > z + 0.002 && !(ctx.Hc && S[k] <= ctx.Hc[k] + 0.02) ? 1 : 0; cntT += T[k];
      A[k] = CL[k] <= z + 1e-4 && (!cmask || cmask[k]) ? 1 : 0;
    }
    if (!cntT) continue;
    lift.setStock(S);
    const mark = pb.n, startPos = pb.hasPos ? pb.pos : null;
    const dT = edt(T, g.nx, g.ny);
    curDT = dT;
    if (pattern === 'spiral') spiralLevel(z, dT);
    else rasterLevel(z, dT);
    if (pb.n > mark) {
      sim.run(pb.buf.subarray(mark * STRIDE, pb.n * STRIDE), startPos || [pb.buf[mark * STRIDE + 1], pb.buf[mark * STRIDE + 2], hts.safeZ]);
      cb.chunk?.(pb.buf.slice(mark * STRIDE, pb.n * STRIDE));
    }
  }
  mv.retract();
  if (!pb.n) warnings.push('Kein Material über der Planhöhe – nichts zu tun.');
  return { moves: pb.result(), warnings, Sout: S, info: { levels: levels.length, simEvents: sim.events } };

  // ---- Zickzack / eine Richtung --------------------------------------------------------------------------------
  function rasterLevel(z, dT) {
    const a = (+op.angle || 0) * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a), vx = -uy, vy = ux;
    let umin = Infinity, umax = -Infinity, vmin = Infinity, vmax = -Infinity;
    const ex = h / 2 * (Math.abs(ux) + Math.abs(uy)), ey = h / 2 * (Math.abs(vx) + Math.abs(vy));
    for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
      const k = j * g.nx + i;
      if (!T[k] || (cmask && !cmask[k])) continue;
      const x = g.x0 + (i + 0.5) * h, y = g.y0 + (j + 0.5) * h, u = x * ux + y * uy, v = x * vx + y * vy;
      if (u < umin) umin = u; if (u > umax) umax = u; if (v < vmin) vmin = v; if (v > vmax) vmax = v;
    }
    if (!(vmax >= vmin)) return;
    umin -= ex; umax += ex; vmin -= ey; vmax += ey;
    const lanes = lanePositions(vmin, vmax, R, so);
    const ovC = (ov / h) ** 2;
    const u0 = umin - ov - h, u1 = umax + ov + h, nu = Math.max(2, Math.ceil((u1 - u0) / (h * 0.5)));
    // je Bahn die Abschnitte, in denen die Fräsermitte stehen darf und Material in Reichweite (Überstand) ist
    const runsOf = (v) => {
      const out = []; let cur = null;
      for (let q = 0; q <= nu; q++) {
        const u = u0 + (u1 - u0) * q / nu, x = u * ux + v * vx, y = u * uy + v * vy, k = cell(x, y);
        const ok = k >= 0 && A[k] && dT[k] <= ovC;
        if (ok) { if (!cur) { cur = { a: u, b: u }; out.push(cur); } cur.b = u; } else cur = null;
      }
      return out.filter(r => r.b - r.a > h * 0.5);
    };
    const P = (u, v) => [u * ux + v * vx, u * uy + v * vy];
    const lanesRuns = lanes.map(v => ({ v, runs: runsOf(v) })).filter(l => l.runs.length);
    if (!lanesRuns.length) return;
    // Startecke: nächstgelegene (Zickzack frei, eine Richtung: Gleichlauf gibt die Fahrtrichtung je Bahnfolge vor)
    const first = lanesRuns[0], last = lanesRuns[lanesRuns.length - 1];
    const cand = [];
    for (const rev of [false, true]) for (const dirPos of [true, false]) {
      // Gleichlauf: noch stehendes Material (nächste Bahnen) rechts der Fahrtrichtung.
      // Bahnen in +v (links von +u) -> Fahrt in −u; Bahnen in −v -> Fahrt in +u
      if (pattern === 'oneway' && (rev ? dirPos : !dirPos) !== climb) continue;
      const L = rev ? last : first, r = dirPos ? L.runs[0] : L.runs[L.runs.length - 1];
      cand.push({ rev, dirPos, p: P(dirPos ? r.a : r.b, L.v) });
    }
    let pick = cand[0];
    if (pb.hasPos) { let bd = Infinity; for (const c of cand) { const d = Math.hypot(c.p[0] - pb.x, c.p[1] - pb.y); if (d < bd) { bd = d; pick = c; } } }
    const order = pick.rev ? lanesRuns.slice().reverse() : lanesRuns;
    let dirPos = pick.dirPos;
    for (const L of order) {
      const runs = dirPos ? L.runs : L.runs.slice().reverse();
      for (const r of runs) {
        const [sx, sy] = P(dirPos ? r.a : r.b, L.v), [ex2, ey2] = P(dirPos ? r.b : r.a, L.v);
        linkTo(sx, sy, z, pattern === 'zigzag', dirPos ? -1 : 1);
        pb.push(MOVE.CUT, ex2, ey2, z, feed);
      }
      if (pattern === 'zigzag') dirPos = !dirPos;
    }
    function linkTo(x, y, z, turn, sgnU) {
      const near = pb.hasPos && Math.abs(pb.z - z) < 1e-6 && Math.hypot(pb.x - x, pb.y - y) <= so * 2 + 1e-6;
      if (turn && near && freeLine(pb.x, pb.y, x, y)) {
        // Wende im Halbkreis nach außen (gleichmäßige Fahrt statt Halt in der Ecke), falls dort frei
        const mx = (pb.x + x) / 2, my = (pb.y + y) / 2, rr = Math.hypot(x - pb.x, y - pb.y) / 2;
        const du = (x - pb.x) * ux + (y - pb.y) * uy;
        if (rr > 1e-3 && Math.abs(du) < 0.2 * rr) {
          // Halbkreis um die Mitte, Scheitel in der bisherigen Fahrtrichtung (sgnU·u: Richtung der letzten Bahn)
          const bx = sgnU * ux, by = sgnU * uy, sx = pb.x - mx, sy = pb.y - my;
          const pts = []; let ok = true;
          for (let s = 1; s < 12 && ok; s++) {
            const t = Math.PI * s / 12, c = Math.cos(t), sn = Math.sin(t);
            const px = mx + sx * c + bx * rr * sn, py = my + sy * c + by * rr * sn;
            if (!freeAt(px, py)) ok = false; else pts.push(px, py);
          }
          if (ok) { for (let q = 0; q < pts.length; q += 2) pb.push(MOVE.LINK, pts[q], pts[q + 1], z, feed); pb.push(MOVE.LINK, x, y, z, feed); return; }
        }
        pb.push(MOVE.LINK, x, y, z, feed);
        return;
      }
      mv.transit(x, y, mv.enterHeight(x, y, z), z);
    }
  }

  // ---- Spirale (Ringe von außen nach innen) --------------------------------------------------------------------
  function spiralLevel(z, dT) {
    // vorzeichenbehafteter Abstand zum Rand des Materials (mm, innen positiv)
    const notT = new Uint8Array(n); for (let k = 0; k < n; k++) notT[k] = T[k] ? 0 : 1;
    const dIn = edt(notT, g.nx, g.ny);
    const SD = new Float32Array(n); let sdMax = 0;
    for (let k = 0; k < n; k++) {
      SD[k] = T[k] ? (Math.sqrt(dIn[k]) - 0.5) * h : -(Math.sqrt(dT[k]) - 0.5) * h;
      if (SD[k] > sdMax && A[k]) sdMax = SD[k];
    }
    const d0 = so - R, dLast = Math.max(sdMax - 0.5 * R, sdMax * 0.3);
    const lev = [];
    if (d0 >= dLast) lev.push(dLast);
    else { const m = Math.max(1, Math.ceil((dLast - d0) / so - 1e-9)); for (let i = 0; i <= m; i++) lev.push(d0 + (dLast - d0) * i / m); }
    const per = isoContoursMulti(SD, g.nx, g.ny, lev);
    const sd = (x, y) => { const k = cell(x, y); return k < 0 ? -1e9 : SD[k]; };
    let firstRing = true;
    for (let q = 0; q < lev.length; q++) {
      // Stücke je Ring: nur wo die Fräsermitte stehen darf
      const items = [];
      for (const L of per[q]) {
        const pts = [];
        // Bereich D < L liegt rechts -> umdrehen für Gleichlauf (Material innen = höherer Abstand rechts)
        const m = L.pts.length / 2;
        for (let i = 0; i < m; i++) { const s = climb ? m - 1 - i : i; pts.push(g.x0 + L.pts[2 * s] * h, g.y0 + L.pts[2 * s + 1] * h); }
        let cur = []; const pcs = []; let allOk = true;
        for (let i = 0; i < pts.length; i += 2) {
          const k = cell(pts[i], pts[i + 1]);
          if (k >= 0 && A[k]) cur.push(pts[i], pts[i + 1]); else { allOk = false; if (cur.length >= 4) pcs.push(cur); cur = []; }
        }
        if (cur.length >= 4) pcs.push(cur);
        if (L.closed && !allOk && pcs.length > 1) { const k0 = cell(pts[0], pts[1]); if (k0 >= 0 && A[k0]) { const lst = pcs.pop(); pcs[0] = lst.concat(pcs[0].slice(2)); } }
        for (let i = 0; i < pcs.length; i++) {
          // Rasterpunkte zu Geraden und Bögen zusammenfassen (die Ringe sind Abstandslinien, also glatt)
          const pc = Array.from(arcPath(simplify(Float64Array.from(pcs[i]), 2, tol * 0.5), tol, 0.0015));
          const closed = allOk && L.closed && pcs.length === 1;
          if (closed) pc.length -= 2;   // doppelter Endpunkt
          items.push({ p: pc, closed });
        }
      }
      while (items.length) {
        let bi = 0, bd = Infinity;
        if (pb.hasPos) for (let i = 0; i < items.length; i++) { const it = items[i]; const d = it.closed ? nearestOnLoop(it.p, pb.x, pb.y).d : Math.hypot(it.p[0] - pb.x, it.p[1] - pb.y); if (d < bd) { bd = d; bi = i; } }
        const it = items.splice(bi, 1)[0];
        let p = it.p;
        if (it.closed && pb.hasPos) p = rotate(p, nearestOnLoop(p, pb.x, pb.y).i);
        const x0 = p[0], y0 = p[1];
        const near = pb.hasPos && !firstRing && Math.abs(pb.z - z) < 1e-6 && Math.hypot(pb.x - x0, pb.y - y0) <= so * 1.6 + h && clFree(pb.x, pb.y, x0, y0, z);
        if (near) pb.push(MOVE.CUT, x0, y0, z, feed);
        else {
          // von außen anfahren: entlang des Abstandsgefälles nach außen, bis der Fräser frei ist
          let lx = x0, ly = y0, ok = false;
          for (let s = 0; s < 400; s++) {
            const gx = sd(lx + h, ly) - sd(lx - h, ly), gy = sd(lx, ly + h) - sd(lx, ly - h), gl = Math.hypot(gx, gy);
            if (!(gl > 1e-9) || gl > 1e6) break;
            lx -= gx / gl * h * 0.5; ly -= gy / gl * h * 0.5;
            if (sd(lx, ly) <= -(R + 0.5)) { ok = true; break; }
          }
          if (ok && clFree(lx, ly, x0, y0, z)) { mv.transit(lx, ly, mv.enterHeight(lx, ly, z), z); pb.push(MOVE.LEAD, x0, y0, z, feed); }
          else mv.transit(x0, y0, mv.enterHeight(x0, y0, z), z);
        }
        firstRing = false;
        for (let i = 2; i < p.length; i += 2) pb.push(MOVE.CUT, p[i], p[i + 1], z, feed);
        if (it.closed) pb.push(MOVE.CUT, p[0], p[1], z, feed);
      }
    }
  }
}

function nearestOnLoop(p, x, y) {
  let bi = 0, bd = Infinity;
  for (let i = 0; i < p.length; i += 2) { const d = Math.hypot(p[i] - x, p[i + 1] - y); if (d < bd) { bd = d; bi = i / 2; } }
  return { i: bi, d: bd };
}
// geschlossene Schleife (ohne doppelten Endpunkt) ab Index i
function rotate(p, i) {
  const m = p.length / 2, out = [];
  for (let k = 0; k < m; k++) { const s = (i + k) % m; out.push(p[2 * s], p[2 * s + 1]); }
  return out;
}
void NEG;
