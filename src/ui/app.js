// Frezari – Oberfläche
import { Viewer, PATH_COLORS, moveShape } from './viewer.js';
import { OP_TABS, getKey, setKey, BODY_UI, TOOL_UI } from './fields.js';
import { guideStart, guideStop, guideActive, guideTab, guideDecorate } from './guide.js';
import { holeThrough } from '../core/ops2.js';
import { ICON, toolSvg } from './icons.js';
import { openToolLibrary, openPostDialog, openAbout, openSettings, refreshPosts, numInput } from './dialogs.js';
import { openAutoPlan } from './autoplan-ui.js';
import { SimPlayer } from './sim.js';
import { ViewCube } from './viewcube.js';
import { startTour, tourApi, askLanguage } from './tour.js';
import { diagram, hasDiagram } from './diagrams.js';
import { attachToolbarHelp } from './tbhelp.js';
import { SETTINGS, loadSettings, onSettings, isLight, applyPanels, storeSettings, PANEL_LIMITS, TB_ICON } from './settings.js';
import { openBlankDialog } from './blankdlg.js';
import { initI18n, tr, decStr, parseNum, locale } from './i18n.js';
import { defaultLibrary, defaultTool, suggestCutting, MATERIALS, TOOL_TYPES, autoName, toolProfile, spotSize, SPOT_TOOLS } from '../core/tools.js';
import { defaultOp, OP_TYPES, linkFeedFor, safeHeight, heights as opHeights, LOAD_TYPES, FIN_FEED_TYPES, cornerOf } from '../core/ops.js';
import { coneOf, chamferPlan, edgeSelection, onEdge, edgeMid } from '../core/chamfer.js';
import { contourEdges, edgeDistXY } from '../core/edges.js';
import { nestDepth, nestMesh, nestPlace, nestTile, NEST_DEFAULTS } from '../core/nest.js';
import { CUTS, CUT_KEYS, cutSetOf, cutSetText, loadCutSets, toolCut, setToolCut } from './cutsets.js';
import { toOBJ, toSTL } from '../core/meshexport.js';
import { parseSTL, parseOBJ, fromOcct, computeFaceGroups, meshBounds, transformMesh } from '../core/importers.js';
import { parseDAE } from './collada.js';
import { MOVE, MOVE_NAMES, STRIDE } from '../core/toolpath.js';
import { demoPart, toBinarySTL, holePlate } from '../core/testparts.js';
import { BUILTIN_POSTS } from '../core/posts.js';
import { findHoles, suggestThread, METRIC_COARSE } from '../core/holes.js';
import { silhouetteShapes, pointInRegion, filterSides } from '../core/region.js';
import { anchorXY } from '../core/blank.js';
import { lineIntersect } from '../core/snapgeo.js';
import { measureEntities, entityInfo } from '../core/measure.js';
import { makeSolid, solidContains } from '../core/stocksim.js';
import { profiles, arrangePitch, gapForPitch, flipped, flipShiftXY } from '../core/arrange.js';
import { supportMesh, supportAt, autoSupports } from '../core/supports.js';
import { holderMesh, planarFace, holeAt, holeCenters } from '../core/holder.js';
import { originGrid, offsetLabels, anchorSide, ANCHOR_NAMES, OFFSET_TIP, GRID_TIP } from './origin.js';
import { Grid, rasterizeMesh } from '../core/grid.js';
import { defaultRotary, defaultRotOp, isRotType, REGION_TYPES } from '../core/rotjob.js';
import { axisBasis, faceAxis, fitCircle2 } from '../core/rotary.js';
import { threadPlan, threadRange, threadForm, axialFaceFromTris, radialHoleFromTris, edgeNear, regionRange, regSelOf, faceXRange } from '../core/rotthread.js';
import { findRadialHoles, manualHole, fixHoleOpening, sameHoleLine } from '../core/rotholes.js';
import { chipThin } from '../core/rotadaptive.js';
import { rotOn, toPartFrame, RotSimPlayer } from './rotary-ui.js';
import { readSketch, sketchImportDialog, sketchPathsFor } from './sketch-ui.js';
import { watchErrors, logError, openBugReport, checkLastCrash } from './bugreport.js';
import { startupUpdateCheck, manualUpdateCheck } from './update.js';

const $ = (s, r = document) => r.querySelector(s);
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  return e;
};
export { h, $ };

// ---------------------------------------------------------------------------
// Zustand
export const S = {
  project: null,
  nestOn: false, nestBack: null, nestKey: null, partKey: null, nestDep: null,   // Negativ-Aufnahme aktiv / Teil-Stand / Fingerabdrücke
  sel: { kind: 'setup' },
  results: new Map(),
  resultCache: new Map(),
  library: [],
  setupVer: 0,
  gridInfo: null,
  worker: null,
  workerReady: null,
  computing: null,
  queue: [],
  tab: 'tool',
  verify: null,
  dirty: false,
  pickMode: null,
  posts: [...BUILTIN_POSTS],
  sideKeys: [],      // je Seite: Grundlage der gemerkten Bahnen beim Verlassen (gleich -> Bahnen gelten weiter)
  startStock: null,  // Seite 2: Rohteil nach Seite 1 (gewendet) für die Simulation
};
let viewer, sim, viewCube, simCtx;
let jobSeq = 1;

// ---------------------------------------------------------------------------
// Gemerkte Einstellungen: Beim Speichern eines Projekts merkt sich Frezari je Operationsart den Fräser und alle
// Werte (Schnittwerte, Zustellungen, Aufmaß, Schlichten …) sowie Werkstoff und Maschine. Neue Operationen – auch in
// neuen Projekten – übernehmen sie. Ein „Fingerabdruck“ des Fräsers (Maße, Schnittwerte) sichert ab: Wurde der Fräser
// in der Bibliothek geändert oder ist er neu, gelten wieder die Standardwerte. Modellbezogenes (gezeichnete Bereiche,
// Bohrungen, feste Z-Werte) wird nicht gemerkt.
let MEM = { last: {}, byTool: {}, project: null };
const MEM_SKIP = new Set(['id', 'name', 'ver', 'visible', 'enabled', 'toolId', 'finishToolId', 'holes', 'holeData', 'top', 'bottom', 'bottomDepth', 'topDepth', 'boundary', 'edgeMode', 'edgePick', 'edgeSkip', 'contourFrom', 'edgeSel', 'body', 'ignoreStock',
  // „Schruppen aus“ nie merken (06.12.2026): eine neue Adaptiv-Operation hatte sonst still nur geschlichtet (nur eine
  // Kontur an den Wänden), weil die zuletzt gespeicherte Operation eine Schlicht-Kopie war
  'rough']);
// Werte, die vom Fräser abhängen (beim Fräserwechsel in einer Operation)
const TOOL_KEYS = ['rpm', 'feed', 'plunge', 'rampFeed', 'linkFeed', 'optimalLoad', 'stepdown', 'helixDiameter', 'helixMinDiameter', 'rampAngle', 'stepover', 'peck', 'passStepover', 'leadRadius', 'finishStepdown', 'finishStepover'];
export function toolSig(t) { return t ? JSON.stringify([t.type, t.diameter, t.fluteLength, t.cornerRadius, t.tipDiameter, t.angle, t.taper, t.shankDiameter, t.stickout, t.flutes, t.rpm, t.feed, t.plunge, t.ramp]) : ''; }
function memSnapshot(op) {
  const v = {};
  for (const [k, x] of Object.entries(op)) if (!MEM_SKIP.has(k) && x !== undefined) v[k] = JSON.parse(JSON.stringify(x));
  if (['value', 'stockTop', 'modelTop'].includes(v.topMode)) delete v.topMode;
  if (['value', 'stockTop', 'modelTop'].includes(v.bottomMode)) delete v.bottomMode;
  const b = op.boundary || {};
  v.boundary = { containment: b.containment, offset: b.offset, inner: b.inner, outer: b.outer };
  // eigener Schlichtfräser: weder er noch seine Schnittwerte werden gemerkt (neue Operationen: Schruppfräser)
  if (op.finishToolId && op.finishToolId !== op.toolId) { v.finOwn = true; for (const k of ['finishRpm', 'finishFeed', 'finishPlunge', 'finishRampFeed', 'finishStepover']) delete v[k]; }
  return v;
}
function rememberProject(p) {
  for (const op of p.ops) {
    const t = getTool(op.toolId); if (!t) continue;
    const e = { toolId: t.id, sig: toolSig(t), vals: memSnapshot(op), finishSig: op.finishToolId ? toolSig(getTool(op.finishToolId)) : '' };
    MEM.last[op.type] = e; MEM.byTool[op.type + '|' + t.id] = e;
  }
  MEM.project = { material: p.material, cutSet: p.cutSet || null, post: JSON.parse(JSON.stringify(p.post || {})), origin: p.origin };
  window.fw?.storeSet('gemerkt', MEM);
}
function memFor(type, tool) { const e = tool && MEM.byTool[type + '|' + tool.id]; return e && e.sig === toolSig(tool) ? e : null; }
// Schlichtfräser wird nie gemerkt (Nutzerwunsch 02.12.2026, Sicherheit): neue Operationen schlichten immer mit dem
// Schruppfräser; ein eigener Schlichtfräser wird bewusst in der Operation gewählt. Kamen die gemerkten Schlicht-
// Schnittwerte von einem eigenen Schlichtfräser, gelten sie nicht – dann aus dem Schruppfräser.
const FIN_CUT_KEYS = ['finishRpm', 'finishFeed', 'finishPlunge', 'finishRampFeed', 'finishStepover'];
function memApply(op, e, keys = null) {
  const v = e.vals, ownFin = !!(v.finOwn || (v.finishToolId && v.finishToolId !== e.toolId));
  for (const [k, x] of Object.entries(v)) {
    if (keys && !keys.includes(k)) continue;
    if (k === 'finishToolId' || k === 'finOwn' || (ownFin && FIN_CUT_KEYS.includes(k))) continue;
    if (k === 'rough') continue;   // nie übernehmen – ältere Ablagen (vor 06.12.2026) enthalten es noch
    if (k === 'boundary') { Object.assign(op.boundary, Object.fromEntries(Object.entries(x).filter(([, y]) => y !== undefined))); continue; }
    op[k] = JSON.parse(JSON.stringify(x));
  }
  if (ownFin && (!keys || keys.some(k => FIN_CUT_KEYS.includes(k)))) setFinishCutting(op);
}

function newProject() {
  const p = {
    name: 'Neues Projekt', file: null,
    model: null,
    stock: { mode: 'offset', offX: 2, offY: 2, offTop: 1, offBottom: 0, sizeX: 100, sizeY: 60, sizeZ: 20, diameter: 60, height: 20, dx: 0, dy: 0, dz: 0, rot: 0 },
    origin: MEM.project?.origin || 'top-fl', originOffset: [0, 0, 0], originEdge: [0, 0, 0], originPick: null, originPickZ: 'pick', originStock: null,
    sides: null, side: 0, rotary: null, holderD: 16,
    accuracy: SETTINGS.defaultAccuracy || 'auto', material: MEM.project?.material || 'alu', cutSet: MEM.project?.cutSet || null,
    ops: [],
    post: MEM.project?.post ? Object.assign(JSON.parse(JSON.stringify(MEM.project.post)), { programName: 'Programm' }) : { id: 'carvera-air', props: {}, programName: 'Programm' },
    tools: [],
  };
  fixCutSet(p);
  return p;
}

// ---------------------------------------------------------------------------
// Hilfen
// Meldung oben rechts im Bild. Lange Texte erst zweizeilig, „mehr“ klappt sie ganz auf (dann bleibt sie stehen, bis
// sie mit × geschlossen wird); solange die Maus darauf ist, verschwindet sie nicht.
export function toast(msg, kind = '', ms = 4000, action = null) {
  if (/\berr\b/.test(kind)) logError(typeof msg === 'string' ? msg : msg?.textContent);   // für „Fehler melden“ (Protokoll)
  else if (/\bwarn\b/.test(kind)) logError(tr('Hinweis') + ': ' + (typeof msg === 'string' ? msg : msg?.textContent || ''));
  const tt = h('div', { class: 'tt' }, msg);
  const close = h('button', { class: 'tb', title: 'Schließen', onclick: () => t.remove() }, '×');
  const more = h('button', { class: 'tb', hidden: true, title: 'Ganze Meldung lesen', onclick: () => { const open = !t.classList.contains('open'); t.classList.toggle('open', open); t.classList.toggle('short', !open); more.textContent = tr(open ? 'weniger' : 'mehr'); if (open) clearTimeout(timer); else arm(); } }, tr('mehr'));
  const t = h('div', { class: 'tmsg short ' + kind }, tt, more, ...(action ? [action] : []), close);
  $('#toast').append(t);
  if (tt.scrollHeight > tt.clientHeight + 2) more.hidden = false;
  let timer = 0;
  const arm = (d = ms) => { clearTimeout(timer); timer = setTimeout(() => { if (!t.matches(':hover') && !t.classList.contains('open')) t.remove(); else arm(1500); }, d); };
  arm();
  return t;
}
const toastMsg = (...a) => toast(...a);
// Gespeichert: Meldung mit Pfad; liegt die Datei auf einem USB-Stick, gleich mit Knopf zum Auswerfen
export async function savedToast(path, msg = tr('Gespeichert') + ': ' + path) {
  if (!path) return;
  const u = window.fw?.usbOf ? await window.fw.usbOf(path).catch(() => null) : null;
  if (!u) { toast(msg, 'ok', 6000); return; }
  usbPopup(u, path);
}
// Großes Fenster rechts unten (über allem, auch über dem NC-Code-Fenster): Datei liegt auf dem USB-Stick → Auswerfen.
// Bleibt stehen, bis ausgeworfen oder mit × geschlossen; ein neues ersetzt das alte.
function usbPopup(u, path) {
  document.getElementById('usbpop')?.remove();
  const usbIcon = '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v15"/><circle cx="12" cy="19.5" r="2.5"/><path d="M12 13l-5-3V7"/><rect x="5.5" y="4.5" width="3" height="3"/><path d="M12 11l5-3V6"/><circle cx="17" cy="5" r="1.4"/></svg>';
  const ico = h('div', { class: 'ui-ico' }); ico.innerHTML = usbIcon;
  const title = h('div', { class: 'ui-title' }, tr('Gespeichert auf USB-Stick „{0}“').replace('{0}', u.label));
  const text = h('div', { class: 'ui-text' }, path.split(/[\\/]/).pop());
  const btn = h('button', { class: 'btn primary ui-btn', id: 'usb-eject', title: tr('Alles fertig auf den Stick schreiben und auswerfen – danach kann er abgezogen werden.'), onclick: async () => {
    btn.disabled = true; btn.textContent = tr('wird ausgeworfen …');
    const r = await window.fw.usbEject(u.mount).catch(e => ({ ok: false, msg: String(e?.message || e) }));
    if (r.ok) {
      pop.classList.add('done'); title.textContent = tr('USB-Stick „{0}“ ausgeworfen').replace('{0}', u.label);
      text.textContent = tr('Du kannst ihn jetzt abziehen.'); btn.remove();
      setTimeout(() => pop.remove(), 8000);
    } else {
      pop.classList.add('warn'); text.textContent = tr(r.msg || 'Auswerfen hat nicht geklappt.');
      btn.disabled = false; btn.textContent = tr('Noch einmal versuchen');
    }
  } }, tr('USB-Stick auswerfen'));
  const close = h('button', { class: 'ui-close', title: tr('Schließen'), onclick: () => pop.remove() }, '×');
  const pop = h('div', { id: 'usbpop', class: 'usbpop' }, ico, h('div', { class: 'ui-body' }, title, text, btn), close);
  document.body.append(pop);
}
export function status(text) { $('#statustext').textContent = text; }
function progress(f) {
  const p = $('#progress');
  if (f === null) { p.classList.remove('on'); return; }
  p.classList.add('on'); $('#progressbar').style.width = Math.round(f * 100) + '%';
}
export const fmt = (v, d = 2) => (Math.round(v * 10 ** d) / 10 ** d).toLocaleString(locale(), { maximumFractionDigits: d });
function fmtTime(min) { if (!isFinite(min)) return '–'; const m = Math.floor(min), s = Math.round((min - m) * 60); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m}:${String(s).padStart(2, '0')} min`; }
export { fmtTime };
function markDirty() { S.dirty = true; updateTitle(); pushHistory(); }

// ---------------------------------------------------------------------------
// Verlauf (Rückgängig / Wiederholen)
// Ein Eintrag = der ganze Projektstand (alle Aufspannungen, Negativ-Aufnahme, 4-Achs, Bibliothek …) in gespeicherter Form,
// unabhängig davon, welche Aufspannung gerade offen ist, dazu die Ansicht, in der die Änderung gemacht wurde, und das
// Modell (nur als Verweis, das Netz wird nicht kopiert). Rückgängig zeigt die Ansicht der zurückgenommenen Änderung.
const HIST = { stack: [], idx: -1, lock: false, max: 200 };
function histState() {
  const p = S.project, b = S.nestOn ? S.nestBack : null;
  const part = b ? Object.assign({ ops: b.ops, stock: b.stock, model: b.model }, b.origin) : p;
  const act = { ops: part.ops, ...originOf(part) };
  if (!p.sides || p.side === 0) { act.stock = part.stock; act.modelRot = part.model ? part.model.rot : null; }
  else { const sd = p.sides[p.side] || {}; act.turn = sideTurn(sd); if (sd.name) act.name = sd.name; if (sd.stockSrc) act.stockSrc = sd.stockSrc; }
  const sides = p.sides ? p.sides.map((d, i) => (i === p.side ? act : d)) : [act];
  const nest = p.nest ? (b ? Object.assign({}, p.nest, { ops: p.ops }, originOf(p)) : p.nest) : null;
  return JSON.stringify({ name: p.name, accuracy: p.accuracy, material: p.material, cutSet: p.cutSet || null, post: p.post, library: S.library,
    supports: p.supports || null, mods: p.mods || [], copies: p.copies || null, rotary: p.rotary || null, holderD: p.holderD ?? null,
    model: part.model ? { scale: part.model.scale, stretch: part.model.stretch || null } : null, multi: !!p.sides, sides, nest });
}
// Vergleich ohne leere Listen und Objekte: die legt die Oberfläche teils erst beim Anzeigen an (z. B. Ausschluss-Flächen,
// Einstellungen je Maschine) – das ist keine Änderung
// (dazu: Schlüssel sortiert und null wie „fehlt“ – gleicher Stand, nur anders aufgeschrieben)
function histNorm(v) {
  if (v === null || v === undefined) return undefined;
  if (typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.length ? v.map(x => histNorm(x) ?? null) : undefined;
  const o = {}; for (const k of Object.keys(v).sort()) { const n = histNorm(v[k]); if (n !== undefined) o[k] = n; }
  return Object.keys(o).length ? o : undefined;
}
const histKey = (s) => JSON.stringify(histNorm(JSON.parse(s)) ?? null);
const histView = () => ({ side: S.project.side || 0, nest: !!S.nestOn });
const histModel = () => (S.nestOn ? S.nestBack.model : S.project.model) || null;
function pushHistory() {
  if (HIST.lock || !S.project) return;
  const s = histState(), top = HIST.stack[HIST.idx];
  if (top && top.model === histModel() && (top.s === s || top.k === histKey(s))) return;
  HIST.stack.length = HIST.idx + 1;
  HIST.stack.push({ s, k: histKey(s), view: histView(), model: histModel() });
  if (HIST.stack.length > HIST.max) HIST.stack.shift();
  HIST.idx = HIST.stack.length - 1;
  updateUndoButtons();
}
export function resetHistory() { HIST.stack = []; HIST.idx = -1; pushHistory(); }
function updateUndoButtons() {
  const u = document.getElementById('tb-undo'), r = document.getElementById('tb-redo');
  if (u) u.disabled = HIST.idx <= 0;
  if (r) r.disabled = HIST.idx >= HIST.stack.length - 1;
}
// Stand e in der Ansicht view herstellen. Gleiche Ansicht und gleicher Aufbau (Aufspannungen, Aufnahme, Modell): nur
// die Felder tauschen (Bild und passende Bahnen bleiben); sonst wie beim Laden einer Datei neu aufbauen.
function restoreSnapshot(e, view) {
  HIST.lock = true;
  try {
    const d = JSON.parse(e.s), p = S.project;
    const n = d.multi ? d.sides.length : 1, side = Math.min(view.side, n - 1), nest = view.nest && !!d.nest;
    const J = (o) => JSON.stringify(histNorm(o) ?? null);
    let light = side === (p.side || 0) && nest === !!S.nestOn && d.multi === !!p.sides && n === (p.sides ? p.sides.length : 1) && !!d.nest === !!p.nest && e.model === histModel();
    if (light) {
      const cur = JSON.parse(histState());
      for (let i = 0; i < n && light; i++) if (i !== side || nest) light = J(cur.sides[i]) === J(d.sides[i]);
      if (light && !nest) light = J(cur.nest) === J(d.nest);
      if (light && nest) light = J(cur.model) === J(d.model);
    }
    if (light) restoreLight(d, side, nest); else restoreHeavy(d, side, nest, e.model);
    if (S.sel.kind === 'op' && !p.ops.find(o => o.id === S.sel.id)) S.sel = { kind: 'setup' };
    if (S.sel.kind === 'mod' && !modOf(S.sel.id)) S.sel = { kind: 'setup' };
    S.dirty = true; updateTitle();
    refreshTree(); renderProps(); updateOverlay(); applyPathHighlight();
  } finally { HIST.lock = false; }
  updateUndoButtons();
}
function restoreLight(d, side, nest) {
  const p = S.project, a = d.sides[side];
  // Felder der offenen Ansicht (Aufspannung k > 1: Rohteil und Lage folgen aus Aufspannung 1 und der Drehung)
  let f;
  if (nest) f = Object.assign({ ops: d.nest.ops, stock: p.stock, model: { rot: p.model.rot, scale: p.model.scale } }, originOf(d.nest));
  else if (side === 0) f = Object.assign({ ops: a.ops, stock: a.stock, model: p.model && { rot: a.modelRot, scale: d.model.scale, stretch: d.model.stretch || null } }, originOf(a));
  else {
    const sd = p.sides[side];
    sd.turn = sideTurn(a); delete sd.flip;
    if (a.name) sd.name = a.name; else delete sd.name;
    if (a.stockSrc) sd.stockSrc = a.stockSrc; else delete sd.stockSrc;
    const g = deriveSide(p.sides[0], sd.turn);
    f = Object.assign({ ops: a.ops, stock: sideStockFor(side, g.stock), model: { rot: g.rot, scale: d.model.scale, stretch: d.model.stretch || null } }, originOf(a));
  }
  const cg = (c) => c?.on && c.mode === 'model' ? [c.nx, c.ny, c.gapX, c.gapY, c.flip || 'none', +c.flipShift || 0] : null;   // nur das Modell kopiert: Geometrie
  const geo = (o) => JSON.stringify([o.stock, o.accuracy, o.model && [o.model.rot, o.model.scale, o.model.stretch || null], o.supports || null, o.rotary || null, cg(o.copies)]);
  let geoChanged = geo({ stock: p.stock, accuracy: p.accuracy, model: p.model, supports: p.supports, rotary: p.rotary, copies: p.copies }) !== geo({ stock: f.stock, accuracy: d.accuracy, model: f.model, supports: d.supports, rotary: d.rotary, copies: d.copies });
  const modeChanged = rotOn(p) !== !!d.rotary?.on;
  const orgChanged = JSON.stringify(originOf(p)) !== JSON.stringify(originOf(f));
  const modsDiff = JSON.stringify(p.mods || []) !== JSON.stringify(d.mods || []);
  const nestCfg = nest && JSON.stringify(p.nest.cfg) !== JSON.stringify(d.nest.cfg);
  if (modeChanged && (S.computing || S.queue.length || S.verifyJob)) cancelCompute();
  Object.assign(p, { name: d.name, ops: f.ops, stock: f.stock, accuracy: d.accuracy, material: d.material, cutSet: d.cutSet || null, post: d.post, supports: d.supports || null, mods: d.mods || [], copies: d.copies || null, rotary: d.rotary || null }, originOf(f));
  if (d.holderD != null) p.holderD = d.holderD;
  if (nest) p.nest = d.nest;
  S.library = d.library; saveLibrary();
  if (p.model && f.model) { p.model.rot = f.model.rot; p.model.scale = f.model.scale; if (!nest && JSON.stringify(p.model.stretch || null) !== JSON.stringify(f.model.stretch || null)) setStretch(p.model, f.model.stretch); }
  if (modeChanged) {
    // 3-Achs <-> 4-Achs: wie beim Umschalten der Maschine – alle Bahnen gehören zur anderen Einrichtung
    S.results.clear(); for (const id of [...viewer.pathObjs.keys()]) viewer.removePath(id);
    S.verify = null; S.fitNext = true; viewer.setRotStock(null); viewer.setRotSim(null);
    geoChanged = true;
  } else {
    // Werkzeugwege: passende frühere Ergebnisse wiederverwenden
    for (const id of [...viewer.pathObjs.keys()]) if (!p.ops.find(o => o.id === id)) viewer.removePath(id);
    for (const op of p.ops) {
      const cur = S.results.get(op.id);
      const old = S.resultCache.get(op.id + ':' + op.ver);
      if ((!cur || cur.ver !== op.ver) && old && old.setupVer === S.setupVer) { S.results.set(op.id, old); showPath(op.id, old, { visible: op.visible !== false }); }
      viewer.setPathVisible(op.id, op.visible !== false);
    }
  }
  if (nestCfg) {
    // Einstellungen der Aufnahme: Opferblock und Tasche neu erzeugen
    const nb = nestBuild();
    if (nb.model.orig.length) { p.model = nb.model; p.stock = nb.stock; S.verify = null; }
    geoChanged = true;
  }
  if (geoChanged) { if (p.model) applyModelTransform(); modelChanged(modeChanged); } else if (orgChanged) originChanged();
  if (modsDiff) { modCache.clear(); if (!geoChanged) sendBodies(); drawHold(); }
}
function restoreHeavy(d, side, nest, model) {
  const p = S.project;
  if (S.computing || S.queue.length || S.verifyJob) cancelCompute();
  if (S.nestOn) exitNest();
  // Bahnen der verlassenen Ansicht merken (wie beim Wechsel der Aufspannung)
  leaveSetupView(p);
  for (const id of [...viewer.pathObjs.keys()]) viewer.removePath(id);
  const sameModel = p.model === model;
  const key0 = sameModel && p.model ? sideKey(p.side || 0) : null;
  if (p.sides && sameModel) S.sideKeys[p.side] = key0;
  // gemerkte Stände je Aufspannung der neuen Reihenfolge zuordnen (an den Operationen erkannt)
  const sig = (sd) => JSON.stringify((sd?.ops || []).map(o => o.id));
  const oldSig = p.sides ? p.sides.map((sd, i) => sig(i === p.side ? { ops: p.ops } : sd)) : [sig(p)];
  const oldKeys = S.sideKeys;
  S.sideKeys = sameModel ? d.sides.map((sd, j) => { const s = sig(sd); if (oldSig[j] === s) return oldKeys[j]; const i = oldSig.indexOf(s); return i >= 0 && oldSig.lastIndexOf(s) === i ? oldKeys[i] : undefined; }) : [];
  if (S.worker) S.worker.sideKeys = [];
  if (!sameModel) { S.results.clear(); modCache.clear(); }
  Object.assign(p, { name: d.name, accuracy: d.accuracy, material: d.material, cutSet: d.cutSet || null, post: d.post, supports: d.supports || null, mods: d.mods || [], copies: d.copies || null, rotary: d.rotary || null });
  if (d.holderD != null) p.holderD = d.holderD;
  S.library = d.library; saveLibrary();
  p.model = model;
  if (p.model && d.model) { p.model.scale = d.model.scale; if (JSON.stringify(p.model.stretch || null) !== JSON.stringify(d.model.stretch || null)) setStretch(p.model, d.model.stretch); }
  p.nest = d.nest;
  p.sides = d.multi ? d.sides : null; p.side = d.multi ? side : 0;
  const a = d.sides[p.side];
  p.ops = a.ops;
  for (const k of ORIGIN_KEYS) p[k] = a[k] === undefined ? null : a[k];
  normalizeOrigin(p);
  if (p.side === 0) { p.stock = a.stock; if (p.model && a.modelRot) p.model.rot = a.modelRot; }
  else { const g = deriveSide(p.sides[0], sideTurn(a)); p.stock = sideStockFor(p.side, g.stock); p.model.rot = g.rot; }
  if (p.model) applyModelTransform();
  S.verify = null; sim?.reset(); modCache.clear();
  const fresh = !!p.model && (p.sides ? S.sideKeys[p.side] === sideKey(p.side) : key0 === sideKey(0));
  modelChanged(true);
  for (const o of p.ops) {
    const r = S.results.get(o.id); if (!r) continue;
    if (fresh && r.sideFresh) r.setupVer = S.setupVer;
    if (r.moves) showPath(o.id, r, { visible: o.visible !== false });
  }
  drawHold();
  if (nest && p.nest && p.model) enterNest();
}
// vor dem Zurücknehmen den jetzigen Stand sichern: so wird auch eine Änderung zurückgenommen, die (noch) keinen
// Eintrag angelegt hat
export function undo() { pushHistory(); if (HIST.idx > 0) { const v = HIST.stack[HIST.idx].view; HIST.idx--; restoreSnapshot(HIST.stack[HIST.idx], v); status('Rückgängig.'); } }
export function redo() { pushHistory(); if (HIST.idx < HIST.stack.length - 1) { HIST.idx++; const e = HIST.stack[HIST.idx]; restoreSnapshot(e, e.view); status('Wiederholt.'); } }
export function setClean() { S.dirty = false; updateTitle(); }
function updateTitle() {
  const pn = document.getElementById('projname'); if (pn) { pn.textContent = tr(S.project.name) + (S.dirty ? ' •' : ''); pn.title = S.project.file || ''; }
  window.fw?.setTitle(`${tr(S.project.name)}${S.dirty ? ' •' : ''} – Frezari`); window.fw?.setDirty?.(S.dirty && !!S.project.model); }
export function getTool(id) { return S.library.find(t => t.id === id) || S.project.tools.find(t => t.id === id); }
export function saveLibrary() { window.fw?.storeSet('werkzeuge', S.library); }

// ---------------------------------------------------------------------------
// Rohteil / Nullpunkt / Raster
export function modelBox() {
  const m = S.project.model;
  if (!m) return null;
  return m.box || (m.box = meshBounds(m.pos));
}
export function stockBox(extra = null) {
  const mb = modelBox(); if (!mb) return null;
  return stockBoxOf(S.project.stock, mb, extra);
}
// Drehung des Rohteils in der Maschine (Grad um X, Y, Z wie beim Modell); liegendes Rundmaterial als Grundlage
const stockRotOn = (st) => Array.isArray(st.srot) && st.srot.some(a => Math.abs(+a || 0) > 1e-9);
function stockMat(st) {
  const base = st.mode === 'cyl' && st.cylAxis === 'x' ? axisMat(1, 90) : st.mode === 'cyl' && st.cylAxis === 'y' ? axisMat(0, -90) : axisMat(0, 0);
  return mmul(eulerMat(st.srot.map(a => +a || 0)), base);
}
function stockBoxOf(st, mb, extra = null) {
  // Verschiebung (alte Projekte: cx/cy)
  const dx = (+st.dx || +st.cx || 0) + (extra ? extra[0] : 0), dy = (+st.dy || +st.cy || 0) + (extra ? extra[1] : 0), dz = (+st.dz || 0) + (extra ? extra[2] : 0);
  const cx = (mb.xmin + mb.xmax) / 2 + dx, cy = (mb.ymin + mb.ymax) / 2 + dy;
  if (stockRotOn(st)) {
    // schräg/gedreht eingespannt: Körper um seine Mitte gedreht, Oberkante bleibt „über Modell-Oberkante“
    const zTop = mb.zmax + (+st.offTop || 0) + dz;
    if (st.mode === 'cyl') return makeSolid('cyl', { r: st.diameter / 2, hl: st.height / 2 }, stockMat(st), cx, cy, zTop);
    const h = st.mode === 'fixed' ? [st.sizeX / 2, st.sizeY / 2, st.sizeZ / 2]
      : [(mb.xmax - mb.xmin) / 2 + (+st.offX || 0), (mb.ymax - mb.ymin) / 2 + (+st.offY || 0), (mb.zmax - mb.zmin + (+st.offTop || 0) + (+st.offBottom || 0)) / 2];
    return makeSolid('box', { h }, stockMat(st), cx, cy, zTop);
  }
  if (st.mode === 'fixed') {
    const zmax = mb.zmax + (+st.offTop || 0) + dz;
    return { type: 'box', xmin: cx - st.sizeX / 2, xmax: cx + st.sizeX / 2, ymin: cy - st.sizeY / 2, ymax: cy + st.sizeY / 2, zmax, zmin: zmax - st.sizeZ };
  }
  if (st.mode === 'cyl') {
    const zmax = mb.zmax + (+st.offTop || 0) + dz, r = st.diameter / 2, L = st.height;
    // liegendes Rundmaterial (Achse entlang X bzw. Y): oben gewölbt, Höhe = Durchmesser, Länge = „Länge“
    if (st.cylAxis === 'x') return { type: 'cylx', cx, cy, r, zc: zmax - r, len: L, zmax, zmin: zmax - 2 * r, xmin: cx - L / 2, xmax: cx + L / 2, ymin: cy - r, ymax: cy + r };
    if (st.cylAxis === 'y') return { type: 'cyly', cx, cy, r, zc: zmax - r, len: L, zmax, zmin: zmax - 2 * r, xmin: cx - r, xmax: cx + r, ymin: cy - L / 2, ymax: cy + L / 2 };
    return { type: 'cyl', cx, cy, r: st.diameter / 2, zmax, zmin: zmax - st.height,
      xmin: cx - st.diameter / 2, xmax: cx + st.diameter / 2, ymin: cy - st.diameter / 2, ymax: cy + st.diameter / 2 };
  }
  return { type: 'box', xmin: mb.xmin - st.offX + dx, xmax: mb.xmax + st.offX + dx, ymin: mb.ymin - st.offY + dy, ymax: mb.ymax + st.offY + dy, zmin: mb.zmin - st.offBottom + dz, zmax: mb.zmax + st.offTop + dz };
}
// Liegt das Modell ganz im Rohteil? Rund und gedreht genau, nicht nur der Quader drumherum (höchstens ~20.000 Eckpunkte)
function modelInStock(pos, st) {
  const t = 0.01, inside = st.type === 'solid' ? (x, y, z) => solidContains(st, x, y, z, t)
    : st.type === 'cyl' ? (x, y, z) => Math.hypot(x - st.cx, y - st.cy) <= st.r + t && z >= st.zmin - t && z <= st.zmax + t
    : st.type === 'cylx' ? (x, y, z) => Math.hypot(y - st.cy, z - st.zc) <= st.r + t && Math.abs(x - st.cx) <= st.len / 2 + t
    : st.type === 'cyly' ? (x, y, z) => Math.hypot(x - st.cx, z - st.zc) <= st.r + t && Math.abs(y - st.cy) <= st.len / 2 + t
    : (x, y, z) => x >= st.xmin - t && x <= st.xmax + t && y >= st.ymin - t && y <= st.ymax + t && z >= st.zmin - t && z <= st.zmax + t;
  const n = pos.length / 3, step = Math.max(1, Math.floor(n / 20000));
  for (let i = 0; i < n; i += step) if (!inside(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2])) return false;
  return true;
}
// Werkstück-Nullpunkt. origin: '<top|bottom>-<Punkt>' am Rohteil (Punkt von oben gesehen: fl f fr / l c r / bl b br),
// 'model' (Modell unten Mitte), 'file' (Nullpunkt der 3D-Datei) oder 'pick' (am Modell angetippter Punkt, originPick in
// Dateikoordinaten – bleibt beim Drehen des Modells am selben Modellpunkt). originEdge: Abstand von der Kante nach innen
// (am Rohteil) bzw. Versatz (Modellpunkte). originOffset: Versatz aus älteren Projekten.
const ORIGIN_KEYS = ['origin', 'originOffset', 'originEdge', 'originPick', 'originPickZ', 'originStock', 'originNest', 'nestSel'];
const originOf = (p) => Object.fromEntries(ORIGIN_KEYS.map(k => [k, p[k] === undefined ? null : JSON.parse(JSON.stringify(p[k]))]));
export const ORIGIN_KINDS = [['stock', 'Rohteil: Ecke, Kante oder Mitte'], ['stockpick', 'Punkt am Rohteil (antippen)'], ['pick', 'Punkt am Modell (antippen)'], ['model', 'Modell: unten Mitte'], ['file', 'Nullpunkt der 3D-Datei']];
const originKind = (o) => o === 'pick' || o === 'stockpick' || o === 'model' || o === 'file' ? o : 'stock';
export function originLabel(p = S.project) {
  if (p === S.project && p.originNest) { const r = nestOriginFor(); if (r.ok) return `${tr('Nullpunkt der Negativ-Aufnahme')} – ${r.label}`; }
  const o = p.origin || 'top-fl', k = originKind(o);
  if (k === 'stock') { const [z, a] = o.split('-'); return `${tr('Rohteil')} ${tr(z === 'bottom' ? 'unten' : 'oben')} – ${tr(ANCHOR_NAMES[a] || 'vorne links')}`; }
  if (k === 'stockpick') return p.originStock ? `${tr('Rohteil')}: ${tr(p.originStock.kind)}` : tr('Punkt am Rohteil (antippen)');
  if (k === 'pick') return p.originPick ? `${tr('Modell')}: ${tr(p.originPick.kind)}${p.originPick.r ? ' Ø' + fmt(2 * p.originPick.r) : ''}` : tr('Punkt am Modell (antippen)');
  return tr(ORIGIN_KINDS.find(x => x[0] === k)[1]);
}
// Modell: Dateikoordinaten <-> Maschinenraum (Drehung Rz·Ry·Rx, Maßstab, Verschiebung aufs Bett)
function modelMat() { const m = S.project.model; return eulerMat([m.rot[0], m.rot[1], m.rzEff ?? m.rot[2]]); }
export function modelToWorld(q) {
  const m = S.project.model, R = modelMat(), s = m.scale || 1, d = m.shift || [0, 0, 0];
  return [0, 1, 2].map(i => (R[i][0] * q[0] + R[i][1] * q[1] + R[i][2] * q[2]) * s + d[i]);
}
function worldToModel(w) {
  const m = S.project.model, R = modelMat(), s = m.scale || 1, d = m.shift || [0, 0, 0], v = [0, 1, 2].map(i => w[i] - d[i]);
  return [0, 1, 2].map(i => (R[0][i] * v[0] + R[1][i] * v[1] + R[2][i] * v[2]) / s);
}
export function originPoint() {
  const st = stockBox(); if (!st) return [0, 0, 0];
  const p = S.project;
  // Aufspannung 2 … im Teil in der Negativ-Aufnahme: deren Nullpunkt, Versatz gerechnet (kein neues Antasten)
  if (p.originNest) { const r = nestOriginFor(); if (r.ok) return r.q; }
  return originAt(p, st, p.model ? modelToWorld : null);
}
// Nullpunkt aus den Angaben von p (origin, originEdge …) mit Rohteil st; m2w: Modellpunkt (Datei) → Maschinenraum
function originAt(p, st, m2w) {
  const o = p.origin || 'top-fl', off = p.originOffset || [0, 0, 0], e = (p.originEdge || [0, 0, 0]).map(v => +v || 0);
  let q;
  if (o === 'model') q = [e[0], e[1], e[2]];
  else if (o === 'file' && m2w) q = m2w([0, 0, 0]).map((v, i) => v + e[i]);
  else if (o === 'stockpick' && p.originStock) {
    // relativ zum Rohteil gespeichert (0 … 1 je Achse): bleibt an derselben Stelle, wenn sich das Rohteil ändert
    const r = p.originStock.rel;
    q = [st.xmin + r[0] * (st.xmax - st.xmin) + e[0], st.ymin + r[1] * (st.ymax - st.ymin) + e[1], st.zmin + r[2] * (st.zmax - st.zmin) + e[2]];
  } else if (o === 'pick' && m2w && p.originPick) {
    const w = m2w(p.originPick.p), zs = p.originPickZ || 'pick';
    q = [w[0] + e[0], w[1] + e[1], (zs === 'top' ? st.zmax : zs === 'bottom' ? st.zmin : w[2]) + e[2]];
  } else {
    const [zs, a0] = (o.includes('-') ? o : 'top-fl').split('-');
    const cx = st.type === 'cyl' ? st.cx : (st.xmin + st.xmax) / 2, cy = st.type === 'cyl' ? st.cy : (st.ymin + st.ymax) / 2;
    const [x, y] = anchorXY(a0, [st.xmin, st.ymin, st.xmax, st.ymax], cx, cy, e[0], e[1]);
    q = [x, y, zs === 'bottom' ? st.zmin + e[2] : st.zmax - e[2]];
  }
  return [q[0] + (+off[0] || 0), q[1] + (+off[1] || 0), q[2] + (+off[2] || 0)];
}
// Nullpunkt geändert: nur Anzeige und NC-Ausgabe betroffen (die Bahnen bleiben gültig)
export function originChanged() {
  const st = stockBox();
  viewer.setOrigin(st ? originPoint() : null, st ? Math.max(6, Math.min(25, (st.xmax - st.xmin) * 0.12)) : 10);
  markDirty();
  if (S.sel.kind === 'setup') renderProps();
}
function gridH(st = stockBox()) {
  if (!st) return 0.1;
  const a = S.project.accuracy;
  if (a !== 'auto') return +a;
  const area = (st.xmax - st.xmin + 20) * (st.ymax - st.ymin + 20);
  return Math.max(0.05, Math.min(0.3, Math.ceil(Math.sqrt(area / 1.2e6) * 100) / 100));
}

// ---------------------------------------------------------------------------
// Worker
function makeWorker() {
  if (S.worker) S.worker.terminate();
  S.worker = new Worker(new URL('../worker/compute-worker.js', import.meta.url), { type: 'module' });
  S.worker.onmessage = onWorkerMsg;
  S.worker.onerror = (e) => { console.error(e); toast('Rechenfehler: ' + (e.message || e), 'err', 8000); };
  S.workerReady = null;
}
// ---------------------------------------------------------------------------
// Stützbolzen: in Maschinenlage von Seite 1 gespeichert (p.supports.items); auf Seite 2 mit dem Teil gewendet
function supportItems() { const sp = S.project?.supports; return sp && sp.on !== false && Array.isArray(sp.items) ? sp.items : []; }
function withSupports(pos, sup) {
  if (!sup || !sup.length) return pos;
  const out = new Float32Array(pos.length + sup.length); out.set(pos); out.set(sup, pos.length); return out;
}
// Drehmatrix wie transformMesh: erst X, dann Y, dann Z
function rotMatXYZ(rx, ry, rz) {
  const r = Math.PI / 180, cx = Math.cos(rx * r), sx = Math.sin(rx * r), cy = Math.cos(ry * r), sy = Math.sin(ry * r), cz = Math.cos(rz * r), sz = Math.sin(rz * r);
  const X = [[1, 0, 0], [0, cx, -sx], [0, sx, cx]], Y = [[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]], Z = [[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]];
  const mm = (A, B) => A.map((row) => [0, 1, 2].map(j => row[0] * B[0][j] + row[1] * B[1][j] + row[2] * B[2][j]));
  return mm(Z, mm(Y, X));
}
// Lage einer Seite (Drehung + Verschiebung des Modells), Seite 1 zwischengespeichert
function sideFrame0() {
  const p = S.project, m = p.model, s0 = side0Of(p);
  const key = JSON.stringify([s0.modelRot, +s0.stock.rot || 0, m.scale || 1, m.placeOnBed !== false]);
  if (m._f0?.key !== key) { const t = transformedModel(m, s0.modelRot, +s0.stock.rot || 0); m._f0 = { key, M: rotMatXYZ(s0.modelRot[0], s0.modelRot[1], t.rzEff), shift: t.shift }; }
  return m._f0;
}
// Aufspannung 1 → aktuelle Aufspannung (auf Aufspannung 1 unverändert)
function supportMapper() {
  const p = S.project, m = p.model;
  if (!p.sides || p.side === 0) return null;
  const f0 = sideFrame0(), M1 = rotMatXYZ(m.rot[0], m.rot[1], m.rzEff ?? m.rot[2]), s1 = m.shift || [0, 0, 0];
  // q1 = M1 · M0ᵀ · (q0 − shift0) + shift1
  const A = M1.map(row => [0, 1, 2].map(j => row[0] * f0.M[j][0] + row[1] * f0.M[j][1] + row[2] * f0.M[j][2]));
  return (x, y, z) => { const a = x - f0.shift[0], b = y - f0.shift[1], c = z - f0.shift[2]; return [A[0][0] * a + A[0][1] * b + A[0][2] * c + s1[0], A[1][0] * a + A[1][1] * b + A[1][2] * c + s1[1], A[2][0] * a + A[2][1] * b + A[2][2] * c + s1[2]]; };
}
function mapMesh(pos, f) { if (!f) return pos; const out = new Float32Array(pos.length); for (let i = 0; i < pos.length; i += 3) { const q = f(pos[i], pos[i + 1], pos[i + 2]); out[i] = q[0]; out[i + 1] = q[1]; out[i + 2] = q[2]; } return out; }
function supportPosCur() { const it = supportItems(); return it.length && S.project.model ? mapMesh(supportMesh(it), supportMapper()) : null; }
function drawSupports() {
  const p = S.project, it = supportItems();
  if (!p.model || rotOn(p) || S.nestOn || !it.length) { viewer.setSupports(null); return; }
  const f = supportMapper();
  viewer.setSupports(it.map(s => mapMesh(supportMesh([s]), f)), S.supSel ?? -1);
}
function supportsChanged() {
  const p = S.project;
  for (const op of p.ops) op.ver++;
  if (p.sides) for (const sd of p.sides) if (sd && sd.ops && sd.ops !== p.ops) for (const op of sd.ops) op.ver++;
  stockChanged();
}
function setSupports(items) {
  const p = S.project;
  p.supports = Object.assign({ on: true, auto: { count: 4, shape: 'box', w: 4, hgt: 3 } }, p.supports || {}, { items });
  if (S.supSel != null && S.supSel >= items.length) S.supSel = -1;
  supportsChanged();
}
// ---------------------------------------------------------------------------
// Modifikationen M1, M2 … (nur zum Fräsen): das Modell mit verlängerten ebenen Flächen (bis zum Rohteilrand oder eine
// feste Länge) und gefüllten Öffnungen. Eine Modifikation baut auf dem Original oder einer anderen auf (base). Jede
// Bearbeitung wählt ihren Körper (op.body = id, sonst Original). Flächen hängen am Modell (Gruppe g, Füllpunkte in
// Dateikoordinaten) – beim Umspannen drehen sie mit.
// p.mods = [{ id, name, base, faces: [{ g, len (mm oder null = bis Rohteilrand), fill: [[x,y,z]] }] }]
function mods() { return Array.isArray(S.project?.mods) ? S.project.mods : []; }
function modOf(id) { return mods().find(m => m.id === id) || null; }
// alle Flächen einer Modifikation samt ihrer Grundlagen (eigene Angaben gehen vor)
function modFaces(md, seen = new Set()) {
  if (!md || seen.has(md.id)) return [];
  seen.add(md.id);
  const out = new Map();
  for (const f of md.base ? modFaces(modOf(md.base), seen) : []) out.set(f.g, f);
  for (const f of md.faces || []) out.set(f.g, f);
  return [...out.values()];
}
// Modifikationen, die (auch über andere) auf id aufbauen – und id selbst
function modDependents(id) { const out = new Set([id]); let grew = true; while (grew) { grew = false; for (const m of mods()) if (m.base && out.has(m.base) && !out.has(m.id)) { out.add(m.id); grew = true; } } return out; }
function modsActive() { const p = S.project; return !!(p?.model && !rotOn(p) && !S.nestOn); }
const modCache = new Map();
// Körper der Modifikation in der aktuellen Lage (Maschinenkoordinaten): { pos, faces, key }
function modMesh(id) {
  const md = modOf(id); if (!md || !modsActive()) return null;
  const p = S.project, m = p.model, st = stockBox(); if (!st) return null;
  const faces = modFaces(md);
  const key = JSON.stringify([faces, st, m.rot, m.scale, m.rzEff, m.shift, m.orig.length]);
  const c = modCache.get(id);
  if (c && c.key === key && c.pos0 === m.pos) return c.res;
  const res = holderMesh(m.pos, m.groups, faces.map(f => ({ g: f.g, len: f.len, fill: (f.fill || []).map(q => modelToWorld(q)) })), st);
  res.key = key;
  modCache.set(id, { key, pos0: m.pos, res });
  return res;
}
// Körper (Teil + verlängerte Flächen) einer Modifikation in einer bestimmten Lage – für die Negativ-Aufnahme, die das
// Teil in der Lage von Seite 1 braucht, auch wenn gerade eine andere Seite aktiv ist (Drehung rot, Rohteil stock)
function modBodyAt(id, model, rot, stock) {
  const md = modOf(id); if (!md || !model?.origGroups) return null;
  const t = transformedModel(model, rot, +stock.rot || 0), st = stockBoxOf(stock, meshBounds(t.pos));
  const R = eulerMat([rot[0], rot[1], t.rzEff]), s = model.scale || 1, d = t.shift;
  const w = (q) => [0, 1, 2].map(i => (R[i][0] * q[0] + R[i][1] * q[1] + R[i][2] * q[2]) * s + d[i]);
  const r = holderMesh(t.pos, model.origGroups, modFaces(md).map(f => ({ g: f.g, len: f.len, fill: (f.fill || []).map(w) })), st);
  const pos = new Float32Array(t.pos.length + r.pos.length); pos.set(t.pos); pos.set(r.pos, t.pos.length);
  return pos;
}
// welcher Körper ist im Bild zu sehen: gewählte Modifikation, sonst die der gewählten Bearbeitung
function shownMod() {
  if (S.sel.kind === 'mod') return S.sel.id;
  if (S.pickMode === 'hold') return S.modEdit;
  if (S.sel.kind === 'op') return S.project.ops.find(o => o.id === S.sel.id)?.body || null;
  return null;
}
function drawHold() {
  BODY_UI.list = modsActive() ? mods().map(m => ({ id: m.id, name: m.name })) : [];
  const id = shownMod(), r = id ? modMesh(id) : null;
  viewer.setHold(r && r.pos.length ? r.pos : null);
}
// Körper an den Rechner (ohne neue Einrichtung: nur Bearbeitungen mit diesem Körper rechnen neu)
function bodiesMsg(offs = []) { return modsActive() ? mods().map(md => { const r = modMesh(md.id); return r && r.pos.length ? { id: md.id, key: offs.length > 1 ? r.key + '|' + JSON.stringify(offs) : r.key, pos: repMesh(r.pos, offs) } : null; }).filter(Boolean) : []; }
function sendBodies() { if (S.worker && !rotOn(S.project)) S.worker.postMessage({ cmd: 'bodies', bodies: bodiesMsg() }); }
// Modifikation geändert: Bearbeitungen (alle Seiten), die sie oder eine darauf aufbauende benutzen, neu rechnen
function modsChanged(id) {
  const p = S.project, dep = id ? modDependents(id) : null;
  for (const op of allOps(p)) if (op.body && (!dep || dep.has(op.body))) op.ver++;
  for (const k of [...modCache.keys()]) if (!dep || dep.has(k)) modCache.delete(k);
  sendBodies(); drawHold(); markDirty(); refreshTree();
  if (S.sel.kind === 'mod' || S.sel.kind === 'setup' || S.sel.kind === 'op') renderProps();
}
export function addMod(base = null) {
  const p = S.project; if (!p.model) return null;
  if (!Array.isArray(p.mods)) p.mods = [];
  let n = 1; while (p.mods.some(m => m.name === 'M' + n)) n++;
  const md = { id: 'm' + Date.now().toString(36) + Math.floor(Math.random() * 1e4), name: 'M' + n, base, faces: [] };
  p.mods.push(md);
  modsChanged(md.id);
  selectNode({ kind: 'mod', id: md.id });
  startHoldPick(md.id);
  return md;
}
function deleteMod(id) {
  const p = S.project, md = modOf(id); if (!md) return;
  endPick();
  for (const m of mods()) if (m.base === id) m.base = md.base || null;   // darauf aufbauende erben dessen Grundlage
  for (const op of allOps(p)) if (op.body === id) { op.body = null; op.ver++; }
  p.mods = mods().filter(m => m.id !== id);
  modCache.delete(id);
  selectNode({ kind: 'setup' });
  modsChanged(null);
}
// alter Haltekörper (eine Fläche je Projekt, galt für Seite 1) → M1
function migrateHold(p) {
  if (!p.hold) return;
  const items = Array.isArray(p.hold.items) ? p.hold.items : [];
  if (items.length && p.hold.on !== false) {
    const md = { id: 'm' + Date.now().toString(36), name: 'M1', base: null, faces: items.map(it => ({ g: it.g, len: null, fill: it.fill || [] })) };
    p.mods = [...(p.mods || []), md];
    const side1 = p.sides ? (p.side === 0 ? p.ops : p.sides[0]?.ops || []) : p.ops;
    for (const op of side1) if (!op.ignoreHold) op.body = md.id;
  }
  for (const op of allOps(p)) delete op.ignoreHold;
  delete p.hold;
}
let setupResolvers = [];   // alle Wartenden: fertig, sobald die neueste Einrichtung steht
export function setupWorker() {
  const m = S.project.model; const st = stockBox();
  S.setupVer++;
  if (!m || !st) return Promise.resolve();
  if (!S.worker) makeWorker();
  const maxR = Math.max(5, ...S.library.map(t => Math.max(t.diameter, t.shankDiameter) / 2));
  const hh = gridH();
  const id = S.setupVer;
  S.workerReady = new Promise((res) => { setupResolvers.push(res); });
  status('Raster wird aufgebaut …');
  S.workerSize = SETTINGS.maxWorkers;
  const p = S.project, base = { poolSize: +SETTINGS.maxWorkers || 0, dec: globalThis.FW_DEC || ',', margin: Math.min(30, maxR + 3), machine: { rapidFeed: 3000 } };
  if (rotOn(p)) {
    const pos = transformMesh(m.orig, { rx: 0, ry: 0, rz: 0, scale: m.scale || 1 });
    S.worker.sideKeys = [];
    S.worker.postMessage({ cmd: 'rotSetup', id, dec: base.dec, machine: base.machine, poolSize: base.poolSize, pos, rot: JSON.parse(JSON.stringify(p.rotary)) }, [pos.buffer]);
    refreshTree();
    return S.workerReady;
  }
  // Aufspannung k > 1: der Rechner braucht alle vorherigen (Raster + Bahnen), um das Material danach in der neuen Lage
  // als Ausgangszustand zu nehmen; jede vorherige wird leise eingerichtet (nur wenn sich ihre Grundlage geändert hat)
  let from = null;
  if (!S.worker.sideKeys) S.worker.sideKeys = [];
  if (p.sides && p.side > 0 && !S.nestOn) {
    for (let j = 0; j < p.side; j++) {
      const kj = sideKey(j); if (S.worker.sideKeys[j] === kj) continue;
      const f = sideFrame(j);
      S.worker.postMessage({ cmd: 'setup', id: -1, side: j, quiet: true, ...base, from: sideFrom(j), stockModel: sideModelStock(j), pos: withSupports(f.pos, mapMesh(supportMesh(supportItems()), sideMapper(0, j))), partTris: f.pos.length / 9, stock: f.st, modelBox: f.mb, h: gridH(f.st) });
      S.worker.sideKeys[j] = kj;
    }
    from = sideFrom(p.side);
  } else if (!S.nestOn) S.worker.sideKeys[0] = sideKey(0);
  const sup = S.nestOn ? null : supportPosCur();
  const cOffs = S.nestOn ? [] : modelCopyOffsets(p), mPos = repMesh(m.pos, cOffs);   // nur das Modell kopiert: alle Teile
  // Netz = Teil + Stützbolzen; Modifikationen als eigene Körper (je Bearbeitung wählbar)
  S.worker.postMessage({ cmd: 'setup', id, side: S.nestOn ? 'nest' : p.sides ? p.side : 0, from, stockModel: S.nestOn ? null : sideModelStock(p.side || 0), ...base, pos: withSupports(mPos, sup && repMesh(sup, cOffs)), partTris: mPos.length / 9, bodies: S.nestOn ? [] : bodiesMsg(cOffs), stock: st, modelBox: boxWithCopies(modelBox(), cOffs), h: hh });
  refreshTree();
  return S.workerReady;
}
function onWorkerMsg(e) {
  const m = e.data;
  if (m.cmd === 'rotSimMesh') { S.worker.onRotSim?.(m); return; }
  if (m.cmd === 'chamferEdges') { S.worker.onEdges?.(m); return; }
  if (m.cmd === 'rotSetupDone') {
    if (m.id !== S.setupVer) return;
    // 4-Achs: Teil liegt auf der Drehachse (X), X0 = rechte Stirnseite des Rohteils, Y0/Z0 auf der Achse
    S.rotInfo = m.info; S.gridInfo = { rot: true, nx: 0, ny: 0, h: 0.1 };
    S.startStock = null;
    viewer.setModel(m.pos, S.project.model?.origGroups?.length === m.pos.length / 9 ? S.project.model.origGroups : null);
    viewer.setRotStock(m.stockMesh, { x: m.info.x0, r: m.info.chuck.r, stock: m.info.r0, xEnd: 0 });
    viewer.setOrigin([rotOriginX(), 0, 0], Math.max(6, Math.min(25, m.info.r0 * 0.5)));
    if (S.fitNext) { S.fitNext = false; viewer.setView('iso'); }
    sim?.reset();
    status(tr('Bereit (4-Achs). Teil {0} mm lang, Ø {1} mm, Rundmaterial Ø {2} mm ({3} ms).').replace('{0}', fmt(m.info.xPartR - m.info.xPartL)).replace('{1}', fmt(2 * m.info.rmax)).replace('{2}', fmt(2 * m.info.r0)).replace('{3}', m.ms));
    for (const r of setupResolvers.splice(0)) r();
    refreshTree();
    if (S.sel.kind === 'setup') renderProps();
    return;
  }
  if (m.cmd === 'setupDone') {
    if (m.id !== S.setupVer) return;
    S.gridInfo = m.grid;
    S.engine = m.engine || null;
    S.startStock = m.S0 ? { S: m.S0, nx: m.grid.nx, ny: m.grid.ny } : null;
    sim?.reset();
    status(`Bereit. Raster ${m.grid.nx} × ${m.grid.ny} Zellen à ${fmt(m.grid.h, 3)} mm (${m.ms} ms).`);
    for (const r of setupResolvers.splice(0)) r();
    if (S.sel.kind === 'setup') renderProps();
    return;
  }
  const job = S.computing;
  if (m.cmd === 'progress') {
    if (job && m.jobId === job.jobId) { progress(m.f); status(`${job.name}: ${m.text}`); }
    else if (S.verifyJob === m.jobId) { progress(m.f); status(m.text); }
    return;
  }
  if (m.cmd === 'chunk') {
    if (job && m.jobId === job.jobId) viewer.appendPath(job.opId, m.moves);
    return;
  }
  if (m.cmd === 'done') {
    if (!job || m.jobId !== job.jobId) return;
    const op = S.project.ops.find(o => o.id === job.opId);
    const res = { ver: job.ver, setupVer: job.setupVer, chainSig: job.chainSig, mat: job.mat, moves: m.moves, A: m.A || null, stats: m.stats, warnings: m.warnings, info: m.info, calcMs: m.calcMs, toolId: job.toolId };
    S.results.set(job.opId, res);
    S.resultCache.set(job.opId + ':' + job.ver, res);
    if (S.resultCache.size > 40) S.resultCache.delete(S.resultCache.keys().next().value);
    showPath(job.opId, res, { visible: op ? op.visible !== false : true });
    S.computing = null; progress(null);
    status(`${job.name}: fertig in ${fmt(m.calcMs / 1000, 1)} s – ${m.stats.count} Bewegungen, Laufzeit ca. ${fmtTime(m.stats.timeMin)}.`);
    if (m.warnings?.length) toast(`${tr(job.name)}: ${m.warnings.map(w => tr(w)).join(' ')}`, 'warn', 7000);
    S.verify = null;
    markDirty();
    refreshTree(); if (S.sel.kind === 'op' && S.sel.id === job.opId) renderProps(); else if (S.sel.kind === 'verify') renderProps();
    applyPathHighlight();
    nextInQueue();
    return;
  }
  if (m.cmd === 'verified') {
    S.verifyJob = null; progress(null);
    S.verify = m.result; S.verify.sig = S.verifyJobSig;
    sim.showVerify(m.result);
    status(`Prüfung fertig: ${m.result.gouge ? m.result.gouge + ' Stellen verletzen das Bauteil' : 'keine Bauteilverletzung'}, ${m.result.events.length} Warnungen.`);
    selectNode({ kind: 'verify' });
    return;
  }
  if (m.cmd === 'error') {
    console.error(m.error);
    S.worker.onRotSim?.({ reqId: -1 });   // wartende Simulation (4-Achs) freigeben
    if (job && m.jobId === job.jobId) {
      S.results.set(job.opId, { ver: job.ver, setupVer: job.setupVer, chainSig: job.chainSig, error: m.error, moves: new Float64Array(0) });
      S.computing = null; progress(null);
      toast(`${job.name}: Fehler bei der Berechnung – ${String(m.error).split('\n')[0]}`, 'err', 9000);
      refreshTree(); renderProps(); nextInQueue();
    } else { progress(null); toast('Fehler: ' + String(m.error).split('\n')[0], 'err', 9000); S.verifyJob = null; }
  }
}

// ---------------------------------------------------------------------------
// Operationen
export function opStatus(op) {
  if (S.computing && S.computing.opId === op.id) return 'rechnet';
  if (S.queue.includes(op.id)) return 'rechnet';
  const r = S.results.get(op.id);
  if (!r) return 'neu';
  if (r.error) return 'fehler';
  if (r.ver !== op.ver || r.setupVer !== S.setupVer) return 'veraltet';
  if (dependsOnChain(op) && r.chainSig !== chainSig(op)) return 'veraltet';
  if (op.loadLimit !== false && LOAD_TYPES.has(op.type) && !r.info?.loadChecked) return 'veraltet';   // vor der Belastungsprüfung gerechnet
  // Werkstoff (Einrichtung) geändert: die gleichmäßige Belastung senkt den Vorschub je nach Werkstoff
  if (op.loadLimit !== false && LOAD_TYPES.has(op.type) && r.mat !== undefined && r.mat !== S.project.material) return 'veraltet';
  return 'fertig';
}
// Operationen, die mit dem Rohteil nach den vorherigen Operationen rechnen (Parallel: Schaftschutz und Anfahrhöhen)
// Operation zählt: eingeschaltet und passend zur Einrichtung (3-Achs-Operationen gelten in 4-Achs nicht und umgekehrt)
TOOL_UI.corner = (op) => { const t = getTool(op.toolId); return t ? cornerOf(t) : 0; };
const live = (o) => o.enabled !== false && isRotType(o.type) === rotOn(S.project);
const dependsOnChain = (op) => !!(op.restFromPrevious || op.restOnly || op.rough === false || op.type === 'parallel' || op.type === 'pencil' || op.type === 'waterline' || isRotType(op.type) || (op.loadLimit !== false && LOAD_TYPES.has(op.type)));   // Belastung: gemessen am Rohteil nach den vorherigen
// Fingerabdruck der vorherigen (eingeschalteten) Operationen: ändert sich eine davon,
// wird die abhängige Operation als veraltet markiert
function chainSig(op) {
  let s = '';
  for (const o of S.project.ops) { if (o.id === op.id) break; if (live(o)) s += o.id + '@' + o.ver + '/' + o.toolId + '/' + (finishToolOf(o)?.id || '') + '|'; }
  return s;
}
const STATUS_TXT = { neu: 'noch nicht berechnet', veraltet: 'Einstellungen geändert – neu berechnen', rechnet: 'wird berechnet …', fertig: 'berechnet', fehler: 'Fehler' };

function addOp(type, opt = {}) {
  const toast = opt.quiet ? () => {} : toastMsg;
  if (!S.project.model) { toast('Bitte zuerst ein Modell importieren.', 'warn'); return; }
  if (isRotType(type) !== rotOn(S.project)) {
    toast(isRotType(type) ? '4-Achs-Operationen brauchen die 4-Achs-Einrichtung: Einrichtung → Maschine „4-Achs (Drehachse A)“.' : 'In der 4-Achs-Einrichtung gibt es nur die 4-Achs-Operationen. Für 3-Achs: Einrichtung → Maschine „3-Achs“.', 'warn', 8000);
    return;
  }
  if (isRotType(type)) return addRotOp(type, opt);
  // Werkzeug wählen: Vorschlag je Operation
  const lib = S.library;
  let tool;
  const prevAd = [...S.project.ops].reverse().find(o => o.type === 'adaptive' || o.type === 'rest');
  const prevTool = prevAd ? getTool(prevAd.toolId) : null;
  if (type === 'adaptive') tool = lib.find(t => t.type === 'flat' && t.diameter >= 3) || lib[0];
  else if (type === 'rest') tool = lib.filter(t => t.type === 'flat' && (!prevTool || t.diameter < prevTool.diameter)).sort((a, b) => b.diameter - a.diameter)[0] || lib[0];
  else if (type === 'face') tool = lib.find(t => t.type === 'face') || lib.find(t => t.type === 'flat') || lib[0];
  else if (type === 'pocket') tool = lib.find(t => t.type === 'flat' && t.diameter >= 3) || lib[0];
  else if (type === 'profile') tool = lib.filter(t => t.type === 'flat').sort((a, b) => Math.abs(a.diameter - 3.175) - Math.abs(b.diameter - 3.175))[0] || lib[0];
  else if (type === 'engrave') tool = lib.find(t => t.type === 'vbit') || lib.find(t => t.type === 'chamfer') || lib.filter(t => t.type === 'flat').sort((a, b) => a.diameter - b.diameter)[0] || lib[0];
  else if (type === 'laser') {
    tool = lib.find(t => t.type === 'laser');
    if (!tool) { tool = Object.assign(defaultTool('laser', 0.15), { number: Math.max(0, ...lib.map(t => t.number)) + 1, user: true }); tool.name = tr(tool.name); S.library.push(tool); saveLibrary(); }
  }
  else if (type === 'chamfer') tool = lib.find(t => t.type === 'chamfer') || lib.find(t => t.type === 'vbit' || t.type === 'spot') || lib.find(t => t.type === 'ball') || lib[0];
  else if (type === 'drill' || type === 'thread') {
    const want = type === 'drill' ? 'drill' : 'thread';
    const holes = modelHoles().filter(hh => type === 'drill' ? hh.internal : true);
    const cands = lib.filter(t => t.type === want);
    if (!cands.length) toast(type === 'drill' ? 'Kein Bohrer in der Bibliothek – unter „Werkzeuge“ einen Bohrer anlegen.' : 'Kein Gewindefräser in der Bibliothek – unter „Werkzeuge“ anlegen.', 'warn', 7000);
    if (type === 'drill') {
      // Bohrer, zu dem die meisten Bohrungen genau passen; sonst der größte, der noch vorbohren kann
      const fit = (t) => holes.filter(hh => Math.abs(hh.r * 2 - t.diameter) <= 0.15).length;
      const pre = (t) => holes.filter(hh => t.diameter <= hh.r * 2 + 0.02 && hh.r * 2 <= 2 * t.diameter + 0.05).length;
      tool = [...cands].sort((a, b) => (fit(b) - fit(a)) || (pre(b) - pre(a)) || (b.diameter - a.diameter))[0] || lib[0];
    } else {
      const d0 = holes.length ? holes[0].r * 2 : 5;
      tool = cands.sort((a, b) => Math.abs(a.diameter - d0) - Math.abs(b.diameter - d0))[0] || lib[0];
    }
  }
  else if (type === 'bore') {
    // Schaftfräser, der in möglichst viele Bohrungen passt (deutlich kleiner als die Bohrung), sonst der kleinste
    const holes = modelHoles().filter(hh => hh.internal), flats = lib.filter(t => t.type === 'flat');
    const fits = (t) => holes.filter(hh => t.diameter <= hh.r * 2 * 0.8).length;
    tool = [...flats].sort((a, b) => (fits(b) - fits(a)) || (b.diameter - a.diameter))[0] || lib[0];
  }
  else tool = lib.find(t => t.type === 'ball') || lib[0];
  // gemerkter Fräser dieser Operationsart (wenn unverändert in der Bibliothek); Bohren/Gewinde wählen nach den Bohrungen
  const ml = MEM.last[type];
  if (opt.tool) tool = opt.tool;
  else if (ml && type !== 'drill' && type !== 'thread' && type !== 'bore') { const t = getTool(ml.toolId); if (t && toolSig(t) === ml.sig) tool = t; }
  const op = Object.assign(defaultOp(type, tool, S.project.material), { id: 'op' + Date.now().toString(36) + Math.floor(Math.random() * 1e4), ver: 1, visible: true });
  const mem = memFor(type, tool);
  if (mem) memApply(op, mem);
  applyToolCut(op);
  if (type === 'rest' && prevAd) {
    op.stockRadial = prevAd.stockRadial; op.stockAxial = prevAd.stockAxial;
    op.bottomMode = prevAd.bottomMode; op.bottom = prevAd.bottom; op.bottomDepth = prevAd.bottomDepth; op.ignoreHoles = prevAd.ignoreHoles; op.holeDia = prevAd.holeDia; op.topMode = prevAd.topMode; op.top = prevAd.top;
    op.boundary = JSON.parse(JSON.stringify(prevAd.boundary));
    op.stepdown = Math.min(op.stepdown, prevAd.stepdown);
  }
  if (type === 'drill') {
    // nur Bohrungen, die der Bohrer sinnvoll bohren kann: genau passend, sonst Vorbohren bis zum doppelten Ø.
    // Größere Bohrungen fräst man (Kontur innen / 3D-Tasche).
    const all = modelHoles().filter(hh => hh.internal);
    const match = all.filter(hh => Math.abs(hh.r * 2 - tool.diameter) <= 0.15);
    const pre = all.filter(hh => tool.diameter <= hh.r * 2 + 0.02 && hh.r * 2 <= 2 * tool.diameter + 0.05);
    op.holes = (match.length ? match : pre).map(hh => hh.groups[0]);
    if (match.length) toast(`${op.holes.length} Bohrung(en) mit Ø${fmt(tool.diameter)} automatisch gewählt – im Reiter „Bohrungen“ ändern.`, 'ok', 6000);
    else if (pre.length) toast(`${op.holes.length} Bohrung(en) zum Vorbohren mit Ø${fmt(tool.diameter)} gewählt – im Reiter „Bohrungen“ ändern.`, 'ok', 6000);
    else if (all.length) toast(`Keine Bohrung passt zum Bohrer Ø${fmt(tool.diameter)} – im Reiter „Bohrungen“ selbst wählen. Große Bohrungen besser mit Kontur oder 3D-Tasche fräsen.`, 'warn', 8000);
  }
  if (type === 'bore') {
    const all = modelHoles().filter(hh => hh.internal), sel = all.filter(hh => tool.diameter <= hh.r * 2 * 0.8);
    op.holes = sel.map(hh => hh.groups[0]);
    if (sel.length) toast(`${sel.length} Bohrung(en) größer als der Fräser Ø${fmt(tool.diameter)} gewählt – im Reiter „Bohrungen“ ändern.`, 'ok', 6000);
    else if (all.length) toast(`Keine Bohrung ist deutlich größer als der Fräser Ø${fmt(tool.diameter)} – kleineren Fräser wählen oder bohren.`, 'warn', 8000);
  }
  if (type === 'thread') {
    const all = modelHoles();
    const sel = all.filter(hh => suggestThread(hh.r * 2, hh.internal));
    if (sel.length) {
      const sg = suggestThread(sel[0].r * 2, sel[0].internal);
      op.threadPreset = String(sg.D); op.threadDiameter = sg.D; op.pitch = sg.P;
      op.holes = sel.filter(hh => { const q = suggestThread(hh.r * 2, hh.internal); return q && q.D === sg.D; }).map(hh => hh.groups[0]);
      toast(`M${fmt(sg.D)} × ${fmt(sg.P)} erkannt, ${op.holes.length} Stelle(n) gewählt – im Reiter „Bohrungen“ prüfen.`, 'ok', 6000);
    }
  }
  if (opt.patch) Object.assign(op, opt.patch);
  if (opt.holes) op.holes = opt.holes.slice();
  const n = S.project.ops.filter(o => o.type === type).length + 1;
  op.name = `${tr(OP_TYPES[type].name)}${n > 1 ? ' ' + n : ''}`;
  S.project.ops.push(op);
  markDirty();
  S.tab = 'tool';
  if (!opt.quiet && opt.guide !== false) guideStart(op);   // Test-Schnittstelle: nur auf Wunsch (opt.guide)
  selectNode({ kind: 'op', id: op.id });
  nestToolCheck();
  return op;
}
// Bahn einer Operation anzeigen (4-Achs: in den Teilrahmen umgerechnet)
function showPath(id, r, opts = {}) { viewer.setPath(id, r && r.moves ? (r.A ? toPartFrame(r.moves, r.A, (r.info && r.info.viewLift) || 0) : r.moves) : null, opts); }
// 4-Achs-Operation anlegen. Fräser: Schruppen und Abstechen Schaftfräser (nahe Ø 3,175), Umfang und Flanken
// Kugelfräser (der kleinste ab Ø 2) – Umfang direkt nach dem Schruppen: Schaftfräser zum Vorschlichten mit Aufmaß.
function addRotOp(type, opt = {}) {
  const lib = S.library, ops = S.project.ops;
  const flat = lib.filter(t => t.type === 'flat').sort((a, b) => Math.abs(a.diameter - 3.175) - Math.abs(b.diameter - 3.175))[0];
  const ball = lib.filter(t => t.type === 'ball').sort((a, b) => (a.diameter < 2) - (b.diameter < 2) || a.diameter - b.diameter)[0];
  const semi = type === 'rotRadial' && ops.length && ['rotRough', 'rotRoughSim', 'rotAdaptive'].includes(ops[ops.length - 1].type);
  let tool = (['rotRough', 'rotRoughSim', 'rotAdaptive', 'rotPart'].includes(type) || semi) ? (flat || lib[0]) : (ball || flat || lib[0]);
  // Gewinde: V-Fräser, am liebsten mit 60°
  if (type === 'rotThread') tool = lib.filter(t => t.type === 'vbit' || t.type === 'chamfer').sort((a, b) => Math.abs((+a.angle || 0) - 60) - Math.abs((+b.angle || 0) - 60) || a.diameter - b.diameter)[0] || tool;
  // Bohren quer: Bohrer (sonst Schaftfräser); Helix: Schaftfräser um 3 mm
  if (type === 'rotDrill') tool = lib.filter(t => t.type === 'drill').sort((a, b) => Math.abs(a.diameter - 5) - Math.abs(b.diameter - 5))[0] || flat || tool;
  if (type === 'rotBore') tool = lib.filter(t => t.type === 'flat').sort((a, b) => Math.abs(a.diameter - 3) - Math.abs(b.diameter - 3))[0] || tool;
  const ml = MEM.last[type];
  if (ml && !semi) { const t = getTool(ml.toolId); if (t && toolSig(t) === ml.sig) tool = t; }
  const op = Object.assign(defaultRotOp(type, tool, S.project.material), { id: 'op' + Date.now().toString(36) + Math.floor(Math.random() * 1e4), ver: 1, visible: true });
  const mem = memFor(type, tool);
  if (mem && !semi) memApply(op, mem);
  applyToolCut(op);
  if (semi) { op.stockAxial = 0.3; op.stepover = Math.round(Math.min(tool.diameter * 0.4, 1.2) * 100) / 100; }
  if (type === 'rotRadial' && !semi && tool.type === 'ball') { op.stockAxial = 0; op.stepdown = Math.round(tool.diameter * 50) / 100; op.angStep = 0.5; }
  const n = ops.filter(o => o.type === type).length + 1;
  op.name = `${tr(OP_TYPES[type].name)}${semi ? ' – ' + tr('Vorschlichten') : ''}${n > 1 && !semi ? ' ' + n : ''}`;
  ops.push(op);
  markDirty();
  // Bohren/Helix: zuerst die Bohrungen wählen (Reiter „Bereich“)
  S.tab = type === 'rotDrill' || type === 'rotBore' ? 'area' : 'rot';
  if (opt.guide !== false) guideStart(op);
  selectNode({ kind: 'op', id: op.id });
}
export function bumpOp(op) { op.ver = (op.ver || 1) + 1; markDirty(); refreshTree(); updateFooter(); }

// Eine Operation mit eigenem Schlichtfräser besteht aus zwei Teilen (Schruppen, Schlichten) mit Werkzeugwechsel
// dazwischen. Für Simulation, Prüfung, Rest-Rohteil und G-Code werden die Teile einzeln behandelt.
export function finishToolOf(o) { return o.finish && o.finishToolId && o.finishToolId !== o.toolId ? getTool(o.finishToolId) : null; }
export function opParts(o, r = S.results.get(o.id)) {
  const tool = getTool(o.toolId);
  if (!r?.moves) return [];
  // 4-Achs: immer ein Teil mit Drehwinkeln und der Drehzahl der Operation (Schruppen 3+1 schlichtet mit demselben Fräser
  // und derselben Drehzahl – auch bei „Schruppen aus“; ohne das fehlten dort die A-Werte in Simulation und G-Code)
  if (isRotType(o.type)) return [{ tool, moves: r.moves, A: r.A || null, name: o.name, rpm: o.rpm, part: 0 }];
  const f0 = r.info?.finishFrom ?? -1, ft = finishToolOf(o);
  // nur Schlichten: die ganze Bahn gehört zum Schlichtfräser (mit Schlicht-Drehzahl)
  if (o.rough === false) return [{ tool: ft && r.info?.finishTool === ft.id ? ft : tool, moves: r.moves, name: o.name, rpm: +o.finishRpm || o.rpm, part: 0 }];
  if (!ft || !(f0 > 0) || f0 * STRIDE >= r.moves.length || r.info?.finishTool !== ft.id) return [{ tool, moves: r.moves, A: r.A || null, name: o.name, rpm: o.rpm, part: 0 }];
  return [
    { tool, moves: r.moves.slice(0, f0 * STRIDE), name: o.name, rpm: o.rpm, part: 0 },
    { tool: ft, moves: r.moves.slice(f0 * STRIDE), name: o.name, suffix: 'Schlichten', rpm: +o.finishRpm || o.rpm, part: 1 },
  ];
}
// Schnittwerte fürs Schlichten: eigener Fräser -> aus Bibliothek/Werkstoff; gleicher Fräser -> wie beim Schruppen
// (bzw. mit fromMaterial aus dem Werkstoff berechnet)
function setFinishCutting(op, fromMaterial = false) {
  const t = finishToolOf(op) || getTool(op.toolId);
  if (!t) return;
  const own = !!finishToolOf(op);
  const c = suggestCutting(t, S.project.material), pc = toolCutP(t);
  if (pc && (own || fromMaterial)) Object.assign(op, { finishRpm: pc.rpm, finishFeed: pc.feed, finishPlunge: pc.plunge, finishRampFeed: pc.ramp });
  else if (own || fromMaterial) Object.assign(op, { finishRpm: (own && t.rpm) || c.rpm, finishFeed: (own && t.feed) || c.feed, finishPlunge: (own && t.plunge) || c.plunge, finishRampFeed: (own && t.ramp) || c.ramp });
  else Object.assign(op, { finishRpm: op.rpm, finishFeed: op.feed, finishPlunge: op.plunge, finishRampFeed: op.rampFeed });
  if (own) op.finishStepover = ['ball', 'taperball'].includes(t.type) ? c.finishStepover : Math.round(t.diameter * 0.5 * 100) / 100;
}
// Schnittwert-Preset des Projekts (Holz, Aluminium, Stahl …): Werte je Fräser, siehe cutsets.js
const activeCutSet = (p = S.project) => cutSetOf(p?.cutSet);
function toolCutP(t) { const s = activeCutSet(); return s && t ? toolCut(t, s.id) : null; }
// Preset passend zum Werkstoff: ältere Projekte ohne Preset (oder Preset gelöscht / mit anderem Werkstoff) bekommen
// das erste Preset mit diesem Werkstoff, sonst bleibt es beim Werkstoff allein
export function fixCutSet(p) {
  const s = cutSetOf(p.cutSet);
  if (s && s.material === p.material) return;
  p.cutSet = CUTS.sets.find(x => x.material === p.material)?.id || null;
}
// Werte des Presets für den Fräser in die Operation (Drehzahl, Vorschübe; Schlichten mit eigenem Fräser dessen Werte)
function applyToolCut(op) {
  const t = getTool(op.toolId), c = toolCutP(t); if (!c) return false;
  // Verbindungsvorschub nur nachführen, wenn er noch der Standard zum alten Vorschub war (eigene Werte bleiben)
  const l0 = op.linkFeed, f0 = op.feed;
  // 4-Achs-Adaptiv: wenig seitliche Zustellung → Vorschub um die Spanausdünnung höher (gleiche Spandicke wie im Vollschnitt)
  const thin = cutThin(op, t);
  Object.assign(op, { rpm: c.rpm, feed: thin === 1 ? c.feed : Math.min(3000, Math.round(c.feed * thin / 10) * 10), plunge: c.plunge });
  if ('rampFeed' in op) op.rampFeed = c.ramp;
  if (l0 === undefined || l0 === linkFeedFor(f0) || (thin !== 1 && l0 === linkFeedFor(f0 / thin))) op.linkFeed = linkFeedFor(c.feed);
  else if (l0 === Math.max(f0, 1500)) op.linkFeed = Math.max(c.feed, 1500);
  setFinishCutting(op);
  return true;
}
function cutThin(op, t) { return op.type === 'rotAdaptive' && +op.optimalLoad > 0 && t.diameter > 0 ? 1 / chipThin(+op.optimalLoad / t.diameter) : 1; }
const CUT_OP = { rpm: 'rpm', feed: 'feed', plunge: 'plunge', ramp: 'rampFeed' };
// Schnittwerte der Operation, die vom Preset des Projekts abweichen (Schlüssel wie im Preset); null: kein Preset/Fräser
function opCutDiff(op) {
  const t = getTool(op.toolId), c = toolCutP(t); if (!c || t.type === 'laser') return null;
  const thin = cutThin(op, t), want = { rpm: c.rpm, feed: thin === 1 ? c.feed : Math.min(3000, Math.round(c.feed * thin / 10) * 10), plunge: c.plunge, ramp: c.ramp };
  return CUT_KEYS.filter(k => CUT_OP[k] in op && +op[CUT_OP[k]] > 0 && +op[CUT_OP[k]] !== +want[k]);
}
// Schnittwerte der Operation in das Preset des Projekts speichern (für diesen Fräser) – Nutzerwunsch 06.12.2026.
// Andere Operationen mit diesem Fräser, die noch den alten Preset-Wert haben, ziehen mit (wie in der Fräser-Bibliothek).
function saveOpCutToPreset(op) {
  const s = activeCutSet(), t = getTool(op.toolId), diff = opCutDiff(op); if (!s || !t || !diff?.length) return;
  const thin = cutThin(op, t), cur = toolCut(t, s.id), snap = (o) => JSON.stringify([o.rpm, o.feed, o.plunge, o.rampFeed, o.linkFeed, o.finishRpm, o.finishFeed, o.finishPlunge, o.finishRampFeed]);
  const others = allOps().filter(o => o !== op), before = others.map(snap);
  for (const k of diff) {
    let v = +op[CUT_OP[k]];
    if (k === 'feed' && thin !== 1) v = Math.round(v / thin / 10) * 10;   // 4-Achs-Adaptiv: Vorschub ohne Spanausdünnung
    setToolCut(t, s.id, k, v); toolCutEdited(t, s.id, k, cur[k], v);
  }
  others.forEach((o, i) => { if (snap(o) !== before[i]) bumpOp(o); });
  saveLibrary(); markDirty(); renderProps();
  toast(tr('Schnittwerte für {0} im Preset „{1}“ gespeichert.').replace('{0}', t.name).replace('{1}', tr(s.name)), 'ok');
}
// Preset wechseln: Werkstoff mit, alle Operationen (alle Seiten, Aufnahme) bekommen die Werte ihrer Fräser
function setCutSet(id) {
  const p = S.project, s = cutSetOf(id); if (!s) return;
  p.cutSet = s.id; p.material = s.material;
  let n = 0;
  for (const op of allOps(p)) {
    const before = JSON.stringify([op.rpm, op.feed, op.plunge, op.rampFeed, op.linkFeed, op.finishRpm, op.finishFeed, op.finishPlunge, op.finishRampFeed]);
    if (applyToolCut(op) && JSON.stringify([op.rpm, op.feed, op.plunge, op.rampFeed, op.linkFeed, op.finishRpm, op.finishFeed, op.finishPlunge, op.finishRampFeed]) !== before) { op.ver = (op.ver || 1) + 1; n++; }
  }
  markDirty(); refreshTree(); updateFooter(); renderProps();
  toast(n ? tr('Preset „{0}“: Schnittwerte in {1} Operation(en) übernommen – bitte neu berechnen.').replace('{0}', tr(s.name)).replace('{1}', n) : tr('Preset „{0}“ gewählt.').replace('{0}', tr(s.name)), 'ok', 6000);
}
// Wert eines Fräsers im Preset des Projekts geändert: Operationen, die noch den alten Wert haben, ziehen mit
// (selbst geänderte Werte in einer Operation bleiben)
export function toolCutEdited(t, setId, key, a, b) {
  const p = S.project; if (p.cutSet !== setId || +a === +b) return;
  const [k0, k1] = { rpm: ['rpm', 'finishRpm'], feed: ['feed', 'finishFeed'], plunge: ['plunge', 'finishPlunge'], ramp: ['rampFeed', 'finishRampFeed'] }[key];
  for (const op of allOps(p)) {
    const main = op.toolId === t.id, fin = finishToolOf(op) ? op.finishToolId === t.id : main;
    if (main && +op[k0] === +a) { if (key === 'feed' && op.linkFeed === linkFeedFor(a)) op.linkFeed = linkFeedFor(b); op[k0] = b; }
    if (fin && op[k1] !== undefined && +op[k1] === +a) op[k1] = b;
  }
}
const cutDoneMsg = () => activeCutSet() ? tr('Schnittwerte aus Preset „{0}“ gesetzt.').replace('{0}', tr(activeCutSet().name)) : `Schnittwerte für ${MATERIALS[S.project.material].name} gesetzt.`;
function chainFor(op) {
  const out = [];
  for (const o of S.project.ops) {
    if (o.id === op.id) break;
    if (!live(o)) continue;
    const r = S.results.get(o.id);
    if (!r || !r.moves) continue;
    for (const pt of opParts(o, r)) out.push({ id: o.id + (pt.part ? '#s' : ''), ver: r.ver + ':' + r.setupVer, tool: pt.tool, moves: pt.moves, A: pt.A, type: o.type, name: o.name, pre: r.info?.pre ?? null });
  }
  return out;
}
export async function computeOp(op, { withPrereq = true } = {}) {
  if (!S.project.model) return;
  const tool = getTool(op.toolId);
  if (!tool) { toast('Dieser Operation ist kein Werkzeug zugeordnet.', 'err'); return; }
  if (withPrereq && dependsOnChain(op)) {
    // vorherige Operationen müssen aktuell sein
    for (const o of S.project.ops) {
      if (o.id === op.id) break;
      if (!live(o)) continue;
      const st = opStatus(o);
      if ((st === 'neu' || st === 'veraltet') && !S.queue.includes(o.id)) S.queue.push(o.id);
    }
  }
  if (!S.queue.includes(op.id)) S.queue.push(op.id);
  refreshTree();
  if (!S.computing) nextInQueue();
}
async function nextInQueue() {
  if (S.computing) return;
  const id = S.queue.shift();
  if (!id) { refreshTree(); const f = S.afterQueue; S.afterQueue = null; f?.(); return; }
  const op = S.project.ops.find(o => o.id === id);
  if (!op) return nextInQueue();
  await (S.workerReady || setupWorker());
  const tool = getTool(op.toolId);
  if (!tool) { toast(`${op.name}: kein Werkzeug.`, 'err'); return nextInQueue(); }
  const jobId = jobSeq++;
  S.computing = { jobId, opId: op.id, ver: op.ver, setupVer: S.setupVer, name: op.name, toolId: tool.id, chainSig: chainSig(op), mat: S.project.material };
  viewer.setPath(op.id, null);
  progress(0);
  status(`${op.name}: startet …`);
  refreshTree(); if (S.sel.kind === 'op' && S.sel.id === op.id) updateFooter();
  sim?.stop(true);
  if (!isRotType(op.type) && rotOn(S.project)) { S.results.set(op.id, { ver: op.ver, setupVer: S.setupVer, chainSig: chainSig(op), error: 'Diese Operation gilt nur in der 3-Achs-Einrichtung (Einrichtung → Maschine: 3-Achs).', moves: new Float64Array(0) }); S.computing = null; progress(null); refreshTree(); return nextInQueue(); }
  if (isRotType(op.type)) {
    if (!rotOn(S.project)) { S.results.set(op.id, { ver: op.ver, setupVer: S.setupVer, chainSig: chainSig(op), error: 'Diese Operation braucht die 4-Achs-Einrichtung (Einrichtung → Maschine: 4-Achs).', moves: new Float64Array(0) }); S.computing = null; progress(null); refreshTree(); return nextInQueue(); }
    // Kopien der Bahnen (die Anzeige behält ihre)
    const chain = chainFor(op).map(c => Object.assign({}, c, { tool: JSON.parse(JSON.stringify(c.tool)), moves: c.moves.slice(), A: c.A ? c.A.slice() : new Float64Array(c.moves.length / STRIDE) }));
    const opPlain = JSON.parse(JSON.stringify(op));
    if (op.type === 'rotFlank') opPlain.assumeRoughed = flankPre(op);
    S.worker.postMessage({ cmd: 'rotCompute', jobId, op: opPlain, tool: JSON.parse(JSON.stringify(tool)), chain });
    return;
  }
  const opPlain = JSON.parse(JSON.stringify(op));
  opPlain.boundary.faces = op.boundary.faces?.length ? triOfGroups(new Set(op.boundary.faces)) : [];
  opPlain.boundary.facesEx = op.boundary.facesEx?.length ? triOfGroups(new Set(op.boundary.facesEx)) : [];
  if (op.type === 'engrave' || op.type === 'laser') { try { opPlain.paths = sketchPathsFor(op, stockBox); } catch (err) { console.error(err); opPlain.paths = []; } }
  if (op.type === 'profile' && op.contourFrom === 'edges') opPlain.edgeChains = profileEdgeChains(op);
  if (op.type === 'drill' || op.type === 'thread' || op.type === 'bore') opPlain.holeData = selectedHoles(op).map(({ cx, cy, r, zmin, zmax, internal }) => ({ cx, cy, r, zmin, zmax, internal }));
  // nur Schlichten: vom Rohteil der Operationen davor – oder, wenn davor nicht geschruppt wird bzw. so gewählt,
  // von einem schon geschruppten Teil (Modell + Aufmaß)
  copyOpData(opPlain);   // nur das Modell kopiert: Auswahl am ersten Teil für alle Teile
  if (op.rough === false) opPlain.assumeRoughed = op.finishStart === 'roughed' || (op.finishStart !== 'prev' && !roughedBefore(op));
  const ft = finishToolOf(op);
  if (op.finish && op.finishToolId && op.finishToolId !== op.toolId && !ft) toast(`${op.name}: Schlichtfräser nicht in der Bibliothek – es wird mit dem Schruppfräser geschlichtet.`, 'warn', 6000);
  S.worker.postMessage({ cmd: 'compute', jobId, op: opPlain, tool: JSON.parse(JSON.stringify(tool)), finishTool: ft ? JSON.parse(JSON.stringify(ft)) : null, chain: dependsOnChain(op) ? chainFor(op) : [], material: S.project.material });
}
// NC-Code: Was noch nicht (oder nicht mehr aktuell) berechnet ist, erst rechnen – dann das Fenster öffnen. Sonst fehlt
// z. B. eine Operation, deren Bereich gerade geändert wurde, still im G-Code.
function ncOut() {
  const stale = S.project.ops.filter(o => live(o) && opStatus(o) !== 'fertig');
  if (!stale.length) return openPostDialog();
  status(tr('Vor dem NC-Code: {0} Operation(en) werden berechnet …').replace('{0}', stale.length));
  S.afterQueue = () => openPostDialog();
  for (const o of stale) if (!S.queue.includes(o.id) && S.computing?.opId !== o.id) S.queue.push(o.id);
  refreshTree(); if (!S.computing) nextInQueue();
}
export function cancelCompute() {
  S.afterQueue = null;
  if (!S.computing && !S.queue.length && !S.verifyJob) return;
  S.queue = [];
  const job = S.computing;
  S.computing = null; S.verifyJob = null;
  makeWorker(); setupWorker();
  if (job) { viewer.removePath(job.opId); const r = S.results.get(job.opId); if (r?.moves) showPath(job.opId, r); }
  progress(null); status('Berechnung abgebrochen.');
  refreshTree(); renderProps();
}
export function computeAll() {
  for (const o of S.project.ops) if (live(o) && opStatus(o) !== 'fertig' && !S.queue.includes(o.id)) S.queue.push(o.id);
  if (!S.queue.length) { toast('Alle Operationen sind aktuell.', 'ok'); return; }
  refreshTree(); nextInQueue();
}
// Prüfergebnis gilt nur, solange Einrichtung und Operationen unverändert sind
export function verifySig() {
  return S.setupVer + '|' + S.project.ops.filter(live).map(o => o.id + '@' + o.ver + '/' + (S.results.get(o.id)?.ver ?? '-') + '/' + o.toolId + '/' + (finishToolOf(o)?.id || '')).join('|');
}
export const verifyFresh = () => !!(S.verify && S.verify.sig === verifySig());
export function verifyAll() {
  const chain = [];
  for (const o of S.project.ops) {
    if (!live(o)) continue;
    const r = S.results.get(o.id);
    if (!r || !r.moves || opStatus(o) !== 'fertig') { toast(`„${o.name}“ ist nicht aktuell berechnet – bitte zuerst berechnen.`, 'warn'); return; }
    for (const pt of opParts(o, r)) chain.push({ id: o.id + (pt.part ? '#s' : ''), ver: r.ver, tool: pt.tool, moves: pt.moves, A: pt.A, type: o.type, name: pt.suffix ? `${tr(o.name)} – ${tr(pt.suffix)}` : o.name, adaptive: !pt.part && (o.type === 'adaptive' || o.type === 'rest'), allow: o.type === 'chamfer' ? r.info?.chamferAllow || null : null, pre: r.info?.pre ?? null,
      noGouge: (o.type === 'rotDrill' || o.type === 'rotBore') && (o.rHoles || []).some(q => q.manual),
      under: Math.max(0, ...['stockRadial', 'stockAxial', 'finishStockRadial', 'finishStockAxial'].map(k => -(+o[k] || 0)),   // negatives Aufmaß: gewollt kleiner
        ...(o.type === 'bore' || o.type === 'rotBore' ? [-(o.finishPass && (+o.roughStock || 0) > 0 ? +o.finishStock || 0 : +o.roughStock || 0) + (+o.diaAdjust || 0) / 2] : [])),   // Helix: gewollt größer
      // nur Schlichten mit „Teil ist schon geschruppt“: die Prüfung geht dort wie die Rechnung vom geschruppten Teil aus
      roughed: !pt.part && o.rough === false && !rotOn(S.project) && (o.finishStart === 'roughed' || (o.finishStart !== 'prev' && !roughedBefore(o))) ? [+o.stockRadial || 0, +o.stockAxial || 0] : null });
  }
  if (!chain.length) { toast('Keine berechneten Operationen vorhanden.', 'warn'); return; }
  const jobId = jobSeq++;
  S.verifyJob = jobId; S.verifyJobSig = verifySig();
  progress(0); status('Prüfung läuft …');
  if (rotOn(S.project)) {
    if (chain.some(c => !c.A)) { toast('3-Achs-Operationen lassen sich in der 4-Achs-Einrichtung nicht prüfen – bitte entfernen oder ausschalten.', 'warn', 8000); S.verifyJob = null; progress(null); return; }
    S.worker.postMessage({ cmd: 'rotVerify', jobId, chain: chain.map(c => Object.assign({}, c, { tool: JSON.parse(JSON.stringify(c.tool)), moves: c.moves.slice(), A: c.A.slice() })) });
    return;
  }
  S.worker.postMessage({ cmd: 'verify', jobId, chain, holderD: +S.project.holderD || 16 });
}

// ---------------------------------------------------------------------------
// Modell laden
async function importModel(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  status(`Lade ${file.name} …`);
  let mesh;
  try {
    if (ext === 'stl') mesh = parseSTL(file.data);
    else if (ext === 'obj') mesh = parseOBJ(file.data);
    else if (ext === 'dae') mesh = await parseDAE(file.data);   // Collada, z. B. aus SketchUp
    else if (['step', 'stp', 'iges', 'igs'].includes(ext)) mesh = await importStep(file.data, ext);
    else if (ext === 'dxf' || ext === 'svg') {
      // 2D-Zeichnung: im Fenster wählen, was daraus wird (Teil, Taschen, Platte); die Linien bleiben fürs Gravieren
      const polys = readSketch(file);
      status('');
      sketchImportDialog(file, polys, ({ pos, sketch, name }) => {
        setModel({ name, orig: pos, origGroups: computeFaceGroups(pos), rot: [0, 0, 0], scale: 1, placeOnBed: true, pos: null, groups: null, sketch });
        toast(`${name}: ${sketch.length} ${tr('Linienzüge')}, ${pos.length / 9} ${tr('Dreiecke')}.`, 'ok');
      });
      return;
    }
    else throw new Error('Unbekanntes Format: ' + ext);
  } catch (err) { toast('Import fehlgeschlagen: ' + err.message, 'err', 8000); status('Import fehlgeschlagen.'); return; }
  const groups = mesh.faceIds && mesh.faceIds.some(v => v >= 0) ? mesh.faceIds : computeFaceGroups(mesh.pos);
  const nOps = S.project.model ? allOps().length : 0;
  setModel({ name: file.name, orig: mesh.pos, origGroups: groups, rot: [0, 0, 0], scale: 1, placeOnBed: true, pos: null, groups: null });
  if (nOps) toast(tr('Modell ersetzt: {0}. {1} Operation(en) bleiben und werden neu gerechnet; gewählte Flächen bitte neu wählen.').replace('{0}', file.name).replace('{1}', nOps), 'ok', 8000);
  else toast(`${file.name}: ${mesh.pos.length / 9} Dreiecke geladen.`, 'ok');
}
function importStep(data, ext) {
  return new Promise((res, rej) => {
    const w = new Worker(new URL('../worker/step-worker.js', import.meta.url));
    w.onmessage = (e) => { w.terminate(); if (e.data.ok) { try { res(fromOcct(e.data.res)); } catch (err) { rej(err); } } else rej(new Error(e.data.error)); };
    w.onerror = (e) => { w.terminate(); rej(new Error(e.message || 'STEP-Import fehlgeschlagen')); };
    w.postMessage({ data, ext });
  });
}
// Das Rohteil liegt immer achsparallel auf dem Maschinentisch. „Rohteil drehen“ dreht deshalb
// das Modell im Rohteil um den Gegenwinkel (die Ansicht dreht mit, so wirkt es wie ein gedrehtes Rohteil).
export function applyModelTransform() {
  const m = S.project.model;
  const t = transformedModel(m, m.rot, +S.project.stock.rot || 0);
  m.rzEff = t.rzEff; m.shift = t.shift;
  m.pos = t.pos; m.groups = m.origGroups; m.box = null; m.holes = null;
}
// Modell in Maschinenlage: Drehung rot, Rohteil-Drehung stockRot (wirkt als Gegendrehung um Z), aufs Bett gesetzt
function transformedModel(m, rot, stockRot) {
  const rzEff = rot[2] - stockRot;
  const pos = transformMesh(m.orig, { rx: rot[0], ry: rot[1], rz: rzEff, scale: m.scale || 1 });
  let shift = [0, 0, 0];
  if (m.placeOnBed !== false) {
    const b = meshBounds(pos);
    const dx = -(b.xmin + b.xmax) / 2, dy = -(b.ymin + b.ymax) / 2, dz = -b.zmin;
    for (let i = 0; i < pos.length; i += 3) { pos[i] += dx; pos[i + 1] += dy; pos[i + 2] += dz; }
    shift = [dx, dy, dz];
  }
  return { pos, shift, rzEff };
}
// Modell je Achse strecken (Knopf „Skalieren“ an der Seite): Faktoren je Achse der Datei in m.stretch; das Netz der Datei
// bleibt in m.origRaw, m.orig ist das gestreckte Netz – Drehung, Maßstab (Einheit) und Lage wirken darauf wie gewohnt
function setStretch(m, st) {
  const base = m.origRaw || m.orig, f = (st || [1, 1, 1]).map(v => Math.max(0.01, +v || 1));
  if (f.every(v => Math.abs(v - 1) < 1e-9)) { m.orig = base; delete m.origRaw; delete m.stretch; return; }
  const out = new Float32Array(base.length);
  for (let i = 0; i < base.length; i += 3) { out[i] = base[i] * f[0]; out[i + 1] = base[i + 1] * f[1]; out[i + 2] = base[i + 2] * f[2]; }
  m.origRaw = base; m.orig = out; m.stretch = f;
}
// Maschinenachse i (X, Y, Z im Bild) → Achse der Datei (nach der Drehung des Modells); schräg gedreht: die nächste
function stretchAxes() {
  const R = modelMat(), ax = [0, 1, 2].map(i => { let k = 0; for (let j = 1; j < 3; j++) if (Math.abs(R[i][j]) > Math.abs(R[i][k])) k = j; return k; });
  return new Set(ax).size === 3 ? ax : [0, 1, 2];
}
const stretchAligned = () => modelMat().every(r => r.every(v => Math.abs(v) < 1e-6 || Math.abs(Math.abs(v) - 1) < 1e-6));
// Faktoren in Maschinenachsen setzen (1 = 100 %)
export function applyStretch(mf) {
  const p = S.project, m = p.model; if (!m || S.nestOn || (p.sides && p.side > 0)) return;
  const ax = stretchAxes(), f = (m.stretch || [1, 1, 1]).slice();
  ax.forEach((k, i) => { f[k] = Math.max(0.01, +mf[i] || 1); });
  setStretch(m, f);
  if (p.rotary) delete p.rotary.center;
  applyModelTransform(); S.results.clear(); for (const op of p.ops) op.ver++;
  modelChanged(true); markDirty(); renderScaleBox();
}
const stretchNow = () => { const m = S.project.model, f = m?.stretch || [1, 1, 1]; return stretchAxes().map(k => f[k]); };
// Fenster „Modell skalieren“ neben den Ansichtsknöpfen: X, Y, Z in %, neue Größe in mm, Haken „Alle Achsen gleich“
let scaleUniform = true;
function toggleScaleBox(force) {
  let el = document.getElementById('scalebox');
  const on = force !== undefined ? force : !el;
  if (!on) { el?.remove(); $('#nav-skalieren')?.classList.remove('on'); return; }
  const p = S.project;
  if (!p.model) { toast(tr('Zuerst ein Modell importieren.'), 'warn'); return; }
  if (S.nestOn || (p.sides && p.side > 0)) { toast(tr('Skalieren geht in der ersten Aufspannung (Teil 1) – es gilt für alle Aufspannungen und die Aufnahme.'), 'warn', 6000); return; }
  if (!el) { el = h('div', { id: 'scalebox' }); $('#view').append(el); }
  $('#nav-skalieren')?.classList.add('on');
  renderScaleBox();
}
function renderScaleBox() {
  const el = document.getElementById('scalebox'); if (!el) return;
  const p = S.project, m = p.model; if (!m || S.nestOn || (p.sides && p.side > 0)) { toggleScaleBox(false); return; }
  const mb = modelBox(), f = stretchNow(), pc = f.map(v => Math.round(v * 100000) / 1000);
  const btn = $('#nav-skalieren'), vb = $('#view').getBoundingClientRect(), br = btn?.getBoundingClientRect();
  if (br) { el.style.top = Math.max(8, br.top - vb.top - 60) + 'px'; el.style.left = (br.right - vb.left + 10) + 'px'; }
  el.innerHTML = '';
  const uni = h('input', { type: 'checkbox', id: 'scale-uni' }); uni.checked = scaleUniform;
  uni.onchange = () => { scaleUniform = uni.checked; if (scaleUniform && !(f[0] === f[1] && f[1] === f[2])) applyStretch([f[0], f[0], f[0]]); else renderScaleBox(); };
  const size = [mb.xmax - mb.xmin, mb.ymax - mb.ymin, mb.zmax - mb.zmin];
  const row = (i, ax) => {
    const inp = h('input', { class: 'text', id: 'scale-' + ax.toLowerCase(), value: fmt(pc[i], 3), inputmode: 'decimal' });
    const set = () => { const v = parseNum(inp.value); if (!(v > 0)) { inp.value = fmt(pc[i], 3); return; } const k = v / 100; applyStretch(scaleUniform ? [k, k, k] : f.map((o, j) => (j === i ? k : o))); };
    inp.onchange = set; inp.onkeydown = (e) => { if (e.key === 'Enter') inp.blur(); };
    // Größe in mm (wie im Slicer): Faktor dieser Achse so, dass das Modell genau so groß wird; mit Haken alle im gleichen Verhältnis
    const mm = h('input', { class: 'text', id: 'scale-' + ax.toLowerCase() + 'mm', value: fmt(size[i], 3), inputmode: 'decimal' });
    const setMm = () => { const v = parseNum(mm.value); if (!(v > 0) || !(size[i] > 1e-9)) { mm.value = fmt(size[i], 3); return; } const r = v / size[i]; applyStretch(scaleUniform ? f.map(o => o * r) : f.map((o, j) => (j === i ? o * r : o))); };
    mm.onchange = setMm; mm.onkeydown = (e) => { if (e.key === 'Enter') mm.blur(); };
    return h('div', { class: 'sb-row' }, h('b', {}, ax), inp, h('span', { class: 'unit' }, '%'), mm, h('span', { class: 'unit' }, 'mm'));
  };
  el.append(...[h('div', { class: 'sb-h' }, h('b', {}, tr('Modell skalieren')), h('button', { class: 'btn small', title: tr('Schließen'), onclick: () => toggleScaleBox(false) }, '✕')),
    h('label', { class: 'sb-uni' }, uni, tr('Alle Achsen gleich')),
    h('div', { class: 'sb-cap' }, h('span'), h('span', { style: 'text-align:right' }, tr('Skalierung')), h('span'), h('span', { style: 'text-align:right' }, tr('Größe')), h('span')),
    row(0, 'X'), row(1, 'Y'), row(2, 'Z'),
    !stretchAligned() ? h('div', { class: 'note warn' }, tr('Das Modell ist schräg gedreht: gestreckt wird entlang der Achsen der Datei, die X, Y und Z am nächsten liegen.')) : null,
    h('div', { class: 'btnrow' }, h('button', { class: 'btn small', id: 'scale-reset', onclick: () => applyStretch([1, 1, 1]) }, tr('Zurücksetzen (100 %)')))].filter(Boolean));
}
export function modelHoles() {
  const m = S.project.model; if (!m) return [];
  if (!m.holes) m.holes = findHoles(m.pos, m.groups);
  return m.holes;
}
// gewählte Bohrungen; gezeichnete Formen im Reiter „Bereich“ wirken auch hier (Bohrungsmitte innerhalb bzw. nicht im Ausschluss)
export function selectedHoles(op) { const set = new Set(op.holes || []); return modelHoles().filter(hh => hh.groups.some(g => set.has(g)) && pointInRegion(op.boundary, hh.cx, hh.cy)); }
// Rohteil um Z drehen (Grad, gegen den Uhrzeigersinn von oben gesehen)
function setStockRotation(deg) {
  const p = S.project, m = p.model, st = p.stock;
  deg = ((deg % 360) + 540) % 360 - 180;
  if (!m || Math.abs(deg - (+st.rot || 0)) < 1e-9) return;
  const oldRz = m.rzEff ?? m.rot[2], oldD = m.shift || [0, 0, 0];
  st.rot = Math.round(deg * 1000) / 1000;
  applyModelTransform();
  const a = (m.rzEff - oldRz) * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), nd = m.shift;
  const map = (x, y) => { const X = x - oldD[0], Y = y - oldD[1]; return [X * ca - Y * sa + nd[0], X * sa + Y * ca + nd[1]]; };
  const right = Math.abs(Math.round(a / (Math.PI / 2)) * (Math.PI / 2) - a) < 1e-9;
  // gezeichnete Bereiche drehen mit dem Modell
  for (const op of p.ops) {
    op.ver++;
    op.boundary.shapes = op.boundary.shapes.map((sh) => {
      if (sh.type === 'circle') { const [x, y] = map(sh.cx, sh.cy); return Object.assign({}, sh, { cx: x, cy: y }); }
      if (sh.type === 'rect') {
        const c = [[sh.x0, sh.y0], [sh.x1, sh.y0], [sh.x1, sh.y1], [sh.x0, sh.y1]].map(([x, y]) => map(x, y));
        if (right) { const xs = c.map(q => q[0]), ys = c.map(q => q[1]); return Object.assign({}, sh, { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }); }
        return { type: 'poly', mode: sh.mode, pts: c };
      }
      return Object.assign({}, sh, { pts: sh.pts.map(([x, y]) => map(x, y)) });
    });
  }
  // Ansicht mitdrehen: das Modell bleibt auf dem Bildschirm stehen, das Rohteil dreht sich
  const cam = viewer.camera, t = viewer.controls.target;
  const [cx, cy] = map(cam.position.x, cam.position.y), [tx, ty] = map(t.x, t.y);
  cam.position.x = cx; cam.position.y = cy; t.x = tx; t.y = ty;
  viewer.controls.update();
  S.results.clear(); for (const id of [...viewer.pathObjs.keys()]) viewer.removePath(id);
  modelChanged(false);
}
// --- Modell frei drehen. Drehung R = Rz·Ry·Rx (wie transformMesh), Winkel in Grad.
const mmul = (A, B) => A.map((r, i) => [0, 1, 2].map(j => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
function axisMat(ax, deg) {
  const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return ax === 0 ? [[1, 0, 0], [0, c, -s], [0, s, c]] : ax === 1 ? [[c, 0, s], [0, 1, 0], [-s, 0, c]] : [[c, -s, 0], [s, c, 0], [0, 0, 1]];
}
const eulerMat = ([x, y, z]) => mmul(axisMat(2, z), mmul(axisMat(1, y), axisMat(0, x)));
function matEuler(R) {
  const d = 180 / Math.PI, b = Math.asin(Math.max(-1, Math.min(1, -R[2][0])));
  if (Math.abs(Math.cos(b)) > 1e-7) return [Math.atan2(R[2][1], R[2][2]) * d, b * d, Math.atan2(R[1][0], R[0][0]) * d];
  return [0, b * d, Math.atan2(-R[0][1], R[1][1]) * d];
}
// Winkel säubern: -180 … 180, Rundungsreste weg (89.9999999 → 90)
const cleanAng = (a) => { a = ((a % 360) + 540) % 360 - 180; a = Math.round(a * 1e4) / 1e4; return a === -180 ? 180 : (Object.is(a, -0) ? 0 : a); };
function setModelRot(rot) {
  const m = S.project.model; if (!m) return;
  const r = rot.map(v => cleanAng(+v || 0));
  if (r.every((v, i) => v === m.rot[i])) return;
  m.rot = r;
  applyModelTransform();
  S.results.clear(); for (const id of [...viewer.pathObjs.keys()]) viewer.removePath(id);
  for (const op of S.project.ops) op.ver++;
  modelChanged(true);
}
// Drehung um eine Achse des Maschinentischs (nicht um die gedrehte Modellachse)
function rotateModelWorld(Rw) { const m = S.project.model; if (m) setModelRot(matEuler(mmul(Rw, eulerMat(m.rot)))); }
// Fläche anklicken → nach oben (+Z) bzw. auf den Tisch (−Z)
function faceNormal(f) {
  const m = S.project.model, P = m.pos, G = m.groups;
  const triN = (t) => { const o = t * 9; const ux = P[o + 3] - P[o], uy = P[o + 4] - P[o + 1], uz = P[o + 5] - P[o + 2], vx = P[o + 6] - P[o], vy = P[o + 7] - P[o + 1], vz = P[o + 8] - P[o + 2]; return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]; };
  let n = [0, 0, 0], area = 0;
  if (G) for (let t = 0; t < G.length; t++) if (G[t] === f.group) { const c = triN(t); n[0] += c[0]; n[1] += c[1]; n[2] += c[2]; area += Math.hypot(c[0], c[1], c[2]); }
  // gewölbte Fläche (Zylinder …): Normale des angeklickten Dreiecks
  if (!area || Math.hypot(n[0], n[1], n[2]) < 0.9 * area) n = triN(f.tri);
  const l = Math.hypot(n[0], n[1], n[2]) || 1;
  return n.map(v => v / l);
}
// Drehung, die die Richtung n auf t dreht (kürzester Weg; Gegenrichtung: 180° um X)
function rotTo(n, t) {
  const k = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]];
  const sn = Math.hypot(...k), cs = n[0] * t[0] + n[1] * t[1] + n[2] * t[2];
  if (sn < 1e-9) return cs > 0 ? [[1, 0, 0], [0, 1, 0], [0, 0, 1]] : axisMat(0, 180);
  const [x, y, z] = k.map(v => v / sn), a = Math.atan2(sn, cs), c = Math.cos(a), s = Math.sin(a), C = 1 - c;
  return [[c + x * x * C, x * y * C - z * s, x * z * C + y * s], [y * x * C + z * s, c + y * y * C, y * z * C - x * s], [z * x * C - y * s, z * y * C + x * s, c + z * z * C]];
}
// Aufspannung k > 1: angeklickte Fläche nach oben – das ganze Werkstück wird gedreht
function startSideUpPick() {
  if (S.pickMode === 'side-up') { endPick(); renderProps(); return; }
  endPick(); toggleMeasure(false);
  S.pickMode = 'side-up';
  const hint = $('#hint');
  hint.innerHTML = ''; hint.append(tr('Fläche anklicken, die nach oben zur Spindel zeigen soll.') + ' ', h('button', { class: 'btn small', onclick: () => { endPick(); renderProps(); } }, 'Abbrechen'));
  hint.classList.add('on');
  viewer.setMode('faces', { onFace: (f) => { endPick(); const p = S.project; setTurn(mmul(rotTo(faceNormal(f), [0, 0, 1]), sideTurn(p.sides[p.side]))); renderProps(); }, onCancel: () => { endPick(); renderProps(); } });
  renderProps();
}
function orientFace(f, dir) {
  const m = S.project.model, sr = (+S.project.stock.rot || 0);
  // Normale in Modellrichtung (ohne Rohteil-Drehung, die als zusätzliche Z-Drehung wirkt)
  const nc = faceNormal(f), Rz = axisMat(2, sr);
  const n = [0, 1, 2].map(i => Rz[i][0] * nc[0] + Rz[i][1] * nc[1] + Rz[i][2] * nc[2]);
  const t = [0, 0, dir === 'down' ? -1 : 1];
  const k = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]];
  const sn = Math.hypot(...k), cs = n[0] * t[0] + n[1] * t[1] + n[2] * t[2];
  let Ra;
  if (sn < 1e-9) Ra = cs > 0 ? [[1, 0, 0], [0, 1, 0], [0, 0, 1]] : axisMat(0, 180);
  else {
    // Rodrigues: Drehung um k um den Winkel zwischen n und t
    const [x, y, z] = k.map(v => v / sn), a = Math.atan2(sn, cs), c = Math.cos(a), s = Math.sin(a), C = 1 - c;
    Ra = [[c + x * x * C, x * y * C - z * s, x * z * C + y * s], [y * x * C + z * s, c + y * y * C, y * z * C - x * s], [z * x * C - y * s, z * y * C + x * s, c + z * z * C]];
  }
  setModelRot(matEuler(mmul(Ra, eulerMat(m.rot))));
}
function startOrientPick(dir) {
  const mode = 'orient-' + dir;
  if (S.pickMode === mode) { endPick(); renderProps(); return; }
  endPick(); toggleMeasure(false);
  S.pickMode = mode;
  const hint = $('#hint');
  hint.innerHTML = ''; hint.append(dir === 'up' ? 'Fläche anklicken, die nach oben zur Spindel zeigen soll.' : 'Fläche anklicken, mit der das Modell auf dem Tisch liegen soll.', h('button', { class: 'btn small', onclick: () => { endPick(); renderProps(); } }, 'Abbrechen'));
  hint.classList.add('on');
  viewer.setMode('faces', { onFace: (f) => { endPick(); orientFace(f, dir); renderProps(); }, onCancel: () => { endPick(); renderProps(); } });
  renderProps();
}
function setModel(m) {
  if (S.nestOn) exitNest();
  if (S.project.sides && S.project.side > 0 && S.project.model) switchSide(0);
  const old = S.project.model, base = (n) => n.replace(/\.[^.]+$/, '');
  if (old && S.project.name === base(old.name)) S.project.name = 'Neues Projekt';
  S.project.model = m;
  S.project.mods = [];   // Flächen gehören zum alten Modell
  for (const op of allOps()) op.body = null;
  applyModelTransform();
  S.results.clear(); for (const id of [...viewer.pathObjs.keys()]) viewer.removePath(id);
  for (const op of S.project.ops) { op.boundary.faces = []; op.boundary.facesEx = []; op.ver++; }
  if (S.project.name === 'Neues Projekt') S.project.name = m.name.replace(/\.[^.]+$/, '');
  S.project.post.programName = S.project.name;
  modelChanged(true);   // legt auch den Eintrag im Verlauf an (Modell laden lässt sich zurücknehmen)
}
// ---------------------------------------------------------------------------
// Aufspannungen: Aufspannung 1 legt Rohteil und Lage des Modells fest. Jede weitere ist das ganze Werkstück (Teil +
// Rohteil) in einer anderen Lage auf dem Tisch – gedreht um turn (3 × 3, gegenüber Aufspannung 1), z. B. gewendet um X
// oder Y, auf die Seite gelegt, oder eine angeklickte Fläche nach oben. Nullpunkt und Operationen hat jede selbst. Jede
// rechnet vom Material nach allen vorherigen Aufspannungen aus (genau, in jeder Lage).
// Aktive Aufspannung: Felder direkt im Projekt; die anderen liegen in p.sides[i] (die aktive behält dort turn und Name).
export const sideName = (i) => `${tr('Aufspannung')} ${i + 1}`;
export const SIDE_NAMES = ['Aufspannung 1', 'Aufspannung 2'];   // (alte Bezeichnungen der zwei Seiten)
// Lagen zum Anlegen und Nachdrehen (Drehung um eine Tischachse)
export const TURNS = [['x180', 'gewendet um X (vorne ↔ hinten)', 0, 180], ['y180', 'gewendet um Y (links ↔ rechts)', 1, 180],
  ['xm90', 'vordere Seite nach oben', 0, -90], ['xp90', 'hintere Seite nach oben', 0, 90], ['yp90', 'linke Seite nach oben', 1, 90], ['ym90', 'rechte Seite nach oben', 1, -90]];
export const FLIPS = TURNS.slice(0, 2).map(t => [t[0][0], t[1]]);
const I3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const turnOf = (key) => { if (key === 'z90') return axisMat(2, 90); const t = TURNS.find(x => x[0] === key); return t ? axisMat(t[2], t[3]) : I3; };
const cleanMat = (M) => M.map(r => r.map(v => (Math.abs(v) < 1e-9 ? 0 : Math.abs(Math.abs(v) - 1) < 1e-9 ? Math.sign(v) : v)));
function sideTurn(sd) { return sd?.turn || (sd?.flip ? axisMat(sd.flip === 'y' ? 1 : 0, 180) : I3); }
function sideStash(p) {
  const o = { ops: p.ops, ...originOf(p) };
  if (p.side === 0) { o.stock = JSON.parse(JSON.stringify(p.stock)); o.modelRot = [...p.model.rot]; }
  else { const sd = p.sides[p.side] || {}; o.turn = sideTurn(sd); if (sd.name) o.name = sd.name; if (sd.stockSrc) o.stockSrc = sd.stockSrc; }
  return o;
}
// Rohteil einer Aufspannung k > 1: Standard „Material nach den vorherigen Aufspannungen“ (null); „model“ = genau das
// 3D-Modell (+ Zugabe, z. B. Teil ist fertig und wird nur nachgeschlichtet oder ein paar Zehntel ins Minus gefräst);
// „box“ = neuer Quader mit Aufmaß um das Modell (anderes Rohmaterial eingespannt)
function stockSrcOf(j) { const c = j > 0 ? S.project.sides?.[j]?.stockSrc : null; return c && (c.src === 'model' || c.src === 'box') ? c : null; }
function sideStockFor(j, derived) {
  const c = stockSrcOf(j); if (!c) return derived;
  const a = Math.max(0, +c.allow || 0), base = { mode: 'offset', dx: 0, dy: 0, dz: 0, rot: 0, srot: [0, 0, 0] };
  return c.src === 'model' ? Object.assign(base, { offX: a, offY: a, offTop: a, offBottom: 0 })
    : Object.assign(base, { offX: Math.max(0, +c.offX || 0), offY: Math.max(0, +c.offY || 0), offTop: Math.max(0, +c.offTop || 0), offBottom: Math.max(0, +c.offBottom || 0) });
}
// Mehrere gleiche Teile (Kopien im Raster), zwei Arten (p.copies.mode):
// - 'stock' (Modell mit Rohteil): je Teil ein eigenes Rohteil. Die Werkzeugwege werden je Kopie um (Rohteilbreite +
//   Abstand) versetzt; im Bild als Kopien sichtbar, im NC-Code alle Teile. Alte Projekte ohne mode sind so.
// - 'model' (nur das Modell, seit 30.11.2026): alle Teile liegen in EINEM Rohteil. Das Netz wird für den Rechner
//   vervielfacht und alle Bahnen über alle Teile zusammen gerechnet – so kann keine Bahn ein Nachbarteil anfräsen,
//   Simulation und Prüfung sehen alle Teile. Gewählte Flächen, Bohrungen, Kanten und Formen am ersten Teil gelten für alle.
const copyN = (c) => [Math.max(1, Math.round(+c?.nx || 1)), Math.max(1, Math.round(+c?.ny || 1))];
export const copyMode = (p = S.project) => p?.copies?.mode === 'model' ? 'model' : 'stock';
export function copiesOn(p = S.project) { const ni = nestCopyInfo(p); if (ni) return ni.offs.length > 1 || ni.offs.some(o => o[0] || o[1]); const c = p?.copies; return !!(c && c.on && copyMode(p) === 'stock' && !S.nestOn && !rotOn(p) && (Math.round(+c.nx) > 1 || Math.round(+c.ny) > 1)); }
export function copyPitch(p = S.project) { const st = stockBox(), c = p.copies; return st ? [st.xmax - st.xmin + Math.max(0, +c.gapX || 0), st.ymax - st.ymin + Math.max(0, +c.gapY || 0)] : [0, 0]; }
const gridOffsets = (c, px, py) => { const [nx, ny] = copyN(c), out = []; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) out.push([i * px, j * py]); return out; };
export function copyOffsets(p = S.project) {
  const ni = nestCopyInfo(p); if (ni) return copiesOn(p) ? ni.offs : [];
  if (!copiesOn(p)) return [];
  const [px, py] = copyPitch(p);
  return gridOffsets(p.copies, px, py);
}
// nur das Modell kopieren: nicht bei 4-Achs, Negativ-Aufnahme und mehreren Aufspannungen
export function modelCopiesAllowed(p = S.project) { return !!p?.model && !S.nestOn && !rotOn(p) && (!p.sides || p.side === 0); }
// Aufspannung 1 hat mehrere Teile in einem Rohteil (unabhängig davon, welche Aufspannung gerade offen ist). Die folgenden
// Aufspannungen bearbeiten je ein einzelnes, herausgetrenntes Teil (z. B. in der Negativ-Aufnahme): ihr Rohteil ist nur
// der Bereich des ersten Teils (Umriss + halber Abstand), nicht das ganze Brett mit den Nachbarteilen.
function side0ModelCopies(p = S.project) { const c = p?.copies; if (!p?.model || !c?.on || copyMode(p) !== 'model' || rotOn(p)) return false; const [nx, ny] = copyN(c); return nx * ny > 1; }
export function modelCopiesOn(p = S.project) { const c = p?.copies; if (!c?.on || copyMode(p) !== 'model' || !modelCopiesAllowed(p)) return false; const [nx, ny] = copyN(c); return nx * ny > 1; }
// Versatz aus dem echten Umriss von oben (src/core/arrange.js), wahlweise jedes zweite Teil um 180° gedreht (flip).
// Profile je Netz zwischengespeichert, Versätze je Einstellung.
const ARR = new WeakMap();
function arrOf(pos) { let a = ARR.get(pos); if (!a) ARR.set(pos, a = { pr: profiles(pos), pitch: new Map() }); return a; }
const copyShift = (c) => (c.flip === 'x' || c.flip === 'y') ? +c.flipShift || 0 : 0;   // Verschiebung der gedrehten Teile (mm)
const copyCfg = (c, over = {}) => { const [nx, ny] = copyN(c); return Object.assign({ gapX: Math.max(0, +c.gapX || 0), gapY: Math.max(0, +c.gapY || 0), nx, ny, flip: c.flip || 'none', shift: copyShift(c) }, over); };
export function modelCopyPitch(p = S.project, c = p.copies) {
  const m = p.model; if (!m?.pos) return [0, 0];
  const a = arrOf(m.pos), cfg = copyCfg(c), key = JSON.stringify(cfg);
  if (!a.pitch.has(key)) { if (a.pitch.size > 64) a.pitch.clear(); a.pitch.set(key, arrangePitch(a.pr, cfg)); }
  return a.pitch.get(key);
}
// Lage der Teile [dx, dy, gedreht (0/1)] – gedrehte Teile drehen um die Mitte ihres Rechtecks
const modelGrid = (c, px, py) => {
  const [nx, ny] = copyN(c), fl = c.flip || 'none', [sx, sy] = flipShiftXY(fl, copyShift(c)), out = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const r = flipped(fl, i, j) ? 1 : 0; out.push([i * px + r * sx, j * py + r * sy, r]); }
  return out;
};
export function modelCopyOffsets(p = S.project) {
  if (!modelCopiesOn(p)) return [];
  const [px, py] = modelCopyPitch(p);
  return modelGrid(p.copies, px, py);
}
const copyCenter = () => { const mb = modelBox(); return mb ? [(mb.xmin + mb.xmax) / 2, (mb.ymin + mb.ymax) / 2] : [0, 0]; };
// Punkt (x, y) des ersten Teils → Lage im Teil o
const copyXY = (x, y, o, C) => o[2] ? [2 * C[0] - x + o[0], 2 * C[1] - y + o[1]] : [x + o[0], y + o[1]];
// Netz je Versatz einmal (Original zuerst – Dreieck t von Teil k hat die Nummer t + k·Dreiecke)
function repMesh(pos, offs) {
  if (!pos || offs.length < 2) return pos;
  const n = pos.length, out = new Float32Array(n * offs.length), C = copyCenter();
  offs.forEach(([dx, dy, r], k) => {
    const b = k * n, ax = r ? 2 * C[0] + dx : dx, ay = r ? 2 * C[1] + dy : dy, sg = r ? -1 : 1;
    for (let i = 0; i < n; i += 3) { out[b + i] = ax + sg * pos[i]; out[b + i + 1] = ay + sg * pos[i + 1]; out[b + i + 2] = pos[i + 2]; }
  });
  return out;
}
function boxWithCopies(mb, offs) {
  if (!mb || offs.length < 2) return mb;
  // Versätze können negativ sein (gedrehte Teile nach vorne/links verschoben)
  return Object.assign({}, mb, { xmin: mb.xmin + Math.min(...offs.map(o => o[0])), ymin: mb.ymin + Math.min(...offs.map(o => o[1])), xmax: mb.xmax + Math.max(...offs.map(o => o[0])), ymax: mb.ymax + Math.max(...offs.map(o => o[1])) });
}
// Auswahl am ersten Teil (Flächen, Bohrungen, Kanten, Formen, Gravur) für alle Teile übernehmen. Was außerhalb des
// ersten Teils liegt (z. B. eine Form um alle Teile), bleibt wie gezeichnet.
function copyOpData(opPlain) {
  const offs = modelCopyOffsets(); if (offs.length < 2) return;
  const mb = modelBox(), c = S.project.copies, gx = Math.max(0, +c.gapX || 0) / 2, gy = Math.max(0, +c.gapY || 0) / 2;
  const first = (x, y) => x < mb.xmax + gx && y < mb.ymax + gy;
  const T = S.project.model.pos.length / 9, b = opPlain.boundary, C = copyCenter();
  for (const k of ['faces', 'facesEx']) if (b?.[k]?.length) { const f = b[k]; b[k] = offs.flatMap((_, i) => f.map(t => t + i * T)); }
  const rep = (arr, ctr, move) => (arr || []).flatMap(it => { const q = ctr(it); return q && first(q[0], q[1]) ? offs.map((o, i) => i ? move(structuredClone(it), o) : it) : [it]; });
  const mid2 = (P, st) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i + 1 < P.length; i += st) { x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); y0 = Math.min(y0, P[i + 1]); y1 = Math.max(y1, P[i + 1]); } return x0 <= x1 ? [(x0 + x1) / 2, (y0 + y1) / 2] : null; };
  const moveFlat = (P, st, o) => { for (let i = 0; i + 1 < P.length; i += st) { const q = copyXY(P[i], P[i + 1], o, C); P[i] = q[0]; P[i + 1] = q[1]; } return P; };
  const moveShp = (s, o) => {
    if (s.type === 'rect') { const a = copyXY(s.x0, s.y0, o, C), e = copyXY(s.x1, s.y1, o, C); Object.assign(s, { x0: a[0], y0: a[1], x1: e[0], y1: e[1] }); }
    else if (s.type === 'circle') { const a = copyXY(s.cx, s.cy, o, C); s.cx = a[0]; s.cy = a[1]; }
    else if (s.pts) s.pts = s.pts.map(([x, y]) => copyXY(x, y, o, C));
    return s;
  };
  if (b?.shapes?.length) b.shapes = rep(b.shapes, (s) => s.type === 'rect' ? [(s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2] : s.type === 'circle' ? [s.cx, s.cy] : s.pts?.length ? mid2(s.pts.flat(), 2) : null, moveShp);
  if (opPlain.paths) opPlain.paths = rep(opPlain.paths, (pa) => mid2(pa.pts, 2), (pa, o) => { moveFlat(pa.pts, 2, o); return pa; });
  if (opPlain.edgeChains) opPlain.edgeChains = rep(opPlain.edgeChains, (e) => mid2(e.Q, 3), (e, o) => { e.Q = moveFlat(Array.from(e.Q), 3, o); return e; });
  if (opPlain.holeData) opPlain.holeData = rep(opPlain.holeData, (hh) => [hh.cx, hh.cy], (hh, o) => { const q = copyXY(hh.cx, hh.cy, o, C); return Object.assign(hh, { cx: q[0], cy: q[1] }); });
  for (const k of ['edgePick', 'edgeSkip']) if (Array.isArray(opPlain[k]) && opPlain[k].length) opPlain[k] = rep(opPlain[k], (q) => q, (q, o) => [...copyXY(q[0], q[1], o, C), q[2]]);
}
// Kopien im Bild: bei „nur das Modell“ nur das Modell (die Bahnen gelten schon für alle Teile), sonst Modell, Rohteil, Bahnen
function showCopies(offs = null) {
  const mo = offs || modelCopyOffsets();
  if (mo.length) viewer.setCopies(mo, ['model'], copyCenter()); else viewer.setCopies(copyOffsets());
}
// Signatur dessen, was der Rechner sieht (ändert sie sich, rechnen alle Operationen neu)
const modelCopySig = () => JSON.stringify(modelCopyOffsets());
function copiesSetupChanged() { for (const op of S.project.ops) op.ver++; stockChanged(); }
// Pfeile im Bild: am letzten Teil ziehen – die Teile verteilen sich gleichmäßig zwischen dem ersten und dem Pfeil.
// Steht in einer Richtung erst ein Teil, zieht der Pfeil ein zweites heraus.
let copyGizmoCbs = null;
function copyGizmoPos() {
  const mb = modelBox(); if (!mb) return null;
  const offs = modelCopyOffsets(), [dx, dy] = offs.length ? offs[offs.length - 1] : [0, 0];
  return [(mb.xmin + mb.xmax) / 2 + dx, (mb.ymin + mb.ymax) / 2 + dy, mb.zmax];
}
// Zugstrecke → Anzahl und Versatz je Richtung (kleinster Versatz = Teile berühren sich gerade)
function copyDrag(p, d) {
  const c = p.copies, [nx, ny] = copyN(c), [px, py] = modelCopyPitch(p);
  const minP = arrangePitch(arrOf(p.model.pos).pr, copyCfg(c, { gapX: 0, gapY: 0, nx: 2, ny: 2 }));
  const axis = (n, pt, mn, dd) => n === 1 ? (dd > 2 ? { n: 2, p: Math.max(mn, dd), moved: true } : { n, p: pt, moved: false }) : { n, p: Math.max(mn, pt + dd / (n - 1)), moved: Math.abs(dd) > 1e-9 };
  const ax = axis(nx, px, minP[0], d.x), ay = axis(ny, py, minP[1], d.y);
  return { nx: ax.n, ny: ay.n, px: ax.p, py: ay.p, mx: ax.moved, my: ay.moved };
}
// Abstand (auf 0,1 mm), der zum gezogenen Versatz gehört
function copyGapFor(p, ax, n, target, nOther) {
  const c = p.copies, over = ax ? { ny: n, nx: nOther } : { nx: n, ny: nOther };
  const g = gapForPitch(arrOf(p.model.pos).pr, copyCfg(c, over), ax, target);
  return g == null ? 0 : Math.max(0, Math.round(g * 10) / 10);
}
export function toggleCopyGizmo(force) {
  const on = force !== undefined ? force : !(viewer.gizmoActive && S.gizmoKind === 'copies');
  if (!on || !S.project.model) { if (S.gizmoKind === 'copies' || force === false) { S.gizmoKind = null; viewer.setGizmo(null); } renderProps(); syncGizmoBtn(); return; }
  const p = S.project;
  copyGizmoCbs = {
    onChange: (d) => {
      const v = copyDrag(p, d), c2 = Object.assign({}, p.copies, { nx: v.nx, ny: v.ny });
      showCopies(modelGrid(c2, v.px, v.py));
      status(tr('Teile {0} × {1}, Versatz je Teil X {2} · Y {3} mm').replace('{0}', v.nx).replace('{1}', v.ny).replace('{2}', fmt(v.px)).replace('{3}', fmt(v.py)));
    },
    onEnd: (d) => {
      const before = modelCopySig(), v = copyDrag(p, d), c = p.copies;
      if (v.mx) c.gapX = copyGapFor(p, 0, v.nx, v.px, v.ny);
      if (v.my) c.gapY = copyGapFor(p, 1, v.ny, v.py, v.nx);
      c.nx = v.nx; c.ny = v.ny;
      if (modelCopySig() !== before) copiesSetupChanged(); else { markDirty(); renderProps(); }
      viewer.setGizmo(copyGizmoPos(), copyGizmoCbs, 'translate', { showZ: false });
    },
  };
  S.gizmoKind = 'copies';
  viewer.setGizmo(copyGizmoPos(), copyGizmoCbs, 'translate', { showZ: false });
  renderProps(); syncGizmoBtn();
}
// Teile gleichmäßig im Rohteil verteilen (Rand wie beim ersten Teil); fill: so viele Teile wie bei diesem Abstand passen
function copiesFit(p, fill) {
  const c = p.copies, st = stockBox(), mb = modelBox(); if (!st || !mb) return;
  const res = [], pr = arrOf(p.model.pos).pr;
  for (const [ax, nk, gk, lo, hi, s0, s1] of [[0, 'nx', 'gapX', mb.xmin, mb.xmax, st.xmin, st.xmax], [1, 'ny', 'gapY', mb.ymin, mb.ymax, st.ymin, st.ymax]]) {
    // vom ersten Teil bis zum gleichen Rand auf der anderen Seite; verschobene gedrehte Teile brauchen quer mehr Platz
    const sh = flipShiftXY(c.flip || 'none', copyShift(c))[ax], other = copyN(c)[1 - ax] > 1 ? Math.abs(sh) : 0;
    const w = hi - lo + other, room = (s1 - (lo - s0)) - lo;
    let n = copyN(c)[ax];
    if (fill) { const pt = arrangePitch(pr, copyCfg(c, { [nk]: 2 }))[ax]; n = pt > 0 ? Math.max(1, Math.min(50, Math.floor((room - w) / pt + 1e-9) + 1)) : n; }
    if (n < 2) { c[nk] = n; continue; }
    const g = gapForPitch(pr, copyCfg(c, { [nk]: n }), ax, (room - w) / (n - 1));
    if (g == null) { res.push(tr('In {0} passen {1} Teile nicht ins Rohteil.').replace('{0}', ax ? 'Y' : 'X').replace('{1}', n)); continue; }
    c[nk] = n; c[gk] = Math.floor(g * 100 + 1e-6) / 100;
  }
  if (res.length) toast(res.join(' '), 'warn', 6000);
}
// Aufspannung 2 … in der Aufnahme mit mehreren Taschen: welche Teile bearbeitet werden (je Tasche ein Knopf, Anordnung
// wie von oben gesehen: hinten oben, Tasche 1 vorne links)
function nestPartsGroup(p) {
  const g = h('div', { class: 'grp', id: 'nestparts-grp' }, h('div', { class: 'gt' }, 'Teile in der Aufnahme'));
  if (!p.originNest) { g.append(h('div', { class: 'note warn', id: 'nestparts-origin' }, 'Die Negativ-Aufnahme hat mehrere Taschen. Damit die Teile darin bearbeitet werden, unten beim Werkstück-Nullpunkt „Nullpunkt der Aufnahme“ einschalten.')); return g; }
  const ni = nestCopyInfo(p);
  if (!ni) { const r = nestOriginFor(); g.append(h('div', { class: 'note warn' }, r.ok ? tr('Die Aufnahme hat nur eine Tasche.') : r.err)); return g; }
  const { nm, sel } = ni, t = nm.tile, n = sel.length;
  const set = (s2) => { p.nestSel = s2; markDirty(); showCopies(); renderProps(); };
  const grid = h('div', { class: 'nestsel', style: `grid-template-columns:repeat(${t.nx},minmax(34px,1fr))` });
  for (let j = t.ny - 1; j >= 0; j--) for (let i = 0; i < t.nx; i++) {
    const k = i + j * t.nx;
    grid.append(h('button', { class: 'btn small' + (sel[k] ? ' on' : ''), id: 'nestsel-' + (k + 1), title: tr('Tasche {0}: anklicken = bearbeiten an/aus').replace('{0}', k + 1),
      onclick: () => { const s2 = sel.slice(); s2[k] = !s2[k]; if (!s2.some(Boolean)) { toast(tr('Mindestens ein Teil muss bearbeitet werden.'), 'warn'); return; } set(s2); } }, String(k + 1)));
  }
  g.append(h('div', { class: 'note' }, tr('Gerechnet wird das Teil in Tasche 1 – die Bahnen gelten für jedes gewählte Teil (Tasche 1 vorne links, von oben gesehen). Anklicken schaltet ein Teil an oder aus.')), grid);
  g.append(h('div', { class: 'btnrow' }, h('button', { class: 'btn small', id: 'nestsel-all', onclick: () => set(new Array(n).fill(true)) }, tr('Alle')),
    h('span', { class: 'tsub', id: 'nestsel-n', style: 'align-self:center' }, tr('{0} von {1} Teilen werden bearbeitet.').replace('{0}', sel.filter(Boolean).length).replace('{1}', n))));
  return g;
}
function copiesGroup(p) {
  const c = p.copies || { on: false, mode: 'model', nx: 2, ny: 1, gapX: 5, gapY: 5, order: 'op' };
  const g = h('div', { class: 'grp', id: 'copies-grp' }, h('div', { class: 'gt' }, 'Mehrere Teile (Kopien)'));
  const ch = (k, v) => {
    const before = modelCopySig();
    c[k] = k === 'nx' || k === 'ny' ? Math.max(1, Math.min(50, Math.round(v))) : v; p.copies = c;
    if (modelCopySig() !== before) copiesSetupChanged(); else { markDirty(); renderProps(); }
    if (viewer.gizmoActive && S.gizmoKind === 'copies') { if (modelCopiesAllowed(p) && c.on && copyMode(p) === 'model') viewer.setGizmo(copyGizmoPos(), copyGizmoCbs, 'translate', { showZ: false }); else toggleCopyGizmo(false); }
  };
  g.append(field({ key: 'on', label: 'Mehrere gleiche Teile', type: 'bool', tip: 'An: Das Teil wird mehrmals gefräst – nebeneinander (X) und hintereinander (Y). Entweder liegen alle Teile in einem Rohteil (nur das Modell wird kopiert) oder jedes Teil hat sein eigenes Rohteil (z. B. mehrere Rohteile gespannt). Im NC-Code werden alle Teile gefräst, vom Nullpunkt des ersten Teils aus.' }, c, ch));
  if (c.on) {
    const model = copyMode(p) === 'model';
    g.append(field({ key: 'mode', label: 'Was wird kopiert', type: 'sel', options: [['model', 'Nur das Modell (alle Teile in einem Rohteil)'], ['stock', 'Modell mit Rohteil (je Teil ein Rohteil)']], tip: '„Nur das Modell“: Die Teile liegen nebeneinander in dem einen Rohteil; die Bahnen werden für alle Teile zusammen gerechnet, Simulation und Prüfung zeigen alle Teile. „Modell mit Rohteil“: Jedes Teil hat sein eigenes Rohteil (z. B. mehrere Rohteile nebeneinander gespannt); die Bahnen des ersten Teils werden kopiert.' }, { mode: copyMode(p) }, (k, v) => ch(k, v)));
    if (model && !modelCopiesAllowed(p)) g.append(h('div', { class: 'note warn' }, 'Nur das Modell kopieren gilt für Aufspannung 1 (alle Teile in einem Rohteil) – nicht in der Negativ-Aufnahme und nicht bei 4-Achs. Weitere Aufspannungen bearbeiten je ein herausgetrenntes Teil.'));
    g.append(field({ key: 'nx', label: 'Anzahl in X', type: 'num', step: 1, min: 1, tip: 'So viele Teile nebeneinander (nach rechts, +X).' }, c, ch));
    g.append(field({ key: 'ny', label: 'Anzahl in Y', type: 'num', step: 1, min: 1, tip: 'So viele Teile hintereinander (nach hinten, +Y).' }, c, ch));
    g.append(field({ key: 'gapX', label: 'Abstand zwischen den Teilen X', type: 'num', unit: 'mm', step: 0.5, min: 0, tip: model ? 'Kürzester Abstand zwischen den Umrissen zweier Teile in X (von oben gesehen). Damit der Fräser zwischen den Teilen durchkommt, mindestens so groß wie sein Durchmesser.' : 'Lücke zwischen zwei Rohteilen in X (von Rohteilkante zu Rohteilkante).' }, c, ch));
    g.append(field({ key: 'gapY', label: 'Abstand zwischen den Teilen Y', type: 'num', unit: 'mm', step: 0.5, min: 0, tip: model ? 'Kürzester Abstand zwischen den Umrissen zweier Teile in Y (von oben gesehen). Damit der Fräser zwischen den Teilen durchkommt, mindestens so groß wie sein Durchmesser.' : 'Lücke zwischen zwei Rohteilen in Y (von Rohteilkante zu Rohteilkante).' }, c, ch));
    if (model) g.append(field({ key: 'flip', label: 'Jedes zweite Teil drehen', type: 'sel', options: [['none', 'nein'], ['x', 'in X: jede zweite Spalte um 180°'], ['y', 'in Y: jede zweite Reihe um 180°'], ['xy', 'schachbrettartig um 180°']], tip: 'Jedes zweite Teil wird um 180° gedreht (um seine Mitte). Teile mit breitem und schmalem Ende rücken so Kopf an Fuß enger zusammen – das spart Rohmaterial. Der Abstand gilt immer zwischen den echten Umrissen.' }, { flip: c.flip || 'none' }, (k, v) => ch(k, v)));
    // Nutzerwunsch 06.12.2026: gedrehte Teile gegeneinander verschieben, um die Lücken zu regeln
    if (model && (c.flip === 'x' || c.flip === 'y')) g.append(field({ key: 'flipShift', label: c.flip === 'x' ? 'Gedrehte Teile verschieben in Y' : 'Gedrehte Teile verschieben in X', type: 'num', unit: 'mm', step: 0.5, tip: 'Schiebt die gedrehten Teile gegenüber den anderen – positiv nach hinten (+Y) bzw. rechts (+X), negativ nach vorne bzw. links. So liegen z. B. breite Köpfe neben schmalen Stellen des Nachbarn. Der eingestellte Abstand zwischen den Umrissen bleibt dabei immer erhalten: Die Teile rücken von selbst so weit auseinander, wie nötig.' }, { flipShift: +c.flipShift || 0 }, (k, v) => ch(k, Number.isFinite(+v) ? +v : 0)));
    if (model && modelCopiesAllowed(p)) {
      const dragOn = viewer.gizmoActive && S.gizmoKind === 'copies';
      const refit = (fill) => { const before = modelCopySig(); copiesFit(p, fill); p.copies = c; if (modelCopySig() !== before) copiesSetupChanged(); else renderProps(); if (dragOn) viewer.setGizmo(copyGizmoPos(), copyGizmoCbs, 'translate', { showZ: false }); };
      g.append(h('div', { class: 'btnrow' },
        h('button', { class: 'btn small' + (dragOn ? ' on' : ''), id: 'copies-drag', title: tr('Pfeile am letzten Teil: in X oder Y ziehen – die Teile verteilen sich gleichmäßig. Steht in einer Richtung erst ein Teil, zieht der Pfeil ein zweites heraus.'), onclick: () => toggleCopyGizmo() }, '↔ ' + tr('Im Bild ziehen')),
        h('button', { class: 'btn small', id: 'copies-even', title: tr('Abstand so wählen, dass die Teile gleichmäßig im Rohteil verteilt sind (Rand wie beim ersten Teil).'), onclick: () => refit(false) }, tr('Gleichmäßig verteilen')),
        h('button', { class: 'btn small', id: 'copies-fill', title: tr('So viele Teile, wie beim eingestellten Abstand ins Rohteil passen – gleichmäßig verteilt.'), onclick: () => refit(true) }, tr('Rohteil füllen'))));
    }
    if (!model) g.append(field({ key: 'order', label: 'Reihenfolge', type: 'sel', options: [['op', 'Operation für Operation (alle Teile)'], ['part', 'Teil für Teil']], tip: '„Operation für Operation“: jede Operation erst an allen Teilen, dann die nächste – jeder Fräser wird nur einmal eingewechselt. „Teil für Teil“: ein Teil ganz fertig, dann das nächste (mehr Werkzeugwechsel).' }, c, ch));
    const [nx, ny] = copyN(c), n = nx * ny, st = stockBox(), mb = modelBox();
    const [px, py] = model ? modelCopyPitch(p) : copyPitch(p);
    const base = model ? mb : st;
    if (base) g.append(h('div', { class: 'kv' }, h('span', {}, 'Teile'), h('span', {}, `${n} (${nx} × ${ny})`),
      h('span', {}, 'Versatz je Teil'), h('span', {}, `X ${fmt(px)} · Y ${fmt(py)} mm`),
      h('span', {}, model ? 'Fläche aller Teile' : 'Fläche gesamt'), h('span', {}, (() => { const ab = model ? boxWithCopies(base, modelGrid(c, px, py)) : null; return ab ? `${fmt(ab.xmax - ab.xmin)} × ${fmt(ab.ymax - ab.ymin)} mm` : `${fmt((base.xmax - base.xmin) + (nx - 1) * px)} × ${fmt((base.ymax - base.ymin) + (ny - 1) * py)} mm`; })()),
      ...(model && (c.flip || 'none') !== 'none' ? (() => { const [qx, qy] = modelCopyPitch(p, Object.assign({}, c, { flip: 'none' })); return [h('span', {}, 'ohne Drehen'), h('span', { id: 'copies-noflip' }, `${fmt((base.xmax - base.xmin) + (nx - 1) * qx)} × ${fmt((base.ymax - base.ymin) + (ny - 1) * qy)} mm`)]; })() : [])));
    if (copiesOn(p)) g.append(h('div', { class: 'note' }, 'Simulation und Prüfung zeigen das erste Teil; die anderen sind gleich. Nullpunkt am ersten Teil antasten.'));
    if (modelCopiesOn(p)) {
      const all = boxWithCopies(mb, modelCopyOffsets(p));
      const outX = st ? Math.max(0, all.xmax - st.xmax, st.xmin - all.xmin) : 0, outY = st ? Math.max(0, all.ymax - st.ymax, st.ymin - all.ymin) : 0;
      if (outX > 1e-6 || outY > 1e-6) g.append(h('div', { class: 'note warn', id: 'copies-out' }, tr('Die Teile ragen aus dem Rohteil (bis X {0} · Y {1} mm über den Rand). Weniger Teile, kleinerer Abstand oder größeres Rohteil.').replace('{0}', fmt(outX)).replace('{1}', fmt(outY))));
      const ds = p.ops.filter(o => o.enabled !== false).map(o => getTool(o.toolId)?.diameter).filter(d => d > 0), dmin = ds.length ? Math.min(...ds) : 0;
      const gmin = Math.min(nx > 1 ? Math.max(0, +c.gapX || 0) : Infinity, ny > 1 ? Math.max(0, +c.gapY || 0) : Infinity);
      if (dmin && gmin < dmin) g.append(h('div', { class: 'note warn' }, tr('Der kleinste Fräser (Ø {0} mm) passt nicht zwischen die Teile ({1} mm) – dort bleibt Material stehen.').replace('{0}', fmt(dmin)).replace('{1}', fmt(gmin))));
      if (p.model.pos.length / 9 * n > 4e6) g.append(h('div', { class: 'note warn' }, tr('Sehr viele Dreiecke ({0} Mio.) – das Rechnen dauert länger und braucht viel Speicher.').replace('{0}', fmt(p.model.pos.length / 9 * n / 1e6, 1))));
      g.append(h('div', { class: 'note' }, 'Die Bahnen gelten für alle Teile zusammen; Simulation und Prüfung zeigen alle Teile. Gewählte Flächen, Bohrungen und Kanten am ersten Teil gelten für alle.'));
    }
  }
  return g;
}
// Einrichtung, Aufspannung k > 1: Rohteil dieser Aufspannung wählen
function sideStockGroup(p) {
  // Standard erst beim Ändern eintragen (bloßes Anzeigen ist keine Änderung – Verlauf)
  const k = p.side, sd = p.sides[k], c = sd.stockSrc || { src: 'prev', allow: 0, offX: 2, offY: 2, offTop: 1, offBottom: 0 };
  const g = h('div', { class: 'grp', id: 'side-stock' }, h('div', { class: 'gt' }, 'Rohteil dieser Aufspannung'));
  const ch = (key, v) => {
    c[key] = v; sd.stockSrc = c;
    const d = deriveSide(p.sides[0], sideTurn(sd)); p.stock = sideStockFor(k, d.stock);
    for (const op of p.ops) op.ver++;
    for (let j = k + 1; j < p.sides.length; j++) for (const op of p.sides[j].ops) op.ver++;   // folgende rechnen vom neuen Stand
    markDirty(); stockChanged(); renderProps();
  };
  g.append(field({ key: 'src', label: 'Ausgangsmaterial', type: 'sel', options: [['prev', 'Material nach den vorherigen Aufspannungen'], ['model', 'wie das 3D-Modell (Teil schon fertig)'], ['box', 'neuer Quader – Aufmaß um Modell']],
    tip: '„nach den vorherigen Aufspannungen“ (Standard): Frezari rechnet mit dem Material, das die Aufspannungen davor übrig lassen. „wie das 3D-Modell“: Das Rohteil ist genau das fertige Teil (plus Zugabe) – z. B. zum Nachschlichten oder um ein paar Zehntel ins Minus zu fräsen. „neuer Quader“: ein anderes Stück Rohmaterial mit Aufmaß um das Modell.' }, c, ch));
  if (c.src === 'model') {
    g.append(field({ key: 'allow', label: 'Zugabe auf das Modell', type: 'num', unit: 'mm', step: 0.05, min: 0, tip: 'So viel Material liegt ringsum noch auf dem Modell (0 = Teil ist fertig).' }, c, ch));
    g.append(h('div', { class: 'note' }, 'Ins Minus fräsen: in der Operation beim Schlichten „Aufmaß seitlich“ bzw. „Aufmaß Boden“ negativ einstellen (z. B. −0,1 mm).'));
  } else if (c.src === 'box') {
    g.append(field({ key: 'offX', label: 'Aufmaß X (je Seite)', type: 'num', unit: 'mm', step: 0.5, min: 0, tip: 'So viel Material ist links und rechts neben dem Modell (je Seite).' }, c, ch));
    g.append(field({ key: 'offY', label: 'Aufmaß Y (je Seite)', type: 'num', unit: 'mm', step: 0.5, min: 0, tip: 'So viel Material ist vorne und hinten neben dem Modell (je Seite).' }, c, ch));
    g.append(field({ key: 'offTop', label: 'Aufmaß oben', type: 'num', unit: 'mm', step: 0.5, min: 0, tip: 'So viel Material liegt über der Oberseite des Modells.' }, c, ch));
    g.append(field({ key: 'offBottom', label: 'Aufmaß unten', type: 'num', unit: 'mm', step: 0.5, min: 0, tip: 'So viel Material liegt unter dem Modell (z. B. zum Spannen).' }, c, ch));
  }
  return g;
}
// für den Rechner: Ausgangsmaterial der Aufspannung j (vorherige Aufspannungen bzw. Modell)
const sideFrom = (j) => (j > 0 && !stockSrcOf(j) ? fromPrev(j) : null);
const sideModelStock = (j) => (stockSrcOf(j)?.src === 'model' ? Math.max(0, +stockSrcOf(j).allow || 0) : null);
const side0Of = (p) => p.side === 0 || !p.sides ? { stock: p.stock, modelRot: p.model.rot, ops: p.ops } : p.sides[0];
const sideOps = (p, i) => (i === p.side ? (S.nestOn && p === S.project ? S.nestBack.ops : p.ops) : p.sides[i]?.ops || []);
const allOps = (p = S.project) => {
  const nestAct = S.nestOn && p === S.project, part = nestAct ? S.nestBack : p;
  const partOps = p.sides ? [...part.ops, ...p.sides.flatMap((sd, i) => (i === p.side ? [] : sd?.ops || []))] : part.ops;
  return [...partOps, ...(p.nest ? (nestAct ? p.ops : p.nest.ops) : [])];
};
// Fingerabdruck der Grundlage einer Aufspannung (k > 1: Lagen und Bahnen aller vorherigen)
function sideKey(i) {
  const p = S.project, m = p.model; if (!m) return '';
  const s0 = side0Of(p), base = [s0.stock, s0.modelRot, m.scale || 1, m.stretch || null, m.placeOnBed !== false, p.accuracy, supportItems()];
  if (i === 0 || !p.sides) return JSON.stringify(base);
  const prev = [];
  for (let j = 1; j <= i; j++) prev.push(sideTurn(p.sides[j]), stockSrcOf(j) || 0);
  for (let j = 0; j < i; j++) prev.push(sideChain(j).map(c => c.id + '@' + c.ver));
  return JSON.stringify([base, prev]);
}
// Bahnen einer Aufspannung, die aktuell berechnet sind (für das Ausgangs-Rohteil der folgenden)
function sideChain(j) {
  const p = S.project, out = [];
  for (const o of sideOps(p, j)) {
    if (o.enabled === false) continue;
    const r = S.results.get(o.id);
    if (!r || !r.moves || r.error || r.ver !== o.ver) continue;
    if (j === p.side ? opStatus(o) !== 'fertig' : !r.sideFresh) continue;
    for (const pt of opParts(o, r)) out.push({ id: o.id + (pt.part ? '#s' : ''), ver: r.ver, tool: pt.tool, moves: pt.moves, name: o.name });
  }
  return out;
}
const side0Chain = () => sideChain(0);
// Achsen und Maße des Rohteils als Körper: Mitte c, Spalten von R = eigene Achsen (Zylinder: 3. Spalte = Achse)
function stockBody(st) {
  if (st.type === 'solid') return { shape: st.shape, R: st.R, c: st.c, h: st.h, r: st.r, hl: st.hl };
  if (st.type === 'cyl') return { shape: 'cyl', R: I3, c: [st.cx, st.cy, (st.zmin + st.zmax) / 2], r: st.r, hl: (st.zmax - st.zmin) / 2 };
  if (st.type === 'cylx') return { shape: 'cyl', R: [[0, 0, 1], [1, 0, 0], [0, 1, 0]], c: [st.cx, st.cy, st.zc], r: st.r, hl: st.len / 2 };
  if (st.type === 'cyly') return { shape: 'cyl', R: [[0, 1, 0], [0, 0, 1], [1, 0, 0]], c: [st.cx, st.cy, st.zc], r: st.r, hl: st.len / 2 };
  return { shape: 'box', R: I3, c: [(st.xmin + st.xmax) / 2, (st.ymin + st.ymax) / 2, (st.zmin + st.zmax) / 2], h: [(st.xmax - st.xmin) / 2, (st.ymax - st.ymin) / 2, (st.zmax - st.zmin) / 2] };
}
// Lage für Aufspannung k aus Aufspannung 1: Modell und Rohteil starr um turn gedreht (w_k = turn · (w_1 − shift_1) + shift_k).
// Achsparallel bleibt das Rohteil ein einfacher Quader bzw. Rundstab, sonst ein gedrehter Körper.
function deriveSide(s0, turn) {
  const m = S.project.model;
  const t0 = transformedModel(m, s0.modelRot, +s0.stock.rot || 0), mb0 = meshBounds(t0.pos);
  let st0 = stockBoxOf(s0.stock, mb0);
  if (side0ModelCopies() && !['cyl', 'cylx', 'cyly', 'solid'].includes(st0.type)) {
    const c = S.project.copies, gx = Math.max(0, +c.gapX || 0) / 2, gy = Math.max(0, +c.gapY || 0) / 2;
    st0 = Object.assign({}, st0, { xmin: Math.max(st0.xmin, mb0.xmin - gx), xmax: Math.min(st0.xmax, mb0.xmax + gx), ymin: Math.max(st0.ymin, mb0.ymin - gy), ymax: Math.min(st0.ymax, mb0.ymax + gy) });
  }
  const rot = matEuler(mmul(turn, eulerMat([s0.modelRot[0], s0.modelRot[1], t0.rzEff]))).map(cleanAng);
  const t1 = transformedModel(m, rot, 0), mb1 = meshBounds(t1.pos);
  const B = stockBody(st0), d = B.c.map((v, i) => v - t0.shift[i]);
  const c1 = [0, 1, 2].map(i => turn[i][0] * d[0] + turn[i][1] * d[1] + turn[i][2] * d[2] + t1.shift[i]);
  const R1 = cleanMat(mmul(turn, B.R));
  const r3 = (v) => Math.round(v * 1000) / 1000;
  const axial = R1.every(r => r.every(v => v === 0 || Math.abs(v) === 1));
  const mc = [(mb1.xmin + mb1.xmax) / 2, (mb1.ymin + mb1.ymax) / 2];
  const at = (ez) => ({ dx: r3(c1[0] - mc[0]), dy: r3(c1[1] - mc[1]), dz: 0, offTop: r3(c1[2] + ez - mb1.zmax), rot: 0, cx: 0, cy: 0 });
  const base = Object.assign({}, s0.stock);
  let stock;
  if (B.shape === 'cyl') {
    const ax = [0, 1, 2].find(k => Math.abs(R1[k][2]) === 1);
    if (axial && ax === 2) stock = Object.assign(base, { mode: 'cyl', cylAxis: 'z', diameter: r3(2 * B.r), height: r3(2 * B.hl), srot: [0, 0, 0] }, at(B.hl));
    else if (axial) stock = Object.assign(base, { mode: 'cyl', cylAxis: ax === 0 ? 'x' : 'y', diameter: r3(2 * B.r), height: r3(2 * B.hl), srot: [0, 0, 0] }, at(B.r));
    else { const S1 = makeSolid('cyl', { r: B.r, hl: B.hl }, R1, 0, 0, 0); stock = Object.assign(base, { mode: 'cyl', cylAxis: 'z', diameter: r3(2 * B.r), height: r3(2 * B.hl), srot: matEuler(R1).map(cleanAng) }, at(-S1.c[2])); }
  } else {
    const e = [0, 1, 2].map(k => Math.abs(R1[k][0]) * B.h[0] + Math.abs(R1[k][1]) * B.h[1] + Math.abs(R1[k][2]) * B.h[2]);
    if (axial) stock = Object.assign(base, { mode: 'fixed', sizeX: r3(2 * e[0]), sizeY: r3(2 * e[1]), sizeZ: r3(2 * e[2]), srot: [0, 0, 0] }, at(e[2]));
    else stock = Object.assign(base, { mode: 'fixed', sizeX: r3(2 * B.h[0]), sizeY: r3(2 * B.h[1]), sizeZ: r3(2 * B.h[2]), srot: matEuler(R1).map(cleanAng) }, at(e[2]));
  }
  return { stock, rot };
}
// Lage, Netz, Rohteil und Modellbox einer Aufspannung (für die leise Einrichtung der vorherigen)
function sideFrame(j) {
  const p = S.project, m = p.model, s0 = side0Of(p);
  const g = j === 0 ? { stock: s0.stock, rot: s0.modelRot } : deriveSide(s0, sideTurn(p.sides[j]));
  const t = transformedModel(m, g.rot, j === 0 ? +s0.stock.rot || 0 : 0), mb = meshBounds(t.pos);
  return { pos: t.pos, mb, st: stockBoxOf(j ? sideStockFor(j, g.stock) : g.stock, mb), M: rotMatXYZ(g.rot[0], g.rot[1], t.rzEff), shift: t.shift };
}
// Abbildung Maschinenkoordinaten Aufspannung a → b: Matrix [[a b c d] …] (q = A · p + d)
function sideAffine(a, b) {
  const fa = sideFrame(a), fb = sideFrame(b);
  const A = fb.M.map(row => [0, 1, 2].map(k => row[0] * fa.M[k][0] + row[1] * fa.M[k][1] + row[2] * fa.M[k][2]));
  return A.map((row, i) => [...row, fb.shift[i] - (row[0] * fa.shift[0] + row[1] * fa.shift[1] + row[2] * fa.shift[2])]);
}
function sideMapper(a, b) {
  if (a === b) return null;
  const A = sideAffine(a, b);
  return (x, y, z) => [0, 1, 2].map(i => A[i][0] * x + A[i][1] * y + A[i][2] * z + A[i][3]);
}
// Grundlage für den Rechner: Bahnen und Lage (k → j) jeder vorherigen Aufspannung
function fromPrev(k) { const out = []; for (let j = 0; j < k; j++) out.push({ side: j, chain: sideChain(j), A: sideAffine(k, j) }); return { prev: out }; }
// ältere Projekte: Versatz (Achsrichtung) in Abstand von der Kante umrechnen
function normalizeOrigin(p) {
  if (!Array.isArray(p.originEdge)) p.originEdge = [0, 0, 0];
  if (!p.originPickZ) p.originPickZ = 'pick';
  if (p.originPick === undefined) p.originPick = null;
  const off = p.originOffset || [0, 0, 0];
  if (off.some(v => +v)) {
    const o = p.origin || 'top-fl';
    let d = off.map(v => +v || 0);
    if (originKind(o) === 'stock') { const [zs, a] = o.split('-'), sd = anchorSide(a); d = [sd.x === 'r' ? -d[0] : d[0], sd.y === 'b' ? -d[1] : d[1], zs === 'bottom' ? d[2] : -d[2]]; }
    p.originEdge = p.originEdge.map((v, i) => (+v || 0) + d[i]);
  }
  p.originOffset = [0, 0, 0];
}
// Aufspannung wechseln: Bahnen der verlassenen bleiben gemerkt und gelten weiter, solange ihre Grundlage gleich bleibt
export function switchSide(i) {
  const p = S.project;
  if (S.nestOn && !exitNest()) return;
  if (!p.sides || !p.model || i === p.side || !p.sides[i] && i !== 0) return;
  if (S.computing || S.queue.length) { toast('Bitte erst die laufende Berechnung abwarten.', 'warn'); return; }
  endPick(); sim?.reset(); if (viewer.gizmoActive) viewer.setGizmo(null);
  for (const o of p.ops) { const r = S.results.get(o.id); if (r) r.sideFresh = opStatus(o) === 'fertig'; viewer.removePath(o.id); }
  S.sideKeys[p.side] = sideKey(p.side);
  p.sides[p.side] = sideStash(p);
  p.side = i;
  const d = p.sides[i];
  p.ops = d.ops;
  for (const k of ORIGIN_KEYS) p[k] = d[k] === undefined ? null : JSON.parse(JSON.stringify(d[k]));
  normalizeOrigin(p);
  if (i === 0) { p.stock = JSON.parse(JSON.stringify(d.stock)); p.model.rot = [...d.modelRot]; }
  else { const g = deriveSide(p.sides[0], sideTurn(d)); p.stock = sideStockFor(i, g.stock); p.model.rot = g.rot; }
  applyModelTransform();
  S.verify = null;
  const fresh = S.sideKeys[i] === sideKey(i);
  modelChanged(true);
  for (const o of p.ops) {
    const r = S.results.get(o.id); if (!r) continue;
    if (fresh && r.sideFresh) r.setupVer = S.setupVer;
    if (r.moves) showPath(o.id, r, { visible: o.visible !== false });
  }
  S.sel = { kind: 'setup' };
  refreshTree(); renderProps(); applyPathHighlight(); updateOverlay();
  status(`${sideName(i)}.`);
}
// Neue Aufspannung: das Werkstück (Teil + Rohteil) in neuer Lage. turn = Drehung gegenüber Aufspannung 1 – oder ein
// Schlüssel aus TURNS, dann gegenüber der aktuellen Aufspannung (so wie man das Teil von hier aus weiterdreht)
export function addSide(turnKey = 'x180') {
  const p = S.project;
  if (S.nestOn && !exitNest()) return;
  if (!p.model) { toast('Bitte zuerst ein Modell importieren.', 'warn'); return; }
  if (S.computing || S.queue.length) { toast('Bitte erst die laufende Berechnung abwarten.', 'warn'); return; }
  const cur = p.sides && p.side > 0 ? sideTurn(p.sides[p.side]) : I3;
  const turn = Array.isArray(turnKey) ? turnKey : cleanMat(mmul(turnOf(turnKey), cur));
  const o = originOf(p);
  if (o.origin === 'pick' || o.origin === 'stockpick') { o.origin = 'top-fl'; o.originPick = null; o.originStock = null; }
  if (!p.sides) { p.sides = [null]; p.side = 0; }
  p.sides.push(Object.assign({ ops: [], turn }, o));
  markDirty();
  switchSide(p.sides.length - 1);
  toast(tr('{0} angelegt: Rohteil und Modell liegen in der neuen Lage. Hier die Operationen dafür anlegen; gerechnet wird vom Material nach den vorherigen Aufspannungen.').replace('{0}', sideName(p.side)), 'ok', 7000);
}
export function createSide2(flip = 'x') { const p = S.project; if (p.sides?.length > 1 && p.side === 0) { switchSide(1); return; } addSide(flip === 'y' ? 'y180' : 'x180'); }
// Lage der aktiven Aufspannung (k > 1) ändern: weiterdrehen um eine Tischachse oder direkt setzen
function setTurn(turn) {
  const p = S.project; if (!p.sides || p.side === 0) return;
  p.sides[p.side].turn = cleanMat(turn); delete p.sides[p.side].flip;
  const g = deriveSide(p.sides[0], p.sides[p.side].turn); p.stock = sideStockFor(p.side, g.stock); p.model.rot = g.rot;
  applyModelTransform();
  for (const op of p.ops) { S.results.delete(op.id); viewer.removePath(op.id); op.ver++; op.boundary.faces = []; op.boundary.facesEx = []; }
  for (let j = p.side + 1; j < p.sides.length; j++) for (const op of p.sides[j].ops) op.ver++;   // folgende rechnen vom neuen Stand
  markDirty(); modelChanged(true);
}
function turnSide(key) { const p = S.project; if (!p.sides || p.side === 0) return; setTurn(mmul(turnOf(key), sideTurn(p.sides[p.side]))); }
function setFlip(flip) { setTurn(axisMat(flip === 'y' ? 1 : 0, 180)); }
function deleteSide(i = S.project.side) {
  const p = S.project; if (!p.sides || i === 0 || !p.sides[i]) return;
  const ops = sideOps(p, i);
  if (ops.length && !confirm(tr('{0} mit {1} Operation(en) löschen?').replace('{0}', sideName(i)).replace('{1}', ops.length))) return;
  if (p.side === i) switchSide(i - 1);
  if (p.side === i) return;
  for (const o of p.sides[i].ops) S.results.delete(o.id);
  p.sides.splice(i, 1);
  if (p.side > i) p.side--;
  for (let j = i; j < p.sides.length; j++) if (j !== p.side) for (const op of p.sides[j].ops) op.ver++; else for (const op of p.ops) op.ver++;
  S.sideKeys.splice(i, 1);
  if (S.worker?.sideKeys) S.worker.sideKeys.length = Math.min(S.worker.sideKeys.length, i);
  if (p.sides.length === 1) { p.sides = null; p.side = 0; }
  // nur wenn eine vorherige Aufspannung wegfällt, ändert sich die Grundlage der aktiven
  markDirty(); if (i <= p.side) stockChanged(); refreshTree(); renderProps();
}
const deleteSide2 = () => deleteSide(S.project.sides?.length > 1 ? S.project.sides.length - 1 : 1);

// ---------------------------------------------------------------------------
// Negativ-Aufnahme (Nest): eigene Einrichtung mit Opferblock; die Tasche ist die gewendete obere „Tiefe“ des Modells
// (+ Spiel, Freistiche für den kleinsten Fräser der Aufnahme). Unabhängig von den Operationen am Teil. Aktiv: S.nestOn,
// das Teil (Modell, Operationen, Rohteil, Nullpunkt der aktiven Seite) liegt dann in S.nestBack.
const NEST_CUT = ['flat', 'bull', 'ball', 'corn', 'oflute', 'face', 'taperflat', 'taperball'];
function nestCornerR(ops) {
  let r = Infinity;
  for (const o of ops) {
    if (o.enabled === false) continue;
    for (const id of [o.toolId, o.finish && o.finishToolId ? o.finishToolId : null]) { const t = id && getTool(id); if (t && NEST_CUT.includes(t.type)) r = Math.min(r, t.diameter / 2); }
  }
  return isFinite(r) ? r : 3.175 / 2;
}
// Radius der Freistiche: eingestellter Fräser-Ø oder automatisch der kleinste Fräser der Aufnahme
const nestAutoR = (c) => !c.reliefDia || c.reliefDia === 'auto';
function nestReliefR(p, ops) { const c = p.nest.cfg; return nestAutoR(c) ? nestCornerR(ops) : Math.max(0.05, +c.reliefDia / 2); }
// Innenecken am Teil: Radius des Fräsers, der Seite 1 gefräst hat (Wände: Schlichtfräser, sonst Schruppfräser), kleinster
// der Bearbeitungen mit Wänden – oder eingestellter Radius. Bohren, Gewinde, Fase, Gravieren, Laser, Planen zählen nicht.
const NEST_NOWALL = ['drill', 'bore', 'thread', 'chamfer', 'engrave', 'laser', 'face'];
function nestPartOps(p) {
  if (p.sides && p.side !== 0 && p.sides[0]?.ops) return p.sides[0].ops;
  return S.nestOn ? S.nestBack.ops : p.ops;
}
function nestPartAutoR(p) {
  let r = Infinity;
  for (const o of nestPartOps(p) || []) {
    if (o.enabled === false || NEST_NOWALL.includes(o.type)) continue;
    const id = o.finish && o.finishToolId ? o.finishToolId : o.toolId, t = id && getTool(id);
    if (t && NEST_CUT.includes(t.type)) r = Math.min(r, t.diameter / 2);
  }
  return isFinite(r) ? r : 0;
}
const nestPartAuto = (c) => !c.partRoundR || c.partRoundR === 'auto';
function nestPartR(p) { const c = p.nest.cfg; if (!c.partRound) return 0; return nestPartAuto(c) ? nestPartAutoR(p) : Math.max(0, +c.partRoundR || 0); }
// Tiefenbild der Aufnahme (Tasche mit Freistichen) hängt nur am Teil und an den Taschen-Einstellungen. Es bleibt erhalten
// – beim Wechsel Teil ↔ Aufnahme und im Projekt gespeichert –, solange sich daran nichts ändert.
const NEST_DEP_KEYS = ['depth', 'gap', 'gapZ', 'flip', 'reliefs', 'reliefDia', 'partRound', 'partRoundR', 'fillHoles', 'fillDia', 'body'];
// Form der Tasche aus einer Modifikation (M1, M2 …): gelöscht → Original
const nestBodyId = (p) => p.nest?.cfg?.body && modOf(p.nest.cfg.body) ? p.nest.cfg.body : null;
// Fingerabdruck der gewählten Modifikation (Flächen, Füllungen; „bis Rohteilrand“ hängt am Rohteil von Seite 1)
function nestBodyKey(p, s0) { const id = nestBodyId(p); return id ? JSON.stringify([modFaces(modOf(id)), s0.stock]) : ''; }
function nestDepKey() {
  const p = S.project, m = S.nestOn ? S.nestBack.model : p.model;
  if (!m || !p.nest) return '';
  const s0 = S.nestOn ? S.nestBack.s0 : side0Of(p), o = m.orig;
  let hs = o.length; for (let i = 0; i < o.length; i += Math.max(1, (o.length / 997) | 0)) hs = (hs * 31 + Math.round(o[i] * 1000)) % 2147483647;
  return JSON.stringify([NEST_DEP_KEYS.map(k => p.nest.cfg[k]), nestReliefR(p, S.nestOn ? p.ops : p.nest.ops), nestPartR(p), s0.modelRot, +s0.stock.rot || 0, m.scale || 1, hs, ...(nestBodyKey(p, s0) ? [nestBodyKey(p, s0)] : [])]);
}
// Rohteil der Aufnahme = Opferblock (Quader oder Rundmaterial)
function nestStockOf(bl) {
  const common = { offTop: 0, offX: 0, offY: 0, offBottom: 0, dx: 0, dy: 0, dz: 0, rot: 0 };
  return bl.shape === 'cyl' ? Object.assign({ mode: 'cyl', diameter: bl.diameter, height: bl.sizeZ }, common) : Object.assign({ mode: 'fixed', sizeX: bl.sizeX, sizeY: bl.sizeY, sizeZ: bl.sizeZ }, common);
}
// Körper, aus dem die Tasche entsteht (Teil oder Modifikation), in der Lage von Seite 1
function nestSrcPos(p, model, s0) {
  const id = nestBodyId(p);
  return (id && modBodyAt(id, model, s0.modelRot, s0.stock)) || transformedModel(model, s0.modelRot, +s0.stock.rot || 0).pos;
}
// Tiefenbild der Aufnahme (zwischengespeichert; auch ohne geöffnete Aufnahme, z. B. für den Nullpunkt von Seite 2).
// zTop: Oberkante des Körpers in der Lage von Seite 1 (Bezug für die Tiefe)
function nestDepGet() {
  const p = S.project, key = nestDepKey(); if (!key) return null;
  const m = S.nestOn ? S.nestBack.model : p.model, s0 = S.nestOn ? S.nestBack.s0 : side0Of(p);
  if (!S.nestDep || S.nestDep.key !== key) {
    const pos = nestSrcPos(p, m, s0);
    S.nestDep = { key, dep: nestDepth(pos, p.nest.cfg, nestReliefR(p, S.nestOn ? p.ops : p.nest.ops), nestPartR(p)), zTop: meshBounds(pos).zmax };
  }
  if (S.nestDep.zTop === undefined) S.nestDep.zTop = meshBounds(nestSrcPos(p, m, s0)).zmax;
  return S.nestDep;
}
function nestBuild() {
  const p = S.project, b = S.nestBack;
  nestDepGet();
  // Netz merken (Wechsel Teil ↔ Aufnahme ohne neu zu rechnen); neu nur bei anderen Block-Einstellungen
  const mk = JSON.stringify(p.nest.cfg);
  if (S.nestDep.meshKey !== mk) { S.nestDep.N = nestMesh(nestTile(S.nestDep.dep, p.nest.cfg), p.nest.cfg); S.nestDep.meshKey = mk; }
  const N = S.nestDep.N;
  const stock = nestStockOf(N.block || { shape: 'box', sizeX: 10, sizeY: 10, sizeZ: 10 });
  const model = { name: `${b.model.name.replace(/\.[^.]+$/, '')} – Aufnahme`, orig: N.pos, origGroups: N.groups || (N.groups = N.pos.length ? computeFaceGroups(N.pos) : new Int32Array(0)), rot: [0, 0, 0], scale: 1, placeOnBed: true, nest: N };
  return { model, stock, N };
}
function nestKey() {
  const p = S.project, b = S.nestBack;
  const s0 = b ? b.s0 : side0Of(p);
  return JSON.stringify([p.nest.cfg, nestReliefR(p, S.nestOn ? p.ops : p.nest.ops), b ? [b.s0.modelRot, b.s0.stock.rot, b.model.scale] : null, p.accuracy, ...(nestBodyKey(p, s0) ? [nestBodyKey(p, s0)] : [])]);
}
function refreshSetupPaths(fresh) {
  for (const o of S.project.ops) {
    const r = S.results.get(o.id); if (!r) continue;
    if (fresh && r.sideFresh) r.setupVer = S.setupVer;
    if (r.moves) showPath(o.id, r, { visible: o.visible !== false });
  }
  S.sel = { kind: 'setup' };
  refreshTree(); renderProps(); applyPathHighlight(); updateOverlay();
}
function leaveSetupView(p) {
  endPick(); sim?.reset(); if (viewer.gizmoActive) viewer.setGizmo(null);
  for (const o of p.ops) { const r = S.results.get(o.id); if (r) r.sideFresh = opStatus(o) === 'fertig'; viewer.removePath(o.id); }
}
export function enterNest() {
  const p = S.project;
  if (!p.model || !p.nest || S.nestOn) return;
  if (S.computing || S.queue.length) { toast('Bitte erst die laufende Berechnung abwarten.', 'warn'); return; }
  leaveSetupView(p);
  S.partKey = sideKey(p.side);
  const s0 = side0Of(p);
  S.nestBack = { model: p.model, ops: p.ops, stock: p.stock, origin: originOf(p), s0: { modelRot: [...s0.modelRot], stock: JSON.parse(JSON.stringify(s0.stock)) } };
  S.nestOn = true;
  const nb = nestBuild();
  if (!nb.model.orig.length) {
    S.nestOn = false; S.nestBack = null;
    toast(nb.N.warnings[0] || 'Keine Tasche möglich.', 'warn', 7000); refreshSetupPaths(true); return;
  }
  p.model = nb.model; p.stock = nb.stock; p.ops = p.nest.ops;
  for (const k of ORIGIN_KEYS) p[k] = p.nest[k] === undefined ? null : JSON.parse(JSON.stringify(p.nest[k]));
  normalizeOrigin(p);
  applyModelTransform(); S.verify = null;
  const fresh = S.nestKey === nestKey();
  modelChanged(true);
  refreshSetupPaths(fresh);
  status(tr('Negativ-Aufnahme.'));
}
export function exitNest() {
  const p = S.project;
  if (!S.nestOn) return true;
  if (S.computing || S.queue.length) { toast('Bitte erst die laufende Berechnung abwarten.', 'warn'); return false; }
  leaveSetupView(p);
  S.nestKey = nestKey();
  p.nest.ops = p.ops;
  for (const k of ORIGIN_KEYS) p.nest[k] = p[k] === undefined ? null : JSON.parse(JSON.stringify(p[k]));
  const b = S.nestBack;
  p.model = b.model; p.ops = b.ops; p.stock = b.stock;
  for (const k of ORIGIN_KEYS) p[k] = b.origin[k];
  S.nestOn = false; S.nestBack = null;
  applyModelTransform(); S.verify = null;
  const fresh = S.partKey === sideKey(p.side);
  modelChanged(true);
  refreshSetupPaths(fresh);
  return true;
}
export function createNest() {
  const p = S.project;
  if (!p.model) { toast('Bitte zuerst ein Modell importieren.', 'warn'); return; }
  if (rotOn(p)) { toast('Die Negativ-Aufnahme gibt es nur für 3-Achs.', 'warn'); return; }
  if (p.nest) { enterNest(); return; }
  const mb = modelBox(), H = mb.zmax - mb.zmin;
  p.nest = { cfg: Object.assign({}, NEST_DEFAULTS, { depth: Math.max(1, Math.round(Math.min(10, H / 2) * 10) / 10) }), ops: [], origin: 'top-c', originOffset: [0, 0, 0], originEdge: [0, 0, 0], originPick: null, originPickZ: 'pick' };
  markDirty();
  enterNest();
  if (S.nestOn) toast('Negativ-Aufnahme angelegt: Opferblock mit der Form des gewendeten Teils. Jetzt oben Bearbeitungen anlegen, z. B. Adaptiv.', 'ok', 8000);
}
// Nullpunkt der Aufnahme für das Teil darin (Aufspannung 2 …): Die Aufnahme bleibt gespannt, das gewendete Teil liegt in
// der Tasche – seine Lage ist bekannt. Ein Teilpunkt q (Datei) liegt in Seite 1 bei w0, in der Aufnahme (gewendet um X
// bzw. Y, oberste „Tiefe“ in der Tasche, auf dem Taschenboden) bei wN und in dieser Aufspannung bei w2. Liegt das Teil
// hier genauso gewendet wie in der Aufnahme, ist w2 − wN überall gleich (reine Verschiebung) → Nullpunkt = Nullpunkt der
// Aufnahme + Verschiebung. Sonst (anders gewendet, gedreht): Fehlermeldung, normaler Nullpunkt gilt.
let nestOrgCache = null;
function nestOriginFor() {
  const p = S.project;
  if (!p.nest || !p.sides || !(p.side > 0) || S.nestOn || rotOn(p) || !p.model) return { ok: false, err: tr('Nur in Aufspannung 2 … mit einer Negativ-Aufnahme.') };
  const m = p.model, s0 = side0Of(p), cfg = Object.assign({}, NEST_DEFAULTS, p.nest.cfg);
  const key = JSON.stringify([nestDepKey(), cfg, originOf(p.nest), m.rot, m.rzEff, m.shift, m.scale, s0.modelRot, s0.stock]);
  if (nestOrgCache && nestOrgCache.key === key) return nestOrgCache.res;
  const res = (() => {
    const nd = nestDepGet(); if (!nd) return { ok: false, err: tr('Aufnahme nicht berechenbar.') };
    const nm = nestMap(nd, cfg); if (!nm) return { ok: false, err: tr('Die Aufnahme hat keine Tasche.') };
    const pl = nm.pl;
    // Seite 1: Modell → Maschinenraum
    const t0 = transformedModel(m, s0.modelRot, +s0.stock.rot || 0), R0 = eulerMat([s0.modelRot[0], s0.modelRot[1], t0.rzEff]), sc = m.scale || 1;
    const w0 = (q) => [0, 1, 2].map(i => (R0[i][0] * q[0] + R0[i][1] * q[1] + R0[i][2] * q[2]) * sc + t0.shift[i]);
    const wN = (w) => nm.toNest(w[0], w[1], w[2], 0);   // erste Tasche (vorne links)
    const b = meshBounds(m.orig), Q = [[b.xmin, b.ymin, b.zmin], [b.xmax, b.ymin, b.zmin], [b.xmin, b.ymax, b.zmin], [b.xmin, b.ymin, b.zmax], [b.xmax, b.ymax, b.zmax]];
    const dl = Q.map(q => { const a = modelToWorld(q), c = wN(w0(q)); return [a[0] - c[0], a[1] - c[1], a[2] - c[2]]; });
    if (dl.some(d => Math.hypot(d[0] - dl[0][0], d[1] - dl[0][1], d[2] - dl[0][2]) > 0.01)) {
      const fl = FLIPS.find(f => f[0] === cfg.flip)?.[1] || cfg.flip;
      return { ok: false, err: tr('Das Teil liegt in dieser Aufspannung anders als in der Aufnahme ({0}). Gleich wenden und nicht drehen – sonst passt der Nullpunkt nicht.').replace('{0}', tr(fl)) };
    }
    // Nullpunkt der Aufnahme in ihrem Raum: Block mittig, Unterseite Z 0 (Netz und Rohteil wie in der Aufnahme)
    const bl = pl.block, hx = bl.shape === 'cyl' ? bl.diameter / 2 : bl.sizeX / 2, hy = bl.shape === 'cyl' ? bl.diameter / 2 : bl.sizeY / 2;
    const stN = stockBoxOf(nestStockOf(bl), { xmin: -hx, xmax: hx, ymin: -hy, ymax: hy, zmin: 0, zmax: bl.sizeZ });
    const oN = originAt(Object.assign({}, p.nest), stN, (q) => q.slice());
    return { ok: true, q: [oN[0] + dl[0][0], oN[1] + dl[0][1], oN[2] + dl[0][2]], label: originLabel(p.nest) };
  })();
  nestOrgCache = { key, res };
  return res;
}
// Einstellungen der Aufnahme oder kleinster Fräser geändert: Opferblock und Tasche neu erzeugen (Bahnen werden veraltet)
function nestChanged() {
  const p = S.project; if (!S.nestOn) return;
  const nb = nestBuild();
  if (!nb.model.orig.length) { toast(nb.N.warnings[0] || 'Keine Tasche möglich.', 'warn', 7000); return; }
  p.model = nb.model; p.stock = nb.stock;
  for (const op of p.ops) { op.boundary.faces = []; op.boundary.facesEx = []; }
  applyModelTransform(); S.verify = null;
  modelChanged(false);
  markDirty();
}
// Freistiche folgen dem kleinsten Fräser der Aufnahme
function nestToolCheck() {
  const p = S.project;
  if (!S.nestOn || p.nest.cfg.reliefs === false || !nestAutoR(p.nest.cfg)) return;
  const r = nestCornerR(p.ops), cur = p.model?.nest?.info?.cornerR;
  if (cur !== undefined && Math.abs(r - cur) > 1e-9) { nestChanged(); toast(tr('Freistiche an Fräser Ø{0} mm angepasst.').replace('{0}', fmt(2 * r, 3)), 'ok'); }
}
// Aufnahme als Datei (OBJ oder STL nach Endung), z. B. zum Ändern in einem anderen Programm
async function exportNest(file) {
  const m = S.project.model;
  if (!S.nestOn || !m?.pos?.length) return null;
  const name = m.name;
  const path = file || await window.fw.savePath({ kind: 'modell', title: tr('Aufnahme exportieren'), defaultPath: name + '.obj', filters: [{ name: 'OBJ', extensions: ['obj'] }, { name: 'STL', extensions: ['stl'] }] });
  if (!path) return null;
  status(tr('Aufnahme wird gespeichert …'));
  await window.fw.writeFile(path, /\.stl$/i.test(path) ? toSTL(m.pos, name) : toOBJ(m.pos, name));
  status('');
  savedToast(path, tr('Aufnahme gespeichert: {0}').replace('{0}', path.split(/[\\/]/).pop()));
  return path;
}
function deleteNest() {
  const p = S.project; if (!p.nest) return;
  const ops = S.nestOn ? p.ops : p.nest.ops;
  if (ops.length && !confirm(tr('Negativ-Aufnahme mit {0} Operation(en) löschen?').replace('{0}', ops.length))) return;
  if (S.nestOn && !exitNest()) return;
  for (const o of p.nest.ops) S.results.delete(o.id);
  p.nest = null; S.nestKey = null; S.nestDep = null;
  markDirty(); refreshTree(); renderProps();
}

export function modelChanged(fit = false) {
  const m = S.project.model;
  ensureSim(); updateToolbarMode();
  if (rotOn(S.project) && m) { viewer.setModel(null); stockChanged(fit); return; }   // 4-Achs: Lage auf der Achse kommt vom Rechner
  // Negativ-Aufnahme: Umrisslinien der Tasche (aus der Taschenform, verschoben wie das Netz) und Höhen-Tönung statt Netzkanten
  let lines = null;
  if (m?.nest?.lines?.length) { const sh = m.shift || [0, 0, 0]; lines = m.nest.lines.slice(); for (let i = 0; i < lines.length; i += 3) { lines[i] += sh[0]; lines[i + 1] += sh[1]; lines[i + 2] += sh[2]; } }
  viewer.setModel(m ? m.pos : null, m ? m.groups : null, { edges: !m?.nest, lines, tint: !!m?.nest });
  viewer.setGhost(nestGhostPos());
  renderScaleBox();
  const gl = document.getElementById('vis-ghost')?.parentElement; if (gl) gl.style.display = S.nestOn ? '' : 'none';
  stockChanged(fit);
}
// Negativ-Aufnahme: das echte Teil (Seite 1) gewendet in der Tasche, so wie es hineingesteckt wird – zum Ansehen, ob es
// passt (Anzeige „Teil“ oben rechts). Gleiche Abbildung wie beim Nullpunkt für Aufspannung 2 (nestOriginFor).
function nestGhostPos() {
  const p = S.project, m = p.model, b = S.nestBack;
  if (!S.nestOn || !m?.nest || !b?.model?.orig?.length) return null;
  const nd = nestDepGet(); if (!nd) return null;
  const nm = nestMap(nd, Object.assign({}, NEST_DEFAULTS, p.nest.cfg)); if (!nm) return null;
  const src = transformedModel(b.model, b.s0.modelRot, +b.s0.stock.rot || 0).pos;
  const sh = m.shift || [0, 0, 0], n = src.length, out = new Float32Array(n * nm.pockets.length);
  // gewendet = um X bzw. Y gedreht (zwei Achsen gespiegelt): Umlaufsinn der Dreiecke bleibt; ein Teil je Tasche
  nm.pockets.forEach((_, k) => {
    for (let i = 0; i < n; i += 3) { const q = nm.toNest(src[i], src[i + 1], src[i + 2], k); out[k * n + i] = q[0] + sh[0]; out[k * n + i + 1] = q[1] + sh[1]; out[k * n + i + 2] = q[2] + sh[2]; }
  });
  return out;
}
// Lage in der Aufnahme: Punkt (Maschinenraum Seite 1) → Raum der Aufnahme (Blockmitte unten), im Teil in Tasche k.
// Mehrere Taschen: Tasche (i, j) um (i · px, j · py) gegenüber der ersten (vorne links); pockets[k] = [i, j, dx, dy].
let nestMapCache = null;
function nestMap(nd, cfg) {
  const key = JSON.stringify([nd.key, nd.zTop, cfg]);
  if (nestMapCache?.key === key) return nestMapCache.v;
  const v = nestMapCalc(nd, cfg); nestMapCache = { key, v }; return v;
}
function nestMapCalc(nd, cfg) {
  const dep = nd.dep, T = nestTile(dep, cfg), pl = nestPlace(T, cfg); if (!pl) return null;
  const t = T.info?.tile || { nx: 1, ny: 1, px: 0, py: 0 }, pockets = [];
  for (let j = 0; j < t.ny; j++) for (let i = 0; i < t.nx; i++) pockets.push([i, j, i * t.px, j * t.py]);
  const g = dep.grid, xc = g.x0 + g.nx * g.h / 2, yc = g.y0 + g.ny * g.h / 2, zcut = nd.zTop - dep.info.depth, gapZ = Math.max(0, +cfg.gapZ || 0), fy = cfg.flip === 'y';
  const toNest = (x, y, z, k = 0) => { const o = pockets[k]; return [(fy ? 2 * xc - x : x) + o[2] - pl.pcx, (fy ? y : 2 * yc - y) + o[3] - pl.pcy, pl.block.sizeZ - (z - zcut) - gapZ]; };
  return { pl, tile: t, pockets, toNest };
}
// Aufspannung 2 … in der Aufnahme mit mehreren Taschen (Nullpunkt der Aufnahme): je gewählter Tasche ein Teil. Gerechnet
// wird das Teil in der ersten Tasche; die Bahnen gelten für jedes gewählte Teil, versetzt um den Abstand der Taschen
// (wie „Modell mit Rohteil“ bei mehreren Teilen). null = keine solche Lage.
function nestCopyInfo(p = S.project) {
  if (!p?.sides || !(p.side > 0) || !p.nest || !p.originNest || S.nestOn || rotOn(p) || !p.nest.cfg?.multi) return null;
  const r = nestOriginFor(); if (!r.ok) return null;
  const nd = nestDepGet(); if (!nd) return null;
  const nm = nestMap(nd, Object.assign({}, NEST_DEFAULTS, p.nest.cfg)); if (!nm || nm.pockets.length < 2) return null;
  const sel = nestSelOf(p, nm.pockets.length);
  return { nm, sel, offs: nm.pockets.filter((_, k) => sel[k]).map(o => [o[2], o[3]]) };
}
// für das NC-Fenster: Teile in der Aufnahme (Anzahl, Liste der Taschennummern) oder null
export function nestCopies(p = S.project) { const ni = nestCopyInfo(p); if (!ni) return null; const ks = ni.sel.map((v, k) => (v ? k + 1 : 0)).filter(Boolean); return { n: ks.length, total: ni.sel.length, list: ks.join(', ') }; }
// gewählte Taschen (Teile, die bearbeitet werden); Standard: alle
function nestSelOf(p, n) { const s = Array.isArray(p.nestSel) && p.nestSel.length === n ? p.nestSel.map(Boolean) : new Array(n).fill(true); return s.some(Boolean) ? s : new Array(n).fill(true); }
// Simulation passend zur Einrichtung (3-Achs: Höhenraster, 4-Achs: Rundmaterial mit kreisendem Werkzeug)
function ensureSim() {
  const want = rotOn(S.project) ? RotSimPlayer : SimPlayer;
  if (sim && sim.constructor === want) return;
  if (sim) sim.reset();
  sim = new want(viewer, simCtx);
}
// Maschine umschalten: 3-Achs <-> 4-Achs (Drehachse A)
function setMachineMode(mode) {
  const p = S.project, m = p.model;
  // laufende Berechnung gehört zur alten Einrichtung: abbrechen (sonst bliebe sie hängen, die Ergebnisse gelten nicht mehr)
  if (S.computing || S.queue.length || S.verifyJob) cancelCompute();
  if (mode === '4') {
    if (!m) return;
    if (!p.rotary) p.rotary = defaultRotary(transformMesh(m.orig, { rx: 0, ry: 0, rz: 0, scale: m.scale || 1 }));
    p.rotary.on = true;
    if (p.ops.some(o => !isRotType(o.type))) toast('3-Achs-Operationen gelten in der 4-Achs-Einrichtung nicht – sie werden nicht berechnet und nicht ausgegeben (ausschalten oder löschen).', 'warn', 9000);
  } else if (p.rotary) p.rotary.on = false;
  S.results.clear(); for (const id of [...viewer.pathObjs.keys()]) viewer.removePath(id);
  for (const op of p.ops) op.ver++;
  S.verify = null; S.fitNext = true;
  viewer.setRotStock(null); viewer.setRotSim(null);
  updateToolbarMode();
  modelChanged(true);
}
function rotChanged() { for (const op of S.project.ops) op.ver++; S.fitNext = false; stockChanged(false); }
function stockGizmoPos() { const st = stockBox(); return st ? [(st.xmin + st.xmax) / 2, (st.ymin + st.ymax) / 2, st.zmax] : null; }
// mode: 'translate' = Rohteil mit Pfeilen verschieben, 'rotate' = Rohteil mit dem Ring um Z drehen
function toggleStockGizmo(force, mode = 'translate') {
  const on = force !== undefined ? force : (viewer.gizmoMode !== mode || S.gizmoKind === 'copies');
  if (!on) { viewer.setGizmo(null); renderProps(); syncGizmoBtn(); return; }
  S.gizmoKind = 'stock';
  const cbs = mode === 'rotate' ? {
    onEnd: (d) => {
      if (Math.abs(d.rz) > 1e-6) setStockRotation((+S.project.stock.rot || 0) + Math.round(d.rz * 100) / 100);
      viewer.setGizmo(stockGizmoPos(), cbs, 'rotate'); renderProps();
    },
  } : {
    onChange: (d) => { const st = stockBox([d.x, d.y, d.z]); viewer.setStock(st); },
    onEnd: (d) => {
      const so = S.project.stock;
      so.dx = Math.round(((+so.dx || 0) + d.x) * 100) / 100; so.dy = Math.round(((+so.dy || 0) + d.y) * 100) / 100; so.dz = Math.round(((+so.dz || 0) + d.z) * 100) / 100;
      for (const op of S.project.ops) op.ver++;
      stockChanged(); viewer.setGizmo(stockGizmoPos(), cbs);
    },
  };
  viewer.setGizmo(stockGizmoPos(), cbs, mode);
  renderProps(); syncGizmoBtn();
}
function syncGizmoBtn() { $('#nav-rohteil')?.classList.toggle('on', !!viewer.gizmoMode && S.gizmoKind !== 'copies'); $('#copies-drag')?.classList.toggle('on', viewer.gizmoActive && S.gizmoKind === 'copies'); }
// Knopf am Bildrand: Einrichtung öffnen, zur Lage-Gruppe springen, Pfeile einschalten (zweiter Klick: aus)
function stockMoveFromView() {
  if (!S.project.model) return toast('Erst ein Modell laden.');
  if (viewer.gizmoMode) return toggleStockGizmo(false);
  if (S.sel.kind !== 'setup') selectNode({ kind: 'setup' });
  toggleStockGizmo(true, 'translate');
  openSection(tr('Lage: Modell im Rohteil'))?.scrollIntoView({ block: 'start' });
}
export function stockChanged(fit = false) {
  if (rotOn(S.project) && S.project.model) {
    viewer.setSupports(null); viewer.setHold(null);
    sim?.reset();
    if (fit) S.fitNext = true;
    markDirty(); setupWorker(); refreshTree();
    if (S.sel.kind === 'setup') renderProps();
    return;
  }
  const st = stockBox();
  viewer.setStock(st);
  viewer.setOrigin(st ? originPoint() : null, st ? Math.max(6, Math.min(25, (st.xmax - st.xmin) * 0.12)) : 10);
  drawSupports(); drawHold();
  sim?.reset();
  if (fit) viewer.setView('iso');
  markDirty();
  setupWorker();
  refreshTree();
  if (S.sel.kind === 'setup') renderProps();
  updateOverlay();
}

// ---------------------------------------------------------------------------
// Projekt speichern/laden
const b64 = {
  enc(arr) { const u = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); },
  dec(str, T) { const s = atob(str); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new T(u.buffer); },
};
// Aufnahme im Projekt: Tiefenbild in µm, mit gzip gepackt (große ebene Flächen werden sehr klein)
async function gzip(u8, pack) { const st = new Blob([u8]).stream().pipeThrough(pack ? new CompressionStream('gzip') : new DecompressionStream('gzip')); return new Uint8Array(await new Response(st).arrayBuffer()); }
async function packNestDep(nd) {
  const D = nd.dep.D, U = new Uint32Array(D.length);
  for (let k = 0; k < D.length; k++) U[k] = Math.max(0, Math.round(D[k] * 1000));
  return { key: nd.key, grid: nd.dep.grid, info: nd.dep.info, warnings: nd.dep.warnings, D: b64.enc(await gzip(new Uint8Array(U.buffer), true)) };
}
async function unpackNestDep(z) {
  const raw = await gzip(b64.dec(z.D, Uint8Array), false), U = new Uint32Array(raw.buffer, raw.byteOffset, raw.byteLength >> 2);
  return { key: z.key, dep: { D: Float32Array.from(U, v => v / 1000), grid: z.grid, info: z.info, warnings: z.warnings || [] } };
}
async function projectText() {
  const p = S.project;
  const usedTools = [...new Set(allOps(p).flatMap(o => [o.toolId, o.finish && o.finishToolId ? o.finishToolId : null]).filter(Boolean))].map(getTool).filter(Boolean);
  const ids = new Set(allOps(p).map(o => o.id)), act = new Set(p.ops.map(o => o.id));
  // Aufnahme aktiv: gespeichert wird das Teil (Seite), die Aufnahme separat
  const v = S.nestOn ? Object.assign({}, p, { model: S.nestBack.model, ops: S.nestBack.ops, stock: S.nestBack.stock }, S.nestBack.origin) : p;
  const nest = p.nest ? Object.assign({}, p.nest, S.nestOn ? { ops: p.ops, ...originOf(p) } : {}) : null;
  const data = {
    format: 'frezari-1', name: v.name, stock: v.stock, ...originOf(v), accuracy: v.accuracy, material: v.material, cutSet: v.cutSet || null, post: v.post, rotary: v.rotary || null, supports: v.supports || null, mods: v.mods || [], holderD: +v.holderD || 16, copies: v.copies || null,
    ops: v.ops, tools: usedTools,
    // Seiten: die aktive steht oben (ops, stock, Nullpunkt), beide zusätzlich in sides
    sides: v.sides ? v.sides.map((d, i) => i === v.side ? sideStash(v) : d) : null, side: v.side || 0,
    sideKeys: v.sides ? v.sides.map((_, i) => i === v.side ? (S.nestOn ? S.partKey : sideKey(i)) : S.sideKeys[i]) : null,
    nest, nestKey: p.nest ? (S.nestOn ? nestKey() : S.nestKey) : null,
    nestDepth: p.nest && S.nestDep && S.nestDep.key === nestDepKey() ? await packNestDep(S.nestDep) : null,
    model: v.model ? { name: v.model.name, rot: v.model.rot, scale: v.model.scale, placeOnBed: v.model.placeOnBed, orig: b64.enc(v.model.origRaw || v.model.orig), stretch: v.model.stretch || null, groups: b64.enc(v.model.origGroups), sketch: v.model.sketch || undefined } : null,
    results: Object.fromEntries([...S.results].filter(([id, r]) => r.moves && !r.error && ids.has(id)).map(([id, r]) => [id, { ver: r.ver, chainSig: r.chainSig, moves: b64.enc(new Float32Array(r.moves)), A: r.A ? b64.enc(new Float32Array(r.A)) : undefined, stats: r.stats, warnings: r.warnings, info: r.info ? { finishFrom: r.info.finishFrom, finishTool: r.info.finishTool, chamferAllow: r.info.chamferAllow, loadChecked: r.info.loadChecked, viewLift: r.info.viewLift, mode: r.info.mode, range: r.info.range } : undefined,
      fresh: act.has(id) ? opStatus(p.ops.find(o => o.id === id)) === 'fertig' : !!r.sideFresh, fx: 2 }])),
  };
  return JSON.stringify(data);
}
// Kopie des Projekts als Datei (z. B. zum Anhängen an eine Fehlermeldung) – das offene Projekt bleibt, wie es ist
export async function saveProjectCopy() {
  if (!S.project.model) { toast(tr('Kein Projekt zum Speichern.'), 'warn'); return null; }
  const path = await window.fw.save({ kind: 'projekt', title: tr('Kopie des Projekts speichern'), defaultPath: (S.project.name || 'Projekt') + '-Meldung.fwk', filters: [{ name: 'Frezari-Projekt', extensions: ['fwk'] }], data: await projectText() });
  if (path) savedToast(path, tr('Kopie gespeichert.'));
  return path;
}
async function saveProject(as = false) {
  const p = S.project;
  const text = await projectText();
  let path = p.file;
  if (as || !path) {
    path = await window.fw.save({ kind: 'projekt', title: 'Projekt speichern', defaultPath: (p.name || 'Projekt') + '.fwk', filters: [{ name: 'Frezari-Projekt', extensions: ['fwk'] }], data: text });
    if (!path) return false;
    p.file = path;
  } else { await window.fw.writeFile(path, text); window.fw.addRecent?.(path); }
  S.dirty = false; updateTitle();
  rememberProject(p);
  savedToast(path, tr('Projekt gespeichert.'));
  return true;
}
async function loadProject(file) {
  const d = JSON.parse(new TextDecoder().decode(new Uint8Array(file.data)));
  if (!['frezari-1', 'opencam-1', 'fraeswerk-1'].includes(d.format)) throw new Error('Kein Frezari-Projekt.');
  const p = newProject();
  Object.assign(p, { name: d.name, stock: d.stock, origin: d.origin, originOffset: d.originOffset || [0, 0, 0], originEdge: d.originEdge, originPick: d.originPick ?? null, originPickZ: d.originPickZ, originStock: d.originStock ?? null, originNest: d.originNest || null, nestSel: d.nestSel || null,
    accuracy: d.accuracy, material: d.material, cutSet: d.cutSet || null, post: d.post || p.post, ops: d.ops, file: file.path, sides: d.sides || null, side: d.sides ? (d.side || 0) : 0, rotary: d.rotary || null, supports: d.supports || null, hold: d.hold || null, mods: d.mods || [], holderD: +d.holderD || 16, copies: d.copies || null,
    nest: d.nest ? Object.assign({}, d.nest, { cfg: Object.assign({}, NEST_DEFAULTS, d.nest.cfg || {}), ops: d.nest.ops || [] }) : null });
  migrateHold(p);
  fixCutSet(p);
  S.nestKey = d.nestKey || null;
  S.nestDep = d.nestDepth ? await unpackNestDep(d.nestDepth).catch(() => null) : null;
  normalizeOrigin(p);
  S.sideKeys = d.sideKeys || [];
  for (const t of d.tools || []) if (!S.library.find(x => x.id === t.id)) S.library.push(t);
  saveLibrary();
  // ältere Projekte: neu hinzugekommene Einstellungen mit Standardwerten ergänzen (bestehende bleiben)
  if (p.sides) {
    const a = d.sides[p.side] || {};
    p.sides[p.side] = p.side ? { turn: sideTurn(a.turn || a.flip ? a : { flip: 'x' }), name: a.name, ...(a.stockSrc ? { stockSrc: a.stockSrc } : {}) } : {};   // aktive steht oben (Lage bleibt hier)
    for (let i = 1; i < p.sides.length; i++) if (i !== p.side && p.sides[i] && !p.sides[i].turn) p.sides[i].turn = sideTurn(p.sides[i]);
  }
  for (const op of allOps(p)) {
    if (!OP_TYPES[op.type]) continue;
    // Gewinde: Korrektur war je Seite (radialAdjust), seit 14.11.2026 am Durchmesser (diaAdjust) – umrechnen
    if (op.type === 'thread' && !('diaAdjust' in op)) { op.diaAdjust = Math.round((+op.radialAdjust || 0) * 2 * 1000) / 1000; delete op.radialAdjust; }
    // Helix: „Maßkorrektur Ø“ und „Aufmaß für die Schlichtrunde“ (15.11.2026) → „Aufmaß Schruppen“ und „Aufmaß nach dem
    // Schlichten“ – gleiches Fertigmaß wie vorher
    if ((op.type === 'bore' || op.type === 'rotBore') && !('roughStock' in op)) {
      const dA = +op.diaAdjust || 0, r5 = (v) => Math.round(v * 1e5) / 1e5;
      if (op.finishPass && (+op.finishAllow || 0) > 0) { op.roughStock = r5(+op.finishAllow); op.finishStock = r5((+op.finishStock || 0) - dA / 2); }
      else { op.roughStock = r5(-dA / 2); op.finishPass = false; }
      delete op.diaAdjust; delete op.finishAllow;
    }
    const def = (isRotType(op.type) ? defaultRotOp : defaultOp)(op.type, S.library.find(x => x.id === op.toolId) || null, p.material);
    for (const [k, v] of Object.entries(def)) if (!(k in op)) op[k] = v;
  }
  S.project = p;
  S.nestOn = false; S.nestBack = null;
  S.results.clear(); S.verify = null; sim?.reset();
  for (const id of [...viewer.pathObjs.keys()]) viewer.removePath(id);
  if (d.model) {
    p.model = { name: d.model.name, rot: d.model.rot, scale: d.model.scale || 1, placeOnBed: d.model.placeOnBed !== false, orig: b64.dec(d.model.orig, Float32Array), origGroups: b64.dec(d.model.groups, Int32Array), sketch: d.model.sketch || null };
    if (Array.isArray(d.model.stretch)) setStretch(p.model, d.model.stretch);
    applyModelTransform();
  }
  // gespeicherte Bahnen übernehmen (gelten für das gleiche Raster); die der anderen Seite gelten, wenn ihre Grundlage gleich bleibt.
  // Vor dem Einrichten laden: Seite 2 braucht die Bahnen von Seite 1 für ihr Ausgangs-Rohteil.
  const loaded = [];
  for (const [id, r] of Object.entries(d.results || {})) {
    const op = allOps(p).find(o => o.id === id); if (!op) continue;
    // gespeicherte Bahnen aus älteren Fassungen verwerfen (neu rechnen), wo ein Fehler sie betraf (fx = Stand der Korrekturen):
    // 1 – Helix konnte in der Mitte senkrecht eintauchen; 2 – gleichmäßige Belastung nahm bei Parallel & Co. den unsichtbaren
    // Schlichtvorschub als Maßstab und bremste zu stark (nur wo der vom Vorschub abwich)
    const fx = r.fx ?? (r.bv ? 1 : 0);
    if ((op.type === 'bore' || op.type === 'rotBore') && fx < 1) continue;
    if (fx < 2 && LOAD_TYPES.has(op.type) && !FIN_FEED_TYPES.has(op.type) && op.loadLimit !== false && +op.finishFeed && +op.finishFeed !== +op.feed) continue;
    const moves = new Float64Array(b64.dec(r.moves, Float32Array));
    const res = { ver: r.ver, setupVer: -1, chainSig: r.chainSig ?? '', moves, A: r.A ? new Float64Array(b64.dec(r.A, Float32Array)) : null, stats: r.stats, warnings: r.warnings || [], info: r.info, sideFresh: r.fresh !== false };
    S.results.set(id, res);
    if (p.ops.includes(op)) loaded.push([op, res, r.chainSig]);
  }
  modelChanged(true);
  for (const [op, res, cs] of loaded) { res.setupVer = S.setupVer; if (cs === undefined) res.chainSig = chainSig(op); showPath(op.id, res, { visible: op.visible !== false }); }
  S.dirty = false; updateTitle();
  resetHistory();
  selectNode({ kind: 'setup' });
  toast(`Projekt „${p.name}“ geladen.`, 'ok');
}
async function openAny() {
  const f = await window.fw.open({ kind: 'projekt', title: 'Öffnen', filters: [{ name: 'Projekte und Modelle', extensions: ['fwk', 'stl', 'obj', 'step', 'stp', 'iges', 'igs', 'dae', 'dxf', 'svg'] }, { name: 'Alle Dateien', extensions: ['*'] }] });
  if (!f) return;
  await openFile(f);
}
async function openFile(f) {
  try {
    if (f.name.toLowerCase().endsWith('.fwk')) await loadProject(f);
    else await importModel(f);
  } catch (err) { console.error(err); toast('Öffnen fehlgeschlagen: ' + err.message, 'err', 8000); }
}
async function importDialog() {
  const f = await window.fw.open({ kind: 'modell', title: 'Modell importieren', filters: [{ name: '3D-Modelle (STEP, STL, OBJ, IGES, DAE)', extensions: ['step', 'stp', 'stl', 'obj', 'iges', 'igs', 'dae'] }, { name: '2D-Zeichnungen (DXF, SVG)', extensions: ['dxf', 'svg'] }] });
  if (f) await importModel(f);
}
function newProjectAction() {
  if (S.dirty && !confirm('Ungespeicherte Änderungen verwerfen?')) return;
  cancelCompute();
  S.project = newProject();
  S.nestOn = false; S.nestBack = null; S.nestDep = null;
  S.sideKeys = []; S.startStock = null;
  S.results.clear(); for (const id of [...viewer.pathObjs.keys()]) viewer.removePath(id);
  S.verify = null; sim.reset();
  modelChanged(true);
  S.dirty = false; updateTitle();
  resetHistory();
  selectNode({ kind: 'setup' });
}
function loadDemo() {
  const pos = demoPart();
  setModel({ name: 'Beispielteil.stl', orig: pos, origGroups: computeFaceGroups(pos), rot: [0, 0, 0], scale: 1, placeOnBed: true });
  void toBinarySTL;
}

// ---------------------------------------------------------------------------
// Werkzeugleiste
function buildToolbar() {
  const tb = $('#toolbar');
  const btn = (icon, label, title, fn) => h('button', { class: 'tbbtn', title, onclick: fn, id: 'tb-' + icon, html: ICON[icon] + `<span>${label}</span>` });
  const group = (label, ...b) => h('div', { class: 'tbgroup', 'data-g': label }, h('div', { class: 'tbbtns' }, ...b), h('div', { class: 'tblabel' }, label));
  const ibtn = (icon, title, fn, id) => h('button', { class: 'tbibtn', title, onclick: fn, id, html: ICON[icon] });
  tb.append(
    h('div', { class: 'logo', html: ICON.logo + '<span class="lg-t"><b>Frezari</b><small id="projname"></small></span>' }),
    group('Datei',
      btn('neu', 'Neu', 'Neues Projekt', newProjectAction),
      btn('oeffnen', 'Öffnen', 'Projekt oder Modell öffnen (Strg+O)', openAny),
      btn('speichern', 'Speichern', 'Projekt speichern (Strg+S)', () => saveProject(false)),
      btn('import', 'Importieren', 'Modell importieren: STEP, STL, OBJ, IGES, DAE (Collada)', importDialog),
      h('div', { class: 'tbstack' }, ibtn('undo', 'Rückgängig (Strg+Z)', undo, 'tb-undo'), ibtn('redo', 'Wiederholen (Strg+Y)', redo, 'tb-redo'))),
    group('Einrichten',
      btn('rohteil', 'Rohteil', 'Modell, Rohteil, Nullpunkt und Genauigkeit einstellen', () => selectNode({ kind: 'setup' })),
      btn('werkzeug', 'Werkzeuge', 'Fräser-Bibliothek: Fräser anlegen und bearbeiten', () => openToolLibrary())),
    group('Schruppen',
      btn('adaptiv', 'Adaptiv', 'Adaptives Ausräumen: gleichmäßige Belastung, schnelles Schruppen', () => addOp('adaptive')),
      btn('tasche', '3D-Tasche', 'Klassisches Ausräumen mit parallelen Bahnen (von innen nach außen)', () => addOp('pocket')),
      btn('rest', 'Rest', 'Restmaterial: nur nacharbeiten, was ein größerer Fräser stehen ließ (z. B. Innenecken)', () => addOp('rest'))),
    group('Schlichten',
      btn('planen', 'Planen', 'Rohteiloberseite plan fräsen', () => addOp('face')),
      btn('kontur', 'Kontur', 'Kontur fräsen (2D-Profil): Außen- oder Innenkontur, auch ausschneiden mit Haltestegen', () => addOp('profile')),
      btn('fase', 'Fase', 'Fase: Kanten brechen mit Fasenfräser (Winkel, Tiefe) – stoppt automatisch vor Wänden und Hindernissen', () => addOp('chamfer')),
      btn('parallel', 'Parallel', 'Parallel-Schlichten (für flache bis mittelsteile Flächen)', () => addOp('parallel')),
      btn('wasserlinie', 'Wasserlinie', 'Z-Ebenen-Schlichten (für steile Wände)', () => addOp('waterline')),
      btn('ecken', 'Ecken', 'Ecken nachfahren (Pencil): eine Bahn genau entlang jeder Innenkante und Kehle – nach dem Schlichten mit dem Kugelfräser', () => addOp('pencil'))),
    group('2D',
      btn('gravur', 'Gravieren', 'Gravieren: Text oder 2D-Zeichnung (DXF/SVG) – auf der Linie, V-Carve oder ausräumen', () => addOp('engrave')),
      btn('laser', 'Laser', 'Laser (Carvera-Lasermodul): Text oder Zeichnung brennen, schneiden oder füllen', () => addOp('laser'))),
    group('Bohren',
      btn('bohren', 'Bohren', 'Bohrungen bohren (einfach, Tieflochbohren, Spanbruch)', () => addOp('drill')),
      btn('helix', 'Helix', 'Bohrung fräsen: Schraubenlinie mit kleinerem Fräser (jeder Ø ohne passenden Bohrer)', () => addOp('bore')),
      btn('gewinde', 'Gewinde', 'Gewinde fräsen (innen/außen, rechts/links, metrisch)', () => addOp('thread'))),
    group('4-Achs',
      btn('rotadapt', 'Adaptiv 4-Achs', '4-Achs Adaptiv: je Schicht abgewickelt adaptiv ausräumen (gleiche Umschlingung, tief und schmal), dann um A gewickelt – mit Schlusslauf am Modell. Für jedes Drehteil.', () => addOp('rotAdaptive')),
      btn('rot3p1', 'Schruppen 3+1', '4-Achs Schruppen: je Seite steht die Drehachse still, Frezari räumt adaptiv aus (3+1)', () => addOp('rotRough')),
      btn('umfang', 'Umfang', '4-Achs Umfang: Spirale um das Teil, X, Z und A gleichzeitig – Vorschlichten (Schaftfräser) oder Schlichten (Kugelfräser), ganzes Teil oder nur die Nabe', () => addOp('rotRadial')),
      btn('flanken', 'Flanken', '4-Achs Flanken: Kugelfräser schlichtet Schaufeln, Stegen und Tragflächen (Impeller, Propeller) ringsum, die Drehachse folgt der Fläche', () => addOp('rotFlank')),
      btn('rotgewinde', 'Gewinde 4-Achs', '4-Achs Gewinde: Außengewinde auf der Drehachse fräsen – das Teil dreht sich, der Fräser (z. B. V-Fräser 60°) läuft je Umdrehung um die Steigung mit. Metrisch, Zoll, Whitworth, Trapez, flach oder eigenes Profil.', () => addOp('rotThread')),
      btn('rotbohren', 'Bohren 4-Achs', '4-Achs Bohren: Bohrungen quer zur Drehachse – die Achse dreht jede Bohrung nach oben, dann wird gebohrt wie in der 3-Achs-Einrichtung (einfach, Tieflochbohren, Spanbruch, Anbohren). Durchgangsbohrungen auf Wunsch von beiden Seiten.', () => addOp('rotDrill')),
      btn('rothelix', 'Helix 4-Achs', '4-Achs Helix: Bohrungen quer zur Drehachse mit dem Schaftfräser auf einer Schraubenlinie fräsen – die Achse dreht jede Bohrung nach oben. Jeder Ø ohne passenden Bohrer.', () => addOp('rotBore')),
      btn('abstechen', 'Abstechen', 'Abstechen: zuletzt das Teil links vom Rohteil trennen (Einstich, Teil dreht sich)', () => addOp('rotPart'))),
    group('Prüfen',
      btn('sim', 'Simulation', 'Materialabtrag simulieren', () => { selectNode({ kind: 'verify' }); sim.start(); }),
      btn('pruefen', 'Prüfen', 'Ergebnis prüfen: Kollisionen, Bauteilverletzung, Restmaterial', () => { selectNode({ kind: 'verify' }); verifyAll(); })),
    group('Ausgabe',
      btn('nc', 'NC-Code', 'G-Code mit Postprozessor erzeugen (Carvera Air u. a.)', () => ncOut()),
      btn('rohling', 'Rohling', 'Rohling fräsen: Rechteck, Vieleck, Zylinder oder Abschneiden ohne 3D-Modell – G-Code mit wenigen Klicks', () => openBlankDialog())),
    h('div', { style: 'flex:1' }),
    h('div', { class: 'tbright' },
      ibtn('messen', 'Messen (M)', () => toggleMeasure(), 'tb-messen'),
      ibtn('melden', 'Problem melden: Fehler, Idee oder Frage', () => openBugReport(), 'tb-melden'),
      ibtn('zahnrad', 'Einstellungen', () => openSettings(), 'tb-settings'),
      ibtn('hilfe', 'Hilfe', () => openAbout(), 'tb-hilfe')),
  );
  // Logo und Gruppen in einen eigenen Bereich, der bei schmalem Fenster seitlich rollt (Mausrad);
  // Messen/Einstellungen/Hilfe und die Fensterknöpfe bleiben immer sichtbar rechts
  const scroller = h('div', { class: 'tbscroll' });
  for (const c of [...tb.children]) if (!c.classList.contains('tbright')) scroller.append(c);
  tb.prepend(scroller);
  attachToolbarHelp(tb);
  // Verläufe für die Symbole oben (styles.css: .t = Fräser mit Metallglanz, .m = Material hell oben, dunkler unten)
  const mix = (a, k, b) => `color-mix(in srgb, var(${a}) ${k}%, ${b})`;
  document.body.insertAdjacentHTML('beforeend', `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
    <linearGradient id="ic-tool" x1="0" y1="0" x2="1" y2="0"><stop offset="0" style="stop-color:${mix('--icon-acc', 72, '#000')}"/><stop offset=".42" style="stop-color:${mix('--icon-acc', 70, '#fff')}"/><stop offset="1" style="stop-color:${mix('--icon-acc', 70, '#000')}"/></linearGradient>
    <linearGradient id="ic-mat" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:${mix('--icon-mat', 78, '#fff')}"/><stop offset="1" style="stop-color:${mix('--icon-mat', 86, '#000')}"/></linearGradient></defs></svg>`);
  scroller.addEventListener('wheel', (e) => { if (scroller.scrollWidth > scroller.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) { scroller.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
  // eigene Titelleiste: Fensterknöpfe (macOS: Ampel des Systems links)
  const fr = window.fw?.frame;
  if (fr?.custom) {
    document.body.classList.add('customframe', 'os-' + fr.platform);
    if (fr.platform !== 'darwin') {
      const wb = (id, title, svg, cmd) => h('button', { class: 'wbtn', id, title, html: svg, onclick: () => window.fw.winCtl(cmd) });
      const SV = (d) => `<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.1">${d}</svg>`;
      const maxB = wb('win-max', 'Maximieren', SV('<rect x="2" y="2" width="8" height="8"/>'), 'max');
      tb.append(h('div', { class: 'winctl' },
        wb('win-min', 'Minimieren', SV('<path d="M2 6.5h8"/>'), 'min'), maxB,
        wb('win-close', 'Schließen', SV('<path d="M2.5 2.5l7 7M9.5 2.5l-7 7"/>'), 'close')));
      window.fw.onWinState?.((st) => {
        maxB.title = st.maximized ? 'Wiederherstellen' : 'Maximieren';
        maxB.innerHTML = st.maximized ? SV('<rect x="2" y="3.5" width="6.5" height="6.5"/><path d="M4 3.5V2h6v6H8.5"/>') : SV('<rect x="2" y="2" width="8" height="8"/>');
        document.body.classList.toggle('winmax', !!st.maximized);
      });
    }
  }
  updateUndoButtons();
  updateToolbarMode();
}
// Werkzeugleiste: 3-Achs- oder 4-Achs-Bearbeitungen je nach Einrichtung
function updateToolbarMode() {
  const r = rotOn(S.project);
  for (const g of document.querySelectorAll('#toolbar .tbgroup')) {
    const k = g.dataset.g;
    if (['Schruppen', 'Schlichten', 'Bohren'].includes(k)) g.hidden = r;
    else if (k === '4-Achs') g.hidden = !r;
  }
}

// ---------------------------------------------------------------------------
// Baum
export function refreshTree() {
  const t = $('#tree'); t.innerHTML = '';
  const p = S.project;
  const node = (sel, iconHtml, name, sub, extra = {}) => {
    const isSel = S.sel.kind === sel.kind && S.sel.id === sel.id;
    const n = h('div', { class: 'tnode' + (extra.drag ? ' opnode' : '') + (isSel ? ' sel' : '') + (extra.disabled ? ' disabled' : '') + (extra.eye === false ? ' pathoff' : ''), style: `--d:${extra.depth || 0}`, onclick: () => selectNode(sel), title: extra.title || '',
      oncontextmenu: extra.menu ? (e) => { e.preventDefault(); selectNode(sel); showMenu(e.clientX, e.clientY, extra.menu()); } : null,
      onpointerdown: extra.drag ? (e) => opDragStart(e, extra.drag) : null },
      extra.badge ? h('span', { class: 'badge ' + extra.badge, title: STATUS_TXT[extra.badge] }) : null,
      iconHtml ? h('span', { html: iconHtml, style: 'width:18px;height:18px;display:inline-flex' }) : null,
      h('span', { class: 'tn-name' }, name),
      extra.chip ? h('span', { class: 'tn-body' + (extra.chip.mod ? ' mod' : ''), title: extra.chip.title }, extra.chip.text) : null,
      sub ? h('span', { class: 'tn-sub' }, sub) : null,
      extra.eye !== undefined ? h('span', { class: 'eye' + (extra.eye ? '' : ' off'), html: extra.eye ? ICON.auge : ICON.augeZu, style: 'width:16px;height:16px;display:inline-flex', title: extra.eyeTitle || (extra.eye ? 'Werkzeugweg ausblenden' : 'Werkzeugweg ist ausgeblendet – anklicken zum Einblenden'), onclick: (e) => { e.stopPropagation(); extra.onEye(); } }) : null);
    n.querySelectorAll('svg').forEach(s => { s.style.width = '100%'; s.style.height = '100%'; });
    return n;
  };
  t.append(h('div', { class: 'tsec' }, 'Einrichtung'));
  const st = stockBox();
  t.append(node({ kind: 'setup' }, ICON.rohteil, p.model ? p.model.name : 'Kein Modell', rotOn(p) ? `${tr('4-Achs')} · Ø${fmt(p.rotary.diameter, 1)}` : st ? `${fmt(st.xmax - st.xmin, 1)}×${fmt(st.ymax - st.ymin, 1)}×${fmt(st.zmax - st.zmin, 1)}` : ''));
  if (modsActive()) for (const md of mods()) {
    const nf = modFaces(md).length;
    t.append(node({ kind: 'mod', id: md.id }, ICON.rohteil, `${md.name} · ${tr('Modifikation')}`, `${nf} ${tr(nf === 1 ? 'Fläche' : 'Flächen')}`, { depth: 1, title: tr('Modell mit verlängerten Flächen – nur zum Fräsen') }));
  }
  t.append(node({ kind: 'tools' }, ICON.werkzeug, `Werkzeuge (${S.library.length})`, tr(activeCutSet(p)?.name || ''), { title: activeCutSet(p) ? `${tr('Schnittwerte')}: ${tr('Preset')} ${cutSetText(activeCutSet(p), tr)}` : '' }));
  t.append(h('div', { class: 'tsec' }, 'Operationen', h('span', {},
    p.model && !rotOn(p) ? h('button', { id: 'auto-plan', onclick: (e) => { e.stopPropagation(); openAutoPlan(); }, title: 'Operationen automatisch vorschlagen lassen (Schruppen, Rest, Schlichten, Bohrungen)' }, 'Auto') : null,
    h('button', { onclick: (e) => { e.stopPropagation(); computeAll(); }, title: 'Alle geänderten berechnen' }, 'alle rechnen'))));
  if (p.sides || p.nest) {
    // Aufspannungen 1, 2, 3 … und Negativ-Aufnahme. Mit Aufnahme in der Reihenfolge der Arbeit: Teil 1 | Aufnahme |
    // Teil 2 … (Teil 2 = gewendet in der Aufnahme, eigene Operationen) – dazu „+ Teil 2“, solange es noch keine gibt
    const n = p.sides ? p.sides.length : 1, ne = !!p.nest;
    const sideBtn = (i) => h('button', { class: !S.nestOn && p.side === i ? 'on' : '', id: 'side-' + i, title: sideName(i) + (i ? ' – ' + tr(ne ? 'Teil gewendet in der Aufnahme' : 'Werkstück in anderer Lage') : ' – ' + tr('erste Aufspannung')), onclick: () => { if (S.nestOn) { if (!exitNest()) return; } switchSide(i); } },
      `${ne ? tr('Teil') + ' ' + (i + 1) : p.sides ? 'A' + (i + 1) : tr('Teil')} · ${sideOps(p, i).length}`);
    const nestBtn = ne ? h('button', { class: S.nestOn ? 'on' : '', id: 'side-nest', title: 'Negativ-Aufnahme: Opferblock mit Tasche für das gewendete Teil', onclick: enterNest }, `${tr('Aufnahme ⊔')} · ${(S.nestOn ? p.ops : p.nest.ops).length}`) : null;
    const canAdd = p.model && !rotOn(p) && (ne || !S.nestOn);
    const addBtn = !canAdd ? null : ne && n < 2
      ? h('button', { id: 'side-add', title: tr('Teil 2 anlegen: das Teil gewendet wie in der Aufnahme – eigene Operationen für die Rückseite'), onclick: () => createSide2(p.nest.cfg.flip) }, tr('+ Teil 2'))
      : p.sides ? h('button', { id: 'side-add', title: tr('Neue Aufspannung (Werkstück gewendet)'), onclick: () => addSide('x180') }, '+') : null;
    t.append(h('div', { class: 'seg sidesel' }, ...(ne ? [sideBtn(0), nestBtn, ...Array.from({ length: n - 1 }, (_, i) => sideBtn(i + 1))] : Array.from({ length: n }, (_, i) => sideBtn(i))), addBtn));
  }
  if (!p.ops.length) t.append(h('div', { class: 'note' }, p.model ? 'Oben eine Bearbeitung wählen, z. B. „Adaptiv“ – oder alles vorschlagen lassen:' : 'Zuerst ein Modell importieren (STEP, STL, OBJ) – oder das Beispielteil laden.', h('div', { style: 'margin-top:8px' }, !p.model ? h('button', { class: 'btn small', onclick: loadDemo }, 'Beispielteil laden') : !rotOn(p) ? h('button', { class: 'btn small primary', id: 'auto-plan-empty', onclick: openAutoPlan }, 'Automatisch planen …') : null)));
  const icons = { adaptive: ICON.adaptiv, rest: ICON.rest, face: ICON.planen, parallel: ICON.parallel, waterline: ICON.wasserlinie, pencil: ICON.ecken, engrave: ICON.gravur, laser: ICON.laser, pocket: ICON.tasche, profile: ICON.kontur, chamfer: ICON.fase, drill: ICON.bohren, bore: ICON.helix, thread: ICON.gewinde, rotRough: ICON.rot3p1, rotRoughSim: ICON.rotsim, rotAdaptive: ICON.rotadapt, rotRadial: ICON.umfang, rotFlank: ICON.flanken, rotThread: ICON.rotgewinde, rotDrill: ICON.rotbohren, rotBore: ICON.rothelix, rotPart: ICON.abstechen };
  // mit welchem Körper die Bearbeitung rechnet (nur wenn es Modifikationen gibt): schnell prüfen, ob M1/M2 … stimmt
  const bodyChip = (op) => {
    if (!modsActive() || !mods().length || ['engrave', 'laser'].includes(op.type)) return null;
    const md = op.body ? mods().find(m => m.id === op.body) : null;
    return md ? { text: md.name, mod: true, title: tr('Rechnet mit Körper') + ' ' + md.name + ' (' + tr('Modifikation') + ')' }
      : { text: tr('Orig.'), mod: false, title: tr('Rechnet mit dem Original (ohne Modifikation)') };
  };
  p.ops.forEach((op, i) => {
    const tool = getTool(op.toolId);
    const r = S.results.get(op.id);
    const ftl = finishToolOf(op);   // eigener Schlichtfräser: im Baum gleich sichtbar (zweiter Werkzeugwechsel)
    t.append(node({ kind: 'op', id: op.id }, icons[op.type], `${i + 1}. ${op.name}`, tool ? `T${tool.number}${ftl ? ' + T' + ftl.number : ''}` : '–', {
      badge: opStatus(op), disabled: !live(op), depth: 0, chip: bodyChip(op),
      title: `${OP_TYPES[op.type].name}${tool ? ' – ' + tool.name : ''}${ftl ? ' – ' + tr('Schlichten') + ': ' + ftl.name : ''}${r?.stats ? ' – ' + fmtTime(r.stats.timeMin) : ''}`,
      eye: op.visible !== false, onEye: () => toggleOpVisible(op),
      menu: () => opMenu(op), drag: op,
    }));
  });
  if (p.model && !p.sides && !S.nestOn && p.ops.length && !rotOn(p)) t.append(h('div', { class: 'treeact' }, h('button', { class: 'btn small', id: 'side2-btn', onclick: () => p.nest ? createSide2(p.nest.cfg.flip) : addSide('x180'), title: 'Teil wenden: Aufspannung 2 anlegen. Rohteil und Modell werden zusammen umgedreht (gleicher Versatz) – für die Bearbeitung der Rückseite. Weitere Lagen in der Einrichtung unter „Aufspannungen“.' }, '⇅ Aufspannung 2 anlegen (Teil wenden)')));
  if (p.model && !p.nest && p.ops.length && !rotOn(p)) t.append(h('div', { class: 'treeact' }, h('button', { class: 'btn small', id: 'nest-btn', onclick: createNest, title: 'Negativ-Aufnahme anlegen: Opferblock mit einer Tasche in Form des gewendeten Teils – zum sicheren Spannen für die andere Seite.' }, '⊔ Negativ-Aufnahme anlegen')));
  t.append(h('div', { class: 'tsec' }, 'Ergebnis'));
  const tot = p.ops.reduce((a, op) => a + (live(op) ? (S.results.get(op.id)?.stats?.timeMin || 0) : 0), 0);
  const simHas = viewer?.groups.sim.children.length > 0;
  t.append(node({ kind: 'verify' }, ICON.pruefen, 'Simulation & Prüfung', tot ? fmtTime(tot) : '', {
    eye: simHas ? !S.simHidden : undefined, onEye: toggleSimVisible, eyeTitle: 'Simulation ein-/ausblenden', menu: simMenu }));
  // Nächster Schritt
  const ns = (title, text, label, fn) => t.append(h('div', { class: 'nextstep' }, h('div', { class: 'ns-t' }, 'Nächster Schritt'), h('div', { class: 'ns-d' }, h('b', {}, title), ' – ', text), label ? h('button', { class: 'btn small primary', onclick: fn }, label) : null));
  const enabled = p.ops.filter(live);
  if (!p.model) ns('Modell laden', 'STEP, STL, OBJ, IGES oder DAE (Collada, z. B. aus SketchUp) importieren.', 'Importieren …', importDialog);
  else if (!p.ops.length && rotOn(p)) ns('Schruppen', 'Drehachse und Rundmaterial prüfen, dann adaptiv schruppen.', '+ Adaptiv 4-Achs', () => addOp('rotAdaptive'));
  else if (!p.ops.length) ns('Schruppen', 'Rohteil prüfen, dann eine adaptive Bearbeitung anlegen.', '+ Adaptiv', () => addOp('adaptive'));
  else if (enabled.some(o => opStatus(o) === 'rechnet')) ns('Rechnet …', 'Der Fortschritt steht unten in der Statuszeile; jede Operation erscheint, sobald sie fertig ist.', null);
  else if (enabled.some(o => opStatus(o) !== 'fertig')) ns('Berechnen', 'Einstellungen prüfen und anwenden.', 'Alle berechnen', computeAll);
  else if (!verifyFresh()) ns('Prüfen', 'Simulation und Kollisionsprüfung durchführen.', 'Ergebnis prüfen', () => { selectNode({ kind: 'verify' }); verifyAll(); });
  else ns('Ausgeben', S.verify.gouge || S.verify.events.some(e => e.type === 'eilgang') ? 'Achtung: Prüfung hat Probleme gefunden.' : 'Alles geprüft – NC-Code erzeugen.', 'NC-Code …', () => ncOut());
}
export function selectNode(sel) {
  if (sel.kind === 'tools') { openToolLibrary(); return; }
  endPick();
  if (sel.kind !== 'setup' && viewer.gizmoActive) viewer.setGizmo(null);
  S.sel = sel;
  if (sel.kind !== 'op') viewer.setRotRegion?.(null);
  refreshTree(); renderProps(); applyPathHighlight(); updateOverlay(); drawHold();
}
function applyPathHighlight() {
  const selId = S.sel.kind === 'op' ? S.sel.id : null;
  for (const op of S.project.ops) viewer.setPathDim(op.id, !!selId && op.id !== selId);
}
// 4-Achs: Bearbeitungsbereich der gewählten Operation im Bild (Band entlang X, innen die Tiefengrenze)
function updateRotRegion(op = null) {
  const inf = S.rotInfo;
  // Gewinde auf der Drehachse: Band über dem Gewindebereich
  if (op && rotOn(S.project) && inf && op.type === 'rotThread' && op.thrMethod !== 'radial' && viewer.modelPos) {
    const rg = threadRange({ xPartR: inf.xPartR, pos: viewer.modelPos }, op);
    viewer.setRotRegion(rg.ok ? { x0: rg.xB, x1: rg.xA, r0: threadForm(op).d / 2 + 0.3, rMin: null } : null);
    return;
  }
  if (!op || !rotOn(S.project) || !inf || !REGION_TYPES.includes(op.type)) { viewer.setRotRegion(null); return; }
  const sel = regSelOf(op);
  const holdL = op.type !== 'rotRadial' && op.holdWeb && op.holdSide !== 'right';
  const autoL = holdL ? inf.x0 + 1 : inf.xPartL - (op.type === 'rotRadial' ? 0 : Math.max(0, +op.leftKeep || 0));
  let x0 = autoL, x1 = 0;
  if (sel !== 'auto') {
    const rg = regionRange({ xPartR: inf.xPartR, pos: viewer.modelPos }, op);
    if (!rg.ok) { viewer.setRotRegion(null); return; }
    if (isFinite(rg.xB)) x0 = rg.xB;
    if (isFinite(rg.xA)) x1 = rg.xA;
  }
  const rMin = !op.depthLimit ? null : op.depthBy === 'dia' ? Math.max(0, (+op.minDia || 0) / 2) : Math.max(0, inf.r0 - Math.max(0, +op.maxDepth || 0));
  viewer.setRotRegion({ x0, x1, r0: inf.r0, rMin });
}
// Ebenen im Reiter „Höhen“ einer Operation: höchste Abhebehöhe (abschaltbar) und – vor dem Rechnen – bis wohin gefräst
// wird: Unterkante (wenn eingestellt), Außen-/Innen-Tiefe (wenn begrenzt)
function updateLiftPlane(op = null) {
  const st = stockBox(), mb = modelBox();
  if (!op || S.sel.kind !== 'op' || S.tab !== 'heights' || !st || !mb) { viewer.setLiftPlane(null); viewer.setDepthPlanes(null); return; }
  const sh = opSafe(op, st, mb);
  if (SETTINGS.showLift !== false) viewer.setLiftPlane(st, sh.safeZ, !!op.liftLimit, sh.above ? `${tr('Sicherheitshöhe')} +${fmt(sh.safeZ - sh.zc, 1)} mm ${tr('über der Kontur')}` : `${op.liftLimit ? tr('max.') : tr('Sicherheitshöhe')} +${fmt(sh.safeZ - st.zmax, 1)} mm`);
  else viewer.setLiftPlane(null);
  viewer.setDepthPlanes(st, depthPlanes(op, st, mb));
}
// Sicherheitshöhe der Operation; Kontur mit „Rohteil ignorieren“: ab der Kontur (höchste gewählte Kante bzw.
// Konturoberkante) – wie beim Rechnen (opProfile)
function opSafe(op, st, mb) {
  const sh = safeHeight(st, mb, op);
  if (op.type !== 'profile' || !op.ignoreStock) return sh;
  let zc = -Infinity;
  if (op.contourFrom === 'edges') { for (const c of profileEdgeChains(op)) for (let i = 2; i < c.Q.length; i += 3) zc = Math.max(zc, c.Q[i]); }
  else zc = Math.min(opHeights({ stock: st, modelBox: mb }, op).top, mb.zmax);
  if (!isFinite(zc)) return sh;
  return Object.assign({}, sh, { safeZ: Math.min(sh.safeZ, zc + Math.max(0.5, +op.retract || 5)), above: true, zc });
}
function depthPlanes(op, st, mb) {
  if (['thread', 'engrave', 'laser'].includes(op.type) || rotOn(S.project)) return [];
  if (op.type === 'drill' || op.type === 'bore') return holePlanes(op, st, mb);
  if (op.type === 'profile' && op.contourFrom === 'edges') return edgePlanes(op, st);
  const { top, bottom } = opHeights({ stock: st, modelBox: mb }, op), out = [];
  const below = (z) => fmt(st.zmax - z, 1);
  if (op.topMode && op.topMode !== 'stock' && op.type !== 'face') out.push({ z: top, color: 0x40c8e0, label: tr('Oberkante') + ' −' + below(top) + ' mm', part: 'all' });
  // Unterkante immer zeigen (04.12.2026: auch bei „Modell unten“) – so wie gerechnet: Planen bis zur Abtragtiefe,
  // Kontur „Durchtrennen“ unter das Rohteil
  let zb = bottom, lab = 'Unterkante';
  if (op.type === 'face') { zb = st.zmax - Math.max(0, +op.depth || 0); lab = 'Abtragtiefe'; }
  else if (op.type === 'profile' && op.cutThrough) { zb = st.zmin - Math.max(0, +op.throughDepth || 0); lab = 'Durchtrennen'; }
  out.push({ z: zb, color: 0x40c8e0, label: tr(lab) + ' −' + below(zb) + ' mm', part: 'all' });
  const b = op.boundary || {};
  if (['adaptive', 'rest', 'pocket', 'parallel', 'waterline'].includes(op.type)) for (const [side, name, color] of [['outer', 'Außen bis', 0x50e080], ['inner', 'Innen bis', 0xd070ff]]) {
    if (b[side] === false || !b[side + 'Limit']) continue;
    const z = Math.max(bottom, st.zmax - Math.max(0, +b[side + 'Depth'] || 0));
    const cells = sideCells(st, z, side === 'inner'), none = cells && !cells.m.some(v => v);
    out.push({ z, color, label: tr(name) + ' −' + below(z) + ' mm' + (none ? ' · ' + tr(side === 'inner' ? 'keine Tasche auf dieser Höhe' : 'außen nichts auf dieser Höhe') : ''), cells, inner: side === 'inner' });
  }
  return out;
}
// Bohren/Helix: Bohrgrund je gewählter Bohrung als Scheibe (Ø der Bohrung), gleiche Tiefe wie beim Rechnen (opDrill,
// opBore): Wert ab Bohrungsoberkante, sonst Bohrungsgrund (Durchgang: + „Durchbohren um“), Spitze zugeben, Anbohren
function holePlanes(op, st, mb) {
  const holes = selectedHoles(op); if (!holes.length) return [];
  const tool = getTool(op.toolId), ctx = { modelBox: mb, meshPos: S.project.model?.pos };
  const spot = op.type === 'drill' && op.cycle === 'spot' && tool;
  const tipLen = op.type === 'drill' && tool && (tool.type === 'drill' || tool.type === 'spot') ? tool.diameter / 2 / Math.tan(Math.max(1, tool.angle || 118) / 2 * Math.PI / 180) : 0;
  const groups = new Map();
  for (const hh of holes) {
    let z;
    if (spot) z = hh.zmax - spotSize(op, tool, 2 * hh.r).depth;
    else {
      const through = holeThrough(ctx, hh);
      z = op.depthMode === 'value' ? hh.zmax - Math.max(0, +op.depth || 0) : hh.zmin - (through ? Math.max(0, +op.breakthrough || 0) : 0);
      if (op.tipComp && tipLen) z -= tipLen;
    }
    const k = Math.round(z * 100); if (!groups.has(k)) groups.set(k, { z, list: [] }); groups.get(k).list.push(hh);
  }
  const hh0 = Math.max(0.1, Math.max(st.xmax - st.xmin, st.ymax - st.ymin) / 400), nx = Math.ceil((st.xmax - st.xmin) / hh0), ny = Math.ceil((st.ymax - st.ymin) / hh0);
  return [...groups.values()].map(({ z, list }) => {
    const m = new Uint8Array(nx * ny);
    for (const hh of list) {
      const r = Math.max(hh.r, hh0), i0 = Math.max(0, Math.floor((hh.cx - r - st.xmin) / hh0)), i1 = Math.min(nx - 1, Math.ceil((hh.cx + r - st.xmin) / hh0));
      const j0 = Math.max(0, Math.floor((hh.cy - r - st.ymin) / hh0)), j1 = Math.min(ny - 1, Math.ceil((hh.cy + r - st.ymin) / hh0));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (Math.hypot(st.xmin + (i + 0.5) * hh0 - hh.cx, st.ymin + (j + 0.5) * hh0 - hh.cy) <= r) m[j * nx + i] = 1;
    }
    return { z, color: 0xffb020, label: tr('Bohrgrund') + ' −' + fmt(st.zmax - z, 1) + ' mm' + (list.length > 1 ? ` (${list.length}×)` : ''), cells: { x0: st.xmin, y0: st.ymin, h: hh0, nx, ny, m }, inner: true };
  });
}
// Kontur ab Kante: je Endtiefe eine Ebene als Streifen entlang der gewählten Kanten (so breit wie der Fräser)
function edgePlanes(op, st) {
  const groups = new Map(), def = Math.max(0.01, +op.edgeDepth || 1);
  for (const c of profileEdgeChains(op)) {
    const d = c.depth > 0 ? c.depth : def; let zb = Infinity;
    for (let i = 2; i < c.Q.length; i += 3) zb = Math.min(zb, c.Q[i]);
    const k = Math.round((zb - d) * 1000); if (!groups.has(k)) groups.set(k, { z: zb - d, d, list: [] }); groups.get(k).list.push(c);
  }
  const hh = Math.max(0.1, Math.max(st.xmax - st.xmin, st.ymax - st.ymin) / 400), nx = Math.ceil((st.xmax - st.xmin) / hh), ny = Math.ceil((st.ymax - st.ymin) / hh);
  const w = Math.max(1, +getTool(op.toolId)?.diameter || 2);
  return [...groups.values()].map(({ z, d, list }) => {
    const m = new Uint8Array(nx * ny);
    for (const c of list) {
      let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
      for (let i = 0; i < c.Q.length; i += 3) { bx0 = Math.min(bx0, c.Q[i]); bx1 = Math.max(bx1, c.Q[i]); by0 = Math.min(by0, c.Q[i + 1]); by1 = Math.max(by1, c.Q[i + 1]); }
      const i0 = Math.max(0, Math.floor((bx0 - w - st.xmin) / hh)), i1 = Math.min(nx - 1, Math.ceil((bx1 + w - st.xmin) / hh));
      const j0 = Math.max(0, Math.floor((by0 - w - st.ymin) / hh)), j1 = Math.min(ny - 1, Math.ceil((by1 + w - st.ymin) / hh));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (!m[j * nx + i] && edgeDistXY(st.xmin + (i + 0.5) * hh, st.ymin + (j + 0.5) * hh, c.Q, c.closed) <= w) m[j * nx + i] = 1;
    }
    return { z, color: 0xffb020, label: tr('Kante') + ' −' + fmt(d, 2) + ' mm', cells: { x0: st.xmin, y0: st.ymin, h: hh, nx, ny, m }, inner: true };
  });
}
// Wo auf Höhe z außen bzw. innen ist – wie beim Rechnen (filterSides): frei = Modell unter z; außen = vom Rohteilrand
// aus erreichbar, innen = Taschen und Bohrungen, die auf dieser Höhe ringsum geschlossen sind. Höhenraster je Modell
// und Rohteil einmal (höchstens etwa 400 Zellen je Seite).
let sideHc = { key: null };
function sideCells(st, z, inner) {
  const pos = S.project.model?.pos; if (!pos) return null;
  const key = [st.xmin, st.ymin, st.xmax, st.ymax].join(',');
  if (sideHc.pos !== pos || sideHc.key !== key) {
    const grid = Grid.around(st.xmin, st.ymin, st.xmax, st.ymax, Math.max(0.1, Math.max(st.xmax - st.xmin, st.ymax - st.ymin) / 400));
    sideHc = { pos, key, grid, Hc: rasterizeMesh(pos, grid).cons };
  }
  const { grid, Hc } = sideHc, m = new Uint8Array(grid.n);
  for (let k = 0; k < grid.n; k++) m[k] = Hc[k] > z + 1e-4 ? 0 : 1;
  filterSides(m, Hc, grid, z, inner, !inner);
  return { x0: grid.x0, y0: grid.y0, h: grid.h, nx: grid.nx, ny: grid.ny, m };
}
function updateOverlay() {
  const st = stockBox();
  if (S.sel.kind === 'op' && st) {
    const op = S.project.ops.find(o => o.id === S.sel.id);
    viewer.setOverlay(op?.boundary?.shapes || [], st.zmax, { fmt: (v) => fmt(v, 1), onMoved: op ? () => { bumpOp(op); renderProps(); } : null });
    viewer.setSelectedFaces(op && (op.type === 'drill' || op.type === 'thread' || op.type === 'bore') ? selectedHoles(op).flatMap(hh => hh.groups) : (op?.boundary?.faces || []), op && !['drill', 'thread'].includes(op.type) ? op.boundary.facesEx : null);
  } else { viewer.setOverlay([], 0); viewer.setSelectedFaces([]); }
  updateLiftPlane(S.sel.kind === 'op' ? S.project.ops.find(o => o.id === S.sel.id) : null);
}

// ---------------------------------------------------------------------------
// Eigenschaften
function field(def, obj, onChange) {
  const val = getKey(obj, def.key);
  const lab = h('label', {}, def.label);
  let input;
  if (def.type === 'bool') {
    input = h('input', { type: 'checkbox' }); input.checked = !!val;
    input.onchange = () => onChange(def.key, input.checked);
  } else if (def.type === 'sel') {
    input = h('select', {}, ...(typeof def.options === 'function' ? def.options(obj) : def.options).map(([v, t]) => h('option', { value: v }, t)));
    input.value = val ?? ''; input.onchange = () => onChange(def.key, input.value);
  } else if (def.type === 'tool') {
    const opt = (t) => h('option', { value: t.id }, `T${t.number}  ${t.name}`);
    const lib = [...S.library].sort((a, b) => a.number - b.number);
    const mine = lib.filter(t => t.user), std = lib.filter(t => !t.user);
    input = h('select', {}, def.same ? h('option', { value: '' }, def.same) : null, mine.length ? h('optgroup', { label: 'Meine Fräser' }, ...mine.map(opt)) : null, h('optgroup', { label: 'Standardsatz' }, ...std.map(opt)));
    input.value = val || ''; input.onchange = () => onChange(def.key, input.value);
  } else if (def.type === 'text') {
    input = h('input', { class: 'text', value: val ?? '' }); input.onchange = () => onChange(def.key, input.value);
  } else {
    const inp = h('input', { type: 'text', inputmode: 'decimal', value: val === undefined || val === null ? '' : decStr(+(+val).toFixed(4)), placeholder: def.ph ? tr(def.ph) : null });
    const commit = () => {
      if (def.ph && !inp.value.trim()) { onChange(def.key, null); return; }   // leer = automatisch
      const v = parseNum(inp.value);
      if (!isFinite(v)) { inp.value = decStr(val); return; }
      let x = v; if (def.min !== undefined) x = Math.max(def.min, x); if (def.max !== undefined) x = Math.min(def.max, x);
      inp.value = decStr(x); inp._fwVal = inp.value;   // übernommen (Strg+Z gilt dann dem Programm)
      onChange(def.key, x);
    };
    inp.onchange = commit;
    // Vorschau beim Tippen (z. B. Tiefen-Ebenen im Bild), ohne zu übernehmen
    if (onChange.preview) inp.oninput = () => { const v = parseNum(inp.value); if (isFinite(v)) onChange.preview(def.key, v); };
    inp.onkeydown = (e) => {
      if (e.key === 'Enter') { inp.blur(); }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const v = parseNum(inp.value) || 0, st = def.step || 1;
        inp.value = decStr(+(v + (e.key === 'ArrowUp' ? st : -st)).toFixed(4));
        commit();
      }
    };
    input = h('div', { class: 'inp' }, inp, def.unit ? h('span', { class: 'unit' }, def.unit) : null);
  }
  // Auswahl mit langen Einträgen: Feld über die volle Breite (sonst wird der Text bzw. die aufgeklappte Liste abgeschnitten)
  const hasImg = !!(def.img && hasDiagram(def.img));
  const longSel = (def.type === 'sel' && (typeof def.options === 'function' ? def.options(obj) : def.options).some(([, t]) => String(t).length > (hasImg ? 11 : 16))) || def.type === 'tool';
  const row = h('div', { class: 'fld' + (def.wide || longSel ? ' wide' : '') + (longSel ? ' widesel' : '') + (def.img && hasDiagram(def.img) ? ' hasimg' : '') }, lab, input);
  if (def.img && hasDiagram(def.img)) {
    // kleines Erklärbild direkt am Feld, große Zeichnung beim Darüberfahren
    // Vorschaubild ohne Schrift (zu klein zum Lesen; Beschriftung bleibt reiner Text)
    const thumb = h('span', { class: 'dthumb', html: diagram(def.img).replace(/<text[^>]*>[^<]*<\/text>/g, '') });
    lab.prepend(thumb);
  }
  row.dataset.key = def.key;   // Geführte Einstellung (guide.js) findet die Zeile darüber
  return helpOn(row, def.label, def.tip, def.img);
}
// ---------------------------------------------------------------------------
// Hilfefenster: Jede Einstellung erklärt sich beim Darüberfahren mit der Maus (ohne Klick) – Name, Erklärung und,
// wo es hilft, eine Zeichnung. Gleich in allen Fenstern (Seitenleiste, Werkzeuge, Rohling, Einstellungen …).
let diagEl = null;
export function helpOn(el, title, text, img = null) {
  if (!text && !(img && hasDiagram(img))) return el;
  el.classList.add('hashelp');
  el.dataset.helpTitle = typeof title === 'string' ? title : (el.querySelector('label')?.textContent || '');
  const show = () => showHelp({ title: el.dataset.helpTitle, text, img: img && hasDiagram(img) ? img : null }, el);
  el.addEventListener('mouseenter', show); el.addEventListener('focusin', show);
  el.addEventListener('mouseleave', () => { if (!el.contains(document.activeElement)) hideDiagram(); });
  el.addEventListener('focusout', () => setTimeout(() => { if (!el.matches(':hover')) hideDiagram(); }, 0));
  return el;
}
let helpAnchor = null;
// Hilfefenster schließen, wenn sein Element verschwindet (Neuaufbau, Fenster zu) – mouseleave käme dann nicht
document.addEventListener('mousemove', () => { if (helpAnchor && diagEl?.style.display === 'block' && (!helpAnchor.isConnected || !helpAnchor.matches(':hover'))) hideDiagram(); }, { passive: true });
function showHelp(hp, row) {
  helpAnchor = row;
  if (!diagEl) { diagEl = h('div', { id: 'diagpop' }); document.body.append(diagEl); }
  diagEl.innerHTML = '';
  if (hp.img) diagEl.append(h('div', { class: 'dp-img', html: diagram(hp.img) }));
  diagEl.append(h('div', { class: 'dp-t' }, tr(hp.title)));
  if (hp.text) diagEl.append(h('div', { class: 'dp-d' }, tr(hp.text)));
  diagEl.classList.toggle('noimg', !hp.img);
  const r = row.getBoundingClientRect(), pr = $('#right')?.getBoundingClientRect();
  diagEl.style.display = 'block';
  const w = diagEl.offsetWidth, hgt = diagEl.offsetHeight;
  // Seitenleiste rechts: links daneben; sonst (Fenster, Dialoge) rechts neben der Zeile, wenn Platz ist, sonst links
  let left;
  const mb = row.closest('#modalbox')?.getBoundingClientRect();
  if (pr && row.closest('#right')) left = pr.left - w - 12;
  else if (mb && mb.left - w - 12 >= 8) left = mb.left - w - 12;              // Fenster: links daneben …
  else if (mb && mb.right + 12 + w <= window.innerWidth - 8) left = mb.right + 12;   // … oder rechts daneben
  else if (mb && r.left - w - 12 >= 8) left = r.left - w - 12;               // breites Fenster: links neben der Zeile (Zeichnungen stehen rechts)
  else left = r.right + 12 + w <= window.innerWidth - 8 ? r.right + 12 : Math.max(8, r.left - w - 12);
  diagEl.style.left = left + 'px';
  diagEl.style.top = Math.max(8, Math.min(window.innerHeight - hgt - 8, r.top + r.height / 2 - hgt / 2)) + 'px';
}
export function hideDiagram() { if (diagEl) diagEl.style.display = 'none'; helpAnchor = null; }
// Beim Neuaufbau (nach jeder Änderung) bleibt die Liste an derselben Stelle stehen, solange dieselbe Operation und
// derselbe Reiter offen sind – sonst müsste man nach jeder Einstellung wieder hinunterscrollen
const PROPS_SCROLL = { key: '' };
export function renderProps() {
  hideDiagram();
  const el = $('#props');
  const key = `${S.sel.kind}:${S.sel.id || ''}:${S.sel.kind === 'op' ? S.tab : ''}:${S.nestOn ? 1 : 0}`;
  const keep = PROPS_SCROLL.key === key ? el.querySelector('.pbody')?.scrollTop || 0 : 0;
  el.innerHTML = '';
  renderPropsInner(el);
  showCopies();
  PROPS_SCROLL.key = `${S.sel.kind}:${S.sel.id || ''}:${S.sel.kind === 'op' ? S.tab : ''}:${S.nestOn ? 1 : 0}`;
  const b = el.querySelector('.pbody');
  if (b && keep && PROPS_SCROLL.key === key) b.scrollTop = keep;
  applyTabNav();
}
// Tab in den Einstellungen (rechte Leiste): zur nächsten Zeile springen, Umschalt+Tab zur vorherigen (seit 14.11.2026).
// Der Wert wird dabei übernommen. Viele Felder bauen die Leiste beim Ändern neu auf – der Fokus ginge dann verloren und
// Tab spränge irgendwohin. Darum merkt sich Frezari das Zielfeld (Gruppe + Bezeichnung) und setzt den Fokus nach dem
// Neuaufbau wieder dorthin (auch wenn der Neuaufbau erst kurz danach kommt, z. B. nach dem Rechnen der Einrichtung).
let TABNAV = null;
const propCtrls = () => [...document.querySelectorAll('#props .fld')].map(f => ({ f, c: f.querySelector('input, select, textarea') })).filter(x => x.c && !x.c.disabled && x.c.offsetParent !== null);
const fldKey = (f) => (f.closest('.grp')?.querySelector('.gt')?.textContent || '') + '|' + (f.querySelector('label')?.textContent || '');
function applyTabNav() {
  if (!TABNAV) return;
  if (Date.now() - TABNAV.t > 3000) { TABNAV = null; return; }
  const act = document.activeElement, lost = !act || act === document.body || !act.isConnected;
  // Ziel hatte den Fokus schon: nur wieder setzen, wenn ein Neuaufbau ihn weggenommen hat; ist man woanders, ist Schluss
  if (TABNAV.done && !lost) { if (act !== TABNAV.el) TABNAV = null; return; }
  const L = propCtrls();
  let x = L.find(q => fldKey(q.f) === TABNAV.next);
  if (!x) { const i = L.findIndex(q => fldKey(q.f) === TABNAV.cur); if (i >= 0) x = L[i + (TABNAV.back ? -1 : 1)]; }
  if (!x) return;
  x.c.focus();
  if (x.c.tagName === 'INPUT' && x.c.type === 'text') x.c.select();
  x.f.scrollIntoView({ block: 'nearest' });
  TABNAV.el = x.c; TABNAV.done = true;
}
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey) return;
  const a = document.activeElement;
  if (!a || !a.closest || !a.closest('#props .fld')) return;
  const L = propCtrls(), i = L.findIndex(x => x.c === a), j = i + (e.shiftKey ? -1 : 1);
  if (i < 0 || j < 0 || j >= L.length) return;   // erstes/letztes Feld: Tab wie gewohnt weiter
  e.preventDefault();
  TABNAV = { cur: fldKey(L[i].f), next: fldKey(L[j].f), back: e.shiftKey, t: Date.now(), el: null, done: false };
  a.blur();   // übernimmt den Wert (baut die Leiste ggf. sofort neu auf)
  applyTabNav();
  setTimeout(applyTabNav, 0);
}, true);
function renderPropsInner(el) {
  if (S.sel.kind === 'setup') { renderSetup(el); return decorateSetup(el); }
  if (S.sel.kind === 'op') { const op = S.project.ops.find(o => o.id === S.sel.id); if (op) return renderOp(el, op); }
  if (S.sel.kind === 'mod') { const md = modOf(S.sel.id); if (md && modsActive()) return renderMod(el, md); }
  if (S.sel.kind === 'verify') return sim.renderPanel(el);
  S.sel = { kind: 'setup' }; renderSetup(el);
}

// Einrichtung: jeder Abschnitt bekommt eine schlichte Kopfzeile (Nummer + Titel). Erklärung und Zeichnung erscheinen beim
// Darüberfahren – wie bei den Einstellungen.
const SETUP_SECTIONS = {
  'Modell': ['Teil laden und so drehen, dass die zu fräsende Seite nach oben zeigt.', 'setupModel'],
  'Maschine': ['3-Achs: von oben fräsen. 4-Achs: das Teil dreht sich auf der Drehachse.', 'setupMachine'],
  'Lage auf der Drehachse': ['Welche Achse des Teils die Drehachse ist, welche Seite bei A0 oben liegt, mittig oder außermittig.', 'rotAxis'],
  'Drehachse und Rohteil': ['Rundmaterial, Futter und Spannmutter.', 'rotStock'],
  'Rohteil': ['Das Material, aus dem gefräst wird: Teil plus Aufmaß oder feste Maße.', 'setupStock'],
  'Lage: Modell im Rohteil': ['Wo das Teil im Rohteil sitzt: verschieben, drehen, Abstände zu den Kanten.', 'setupPlace'],
  'Werkstück-Nullpunkt (G54)': ['Diesen Punkt tastest du an der Maschine an – alle Maße im G-Code zählen ab hier.', 'setupOrigin'],
  'Seiten (Aufspannungen)': ['Teil umdrehen und die Rückseite fräsen (Seite 2).', 'setupSides'],
  'Seite 2 – Teil gewendet': ['Das Teil liegt umgedreht. Rohteil und Lage kommen von Seite 1.', 'setupSides'],
  'Negativ-Aufnahme': ['Opferblock mit Tasche, in der das gewendete Teil sicher hält.', 'nestDepth'],
  'Tasche für das gewendete Teil': ['Form der Tasche: Tiefe, Wenden, Spiel und Freistiche.', 'nestDepth'],
  'Opferblock': ['Das Stück, in das die Tasche gefräst wird.', 'nestBlock'],
  'Werkstoff & Rechnung': ['Bestimmt die vorgeschlagenen Schnittwerte und wie fein gerechnet wird.', 'setupMaterial'],
};
// Abschnitte zum Aufklappen (Nutzerwunsch 05.11.2026): zu, bis man die Kopfzeile anklickt – so scrollt man schneller
// durch. Offene Abschnitte merkt sich das Programm (auch nach Neustart). Ohne Modell ist alles offen (Import-Knöpfe).
const SEC_OPEN = (() => { try { return new Set(JSON.parse(localStorage.getItem('fw.setupOpen') || '[]')); } catch { return new Set(); } })();
function secSave() { try { localStorage.setItem('fw.setupOpen', JSON.stringify([...SEC_OPEN])); } catch { /* egal */ } }
export function openSection(title) {
  SEC_OPEN.add(title); secSave();
  const g = [...document.querySelectorAll('#props .grp.sec')].find(x => x.dataset.sec === title);
  g?.classList.remove('shut'); return g;
}
function decorateSetup(el) {
  const body = el.querySelector('.pbody'); if (!body) return;
  const all = !S.project.model;
  let n = 0;
  for (const g of body.querySelectorAll(':scope > .grp')) {
    const gt = g.querySelector(':scope > .gt'); if (!gt) continue;
    const key = gt.textContent.trim(), d = SETUP_SECTIONS[key];
    g.classList.add('sec'); g.dataset.sec = key;
    const head = h('div', { class: 'sec-head' }, d ? h('span', { class: 'sec-n' }, String(++n)) : h('span', { class: 'sec-n sec-x' }), gt);
    g.prepend(head);
    if (d) helpOn(head, key, d[0], d[1]);
    if (all) continue;
    head.classList.add('fold'); head.append(h('span', { class: 'sec-chev' }));
    g.classList.toggle('shut', !SEC_OPEN.has(key));
    head.addEventListener('click', () => {
      const shut = g.classList.toggle('shut');
      if (shut) SEC_OPEN.delete(key); else SEC_OPEN.add(key);
      secSave();
    });
  }
}
function renderNestSetup(el) {
  const p = S.project, c = p.nest.cfg, st = stockBox(), N = p.model.nest;
  el.append(h('div', { class: 'ph' }, h('h2', {}, 'Negativ-Aufnahme')));
  const body = h('div', { class: 'pbody' });
  el.append(body);
  const ch = (k, v) => { c[k] = v; nestChanged(); renderProps(); };
  const g = h('div', { class: 'grp', id: 'nest-grp' }, h('div', { class: 'gt' }, 'Tasche für das gewendete Teil'));
  g.append(h('div', { class: 'note' }, 'Die Tasche hat die Form der oberen „Tiefe“ deines 3D-Modells – umgedreht, so wie du das Teil hineinsteckst. Bearbeitungen wie gewohnt oben anlegen (z. B. Adaptiv).'));
  // Form der Tasche: Original oder eine Modifikation (z. B. mit aufgefüllten Öffnungen oder Steg) – nur wenn es welche gibt
  if (mods().length) g.append(field({ key: 'body', label: 'Form aus', type: 'sel', options: [['', 'Original (ohne Modifikation)'], ...mods().map(m => [m.id, m.name])], img: 'nestDepth', tip: 'Aus welchem Körper die Tasche entsteht. „Original“: das echte Teil. M1, M2 …: das Teil mit den verlängerten Flächen und Füllungen dieser Modifikation – z. B. wenn nach Seite 1 noch ein Steg am Teil steht oder Öffnungen in der Aufnahme glatt bleiben sollen.' }, { body: nestBodyId(p) || '' }, (k, v) => ch('body', v || null)));
  g.append(field({ key: 'depth', label: 'Tiefe der Aufnahme', type: 'num', unit: 'mm', step: 0.5, min: 0.5, img: 'nestDepth', tip: 'So tief steckt das Teil in der Aufnahme: die oberen so viele mm des 3D-Modells (die Seite, die zuerst gefräst wurde). Tiefer = hält besser, aber weniger frei für die andere Seite.' }, c, ch));
  g.append(field({ key: 'flip', label: 'Teil wenden', type: 'sel', options: FLIPS, img: 'nestFlip', tip: 'Wie du das Teil umdrehst, bevor es in die Aufnahme kommt: um X (vorne wird hinten) oder um Y (links wird rechts). Die fertige Seite zeigt nach unten.' }, c, ch));
  g.append(field({ key: 'gap', label: 'Spiel seitlich', type: 'num', unit: 'mm', step: 0.01, min: 0, img: 'nestGap', tip: 'So viel größer wird die Tasche ringsum, damit das Teil hineingeht. Etwa 0,03–0,1 mm: wenig = sitzt fest, mehr = geht leicht hinein.' }, c, ch));
  g.append(field({ key: 'gapZ', label: 'Spiel unten', type: 'num', unit: 'mm', step: 0.01, min: 0, img: 'nestGap', tip: 'So viel tiefer wird die Tasche. 0 = das Teil liegt am Boden der Tasche auf (am stabilsten).' }, c, ch));
  g.append(field({ key: 'fillHoles', label: 'Bohrungen ignorieren', type: 'bool', img: 'nestHoles', tip: 'Bohrungen im Teil würden in der Aufnahme zu Zapfen, die kaum halten, aber viel Fräsarbeit machen. An: Bohrungen und schmale Schlitze bis zum eingestellten Durchmesser werden aufgefüllt – der Taschenboden bleibt dort glatt.' }, c, ch));
  if (c.fillHoles !== false) g.append(field({ key: 'fillDia', label: 'bis Ø', type: 'num', unit: 'mm', step: 1, min: 0.5, img: 'nestHoles', tip: 'Bohrungen bis zu diesem Durchmesser werden ignoriert (aufgefüllt). Größere bleiben als Zapfen in der Aufnahme stehen und helfen beim Ausrichten.' }, c, ch));
  g.append(field({ key: 'reliefs', label: 'Freistiche in den Ecken', type: 'bool', img: 'nestRelief', tip: 'Ein runder Fräser kann keine scharfen Innenecken fräsen. An diesen Stellen fräst Frezari kleine runde Aussparungen (Hundeknochen), damit das Teil mit scharfen Kanten ganz hineinpasst. Sie passen sich automatisch an den kleinsten Fräser der Aufnahme an.' }, c, ch));
  if (c.reliefs !== false) {
    // Größe der Freistiche: automatisch (kleinster Fräser der Aufnahme) oder ein Fräser-Ø aus der Bibliothek
    const auto = nestCornerR(p.ops), dias = [...new Set(S.library.filter(t => NEST_CUT.includes(t.type)).map(t => +t.diameter))].filter(d => d > 0).sort((a, b) => a - b);
    if (!nestAutoR(c) && !dias.some(d => Math.abs(d - +c.reliefDia) < 1e-9)) dias.push(+c.reliefDia), dias.sort((a, b) => a - b);
    const opts = [['auto', tr('Automatisch (Ø{0} mm, kleinster Fräser)').replace('{0}', fmt(2 * auto, 3))], ...dias.map(d => [String(d), `Ø ${fmt(d, 3)} mm`])];
    g.append(field({ key: 'reliefDia', label: 'Freistiche für Fräser', type: 'sel', options: opts, img: 'nestRelief', tip: 'So groß werden die Rundungen in den Ecken: passend zu diesem Fräser-Durchmesser. Für einen dünneren Fräser reicht eine kleinere Rundung. „Automatisch“ nimmt den kleinsten Fräser der Operationen in der Aufnahme.' }, { reliefDia: nestAutoR(c) ? 'auto' : String(+c.reliefDia) }, (k, v) => ch(k, v === 'auto' ? 'auto' : +v)));
    if (N?.info) g.append(h('div', { class: 'note' }, tr(nestAutoR(c) ? 'Freistiche für Fräser Ø{0} mm (kleinster Fräser der Aufnahme) – {1} Stellen.' : 'Freistiche für Fräser Ø{0} mm – {1} Stellen.').replace('{0}', fmt(2 * N.info.cornerR, 3)).replace('{1}', N.info.reliefs)));
    // eingestellt kleiner als der kleinste Fräser der Operationen: der kommt nicht ganz in die Ecken
    if (!nestAutoR(c) && p.ops.length && auto > +c.reliefDia / 2 + 1e-9) g.append(h('div', { class: 'note warn' }, tr('Dein kleinster Fräser in der Aufnahme ist Ø{0} mm – größer als die Freistiche. Er kommt nicht ganz in die Ecken; dafür einen Fräser Ø{1} mm oder kleiner nehmen.').replace('{0}', fmt(2 * auto, 3)).replace('{1}', fmt(+c.reliefDia, 3))));
  }
  // Innenecken am Teil: Seite 1 wurde mit einem runden Fräser gefräst – das Teil hat dort Rundungen, keine scharfen Ecken
  g.append(field({ key: 'partRound', label: 'Innenecken am Teil gerundet', type: 'bool', img: 'nestPartRound', tip: 'Seite 1 wurde mit einem runden Fräser gefräst. Deshalb hat das Teil in seinen Innenecken (z. B. wo ein Steg vom Arm abgeht) eine Rundung mit dem Radius dieses Fräsers – und in Spalten, die schmaler als der Fräser sind, steht Material. An: Die Tasche lässt dort genau so viel Platz, damit das Teil ganz hineingeht. Aus: Die Tasche hat die scharfen Ecken des 3D-Modells.' }, c, ch));
  if (c.partRound) {
    const autoP = nestPartAutoR(p), libR = [...new Set(S.library.filter(t => NEST_CUT.includes(t.type)).map(t => +t.diameter))].filter(d => d > 0).sort((a, b) => a - b);
    const mode = nestPartAuto(c) && !c.partRoundCustom ? 'auto' : (!c.partRoundCustom && libR.some(d => Math.abs(d / 2 - +c.partRoundR) < 1e-9) ? String(+c.partRoundR) : 'eigen');
    const opts = [['auto', autoP > 0 ? tr('Automatisch (R {0} mm, Fräser von Seite 1)').replace('{0}', fmt(autoP, 3)) : tr('Automatisch (kein Fräser auf Seite 1)')],
      ...libR.map(d => [String(d / 2), tr('wie Fräser Ø{0} mm (R {1} mm)').replace('{0}', fmt(d, 3)).replace('{1}', fmt(d / 2, 3))]), ['eigen', tr('eigener Radius')]];
    g.append(field({ key: 'partRoundR', label: 'Radius der Innenecken', type: 'sel', options: opts, img: 'nestPartRound', tip: 'So groß sind die Rundungen in den Innenecken des Teils. „Automatisch“ nimmt den Fräser, mit dem die Wände auf Seite 1 gefräst wurden (beim Schlichten der Schlichtfräser; bei mehreren der kleinste). Oder einen Fräser aus der Bibliothek bzw. einen eigenen Radius wählen.' }, { partRoundR: mode },
      (k, v) => { if (v === 'eigen') { c.partRoundCustom = true; if (nestPartAuto(c)) c.partRoundR = autoP > 0 ? autoP : 1.5; } else { c.partRoundCustom = false; c.partRoundR = v === 'auto' ? 'auto' : +v; } nestChanged(); renderProps(); }));
    if (mode === 'eigen') g.append(field({ key: 'partRoundR', label: 'Radius', type: 'num', unit: 'mm', step: 0.05, min: 0, img: 'nestPartRound', tip: 'Radius der Rundung in den Innenecken des Teils (halber Fräser-Durchmesser).' }, { partRoundR: nestPartAuto(c) ? autoP : +c.partRoundR }, (k, v) => ch('partRoundR', Math.max(0, +v || 0))));
    if (nestPartAuto(c) && !c.partRoundCustom && !(autoP > 0)) g.append(h('div', { class: 'note warn' }, 'Auf Seite 1 ist keine Fräsbearbeitung mit Wänden angelegt – Radius bitte selbst wählen.'));
    else if (N?.info?.partR > 0) g.append(h('div', { class: 'note' }, tr('Platz für gerundete Innenecken am Teil: R {0} mm.').replace('{0}', fmt(N.info.partR, 3))));
  }
  // mehrere Taschen in einem Opferblock (mehrere Teile auf einmal); Anzahl beim Einschalten wie die Teile auf Seite 1
  g.append(field({ key: 'multi', label: 'Mehrere Taschen', type: 'bool', img: 'nestMulti', tip: 'An: mehrere gleiche Taschen nebeneinander (X) und hintereinander (Y) in einem Opferblock – für mehrere Teile auf einmal. In Teil 2 wählst du dann, welche Teile bearbeitet werden.' }, c, (k, v) => {
    if (v && !c.multiSet) { const pc = p.copies?.on ? copyN(p.copies) : [2, 1]; if (pc[0] * pc[1] < 2) pc[0] = 2; c.multiX = pc[0]; c.multiY = pc[1]; c.multiSet = true; }
    ch('multi', v);
  }));
  if (c.multi) {
    g.append(field({ key: 'multiX', label: 'Taschen in X', type: 'num', step: 1, min: 1, img: 'nestMulti', tip: 'So viele Taschen nebeneinander (nach rechts, +X).' }, c, (k, v) => ch(k, Math.max(1, Math.min(20, Math.round(v))))));
    g.append(field({ key: 'multiY', label: 'Taschen in Y', type: 'num', step: 1, min: 1, img: 'nestMulti', tip: 'So viele Taschen hintereinander (nach hinten, +Y).' }, c, (k, v) => ch(k, Math.max(1, Math.min(20, Math.round(v))))));
    g.append(field({ key: 'multiGap', label: 'Abstand zwischen den Taschen', type: 'num', unit: 'mm', step: 0.5, min: 1, img: 'nestMulti', tip: 'So viel Material bleibt zwischen zwei Taschen stehen (von Taschenrand zu Taschenrand). Mindestens etwa 3 mm, damit die Wand hält.' }, c, (k, v) => ch(k, Math.max(1, v))));
    if (N?.info?.tile) g.append(h('div', { class: 'note' }, tr('{0} Taschen ({1} × {2}), Raster {3} × {4} mm.').replace('{0}', N.info.tile.nx * N.info.tile.ny).replace('{1}', N.info.tile.nx).replace('{2}', N.info.tile.ny).replace('{3}', fmt(N.info.tile.px)).replace('{4}', fmt(N.info.tile.py))));
  }
  g.append(h('div', { class: 'btnrow' }, h('button', { class: 'btn small', id: 'nest-export', title: tr('Die Aufnahme (Opferblock mit Tasche) als 3D-Datei speichern – OBJ oder STL –, z. B. um sie in einem anderen Programm zu ändern. Mit dem Projekt wird sie ohnehin gespeichert.'), onclick: () => exportNest() }, 'Aufnahme exportieren (OBJ/STL) …')));
  body.append(g);
  const gb = h('div', { class: 'grp', id: 'nest-block' }, h('div', { class: 'gt' }, 'Opferblock'));
  gb.append(field({ key: 'shape', label: 'Form', type: 'sel', options: [['box', 'Quader'], ['cyl', 'Rundmaterial']], img: 'nestBlock', tip: 'Form des Opferstücks, in das die Tasche gefräst wird.' }, c, ch));
  gb.append(field({ key: 'size', label: 'Größe', type: 'sel', options: [['auto', 'Rand um die Tasche'], ['fixed', 'feste Maße']], img: 'nestBlock', tip: '„Rand um die Tasche“: Frezari rechnet die Größe aus der Tasche plus Rand. „feste Maße“: dein vorhandenes Stück eintragen.' }, c, ch));
  if (c.size !== 'fixed') {
    gb.append(field({ key: 'margin', label: 'Rand', type: 'num', unit: 'mm', step: 1, min: 1, img: 'nestBlock', tip: 'So viel Material bleibt ringsum neben der Tasche stehen.' }, c, ch));
    gb.append(field({ key: 'floor', label: 'Boden unter der Tasche', type: 'num', unit: 'mm', step: 0.5, min: 0.5, img: 'nestDepth', tip: 'So dick bleibt der Block unter der tiefsten Stelle der Tasche.' }, c, ch));
  } else {
    if (c.shape === 'cyl') gb.append(field({ key: 'diameter', label: 'Durchmesser', type: 'num', unit: 'mm', step: 1, min: 1, img: 'nestBlock', tip: 'Durchmesser deines Rundmaterials.' }, c, ch));
    else { gb.append(field({ key: 'sizeX', label: 'Breite X', type: 'num', unit: 'mm', step: 1, min: 1, img: 'nestBlock', tip: 'Breite deines Opferstücks.' }, c, ch)); gb.append(field({ key: 'sizeY', label: 'Länge Y', type: 'num', unit: 'mm', step: 1, min: 1, img: 'nestBlock', tip: 'Länge deines Opferstücks.' }, c, ch)); }
    gb.append(field({ key: 'sizeZ', label: 'Dicke', type: 'num', unit: 'mm', step: 0.5, min: 1, img: 'nestDepth', tip: 'Dicke deines Opferstücks.' }, c, ch));
  }
  if (N?.block) gb.append(h('div', { class: 'kv' },
    h('span', {}, 'Opferblock'), h('span', {}, N.block.shape === 'cyl' ? `Ø${fmt(N.block.diameter, 1)} × ${fmt(N.block.sizeZ, 1)} mm` : `${fmt(N.block.sizeX, 1)} × ${fmt(N.block.sizeY, 1)} × ${fmt(N.block.sizeZ, 1)} mm`),
    h('span', {}, 'Tasche'), h('span', {}, `${fmt(N.info.pocket[0], 1)} × ${fmt(N.info.pocket[1], 1)} mm, ${fmt(N.info.maxDepth, 2)} mm tief`)));
  if (N?.warnings?.length) gb.append(h('div', { class: 'note warn' }, ...N.warnings.map(w => h('div', {}, w))));
  body.append(gb, originGroup(p, st));
  body.append(h('div', { class: 'btnrow' }, h('button', { class: 'btn small', id: 'nest-back', onclick: exitNest }, '← Zurück zum Teil'), h('button', { class: 'btn small danger', onclick: deleteNest }, 'Aufnahme löschen')));
}
// Dateiname des Modells mit Knopf „Ersetzen …“ (falsche Datei erwischt: Rohteil, Nullpunkt und Operationen bleiben)
function modelHead(m) {
  return h('div', { class: 'mfile mhead', title: m.name }, h('b', {}, m.name),
    h('button', { class: 'btn small', id: 'model-replace', title: 'Andere Datei laden. Rohteil, Nullpunkt, Maschine und alle Operationen bleiben; nur gewählte Modellflächen werden zurückgesetzt.', onclick: importDialog }, 'Ersetzen …'));
}
function renderSetup(el) {
  if (S.nestOn) return renderNestSetup(el);
  const p = S.project, m = p.model, st = stockBox(), mb = modelBox();
  el.append(h('div', { class: 'ph' }, h('h2', {}, 'Einrichtung')));
  const body = h('div', { class: 'pbody' });
  el.append(body);
  // Modell
  const g1 = h('div', { class: 'grp' }, h('div', { class: 'gt' }, 'Modell'));
  if (!m) {
    g1.append(h('div', { class: 'note' }, 'Noch kein Modell. Unterstützt: STEP/STP, STL, OBJ, IGES, DAE (Collada).'),
      h('div', { class: 'btnrow' }, h('button', { class: 'btn primary', onclick: importDialog }, 'Modell importieren …'), h('button', { class: 'btn', onclick: openAny }, 'Projekt öffnen …'), h('button', { class: 'btn', onclick: loadDemo }, 'Beispielteil')));
    // zuletzt geöffnete Projekte
    const rec = h('div', { class: 'grp' }, h('div', { class: 'gt' }, 'Zuletzt geöffnet'));
    window.fw?.recent?.().then((list) => {
      if (!list || !list.length) { rec.append(h('div', { class: 'note' }, 'Noch keine Projekte gespeichert.')); return; }
      for (const r of list.slice(0, 15)) rec.append(h('div', { class: 'recent', title: r.path, onclick: async () => { const f = await window.fw.openPath(r.path); if (f) openFile(f); } },
        h('span', { class: 'rc-n' }, r.name.replace(/\.fwk$/i, '')), h('span', { class: 'rc-d' }, r.dir)));
    });
    body.append(g1, rec);
    return;
  } else if (p.sides && p.side > 0) {
    // Aufspannung k > 1: Lage und Rohteil kommen von Aufspannung 1 (starr mitgedreht) – hier Lage und Nullpunkt
    g1.append(modelHead(m));
    const gS = h('div', { class: 'grp', id: 'side-grp' }, h('div', { class: 'gt' }, 'Lage dieser Aufspannung'));
    gS.append(h('div', { class: 'note' }, tr('{0}: Rohteil und Modell liegen zusammen gedreht – so wie du das Werkstück in der Maschine neu einspannst. Gerechnet wird mit dem Material, das nach den vorherigen Aufspannungen übrig ist. Rohteil und Lage im Rohteil änderst du in Aufspannung 1.').replace('{0}', sideName(p.side))));
    const tb = (key, label, title) => h('button', { class: 'btn small', 'data-turn': key, title: tr(title), onclick: () => turnSide(key) }, label);
    gS.append(helpOn(h('div', { class: 'fld' }, h('label', {}, 'Weiterdrehen'), h('div', { class: 'rotrow' },
      tb('x180', 'X 180°', 'wenden um X (vorne ↔ hinten)'), tb('y180', 'Y 180°', 'wenden um Y (links ↔ rechts)'), tb('z90', 'Z 90°', 'auf dem Tisch um 90° drehen'))), 'Weiterdrehen', 'Das Werkstück von der jetzigen Lage aus weiterdrehen.'));
    gS.append(h('div', { class: 'btnrow' }, tb('xm90', '⤒ vorne nach oben', 'die vordere Seite nach oben kippen'), tb('xp90', '⤒ hinten nach oben', 'die hintere Seite nach oben kippen'),
      tb('yp90', '⤒ links nach oben', 'die linke Seite nach oben kippen'), tb('ym90', '⤒ rechts nach oben', 'die rechte Seite nach oben kippen')));
    gS.append(h('div', { class: 'btnrow' }, h('button', { class: 'btn small' + (S.pickMode === 'side-up' ? ' on' : ''), id: 'side-faceup', title: 'Eine Modellfläche anklicken – das Werkstück wird so gedreht, dass sie nach oben zur Spindel zeigt', onclick: () => startSideUpPick() }, '◩ Fläche nach oben')));
    if (st) gS.append(h('div', { class: 'kv' }, h('span', {}, 'Rohteilmaß'), h('span', {}, `${fmt(st.xmax - st.xmin)} × ${fmt(st.ymax - st.ymin)} × ${fmt(st.zmax - st.zmin)} mm`)));
    let open = 0; for (let j = 0; j < p.side; j++) open += sideOps(p, j).filter(o => o.enabled !== false && !(S.results.get(o.id)?.sideFresh)).length;
    if (open) gS.append(h('div', { class: 'note warn' }, tr('In den vorherigen Aufspannungen sind {0} Operation(en) nicht aktuell berechnet – hier wird dort von unbearbeitetem Material ausgegangen.').replace('{0}', open)));
    gS.append(h('div', { class: 'btnrow' }, h('button', { class: 'btn small', onclick: () => switchSide(p.side - 1) }, '← ' + sideName(p.side - 1)),
      h('button', { class: 'btn small', id: 'side-add2', onclick: () => addSide('x180') }, '+ Aufspannung'),
      h('button', { class: 'btn small', id: 'side-del', onclick: () => deleteSide(p.side) }, tr('{0} löschen').replace('{0}', sideName(p.side)))));
    if (supportItems().length) gS.append(h('div', { class: 'note' }, tr('{0} Stützbolzen von Aufspannung 1 drehen mit und werden auch hier nicht gefräst (ändern in Aufspannung 1).').replace('{0}', supportItems().length)));
    body.append(g1, gS, sideStockGroup(p));
    if (!rotOn(p)) body.append(p.nest?.cfg?.multi ? nestPartsGroup(p) : copiesGroup(p));
    if (st && modsActive()) body.append(modsGroup(p));
    body.append(originGroup(p, st));
    return;
  } else if (rotOn(p)) {
    const fb = meshBounds(m.orig), sc = m.scale || 1;
    g1.append(modelHead(m), h('div', { class: 'kv' }, h('span', {}, 'Größe X×Y×Z (Datei)'), h('span', {}, `${fmt((fb.xmax - fb.xmin) * sc)} × ${fmt((fb.ymax - fb.ymin) * sc)} × ${fmt((fb.zmax - fb.zmin) * sc)} mm`),
      h('span', {}, 'Dreiecke'), h('span', {}, (m.orig.length / 9).toLocaleString(locale()))));
    g1.append(field({ key: 'scale', label: 'Maßstab (Einheit)', type: 'sel', options: [['1', 'mm'], ['10', 'cm → mm'], ['25.4', 'Zoll → mm'], ['1000', 'm → mm']], tip: 'Falls die Datei nicht in Millimetern gespeichert wurde.' }, { scale: String(m.scale || 1) }, (k, v) => { m.scale = +v; delete p.rotary.center; applyModelTransform(); S.results.clear(); for (const op of p.ops) op.ver++; modelChanged(true); }));
    body.append(g1, machineGroup(p), rotPlaceGroup(p), rotaryGroup(p), rotOriginGroup(p));
    return;
  } else {
    g1.append(modelHead(m), h('div', { class: 'kv' }, h('span', {}, 'Größe X×Y×Z'), h('span', {}, `${fmt(mb.xmax - mb.xmin)} × ${fmt(mb.ymax - mb.ymin)} × ${fmt(mb.zmax - mb.zmin)} mm`), h('span', {}, 'Dreiecke'), h('span', {}, (m.pos.length / 9).toLocaleString(locale()))));
    const rotO = { x: m.rot[0], y: m.rot[1], z: m.rot[2] };
    g1.append(helpOn(h('div', { class: 'fld' }, h('label', {}, 'Ausrichtung drehen'),
      h('div', { class: 'rotrow' }, ...['X', 'Y', 'Z'].map((a, i) => h('button', { class: 'btn small', onclick: () => rotateModelWorld(axisMat(i, 90)), title: `um ${a} drehen` }, `${a} 90°`)))), 'Ausrichtung drehen', 'Modell um 90° um eine Achse drehen, damit die Seite, die gefräst werden soll, nach oben (+Z) zeigt.'));
    const chR = (k, v) => { const r = [...m.rot]; r[{ x: 0, y: 1, z: 2 }[k]] = v; setModelRot(r); };
    g1.append(field({ key: 'x', label: 'Drehung um X', type: 'num', unit: '°', step: 5, img: null, tip: 'Modell um die X-Achse drehen (beliebiger Winkel). Reihenfolge: erst X, dann Y, dann Z.' }, rotO, chR));
    g1.append(field({ key: 'y', label: 'Drehung um Y', type: 'num', unit: '°', step: 5 , tip: 'Modell um die Y-Achse drehen (beliebiger Winkel), z. B. damit die zu fräsende Seite nach oben zeigt.' }, rotO, chR));
    g1.append(field({ key: 'z', label: 'Drehung um Z', type: 'num', unit: '°', step: 5 , tip: 'Modell um die senkrechte Achse drehen (beliebiger Winkel), z. B. um es an den Rohteilkanten auszurichten.' }, rotO, chR));
    g1.append(h('div', { class: 'btnrow' },
      h('button', { class: 'btn small' + (S.pickMode === 'orient-up' ? ' on' : ''), title: 'Eine Modellfläche anklicken – sie zeigt danach nach oben zur Spindel', onclick: () => startOrientPick('up') }, '◩ Fläche nach oben'),
      h('button', { class: 'btn small' + (S.pickMode === 'orient-down' ? ' on' : ''), title: 'Eine Modellfläche anklicken – das Modell wird mit dieser Fläche auf den Tisch gelegt', onclick: () => startOrientPick('down') }, '◪ Fläche auf den Tisch'),
      m.rot.some(a => a) ? h('button', { class: 'btn small', onclick: () => setModelRot([0, 0, 0]) }, 'Zurücksetzen') : null));
    g1.append(field({ key: 'scale', label: 'Maßstab (Einheit)', type: 'sel', options: [['1', 'mm'], ['10', 'cm → mm'], ['25.4', 'Zoll → mm'], ['1000', 'm → mm']], tip: 'Falls die Datei nicht in Millimetern gespeichert wurde.' }, { scale: String(m.scale || 1) }, (k, v) => { m.scale = +v; applyModelTransform(); S.results.clear(); for (const op of p.ops) op.ver++; modelChanged(true); }));
  }
  body.append(g1);
  if (m && !(p.sides && p.side > 0)) body.append(machineGroup(p));
  if (m) {
    // Rohteil
    const so = p.stock;
    const g2 = h('div', { class: 'grp' }, h('div', { class: 'gt' }, 'Rohteil'));
    const ch = (k, v) => { setKey(so, k, v); for (const op of p.ops) op.ver++; stockChanged(); renderProps(); };
    g2.append(field({ key: 'mode', label: 'Form', type: 'sel', options: [['offset', 'Quader – Aufmaß um Modell'], ['fixed', 'Quader – feste Größe'], ['cyl', 'Zylinder (Rundmaterial)']] , tip: 'Form des Rohmaterials. Quader mit Aufmaß: so groß wie das Modell plus Rand. Quader feste Größe: deine echten Maße. Zylinder: Rundmaterial.' }, so, ch));
    if (so.mode === 'offset') {
      g2.append(field({ key: 'offX', label: 'Aufmaß X (je Seite)', type: 'num', unit: 'mm', step: 0.5, min: 0 , tip: 'So viel Material ist links und rechts neben dem Modell (je Seite).' }, so, ch));
      g2.append(field({ key: 'offY', label: 'Aufmaß Y (je Seite)', type: 'num', unit: 'mm', step: 0.5, min: 0 , tip: 'So viel Material ist vorne und hinten neben dem Modell (je Seite).' }, so, ch));
      g2.append(field({ key: 'offTop', label: 'Aufmaß oben', type: 'num', unit: 'mm', step: 0.5, min: 0 , tip: 'So viel Material liegt über der Oberseite des Modells.' }, so, ch));
      g2.append(field({ key: 'offBottom', label: 'Aufmaß unten', type: 'num', unit: 'mm', step: 0.5, min: 0 , tip: 'So viel Material liegt unter dem Modell (z. B. zum Spannen).' }, so, ch));
    } else if (so.mode === 'fixed') {
      g2.append(field({ key: 'sizeX', label: 'Länge X', type: 'num', unit: 'mm', step: 1, min: 1 , tip: 'Länge des Rohmaterials in X-Richtung (links–rechts).' }, so, ch));
      g2.append(field({ key: 'sizeY', label: 'Breite Y', type: 'num', unit: 'mm', step: 1, min: 1 , tip: 'Breite des Rohmaterials in Y-Richtung (vorne–hinten).' }, so, ch));
      g2.append(field({ key: 'sizeZ', label: 'Höhe Z', type: 'num', unit: 'mm', step: 0.5, min: 0.5 , tip: 'Dicke des Rohmaterials (unten–oben).' }, so, ch));
      g2.append(field({ key: 'offTop', label: 'Über Modell-Oberkante', type: 'num', unit: 'mm', step: 0.5, min: 0 , tip: 'So viel ragt das Rohmaterial über die Oberseite des Modells hinaus.' }, so, ch));
    } else {
      g2.append(field({ key: 'cylAxis', label: 'Lage', type: 'sel', options: [['z', 'stehend (Achse senkrecht)'], ['x', 'liegend, Achse entlang X'], ['y', 'liegend, Achse entlang Y']], tip: 'Wie das Rundmaterial auf dem Tisch liegt. Stehend: von oben auf die Stirnseite fräsen. Liegend: von der Seite auf den Mantel fräsen (z. B. im Schraubstock gespannt). Mit „Drehung um Z“ (unten) lässt es sich zusätzlich beliebig drehen.' }, Object.assign(so, { cylAxis: so.cylAxis || 'z' }), ch));
      g2.append(field({ key: 'diameter', label: 'Durchmesser', type: 'num', unit: 'mm', step: 1, min: 1 , tip: 'Durchmesser des Rundmaterials.' }, so, ch));
      g2.append(field({ key: 'height', label: so.cylAxis === 'x' || so.cylAxis === 'y' ? 'Länge' : 'Höhe', type: 'num', unit: 'mm', step: 0.5, min: 0.5 , tip: 'Länge (Höhe) des Rundmaterials.' }, so, ch));
      g2.append(field({ key: 'offTop', label: 'Über Modell-Oberkante', type: 'num', unit: 'mm', step: 0.5, min: 0 , tip: 'So viel ragt das Rohmaterial über die Oberseite des Modells hinaus.' }, so, ch));
    }
    // Rohteil in der Maschine drehen – wie beim Modell (z. B. schräg gespannt oder Rundmaterial in beliebiger Lage)
    const sr = Array.isArray(so.srot) ? so.srot : [0, 0, 0];
    const setSrot = (r) => { so.srot = r.map(cleanAng); for (const op of p.ops) op.ver++; stockChanged(); renderProps(); };
    const srO = { x: sr[0], y: sr[1], z: sr[2] };
    g2.append(helpOn(h('div', { class: 'fld' }, h('label', {}, 'Rohteil drehen'),
      h('div', { class: 'rotrow' }, ...['X', 'Y', 'Z'].map((a, i) => h('button', { class: 'btn small', onclick: () => setSrot(matEuler(mmul(axisMat(i, 90), eulerMat(sr)))), title: `Rohteil um ${a} drehen` }, `${a} 90°`)))),
      'Rohteil drehen', 'Rohteil in der Maschine um 90° um eine Achse drehen (z. B. schräg oder hochkant gespannt). Das Modell bleibt, wo es ist; gerechnet wird nur dort, wo Material ist.'));
    const chS = (k, v) => { const r = [srO.x, srO.y, srO.z]; r[{ x: 0, y: 1, z: 2 }[k]] = v; setSrot(r); };
    g2.append(field({ key: 'x', label: 'Rohteil um X', type: 'num', unit: '°', step: 5, tip: 'Rohteil um die X-Achse kippen (beliebiger Winkel). Reihenfolge: erst X, dann Y, dann Z. Die Oberkante bleibt bei „Über Modell-Oberkante“.' }, srO, chS));
    g2.append(field({ key: 'y', label: 'Rohteil um Y', type: 'num', unit: '°', step: 5, tip: 'Rohteil um die Y-Achse kippen (beliebiger Winkel).' }, srO, chS));
    g2.append(field({ key: 'z', label: 'Rohteil um Z', type: 'num', unit: '°', step: 5, tip: 'Rohteil schräg auf den Tisch legen (beliebiger Winkel). Anders als „Modell im Rohteil drehen“ bleiben die Maschinenachsen, wie sie sind.' }, srO, chS));
    if (stockRotOn(so)) g2.append(h('div', { class: 'btnrow' }, h('button', { class: 'btn small', onclick: () => setSrot([0, 0, 0]) }, 'Zurücksetzen')));
    if (so.cx || so.cy) { so.dx = (+so.dx || 0) + (+so.cx || 0); so.dy = (+so.dy || 0) + (+so.cy || 0); so.cx = 0; so.cy = 0; }
    if (st) g2.append(h('div', { class: 'kv' }, h('span', {}, 'Rohteilmaß'), h('span', {}, `${fmt(st.xmax - st.xmin)} × ${fmt(st.ymax - st.ymin)} × ${fmt(st.zmax - st.zmin)} mm`)));
    body.append(g2);
    // Lage des Rohteils
    const gL = h('div', { class: 'grp' }, h('div', { class: 'gt' }, 'Lage: Modell im Rohteil'));
    const gizOn = viewer.gizmoMode;
    gL.append(h('div', { class: 'btnrow' },
      h('button', { class: 'btn small' + (gizOn === 'translate' ? ' on' : ''), title: 'Pfeile im Bild anzeigen und das Rohteil mit der linken Maustaste ziehen', onclick: () => toggleStockGizmo(undefined, 'translate') }, gizOn === 'translate' ? '✓ Verschieben' : '✥ Im Bild verschieben'),
      h('button', { class: 'btn small' + (gizOn === 'rotate' ? ' on' : ''), title: 'Ring im Bild anzeigen und das Rohteil mit der Maus um Z drehen (5°-Schritte)', onclick: () => toggleStockGizmo(undefined, 'rotate') }, gizOn === 'rotate' ? '✓ Drehen' : '⟳ Im Bild drehen')),
    h('div', { class: 'btnrow' },
      h('button', { class: 'btn small', title: 'Rohteil 90° gegen den Uhrzeigersinn drehen', onclick: () => setStockRotation((+so.rot || 0) + 90) }, '⟲ 90°'),
      h('button', { class: 'btn small', title: 'Rohteil 90° im Uhrzeigersinn drehen', onclick: () => setStockRotation((+so.rot || 0) - 90) }, '⟳ 90°')));
    gL.append(field({ key: 'rot', label: 'Modell im Rohteil drehen', type: 'num', unit: '°', step: 15, tip: 'Rohteil auf dem Tisch drehen (gegen den Uhrzeigersinn, von oben). Die Maschinenachsen bleiben an den Rohteilkanten.' }, so, (k, v) => setStockRotation(v)));
    // Lage des Modells im Rohteil über die Abstände zu den Rohteilseiten (verschiebt das Rohteil, Größe bleibt)
    if (st) {
      const r2 = (v) => Math.round(v * 1000) / 1000;
      const gap = { l: r2(mb.xmin - st.xmin), r: r2(st.xmax - mb.xmax), f: r2(mb.ymin - st.ymin), b: r2(st.ymax - mb.ymax), t: r2(st.zmax - mb.zmax), u: r2(mb.zmin - st.zmin) };
      const chG = (k, v) => {
        const d = v - gap[k];
        if (k === 'l') so.dx = r2((+so.dx || 0) - d); else if (k === 'r') so.dx = r2((+so.dx || 0) + d);
        else if (k === 'f') so.dy = r2((+so.dy || 0) - d); else if (k === 'b') so.dy = r2((+so.dy || 0) + d);
        else if (k === 't') so.dz = r2((+so.dz || 0) + d); else so.dz = r2((+so.dz || 0) - d);
        for (const op of p.ops) op.ver++; stockChanged(); renderProps();
      };
      const tip = 'Abstand vom Modell zur Rohteilseite. Ändern verschiebt das Rohteil (die Größe bleibt), z. B. Modell 5 mm von der linken Kante.';
      gL.append(h('div', { class: 'gsub' }, 'Abstand Modell → Rohteilkante'),
        field({ key: 'l', label: 'Links (X−)', type: 'num', unit: 'mm', step: 0.5, tip }, gap, chG),
        field({ key: 'r', label: 'Rechts (X+)', type: 'num', unit: 'mm', step: 0.5, tip }, gap, chG),
        field({ key: 'f', label: 'Vorne (Y−)', type: 'num', unit: 'mm', step: 0.5, tip }, gap, chG),
        field({ key: 'b', label: 'Hinten (Y+)', type: 'num', unit: 'mm', step: 0.5, tip }, gap, chG),
        field({ key: 't', label: 'Oben (Z+)', type: 'num', unit: 'mm', step: 0.5, tip: 'Material über der Modell-Oberkante.' }, gap, chG),
        field({ key: 'u', label: 'Unten (Z−)', type: 'num', unit: 'mm', step: 0.5, tip: 'Material unter der Modell-Unterkante (z. B. zum Spannen).' }, gap, chG));
      if (!modelInStock(m.pos, st)) gL.append(h('div', { class: 'note warn' }, 'Das Modell ragt aus dem Rohteil heraus.'));
      // Ausrichten: mittig je Achse (gleicher Abstand auf beiden Seiten) oder bündig an einer Seite (Abstand 0)
      const place = (moves) => {
        for (const [k, v] of moves) { const d = v - gap[k]; if (k === 'l') so.dx = r2((+so.dx || 0) - d); else if (k === 'f') so.dy = r2((+so.dy || 0) - d); else if (k === 't') so.dz = r2((+so.dz || 0) + d); }
        for (const op of p.ops) op.ver++; stockChanged(); renderProps();
      };
      const mid = { x: ['l', (gap.l + gap.r) / 2], y: ['f', (gap.f + gap.b) / 2], z: ['t', (gap.t + gap.u) / 2] };
      const bt = (label, title, moves) => h('button', { class: 'btn small', title, onclick: () => place(moves) }, label);
      gL.append(h('div', { class: 'gsub' }, 'Ausrichten'),
        h('div', { class: 'btnrow' },
          bt('⌖ Mittig', 'Modell in X, Y und Z mittig ins Rohteil setzen (bei Rundmaterial: auf die Achse)', [mid.x, mid.y, mid.z]),
          bt('Mitte X', 'Nur links/rechts mittig', [mid.x]), bt('Mitte Y', 'Nur vorne/hinten mittig', [mid.y]), bt('Mitte Z', 'Nur oben/unten mittig', [mid.z])),
        h('div', { class: 'btnrow' },
          bt('⇤ Links', 'Modell bündig an die linke Rohteilkante (Abstand 0)', [['l', 0]]), bt('Rechts ⇥', 'Modell bündig an die rechte Rohteilkante', [['l', gap.l + gap.r]]),
          bt('Vorne', 'Modell bündig an die vordere Rohteilkante', [['f', 0]]), bt('Hinten', 'Modell bündig an die hintere Rohteilkante', [['f', gap.f + gap.b]])),
        h('div', { class: 'btnrow' },
          bt('⤒ Oben bündig', 'Modell-Oberseite = Rohteil-Oberseite (kein Material darüber)', [['t', 0]]), bt('⤓ Unten bündig', 'Modell-Unterseite = Rohteil-Unterseite', [['t', gap.t + gap.u]])));
    }
    if (so.dx || so.dy || so.dz || so.rot) gL.append(h('div', { class: 'btnrow' }, h('button', { class: 'btn small', onclick: () => { so.dx = 0; so.dy = 0; so.dz = 0; for (const op of p.ops) op.ver++; setStockRotation(0); stockChanged(); renderProps(); } }, 'Zurücksetzen')));
    body.append(gL);
    // Haltekörper direkt unter der Lage (vor den Stützbolzen), damit er leicht zu finden ist
    if (st && !S.nestOn && !rotOn(p)) body.append(modsGroup(p));
    if (st) body.append(supportGroup(p, st, mb));
    if (st && !S.nestOn && !rotOn(p)) body.append(copiesGroup(p));
    if (st && (st.xmax - st.xmin > 300 || st.ymax - st.ymin > 200)) g2.append(h('div', { class: 'note warn' }, 'Größer als der Arbeitsbereich der Carvera Air (300 × 200 mm).'));
    // Nullpunkt
    body.append(originGroup(p, st));
    // weitere Aufspannungen (Werkstück in anderer Lage)
    const gS = h('div', { class: 'grp', id: 'side-grp' }, h('div', { class: 'gt' }, 'Aufspannungen'));
    const fo = { turn: 'x180' };
    gS.append(h('div', { class: 'note' }, 'Für Teile, die von mehreren Seiten gefräst werden: jede weitere Aufspannung dreht Rohteil und Modell zusammen in eine neue Lage (gewendet, auf die Seite gelegt oder eine Fläche nach oben). Jede hat eigene Operationen, eigenen Nullpunkt und eigenes Programm und rechnet mit dem Material nach den vorherigen.'),
      field({ key: 'turn', label: 'Neue Lage', type: 'sel', options: TURNS.map(t => [t[0], t[1]]), tip: 'Wie das Werkstück für die neue Aufspannung gedreht wird. Später lässt es sich dort weiterdrehen oder eine Fläche nach oben legen.' }, fo, (k, v) => { fo.turn = v; }),
      h('div', { class: 'btnrow' }, h('button', { class: 'btn small primary', id: 'side2-create', onclick: () => addSide(fo.turn) }, '+ Aufspannung anlegen')));
    if (p.sides) gS.append(h('div', { class: 'btnrow' }, ...p.sides.slice(1).map((_, k) => h('button', { class: 'btn small', onclick: () => switchSide(k + 1) }, sideName(k + 1) + ' →'))));
    body.append(gS);
    // Negativ-Aufnahme: Opferblock mit Tasche in Form des gewendeten Teils
    const gN = h('div', { class: 'grp', id: 'nest-entry' }, h('div', { class: 'gt' }, 'Negativ-Aufnahme'));
    gN.append(h('div', { class: 'note' }, 'Ein Opferblock bekommt eine Tasche in Form deines Teils (gewendet). Darin hält das Teil sicher, während du die andere Seite fräst.'),
      h('div', { class: 'btnrow' }, p.nest ? h('button', { class: 'btn small primary', id: 'nest-open', onclick: enterNest }, 'Aufnahme öffnen →') : h('button', { class: 'btn small primary', id: 'nest-create', onclick: createNest }, '⊔ Negativ-Aufnahme anlegen'),
        p.nest ? h('button', { class: 'btn small', onclick: deleteNest }, 'Aufnahme löschen') : null));
    body.append(gN);
    // Werkstoff, Genauigkeit
    const g4 = h('div', { class: 'grp' }, h('div', { class: 'gt' }, 'Werkstoff & Rechnung'));
    // Schnittwert-Preset (Holz, Aluminium, Stahl …): jeder Fräser hat darin eigene Werte; ohne Preset nur der Werkstoff
    const cs = activeCutSet(p);
    g4.append(field({ key: 'cutSet', label: 'Schnittwerte', type: 'sel', options: [...(cs ? [] : [['', tr('nur Werkstoff (berechnet)')]]), ...CUTS.sets.map(s => [s.id, `${tr('Preset')} ${cutSetText(s, tr)}`])], tip: 'Preset mit Drehzahl und Vorschüben für jeden Fräser, z. B. 1 = Holz, 2 = Aluminium, 3 = Stahl. Die Werte je Fräser stellst du in der Fräser-Bibliothek ein. Wechseln übernimmt die Werte in alle Operationen (danach neu berechnen).' }, { cutSet: cs ? cs.id : '' }, (k, v) => { if (v) setCutSet(v); }));
    if (!cs) g4.append(field({ key: 'material', label: 'Werkstoff', type: 'sel', options: Object.entries(MATERIALS).map(([k, v]) => [k, v.name]), tip: 'Grundlage für vorgeschlagene Drehzahlen, Vorschübe und Zustellungen.' }, p, (k, v) => { p.material = v; markDirty(); refreshTree(); updateFooter(); }));
    g4.append(h('div', { class: 'btnrow' }, h('button', { class: 'btn small', id: 'cutset-edit', title: tr('Werte der Presets je Fräser in der Fräser-Bibliothek einstellen'), onclick: () => openToolLibrary(null) }, tr('Presets bearbeiten …'))));
    g4.append(field({ key: 'accuracy', label: 'Rechengenauigkeit', type: 'sel', options: [['auto', 'automatisch'], ['0.03', 'sehr fein (0,03 mm)'], ['0.05', 'fein (0,05 mm)'], ['0.1', 'normal (0,1 mm)'], ['0.15', 'grob (0,15 mm)'], ['0.25', 'schnell (0,25 mm)']], tip: 'Rasterweite der Berechnung. Feiner = genauer, aber langsamer und mehr Speicher.' }, p, (k, v) => { p.accuracy = v; for (const op of p.ops) op.ver++; stockChanged(); }));
    if (S.gridInfo) g4.append(h('div', { class: 'kv' }, h('span', {}, 'Raster'), h('span', {}, `${S.gridInfo.nx} × ${S.gridInfo.ny} à ${fmt(S.gridInfo.h, 3)} mm`)));
    body.append(g4);
  }
}

// Stützbolzen: automatisch an den äußersten Stellen (Propeller: Blattspitzen) oder im Bild gesetzt, je Stütze skalierbar
function supportGroup(p, st, mb) {
  const m = p.model, items = supportItems();
  const auto = Object.assign({ count: 4, shape: 'box', w: 4, hgt: 3 }, p.supports?.auto || {});
  const g = h('div', { class: 'grp', id: 'support-grp' }, h('div', { class: 'gt' }, 'Stützbolzen'));
  g.append(h('div', { class: 'note' }, 'Quader oder Zylinder vom Teil zum Rohteilrand: Das Teil bleibt daran hängen (z. B. Propeller von beiden Seiten fräsen). Keine Bearbeitung fräst hinein – zum Schluss heraussägen bzw. abtrennen.'));
  const chA = (k, v) => { auto[k] = v; p.supports = Object.assign({ on: true, items: [] }, p.supports || {}, { auto }); markDirty(); };
  g.append(field({ key: 'count', label: 'Anzahl', type: 'num', step: 1, min: 1, max: 24, tip: 'So viele Stützen setzt „Automatisch setzen“ – an den am weitesten außen liegenden Stellen (beim Propeller an den Blattspitzen), sonst gleichmäßig rundum.' }, auto, chA),
    field({ key: 'shape', label: 'Form', type: 'sel', options: [['box', 'Quader'], ['cyl', 'Zylinder']], tip: 'Quader: Breite und Höhe frei. Zylinder: runder Bolzen mit Ø (höchstens so dick wie das Teil an der Stelle).' }, auto, chA),
    field({ key: 'w', label: 'Breite / Ø', type: 'num', unit: 'mm', step: 0.5, min: 0.5, tip: 'Breite des Quaders bzw. Durchmesser des Zylinders.' }, auto, chA),
    field({ key: 'hgt', label: 'Höhe (Quader)', type: 'num', unit: 'mm', step: 0.5, min: 0.2, tip: 'Dicke des Quaders in Z – höchstens so dick wie das Teil an der Ansatzstelle, sitzt dort mittig.' }, auto, chA));
  const picking = S.pickMode === 'support';
  g.append(h('div', { class: 'btnrow' },
    h('button', { class: 'btn small primary', id: 'support-auto', onclick: () => { S.supSel = -1; setSupports(autoSupports(m.pos, st, mb, auto)); toast(tr('{0} Stützbolzen gesetzt.').replace('{0}', p.supports.items.length), 'ok'); } }, '⚙ Automatisch setzen'),
    h('button', { class: 'btn small' + (picking ? ' on' : ''), id: 'support-pick', title: 'Stelle am Teil anklicken – dort entsteht eine Stütze nach außen bis zum Rohteilrand. Mehrmals klicken für mehrere Stützen.', onclick: () => startSupportPick(st, mb) }, picking ? '✓ Klicken zum Setzen …' : '⊕ Im Bild setzen'),
    items.length ? h('button', { class: 'btn small', onclick: () => { S.supSel = -1; setSupports([]); } }, 'Alle entfernen') : null));
  items.forEach((it, i) => {
    const on = S.supSel === i;
    const ch = (k, v) => { const list = items.map(o => Object.assign({}, o)); list[i][k] = v; if (k === 'shape' && v === 'cyl') list[i].hgt = list[i].w; S.supSel = i; setSupports(list); };
    const blk = h('div', { class: 'supitem' + (on ? ' on' : '') },
      h('div', { class: 'btnrow' },
        h('button', { class: 'btn small' + (on ? ' on' : ''), title: 'Im Bild hervorheben und Maße zeigen', onclick: () => { S.supSel = on ? -1 : i; drawSupports(); renderProps(); } }, `${tr('Stütze')} ${i + 1}: ${tr(it.shape === 'cyl' ? 'Zylinder' : 'Quader')} ${fmt(it.len)} × ${fmt(it.w)}${it.shape === 'cyl' ? '' : ' × ' + fmt(it.hgt)} mm`),
        h('button', { class: 'btn small', title: 'Diese Stütze entfernen', onclick: () => { S.supSel = -1; setSupports(items.filter((_, j) => j !== i)); } }, '✕')));
    if (on) blk.append(
      field({ key: 'shape', label: 'Form', type: 'sel', options: [['box', 'Quader'], ['cyl', 'Zylinder']] }, it, ch),
      field({ key: 'len', label: 'Länge', type: 'num', unit: 'mm', step: 0.5, min: 0.5, tip: 'Vom Teil nach außen (bis zum Rohteilrand oder kürzer).' }, it, ch),
      field({ key: 'w', label: it.shape === 'cyl' ? 'Ø' : 'Breite', type: 'num', unit: 'mm', step: 0.5, min: 0.2 }, it, ch),
      it.shape === 'cyl' ? null : field({ key: 'hgt', label: 'Höhe', type: 'num', unit: 'mm', step: 0.5, min: 0.2 }, it, ch),
      field({ key: 'z', label: 'Lage Z (Mitte)', type: 'num', unit: 'mm', step: 0.5, tip: 'Höhe der Stützenmitte (Maschinenkoordinaten wie das Modell).' }, it, ch),
      field({ key: 'ang', label: 'Richtung', type: 'num', unit: '°', step: 15, tip: 'Richtung von oben gesehen (0° = +X, 90° = +Y).' }, it, ch),
      field({ key: 'embed', adv: true, label: 'Ins Teil hinein', type: 'num', unit: 'mm', step: 0.5, min: 0, tip: 'So weit reicht die Stütze ins Teil hinein, damit sie sicher verbunden ist.' }, it, ch));
    g.append(blk);
  });
  return g;
}
// Modifikationen in der Einrichtung: Liste und „+ Modifikation“ (bearbeitet wird jede in ihrem eigenen Eintrag im Baum)
function modsGroup(p) {
  const g = h('div', { class: 'grp', id: 'mods-grp' }, h('div', { class: 'gt' }, 'Modifikationen (nur zum Fräsen)'));
  g.append(h('div', { class: 'note' }, 'Das Modell mit verlängerten Flächen, z. B. bis zum Rohteilrand: Dort bleibt ein Steg stehen, an dem das Teil hält oder später gegriffen wird. Jede Bearbeitung wählt im Reiter „Bereich“, mit welchem Körper sie rechnet – Original oder M1, M2 …'));
  for (const md of mods()) {
    const nf = modFaces(md).length, base = md.base ? modOf(md.base)?.name : null;
    g.append(h('div', { class: 'btnrow' }, h('button', { class: 'btn small', 'data-mod': md.id, onclick: () => selectNode({ kind: 'mod', id: md.id }) },
      `${md.name} · ${nf} ${tr(nf === 1 ? 'Fläche' : 'Flächen')}${base ? ' · ' + tr('aus') + ' ' + base : ''}`)));
  }
  g.append(h('div', { class: 'btnrow' }, h('button', { class: 'btn small primary', id: 'mod-add', title: 'Neue Modifikation vom Original anlegen und gleich Flächen anklicken', onclick: () => addMod(null) }, '+ Modifikation')));
  return g;
}
// Eigener Eintrag einer Modifikation: Name, Grundlage, Flächen (Länge je Fläche), Öffnungen, benutzt von
function renderMod(el, md) {
  const p = S.project, m = p.model, res = modMesh(md.id), picking = S.pickMode === 'hold' && S.modEdit === md.id;
  const head = h('div', { class: 'ph' }, h('h2', {}, `${tr('Modifikation')} ${md.name}`));
  const body = h('div', { class: 'pbody' });
  el.append(head, body);
  const g = h('div', { class: 'grp' }, h('div', { class: 'gt' }, 'Körper'));
  const ch = (k, v) => { md[k] = k === 'base' ? (v || null) : v; modsChanged(md.id); };
  g.append(field({ key: 'name', label: 'Name', type: 'text', tip: 'Kurzer Name, erscheint in der Auswahl „Körper“ jeder Bearbeitung.' }, md, (k, v) => { md.name = String(v).trim() || md.name; modsChanged(md.id); }));
  // Grundlage: Original oder eine andere Modifikation (nicht sie selbst und keine, die auf ihr aufbaut)
  const dep = modDependents(md.id);
  g.append(field({ key: 'base', label: 'Baut auf', type: 'sel', options: [['', 'Original'], ...mods().filter(o => !dep.has(o.id)).map(o => [o.id, o.name])], tip: '„Original“: nur die Flächen hier. Eine andere Modifikation: deren Flächen und Füllungen plus die hier.' }, { base: md.base || '' }, ch));
  g.append(h('div', { class: 'btnrow' },
    h('button', { class: 'btn small' + (picking ? ' on' : ''), id: 'hold-pick', title: 'Ebene Fläche anklicken = verlängern (nochmal = zurück). In eine Öffnung der Fläche klicken (Bohrung, Vertiefung) = füllen.', onclick: () => startHoldPick(md.id) }, picking ? '✓ Fertig' : '◉ Flächen anklicken'),
    (md.faces || []).length ? h('button', { class: 'btn small', id: 'hold-fill', title: 'Alle Öffnungen in den Flächen dieser Modifikation füllen (keine Hohlräume)', onclick: () => {
      for (const f of md.faces) f.fill = holeCenters(m.pos, m.groups, f.g).map(q => worldToModel(q)); modsChanged(md.id);
    } }, 'Alle Öffnungen füllen') : null,
    h('button', { class: 'btn small', id: 'mod-dup', title: 'Neue Modifikation, die auf dieser aufbaut', onclick: () => addMod(md.id) }, '+ darauf aufbauend'),
    h('button', { class: 'btn small', id: 'mod-del', onclick: () => deleteMod(md.id) }, 'Löschen')));
  body.append(g);
  // Flächen: Länge je Fläche (leer = bis zum Rohteilrand)
  const gf = h('div', { class: 'grp' }, h('div', { class: 'gt' }, 'Flächen'));
  const info = new Map((res?.faces || []).map(f => [f.g, f]));
  const inherited = md.base ? modFaces(modOf(md.base)).filter(f => !(md.faces || []).some(o => o.g === f.g)) : [];
  if (!(md.faces || []).length && !inherited.length) gf.append(h('div', { class: 'note' }, 'Noch keine Fläche: „◉ Flächen anklicken“ und im Bild eine ebene Fläche anklicken.'));
  (md.faces || []).forEach((f, i) => {
    const fi = info.get(f.g), dir = fi?.n ? dirName(fi.n) : '';
    const lab = `${tr('Fläche')} ${i + 1}${dir ? ' (' + dir + ')' : ''}`;
    const row = field({ key: 'len', label: lab, type: 'num', unit: 'mm', step: 1, min: 0, tip: 'So weit wird die Fläche verlängert. Leer = bis zum Rohteilrand (in jeder Aufspannung). Über das Rohteil hinaus geht sie nie.' }, f, (k, v) => { f.len = v > 0 ? v : null; modsChanged(md.id); });
    const inp = row.querySelector('input'); if (inp) { if (f.len == null) inp.value = ''; inp.placeholder = fi?.reach ? `${tr('bis Rohteil')} ${fmt(fi.reach, 1)}` : tr('bis Rohteil'); inp.onchange = () => { const v = parseNum(inp.value); f.len = isFinite(v) && v > 0 ? v : null; modsChanged(md.id); }; }
    gf.append(row);
    gf.append(h('div', { class: 'btnrow', style: 'margin-top:-4px' },
      h('span', { class: 'mk', style: 'flex:1;font-size:11.5px;color:var(--dim)' }, fi ? `${tr('Öffnungen gefüllt')}: ${fi.filled || 0} / ${fi.holes || 0}` : ''),
      h('button', { class: 'btn small', title: 'Bis zum Rohteilrand', onclick: () => { f.len = null; modsChanged(md.id); } }, '⇥ Rohteil'),
      h('button', { class: 'btn small', title: 'Diese Fläche entfernen', onclick: () => { md.faces = md.faces.filter(o => o !== f); modsChanged(md.id); } }, '✕')));
  });
  if (inherited.length) gf.append(h('div', { class: 'note' }, tr('Dazu aus {0}: {1} Fläche(n).').replace('{0}', modOf(md.base)?.name || '').replace('{1}', inherited.length)));
  body.append(gf);
  const users = allOps(p).filter(o => o.body === md.id);
  body.append(h('div', { class: 'grp' }, h('div', { class: 'gt' }, 'Benutzt von'), h('div', { class: 'note' }, users.length ? users.map(o => o.name).join(', ') : 'Noch keiner Bearbeitung zugeordnet – in der Bearbeitung im Reiter „Bereich“ unter „Körper“ wählen.')));
}
// Richtung einer Fläche in Worten (Maschinenachsen)
function dirName(n) {
  const a = [Math.abs(n[0]), Math.abs(n[1]), Math.abs(n[2])], k = a.indexOf(Math.max(...a));
  if (a[k] < 0.95) return tr('schräg');
  return ['X', 'Y', 'Z'][k] + (n[k] > 0 ? '+' : '−');
}
// Klick im Bild: in eine Öffnung einer Fläche der Modifikation = füllen/leeren, sonst ebene Fläche wählen/abwählen
export function holdToggleAt(pt, grp, id = S.modEdit) {
  const md = modOf(id); if (!md) return false;
  const m = S.project.model, faces = md.faces || (md.faces = []);
  for (const f of faces) {
    if (f.g === grp) continue;
    const hi = holeAt(m.pos, m.groups, f.g, pt); if (hi < 0) continue;
    const fill = f.fill || [], keep = fill.filter(q => holeAt(m.pos, m.groups, f.g, modelToWorld(q)) !== hi);
    f.fill = keep.length < fill.length ? keep : [...keep, worldToModel(pt)];
    modsChanged(md.id); return true;
  }
  if (grp == null) return false;
  const i = faces.findIndex(f => f.g === grp);
  if (i >= 0) faces.splice(i, 1);
  else { if (!planarFace(m.pos, m.groups, grp)) { toast('Nur ebene Flächen lassen sich verlängern.', 'warn'); return false; } faces.push({ g: grp, len: null, fill: [] }); }
  modsChanged(md.id); return true;
}
export function startHoldPick(id = S.modEdit) {
  if (S.pickMode === 'hold' && S.modEdit === id) { endPick(); updateOverlay(); renderProps(); drawHold(); return; }
  if (!modOf(id)) return;
  endPick(); toggleMeasure(false);
  S.pickMode = 'hold'; S.modEdit = id;
  const stop = () => { endPick(); updateOverlay(); renderProps(); drawHold(); };
  const hint = $('#hint');
  hint.innerHTML = ''; hint.append(`${modOf(id).name}: `, tr('Ebene Fläche anklicken = bis zum Rohteilrand verlängern (nochmal = zurück). In eine Bohrung/Öffnung der Fläche klicken = füllen.') + ' ', h('button', { class: 'btn small', onclick: stop }, 'Fertig'));
  hint.classList.add('on');
  const mark = () => viewer.setSelectedFaces((modOf(id)?.faces || []).map(f => f.g));
  viewer.setMode('faces', {
    onFace: (f) => { holdToggleAt([f.point.x, f.point.y, f.point.z], f.group, id); mark(); },
    onMiss: (ray) => {
      // durch eine Öffnung hindurch: Schnittpunkt mit der Ebene jeder Fläche der Modifikation
      const m = S.project.model;
      for (const fc of modOf(id)?.faces || []) {
        const F = planarFace(m.pos, m.groups, fc.g); if (!F) continue;
        const n = F.n, dn = ray.direction.x * n[0] + ray.direction.y * n[1] + ray.direction.z * n[2]; if (Math.abs(dn) < 1e-9) continue;
        const t = (F.w - (ray.origin.x * n[0] + ray.origin.y * n[1] + ray.origin.z * n[2])) / dn; if (!(t > 0)) continue;
        if (holdToggleAt([ray.origin.x + ray.direction.x * t, ray.origin.y + ray.direction.y * t, ray.origin.z + ray.direction.z * t], null, id)) { mark(); return; }
      }
    },
    onCancel: stop,
  });
  mark(); drawHold();
  renderProps();
}
function startSupportPick(st, mb) {
  if (S.pickMode === 'support') { endPick(); viewer.setMeasure([], null); renderProps(); return; }
  endPick(); toggleMeasure(false);
  S.pickMode = 'support';
  const stop = () => { endPick(); viewer.setMeasure([], null); renderProps(); };
  const hint = $('#hint');
  hint.innerHTML = ''; hint.append('Stelle am Teil anklicken: Dort entsteht eine Stütze waagerecht nach außen bis zum Rohteilrand. Mehrmals klicken für mehrere Stützen. ', h('button', { class: 'btn small', onclick: stop }, 'Fertig'));
  hint.classList.add('on');
  viewer.setMode('measure', {
    modelOnly: true,
    onHover: (snap) => viewer.setMeasure([], snap ? snap.p : null),
    onPick: (snap) => {
      if (!snap) return;
      const p = S.project, auto = Object.assign({ count: 4, shape: 'box', w: 4, hgt: 3 }, p.supports?.auto || {});
      const it = supportAt(p.model.pos, st, mb, snap.p.x, snap.p.y, auto);
      S.supSel = supportItems().length;
      setSupports([...supportItems(), it]);
    },
    onCancel: stop,
  });
  renderProps();
}
// Maschine: 3-Achs oder 4-Achs (Drehachse A um X, Carvera Air mit 4.-Achs-Modul)
function machineGroup(p) {
  const g = h('div', { class: 'grp', id: 'machine-grp' }, h('div', { class: 'gt' }, 'Maschine'));
  g.append(helpOn(h('div', { class: 'fld' }, h('label', {}, 'Achsen'), h('div', { class: 'seg' },
    h('button', { class: rotOn(p) ? '' : 'on', id: 'mode-3', onclick: () => { if (rotOn(p)) setMachineMode('3'); } }, '3-Achs'),
    h('button', { class: rotOn(p) ? 'on' : '', id: 'mode-4', disabled: !!p.sides, onclick: () => { if (!rotOn(p)) setMachineMode('4'); }, title: '4-Achs: Drehachse A um X (Carvera Air mit 4.-Achs-Modul)' }, '4-Achs'))),
  'Achsen', '3-Achs: das Rohteil liegt auf dem Tisch, gefräst wird von oben. 4-Achs: Rundmaterial im Futter der Drehachse (A dreht um X), das Teil wird rundum bearbeitet – Schruppen in Seiten (3+1), Umfang und Flanken simultan, zuletzt Abstechen.'));
  if (p.sides) g.append(h('div', { class: 'note' }, 'Mit mehreren Aufspannungen gibt es nur 3-Achs.'));
  if (!rotOn(p)) {
    if (!(+p.holderD > 0)) p.holderD = 16;
    g.append(field({ key: 'holderD', label: 'Spannmutter Ø', type: 'num', unit: 'mm', step: 0.5, min: 3, tip: 'Durchmesser der Spannzangenmutter (Carvera Air: ER11, Ø 16 mm). „Ergebnis prüfen“ meldet, wo sie ins Material fahren würde – dann ist die Ausspannlänge des Fräsers (Werkzeugbibliothek) zu kurz für die Tiefe.' }, p, (k, v) => { setKey(p, k, v); markDirty(); }));
  }
  return g;
}
// 4-Achs-Einrichtung: Lage des Teils auf der Drehachse (seit 14.11.2026 eigene Gruppe, wie „Ausrichtung“ bei 3-Achs):
// Achse der Datei oder frei aus einer angeklickten Fläche, umdrehen, Drehung um die Achse (Lage bei A0), außermittig
function rotPlaceGroup(p) {
  const r = p.rotary;
  const g = h('div', { class: 'grp', id: 'rotpos-grp' }, h('div', { class: 'gt' }, 'Lage auf der Drehachse'));
  const ch = (k, v) => { setKey(r, k, v); rotChanged(); };
  const axOpts = [['x', 'X der Datei'], ['y', 'Y der Datei'], ['z', 'Z der Datei']];
  if (Array.isArray(r.dir)) axOpts.push(['dir', 'frei (aus Fläche)']);
  g.append(field({ key: 'axis', label: 'Drehachse im Modell', type: 'sel', img: 'rotAxis', options: axOpts, tip: 'Um welche Achse der 3D-Datei sich das Teil drehen soll. Frezari schlägt die Achse vor, um die das Modell am rundesten ist. Das Teil wird mit dieser Achse auf die Drehachse (X der Maschine) gelegt. Liegt die Achse schräg in der Datei: „Achse an Fläche“ benutzen.' }, r,
    (k, v) => { r.axis = v; delete r.center; rotChanged(); }));
  g.append(field({ key: 'flip', label: 'Teil umdrehen', type: 'bool', img: 'rotAxis', tip: 'Das Teil andersherum einspannen: das Ende, das jetzt am Futter liegt, zeigt dann nach rechts zum freien Ende.' }, r, ch));
  g.append(h('div', { class: 'btnrow' },
    h('button', { class: 'btn small' + (S.pickMode === 'rot-axis' ? ' on' : ''), id: 'rot-axis-pick', title: 'Eine Fläche anklicken: Planfläche → wird die rechte Stirnseite (zum freien Ende). Zylinder, Zapfen oder Bohrung → seine Achse wird die Drehachse, das Teil liegt mittig darauf.', onclick: () => startRotPick('axis') }, '◧ Achse an Fläche')));
  // Drehung um die Drehachse: was bei A0 oben liegt
  g.append(field({ key: 'angle', label: 'Drehung um die Drehachse', type: 'num', unit: '°', step: 15, img: 'rotAxis', tip: 'Teil um die Drehachse drehen: legt fest, welche Seite bei A0 oben (zur Spindel) liegt. Wichtig für Schruppen 3+1 (die Seiten beginnen bei A0) und wenn eine Fläche genau von oben gefräst werden soll. Beim Einspannen egal – die Maschine dreht A selbst. Mit „Außermittig“ zusammen: Erst wird gedreht, dann verschoben (Außermittig zählt in der Lage bei A0).' }, { angle: +r.angle || 0 }, (k, v) => ch('angle', cleanAng(v))));
  g.append(h('div', { class: 'btnrow' },
    h('button', { class: 'btn small', title: 'Teil um 90° um die Drehachse drehen', onclick: () => ch('angle', cleanAng((+r.angle || 0) + 90)) }, '⟲ 90°'),
    h('button', { class: 'btn small', title: 'Teil um −90° um die Drehachse drehen', onclick: () => ch('angle', cleanAng((+r.angle || 0) - 90)) }, '⟳ 90°'),
    h('button', { class: 'btn small' + (S.pickMode === 'rot-up' ? ' on' : ''), id: 'rot-up-pick', title: 'Eine Fläche anklicken – das Teil wird um die Drehachse gedreht, bis sie bei A0 nach oben zur Spindel zeigt', onclick: () => startRotPick('up') }, '◩ Fläche nach oben (A0)')));
  // außermittig (z. B. Exzenter, Hubzapfen) – Mitte quer zur Achse
  if (Array.isArray(r.center)) g.append(h('div', { class: 'note', id: 'rot-center-note' }, tr('Mitte: Achse der angeklickten Fläche (Ø {0} mm) liegt auf der Drehachse.').replace('{0}', fmt(2 * (+r.centerR || 0))),
    ' ', h('button', { class: 'btn small', onclick: () => { delete r.center; delete r.centerR; rotChanged(); } }, 'Mitte zurücksetzen')));
  g.append(field({ key: 'offY', label: 'Außermittig Y', type: 'num', unit: 'mm', step: 0.1, img: 'rotAxis', tip: 'Teil quer zur Drehachse verschieben (bei A0 nach hinten = plus). Normal 0: die Mitte des Teils liegt auf der Achse. Für außermittige Teile (Exzenter, Hubzapfen einer Kurbelwelle), die aus dem Rundmaterial herausgefräst werden. Das Teil muss im Rundmaterial bleiben.' }, { offY: +r.offY || 0 }, ch));
  g.append(field({ key: 'offZ', label: 'Außermittig Z', type: 'num', unit: 'mm', step: 0.1, img: 'rotAxis', tip: 'Teil quer zur Drehachse verschieben (bei A0 nach oben = plus). Normal 0. Siehe „Außermittig Y“.' }, { offZ: +r.offZ || 0 }, ch));
  const changed = r.axis === 'dir' || Array.isArray(r.center) || +r.angle || +r.offY || +r.offZ || r.flip;
  if (changed) g.append(h('div', { class: 'btnrow' }, h('button', { class: 'btn small', id: 'rot-place-reset', title: 'Achse wieder vorschlagen lassen, nicht umgedreht, nicht gedreht, mittig', onclick: () => {
    const m = p.model, sug = defaultRotary(transformMesh(m.orig, { rx: 0, ry: 0, rz: 0, scale: m.scale || 1 }));
    Object.assign(r, { axis: sug.axis, flip: false, angle: 0, offY: 0, offZ: 0 }); delete r.dir; delete r.center; delete r.centerR; rotChanged();
  } }, 'Zurücksetzen')));
  return g;
}
// Fläche anklicken (4-Achs): 'axis' = Drehachse an der Fläche ausrichten, 'up' = Fläche zeigt bei A0 nach oben
function startRotPick(kind) {
  const mode = 'rot-' + kind;
  if (S.pickMode === mode) { endPick(); renderProps(); return; }
  endPick(); toggleMeasure(false);
  S.pickMode = mode;
  const hint = $('#hint');
  hint.innerHTML = ''; hint.append(tr(kind === 'axis' ? 'Fläche anklicken: Planfläche wird rechte Stirnseite, Zylinder oder Bohrung gibt die Drehachse.' : 'Fläche anklicken, die bei A0 nach oben zur Spindel zeigen soll.'), h('button', { class: 'btn small', onclick: () => { endPick(); renderProps(); } }, 'Abbrechen'));
  hint.classList.add('on');
  viewer.setMode('faces', { onFace: (f) => { endPick(); if (kind === 'axis') rotAxisFromFace(f); else rotUpFromFace(f); renderProps(); }, onCancel: () => { endPick(); renderProps(); } });
  renderProps();
}
// Dreiecke einer angeklickten Fläche aus einem Netz (9 Werte je Dreieck)
function groupTris(pos, groups, f) {
  const out = [];
  for (let t = 0; t < pos.length / 9; t++) if (groups ? groups[t] === f.group : t === f.tri) for (let k = 0; k < 9; k++) out.push(pos[t * 9 + k]);
  return Float32Array.from(out);
}
function rotUpFromFace(f) {
  const r = S.project.rotary, P = viewer.modelPos; if (!P) return;
  // Normale im angezeigten Teil (liegt schon auf der Achse, mit der jetzigen Drehung)
  const T = groupTris(P, S.project.model.origGroups, f); let ny = 0, nz = 0, nn = 0;
  for (let o = 0; o + 8 < T.length; o += 9) {
    const ux = T[o + 3] - T[o], uy = T[o + 4] - T[o + 1], uz = T[o + 5] - T[o + 2], vx = T[o + 6] - T[o], vy = T[o + 7] - T[o + 1], vz = T[o + 8] - T[o + 2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]; ny += n[1]; nz += n[2]; nn += Math.hypot(n[0], n[1], n[2]);
  }
  if (!nn || Math.hypot(ny, nz) < 0.2 * nn) { toast('Diese Fläche zeigt entlang der Drehachse (Stirnseite) oder ringsum – sie kann nicht nach oben gedreht werden.', 'warn', 7000); return; }
  r.angle = cleanAng((+r.angle || 0) + Math.atan2(ny, nz) * 180 / Math.PI);
  rotChanged();
}
function rotAxisFromFace(f) {
  const p = S.project, r = p.rotary, m = p.model;
  const pos = transformMesh(m.orig, { rx: 0, ry: 0, rz: 0, scale: m.scale || 1 });
  const fa = faceAxis(groupTris(pos, m.origGroups, f));
  if (!fa) return;
  let d = fa.dir;
  if (fa.kind === 'round') {
    // gleiche Richtung wie bisher (sonst spränge das Teil herum)
    const X = axisBasis(r.axis, r.dir)[0].map(v => r.flip ? -v : v);
    if (d[0] * X[0] + d[1] * X[1] + d[2] * X[2] < 0) d = d.map(v => -v);
  }
  // fast genau eine Achse der Datei: die nehmen (übersichtlicher), sonst frei
  const k = [0, 1, 2].find(i => Math.abs(d[i]) > 0.99999);
  if (k !== undefined) { r.axis = 'xyz'[k]; r.flip = d[k] < 0; delete r.dir; }
  else { r.axis = 'dir'; r.dir = d.map(v => Math.round(v * 1e9) / 1e9); r.flip = false; }
  delete r.center; delete r.centerR;
  if (fa.kind === 'round') {
    // Mitte: Kreis durch die Punkte der Fläche quer zur neuen Achse (ohne Umdrehen gerechnet, siehe placeOnAxis)
    const [, by, bz] = axisBasis(r.axis, r.dir), T = groupTris(pos, m.origGroups, f), pts = [];
    for (let i = 0; i < T.length; i += 3) pts.push([by[0] * T[i] + by[1] * T[i + 1] + by[2] * T[i + 2], bz[0] * T[i] + bz[1] * T[i + 1] + bz[2] * T[i + 2]]);
    const c = fitCircle2(pts);
    if (c && c.r > 0.05) { r.center = c.c.map(v => Math.round(v * 1e5) / 1e5); r.centerR = Math.round(c.r * 1e4) / 1e4; }
    toast(c ? tr('Drehachse = Achse der Fläche (Ø {0} mm), das Teil liegt mittig darauf.').replace('{0}', fmt(2 * c.r)) : tr('Drehachse = Achse der Fläche.'), 'ok', 6000);
  } else toast('Die Fläche ist jetzt die rechte Stirnseite (zum freien Ende).', 'ok', 6000);
  rotChanged();
}
// 4-Achs-Einrichtung: Rundmaterial, Futter, Spannmutter
function rotaryGroup(p) {
  const r = p.rotary, inf = S.rotInfo;
  const g = h('div', { class: 'grp', id: 'rot-grp' }, h('div', { class: 'gt' }, 'Drehachse und Rohteil'));
  const ch = (k, v) => { setKey(r, k, v); rotChanged(); };
  g.append(field({ key: 'diameter', label: 'Rundmaterial Ø', type: 'num', unit: 'mm', step: 1, min: 1, img: 'rotStock', tip: 'Durchmesser des Rundmaterials im Futter.' }, r, ch));
  g.append(field({ key: 'stockRight', label: 'Zugabe rechts', type: 'num', unit: 'mm', step: 0.1, min: 0, img: 'rotStock', tip: 'So viel Material steht rechts über das Teil hinaus (freies Ende). X0 liegt auf der rechten Stirnseite des Rohteils.' }, r, ch));
  g.append(field({ key: 'stockLeft', label: 'Abstand Teil – Futter', type: 'num', unit: 'mm', step: 0.5, min: 1, img: 'rotStock', tip: 'So viel Rundmaterial liegt frei zwischen Teil und Futterbacken. Dort wird am Ende abgestochen – der Fräser samt Spannmutter braucht Platz (mindestens Fräser-Ø + Zugabe, besser 8–12 mm).' }, r, ch));
  g.append(field({ key: 'chuckD', label: 'Futter Ø (mit Backen)', type: 'num', unit: 'mm', step: 1, min: 10, adv: false, img: 'rotStock', tip: 'Außendurchmesser von Futter und Backen. Kein Teil des Werkzeugs darf links über die Futterseite tiefer kommen. Am eigenen Futter nachmessen.' }, r, ch));
  g.append(field({ key: 'holderD', label: 'Spannmutter Ø', type: 'num', unit: 'mm', step: 0.5, min: 3, tip: 'Durchmesser der Spannzangenmutter (Carvera Air: ER11, Ø 16 mm). Sie darf nie ins Material fahren – mit der Ausspannlänge des Fräsers (Werkzeugbibliothek) begrenzt sie, wie tief geschnitten werden kann.' }, r, ch));
  g.append(field({ key: 'accuracy', label: 'Rechengenauigkeit Schruppen', type: 'sel', options: [['0.1', 'fein (0,1 mm)'], ['0.2', 'normal (0,2 mm)'], ['0.3', 'schnell (0,3 mm)']], tip: 'Rasterweite für das Schruppen je Seite. Feiner = genauer, aber langsamer.' }, { accuracy: String(r.accuracy || 0.2) }, (k, v) => ch(k, +v)));
  if (inf) g.append(h('div', { class: 'kv' },
    h('span', {}, 'Teil'), h('span', {}, tr('{0} mm lang, Ø {1} mm').replace('{0}', fmt(inf.xPartR - inf.xPartL)).replace('{1}', fmt(2 * inf.rmax))),
    h('span', {}, 'Rohteil'), h('span', {}, tr('Ø {0} × {1} mm frei').replace('{0}', fmt(2 * inf.r0)).replace('{1}', fmt(-inf.x0)))));
  if (inf && 2 * inf.rmax > 2 * inf.r0 + 1e-6) g.append(h('div', { class: 'note warn', id: 'rot-thick' }, tr('Das Teil ist dicker als das Rundmaterial.'), ' ',
    h('button', { class: 'btn small', onclick: () => ch('diameter', Math.ceil(2 * inf.rmax + 0.5)) }, tr('Rundmaterial Ø {0} mm nehmen').replace('{0}', fmt(Math.ceil(2 * inf.rmax + 0.5))))));
  return g;
}
// 4-Achs: Werkstück-Nullpunkt (seit 14.11.2026 eigene Gruppe): Y0/Z0 immer auf der Drehachse, X0 an der rechten
// Stirnseite des Rohteils oder des Teils; X-Versatz der Maschine
export function rotOriginX(p = S.project) { return p?.rotary?.x0 === 'part' && S.rotInfo ? S.rotInfo.xPartR : 0; }
function rotOriginGroup(p) {
  const r = p.rotary;
  const g = h('div', { class: 'grp', id: 'rotorigin-grp' }, h('div', { class: 'gt' }, 'Werkstück-Nullpunkt (G54)'));
  g.append(field({ key: 'x0', label: 'X0 an', type: 'sel', img: 'rotStock', options: [['stock', 'rechter Stirnseite des Rohteils'], ['part', 'rechter Stirnseite des Teils']], tip: 'Wo X0 liegt. Rohteil: die Stirnseite des Rundmaterials antasten (üblich, die Fläche ist da, bevor gefräst wird). Teil: X0 liegt um „Zugabe rechts“ weiter links, auf der fertigen Stirnseite – praktisch, wenn die Stirnseite schon fertig ist (zweite Aufspannung) oder die Längenmaße vom Teil aus zählen sollen. Y0 und Z0 sind immer die Mitte der Drehachse.' },
    { x0: r.x0 === 'part' ? 'part' : 'stock' }, (k, v) => { r.x0 = v; markDirty(); viewer.setOrigin([rotOriginX(p), 0, 0], Math.max(6, Math.min(25, (S.rotInfo?.r0 || 20) * 0.5))); renderProps(); }));
  // X-Versatz der Maschine (Carvera Air: X0 der Drehachse 0,52 mm daneben, 13.11.2026). Gespeichert wie bisher bei der
  // Maschine im Projekt (p.post.props[Maschine].rotXOffset) – der Postprozessor liest ihn dort; seit 14.11.2026 hier statt im NC-Fenster.
  const post = S.posts.find(x => x.id === p.post?.id) || S.posts[0];
  const pdef = post?.props?.find(q => q.id === 'rotXOffset');
  if (pdef) {
    const pp = ((p.post.props = p.post.props || {})[post.id] = p.post.props[post.id] || {});
    g.append(field({ key: 'rotXOffset', label: 'X-Versatz der Maschine', type: 'num', unit: 'mm', step: 0.01, min: -5, max: 5, img: 'rotStock', tip: 'Um so viel werden alle X-Werte im 4-Achs-Programm verschoben – positiv = zum freien Ende hin. Die Carvera Air setzt X0 der Drehachse erfahrungsgemäß 0,52 mm zu weit links (das Teil wird so viel länger), darum steht hier 0,52 vor. Stimmt die Länge deines Teils, auf 0 setzen. Gilt für die gewählte Maschine (NC-Code → Maschine) und wird mit dem Projekt gespeichert. Dauerhaft lässt sich das auch in der Maschine ändern (Carvera: rotation_offset_x).' },
      { rotXOffset: pp.rotXOffset !== undefined ? pp.rotXOffset : pdef.default }, (k, v) => { pp.rotXOffset = v; markDirty(); }));
  }
  g.append(h('div', { class: 'note' }, r.x0 === 'part' ? tr('Nullpunkt: X0 = rechte Stirnseite des Teils ({0} mm links der Rohteil-Stirnseite), Y0 und Z0 = Mitte der Drehachse. An der Maschine: A-Achse einrichten (Mitte antasten), X an der Stirnseite antasten.').replace('{0}', fmt(-rotOriginX(p)))
    : 'Nullpunkt: X0 = rechte Stirnseite des Rohteils, Y0 und Z0 = Mitte der Drehachse. An der Maschine: A-Achse einrichten (Mitte antasten), X an der Stirnseite antasten.'));
  return g;
}

// Werkstück-Nullpunkt: am Rohteil (9 Punkte, oben/unten, Abstand von der Kante), am Modell (antippen: Ecke, Kante,
// Kreismitte), Modell unten Mitte oder Nullpunkt der 3D-Datei
function originGroup(p, st) {
  const g3 = h('div', { class: 'grp', id: 'origin-grp' }, h('div', { class: 'gt' }, 'Werkstück-Nullpunkt (G54)'));
  if (!p.originEdge) p.originEdge = [0, 0, 0];
  // Aufspannung 2 … mit Negativ-Aufnahme: deren Nullpunkt übernehmen (Aufnahme bleibt gespannt, kein neues Antasten)
  if (p.sides && p.side > 0 && p.nest && !S.nestOn && !rotOn(p)) {
    g3.append(field({ key: 'originNest', label: 'Nullpunkt der Aufnahme', type: 'bool', tip: 'An: Das Teil liegt gewendet in der Negativ-Aufnahme, die seit dem Fräsen noch gespannt ist. Dann gilt ihr Nullpunkt weiter – Frezari rechnet aus, wo das Teil in der Tasche liegt. Kein neues Antasten, genauer und schneller. Aus: eigenen Nullpunkt am Teil antasten (wie sonst).' }, { originNest: !!p.originNest }, (k, v) => { p.originNest = !!v; originChanged(); }));
    if (p.originNest) {
      const r = nestOriginFor();
      if (r.ok) {
        g3.append(h('div', { class: 'note', id: 'origin-nest-ok' }, tr('Gleicher Nullpunkt wie die Negativ-Aufnahme ({0}). Aufnahme nicht umspannen, Teil bis zum Boden in die Tasche legen – kein neues Antasten nötig.').replace('{0}', r.label)));
        if (st) g3.append(h('div', { class: 'note' }, `${tr('Lage zum Rohteil vorne links oben')}: X ${fmt(r.q[0] - st.xmin)} · Y ${fmt(r.q[1] - st.ymin)} · Z ${fmt(r.q[2] - st.zmax)} mm`));
        return g3;
      }
      g3.append(h('div', { class: 'note warn', id: 'origin-nest-err' }, r.err + ' ' + tr('Bis dahin gilt der Nullpunkt unten.')));
    }
  }
  const kind = originKind(p.origin);
  const kindO = { kind };
  g3.append(field({ key: 'kind', label: 'Nullpunkt am', type: 'sel', options: ORIGIN_KINDS, tip: 'Woran du an der Maschine den Nullpunkt antastest: an einer Ecke, Kante oder der Mitte des Rohteils, an einem Punkt des Modells (z. B. Mitte einer Bohrung oder eines Zapfens, eine Ecke) – oder am Nullpunkt aus der 3D-Datei.' }, kindO, (k, v) => {
    if (v === kind) return;
    if (v === 'stock') p.origin = 'top-fl';
    else if (v === 'pick') { p.origin = 'pick'; if (!p.originPick) { originChanged(); startOriginPick(); return; } }
    else if (v === 'stockpick') { p.origin = 'stockpick'; p.originEdge = [0, 0, 0]; if (!p.originStock) { originChanged(); startStockPick(); return; } }
    else p.origin = v;
    p.originEdge = [0, 0, 0];
    originChanged();
  }));
  const e = p.originEdge;
  if (kind === 'stock') {
    const [zs, a] = p.origin.split('-');
    g3.append(helpOn(h('div', { class: 'fld' }, h('label', {}, 'Punkt (von oben)'), h('div', { class: 'ogwrap' }, originGrid(a, (na) => { p.origin = zs + '-' + na; originChanged(); }), h('span', { class: 'ogname' }, tr(ANCHOR_NAMES[a])))), 'Punkt (von oben)', GRID_TIP));
    g3.append(field({ key: 'z', label: 'Z0 an der', type: 'sel', options: [['top', 'Oberseite Rohteil'], ['bottom', 'Unterseite Rohteil']], tip: 'Oberseite: Fräser auf dem Rohteil antasten (üblich bei der Carvera). Unterseite: Z0 auf dem Tisch bzw. der Auflage.' }, { z: zs }, (k, v) => { p.origin = v + '-' + a; originChanged(); }));
    const lab = offsetLabels(a, zs), eo = { x: e[0], y: e[1], z: e[2] };
    const chE = (k, v) => { e[{ x: 0, y: 1, z: 2 }[k]] = v; originChanged(); };
    g3.append(field({ key: 'x', label: lab.x, type: 'num', unit: 'mm', step: 0.5, tip: OFFSET_TIP }, eo, chE), field({ key: 'y', label: lab.y, type: 'num', unit: 'mm', step: 0.5, tip: OFFSET_TIP }, eo, chE), field({ key: 'z', label: lab.z, type: 'num', unit: 'mm', step: 0.5, tip: OFFSET_TIP }, eo, chE));
    if (st && st.type.startsWith('cyl') && a !== 'c') g3.append(h('div', { class: 'note' }, 'Rundmaterial: Ecken und Kanten gelten für das Rechteck um den Zylinder.'));
    else if (st && st.type === 'solid' && a !== 'c') g3.append(h('div', { class: 'note' }, 'Gedrehtes Rohteil: Ecken und Kanten gelten für den Quader drumherum (von oben gesehen).'));
  } else {
    if (kind === 'stockpick') {
      const ps = p.originStock;
      g3.append(h('div', { class: 'btnrow' }, h('button', { class: 'btn small' + (S.pickMode === 'stockorigin' ? ' on' : ''), id: 'origin-stock-pick', title: 'Punkt am Rohteil anklicken – rastet an Ecken, Kantenmitten, Flächenmitten und Kreismitten ein (Umschalt: freier Punkt auf der Fläche)', onclick: () => startStockPick() }, S.pickMode === 'stockorigin' ? '✓ Punkt anklicken …' : ps ? '◎ Anderen Punkt antippen' : '◎ Punkt am Rohteil antippen')));
      if (ps) g3.append(h('div', { class: 'kv' }, h('span', {}, 'Angetippt'), h('span', {}, tr(ps.kind))));
      else g3.append(h('div', { class: 'note' }, 'Noch kein Punkt angetippt.'));
    }
    if (kind === 'pick') {
      const pk = p.originPick;
      g3.append(h('div', { class: 'btnrow' }, h('button', { class: 'btn small' + (S.pickMode === 'origin' ? ' on' : ''), id: 'origin-pick', title: 'Punkt am Modell anklicken – rastet an Ecken, Kantenmitten und Kreismitten (Bohrung, Zapfen) ein, von jeder Seite. Oder zwei Kanten nacheinander anklicken: ihr Schnittpunkt wird der Nullpunkt.', onclick: () => startOriginPick() }, S.pickMode === 'origin' ? '✓ Punkt anklicken …' : pk ? '◎ Anderen Punkt antippen' : '◎ Punkt am Modell antippen')));
      if (pk) {
        const w = modelToWorld(pk.p);
        g3.append(h('div', { class: 'kv' }, h('span', {}, 'Angetippt'), h('span', {}, `${tr(pk.kind)}${pk.r ? ' Ø ' + fmt(2 * pk.r, 3) + ' mm' : ''}`)));
        g3.append(field({ key: 'originPickZ', label: 'Z0', type: 'sel', options: [['pick', 'vom angetippten Punkt'], ['top', 'Oberseite Rohteil'], ['bottom', 'Unterseite Rohteil']], tip: 'Höhe des Nullpunkts. „Vom angetippten Punkt“: bei einer Kreismitte die obere Kante der Bohrung bzw. des Zapfens. Oft wird X/Y an der Bohrung angetastet und Z auf der Oberseite des Rohteils.' }, p, (k, v) => { p.originPickZ = v; originChanged(); }));
        void w;
      } else g3.append(h('div', { class: 'note' }, 'Noch kein Punkt angetippt.'));
    }
    const eo = { x: e[0], y: e[1], z: e[2] };
    const chE = (k, v) => { e[{ x: 0, y: 1, z: 2 }[k]] = v; originChanged(); };
    const tipV = 'Nullpunkt um so viel verschieben (+ = nach rechts, hinten bzw. oben).';
    g3.append(field({ key: 'x', label: 'Versatz X', type: 'num', unit: 'mm', step: 0.5, tip: tipV }, eo, chE), field({ key: 'y', label: 'Versatz Y', type: 'num', unit: 'mm', step: 0.5, tip: tipV }, eo, chE), field({ key: 'z', label: 'Versatz Z', type: 'num', unit: 'mm', step: 0.5, tip: tipV }, eo, chE));
  }
  // wo liegt der Nullpunkt: Lage zum Rohteil
  if (st) {
    const o = originPoint();
    g3.append(h('div', { class: 'note' }, `${tr('Nullpunkt')}: ${originLabel(p)}. ${tr('Lage zum Rohteil vorne links oben')}: X ${fmt(o[0] - st.xmin)} · Y ${fmt(o[1] - st.ymin)} · Z ${fmt(o[2] - st.zmax)} mm. ${tr('Die Bahnen bleiben gültig – der Nullpunkt wird erst beim G-Code eingerechnet.')}`));
  }
  return g3;
}
// erkannter Kreis/Bogen bzw. gerundete Ecke für die Anzeige beim Antippen (dicke grüne Linie + Beschriftung)
function snapRing(snap) {
  if (snap?.snapCircle) { const c = snap.snapCircle; return Object.assign({}, c, { label: `${tr(snap.kind)} Ø${fmt(2 * c.r, 2)} mm` }); }
  if (snap?.snapCorner) { const c = snap.snapCorner; return Object.assign({}, c, { corner: [c.x, c.y], label: `${tr('Ecke (verlängert)')} · R${fmt(c.r, 2)}` }); }
  return null;
}
// Fangpunkte am Rohteil (relativ 0 … 1 im Quader drumherum): Quader – Ecken, Kantenmitten, Flächenmitten; Rundmaterial –
// Kreismitten der Stirnseiten und Randpunkte (vorne, hinten, links, rechts bzw. oben, unten); gedreht – Hüllquader
export function stockSnapPts(st = stockBox()) {
  if (!st) return [];
  const out = [], P = (u, v, w, kind) => out.push({ rel: [u, v, w], kind, p: [st.xmin + u * (st.xmax - st.xmin), st.ymin + v * (st.ymax - st.ymin), st.zmin + w * (st.zmax - st.zmin)] });
  const H = [0, 0.5, 1], quad = [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]];
  if (st.type === 'cyl') { for (const w of [0, 1]) P(0.5, 0.5, w, 'Kreismitte'); for (const w of H) for (const [u, v] of quad) P(u, v, w, 'Randpunkt'); }
  else if (st.type === 'cylx') { for (const u of [0, 1]) P(u, 0.5, 0.5, 'Kreismitte'); for (const u of H) for (const [v, w] of quad) P(u, v, w, 'Randpunkt'); }
  else if (st.type === 'cyly') { for (const v of [0, 1]) P(0.5, v, 0.5, 'Kreismitte'); for (const v of H) for (const [u, w] of quad) P(u, v, w, 'Randpunkt'); }
  else for (const u of H) for (const v of H) for (const w of H) {
    const m = (u === 0.5) + (v === 0.5) + (w === 0.5);
    if (m < 3) P(u, v, w, ['Ecke', 'Kantenmitte', 'Flächenmitte'][m]);
  }
  return out;
}
function startStockPick() {
  if (S.pickMode === 'stockorigin') { endPick(); viewer.setMeasure([], null); renderProps(); return; }
  endPick(); toggleMeasure(false);
  const st = stockBox(); if (!st) return;
  S.pickMode = 'stockorigin';
  const hint = $('#hint');
  const stop = () => { endPick(); viewer.setMeasure([], null); renderProps(); };
  const what = h('b', {}, '');
  hint.innerHTML = ''; hint.append('Nullpunkt am Rohteil anklicken. Rastet an Ecken, Kantenmitten, Flächenmitten und Kreismitten ein. Umschalt halten: freier Punkt auf der Fläche. ', what, ' ', h('button', { class: 'btn small', onclick: stop }, 'Abbrechen'));
  hint.classList.add('on');
  const pts = stockSnapPts(st), hints = pts.map(q => q.p);
  viewer.setMode('measure', {
    stockOnly: true, snapPts: pts,
    onHover: (snap) => { viewer.setMeasure([], snap ? snap.p : null, null, hints); what.textContent = snap ? '→ ' + tr(snap.kind) : ''; },
    onPick: (snap) => {
      if (!snap) return;
      const p = S.project, b = stockBox(), sz = (a, c) => Math.max(1e-9, c - a);
      const rel = snap.rel || [(snap.p.x - b.xmin) / sz(b.xmin, b.xmax), (snap.p.y - b.ymin) / sz(b.ymin, b.ymax), (snap.p.z - b.zmin) / sz(b.zmin, b.zmax)];
      p.originStock = { kind: snap.kind, rel: rel.map(v => Math.round(v * 1e6) / 1e6) };
      p.origin = 'stockpick'; p.originEdge = [0, 0, 0];
      endPick(); viewer.setMeasure([], null);
      originChanged();
      toast(`${tr('Nullpunkt gesetzt')}: ${originLabel(p)}`, 'ok');
    },
    onCancel: stop,
  });
  viewer.setMeasure([], null, null, hints);
  renderProps();
}
function startOriginPick() {
  if (S.pickMode === 'origin') { endPick(); viewer.setMeasure([], null); renderProps(); return; }
  endPick(); toggleMeasure(false);
  S.pickMode = 'origin';
  const hint = $('#hint');
  const stop = () => { endPick(); viewer.setMeasure([], null); renderProps(); };
  const what = h('b', {}, ''), msg = h('span', {}, '');
  // erste angeklickte Kante (Schnittpunkt zweier Kanten), sonst null
  let line1 = null;
  const setMsg = () => { msg.textContent = line1 ? tr('1. Kante gewählt (orange). Jetzt die 2. Kante anklicken – ihr Schnittpunkt wird der Nullpunkt, auch verlängert. Ein Punkt oder eine Ecke geht weiterhin. Esc: Kante abwählen.') + ' ' : tr('Nullpunkt am Modell anklicken. Kreis oder Bogen (Bohrung, Zapfen, Halbkreis) – Rand, Wand oder hinein zeigen – nimmt die Mitte; gerundete Ecke – die verlängerten Kanten (gedachte scharfe Ecke); sonst Ecke, Kantenmitte oder Fläche. Oder zwei Kanten nacheinander anklicken: ihr Schnittpunkt (auch verlängert, z. B. über eine Fase). Geht von jeder Seite. Grün = worauf sich der Punkt bezieht. Umschalt halten: genauer Punkt ohne Einrasten.') + ' '; };
  setMsg();
  hint.innerHTML = ''; hint.append(msg, what, ' ', h('button', { class: 'btn small', onclick: stop }, 'Abbrechen'));
  hint.classList.add('on');
  const asLine = (snap) => snap?.kind === 'Kante' && snap.seg ? { a: snap.seg.slice(0, 3), b: snap.seg.slice(3, 6) } : null;
  const meet = (L) => line1 && L ? lineIntersect(line1.a, line1.b, L.a, L.b) : null;
  const label = (snap) => !snap ? '' : snap.snapCircle ? `${tr(snap.kind)} Ø${fmt(snap.snapCircle.r * 2, 2)} mm` : tr(snap.kind);
  const done = (pick) => {
    const p = S.project;
    p.originPick = pick; p.origin = 'pick'; p.originEdge = [0, 0, 0];
    endPick(); viewer.setMeasure([], null);
    originChanged();
    toast(`${tr('Nullpunkt gesetzt')}: ${originLabel(p)}`, 'ok');
  };
  viewer.setMode('measure', {
    modelOnly: true,
    onHover: (snap) => {
      const L = asLine(snap), lines = line1 ? [{ ...line1, col: 0xffb020 }] : [];
      if (L) lines.push({ ...L, col: 0x40e090 });
      const x = meet(L);
      // mit der 2. Kante: der Schnittpunkt als weißer Punkt
      const pt = x ? snap.p.clone().set(...x.p) : snap ? snap.p : null;
      viewer.setMeasure([], pt, L ? null : snapRing(snap), null, lines);
      what.textContent = !snap ? '' : L ? '→ ' + tr(!line1 ? 'Kante (1. von 2)' : x ? 'Schnittpunkt' : 'parallel – kein Schnittpunkt') : '→ ' + label(snap);
    },
    onPick: (snap) => {
      if (!snap) return;
      const L = asLine(snap);
      if (L && !line1) { line1 = L; setMsg(); viewer.setMeasure([], null, null, null, [{ ...L, col: 0xffb020 }]); return; }
      if (L) {
        const x = meet(L);
        if (!x) { toast(tr('Die beiden Kanten sind parallel und schneiden sich nicht – eine andere Kante anklicken.'), 'warn'); return; }
        if (x.gap > 0.05) toast(tr('Die Kanten liegen nicht in einer Ebene ({0} mm Abstand) – Nullpunkt in der Mitte dazwischen.').replace('{0}', fmt(x.gap, 2)), 'warn');
        done({ kind: 'Schnittpunkt zweier Kanten', p: worldToModel(x.p), r: 0 });
        return;
      }
      // gefangener Kreis: Punkt liegt schon in der Kreisebene (auch an Seitenwänden); sonst Kreis der Fläche – obere Kante
      const sc = snap.snapCircle || (snap.kind === 'Kreismitte' ? snap.circle : null), z = !snap.snapCircle && sc ? sc.zmax : snap.p.z;
      done({ kind: snap.kind, p: worldToModel([snap.p.x, snap.p.y, z]), r: sc ? sc.r : 0 });
    },
    // Esc: erst die gewählte Kante abwählen, dann abbrechen
    onCancel: () => { if (line1) { line1 = null; setMsg(); viewer.setMeasure([], null); } else stop(); },
  });
  renderProps();
}

// --- Operation ---
let footerEl = null;
// Schlichten ohne vorheriges Schruppen: der Schlichtfräser würde im vollen Material fahren
function roughedBefore(op) {
  const ops = S.project.ops, i = ops.indexOf(op);
  return ops.slice(0, i).some(o => o.enabled !== false && ['adaptive', 'pocket', 'rest'].includes(o.type) && o.rough !== false);
}
// 4-Achs: wird vor op geschruppt?
function rotRoughedBefore(op) {
  const ops = S.project.ops, i = ops.indexOf(op);
  return ops.slice(0, i).some(o => o.enabled !== false && ['rotRough', 'rotRoughSim', 'rotAdaptive'].includes(o.type));
}
// 4-Achs Flanken „schon geschruppt“: Aufmaß vom Schruppen, sonst null (Rohteil nach den Operationen davor)
function flankPre(op) {
  const st = op.finishStart || 'auto';
  if (st === 'prev' || (st === 'auto' && rotRoughedBefore(op))) return null;
  return Math.max(0, +op.preAllow || 0);
}
function roughingWarning(op) {
  const ops = S.project.ops, i = ops.indexOf(op);
  if (op.type === 'rotFlank') {
    if (rotRoughedBefore(op) || op.finishStart === 'roughed') return null;
    if (op.finishStart === 'prev') return 'Davor wird nicht geschruppt: Die Flanken fahren im vollen Rohteil, die Spannmutter kommt an Nabe und Spitze nicht hin. Zuerst „Schruppen 3+1“ oder „Adaptiv 4-Achs“ davor anlegen oder „Ausgangszustand: Teil ist schon geschruppt“ wählen.';
    return `Davor wird nicht geschruppt: Die Flanken rechnen mit einem schon geschruppten Teil (Modell + ${fmt(flankPre(op))} mm). Am rohen Teil zuerst „Schruppen 3+1“ oder „Adaptiv 4-Achs“ davor anlegen.`;
  }
  if (op.rough === false) {
    if (op.finishStart === 'prev' && !roughedBefore(op)) return 'Nur Schlichten vom Rohteil der Operationen davor – aber davor wird nicht geschruppt: Zuerst eine Schrupp-Operation (z. B. „Adaptiv“) davor anlegen oder „Ausgangszustand: schon geschruppt“ wählen.';
    return null;
  }
  if (!['parallel', 'waterline'].includes(op.type) || op.restOnly) return null;
  if (ops.slice(0, i).some(o => o.enabled !== false && ['adaptive', 'pocket', 'rest'].includes(o.type))) return null;
  const st = stockBox(), b = modelBox(); if (!st || !b) return null;
  const e = 1;
  if (st.zmax - b.zmax <= e && b.xmin - st.xmin <= e && st.xmax - b.xmax <= e && b.ymin - st.ymin <= e && st.ymax - b.ymax <= e) return null;
  return 'Vorher wird nicht geschruppt: der Schlichtfräser würde im vollen Material fahren. Zuerst „Adaptiv“ oder „3D-Tasche“ davor anlegen.';
}
function setRpmFromVc(op, tool, vc, onChange) {
  const rpm = Math.round(vc * 1000 / (Math.PI * tool.diameter));
  onChange('rpm', rpm);
  if (rpm > 13000) toast(`Drehzahl ${rpm} U/min – die Carvera Air schafft höchstens 13 000 U/min.`, 'warn');
}
function renderOp(el, op) {
  const tool = getTool(op.toolId);
  const titleInp = h('input', { class: 'title', value: op.name, onchange: () => { op.name = titleInp.value || tr(OP_TYPES[op.type].name); markDirty(); refreshTree(); } });
  el.append(h('div', { class: 'ph' }, titleInp,
    h('button', { class: 'btn small', title: 'Operation ein-/ausschalten (wird dann nicht ausgegeben)', onclick: () => toggleOpEnabled(op) }, op.enabled === false ? 'aus' : 'an')));
  const showAdv = S.advanced === true;
  const fieldVisible = (f) => (!f.show || f.show(op)) && (showAdv || !(typeof f.adv === 'function' ? f.adv(op) : f.adv));
  const rotOp = isRotType(op.type);   // 4-Achs: nur Gruppen mit rot, 3-Achs: keine reinen 4-Achs-Gruppen
  const groupVisible = (g) => (rotOp ? !!g.rot : !g.rotOnly) && (!g.show || g.show(op)) && (g.special || (g.fields || []).some(fieldVisible));
  el.append(h('div', { class: 'modebar' },
    h('span', { class: 'mlbl' }, op.name !== tr(OP_TYPES[op.type].name) ? OP_TYPES[op.type].name : 'Einstellungen'),
    h('div', { class: 'seg' },
      h('button', { class: showAdv ? '' : 'on', title: 'Nur die wichtigsten Einstellungen', onclick: () => { S.advanced = false; renderProps(); } }, 'Einfach'),
      h('button', { class: showAdv ? 'on' : '', title: 'Alle Einstellungen (Experten)', onclick: () => { S.advanced = true; renderProps(); } }, 'Alle')),
    h('button', { class: 'btn small gbtn' + (guideActive(op) ? ' on' : ''), title: 'Geführte Einstellung: Schritt für Schritt durch die wichtigsten Einstellungen', onclick: () => { if (guideActive(op)) guideStop(); else guideStart(op, true); renderProps(); } }, 'Geführt')));
  guideTab(op, S);
  const tabs = h('div', { class: 'tabs' });
  if (!OP_TABS.find(t => t.id === S.tab && t.groups.some(groupVisible))) S.tab = rotOp ? 'rot' : 'tool';
  for (const t of OP_TABS) {
    const visibleGroups = t.groups.filter(groupVisible);
    if (!visibleGroups.length) continue;
    tabs.append(h('div', { class: 'tab' + (S.tab === t.id ? ' on' : ''), 'data-tab': t.id, title: t.name, onclick: () => { S.tab = t.id; renderProps(); } }, t.name));
  }
  el.append(tabs);
  const body = h('div', { class: 'pbody' });
  el.append(body);
  const tab = OP_TABS.find(t => t.id === S.tab) || OP_TABS[0];
  const rw = roughingWarning(op);
  if (rw && (S.tab === 'tool' || (rotOp && S.tab === 'rot'))) body.append(h('div', { class: 'note warn', style: 'margin:8px 10px 0' }, rw));
  // negatives Aufmaß nach dem Schlichten: Teil wird kleiner als das Modell – oft verwechselt mit dem Rohmaterial davor
  const negA = Math.min(+op.finishStockRadial || 0, +op.finishStockAxial || 0);
  if (S.tab === 'finish' && op.finish && negA < -0.1) body.append(h('div', { class: 'note warn', id: 'neg-allow', style: 'margin:8px 10px 0' }, tr('Aufmaß nach dem Schlichten ist negativ ({0} mm): Wände bzw. Böden werden so viel tiefer als das 3D-Modell gefräst – das Teil wird kleiner. Steht noch Rohmaterial auf dem Modell, das bei „Rohmaterial am Modell“ eintragen und das Aufmaß hier auf 0 lassen.').replace('{0}', fmt(negA))));
  const onChange = (k, v) => {
    const prevBM = op.bottomMode, prevTM = op.topMode, prevRegSel = regSelOf(op), prevTool = op.toolId;
    setKey(op, k, v);
    if (k === 'toolId') {
      // Schlichten lief mit demselben Fräser wie das Schruppen: es folgt dem neuen Fräser (sonst blieb der alte als
      // eigener Schlichtfräser stehen – z. B. Aufnahme mit Ø1 geschruppt, mit Ø3,175 geschlichtet, Werkzeugwechsel)
      if (op.finishToolId && op.finishToolId === prevTool) op.finishToolId = '';
      const t = getTool(v);
      const mem = memFor(op.type, t);
      if (t && mem) { memApply(op, mem, TOOL_KEYS.concat(op.finishToolId ? [] : ['finishRpm', 'finishFeed', 'finishPlunge', 'finishRampFeed'])); applyToolCut(op); }   // gemerkte Werte für diesen Fräser, Schnittwerte aus dem Preset
      else if (t) { const c = suggestCutting(t, S.project.material), pc = toolCutP(t) || { rpm: t.rpm || c.rpm, feed: t.feed || c.feed, plunge: t.plunge || c.plunge, ramp: t.ramp || c.ramp }; Object.assign(op, { rpm: pc.rpm, feed: pc.feed, plunge: pc.plunge, rampFeed: pc.ramp }); op.linkFeed = linkFeedFor(op.feed); if (op.type === 'adaptive' || op.type === 'rest') { op.optimalLoad = c.optimalLoad; op.stepdown = c.stepdown; op.helixDiameter = Math.round(t.diameter * 0.9 * 100) / 100; op.helixMinDiameter = Math.round(t.diameter * 0.2 * 100) / 100; } if (!op.finishToolId) setFinishCutting(op); }
    }
    if (k === 'finishToolId') setFinishCutting(op);
    if (k === 'toolId' || k === 'finishToolId' || k === 'finish') setTimeout(nestToolCheck, 0);
    if (op.type === 'chamfer') {
      if (k === 'chamferAngle') op.angleFromTool = false;
      const cone = coneOf(getTool(op.toolId));
      if ((k === 'toolId' || (k === 'angleFromTool' && v)) && op.angleFromTool !== false && cone) op.chamferAngle = cone.half;
    }
    // Bereich von Hand: mit dem bisherigen (automatischen) Bereich vorbelegen
    if (k === 'regionAuto' && v === false && S.rotInfo) { op.xFrom = Math.round((S.rotInfo.xPartL - (+op.leftKeep || 0)) * 10) / 10; op.xTo = 0; }
    // 4-Achs-Bereich: „Werte“ mit dem bisher gewählten Bereich vorbelegen; regionAuto für ältere Programmteile mitführen
    if (k === 'regSel') {
      op.regionAuto = v === 'auto';
      if (v === 'manual' && S.rotInfo) {
        const inf = S.rotInfo, prev = regionRange({ xPartR: inf.xPartR, pos: viewer.modelPos }, Object.assign({}, op, { regSel: prevRegSel }));
        const L = prev.ok && isFinite(prev.xB) ? prev.xB : inf.xPartL - (+op.leftKeep || 0), R = prev.ok && isFinite(prev.xA) ? prev.xA : 0;
        op.xFrom = Math.round(L * 10) / 10; op.xTo = Math.round(R * 10) / 10;
      }
      if (S.pickMode && S.pickMode.startsWith('reg-')) endPick();
    }
    if (k === 'depthBy' && v === 'dia' && !(+op.minDia > 0) && S.rotInfo) op.minDia = Math.round(Math.max(0, 2 * S.rotInfo.r0 - 2 * (+op.maxDepth || 0)) * 10) / 10;
    // Tiefe ab Oberkante: mit der bisherigen Unterkante vorbelegen
    if (k === 'bottomMode' && (v === 'stockTop' || v === 'modelTop')) {
      const mb = modelBox(), sb = stockBox();
      if (mb && sb) {
        const z = prevBM === 'value' ? +op.bottom : prevBM === 'stock' ? sb.zmin : prevBM === 'stockTop' ? sb.zmax - (+op.bottomDepth || 0) : prevBM === 'modelTop' ? mb.zmax - (+op.bottomDepth || 0) : mb.zmin;
        op.bottomDepth = Math.max(0, Math.round(((v === 'stockTop' ? sb.zmax : mb.zmax) - z) * 1000) / 1000);
      }
    }
    if (k === 'topMode' && (v === 'stockTop' || v === 'modelTop')) {
      const mb = modelBox(), sb = stockBox();
      if (mb && sb) {
        const z = prevTM === 'value' ? +op.top : prevTM === 'model' ? mb.zmax : prevTM === 'stockTop' ? sb.zmax - (+op.topDepth || 0) : prevTM === 'modelTop' ? mb.zmax - (+op.topDepth || 0) : sb.zmax;
        op.topDepth = Math.max(0, Math.round(((v === 'stockTop' ? sb.zmax : mb.zmax) - z) * 1000) / 1000);
      }
    }
    // Tiefe je Seite: beim Einschalten mit 20 mm vorbelegen
    if ((k === 'boundary.innerLimit' || k === 'boundary.outerLimit') && v && op.boundary[k.slice(9).replace('Limit', 'Depth')] == null) op.boundary[k.slice(9).replace('Limit', 'Depth')] = 20;
    if (k === 'body') { op.body = v || null; drawHold(); }
    // Gewinde 4-Achs: zum Verfahren passenden Fräser wählen (quer: Gewindefräser, auf der Drehachse: V-Fräser)
    if (k === 'thrMethod') {
      const cur = getTool(op.toolId), want = v === 'radial' ? ['thread'] : ['vbit', 'chamfer'];
      if (!cur || (v === 'radial') !== (cur.type === 'thread')) {
        const alt = S.library.filter(x => want.includes(x.type)).sort((a, b) => v === 'radial' ? a.diameter - b.diameter : Math.abs((+a.angle || 0) - 60) - Math.abs((+b.angle || 0) - 60))[0];
        if (alt) { op.toolId = alt.id; applyToolCut(op); toast(tr('Werkzeug T{0} {1} gewählt – im Reiter „Werkzeug“ änderbar.').replace('{0}', alt.number).replace('{1}', tr(alt.name)), 'ok', 6000); }
        else if (v === 'radial') toast('Kein Gewindefräser in der Bibliothek – unter „Werkzeuge“ anlegen.', 'warn', 8000);
      }
      if (S.pickMode && S.pickMode.startsWith('thr-')) endPick();
    }
    if (k === 'threadPreset' && v !== 'custom') { const pr = METRIC_COARSE.find(([D]) => String(D) === v); if (pr) { op.threadDiameter = pr[0]; op.pitch = pr[1]; } }
    // Anbohren: mit einem Bohrer gewählt → erster Fasen-/V-Fräser/NC-Anbohrer der Bibliothek (13.11.2026)
    if (k === 'cycle' && v === 'spot') {
      const t = getTool(op.toolId);
      if (t && t.type === 'drill') {
        const alt = S.library.find(x => x.type === 'chamfer') || S.library.find(x => x.type === 'vbit') || S.library.find(x => x.type === 'spot');
        if (alt) { op.toolId = alt.id; applyToolCut(op); toast(`Anbohren: Werkzeug T${alt.number} ${alt.name} gewählt – im Reiter „Werkzeug“ änderbar.`, 'ok', 6000); }
      }
    }
    bumpOp(op);
    const needRerender = ['rough', 'finish', 'finishStart', 'finishRamp', 'finishToolId', 'finishWalls', 'finishFloors', 'finishSlopes', 'toolId', 'rpm', 'topMode', 'bottomMode', 'ignoreHoles', 'finishIgnoreHoles', 'restOnly', 'boundary.containment', 'boundary.innerLimit', 'boundary.outerLimit', 'threadPreset', 'cycle', 'spotMode', 'depthMode', 'lengthMode', 'entry', 'tabs', 'side', 'cutThrough', 'passes', 'liftLimit', 'liftMax', 'retract', 'clearance', 'flankAuto', 'regionAuto', 'depthLimit', 'holdWeb', 'holdSide', 'pattern', 'angleFromTool', 'chamferAngle', 'chamferDepth', 'tipOffset', 'depthPasses', 'entry', 'edgeKind', 'facePattern', 'pocketPattern', 'parPattern', 'scallopHeight', 'multiDepth', 'finishPass', 'shallowFill', 'minSlope', 'centerMode', 'finishPass', 'contourFrom', 'ignoreStock', 'finishSteepOnly'].includes(k)
      || op.type === 'rotThread'   // Gewinde 4-Achs: Felder und Übersicht hängen von fast jeder Einstellung ab
      || k === 'mhOpen'   // Bohrung von Hand: Felder ein-/ausklappen
      || ['feed', 'plunge', 'rampFeed'].includes(k)   // Schnittwerte: Knopf „Im Preset speichern“ ein/aus
      || (REGION_TYPES.includes(op.type) && ['regSel', 'regSide', 'regLenMode', 'regLen', 'regAddR', 'regAddL', 'xFrom', 'xTo', 'depthBy', 'regContain'].includes(k));   // Bereich: Ergebniszeile neu
    if (needRerender) renderProps();
    else if (REGION_TYPES.includes(op.type)) updateRotRegion(op);
    if (S.pickMode === 'edges' && EDGES.opId === op.id) loadEdges(op);   // Höhen, Bereich, Kantenart: Liste neu
    else if (!needRerender && S.tab === 'heights') updateLiftPlane(op);
  };
  // Höhen beim Tippen gleich als Ebene zeigen (übernommen wird erst mit Enter/Verlassen)
  onChange.preview = (k, v) => { if (S.tab !== 'heights') return; const tmp = JSON.parse(JSON.stringify(op)); setKey(tmp, k, v); updateLiftPlane(tmp); };
  // Außen und innen beide aus: alles gesperrt – deutlich zeigen, mit Knopf zum Einschalten
  if (op.boundary && op.boundary.inner === false && op.boundary.outer === false && !['drill', 'thread', 'bore'].includes(op.type))
    body.append(h('div', { class: 'note warn', style: 'margin:10px' }, 'Außen und innen sind beide aus (Reiter „Bereich“) – diese Operation fräst gar nichts. ',
      h('button', { class: 'btn small', onclick: () => { op.boundary.inner = true; op.boundary.outer = true; bumpOp(op); renderProps(); } }, 'Außen und innen einschalten')));
  // nur Schlichten: Schrupp-Einstellungen (Bahnen, Verbinden) gelten nicht
  const roughOff = op.rough === false && ['adaptive', 'rest', 'pocket'].includes(op.type) && ['passes', 'links'].includes(tab.id);
  if (roughOff) body.append(h('div', { class: 'note', style: 'margin:10px' }, 'Schruppen ist aus (Reiter „Schlichten“). Die Einstellungen hier gelten nur fürs Schruppen – fürs Schlichten stehen alle Werte im Reiter „Schlichten“.'));
  // Schruppen aus: in jedem Reiter sichtbar, mit Knopf – sonst wundert man sich, warum nur an den Wänden gefräst wird
  if (op.rough === false && ['adaptive', 'rest', 'pocket'].includes(op.type)) body.append(h('div', { class: 'note warn', id: 'rough-off', style: 'margin:10px' },
    h('div', {}, tr('Schruppen ist aus: Diese Operation fräst nur an den Wänden und Böden entlang (Schlichten), das übrige Material bleibt stehen.')),
    h('div', { class: 'btnrow', style: 'padding:6px 0 0' }, h('button', { class: 'btn small', id: 'rough-on', onclick: () => { op.rough = true; bumpOp(op); renderProps(); } }, tr('Schruppen einschalten (alles ausräumen)')))));
  for (const g of tab.groups) {
    if (roughOff || !groupVisible(g)) continue;
    const gt = h('div', { class: 'gt' }, g.name);
    const grp = h('div', { class: 'grp', 'data-grp': g.name }, gt);
    if (g.special === 'boundary') { renderBoundary(grp, op); body.append(grp); continue; }
    if (g.special === 'holes') { renderHoles(grp, op); body.append(grp); continue; }
    if (g.special === 'chamferInfo') { renderChamferInfo(grp, op, tool); body.append(grp); continue; }
    if (g.special === 'spotInfo') { renderSpotInfo(grp, op, tool); body.append(grp); continue; }
    if (g.special === 'rotThreadInfo') { renderRotThreadInfo(grp, op, tool); body.append(grp); continue; }
    if (g.special === 'rotThreadSel') { renderRotThreadSel(grp, op); body.append(grp); continue; }
    if (g.special === 'rotThreadHoles') { renderRotThreadHoles(grp, op); body.append(grp); continue; }
    if (g.special === 'rotRegionSel') { renderRotRegionSel(grp, op); body.append(grp); continue; }
    if (g.special === 'rotHoles') { renderRotHoles(grp, op); body.append(grp); continue; }
    if (g.special === 'chamferPick') { renderChamferPick(grp, op); body.append(grp); continue; }
    if (g.special === 'profileDepth') { renderProfileDepth(grp, op); body.append(grp); continue; }
    if (g.action === 'suggestFinish') gt.append(h('button', { class: 'btn small', style: 'text-transform:none;letter-spacing:0', title: 'Werte aus Werkstoff und Schlichtfräser berechnen', onclick: () => { setFinishCutting(op, true); bumpOp(op); renderProps(); toast(cutDoneMsg(), 'ok'); } }, 'Vorschlagen'));
    if (g.action === 'suggest') gt.append(h('button', { class: 'btn small', style: 'text-transform:none;letter-spacing:0', title: 'Werte aus Werkstoff und Fräser berechnen', onclick: () => {
      const t = getTool(op.toolId); if (!t) return;
      const c = suggestCutting(t, S.project.material), pc = toolCutP(t) || c;
      Object.assign(op, { rpm: pc.rpm, feed: pc.feed, plunge: pc.plunge, rampFeed: pc.ramp, linkFeed: linkFeedFor(pc.feed) });
      if (op.type === 'adaptive' || op.type === 'rest') { op.optimalLoad = c.optimalLoad; op.stepdown = c.stepdown; op.rampAngle = c.rampAngle; }
      if (op.type === 'parallel') op.stepover = c.finishStepover;
      bumpOp(op); renderProps(); toast(cutDoneMsg(), 'ok');
    } }, 'Vorschlagen'));
    // Preset (Holz, Aluminium, Stahl …) gleich hier wählbar – gilt für das ganze Projekt wie in der Einrichtung
    if (g.action === 'suggest' && CUTS.sets.length && tool && tool.type !== 'laser') {
      const cs = activeCutSet();
      grp.append(field({ key: 'cutSet', label: 'Preset', type: 'sel', options: [...(cs ? [] : [['', tr('nur Werkstoff (berechnet)')]]), ...CUTS.sets.map(x => [x.id, cutSetText(x, tr)])], tip: 'Schnittwert-Preset des Projekts, z. B. Holz, Aluminium, Stahl. Jeder Fräser hat darin eigene Werte. Wechseln übernimmt die Werte in alle Operationen (danach neu berechnen). Eigene Werte hier eintragen und „Im Preset speichern“ – dann bleiben sie für diesen Fräser im Preset.' }, { cutSet: cs ? cs.id : '' }, (k, v) => { if (v) setCutSet(v); }));
    }
    for (const f of g.fields) {
      if (!fieldVisible(f)) continue;
      // Schnittgeschwindigkeit wird nicht gespeichert, sondern aus Drehzahl und Fräser-Ø gerechnet
      if (f.key === 'vc') { if (tool?.diameter > 0) grp.append(field(f, { vc: Math.round(Math.PI * tool.diameter * (op.rpm || 0) / 1000) }, (k, v) => setRpmFromVc(op, tool, v, onChange))); continue; }
      grp.append(field(f, op, onChange));
    }
    if (g.action === 'suggest') {
      const diff = opCutDiff(op), cs = activeCutSet();
      if (diff && cs) grp.append(h('div', { class: 'btnrow', id: 'cut-save-row' }, diff.length
        ? h('button', { class: 'btn small', id: 'cut-save', title: tr('Drehzahl und Vorschübe dieser Operation als Werte des Fräsers im Preset speichern'), onclick: () => saveOpCutToPreset(op) }, tr('Im Preset „{0}“ speichern').replace('{0}', tr(cs.name)))
        : h('span', { class: 'tsub', id: 'cut-same' }, tr('Werte wie im Preset „{0}“').replace('{0}', tr(cs.name)))));
    }
    if (g.after === 'rotDepthPick') renderRotDepthPick(grp, op);
    if (g.after === 'rotHoleAdd') renderRotHoleAdd(grp, op);
    if (g.name === 'Fräser' && tool) {
      grp.append(h('div', { style: 'display:flex;gap:10px;align-items:center;padding:4px 10px 8px' }, h('span', { html: toolSvg(tool, 60, 60, { size: 54 }) }),
        h('div', { class: 'kv', style: 'padding:0;flex:1' }, h('span', {}, 'Typ'), h('span', {}, TOOL_TYPES[tool.type].name), h('span', {}, 'Ø / Schneide'), h('span', {}, `${fmt(tool.diameter, 3)} / ${fmt(tool.fluteLength)} mm`), h('span', {}, 'Schneiden'), h('span', {}, tool.flutes))));
      grp.append(h('div', { class: 'btnrow' }, h('button', { class: 'btn small', onclick: () => openToolLibrary(tool.id) }, 'Fräser bearbeiten …'), h('button', { class: 'btn small', onclick: () => openToolLibrary(null, true) }, 'Neuer Fräser …')));
    }
    body.append(grp);
  }
  // Höchste Abhebehöhe: Wert und Ebene im Bild (nur im Reiter „Höhen“)
  if (S.tab === 'heights') {
    const st = stockBox(), mb = modelBox();
    if (st && mb) {
      const sh = opSafe(op, st, mb), r0 = S.results.get(op.id);
      let zTop = -Infinity; if (r0?.moves && r0.ver === op.ver) for (let o = 3; o < r0.moves.length; o += STRIDE) if (r0.moves[o] > zTop) zTop = r0.moves[o];
      body.append(h('div', { class: 'grp', id: 'lift-info' }, h('div', { class: 'note' + (sh.low ? ' warn' : '') },
        sh.above ? tr('Rohteil ignoriert: Sicherheitshöhe +{0} mm über der Kontur (Z {1}, Ebene im Bild). Über höheren Stellen des Teils hebt der Fräser weiter ab; Anfang und Ende auf der normalen Sicherheitshöhe.').replace('{0}', fmt(sh.safeZ - sh.zc)).replace('{1}', fmt(sh.safeZ, 2))
          : `${tr('Höchste Abhebehöhe')}: +${fmt(sh.safeZ - st.zmax)} mm ${tr('über der Rohteil-Oberseite')} (${tr('Ebene im Bild')}).`,
        isFinite(zTop) && !sh.above ? ' ' + tr('Berechnete Bahn: höchstens +{0} mm.').replace('{0}', fmt(zTop - st.zmax)) : '',
        sh.low ? ' ' + tr('Die eingestellte Grenze ist niedriger als Rohteil/Modell + Sicherheitsabstand – dorthin wird angehoben.') : ''),
        h('label', { id: 'lift-show', style: 'display:flex;align-items:center;gap:6px;margin-top:6px;cursor:pointer', title: 'Ebene der Sicherheits- bzw. Abhebehöhe im Bild ein- oder ausblenden' },
          Object.assign(h('input', { type: 'checkbox' }), { checked: SETTINGS.showLift !== false, onchange: (e) => { SETTINGS.showLift = e.target.checked; storeSettings(); updateLiftPlane(op); } }),
          ' ' + tr('Sicherheitshöhe im Bild zeigen'))));
    }
  }
  updateLiftPlane(op);
  updateRotRegion(op);
  // Ergebnisse
  const r = S.results.get(op.id);
  if (r && r.stats && (S.tab === 'tool' || (rotOp && S.tab === 'rot'))) {
    const g = h('div', { class: 'grp' }, h('div', { class: 'gt' }, 'Ergebnis'));
    g.append(h('div', { class: 'kv' },
      h('span', {}, 'Laufzeit (geschätzt)'), h('span', {}, fmtTime(r.stats.timeMin)),
      h('span', {}, 'Schnittweg'), h('span', {}, fmt((r.stats.length?.cut || 0) / 1000, 2) + ' m'),
      h('span', {}, 'Eilgangweg'), h('span', {}, fmt((r.stats.length?.rapid || 0) / 1000, 2) + ' m'),
      h('span', {}, 'Bewegungen'), h('span', {}, r.stats.count.toLocaleString(locale())),
      r.stats.box ? h('span', {}, 'Z-Bereich') : null, r.stats.box ? h('span', {}, `${fmt(r.stats.box[2])} … ${fmt(r.stats.box[5])} mm`) : null,
      h('span', {}, 'Rechenzeit'), h('span', {}, fmt((r.calcMs || 0) / 1000, 1) + ' s')));
    const fin0 = r.info?.finishFrom >= 0 && r.moves ? r.info.finishFrom * 5 : -1;
    if (fin0 >= 0) {
      // Anteil Schlichten an der Laufzeit
      let t = 0; const m = r.moves, rapid = S.project?.machine?.rapidFeed || 3000;
      for (let o = Math.max(5, fin0); o < m.length; o += 5) { const L = Math.hypot(m[o + 1] - m[o - 4], m[o + 2] - m[o - 3], m[o + 3] - m[o - 2]); t += L / (m[o] === MOVE.RAPID ? rapid : Math.max(1, m[o + 4])); }
      g.lastChild.append(h('span', { title: 'Zeit für den Schlichtgang (Reiter „Schlichten“), in der Laufzeit oben enthalten.' }, 'davon Schlichten'), h('span', {}, fmtTime(t)));
    }
    if ((op.type === 'adaptive' || op.type === 'rest') && r.moves && op.rough !== false) {
      // Helix-Eintauchen zählen (zusammenhängende Rampen-Stücke), nur beim Schruppen
      let nh = 0, prev = -1; for (let o = 0; o < (fin0 >= 0 ? fin0 : r.moves.length); o += 5) { const k = r.moves[o]; if (k === MOVE.RAMP && prev !== MOVE.RAMP) nh++; prev = k; }
      g.lastChild.append(h('span', { title: 'Die Helix wird nur gebraucht, wo der Fräser nicht von der Seite ins Material fahren kann (geschlossene Tasche, Bereich mitten im Material). Ist das Rohteil am Rand offen, fährt er von außen an – schonender und schneller.' }, 'Helix-Eintauchen'),
        h('span', {}, nh ? `${nh}×` : 'keins – Einstieg von der Seite'));
    }
    if (op.type === 'chamfer' && r.info) {
      const I = r.info, row = (a, b, t) => g.lastChild.append(h('span', t ? { title: t } : {}, a), h('span', {}, b));
      row('Gefaste Kanten', `${I.edges ?? 0} · ${fmt((I.cutLen || 0) / 1000, 2)} m`);
      if (I.edges3) row('davon schräg/gekrümmt', `${I.edges3}`, 'Kanten an schrägen oder gewölbten Flächen bzw. steigende Kanten – der Fräser fährt dort in Z mit.');
      row('Fase', `${fmt(I.chamferC || 0, 2)} × ${fmt(I.chamferW || 0, 2)} mm`, 'Tiefe × Breite der Fase');
      row('Bahnen je Kante', I.mode === 'single' ? `${I.passes} (${tr('Fräserwinkel passt')})` : `${I.passes} (${tr('Rautiefe')} ${fmt(I.scallop || 0, 3)} mm)`);
      if (I.stops) row('Vor Wand gestoppt', `${I.stops}× · ${fmt(I.stopLen || 0, 1)} mm`, 'Hier würde der Fräser an eine Wand oder ein Hindernis stoßen – die Fase endet vorher (mit dem eingestellten Abstand).');
      if ((I.roundLen || 0) + (I.lowLen || 0) > 0) row('Übersprungen', `${fmt((I.roundLen || 0) + (I.lowLen || 0), 0)} mm`, 'Kanten, die schon gerundet/gefast sind, und Stufen, die niedriger als die Fase sind.');
    }
    body.append(g);
  }
  if (r?.warnings?.length) body.append(h('div', { class: 'note warn' }, ...r.warnings.map(w => h('div', {}, w))));
  // gebremst, weil eine Operation davor ausgeschaltet ist (15.11.2026, Pleuel: Adaptiv aus → Parallel bis auf 5 %):
  // deren Abtrag zählt nicht – oft ist sie schon gefräst und soll nur nicht noch einmal in den NC-Code
  if (r?.warnings?.some(w => w.startsWith('Gleichmäßige Belastung: Auf'))) {
    const i = S.project.ops.indexOf(op), off = i > 0 ? S.project.ops.slice(0, i).filter(o => o.enabled === false && isRotType(o.type) === isRotType(op.type)) : [];
    if (off.length) body.append(h('div', { class: 'note', id: 'load-off-note' }, tr('„{0}“ davor ist ausgeschaltet – ihr Abtrag zählt hier nicht, darum rechnet Frezari mit dem vollen Material und bremst. Schon an der Maschine gefräst? Dann wieder einschalten und beim NC-Code nur die gewünschten Operationen anhaken.').replace('{0}', off.map(o => tr(o.name)).join('“, „'))));
  }
  if (r?.error) body.append(h('div', { class: 'note err' }, 'Fehler: ' + String(r.error).split('\n')[0]));
  // Aktionen
  const acts = h('div', { class: 'btnrow' },
    h('button', { class: 'btn small', onclick: () => moveOp(op, -1), title: 'nach oben' }, '▲'),
    h('button', { class: 'btn small', onclick: () => moveOp(op, 1), title: 'nach unten' }, '▼'),
    h('button', { class: 'btn small', onclick: () => duplicateOp(op), title: 'Strg+D' }, 'Duplizieren'),
    h('button', { class: 'btn small danger', onclick: () => deleteOp(op), title: 'Entf' }, 'Löschen'));
  body.append(acts);
  guideDecorate(body, op, { S, rerender: renderProps, compute: () => computeOp(op) });
  footerEl = h('div', { class: 'pfoot' });
  el.append(footerEl);
  updateFooter();
}

// ---------------------------------------------------------------------------
// Operation: Aktionen (Knöpfe, Rechtsklick-Menü, Tasten). Rückgängig mit Strg+Z.
function moveOp(op, d) { moveOpTo(op, S.project.ops.indexOf(op) + d); }
function moveOpTo(op, j) {
  const ops = S.project.ops, i = ops.indexOf(op);
  if (i < 0 || j < 0 || j >= ops.length || i === j) return;
  ops.splice(i, 1); ops.splice(j, 0, op);
  markDirty(); refreshTree(); updateFooter();
}
// Operation im Baum mit der Maus hoch/runter ziehen (ab 5 px Weg; Linie zeigt den Zielplatz)
function opDragStart(e, op) {
  if (e.button !== 0 || e.target.closest('.eye')) return;
  const src = e.currentTarget, y0 = e.clientY;
  let on = false, to = -1, line = null;
  const rows = () => [...$('#tree').querySelectorAll('.tnode.opnode')];
  const move = (ev) => {
    if (!on) {
      if (Math.abs(ev.clientY - y0) < 5) return;
      on = true; src.classList.add('dragging'); document.body.classList.add('opdrag');
      line = h('div', { class: 'dropline' }); $('#tree').append(line);
    }
    const rs = rows(), tb = $('#tree').getBoundingClientRect();
    let k = rs.length;
    for (let i = 0; i < rs.length; i++) { const b = rs[i].getBoundingClientRect(); if (ev.clientY < b.top + b.height / 2) { k = i; break; } }
    const b = (rs[k] || rs[rs.length - 1]).getBoundingClientRect();
    line.style.top = ((k < rs.length ? b.top : b.bottom) - tb.top - 1) + 'px';
    const i = S.project.ops.indexOf(op); to = k > i ? k - 1 : k;
  };
  const up = () => {
    document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up);
    if (!on) return;
    src.classList.remove('dragging'); document.body.classList.remove('opdrag'); line?.remove();
    // folgenden Klick schlucken, sonst wählt das Loslassen die Zeile darunter aus
    window.addEventListener('click', (c) => { c.stopPropagation(); c.preventDefault(); }, { capture: true, once: true });
    setTimeout(() => moveOpTo(op, to), 0);
  };
  document.addEventListener('pointermove', move); document.addEventListener('pointerup', up);
}
function duplicateOp(op) {
  const c = JSON.parse(JSON.stringify(op));
  c.id = 'op' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  c.name = op.name + ' ' + tr('(Kopie)'); c.ver = 1;
  S.project.ops.splice(S.project.ops.indexOf(op) + 1, 0, c);
  markDirty(); selectNode({ kind: 'op', id: c.id });
}
// mehrere Operationen still entfernen (Assistent: Schritte ohne Arbeit)
export function removeOps(list) {
  for (const op of list) {
    const i = S.project.ops.indexOf(op); if (i < 0) continue;
    S.queue = S.queue.filter(id => id !== op.id);
    S.project.ops.splice(i, 1); S.results.delete(op.id); viewer.removePath(op.id);
  }
  markDirty();
  if (S.sel.kind === 'op' && !S.project.ops.some(o => o.id === S.sel.id)) selectNode(S.project.ops.length ? { kind: 'op', id: S.project.ops[S.project.ops.length - 1].id } : { kind: 'setup' }); else refreshTree();
}
function deleteOp(op) {
  const i = S.project.ops.indexOf(op); if (i < 0) return;
  if (S.computing?.opId === op.id) cancelCompute();
  S.queue = S.queue.filter(id => id !== op.id);
  S.project.ops.splice(i, 1); S.results.delete(op.id); viewer.removePath(op.id);
  markDirty();
  if (S.sel.kind === 'op' && S.sel.id === op.id) { const nx = S.project.ops[Math.min(i, S.project.ops.length - 1)]; selectNode(nx ? { kind: 'op', id: nx.id } : { kind: 'setup' }); } else refreshTree();
  toast(`„${op.name}“ gelöscht – Strg+Z holt es zurück.`, 'ok', 5000);
  nestToolCheck();
}
function toggleOpEnabled(op) { op.enabled = op.enabled === false; markDirty(); refreshTree(); if (S.sel.kind === 'op' && S.sel.id === op.id) renderProps(); nestToolCheck(); }
function toggleOpVisible(op) { op.visible = op.visible === false; viewer.setPathVisible(op.id, op.visible); markDirty(); refreshTree(); updateFooter(); }
function renameOp(op) {
  selectNode({ kind: 'op', id: op.id });
  setTimeout(() => { const i = document.querySelector('#props input.title'); if (i) { i.focus(); i.select(); } }, 30);
}
function opMenu(op) {
  const ops = S.project.ops, i = ops.indexOf(op);
  return [
    { label: 'Berechnen', fn: () => computeOp(op) },
    { label: 'Umbenennen', key: 'F2', fn: () => renameOp(op) },
    { label: 'Duplizieren', key: 'Strg+D', fn: () => duplicateOp(op) },
    '-',
    { label: op.enabled === false ? 'Einschalten (wird ausgegeben)' : 'Ausschalten (nicht ausgeben)', fn: () => toggleOpEnabled(op) },
    { label: op.visible === false ? 'Werkzeugweg einblenden' : 'Werkzeugweg ausblenden', fn: () => toggleOpVisible(op) },
    '-',
    { label: 'Nach oben', disabled: i <= 0, fn: () => moveOp(op, -1) },
    { label: 'Nach unten', disabled: i >= ops.length - 1, fn: () => moveOp(op, 1) },
    '-',
    { label: 'Löschen', key: 'Entf', danger: true, fn: () => deleteOp(op) },
  ];
}
// Simulation: ausblenden (Rohteil wieder normal) oder löschen
function toggleSimVisible() {
  if (!viewer.groups.sim.children.length) return;
  S.simHidden = !S.simHidden;
  if (S.simHidden) sim.close();
  else viewer.setSimActive(true);
  refreshTree();
}
function deleteSim() {
  sim.close(); sim.reset(); S.verify = null; S.simHidden = false;
  refreshTree(); if (S.sel.kind === 'verify') renderProps();
  status('Simulation gelöscht.');
}
function simMenu() {
  const has = viewer.groups.sim.children.length > 0;
  return [
    { label: 'Simulation starten', fn: () => { selectNode({ kind: 'verify' }); sim.start(); } },
    { label: 'Prüfen', fn: () => { selectNode({ kind: 'verify' }); verifyAll(); } },
    '-',
    { label: S.simHidden ? 'Simulation einblenden' : 'Simulation ausblenden', disabled: !has, fn: toggleSimVisible },
    { label: 'Simulation löschen', danger: true, disabled: !has && !S.verify, fn: deleteSim },
  ];
}
// Kontextmenü an Mausposition
let MENU = null;
function closeMenu() { if (!MENU) return; MENU.el.remove(); removeEventListener('pointerdown', MENU.out, true); removeEventListener('keydown', MENU.key, true); removeEventListener('blur', closeMenu); MENU = null; }
function showMenu(x, y, items) {
  closeMenu();
  const el = h('div', { class: 'ctxmenu', oncontextmenu: (e) => e.preventDefault() });
  for (const it of items) {
    if (it === '-') { el.append(h('div', { class: 'cs' })); continue; }
    el.append(h('div', { class: 'ci' + (it.danger ? ' danger' : '') + (it.disabled ? ' dis' : ''), onclick: () => { closeMenu(); if (!it.disabled) it.fn(); } },
      h('span', {}, it.label), it.key ? h('span', { class: 'ck' }, it.key) : null));
  }
  document.body.append(el);
  const r = el.getBoundingClientRect();
  el.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 4)) + 'px';
  el.style.top = Math.max(4, Math.min(y, innerHeight - r.height - 4)) + 'px';
  MENU = { el, out: (e) => { if (!el.contains(e.target)) closeMenu(); }, key: (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeMenu(); } } };
  addEventListener('pointerdown', MENU.out, true); addEventListener('keydown', MENU.key, true); addEventListener('blur', closeMenu);
}

// Seitenleisten in der Breite ziehen (Doppelklick = Standardbreite)
function buildResizers() {
  const app = $('#app');
  for (const side of ['l', 'r']) {
    const key = side === 'l' ? 'panelLeft' : 'panelRight', lim = side === 'l' ? PANEL_LIMITS.left : PANEL_LIMITS.right;
    const el = h('div', { class: 'resizer ' + side, title: 'Breite ziehen – Doppelklick: Standardbreite' });
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const panel = side === 'l' ? $('#left') : $('#right');
      const w0 = panel.getBoundingClientRect().width, x0 = e.clientX;
      el.setPointerCapture(e.pointerId); el.classList.add('drag'); document.body.classList.add('resizing');
      const move = (ev) => { const dx = ev.clientX - x0; SETTINGS[key] = Math.round(Math.max(lim[0], Math.min(lim[1], side === 'l' ? w0 + dx : w0 - dx))); applyPanels(); };
      const up = () => { el.removeEventListener('pointermove', move); el.classList.remove('drag'); document.body.classList.remove('resizing'); storeSettings(); };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up, { once: true });
      el.addEventListener('lostpointercapture', up, { once: true });
    });
    el.addEventListener('dblclick', () => { SETTINGS[key] = 0; applyPanels(); storeSettings(); });
    app.append(el);
  }
  // Werkzeugleiste in der Höhe ziehen: Die Symbole werden so viel größer, wie die Leiste höher wird
  const lim = PANEL_LIMITS.icon;
  const el = h('div', { class: 'tbresize', id: 'tb-resize', title: 'Höhe ziehen: Symbole größer/kleiner – Doppelklick: Standardgröße' });
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const s0 = +SETTINGS.toolbarIcon || TB_ICON, y0 = e.clientY;
    el.setPointerCapture(e.pointerId); el.classList.add('drag'); document.body.classList.add('resizing-v');
    const move = (ev) => { SETTINGS.toolbarIcon = Math.round(Math.max(lim[0], Math.min(lim[1], s0 + ev.clientY - y0))); applyPanels(); };
    const up = () => { el.removeEventListener('pointermove', move); el.classList.remove('drag'); document.body.classList.remove('resizing-v'); storeSettings(); };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up, { once: true });
    el.addEventListener('lostpointercapture', up, { once: true });
  });
  el.addEventListener('dblclick', () => { SETTINGS.toolbarIcon = 0; applyPanels(); storeSettings(); });
  $('#app').append(el);
}
function updateFooter() {
  if (!footerEl || S.sel.kind !== 'op') return;
  const op = S.project.ops.find(o => o.id === S.sel.id); if (!op) return;
  const st = opStatus(op);
  footerEl.innerHTML = '';
  footerEl.append(h('span', { class: 'badge ' + st }), h('span', { class: 'grow' }, STATUS_TXT[st]));
  // ausgeblendeter Werkzeugweg: deutlich sagen und mit einem Klick wieder zeigen (sonst wirkt die Bahn „verschwunden“)
  if (op.visible === false) footerEl.append(h('button', { class: 'btn', id: 'path-show', onclick: () => toggleOpVisible(op), title: 'Der Werkzeugweg dieser Operation ist ausgeblendet (Auge im Baum).' }, h('span', { html: ICON.augeZu.replace('<svg ', '<svg width="14" height="14" '), style: 'display:inline-flex;margin-right:4px;vertical-align:-2px' }), 'Einblenden'));
  if (st === 'rechnet') footerEl.append(h('button', { class: 'btn', onclick: cancelCompute }, 'Abbrechen'));
  // neu berechnen = Ergebnis sehen wollen: ausgeblendeten Weg dabei wieder einblenden
  footerEl.append(h('button', { class: 'btn primary', onclick: () => { if (op.visible === false) toggleOpVisible(op); computeOp(op); }, disabled: st === 'rechnet', title: 'Einstellungen übernehmen und Werkzeugweg berechnen' }, st === 'fertig' ? 'Neu berechnen' : 'Anwenden'));
}

// --- Bereichsauswahl ---
// Fase: Größe und Bahnen auf einen Blick (vor dem Rechnen)
// Anbohren: was der Kegel je gewählter Bohrung ergibt (kleinste und größte Bohrung), Warnung wenn größer als die Bohrung
function renderSpotInfo(grp, op, tool) {
  const holes = selectedHoles(op).filter(hh => hh.internal);
  if (!tool || !SPOT_TOOLS.includes(tool.type)) { grp.append(h('div', { class: 'note warn' }, tr('Anbohren braucht ein Werkzeug mit kegeliger Spitze: Fasenfräser, V-Fräser, NC-Anbohrer oder Bohrer – im Reiter „Werkzeug“ wählen.'))); return; }
  if (!holes.length) { grp.append(h('div', { class: 'note' }, tr('Keine Bohrung gewählt – im Reiter „Bohrungen“ wählen.'))); return; }
  const Ds = [...new Set(holes.map(hh => Math.round(hh.r * 2 * 100) / 100))].sort((a, b) => a - b);
  const pick = Ds.length > 2 ? [Ds[0], Ds[Ds.length - 1]] : Ds;
  const lines = pick.map(D => { const z = spotSize(op, tool, D); return tr('Bohrung Ø{0}: Anbohrung Ø{1}, Tiefe {2} mm').replace('{0}', fmt(D)).replace('{1}', fmt(z.dia)).replace('{2}', fmt(z.depth)) + (z.dia > D + 0.05 ? ' – ' + tr('größer als die Bohrung!') : ''); });
  grp.append(h('div', { class: 'note' }, (tool.type === 'drill' || tool.type === 'spot' ? tr('Spitzenwinkel {0}°') : tr('Fräserwinkel {0}°')).replace('{0}', fmt(+tool.angle || (tool.type === 'drill' ? 118 : 90))) + ' · ' + lines.join(' · ')));
  if (pick.some(D => spotSize(op, tool, D).dia > D + 0.05)) grp.append(h('div', { class: 'note warn' }, tr('Der Kegel ist größer als die Bohrung – das wird eine Fase. Kleineren Anteil, Ø oder Tiefe wählen.')));
}

// Gewinde 4-Achs, Reiter „Bereich“: Kante, Zylinderfläche oder (quer) Bohrung/Zapfen am Modell anklicken
const r3 = (v) => Math.round(v * 1000) / 1000;
// Durchmesser aus dem Modell übernehmen: metrisch die passende M-Größe, sonst der gemessene Ø
function applyThreadDia(op, d) {
  if ((op.thrForm || 'metric') === 'metric') {
    const m = METRIC_COARSE.find(([D]) => Math.abs(D - d) < 0.12);
    if (m) { op.threadPreset = String(m[0]); op.threadDiameter = m[0]; op.pitch = m[1]; return `M${decStr(m[0])} × ${decStr(m[1])}`; }
    op.threadPreset = 'custom';
  }
  op.threadDiameter = Math.round(d * 100) / 100;
  return `Ø ${fmt(op.threadDiameter, 2)} mm`;
}
function startThreadPick(op, kind) {
  const mode = 'thr-' + kind, inf = S.rotInfo;
  if (S.pickMode === mode) { endPick(); viewer.setMeasure([], null); renderProps(); return; }
  if (!inf || !viewer.modelPos) return;
  endPick(); toggleMeasure(false);
  S.pickMode = mode;
  const stop = () => { endPick(); viewer.setMeasure([], null); renderProps(); };
  const hint = $('#hint');
  hint.innerHTML = ''; hint.append(tr(kind === 'face' ? 'Zylinderfläche anklicken, die das Gewinde bekommen soll.' : kind === 'hole' ? 'Wand der Bohrung oder den Zapfen anklicken (quer zur Drehachse).' : kind === 'rhole' ? 'Wand einer Bohrung anklicken (quer zur Drehachse). Mehrere nacheinander möglich.' : 'Runde Kante des Zapfens anklicken – am Ende, an einem Absatz oder an einer Fase.'), h('button', { class: 'btn small', onclick: stop }, 'Abbrechen'));
  hint.classList.add('on');
  const finish = (msg) => { endPick(); viewer.setMeasure([], null); bumpOp(op); renderProps(); updateRotRegion(op); if (msg) toast(msg, 'ok', 6000); };
  if (kind === 'face' || kind === 'hole' || kind === 'rhole') {
    viewer.setMode('faces', { onCancel: stop, onFace: (f) => {
      const T = groupTris(viewer.modelPos, S.project.model.origGroups, f);
      if (kind === 'face') {
        const fc = axialFaceFromTris(T, inf.xPartR);
        if (!fc) { toast('Das ist keine Zylinderfläche um die Drehachse. Für eine Bohrung oder einen Zapfen quer zur Drehachse im Reiter „4-Achs“ „quer zur Drehachse“ wählen.', 'warn', 8000); return; }
        op.thrFace = { d0: r3(fc.d0), d1: r3(fc.d1), r: r3(fc.r) };
        finish(tr('Zylinderfläche gewählt: {0} mm lang, Gewinde {1}.').replace('{0}', fmt(fc.d1 - fc.d0, 2)).replace('{1}', applyThreadDia(op, 2 * fc.r)));
      } else {
        const vd = viewer.camera.getWorldDirection(viewer.camera.position.clone());
        const hh0 = radialHoleFromTris(T, inf.xPartR, f.point ? [f.point.x, f.point.y, f.point.z] : null, [vd.x, vd.y, vd.z]);
        if (!hh0) { toast('Das ist keine Bohrung und kein Zapfen quer zur Drehachse (runde Fläche, deren Achse im rechten Winkel zur Drehachse steht).', 'warn', 8000); return; }
        // Öffnung mit dem ganzen Modell prüfen (Teil nicht mittig: Öffnung kann das Ende näher an der Achse sein)
        const hh = fixHoleOpening(hh0, viewer.modelPos, inf.xPartR);
        if (kind === 'rhole') {
          if (!hh.internal) { toast('Das ist ein Zapfen – Bohren und Helix brauchen eine Bohrung. Die Wand der Bohrung anklicken.', 'warn', 7000); return; }
          op.rHoles = (op.rHoles || []).filter(q => !sameHole(q, hh));
          op.rHoles.push(hh);
          // weiter anklicken: Modus bleibt an, Liste neu
          bumpOp(op); renderProps();
          toast(tr('Bohrung Ø {0} mm gewählt (Drehachse A {1}°).').replace('{0}', fmt(2 * hh.r, 2)).replace('{1}', fmt(hh.aDeg, 1)), 'ok', 4000);
          return;
        }
        op.qHoles = (op.qHoles || []).filter(q => !(Math.abs(q.dx - hh.dx) < 0.05 && Math.abs(q.t - hh.t) < 0.05 && Math.abs(q.aDeg - hh.aDeg) < 0.5));
        if (!op.qHoles.length) {
          // erstes Gewinde: Größe aus dem Ø vorschlagen (Bohrung = Kernloch, Zapfen = Außen-Ø)
          const sg = suggestThread(2 * hh.r, hh.internal);
          if (sg) { op.qPreset = String(sg.D); op.qDiameter = sg.D; op.qPitch = sg.P; }
        }
        op.qHoles.push(hh);
        finish(tr(hh.internal ? 'Bohrung Ø {0} mm gewählt (Drehachse A {1}°).' : 'Zapfen Ø {0} mm gewählt (Drehachse A {1}°).').replace('{0}', fmt(2 * hh.r, 2)).replace('{1}', fmt(hh.aDeg, 1)));
      }
    } });
  } else {
    viewer.setMode('measure', { modelOnly: true, snapMask: { corner: false, mid: false, circle: true, edge: false, stock: false }, onCancel: stop,
      onHover: (snap) => viewer.setMeasure([], snap ? snap.p : null, snapRing(snap)),
      onPick: (snap) => {
        if (!snap || !snap.p) return;
        let e = null;
        const c = snap.snapCircle;
        // Kreis um die Drehachse (Ebene quer zur Achse, Mitte auf der Achse)
        if (c && snap.n && Math.abs(snap.n[0]) > 0.99 && Math.hypot(snap.p.y, snap.p.z) < 0.15 + 0.02 * c.r) e = { x: snap.p.x, r: c.r };
        // sonst: nächste Kante (Stufe im Radius) neben der angeklickten Stelle
        if (!e) e = edgeNear(viewer.modelPos, snap.p.x, 1.5);
        if (!e) { toast('Hier ist keine Kante um die Drehachse – näher an die Kante des Zapfens klicken.', 'warn', 7000); return; }
        op[kind === 'edge2' ? 'thrEdge2' : 'thrEdge'] = { dx: r3(inf.xPartR - e.x), r: r3(e.r) };
        const size = kind === 'edge' ? applyThreadDia(op, 2 * e.r) : null;
        finish(tr('Kante bei X {0} mm gewählt.').replace('{0}', fmt(e.x, 2)) + (size ? ' ' + tr('Gewinde {0}.').replace('{0}', size) : ''));
      } });
  }
  renderProps();
}
function renderRotThreadSel(grp, op) {
  const sel = op.thrSel || 'end', inf = S.rotInfo;
  const pick = (kind, label, title) => h('button', { class: 'btn small' + (S.pickMode === 'thr-' + kind ? ' on' : ''), id: 'thr-pick-' + kind, title, onclick: () => startThreadPick(op, kind) }, label);
  const xOf = (e) => fmt((inf ? inf.xPartR : 0) - e.dx, 2);
  const edgeTxt = (e) => (e ? tr('Kante bei X {0} mm, Ø {1} mm').replace('{0}', xOf(e)).replace('{1}', fmt(2 * e.r, 2)) : tr('noch nichts gewählt'));
  if (sel === 'edge') {
    grp.append(h('div', { class: 'btnrow' }, pick('edge', '◎ Kante anklicken', 'Runde Kante des Zapfens anklicken – von dort läuft das Gewinde die eingestellte Länge')));
    grp.append(h('div', { class: 'note', id: 'thr-sel-state' }, edgeTxt(op.thrEdge)));
  } else if (sel === 'two') {
    grp.append(h('div', { class: 'btnrow' }, pick('edge', '◎ 1. Kante', 'Erste Kante anklicken (Anfang oder Ende des Gewindes)'), pick('edge2', '◎ 2. Kante', 'Zweite Kante anklicken')));
    grp.append(h('div', { class: 'note', id: 'thr-sel-state' }, '1: ' + edgeTxt(op.thrEdge) + ' · 2: ' + edgeTxt(op.thrEdge2)));
  } else if (sel === 'face') {
    grp.append(h('div', { class: 'btnrow' }, pick('face', '◧ Zylinderfläche anklicken', 'Die Mantelfläche des Zapfens anklicken – sie bekommt über ihre ganze Länge das Gewinde')));
    grp.append(h('div', { class: 'note', id: 'thr-sel-state' }, op.thrFace ? tr('Fläche von X {0} bis X {1} mm, Ø {2} mm').replace('{0}', xOf({ dx: op.thrFace.d1 })).replace('{1}', xOf({ dx: op.thrFace.d0 })).replace('{2}', fmt(2 * op.thrFace.r, 2)) : tr('noch nichts gewählt')));
  }
  // Ergebnis: von wo bis wo das Gewinde läuft
  if (inf && viewer.modelPos) {
    const rg = threadRange({ xPartR: inf.xPartR, pos: viewer.modelPos }, op);
    if (rg.ok) grp.append(h('div', { class: 'note', id: 'thr-range' }, tr('Gewinde von X {0} bis X {1} mm ({2} mm lang).').replace('{0}', fmt(rg.xB, 2)).replace('{1}', fmt(rg.xA, 2)).replace('{2}', fmt(rg.xA - rg.xB, 2))
      + (sel === 'edge' && (op.thrEdgeSide || 'auto') === 'auto' ? ' ' + tr(rg.side === 'toEnd' ? 'Richtung: von der Kante nach rechts.' : 'Richtung: von der Kante nach links.') : '')));
    else grp.append(h('div', { class: 'note warn', id: 'thr-range' }, tr(rg.warnings[0])));
  }
}
function renderRotThreadHoles(grp, op) {
  const inf = S.rotInfo, list = op.qHoles || [];
  grp.append(h('div', { class: 'btnrow' }, h('button', { class: 'btn small' + (S.pickMode === 'thr-hole' ? ' on' : ''), id: 'thr-pick-hole', title: 'Wand einer Bohrung oder einen Zapfen anklicken, der quer zur Drehachse steht. Mehrere nacheinander möglich – jede bekommt ihren eigenen Drehwinkel.', onclick: () => startThreadPick(op, 'hole') }, '＋ Bohrung oder Zapfen anklicken')));
  if (!list.length) grp.append(h('div', { class: 'note', id: 'thr-holes' }, 'Noch nichts gewählt. Die Drehachse dreht die Bohrung nach oben, dann fräst der Gewindefräser wie in der 3-Achs-Einrichtung.'));
  else {
    const ul = h('div', { id: 'thr-holes' });
    list.forEach((q, i) => ul.append(h('div', { class: 'kv' },
      h('span', {}, `${i + 1}. ${tr(q.internal ? 'Bohrung' : 'Zapfen')} Ø ${fmt(2 * q.r, 2)}`),
      h('span', {}, `A ${fmt(q.aDeg, 1)}° · X ${fmt((inf ? inf.xPartR : 0) - q.dx, 2)} · ${tr('Tiefe')} ${fmt(q.s1 - q.s0, 2)} `,
        h('button', { class: 'btn small', title: 'Aus der Liste nehmen', onclick: () => { op.qHoles.splice(i, 1); bumpOp(op); renderProps(); } }, '✕')))));
    grp.append(ul);
    if (list.some(q => q.internal)) grp.append(h('div', { class: 'note' }, 'Innengewinde: Die Bohrung muss vorher auf den Kernloch-Ø gebohrt oder gefräst sein (Nenn-Ø minus Steigung, z. B. Ø5 für M6).'));
  }
}
// Gleiche Bohrung? (Durchgangsbohrung auch von der anderen Seite: A + 180°, seitliche Lage gespiegelt; überlappend)
// (zwei Bohrungen auf derselben Achse mit Abstand, z. B. Bolzenbohrung links und rechts am Kolben, sind verschieden)
const sameHole = (a, b) => sameHoleLine(a, b, 0.05);
// 4-Achs Bohren / Helix, Reiter „Bereich“: Bohrungen anklicken, im Modell suchen lassen oder von Hand eintragen
function renderRotHoles(grp, op) {
  const inf = S.rotInfo, list = op.rHoles || [];
  const findAll = () => {
    if (!inf || !viewer.modelPos) return;
    const groups = S.project.model?.origGroups;
    if (!groups) { toast('Das Modell hat keine Flächen-Gruppen (z. B. STL) – Bohrungen bitte anklicken oder von Hand eintragen.', 'warn', 8000); return; }
    const hs = findRadialHoles(viewer.modelPos, groups, inf.xPartR).filter(q => q.internal);
    const add = hs.filter(q => !(op.rHoles || []).some(o => sameHole(o, q)));
    op.rHoles = (op.rHoles || []).concat(add);
    bumpOp(op); renderProps();
    toast(add.length ? tr('{0} Bohrung(en) quer zur Drehachse gefunden und übernommen.').replace('{0}', add.length) : tr(hs.length ? 'Keine neuen Bohrungen – alle gefundenen sind schon in der Liste.' : 'Keine Bohrung quer zur Drehachse im Modell gefunden.'), add.length ? 'ok' : 'warn', 6000);
  };
  grp.append(h('div', { class: 'btnrow' },
    h('button', { class: 'btn small' + (S.pickMode === 'thr-rhole' ? ' on' : ''), id: 'rh-pick', title: 'Wand einer Bohrung anklicken, die quer zur Drehachse steht. Mehrere nacheinander möglich – jede bekommt ihren eigenen Drehwinkel.', onclick: () => startThreadPick(op, 'rhole') }, '＋ Bohrung anklicken'),
    h('button', { class: 'btn small', id: 'rh-find', title: 'Alle Bohrungen im Modell suchen, deren Achse im rechten Winkel zur Drehachse steht, und in die Liste übernehmen', onclick: findAll }, '⌕ Alle suchen'),
    list.length ? h('button', { class: 'btn small', id: 'rh-clear', title: 'Alle Bohrungen aus der Liste nehmen', onclick: () => { op.rHoles = []; bumpOp(op); renderProps(); } }, '✕ Alle entfernen') : null));
  if (!list.length) { grp.append(h('div', { class: 'note', id: 'rh-list' }, 'Noch keine Bohrung gewählt. Die Drehachse dreht jede Bohrung nach oben, dann wird gebohrt bzw. gefräst wie in der 3-Achs-Einrichtung.')); return; }
  const ul = h('div', { id: 'rh-list' });
  list.forEach((q, i) => ul.append(h('div', { class: 'kv' },
    h('span', {}, `${i + 1}. ${tr('Bohrung')} Ø ${fmt(2 * q.r, 2)}${q.manual ? ' · ' + tr('von Hand') : ''}`),
    h('span', {}, `A ${fmt(q.aDeg, 1)}° · X ${fmt((inf ? inf.xPartR : 0) - q.dx, 2)} · ${tr('Tiefe')} ${fmt(q.s1 - q.s0, 2)} `,
      h('button', { class: 'btn small', title: 'Aus der Liste nehmen', onclick: () => { op.rHoles.splice(i, 1); bumpOp(op); renderProps(); } }, '✕')))));
  grp.append(ul);
  grp.append(h('div', { class: 'note', id: 'rh-dia-note' }, op.type === 'rotBore'
    ? 'Ø und Tiefe kommen aus dem 3D-Modell. Fertigmaß ändern: „Aufmaß nach dem Schlichten“ (Reiter „Schlichten“), ohne Schlichtrunde „Aufmaß Schruppen“ (Reiter „Bahnen“).'
    : 'Lage und Tiefe kommen aus dem 3D-Modell, der Ø aus dem Bohrer (Reiter „Werkzeug“).'));
  const tool = getTool(op.toolId);
  if (op.type === 'rotDrill' && tool && list.some(q => Math.abs(2 * q.r - tool.diameter) > 0.05)) grp.append(h('div', { class: 'note' }, 'Nicht jede Bohrung hat den Ø des Bohrers – kleinere werden übersprungen, größere nur vorgebohrt (dann mit „Helix 4-Achs“ fertig fräsen).'));
}
function renderRotHoleAdd(grp, op) {
  const inf = S.rotInfo;
  if (!op.mhOpen) return;
  grp.append(h('div', { class: 'btnrow' }, h('button', { class: 'btn small', id: 'rh-add', title: 'Bohrung mit den Werten oben in die Liste übernehmen – für Bohrungen, die es im Modell nicht gibt', onclick: () => {
    if (!inf) return;
    const q = manualHole(viewer.modelPos, inf.xPartR, inf.r0, { dx: +op.mhDx || 0, aDeg: +op.mhA || 0, t: +op.mhOff || 0, dia: +op.mhDia || 3, depth: +op.mhDepth || 5 });
    op.rHoles = (op.rHoles || []).concat([q]);
    bumpOp(op); renderProps();
    toast(tr('Bohrung Ø {0} mm bei X {1} mm, A {2}° hinzugefügt.').replace('{0}', fmt(2 * q.r, 2)).replace('{1}', fmt(inf.xPartR - q.dx, 2)).replace('{2}', fmt(q.aDeg, 1)), 'ok', 5000);
  } }, '＋ Bohrung hinzufügen')));
}
// 4-Achs-Bereich: Kante, zweite Kante, Fläche oder Ø am Modell anklicken
function startRegionPick(op, kind) {
  const mode = 'reg-' + kind, inf = S.rotInfo;
  if (S.pickMode === mode) { endPick(); viewer.setMeasure([], null); renderProps(); return; }
  if (!inf || !viewer.modelPos) return;
  endPick(); toggleMeasure(false);
  S.pickMode = mode;
  const stop = () => { endPick(); viewer.setMeasure([], null); renderProps(); };
  const hint = $('#hint');
  hint.innerHTML = ''; hint.append(tr(kind === 'face' ? 'Fläche anklicken – der Bereich reicht so weit wie sie entlang der Drehachse.' : kind === 'dia' ? 'Zylinderfläche um die Drehachse anklicken – ihr Durchmesser wird die Tiefengrenze.' : 'Kante anklicken – Absatz, Stirnseite oder Fase.'), h('button', { class: 'btn small', onclick: stop }, 'Abbrechen'));
  hint.classList.add('on');
  const finish = (msg) => { endPick(); viewer.setMeasure([], null); bumpOp(op); renderProps(); updateRotRegion(op); if (msg) toast(msg, 'ok', 6000); };
  if (kind === 'face' || kind === 'dia') {
    viewer.setMode('faces', { onCancel: stop, onFace: (f) => {
      const T = groupTris(viewer.modelPos, S.project.model.origGroups, f);
      if (kind === 'face') {
        const fr = faceXRange(T, inf.xPartR);
        if (!fr) return;
        op.regFace = { d0: r3(fr.d0), d1: r3(fr.d1), r: r3(fr.r) };
        finish(tr('Fläche gewählt: X {0} bis {1} mm.').replace('{0}', fmt(inf.xPartR - fr.d1, 2)).replace('{1}', fmt(inf.xPartR - fr.d0, 2)));
      } else {
        const fc = axialFaceFromTris(T, inf.xPartR);
        if (!fc) { toast('Das ist keine Zylinderfläche um die Drehachse – eine runde Fläche des Drehteils anklicken.', 'warn', 7000); return; }
        Object.assign(op, { depthLimit: true, depthBy: 'dia', minDia: Math.round(2 * fc.r * 100) / 100 });
        finish(tr('Kleinster Durchmesser {0} mm übernommen.').replace('{0}', fmt(op.minDia, 2)));
      }
    } });
  } else {
    viewer.setMode('measure', { modelOnly: true, snapMask: { corner: false, mid: false, circle: true, edge: false, stock: false }, onCancel: stop,
      onHover: (snap) => viewer.setMeasure([], snap ? snap.p : null, snapRing(snap)),
      onPick: (snap) => {
        if (!snap || !snap.p) return;
        let e = null;
        const c = snap.snapCircle;
        if (c && snap.n && Math.abs(snap.n[0]) > 0.99 && Math.hypot(snap.p.y, snap.p.z) < 0.15 + 0.02 * c.r) e = { x: snap.p.x, r: c.r };
        if (!e) e = edgeNear(viewer.modelPos, snap.p.x, 1.5);
        // kantige Teile: auch eine Kante quer zur Achse (Stufe einer ebenen Fläche) – die angeklickte X-Lage
        if (!e && snap.p) e = { x: snap.p.x, r: Math.hypot(snap.p.y, snap.p.z) };
        op[kind === 'edge2' ? 'regEdge2' : 'regEdge'] = { dx: r3(inf.xPartR - e.x), r: r3(e.r) };
        finish(tr('Kante bei X {0} mm gewählt.').replace('{0}', fmt(e.x, 2)));
      } });
  }
  renderProps();
}
function renderRotRegionSel(grp, op) {
  const sel = regSelOf(op), inf = S.rotInfo;
  const pick = (kind, label, title) => h('button', { class: 'btn small' + (S.pickMode === 'reg-' + kind ? ' on' : ''), id: 'reg-pick-' + kind, title, onclick: () => startRegionPick(op, kind) }, label);
  const xOf = (e) => fmt((inf ? inf.xPartR : 0) - e.dx, 2);
  const edgeTxt = (e) => (e ? tr('Kante bei X {0} mm').replace('{0}', xOf(e)) : tr('noch nichts gewählt'));
  if (sel === 'edge') {
    grp.append(h('div', { class: 'btnrow' }, pick('edge', '◎ Kante anklicken', 'Kante am Modell anklicken (Absatz, Stirnseite, Fase) – von dort geht der Bereich nach rechts oder links')));
    grp.append(h('div', { class: 'note', id: 'reg-sel-state' }, edgeTxt(op.regEdge)));
  } else if (sel === 'two') {
    grp.append(h('div', { class: 'btnrow' }, pick('edge', '◎ 1. Kante', 'Erste Grenze anklicken'), pick('edge2', '◎ 2. Kante', 'Zweite Grenze anklicken')));
    grp.append(h('div', { class: 'note', id: 'reg-sel-state' }, '1: ' + edgeTxt(op.regEdge) + ' · 2: ' + edgeTxt(op.regEdge2)));
  } else if (sel === 'face') {
    grp.append(h('div', { class: 'btnrow' }, pick('face', '◧ Fläche anklicken', 'Eine Fläche des Modells anklicken – der Bereich reicht so weit wie sie entlang der Drehachse')));
    grp.append(h('div', { class: 'note', id: 'reg-sel-state' }, op.regFace ? tr('Fläche von X {0} bis X {1} mm').replace('{0}', xOf({ dx: op.regFace.d1 })).replace('{1}', xOf({ dx: op.regFace.d0 })) : tr('noch nichts gewählt')));
  }
  if (inf && viewer.modelPos) {
    const rg = regionRange({ xPartR: inf.xPartR, pos: viewer.modelPos }, op);
    if (!rg.ok) { grp.append(h('div', { class: 'note warn', id: 'reg-range' }, tr(rg.warnings[0]))); return; }
    const txt = isFinite(rg.xA) && isFinite(rg.xB) ? tr('Bereich von X {0} bis X {1} mm ({2} mm lang).').replace('{0}', fmt(rg.xB, 2)).replace('{1}', fmt(rg.xA, 2)).replace('{2}', fmt(rg.xA - rg.xB, 2))
      : isFinite(rg.xB) ? tr('Bereich ab X {0} mm bis über das freie Ende.').replace('{0}', fmt(rg.xB, 2)) : tr('Bereich vom Abstich bis X {0} mm.').replace('{0}', fmt(rg.xA, 2));
    grp.append(h('div', { class: 'note', id: 'reg-range' }, txt));
  }
}
function renderRotDepthPick(grp, op) {
  if (!op.depthLimit || op.depthBy !== 'dia') return;
  grp.append(h('div', { class: 'btnrow' }, h('button', { class: 'btn small' + (S.pickMode === 'reg-dia' ? ' on' : ''), id: 'reg-pick-dia', title: 'Eine Zylinderfläche um die Drehachse anklicken (z. B. einen Absatz, der stehen bleiben soll) – ihr Durchmesser wird übernommen', onclick: () => startRegionPick(op, 'dia') }, '◎ Ø am Modell anklicken')));
}
// Gewinde 4-Achs: was aus Profil und Fräser wird (Tiefe, Kern-Ø, Durchgänge, Zustellungen) und was nicht passt
function renderRotThreadInfo(grp, op, tool) {
  if (!tool) { grp.append(h('div', { class: 'note warn' }, tr('Kein Fräser gewählt – im Reiter „Werkzeug“ wählen.'))); return; }
  const pl = threadPlan(op, toolProfile(tool)), F = pl.form;
  const lines = [tr('Profil {0}° · Außen-Ø {1} mm · Steigung {2} mm').replace('{0}', fmt(F.angle, 1)).replace('{1}', fmt(F.d, 3)).replace('{2}', fmt(F.pitch, 3)) + (F.starts > 1 ? ' · ' + tr('{0} Gänge').replace('{0}', F.starts) : ''),
    tr('Gewindetiefe {0} mm · Kern-Ø {1} mm').replace('{0}', fmt(pl.depth, 3)).replace('{1}', fmt(pl.core, 3))];
  if (pl.passes.length) {
    lines.push(pl.mode === 'pattern' ? tr('Der Fräser passt zu den Flanken: {0} Durchgänge.').replace('{0}', pl.passes.length) : tr('Der Fräser passt nicht zum Flankenwinkel: Die Nut wird je Tiefe in der Breite ausgeräumt, die Flanken entstehen in Stufen ({0} Durchgänge, Rest bis {1} mm).').replace('{0}', pl.passes.length).replace('{1}', fmt(pl.residual, 3)));
    if (pl.deepened) lines.push(tr('Spitzer Fräser: {0} mm tiefer als die Normtiefe, damit die Flanken stimmen.').replace('{0}', fmt(pl.depth - F.depth, 3)));
    const d = pl.levels.map((t, i) => t - (i ? pl.levels[i - 1] : 0));
    lines.push(tr('Zustellung je Durchgang: {0} mm').replace('{0}', d.slice(0, 8).map(v => fmt(v, 3)).join(' / ') + (d.length > 8 ? ' …' : '')));
  }
  grp.append(h('div', { class: 'note', id: 'rotthread-info' }, lines.join(' · ')));
  for (const w of pl.warnings) grp.append(h('div', { class: 'note warn' }, tr(w)));
}

function renderChamferInfo(grp, op, tool) {
  if (!tool) return;
  const pl = chamferPlan(tool, toolProfile(tool), op), cone = coneOf(tool);
  const lines = [`${tr('Fasenbreite')}: ${fmt(pl.w, 2)} mm · ${tr('Fase')} ${fmt(pl.c, 2)} × ${fmt(pl.theta, 1)}°`];
  if (pl.mode === 'single') lines.push(tr('Fräserwinkel passt: eine Bahn je Kante und Tiefe.'));
  else lines.push(tr('{0} Bahnen je Kante (Fräser hat einen anderen Winkel), Rautiefe {1} mm.').replace('{0}', pl.passes.length).replace('{1}', fmt(pl.scallop, 3)));
  if (cone && pl.mode !== 'single') lines.push(tr('Fräser-Halbwinkel {0}° – „Winkel vom Fräser“ einschalten für eine einzige Bahn.').replace('{0}', fmt(cone.half, 1)));
  for (const n of pl.notes) if (n.k === 'tooBig') lines.push(tr('Höchstens {0} mm mit diesem Fräser.').replace('{0}', fmt(n.cmax, 2)));
  grp.append(h('div', { class: 'note' + (pl.notes.length ? ' warn' : '') }, ...lines.map(t => h('div', {}, t))));
}
// ---------------------------------------------------------------------------
// Fase: Kanten im Bild wählen. Der Rechner liefert alle fasbaren Kanten (an Ecken geteilt); ein Klick schaltet eine Kante
// um. Gespeichert wird ein Punkt auf der Kante (op.edgePick = dazu/gewählt, op.edgeSkip = abgewählt).
const EDGES = { opId: null, list: null, req: 0 };
function edgeStates(op) {
  const sel = edgeSelection(op);
  for (const e of EDGES.list || []) {
    const st = sel.state(e.Q);
    e.picked = st.picked; e.skipped = st.skipped;
    e.on = e.sharp.map((sh, k) => (sh && (sel.manual ? st.picked : (e.auto[k] && !st.skipped) || st.picked) ? 1 : 0));
  }
  viewer.setEdgeView(EDGES.list); updatePickBar();
}
function loadEdges(op) {
  const tool = getTool(op.toolId);
  if (!tool || !S.worker) return;
  const reqId = ++EDGES.req;
  const opPlain = JSON.parse(JSON.stringify(op));
  opPlain.boundary.faces = op.boundary.faces?.length ? triOfGroups(new Set(op.boundary.faces)) : [];
  opPlain.boundary.facesEx = op.boundary.facesEx?.length ? triOfGroups(new Set(op.boundary.facesEx)) : [];
  status(tr('Fase: Kanten werden gesucht …'));
  S.worker.onEdges = (m) => {
    if (m.reqId !== EDGES.req || S.pickMode !== 'edges' || EDGES.opId !== op.id) return;
    if (!m.edges) { toast(tr('Kanten suchen ging nicht: ') + m.error, 'err', 7000); return; }
    EDGES.list = m.edges;
    edgeStates(op);
    status(tr('Fase: {0} Kanten gefunden.').replace('{0}', m.edges.length));
    if (S.sel.kind === 'op' && S.sel.id === op.id) renderProps();
  };
  S.worker.postMessage({ cmd: 'chamferEdges', reqId, op: opPlain, tool: JSON.parse(JSON.stringify(tool)) });
}
async function startEdgePick(op) {
  if (S.pickMode === 'edges') { endPick(); renderProps(); return; }
  endPick(); toggleMeasure(false);
  if (!S.project.model) return;
  await (S.workerReady || setupWorker());
  S.pickMode = 'edges'; EDGES.opId = op.id; EDGES.list = null;
  const hint = $('#hint');
  hint.innerHTML = '';
  hint.append(tr('Kanten anklicken: gold = wird gefast, hell = nicht. Erneut klicken schaltet um.'));
  hint.classList.add('on');
  showPickBar(() => !EDGES.list ? tr('Kanten werden gesucht …') : tr('{0} Kante(n) gewählt').replace('{0}', EDGES.list.filter(e => e.on.some(v => v)).length));
  viewer.setMode('edges', { onEdge: (i) => toggleEdge(op, i), onCancel: () => { endPick(); renderProps(); } });
  loadEdges(op);
  renderProps();
}
function toggleEdge(op, i) {
  const e = EDGES.list?.[i]; if (!e) return;
  const rm = (arr) => (arr || []).filter(p => !onEdge(p, e.Q));
  const autoOn = e.auto.some(v => v), anyOn = e.on.some(v => v);
  if (op.edgeMode === 'manual') op.edgePick = e.picked ? rm(op.edgePick) : [...rm(op.edgePick), e.mid];
  else if (anyOn) { op.edgePick = rm(op.edgePick); if (autoOn) op.edgeSkip = [...rm(op.edgeSkip), e.mid]; }
  else { op.edgeSkip = rm(op.edgeSkip); if (!autoOn) op.edgePick = [...rm(op.edgePick), e.mid]; }
  edgeStates(op);
  bumpOp(op);
  if (S.sel.kind === 'op' && S.sel.id === op.id) renderProps();
}
function renderChamferPick(grp, op) {
  const manual = op.edgeMode === 'manual', on = S.pickMode === 'edges' && EDGES.opId === op.id;
  const nPick = (op.edgePick || []).length, nSkip = manual ? 0 : (op.edgeSkip || []).length;
  const L = on && EDGES.list ? EDGES.list : null;
  const lines = [];
  if (L) {
    const nOn = L.filter(e => e.on.some(v => v)).length;
    lines.push(tr('{0} von {1} Kanten werden gefast.').replace('{0}', nOn).replace('{1}', L.length));
  } else if (on) lines.push(tr('Kanten werden gesucht …'));
  if (manual) lines.push(nPick ? tr('{0} Kante(n) angeklickt.').replace('{0}', nPick) : tr('Noch keine Kante gewählt – Kanten im Bild anklicken, unten „Auswahl fertig“.'));
  else {
    if (nSkip) lines.push(tr('{0} Kante(n) abgewählt.').replace('{0}', nSkip));
    if (nPick) lines.push(tr('{0} Kante(n) dazu gewählt.').replace('{0}', nPick));
    if (!nSkip && !nPick && !L) lines.push(tr('Alle gefundenen Kanten im Höhenbereich werden gefast. Im Bild lassen sich einzelne Kanten ab- oder dazuwählen.'));
  }
  // „Manuell“: Kanten gleich im Bild zeigen und wählen (ohne extra „Kanten im Bild wählen“)
  const setMode = (v) => { op.edgeMode = v; bumpOp(op); if (on) edgeStates(op); renderProps(); if (v === 'manual' && !on) startEdgePick(op); };
  const thumb = h('span', { class: 'dthumb', html: diagram('chamferEdges').replace(/<text[^>]*>[^<]*<\/text>/g, '') });
  grp.append(helpOn(h('div', { class: 'fld wide widesel hasimg' }, h('label', {}, thumb, 'Auswahl'), h('div', { class: 'seg areamode' },
    h('button', { class: manual ? '' : 'on', id: 'edge-auto', onclick: () => setMode('auto') }, tr('Automatisch')),
    h('button', { class: manual ? 'on' : '', id: 'edge-manual', onclick: () => setMode('manual') }, tr('Manuell')))),
    'Auswahl', '„Automatisch“: Frezari fast alle scharfen Kanten im Höhenbereich (Reiter „Höhen“, z. B. Oberkante „Tiefe ab Modell oben“) und im Bereich. Einzelne Kanten lassen sich im Bild abwählen oder dazunehmen. „Manuell“: nur die Kanten, die im Bild angeklickt sind.', 'chamferEdges'));
  grp.append(h('div', { class: 'note' + (manual && !nPick ? ' warn' : '') }, ...lines.map(t => h('div', {}, t))));
  const row = h('div', { class: 'btnrow' },
    h('button', { class: 'btn small' + (on ? ' on' : ''), id: 'edge-pick', title: tr('Alle fasbaren Kanten im Bild zeigen und per Klick wählen'), onclick: () => startEdgePick(op) }, on ? tr('✓ Fertig wählen') : tr('◩ Kanten im Bild wählen')));
  if (nPick || nSkip) row.append(h('button', { class: 'btn small danger', title: tr('Alle Klicks im Bild verwerfen'), onclick: () => { op.edgePick = []; op.edgeSkip = []; bumpOp(op); if (on) edgeStates(op); renderProps(); } }, tr('Auswahl löschen')));
  grp.append(row);
}
// ---------------------------------------------------------------------------
// Kontur ab Kante: Oberkanten von Wänden im Bild anklicken (Bohrung, gerade oder geschwungene Linie), je Kante eine
// Tiefe. Gespeichert wird ein Punkt auf der Kante in Dateikoordinaten (gilt auch nach Drehen und Umspannen) und die
// Tiefe (leer = „Tiefe ab Kante“ der Operation).
const PEDGE = { opId: null, list: null };
const profileEdgeList = () => (S.project.model?.pos ? contourEdges(S.project.model.pos) : []);
function profileEdgeOf(s, list = profileEdgeList()) { const w = modelToWorld(s.p); return list.find(e => onEdge(w, e.Q)) || null; }
function profileEdgeChains(op) {
  const L = profileEdgeList();
  return (op.edgeSel || []).map(s => { const e = profileEdgeOf(s, L); return e ? { Q: e.Q, closed: e.closed, depth: s.depth ?? null } : null; }).filter(Boolean);
}
function pedgeStates(op) {
  const sel = new Set((op.edgeSel || []).map(s => profileEdgeOf(s, PEDGE.list)));
  for (const e of PEDGE.list || []) e.on = e.sharp.map(() => (sel.has(e) ? 1 : 0));
  viewer.setEdgeView(PEDGE.list); updatePickBar();
}
function startProfileEdgePick(op) {
  if (S.pickMode === 'pedges') { endPick(); renderProps(); return; }
  endPick(); toggleMeasure(false);
  if (!S.project.model) return;
  S.pickMode = 'pedges'; PEDGE.opId = op.id; PEDGE.list = profileEdgeList();
  const hint = $('#hint');
  hint.innerHTML = '';
  hint.append(tr('Kanten anklicken: gold = wird gefräst, hell = nicht. Erneut klicken = abwählen.'));
  hint.classList.add('on');
  showPickBar(() => tr('{0} Kante(n) gewählt').replace('{0}', (op.edgeSel || []).length));
  viewer.setMode('edges', { onEdge: (i) => toggleProfileEdge(op, i), onCancel: () => { endPick(); renderProps(); } });
  pedgeStates(op);
  status(tr('Kontur: {0} Kanten gefunden.').replace('{0}', PEDGE.list.length));
  renderProps();
}
function toggleProfileEdge(op, i) {
  const e = PEDGE.list?.[i]; if (!e) return;
  const sel = op.edgeSel || (op.edgeSel = []), k = sel.findIndex(s => profileEdgeOf(s, PEDGE.list) === e);
  if (k >= 0) sel.splice(k, 1); else sel.push({ p: worldToModel(edgeMid(e.Q)), depth: null });
  pedgeStates(op); bumpOp(op); updateLiftPlane(op);
  if (S.sel.kind === 'op' && S.sel.id === op.id) renderProps();
}
function edgeName(e) {
  if (!e) return tr('Kante nicht gefunden');
  const z = ` · Z ${fmt(e.zTop, 2)}`;
  if (e.kind === 'circle') return `${tr(e.hole ? 'Bohrung' : 'Zapfen')} Ø${fmt(2 * e.r, 2)}${z}`;
  return `${tr({ line: 'Linie', curve: 'Bogen', loop: 'Umlauf' }[e.kind])} ${fmt(e.len, 1)} mm${z}`;
}
function renderProfileEdges(grp, op) {
  const on = S.pickMode === 'pedges' && PEDGE.opId === op.id, sel = op.edgeSel || [], L = profileEdgeList();
  if (sel.length) grp.append(h('div', { class: 'note' }, tr('Gewählte Kanten – rechts eine eigene Tiefe eintragen oder leer lassen (dann gilt „Tiefe ab Kante“ aus dem Reiter „Höhen“: {0} mm).').replace('{0}', fmt(+op.edgeDepth || 0, 2))));
  if (!sel.length) grp.append(h('div', { class: 'note warn' }, tr('Noch keine Kante gewählt – „Kanten im Bild wählen“ und die Oberkante einer Bohrung, Linie oder Rundung anklicken.')));
  sel.forEach((s) => {
    const e = profileEdgeOf(s, L);
    const row = field({ key: 'depth', label: edgeName(e), type: 'num', unit: 'mm', step: 0.1, min: 0, tip: 'Eigene Tiefe für diese Kante. Leer = „Tiefe ab Kante“.' }, s, () => {});
    const inp = row.querySelector('input');
    if (inp) { if (s.depth == null) inp.value = ''; inp.placeholder = fmt(+op.edgeDepth || 0, 2); inp.onchange = () => { const v = parseNum(inp.value); s.depth = isFinite(v) && v > 0 ? v : null; bumpOp(op); updateLiftPlane(op); }; }
    row.querySelector('label')?.prepend(h('button', { class: 'btn small', title: tr('Diese Kante entfernen'), style: 'padding:0 5px;margin-right:6px;min-width:0', onclick: (ev) => { ev.preventDefault(); op.edgeSel = op.edgeSel.filter(o => o !== s); bumpOp(op); if (on) pedgeStates(op); updateLiftPlane(op); renderProps(); } }, '✕'));
    grp.append(row);
  });
  const lost = sel.filter(s => !profileEdgeOf(s, L)).length;
  if (lost) grp.append(h('div', { class: 'note warn' }, tr('{0} Kante(n) nicht mehr am Modell gefunden – neu anklicken.').replace('{0}', lost)));
  const row = h('div', { class: 'btnrow' },
    h('button', { class: 'btn small' + (on ? ' on' : ''), id: 'pedge-pick', title: tr('Kanten im Bild zeigen und per Klick wählen'), onclick: () => startProfileEdgePick(op) }, on ? tr('✓ Fertig wählen') : tr('◩ Kanten im Bild wählen')));
  if (sel.length) row.append(h('button', { class: 'btn small danger', title: tr('Alle gewählten Kanten verwerfen'), onclick: () => { op.edgeSel = []; bumpOp(op); if (on) pedgeStates(op); renderProps(); } }, tr('Auswahl löschen')));
  grp.append(row);
}
// Reiter Höhen bei „Kontur folgt angeklickten Kanten“: nur die gemeinsame Tiefe (die Kantenliste steht im Reiter Bereich)
function renderProfileDepth(grp, op) {
  grp.append(field({ key: 'edgeDepth', label: 'Tiefe ab Kante', type: 'num', unit: 'mm', step: 0.1, min: 0.01, img: 'bottom', tip: 'So tief wird unter jeder gewählten Kante gefräst (gemessen von der Kante). Gilt für alle Kanten ohne eigene Tiefe.' }, op, (k, v) => { op.edgeDepth = v; bumpOp(op); renderProps(); }));
  const n = (op.edgeSel || []).length, own = (op.edgeSel || []).filter(s => s.depth != null).length;
  grp.append(h('div', { class: 'note' }, n ? tr('{0} Kante(n) gewählt, davon {1} mit eigener Tiefe. Kanten wählen und eigene Tiefen: Reiter „Bereich“.').replace('{0}', n).replace('{1}', own)
    : tr('Noch keine Kante gewählt – im Reiter „Bereich“ „Kanten im Bild wählen“.')));
}
// Kontur an den Wänden des 3D-Modells: außen und innen getrennt (wie beim Ausräumen) und kleine Bohrungen auslassen.
// Gespeichert wie bisher in op.side (outer, inner, all; beide aus = none).
function renderProfileSides(grp, op) {
  const sd = op.side || 'outer';
  const sv = { outer: sd === 'outer' || sd === 'all', inner: sd === 'inner' || sd === 'all', ignoreHoles: !!op.ignoreHoles, holeDia: op.holeDia ?? 10 };
  const ch = (k, v) => {
    sv[k] = v;
    if (k === 'outer' || k === 'inner') op.side = sv.outer && sv.inner ? 'all' : sv.outer ? 'outer' : sv.inner ? 'inner' : 'none';
    else op[k] = v;
    bumpOp(op); renderProps();
  };
  grp.append(field({ key: 'outer', label: 'Außen bearbeiten', type: 'bool', img: 'sides', tip: 'Kontur rund um das Teil (Außenkontur), z. B. zum Ausschneiden oder für eine saubere Außenwand.' }, sv, ch),
    field({ key: 'inner', label: 'Innen bearbeiten', type: 'bool', img: 'sides', tip: 'Konturen in Taschen und Bohrungen des Teils. Der Fräser muss hineinpassen – kleinere Bohrungen werden von selbst ausgelassen.' }, sv, ch));
  if (!sv.outer && !sv.inner) grp.append(h('div', { class: 'note warn' }, 'Außen und innen aus: Es wird keine Kontur gefräst.'));
  if (sv.inner) {
    grp.append(field({ key: 'ignoreHoles', label: 'Bohrungen ignorieren', type: 'bool', img: 'ignoreHoles', tip: 'An: Bohrungen und kleine runde oder eckige Löcher bis zum eingestellten Durchmesser bekommen keine Kontur – z. B. weil sie später gebohrt werden. Größere Taschen werden weiter umfahren.' }, sv, ch));
    if (sv.ignoreHoles) grp.append(field({ key: 'holeDia', label: 'bis Ø', type: 'num', unit: 'mm', step: 0.5, min: 0.5, img: 'ignoreHoles', tip: 'Löcher bis zu diesem Durchmesser (bei eckigen: größte Seitenlänge) werden ausgelassen.' }, sv, ch));
  }
}
function renderBoundary(grp, op) {
  const b = op.boundary;
  if (!b.facesEx) b.facesEx = [];
  const st = stockBox();
  const holesOp = op.type === 'drill' || op.type === 'thread' || op.type === 'bore';
  const exclude = { get v() { return AREA.minus; } };
  const any = b.shapes.length || b.faces.length || b.facesEx.length;
  const hasInc = b.shapes.some(s => s.mode !== 'exclude') || b.faces.length;
  if (op.type === 'profile') {
    // Kontur: woher die Linie kommt und auf welcher Seite der Fräser fährt – direkt hier, wo gezeichnet wird
    const chP = (k, v) => { op[k] = v; bumpOp(op); renderProps(); if (k === 'contourFrom' && v === 'edges' && S.pickMode !== 'pedges') startProfileEdgePick(op); };
    const pv = { contourFrom: op.contourFrom || 'model', shapeSide: op.shapeSide || 'outside' };
    grp.append(field(PROFILE_FROM, pv, chP));
    if (pv.contourFrom === 'shape') grp.append(field(PROFILE_SIDE, pv, chP));
    if (pv.contourFrom === 'model') renderProfileSides(grp, op);
    if (pv.contourFrom === 'edges') renderProfileEdges(grp, op);
    grp.append(h('div', { class: 'note' }, pv.contourFrom === 'shape'
      ? 'Kontur: Der Fräser fährt an den orangen Formen (＋) entlang – egal, wo das Modell liegt. Rote Formen (−) und das Modell selbst werden nicht angefräst.'
      : pv.contourFrom === 'edges' ? 'Kontur ab Kante: Der Fräser fährt an der Wand unter jeder gewählten Kante entlang, von der Kante so tief wie eingestellt. Die Kanten sind der Bereich – gezeichnete Formen und gewählte Flächen gelten hier nicht.'
      : 'Kontur: Der Fräser folgt den Wänden des 3D-Modells. Gezeichnete Formen schneiden diese Kontur nur zu (orange = nur hier).'));
    // ab Kante: die Kanten sind der Bereich – Formen, Flächen und „Fräser darf“ gelten nicht (nicht anzeigen)
    if (pv.contourFrom === 'edges') return;
  }
  if (op.type === 'chamfer') grp.append(h('div', { class: 'note' }, 'Fase: Gezeichnete Formen wählen Kanten aus (Kante im orangen Bereich), „Flächen wählen“ fast nur die Kanten der angeklickten Flächen. Rot ausgesparte Stellen meidet der Fräser ganz.'));
  if (!(op.type === 'profile' && op.contourFrom === 'shape')) grp.append(h('div', { class: 'note' }, holesOp
    ? (b.shapes.length ? 'Gebohrt werden nur gewählte Bohrungen, deren Mitte im orangen Bereich und nicht im roten liegt.' : 'Optional: Mit Formen eingrenzen, welche der gewählten Bohrungen gebohrt werden (orange = nur hier, rot = hier nicht).')
    : !any ? 'Kein Bereich gewählt: das ganze Rohteil wird bearbeitet. Mit „＋ bearbeiten“ eingrenzen oder mit „− nicht bearbeiten“ Stellen aussparen.'
    : hasInc && b.shapes.some(s => s.silhouette && s.mode !== 'exclude') && (b.shapes.some(s => !s.silhouette && s.mode !== 'exclude') || b.faces.length) ? 'Bearbeitet wird nur, wo gezeichnete Formen bzw. gewählte Flächen innerhalb des 3D-Modell-Umrisses liegen (der Umriss begrenzt, die Formen wählen darin aus). Rote Stellen nicht.'
    : hasInc ? 'Bearbeitet wird nur im orangen Bereich, rote Stellen nicht (der Fräser hält dort seinen Radius Abstand).'
    : 'Bearbeitet wird alles außer den roten Stellen (der Fräser hält dort seinen Radius Abstand).'));
  // Auswahlart: positiv (bearbeiten) oder negativ (nicht bearbeiten) – gilt für Formen und Flächen
  grp.append(helpOn(h('div', { class: 'fld wide' }, h('label', {}, 'Auswahl'), h('div', { class: 'seg areamode' },
    h('button', { class: AREA.minus ? '' : 'on', id: 'area-plus', onclick: () => { AREA.minus = false; renderProps(); } }, '＋ bearbeiten'),
    h('button', { class: AREA.minus ? 'on minus' : '', id: 'area-minus', onclick: () => { AREA.minus = true; renderProps(); } }, '− nicht bearbeiten'))),
    'Auswahl', 'Was die nächste gezeichnete Form bzw. die angeklickten Flächen bedeuten. „＋ bearbeiten“ (orange): nur dort wird gefräst. „− nicht bearbeiten“ (rot): dort wird nicht gefräst – der Fräser bleibt mit seinem ganzen Durchmesser draußen, z. B. an Spannstellen oder einer fertigen Fläche. Beides lässt sich mischen.'));
  const startDraw = (mode) => {
    if (!st) return;
    viewer.setView('top');
    beginPick(mode, op, exclude);
  };
  grp.append(h('div', { class: 'btnrow' },
    h('button', { class: 'btn small', onclick: () => startDraw('rect'), title: 'In der Draufsicht ein Rechteck aufziehen' }, '▭ Rechteck'),
    h('button', { class: 'btn small', onclick: () => startDraw('circle'), title: 'Mittelpunkt klicken und Radius ziehen' }, '◯ Kreis'),
    h('button', { class: 'btn small', onclick: () => startDraw('poly'), title: 'Punkte klicken, mit Doppelklick oder Enter schließen' }, '⬠ Polygon'),
    holesOp ? null : h('button', { class: 'btn small', id: 'area-faces', onclick: () => { if (!AREA.minus && !b.shapes.length && !b.faces.length) { b.containment = 'center'; } beginPick('faces', op, exclude); }, title: 'Modellflächen anklicken: je nach Auswahl wird über diesen Flächen gefräst (＋) oder nicht (−)' }, AREA.minus ? '◩ Flächen aussparen' : '◩ Flächen wählen')));
  if (holesOp) {
    const list = h('div', { class: 'shapes' });
    b.shapes.forEach((sh, i) => list.append(h('div', { class: 'shape' }, h('span', { class: 'sw', style: `background:${sh.mode === 'exclude' ? '#ff5050' : '#ffb030'}` }), h('span', { class: 'grow' }, sh.label || { rect: 'Rechteck', circle: 'Kreis', poly: 'Polygon' }[sh.type]),
      h('button', { class: 'btn small', title: 'bearbeiten/nicht bearbeiten umschalten', onclick: () => { sh.mode = sh.mode === 'exclude' ? 'include' : 'exclude'; bumpOp(op); renderProps(); updateOverlay(); } }, sh.mode === 'exclude' ? '−' : '＋'),
      h('button', { class: 'btn small danger', title: 'entfernen', onclick: () => { b.shapes.splice(i, 1); bumpOp(op); renderProps(); updateOverlay(); } }, '✕'))));
    grp.append(list);
    const nAll = new Set(op.holes || []).size, nIn = selectedHoles(op).length;
    if (b.shapes.length) grp.append(h('div', { class: 'kv' }, h('span', {}, 'Bohrungen im Bereich'), h('span', {}, `${nIn} / ${nAll}`)));
    return;
  }
  // Schnellwahl Hälften
  const half = (which) => () => {
    const sb = st; const m = 0.5;
    const cx = (sb.xmin + sb.xmax) / 2, cy = (sb.ymin + sb.ymax) / 2;
    const r = { left: [sb.xmin - 50, sb.ymin - 50, cx, sb.ymax + 50], right: [cx, sb.ymin - 50, sb.xmax + 50, sb.ymax + 50], front: [sb.xmin - 50, sb.ymin - 50, sb.xmax + 50, cy], back: [sb.xmin - 50, cy, sb.xmax + 50, sb.ymax + 50] }[which];
    b.shapes.push({ type: 'rect', mode: AREA.minus ? 'exclude' : 'include', x0: r[0], y0: r[1], x1: r[2], y1: r[3] });
    if (!AREA.minus) b.containment = 'center'; void m;
    bumpOp(op); renderProps(); updateOverlay();
  };
  grp.append(h('div', { class: 'btnrow' }, h('span', { style: 'color:var(--dim);font-size:12px;align-self:center' }, 'Schnell:'),
    h('button', { class: 'btn small', onclick: half('left') }, 'linke Hälfte'), h('button', { class: 'btn small', onclick: half('right') }, 'rechte'),
    h('button', { class: 'btn small', onclick: half('front') }, 'vordere'), h('button', { class: 'btn small', onclick: half('back') }, 'hintere')));
  // Außen / innen getrennt ein- und ausschalten (Adaptiv, Rest, 3D-Tasche)
  if (['adaptive', 'rest', 'pocket'].includes(op.type)) {
    const sv = { outer: b.outer !== false, inner: b.inner !== false };
    const chS = (k, v) => { b[k] = v; bumpOp(op); renderProps(); };
    grp.append(field({ key: 'outer', label: 'Außen bearbeiten', type: 'bool', img: 'sides', tip: 'Alles, was von der Seite zugänglich ist: um das Modell herum, Absätze und Flansche außen, offene Nuten.' }, sv, chS),
      field({ key: 'inner', label: 'Innen bearbeiten', type: 'bool', img: 'sides', tip: 'Vom Modell ringsum umschlossene Bereiche: Taschen, Nuten und Vertiefungen im Modell. Der Fräser muss dort hineinpassen (Ø + 2 × Aufmaß seitlich).' }, sv, chS));
    if (!sv.outer && !sv.inner) grp.append(h('div', { class: 'note warn' }, 'Außen und innen aus: Es wird nichts bearbeitet.'));
    // nur innen: wie weit „innen“ reicht (Taschen / mit engen Ausläufern / alles innerhalb des Randes)
    if (sv.inner && !sv.outer) grp.append(field({ key: 'innerMode', label: 'Innen fräsen', type: 'sel', img: 'innerMode', options: [['pocket', 'nur Taschen'], ['free', 'Taschen mit engen Ausläufern'], ['all', 'alles innerhalb des Randes']],
      tip: 'Wie weit „innen“ reicht. „nur Taschen“ (Standard): nur über Vertiefungen, in die der Fräser bis zum Boden kommt. „Taschen mit engen Ausläufern“: dazu schmale Ecken und Zacken der Tasche, in die der Fräser nicht ganz hineinkommt – dort bis auf Randhöhe. „alles innerhalb des Randes“: auch der Rand selbst und erhöhte flache Stellen innerhalb (z. B. Blatt mit breitem Rand). Niedrigere Flansche außen und alles außerhalb des Umrisses bleiben immer stehen.' },
      { innerMode: ['pocket', 'free', 'all'].includes(b.innerMode) ? b.innerMode : 'pocket' }, (k, v) => { b.innerMode = v; bumpOp(op); renderProps(); }));
  }
  // Schnellwahl: nur um das Modell herum (3D-Modell-Umriss von oben + Abstand), z. B. wenn das Rohteil viel größer ist.
  // Abstand 0 = genau der Umriss, negativ = Umriss nach innen verkleinert (z. B. nur die Oberseite).
  {
    const t = getTool(op.toolId), minOff = op.type === 'face' ? 0 : t ? Math.round((t.diameter + Math.max(0, +op.stockRadial || 0) + 0.2) * 10) / 10 : 0;
    const sv = { silOffset: b.silOffset ?? Math.max(10, minOff) };
    const hasSil = b.shapes.some(s => s.silhouette);
    const apply = () => {
      const off = +sv.silOffset || 0;
      b.silOffset = off;
      const polys = silhouetteShapes(S.project.model.pos, off);
      b.shapes = b.shapes.filter(s => !s.silhouette);
      for (const pts of polys) b.shapes.push({ type: 'poly', mode: 'include', pts, silhouette: true, label: `3D-Modell-Umriss ${off < 0 ? '−' : '+'} ${decStr(Math.abs(off))} mm` });
      if (!polys.length) toast('Der Umriss ist bei diesem Abstand leer.', 'warn');
      // Planen: der Planfräser darf um seinen Radius hinaus (sonst bleibt am Rand ein Streifen bzw. bei kleinem Abstand
      // fast nichts übrig); alle anderen bleiben ganz innerhalb
      b.containment = op.type === 'face' ? 'outside' : 'inside';
      bumpOp(op); renderProps(); updateOverlay();
    };
    grp.append(field({ key: 'silOffset', label: '3D-Modell-Umriss + Abstand', type: 'num', unit: 'mm', step: 1, img: 'silhouette',
      tip: 'Nur um das 3D-Modell herum bearbeiten: Umriss des Modells von oben, um diesen Abstand vergrößert (0 = genau der Umriss, negativ = nach innen verkleinert). Der Fräser bleibt innerhalb (Begrenzung „innen“). Praktisch, wenn das Rohteil viel größer ist als das Modell.' },
      sv, (k, v) => { sv.silOffset = v; b.silOffset = v; if (hasSil) apply(); }));
    grp.append(h('div', { class: 'btnrow' }, h('button', { class: 'btn small', onclick: apply, title: 'Umriss mit diesem Abstand als Bereich übernehmen' }, hasSil ? '⬚ 3D-Modell-Umriss erneuern' : '⬚ 3D-Modell-Umriss übernehmen')));
    if (hasSil && (b.silOffset ?? 0) < minOff) grp.append(h('div', { class: 'note warn' }, tr('Unter {0} mm Abstand passt der Fräser nicht ganz um das Modell – die Seitenwände werden dann nicht oder nur teilweise bearbeitet.').replace('{0}', decStr(minOff))));
  }
  // Liste
  const list = h('div', { class: 'shapes' });
  const names = { rect: 'Rechteck', circle: 'Kreis', poly: 'Polygon' };
  b.shapes.forEach((s, i) => {
    const desc = s.type === 'rect' ? `${fmt(Math.abs(s.x1 - s.x0), 1)} × ${fmt(Math.abs(s.y1 - s.y0), 1)} mm` : s.type === 'circle' ? `Ø ${fmt(s.r * 2, 1)} mm` : `${s.pts.length} Punkte`;
    list.append(h('div', { class: 'shape' }, h('span', { class: 'sw', style: `background:${s.mode === 'exclude' ? '#ff5050' : '#ffb030'}` }), h('span', { class: 'grow' }, s.label || `${names[s.type]} ${desc}`),
      s.silhouette ? null : h('button', { class: 'btn small' + (AREA.edit === s ? ' on' : ''), title: 'Maße und Lage ändern', onclick: () => { AREA.edit = AREA.edit === s ? null : s; renderProps(); } }, '✎'),
      h('button', { class: 'btn small', title: 'bearbeiten/nicht bearbeiten umschalten', onclick: () => { s.mode = s.mode === 'exclude' ? 'include' : 'exclude'; bumpOp(op); renderProps(); updateOverlay(); } }, s.mode === 'exclude' ? '−' : '＋'),
      h('button', { class: 'btn small danger', title: 'entfernen', onclick: () => { b.shapes.splice(i, 1); bumpOp(op); renderProps(); updateOverlay(); } }, '✕')));
    if (AREA.edit === s) list.append(shapeEditor(op, s));
  });
  if (b.faces.length) list.append(h('div', { class: 'shape' }, h('span', { class: 'sw', style: 'background:#ff9a20' }), h('span', { class: 'grow' }, `${b.faces.length} Fläche(n) gewählt`),
    h('button', { class: 'btn small', title: 'Höhen auf die gewählten Flächen setzen', onclick: () => facesToHeights(op) }, 'Höhen daraus'),
    h('button', { class: 'btn small danger', onclick: () => { b.faces = []; bumpOp(op); renderProps(); updateOverlay(); } }, '✕')));
  if (b.facesEx.length) list.append(h('div', { class: 'shape' }, h('span', { class: 'sw', style: 'background:#ff5050' }), h('span', { class: 'grow' }, tr('{0} Fläche(n) ausgespart').replace('{0}', b.facesEx.length)),
    h('button', { class: 'btn small danger', onclick: () => { b.facesEx = []; bumpOp(op); renderProps(); updateOverlay(); } }, '✕')));
  grp.append(list);
  if (any) grp.append(h('div', { class: 'btnrow' }, h('button', { class: 'btn small', onclick: () => { b.shapes = []; b.faces = []; b.facesEx = []; bumpOp(op); renderProps(); updateOverlay(); } }, 'Ganzes Rohteil (alles entfernen)')));
}
const PROFILE_FROM = { key: 'contourFrom', label: 'Kontur folgt', type: 'sel', img: 'side', options: [['model', 'den Wänden des 3D-Modells'], ['shape', 'der gezeichneten Form'], ['edges', 'angeklickten Kanten']], tip: '„Wänden des 3D-Modells“: rund um das Teil bzw. an Taschen und Bohrungen. „gezeichneten Form“: an Rechteck, Kreis, Polygon oder 3D-Modell-Umriss aus dem Reiter „Bereich“ (orange, ＋) – z. B. zum Ausschneiden oder für eine Nut, auch neben dem Modell.' };
const PROFILE_SIDE = { key: 'shapeSide', label: 'Fräser fährt', type: 'sel', img: 'side', options: [['outside', 'außen an der Form'], ['inside', 'innen in der Form'], ['on', 'auf der Linie (Mitte)']], tip: '„außen“: Die Form bleibt stehen (z. B. Teil ausschneiden). „innen“: Die Form wird ausgefräst bis zum Rand (Loch, Tasche ohne Ausräumen der Mitte). „auf der Linie“: Die Fräsermitte fährt genau die Linie ab (Nut, Trennschnitt).' };
// Auswahlart im Reiter „Bereich“ (bleibt beim Neuzeichnen des Panels erhalten)
const AREA = { minus: false, edit: null };
// Maße einer Bereichsform ändern: Mitte, Breite/Länge (Rechteck, Polygon: um die Mitte gestreckt) bzw. Durchmesser.
// Im Bild: Form ziehen = verschieben, an den Griffpunkten ziehen = Ecke, Radius bzw. einzelnen Eckpunkt ändern.
function shapeEditor(op, s) {
  const box = () => { const p = s.type === 'circle' ? [[s.cx - s.r, s.cy - s.r], [s.cx + s.r, s.cy + s.r]] : s.type === 'rect' ? [[s.x0, s.y0], [s.x1, s.y1]] : s.pts;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of p) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } return [x0, y0, x1, y1]; };
  const done = () => { bumpOp(op); updateOverlay(); renderProps(); };
  const [x0, y0, x1, y1] = box(), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const setCenter = (nx, ny) => { const [a, b2, c, d] = box(); moveShape(s, nx - (a + c) / 2, ny - (b2 + d) / 2); done(); };
  const scale = (fx, fy) => {
    const [a, b2, c, d] = box(), mx = (a + c) / 2, my = (b2 + d) / 2;
    if (s.type === 'rect') { s.x0 = mx + (s.x0 - mx) * fx; s.x1 = mx + (s.x1 - mx) * fx; s.y0 = my + (s.y0 - my) * fy; s.y1 = my + (s.y1 - my) * fy; }
    else if (s.pts) s.pts = s.pts.map(([x, y]) => [mx + (x - mx) * fx, my + (y - my) * fy]);
    done();
  };
  const TIPS = { 'Mitte X': 'Lage der Form: Mitte in X (Mitte des umschließenden Rechtecks). Die ganze Form wird verschoben.', 'Mitte Y': 'Lage der Form: Mitte in Y (Mitte des umschließenden Rechtecks). Die ganze Form wird verschoben.',
    'Durchmesser': 'Größe des Kreises; die Mitte bleibt.', 'Breite (X)': 'Größe in X; die Form wird um ihre Mitte gestreckt bzw. gestaucht.', 'Länge (Y)': 'Größe in Y; die Form wird um ihre Mitte gestreckt bzw. gestaucht.' };
  const row = (label, val, set, min = -Infinity) => helpOn(h('div', { class: 'fld' }, h('label', {}, label), h('div', { class: 'inp' }, numInput(+val.toFixed(3), set, 0.5, min), h('span', { class: 'unit' }, 'mm'))), label, TIPS[label]);
  const W = x1 - x0, L = y1 - y0;
  const rows = [row('Mitte X', cx, (v) => setCenter(v, cy)), row('Mitte Y', cy, (v) => setCenter(cx, v))];
  if (s.type === 'circle') rows.push(row('Durchmesser', 2 * s.r, (v) => { s.r = Math.max(0.05, v / 2); done(); }, 0.1));
  else rows.push(row('Breite (X)', W, (v) => scale(Math.max(0.1, v) / Math.max(1e-6, W), 1), 0.1), row('Länge (Y)', L, (v) => scale(1, Math.max(0.1, v) / Math.max(1e-6, L)), 0.1));
  return h('div', { class: 'shedit' }, ...rows, h('div', { class: 'hint' }, s.type === 'poly' ? 'Im Bild: Form ziehen = verschieben, an einem Eckpunkt ziehen = nur diesen Punkt verschieben.' : s.type === 'circle' ? 'Im Bild: Form ziehen = verschieben, am Punkt auf dem Rand ziehen = Größe ändern.' : 'Im Bild: Form ziehen = verschieben, an einer Ecke ziehen = Größe ändern (die gegenüberliegende Ecke bleibt).'));
}
// --- Bohrungen wählen ---
// Bohrungen im Bild wählen: alle erkannten Bohrungen (bzw. Zapfen beim Gewinde) als Ring an der Oberkante – gold =
// wird gebohrt, hell = nicht, grün = unter der Maus. Klick auf den Ring oder die Bohrungswand schaltet um (op.holes).
const HOLEV = { opId: null, list: null };
const holePicking = (op) => S.pickMode === 'holeview' && HOLEV.opId === op.id;
function holeStates(op) {
  if (!HOLEV.list) return;
  const sel = new Set(selectedHoles(op));
  for (const e of HOLEV.list) e.on = e.sharp.map(() => (sel.has(e.hole) ? 1 : 0));
  viewer.setEdgeView(HOLEV.list); updatePickBar();
}
function toggleHole(op, hh) {
  const set = new Set(op.holes || []);
  if (hh.groups.some(g => set.has(g))) op.holes = [...set].filter(g => !hh.groups.includes(g)); else op.holes = [...set, hh.groups[0]];
  bumpOp(op); holeStates(op); renderProps(); updateOverlay();
}
function startHolePick(op) {
  if (holePicking(op)) { endPick(); renderProps(); return; }
  endPick(); toggleMeasure(false);
  const avail = modelHoles().filter(hh => (op.type !== 'drill' && op.type !== 'bore') || hh.internal);
  if (!avail.length) { toast('Im Modell wurden keine zylindrischen Bohrungen gefunden (senkrechte Bohrungen mit rundem Querschnitt).', 'warn'); return; }
  S.pickMode = 'holeview'; HOLEV.opId = op.id;
  HOLEV.list = avail.map(hh => {
    const n = 64, Q = [];
    for (let k = 0; k <= n; k++) { const a = k / n * 2 * Math.PI; Q.push(hh.cx + hh.r * Math.cos(a), hh.cy + hh.r * Math.sin(a), hh.zmax); }
    return { Q, sharp: new Array(n).fill(1), on: new Array(n).fill(0), hole: hh };
  });
  const hint = $('#hint');
  hint.innerHTML = '';
  hint.append(tr('Bohrungen anklicken: gold = wird gebohrt, hell = nicht. Erneut klicken schaltet um.'));
  hint.classList.add('on');
  showPickBar(() => tr('{0} Bohrung(en) gewählt').replace('{0}', selectedHoles(op).length));
  viewer.setMode('edges', {
    onEdge: (i) => toggleHole(op, HOLEV.list[i].hole),
    // daneben: Wand der Bohrung anklicken wie bisher
    onFace: (f) => {
      const hh = avail.find(o => o.groups.includes(f.group));
      if (!hh) { toast('Hier ist keine Bohrung – bitte die runde Wand der Bohrung anklicken.', 'warn'); return; }
      toggleHole(op, hh);
    },
    onCancel: () => { endPick(); renderProps(); },
  });
  holeStates(op);
  renderProps();
}
function renderHoles(grp, op) {
  if (holePicking(op)) holeStates(op);
  const all = modelHoles();
  const sel = selectedHoles(op);
  const internalOnly = op.type === 'drill' || op.type === 'bore';
  const avail = all.filter(hh => !internalOnly || hh.internal);
  grp.append(h('div', { class: 'note' }, avail.length ? `${avail.length} ${internalOnly ? 'Bohrung(en)' : 'Bohrung(en)/Zapfen'} im Modell erkannt. Ausgewählte sind orange markiert.` : 'Im Modell wurden keine zylindrischen Bohrungen gefunden (senkrechte Bohrungen mit rundem Querschnitt).'));
  grp.append(h('div', { class: 'btnrow' },
    h('button', { class: 'btn small' + (holePicking(op) ? ' on' : ''), id: 'hole-pick', onclick: () => startHolePick(op), title: tr('Alle erkannten Bohrungen im Bild zeigen und per Klick wählen') }, holePicking(op) ? tr('✓ Fertig wählen') : '◉ Bohrungen anklicken'),
    h('button', { class: 'btn small', onclick: () => { op.holes = avail.map(hh => hh.groups[0]); bumpOp(op); renderProps(); updateOverlay(); } }, 'Alle'),
    h('button', { class: 'btn small', onclick: () => { op.holes = []; bumpOp(op); renderProps(); updateOverlay(); } }, 'Keine')));
  // Suche nach Durchmesser
  const dmin = h('input', { class: 'text', value: '', placeholder: 'von', style: 'width:60px' }), dmax = h('input', { class: 'text', value: '', placeholder: 'bis', style: 'width:60px' });
  const t = getTool(op.toolId);
  if (t) { const d = op.type === 'thread' ? (+op.threadDiameter - +op.pitch) : t.diameter; if (op.type === 'bore') { dmin.value = fmt(d * 1.25); dmax.value = fmt(d * 20); } else { dmin.value = fmt(d - 0.2); dmax.value = fmt(d + 0.2); } }
  grp.append(helpOn(h('div', { class: 'fld' }, h('label', {}, 'Ø-Bereich suchen'),
    h('div', { style: 'display:flex;gap:4px;align-items:center' }, dmin, dmax, h('button', { class: 'btn small', onclick: () => {
      const a = parseNum(dmin.value), b = parseNum(dmax.value);
      const f = avail.filter(hh => hh.r * 2 >= a - 1e-6 && hh.r * 2 <= b + 1e-6);
      op.holes = f.map(hh => hh.groups[0]); bumpOp(op); renderProps(); updateOverlay();
      toast(`${f.length} gefunden.`, f.length ? 'ok' : 'warn');
    } }, 'Suchen'))), 'Ø-Bereich suchen', 'Alle Bohrungen mit einem Durchmesser in diesem Bereich auswählen.'));
  const list = h('div', { class: 'shapes' });
  sel.forEach((hh, i) => list.append(h('div', { class: 'shape' }, h('span', { class: 'sw', style: 'background:#ff9a20' }),
    h('span', { class: 'grow' }, `${i + 1}. ${hh.internal ? 'Bohrung' : 'Zapfen'} Ø${fmt(hh.r * 2, 2)}  Tiefe ${fmt(hh.zmax - hh.zmin, 2)}  ${hh.zmin <= modelBox().zmin + 0.01 && hh.internal ? 'durch' : ''}`),
    h('button', { class: 'btn small danger', onclick: () => { op.holes = (op.holes || []).filter(g => !hh.groups.includes(g)); bumpOp(op); renderProps(); updateOverlay(); } }, '✕'))));
  if (!sel.length) list.append(h('div', { class: 'note warn' }, 'Noch nichts gewählt.'));
  grp.append(list);
  if (op.type === 'thread' && sel.length) {
    const sg = suggestThread(sel[0].r * 2, sel[0].internal);
    if (sg && (sg.D !== +op.threadDiameter || sg.P !== +op.pitch)) grp.append(h('div', { class: 'note warn' }, `Die Bohrung Ø${fmt(sel[0].r * 2)} passt zu M${fmt(sg.D)} × ${fmt(sg.P)}.`, h('button', { class: 'btn small', style: 'margin-left:6px', onclick: () => { op.threadPreset = String(sg.D); op.threadDiameter = sg.D; op.pitch = sg.P; bumpOp(op); renderProps(); } }, 'Übernehmen')));
  }
}
function facesToHeights(op) {
  const m = S.project.model; const G = m.groups; const set = new Set(op.boundary.faces);
  let zmin = Infinity, zmax = -Infinity;
  for (let t = 0; t < G.length; t++) if (set.has(G[t])) for (let k = 0; k < 3; k++) { const z = m.pos[t * 9 + k * 3 + 2]; if (z < zmin) zmin = z; if (z > zmax) zmax = z; }
  if (!isFinite(zmin)) return;
  op.bottomMode = 'value'; op.bottom = Math.round(zmin * 1000) / 1000;
  bumpOp(op); renderProps();
  toast(`Unterkante auf Z ${fmt(zmin, 3)} gesetzt (tiefster Punkt der Auswahl).`, 'ok');
}
function triOfGroups(groupsSet) {
  const G = S.project.model.groups, out = [];
  for (let t = 0; t < G.length; t++) if (groupsSet.has(G[t])) out.push(t);
  return out;
}
function beginPick(mode, op, exclude) {
  toggleMeasure(false);
  const st = stockBox();
  S.pickMode = mode;
  const hint = $('#hint');
  const txt = { rect: 'Rechteck aufziehen (linke Maustaste ziehen).', circle: 'Mittelpunkt anklicken und Radius ziehen.', poly: 'Punkte anklicken – Doppelklick oder Enter schließt das Polygon.', faces: 'Flächen anklicken (erneut klicken = abwählen).' }[mode];
  hint.innerHTML = ''; hint.append(txt, h('button', { class: 'btn small primary', onclick: endPick }, 'Fertig'));
  hint.classList.add('on');
  const done = () => { bumpOp(op); renderProps(); updateOverlay(); };
  viewer.setMode(mode === 'faces' ? 'faces' : mode, {
    z: st.zmax, snap: 0,
    onShape: (s) => {
      s.mode = exclude.v ? 'exclude' : 'include'; op.boundary.shapes.push(s);
      // Kontur: Die erste gezeichnete Form wird zur Kontur (außen herum), solange noch nichts gewählt war
      if (op.type === 'profile' && s.mode === 'include' && op.contourFrom === undefined) { op.contourFrom = 'shape'; op.shapeSide = op.shapeSide || 'outside'; toast(tr('Kontur folgt jetzt der gezeichneten Form (außen). Umstellen: oben im Reiter „Bereich“.'), 'ok', 5000); }
      done(); endPick();
    },
    onFace: (f) => {
      // positive Auswahl in faces, negative in facesEx; eine Fläche ist immer nur in einer der beiden
      const b = op.boundary, key = exclude.v ? 'facesEx' : 'faces', other = exclude.v ? 'faces' : 'facesEx';
      const set = new Set(b[key] || []);
      if (set.has(f.group)) set.delete(f.group); else set.add(f.group);
      b[key] = [...set];
      b[other] = (b[other] || []).filter(g => g !== f.group);
      b.facesTri = undefined;
      viewer.setSelectedFaces(b.faces, b.facesEx);
      bumpOp(op); renderProps();
    },
    onCancel: endPick,
  });
}
// Auswahl im Bild (Kanten, Bohrungen): unten in der Ansicht eine Leiste mit der Anzahl und „Auswahl fertig“ – solange
// gewählt wird. count() liefert den Text (z. B. „3 Kanten gewählt“).
const PICKBAR = { count: null };
function showPickBar(count) {
  PICKBAR.count = count;
  let el = document.getElementById('pickbar');
  if (!el) { el = h('div', { id: 'pickbar' }); $('#hint').after(el); }
  el.innerHTML = '';
  el.append(h('span', { class: 'pb-n' }, ''), h('button', { class: 'btn primary', id: 'pick-done', title: tr('Auswahl beenden (Esc)'), onclick: () => { endPick(); renderProps(); } }, tr('✓ Auswahl fertig')));
  el.classList.add('on'); updatePickBar();
}
function updatePickBar() {
  const el = document.getElementById('pickbar'); if (!el || !PICKBAR.count) return;
  const n = el.querySelector('.pb-n'); if (n) n.textContent = PICKBAR.count();
}
function hidePickBar() { PICKBAR.count = null; document.getElementById('pickbar')?.classList.remove('on'); }
export function endPick() {
  hidePickBar();
  if (!S.pickMode) return;
  if (S.pickMode === 'edges') { viewer.setEdgeView(null); EDGES.opId = null; EDGES.list = null; }
  if (S.pickMode === 'pedges') { viewer.setEdgeView(null); PEDGE.opId = null; PEDGE.list = null; }
  if (S.pickMode === 'holeview') { viewer.setEdgeView(null); HOLEV.opId = null; HOLEV.list = null; }
  S.pickMode = null;
  viewer.setMode('orbit');
  $('#hint').classList.remove('on');
}

// ---------------------------------------------------------------------------
// Messen: zwei Dinge anklicken – Punkt (Ecke, Mitte, Kreismitte, Bohrungsboden, Rohteil), Kante (ganze gerade Kante)
// oder ebene Fläche. Gemessen wird der kürzeste Abstand (Fläche–Fläche parallel: Wandstärke, Tiefe), sonst der Winkel.
const MEAS = { on: false, ents: [], pts: [], hover: null, hoverEnt: null, circle: null, kind: '', res: null };
const MEAS_SNAP = [['corner', 'Ecken'], ['mid', 'Mitten'], ['circle', 'Kreise'], ['edge', 'Kanten'], ['stock', 'Rohteil']];
const ROH_KIND = { 'Ecke': 'Rohteil-Ecke', 'Kantenmitte': 'Rohteil-Kantenmitte', 'Flächenmitte': 'Rohteil-Flächenmitte', 'Kreismitte': 'Rohteil-Kreismitte', 'Randpunkt': 'Rohteil-Randpunkt' };
const V3 = (v) => [v.x, v.y, v.z];
// Fangtreffer → Messding: Kante (Gerade), ebene Fläche (Ebene der ganzen Fläche) oder Punkt (mit Kreis für „Rand zu Rand“)
function measEnt(snap) {
  if (!snap) return null;
  const p = V3(snap.p);
  if (snap.kind === 'Kante' && snap.seg) return { type: 'line', a: snap.seg.slice(0, 3), b: snap.seg.slice(3, 6), p, kind: 'Kante' };
  if (snap.kind === 'Fläche' && snap.g !== undefined) {
    const pl = viewer.facePlane(snap.g);
    if (pl?.planar) return { type: 'plane', q: pl.q, n: pl.n, p, g: snap.g, kind: 'Fläche' };
    return { type: 'pt', p, g: snap.g, kind: 'Punkt auf gewölbter Fläche' };
  }
  const c = snap.snapCircle;
  return { type: 'pt', p, kind: snap.kind, circle: c ? { r: c.r, n: snap.n || null } : null };
}
// Ergebnis für zwei Dinge. Liegen sie aufeinander (Punkt auf der Fläche, zweimal dieselbe Fläche/Kante): Abstand der
// beiden Klickpunkte – so misst man auch zwischen zwei Stellen auf einer Fläche
function measResult(e1, e2) {
  let r = measureEntities(e1, e2);
  if (!r) return null;
  if (!(e1.type === 'pt' && e2.type === 'pt') && !r.meet && r.dist < 1e-3) r = Object.assign(measureEntities({ type: 'pt', p: e1.p }, { type: 'pt', p: e2.p }), { same: true });
  return r;
}
function measDraw() {
  const E = MEAS.ents, lines = [];
  for (const e of E) if (e.type === 'line') lines.push({ a: e.a, b: e.b, col: 0xffb020 });
  const he = MEAS.hoverEnt;
  if (he?.type === 'line') lines.push({ a: he.a, b: he.b, col: 0x40e090 });
  viewer.setMeasureFaces(E.filter(e => e.type === 'plane').map(e => e.g), he?.type === 'plane' ? he.g : -1);
  viewer.setMeasure(MEAS.pts, MEAS.hover, MEAS.ring, null, lines);
}
export function toggleMeasure(force) {
  const on = force !== undefined ? force : !MEAS.on;
  if (on === MEAS.on) return;
  if (on) {
    endPick();
    Object.assign(MEAS, { on: true, ents: [], pts: [], hover: null, hoverEnt: null, circle: null, res: null, ring: null });
    if (!SETTINGS.measSnap) SETTINGS.measSnap = {};
    viewer.setMode('measure', {
      snapMask: SETTINGS.measSnap,
      stockPts: stockSnapPts().map(s => ({ p: s.p, kind: ROH_KIND[s.kind] || s.kind })),
      onHover: (snap) => {
        const he = measEnt(snap);
        MEAS.hoverEnt = he; MEAS.kind = snap ? (he?.type === 'plane' ? tr('Fläche') : snap.kind) : '';
        // Kante/Fläche unter der Maus: hervorgehoben statt Punkt
        MEAS.hover = snap && he?.type === 'pt' ? snap.p : null; MEAS.hoverCircle = snap?.circle || null; MEAS.ring = snapRing(snap);
        measDraw(); renderMeasure();
      },
      onPick: (snap) => {
        const e = measEnt(snap);
        if (!e) return;
        if (MEAS.ents.length >= 2) { MEAS.ents = []; MEAS.circle = null; }
        MEAS.ents.push(e); MEAS.circle = snap.circle || MEAS.circle;
        MEAS.res = MEAS.ents.length === 2 ? measResult(MEAS.ents[0], MEAS.ents[1]) : null;
        const P = (a) => new THREE_V(a);
        if (MEAS.res) MEAS.pts = MEAS.res.meet && !(MEAS.ents[0].type === 'pt' && MEAS.ents[1].type === 'pt') ? [P(MEAS.res.pa)] : [P(MEAS.res.pa), P(MEAS.res.pb)];
        else MEAS.pts = MEAS.ents.filter(x => x.type === 'pt').map(x => P(x.p));
        MEAS.ring = null; measDraw(); renderMeasure();
      },
      onCancel: () => toggleMeasure(false),
    });
  } else {
    MEAS.on = false;
    viewer.setMode('orbit'); viewer.setMeasure([], null); viewer.setMeasureFaces([]);
  }
  document.getElementById('tb-messen')?.classList.toggle('on', MEAS.on);
  document.getElementById('nav-messen')?.classList.toggle('on', MEAS.on);
  renderMeasure();
}
// Punkt als Vector3 (für die Anzeige) – ohne THREE hier einzubinden: vom Fangpunkt des Viewers abgeleitet
function THREE_V(a) { const v = viewer.camera.position.clone(); v.set(a[0], a[1], a[2]); return v; }
function measClear() { MEAS.ents = []; MEAS.pts = []; MEAS.res = null; MEAS.circle = null; measDraw(); renderMeasure(); }
// Zeile je angeklicktem Ding: Art und das Wichtigste dazu
function measEntText(e, P) {
  const inf = entityInfo(e);
  if (e.type === 'line') return `${tr('Kante')} · ${tr('Länge')} ${fmt(inf.length, 3)} mm` + (inf.tilt > 0.05 && inf.tilt < 89.95 ? ` · ${fmt(inf.tilt, 2)}° ${tr('steigend')}` : '');
  if (e.type === 'plane') return `${tr('Fläche')} · ` + (inf.tilt < 0.05 ? tr('waagerecht') : inf.tilt > 89.95 ? tr('senkrecht') : `${tr('Neigung')} ${fmt(inf.tilt, 2)}°`);
  return `${tr(e.kind)} · ${P(e.p)}`;
}
function renderMeasure() {
  const box = $('#measbox'), lab = $('#measlabel');
  if (!MEAS.on) { box.hidden = true; lab.hidden = true; return; }
  box.hidden = false;
  const o = originPoint();
  const P = (p) => `X ${fmt(p[0] - o[0], 3)}  Y ${fmt(p[1] - o[1], 3)}  Z ${fmt(p[2] - o[2], 3)}`;
  const rows = [];
  const kv = (k, v, cls = '') => rows.push(h('span', { class: 'mk' }, k), h('span', { class: 'mv ' + cls }, v));
  const [e1, e2] = MEAS.ents;
  if (e1) kv('1', measEntText(e1, P));
  if (e2) kv('2', measEntText(e2, P));
  const r = MEAS.res;
  if (r) {
    const both = e1.type === 'pt' && e2.type === 'pt', types = [e1.type, e2.type].sort().join('-');
    if (r.meet && !both) {
      kv(types === 'plane-plane' ? 'Winkel der Flächen' : types === 'line-line' ? 'Winkel der Kanten' : 'Winkel Kante–Fläche', fmt(r.ang, 2) + '°', 'big');
      if (types !== 'plane-plane') kv(types === 'line-plane' ? 'Durchstoßpunkt' : 'Schnittpunkt', P(r.pa));
    } else {
      const lbl = r.same ? (types === 'pt-pt' ? 'Abstand' : 'Abstand der Klickpunkte')
        : both ? 'Abstand'
        : types === 'plane-plane' ? 'Abstand der Flächen'
        : types === 'line-line' ? (r.parallel ? 'Abstand der Kanten' : 'Kürzester Abstand')
        : types === 'line-plane' ? 'Abstand Kante–Fläche'
        : types === 'plane-pt' ? 'Abstand senkrecht zur Fläche' : 'Abstand zur Kante (senkrecht)';
      kv(lbl, fmt(r.dist, 3) + ' mm', 'big');
      const [a, b] = [r.pa, r.pb];
      kv('ΔX', fmt(Math.abs(b[0] - a[0]), 3) + ' mm', 'cx'); kv('ΔY', fmt(Math.abs(b[1] - a[1]), 3) + ' mm', 'cy'); kv('ΔZ', fmt(Math.abs(b[2] - a[2]), 3) + ' mm', 'cz');
      if (both) kv('Abstand XY', fmt(Math.hypot(b[0] - a[0], b[1] - a[1]), 3) + ' mm');
      if (r.same && types !== 'pt-pt') rows.push(h('span', { class: 'mk' }), h('span', { class: 'mv' }, tr(types === 'plane-plane' ? 'Gleiche Ebene – Abstand der beiden Klickpunkte.' : types === 'line-line' ? 'Gleiche Kante – Abstand der beiden Klickpunkte.' : 'Liegt darauf – Abstand der beiden Klickpunkte.')));
      if (types === 'line-line' && !r.parallel) kv('Winkel der Kanten', fmt(r.ang, 2) + '°');
    }
    if (r.rim !== undefined && r.rim > 0) kv(both ? 'Rand zu Rand' : 'Rand bis ' + (types.includes('plane') ? 'Fläche' : 'Kante'), fmt(r.rim, 3) + ' mm', 'big');
  }
  const circ = MEAS.hoverCircle || MEAS.circle;
  if (circ) kv('Kreis', `Ø ${fmt(circ.r * 2, 3)} mm  (R ${fmt(circ.r, 3)})` + (circ.through ? ' · ' + tr('durchgehend') : circ.depth ? ' · ' + tr('Tiefe') + ' ' + fmt(circ.depth, 3) + ' mm' : ''), 'big');
  box.innerHTML = '';
  box.append(h('div', { class: 'mh2' }, h('b', {}, 'Messen'), h('span', { class: 'mhint' }, MEAS.hover || MEAS.hoverEnt ? `${tr('rastet ein')}: ${tr(MEAS.kind)}` : ''),
    h('button', { class: 'btn small', onclick: measClear }, 'Neu'),
    h('button', { class: 'btn small', onclick: () => toggleMeasure(false) }, 'Beenden')));
  // Fangen je Art ein/aus (gemerkt); Umschalt = einmal ohne Fangen
  const ms = SETTINGS.measSnap || {};
  box.append(h('div', { class: 'msnap', title: 'Worauf der Punkt einrastet. Umschalt halten: genau unter der Maus, ohne Einrasten.' }, h('span', { class: 'mk' }, 'Fangen'),
    ...MEAS_SNAP.map(([k, t]) => h('button', { class: 'chip' + (ms[k] !== false ? ' on' : ''), 'data-snap': k, onclick: () => { ms[k] = ms[k] === false; SETTINGS.measSnap = ms; storeSettings(); renderMeasure(); } }, t))));
  if (!rows.length) box.append(h('div', { class: 'mhint2' }, 'Zwei Dinge anklicken: Punkte (Ecke, Mitte, Kreismitte, Bohrungsboden, außerhalb des Modells das Rohteil), Kanten oder Flächen. Gemessen wird der kürzeste Abstand – bei zwei parallelen Flächen z. B. die Wandstärke –, sonst der Winkel. Umschalt: ohne Einrasten.'));
  else box.append(h('div', { class: 'mgrid' }, ...rows));
  if (MEAS.ents.length === 1) box.append(h('div', { class: 'mhint2' }, 'Zweites Ding anklicken (Punkt, Kante oder Fläche).'));
  placeMeasureLabel();
}
function placeMeasureLabel() {
  const lab = $('#measlabel'), r = MEAS.res;
  if (!MEAS.on || !r || !MEAS.pts.length) { lab.hidden = true; return; }
  const m = MEAS.pts.length === 2 ? MEAS.pts[0].clone().add(MEAS.pts[1]).multiplyScalar(0.5) : MEAS.pts[0];
  const q = viewer.worldToScreen(m), b = $('#view').getBoundingClientRect();
  lab.hidden = false;
  const both = MEAS.ents.every(e => e.type === 'pt');
  lab.textContent = r.meet && !both ? fmt(r.ang, 1) + '°' : fmt(r.dist, 2) + ' mm';
  lab.style.left = (q[0] - b.left) + 'px'; lab.style.top = (q[1] - b.top) + 'px';
}

// Flächen-IDs -> Dreiecke für den Worker (Bereichsmaske)
const _origCompute = computeOp;
void _origCompute;

// ---------------------------------------------------------------------------
// Ansicht-Bedienelemente
const NS = (b) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${b}</svg>`;
const NAV = {
  home: NS('<path d="M4 11l8-7 8 7"/><path d="M6 10v10h12V10"/>'),
  fit: NS('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><rect x="8" y="8" width="8" height="8" rx="1"/>'),
  plus: NS('<path d="M12 5v14M5 12h14"/>'),
  minus: NS('<path d="M5 12h14"/>'),
  persp: NS('<path d="M4 7l8-3 8 3v10l-8 3-8-3z"/><path d="M4 7l8 3 8-3M12 10v10"/>'),
  ortho: NS('<rect x="5" y="5" width="14" height="14"/><path d="M5 12h14M12 5v14" stroke-dasharray="2 2"/>'),
  ruler: NS('<path d="M3 17L17 3l4 4L7 21z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>'),
  move: NS('<path d="M12 3v18M3 12h18"/><path d="M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>'),
  scale: NS('<rect x="3" y="11" width="10" height="10" rx="1"/><path d="M13 11L21 3M15 3h6v6"/><path d="M3 7V3h4" stroke-dasharray="2 2"/>'),
};
function buildViewControls() {
  // Ansichtswürfel und Knöpfe wie bei Tinkercad (oben links)
  const vb = $('#viewbtns');
  const cubeBox = h('div', { id: 'viewcube', title: 'Fläche, Kante oder Ecke anklicken = Ansicht; ziehen = drehen' });
  vb.append(cubeBox);
  const cube = viewCube = new ViewCube(viewer, cubeBox, 110);
  onSettings(() => cube.refreshAccent());
  const prevOnRender = viewer.onRender;
  viewer.onRender = () => { prevOnRender?.(); cube.update(); };
  const nb = (svg, title, fn) => h('button', { class: 'navbtn', title, onclick: fn, html: svg });
  const syncOrtho = () => { orthoBtn.innerHTML = viewer.ortho ? NAV.ortho : NAV.persp; orthoBtn.classList.toggle('on', viewer.ortho); };
  const orthoBtn = nb(NAV.persp, 'Perspektive / Parallelprojektion umschalten', () => { viewer.setOrtho(!viewer.ortho); syncOrtho(); });
  // Standard: Parallelprojektion (orthogonal), umschaltbar
  viewer.setOrtho(true); syncOrtho();
  vb.append(h('div', { class: 'navcol' },
    nb(NAV.home, 'Startansicht', () => viewer.setView('home')),
    nb(NAV.fit, 'Alles einpassen (F)', () => viewer.fit()),
    nb(NAV.plus, 'Vergrößern (+)', () => viewer.zoomBy(1 / 1.25)),
    nb(NAV.minus, 'Verkleinern (−)', () => viewer.zoomBy(1.25)),
    orthoBtn,
    Object.assign(nb(NAV.ruler, 'Messen (M)', () => toggleMeasure()), { id: 'nav-messen' }),
    Object.assign(nb(NAV.move, 'Rohteil im Bild verschieben oder drehen', () => stockMoveFromView()), { id: 'nav-rohteil' }),
    Object.assign(nb(NAV.scale, 'Modell skalieren: X, Y, Z einzeln oder alle gleich', () => toggleScaleBox()), { id: 'nav-skalieren' })));
  const prevR = viewer.onRender;
  viewer.onRender = () => { prevR?.(); if (MEAS.on) { placeMeasureLabel(); } };
  cube.update();
  const vis = $('#visbox');
  for (const [k, t] of [['model', 'Modell'], ['stock', 'Rohteil'], ['paths', 'Werkzeugweg'], ['tool', 'Werkzeug']]) {
    const c = h('input', { type: 'checkbox', id: 'vis-' + k }); c.checked = true;
    c.onchange = () => viewer.setVisible(k, c.checked);
    vis.append(h('label', { title: `${t} ein-/ausblenden` }, c, t));
  }
  // nur in der Negativ-Aufnahme: das gewendete Teil halb durchsichtig in der Tasche
  { const c = h('input', { type: 'checkbox', id: 'vis-ghost' }); c.checked = true; c.onchange = () => viewer.setVisible('ghost', c.checked);
    vis.append(h('label', { title: tr('Das Teil (Seite 1) gewendet in der Tasche zeigen, halb durchsichtig – so sieht man, ob es passt.'), style: S.nestOn ? '' : 'display:none' }, c, 'Teil')); }
  const lg = $('#legend');
  // Legende anklickbar: Bahnart ein-/ausblenden (z. B. nur die Schnitte ansehen)
  for (const t of [MOVE.CUT, MOVE.RAPID, MOVE.LINK, MOVE.RAMP, MOVE.PLUNGE, MOVE.THREAD]) {
    const sp = h('span', { class: 'lgitem', title: `${MOVE_NAMES[t]} ein-/ausblenden`, onclick: () => { const off = !sp.classList.contains('off'); sp.classList.toggle('off', off); viewer.setTypeVisible(t, !off); } },
      h('i', { style: `background:#${PATH_COLORS[t].toString(16).padStart(6, '0')}` }), MOVE_NAMES[t]);
    lg.append(sp);
  }
}

// ---------------------------------------------------------------------------
// Start
// Ohne WebGL (fehlender oder alter Grafiktreiber, virtuelle Maschine ohne 3D-Beschleunigung) kann Frezari nichts zeichnen.
// Dann eine klare Meldung statt eines leeren Fensters; „Fehler melden“ und die Update-Suche funktionieren trotzdem,
// damit eine Korrektur den Nutzer auch erreicht.
function noWebGL(err) {
  logError?.(String(err?.message || err));
  window.__fw = { noWebGL: true, S, SETTINGS, api: { startupUpdateCheck, manualUpdateCheck } };
  $('#viewport').append(h('div', { id: 'no-webgl', class: 'nowebgl' },
    h('h2', {}, '3D-Ansicht konnte nicht gestartet werden'),
    h('p', {}, 'Frezari braucht WebGL (3D-Grafik über die Grafikkarte). Auf diesem Rechner ließ es sich nicht einschalten.'),
    h('ul', {}, h('li', {}, 'Grafiktreiber aktualisieren und den Rechner neu starten.'),
      h('li', {}, 'In einer virtuellen Maschine die 3D-Beschleunigung einschalten.'),
      h('li', {}, 'Bleibt es so: bitte über „Fehler melden“ Bescheid geben.')),
    h('div', { class: 'btnrow' }, h('button', { class: 'btn primary', id: 'nogl-bug', onclick: () => openBugReport() }, 'Problem melden'),
      h('button', { class: 'btn', id: 'nogl-update', onclick: () => manualUpdateCheck() }, 'Nach Updates suchen'))));
  startupUpdateCheck();
}
async function init() {
  watchErrors();
  setTimeout(() => { checkLastCrash().catch(() => {}); }, 2500);
  await loadSettings();
  initI18n(SETTINGS.lang);
  window.fw?.setLang?.(SETTINGS.lang === 'en' ? 'en' : 'de');
  // Schließen-Dialog „Speichern“: speichern, dann schließen (bei abgebrochenem „Speichern unter“ offen bleiben)
  window.fw?.onSaveAndClose?.(async () => { try { if (await saveProject(false)) window.fw.closeNow(); } catch (err) { toast('Speichern fehlgeschlagen: ' + err.message, 'err', 8000); } });
  S.project = newProject();
  S.nestOn = false; S.nestBack = null;
  try { viewer = new Viewer($('#viewport')); }
  catch (err) { noWebGL(err); return; }
  const themeNow = () => viewer.applyTheme(Object.assign({}, SETTINGS, { light: isLight() }));
  themeNow();
  onSettings(() => {
    themeNow();
    // Bahnen mit neuen Farben neu zeichnen
    for (const op of S.project.ops) { const r = S.results.get(op.id); if (r?.moves) showPath(op.id, r, { visible: op.visible !== false }); }
    applyPathHighlight();
    if (S.worker && S.workerSize !== SETTINGS.maxWorkers) setupWorker();
  });
  window.__fw = { S, viewer, get viewcube() { return viewCube; }, SETTINGS, get sim() { return sim; }, api: { undo, redo, HIST, startTour, tourApi, startupUpdateCheck, manualUpdateCheck, histState, histCheck: (look) => {
    // (Test) Stand weicht vom letzten Eintrag ab? Dann erste abweichende Stelle nennen und den Stand nachtragen
    const top = HIST.stack[HIST.idx]; if (!top || HIST.lock || !S.project) return null;
    const s = histState(); if (top.model === histModel() && (top.s === s || top.k === histKey(s))) return null;
    const dp = (a, b, path) => { if (JSON.stringify(a) === JSON.stringify(b)) return null; if (a && b && typeof a === 'object' && typeof b === 'object') { for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { const r = dp(a[k], b[k], path + '.' + k); if (r) return r; } } return path + ' ' + JSON.stringify(a)?.slice(0, 40) + ' → ' + JSON.stringify(b)?.slice(0, 40); };
    const r = top.k === histKey(s) ? 'Modell' : dp(JSON.parse(top.k), JSON.parse(histKey(s)), '');
    if (!look) pushHistory(); return r;
  }, loadHolePlate: () => { const pos = holePlate(); setModel({ name: 'Lochplatte.stl', orig: pos, origGroups: computeFaceGroups(pos), rot: [0, 0, 0], scale: 1, placeOnBed: true }); }, loadMesh: (arr, name = 'Teil.stl') => { const pos = new Float32Array(arr); setModel({ name, orig: pos, origGroups: computeFaceGroups(pos), rot: [0, 0, 0], scale: 1, placeOnBed: true }); }, modelHoles, selectedHoles, addOp: (type, opt = {}) => addOp(type, Object.assign({ guide: false }, opt)), computeOp, openAutoPlan, stockSnapPts, computeAll, verifyAll, loadDemo, selectNode, openFile, saveProject, stockChanged, setModel, opStatus, toggleMeasure, setStockRotation, MEAS, setModelRot, rotateModelWorld, axisMat, orientFace, faceNormal, deleteOp, duplicateOp, moveOp, moveOpTo, toggleOpEnabled, roughingWarning, getTool, opParts, get MEM() { return MEM; }, toolSig, createSide2, switchSide, originPoint, modelToWorld, originLabel, stockBox, createNest, enterNest, exitNest, deleteNest, nestChanged, exportNest, nestDepKey, addMod, deleteMod: (id) => deleteMod(id), CUTS, setCutSet, toolCut, modMesh, addSide, deleteSide: (i) => deleteSide(i), turnSide: (k) => turnSide(k), setTurn: (t) => setTurn(t), fromPrev: (k) => fromPrev(k), sideKey: (i) => sideKey(i), holdToggleAt, startHoldPick, savedToast, allOps: () => allOps(), copyOffsets: () => copyOffsets(), modelCopyOffsets: () => modelCopyOffsets(), nestCopies: () => nestCopies() } };
  simCtx = { S, getTool, opParts, selectedHoles, helpOn, stockBox, toast, status, verifyAll, verifyFresh, computeAll, fmtTime, fmt, h, progress, renderProps, opStatus, refreshTree, tr };
  sim = new SimPlayer(viewer, simCtx);
  try { const m = await window.fw?.storeGet('gemerkt'); if (m && m.last) MEM = Object.assign({ last: {}, byTool: {}, project: null }, m); } catch { /* ohne Gedächtnis */ }
  if (MEM.project && !S.project.model && !S.project.ops.length) { S.project.material = MEM.project.material || S.project.material; S.project.origin = MEM.project.origin || S.project.origin; if (MEM.project.post) S.project.post = Object.assign(JSON.parse(JSON.stringify(MEM.project.post)), { programName: S.project.post.programName }); }
  const lib = await window.fw?.storeGet('werkzeuge');
  S.library = Array.isArray(lib) && lib.length ? lib : defaultLibrary();
  // ältere Bibliotheken: Gewindefräser ergänzen
  if (!S.library.some(t => t.type === 'thread')) { const t = defaultLibrary().find(x => x.type === 'thread'); t.number = Math.max(0, ...S.library.map(x => x.number)) + 1; S.library.push(t); saveLibrary(); }
  if (!lib) saveLibrary();
  if (await loadCutSets(S.library, MEM.project?.material || 'alu')) saveLibrary();
  fixCutSet(S.project);
  const userPosts = await window.fw?.userPosts?.() || [];
  for (const up of userPosts) {
    try {
      const mod = await import(/* @vite-ignore */ up.url);   // app://frezari/@posts/… (Hauptprozess liefert die Datei aus dem Postprozessor-Ordner)
      const pdef = mod.default || mod.post;
      if (pdef && pdef.id) S.posts.push(Object.assign({ user: true }, pdef));
    } catch (err) { console.warn('Post', up.name, err); toast(`Eigener Postprozessor ${up.name} fehlerhaft: ${err.message}`, 'err', 8000); }
  }
  refreshPosts();
  buildToolbar();
  buildResizers();
  buildViewControls();
  makeWorker();
  modelChanged(true);
  resetHistory();
  selectNode({ kind: 'setup' });
  updateTitle();
  // Fenster (NC-Ausgabe, Fräser, Einstellungen …) geschlossen: was darin geändert wurde, ist ein Schritt im Verlauf
  new MutationObserver(() => { if ($('#modal').hidden) pushHistory(); }).observe($('#modal'), { attributes: true, attributeFilter: ['hidden'] });
  // Strg+Z / Strg+Y: Nur in einem Textfeld mit noch nicht übernommener Eingabe macht das Feld selbst rückgängig – sonst
  // das Programm, auch direkt nach einer Eingabe, einem Haken oder einer Auswahl (Fokus steht dann noch im Feld).
  // Taste nach Zeichen (Z liegt bei QWERTZ und QWERTY woanders); andere Schriften (z. B. Kyrillisch): nach Tastenplatz
  const isText = (t) => t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'range', 'color', 'file'].includes(t.type)));
  const seen = (e) => { if (isText(e.target)) e.target._fwVal = e.target.value; };
  document.addEventListener('focusin', seen); document.addEventListener('change', seen);
  const typing = (t) => isText(t) && !t.readOnly && t.value !== (t._fwVal ?? t.defaultValue);   // (ohne Fokus-Ereignis: Wert beim Anlegen)
  window.addEventListener('keydown', (e) => {
    const inField = ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName);
    const key = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : ({ KeyZ: 'z', KeyY: 'y' }[e.code] || '');
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (key === 'z' || key === 'y') && $('#modal').hidden && !typing(document.activeElement)) {
      e.preventDefault();
      if (inField) document.activeElement.blur();
      if (key === 'z' && !e.shiftKey) undo(); else redo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === ',' || e.code === 'Comma')) { e.preventDefault(); if ($('#modal').hidden) openSettings(); return; }
    const selOp = S.sel.kind === 'op' ? S.project.ops.find(o => o.id === S.sel.id) : null;
    if (selOp && !inField && $('#modal').hidden && !MEAS.on && !S.pickMode) {
      if (e.key === 'Delete') { e.preventDefault(); deleteOp(selOp); return; }
      if (e.key === 'F2') { e.preventDefault(); renameOp(selOp); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateOp(selOp); return; }
    }
    // Strg (Mac: auch ⌘) + S / O; Umschalt+S = Speichern unter (mit Umschalt meldet e.key ein großes „S“)
    if ((e.ctrlKey || e.metaKey) && !e.altKey && key === 's') { e.preventDefault(); saveProject(e.shiftKey); }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && key === 'o' && !e.shiftKey) { e.preventDefault(); openAny(); }
    if (e.key === ' ' && S.sel.kind === 'verify' && document.activeElement.tagName !== 'INPUT') { e.preventDefault(); sim.toggle(); }
    if ((e.key === 'm' || e.key === 'M') && !e.ctrlKey && !e.altKey && !['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName) && $('#modal').hidden) { e.preventDefault(); toggleMeasure(); }
    if (e.key === 'Escape' && MEAS.on) toggleMeasure(false);
  });
  const sf = await window.fw?.startFile?.();
  let first = false;
  if (sf) await openFile(sf);
  // erster Start nach der Installation: zuerst die Sprache, dann der Rundgang, welcher Bereich wofür ist. Andere Sprache =
  // Oberfläche neu laden; danach gilt der erste Start weiter (Hauptprozess), die Frage aber als beantwortet.
  else if (await window.fw?.firstRun?.()) {
    first = true;
    if (!SETTINGS.langAsked) {
      const l = await askLanguage(), changed = l !== SETTINGS.lang;
      SETTINGS.lang = l; SETTINGS.langAsked = true;
      await window.fw?.storeSet?.('einstellungen', SETTINGS);
      if (changed) { location.reload(); return; }
    }
    startTour();
  }
  // automatisch nach neuen Versionen suchen; beim allerersten Start (Sprache, Rundgang) erst nach 30 Minuten
  if (!first) startupUpdateCheck(); else setTimeout(() => startupUpdateCheck(), 30 * 60 * 1000);
}
init();

export { viewer, computeOp as compute, addOp, getTool as tool, autoName, defaultTool, triOfGroups };
