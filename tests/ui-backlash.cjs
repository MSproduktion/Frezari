// Umkehrspiel im NC-Fenster: Felder X/Y/Z mit Erklärbild, Wert wirkt sofort im G-Code, wird mit dem Projekt gemerkt.
const fs = require('node:fs');
const path = require('node:path');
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
  try {
    win.setContentSize(1440, 900); await wait(1500);
    await js('__fw.api.loadHolePlate()'); await wait(1500); await idle();
    await js("__fw.api.addOp('adaptive')"); await wait(200);
    await js('__fw.api.computeAll()'); await idle();
    await js("document.getElementById('tb-nc').click()"); await wait(1200);
    await check("[...document.querySelectorAll('#modal .fld label')].filter(l => /^Umkehrspiel [XYZ]$/.test(l.textContent)).length === 3", 'Felder Umkehrspiel X, Y, Z im NC-Fenster');
    await check("!/Umkehrspiel-Ausgleich/.test(window.__fw.lastNc)", 'ohne Spiel: kein Ausgleich im G-Code');
    const n0 = await js("window.__fw.lastNc.split('\\n').length");
    await js("(() => { const f = [...document.querySelectorAll('#modal .fld')].find(x => x.querySelector('label')?.textContent === 'Umkehrspiel X'); const i = f.querySelector('input'); i.value = '0,02'; i.dispatchEvent(new Event('change')); })()"); await wait(800);
    await check("/Umkehrspiel-Ausgleich X0.02 Y0 Z0/.test(window.__fw.lastNc)", 'X 0,02 mm: Ausgleich im G-Code-Kopf');
    const n1 = await js("window.__fw.lastNc.split('\\n').length");
    console.log(`  Zeilen ohne/mit Ausgleich: ${n0} / ${n1}`);
    await check(`${n1} > ${n0}`, 'Ausgleichsbewegungen eingefügt');
    await check("/Umkehrspiel ausgeglichen/.test(document.querySelector('#modal').textContent)", 'Hinweis zeigt die Zahl der Ausgleichsbewegungen');
    await check("__fw.S.project.post.props['carvera-air'].backlashX === 0.02", 'Wert ist im Projekt gespeichert');
    await js("[...document.querySelectorAll('#modal .fld')].find(x => x.querySelector('label')?.textContent === 'Umkehrspiel X').dispatchEvent(new MouseEvent('mouseenter'))"); await wait(400);
    await shot('b1_umkehrspiel');
    console.log(fails ? `${fails} FEHLER` : 'Umkehrspiel-Oberflächentest bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
