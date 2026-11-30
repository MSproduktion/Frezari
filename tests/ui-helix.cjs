// Oberfläche: Helix-Bohrung (Knopf, Bohrungen automatisch, Rechnung) und Einrichteblatt im NC-Fenster
const fs = require('node:fs');
const path = require('node:path');
const { ipcMain } = require('electron');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const idle = async (max = 600000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !!__fw.S.gridInfo')) return; await wait(300); } throw new Error('Zeitüberschreitung'); };
  const shot = async (name) => { await wait(300); const img = await wc.capturePage(); fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG()); console.log('Bild', name); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; };
  // Speichern-Dialog im Test abfangen
  let saved = null;
  ipcMain.removeHandler('fw:save');
  ipcMain.handle('fw:save', async (e, o) => { saved = o; return path.join(OUT, 'einrichteblatt.html'); });
  try {
    win.setContentSize(1440, 900); await wait(1500);
    await js('__fw.api.loadHolePlate()'); await wait(1500); await idle();
    await check("!!document.getElementById('tb-helix')", 'Knopf „Helix“ in der Werkzeugleiste');
    await js("document.getElementById('tb-helix').click()"); await wait(400);
    await check("(() => { const o = __fw.S.project.ops.at(-1); const t = __fw.api.getTool(o.toolId); return o.type === 'bore' && o.holes.length >= 1 && t.type === 'flat'; })()", 'Helix-Bohrung angelegt: Schaftfräser, passende Bohrungen gewählt');
    // Schnittwerte (15.11.2026): Helix hatte gar kein Vorschubfeld – jetzt „Vorschub an der Schneide“ (wird benutzt)
    const lbl = async (tab) => { await js(`(() => { __fw.S.tab = '${tab}'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops.at(-1).id }); })()`); await wait(300); return js("JSON.stringify([...document.querySelectorAll('#props .fld label')].map(l => l.textContent))"); };
    let L = JSON.parse(await lbl('tool'));
    await check(`${JSON.stringify(L.includes('Vorschub an der Schneide') && !L.includes('Vorschub'))}`, 'Helix: Feld „Vorschub an der Schneide“ im Reiter Werkzeug');
    await js("__fw.api.addOp('waterline')"); await wait(400); L = JSON.parse(await lbl('tool'));
    await check(`${JSON.stringify(L.includes('Helix-/Rampenvorschub') && L.includes('Vorschub') && L.includes('Eintauchvorschub'))}`, 'Wasserlinie: „Helix-/Rampenvorschub“ sichtbar (die Rampen nutzen ihn)');
    await js("__fw.api.deleteOp(__fw.S.project.ops.at(-1))"); await wait(300);
    await js('__fw.api.computeAll()'); await idle();
    await check("(() => { const o = __fw.S.project.ops.at(-1), r = __fw.S.results.get(o.id); return !!r && !r.error && r.moves.length > 100 && __fw.api.opStatus(o) === 'fertig'; })()", 'Helix-Bohrung berechnet');
    await shot('h1_helix');
    await js("document.getElementById('tb-nc').click()"); await wait(1200);
    await js("document.getElementById('nc-sheet').click()"); await wait(800);
    await check("typeof __fw.lastSheet === 'string' && __fw.lastSheet.includes('Einrichteblatt') && /<td>T\\d+<\\/td>/.test(__fw.lastSheet) && __fw.lastSheet.includes('Bohrung fräsen (Helix)')", 'Einrichteblatt: Werkzeuge und Operationen');
    if (!saved || !/\.html$/.test(saved.defaultPath) || !saved.data.includes('<table')) { console.log('FEHLER Einrichteblatt gespeichert'); fails++; } else console.log('OK    Einrichteblatt als HTML gespeichert');
    if (saved) fs.writeFileSync(path.join(OUT, 'einrichteblatt.html'), saved.data);
    console.log(fails ? `${fails} FEHLER` : 'Helix/Einrichteblatt-Test bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
