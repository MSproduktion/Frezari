// Erklärzeichnungen zu den Einstellungen (Seiten- und Draufsichten, 240 × 140).
// Farben über CSS-Variablen, damit sie im hellen und dunklen Schema passen.
const W = 240, H = 140;
import { D3 } from './diagrams3d.js';
let uid = 0;
const C = {
  mat: 'var(--dg-mat)', part: 'var(--dg-part)', tool: 'var(--dg-tool)', acc: 'var(--accent)', line: 'var(--dg-line)', txt: 'var(--dg-txt)', path: 'var(--dg-path)', air: 'var(--dg-air)',
};
const svg = (body) => `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="system-ui,sans-serif">${body}</svg>`;
const rect = (x, y, w, h, fill, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" style="fill:${fill}" ${extra}/>`;
const text = (x, y, t, anchor = 'middle', size = 12, fill = C.acc, weight = 700) => `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${size}" font-weight="${weight}" style="fill:${fill}">${t}</text>`;
const line = (x1, y1, x2, y2, col = C.line, w = 1.2, dash = '') => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" style="stroke:${col}" stroke-width="${w}" ${dash ? `stroke-dasharray="${dash}"` : ''}/>`;
const arrowHead = (x, y, ang, col = C.acc, s = 6) => {
  const a1 = ang + 2.7, a2 = ang - 2.7;
  return `<path d="M${x} ${y} L${x + s * Math.cos(a1)} ${y + s * Math.sin(a1)} L${x + s * Math.cos(a2)} ${y + s * Math.sin(a2)} z" style="fill:${col}"/>`;
};
const dimH = (x1, x2, y, label, ly = -6) => line(x1, y, x2, y, C.acc, 1.6) + arrowHead(x1, y, Math.PI) + arrowHead(x2, y, 0) + text((x1 + x2) / 2, y + ly, label);
const dimV = (x, y1, y2, label, lx = 8, anchor = 'start') => line(x, y1, x, y2, C.acc, 1.6) + arrowHead(x, y1, -Math.PI / 2) + arrowHead(x, y2, Math.PI / 2) + text(x + lx, (y1 + y2) / 2 + 4, label, anchor);
const flatTool = (x, yb, w, h = 60) => rect(x, yb - h, w, h, C.tool, 'rx="2"') + line(x + w / 2, yb - h - 8, x + w / 2, yb + 6, C.line, 0.8, '6 3');
const ballTool = (cx, yb, r, h = 60) => `<path d="M${cx - r} ${yb - h} V${yb - r} A${r} ${r} 0 0 0 ${cx + r} ${yb - r} V${yb - h} z" style="fill:${C.tool}"/>`;
const circle = (cx, cy, r, fill, extra = '') => `<circle cx="${cx}" cy="${cy}" r="${r}" style="fill:${fill}" ${extra}/>`;
const ring = (cx, cy, r, col = C.tool, w = 2, dash = '') => `<circle cx="${cx}" cy="${cy}" r="${r}" style="fill:none;stroke:${col}" stroke-width="${w}" ${dash ? `stroke-dasharray="${dash}"` : ''}/>`;
const path = (d, col = C.path, w = 2, extra = '') => `<path d="${d}" style="fill:none;stroke:${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
const cap = (t) => text(W / 2, H - 6, t, 'middle', 10.5, C.txt, 500);

const D = {
  // --- Schnittwerte
  rpm: () => svg(rect(20, 20, 200, 100, C.air) + rect(128, 20, 92, 100, C.mat) + circle(110, 70, 30, C.tool)
    + path('M110 30 A40 40 0 1 1 72 58', C.acc, 2.4) + arrowHead(72, 58, Math.PI * 0.62)
    + text(110, 75, 'n', 'middle', 16, C.txt, 700) + text(60, 26, 'U/min', 'middle', 11) + cap('Draufsicht: Umdrehungen der Spindel je Minute')),
  vc: () => svg(rect(20, 20, 200, 100, C.air) + rect(128, 20, 92, 100, C.mat) + circle(100, 70, 30, C.tool)
    + circle(130, 70, 3.5, C.acc) + path('M130 70 V34', C.acc, 2.6) + arrowHead(130, 30, -Math.PI / 2) + text(122, 38, 'Vc', 'end', 14)
    + dimH(70, 130, 112, 'Ø', -5) + cap('Tempo an der Schneide: Vc = π × Ø × n ÷ 1000')),
  feed: () => svg(rect(20, 62, 200, 50, C.mat) + rect(20, 62, 92, 16, C.air) + flatTool(84, 78, 26, 52)
    + path('M30 74 H84', C.path, 2.4) + path('M118 46 H178', C.acc, 2.6) + arrowHead(182, 46, 0) + text(150, 38, 'Vorschub', 'middle', 11)
    + cap('Seitenansicht: Fahrgeschwindigkeit beim Fräsen')),
  rampFeed: () => svg(rect(20, 46, 200, 70, C.mat) + `<ellipse cx="120" cy="50" rx="44" ry="10" style="fill:${C.air}"/>`
    + path('M164 34 C164 42 76 42 76 52 C76 62 164 62 164 72 C164 82 76 82 76 92 C76 100 120 102 120 102', C.acc, 2.4) + flatTool(156, 34, 16, 26)
    + text(30, 38, 'Helix / Rampe', 'start', 11) + cap('Vorschub beim schrägen Eintauchen (Spirale)')),
  linkFeed: () => svg(rect(20, 56, 200, 60, C.mat) + rect(36, 56, 70, 26, C.air) + rect(134, 56, 70, 26, C.air) + rect(106, 56, 28, 26, C.air)
    + path('M52 76 H190', C.acc, 2.4, 'stroke-dasharray="6 4"') + arrowHead(194, 76, 0) + flatTool(40, 82, 18, 46)
    + text(134, 46, 'bleibt unten, schneidet nicht', 'middle', 10.5) + cap('Fahrt durch schon geräumte Bereiche')),
  plunge: () => svg(rect(20, 70, 200, 46, C.mat) + rect(98, 70, 44, 22, C.air) + flatTool(102, 92, 36, 50)
    + path('M168 34 V84', C.acc, 2.6) + arrowHead(168, 88, Math.PI / 2) + text(176, 60, 'senkrecht', 'start', 11)
    + cap('Seitenansicht: gerade nach unten (Z)')),
  coolant: () => svg(rect(20, 82, 200, 34, C.mat) + flatTool(150, 82, 26, 56)
    + `<path d="M104 40 L120 48 L116 54 L100 46 Z" style="fill:${C.line}"/>` + [0, 1, 2].map(i => path(`M120 ${52 + i * 4} L${146 + i * 2} ${70 + i * 5}`, C.acc, 1.6, 'stroke-dasharray="3 3"')).join('')
    + text(26, 34, 'Druckluft / Nebel', 'start', 11) + cap('Kühlt und bläst die Späne weg')),
  // --- Zustellungen
  load: () => { const id = 'c' + (++uid);
    return svg(rect(20, 18, 200, 96, C.air) + rect(122, 18, 98, 96, C.mat)
      + `<clipPath id="${id}"><rect x="122" y="18" width="98" height="96"/></clipPath>`
      + circle(104, 66, 36, C.tool) + `<circle cx="104" cy="66" r="36" clip-path="url(#${id})" style="fill:${C.acc}" opacity=".85"/>`
      + line(140, 26, 140, 108, C.acc, 1, '3 2') + dimH(122, 140, 24, 'ae', -7)
      + path('M60 104 V40', C.path, 2.4) + arrowHead(60, 36, -Math.PI / 2, C.path) + text(52, 80, 'Vorschub', 'end', 9.5, C.path, 600)
      + text(178, 70, 'Material', 'middle', 10, C.txt, 600) + cap('Draufsicht: Querzustellung ae (radial)')); },
  // Bereich: 3D-Modell-Umriss (Draufsicht) + Abstand
  silhouette: () => svg(rect(14, 14, 212, 104, C.mat, 'rx="3"')
    + `<rect x="56" y="34" width="128" height="64" rx="18" style="fill:${C.acc};fill-opacity:.22;stroke:${C.acc}" stroke-width="1.8" stroke-dasharray="6 4"/>`
    + rect(78, 52, 84, 28, C.part, 'rx="4"') + text(120, 70, '3D-Modell', 'middle', 10.5, C.txt, 700)
    + dimH(162, 184, 46, 'Abstand', -5) + text(22, 30, 'Rohteil', 'start', 9.5, C.txt, 600) + text(218, 112, 'bleibt', 'end', 9.5, C.txt, 600)
    + cap('Nur innerhalb der Strichlinie wird gefräst')),
  stepdown: () => svg(rect(20, 20, 200, 18, C.air) + rect(20, 38, 200, 76, C.mat)
    + rect(20, 38, 120, 22, C.air) + rect(20, 60, 60, 24, C.air)
    + line(20, 60, 220, 60, C.line, 1, '4 3') + line(20, 84, 220, 84, C.line, 1, '4 3')
    + flatTool(56, 84, 30, 64) + `<rect x="86" y="60" width="20" height="24" style="fill:${C.acc}" opacity=".8"/>`
    + dimV(160, 60, 84, 'ap', 8) + text(214, 54, '1. Schicht', 'end', 9.5, C.txt, 500) + text(214, 78, '2. Schicht', 'end', 9.5, C.txt, 500) + text(214, 106, '3. Schicht', 'end', 9.5, C.txt, 500)
    + cap('Seitenansicht: Tiefe je Schicht ap (axial)')),
  stepover: () => svg(rect(20, 70, 200, 40, C.part) + [40, 80, 120, 160, 200].map((x, i) => ballTool(x, 70, 18, 45) + (i < 4 ? `<path d="M${x} 70 Q${x + 20} 62 ${x + 40} 70" style="fill:${C.mat}"/>` : '')).join('')
    + dimH(40, 80, 112, 'Bahnabstand', 14) + cap('Kleiner Abstand = feinere Oberfläche (Rillen)')),
  angle: () => svg(rect(30, 20, 180, 100, C.mat, 'rx="4"') + [0, 1, 2, 3, 4, 5, 6].map(i => line(30 + i * 30, 120, 90 + i * 30, 20, C.path, 2)).join('')
    + `<path d="M60 120 A40 40 0 0 0 87 95" style="fill:none;stroke:${C.acc}" stroke-width="1.6"/>` + text(98, 112, 'Winkel', 'start') + line(30, 120, 120, 120, C.acc, 1, '3 2')
    + cap('Richtung der Bahnen (Draufsicht)')),
  // --- Aufmaß
  stockRadial: () => svg(rect(20, 30, 200, 80, C.air) + rect(130, 30, 90, 80, C.part) + rect(118, 30, 12, 80, C.mat) + flatTool(78, 100, 40, 60)
    + dimH(118, 130, 26, 'seitlich', -6) + text(175, 74, 'Bauteil', 'middle', 11, C.txt, 600) + cap('Bleibt an Wänden stehen (zum Schlichten)')),
  stockAxial: () => svg(rect(20, 92, 200, 30, C.part) + rect(20, 82, 200, 10, C.mat) + flatTool(90, 82, 40, 60) + dimV(175, 82, 92, 'Boden') + text(60, 112, 'Bauteil', 'middle', 11, C.txt, 600)
    + cap('Bleibt auf Böden stehen')),
  // --- Bereich außen / innen (Seitenansicht: Modell mit Nut oben, Rohteil drumherum)
  sides: () => svg(rect(14, 22, 212, 92, C.mat) + rect(56, 46, 128, 68, C.part)
    + rect(14, 22, 42, 92, C.acc, 'opacity=".45"') + rect(184, 22, 42, 92, C.acc, 'opacity=".45"') + rect(56, 22, 128, 24, C.acc, 'opacity=".45"')
    + `<rect x="88" y="46" width="64" height="26" style="fill:${C.path};fill-opacity:.7"/>`
    + text(35, 72, 'außen', 'middle', 10.5, C.txt) + text(205, 72, 'außen', 'middle', 10.5, C.txt) + text(120, 63, 'innen', 'middle', 11, C.txt)
    + text(120, 98, '3D-Modell', 'middle', 10.5, C.txt, 600) + cap('Innen = vom Modell umschlossene Nut/Tasche')),
  // --- Eintauchen
  slotThrough: () => svg(rect(70, 18, 154, 40, C.mat) + rect(80, 31, 134, 14, C.air, 'rx="7"') + rect(70, 72, 154, 40, C.mat) + rect(80, 85, 134, 14, C.air, 'rx="7"')
    + [96, 124, 152, 180].map(x => ring(x, 38, 7, C.path, 1.6) + path(`M${x} 24 V31`, C.path, 1.4)).join('') + text(60, 43, 'aus', 'end', 12, C.txt)
    + path('M88 92 l8 -4 l8 4 l8 -4', C.acc, 1.6) + path('M112 92 H204', C.acc, 3) + arrowHead(208, 92, 0) + text(60, 97, 'an', 'end', 12)
    + cap('Enge Nut: aus = oft einstechen, an = einmal rein')),
  helix: () => svg(rect(20, 40, 200, 70, C.mat) + `<ellipse cx="120" cy="45" rx="40" ry="10" style="fill:${C.air}"/>`
    + path('M160 30 C160 38 80 38 80 48 C80 58 160 58 160 68 C160 78 80 78 80 88 C80 96 120 98 120 98') + flatTool(150, 30, 16, 30)
    + dimH(80, 160, 22, 'Helix-Ø', -6) + cap('Schraubenförmig ins volle Material eintauchen')),
  ramp: () => svg(rect(20, 60, 200, 50, C.mat) + line(30, 60, 210, 100, C.path, 2.4) + line(30, 100, 210, 100, C.line, 1, '4 3')
    + `<path d="M150 100 A60 60 0 0 0 147 87" style="fill:none;stroke:${C.acc}" stroke-width="1.6"/>` + text(140, 95, 'α', 'end', 14) + flatTool(20, 60, 16, 40)
    + cap('Steigung beim Eintauchen: klein = schonend')),
  entry: () => svg(rect(20, 20, 200, 90, C.mat) + rect(90, 45, 70, 40, C.part, 'rx="3"') + path('M60 105 L80 95 L95 92', C.acc, 2, 'stroke-dasharray="4 3"') + path('M80 40 H170 V90 H80 Z', C.path, 2)
    + text(55, 104, 'Rampe', 'end', 10, C.acc, 600) + cap('Rampe entlang der Kontur oder Bogen von außen')),
  lead: () => svg(rect(20, 70, 200, 40, C.part) + path('M40 70 H200', C.path, 2.4) + path('M60 40 A30 30 0 0 0 90 70', C.acc, 2) + circle(60, 40, 3, C.acc) + text(52, 36, 'Start', 'end', 10, C.acc, 600)
    + dimV(100, 40, 70, 'R', 6) + cap('Weich tangential an- und abfahren')),
  overlap: () => svg(`<ellipse cx="120" cy="70" rx="80" ry="40" style="fill:none;stroke:${C.path}" stroke-width="2.4"/>` + path('M200 70 A80 40 0 0 1 185 92', C.acc, 4) + text(205, 100, 'Überlappung', 'start', 10, C.acc, 600)
    + cap('Etwas über den Anfang hinaus: keine Marke')),
  // --- Verbindungen und Höhen
  stayDown: () => svg(rect(20, 60, 200, 50, C.mat) + rect(40, 60, 60, 20, C.air) + rect(140, 60, 60, 20, C.air) + path('M60 70 H180', C.path, 2) + path('M60 70 V30 H180 V70', C.line, 1.4, 'stroke-dasharray="4 3"')
    + text(120, 64, 'bleibt unten', 'middle', 10, C.acc, 600) + text(120, 26, 'statt abheben', 'middle', 10, C.txt, 500) + cap('Durch geräumte Bereiche ohne Abheben verbinden')),
  retract: () => svg(rect(30, 80, 180, 40, C.mat) + line(20, 30, 220, 30, C.acc, 1.4, '6 3') + text(215, 24, 'Sicherheitshöhe', 'end', 10, C.acc, 600) + dimV(40, 30, 80, '', 0) + flatTool(110, 30, 20, 20)
    + cap('Eilgänge über Rohteil und Modell')),
  // langer Fräser: Abheben nur bis zur Grenzhöhe über dem Rohteil (Maschine bleibt unter ihrer Z-Endlage)
  liftLimit: () => svg(line(20, 12, 220, 12, C.line, 1.2, '2 3') + text(215, 9, 'Z-Endlage Maschine', 'end', 9, C.txt, 500)
    + rect(30, 92, 180, 30, C.mat) + rect(30, 46, 180, 2, C.acc, 'opacity=".25"') + line(20, 47, 220, 47, C.acc, 1.6, '6 3') + text(215, 42, 'höchstens', 'end', 10, C.acc, 600)
    + dimV(48, 47, 92, 'mm', 6) + flatTool(120, 47, 14, 34) + rect(117, 3, 20, 10, C.line, 'rx="2"')
    + cap('Abheben höchstens bis zur Ebene über dem Rohteil')),
  clearance: () => svg(rect(30, 80, 180, 40, C.mat) + line(20, 64, 220, 64, C.acc, 1.4, '4 3') + text(215, 58, 'Eilgang bis hier', 'end', 10, C.acc, 600) + dimV(60, 64, 80, 'Abstand', 6) + flatTool(110, 64, 20, 40)
    + cap('Darunter mit Vorschub, darüber im Eilgang')),
  retractMode: () => svg(rect(30, 90, 180, 30, C.mat) + rect(100, 60, 40, 30, C.mat) + path('M50 90 V52 H190 V90', C.path, 2) + path('M50 90 V24 H190 V90', C.line, 1.2, 'stroke-dasharray="4 3"')
    + text(120, 48, 'nur so hoch wie nötig', 'middle', 10, C.acc, 600) + text(120, 20, 'immer auf Sicherheitshöhe', 'middle', 10, C.txt, 500) + cap('Rückzug zwischen zwei Stellen')),
  top: () => svg(rect(40, 40, 160, 70, C.mat) + rect(70, 70, 100, 40, C.part) + line(20, 40, 220, 40, C.acc, 1.6, '6 3') + text(215, 34, 'Oberkante', 'end', 11) + cap('Ab dieser Höhe wird gefräst')),
  bottom: () => svg(rect(40, 30, 160, 80, C.mat) + rect(70, 50, 100, 60, C.part) + line(20, 85, 220, 85, C.acc, 1.6, '6 3') + text(215, 80, 'Unterkante', 'end', 11) + cap('Bis zu dieser Höhe (z. B. nur die obere Seite)')),
  faceDepth: () => svg(rect(30, 46, 180, 64, C.mat) + rect(30, 34, 180, 12, C.air, 'style="fill:var(--dg-air);stroke:var(--accent);stroke-dasharray:4 3"') + dimV(220, 34, 46, '', 0) + text(212, 30, 'Abtragtiefe', 'end', 10.5) + flatTool(60, 46, 50, 30) + cap('Rohteiloberseite plan fräsen')),
  // --- Bereich
  containment: () => svg(rect(50, 25, 140, 90, C.mat, 'rx="2"') + `<rect x="50" y="25" width="140" height="90" style="fill:none;stroke:${C.acc}" stroke-width="2" stroke-dasharray="6 3"/>`
    + circle(78, 53, 14, C.tool) + text(78, 82, 'innen', 'middle', 10, C.txt, 600) + circle(120, 25, 14, C.tool, 'opacity=".85"') + text(120, 52, 'Mitte', 'middle', 10, C.txt, 600)
    + circle(190, 98, 14, C.tool, 'opacity=".7"') + text(205, 128, 'außen', 'end', 10, C.txt, 600) + cap('Wie weit der Fräser über den Bereich darf')),
  offset: () => svg(`<rect x="60" y="35" width="120" height="70" style="fill:none;stroke:${C.acc}" stroke-width="2"/>` + `<rect x="45" y="20" width="150" height="100" style="fill:none;stroke:${C.acc}" stroke-width="1.4" stroke-dasharray="5 3"/>`
    + dimH(45, 60, 70, '+', -4) + cap('Bereich vergrößern (+) oder verkleinern (−)')),
  // --- Schlichten
  rough: () => svg(`<path d="M20 120 V96 H110 V44 H220 V120 Z" style="fill:${C.part}"/>` + rect(20, 88, 82, 8, C.mat) + rect(102, 44, 8, 52, C.mat)
    + `<rect x="20" y="26" width="200" height="94" style="fill:none;stroke:${C.line}" stroke-width="1.4" stroke-dasharray="5 4"/>`
    + flatTool(48, 88, 30, 46) + text(214, 38, 'Rohteil vorher', 'end', 10, C.txt, 500)
    + text(90, 112, 'Aufmaß', 'middle', 10.5, C.txt, 600) + text(165, 84, 'Bauteil', 'middle', 11, C.txt, 600)
    + cap('Schnell grob ausräumen, Aufmaß bleibt')),
  finish: () => svg(`<path d="M20 120 V96 H110 V44 H220 V120 Z" style="fill:${C.part}"/>` + rect(20, 88, 82, 8, C.mat) + rect(102, 44, 8, 52, C.mat)
    + flatTool(72, 96, 30, 62) + path('M30 92 H96 V48', C.acc, 2, 'stroke-dasharray="5 3"')
    + text(30, 112, 'Aufmaß', 'start', 10.5, C.txt, 600) + text(165, 80, 'Bauteil', 'middle', 11, C.txt, 600) + cap('Aufmaß wird auf Fertigmaß gefräst')),
  finishWalls: () => svg(`<path d="M20 120 V108 H60 L120 60 H160 V30 H220 V120 Z" style="fill:${C.part}"/>`
    + [0, 1, 2, 3, 4, 5].map(i => { const y = 104 - i * 8, x = 60 + (108 - y) * 60 / 48; return circle(x - 4, y - 3, 2.6, C.acc); }).join('')
    + [36, 46, 56].map(y => circle(154, y, 2.6, C.acc)).join('')
    + text(78, 66, 'Schräge:', 'end', 10, C.txt, 600) + text(78, 78, 'mehr Bahnen', 'end', 10, C.txt, 500) + text(150, 24, 'Wand', 'end', 10, C.txt, 600) + cap('Bahnen (Punkte) entlang der Wand')),
  finishFloors: () => svg(rect(30, 18, 180, 104, C.part) + rect(50, 32, 140, 76, C.mat)
    + [10, 22, 34].map(d => `<rect x="${50 + d}" y="${32 + d}" width="${140 - 2 * d}" height="${76 - 2 * d}" rx="4" style="fill:none;stroke:${C.path}" stroke-width="2"/>`).join('')
    + text(120, 74, 'Boden', 'middle', 11, C.txt, 600) + cap('Draufsicht: Boden auf genaue Höhe')),
  finishTolerance: () => svg(`<path d="M20 120 V70 Q120 30 220 70 V120 Z" style="fill:${C.part}"/>` + path('M20 64 L70 44 L120 38 L170 44 L220 64', C.path, 2)
    + [[20, 64], [70, 44], [120, 38], [170, 44], [220, 64]].map(([x, y]) => circle(x, y, 2.6, C.acc)).join('') + dimV(95, 30, 41, 'Genauigkeit', -6, 'end') + cap('Abstand Bahn – Modell')),
  finishStepdown: () => svg(rect(150, 26, 70, 96, C.part) + rect(142, 26, 8, 96, C.mat) + [54, 84, 114].map(y => line(20, y, 142, y, C.line, 1, '4 3')).join('')
    + flatTool(102, 84, 40, 50) + dimV(92, 54, 84, 'Zustellung', -6, 'end') + text(185, 76, 'Wand', 'middle', 11, C.txt, 600) + cap('Höhenabstand der Wandbahnen')),
  finishScallop: () => { let st = 'M30 120 L30 111'; for (let x = 30; x < 210; x += 30) { const y = 120 - (x + 30 - 30) * 0.45; st += ` H${x} V${y.toFixed(1)} H${x + 30}`; } st += ' V120 Z';
    return svg(`<path d="${st}" style="fill:${C.mat}"/>` + `<path d="M30 120 L210 39 V120 Z" style="fill:${C.part}"/>` + dimV(100, 76.5, 88, 'Stufenhöhe', 6) + cap('Rest zwischen zwei Bahnen')); },
  finishStepover: () => svg(rect(30, 18, 180, 104, C.mat) + [12, 30, 48].map(d => `<rect x="${30 + d}" y="${18 + d}" width="${180 - 2 * d}" height="${104 - 2 * d}" rx="4" style="fill:none;stroke:${C.path}" stroke-width="2"/>`).join('')
    + dimH(42, 60, 70, 'Abstand', -6) + cap('Abstand der Bodenbahnen')),
  slope: () => svg(`<path d="M20 110 L80 110 L150 40 L220 40 L220 120 L20 120 Z" style="fill:${C.part}"/>` + path('M20 108 H78', C.path, 3) + path('M152 38 H220', C.path, 3) + path('M84 104 L146 44', C.acc, 3)
    + text(122, 86, 'steil', 'start', 11) + text(40, 100, 'flach', 'middle', 10, C.txt, 600) + cap('Wasserlinie für steile, Parallel für flache Flächen')),
  climb: () => svg(rect(120, 20, 100, 100, C.mat) + rect(20, 20, 100, 100, C.air) + circle(110, 70, 26, C.tool) + path('M86 56 A26 26 0 0 1 120 47', C.acc, 2.4) + arrowHead(120, 47, 0.1)
    + path('M110 120 V100', C.path, 2.4) + arrowHead(110, 96, -Math.PI / 2, C.path) + text(60, 40, 'Gleichlauf', 'middle', 12) + text(60, 56, 'Material rechts', 'middle', 10, C.txt, 500) + cap('Drehrichtung und Vorschub gleich: schonender')),
  flat: () => svg(rect(20, 30, 200, 80, C.mat) + rect(80, 72, 140, 38, C.part) + line(20, 56, 220, 56, C.line, 1, '4 3') + line(20, 82, 220, 82, C.line, 1, '4 3')
    + line(80, 70, 220, 70, C.acc, 2.2) + text(150, 66, 'Zusatzdurchgang', 'middle', 10, C.acc, 600) + cap('Ebene Flächen sauber auf Aufmaß')),
  rest: () => svg(rect(30, 25, 180, 95, C.part) + rect(55, 45, 130, 75, C.air) + `<path d="M55 45 h22 a22 22 0 0 0 -22 22 z M185 45 h-22 a22 22 0 0 1 22 22 z" style="fill:${C.acc}" opacity=".85"/>`
    + text(120, 90, 'Innenecken', 'middle', 11, C.acc) + cap('Nur was der große Fräser stehen ließ')),
  tolerance: () => svg(path('M30 100 Q120 10 210 100', C.part, 6) + path('M30 100 L75 50 L120 32 L165 50 L210 100', C.path, 2) + dimV(120, 32, 55, 'Toleranz', 6) + cap('Wie genau die Bahn der Kurve folgt')),
  // --- Kontur
  side: () => svg(rect(20, 20, 200, 100, C.mat) + rect(60, 40, 120, 60, C.part, 'rx="3"') + rect(100, 58, 40, 24, C.mat, 'rx="2"') + `<rect x="50" y="30" width="140" height="80" rx="8" style="fill:none;stroke:${C.path}" stroke-width="2.4"/>`
    + `<rect x="106" y="64" width="28" height="12" rx="2" style="fill:none;stroke:${C.acc}" stroke-width="2"/>` + text(195, 28, 'außen', 'end', 10, C.path, 700) + text(120, 96, 'innen', 'middle', 10, C.acc) + cap('Außenkontur oder Innenkonturen')),
  cutThrough: () => svg(rect(20, 40, 200, 50, C.mat) + rect(20, 90, 200, 14, C.line, 'opacity=".35"') + text(120, 116, 'Opferplatte', 'middle', 10, C.txt, 500) + flatTool(100, 96, 20, 66) + dimV(150, 90, 96, 'tiefer', 6) + cap('Teil vollständig ausschneiden')),
  tabs: () => svg(rect(20, 50, 200, 40, C.mat) + rect(20, 50, 200, 40, C.air) + rect(70, 74, 20, 16, C.mat) + rect(150, 74, 20, 16, C.mat) + line(20, 90, 220, 90, C.line, 1)
    + path('M20 90 H70 V74 H90 V90 H150 V74 H170 V90 H220', C.path, 2.4) + dimV(195, 74, 90, 'Höhe', 6) + dimH(150, 170, 66, 'Breite') + cap('Stege halten das Teil beim Ausschneiden')),
  profilePasses: () => svg(rect(140, 20, 80, 100, C.part) + [0, 1, 2].map(i => line(130 - i * 14, 20, 130 - i * 14, 120, C.path, 2)).join('') + dimH(102, 116, 18, 'Abstand') + cap('Mehrere Bahnen nebeneinander, letzte auf Maß')),
  // --- Fase (Seitenansicht: Teil links, Wand bei x = 150, Luft rechts)
  chamferDepth: () => svg(`<path d="M20 120 V50 H124 L150 76 V120 Z" style="fill:${C.part}"/>` + `<path d="M124 50 H150 V76 Z" style="fill:${C.mat}" opacity=".7"/>`
    + line(150, 50, 150, 76, C.line, 1, '3 2') + line(124, 50, 150, 50, C.line, 1, '3 2') + path('M124 50 L150 76', C.acc, 2.6)
    + dimV(170, 50, 76, 'Tiefe', 6) + dimH(124, 150, 36, 'Breite') + text(70, 92, 'Teil', 'middle', 11, C.txt, 600) + cap('Seitenansicht: Fase an der Kante')),
  chamferAngle: () => { const tool = `<path d="M150 82 L158 82 L194 46 L194 14 L114 14 L114 46 Z" style="fill:${C.tool}" opacity=".75"/>`;
    return svg(`<path d="M20 120 V50 H124 L150 76 V120 Z" style="fill:${C.part}"/>` + tool + line(150, 76, 150, 128, C.line, 1.2, '4 3')
      + path('M124 50 L150 76', C.acc, 2.6) + `<path d="M150 104 A28 28 0 0 1 130 96" style="fill:none;stroke:${C.acc}" stroke-width="1.6"/>`
      + text(122, 112, 'Winkel', 'end', 11) + text(214, 40, '90°-Fräser', 'end', 10, C.txt, 600) + text(214, 54, '= 45°-Fase', 'end', 10, C.txt, 600)
      + cap('Winkel zwischen Fase und Wand (halber Fräserwinkel)')); },
  chamferTip: () => svg(`<path d="M20 120 V50 H124 L150 76 V120 Z" style="fill:${C.part}"/>`
    + `<path d="M158 98 L164 98 L210 52 L210 18 L112 18 L112 52 Z" style="fill:${C.tool}" opacity=".75"/>`
    + line(140, 76, 226, 76, C.line, 1, '3 2') + line(140, 98, 226, 98, C.line, 1, '3 2') + path('M124 50 L150 76', C.acc, 2.6)
    + dimV(220, 76, 98, '', 0) + text(214, 116, 'Spitzenabstand', 'end', 10.5) + cap('Spitze unter der Fase: die Flanke schneidet sauber')),
  chamferPasses: () => svg(`<path d="M20 120 V50 H110 L150 90 V120 Z" style="fill:${C.part}"/>` + `<path d="M110 50 H150 V90 Z" style="fill:${C.mat}" opacity=".7"/>`
    + path('M136 50 L150 64', C.path, 2) + path('M123 50 L150 77', C.path, 2) + path('M110 50 L150 90', C.acc, 2.6)
    + text(176, 60, '1.', 'start', 10.5, C.path) + text(176, 76, '2.', 'start', 10.5, C.path) + text(176, 92, '3.', 'start', 10.5)
    + cap('Große Fase in mehreren Runden, jede tiefer')),
  chamferScallop: () => { let b = `<path d="M20 120 V40 H100 L160 100 V120 Z" style="fill:${C.part}"/>`;
    for (const t of [0.12, 0.37, 0.62, 0.87]) { const x = 100 + 60 * t, y = 40 + 60 * t; b += ring(x + 9.9, y - 9.9, 14, C.tool, 1.6); }
    b += path('M100 40 L160 100', C.acc, 2) + dimV(196, 62, 70, 'Rautiefe', -6, 'end');
    return svg(b + cap('Kugelfräser: mehrere Bahnen, kleine Rillen bleiben')); },
  chamferEdges: () => svg(rect(20, 18, 200, 104, C.mat) + rect(40, 30, 160, 80, C.part, 'rx="2"') + rect(130, 52, 44, 36, C.mat, 'rx="2"')
    + `<rect x="40" y="30" width="160" height="80" rx="2" style="fill:none;stroke:${C.path}" stroke-width="3"/>` + `<rect x="130" y="52" width="44" height="36" rx="2" style="fill:none;stroke:${C.acc}" stroke-width="3"/>`
    + text(46, 26, 'außen', 'start', 10.5, C.path) + text(152, 74, 'innen', 'middle', 10.5) + text(85, 76, 'Teil', 'middle', 11, C.txt, 600)
    + cap('Draufsicht: Außenkanten und Innenkanten (Bohrung, Tasche)')),
  chamferWall: () => svg(rect(20, 60, 200, 60, C.part) + rect(150, 20, 70, 100, C.tool, 'opacity=".55"') + text(185, 46, 'Wand', 'middle', 11, C.txt, 700)
    + path('M30 66 H118', C.path, 3) + ring(118, 76, 14, C.tool, 2) + line(132, 90, 150, 90, C.line, 1, '2 2') + dimH(132, 150, 102, 'Abstand', 12)
    + line(20, 60, 150, 60, C.acc, 2) + cap('Draufsicht: Fase stoppt vor der höheren Wand')),
  chamferKind: () => svg(`<path d="M20 120 V70 L120 40 H150 V120 Z" style="fill:${C.part}"/>` + `<path d="M150 120 V60 A26 26 0 0 1 202 60 V120 Z" style="fill:${C.part}"/>`
    + path('M24 70 L118 41', C.acc, 3) + path('M150 60 A26 26 0 0 1 202 60', C.acc, 3) + line(120, 40, 150, 40, C.path, 3)
    + text(70, 46, 'schräg', 'middle', 10.5) + text(176, 26, 'gekrümmt', 'middle', 10.5) + text(135, 32, 'waagerecht', 'middle', 9.5, C.path)
    + cap('Seitenansicht: welche Kanten gefast werden')),
  chamferEdgeAngle: () => svg(`<path d="M20 120 V60 H120 L200 110 V120 Z" style="fill:${C.part}"/>` + `<path d="M120 60 A40 40 0 0 1 154 81" style="fill:none;stroke:${C.acc}" stroke-width="1.8"/>`
    + line(120, 60, 190, 60, C.line, 1.2, '4 3') + text(176, 76, 'Knick', 'start', 11) + circle(120, 60, 4, C.acc)
    + text(60, 52, 'Kante', 'middle', 10.5, C.txt, 600) + cap('Ab diesem Knick gilt die Kante als scharf')),
  chamferMinLen: () => svg(rect(20, 60, 200, 60, C.part) + rect(20, 20, 70, 100, C.tool, 'opacity=".55"') + rect(150, 20, 70, 100, C.tool, 'opacity=".55"')
    + line(90, 60, 150, 60, C.acc, 2.4) + dimH(90, 150, 48, 'kurz') + text(120, 96, 'wird ausgelassen', 'middle', 10, C.txt, 600)
    + cap('Kurze Stücke zwischen Wänden auslassen')),
  chamferEntry: () => svg(rect(20, 66, 200, 54, C.part) + line(20, 66, 220, 66, C.acc, 2) + path('M80 74 H200', C.path, 2.4)
    + path('M50 44 A30 30 0 0 0 80 74', C.path, 2, 'stroke-dasharray="5 3"') + circle(50, 44, 3, C.acc) + text(44, 38, 'Start', 'end', 10, C.acc, 600)
    + text(128, 58, 'Kante', 'middle', 10, C.acc, 600) + text(120, 100, 'Teil', 'middle', 11, C.txt, 600) + cap('Im Bogen aus der freien Seite an die Kante')),
  // --- Maschine
  backlash: () => { let th = 'M20 92'; for (let x = 20; x < 220; x += 12) th += ` L${x + 6} 80 L${x + 12} 92`;
    return svg(rect(20, 80, 200, 12, C.line, 'opacity=".35"') + path(th, C.line, 1.4) + rect(90, 60, 60, 52, C.tool, 'rx="4" opacity=".8"')
      + rect(150, 74, 8, 24, C.acc, 'opacity=".55"') + text(154, 56, 'Spiel', 'middle', 11)
      + path('M70 40 H110', C.path, 2.4) + arrowHead(114, 40, 0, C.path) + path('M190 40 H150', C.acc, 2.4) + arrowHead(146, 40, Math.PI)
      + text(120, 104, 'Mutter', 'middle', 10, C.txt, 700) + cap('Richtungswechsel: erst das Spiel abfahren')); },
  // --- Negativ-Aufnahme (Seitenansicht: Opferblock mit Tasche, Teil gewendet darüber)
  nestDepth: () => svg(`<path d="M20 120 V70 H80 V100 H160 V70 H220 V120 Z" style="fill:${C.mat}"/>` + `<path d="M84 96 V44 H156 V96 Z" style="fill:${C.part}" opacity=".85"/>`
    + line(84, 70, 156, 70, C.acc, 1.4, '5 3') + dimV(176, 70, 100, 'Tiefe', 6) + dimV(40, 100, 120, 'Boden', 6)
    + text(120, 60, 'Teil (gewendet)', 'middle', 10, C.txt, 700) + cap('Wie tief das Teil in der Aufnahme steckt')),
  nestFlip: () => svg(rect(30, 70, 70, 26, C.part, 'rx="2"') + rect(30, 56, 30, 14, C.part) + path('M110 70 C130 40 150 40 168 62', C.acc, 2) + arrowHead(170, 64, 0.9)
    + rect(140, 78, 70, 26, C.part, 'rx="2"') + rect(180, 104, 30, 14, C.part) + text(65, 50, 'Seite 1', 'middle', 10, C.txt, 600) + text(175, 72, 'gewendet', 'middle', 10, C.txt, 600)
    + cap('Teil umdrehen: fertige Seite nach unten')),
  nestGap: () => svg(`<path d="M20 120 V60 H70 V108 H170 V60 H220 V120 Z" style="fill:${C.mat}"/>` + rect(78, 52, 84, 56, C.part, 'opacity=".85"')
    + dimH(70, 78, 44, 'Spiel', -4) + text(120, 84, 'Teil', 'middle', 11, C.txt, 700) + cap('Tasche etwas größer als das Teil')),
  nestRelief: () => svg(rect(30, 20, 180, 100, C.mat) + rect(70, 45, 100, 55, C.air) + circle(70, 45, 11, C.air) + circle(170, 45, 11, C.air) + circle(70, 100, 11, C.air) + circle(170, 100, 11, C.air)
    + `<rect x="70" y="45" width="100" height="55" style="fill:none;stroke:${C.part}" stroke-width="2.4"/>` + ring(178, 37, 11, C.acc, 1.8) + text(120, 76, 'Tasche', 'middle', 11, C.txt, 700)
    + cap('Draufsicht: runde Freistiche in den Ecken')),
  // Innenecken am Teil gerundet: Tasche in Form des Teils (Arm mit Abzweig); in den Innenecken des Teils steht dessen
  // Rundung (Fräser von Seite 1) – die Tasche bekommt dort Platz (hervorgehoben), gestrichelt die scharfe Ecke ohne Haken
  // Innen fräsen: Schnitt durch ein Teil mit Rand, Tasche, engem Ausläufer und erhöhter Fläche; die drei Stufen als Bänder
  innerMode: () => svg(`<path d="M20 120 V62 H36 V96 H70 V62 H84 V96 H96 V62 H150 V96 H204 V62 H220 V120 Z" style="fill:${C.part}"/>`
    + rect(36, 30, 34, 66, C.mat, 'opacity=".55"') + rect(84, 30, 12, 32, C.mat, 'opacity=".55"') + rect(150, 30, 54, 66, C.mat, 'opacity=".55"')
    + rect(20, 30, 16, 32, C.mat, 'opacity=".25"') + rect(70, 30, 14, 32, C.mat, 'opacity=".25"') + rect(96, 30, 54, 32, C.mat, 'opacity=".25"') + rect(204, 30, 16, 32, C.mat, 'opacity=".25"')
    + text(53, 24, '1', 'middle', 11) + text(177, 24, '1', 'middle', 11) + text(90, 24, '2', 'middle', 11) + text(123, 24, '3', 'middle', 11) + text(28, 24, '3', 'middle', 11)
    + cap('1 Taschen · 2 enge Ausläufer · 3 Rand/Flächen')),
  nestMulti: () => svg(rect(26, 16, 188, 104, C.mat, 'rx="2"') + [0, 1, 2].map(i => [0, 1].map(j => rect(40 + i * 58, 28 + j * 42, 46, 32, C.air, 'rx="4"') + text(63 + i * 58, 49 + j * 42, String(1 + i + (1 - j) * 3), 'middle', 11, C.txt, 700)).join('')).join('')
    + dimH(86, 98, 112, 'Abstand', 10) + cap('Draufsicht: mehrere Taschen in einem Block')),
  nestPartRound: () => svg(rect(30, 16, 180, 104, C.mat)
    // Tasche: Form des Teils, in den Innenecken mit der Rundung des Fräsers von Seite 1
    + `<path d="M60 22 H106 V28 A22 22 0 0 0 128 50 H210 V82 H128 A22 22 0 0 0 106 104 V114 H60 Z" style="fill:${C.air};stroke:${C.acc}" stroke-width="2"/>`
    + `<path d="M64 26 H102 V28 A26 26 0 0 0 128 54 H210 V78 H128 A26 26 0 0 0 102 104 V110 H64 Z" style="fill:${C.part}" opacity=".9"/>`
    // ohne Haken (unten gezeigt): scharfe Ecke der Tasche – das Eck stößt an die Rundung des Teils
    + `<path d="M106 104 V82 H128 A22 22 0 0 0 106 104 Z" style="fill:var(--err)" opacity=".75"/>`
    + `<path d="M106 104 V82 H128" style="fill:none;stroke:var(--err)" stroke-width="1.8" stroke-dasharray="4 3"/>`
    + ring(128, 28, 22, C.tool, 1.6, '4 3') + line(128, 28, 112.4, 43.6, C.acc, 1.6) + text(132, 26, 'R', 'start', 12, C.air)
    + text(83, 72, 'Teil', 'middle', 11, C.txt, 700) + text(175, 40, 'Fräser-Radius', 'middle', 9.5, C.air, 700)
    + text(168, 108, 'scharf: stößt an', 'middle', 9.5, 'var(--err)', 700)
    + cap('Draufsicht: Platz für die Rundung')),
  ignoreHoles: () => svg(`<path d="M30 120 V55 H105 V120 Z M135 120 V55 H210 V120 Z" style="fill:${C.part}"/>` + rect(105, 55, 30, 65, C.air) + line(105, 55, 135, 55, C.acc, 1.6, '6 3') + text(120, 45, 'bleibt zu', 'middle', 11) + cap('Bohrung wird nicht ausgeräumt')),
  nestHoles: () => svg(`<path d="M20 120 V60 H40 V104 H200 V60 H220 V120 Z" style="fill:${C.mat}"/>` + rect(70, 78, 12, 26, C.mat) + rect(150, 78, 12, 26, C.mat)
    + path('M64 72 L88 98 M88 72 L64 98', C.acc, 2.4) + path('M144 72 L168 98 M168 72 L144 98', C.acc, 2.4)
    + text(116, 60, 'Zapfen aus Bohrungen', 'middle', 10.5) + text(116, 116, 'Boden bleibt glatt', 'middle', 10, C.txt, 600) + cap('Kleine Bohrungen ignorieren (auffüllen)')),
  nestBlock: () => svg(rect(30, 30, 180, 90, C.mat, 'rx="2"') + rect(80, 55, 80, 40, C.air, 'rx="3"') + dimH(30, 80, 24, 'Rand', -4)
    + text(120, 80, 'Tasche', 'middle', 11, C.txt, 700) + cap('Draufsicht: Opferblock mit Rand um die Tasche')),
  // --- Einrichtung (Abschnitte)
  setupModel: () => svg(rect(20, 100, 200, 16, C.line, 'opacity=".35"') + text(120, 128, 'Tisch', 'middle', 9.5, C.txt, 500)
    + `<path d="M70 100 V64 H110 V48 H170 V100 Z" style="fill:${C.part}"/>` + path('M190 92 V40', C.acc, 2.4) + arrowHead(190, 36, -Math.PI / 2)
    + text(196, 60, '+Z', 'start', 11) + text(120, 84, 'Teil', 'middle', 11, C.txt, 700) + cap('Zu fräsende Seite nach oben drehen')),
  setupMachine: () => svg(rect(14, 98, 96, 12, C.line, 'opacity=".35"') + rect(36, 74, 52, 24, C.mat) + flatTool(56, 74, 12, 40) + text(62, 124, '3-Achs', 'middle', 10.5)
    + rect(128, 60, 18, 52, C.line, 'rx="2" opacity=".55"') + rect(146, 74, 74, 24, C.mat, 'rx="10"') + flatTool(178, 74, 12, 40)
    + path('M200 64 A16 16 0 1 1 200 108', C.acc, 1.8) + text(180, 124, '4-Achs', 'middle', 10.5) + cap('Von oben fräsen oder mit Drehachse A')),
  setupStock: () => svg(`<rect x="40" y="40" width="160" height="76" style="fill:${C.mat}" opacity=".55"/>` + `<rect x="40" y="40" width="160" height="76" style="fill:none;stroke:${C.line}" stroke-dasharray="5 4" stroke-width="1.4"/>`
    + `<path d="M58 116 V70 H100 V56 H182 V116 Z" style="fill:${C.part}"/>` + dimH(182, 200, 34, 'Aufmaß', -4) + text(120, 96, 'Teil', 'middle', 11, C.txt, 700)
    + cap('Rohteil = Teil + Aufmaß (oder feste Maße)')),
  setupPlace: () => svg(rect(30, 30, 180, 90, C.mat, 'rx="2"') + rect(80, 52, 80, 46, C.part, 'rx="3"') + dimH(30, 80, 24, 'links', -4) + dimH(160, 210, 24, 'rechts', -4)
    + path('M120 108 V126', C.acc, 2) + path('M120 42 V30', C.acc, 2) + text(120, 80, 'Teil', 'middle', 11, C.txt, 700) + cap('Draufsicht: Abstand Teil – Rohteilkante')),
  setupOrigin: () => svg(rect(40, 50, 160, 70, C.mat) + `<path d="M64 120 V80 H176 V120 Z" style="fill:${C.part}"/>` + circle(40, 50, 6, C.acc)
    + path('M40 50 H96', C.path, 2.2) + arrowHead(100, 50, 0, C.path) + path('M40 50 V18', C.path, 2.2) + arrowHead(40, 14, -Math.PI / 2, C.path)
    + text(104, 54, 'X', 'start', 11, C.path) + text(48, 22, 'Z', 'start', 11, C.path) + text(52, 44, 'X0 Y0 Z0', 'start', 10, C.acc)
    + cap('Hier tastest du an der Maschine an')),
  setupSides: () => svg(rect(20, 64, 80, 30, C.mat) + `<path d="M28 64 V48 H92 V64 Z" style="fill:${C.part}"/>` + text(60, 112, 'Seite 1', 'middle', 10.5, C.txt, 600)
    + path('M106 62 C122 34 140 34 152 58', C.acc, 2) + arrowHead(154, 61, 1.1)
    + rect(140, 48, 80, 30, C.mat) + `<path d="M148 78 V94 H212 V78 Z" style="fill:${C.part}"/>` + text(180, 112, 'Seite 2', 'middle', 10.5, C.txt, 600)
    + cap('Teil umdrehen, Rückseite fräsen')),
  setupMaterial: () => svg(rect(30, 64, 60, 40, '#b8c2cf', 'rx="3"') + text(60, 120, 'Alu', 'middle', 10.5, C.txt, 600) + rect(100, 64, 60, 40, '#c99a5b', 'rx="3"') + text(130, 120, 'Holz', 'middle', 10.5, C.txt, 600)
    + rect(170, 64, 50, 40, '#e9eef5', 'rx="3"') + text(195, 120, 'Kunststoff', 'middle', 10.5, C.txt, 600) + text(120, 44, 'n · Vorschub · Zustellung', 'middle', 11)
    + cap('Werkstoff bestimmt die Schnittwerte')),
  // --- Bohren
  cycle: () => svg(rect(40, 40, 160, 80, C.mat) + `<path d="M108 40 v34 l12 10 l12 -10 v-34 z" style="fill:${C.air}"/>` + path('M84 30 V84', C.path, 2) + path('M84 84 V30', C.line, 1.2, 'stroke-dasharray="3 3"')
    + text(84, 24, 'Stufe', 'middle', 10, C.acc, 600) + path('M160 30 V70', C.path, 2) + path('M160 70 V66', C.acc, 3) + text(160, 24, 'Spanbruch', 'middle', 10, C.acc, 600) + cap('Tiefe Bohrungen in Stufen bohren')),
  peck: () => svg(rect(60, 30, 120, 90, C.mat) + `<path d="M108 30 v60 l12 10 l12 -10 v-60 z" style="fill:${C.air}"/>` + line(100, 55, 140, 55, C.line, 1, '3 2') + line(100, 80, 140, 80, C.line, 1, '3 2') + dimV(150, 55, 80, 'Stufe', 6) + cap('Zustellung je Bohrstufe')),
  dwell: () => svg(rect(60, 30, 120, 90, C.mat) + `<path d="M108 30 v60 l12 10 l12 -10 v-60 z" style="fill:${C.air}"/>` + ring(120, 100, 12, C.acc, 2) + path('M120 100 v-6 M120 100 h5', C.acc, 2) + text(140, 104, 'kurz warten', 'start', 10.5) + cap('Verweilen am Bohrungsgrund')),
  drillDepth: () => svg(rect(60, 30, 120, 90, C.mat) + `<path d="M108 30 v54 l12 10 l12 -10 v-54 z" style="fill:${C.air}"/>` + dimV(150, 30, 84, 'Tiefe', 6) + cap('Bohrtiefe ab Oberkante der Bohrung')),
  breakthrough: () => svg(rect(40, 30, 160, 70, C.mat) + rect(40, 100, 160, 14, C.line, 'opacity=".35"') + `<path d="M108 30 v76 l12 10 l12 -10 v-76 z" style="fill:${C.air}"/>` + dimV(150, 100, 106, '', 0) + text(156, 106, 'durchbohren', 'start', 10.5) + cap('Etwas tiefer: kein Grat an der Unterseite')),
  spot: () => svg(rect(60, 30, 120, 90, C.mat) + `<path d="M116 30 v90 h8 v-90 z" style="fill:${C.air}"/>` + `<path d="M102 30 l18 18 l18 -18 z" style="fill:${C.air}"/>` + line(102, 30, 138, 30, C.acc, 1.4) + text(120, 24, 'Ø Anbohrung', 'middle', 10.5) + dimV(150, 30, 48, 'Tiefe', 6) + cap('Anbohren: kleiner Kegel an der Bohrungsmitte, kleiner als die Bohrung')),
  tipComp: () => svg(rect(60, 30, 120, 90, C.mat) + `<path d="M108 30 v60 l12 12 l12 -12 v-60 z" style="fill:${C.air}"/>` + line(80, 90, 160, 90, C.acc, 1.4, '4 3') + text(164, 94, 'voller Ø', 'start', 10.5) + dimV(98, 90, 102, '', 0) + cap('Spitze geht tiefer, damit der volle Ø die Tiefe erreicht')),
  // --- Gewinde
  pitch: () => svg(rect(70, 20, 100, 100, C.part) + [0, 1, 2, 3, 4].map(i => `<path d="M70 ${28 + i * 18} l-14 9 l14 9" style="fill:${C.mat}"/><path d="M170 ${28 + i * 18} l14 9 l-14 9" style="fill:${C.mat}"/>`).join('')
    + dimV(200, 37, 55, 'P', 6) + cap('Steigung: Weg je Umdrehung (M8 = 1,25 mm)')),
  threadDia: () => svg(rect(80, 20, 80, 100, C.part) + [0, 1, 2, 3, 4].map(i => `<path d="M80 ${28 + i * 18} l-12 9 l12 9" style="fill:${C.part}"/><path d="M160 ${28 + i * 18} l12 9 l-12 9" style="fill:${C.part}"/>`).join('') + dimH(68, 172, 14, 'Nenn-Ø', -2) + cap('Außendurchmesser des Gewindes')),
  hand: () => svg(path('M70 115 C150 105 150 85 70 75 C150 65 150 45 70 35', C.path, 3) + arrowHead(70, 35, Math.PI, C.path) + text(165, 60, 'Rechts-', 'start', 11) + text(165, 74, 'gewinde', 'start', 11) + cap('Rechtsgewinde ist der Normalfall')),
  threadPasses: () => svg(rect(30, 30, 180, 80, C.part) + `<path d="M120 30 l-36 40 l36 40 z" style="fill:${C.mat}"/>` + [0.33, 0.66, 1].map(f => line(120 - 36 * f, 70 - 40 * f, 120 - 36 * f, 70 + 40 * f, C.acc, 1.2, '3 2')).join('') + text(70, 74, 'Schritte', 'end', 10.5) + cap('Gewindetiefe in mehreren Schritten')),
  radialAdjust: () => svg(rect(70, 20, 100, 100, C.part) + `<path d="M70 50 l-18 20 l18 20" style="fill:${C.mat}"/>` + `<path d="M70 50 l-24 20 l24 20" style="fill:none;stroke:${C.acc}" stroke-width="1.6" stroke-dasharray="3 2"/>` + text(40, 74, '+', 'end', 16) + cap('Korrektur, wenn die Gewindelehre nicht passt')),
  threadLength: () => svg(rect(60, 20, 120, 100, C.mat) + rect(100, 20, 40, 80, C.air) + [0, 1, 2, 3].map(i => `<path d="M100 ${26 + i * 16} l-8 8 l8 8 M140 ${26 + i * 16} l8 8 l-8 8" style="fill:none;stroke:${C.acc}" stroke-width="1.5"/>`).join('') + dimV(186, 26, 90, 'Länge', 6) + cap('Wie tief das Gewinde reicht')),
  // --- 4-Achs (Drehachse A um X): Seitenansicht mit Futter links, Stirnansicht für Seiten und Flanken
  rotStock: () => svg(rect(8, 22, 30, 96, C.line, 'rx="3" opacity=".55"') + rect(38, 40, 184, 60, C.mat) + rect(76, 46, 128, 48, C.part, 'rx="4"')
    + line(4, 70, 232, 70, C.line, 0.8, '6 3') + dimH(38, 76, 34, 'Futter', -5) + dimH(204, 222, 112, 'rechts', 13) + dimV(228, 40, 100, 'Ø', 0, 'middle')
    + text(222, 128, 'X0', 'middle', 10, C.acc) + cap('Seitenansicht: Futter links, Rundmaterial, Teil')),
  rotAxis: () => svg(rect(40, 46, 160, 48, C.part, 'rx="6"') + line(14, 70, 226, 70, C.line, 1, '6 3') + text(222, 64, 'X', 'end', 11, C.txt)
    + path('M30 50 A12 22 0 1 0 30 90', C.acc, 2.2) + arrowHead(30, 90, Math.PI * 0.15) + text(14, 44, 'A', 'middle', 14) + cap('Die gewählte Modellachse liegt auf X, A dreht darum')),
  rotSides: () => svg(circle(120, 72, 52, C.mat) + `<path d="M120 44 L128 64 L148 72 L128 80 L120 100 L112 80 L92 72 L112 64 z" style="fill:${C.part}"/>`
    + line(60, 72, 180, 72, C.line, 0.8, '4 3') + path('M86 38 H154 M86 106 H154 M76 48 V96 M164 48 V96', C.path, 1.6, 'stroke-dasharray="5 3"')
    + flatTool(112, 30, 16, 26) + text(206, 40, '4 Seiten', 'middle', 11) + cap('Stirnansicht: je Seite von oben ausräumen, dann A weiterdrehen')),
  rotRadial: () => svg(rect(20, 52, 200, 40, C.part, 'rx="4"') + line(14, 72, 226, 72, C.line, 0.8, '6 3')
    + path('M196 50 C188 40 182 40 176 50 S164 60 156 50 S144 40 136 50 S124 60 116 50 S104 40 96 50', C.path, 1.8) + ballTool(176, 50, 6, 36)
    + dimH(136, 156, 30, 'je Umdrehung', -4) + cap('Spirale: das Teil dreht sich, der Fräser wandert entlang X')),
  rotFlank: () => svg(circle(120, 80, 26, C.part) + `<path d="M112 56 C110 36 116 18 124 8 L134 10 C128 22 124 38 128 56 z" style="fill:${C.part}"/>`
    + `<path d="M150 70 C164 54 186 46 206 44 L208 54 C190 58 172 66 160 80 z" style="fill:${C.part}"/>` + ballTool(143, 40, 6, 32)
    + path('M140 52 C136 40 136 26 140 14', C.path, 1.8, 'stroke-dasharray="4 3"') + text(196, 22, 'Flanke', 'middle', 11) + cap('Stirnansicht: Kugelfräser seitlich versetzt an der Schaufel')),
  rotSim: () => svg(circle(70, 72, 50, C.mat) + circle(70, 72, 22, C.part) + ring(70, 72, 42, C.path, 1.6, '5 3') + ring(70, 72, 34, C.path, 1.6, '5 3') + ring(70, 72, 26, C.path, 1.6, '5 3')
    + flatTool(64, 30, 12, 26) + dimV(124, 22, 30, 'Zustellung', 4)
    + rect(150, 52, 76, 40, C.part, 'rx="3"') + path('M222 50 L214 94 M212 50 L204 94 M202 50 L194 94 M192 50 L184 94 M182 50 L174 94', C.path, 1.4) + text(188, 44, 'Spirale', 'middle', 10)
    + cap('Schichten von außen nach innen, je Schicht Spirale oder Zeilen')),
  rotAdapt: () => svg(circle(58, 70, 48, C.mat) + circle(58, 70, 20, C.part) + ring(58, 70, 34, C.path, 1.4, '5 3') + flatTool(52, 36, 12, 28)
    + dimV(112, 22, 36, 'Schicht', 4)
    + rect(140, 34, 88, 70, C.mat) + `<path d="M150 98 C150 60 176 48 206 52 M150 98 C152 70 172 62 200 64 M150 98 C156 82 170 76 192 78" style="fill:none;stroke:${C.path}" stroke-width="1.6"/>`
    + text(184, 28, 'abgewickelt', 'middle', 10) + path('M118 70 H134', C.acc, 2) + arrowHead(138, 70, 0)
    + cap('Je Schicht abwickeln, adaptiv räumen, um A zurückwickeln')),
  rotRegion: () => svg(rect(8, 22, 26, 96, C.line, 'rx="3" opacity=".55"') + rect(34, 34, 196, 72, C.mat) + rect(70, 44, 140, 52, C.part, 'rx="4"')
    + rect(96, 34, 70, 72, C.acc, 'opacity=".22"') + line(96, 26, 96, 114, C.acc, 1.4, '4 3') + line(166, 26, 166, 114, C.acc, 1.4, '4 3')
    + line(96, 44, 166, 44, C.acc, 1.6) + dimV(176, 34, 44, 'Tiefe', 4) + text(96, 20, 'X von', 'middle', 10) + text(166, 20, 'X bis', 'middle', 10)
    + line(4, 70, 236, 70, C.line, 0.8, '6 3') + cap('Nur zwischen X von und X bis, höchstens bis zur Tiefe')),
  rotThread: () => svg(rect(8, 52, 26, 66, C.line, 'rx="3" opacity=".55"') + rect(34, 62, 186, 46, C.part, 'rx="2"')
    + `<path d="M90 62 ${Array.from({ length: 8 }, () => 'l8 9 l8 -9').join(' ')} z" style="fill:${C.air}"/>` + path('M90 62 ' + Array.from({ length: 8 }, () => 'l8 9 l8 -9').join(' '), C.line, 1.2)
    + `<path d="M134 8 h24 v26 l-12 21 l-12 -21 z" style="fill:${C.tool}"/>` + line(4, 85, 232, 85, C.line, 0.8, '6 3')
    + dimH(122, 138, 122, 'Steigung', 14) + path('M52 70 A22 22 0 0 0 52 100', C.acc, 2) + arrowHead(52, 100, Math.PI * 0.75) + text(60, 44, 'A', 'middle', 12)
    + cap('Seitenansicht: Fräser über der Drehachse, das Teil dreht sich')),
  // Bohren quer zur Drehachse: Welle im Schnitt (Kreis), Bohrung nach oben gedreht, Bohrer darüber; daneben von beiden Seiten
  rotDrill: () => svg(circle(70, 78, 40, C.part) + rect(64, 38, 12, 80, C.air) + `<path d="M64 26 v-22 h12 v22 l-6 8 z" style="fill:${C.tool}"/>`
    + line(70, 4, 70, 122, C.line, 0.8, '6 3') + path('M118 92 A44 44 0 0 1 118 64', C.acc, 2) + arrowHead(118, 64, -Math.PI / 2) + text(128, 82, 'A', 'start', 12)
    + circle(186, 74, 34, C.part) + rect(180, 40, 12, 68, C.air) + line(166, 74, 206, 74, C.acc, 1.4, '4 3') + text(186, 28, 'beide Seiten', 'middle', 10) + text(214, 78, 'Mitte', 'start', 10)
    + cap('Achse dreht die Bohrung nach oben, dann bohren wie 3-Achs')),
  rotPart: () => svg(rect(8, 22, 30, 96, C.line, 'rx="3" opacity=".55"') + rect(38, 40, 64, 60, C.mat) + rect(102, 40, 110, 60, C.part, 'rx="2"')
    + rect(84, 40, 14, 60, C.air) + rect(84, 64, 14, 12, C.mat) + flatTool(84, 64, 14, 40) + line(4, 70, 232, 70, C.line, 0.8, '6 3')
    + dimH(98, 102, 112, 'Zugabe', 14) + dimV(64, 64, 76, 'Steg Ø', -6, 'end') + cap('Abstechen links vom Teil (zuletzt), Reststeg optional')),
};

export function diagram(name) { const f = D[name] || D3[name]; return f ? f() : ''; }
export function hasDiagram(name) { return !!(D[name] || D3[name]); }
