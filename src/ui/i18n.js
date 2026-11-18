// Sprache: Deutsch ist die Grundsprache im Code. Für Englisch werden angezeigte Texte
// (Textknoten, title, placeholder, Dialoge) beim Erscheinen über ein Wörterbuch übersetzt.
// Platzhalter {0}, {1} … in den Schlüsseln fangen variable Teile (Zahlen, Namen) ab.
import EN from './i18n-en.js';

let lang = 'de';
const exact = new Map();
let templates = [];
const SKIP = new Set(['PRE', 'TEXTAREA', 'CODE', 'SCRIPT', 'STYLE', 'INPUT']);
const HAS_WORD = /[A-Za-zÄÖÜäöüß]/;

export function getLang() { return lang; }
export const isEn = () => lang === 'en';
// Dezimaltrenner: Deutsch Komma, Englisch Punkt. Eingaben akzeptieren immer beides.
export const decStr = (v) => lang === 'en' ? String(v) : String(v).replace('.', ',');
export const parseNum = (s) => parseFloat(String(s).replace(',', '.'));
export const locale = () => lang === 'en' ? 'en-US' : 'de-DE';

function build() {
  exact.clear(); templates = [];
  for (const [k, v] of Object.entries(EN)) {
    if (/\{\d\}/.test(k)) {
      const parts = k.split(/(\{\d\})/);
      const idx = [];
      const src = parts.map(p => { const m = /^\{(\d)\}$/.exec(p); if (m) { idx.push(+m[1]); return '((?:(?![.!?]\\s)[^])*?)'; } return p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('');
      templates.push({ re: new RegExp('^' + src + '$', 's'), idx, out: v, lit: k.replace(/\{\d\}/g, '').length });
    }
    exact.set(k, v);
  }
  // spezifischere Vorlagen (mehr fester Text) zuerst
  templates.sort((a, b) => b.lit - a.lit);
}

function trExact(s) {
  const v = exact.get(s);
  if (v !== undefined) return v;
  const t = s.trim();
  if (t !== s && exact.has(t)) return s.replace(t, exact.get(t));
  return null;
}

function trTemplate(s, depth) {
  for (const T of templates) {
    const m = T.re.exec(s);
    if (!m) continue;
    const args = [];
    T.idx.forEach((n, i) => {
      let a = m[i + 1];
      // Zahlen aus deutschen Texten (z. B. gespeicherte Fräsernamen „Ø3,175“)
      if (/^-?\d+,\d+$/.test(a)) a = a.replace(',', '.');
      args[n] = depth < 4 ? tr(a, depth + 1) : a;
    });
    return T.out.replace(/\{(\d)\}/g, (_, n) => args[+n] ?? '');
  }
  return null;
}

// Übersetzt einen Text (unverändert, wenn nichts passt oder Deutsch eingestellt ist)
export function tr(s, depth = 0) {
  if (lang !== 'en' || typeof s !== 'string' || !s || !HAS_WORD.test(s)) return s;
  let r = trExact(s);
  if (r !== null) return r;
  const lead = s.match(/^\s*/)[0], trail = s.match(/\s*$/)[0], core = s.trim();
  r = trTemplate(core, depth);
  if (r !== null) return lead + r + trail;
  // Namen mit laufender Nummer („Adaptiv 2“)
  const mn = /^(.+?) (\d+)$/.exec(core);
  if (mn) { const b = trExact(mn[1]); if (b !== null) return lead + b + ' ' + mn[2] + trail; }
  // Werkzeugnummer vorne („T3  Schaftfräser Ø6“)
  const mt = /^(T\d+\s+)(.+)$/s.exec(core);
  if (mt) { const q = tr(mt[2], depth + 1); if (q !== mt[2]) return lead + mt[1] + q + trail; }
  if (depth < 4 && core.length < 600 && !core.includes('\n')) {
    // mehrere Sätze hintereinander (z. B. zusammengefügte Warnungen), dann Teile mit „ – “
    for (const sep of [/(?<=[.!?])\s+/, / – /]) {
      const parts = core.split(sep);
      if (parts.length < 2) continue;
      let changed = false;
      const out = parts.map(p => { const q = tr(p, depth + 1); if (q !== p) changed = true; return q; });
      if (changed) return lead + out.join(sep.source === ' – ' ? ' – ' : ' ') + trail;
    }
  }
  return s;
}
// Vorlage mit Werten füllen: t('Bahn {0}/{1}', 3, 9)
export function t(key, ...a) { const k = lang === 'en' && EN[key] !== undefined ? EN[key] : key; return k.replace(/\{(\d)\}/g, (_, n) => a[+n] ?? ''); }

// --- DOM
const done = new WeakMap();   // Knoten → zuletzt gesetzter Text (verhindert Schleifen)
function skipNode(n) {
  for (let e = n.parentElement; e; e = e.parentElement) {
    if (SKIP.has(e.tagName) || e.getAttribute?.('translate') === 'no') return true;
  }
  return false;
}
function trText(n) {
  const v = n.nodeValue;
  if (!v || done.get(n) === v || !HAS_WORD.test(v)) return;
  if (skipNode(n)) return;
  const r = tr(v);
  done.set(n, r);
  if (r !== v) n.nodeValue = r;
}
const ATTRS = ['title', 'placeholder', 'aria-label'];
function trAttrs(el) {
  for (const a of ATTRS) {
    const v = el.getAttribute(a);
    if (!v || !HAS_WORD.test(v)) continue;
    const r = tr(v);
    if (r !== v) el.setAttribute(a, r);
  }
}
export function translateTree(root) {
  if (lang !== 'en' || !root) return;
  if (root.nodeType === 3) { trText(root); return; }
  if (root.nodeType !== 1 && root.nodeType !== 11) return;
  if (root.nodeType === 1) { if (SKIP.has(root.tagName) && root.tagName !== 'INPUT') return; trAttrs(root); }
  const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  let n;
  while ((n = w.nextNode())) {
    if (n.nodeType === 3) trText(n);
    else trAttrs(n);
  }
}

let observer = null;
export function initI18n(l) {
  lang = l === 'en' ? 'en' : 'de';
  document.documentElement.lang = lang;
  if (lang !== 'en') return;
  build();
  // Code im Rechenkern (Werkzeugnamen, Meldungen) formatiert Zahlen mit diesem Trenner
  globalThis.FW_DEC = '.';
  const _confirm = window.confirm.bind(window), _alert = window.alert.bind(window);
  window.confirm = (m) => _confirm(tr(String(m)));
  window.alert = (m) => _alert(tr(String(m)));
  translateTree(document.body);
  document.title = tr(document.title);
  observer = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'childList') m.addedNodes.forEach(translateTree);
      else if (m.type === 'characterData') trText(m.target);
      else if (m.type === 'attributes') { const v = m.target.getAttribute(m.attributeName); if (v && HAS_WORD.test(v)) { const r = tr(v); if (r !== v) m.target.setAttribute(m.attributeName, r); } }
    }
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}
