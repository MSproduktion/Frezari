// Negativ-Aufnahme (Nest, „Soft Jaws“): Gegenstück für das gewendete Teil. Aus dem 3D-Modell wird die Form der oberen
// „Tiefe“ mm genommen, umgedreht, um das Spiel vergrößert und als Tasche in einen Opferblock gesetzt. Innenecken bekommen
// Freistiche („Hundeknochen“), damit der Fräser (Radius cornerR) überall hinkommt und das Teil ganz aufliegt.
// Ergebnis ist ein normales Dreiecksnetz (Block mit Tasche) – darauf rechnen alle Bearbeitungen wie gewohnt.
// Die Tasche ist immer von oben einsetzbar: Hinterschnitte des Teils werden aufgefüllt (Höhenraster von oben).

import { Grid, rasterizeMesh, NEG, edt, diskMax, fillClosedHoles } from './grid.js';
import { isoContours } from './contour.js';

export const NEST_DEFAULTS = { depth: 10, gap: 0.05, gapZ: 0, flip: 'x', reliefs: true, reliefDia: 'auto', partRound: false, partRoundR: 'auto', multi: false, multiX: 2, multiY: 1, multiGap: 6, fillHoles: true, fillDia: 10, shape: 'box', size: 'auto', margin: 10, floor: 5, sizeX: 80, sizeY: 60, sizeZ: 20, diameter: 80 };

function bounds(pos) {
  const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { const v = pos[i + k]; if (v < b[k]) b[k] = v; if (v > b[k + 3]) b[k + 3] = v; }
  return b;
}

// pos: Teil in Maschinenlage (wie auf Seite 1), cfg: Einstellungen, cornerR: Radius des kleinsten Fräsers (0 = keine Freistiche),
// partR: Radius der Innenecken am Teil selbst (Fräser von Seite 1; 0 = scharfe Ecken angenommen)
export function buildNest(pos, cfg0, cornerR = 0, partR = 0) { return nestMesh(nestDepth(pos, cfg0, cornerR, partR), cfg0); }

// Mehrere Taschen (Haken „Mehrere Taschen“): das Tiefenbild einer Tasche im Raster X × Y wiederholt, Abstand von
// Taschenrand zu Taschenrand multiGap. Tasche (i, j) liegt um (i · px, j · py) mm gegenüber der ersten (vorne links).
// Ergebnis wie nestDepth (für nestMesh/nestPlace), dazu info.tile = { nx, ny, px, py }.
export function nestTile(dep, cfg0) {
  const cfg = Object.assign({}, NEST_DEFAULTS, cfg0 || {});
  const tx = cfg.multi ? Math.max(1, Math.min(20, Math.round(+cfg.multiX || 1))) : 1, ty = cfg.multi ? Math.max(1, Math.min(20, Math.round(+cfg.multiY || 1))) : 1;
  if (tx * ty <= 1 || !dep?.D) return dep;
  const { D, grid: { x0, y0, h, nx, ny } } = dep;
  let i0 = nx, i1 = -1, j0 = ny, j1 = -1;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (D[j * nx + i] > 1e-4) { if (i < i0) i0 = i; if (i > i1) i1 = i; if (j < j0) j0 = j; if (j > j1) j1 = j; }
  if (i1 < 0) return dep;
  const gap = Math.max(1, +cfg.multiGap || 0), sx = i1 - i0 + 1 + Math.round(gap / h), sy = j1 - j0 + 1 + Math.round(gap / h);
  const nx2 = nx + (tx - 1) * sx, ny2 = ny + (ty - 1) * sy, D2 = new Float32Array(nx2 * ny2);
  for (let b = 0; b < ty; b++) for (let a = 0; a < tx; a++) {
    for (let j = j0; j <= j1; j++) {
      const src = j * nx, dst = (j + b * sy) * nx2 + a * sx;
      for (let i = i0; i <= i1; i++) { const v = D[src + i]; if (v > D2[dst + i]) D2[dst + i] = v; }
    }
  }
  return { D: D2, grid: { x0, y0, h, nx: nx2, ny: ny2 }, warnings: dep.warnings, info: Object.assign({}, dep.info, { tile: { nx: tx, ny: ty, px: sx * h, py: sy * h } }) };
}

// Schritt 1: Tiefenbild der Tasche (gewendetes Teil, Spiel, aufgefüllte Bohrungen, Freistiche) – das ist die Aufnahme;
// es wird mit dem Projekt gespeichert. D: Tiefe je Zelle (mm, auf 0,001 gerundet), grid: Raster.
export function nestDepth(pos, cfg0, cornerR = 0, partR = 0) {
  const cfg = Object.assign({}, NEST_DEFAULTS, cfg0 || {});
  const warnings = [];
  const b = bounds(pos), H = b[5] - b[2];
  const d = Math.max(0.1, Math.min(+cfg.depth || 10, H));
  if ((+cfg.depth || 0) > H + 1e-6) warnings.push(`Tiefe der Aufnahme auf die Teilhöhe ${fmt(H)} mm begrenzt.`);
  const gap = Math.max(0, +cfg.gap || 0), gapZ = Math.max(0, +cfg.gapZ || 0), R = cfg.reliefs !== false ? Math.max(0, cornerR) : 0;
  // Raster: fein genug für die Passung (höchstens 3 Mio. Zellen)
  const fillR = cfg.fillHoles !== false && +cfg.fillDia > 0 ? +cfg.fillDia / 2 : 0;
  const PR = cfg.partRound ? Math.max(0, +partR || 0) : 0;
  const W = b[3] - b[0], L = b[4] - b[1], pad = gap + 2 * R + 1 + PR + (fillR > 0 ? fillR + 1 : 0);   // Rand: Auffüllen braucht Platz um das Teil
  let h = Math.max(0.025, Math.min(0.05, gap > 0 ? gap : 0.05));
  h = Math.max(h, Math.sqrt((W + 2 * pad) * (L + 2 * pad) / 3e6));
  const g = Grid.around(b[0], b[1], b[3], b[4], h, pad);
  const { cons } = rasterizeMesh(pos, g);
  const { nx, ny, n } = g;
  // steile Wand: mehr als steepMin Höhenunterschied je Zelle (bei 0,05 mm Zellen > ~63°)
  const steepMin = Math.max(0.1, 3 * h);
  // Tiefe je Zelle in der Lage der Aufnahme (gewendet: um X spiegelt Y, um Y spiegelt X)
  let D = new Float32Array(n);
  const ztop = b[5], zcut = ztop - d;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const si = cfg.flip === 'y' ? nx - 1 - i : i, sj = cfg.flip === 'y' ? j : ny - 1 - j, v = cons[sj * nx + si];
    D[j * nx + i] = v > NEG / 2 ? Math.max(0, Math.min(d, v - zcut)) : 0;
  }
  // Bohrungen ignorieren: Bohrungen und schmale Vertiefungen bis Ø fillDia auffüllen (in der Aufnahme sonst Zapfen, die
  // nichts halten, aber viel Fräsarbeit machen). Schließen = Maximum, dann Minimum über eine Kreisscheibe mit Radius Ø/2.
  const filled = fillR > 0 ? fillClosedHoles(D, nx, ny, fillR / h + 0.5) : 0;
  // Innenecken am Teil gerundet: Seite 1 wurde mit einem runden Fräser (Radius PR) gefräst, das Teil hat in seinen
  // Innenecken (und in Spalten schmaler als der Fräser) Material stehen. Die Tasche bekommt dort Platz dafür: genau das,
  // was ein Schaftfräser mit Radius PR von oben stehen lässt (Schließen: Maximum, dann Minimum über die Kreisscheibe).
  // Sonst stößt das Teil mit dieser Rundung an die scharfe Kante der Tasche und geht nicht ganz hinein.
  if (PR > h) {
    const r = PR / h, dil = diskMax(D, nx, ny, r), neg = new Float32Array(n);
    for (let k = 0; k < n; k++) neg[k] = -dil[k];
    const ero = diskMax(neg, nx, ny, r);
    for (let k = 0; k < n; k++) { const v = -ero[k]; if (v > D[k]) D[k] = v; }
  }
  // Spiel seitlich (Tasche größer) und unten (tiefer)
  if (gap > 0) { const r = gap / h; if (r >= 0.5) D = diskMax(D, nx, ny, Math.max(1, Math.round(r))); }
  if (gapZ > 0) for (let k = 0; k < n; k++) if (D[k] > 1e-6) D[k] += gapZ;
  // Freistiche: je Tiefenstufe die Stellen suchen, an die ein Fräser mit Radius R nicht kommt, und dort einen Kreis
  // (Radius R) so setzen, dass die Ecke auf dem Kreis liegt – plus den Weg dorthin (Fräser fährt von innen hinein).
  let reliefs = 0, narrow = 0;
  if (R > h) {
    // Freistich etwas größer als der Fräser (0,1 mm), damit er auch mit gröberem Rechenraster sicher ganz hineinkommt
    const rc = R / h, rc2 = rc * rc, rr = (R + 0.1) / h;
    const hist = new Map();
    for (let k = 0; k < n; k++) if (D[k] > 1e-4) { const key = Math.round(D[k] * 1000); hist.set(key, (hist.get(key) || 0) + 1); }
    const levels = [...hist].filter(([, c]) => c >= 30).sort((a, b2) => b2[1] - a[1]).slice(0, 16).map(([k]) => k / 1000);
    // dazu gleichmäßig alle 1 mm (Ecken an Schrägen wandern sonst zwischen den Stufen zu weit)
    const dm = Math.max(0, ...levels); for (let t = 1; t < dm; t += 1) levels.push(t);
    levels.sort((a, b2) => a - b2);
    const D2 = D.slice();
    const stamp = (cx, cy, L) => {   // Kreis (Zellkoordinaten, Radius rr) mit Tiefe L
      const i0 = Math.max(0, Math.floor(cx - rr - 1)), i1 = Math.min(nx - 1, Math.ceil(cx + rr + 1)), j0 = Math.max(0, Math.floor(cy - rr - 1)), j1 = Math.min(ny - 1, Math.ceil(cy + rr + 1));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const dx = i + 0.5 - cx, dy = j + 0.5 - cy; if (dx * dx + dy * dy <= (rr + 0.5) * (rr + 0.5)) { const k = j * nx + i; if (D2[k] < L) D2[k] = L; } }
    };
    // Ecken auf Tiefe Lv im Fenster [wi0 … wi1] × [wj0 … wj1] (Zellen): Stellen, an die der Fräser (Radius rc) nicht kommt.
    // Je Ecke der Kreismittelpunkt (Kreis durch die Ecke, Richtung erreichbarer Bereich) und die nächste erreichbare Zelle.
    // (für ein Raster Dg mit gnx Spalten, Fräserradius rcg und Freistichradius rrg in dessen Zellen; sc = Zellgröße / h)
    const cornerFinder = (Dg, gnx, rcg, rrg, sc) => (Lv, wi0, wj0, wi1, wj1, count) => {
      const rc = rcg, rc2 = rc * rc, rr = rrg;
      const w = wi1 - wi0 + 1, wh = wj1 - wj0 + 1, m = w * wh, out = [];
      const P = new Uint8Array(m), notP = new Uint8Array(m); let cnt = 0;
      for (let j = 0; j < wh; j++) for (let i = 0; i < w; i++) { const q = j * w + i; if (Dg[(wj0 + j) * gnx + wi0 + i] >= Lv - 1e-6) { P[q] = 1; cnt++; } else notP[q] = 1; }
      if (!cnt) return out;
      const dOut = edt(notP, w, wh);
      const A = new Uint8Array(m); let ca = 0; for (let q = 0; q < m; q++) if (P[q] && dOut[q] > rc2) { A[q] = 1; ca++; }
      const dA = ca ? edt(A, w, wh) : null;
      const miss = new Uint8Array(m);
      for (let q = 0; q < m; q++) if (P[q] && (!dA || dA[q] > (rc + 0.75) * (rc + 0.75))) miss[q] = 1;
      const seen = new Uint8Array(m);
      for (let k0 = 0; k0 < m; k0++) {
        if (!miss[k0] || seen[k0]) continue;
        // Komponente: Zelle mit größtem Abstand zum erreichbaren Bereich = Ecke
        const st = [k0]; seen[k0] = 1; let tip = k0, td = -1, size = 0;
        while (st.length) {
          const k = st.pop(), i = k % w; size++;
          const dd = dA ? dA[k] : Infinity; if (dd > td) { td = dd; tip = k; }
          for (const q of [i > 0 ? k - 1 : -1, i < w - 1 ? k + 1 : -1, k >= w ? k - w : -1, k < m - w ? k + w : -1]) if (q >= 0 && miss[q] && !seen[q]) { seen[q] = 1; st.push(q); }
        }
        if (!dA || td > (3 * rc) * (3 * rc)) { if (count) narrow += size * sc * sc; continue; }   // zu eng, hier kommt der Fräser gar nicht hin
        const ti = tip % w, tj = (tip / w) | 0, sr = Math.ceil(Math.sqrt(td)) + 2;
        let ai = -1, aj = -1, ad = Infinity;
        for (let j = Math.max(0, tj - sr); j <= Math.min(wh - 1, tj + sr); j++) for (let i = Math.max(0, ti - sr); i <= Math.min(w - 1, ti + sr); i++) if (A[j * w + i]) { const q = (i - ti) ** 2 + (j - tj) ** 2; if (q < ad) { ad = q; ai = i; aj = j; } }
        if (ai < 0) { if (count) narrow += size * sc * sc; continue; }
        const px = wi0 + ti + 0.5, py = wj0 + tj + 0.5, ax = wi0 + ai + 0.5, ay = wj0 + aj + 0.5, dl = Math.hypot(ax - px, ay - py) || 1;
        out.push({ x: px + (ax - px) / dl * rr, y: py + (ay - py) / dl * rr, ax, ay, L: Lv });
      }
      return out;
    };
    // Freistich mit Weg zum erreichbaren Bereich (Fräser fährt von innen hinein)
    const relief = (c) => { const steps = Math.max(1, Math.ceil(Math.hypot(c.ax - c.x, c.ay - c.y) / 0.5)); for (let s = 0; s <= steps; s++) stamp(c.x + (c.ax - c.x) * s / steps, c.y + (c.ay - c.y) * s / steps, c.L); };
    const findCorners = cornerFinder(D, nx, rc, rr, 1);
    const pad = Math.ceil(4 * rc + 4);
    const all = [];
    if (n > 250000) {
      // großes Raster: Ecken erst im halb so feinen Raster suchen (ein Viertel der Zellen), dann jede im feinen Raster
      // im Fenster drumherum genau bestimmen
      const cnx = Math.ceil(nx / 2), cny = Math.ceil(ny / 2), Dc = new Float32Array(cnx * cny);
      for (let J = 0; J < cny; J++) for (let I = 0; I < cnx; I++) {
        let v = Infinity; for (let j = 2 * J; j < Math.min(ny, 2 * J + 2); j++) for (let i = 2 * I; i < Math.min(nx, 2 * I + 2); i++) v = Math.min(v, D[j * nx + i]);
        Dc[J * cnx + I] = v;
      }
      const coarse = cornerFinder(Dc, cnx, rc / 2, rr / 2, 2);
      for (const Lv of levels) {
        if (Lv <= 1e-4) continue;
        for (const cc of coarse(Lv, 0, 0, cnx - 1, cny - 1, true)) {
          const X = cc.x * 2, Y = cc.y * 2;
          const wi0 = Math.max(0, Math.floor(X - pad)), wi1 = Math.min(nx - 1, Math.ceil(X + pad)), wj0 = Math.max(0, Math.floor(Y - pad)), wj1 = Math.min(ny - 1, Math.ceil(Y + pad));
          let c = null, cd = 3 * rr;
          for (const q of findCorners(Lv, wi0, wj0, wi1, wj1, false)) { const d = Math.hypot(q.x - X, q.y - Y); if (d < cd) { cd = d; c = q; } }
          if (c && !all.some(q => q.L === Lv && Math.hypot(q.x - c.x, q.y - c.y) < 0.3 * rr)) all.push(c);
        }
      }
    } else for (const Lv of levels) if (Lv > 1e-4) for (const c of findCorners(Lv, 0, 0, nx - 1, ny - 1, true)) all.push(c);
    // Ecken an schrägen oder runden Wänden (Fase, Rundung) wandern mit der Tiefe. Damit der Freistich der Kante über die
    // ganze Tiefe folgt, wird zwischen zwei Freistichen derselben Ecke auf Zwischentiefen nachgerechnet (nur im Fenster
    // drumherum), bis die Punkte dicht liegen; dazwischen läuft die Nut mit der Tiefe schräg mit.
    const between = (a, b, depth) => {
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (dist <= 0.3 * rr || Math.abs(b.L - a.L) < 0.02 || depth > 10) return [b];
      const Lm = (a.L + b.L) / 2, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const wi0 = Math.max(0, Math.floor(Math.min(a.x, b.x) - pad)), wi1 = Math.min(nx - 1, Math.ceil(Math.max(a.x, b.x) + pad));
      const wj0 = Math.max(0, Math.floor(Math.min(a.y, b.y) - pad)), wj1 = Math.min(ny - 1, Math.ceil(Math.max(a.y, b.y) + pad));
      let c = null, cd = Math.max(0.5 * rr, 0.3 * dist);
      for (const q of findCorners(Lm, wi0, wj0, wi1, wj1, false)) { const d = Math.hypot(q.x - mx, q.y - my); if (d < cd) { cd = d; c = q; } }
      if (!c) return null;   // dazwischen keine Ecke: nicht dieselbe Kante
      const l = between(a, c, depth + 1), r = l && between(c, b, depth + 1);
      return l && r ? [...l, ...r] : null;
    };
    // Weg der Nut (Kreismitten) liegt überall in der Tasche mindestens so tief wie die Nut dort? Sonst gehören die Punkte
    // nicht zu einer Kante, und die Nut schnitte quer durch stehendes Material
    const pathOK = (a, chain) => {
      let p = a;
      for (const q of chain) {
        const ns = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 0.5));
        for (let s = 0; s <= ns; s++) {
          const t = s / ns, x = p.x + (q.x - p.x) * t, y = p.y + (q.y - p.y) * t, L = p.L + (q.L - p.L) * t;
          const i = Math.min(nx - 1, Math.max(0, Math.floor(x))), j = Math.min(ny - 1, Math.max(0, Math.floor(y)));
          if (D[j * nx + i] < L - 0.3) return false;
        }
        p = q;
      }
      return true;
    };
    // höchstens so weit, wie eine Kante bei diesem Tiefenunterschied wandern kann (Schräge ≥ ~20°), mindestens 1 R
    const reach = (dL) => Math.max(rr, 2.75 * dL / h);
    // Nut von a über die Kette bis zum letzten Punkt; die Tiefe läuft dabei mit
    const groove = (a, chain) => {
      let p = a;
      for (const q of chain) {
        relief(q);
        const ns = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 0.5));
        for (let s = 1; s <= ns; s++) { const t = s / ns; stamp(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t, p.L + (q.L - p.L) * t); }
        p = q;
      }
    };
    // Ende einer Kette: die Ecke weiter in Richtung Lto verfolgen, solange es sie gibt (Schritt halbieren, wenn sie
    // zu weit wandert oder dort schon endet)
    const extend = (a, Lto, depth) => {
      if (Math.abs(Lto - a.L) < 0.05 || depth > 12) return;
      let hi = Lto, c = null;
      for (let it = 0; it < 5 && !c; it++) {
        const Lm = (a.L + hi) / 2;
        const wi0 = Math.max(0, Math.floor(a.x - pad)), wi1 = Math.min(nx - 1, Math.ceil(a.x + pad)), wj0 = Math.max(0, Math.floor(a.y - pad)), wj1 = Math.min(ny - 1, Math.ceil(a.y + pad));
        let cd = Math.min(2 * rr, reach(Math.abs(Lm - a.L)));
        for (const q of findCorners(Lm, wi0, wj0, wi1, wj1, false)) { const d = Math.hypot(q.x - a.x, q.y - a.y); if (d < cd) { cd = d; c = q; } }
        if (!c) hi = Lm;
      }
      if (!c) return;
      const chain = between(a, c, 0) || [c];
      if (!pathOK(a, chain)) return;
      groove(a, chain);
      extend(c, Lto, depth + 1);
    };
    // je Freistich: Fortsetzung auf der nächsttieferen Stufe in der Nähe; Kettenenden nach oben bzw. unten verlängern
    const byL = [...new Set(all.map(c => c.L))].sort((p, q) => p - q);
    let links = 0;
    const linkedFrom = new Set();
    for (const a of all) {
      const li = byL.indexOf(a.L), next = byL[li + 1];
      relief(a);
      let b = null;
      if (next !== undefined) {
        let bd = reach(next - a.L);
        for (const q of all) if (q.L === next) { const d = Math.hypot(q.x - a.x, q.y - a.y); if (d < bd) { bd = d; b = q; } }
      }
      let chain = b && between(a, b, 0);
      if (chain && !pathOK(a, chain)) chain = null;
      if (chain) { links++; linkedFrom.add(b); groove(a, chain); }
      else extend(a, next !== undefined ? next : dm, 0);
    }
    for (const a of all) if (!linkedFrom.has(a)) { const li = byL.indexOf(a.L); extend(a, li > 0 ? byL[li - 1] : 0.02, 0); }
    reliefs = all.length - links;
    D = D2;
  }
  if (narrow > 0) warnings.push(`Stellen schmaler als der Fräser Ø${fmt(2 * R)} – dort passt er nicht hinein (${fmt(narrow * h * h)} mm²). Kleineren Fräser nehmen.`);
  // auf 0,001 mm runden: gleich hohe Stellen sind dann genau gleich (keine Mini-Wände im Netz)
  for (let k = 0; k < n; k++) D[k] = Math.round(D[k] * 1000) / 1000;
  return { D, grid: { x0: g.x0, y0: g.y0, h, nx, ny }, warnings, info: { h, depth: d, reliefs, filled: filled * h * h, cornerR: R, partR: PR } };
}

// Schritt 2: Opferblock und Netz (Block mit Tasche) aus dem Tiefenbild; Ursprung = Blockmitte unten
// Lage der Tasche im Opferblock: Taschenumriss (Rasterzellen), Mitte pcx/pcy (Netz: Blockmitte unten = 0), Block.
// Auch für den Nullpunkt aus der Aufnahme (Aufspannung 2 ohne neues Antasten) – ohne das Netz zu bauen.
export function nestPlace(dep, cfg0) {
  const cfg = Object.assign({}, NEST_DEFAULTS, cfg0 || {});
  const D = dep.D, { h, nx, ny } = dep.grid, g = { x0: dep.grid.x0, y0: dep.grid.y0 };
  const warnings = [];
  // Taschenumriss
  let pi0 = nx, pi1 = -1, pj0 = ny, pj1 = -1, dmax = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const v = D[j * nx + i]; if (v > 1e-4) { if (i < pi0) pi0 = i; if (i > pi1) pi1 = i; if (j < pj0) pj0 = j; if (j > pj1) pj1 = j; if (v > dmax) dmax = v; } }
  if (pi1 < 0) return null;
  const pX0 = g.x0 + pi0 * h, pX1 = g.x0 + (pi1 + 1) * h, pY0 = g.y0 + pj0 * h, pY1 = g.y0 + (pj1 + 1) * h;
  const pcx = (pX0 + pX1) / 2, pcy = (pY0 + pY1) / 2, pw = pX1 - pX0, pl = pY1 - pY0;
  // Opferblock
  const margin = Math.max(1, +cfg.margin || 10), floor = Math.max(0.5, +cfg.floor || 5);
  const block = { shape: cfg.shape === 'cyl' ? 'cyl' : 'box' };
  if (block.shape === 'box') {
    block.sizeX = cfg.size === 'fixed' ? Math.max(1, +cfg.sizeX) : round1(pw + 2 * margin);
    block.sizeY = cfg.size === 'fixed' ? Math.max(1, +cfg.sizeY) : round1(pl + 2 * margin);
    block.sizeZ = cfg.size === 'fixed' ? Math.max(1, +cfg.sizeZ) : round1(dmax + floor);
    if (block.sizeX < pw + 2 || block.sizeY < pl + 2) warnings.push(`Opferblock ${fmt(block.sizeX)} × ${fmt(block.sizeY)} mm ist zu klein für die Tasche (${fmt(pw)} × ${fmt(pl)} mm) – mindestens 1 mm Rand.`);
  } else {
    block.diameter = cfg.size === 'fixed' ? Math.max(1, +cfg.diameter) : round1(Math.hypot(pw, pl) + 2 * margin);
    block.sizeZ = cfg.size === 'fixed' ? Math.max(1, +cfg.sizeZ) : round1(dmax + floor);
    if (block.diameter < Math.hypot(pw, pl) + 2) warnings.push(`Opferblock Ø${fmt(block.diameter)} mm ist zu klein für die Tasche (Diagonale ${fmt(Math.hypot(pw, pl))} mm).`);
  }
  if (block.sizeZ < dmax + 0.5) { warnings.push(`Opferblock ${fmt(block.sizeZ)} mm ist dünner als die Tasche (${fmt(dmax)} mm) – Dicke auf ${fmt(dmax + 0.5)} mm erhöht.`); block.sizeZ = round1(dmax + 0.5); }
  return { pi0, pi1, pj0, pj1, pcx, pcy, pw, pl, dmax, block, warnings };
}
export function nestMesh(dep, cfg0) {
  const cfg = Object.assign({}, NEST_DEFAULTS, cfg0 || {});
  const D = dep.D, { h, nx, ny } = dep.grid, n = nx * ny, g = { x0: dep.grid.x0, y0: dep.grid.y0, h, nx, ny, n };
  const warnings = dep.warnings.slice(), { depth: d, reliefs, cornerR: R, filled } = dep.info;
  const steepMin = Math.max(0.1, 3 * h);
  const pl0 = nestPlace(dep, cfg);
  if (!pl0) return { pos: new Float32Array(0), warnings: ['Keine Tasche: Das Modell hat in dieser Tiefe keine Form.'], info: {} };
  const { pi0, pi1, pj0, pj1, pcx, pcy, pw, pl, dmax, block } = pl0;
  warnings.push(...pl0.warnings);
  const T = block.sizeZ;
  // Netz: Taschenbereich als Höhenraster (Fenster um die Tasche), Rest des Blocks als große Flächen. Ursprung = Blockmitte unten.
  const out = [];
  const tri = (a, bb, c) => out.push(a[0] - pcx, a[1] - pcy, a[2], bb[0] - pcx, bb[1] - pcy, bb[2], c[0] - pcx, c[1] - pcy, c[2]);
  const quad = (a, bb, c, dd) => { tri(a, bb, c); tri(a, c, dd); };
  const wi0 = Math.max(0, pi0 - 3), wi1 = Math.min(nx - 1, pi1 + 3), wj0 = Math.max(0, pj0 - 3), wj1 = Math.min(ny - 1, pj1 + 3);
  const Z = (i, j) => T - D[j * nx + i], X = (i) => g.x0 + (i + 0.5) * h, Y = (j) => g.y0 + (j + 0.5) * h;
  const thr = Math.max(0.25, 4 * h);
  // Wandlage zwischen den Rasterpunkten: Anteil „oben“ (Höhe ≥ t) leicht geglättet (Binomialfilter 5 × 5). Die Wand liegt
  // dort, wo dieser Anteil 0,5 ist – so wird sie glatt statt treppig (je Rasterstufe nur noch Bruchteile einer Zelle).
  // Wand bei Anteil 0,6 statt 0,5: leicht zur höheren Seite – die Tasche wird nie enger als im Raster (Ecken und
  // Rundungen sonst bis ~0,01 mm enger), höchstens etwa 0,01 mm weiter
  const LEV = 0.6;
  const ww = wi1 - wi0 + 1, wh = wj1 - wj0 + 1, smooth = new Map(), BW = [1, 4, 6, 4, 1];
  const field = (t) => {
    const key = Math.round(t * 200);
    if (smooth.has(key)) return smooth.get(key);
    if (smooth.size >= 48) return null;   // sehr viele verschiedene Stufen: Wand mittig (wie ohne Glättung)
    const a = new Float32Array(ww * wh), b = new Float32Array(ww * wh);
    for (let j = 0; j < wh; j++) for (let i = 0; i < ww; i++) a[j * ww + i] = Z(wi0 + i, wj0 + j) >= t ? 1 : 0;
    for (let j = 0; j < wh; j++) for (let i = 0; i < ww; i++) { let v = 0; for (let q = -2; q <= 2; q++) { const ii = Math.min(ww - 1, Math.max(0, i + q)); v += BW[q + 2] * a[j * ww + ii]; } b[j * ww + i] = v / 16; }
    for (let j = 0; j < wh; j++) for (let i = 0; i < ww; i++) { let v = 0; for (let q = -2; q <= 2; q++) { const jj = Math.min(wh - 1, Math.max(0, j + q)); v += BW[q + 2] * b[jj * ww + i]; } a[j * ww + i] = v / 16; }
    smooth.set(key, a);
    return a;
  };
  for (let j = wj0; j < wj1; j++) {
    let run = -1, rz = 0;
    const flush = (iEnd) => { if (run >= 0) { quad([X(run), Y(j), rz], [X(iEnd), Y(j), rz], [X(iEnd), Y(j + 1), rz], [X(run), Y(j + 1), rz]); run = -1; } };
    for (let i = wi0; i < wi1; i++) {
      const a = Z(i, j), bq = Z(i + 1, j), c = Z(i + 1, j + 1), e = Z(i, j + 1);
      const mx = Math.max(a, bq, c, e), mn = Math.min(a, bq, c, e);
      // ebene Stücke (Blockoberseite, Taschenböden) je Zeile zusammenfassen
      if (mx - mn < 1e-6) { if (run >= 0 && Math.abs(a - rz) > 1e-6) flush(i); if (run < 0) { run = i; rz = a; } continue; }
      flush(i);
      const x0 = X(i), x1 = X(i + 1), y0 = Y(j), y1 = Y(j + 1);
      if (mx - mn <= thr) { quad([x0, y0, a], [x1, y0, bq], [x1, y1, c], [x0, y1, e]); continue; }
      // Wand: Ecken in „oben“ und „unten“ teilen (größte Lücke der sortierten Höhen); nur eine große Lücke -> glatte Wand
      const zs = [a, bq, c, e], srt = zs.slice().sort((u, v) => u - v);
      let g1 = 0, gi = 0; for (let q = 0; q < 3; q++) if (srt[q + 1] - srt[q] > g1) { g1 = srt[q + 1] - srt[q]; gi = q; }
      let big = 0; for (let q = 0; q < 3; q++) if (srt[q + 1] - srt[q] > thr) big++;
      const t = (srt[gi] + srt[gi + 1]) / 2, F = big === 1 ? field(t) : null;
      if (big === 1) {
        const P = [[x0, y0, a, i, j], [x1, y0, bq, i + 1, j], [x1, y1, c, i + 1, j + 1], [x0, y1, e, i, j + 1]];
        const hi = P.map(v => v[2] >= t), sv = P.map(v => F ? F[(v[4] - wj0) * ww + v[3] - wi0] : (v[2] >= t ? 1 : 0));
        // Schnittpunkt auf der Kante k -> k+1 (von der oberen zur unteren Ecke)
        const cross = (k) => {
          const k2 = (k + 1) % 4, H = hi[k] ? k : k2, L = hi[k] ? k2 : k;
          let u = sv[H] - sv[L] > 1e-6 ? (sv[H] - LEV) / (sv[H] - sv[L]) : 0.5;
          u = Math.min(0.95, Math.max(0.05, u));
          const x = P[H][0] + (P[L][0] - P[H][0]) * u, y = P[H][1] + (P[L][1] - P[H][1]) * u;
          return { x, y, zh: P[H][2], zl: P[L][2] };
        };
        const X4 = [0, 1, 2, 3].map(k => hi[k] !== hi[(k + 1) % 4] ? cross(k) : null);
        const nCross = X4.filter(Boolean).length;
        const poly = (vs) => { for (let q = 1; q + 1 < vs.length; q++) tri(vs[0], vs[q], vs[q + 1]); };
        const wall = (p, q) => {
          // Normale zur unteren Seite (rechts von p -> q)
          let lx = 0, ly = 0, ln = 0; for (let k = 0; k < 4; k++) if (!hi[k]) { lx += P[k][0]; ly += P[k][1]; ln++; }
          lx /= ln; ly /= ln;
          if ((q.x - p.x) * (ly - p.y) - (q.y - p.y) * (lx - p.x) > 0) [p, q] = [q, p];
          quad([p.x, p.y, p.zl], [q.x, q.y, q.zl], [q.x, q.y, q.zh], [p.x, p.y, p.zh]);
        };
        if (nCross === 2) {
          const up = [], dn = [];
          for (let k = 0; k < 4; k++) {
            (hi[k] ? up : dn).push([P[k][0], P[k][1], P[k][2]]);
            const x = X4[k]; if (x) { up.push([x.x, x.y, x.zh]); dn.push([x.x, x.y, x.zl]); }
          }
          poly(up); poly(dn);
          const xs = X4.filter(Boolean); wall(xs[0], xs[1]);
          continue;
        }
        if (nCross === 4) {
          // Sattel: verbunden ist die Seite, deren geglätteter Anteil in der Zellmitte überwiegt
          const hiJoin = (sv[0] + sv[1] + sv[2] + sv[3]) / 4 >= 0.5;
          const C = (k, top) => [X4[k].x, X4[k].y, top ? X4[k].zh : X4[k].zl], K = (k) => [P[k][0], P[k][1], P[k][2]];
          const join = hiJoin ? (k) => hi[k] : (k) => !hi[k];
          const big6 = [];
          for (let k = 0; k < 4; k++) { if (join(k)) big6.push(K(k)); big6.push(C(k, hiJoin)); }
          poly(big6);
          for (let k = 0; k < 4; k++) if (!join(k)) { const kp = (k + 3) % 4; poly([C(kp, !hiJoin), K(k), C(k, !hiJoin)]); wall(X4[kp], X4[k]); }
          continue;
        }
      }
      // mehrere Stufen in einer Zelle: vier Viertel auf Eckhöhe, senkrechte Wände auf den Mittellinien
      const xm = (x0 + x1) / 2, ym = (y0 + y1) / 2;
      quad([x0, y0, a], [xm, y0, a], [xm, ym, a], [x0, ym, a]);
      quad([xm, y0, bq], [x1, y0, bq], [x1, ym, bq], [xm, ym, bq]);
      quad([xm, ym, c], [x1, ym, c], [x1, y1, c], [xm, y1, c]);
      quad([x0, ym, e], [xm, ym, e], [xm, y1, e], [x0, y1, e]);
      const wallX = (x, ya, yb, zl, zr) => { if (Math.abs(zl - zr) < 1e-6) return; if (zl > zr) quad([x, ya, zr], [x, yb, zr], [x, yb, zl], [x, ya, zl]); else quad([x, yb, zl], [x, ya, zl], [x, ya, zr], [x, yb, zr]); };
      const wallY = (y, xa, xb, zf, zb) => { if (Math.abs(zf - zb) < 1e-6) return; if (zf > zb) quad([xb, y, zb], [xa, y, zb], [xa, y, zf], [xb, y, zf]); else quad([xa, y, zf], [xb, y, zf], [xb, y, zb], [xa, y, zb]); };
      wallX(xm, y0, ym, a, bq); wallX(xm, ym, y1, e, c); wallY(ym, x0, xm, a, e); wallY(ym, xm, x1, bq, c);
    }
    flush(wi1);
  }
  // Rand des Fensters (Knotenmitten) und Block außen
  const fx0 = X(wi0), fx1 = X(wi1), fy0 = Y(wj0), fy1 = Y(wj1);
  if (block.shape === 'box') {
    const bx0 = pcx - block.sizeX / 2, bx1 = pcx + block.sizeX / 2, by0 = pcy - block.sizeY / 2, by1 = pcy + block.sizeY / 2;
    const ex0 = Math.max(bx0, fx0), ex1 = Math.min(bx1, fx1), ey0 = Math.max(by0, fy0), ey1 = Math.min(by1, fy1);
    const top = (xa, ya, xb, yb) => { if (xb - xa > 1e-9 && yb - ya > 1e-9) quad([xa, ya, T], [xb, ya, T], [xb, yb, T], [xa, yb, T]); };
    top(bx0, by0, bx1, ey0); top(bx0, ey1, bx1, by1); top(bx0, ey0, ex0, ey1); top(ex1, ey0, bx1, ey1);
    quad([bx0, by0, 0], [bx0, by1, 0], [bx1, by1, 0], [bx1, by0, 0]);                       // unten
    quad([bx0, by0, 0], [bx1, by0, 0], [bx1, by0, T], [bx0, by0, T]);                       // vorne
    quad([bx1, by0, 0], [bx1, by1, 0], [bx1, by1, T], [bx1, by0, T]);                       // rechts
    quad([bx1, by1, 0], [bx0, by1, 0], [bx0, by1, T], [bx1, by1, T]);                       // hinten
    quad([bx0, by1, 0], [bx0, by0, 0], [bx0, by0, T], [bx0, by1, T]);                       // links
  } else {
    const r = block.diameter / 2, N = 144, P = (k) => [pcx + r * Math.cos(k / N * 2 * Math.PI), pcy + r * Math.sin(k / N * 2 * Math.PI)];
    // Oberseite zwischen Fenster-Rechteck und Kreis: Strahlen von der Mitte
    const rect = (k) => { const a = k / N * 2 * Math.PI, dx = Math.cos(a), dy = Math.sin(a); const t = Math.min(dx > 1e-12 ? (fx1 - pcx) / dx : dx < -1e-12 ? (fx0 - pcx) / dx : Infinity, dy > 1e-12 ? (fy1 - pcy) / dy : dy < -1e-12 ? (fy0 - pcy) / dy : Infinity); return [pcx + dx * t, pcy + dy * t]; };
    for (let k = 0; k < N; k++) {
      const a0 = rect(k), a1 = rect(k + 1), c0 = P(k), c1 = P(k + 1);
      quad([a0[0], a0[1], T], [c0[0], c0[1], T], [c1[0], c1[1], T], [a1[0], a1[1], T]);
      quad([c0[0], c0[1], 0], [c1[0], c1[1], 0], [c1[0], c1[1], T], [c0[0], c0[1], T]);
      tri([pcx, pcy, 0], [c1[0], c1[1], 0], [c0[0], c0[1], 0]);
    }
    // Ecken des Fensters, die die Strahlen auslassen, gibt es nicht: Strahlen treffen das Rechteck lückenlos (Ecken über k)
  }
  // Umrisslinien für die Anzeige: je Stufe der Tasche (ebene Böden) eine Linie an der Oberkante der Wand
  const lines = [];
  {
    const hist = new Map();
    for (let k = 0; k < n; k++) if (D[k] > 1e-4) { const key = Math.round(D[k] * 1000); hist.set(key, (hist.get(key) || 0) + 1); }
    const lv = [0, ...[...hist].filter(([, c]) => c >= 30).sort((a, b2) => b2[1] - a[1]).slice(0, 12).map(([k]) => k / 1000).sort((a, b2) => a - b2)];
    const F = new Float32Array(n);
    for (let q = 1; q < lv.length; q++) {
      const t = (lv[q - 1] + lv[q]) / 2, z = T - lv[q - 1] + 0.01, Fs = field(T - t);
      // wie die Wände: aus dem geglätteten Anteil „oben“ (glatte Linie statt Treppe)
      for (let k = 0; k < n; k++) F[k] = D[k] - t;
      if (Fs) for (let j = wj0; j <= wj1; j++) for (let i = wi0; i <= wi1; i++) F[j * nx + i] = LEV - Fs[(j - wj0) * ww + i - wi0];
      // nur an der Oberkante einer echten Stufe: oben liegt die Fläche dieser Stufe, unten geht es deutlich tiefer
      // (sonst Linien auf Schrägen und gestapelte Ringe mitten auf hohen Wänden)
      const edge = (x, y) => {
        const i0 = Math.max(0, Math.min(nx - 2, Math.floor(x - 1))), j0 = Math.max(0, Math.min(ny - 2, Math.floor(y - 1)));
        let lo = Infinity, hi = -Infinity;
        for (let j = j0; j <= Math.min(ny - 1, j0 + 2); j++) for (let i = i0; i <= Math.min(nx - 1, i0 + 2); i++) { const v = D[j * nx + i]; if (v < lo) lo = v; if (v > hi) hi = v; }
        return Math.abs(lo - lv[q - 1]) < 0.02 && hi - lo >= steepMin;
      };
      for (const L0 of isoContours(F, nx, ny)) {
        const P = L0.pts, m = P.length / 2;
        for (let i = 0; i + 1 < m + (L0.closed ? 1 : 0); i++) {
          const a = i, b2 = (i + 1) % m;
          if (!edge((P[2 * a] + P[2 * b2]) / 2, (P[2 * a + 1] + P[2 * b2 + 1]) / 2)) continue;
          lines.push(g.x0 + P[2 * a] * h - pcx, g.y0 + P[2 * a + 1] * h - pcy, z, g.x0 + P[2 * b2] * h - pcx, g.y0 + P[2 * b2 + 1] * h - pcy, z);
        }
      }
    }
  }
  return {
    pos: Float32Array.from(out), lines: Float32Array.from(lines), warnings,
    block, info: { h, depth: d, maxDepth: dmax, reliefs, filled, cornerR: R, partR: dep.info.partR || 0, tile: dep.info.tile || null, pocket: [pw, pl], center: [pcx, pcy], triangles: out.length / 9 },
  };
}
// Schließen (Maximum, dann Minimum über eine Kreisscheibe): füllt Vertiefungen, in die die Scheibe nicht passt
function round1(v) { return Math.ceil(v * 10) / 10; }
function fmt(v) { return String(Math.round(v * 100) / 100).replace('.', globalThis.FW_DEC || ','); }
