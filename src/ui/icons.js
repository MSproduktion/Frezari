// SVG-Symbole
import { toolOutline } from '../core/tools.js';

const S = (body, vb = '0 0 24 24') => `<svg viewBox="${vb}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

// Werkzeugleiste: kantig wie eine Werkstattzeichnung, dünne Linien in Grundfarbe (currentColor), Flächen und Linien mit
// class m = Material (beige), t = Fräser (braun, Fläche), a = braune Linie, p = Bahn (blau), k = ausgesparte Linie –
// dieselben Farben wie die Erklärzeichnungen (styles.css: --icon-mat, --icon-acc, --icon-path)
const T = (body) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="butt" stroke-linejoin="miter">${body}</svg>`;

export const ICON = {
  logo: `<svg viewBox="0 0 32 32"><rect class="lg-bg" x="1" y="1" width="30" height="30" rx="7" fill="#111317"/><g transform="translate(16 16) scale(0.43) translate(-32 -32)"><circle cx="32" cy="32" r="27" fill="#3d9df3"/><path d="M32 32C38 27 44 17 42 7" fill="none" stroke="#111317" stroke-width="4.2" stroke-linecap="round" transform="rotate(0 32 32)"/><path d="M32 32C38 27 44 17 42 7" fill="none" stroke="#111317" stroke-width="4.2" stroke-linecap="round" transform="rotate(120 32 32)"/><path d="M32 32C38 27 44 17 42 7" fill="none" stroke="#111317" stroke-width="4.2" stroke-linecap="round" transform="rotate(240 32 32)"/><circle cx="32" cy="32" r="4" fill="#d4a03c"/></g></svg>`,
  neu: T('<path d="M5.5 2.5h9l4 4v15h-13z"/><path d="M14.5 2.5v4h4"/><path class="a" stroke-width="1.6" d="M12 10v7.5M8.25 13.75h7.5"/>'),
  oeffnen: T('<path d="M2.5 19.5v-14h6l2 2h9v4"/><path class="m" d="M2.5 19.5l3-8h16l-3 8z"/>'),
  speichern: T('<path d="M4.5 3.5h12l3 3v14h-15z"/><rect class="t" x="8" y="3.5" width="7" height="5"/><rect class="m" x="7.5" y="12.5" width="9" height="8"/>'),
  import: T('<path class="m" d="M12 10.5l7.5 3.5-7.5 3.5-7.5-3.5z"/><path d="M4.5 14v6l7.5 3.5 7.5-3.5v-6M12 17.5v6"/><path class="a" stroke-width="1.6" d="M12 1v7.5M8.75 5.25L12 8.5l3.25-3.25"/>'),
  rohteil: T('<path class="m" d="M3 9.5l9-4.5 9 4.5v8.5l-9 4.5-9-4.5z"/><path d="M3 9.5l9 4.5 9-4.5M12 14v8.5"/><path class="a" stroke-width="1.5" d="M12 5V1M12 5l-3.5 1.75"/>'),
  werkzeug: T('<path d="M9 2.5h6v8H9z"/><path class="t" d="M9 10.5h6v9.5l-1 1.5h-4l-1-1.5z"/><path class="k" stroke-width="1.2" d="M9 13.5l6-1.5M9 17l6-1.5"/>'),
  // 4-Achs: Teil liegend auf der Drehachse (Pfeil = A), Fräser von oben
  rot3p1: T('<circle class="m" cx="12" cy="15" r="6.5"/><path stroke-dasharray="4 1.5 1 1.5" d="M1 15h22"/><path class="t" d="M10 1.5h4v7h-4z"/>'),
  rotsim: T('<circle class="m" cx="12" cy="14.5" r="7"/><circle cx="12" cy="14.5" r="4" stroke-dasharray="2 1.5"/><path class="t" d="M10.5 1.5h3v6h-3z"/>'),
  rotadapt: T('<circle class="m" cx="12" cy="14" r="8"/><path class="p" stroke-width="1.3" d="M12 14c0-1.4 1.4-1.8 2.3-.9s.4 3.2-1.4 3.6-4.5-.9-4.5-3.2 2.7-4.5 5.4-4"/><path class="t" d="M10.5 0.5h3v5.5h-3z"/>'),
  umfang: T('<rect class="m" x="2.5" y="10" width="19" height="9"/><path stroke-dasharray="4 1.5 1 1.5" d="M1 14.5h22"/><path class="p" stroke-width="1.3" d="M3 10c1.5-2 2.5-2 4 0s2.5 2 4 0 2.5-2 4 0 2.5 2 4 0"/><path class="t" d="M10.5 1.5h3v6h-3z"/>'),
  flanken: T('<path class="m" d="M3 21.5c4-2 6-8 7-17h3c-1 9-3 15-7 17z"/><path class="m" d="M11 21.5c4-2 6-8 7-17h3c-1 9-3 15-7 17z"/><path class="t" d="M14.3 1v8.5a1.6 1.6 0 0 0 3.2 0V1z"/>'),
  rotgewinde: T('<path class="m" d="M2.5 11h19v8h-19z"/><path stroke-dasharray="4 1.5 1 1.5" d="M1 15h22"/><path class="a" stroke-width="1.3" d="M5 11l2 8M9 11l2 8M13 11l2 8M17 11l2 8"/><path class="t" d="M9.5 1.5h5v4l-2.5 4-2.5-4z"/>'),
  rotbohren: T('<circle class="m" cx="12" cy="16" r="6.5"/><path stroke-dasharray="4 1.5 1 1.5" d="M1 16h22"/><path class="a" d="M10.5 9.5h3v9h-3z"/><path class="t" d="M10.5 1h3v5.5l-1.5 2-1.5-2z"/>'),
  rothelix: T('<circle class="m" cx="12" cy="16" r="6.5"/><path stroke-dasharray="4 1.5 1 1.5" d="M1 16h22"/><path class="a" stroke-width="1.3" d="M9 11c0 .8 6 .8 6 1.6s-6 .8-6 1.6 6 .8 6 1.6-6 .8-6 1.6"/><path class="t" d="M10.5 1h3v6h-3z"/>'),
  abstechen: T('<path class="m" d="M2.5 9h10v8h-10zM15 9h6.5v8H15z"/><path stroke-dasharray="4 1.5 1 1.5" d="M1 13h22"/><path class="t" d="M12.5 1.5h2.5v15.5h-2.5z"/>'),
  adaptiv: T('<rect class="m" x="2.5" y="2.5" width="19" height="19"/><path class="p" stroke-width="1.4" d="M12 12c0-1.5 1.5-2 2.5-1s.5 3.5-1.5 4-5-1-5-3.5 3-5 6-4.5 4.5 3 4 5.5"/><circle class="t" cx="17.6" cy="16.6" r="2.2"/>'),
  rest: T('<path class="m" d="M2.5 2.5h19v4h-15v15h-4z"/><circle cx="14" cy="14" r="6" stroke-dasharray="2 1.6"/><circle class="t" cx="9" cy="9" r="2.3"/>'),
  planen: T('<path class="m" d="M2.5 13h9v-2.5h10v11h-19z"/><path class="t" d="M11.5 2.5h7v8h-7z"/><path class="p" stroke-width="1.4" d="M2.5 12h8"/>'),
  parallel: T('<path class="m" d="M2.5 21.5V16c4 0 5-7 9.5-7s5.5 7 9.5 7v5.5z"/><path class="t" d="M10 1.5h4v5.5a2 2 0 0 1-4 0z"/><path class="p" stroke-width="1.3" d="M15 8c2.5 1 3 6 6.5 6M3 14c3 0 4-3 5-5"/>'),
  gravur: T('<path class="m" d="M2.5 15h8l1.5 3 1.5-3h8v6.5h-19z"/><path class="t" d="M9.5 2.5h5v9L12 17l-2.5-5.5z"/>'),
  laser: T('<path d="M8 2.5h8v5l-2 2h-4l-2-2z"/><path class="a" stroke-width="1.6" d="M12 10v7"/><path class="a" d="M9 15.5l-2-1.5M15 15.5l2-1.5"/><rect class="m" x="2.5" y="17" width="19" height="4.5"/>'),
  ecken: T('<path class="m" d="M2.5 21.5V2.5h5v14h14v5z"/><path class="t" d="M7.5 2v12a3 3 0 0 0 6 0V2z"/>'),
  wasserlinie: T('<path class="m" d="M5.5 21.5L9 4h6l3.5 17.5z"/><path class="p" stroke-width="1.3" d="M2 16h3.4M2 11h4.4M18.6 16H22M17.6 11H22"/><path d="M2 21.5h20"/>'),
  sim: T('<path d="M2.5 3.5h19v17h-19z"/><path class="t" d="M9 7.5l7.5 4.5L9 16.5z"/>'),
  pruefen: T('<path d="M12 2.5l8 3v6.5c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V5.5z"/><path class="a" stroke-width="1.8" d="M8 12l3 3 5-6"/>'),
  rohling: T('<rect class="m" x="2.5" y="5" width="19" height="14"/><circle class="p" stroke-width="1.3" cx="12" cy="12" r="5" stroke-dasharray="2.2 1.6"/><circle class="t" cx="17" cy="12" r="2"/>'),
  nc: T('<path d="M5.5 2.5h9l4 4v15h-13z"/><path d="M14.5 2.5v4h4"/><path class="a" stroke-width="1.5" d="M8 11h3M12.5 11h3.5M8 14.5h5.5M8 18h2.5M12 18h4"/>'),
  auge: S('<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.5"/>'),
  augeZu: S('<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.5"/><path d="M4 4l16 16"/>'),
  rechnen: S('<path d="M5 12a7 7 0 0 1 12-5l2 2M19 5v4h-4M19 12a7 7 0 0 1-12 5l-2-2M5 19v-4h4"/>'),
  play: S('<path d="M8 5l11 7-11 7z" fill="currentColor"/>'),
  pause: S('<rect x="6" y="5" width="4" height="14" fill="currentColor"/><rect x="14" y="5" width="4" height="14" fill="currentColor"/>'),
  start: S('<path d="M6 5v14M18 5l-9 7 9 7z"/>'),
  ende: S('<path d="M18 5v14M6 5l9 7-9 7z"/>'),
  tasche: T('<path class="m" d="M2.5 9.5h5v6h9v-6h5v12h-19z"/><path class="t" d="M10 2h4v13.5h-4z"/>'),
  fase: T('<path class="m" d="M2.5 21.5V10h11l5 5v6.5z"/><path class="t" d="M15.5 2.5h6v7h-6zM14 10.5h9l-4.5 4.5z"/>'),
  kontur: T('<path class="m" d="M7.5 7.5h9v9h-9z"/><path class="p" stroke-width="1.3" d="M4.5 4.5h15v15h-15z"/><circle class="t" cx="4.5" cy="12" r="2.3"/>'),
  bohren: T('<path class="m" d="M2.5 12h7.5v7l2 2 2-2v-7h7.5v9.5h-19z"/><path class="t" d="M10 1.5h4v12l-2 2.5-2-2.5z"/><path class="k" stroke-width="1.2" d="M10 5l4-1.5M10 8.5l4-1.5"/>'),
  helix: T('<path class="m" d="M2.5 12h5.5v9.5h8V12h5.5v9.5h-19z"/><path class="t" d="M10.5 1.5h3v6h-3z"/><path class="a" stroke-width="1.4" d="M9 9c0 1 6 1 6 2s-6 1-6 2 6 1 6 2-6 1-6 2 6 1 6 2"/>'),
  gewinde: T('<path class="m" d="M7 2.5h10v4H7z"/><path d="M8 6.5V21h8V6.5"/><path class="a" stroke-width="1.4" d="M8 8.5l8 1.5-8 1.5 8 1.5-8 1.5 8 1.5-8 1.5 8 1.5"/>'),
  messen: T('<path class="m" d="M3 17L17 3l4 4L7 21z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>'),
  undo: T('<path class="a" d="M8.5 4.5L4 9l4.5 4.5"/><path d="M4 9h11a5 5 0 0 1 0 10h-4"/>'),
  redo: T('<path class="a" d="M15.5 4.5L20 9l-4.5 4.5"/><path d="M20 9H9a5 5 0 0 0 0 10h4"/>'),
  zahnrad: T('<circle class="a" cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  melden: T('<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H10l-4.5 4v-4h0A1.5 1.5 0 0 1 4 14.5z"/><path class="a" stroke-width="1.8" d="M12 7.2v4.6M12 13.6v.6"/>'),
  hilfe: T('<circle cx="12" cy="12" r="9"/><path class="a" stroke-width="1.5" d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.5V14M12 16.5v1.5"/>'),
};

// Fräserprofil als SVG (Seitenansicht)
export function toolSvg(tool, w = 60, h = 60, opts = {}) {
  const pts = toolOutline(Object.assign({}, tool, { stickout: Math.max(tool.fluteLength * 1.25, tool.diameter * 1.6) }), 20);
  const maxR = Math.max(...pts.map(p => p[0])), maxZ = Math.max(...pts.map(p => p[1]));
  const s = Math.min((w - 8) / (2 * maxR), (h - 8) / maxZ);
  const cx = w / 2, by = h - 4;
  const right = pts.map(([r, z]) => `${(cx + r * s).toFixed(1)},${(by - z * s).toFixed(1)}`);
  const left = pts.slice().reverse().map(([r, z]) => `${(cx - r * s).toFixed(1)},${(by - z * s).toFixed(1)}`);
  const fl = Math.min(tool.fluteLength, maxZ);
  const flY = by - fl * s;
  return `<svg viewBox="0 0 ${w} ${h}" width="${opts.size || w}" height="${opts.size || h}"><polygon points="${right.concat(left).join(' ')}" fill="${opts.fill || '#c9a24f'}" fill-opacity=".85" stroke="#f3d68a" stroke-width="1"/>` +
    `<line x1="${cx - maxR * s - 2}" y1="${flY}" x2="${cx + maxR * s + 2}" y2="${flY}" stroke="#ffffff" stroke-opacity=".35" stroke-dasharray="2 2"/></svg>`;
}
