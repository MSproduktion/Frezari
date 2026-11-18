// Für „npm run test:schnell“: welche Testgruppen betrifft eine Änderung?
// Nach jeder bestandenen Gruppe wird gemerkt, was sie benutzt hat (node_modules/.cache/frezari-tests/stand.json):
//  - Rechenkern-Tests („fein“): welche Funktionen in src/ sie wirklich aufgerufen haben, je Funktion ein Fingerabdruck
//    ihres eigenen Textes (ohne Kommentare, Leerzeichen und eingebettete Unterfunktionen) + der Datei-Rest außerhalb
//    der Funktionen. Ändert sich nur eine Funktion, die der Test nie aufruft, wird er übersprungen.
//  - Oberflächen-Tests („datei“): ganze Dateien – ihr Testskript, electron/, index.html, src/ui, src/worker.
//    Änderungen am Rechenkern decken die Rechenkern-Tests und der Rauchtest ab; vor dem Committen trotzdem „npm test“.
//  - Tests mit Hilfs-Workern (Rechner-Pool) und alles ohne Aufzeichnung: ganze Dateien.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const STAND = path.join(root, 'node_modules', '.cache', 'frezari-tests', 'stand.json');
export const HOOK = path.join(root, 'tests', 'abdeckung-hook.mjs');
const sha = (t) => crypto.createHash('sha1').update(t).digest('base64').slice(0, 16);
let acorn = null;
try { acorn = createRequire(import.meta.url)('internal/deps/acorn/acorn/dist/acorn'); } catch { /* nur mit --expose-internals */ }
export const fein = !!acorn;

export function ladeStand() { try { return JSON.parse(fs.readFileSync(STAND, 'utf8')); } catch { return { gruppen: {} }; } }
export function speichereStand(st) { fs.mkdirSync(path.dirname(STAND), { recursive: true }); fs.writeFileSync(STAND + '.tmp', JSON.stringify(st)); fs.renameSync(STAND + '.tmp', STAND); }

const lies = (rel) => { try { return fs.readFileSync(path.join(root, rel)); } catch { return null; } };
export const dateiHash = (rel) => { const b = lies(rel); return b ? sha(b) : '-'; };

// ---- Funktionen einer Datei: Schlüssel (Name samt umgebenden Funktionen) → Fingerabdruck ----
const FN = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const strukturCache = new Map();
export function struktur(text) {
  if (!acorn) return null;
  const k = sha(text);
  if (strukturCache.has(k)) return strukturCache.get(k);
  let ast; const comments = [];
  try { ast = acorn.parse(text, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true, onComment: (b, t, s, e) => comments.push([s, e]) }); }
  catch { strukturCache.set(k, null); return null; }
  const top = { key: '', s: 0, e: text.length, cut: [], kids: new Map() };
  const fns = [];
  const nameOf = (n, par) => {
    if (n.id && n.id.name) return n.id.name;
    if (!par) return '';
    if (par.type === 'VariableDeclarator' && par.init === n && par.id.type === 'Identifier') return par.id.name;
    if ((par.type === 'Property' || par.type === 'MethodDefinition' || par.type === 'PropertyDefinition') && par.value === n) return par.key.name || String(par.key.value ?? '');
    if (par.type === 'AssignmentExpression' && par.right === n) return text.slice(par.left.start, par.left.end);
    return '';
  };
  // Bereich, der beim Eltern-Text wegfällt: ganze Deklaration (eine neue Hilfsfunktion ändert den Rest nicht)
  const cutOf = (n, chain) => {
    const [p1, p2, p3] = chain;
    if (n.type === 'FunctionDeclaration') return /^Export/.test(p1?.type) ? p1 : n;
    if (p1?.type === 'VariableDeclarator' && p2?.type === 'VariableDeclaration' && p2.declarations.length === 1) return /^Export/.test(p3?.type) ? p3 : p2;
    if ((p1?.type === 'Property' || p1?.type === 'MethodDefinition' || p1?.type === 'PropertyDefinition') && p1.value === n) return p1;
    return n;
  };
  const walk = (n, chain, cur) => {
    if (!n || typeof n.type !== 'string') return;
    if (FN.has(n.type)) {
      const nm = nameOf(n, chain[0]), cnt = cur.kids.get(nm) || 0; cur.kids.set(nm, cnt + 1);
      const c = cutOf(n, chain);
      cur.cut.push([c.start, c.end]);
      const rec = { key: (cur.key ? cur.key + '>' : '') + nm + '#' + cnt, s: n.start, e: n.end, cut: [], kids: new Map() };
      fns.push(rec); cur = rec;
    }
    const ch = [n, ...chain.slice(0, 3)];
    for (const key in n) {
      if (key === 'start' || key === 'end' || key === 'type') continue;
      const v = n[key];
      if (Array.isArray(v)) { for (const x of v) if (x && typeof x.type === 'string') walk(x, ch, cur); }
      else if (v && typeof v.type === 'string') walk(v, ch, cur);
    }
  };
  walk(ast, [], top);
  const own = (r) => {
    const cuts = [...r.cut, ...comments.filter(([s, e]) => s >= r.s && e <= r.e)].sort((a, b) => a[0] - b[0]);
    let out = '', p = r.s;
    for (const [s, e] of cuts) { if (s < p) { p = Math.max(p, e); continue; } out += text.slice(p, s); p = e; }
    out += text.slice(p, r.e);
    return sha(out.replace(/\s+/g, ''));
  };
  const res = { top: own(top), fn: {}, ende: new Map() };
  for (const r of fns) { res.fn[r.key] = own(r); if (!res.ende.has(r.e)) res.ende.set(r.e, []); res.ende.get(r.e).push(r); }
  strukturCache.set(k, res);
  return res;
}

// aufgerufene Bereiche (V8: Anfang, Ende) → Schlüssel; V8 beginnt bei Methoden am Namen, daher über das Ende zuordnen
function aufgerufen(st, ranges) {
  const keys = new Set();
  for (const [s, e] of ranges) {
    const c = st.ende.get(e); if (!c) continue;   // Datei als Ganzes / Modulrahmen
    let best = c[0]; for (const r of c) if (Math.abs(r.s - s) < Math.abs(best.s - s)) best = r;
    keys.add(best.key);
  }
  return keys;
}

// ---- statische Abhängigkeiten: Pfade in Anführungszeichen, die auf Dateien im Projekt zeigen ----
export function abhaengig(starts, { ohneKern = false } = {}) {
  const seen = new Set(), todo = [...starts];
  while (todo.length) {
    const rel = todo.pop();
    if (seen.has(rel)) continue;
    const b = lies(rel); if (!b) continue;
    seen.add(rel);
    if (!/\.(m?js|cjs|html)$/.test(rel)) continue;
    const t = b.toString('utf8'), dir = path.dirname(path.join(root, rel));
    const re = /['"`](\.{1,2}\/[^'"`\s$]+|(?:src|tests|electron)\/[^'"`\s$]+\.\w+|index\.html)['"`]|(?:src|href)="([^"]+)"/g;
    for (let m; (m = re.exec(t));) {
      const p = m[1] || m[2];
      if (!p || /^(https?:|data:|#)/.test(p)) continue;
      for (const base of [dir, root]) {
        const abs = path.resolve(base, p.split(/[?#]/)[0]), r = path.relative(root, abs).split(path.sep).join('/');
        if (r.startsWith('..') || r.startsWith('node_modules')) continue;
        if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) continue;
        if (ohneKern && r.startsWith('src/core/')) break;
        todo.push(r); break;
      }
    }
  }
  return [...seen].sort();
}

// Gruppe beschreiben: Testdatei, Art
export function gruppenArt(cmd, args, env) {
  if (env.FW_TEST) return { test: env.FW_TEST, ui: true };
  const test = args.find(a => /^tests\//.test(a));
  return { test, ui: false };
}
function uiStarts(test) { return [test, 'electron/main.cjs', 'electron/preload.cjs', 'electron/usb.cjs', 'index.html']; }

// Aufzeichnung nach einer bestandenen Gruppe. snap = Dateitexte bei Gruppenstart (src/), covDir = Abdeckung der Prozesse
export function aufzeichnen(name, g, sek, snap, covDir) {
  const rec = { zeit: Date.now(), sek: Math.round(sek), dateien: {} };
  const rauch = /ui-smoke/.test(g.test || '');
  if (g.ui) {
    for (const r of abhaengig(uiStarts(g.test), { ohneKern: !rauch })) rec.dateien[r] = { h: dateiHash(r) };
    if (rauch) for (const f of fs.readdirSync(path.join(root, 'src/core'))) { const r = 'src/core/' + f; rec.dateien[r] = { h: dateiHash(r) }; }
    return rec;
  }
  const stat = abhaengig([g.test]);
  const grob = stat.includes('tests/nodepool.js') || !acorn;
  for (const r of stat) rec.dateien[r] = { h: dateiHash(r) };
  if (grob || !covDir) return rec;
  // Abdeckung zusammenführen
  const ran = {};
  let any = false;
  for (const f of fs.existsSync(covDir) ? fs.readdirSync(covDir) : []) {
    try { const d = JSON.parse(fs.readFileSync(path.join(covDir, f), 'utf8')); any = true; for (const k in d) (ran[k] || (ran[k] = [])).push(...d[k]); } catch { /* */ }
  }
  if (!any) return rec;   // keine Aufzeichnung → ganze Dateien
  for (const rel in rec.dateien) if (rel.startsWith('src/') && /\.m?js$/.test(rel) && !ran[rel]) delete rec.dateien[rel];   // gar nicht geladen
  for (const rel in ran) {
    const t = snap.get(rel); if (t === undefined) continue;
    if (dateiHash(rel) !== sha(t)) return null;   // während des Tests geändert → nicht merken
    const st = struktur(t);
    if (!st) { rec.dateien[rel] = { h: sha(t) }; continue; }
    const fn = {};
    for (const k of aufgerufen(st, ran[rel])) fn[k] = st.fn[k];
    rec.dateien[rel] = { h: sha(t), top: st.top, fn };
  }
  return rec;
}

export function snapshotSrc() {
  const m = new Map();
  const go = (d) => { for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) { const r = d + '/' + e.name; if (e.isDirectory()) go(r); else if (/\.m?js$/.test(e.name)) m.set(r, fs.readFileSync(path.join(root, r), 'utf8')); } };
  go('src');
  return m;
}

// Muss die Gruppe laufen? Gibt null (nein) oder einen kurzen Grund zurück.
export function grund(rec) {
  if (!rec) return 'noch nicht aufgezeichnet';
  const why = [];
  for (const rel in rec.dateien) {
    const d = rec.dateien[rel], h = dateiHash(rel);
    if (h === d.h) continue;
    if (!d.fn) { why.push(rel.replace(/^.*\//, '')); continue; }
    const t = lies(rel), st = t && struktur(t.toString('utf8'));
    if (!st) { why.push(rel.replace(/^.*\//, '')); continue; }
    if (st.top !== d.top) { why.push(rel.replace(/^.*\//, '') + ' (außerhalb von Funktionen)'); continue; }
    const fns = Object.keys(d.fn).filter(k => st.fn[k] !== d.fn[k]);
    if (fns.length) why.push(rel.replace(/^.*\//, '') + ': ' + fns.slice(0, 3).map(k => k.split('>').pop().replace(/#\d+$/, '') || '(ohne Namen)').join(', ') + (fns.length > 3 ? ' …' : ''));
  }
  return why.length ? why.slice(0, 4).join('; ') + (why.length > 4 ? ' …' : '') : null;
}
