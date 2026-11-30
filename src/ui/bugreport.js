// Fehler melden: öffnet das GitHub-Formular im Browser, vorausgefüllt mit Version, System, Maschine und den letzten
// Fehlermeldungen. Frezari schickt selbst nichts ab und enthält keinen Zugangsschlüssel – der Nutzer prüft im Browser
// alles und sendet mit seinem eigenen GitHub-Konto. Projekt, Modell, G-Code und Ordnerpfade werden nie mitgeschickt.
import { tr } from './i18n.js';
import { S, h, toast } from './app.js';
import { modal } from './dialogs.js';

// die letzten Fehlermeldungen dieser Sitzung (Programmfehler und rote Meldungen), ohne Ordnerpfade
const LOG = [];
const MAX = 8;
export function scrubPaths(s) {
  return String(s ?? '')
    .replace(/(file:\/\/\/?)?([\\/](?:home|Users|users)[\\/])[^\\/\s'"`)]+/g, '$2…')
    .replace(/([A-Za-z]:\\(?:Users|Benutzer|Documents and Settings)\\)[^\\\r\n'"`)]+/gi, '$1…');
}
export function logError(msg) {
  const s = scrubPaths(msg).replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!s || LOG.at(-1)?.msg === s) return;
  const d = new Date();
  LOG.push({ time: String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'), msg: s });
  if (LOG.length > MAX) LOG.shift();
}
export const errorLog = () => LOG.slice();
// Programmfehler mitschreiben (einmal beim Start)
export function watchErrors() {
  window.addEventListener('error', (e) => logError((e.error?.stack || e.message || 'Fehler').split('\n').slice(0, 3).join(' | ')));
  window.addEventListener('unhandledrejection', (e) => { const r = e.reason; logError((r?.stack || r?.message || String(r)).split('\n').slice(0, 3).join(' | ')); });
}

const OS_NAME = { linux: 'Linux', win32: 'Windows', darwin: 'macOS' };
async function techInfo() {
  const a = await window.fw?.appInfo?.().catch(() => null) || {};
  const post = S.posts.find(p => p.id === S.project?.post?.id);
  return {
    version: 'Frezari ' + (a.version || '?'),
    system: `${OS_NAME[a.platform] || a.platform || '?'} ${a.arch || ''} (${a.osRelease || '?'}), Electron ${a.electron || '?'}`.replace(/\s+/g, ' '),
    maschine: post ? (post.user ? tr('eigener Postprozessor') : post.name || post.id) : '',
    meldungen: LOG.map(l => l.time + '  ' + l.msg).join('\n'),
  };
}

export async function openBugReport() {
  const info = await techInfo();
  const title = h('input', { type: 'text', id: 'bug-title', maxlength: 120, placeholder: 'z. B. Absturz beim Speichern',
    style: 'width:100%;padding:6px 8px;background:var(--bg3);border:1px solid var(--line);border-radius:6px' });
  const withInfo = h('input', { type: 'checkbox', id: 'bug-info' }); withInfo.checked = true;
  const row = (label, val) => h('tr', {}, h('td', { style: 'color:var(--dim);padding:2px 12px 2px 0;vertical-align:top;white-space:nowrap' }, label),
    h('td', {}, val ? h('code', { style: 'white-space:pre-wrap;word-break:break-word' }, val) : h('span', { style: 'color:var(--dim)' }, 'keine')));
  const table = h('table', { id: 'bug-preview', style: 'font-size:12px;border-collapse:collapse;margin:4px 0 0 24px' },
    row('Version', info.version), row('System', info.system), row('Maschine', info.maschine),
    row('Letzte Fehlermeldungen', info.meldungen));
  withInfo.onchange = () => { table.style.opacity = withInfo.checked ? '' : '.35'; };

  const body = h('div', { class: 'mb', style: 'display:block;padding:14px 18px;line-height:1.55;max-height:72vh;overflow-y:auto' },
    h('p', { style: 'margin-top:0' }, 'Fehler werden öffentlich auf GitHub gesammelt, damit alle daran mitarbeiten können. Frezari öffnet dafür deinen Browser mit einem vorausgefüllten Formular. Dort beschreibst du den Fehler und schickst ihn selbst ab – mit einem kostenlosen GitHub-Konto.'),
    h('label', { for: 'bug-title', style: 'display:block;font-weight:600;margin:10px 0 4px' }, 'Kurzer Titel'), title,
    h('label', { style: 'display:flex;gap:8px;align-items:center;margin:12px 0 2px;font-weight:600' }, withInfo, 'Technische Angaben mitsenden'),
    table,
    h('div', { class: 'note', style: 'margin:12px 0 0' }, 'Nicht mitgesendet werden: Projekt, Modell, G-Code und Ordnerpfade. Wenn eine Datei hilft, hänge sie im Browser selbst an – aber nur, was du öffentlich zeigen darfst.'),
    h('div', { class: 'note warn', style: 'margin:8px 0 0;display:flex;gap:10px;align-items:center;justify-content:space-between' },
      h('span', {}, 'Sicherheitslücke gefunden? Bitte nicht öffentlich melden, sondern vertraulich.'),
      h('button', { class: 'btn small', id: 'bug-security', onclick: async () => { await window.fw?.report?.('security'); close(); } }, 'Vertraulich melden')));

  const fields = () => ({ title: title.value.trim(), ...(withInfo.checked ? info : {}) });
  const send = async () => {
    const r = await window.fw?.report?.('bug', fields()).catch(() => null);
    if (!r?.ok) { toast(tr('GitHub konnte nicht geöffnet werden.'), 'err', 6000); return; }
    close();
    toast(tr('Der Browser wurde geöffnet. Beschreibe dort den Fehler und klicke auf „Create“.'), 'ok', 9000);
  };
  const copy = async () => {
    const f = fields();
    const text = [f.title, f.version, f.system, f.maschine && 'Maschine: ' + f.maschine, f.meldungen].filter(Boolean).join('\n');
    try { await navigator.clipboard.writeText(text); toast(tr('Angaben kopiert.'), 'ok'); } catch { toast(tr('Kopieren nicht möglich.'), 'err'); }
  };
  const close = modal('Fehler melden', body, h('div', { class: 'mf' },
    h('button', { class: 'btn', id: 'bug-list', title: 'Zeigt alle bisher gemeldeten Fehler auf GitHub – vielleicht ist deiner schon dabei.', onclick: () => window.fw?.report?.('list') }, 'Bekannte Fehler ansehen'),
    h('span', { style: 'flex:1' }),
    h('button', { class: 'btn', id: 'bug-copy', onclick: copy }, 'Angaben kopieren'),
    h('button', { class: 'btn', onclick: () => close() }, 'Abbrechen'),
    h('button', { class: 'btn primary', id: 'bug-send', onclick: send }, 'Auf GitHub melden')), { width: 640 });
  setTimeout(() => title.focus(), 0);
}
