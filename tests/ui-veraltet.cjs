// Einrichtung ändern → Operationen „veraltet“, wenn es die Bahnen betrifft: Rohteil, Rechengenauigkeit, Werkstoff
// (gleichmäßige Belastung), Modell drehen. Nullpunkt verschieben ändert die Bahnen nicht (G-Code rechnet ihn ein).
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents, js = (c) => wc.executeJavaScript(c, true), wait = (ms) => new Promise(r => setTimeout(r, ms));
  const idle = async (max = 300000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob && !!__fw.S.gridInfo')) return; await wait(250); } throw new Error('Zeitüberschreitung'); };
  let fails = 0;
  const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
  const status = () => js('__fw.api.opStatus(__fw.S.project.ops[0])');
  const recompute = async () => { await js('__fw.api.computeOp(__fw.S.project.ops[0])'); await wait(500); await idle(); return status(); };
  try {
    win.setContentSize(1440, 900); await wait(1500);
    await js('__fw.api.loadHolePlate()'); await wait(1500); await idle();
    await js("__fw.api.addOp('adaptive')"); await wait(500);
    ok(await recompute() === 'fertig', 'Adaptiv berechnet');
    // Nullpunkt verschieben: Bahnen bleiben gültig
    await js("(() => { const p = __fw.S.project; p.origin = 'top-c'; p.originEdge = [3, 2, 0]; return import('./src/ui/app.js').then(m => m.originChanged()); })()"); await wait(300);
    ok(await status() === 'fertig', 'Nullpunkt verschoben: bleibt berechnet (Bahnen hängen am Teil)');
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    ok(/Die Bahnen bleiben gültig/.test(await js("document.getElementById('origin-grp').textContent")), 'Einrichtung sagt: Bahnen bleiben gültig');
    // Werkstoff
    const mat0 = await js('__fw.S.project.material');
    await js(`(() => { __fw.S.project.material = ${JSON.stringify(mat0 === 'steel' ? 'alu' : 'steel')}; })()`);
    ok(await status() === 'veraltet', `Werkstoff geändert (${mat0} → anderer): veraltet`);
    ok(await recompute() === 'fertig', 'neu berechnet');
    // Rohteil
    await js('(() => { const p = __fw.S.project; p.stock.offTop = (+p.stock.offTop || 0) + 1; __fw.api.stockChanged(); })()'); await wait(300);
    ok(await status() === 'veraltet', 'Rohteil geändert: veraltet');
    await idle(); ok(await recompute() === 'fertig', 'neu berechnet');
    // Modell drehen
    await js('__fw.api.setModelRot([0, 0, 90])'); await wait(800);
    const st = await status(); ok(st === 'neu' || st === 'veraltet', `Modell gedreht: muss neu berechnet werden (${st})`);
    console.log(fails ? `${fails} FEHLER` : 'Veraltet-Test bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
