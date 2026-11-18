// 2D-Zeichnungen in der Oberfläche: DXF/SVG importieren (Fenster: ausschneiden, Taschen in Platte, nur Platte),
// Text in Umrisse wandeln (Schrift des Rechners über ein Zeichenfeld) und die Linien einer Gravier-/Laser-Operation in
// Maschinenlage bringen.
import { S, h, toast } from './app.js';
import { modal, numInput, fieldRow } from './dialogs.js';
import { tr } from './i18n.js';
import { parseDXF, parseSVG, extrudeSketch, polysBounds, transformPolys, nestPolys, rasterOutlines } from '../core/sketch.js';
import { isoContours } from '../core/contour.js';
import { transformMesh } from '../core/importers.js';

// Datei lesen → Linienzüge (mm)
export function readSketch(file) {
  const text = new TextDecoder().decode(new Uint8Array(file.data));
  const ext = file.name.split('.').pop().toLowerCase();
  const polys = ext === 'svg' ? parseSVG(text) : parseDXF(text);
  if (!polys.length) throw new Error(tr('Keine Linien in der Datei gefunden.'));
  return polys;
}

// Fenster: Wie wird aus der Zeichnung ein Teil? Ruft onDone({ pos, sketch, name }) auf.
export function sketchImportDialog(file, polys, onDone) {
  const b = polysBounds(polys), N = nestPolys(polys);
  const nClosed = N.length, nOpen = polys.filter(p => !p.closed).length;
  const P = { mode: nClosed ? 'cut' : 'plate', thick: 10, depth: 3, margin: 5, scale: 1 };
  const info = h('div', { style: 'opacity:.75;margin:6px 0 10px' });
  const upd = () => { info.textContent = `${tr('Größe')}: ${((b.xmax - b.xmin) * P.scale).toFixed(1)} × ${((b.ymax - b.ymin) * P.scale).toFixed(1)} mm · ${nClosed} ${tr('geschlossene Formen')}, ${nOpen} ${tr('offene Linien')}`; };
  const modeSel = h('select', {}, ...[['cut', tr('Teil ausschneiden (Formen = Teil, innen = Durchbrüche)')], ['pocket', tr('Taschen in eine Platte')], ['plate', tr('Nur Platte – Zeichnung zum Gravieren/Lasern')]].map(([v, t]) => h('option', { value: v }, t)));
  modeSel.value = P.mode;
  const depthRow = fieldRow(tr('Taschentiefe'), numInput(P.depth, v => { P.depth = v; }, 0.5, 0.1), 'mm', tr('So tief werden die Formen in die Platte gefräst.'));
  const marginRow = fieldRow(tr('Rand um die Zeichnung'), numInput(P.margin, v => { P.margin = v; }, 1, 0), 'mm', tr('So viel Platte steht rings um die Zeichnung.'));
  const vis = () => { depthRow.hidden = P.mode !== 'pocket'; marginRow.hidden = P.mode === 'cut'; };
  modeSel.onchange = () => { P.mode = modeSel.value; vis(); };
  const scaleSel = h('select', {}, ...[[1, tr('1 : 1 (mm)')], [25.4, tr('Zoll → mm (× 25,4)')], [0.1, tr('× 0,1')], [10, tr('× 10')]].map(([v, t]) => h('option', { value: v }, t)));
  scaleSel.onchange = () => { P.scale = +scaleSel.value; upd(); };
  const body = h('div', { class: 'mb', style: 'display:block;padding:12px 16px' },
    h('p', {}, tr('Aus der 2D-Zeichnung wird ein 3D-Teil, damit alle Fräsarten (Kontur, Adaptiv, Bohren …) damit arbeiten. Die Linien bleiben für „Gravieren“ und „Laser“ erhalten.')),
    info,
    fieldRow(tr('Was soll entstehen?'), modeSel, null, tr('Ausschneiden: geschlossene Formen werden zum Teil, Formen darin zu Durchbrüchen. Taschen: die Formen werden in eine Platte gefräst. Nur Platte: eine ebene Platte, die Zeichnung wird nur graviert bzw. gelasert.')),
    fieldRow(tr('Materialstärke'), numInput(P.thick, v => { P.thick = v; }, 0.5, 0.1), 'mm', tr('Dicke des Teils bzw. der Platte.')),
    depthRow, marginRow,
    fieldRow(tr('Maßstab'), scaleSel, null, tr('DXF/SVG sind meist in mm. Bei Zoll-Zeichnungen ohne Einheit „Zoll → mm“ wählen.')));
  upd(); vis();
  let close = null;
  const ok = h('button', { class: 'btn primary', onclick: () => {
    if (P.mode !== 'plate' && !nClosed) { toast(tr('Keine geschlossenen Formen – nur „Nur Platte“ ist möglich.'), 'warn'); return; }
    const sp = transformPolys(polys, { scale: P.scale });
    const pos = extrudeSketch(sp, { mode: P.mode, thick: P.thick, depth: P.depth, margin: P.margin });
    close();
    onDone({ pos, sketch: sp, name: file.name });
  } }, tr('Übernehmen'));
  close = modal(tr('2D-Zeichnung importieren') + ' – ' + file.name, body, h('div', { class: 'mf' }, h('button', { class: 'btn', onclick: () => close() }, tr('Abbrechen')), ok), { width: 620 });
}

// Text → Umrisse (mm, Mitte im Ursprung). Zeichenfeld im Fenster; Großbuchstaben-Höhe = textHeight.
const textCache = new Map();
export function textPolys(op) {
  const key = [op.text, op.font, op.bold, op.textHeight].join('|');
  if (textCache.has(key)) return textCache.get(key);
  const lines = String(op.text || '').split('|').map(s => s.trim()).filter(Boolean);
  if (!lines.length) return [];
  const capH = Math.max(0.5, +op.textHeight || 8);
  // Auflösung: etwa 0,03 mm je Pixel, höchstens 6000 Pixel breit
  const font = (px) => `${op.bold ? 'bold ' : ''}${px}px ${/\s/.test(op.font) ? `"${op.font}"` : op.font || 'sans-serif'}`;
  const cv = document.createElement('canvas'), g = cv.getContext('2d');
  g.font = font(200);
  const capPx = g.measureText('H').actualBoundingBoxAscent || 140;
  let pxMM = Math.max(0.01, Math.min(0.05, capH / 200));
  const widest = Math.max(...lines.map(l => g.measureText(l).width)) / capPx * capH;
  pxMM = Math.max(pxMM, widest / 6000);
  const fpx = Math.round(capH / pxMM / (capPx / 200)), lh = Math.round(capH / pxMM * 1.6);
  g.font = font(fpx);
  const W = Math.ceil(Math.max(...lines.map(l => g.measureText(l).width)) + fpx), H = lh * lines.length + fpx;
  cv.width = W; cv.height = H;
  g.font = font(fpx); g.fillStyle = '#000'; g.textBaseline = 'alphabetic'; g.textAlign = 'center';
  lines.forEach((l, i) => g.fillText(l, W / 2, fpx * 0.5 + capH / pxMM + i * lh));
  const data = g.getImageData(0, 0, W, H).data, img = new Float32Array(W * H);
  for (let k = 0; k < img.length; k++) img[k] = data[4 * k + 3] / 255;
  let polys = rasterOutlines(img, W, H, pxMM, isoContours);
  const b = polysBounds(polys);
  polys = transformPolys(polys, { dx: -(b.xmin + b.xmax) / 2, dy: -(b.ymin + b.ymax) / 2 });
  textCache.set(key, polys); if (textCache.size > 20) textCache.delete(textCache.keys().next().value);
  return polys;
}

// Linien einer Gravier-/Laser-Operation in Maschinenlage
export function sketchPathsFor(op, stockBox) {
  const m = S.project.model;
  if (op.source === 'drawing') {
    if (!m?.sketch?.length) return [];
    // wie das Modell: Drehung, Maßstab, aufs Bett gesetzt
    const rot = m.rot || [0, 0, 0], rz = m.rzEff ?? rot[2], sh = m.shift || [0, 0, 0];
    let polys = m.sketch.map(p => {
      const xyz = new Float32Array(p.pts.length / 2 * 3);
      for (let k = 0, q = 0; k < p.pts.length; k += 2, q += 3) { xyz[q] = p.pts[k]; xyz[q + 1] = p.pts[k + 1]; }
      const t = transformMesh(xyz, { rx: rot[0], ry: rot[1], rz, scale: m.scale || 1 }), pts = [];
      for (let q = 0; q < t.length; q += 3) pts.push(t[q] + sh[0], t[q + 1] + sh[1]);
      return { pts, closed: p.closed };
    });
    const b = polysBounds(polys), cx = (b.xmin + b.xmax) / 2, cy = (b.ymin + b.ymax) / 2;
    polys = transformPolys(polys, { dx: -cx, dy: -cy });
    return transformPolys(polys, { rot: +op.rotate || 0, scale: (+op.scale || 100) / 100, dx: cx + (+op.posX || 0), dy: cy + (+op.posY || 0) });
  }
  const st = stockBox();
  const cx = st ? (st.xmin + st.xmax) / 2 : 0, cy = st ? (st.ymin + st.ymax) / 2 : 0;
  return transformPolys(textPolys(op), { rot: +op.rotate || 0, dx: cx + (+op.posX || 0), dy: cy + (+op.posY || 0) });
}
