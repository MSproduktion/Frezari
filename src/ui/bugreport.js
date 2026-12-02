// Fehler melden (Aufbau angelehnt an SolidCraft „Report a problem“): Art (Fehler, Idee, Frage), Titel, Beschreibung und
// zum Anhaken Systemangaben, Protokoll, Angaben zur gewählten Operation, Bildschirmfoto der 3D-Ansicht – je mit „Zeigen,
// was gesendet wird“. Frezari öffnet das GitHub-Formular im Browser, vorausgefüllt; es schickt selbst nichts ab und
// enthält keinen Zugangsschlüssel – der Nutzer prüft im Browser alles und sendet mit seinem eigenen GitHub-Konto.
// Das Bildschirmfoto kommt in die Zwischenablage (im Browser mit Strg+V einfügen), das Projekt nur als Datei, die der
// Nutzer selbst anhängt. Ordnerpfade werden nie mitgeschickt (Heimordner als ~ bzw. …).
import { tr } from './i18n.js';
import { S, h, toast, viewer, getTool, opStatus, fmtTime, saveProjectCopy } from './app.js';
import { modal } from './dialogs.js';

// die letzten Fehlermeldungen dieser Sitzung (Programmfehler und rote Meldungen), ohne Ordnerpfade
const LOG = [];
const MAX = 40;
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
function gpuName() {
  try { const gl = viewer?.renderer?.getContext(); if (!gl) return ''; const ext = gl.getExtension('WEBGL_debug_renderer_info'); return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || ''); } catch { return ''; }
}
async function techInfo() {
  const a = await window.fw?.appInfo?.().catch(() => null) || {};
  const post = S.posts.find(p => p.id === S.project?.post?.id);
  const gpu = gpuName();
  return {
    version: 'Frezari ' + (a.version || '?'),
    system: `${OS_NAME[a.platform] || a.platform || '?'} ${a.arch || ''} (${a.osRelease || '?'}), Electron ${a.electron || '?'}${gpu ? ', ' + tr('Grafik') + ': ' + gpu : ''}`.replace(/\s+/g, ' '),
    maschine: post ? (post.user ? tr('eigener Postprozessor') : post.name || post.id) : '',
    meldungen: LOG.map(l => l.time + '  ' + l.msg).join('\n'),
  };
}
// gewählte (sonst zuletzt bearbeitete) Operation: Art, Fräser, Einstellungen, Hinweise, Fehler – ohne Modellname
const SKIP = new Set(['id', 'name', 'ver', 'visible', 'boundary', 'holes', 'holeData', 'edgePick', 'edgeSkip', 'edgeSel', 'paths', 'text', 'body']);
function opDetails() {
  const p = S.project; if (!p?.ops?.length) return '';
  const op = (S.sel?.kind === 'op' && p.ops.find(o => o.id === S.sel.id)) || p.ops[p.ops.length - 1];
  const t = getTool(op.toolId), ft = op.finish && op.finishToolId && op.finishToolId !== op.toolId ? getTool(op.finishToolId) : null, r = S.results.get(op.id);
  const tl = (x) => x ? `T${x.number} ${x.name || ''} (${x.type}, D${x.diameter}${x.fluteLength ? ', Schneide ' + x.fluteLength : ''}${x.stickout ? ', Ausspann ' + x.stickout : ''})` : '–';
  const set = Object.entries(op).filter(([k, v]) => !SKIP.has(k) && v !== null && v !== '' && (typeof v !== 'object')).map(([k, v]) => `${k}=${typeof v === 'number' ? Math.round(v * 1000) / 1000 : v}`).join(' ');
  const st = (() => { try { const sb = p.stock; return sb ? `${sb.mode || ''} ${sb.sizeX ?? ''}×${sb.sizeY ?? ''}×${sb.sizeZ ?? ''}`.trim() : ''; } catch { return ''; } })();
  return [
    `${tr('Operation')}: ${op.type} – ${tr(opStatus(op))}${r?.stats ? ', ' + fmtTime(r.stats.timeMin) : ''}${r?.error ? ', ' + tr('Fehler') + ': ' + r.error : ''}`,
    `${tr('Fräser')}: ${tl(t)}${ft ? ' · ' + tr('Schlichten') + ': ' + tl(ft) : ''}`,
    `${tr('Einrichtung')}: ${p.material || ''}, ${tr('Rohteil')} ${st}${p.sides ? `, ${tr('Aufspannung')} ${p.side + 1}/${p.sides.length}` : ''}${S.nestOn ? ', ' + tr('Negativ-Aufnahme') : ''}${p.rotary?.on ? ', 4-Achs' : ''}`,
    `${tr('Einstellungen')}: ${set}`,
    ...(r?.warnings?.length ? [`${tr('Hinweise')}: ` + r.warnings.slice(0, 6).map(w => String(w).slice(0, 220)).join(' | ')] : []),
  ].join('\n');
}
// Bildschirmfoto der 3D-Ansicht (PNG als Daten-URL)
function shot3d() { try { viewer.renderNow(); return viewer.renderer.domElement.toDataURL('image/png'); } catch { return ''; } }

const KINDS = [['bug', 'Fehler'], ['idea', 'Idee'], ['question', 'Frage']];
export async function openBugReport(opts = {}) {
  const info = await techInfo();
  let kind = opts.kind || 'bug', img = shot3d();
  const ops = opDetails();
  const inp = (id, ph) => h('input', { type: 'text', id, maxlength: 120, placeholder: tr(ph), style: 'width:100%;padding:6px 8px;background:var(--bg3);border:1px solid var(--line);border-radius:6px' });
  const title = inp('bug-title', 'z. B. Absturz beim Speichern'); if (opts.title) title.value = opts.title;
  const desc = h('textarea', { id: 'bug-desc', rows: 4, style: 'width:100%;padding:6px 8px;background:var(--bg3);border:1px solid var(--line);border-radius:6px;resize:vertical' });
  if (opts.text) desc.value = opts.text;
  const descLabel = h('label', { for: 'bug-desc', style: 'display:block;font-weight:600;margin:10px 0 4px' });
  // Anhänge: Haken + „Zeigen, was gesendet wird“
  const attach = (id, label, note, content, on = true) => {
    const c = h('input', { type: 'checkbox', id }); c.checked = on && !!content;
    if (!content) c.disabled = true;
    const box = h('div', { class: 'bug-show', hidden: true }, content ? (typeof content === 'string' ? h('pre', {}, content) : content) : h('span', { style: 'color:var(--dim)' }, tr('nichts vorhanden')));
    const tg = h('button', { class: 'linkbtn', id: id + '-show', onclick: () => { box.hidden = !box.hidden; tg.textContent = tr(box.hidden ? 'Zeigen, was gesendet wird' : 'Ausblenden'); } }, tr('Zeigen, was gesendet wird'));
    const el = h('div', { class: 'bug-att' }, h('label', { class: 'bug-att-h' }, c, h('b', {}, tr(label))), h('div', { class: 'bug-att-n' }, tr(note), ' ', content ? tg : null), box);
    return { c, el };
  };
  const aSys = attach('bug-info', 'Systemangaben', 'Frezari-Version, Betriebssystem, Grafikkarte und gewählte Maschine.', [`${info.version}`, info.system, info.maschine && tr('Maschine') + ': ' + info.maschine].filter(Boolean).join('\n'));
  const aLog = attach('bug-log', 'Protokoll', 'Die letzten Fehler- und Hinweismeldungen dieser Sitzung. Benutzernamen in Ordnerpfaden werden entfernt.', info.meldungen);
  const aOp = attach('bug-op', 'Angaben zur Operation', 'Art, Fräser, alle Einstellungen und Hinweise der gewählten Operation – ohne Modell und Dateinamen. Damit lässt sich der Fehler nachstellen.', ops);
  const imgEl = h('img', { id: 'bug-img', style: 'max-width:100%;max-height:200px;border-radius:6px;border:1px solid var(--line);display:block;margin-top:6px' }); if (img) imgEl.src = img;
  const retake = h('button', { class: 'btn small', id: 'bug-retake', title: tr('Die 3D-Ansicht, wie sie gerade ist, neu aufnehmen'), onclick: () => { img = shot3d(); imgEl.src = img; } }, tr('Neu aufnehmen'));
  const aImg = attach('bug-shot', 'Bildschirmfoto der 3D-Ansicht', 'Kommt beim Melden in die Zwischenablage – im GitHub-Formular mit Strg+V einfügen.', img ? h('div', {}, imgEl, h('div', { class: 'btnrow' }, retake)) : '');
  const prj = h('div', { class: 'bug-att' }, h('div', { class: 'bug-att-h' }, h('b', {}, tr('Projekt anhängen'))),
    h('div', { class: 'bug-att-n' }, tr('Mit deinem Projekt (.fwk) lässt sich ein Fehler meist genau nachstellen. Frezari speichert dafür eine Kopie; im Browser ziehst du die Datei selbst ins Formular. Achtung: Auf GitHub ist sie öffentlich – nur anhängen, was du zeigen darfst.')),
    h('div', { class: 'btnrow' }, h('button', { class: 'btn small', id: 'bug-project', onclick: () => saveProjectCopy() }, tr('Kopie des Projekts speichern …'))));
  const bugOnly = h('div', {}, h('div', { style: 'font-weight:600;margin:14px 0 4px' }, tr('Anhängen')), aSys.el, aLog.el, aOp.el, aImg.el, prj);
  const seg = h('div', { class: 'seg', id: 'bug-kind', style: 'margin-bottom:6px' });
  const intro = h('p', { style: 'margin-top:0' });
  const sync = () => {
    seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.k === kind));
    descLabel.textContent = tr(kind === 'bug' ? 'Was ist passiert? Was wolltest du gerade tun?' : kind === 'idea' ? 'Was wünschst du dir?' : 'Deine Frage');
    intro.textContent = tr(kind === 'bug' ? 'Fehler werden öffentlich auf GitHub gesammelt, damit alle daran mitarbeiten können. Frezari öffnet dafür deinen Browser mit einem vorausgefüllten Formular. Dort prüfst du alles und schickst es selbst ab – mit einem kostenlosen GitHub-Konto.' : kind === 'idea' ? 'Ideen und Wünsche werden öffentlich auf GitHub gesammelt. Frezari öffnet das Formular im Browser, du schickst es selbst ab.' : 'Fragen zur Bedienung: Frezari öffnet das Formular im Browser, du schickst es selbst ab. Vieles steht auch im Handbuch (Hilfe).');
    bugOnly.hidden = kind !== 'bug';
    send.textContent = tr(kind === 'bug' ? 'Auf GitHub melden' : kind === 'idea' ? 'Idee auf GitHub senden' : 'Frage auf GitHub stellen');
  };
  for (const [k, t] of KINDS) seg.append(h('button', { 'data-k': k, id: 'bug-kind-' + k, onclick: () => { kind = k; sync(); } }, tr(t)));

  const body = h('div', { class: 'mb', style: 'display:block;padding:14px 18px;line-height:1.55;max-height:72vh;overflow-y:auto' },
    seg, intro,
    h('div', { style: 'margin:-6px 0 4px' }, h('button', { class: 'linkbtn', id: 'bug-list', title: tr('Zeigt alle bisher gemeldeten Fehler und Ideen auf GitHub – vielleicht ist deiner schon dabei.'), onclick: () => window.fw?.report?.('list') }, tr('Vielleicht schon gemeldet? Bekannte Meldungen ansehen'))),
    h('label', { for: 'bug-title', style: 'display:block;font-weight:600;margin:10px 0 4px' }, tr('Kurzer Titel')), title,
    descLabel, desc, bugOnly,
    h('div', { class: 'note warn', style: 'margin:12px 0 0;display:flex;gap:10px;align-items:center;justify-content:space-between' },
      h('span', {}, tr('Sicherheitslücke gefunden? Bitte nicht öffentlich melden, sondern vertraulich.')),
      h('button', { class: 'btn small', id: 'bug-security', onclick: async () => { await window.fw?.report?.('security'); close(); } }, tr('Vertraulich melden'))));

  const fields = () => {
    const t = title.value.trim(), d = desc.value.trim();
    if (kind === 'idea') return { title: t, idee: d };
    if (kind === 'question') return { title: t, frage: d, version: info.version, system: info.system };
    return { title: t, was: d, ...(aSys.c.checked ? { version: info.version, system: info.system, maschine: info.maschine } : {}), ...(aLog.c.checked ? { meldungen: info.meldungen } : {}), ...(aOp.c.checked ? { details: ops } : {}) };
  };
  const copyImg = async () => {
    if (kind !== 'bug' || !aImg.c.checked || !img) return false;
    try { const b = await (await fetch(img)).blob(); await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]); return true; } catch { return false; }
  };
  const doSend = async () => {
    const pic = await copyImg();
    const r = await window.fw?.report?.(kind, fields()).catch(() => null);
    if (!r?.ok) { toast(tr('GitHub konnte nicht geöffnet werden.'), 'err', 6000); return; }
    close();
    toast(tr(pic ? 'Der Browser wurde geöffnet. Das Bildschirmfoto ist in der Zwischenablage: im Formular mit Strg+V einfügen, dann auf „Create“ klicken.' : 'Der Browser wurde geöffnet. Prüfe dort alles und klicke auf „Create“.'), 'ok', 12000);
  };
  const copy = async () => {
    const f = fields();
    const text = Object.entries(f).filter(([, v]) => v).map(([k, v]) => (k === 'title' ? v : `${k}: ${v}`)).join('\n\n');
    try { await navigator.clipboard.writeText(text); toast(tr('Angaben kopiert.'), 'ok'); } catch { toast(tr('Kopieren nicht möglich.'), 'err'); }
  };
  const send = h('button', { class: 'btn primary', id: 'bug-send', onclick: doSend });
  const close = modal('Problem melden', body, h('div', { class: 'mf', style: 'flex-wrap:wrap;row-gap:6px' },
    h('span', { style: 'flex:1' }),
    h('button', { class: 'btn', id: 'bug-copy', onclick: copy }, tr('Angaben kopieren')),
    h('button', { class: 'btn', onclick: () => close() }, tr('Abbrechen')),
    send), { width: 680 });
  sync();
  setTimeout(() => title.focus(), 0);
}
// Beim Start: Wurde Frezari beim letzten Mal unerwartet beendet? Dann einmal anbieten, das zu melden.
export async function checkLastCrash() {
  const c = await window.fw?.lastCrash?.().catch(() => null);
  if (!c) return;
  const when = c.time ? new Date(c.time).toLocaleString() : '';
  const why = c.gone ? ` (${tr('Oberfläche abgestürzt')}: ${c.gone.reason})` : '';
  logError(`${tr('Letzter Lauf unerwartet beendet')} ${when}${why}`);
  const btn = h('button', { class: 'btn small', id: 'crash-report', onclick: () => { t.remove(); openBugReport({ title: tr('Frezari wurde unerwartet beendet'), text: tr('Was hast du zuletzt gemacht?') + '\n' }); } }, tr('Melden …'));
  const t = toast(tr('Frezari wurde beim letzten Mal unerwartet beendet{0}. Möchtest du das melden?').replace('{0}', why), 'warn', 20000, btn);
}
