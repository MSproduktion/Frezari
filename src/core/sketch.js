// 2D-Zeichnungen (DXF, SVG, Text): Linienzüge in mm. Daraus entweder ein 3D-Teil (Formen hochgezogen: ausschneiden
// oder Taschen in einer Platte) oder die Linien für Gravieren, V-Carve und Laser.
//
// Linienzug: { pts: [x0, y0, x1, y1, …], closed }. Kurven werden in kurze Geraden zerlegt (Sehnenfehler ≤ tol).

const TAU = Math.PI * 2;
export const SKETCH_TOL = 0.01;

// Bogen (Mitte, Radius, Start-/Endwinkel in rad, Richtung) als Punkte
function arcPts(out, cx, cy, r, a0, a1, ccw = true, tol = SKETCH_TOL) {
  let sweep = a1 - a0;
  if (ccw) { while (sweep <= 0) sweep += TAU; } else { while (sweep >= 0) sweep -= TAU; }
  const step = 2 * Math.acos(Math.max(-1, Math.min(1, 1 - tol / Math.max(r, tol)))) || 0.2;
  const n = Math.max(2, Math.ceil(Math.abs(sweep) / Math.min(step, 0.2)));
  for (let i = 0; i <= n; i++) { const a = a0 + sweep * i / n; out.push(cx + r * Math.cos(a), cy + r * Math.sin(a)); }
  return out;
}
const cubic = (out, x0, y0, x1, y1, x2, y2, x3, y3, tol = SKETCH_TOL) => {
  const L = Math.hypot(x1 - x0, y1 - y0) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(x3 - x2, y3 - y2);
  const n = Math.max(2, Math.min(400, Math.ceil(Math.sqrt(L / Math.max(tol, 1e-4)) * 0.6)));
  for (let i = 1; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push(u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3);
  }
};
const quad = (out, x0, y0, x1, y1, x2, y2, tol) => cubic(out, x0, y0, x0 + 2 / 3 * (x1 - x0), y0 + 2 / 3 * (y1 - y0), x2 + 2 / 3 * (x1 - x2), y2 + 2 / 3 * (y1 - y2), x2, y2, tol);

// SVG-Bogen (Endpunkt-Form) → Mittelpunkt-Form (SVG 1.1, Anhang F.6.5)
function svgArc(out, x1, y1, rx, ry, phi, fa, fs, x2, y2, tol) {
  if (!rx || !ry) { out.push(x2, y2); return; }
  rx = Math.abs(rx); ry = Math.abs(ry);
  const c = Math.cos(phi), s = Math.sin(phi), dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const xp = c * dx + s * dy, yp = -s * dx + c * dy;
  const lam = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);
  if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
  const num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp, den = rx * rx * yp * yp + ry * ry * xp * xp;
  let k = Math.sqrt(Math.max(0, num / den)); if (fa === fs) k = -k;
  const cxp = k * rx * yp / ry, cyp = -k * ry * xp / rx;
  const cx = c * cxp - s * cyp + (x1 + x2) / 2, cy = s * cxp + c * cyp + (y1 + y2) / 2;
  const ang = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = ang(1, 0, (xp - cxp) / rx, (yp - cyp) / ry);
  let dt = ang((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
  if (!fs && dt > 0) dt -= TAU; else if (fs && dt < 0) dt += TAU;
  const n = Math.max(2, Math.ceil(Math.abs(dt) / Math.min(0.2, 2 * Math.acos(Math.max(-1, 1 - tol / Math.max(rx, ry, tol))))));
  for (let i = 1; i <= n; i++) { const t = t1 + dt * i / n, ex = rx * Math.cos(t), ey = ry * Math.sin(t); out.push(c * ex - s * ey + cx, s * ex + c * ey + cy); }
}

// ---------------------------------------------------------------------------
// SVG
const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
function parseTransform(s) {
  let m = [1, 0, 0, 1, 0, 0];
  if (!s) return m;
  const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g;
  let r;
  while ((r = re.exec(s))) {
    const v = r[2].split(/[\s,]+/).filter(Boolean).map(Number);
    let t = [1, 0, 0, 1, 0, 0];
    if (r[1] === 'matrix') t = v.slice(0, 6);
    else if (r[1] === 'translate') t = [1, 0, 0, 1, v[0] || 0, v[1] || 0];
    else if (r[1] === 'scale') t = [v[0], 0, 0, v.length > 1 ? v[1] : v[0], 0, 0];
    else if (r[1] === 'rotate') {
      const a = (v[0] || 0) * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a);
      t = [c, sn, -sn, c, 0, 0];
      if (v.length > 2) t = mul(mul([1, 0, 0, 1, v[1], v[2]], t), [1, 0, 0, 1, -v[1], -v[2]]);
    } else if (r[1] === 'skewX') t = [1, 0, Math.tan(v[0] * Math.PI / 180), 1, 0, 0];
    else if (r[1] === 'skewY') t = [1, Math.tan(v[0] * Math.PI / 180), 0, 1, 0, 0];
    m = mul(m, t);
  }
  return m;
}
const UNIT = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6, px: 25.4 / 96, '': 25.4 / 96 };
const lenMM = (s) => { const r = /^\s*([-+\d.eE]+)\s*([a-z%]*)/.exec(s || ''); if (!r || r[2] === '%') return null; return +r[1] * (UNIT[r[2]] ?? UNIT.px); };

// Pfad-Daten (d) → Linienzüge
export function svgPathToPolys(d, tol = SKETCH_TOL) {
  const toks = (d.match(/[MmLlHhVvCcSsQqTtAaZz]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) || []);
  const polys = [];
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, cur = null, lcx = 0, lcy = 0, lq = null;
  const num = () => +toks[i++];
  const flag = () => { const t = toks[i]; if (/^[01]{2,}/.test(t)) { toks[i] = t.slice(1); return +t[0]; } i++; return +t; };
  const start = () => { if (cur && cur.pts.length > 2) polys.push(cur); cur = { pts: [x, y], closed: false }; };
  while (i < toks.length) {
    if (/[A-Za-z]/.test(toks[i])) cmd = toks[i++];
    const rel = cmd === cmd.toLowerCase() && cmd !== 'z' ? 1 : 0, C = cmd.toUpperCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;
    if (C === 'M') { x = ox + num(); y = oy + num(); sx = x; sy = y; start(); cmd = rel ? 'l' : 'L'; lq = null; continue; }
    if (C === 'Z') { if (cur) { cur.closed = true; x = sx; y = sy; polys.push(cur); cur = null; } lq = null; continue; }
    if (!cur) start();
    const p = cur.pts;
    if (C === 'L') { x = ox + num(); y = oy + num(); p.push(x, y); lq = null; }
    else if (C === 'H') { x = ox + num(); p.push(x, y); lq = null; }
    else if (C === 'V') { y = oy + num(); p.push(x, y); lq = null; }
    else if (C === 'C' || C === 'S') {
      let x1, y1;
      if (C === 'C') { x1 = ox + num(); y1 = oy + num(); } else { x1 = lq === 'c' ? 2 * x - lcx : x; y1 = lq === 'c' ? 2 * y - lcy : y; }
      const x2 = ox + num(), y2 = oy + num(), x3 = ox + num(), y3 = oy + num();
      cubic(p, x, y, x1, y1, x2, y2, x3, y3, tol); lcx = x2; lcy = y2; x = x3; y = y3; lq = 'c';
    } else if (C === 'Q' || C === 'T') {
      let x1, y1;
      if (C === 'Q') { x1 = ox + num(); y1 = oy + num(); } else { x1 = lq === 'q' ? 2 * x - lcx : x; y1 = lq === 'q' ? 2 * y - lcy : y; }
      const x2 = ox + num(), y2 = oy + num();
      quad(p, x, y, x1, y1, x2, y2, tol); lcx = x1; lcy = y1; x = x2; y = y2; lq = 'q';
    } else if (C === 'A') {
      const rx = num(), ry = num(), phi = num() * Math.PI / 180, fa = flag(), fs = flag(), x2 = ox + num(), y2 = oy + num();
      svgArc(p, x, y, rx, ry, phi, fa, fs, x2, y2, tol); x = x2; y = y2; lq = null;
    } else i++;   // unbekannt: überspringen
  }
  if (cur && cur.pts.length > 2) polys.push(cur);
  return polys;
}

// SVG-Text → Linienzüge in mm (Y nach oben). Ohne DOM: einfacher Tag-Leser (Gruppen mit transform werden vererbt).
export function parseSVG(text, tol = SKETCH_TOL) {
  const svgTag = /<svg\b([^>]*)>/i.exec(text);
  const attr = (s, n) => { const r = new RegExp('(?:^|\\s)' + n + '\\s*=\\s*("([^"]*)"|\'([^\']*)\')', 'i').exec(s); return r ? (r[2] ?? r[3]) : null; };
  // Maßstab: width/height in mm/in/… und viewBox → mm je Benutzereinheit (sonst 96 dpi)
  let unit = UNIT.px;
  if (svgTag) {
    const vb = (attr(svgTag[1], 'viewBox') || '').split(/[\s,]+/).map(Number), w = lenMM(attr(svgTag[1], 'width'));
    if (vb.length === 4 && vb[2] > 0 && w) unit = w / vb[2];
    else if (vb.length === 4 && vb[2] > 0 && !w) unit = UNIT.px;
  }
  const polys = [], stack = [[1, 0, 0, 1, 0, 0]];
  const tagRe = /<(\/?)([a-zA-Z:]+)([^>]*?)(\/?)>/g;
  let r, skip = 0;
  const push = (ps, m) => { for (const p of ps) { const q = p.pts; for (let k = 0; k < q.length; k += 2) { const X = q[k], Y = q[k + 1]; q[k] = m[0] * X + m[2] * Y + m[4]; q[k + 1] = m[1] * X + m[3] * Y + m[5]; } polys.push(p); } };
  while ((r = tagRe.exec(text))) {
    const [, close, name0, a, self] = r, name = name0.toLowerCase().replace(/^svg:/, '');
    if (['defs', 'clippath', 'mask', 'symbol', 'marker', 'pattern', 'style', 'metadata', 'title'].includes(name)) { if (close) skip = Math.max(0, skip - 1); else if (!self) skip++; continue; }
    if (skip) continue;
    if (name === 'g' || name === 'svg' || name === 'a') {
      if (close) { if (stack.length > 1) stack.pop(); }
      else if (!self) stack.push(mul(stack[stack.length - 1], parseTransform(attr(a, 'transform'))));
      continue;
    }
    if (close) continue;
    const m = mul(stack[stack.length - 1], parseTransform(attr(a, 'transform'))), n = (k) => +(attr(a, k) || 0);
    if (name === 'path') push(svgPathToPolys(attr(a, 'd') || '', tol / unit), m);
    else if (name === 'rect') {
      const x = n('x'), y = n('y'), w = n('width'), hh = n('height'); let rx = +(attr(a, 'rx') ?? attr(a, 'ry') ?? 0), ry = +(attr(a, 'ry') ?? rx);
      rx = Math.min(rx, w / 2); ry = Math.min(ry, hh / 2);
      if (!(w > 0 && hh > 0)) continue;
      if (rx > 0 && ry > 0) push(svgPathToPolys(`M${x + rx},${y}H${x + w - rx}A${rx},${ry} 0 0 1 ${x + w},${y + ry}V${y + hh - ry}A${rx},${ry} 0 0 1 ${x + w - rx},${y + hh}H${x + rx}A${rx},${ry} 0 0 1 ${x},${y + hh - ry}V${y + ry}A${rx},${ry} 0 0 1 ${x + rx},${y}Z`, tol / unit), m);
      else push([{ pts: [x, y, x + w, y, x + w, y + hh, x, y + hh], closed: true }], m);
    } else if (name === 'circle' || name === 'ellipse') {
      const cx = n('cx'), cy = n('cy'), rx = name === 'circle' ? n('r') : n('rx'), ry = name === 'circle' ? n('r') : n('ry');
      if (!(rx > 0 && ry > 0)) continue;
      const pts = [], N = Math.max(16, Math.ceil(TAU / Math.min(0.2, 2 * Math.acos(Math.max(-1, 1 - tol / unit / Math.max(rx, ry))))));
      for (let k = 0; k < N; k++) pts.push(cx + rx * Math.cos(k * TAU / N), cy + ry * Math.sin(k * TAU / N));
      push([{ pts, closed: true }], m);
    } else if (name === 'line') push([{ pts: [n('x1'), n('y1'), n('x2'), n('y2')], closed: false }], m);
    else if (name === 'polyline' || name === 'polygon') {
      const v = (attr(a, 'points') || '').split(/[\s,]+/).filter(Boolean).map(Number);
      if (v.length >= 4) push([{ pts: v.slice(0, v.length - (v.length % 2)), closed: name === 'polygon' }], m);
    }
  }
  // Benutzereinheit → mm, Y nach oben (SVG zeigt nach unten)
  for (const p of polys) for (let k = 0; k < p.pts.length; k += 2) { p.pts[k] *= unit; p.pts[k + 1] *= -unit; }
  return cleanPolys(polys);
}

// ---------------------------------------------------------------------------
// DXF (ASCII): LINE, LWPOLYLINE (mit Bulge), POLYLINE/VERTEX, CIRCLE, ARC, ELLIPSE, SPLINE. Einheit aus $INSUNITS.
export function parseDXF(text, tol = SKETCH_TOL) {
  const L = text.split(/\r?\n/);
  const pairs = [];
  for (let i = 0; i + 1 < L.length; i += 2) pairs.push([parseInt(L[i].trim(), 10), L[i + 1].trim()]);
  let scale = 1;
  { const k = pairs.findIndex(([c, v]) => c === 9 && v === '$INSUNITS'); if (k >= 0) { const u = +pairs[k + 1]?.[1]; scale = { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000 }[u] || 1; } }
  tol /= scale;   // Sehnenfehler in Zeichnungseinheiten
  let i = pairs.findIndex(([c, v]) => c === 2 && v === 'ENTITIES');
  if (i < 0) i = 0;
  const polys = [];
  const ents = [];
  for (; i < pairs.length; i++) {
    const [c, v] = pairs[i];
    if (c === 0) { if (v === 'ENDSEC') break; ents.push({ type: v, g: [] }); continue; }
    if (ents.length) ents[ents.length - 1].g.push([c, v]);
  }
  const get = (e, c, d = 0) => { const p = e.g.find(q => q[0] === c); return p ? +p[1] : d; };
  const all = (e, c) => e.g.filter(q => q[0] === c).map(q => +q[1]);
  const bulgeTo = (out, x0, y0, x1, y1, b) => {
    if (Math.abs(b) < 1e-9) { out.push(x1, y1); return; }
    const th = 4 * Math.atan(b), d = Math.hypot(x1 - x0, y1 - y0), r = d / (2 * Math.sin(Math.abs(th) / 2));
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, h = Math.sqrt(Math.max(0, r * r - d * d / 4)) * Math.sign(b) * (Math.abs(th) > Math.PI ? -1 : 1);
    const nx = -(y1 - y0) / d, ny = (x1 - x0) / d, cx = mx + nx * h, cy = my + ny * h;
    const a0 = Math.atan2(y0 - cy, x0 - cx), a1 = Math.atan2(y1 - cy, x1 - cx), tmp = [];
    arcPts(tmp, cx, cy, r, a0, a1, b > 0, tol);
    for (let k = 2; k < tmp.length; k++) out.push(tmp[k]);
  };
  for (let ei = 0; ei < ents.length; ei++) {
    const e = ents[ei];
    if (e.type === 'LINE') polys.push({ pts: [get(e, 10), get(e, 20), get(e, 11), get(e, 21)], closed: false });
    else if (e.type === 'CIRCLE') { const pts = arcPts([], get(e, 10), get(e, 20), get(e, 40), 0, TAU, true, tol); pts.length -= 2; polys.push({ pts, closed: true }); }
    else if (e.type === 'ARC') polys.push({ pts: arcPts([], get(e, 10), get(e, 20), get(e, 40), get(e, 50) * Math.PI / 180, get(e, 51) * Math.PI / 180, true, tol), closed: false });
    else if (e.type === 'LWPOLYLINE') {
      const closed = (get(e, 70) & 1) === 1, V = [];
      // Scheitel in Reihenfolge: 10, 20, (42)
      let cur = null;
      for (const [c, v] of e.g) { if (c === 10) { cur = { x: +v, y: 0, b: 0 }; V.push(cur); } else if (c === 20 && cur) cur.y = +v; else if (c === 42 && cur) cur.b = +v; }
      if (V.length < 2) continue;
      const pts = [V[0].x, V[0].y];
      for (let k = 1; k < V.length; k++) bulgeTo(pts, V[k - 1].x, V[k - 1].y, V[k].x, V[k].y, V[k - 1].b);
      if (closed) { bulgeTo(pts, V[V.length - 1].x, V[V.length - 1].y, V[0].x, V[0].y, V[V.length - 1].b); pts.length -= 2; }
      polys.push({ pts, closed });
    } else if (e.type === 'POLYLINE') {
      const closed = (get(e, 70) & 1) === 1, V = [];
      for (ei++; ei < ents.length && ents[ei].type === 'VERTEX'; ei++) V.push({ x: get(ents[ei], 10), y: get(ents[ei], 20), b: get(ents[ei], 42) });
      if (V.length < 2) continue;
      const pts = [V[0].x, V[0].y];
      for (let k = 1; k < V.length; k++) bulgeTo(pts, V[k - 1].x, V[k - 1].y, V[k].x, V[k].y, V[k - 1].b);
      if (closed) { bulgeTo(pts, V[V.length - 1].x, V[V.length - 1].y, V[0].x, V[0].y, V[V.length - 1].b); pts.length -= 2; }
      polys.push({ pts, closed });
    } else if (e.type === 'ELLIPSE') {
      const cx = get(e, 10), cy = get(e, 20), mx = get(e, 11), my = get(e, 21), ratio = get(e, 40, 1), t0 = get(e, 41, 0), t1 = get(e, 42, TAU);
      const a = Math.hypot(mx, my), rot = Math.atan2(my, mx), b = a * ratio, pts = [];
      let sw = t1 - t0; while (sw <= 0) sw += TAU;
      const n = Math.max(16, Math.ceil(sw / Math.min(0.2, 2 * Math.acos(Math.max(-1, 1 - tol / a)))));
      for (let k = 0; k <= n; k++) { const t = t0 + sw * k / n, ex = a * Math.cos(t), ey = b * Math.sin(t); pts.push(cx + ex * Math.cos(rot) - ey * Math.sin(rot), cy + ex * Math.sin(rot) + ey * Math.cos(rot)); }
      const full = Math.abs(sw - TAU) < 1e-6; if (full) pts.length -= 2;
      polys.push({ pts, closed: full });
    } else if (e.type === 'SPLINE') {
      const deg = get(e, 71, 3), knots = all(e, 40), cxs = all(e, 10), cys = all(e, 20), ws = all(e, 41), fx = all(e, 11), fy = all(e, 21);
      const closed = (get(e, 70) & 1) === 1;
      if (cxs.length > deg && knots.length === cxs.length + deg + 1) {
        const P = cxs.map((x, k) => [x, cys[k], ws.length === cxs.length ? ws[k] : 1]);
        const pts = [], t0 = knots[deg], t1 = knots[knots.length - deg - 1];
        let Lc = 0; for (let k = 1; k < P.length; k++) Lc += Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]);
        const n = Math.max(8 * P.length, Math.min(4000, Math.ceil(Lc / 0.2)));
        for (let s = 0; s <= n; s++) { const p = deBoor(deg, knots, P, t0 + (t1 - t0) * s / n); pts.push(p[0], p[1]); }
        polys.push({ pts, closed });
      } else if (fx.length >= 2) polys.push({ pts: fx.flatMap((x, k) => [x, fy[k]]), closed });
    }
  }
  if (scale !== 1) for (const p of polys) for (let k = 0; k < p.pts.length; k++) p.pts[k] *= scale;
  return cleanPolys(polys);
}
function deBoor(p, U, P, t) {
  let k = p; while (k < U.length - p - 2 && t >= U[k + 1]) k++;
  const d = []; for (let j = 0; j <= p; j++) { const q = P[j + k - p]; d.push([q[0] * q[2], q[1] * q[2], q[2]]); }
  for (let r = 1; r <= p; r++) for (let j = p; j >= r; j--) {
    const i = j + k - p, den = U[i + p - r + 1] - U[i], a = den > 1e-12 ? (t - U[i]) / den : 0;
    for (let c = 0; c < 3; c++) d[j][c] = (1 - a) * d[j - 1][c] + a * d[j][c];
  }
  return [d[p][0] / d[p][2], d[p][1] / d[p][2]];
}

// ---------------------------------------------------------------------------
// Aufräumen: doppelte Punkte weg, offene Stücke mit gemeinsamen Enden zu Zügen verbinden, geschlossene erkennen
export function cleanPolys(polys, tol = 0.005) {
  const out = [];
  for (const p of polys) {
    const q = [];
    for (let k = 0; k < p.pts.length; k += 2) { const x = p.pts[k], y = p.pts[k + 1]; if (!Number.isFinite(x) || !Number.isFinite(y)) continue; if (q.length && Math.hypot(x - q[q.length - 2], y - q[q.length - 1]) < tol) continue; q.push(x, y); }
    let closed = !!p.closed;
    if (q.length >= 6 && Math.hypot(q[0] - q[q.length - 2], q[1] - q[q.length - 1]) < tol) { q.length -= 2; closed = true; }
    if (q.length >= 4) out.push({ pts: q, closed: closed && q.length >= 6 });
  }
  return joinPolys(out, Math.max(tol, 0.02));
}
export function joinPolys(polys, tol = 0.02) {
  const closed = polys.filter(p => p.closed), open = polys.filter(p => !p.closed).map(p => p.pts.slice());
  const near = (a, b, c, d) => Math.hypot(a - c, b - d) < tol;
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < open.length && !changed; i++) for (let j = 0; j < open.length && !changed; j++) {
      if (i === j) continue;
      const A = open[i], B = open[j], ae = A.length - 2;
      if (near(A[ae], A[ae + 1], B[0], B[1])) { open[i] = A.concat(B.slice(2)); }
      else if (near(A[ae], A[ae + 1], B[B.length - 2], B[B.length - 1])) { const R = []; for (let k = B.length - 2; k >= 0; k -= 2) R.push(B[k], B[k + 1]); open[i] = A.concat(R.slice(2)); }
      else continue;
      open.splice(j, 1); changed = true;
    }
  }
  for (const p of open) {
    if (p.length >= 6 && near(p[0], p[1], p[p.length - 2], p[p.length - 1])) { p.length -= 2; closed.push({ pts: p, closed: true }); }
    else closed.push({ pts: p, closed: false });
  }
  return closed;
}

export function polysBounds(polys) {
  const b = { xmin: Infinity, ymin: Infinity, xmax: -Infinity, ymax: -Infinity };
  for (const p of polys) for (let k = 0; k < p.pts.length; k += 2) { const x = p.pts[k], y = p.pts[k + 1]; if (x < b.xmin) b.xmin = x; if (x > b.xmax) b.xmax = x; if (y < b.ymin) b.ymin = y; if (y > b.ymax) b.ymax = y; }
  return b;
}
// verschieben, drehen (Grad, um den Ursprung), skalieren: neue Züge
export function transformPolys(polys, { dx = 0, dy = 0, rot = 0, scale = 1, mirror = false } = {}) {
  const c = Math.cos(rot * Math.PI / 180), s = Math.sin(rot * Math.PI / 180);
  return polys.map(p => {
    const q = new Array(p.pts.length);
    for (let k = 0; k < p.pts.length; k += 2) { let x = p.pts[k] * scale, y = p.pts[k + 1] * scale; if (mirror) x = -x; q[k] = c * x - s * y + dx; q[k + 1] = s * x + c * y + dy; }
    return { pts: q, closed: p.closed };
  });
}
export const polyArea = (q) => { let a = 0; for (let k = 0; k < q.length; k += 2) { const j = (k + 2) % q.length; a += q[k] * q[j + 1] - q[j] * q[k + 1]; } return a / 2; };
export function pointInPoly(x, y, q) {
  let inside = false;
  for (let i = 0, j = q.length - 2; i < q.length; j = i, i += 2) {
    const xi = q[i], yi = q[i + 1], xj = q[j], yj = q[j + 1];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
// Verschachtelung der geschlossenen Züge: depth = Anzahl umschließender Züge, parent = direkt umschließender
export function nestPolys(polys) {
  const C = polys.filter(p => p.closed && p.pts.length >= 6).map(p => ({ pts: p.pts, area: Math.abs(polyArea(p.pts)), depth: 0, parent: null, children: [] }));
  C.sort((a, b) => b.area - a.area);
  for (let i = 0; i < C.length; i++) {
    const c = C[i], x = c.pts[0], y = c.pts[1];
    for (let j = i - 1; j >= 0; j--) if (C[j].area > c.area && pointInPoly(x, y, C[j].pts)) { c.parent = C[j]; c.depth = C[j].depth + 1; C[j].children.push(c); break; }
  }
  return C;
}

// ---------------------------------------------------------------------------
// Dreiecke für ein Vieleck mit Löchern (Ohren abschneiden, Löcher über Brücken angehängt). Liefert [x, y, …] je Dreieck.
export function triangulate(outer, holes = []) {
  const ring = (q, ccw) => { const pts = []; for (let k = 0; k < q.length; k += 2) pts.push([q[k], q[k + 1]]); if ((polyArea(q) > 0) !== ccw) pts.reverse(); return pts; };
  let P = ring(outer, true);
  // Löcher von rechts nach links einhängen (Brücke vom rechtesten Lochpunkt zum sichtbaren Außenpunkt)
  const H = holes.map(h => ring(h, false)).map(h => { let m = 0; for (let k = 1; k < h.length; k++) if (h[k][0] > h[m][0]) m = k; return { h, m, x: h[m][0] }; }).sort((a, b) => b.x - a.x);
  for (const { h, m } of H) {
    const [hx, hy] = h[m];
    // nächster Schnitt eines Strahls nach +x mit dem Rand
    let best = -1, bx = Infinity;
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length];
      if ((a[1] > hy) === (b[1] > hy)) continue;
      const x = a[0] + (hy - a[1]) * (b[0] - a[0]) / (b[1] - a[1]);
      if (x >= hx - 1e-12 && x < bx) { bx = x; best = a[0] > b[0] ? i : (i + 1) % P.length; }
    }
    if (best < 0) continue;
    // sichtbaren Punkt wählen: von den Punkten im Dreieck (Lochpunkt, Schnitt, Kandidat) den mit kleinstem Winkel
    let cand = best;
    const [cx, cy] = P[best];
    for (let i = 0; i < P.length; i++) {
      const [px, py] = P[i]; if (i === best || px < hx) continue;
      if (inTri(px, py, hx, hy, bx, hy, cx, cy) && Math.abs(py - hy) / Math.max(1e-12, px - hx) < Math.abs(cy - hy) / Math.max(1e-12, P[cand][0] - hx)) cand = i;
    }
    const seq = []; for (let k = 0; k <= h.length; k++) seq.push(h[(m + k) % h.length]);
    P = P.slice(0, cand + 1).concat(seq, [P[cand]], P.slice(cand + 1));
  }
  // Ohren abschneiden
  const out = [];
  let idx = P.map((_, i) => i), guard = 0;
  const cross = (a, b, c) => (P[b][0] - P[a][0]) * (P[c][1] - P[a][1]) - (P[b][1] - P[a][1]) * (P[c][0] - P[a][0]);
  while (idx.length > 3 && guard++ < 100000) {
    let cut = false;
    for (let k = 0; k < idx.length; k++) {
      const a = idx[(k + idx.length - 1) % idx.length], b = idx[k], c = idx[(k + 1) % idx.length];
      if (cross(a, b, c) <= 1e-14) continue;
      let ear = true;
      for (const q of idx) {
        if (q === a || q === b || q === c) continue;
        const [px, py] = P[q];
        if ((px === P[a][0] && py === P[a][1]) || (px === P[b][0] && py === P[b][1]) || (px === P[c][0] && py === P[c][1])) continue;
        if (inTri(px, py, P[a][0], P[a][1], P[b][0], P[b][1], P[c][0], P[c][1])) { ear = false; break; }
      }
      if (!ear) continue;
      out.push(P[a][0], P[a][1], P[b][0], P[b][1], P[c][0], P[c][1]);
      idx.splice(k, 1); cut = true; break;
    }
    if (!cut) {   // entartet (Selbstberührung): kleinstes Stück weg, damit es weitergeht
      let k = 0, best = Infinity; for (let q = 0; q < idx.length; q++) { const v = Math.abs(cross(idx[(q + idx.length - 1) % idx.length], idx[q], idx[(q + 1) % idx.length])); if (v < best) { best = v; k = q; } }
      idx.splice(k, 1);
    }
  }
  if (idx.length === 3 && cross(idx[0], idx[1], idx[2]) > 0) out.push(P[idx[0]][0], P[idx[0]][1], P[idx[1]][0], P[idx[1]][1], P[idx[2]][0], P[idx[2]][1]);
  return out;
}
function inTri(px, py, ax, ay, bx, by, cx, cy) {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by), d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy), d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const neg = d1 < 0 || d2 < 0 || d3 < 0, pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

// ---------------------------------------------------------------------------
// 3D-Teil aus der Zeichnung.
// mode 'cut':    Formen (gerade Tiefe: Material, ungerade: Durchbrüche) Höhe 0..thick
// mode 'pocket': Platte (Umriss + Rand) Höhe 0..thick, Formen ungerader Tiefe von oben depth tief (Inseln bleiben oben)
// mode 'plate':  nur Platte (für Gravur/Laser), Formen nicht im Modell
// Liefert Float32Array (Dreiecke, Normalen nach außen).
export function extrudeSketch(polys, { mode = 'cut', thick = 10, depth = 3, margin = 5 } = {}) {
  const tris = [];
  const face = (outer, holes, z, up) => {
    const t = triangulate(outer, holes);
    for (let k = 0; k < t.length; k += 6) {
      if (up) tris.push(t[k], t[k + 1], z, t[k + 2], t[k + 3], z, t[k + 4], t[k + 5], z);
      else tris.push(t[k], t[k + 1], z, t[k + 4], t[k + 5], z, t[k + 2], t[k + 3], z);
    }
  };
  // Wand entlang q von z0 bis z1; out = Material liegt links (Umlauf gegen den Uhrzeiger = außen)
  const wall = (q, z0, z1, materialInside) => {
    const ccw = polyArea(q) > 0, flip = ccw !== materialInside;
    for (let k = 0; k < q.length; k += 2) {
      const j = (k + 2) % q.length;
      let ax = q[k], ay = q[k + 1], bx = q[j], by = q[j + 1];
      if (flip) { [ax, bx] = [bx, ax]; [ay, by] = [by, ay]; }
      tris.push(ax, ay, z0, bx, by, z0, bx, by, z1, ax, ay, z0, bx, by, z1, ax, ay, z1);
    }
  };
  const N = nestPolys(polys);
  const b = polysBounds(polys);
  if (mode === 'cut') {
    for (const c of N) {
      const solid = c.depth % 2 === 0;
      wall(c.pts, 0, thick, solid);
      if (solid) { const holes = c.children.map(h => h.pts); face(c.pts, holes, thick, true); face(c.pts, holes, 0, false); }
    }
    return new Float32Array(tris);
  }
  const R = [b.xmin - margin, b.ymin - margin, b.xmax + margin, b.ymax + margin], rect = [R[0], R[1], R[2], R[1], R[2], R[3], R[0], R[3]];
  wall(rect, 0, thick, true);
  face(rect, [], 0, false);
  if (mode === 'plate') { face(rect, [], thick, true); return new Float32Array(tris); }
  // Taschen: Tiefe 0 (in der Platte) ist Tasche, Tiefe 1 Insel, …
  const top = N.filter(c => c.depth === 0).map(c => c.pts);
  face(rect, top, thick, true);
  const zf = Math.max(0.01, thick - depth);
  for (const c of N) {
    const pocket = c.depth % 2 === 0, holes = c.children.map(h => h.pts);
    wall(c.pts, zf, thick, !pocket);
    face(c.pts, holes, pocket ? zf : thick, true);
  }
  return new Float32Array(tris);
}

// Umrisse aus einem Graustufen-Raster (Text, Bild): Rand bei Wert 0,5 – Linienzüge in mm. img: Float32Array (0..1,
// 1 = Tinte), Zeilen von oben. pxMM: mm je Pixel. Benutzt die Konturverfolgung des Rechenkerns.
export function rasterOutlines(img, w, hgt, pxMM, isoContours) {
  // Rand freilassen, damit jede Kontur geschlossen ist; Feld = Wert − 0,5 (Rand bei 0)
  const W = w + 2, H = hgt + 2, F = new Float32Array(W * H).fill(-0.5);
  for (let y = 0; y < hgt; y++) for (let x = 0; x < w; x++) F[(H - 2 - y) * W + x + 1] = img[y * w + x] - 0.5;
  const loops = isoContours(F, W, H);
  // Konturpunkte in Zell-Einheiten (Zellmitte i bei i + 0,5): Pixel x liegt in Spalte x + 1
  const polys = loops.map(l => { const q = []; for (let k = 0; k < l.pts.length; k += 2) q.push((l.pts[k] - 1) * pxMM, (l.pts[k + 1] - 1) * pxMM); return { pts: q, closed: true }; });
  return cleanPolys(polys, pxMM * 0.05).map(p => ({ pts: simplify2(p.pts, pxMM * 0.15, p.closed), closed: p.closed }));
}
// Douglas-Peucker für [x, y, …]
export function simplify2(q, tol, closed = false) {
  const n = q.length / 2; if (n < 4) return q;
  const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
  if (closed) { let far = 0, fd = -1; for (let i = 1; i < n; i++) { const d = Math.hypot(q[2 * i] - q[0], q[2 * i + 1] - q[1]); if (d > fd) { fd = d; far = i; } } keep[far] = 1; }
  const st = [[0, n - 1]];
  if (closed) { const far = keep.indexOf(1, 1); st.length = 0; st.push([0, far], [far, n - 1]); }
  while (st.length) {
    const [a, b] = st.pop(); let bi = -1, bd = tol;
    const ax = q[2 * a], ay = q[2 * a + 1], vx = q[2 * b] - ax, vy = q[2 * b + 1] - ay, L2 = vx * vx + vy * vy;
    for (let i = a + 1; i < b; i++) {
      const px = q[2 * i] - ax, py = q[2 * i + 1] - ay, t = L2 > 0 ? Math.max(0, Math.min(1, (px * vx + py * vy) / L2)) : 0, d = Math.hypot(px - t * vx, py - t * vy);
      if (d > bd) { bd = d; bi = i; }
    }
    if (bi >= 0) { keep[bi] = 1; st.push([a, bi], [bi, b]); }
  }
  const o = []; for (let i = 0; i < n; i++) if (keep[i]) o.push(q[2 * i], q[2 * i + 1]);
  return o;
}
