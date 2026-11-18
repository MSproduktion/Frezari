// Messen zwischen zwei angeklickten Dingen: Punkt (Ecke, Mitte, Kreismitte …), Kante (Gerade durch a, b) oder ebene
// Fläche (Punkt q, Normale n). Ergebnis: kürzester Abstand mit den beiden nächsten Punkten (pa, pb – für die Linie im
// Bild und ΔX/ΔY/ΔZ), Winkel und Sonderfälle (parallel, schneiden sich, Rand zu Rand bei Kreisen).
// Ein Ding: { type: 'pt', p, circle? } | { type: 'line', a, b } | { type: 'plane', q, n, p? }; alle Punkte [x,y,z].
const sub = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]];
const add = (u, v, s = 1) => [u[0] + s * v[0], u[1] + s * v[1], u[2] + s * v[2]];
const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
const len = (u) => Math.hypot(u[0], u[1], u[2]);
const unit = (u) => { const l = len(u) || 1; return [u[0] / l, u[1] / l, u[2] / l]; };
const deg = (r) => r * 180 / Math.PI;
// parallel bzw. senkrecht, wenn höchstens 0,5° daneben
const PAR = Math.sin(0.5 * Math.PI / 180);

const projLine = (p, a, u) => add(a, u, dot(sub(p, a), u));
const projPlane = (p, q, n) => add(p, n, -dot(sub(p, q), n));
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];

// Angaben zu einem einzelnen Ding (Länge einer Kante, Neigung einer Fläche)
export function entityInfo(e) {
  if (!e) return {};
  if (e.type === 'line') { const d = sub(e.b, e.a); return { length: len(d), tilt: deg(Math.asin(Math.min(1, Math.abs(d[2]) / (len(d) || 1)))) }; }
  if (e.type === 'plane') return { tilt: deg(Math.acos(Math.min(1, Math.abs(unit(e.n)[2])))) };
  return {};
}

// Abstand/Winkel zwischen a und b. Ergebnis { dist, pa, pb, ang?, parallel?, meet?, rim? }:
// dist – kürzester Abstand (bei Geraden/Flächen, die sich schneiden: 0 mit meet = true), ang – Winkel 0 … 90°,
// rim – bei Kreisen: Abstand Rand zu Rand (bzw. Rand bis Kante/Fläche)
export function measureEntities(a, b) {
  if (!a || !b) return null;
  const order = { pt: 0, line: 1, plane: 2 };
  if (order[a.type] > order[b.type]) { const r = measureEntities(b, a); return r && Object.assign(r, { pa: r.pb, pb: r.pa }); }
  let r;
  if (a.type === 'pt' && b.type === 'pt') r = { dist: len(sub(b.p, a.p)), pa: a.p, pb: b.p };
  else if (a.type === 'pt' && b.type === 'line') {
    const u = unit(sub(b.b, b.a)), pb = projLine(a.p, b.a, u);
    r = { dist: len(sub(pb, a.p)), pa: a.p, pb };
  } else if (a.type === 'pt' && b.type === 'plane') {
    const n = unit(b.n), pb = projPlane(a.p, b.q, n);
    r = { dist: Math.abs(dot(sub(a.p, b.q), n)), pa: a.p, pb };
  } else if (a.type === 'line' && b.type === 'line') {
    const u = unit(sub(a.b, a.a)), v = unit(sub(b.b, b.a)), c = Math.min(1, Math.abs(dot(u, v)));
    if (Math.sqrt(1 - c * c) < PAR) {
      // parallel: Abstand der Geraden, gemessen von der Mitte der ersten Kante aus
      const pa = mid(a.a, a.b), pb = projLine(pa, b.a, v);
      r = { dist: len(sub(pb, pa)), pa, pb, ang: 0, parallel: true };
    } else {
      const w = sub(a.a, b.a), B = dot(u, v), d = dot(u, w), e = dot(v, w), den = 1 - B * B;
      const s = (B * e - d) / den, t = (e - B * d) / den, pa = add(a.a, u, s), pb = add(b.a, v, t), dist = len(sub(pb, pa));
      r = { dist, pa, pb, ang: deg(Math.acos(c)), meet: dist < 1e-3 };
    }
  } else if (a.type === 'line' && b.type === 'plane') {
    const u = unit(sub(a.b, a.a)), n = unit(b.n), s = dot(u, n);
    if (Math.abs(s) < PAR) {
      const pa = mid(a.a, a.b), pb = projPlane(pa, b.q, n);
      r = { dist: Math.abs(dot(sub(pa, b.q), n)), pa, pb, ang: 0, parallel: true };
    } else {
      // Gerade durchstößt die Ebene: Winkel zwischen Kante und Fläche, Durchstoßpunkt
      const p = add(a.a, u, -dot(sub(a.a, b.q), n) / s);
      r = { dist: 0, pa: p, pb: p, ang: deg(Math.asin(Math.min(1, Math.abs(s)))), meet: true };
    }
  } else {
    const n1 = unit(a.n), n2 = unit(b.n), c = Math.min(1, Math.abs(dot(n1, n2)));
    if (Math.sqrt(1 - c * c) < PAR) {
      // parallele Flächen (Wandstärke, Nutbreite, Stufenhöhe): vom Klickpunkt der ersten Fläche senkrecht hinüber
      const pa = a.p || a.q, pb = projPlane(pa, b.q, n2);
      r = { dist: Math.abs(dot(sub(pa, b.q), n2)), pa, pb, ang: 0, parallel: true };
    } else r = { dist: 0, pa: a.p || a.q, pb: b.p || b.q, ang: deg(Math.acos(c)), meet: true };
  }
  // Kreise (Bohrung, Zapfen): Rand zu Rand – zwei Kreise mit gleicher Achsrichtung, oder Kreis zu einer Kante bzw.
  // Fläche, die längs der Kreisachse liegt (Wand neben der Bohrung)
  const ca = a.type === 'pt' ? a.circle : null, cb = b.type === 'pt' ? b.circle : null;
  if (ca && cb) {
    if (!ca.n || !cb.n || Math.abs(dot(unit(ca.n), unit(cb.n))) > 1 - 1e-4) {
      const ax = ca.n ? unit(ca.n) : [0, 0, 1], d = sub(b.p, a.p), dr = len(add(d, ax, -dot(d, ax)));
      r.rim = dr - ca.r - cb.r; r.axisDist = dr;
    }
  } else if (ca && !r.meet && (b.type === 'line' || b.type === 'plane')) {
    const ax = ca.n ? unit(ca.n) : [0, 0, 1];
    const along = b.type === 'line' ? Math.abs(dot(unit(sub(b.b, b.a)), ax)) > 1 - 1e-4 || Math.abs(dot(unit(sub(b.b, b.a)), ax)) < 1e-4 : Math.abs(dot(unit(b.n), ax)) < PAR;
    // in der Kreisebene gemessen (eine Kante unten am Teil zählt nicht mit ihrer Höhe)
    if (along) { const d = sub(r.pb, r.pa); r.rim = len(add(d, ax, -dot(d, ax))) - ca.r; }
  }
  return r;
}
