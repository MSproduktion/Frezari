// Verlauf (Strg+Z / Strg+Y) im ganzen Programm (17.11.2026): mindestens 50 Schritte, echte Tastendrücke (auch direkt nach
// einer Eingabe, einem Haken, einer Auswahl), Aufspannungen (Wechsel, Anlegen, Weiterdrehen), Negativ-Aufnahme,
// 4-Achs (Umschalten, Teil um die Drehachse drehen in beide Richtungen, Rundmaterial, Umdrehen), Modell laden.
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const idle = async (max = 300000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !!__fw.S.gridInfo && (!__fw.S.project.rotary?.on || !!__fw.S.rotInfo)')) return; await wait(200); } throw new Error('Zeitüberschreitung'); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; return ok; };
  // echter Tastendruck (wie auf der Tastatur): Strg+Z, Strg+Y, Strg+Umschalt+Z
  const key = async (k, mods = ['control']) => { wc.sendInputEvent({ type: 'keyDown', keyCode: k, modifiers: mods }); wc.sendInputEvent({ type: 'keyUp', keyCode: k, modifiers: mods }); await wait(500); };
  const look = async (w) => { const r = await js('__fw.api.histCheck(true)'); if (r) console.log('  Abweichung vor ' + w + ': ' + r); };
  const undoKey = async () => { await look('Strg+Z'); await key('Z'); }, redoKey = async () => { await look('Strg+Y'); await key('Y'); };
  // Feld per Beschriftung setzen; Fokus bleibt im Feld (wie nach Tippen + Tab/Klick daneben in manchen Fällen, Haken, Auswahl)
  const setFld = (label, val, grp = '') => js(`(() => { document.querySelectorAll('.grp.shut').forEach(g => g.classList.remove('shut')); const f = [...document.querySelectorAll('${grp} .fld')].find(x => x.querySelector('label')?.textContent === ${JSON.stringify(label)}); if (!f) return false; const i = f.querySelector('input,select'); i.focus(); if (i.type === 'checkbox') i.checked = ${JSON.stringify(val)}; else i.value = ${JSON.stringify(val)}; i.dispatchEvent(new Event('change', { bubbles: true })); return document.activeElement === i || !i.isConnected; })()`);
  const btn = (text, grp = '') => js(`(() => { const b = [...document.querySelectorAll('${grp} button')].find(x => x.textContent.trim() === ${JSON.stringify(text)}); if (!b) return false; b.click(); return true; })()`);
  const setup = async () => { await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300); };
  try {
    win.setContentSize(1440, 900); await wait(1000);
    const consoleErr = [];
    wc.on('console-message', (e) => { if (e.level === 'error') consoleErr.push(String(e.message)); });
    await js(`window.__errs = []; addEventListener('error', (e) => __errs.push(String(e.message))); addEventListener('unhandledrejection', (e) => __errs.push(String(e.reason && e.reason.stack || e.reason))); window.confirm = () => true; window.alert = () => {}; true`);
    await js('__fw.api.loadDemo()'); await wait(1500); await idle();
    await setup();
    const n0 = await js('__fw.api.HIST.idx');

    // --- 3-Achs: Rohteil-Aufmaß über das Feld, Strg+Z mit dem Fokus noch im Feld
    await setFld('Aufmaß X (je Seite)', '7');
    await check('__fw.S.project.stock.offX === 7', 'Aufmaß X auf 7 gesetzt');
    await undoKey();
    await check('__fw.S.project.stock.offX === 2', 'Strg+Z direkt nach der Eingabe (Fokus noch im Feld): Aufmaß X wieder 2');
    await redoKey();
    await check('__fw.S.project.stock.offX === 7', 'Strg+Y: wieder 7');
    await key('Z', ['control', 'shift']);
    await check('__fw.S.project.stock.offX === 7', 'Strg+Umschalt+Z am Ende des Verlaufs: nichts zu wiederholen, bleibt 7');
    await undoKey();
    // Auswahl (Fokus bleibt im Auswahlfeld)
    await setFld('Form', 'fixed');
    await check("__fw.S.project.stock.mode === 'fixed'", 'Rohteil-Form „feste Größe“');
    await undoKey();
    await check("__fw.S.project.stock.mode === 'offset'", 'Strg+Z nach Auswahl im Auswahlfeld: Form wieder „Aufmaß“');
    // Tippen ohne Übernahme: Strg+Z gehört dem Feld, nicht dem Programm
    await idle(); await setup();
    const idxT = await js('__fw.api.HIST.idx');
    await check(`(() => { document.querySelectorAll('.grp.shut').forEach(g => g.classList.remove('shut')); const f = [...document.querySelectorAll('.fld')].find(x => x.querySelector('label')?.textContent === 'Aufmaß Y (je Seite)'); const i = f.querySelector('input'); i.focus(); i.value = '9'; return document.activeElement === i; })()`, 'in „Aufmaß Y“ getippt (nicht übernommen)');
    await undoKey();
    await check(`__fw.api.HIST.idx === ${idxT} && __fw.S.project.stock.offY === 2`, 'Strg+Z beim Tippen (noch nicht übernommen): Verlauf unverändert, Feld macht selbst rückgängig');
    await js('document.activeElement.blur()'); await wait(300); await setup();
    await check('__fw.S.project.stock.offY === 2 || __fw.S.project.stock.offY === 9', 'Feld verlassen: Eingabe übernommen oder verworfen, kein Fehler');
    if (await js('__fw.S.project.stock.offY === 9')) { await undoKey(); await check('__fw.S.project.stock.offY === 2', 'übernommene Eingabe mit Strg+Z zurück'); }

    // --- Operation anlegen, ändern, löschen
    await js("__fw.api.addOp('adaptive')"); await wait(500);
    const opId = await js('__fw.S.project.ops[0].id');
    await check('__fw.S.project.ops.length === 1', 'Operation angelegt');
    await js(`__fw.api.selectNode({ kind: 'op', id: '${opId}' })`); await wait(300);
    await js(`__fw.api.deleteOp(__fw.S.project.ops[0])`); await wait(300);
    await check('__fw.S.project.ops.length === 0', 'Operation gelöscht');
    await undoKey();
    await check(`__fw.S.project.ops.length === 1 && __fw.S.project.ops[0].id === '${opId}'`, 'Strg+Z: gelöschte Operation wieder da');

    // --- mindestens 50 Schritte
    await setup();
    for (let i = 1; i <= 60; i++) { await setFld('Aufmaß X (je Seite)', String(2 + i * 0.1)); await wait(30); }
    await check('Math.abs(__fw.S.project.stock.offX - 8) < 1e-9', '60 Änderungen nacheinander (Aufmaß X bis 8)');
    await js('document.activeElement.blur()');
    for (let i = 0; i < 60; i++) await js('__fw.api.undo()');
    await wait(800); await idle(); await setup();
    await check('__fw.S.project.stock.offX === 2 && __fw.S.project.ops.length === 1', '60 × Strg+Z: alles zurück (Aufmaß X wieder 2, Operation noch da)');
    for (let i = 0; i < 60; i++) await js('__fw.api.redo()');
    await wait(800); await idle();
    await check('Math.abs(__fw.S.project.stock.offX - 8) < 1e-9', '60 × Strg+Y: wieder 8');
    await check('__fw.api.HIST.max >= 50 && __fw.api.HIST.stack.length >= 60', 'Verlauf fasst mindestens 50 Schritte');

    // --- Modell um 90° drehen (Knopf) und zurück
    await setup();
    await btn('X 90°'); await wait(600); await idle();
    await check('__fw.S.project.model.rot.some(a => Math.abs(a) > 1)', 'Modell um X 90° gedreht');
    await undoKey(); await idle();
    await check('__fw.S.project.model.rot.every(a => Math.abs(a) < 1e-9)', 'Strg+Z: Drehung zurück');

    // --- Aufspannungen: anlegen, dort weiterdrehen, zur ersten wechseln, Strg+Z springt zurück und nimmt die Drehung zurück
    await js("__fw.api.addSide('x180')"); await wait(800); await idle();
    await check('__fw.S.project.sides?.length === 2 && __fw.S.project.side === 1', 'Aufspannung 2 angelegt und offen');
    const turn0 = await js('JSON.stringify(__fw.S.project.sides[1].turn)');
    await setup();
    await js("document.querySelector('[data-turn=\"z90\"]').click()"); await wait(800); await idle();
    await check(`JSON.stringify(__fw.S.project.sides[1].turn) !== ${JSON.stringify(turn0)}`, 'Aufspannung 2 um Z 90° weitergedreht');
    await js('__fw.api.switchSide(0)'); await wait(800); await idle();
    await check('__fw.S.project.side === 0', 'zur Aufspannung 1 gewechselt');
    await undoKey(); await idle();
    await check(`__fw.S.project.side === 1 && JSON.stringify(__fw.S.project.sides[1].turn) === ${JSON.stringify(turn0)}`, 'Strg+Z: zurück in Aufspannung 2, Weiterdrehen zurückgenommen');
    await undoKey(); await idle();
    await check('!__fw.S.project.sides && __fw.S.project.side === 0', 'Strg+Z: Anlegen der Aufspannung 2 zurückgenommen');
    await redoKey(); await idle();
    await check('__fw.S.project.sides?.length === 2', 'Strg+Y: Aufspannung 2 wieder da');
    // Aufspannung löschen und zurückholen
    await js('__fw.api.deleteSide(1)'); await wait(800); await idle();
    await check('!__fw.S.project.sides', 'Aufspannung 2 gelöscht');
    await undoKey(); await idle();
    await check('__fw.S.project.sides?.length === 2', 'Strg+Z: gelöschte Aufspannung 2 wieder da');
    await js('__fw.api.switchSide(0)'); await wait(600); await idle();
    await js('__fw.api.deleteSide(1)'); await wait(800); await idle();

    // --- Negativ-Aufnahme: anlegen, Einstellung ändern, zurück
    await js('__fw.api.createNest()'); await wait(1500); await idle();
    await check('!!__fw.S.project.nest && __fw.S.nestOn', 'Negativ-Aufnahme angelegt und offen');
    await undoKey(); await idle();
    await check('!__fw.S.project.nest && !__fw.S.nestOn && __fw.S.project.ops.length === 1', 'Strg+Z: Negativ-Aufnahme zurückgenommen, Teil mit seiner Operation wieder offen');
    await redoKey(); await idle();
    await check('!!__fw.S.project.nest', 'Strg+Y: Negativ-Aufnahme wieder da');
    if (await js('!__fw.S.nestOn')) { await js('__fw.api.enterNest()'); await wait(1000); await idle(); }
    await js('__fw.api.exitNest()'); await wait(800); await idle();
    await js('__fw.api.deleteNest()'); await wait(500); await idle();
    await check('!__fw.S.project.nest', 'Negativ-Aufnahme gelöscht');

    // --- 4-Achs
    await setup();
    await js("document.querySelector('#mode-4').click()"); await wait(800); await idle(); await setup();
    await check('__fw.S.project.rotary?.on === true', '4-Achs eingeschaltet');
    const a0 = await js('+__fw.S.project.rotary.angle || 0');
    await btn('⟲ 90°', '#rotpos-grp'); await wait(600); await idle(); await setup();
    await check(`(+__fw.S.project.rotary.angle || 0) === ${a0 + 90}`, 'Teil um +90° um die Drehachse gedreht');
    await undoKey(); await idle(); await setup();
    await check(`(+__fw.S.project.rotary.angle || 0) === ${a0}`, 'Strg+Z: Drehung +90° zurück');
    await btn('⟳ 90°', '#rotpos-grp'); await wait(600); await idle(); await setup();
    await check(`(+__fw.S.project.rotary.angle || 0) === ${a0 - 90}`, 'Teil um −90° (andere Richtung) gedreht');
    await undoKey(); await idle(); await setup();
    await check(`(+__fw.S.project.rotary.angle || 0) === ${a0}`, 'Strg+Z: Drehung −90° zurück');
    await redoKey(); await idle(); await setup();
    await check(`(+__fw.S.project.rotary.angle || 0) === ${a0 - 90}`, 'Strg+Y: −90° wieder');
    await undoKey(); await idle(); await setup();
    const d0 = await js('__fw.S.project.rotary.diameter');
    await setFld('Rundmaterial Ø', String(d0 + 10), '#rot-grp'); await wait(500); await idle();
    await check(`__fw.S.project.rotary.diameter === ${d0 + 10}`, 'Rundmaterial Ø geändert');
    await undoKey(); await idle(); await setup();
    await check(`__fw.S.project.rotary.diameter === ${d0}`, 'Strg+Z (Fokus noch im Feld): Rundmaterial Ø zurück');
    await setFld('Teil umdrehen', true, '#rotpos-grp'); await wait(500); await idle();
    await check('__fw.S.project.rotary.flip === true', 'Teil umgedreht (Haken)');
    await undoKey(); await idle(); await setup();
    await check('!__fw.S.project.rotary.flip', 'Strg+Z direkt nach dem Haken: nicht mehr umgedreht');
    await check('!!document.querySelector("#rotpos-grp") && __fw.S.rotInfo', '4-Achs-Einrichtung nach Strg+Z vollständig (Bild, Gruppen)');
    await undoKey(); await idle(); await setup();
    await check('!__fw.S.project.rotary?.on && !!__fw.S.gridInfo && !document.querySelector("#rotpos-grp")', 'Strg+Z: zurück auf 3-Achs');
    await redoKey(); await idle(); await setup();
    await check('__fw.S.project.rotary?.on === true && !!document.querySelector("#rotpos-grp")', 'Strg+Y: wieder 4-Achs');
    await js("document.querySelector('#mode-3').click()"); await wait(800); await idle();

    // --- Modell laden lässt sich zurücknehmen; ganz an den Anfang und wieder vor
    while (await js('__fw.api.HIST.idx > 0')) await js('__fw.api.undo()');
    await wait(800);
    await check('!__fw.S.project.model && !!document.querySelector("#props button.primary")', 'ganz zurück: Projekt ohne Modell (Startbild mit „Modell importieren“)');
    while (await js('__fw.api.HIST.idx < __fw.api.HIST.stack.length - 1')) await js('__fw.api.redo()');
    await wait(800); await idle();
    await check('!!__fw.S.project.model && __fw.S.project.ops.length === 1 && !__fw.S.project.rotary?.on', 'ganz vor: Modell, Operation, 3-Achs wieder da');
    console.log('Verlauf: Startpunkt', n0, 'Einträge', await js('__fw.api.HIST.stack.length'));

    const errs = (await js('window.__errs.splice(0)')).concat(consoleErr.splice(0));
    console.log((errs.length ? 'FEHLER ' : 'OK    ') + 'keine Fehler in der Oberfläche' + (errs.length ? ' – ' + errs.slice(0, 3).join(' | ') : ''));
    if (errs.length) fails++;
  } catch (e) { console.log('FEHLER Ablauf:', e.message); fails++; }
  console.log(fails ? `Verlauf: ${fails} Fehler.` : 'Verlauf: bestanden.');
  app.exit(fails ? 1 : 0);
};
