// Negativ-Aufnahme in der Oberfläche: anlegen (Einrichtung), Opferblock + Tasche als Modell, Einstellungen mit
// Zeichnungen, Adaptiv darin, Freistiche folgen dem Fräser, Prüfung, Wechsel Teil ↔ Aufnahme (Bahnen bleiben gültig),
// Speichern/Laden.
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const idle = async (max = 900000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob && !!__fw.S.gridInfo')) return; await wait(300); } throw new Error('Zeitüberschreitung'); };
  const shot = async (name) => { await wait(400); const img = await wc.capturePage(); fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG()); console.log('Bild', name); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; };
  try {
    win.setContentSize(1440, 900); await wait(1500);
    await js('__fw.api.loadHolePlate()'); await wait(1500); await idle();
    // Teil: Adaptiv
    await js("__fw.api.addOp('adaptive')"); await wait(200);
    await js('__fw.api.computeAll()'); await idle();
    const partOp = await js('__fw.S.project.ops[0].id');
    // Aufnahme in der Einrichtung anlegen
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    await check("!!document.getElementById('nest-create')", 'Einrichtung: Knopf „Negativ-Aufnahme anlegen“');
    await js("document.getElementById('nest-create').click()"); await wait(1500); await idle();
    await check('__fw.S.nestOn && /Aufnahme/.test(__fw.S.project.model.name)', 'Aufnahme aktiv, Modell = Opferblock mit Tasche');
    const blk = JSON.parse(await js('JSON.stringify(__fw.S.project.model.nest.block)'));
    // Anzeige „Teil“: das gewendete Teil halb durchsichtig in der Tasche (nur in der Aufnahme)
    const gb = JSON.parse(await js(`(() => { const gr = __fw.viewer.groups.ghost, m = gr.children[0]; if (!m) return 'null'; m.geometry.computeBoundingBox(); const b = m.geometry.boundingBox; const mg = __fw.viewer.modelMesh.geometry; mg.computeBoundingBox(); const mb = mg.boundingBox; return JSON.stringify({ vis: gr.visible, lbl: getComputedStyle(document.getElementById('vis-ghost').parentElement).display !== 'none', b: [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z], mb: [mb.min.x, mb.min.y, mb.min.z, mb.max.x, mb.max.y, mb.max.z] }); })()`));
    console.log('  Teil in der Tasche', JSON.stringify(gb));
    await check(`${!!gb && gb.vis && gb.lbl}`, 'Anzeige „Teil“: Haken sichtbar, Teil halb durchsichtig eingeblendet');
    // Teil steckt mit der Oberseite (Seite 1) in der Tasche: liegt im Block, ragt oben heraus, unten nicht unter den Taschenboden
    await check(`${!!gb && gb.b[0] > gb.mb[0] && gb.b[3] < gb.mb[3] && gb.b[1] > gb.mb[1] && gb.b[4] < gb.mb[4] && gb.b[5] > gb.mb[5] && gb.b[2] > gb.mb[2] + 0.5 && gb.b[2] < gb.mb[5]}`, 'Teil liegt gewendet in der Tasche (im Block, oben heraus, über dem Boden)');
    await js("(() => { const c = document.getElementById('vis-ghost'); c.checked = false; c.dispatchEvent(new Event('change')); })()"); await wait(200);
    await check('!__fw.viewer.groups.ghost.visible', 'Haken „Teil“ aus: ausgeblendet');
    await js("(() => { const c = document.getElementById('vis-ghost'); c.checked = true; c.dispatchEvent(new Event('change')); })()"); await wait(200);
    await shot('n0_teil_in_tasche');
    console.log('  Opferblock', JSON.stringify(blk));
    await check(`(() => { const b = __fw.api.stockBox(); return Math.abs(b.xmax - b.xmin - ${blk.sizeX}) < 0.01 && Math.abs(b.zmax - b.zmin - ${blk.sizeZ}) < 0.01; })()`, 'Rohteil = Opferblock');
    await check("!!document.getElementById('side-nest') && /Aufnahme/.test(document.getElementById('side-nest').textContent)", 'Baum: Umschalter Teil / Aufnahme');
    await check("(() => { const f = [...document.querySelectorAll('#nest-grp .fld, #nest-block .fld')]; return f.length >= 8 && f.every(x => x.classList.contains('hasimg')); })()", 'jede Einstellung der Aufnahme mit Zeichnung');
    // Bohrungen ignorieren: Standard an (bis Ø10) – aus: mehr Netz (Zapfen in der Tasche)
    await check("__fw.S.project.nest.cfg.fillHoles === true && [...document.querySelectorAll('#nest-grp .fld label')].some(l => l.textContent === 'Bohrungen ignorieren')", 'Haken „Bohrungen ignorieren“ (Standard an)');
    const tri1 = await js('__fw.S.project.model.nest.info.triangles');
    await js("(() => { const f = [...document.querySelectorAll('#nest-grp .fld')].find(x => x.querySelector('label').textContent === 'Bohrungen ignorieren'); const c = f.querySelector('input'); c.checked = false; c.dispatchEvent(new Event('change')); })()"); await wait(1500); await idle();
    const tri0 = await js('__fw.S.project.model.nest.info.triangles');
    await check(`${tri0} > ${tri1} && !document.querySelector('#nest-grp .fld label') .textContent.startsWith('bis')`, `ohne Haken: Bohrungen als Zapfen (Netz ${tri1} → ${tri0} Dreiecke)`);
    await js("(() => { const f = [...document.querySelectorAll('#nest-grp .fld')].find(x => x.querySelector('label').textContent === 'Bohrungen ignorieren'); const c = f.querySelector('input'); c.checked = true; c.dispatchEvent(new Event('change')); })()"); await wait(1500); await idle();
    await check("[...document.querySelectorAll('#nest-grp .fld label')].some(l => l.textContent === 'bis Ø')", 'mit Haken: Feld „bis Ø“');
    await js("document.querySelector('#nest-grp .fld.hasimg').dispatchEvent(new MouseEvent('mouseenter'))"); await wait(300);
    await shot('n1_aufnahme_eingerichtet');
    await js("document.querySelector('#nest-grp .fld.hasimg').dispatchEvent(new MouseEvent('mouseleave'))");
    // Adaptiv in der Aufnahme; Freistiche folgen dem Fräser
    await js("__fw.api.addOp('adaptive')"); await wait(800);
    const d = await js('__fw.api.getTool(__fw.S.project.ops[0].toolId).diameter');
    await check(`Math.abs(__fw.S.project.model.nest.info.cornerR * 2 - ${d}) < 1e-6`, `Freistiche passen zum Fräser der Aufnahme (Ø${d})`);
    // Größe der Freistiche einstellen: kleinster Fräser der Bibliothek statt automatisch, danach wieder automatisch
    const selRel = "[...document.querySelectorAll('#nest-grp .fld')].find(x => x.querySelector('label').textContent === 'Freistiche für Fräser').querySelector('select')";
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(400);
    const small = await js(`(() => { const s = ${selRel}; const v = [...s.options].map(o => o.value).filter(v => v !== 'auto').map(Number).sort((a, b) => a - b)[0]; s.value = String(v); s.dispatchEvent(new Event('change')); return v; })()`); await wait(1500); await idle();
    await check(`Math.abs(__fw.S.project.model.nest.info.cornerR * 2 - ${small}) < 1e-6 && __fw.S.project.nest.cfg.reliefDia === ${small}`, `Freistiche für Fräser Ø${small} eingestellt – Rundungen entsprechend kleiner`);
    if (small < d) await check("/größer als die Freistiche/.test(document.getElementById('nest-grp').textContent)", 'Hinweis: der Fräser der Aufnahme ist größer als die Freistiche');
    await shot('n1b_freistich_klein');
    await js(`(() => { const s = ${selRel}; s.value = 'auto'; s.dispatchEvent(new Event('change')); })()`); await wait(1500); await idle();
    await check(`Math.abs(__fw.S.project.model.nest.info.cornerR * 2 - ${d}) < 1e-6 && __fw.S.project.nest.cfg.reliefDia === 'auto'`, `wieder automatisch: Freistiche für Ø${d}`);
    // Innenecken am Teil gerundet: Haken an → Radius automatisch vom Fräser der Teil-Bearbeitung, eigener Radius, wieder aus
    const fldOf = (lbl) => `[...document.querySelectorAll('#nest-grp .fld')].find(x => x.querySelector('label').textContent === '${lbl}')`;
    await check(`!!${fldOf('Innenecken am Teil gerundet')} && !${fldOf('Radius der Innenecken')} && __fw.S.project.model.nest.info.partR === 0`, 'Haken „Innenecken am Teil gerundet“ (Standard aus)');
    await js(`(() => { const c = ${fldOf('Innenecken am Teil gerundet')}.querySelector('input'); c.checked = true; c.dispatchEvent(new Event('change')); })()`); await wait(1500); await idle();
    const pr = await js("(() => { const o = __fw.S.nestBack.ops[0]; const t = __fw.api.getTool(o.finish && o.finishToolId ? o.finishToolId : o.toolId); return t.diameter / 2; })()");
    await check(`!!${fldOf('Radius der Innenecken')} && Math.abs(__fw.S.project.model.nest.info.partR - ${pr}) < 1e-9 && /Fräser von Seite 1/.test(${fldOf('Radius der Innenecken')}.textContent)`, `Haken an: Radius automatisch vom Fräser des Teils (R ${pr})`);
    await js(`(() => { document.querySelector('#nest-grp.shut .sec-head')?.click(); ${fldOf('Innenecken am Teil gerundet')}.dispatchEvent(new MouseEvent('mouseenter')); })()`); await wait(300);
    await shot('n1c_innenecken');
    await js(`${fldOf('Innenecken am Teil gerundet')}.dispatchEvent(new MouseEvent('mouseleave'))`);
    await js(`(() => { const s = ${fldOf('Radius der Innenecken')}.querySelector('select'); s.value = 'eigen'; s.dispatchEvent(new Event('change')); })()`); await wait(1500); await idle();
    await js(`(() => { const i = ${fldOf('Radius')}.querySelector('input'); i.value = '2,5'; i.dispatchEvent(new Event('change')); })()`); await wait(1500); await idle();
    await check(`Math.abs(__fw.S.project.model.nest.info.partR - 2.5) < 1e-9 && __fw.S.project.nest.cfg.partRoundR === 2.5`, 'eigener Radius 2,5 mm übernommen');
    await js(`(() => { const c = ${fldOf('Innenecken am Teil gerundet')}.querySelector('input'); c.checked = false; c.dispatchEvent(new Event('change')); })()`); await wait(1500); await idle();
    await check(`__fw.S.project.model.nest.info.partR === 0 && !${fldOf('Radius der Innenecken')}`, 'Haken aus: scharfe Ecken wie vorher');
    await js("(() => { const o = __fw.S.project.ops[0]; o.stockRadial = 0; o.stockAxial = 0; o.ver++; })()");
    await js('__fw.api.computeAll()'); await idle();
    await check("__fw.api.opStatus(__fw.S.project.ops[0]) === 'fertig'", 'Adaptiv in der Aufnahme berechnet');
    await js('__fw.api.verifyAll()'); await idle();
    console.log('  Prüfung: Verletzung', await js('__fw.S.verify.gouge'), 'Ereignisse', await js('__fw.S.verify.events.length'));
    await check('__fw.S.verify.gouge === 0 && !__fw.S.verify.events.some(e => e.type === "eilgang")', 'Prüfung: keine Verletzung, kein Eilgang im Material');
    await js("__fw.api.selectNode({ kind: 'verify' })"); await wait(600);
    await shot('n2_aufnahme_gefraest');
    // NC-Name
    await js("document.getElementById('tb-nc').click()"); await wait(1200);
    await check("/Aufnahme/.test(window.__fw.lastNc.split('\\n').slice(0, 3).join(' '))", 'NC-Programm heißt „… Aufnahme“');
    await js("document.getElementById('modal').hidden = true");
    // Tiefe ändern -> neue Tasche, Bahn veraltet
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    const z0 = await js('__fw.api.stockBox().zmax - __fw.api.stockBox().zmin'), d0 = await js('__fw.S.project.nest.cfg.depth');
    await js("(() => { const f = [...document.querySelectorAll('#nest-grp .fld')].find(x => x.querySelector('label').textContent === 'Tiefe der Aufnahme'); const i = f.querySelector('input'); i.value = '6'; i.dispatchEvent(new Event('change')); })()"); await wait(1500); await idle();
    await check(`Math.abs(__fw.S.project.nest.cfg.depth - 6) < 1e-9 && Math.abs((__fw.api.stockBox().zmax - __fw.api.stockBox().zmin) - (${z0} - (${d0} - 6))) < 0.2`, `Tiefe ${d0} → 6 mm: Block um ${d0 - 6} mm dünner`);
    await check("__fw.api.opStatus(__fw.S.project.ops[0]) !== 'fertig'", 'nach Änderung: Bahn als veraltet markiert');
    await js('__fw.api.computeAll()'); await idle();
    // zurück zum Teil: dessen Bahn bleibt gültig
    await js("document.getElementById('nest-back').click()"); await wait(1500); await idle();
    await check(`!__fw.S.nestOn && __fw.S.project.ops[0].id === '${partOp}' && __fw.api.opStatus(__fw.S.project.ops[0]) === 'fertig'`, 'zurück zum Teil: Teil-Bahn weiterhin gültig');
    await check("!__fw.viewer.groups.ghost.children.length && getComputedStyle(document.getElementById('vis-ghost').parentElement).display === 'none'", 'zurück zum Teil: kein Teil-Geist, Haken „Teil“ verborgen');
    await check("!/Aufnahme/.test(__fw.S.project.model.name)", 'Teil-Modell wieder aktiv');
    // wieder in die Aufnahme: Bahn gültig
    await js("document.getElementById('side-nest').click()"); await wait(1500); await idle();
    await check("__fw.S.nestOn && __fw.api.opStatus(__fw.S.project.ops[0]) === 'fertig'", 'wieder in der Aufnahme: Bahn weiterhin gültig');
    // Speichern (in der Aufnahme) und Laden
    const file = path.join(OUT, 'aufnahme-test.fwk');
    await js(`__fw.S.project.file = ${JSON.stringify(file)}; __fw.api.saveProject(false)`); await wait(1500);
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    console.log('  Projektdatei', (fs.statSync(file).size / 1024).toFixed(0), 'KB, davon Aufnahme', (JSON.stringify(saved.nestDepth || '').length / 1024).toFixed(0), 'KB');
    await check(`${!!(saved.nestDepth && saved.nestDepth.D && saved.nestDepth.grid)}`, 'Aufnahme (Tasche mit Freistichen) im Projekt gespeichert');
    await js(`window.fw.openPath(${JSON.stringify(file)}).then(f => __fw.api.openFile(f))`); await wait(2500); await idle();
    await check("!!__fw.S.nestDep && __fw.S.nestDep.key === __fw.api.nestDepKey()", 'geladen: Aufnahme aus dem Projekt, passt zum Teil');
    await js('window.__dep0 = __fw.S.nestDep.dep; true');
    await check(`!__fw.S.nestOn && __fw.S.project.nest && __fw.S.project.nest.ops.length === 1 && __fw.S.project.ops.length === 1 && __fw.S.project.ops[0].id === '${partOp}' && Math.abs(__fw.S.project.nest.cfg.depth - 6) < 1e-9`, 'geladen: Teil aktiv, Aufnahme mit ihrer Bahn und Tiefe 6 gespeichert');
    await js("document.getElementById('side-nest').click()"); await wait(1500); await idle();
    await check("__fw.S.nestOn && __fw.api.opStatus(__fw.S.project.ops[0]) === 'fertig'", 'nach dem Laden: Aufnahme-Bahn gültig');
    await check('__fw.S.nestDep.dep === window.__dep0', 'nach dem Laden: Aufnahme nicht neu berechnet, sondern aus dem Projekt genommen');
    // Export als OBJ und STL
    const obj = path.join(OUT, 'aufnahme-test.obj'), stl = path.join(OUT, 'aufnahme-test.stl');
    for (const f of [obj, stl]) { try { fs.unlinkSync(f); } catch {} }
    await check("!!document.getElementById('nest-export')", 'Knopf „Aufnahme exportieren (OBJ/STL) …“');
    await js(`__fw.api.exportNest(${JSON.stringify(obj)})`); await wait(800);
    await js(`__fw.api.exportNest(${JSON.stringify(stl)})`); await wait(800);
    const nt = await js('__fw.S.project.model.pos.length / 9');
    const txt = fs.existsSync(obj) ? fs.readFileSync(obj, 'utf8') : '', nf = (txt.match(/^f /gm) || []).length, nv = (txt.match(/^v /gm) || []).length;
    await check(`${nf > 0.99 * nt && nv > 0 && nv < nt}`, `OBJ: ${nf} Dreiecke (Modell ${nt}), ${nv} gemeinsame Eckpunkte`);
    const sb = fs.existsSync(stl) ? fs.readFileSync(stl) : null;
    await check(`${!!sb && sb.readUInt32LE(80) === nt && sb.length === 84 + 50 * nt}`, `STL (binär): ${sb ? sb.readUInt32LE(80) : 0} Dreiecke`);
    // Form der Tasche aus einer Modifikation: M1 = Vorderseite bis zum Rohteilrand verlängert → Tasche reicht bis dorthin
    const nestSel = "[...document.querySelectorAll('#nest-grp .fld')].find(x => x.querySelector('label').textContent === 'Form aus')";
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    await check(`!${nestSel}`, 'ohne Modifikationen: keine Auswahl „Form aus“ (Oberfläche bleibt schlank)');
    await js("document.getElementById('nest-back').click()"); await wait(1500); await idle();
    await js("(() => { const p = __fw.S.project; p.stock.offY = 8; __fw.api.stockChanged(); })()"); await wait(800); await idle();
    const fg = await js(`(() => { const m = __fw.S.project.model, P = m.pos, G = m.groups; let y0 = 1e9; for (let i = 1; i < P.length; i += 3) y0 = Math.min(y0, P[i]);
      for (let t = 0; t < G.length; t++) { const o = t * 9; if ([1, 4, 7].every(k => Math.abs(P[o + k] - y0) < 1e-4)) return G[t]; } return -1; })()`);
    await js(`(() => { const md = __fw.api.addMod(null); md.faces.push({ g: ${fg}, len: null, fill: [] }); window.__m1 = md.id; })()`); await wait(400);
    await js("document.getElementById('side-nest').click()"); await wait(1500); await idle();
    // Tiefe 16 mm: die Platte (nicht nur der Zapfen oben) steckt in der Aufnahme
    await js("(() => { __fw.S.project.nest.cfg.depth = 16; __fw.api.nestChanged(); })()"); await wait(1500); await idle();
    await js('__fw.api.computeAll()'); await idle();
    const pk0 = JSON.parse(await js('JSON.stringify(__fw.S.project.model.nest.info.pocket)'));
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    await check(`!!${nestSel} && ${nestSel}.querySelector('select').value === '' && [...${nestSel}.querySelectorAll('option')].some(o => o.textContent === 'M1')`, 'mit M1: Auswahl „Form aus“ (Original gewählt, M1 wählbar)');
    const opSt0 = await js('__fw.api.opStatus(__fw.S.project.ops[0])');
    await js(`(() => { const s = ${nestSel}.querySelector('select'); s.value = window.__m1; s.dispatchEvent(new Event('change')); })()`); await wait(2000); await idle();
    const pk1 = JSON.parse(await js('JSON.stringify(__fw.S.project.model.nest.info.pocket)'));
    console.log('  Tasche Original', pk0.map(v => v.toFixed(1)).join(' × '), '→ M1', pk1.map(v => v.toFixed(1)).join(' × '));
    await check(`__fw.S.project.nest.cfg.body === window.__m1 && ${pk1[1]} > ${pk0[1]} + 6 && Math.abs(${pk1[0]} - ${pk0[0]}) < 0.5`, `M1 gewählt: Tasche reicht vorne bis zum Rohteilrand (Y ${pk0[1].toFixed(1)} → ${pk1[1].toFixed(1)} mm)`);
    await check(`'${opSt0}' === 'fertig' && __fw.api.opStatus(__fw.S.project.ops[0]) !== 'fertig'`, 'andere Tasche: Bahn wird veraltet');
    await shot('n3_aufnahme_aus_m1');
    // M1 ändern (auf 3 mm gekürzt): beim nächsten Öffnen der Aufnahme neue Tasche
    await js("document.getElementById('nest-back').click()"); await wait(1500); await idle();
    await js("(() => { const md = __fw.S.project.mods[0]; md.faces[0].len = 3; })()");
    await js("document.getElementById('side-nest').click()"); await wait(1500); await idle();
    const pk2 = JSON.parse(await js('JSON.stringify(__fw.S.project.model.nest.info.pocket)'));
    await check(`${pk2[1]} > ${pk0[1]} + 2 && ${pk2[1]} < ${pk1[1]} - 2`, `M1 auf 3 mm gekürzt: Tasche angepasst (Y ${pk2[1].toFixed(1)} mm)`);
    // M1 gelöscht: Tasche wieder vom Original
    await js("document.getElementById('nest-back').click()"); await wait(1500); await idle();
    await js('__fw.api.deleteMod(window.__m1)'); await wait(400);
    await js("document.getElementById('side-nest').click()"); await wait(1500); await idle();
    const pk3 = JSON.parse(await js('JSON.stringify(__fw.S.project.model.nest.info.pocket)'));
    await check(`Math.abs(${pk3[1]} - ${pk0[1]}) < 0.05`, 'M1 gelöscht: Tasche wieder vom Original');
    // Reiter in der Reihenfolge der Arbeit: Teil 1 | Aufnahme | Teil 2; „+ Teil 2“ legt die Rückseite gewendet wie in der Aufnahme an
    const tabs = () => js("JSON.stringify([...document.querySelectorAll('.sidesel button')].map(b => b.id + ':' + b.textContent))");
    console.log('  Reiter', await tabs());
    await check("(() => { const b = [...document.querySelectorAll('.sidesel button')].map(x => x.id); return b.join(',') === 'side-0,side-nest,side-add' && /Teil 2/.test(document.getElementById('side-add').textContent) && /Teil 1/.test(document.getElementById('side-0').textContent); })()", 'Reiter: Teil 1 | Aufnahme | + Teil 2');
    await js("document.getElementById('side-add').click()"); await wait(1500); await idle();
    console.log('  Reiter', await tabs());
    await check("(() => { const p = __fw.S.project, b = [...document.querySelectorAll('.sidesel button')].map(x => x.id); return p.sides.length === 2 && p.side === 1 && !__fw.S.nestOn && b.slice(0, 3).join(',') === 'side-0,side-nest,side-1' && /Teil 2/.test(document.getElementById('side-1').textContent) && document.getElementById('side-1').classList.contains('on'); })()", '„+ Teil 2“: Teil 2 angelegt und aktiv, Reiter Teil 1 | Aufnahme | Teil 2');
    await check("__fw.S.project.ops.length === 0 && __fw.S.project.sides[0].ops.length === 1", 'Teil 2 hat eigene Operationen (leer), Teil 1 behält seine');
    await shot('n9_teil2');
    console.log(fails ? `${fails} FEHLER` : 'Aufnahme-Oberflächentest bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
