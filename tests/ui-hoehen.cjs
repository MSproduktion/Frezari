// Reiter „Höhen“: Bis wohin gefräst wird, steht als Ebene im Bild – auch bei „Modell unten“ (Wunsch 04.12.2026).
// Planen: Ebene auf Abtragtiefe, Ober-/Unterkante gibt es dort nicht (Planen nimmt nur die Abtragtiefe). Bohren/Helix:
// Bohrgrund je gewählter Bohrung als Scheibe, so tief wie gerechnet.
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const shot = async (name) => { await wait(300); const img = await wc.capturePage(); fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG()); console.log('Bild', name); };
  const idle = async (max = 300000) => { const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob && !!__fw.S.gridInfo')) return; await wait(300); } };
  let fails = 0;
  const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
  // Ebenen: Höhe (max z der Fläche) und Schild-Anzahl
  const planes = () => js("(() => { const g = __fw.viewer._depthPl; if (!g) return []; return g.children.filter(c => c.isMesh).map(c => { c.geometry.computeBoundingBox(); return +c.geometry.boundingBox.max.z.toFixed(3); }); })()");
  const labels = () => js("(() => { const g = __fw.viewer._depthPl; return g ? g.children.filter(c => c.isSprite).length : 0; })()");
  const fld = (t) => `[...document.querySelectorAll('#props .fld label')].some(l => l.textContent === ${JSON.stringify(t)})`;
  const heights = (i) => js(`(() => { const op = __fw.S.project.ops[${i}]; __fw.S.tab = 'heights'; __fw.api.selectNode({ kind: 'op', id: op.id }); })()`);
  try {
    await wait(1200);
    await js('__fw.api.loadDemo()'); await wait(1500); await idle();
    // Rohteil-/Modell-Höhen in Welt-Koordinaten über die Ebenen selbst bestimmen: Adaptiv „Rohteil unten“ = Rohteil-Unterseite
    await js("__fw.api.addOp('adaptive')"); await wait(400);
    await js("__fw.S.project.ops[0].bottomMode = 'stock'"); await heights(0); await wait(500);
    const zStock = (await planes())[0];
    await js("__fw.S.project.ops[0].bottomMode = 'model'"); await heights(0); await wait(500);
    let pl = await planes();
    ok(pl.length === 1 && (await labels()) === 1, `Adaptiv, Unterkante „Modell unten“: Ebene im Bild (${JSON.stringify(pl)})`);
    ok(pl.length === 1 && pl[0] >= zStock - 1e-3, `… auf Höhe Modell unten (z ${pl[0]}, Rohteil unten ${zStock})`);
    await js('__fw.viewer.setView([0.8, -1, 0.6])'); await wait(300);
    await shot('hoehen_1_adaptiv_modell_unten');
    // Planen: nur Abtragtiefe, keine Ober-/Unterkante; Ebene 1 mm unter der Rohteil-Oberseite
    await js("__fw.api.addOp('face')"); await wait(400);
    await js("__fw.S.project.ops[1].depth = 1; __fw.S.advanced = true"); await heights(1); await wait(500);
    ok(await js(`!${fld('Unterkante')} && !${fld('Oberkante')} && ${fld('Abtragtiefe')}`), 'Planen: keine Ober-/Unterkante (wirkungslos), nur Abtragtiefe');
    pl = await planes();
    await js('__fw.S.project.ops[1].depth = 0'); await heights(1); await wait(400); const p0 = (await planes())[0];
    await js("__fw.S.project.ops[1].depth = 1"); await heights(1); await wait(400); const p1 = (await planes())[0];
    ok(pl.length === 1 && Math.abs(p0 - p1 - 1) < 1e-3, `Planen: Ebene auf Abtragtiefe (1 mm unter der Oberseite: ${p0} → ${p1})`);
    await js('__fw.S.advanced = false');
    // Bohren: Lochplatte, Bohrgrund je Bohrung
    await js('__fw.api.loadHolePlate()'); await wait(1500); await idle();
    await js("__fw.api.addOp('drill')"); await wait(600);
    const nHoles = await js('__fw.S.project.ops[__fw.S.project.ops.length - 1].holes?.length || 0');
    await heights(await js('__fw.S.project.ops.length - 1')); await wait(600);
    pl = await planes();
    ok(nHoles > 0 && pl.length > 0 && (await labels()) === pl.length, `Bohren: Bohrgrund als Scheibe im Bild (${nHoles} Bohrungen, ${pl.length} Tiefe(n): ${JSON.stringify(pl)})`);
    // „Durchbohren um“ 2 mm mehr: Durchgangsbohrungen 2 mm tiefer
    await js('(() => { const op = __fw.S.project.ops[__fw.S.project.ops.length - 1]; op.depthMode = "auto"; op.breakthrough = 0.5; })()'); await heights(await js('__fw.S.project.ops.length - 1')); await wait(400);
    const a = await planes();
    await js('__fw.S.project.ops[__fw.S.project.ops.length - 1].breakthrough = 2.5'); await heights(await js('__fw.S.project.ops.length - 1')); await wait(400);
    const b = await planes();
    ok(Math.min(...b) < Math.min(...a) - 1.99 && Math.min(...b) > Math.min(...a) - 2.01, `Bohren: Durchbohren um +2 mm → Bohrgrund 2 mm tiefer (${Math.min(...a)} → ${Math.min(...b)})`);
    await js('__fw.viewer.setView([0.8, -1, 0.6])'); await wait(300);
    await shot('hoehen_2_bohren');
    // anderer Reiter: keine Ebenen
    await js("__fw.S.tab = 'tool'; __fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    ok(await js('!__fw.viewer._depthPl'), 'anderer Reiter: keine Ebenen');
  } catch (e) { console.log('FEHLER Ausnahme: ' + (e && e.stack || e)); fails++; }
  app.exit(fails ? 1 : 0);
};
