// Kontur ab Kante in der Oberfläche: „Kontur folgt: angeklickten Kanten“, Kanten im Bild anklicken (Zapfen, Bohrung),
// Tiefe je Kante, Tiefen-Ebenen im Reiter „Höhen“, Rechnen, Prüfen ohne Verletzung, Speichern/Laden.
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const idle = async (max = 240000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob && !!__fw.S.gridInfo')) return; await wait(250); } throw new Error('Zeitüberschreitung'); };
  const shot = async (name) => { await wait(300); fs.writeFileSync(path.join(OUT, name + '.png'), (await wc.capturePage()).toPNG()); console.log('Bild', name); };
  let fails = 0;
  const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
  const fld = (label) => `[...document.querySelectorAll('#props .pbody .fld')].find(f => f.querySelector('label')?.textContent.replace('✕', '').trim().startsWith(${JSON.stringify(label)}))`;
  const op = '__fw.S.project.ops[0]';
  try {
    win.setContentSize(1440, 900); await wait(1500);
    await js('__fw.api.loadHolePlate()'); await wait(1500); await idle();
    await js(`(() => { __fw.api.addOp('profile'); const o = ${op}, t = __fw.S.library.find(t => t.type === 'flat' && Math.abs(t.diameter - 3.175) < 0.01); o.toolId = t.id; o.stepdown = 2; o.ver++; __fw.S.tab = 'area'; __fw.api.selectNode({ kind: 'op', id: o.id }); })()`); await wait(400);
    await js(`(() => { const s = ${fld('Kontur folgt')}.querySelector('select'); s.value = 'edges'; s.dispatchEvent(new Event('change')); })()`); await wait(400);
    ok(await js(`${op}.contourFrom === 'edges' && !!document.getElementById('pedge-pick') && !${fld('Welche Wände')}`), 'Kontur folgt „angeklickten Kanten“: Knopf zum Wählen, „Welche Wände“ ausgeblendet');
    ok(await js(`/Noch keine Kante/.test(document.querySelector('#props .pbody').textContent)`), 'Hinweis: noch keine Kante');
    // „angeklickten Kanten“ gewählt: Auswahl im Bild startet sofort, unten die Leiste „Auswahl fertig“
    await wait(300);
    ok(await js("__fw.S.pickMode === 'pedges' && document.getElementById('pickbar')?.classList.contains('on') && !!document.getElementById('pick-done')"), 'Auswahl startet sofort, unten Knopf „Auswahl fertig“');
    const n = await js('__fw.viewer._edges?.length || 0');
    ok(await js("__fw.S.pickMode === 'pedges'") && n === 8, `Kanten im Bild: ${n} (4 Außenkanten, 3 Bohrungen, Zapfen)`);
    // Zapfen (Kreis um 48,20 nach Weltkoordinaten) und eine Bohrung Ø5 anklicken
    const idx = await js(`(() => { const E = __fw.viewer._edges, w = (q) => __fw.api.modelToWorld(q);
      const near = (e, q) => { const p = w(q); let d = 1e9; for (let i = 0; i < e.Q.length; i += 3) d = Math.min(d, Math.hypot(e.Q[i] - p[0], e.Q[i + 1] - p[1])); return d; };
      return { boss: E.findIndex(e => e.kind === 'circle' && !e.hole && near(e, [52, 20, 18]) < 0.05), hole: E.findIndex(e => e.kind === 'circle' && e.hole && near(e, [14.5, 10, 10]) < 0.05) }; })()`);
    ok(idx.boss >= 0 && idx.hole >= 0, `Zapfen und Bohrung gefunden (${JSON.stringify(idx)})`);
    await js(`__fw.viewer.modeCb.onEdge(${idx.boss}); __fw.viewer.modeCb.onEdge(${idx.hole})`); await wait(300);
    ok(await js(`${op}.edgeSel.length === 2 && __fw.viewer._edges[${idx.boss}].on.every(v => v) && __fw.viewer._edges[0].on.every(v => !v)`), 'zwei Kanten gewählt (gold), andere nicht');
    ok(await js(`!!${fld('Zapfen Ø8')} && !!${fld('Bohrung Ø5')}`), 'Liste: „Zapfen Ø8“ und „Bohrung Ø5“');
    await js(`__fw.viewer.modeCb.onEdge(${idx.boss})`); await wait(200);
    ok(await js(`${op}.edgeSel.length === 1`), 'nochmal klicken: abgewählt');
    await js(`__fw.viewer.modeCb.onEdge(${idx.boss})`); await wait(200);
    // Bohrung: eigene Tiefe 4 mm; Standard 3 mm
    await js(`(() => { const i = ${fld('Bohrung Ø5')}.querySelector('input'); i.value = '4'; i.dispatchEvent(new Event('change')); })()`); await wait(200);
    ok(!(await js(`!!${fld('Tiefe ab Kante')}`)), 'Reiter Bereich: nur die Kantenliste, die gemeinsame Tiefe steht im Reiter Höhen');
    await shot('kk1_kanten_gewaehlt');
    ok(await js("/2 Kante\\(n\\) gewählt/.test(document.querySelector('#pickbar .pb-n').textContent)"), 'Leiste unten: „2 Kante(n) gewählt“');
    await js("document.getElementById('pick-done').click()"); await wait(300);
    ok(await js("!__fw.S.pickMode && !__fw.viewer._edges && !document.getElementById('pickbar').classList.contains('on')"), '„Auswahl fertig“: Kantenansicht und Leiste aus');
    // gemeinsame Tiefe im Reiter Höhen; dort keine zweite Kantenliste
    await js(`__fw.S.tab = 'heights'; __fw.api.selectNode({ kind: 'op', id: ${op}.id })`); await wait(400);
    ok(await js(`!${fld('Zapfen Ø8')} && !${fld('Bohrung Ø5')} && document.querySelector('#props .pbody').textContent.includes('2 Kante(n) gewählt, davon 1 mit eigener Tiefe')`), 'Reiter Höhen: keine Kantenliste, nur Anzahl (2 Kanten, 1 mit eigener Tiefe)');
    await js(`(() => { const i = ${fld('Tiefe ab Kante')}.querySelector('input'); i.value = '3'; i.dispatchEvent(new Event('change')); })()`); await wait(300);
    ok(await js(`${op}.edgeDepth === 3 && ${op}.edgeSel.some(s => s.depth === 4) && ${op}.edgeSel.some(s => s.depth == null)`), 'Tiefe ab Kante 3 mm, Bohrung eigene 4 mm');
    // Reiter Bahnen: weder „Kontur folgt“ noch Kanten (stehen nur im Reiter Bereich)
    await js(`__fw.S.tab = 'passes'; __fw.api.selectNode({ kind: 'op', id: ${op}.id })`); await wait(400);
    ok(await js(`!${fld('Kontur folgt')} && !${fld('Zapfen Ø8')} && !!${fld('Zustelltiefe')}`), 'Reiter Bahnen: keine doppelte Auswahl „Kontur folgt“ und keine Kantenliste');
    // Reiter Bereich: nur Kontur folgt, Kanten, Körper – keine Formen/Flächen/„Fräser darf“
    await js(`__fw.S.tab = 'area'; __fw.api.selectNode({ kind: 'op', id: ${op}.id })`); await wait(400);
    ok(await js(`!!document.getElementById('pedge-pick') && !document.getElementById('area-faces') && !${fld('Fräser darf')} && /Kanten sind der Bereich/.test(document.querySelector('#props .pbody').textContent)`), 'Reiter Bereich: Kantenwahl, keine Formen/Flächen/„Fräser darf“');
    await shot('kk1b_bereich');
    // eine früher gewählte Fläche im Bereich stört nicht
    await js(`${op}.boundary.faces = [__fw.S.project.model.groups[0]]`);
    // Reiter Höhen: statt Ober-/Unterkante die Tiefe ab Kante, mit Ebenen unter den Kanten
    await js(`__fw.S.tab = 'heights'; __fw.api.selectNode({ kind: 'op', id: ${op}.id })`); await wait(500);
    ok(await js(`!${fld('Oberkante')} && !!${fld('Tiefe ab Kante')}`), 'Reiter Höhen: Tiefe ab Kante statt Ober-/Unterkante');
    const pl = await js("(__fw.viewer._depthPl?.children || []).filter(c => c.isMesh).length");
    ok(pl === 2, `zwei Tiefen-Ebenen (Zapfen 3 mm, Bohrung 4 mm): ${pl}`);
    await shot('kk2_ebenen');
    // rechnen und prüfen
    await js('__fw.api.computeAll()'); await idle();
    ok(await js(`__fw.api.opStatus(${op}) === 'fertig'`), 'berechnet');
    const r = await js(`(() => { const r = __fw.S.results.get(${op}.id), M = r.moves, w = (q) => __fw.api.modelToWorld(q), b = w([48, 20, 18]), hl = w([12, 10, 10]), o = w([12, 30, 10]);
      let boss = 0, hole = 0, other = 0, zb = 1e9, zh = 1e9;
      for (let i = 0; i < M.length; i += 5) { if (M[i] !== 1) continue; const x = M[i + 1], y = M[i + 2], z = M[i + 3];
        if (Math.hypot(x - b[0], y - b[1]) < 7) { boss++; zb = Math.min(zb, z); } else if (Math.hypot(x - hl[0], y - hl[1]) < 2.5) { hole++; zh = Math.min(zh, z); } else other++; }
      return { boss, hole, other, db: b[2] - zb, dh: hl[2] - zh, w: r.warnings || [] }; })()`);
    ok(r.boss > 20 && r.hole > 20 && r.other === 0, `Bahn nur am Zapfen und in der Bohrung (${r.boss}/${r.hole}/${r.other})`);
    ok(Math.abs(r.db - 3) < 0.01 && Math.abs(r.dh - 4) < 0.01, `Tiefen ab Kante: Zapfen ${r.db.toFixed(2)} mm, Bohrung ${r.dh.toFixed(2)} mm`);
    await js('__fw.api.verifyAll()'); await wait(500); await idle();
    const v = await js('JSON.stringify({ g: __fw.S.verify?.gouge, e: (__fw.S.verify?.events || []).filter(e => e.type === "eilgang").length })');
    ok(JSON.parse(v).g === 0 && JSON.parse(v).e === 0, `geprüft: keine Bauteilverletzung, kein Eilgang im Material (${v})`);
    await shot('kk3_bahn');
    // Speichern/Laden
    const file = path.join(OUT, 'kontur-kante.fwk');
    await js(`__fw.S.project.file = ${JSON.stringify(file)}; __fw.api.saveProject(false)`); await wait(1500);
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    ok(saved.ops[0].edgeSel.length === 2 && saved.ops[0].contourFrom === 'edges', 'gespeichert: zwei Kanten');
    await js(`window.fw.openPath(${JSON.stringify(file)}).then(f => __fw.api.openFile(f))`); await wait(2500); await idle();
    await js(`__fw.S.tab = 'area'; __fw.api.selectNode({ kind: 'op', id: ${op}.id })`); await wait(400);
    ok(await js(`${op}.edgeSel.length === 2 && !!${fld('Zapfen Ø8')} && !/nicht mehr am Modell/.test(document.querySelector('#props .pbody').textContent)`), 'geladen: Kanten wiedergefunden');
    // Rohteil ignorieren: Sicherheitshöhe ab der Kontur (höchste Kante = Zapfen oben)
    await js(`__fw.S.tab = 'heights'; __fw.api.selectNode({ kind: 'op', id: ${op}.id })`); await wait(400);
    await js(`(() => { const c = ${fld('Rohteil ignorieren')}.querySelector('input'); c.checked = true; c.dispatchEvent(new Event('change')); })()`); await wait(400);
    ok(await js(`${op}.ignoreStock === true && !!${fld('Sicherheitshöhe über der Kontur')} && /Rohteil ignoriert/.test(document.getElementById('lift-info')?.textContent || '')`), 'Haken „Rohteil ignorieren“: Sicherheitshöhe über der Kontur, Hinweis');
    await shot('kk5_ignorieren');
    await js('__fw.api.computeAll()'); await idle();
    const q = await js(`(() => { const M = __fw.S.results.get(${op}.id).moves, zb = __fw.api.modelToWorld([48, 20, 18])[2], st = __fw.api.stockBox(); const rp = []; let cmax = -1e9;
      for (let i = 0; i < M.length; i += 5) { if (M[i] === 0) rp.push(M[i + 3]); }
      return { mid: Math.max(...rp.slice(1, -1)), first: rp[0], zb, top: st.zmax }; })()`);
    ok(q.mid <= q.zb + 5 + 0.01 && q.first > q.top, `Wege dazwischen höchstens Kante + 5 (${q.mid.toFixed(2)} ≤ ${(q.zb + 5).toFixed(2)}), Anfang über dem Rohteil (${q.first.toFixed(2)})`);
    await js(`__fw.S.tab = 'area'; __fw.api.selectNode({ kind: 'op', id: ${op}.id })`); await wait(400);
    await shot('kk4_liste');
    await js(`${fld('Zapfen Ø8')}.querySelector('label button').click()`); await wait(300);
    ok(await js(`${op}.edgeSel.length === 1 && !${fld('Zapfen Ø8')} && __fw.api.opStatus(${op}) !== 'fertig'`), '✕ entfernt den Zapfen, Bahn veraltet');
    // Kontur an den Wänden des Modells: Haken außen/innen und „Bohrungen ignorieren“ im Reiter Bereich
    await js(`(() => { const s = ${fld('Kontur folgt')}.querySelector('select'); s.value = 'model'; s.dispatchEvent(new Event('change')); })()`); await wait(400);
    const cb = (l) => `${fld(l)}?.querySelector('input[type=checkbox]')`;
    ok(await js(`!!${cb('Außen bearbeiten')} && ${cb('Außen bearbeiten')}.checked && !${cb('Innen bearbeiten')}.checked && !${fld('Bohrungen ignorieren')}`), 'Wände des Modells: Haken „Außen bearbeiten“ (an) und „Innen bearbeiten“ (aus), „Bohrungen ignorieren“ erst mit innen');
    await js(`(() => { const c = ${cb('Innen bearbeiten')}; c.checked = true; c.dispatchEvent(new Event('change')); })()`); await wait(300);
    ok(await js(`${op}.side === 'all' && !!${fld('Bohrungen ignorieren')} && !${fld('bis Ø')}`), 'außen + innen = alle Wände, „Bohrungen ignorieren“ erscheint');
    await js(`(() => { const c = ${cb('Bohrungen ignorieren')}; c.checked = true; c.dispatchEvent(new Event('change')); })()`); await wait(300);
    await js(`(() => { const i = ${fld('bis Ø')}.querySelector('input'); i.value = '6'; i.dispatchEvent(new Event('change')); })()`); await wait(300);
    ok(await js(`${op}.ignoreHoles === true && ${op}.holeDia === 6`), 'Bohrungen bis Ø6 ignorieren gespeichert');
    await js(`(() => { const c = ${cb('Außen bearbeiten')}; c.checked = false; c.dispatchEvent(new Event('change')); })()`); await wait(300);
    ok(await js(`${op}.side === 'inner'`), 'nur innen');
    await js(`(() => { const o = ${op}; o.boundary.faces = []; o.ver++; })()`);   // Fläche von oben (Kantenmodus) nicht mehr als Bereich
    await js('__fw.api.computeAll()'); await idle();
    const ib = await js(`(() => { const M = __fw.S.results.get(${op}.id)?.moves || [], w = (q) => __fw.api.modelToWorld(q), a = w([12, 10, 10]), b = w([30, 20, 10]); let na = 0, nb = 0, n = 0;
      for (let i = 0; i < M.length; i += 5) if (M[i] === 1) { n++; if (Math.hypot(M[i + 1] - a[0], M[i + 2] - a[1]) < 4) na++; if (Math.hypot(M[i + 1] - b[0], M[i + 2] - b[1]) < 4) nb++; } return { n, na, nb, st: __fw.api.opStatus(${op}) }; })()`);
    ok(ib.na === 0 && ib.nb > 10 && ib.st === 'fertig', `berechnet: Bohrung Ø5 ausgelassen, Ø6,8 umfahren (${JSON.stringify(ib)})`);
    await js(`(() => { const c = ${cb('Innen bearbeiten')}; c.checked = false; c.dispatchEvent(new Event('change')); })()`); await wait(300);
    ok(await js(`${op}.side === 'none' && /Außen und innen aus/.test(document.querySelector('#props .pbody').textContent)`), 'beide aus: Warnung „keine Kontur“');
    await shot('kk6_aussen_innen');
    console.log(fails ? `${fails} FEHLER` : 'Kontur ab Kante (Oberfläche): bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
