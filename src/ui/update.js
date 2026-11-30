// Nach neuen Versionen suchen (wie SolidCraft, PrusaSlicer): Der Hauptprozess fragt die öffentlichen GitHub-Releases,
// hier nur Frage, Hinweis und Knöpfe. Frezari lädt und installiert nichts selbst – „Herunterladen“ öffnet das Paket für
// dieses System im Browser. Ohne Zustimmung (Einstellung updateCheck) geht beim Start keine Anfrage hinaus.
import { tr } from './i18n.js';
import { h, toast } from './app.js';
import { modal } from './dialogs.js';
import { SETTINGS, saveSettings } from './settings.js';

const DAY = 24 * 3600 * 1000;
// Text mit Werten füllen, dann übersetzen (Wörterbuch-Einträge mit {0}, {1} passen auf die eingesetzten Werte)
const T = (s, ...a) => tr(s.replace(/\{(\d)\}/g, (_, n) => String(a[+n] ?? '')));
const fmtSize = (b) => b > 0 ? ' (' + Math.round(b / 1048576) + ' MB)' : '';

// beim Start: einmal fragen, danach höchstens einmal am Tag nachsehen (nur im fertigen Paket, nicht beim Entwickeln)
export async function startupUpdateCheck() {
  const info = await window.fw?.appInfo?.().catch(() => null);
  if (!info?.packaged || !info.updates || !window.fw?.updateCheck) return;
  if (SETTINGS.updateCheck !== true && SETTINGS.updateCheck !== false) { askOnce(); return; }
  if (!SETTINGS.updateCheck || Date.now() < (+SETTINGS.updateNext || 0)) return;
  const r = await window.fw.updateCheck().catch(() => ({ status: 'offline' }));
  SETTINGS.updateNext = r.status === 'limit' ? r.retry * 1000 : r.status === 'offline' ? Date.now() + 3600 * 1000 : Date.now() + DAY;
  saveSettings();
  if (r.status === 'new' && r.latest !== SETTINGS.updateSkip) showUpdate(r);
}

// einmalige Frage als Meldung unten (blockiert nichts; ohne Antwort kommt sie beim nächsten Start wieder)
function askOnce() {
  let t = null;
  const answer = (on) => { SETTINGS.updateCheck = on; SETTINGS.updateNext = 0; saveSettings(); t?.remove(); if (on) startupUpdateCheck(); };
  const act = h('span', { style: 'display:flex;gap:6px;align-items:center' },
    h('button', { class: 'btn small primary', id: 'upd-ask-yes', onclick: () => answer(true) }, 'Ja'),
    h('button', { class: 'btn small', id: 'upd-ask-no', onclick: () => answer(false) }, 'Nein'));
  t = toast(tr('Soll Frezari beim Start nach neuen Versionen suchen? Dafür fragt es einmal am Tag GitHub nach der neuesten Versionsnummer – sonst wird nichts gesendet. Änderbar unter Einstellungen → Allgemein.'), '', 60000, act);
}

// Hilfe → „Nach Updates suchen“ und Knopf in den Einstellungen: sofort nachsehen, Ergebnis immer melden
export async function manualUpdateCheck() {
  if (!window.fw?.updateCheck) return;
  const busy = toast(tr('Suche nach neuen Versionen …'), '', 20000);
  const r = await window.fw.updateCheck().catch(() => ({ status: 'offline' }));
  busy.remove();
  if (r.status === 'new') { showUpdate(r, true); return; }
  const msg = {
    current: () => T('Frezari {0} ist die neueste Version.', r.current),
    offline: () => tr('Keine Verbindung zu GitHub. Bitte später noch einmal versuchen.'),
    limit: () => tr('GitHub hat zu viele Anfragen von diesem Internetanschluss erhalten. Bitte in einer Stunde noch einmal versuchen.'),
    missing: () => tr('Die Download-Seite ist nicht öffentlich erreichbar.'),
    off: () => tr('In dieser Ausgabe ist keine Download-Seite eingetragen.'),
  }[r.status];
  toast(msg ? msg() : T('Die Suche nach neuen Versionen ist fehlgeschlagen (Fehler {0}).', r.code || '?'), r.status === 'current' ? 'ok' : 'err', 7000);
}

// Hinweis „neue Version“: Versionshinweise als reiner Text (kommen aus dem Internet, nie als HTML einsetzen)
function showUpdate(r, manual = false) {
  const OS = window.fw?.platform;
  const how = OS === 'darwin' ? tr('Danach die neue Frezari.app in den Programme-Ordner ziehen und die alte ersetzen. Beim ersten Start wie bei der Installation freigeben (Terminal: xattr -cr /Applications/Frezari.app).')
    : OS === 'win32' ? tr('Danach das ZIP entpacken und den alten Frezari-Ordner durch den neuen ersetzen (Frezari vorher schließen).')
      : tr('Danach das Archiv entpacken und den alten Frezari-Ordner durch den neuen ersetzen (Frezari vorher schließen).');
  const notes = h('pre', { id: 'upd-notes', style: 'white-space:pre-wrap;word-break:break-word;font:inherit;font-size:12px;max-height:38vh;overflow-y:auto;background:var(--bg3);border:1px solid var(--line);border-radius:6px;padding:8px 10px;margin:8px 0' });
  notes.textContent = r.notes || '';
  const body = h('div', { class: 'mb', style: 'display:block;padding:14px 18px;line-height:1.55' },
    h('p', { style: 'margin-top:0' }, T('Frezari {0} ist erschienen. Du hast Version {1}.', r.latest, r.current)),
    r.notes ? h('div', { style: 'font-weight:600' }, 'Was ist neu') : '', r.notes ? notes : '',
    h('div', { class: 'note' }, (r.file ? T('„Herunterladen“ öffnet {0} im Browser.', r.file + fmtSize(r.size)) + ' ' : tr('Für dieses System gibt es kein fertiges Paket – „Herunterladen“ öffnet die Release-Seite.') + ' ') + how + ' ' +
      tr('Projekte, Fräser und Einstellungen bleiben erhalten – sie liegen im Datenordner, nicht im Programmordner.')));
  const open = async (what) => { const o = await window.fw?.updateOpen?.(what).catch(() => null); if (!o?.ok) toast(tr('Der Browser konnte nicht geöffnet werden.'), 'err', 6000); else close(); };
  const close = modal(T('Neue Version {0}', r.latest), body, h('div', { class: 'mf' },
    h('button', { class: 'btn', id: 'upd-skip', title: tr('Erst bei der nächsten neueren Version wieder melden.'), onclick: () => { SETTINGS.updateSkip = r.latest; saveSettings(); close(); } }, 'Diese Version überspringen'),
    h('span', { style: 'flex:1' }),
    h('button', { class: 'btn', id: 'upd-later', onclick: () => close() }, manual ? 'Schließen' : 'Später'),
    h('button', { class: 'btn', id: 'upd-page', onclick: () => open('page') }, 'Release-Seite'),
    h('button', { class: 'btn primary', id: 'upd-file', onclick: () => open('file') }, 'Herunterladen')), { width: 620 });
}
