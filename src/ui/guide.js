// Geführte Einstellung (04.12.2026, Test): Beim Anlegen einer Operation führt eine kleine Karte durch die wenigen
// Einstellungen, die man wirklich prüfen muss (meist 3–6). Die gefragte Einstellung bleibt hell und gerahmt, der Rest
// wird leicht dunkler (wie beim Rundgang, tour.js) – gesperrt wird nichts. Alles andere ist sinnvoll vorbelegt.
// Ein/aus: Knopf „Geführt“ im Einstellungsbereich; automatischer Start bei neuen Operationen: SETTINGS.guide
// (Einstellungen → Allgemein). Von selbst nur, bis man eine Strategie einmal bis zum Ende durchgegangen ist
// (SETTINGS.guideDone[Typ]); danach jederzeit über „Geführt“.
// Schritt: 'Reiter:Feld' (data-key der Zeile) oder 'Reiter:#Gruppe' (data-grp der Gruppe); 'calc' = Berechnen.
// Fehlt die Einstellung bei dieser Operation (ausgeblendet), wird der Schritt still übersprungen.
import { tr } from './i18n.js';
import { SETTINGS, storeSettings } from './settings.js';
import { GUIDE_TEXT, GUIDE_STEPS } from './guide-steps.js';


const stepOf = (s) => { if (s === 'calc') return { tab: null, key: 'calc' }; const [tab, key] = s.split(':'); return { tab, key }; };

let G = null;   // { opId, i, dir, tabDone }
export const guideActive = (op) => !!(G && op && G.opId === op.id && GUIDE_STEPS[op.type]);
export function guideStart(op, force = false) {
  // Lernen beim Benutzen: von selbst nur, bis man diese Strategie einmal bis zum Ende durchgegangen ist
  if (!op || !GUIDE_STEPS[op.type] || (!force && (SETTINGS.guide === false || SETTINGS.guideDone?.[op.type]))) return;
  G = { opId: op.id, i: 0, dir: 1, tabDone: -1 };
}
export function guideStop() { G = null; }
// Vor dem Aufbau des Einstellungsbereichs: Reiter des Schritts einmal öffnen (danach darf man frei wechseln)
export function guideTab(op, S) {
  if (!guideActive(op)) return;
  const s = stepOf(GUIDE_STEPS[op.type][G.i]);
  if (G.tabDone !== G.i) { G.tabDone = G.i; if (s.tab) S.tab = s.tab; }
}
// Nach dem Aufbau: gefragte Einstellung hervorheben, Rest abdunkeln, Karte einsetzen. api: { rerender, compute, S }
export function guideDecorate(body, op, api) {
  if (!guideActive(op)) return;
  const steps = GUIDE_STEPS[op.type], s = stepOf(steps[G.i]);
  let target = null;
  if (s.key !== 'calc') target = s.key.startsWith('#') ? body.querySelector(`.grp[data-grp="${CSS.escape(s.key.slice(1))}"]`) : body.querySelector(`.fld[data-key="${CSS.escape(s.key)}"]`);
  if (s.key !== 'calc' && !target) {
    // Einstellung gibt es hier nicht (ausgeblendet): Schritt überspringen. Hat man selbst den Reiter gewechselt: Karte
    // oben mit Knopf zurück zum Schritt.
    if (api.S.tab === s.tab || !hasTab(body, s.tab)) { G.i = Math.max(0, Math.min(steps.length - 1, G.i + G.dir)); if (G.i === 0 && G.dir < 0) G.dir = 1; api.rerender(); return; }
    body.prepend(card(op, steps, s, api, true));
    body.classList.add('guiding');
    return;
  }
  body.classList.add('guiding');
  const c = card(op, steps, s, api, false);
  if (!target) { body.prepend(c); return; }
  target.classList.add('g-focus');
  if (!target.classList.contains('grp')) target.closest('.grp')?.classList.add('g-has');
  // Karte direkt über der Einstellung; hinrollen, sodass Karte und Einstellung zu sehen sind
  target.before(c);
  setTimeout(() => c.scrollIntoView({ block: 'start' }), 0);
}
const hasTab = (body, tab) => { const tabs = body.parentElement?.querySelector('.tabs'); return !!tabs && [...tabs.children].some(t => t.dataset.tab === tab); };

function card(op, steps, s, api, away) {
  const [t, x] = GUIDE_TEXT[s.key] || [s.key, ''];
  const last = G.i === steps.length - 1;
  if (last && !away && !SETTINGS.guideDone?.[op.type]) { SETTINGS.guideDone = Object.assign({}, SETTINGS.guideDone, { [op.type]: true }); storeSettings(); }
  const el = document.createElement('div'); el.className = 'g-card';
  const btn = (txt, cls, fn, title) => { const b = document.createElement('button'); b.className = 'btn small ' + cls; b.textContent = tr(txt); if (title) b.title = tr(title); b.onclick = fn; return b; };
  const n = document.createElement('div'); n.className = 'g-n'; n.textContent = `${tr('Geführt')} · ${tr('Schritt')} ${G.i + 1} / ${steps.length}`;
  const h = document.createElement('div'); h.className = 'g-t'; h.textContent = tr(t);
  const p = document.createElement('div'); p.className = 'g-x'; p.textContent = tr(x);
  el.append(n, h, p);
  const go = (d) => { G.dir = d; G.i = Math.max(0, Math.min(steps.length - 1, G.i + d)); api.rerender(); };
  const row = document.createElement('div'); row.className = 'g-btns';
  if (away) row.append(btn('Zum Schritt', 'primary', () => { G.tabDone = -1; api.rerender(); }));
  else {
    if (s.key === '#Schnittwerte') {
      const sug = document.querySelector('.grp[data-grp="Schnittwerte"] .gt button');
      if (sug) row.append(btn('Empfohlen übernehmen', '', () => { sug.click(); go(1); }, 'Werte aus Werkstoff und Fräser berechnen und weiter'));
    }
    if (G.i > 0) row.append(btn('Zurück', '', () => go(-1)));
    if (last) row.append(btn('Jetzt berechnen', 'primary', () => { G = null; api.rerender(); api.compute(); }));
    else row.append(btn('Weiter', 'primary', () => go(1)));
  }
  const sp = document.createElement('span'); sp.style.flex = '1'; row.prepend(sp);
  row.prepend(btn('Beenden', '', () => { G = null; api.rerender(); }, 'Geführte Einstellung beenden – mit „Geführt“ oben wieder starten'));
  el.append(row);
  // Abschalten für Leute, die sich auskennen
  const off = document.createElement('label'); off.className = 'g-off';
  const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = SETTINGS.guide === false;
  cb.onchange = () => { SETTINGS.guide = cb.checked ? false : true; storeSettings(); };
  off.append(cb, document.createTextNode(' ' + tr('Bei neuen Operationen nicht mehr automatisch zeigen')));
  el.append(off);
  return el;
}
