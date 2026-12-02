// Modell skalieren (Knopf an der Seite, Nutzerwunsch 02.12.2026): X, Y, Z einzeln oder mit Haken „Alle Achsen gleich“
// zusammen; X/Y/Z sind die Achsen im Bild (auch bei gedrehtem Modell), Zurücksetzen, Speichern/Laden, Rückgängig,
// Bahnen auf dem gestreckten Modell ohne Verletzung, nur in der ersten Aufspannung.
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const idle = async (max = 600000) => { const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob && !!__fw.S.gridInfo')) return; await wait(300); } throw new Error('Zeitüberschreitung'); };
  const shot = async (name) => { await wait(400); fs.writeFileSync(path.join(OUT, name + '.png'), (await wc.capturePage()).toPNG()); console.log('Bild', name); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; };
  const size = () => js('(() => { const P = __fw.S.project.model.pos; const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], P[i + k]); b[k + 3] = Math.max(b[k + 3], P[i + k]); } return [b[3] - b[0], b[4] - b[1], b[5] - b[2]]; })()');
  const setv = (ax, v) => js(`(() => { const i = document.getElementById('scale-${ax}'); i.value = '${v}'; i.dispatchEvent(new Event('change')); })()`);
  const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 0.01);
  try {
    win.setContentSize(1440, 900); await wait(1500);
    await js('__fw.api.loadHolePlate()'); await wait(1500); await idle();
    const s0 = await size();
    console.log('  Größe vorher', s0.map(v => v.toFixed(2)).join(' × '));
    await check("!!document.getElementById('nav-skalieren')", 'Knopf „Modell skalieren“ an der Seite');
    await js("document.getElementById('nav-skalieren').click()"); await wait(300);
    await check("!!document.getElementById('scalebox') && document.getElementById('scale-uni').checked && document.getElementById('scale-x').value === '100'", 'Fenster: X, Y, Z = 100 %, Haken „Alle Achsen gleich“ an');
    // Haken an: X 150 → alle drei
    await setv('x', '150'); await wait(800);
    let s = await size();
    await check(`${near(s, s0.map(v => v * 1.5))}`, `Alle Achsen gleich: X 150 % → alle ×1,5 (${s.map(v => v.toFixed(2)).join(' × ')})`);
    await js("document.getElementById('scale-reset').click()"); await wait(800);
    s = await size();
    await check(`${near(s, s0)}`, 'Zurücksetzen: wieder 100 %');
    // mm eingeben mit Haken: alle im gleichen Verhältnis (wie im Slicer mit Schloss)
    await setv('xmm', '120'); await wait(800);
    s = await size();
    await check(`${near(s, s0.map(v => v * 2))} && document.getElementById('scale-z').value === '200'`, `mm eingeben mit Haken: X 120 mm → alle ×2 (${s.map(v => v.toFixed(2)).join(' × ')})`);
    await js("document.getElementById('scale-reset').click()"); await wait(800);
    // Haken aus: nur Y 50 %, dann Z 200 %
    await js("(() => { const c = document.getElementById('scale-uni'); c.checked = false; c.dispatchEvent(new Event('change')); })()"); await wait(300);
    await setv('y', '50'); await wait(800); await setv('z', '200'); await wait(800);
    s = await size();
    await check(`${near(s, [s0[0], s0[1] * 0.5, s0[2] * 2])}`, `einzeln: Y 50 %, Z 200 %, X bleibt (${s.map(v => v.toFixed(2)).join(' × ')})`);
    await check("document.getElementById('scale-y').value === '50' && document.getElementById('scale-ymm').value === '20' && document.getElementById('scale-zmm').value === '36'", 'Fenster zeigt neue Werte und Größe in mm');
    // Größe in mm eingeben (wie im Slicer): ohne Haken nur diese Achse, mit Haken alle im gleichen Verhältnis
    await setv('xmm', '75'); await wait(800);
    s = await size();
    await check(`${near(s, [75, s0[1] * 0.5, s0[2] * 2])} && document.getElementById('scale-x').value === '125'`, `mm eingeben ohne Haken: X 75 mm (= 125 %), Y und Z bleiben (${s.map(v => v.toFixed(2)).join(' × ')})`);
    // zurück auf X 100 %, Z erst 100 % dann 200 % (letzte Änderung = Z, für Rückgängig unten)
    await setv('x', '100'); await wait(600); await setv('z', '100'); await wait(600); await setv('z', '200'); await wait(800);
    s = await size();
    await check(`${near(s, [s0[0], s0[1] * 0.5, s0[2] * 2])}`, 'wieder Y 50 %, Z 200 %');
    await shot('sk1_skalieren');
    // Bahnen auf dem gestreckten Modell: berechnen und prüfen
    await js("__fw.api.addOp('adaptive')"); await wait(300); await js('__fw.api.computeAll()'); await idle();
    await js('__fw.api.verifyAll()'); await idle();
    await check('__fw.S.verify.gouge === 0 && !__fw.S.verify.events.some(e => e.type === "eilgang" || e.type === "schaft")', 'Adaptiv auf dem gestreckten Modell: keine Verletzung, kein Eilgang im Material');
    // Rückgängig: Strecken zurück
    await js('__fw.api.undo()'); await wait(800);   // Operation weg
    await js('__fw.api.undo()'); await wait(1200);  // Z zurück
    s = await size();
    await check(`${near(s, [s0[0], s0[1] * 0.5, s0[2]])}`, `Rückgängig: Z wieder 100 % (${s.map(v => v.toFixed(2)).join(' × ')})`);
    await js('__fw.api.redo()'); await wait(1200);
    s = await size();
    await check(`${near(s, [s0[0], s0[1] * 0.5, s0[2] * 2])}`, 'Wiederholen: Z wieder 200 %');
    // Speichern und Laden
    const file = path.join(OUT, 'skalieren.fwk');
    await js(`__fw.S.project.file = ${JSON.stringify(file)}; __fw.api.saveProject(false)`); await wait(1200);
    await js(`window.fw.openPath(${JSON.stringify(file)}).then(f => __fw.api.openFile(f))`); await wait(2500); await idle();
    s = await size();
    await check(`${near(s, [s0[0], s0[1] * 0.5, s0[2] * 2])} && JSON.stringify(__fw.S.project.model.stretch) === '[1,0.5,2]'`, 'geladen: gleiche Streckung');
    // gedreht um Z 90°: X im Bild = Y der Datei
    await js("__fw.api.setModelRot([0, 0, 90])"); await wait(1200);
    const r0 = await size();
    await js("document.getElementById('nav-skalieren').classList.contains('on') || document.getElementById('nav-skalieren').click()"); await wait(300);
    await js("(() => { const c = document.getElementById('scale-uni'); if (c.checked) { c.checked = false; c.dispatchEvent(new Event('change')); } })()"); await wait(300);
    await setv('x', '80'); await wait(1000);
    const r1 = await size();
    console.log('  gedreht: vorher', r0.map(v => v.toFixed(2)).join(' × '), '→', r1.map(v => v.toFixed(2)).join(' × '));
    await check(`${Math.abs(r1[0] - r0[0] * 0.8 / 0.5) < 0.02 && Math.abs(r1[1] - r0[1]) < 0.01 && Math.abs(r1[2] - r0[2]) < 0.01}`, 'gedrehtes Modell: X im Bild wird gestreckt (nicht X der Datei)');
    // in Aufspannung 2 nicht (gilt für alle Aufspannungen)
    await js("__fw.api.addOp('face')"); await wait(300);
    await js("__fw.api.createSide2()"); await wait(1500); await idle();
    await check("!document.getElementById('scalebox')", 'Aufspannung 2: Fenster geschlossen');
    await js("document.getElementById('nav-skalieren').click()"); await wait(300);
    await check("!document.getElementById('scalebox')", 'Aufspannung 2: Skalieren nur in der ersten Aufspannung (Hinweis)');
    console.log(fails ? `${fails} FEHLER` : 'Skalieren-Test bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
