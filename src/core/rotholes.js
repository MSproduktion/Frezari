// Bohrungen quer zur Drehachse (4-Achs, seit 15.11.2026): Bohren, Helix (Bohrung fräsen) und Gewinde quer.
// Bewährtes Vorgehen „3+1“: Die Drehachse dreht die Bohrung nach oben und bleibt stehen, dann arbeitet das Werkzeug wie
// in der 3-Achs-Einrichtung (dieselben Operationen „Bohren“, „Bohrung fräsen (Helix)“, „Gewindefräsen“ im gedrehten
// Rahmen). Gedreht wird nur auf Sicherheitshöhe. Futter und Spannmutter werden je Bohrung geprüft.
//
// Bohrung = { dx (Abstand der Achse vom rechten Teil-Ende), d: [dy, dz] (Achsrichtung bei A 0), t (seitliche Lage = Y bei
// A = aDeg), s0/s1 (Grund/Oberkante = Höhe über der Drehachse bei A = aDeg), r, internal, aDeg, manual? }
import { MOVE, STRIDE } from './toolpath.js';
import { toolBodyParts, rotX, faceAxis, fitCircle2 } from './rotary.js';

const RAD = Math.PI / 180;
const num = (v, d = 0) => (Number.isFinite(+v) ? +v : d);
const fmtMM = (v, n = 2) => { const k = 10 ** n; return String(Math.round(v * k) / k).replace('.', globalThis.FW_DEC === '.' ? '.' : ','); };
const normA = (a) => ((Math.round(a * 1000) / 1000) % 360 + 360) % 360;

// Angeklickte Bohrung oder Zapfen quer zur Drehachse: Achse d (zeigt aus der Öffnung bzw. zum freien Ende des Zapfens),
// Lage und Maße. point = angeklickter Punkt, view = Blickrichtung der Kamera (beides wahlweise, für durchgehende Bohrungen:
// Öffnung auf der Seite, von der man schaut). Liefert { dx, d: [dy, dz], t, s0, s1, r, internal, aDeg } oder null.
//  dx = Abstand der Achse vom rechten Teil-Ende, t = seitliche Lage (Y der Maschine bei A = aDeg), s0/s1 = Grund und
//  Oberkante als Höhe über der Drehachse (Z der Maschine bei A = aDeg), aDeg = Drehwinkel, bei dem die Achse nach oben zeigt.
export function radialHoleFromTris(tris, xPartR, point = null, view = null) {
  const fa = faceAxis(tris);
  if (!fa || fa.kind !== 'round' || Math.abs(fa.dir[0]) > 0.02) return null;
  let dy = fa.dir[1], dz = fa.dir[2]; const l = Math.hypot(dy, dz); dy /= l; dz /= l;
  const proj = () => { let s0 = Infinity, s1 = -Infinity; const pts = []; for (let i = 0; i < tris.length; i += 3) { const y = tris[i + 1], z = tris[i + 2], s = dy * y + dz * z; if (s < s0) s0 = s; if (s > s1) s1 = s; pts.push([tris[i], dz * y - dy * z]); } return { s0, s1, pts }; };
  let q = proj();
  // Öffnung = das Ende weiter weg von der Drehachse; gleich weit (durchgehend): Seite des Klicks bzw. zur Kamera
  let flip = false;
  if (Math.abs(Math.abs(q.s1) - Math.abs(q.s0)) > 0.05 * Math.max(1, Math.abs(q.s1 - q.s0))) flip = Math.abs(q.s0) > Math.abs(q.s1);
  else if (view && Math.abs(view[1] * dy + view[2] * dz) > 0.05) flip = view[1] * dy + view[2] * dz > 0;
  else if (point) flip = dy * point[1] + dz * point[2] < (q.s0 + q.s1) / 2;
  if (flip) { dy = -dy; dz = -dz; q = proj(); }
  const c = fitCircle2(q.pts);
  if (!c || !(c.r > 0.05)) return null;
  // innen (Bohrung): Flächennormalen zeigen zur Achse
  let inw = 0;
  for (let o = 0; o + 8 < tris.length; o += 9) {
    const ux = tris[o + 3] - tris[o], uy = tris[o + 4] - tris[o + 1], uz = tris[o + 5] - tris[o + 2], vx = tris[o + 6] - tris[o], vy = tris[o + 7] - tris[o + 1], vz = tris[o + 8] - tris[o + 2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const mx = (tris[o] + tris[o + 3] + tris[o + 6]) / 3, my = (tris[o + 1] + tris[o + 4] + tris[o + 7]) / 3, mz = (tris[o + 2] + tris[o + 5] + tris[o + 8]) / 3;
    inw += n[0] * (mx - c.c[0]) + (dz * n[1] - dy * n[2]) * ((dz * my - dy * mz) - c.c[1]);
  }
  let aDeg = Math.atan2(dy, dz) / RAD; aDeg = ((Math.round(aDeg * 1000) / 1000) % 360 + 360) % 360;
  const r5 = (v) => Math.round(v * 1e5) / 1e5;
  return { dx: r5(xPartR - c.c[0]), d: [r5(dy), r5(dz)], t: r5(c.c[1]), s0: r5(q.s0), s1: r5(q.s1), r: Math.round(c.r * 1e4) / 1e4, internal: inw < 0, aDeg };
}

// Öffnung einer Bohrung prüfen (nach radialHoleFromTris): Liegt das Teil nicht mittig, ist die Öffnung nicht immer das
// Ende weiter weg von der Drehachse. Mit dem ganzen Modell: Trifft der Strahl von oben in der Bohrungsmitte gleich oben
// auf eine Fläche an oder über der Oberkante, ist die Bohrung oben zu – dann zeigt die Öffnung nach unten: umdrehen (A + 180°).
export function fixHoleOpening(hh, pos, xPartR) {
  if (!hh || !hh.internal || !pos) return hh;
  const z = surfaceAt(pos, xPartR - hh.dx, hh.t, hh.aDeg);
  if (z == null || z < hh.s1 - 0.3) return hh;          // oben frei (der Strahl geht in die Bohrung hinein)
  return Object.assign({}, hh, { d: [-hh.d[0] || 0, -hh.d[1] || 0], t: -hh.t || 0, s0: -hh.s1, s1: -hh.s0, aDeg: normA(hh.aDeg + 180) });
}

// Alle Bohrungen und Zapfen quer zur Drehachse im Modell (Flächengruppen wie beim Anklicken). STEP teilt Zylinder oft in
// Halbschalen: Gruppen auf derselben Achse mit gleichem Ø werden zusammengefasst. Nur echte Zylinder (Abweichung vom
// Kreis klein) mit genug Umfang (über 145°) – Rundungen und Kegel (Senkungen) fallen heraus.
export function findRadialHoles(pos, groups, xPartR) {
  if (!pos || !groups) return [];
  const by = new Map();
  for (let t = 0; t < pos.length / 9; t++) { const g = groups[t]; let a = by.get(g); if (!a) by.set(g, (a = [])); a.push(t); }
  const tris = (ts) => { const T = new Float32Array(ts.length * 9); ts.forEach((t, i) => T.set(pos.subarray(t * 9, t * 9 + 9), i * 9)); return T; };
  // gleiche Achse, gleicher Ø und die Stücke berühren sich entlang der Achse (Halbschalen); zwei Bohrungen auf derselben
  // Achse mit Abstand (Kolben: Bolzenbohrung links und rechts) bleiben getrennt – jede wird von ihrer Seite gebohrt
  const same = (a, b) => sameHoleLine(a, b, 0.2);
  const cl = [];
  for (const ts of by.values()) {
    if (ts.length < 4) continue;                 // ebene Fläche (Rechteck = 2 Dreiecke)
    const hh = radialHoleFromTris(tris(ts), xPartR);
    if (!hh) continue;
    const k = cl.find(o => same(o.hh, hh));
    if (k) k.ts.push(...ts); else cl.push({ hh, ts: ts.slice() });
  }
  const out = [];
  for (const k of cl) {
    const T = tris(k.ts), hh = k.ts.length === 0 ? null : radialHoleFromTris(T, xPartR);
    if (!hh) continue;
    // Abweichung vom Kreis und Umfang (Winkel um die Bohrungsachse)
    const cx = xPartR - hh.dx, [dy, dz] = hh.d, angs = [];
    let err = 0;
    for (let i = 0; i < T.length; i += 3) {
      const u = T[i] - cx, v = dz * T[i + 1] - dy * T[i + 2] - hh.t;
      err = Math.max(err, Math.abs(Math.hypot(u, v) - hh.r)); angs.push(Math.atan2(v, u));
    }
    if (err > Math.max(0.03, 0.02 * hh.r)) continue;
    angs.sort((a, b) => a - b);
    let gap = angs[0] + 2 * Math.PI - angs[angs.length - 1];
    for (let i = 1; i < angs.length; i++) gap = Math.max(gap, angs[i] - angs[i - 1]);
    if (2 * Math.PI - gap < 0.8 * Math.PI) continue;
    out.push(fixHoleOpening(hh, pos, xPartR));
  }
  return out.sort((a, b) => a.aDeg - b.aDeg || a.dx - b.dx);
}

// Liegen zwei Bohrungen auf derselben Achse und überlappen sie entlang der Achse (bis gap Abstand)? Auch von der anderen
// Seite gesehen (A + 180°: Richtung und seitliche Lage gespiegelt, Höhen mit umgekehrtem Vorzeichen).
export function sameHoleLine(a, b, gap = 0.05) {
  const dot = a.d[0] * b.d[0] + a.d[1] * b.d[1];
  if (Math.abs(dot) < 0.999 || Math.abs(a.r - b.r) > 0.05 || Math.abs(a.dx - b.dx) > 0.05) return false;
  const flip = dot < 0;
  if (Math.abs(a.t - (flip ? -b.t : b.t)) > 0.05) return false;
  const b0 = flip ? -b.s1 : b.s0, b1 = flip ? -b.s0 : b.s1;
  return Math.min(a.s1, b1) - Math.max(a.s0, b0) > -gap;
}

// Höchste Stelle des Modells über dem Punkt (x, y) bei Drehung A = aDeg (Strahl von oben); null = dort kein Modell.
export function surfaceAt(pos, x, y, aDeg) {
  const P = rotX(pos, aDeg * RAD);
  let best = null;
  for (let o = 0; o + 8 < P.length; o += 9) {
    const x0 = P[o], y0 = P[o + 1], x1 = P[o + 3], y1 = P[o + 4], x2 = P[o + 6], y2 = P[o + 7];
    if (x < Math.min(x0, x1, x2) || x > Math.max(x0, x1, x2) || y < Math.min(y0, y1, y2) || y > Math.max(y0, y1, y2)) continue;
    const d = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2);
    if (Math.abs(d) < 1e-12) continue;
    const l0 = ((y1 - y2) * (x - x2) + (x2 - x1) * (y - y2)) / d, l1 = ((y2 - y0) * (x - x2) + (x0 - x2) * (y - y2)) / d, l2 = 1 - l0 - l1;
    if (l0 < -1e-9 || l1 < -1e-9 || l2 < -1e-9) continue;
    const z = l0 * P[o + 2] + l1 * P[o + 5] + l2 * P[o + 8];
    if (best == null || z > best) best = z;
  }
  return best;
}

// Bohrung von Hand (ohne Bohrung im Modell, z. B. Querbohrung in einer Welle): Lage entlang der Achse (Abstand vom rechten
// Teil-Ende), Drehwinkel, seitlicher Versatz, Ø und Tiefe ab der Oberfläche (Oberfläche aus dem Modell, sonst Rundmaterial).
export function manualHole(pos, xPartR, r0, { dx, aDeg, t = 0, dia, depth }) {
  const a = normA(num(aDeg, 0)), x = xPartR - num(dx, 0), y = num(t, 0), r = Math.max(0.05, num(dia, 3) / 2);
  const top = pos ? surfaceAt(pos, x, y, a) : null, s1 = top != null ? top : Math.sqrt(Math.max(0, r0 * r0 - y * y));
  const ca = Math.cos(a * RAD), sa = Math.sin(a * RAD);
  // Achsrichtung bei A 0: die Richtung, die bei A = a nach oben zeigt (Maschine = Rx(a)·Teil → Teil = Rx(−a)·(0,0,1))
  return { dx: num(dx, 0), d: [Math.round(sa * 1e5) / 1e5, Math.round(ca * 1e5) / 1e5], t: y, s1: Math.round(s1 * 1e5) / 1e5, s0: Math.round((s1 - Math.max(0.05, num(depth, 5))) * 1e5) / 1e5, r, internal: true, aDeg: a, manual: true };
}

// Je Bohrung drehen und die 3-Achs-Operation im gedrehten Rahmen rechnen.
//  base = Einstellungen der 3-Achs-Operation (Art, Schnittwerte, Zyklus …)
//  jobs = [{ aDeg, hd: { cx, cy, r, zmax, zmin, internal }, name, over? (abweichende Einstellungen) }]
//  deps = { computeOperation, Grid, rasterizeMesh }
// Reihenfolge: nach Drehwinkel, dann entlang X (wenig Drehen). Liefert { moves, A, warnings, done }.
export async function rotHolesIndexed(env, tool, prof, deps, cb, base, jobs, op) {
  const { computeOperation, Grid, rasterizeMesh } = deps;
  const map = env.map, r0 = map.r0, pos = env.pl ? env.pl.pos : env.pos, warnings = [], out = [], outA = [];
  const parts = toolBodyParts(prof, tool, env.holderD), body = parts.slice(1);
  // Futter: wie chuckFloor (1 mm Abstand), aber auch unter der Drehachse (Bohrung durch das ganze Teil)
  const chuckClash = (x, z) => !!env.chuck && parts.some(b => x - b.prof.R < env.chuck.x + 1 && z + b.lift < env.chuck.r + 1);
  const order = jobs.slice().sort((p, q) => p.aDeg - q.aDeg || q.hd.cx - p.hd.cx);
  const meshes = new Map();
  const meshAt = (aDeg) => {
    const k = aDeg.toFixed(3);
    if (!meshes.has(k)) {
      const m = rotX(pos, aDeg * RAD); let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let i = 0; i < m.length; i += 3) { const x = m[i], y = m[i + 1], z = m[i + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; }
      meshes.set(k, { m, box: { xmin: x0, xmax: x1, ymin: y0, ymax: y1, zmin: z0, zmax: z1 } });
    }
    return meshes.get(k);
  };
  let last = null, done = 0;
  for (let n = 0; n < order.length; n++) {
    const jb = order[n], aDeg = jb.aDeg, a = aDeg * RAD, name = jb.name, hd = jb.hd;
    cb.progress?.(n / order.length, `${name} (A ${fmtMM(aDeg, 1)}°)`);
    const { m: meshA, box } = meshAt(aDeg);
    const gm = prof.R + 3 + (body.length ? Math.max(...body.map(b => b.prof.R)) : 0), reach = hd.r + 2 * prof.R + 4;
    const grid = Grid.around(hd.cx - reach, hd.cy - reach, hd.cx + reach, hd.cy + reach, Math.min(0.1, env.h || 0.2), gm);
    const { center: Hc, cons: Hk } = rasterizeMesh(meshA, grid);
    const Sin = map.heightfield(grid, a);
    const safeZ = Math.max(r0, box.zmax, hd.zmax) + Math.max(0.5, num(op.retract, 5));
    const xL = map.x0, xR = map.x0 + map.nx * map.dx;
    const ctx = { grid, Hc, Hk, meshPos: meshA, stock: { type: 'box', xmin: xL, xmax: xR, ymin: -r0, ymax: r0, zmin: -r0, zmax: r0 },
      modelBox: box, machine: env.machine || { rapidFeed: 3000 } };
    const sop = Object.assign({}, base, { toolId: tool.id, retract: safeZ - r0, topMode: 'stock', liftLimit: false, restFromPrevious: true, holeData: [hd] }, jb.over || {});
    const res = await computeOperation(ctx, sop, tool, Sin, {});
    for (const w of res.warnings || []) { const t = `${name}: ${w}`; if (!warnings.includes(t)) warnings.push(t); }
    const m = res.moves;
    if (!m.length) continue;
    // Futter und Spannmutter: tiefste Spitze gegen Futter und Material ringsum
    let zMin = Infinity, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let o = 0; o < m.length; o += STRIDE) { if (m[o] === MOVE.RAPID) continue; if (m[o + 3] < zMin) zMin = m[o + 3]; x0 = Math.min(x0, m[o + 1]); x1 = Math.max(x1, m[o + 1]); y0 = Math.min(y0, m[o + 2]); y1 = Math.max(y1, m[o + 2]); }
    if (!isFinite(zMin)) continue;
    if (chuckClash(x0, zMin)) { warnings.push(`${name}: zu nah am Futter – Werkzeug, Schaft oder Spannmutter kämen ans Futter. Ausgelassen.`); continue; }
    let hit = false;
    for (const b of body) {
      let top = -Infinity;
      for (let j = 0; j < grid.ny; j++) for (let i = 0; i < grid.nx; i++) {
        const x = grid.x0 + (i + 0.5) * grid.h, y = grid.y0 + (j + 0.5) * grid.h;
        if (x < x0 - b.prof.R || x > x1 + b.prof.R || y < y0 - b.prof.R || y > y1 + b.prof.R) continue;
        const v = Sin[j * grid.nx + i]; if (v > top) top = v;
      }
      if (zMin + b.lift < top + 0.5) { hit = true; warnings.push(`${name}: Schaft oder Spannmutter kämen ans Material (Werkzeug ${fmtMM(Math.max(0.5, top + 0.5 - zMin - b.lift), 1)} mm zu kurz ausgespannt, Ausspannlänge jetzt ${fmtMM(+tool.stickout || 0, 1)} mm). Ausgelassen.`); break; }
    }
    if (hit) continue;
    // Drehen nur oben: erst auf Sicherheitshöhe, dann A, dann über den Startpunkt
    if (last) {
      const zs = Math.max(safeZ, last[4]);
      if (last[2] < zs) { out.push(MOVE.RAPID, last[0], last[1], zs, 0); outA.push(last[3]); }
      if (last[3] !== aDeg) { out.push(MOVE.RAPID, last[0], last[1], zs, 0); outA.push(aDeg); }
      out.push(MOVE.RAPID, m[1], m[2], zs, 0); outA.push(aDeg);
    }
    for (let o = 0; o < m.length; o += STRIDE) { for (let k = 0; k < STRIDE; k++) out.push(m[o + k]); outA.push(aDeg); }
    const e = out.length - STRIDE; last = [out[e + 1], out[e + 2], out[e + 3], aDeg, safeZ];
    done++;
  }
  return { moves: Float64Array.from(out), A: Float64Array.from(outA), warnings, done };
}

// Einstellungen, die 4-Achs Bohren / Helix an die 3-Achs-Operation weitergeben
export const DRILL_KEYS = ['cycle', 'peck', 'dwell', 'depthMode', 'depth', 'breakthrough', 'tipComp', 'spotMode', 'spotRatio', 'spotDia', 'spotDepth', 'clearance'];
export const BORE_KEYS = ['helixPitch', 'stepover', 'roughStock', 'finishPass', 'finishPitch', 'finishStock', 'climb', 'depthMode', 'depth', 'breakthrough', 'clearance'];
const holeName = (h, i) => `${h.internal ? 'Bohrung' : 'Zapfen'} ${i + 1}`;
const holeData = (env, h) => ({ cx: env.xPartR - num(h.dx, 0), cy: num(h.t, 0), r: Math.max(0.05, num(h.r, 1)), zmax: num(h.s1, 0), zmin: num(h.s0, 0), internal: !!h.internal });

// 4-Achs Bohren und 4-Achs Helix. Bohren „von beiden Seiten“ (bewährt bei langen Querbohrungen durch eine Welle): erst bis
// knapp über die Mitte, dann A + 180° und von der anderen Seite – die Bohrungen treffen sich in der Mitte, der Bohrer
// verläuft weniger und es gibt keinen Austrittsgrat. Dafür muss die Bohrung durchgehen.
export async function rotHoleOp(env, op, tool, prof, deps, cb = {}) {
  const kind = op.type === 'rotBore' ? 'bore' : 'drill', warnings = [];
  const holes = Array.isArray(op.rHoles) ? op.rHoles : [];
  const empty = (t) => ({ moves: new Float64Array(0), A: new Float64Array(0), warnings: [t], info: {} });
  if (!holes.length) return empty('Keine Bohrung gewählt – im Reiter „Bereich“ Bohrungen anklicken, suchen lassen oder von Hand eintragen.');
  const base = deps.defaultOp(kind, tool);
  for (const k of kind === 'bore' ? BORE_KEYS : DRILL_KEYS) if (op[k] !== undefined) base[k] = op[k];
  Object.assign(base, { type: kind, rpm: op.rpm, feed: op.feed, plunge: op.plunge, coolant: op.coolant, clearance: Math.max(0.2, num(op.clearance, 2)) });
  const jobs = [], pos = env.pl ? env.pl.pos : env.pos;
  const both = kind === 'drill' && !!op.bothSides && op.cycle !== 'spot';
  holes.forEach((h, i) => {
    const name = holeName(h, i), aDeg = normA(num(h.aDeg, 0)), hd = holeData(env, h);
    if (!h.internal) { warnings.push(`${name}: ist ein Zapfen – Bohren und Helix nur in Bohrungen. Ausgelassen.`); return; }
    if (!both) { jobs.push({ aDeg, hd, name }); return; }
    // durchgehend? Unter dem Grund kein Modell (Strahl von oben in der Bohrungsmitte trifft nichts unterhalb des Grunds)
    const under = surfaceAt(pos, hd.cx, hd.cy, aDeg);
    const through = under == null || under < hd.zmin - 0.3;
    if (!through) { warnings.push(`${name}: ist keine Durchgangsbohrung – nur von oben gebohrt.`); jobs.push({ aDeg, hd, name }); return; }
    const mid = (hd.zmax + hd.zmin) / 2, ov = 0.3;
    // Spitze zugeben: der volle Ø muss von beiden Seiten über die Mitte reichen
    jobs.push({ aDeg, hd, name: name + ' (Seite 1)', over: { depthMode: 'value', depth: hd.zmax - (mid - ov), tipComp: true } });
    const hd2 = { cx: hd.cx, cy: -hd.cy, r: hd.r, zmax: -hd.zmin, zmin: -hd.zmax, internal: true };
    jobs.push({ aDeg: normA(aDeg + 180), hd: hd2, name: name + ' (Seite 2)', over: { depthMode: 'value', depth: hd2.zmax - (-mid - ov), tipComp: true } });
  });
  if (!jobs.length) return { moves: new Float64Array(0), A: new Float64Array(0), warnings, info: {} };
  const r = await rotHolesIndexed(env, tool, prof, deps, cb, base, jobs, op);
  return { moves: r.moves, A: r.A, warnings: warnings.concat(r.warnings), info: { holes: { kind, done: r.done, total: jobs.length } } };
}

// Gewinde quer zur Drehachse (Gewindefräser, Schraubenlinie wie in der 3-Achs-Einrichtung)
export async function rotThreadRadial(env, op, tool, prof, deps, cb = {}) {
  const holes = Array.isArray(op.qHoles) ? op.qHoles : [];
  if (!holes.length) return { moves: new Float64Array(0), A: new Float64Array(0), warnings: ['Keine Bohrung und kein Zapfen gewählt – im Reiter „Bereich“ die Bohrungswand oder den Zapfen anklicken.'], info: {} };
  const warnings = [];
  if (tool.type !== 'thread') warnings.push('Gewinde quer zur Drehachse braucht einen Gewindefräser – im Reiter „Werkzeug“ wählen.');
  const base = Object.assign(deps.defaultOp('thread', tool), { type: 'thread', rpm: op.rpm, feed: op.feed, plunge: op.plunge, coolant: op.coolant, clearance: Math.max(0.2, num(op.clearance, 1)),
    threadPreset: op.qPreset ?? '6', threadDiameter: num(op.qDiameter, 6), pitch: num(op.qPitch, 1), hand: op.qHand === 'left' ? 'left' : 'right', climb: op.qClimb !== false,
    passes: Math.max(1, Math.round(num(op.qPasses, 1))), springPass: !!op.qSpring, diaAdjust: num(op.qDiaAdjust, 0), lengthMode: op.qLengthMode === 'value' ? 'value' : 'hole', length: num(op.qLength, 8), topOffset: num(op.qTopOffset, 0) });
  const jobs = holes.map((h, i) => ({ aDeg: normA(num(h.aDeg, 0)), hd: holeData(env, h), name: holeName(h, i) }));
  const r = await rotHolesIndexed(env, tool, prof, deps, cb, base, jobs, op);
  return { moves: r.moves, A: r.A, warnings: warnings.concat(r.warnings), info: { thread: { radial: true, holes: r.done } } };
}
