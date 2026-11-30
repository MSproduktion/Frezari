// Nullpunkt (9 Punkte, oben/unten, Abstand von der Kante, am Modell angetippt) und Seite 2 (Teil gewendet):
// Rohteil und Modell gemeinsam gedreht, Seite 2 rechnet vom Rohteil nach Seite 1, Speichern/Laden, NC je Seite.
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const shot = async (name) => { await wait(300); const img = await wc.capturePage(); fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG()); console.log('Bild', name); };
  const idle = async (max = 400000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob && !!__fw.S.gridInfo')) return; await wait(250); } throw new Error('Zeitüberschreitung'); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; };
  const near = (a, b, t = 0.01) => `Math.abs((${a}) - (${b})) <= ${t}`;
  try {
    win.setContentSize(1440, 900); await wait(1200);
    await js('__fw.api.loadHolePlate()'); await wait(1500);
    // 3 mm Material unter dem Teil: das bleibt für Seite 2
    await js("__fw.S.project.stock.offBottom = 3; __fw.api.stockChanged()"); await wait(800);
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    // --- Nullpunkt am Rohteil: 9 Punkte, Z oben/unten, Abstand von der Kante
    await check("!!document.querySelector('#origin-grp .ogrid') && document.querySelectorAll('#origin-grp .ogrid .ogp').length === 9", 'Nullpunkt: 3 × 3 Punkte im Rohteil-Panel');
    await js("document.querySelector('#origin-grp .ogp[data-a=br]').click()"); await wait(200);
    await js("(() => { const s = [...document.querySelectorAll('#origin-grp .fld')].find(f => f.textContent.startsWith('Z0 an der')).querySelector('select'); s.value = 'bottom'; s.dispatchEvent(new Event('change')); })()"); await wait(200);
    const setNum = (start, v) => js(`(() => { const i = [...document.querySelectorAll('#origin-grp .fld')].find(f => f.querySelector('label')?.textContent.startsWith(${JSON.stringify(start)})).querySelector('input'); i.value = '${v}'; i.dispatchEvent(new Event('change')); })()`);
    await setNum('X: Abstand von rechts', 10); await wait(150);
    await setNum('Y: Abstand von hinten', 4); await wait(150);
    await setNum('Z: Abstand über der Unterseite', 1); await wait(150);
    await check(`(() => { const o = __fw.api.originPoint(); const box = document.querySelector('#origin-grp .note').textContent; return /hinten rechts/.test(box) && /Unterseite|unten/.test(box); })()`, 'Beschriftung: Rohteil unten – hinten rechts');
    await check(`(() => { const n = document.querySelector('#origin-grp .note').textContent; const m = n.match(/X ([\\d,.-]+) · Y ([\\d,.-]+) · Z ([\\d,.-]+)/); const v = m.slice(1).map(s => +s.replace(',', '.')); const b = __fw.api.stockBox(), o = __fw.api.originPoint();
      return Math.abs(v[0] - (b.xmax - b.xmin - 10)) < 0.02 && Math.abs(v[1] - (b.ymax - b.ymin - 4)) < 0.02 && Math.abs(v[2] - (b.zmin - b.zmax + 1)) < 0.02 && Math.abs(o[0] - (b.xmax - 10)) < 1e-6 && Math.abs(o[2] - (b.zmin + 1)) < 1e-6; })()`, 'Lage stimmt: 10 mm von rechts, 4 mm von hinten, 1 mm über der Unterseite');
    await shot('90_nullpunkt_rohteil');
    // --- Nullpunkt am Modell: Bohrung antippen (Kreismitte), bleibt beim Drehen am selben Modellpunkt
    await js(`(() => { const s = [...document.querySelectorAll('#origin-grp .fld')].find(f => f.textContent.startsWith('Nullpunkt am')).querySelector('select'); s.value = 'pick'; s.dispatchEvent(new Event('change')); })()`); await wait(300);
    await check("__fw.S.pickMode === 'origin' && document.getElementById('hint').classList.contains('on')", 'Antippen: Auswahlmodus aktiv');
    // Bohrung Ø6,8 bei (30|20) der Lochplatte; Maschinenkoordinaten über das Modell
    await js(`(() => { const w = __fw.api.modelToWorld([30, 20, 6]); __fw.viewer.modeCb.onPick({ p: { x: w[0], y: w[1], z: w[2] }, kind: 'Kreismitte', circle: { cx: w[0], cy: w[1], r: 3.4, zmax: __fw.api.modelToWorld([30, 20, 10])[2] } }); })()`); await wait(300);
    await check(`(() => { const p = __fw.S.project; return p.origin === 'pick' && p.originPick.kind === 'Kreismitte' && ${near('p.originPick.p[0]', 30, 1e-6)} && ${near('p.originPick.p[1]', 20, 1e-6)} && ${near('p.originPick.p[2]', 10, 1e-6)}; })()`, 'Kreismitte der Bohrung als Nullpunkt (obere Kante, Dateikoordinaten 30|20|10)');
    await check(`(() => { const o = __fw.api.originPoint(), w = __fw.api.modelToWorld([30, 20, 10]); return ${near('o[0]', 'w[0]')} && ${near('o[1]', 'w[1]')} && ${near('o[2]', 'w[2]')}; })()`, 'Nullpunkt liegt auf der Bohrungsmitte');
    await check("/Ø 6,8/.test(document.querySelector('#origin-grp').textContent)", 'Panel zeigt Kreismitte Ø 6,8');
    await js("__fw.api.setModelRot([0, 0, 90])"); await wait(800);
    await check(`(() => { const o = __fw.api.originPoint(), w = __fw.api.modelToWorld([30, 20, 10]); return ${near('o[0]', 'w[0]')} && ${near('o[1]', 'w[1]')}; })()`, 'Modell um 90° gedreht: Nullpunkt bleibt auf der Bohrung');
    await js("__fw.api.setModelRot([0, 0, 0])"); await wait(800);
    await js(`(() => { const s = [...document.querySelectorAll('#origin-grp .fld')].find(f => f.textContent.startsWith('Z0')).querySelector('select'); s.value = 'top'; s.dispatchEvent(new Event('change')); })()`); await wait(200);
    await check(`(() => { const o = __fw.api.originPoint(), w = __fw.api.modelToWorld([30, 20, 10]); return Math.abs(o[2] - __fw.api.stockBox().zmax) < 1e-6 && ${near('o[0]', 'w[0]')}; })()`, 'X/Y an der Bohrung, Z0 an der Oberseite des Rohteils');
    await shot('91_nullpunkt_bohrung');
    // Datei-Nullpunkt
    await js(`(() => { const s = [...document.querySelectorAll('#origin-grp .fld')].find(f => f.textContent.startsWith('Nullpunkt am')).querySelector('select'); s.value = 'file'; s.dispatchEvent(new Event('change')); })()`); await wait(200);
    await check(`(() => { const o = __fw.api.originPoint(), w = __fw.api.modelToWorld([0, 0, 0]); return ${near('o[0]', 'w[0]')} && ${near('o[1]', 'w[1]')} && ${near('o[2]', 'w[2]')}; })()`, 'Nullpunkt der 3D-Datei');
    await js(`(() => { const s = [...document.querySelectorAll('#origin-grp .fld')].find(f => f.textContent.startsWith('Nullpunkt am')).querySelector('select'); s.value = 'stock'; s.dispatchEvent(new Event('change')); })()`); await wait(200);
    // --- Seite 1: Adaptiv mit Ø3,175 durch die Platte
    await js(`(() => { __fw.api.addOp('adaptive'); const o = __fw.S.project.ops[0], t = __fw.S.library.find(t => t.type === 'flat' && Math.abs(t.diameter - 3.175) < 0.01); o.toolId = t.id; o.stepdown = 3; o.finish = false; o.bottomMode = 'stock'; o.ver++; })()`); await wait(300);
    await js('__fw.api.computeAll()'); await idle();
    await check("__fw.api.opStatus(__fw.S.project.ops[0]) === 'fertig'", 'Seite 1 berechnet (bis zur Rohteil-Unterseite: Rand und Bohrungen ganz durch)');
    await js('window.__side1Id = __fw.S.project.ops[0].id; window.__box1 = (() => { const m = __fw.S.project.model, b = __fw.api.stockBox(); return { rot: [...m.rot], dims: [b.xmax - b.xmin, b.ymax - b.ymin, b.zmax - b.zmin], gapF: __fw.api.stockBox().ymin }; })()');
    // --- Seite 2 anlegen
    await check("!!document.getElementById('side2-btn')", 'Knopf „⇅ Seite 2“ im Baum');
    await js("document.getElementById('side2-btn').click()"); await wait(800); await idle();
    await check("__fw.S.project.sides && __fw.S.project.side === 1 && __fw.S.project.ops.length === 0 && !!document.querySelector('.sidesel')", 'Seite 2 angelegt und aktiv, eigene (leere) Operationsliste');
    await check("Math.abs(Math.abs(__fw.S.project.model.rot[0]) - 180) < 1e-6 || Math.abs(Math.abs(__fw.S.project.model.rot[1]) - 180) < 1e-6 || Math.abs(Math.abs(__fw.S.project.model.rot[2]) - 180) < 1e-6", 'Modell um 180° gewendet');
    // Bohrung (30|20) liegt nach dem Wenden um X gespiegelt in Y, Boss (48|20) oben -> unten
    await check(`(() => { const w = __fw.api.modelToWorld([48, 20, 18]); const m = __fw.S.project.model; return Math.abs(w[2] - 0) < 0.01; })()`, 'Zapfen-Oberseite liegt jetzt unten (Z 0)');
    await check(`(() => { const b = __fw.api.stockBox(), d = window.__box1.dims; return Math.abs(b.xmax - b.xmin - d[0]) < 0.01 && Math.abs(b.ymax - b.ymin - d[1]) < 0.01 && Math.abs(b.zmax - b.zmin - d[2]) < 0.01; })()`, 'Rohteil gleich groß wie auf Seite 1');
    await check(`(() => { const b = __fw.api.stockBox(), lo = __fw.api.modelToWorld([0, 0, 0]), hi = __fw.api.modelToWorld([60, 40, 0]); return Math.abs(Math.min(lo[0], hi[0]) - b.xmin - 2) < 0.01 && Math.abs(b.zmax - Math.max(lo[2], hi[2]) - 3) < 0.01; })()`, 'Gleicher Versatz: Modell 2 mm von der linken Kante, die 3 mm von unten liegen jetzt oben');
    { const t = Date.now(); while (Date.now() - t < 120000 * (+process.env.FW_TEST_SLOW || 1) && !await js('!!__fw.S.startStock')) await wait(250); } // Ausgangs-Rohteil kommt nach dem Einrichten
    await check(`!!__fw.S.startStock && (() => { const s = __fw.S.startStock.S, g = __fw.S.gridInfo, b = __fw.api.stockBox(); let neg = 0, all = 0;
      for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) { const x = g.x0 + (i + 0.5) * g.h, y = g.y0 + (j + 0.5) * g.h; if (x < b.xmin + 0.2 || x > b.xmax - 0.2 || y < b.ymin + 0.2 || y > b.ymax - 0.2) continue; all++; if (s[j * g.nx + i] < -1e8) neg++; }
      window.__negFrac = neg / all; return neg / all > 0.05; })()`, 'Ausgangs-Rohteil von Seite 2: was Seite 1 ganz durchgefräst hat (Rand, Bohrungen), ist frei');
    console.log('  frei im Rohteil:', await js('(100 * window.__negFrac).toFixed(1) + " %"'));
    await shot('92_seite2');
    // Seite 2: Adaptiv, berechnen
    await js(`(() => { __fw.api.addOp('adaptive'); const o = __fw.S.project.ops[0], t = __fw.S.library.find(t => t.type === 'flat' && Math.abs(t.diameter - 3.175) < 0.01); o.toolId = t.id; o.stepdown = 3; o.finish = false; o.ver++; })()`); await wait(300);
    await js('__fw.api.computeAll()'); await idle();
    console.log('  Hinweise Seite 2:', await js("JSON.stringify(__fw.S.results.get(__fw.S.project.ops[0].id).warnings)"));
    await check("__fw.api.opStatus(__fw.S.project.ops[0]) === 'fertig' && __fw.S.results.get(__fw.S.project.ops[0].id).stats.timeMin > 0.5", 'Seite 2 berechnet (räumt die 3 mm ab)');
    // Seite 2 ohne Seite 1 (alles noch Rohmaterial) braucht länger: Bohrungen und Rand sind dann noch voll
    await js("window.__t2 = __fw.S.results.get(__fw.S.project.ops[0].id).stats.timeMin");
    await js('window.__side2Id = __fw.S.project.ops[0].id');
    // Simulation und Prüfung auf Seite 2: keine Bauteilverletzung, kein Eilgang im Material
    await js('__fw.api.verifyAll()'); await idle();
    await check("__fw.S.verify && __fw.S.verify.gouge === 0 && !__fw.S.verify.events.some(e => e.type === 'eilgang')", 'Seite 2 geprüft: keine Bauteilverletzung, kein Eilgang im Material');
    // zurück zu Seite 1: Bahnen gelten weiter
    await js("document.getElementById('side-0').click()"); await wait(800); await idle();
    await check("__fw.S.project.side === 0 && __fw.S.project.ops[0].id === window.__side1Id && __fw.api.opStatus(__fw.S.project.ops[0]) === 'fertig'", 'Seite 1: Operation wieder da und weiter berechnet');
    await check("JSON.stringify(__fw.S.project.model.rot) === JSON.stringify(window.__box1.rot)", 'Seite 1: Modell-Lage wie vorher');
    await js("document.getElementById('side-1').click()"); await wait(800); await idle();
    await check("__fw.S.project.side === 1 && __fw.api.opStatus(__fw.S.project.ops[0]) === 'fertig'", 'Seite 2: Bahnen gelten weiter (Seite 1 unverändert)');
    // Seite 1 ändern -> Seite 2 veraltet
    await js("document.getElementById('side-0').click()"); await wait(800); await idle();
    await js("(() => { const o = __fw.S.project.ops[0]; o.stepdown = 2.5; o.ver++; })()"); await js('__fw.api.computeAll()'); await idle();
    await js("document.getElementById('side-1').click()"); await wait(800); await idle();
    await check("__fw.api.opStatus(__fw.S.project.ops[0]) === 'veraltet'", 'Seite 1 geändert: Seite 2 ist veraltet');
    await js('__fw.api.computeAll()'); await idle();
    // NC-Ausgabe je Seite
    // NC-Fenster: rechnet vorher ggf. noch nach – warten, bis es offen ist (statt fester Zeit)
    await js("document.getElementById('tb-nc').click()"); for (let i = 0; i < 300 && !(await js("!document.getElementById('modal').hidden && !!window.__fw.lastNc && !__fw.S.computing && !__fw.S.queue.length")); i++) await wait(100); await wait(300);
    await check("/Aufspannung 2/.test(document.querySelector('#modalbox').textContent) && /Aufspannung 2/.test(window.__fw.lastNc || '')", 'NC-Ausgabe: Programm für Aufspannung 2 (Name und Hinweis)');
    await js("document.getElementById('modal').hidden = true");
    // Speichern und Laden
    const file = path.join(OUT, 'seiten-test.fwk');
    await js(`__fw.S.project.file = ${JSON.stringify(file)}; __fw.api.saveProject(false)`); await wait(800);
    await js(`window.fw.openPath(${JSON.stringify(file)}).then(f => __fw.api.openFile(f))`); await wait(2500); await idle();
    await check("__fw.S.project.sides && __fw.S.project.side === 1 && __fw.S.project.ops[0].id === window.__side2Id && __fw.api.opStatus(__fw.S.project.ops[0]) === 'fertig'", 'Geladen: Seite 2 aktiv, Bahnen gültig');
    await js("document.getElementById('side-0').click()"); await wait(800); await idle();
    await check("__fw.S.project.side === 0 && __fw.S.project.ops[0].id === window.__side1Id && __fw.api.opStatus(__fw.S.project.ops[0]) === 'fertig'", 'Geladen: Seite 1 mit gültigen Bahnen');
    await check(`(() => { const box = document.querySelector('#origin-grp .note').textContent; return /oben – vorne links/.test(box); })()`, 'Geladen: Nullpunkt von Seite 1 erhalten');
    // Seite 1 ausschalten: Seite 2 startet vom vollen Rohteil und braucht länger
    await js("(() => { const o = __fw.S.project.ops[0]; o.enabled = false; })()");
    await js("document.getElementById('side-1').click()"); await wait(800); await idle();
    await check("__fw.api.opStatus(__fw.S.project.ops[0]) === 'veraltet'", 'Seite 1 ausgeschaltet: Seite 2 veraltet');
    await js('__fw.api.computeAll()'); await idle();
    const t = await js("[window.__t2, __fw.S.results.get(__fw.S.project.ops[0].id).stats.timeMin]");
    await check(`${t[1]} > ${t[0]} * 1.05`, `Seite 2 rechnet mit dem Rest nach Seite 1: ${t[0].toFixed(2)} min statt ${t[1].toFixed(2)} min vom vollen Rohteil`);
    console.log(fails ? `${fails} FEHLER` : 'Seiten-Test bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
