// Oberfläche: Modell ersetzen (falsche Datei erwischt) – Knopf „Ersetzen …“ neben dem Dateinamen; Rohteil, Nullpunkt
// und Operationen bleiben, gewählte Flächen werden zurückgesetzt, die Operationen rechnen mit dem neuen Modell
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
// einfacher Quader 40 × 30 × 12 als ASCII-STL
function boxStl(a, b, c) {
  const v = [[0, 0, 0], [a, 0, 0], [a, b, 0], [0, b, 0], [0, 0, c], [a, 0, c], [a, b, c], [0, b, c]];
  const f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  return 'solid q\n' + f.map(t => `facet normal 0 0 0\nouter loop\n${t.map(i => `vertex ${v[i].join(' ')}`).join('\n')}\nendloop\nendfacet`).join('\n') + '\nendsolid q\n';
}
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const idle = async (max = 180000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !!__fw.S.gridInfo')) return; await wait(250); } throw new Error('Zeitüberschreitung'); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; return ok; };
  try {
    win.setContentSize(1440, 900); await wait(1200);
    await js('__fw.api.loadDemo()'); await wait(1500); await idle();
    // Einrichtung anpassen, Operationen anlegen und rechnen, eine Fläche wählen
    await js(`(() => { const p = __fw.S.project; p.stock.offX = 4; p.stock.offTop = 1.5; p.origin = 'model'; __fw.api.stockChanged();
      const a = __fw.api.addOp('adaptive', { quiet: true }); __fw.api.addOp('profile', { quiet: true }); a.boundary.faces = [1]; __fw.api.computeAll(); return true; })()`);
    await wait(800); await idle();
    const before = await js("JSON.stringify({ n: __fw.S.project.ops.length, st: __fw.S.project.stock, o: __fw.S.project.origin, rot: __fw.S.project.rotary })");
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    await check("!!document.getElementById('model-replace') && document.querySelector('.mhead b').textContent.length > 0", 'Knopf „Ersetzen …“ steht neben dem Dateinamen');
    fs.writeFileSync(path.join(OUT, 'ersetz-shot.png'), (await wc.capturePage()).toPNG());
    // neue Datei laden (so wie nach dem Knopf und der Dateiauswahl)
    await js(`__fw.api.openFile({ name: 'Quader.stl', data: new TextEncoder().encode(${JSON.stringify(boxStl(40, 30, 12))}).buffer })`); await wait(1000);
    await check("__fw.S.project.model.name === 'Quader.stl' && __fw.S.project.model.pos.length / 9 === 12", 'neues Modell geladen');
    await check(`(() => { const b = ${before}, p = __fw.S.project; return p.ops.length === b.n && JSON.stringify(p.stock) === JSON.stringify(b.st) && p.origin === b.o && JSON.stringify(p.rotary) === JSON.stringify(b.rot); })()`, 'Operationen, Rohteil, Nullpunkt und Maschine bleiben');
    await check("__fw.S.project.ops.every(o => !o.boundary.faces.length)", 'gewählte Flächen zurückgesetzt');
    await check("/Modell ersetzt/.test(document.body.textContent)", 'Meldung „Modell ersetzt …“ erscheint');
    await check("document.querySelector('.mhead b')?.textContent === 'Quader.stl'", 'Einrichtung zeigt den neuen Dateinamen');
    await js('__fw.api.computeAll()'); await wait(800); await idle();
    await check("__fw.S.project.ops.every(o => __fw.api.opStatus(o) === 'fertig')", 'Operationen mit dem neuen Modell neu gerechnet');
    // 4-Achs-Einrichtung hat den Knopf auch
    await js("document.getElementById('mode-4').click()"); await wait(1500);
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    await check("!!document.getElementById('model-replace')", '4-Achs: Knopf „Ersetzen …“ ebenfalls da');
    console.log(fails ? `${fails} FEHLER` : 'Modell ersetzen: bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
