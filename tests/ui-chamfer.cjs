// Fase in der Oberfläche: Knopf in der Werkzeugleiste, Reiter „Fase“ mit Zeichnungen an jeder Einstellung, Übersicht,
// Fräserwechsel übernimmt den Winkel, Berechnen nach dem Schruppen/Schlichten, Ergebnis-Zeilen, Prüfung ohne Verletzung.
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const idle = async (max = 900000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob && !!__fw.S.gridInfo')) return; await wait(300); } throw new Error('Zeitüberschreitung'); };
  const shot = async (name) => { await wait(300); const img = await wc.capturePage(); fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG()); console.log('Bild', name); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; };
  try {
    win.setContentSize(1440, 900); await wait(1500);
    await js('__fw.api.loadHolePlate()'); await wait(1500); await idle();
    await check("!!document.getElementById('tb-fase')", 'Knopf „Fase“ in der Werkzeugleiste');
    await check("(() => { const s = document.querySelector('.tbscroll'); return s.scrollWidth <= s.clientWidth + 1; })()", 'Werkzeugleiste passt bei 1440 px');
    // vorher schruppen und schlichten
    await js("__fw.api.addOp('adaptive')"); await wait(200);
    await js("(() => { const o = __fw.S.project.ops[0]; o.finish = true; o.ver++; })()");
    await js("document.getElementById('tb-fase').click()"); await wait(400);
    await check("__fw.S.project.ops.at(-1).type === 'chamfer'", 'Fase angelegt');
    await check("__fw.api.getTool(__fw.S.project.ops.at(-1).toolId).type === 'chamfer' && __fw.S.project.ops.at(-1).chamferAngle === 45", 'Fasenfräser gewählt, Winkel 45° vom Fräser');
    await js("__fw.S.advanced = true; __fw.S.tab = 'chamfer'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops.at(-1).id })"); await wait(400);
    await check("[...document.querySelectorAll('#props .tab')].some(t => t.classList.contains('on') && t.textContent === 'Fase')", 'Reiter „Fase“ offen');
    await check("(() => { const f = [...document.querySelectorAll('#props .pbody .fld')]; return f.length >= 12 && f.every(x => x.classList.contains('hasimg')); })()", 'jede Einstellung im Reiter hat eine Zeichnung');
    await check("/Fasenbreite/.test(document.querySelector('#props .pbody .note').textContent)", 'Übersicht zeigt Fasenbreite');
    await js("document.querySelector('#props .pbody .fld.hasimg').dispatchEvent(new MouseEvent('mouseenter'))"); await wait(300);
    await shot('c1_fase_reiter');
    await js("document.querySelector('#props .pbody .fld.hasimg').dispatchEvent(new MouseEvent('mouseleave'))"); await wait(100);
    // anderer Winkel -> „Winkel vom Fräser“ aus, mehrere Bahnen in der Übersicht
    await js("(() => { const inp = [...document.querySelectorAll('#props .pbody .fld')].find(f => f.querySelector('label').textContent.startsWith('Fasenwinkel')).querySelector('input'); inp.value = '30'; inp.dispatchEvent(new Event('change')); })()"); await wait(400);
    await check("__fw.S.project.ops.at(-1).angleFromTool === false && /Bahnen je Kante/.test(document.querySelector('#props .pbody .note').textContent)", 'eigener Winkel 30°: Winkel vom Fräser aus, Übersicht nennt mehrere Bahnen');
    await shot('c2_fase_30grad');
    await js("(() => { const o = __fw.S.project.ops.at(-1); o.angleFromTool = true; o.chamferAngle = 45; o.ver++; __fw.api.selectNode({ kind: 'op', id: o.id }); })()"); await wait(300);
    // rechnen, Ergebnis, Prüfung
    await js('__fw.api.computeAll()'); await idle();
    await check("__fw.S.project.ops.every(o => __fw.api.opStatus(o) === 'fertig')", 'alle Operationen berechnet');
    const info = await js("JSON.stringify((({ edges, cutLen, stops, passes, mode }) => ({ edges, cutLen: +cutLen.toFixed(1), stops, passes, mode }))(__fw.S.results.get(__fw.S.project.ops.at(-1).id).info))");
    console.log('  Fase:', info, 'Hinweise:', await js("(__fw.S.results.get(__fw.S.project.ops.at(-1).id).warnings || []).join(' | ') || '-'"));
    await check("__fw.S.results.get(__fw.S.project.ops.at(-1).id).info.edges > 0 && __fw.S.results.get(__fw.S.project.ops.at(-1).id).info.cutLen > 50", 'Kanten gefast');
    await js("__fw.S.tab = 'tool'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops.at(-1).id })"); await wait(400);
    await check("/Gefaste Kanten/.test(document.querySelector('#props').textContent)", 'Ergebnis zeigt gefaste Kanten');
    await shot('c3_fase_ergebnis');
    await js('__fw.api.verifyAll()'); await idle();
    console.log('  Prüfung: Verletzung', await js('__fw.S.verify.gouge'), 'Ereignisse', await js('__fw.S.verify.events.length'));
    await check('__fw.S.verify.gouge === 0', 'Prüfung: keine Bauteilverletzung (Fase ist gewollt)');
    await check("!__fw.S.verify.events.some(e => e.type === 'eilgang' || e.type === 'schaft')", 'Prüfung: kein Eilgang im Material, keine Schaftberührung');
    await shot('c4_fase_pruefung');
    // Kanten im Bild wählen: Liste erscheint, eine Kante anklicken = abgewählt, manuell = nur angeklickte
    await js("__fw.S.tab = 'chamfer'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops.at(-1).id })"); await wait(400);
    await check("!!document.getElementById('edge-pick')", 'Knopf „Kanten im Bild wählen“');
    await js("document.getElementById('edge-pick').click()"); await wait(300);
    { const t = Date.now(); while (Date.now() - t < 60000 && !(await js('!!(__fw.viewer._edges && __fw.viewer._edges.length)'))) await wait(300); }
    const nE = await js('(__fw.viewer._edges || []).length');
    await check('__fw.S.pickMode === "edges" && __fw.viewer._edges.length > 4 && __fw.viewer._edges.every(e => e.on.some(v => v) || !e.auto.some(v => v))', `Kanten im Bild: ${nE}, gefundene gold`);
    await js("__fw.viewer.setView('top')"); await wait(400);
    // oberste Kante (Zapfen) in ihrer Mitte anklicken
    const clickEdge = async () => js(`(() => {
      const V = __fw.viewer, E = V._edges, cv = V.renderer.domElement;
      let best = 0; E.forEach((e, i) => { if (e.mid[2] > E[best].mid[2]) best = i; });
      const e = E[best], p = V.worldToScreen({ x: e.mid[0], y: e.mid[1], z: e.mid[2] });
      cv.dispatchEvent(new PointerEvent('pointermove', { clientX: p[0], clientY: p[1], bubbles: true }));
      cv.dispatchEvent(new PointerEvent('pointerdown', { clientX: p[0], clientY: p[1], button: 0, bubbles: true }));
      return best;
    })()`);
    const i1 = await clickEdge(); await wait(300);
    await check(`__fw.S.project.ops.at(-1).edgeSkip.length === 1 && !__fw.viewer._edges[${i1}].on.some(v => v)`, 'Klick auf eine Kante: abgewählt (hell)');
    await check("/1 Kante\\(n\\) abgewählt/.test(document.querySelector('#props').textContent)", 'Anzeige: 1 Kante abgewählt');
    await shot('c5_kanten_abgewaehlt');
    await js("document.getElementById('edge-manual').click()"); await wait(400);
    await check('__fw.S.project.ops.at(-1).edgeMode === "manual" && __fw.viewer._edges.every(e => !e.on.some(v => v))', 'manuell: noch keine Kante gold');
    const i2 = await clickEdge(); await wait(300);
    await check(`__fw.S.project.ops.at(-1).edgePick.length === 1 && __fw.viewer._edges[${i2}].on.every((v, k) => v || !__fw.viewer._edges[${i2}].sharp[k])`, 'manuell: angeklickte Kante gold');
    await shot('c6_kanten_manuell');
    await js("document.getElementById('edge-pick').click()"); await wait(300);
    await check('!__fw.S.pickMode && !__fw.viewer._edges', 'Fertig: Kantenanzeige weg');
    await js('__fw.api.computeAll()'); await idle();
    await check("__fw.S.results.get(__fw.S.project.ops.at(-1).id).info.edges === 1", 'manuell gerechnet: genau eine Kante gefast');
    await shot('c7_kanten_manuell_bahn');
    // „Manuell“ anklicken (ohne laufende Auswahl): Kanten erscheinen sofort, unten „Auswahl fertig“ beendet
    await js("__fw.S.tab = 'chamfer'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops.at(-1).id })"); await wait(400);
    await js("document.getElementById('edge-auto').click()"); await wait(400);
    await check('!__fw.S.pickMode', 'Automatisch: keine Auswahl im Bild');
    await js("document.getElementById('edge-manual').click()"); await wait(400);
    { const t = Date.now(); while (Date.now() - t < 60000 && !(await js('!!(__fw.viewer._edges && __fw.viewer._edges.length)'))) await wait(300); }
    await check("__fw.S.pickMode === 'edges' && __fw.viewer._edges.length > 4 && document.getElementById('pickbar').classList.contains('on') && /1 Kante/.test(document.querySelector('#pickbar .pb-n').textContent)", 'Manuell: Kanten sofort im Bild, unten „1 Kante(n) gewählt“ + „Auswahl fertig“');
    await shot('c8_manuell_sofort');
    await js("document.getElementById('pick-done').click()"); await wait(300);
    await check("!__fw.S.pickMode && !__fw.viewer._edges && !document.getElementById('pickbar').classList.contains('on')", '„Auswahl fertig“: Auswahl beendet');
    console.log(fails ? `${fails} FEHLER` : 'Fasen-Oberflächentest bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
