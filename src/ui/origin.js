// Nullpunkt-Auswahl: 3 × 3 Punkte von oben gesehen (Ecken, Kantenmitten, Mitte), dazu Abstand von der Kante.
// Genutzt im Rohteil (Einrichtung) und im Fenster „Rohling fräsen“.
import { h } from './app.js';
import { tr } from './i18n.js';

// Reihen von oben gesehen: hinten, Mitte, vorne
export const ANCHOR_ROWS = [['bl', 'b', 'br'], ['l', 'c', 'r'], ['fl', 'f', 'fr']];
export const ANCHOR_NAMES = { fl: 'vorne links', f: 'vorne Mitte', fr: 'vorne rechts', l: 'links Mitte', c: 'Mitte', r: 'rechts Mitte', bl: 'hinten links', b: 'hinten Mitte', br: 'hinten rechts' };
// alte Werte ('center', 'corner')
export const normAnchor = (v) => v === 'center' ? 'c' : v === 'corner' ? 'fl' : (ANCHOR_NAMES[v] ? v : 'c');
export const anchorSide = (a) => ({ x: a.includes('l') ? 'l' : a.includes('r') ? 'r' : 'c', y: a[0] === 'f' ? 'f' : a[0] === 'b' ? 'b' : 'c' });

// 3 × 3 Knöpfe; onPick(anker)
export function originGrid(value, onPick, { disabled = false } = {}) {
  const el = h('div', { class: 'ogrid' + (disabled ? ' off' : '') });
  for (const row of ANCHOR_ROWS) for (const a of row) {
    el.append(h('button', { class: 'ogp' + (a === value ? ' on' : ''), 'data-a': a, title: tr(ANCHOR_NAMES[a]), disabled, onclick: (e) => { e.preventDefault(); onPick(a); } }, h('i')));
  }
  return el;
}
// Beschriftung der Abstandsfelder passend zum gewählten Punkt
export function offsetLabels(a, zSide) {
  const s = anchorSide(a);
  return {
    x: s.x === 'l' ? 'X: Abstand von links' : s.x === 'r' ? 'X: Abstand von rechts' : 'X: Versatz von der Mitte',
    y: s.y === 'f' ? 'Y: Abstand von vorne' : s.y === 'b' ? 'Y: Abstand von hinten' : 'Y: Versatz von der Mitte',
    z: zSide === 'bottom' ? 'Z: Abstand über der Unterseite' : 'Z: Abstand unter der Oberseite',
  };
}
export const OFFSET_TIP = 'So weit liegt der Nullpunkt von der gewählten Kante entfernt, nach innen ins Material gemessen (z. B. 10 = 10 mm rechts von der linken Kante). Bei „Mitte“: + = nach rechts bzw. nach hinten. Z: + = tiefer unter der Oberseite bzw. höher über der Unterseite.';
export const GRID_TIP = 'Punkt von oben gesehen anklicken: eine Ecke, die Mitte einer Kante oder die Mitte. Oben im Bild = hinten (Y+), rechts = X+. Diesen Punkt an der Maschine antasten.';
