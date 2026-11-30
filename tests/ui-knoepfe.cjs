// Oberfläche: jeder Knopf. Werkzeugleiste (Datei, Einrichten, alle Bearbeitungen, Prüfen, Ausgabe, Messen,
// Einstellungen, Hilfe), jede Operation mit allen Reitern (einfach/alle), Rechnen, Simulation, Prüfen, NC für jede
// Maschine, Einrichteblatt, Speichern/Öffnen, Rückgängig/Wiederholen, Ansichtsknöpfe, 4-Achs-Knöpfe.
// Jeder JavaScript-Fehler in der Oberfläche zählt als Fehler.
const fs = require('node:fs');
const path = require('node:path');
const { ipcMain } = require('electron');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const idle = async (max = 900000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob && !!__fw.S.gridInfo')) return; await wait(300); } throw new Error('Zeitüberschreitung'); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; return ok; };
  const consoleErr = [];
  wc.on('console-message', (e, level, msg) => { if (level >= 3) consoleErr.push(msg.slice(0, 300)); });
  // Fehler seit der letzten Abfrage
  const errs = async (label) => {
    const e = (await js('window.__errs.splice(0)')).concat(consoleErr.splice(0));
    console.log((e.length ? 'FEHLER ' : 'OK    ') + `${label}: keine Fehler in der Oberfläche${e.length ? ' – ' + e.slice(0, 3).join(' | ') : ''}`);
    if (e.length) fails++;
  };
  const click = (id) => js(`(() => { const b = document.getElementById(${JSON.stringify(id)}); if (!b) return false; b.click(); return true; })()`);
  const closeModal = () => js("(() => { const m = document.getElementById('modal'); if (!m.hidden) document.querySelector('#modalbox .mh button')?.click(); m.hidden = true; })()");
  // Dateidialoge abfangen: Speichern merkt sich den Inhalt, Öffnen liefert ihn zurück (oder Abbruch)
  let saved = null, openWith = null;
  ipcMain.removeHandler('fw:save'); ipcMain.handle('fw:save', async (e, o) => { saved = o; return path.join(OUT, o.defaultPath ? path.basename(o.defaultPath) : 'datei'); });
  ipcMain.removeHandler('fw:open'); ipcMain.handle('fw:open', async () => openWith);
  ipcMain.removeHandler('fw:savePath'); ipcMain.handle('fw:savePath', async () => null);
  for (const ch of ['fw:openPostsFolder', 'fw:openDataFolder']) { ipcMain.removeHandler(ch); ipcMain.handle(ch, async () => true); }
  try {
    win.setContentSize(1440, 900); await wait(1500);
    await js(`window.__errs = []; addEventListener('error', (e) => __errs.push(String(e.message))); addEventListener('unhandledrejection', (e) => __errs.push(String(e.reason && e.reason.stack || e.reason))); window.confirm = () => true; window.alert = () => {}; true`);
    await js('__fw.api.loadDemo()'); await wait(1500); await idle();

    // --- alle 3-Achs-Bearbeitungen: anlegen, jeden Reiter (einfach + alle) öffnen
    const ops3 = ['adaptiv', 'tasche', 'rest', 'planen', 'kontur', 'fase', 'parallel', 'wasserlinie', 'ecken', 'gravur', 'laser', 'bohren', 'helix', 'gewinde'];
    for (const b of ops3) {
      const n0 = await js('__fw.S.project.ops.length');
      await click('tb-' + b); await wait(250);
      const n1 = await js('__fw.S.project.ops.length');
      let tabs = 0;
      for (const adv of [false, true]) {
        await js(`[...document.querySelectorAll('#props .modebar .seg button')][${adv ? 1 : 0}]?.click()`); await wait(80);
        const nt = await js("document.querySelectorAll('#props .tabs .tab').length");
        for (let i = 0; i < nt; i++) { await js(`document.querySelectorAll('#props .tabs .tab')[${i}]?.click()`); await wait(60); tabs++; }
      }
      console.log((n1 === n0 + 1 ? 'OK    ' : 'FEHLER ') + `Knopf „${b}“: Operation angelegt, ${tabs} Reiter geöffnet`); if (n1 !== n0 + 1) fails++;
    }
    await js("[...document.querySelectorAll('#props .modebar .seg button')][0]?.click()");
    await errs('Bearbeitungen anlegen und Reiter');
    // --- 4-Achs-Knöpfe in der 3-Achs-Einrichtung: nur Hinweis, nichts angelegt
    { const n0 = await js('__fw.S.project.ops.length'); for (const b of ['rotadapt', 'rot3p1', 'umfang', 'flanken', 'abstechen']) { await click('tb-' + b); await wait(150); }
      await check(`__fw.S.project.ops.length === ${n0}`, '4-Achs-Knöpfe in der 3-Achs-Einrichtung: nur Hinweis'); }
    // --- alles rechnen
    await js('__fw.api.computeAll()'); await idle(); await wait(500);
    const st = await js("__fw.S.project.ops.map(o => o.type + ':' + __fw.api.opStatus(o) + ':' + (__fw.S.results.get(o.id)?.moves?.length / 5 | 0)).join(' ')");
    console.log('  ', st);
    await check("__fw.S.project.ops.every(o => __fw.api.opStatus(o) === 'fertig')", 'Alle Bearbeitungen gerechnet (Status „fertig“)');
    await errs('Rechnen');
    // --- Rückgängig / Wiederholen
    { const n = await js('__fw.S.project.ops.length'); await js('__fw.api.deleteOp(__fw.S.project.ops.at(-1))'); await wait(300);
      await click('tb-undo'); await wait(400); const a = await js('__fw.S.project.ops.length'); await click('tb-redo'); await wait(400); const b2 = await js('__fw.S.project.ops.length');
      await click('tb-undo'); await wait(400); const c = await js('__fw.S.project.ops.length');
      const ok = a === n && b2 === n - 1 && c === n;
      console.log((ok ? 'OK    ' : 'FEHLER ') + `Rückgängig/Wiederholen nach Löschen (${n} → gelöscht → ${a} → ${b2} → ${c})`); if (!ok) fails++;
      await js('__fw.api.computeAll()'); await idle(); }
    // --- Simulation
    await click('tb-sim'); await wait(600);
    await js('__fw.sim.play && __fw.sim.play()'); await wait(1000); await js('__fw.sim.stop(); __fw.sim.seek(__fw.sim.total)'); await wait(600);
    await check('__fw.sim.time >= __fw.sim.total - 1e-6', 'Simulation bis zum Ende');
    await js('__fw.sim.close()'); await errs('Simulation');
    // --- Prüfen
    await click('tb-pruefen'); await wait(500); await idle();
    await check('!!__fw.S.verify && typeof __fw.S.verify.gouge === "number"', 'Prüfen: Ergebnis vorhanden');
    await errs('Prüfen');
    // --- NC-Code: jede Maschine, Einrichteblatt
    await click('tb-nc'); await wait(1500);
    const np0 = await js("document.querySelectorAll('#modalbox .pcard:not(.add)').length");
    await js("document.getElementById('nc-ind').click()"); await wait(600);   // Industriesteuerungen aufklappen
    const np = await js("document.querySelectorAll('#modalbox .pcard:not(.add)').length");
    console.log((np0 === 5 && np === 9 ? 'OK    ' : 'FEHLER ') + `Maschinen: ${np0} sichtbar, mit Industriesteuerungen ${np}`); if (!(np0 === 5 && np === 9)) fails++;
    let ncOk = 0;
    for (let i = 0; i < np; i++) {
      await js("window.__fw.lastNc = ''"); await js(`document.querySelectorAll('#modalbox .pcard:not(.add)')[${i}].click()`); await wait(700);
      if (await js("(window.__fw.lastNc || '').length > 200 && !/Fehler im Postprozessor/.test(document.querySelector('#modalbox textarea')?.value || '')")) ncOk++;
      else console.log('  NC fehlt für', await js(`document.querySelectorAll('#modalbox .pcard:not(.add)')[${i}].textContent`));
    }
    console.log((ncOk === np && np > 0 ? 'OK    ' : 'FEHLER ') + `NC-Code für alle ${np} Maschinen erzeugt (${ncOk})`); if (ncOk !== np || !np) fails++;
    saved = null; await click('nc-sheet'); await wait(600);
    console.log((saved && /Einrichteblatt/.test(saved.data) ? 'OK    ' : 'FEHLER ') + 'Einrichteblatt gespeichert'); if (!(saved && /Einrichteblatt/.test(saved.data))) fails++;
    await closeModal(); await errs('NC-Code');
    // --- Werkzeuge: Bibliothek, neuer Fräser, Fertig
    await click('tb-werkzeug'); await wait(500);
    { const n0 = await js('__fw.S.library.length');
      await js("[...document.querySelectorAll('#modalbox button')].find(b => b.textContent.includes('Neuer Fräser'))?.click()"); await wait(300);
      await check(`__fw.S.library.length === ${n0 + 1}`, 'Werkzeuge: neuer Fräser angelegt');
      await js("[...document.querySelectorAll('#modalbox button')].find(b => b.textContent.includes('Kopie'))?.click()"); await wait(200);
      await js("[...document.querySelectorAll('#modalbox .mf button')].find(b => b.textContent === 'Fertig')?.click()"); await wait(300); }
    await closeModal(); await errs('Werkzeuge');
    // --- Rohteil, Messen, Rohling, Einstellungen (alle Reiter), Hilfe
    await click('tb-rohteil'); await wait(300); await check("__fw.S.sel.kind === 'setup'", 'Rohteil: Einrichtung gewählt');
    await click('tb-messen'); await wait(200); const mOn = await js('!!__fw.api.MEAS.on'); await click('tb-messen'); await wait(200); const mOff = await js('!__fw.api.MEAS.on');
    console.log((mOn && mOff ? 'OK    ' : 'FEHLER ') + 'Messen: ein und aus'); if (!(mOn && mOff)) fails++;
    await click('tb-rohling'); await wait(700); await check("!document.getElementById('modal').hidden", 'Rohling: Fenster offen'); await closeModal();
    await click('tb-settings'); await wait(500);
    { const tabs = await js("document.querySelectorAll('#modalbox .setnavi').length");
      let info = '';
      for (let i = 0; i < tabs; i++) { await js(`document.querySelectorAll('#modalbox .setnavi')[${i}]?.click()`); await wait(150); info = info || await js("document.getElementById('engine-info')?.textContent || ''"); }
      console.log((tabs >= 6 && /Rust/.test(info) ? 'OK    ' : 'FEHLER ') + `Einstellungen: ${tabs} Reiter geöffnet, ${info}`); if (!(tabs >= 6 && /Rust/.test(info))) fails++; }
    await closeModal();
    await click('tb-hilfe'); await wait(400); await check("!document.getElementById('modal').hidden", 'Hilfe: Fenster offen'); await closeModal();
    await errs('Rohteil, Messen, Rohling, Einstellungen, Hilfe');
    // --- Ansicht: Navigationsknöpfe, Sichtbarkeit, Ansichtswürfel
    { const nb = await js("document.querySelectorAll('.navcol .navbtn').length");
      await js("[...document.querySelectorAll('.navcol .navbtn')].filter(b => b.id !== 'nav-rohteil' && b.id !== 'nav-messen').forEach(b => b.click())"); await wait(300);
      await js("document.getElementById('nav-rohteil')?.click()"); await wait(200); await js("document.getElementById('nav-rohteil')?.click()"); await wait(200);
      await js("document.getElementById('nav-messen')?.click()"); await wait(100); await js("document.getElementById('nav-messen')?.click()");
      await js("[...document.querySelectorAll('input[id^=vis-]')].forEach(c => { c.click(); c.click(); })"); await wait(200);
      console.log((nb >= 7 ? 'OK    ' : 'FEHLER ') + `Ansichtsknöpfe (${nb}) und Sichtbarkeit umgeschaltet`); if (nb < 7) fails++; }
    await errs('Ansicht');
    // --- Speichern, Öffnen (gespeichertes Projekt), Import abbrechen, Neu
    saved = null; await click('tb-speichern'); await wait(800);
    const okSave = !!saved && typeof saved.data === 'string' && saved.data.includes('"ops"');
    console.log((okSave ? 'OK    ' : 'FEHLER ') + 'Speichern: Projektdatei geschrieben'); if (!okSave) fails++;
    if (okSave) {
      const nOps = await js('__fw.S.project.ops.length');
      const buf = Buffer.from(saved.data, 'utf8');
      openWith = { path: path.join(OUT, 'knoepfe.fwk'), name: 'knoepfe.fwk', data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
      await click('tb-oeffnen'); await wait(2500); await idle();
      await check(`__fw.S.project.ops.length === ${nOps}`, `Öffnen: gespeichertes Projekt wieder geladen (${nOps} Operationen)`);
    }
    openWith = null; await click('tb-import'); await wait(500);
    await click('tb-neu'); await wait(800);
    await check('__fw.S.project.ops.length === 0 && !__fw.S.project.model', 'Neu: leeres Projekt');
    await errs('Datei');

    // --- Lochplatte: Bohren, Helix, Gewinde, Kontur innen rechnen
    await js('__fw.api.loadHolePlate()'); await wait(1500); await idle();
    for (const b of ['bohren', 'helix', 'gewinde']) { await click('tb-' + b); await wait(200); }
    await js('__fw.api.computeAll()'); await idle(); await wait(300);
    console.log('  ', await js("__fw.S.project.ops.map(o => o.type + ':' + __fw.api.opStatus(o) + ':' + (__fw.S.results.get(o.id)?.moves?.length / 5 | 0)).join(' ')"));
    await check("__fw.S.project.ops.length === 3 && __fw.S.project.ops.every(o => __fw.api.opStatus(o) === 'fertig' && __fw.S.results.get(o.id).moves.length > 50)", 'Lochplatte: Bohren, Helix, Gewinde gerechnet');
    await errs('Bohrungen');

    // --- 4-Achs: Einrichtung umschalten, jede 4-Achs-Operation anlegen und Reiter öffnen
    await click('tb-neu'); await wait(500); await js('__fw.api.loadDemo()'); await wait(1500); await idle();
    // Umschalten, während noch gerechnet wird: Berechnung bricht ab, nichts bleibt hängen
    await click('tb-adaptiv'); await wait(200); await js('__fw.api.computeAll()'); await wait(400);
    await click('tb-rohteil'); await wait(300); await click('mode-4'); await wait(1500); await idle(120000);
    console.log('OK    4-Achs umschalten während des Rechnens: nichts hängt');
    await js('__fw.S.project.ops.slice().forEach(o => __fw.api.deleteOp(o))'); await wait(300);
    for (const b of ['rotadapt', 'rot3p1', 'umfang', 'flanken', 'abstechen']) {
      const n0 = await js('__fw.S.project.ops.length'); await click('tb-' + b); await wait(300);
      const nt = await js("document.querySelectorAll('#props .tabs .tab').length");
      for (let i = 0; i < nt; i++) { await js(`document.querySelectorAll('#props .tabs .tab')[${i}]?.click()`); await wait(60); }
      await check(`__fw.S.project.ops.length === ${n0 + 1}`, `4-Achs-Knopf „${b}“: Operation angelegt, ${nt} Reiter`);
    }
    await errs('4-Achs');
    console.log(fails ? `${fails} FEHLER` : 'Alle Knöpfe: bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
