// 4-Achs Adaptiv (abgewickelt): je Schicht (Radius z) wird der Mantel flach abgewickelt – x bleibt, v = ρ · A – und
// darauf läuft das normale adaptive Ausräumen mit gleichbleibender Umschlingung (ops.js). Danach wird die Bahn wieder
// um A gewickelt. Bewährtes Vorgehen (Fusion 360 „Wrap“ bei 2D-Adaptiv, Mastercam „Achsersetzung“), hier Schicht für
// Schicht auf dem Radius der Schicht – so passt es für jedes Drehteil (Welle, Laufrad, Nocken …).
//
// - Maßstab je Schicht: ρ = Oberkante der Schicht. Dort stimmt die Umschlingung genau; weiter innen ist der Fräser im
//   abgewickelten Bild breiter als gerechnet – er nimmt dort mehr mit, die Last wird aber nie größer als eingestellt.
// - Schichten: tief (Zustelltiefe), dazwischen Stufen (feine Zustellung) nur dort, wo die tiefere Schicht nicht hinkam;
//   dünnere Schichten mit gleichem Spanquerschnitt (breiter, Vorschub nach Spanausdünnung). Zum Schluss eine Bahn auf
//   Modell + Aufmaß (Ausgleichslauf), auf Wunsch ein eigener Schlichtlauf mit eigenem Aufmaß.
// - Naht bei 360°: Die Werkzeugmitte bleibt vor der Naht, das Material dahinter gilt als Wand (so, wie es ist); den
//   schmalen Streifen an der Naht nimmt ein zweiter Durchgang mit um 180° versetzter Naht.
// - Material über der Schicht (von oben nicht erreichbar) ist Hindernis: gesperrt ist jede Werkzeugmitte, deren Streifen
//   es berühren würde (gleiche Regel wie die Rohteil-Karte).
// - Zum Schluss läuft jede Bewegung gegen die Rohteil-Karte (wie die Prüfung): Eilgang mit Materialkontakt wird
//   angehoben bzw. zum Eintauchen/Schnitt mit Vorschub; Verbindungen dürfen wie im 3-Achs-Kern nur tangential streifen.

import { NEG, Grid, edt } from './grid.js';
import { MOVE, STRIDE } from './toolpath.js';
import { ToolBody, toolBodyParts, erodedProfile, grownProf, roughRotary, chuckFloor } from './rotary.js';
import { stepLevels } from './ops.js';

const TAU = Math.PI * 2;
// Spanausdünnung: mittlere Spandicke bei seitlicher Zustellung ae (Anteil am Ø) im Verhältnis zum Vollschnitt
export const chipThin = (q) => (q >= 0.5 ? 1 : 2 * Math.sqrt(Math.max(1e-4, q * (1 - q))));
const flatProf = (R, flute) => ({ kind: 'flat', R, p: () => 0, isFlat: true, flute });

const _cosA = new Float64Array(360), _sinA = new Float64Array(360);
for (let k = 0; k < 360; k++) { const a = k * TAU / 360; _cosA[k] = Math.cos(a); _sinA[k] = Math.sin(a); }

// Spannmutter/Schaft (Teil b, Unterkante zN) gegen den Rohteil-Stand: je Rasterspalte x und A-Schritt (1°) die höchste
// Materialstelle im Streifen unter dem Teil. Gesperrt, wo sie über zN reicht (vorsichtig: beide Nachbarwinkel).
function bodyTops(work, b, xs) {
  const nth = work.nth, dth = work.dth, M = work.R, nA = 360, dA = TAU / nA;
  const cos0 = work.cos0, sin0 = work.sin0;
  const Rb = b.prof.R, slack = work.r0 * dA / 2 + 0.05, w = Rb + slack, gw = 0.5;
  const xg0 = xs[0] - Rb - gw, xg1 = xs[xs.length - 1] + Rb + gw, ng = Math.max(1, Math.ceil((xg1 - xg0) / gw));
  const H = new Float32Array(ng * nA).fill(NEG), Rg = new Float32Array(nth);
  for (let g = 0; g < ng; g++) {
    const xa = xg0 + g * gw, i0 = Math.max(0, Math.floor((xa - work.x0) / work.dx)), i1 = Math.min(work.nx - 1, Math.floor((xa + gw - work.x0) / work.dx));
    if (i0 > i1) continue;
    Rg.fill(0);
    for (let i = i0; i <= i1; i++) { const base = i * nth; for (let j = 0; j < nth; j++) if (M[base + j] > Rg[j]) Rg[j] = M[base + j]; }
    const gBase = g * nA;
    for (let j = 0; j < nth; j++) {
      const r = Rg[j]; if (r <= 0) continue;
      const c0 = cos0[j], s0 = sin0[j];
      const da = r <= w ? Math.PI : Math.asin(w / r), aMid = Math.PI / 2 - (j + 0.5) * dth;
      const k0 = Math.floor((aMid - da) / dA), k1 = Math.min(k0 + nA - 1, Math.ceil((aMid + da) / dA));
      for (let kk = k0; kk <= k1; kk++) {
        const k = ((kk % nA) + nA) % nA, gk = gBase + k;
        if (r <= H[gk]) continue;
        const y = r * (c0 * _cosA[k] - s0 * _sinA[k]);
        if (Math.abs(y) <= w) { const zz = r * (s0 * _cosA[k] + c0 * _sinA[k]); if (zz > H[gk]) H[gk] = zz; }
      }
    }
  }
  // je Spalte: Maximum über die Gruppen, die die Mutter überdeckt
  const out = new Float32Array(xs.length * nA).fill(NEG);
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i], iBase = i * nA;
    const g0 = Math.max(0, Math.floor((x - Rb - gw - xg0) / gw)), g1 = Math.min(ng - 1, Math.floor((x + Rb + gw - xg0) / gw));
    for (let g = g0; g <= g1; g++) { const gBase = g * nA; for (let k = 0; k < nA; k++) { const v = H[gBase + k]; if (v > out[iBase + k]) out[iBase + k] = v; } }
  }
  return { top: out, nA, dA };
}

// Modell-Außenradius je Strahl (x-Scheibe, Teilwinkel) im Raster der Rohteil-Karte: Dreiecke dicht abgetastet. Dient
// dazu, Restmaterial vom Modell selbst zu unterscheiden (Einfahren neben einer Schaufel: die Schaufel ist kein Rest).
function modelRays(pos, map) {
  const nth = map.nth, dth = map.dth, out = new Float32Array(map.nx * nth);
  for (let t = 0; t < pos.length; t += 9) {
    const ax = pos[t], ay = pos[t + 1], az = pos[t + 2], bx = pos[t + 3], by = pos[t + 4], bz = pos[t + 5], cx = pos[t + 6], cy = pos[t + 7], cz = pos[t + 8];
    const L = Math.max(Math.hypot(bx - ax, by - ay, bz - az), Math.hypot(cx - bx, cy - by, cz - bz), Math.hypot(ax - cx, ay - cy, az - cz));
    const n = Math.max(1, Math.ceil(L / 0.05));
    for (let i = 0; i <= n; i++) for (let j = 0; i + j <= n; j++) {
      const u = i / n, v = j / n, w = 1 - u - v;
      const x = ax * w + bx * u + cx * v, y = ay * w + by * u + cy * v, z = az * w + bz * u + cz * v;
      const si = Math.floor((x - map.x0) / map.dx); if (si < 0 || si >= map.nx) continue;
      const th = Math.atan2(z, y), k = ((Math.floor(th / dth) % nth) + nth) % nth, r = Math.hypot(y, z), q = si * nth + k;
      if (r > out[q]) out[q] = r;
    }
  }
  return out;
}

// Bewegungen ab Index from auf der Rohteil-Karte abfahren (gleiche Abtastung wie RadMap.run, also wie die Prüfung) und
// dabei sicher machen: Überfahrt (abgehoben) mit Materialkontakt -> ganz hoch auf Sicherheitshöhe; Eilgang hinunter mit
// Kontakt -> Eilgang bis knapp darüber, Rest Eintauchen mit Vorschub; Eilgang oder Verbindung auf der Schicht mit
// Kontakt -> Schnitt. Schaft und Spannmutter werden gezählt. M, A, F (Vorschub-Faktor je Bewegung) werden ersetzt.
function runFix(work, M, A, F, from, prof, parts, feedOf, zLevel, safeZ, hop = [0.2], linkFeed = 3000, graze = 0.1) {
  const r0 = work.r0, lin = Math.max(0.05, Math.min(0.2, prof.R * 0.3)), body = parts.slice(1), slim = erodedProfile(prof, graze);
  let fixed = 0, raised = 0, hopped = 0, holder = 0, holderAt = null;
  const oM = [], oA = [], oF = [];
  let px = M[from * STRIDE + 1], py = M[from * STRIDE + 2], pz = M[from * STRIDE + 3], pa = A[from];
  if (from > 0) { const o = (from - 1) * STRIDE; px = M[o + 1]; py = M[o + 2]; pz = M[o + 3]; pa = A[from - 1]; }
  const bodyHit = (xs, ys, zs, as) => { for (const pt of body) if (zs + pt.lift < r0 && work.stamp(pt.prof, xs, ys, zs + pt.lift, as, true)) return true; return false; };
  const seg = (x, y, z, a, zA) => {
    const L = Math.hypot(x - px, y - py, z - zA), rr = Math.max(Math.hypot(py, zA), Math.hypot(y, z), 1), da = (a - pa) * Math.PI / 180;
    const n = Math.max(1, Math.ceil(L / lin), Math.ceil(Math.abs(da) * rr / lin));
    return { n, at: (s) => { const u = s / n; return [px + (x - px) * u, py + (y - py) * u, zA + (z - zA) * u, (pa + (a - pa) * u) * Math.PI / 180]; } };
  };
  // eine Bewegung abfahren (Abtrag + Zählung Schaft/Mutter) und ausgeben
  const emit = (t, x, y, z, f, a, sc) => {
    const sg = seg(x, y, z, a, pz);
    for (let s = 1; s <= sg.n; s++) {
      const [xs, ys, zs, as] = sg.at(s);
      for (const pt of body) { if (zs + pt.lift >= r0) continue; const c = work.stamp(pt.prof, xs, ys, zs + pt.lift, as, true); if (c) { holder += c; if (!holderAt) holderAt = [xs, ys, zs, as * 180 / Math.PI, oA.length]; } }
      if (zs < r0) work.stamp(prof, xs, ys, zs, as);
    }
    oM.push(t, x, y, z, f); oA.push(a); oF.push(sc);
    px = x; py = y; pz = z; pa = a;
  };
  for (let k = from; k < A.length; k++) {
    const o = k * STRIDE, t = M[o], x = M[o + 1], y = M[o + 2], z = M[o + 3], f = M[o + 4], a = A[k], sc = F[k];
    if ((t === MOVE.RAPID || t === MOVE.LINK) && Math.min(pz, z) < r0) {
      const sg = seg(x, y, z, a, pz), transit = t === MOVE.RAPID && Math.abs(z - pz) < 1e-9 && z > zLevel + 0.01;
      let hit = -1;
      for (let s = 1; s <= sg.n && hit < 0; s++) { const [xs, ys, zs, as] = sg.at(s); if ((zs < r0 && work.stamp(prof, xs, ys, zs, as, true)) || (transit && bodyHit(xs, ys, zs, as))) hit = s; }
      // Verbindung auf der Schicht, die nur tangential streift (ein um ½ Zelle kleinerer Fräser ist frei): bleibt
      // Verbindung – wie im 3-Achs-Kern (die Wand ist dort schon auf Maß, das ist kein Schnitt)
      if (hit >= 0 && t === MOVE.LINK && Math.abs(z - pz) < 1e-6) {
        let graze = true;
        for (let s = 1; s <= sg.n && graze; s++) { const [xs, ys, zs, as] = sg.at(s); if (zs < r0 && work.stamp(slim, xs, ys, zs, as, true)) graze = false; }
        if (graze) hit = -1;
      }
      if (hit >= 0) {
        const down = z < pz - 1e-6 && Math.hypot(x - px, y - py) < 1e-6 && Math.abs(a - pa) < 1e-6;
        if (transit && oM.length && oM[oM.length - STRIDE] === MOVE.RAPID) {
          // Überfahrt streift Material: vorige Bewegung (hoch) bis Sicherheitshöhe, dort hinüber
          oM[oM.length - STRIDE + 3] = safeZ; pz = safeZ; raised++;
          emit(MOVE.RAPID, x, y, safeZ, 0, a, sc);
          continue;
        }
        // Verbindung auf der Schicht berührt nur Rippen bzw. schmale Grate an Bahnrändern: angehoben hinüber (erst um die
        // Rippenhöhe, sonst bis über die Schicht-Oberkante) und am Ziel wieder absetzen – nur den Teil mit Kontakt im
        // Eintauchvorschub. Nur wenn auch das Material trifft: Schnitt mit Vorschub.
        if (!down && !transit && Math.abs(z - pz) < 1e-6) {
          let done = false;
          for (const dz of hop) {
            const zh = z + dz, sx = seg(x, y, zh, a, zh);
            let ok = true;
            for (let s2 = 1; s2 <= sx.n && ok; s2++) { const [xs, ys, zs, as] = sx.at(s2); if (zs < r0 && work.stamp(prof, xs, ys, zs, as, true)) ok = false; }
            if (!ok) continue;
            emit(MOVE.LINK, px, py, zh, linkFeed, pa, 1);
            emit(MOVE.LINK, x, y, zh, linkFeed * sc, a, sc);
            const sd2 = seg(x, y, z, a, zh); let c2 = -1;
            for (let s2 = 1; s2 <= sd2.n && c2 < 0; s2++) { const [xs, ys, zs, as] = sd2.at(s2); if (work.stamp(prof, xs, ys, zs, as, true)) c2 = s2; }
            if (c2 < 0) emit(MOVE.LINK, x, y, z, linkFeed, a, sc);
            else { const zc = sd2.at(c2 - 1)[2] + 0.1; if (zc < zh - 0.02 && zc > z) emit(MOVE.LINK, x, y, zc, linkFeed, a, sc); emit(MOVE.PLUNGE, x, y, z, feedOf(k, 'plunge'), a, sc); }
            hopped++; done = true; break;
          }
          if (done) continue;
        }
        fixed++;
        if (down) {
          // im Eilgang bis 0,5 mm über die erste Berührung, dann eintauchen
          const zc = sg.at(Math.max(0, hit - 1))[2] + 0.5;
          if (zc < pz - 0.05 && zc > z) emit(MOVE.RAPID, x, y, zc, 0, a, sc);
          emit(MOVE.PLUNGE, x, y, z, feedOf(k, 'plunge'), a, sc);
        } else emit(MOVE.CUT, x, y, z, feedOf(k, 'feed'), a, sc);
        continue;
      }
    }
    emit(t, x, y, z, f, a, sc);
  }
  M.length = from * STRIDE; A.length = from; F.length = from;
  for (let i = 0; i < oM.length; i++) M.push(oM[i]);
  for (let i = 0; i < oA.length; i++) { A.push(oA[i]); F.push(oF[i]); }
  return { fixed, raised, hopped, holder, holderAt };
}

// env: { pos (Teil auf der Achse), map (Rohteil-Karte, wird nicht verändert), tool, holderD, h (Raster) }
// op: Adaptiv-Werte (optimalLoad, stepdown, fineStep, finalPass, stockRadial, stockAxial, Vorschübe, Helix …) und
// Bereich xFrom/xTo (ganzer Fräser bleibt innerhalb), rMin (tiefste Stelle als Radius)
export async function roughRotaryAdaptive(env, op, prof, computeOperation, cb = {}) {
  const { pos, map } = env, r0 = map.r0, R = prof.R, warnings = [];
  const h = Math.max(0.05, Math.min(0.5, +env.h || 0.2));
  const parts = toolBodyParts(prof, env.tool, env.holderD), body = parts.slice(1);
  const sr = Math.max(0, +op.stockRadial || 0), sa = Math.max(0, +op.stockAxial || 0);
  const sd = Math.max(0.1, Math.min(+op.stepdown || prof.flute, prof.flute || Infinity));
  if (+op.stepdown > prof.flute + 1e-6) warnings.push(`Zustelltiefe auf Schneidenlänge ${prof.flute} mm begrenzt.`);
  const fine = Math.max(0, +op.fineStep || 0);
  const xa = +op.xFrom + R, xb = +op.xTo - R, rMin = Math.max(0, +op.rMin || 0), chuckF = chuckFloor(env, prof);
  // linker Rand (automatischer Bereich): Werkzeugmitte darf um overL weiter nach links – das Raster setzt die Mitten
  // sonst bis zu eine Zelle rechts vom Rand, und an der stehenden Rohteilwand bliebe eine schmale Lippe
  const overL = Math.max(0, +op.overL || 0), xaL = xa - overL;
  const safeZ = r0 + Math.max(0.5, +op.retract || 5);
  const empty = (w) => ({ moves: new Float64Array(0), A: new Float64Array(0), warnings: [w], layers: 0 });
  if (!(xb > xa)) return empty('Bereich schmaler als der Fräser – nichts zu fräsen.');
  let rOut = 0; for (let i = 0; i < pos.length; i += 3) rOut = Math.max(rOut, Math.hypot(pos[i + 1], pos[i + 2]));

  // 1. Exaktes Absenken auf einem Gitter (x, A): Spitze so tief, wie Modell + Aufmaß es zulassen. Werkzeug um das
  //    Aufmaß und die halbe Gitterdiagonale vergrößert – so gilt das Aufmaß auch zwischen den Gitterpunkten.
  const nxL = Math.max(2, Math.ceil((xb - xaL) / (0.5 * h)) + 1), dxL = (xb - xaL) / (nxL - 1);
  const nAL = Math.max(90, Math.ceil(TAU * Math.max(rOut, 1) / (0.75 * h))), daL = TAU / nAL;
  const delta = 0.5 * Math.hypot(dxL, Math.max(rOut, 1) * daL) + 0.01;
  const qParts = [{ prof: { ...grownProf(prof, sr + delta), flute: prof.flute }, lift: 0 }];
  for (const b of body) if (b.lift < (prof.flute || 0) + 1e-6) qParts.push({ prof: flatProf(b.prof.R + sr + delta, 1e9), lift: b.lift });   // dickerer Schaft
  const tb = new ToolBody(pos, qParts);
  const Z = new Float32Array(nAL * nxL);
  for (let j = 0; j < nAL; j++) {
    if (j % 40 === 0) { cb.progress?.(0.25 * j / nAL, `Modell abtasten: ${Math.round(100 * j / nAL)} %`); await null; }
    const aDeg = j * daL * 180 / Math.PI;
    for (let i = 0; i < nxL; i++) { const v = tb.drop(aDeg, xaL + i * dxL, 0); Z[j * nxL + i] = v > NEG / 2 ? v + sa : NEG; }
  }
  let zLow = Infinity; for (const v of Z) if (v > NEG / 2 && v < zLow) zLow = v;
  if (!isFinite(zLow)) zLow = 0;
  zLow = Math.max(rMin, zLow);
  // CL einer Zelle: höchster Gitterwert in ihrem Bereich (x ± h/2, A ± halbe Zellbreite)
  const clAt = (x, aRad, haRad) => {
    const i0 = Math.max(0, Math.floor((x - h / 2 - xaL) / dxL)), i1 = Math.min(nxL - 1, Math.ceil((x + h / 2 - xaL) / dxL));
    const j0 = Math.floor((aRad - haRad) / daL), j1 = Math.ceil((aRad + haRad) / daL);
    let m = NEG;
    for (let jj = j0; jj <= j1; jj++) { const j = ((jj % nAL) + nAL) % nAL, o = j * nxL; for (let i = i0; i <= i1; i++) if (Z[o + i] > m) m = Z[o + i]; }
    return m;
  };

  // 2. Schichten: Hauptschichten im Abstand der Zustelltiefe; dazwischen (fein) nur die Stufen an schrägen Flächen
  const work = map.clone();
  const iR0 = Math.max(0, Math.floor((+op.xFrom - work.x0) / work.dx)), iR1 = Math.min(work.nx - 1, Math.floor((+op.xTo - work.x0) / work.dx));
  let top = 0; for (let i = iR0; i <= iR1; i++) for (let j = 0; j < work.nth; j++) top = Math.max(top, work.R[i * work.nth + j]);
  if (!(top > zLow + 0.05)) return empty('Kein Material im Bereich – nichts zu tun.');
  const seq = [];
  { let prev = top;
    for (const z of stepLevels(top, zLow, sd)) {
      seq.push({ z, ref: prev, main: true });
      if (fine > 0) for (let zf = prev - fine; zf > z + 0.1; zf -= fine) seq.push({ z: zf, ref: zf + fine, main: false });
      prev = z;
    } }

  const out = [], outA = [], scale = [];
  let levelFeed = +op.feed || 500;
  const feedOf = (k, kind) => (kind === 'plunge' ? +op.plunge || 150 : levelFeed) * scale[k];   // k: Index vor dem Ersetzen (scale gilt dort noch)
  let fixedTotal = 0, raisedTotal = 0, hoppedTotal = 0, holderTotal = 0, holderAt = null, levelsDone = 0, planned = 0;
  const negCache = new Map(), btCache = new Map();
  const colV = new Float32Array( work.nth ), colMR = new Float32Array( work.nth ), colOb = new Float32Array( work.nth ), colSolid = new Uint8Array( work.nth );
  // Eine abgewickelte Schicht planen und anhängen. Naht bei A = a0: Die Werkzeugmitte bleibt eine Fräserbreite (+ h)
  // davor, das Material hinter der Naht gilt als Wand – im Bild steht es so, wie es wirklich ist.
  const nth = work.nth, dth = work.dth, W = work.R, WG0 = work.G0, WG1 = work.G1, MR = modelRays(pos, work);
  const runLevel = async (L, a0, f0, f1, label) => {
    const z = L.z, rho = Math.max(L.ref, z + 0.05);
    const ov = R + 3 * h, C = TAU * rho;
    const gx0 = +op.xFrom - overL - R - 2 * h, gx1 = +op.xTo + 2 * h, vBase = rho * a0 - ov;
    const nxg = Math.max(2, Math.ceil((gx1 - gx0) / h)), nyg = Math.max(2, Math.ceil((C + 2 * ov) / h)), n = nxg * nyg;
    const grid = new Grid(gx0, vBase, h, nxg, nyg);
    const ha = h / (2 * rho);
    // Rippen: Der radial stehende Fräser schneidet mit ebener Stirn – am Rand seines Kreises bleibt auf kleinem Radius
    // ein Grat bis z · (1/cos φ − 1) stehen. Das ist kein Restmaterial (kein neuer Durchgang dafür).
    const ridge = 0.05 + z * (1 / Math.cos(Math.min(1.2, Math.asin(Math.min(1, R / rho)))) - 1);
    // Rohteil-Stand je Zelle (größter Radius im Zellbereich), dazu Modell-Außenradius (Hc): Material, das nur das Modell selbst ist, zählt beim Einfahren nicht als Rest.
    // Strahl mit Lücke, dessen Spitze ganz über der Schicht liegt: für die Schicht zählt der Sockel (G0); die Spitze ist
    // Hindernis ab ihrer Unterkante. Hindernis-Radius je Zelle (Ob): tiefste Stelle von Material über ρ + 0,1.
    const S = new Float32Array(n).fill(NEG), Hc = new Float32Array(n).fill(NEG), Ob = new Float32Array(n).fill(Infinity), solidOb = new Uint8Array(n);
    const oTop = rho + 0.1;
    const jT0 = new Int32Array(nyg), jT1 = new Int32Array(nyg);
    for (let j = 0; j < nyg; j++) {
      const th = Math.PI / 2 - grid.cy(j) / rho;
      jT0[j] = Math.floor((th - ha) / dth - 0.5);
      jT1[j] = Math.ceil((th + ha) / dth - 0.5);
    }
    let hasStock = 0;
    for (let i = 0; i < nxg; i++) {
      const x = grid.cx(i), s0 = Math.max(0, Math.floor((x - h / 2 - work.x0) / work.dx)), s1 = Math.min(work.nx - 1, Math.floor((x + h / 2 - work.x0) / work.dx));
      if (s0 > s1) continue;
      colV.fill(NEG); colMR.fill(0); colOb.fill(Infinity); colSolid.fill(0);
      for (let s = s0; s <= s1; s++) {
        const o = s * nth;
        for (let k = 0; k < nth; k++) {
          const q = o + k, r = W[q], g0 = WG0[q], g1 = WG1[q], gap = g1 > g0 && g1 > oTop;
          const v = gap ? g0 : r; if (v > colV[k]) colV[k] = v;
          if (MR[q] > colMR[k]) colMR[k] = MR[q];
          if (r > oTop) { const lo = gap ? g1 : oTop; if (lo < colOb[k]) colOb[k] = lo; if (!gap) colSolid[k] = 1; }
        }
      }
      for (let j = 0; j < nyg; j++) {
        const t0 = jT0[j], t1 = jT1[j];
        let m = NEG, mr = 0, ob = Infinity, solid = 0;
        for (let tt = t0; tt <= t1; tt++) {
          const k = ((tt % nth) + nth) % nth;
          if (colV[k] > m) m = colV[k];
          if (colMR[k] > mr) mr = colMR[k];
          if (colOb[k] < ob) ob = colOb[k];
          if (colSolid[k]) solid = 1;
        }
        const q = j * nxg + i; S[q] = m; if (mr > 0) Hc[q] = mr; Ob[q] = ob; solidOb[q] = solid;
        if (m > z + ridge) hasStock = 1;
      }
    }
    if (!hasStock) return;
    // Werkzeug-Höhenkarte: Modell (exakt); Mitte nur im Bereich und diesseits der Naht
    const BIG = safeZ;
    const CL = new Float32Array(n).fill(BIG);
    const chZ = new Float32Array(nxg); for (let i = 0; i < nxg; i++) chZ[i] = chuckF(grid.cx(i));   // Futter: Teile über die Futterseite bleiben außen
    const seamGap = rho * Math.asin(Math.min(1, R / rho)) + h;
    const vA = rho * a0 + seamGap, vB = rho * (a0 + TAU) - seamGap;
    for (let j = 0; j < nyg; j++) {
      const v = grid.cy(j); if (v < vA || v > vB) continue;
      for (let i = 0; i < nxg; i++) { const x = grid.cx(i); if (x < xaL || x > xb) continue; const c = clAt(x, v / rho, ha), lo = Math.max(rMin, chZ[i]); CL[j * nxg + i] = c > NEG / 2 ? Math.max(c, lo) : lo; }
    }
    // Schaft/Spannmutter über dem Rohteil-Stand
    for (let bi = 0; bi < body.length; bi++) {
      const b = body[bi], zN = z + b.lift; if (zN >= top) continue;
      const ck = `${bi}:${nxg}:${work.deep}`;
      let bt = btCache.get(ck);
      if (!bt) {
        const xs = Array.from({ length: nxg }, (_, i) => grid.cx(i));
        bt = bodyTops(work, b, xs);
        btCache.set(ck, bt);
      }
      for (let j = 0; j < nyg; j++) {
        const a = grid.cy(j) / rho, k0 = Math.floor(a / bt.dA), k1 = k0 + 1, m0 = ((k0 % bt.nA) + bt.nA) % bt.nA, m1 = ((k1 % bt.nA) + bt.nA) % bt.nA;
        for (let i = 0; i < nxg; i++) { const q = j * nxg + i; if (CL[q] >= BIG) continue; if (Math.max(bt.top[i * bt.nA + m0], bt.top[i * bt.nA + m1]) > zN - 0.05) CL[q] = BIG; }
      }
    }
    // Material über der Schicht-Oberkante (Reste, die von oben nicht erreichbar waren): Hindernis. Gesperrt ist jede
    // Werkzeugmitte, deren Streifen (|y| ≤ Fräserbreite an dieser x-Stelle) die tiefste Stelle dieses Materials (Ob)
    // berühren würde – dieselbe Regel wie die Rohteil-Karte. Eine hoch liegende Spitze (Lücke darunter) sperrt nur
    // wenig: Auf großem Radius ist der Fräser im abgewickelten Bild schmal.
    let noMat = null;
    { let any = 0; for (let q = 0; q < n; q++) if (Ob[q] < Infinity) { any = 1; break; }
      if (any) {
        noMat = solidOb;
        const free = new Uint8Array(n); for (let q = 0; q < n; q++) free[q] = Ob[q] < Infinity ? 0 : 1;
        const dF = edt(free, nxg, nyg), near = (R / h + 2) ** 2, rx = Math.ceil(R / h + 0.5);
        for (let j = 0; j < nyg; j++) for (let i = 0; i < nxg; i++) {
          const q = j * nxg + i; if (Ob[q] === Infinity || dF[q] > near) continue;
          const So = Ob[q];
          for (let di = -rx; di <= rx; di++) {
            const ii = i + di; if (ii < 0 || ii >= nxg) continue;
            const ax = Math.max(0, Math.abs(di) * h - 0.5 * h); if (ax > R) continue;
            const w = Math.sqrt(R * R - ax * ax) + 0.5 * h, dv = rho * Math.asin(Math.min(1, w / So)) + 0.75 * h, rj = Math.ceil(dv / h);
            for (let dj = -rj; dj <= rj; dj++) { const jj = j + dj; if (jj < 0 || jj >= nyg) continue; CL[jj * nxg + ii] = BIG; }
          }
        }
      } }
    let allowed = 0; for (let q = 0; q < n; q++) if (CL[q] <= z + 1e-4) allowed++;
    if (!allowed) return;
    let neg = negCache.get(n); if (!neg) { neg = new Float32Array(n).fill(NEG); negCache.clear(); negCache.set(n, neg); }
    const ctx = { grid, Hc, Hk: neg, CL, noMat, exactEnter: true, meshPos: new Float32Array(0), stock: { type: 'box', xmin: gx0, xmax: gx1, ymin: vBase, ymax: vBase + nyg * h, zmin: 0, zmax: rho },
      modelBox: { xmin: gx0, xmax: gx1, ymin: vBase, ymax: vBase + nyg * h, zmin: 0, zmax: r0 }, machine: env.machine || { rapidFeed: 3000 }, solveAdaptive: env.solveAdaptive };
    // dünnere Schicht (Stufen, letzte Schicht): gleicher Spanquerschnitt (ae · ap) und gleiche Spandicke – also breiter
    // schneiden (höchstens halber Ø) und den Vorschub nach der Spanausdünnung anpassen
    const D = 2 * R, load0 = Math.max(0.01, +op.optimalLoad || 0.1 * D), t = Math.max(0.05, rho - z);
    const load = Math.max(load0, Math.min(0.5 * D, load0 * sd / t)), feed = (+op.feed || 500) * chipThin(load0 / D) / chipThin(load / D);
    const sop = Object.assign({}, op, { type: 'adaptive', finish: false, rough: true, topMode: 'stock', bottomMode: 'value', bottom: z, stepdown: Math.max(0.01, rho - z), optimalLoad: load, feed,
      stockRadial: 0, stockAxial: 0, flatDetect: false, minHeight: ridge, minThickness: 0, liftLimit: false, evenStepdown: false,
      boundary: { shapes: [], faces: [], facesEx: [], containment: 'inside', offset: 0 } });
    levelFeed = feed;
    const res = await computeOperation(ctx, sop, env.tool, S, { progress: (f, t) => cb.progress?.(f0 + (f1 - f0) * f, `${label}: ${t}`) });
    for (const w of res.warnings || []) if (!/Kein Material im Bereich|Rechengenauigkeit|Zustelltiefe auf|nicht erreichbar|passt dort nicht/.test(w) && !warnings.includes(w)) warnings.push(w);
    const m = res.moves; if (!m.length) return;
    // zurückwickeln: (x, v, z) -> (x, 0, z) bei A = v / ρ; A so verschieben, dass der Weg vom vorigen Ende kurz ist
    const prevA = outA.length ? outA[outA.length - 1] : 0;
    const aFirst = m[2] / rho * 180 / Math.PI, shift = Math.round((prevA - aFirst) / 360) * 360;
    if (out.length) {
      const e = out.length - STRIDE;
      if (out[e + 3] < safeZ - 1e-6) { out.push(MOVE.RAPID, out[e + 1], 0, safeZ, 0); outA.push(prevA); scale.push(1); }
    }
    const from = outA.length;
    let qx = m[1], qv = m[2], qz = m[3];
    for (let o = 0; o < m.length; o += STRIDE) {
      const t = m[o], x = m[o + 1], v = m[o + 2], zz = m[o + 3], f = m[o + 4], aDeg = v / rho * 180 / Math.PI + shift;
      // Vorschub: Geplant ist f auf dem Radius ρ (abgewickelt). Die Steuerung rechnet am Werkzeug (Spitze, Radius z) –
      // so umrechnen, dass jede Bewegung genauso lange dauert wie geplant.
      const dPl = Math.hypot(x - qx, v - qv, zz - qz), dTip = Math.hypot(x - qx, zz - qz, (v - qv) / rho * zz);
      const sc = dPl > 1e-9 ? dTip / dPl : 1;
      out.push(t, x, 0, zz, t === MOVE.RAPID ? 0 : f * sc); outA.push(aDeg); scale.push(sc);
      qx = x; qv = v; qz = zz;
    }
    const fx = runFix(work, out, outA, scale, from, prof, parts, feedOf, z, safeZ, [ridge + 0.1], +op.linkFeed || 3000, 0.5 * h);
    fixedTotal += fx.fixed; raisedTotal += fx.raised; hoppedTotal += fx.hopped; holderTotal += fx.holder; if (!holderAt && fx.holderAt) holderAt = fx.holderAt;
    planned += res.info?.passes || 0;
    cb.chunk?.(out.length);
  };
  // Naht: Winkel mit dem wenigsten Material über z
  const seamAt = (z) => {
    let a0 = 0, best = Infinity;
    for (let k = 0; k < 360; k++) {
      const a = k * TAU / 360, j = ((Math.round((Math.PI / 2 - a) / dth - 0.5) % nth) + nth) % nth;
      let s = 0; for (let i = iR0; i <= iR1; i++) s += Math.max(0, W[i * nth + j] - z);
      if (s < best) { best = s; a0 = a; }
    }
    return a0;
  };
  // Rest über dem Modell (+ Aufmaß) zwischen lvl und lvl + sd (fester Sockel, keine Überhänge), der direkt neben schon bis
  // lvl ausgeräumter Fläche steht (Abstand Fräserradius + 0,5 mm): dort war der Fräser auf dieser Höhe, der Rest ist
  // erreichbar. Breite stehende Flächen (Spannmutter, enge Lücken) zählen nicht. Volumen und höchste Stelle.
  const restAbove = (lvl) => {
    let v = 0, top = lvl;
    const di = Math.max(1, Math.round((R + 0.5) / work.dx)), cut = (q) => W[q] <= lvl + 0.05;
    for (let i = Math.max(iR0, di); i <= Math.min(iR1, work.nx - 1 - di); i++) for (let k = 0; k < nth; k++) {
      const q = i * nth + k, base = WG1[q] > WG0[q] ? WG0[q] : W[q], fl = Math.max(lvl, MR[q] + sa + 0.2);
      if (!(base > fl + 0.05) || base > lvl + sd) continue;
      const dk = Math.max(1, Math.round((R + 0.5) / (base * dth))), o = i * nth;
      if (!(cut(q - di * nth) || cut(q + di * nth) || cut(o + (k + dk) % nth) || cut(o + (k - dk + nth) % nth))) continue;
      v += (base - fl) * base * dth * work.dx; if (base > top) top = base;
    }
    return { v, top };
  };
  let restKeep = 0;
  for (let li = 0; li < seq.length; li++) {
    const L = seq[li], z = L.z;
    const fEnd = op.finalPass !== false || op.finalFinish ? 0.9 : 1, f0 = 0.25 + (fEnd - 0.25) * li / seq.length, f1 = 0.25 + (fEnd - 0.25) * (li + 1) / seq.length, fm = (f0 + f1) / 2;
    const label = `Schicht ${li + 1}/${seq.length} (r ${z.toFixed(1)}${L.main ? '' : ', Stufe'})`;
    cb.progress?.(f0, label);
    await null;
    // Rest über der Oberkante dieser Schicht (eine frühere Schicht kam dort nicht ganz hin, z. B. an der Naht): erst auf
    // den Höhen der früheren Schichten nacharbeiten. Sonst gilt er hier als Hindernis, der Fräser bleibt auch ringsum weg,
    // und Schicht für Schicht wächst dort eine Spitze, die erst der Schlusslauf auf einmal (vielfache Last) abfräst.
    // Was dabei stehen bleibt (der Fräser passt nicht hin), löst keinen neuen Versuch aus.
    if (li > 0) {
      const rest = restAbove(L.ref + 0.1);
      if (rest.v > restKeep + 1) {
        const Lc = { z: L.ref, ref: rest.top, main: false }, a0 = seamAt(L.ref);
        await runLevel(Lc, a0, f0, f0, label + ' Rest'); await runLevel(Lc, a0 + Math.PI, f0, f0, label + ' Rest');
        restKeep = restAbove(L.ref + 0.1).v; if (globalThis.FW_DBG) console.error(`DBG Rest vor ${label}: ${rest.v.toFixed(0)} mm³ (top ${rest.top.toFixed(2)}) -> ${restKeep.toFixed(0)} mm³`);
      }
    }
    const a0 = seamAt(z);
    const n0 = out.length;
    await runLevel(L, a0, f0, fm, label);
    await runLevel(L, a0 + Math.PI, fm, f1, label + ' Naht');
    if (out.length > n0) levelsDone++;
  }
  if (out.length) { const e = out.length - STRIDE; if (out[e + 3] < safeZ - 1e-6) { out.push(MOVE.RAPID, out[e + 1], 0, safeZ, 0); outA.push(outA[outA.length - 1]); scale.push(1); } }
  // Ausgleichslauf (früher „Schlusslauf“): eine Bahn auf Modell + Schrupp-Aufmaß (wie beim simultanen Schruppen) nimmt die Stufen zwischen den Schichten
  // und die Keile an radialen Flanken mit – nur wo Material steht. Seitlich 40 % Ø; Vorschub für diese Umschlingung
  // (Spanausdünnung) aus dem Adaptiv-Vorschub umgerechnet. Wo die Schichten nicht hinkamen (enge Lücken, Nut am Steg)
  // und mehr als die Zustelltiefe über der Bahn steht, geht er in Zwischenschichten hinunter (stepDeep).
  // Schlichtlauf (04.12.2026, Standard aus): danach eine eigene Bahn mit eigenem Aufmaß, Bahnabstand und Vorschub
  // (leer = wie beim Ausgleichslauf). Er läuft auf dem Stand nach dem Ausgleichslauf und nimmt so nur noch den
  // Unterschied der Aufmaße und die Rillen zwischen den Bahnen ab. Automatischer Vorschub: aus dem Adaptiv-Vorschub
  // umgerechnet; ein kleinerer Bahnabstand erhöht ihn nicht (Spanausdünnung höchstens wie bei 40 % Ø).
  let finalInfo = null, finishInfo = null;
  const D = 2 * R, load0 = Math.max(0.01, +op.optimalLoad || 0.1 * D), so0 = Math.round(0.4 * D * 100) / 100;
  const feed0 = Math.round((+op.feed || 500) * chipThin(load0 / D) / chipThin(0.4));
  const pass = (so, feed, pr, ps, label, p0) => {
    const fop = Object.assign({}, op, { finalOnly: true, stepDeep: true, pattern: 'auto', stepover: so, stepdown: sd, finalPass: true, stockAxial: ps, stockRadial: pr,
      feed, xFrom: +op.xFrom - overL, xTo: +op.xTo, rMin });
    const fr = roughRotary(Object.assign({}, env, { map: work }), fop, prof, { progress: (f, t) => cb.progress?.(p0 + 0.05 * f, `${label}: ${t}`) });
    for (const w of fr.warnings || []) if (!warnings.includes(w)) warnings.push(w);
    if (!fr.moves.length) return null;
    const prevA = outA[outA.length - 1], shift = Math.round((prevA - fr.A[0]) / 360) * 360;
    for (let o = 0; o < fr.moves.length; o += STRIDE) { for (let q = 0; q < STRIDE; q++) out.push(fr.moves[o + q]); outA.push(fr.A[o / STRIDE] + shift); }
    work.run(fr.moves, fr.A, prof);
    return { moves: fr.moves.length / STRIDE };
  };
  if (op.finalPass !== false && out.length) finalInfo = pass(so0, feed0, sr, sa, 'Ausgleichslauf', 0.9);
  if (op.finalFinish && out.length) {
    const own = (v, d) => (v != null && v !== '' && isFinite(+v) ? Math.max(0, +v) : d);
    const fsr = own(op.finalStockRadial, sr), fsa = own(op.finalStockAxial, sa);
    const so = +op.finalStepover > 0 ? Math.round(Math.max(0.02, Math.min(0.9 * D, +op.finalStepover)) * 100) / 100 : so0;
    const fFin = +op.finalFeed > 0 ? +op.finalFeed : +op.finalStepover > 0 ? Math.round((+op.feed || 500) * chipThin(load0 / D) / chipThin(Math.max(0.4, so / D))) : feed0;
    // gleich wie der Ausgleichslauf (gleiches Aufmaß, gleicher Bahnabstand): nichts mehr zu tun
    if (!(finalInfo && fsr === sr && fsa === sa && so === so0)) finishInfo = pass(so, fFin, fsr, fsa, 'Schlichtlauf', 0.95);
  }
  if (holderTotal) warnings.push(`Schaft/Spannmutter berühren an ${holderTotal} Stellen Material – Fräser weiter ausspannen oder Bereich begrenzen.`);
  return { moves: Float64Array.from(out), A: Float64Array.from(outA), warnings, layers: levelsDone, info: { levels: seq.length, finalPass: finalInfo, finish: finishInfo, fixed: fixedTotal, raised: raisedTotal, hopped: hoppedTotal, holder: holderTotal, holderAt, passes: planned } };
}
