// Bemaßte Fräserzeichnung: jedes Eingabefeld hat einen Buchstaben (D, L, R …), die Zeichnung zeigt,
// welches Maß gemeint ist. Das aktive Maß wird farbig hervorgehoben.
import { toolProfile } from '../core/tools.js';

const accentColor = () => (getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#f0a030');
export const DIM_LETTER = {
  diameter: 'D', cornerRadius: 'R', tipDiameter: 'd', angle: 'α', taper: 'β',
  fluteLength: 'L', shankDiameter: 'Ds', stickout: 'A', flutes: 'Z', pitch: 'P', neckDiameter: 'dn',
};
export const DIM_TEXT = {
  D: 'Schneidendurchmesser', R: 'Eckenradius', d: 'Spitzendurchmesser', 'α': 'Spitzen- bzw. Fasenwinkel (gesamt)',
  'β': 'Kegelwinkel je Seite', L: 'Schneidenlänge', Ds: 'Schaftdurchmesser', A: 'Ausspannlänge (ragt aus der Spannzange)', Z: 'Anzahl der Schneiden',
  P: 'Steigung der Zähne (0 = Einzelprofil, passt für jede Steigung)', dn: 'Halsdurchmesser (hinter den Zähnen)',
};

// Welche Maße gehören zu welchem Fräsertyp
export function dimsFor(type) {
  const base = ['diameter', 'fluteLength', 'shankDiameter', 'stickout', 'flutes'];
  switch (type) {
    case 'bull': case 'face': return ['diameter', 'cornerRadius', ...base.slice(1)];
    case 'chamfer': case 'vbit': return ['diameter', 'tipDiameter', 'angle', ...base.slice(1)];
    case 'taperball': case 'taperflat': return ['diameter', 'tipDiameter', 'taper', ...base.slice(1)];
    case 'drill': case 'spot': return ['diameter', 'angle', ...base.slice(1)];
    case 'thread': return ['diameter', 'pitch', 'angle', 'neckDiameter', ...base.slice(1)];
    default: return base;
  }
}

export function toolDimSvg(t, active = null, W = 300, H = 420) {
  const pr = toolProfile(t);
  const R = Math.max(t.diameter / 2, 0.01), Rs = Math.max(t.shankDiameter / 2, 0.05);
  const flute = Math.max(0.1, t.fluteLength);
  const A = Math.max(t.stickout || 0, flute * 1.15, flute + 1);
  const maxR = Math.max(R, Rs);
  const s = Math.min((H - 150) / A, (W - 150) / (2 * maxR));
  const cx = W / 2 + 6, ty = H - 92;                 // Spitze (Platz unten für Winkel/Text)
  const X = (r) => cx + r * s, Y = (z) => ty - z * s;
  const ACC = accentColor();
  const col = (k) => (active === k ? ACC : '#8796ab');
  const sw = (k) => (active === k ? 2.2 : 1.1);
  const txt = (k, x, y, anchor = 'middle') => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" fill="${col(k)}" font-size="${active === k ? 16 : 14}" font-weight="${active === k ? 700 : 600}" text-anchor="${anchor}" font-family="system-ui,sans-serif">${k}</text>`;
  const arrowH = (k, x1, x2, y) => {
    const c = col(k), w = sw(k), a = 6;
    return `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="${c}" stroke-width="${w}"/>` +
      `<path d="M${x1} ${y} l${a} -${a * 0.55} v${a * 1.1} z M${x2} ${y} l-${a} -${a * 0.55} v${a * 1.1} z" fill="${c}"/>`;
  };
  const arrowV = (k, x, y1, y2) => {
    const c = col(k), w = sw(k), a = 6;
    return `<line x1="${x}" y1="${y1}" x2="${x}" y2="${y2}" stroke="${c}" stroke-width="${w}"/>` +
      `<path d="M${x} ${y1} l-${a * 0.55} -${a} h${a * 1.1} z M${x} ${y2} l-${a * 0.55} ${a} h${a * 1.1} z" fill="${c}"/>`;
  };
  const ext = (k, x1, y1, x2, y2) => `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${col(k)}" stroke-width="0.8" stroke-dasharray="3 2" opacity="${active === k ? 1 : 0.7}"/>`;

  if (t.type === 'thread') return threadDimSvg(t, active, W, H, { X, Y, cx, ty, s, A, Rs, R, flute, col, sw, txt, arrowH, arrowV, ext });
  // Umriss: Schneidteil (gold) und Schaft (grau)
  const n = 40;
  const right = [];
  for (let i = 0; i <= n; i++) { const r = pr.R * i / n; right.push([r, Math.min(pr.p(r), flute)]); }
  right.push([pr.R, flute]);
  const cutPoly = right.map(([r, z]) => `${X(r).toFixed(1)},${Y(z).toFixed(1)}`).concat(right.slice().reverse().map(([r, z]) => `${X(-r).toFixed(1)},${Y(z).toFixed(1)}`)).join(' ');
  const shank = `${X(-Rs)},${Y(flute)} ${X(Rs)},${Y(flute)} ${X(Rs)},${Y(A)} ${X(-Rs)},${Y(A)}`;
  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" style="height:calc(100% - 46px)" xmlns="http://www.w3.org/2000/svg">`;
  // Spannzange andeuten
  svg += `<rect x="${X(-Math.max(Rs * 1.9, 4))}" y="${Y(A) - 22}" width="${2 * Math.max(Rs * 1.9, 4) * s}" height="22" rx="3" fill="#3a4250" stroke="#566072"/>`;
  svg += `<text x="${cx}" y="${Y(A) - 7}" fill="#9aa3b2" font-size="10" text-anchor="middle" font-family="system-ui,sans-serif">Spannzange</text>`;
  svg += `<polygon points="${shank}" fill="#8f9aab" fill-opacity=".55" stroke="#aab4c3" stroke-width="1"/>`;
  svg += `<polygon points="${cutPoly}" fill="#d6ad55" fill-opacity=".9" stroke="#f3d68a" stroke-width="1"/>`;
  // Schneiden-Schraffur
  for (let k = 1; k < 4; k++) { const z = flute * k / 4; const rr = Math.max(0.01, rAtZ(pr, z)); svg += `<line x1="${X(-rr)}" y1="${Y(z - rr * 0.5)}" x2="${X(rr)}" y2="${Y(z + rr * 0.5)}" stroke="#a5822f" stroke-width="1" opacity=".6"/>`; }
  svg += `<line x1="${cx}" y1="${Y(A) - 26}" x2="${cx}" y2="${ty + 14}" stroke="#5b6577" stroke-dasharray="8 3 2 3" stroke-width="0.8"/>`;

  const has = new Set(dimsFor(t.type));
  const xr = X(maxR) + 22, xl = X(-maxR) - 22;
  // L – Schneidenlänge (rechts)
  svg += ext('L', X(rAtZ(pr, flute)) + 2, Y(flute), xr + 6, Y(flute)) + ext('L', X(0) + 2, ty, xr + 6, ty);
  svg += arrowV('L', xr, Y(flute), ty) + txt('L', xr + 14, (Y(flute) + ty) / 2 + 5, 'start');
  // A – Ausspannlänge (links)
  svg += ext('A', X(-Rs) - 2, Y(A), xl - 6, Y(A)) + ext('A', X(0) - 2, ty, xl - 6, ty);
  svg += arrowV('A', xl, Y(A), ty) + txt('A', xl - 14, (Y(A) + ty) / 2 + 5, 'end');
  // Ds – Schaftdurchmesser
  const yDs = Y(A) - 34;
  svg += ext('Ds', X(-Rs), Y(A), X(-Rs), yDs - 4) + ext('Ds', X(Rs), Y(A), X(Rs), yDs - 4);
  svg += arrowH('Ds', X(-Rs), X(Rs), yDs) + txt('Ds', cx, yDs - 7);
  // D – Schneidendurchmesser (auf Höhe, wo der Durchmesser erreicht ist)
  const pointed = ['chamfer', 'vbit', 'drill', 'spot', 'taperflat', 'taperball'].includes(t.type);
  const zD = pointed ? Math.min(flute, pr.p(pr.R)) : Math.min(flute * 0.55, Math.max(R * 1.1, flute * 0.35));
  const rD = pointed ? pr.R : R;
  const yD = Y(zD) - (pointed ? 12 : 0);
  if (pointed) svg += ext('D', X(-rD), Y(zD), X(-rD), yD - 4) + ext('D', X(rD), Y(zD), X(rD), yD - 4);
  svg += arrowH('D', X(-rD), X(rD), yD) + `<rect x="${cx - 9}" y="${yD - 19}" width="18" height="16" rx="3" fill="#1b1e24" opacity=".75"/>` + txt('D', cx, yD - 6);
  // R – Eckenradius
  if (has.has('cornerRadius') && t.cornerRadius > 0) {
    const rc = Math.min(t.cornerRadius, R);
    const ccx = X(R - rc), ccy = Y(rc);
    const a45 = Math.PI / 4;
    const px = ccx + rc * s * Math.cos(a45), py = ccy + rc * s * Math.sin(a45);
    svg += `<line x1="${ccx}" y1="${ccy}" x2="${px}" y2="${py}" stroke="${col('R')}" stroke-width="${sw('R')}"/><line x1="${px}" y1="${py}" x2="${px + 26}" y2="${py + 20}" stroke="${col('R')}" stroke-width="${sw('R')}"/>` + txt('R', px + 30, py + 30, 'start');
  }
  // d – Spitzendurchmesser
  if (has.has('tipDiameter')) {
    const rt = Math.max(t.tipDiameter / 2, 0.02), yd = ty + 12;
    svg += ext('d', X(-rt), ty, X(-rt), yd + 4) + ext('d', X(rt), ty, X(rt), yd + 4);
    if (2 * rt * s >= 22) svg += arrowH('d', X(-rt), X(rt), yd) + txt('d', X(rt) + 8, yd + 5, 'start');
    else {
      // kleine Spitze: Pfeile von außen
      const c = col('d'), w = sw('d'), a = 6, xl = X(-rt), xr = X(rt);
      svg += `<line x1="${xl - 18}" y1="${yd}" x2="${xr + 18}" y2="${yd}" stroke="${c}" stroke-width="${w}"/>` +
        `<path d="M${xl} ${yd} l-${a} -${a * 0.55} v${a * 1.1} z M${xr} ${yd} l${a} -${a * 0.55} v${a * 1.1} z" fill="${c}"/>` + txt('d', xr + 24, yd + 5, 'start');
    }
  }
  // α – Winkel gesamt: Flanken über die Spitze hinaus verlängert, Winkel darunter angetragen
  if (has.has('angle')) {
    const tipR = (t.type === 'drill' || t.type === 'spot') ? 0 : Math.max(0, (t.tipDiameter || 0) / 2);
    const half = (t.angle / 2) * Math.PI / 180;
    const ax = X(0), ay = ty + tipR * s / Math.tan(half);        // gedachte Spitze (Schnitt der Flanken)
    const r0 = 40, c = col('α'), w = sw('α');
    const dl = [-Math.sin(half), Math.cos(half)], dr = [Math.sin(half), Math.cos(half)];
    const top = Math.min(flute, pr.p(pr.R));
    // Flankenlinien von der Oberkante der Schneide bis unter die Spitze
    svg += `<line x1="${X(-pr.R)}" y1="${Y(top)}" x2="${ax + dl[0] * (r0 + 14)}" y2="${ay + dl[1] * (r0 + 14)}" stroke="${c}" stroke-width="0.8" stroke-dasharray="3 2"/>`;
    svg += `<line x1="${X(pr.R)}" y1="${Y(top)}" x2="${ax + dr[0] * (r0 + 14)}" y2="${ay + dr[1] * (r0 + 14)}" stroke="${c}" stroke-width="0.8" stroke-dasharray="3 2"/>`;
    svg += `<path d="M${ax + dl[0] * r0} ${ay + dl[1] * r0} A ${r0} ${r0} 0 0 0 ${ax + dr[0] * r0} ${ay + dr[1] * r0}" fill="none" stroke="${c}" stroke-width="${w}"/>`;
    svg += txt('α', ax, ay + r0 + 17);
  }
  // β – Kegelwinkel je Seite
  if (has.has('taper')) {
    const b = t.taper * Math.PI / 180;
    const z0 = flute * 0.25, z1 = flute * 0.85;
    const x0 = X(rAtZ(pr, z0)), y0 = Y(z0);
    const L = (z1 - z0) * s;
    svg += `<line x1="${x0}" y1="${y0}" x2="${x0}" y2="${y0 - L}" stroke="${col('β')}" stroke-width="0.8" stroke-dasharray="3 2"/>`;
    const r0 = Math.min(L * 0.8, 60);
    svg += `<path d="M${x0} ${y0 - r0} A ${r0} ${r0} 0 0 1 ${x0 + r0 * Math.sin(b)} ${y0 - r0 * Math.cos(b)}" fill="none" stroke="${col('β')}" stroke-width="${sw('β')}"/>`;
    svg += txt('β', x0 + r0 * Math.sin(b / 2) + 8, y0 - r0 * Math.cos(b / 2) - 4, 'start');
  }
  // Z – Schneiden (kleine Draufsicht)
  {
    const zc = [W - 30, 34], rz = 18, nz = Math.max(1, Math.min(12, Math.round(t.flutes || 1)));
    svg += `<circle cx="${zc[0]}" cy="${zc[1]}" r="${rz}" fill="#2b303b" stroke="${col('Z')}" stroke-width="${sw('Z')}"/>`;
    for (let k = 0; k < nz; k++) { const a = k / nz * Math.PI * 2 - Math.PI / 2; svg += `<path d="M${zc[0]} ${zc[1]} L${zc[0] + rz * Math.cos(a)} ${zc[1] + rz * Math.sin(a)} A ${rz} ${rz} 0 0 1 ${zc[0] + rz * Math.cos(a + 0.5)} ${zc[1] + rz * Math.sin(a + 0.5)}" fill="${col('Z')}" fill-opacity=".35" stroke="${col('Z')}" stroke-width="0.8"/>`; }
    svg += `<text x="${zc[0]}" y="${zc[1] + rz + 16}" fill="${col('Z')}" font-size="${active === 'Z' ? 14 : 12}" font-weight="600" text-anchor="middle" font-family="system-ui,sans-serif">Z = ${nz}</text>`;
  }
  return svg + '</svg>' + caption(active);
}

// Radius des Werkzeugs auf Höhe z (für Zeichnung)
function rAtZ(pr, z) {
  let lo = 0, hi = pr.R;
  if (pr.p(pr.R) <= z) return pr.R;
  for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (pr.p(m) < z) lo = m; else hi = m; }
  return lo;
}

// Gewindefräser: Zähne (Einzelprofil oder mehrzahnig), Hals, Schaft
// Erklärung unter der Zeichnung (HTML, damit lange Texte umbrechen)
const caption = (active) => `<div class="tdcap${active ? ' on' : ''}"><span>${active && DIM_TEXT[active] ? active + ' = ' + DIM_TEXT[active] : 'Maß links anklicken – es wird hier markiert'}</span></div>`;

function threadDimSvg(t, active, W, H, k) {
  const { X, Y, cx, ty, s, A, Rs, R, flute, col, sw, txt, arrowH, arrowV, ext } = k;
  const rn = Math.max(0.1, Math.min(R * 0.95, (t.neckDiameter || R) / 2));
  const half = Math.max(5, (t.angle || 60) / 2) * Math.PI / 180;
  const toothH = 2 * (R - rn) * Math.tan(half);             // Zahnhöhe in Achsrichtung
  const P = t.pitch > 0 ? t.pitch : 0;
  const nT = P > 0 ? Math.max(1, Math.floor((flute - toothH) / P) + 1) : 1;
  const step = P > 0 ? P : toothH;
  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" style="height:calc(100% - 46px)" xmlns="http://www.w3.org/2000/svg">`;
  svg += `<rect x="${X(-Math.max(Rs * 1.9, 4))}" y="${Y(A) - 22}" width="${2 * Math.max(Rs * 1.9, 4) * s}" height="22" rx="3" fill="#3a4250" stroke="#566072"/>`;
  svg += `<text x="${cx}" y="${Y(A) - 7}" fill="#9aa3b2" font-size="10" text-anchor="middle" font-family="system-ui,sans-serif">Spannzange</text>`;
  // Schaft und Hals
  svg += `<polygon points="${X(-Rs)},${Y(flute)} ${X(Rs)},${Y(flute)} ${X(Rs)},${Y(A)} ${X(-Rs)},${Y(A)}" fill="#8f9aab" fill-opacity=".55" stroke="#aab4c3"/>`;
  svg += `<rect x="${X(-rn)}" y="${Y(flute)}" width="${2 * rn * s}" height="${flute * s}" fill="#b8954a" fill-opacity=".8" stroke="#d6b46a"/>`;
  // Zähne
  const right = [], left = [];
  for (let i = 0; i < nT; i++) {
    const z0 = i * step, zm = z0 + toothH / 2, z1 = z0 + toothH;
    right.push([rn, z0], [R, zm], [rn, z1]);
  }
  const poly = (pts, sg) => pts.map(([r, z]) => `${X(sg * r).toFixed(1)},${Y(z).toFixed(1)}`).join(' ');
  for (let i = 0; i < nT; i++) {
    const tri = right.slice(i * 3, i * 3 + 3);
    svg += `<polygon points="${poly(tri, 1)}" fill="#d6ad55" stroke="#f3d68a"/><polygon points="${poly(tri, -1)}" fill="#d6ad55" stroke="#f3d68a"/>`;
  }
  void left;
  svg += `<line x1="${cx}" y1="${Y(A) - 26}" x2="${cx}" y2="${ty + 14}" stroke="#5b6577" stroke-dasharray="8 3 2 3" stroke-width="0.8"/>`;
  const maxR = Math.max(R, Rs), xr = X(maxR) + 22, xl = X(-maxR) - 22;
  // D an der Zahnspitze
  const yD = Y(toothH / 2);
  svg += arrowH('D', X(-R), X(R), yD + 0) + `<rect x="${cx - 9}" y="${yD - 19}" width="18" height="16" rx="3" fill="#1b1e24" opacity=".75"/>` + txt('D', cx, yD - 6);
  // dn am Hals
  const yN = Y(Math.min(flute * 0.75, toothH * nT + (flute - toothH * nT) / 2));
  svg += arrowH('dn', X(-rn), X(rn), yN) + txt('dn', X(rn) + 8, yN - 4, 'start');
  // P zwischen zwei Zähnen (rechts außen)
  if (P > 0 && nT > 1) {
    const xp = X(R) + 10;
    svg += ext('P', X(R), Y(toothH / 2), xp + 4, Y(toothH / 2)) + ext('P', X(R), Y(toothH / 2 + P), xp + 4, Y(toothH / 2 + P));
    svg += arrowV('P', xp, Y(toothH / 2 + P), Y(toothH / 2)) + txt('P', xp + 8, (Y(toothH / 2 + P) + Y(toothH / 2)) / 2 + 5, 'start');
  } else svg += `<text x="${cx}" y="${Y(0) + 34}" fill="${col('P')}" font-size="12" text-anchor="middle" font-family="system-ui,sans-serif">P = 0: Einzelprofil</text>`;
  // α Zahnwinkel (links am untersten Zahn)
  {
    const tip = [X(-R), Y(toothH / 2)], r0 = 26, c = col('α'), w = sw('α');
    const a1 = Math.PI - half, a2 = Math.PI + half; // Flanken von der Zahnspitze nach innen
    const p1 = [tip[0] - r0 * Math.cos(a1) * -1, tip[1] - r0 * Math.sin(a1)], p2 = [tip[0] - r0 * Math.cos(a2) * -1, tip[1] - r0 * Math.sin(a2)];
    svg += `<path d="M${p1[0]} ${p1[1]} A ${r0} ${r0} 0 0 1 ${p2[0]} ${p2[1]}" fill="none" stroke="${c}" stroke-width="${w}"/>` + txt('α', tip[0] - 8, tip[1] + 4, 'end');
  }
  // L, A, Ds wie üblich
  svg += ext('L', X(R) + 2, Y(flute), xr + 6, Y(flute)) + ext('L', X(0) + 2, ty, xr + 6, ty) + arrowV('L', xr + 26, Y(flute), ty) + txt('L', xr + 40, (Y(flute) + ty) / 2 + 5, 'start');
  svg += ext('A', X(-Rs) - 2, Y(A), xl - 6, Y(A)) + ext('A', X(0) - 2, ty, xl - 6, ty) + arrowV('A', xl, Y(A), ty) + txt('A', xl - 14, (Y(A) + ty) / 2 + 5, 'end');
  const yDs = Y(A) - 34;
  svg += ext('Ds', X(-Rs), Y(A), X(-Rs), yDs - 4) + ext('Ds', X(Rs), Y(A), X(Rs), yDs - 4) + arrowH('Ds', X(-Rs), X(Rs), yDs) + txt('Ds', cx, yDs - 7);
  const zc = [W - 30, 34], rz = 18, nz = Math.max(1, Math.min(12, Math.round(t.flutes || 1)));
  svg += `<circle cx="${zc[0]}" cy="${zc[1]}" r="${rz}" fill="#2b303b" stroke="${col('Z')}" stroke-width="${sw('Z')}"/>`;
  for (let q = 0; q < nz; q++) { const a = q / nz * Math.PI * 2 - Math.PI / 2; svg += `<path d="M${zc[0]} ${zc[1]} L${zc[0] + rz * Math.cos(a)} ${zc[1] + rz * Math.sin(a)} A ${rz} ${rz} 0 0 1 ${zc[0] + rz * Math.cos(a + 0.5)} ${zc[1] + rz * Math.sin(a + 0.5)}" fill="${col('Z')}" fill-opacity=".35" stroke="${col('Z')}" stroke-width="0.8"/>`; }
  svg += `<text x="${zc[0]}" y="${zc[1] + rz + 16}" fill="${col('Z')}" font-size="12" font-weight="600" text-anchor="middle" font-family="system-ui,sans-serif">Z = ${nz}</text>`;
  return svg + '</svg>' + caption(active);
}
