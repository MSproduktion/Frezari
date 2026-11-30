// Nullpunkt der Negativ-Aufnahme für Aufspannung 2: Die Aufnahme bleibt gespannt, das gewendete Teil liegt in der Tasche.
// Prüfung unabhängig von der Rechnung: Die Zapfen-Oberseite der Lochplatte (Seite 1 oben, Datei 48/20/18) liegt in
// Aufspannung 2 – in NC-Koordinaten – genau dort, wo in der Aufnahme der tiefste Taschenboden ist (NC-Koordinaten der
// Aufnahme). Dazu: ein/aus, falsch gewendet → Hinweis, Speichern/Laden, NC-Kopf.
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
  const fld = (label) => `[...document.querySelectorAll('#origin-grp .fld')].find(x => x.querySelector('label')?.textContent === '${label}')`;
  const bossNc = () => js("(() => { const w = __fw.api.modelToWorld([48, 20, 18]), o = __fw.api.originPoint(); return [w[0] - o[0], w[1] - o[1], w[2] - o[2]]; })()");
  // tiefster Taschenboden (Zapfen-Oberseite liegt dort auf): Mitte der tiefsten Punkte, in NC-Koordinaten der Aufnahme
  const floorNc = () => js(`(() => { const P = __fw.S.project.model.pos; let zb = 1e9; for (let i = 2; i < P.length; i += 3) zb = Math.min(zb, P[i]);
    let z0 = 1e9; for (let i = 2; i < P.length; i += 3) if (P[i] > zb + 0.01) z0 = Math.min(z0, P[i]);
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (let i = 0; i < P.length; i += 3) if (P[i + 2] > zb + 0.01 && P[i + 2] < z0 + 0.005) { x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); y0 = Math.min(y0, P[i + 1]); y1 = Math.max(y1, P[i + 1]); }
    const o = __fw.api.originPoint(); return [(x0 + x1) / 2 - o[0], (y0 + y1) / 2 - o[1], z0 - o[2], x1 - x0]; })()`);
  const near = (a, b, t) => Math.hypot(a[0] - b[0], a[1] - b[1]) < t && Math.abs(a[2] - b[2]) < 0.01;
  try {
    win.setContentSize(1440, 900); await wait(1500);
    await js('__fw.api.loadHolePlate()'); await wait(1500); await idle();
    await js("__fw.api.addOp('adaptive')"); await wait(300);
    // Aufnahme: um Y gewendet (links ↔ rechts – der Zapfen bei X 48 wandert), 12 mm tief, 0,2 mm Spiel unten,
    // Nullpunkt vorne links oben am Block (nicht mittig, damit ein Fehler in X/Y auffällt)
    await js('__fw.api.createNest()'); await wait(1500); await idle();
    await js("(() => { const p = __fw.S.project; Object.assign(p.nest.cfg, { depth: 12, flip: 'y', gapZ: 0.2 }); __fw.api.nestChanged(); p.origin = 'top-fl'; p.originEdge = [0, 0, 0]; })()"); await wait(1500); await idle();
    const fN = await floorNc();
    console.log('  Aufnahme: tiefster Boden (NC)', fN.slice(0, 3).map(v => v.toFixed(3)).join(' / '), 'Breite', fN[3].toFixed(2));
    ok(fN[3] > 7.5 && fN[3] < 9, `tiefster Boden = Zapfen-Oberseite (Ø ${fN[3].toFixed(2)} ≈ 8 mm)`);
    await js('__fw.api.exitNest()'); await wait(1500); await idle();
    // Aufspannung 2, ebenfalls um Y gewendet
    await js("__fw.api.createSide2('y')"); await wait(1500); await idle();
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(400);
    await check(`__fw.S.project.side === 1 && !!${fld('Nullpunkt der Aufnahme')}`, 'Aufspannung 2: Schalter „Nullpunkt der Aufnahme“');
    const off = await bossNc();
    await js(`(() => { const c = ${fld('Nullpunkt der Aufnahme')}.querySelector('input'); c.checked = true; c.dispatchEvent(new Event('change')); })()`); await wait(500);
    await check("__fw.S.project.originNest === true && !!document.getElementById('origin-nest-ok') && !document.querySelector('#origin-grp .ogwrap')", 'an: Hinweis „gleicher Nullpunkt wie die Aufnahme“, Antast-Einstellungen ausgeblendet');
    const on = await bossNc();
    console.log('  Aufspannung 2: Zapfen-Oberseite (NC)', on.map(v => v.toFixed(3)).join(' / '), '– vorher', off.map(v => v.toFixed(3)).join(' / '));
    ok(near(on, fN, 0.1), `Zapfen-Oberseite liegt im NC-Code genau auf dem Taschenboden der Aufnahme (Abweichung ${Math.hypot(on[0] - fN[0], on[1] - fN[1]).toFixed(3)} mm, Z ${Math.abs(on[2] - fN[2]).toFixed(4)} mm)`);
    ok(!near(off, fN, 1), 'ohne Schalter: eigener Nullpunkt (anderer Wert)');
    await shot('nn1_nullpunkt_aufnahme');
    // NC-Fenster nennt den Nullpunkt und sagt „nicht neu antasten“
    await js("__fw.api.addOp('adaptive')"); await wait(300); await js('__fw.api.computeAll()'); await idle();
    await js("document.getElementById('tb-nc').click()"); await wait(1500);
    await check("/Nullpunkt der Negativ-Aufnahme/.test(document.querySelector('#modalbox').textContent) && /nicht neu antasten/.test(document.querySelector('#modalbox').textContent)", 'NC-Fenster: „Nullpunkt der Negativ-Aufnahme“, Hinweis „nicht neu antasten“');
    await js("document.getElementById('modal').hidden = true");
    // Speichern und Laden
    const file = path.join(OUT, 'nest-nullpunkt.fwk');
    await js(`__fw.S.project.file = ${JSON.stringify(file)}; __fw.api.saveProject(false)`); await wait(1200);
    await js(`window.fw.openPath(${JSON.stringify(file)}).then(f => __fw.api.openFile(f))`); await wait(2500); await idle();
    await check('__fw.S.project.side === 1 && __fw.S.project.originNest === true', 'geladen: Aufspannung 2 mit Nullpunkt der Aufnahme');
    const ld = await bossNc();
    ok(near(ld, fN, 0.1), 'geladen: gleicher Nullpunkt');
    // Seite 1 hat den Schalter nicht
    await js('__fw.api.switchSide(0)'); await wait(1500); await idle();
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(400);
    await check(`!${fld('Nullpunkt der Aufnahme')} && !__fw.S.project.originNest`, 'Seite 1: kein Schalter (eigener Nullpunkt)');
    // Aufnahme anders gewendet (um X) → passt nicht: Hinweis, eigener Nullpunkt gilt
    await js("__fw.api.enterNest()"); await wait(1500); await idle();
    await js("(() => { __fw.S.project.nest.cfg.flip = 'x'; __fw.api.nestChanged(); })()"); await wait(1500); await idle();
    await js('__fw.api.exitNest()'); await wait(1500);
    await js('__fw.api.switchSide(1)'); await wait(1500); await idle();
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(400);
    await check("!!document.getElementById('origin-nest-err') && /anders als in der Aufnahme/.test(document.getElementById('origin-nest-err').textContent)", 'Aufnahme um X, Teil um Y gewendet: Hinweis „liegt anders“');
    const mis = await bossNc();
    ok(near(mis, off, 0.01), 'dann gilt der eigene Nullpunkt');
    await shot('nn2_passt_nicht');
    // ausschalten
    await js(`(() => { const c = ${fld('Nullpunkt der Aufnahme')}.querySelector('input'); c.checked = false; c.dispatchEvent(new Event('change')); })()`); await wait(400);
    await check("!__fw.S.project.originNest && !document.getElementById('origin-nest-err') && !!document.querySelector('#origin-grp .ogwrap')", 'aus: normale Nullpunkt-Einstellungen');
    console.log(fails ? `${fails} FEHLER` : 'Nullpunkt-aus-Aufnahme-Test bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
