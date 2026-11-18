// Nullpunkt antippen von allen Seiten: Bohrung von unten (unterer Rand), Bohrung in einer Seitenwand (Platte
// aufgestellt), Formkanten: Ecke, Kantenmitte, Kante – keine unsichtbaren Dreieckskanten, keine verdeckten Ecken
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const shot = async (name) => { await wait(300); fs.writeFileSync(path.join(OUT, name + '.png'), (await wc.capturePage()).toPNG()); console.log('Bild', name); };
  let fails = 0;
  const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
  // Modellpunkt (Dateikoordinaten) auf dem Bildschirm, um dx/dy Pixel daneben zeigen
  const pick = (m, dx = 0, dy = 0) => js(`(() => { const w = __fw.api.modelToWorld(${JSON.stringify(m)}); const q = __fw.viewer._worldToPx(w[0], w[1], w[2]);
    const s = __fw.viewer.measurePick({ clientX: q[0] + ${dx}, clientY: q[1] + ${dy}, shiftKey: false }); if (!s) return null;
    return { kind: s.kind, p: [s.p.x, s.p.y, s.p.z], r: s.snapCircle ? s.snapCircle.r : 0 }; })()`);
  const W = (m) => js(`__fw.api.modelToWorld(${JSON.stringify(m)})`);
  const at = (r, w, t = 0.03) => r && r.p.every((v, i) => Math.abs(v - w[i]) <= t);
  const txt = (r) => r ? `${r.kind} ${r.p.map(v => v.toFixed(2)).join('|')}` : '-';
  const view = async (d) => { await js(`__fw.viewer.setView(${JSON.stringify(d)})`); await wait(400); };
  try {
    win.setContentSize(1440, 900); await wait(1500);
    await js('__fw.api.loadHolePlate()'); await wait(1500);
    await js("(() => { __fw.S.project.origin = 'pick'; __fw.api.selectNode({ kind: 'setup' }); })()"); await wait(300);
    await js("document.getElementById('origin-pick').click()"); await wait(300);
    ok(await js("__fw.S.pickMode === 'origin'"), 'Nullpunkt-Antippen aktiv');

    // --- von schräg unten: unterer Rand der Durchgangsbohrung Ø5 (12|10) → Kreismitte unten (z 0)
    await view([0.5, -0.9, -0.8]);
    let r = await pick([12, 7.5, 0]), w = await W([12, 10, 0]);
    ok(r && r.kind === 'Kreismitte' && at(r, w) && Math.abs(r.r - 2.5) < 0.05, `von unten: Bohrung Ø5, unterer Rand → Mitte unten (${txt(r)})`);
    r = await pick([14.5, 10, 0], 2, 0);
    ok(r && r.kind === 'Kreismitte' && at(r, w), `von unten: anderer Randpunkt → dieselbe Mitte (${txt(r)})`);
    await shot('ps1_von_unten');

    // --- Formkanten in der Schrägansicht von oben
    await view([0.8, -1, 0.85]);
    r = await pick([60, 0, 10], 5, -4); w = await W([60, 0, 10]);
    ok(r && r.kind === 'Ecke' && at(r, w), `Ecke vorne rechts oben, 6 px daneben (${txt(r)})`);
    r = await pick([60, 0, 5], 3, 3); w = await W([60, 0, 5]);
    ok(r && r.kind === 'Kantenmitte' && at(r, w), `Kantenmitte der senkrechten Kante rechts vorne (${txt(r)})`);
    r = await pick([60, 0, 2.5], 4, 0);
    const wl = await W([60, 0, 0]), wh = await W([60, 0, 10]);
    ok(r && r.kind === 'Kante' && Math.abs(r.p[0] - wl[0]) < 0.03 && Math.abs(r.p[1] - wl[1]) < 0.03 && r.p[2] > wl[2] + 1 && r.p[2] < wh[2] - 1, `senkrechte Kante rechts vorne, dicht daneben (${txt(r)})`);
    r = await pick([25.13, 32.2, 10]);
    ok(r && r.kind === 'Fläche', `ebene Fläche aus vielen Dreiecken: Fläche, nicht Kante (${txt(r)})`);
    // verdeckte Ecke hinten links unten: nicht einrasten
    r = await pick([0, 40, 0]); w = await W([0, 40, 0]);
    ok(!(r && at(r, w, 0.5)), `verdeckte Ecke hinten unten wird nicht gefangen (${txt(r)})`);

    // --- Platte aufstellen (90° um X): die Bohrungen liegen jetzt waagerecht, Öffnungen vorne und hinten
    await js('__fw.api.setModelRot([90, 0, 0])'); await wait(1200);
    await js("(() => { __fw.api.selectNode({ kind: 'setup' }); if (__fw.S.pickMode !== 'origin') document.getElementById('origin-pick').click(); })()"); await wait(300);
    await view([0.35, -1, 0.4]);
    r = await pick([12, 7.5, 10]); w = await W([12, 10, 10]);
    ok(r && r.kind === 'Kreismitte' && at(r, w) && Math.abs(r.r - 2.5) < 0.05, `Seitenwand vorne: Bohrung Ø5, Rand → Mitte (${txt(r)})`);
    r = await pick([12.4, 10.6, 10]);
    ok(r && r.kind === 'Kreismitte' && at(r, w), `Seitenwand vorne: in die Bohrung hinein → Mitte (${txt(r)})`);
    await js(`(() => { const s = __fw.viewer.measurePick((() => { const w = __fw.api.modelToWorld([12, 7.5, 10]); const q = __fw.viewer._worldToPx(w[0], w[1], w[2]); return { clientX: q[0], clientY: q[1], shiftKey: false }; })()); __fw.viewer.modeCb.onHover(s); })()`); await wait(300);
    await shot('ps2_seitenbohrung');
    ok(/Kreismitte Ø5/.test(await js("document.getElementById('hint').textContent")), 'Hinweis nennt „Kreismitte Ø5“ an der Seitenwand');
    await view([0.35, 1, 0.4]);
    r = await pick([12, 7.5, 0]); w = await W([12, 10, 0]);
    ok(r && r.kind === 'Kreismitte' && at(r, w), `Seitenwand hinten: anderer Rand derselben Bohrung → Mitte hinten (${txt(r)})`);
    // antippen setzt den Nullpunkt (Dateikoordinaten)
    await js(`(() => { const w = __fw.api.modelToWorld([12, 7.5, 0]); const q = __fw.viewer._worldToPx(w[0], w[1], w[2]); __fw.viewer.modeCb.onPick(__fw.viewer.measurePick({ clientX: q[0], clientY: q[1], shiftKey: false })); })()`); await wait(400);
    const o = JSON.parse(await js('JSON.stringify(__fw.S.project.originPick)'));
    ok(o && o.kind === 'Kreismitte' && Math.abs(o.p[0] - 12) < 0.03 && Math.abs(o.p[1] - 10) < 0.03 && Math.abs(o.p[2]) < 0.05 && Math.abs(o.r - 2.5) < 0.05, `Nullpunkt = Bohrungsmitte hinten 12|10|0 (${JSON.stringify(o)})`);
    console.log(fails ? `${fails} FEHLER` : 'Antippen von allen Seiten: bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
