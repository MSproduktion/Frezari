// Fenster „Rohling fräsen“: Rechteck, Vieleck oder Zylinder ohne 3D-Modell, G-Code mit wenigen Klicks;
// dazu „Abschneiden“: Rohmaterial an einer Linie durchtrennen.
// Eingaben werden gemerkt (Speicher „rohling“). Die Bahnen rechnet core/blank.js.
import { S, h, toast, savedToast, fmt, fmtTime } from './app.js';
import { modal, numInput, fieldRow } from './dialogs.js';
import { tr, locale } from './i18n.js';
import { generateBlank, BLANK_DEFAULTS, polyApothem, polyName } from '../core/blank.js';
import { originGrid, offsetLabels, normAnchor, ANCHOR_NAMES, OFFSET_TIP, GRID_TIP } from './origin.js';
import { MATERIALS, TOOL_TYPES, suggestCutting } from '../core/tools.js';
import { runPost } from '../core/post.js';
import { STRIDE, MOVE } from '../core/toolpath.js';
import { Blank3D } from './blank3d.js';

const MILLS = ['flat', 'bull', 'oflute', 'corn'];
const COL = { [MOVE.RAPID]: '#ff4d4d', [MOVE.CUT]: '#3d9df3', [MOVE.PLUNGE]: '#ffd000', [MOVE.RAMP]: '#e040fb', [MOVE.LINK]: '#43d17a' };

// Schnittwerte für Kontur/Nut: volle Fräserbreite im Eingriff -> geringere Zustellung und Vorschub als beim adaptiven Räumen
function slotCutting(t, mat) {
  const c = suggestCutting(t, mat), m = MATERIALS[mat] || MATERIALS.alu;
  return { rpm: c.rpm, feed: Math.round(c.feed * 0.75 / 10) * 10, plunge: c.plunge, rampFeed: c.ramp, rampAngle: Math.max(2, c.rampAngle),
    stepdown: Math.round(Math.min(t.fluteLength * 0.9, t.diameter * m.ap * 0.25) * 100) / 100 };
}

export async function openBlankDialog() {
  const stored = (await window.fw?.storeGet('rohling').catch(() => null)) || {};
  const P = Object.assign({}, BLANK_DEFAULTS, { material: S.project.material || 'alu', toolId: null, coolant: 'air' }, stored);
  P.origin = normAnchor(P.origin); P.cutOrigin = normAnchor(P.cutOrigin);
  const mills = () => S.library.filter(t => MILLS.includes(t.type)).sort((a, b) => a.number - b.number);
  if (!mills().length) { toast('Keine Schaftfräser in der Bibliothek.', 'warn'); return; }
  if (!mills().some(t => t.id === P.toolId)) {
    const t = mills().find(t => t.type === 'flat' && Math.abs(t.diameter - 6) < 0.01) || mills()[0];
    P.toolId = t.id; Object.assign(P, slotCutting(t, P.material));
  }
  let postId = S.posts.find(x => x.id === (P.postId || S.project.post?.id)) ? (P.postId || S.project.post.id) : 'carvera-air';
  let view = '3d', last = null, res = null;
  const tool = () => S.library.find(t => t.id === P.toolId);
  const store = () => { try { window.fw?.storeSet('rohling', Object.assign({}, P, { postId })); } catch { /* egal */ } };

  const left = h('div', { class: 'ncleft' });
  const prevBox = h('div', { class: 'blprev' });
  // 3D-Ansicht (drehbar): erst beim ersten Öffnen angelegt, beim Schließen des Fensters freigegeben
  const box3d = h('div', { class: 'bl3d' }), view3d = h('div', { class: 'bl3dview', title: tr('Ziehen = drehen · Rad = zoomen · mittlere Taste oder Umschalt + ziehen = verschieben · Doppelklick = ganz zeigen') });
  const legend3d = h('div', { class: 'bllegend' });
  box3d.append(view3d, legend3d, h('div', { class: 'bl3dhint' }, 'Ziehen = drehen · Rad = zoomen · mittlere Taste oder Umschalt + ziehen = verschieben · Doppelklick = ganz zeigen'));
  let v3 = null;
  const show3d = () => { if (view !== '3d' || !res || res.error) return; if (!v3) v3 = new Blank3D(view3d); v3.set(res, P, tool()); legend3d.innerHTML = legendHtml(res, P); };
  const code = h('textarea', { class: 'code blcode', readonly: true, spellcheck: 'false' });
  const info = h('div', { class: 'blinfo' });
  const segBtn = (label, v) => h('button', { class: view === v ? 'on' : '', onclick: () => { view = v; showRight(); } }, label);
  const segV = h('div', { class: 'seg' });
  const right = h('div', { class: 'ncright' }, h('div', { class: 'blbar' }, segV), prevBox, box3d, code, info);
  const showRight = () => {
    segV.innerHTML = ''; segV.append(segBtn('Vorschau', 'preview'), segBtn('3D-Ansicht', '3d'), segBtn('G-Code', 'code'));
    prevBox.hidden = view !== 'preview'; box3d.hidden = view !== '3d'; code.hidden = view !== 'code';
    show3d();
  };

  // Erklärungen fürs Hilfefenster, wo beim Feld keine eigene steht
  const BTIP = {
    stockW: 'Größe des Rohmaterials in X-Richtung (links–rechts).', stockL: 'Größe des Rohmaterials in Y-Richtung (vorne–hinten).',
    cutAxis: 'Richtung der Schnittlinie von oben gesehen: senkrecht trennt links von rechts, waagerecht vorne von hinten.',
    keep: 'Für welches Stück das Maß genau stimmen soll. Der Fräser fährt dann auf der anderen Seite der Linie – das andere Stück wird um die Schnittbreite kürzer.',
    width: 'Größe der Form in X-Richtung (links–rechts).', length: 'Größe der Form in Y-Richtung (vorne–hinten).', diameter: 'Durchmesser der runden Form.',
    rpm: 'Wie schnell sich der Fräser dreht (Umdrehungen pro Minute).', feed: 'Wie schnell der Fräser beim Fräsen seitwärts fährt.',
    plunge: 'Wie schnell der Fräser senkrecht nach unten fährt (nur außerhalb des Materials).', rampFeed: 'Wie schnell der Fräser schräg ins Material fährt.',
    coolant: 'Kühlen und Späne wegblasen. Carvera Air: Druckluft (M7).', tabCount: 'So viele Haltestege werden gleichmäßig verteilt.', tabWidth: 'Länge eines Haltestegs entlang des Schnitts.',
    polySides: 'Anzahl der Ecken des regelmäßigen Vielecks. Eine Seite liegt vorne (parallel zur X-Achse).',
    polyMeasure: 'Welches Maß du eingibst. Schlüsselweite: Abstand zweier gegenüberliegender Seiten (wie bei einer Sechskantmutter). Eckmaß: über zwei gegenüberliegende Ecken. Bei 3 und 5 Ecken: Kreis innen (Inkreis) bzw. Kreis durch die Ecken (Umkreis).',
    polySize: 'Größe des Vielecks im gewählten Maß.', polyRot: 'Vieleck um die Mitte drehen (gegen den Uhrzeigersinn). 0° = eine Seite liegt vorne.',
    zOrigin: 'Wo Z0 liegt: an der Oberseite des Rohmaterials (üblich, Fräser antasten auf dem Material) oder an der Unterseite (z. B. Tisch oder Opferplatte).',
    matT: 'Dicke des Rohmaterials. Nötig, wenn Z0 an der Unterseite liegt.',
  };
  const num = (label, key, unit, step = 0.5, min = 0, tip = '') => fieldRow(label, numInput(P[key], (v) => { P[key] = v; update(); }, step, min), unit, tip || BTIP[key]);
  const sel = (label, key, options, tip = '', rerender = true) => {
    const s = h('select', {}, ...options.map(([v, t]) => h('option', { value: v }, t)));
    s.value = P[key]; s.onchange = () => { P[key] = s.value; if (rerender) render(); else update(); };
    const row = fieldRow(label, s, '', tip || BTIP[key]);
    // lange Einträge: Auswahl über die volle Breite (nichts abgeschnitten)
    if (options.some(([, t]) => String(t).length > 16)) row.classList.add('wide', 'widesel');
    return row;
  };
  const chk = (label, key, tip = '') => { const c = h('input', { type: 'checkbox' }); c.checked = !!P[key]; c.onchange = () => { P[key] = c.checked; render(); }; return fieldRow(label, c, '', tip); };
  const step = (n, text) => h('div', { class: 'ncstep' }, h('span', { class: 'ncn' }, n), text);

  function render() {
    left.innerHTML = '';
    const cut = P.shape === 'cut';
    const outside = P.mode !== 'pocket' && !cut;
    // 1. Form
    left.append(step('1', cut ? 'Rohmaterial und Schnitt' : 'Form'));
    const shapeSeg = h('div', { class: 'seg blshape' },
      h('button', { class: P.shape === 'rect' ? 'on' : '', onclick: () => { P.shape = 'rect'; render(); } }, '▭ Rechteck'),
      h('button', { class: P.shape === 'poly' ? 'on' : '', onclick: () => { P.shape = 'poly'; render(); } }, '⬡ Vieleck'),
      h('button', { class: P.shape === 'circle' ? 'on' : '', onclick: () => { P.shape = 'circle'; render(); } }, '◯ Zylinder'),
      h('button', { class: cut ? 'on' : '', onclick: () => { P.shape = 'cut'; render(); } }, '✂ Abschneiden'));
    const g1 = h('div', { class: 'grp' }, shapeSeg);
    if (cut) {
      const ax = P.cutAxis === 'y';
      g1.append(num('Breite (X)', 'stockW', 'mm', 1, 0.1), num('Länge (Y)', 'stockL', 'mm', 1, 0.1),
        num('Dicke', 'stockT', 'mm', 0.5, 0.1, 'Materialdicke. Gefräst wird bis ganz durch (plus Durchstich).'),
        sel('Schnittlinie', 'cutAxis', [['x', '│ senkrecht (quer zu X)'], ['y', '─ waagerecht (quer zu Y)']]),
        num(ax ? 'Abstand von vorne' : 'Abstand von links', 'cutPos', 'mm', 1, 0.1, 'Lage der Schnittkante, gemessen von der Rohmaterialkante.'),
        sel('Maß genau für', 'keep', ax ? [['low', 'Stück vorne'], ['high', 'Stück hinten'], ['center', 'Fräsermitte auf der Linie']] : [['low', 'Stück links'], ['high', 'Stück rechts'], ['center', 'Fräsermitte auf der Linie']],
          'Der Fräser läuft auf der anderen Seite der Linie – dieses Stück bekommt genau das Maß, der Schnitt geht vom anderen ab.', false),
        num('Durchstich', 'cutThrough', 'mm', 0.1, 0, 'So weit unter die Unterseite fräsen, damit sicher getrennt wird. Opferplatte unterlegen.'));
    } else g1.append(sel('Bearbeitung', 'mode', [['outside', 'Außen (Form bleibt)'], ['pocket', 'Tasche (ausräumen)']], 'Außen: Kontur um die Form (Rohling, Zapfen, Scheibe ausschneiden). Tasche: die Form wird vertieft.'));
    const cornerTip = 'Abgerundete Ecken der Form. 0 = scharfe Ecken (außen möglich; bei Taschen bleibt der Fräserradius – außer mit „Ecken freifräsen“).';
    if (cut) { /* oben */ } else if (P.shape === 'rect') g1.append(num('Breite (X)', 'width', 'mm', 1, 0.1), num('Länge (Y)', 'length', 'mm', 1, 0.1), num('Eckenradius', 'cornerR', 'mm', 0.5, 0, cornerTip));
    else if (P.shape === 'poly') {
      const n = Math.round(+P.polySides), even = n % 2 === 0;
      g1.append(sel('Ecken', 'polySides', [3, 5, 6, 8].map(k => [String(k), `${k} – ${tr(polyName(k))}`])),
        sel('Maß über', 'polyMeasure', even ? [['flats', 'Schlüsselweite (über die Flächen)'], ['corners', 'Eckmaß (über die Ecken)'], ['side', 'Seitenlänge']] : [['flats', 'Inkreis-Ø (Kreis innen)'], ['corners', 'Umkreis-Ø (durch die Ecken)'], ['side', 'Seitenlänge']]),
        num('Maß', 'polySize', 'mm', 1, 0.1), num('Drehung', 'polyRot', '°', 15, -360), num('Eckenradius', 'cornerR', 'mm', 0.5, 0, cornerTip));
      const A = polyApothem(P), k = Math.PI / n;
      g1.append(h('div', { class: 'tsub blvc' }, `${tr(even ? 'Schlüsselweite' : 'Inkreis-Ø')} ${fmt(2 * A, 2)} · ${tr(even ? 'Eckmaß' : 'Umkreis-Ø')} ${fmt(2 * A / Math.cos(k), 2)} · ${tr('Seite')} ${fmt(2 * A * Math.tan(k), 2)} mm`));
    }
    else g1.append(num('Durchmesser', 'diameter', 'mm', 1, 0.1));
    if (!cut) g1.append(num('Frästiefe', 'depth', 'mm', 0.5, 0.01, 'Ab Oberseite des Rohmaterials. Zum Ausschneiden etwas tiefer als die Materialdicke (z. B. +0,3 mm).'));
    // Nullpunkt: Punkt an der Form (bzw. am Rohmaterial beim Abschneiden), Z oben/unten, Abstand von der Kante
    const oKey = cut ? 'cutOrigin' : 'origin', lab = offsetLabels(P[oKey], P.zOrigin);
    g1.append(h('div', { class: 'gsub' }, cut ? 'Nullpunkt am Rohmaterial' : 'Nullpunkt an der Form'),
      fieldRow('Nullpunkt X/Y', h('div', { class: 'ogwrap' }, originGrid(P[oKey], (a) => { P[oKey] = a; render(); }), h('span', { class: 'ogname' }, tr(ANCHOR_NAMES[P[oKey]]))), '', GRID_TIP),
      sel('Nullpunkt Z', 'zOrigin', [['top', 'Oberseite Rohmaterial'], ['bottom', 'Unterseite Rohmaterial']]),
      !cut && P.zOrigin === 'bottom' ? num('Materialdicke', 'matT', 'mm', 0.5, 0.1) : '',
      num(lab.x, 'offX', 'mm', 0.5, -10000, OFFSET_TIP), num(lab.y, 'offY', 'mm', 0.5, -10000, OFFSET_TIP), num(lab.z, 'offZ', 'mm', 0.5, -10000, OFFSET_TIP));
    left.append(g1);
    // 2. Fräser und Schnittwerte
    left.append(step('2', 'Fräser und Schnittwerte'));
    const ts = h('select', {}, ...mills().map(t => h('option', { value: t.id }, `T${t.number}  ${tr(t.name)}`)));
    ts.value = P.toolId;
    ts.onchange = () => { P.toolId = ts.value; Object.assign(P, slotCutting(tool(), P.material)); render(); };
    const ms = h('select', { style: 'flex:1;min-width:0' }, ...Object.entries(MATERIALS).map(([k, v]) => h('option', { value: k }, v.name)));
    ms.value = P.material;
    ms.onchange = () => { P.material = ms.value; Object.assign(P, slotCutting(tool(), P.material)); render(); toast('Schnittwerte für den Werkstoff gesetzt.', 'ok'); };
    const t = tool();
    const vc = Math.round(Math.PI * t.diameter * P.rpm / 1000);
    left.append(h('div', { class: 'grp' }, fieldRow('Fräser', ts, '', 'Mit diesem Fräser wird gefräst (aus deiner Fräser-Bibliothek).'), fieldRow('Werkstoff', ms, '', 'Ändern setzt Drehzahl, Vorschub und Zustellung neu (Startwerte für Nut/Kontur).'),
      num('Drehzahl', 'rpm', 'U/min', 100, 0), h('div', { class: 'tsub blvc' }, `Vc ${vc} m/min · ${TOOL_TYPES[t.type]?.name || ''} Ø${fmt(t.diameter, 3)}, Schneide ${fmt(t.fluteLength)} mm`),
      num('Vorschub', 'feed', 'mm/min', 10, 1), num('Eintauchvorschub', 'plunge', 'mm/min', 10, 1), cut ? '' : num('Rampenvorschub', 'rampFeed', 'mm/min', 10, 1),
      num('Zustelltiefe', 'stepdown', 'mm', 0.1, 0.05, 'Tiefe je Ebene. Beim Konturfräsen ist der Fräser auf voller Breite im Eingriff – lieber flach zustellen.'),
      num('Seitliche Zustellung', 'stepoverPct', '% Ø', 5, 5, 'Abstand der Bahnen beim Räumen (Tasche, Freiräumen, Planen) in Prozent vom Fräser-Ø. Bei Taschen mit spitzen Ecken wird er so weit begrenzt, dass in den Ecken nichts stehen bleibt.')));
    if (cut) {   // 3. Optionen beim Abschneiden
      left.append(step('3', 'Optionen'));
      const g = h('div', { class: 'grp' }, num('Schnittbreite', 'kerf', 'mm', 0.5, 0, 'Breite der Nut. 0 = Fräser-Ø. Breiter (z. B. 1,5 × Ø) gibt bei dicken Platten Platz für die Späne; dann mehrere Bahnen nebeneinander.'),
        num('Sicherheitshöhe', 'safeZ', 'mm', 1, 1, 'Höhe über Z0 für Eilgänge am Anfang und Ende.'),
        sel('Kühlung', 'coolant', [['off', 'Aus'], ['air', 'Druckluft (M7)'], ['mist', 'Nebel (M7)'], ['flood', 'Flüssig (M8)']], '', false),
        chk('Haltestege', 'tabs', 'Kleine Brücken über den Schnitt, damit das abgeschnittene Stück nicht wegfliegt. Danach von Hand durchtrennen.'));
      if (P.tabs) g.append(num('Anzahl Stege', 'tabCount', '', 1, 1), num('Stegbreite', 'tabWidth', 'mm', 0.5, 0.5), num('Steghöhe', 'tabHeight', 'mm', 0.1, 0.1, 'Höhe der Stege über der Frästiefe.'));
      left.append(g);
    } else {
    // 3. Optionen
    left.append(step('3', 'Optionen'));
    const g3 = h('div', { class: 'grp' });
    if (outside) g3.append(num('Rundherum freiräumen', 'clearWidth', 'mm', 1, 0, 'Breite um die Form, die bis zur Frästiefe frei wird (z. B. für einen Zapfen). 0 = nur Kontur (eine Nut in Fräserbreite).'),
      num('Oberseite vorher planen', 'faceDepth', 'mm', 0.1, 0, 'Oberseite über der Form (und dem Freiraum) zuerst plan fräsen. 0 = nicht planen. Die Frästiefe zählt weiter ab der ursprünglichen Oberseite.'));
    if (!outside && P.shape !== 'circle') g3.append(chk('Ecken freifräsen', 'cornerRelief', 'Der Fräser fährt in jede Ecke ein Stück weiter hinein (Hundeknochen). So steht seine Rundung nicht im Weg und ein Teil mit scharfen Ecken (z. B. ein Vierkant) passt ganz in die Tasche. Die Ecken bekommen dafür kleine runde Ausbuchtungen.'));
    g3.append(num('Schlichtzugabe', 'allowance', 'mm', 0.05, 0, 'Seitliches Aufmaß beim Schruppen; am Ende ein Schlichtumlauf auf ganzer Tiefe für saubere, maßhaltige Wände. 0 = kein Schlichtumlauf.'),
      chk('Gleichlauf', 'climb', 'Empfohlen. Aus = Gegenlauf.'),
      num('Rampenwinkel', 'rampAngle', '°', 0.5, 0.5, 'Eintauchen schräg entlang der Bahn statt senkrecht.'),
      num('Sicherheitshöhe', 'safeZ', 'mm', 1, 1, 'Höhe über Z0 für Eilgänge am Anfang und Ende.'),
      sel('Kühlung', 'coolant', [['off', 'Aus'], ['air', 'Druckluft (M7)'], ['mist', 'Nebel (M7)'], ['flood', 'Flüssig (M8)']], '', false));
    if (outside && !(P.clearWidth > 0)) {
      g3.append(chk('Haltestege', 'tabs', 'Beim Ausschneiden bleiben kleine Stege stehen, damit sich das Teil nicht losreißt.'));
      if (P.tabs) g3.append(num('Anzahl Stege', 'tabCount', '', 1, 1), num('Stegbreite', 'tabWidth', 'mm', 0.5, 0.5), num('Steghöhe', 'tabHeight', 'mm', 0.1, 0.1, 'Höhe der Stege über der Frästiefe.'));
    }
    left.append(g3);
    }
    // 4. Maschine
    left.append(step('4', 'Maschine'));
    const ps = h('select', {}, ...S.posts.map(x => h('option', { value: x.id }, x.name)));
    ps.value = postId; ps.onchange = () => { postId = ps.value; update(); };
    left.append(h('div', { class: 'grp' }, fieldRow('Maschine', ps, '', 'Für welche Maschine (Steuerung) der G-Code geschrieben wird. Carvera Air: „Makera Carvera Air“.')));
    update();
  }

  function update() {
    store();
    const t = tool();
    res = generateBlank(P, t);
    info.innerHTML = ''; prevBox.innerHTML = ''; last = null;
    if (res.error) { code.value = ''; info.append(h('div', { class: 'note err' }, res.error)); return; }
    const post = S.posts.find(x => x.id === postId) || S.posts[0];
    const T = Object.assign({}, t, { name: tr(t.name), typeName: tr(TOOL_TYPES[t.type]?.name || t.type) });
    let zmin = Infinity, zmax = -Infinity;
    for (let o = 3; o < res.moves.length; o += STRIDE) { zmin = Math.min(zmin, res.moves[o]); zmax = Math.max(zmax, res.moves[o]); }
    const cut = P.shape === 'cut';
    const shape = cut ? `${P.cutAxis === 'y' ? 'Y' : 'X'} ${fmt(P.cutPos)}` : P.shape === 'circle' ? `Zylinder Ø${fmt(P.diameter)}` : P.shape === 'poly' ? `${tr(polyName(Math.round(+P.polySides)))} ${fmt(+P.polySize)}` : `Rechteck ${fmt(P.width)} × ${fmt(P.length)}`;
    const job = { name: tr(cut ? 'Abschneiden' : 'Rohling') + ' ' + tr(shape), origin: [0, 0, 0], zRef: P.zOrigin === 'bottom' ? 'Stock Bottom' : 'Stock Top', zRange: [zmin, zmax], toolZmin: { [t.id]: zmin },
      ops: res.ops.map(o => ({ name: tr(o.name), tool: T, moves: o.moves, rpm: P.rpm, coolant: P.coolant || 'off' })) };
    try { last = runPost(post, job, S.project.post?.props?.[post.id] || {}); last.post = post; last.name = job.name; }
    catch (err) { info.append(h('div', { class: 'note err' }, tr('Fehler im Postprozessor: {0}').replace('{0}', err.message))); return; }
    code.value = last.text;
    const levels = new Set(); for (let o = 0; o < res.moves.length; o += STRIDE) if (res.moves[o] === MOVE.CUT) levels.add(res.moves[o + 3].toFixed(3));
    info.append(h('div', { class: 'kv' },
      h('span', {}, 'Laufzeit (geschätzt)'), h('span', {}, fmtTime(res.stats.timeMin)),
      h('span', {}, 'Schnittweg'), h('span', {}, fmt(res.stats.length.cut / 1000, 2) + ' m'),
      h('span', {}, 'Z-Bereich ab Nullpunkt'), h('span', {}, `${fmt(zmin)} … ${fmt(zmax)} mm`),
      h('span', {}, 'Zeilen'), h('span', {}, last.text.split('\n').length.toLocaleString(locale()))));
    if (cut) {
      const [a, b] = res.pieces.map(v => fmt(v, 2));
      info.firstChild.prepend(h('span', {}, 'Stücke nach dem Schnitt'), h('span', {}, P.cutAxis === 'y' ? `vorne ${a} mm · hinten ${b} mm` : `links ${a} mm · rechts ${b} mm`),
        h('span', {}, 'Schnittbreite'), h('span', {}, `${fmt(res.kerf, 2)} mm, Tiefe ${fmt(res.depth, 2)} mm`));
    }
    const warns = [...res.warnings, ...last.warnings];
    if (warns.length) info.append(h('div', { class: 'note warn' }, warns.join(' ')));
    const oa = cut ? P.cutOrigin : P.origin, off = [+P.offX || 0, +P.offY || 0, +P.offZ || 0];
    const offTxt = off.some(v => v) ? ` (${tr('Abstand')} X ${fmt(off[0])} · Y ${fmt(off[1])} · Z ${fmt(off[2])} mm)` : '';
    info.append(h('div', { class: 'note' }, `${tr('Nullpunkt')}: ${tr(cut ? 'Rohmaterial' : 'Form')} ${tr(ANCHOR_NAMES[oa])}, Z0 = ${tr(P.zOrigin === 'bottom' ? 'Unterseite Rohmaterial' : 'Oberseite Rohmaterial')}${offTxt}.`));
    prevBox.innerHTML = previewSvg(res, P, t);
    show3d();
  }

  const save = async () => {
    if (!last) { toast('Nichts auszugeben.', 'warn'); return; }
    const name = last.name.replace(/[\\/:*?"<>|×Ø]/g, '_').replace(/\s+/g, '_');
    const path = await window.fw.save({ kind: 'nc', title: 'NC-Datei speichern', defaultPath: `${name}.${last.ext}`, filters: [{ name: last.post.name, extensions: [last.ext] }, { name: 'Alle Dateien', extensions: ['*'] }], data: last.text });
    if (path) savedToast(path);
  };
  showRight();
  render();
  modal('Rohling fräsen', h('div', { class: 'mb' }, left, right), h('div', { class: 'mf' },
    h('span', { class: 'mfnote' }, 'Rechteck, Vieleck, Zylinder oder Abschneiden ohne 3D-Modell – direkt als G-Code.'), h('span', { style: 'flex:1' }),
    h('button', { class: 'btn', onclick: () => { navigator.clipboard.writeText(last?.text || ''); toast('In die Zwischenablage kopiert.', 'ok'); } }, 'Kopieren'),
    h('button', { class: 'btn primary big', id: 'bl-save', onclick: save }, 'NC-Datei speichern …')), { width: 1180, onClose: () => { v3?.dispose(); v3 = null; } });
}

// Legende der 3D-Ansicht (Bahnarten, die vorkommen; Haltestege, Schnittkante, Nullpunkt)
function legendHtml(res, P) {
  const m = res.moves, has = new Set(); for (let o = STRIDE; o < m.length; o += STRIDE) has.add(m[o]);
  const order = [MOVE.RAPID, MOVE.LINK, MOVE.RAMP, MOVE.PLUNGE, MOVE.CUT];
  return order.filter(k => has.has(k)).map(k => `<span><i style="background:${COL[k]}"></i>${tr(['Eilgang', 'Schnitt', 'Eintauchen', 'Rampe/Helix', 'Verbindung'][k])}</span>`).join('')
    + (res.tabPts?.length ? `<span><i style="background:#ffa040;height:8px;width:8px;border-radius:50%"></i>${tr('Haltestege')}</span>` : '')
    + (res.cutLine ? `<span><i style="background:#ffa040;height:2px"></i>${tr('Schnittkante')}</span>` : '')
    + `<span class="blnull">● ${tr('Nullpunkt')}</span><span><i style="background:#ff5050"></i>X</span><span><i style="background:#50e070"></i>Y</span><span><i style="background:#5090ff"></i>Z</span>`;
}

// Draufsicht: Form (gestrichelt), Werkzeugwege farbig wie im 3D-Fenster, Nullpunkt
function previewSvg(res, P, t) {
  const m = res.moves, R = t.diameter / 2;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let o = 0; o < m.length; o += STRIDE) { x0 = Math.min(x0, m[o + 1] - R); x1 = Math.max(x1, m[o + 1] + R); y0 = Math.min(y0, m[o + 2] - R); y1 = Math.max(y1, m[o + 2] + R); }
  // Form bzw. Rohmaterial ganz zeigen
  const bx = res.box || [-res.dims[0] / 2, -res.dims[1] / 2, res.dims[0] / 2, res.dims[1] / 2];
  x0 = Math.min(x0, res.shift[0] + bx[0]); x1 = Math.max(x1, res.shift[0] + bx[2]); y0 = Math.min(y0, res.shift[1] + bx[1]); y1 = Math.max(y1, res.shift[1] + bx[3]);
  x0 = Math.min(x0, -2); y0 = Math.min(y0, -2); x1 = Math.max(x1, 2); y1 = Math.max(y1, 2);
  const pad = Math.max(x1 - x0, y1 - y0) * 0.06, W = x1 - x0 + 2 * pad, H = y1 - y0 + 2 * pad;
  const sw = Math.max(W, H) / 500;
  const X = (x) => (x - x0 + pad).toFixed(3), Y = (y) => (y1 + pad - y).toFixed(3);
  // Bahnen: je Art eine Pfadliste (ohne Eilgänge über Sicherheitshöhe doppelt zu zeichnen)
  const paths = {};
  let px = m[1], py = m[2];
  for (let o = STRIDE; o < m.length; o += STRIDE) {
    const k = m[o], x = m[o + 1], y = m[o + 2];
    if (Math.hypot(x - px, y - py) > 1e-6) (paths[k] ||= []).push(`M${X(px)} ${Y(py)}L${X(x)} ${Y(y)}`);
    px = x; py = y;
  }
  const [sx, sy] = res.shift;
  const shape = P.shape === 'cut'
    ? `<rect x="${X(sx - P.stockW / 2)}" y="${Y(sy + P.stockL / 2)}" width="${P.stockW}" height="${P.stockL}"/>`
    : P.shape === 'circle'
    ? `<circle cx="${X(sx)}" cy="${Y(sy)}" r="${(P.diameter / 2).toFixed(3)}"/>`
    : P.shape === 'poly'
    ? `<path d="${res.outline.map((q, i) => (i ? 'L' : 'M') + X(q[0] + sx) + ' ' + Y(q[1] + sy)).join('')}Z"/>`
    : `<rect x="${X(sx - P.width / 2)}" y="${Y(sy + P.length / 2)}" width="${P.width}" height="${P.length}" rx="${Math.min(+P.cornerR || 0, P.width / 2, P.length / 2)}"/>`;
  const order = [MOVE.RAPID, MOVE.LINK, MOVE.RAMP, MOVE.PLUNGE, MOVE.CUT];
  // überstrichene Fläche (Fräserbreite) halbtransparent unter den Bahnen
  const swept = `<path d="${[...(paths[MOVE.CUT] || []), ...(paths[MOVE.RAMP] || [])].join('')}" stroke="#3d9df3" stroke-opacity=".16" stroke-width="${t.diameter}" stroke-linecap="round" fill="none"/>`;
  const cutLine = res.cutLine ? `<path d="M${X(res.cutLine[0][0])} ${Y(res.cutLine[0][1])}L${X(res.cutLine[1][0])} ${Y(res.cutLine[1][1])}" stroke="#ffa040" stroke-width="${sw * 1.6}" stroke-dasharray="${sw * 8} ${sw * 4}"/>` : '';
  const tabs = (res.tabPts || []).map(([x, y]) => `<circle cx="${X(x)}" cy="${Y(y)}" r="${Math.max(sw * 5, (+P.tabWidth || 1) / 2)}" fill="#ffa040" fill-opacity=".85"/>`).join('');
  const lines = swept + order.filter(k => paths[k]).map(k => `<path d="${paths[k].join('')}" stroke="${COL[k]}" stroke-width="${(sw * (k === MOVE.RAPID ? 1 : 1.4)).toFixed(3)}" ${k === MOVE.RAPID ? `stroke-dasharray="${sw * 4} ${sw * 3}" opacity=".7"` : ''} fill="none"/>`).join('');
  const ax = Math.max(W, H) * 0.08;
  const axes = `<g stroke-width="${sw * 1.6}"><path d="M${X(0)} ${Y(0)}h${ax}" stroke="#ff5050"/><path d="M${X(0)} ${Y(0)}v${-ax}" stroke="#50e070"/></g><circle cx="${X(0)}" cy="${Y(0)}" r="${sw * 3}" fill="var(--text)"/>`;
  const legend = order.filter(k => paths[k]).map(k => `<span><i style="background:${COL[k]}"></i>${tr(['Eilgang', 'Schnitt', 'Eintauchen', 'Rampe/Helix', 'Verbindung'][k])}</span>`).join('');
  return `<svg viewBox="0 0 ${W.toFixed(3)} ${H.toFixed(3)}" preserveAspectRatio="xMidYMid meet"><g class="blshape" fill="var(--accent)" fill-opacity=".12" stroke="var(--accent)" stroke-width="${sw * 1.5}" stroke-dasharray="${sw * 6} ${sw * 4}">${shape}</g>${lines}${cutLine}${tabs}${axes}</svg><div class="bllegend">${legend}${tabs ? `<span><i style="background:#ffa040;height:8px;width:8px;border-radius:50%"></i>${tr('Haltestege')}</span>` : ''}${cutLine ? `<span><i style="background:#ffa040;height:2px"></i>${tr('Schnittkante')}</span>` : ''}<span class="blnull">● ${tr('Nullpunkt')}</span></div>`;
}
