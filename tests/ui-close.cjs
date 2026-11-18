// Schließen mit ungespeicherten Änderungen, Knopf „Speichern“: Projekt wird gespeichert, danach schließt das Fenster.
// (Der Systemdialog selbst lässt sich nicht fernsteuern; geprüft wird der Ablauf ab der Auswahl „Speichern“.)
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  let fails = 0;
  const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
  try {
    await wait(1200);
    await js('__fw.api.loadDemo()'); await wait(1500);
    const file = path.join(OUT, 'schliessen-test.fwk');
    try { fs.unlinkSync(file); } catch {}
    await js(`__fw.S.project.file = ${JSON.stringify(file)}; __fw.api.addOp('adaptive')`); await wait(300);
    ok(await js('__fw.S.dirty === true'), 'Projekt hat ungespeicherte Änderungen');
    let closed = false; win.once('closed', () => { closed = true; });
    app.on('before-quit', (e) => e.preventDefault());   // Programm offen halten, bis der Test fertig ist (app.exit beendet trotzdem)
    wc.send('fw:saveAndClose');   // = Knopf „Speichern“ im Schließen-Dialog
    for (let i = 0; i < 40 && !closed; i++) await wait(250);
    ok(fs.existsSync(file) && JSON.parse(fs.readFileSync(file, 'utf8')).ops.length === 1, 'Projekt gespeichert (mit der neuen Operation)');
    ok(closed, 'Fenster danach geschlossen');
  } catch (e) { console.log('Abbruch:', e); fails++; }
  console.log(fails ? `${fails} FEHLER` : 'Schließen-Test bestanden.');
  app.exit(fails ? 1 : 0);
};
