// Oberfläche: Nullpunkt „Punkt am Rohteil (antippen)“ – Einrasten an Ecke, Kantenmitte, Flächenmitte, Kreismitte
// (Rundmaterial), freier Punkt mit Umschalt; der Punkt bleibt an derselben Stelle des Rohteils, wenn es sich ändert
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const shot = async (name) => { await wait(300); fs.writeFileSync(path.join(OUT, name + '.png'), (await wc.capturePage()).toPNG()); console.log('Bild', name); };
  const idle = async (max = 120000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !!__fw.S.gridInfo')) return; await wait(250); } throw new Error('Zeitüberschreitung'); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; return ok; };
  // Punkt rel (0 … 1 im Rohteil-Quader) auf dem Bildschirm, leicht daneben „zeigen“, einrasten lassen, anklicken
  const pickRel = async (rel, dx = 6, dy = 4, shift = false) => js(`(() => {
    const b = __fw.api.stockBox(), r = ${JSON.stringify(rel)};
    const P = [b.xmin + r[0] * (b.xmax - b.xmin), b.ymin + r[1] * (b.ymax - b.ymin), b.zmin + r[2] * (b.zmax - b.zmin)];
    const q = __fw.viewer._worldToPx(P[0], P[1], P[2]);
    const snap = __fw.viewer.measurePick({ clientX: q[0] + ${dx}, clientY: q[1] + ${dy}, shiftKey: ${shift} });
    if (!snap) return null;
    __fw.viewer.modeCb.onPick(snap);
    return { kind: snap.kind, p: [snap.p.x, snap.p.y, snap.p.z], want: P, o: __fw.api.originPoint() };
  })()`);
  const near = (a, b, t = 1e-3) => a && b && a.every((v, i) => Math.abs(v - b[i]) < t);
  const choose = async () => {
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    await js(`(() => { const s = [...document.querySelectorAll('#origin-grp select')][0]; s.value = 'stockpick'; s.dispatchEvent(new Event('change')); })()`); await wait(300);
  };
  try {
    win.setContentSize(1440, 900); await wait(1200);
    await js('__fw.api.loadDemo()'); await wait(1500); await idle();
    await choose();
    await check("[...document.querySelectorAll('#origin-grp select')][0].value === 'stockpick' && __fw.S.pickMode === 'stockorigin'", 'Auswahl „Punkt am Rohteil (antippen)“ startet das Antippen');
    await shot('rp1_antippen');
    // Ecke vorne links oben
    let r = await pickRel([0, 0, 1]);
    console.log((r && r.kind === 'Ecke' && near(r.o, r.want) ? 'OK    ' : 'FEHLER ') + `Ecke vorne links oben eingerastet (${r && r.kind})`); if (!(r && r.kind === 'Ecke' && near(r.o, r.want))) fails++;
    await check("__fw.S.project.origin === 'stockpick' && __fw.S.pickMode !== 'stockorigin'", 'Nullpunkt gesetzt, Antippen beendet');
    // Rohteil größer: Nullpunkt bleibt an der Ecke
    await js("__fw.S.project.stock.offX = 5; __fw.S.project.stock.offTop = 2; __fw.api.stockChanged(); true"); await wait(800); await idle();
    await check("(() => { const b = __fw.api.stockBox(), o = __fw.api.originPoint(); return Math.abs(o[0] - b.xmin) < 1e-6 && Math.abs(o[1] - b.ymin) < 1e-6 && Math.abs(o[2] - b.zmax) < 1e-6; })()", 'Rohteil geändert: Nullpunkt wandert mit der Ecke');
    // Flächenmitte vorne, Kantenmitte oben rechts
    await js("document.getElementById('origin-stock-pick').click()"); await wait(200);
    r = await pickRel([0.5, 0, 0.5]);
    console.log((r && r.kind === 'Flächenmitte' && near(r.o, r.want) ? 'OK    ' : 'FEHLER ') + `Flächenmitte vorne eingerastet (${r && r.kind})`); if (!(r && r.kind === 'Flächenmitte')) fails++;
    await js("document.getElementById('origin-stock-pick').click()"); await wait(200);
    r = await pickRel([1, 0.5, 1]);
    console.log((r && r.kind === 'Kantenmitte' && near(r.o, r.want) ? 'OK    ' : 'FEHLER ') + `Kantenmitte oben rechts eingerastet (${r && r.kind})`); if (!(r && r.kind === 'Kantenmitte')) fails++;
    // Umschalt: freier Punkt auf der Oberseite (nicht eingerastet)
    await js("document.getElementById('origin-stock-pick').click()"); await wait(200);
    r = await pickRel([0.3, 0.6, 1], 0, 0, true);
    console.log((r && r.kind === 'Punkt auf dem Rohteil' && Math.abs(r.o[2] - r.want[2]) < 0.05 ? 'OK    ' : 'FEHLER ') + `Umschalt: freier Punkt auf der Fläche (${r && r.kind}, Z ${r && r.o[2].toFixed(2)})`); if (!(r && r.kind === 'Punkt auf dem Rohteil')) fails++;
    await check("/Rohteil/.test(document.getElementById('origin-grp').textContent) && !!document.getElementById('origin-stock-pick')", 'Anzeige: angetippter Punkt und Knopf „Anderen Punkt antippen“');
    // Rundmaterial: Kreismitte oben
    await js("Object.assign(__fw.S.project.stock, { mode: 'cyl', diameter: 70, height: 25, cylAxis: 'z' }); __fw.api.stockChanged(); true"); await wait(800); await idle();
    await choose(); await js("if (__fw.S.pickMode !== 'stockorigin') document.getElementById('origin-stock-pick').click(); true"); await wait(200);
    r = await pickRel([0.5, 0.5, 1]);
    console.log((r && r.kind === 'Kreismitte' && near(r.o, r.want) ? 'OK    ' : 'FEHLER ') + `Rundmaterial: Kreismitte oben eingerastet (${r && r.kind})`); if (!(r && r.kind === 'Kreismitte')) fails++;
    await shot('rp2_kreismitte');
    await check("__fw.api.originLabel() === 'Rohteil: Kreismitte'", 'Beschriftung „Rohteil: Kreismitte“ (auch im NC-Kopf und Einrichteblatt)');
    console.log(fails ? `${fails} FEHLER` : 'Nullpunkt am Rohteil: bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
