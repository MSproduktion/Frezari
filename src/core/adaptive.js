// Adaptives Ausräumen einer Z-Ebene (2D) mit konstanter Werkzeugumschlingung.
//
// Prinzip: Das Material der Ebene liegt als Raster vor. Das Werkzeug fährt in kleinen
// Schritten; für jeden Schritt wird der Fahrtwinkel so gesucht, dass die neu
// abgetragene Fläche (Sichel zwischen alter und neuer Fräserposition) der
// Ziel-Zustellung entspricht ("optimale Last" x Schrittweite). Gleichlauf: Material
// liegt rechts von der Fahrtrichtung (Spindel M3).
//
// Alle Koordinaten der Ausgabe sind Feinraster-Koordinaten (Zellmitte = i + 0.5).

import { edt } from './grid.js';
import { kern } from './kern.js';

const TWO_PI = Math.PI * 2;

// Rechnet im Rust-Kern (kern/src/adaptive.rs, gleiche Rechnung, schneller); ohne Kern, mit o.trace (Fehlersuche) oder
// FW_ADAPTIVE_JS in JavaScript (adaptiveClearJS).
export function adaptiveClear(o) {
  if (!kern || o.trace || globalThis.FW_ADAPTIVE_JS) return adaptiveClearJS(o);
  const n = o.nx * o.ny;
  const pa = kern.mem_alloc(n), pm = kern.mem_alloc(n), pp = kern.mem_alloc(14 * 8);
  const toU8 = (src, p) => { const d = new Uint8Array(kern.memory.buffer, p, n); if (src instanceof Uint8Array) d.set(src.subarray(0, n)); else for (let q = 0; q < n; q++) d[q] = src[q] ? 1 : 0; };
  toU8(o.A, pa); toU8(o.M, pm);
  new Float64Array(kern.memory.buffer, pp, 14).set([o.nx, o.ny, o.R, o.load, o.maxLoadFactor || 1.6, o.climb === false ? 0 : 1, o.maxStayDown || 0, o.liftCost || 0,
    o.helixR, o.helixRMin, o.allowPlunge ? 1 : 0, o.slot ? 1 : 0, o.start ? o.start[0] : NaN, o.start ? o.start[1] : NaN]);
  kern.adaptive_run(pa, pm, pp);
  kern.mem_free(pa, n); kern.mem_free(pm, n); kern.mem_free(pp, 14 * 8);
  const v = new Float64Array(kern.memory.buffer, kern.adaptive_out_ptr(), kern.adaptive_out_len()).slice();
  kern.adaptive_out_free();
  const [passes, remaining, initial, k, Re, ds, T, Tmax, plungeWarn] = v;
  if (!initial) return { segs: [], warnings: [], k, remainingCells: 0, initialCells: 0 };
  const why = {};
  ['follow', 'nobest', 'over', 'slot', 'air', 'tiny'].forEach((key, i) => { if (v[9 + i]) why[key] = v[9 + i]; });
  const segs = [];
  let o2 = 16;
  for (let s = 0; s < v[15]; s++) {
    const t = v[o2];
    if (t === 1 || t === 2) {
      const len = v[o2 + 2], pts = new Float64Array(v.subarray(o2 + 3, o2 + 3 + len));
      if (t === 1) segs.push(v[o2 + 1] ? { type: 'cut', pts, slot: true } : { type: 'cut', pts });
      else segs.push({ type: 'link', mode: v[o2 + 1] ? 'stay' : 'lift', pts });
      o2 += 3 + len;
    } else if (t === 3) { segs.push({ type: 'helix', cx: v[o2 + 1], cy: v[o2 + 2], r: v[o2 + 3], dir: v[o2 + 4] }); o2 += 5; }
    else { segs.push({ type: 'plunge', x: v[o2 + 1], y: v[o2 + 2] }); o2 += 3; }
  }
  const warnings = [];
  for (let q = 0; q < plungeWarn; q++) warnings.push('Senkrechtes Eintauchen nötig (zu wenig Platz für Helix).');
  return { segs, warnings, k, passes, why, params: { k, Re, ds, T, Tmax }, remainingCells: Math.max(0, remaining) * k * k, initialCells: initial * k * k };
}

export function adaptiveClearJS(o) {
  const nx = o.nx, ny = o.ny, A = o.A;
  const Rf = o.R;                       // Werkzeugradius (Feinzellen)
  const k = Math.max(1, Math.round(Rf / 24));   // Vergröberung für die Umschlingungsrechnung
  const nxe = Math.ceil(nx / k), nye = Math.ceil(ny / k);
  const Re = Rf / k;
  const loadE = Math.max(0.3, o.load / k);
  let ds = clamp(loadE * 0.6, 0.4, Math.max(0.4, Re * 0.25));
  // Kleine Umschlingung im Verhältnis zum Raster (z. B. Ø1, 0,1 mm bei 0,16-mm-Raster): Die Sichel je Schritt fasst nur
  // ganze Zellen (0 oder 1), das Soll läge unter einer Zelle. Dann galt „kein Abtrag“ als nah genug am Soll (Toleranz
  // 0,3 Zellen), die Bahn fuhr ins Leere und brach ab – jede Stelle wurde einzeln mit Helix eingestochen (OP.fwk,
  // 06.12.2026: bis 14 Helixe je Ebene in einer Tasche). Längere Schritte, damit das Soll mindestens eine Zelle ist.
  if (loadE * ds < 1) ds = Math.min(Math.max(ds, 1 / loadE), Math.max(0.4, Re * 0.5));
  const T = loadE * ds;                 // Soll-Fläche je Schritt (Zellen²)
  const Tmax = T * (o.maxLoadFactor || 1.6);
  const Tslot = 2 * Re * ds * 1.1;
  const minArea = T * 0.04;
  const side = o.climb === false ? -1 : 1;   // +1: Gleichlauf (Material rechts)
  const maxAir = Math.max(Re * 1.2, 3 * ds);
  const warnings = [];
  const segs = [];
  const why = {};

  // --- Material vergröbert (Mehrheit) ---
  const Me = new Uint8Array(nxe * nye);
  {
    const M = o.M;
    for (let je = 0; je < nye; je++) for (let ie = 0; ie < nxe; ie++) {
      let c = 0, tot = 0;
      const jmax = Math.min(ny, (je + 1) * k), imax = Math.min(nx, (ie + 1) * k);
      for (let j = je * k; j < jmax; j++) for (let i = ie * k; i < imax; i++) { tot++; c += M[j * nx + i]; }
      Me[je * nxe + ie] = (c * 2 >= tot && c > 0) ? 1 : 0;
    }
  }
  let remaining = 0; for (let q = 0; q < Me.length; q++) remaining += Me[q];
  const initialRemaining = remaining;
  if (!remaining) return { segs, warnings, k, remainingCells: 0, initialCells: 0 };

  // --- Zulässigkeit (Feinraster, konservativ über 4 Nachbarn) ---
  function allowedF(fx, fy) {
    const i0 = Math.floor(fx - 0.5), j0 = Math.floor(fy - 0.5);
    if (i0 < 0 || j0 < 0 || i0 + 1 >= nx || j0 + 1 >= ny) return false;
    const q = j0 * nx + i0;
    return A[q] && A[q + 1] && A[q + nx] && A[q + nx + 1];
  }
  const allowedE = (ex, ey) => allowedF(ex * k, ey * k);
  function segAllowed(ax, ay, bx, by) {
    const L = Math.hypot(bx - ax, by - ay);
    const n = Math.max(1, Math.ceil(L * k / 0.7));
    for (let s = 1; s <= n; s++) { const t = s / n; if (!allowedE(ax + (bx - ax) * t, ay + (by - ay) * t)) return false; }
    return true;
  }

  // --- Sichel (neue Scheibe minus alte Scheibe): Summe bzw. Abräumen ---
  const R2 = Re * Re;
  function crescent(px, py, qx, qy, clear) {
    let j0 = Math.ceil(qy - Re - 0.5), j1 = Math.floor(qy + Re - 0.5);
    if (j0 < 0) j0 = 0; if (j1 > nye - 1) j1 = nye - 1;
    let sum = 0;
    for (let j = j0; j <= j1; j++) {
      const yc = j + 0.5, dq = yc - qy, hq = R2 - dq * dq;
      if (hq < 0) continue;
      const wq = Math.sqrt(hq);
      let a0 = Math.ceil(qx - wq - 0.5), a1 = Math.floor(qx + wq - 0.5);
      if (a0 < 0) a0 = 0; if (a1 > nxe - 1) a1 = nxe - 1;
      if (a0 > a1) continue;
      const o = j * nxe;
      const dp = yc - py, hp = R2 - dp * dp;
      if (hp < 0) {
        for (let i = a0; i <= a1; i++) { if (Me[o + i]) { sum++; if (clear) Me[o + i] = 0; } }
      } else {
        const wp = Math.sqrt(hp);
        const b0 = Math.ceil(px - wp - 0.5), b1 = Math.floor(px + wp - 0.5);
        const e1 = Math.min(a1, b0 - 1);
        for (let i = a0; i <= e1; i++) { if (Me[o + i]) { sum++; if (clear) Me[o + i] = 0; } }
        const s0 = Math.max(a0, b1 + 1);
        for (let i = s0; i <= a1; i++) { if (Me[o + i]) { sum++; if (clear) Me[o + i] = 0; } }
      }
    }
    if (clear) remaining -= sum;
    return sum;
  }
  function diskCount(px, py, r, clear, stopAtFirst) {
    const rr = r * r;
    let j0 = Math.ceil(py - r - 0.5), j1 = Math.floor(py + r - 0.5);
    if (j0 < 0) j0 = 0; if (j1 > nye - 1) j1 = nye - 1;
    let sum = 0;
    for (let j = j0; j <= j1; j++) {
      const dy = j + 0.5 - py, hq = rr - dy * dy;
      if (hq < 0) continue;
      const w = Math.sqrt(hq);
      let a0 = Math.ceil(px - w - 0.5), a1 = Math.floor(px + w - 0.5);
      if (a0 < 0) a0 = 0; if (a1 > nxe - 1) a1 = nxe - 1;
      const o = j * nxe;
      for (let i = a0; i <= a1; i++) if (Me[o + i]) {
        sum++;
        if (clear) Me[o + i] = 0;
        else if (stopAtFirst) return 1;
      }
    }
    if (clear) remaining -= sum;
    return sum;
  }
  function segFree(ax, ay, bx, by) {
    const L = Math.hypot(bx - ax, by - ay);
    const n = Math.max(1, Math.ceil(L / 0.5));
    const lo2 = freeLo * freeLo;
    for (let s = 0; s <= n; s++) {
      const t = s / n, x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
      if (!allowedE(x, y)) return false;
      // Grobraster sagt "sicher frei" -> genaue Prüfung sparen
      const ic = Math.floor(x / kc), jc = Math.floor(y / kc);
      if (ic >= 0 && jc >= 0 && ic < ncx && jc < ncy && D2c[jc * ncx + ic] >= lo2) continue;
      if (diskCount(x, y, Re, false, true)) return false;
    }
    return true;
  }

  // --- Kandidatenraster für Startpunkte ---
  const kc = Math.max(1, Math.round(Re / 5));
  const ncx = Math.ceil(nxe / kc), ncy = Math.ceil(nye / kc);
  const Mc = new Uint8Array(ncx * ncy);
  const Ac = new Uint8Array(ncx * ncy);
  const deadC = new Uint8Array(ncx * ncy);
  let D2c = new Float32Array(ncx * ncy);
  for (let jc = 0; jc < ncy; jc++) for (let ic = 0; ic < ncx; ic++) {
    Ac[jc * ncx + ic] = allowedE((ic + 0.5) * kc, (jc + 0.5) * kc) ? 1 : 0;
  }
  function rebuildCoarse(bb) {
    const ic0 = bb ? Math.max(0, Math.floor(bb[0] / kc)) : 0, ic1 = bb ? Math.min(ncx - 1, Math.floor(bb[2] / kc)) : ncx - 1;
    const jc0 = bb ? Math.max(0, Math.floor(bb[1] / kc)) : 0, jc1 = bb ? Math.min(ncy - 1, Math.floor(bb[3] / kc)) : ncy - 1;
    for (let jc = jc0; jc <= jc1; jc++) for (let ic = ic0; ic <= ic1; ic++) {
      let any = 0;
      const jm = Math.min(nye, (jc + 1) * kc), im = Math.min(nxe, (ic + 1) * kc);
      for (let j = jc * kc; j < jm && !any; j++) for (let i = ic * kc; i < im; i++) if (Me[j * nxe + i]) { any = 1; break; }
      Mc[jc * ncx + ic] = any;
    }
    if (!bb) { edt(Mc, ncx, ncy, D2c); return; }
    // nur lokal neu rechnen: Werte jenseits freeHi sind für die Auswahl unerheblich
    const Mg = Math.ceil(freeHi) + 2;
    const wi0 = Math.max(0, ic0 - 2 * Mg), wj0 = Math.max(0, jc0 - 2 * Mg), wi1 = Math.min(ncx - 1, ic1 + 2 * Mg), wj1 = Math.min(ncy - 1, jc1 + 2 * Mg);
    const ww = wi1 - wi0 + 1, wh = wj1 - wj0 + 1;
    if (ww * wh > 0.6 * ncx * ncy) { edt(Mc, ncx, ncy, D2c); return; }
    const sub = new Uint8Array(ww * wh);
    for (let j = 0; j < wh; j++) for (let i = 0; i < ww; i++) sub[j * ww + i] = Mc[(j + wj0) * ncx + i + wi0];
    const d = edt(sub, ww, wh);
    const ii0 = Math.max(0, ic0 - Mg), jj0 = Math.max(0, jc0 - Mg), ii1 = Math.min(ncx - 1, ic1 + Mg), jj1 = Math.min(ncy - 1, jc1 + Mg);
    for (let j = jj0; j <= jj1; j++) for (let i = ii0; i <= ii1; i++) D2c[j * ncx + i] = d[(j - wj0) * ww + i - wi0];
  }
  rebuildCoarse(null);
  const freeLo = (Re + 0.5 + 0.71 * kc) / kc;      // sicher frei ab diesem Grobabstand
  const freeHi = (Re + 0.5 + 3.2 * kc) / kc;

  function findCandidate(pos) {
    let best = -1, bestD = Infinity;
    const lo2 = freeLo * freeLo, hi2 = freeHi * freeHi;
    for (let q = 0; q < ncx * ncy; q++) {
      const d2 = D2c[q];
      if (d2 < lo2 || d2 > hi2 || !Ac[q] || deadC[q]) continue;
      const ic = q % ncx, jc = (q / ncx) | 0;
      let dist;
      if (pos) { const dx = (ic + 0.5) * kc - pos[0], dy = (jc + 0.5) * kc - pos[1]; dist = dx * dx + dy * dy; }
      else dist = d2; // ohne Position: nah an Material
      if (dist < bestD) { bestD = dist; best = q; }
    }
    return best;
  }
  function gradTowardMaterial(ic, jc) {
    const at = (a, b) => D2c[Math.min(ncy - 1, Math.max(0, b)) * ncx + Math.min(ncx - 1, Math.max(0, a))];
    const g = [Math.sqrt(at(ic + 1, jc)) - Math.sqrt(at(ic - 1, jc)), Math.sqrt(at(ic, jc + 1)) - Math.sqrt(at(ic, jc - 1))];
    const l = Math.hypot(g[0], g[1]);
    if (l < 1e-9) return null;
    return [-g[0] / l, -g[1] / l];
  }

  // --- Winkelsuche: Fahrtrichtung mit Soll-Abtragsfläche ---
  // sd = +1: Material rechts; phi > 0 dreht zum Material. Liefert {ang, a} oder null.
  function searchAngle(px, py, th, sd, target, tmax) {
    const evalA = (ang) => {
      const qx = px + ds * Math.cos(ang), qy = py + ds * Math.sin(ang);
      if (!allowedE(qx, qy) || !allowedE((px + qx) * 0.5, (py + qy) * 0.5)) return Infinity;
      return crescent(px, py, qx, qy, false);
    };
    let maxSeen = 0;
    const g = (phi) => { const v = evalA(th - sd * phi); if (v !== Infinity && v > maxSeen) maxSeen = v; return v - target; };
    const tolA = Math.max(0.3, 0.08 * target);
    let best = null;
    const g0 = g(0);
    if (Math.abs(g0) < tolA) best = 0;
    else if (g0 < 0) {
      let pPhi = 0, pG = g0, found = false, bestUnder = 0, bestUnderG = g0;
      for (const phi of [0.05, 0.12, 0.25, 0.45, 0.75, 1.1, 1.55, 2.0, 2.5]) {
        const gv = g(phi);
        if (gv >= 0) { best = refine(g, pPhi, pG, phi, gv, tolA); found = true; break; }
        if (gv > bestUnderG) { bestUnderG = gv; bestUnder = phi; }
        pPhi = phi; pG = gv;
      }
      if (!found) {
        best = bestUnder;
        if (!isFinite(g(best))) best = null;
      }
    } else {
      let pPhi = 0, pG = g0, found = false, bestOver = isFinite(g0) ? 0 : null, bestOverG = isFinite(g0) ? g0 : Infinity;
      for (const phi of [-0.05, -0.12, -0.25, -0.45, -0.75, -1.1, -1.55, -2.0, -2.5]) {
        const gv = g(phi);
        if (gv <= 0) { best = refine(g, phi, gv, pPhi, pG, tolA); found = true; break; }
        if (gv < bestOverG) { bestOverG = gv; bestOver = phi; }
        pPhi = phi; pG = gv;
      }
      if (!found) best = (bestOver !== null && bestOverG + target <= tmax) ? bestOver : null;
    }
    if (best === null) return null;
    const ang = th - sd * best;
    const qx = px + ds * Math.cos(ang), qy = py + ds * Math.sin(ang);
    if (!allowedE(qx, qy)) return null;
    return { ang, qx, qy, a: crescent(px, py, qx, qy, false), contact: maxSeen >= 0.5 };
  }
  function refine(g, a, ga, b, gb, tolA) {
    // ga <= 0 <= gb (a, b in beliebiger Reihenfolge); Regula falsi mit Bisektions-Rückfall
    for (let it = 0; it < 6; it++) {
      let m;
      if (isFinite(ga) && isFinite(gb) && gb !== ga) {
        m = a + (b - a) * (-ga) / (gb - ga);
        const lo = Math.min(a, b), hi = Math.max(a, b), span = hi - lo;
        if (m < lo + 0.1 * span || m > hi - 0.1 * span) m = (a + b) / 2;
      } else m = (a + b) / 2;
      const gm = g(m);
      if (Math.abs(gm) < tolA) return m;
      if (gm <= 0) { a = m; ga = gm; } else { b = m; gb = gm; }
      if (Math.abs(b - a) < 0.004) break;
    }
    return a; // sichere Seite (<= Soll)
  }

  // Schritt in einer Vollnut: nach beiden Seiten nahe der bisherigen Richtung, zulässig und höchstens tmax Abtrag;
  // am liebsten mittig in der Nut (größter Abstand zum Rand des zulässigen Bereichs), sonst möglichst geradeaus
  function slotStep(px, py, th, tmax) {
    const D = distAllowed();
    // sehr schmaler Spielraum (z. B. Schaft an einer hohen Wand): auch kürzere Schritte versuchen
    for (const f of [1, 0.5, 0.25]) {
      const st = Math.max(0.3, ds * f);
      let best = null, bestS = -Infinity;
      for (const phi of [0, 0.05, -0.05, 0.12, -0.12, 0.25, -0.25, 0.45, -0.45, 0.75, -0.75, 1.1, -1.1]) {
        const ang = th + phi, qx = px + st * Math.cos(ang), qy = py + st * Math.sin(ang);
        if (!allowedE(qx, qy) || !allowedE((px + qx) * 0.5, (py + qy) * 0.5)) continue;
        const a = crescent(px, py, qx, qy, false);
        if (a > tmax) continue;
        const fi = Math.min(nx - 1, Math.max(0, Math.floor(qx * k))), fj = Math.min(ny - 1, Math.max(0, Math.floor(qy * k)));
        const sc = Math.floor(Math.sqrt(D[fj * nx + fi]) * 2) - Math.abs(phi) * 0.01;
        if (sc > bestS) { bestS = sc; best = { ang, qx, qy, a, contact: a >= 0.5 }; }
      }
      if (best) return best;
      if (st <= 0.3) break;
    }
    return null;
  }

  // --- Ein Durchgang ---
  function runPass(p0x, p0y, theta0, tmax) {
    let px = p0x, py = p0y, th = theta0;
    const pts = [px, py];
    let lastCut = 0, air = 0, removed = 0;
    let bx0 = px, by0 = py, bx1 = px, by1 = py;
    removed += diskCount(px, py, Re, true, false);
    const maxSteps = 400000;
    if (o.trace) {
      let best = null, bd = 1e9;
      for (let j = Math.max(0, Math.floor(py - 60)); j < Math.min(nye, py + 60); j++) for (let i = Math.max(0, Math.floor(px - 60)); i < Math.min(nxe, px + 60); i++) if (Me[j * nxe + i]) { const d = Math.hypot(i + 0.5 - px, j + 0.5 - py); if (d < bd) { bd = d; best = [i, j]; } }
      o.trace.push(['S', px, py, theta0, tmax, bd, ...(best || [])]);
    }
    // Ausgleich: Die Sichel je Schritt umfasst nur wenige Rasterzellen; gesucht wird zur sicheren (kleineren) Seite.
    // Was ein Schritt weniger nimmt als das Soll, holt der nächste nach (nie über die Höchstlast) – so stimmt die
    // mittlere Umschlingung mit der eingestellten überein.
    let debt = 0;
    for (let step = 0; step < maxSteps; step++) {
      const tgt = clamp(T + debt, 0.5 * T, Math.min(tmax, Tmax) * 0.95);
      let r = searchAngle(px, py, th, side, tgt, tmax);
      // Vollnut (enge, gekrümmte Nut): Die Suche dreht nur vom Material weg – biegt die Nut zur anderen Seite, endet
      // die Bahn nach wenigen Schritten und jedes Reststück würde einzeln eingestochen. Dann der Nut folgen.
      if (!r && tmax > Tmax) { r = slotStep(px, py, th, tmax); if (r) why.follow = (why.follow || 0) + 1; }
      if (!r) { why.nobest = (why.nobest || 0) + 1; break; }
      if (r.a > tmax) { why.over = (why.over || 0) + 1; break; }
      const a = crescent(px, py, r.qx, r.qy, true);
      debt = a >= minArea ? clamp(debt + T - a, -T, T) : 0;
      if (o.trace) o.trace.push([r.qx, r.qy, a, r.ang]);
      removed += a;
      px = r.qx; py = r.qy; th = r.ang;
      pts.push(px, py);
      if (px < bx0) bx0 = px; if (py < by0) by0 = py; if (px > bx1) bx1 = px; if (py > by1) by1 = py;
      if (a >= minArea) { lastCut = pts.length / 2 - 1; air = 0; }
      else { air += ds; if (air > maxAir) { why.air = (why.air || 0) + 1; break; } }
      if (remaining <= 0) break;
    }
    const n = Math.min(pts.length / 2, lastCut + 2);
    return { pts: pts.slice(0, n * 2), removed, bb: [bx0 - Re - 1, by0 - Re - 1, bx1 + Re + 1, by1 + Re + 1], endTheta: th };
  }

  // Materialkante rückwärts bis zu ihrem Anfang verfolgen (ohne Abtrag), damit der
  // Durchgang die ganze Kante in einem Zug abfährt. Liefert [x, y, theta] oder null.
  function traceBack(px, py, theta) {
    let x = px, y = py, th = theta + Math.PI;
    let cx = x, cy = y, cth = th, air = 0;
    const maxB = Math.ceil(4 * (nxe + nye) / ds);
    let travelled = 0;
    for (let s = 0; s < maxB; s++) {
      const r = searchAngle(x, y, th, -side, 0.5, Infinity);
      if (!r || r.a > T) break;
      x = r.qx; y = r.qy; th = r.ang; travelled += ds;
      if (r.contact) { cx = x; cy = y; cth = th; air = 0; }
      else { air += ds; if (air > 2 * ds) break; }
      if (travelled > 6 * ds && Math.hypot(x - px, y - py) < ds * 0.9) return null; // geschlossene Kante
    }
    x = cx; y = cy; th = cth;
    if (travelled < ds * 0.5) return null;
    // freien Startpunkt sicherstellen
    for (let w = 0; w < 6 && diskCount(x, y, Re, false, true); w++) {
      const nxp = x - Math.sin(th) * side * 0.5, nyp = y + Math.cos(th) * side * 0.5;
      if (!allowedE(nxp, nyp)) break;
      x = nxp; y = nyp;
    }
    if (diskCount(x, y, Re, false, true)) return null;
    return [x, y, th + Math.PI];
  }

  // --- Verbindungen ---
  function astar(from, to, maxLen) {
    const ci = (x, y) => Math.min(ncy - 1, Math.max(0, Math.floor(y / kc))) * ncx + Math.min(ncx - 1, Math.max(0, Math.floor(x / kc)));
    const s = ci(from[0], from[1]), t = ci(to[0], to[1]);
    if (s === t) return [from, to];
    const lo2 = freeLo * freeLo;
    const passable = (q) => q === s || q === t || (Ac[q] && D2c[q] >= lo2);
    const gS = new Float32Array(ncx * ncy).fill(Infinity);
    const prev = new Int32Array(ncx * ncy).fill(-1);
    const done = new Uint8Array(ncx * ncy);   // abgeschlossen (Heuristik ist konsistent): jede Zelle nur einmal ausbauen
    const tx = t % ncx, ty = (t / ncx) | 0;
    const heap = new MinHeap();
    gS[s] = 0; heap.push(s, 0);
    const maxC = maxLen / kc;
    let found = false;
    while (heap.size) {
      const q = heap.pop();
      if (done[q]) continue;
      done[q] = 1;
      if (q === t) { found = true; break; }
      const qx = q % ncx, qy = (q / ncx) | 0;
      if (gS[q] > maxC) continue;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const ax = qx + dx, ay = qy + dy;
        if (ax < 0 || ay < 0 || ax >= ncx || ay >= ncy) continue;
        const r = ay * ncx + ax;
        if (!passable(r)) continue;
        const ng = gS[q] + ((dx && dy) ? 1.4142 : 1);
        if (ng < gS[r] && ng + Math.hypot(ax - tx, ay - ty) <= maxC) { gS[r] = ng; prev[r] = q; heap.push(r, ng + Math.hypot(ax - tx, ay - ty)); }
      }
    }
    if (!found) return null;
    const cells = [];
    for (let q = t; q !== -1; q = prev[q]) cells.push(q);
    cells.reverse();
    const raw = [from];
    for (let c = 1; c < cells.length - 1; c++) raw.push([(cells[c] % ncx + 0.5) * kc, (((cells[c] / ncx) | 0) + 0.5) * kc]);
    raw.push(to);
    // Fadenziehen
    const res = [raw[0]];
    let i = 0;
    while (i < raw.length - 1) {
      let j = raw.length - 1;
      while (j > i + 1 && !segFree(raw[i][0], raw[i][1], raw[j][0], raw[j][1])) j--;
      if (j === i + 1 && !segFree(raw[i][0], raw[i][1], raw[j][0], raw[j][1])) return null;
      res.push(raw[j]); i = j;
    }
    return res;
  }
  function link(from, to) {
    if (!from) return;
    const d = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (d < 1e-6) return;
    // unten bleiben bis maxStayDown – oder weiter, solange der Weg unten kürzer ist als Abheben, Rüberfahren und
    // wieder Absenken (liftCost = geschätzter Weg hoch + runter, z. B. über ein hohes Bauteil)
    const budget = o.maxStayDown > 0 ? Math.max(o.maxStayDown, (d * k + (o.liftCost || 0)) * 0.9) / k : 0;
    if (d <= budget && segFree(from[0], from[1], to[0], to[1])) {
      segs.push({ type: 'link', mode: 'stay', pts: toFine([from[0], from[1], to[0], to[1]]) });
      return;
    }
    if (o.maxStayDown > 0) {
      const path = astar(from, to, budget);
      if (path) {
        let L = 0; for (let q = 1; q < path.length; q++) L += Math.hypot(path[q][0] - path[q - 1][0], path[q][1] - path[q - 1][1]);
        if (L <= budget) {
          const flat = []; for (const p of path) flat.push(p[0], p[1]);
          segs.push({ type: 'link', mode: 'stay', pts: toFine(flat) });
          return;
        }
      }
    }
    segs.push({ type: 'link', mode: 'lift', pts: toFine([from[0], from[1], to[0], to[1]]) });
  }
  function toFine(arr) { const r = new Float64Array(arr.length); for (let q = 0; q < arr.length; q++) r[q] = arr[q] * k; return r; }

  // --- Eintauchen (Helix / senkrecht) ---
  let DA = null;
  // Abstand (Feinzellen², quadriert) jeder Werkzeugmitte zum Rand des zulässigen Bereichs
  function distAllowed() {
    if (!DA) {
      const notA = new Uint8Array(nx * ny);
      for (let q = 0; q < nx * ny; q++) notA[q] = A[q] ? 0 : 1;
      DA = edt(notA, nx, ny);
    }
    return DA;
  }
  function findEntry(pos) {
    distAllowed();
    const rh = o.helixR, rmin = o.helixRMin;
    let bestFull = -1, bestFullD = Infinity, bestAny = -1, bestAnyV = 0;
    const stride = Math.max(1, Math.floor(k / 1));
    for (let je = 0; je < nye; je++) for (let ie = 0; ie < nxe; ie++) {
      if (!Me[je * nxe + ie]) continue;
      const fi = Math.min(nx - 1, ie * k + (k >> 1)), fj = Math.min(ny - 1, je * k + (k >> 1));
      const q = fj * nx + fi;
      if (!A[q]) continue;
      const da = Math.sqrt(DA[q]) - 1.5;
      if (da >= rh) {
        let dist = 0;
        if (pos) { const dx = ie + 0.5 - pos[0], dy = je + 0.5 - pos[1]; dist = dx * dx + dy * dy; }
        else dist = -da;
        if (dist < bestFullD) { bestFullD = dist; bestFull = q; }
      }
      if (da > bestAnyV) { bestAnyV = da; bestAny = q; }
    }
    void stride;
    if (bestFull >= 0) return { q: bestFull, r: rh };
    if (bestAny >= 0 && bestAnyV >= rmin) return { q: bestAny, r: bestAnyV };
    if (bestAny >= 0 && o.allowPlunge) return { q: bestAny, r: 0 };
    return null;
  }

  // --- Hauptschleife ---
  let pos = o.start ? [o.start[0] / k, o.start[1] / k] : null;
  let passes = 0, guard = 0;
  let deadE = null, cleanDe = null, cleanCount = 0;
  while (remaining > 0 && guard++ < 20000) {
    const c = findCandidate(pos);
    if (c >= 0) {
      const ic = c % ncx, jc = (c / ncx) | 0;
      let px = (ic + 0.5) * kc, py = (jc + 0.5) * kc;
      const g = gradTowardMaterial(ic, jc);
      if (!g || !allowedE(px, py) || diskCount(px, py, Re, false, true)) { deadC[c] = 1; continue; }
      // zum Material hin nachrücken, solange frei
      for (let w = 0; w < 8 * kc; w++) {
        const nxp = px + g[0] * 0.5, nyp = py + g[1] * 0.5;
        if (!allowedE(nxp, nyp) || diskCount(nxp, nyp, Re, false, true)) break;
        px = nxp; py = nyp;
      }
      let theta = Math.atan2(g[1], g[0]) + side * Math.PI / 2; // Material rechts (Gleichlauf)
      const tb = traceBack(px, py, theta);
      if (tb) { px = tb[0]; py = tb[1]; theta = tb[2]; }
      const mark = segs.length;
      link(pos, [px, py]);
      let r = runPass(px, py, theta, Tmax);
      if (o.slot && (r.pts.length < 4 || r.removed < T * 0.5)) {
        // zu eng für konstante Last: als Vollnut durchfräsen statt später einzeln einzustechen
        // (der verworfene Versuch hat höchstens einen Schritt abgetragen)
        r = runPass(px, py, theta, Tslot);
        if (r.pts.length >= 4) why.slot = (why.slot || 0) + 1;
      }
      if (r.pts.length < 4 || r.removed < T * 0.5) { segs.length = mark; deadC[c] = 1; continue; }
      segs.push({ type: 'cut', pts: toFine(r.pts) });
      pos = [r.pts[r.pts.length - 2], r.pts[r.pts.length - 1]];
      passes++;
      rebuildCoarse(r.bb);
      continue;
    }
    const e = findEntry(pos);
    if (e) {
      const fx = (e.q % nx) + 0.5, fy = ((e.q / nx) | 0) + 0.5;
      const cx = fx / k, cy = fy / k;
      const rE = e.r / k;
      if (e.r > 0) {
        const sx = cx + rE, sy = cy;
        link(pos, [sx, sy]);
        segs.push({ type: 'helix', cx: fx, cy: fy, r: e.r, dir: side });
        diskCount(cx, cy, rE + Re, true, false);
        rebuildCoarse([cx - rE - Re - 2, cy - rE - Re - 2, cx + rE + Re + 2, cy + rE + Re + 2]);
        const r = runPass(sx, sy, side * Math.PI / 2, o.slot ? Tslot : Tmax);
        if (r.pts.length >= 4) { segs.push({ type: 'cut', pts: toFine(r.pts) }); pos = [r.pts[r.pts.length - 2], r.pts[r.pts.length - 1]]; rebuildCoarse(r.bb); }
        else pos = [sx, sy];
      } else {
        link(pos, [cx, cy]);
        segs.push({ type: 'plunge', x: fx, y: fy });
        warnings.push('Senkrechtes Eintauchen nötig (zu wenig Platz für Helix).');
        diskCount(cx, cy, Re, true, false);
        rebuildCoarse([cx - Re - 2, cy - Re - 2, cx + Re + 2, cy + Re + 2]);
        pos = [cx, cy];
        if (o.slot) {
          // Vollnut: nach dem Einstechen gleich unten weiter durch die enge Stelle (Richtung mit dem meisten Material)
          let bestA = null, bestV = 0;
          for (let a = 0; a < 16; a++) {
            const ang = a * Math.PI / 8, qx = cx + ds * Math.cos(ang), qy = cy + ds * Math.sin(ang);
            if (!allowedE(qx, qy)) continue;
            const v = crescent(cx, cy, qx, qy, false);
            if (v > bestV) { bestV = v; bestA = ang; }
          }
          if (bestA !== null) {
            const r = runPass(cx, cy, bestA, Tslot);
            if (r.pts.length >= 4) { segs.push({ type: 'cut', pts: toFine(r.pts), slot: true }); pos = [r.pts[r.pts.length - 2], r.pts[r.pts.length - 1]]; rebuildCoarse(r.bb); why.slot = (why.slot || 0) + 1; }
          }
        }
      }
      passes++;
      continue;
    }
    // Aufräumen: Restmaterial, das nur mit Vollnut erreichbar ist
    if (!deadE) deadE = new Uint8Array(nxe * nye);
    // Abstandsfeld nur gelegentlich neu (Material nimmt nur ab -> alte Werte sind sicher)
    if (!cleanDe || cleanCount++ % 25 === 0) cleanDe = edt(Me, nxe, nye);
    const De = cleanDe;
    let bq = -1, bd = Infinity;
    const lim = (Re + 0.3) * (Re + 0.3);
    for (let q = 0; q < nxe * nye; q++) {
      if (Me[q] || deadE[q] || De[q] > lim) continue;
      const ie = q % nxe, je = (q / nxe) | 0;
      if (!allowedE(ie + 0.5, je + 0.5)) continue;
      let dist = 0;
      if (pos) { const dx = ie + 0.5 - pos[0], dy = je + 0.5 - pos[1]; dist = dx * dx + dy * dy; }
      if (dist < bd) { bd = dist; bq = q; }
    }
    if (bq < 0) break;
    deadE[bq] = 1;
    const ie = bq % nxe, je = (bq / nxe) | 0;
    // Richtung: zum nächsten Material
    let tgx = 0, tgy = 0;
    {
      const at = (a, b) => De[Math.min(nye - 1, Math.max(0, b)) * nxe + Math.min(nxe - 1, Math.max(0, a))];
      tgx = -(Math.sqrt(at(ie + 1, je)) - Math.sqrt(at(ie - 1, je)));
      tgy = -(Math.sqrt(at(ie, je + 1)) - Math.sqrt(at(ie, je - 1)));
    }
    const theta = Math.atan2(tgy, tgx) + side * Math.PI / 2;
    const before = remaining;
    // Startpunkt liegt evtl. schon im Material-Eingriff: vorhandenes Material zuerst in einem Eintauchschritt
    const sx = ie + 0.5, sy = je + 0.5;
    const mark = segs.length;
    link(pos, [sx, sy]);
    const r = runPass(sx, sy, theta, Tslot);
    // Vollnut-Modus: winzige Stückchen (ein, zwei Schritte) nicht einzeln anfahren – jedes hieße Abheben
    // und Eintauchen. Solche Splitter an den Wänden nimmt der Wandumlauf der Ebene in einem Zug mit.
    if (o.slot && r.pts.length < 8 && before - remaining < 2 * T) { segs.length = mark; why.tiny = (why.tiny || 0) + 1; continue; }
    if (before - remaining > 0) {
      if (r.pts.length >= 4) {
        segs.push({ type: 'cut', pts: toFine(r.pts), slot: true });
        pos = [r.pts[r.pts.length - 2], r.pts[r.pts.length - 1]];
      } else {
        segs.push({ type: 'plunge', x: sx * k, y: sy * k });
        pos = [sx, sy];
      }
      rebuildCoarse(r.bb);
    } else segs.length = mark;
  }
  return { segs, warnings, k, passes, why, params: { k, Re, ds, T, Tmax }, remainingCells: Math.max(0, remaining) * k * k, initialCells: initialRemaining * k * k };
}

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

export class MinHeap {
  constructor() { this.k = []; this.p = []; }
  get size() { return this.k.length; }
  push(key, pr) {
    const k = this.k, p = this.p;
    let i = k.length; k.push(key); p.push(pr);
    while (i > 0) {
      const par = (i - 1) >> 1;
      if (p[par] <= pr) break;
      k[i] = k[par]; p[i] = p[par]; i = par;
    }
    k[i] = key; p[i] = pr;
  }
  pop() {
    const k = this.k, p = this.p;
    const top = k[0];
    const lk = k.pop(), lp = p.pop();
    if (k.length) {
      let i = 0; const n = k.length;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && p[c + 1] < p[c]) c++;
        if (p[c] >= lp) break;
        k[i] = k[c]; p[i] = p[c]; i = c;
      }
      k[i] = lk; p[i] = lp;
    }
    return top;
  }
}
