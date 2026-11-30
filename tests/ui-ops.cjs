// UI-Test 4: Bohren, Gewinde, Kontur, 3D-Tasche in der Oberfläche
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const shot = async (name) => { await wait(400); fs.writeFileSync(path.join(OUT, name + '.png'), (await wc.capturePage()).toPNG()); console.log('Bild', name); };
  const idle = async (max = 300000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob')) return; await wait(250); } throw new Error('Zeitüberschreitung'); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; };
  try {
    win.setContentSize(1440, 900); await wait(1500);
    await js('__fw.api.loadHolePlate()'); await wait(1500);
    await check('__fw.api.modelHoles().filter(h => h.internal).length === 3 && __fw.api.modelHoles().filter(h => !h.internal).length === 1', 'Bohrungen/Zapfen im Modell erkannt');
    await js("__fw.api.addOp('face')");
    await js("__fw.api.addOp('drill')"); await wait(300);
    await check("__fw.S.project.ops[1].holes.length >= 2", 'Bohren: passende Bohrungen automatisch gewählt');
    await js("__fw.S.tab = 'holes'; __fw.api.selectNode({kind:'op', id: __fw.S.project.ops[1].id})"); await wait(300);
    await shot('60_bohren');
    // Bohrungen im Bild wählen: Ringe, gold = gewählt; Klick auf einen Ring schaltet um
    await js("document.getElementById('hole-pick').click()"); await wait(300);
    const nSel0 = await js('__fw.S.project.ops[1].holes.length');
    await check(`__fw.S.pickMode === 'holeview' && __fw.viewer._edges.length === 3 && __fw.viewer._edges.filter(e => e.on[0]).length === ${nSel0}`, `Bohrungen im Bild: 3 Ringe, ${nSel0} gold`);
    await js("__fw.viewer.setView('top')"); await wait(400);
    const clickRing = (i) => js(`(() => { const V = __fw.viewer, e = V._edges[${i}], cv = V.renderer.domElement, p = V.worldToScreen({ x: e.Q[0], y: e.Q[1], z: e.Q[2] });
      cv.dispatchEvent(new PointerEvent('pointermove', { clientX: p[0], clientY: p[1], bubbles: true }));
      cv.dispatchEvent(new PointerEvent('pointerdown', { clientX: p[0], clientY: p[1], button: 0, bubbles: true })); })()`);
    const off = await js('__fw.viewer._edges.findIndex(e => !e.on[0])');
    const tgt = off >= 0 ? off : 0;
    await clickRing(tgt); await wait(300);
    await check(`__fw.S.project.ops[1].holes.length === ${nSel0} + (${off} >= 0 ? 1 : -1) && !!__fw.viewer._edges[${tgt}].on[0] === (${off} >= 0)`, 'Klick auf Ring: Bohrung umgeschaltet');
    await shot('60b_bohrungen_im_bild');
    await clickRing(tgt); await wait(300);
    await check(`__fw.S.project.ops[1].holes.length === ${nSel0}`, 'erneuter Klick: wieder wie vorher');
    await js("document.getElementById('hole-pick').click()"); await wait(300);
    await check('!__fw.S.pickMode && !__fw.viewer._edges', 'Fertig: Ringe weg');
    await js("__fw.api.addOp('thread')"); await wait(300);
    await check("__fw.S.project.ops[2].threadDiameter === 6 && __fw.S.project.ops[2].pitch === 1", 'Gewinde: M6×1 aus Bohrung Ø5 erkannt');
    await js("__fw.S.tab = 'holes'; __fw.api.selectNode({kind:'op', id: __fw.S.project.ops[2].id})"); await wait(300);
    await shot('61_gewinde');
    await js("__fw.api.addOp('profile')"); await js("(() => { const op = __fw.S.project.ops[3]; op.cutThrough = true; op.tabs = true; op.bottomMode = 'stock'; op.ver++; })()");
    await js("__fw.api.addOp('pocket')");
    await js('__fw.api.computeAll()'); await idle();
    await check("__fw.S.project.ops.every(o => (__fw.S.results.get(o.id)?.moves?.length || 0) > 10)", 'alle neuen Operationen berechnet');
    await check("(() => { const r = __fw.S.results.get(__fw.S.project.ops[2].id); for (let i = 0; i < r.moves.length; i += 5) if (r.moves[i] === 6) return true; return false; })()", 'Gewindebahn vorhanden');
    console.log('Warnungen:', await js("__fw.S.project.ops.map(o => o.name + ': ' + (__fw.S.results.get(o.id).warnings || []).join(' / ')).join(' || ')"));
    // Simulation (13.11.2026): Gewindefräser trägt entlang der Schraubenlinie ab (Loch bis Nenn-Ø M6) und das fertige
    // Gewinde erscheint als Schraubenfläche; davor (Zeit 0) noch nicht
    await js('__fw.sim.start(); __fw.sim.stop(true); __fw.sim.seek(0)'); await wait(500);
    await check("(__fw.viewer._simThreads || []).length === 0", 'Simulation am Anfang: noch kein Gewinde gezeigt');
    await js('__fw.sim.seek(__fw.sim.total)');
    { const t = Date.now(); while (Date.now() - t < 60000 && !(await js('__fw.sim.timeline && __fw.sim.seg >= __fw.sim.timeline.length'))) await wait(200); }
    const thr = JSON.parse(await js(`(() => { const sim = __fw.sim, hh = __fw.api.selectedHoles(__fw.S.project.ops[2])[0], g = sim.dg; const at = (x, y) => sim.Sd[Math.floor((y - g.y0) / g.h) * g.nx + Math.floor((x - g.x0) / g.h)]; return JSON.stringify({ n: (__fw.viewer._simThreads || []).length, nh: __fw.api.selectedHoles(__fw.S.project.ops[2]).length, wall: at(hh.cx + 2.8, hh.cy), out: at(hh.cx + 3.4, hh.cy), top: hh.zmax }); })()`));
    await check(`${thr.n === thr.nh && thr.n >= 1 && thr.wall < thr.top - 1 && thr.out > thr.top - 0.01}`, `Simulation: Gewinde als Schraubenfläche (${thr.n} von ${thr.nh} Bohrungen), Loch auf M6 ausgefräst (r 2,8: ${(+thr.wall).toFixed(2)}, r 3,4: ${(+thr.out).toFixed(2)}, oben ${thr.top})`);
    await check("__fw.viewer.toolObj && __fw.viewer.toolObj.children[0].geometry.attributes.position.count > 0", 'Werkzeug in der Simulation gezeichnet');
    await shot('61b_gewinde_sim');
    await js('__fw.sim.close()'); await wait(300);
    await js("__fw.api.selectNode({kind:'op', id: __fw.S.project.ops[3].id})"); await wait(400);
    await shot('62_kontur');
    await js('__fw.api.verifyAll()'); await idle();
    await check("__fw.S.verify && __fw.S.verify.events.filter(e => e.type === 'eilgang').length === 0", 'Prüfung: keine Eilgänge im Material');
    console.log('Verletzungen:', await js('__fw.S.verify.gouge'), 'max', await js('__fw.S.verify.gougeMax'), 'bei', await js('JSON.stringify(__fw.S.verify.gougeAt)'), 'Raster', await js('__fw.S.verify.tol'));
    console.log('Ereignisse:', await js("JSON.stringify(__fw.S.verify.events.slice(0, 8).map(e => [e.type, e.opName, +e.x.toFixed(2), +e.y.toFixed(2), +e.z.toFixed(2), +e.depth.toFixed(2)]))"));
    await shot('63_pruefung');
    await js("document.getElementById('tb-nc').click()"); await wait(1200);
    await check("/G3 X[-\\d.]+ Y[-\\d.]+ Z/.test(document.querySelector('textarea.code').value)", 'G-Code enthält Gewinde-Schraubenlinie (G3 mit Z)');
    await shot('64_nc');
    // Operation mit der Maus ziehen: Zeile 1 unter Zeile 3 – Reihenfolge ändert sich, Klick danach wählt nichts um
    await js("document.querySelector('.modal .close, .dlg .close')?.click(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))"); await wait(300);
    const ids0 = await js("JSON.stringify(__fw.S.project.ops.map(o => o.id))");
    await js(`(() => {
      const rows = [...document.querySelectorAll('#tree .tnode.opnode')], a = rows[0].getBoundingClientRect(), c = rows[2].getBoundingClientRect();
      const x = a.left + 40, ev = (t, y) => new PointerEvent(t, { bubbles: true, clientX: x, clientY: y, button: 0, pointerId: 1 });
      rows[0].dispatchEvent(ev('pointerdown', a.top + 5));
      document.dispatchEvent(ev('pointermove', a.top + 15));
      document.dispatchEvent(ev('pointermove', c.bottom - 3));
      window.__dragLine = !!document.querySelector('#tree .dropline');
      document.dispatchEvent(ev('pointerup', c.bottom - 3));
      rows[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    })()`); await wait(300);
    const ids0a = JSON.parse(ids0);
    await check(`window.__dragLine && JSON.stringify(__fw.S.project.ops.map(o => o.id)) === '${JSON.stringify([ids0a[1], ids0a[2], ids0a[0], ...ids0a.slice(3)])}'`, 'Ziehen: Op 1 liegt jetzt an Platz 3, Ziellinie war sichtbar');
    await check("!document.querySelector('#tree .dropline') && !document.querySelector('#tree .dragging')", 'Ziehen: Linie weg');
    await js("__fw.api.moveOpTo(__fw.S.project.ops[2], 0)"); await wait(200);
    await check(`JSON.stringify(__fw.S.project.ops.map(o => o.id)) === '${ids0}'`, 'zurück verschoben');
    // Einstellung ändern: die Liste bleibt an derselben Stelle stehen (springt nicht nach oben)
    await js("__fw.api.selectNode({kind:'op', id: __fw.S.project.ops[4].id})"); await wait(400);
    const sc = await js(`(() => {
      const b = document.querySelector('#props .pbody'); b.scrollTop = Math.min(300, b.scrollHeight - b.clientHeight);
      const r = b.getBoundingClientRect();
      const inp = [...b.querySelectorAll('input[inputmode=decimal]')].find(i => { const q = i.getBoundingClientRect(); return q.top > r.top && q.bottom < r.bottom; });
      if (!inp) return -1;
      const top = b.scrollTop; inp.value = inp.value + '1'; inp.dispatchEvent(new Event('change', { bubbles: true }));
      return top;
    })()`); await wait(400);
    await check(`${sc} > 20 && Math.abs(document.querySelector('#props .pbody').scrollTop - ${sc}) < 2`, `Einstellung geändert: Liste bleibt bei ${sc} px`);
    // Rohteil im Bild: Knopf am Bildrand öffnet die Einrichtung mit Pfeilen, der Ring dreht das Rohteil
    await js("document.getElementById('nav-rohteil').click()"); await wait(400);
    await check("__fw.S.sel.kind === 'setup' && __fw.viewer.gizmoMode === 'translate' && document.getElementById('nav-rohteil').classList.contains('on')", 'Knopf am Bildrand: Einrichtung offen, Pfeile im Bild');
    await js("[...document.querySelectorAll('#props button')].find(b => b.textContent.includes('Im Bild drehen')).click()"); await wait(300);
    await js("(() => { const V = __fw.viewer; V.tc.dispatchEvent({ type: 'dragging-changed', value: true }); V.tcObj.rotation.z = Math.PI / 6; V.tc.dispatchEvent({ type: 'objectChange' }); V.tc.dispatchEvent({ type: 'dragging-changed', value: false }); })()"); await wait(600);
    await check("__fw.S.project.stock.rot === 30 && __fw.viewer.gizmoMode === 'rotate' && __fw.viewer.groups.stock.rotation.z === 0", 'Ring gedreht: Rohteil 30°, Vorschau zurückgesetzt');
    await js("__fw.api.setStockRotation(0); document.getElementById('nav-rohteil').click()"); await wait(300);
    await check('!__fw.viewer.gizmoMode && __fw.S.project.stock.rot === 0', 'Knopf erneut: Ring weg, Drehung zurück');
    // Rohteil selbst drehen wie das Modell: Knopf „Y 90°“, Feld „Rohteil um Z“, Zurücksetzen
    await js("[...document.querySelectorAll('#props .fld')].find(f => f.textContent.startsWith('Rohteil drehen')).querySelectorAll('button')[1].click()"); await wait(400);
    await js("(() => { const i = [...document.querySelectorAll('#props .fld')].find(f => f.textContent.startsWith('Rohteil um Z')).querySelector('input'); i.value = '30'; i.dispatchEvent(new Event('change')); })()"); await wait(400);
    await check("JSON.stringify(__fw.S.project.stock.srot) === '[0,90,30]' && __fw.api.stockBox().type === 'solid' && __fw.viewer.groups.stock.children.length === 2", 'Rohteil Y 90° + Z 30°: gedrehter Körper gezeichnet');
    await js("[...document.querySelectorAll('#props button')].find(b => b.textContent === 'Zurücksetzen' && b.closest('.grp').querySelector('.gt').textContent.endsWith('Rohteil')).click()"); await wait(400);
    await check("__fw.api.stockBox().type === 'box'", 'Rohteil-Drehung zurückgesetzt');
    // Ausrichten: Mitte Z, bündig links, ganz mittig; liegendes Rundmaterial: Modell ragt oben heraus, mittig passt es
    const gaps = "(() => { const st = __fw.api.stockBox(), mb = __fw.S.project.model.box; return { l: mb.xmin - st.xmin, r: st.xmax - mb.xmax, f: mb.ymin - st.ymin, b: st.ymax - mb.ymax, t: st.zmax - mb.zmax, u: mb.zmin - st.zmin }; })()";
    const clickB = (t) => js(`[...document.querySelectorAll('#props button')].find(b => b.textContent === ${JSON.stringify(t)}).click()`);
    await clickB('Mitte Z'); await wait(400);
    await check(`(() => { const g = ${gaps}; return Math.abs(g.t - g.u) < 0.01 && g.t > 0.4; })()`, 'Mitte Z: oben = unten');
    await clickB('⇤ Links'); await wait(400);
    await check(`(() => { const g = ${gaps}; return Math.abs(g.l) < 0.01 && g.r > 3; })()`, 'Links bündig: Abstand links 0');
    await clickB('⌖ Mittig'); await wait(400);
    await check(`(() => { const g = ${gaps}; return Math.abs(g.l - g.r) < 0.01 && Math.abs(g.f - g.b) < 0.01 && Math.abs(g.t - g.u) < 0.01; })()`, 'Mittig: in X, Y und Z mittig');
    await js("(() => { const so = __fw.S.project.stock; Object.assign(so, { mode: 'cyl', cylAxis: 'x', diameter: 50, height: 70, offTop: 1, dx: 0, dy: 0, dz: 0 }); __fw.api.stockChanged(); })()"); await wait(500);
    await check("!!document.querySelector('#props .note.warn') && [...document.querySelectorAll('#props .note.warn')].some(n => n.textContent.includes('ragt'))", 'liegendes Rundmaterial oben bündig: Modell ragt heraus (Ecken außerhalb des Kreises)');
    await clickB('⌖ Mittig'); await wait(400);
    await check("![...document.querySelectorAll('#props .note.warn')].some(n => n.textContent.includes('ragt'))", 'Mittig (auf die Achse): Modell passt, keine Warnung');
    await js("(() => { Object.assign(__fw.S.project.stock, { mode: 'offset', cylAxis: 'z', dx: 0, dy: 0, dz: 0 }); __fw.api.stockChanged(); })()"); await wait(300);
    // Stützbolzen: automatisch setzen, im Bild sichtbar, im Bild dazusetzen, eine entfernen; Rechner bekommt sie mit
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    const ver0 = await js('__fw.S.setupVer');
    await js("document.getElementById('support-auto').click()"); await wait(600);
    await check(`__fw.S.project.supports.items.length === 4 && __fw.viewer.groups.supports.children.length === 4 && __fw.S.setupVer > ${ver0}`, 'Stützbolzen automatisch: 4 Stützen, im Bild, Rechner neu eingerichtet');
    await check("__fw.S.project.supports.items.every(s => s.len > 0.5 && s.w > 0 && s.hgt > 0)", 'Stützbolzen: Länge bis zum Rohteilrand, Größe gesetzt');
    await js("document.getElementById('support-pick').click()"); await wait(300);
    await js("(() => { const b = __fw.api.stockBox(); __fw.viewer.modeCb.onPick({ p: { x: 30, y: 39, z: 10 } }); })()"); await wait(500);
    await check("__fw.S.pickMode === 'support' && __fw.S.project.supports.items.length === 5 && __fw.viewer.groups.supports.children.length === 5", 'Stützbolzen im Bild gesetzt (5.)');
    await js("document.getElementById('support-pick').click()"); await wait(300);
    await js("[...document.querySelectorAll('#support-grp .supitem button')].find(b => b.textContent === '✕').click()"); await wait(500);
    await check("__fw.S.project.supports.items.length === 4 && __fw.viewer.groups.supports.children.length === 4 && !__fw.S.pickMode", 'Stütze entfernt');
    await shot('69_stuetzen');
    await js("[...document.querySelectorAll('#support-grp button')].find(b => b.textContent.includes('Alle entfernen')).click()"); await wait(400);
    await check("__fw.S.project.supports.items.length === 0 && __fw.viewer.groups.supports.children.length === 0", 'alle Stützen entfernt');
    console.log(fails ? `${fails} FEHLER` : 'UI-Operationentest bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
