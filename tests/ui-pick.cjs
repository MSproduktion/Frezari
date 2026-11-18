// Nullpunkt antippen: Kreis (Bohrung, Zapfen) – Rand, Wand oder hinein zeigen ergibt die Kreismitte; Umschalt = genau;
// Ecke/Fläche wie bisher. Echte Mauspositionen über der Lochplatte (Bohrung Ø5 bei 12|10, Zapfen Ø8 bei 48|20).
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const shot = async (name) => { await wait(300); const img = await wc.capturePage(); fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG()); console.log('Bild', name); };
  let fails = 0;
  const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
  // Modellpunkt (Dateikoordinaten) -> Bildschirm -> Einrasten wie beim Darüberfahren
  const pick = (mx, my, mz, shift = false) => js(`(() => { const w = __fw.api.modelToWorld([${mx}, ${my}, ${mz}]); const q = __fw.viewer._worldToPx(w[0], w[1], w[2]);
    const s = __fw.viewer.measurePick({ clientX: q[0], clientY: q[1], shiftKey: ${shift} }); if (!s) return null;
    return { kind: s.kind, p: [s.p.x, s.p.y, s.p.z], c: s.snapCircle ? [s.snapCircle.cx, s.snapCircle.cy, s.snapCircle.r, s.snapCircle.zmax] : null, w }; })()`);
  try {
    win.setContentSize(1440, 900); await wait(1500);
    await js('__fw.api.loadHolePlate()'); await wait(1500);
    await js("__fw.api.selectNode({ kind: 'setup' }); __fw.viewer.setView('iso')"); await wait(800);
    // Nullpunkt-Modus (nur das Modell wird getroffen, nicht das Rohteil)
    await js("(() => { const p = __fw.S.project; p.origin = 'pick'; __fw.api.selectNode({ kind: 'setup' }); })()"); await wait(300);
    await js("document.getElementById('origin-pick').click()"); await wait(300);
    const center = async (mx, my) => js(`__fw.api.modelToWorld([${mx}, ${my}, 10])`);
    const near = (a, b, t = 0.02) => Math.abs(a - b) <= t;
    // Bohrung Ø5 bei (12|10): Rand vorne, Rand hinten, hinein (Wand innen weiter unten)
    const c1 = await center(12, 10);
    for (const [lbl, pt] of [['Rand vorne', [12, 7.5, 10]], ['Rand rechts', [14.5, 10, 10]], ['in die Bohrung hinein', [12.6, 10.4, 10]]]) {
      const r = await pick(...pt);
      ok(r && r.kind === 'Kreismitte' && near(r.p[0], c1[0]) && near(r.p[1], c1[1]) && r.c && near(r.c[2], 2.5, 0.05), `Bohrung Ø5, ${lbl}: Kreismitte ${r ? r.kind + ' ' + r.p.map(v => v.toFixed(2)).join('|') : '-'}`);
    }
    const sh = await pick(12, 7.5, 10, true);
    ok(sh && sh.kind !== 'Kreismitte', `Umschalt: genauer Punkt statt Mitte (${sh?.kind})`);
    // Zapfen Ø8 (Oberseite 18) bei (48|20): Rand oben
    const c2 = await js('__fw.api.modelToWorld([48, 20, 18])');
    const z = await pick(52, 20, 18);
    ok(z && z.kind === 'Kreismitte' && near(z.p[0], c2[0]) && near(z.p[1], c2[1]) && near(z.p[2], c2[2], 0.05), `Zapfen Ø8, Rand oben: Kreismitte auf der Oberkante (${z ? z.p.map(v => v.toFixed(2)).join('|') : '-'})`);
    // Fläche weit weg von Kreisen: keine Kreismitte
    const f = await pick(30, 35, 10);
    ok(f && f.kind !== 'Kreismitte', `Fläche ohne Kreis bleibt Fläche/Kante (${f?.kind})`);
    // Antippen setzt den Nullpunkt in die Mitte (Dateikoordinaten), Kreis im Bild hervorgehoben
    await js("document.getElementById('origin-pick') ? 0 : 0");
    const hasBtn = await js("__fw.S.pickMode === 'origin'");
    ok(hasBtn, 'Nullpunkt-Antippen aktiv');
    if (hasBtn) {
      await js(`(() => { const w = __fw.api.modelToWorld([12, 7.5, 10]); const q = __fw.viewer._worldToPx(w[0], w[1], w[2]); const s = __fw.viewer.measurePick({ clientX: q[0], clientY: q[1], shiftKey: false }); __fw.viewer.modeCb.onHover(s); })()`); await wait(300);
      ok(/Kreismitte Ø5/.test(await js("document.getElementById('hint').textContent")), 'Hinweis nennt „Kreismitte Ø5“ beim Darüberfahren');
      await shot('p1_kreis_hervorgehoben');
      await js(`(() => { const w = __fw.api.modelToWorld([12, 7.5, 10]); const q = __fw.viewer._worldToPx(w[0], w[1], w[2]); __fw.viewer.modeCb.onPick(__fw.viewer.measurePick({ clientX: q[0], clientY: q[1], shiftKey: false })); })()`); await wait(400);
      const op = await js('JSON.stringify(__fw.S.project.originPick)');
      const o = JSON.parse(op);
      ok(o && o.kind === 'Kreismitte' && near(o.p[0], 12) && near(o.p[1], 10) && near(o.p[2], 10, 0.05) && near(o.r, 2.5, 0.05), `Nullpunkt = Bohrungsmitte 12|10|10, Ø5 (${op})`);
    }
    // Schnittpunkt zweier Kanten: Oberkante vorne, dann Oberkante rechts anklicken -> gedachte Ecke rechts vorne oben
    const at = (mx, my, mz, fn) => js(`(() => { const w = __fw.api.modelToWorld([${mx}, ${my}, ${mz}]); const q = __fw.viewer._worldToPx(w[0], w[1], w[2]); __fw.viewer.modeCb.${fn}(__fw.viewer.measurePick({ clientX: q[0], clientY: q[1], shiftKey: false })); })()`);
    const hintTxt = () => js("document.getElementById('hint').textContent");
    await js("document.getElementById('origin-pick').click()"); await wait(300);
    const e1 = await pick(20, 0, 10), e2 = await pick(60, 25, 10);
    ok(e1?.kind === 'Kante' && e2?.kind === 'Kante', `Oberkante vorne und rechts rasten als Kante ein (${e1?.kind}/${e2?.kind})`);
    await at(20, 0, 10, 'onHover'); await wait(200);
    ok(/Kante \(1\. von 2\)/.test(await hintTxt()), 'Darüberfahren: „Kante (1. von 2)“');
    await at(20, 0, 10, 'onPick'); await wait(200);
    ok(/1\. Kante gewählt/.test(await hintTxt()) && await js("__fw.S.pickMode === 'origin'"), '1. Kante gewählt, Antippen läuft weiter');
    // Esc wählt nur die Kante ab, das Antippen bleibt aktiv
    await js('__fw.viewer.modeCb.onCancel()'); await wait(200);
    ok(!/1\. Kante gewählt/.test(await hintTxt()) && await js("__fw.S.pickMode === 'origin'"), 'Esc: Kante abgewählt, Antippen noch aktiv');
    await at(20, 0, 10, 'onPick'); await wait(200);
    await at(60, 25, 10, 'onHover'); await wait(200);
    ok(/Schnittpunkt/.test(await hintTxt()), 'Darüberfahren über die 2. Kante: „Schnittpunkt“');
    await shot('p2_zwei_kanten');
    await at(60, 25, 10, 'onPick'); await wait(400);
    const o2 = JSON.parse(await js('JSON.stringify(__fw.S.project.originPick)'));
    ok(o2 && o2.kind === 'Schnittpunkt zweier Kanten' && near(o2.p[0], 60) && near(o2.p[1], 0) && near(o2.p[2], 10) && await js("__fw.S.pickMode !== 'origin'"), `Nullpunkt = Schnittpunkt 60|0|10 (${JSON.stringify(o2)})`);
    ok(/Schnittpunkt zweier Kanten/.test(await js("document.getElementById('origin-grp').textContent")), 'Einrichtung zeigt „Schnittpunkt zweier Kanten“');
    console.log(fails ? `${fails} FEHLER` : 'Antippen-Test bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
