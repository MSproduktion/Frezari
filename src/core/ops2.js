// Weitere Operationen: Bohren, Gewindefräsen, Kontur (2D-Profil), 3D-Tasche (konturparallel)

import { NEG, edt } from './grid.js';
import { toolProfile, threadGeometry, spotSize, SPOT_TOOLS } from './tools.js';
import { makeDropCutter } from './clmap.js';
import { centerMask, sideRule, filterRule, shapeToPolygon, regionMasks, offsetMask } from './region.js';
import { offsetPolyline } from './chamfer.js';
import { isoContours, isoContoursMulti, polyArea, pointInPoly } from './contour.js';
import { PathBuilder, MOVE, STRIDE, simplify, arcPath } from './toolpath.js';
import { StockSim } from './stocksim.js';
import { meshHits, exactContour } from './finish.js';
import { edgeDistXY } from './edges.js';
import { runFinish, finishOnly, heights, LiftMap, Mover, cachedCL, materialTop, stepLevels, adaptiveLevels, withLimits, flatLevels, openMask, emitHelix, rampAlong, modelTopIn, flatAfterNext } from './ops.js';

const TAU = Math.PI * 2;

function finish(ctx, prof, Sin, pb, mv, warnings, info = {}) {
  mv.retract();
  const S = Sin.slice();
  const sim = new StockSim(ctx.grid, S, prof);
  if (pb.n) sim.run(pb.buf.subarray(0, pb.n * STRIDE), [pb.buf[1], pb.buf[2], pb.buf[3]]);
  return { moves: pb.result(), warnings, Sout: S, info: Object.assign(info, { simEvents: sim.events }) };
}
// Kürzeste Rundreise über Punkte (Bohrungen): nächster Nachbar, danach 2-opt (Teilstücke umdrehen, solange es kürzer wird)
export function tourOrder(items, getXY, start) {
  const ord = nearestOrder(items, getXY, start);
  const n = ord.length;
  if (n < 4) return ord;
  const P = ord.map(getXY), s0 = start || null;
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const at = (i) => (i < 0 ? s0 : P[i]);
  let improved = true, guard = 0;
  while (improved && guard++ < 50) {
    improved = false;
    for (let i = s0 ? -1 : 0; i < n - 2; i++) for (let j = i + 2; j < n; j++) {
      const a = at(i), b = P[i + 1], c = P[j], e = j + 1 < n ? P[j + 1] : null;
      if (!a) continue;
      const before = d(a, b) + (e ? d(c, e) : 0), after = d(a, c) + (e ? d(b, e) : 0);
      if (after < before - 1e-9) {
        for (let l = i + 1, r = j; l < r; l++, r--) { [P[l], P[r]] = [P[r], P[l]]; [ord[l], ord[r]] = [ord[r], ord[l]]; }
        improved = true;
      }
    }
  }
  return ord;
}
function nearestOrder(items, getXY, start) {
  const rest = items.slice(), out = [];
  let p = start || (rest.length ? getXY(rest[0]) : [0, 0]);
  while (rest.length) {
    let bi = 0, bd = Infinity;
    for (let i = 0; i < rest.length; i++) { const q = getXY(rest[i]); const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < bd) { bd = d; bi = i; } }
    const it = rest.splice(bi, 1)[0]; out.push(it); p = getXY(it);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Bohren (Zyklen werden als einzelne Bewegungen ausgegeben – die Carvera kennt kein G81/G83)


// Durchgangsbohrung? Bis zur Modell-Unterkante – oder darunter liegt ein (größerer) Hohlraum: Auf einem Ring bei 0,8 r
// ist das Modell überall deutlich tiefer als der Bohrungsgrund (bzw. leer). Ein Bohrerspitzen-Kegel im Sackloch ist
// dort nur wenig tiefer (118°: 0,12 r). Zapfen (außen): nur die Modell-Unterkante zählt.
export function holeThrough(ctx, hh) {
  if (hh.zmin <= ctx.modelBox.zmin + 0.01) return true;
  if (!hh.internal) return false;
  const lim = hh.zmin - Math.max(1, 0.6 * hh.r), N = 16;
  const px = [], py = []; for (let a = 0; a < N; a++) { px.push(hh.cx + 0.8 * hh.r * Math.cos(a * 2 * Math.PI / N)); py.push(hh.cy + 0.8 * hh.r * Math.sin(a * 2 * Math.PI / N)); }
  const pos = ctx.meshPos;
  if (pos && pos.length) {
    // genau am Netz, je Ringpunkt knapp unter dem Grund: liegt der Punkt im Material (ungerade viele Flächen darunter) oder
    // ist die nächste Fläche darunter höher als lim → Sackloch. Von oben (Höhenkarte) kann eine versetzte Stufe den Blick
    // verdecken – daher hier das Netz.
    const x0 = hh.cx - hh.r, x1 = hh.cx + hh.r, y0 = hh.cy - hh.r, y1 = hh.cy + hh.r, zTop = hh.zmin - 0.05;
    const cnt = new Int32Array(N), near = new Float64Array(N).fill(-Infinity);
    for (let t = 0; t < pos.length; t += 9) {
      const ax = pos[t], ay = pos[t + 1], az = pos[t + 2], bx = pos[t + 3], by = pos[t + 4], bz = pos[t + 5], cx = pos[t + 6], cy = pos[t + 7], cz = pos[t + 8];
      if (Math.min(az, bz, cz) >= zTop) continue;
      if (Math.max(ax, bx, cx) < x0 || Math.min(ax, bx, cx) > x1 || Math.max(ay, by, cy) < y0 || Math.min(ay, by, cy) > y1) continue;
      const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy); if (Math.abs(d) < 1e-12) continue;
      for (let k = 0; k < N; k++) {
        const l1 = ((by - cy) * (px[k] - cx) + (cx - bx) * (py[k] - cy)) / d, l2 = ((cy - ay) * (px[k] - cx) + (ax - cx) * (py[k] - cy)) / d, l3 = 1 - l1 - l2;
        if (l1 < 0 || l2 < 0 || l3 < 0) continue;
        const z = l1 * az + l2 * bz + l3 * cz;
        if (z < zTop) { cnt[k]++; if (z > near[k]) near[k] = z; }
      }
    }
    for (let k = 0; k < N; k++) if (cnt[k] % 2 === 1 || near[k] > lim) return false;
    return true;
  }
  if (!ctx.Hc || !ctx.grid) return false;
  const g = ctx.grid;
  for (let k = 0; k < N; k++) {
    const i = Math.floor(g.gx(px[k])), j = Math.floor(g.gy(py[k]));
    if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) continue;
    if (ctx.Hc[j * g.nx + i] > lim) return false;
  }
  return true;
}

// Bohrung unter Material? (06.12.2026) Ist die Bohrung oben enger als unten (z. B. Senkung von unten: unten Ø4,5,
// darüber Ø2,4), liegt über ihr im Kreis Modell. Von oben würde das Werkzeug mit dem großen Ø durch die enge Stelle
// fahren und sie aufweiten. Geprüft wird die Modellhöhe (Zellmitten) im Kreis r − 0,75 Zellen: höher als die
// Bohrungsoberkante → von oben nicht erreichbar. Bei normalen Bohrungen liegt dort nur Luft oder der Grund.
export function holeUnderModel(ctx, hh, r) {
  const g = ctx.grid, Hc = ctx.Hc; if (!g || !Hc) return false;
  const h = g.h, gx = (hh.cx - g.x0) / h, gy = (hh.cy - g.y0) / h, rc = r / h - 0.75, lim = hh.zmax + 0.05;
  if (rc <= 0) return false;
  const j0 = Math.max(0, Math.ceil(gy - rc - 0.5)), j1 = Math.min(g.ny - 1, Math.floor(gy + rc - 0.5));
  const i0 = Math.max(0, Math.ceil(gx - rc - 0.5)), i1 = Math.min(g.nx - 1, Math.floor(gx + rc - 0.5));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const dx = i + 0.5 - gx, dy = j + 0.5 - gy;
    if (dx * dx + dy * dy <= rc * rc && Hc[j * g.nx + i] > lim) return true;
  }
  return false;
}
const underMsg = (m) => [...m].map(([d, k]) => `${k}× Bohrung Ø${d} liegt unter Material (oben enger, z. B. Senkung von unten) – von oben nicht fräsbar, übersprungen. Auf der anderen Seite fräsen (Aufspannung 2).`);

export function opDrill(ctx, op, tool, Sin, cb) {
  const g = ctx.grid, prof = toolProfile(tool), R = prof.R, warnings = [];
  const hts = heights(ctx, op);
  const holes = (op.holeData || []).filter(hh => hh.internal);
  if ((op.holeData || []).some(hh => !hh.internal)) warnings.push('Zapfen (Außenzylinder) werden beim Bohren übersprungen.');
  if (!holes.length) warnings.push('Keine Bohrungen gewählt – im Reiter „Bohrungen“ Bohrungen anklicken oder automatisch suchen.');
  const CL = cachedCL(ctx, 'k', tool, prof, 0, 0);
  const lift = new LiftMap(g, CL, R); lift.setStock(Sin);
  const pb = new PathBuilder();
  const mv = new Mover(pb, op, hts, lift, Sin, g, R, ctx.Hc);
  const Q = Math.max(0.05, +op.peck || tool.diameter);
  const dwell = Math.max(0, +op.dwell || 0);
  const tipLen = (tool.type === 'drill' || tool.type === 'spot') ? R / Math.tan(Math.max(1, tool.angle || 118) / 2 * Math.PI / 180) : 0;
  // Anbohren (13.11.2026): nur der Kegel an der Mitte, Größe je Bohrung (spotSize); jedes Werkzeug mit kegeliger Spitze
  const spot = op.cycle === 'spot';
  if (spot && !SPOT_TOOLS.includes(tool.type)) { warnings.push('Anbohren braucht ein Werkzeug mit kegeliger Spitze: Fasenfräser, V-Fräser, NC-Anbohrer oder Bohrer.'); return finish(ctx, prof, Sin, pb, mv, warnings, { holes: 0 }); }
  let clipWarned = false, tipWarned = false;
  const order = tourOrder(holes, (hh) => [hh.cx, hh.cy], null);
  let n = 0;
  const under = new Map();
  for (const hh of order) {
    cb.progress?.(n / order.length, `Bohrung ${++n}/${order.length}`);
    const D = hh.r * 2;
    let sz = null;
    if (spot) {
      sz = spotSize(op, tool, D);
      if (sz.dia > D + 0.05) warnings.push(`Anbohrung Ø${fmt(sz.dia)} ist größer als die Bohrung Ø${fmt(D)} – das wird eine Fase, kein Zentrierkegel. Kleineren Anteil, Ø oder Tiefe wählen.`);
      if (sz.clipped && !clipWarned) { clipWarned = true; warnings.push(`Anbohrtiefe auf ${fmt(sz.tMax)} mm begrenzt – weiter reicht der Kegel des Werkzeugs nicht.`); }
    } else {
      if (tool.diameter > D + 0.02) { warnings.push(`Bohrung Ø${fmt(D)} ist kleiner als der Bohrer Ø${fmt(tool.diameter)} – übersprungen.`); continue; }
      if (D > 2 * tool.diameter + 0.05) warnings.push(`Bohrung Ø${fmt(D)} ist mehr als doppelt so groß wie der Bohrer Ø${fmt(tool.diameter)} – besser mit Kontur (innen) oder 3D-Tasche fräsen.`);
      else if (tool.diameter < D * 0.9 - 0.05) warnings.push(`Bohrung Ø${fmt(D)}: Bohrer Ø${fmt(tool.diameter)} ist kleiner (Vorbohren).`);
    }
    if (holeUnderModel(ctx, hh, spot ? Math.min(hh.r, sz.dia / 2) : Math.min(hh.r, R))) { const d = fmt(D); under.set(d, (under.get(d) || 0) + 1); continue; }
    const ztop = hh.zmax;
    const through = !spot && holeThrough(ctx, hh);
    let depth = spot ? ztop - sz.depth : op.depthMode === 'value' ? ztop - Math.max(0, +op.depth || 0) : hh.zmin - (through ? Math.max(0, +op.breakthrough || 0) : 0);
    if (!spot && op.tipComp && tipLen) depth -= tipLen;
    // Durchgangsbohrung: Unten muss der volle Ø herauskommen, sonst bleibt ein kegeliger Rest (Grat, Loch unten enger).
    // Die Spitze ist tipLen lang – „Durchbohren um“ muss mindestens so groß sein oder „Spitze zugeben“ an. (14.11.2026)
    if (!spot && through && op.depthMode !== 'value' && tipLen > 0 && !op.tipComp && Math.max(0, +op.breakthrough || 0) < tipLen - 0.01 && !tipWarned) {
      tipWarned = true;
      warnings.push(`Durchgangsbohrung: Die Bohrerspitze ist ${fmt(tipLen)} mm lang, „Durchbohren um“ nur ${fmt(+op.breakthrough || 0)} mm – der volle Ø${fmt(tool.diameter)} kommt unten nicht heraus (Loch unten enger, Grat). „Spitze zugeben“ einschalten oder „Durchbohren um“ auf mindestens ${fmt(Math.ceil(tipLen * 10) / 10)} mm – vorher prüfen, was unter dem Teil liegt.`);
    }
    const mt = materialTop(Sin, ctx.Hc, g, hh.cx, hh.cy, R);
    const zR = Math.max(ztop, mt > NEG / 2 ? mt : ztop) + hts.clr;      // Rückzugsebene (R-Ebene)
    const deep = Math.max(ztop, mt > NEG / 2 ? mt : ztop) - depth;
    if (tool.fluteLength && deep > tool.fluteLength + 0.01) warnings.push(`Bohrtiefe ${fmt(deep)} mm (ab Material) ist größer als die Schneidenlänge ${fmt(tool.fluteLength)} mm.`);
    // Anbohren: immer ab der Bohrungsoberkante (der Kegel sitzt am Rand der Bohrung, auch wenn sie schon da ist)
    const zStart = spot ? Math.min(zR, ztop + 0.2) : Math.min(zR, Math.max(depth, mt > NEG / 2 ? mt + 0.2 : ztop + 0.2));
    mv.transit(hh.cx, hh.cy, zR, zR);
    const f = +op.feed || 100;
    if (!spot && (op.cycle === 'peck' || op.cycle === 'chipbreak')) {
      let z = zStart;
      if (zStart < zR - 1e-6) pb.rapid(hh.cx, hh.cy, zStart);
      while (z > depth + 1e-6) {
        const zt = Math.max(depth, z - Q);
        pb.push(MOVE.PLUNGE, hh.cx, hh.cy, zt, f);
        z = zt;
        if (z <= depth + 1e-6) break;
        if (op.cycle === 'peck') { pb.rapid(hh.cx, hh.cy, zR); pb.rapid(hh.cx, hh.cy, z + 0.3); pb.push(MOVE.PLUNGE, hh.cx, hh.cy, z, f); }
        else { pb.rapid(hh.cx, hh.cy, z + 0.3); pb.push(MOVE.PLUNGE, hh.cx, hh.cy, z, f); }
      }
    } else {
      if (zStart < zR - 1e-6) pb.rapid(hh.cx, hh.cy, zStart);
      pb.push(MOVE.PLUNGE, hh.cx, hh.cy, depth, f);
    }
    if (dwell > 0) pb.push(MOVE.DWELL, hh.cx, hh.cy, depth, dwell);
    pb.rapid(hh.cx, hh.cy, zR);
  }
  warnings.push(...underMsg(under));
  return finish(ctx, prof, Sin, pb, mv, warnings, { holes: order.length });
}

// ---------------------------------------------------------------------------
// Gewindefräsen (Schraubenlinie). Bahnradius innen = (D − Dfräser)/2, außen = (d3 + Dfräser)/2.
// Rechtsgewinde: gegen den Uhrzeigersinn (G3) bedeutet steigendes Z.

export { threadGeometry };

export function opThread(ctx, op, tool, Sin, cb) {
  const g = ctx.grid, prof = toolProfile(tool), Rt = tool.diameter / 2, warnings = [];
  const hts = heights(ctx, op);
  const holes = op.holeData || [];
  if (!holes.length) warnings.push('Keine Bohrung/kein Zapfen gewählt – im Reiter „Bohrungen“ auswählen.');
  const CL = cachedCL(ctx, 'k', tool, prof, 0, 0);
  const lift = new LiftMap(g, CL, Rt); lift.setStock(Sin);
  const pb = new PathBuilder();
  const mv = new Mover(pb, op, hts, lift, Sin, g, Rt, ctx.Hc);
  const right = op.hand !== 'left', climb = op.climb !== false;
  const single = !(tool.pitch > 0);
  const order = tourOrder(holes, (hh) => [hh.cx, hh.cy], null);
  const tol = 0.003;
  let n = 0;
  const under = new Map();
  for (const hh of order) {
    cb.progress?.(n / order.length, `Gewinde ${++n}/${order.length}`);
    const internal = !!hh.internal;
    const G = threadGeometry(op, tool, internal);
    const { P } = G;
    if (!single && Math.abs(tool.pitch - P) > 1e-6) {
      // feste Zahnsteigung ≠ Gewindesteigung: nicht möglich. Unplausible Steigung (größer als der Fräser-Ø, z. B. 15 mm =
      // Schneidenlänge eingetragen, 13.11.2026) ist fast sicher ein Tippfehler im Werkzeug – das sagen.
      if (tool.pitch > tool.diameter) warnings.push(`Im Werkzeug T${tool.number} ist Steigung ${fmt(tool.pitch)} mm eingetragen – das ist größer als der Fräser-Ø und sicher falsch (Schneidenlänge?). Unter „Werkzeuge“ bei T${tool.number} die Steigung auf 0 setzen (Einzelprofil, passt für jede Steigung) oder die echte Zahnsteigung des Fräsers eintragen. Gewinde ${fmt(P)} mm wird nicht gefräst.`);
      else warnings.push(`Fräser T${tool.number} hat feste Zahnsteigung ${fmt(tool.pitch)} mm, das Gewinde hat ${fmt(P)} mm – nicht möglich. Fräser mit passender Steigung oder Einzelprofil-Fräser (Steigung 0 im Werkzeug) verwenden.`);
      continue;
    }
    if (internal && holeUnderModel(ctx, hh, hh.r)) { const d = fmt(2 * hh.r); under.set(d, (under.get(d) || 0) + 1); continue; }
    if (internal) {
      if (tool.diameter >= G.D1 - 0.1) { warnings.push(`Gewindefräser Ø${fmt(tool.diameter)} passt nicht in das Kernloch Ø${fmt(G.D1)} (M${fmt(G.Dn)}×${fmt(P)}).`); continue; }
      const holeD = hh.r * 2;
      if (Math.abs(holeD - (G.Dn - P)) > 0.45 * P + 0.1 && Math.abs(holeD - G.Dn) > 0.1) warnings.push(`Bohrung Ø${fmt(holeD)} passt nicht zum Kernloch für M${fmt(G.Dn)}×${fmt(P)} (Ø${fmt(G.Dn - P)}).`);
    } else if (Math.abs(hh.r * 2 - G.Dn) > 0.3) warnings.push(`Zapfen Ø${fmt(hh.r * 2)} weicht vom Gewinde-Nenndurchmesser M${fmt(G.Dn)} ab.`);
    const ztop = hh.zmax - Math.max(0, +op.topOffset || 0);
    // Sackloch: Gewinde endet ein Achtel der Steigung über dem Grund (Anfahrbogen darf nicht tiefer)
    // (Zapfen: Gewindeende vor der Schulter, sonst fräst der Fräser in die Fläche darunter)
    const through = holeThrough(ctx, hh);
    // Zapfen: die Schulter ist nicht immer eben (Zapfen auf einer Welle – vorn und hinten steht die Welle höher als an der
    // Seite): Gewindeende über der höchsten Modellstelle im Ring, den der Fräser überstreicht
    let shoulder = hh.zmin; const rawK = [];
    if (!internal && ctx.Hc) {
      const h = g.h, ri = hh.r + 0.75 * h + 0.05, ro = hh.r + 2 * Rt + 0.2;
      const i0 = Math.max(0, Math.floor((hh.cx - ro - g.x0) / h)), i1 = Math.min(g.nx - 1, Math.ceil((hh.cx + ro - g.x0) / h));
      const j0 = Math.max(0, Math.floor((hh.cy - ro - g.y0) / h)), j1 = Math.min(g.ny - 1, Math.ceil((hh.cy + ro - g.y0) / h));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const d = Math.hypot(g.x0 + (i + 0.5) * h - hh.cx, g.y0 + (j + 0.5) * h - hh.cy);
        if (d >= ri && d <= ro && ctx.Hc[j * g.nx + i] > shoulder) shoulder = ctx.Hc[j * g.nx + i];
        if (d >= ri && d <= ro && Sin) rawK.push(j * g.nx + i);
      }
    }
    const floor = through ? -Infinity : shoulder + P / 8;
    if (!internal && ztop - floor < P) { warnings.push(`Zapfen bei X${fmt(hh.cx)} Y${fmt(hh.cy)}: neben dem Zapfen steht das Modell zu hoch – kein Platz für das Gewinde.`); continue; }
    let L = op.lengthMode === 'value' ? Math.max(P, +op.length || P) : Math.max(P, hh.zmax - hh.zmin - Math.max(0, +op.topOffset || 0));
    if (ztop - L < floor) L = ztop - floor;
    const zbot = ztop - L;
    let rawN = 0; for (const k of rawK) if (Sin[k] > Math.max(ctx.Hc[k], zbot) + 0.5) rawN++;
    const dir = internal ? (climb ? 1 : -1) : (climb ? -1 : 1);          // +1 = gegen Uhrzeigersinn (G3)
    const up = (right ? 1 : -1) * dir;                                     // +1 = Z steigt
    // Kernloch vorhanden? (Material über dem Gewindegrund in der Mitte)
    if (internal) {
      const mt = materialTop(Sin, ctx.Hc, g, hh.cx, hh.cy, Math.max(0.05, Rt * 0.5));
      if (mt > zbot + 0.3) warnings.push(`Kernloch bei X${fmt(hh.cx)} Y${fmt(hh.cy)} ist noch nicht gebohrt – zuerst eine Bohr-Operation anlegen.`);
    } else if (rawN > 0.25 * rawK.length) {   // Rohteil im Raster ist grob: erst, wenn ein Viertel des Rings 0,5 mm über Modell bzw. Gewindeende steht
      warnings.push(`Rund um den Zapfen bei X${fmt(hh.cx)} Y${fmt(hh.cy)} steht noch Rohmaterial – zuerst schruppen.`);
    }
    // Abschnitte (mehrzahniger Fräser kürzer als Gewinde)
    let sections = [[zbot, ztop]];
    if (!single && tool.fluteLength < L) {
      const step = Math.max(P, Math.floor(tool.fluteLength / P) * P - P);
      sections = [];
      for (let z = zbot; z < ztop - 1e-6; z += step) sections.push([z, Math.min(ztop, z + step)]);
      warnings.push('Schneidenlänge kürzer als Gewindelänge – Gewinde wird in Abschnitten gefräst.');
    }
    const passes = Math.max(1, Math.round(+op.passes || 1));
    const radii = [];
    for (let k = 1; k <= passes; k++) radii.push(G.rStart + (G.rFinal - G.rStart) * k / passes);
    if (op.springPass) radii.push(G.rFinal);
    // Vorschub an der Schneide -> Vorschub der Werkzeugmitte: innen läuft die Schneide außen auf r + Rt (Mitte langsamer),
    // außen innen auf r − Rt (Mitte schneller). Vorher stand für beide r / (Dn/2) – außen damit zu langsam.
    const fEdge = +op.feed || 200;
    for (const r of radii) {
      if (r <= 0.01) { warnings.push('Gewindefräser zu groß für dieses Gewinde.'); break; }
      const rEdge = internal ? r + Rt : Math.max(0.05, r - Rt);
      const fC = Math.max(1, Math.round(fEdge * Math.min(3, r / rEdge)));
      for (const [s0, s1] of up > 0 ? sections : sections.slice().reverse()) {
        const revs = single ? Math.ceil((s1 - s0) / P - 1e-9) + 1 : 1;
        // Abwärts: oben (über dem Abschnitt, Zusatzgang in der Luft) beginnen, die Spitze endet genau bei s0 – auch beim
        // mehrzahnigen Fräser (Zähne über der Spitze decken den Abschnitt ab). Früher begann es bei s1 und endete einen
        // ganzen Gang (Einzelprofil) bzw. die Abschnittslänge (mehrzahnig) zu tief bzw. zu hoch.
        const zs = up > 0 ? s0 : s0 + revs * P;
        const ze = zs + up * revs * P;
        const th0 = 0;                                                       // Startwinkel (+X)
        const S = [hh.cx + r * Math.cos(th0), hh.cy + r * Math.sin(th0)];
        const dzLead = up * P / 8;
        // Anfahren
        const mtop = materialTop(Sin, ctx.Hc, g, hh.cx, hh.cy, Rt);
        const zApp = Math.max(hh.zmax, ztop, mtop > NEG / 2 ? mtop : -Infinity) + hts.clr;
        if (internal) {
          mv.transit(hh.cx, hh.cy, zApp, zApp);
          pb.push(MOVE.PLUNGE, hh.cx, hh.cy, zs - dzLead, +op.plunge || fC);
          // Halbkreis von der Mitte zum Startpunkt (tangential)
          arc(pb, [hh.cx + r / 2 * Math.cos(th0), hh.cy + r / 2 * Math.sin(th0)], r / 2, th0 + Math.PI, th0 + Math.PI + dir * Math.PI, zs - dzLead, zs, fC, tol);
        } else {
          // Viertelkreis von außen (Bogenmitte außerhalb, Drehsinn um die Bogenmitte entgegengesetzt)
          const rl = Math.max(1, Math.min(3, Rt)), sQ = -dir;
          const u = [Math.cos(th0), Math.sin(th0)];
          const Q = [S[0] + rl * u[0], S[1] + rl * u[1]];
          const aS = Math.atan2(-u[1], -u[0]), aA = aS - sQ * Math.PI / 2;
          const A = [Q[0] + rl * Math.cos(aA), Q[1] + rl * Math.sin(aA)];
          const mA = materialTop(Sin, ctx.Hc, g, A[0], A[1], Rt);
          mv.transit(A[0], A[1], Math.max(hh.zmax, ztop, mA > NEG / 2 ? mA : -Infinity) + hts.clr, zs - dzLead);
          arc(pb, Q, rl, aA, aS, zs - dzLead, zs, fC, tol);
        }
        // Schraubenlinie
        arc(pb, [hh.cx, hh.cy], r, th0, th0 + dir * TAU * revs, zs, ze, fC, tol);
        // Abfahren
        const thE = th0 + dir * TAU * revs;
        if (internal) {
          arc(pb, [hh.cx + r / 2 * Math.cos(thE), hh.cy + r / 2 * Math.sin(thE)], r / 2, thE, thE + dir * Math.PI, ze, ze + dzLead, fC, tol);
          pb.rapid(hh.cx, hh.cy, zApp);
        } else {
          const rl = Math.max(1, Math.min(3, Rt)), sQ = -dir;
          const u = [Math.cos(thE), Math.sin(thE)];
          const E = [hh.cx + r * u[0], hh.cy + r * u[1]];
          const Q = [E[0] + rl * u[0], E[1] + rl * u[1]];
          const aE = Math.atan2(-u[1], -u[0]);
          arc(pb, Q, rl, aE, aE + sQ * Math.PI / 2, ze, ze + dzLead, fC, tol);
          pb.rapid(pb.x, pb.y, zApp);
        }
      }
    }
  }
  warnings.push(...underMsg(under));
  return finish(ctx, prof, Sin, pb, mv, warnings, { holes: order.length });
}
// Bogen/Schraubenlinie als Polylinie (Sehnenfehler <= tol)
function arc(pb, c, r, a0, a1, z0, z1, f, tol, type = MOVE.THREAD) {
  const sweep = a1 - a0;
  const step = r > tol ? 2 * Math.acos(Math.max(-1, 1 - tol / r)) : 0.2;
  const n = Math.max(4, Math.ceil(Math.abs(sweep) / Math.min(step, Math.PI / 36)));
  for (let k = 1; k <= n; k++) {
    const a = a0 + sweep * k / n;
    pb.push(type, c[0] + r * Math.cos(a), c[1] + r * Math.sin(a), z0 + (z1 - z0) * k / n, f);
  }
}
function fmt(v) { return String(Math.round(v * 1000) / 1000).replace('.', globalThis.FW_DEC || ','); }

// ---------------------------------------------------------------------------
// Konturen exakt prüfen (Säulen-Absenker) und bei Bedarf vom Material weg schieben

// Polylinie (Weltkoordinaten) glätten: Punkte zum Mittel ihrer Nachbarn (¼ ½ ¼), Enden fest bzw. geschlossen rundum
function smoothWorld(pts, closed, iters) {
  const m = pts.length / 2;
  if (m < 3) return pts;
  let cur = pts.slice();
  const loop = closed && Math.hypot(pts[0] - pts[2 * m - 2], pts[1] - pts[2 * m - 1]) < 1e-9;
  for (let it = 0; it < iters; it++) {
    const nx = cur.slice();
    for (let i = 0; i < m; i++) {
      let a = i - 1, b = i + 1;
      if (loop) { if (i === 0 || i === m - 1) { a = m - 2; b = 1; } } else if (i === 0 || i === m - 1) continue;
      nx[2 * i] = 0.25 * cur[2 * a] + 0.5 * cur[2 * i] + 0.25 * cur[2 * b];
      nx[2 * i + 1] = 0.25 * cur[2 * a + 1] + 0.5 * cur[2 * i + 1] + 0.25 * cur[2 * b + 1];
    }
    cur = nx;
  }
  return cur;
}
function safeLoopPoints(pts, drop, z, CL, g) {
  const out = [];
  const h = g.h;
  for (let q = 0; q < pts.length; q += 2) {
    let x = pts[q], y = pts[q + 1];
    let c = drop(x, y, z + 0.001), it = 0;
    while (c > z + 0.001 && it++ < 12) {
      const k = (xx, yy) => { const i = Math.floor((xx - g.x0) / h), j = Math.floor((yy - g.y0) / h); return (i < 0 || j < 0 || i >= g.nx || j >= g.ny) ? NEG : CL[j * g.nx + i]; };
      const gx = k(x + h, y) - k(x - h, y), gy = k(x, y + h) - k(x, y - h);
      const L = Math.hypot(gx, gy) || 1;
      x -= gx / L * h * 0.25; y -= gy / L * h * 0.25;
      c = drop(x, y, z + 0.001);
    }
    out.push(x, y, c <= z + 0.001 ? 1 : 0);
  }
  return out;
}

// Polylinie gleichmäßig unterteilen (für Haltestege und Rampen)
function resample(p, maxSeg) {
  const out = [p[0], p[1]];
  for (let i = 2; i < p.length; i += 2) {
    const ax = p[i - 2], ay = p[i - 1], bx = p[i], by = p[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / maxSeg));
    for (let k = 1; k <= n; k++) out.push(ax + (bx - ax) * k / n, ay + (by - ay) * k / n);
  }
  return out;
}
function polyLen(p) { let L = 0; for (let i = 2; i < p.length; i += 2) L += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return L; }

// Geschlossene Schleife ab dem Punkt nächst (x,y) beginnen lassen – auch mitten auf einer Strecke (dort wird ein
// Punkt eingefügt), damit der Fräser ohne Umweg weiterfahren kann
function rotateLoop(p, x, y) {
  const n = p.length / 2 - 1; // letzter = erster
  let best = 0, bd = Infinity, bt = 0;
  for (let i = 0; i < n; i++) {
    const ax = p[2 * i], ay = p[2 * i + 1], bx = p[2 * i + 2], by = p[2 * i + 3], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    const t = L2 > 1e-18 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0;
    const d = Math.hypot(ax + dx * t - x, ay + dy * t - y);
    if (d < bd - 1e-9) { bd = d; best = i; bt = t; }
  }
  const out = [];
  if (bt > 1e-6 && bt < 1 - 1e-6) {
    const ax = p[2 * best], ay = p[2 * best + 1], qx = ax + (p[2 * best + 2] - ax) * bt, qy = ay + (p[2 * best + 3] - ay) * bt;
    out.push(qx, qy);
    for (let k = 1; k <= n; k++) { const i = (best + k) % n; out.push(p[2 * i], p[2 * i + 1]); }
    out.push(qx, qy);
    return out;
  }
  if (bt >= 1 - 1e-6) best = (best + 1) % n;
  for (let k = 0; k <= n; k++) { const i = (best + k) % n; out.push(p[2 * i], p[2 * i + 1]); }
  return out;
}

// Rampe entlang einer (geschlossenen) Schleife von zFrom auf z; danach läuft die volle Runde
// ab dem Rampenende weiter (kein Sprung zurück zum Anfang) plus Überlappung.
function emitLoopWithRamp(pb, loop, closed, zFrom, z, rampTan, feed, rampFeed, overlap, zFn = null, lrMax = 4) {
  const pts = resample(loop, 0.5);
  const m = pts.length / 2;
  const zz = (i) => (zFn ? zFn(i) : z);
  if (!closed || m < 3) {
    // offenes Stück: nicht senkrecht ins Material, sondern schräg hin und her auf dem Anfang des Stücks (höchstens lrMax
    // lang – der Rückweg auf Tiefe bleibt kurz), dann zurück zum Anfang und das Stück abfahren
    const at0 = pb.hasPos && Math.hypot(pb.x - pts[0], pb.y - pts[1]) < 1e-3;
    const z0 = at0 ? Math.min(pb.z, zFrom) : zFrom;   // steht der Fräser schon tiefer (vorige Bahn), von dort
    if (z0 > z + 1e-6) {
      let len = 0; for (let i = 1; i < m; i++) len += Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]);
      const Lr = Math.min(len, lrMax, Math.max(0.5, (z0 - z) / Math.max(1e-3, rampTan)));
      if (!at0 || pb.z > z0 + 1e-6) pb.push(MOVE.PLUNGE, pts[0], pts[1], z0, rampFeed);
      rampAlong(pb, pts, z0, z, rampTan, feed, rampFeed, Lr);
    } else if (pb.hasPos && pb.z > z + 1e-6) pb.push(MOVE.PLUNGE, pts[0], pts[1], zz(0), rampFeed);
    for (let i = 1; i < m; i++) pb.push(MOVE.CUT, pts[2 * i], pts[2 * i + 1], zz(i), feed);
    return;
  }
  // geschlossen: Index m-1 ist gleich Index 0 -> zyklisch über 0..m-2
  const N = m - 1;
  const at = (i) => [pts[2 * (i % N)], pts[2 * (i % N) + 1]];
  let i = 0, zc = zFrom;
  if (zFrom > z + 1e-6) {
    let guard = 0;
    while (zc > z + 1e-6 && guard++ < N * 200) {
      const [ax, ay] = at(i), [bx, by] = at(i + 1);
      zc = Math.max(z, zc - Math.hypot(bx - ax, by - ay) * Math.max(1e-3, rampTan));
      i++;
      pb.push(MOVE.RAMP, bx, by, Math.max(zc, zz(i % N)), rampFeed);
    }
  }
  // volle Runde auf Tiefe ab Rampenende + Überlappung (deckt die Rampe mit ab)
  const start = i;
  let s = 0;
  for (let k = 1; k <= N; k++) pb.push(MOVE.CUT, ...at(start + k), zz((start + k) % N), feed);
  for (let k = 1; k <= N && s < Math.max(0, overlap); k++) {
    const [ax, ay] = at(start + k - 1), [bx, by] = at(start + k);
    s += Math.hypot(bx - ax, by - ay);
    pb.push(MOVE.CUT, bx, by, zz((start + k) % N), feed);
  }
}

// ---------------------------------------------------------------------------
// Bohrung fräsen (Helix, wie „Bore“ in Fusion): Fräser kleiner als die Bohrung, Schraubenlinie bis zur Tiefe, unten ein
// voller Kreis. Größere Bohrungen: mehrere Schraubenlinien von innen nach außen (Kern zuerst). Vorschub an der Schneide
// – die Fräsermitte fährt auf dem kleineren Kreis entsprechend langsamer (gleiche Belastung).
export function opBore(ctx, op, tool, Sin, cb) {
  const g = ctx.grid, prof = toolProfile(tool), R = tool.diameter / 2, warnings = [];
  const hts = heights(ctx, op);
  const holes = (op.holeData || []).filter(hh => hh.internal);
  if ((op.holeData || []).some(hh => !hh.internal)) warnings.push('Zapfen (Außenzylinder) werden beim Bohrung-Fräsen übersprungen.');
  if (!holes.length) warnings.push('Keine Bohrungen gewählt – im Reiter „Bohrungen“ Bohrungen anklicken oder automatisch suchen.');
  const CL = cachedCL(ctx, 'k', tool, prof, 0, 0);
  const lift = new LiftMap(g, CL, R); lift.setStock(Sin);
  const pb = new PathBuilder();
  const mv = new Mover(pb, op, hts, lift, Sin, g, R, ctx.Hc);
  const pitch = Math.max(0.02, +op.helixPitch || Math.max(0.1, 0.15 * tool.diameter));
  const so = Math.max(0.05, Math.min(+op.stepover || 0.4 * tool.diameter, 0.95 * tool.diameter));
  // Aufmaß Schruppen je Seite (15.11.2026, gilt auch ohne Schlichtrunde; − = größer). Alte Projekte ohne roughStock:
  // wie früher nur mit Schlichtrunde (finishAllow)
  const fin = !!op.finishPass, rStock = op.roughStock != null ? +op.roughStock || 0 : fin ? Math.max(0, +op.finishAllow || 0) : 0;
  const finCircle = fin && rStock > 0, allow = finCircle ? rStock : 0;   // Schlichtrunde nur, wenn das Schruppen etwas stehen lässt
  // Maßkorrektur am Durchmesser (14.11.2026, seit 15.11.2026 nur noch aus alten Projekten – ersetzt durch die Aufmaße):
  // + = Bohrung größer, − = kleiner
  const dAdj = +op.diaAdjust || 0;
  if (Math.abs(dAdj) > 0.5) warnings.push(`Maßkorrektur ${fmt(dAdj)} mm ist ungewöhnlich groß – gemeint ist die kleine Abweichung zwischen gemessener und gewünschter Bohrung (z. B. ±0,03 mm).`);
  const climb = op.climb !== false, dir = climb ? 1 : -1;   // innen im Gleichlauf: gegen den Uhrzeigersinn (G3)
  const feedAt = (r) => Math.max(+op.feed * 0.1, +op.feed * r / (r + R));
  // Schlichtrunde (15.11.2026): eigene Steigung (0 = automatisch) und Aufmaß nach dem Schlichten je Seite
  // (+ = Material bleibt an der Wand, Bohrung kleiner; − = mehr weg, Bohrung größer) – wie „Radial stock to leave“
  // ohne Schlichtrunde bleibt das Aufmaß Schruppen stehen (das Fertigmaß der Operation ist dann Modell − Aufmaß)
  const fStock = finCircle ? +op.finishStock || 0 : rStock, fPitch = Math.max(0, +op.finishPitch || 0);
  if (finCircle && Math.abs(fStock) > 0.5) warnings.push(`Aufmaß nach dem Schlichten ${fmt(fStock)} mm ist ungewöhnlich groß – gemeint sind wenige Hundertstel bis Zehntel je Seite.`);
  let n = 0, small = 0;
  const under = new Map();
  for (const hh of tourOrder(holes, (q) => [q.cx, q.cy], null)) {
    cb.progress?.(n / holes.length, `Bohrung ${++n}/${holes.length}`);
    const rFin = hh.r + dAdj / 2 - R - fStock;
    if (rFin < 0.05) { small++; continue; }
    if (holeUnderModel(ctx, hh, Math.min(hh.r, rFin + R))) { const d = fmt(2 * hh.r); under.set(d, (under.get(d) || 0) + 1); continue; }
    const through = holeThrough(ctx, hh);
    const zb = op.depthMode === 'value' ? hh.zmax - Math.max(0, +op.depth || 0) : hh.zmin - (through ? Math.max(0, +op.breakthrough || 0) : 0);
    const mt = materialTop(Sin, ctx.Hc, g, hh.cx, hh.cy, hh.r);
    const ztop = Math.max(hh.zmax, mt > NEG / 2 ? mt : hh.zmax), zs = ztop + 0.3;
    if (prof.flute && ztop - zb > prof.flute + 0.01) warnings.push(`Bohrung Ø${fmt(2 * hh.r)}: Tiefe ${fmt(ztop - zb)} mm ist größer als die Schneidenlänge ${fmt(prof.flute)} mm.`);
    // Kreise: Schruppen von innen nach außen (letzter mit Aufmaß), dann Schlichtkreis
    // Nie senkrecht eintauchen (15.11.2026): der innerste Kreis ist eine Helix mit Ø 95 % des Fräsers (wie die übliche
    // Helix-Rampe), die Mitte liegt dabei unter dem Fräser; die weiteren Kreise gleichmäßig bis zum Schruppkreis,
    // Abstand höchstens die Zustellung. Früher konnte der innerste Kreis auf 0 fallen → Eintauchen ins Volle.
    const rRough = Math.max(0.05, rFin - allow), rIn = 0.95 * R, radii = [];
    if (rRough <= rIn) radii.push(rRough);
    else {
      const k = Math.max(1, Math.ceil((rRough - rIn) / so - 1e-9));
      for (let i = 0; i <= k; i++) radii.push(rIn + (rRough - rIn) * i / k);
    }
    if (allow > 0) radii.push(rFin);
    for (let i = 0; i < radii.length; i++) {
      const r = radii[i], fin = allow > 0 && i === radii.length - 1;
      // Schon frei (vorgebohrt/ausgeräumt, Rohteil vor dieser Operation): Kreis auslassen bzw. erst knapp über dem
      // Material mit der Helix beginnen – vorher jeder Kreis voll ab der Oberkante (Prüfung 03.12.2026: nach dem
      // Ausräumen 53 % der Helix in Luft). Sin kennt die inneren Kreise dieser Operation nicht → nur vorsichtiger.
      // Der Schlichtkreis läuft immer (Maß).
      const mr = materialTop(Sin, ctx.Hc, g, hh.cx, hh.cy, r + R);
      if (!fin && !(mr > zb + 0.02)) continue;
      const zsC = fin ? zs : Math.min(zs, Math.max(zb, mr) + 0.3);
      const sx = hh.cx + r, sy = hh.cy;
      mv.transit(sx, sy, zsC + hts.clr, zsC);
      // Schlichtkreis: Kern ist frei – größere Steigung, nur das Aufmaß an der Wand
      const p = fin ? (fPitch > 0 ? fPitch : Math.max(pitch, Math.min(4 * pitch, 0.5 * tool.diameter))) : pitch;
      emitHelix(pb, hh.cx, hh.cy, r, zsC, zb, dir, p / (2 * Math.PI * r), feedAt(r));
      // weg von der Wand zur Mitte, dann hoch (keine Spur an der Wand)
      pb.push(MOVE.LINK, hh.cx, hh.cy, zb, +op.feed);
      pb.rapid(hh.cx, hh.cy, zs + hts.clr);
    }
  }
  if (small) warnings.push(`${small} Bohrung(en) sind nicht größer als der Fräser Ø${fmt(tool.diameter)} – übersprungen (bohren statt fräsen).`);
  warnings.push(...underMsg(under));
  return finish(ctx, prof, Sin, pb, mv, warnings, { holes: holes.length });
}

// ---------------------------------------------------------------------------
// Kontur (2D-Profil): Werkzeug fährt entlang der Bauteilkontur, mehrere Tiefen, Rampe, Haltestege

export function opProfile(ctx, op, tool, Sin, cb) {
  const Sreal = Sin;   // Rohteil nach dieser Operation immer vom echten Stand aus
  const g = ctx.grid, prof = toolProfile(tool), R = prof.R, h = g.h, n = g.n, warnings = [];
  let hts = heights(ctx, op);
  let bottom = hts.bottom;
  // „ab Kante“: angeklickte Oberkanten von Wänden (Bohrung, Linie, Bogen); je Kante von ihrer Höhe so tief wie
  // eingestellt. Die Bahn ist die Modellkontur unter der Kante (wie „Wände des 3D-Modells“), nur dort, wo sie neben der
  // gewählten Kante liegt. Kanten, die an einem Ende zusammenstoßen, werden eine Linie (Bahn läuft um die Ecke).
  const edgeMode = op.contourFrom === 'edges';
  const sdP = Math.min(+op.stepdown || prof.flute, prof.flute);
  const chains = edgeMode ? joinChains((op.edgeChains || []).filter(e => e.Q && e.Q.length >= 6), Math.max(0.01, +op.edgeDepth || 1)) : [];
  let levels;
  if (edgeMode) {
    const zs = new Map();
    for (const e of chains) {
      e.lv = op.multiDepth !== false ? stepLevels(e.top, e.bot, sdP) : [e.bot];
      for (const z of e.lv) zs.set(Math.round(z * 1e4), z);
      if (e.top - e.bot > prof.flute + 1e-6) warnings.push(`Tiefe ab Kante ${fmt(e.top - e.bot)} mm ist größer als die Schneidenlänge ${fmt(prof.flute)} mm.`);
    }
    levels = [...zs.values()].sort((a, b) => b - a);
    bottom = levels.length ? levels[levels.length - 1] : bottom;
  } else {
    if (op.cutThrough) bottom = ctx.stock.zmin - Math.max(0, +op.throughDepth || 0);
    levels = op.multiDepth !== false ? stepLevels(hts.top, bottom, sdP) : [bottom];
    if (hts.top - bottom > prof.flute + 1e-6) warnings.push(`Konturtiefe ${fmt(hts.top - bottom)} mm ist größer als die Schneidenlänge ${fmt(prof.flute)} mm.`);
  }
  // ab Kante: die gewählten Kanten sind der Bereich (gezeichnete Formen/gewählte Flächen gelten nicht)
  // Rohteil ignorieren: nur das Teil zählt als Material (Rampen beginnen an der Kontur statt oben am Rohteil), die
  // Sicherheitshöhe zählt ab der Kontur (höchste gewählte Kante bzw. Konturoberkante) statt ab Rohteil/Modell oben.
  // Zwischen zwei Stellen hebt der Fräser trotzdem über das Teil (Abhebekarte); Anfang und Ende auf der normalen Höhe.
  if (op.ignoreStock) {
    const zc = edgeMode ? Math.max(bottom, ...chains.map(e => e.top)) : Math.min(hts.top, ctx.modelBox.zmax);
    hts = Object.assign({}, hts, { safeZ0: hts.safeZ, safeZ: Math.min(hts.safeZ, zc + Math.max(0.5, +op.retract || 5)), above: true });
    const Hc = ctx.Hc, Sm = new Float32Array(n);
    for (let k = 0; k < n; k++) Sm[k] = Hc[k] > NEG / 2 ? Math.min(Sin[k], Hc[k]) : NEG;
    Sin = Sm;
  }
  const cmask = op.contourFrom === 'shape' || op.contourFrom === 'edges' ? null : centerMask(op.boundary, g, ctx.meshPos, R);
  const pb = new PathBuilder();
  const CL0 = cachedCL(ctx, 'c', tool, prof, Math.max(0, +op.stockRadial || 0), 0);
  const lift = new LiftMap(g, CL0, R); lift.setStock(Sin);
  const S = Sin.slice();
  const mv = new Mover(pb, op, hts, lift, S, g, R, ctx.Hc);
  // Material nur unter dem Fräser zählen: die Bahn liegt R neben der Wand, Rasterzellen am Wandrand (Rohteil über dem
  // Teil, das die Kontur nicht abträgt) liegen nicht unter dem Fräser – sonst Rampen und Ebenen in der Luft
  mv.exact = true;
  const simP = new StockSim(g, S, prof);
  let simIdx = 0, simCur = null;
  const flush = () => { if (pb.n > simIdx) { simCur = simP.run(pb.buf.subarray(simIdx * STRIDE, pb.n * STRIDE), simCur || [pb.buf[simIdx * STRIDE + 1], pb.buf[simIdx * STRIDE + 2], hts.safeZ]); simIdx = pb.n; } };
  const passes = Math.max(1, Math.round(+op.passes || 1));
  // Schlichtrunde auf voller Tiefe: die Schichten lassen an der Wand ein Aufmaß stehen, das die letzte Runde in einem
  // Zug über die ganze Höhe abnimmt (gerade Wand ohne Schichtmarken)
  const finAllow = op.finishPass && op.multiDepth !== false && levels.length > 1 && !(op.contourFrom === 'shape' && op.shapeSide === 'on') ? Math.max(0, +op.finishAllow || 0) : null;
  const offs = []; for (let k = passes - 1; k >= 0; k--) offs.push(Math.max(0, +op.stockRadial || 0) + k * Math.max(0.01, +op.passStepover || R * 0.5) + (finAllow ?? 0));
  const finRadial = Math.max(0, +op.stockRadial || 0);
  const F = new Float32Array(n);
  const tolP = Math.max(0.001, +op.tolerance || 0.01);
  const rampTan = Math.tan(Math.max(0.5, Math.min(45, +op.rampAngle || 3)) * Math.PI / 180);
  const climb = op.climb !== false;
  const tabTop = bottom + Math.max(0, +op.tabHeight || 1);
  const tabsOn = !!op.tabs && !edgeMode && (op.contourFrom === 'shape' || op.side !== 'inner');
  // Kontur aus der gezeichneten Form (Reiter „Bereich“, ＋-Formen): Fräser außen an der Form, innen in der Form oder
  // mit der Mitte auf der Linie – unabhängig davon, wo das Modell liegt. Stellen, an denen der Fräser ins Modell oder in
  // eine rote (−) Fläche schneiden würde, werden ausgelassen.
  const shapeMode = op.contourFrom === 'shape';
  const shapeLoops = shapeMode ? (op.boundary?.shapes || []).filter(sh => sh.mode !== 'exclude').map(sh => ({ sh, p: shapeToPolygon(sh).flat() })).filter(o => o.p.length >= 6) : [];
  const shapeInfo = { small: 0, gouge: 0 };
  const excR = shapeMode ? regionMasks(op.boundary, g, ctx.meshPos).exc : null, excM = excR ? offsetMask(excR, g, R) : null;
  const revPts = (p) => { const r = []; for (let i = p.length - 2; i >= 0; i -= 2) r.push(p[i], p[i + 1]); return r; };
  function shapeItems(z, radial, CL) {
    const out = [], sd = op.shapeSide || 'outside';
    if (sd === 'on' && radial !== offs[offs.length - 1] && radial !== finRadial) return out;   // auf der Linie: nur eine Runde
    const d = sd === 'on' ? 0 : (sd === 'inside' ? -1 : 1) * (R + radial);
    for (const { sh, p: p0 } of shapeLoops) {
      let loop;
      if (sh.type === 'circle') {
        const r = sh.r + d;
        if (r < 0.01) { if (z === levels[0]) shapeInfo.small++; continue; }
        const k = Math.max(24, Math.ceil(Math.PI / Math.acos(Math.max(-1, 1 - Math.min(r, tolP) / r))));
        loop = []; for (let i = 0; i < k; i++) { const a = 2 * Math.PI * i / k; loop.push(sh.cx + r * Math.cos(a), sh.cy + r * Math.sin(a)); }
      } else {
        const p = polyArea(p0) < 0 ? revPts(p0) : p0.slice();
        loop = Math.abs(d) < 1e-9 ? p : Array.from(offsetPolyline(p, true, d, tolP).pts);
        if (!(polyArea(loop) > 1e-6)) { if (z === levels[0]) shapeInfo.small++; continue; }
      }
      loop.push(loop[0], loop[1]);
      // Gleichlauf: Material rechts der Fahrtrichtung – außen/auf der Linie im Uhrzeigersinn, innen gegen
      if ((sd !== 'inside') === climb) loop = revPts(loop);
      const pts = resample(loop, Math.max(0.1, h));
      const okAt = (x, y) => {
        const i = Math.floor((x - g.x0) / h), j = Math.floor((y - g.y0) / h);
        if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) return true;
        const k = j * g.nx + i;
        return !(CL[k] > z + 0.02) && !(excM && excM[k]);
      };
      let cur = []; const pcs = []; let allOk = true;
      for (let i = 0; i < pts.length; i += 2) {
        if (okAt(pts[i], pts[i + 1])) cur.push(pts[i], pts[i + 1]);
        else { allOk = false; if (i) shapeInfo.gouge += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]) / levels.length / offs.length; if (cur.length >= 4) pcs.push(cur); cur = []; }
      }
      if (cur.length >= 4) pcs.push(cur);
      // nur zusammenfügen, wenn das erste Stück wirklich am Anfang und das letzte wirklich am Ende liegt (sonst wäre die
      // Verbindung eine Sehne quer durchs Teil)
      const P0 = pcs[0], PL = pcs[pcs.length - 1], np = pts.length;
      if (!allOk && pcs.length > 1 && P0[0] === pts[0] && P0[1] === pts[1] && PL[PL.length - 2] === pts[np - 2] && PL[PL.length - 1] === pts[np - 1]) { const last = pcs.pop(); pcs[0] = last.concat(pcs[0].slice(2)); }
      for (const pc of pcs) out.push({ p: Array.from(arcPath(Float64Array.from(simplify(Float64Array.from(pc), 2, tolP * 0.5)), tolP, 0.0015)), closed: allOk, outer: sd !== 'inside' });
    }
    return out;
  }
  // alle Bahnen sammeln (je Ebene und seitlichem Durchgang), danach in der gewählten Reihenfolge fräsen
  const all = [];
  const collect = (z, li, radial, ri, fin) => {
    // „ab Kante“: Kanten, die auf dieser Höhe gefräst werden (Schlichtrunde: nur auf ihrer Endtiefe), und wie weit die
    // Bahn neben der Kante liegen darf (Fräserradius + Aufmaß + etwas für leicht schräge Wände)
    const act = edgeMode ? chains.filter(e => (fin ? Math.abs(e.bot - z) < 1e-6 : e.lv.some(v => Math.abs(v - z) < 1e-6))) : null;
    if (edgeMode && !act.length) return;
    const atBot = edgeMode ? act.some(e => Math.abs(e.bot - z) < 1e-6) : li === levels.length - 1;
    const edgeTol = (e) => R + radial + Math.max(0.5, 3 * h) + 0.18 * Math.max(0, e.top - z);
    const nearEdge = (x, y) => { for (const e of act) if (edgeDistXY(x, y, e.Q, e.closed) <= edgeTol(e)) { e.hit = true; return true; } return false; };
    const nearBox = (b) => act.some(e => { const t = edgeTol(e); return b[0] <= e.box[2] + t && b[2] >= e.box[0] - t && b[1] <= e.box[3] + t && b[3] >= e.box[1] - t; });
    const CL = cachedCL(ctx, 'c', tool, prof, radial, 0);
    const items = shapeMode ? shapeItems(z, radial, CL) : [];
    if (!shapeMode) {
    const hitsP = meshHits(ctx, prof, radial, 0);
    let hitsL = null;
    // Kontur folgt dem Modell; der Bereich (positive/negative Auswahl) schneidet sie danach nur zu
    // knapp über z: Auf Bodenhöhe ist der Boden frei (sonst gilt er als Wand, und die Kontur läuft am falschen Rand)
    for (let k = 0; k < n; k++) F[k] = CL[k] > NEG / 2 ? CL[k] - z - 1e-3 : -1;
    let loops = isoContours(F, g.nx, g.ny);
    // Außen-/Innenkonturen auswählen (Bauteil rechts der Fahrtrichtung -> Außenkontur im Uhrzeigersinn)
    const W = loops.map(L => { const p = new Float64Array(L.pts.length); for (let i = 0; i < p.length; i += 2) { p[i] = g.x0 + L.pts[i] * h; p[i + 1] = g.y0 + L.pts[i + 1] * h; } return { p, closed: L.closed, area: polyArea(p) }; });
    const sel = W.filter((L, i) => {
      if (edgeMode) { const b = [Infinity, Infinity, -Infinity, -Infinity]; for (let q = 0; q < L.p.length; q += 2) { b[0] = Math.min(b[0], L.p[q]); b[1] = Math.min(b[1], L.p[q + 1]); b[2] = Math.max(b[2], L.p[q]); b[3] = Math.max(b[3], L.p[q + 1]); } return nearBox(b); }
      if (op.side === 'none') return false;   // außen und innen aus
      // Bohrungen ignorieren (nur innen): Loch = Fräsermittelbahn + 2 × (Radius + Aufmaß); eckig: größte Seitenlänge
      if (op.ignoreHoles && op.side !== 'outer' && L.closed && L.area > 0) {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (let q = 0; q < L.p.length; q += 2) { x0 = Math.min(x0, L.p[q]); x1 = Math.max(x1, L.p[q]); y0 = Math.min(y0, L.p[q + 1]); y1 = Math.max(y1, L.p[q + 1]); }
        if (Math.max(x1 - x0, y1 - y0) + 2 * (R + radial) <= (+op.holeDia || 0) + 1e-6) return false;
      }
      if (!L.closed || Math.abs(L.area) < (R * R)) return op.side === 'all';
      const outerish = L.area < 0;
      if (op.side === 'inner') return !outerish;
      if (op.side === 'outer') return outerish && !W.some((M, j) => j !== i && M.closed && Math.abs(M.area) > Math.abs(L.area) && pointInPoly(L.p[0], L.p[1], M.p));
      return true;
    });
    for (const L of sel) {
      let p = Array.from(L.p);
      if (!climb) { const r = []; for (let i = p.length - 2; i >= 0; i -= 2) r.push(p[i], p[i + 1]); p = r; }
      // exakt an die Modellwand (glatt statt Rasterstufen); ungültige Punkte trennen die Schleife
      const chk = exactContour(p, z, hitsP, CL, g, tolP);
      // ungültige Punkte (und Punkte außerhalb des Bereichs) trennen die Schleife
      const inArea = (x, y) => { if (edgeMode && !nearEdge(x, y)) return false; if (!cmask) return true; const i = Math.floor((x - g.x0) / h), j = Math.floor((y - g.y0) / h); return i >= 0 && j >= 0 && i < g.nx && j < g.ny && !!cmask[j * g.nx + i]; };
      let cur = []; const pcs = [];
      let prevOk = false;
      for (let q = 0; q < chk.length; q += 3) {
        const okq = !!chk[q + 2] && inArea(chk[q], chk[q + 1]);
        // ab Kante: genau bis ans Ende der Kante (Grenze zwischen zwei Punkten halbieren), nicht nur bis zum letzten Punkt davor
        if (edgeMode && q && chk[q + 2] && chk[q - 1] && okq !== prevOk) {
          const ax = chk[q - 3], ay = chk[q - 2], bx = chk[q], by = chk[q + 1];
          let a = 0, b = 1;
          for (let k = 0; k < 12; k++) { const m = (a + b) / 2; if (inArea(ax + (bx - ax) * m, ay + (by - ay) * m) === prevOk) a = m; else b = m; }
          const t = prevOk ? a : b;
          cur.push(ax + (bx - ax) * t, ay + (by - ay) * t);
        }
        if (okq) cur.push(chk[q], chk[q + 1]); else { if (cur.length >= 4) pcs.push(cur); cur = []; }
        prevOk = okq;
      }
      if (cur.length >= 4) pcs.push(cur);
      // geschlossene Schleife, an der Bereichsgrenze aufgetrennt: letztes und erstes Stück gehören zusammen
      const Q0 = pcs[0], QL = pcs[pcs.length - 1];
      if (L.closed && pcs.length > 1 && chk[2] && inArea(chk[0], chk[1]) && chk[chk.length - 1] && inArea(chk[chk.length - 3], chk[chk.length - 2]) && Q0[0] === chk[0] && Q0[1] === chk[1] && QL[QL.length - 2] === chk[chk.length - 3] && QL[QL.length - 1] === chk[chk.length - 2]) { const last = pcs.pop(); pcs[0] = last.concat(pcs[0]); }
      let allOk = true; for (let q = 0; q < chk.length; q += 3) if (!chk[q + 2] || !inArea(chk[q], chk[q + 1])) { allOk = false; break; }
      // einzelne ungültige Punkte (z. B. an einer Ecke) trennen sonst die Schleife in Stücke ohne Rampe:
      // kurze Lücken schließen, wenn der direkte Weg frei ist
      // (Sehne an einer Rundung: höchstens Toleranz nach innen)
      const hitsG = radial >= tolP ? (hitsL ||= meshHits(ctx, prof, radial - tolP, 0)) : hitsP;
      const gapOk = (ax, ay, bx, by) => { const d = Math.hypot(bx - ax, by - ay); if (d > 4 * h) return false; for (let k = 0; k <= 8; k++) { const x = ax + (bx - ax) * k / 8, y = ay + (by - ay) * k / 8; if (hitsG(x, y, z) || !inArea(x, y)) return false; } return true; };
      for (let i = 0; i + 1 < pcs.length; i++) { const A = pcs[i], B = pcs[i + 1]; if (gapOk(A[A.length - 2], A[A.length - 1], B[0], B[1])) { pcs.splice(i, 2, A.concat(B)); i--; } }
      // (ein einzelner ungültiger Punkt genau am Anfang: Enden fast aufeinander – hauchdünne Lücke ist geschlossen)
      if (!allOk && L.closed && pcs.length === 1) { const A = pcs[0], ax = A[A.length - 2], ay = A[A.length - 1]; if (Math.hypot(A[0] - ax, A[1] - ay) <= 3 * tolP || gapOk(ax, ay, A[0], A[1])) { A.push(A[0], A[1]); allOk = true; } }
      const whole = pcs.length === 1 && allOk && L.closed;
      for (const pc of pcs) items.push({ p: Array.from(arcPath(Float64Array.from(pc), tolP, 0.0015, (x, y) => !hitsP(x, y, z))), closed: whole, outer: L.area < 0 });
    }
    }
    for (const it of items) {
      // sehr kurzes offenes Stück (zwischen zwei Stellen, an die der Fräser nicht kommt): zu kurz für eine Rampe. Steht
      // über ihm noch Material, kommt es nach den anderen Bahnen der Ebene dran (dann ist dort meist schon frei); sonst
      // wird es ausgelassen statt senkrecht ins Material zu tauchen
      it.short = !it.closed && polyLen(it.p) < Math.max(R, 0.3);
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < it.p.length; i += 2) { const x = it.p[i], y = it.p[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      all.push(Object.assign(it, { z, li, ri, fin, atBot, box: [x0, y0, x1, y1] }));
    }
  };
  levels.forEach((z, li) => { cb.progress?.(0.6 * li / levels.length, `Kontur Ebene ${li + 1}/${levels.length}`); offs.forEach((radial, ri) => collect(z, li, radial, ri, false)); });
  if (finAllow !== null) { if (edgeMode) new Set(chains.map(e => e.bot)).forEach(zb => collect(zb, levels.length, finRadial, 0, true)); else collect(bottom, levels.length, finRadial, 0, true); }
  // Reihenfolge: „Ebene für Ebene“ (alle Konturen einer Ebene, dann tiefer) oder „Kontur für Kontur“ (jede Kontur erst
  // ganz in die Tiefe, dann die nächste – weniger Wege). Eine Bahn wartet immer auf die darüber/außen liegenden Bahnen,
  // die mit ihr überlappen.
  const key = (it) => it.li * 1000 + it.ri;
  const near = (a, b) => a.box[0] <= b.box[2] + 2 * R && b.box[0] <= a.box[2] + 2 * R && a.box[1] <= b.box[3] + 2 * R && b.box[1] <= a.box[3] + 2 * R;
  // wirklich nah: Die Fräserbahnen kommen sich näher als 2R (+0,1 mm) – nur dann nimmt die eine Material über der anderen
  // weg. Das umgebende Rechteck allein (die Außenkontur umschließt alle Innenkonturen) machte sonst aus „Kontur für
  // Kontur“ wieder „Ebene für Ebene“.
  const sp = Math.min(0.25, Math.max(0.02, R / 2)), dNear = 2 * R + 0.1 + sp, cs = dNear;
  const cellsOf = (it) => {
    if (!it.cells) { it.cells = new Map(); const q = resample(it.p, sp); for (let i = 0; i < q.length; i += 2) { const c = Math.floor(q[i] / cs) * 100003 + Math.floor(q[i + 1] / cs); let a = it.cells.get(c); if (!a) it.cells.set(c, a = []); a.push(q[i], q[i + 1]); } }
    return it.cells;
  };
  const pathNear = (a, b) => {
    const A = cellsOf(a), B = cellsOf(b), [P, Q] = A.size < B.size ? [A, B] : [B, A];
    for (const [c, pa] of P) {
      const cx = Math.round(c / 100003), cy = c - cx * 100003;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const pq = Q.get((cx + dx) * 100003 + cy + dy); if (!pq) continue;
        for (let i = 0; i < pa.length; i += 2) for (let k = 0; k < pq.length; k += 2) if (Math.hypot(pa[i] - pq[k], pa[i + 1] - pq[k + 1]) < dNear) return true;
      }
    }
    return false;
  };
  const deps = all.map((it) => { const d = []; for (let j = 0; j < all.length; j++) if (key(all[j]) < key(it) && near(all[j], it) && pathNear(all[j], it)) d.push(j); return d; });
  const helixMode = op.entry === 'helix';
  const done = new Uint8Array(all.length), byDepth = op.cutOrder === 'depth' || helixMode;   // Spirale: Kontur für Kontur (sonst reißt sie ab)
  const lastRadial = offs[offs.length - 1];
  let last = null, shortSkip = 0, leadSkip = 0, pend = null;
  for (let cnt = 0; cnt < all.length; cnt++) {
    cb.progress?.(0.6 + 0.4 * cnt / all.length, `Kontur ${cnt + 1}/${all.length}`);
    let bi = -1, bd = Infinity, bk = Infinity, cont = false;
    for (let j = 0; j < all.length; j++) {
      if (done[j] || deps[j].some(d => !done[d])) continue;
      const it = all[j], d = pb.hasPos ? Math.hypot(it.p[0] - pb.x, it.p[1] - pb.y) : 0;
      const c = !!(byDepth && last && near(it, last) && key(it) > key(last));
      // zurückgestellte kurze Stücke nach den anderen gleichen Ranges
      const sh = bi >= 0 && !!it.later !== !!all[bi].later ? (it.later ? 1 : -1) : 0;
      if (byDepth && (c !== cont ? c : sh ? sh < 0 : d < bd)) { bi = j; bd = d; cont = c; continue; }
      if (!byDepth && (key(it) < bk || (key(it) === bk && (sh ? sh < 0 : d < bd)))) { bi = j; bd = d; bk = key(it); }
    }
    if (bi < 0) break;
    const it = all[bi];
    flush();
    if (it.short && !it.later && mv.enterHeight(it.p[0], it.p[1], it.z) - hts.clr > it.z + 0.05) { it.later = true; cnt--; continue; }
    done[bi] = 1;
    last = it;
    lift.setStock(S);   // Verbindungswege über dem aktuellen Stand (nicht über dem Rohteil vom Anfang)
    // Kontur taucht erst auf dieser Ebene auf, darüber steht aber noch Material (z. B. Außenkontur
    // unter einem Absatz): erst die Ebenen darüber auf derselben Bahn, damit jede Runde höchstens
    // eine Zustellung tief schneidet.
    // Spirale: Geht es auf einer anderen Kontur weiter, erst die flache Runde der vorigen (sonst steht dort ihr Keil noch,
    // auch im Rohteilstand, nach dem die Ebenen darüber gesucht werden). Geht sie hier weiter, ist der Keil kein Material
    // „darüber“ – die Spirale nimmt ihn mit.
    const zCont = helixMode && pend && helixCont(it, it.z) ? pend.z : Infinity;
    if (helixMode && pend && zCont === Infinity) { flatLap(); flush(); }
    if (op.multiDepth !== false && !it.fin) {
      let zMat = -Infinity;
      const q = resample(it.p, Math.max(0.5, R / 2));
      for (let i = 0; i < q.length; i += 2) zMat = Math.max(zMat, mv.enterHeight(q[i], q[i + 1], it.z) - hts.clr);
      for (const zu of levels) if (zu > it.z + 1e-6 && zu < zMat - 0.05 && zu < zCont - 1e-6) { cutItem(it, zu); flush(); }
    }
    cutItem(it, it.z);
    // Leerschnitt: letzte Runde (Fertigmaß, unterste Ebene) gleich noch einmal ohne Zustellung – nimmt ab, was der Fräser
    // beim ersten Mal weggedrückt hat
    if (op.springPass && (it.fin || (finAllow === null && it.atBot && offs[it.ri] === lastRadial))) { flush(); cutItem(it, it.z); }
  }
  flatLap();
  // „Spirale entlang der Kontur“: Der Fräser schraubt sich auf der Kontur hinunter – je Runde eine Zustellung tiefer
  // (bei kurzen Konturen höchstens im Rampenwinkel, dann mehr Runden), ohne flache Runde auf jeder Ebene. Erst auf der
  // untersten Ebene (oder bevor er die Kontur verlässt) eine volle Runde flach, die den Keil der Spirale wegnimmt.
  function helixLaps(loop, zFrom, z, feed) {
    const pts = resample(loop, 0.5), N = pts.length / 2 - 1;
    let L = 0; for (let i = 1; i <= N; i++) L += Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]);
    const perLap = Math.max(1e-3, Math.min(sdP, L * rampTan)), laps = Math.max(1, Math.ceil((zFrom - z) / perLap - 1e-6)), D = laps * L;
    let acc = 0;
    for (let r = 0; r < laps; r++) for (let i = 1; i <= N; i++) {
      acc += Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]);
      pb.push(MOVE.RAMP, pts[2 * i], pts[2 * i + 1], Math.max(z, zFrom - (zFrom - z) * acc / D), feed);
    }
    pend = { p: loop, z, feed };
  }
  // Spirale geht auf dieser Kontur weiter? (Fräser steht auf ihr, höher als z, höchstens eine Zustellung bzw. Material)
  function helixCont(it, z) {
    if (!it.closed || it.fin || !pb.hasPos || !(pb.z > z + 1e-6)) return null;
    const q = rotateLoop(it.p, pb.x, pb.y);
    return Math.hypot(q[0] - pb.x, q[1] - pb.y) < 0.05 && pb.z <= Math.max(z + sdP, mv.enterHeight(q[0], q[1], z) - hts.clr) + 0.05 ? q : null;
  }
  function flatLap() {
    if (!pend) return;
    const P = pend; pend = null;
    emitLoopWithRamp(pb, P.p, true, P.z, P.z, rampTan, P.feed, P.feed, +op.overlap || 1);
  }
  // Innenkreis (Bohrung): die Schneide läuft außen auf r + R – Mitte entsprechend langsamer (gleicher Vorschub an der
  // Schneide, wie die Vorschubkorrektur an Innenbögen in anderen CAM-Programmen)
  function arcFeed(it) {
    if (it.arcF !== undefined) return it.arcF;
    it.arcF = 1;
    if (!it.closed || it.outer || op.arcFeedComp === false) return 1;
    const P = it.p; let L = 0, A = 0, cx = 0, cy = 0;
    // Flächenschwerpunkt (die Punkte liegen ungleichmäßig: Bögen dicht, Geraden dünn)
    for (let i = 2; i < P.length; i += 2) { const cr = P[i - 2] * P[i + 1] - P[i] * P[i - 1]; L += Math.hypot(P[i] - P[i - 2], P[i + 1] - P[i - 1]); A += cr; cx += (P[i - 2] + P[i]) * cr; cy += (P[i - 1] + P[i + 1]) * cr; }
    if (Math.abs(A) < 1e-12) return 1;
    cx /= 3 * A; cy /= 3 * A;
    const r = L / (2 * Math.PI);
    // nur annähernd kreisrund (Fläche ≈ π r², alle Punkte nahe am Radius)
    if (!(r > 1e-3) || Math.abs(Math.abs(A / 2) - Math.PI * r * r) > 0.1 * Math.PI * r * r) return 1;
    for (let i = 0; i < P.length; i += 2) if (Math.abs(Math.hypot(P[i] - cx, P[i + 1] - cy) - r) > 0.1 * r + 0.02) return 1;
    it.arcF = Math.max(0.1, r / (r + R));
    return it.arcF;
  }
  function cutItem(it, z) {
        const feed = op.feed * arcFeed(it), rampFeed = (op.rampFeed || op.feed) * arcFeed(it);
        let p = it.p;
        const tabsHere = tabsOn && it.outer && it.closed && z < tabTop - 1e-6;
        if (helixMode) {
          // Fräser steht noch auf dieser Kontur (Ebene darüber, Spirale): gleich weiter hinunterschrauben
          const q = !tabsHere && helixCont(it, z);
          if (q) { helixLaps(q, pb.z, z, feed); return; }
          flatLap();
        }
        if (it.closed && pb.hasPos) p = rotateLoop(p, pb.x, pb.y);
        // neuer Einstieg (nicht auf der Bahn der Ebene darüber weiter): an der Stelle mit dem wenigsten Material darüber
        // beginnen – am besten, wo es schon frei ist (offene Seite, vorher geräumt), dann entfällt die lange Rampe
        if (it.closed && !(pb.hasPos && Math.hypot(pb.x - p[0], pb.y - p[1]) < 0.05 && pb.z >= z - 1e-6)) {
          const top0 = mv.enterHeight(p[0], p[1], z) - hts.clr;
          if (top0 > z + 0.05) {
            const q = resample(p, Math.max(1, R));
            let bx = p[0], by = p[1], bt = top0, bd = 0;
            for (let i = 0; i < q.length; i += 2) {
              const t = mv.enterHeight(q[i], q[i + 1], z) - hts.clr, d = pb.hasPos ? Math.hypot(q[i] - pb.x, q[i + 1] - pb.y) : 0;
              if (t < bt - 0.1 || (Math.abs(t - bt) <= 0.1 && d < bd)) { bt = t; bx = q[i]; by = q[i + 1]; bd = d; }
            }
            if (bt < top0 - 0.1) p = rotateLoop(p, bx, by);
          }
        }
        // Haltestege
        let zFn = null;
        if (tabsHere) {
          const pts = resample(p, 0.5); p = pts;
          const Ltot = polyLen(pts), N = Math.max(1, Math.round(+op.tabCount || 4)), half = (Math.max(0.5, +op.tabWidth || 4) + 2 * R) / 2;
          const cum = [0]; for (let i = 2; i < pts.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]));
          const centers = []; for (let k = 0; k < N; k++) centers.push((k + 0.5) * Ltot / N);
          zFn = (i) => (centers.some(c => Math.abs(cum[i] - c) < half) ? Math.max(z, tabTop) : z);
        }
        const x0 = p[0], y0 = p[1];
        // Rampe beginnt auf dem tatsächlichen Material über dem Startpunkt (aktueller Rohteilstand)
        const zFrom = mv.enterHeight(x0, y0, z) - hts.clr;
        // Bogen von der freien Seite (links bei Gleichlauf) – nur, wo er Platz hat: Der Bogen darf nicht ins Modell (bzw.
        // ins Aufmaß) schneiden, und am Bogenanfang muss es bis z frei sein (dort senkt der Fräser senkrecht ab). Sonst
        // ein kleinerer Bogen; passt keiner (enge Bohrung, Bereich noch nicht geräumt), Rampe wie bei „Rampe“.
        const sgn = climb ? 1 : -1;
        const arcAt = (x, y, ux, uy, rl, entry) => {
          const nL = climb ? [-uy, ux] : [uy, -ux], C = [x + rl * nL[0], y + rl * nL[1]], a0 = Math.atan2(y - C[1], x - C[0]);
          const pts = [];
          for (let k = 0; k <= 12; k++) { const a = entry ? a0 - sgn * Math.PI / 2 * (1 - k / 12) : a0 + sgn * Math.PI / 2 * k / 12; pts.push(C[0] + rl * Math.cos(a), C[1] + rl * Math.sin(a)); }
          return pts;
        };
        const hitsI = (op.entry === 'lead' || it.fin) && it.closed ? meshHits(ctx, prof, it.fin ? finRadial : offs[it.ri] ?? finRadial, 0) : null;
        const arcFree = (pts) => { for (let i = 0; i < pts.length - 2; i += 2) for (let s = 0; s < 4; s++) { const x = pts[i] + (pts[i + 2] - pts[i]) * s / 4, y = pts[i + 1] + (pts[i + 3] - pts[i + 1]) * s / 4; if (hitsI(x, y, z)) return false; } return true; };
        let leadIn = null, rlUse = 0;
        if (hitsI) {
          const tx = p[2] - p[0], ty = p[3] - p[1], tl = Math.hypot(tx, ty) || 1;
          for (let rl = Math.max(0.2, +op.leadRadius || Math.min(R, 2)); rl >= 0.1 - 1e-9 && !leadIn; rl /= 2) {
            const q = arcAt(x0, y0, tx / tl, ty / tl, rl, true);
            if (arcFree(q) && mv.enterHeight(q[0], q[1], z) - hts.clr <= z + 0.05) { leadIn = q; rlUse = rl; }
          }
          if (!leadIn) leadSkip++;
        }
        if (leadIn) {
          mv.transit(leadIn[0], leadIn[1], mv.enterHeight(leadIn[0], leadIn[1], z), z);
          for (let k = 2; k < leadIn.length; k += 2) pb.push(MOVE.LEAD, leadIn[k], leadIn[k + 1], z, op.feed);
          emitLoopWithRamp(pb, p, true, z, z, rampTan, feed, rampFeed, +op.overlap || 1, zFn);
          // Abfahrbogen (nur, wenn er frei ist – sonst hebt der Fräser direkt ab)
          const n2 = pb.n - 1, ex = pb.buf[n2 * STRIDE + 1], ey = pb.buf[n2 * STRIDE + 2], px = pb.buf[(n2 - 1) * STRIDE + 1], py = pb.buf[(n2 - 1) * STRIDE + 2];
          const ul = Math.hypot(ex - px, ey - py) || 1;
          for (let rl = rlUse; rl >= 0.1 - 1e-9; rl /= 2) {
            const q = arcAt(ex, ey, (ex - px) / ul, (ey - py) / ul, rl, false);
            if (arcFree(q)) { for (let k = 2; k < q.length; k += 2) pb.push(MOVE.LEAD, q[k], q[k + 1], z, op.feed); break; }
          }
        } else {
          // Fräser steht schon auf dieser Bahn (vorige Ebene derselben Kontur): von hier aus weiter nach unten rampen,
          // ohne Abheben und neues Eintauchen
          const onPath = pb.hasPos && Math.hypot(pb.x - x0, pb.y - y0) < 0.05 && pb.z >= z - 1e-6 && pb.z <= Math.max(zFrom, z) + 0.05;
          if (onPath && it.closed && !zFn && pb.z > z + 1e-6) {
            // liegt eine freie Stelle (kein Material über z) näher als die Rampe lang wäre: in der schon gefrästen Nut
            // dorthin, dort im Freien absenken, dann die Runde – statt der langen Rampe
            const q = resample(p, Math.max(0.5, R / 2)), rampLen = (pb.z - z) / rampTan;
            let acc = 0;
            for (let i = 2; i < q.length && acc < rampLen; i += 2) {
              acc += Math.hypot(q[i] - q[i - 2], q[i + 1] - q[i - 1]);
              if (acc < rampLen && mv.enterHeight(q[i], q[i + 1], z) - hts.clr <= z + 0.05) {
                for (let k = 2; k <= i; k += 2) pb.push(MOVE.LINK, q[k], q[k + 1], pb.z, feed);
                pb.push(MOVE.PLUNGE, q[i], q[i + 1], z, +op.plunge || feed);
                emitLoopWithRamp(pb, rotateLoop(p, q[i], q[i + 1]), true, z, z, rampTan, feed, rampFeed, +op.overlap || 1);
                return;
              }
            }
          }
          if (onPath) { emitLoopWithRamp(pb, p, it.closed, pb.z, z, rampTan, feed, rampFeed, +op.overlap || 1, zFn, Math.max(4 * R, 2)); return; }
          if (it.short && zFrom > z + 0.05) { shortSkip++; return; }
          if (pb.hasPos && Math.abs(pb.z - z) < 1e-6 && Math.hypot(pb.x - x0, pb.y - y0) < 2 * h) pb.push(MOVE.LINK, x0, y0, z, op.feed);
          else mv.transit(x0, y0, Math.max(zFrom, z) + hts.clr, Math.max(zFrom, z));
          if (helixMode && it.closed && !it.fin && !zFn && zFrom > z + 1e-6) helixLaps(p, zFrom, z, feed);
          else emitLoopWithRamp(pb, p, it.closed, Math.max(zFrom, z), z, rampTan, feed, rampFeed, +op.overlap || 1, zFn, Math.max(4 * R, 2));
        }
  }
  // runde Bohrungen: Hinweis auf die Helix-Bohrung (eine durchgehende Schraubenlinie statt Rampe + Runde je Ebene)
  const circ = new Set(all.filter(it => !shapeMode && arcFeed(it) < 1).map(it => `${Math.round(it.box[0] + it.box[2])},${Math.round(it.box[1] + it.box[3])}`)).size;
  if (circ && op.multiDepth !== false) warnings.push(`${circ} runde Bohrung(en): Mit „Helix“ (Bohrung fräsen) geht das meist schneller – eine durchgehende Schraubenlinie statt Rampe und Runde je Ebene.`);
  if (leadSkip) warnings.push(`Bogen von außen: An ${leadSkip} Stelle(n) ist neben der Kontur kein Platz für den Bogen (Modell zu nah oder dort noch Material) – dort fährt der Fräser mit der Rampe ein.`);
  if (edgeMode && !chains.length) warnings.push('Kontur ab Kante: noch keine Kante gewählt – „Kanten im Bild wählen“ und Kanten anklicken.');
  else if (edgeMode && chains.some(e => !e.hit)) warnings.push(`${chains.filter(e => !e.hit).length} Kante(n) ohne Bahn – unter der Kante ist keine freie Wand, oder der Fräser passt dort nicht hin.`);
  if (shapeMode && !shapeLoops.length) warnings.push('Kontur folgt der gezeichneten Form, aber im Reiter „Bereich“ ist keine Form (＋ bearbeiten) gezeichnet.');
  else if (shapeMode && shapeInfo.small) warnings.push(`${shapeInfo.small} Form(en) zu klein für den Fräser (Ø${fmt(2 * R)} mm) – dort keine Bahn.`);
  if (shapeMode && shapeInfo.gouge > 0.5) warnings.push(`Auf ${fmt(shapeInfo.gouge)} mm würde der Fräser ins 3D-Modell schneiden – dort ausgelassen.`);
  if (!pb.n && !(shapeMode && !shapeLoops.length) && !(edgeMode && !chains.length)) warnings.push('Keine Kontur gefunden (Seite/Bereich/Höhen prüfen).');
  return finish(ctx, prof, Sreal, pb, mv, warnings, { levels: levels.length });
}

// Gewählte Kanten (Q, closed, depth) zu Linien verbinden, wo sie an den Enden zusammenstoßen und gleich tief gefräst
// werden; dazu Höhe (oberster Punkt), Endtiefe und Umriss
function joinChains(list, defDepth) {
  const C = list.map(e => ({ Q: Array.from(e.Q), closed: !!e.closed, depth: e.depth != null && +e.depth > 0 ? +e.depth : defDepth }));
  const same = (Q, i, P, j) => Math.hypot(Q[i] - P[j], Q[i + 1] - P[j + 1], Q[i + 2] - P[j + 2]) < 1e-3;
  const rev = (Q) => { const r = []; for (let i = Q.length - 3; i >= 0; i -= 3) r.push(Q[i], Q[i + 1], Q[i + 2]); return r; };
  for (let again = true; again;) {
    again = false;
    for (let a = 0; a < C.length && !again; a++) for (let b = 0; b < C.length && !again; b++) {
      const A = C[a], B = C[b];
      if (a === b || A.closed || B.closed || A.depth !== B.depth) continue;
      const ea = A.Q.length - 3, eb = B.Q.length - 3;
      let Q = null;
      if (same(A.Q, ea, B.Q, 0)) Q = A.Q.concat(B.Q.slice(3));
      else if (same(A.Q, ea, B.Q, eb)) Q = A.Q.concat(rev(B.Q).slice(3));
      else if (same(A.Q, 0, B.Q, eb)) Q = B.Q.concat(A.Q.slice(3));
      else if (same(A.Q, 0, B.Q, 0)) Q = rev(B.Q).concat(A.Q.slice(3));
      if (!Q) continue;
      A.Q = Q; A.closed = same(Q, 0, Q, Q.length - 3); C.splice(b, 1); again = true;
    }
  }
  for (const e of C) {
    let top = -Infinity, bot = Infinity; const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < e.Q.length; i += 3) { top = Math.max(top, e.Q[i + 2]); bot = Math.min(bot, e.Q[i + 2]); box[0] = Math.min(box[0], e.Q[i]); box[1] = Math.min(box[1], e.Q[i + 1]); box[2] = Math.max(box[2], e.Q[i]); box[3] = Math.max(box[3], e.Q[i + 1]); }
    Object.assign(e, { top, bot: bot - e.depth, box, hit: false });
  }
  return C;
}

// ---------------------------------------------------------------------------
// 3D-Tasche: klassisches konturparalleles Ausräumen je Z-Ebene, von innen nach außen

export async function opPocket(ctx, op, tool, Sin, cb) {
  if (op.rough === false) return finishOnly(ctx, op, tool, Sin, cb);
  const g = ctx.grid, prof = toolProfile(tool), R = prof.R, h = g.h, n = g.n, warnings = [];
  const hts = heights(ctx, op);
  const radial = Math.max(0, +op.stockRadial || 0), axial = Math.max(0, +op.stockAxial || 0);
  const CL = cachedCL(ctx, 'k', tool, prof, radial, axial);
  const drop = makeDropCutter(ctx.Hk, g, prof, { radial, axial });
  const cmask = centerMask(op.boundary, g, ctx.meshPos, R);
  const step = Math.min(+op.stepdown || prof.flute, prof.flute);
  const flats = op.flatDetect ? flatLevels(ctx.Hc, g, hts.bottom - axial, hts.top, Math.max(20, Math.PI * (R / h) * (R / h) * 0.25)).map(z => z + axial) : [];
  const side = sideRule(op.boundary, ctx.stock.zmax);
  // Schicht über dem Modell (band) erst nach der Ebene darunter: dann ist ringsum frei und der Fräser kommt von der Seite
  const levels = flatAfterNext(withLimits(adaptiveLevels(hts.top, hts.bottom, step, flats, !!op.evenStepdown, modelTopIn(CL, cmask)), side.limits, hts), (l) => !!l.band);
  const so = Math.max(0.05, Math.min(+op.stepover || R, 2 * R * 0.95)) / h;
  const pb = new PathBuilder();
  const lift = new LiftMap(g, CL, R);
  const S = Sin.slice();
  const mv = new Mover(pb, op, hts, lift, S, g, R, ctx.Hc);
  const sim = new StockSim(g, S, prof);
  const rampTan = Math.tan(Math.max(0.5, Math.min(45, +op.rampAngle || 3)) * Math.PI / 180);
  const tol = Math.max(0.001, +op.tolerance || 0.01);
  const rr = Math.max(0, R / h - 1.2) ** 2;
  const zig = op.pocketPattern === 'zigzag';
  const linkFeed = Math.max(+op.feed || 0, +op.linkFeed || 0);
  const cellK = (x, y) => { const i = Math.floor((x - g.x0) / h), j = Math.floor((y - g.y0) / h); return i < 0 || j < 0 || i >= g.nx || j >= g.ny ? -1 : j * g.nx + i; };
  // Unten bleiben statt abheben: Weg auf Schnitthöhe frei (kein Bauteil, kein Material mehr über z unter dem Fräser)
  // und nicht weit (Verbindung im Vorschub statt Eilgang)
  const stayLink = (x, y, z) => {
    if (!pb.hasPos || Math.abs(pb.z - z) > 1e-6) return false;
    const L = Math.hypot(x - pb.x, y - pb.y);
    if (L < 1e-6 || L > Math.max(20, 4 * R)) return false;
    const m = Math.max(1, Math.ceil(L / (h * 2)));
    for (let s2 = 0; s2 <= m; s2++) {
      const px = pb.x + (x - pb.x) * s2 / m, py = pb.y + (y - pb.y) * s2 / m, k = cellK(px, py);
      if (k < 0 || CL[k] > z + 1e-4 || materialTop(S, ctx.Hc, g, px, py, R) > z + 0.02) return false;
    }
    return true;
  };
  let li = 0;
  for (const lv of levels) {
    const z = lv.z;
    cb.progress?.(li++ / levels.length, `Tasche Ebene ${li}/${levels.length}  Z=${z.toFixed(2)}`);
    const A = new Uint8Array(n); let cntA = 0;
    for (let k = 0; k < n; k++) { const a = CL[k] <= z + 1e-4 && (!cmask || cmask[k]) ? 1 : 0; A[k] = a; cntA += a; }
    if (!side.all) cntA = filterRule(A, ctx.Hc, g, z, side, CL, R);
    if (!cntA) continue;
    let reachSrc = A;
    if (lv.flat) { reachSrc = new Uint8Array(n); for (let k = 0; k < n; k++) if (A[k] && !(CL[k] <= lv.zNext + 1e-4)) reachSrc[k] = 1; }
    const reach = edt(reachSrc, g.nx, g.ny);
    // Schicht über dem Modell: Werkzeugmitten nur über dem Modell und knapp daneben (sonst hätte der Bereich keinen Rand
    // für die Ringe – ringsum ist auf dieser Höhe alles erlaubt)
    if (lv.band) { const lim = (R / h + 1) ** 2; for (let k = 0; k < n; k++) if (A[k] && reach[k] > lim) { A[k] = 0; cntA--; } if (cntA <= 0) continue; }
    let M = new Uint8Array(n), cntM = 0;
    for (let k = 0; k < n; k++) { const m = (S[k] > z + 0.005 && reach[k] <= rr) ? 1 : 0; M[k] = m; cntM += m; }
    if (!cntM) continue;
    if (lv.flat) {
      // Zusatzebene (ebene Fläche): übriges Material über dieser Höhe steht noch -> Hindernis, keine Luft
      const O = new Uint8Array(n), farR = (R / h + 1) ** 2; let co = 0;
      for (let k = 0; k < n; k++) if (S[k] > z + 0.005 && !M[k] && reach[k] > farR) { O[k] = 1; co++; }
      if (co) { const dO = edt(O, g.nx, g.ny), lim = (R / h + 0.5) ** 2; for (let k = 0; k < n; k++) if (A[k] && dO[k] <= lim) { A[k] = 0; cntA--; } }
      if (cntA <= 0) continue;
    }
    lift.setStock(S);
    // Abstand zur gesperrten Zone und Nähe zum Material
    const notA = new Uint8Array(n); for (let k = 0; k < n; k++) notA[k] = A[k] ? 0 : 1;
    // Rasterrand als Grenze: ohne gesperrte Zelle (Ebene über dem Modell) wäre der Abstand sonst überall unendlich – keine Ringe
    for (let i = 0; i < g.nx; i++) { notA[i] = 1; notA[(g.ny - 1) * g.nx + i] = 1; } for (let j = 0; j < g.ny; j++) { notA[j * g.nx] = 1; notA[j * g.nx + g.nx - 1] = 1; }
    const dA = edt(notA, g.nx, g.ny);
    const D = new Float32Array(n); let dmax = 0;
    const dM = edt(M, g.nx, g.ny), near = (R / h + 1) ** 2;
    for (let k = 0; k < n; k++) { D[k] = Math.sqrt(dA[k]); if (dM[k] <= near && D[k] > dmax && D[k] < 1e9) dmax = D[k]; }
    const d0 = 1.0;
    const lev = []; for (let d = d0; d <= dmax + 1e-6; d += so) lev.push(d);
    if (!lev.length) continue;
    // Zickzack: Fläche mit parallelen Bahnen, an den Wänden nur die äußerste Runde (sauberer Rand)
    if (zig) lev.length = 1;
    const per = isoContoursMulti(D, g.nx, g.ny, lev);
    const items = [];
    for (let q = lev.length - 1; q >= 0; q--) {
      for (const L of per[q]) {
        // nur Abschnitte mit Material in Reichweite
        let cur = []; const pcs = [];
        for (let i = 0; i < L.pts.length; i += 2) {
          const ii = Math.min(g.nx - 1, Math.max(0, Math.floor(L.pts[i]))), jj = Math.min(g.ny - 1, Math.max(0, Math.floor(L.pts[i + 1])));
          if (dM[jj * g.nx + ii] <= near) cur.push(g.x0 + L.pts[i] * h, g.y0 + L.pts[i + 1] * h);
          else { if (cur.length >= 4) pcs.push(cur); cur = []; }
        }
        if (cur.length >= 4) pcs.push(cur);
        const whole = pcs.length === 1 && pcs[0].length === L.pts.length && L.closed;
        for (const pc of pcs) {
          // Rasterzacken der Abstandslinie glätten (danach wie bisher jeden Punkt prüfen), Bögen zusammenfassen
          const chk = safeLoopPoints(smoothWorld(pc, whole, 3), drop, z, CL, g);
          const ok = []; for (let i = 0; i < chk.length; i += 3) if (chk[i + 2]) ok.push(chk[i], chk[i + 1]);
          let lenOk = 0; for (let i = 2; i < ok.length; i += 2) lenOk += Math.hypot(ok[i] - ok[i - 2], ok[i + 1] - ok[i - 1]);
          if (ok.length >= 4 && lenOk >= 0.5) items.push({ k: q, p: Array.from(arcPath(Float64Array.from(ok), tol, 0.0015, (x, y) => drop(x, y, z + 0.001) <= z + 0.001)), closed: whole && ok.length === pc.length });   // Stück ohne Länge: kein Einstich für nichts
        }
      }
    }
    // innen nach außen, innerhalb einer Stufe nächstgelegen
    const mark = pb.n, startPos = pb.hasPos ? pb.pos : null;
    let simIdx = mark, simCur = startPos;
    const loopHasMat = (pp, closed, zz) => {
      const m = (x, y) => materialTop(S, ctx.Hc, g, x, y, R) > zz + 0.005, np = pp.length;
      for (let i = 0; i < np; i += 2) {
        const ax = pp[i], ay = pp[i + 1];
        if (m(ax, ay)) return true;
        const j = i + 2 < np ? i + 2 : closed ? 0 : -1; if (j < 0) break;
        const bx = pp[j], by = pp[j + 1], ns = Math.ceil(Math.hypot(bx - ax, by - ay) / h);
        for (let t = 1; t < ns; t++) if (m(ax + (bx - ax) * t / ns, ay + (by - ay) * t / ns)) return true;
      }
      return false;
    };
    const flush = () => { if (pb.n > simIdx) { simCur = sim.run(pb.buf.subarray(simIdx * STRIDE, pb.n * STRIDE), simCur || [pb.buf[simIdx * STRIDE + 1], pb.buf[simIdx * STRIDE + 2], hts.safeZ]); simIdx = pb.n; } };
    if (zig) zigzagLevel(z, D, dM, near, d0, flush);
    for (let q = lev.length - 1; q >= 0; q--) {
      const grp = items.filter(it => it.k === q);
      for (const it of nearestOrder(grp, (o) => [o.p[0], o.p[1]], pb.hasPos ? [pb.x, pb.y] : null)) {
        flush();
        // Runde ohne Material mehr im Fräserkreis (die Runden davor haben es schon weggenommen – „Material in Reichweite“
        // oben gilt für den Stand am Ebenenanfang): auslassen. Lückenlos alle Rasterweite geprüft, sonst bliebe Material
        // stehen. Prüfung 03.12.2026: dome je Ebene eine leere Runde von 224 mm hinter dem Rohteilrand.
        if (!loopHasMat(it.p, it.closed, z)) continue;
        let p = it.p;
        if (it.closed && pb.hasPos) p = rotateLoop(p, pb.x, pb.y);
        const x0 = p[0], y0 = p[1];
        const mtop = materialTop(S, ctx.Hc, g, x0, y0, R);
        const needRamp = mtop > z + 0.05;
        const near2 = pb.hasPos && Math.abs(pb.z - z) < 1e-6 && Math.hypot(pb.x - x0, pb.y - y0) <= so * h * 1.6 + 1e-6;
        if (near2) pb.push(MOVE.LINK, x0, y0, z, op.feed);
        else if (stayLink(x0, y0, z)) pb.push(MOVE.LINK, x0, y0, z, linkFeed);
        else if (needRamp && sideEntry(x0, y0, p, z)) { /* seitlich aus dem schon geräumten Bereich angefahren */ }
        else if (needRamp) {
          const zr = mtop + 0.2;
          mv.transit(x0, y0, zr + hts.clr, zr);
        } else mv.transit(x0, y0, mv.enterHeight(x0, y0, z), z);
        emitLoopWithRamp(pb, p, it.closed, needRamp && !near2 ? Math.max(z, pb.z) : z, z, rampTan, op.feed, op.rampFeed || op.feed, 0, null, Math.max(4 * R, 2));
      }
    }
    flush();
    if (pb.n > mark) cb.chunk?.(pb.buf.slice(mark * STRIDE, pb.n * STRIDE));
  }
  const fin = op.finish && pb.n ? await runFinish(ctx, op, tool, prof, hts, S, pb, mv, sim, cb, warnings, Sin) : null;
  mv.retract();
  if (!pb.n) warnings.push('Kein Material im Bereich gefunden – nichts zu tun.');
  // Steht über dem Bahnanfang noch Material: daneben eine schon freie Stelle suchen (bis 2 × Radius weg, Weg dorthin frei
  // vom Modell), dort absenken und seitlich an den Anfang fahren – statt schräg einzutauchen. Bevorzugt entgegen der
  // Fahrtrichtung (dann geht es geradeaus weiter).
  function sideEntry(x0, y0, p, z) {
    const tx = p.length >= 4 ? p[2] - x0 : 1, ty = p.length >= 4 ? p[3] - y0 : 0, tl = Math.hypot(tx, ty) || 1;
    let best = null, bd = Infinity;
    for (const f of [0.6, 1, 1.4, 2]) {
      for (let a = 0; a < 16; a++) {
        const ca = Math.cos(a * Math.PI / 8), sa = Math.sin(a * Math.PI / 8), x = x0 + f * R * ca, y = y0 + f * R * sa, k = cellK(x, y);
        if (k < 0 || !(CL[k] <= z + 1e-4) || materialTop(S, ctx.Hc, g, x, y, R) > z + 0.05) continue;
        let okp = true; const ns = Math.max(2, Math.ceil(f * R / h));
        for (let q = 1; q < ns && okp; q++) { const kq = cellK(x + (x0 - x) * q / ns, y + (y0 - y) * q / ns); if (kq < 0 || !(CL[kq] <= z + 1e-4)) okp = false; }
        if (!okp) continue;
        const d = f + 0.3 * (ca * tx + sa * ty) / tl;
        if (d < bd) { bd = d; best = [x, y]; }
      }
      if (best) break;
    }
    if (!best) return false;
    mv.transit(best[0], best[1], mv.enterHeight(best[0], best[1], z), z);
    pb.push(MOVE.CUT, x0, y0, z, op.feed);
    return true;
  }
  // Zickzack-Ebene: parallele Bahnen über alles, was mindestens einen Bahnabstand von der Wandrunde entfernt ist und
  // Material in Reichweite hat; Wende auf Schnitthöhe, Einstieg ins volle Material schräg entlang der Bahn
  function zigzagLevel(z, D, dM, nearC, d0, flush) {
    const Z = new Uint8Array(n); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
      const k = j * g.nx + i;
      if (!(D[k] >= d0 + so * 0.9 && D[k] < 1e9 && dM[k] <= nearC)) continue;
      Z[k] = 1; const x = g.x0 + (i + 0.5) * h, y = g.y0 + (j + 0.5) * h;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (!(x1 >= x0)) return;
    const a = (+op.angle || 0) * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a), vx = -uy, vy = ux;
    let umin = Infinity, umax = -Infinity, vmin = Infinity, vmax = -Infinity;
    for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) { const u = x * ux + y * uy, v = x * vx + y * vy; umin = Math.min(umin, u); umax = Math.max(umax, u); vmin = Math.min(vmin, v); vmax = Math.max(vmax, v); }
    const sp = so * h, nl = Math.max(1, Math.ceil((vmax - vmin) / sp)), dv = (vmax - vmin) / nl, nu = Math.max(2, Math.ceil((umax - umin) / (h * 0.5)));
    const runs = [];
    for (let l = 0; l <= nl; l++) {
      const v = vmin + l * dv; let cur = null;
      for (let q = 0; q <= nu; q++) {
        const u = umin + (umax - umin) * q / nu, x = u * ux + v * vx, y = u * uy + v * vy, k = cellK(x, y);
        if (k >= 0 && Z[k]) { if (!cur) { cur = { l, a: [x, y], b: [x, y] }; runs.push(cur); } cur.b = [x, y]; } else cur = null;
      }
    }
    const todo = runs.filter(r => Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]) > h);
    const clFree = (ax, ay, bx, by) => { const L = Math.hypot(bx - ax, by - ay), m = Math.max(1, Math.ceil(L / h)); for (let s2 = 0; s2 <= m; s2++) { const k = cellK(ax + (bx - ax) * s2 / m, ay + (by - ay) * s2 / m); if (k < 0 || CL[k] > z + 1e-4) return false; } return true; };
    while (todo.length) {
      // nächstes Bahnstück: nächstgelegenes Ende (Bahn wird dafür ggf. umgedreht) – ergibt Zickzack je Bereich
      let bi = 0, rev = false, bd = Infinity;
      if (pb.hasPos) for (let i = 0; i < todo.length; i++) for (const r2 of [false, true]) { const p0 = r2 ? todo[i].b : todo[i].a, d = Math.hypot(p0[0] - pb.x, p0[1] - pb.y); if (d < bd) { bd = d; bi = i; rev = r2; } }
      const r = todo.splice(bi, 1)[0], A0 = rev ? r.b : r.a, B0 = rev ? r.a : r.b;
      flush();
      const turn = pb.hasPos && Math.abs(pb.z - z) < 1e-6 && bd <= 2 * sp + 1e-6 && clFree(pb.x, pb.y, A0[0], A0[1]);
      if (turn) pb.push(MOVE.CUT, A0[0], A0[1], z, op.feed);
      else if (stayLink(A0[0], A0[1], z)) pb.push(MOVE.LINK, A0[0], A0[1], z, linkFeed);
      else {
        const mtop = materialTop(S, ctx.Hc, g, A0[0], A0[1], R);
        if (mtop > z + 0.05) {
          // Material über dem Einstieg: hin und her entlang der Bahn absenken (Rampe), dann vom Anfang aus fräsen
          const zr = mtop + 0.2, L = Math.hypot(B0[0] - A0[0], B0[1] - A0[1]);
          mv.transit(A0[0], A0[1], zr + hts.clr, zr);
          const Lr = Math.min(L, Math.max(2 * R, 1)), ex = A0[0] + (B0[0] - A0[0]) * Lr / L, ey = A0[1] + (B0[1] - A0[1]) * Lr / L;
          let zc = zr, atEnd = false, guard = 0;
          while (zc > z + 1e-6 && guard++ < 1000) { zc = Math.max(z, zc - Lr * rampTan); atEnd = !atEnd; pb.push(MOVE.RAMP, atEnd ? ex : A0[0], atEnd ? ey : A0[1], zc, op.rampFeed || op.feed); }
          if (atEnd) pb.push(MOVE.CUT, A0[0], A0[1], z, op.feed);
        } else mv.transit(A0[0], A0[1], mv.enterHeight(A0[0], A0[1], z), z);
      }
      pb.push(MOVE.CUT, B0[0], B0[1], z, op.feed);
    }
  }
  return { moves: pb.result(), warnings, Sout: S, info: { levels: levels.length, simEvents: sim.events, finishFrom: fin ? fin.startN : -1, finishLevels: fin?.levels || 0, finishTool: fin?.newTool ? op.finishToolId : null } };
}
void openMask;
