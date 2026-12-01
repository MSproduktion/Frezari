// Rundgang (17.11.2026): erklärt beim ersten Start nach der Installation, welcher Bereich wofür ist. Der Rest wird leicht
// abgedunkelt, der erklärte Bereich bleibt hell und gerahmt („Spotlight“ wie bei üblichen Produkt-Rundgängen). Jederzeit
// wieder über Hilfe → „Rundgang starten“. Weiter: Knopf, Enter oder →; zurück: ←; beenden: Esc oder „Überspringen“.
import { tr } from './i18n.js';

const $$ = (s) => [...document.querySelectorAll(s)];
const grp = (...names) => () => $$('#toolbar .tbgroup').filter(g => names.includes(g.dataset.g));
const STEPS = [
  { t: 'Willkommen bei Frezari', x: 'Ein kurzer Rundgang zeigt dir, wo was ist – etwa eine Minute. Weiter mit dem Knopf oder der Pfeiltaste →, beenden mit Esc.' },
  { el: () => $$('#toolbar'), t: 'Oben: die Werkzeugleiste', x: 'Von links nach rechts gehst du hier durch die Arbeit: vom 3D-Modell bis zum fertigen NC-Code für die Maschine.' },
  { el: grp('Datei'), t: 'Datei', x: 'Neues Projekt, öffnen, speichern und das 3D-Modell importieren (STEP, STL, OBJ, IGES, DAE). Daneben Rückgängig und Wiederholen (Strg+Z / Strg+Y).' },
  { el: grp('Einrichten'), t: 'Einrichten', x: 'Rohteil, Nullpunkt und Maschine einstellen und deine Fräser in der Werkzeug-Bibliothek anlegen.' },
  { el: grp('Schruppen', 'Schlichten', '2D', 'Bohren', '4-Achs'), t: 'Bearbeitungen – daraus entstehen die Fräswege', x: 'Jeder Knopf legt eine Operation an, aus der Frezari die Fräswege berechnet: Schruppen (grob ausräumen), Schlichten (saubere Oberfläche), 2D (Gravieren, Laser), Bohren – und 4-Achs (mit Drehachse), sobald du in der Einrichtung auf 4-Achs umschaltest.' },
  { el: grp('Prüfen', 'Ausgabe'), t: 'Prüfen und Ausgabe', x: 'Prüfen: den Materialabtrag simulieren und auf Kollisionen prüfen. Ausgabe: den NC-Code (G-Code) für deine Maschine speichern. „Rohling“ fräst einfache Rohteile ganz ohne 3D-Modell.' },
  { el: () => $$('#left'), t: 'Links: das Projekt', x: '„Einrichtung“: Modell, Rohteil, Nullpunkt und Maschine – dort legst du auch weitere Aufspannungen an (Teil wenden, andere Seite fräsen) und die Negativ-Aufnahme (Halter mit der Form des Teils). Darunter alle Operationen in der Reihenfolge, in der gefräst wird: anklicken zum Bearbeiten, ziehen zum Umsortieren.' },
  { el: () => $$('#right'), t: 'Rechts: die Einstellungen', x: 'Hier stellst du ein, was links gewählt ist. Fährst du mit der Maus über ein Feld, erklärt ein Fenster, wofür es ist – oft mit Zeichnung.' },
  { el: () => $$('#view'), t: 'Mitte: die 3D-Ansicht', x: 'Modell, Rohteil und Fräswege. Rechte Maustaste = drehen, mittlere = verschieben, Mausrad = zoomen (änderbar in den Einstellungen). Der Würfel stellt Ansichten ein (vorne, oben …).' },
  { el: () => $$('#toolbar .tbright'), t: 'Messen, Einstellungen, Hilfe', x: 'Messen (Taste M), Einstellungen des Programms (Sprache, hell/dunkel, Farben, Maus …) und die Hilfe. Dort findest du diesen Rundgang jederzeit wieder.' },
  { el: () => $$('#status'), t: 'Unten: Meldungen', x: 'Was gerade passiert und der Fortschritt, während Frezari rechnet.' },
  { t: 'So gehst du vor', x: '1. Modell importieren · 2. Rohteil und Nullpunkt einrichten · 3. Bearbeitungen anlegen · 4. Simulieren und prüfen · 5. NC-Code ausgeben. Viel Erfolg!' },
];

// Sprachwahl vor dem Rundgang (Wunsch 18.11.2026: „ganz am Anfang … direkt fragen welche Sprache“). Zweisprachig, weil
// noch keine Sprache feststeht; vorgewählt ist die Sprache des Systems. Liefert 'de' oder 'en'.
export function askLanguage() {
  return new Promise((resolve) => {
    const root = document.createElement('div'); root.id = 'tour'; root.className = 'nohole tour-lang';
    const card = document.createElement('div'); card.className = 'tour-card';
    const h = document.createElement('h3'); h.textContent = 'Sprache · Language';
    const p = document.createElement('p'); p.textContent = 'Bitte wähle die Sprache von Frezari.\nPlease choose the language for Frezari.';
    const row = document.createElement('div'); row.className = 'tour-langs';
    const sys = /^de\b/i.test(navigator.language || '') ? 'de' : 'en';
    const pick = (l) => { window.removeEventListener('keydown', key, true); root.remove(); resolve(l); };
    const mk = (l, txt) => { const b = document.createElement('button'); b.className = 'btn' + (l === sys ? ' primary' : ''); b.dataset.lang = l; b.textContent = txt; b.onclick = () => pick(l); return b; };
    const de = mk('de', 'Deutsch'), en = mk('en', 'English');
    row.append(de, en);
    const n = document.createElement('div'); n.className = 'tour-n'; n.textContent = 'Später änderbar: Einstellungen → Allgemein\nCan be changed later: Settings → General';
    card.append(h, p, row, n); root.append(card); document.body.append(root);
    const W = window.innerWidth, H = window.innerHeight, cw = Math.min(420, W - 32);
    card.style.width = cw + 'px'; card.style.left = (W - cw) / 2 + 'px'; card.style.top = Math.max(16, (H - card.offsetHeight) / 2) + 'px';
    // Tasten: ← → wechseln, Enter wählt, Esc nimmt die vorgewählte; nichts davon erreicht das Programm
    const key = (e) => {
      e.stopPropagation();
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Tab') { e.preventDefault(); (document.activeElement === de ? en : de).focus(); }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(document.activeElement === en ? 'en' : document.activeElement === de ? 'de' : sys); }
      else if (e.key === 'Escape') { e.preventDefault(); pick(sys); }
      else if (!e.ctrlKey && !e.metaKey && !e.altKey) e.preventDefault();
    };
    window.addEventListener('keydown', key, true);
    (sys === 'de' ? de : en).focus();
  });
}

let cur = null;   // laufender Rundgang
export const tourOn = () => !!cur;
export function startTour(onEnd) {
  if (cur) return;
  const root = document.createElement('div'); root.id = 'tour';
  const hole = document.createElement('div'); hole.className = 'tour-hole';
  const card = document.createElement('div'); card.className = 'tour-card';
  root.append(hole, card); document.body.append(root);
  let i = 0;
  // Werkzeugleiste rollt im schmalen Fenster zu den gezeigten Gruppen – danach wieder wie vorher
  const tbs = document.querySelector('#toolbar .tbscroll'), tbx = tbs ? tbs.scrollLeft : 0;
  const end = () => { window.removeEventListener('keydown', key, true); window.removeEventListener('resize', place); root.remove(); if (tbs) tbs.scrollLeft = tbx; cur = null; onEnd?.(); };
  const go = (k) => { if (k < 0) return; if (k >= STEPS.length) { end(); return; } i = k; show(); };
  const btn = (txt, title, cls, fn) => { const b = document.createElement('button'); b.className = 'btn ' + cls; b.textContent = tr(txt); b.title = tr(title); b.onclick = fn; return b; };
  function show() {
    const s = STEPS[i], last = i === STEPS.length - 1;
    card.innerHTML = '';
    const n = document.createElement('div'); n.className = 'tour-n'; n.textContent = `${i + 1} / ${STEPS.length}`;
    const h = document.createElement('h3'); h.textContent = tr(s.t);
    const p = document.createElement('p'); p.textContent = tr(s.x);
    const row = document.createElement('div'); row.className = 'tour-btns';
    if (!last) row.append(btn('Überspringen', 'Rundgang beenden (Esc)', 'small', end));
    row.append(document.createElement('span'));
    if (i > 0) row.append(btn('Zurück', 'Vorheriger Schritt (Pfeiltaste ←)', 'small', () => go(i - 1)));
    row.append(btn(last ? 'Los geht’s' : 'Weiter', last ? 'Rundgang beenden' : 'Nächster Schritt (Enter oder Pfeiltaste →)', 'primary', () => go(i + 1)));
    card.append(n, h, p, row);
    for (const e of s.el ? s.el() : []) e.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    place();
    row.lastChild.focus();
  }
  // Rahmen um alle Elemente des Schritts; der Schatten ringsum dunkelt den Rest ab. Ohne Element: alles leicht dunkel,
  // Karte in der Mitte
  function place() {
    const s = STEPS[i], els = (s.el ? s.el() : []).filter(e => e.offsetParent !== null || e === document.body);
    const W = window.innerWidth, H = window.innerHeight, pad = 4;
    let r = null;
    for (const e of els) {
      const b = e.getBoundingClientRect(); if (!b.width || !b.height) continue;
      const x0 = Math.max(0, b.left), y0 = Math.max(0, b.top), x1 = Math.min(W, b.right), y1 = Math.min(H, b.bottom);
      r = r ? { x0: Math.min(r.x0, x0), y0: Math.min(r.y0, y0), x1: Math.max(r.x1, x1), y1: Math.max(r.y1, y1) } : { x0, y0, x1, y1 };
    }
    root.classList.toggle('nohole', !r);
    const cw = Math.min(380, W - 32);
    card.style.width = cw + 'px';
    if (!r) { hole.style.cssText = ''; card.style.left = (W - cw) / 2 + 'px'; card.style.top = Math.max(16, (H - card.offsetHeight) / 2) + 'px'; return; }
    r = { x0: Math.max(2, r.x0 - pad), y0: Math.max(2, r.y0 - pad), x1: Math.min(W - 2, r.x1 + pad), y1: Math.min(H - 2, r.y1 + pad) };
    Object.assign(hole.style, { left: r.x0 + 'px', top: r.y0 + 'px', width: (r.x1 - r.x0) + 'px', height: (r.y1 - r.y0) + 'px' });
    // Karte: unter dem Bereich, sonst darüber, sonst daneben (links/rechts), sonst in den Bereich hinein
    const ch = card.offsetHeight, gap = 12, clampX = (x) => Math.max(16, Math.min(W - cw - 16, x)), clampY = (y) => Math.max(16, Math.min(H - ch - 16, y));
    let x, y;
    if (r.y1 + gap + ch <= H - 16) { x = clampX((r.x0 + r.x1 - cw) / 2); y = r.y1 + gap; }
    else if (r.y0 - gap - ch >= 16) { x = clampX((r.x0 + r.x1 - cw) / 2); y = r.y0 - gap - ch; }
    else if (r.x1 + gap + cw <= W - 16) { x = r.x1 + gap; y = clampY((r.y0 + r.y1 - ch) / 2); }
    else if (r.x0 - gap - cw >= 16) { x = r.x0 - gap - cw; y = clampY((r.y0 + r.y1 - ch) / 2); }
    else { x = clampX((r.x0 + r.x1 - cw) / 2); y = clampY((r.y0 + r.y1 - ch) / 2); }
    card.style.left = x + 'px'; card.style.top = y + 'px';
  }
  // Tasten gehören dem Rundgang (sonst würden z. B. Strg+Z oder M im Programm wirken)
  function key(e) {
    if (e.key === 'Escape') end();
    else if (e.key === 'ArrowRight' || e.key === 'Enter') go(i + 1);
    else if (e.key === 'ArrowLeft') go(i - 1);
    else if (e.key === 'Tab') return;
    else return void (e.ctrlKey || e.metaKey || e.key.length === 1 ? (e.preventDefault(), e.stopPropagation()) : 0);
    e.preventDefault(); e.stopPropagation();
  }
  window.addEventListener('keydown', key, true);
  window.addEventListener('resize', place);
  cur = { end, go: (k) => go(k), get step() { return i; } };
  show();
}
export const tourApi = () => cur;
export const TOUR_STEPS = STEPS.length;
