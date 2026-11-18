// Rohling fräsen ohne 3D-Modell: Rechteck, Vieleck (3-, 5-, 6-, 8-Eck) oder Zylinder (Kreis), außen stehen lassen
// (Kontur außen, auf Wunsch rundherum freiräumen, Haltestege) oder als Tasche ausräumen,
// optional vorher die Oberseite planen. Dazu „Abschneiden“: Rohmaterial an einer Linie durchtrennen. Erzeugt Werkzeugwege im MOVE-Format direkt in
// Werkstückkoordinaten: Nullpunkt an einer Ecke, Kantenmitte oder der Mitte (Form bzw. Rohmaterial), Z0 an der Ober- oder
// Unterseite – jeweils mit Abstand von der Kante.
import { PathBuilder, MOVE, pathStats } from './toolpath.js';

export const BLANK_DEFAULTS = {
  shape: 'rect',          // 'rect' | 'poly' (Vieleck) | 'circle' | 'cut' (Abschneiden)
  width: 60, length: 40,  // Rechteck X × Y
  cornerR: 0,             // Eckenradius Rechteck / Vieleck
  cornerRelief: false,    // Tasche: Ecken freifräsen (Hundeknochen), damit ein Teil mit scharfen Ecken hineinpasst
  polySides: 6,           // Vieleck: 3, 5, 6 oder 8 Ecken (regelmäßig, eine Seite vorne)
  polyMeasure: 'flats',   // Maß über 'flats' (Schlüsselweite / Inkreis-Ø) | 'corners' (Eckmaß / Umkreis-Ø) | 'side' (Seitenlänge)
  polySize: 40,
  polyRot: 0,             // Drehung um Z (°, gegen den Uhrzeigersinn)
  diameter: 40,           // Zylinder
  mode: 'outside',        // 'outside': Form bleibt stehen · 'pocket': Form wird ausgeräumt
  origin: 'c',            // Nullpunkt X/Y an der Form: fl f fr / l c r / bl b br (vorne/hinten, links/rechts, c = Mitte)
  depth: 10,              // Frästiefe ab Oberseite
  stepdown: 2,            // Zustelltiefe
  stepoverPct: 40,        // seitliche Zustellung beim Räumen in % vom Fräser-Ø
  clearWidth: 0,          // außen: rundherum freiräumen (Breite ab Formkante), 0 = nur Kontur
  allowance: 0,           // Schlichtzugabe seitlich; > 0: Schlichtumlauf auf ganzer Tiefe am Ende
  faceDepth: 0,           // Oberseite vorher planen (mm), 0 = nein
  tabs: false, tabCount: 4, tabWidth: 6, tabHeight: 1.5,
  climb: true, rampAngle: 3, clearance: 1, safeZ: 5,
  feed: 800, plunge: 250, rampFeed: 500, rpm: 12000,
  // Abschneiden: Rohmaterial X × Y × Dicke, Schnittlinie senkrecht (bei X) oder waagerecht (bei Y)
  stockW: 100, stockL: 50, stockT: 10,
  cutAxis: 'x',           // 'x': Linie parallel zu Y bei X = cutPos · 'y': Linie parallel zu X bei Y = cutPos
  cutPos: 40,             // Abstand der Schnittkante von links bzw. vorne
  keep: 'low',            // Maß genau für: 'low' Stück links/vorne · 'high' Stück rechts/hinten · 'center' Fräsermitte auf Linie
  cutThrough: 0.2,        // so weit unter die Unterseite (Opferplatte)
  kerf: 0,                // Schnittbreite, 0 = Fräser-Ø
  cutOrigin: 'fl',        // Nullpunkt X/Y am Rohmaterial (wie origin)
  zOrigin: 'top',         // Z0 an der 'top' Oberseite | 'bottom' Unterseite des Rohmaterials
  matT: 10,               // Materialdicke (für Z0 unten, außer beim Abschneiden: dort stockT)
  offX: 0, offY: 0, offZ: 0, // Nullpunkt so weit von der Kante nach innen (Mitte: + = rechts/hinten); Z: in das Material hinein
};
const POLY_NAMES = { 3: 'Dreieck', 5: 'Fünfeck', 6: 'Sechseck', 8: 'Achteck' };
export const polyName = (n) => POLY_NAMES[n] || `${n}-Eck`;
// Vieleck: Abstand Mitte – Seite (Inkreisradius) aus dem gewählten Maß
export function polyApothem(p) {
  const n = Math.max(3, Math.round(+p.polySides || 6)), S = Math.max(0, +p.polySize || 0);
  return p.polyMeasure === 'corners' ? S / 2 * Math.cos(Math.PI / n) : p.polyMeasure === 'side' ? S / (2 * Math.tan(Math.PI / n)) : S / 2;
}
// alte Eingaben: 'center' / 'corner'
const anchorOf = (v) => v === 'center' ? 'c' : v === 'corner' ? 'fl' : (v || 'c');
// Nullpunkt (Formkoordinaten) für Anker a an der Box [x0,y0,x1,y1] mit Mitte (cx,cy), dazu Abstand von der Kante nach innen
export function anchorXY(a, box, cx, cy, offX = 0, offY = 0) {
  a = anchorOf(a);
  const fy = a[0] === 'f' ? -1 : a[0] === 'b' ? 1 : 0;
  const fx = a.includes('l') ? -1 : a.includes('r') ? 1 : 0;
  const x = fx < 0 ? box[0] + offX : fx > 0 ? box[2] - offX : cx + offX;
  const y = fy < 0 ? box[1] + offY : fy > 0 ? box[3] - offY : cy + offY;
  return [x, y];
}
// Z0 relativ zur Oberseite (Bahnen rechnen mit Z0 = Oberseite)
function originZ(p, T) { return p.zOrigin === 'bottom' ? -T + (+p.offZ || 0) : -(+p.offZ || 0); }

const ARC_TOL = 0.002;

// Geschlossener Umlauf (Werkzeugmitte) einer Form mit Versatz d (> 0 nach außen).
// Liefert { pts: [x,y,…] (erster = letzter Punkt), C: Bogenlängen, L } oder null, wenn die Form verschwindet.
// relief (nur Tasche, d < 0): an jeder spitzen Ecke der Bahn ein Abstecher entlang der Winkelhalbierenden in die Ecke
// (Hundeknochen) – so weit, dass der Fräser die Ecke der Form (bzw. ihren kleineren Eckenradius) ganz frei fräst.
function shapeLoop(p, d, cw, relief = false) {
  const pts = [];
  let reach = 0;   // Abstecher-Länge an einer Ecke, siehe unten
  const arc = (cx, cy, r, a0, a1) => {
    if (r < 1e-9) {
      pts.push(cx, cy);
      if (reach > 1e-4) { const a = (a0 + a1) / 2; pts.push(cx + reach * Math.cos(a), cy + reach * Math.sin(a), cx, cy); }
      return;
    }
    const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / (2 * Math.acos(Math.max(-1, 1 - ARC_TOL / r)))));
    for (let k = 0; k <= n; k++) { const a = a0 + (a1 - a0) * k / n; pts.push(cx + r * Math.cos(a), cy + r * Math.sin(a)); }
  };
  if (p.shape === 'circle') {
    const r = p.diameter / 2 + d;
    if (r < 0.01) return null;
    arc(0, 0, r, -Math.PI / 2, 1.5 * Math.PI);
  } else if (p.shape === 'poly') {
    // regelmäßiges Vieleck, Seite 0 vorne; Ecken mit Radius r (Mittelpunkte auf dem Vieleck mit Inkreis A − r)
    const n = Math.max(3, Math.round(+p.polySides || 6)), A = polyApothem(p) + d, rot = (+p.polyRot || 0) * Math.PI / 180;
    if (A < 0.01) return null;
    const r = Math.min(Math.max(0, (+p.cornerR || 0) + d), A), k = Math.PI / n;
    // Fräsermitte steht −d/sin(Eckwinkel/2) vor der Ecke; sie muss bis −d + rc·(1/sin − 1) heran (rc = Eckenradius der Form)
    if (relief && d < 0) reach = Math.max(0, (-d - (+p.cornerR || 0)) * (1 / Math.cos(k) - 1));
    const th = (i) => -Math.PI / 2 + rot + 2 * k * i;
    pts.push(A * Math.cos(th(0)), A * Math.sin(th(0)));
    for (let i = 0; i < n; i++) { const c = (A - r) / Math.cos(k); arc(c * Math.cos(th(i) + k), c * Math.sin(th(i) + k), r, th(i), th(i + 1)); }
    pts.push(A * Math.cos(th(0)), A * Math.sin(th(0)));
  } else {
    const a = p.width / 2 + d, b = p.length / 2 + d;
    if (a < 0.01 || b < 0.01) return null;
    const r = Math.min(Math.max(0, (+p.cornerR || 0) + d), a, b);
    if (relief && d < 0) reach = Math.max(0, (-d - (+p.cornerR || 0)) * (Math.SQRT2 - 1));
    // gegen den Uhrzeigersinn ab Mitte der Vorderseite
    pts.push(0, -b);
    arc(a - r, -b + r, r, -Math.PI / 2, 0);
    arc(a - r, b - r, r, 0, Math.PI / 2);
    arc(-a + r, b - r, r, Math.PI / 2, Math.PI);
    arc(-a + r, -b + r, r, Math.PI, 1.5 * Math.PI);
    pts.push(0, -b);
  }
  // doppelte Punkte entfernen
  const q = [pts[0], pts[1]];
  for (let i = 2; i < pts.length; i += 2) if (Math.hypot(pts[i] - q[q.length - 2], pts[i + 1] - q[q.length - 1]) > 1e-7) q.push(pts[i], pts[i + 1]);
  if (cw) { const r = []; for (let i = q.length - 2; i >= 0; i -= 2) r.push(q[i], q[i + 1]); q.length = 0; q.push(...r); }
  return withLengths(q);
}
function withLengths(pts) {
  const n = pts.length / 2, C = new Float64Array(n);
  for (let i = 1; i < n; i++) C[i] = C[i - 1] + Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]);
  return { pts, C, L: C[n - 1] };
}
// Punkt bei Bogenlänge s (beliebig oft herum)
function posAt(lp, s) {
  const { pts, C, L } = lp;
  let u = L > 0 ? s - Math.floor(s / L) * L : 0;
  let lo = 0, hi = C.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (C[m] <= u) lo = m; else hi = m; }
  const seg = C[hi] - C[lo], t = seg > 0 ? (u - C[lo]) / seg : 0;
  return [pts[2 * lo] + (pts[2 * hi] - pts[2 * lo]) * t, pts[2 * lo + 1] + (pts[2 * hi + 1] - pts[2 * lo + 1]) * t];
}
// Bogenlänge des nächstgelegenen Punkts
function nearestS(lp, x, y) {
  const { pts, C } = lp;
  let best = Infinity, bs = 0;
  for (let i = 0; i + 1 < C.length; i++) {
    const ax = pts[2 * i], ay = pts[2 * i + 1], vx = pts[2 * i + 2] - ax, vy = pts[2 * i + 3] - ay, l2 = vx * vx + vy * vy;
    let t = l2 > 0 ? ((x - ax) * vx + (y - ay) * vy) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = Math.hypot(ax + vx * t - x, ay + vy * t - y);
    if (d < best) { best = d; bs = C[i] + (C[i + 1] - C[i]) * t; }
  }
  return bs;
}

export function generateBlank(params, tool) {
  const p = Object.assign({}, BLANK_DEFAULTS, params);
  if (p.shape === 'cut') return generateCut(p, tool);
  const warnings = [];
  const R = tool.diameter / 2;
  const D = tool.diameter;
  const flute = Math.max(0.1, +tool.fluteLength || D * 2.5);
  const depth = Math.max(0.01, +p.depth);
  const faceDepth = p.mode === 'outside' ? Math.max(0, +p.faceDepth || 0) : 0;
  const zTop = -faceDepth;
  let step = Math.max(0.05, +p.stepdown);
  if (step > flute) { step = flute; warnings.push(`Zustelltiefe auf Schneidenlänge ${fmt(flute)} mm begrenzt.`); }
  const side = Math.max(0.05, D * Math.min(95, Math.max(5, +p.stepoverPct)) / 100);
  const allow = Math.max(0, +p.allowance || 0);
  const clr = Math.max(0.2, +p.clearance || 1);
  const safeZ = Math.max(clr, +p.safeZ || 5);
  const slope = Math.tan(Math.max(0.5, Math.min(45, +p.rampAngle || 3)) * Math.PI / 180);
  const feed = +p.feed, plunge = +p.plunge, rampFeed = +p.rampFeed || plunge;
  const outside = p.mode !== 'pocket';
  // Gleichlauf (M3): außen im Uhrzeigersinn, innen gegen den Uhrzeigersinn
  const cw = outside ? p.climb !== false : p.climb === false;
  const pb = new PathBuilder();
  const ops = [];
  const dims = p.shape === 'circle' ? [p.diameter, p.diameter] : p.shape === 'poly' ? [polyApothem(p), polyApothem(p)] : [p.width, p.length];
  if (!(dims[0] > 0 && dims[1] > 0)) return { error: 'Maße müssen größer als 0 sein.', warnings, ops };
  if (depth - faceDepth <= 0) return { error: 'Frästiefe muss größer sein als die Plantiefe.', warnings, ops };
  // Umriss der Form (für Nullpunkt an Ecke/Kante und das Planen)
  const edge0 = shapeLoop(p, 0, false);
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < edge0.pts.length; i += 2) { box[0] = Math.min(box[0], edge0.pts[i]); box[1] = Math.min(box[1], edge0.pts[i + 1]); box[2] = Math.max(box[2], edge0.pts[i]); box[3] = Math.max(box[3], edge0.pts[i + 1]); }
  if (p.shape === 'poly') { dims[0] = box[2] - box[0]; dims[1] = box[3] - box[1]; }
  const O = anchorXY(p.origin, box, 0, 0, +p.offX || 0, +p.offY || 0);
  const shift = [-O[0], -O[1]];
  const Oz = originZ(p, Math.max(0, +p.matT || 0));
  if (p.zOrigin === 'bottom' && !(+p.matT > 0)) warnings.push('Für Z0 an der Unterseite die Materialdicke eingeben.');
  if (p.zOrigin === 'bottom' && depth > +p.matT + 1e-6) warnings.push(`Frästiefe ${fmt(depth)} mm geht unter die Unterseite (Materialdicke ${fmt(+p.matT)} mm) – Opferplatte unterlegen.`);
  const X = (x) => x + shift[0], Y = (y) => y + shift[1];
  const push = (t, x, y, z, f = 0) => pb.push(t, X(x), Y(y), z, f);
  const rapid = (x, y, z) => push(MOVE.RAPID, x, y, z);
  let cur = null;   // aktuelle Position in Formkoordinaten
  let tabPts = null; // Mitte der Haltestege (Werkstückkoordinaten, für die Vorschau)
  const at = (t, x, y, z, f) => { push(t, x, y, z, f); cur = [x, y, z]; };

  // Höhenstufen: gleichmäßig, nie tiefer als step
  const levels = (from, to) => { const n = Math.max(1, Math.ceil((from - to) / step - 1e-9)); return Array.from({ length: n }, (_, i) => from - (from - to) * (i + 1) / n); };

  // Umlauf ab Bogenlänge s0 bis s1 gehen; zOf(s) liefert die Höhe (Rampe, Haltestege), Sprungstellen in bp
  function walk(lp, s0, s1, zOf, bp = [], rampEnd = -Infinity) {
    const { C, L } = lp;
    const marks = [];
    const k0 = Math.floor(s0 / L), k1 = Math.ceil(s1 / L);
    for (let k = k0; k <= k1; k++) for (let i = 0; i < C.length; i++) { const s = k * L + C[i]; if (s > s0 + 1e-9 && s < s1 - 1e-9) marks.push(s); }
    for (const b of bp) for (let k = k0 - 1; k <= k1; k++) { const s = k * L + b; if (s > s0 + 1e-9 && s < s1 - 1e-9) marks.push(s); }
    if (rampEnd > s0 && rampEnd < s1) marks.push(rampEnd);
    marks.push(s1);
    marks.sort((a, b) => a - b);
    let last = s0;
    for (const s of marks) {
      if (s - last < 1e-9 && s !== s1) continue;
      const [x, y] = posAt(lp, s);
      const zA = zOf(s - 1e-7), zB = zOf(s + 1e-7);
      const inRamp = s <= rampEnd + 1e-9;
      at(inRamp ? MOVE.RAMP : MOVE.CUT, x, y, zA, inRamp ? rampFeed : feed);
      if (Math.abs(zB - zA) > 1e-6 && s !== s1) at(zB < zA ? MOVE.PLUNGE : MOVE.CUT, x, y, zB, zB < zA ? plunge : feed);
      last = s;
    }
  }
  // Haltestege: Bereiche (Bogenlänge) je Umlauf, in denen nicht tiefer als tabTop gefräst wird
  const tabTop = -depth + Math.max(0, +p.tabHeight || 0);
  function tabsFor(lp, d) {
    if (!(outside && p.tabs && p.tabCount > 0 && tabTop > -depth)) return null;
    const n = Math.round(p.tabCount);
    const half = (+p.tabWidth || 0) / 2 + d;   // Werkzeugmitte muss um Fräserradius (+Zugabe) daneben bleiben
    const centers = [];
    if (p.shape === 'rect' && (n === 2 || n === 4)) {
      const a = p.width / 2 + d, b = p.length / 2 + d;
      const pts = n === 2 ? [[a, 0], [-a, 0]] : [[0, -b], [a, 0], [0, b], [-a, 0]];
      for (const [x, y] of pts) centers.push(nearestS(lp, x, y));
    } else for (let i = 0; i < n; i++) centers.push(lp.L * i / n);
    centers.sort((a, b) => a - b);
    const edge = shapeLoop(p, 0, cw);
    tabPts = centers.map(c => { const [x, y] = posAt(lp, c), [ex, ey] = posAt(edge, nearestS(edge, x, y)); return [X(ex), Y(ey)]; });
    return centers.map(c => [c - half, c + half]);
  }
  const inTab = (tabs, L, s) => { if (!tabs) return false; const u = s - Math.floor(s / L) * L; return tabs.some(([a, b]) => (u >= a && u <= b) || (u + L >= a && u + L <= b) || (u - L >= a && u - L <= b)); };
  const tabBp = (tabs) => tabs ? tabs.flat() : [];
  // Startpunkt eines Umlaufs: Mitte der größten Lücke zwischen Haltestegen
  const startS = (lp, tabs) => {
    if (!tabs || !tabs.length) return 0;
    let best = -1, bs = 0;
    for (let i = 0; i < tabs.length; i++) { const e = tabs[i][1], nx = (i + 1 < tabs.length ? tabs[i + 1][0] : tabs[0][0] + lp.L); if (nx - e > best) { best = nx - e; bs = (e + nx) / 2; } }
    return bs;
  };

  // Umlauf mit Rampe von zFrom auf z (gleitend entlang der Bahn), danach eine volle Runde auf z
  function rampLoop(lp, s0, zFrom, z, tabs) {
    if (lp.L < 0.3) {   // praktisch ein Punkt: senkrecht eintauchen
      if (tool.type && !['flat', 'bull', 'ball', 'oflute', 'corn'].includes(tool.type)) warnings.push('Senkrechtes Eintauchen mit einem Fräser, der nicht über Mitte schneidet.');
      at(MOVE.PLUNGE, cur[0], cur[1], z, plunge);
      return s0;
    }
    const sR = s0 + Math.max(0, zFrom - z) / slope;
    const zOf = (s) => { let zz = Math.max(z, zFrom - (s - s0) * slope); if (zz < tabTop && inTab(tabs, lp.L, s)) zz = tabTop; return zz; };
    walk(lp, s0, sR + lp.L, zOf, tabBp(tabs), sR);
    return sR + lp.L;
  }
  function lap(lp, s0, z, tabs) {
    const zOf = (s) => (z < tabTop && inTab(tabs, lp.L, s) ? tabTop : z);
    walk(lp, s0, s0 + lp.L, zOf, tabBp(tabs));
    return s0 + lp.L;
  }
  // seitlich (auf gleicher Höhe, im freien oder schneidend) zu einem anderen Umlauf wechseln
  function hop(lp, z, tabs) {
    const s = nearestS(lp, cur[0], cur[1]);
    const [x, y] = posAt(lp, s);
    const zz = z < tabTop && inTab(tabs, lp.L, s) ? tabTop : z;
    if (zz > cur[2] + 1e-6) at(MOVE.CUT, cur[0], cur[1], zz, feed);
    at(MOVE.CUT, x, y, zz, feed);
    if (z < zz - 1e-6) at(MOVE.PLUNGE, x, y, z, plunge);
    return s;
  }
  const start = (x, y, z) => { if (!cur) { rapid(x, y, safeZ); cur = [x, y, safeZ]; } if (z < cur[2]) { rapid(x, y, z); cur = [x, y, z]; } };
  const retract = () => { if (cur && cur[2] < safeZ) { rapid(cur[0], cur[1], safeZ); cur[2] = safeZ; } };
  const goAbove = (x, y, z) => {   // über (x,y) auf Höhe z, auf kürzestem Weg durch freien Raum
    if (cur[2] < z) at(MOVE.RAPID, cur[0], cur[1], z);
    at(MOVE.RAPID, x, y, Math.max(z, cur[2]));
    if (cur[2] > z) at(MOVE.RAPID, x, y, z);
  };

  // --- 1. Oberseite planen (Zickzack, Rampe auf der ersten Bahn)
  if (faceDepth > 0) {
    const mark = pb.n;
    // mindestens so weit, wie die Kontur danach außen fräst (sonst Eilgang auf Planhöhe ins ungeplante Material)
    const ext = Math.max(0, +p.clearWidth || 0, R + allow + 0.1);
    const Ax = Math.max(-box[0], box[2]) + ext, Ay = Math.max(-box[1], box[3]) + ext;
    const nLines = Math.max(1, Math.ceil(2 * Ay / side - 1e-9));   // Bahnabstand = seitliche Zustellung
    const ys = Array.from({ length: nLines + 1 }, (_, i) => -Ay + 2 * Ay * i / nLines);
    const line = withLengths([-Ax - R, ys[0], Ax + R, ys[0], -Ax - R, ys[0]]);
    let zPrev = 0;
    for (const z of levels(0, -faceDepth)) {
      if (!cur) start(-Ax - R, ys[0], zPrev + clr); else goAbove(-Ax - R, ys[0], zPrev + clr);
      let s = rampLoop(line, 0, zPrev + clr, z, null);
      // bis zum rechten Ende der ersten Bahn
      const half = line.L / 2, u = s - Math.floor(s / line.L) * line.L;
      walk(line, s, s + ((half - u) % line.L + line.L) % line.L, () => z);
      let right = true;
      for (let i = 1; i < ys.length; i++) {
        const x = right ? Ax + R : -Ax - R;
        at(MOVE.CUT, x, ys[i], z, feed);
        at(MOVE.CUT, -x, ys[i], z, feed);
        right = !right;
      }
      zPrev = z;
    }
    retract();
    ops.push({ name: 'Oberseite planen', from: mark, to: pb.n });
  }

  // --- 2. Kontur / Tasche
  const mark2 = pb.n;
  const zLevels = levels(zTop, -depth);
  if (outside) {
    const dC = R + allow;
    const band = Math.max(0, +p.clearWidth || 0);
    const dMax = Math.max(dC, band - R);
    const nB = Math.ceil((dMax - dC) / side - 1e-9);
    const offs = Array.from({ length: nB + 1 }, (_, i) => dMax - (dMax - dC) * i / Math.max(1, nB));   // außen → innen
    if (nB === 0) offs.length = 1, offs[0] = dC;
    const loops = offs.map(d => shapeLoop(p, d, cw));
    const tabs = nB === 0 ? tabsFor(loops[0], dC) : null;
    if (p.tabs && nB > 0) warnings.push('Haltestege nur bei „Nur Kontur“ (ohne Freiräumen).');
    if (p.tabs && tabs && tabTop <= -depth + 1e-6) warnings.push('Steghöhe 0 – keine Haltestege.');
    let zPrev = zTop;
    for (const z of zLevels) zPrev = level(loops, z, zPrev, tabs);
    if (allow > 0) finishPass(shapeLoop(p, R, cw), tabsFor(shapeLoop(p, R, cw), R), loops[loops.length - 1]);
  } else {
    const dOut = -(R + allow);
    const outer = shapeLoop(p, dOut, cw);
    if (!outer) return { error: allow ? `Fräser Ø${fmt(D)} ist mit dieser Schlichtzugabe zu groß für die Tasche.` : `Fräser Ø${fmt(D)} ist zu groß für diese Tasche.`, warnings, ops };
    const relief = !!p.cornerRelief && p.shape !== 'circle';
    if (p.shape !== 'circle' && !relief && (+p.cornerR || 0) < R - 1e-6) warnings.push(`Innenecken bekommen den Fräserradius R${fmt(R)} (eingestellt: R${fmt(+p.cornerR || 0)}).`);
    const m0 = p.shape === 'circle' ? p.diameter / 2 + dOut : p.shape === 'poly' ? polyApothem(p) + dOut : Math.min(p.width, p.length) / 2 + dOut;
    // Die Umläufe innen haben spitze Ecken. Dort liegen zwei Umläufe um Zustellung / sin(Eckwinkel/2) auseinander –
    // ab Zustellung > R·(1 + sin(Eckwinkel/2)) bliebe zwischen ihnen ein Zacken stehen. Deshalb dort begrenzen.
    let stepP = side;
    if (p.shape !== 'circle') {
      const th = p.shape === 'poly' ? Math.PI * (Math.max(3, Math.round(+p.polySides)) - 2) / Math.max(3, Math.round(+p.polySides)) : Math.PI / 2;
      const cap = 0.95 * R * (1 + Math.sin(th / 2));
      if (side > cap) { stepP = cap; warnings.push(`Seitliche Zustellung in der Tasche auf ${fmt(cap / D * 100)} % begrenzt – sonst bleiben in den Ecken Zacken stehen.`); }
    }
    const mIn = Math.min(m0, Math.min(stepP, 0.9 * R));
    const n = Math.ceil((m0 - mIn) / stepP - 1e-9);
    const offs = Array.from({ length: n + 1 }, (_, i) => dOut - (m0 - mIn) * (n - i) / Math.max(1, n));   // innen → außen
    if (n === 0) offs.length = 1, offs[0] = dOut;
    // Ecken freifräsen: nur auf dem äußersten Umlauf (Wand) und beim Schlichten
    const loops = offs.map((d, i) => shapeLoop(p, d, cw, relief && i === offs.length - 1)).filter(Boolean);
    let zPrev = zTop;
    for (const z of zLevels) zPrev = level(loops, z, zPrev, null);
    if (allow > 0) finishPass(shapeLoop(p, -R, cw, relief), null, loops[loops.length - 1]);
  }
  // Eine Ebene: Rampe auf dem ersten Umlauf, dann die übrigen Umläufe nacheinander.
  // Ab der zweiten Ebene geht es auf dem frei geräumten Boden der Ebene darüber zum Rampenstart (kein Anheben).
  function level(loops, z, zPrev, tabs) {
    const L0 = loops[0];
    let s0, zFrom;
    if (!cur || cur[2] >= safeZ - 1e-6) {
      s0 = startS(L0, tabs);
      const [x, y] = posAt(L0, s0);
      zFrom = zPrev + clr;
      if (!cur) start(x, y, zFrom); else goAbove(x, y, zFrom);
    } else {
      s0 = nearestS(L0, cur[0], cur[1]);
      const [x, y] = posAt(L0, s0);
      if (Math.hypot(x - cur[0], y - cur[1]) > 1e-6) at(MOVE.LINK, x, y, cur[2], feed);
      zFrom = zPrev;
    }
    rampLoop(L0, s0, zFrom, z, tabs);
    for (let i = 1; i < loops.length; i++) { const s = hop(loops[i], z, null); lap(loops[i], s, z, null); }
    return z;
  }
  // Schlichtumlauf auf ganzer Tiefe (in Abschnitten nicht länger als die Schneide), von oben nach unten
  function finishPass(lp, tabs, from) {
    if (!lp) return;
    const chunks = Math.max(1, Math.ceil((depth - faceDepth) / (flute * 0.95) - 1e-9));
    for (let c = 1; c <= chunks; c++) {
      const z = zTop - (depth - faceDepth) * c / chunks;
      const s = nearestS(from, cur[0], cur[1]);
      const [x, y] = posAt(from, s);
      if (Math.hypot(x - cur[0], y - cur[1]) > 1e-6) goAbove(x, y, Math.max(cur[2], z));
      if (cur[2] > z) at(MOVE.LINK, x, y, z, feed);
      const s1 = hop(lp, z, tabs);
      lap(lp, s1, z, tabs);
      hop(from, cur[2], null);
    }
  }
  retract();
  const nm = p.shape === 'circle' ? ['Zylinder außen', 'Kreistasche'] : p.shape === 'poly' ? [polyName(Math.round(+p.polySides)) + ' außen', polyName(Math.round(+p.polySides)) + 'tasche'] : ['Rechteck außen', 'Rechtecktasche'];
  ops.push({ name: outside ? nm[0] : nm[1], from: mark2, to: pb.n });

  if (depth > flute + 1e-6) warnings.push(`Frästiefe ${fmt(depth)} mm ist größer als die Schneidenlänge ${fmt(flute)} mm – der Schaft reibt an der Wand.`);
  if (outside && !p.tabs && p.clearWidth <= 0) warnings.push('Ohne Haltestege: Wenn bis ganz durch gefräst wird, löst sich das Teil am Ende.');
  const moves = shiftZ(pb.result(), Oz);
  const STR = 5;
  const opMoves = ops.map(o => moves.slice(o.from * STR, o.to * STR));
  const stats = pathStats(moves, 3000);
  const outline = []; for (let i = 0; i + 2 < edge0.pts.length; i += 2) outline.push([edge0.pts[i], edge0.pts[i + 1]]);
  return { moves, ops: ops.map((o, i) => ({ name: o.name, moves: opMoves[i] })), stats, warnings, dims, shift, tabPts, box, outline, zTop: -Oz };
}

// Abschneiden: gerade Nut quer durch das Rohmaterial, Ebene für Ebene im Zickzack.
// Die Bahn beginnt und endet außerhalb des Materials (Überlauf Fräserradius + Abstand),
// daher wird nur im Freien eingetaucht – keine Rampe nötig. Breitere Schnitte (Spanraum
// bei dicken Platten) mit mehreren Bahnen nebeneinander, immer zur Abfallseite hin.
function generateCut(p, tool) {
  const warnings = [], ops = [];
  const R = tool.diameter / 2, D = tool.diameter;
  const flute = Math.max(0.1, +tool.fluteLength || D * 2.5);
  const W = +p.stockW, L = +p.stockL, T = +p.stockT;
  if (!(W > 0 && L > 0 && T > 0)) return { error: 'Maße müssen größer als 0 sein.', warnings, ops };
  const alongX = p.cutAxis === 'y';            // Schnittlinie läuft in X-Richtung
  const span = alongX ? L : W;                 // Maß quer zur Linie
  const len = alongX ? W : L;                  // Länge der Linie im Material
  const pos = +p.cutPos;
  if (!(pos > 0 && pos < span)) return { error: `Schnittposition muss zwischen 0 und ${fmt(span)} mm liegen.`, warnings, ops };
  const depth = T + Math.max(0, +p.cutThrough || 0);
  let step = Math.max(0.05, +p.stepdown);
  if (step > flute) { step = flute; warnings.push(`Zustelltiefe auf Schneidenlänge ${fmt(flute)} mm begrenzt.`); }
  const kerf = Math.max(D, +p.kerf || 0);
  const side = Math.max(0.05, D * Math.min(95, Math.max(5, +p.stepoverPct)) / 100);
  const clr = Math.max(0.2, +p.clearance || 1);
  const safeZ = Math.max(clr, +p.safeZ || 5);
  const feed = +p.feed, plunge = +p.plunge;
  // quer zur Linie (u), Rohmaterial mittig: Linie bei c = pos − span/2
  const c = pos - span / 2;
  const nK = Math.ceil((kerf - D) / side - 1e-9);
  const offs = Array.from({ length: nK + 1 }, (_, i) => nK ? (kerf - D) * i / nK : 0);
  const us = p.keep === 'high' ? offs.map(o => c - R - o) : p.keep === 'center' ? offs.map(o => c - (kerf - D) / 2 + o) : offs.map(o => c + R + o);
  const uMin = Math.min(...us) - R, uMax = Math.max(...us) + R;
  if (uMin < -span / 2 - 1e-6 || uMax > span / 2 + 1e-6) warnings.push('Der Schnitt reicht über den Rand des Rohmaterials.');
  const pieces = [Math.max(0, uMin + span / 2), Math.max(0, span / 2 - uMax)];
  const O = anchorXY(p.cutOrigin, [-W / 2, -L / 2, W / 2, L / 2], 0, 0, +p.offX || 0, +p.offY || 0);
  const shift = [-O[0], -O[1]];
  const Oz = originZ(p, T);
  const pb = new PathBuilder();
  // (u quer, v längs) -> Werkstück
  const push = (t, u, v, z, f = 0) => alongX ? pb.push(t, v + shift[0], u + shift[1], z, f) : pb.push(t, u + shift[0], v + shift[1], z, f);
  const vEnd = len / 2 + R + clr;
  // Haltestege: Brücken quer über die Nut, gleichmäßig entlang der Linie
  const tabTop = -depth + Math.max(0, +p.tabHeight || 0);
  const useTabs = p.tabs && p.tabCount > 0 && tabTop > -depth;
  const nT = useTabs ? Math.round(p.tabCount) : 0;
  const tc = Array.from({ length: nT }, (_, i) => -len / 2 + len * (i + 0.5) / nT);
  const half = (+p.tabWidth || 0) / 2 + R;
  const tabs = tc.map(v => [v - half, v + half]);
  if (tabs.some((t, i) => i && t[0] < tabs[i - 1][1])) warnings.push('Haltestege überlappen – weniger oder schmalere Stege wählen.');
  const um = (uMin + uMax) / 2;   // Stegmitte = Nutmitte
  const tabPts = useTabs ? tc.map(v => alongX ? [v + shift[0], um + shift[1]] : [um + shift[0], v + shift[1]]) : null;
  if (p.tabs && !useTabs) warnings.push('Steghöhe 0 – keine Haltestege.');
  let cu = 0, cv = -vEnd, cz = safeZ;
  const at = (t, u, v, z, f) => { push(t, u, v, z, f); cu = u; cv = v; cz = z; };
  // gerade Bahn bis v1 auf Höhe z; in Stegbereichen nicht tiefer als tabTop
  const run = (v1, z) => {
    const dir = Math.sign(v1 - cv);
    const bps = z < tabTop ? tabs.flat().filter(b => (b - cv) * dir > 1e-9 && (v1 - b) * dir > 1e-9).sort((a, b) => (a - b) * dir) : [];
    const zAt = (v) => (z < tabTop && tabs.some(([a, b]) => v > a && v < b) ? tabTop : z);
    for (const b of [...bps, v1]) {
      const zz = zAt((cv + b) / 2);
      if (zz > cz + 1e-6) at(MOVE.CUT, cu, cv, zz, feed);
      else if (zz < cz - 1e-6) at(MOVE.PLUNGE, cu, cv, zz, plunge);
      at(MOVE.CUT, cu, b, zz, feed);
    }
  };
  const n = Math.max(1, Math.ceil(depth / step - 1e-9));
  const zs = Array.from({ length: n }, (_, i) => -depth * (i + 1) / n);
  pb.push(MOVE.RAPID, ...(alongX ? [-vEnd + shift[0], us[0] + shift[1]] : [us[0] + shift[0], -vEnd + shift[1]]), safeZ);
  cu = us[0];
  at(MOVE.RAPID, cu, cv, clr);
  let order = us.map((_, i) => i);
  for (const z of zs) {
    for (let k = 0; k < order.length; k++) {
      const u = us[order[k]];
      if (Math.abs(u - cu) > 1e-9) at(MOVE.LINK, u, cv, cz, feed);   // im Freien neben dem Material
      if (cz > z) at(MOVE.PLUNGE, cu, cv, z, plunge);                 // außerhalb des Materials
      run(cv < 0 ? vEnd : -vEnd, z);
    }
    order = order.reverse();
  }
  at(MOVE.RAPID, cu, cv, safeZ);
  ops.push({ name: 'Abschneiden', from: 0, to: pb.n });
  if (depth > flute + 1e-6) warnings.push(`Frästiefe ${fmt(depth)} mm ist größer als die Schneidenlänge ${fmt(flute)} mm – der Schaft reibt an der Wand.`);
  if (!useTabs) warnings.push('Ohne Haltestege: Beide Stücke gut spannen, das abgeschnittene löst sich am Ende.');
  const moves = shiftZ(pb.result(), Oz);
  const stats = pathStats(moves, 3000);
  const cutLine = alongX ? [[-W / 2 + shift[0], c + shift[1]], [W / 2 + shift[0], c + shift[1]]] : [[c + shift[0], -L / 2 + shift[1]], [c + shift[0], L / 2 + shift[1]]];
  return { moves, ops: [{ name: 'Abschneiden', moves }], stats, warnings, dims: [W, L], shift, tabPts, cutLine, pieces, kerf: uMax - uMin, depth, box: [-W / 2, -L / 2, W / 2, L / 2], zTop: -Oz };
}
// Z0 verschieben: Bahnen sind mit Z0 = Oberseite gerechnet
function shiftZ(m, Oz) { if (Oz) for (let o = 0; o < m.length; o += 5) m[o + 3] -= Oz; return m; }

function fmt(v) { return String(+(+v).toFixed(3)).replace('.', globalThis.FW_DEC === '.' ? '.' : ','); }
