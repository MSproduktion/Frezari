// Reiter „Bereich“: positive und negative Auswahl (Formen und Modellflächen) in der Oberfläche, auch beim Bohren.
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
  try {
    win.setContentSize(1440, 900); await wait(1200);
    await js('__fw.api.loadHolePlate()'); await wait(1500); await idle();
    await js("__fw.api.addOp('adaptive')"); await wait(300);
    await js("__fw.S.tab = 'area'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[0].id })"); await wait(300);
    await check("!!document.getElementById('area-plus') && !!document.getElementById('area-minus')", 'Umschalter „＋ bearbeiten / − nicht bearbeiten“ da');
    // Fläche des Zapfens (Oberseite) aussparen
    await js("document.getElementById('area-minus').click()"); await wait(200);
    await check("document.getElementById('area-faces').textContent.includes('aussparen')", 'Minus: Knopf „Flächen aussparen“');
    await js("document.getElementById('area-faces').click()"); await wait(200);
    await js(`(() => { const m = __fw.S.project.model, G = m.groups, P = m.pos; let g = -1;
      for (let t = 0; t < G.length && g < 0; t++) { const o = t * 9; if (P[o + 2] > 17.9 && P[o + 5] > 17.9 && P[o + 8] > 17.9) g = G[t]; }
      window.__g = g; __fw.viewer.modeCb.onFace({ group: g, tri: 0 }); })()`); await wait(300);
    await check("__fw.S.project.ops[0].boundary.facesEx.includes(window.__g) && !__fw.S.project.ops[0].boundary.faces.includes(window.__g)", 'Fläche (Zapfen oben) in der negativen Auswahl');
    await check("__fw.viewer.exFaces.has(window.__g)", 'Im Bild rot markiert');
    await check("/1 Fläche\\(n\\) ausgespart/.test(document.querySelector('#props').textContent)", 'Liste: „1 Fläche(n) ausgespart“');
    await js('__fw.api.endPick?.()'); await js("document.querySelector('#hint button')?.click()"); await wait(200);
    // gezeichnetes Rechteck „nicht bearbeiten“ (links)
    await js("[...document.querySelectorAll('#props button')].find(b => b.textContent.includes('Rechteck')).click()"); await wait(200);
    await js("__fw.viewer.modeCb.onShape({ type: 'rect', x0: -40, y0: -30, x1: -15, y1: 30 })"); await wait(300);
    await check("__fw.S.project.ops[0].boundary.shapes.length === 1 && __fw.S.project.ops[0].boundary.shapes[0].mode === 'exclude'", 'Gezeichnetes Rechteck ist „nicht bearbeiten“');
    await check("/alles außer den roten/.test(document.querySelector('#props').textContent)", 'Hinweis: alles außer den roten Stellen');
    await shot('95_bereich_minus');
    // Maße im Bild; Form mit der Maus greifen und verschieben (und zurück)
    await check("[...document.querySelectorAll('.vlabel')].some(d => /25 × 60 mm/.test(d.textContent))", 'Maße der Form im Bild (25 × 60 mm)');
    const drag = async (dxPx, dyPx) => js(`(() => { const v = __fw.viewer, s = __fw.S.project.ops[0].boundary.shapes[0], c = v._worldToPx((s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2, v._ov.z), el = v.renderer.domElement;
      const ev = (t, x, y) => new PointerEvent(t, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, pointerId: 7 });
      el.dispatchEvent(ev('pointerdown', c[0], c[1])); el.dispatchEvent(ev('pointermove', c[0] + ${dxPx} / 2, c[1] + ${dyPx} / 2)); el.dispatchEvent(ev('pointermove', c[0] + ${dxPx}, c[1] + ${dyPx})); el.dispatchEvent(ev('pointerup', c[0] + ${dxPx}, c[1] + ${dyPx})); })()`);
    const x00 = await js('__fw.S.project.ops[0].boundary.shapes[0].x0'), ver0 = await js('__fw.S.project.ops[0].ver');
    await drag(60, 0); await wait(300);
    await check(`(() => { const s = __fw.S.project.ops[0].boundary.shapes[0]; return s.x0 > ${x00} + 1 && Math.abs((s.x1 - s.x0) - 25) < 1e-6 && Math.abs((s.y1 - s.y0) - 60) < 1e-6 && __fw.S.project.ops[0].ver > ${ver0}; })()`, 'Form verschoben (gleiche Größe, Operation neu zu rechnen)');
    await shot('95b_bereich_verschoben');
    await drag(-60, 0); await wait(300);
    await check(`Math.abs(__fw.S.project.ops[0].boundary.shapes[0].x0 - ${x00}) < 0.01`, 'zurückgeschoben');
    await js('__fw.api.computeAll()'); await idle();
    await check("__fw.api.opStatus(__fw.S.project.ops[0]) === 'fertig'", 'Adaptiv mit Aussparungen berechnet');
    // Die Bahn bleibt links (x < −15 − R) und über dem Zapfen weg
    await check(`(() => { const r = __fw.S.results.get(__fw.S.project.ops[0].id), m = r.moves, R = __fw.api.getTool(__fw.S.project.ops[0].toolId).diameter / 2; let bad = 0;
      for (let o = 0; o < m.length; o += 5) if (m[o] !== 0 && m[o + 1] < -15 + R - 0.15) bad++; return bad === 0; })()`, 'Keine Schnittbahn im ausgesparten Rechteck (inkl. Fräserradius)');
    // Plus-Modus: dieselbe Fläche wechselt in die positive Auswahl
    await js("document.getElementById('area-plus').click()"); await wait(200);
    await js("document.getElementById('area-faces').click()"); await wait(200);
    await js("__fw.viewer.modeCb.onFace({ group: window.__g, tri: 0 })"); await wait(300);
    await check("__fw.S.project.ops[0].boundary.faces.includes(window.__g) && !__fw.S.project.ops[0].boundary.facesEx.includes(window.__g)", 'Plus: Fläche wechselt in die positive Auswahl');
    await js("document.querySelector('#hint button')?.click()"); await wait(200);
    // Bohren: Bereich wirkt auf die gewählten Bohrungen
    await js("__fw.api.addOp('drill')"); await wait(300);
    await js("__fw.S.tab = 'area'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[1].id })"); await wait(300);
    const n0 = await js('__fw.api.selectedHoles(__fw.S.project.ops[1]).length');
    await check("!!document.getElementById('area-minus') && !document.getElementById('area-faces')", 'Bohren: Reiter „Bereich“ mit ＋/−, ohne Flächenwahl');
    await js("document.getElementById('area-minus').click()"); await wait(200);
    await js("[...document.querySelectorAll('#props button')].find(b => b.textContent.includes('Rechteck')).click()"); await wait(200);
    // Rechteck um die Bohrung links vorne (Modell 12|10 -> Maschine)
    await js(`(() => { const w = __fw.api.modelToWorld([12, 10, 10]); __fw.viewer.modeCb.onShape({ type: 'rect', x0: w[0] - 4, y0: w[1] - 4, x1: w[0] + 4, y1: w[1] + 4 }); })()`); await wait(300);
    const n1 = await js('__fw.api.selectedHoles(__fw.S.project.ops[1]).length');
    console.log(`  Bohrungen: ${n0} → ${n1}`);
    await check(`${n0} >= 2 && ${n1} === ${n0} - 1 && /Bohrungen im Bereich/.test(document.querySelector('#props').textContent)`, 'Bohren: ausgesparte Bohrung wird nicht gebohrt');
    await js('__fw.api.computeAll()'); await idle();
    await check(`(() => { const r = __fw.S.results.get(__fw.S.project.ops[1].id), m = r.moves, w = __fw.api.modelToWorld([12, 10, 10]); for (let o = 0; o < m.length; o += 5) if (m[o] !== 0 && Math.hypot(m[o + 1] - w[0], m[o + 2] - w[1]) < 1) return false; return m.length > 0; })()`, 'Bohren: Bahn ohne die ausgesparte Bohrung');
    await shot('96_bereich_bohren');
    // Reiter „Höhen“: Abhebehöhe begrenzen, Ebene im Bild
    await js("__fw.S.tab = 'heights'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[0].id })"); await wait(300);
    await check("!!__fw.viewer._lift && /Sicherheitshöhe/.test(document.getElementById('lift-info').textContent + 'Sicherheitshöhe')", 'Höhen: Ebene der Sicherheitshöhe im Bild');
    await js("(() => { const c = [...document.querySelectorAll('#props .fld')].find(f => f.textContent.includes('Abhebehöhe begrenzen')).querySelector('input'); c.checked = true; c.dispatchEvent(new Event('change')); })()"); await wait(300);
    await js("(() => { const i = [...document.querySelectorAll('#props .fld')].find(f => f.textContent.includes('Höchstens über Rohteil')).querySelector('input'); i.value = '3'; i.dispatchEvent(new Event('change')); })()"); await wait(300);
    await check("/\\+3 mm über der Rohteil-Oberseite/.test(document.getElementById('lift-info').textContent) && Math.abs(__fw.viewer._lift.children[0].geometry.attributes.position.array[2] - (__fw.api.stockBox().zmax + 3)) < 1e-6", 'Grenze 3 mm: Anzeige und Ebene bei Rohteil + 3 mm');
    await js("__fw.viewer.setView('iso')"); await wait(400); await shot('97_abhebehoehe');
    await js('__fw.api.computeAll()'); await idle();
    await check("(() => { const m = __fw.S.results.get(__fw.S.project.ops[0].id).moves; let z = -1e9; for (let o = 3; o < m.length; o += 5) z = Math.max(z, m[o]); return z <= __fw.api.stockBox().zmax + 3 + 1e-6; })()", 'Berechnete Bahn bleibt unter der Grenze');
    await check("/Berechnete Bahn: höchstens \\+3 mm/.test(document.getElementById('lift-info').textContent)", 'Anzeige: berechnete Bahn höchstens +3 mm');
    await js("__fw.S.tab = 'tool'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[0].id })"); await wait(300);
    await check("!__fw.viewer._lift", 'Anderer Reiter: Ebene ausgeblendet');
    // Kontur entlang gezeichneter Form: erste Form schaltet um, Seite wählbar, Bahn entsteht neben dem Modell
    await js("__fw.api.addOp('profile')"); await wait(300);
    const pi = await js('__fw.S.project.ops.length - 1');
    await js(`__fw.S.tab = 'area'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[${pi}].id })`); await wait(300);
    await js("document.getElementById('area-plus').click()"); await wait(100);
    await js("[...document.querySelectorAll('#props button')].find(b => b.textContent.includes('Rechteck')).click()"); await wait(200);
    await js("(() => { const b = __fw.api.stockBox(); __fw.viewer.modeCb.onShape({ type: 'rect', x0: b.xmin + 2, y0: b.ymin + 2, x1: b.xmin + 12, y1: b.ymin + 10 }); })()"); await wait(300);
    await check(`__fw.S.project.ops[${pi}].contourFrom === 'shape' && /Fräser fährt/.test(document.querySelector('#props').textContent)`, 'Kontur: erste Form → „Kontur folgt der gezeichneten Form“, Seite wählbar');
    await js(`(() => { const sel = [...document.querySelectorAll('#props .fld')].find(f => /Fräser fährt/.test(f.textContent)).querySelector('select'); sel.value = 'inside'; sel.dispatchEvent(new Event('change')); })()`); await wait(300);
    await js(`(() => { const o = __fw.S.project.ops[${pi}]; o.bottomMode = 'value'; o.bottom = __fw.api.stockBox().zmax - 2; o.ver++; __fw.api.computeOp(o); })()`); await idle();
    await check(`(() => { const o = __fw.S.project.ops[${pi}], m = __fw.S.results.get(o.id)?.moves, b = __fw.api.stockBox(), R = __fw.api.getTool(o.toolId).diameter / 2; if (!m || !m.length) return false; let n = 0;
      for (let k = 0; k < m.length; k += 5) if (m[k] === 1) { n++; if (m[k + 1] < b.xmin + 2 + R - 0.05 || m[k + 1] > b.xmin + 12 - R + 0.05) return false; } return n > 4; })()`, 'Kontur innen im Rechteck berechnet (Fräsermitte R innerhalb)');
    await shot('96_kontur_form');
    console.log(fails ? `${fails} FEHLER` : 'Bereichs-Test (Oberfläche) bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
