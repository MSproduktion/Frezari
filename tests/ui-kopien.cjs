// Mehrere gleiche Teile (Nutzerwunsch 05.11.2026): Werkzeugwege im Raster X × Y kopieren, Abstand zwischen den Rohteilen.
// Im Bild als Kopien, im NC-Code alle Teile (Operation für Operation bzw. Teil für Teil), zwischen den Teilen auf
// Sicherheitshöhe, Speichern/Laden.
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const shot = async (name) => { await wait(400); fs.writeFileSync(path.join(OUT, name + '.png'), (await wc.capturePage()).toPNG()); console.log('Bild', name); };
  const idle = async (max = 400000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !!__fw.S.gridInfo')) return; await wait(250); } throw new Error('Zeitüberschreitung'); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; };
  const fld = (label) => `[...document.querySelectorAll('#copies-grp .fld')].find(x => x.querySelector('label')?.textContent === '${label}')`;
  const setNum = (label, v) => js(`(() => { const i = ${fld(label)}.querySelector('input'); i.value = '${v}'; i.dispatchEvent(new Event('change')); })()`);
  // G-Code: X/Y-Bereich der Schnitte (G1) und Zahl der Werkzeugwechsel
  const ncStat = () => js(`(() => { const t = window.__fw.lastNc; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, x = 0, y = 0, g = 0, cuts = 0;
    for (const l of t.split('\\n')) { const s = l.replace(/\\(.*?\\)|;.*/g, ''); const mg = s.match(/G0*([0-3])(?!\\d)/); if (mg) g = +mg[1]; const mx = s.match(/X(-?[\\d.]+)/), my = s.match(/Y(-?[\\d.]+)/); if (mx) x = +mx[1]; if (my) y = +my[1];
      if ((mx || my) && g === 1) { cuts++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
    return { x0, x1, y0, y1, cuts, m6: (t.match(/M0?6\\b/g) || []).length }; })()`);
  try {
    win.setContentSize(1440, 900); await wait(1200);
    await js('__fw.api.loadHolePlate()'); await wait(1500); await idle();
    await js("__fw.api.addOp('adaptive')"); await wait(300);
    await js("Object.assign(__fw.S.project.ops[0], { finish: false }); __fw.S.project.ops[0].ver++"); await js('__fw.api.computeAll()'); await wait(300); await idle();
    await js("document.getElementById('tb-nc').click()"); await wait(1200);
    const one = await ncStat();
    await js("document.getElementById('modal').hidden = true");
    console.log('  ein Teil:', JSON.stringify(one));
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(400);
    await check("!!document.getElementById('copies-grp') && !" + fld('Anzahl in X'), 'Einrichtung: „Mehrere Teile (Kopien)“, aus');
    await js(`(() => { const c = ${fld('Mehrere gleiche Teile')}.querySelector('input'); c.checked = true; c.dispatchEvent(new Event('change')); })()`); await wait(400);
    await check(`${fld('Was wird kopiert')}.querySelector('select').value === 'model'`, 'neu: Standard „Nur das Modell“');
    await js(`(() => { const s = ${fld('Was wird kopiert')}.querySelector('select'); s.value = 'stock'; s.dispatchEvent(new Event('change')); })()`); await wait(400);   // hier: je Teil ein Rohteil
    await check("__fw.S.project.ops.every(o => __fw.api.opStatus(o) !== 'fertig')", '„Nur das Modell“ an und wieder aus: Bahnen neu rechnen (Einrichtung geändert)');
    await js('__fw.api.computeAll()'); await wait(300); await idle(); await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(400);
    await setNum('Anzahl in X', 3); await wait(300);
    await setNum('Anzahl in Y', 2); await wait(300);
    await setNum('Abstand zwischen den Teilen X', 4); await wait(300);
    await setNum('Abstand zwischen den Teilen Y', 6); await wait(300);
    const pitch = await js("(() => { const st = __fw.api.stockBox(); return [st.xmax - st.xmin + 4, st.ymax - st.ymin + 6]; })()");
    await check("__fw.S.project.copies.on && __fw.S.project.copies.nx === 3 && __fw.S.project.copies.ny === 2", 'Einstellung: 3 × 2, Abstand 4 / 6 mm');
    await check(`/6 \\(3 × 2\\)/.test(document.getElementById('copies-grp').textContent)`, 'Anzeige: 6 Teile (3 × 2), Versatz und Fläche');
    await wait(300);
    await check("__fw.viewer._copyGrp && __fw.viewer._copyGrp.children.length === 5", 'Bild: 5 Kopien neben dem Original');
    await check(`(() => { const g = __fw.viewer._copyGrp.children; const xs = g.map(c => c.position.x), ys = g.map(c => c.position.y); return Math.abs(Math.max(...xs) - 2 * ${pitch[0]}) < 1e-6 && Math.abs(Math.max(...ys) - ${pitch[1]}) < 1e-6; })()`, 'Kopien im Abstand Rohteil + Lücke');
    await js("__fw.viewer.setView?.('iso'); __fw.viewer.fit?.()"); await shot('ko1_kopien_bild');
    // NC: Operation für Operation
    await js("document.getElementById('tb-nc').click()"); await wait(1500);
    const six = await ncStat();
    console.log('  sechs Teile:', JSON.stringify(six));
    const okSpan = Math.abs((six.x1 - six.x0) - (one.x1 - one.x0) - 2 * pitch[0]) < 0.01 && Math.abs((six.y1 - six.y0) - (one.y1 - one.y0) - pitch[1]) < 0.01;
    if (okSpan && Math.abs(six.x0 - one.x0) < 0.01) console.log('OK    NC: Schnitte über 3 × 2 Teile, erstes Teil am Nullpunkt'); else { console.log('FEHLER NC: Schnitte über 3 × 2 Teile'); fails++; }
    if (six.cuts > 5.5 * one.cuts && six.m6 === one.m6) console.log('OK    NC: sechsmal so viele Schnitte, kein zusätzlicher Werkzeugwechsel'); else { console.log('FEHLER NC: Schnitte/Werkzeugwechsel'); fails++; }
    await check("/6 Teile \\(3 × 2\\)/.test(document.querySelector('#modal').textContent)", 'NC-Fenster: Hinweis „6 Teile (3 × 2)“');
    // zwischen den Teilen: hoch auf Sicherheitshöhe, dann hinüber (kein Schrägflug durchs Material). Lange Eilgänge auf
    // Schnitthöhe innerhalb eines Teils (frei geräumt) gibt es auch beim einzelnen Teil – gezählt wird nur, was dazukommt.
    const jumps = (lim) => js(`(() => { const t = window.__fw.lastNc.split('\\n'); let z = 0, x = 0, y = 0, bad = 0, g = 0;
      for (const l of t) { const s = l.replace(/\\(.*?\\)|;.*/g, ''); const mg = s.match(/G0*([0-3])(?!\\d)/); if (mg) g = +mg[1]; const mx = s.match(/X(-?[\\d.]+)/), my = s.match(/Y(-?[\\d.]+)/), mz = s.match(/Z(-?[\\d.]+)/);
        const nx = mx ? +mx[1] : x, ny = my ? +my[1] : y, nz = mz ? +mz[1] : z;
        if (g === 0 && Math.hypot(nx - x, ny - y) > ${lim} && Math.min(z, nz) < 0) bad++;
        x = nx; y = ny; z = nz; } return bad; })()`);
    const lim = Math.min(pitch[0], pitch[1]) * 0.8, bad6 = await jumps(lim);
    await js("document.getElementById('modal').hidden = true");
    await js(`(() => { const c = ${fld('Mehrere gleiche Teile')}.querySelector('input'); c.checked = false; c.dispatchEvent(new Event('change')); })()`); await wait(300);
    await js("document.getElementById('tb-nc').click()"); await wait(1500);
    const bad1 = await jumps(lim);
    await js("document.getElementById('modal').hidden = true");
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    await js(`(() => { const c = ${fld('Mehrere gleiche Teile')}.querySelector('input'); c.checked = true; c.dispatchEvent(new Event('change')); })()`); await wait(300);
    if (bad6 <= 6 * bad1) console.log(`OK    NC: zwischen den Teilen nur über dem Material (lange Eilgänge unter Z0: ${bad1} je Teil, ${bad6} bei 6 Teilen)`); else { console.log(`FEHLER NC: Sprünge zwischen den Teilen (${bad6} > 6 × ${bad1})`); fails++; }
    // Teil für Teil
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    await js(`(() => { const s = ${fld('Reihenfolge')}.querySelector('select'); s.value = 'part'; s.dispatchEvent(new Event('change')); })()`); await wait(300);
    await js("document.getElementById('tb-nc').click()"); await wait(1500);
    const pp = await ncStat();
    if (Math.abs(pp.cuts - six.cuts) < 10 && /Teil 6/.test(await js('window.__fw.lastNc'))) console.log('OK    Teil für Teil: gleiche Schnitte, Abschnitte „Teil 1 … 6“'); else { console.log('FEHLER Teil für Teil'); fails++; }
    await js("document.getElementById('modal').hidden = true");
    // Speichern / Laden
    const file = path.join(OUT, 'kopien.fwk');
    await js(`__fw.S.project.file = ${JSON.stringify(file)}; __fw.api.saveProject(false)`); await wait(1200);
    await js(`window.fw.openPath(${JSON.stringify(file)}).then(f => __fw.api.openFile(f))`); await wait(2500); await idle();
    await check("__fw.S.project.copies?.on && __fw.S.project.copies.nx === 3 && __fw.S.project.copies.order === 'part'", 'geladen: 3 × 2, Teil für Teil');
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(500);
    await check("__fw.viewer._copyGrp.children.length === 5", 'geladen: Kopien im Bild');
    // ausschalten
    await js(`(() => { const c = ${fld('Mehrere gleiche Teile')}.querySelector('input'); c.checked = false; c.dispatchEvent(new Event('change')); })()`); await wait(500);
    await check("__fw.viewer._copyGrp.children.length === 0", 'aus: keine Kopien');
    console.log(fails ? `${fails} FEHLER` : 'Kopien-Test bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
