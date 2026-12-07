// Mehrere Teile – nur das Modell kopiert (Nutzerwunsch 30.11.2026): alle Teile in EINEM Rohteil. Pfeile im Bild ziehen
// (Teile verteilen sich gleichmäßig, aus einem Teil wird ein zweites herausgezogen), „Gleichmäßig verteilen“,
// „Rohteil füllen“, Bahnen über alle Teile (kein Nachbarteil angefräst), Prüfung, Bohrungen für alle Teile,
// Warnung außerhalb des Rohteils, Rückgängig, Speichern/Laden, Umschalten auf „Modell mit Rohteil“.
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const shot = async (name) => { await wait(400); fs.writeFileSync(path.join(OUT, name + '.png'), (await wc.capturePage()).toPNG()); console.log('Bild', name); };
  const idle = async (max = 600000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob && !!__fw.S.gridInfo')) return; await wait(250); } throw new Error('Zeitüberschreitung'); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; };
  const fld = (label) => `[...document.querySelectorAll('#copies-grp .fld')].find(x => x.querySelector('label')?.textContent === '${label}')`;
  const setNum = (label, v) => js(`(() => { const i = ${fld(label)}.querySelector('input'); i.value = '${v}'; i.dispatchEvent(new Event('change')); })()`);
  const setSel = (label, v) => js(`(() => { const s = ${fld(label)}.querySelector('select'); s.value = '${v}'; s.dispatchEvent(new Event('change')); })()`);
  const setup = () => js("__fw.api.selectNode({ kind: 'setup' })");
  try {
    win.setContentSize(1440, 900); await wait(1200);
    await js('__fw.api.loadHolePlate()'); await wait(1500); await idle();
    // großes Rohteil 200 × 150, Lochplatte (60 × 40) 5 mm vom linken und vorderen Rand
    await js("Object.assign(__fw.S.project.stock, { mode: 'fixed', sizeX: 200, sizeY: 150, sizeZ: 20, offTop: 1, dx: 65, dy: 50 }); __fw.api.stockChanged()"); await wait(500); await idle();
    await check("(() => { const st = __fw.api.stockBox(), mb = __fw.S.project.model.box; return Math.abs(mb.xmin - st.xmin - 5) < 1e-6 && Math.abs(mb.ymin - st.ymin - 5) < 1e-6; })()", 'Rohteil 200 × 150, Teil 5 mm vom Rand');
    await js("__fw.api.addOp('adaptive')"); await wait(300);
    await js("Object.assign(__fw.S.project.ops[0], { finish: false }); __fw.S.project.ops[0].ver++");
    await js("__fw.api.addOp('drill')"); await wait(300);
    await js('__fw.api.computeAll()'); await wait(300); await idle();
    // Bohrpunkte (verschiedene XY der Bohrbewegungen) und Schnitte im Feld des späteren 4. Teils (Versatz 70 | 48)
    const drillPts = () => js(`(() => { const m = __fw.S.results.get(__fw.S.project.ops[1].id).moves, s = new Set(); for (let o = 0; o < m.length; o += 5) if (m[o] !== 0) s.add(Math.round(m[o + 1]) + '|' + Math.round(m[o + 2])); return s.size; })()`);
    const inPart = (dx, dy) => js(`(() => { const r = __fw.S.results.get(__fw.S.project.ops[0].id), m = r.moves, mb = __fw.S.project.model.box, R = __fw.api.getTool(__fw.S.project.ops[0].toolId).diameter / 2 + 0.3, top = mb.zmin + 10 - 0.05;
      const holes = [[12, 10], [12, 30], [30, 20]].map(([x, y]) => __fw.api.modelToWorld([x, y, 10])); let n = 0;
      for (let o = 0; o < m.length; o += 5) { if (m[o] === 0 || m[o + 3] >= top) continue; const x = m[o + 1] - ${dx}, y = m[o + 2] - ${dy};
        if (x < mb.xmin + R || x > mb.xmax - R || y < mb.ymin + R || y > mb.ymax - R) continue; if (holes.some(hh => Math.hypot(x - hh[0], y - hh[1]) < 4.5)) continue; n++; }
      return n; })()`);
    const d1 = await drillPts(), c1 = await inPart(70, 48);
    console.log(`  ein Teil: ${d1} Bohrpunkte, ${c1} Schnitte im Feld des 4. Teils`);
    await check(`${d1} >= 2 && ${c1} > 0`, 'ein Teil: Bohrungen gebohrt, Rohteil daneben ausgeräumt');
    // Einschalten: Standard „Nur das Modell“
    await setup(); await wait(400);
    await js(`(() => { const c = ${fld('Mehrere gleiche Teile')}.querySelector('input'); c.checked = true; c.dispatchEvent(new Event('change')); })()`); await wait(400);
    await check(`${fld('Was wird kopiert')}.querySelector('select').value === 'model' && __fw.S.project.copies.mode === 'model'`, 'Standard: „Nur das Modell (alle Teile in einem Rohteil)“');
    await check(`!!document.getElementById('copies-drag') && !!document.getElementById('copies-even') && !!document.getElementById('copies-fill') && !${fld('Reihenfolge')}`, 'Knöpfe „Im Bild ziehen“, „Gleichmäßig verteilen“, „Rohteil füllen“, keine Reihenfolge');
    await setNum('Anzahl in X', 2); await wait(300);
    await setNum('Anzahl in Y', 2); await wait(300);
    await setNum('Abstand zwischen den Teilen X', 10); await wait(300);
    await setNum('Abstand zwischen den Teilen Y', 8); await wait(300);
    await check(`/4 \\(2 × 2\\)/.test(document.getElementById('copies-grp').textContent) && /X 70 · Y 48 mm/.test(document.getElementById('copies-grp').textContent)`, 'Anzeige: 4 Teile (2 × 2), Versatz X 70 · Y 48 mm');
    await check("(() => { const g = __fw.viewer._copyGrp.children; return g.length === 3 && g.every(c => c.children.length === 1) && Math.max(...g.map(c => c.position.x)) === 70 && Math.max(...g.map(c => c.position.y)) === 48; })()", 'Bild: 3 Kopien, nur das Modell (kein Rohteil, keine Bahnen)');
    await check("__fw.S.project.ops.every(o => __fw.api.opStatus(o) !== 'fertig')", 'Bahnen veraltet (rechnen für alle Teile neu)');
    await check("!document.getElementById('copies-out')", 'alle Teile im Rohteil: keine Warnung');
    await js('__fw.api.computeAll()'); await wait(300); await idle();
    const d4 = await drillPts(), c4 = await inPart(70, 48);
    console.log(`  vier Teile: ${d4} Bohrpunkte, ${c4} Schnitte im Feld des 4. Teils`);
    await check(`${d4} === 4 * ${d1}`, 'Bohren: Bohrungen an allen 4 Teilen');
    await check(`${c4} === 0`, 'Ausräumen: 4. Teil bleibt stehen (keine Schnitte unter seiner Oberseite)');
    await js('__fw.api.verifyAll()'); await idle();
    await check("__fw.S.verify && __fw.S.verify.gouge === 0 && !__fw.S.verify.events.some(e => e.type === 'eilgang')", 'Prüfung über alle Teile: keine Bauteilverletzung, kein Eilgang im Material');
    await js("__fw.viewer.setView?.('iso')"); await shot('km1_vier_teile');
    // NC: keine kopierten Bahnen (gelten schon für alle Teile)
    await js("document.getElementById('tb-nc').click()"); await wait(1500);
    await check("!/Mehrere Teile:/.test(document.querySelector('#modal').textContent)", 'NC: Bahnen nicht noch einmal kopiert');
    await js("document.getElementById('modal').hidden = true");
    // Pfeile im Bild
    await setup(); await wait(300);
    await js("document.getElementById('copies-drag').click()"); await wait(300);
    await check("__fw.viewer.gizmoActive && __fw.S.gizmoKind === 'copies' && __fw.viewer.tc.showZ === false && document.getElementById('copies-drag').classList.contains('on') && !document.getElementById('nav-rohteil')?.classList.contains('on')", 'Im Bild ziehen: Pfeile X/Y (ohne Z), Knopf an');
    await check("(() => { const P = __fw.viewer.tcObj.position, mb = __fw.S.project.model.box; return Math.abs(P.x - ((mb.xmin + mb.xmax) / 2 + 70)) < 1e-6 && Math.abs(P.y - ((mb.ymin + mb.ymax) / 2 + 48)) < 1e-6; })()", 'Pfeile sitzen am letzten Teil');
    await js("__fw.viewer._gz.onChange({ x: 20, y: 0, z: 0 })"); await wait(200);
    await check("Math.max(...__fw.viewer._copyOff.map(o => o[0])) === 90 && __fw.S.project.copies.gapX === 10 && /Versatz je Teil X 90/.test(document.getElementById('status').textContent)", 'Ziehen: Vorschau folgt, Versatz in der Statuszeile');
    await js("__fw.viewer._gz.onEnd({ x: 20, y: 0, z: 0 })"); await wait(400);
    await check("__fw.S.project.copies.gapX === 30 && __fw.S.project.copies.nx === 2 && Math.abs(__fw.viewer.tcObj.position.x - ((__fw.S.project.model.box.xmin + __fw.S.project.model.box.xmax) / 2 + 90)) < 1e-6", 'Loslassen: Abstand X 30 mm, Pfeile wandern mit');
    await js('__fw.api.undo()'); await wait(800);
    await check("__fw.S.project.copies.gapX === 10", 'Rückgängig: Abstand wieder 10 mm');
    await setNum('Anzahl in X', 1); await wait(400);
    await js("__fw.viewer._gz.onEnd({ x: 75, y: 0, z: 0 })"); await wait(400);
    await check("__fw.S.project.copies.nx === 2 && __fw.S.project.copies.gapX === 15", 'aus einem Teil ein zweites herausgezogen (Abstand 15 mm)');
    // Gleichmäßig verteilen: Rand rechts/hinten wie links/vorne (5 mm): X (190 − 120) / 1 = 70, Y (140 − 80) / 1 = 60
    await js("document.getElementById('copies-even').click()"); await wait(500);
    await check("__fw.S.project.copies.gapX === 70 && __fw.S.project.copies.gapY === 60", 'Gleichmäßig verteilen: Abstand X 70 · Y 60 mm');
    await check("(() => { const st = __fw.api.stockBox(), mb = __fw.S.project.model.box, o = __fw.viewer._copyOff, x = Math.max(...o.map(q => q[0])), y = Math.max(...o.map(q => q[1])); return Math.abs(st.xmax - (mb.xmax + x) - 5) < 0.02 && Math.abs(st.ymax - (mb.ymax + y) - 5) < 0.02; })()", 'letztes Teil 5 mm vom rechten und hinteren Rand');
    // Rohteil füllen bei 5 mm Abstand: X 3 Teile (195 / 65), Y 3 Teile (145 / 45), dann gleichmäßig
    await setNum('Abstand zwischen den Teilen X', 5); await wait(300);
    await setNum('Abstand zwischen den Teilen Y', 5); await wait(300);
    await js("document.getElementById('copies-fill').click()"); await wait(500);
    await check("__fw.S.project.copies.nx === 3 && __fw.S.project.copies.ny === 3 && __fw.S.project.copies.gapX === 5 && __fw.S.project.copies.gapY === 10", 'Rohteil füllen: 3 × 3 Teile, Abstand X 5 · Y 10 mm');
    await check("__fw.viewer._copyGrp.children.length === 8", 'Bild: 8 Kopien');
    await js("__fw.viewer.setView?.('top')"); await shot('km2_rohteil_gefuellt');
    await setNum('Anzahl in X', 4); await wait(400);
    await check("!!document.getElementById('copies-out')", 'zu viele Teile: Warnung „ragen aus dem Rohteil“');
    await setNum('Anzahl in X', 3); await wait(400);
    // Speichern / Laden
    const file = path.join(OUT, 'kopien-modell.fwk');
    await js(`__fw.S.project.file = ${JSON.stringify(file)}; __fw.api.saveProject(false)`); await wait(1200);
    await js(`window.fw.openPath(${JSON.stringify(file)}).then(f => __fw.api.openFile(f))`); await wait(2500); await idle();
    await setup(); await wait(500);
    await check("__fw.S.project.copies?.mode === 'model' && __fw.S.project.copies.nx === 3 && __fw.S.project.copies.ny === 3 && __fw.viewer._copyGrp.children.length === 8 && __fw.viewer._copyGrp.children.every(c => c.children.length === 1)", 'geladen: 3 × 3, nur das Modell');
    // Umschalten: Modell mit Rohteil – Kopien zeigen wieder Rohteil und Bahnen
    await setSel('Was wird kopiert', 'stock'); await wait(500);
    await check("__fw.S.project.copies.mode === 'stock' && __fw.viewer._copyGrp.children.length === 8 && __fw.viewer._copyGrp.children[0].children.length >= 2 && !document.getElementById('copies-drag') && !!" + fld('Reihenfolge'), 'Modell mit Rohteil: Kopien mit Rohteil, Reihenfolge wählbar');
    // Jedes zweite Teil drehen (Nutzerwunsch 30.11.2026): Pfeil mit breitem Kopf (30 mm) und schmalem Schaft (4 mm)
    // – Kopf an Fuß rücken die Teile von 33 auf 20 mm Versatz zusammen (Abstand 3 mm zwischen den Umrissen)
    const box = (x0, y0, x1, y1, z1) => { const v = [[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]; return f.flatMap(t => t.flatMap(i => v[i])); };
    const head = (z1) => { const v = [[-15, 100, 0], [15, 100, 0], [0, 130, 0], [-15, 100, z1], [15, 100, z1], [0, 130, z1]], f = [[0, 2, 1], [3, 4, 5], [0, 1, 4], [0, 4, 3], [1, 2, 5], [1, 5, 4], [2, 0, 3], [2, 3, 5]]; return f.flatMap(t => t.flatMap(i => v[i])); };
    const arrow = [...box(-2, 0, 2, 101, 5), ...head(5)];
    await js(`__fw.api.loadMesh(${JSON.stringify(arrow)}, 'Pfeil.stl')`); await wait(1500); await idle();
    await js("Object.assign(__fw.S.project.stock, { mode: 'fixed', sizeX: 120, sizeY: 150, sizeZ: 8, offTop: 1, dx: 40, dy: 5 }); __fw.S.project.ops.splice(1); __fw.api.stockChanged()"); await wait(500); await idle();
    await setup(); await wait(400);
    await setSel('Was wird kopiert', 'model'); await wait(400);
    await setNum('Anzahl in X', 4); await wait(300);
    await setNum('Anzahl in Y', 1); await wait(300);
    await setNum('Abstand zwischen den Teilen X', 3); await wait(300);
    await check("!!" + fld('Jedes zweite Teil drehen') + " && " + fld('Jedes zweite Teil drehen') + ".querySelector('select').value === 'none' && Math.abs(Math.max(...__fw.viewer._copyOff.map(o => o[0])) - 99) < 0.01", 'Pfeil ungedreht: Versatz 33 mm (Rechteck 30 + 3)');
    await setSel('Jedes zweite Teil drehen', 'x'); await wait(600);
    await check("(() => { const o = __fw.viewer._copyOff; return o.length === 3 && Math.abs(o[2][0] - 60) < 0.05 && o[0][2] === 1 && o[1][2] === 0 && o[2][2] === 1; })()", 'jede zweite Spalte gedreht: Versatz 20 mm (Kopf an Fuß)');
    await check("(() => { const g = __fw.viewer._copyGrp.children; return g.length === 3 && Math.abs(g[0].rotation.z - Math.PI) < 1e-9 && g[1].rotation.z === 0 && Math.abs(g[2].rotation.z - Math.PI) < 1e-9; })()", 'Bild: Teile 2 und 4 um 180° gedreht');
    await check("/90 × 130 mm/.test(document.getElementById('copies-grp').textContent) && /129 × 130 mm/.test(document.getElementById('copies-noflip')?.textContent || '')", 'Fläche 90 × 130 mm statt 129 × 130 mm ohne Drehen');
    await js("__fw.viewer.setView?.('top')"); await shot('km3_pfeile_gedreht');
    await js('__fw.api.computeAll()'); await wait(300); await idle();
    // gedrehtes Teil 2 (Versatz 20): Kopf liegt jetzt unten – Punkte darin dürfen nicht angefräst werden
    await check(`(() => { const m = __fw.S.results.get(__fw.S.project.ops[0].id).moves, mb = __fw.S.project.model.box, R = __fw.api.getTool(__fw.S.project.ops[0].toolId).diameter / 2, cx = (mb.xmin + mb.xmax) / 2, top = mb.zmax - 0.05;
      const pts = [[cx + 20, mb.ymin + 20], [cx + 14, mb.ymin + 25], [cx + 26, mb.ymin + 25], [cx + 20, mb.ymin + 80]]; let bad = 0, cuts = 0;
      for (let o = 0; o < m.length; o += 5) { if (m[o] === 0 || m[o + 3] >= top) continue; cuts++; if (pts.some(q => Math.hypot(m[o + 1] - q[0], m[o + 2] - q[1]) < R - 0.05)) bad++; }
      return cuts > 0 && bad === 0; })()`, 'Ausräumen: gedrehtes Teil (Kopf unten) bleibt stehen');
    await js('__fw.api.verifyAll()'); await idle();
    await check("__fw.S.verify && __fw.S.verify.gouge === 0", 'Prüfung mit gedrehten Teilen: keine Bauteilverletzung');
    await setup(); await wait(400);
    await js("document.getElementById('copies-even').click()"); await wait(800);
    await check("(() => { const st = __fw.api.stockBox(), mb = __fw.S.project.model.box, o = __fw.viewer._copyOff, x = Math.max(...o.map(q => q[0])); return Math.abs(st.xmax - (mb.xmax + x) - 5) < 0.05 && __fw.S.project.copies.gapX > 3; })()", 'Gleichmäßig verteilen mit gedrehten Teilen: Rand rechts 5 mm');
    // Gedrehte Teile verschieben (Nutzerwunsch 06.12.2026): Pfeile um −35 mm in Y – die Köpfe liegen dann unter dem
    // Schaftende des Nachbarn, die Schäfte rücken bis auf 4 + 3 mm zusammen; das übernächste Teil (gleich gedreht) begrenzt
    // den Versatz auf (30 + 3) / 2 = 16,5 mm. Der Abstand zwischen den Umrissen bleibt immer erhalten.
    await setNum('Abstand zwischen den Teilen X', 3); await wait(300);
    await check("!!" + fld('Gedrehte Teile verschieben in Y'), 'Feld „Gedrehte Teile verschieben in Y“ bei gedrehten Spalten');
    await setNum('Gedrehte Teile verschieben in Y', -35); await wait(600);
    await check("(() => { const o = __fw.viewer._copyOff, e = [[16.5, -35, 1], [33, 0, 0], [49.5, -35, 1]]; return __fw.S.project.copies.flipShift === -35 && o.length === 3 && o.every((q, k) => Math.abs(q[0] - e[k][0]) < 0.01 && Math.abs(q[1] - e[k][1]) < 0.01 && q[2] === e[k][2]); })()", 'verschoben: Versatz 16,5 mm, gedrehte Teile 35 mm nach vorne');
    await check("/X 0 · Y 30 mm/.test(document.getElementById('copies-out')?.textContent || '')", 'Warnung: gedrehte Teile ragen vorne 30 mm aus dem Rohteil');
    // +10 mm (bleibt im Rohteil): rechnen und prüfen – die verschobenen Teile dürfen nicht angefräst werden
    await setNum('Gedrehte Teile verschieben in Y', 10); await wait(600);
    await js('__fw.api.computeAll()'); await wait(300); await idle();
    await js('__fw.api.verifyAll()'); await idle();
    await check("__fw.viewer._copyOff[0][1] === 10 && __fw.S.verify && __fw.S.verify.gouge === 0", 'gedrehte Teile 10 mm verschoben: gerechnet, keine Bauteilverletzung');
    await setup(); await wait(400);
    await setNum('Gedrehte Teile verschieben in Y', 0); await wait(600);
    await check("Math.abs(__fw.viewer._copyOff[2][0] - 60) < 0.05 && !document.getElementById('copies-out')", 'zurück auf 0: wieder 20 mm Versatz, keine Warnung');
    await setSel('Jedes zweite Teil drehen', 'xy'); await wait(400);
    await check("!" + fld('Gedrehte Teile verschieben in Y') + " && !" + fld('Gedrehte Teile verschieben in X'), 'schachbrettartig: kein Verschieben-Feld');
    console.log(fails ? `${fails} FEHLER` : 'Kopien-im-Rohteil-Test bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
