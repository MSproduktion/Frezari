// Aufspannungen in beliebiger Lage: A1 fräst die Platte von oben (Rand ganz durch), A2 = vordere Seite nach oben
// (Rohteil starr mitgedreht, Material genau aus A1 abgeleitet), A3 aus A2 gewendet, auf dem Tisch um Z gedreht, eine
// angeklickte Fläche nach oben; Rechnen und Prüfen in A2, Löschen, Speichern/Laden, Wechseln ohne Neurechnen.
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  // fertig: nichts rechnet, und die neueste Einrichtung steht (Aufspannung k > 1: erst die vorherigen nachsimuliert)
  const idle = async (max = 300000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob && !!__fw.S.gridInfo')) { await js('__fw.S.workerReady'); return; } await wait(250); } throw new Error('Zeitüberschreitung'); };
  const shot = async (name) => { await wait(300); fs.writeFileSync(path.join(OUT, name + '.png'), (await wc.capturePage()).toPNG()); console.log('Bild', name); };
  let fails = 0;
  const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
  const box = () => js('JSON.stringify(__fw.api.stockBox())').then(JSON.parse);
  const dims = (b) => [b.xmax - b.xmin, b.ymax - b.ymin, b.zmax - b.zmin].map(v => +v.toFixed(2));
  const zTopModel = () => js('(() => { const P = __fw.S.project.model.pos; let z = -1e9; for (let i = 2; i < P.length; i += 3) z = Math.max(z, P[i]); return z; })()');
  const W = (q) => js(`__fw.api.modelToWorld(${JSON.stringify(q)})`);
  // Ausgangs-Rohteil der aktiven Aufspannung: Anteil frei (innerhalb des Rohteils) und Höhe an einem Punkt
  const start = (x, y) => js(`(() => { const s = __fw.S.startStock?.S, g = __fw.S.gridInfo, b = __fw.api.stockBox(); if (!s) return null; let neg = 0, all = 0; 
    for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) { const x = g.x0 + (i + 0.5) * g.h, y = g.y0 + (j + 0.5) * g.h; if (x < b.xmin + 0.3 || x > b.xmax - 0.3 || y < b.ymin + 0.3 || y > b.ymax - 0.3) continue; all++; if (s[j * g.nx + i] < -1e8) neg++; }
    const at = s[Math.floor((${y} - g.y0) / g.h) * g.nx + Math.floor((${x} - g.x0) / g.h)];
    return { free: neg / all, at }; })()`);
  try {
    win.setContentSize(1440, 900); await wait(1500);
    await js('__fw.api.loadHolePlate()'); await wait(1500);
    await js("__fw.S.project.stock.offBottom = 3; __fw.api.stockChanged()"); await wait(800); await idle();
    const b1 = await box();
    // A1: Adaptiv durch die ganze Platte (Rand ganz durch)
    await js(`(() => { __fw.api.addOp('adaptive'); const o = __fw.S.project.ops[0], t = __fw.S.library.find(t => t.type === 'flat' && Math.abs(t.diameter - 3.175) < 0.01); o.toolId = t.id; o.stepdown = 3; o.finish = false; o.bottomMode = 'stock'; o.ver++; })()`); await wait(300);
    await js('__fw.api.computeAll()'); await idle();
    ok(await js("__fw.api.opStatus(__fw.S.project.ops[0]) === 'fertig'"), 'A1 berechnet');
    const a1op = await js('__fw.S.project.ops[0].id');
    // A2: vordere Seite nach oben (Lage aus der Einrichtung)
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    await js("(() => { const f = [...document.querySelectorAll('#side-grp .fld')].find(f => /Neue Lage/.test(f.textContent)).querySelector('select'); f.value = 'xm90'; f.dispatchEvent(new Event('change')); document.getElementById('side2-create').click(); })()"); await wait(1500); await idle();
    ok(await js("__fw.S.project.sides.length === 2 && __fw.S.project.side === 1 && !!document.getElementById('side-1') && /A2/.test(document.getElementById('side-1').textContent)"), 'A2 angelegt und aktiv (Baum: A1, A2)');
    let zt = await zTopModel(), w = await W([30, 0, 5]);
    ok(Math.abs(w[2] - zt) < 0.01, `vordere Seite (Datei y 0) liegt oben (z ${w[2].toFixed(2)} = ${zt.toFixed(2)})`);
    const b2 = await box();
    ok(JSON.stringify(dims(b2)) === JSON.stringify([dims(b1)[0], dims(b1)[2], dims(b1)[1]]), `Rohteil starr mitgedreht: ${dims(b1).join('×')} → ${dims(b2).join('×')}`);
    let s2 = await start(w[0], w[1]);
    ok(s2 && s2.free > 0.05 && s2.at > zt - 0.05 && s2.at < zt + 0.8, `Ausgangs-Rohteil aus A1: Rand frei (${(100 * s2?.free).toFixed(1)} %), vorne Material bis zur Vorderseite + Aufmaß (${s2?.at?.toFixed(2)} bei Teil ${zt.toFixed(2)})`);
    ok(JSON.stringify(await js('__fw.api.fromPrev(1).prev.map(p => p.side)')) === '[0]', 'A2 rechnet vom Stand nach A1');
    await shot('auf1_vorne_oben');
    // A2: rechnen und prüfen
    await js(`(() => { __fw.api.addOp('adaptive'); const o = __fw.S.project.ops[0], t = __fw.S.library.find(t => t.type === 'flat' && Math.abs(t.diameter - 3.175) < 0.01); o.toolId = t.id; o.stepdown = 2; o.finish = false; o.bottomMode = 'stockTop'; o.bottomDepth = 4; o.ver++; })()`); await wait(300);
    await js('__fw.api.computeAll()'); await idle();
    ok(await js("__fw.api.opStatus(__fw.S.project.ops[0]) === 'fertig'"), 'A2 berechnet');
    await js('__fw.api.verifyAll()'); await wait(300); await idle();
    const v = await js('JSON.stringify({ g: __fw.S.verify?.gouge, e: (__fw.S.verify?.events || []).filter(e => e.type === "eilgang").length })');
    ok(JSON.parse(v).g === 0 && JSON.parse(v).e === 0, `A2 geprüft: keine Bauteilverletzung, kein Eilgang im Material (${v})`);
    const a2op = await js('__fw.S.project.ops[0].id');
    // A3: von A2 aus gewendet = hintere Seite oben; rechnet vom Stand nach A1 und A2
    await js("document.getElementById('side-add').click()"); await wait(1500); await idle();
    ok(await js("__fw.S.project.sides.length === 3 && __fw.S.project.side === 2"), 'A3 mit „+“ angelegt');
    zt = await zTopModel(); w = await W([30, 40, 5]);
    ok(Math.abs(w[2] - zt) < 0.01, `A3: hintere Seite (Datei y 40) liegt oben (z ${w[2].toFixed(2)})`);
    ok(JSON.stringify(await js('__fw.api.fromPrev(2).prev.map(p => p.side + ":" + p.chain.length)')) === '["0:1","1:1"]', 'A3 rechnet vom Stand nach A1 und A2');
    // auf dem Tisch um Z drehen: X und Y tauschen
    const b3 = await box();
    await js("document.querySelector('#side-grp [data-turn=z90]').click()"); await wait(1200); await idle();
    const b3z = await box();
    ok(Math.abs(dims(b3z)[0] - dims(b3)[1]) < 0.01 && Math.abs(dims(b3z)[1] - dims(b3)[0]) < 0.01, `Z 90°: Rohteil ${dims(b3).join('×')} → ${dims(b3z).join('×')}`);
    // Fläche nach oben: Oberseite der Platte (Datei z 10) anklicken
    await js("document.getElementById('side-faceup').click()"); await wait(200);
    // die Gruppe der Plattenoberseite über ihr Dreieck in Dateikoordinaten suchen
    const g = await js(`(() => { const m = __fw.S.project.model, O = m.orig, G = m.groups; for (let t = 0; t < G.length; t++) { const o = t * 9; if ([2, 5, 8].every(k => Math.abs(O[o + k] - 10) < 1e-4) && Math.abs(O[o] - 25) < 1) return { group: G[t], tri: t }; } return null; })()`);
    await js(`__fw.viewer.modeCb.onFace({ group: ${g.group}, tri: ${g.tri}, point: { x: 0, y: 0, z: 0 } })`); await wait(1500); await idle();
    zt = await zTopModel(); w = await W([25, 25, 10]);
    ok(Math.abs(w[2] - (zt - 8)) < 0.05 || Math.abs(w[2] - zt) < 0.01, `Fläche nach oben: Plattenoberseite zeigt nach oben (z ${w[2].toFixed(2)}, Teil bis ${zt.toFixed(2)}; der Zapfen steht 8 mm darüber)`);
    await shot('auf2_flaeche_oben');
    // A3 löschen
    await js("window.confirm = () => true; document.getElementById('side-del').click()"); await wait(1500); await idle();
    ok(await js("__fw.S.project.sides.length === 2 && __fw.S.project.side === 1"), 'A3 gelöscht, zurück in A2');
    // Wechseln: Bahnen bleiben gültig
    await js("document.getElementById('side-0').click()"); await wait(1000); await idle();
    ok(await js(`__fw.S.project.side === 0 && __fw.S.project.ops[0].id === '${a1op}' && __fw.api.opStatus(__fw.S.project.ops[0]) === 'fertig'`), 'A1: Bahn gültig');
    await js("document.getElementById('side-1').click()"); await wait(1000); await idle();
    ok(await js(`__fw.S.project.side === 1 && __fw.S.project.ops[0].id === '${a2op}' && __fw.api.opStatus(__fw.S.project.ops[0]) === 'fertig'`), 'A2: Bahn gültig');
    // Speichern/Laden
    const file = path.join(OUT, 'aufspannungen.fwk');
    await js(`__fw.S.project.file = ${JSON.stringify(file)}; __fw.api.saveProject(false)`); await wait(1500);
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    ok(saved.sides.length === 2 && Array.isArray(saved.sides[1].turn), 'gespeichert: zwei Aufspannungen, Lage als Drehung');
    await js(`window.fw.openPath(${JSON.stringify(file)}).then(f => __fw.api.openFile(f))`); await wait(2500); await idle();
    ok(await js(`__fw.S.project.side === 1 && __fw.api.opStatus(__fw.S.project.ops[0]) === 'fertig'`), 'geladen: A2 aktiv, Bahn gültig');
    zt = await zTopModel(); w = await W([30, 0, 5]);
    ok(Math.abs(w[2] - zt) < 0.01, 'geladen: vordere Seite oben');
    console.log(fails ? `${fails} FEHLER` : 'Aufspannungen: bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
