// Räumliche Erklärzeichnungen (isometrisch, 240 × 140) für die Erklärungen zur Werkzeugleiste.
// Kleiner Zeichner: Quader, Zylinder in jeder Achsrichtung, Kegel, Flächen, Linien auf Körpern. Flächen hell (oben),
// mittel (vorne links) und dunkel (vorne rechts) – Farben wie die flachen Erklärzeichnungen (CSS-Variablen).
const W = 240, H = 140;
let uid = 0;
const C = { glass: 'var(--d3-glass, var(--dg-mat))', mat: 'var(--d3-mat, var(--dg-mat))', part: 'var(--d3-part, var(--dg-part))', tool: 'var(--d3-tool, var(--dg-tool))', acc: 'var(--d3-acc, #e0762f)', line: 'var(--dg-line)', txt: 'var(--dg-txt)', path: 'var(--dg-path)', air: 'var(--dg-air)', steel: '#9aa4b2', dark: '#3a3f48' };
// Schattierung je Farbschema (styles.css): --d3-sh/--d3-li = Stärke des Abdunkelns/Aufhellens (dunkles Schema schwächer,
// sonst versinken die Seitenflächen im Hintergrund), --d3-edge = Kantenfarbe, --d3-glass = durchsichtiges Rohteil
const shade = (c, k) => `color-mix(in srgb, ${c} calc(100% - ${100 - k}% * var(--d3-sh, 1)), var(--d3-lo, #2f3746))`;
const lite = (c, k) => `color-mix(in srgb, ${c} calc(100% - ${100 - k}% * var(--d3-li, 1)), var(--d3-hi, #fffaf0))`;
const EDGE = 'var(--d3-edge, rgba(0,0,0,.35))';
const svg = (defs, body) => `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="system-ui,sans-serif">${defs ? `<defs>${defs}</defs>` : ''}${body}</svg>`;
const text = (x, y, t, anchor = 'middle', size = 11, fill = C.txt, weight = 700) => `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${size}" font-weight="${weight}" style="fill:${fill}">${t}</text>`;
const cap = (t) => `<rect x="0" y="${H - 21}" width="${W}" height="21" style="fill:${C.air}" opacity=".88"/>` + text(W / 2, H - 6, t, 'middle', 10.5, C.txt, 500);

// 2D-Hülle (monotone Kette)
function hull(P) {
  const p = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

// Szene: Ursprung so, dass ein Körper W×D×H (mm) bei Maßstab s mittig um (cx, cy) liegt
function scene(Wm, Dm, Hm, s, cx = 120, cy = 64) {
  s *= 0.9; cy -= 6;   // Platz für die Bildunterschrift
  const c = 0.866 * s, h = 0.5 * s;
  const ox = cx - (Wm * c - Dm * c) / 2, oy = cy - ((Wm + Dm) * h - Hm * s) / 2;
  const P = (x, y, z) => [ox + (x - y) * c, oy + (x + y) * h - z * s];
  const fmt = (q) => q[0].toFixed(1) + ',' + q[1].toFixed(1);
  let defs = '', out = '';
  const S = {
    P,
    add(x) { out += x; return S; },
    poly2(pts, fill, ex = '') { out += `<polygon points="${pts.map(fmt).join(' ')}" style="fill:${fill}" ${ex}/>`; return S; },
    poly(a, fill, ex = '') { return S.poly2(a.map(p => P(...p)), fill, ex); },
    line(a, col = C.path, w = 1.6, ex = '') { out += `<polyline points="${a.map(p => fmt(P(...p))).join(' ')}" style="fill:none;stroke:${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${ex}/>`; return S; },
    // Quader: oben, vorne links (y = y1), vorne rechts (x = x1)
    box(x0, y0, z0, x1, y1, z1, col, ex = '') {
      const e = `stroke="${EDGE}" stroke-width=".6" stroke-linejoin="round" ${ex}`;
      S.poly([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], shade(col, 84), e);
      S.poly([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], shade(col, 68), e);
      S.poly([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], lite(col, 90), e);
      return S.line([[x0, y1, z1], [x1, y1, z1], [x1, y0, z1]], 'var(--d3-rim, rgba(255,255,255,.5))', 0.8, ex.includes('opacity') ? 'opacity=".5"' : '');
    },
    // durchsichtiges Rohteil: leichte Füllung ohne Abdunkeln, gestrichelte Kanten
    glass(x0, y0, z0, x1, y1, z1) {
      const e = `stroke="var(--d3-glass-edge, rgba(0,0,0,.35))" stroke-width=".8" stroke-dasharray="3 2"`;
      S.poly([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], C.glass, `fill-opacity=".26" ${e}`);
      S.poly([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], C.glass, `fill-opacity=".34" ${e}`);
      return S.poly([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], C.glass, `fill-opacity=".18" ${e}`);
    },
    // Tasche (offen nach oben) in einer Oberseite z1: Boden und die zwei hinteren Wände, auf die Öffnung beschnitten
    pocket(x0, y0, x1, y1, zt, zf, col) {
      const id = 'pk' + (++uid);
      S.pk = { id, zt, zf };
      defs += `<clipPath id="${id}"><polygon points="${[[x0, y0, zt], [x1, y0, zt], [x1, y1, zt], [x0, y1, zt]].map(p => fmt(P(...p))).join(' ')}"/></clipPath>`;
      out += `<g clip-path="url(#${id})">`;
      S.poly([[x0, y0, zf], [x1, y0, zf], [x1, y1, zf], [x0, y1, zf]], shade(col, 88));
      S.poly([[x0, y0, zf], [x1, y0, zf], [x1, y0, zt], [x0, y0, zt]], shade(col, 72));
      S.poly([[x0, y0, zf], [x0, y1, zf], [x0, y1, zt], [x0, y0, zt]], shade(col, 60));
      // Kanten unten an den hinteren Wänden
      S.line([[x0, y1, zf], [x0, y0, zf], [x1, y0, zf]], EDGE, 0.6);
      out += '</g>';
      // Rand der Öffnung: hinten dunkle Kante, vorne helle Oberkante der (verdeckten) vorderen Wände
      S.line([[x0, y1, zt], [x0, y0, zt], [x1, y0, zt]], EDGE, 0.7);
      return S.line([[x0, y1, zt], [x1, y1, zt], [x1, y0, zt]], 'var(--d3-rim, rgba(255,255,255,.5))', 0.9);
    },
    // was in der Tasche liegt (Bahn am Boden, unterer Teil des Fräsers), ist nur durch die Öffnung zu sehen – die
    // vordere Oberkante verdeckt einen Streifen des Bodens
    inPocket(fn) { out += `<g clip-path="url(#${S.pk.id})">`; fn(); out += '</g>'; return S; },
    // Fräser, der in der Tasche steht: unten durch die Öffnung beschnitten, oben frei
    toolInPocket(x, y, z, r, len, flutes = false) {
      const { zt } = S.pk, below = Math.max(0, zt - z);
      S.inPocket(() => { S.cyl(x, y, z, r, below, C.tool); if (flutes) S.flutes(x, y, z, r, below); });
      S.cyl(x, y, z + below, r, len - below, C.tool);
      if (flutes) S.flutes(x, y, z + below, r, Math.min(len - below, flutes - below));
      return S;
    },
    // Schneiden als schräge Streifen auf der Vorderseite eines senkrechten Fräsers (Höhe len ab z)
    flutes(x, y, z, r, len) {
      for (let q = 0; q < len; q += 5) for (const a of [0.15, 0.95]) {
        const a0 = Math.PI * (0.25 + a * 0.5), p0 = [x + r * Math.cos(a0 - 0.6), y + r * Math.sin(a0 - 0.6), z + q], p1 = [x + r * Math.cos(a0 + 0.6), y + r * Math.sin(a0 + 0.6), z + q + 3.5];
        if (z + q + 3.5 <= z + len) S.line([p0, p1], 'rgba(0,0,0,.35)', 0.9);
      }
      return S;
    },
    ring(cx, cy, cz, r, ax = 'z', n = 40, a0 = 0, a1 = 2 * Math.PI) {
      const pts = [];
      for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n, u = r * Math.cos(a), v = r * Math.sin(a); pts.push(ax === 'z' ? [cx + u, cy + v, cz] : ax === 'x' ? [cx, cy + u, cz + v] : [cx + u, cy, cz + v]); }
      return pts;
    },
    grad(col, dir = 'h') {
      const id = 'g' + (++uid);
      defs += `<linearGradient id="${id}" x1="0" y1="0" x2="${dir === 'h' ? 1 : 0}" y2="${dir === 'h' ? 0 : 1}"><stop offset="0" style="stop-color:${shade(col, 72)}"/><stop offset=".38" style="stop-color:${lite(col, 82)}"/><stop offset="1" style="stop-color:${shade(col, 58)}"/></linearGradient>`;
      return `url(#${id})`;
    },
    // Zylinder ab (cx, cy, cz) entlang der Achse ax, Länge len; sichtbarer Deckel am Ende in Blickrichtung
    cyl(cx, cy, cz, r, len, col, ax = 'z', ex = '') {
      const e = [cx + (ax === 'x' ? len : 0), cy + (ax === 'y' ? len : 0), cz + (ax === 'z' ? len : 0)];
      const a = S.ring(cx, cy, cz, r, ax), b = S.ring(...e, r, ax);
      S.poly2(hull([...a, ...b].map(p => P(...p))), S.grad(col, ax === 'z' ? 'h' : 'v'), ex);
      return S.poly(b, lite(col, 86), `stroke="${EDGE}" stroke-width=".5" ${ex}`);
    },
    // Kegel/Spitze: Grundkreis bei z0 (Radius r), Spitze bei zt (senkrecht)
    cone(cx, cy, z0, r, zt, col) { return S.poly2(hull([...S.ring(cx, cy, z0, r), [cx, cy, zt]].map(p => P(...p))), S.grad(col)); },
    // Fräser senkrecht: Spitze (unten) bei z, Länge len; kind flat | ball | v | drill
    tool(x, y, z, r, len, kind = 'flat', col = C.tool) {
      if (kind === 'ball') { const q = P(x, y, z + r); out += `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="${(r * 1.22 * Math.hypot(P(1, 0, 0)[0] - P(0, 0, 0)[0], 0) / 0.866).toFixed(1)}" style="fill:${S.grad(col)}"/>`; return S.cyl(x, y, z + r, r, len - r, col); }
      if (kind === 'v') { S.cone(x, y, z + r * 1.4, r, z, col); return S.cyl(x, y, z + r * 1.4, r, len - r * 1.4, col); }
      if (kind === 'drill') { S.cone(x, y, z + r * 0.7, r, z, col); return S.cyl(x, y, z + r * 0.7, r, len - r * 0.7, col); }
      return S.cyl(x, y, z, r, len, col);
    },
    end(caption) { return svg(defs, out + (caption ? cap(caption) : '')); },
  };
  return S;
}
// Punkte eines x-Achsen-Zylinders, die zum Betrachter zeigen (vorne): Normale (0, cos a, sin a) · (1, 1, 1) > 0
const frontX = (a) => Math.cos(a) + Math.sin(a) > -0.05;

export const D3 = {
  tbFlow: () => {
    const S = scene(110, 70, 34, 0.95, 120, 66);
    S.box(14, 12, 0, 92, 58, 22, C.part).pocket(34, 24, 72, 46, 22, 10, C.part);
    S.glass(0, 0, 0, 110, 70, 34);
    S.line([[38, 28, 10.5], [68, 28, 10.5], [68, 42, 10.5], [38, 42, 10.5], [38, 32, 10.5], [64, 32, 10.5]], C.path, 1.4);
    S.tool(64, 32, 10, 4, 46, 'flat');
    return S.end('Projekt: Modell, Rohteil, Bearbeitungen, G-Code');
  },
  tbImport: () => {
    const S = scene(100, 64, 52, 0.95, 116, 70);
    S.box(0, 0, 0, 100, 64, 16, C.part).box(0, 0, 16, 26, 64, 52, C.part);
    for (const x of [50, 80]) S.poly(S.ring(x, 32, 16, 8), shade(C.part, 45));
    return S.add(text(176, 20, 'STEP · STL · OBJ', 'middle', 10.5)).end('3D-Modell laden, drehen, auf den Tisch legen');
  },
  tbStock: () => {
    const S = scene(110, 74, 64, 0.85, 110, 70);
    S.box(16, 14, 0, 90, 60, 30, C.part);
    S.glass(0, 0, 0, 110, 74, 40);
    const o = [0, 0, 40];
    S.line([o, [28, 0, 40]], '#e5484d', 2).line([o, [0, 28, 40]], '#36b37e', 2).line([o, [0, 0, 64]], '#3d8bf2', 2);
    const q = S.P(...o); S.add(`<circle cx="${q[0]}" cy="${q[1]}" r="3" style="fill:${C.acc}"/>`);
    return S.add(text(q[0] + 26, q[1] - 14, 'Nullpunkt', 'start', 10)).end('Rohteil um das Modell, Nullpunkt wählen');
  },
  tbTools: () => {
    const S = scene(120, 120, 70, 1.05, 120, 60);
    const kinds = [['flat', 'Schaft'], ['ball', 'Kugel'], ['v', 'Fase/V'], ['drill', 'Bohrer']];
    kinds.forEach(([k, n], i) => { const x = 20 + i * 30, y = 100 - i * 30; S.tool(x, y, 0, k === 'drill' ? 5 : 8, 52, k); const q = S.P(x, y, 0); S.add(text(q[0], q[1] + 16, n, 'middle', 10, C.txt, 600)); });
    return S.end('Fräser-Bibliothek: Maße und Schnittwerte');
  },
  tbAdaptive: () => {
    // Anders als die 3D-Tasche: nach vorne offene, tiefe Nut – der Fräser greift auf ganzer Schneidenlänge ein (wenig
    // seitlich), die Bahn läuft in runden Umläufen mit Halbkreisen statt eckiger Ringe, nie Vollnut
    const S = scene(120, 80, 40, 0.92, 120, 62), zt = 38, zf = 8, z = zf + 0.3, w = 14;
    S.box(0, 0, 0, 120, 80, zf, C.mat);                          // Boden
    S.box(0, 0, zf, 120, w, zt, C.mat);                          // hintere Wand
    S.box(0, w, zf, w, 80, zt, C.mat);                           // linke Wand
    const stadium = (r) => { const p = []; for (let i = 0; i <= 14; i++) { const a = -Math.PI / 2 + Math.PI * i / 14; p.push([78 + r * Math.cos(a), 46 + r * Math.sin(a), z]); } for (let i = 0; i <= 14; i++) { const a = Math.PI / 2 + Math.PI * i / 14; p.push([46 + r * Math.cos(a), 46 + r * Math.sin(a), z]); } p.push(p[0]); return p; };
    for (const r of [7, 15, 23]) S.line(stadium(r), C.path, 1.3);
    S.box(108, w, zf, 120, 80, zt, C.mat);                       // rechte Wand
    // Fräser vorne am äußeren Umlauf, in der offenen Nut (davor steht nichts), Schneiden über die volle Tiefe
    const tx = 62, ty = 46 + 23;
    S.cyl(tx, ty, zf, 6, 56, C.tool).flutes(tx, ty, zf, 6, zt - zf);
    return S.end('Volle Tiefe, runde Bahnen, nie Vollnut');
  },
  tbPocket: () => {
    const S = scene(120, 80, 30, 0.95, 120, 64);
    S.box(0, 0, 0, 120, 80, 30, C.mat).pocket(14, 12, 106, 68, 30, 12, C.mat);
    S.inPocket(() => { for (let i = 0; i < 3; i++) { const d = 8 + i * 9; S.line([[14 + d, 12 + d, 12.3], [106 - d, 12 + d, 12.3], [106 - d, 68 - d, 12.3], [14 + d, 68 - d, 12.3], [14 + d, 12 + d, 12.3]], C.path, 1.3); } });
    S.toolInPocket(30, 20, 12, 6, 34);
    return S.end('Bahnen parallel zur Kontur, Ebene für Ebene');
  },
  tbRest: () => {
    const S = scene(120, 80, 30, 0.95, 120, 60), zt = 30, zf = 8, r = 12;
    S.box(0, 0, 0, 120, 80, 30, C.mat).pocket(14, 12, 106, 68, zt, zf, C.mat);
    // stehen gebliebene Ecken (großer Fräser passte nicht hinein): Kehle mit Radius r in den drei hinteren Ecken
    for (const [cx, cy, a0, a1, kx, ky] of [[14 + r, 12 + r, Math.PI, 1.5 * Math.PI, 14, 12], [106 - r, 12 + r, 1.5 * Math.PI, 2 * Math.PI, 106, 12], [14 + r, 68 - r, 0.5 * Math.PI, Math.PI, 14, 68]]) {
      const arc = S.ring(cx, cy, 0, r, 'z', 10, a0, a1);
      S.poly([...arc.map(p => [p[0], p[1], zf]), ...arc.slice().reverse().map(p => [p[0], p[1], zt])], shade(C.acc, 78));
      S.poly([[kx, ky, zt], ...arc.map(p => [p[0], p[1], zt])], C.acc);
    }
    S.tool(100, 18, zf, 3, 48);
    return S.end('Kleiner Fräser holt, was der große stehen ließ');
  },
  tbFace: () => {
    // Planen: rechts sind die Bahnen schon abgetragen (hell, glatt), links steht die Schicht noch (rau). Der Fräser fährt
    // nach vorne und steckt zur Hälfte in der Schicht: in ihrer Kante sieht man seine runde Spur, vor ihm geht es weiter
    const S = scene(120, 80, 38, 0.95, 120, 66), zt = 28, zr = 36, r = 12, cx = 66, cy = 40, xd = 72;   // xd: rechts davon geplant
    S.box(0, 0, 0, 120, 80, zt, lite(C.mat, 72));
    for (const x of [84, 102]) S.line([[x, 4, zt + 0.2], [x, 76, zt + 0.2]], C.path, 1.2);
    S.line([[cx, 4, zt + 0.2], [cx, cy, zt + 0.2]], C.path, 1.2);
    S.cyl(cx, cy, zt, r, zr - zt, C.tool);   // unterer Teil – in der Schicht
    const e = `stroke="${EDGE}" stroke-width=".7" stroke-linejoin="round"`, col = shade(C.mat, 94);   // noch rau
    const a1 = Math.acos((xd - cx) / r), arc = [];   // Spur: vom linken Rand (180°) über vorne bis zur Grenze xd
    for (let k = 0; k <= 16; k++) { const a = Math.PI + (a1 - Math.PI) * k / 16; arc.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
    const xl = cx - r, ya = cy + r * Math.sin(a1);
    S.poly([[0, 80, zt], [xd, 80, zt], [xd, 80, zr], [0, 80, zr]], shade(col, 84), e);              // vorne
    S.poly([[xd, ya, zt], [xd, 80, zt], [xd, 80, zr], [xd, ya, zr]], shade(col, 68), e);            // Kante vor dem Fräser
    S.poly([[xl, 0, zt], [xl, cy, zt], [xl, cy, zr], [xl, 0, zr]], shade(col, 68), e);              // Kante hinter dem Fräser
    S.poly([[0, 0], [xl, 0], ...arc, [xd, 80], [0, 80]].map(([x, y]) => [x, y, zr]), col, e);        // Oberseite mit Spur
    S.line([[cx, cy + r, zr + 0.2], [cx, 76, zr + 0.2]], C.path, 1.2, 'stroke-dasharray="4 3" opacity=".8"');   // geht gleich weiter
    S.cyl(cx, cy, zr, r, 26, C.tool);
    return S.end('Oberseite eben fräsen, wenig Abtragtiefe');
  },
  tbContour: () => {
    const S = scene(124, 84, 44, 0.92, 120, 66);
    S.box(0, 0, 0, 124, 84, 8, C.mat);
    // hintere Bahn zuerst (das Teil deckt sie ab), danach dort gestrichelt über dem Teil: man sieht, was dahinter liegt
    const back = [[106, 10, 9], [18, 10, 9], [18, 74, 9]], front = [[18, 74, 9], [106, 74, 9], [106, 10, 9]];
    S.line(back, C.path, 1.6);
    S.box(26, 18, 8, 98, 66, 42, C.part);
    const id = 'hc' + (++uid), sil = hull([[26, 18, 8], [98, 18, 8], [98, 66, 8], [26, 66, 8], [26, 18, 42], [98, 18, 42], [98, 66, 42], [26, 66, 42]].map(p => S.P(...p)));
    S.add(`<clipPath id="${id}"><polygon points="${sil.map(q => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ')}"/></clipPath><g clip-path="url(#${id})">`);
    S.line(back, C.path, 1.3, 'stroke-dasharray="4 3" opacity=".9"');
    S.add('</g>');
    S.line(front, C.path, 1.6);
    S.tool(106, 44, 9, 6, 50);
    return S.end('Fräser fährt außen um das Teil (oder innen)');
  },
  tbChamfer: () => {
    const S = scene(110, 70, 36, 1, 116, 66), z = 34, k = 9;
    S.poly([[0, 70, 0], [110, 70, 0], [110, 70, z - k], [110 - k, 70, z], [0, 70, z]], shade(C.part, 84));
    S.poly([[110, 0, 0], [110, 70, 0], [110, 70, z - k], [110, 0, z - k]], shade(C.part, 68));
    S.poly([[110 - k, 0, z], [110 - k, 70, z], [110, 70, z - k], [110, 0, z - k]], C.acc);
    S.poly([[0, 0, z], [110 - k, 0, z], [110 - k, 70, z], [0, 70, z]], lite(C.part, 90));
    S.tool(110 - k / 2, 30, z - k / 2 - 2, 9, 44, 'v');
    return S.end('V-Fräser bricht die Kante (Winkel und Tiefe)');
  },
  tbParallel: () => {
    const S = scene(110, 74, 40, 0.95, 118, 66), f = (x, y) => 12 + 20 * Math.exp(-((x - 52) ** 2 + (y - 34) ** 2) / 900);
    const n = 22, dx = 110 / n, dy = 74 / n;
    S.poly([[0, 74, 0], [110, 74, 0], ...Array.from({ length: n + 1 }, (_, i) => [110 - i * dx, 74, f(110 - i * dx, 74)])], shade(C.part, 84));
    S.poly([[110, 0, 0], [110, 74, 0], ...Array.from({ length: n + 1 }, (_, i) => [110, 74 - i * dy, f(110, 74 - i * dy)])], shade(C.part, 68));
    const q = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const x0 = i * dx, y0 = j * dy, x1 = x0 + dx, y1 = y0 + dy, z = [f(x0, y0), f(x1, y0), f(x1, y1), f(x0, y1)];
      const nx = (z[0] - z[1]) / dx, ny = (z[0] - z[3]) / dy, li = Math.max(0.55, Math.min(1, 0.82 + 0.25 * (nx + ny) / Math.sqrt(1 + nx * nx + ny * ny)));
      q.push([x0 + y0, [[x0, y0, z[0]], [x1, y0, z[1]], [x1, y1, z[2]], [x0, y1, z[3]]], li]);
    }
    q.sort((a, b) => a[0] - b[0]);
    for (const [, pts, li] of q) S.poly(pts, li >= 0.82 ? lite(C.part, Math.round(100 - (li - 0.82) * 120)) : shade(C.part, Math.round(li * 100 + 18)), `stroke="${lite(C.part, 92)}" stroke-width=".2"`);
    for (let y = 8; y < 74; y += 11) S.line(Array.from({ length: 31 }, (_, i) => [i * 110 / 30, y, f(i * 110 / 30, y) + 0.6]), C.path, 1.1);
    S.tool(52, 30, f(52, 30) + 0.6, 5, 40, 'ball');
    return S.end('Kugelfräser folgt der Fläche, Bahn neben Bahn');
  },
  tbWaterline: () => {
    const S = scene(110, 80, 52, 0.95, 120, 64), b = [18, 12, 92, 68], t = [40, 30, 70, 50], zt = 48;
    const at = (z, o = 0) => { const k = z / zt; return [b[0] + (t[0] - b[0]) * k - o, b[1] + (t[1] - b[1]) * k - o, b[2] + (t[2] - b[2]) * k + o, b[3] + (t[3] - b[3]) * k + o]; };
    S.box(0, 0, 0, 110, 80, 4, C.mat);
    S.poly([[b[0], b[3], 4], [b[2], b[3], 4], [t[2], t[3], zt], [t[0], t[3], zt]], shade(C.part, 84));
    S.poly([[b[2], b[1], 4], [b[2], b[3], 4], [t[2], t[3], zt], [t[2], t[1], zt]], shade(C.part, 68));
    S.poly([[t[0], t[1], zt], [t[2], t[1], zt], [t[2], t[3], zt], [t[0], t[3], zt]], lite(C.part, 90));
    for (const z of [12, 22, 32, 42]) { const r = at(z, 2.5); S.line([[r[0], r[3], z], [r[2], r[3], z], [r[2], r[1], z]], C.path, 1.6); }
    const r = at(22, 2.5); S.tool(r[2] + 5, 40, 22, 5, 44);
    return S.end('Ebene für Ebene rund um steile Wände');
  },
  tbPencil: () => {
    const S = scene(110, 80, 60, 0.9, 118, 66), L = 110, prof = [];
    for (let i = 0; i <= 10; i++) { const a = Math.PI / 2 * i / 10; prof.push([30 - 12 * Math.cos(a), 22 - 12 * Math.sin(a)]); }   // Kehle: Wand (y 18) → Boden (z 10)
    S.poly([[0, 80, 0], [L, 80, 0], [L, 80, 10], [0, 80, 10]], shade(C.part, 84));
    S.poly([[L, 0, 0], [L, 80, 0], [L, 80, 10], ...prof.slice().reverse().map(([y, z]) => [L, y, z]), [L, 18, 58], [L, 0, 58]], shade(C.part, 68));
    S.poly([[0, 0, 58], [L, 0, 58], [L, 18, 58], [0, 18, 58]], lite(C.part, 90));
    S.poly([[0, 18, 22], [L, 18, 22], [L, 18, 58], [0, 18, 58]], shade(C.part, 84));
    for (let i = 0; i < 10; i++) { const [y0, z0] = prof[i], [y1, z1] = prof[i + 1]; S.poly([[0, y0, z0], [L, y0, z0], [L, y1, z1], [0, y1, z1]], lite(C.part, 96 - i * 2)); }
    S.poly([[0, 30, 10], [L, 30, 10], [L, 80, 10], [0, 80, 10]], lite(C.part, 90));
    S.line([[0, 26.5, 13.5], [L, 26.5, 13.5]], C.path, 1.8);
    S.tool(60, 26, 10, 7, 46, 'ball');
    return S.end('Eine Bahn genau in jeder Kehle');
  },
  tbEngrave: () => {
    const S = scene(120, 74, 12, 1, 118, 74);
    S.box(0, 0, 0, 120, 74, 12, C.mat);
    // „OP“ (oben = hinten, y klein)
    const O = []; for (let i = 0; i <= 28; i++) { const a = 2 * Math.PI * i / 28; O.push([30 + 10 * Math.cos(a), 38 + 16 * Math.sin(a)]); }
    const P = [[62, 54], [62, 22], [74, 22]]; for (let i = 1; i <= 10; i++) { const a = -Math.PI / 2 + Math.PI * i / 10; P.push([74 + 8 * Math.cos(a), 30 + 8 * Math.sin(a)]); }
    P.push([62, 38]);
    const letters = [O, P];
    for (const l of letters) { S.line(l.map(([x, y]) => [x, y, 12]), shade(C.mat, 45), 2.6); S.line(l.map(([x, y]) => [x + 0.8, y + 0.8, 12]), lite(C.mat, 70), 0.8); }
    S.tool(62, 22, 12, 5, 50, 'v');
    return S.add(text(196, 22, 'Text · DXF · SVG', 'middle', 10.5)).end('V-Fräser schneidet Linien in die Oberfläche');
  },
  tbLaser: () => {
    const S = scene(120, 74, 70, 0.9, 118, 64);
    S.box(0, 0, 0, 120, 74, 8, C.mat);
    const ring = S.ring(60, 37, 8.1, 22, 'z', 36, 0, Math.PI * 1.4);
    S.line(ring, shade(C.mat, 35), 2.2);
    S.box(48, 26, 44, 72, 50, 70, C.steel);
    S.line([[60, 37, 44], [ring[ring.length - 1][0], ring[ring.length - 1][1], 8.2]], C.acc, 2.4);
    return S.end('Lasermodul brennt die Zeichnung ins Material');
  },
  tbDrill: () => {
    const S = scene(120, 74, 34, 0.95, 120, 70);
    S.box(0, 0, 0, 120, 74, 30, C.mat);
    for (const x of [24, 52]) S.poly(S.ring(x, 37, 30, 7), shade(C.mat, 35));
    S.poly(S.ring(84, 37, 30, 7), shade(C.mat, 55)).tool(84, 37, 36, 6, 52, 'drill');
    return S.end('Bohrer: einfach, Tieflochbohren, Spanbruch');
  },
  tbThread: () => {
    // Schnitt: das vordere Viertel des Blocks ist weggenommen – an den Schnittflächen sieht man das Gewindeprofil
    // (Zähne) in der Bohrungswand, innen den Gewindefräser mit seinen Zahnscheiben und seine Spiralbahn
    const BW = 96, BD = 64, S = scene(BW, BD, 44, 1.2, 116, 70), cx = 48, cy = 32, zt = 34, rh = 15, pitch = 6.5, amp = 3;
    const rz = (z) => { const u = ((z % pitch) + pitch) % pitch / pitch; return rh + amp * (1 - Math.abs(2 * u - 1)); };   // Zickzack
    const prof = []; for (let z = 0; z <= zt + 1e-9; z += pitch / 4) prof.push(z);
    const m = shade(C.mat, 84), r = shade(C.mat, 68), top = lite(C.mat, 90), e = `stroke="${EDGE}" stroke-width=".6" stroke-linejoin="round"`;
    // Außenflächen (ohne das weggenommene Viertel x > cx, y > cy)
    S.poly([[0, BD, 0], [cx, BD, 0], [cx, BD, zt], [0, BD, zt]], m, e);
    S.poly([[BW, 0, 0], [BW, cy, 0], [BW, cy, zt], [BW, 0, zt]], r, e);
    S.poly([[0, 0, zt], [BW, 0, zt], [BW, cy, zt], [cx, cy, zt], [cx, BD, zt], [0, BD, zt]], top, e);
    // Bohrung innen (dunkel), hintere Wand mit Gewindegängen
    const ring = (z, a0, a1, rad = rh) => S.ring(cx, cy, z, rad, 'z', 30, a0, a1);
    S.poly([...ring(zt, Math.PI / 2, 2 * Math.PI), [cx, cy, zt]], shade(C.mat, 38));
    for (let k = 0; k < 5; k++) { const z0 = 3 + k * pitch; S.line(S.ring(cx, cy, 0, rh, 'z', 26, Math.PI * 0.55, Math.PI * 1.95).map((q, i, a) => [q[0], q[1], z0 + pitch * i / (a.length - 1) * 0.7]), lite(C.mat, 60), 1.2); }
    // Spiralbahn der Werkzeugmitte (3 Umläufe)
    const ro = rh - 6.5, hel = []; for (let i = 0; i <= 120; i++) { const a = i / 120 * 6 * Math.PI; hel.push([cx + ro * Math.cos(a), cy + ro * Math.sin(a), 7 + 3 * pitch * i / 120]); }
    S.line(hel, C.path, 1.3);
    // Gewindefräser: Schaft und drei Zahnscheiben, an der Wand im Eingriff
    const tx = cx + ro * Math.cos(Math.PI * 1.25), ty = cy + ro * Math.sin(Math.PI * 1.25);
    S.cyl(tx, ty, 9, 2.6, 62, C.tool);
    for (let k = 0; k < 3; k++) S.cyl(tx, ty, 10 + k * pitch, 6.5, 2, C.tool);
    // Schnittflächen mit Zahnprofil: Ebene x = cx (zeigt nach rechts) und y = cy (zeigt nach vorne)
    S.poly([...prof.map(z => [cx, cy + rz(z), z]), [cx, BD, zt], [cx, BD, 0]], r, e);
    S.poly([...prof.map(z => [cx + rz(z), cy, z]), [BW, cy, zt], [BW, cy, 0]], m, e);
    return S.add(text(196, 22, 'M · Steigung', 'middle', 10.5)).end('Gewindefräser fährt eine Spirale (Schnitt)');
  },
  // 4-Achs: liegendes Rundmaterial (Achse X), Futter links
  tbRotAdapt: () => {
    const S = scene(130, 40, 40, 0.92, 124, 64);
    S.cyl(-22, 20, 20, 26, 20, C.steel, 'x').cyl(-2, 20, 20, 13, 70, C.part, 'x').cyl(68, 20, 20, 19, 60, C.mat, 'x');
    S.line(S.ring(40, 20, 20, 16, 'x', 30, -Math.PI * 0.3, Math.PI * 0.8).filter((p, i, a) => frontX(-Math.PI * 0.3 + i / (a.length - 1) * Math.PI * 1.1)), C.path, 1.6);
    S.tool(68, 20, 20 + 13, 6, 46);
    return S.end('Schicht für Schicht abwickeln, adaptiv räumen');
  },
  tbRot3p1: () => {
    const S = scene(130, 40, 40, 0.92, 124, 66);
    S.cyl(-22, 20, 20, 26, 20, C.steel, 'x').cyl(-2, 20, 20, 19, 110, C.mat, 'x');
    S.poly([[18, 8, 34], [90, 8, 34], [90, 32, 34], [18, 32, 34]], lite(C.part, 85), `stroke="${shade(C.part, 60)}" stroke-width=".5"`);
    S.tool(60, 20, 34, 7, 42);
    S.line(S.ring(116, 20, 20, 26, 'x', 20, -0.2, 1.4), C.acc, 2);
    return S.end('Je Seite still stehen, von oben ausräumen');
  },
  tbRotWrap: () => {
    const S = scene(130, 40, 40, 0.92, 124, 66);
    S.cyl(-22, 20, 20, 26, 20, C.steel, 'x').cyl(-2, 20, 20, 16, 110, C.part, 'x');
    const pts = []; for (let t = 0; t <= 14 * Math.PI; t += 0.12) { const a = t, x = 6 + t * 2.2; if (frontX(a % (2 * Math.PI))) pts.push([x, 20 + 16.8 * Math.cos(a), 20 + 16.8 * Math.sin(a)]); else if (pts.length && pts[pts.length - 1] !== null) pts.push(null); }
    let seg = []; for (const p of pts) { if (p) seg.push(p); else { if (seg.length > 1) S.line(seg, C.path, 1.3); seg = []; } } if (seg.length > 1) S.line(seg, C.path, 1.3);
    S.tool(70, 20, 36.5, 5, 42, 'ball');
    return S.end('Spirale: Teil dreht sich, Fräser wandert entlang X');
  },
  tbRotFlank: () => {
    const S = scene(110, 60, 60, 0.82, 120, 60), hy = 30, hz = 30;
    S.cyl(-20, hy, hz, 24, 18, C.steel, 'x');
    const blades = [0, 1, 2, 3].map(i => i * Math.PI / 2 + 0.5).map(a0 => {
      const P3 = (x, r, a) => [x, hy + r * Math.cos(a), hz + r * Math.sin(a)], tw = 0.45;
      return { d: Math.cos(a0 + tw / 2) + Math.sin(a0 + tw / 2), pts: [P3(18, 10, a0), P3(78, 10, a0 + tw), P3(78, 28, a0 + tw), P3(18, 28, a0)] };
    }).sort((a, b) => a.d - b.d);
    for (const b of blades.slice(0, 2)) S.poly(b.pts, shade(C.part, 70), `stroke="${shade(C.part, 50)}" stroke-width=".5"`);
    S.cyl(-2, hy, hz, 10, 96, C.part, 'x');
    for (const b of blades.slice(2)) S.poly(b.pts, lite(C.part, 88), `stroke="${shade(C.part, 55)}" stroke-width=".5"`);
    S.tool(48, hy - 2, hz + 30, 4, 36, 'ball');
    return S.end('Kugelfräser schlichtet die Schaufeln ringsum');
  },
  tbRotThread: () => {
    const S = scene(130, 40, 40, 0.92, 124, 66);
    S.cyl(-22, 20, 20, 26, 20, C.steel, 'x').cyl(-2, 20, 20, 16, 110, C.part, 'x');
    const pts = []; for (let t = 0; t <= 30 * Math.PI; t += 0.12) { const a = t, x = 30 + t * 0.8; if (frontX(a % (2 * Math.PI))) pts.push([x, 20 + 16.6 * Math.cos(a), 20 + 16.6 * Math.sin(a)]); else if (pts.length && pts[pts.length - 1] !== null) pts.push(null); }
    let seg = []; for (const p of pts) { if (p) seg.push(p); else { if (seg.length > 1) S.line(seg, C.path, 1.1); seg = []; } } if (seg.length > 1) S.line(seg, C.path, 1.1);
    S.tool(88, 20, 36.5, 5, 42, 'v');
    return S.end('Gewinde: Teil dreht sich, Fräser läuft die Steigung mit');
  },
  tbRotDrill: () => {
    const S = scene(130, 40, 40, 0.92, 124, 66);
    S.cyl(-22, 20, 20, 26, 20, C.steel, 'x').cyl(-2, 20, 20, 16, 110, C.part, 'x');
    for (const x of [40, 80]) { const q = S.P(x, 20, 36); S.add(`<ellipse cx="${q[0]}" cy="${q[1]}" rx="4.5" ry="2.6" style="fill:${shade(C.part, 45)}"/>`); }
    S.tool(60, 20, 37, 4.5, 42, 'drill');
    return S.end('Achse dreht die Bohrung nach oben, dann bohren');
  },
  tbRotPart: () => {
    const S = scene(130, 40, 40, 0.92, 124, 64);
    S.cyl(-22, 20, 20, 26, 20, C.steel, 'x').cyl(-2, 20, 20, 18, 40, C.mat, 'x').cyl(38, 20, 20, 5, 8, C.mat, 'x').cyl(46, 20, 20, 18, 64, C.part, 'x');
    S.box(38, 17, 25, 46, 23, 72, C.tool);
    return S.end('Zuletzt das Teil vom Rohteil abstechen');
  },
  tbSim: () => {
    const S = scene(150, 70, 30, 0.82, 120, 66);
    S.box(0, 0, 0, 60, 70, 30, C.mat);
    S.box(90, 0, 0, 150, 70, 30, C.mat).pocket(102, 12, 138, 58, 30, 12, C.mat).tool(130, 30, 12, 5, 40);
    S.line([[66, 35, 15], [82, 35, 15]], C.acc, 2.2).line([[78, 31, 15], [83, 35, 15], [78, 39, 15]], C.acc, 2.2);
    return S.end('Abtrag Schritt für Schritt ansehen');
  },
  tbVerify: () => {
    const S = scene(120, 70, 50, 0.9, 120, 66);
    S.box(0, 0, 0, 120, 70, 12, C.part).box(70, 0, 12, 120, 70, 50, C.part);
    S.tool(58, 35, 12, 5, 20).box(50, 27, 32, 66, 43, 62, C.steel);
    const q = S.P(66, 35, 46);
    return S.add(`<circle cx="${q[0] + 6}" cy="${q[1] - 4}" r="9" style="fill:#e5484d"/>` + text(q[0] + 6, q[1], '!', 'middle', 13, '#fff')).add(text(192, 20, 'Halter an der Wand?', 'middle', 10))
      .end('Prüft Kollisionen, Eilgang im Material, Rest');
  },
  tbNc: () => {
    const S = scene(90, 70, 24, 0.8, 70, 72);
    S.box(0, 0, 0, 90, 70, 20, C.mat).pocket(14, 12, 76, 58, 20, 8, C.mat).tool(70, 22, 8, 5, 40);
    const lines = ['G0 Z5', 'M3 S18000', 'G1 X10 Y4 F900', 'G2 X14 Y8 I4', 'M5 M30'];
    S.add(`<rect x="136" y="16" width="96" height="94" rx="6" style="fill:${C.air};stroke:${C.line}" stroke-width=".8"/>`);
    lines.forEach((t, i) => S.add(text(144, 34 + i * 17, t, 'start', 10, i === 2 ? C.acc : C.txt, 500)));
    return S.end('Postprozessor schreibt die Datei für die Maschine');
  },
  tbBlank: () => {
    const S = scene(130, 84, 14, 0.95, 120, 70);
    S.box(0, 0, 0, 130, 84, 12, C.mat);
    S.line(S.ring(40, 42, 12.2, 26), C.path, 1.8, 'stroke-dasharray="4 3"');
    S.line([0, 1, 2, 3, 4, 5, 6].map(i => { const a = i * Math.PI / 3; return [96 + 22 * Math.cos(a), 42 + 22 * Math.sin(a), 12.2]; }), C.path, 1.8, 'stroke-dasharray="4 3"');
    S.tool(66, 42, 12, 4, 44);
    return S.end('Ohne 3D-Modell: Rechteck, Vieleck, Zylinder');
  },
  tbMeasure: () => {
    const S = scene(110, 70, 30, 1, 118, 70);
    S.box(0, 0, 0, 110, 70, 30, C.part);
    S.line([[0, 70, 30], [110, 70, 30]], C.acc, 2).line([[0, 70, 30], [0, 70, 40]], C.acc, 1).line([[110, 70, 30], [110, 70, 40]], C.acc, 1);
    for (const x of [0, 110]) { const q = S.P(x, 70, 30); S.add(`<circle cx="${q[0]}" cy="${q[1]}" r="3.5" style="fill:${C.acc}"/>`); }
    const m = S.P(55, 70, 34);
    return S.add(text(m[0] - 6, m[1] - 6, '110 mm', 'middle', 11)).end('Punkte, Kanten, Bohrungen am Modell messen');
  },
};

