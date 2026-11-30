// 2D-Import (SVG), Gravieren (Text, Zeichnung) und Laser in der Oberfläche: Zeichnung wird zum Teil, Gravur und Laser
// rechnen, die Prüfung zählt die Gravur nicht als Verletzung, der G-Code hat den Lasermodus (M321 … M322).
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const idle = async (max = 600000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob && !!__fw.S.gridInfo')) return; await wait(300); } throw new Error('Zeitüberschreitung'); };
  const shot = async (name) => { await wait(300); const img = await wc.capturePage(); fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG()); console.log('Bild', name); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; };
  try {
    // Werkzeugleiste passt ohne Verschieben (alle Knöpfe sichtbar) bei 1280 und 1440 Breite
    for (const W of [1280, 1440]) {
      win.setContentSize(W, 900); await wait(1200);
      await check("(() => { const tb = document.getElementById('toolbar'); return tb.scrollWidth <= tb.clientWidth + 1; })()", `Werkzeugleiste passt bei ${W} Pixel Breite`);
    }
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="80mm" height="50mm" viewBox="0 0 80 50"><rect x="0" y="0" width="80" height="50" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="68" cy="12" r="4"/></svg>';
    await js(`__fw.api.openFile({ name: 'Schild.svg', data: new TextEncoder().encode(${JSON.stringify(svg)}).buffer })`); await wait(800);
    await check("!document.getElementById('modal').hidden && /2D/.test(document.querySelector('#modal h2').textContent)", 'Fenster „2D-Zeichnung importieren“ offen');
    await shot('g1_import');
    await js("document.querySelector('#modal .btn.primary').click()"); await wait(1500); await idle();
    await check('!!__fw.S.project.model && __fw.S.project.model.sketch.length === 3', 'Teil aus der Zeichnung angelegt, 3 Linienzüge gemerkt');
    await check('Math.abs(__fw.api.stockBox().xmax - __fw.api.stockBox().xmin - 80) < 6', 'Rohteil passt zur Zeichnung (80 mm)');
    // Gravieren: Text (V-Stichel → V-Carve)
    await js("__fw.api.addOp('engrave')"); await wait(300);
    await js("(() => { const o = __fw.S.project.ops.at(-1); o.text = 'FW 42'; o.textHeight = 10; o.posY = 4; o.ver++; })()");
    await js('__fw.api.computeAll()'); await idle();
    await check("__fw.api.opStatus(__fw.S.project.ops.at(-1)) === 'fertig' && __fw.S.results.get(__fw.S.project.ops.at(-1).id).moves.length > 100", 'Text graviert (V-Carve) berechnet');
    console.log('  Hinweise:', await js("(__fw.S.results.get(__fw.S.project.ops.at(-1).id).warnings || []).join(' | ')"));
    // Gravieren: Zeichnung auf der Linie
    await js("__fw.api.addOp('engrave')"); await wait(300);
    await js("(() => { const o = __fw.S.project.ops.at(-1); o.source = 'drawing'; o.engraveMode = 'line'; o.depth = 0.2; o.ver++; })()");
    await js('__fw.api.computeAll()'); await idle();
    await check("__fw.api.opStatus(__fw.S.project.ops.at(-1)) === 'fertig' && __fw.S.results.get(__fw.S.project.ops.at(-1).id).moves.length > 20", 'Zeichnung auf der Linie graviert');
    // Laser
    await js("__fw.api.addOp('laser')"); await wait(300);
    await js("(() => { const o = __fw.S.project.ops.at(-1); o.text = 'LASER'; o.posY = -12; o.laserMode = 'both'; o.ver++; })()");
    await js('__fw.api.computeAll()'); await idle();
    await check("__fw.api.opStatus(__fw.S.project.ops.at(-1)) === 'fertig' && __fw.S.results.get(__fw.S.project.ops.at(-1).id).moves.length > 100", 'Laser berechnet (Text füllen + Umriss)');
    await check("__fw.S.library.some(t => t.type === 'laser')", 'Lasermodul in der Bibliothek angelegt');
    await js("__fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[0].id })"); await wait(600);
    await shot('g2_gravur');
    await js('__fw.api.verifyAll()'); await idle();
    await check('__fw.S.verify && __fw.S.verify.gouge === 0', `Prüfung: Gravur zählt nicht als Bauteilverletzung`);
    await js("document.getElementById('tb-nc').click()"); await wait(1500);
    await check("/\\nM321\\n/.test(window.__fw.lastNc) && /\\nM322\\n/.test(window.__fw.lastNc) && / S0\\.5\\n/.test(window.__fw.lastNc)", 'G-Code: Lasermodus M321 … M322, Leistung S0.5');
    await check("/\\(  Auto Leveling area X-?[\\d.]+ Y-?[\\d.]+ W[\\d.]+ L[\\d.]+ points \\dx\\d\\)/.test(window.__fw.lastNc) && /Auto-Leveling/.test(document.querySelector('#modal').textContent)", 'Auto-Leveling: Bereich und Punkte im Kopf und im Fenster');
    await shot('g3_nc');
    await js("document.getElementById('modal').hidden = true");
    console.log(fails ? `${fails} FEHLER` : 'Gravur-Oberflächentest bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
