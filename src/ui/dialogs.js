// Dialoge: Fräser-Bibliothek, NC-Ausgabe, Hilfe
import { tr, decStr, parseNum, locale, isEn } from './i18n.js';
import { S, h, $, toast, savedToast, getTool, opParts, helpOn, hideDiagram, saveLibrary, refreshTree, renderProps, originPoint, stockBox, originLabel, fmt, fmtTime, opStatus, bumpOp, modelBox, fixCutSet, toolCutEdited, copiesOn, copyOffsets, rotOriginX, nestCopies } from './app.js';
import { CUTS, CUT_KEYS, cutSetOf, cutSetText, toolCut, setToolCut, storeCutSets, newCutSetId } from './cutsets.js';
import { TOOL_TYPES, TOOL_TYPE_ORDER, MATERIALS, defaultTool, autoName, suggestCutting, newToolId, toolProfile } from '../core/tools.js';
import { toolSvg } from './icons.js';
import { toolDimSvg, dimsFor, DIM_LETTER } from './tooldraw.js';
import { levelingPlan, runPost } from '../core/post.js';
import { SETTINGS, DEFAULT_SETTINGS, saveSettings, resetSettings } from './settings.js';
import { STRIDE } from '../core/toolpath.js';
import { rotOn } from './rotary-ui.js';
import { startTour } from './tour.js';
import { openBugReport } from './bugreport.js';
import { manualUpdateCheck } from './update.js';

export function modal(title, body, foot, { width = 980, onClose } = {}) {
  const m = $('#modal'), box = $('#modalbox');
  box.innerHTML = '';
  box.style.width = width + 'px';
  const close = () => { hideDiagram(); m.hidden = true; box.innerHTML = ''; onClose?.(); document.removeEventListener('keydown', esc); };
  const esc = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', esc);
  box.append(h('div', { class: 'mh' }, h('h2', {}, title), h('button', { class: 'btn small', onclick: close }, '✕')), body, foot || h('div'));
  m.hidden = false;
  return close;
}

// ---------------------------------------------------------------------------
// Fräser-Bibliothek
// im Fenster gewähltes Preset (bleibt bis zum Schließen des Programms); Start: das Preset des Projekts
let dlgSet = null;
export function openToolLibrary(selectId = null, createNew = false) {
  let sel = selectId || (S.library[0] && S.library[0].id);
  if (!cutSetOf(dlgSet)) dlgSet = S.project.cutSet && cutSetOf(S.project.cutSet) ? S.project.cutSet : CUTS.sets[0]?.id || null;
  let nameTouched = false;
  let filter = '';
  const listEl = h('div', { class: 'toollist' });
  const editEl = h('div', { class: 'tedit' });
  const body = h('div', { class: 'mb' }, listEl, editEl);
  const changed = (t) => {
    // Operationen mit diesem Fräser neu berechnen lassen
    for (const op of S.project.ops) if (op.toolId === t.id || (op.finish && op.finishToolId === t.id)) bumpOp(op);
    saveLibrary();
  };
  const nextNumber = () => Math.max(0, ...S.library.map(t => t.number)) + 1;
  const newTool = (type) => {
    const t = defaultTool(type, type === 'face' ? 22 : 6);
    t.number = nextNumber(); t.user = true; t.name = tr(t.name);
    Object.assign(t, pick(suggestCutting(t, S.project.material)));
    S.library.push(t); sel = t.id; nameTouched = false; saveLibrary(); renderAll();
    setTimeout(() => editEl.querySelector('[data-key="diameter"] input')?.select(), 30);
  };
  const row = (t) => h('div', { class: 'trow' + (t.id === sel ? ' sel' : ''), onclick: () => { sel = t.id; nameTouched = false; renderAll(); } },
    h('span', { class: 'tnr' }, 'T' + t.number), h('span', { html: toolSvg(t, 30, 30) }),
    h('span', {}, t.name, h('div', { class: 'tsub' }, TOOL_TYPES[t.type].name)));
  const renderList = () => {
    listEl.innerHTML = '';
    const search = h('input', { class: 'text', placeholder: 'Suchen …', value: filter, oninput: () => { filter = search.value; renderRows(); } });
    listEl.append(h('div', { class: 'tlhead' },
      h('button', { class: 'btn primary', onclick: () => newTool('flat') }, '+ Neuer Fräser'), search));
    const rows = h('div', { class: 'tlrows' });
    listEl.append(rows);
    const renderRows = () => {
      rows.innerHTML = '';
      const f = filter.trim().toLowerCase();
      const match = (t) => !f || (t.name + ' T' + t.number + ' ' + TOOL_TYPES[t.type].name).toLowerCase().includes(f);
      const sorted = [...S.library].filter(match).sort((a, b) => a.number - b.number);
      const mine = sorted.filter(t => t.user), std = sorted.filter(t => !t.user);
      rows.append(h('div', { class: 'tlsec' }, `Meine Fräser (${mine.length})`));
      if (!mine.length) rows.append(h('div', { class: 'tlempty' }, 'Noch keine eigenen Fräser. „+ Neuer Fräser“ legt einen an – er bleibt dauerhaft in der Bibliothek.'));
      for (const t of mine) rows.append(row(t));
      rows.append(h('div', { class: 'tlsec' }, `Standardsatz (${std.length})`));
      for (const t of std) rows.append(row(t));
    };
    renderRows();
    listEl.append(h('div', { class: 'tlfoot' },
      h('button', { class: 'btn small', title: 'Fräser-Bibliothek als Datei sichern', onclick: exportLib }, 'Exportieren'),
      h('button', { class: 'btn small', title: 'Fräser aus einer Datei übernehmen', onclick: importLib }, 'Importieren'),
      h('button', { class: 'btn small', title: 'Ordner der Bibliothek öffnen', onclick: () => window.fw.openDataFolder?.() }, 'Ordner')));
  };
  const renderEdit = () => {
    editEl.innerHTML = '';
    const t = getTool(sel);
    if (!t) { editEl.append(h('div', { class: 'note' }, 'Keine Fräser. „+ Neuer Fräser“ anlegen.')); return; }
    // Kopf: Name, Nummer, Aktionen
    const nameI = h('input', { class: 'title', value: t.name, title: 'Name (wird automatisch aus den Maßen gebildet, bis du ihn selbst änderst)', onchange: () => upd('name', nameI.value) });
    editEl.append(h('div', { class: 'tehead' },
      h('span', { class: 'tnr big' }, 'T', numInputPlain(t.number, (v) => upd('number', Math.max(1, Math.round(v))), 1, 1, 'Werkzeugnummer für den Werkzeugwechsel (T1 M6)')),
      nameI,
      h('button', { class: 'btn small', title: 'Kopie anlegen', onclick: () => { const c = JSON.parse(JSON.stringify(t)); c.id = newToolId(); c.number = nextNumber(); c.name = t.name + ' (Kopie)'; c.user = true; S.library.push(c); sel = c.id; saveLibrary(); renderAll(); } }, 'Kopie'),
      h('button', { class: 'btn small danger', title: 'Fräser löschen', onclick: () => {
        const used = S.project.ops.filter(o => o.toolId === t.id || (o.finish && o.finishToolId === t.id));
        if (used.length) { toast(`Wird noch benutzt von: ${used.map(o => o.name).join(', ')}`, 'warn'); return; }
        if (!confirm(`„${t.name}“ löschen?`)) return;
        S.library.splice(S.library.indexOf(t), 1); sel = S.library[0]?.id; saveLibrary(); renderAll();
      } }, 'Löschen')));
    // Typ-Galerie (kompakt)
    const grid = h('div', { class: 'typegrid' });
    for (const ty of TOOL_TYPE_ORDER) {
      const sample = Object.assign(defaultTool(ty, ty === 'face' ? 12 : 6), ty === 'vbit' || ty === 'taperball' || ty === 'taperflat' ? {} : { diameter: 6 });
      grid.append(h('div', { class: 'ttile' + (t.type === ty ? ' on' : ''), title: TOOL_TYPES[ty].name, onclick: () => {
        const d = defaultTool(ty, t.diameter);
        for (const k of ['cornerRadius', 'tipDiameter', 'angle', 'taper', 'flutes', 'pitch', 'neckDiameter']) if (d[k] !== undefined) t[k] = d[k];
        if (ty === 'face' && t.diameter < 10) { t.diameter = d.diameter; t.fluteLength = d.fluteLength; }
        if (ty === 'vbit' || ty === 'taperball' || ty === 'taperflat') { t.diameter = d.diameter; t.fluteLength = d.fluteLength; t.shankDiameter = d.shankDiameter; }
        t.type = ty; if (!nameTouched) t.name = tr(autoName(t));
        changed(t); renderAll();
      } }, h('span', { html: toolSvg(sample, 40, 40) }), h('div', {}, TOOL_TYPES[ty].name)));
    }
    editEl.append(grid);
    // Maße mit Buchstaben + Zeichnung
    const draw = h('div', { class: 'tdraw' });
    let active = null;
    const redraw = () => { draw.innerHTML = toolDimSvg(t, active); };
    const fieldsCol = h('div', { class: 'tdims' });
    const upd = (k, v) => {
      t[k] = v;
      if (k === 'name') nameTouched = true;
      if (!nameTouched && k !== 'name') { t.name = tr(autoName(t)); nameI.value = t.name; }
      changed(t);
      redraw(); renderListOnly();
    };
    const LABEL = { pitch: 'Steigung', neckDiameter: 'Halsdurchmesser', diameter: 'Durchmesser', cornerRadius: 'Eckenradius', tipDiameter: t.type === 'taperball' ? 'Spitzen-Ø (Kugel)' : 'Spitzendurchmesser', angle: t.type === 'drill' || t.type === 'spot' ? 'Spitzenwinkel' : 'Winkel (gesamt)', taper: 'Kegelwinkel je Seite', fluteLength: 'Schneidenlänge', shankDiameter: 'Schaftdurchmesser', stickout: 'Ausspannlänge', flutes: 'Schneiden' };
    const UNIT = { angle: '°', taper: '°', flutes: '' };
    const DIM_TIP = {
      diameter: 'Schneidendurchmesser des Fräsers – das wichtigste Maß. Steht meist auf dem Schaft oder der Verpackung.',
      cornerRadius: 'Abrundung an der unteren Ecke der Schneide (Torusfräser). 0 = scharfe Ecke.',
      tipDiameter: t.type === 'taperball' ? 'Durchmesser der Kugel an der Spitze.' : 'Durchmesser der flachen Spitze. 0 = spitz.',
      angle: t.type === 'drill' || t.type === 'spot' ? 'Winkel der Bohrerspitze (meist 118° oder 135°).' : 'Gesamtwinkel der Spitze (z. B. 90° für eine 45°-Fase).',
      taper: 'Wie schräg die Schneide je Seite ist (Kegelfräser).',
      fluteLength: 'So lang ist der schneidende Teil. So tief kann der Fräser höchstens auf einmal an einer Wand schneiden – darüber ist nur der glatte Schaft.',
      shankDiameter: 'Durchmesser des Schafts (der Teil in der Spannzange). Ist er dicker als die Schneide, prüft Frezari, dass er nirgends anstößt.',
      stickout: 'So weit ragt der Fräser aus der Spannzange. Bestimmt, wie tief er höchstens fräsen kann, ohne dass die Spannzange anstößt.',
      flutes: 'Anzahl der Schneiden. Mehr Schneiden = höherer Vorschub möglich, aber weniger Platz für Späne (Aluminium: 1–3).',
      pitch: 'Steigung des Gewindefräsers (Abstand der Zähne).',
      neckDiameter: 'Durchmesser des Halses über der Schneide (Gewindefräser).',
    };
    const STEP = { pitch: 0.05, neckDiameter: 0.1, diameter: 0.1, cornerRadius: 0.1, tipDiameter: 0.05, angle: 5, taper: 0.5, fluteLength: 0.5, shankDiameter: 0.1, stickout: 1, flutes: 1 };
    const MIN = { pitch: 0, neckDiameter: 0.1, diameter: 0.05, flutes: 1, angle: 1, taper: 0.1, fluteLength: 0.1, shankDiameter: 0.1, stickout: 1 };
    fieldsCol.append(h('div', { class: 'tsec' }, 'Maße – Feld anklicken zeigt das Maß in der Zeichnung'));
    for (const k of dimsFor(t.type)) {
      const letter = DIM_LETTER[k];
      const inp = numInputPlain(t[k], (v) => upd(k, k === 'flutes' ? Math.max(1, Math.round(v)) : v), STEP[k], MIN[k] ?? 0);
      const r = h('div', { class: 'dimrow', 'data-key': k },
        h('span', { class: 'dimbadge' }, letter),
        h('label', {}, LABEL[k]),
        h('div', { class: 'inp' }, inp, UNIT[k] !== '' ? h('span', { class: 'unit' }, UNIT[k] ?? 'mm') : null));
      helpOn(r, LABEL[k], DIM_TIP[k]);
      const on = () => { active = letter; fieldsCol.querySelectorAll('.dimrow').forEach(e => e.classList.toggle('act', e === r)); redraw(); };
      r.addEventListener('mouseenter', on); r.addEventListener('focusin', on);
      fieldsCol.append(r);
    }
    fieldsCol.addEventListener('mouseleave', () => { if (!fieldsCol.contains(document.activeElement)) { active = null; fieldsCol.querySelectorAll('.dimrow').forEach(e => e.classList.remove('act')); redraw(); } });
    const cm = h('input', { class: 'text', value: t.comment || '', placeholder: 'z. B. Hersteller, Artikelnummer', onchange: () => upd('comment', cm.value) });
    fieldsCol.append(helpOn(h('div', { class: 'dimrow' }, h('span', { class: 'dimbadge off' }, ''), h('label', {}, 'Kommentar'), cm), 'Kommentar', 'Freier Text für dich, z. B. Hersteller und Artikelnummer. Erscheint auch im G-Code.'));
    // Schnittwerte je Preset (z. B. 1 = Holz, 2 = Aluminium, 3 = Stahl): jeder Fräser hat darin eigene Werte
    const set = cutSetOf(dlgSet);
    const CUT_TIP = {
      rpm: 'Wie schnell sich der Fräser dreht. Gilt für dieses Preset; neue Operationen mit diesem Fräser übernehmen den Wert.',
      feed: 'Wie schnell der Fräser beim Fräsen seitwärts fährt. Gilt für dieses Preset.',
      plunge: 'Wie schnell der Fräser senkrecht nach unten fährt.',
      ramp: 'Wie schnell der Fräser schräg (Spirale/Rampe) ins Material fährt.',
    };
    fieldsCol.append(h('div', { class: 'tsec' }, 'Schnittwerte je Preset'));
    if (set) {
      const setSel = h('select', { id: 'cut-set', style: 'flex:1;min-width:0', onchange: () => { dlgSet = setSel.value; renderEdit(); } },
        ...CUTS.sets.map(s => h('option', { value: s.id }, `${cutSetText(s, tr)}${s.id === S.project.cutSet ? ' ✓' : ''}`)));
      setSel.value = set.id;
      const suggest = () => { const c = suggestCutting(t, set.material); for (const k of CUT_KEYS) cutEdit(k, c[k]); renderEdit(); toast(tr('Schnittwerte für Preset „{0}“ vorgeschlagen.').replace('{0}', tr(set.name)), 'ok'); };
      fieldsCol.append(helpOn(h('div', { class: 'dimrow wide' }, h('span', { class: 'dimbadge off' }, ''), h('label', {}, 'Preset'),
        h('div', { style: 'display:flex;gap:4px;min-width:0' }, setSel, h('button', { class: 'btn small', id: 'cut-suggest', onclick: suggest }, 'Vorschlagen'))), 'Preset',
        'Für welches Preset du hier die Werte einstellst (✓ = Preset des Projekts, in der Einrichtung unter „Schnittwerte“ wählbar). „Vorschlagen“ rechnet Werte aus dem Werkstoff des Presets aus.'));
      const cur = toolCut(t, set.id);
      // Wert ändern: im Preset speichern; Operationen mit dem alten Wert ziehen mit (nur im Preset des Projekts)
      const cutEdit = (k, v) => { const a = toolCut(t, set.id)[k]; setToolCut(t, set.id, k, v); toolCutEdited(t, set.id, k, a, v); changed(t); fieldsCol.querySelector('#cut-auto')?.remove(); };
      for (const [k, lab, unit, st] of [['rpm', 'Drehzahl', 'U/min', 100], ['feed', 'Vorschub', 'mm/min', 10], ['plunge', 'Eintauchvorschub', 'mm/min', 10], ['ramp', 'Rampenvorschub', 'mm/min', 10]]) {
        fieldsCol.append(helpOn(h('div', { class: 'dimrow', 'data-cut': k }, h('span', { class: 'dimbadge off' }, ''), h('label', {}, lab), h('div', { class: 'inp' }, numInputPlain(cur[k], (v) => cutEdit(k, v), st, 0), h('span', { class: 'unit' }, unit))), lab, CUT_TIP[k]));
      }
      if (!cur.stored) fieldsCol.append(h('div', { class: 'note', id: 'cut-auto' }, tr('Noch keine eigenen Werte für „{0}“: Vorschlag aus dem Werkstoff. Sobald du einen Wert änderst, wird er für diesen Fräser gespeichert.').replace('{0}', tr(set.name))));
      // Preset verwalten (eingeklappt): Name, Werkstoff, neu, löschen
      const nameI = h('input', { class: 'text', value: set.name, onchange: () => { set.name = nameI.value.trim() || set.name; storeCutSets(); renderEdit(); } });
      const matI = h('select', { style: 'flex:1;min-width:0', onchange: () => { set.material = matI.value; if (S.project.cutSet === set.id) S.project.material = set.material; storeCutSets(); renderEdit(); } },
        ...Object.entries(MATERIALS).map(([k, v]) => h('option', { value: k }, tr(v.name))));
      matI.value = set.material;
      const addSet = () => { const s = { id: newCutSetId(), name: tr('Preset') + ' ' + (CUTS.sets.length + 1), material: set.material }; CUTS.sets.push(s); dlgSet = s.id; storeCutSets(); renderEdit(); };
      const delSet = () => {
        if (CUTS.sets.length < 2) { toast(tr('Mindestens ein Preset muss bleiben.'), 'warn'); return; }
        if (!confirm(tr('Preset „{0}“ mit den Werten aller Fräser löschen?').replace('{0}', tr(set.name)))) return;
        CUTS.sets = CUTS.sets.filter(s => s !== set);
        for (const x of S.library) if (x.cuts) delete x.cuts[set.id];
        if (S.project.cutSet === set.id) { S.project.cutSet = null; fixCutSet(S.project); }
        dlgSet = CUTS.sets[0].id; storeCutSets(); saveLibrary(); renderEdit();
      };
      const man = h('details', { class: 'cutman', id: 'cut-manage' }, h('summary', {}, tr('Preset verwalten (Name, Werkstoff, neu, löschen)')),
        helpOn(h('div', { class: 'dimrow' }, h('span', { class: 'dimbadge off' }, ''), h('label', {}, 'Name'), nameI), 'Name', 'Name des Presets, erscheint in der Auswahl „Schnittwerte“ der Einrichtung.'),
        helpOn(h('div', { class: 'dimrow wide' }, h('span', { class: 'dimbadge off' }, ''), h('label', {}, 'Werkstoff'), h('div', { style: 'display:flex;gap:4px;min-width:0' }, matI)), 'Werkstoff', 'Werkstoff des Presets: Grundlage für die Vorschläge (Fräser ohne eigene Werte) und für Zustellungen.'),
        h('div', { class: 'btnrow' }, h('button', { class: 'btn small', id: 'cut-add', onclick: addSet }, '+ Neues Preset'), h('button', { class: 'btn small danger', onclick: delSet }, 'Preset löschen')));
      fieldsCol.append(man);
    }
    const sc = suggestCutting(t, set ? set.material : S.project.material), mName = MATERIALS[set ? set.material : S.project.material]?.name || '';
    fieldsCol.append(h('div', { class: 'note' }, `Empfehlung adaptiv (${tr(mName)}): Querzustellung ${fmt(sc.optimalLoad)} mm, Zustelltiefe ${fmt(sc.stepdown)} mm. Schneide über Mitte: ${TOOL_TYPES[t.type].center ? 'ja' : 'nein'}.`));
    editEl.append(h('div', { class: 'tcols' }, fieldsCol, draw));
    redraw();
  };
  let renderListOnly = () => {
    // nur Namen in der Liste auffrischen (Fokus im Editor bleibt)
    const t = getTool(sel); const el = listEl.querySelector('.trow.sel span:last-child');
    if (t && el) el.firstChild.textContent = t.name;
  };
  const renderAll = () => { renderList(); renderEdit(); };
  const exportLib = async () => { savedToast(await window.fw.save({ kind: 'fraeser', title: 'Fräser exportieren', defaultPath: 'Fraeser.json', filters: [{ name: 'Fräser-Bibliothek', extensions: ['json'] }], data: JSON.stringify(S.library, null, 1) })); };
  const importLib = async () => {
    const f = await window.fw.open({ kind: 'fraeser', title: 'Fräser importieren', filters: [{ name: 'Fräser-Bibliothek', extensions: ['json'] }] });
    if (!f) return;
    try {
      const arr = JSON.parse(new TextDecoder().decode(new Uint8Array(f.data)));
      let n = 0;
      for (const t of arr) { if (!TOOL_TYPES[t.type]) continue; if (S.library.find(x => x.id === t.id)) t.id = newToolId(); S.library.push(Object.assign(defaultTool(t.type, t.diameter || 6), t, { user: true })); n++; }
      saveLibrary(); renderAll(); toast(`${n} Fräser importiert.`, 'ok');
    } catch (err) { toast('Import fehlgeschlagen: ' + err.message, 'err'); }
  };
  if (createNew) newTool('flat'); else renderAll();
  let close = null;
  close = modal('Fräser-Bibliothek', body, h('div', { class: 'mf' }, h('span', { class: 'mfhint' }, '✓ Alle Fräser werden automatisch dauerhaft in der Bibliothek gespeichert und stehen in jedem Projekt zur Verfügung.'), h('button', { class: 'btn primary', onclick: () => close() }, 'Fertig')), {
    width: 1120, onClose: () => { refreshTree(); renderProps(); },
  });
}
// Zahlenfeld ohne Rahmen (für Zeilen mit eigenem Rahmen)
function numInputPlain(val, onCommit, step = 0.1, min = -Infinity, title = '') {
  const i = numInput(val, onCommit, step, min);
  if (title) i.title = title;
  return i;
}
function pick(c) { return { rpm: c.rpm, feed: c.feed, plunge: c.plunge, ramp: c.ramp }; }
// Erklärungen fürs Hilfefenster (NC-Optionen, Programm-Einstellungen, eigene Maschine)
const POST_PROP_TIP = {
  rotXOffset: 'Um so viel (mm) werden alle X-Werte im 4-Achs-Programm verschoben – positiv = zum freien Ende hin. Die Carvera Air setzt X0 der Drehachse erfahrungsgemäß 0,52 mm zu weit links (das Teil wird so viel länger), darum steht hier 0,52 vor. Stimmt die Länge deines Teils, auf 0 setzen; bei anderen Maschinen 0. Dauerhaft lässt sich das auch in der Maschine ändern (Carvera: rotation_offset_x). Gilt nur für die 4-Achs-Einrichtung.',
  laserSMax: 'Laser (Carvera-Lasermodul): welcher S-Wert an den Schnittbewegungen 100 % Leistung bedeutet. Smoothieware (Carvera) rechnet 0–1, also 1. Nicht an der Maschine geprüft – erst mit wenig Leistung testen; wer eine Laserdatei aus MakeraCAM hat, vergleicht dort die S-Werte.',
  arcs: 'Kreisbögen als ein Befehl (G2/G3) statt vieler kurzer Geraden: kürzerer G-Code, glattere Bewegung. Nur ausschalten, wenn die Steuerung keine Bögen kann.',
  externalControl: 'Carvera: Spindel über den externen Steuerausgang schalten (M851/M852), z. B. für einen Absauger, der mitläuft. Standard an.',
  returnClearance: 'Am Programmende fährt die Maschine zur Parkposition (G28), damit du gut an das Teil kommst.',
  writeTools: 'Liste aller Fräser als Kommentar an den Anfang des G-Codes – praktisch zum Bereitlegen.',
  colletChange: 'Nur für die Community-Firmware: beim Wechsel auf einen anderen Schaftdurchmesser die Spannzange (S1–S6) angeben.',
  comments: 'Erklärende Kommentare (Operationsname, Fräser) in den G-Code schreiben. Die Maschine ignoriert sie.',
  toolChangePause: 'Beim Werkzeugwechsel anhalten (M0), damit du den Fräser von Hand wechseln kannst. Für Maschinen ohne Werkzeugwechsler an lassen.',
  m7: 'Nebel- oder Luftkühlung mit M7. GRBL 1.1 kennt M7 ab Werk nicht und bricht dann ab – aus lassen, dann wird M8 ausgegeben. Anhaken nur bei grblHAL, FluidNC oder GRBL mit ENABLE_M7.',
  safeZ: 'Auf diese Höhe (Maschinenkoordinaten) fährt die Spindel zum Werkzeugwechsel. −1 = ganz oben.',
  lineNumbers: 'Jede Zeile bekommt eine Nummer (N10, N20 …). Manche ältere Steuerungen brauchen das.',
  programNumber: 'Programmnummer für Fanuc-ähnliche Steuerungen (O1001 …).',
  maxRpm: 'Höchste Drehzahl deiner Spindel. Steht in einer Operation mehr, schreibt Frezari diesen Wert in den G-Code (mit Hinweis). Vorgabe: typischer Wert dieser Steuerung – an deine Maschine anpassen.',
  wcs: 'Welches Nullpunkt-Register der Steuerung das Programm benutzt. G54 ist der Standard; G55 … G59 z. B. für eine zweite Spannvorrichtung. Den Nullpunkt an der Maschine in genau diesem Register antasten.',
  retractSupa: 'Siemens: vor dem Werkzeugwechsel und am Programmende mit SUPA Z0 nach oben fahren (Maschinen-Nullpunkt der Z-Achse, ohne Werkzeugkorrektur). Ausschalten, wenn deine Maschine Z0 nicht oben hat.',
  retract: 'Heidenhain: vor dem Werkzeugwechsel, nach dem Wechsel und am Ende auf diese Höhe über dem höchsten Punkt der Bahnen fahren (Werkstück-Koordinaten, Eilgang FMAX).',
};
const SET_TIP = {
  'Sprache / Language': 'Sprache der Oberfläche. / Language of the user interface.',
  'Fensterrahmen des Systems': 'Aus: einheitliche Titelleiste von Frezari. An: Titelleiste des Betriebssystems (falls die eigene Probleme macht).',
  'Farbschema': 'Dunkle oder helle Oberfläche – oder so wie im Betriebssystem eingestellt.',
  'Größe der Oberfläche': 'Alles größer oder kleiner machen (wie Zoom). Praktisch auf großen oder sehr kleinen Bildschirmen.',
  'Schriftgröße': 'Größe der Schrift in den Listen und Feldern.',
  'Akzentfarbe': 'Farbe für Hervorhebungen (gewählte Elemente, Knöpfe).',
  'Rohteil-Durchsicht': 'Wie durchsichtig das Rohteil in der 3D-Ansicht ist, damit man das Modell darin sieht.',
  'Tischraster anzeigen': 'Gitter auf dem Maschinentisch in der 3D-Ansicht ein- oder ausblenden.',
  'Zoom zum Mauszeiger': 'An: Mit dem Mausrad wird dorthin gezoomt, wo der Mauszeiger steht. Aus: zur Bildmitte.',
  'Drehgeschwindigkeit': 'Wie schnell sich die Ansicht beim Drehen mit der Maus dreht.',
  'Rechengenauigkeit für neue Projekte': 'Feinheit der Berechnung für neue Projekte. Fein = genauer in engen Stellen, aber langsamer.',
  'Prozessorkerne zum Rechnen': 'So viele Prozessorkerne rechnen gleichzeitig. Mehr = schneller, aber der PC ist stärker ausgelastet.',
  'Modell': 'Farbe des 3D-Modells.', 'Rohteil': 'Farbe des Rohteils und der Simulation.', 'Schnitt': 'Farbe der Schnittbahnen.',
  'Eilgang': 'Farbe der Eilgänge (schnelle Fahrt in der Luft).', 'Verbindung': 'Farbe der Verbindungswege (unten durch schon freie Bereiche).',
  'Rampe / Helix': 'Farbe der schrägen Eintauchwege (Spirale, Rampe).', 'Eintauchen': 'Farbe der senkrechten Wege nach unten.', 'Gewinde': 'Farbe der Gewindebahnen.',
};
const TPL_TIP = {
  name: 'Name, unter dem die Maschine in der Liste erscheint.',
  ext: 'Dateiendung der NC-Datei, die die Steuerung erwartet (z. B. nc, gcode, tap).',
  decimals: 'Nachkommastellen der Koordinaten im G-Code (3 = auf 0,001 mm).',
  comment: 'Wie die Steuerung Kommentare erkennt: in Klammern oder nach einem Semikolon.',
  lineNumbers: 'Jede Zeile bekommt eine Nummer (N10, N20 …). Manche ältere Steuerungen brauchen das.',
  arcs: 'Kreisbögen als G2/G3 ausgeben. Nur ausschalten, wenn die Steuerung keine Bögen kann.',
  toolList: 'Liste aller Fräser als Kommentar an den Programmanfang schreiben.',
  header: 'Befehle ganz am Anfang des Programms (z. B. G90 G21 für absolut und Millimeter).',
  toolChange: 'Befehle für den Werkzeugwechsel. Platzhalter wie {T} werden durch die Werkzeugnummer ersetzt.',
  spindleOn: 'Befehle zum Einschalten der Spindel. {S} = Drehzahl.',
  spindleOff: 'Befehle zum Ausschalten der Spindel.',
  coolantOn: 'Befehle zum Einschalten der Kühlung.',
  coolantOff: 'Befehle zum Ausschalten der Kühlung.',
  dwell: 'Befehl zum Warten (Verweilen). {SEC} = Sekunden, z. B. G4 P{SEC}.',
  footer: 'Befehle ganz am Ende des Programms (z. B. M5, M30). {SAFEZ} = Sicherheitshöhe.',
};
export function fieldRow(label, input, unit, tip = '') {
  const isNum = input.tagName === 'INPUT' && input.getAttribute('inputmode') === 'decimal';
  return helpOn(h('div', { class: 'fld' }, h('label', {}, label), (unit || isNum) ? h('div', { class: 'inp' }, input, unit ? h('span', { class: 'unit' }, unit) : null) : input), label, tip);
}
export function numInput(val, onCommit, step = 0.1, min = -Infinity) {
  const i = h('input', { type: 'text', inputmode: 'decimal', value: decStr(+(+val).toFixed(4)), style: 'width:100%;background:transparent;border:none;padding:4px 6px;outline:none;text-align:right' });
  const commit = () => { let v = parseNum(i.value); if (!isFinite(v)) { i.value = decStr(val); return; } v = Math.max(min, v); i.value = decStr(v); i._fwVal = i.value; val = v; onCommit(v); };
  i.onchange = commit;
  i.onkeydown = (e) => { if (e.key === 'Enter') i.blur(); if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const v = (parseNum(i.value) || 0) + (e.key === 'ArrowUp' ? step : -step); i.value = decStr(+v.toFixed(4)); commit(); } };
  return i;
}

// ---------------------------------------------------------------------------
// NC-Ausgabe: 1. Maschine wählen  2. Programm  3. Operationen  -> Speichern
const POST_INFO = {
  'carvera-air': { tag: 'empfohlen', line: 'Makera Carvera Air · .cnc' },
  'carvera-c1': { line: 'Makera Carvera (C1) · .cnc' },
  'grbl': { line: 'GRBL, grblHAL, FluidNC (Shapeoko, 3018 …) · .nc' },
  'linuxcnc': { line: 'LinuxCNC · .ngc' },
  'mach3': { line: 'Mach3, Mach4, UCCNC · .tap' },
  'fanuc': { line: 'Fanuc und Fanuc-Stil (Brother, Mitsubishi …) · .nc', ind: true },
  'haas': { line: 'Haas NGC / Classic · .nc', ind: true },
  'sinumerik': { line: 'Siemens 808D / 828D / 840D · .mpf', ind: true },
  'heidenhain': { line: 'TNC 320 … 640, Klartext · .h', ind: true },
};
// Mehrere gleiche Teile: Wege um die Versätze verschieben. Zwischen zwei Teilen auf die höchste Höhe der Operation
// (Sicherheitshöhe) und dort hinüber – nie schräg durch das Material.
function shiftMoves(m, dx, dy) { const out = Float64Array.from(m); for (let o = 0; o < out.length; o += STRIDE) { out[o + 1] += dx; out[o + 2] += dy; } return out; }
function joinCopies(list) {
  let zs = -Infinity; for (const m of list) for (let o = 3; o < m.length; o += STRIDE) zs = Math.max(zs, m[o]);
  const parts = [];
  list.forEach((m, i) => {
    if (i && m.length) { const p = list[i - 1], n = p.length; if (n) parts.push(Float64Array.of(0, p[n - STRIDE + 1], p[n - STRIDE + 2], zs, 0, 0, m[1], m[2], zs, 0)); }
    parts.push(m);
  });
  const out = new Float64Array(parts.reduce((a, m) => a + m.length, 0)); let k = 0; for (const m of parts) { out.set(m, k); k += m.length; }
  return out;
}
export function copyParts(parts, offs, byPart) {
  if (byPart) return offs.flatMap(([dx, dy], i) => parts.map(pt => Object.assign({}, pt, { moves: shiftMoves(pt.moves, dx, dy), suffix: [pt.suffix && tr(pt.suffix), `${tr('Teil')} ${i + 1}`].filter(Boolean).join(' – ') })));
  return parts.map(pt => Object.assign({}, pt, { moves: joinCopies(offs.map(([dx, dy]) => shiftMoves(pt.moves, dx, dy))), suffix: [pt.suffix && tr(pt.suffix), tr('{0} Teile').replace('{0}', offs.length)].filter(Boolean).join(' – ') }));
}
// zwei Seiten: eigenes Programm je Seite (Name mit „Seite 1“ / „Seite 2“)
const sideSuffix = () => S.nestOn ? ' ' + tr('Aufnahme') : S.project.sides ? ' ' + tr('Aufspannung') + ' ' + (S.project.side + 1) : '';
export function openPostDialog() {
  const p = S.project;
  const ops = p.ops.filter(o => o.enabled !== false);
  if (!ops.length) { toast('Keine Operationen vorhanden.', 'warn'); return; }
  let postId = S.posts.find(x => x.id === p.post.id) ? p.post.id : 'carvera-air';
  const sel = new Set(ops.filter(o => opStatus(o) === 'fertig').map(o => o.id));
  let showPreview = true, showOpts = false, showInd = !!POST_INFO[postId]?.ind;
  const left = h('div', { class: 'ncleft' });
  const code = h('textarea', { class: 'code', readonly: true, spellcheck: 'false' });
  const right = h('div', { class: 'ncright' }, code);
  const body = h('div', { class: 'mb' }, left, right);
  const info = h('div');
  let last = null;
  const build = () => {
    const post = S.posts.find(x => x.id === postId) || S.posts[0];
    const rot = rotOn(p);
    // 4-Achs: nur Operationen mit Drehachse; Koordinaten sind schon ab X0 (rechte Stirnseite) und der Achse gerechnet
    const chosen = ops.filter(o => sel.has(o.id) && S.results.get(o.id)?.moves && (!rot || S.results.get(o.id).A));
    const origin = rot ? [rotOriginX(p), 0, 0] : originPoint();
    const st = stockBox();
    let zmin = Infinity, zmax = -Infinity;
    const toolZmin = {};
    // Operation mit eigenem Schlichtfräser: zwei Abschnitte, dazwischen Werkzeugwechsel (Stopp zum Wechseln)
    let parts = chosen.flatMap(o => opParts(o).map(pt => Object.assign(pt, { op: o })));
    // mehrere gleiche Teile: Wege je Teil versetzt – Operation für Operation (ein Werkzeugwechsel je Fräser) oder Teil für Teil
    const offs = !rot && copiesOn(p) ? copyOffsets(p) : null;
    if (offs) parts = copyParts(parts, offs, p.copies?.order === 'part');
    for (const pt of parts) {
      const mv = pt.moves;
      for (let k = 3; k < mv.length; k += STRIDE) { const z = mv[k] - origin[2]; if (z < zmin) zmin = z; if (z > zmax) zmax = z; if (toolZmin[pt.tool.id] === undefined || z < toolZmin[pt.tool.id]) toolZmin[pt.tool.id] = z; }
    }
    const job = {
      name: (p.post.programName || p.name) + sideSuffix(), origin, stockHeight: rot ? p.rotary.diameter : st ? st.zmax - st.zmin : 0,
      zRef: rot ? (p.rotary.x0 === 'part' ? tr('Drehachse (Y0/Z0), X0 = rechte Stirnseite des Teils') : tr('Drehachse (Y0/Z0), X0 = rechte Stirnseite')) : originLabel(p), zRange: [zmin, zmax], toolZmin,
      rotary: rot ? { letter: 'A', sign: 1 } : undefined,
      leveling: !rot && /^carvera/.test(post.id) ? levelingPlan(parts, origin) : null,
      ops: parts.map(pt => ({ name: pt.suffix ? `${tr(pt.name)} – ${tr(pt.suffix)}` : tr(pt.name), tool: (t => t && Object.assign({}, t, { name: tr(t.name), typeName: tr(TOOL_TYPES[t.type]?.name || t.type) }))(pt.tool), moves: pt.moves, A: rot ? pt.A : undefined, rpm: pt.rpm, power: pt.op.power, coolant: pt.op.coolant || 'off' })),
    };
    info.innerHTML = '';
    if (!job.ops.length) { code.value = tr('(Keine berechneten Operationen gewählt.)'); last = null; return; }
    try {
      last = runPost(post, job, p.post.props?.[post.id] || {});
      last.post = post;
      const lines = last.text.split('\n');
      if (window.__fw) window.__fw.lastNc = last.text;   // vollständiger Text (Vorschau ist gekürzt), für Tests
      code.value = lines.length > 3000 ? lines.slice(0, 3000).join('\n') + '\n\n' + tr(`… (${lines.length - 3000} weitere Zeilen)`) : last.text;
      S.lastNC = last;
      const time = chosen.reduce((a, o) => a + (S.results.get(o.id).stats?.timeMin || 0), 0) * (offs ? offs.length : 1);
      info.append(h('div', { class: 'kv' }, h('span', {}, 'Laufzeit (geschätzt)'), h('span', {}, fmtTime(time)), h('span', {}, 'Zeilen'), h('span', {}, lines.length.toLocaleString(locale())),
        h('span', {}, 'Z-Bereich ab Nullpunkt'), h('span', {}, `${fmt(zmin)} … ${fmt(zmax)} mm`)));
      const ext = offs ? [Math.max(...offs.map(o => o[0])), Math.max(...offs.map(o => o[1]))] : [0, 0];
      if (!rot && post.machine?.travel && st && (st.xmax - st.xmin + ext[0] > post.machine.travel[0] || st.ymax - st.ymin + ext[1] > post.machine.travel[1])) last.warnings.push(`Rohteil größer als Verfahrweg der Maschine (${post.machine.travel[0]} × ${post.machine.travel[1]} mm).`);
      const nc = offs && nestCopies(p);
      if (nc) info.append(h('div', { class: 'note', id: 'nc-nestparts' }, tr('Teile in der Aufnahme: {0} von {1} Taschen ({2}) – gerechnet ist Tasche 1, die Bahnen werden für jedes gewählte Teil versetzt ausgegeben. Nullpunkt der Aufnahme.').replace('{0}', nc.n).replace('{1}', nc.total).replace('{2}', nc.list)));
      else if (offs) info.append(h('div', { class: 'note' }, tr('Mehrere Teile: {0} Teile ({1} × {2}), Versatz X {3} · Y {4} mm – Nullpunkt am ersten Teil (vorne links in der Anordnung).').replace('{0}', offs.length).replace('{1}', Math.round(+p.copies.nx)).replace('{2}', Math.round(+p.copies.ny)).replace('{3}', fmt(offs.length > 1 ? Math.max(...offs.map(o => o[0])) / Math.max(1, Math.round(+p.copies.nx) - 1) : 0)).replace('{4}', fmt(Math.max(...offs.map(o => o[1])) / Math.max(1, Math.round(+p.copies.ny) - 1)))));
      if (last.warnings.length) info.append(h('div', { class: 'note warn' }, ...last.warnings.map(w => h('div', {}, w))));
      if (last.notes?.length) info.append(h('div', { class: 'note' }, ...last.notes.map(w => h('div', {}, w))));
      // Oberfläche abtasten: Werte für „Auto Leveling“ in der Carvera-Steuerung (unebenes Material, Gravur, Laser)
      if (job.leveling) {
        const L = job.leveling;
        info.append(helpOn(h('div', { class: 'note' }, h('b', {}, tr('Oberfläche abtasten (Auto-Leveling)')), h('div', {}, `${tr('Bereich ab Nullpunkt')}: X ${fmt(L.x0)} … ${fmt(L.x0 + L.w)}, Y ${fmt(L.y0)} … ${fmt(L.y0 + L.l)} mm (${fmt(L.w)} × ${fmt(L.l)} mm) · ${tr('Punkte')} ${L.nx} × ${L.ny}`)),
          tr('Oberfläche abtasten (Auto-Leveling)'), tr('Bei unebenem oder schief liegendem Material (Gravur, Laser, dünne Platten): In der Carvera-Steuerung beim Starten der Datei „Auto Leveling“ anhaken und diese Punktzahl eintragen. Die Maschine tastet den Bereich mit dem Taster ab und gleicht die Höhe beim Fräsen aus. Frezari schreibt den Bereich als Kommentar in den Kopf der Datei, die Abtastung selbst startet die Steuerung (sicher: dort wird der Taster eingesetzt).')));
      }
    } catch (err) { code.value = tr('Fehler im Postprozessor: {0}').replace('{0}', err.message); last = null; console.error(err); }
  };
  const render = () => {
    left.innerHTML = '';
    const post = S.posts.find(x => x.id === postId) || S.posts[0];
    // 1. Maschine
    left.append(h('div', { class: 'ncstep' }, h('span', { class: 'ncn' }, '1'), 'Maschine wählen'));
    const cards = h('div', { class: 'pcards' });
    // Industriesteuerungen nur auf Wunsch (die gewählte bleibt sichtbar)
    for (const x of S.posts) {
      const inf = POST_INFO[x.id] || { line: (x.ext ? '.' + x.ext : '') + (x.user ? ' · eigene Maschine' : '') };
      if (inf.ind && !showInd && x.id !== postId) continue;
      cards.append(h('div', { class: 'pcard' + (x.id === postId ? ' on' : ''), onclick: () => { postId = x.id; p.post.id = postId; render(); } },
        h('div', { class: 'pc-t' }, x.name, inf.tag ? h('span', { class: 'pc-tag' }, inf.tag) : null), h('div', { class: 'pc-d' }, inf.line)));
    }
    cards.append(h('div', { class: 'pcard add', onclick: () => openPostTemplateEditor(null, (id) => { postId = id; p.post.id = id; render(); }) }, h('div', { class: 'pc-t' }, '+ Eigene Maschine'), h('div', { class: 'pc-d' }, 'Befehle eintragen – ohne Programmieren')));
    left.append(cards);
    const nInd = S.posts.filter(x => POST_INFO[x.id]?.ind).length;
    left.append(h('div', { class: 'btnrow' }, h('button', { class: 'btn small', id: 'nc-ind', onclick: () => { showInd = !showInd; render(); } },
      showInd ? tr('Industriesteuerungen ausblenden') : tr('Industriesteuerungen zeigen ({0}): Fanuc, Haas, Siemens, Heidenhain').replace('{0}', nInd))));
    if (post.custom) left.append(h('div', { class: 'btnrow' }, h('button', { class: 'btn small', onclick: () => openPostTemplateEditor(post.custom, (id) => { postId = id; render(); }) }, 'Eigene Maschine bearbeiten …')));
    // Umkehrspiel der Maschine (je Maschine gespeichert, wird mit dem Projekt gemerkt)
    {
      const pp = (p.post.props = p.post.props || {})[post.id] = p.post.props[post.id] || {};
      const g = h('div', { class: 'grp' }, h('div', { class: 'gt' }, 'Umkehrspiel (Spiel der Maschine)'));
      for (const [k, ax] of [['backlashX', 'X'], ['backlashY', 'Y'], ['backlashZ', 'Z']]) {
        const lab = tr('Umkehrspiel {0}').replace('{0}', ax);
        g.append(helpOn(h('div', { class: 'fld' }, h('label', {}, lab), h('div', { class: 'inp' }, numInput(pp[k] || 0, (v) => { pp[k] = Math.max(0, Math.min(1, v)); build(); }, 0.005, 0), h('span', { class: 'unit' }, 'mm'))),
          lab, 'So viel Spiel hat die Achse beim Richtungswechsel (Kugelumlaufspindel, Mutter, Riemen), z. B. 0,02 mm – an der Maschine mit Messuhr messen: in eine Richtung anfahren, Uhr auf 0, ein Stück weiter und zurück; was fehlt, ist das Spiel. Frezari gleicht es im G-Code aus: Kehrt die Achse beim Fräsen die Richtung um, fährt sie das Spiel zusätzlich ab: in runden Bahnen (Kreis, Helix) fließend auf einem kurzen Stück, ohne anzuhalten; an scharfen Ecken im Stand – dort bremst die Maschine ohnehin. 0 = kein Ausgleich. Hat deine Steuerung selbst einen Spiel-Ausgleich, nur dort einstellen – nicht doppelt.', 'backlash'));
      }
      left.append(g);
    }
    // 2. Programm
    left.append(h('div', { class: 'ncstep' }, h('span', { class: 'ncn' }, '2'), 'Programm'));
    const nm = h('input', { class: 'text', value: p.post.programName || p.name, onchange: () => { p.post.programName = nm.value; build(); } });
    const o = originPoint();
    left.append(h('div', { class: 'grp' },
      helpOn(h('div', { class: 'fld' }, h('label', {}, 'Programmname'), nm), 'Programmname', 'Name des Programms im G-Code-Kopf und Vorschlag für den Dateinamen.'),
      h('div', { class: 'fld' }, h('label', {}, post.wcs === false ? tr('Nullpunkt (Bezugspunkt)') : tr('Nullpunkt ({0})').replace('{0}', p.post.props?.[post.id]?.wcs || 'G54')), h('span', { class: 'ncval' }, originLabel(p))),
      h('div', { class: 'note' }, `An der Maschine diesen Punkt als Werkstück-Nullpunkt antasten. (Modellkoordinaten X ${fmt(o[0])} Y ${fmt(o[1])} Z ${fmt(o[2])})`),
      p.sides ? h('div', { class: 'note warn' }, p.side > 0 && p.originNest && /Negativ-Aufnahme/.test(originLabel(p)) ? tr('Programm für Aufspannung {0}: Teil gewendet bis zum Boden in die Negativ-Aufnahme legen. Die Aufnahme bleibt gespannt, ihr Nullpunkt gilt – nicht neu antasten.').replace('{0}', p.side + 1) : p.side > 0 ? tr('Programm für Aufspannung {0}: Werkstück wie im Bild einspannen und den Nullpunkt neu antasten. Jede Aufspannung hat ein eigenes Programm (in der Liste links A1, A2 … wählen).').replace('{0}', p.side + 1) : tr('Programm für Aufspannung 1. Jede weitere Aufspannung hat ein eigenes Programm (in der Liste links A2 … wählen).')) : null));
    // 3. Operationen
    left.append(h('div', { class: 'ncstep' }, h('span', { class: 'ncn' }, '3'), 'Operationen'));
    const g3 = h('div', { class: 'grp' });
    for (const op of ops) {
      const st = opStatus(op);
      const c = h('input', { type: 'checkbox' }); c.checked = sel.has(op.id); c.disabled = st !== 'fertig';
      c.onchange = () => { if (c.checked) sel.add(op.id); else sel.delete(op.id); build(); };
      const t = getTool(op.toolId), ft = op.finish && op.finishToolId && op.finishToolId !== op.toolId ? getTool(op.finishToolId) : null;
      g3.append(helpOn(h('div', { class: 'fld' }, h('label', {}, op.name, h('div', { class: 'tsub' }, `T${t?.number} ${t?.name || ''}${ft ? ` → T${ft.number} ${ft.name}` : ''}${st !== 'fertig' ? ' – nicht berechnet' : ''}`)), c), op.name, 'Haken: Diese Operation kommt ins Programm. Ohne Haken wird sie nicht ausgegeben (z. B. um nur einen Teil zu fräsen). Nur berechnete Operationen sind wählbar.'));
    }
    left.append(g3);
    const notReady = ops.filter(o => opStatus(o) !== 'fertig');
    if (notReady.length) left.append(h('div', { class: 'note warn' }, `${notReady.length} Operation(en) sind nicht aktuell berechnet und fehlen im Programm.`));
    left.append(info);
    // Optionen der Maschine (aufklappbar)
    const props = (p.post.props = p.post.props || {})[post.id] = p.post.props[post.id] || {};
    const optBody = h('div', { class: 'grp', hidden: !showOpts });
    // für alle Maschinen: höchste Drehzahl und Nullpunkt-Register
    const general = [{ id: 'maxRpm', name: 'Höchste Drehzahl der Maschine', type: 'number', step: 500, default: post.machine?.maxRpm || 0 }];
    if (post.wcs !== false) general.push({ id: 'wcs', name: 'Nullpunkt-Register', type: 'enum', options: ['G54', 'G55', 'G56', 'G57', 'G58', 'G59'].map(v => [v, v]), default: 'G54' });
    const rot4 = rotOn(p);
    for (const pr of [...(post.props || []), ...general]) {
      if (pr.rot4 && !rot4) continue;   // nur in der 4-Achs-Einrichtung
      if (pr.id === 'rotXOffset') continue;   // steht seit 14.11.2026 in der Einrichtung (Werkstück-Nullpunkt)
      const cur = props[pr.id] !== undefined ? props[pr.id] : pr.default;
      let inp;
      if (pr.type === 'bool') { inp = h('input', { type: 'checkbox' }); inp.checked = !!cur; inp.onchange = () => { props[pr.id] = inp.checked; build(); }; }
      else if (pr.type === 'number') { inp = h('div', { class: 'inp' }, numInput(cur, (v) => { props[pr.id] = v; build(); }, pr.step || 1)); }
      else if (pr.type === 'enum') { inp = h('select', {}, ...pr.options.map(([v, t]) => h('option', { value: v }, t))); inp.value = cur; inp.onchange = () => { props[pr.id] = inp.value; if (pr.id === 'wcs') render(); else build(); }; }
      else { inp = h('input', { class: 'text', value: cur }); inp.onchange = () => { props[pr.id] = inp.value; build(); }; }
      optBody.append(helpOn(h('div', { class: 'fld' }, h('label', {}, pr.name), inp), pr.name, pr.tip || POST_PROP_TIP[pr.id]));
    }
    if (post.description) optBody.append(h('div', { class: 'note' }, post.description));
    optBody.append(h('div', { class: 'btnrow' }, h('button', { class: 'btn small', title: 'Ordner für Postprozessoren als JavaScript-Datei öffnen (für Fortgeschrittene)', onclick: () => window.fw.openPostsFolder() }, 'Postprozessor-Ordner …')));
    left.append(h('div', { class: 'ncstep clickable', onclick: () => { showOpts = !showOpts; render(); } }, h('span', { class: 'ncn' }, showOpts ? '−' : '+'), 'Weitere Einstellungen der Maschine'), optBody);
    build();
  };
  render();
  // Einrichteblatt: alles, was an der Maschine gebraucht wird, auf einer druckbaren Seite
  const sheet = async () => {
    if (!last) { toast('Nichts auszugeben.', 'warn'); return; }
    const post = S.posts.find(x => x.id === postId) || S.posts[0];
    const chosen = ops.filter(o => sel.has(o.id) && S.results.get(o.id)?.moves);
    const parts = chosen.flatMap(o => opParts(o).map(pt => Object.assign(pt, { op: o })));
    const origin = rotOn(p) ? [rotOriginX(p), 0, 0] : originPoint(), st = stockBox(), mb = rotOn(p) ? null : modelBox();
    const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const tools = new Map();
    let total = 0;
    const rows = parts.map((pt, i) => {
      const r = S.results.get(pt.op.id), t = pt.tool || {};
      let zmin = Infinity; for (let k = 3; k < pt.moves.length; k += STRIDE) zmin = Math.min(zmin, pt.moves[k] - origin[2]);
      const tm = !pt.part ? (r.stats?.timeMin || 0) - (pt.finishMin || 0) : 0;
      if (!pt.part) total += r.stats?.timeMin || 0;
      const e = tools.get(t.id) || { t, ops: [], zmin: Infinity }; e.ops.push(i + 1); e.zmin = Math.min(e.zmin, zmin); tools.set(t.id, e);
      const o = pt.op, step = [o.helixPitch && o.type === 'bore' ? `${tr('Steigung je Umdrehung')} ${fmt(+o.helixPitch)}` : '', o.stepdown ? `${tr('Zustellung')} ${fmt(+o.stepdown)}` : '', o.stepover ? `${tr('Bahnabstand')} ${fmt(+o.stepover)}` : '', o.optimalLoad ? `${tr('Querzustellung')} ${fmt(+o.optimalLoad)}` : ''].filter(Boolean).join(' · ');
      const warn = (r.warnings || []).map(w => tr(w)).join(' ');
      return `<tr><td>${i + 1}</td><td>${esc(pt.suffix ? `${tr(pt.name)} – ${tr(pt.suffix)}` : tr(pt.name))}</td><td>T${esc(t.number)}</td><td>${pt.rpm || o.rpm || ''}</td><td>${o.feed ? fmt(+o.feed, 0) : ''}</td><td>${esc(step)}</td><td>${isFinite(zmin) ? fmt(zmin) : ''}</td><td>${pt.part ? '' : fmtTime(tm || r.stats?.timeMin || 0)}</td><td class="w">${esc(warn)}</td></tr>`;
    }).join('');
    const trows = [...tools.values()].sort((a, b) => (a.t.number || 0) - (b.t.number || 0)).map(({ t, ops: oo, zmin }) =>
      `<tr><td>T${esc(t.number)}</td><td>${esc(tr(t.name))}</td><td>${esc(tr(TOOL_TYPES[t.type]?.name || t.type))}</td><td>${fmt(+t.diameter || 0, 3)}</td><td>${t.fluteLength ? fmt(+t.fluteLength) : ''}</td><td>${t.stickout ? fmt(+t.stickout) : ''}</td><td>${fmt(zmin)}</td><td>${oo.join(', ')}</td></tr>`).join('');
    const sup = (p.supports?.on !== false && p.supports?.items?.length) ? p.supports.items.length : 0;
    const name = ((p.post.programName || p.name || 'Programm') + sideSuffix());
    const kv = [
      [tr('Maschine'), post.name], [tr('Werkstoff'), MATERIALS[p.material]?.name ? tr(MATERIALS[p.material].name) : p.material],
      [tr('Rohteil'), rotOn(p) ? `Ø${fmt(p.rotary.diameter)} mm` : st ? `${fmt(st.xmax - st.xmin)} × ${fmt(st.ymax - st.ymin)} × ${fmt(st.zmax - st.zmin)} mm` : ''],
      [tr('Modell'), p.model ? `${esc(p.model.name)}${mb ? ` – ${fmt(mb.xmax - mb.xmin)} × ${fmt(mb.ymax - mb.ymin)} × ${fmt(mb.zmax - mb.zmin)} mm` : ''}` : ''],
      [tr('Nullpunkt'), rotOn(p) ? (p.rotary.x0 === 'part' ? tr('Drehachse (Y0/Z0), X0 = rechte Stirnseite des Teils') : tr('Drehachse (Y0/Z0), X0 = rechte Stirnseite')) : originLabel(p)],
      ...(sup ? [[tr('Stützbolzen'), `${sup} – ${tr('zum Schluss heraussägen bzw. abtrennen')}`]] : []),
      [tr('Werkzeugwechsel'), String(Math.max(0, parts.filter((pt, i) => i === 0 || pt.tool?.id !== parts[i - 1].tool?.id).length - 1))],
      [tr('Laufzeit (geschätzt)'), fmtTime(total)],
    ].map(([k, v]) => `<tr><th>${esc(k)}</th><td>${v}</td></tr>`).join('');
    const html = `<!doctype html><html lang="${isEn() ? 'en' : 'de'}"><head><meta charset="utf-8"><title>${esc(tr('Einrichteblatt'))} – ${esc(name)}</title>
<style>body{font:13px/1.4 system-ui,sans-serif;margin:24px;color:#111}h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:18px 0 6px}.sub{color:#555;margin-bottom:12px}
table{border-collapse:collapse;width:100%}th,td{border:1px solid #bbb;padding:4px 6px;text-align:left;vertical-align:top}th{background:#f0f0f0}td.w{color:#8a5a00;font-size:12px}
table.kv{width:auto}table.kv th{width:170px}@media print{body{margin:10mm}}</style></head><body>
<h1>${esc(tr('Einrichteblatt'))}: ${esc(name)}</h1><div class="sub">${esc(new Date().toLocaleString(locale()))} · Frezari</div>
<table class="kv">${kv}</table>
<h2>${esc(tr('Werkzeuge'))}</h2><table><tr><th>T</th><th>${esc(tr('Name'))}</th><th>${esc(tr('Typ'))}</th><th>Ø mm</th><th>${esc(tr('Schneidenlänge'))}</th><th>${esc(tr('Ausspannlänge'))}</th><th>${esc(tr('tiefstes Z'))}</th><th>${esc(tr('Operationen'))}</th></tr>${trows}</table>
<h2>${esc(tr('Operationen'))}</h2><table><tr><th>#</th><th>${esc(tr('Operation'))}</th><th>T</th><th>${esc(tr('Drehzahl'))}</th><th>${esc(tr('Vorschub'))}</th><th>${esc(tr('Zustellung'))}</th><th>${esc(tr('tiefstes Z'))}</th><th>${esc(tr('Zeit'))}</th><th>${esc(tr('Hinweise'))}</th></tr>${rows}</table>
</body></html>`;
    if (window.__fw) window.__fw.lastSheet = html;
    const path = await window.fw.save({ kind: 'blatt', title: tr('Einrichteblatt speichern'), defaultPath: `${name.replace(/[\\/:*?"<>|]/g, '_')} – ${tr('Einrichteblatt')}.html`, filters: [{ name: 'HTML', extensions: ['html'] }], data: html });
    if (path) savedToast(path);
  };
  const save = async () => {
    if (!last) { toast('Nichts auszugeben.', 'warn'); return; }
    let name = ((p.post.programName || p.name || 'Programm') + sideSuffix()).replace(/[\\/:*?"<>|]/g, '_');
    if (last.post.fileName) name = last.post.fileName(name);   // Heidenhain: Dateiname = Programmname im BEGIN PGM
    const path = await window.fw.save({ kind: 'nc', title: 'NC-Datei speichern', defaultPath: `${name}.${last.ext}`, filters: [{ name: last.post.name, extensions: [last.ext] }, { name: 'Alle Dateien', extensions: ['*'] }], data: last.text });
    if (path) savedToast(path);
  };
  const prevBtn = h('button', { class: 'btn', onclick: () => { showPreview = !showPreview; right.hidden = !showPreview; prevBtn.textContent = showPreview ? 'Vorschau ausblenden' : 'Vorschau zeigen'; } }, 'Vorschau ausblenden');
  modal('NC-Code erzeugen', body, h('div', { class: 'mf' }, prevBtn, h('span', { style: 'flex:1' }),
    h('button', { class: 'btn', id: 'nc-sheet', title: 'Druckbare Übersicht für die Maschine: Rohteil, Nullpunkt, Werkzeuge mit Ausspannlänge, Operationen mit Drehzahl, Vorschub und Zeit', onclick: sheet }, 'Einrichteblatt …'),
    h('button', { class: 'btn', onclick: () => { navigator.clipboard.writeText(last?.text || ''); toast('In die Zwischenablage kopiert.', 'ok'); } }, 'Kopieren'),
    h('button', { class: 'btn primary big', onclick: save }, 'NC-Datei speichern …')), { width: 1180 });
  // zuerst kurz: welche Fräser in welcher Reihenfolge – erst nach „Stimmt so“ das NC-Fenster (Schutz vor Überraschungen
  // wie einem vergessenen zweiten Schlichtfräser)
  const tc = toolCheckCard(ops.filter(o => sel.has(o.id) && S.results.get(o.id)?.moves).flatMap(o => opParts(o).map(pt => Object.assign(pt, { op: o }))));
  if (tc) $('#modalbox').append(tc);
}
// Werkzeugübersicht vor dem NC-Code: je Werkzeugwechsel der Fräser (Kreis in Größe des Durchmessers), Nummer, Ø und die
// Operationen dazu; dazwischen „Werkzeugwechsel“. Eine Operation mit zwei Fräsern (Schruppen + eigener Schlichtfräser)
// steht in einem eigenen Rahmen mit Überschrift. Größter/kleinster Fräser markiert. Abschaltbar (Haken unten,
// Einstellungen → Allgemein).
function toolCheckCard(parts) {
  if (SETTINGS.ncToolCheck === false) return null;
  const steps = [];
  for (const pt of parts) {
    const t = pt.tool; if (!t) continue;
    const two = parts.some(q => q.op === pt.op && q !== pt && q.tool && q.tool.id !== t.id);
    // wofür der Fräser in dieser Strategie da ist (Ausräumen mit Schlichtgang: Schruppen, Schlichten oder beides)
    const o = pt.op, rf = ['adaptive', 'pocket', 'rest'].includes(o.type);
    const role = two ? tr(pt.part ? 'Schlichten' : 'Schruppen')
      : rf ? (o.rough === false ? tr('Schlichten') : o.finish ? tr('Schruppen') + ' + ' + tr('Schlichten') : tr('Schruppen')) : '';
    const entry = { name: tr(pt.name), role, two, op: pt.op };
    const last = steps[steps.length - 1];
    if (last && last.t.id === t.id && last.t.number === t.number) last.ops.push(entry);
    else steps.push({ t, ops: [entry] });
  }
  if (!steps.length) return null;
  const dias = steps.map(s => +s.t.diameter || 0), dmax = Math.max(...dias), dmin = Math.min(...dias), distinct = new Set(dias).size > 1;
  const close = () => card.remove();
  const row = (s, i, inGroup) => {
    const d = +s.t.diameter || 0, px = Math.max(8, Math.round(44 * Math.sqrt(d / (dmax || 1))));
    const tags = [];
    if (distinct && d === dmax) tags.push(h('span', { class: 'tc-tag big' }, tr('größter Fräser')));
    if (distinct && d === dmin) tags.push(h('span', { class: 'tc-tag small' }, tr('kleinster Fräser')));
    const ops = s.ops.map(e => (inGroup && e.op === inGroup ? null : e.role ? `${e.name} (${e.role})` : e.name)).filter(Boolean);
    const role = inGroup ? s.ops.find(e => e.op === inGroup)?.role : '';
    return h('div', { class: 'tc-row' + (role ? ' tc-role' : '') },
      h('span', { class: 'tc-n' }, String(i + 1)),
      h('span', { class: 'tc-ic' }, h('span', { class: 'tc-dot', style: `width:${px}px;height:${px}px` })),
      h('div', { class: 'tc-main' },
        h('div', { class: 'tc-t' }, role ? h('span', { class: 'tc-rl' }, role) : null, h('b', {}, `T${s.t.number}`), h('span', { class: 'tc-d' }, `Ø ${fmt(d, 3)} mm`), ...tags),
        h('div', { class: 'tc-name' }, tr(s.t.name || '')),
        ops.length ? h('div', { class: 'tc-ops' }, (role ? tr('außerdem') + ': ' : '') + ops.join(' · ')) : null));
  };
  const chg = () => h('div', { class: 'tc-chg' }, tr('⇅ Werkzeugwechsel'));
  // Operationen mit zwei Fräsern: aufeinanderfolgende Schritte, die dieselbe Operation enthalten, in einen Rahmen
  const items = [];
  for (let i = 0; i < steps.length; i++) {
    const op2 = steps[i].ops.find(e => e.two)?.op;
    if (op2 && i + 1 < steps.length && steps[i + 1].ops.some(e => e.op === op2)) {
      if (items.length) items.push(chg());
      items.push(h('div', { class: 'tc-grp' },
        h('div', { class: 'tc-gh' }, tr('{0}: 2 Fräser in einer Operation').replace('{0}', steps[i].ops.find(e => e.op === op2).name)),
        row(steps[i], i, op2), chg(), row(steps[i + 1], i + 1, op2)));
      i++;
    } else { if (items.length) items.push(chg()); items.push(row(steps[i], i, null)); }
  }
  const off = h('input', { type: 'checkbox', id: 'tc-off' });
  const card = h('div', { id: 'toolcheck' }, h('div', { class: 'tc-box' },
    h('h3', {}, tr('Werkzeuge in diesem Programm')),
    h('div', { class: 'tc-sub' }, tr('{0} Werkzeug(e), {1} Werkzeugwechsel an der Maschine – bitte prüfen, ob die Fräser passen.').replace('{0}', new Set(steps.map(s => s.t.id)).size).replace('{1}', Math.max(0, steps.length - 1))),
    h('div', { class: 'tc-list' }, ...items),
    h('div', { class: 'tc-foot' },
      h('label', { class: 'tc-off', title: tr('Wieder einschalten: Einstellungen → Allgemein') }, off, tr('Diese Übersicht nicht mehr anzeigen')),
      h('span', { style: 'flex:1' }),
      h('button', { class: 'btn', onclick: () => { close(); document.querySelector('#modalbox .mh .btn')?.click(); } }, tr('Abbrechen')),
      h('button', { class: 'btn primary big', id: 'tc-ok', onclick: () => { if (off.checked) { SETTINGS.ncToolCheck = false; saveSettings(); } close(); } }, tr('✓ Stimmt so – weiter')))));
  return card;
}

// ---------------------------------------------------------------------------
// Eigene Maschine (Vorlagen-Postprozessor, ohne Programmieren)
export const POST_TEMPLATE_DEFAULT = {
  name: 'Meine Maschine', ext: 'nc', decimals: 3, lineNumbers: false, arcs: true, comment: 'paren', toolList: true,
  header: 'G90 G94 G17\nG21', toolChange: 'T{T} M6', spindleOn: 'S{S} M3', spindleOff: 'M5',
  coolantOn: 'M8', coolantOff: 'M9', footer: 'M5\nG0 Z{SAFEZ}\nM30', dwell: 'G4 P{SEC}', opComments: true,
};
const safeZ = (ctx) => { const z = ctx.job.zRange?.[1]; return Math.max(5, Math.ceil((Number.isFinite(z) ? z : 0) + 5)); };
export function templatePost(c) {
  const sub = (txt, vars) => String(txt || '').split(/\r?\n/).map(l => l.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m))).filter(l => l.trim() !== '');
  const out = (ctx, txt, vars = {}) => { for (const l of sub(txt, Object.assign({ NAME: ctx.job.name || '' }, vars))) ctx.w.line(l); };
  return {
    id: 'custom-' + c.id, name: c.name, ext: c.ext || 'nc', user: true, custom: c, arcs: !!c.arcs, wcs: false,
    description: 'Eigene Maschine (Vorlage). Platzhalter: {T} Werkzeugnummer, {S} Drehzahl, {NAME} Programmname, {SEC} Sekunden, {SAFEZ} Sicherheitshöhe.',
    format: { decimals: Math.max(1, Math.min(5, +c.decimals || 3)), feedDecimals: 0, lineNumbers: !!c.lineNumbers },
    commentStyle: c.comment === 'semicolon' ? 'semicolon' : 'paren',
    props: [{ id: 'arcs', name: 'Kreisbögen ausgeben (G2/G3)', type: 'bool', default: !!c.arcs }, { id: 'comments', name: 'Kommentare ausgeben', type: 'bool', default: c.comment !== 'none' }],
    header(ctx) { if (ctx.job.name) ctx.w.comment(ctx.job.name); if (c.toolList) for (const op of ctx.job.ops) ctx.w.comment(`T${op.tool.number} ${op.tool.name}`); out(ctx, c.header); },
    opStart(ctx, op) { if (c.opComments) ctx.w.comment(op.name); },
    toolChange(ctx, tool) { out(ctx, c.toolChange, { T: tool.number }); },
    spindleOn(ctx, rpm) { out(ctx, c.spindleOn, { S: Math.round(rpm) }); },
    spindleOff(ctx) { out(ctx, c.spindleOff); },
    coolant(ctx, mode) { out(ctx, mode === 'off' ? c.coolantOff : c.coolantOn); },
    dwell(ctx, s) { out(ctx, c.dwell || 'G4 P{SEC}', { SEC: ctx.fmt(s, 3) }); },
    // {SAFEZ}: 5 mm über dem höchsten Punkt des Programms (früher fest Z5 – lag bei hohen Teilen unter den Eilgängen)
    retract(ctx) { ctx.w.line('G0', 'Z' + ctx.fmt(safeZ(ctx))); },
    footer(ctx) { out(ctx, c.footer, { SAFEZ: ctx.fmt(safeZ(ctx)) }); },
  };
}
export function openPostTemplateEditor(existing, onSaved) {
  const c = Object.assign({}, POST_TEMPLATE_DEFAULT, existing || {}, { id: existing?.id || Date.now().toString(36) });
  if (!existing) c.name = tr(c.name);
  const f = (label, key, type = 'text', opts) => {
    let inp;
    if (type === 'area') { inp = h('textarea', { class: 'tplarea', rows: 3, spellcheck: 'false' }); inp.value = c[key] || ''; inp.oninput = () => { c[key] = inp.value; prev(); }; }
    else if (type === 'bool') { inp = h('input', { type: 'checkbox' }); inp.checked = !!c[key]; inp.onchange = () => { c[key] = inp.checked; prev(); }; }
    else if (type === 'sel') { inp = h('select', {}, ...opts.map(([v, t]) => h('option', { value: v }, t))); inp.value = c[key]; inp.onchange = () => { c[key] = inp.value; prev(); }; }
    else { inp = h('input', { class: 'text', value: c[key] ?? '' }); inp.oninput = () => { c[key] = type === 'num' ? +inp.value : inp.value; prev(); }; }
    return helpOn(h('div', { class: 'fld' + (type === 'area' ? ' wide' : '') }, h('label', {}, label), inp), label, TPL_TIP[key]);
  };
  const preview = h('textarea', { class: 'code', readonly: true, style: 'min-height:420px' });
  const prev = () => {
    try {
      const post = templatePost(c);
      const t = { id: 'x', number: 1, name: 'Schaftfräser Ø6', diameter: 6, shankDiameter: 6, fluteLength: 15 };
      const mv = new Float64Array([0, 0, 0, 5, 0, 1, 10, 0, -1, 600, 1, 10, 10, -1, 600, 0, 10, 10, 5, 0]);
      preview.value = runPost(post, { name: tr('Beispiel'), origin: [0, 0, 0], ops: [{ name: tr('Beispiel-Operation'), tool: Object.assign({}, t, { name: tr(t.name) }), moves: mv, rpm: 12000, coolant: 'flood' }] }, {}).text;
    } catch (err) { preview.value = 'Fehler: ' + err.message; }
  };
  const left = h('div', { class: 'ncleft' },
    h('div', { class: 'note' }, 'Trage die Befehle deiner Steuerung ein. Platzhalter: {T} Werkzeugnummer, {S} Drehzahl, {NAME} Programmname, {SEC} Sekunden. Rechts siehst du sofort ein Beispielprogramm.'),
    h('div', { class: 'grp' }, f('Name der Maschine', 'name'), f('Dateiendung', 'ext'), f('Nachkommastellen', 'decimals', 'num'),
      f('Kommentare', 'comment', 'sel', [['paren', '( Kommentar )'], ['semicolon', '; Kommentar'], ['none', 'keine']]),
      f('Satznummern (N10, N20 …)', 'lineNumbers', 'bool'), f('Kreisbögen G2/G3', 'arcs', 'bool'), f('Werkzeugliste im Kopf', 'toolList', 'bool')),
    h('div', { class: 'grp' }, f('Programmanfang', 'header', 'area'), f('Werkzeugwechsel', 'toolChange', 'area'), f('Spindel an', 'spindleOn', 'area'), f('Spindel aus', 'spindleOff', 'area'),
      f('Kühlung an', 'coolantOn', 'area'), f('Kühlung aus', 'coolantOff', 'area'), f('Verweilen', 'dwell', 'area'), f('Programmende', 'footer', 'area')));
  const body = h('div', { class: 'mb' }, left, h('div', { class: 'ncright' }, preview));
  prev();
  const close = modal(existing ? 'Eigene Maschine bearbeiten' : 'Eigene Maschine anlegen', body, h('div', { class: 'mf' },
    existing ? h('button', { class: 'btn danger', onclick: () => { if (!confirm('Diese Maschine löschen?')) return; SETTINGS.customPosts = SETTINGS.customPosts.filter(x => x.id !== c.id); saveSettings(); refreshPosts(); close(); onSaved?.('carvera-air'); } }, 'Löschen') : null,
    h('span', { style: 'flex:1' }),
    h('button', { class: 'btn primary', onclick: () => {
      const list = SETTINGS.customPosts.filter(x => x.id !== c.id); list.push(c); SETTINGS.customPosts = list; saveSettings(); refreshPosts();
      close(); toast(`Maschine „${c.name}“ gespeichert.`, 'ok'); onSaved?.('custom-' + c.id);
    } }, 'Speichern')), { width: 1100 });
}
export function refreshPosts() {
  S.posts = S.posts.filter(x => !x.custom).concat(SETTINGS.customPosts.map(templatePost));
}

// ---------------------------------------------------------------------------
// Einstellungen
export function openSettings(startTab = 'general') {
  let tab = startTab;
  const nav = h('div', { class: 'setnav' });
  const content = h('div', { class: 'setbody' });
  const body = h('div', { class: 'mb' }, nav, content);
  const TABS = [['general', 'Allgemein'], ['look', 'Darstellung'], ['colors', 'Farben'], ['nav', 'Navigation'], ['calc', 'Rechnen'], ['machines', 'Maschinen']];
  const row = (label, input, hint, tip) => helpOn(h('div', { class: 'fld' }, h('label', {}, label, hint ? h('div', { class: 'tsub' }, hint) : null), input), label, tip || SET_TIP[label] || hint);
  const sel = (key, opts, after) => { const e = h('select', {}, ...opts.map(([v, t]) => h('option', { value: v }, t))); e.value = String(SETTINGS[key]); e.onchange = () => { SETTINGS[key] = isNaN(+e.value) || e.value === '' || key === 'defaultAccuracy' ? e.value : +e.value; saveSettings(); after?.(); }; return e; };
  const chk = (key) => { const e = h('input', { type: 'checkbox' }); e.checked = !!SETTINGS[key]; e.onchange = () => { SETTINGS[key] = e.checked; saveSettings(); }; return e; };
  const rng = (key, min, max, step, fmtv) => {
    const lab = h('span', { class: 'rngv' }, fmtv(SETTINGS[key]));
    const e = h('input', { type: 'range', min, max, step, value: SETTINGS[key] });
    e.oninput = () => { lab.textContent = fmtv(+e.value); };
    e.onchange = () => { SETTINGS[key] = +e.value; saveSettings(); };
    return h('div', { class: 'rngrow' }, e, lab);
  };
  // Schnellwahl Akzentfarbe (erste = Standard, passend zu Symbolen und Erklärbildern)
  const ACCENTS = [['#d4a03c', 'Gold (passend zu den Symbolen)'], ['#f0a030', 'Orange'], ['#35c46a', 'Grün'], ['#3d9df3', 'Blau'], ['#e5484d', 'Rot'], ['#9b7bf0', 'Violett']];
  const color = (key, sub) => { const e = h('input', { type: 'color', value: sub ? SETTINGS.colors[key] : SETTINGS[key] }); e.oninput = () => { if (sub) SETTINGS.colors[key] = e.value; else SETTINGS[key] = e.value; saveSettings(); }; return e; };
  const render = () => {
    nav.innerHTML = '';
    for (const [id, name] of TABS) nav.append(h('div', { class: 'setnavi' + (tab === id ? ' on' : ''), onclick: () => { tab = id; render(); } }, name));
    content.innerHTML = '';
    if (tab === 'general') {
      content.append(h('h3', {}, 'Allgemein'),
        row('Sprache / Language', sel('lang', [['de', 'Deutsch'], ['en', 'English']], () => location.reload()), 'Wechsel lädt die Oberfläche neu.'),
        row('Erklärungen zur Werkzeugleiste', chk('toolbarHelp'), 'Mauszeiger kurz über einem Symbol oben: Fenster mit Zeichnung und den wichtigsten Punkten.'),
        row('Geführte Einstellung bei neuen Operationen', chk('guide'), 'Beim ersten Benutzen jeder Strategie Schritt für Schritt durch die wichtigsten Einstellungen; der Rest wird leicht abgedunkelt. Jederzeit wieder über „Geführt“ im Einstellungsbereich.'),
        row('Fensterrahmen des Systems', (() => { const e = h('input', { type: 'checkbox' }); e.checked = !!SETTINGS.nativeFrame; e.onchange = () => { SETTINGS.nativeFrame = e.checked; saveSettings(); render(); }; return e; })(),
          'Aus: einheitliche Titelleiste von Frezari. An: Titelleiste des Betriebssystems.'),
        (!!SETTINGS.nativeFrame === !!window.fw?.frame?.custom) ? h('div', { class: 'btnrow' }, h('span', { class: 'tsub', style: 'align-self:center' }, 'Wird nach einem Neustart wirksam.'), h('button', { class: 'btn small', onclick: () => window.fw.relaunch?.() }, 'Jetzt neu starten')) : null,
        row('Vor dem NC-Code die Werkzeuge zeigen', (() => { const e = h('input', { type: 'checkbox', id: 'set-toolcheck' }); e.checked = SETTINGS.ncToolCheck !== false; e.onchange = () => { SETTINGS.ncToolCheck = e.checked; saveSettings(); }; return e; })(),
          'Beim Klick auf „NC-Code“ zuerst die Übersicht: welche Fräser in welcher Reihenfolge, wie groß, für welche Operation.'),
        row('Automatisch nach neuen Versionen suchen', (() => { const e = h('input', { type: 'checkbox', id: 'set-update' }); e.checked = SETTINGS.updateCheck !== false; e.onchange = () => { SETTINGS.updateCheck = e.checked; SETTINGS.updateNext = 0; saveSettings(); }; return e; })(),
          'Einmal am Tag fragt Frezari GitHub nach der neuesten Versionsnummer – sonst wird nichts gesendet. Heruntergeladen wird nur, wenn du es im Hinweis anklickst.'),
        h('div', { class: 'btnrow' }, h('button', { class: 'btn small', id: 'set-update-now', onclick: () => manualUpdateCheck() }, 'Jetzt nach Updates suchen')),
        h('div', { class: 'note' }, 'Frezari merkt sich automatisch, in welchem Ordner du zuletzt Projekte, Modelle, NC-Dateien und Fräser geöffnet oder gespeichert hast, und startet die Dialoge dort.'),
        h('div', { class: 'btnrow' }, h('button', { class: 'btn', onclick: () => window.fw.openDataFolder?.() }, 'Datenordner öffnen'),
          h('button', { class: 'btn danger', onclick: () => { if (confirm('Alle Einstellungen auf Standard zurücksetzen?')) { resetSettings(); render(); } } }, 'Einstellungen zurücksetzen')));
    } else if (tab === 'look') {
      content.append(h('h3', {}, 'Darstellung'),
        row('Farbschema', sel('theme', [['dark', 'Dunkel'], ['light', 'Hell'], ['system', 'wie das System']])),
        row('Größe der Oberfläche', rng('uiScale', 0.8, 1.5, 0.05, (v) => Math.round(v * 100) + ' %'), 'Alles größer oder kleiner (wie Zoom).'),
        row('Schriftgröße', rng('fontSize', 11, 17, 1, (v) => v + ' px')),
        row('Akzentfarbe', h('div', { class: 'accrow' }, color('accent'), ...ACCENTS.map(([c, n]) => h('button', { class: 'accsw' + (SETTINGS.accent === c ? ' on' : ''), title: n, style: `background:${c}`, onclick: () => { SETTINGS.accent = c; saveSettings(); render(); } }))),
          'Gold passt zu den Symbolen und Erklärbildern.'),
        row('Rohteil-Durchsicht', rng('stockOpacity', 0.05, 0.6, 0.01, (v) => Math.round((1 - v) * 100) + ' % durchsichtig')),
        row('Tischraster anzeigen', chk('showGrid')));
    } else if (tab === 'colors') {
      content.append(h('h3', {}, 'Farben in der 3D-Ansicht'));
      for (const [k, n] of [['model', 'Modell'], ['stock', 'Rohteil'], ['cut', 'Schnitt'], ['rapid', 'Eilgang'], ['link', 'Verbindung'], ['ramp', 'Rampe / Helix'], ['plunge', 'Eintauchen'], ['thread', 'Gewinde']]) content.append(row(n, color(k, true)));
      content.append(h('div', { class: 'btnrow' }, h('button', { class: 'btn', onclick: () => { SETTINGS.colors = JSON.parse(JSON.stringify(DEFAULT_SETTINGS.colors)); saveSettings(); render(); } }, 'Standardfarben')));
    } else if (tab === 'nav') {
      content.append(h('h3', {}, 'Navigation (wie Tinkercad)'),
        h('div', { class: 'kv' }, h('span', {}, 'Drehen'), h('span', {}, 'rechte Maustaste ziehen (oder Strg + linke)'), h('span', {}, 'Verschieben'), h('span', {}, 'mittlere Taste oder Umschalt + rechte'), h('span', {}, 'Zoomen'), h('span', {}, 'Mausrad, + / −'), h('span', {}, 'Alles einpassen'), h('span', {}, 'F'), h('span', {}, 'Messen'), h('span', {}, 'M'), h('span', {}, 'Rückgängig / Wiederholen'), h('span', {}, 'Strg+Z / Strg+Y'), h('span', {}, 'Einstellungen'), h('span', {}, 'Strg+,'), h('span', {}, 'Operation löschen / umbenennen / duplizieren'), h('span', {}, 'Entf / F2 / Strg+D'), h('span', {}, 'Menü einer Operation'), h('span', {}, 'Rechtsklick in der Liste')),
        row('Zoom zum Mauszeiger', chk('zoomToCursor')),
        row('Drehgeschwindigkeit', rng('orbitSpeed', 0.3, 2, 0.1, (v) => v.toFixed(1) + '×')));
    } else if (tab === 'calc') {
      content.append(h('h3', {}, 'Rechnen'),
        row('Rechengenauigkeit für neue Projekte', sel('defaultAccuracy', [['auto', 'automatisch'], ['0.05', 'fein (0,05 mm)'], ['0.1', 'normal (0,1 mm)'], ['0.15', 'grob (0,15 mm)']])),
        row('Prozessorkerne zum Rechnen', sel('maxWorkers', [[0, 'automatisch'], [1, '1'], [2, '2'], [4, '4'], [6, '6'], [8, '8'], [12, '12'], [16, '16']]), 'Mehr Kerne = schneller, aber mehr Last. Automatisch: alle bis auf einen.'),
        h('div', { class: 'note', id: 'engine-info' }, S.engine ? `Rechenkern: ${S.engine.kern ? 'Rust (WebAssembly)' : 'JavaScript'} · ${S.engine.cores} ${S.engine.cores === 1 ? 'Kern' : 'Kerne'} beim Rechnen` : 'Rechenkern: noch nicht gestartet'));
    } else if (tab === 'machines') {
      content.append(h('h3', {}, 'Eigene Maschinen'), h('div', { class: 'note' }, 'Für Steuerungen, die nicht in der Liste stehen: Befehle für Werkzeugwechsel, Spindel, Kühlung und Programmende eintragen – fertig.'));
      for (const c of SETTINGS.customPosts) content.append(h('div', { class: 'shape' }, h('span', { class: 'grow' }, `${c.name} (.${c.ext})`), h('button', { class: 'btn small', onclick: () => openPostTemplateEditor(c, () => openSettings('machines')) }, 'Bearbeiten')));
      content.append(h('div', { class: 'btnrow' }, h('button', { class: 'btn primary', onclick: () => openPostTemplateEditor(null, () => openSettings('machines')) }, '+ Eigene Maschine anlegen')));
    }
  };
  render();
  modal('Einstellungen', body, h('div', { class: 'mf' }, h('button', { class: 'btn primary', onclick: () => { $('#modal').hidden = true; refreshTree(); renderProps(); } }, 'Fertig')), { width: 820 });
}

// ---------------------------------------------------------------------------
const sw = (k) => `<i style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${SETTINGS.colors[k]};margin-right:4px;vertical-align:-1px"></i>`;
const HELP_DE = () => `
  <h3 style="margin-top:0">So geht's – in 6 Schritten</h3>
  <ol>
   <li><b>Importieren</b>: STEP, STL, OBJ, IGES oder DAE (Collada, z. B. aus SketchUp) laden. Mit „Ausrichtung drehen“ die zu fräsende Seite nach oben (+Z) legen.</li>
   <li><b>Rohteil</b>: Größe/Aufmaß und den <b>Nullpunkt</b> wählen (Carvera: meist oben vorne links; auch Kantenmitte, Mitte, Unterseite, Abstand von der Kante oder ein Punkt am Modell wie die Mitte einer Bohrung).</li>
   <li><b>Werkzeuge</b>: In der Fräser-Bibliothek „+ Neuer Fräser“, Typ anklicken, Durchmesser eintragen. Jeder Fräser bleibt dauerhaft gespeichert.</li>
   <li><b>Schruppen</b>: „Adaptiv“ anlegen, Werte einstellen, <b>Anwenden</b>. Die Bahnen erscheinen schon während der Berechnung. Danach „Rest“ mit kleinerem Fräser für Innenecken.</li>
   <li><b>Schlichten / Bohren</b>: Planen, Kontur, Parallel, Wasserlinie, Bohren, Gewinde.</li>
   <li><b>Simulation</b> und <b>Prüfen</b>, dann <b>NC-Code</b> speichern (z. B. „Makera Carvera Air“).</li>
  </ol>
  <h3>Die Bearbeitungen</h3>
  <p><b>Adaptiv</b>: Schruppen mit gleichmäßiger Last. <b>3D-Tasche</b>: klassisches Ausräumen in Ringen. <b>Rest</b>: nur was ein größerer Fräser stehen ließ.<br>
  <b>Planen</b>: Rohteiloberseite plan fräsen. <b>Kontur</b>: Außen- oder Innenkontur, auf Wunsch ausschneiden mit Haltestegen. <b>Parallel</b>: Schlichten flacher Flächen. <b>Wasserlinie</b>: Schlichten steiler Wände.<br>
  <b>Bohren</b>: Bohrungen im Bild anklicken (oder automatisch nach Durchmesser wählen); einfach, Tieflochbohren oder Spanbruch. Die Carvera kennt keine Bohrzyklen (G81/G83) – Frezari schreibt die Bewegungen deshalb einzeln aus.<br>
  <b>Gewinde</b>: Gewindefräser anlegen, Gewinde (z. B. M6) wählen, Bohrung anklicken. Innen und außen, rechts und links. Vorher das Kernloch bohren (M6 → Ø5).</p>
  <h3>Kleine Zeichnungen</h3>
  <p>Neben vielen Werten steht ein kleines Bild. Darauf zeigen, zeigt groß, was der Wert bedeutet (z. B. seitliche und axiale Zustellung).</p>
  <h3>Rückgängig</h3>
  <p><b>Strg + Z</b> = rückgängig, <b>Strg + Y</b> = wiederholen (bis 200 Schritte). Gilt für alles im Projekt: Operationen, Rohteil, Nullpunkt, Modell-Ausrichtung, Aufspannungen, Negativ-Aufnahme, 4-Achs-Einrichtung, Fräser, Maschine – auch direkt nach einer Eingabe. Nur beim Tippen in ein Feld nimmt Strg + Z zuerst das Getippte zurück.</p>
  <p><b>Rundgang:</b> Unten „Rundgang starten“ zeigt noch einmal, welcher Bereich wofür ist.</p>
  <h3>Operationen in der Liste</h3>
  <p><b>Rechtsklick</b> auf eine Operation: berechnen, umbenennen (F2), duplizieren (Strg+D), ein-/ausschalten, Werkzeugweg ein-/ausblenden, verschieben, löschen (Entf).</p>
  <h3>Fenster anpassen</h3>
  <p>Die Ränder der linken und rechten Leiste lassen sich mit der Maus breiter oder schmaler ziehen; Doppelklick auf den Rand = Standardbreite. Einstellungen: <b>Strg + ,</b></p>
  <h3>Modell ausrichten</h3>
  <p>Einrichtung: 90°-Knöpfe, beliebige Winkel um X/Y/Z oder „Fläche nach oben“ bzw. „Fläche auf den Tisch“ und dann eine Modellfläche anklicken.</p>
  <h3>Rohteil drehen und verschieben</h3>
  <p>Einrichtung → „Lage: Modell im Rohteil“: ⟲/⟳ 90°, beliebiger Winkel, „Im Bild verschieben“ oder Abstand vom Modell zu jeder Rohteilkante eingeben (links, rechts, vorne, hinten, oben, unten) – z. B. Modell 5 mm von der linken Kante. „Mittig“ setzt das Modell in die Mitte.</p>
  <h3>Aufspannungen – Teil wenden oder neu einspannen</h3>
  <p>Für Teile, die von mehreren Seiten gefräst werden: „⇅ Aufspannung 2 anlegen“ dreht Rohteil und Modell zusammen um (gleicher Versatz). Unter Einrichtung → „Aufspannungen“ gibt es weitere Lagen (vordere/hintere/linke/rechte Seite nach oben), in jeder Aufspannung lässt sich das Werkstück weiterdrehen oder eine angeklickte Fläche nach oben legen. Jede Aufspannung (A1, A2, A3 …) hat eigene Operationen, einen eigenen Nullpunkt und ein eigenes NC-Programm und rechnet mit dem Material, das nach allen vorherigen übrig ist.</p>
  <h3>Messen</h3>
  <p>Taste <b>M</b> oder Lineal-Knopf: zwei Punkte anklicken. Rastet an Ecken, Kanten und Kreismitten ein; über einer Bohrung wird der Durchmesser angezeigt.</p>
  <h3>Zustelltiefe</h3>
  <p>Jede Schicht ist genau so dick wie eingestellt, nur die unterste ist der Rest. Ebene Flächen bekommen Zusatzdurchgänge nur dort, wo sie liegen.</p>
  <h3>Schlichten</h3>
  <p><b>Hilfe zu jeder Einstellung:</b> einfach mit der Maus darüberfahren – ein Fenster erklärt sie, oft mit Zeichnung.</p>
  <p>Reiter <b>Schlichten</b> (Adaptiv, Tasche): <b>Schruppen</b> und <b>Schlichten</b> einzeln ein- und ausschalten – z. B. eine Operation nur zum Schruppen und eine zweite nur zum Schlichten. Beim Schlichten fräst der Fräser das Aufmaß an Wänden (Wasserlinie mit Anfahrbogen) und auf ebenen Böden auf Fertigmaß – exakt gegen das 3D-Modell gerechnet, Genauigkeit einstellbar (z. B. 0,01 mm). Auf Schrägen und Rundungen bleibt eine Stufe bis zur eingestellten <b>Stufenhöhe</b>. Stellen, an die das Schruppen nicht kam, werden nicht geschlichtet (Hinweis erscheint). Eigener <b>Schlichtfräser</b> (z. B. Kugelfräser): Die Maschine hält vor dem Schlichten zum Werkzeugwechsel an; gleicher Fräser: kein Stopp. Drehzahl, Vorschübe, Zustelltiefe (ab Oberkante), Zwischenbahnen auf Schrägen und Aufmaß sind dort eigens einstellbar.</p>
  <h3>Bereich begrenzen</h3>
  <p>Reiter <b>Bereich</b>: Rechteck, Kreis oder Polygon zeichnen oder Modellflächen anklicken. Formen können auch <b>ausschließen</b>.</p>
  <h3>Maus und Tasten (wie Tinkercad)</h3>
  <p><b>Rechte Maustaste</b> ziehen = drehen · <b>mittlere Taste</b> (oder Umschalt + rechte) = verschieben · <b>Mausrad</b> = zoomen · <b>Strg + linke Taste</b> = drehen.<br>
  <b>F</b> = alles einpassen · <b>+ / −</b> = zoomen · <b>M</b> = messen · Leertaste in der Simulation = Start/Pause.</p>
  <h3>Farben der Werkzeugwege</h3>
  <p>${sw('cut')}Schnitt · ${sw('rapid')}Eilgang · ${sw('link')}Verbindung (bleibt unten) · ${sw('ramp')}Helix/Rampe · ${sw('plunge')}Eintauchen · ${sw('thread')}Gewinde. Farben lassen sich unter Einstellungen → Farben ändern.</p>
  <h3>Rohling fräsen (ohne 3D-Modell)</h3>
  <p>„Rohling“ in der Leiste: Rechteck, Vieleck (3-, 5-, 6- oder 8-Eck) oder Zylinder eingeben, Frästiefe und Fräser wählen – fertig ist der G-Code. „Außen“ lässt die Form stehen (Rohling, Zapfen, Scheibe ausschneiden, auf Wunsch rundherum freiräumen und mit Haltestegen), „Tasche“ vertieft sie. Optional erst die Oberseite planen und am Ende ein Schlichtumlauf. Nullpunkt an einer Ecke, Kantenmitte oder der Mitte, Z0 an der Ober- oder Unterseite, jeweils mit Abstand von der Kante. Die Eingaben werden gemerkt. „✂ Abschneiden“: Rohmaterial (Breite, Länge, Dicke) eingeben, Schnittlinie und Abstand von der Kante wählen – der Fräser trennt das Material an dieser Stelle ganz durch. Das gewählte Stück bekommt genau das Maß, auf Wunsch mit Haltestegen.</p>
  <h3>Andere Maschinen</h3>
  <p>NC-Code → „+ Eigene Maschine“: Befehle für Werkzeugwechsel, Spindel, Kühlung und Programmende eintragen – fertig, ohne Programmieren. Für Fortgeschrittene: JavaScript-Postprozessor in den Postprozessor-Ordner legen.</p>
  <h3>Einstellungen</h3>
  <p>Zahnrad oben rechts: Sprache (Deutsch/English), hell/dunkel, Größe, Schrift, Farben, Navigation, Prozessorkerne.</p>
  <p style="color:var(--dim)">Frezari 1.0 – 3-Achs-CAM.</p>`;
const HELP_EN = () => `
  <h3 style="margin-top:0">How it works – 6 steps</h3>
  <ol>
   <li><b>Import</b>: load STEP, STL, OBJ, IGES or DAE (Collada, e.g. from SketchUp). Use “Rotate orientation” to put the side to be machined on top (+Z).</li>
   <li><b>Stock</b>: choose size/offset and the <b>origin</b> (Carvera: usually top front left; also edge centre, centre, bottom, distance from the edge or a point on the model such as the centre of a hole).</li>
   <li><b>Tools</b>: in the tool library click “+ New cutter”, choose the type, enter the diameter. Every cutter is saved permanently.</li>
   <li><b>Roughing</b>: add “Adaptive”, adjust the values, <b>Apply</b>. Paths appear while computing. Then “Rest” with a smaller cutter for inside corners.</li>
   <li><b>Finishing / drilling</b>: Face, Contour, Parallel, Waterline, Drill, Thread.</li>
   <li><b>Simulation</b> and <b>Verify</b>, then save the <b>NC code</b> (e.g. “Makera Carvera Air”).</li>
  </ol>
  <h3>Operations</h3>
  <p><b>Adaptive</b>: roughing with constant load. <b>3D pocket</b>: classic offset clearing. <b>Rest</b>: only what a larger cutter left.<br>
  <b>Face</b>: face the top of the stock. <b>Contour</b>: outer or inner contour, optionally cut out with tabs. <b>Parallel</b>: finishing of flat surfaces. <b>Waterline</b>: finishing of steep walls.<br>
  <b>Drill</b>: click holes in the view (or select them automatically by diameter); simple, peck or chip-break drilling. The Carvera has no drilling cycles (G81/G83), so Frezari writes out every move.<br>
  <b>Thread</b>: create a thread mill, choose the thread (e.g. M6), click the hole. Internal and external, right- and left-hand. Drill the core hole first (M6 → Ø5).</p>
  <h3>Small drawings</h3>
  <p>Many values have a small picture next to them. Hover it to see a large drawing of what the value means (e.g. radial and axial stepover).</p>
  <h3>Undo</h3>
  <p><b>Ctrl + Z</b> = undo, <b>Ctrl + Y</b> = redo (up to 200 steps). Covers everything in the project: operations, stock, origin, model orientation, setups, negative fixture, 4-axis setup, cutters, machine – also right after an input. Only while typing in a field, Ctrl + Z first undoes the typing.</p>
  <p><b>Tour:</b> “Start tour” below shows again which area is for what.</p>
  <h3>Operations in the list</h3>
  <p><b>Right click</b> an operation: compute, rename (F2), duplicate (Ctrl+D), enable/disable, show/hide toolpath, move, delete (Del).</p>
  <h3>Adjust the window</h3>
  <p>Drag the edges of the left and right panels to make them wider or narrower; double click the edge = default width. Settings: <b>Ctrl + ,</b></p>
  <h3>Orient the model</h3>
  <p>Setup: 90° buttons, any angle about X/Y/Z, or “Face up” / “Face on table” and then click a model face.</p>
  <h3>Rotate and move the stock</h3>
  <p>Setup → “Position: model in stock”: ⟲/⟳ 90°, any angle, “Move in view” or enter the distance from the model to each stock edge (left, right, front, back, top, bottom) – e.g. model 5 mm from the left edge. “Centre” puts the model in the middle.</p>
  <h3>Setups – flip or re-clamp the part</h3>
  <p>For parts machined from several sides: “⇅ Create setup 2” turns stock and model over together (same offset). Setup → “Setups” offers more positions (front/back/left/right side up); in every setup the workpiece can be turned further or a clicked face can be put on top. Each setup (A1, A2, A3 …) has its own operations, origin and NC program and works with the material left after all previous ones.</p>
  <h3>Measure</h3>
  <p>Key <b>M</b> or the ruler button: click two points. Snaps to corners, edges and circle centres; over a hole its diameter is shown.</p>
  <h3>Stepdown</h3>
  <p>Every layer is exactly as thick as set, only the lowest one is the remainder. Flat areas get extra passes only where they are.</p>
  <h3>Finishing</h3>
  <p><b>Help for every setting:</b> just move the mouse over it – a window explains it, often with a drawing.</p>
  <p><b>Finishing</b> tab (adaptive, pocket): switch <b>roughing</b> and <b>finishing</b> on and off separately – e.g. one operation only for roughing and a second one only for finishing. When finishing, the tool mills the stock on walls (waterline with lead-in arc) and on flat floors to final size – computed exactly against the 3D model, accuracy adjustable (e.g. 0.01 mm). On slopes and rounds a step up to the set <b>step height</b> remains. Spots roughing could not reach are not finished (a note appears). Own <b>finishing tool</b> (e.g. ball end mill): the machine stops before finishing for the tool change; same tool: no stop. Spindle speed, feeds, stepdown (from the top), extra passes on slopes and stock can be set there separately.</p>
  <h3>Limit the area</h3>
  <p><b>Area</b> tab: draw a rectangle, circle or polygon, or click model faces. Shapes can also <b>exclude</b>.</p>
  <h3>Mouse and keys (like Tinkercad)</h3>
  <p>Drag with <b>right button</b> = rotate · <b>middle button</b> (or Shift + right) = pan · <b>wheel</b> = zoom · <b>Ctrl + left button</b> = rotate.<br>
  <b>F</b> = fit all · <b>+ / −</b> = zoom · <b>M</b> = measure · Space in the simulation = play/pause.</p>
  <h3>Toolpath colours</h3>
  <p>${sw('cut')}cut · ${sw('rapid')}rapid · ${sw('link')}link (stays down) · ${sw('ramp')}helix/ramp · ${sw('plunge')}plunge · ${sw('thread')}thread. Change them under Settings → Colours.</p>
  <h3>Mill a blank (no 3D model)</h3>
  <p>“Blank” in the toolbar: enter a rectangle, polygon (3, 5, 6 or 8 corners) or cylinder, choose depth and tool – the G-code is ready. “Outside” keeps the shape standing (blank, boss, cut out a disc, optionally clear around it and leave tabs), “Pocket” sinks it. Optionally face the top first and finish with a final pass. origin at a corner, edge centre or the centre, Z0 on the top or bottom, each with a distance from the edge. Your inputs are remembered. “✂ Cut off”: enter the raw material (width, length, thickness), choose the cut line and the distance from the edge – the tool cuts all the way through at that point. The chosen piece gets the exact size, optionally with tabs.</p>
  <h3>Other machines</h3>
  <p>NC code → “+ Custom machine”: enter the commands for tool change, spindle, coolant and program end – done, no programming. Advanced: put a JavaScript post processor into the post processor folder.</p>
  <h3>Settings</h3>
  <p>Gear icon top right: language (Deutsch/English), light/dark, size, font, colours, navigation, CPU cores.</p>
  <p style="color:var(--dim)">Frezari 1.0 – 3-axis CAM.</p>`;
export function openAbout() {
  const body = h('div', { class: 'mb', style: 'display:block;padding:14px 18px;overflow-y:auto;max-height:70vh;line-height:1.55' });
  body.innerHTML = isEn() ? HELP_EN() : HELP_DE();
  modal('Hilfe', body, h('div', { class: 'mf' },
    h('button', { class: 'btn', id: 'help-bug', title: tr('Fehler, Idee oder Frage öffentlich auf GitHub melden, damit alle daran mitarbeiten können.'), onclick: () => openBugReport() }, 'Problem melden'),
    h('button', { class: 'btn', id: 'help-update', title: tr('Fragt GitHub, ob es eine neuere Version von Frezari gibt.'), onclick: () => manualUpdateCheck() }, 'Nach Updates suchen'),
    h('span', { style: 'flex:1' }),
    h('button', { class: 'btn', id: 'help-tour', title: tr('Zeigt Schritt für Schritt, welcher Bereich des Programms wofür ist (wie beim ersten Start).'), onclick: () => { $('#modal').hidden = true; startTour(); } }, 'Rundgang starten'),
    h('button', { class: 'btn primary', onclick: () => { $('#modal').hidden = true; } }, 'Schließen')), { width: 760 });
}
