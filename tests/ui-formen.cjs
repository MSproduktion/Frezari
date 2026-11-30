// Bereichsformen in der Größe ändern (Nutzerwunsch 05.11.2026): Rechteck an der Ecke ziehen, Kreis am Rand, Polygon je
// Eckpunkt; Maße und Lage per Zahl (✎). Dazu Aufspannung 2: Rohteil „wie das 3D-Modell“ bzw. „neuer Quader“.
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const shot = async (name) => { await wait(300); fs.writeFileSync(path.join(OUT, name + '.png'), (await wc.capturePage()).toPNG()); console.log('Bild', name); };
  const idle = async (max = 400000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !!__fw.S.gridInfo')) return; await wait(250); } throw new Error('Zeitüberschreitung'); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; };
  const sh = (i) => `__fw.S.project.ops[0].boundary.shapes[${i}]`;
  // Punkt (Welt, Höhe der Formen) mit der linken Taste um dx/dy Pixel ziehen
  const dragPt = (wx, wy, dx, dy) => js(`(() => { const v = __fw.viewer, c = v._worldToPx(${wx}, ${wy}, v._ov.z), el = v.renderer.domElement;
    const ev = (t, x, y) => new PointerEvent(t, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, pointerId: 9 });
    el.dispatchEvent(ev('pointerdown', c[0], c[1])); el.dispatchEvent(ev('pointermove', c[0] + ${dx} / 2, c[1] + ${dy} / 2)); el.dispatchEvent(ev('pointermove', c[0] + ${dx}, c[1] + ${dy})); el.dispatchEvent(ev('pointerup', c[0] + ${dx}, c[1] + ${dy})); })()`);
  const setFld = (label, v) => js(`(() => { const f = [...document.querySelectorAll('#props .shedit .fld')].find(x => x.querySelector('label').textContent === '${label}'); const i = f.querySelector('input'); i.value = '${v}'; i.dispatchEvent(new Event('change')); })()`);
  try {
    win.setContentSize(1440, 900); await wait(1200);
    await js('__fw.api.loadHolePlate()'); await wait(1500); await idle();
    await js("__fw.api.addOp('adaptive')"); await wait(300);
    await js("__fw.S.tab = 'area'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[0].id })"); await wait(300);
    await js("[...document.querySelectorAll('#props button')].find(b => b.textContent.includes('Rechteck')).click()"); await wait(200);
    await js("__fw.viewer.modeCb.onShape({ type: 'rect', x0: -40, y0: -30, x1: -15, y1: 30 })"); await wait(300);
    await check("__fw.viewer._handles().filter(h => h.i === 0).length === 4", 'Rechteck: 4 Griffpunkte an den Ecken');
    // Ecke rechts hinten (x1, y1) nach rechts ziehen: nur x1 ändert sich, die gegenüberliegende Ecke bleibt
    const ver0 = await js('__fw.S.project.ops[0].ver');
    await dragPt(-15, 30, 50, 0); await wait(300);
    await check(`(() => { const s = ${sh(0)}; return s.x1 > -15 + 2 && Math.abs(s.x0 + 40) < 1e-6 && Math.abs(s.y0 + 30) < 1e-6 && Math.abs(s.y1 - 30) < 0.5 && __fw.S.project.ops[0].ver > ${ver0}; })()`, 'Ecke gezogen: Rechteck breiter, gegenüberliegende Ecke bleibt, Operation neu zu rechnen');
    await shot('fo1_rechteck_ecke');
    // Form mitten greifen = verschieben (wie bisher)
    const w0 = await js(`${sh(0)}.x1 - ${sh(0)}.x0`);
    await js(`(() => { const s = ${sh(0)}; window.__c = [(s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2]; })()`);
    const c = await js('window.__c');
    await dragPt(c[0], c[1], 0, 40); await wait(300);
    await check(`Math.abs((${sh(0)}.x1 - ${sh(0)}.x0) - ${w0}) < 1e-6 && (${sh(0)}.y0 + ${sh(0)}.y1) / 2 < ${c[1]} - 1`, 'in der Mitte gegriffen: verschoben, Größe bleibt');
    // Maße per Zahl
    await js("[...document.querySelectorAll('#props .shape button')].find(b => b.textContent === '✎').click()"); await wait(300);
    await check("[...document.querySelectorAll('#props .shedit .fld label')].map(l => l.textContent).join('|') === 'Mitte X|Mitte Y|Breite (X)|Länge (Y)'", '✎: Mitte X, Mitte Y, Breite, Länge');
    await setFld('Breite (X)', '30'); await wait(300);
    await setFld('Mitte X', '-20'); await wait(300);
    await setFld('Länge (Y)', '20'); await wait(300);
    await check(`(() => { const s = ${sh(0)}; return Math.abs(s.x1 - s.x0 - 30) < 1e-6 && Math.abs((s.x0 + s.x1) / 2 + 20) < 1e-6 && Math.abs(s.y1 - s.y0 - 20) < 1e-6; })()`, 'Rechteck per Zahl: 30 × 20 mm, Mitte X −20');
    await check("[...document.querySelectorAll('.vlabel')].some(d => /30 × 20 mm/.test(d.textContent))", 'Maße im Bild aktualisiert (30 × 20 mm)');
    await shot('fo2_rechteck_zahl');
    // Kreis: am Rand ziehen = Radius
    await js("[...document.querySelectorAll('#props button')].find(b => b.textContent.includes('Kreis')).click()"); await wait(200);
    await js("__fw.viewer.modeCb.onShape({ type: 'circle', cx: 20, cy: 0, r: 5 })"); await wait(300);
    await dragPt(25, 0, 40, 0); await wait(300);
    await check(`${sh(1)}.r > 6 && Math.abs(${sh(1)}.cx - 20) < 1e-6 && Math.abs(${sh(1)}.cy) < 1e-6`, 'Kreis: am Rand gezogen, größer, Mitte bleibt');
    await js(`(() => { const b = [...document.querySelectorAll('#props .shape')][1]; [...b.querySelectorAll('button')].find(x => x.textContent === '✎').click(); })()`); await wait(300);
    await setFld('Durchmesser', '12'); await wait(300);
    await check(`Math.abs(${sh(1)}.r - 6) < 1e-6`, 'Kreis per Zahl: Ø 12');
    // Polygon (Dreieck): jeden Eckpunkt einzeln
    await js(`(() => { const op = __fw.S.project.ops[0]; op.boundary.shapes.push({ type: 'poly', mode: 'include', pts: [[0, 10], [15, 10], [8, 25]] }); __fw.api.selectNode({ kind: 'op', id: op.id }); })()`); await wait(400);
    await check("__fw.viewer._handles().filter(h => h.i === 2).length === 3", 'Polygon: ein Griffpunkt je Eckpunkt');
    await dragPt(8, 25, 0, -40); await wait(300);
    await check(`(() => { const p = ${sh(2)}.pts; return p[2][1] > 26 && p[0][0] === 0 && p[0][1] === 10 && p[1][0] === 15 && p[1][1] === 10; })()`, 'Polygon: nur der gezogene Eckpunkt bewegt sich');
    await js(`(() => { const b = [...document.querySelectorAll('#props .shape')][2]; [...b.querySelectorAll('button')].find(x => x.textContent === '✎').click(); })()`); await wait(300);
    await setFld('Breite (X)', '30'); await wait(300);
    await check(`(() => { const p = ${sh(2)}.pts, xs = p.map(q => q[0]); return Math.abs(Math.max(...xs) - Math.min(...xs) - 30) < 1e-6; })()`, 'Polygon per Zahl gestreckt: 30 mm breit');
    await shot('fo3_kreis_polygon');
    // Modell-Umriss (viele Punkte): keine Griffe (zu viele)
    await check("!__fw.viewer._handles().some(h => __fw.S.project.ops[0].boundary.shapes[h.i].silhouette)", 'Modell-Umriss ohne Griffpunkte');

    // --- Aufspannung 2: Rohteil wählen
    await js("__fw.S.project.ops[0].boundary.shapes = []");
    await js("__fw.api.createSide2('x')"); await wait(1500); await idle();
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(400);
    const selSrc = "document.querySelector('#side-stock select')";
    await check(`!!${selSrc} && ${selSrc}.value === 'prev'`, 'Aufspannung 2: „Ausgangsmaterial“, Standard „nach den vorherigen Aufspannungen“');
    await js("__fw.api.addOp('adaptive')"); await wait(300);
    await js("Object.assign(__fw.S.project.ops[0], { stockRadial: 0, stockAxial: 0, finish: false }); __fw.S.project.ops[0].ver++;");
    await js('__fw.api.computeAll()'); await wait(500); await idle();
    const cutsPrev = await js("(() => { const m = __fw.S.results.get(__fw.S.project.ops[0].id).moves; let n = 0; for (let o = 0; o < m.length; o += 5) if (m[o] === 1) n++; return n; })()");
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(400);
    await js(`(() => { const s = ${selSrc}; s.value = 'model'; s.dispatchEvent(new Event('change')); })()`); await wait(800);
    await check("(() => { const st = __fw.api.stockBox(), mb = __fw.S.project.model.pos; let x0 = 1e9, x1 = -1e9, z1 = -1e9; for (let i = 0; i < mb.length; i += 3) { x0 = Math.min(x0, mb[i]); x1 = Math.max(x1, mb[i]); z1 = Math.max(z1, mb[i + 2]); } return Math.abs(st.xmin - x0) < 0.01 && Math.abs(st.xmax - x1) < 0.01 && Math.abs(st.zmax - z1) < 0.01; })()", '„wie das 3D-Modell“: Rohteil genau so groß wie das Modell');
    await check("[...document.querySelectorAll('#side-stock .fld label')].some(l => l.textContent === 'Zugabe auf das Modell')", 'Feld „Zugabe auf das Modell“');
    await check("__fw.api.opStatus(__fw.S.project.ops[0]) !== 'fertig'", 'Bahn muss neu gerechnet werden');
    await js('__fw.api.computeAll()'); await wait(500); await idle();
    const cutsModel = await js("(() => { const m = __fw.S.results.get(__fw.S.project.ops[0].id).moves; let n = 0; for (let o = 0; o < m.length; o += 5) if (m[o] === 1) n++; return n; })()");
    console.log(`  Schnittpunkte Adaptiv (Aufmaß 0): Material von Aufspannung 1 ${cutsPrev}, Rohteil = Modell ${cutsModel}`);
    if (cutsPrev > 100 && cutsModel < cutsPrev * 0.05) console.log('OK    Rohteil = Modell: nichts mehr zu schruppen'); else { console.log('FEHLER Rohteil = Modell: nichts mehr zu schruppen'); fails++; }
    await shot('fo4_seite2_modell');
    // neuer Quader
    await js(`(() => { const s = ${selSrc}; s.value = 'box'; s.dispatchEvent(new Event('change')); })()`); await wait(800);
    await js("(() => { const f = [...document.querySelectorAll('#side-stock .fld')].find(x => x.querySelector('label').textContent === 'Aufmaß oben'); const i = f.querySelector('input'); i.value = '3'; i.dispatchEvent(new Event('change')); })()"); await wait(800);
    await check("(() => { const st = __fw.api.stockBox(), mb = __fw.S.project.model.pos; let z1 = -1e9; for (let i = 2; i < mb.length; i += 3) z1 = Math.max(z1, mb[i]); return Math.abs(st.zmax - z1 - 3) < 0.01; })()", '„neuer Quader“: Aufmaß oben 3 mm');
    // Speichern/Laden behält die Wahl
    const file = path.join(OUT, 'formen-seite2.fwk');
    await js(`__fw.S.project.file = ${JSON.stringify(file)}; __fw.api.saveProject(false)`); await wait(1200);
    await js(`window.fw.openPath(${JSON.stringify(file)}).then(f => __fw.api.openFile(f))`); await wait(2500); await idle();
    await check("__fw.S.project.side === 1 && __fw.S.project.sides[1].stockSrc?.src === 'box' && +__fw.S.project.sides[1].stockSrc.offTop === 3", 'geladen: Aufspannung 2 mit neuem Quader');
    await js('__fw.api.switchSide(0)'); await wait(1500); await idle();
    await js('__fw.api.switchSide(1)'); await wait(1500); await idle();
    await check("(() => { const st = __fw.api.stockBox(), mb = __fw.S.project.model.pos; let z1 = -1e9; for (let i = 2; i < mb.length; i += 3) z1 = Math.max(z1, mb[i]); return Math.abs(st.zmax - z1 - 3) < 0.01; })()", 'nach Seitenwechsel: Quader bleibt');
    console.log(fails ? `${fails} FEHLER` : 'Formen-und-Rohteil-Test bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
