// UI-Rauchtest: lädt Beispielteil, legt Operationen an, rechnet, prüft, simuliert, macht Bilder
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const shot = async (name) => { await wait(300); const img = await wc.capturePage(); fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG()); console.log('Bild', name); };
  const idle = async (max = 120000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob')) return true; await wait(250); } throw new Error('Zeitüberschreitung'); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; };
  try {
    await wait(1200);
    await shot('00_start');
    await js('__fw.api.loadDemo()');
    await wait(1500);
    await shot('01_demo');
    await js("__fw.api.addOp('adaptive')");
    await wait(300);
    await shot('02_adaptiv_einstellungen');
    await js('__fw.api.computeOp(__fw.S.project.ops[0])');
    await wait(700); await shot('03_adaptiv_rechnet');
    await idle();
    await check("__fw.S.results.get(__fw.S.project.ops[0].id)?.moves?.length > 1000", 'Adaptiv berechnet');
    await shot('04_adaptiv_fertig');
    await js("__fw.api.addOp('rest')"); await js('__fw.api.computeOp(__fw.S.project.ops[1])'); await idle();
    await check("__fw.S.results.get(__fw.S.project.ops[1].id)?.moves?.length > 10", 'Restmaterial berechnet');
    await js("__fw.api.addOp('parallel')"); await js("__fw.api.addOp('waterline')");
    await js('__fw.api.computeAll()'); await idle();
    await check("__fw.S.project.ops.every(o => __fw.S.results.get(o.id)?.moves?.length > 10)", 'alle Operationen berechnet');
    console.log('Rechenzeiten:', await js("__fw.S.project.ops.map(o => o.name + ' ' + (__fw.S.results.get(o.id).calcMs / 1000).toFixed(1) + ' s').join(', ')"));
    await js("__fw.api.selectNode({kind:'op', id: __fw.S.project.ops[1].id})");
    await shot('05_rest_gewaehlt');
    await js('__fw.api.verifyAll()'); await idle();
    await check('__fw.S.verify && __fw.S.verify.gouge === 0', 'keine Bauteilverletzung');
    await check("__fw.S.verify && __fw.S.verify.events.filter(e => e.type==='eilgang').length === 0", 'keine Eilgänge im Material');
    await shot('06_pruefung');
    await js('__fw.sim.start()'); await wait(2500);
    await shot('07_simulation');
    await js('__fw.sim.stop(); __fw.sim.seek(__fw.sim.total)'); await wait(800);
    await shot('08_simulation_ende');
    // Durchspulen (Haltepunkte): zurück auf 40 % und wieder ans Ende = Rohteil wie in einem Zug von vorn gerechnet
    {
      const sd = "Array.from(__fw.sim.Sd).reduce((a, v) => v > -1e5 ? a + v : a, 0)";   // Zellen ohne Material (NEG) nicht mitzählen
      const end1 = await js(sd);
      await js('__fw.sim.seek(__fw.sim.total * 0.4)'); await wait(600);
      const back = await js(sd);
      await js('__fw.sim.snaps = []; __fw.sim.seek(0); __fw.sim.seek(__fw.sim.total * 0.4)'); await wait(600);
      const fresh = await js(sd);
      await js('__fw.sim.seek(__fw.sim.total)'); await wait(800);
      const end2 = await js(sd);
      await check(`${Math.abs(back - fresh) < 1e-6 * Math.abs(fresh) && Math.abs(end1 - end2) < 1e-6 * Math.abs(end1) && back > end1 + 100}`, `Durchspulen: Rohteil nach Zurückspulen = von vorn gerechnet (${back.toFixed(0)} / ${fresh.toFixed(0)}, Ende ${end1.toFixed(0)} / ${end2.toFixed(0)}, ${await js('__fw.sim.snaps.length')} Haltepunkte)`);
    }
    await js('__fw.sim.close()');
    await js("document.getElementById('tb-nc').click()"); await wait(800);
    // zuerst die Werkzeugübersicht über dem NC-Fenster: je Werkzeugwechsel Fräser, Ø und Operationen
    await check("(() => { const c = document.getElementById('toolcheck'); return !!c && c.querySelectorAll('.tc-row').length >= 1 && /T1/.test(c.textContent) && /Ø/.test(c.textContent) && !!document.getElementById('tc-ok'); })()", 'NC-Code: zuerst Werkzeugübersicht (Fräser, Ø, Operationen)');
    await shot('09a_werkzeuge');
    await js("document.getElementById('tc-ok').click()"); await wait(200);
    await check("!document.getElementById('toolcheck')", '„Stimmt so – weiter“: Übersicht weg, NC-Fenster frei');
    await check("/\\(Werkzeug T1: .* - D[0-9.]+ mm - fuer /.test(window.__fw.lastNc)", 'NC-Code: Klartext vor dem Werkzeugwechsel (Werkzeug, Ø, wofür)');
    await shot('09_nc_dialog');
    await check("document.querySelector('textarea.code').value.includes('T1M6')", 'G-Code enthält Werkzeugwechsel T1M6');
    await js("document.querySelector('#modal').hidden = true");
    // Haken „Diese Übersicht nicht mehr anzeigen“: danach NC-Fenster ohne Übersicht; in den Einstellungen wieder an
    await js("document.getElementById('tb-nc').click()"); await wait(800);
    await js("(() => { document.getElementById('tc-off').checked = true; document.getElementById('tc-ok').click(); })()"); await wait(200);
    await js("document.querySelector('#modal').hidden = true; document.getElementById('tb-nc').click()"); await wait(800);
    await check("__fw.SETTINGS.ncToolCheck === false && !document.getElementById('toolcheck') && !!document.querySelector('textarea.code')", '„nicht mehr anzeigen“: NC-Fenster ohne Übersicht');
    await js("document.querySelector('#modal').hidden = true; __fw.SETTINGS.ncToolCheck = true");
    await js("document.getElementById('tb-werkzeug').click()"); await wait(500);
    await shot('10_werkzeuge');
    await js("document.querySelector('#modal').hidden = true");
    console.log(fails ? `${fails} FEHLER` : 'UI-Test bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
