// Mehrere Teile mit Negativ-Aufnahme (Nutzerwunsch 02.12.2026): Seite 1 mit mehreren Teilen in einem Rohteil, Aufnahme
// mit mehreren Taschen, Teil 2 bearbeitet die Teile in den gewählten Taschen. Prüfung unabhängig von der Rechnung: Die
// Zapfen-Oberseite jedes gewählten Teils liegt in Teil 2 – in NC-Koordinaten – genau auf dem tiefsten Boden einer Tasche
// der Aufnahme (NC-Koordinaten der Aufnahme). Dazu: Rohteil von Teil 2 = nur ein Teil, Auswahl, NC-Code, Prüfung.
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const idle = async (max = 600000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob && !!__fw.S.gridInfo')) return; await wait(300); } throw new Error('Zeitüberschreitung'); };
  const shot = async (name) => { await wait(400); fs.writeFileSync(path.join(OUT, name + '.png'), (await wc.capturePage()).toPNG()); console.log('Bild', name); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; };
  const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
  const fld = (grp, label) => `[...document.querySelectorAll('${grp} .fld')].find(x => x.querySelector('label')?.textContent === '${label}')`;
  const bossNc = () => js("(() => { const w = __fw.api.modelToWorld([48, 20, 18]), o = __fw.api.originPoint(); return [w[0] - o[0], w[1] - o[1], w[2] - o[2]]; })()");
  // tiefste Taschenböden (je Tasche liegt dort eine Zapfen-Oberseite auf): Mitten der Gruppen, NC-Koordinaten der Aufnahme
  const floorsNc = () => js(`(() => { const P = __fw.S.project.model.pos; let zb = 1e9; for (let i = 2; i < P.length; i += 3) zb = Math.min(zb, P[i]);
    let z0 = 1e9; for (let i = 2; i < P.length; i += 3) if (P[i] > zb + 0.01) z0 = Math.min(z0, P[i]);
    const G = []; for (let i = 0; i < P.length; i += 3) if (P[i + 2] > zb + 0.01 && P[i + 2] < z0 + 0.005) { let g = G.find(q => Math.hypot(q.x - P[i], q.y - P[i + 1]) < 20); if (!g) G.push(g = { x: P[i], y: P[i + 1], x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 }); g.x0 = Math.min(g.x0, P[i]); g.x1 = Math.max(g.x1, P[i]); g.y0 = Math.min(g.y0, P[i + 1]); g.y1 = Math.max(g.y1, P[i + 1]); }
    const o = __fw.api.originPoint(); return G.map(g => [(g.x0 + g.x1) / 2 - o[0], (g.y0 + g.y1) / 2 - o[1], z0 - o[2]]).sort((a, b) => a[1] - b[1] || a[0] - b[0]); })()`);
  const ncX = () => js("(() => { let x0 = 1e9, x1 = -1e9; for (const l of window.__fw.lastNc.split('\\n')) { if (!/^G[01]\\b|^X/.test(l)) continue; const m = /X(-?[0-9.]+)/.exec(l); if (m) { const v = +m[1]; x0 = Math.min(x0, v); x1 = Math.max(x1, v); } } return [x0, x1]; })()");
  try {
    win.setContentSize(1440, 900); await wait(1500);
    await js('__fw.api.loadHolePlate()'); await wait(1500); await idle();
    // Seite 1: zwei Teile in einem Rohteil (nur das Modell kopiert), Abstand 8 mm
    await js("(() => { const p = __fw.S.project, b = __fw.api.stockBox(); p.copies = { on: true, mode: 'model', nx: 2, ny: 1, gapX: 8, gapY: 8, order: 'op' }; Object.assign(p.stock, { mode: 'fixed', sizeX: 2 * 60 + 8 + 8, sizeY: b.ymax - b.ymin, sizeZ: b.zmax - b.zmin, dx: 34, dy: 0 }); for (const o of p.ops) o.ver++; __fw.api.stockChanged(); })()"); await wait(800); await idle();
    await check("!document.getElementById('copies-out') && __fw.api.modelCopyOffsets().length === 2", 'Seite 1: zwei Teile im Rohteil');
    await js("__fw.api.addOp('adaptive')"); await wait(300);
    const st1 = await js('(() => { const b = __fw.api.stockBox(); return b.xmax - b.xmin; })()');
    // Aufnahme, um Y gewendet; „Mehrere Taschen“ anklicken → Anzahl wie die Teile auf Seite 1 (2 × 1)
    await js('__fw.api.createNest()'); await wait(1500); await idle();
    await js("(() => { const p = __fw.S.project; Object.assign(p.nest.cfg, { depth: 12, flip: 'y', gapZ: 0.2 }); __fw.api.nestChanged(); p.origin = 'top-fl'; p.originEdge = [0, 0, 0]; __fw.api.selectNode({ kind: 'setup' }); document.querySelector('#nest-grp.shut .sec-head')?.click(); })()"); await wait(1500); await idle();
    await check(`!!${fld('#nest-grp', 'Mehrere Taschen')}`, 'Aufnahme: Haken „Mehrere Taschen“');
    await js(`(() => { const c = ${fld('#nest-grp', 'Mehrere Taschen')}.querySelector('input'); c.checked = true; c.dispatchEvent(new Event('change')); })()`); await wait(2000); await idle();
    const cfg = JSON.parse(await js('JSON.stringify(__fw.S.project.nest.cfg)')), tile = JSON.parse(await js('JSON.stringify(__fw.S.project.model.nest.info.tile)'));
    console.log('  Taschen', JSON.stringify(tile), 'Block', await js('JSON.stringify(__fw.S.project.model.nest.block)'));
    ok(cfg.multi && cfg.multiX === 2 && cfg.multiY === 1 && tile?.nx === 2 && tile?.ny === 1, 'Mehrere Taschen: Anzahl wie die Teile auf Seite 1 (2 × 1)');
    const F = await floorsNc();
    console.log('  Taschenböden (NC der Aufnahme)', JSON.stringify(F.map(f => f.map(v => +v.toFixed(3)))));
    ok(F.length === 2 && Math.abs(F[1][0] - F[0][0] - tile.px) < 0.1 && Math.abs(F[1][1] - F[0][1]) < 0.05, `zwei Taschenböden im Abstand des Rasters (${F.length ? (F[1]?.[0] - F[0][0]).toFixed(3) : '-'} = ${tile.px.toFixed(3)} mm)`);
    await check(`(() => { const m = __fw.viewer.groups.ghost.children[0]; return !!m && m.geometry.attributes.position.count === 2 * __fw.S.nestBack.model.orig.length / 3; })()`, 'Anzeige „Teil“: ein Teil in jeder Tasche');
    await shot('nm1_aufnahme_zwei_taschen');
    await js('__fw.api.exitNest()'); await wait(1500); await idle();
    // Teil 2 (um Y gewendet wie die Aufnahme), Nullpunkt der Aufnahme
    await js("__fw.api.createSide2('y')"); await wait(1500); await idle();
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(400);
    await check("!!document.getElementById('nestparts-origin')", 'Teil 2 ohne Nullpunkt der Aufnahme: Hinweis, ihn einzuschalten');
    await js(`(() => { const c = ${fld('#origin-grp', 'Nullpunkt der Aufnahme')}.querySelector('input'); c.checked = true; c.dispatchEvent(new Event('change')); })()`); await wait(800);
    await check("!!document.getElementById('nestparts-grp') && !!document.getElementById('nestsel-1') && !!document.getElementById('nestsel-2') && document.getElementById('nestsel-1').classList.contains('on') && document.getElementById('nestsel-2').classList.contains('on')", 'Teil 2: „Teile in der Aufnahme“ mit Tasche 1 und 2 (beide gewählt)');
    const st2 = await js('(() => { const b = __fw.api.stockBox(); return b.xmax - b.xmin; })()');
    ok(st2 < st1 * 0.7, `Teil 2: Rohteil nur ein Teil (${st2.toFixed(1)} mm statt Brett ${st1.toFixed(1)} mm)`);
    const offs = JSON.parse(await js('JSON.stringify(__fw.api.copyOffsets())'));
    const b0 = await bossNc(), parts = offs.map(o => [b0[0] + o[0], b0[1] + o[1], b0[2]]);
    console.log('  Zapfen je Teil (NC)', JSON.stringify(parts.map(q => q.map(v => +v.toFixed(3)))));
    const hit = parts.map(q => F.findIndex(f => Math.hypot(q[0] - f[0], q[1] - f[1]) < 0.1 && Math.abs(q[2] - f[2]) < 0.01));
    ok(parts.length === 2 && hit[0] === 0 && hit[1] === 1, `jedes Teil liegt im NC-Code genau auf dem Boden seiner Tasche (${JSON.stringify(hit)})`);
    await shot('nm2_teil2_auswahl');
    // Bearbeitung in Teil 2, NC: beide Teile, dann nur Tasche 2
    await js("__fw.api.addOp('face')"); await wait(300); await js('__fw.api.computeAll()'); await idle();
    await js("document.getElementById('tb-nc').click()"); await wait(1500); await js("document.getElementById('tc-ok')?.click()"); await wait(200);
    await check("/2 von 2 Taschen/.test(document.getElementById('nc-nestparts')?.textContent || '')", 'NC-Fenster: „Teile in der Aufnahme: 2 von 2 Taschen“');
    const x2 = await ncX();
    await js("document.getElementById('modal').hidden = true");
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(400);
    await js("document.getElementById('nestsel-1').click()"); await wait(500);
    await check("!document.getElementById('nestsel-1').classList.contains('on') && /1 von 2/.test(document.getElementById('nestsel-n').textContent)", 'Tasche 1 abgewählt: „1 von 2 Teilen“');
    await js("document.getElementById('nestsel-2').click()"); await wait(500);
    await check("document.getElementById('nestsel-2').classList.contains('on')", 'letztes Teil lässt sich nicht abwählen');
    await js("document.getElementById('tb-nc').click()"); await wait(1500); await js("document.getElementById('tc-ok')?.click()"); await wait(200);
    const x1 = await ncX();
    console.log('  NC X-Bereich: beide', x2.map(v => v.toFixed(2)).join(' … '), '| nur Tasche 2', x1.map(v => v.toFixed(2)).join(' … '));
    ok(Math.abs(x1[0] - (x2[0] + tile.px)) < 0.05 && Math.abs(x1[1] - x2[1]) < 0.05, 'NC nur Tasche 2: Bahnen um den Taschenabstand versetzt, Tasche 1 fehlt');
    await js("document.getElementById('modal').hidden = true");
    await js("document.getElementById('nestsel-all').click()"); await wait(400);
    await js('__fw.api.verifyAll()'); await idle();
    await check('__fw.S.verify.gouge === 0 && !__fw.S.verify.events.some(e => e.type === "eilgang" || e.type === "schaft")', 'Teil 2 geprüft: keine Verletzung, kein Eilgang im Material, keine Schaftberührung');
    // Seite 1 behält ihre zwei Teile, obwohl es Teil 2 gibt
    await js('__fw.api.switchSide(0)'); await wait(1500); await idle();
    await check('__fw.api.modelCopyOffsets().length === 2', 'Seite 1: weiterhin zwei Teile in einem Rohteil');
    // Speichern und Laden: Auswahl bleibt
    await js('__fw.api.switchSide(1)'); await wait(1500); await idle();
    await js("(() => { __fw.S.project.nestSel = [false, true]; })()");
    const file = path.join(OUT, 'nest-mehrfach.fwk');
    await js(`__fw.S.project.file = ${JSON.stringify(file)}; __fw.api.saveProject(false)`); await wait(1200);
    await js(`window.fw.openPath(${JSON.stringify(file)}).then(f => __fw.api.openFile(f))`); await wait(2500); await idle();
    await check('__fw.S.project.side === 1 && JSON.stringify(__fw.S.project.nestSel) === "[false,true]" && JSON.stringify(__fw.api.copyOffsets()).length > 5', 'geladen: Teil 2 mit Auswahl „nur Tasche 2“');
    console.log(fails ? `${fails} FEHLER` : 'Mehrere-Teile-Aufnahme-Test bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
