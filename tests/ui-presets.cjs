// Schnittwert-Presets (z. B. 1 = Holz, 2 = Aluminium, 3 = Stahl): jeder Fräser hat je Preset eigene Werte.
// Übernahme alter Bibliotheken, neue Operation, Preset-Wechsel, Werte in der Bibliothek ändern, eigene Werte in der
// Operation bleiben, Preset anlegen/löschen, Speichern/Laden, altes Projekt ohne Preset.
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const idle = async (max = 600000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob && !!__fw.S.gridInfo')) return; await wait(300); } throw new Error('Zeitüberschreitung'); };
  const shot = async (name) => { await wait(400); fs.writeFileSync(path.join(OUT, name + '.png'), (await wc.capturePage()).toPNG()); console.log('Bild', name); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; };
  const op0 = '__fw.S.project.ops[0]';
  const setCut = (k, v) => js(`(() => { const i = document.querySelector('[data-cut="${k}"] input'); i.value = '${v}'; i.dispatchEvent(new Event('change')); })()`);
  try {
    win.setContentSize(1440, 900); await wait(1500);
    // Ausgangslage wie ein älteres Programm: Bibliothek ohne Presets, T1 mit eigenem Vorschub 777, zuletzt Aluminium
    const UD = process.env.FW_TEST_USERDATA;
    const { defaultLibrary } = await import(require('node:url').pathToFileURL(path.join(__dirname, '..', 'src/core/tools.js')).href);
    const L0 = defaultLibrary(); L0[0].feed = 777;
    fs.writeFileSync(path.join(UD, 'werkzeuge.json'), JSON.stringify(L0));
    fs.writeFileSync(path.join(UD, 'gemerkt.json'), JSON.stringify({ last: {}, byTool: {}, project: { material: 'alu', origin: 'top-fl' } }));
    try { fs.unlinkSync(path.join(UD, 'schnittwerte.json')); } catch { /* noch nicht da */ }
    await wc.reload(); await wait(3000);
    // Übernahme: T1 hatte eigene Werte (Vorschub 777), zuletzt Aluminium → Preset „Aluminium“; T2 unverändert → Vorschlag
    await check("__fw.api.CUTS.sets.map(s => s.name + '/' + s.material).join(',') === 'Holz/hartholz,Aluminium/alu,Stahl/stahl'", 'drei Presets: 1 Holz, 2 Aluminium, 3 Stahl');
    await check("__fw.S.project.cutSet === 's2' && __fw.S.project.material === 'alu'", 'Projekt: Preset 2 (Aluminium, zuletzt benutzter Werkstoff)');
    await check("(() => { const L = __fw.S.library, t1 = L.find(t => t.number === 1), t2 = L.find(t => t.number === 2); return t1.cuts?.s2?.feed === 777 && !t1.cuts.s1 && !t2.cuts; })()", 'alte Bibliothek: eigene Werte von T1 ins Preset Aluminium, unveränderte Fräser ohne Eintrag');
    await js('__fw.api.loadHolePlate()'); await wait(1500); await idle();
    await js("__fw.api.addOp('adaptive', { tool: __fw.S.library.find(t => t.number === 1) })"); await wait(300);
    await check(`${op0}.feed === 777 && ${op0}.rpm === __fw.S.library.find(t => t.number === 1).cuts.s2.rpm`, 'neue Operation mit T1: Vorschub 777 aus dem Preset');
    await js('__fw.api.computeAll()'); await idle();
    // Einrichtung: Auswahl „Schnittwerte“, Wechsel auf Holz
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(400);
    const selCS = "[...document.querySelectorAll('.fld')].find(x => x.querySelector('label')?.textContent === 'Schnittwerte')";
    await check(`!!${selCS} && ${selCS}.querySelector('select').options.length === 3 && /1: Holz \\(Hartholz\\)/.test(${selCS}.textContent) && /2: Aluminium</.test(${selCS}.innerHTML) && !!document.getElementById('cutset-edit')`, 'Einrichtung: „Schnittwerte“ mit Preset 1–3 und Knopf „Presets bearbeiten …“');
    await check("![...document.querySelectorAll('.fld label')].some(l => l.textContent === 'Werkstoff')", 'mit Preset: kein zweites Feld „Werkstoff“');
    await js(`(() => { const s = ${selCS}.querySelector('select'); s.value = 's1'; s.dispatchEvent(new Event('change')); })()`); await wait(600);
    const holz = await js("JSON.stringify(__fw.api.toolCut(__fw.S.library.find(t => t.number === 1), 's1'))");
    console.log('  T1 in Holz (Vorschlag):', holz);
    await check(`__fw.S.project.cutSet === 's1' && __fw.S.project.material === 'hartholz' && ${op0}.feed === ${JSON.parse(holz).feed} && ${op0}.rpm === ${JSON.parse(holz).rpm}`, 'Preset 1 (Holz): Operation bekommt die Holz-Werte von T1');
    await check(`__fw.api.opStatus(${op0}) !== 'fertig'`, 'nach dem Wechsel: Bahn muss neu berechnet werden');
    await check("[...document.querySelectorAll('#tree .tnode')].some(n => /Werkzeuge/.test(n.textContent) && /Holz/.test(n.textContent))", 'Baum: „Werkzeuge … Holz“');
    // Bibliothek: Holz-Werte für T1 einstellen → Operation (noch mit altem Wert) zieht mit
    await js("document.getElementById('cutset-edit').click()"); await wait(700);
    await js("[...document.querySelectorAll('.trow')].find(r => r.querySelector('.tnr').textContent === 'T1').click()"); await wait(400);
    await check("document.getElementById('cut-set').value === 's1' && !!document.getElementById('cut-auto')", 'Bibliothek: Preset Holz gewählt, Hinweis „noch keine eigenen Werte“');
    await setCut('feed', 1500); await wait(300);
    await check(`__fw.S.library.find(t => t.number === 1).cuts.s1.feed === 1500 && ${op0}.feed === 1500 && !document.getElementById('cut-auto')`, 'Vorschub 1500 für Holz gespeichert, Operation zieht mit');
    await shot('pr1_bibliothek_holz');
    // eigener Wert in der Operation bleibt
    await js(`(() => { ${op0}.feed = 1234; })()`);
    await setCut('feed', 1600); await wait(300);
    await check(`__fw.S.library.find(t => t.number === 1).cuts.s1.feed === 1600 && ${op0}.feed === 1234`, 'Operation mit eigenem Vorschub (1234) bleibt unverändert');
    // anderes Preset in der Bibliothek bearbeiten: Projekt unberührt
    await js("(() => { const s = document.getElementById('cut-set'); s.value = 's3'; s.dispatchEvent(new Event('change')); })()"); await wait(300);
    await setCut('rpm', 6000); await wait(300);
    await check(`__fw.S.library.find(t => t.number === 1).cuts.s3.rpm === 6000 && ${op0}.rpm !== 6000`, 'Stahl-Werte geändert: Projekt (Holz) unberührt');
    // Vorschlagen: alle vier Werte aus dem Werkstoff
    await js("document.getElementById('cut-suggest').click()"); await wait(300);
    await check("(() => { const t = __fw.S.library.find(t => t.number === 1); return t.cuts.s3.rpm !== 6000 && t.cuts.s3.feed > 0; })()", '„Vorschlagen“: Stahl-Werte aus dem Werkstoff');
    // Preset anlegen und löschen
    await js("document.getElementById('cut-manage').open = true; document.getElementById('cut-add').click()"); await wait(300);
    await check("__fw.api.CUTS.sets.length === 4 && document.getElementById('cut-set').value === __fw.api.CUTS.sets[3].id", '„+ Neues Preset“: Preset 4 angelegt und gewählt');
    await js("window.confirm = () => true; [...document.querySelectorAll('#cut-manage button')].find(b => b.textContent === 'Preset löschen').click()"); await wait(300);
    await check("__fw.api.CUTS.sets.length === 3", 'Preset 4 gelöscht');
    await js("document.querySelector('#modal .mf .btn.primary').click()"); await wait(400);
    // zurück auf Aluminium: Werte von T1 dort (777)
    await js("__fw.api.setCutSet('s2')"); await wait(300);
    await check(`${op0}.feed === 777 && __fw.S.project.material === 'alu'`, 'zurück auf Preset 2: Vorschub wieder 777');
    // Nutzerwunsch 06.12.2026: Preset direkt in der Operation (Reiter „Werkzeug“, Schnittwerte) wählen und eigene Werte
    // dort ins Preset speichern
    await js(`__fw.S.tab = 'tool'; __fw.api.selectNode({ kind: 'op', id: ${op0}.id })`); await wait(500);
    const opFld = (l) => `[...document.querySelectorAll('.grp[data-grp="Schnittwerte"] .fld')].find(x => x.querySelector('label')?.textContent === '${l}')`;
    await check(`!!${opFld('Preset')} && ${opFld('Preset')}.querySelector('select').value === 's2' && ${opFld('Preset')}.querySelector('select').options.length === 3 && !!document.getElementById('cut-same') && !document.getElementById('cut-save')`, 'Operation: Feld „Preset“ (Aluminium), Werte wie im Preset');
    await js(`(() => { const i = ${opFld('Vorschub')}.querySelector('input'); i.value = '888'; i.dispatchEvent(new Event('change')); })()`); await wait(400);
    await check(`${op0}.feed === 888 && /Aluminium/.test(document.getElementById('cut-save')?.textContent || '')`, 'Vorschub 888 eingetragen: Knopf „Im Preset „Aluminium“ speichern“');
    await js("__fw.api.addOp('adaptive', { tool: __fw.S.library.find(t => t.number === 1) })"); await wait(300);
    const op1 = '__fw.S.project.ops[1]';
    await check(`${op1}.feed === 777`, 'zweite Operation mit T1: noch Vorschub 777');
    await js(`__fw.S.tab = 'tool'; __fw.api.selectNode({ kind: 'op', id: ${op0}.id })`); await wait(500);
    await js("document.getElementById('cut-save').click()"); await wait(500);
    await check(`__fw.S.library.find(t => t.number === 1).cuts.s2.feed === 888 && ${op1}.feed === 888 && !!document.getElementById('cut-same')`, 'gespeichert: T1 im Preset Aluminium 888, zweite Operation zieht mit');
    const lib2 = () => JSON.parse(fs.readFileSync(path.join(process.env.FW_TEST_USERDATA, 'werkzeuge.json'), 'utf8'));
    await check(`${lib2().find(t => t.number === 1).cuts.s2.feed === 888}`, 'Bibliothek dauerhaft gespeichert (888)');
    // Preset in der Operation wechseln: gilt fürs Projekt, alle Operationen bekommen die Holz-Werte
    await js(`(() => { const s = ${opFld('Preset')}.querySelector('select'); s.value = 's1'; s.dispatchEvent(new Event('change')); })()`); await wait(500);
    await check(`__fw.S.project.cutSet === 's1' && __fw.S.project.material === 'hartholz' && ${op0}.feed === ${op1}.feed && ${op0}.feed !== 888`, 'Preset in der Operation auf Holz: Projekt und alle Operationen');
    await js("__fw.api.setCutSet('s2')"); await wait(300);
    await check(`${op0}.feed === 888 && ${op1}.feed === 888`, 'zurück auf Aluminium: 888 aus dem Preset');
    await js(`__fw.api.deleteOp(${op1})`); await wait(300);
    await js("(() => { const t = __fw.S.library.find(t => t.number === 1); t.cuts.s2.feed = 777; __fw.api.setCutSet('s2'); })()"); await wait(300);   // Ausgangslage für die folgenden Prüfungen
    // gespeichert dauerhaft (Programm-Ablage) und im Projekt
    const store = JSON.parse(fs.readFileSync(path.join(process.env.FW_TEST_USERDATA, 'schnittwerte.json'), 'utf8'));
    const lib = JSON.parse(fs.readFileSync(path.join(process.env.FW_TEST_USERDATA, 'werkzeuge.json'), 'utf8'));
    await check(`${store.sets.length === 3 && lib.find(t => t.number === 1).cuts.s1.feed === 1600}`, 'Presets und Werte je Fräser dauerhaft gespeichert');
    const file = path.join(OUT, 'preset-test.fwk');
    await js("__fw.api.setCutSet('s1')"); await wait(300);
    await js(`__fw.S.project.file = ${JSON.stringify(file)}; __fw.api.saveProject(false)`); await wait(1200);
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    await check(`${saved.cutSet === 's1'}`, 'Projekt speichert sein Preset');
    await js(`window.fw.openPath(${JSON.stringify(file)}).then(f => __fw.api.openFile(f))`); await wait(2500); await idle();
    await check("__fw.S.project.cutSet === 's1' && __fw.S.project.material === 'hartholz'", 'geladen: Preset Holz');
    // altes Projekt (ohne Preset), Werkstoff Stahl → Preset Stahl; Werkstoff ohne Preset → nur Werkstoff
    const old = Object.assign({}, saved, { material: 'stahl' }); delete old.cutSet;
    const f2 = path.join(OUT, 'preset-alt.fwk'); fs.writeFileSync(f2, JSON.stringify(old));
    await js(`window.fw.openPath(${JSON.stringify(f2)}).then(f => __fw.api.openFile(f))`); await wait(2500); await idle();
    await check("__fw.S.project.cutSet === 's3'", 'altes Projekt mit Stahl: Preset 3 (Stahl)');
    const f3 = path.join(OUT, 'preset-alt2.fwk'); fs.writeFileSync(f3, JSON.stringify(Object.assign({}, old, { material: 'pom' })));
    await js(`window.fw.openPath(${JSON.stringify(f3)}).then(f => __fw.api.openFile(f))`); await wait(2500); await idle();
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(400);
    await check(`!__fw.S.project.cutSet && __fw.S.project.material === 'pom' && ${selCS}.querySelector('select').value === '' && [...document.querySelectorAll('.fld label')].some(l => l.textContent === 'Werkstoff')`, 'altes Projekt mit POM (kein Preset): „nur Werkstoff“, Feld Werkstoff bleibt');
    console.log(fails ? `${fails} FEHLER` : 'Preset-Test bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
