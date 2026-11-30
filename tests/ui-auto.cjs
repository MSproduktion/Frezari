// Oberfläche: „Automatisch planen“ – Vorschlag im Fenster, anlegen, rechnen, Schritte ohne Arbeit fallen weg, Prüfung
// ohne Verletzung; Lochplatte mit Bohrungen; Englisch ohne deutsche Reste im Fenster
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const shot = async (name) => { await wait(300); const img = await wc.capturePage(); fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG()); console.log('Bild', name); };
  const idle = async (max = 600000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob && !!__fw.S.gridInfo')) return; await wait(300); } throw new Error('Zeitüberschreitung'); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; };
  const run = async (label, load) => {
    await js(load); await wait(1500); await idle();
    await check("!!document.getElementById('auto-plan-empty') && !!document.getElementById('auto-plan')", `${label}: Knopf „Automatisch planen“ in der leeren Liste und „automatisch“ in der Kopfzeile`);
    await js("document.getElementById('auto-plan-empty').click()"); await wait(500);
    await check("document.querySelectorAll('#ap-list .apstep').length >= 2", `${label}: Vorschlag mit Begründungen (${await js("document.querySelectorAll('#ap-list .apstep').length")} Schritte)`);
    // Qualität umschalten ändert den Vorschlag ohne Fehler
    await js("[...document.querySelectorAll('#modalbox .seg button')].find(b => b.textContent === 'Fein')?.click()"); await wait(200);
    await js("[...document.querySelectorAll('#modalbox .seg button')].find(b => b.textContent === 'Normal')?.click()"); await wait(200);
    await shot('auto_' + label);
    await js("document.getElementById('ap-go').click()"); await wait(800);
    await idle(); await wait(1500);
    const names = await js("__fw.S.project.ops.map(o => o.name + ':' + __fw.api.opStatus(o) + ':' + Math.round(__fw.S.results.get(o.id)?.stats?.length?.cut || 0)).join(', ')");
    console.log('  Operationen:', names);
    await check("__fw.S.project.ops.length >= 1 && __fw.S.project.ops.every(o => __fw.api.opStatus(o) === 'fertig' && __fw.S.results.get(o.id).stats.length.cut > 1)", `${label}: alle angelegten Operationen gerechnet, keine ohne Arbeit übrig`);
    await js('__fw.api.verifyAll()'); await idle();
    await check('__fw.S.verify && __fw.S.verify.gouge === 0', `${label}: Prüfung ohne Bauteilverletzung`);
    await check("__fw.S.verify && !__fw.S.verify.events.some(e => e.type === 'eilgang' || e.type === 'schaft')", `${label}: kein Eilgang im Material, keine Schaftberührung`);
  };
  try {
    win.setContentSize(1440, 900); await wait(1500);
    await run('Pruefteil', '__fw.api.loadDemo()');
    await check("__fw.S.project.ops.some(o => o.type === 'adaptive' && o.finish)", 'Prüfteil: Adaptiv mit Schlichten');
    await js('__fw.S.project.ops.slice().forEach(o => __fw.api.deleteOp(o))'); await run('Lochplatte', '__fw.api.loadHolePlate()');
    await check("__fw.S.project.ops.some(o => o.type === 'bore' || o.type === 'drill')", 'Lochplatte: Bohrungen bearbeitet');
    console.log(fails ? `${fails} FEHLER` : 'Automatisch-planen-Test bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
