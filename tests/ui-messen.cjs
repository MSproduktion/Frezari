// Messen am Modell trotz sichtbarem Rohteil (Rohteil verdeckt nicht), Einrasten: Ecke, Kantenmitte, Kreismitte mit
// „durchgehend“, Bohrungsboden mit Tiefe, Rohteil-Ecke, Umschalt = frei, Fangart abschaltbar, parallele Flächen.
// Reiter „Höhen“: Ebenen für Unterkante, Außen- und Innen-Tiefe (außen/innen wie beim Rechnen), Vorschau beim Tippen,
// Haken „Sicherheitshöhe im Bild zeigen“ (gemerkt). Meldungen klein im freien Bildbereich, „mehr“ klappt auf.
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
  // Mausereignis am Modellpunkt (Dateikoordinaten), dx/dy Pixel daneben
  const ev = (m, dx = 0, dy = 0, shift = false) => `(() => { const w = __fw.api.modelToWorld(${JSON.stringify(m)}); const q = __fw.viewer._worldToPx(w[0], w[1], w[2]); return { clientX: q[0] + ${dx}, clientY: q[1] + ${dy}, shiftKey: ${shift} }; })()`;
  const pick = (m, dx = 0, dy = 0, shift = false) => js(`(() => { const s = __fw.viewer.measurePick(${ev(m, dx, dy, shift)}); if (!s) return null;
    return { kind: s.kind, p: [s.p.x, s.p.y, s.p.z], c: s.circle ? { r: s.circle.r, depth: s.circle.depth, through: !!s.circle.through } : null }; })()`);
  const click = (m) => js(`(() => { const e = ${ev(m)}; __fw.viewer.modeCb.onHover(__fw.viewer.measurePick(e)); __fw.viewer.modeCb.onPick(__fw.viewer.measurePick(e)); })()`);
  const W = (m) => js(`__fw.api.modelToWorld(${JSON.stringify(m)})`);
  const at = (r, w, t = 0.03) => r && r.p.every((v, i) => Math.abs(v - w[i]) <= t);
  const txt = (r) => r ? `${r.kind} ${r.p.map(v => v.toFixed(2)).join('|')}` : '-';
  const box = () => js("document.getElementById('measbox').innerText.replace(/\\n/g, ' | ')");
  try {
    win.setContentSize(1440, 900); await wait(1500);
    await js('__fw.api.loadHolePlate()'); await wait(1500);
    ok(await js('__fw.viewer.groups.stock.visible && __fw.viewer.groups.stock.children.length > 0'), 'Rohteil sichtbar');
    await js('__fw.api.toggleMeasure(true)'); await wait(300);
    await js('__fw.viewer.setView([0.8, -1, 0.85])'); await wait(400);

    let r = await pick([25, 25, 10]), w = await W([25, 25, 10]);
    ok(r && r.kind === 'Fläche' && at(r, w), `Fläche des Modells, nicht die Rohteil-Hülle davor (${txt(r)})`);
    r = await pick([60, 0, 10], 5, -4); w = await W([60, 0, 10]);
    ok(r && r.kind === 'Ecke' && at(r, w), `Ecke trotz Rohteil (${txt(r)})`);
    r = await pick([60, 0, 5], 3, 3); w = await W([60, 0, 5]);
    ok(r && r.kind === 'Kantenmitte' && at(r, w), `Kantenmitte (${txt(r)})`);
    r = await pick([12, 7.5, 10]); w = await W([12, 10, 10]);
    ok(r && r.kind === 'Kreismitte' && at(r, w) && r.c && Math.abs(r.c.r - 2.5) < 0.05 && r.c.through, `Rand der Durchgangsbohrung → Mitte, „durchgehend“ (${txt(r)})`);
    r = await pick([12, 7.5, 10], 0, 0, true);
    ok(r && r.kind === 'Fläche', `Umschalt: ohne Einrasten (${txt(r)})`);
    const sb = JSON.parse(await js('JSON.stringify(__fw.api.stockBox())'));
    r = await js(`(() => { const q = __fw.viewer._worldToPx(${sb.xmax}, ${sb.ymin}, ${sb.zmax}); const s = __fw.viewer.measurePick({ clientX: q[0] + 4, clientY: q[1] + 3, shiftKey: false }); return s && { kind: s.kind, p: [s.p.x, s.p.y, s.p.z] }; })()`);
    ok(r && r.kind === 'Rohteil-Ecke' && at(r, [sb.xmax, sb.ymin, sb.zmax]), `Ecke des Rohteils (${txt(r)})`);

    // von oben in das Sackloch Ø6,8 (Boden z 4): Mitte auf dem Boden, Tiefe 6
    await js('__fw.viewer.setView([0.15, -0.25, 1])'); await wait(400);
    r = await pick([31, 21, 4]); w = await W([30, 20, 4]);
    ok(r && r.kind === 'Kreismitte Boden' && at(r, w) && r.c && Math.abs(r.c.depth - 6) < 0.05, `Boden des Sacklochs → Mitte unten, Tiefe 6 (${txt(r)}, Tiefe ${r?.c?.depth})`);
    await click([30, 16.6, 10]); await click([30.8, 20.8, 4]);
    let b = await box();
    ok(/Abstand \| 6 mm/.test(b) && /ΔZ \| 6 mm/.test(b) && /Tiefe 6 mm/.test(b), `Rand → Boden: Abstand 6 mm, Bohrungstiefe 6 mm (${b})`);
    // zwei parallele Flächen: Oberseite und Sacklochboden (seitlich versetzt) → senkrechter Abstand 6
    await click([20, 30, 10]); await click([25.5, 33, 10]);
    await click([20, 30, 10]); await js(`(() => { const e = ${ev([31.5, 20, 4], 0, 0, true)}; __fw.viewer.modeCb.onPick(__fw.viewer.measurePick(e)); })()`);
    b = await box();
    ok(/Abstand der Flächen \| 6 mm/.test(b), `Fläche oben + Boden: Flächenabstand 6 mm (${b})`);
    await shot('messen1');
    // Kanten, Flächen, Kreise (08.11.2026): Kante = ganze gerade Kante, Fläche = ganze ebene Fläche
    await js('__fw.viewer.setView([0.8, -1, 0.85])'); await wait(400);
    await js("document.querySelector('#measbox .btn').click()"); await wait(100);
    const two = async (m1, m2) => { await js("document.querySelector('#measbox .btn').click()"); await click(m1); await click(m2); await wait(100); return box(); };
    await click([20, 0, 10]); b = await box();
    ok(/1 \| Kante · Länge 60 mm/.test(b), `eine Kante: Länge 60 mm (${b})`);
    await click([20, 40, 10]); b = await box();
    ok(/Abstand der Kanten \| 40 mm/.test(b), `Kante vorne + hinten: parallel, 40 mm (${b})`);
    b = await two([25, 32, 10], [30, 0, 5]);
    ok(/Winkel der Flächen \| 90°/.test(b) && /waagerecht/.test(b) && /senkrecht/.test(b), `Oberseite + Vorderseite: 90° (${b})`);
    ok(await js('__fw.viewer.measFaces.size === 2'), 'beide Flächen grün hervorgehoben');
    b = await two([12, 7.5, 10], [12, 27.5, 10]);
    ok(/Abstand \| 20 mm/.test(b) && /Rand zu Rand \| 15 mm/.test(b), `zwei Bohrungen Ø5: Mitte 20, Rand zu Rand 15 (${b})`);
    b = await two([12, 7.5, 10], [30, 0, 5]);
    ok(/Abstand senkrecht zur Fläche \| 10 mm/.test(b) && /Rand bis Fläche \| 7,5 mm/.test(b), `Bohrung + Vorderseite: 10 mm, Rand 7,5 (${b})`);
    b = await two([12, 7.5, 10], [20, 0, 10]);
    ok(/Abstand zur Kante \(senkrecht\) \| 10 mm/.test(b) && /Rand bis Kante \| 7,5 mm/.test(b), `Bohrung + Vorderkante: 10 mm, Rand 7,5 (${b})`);
    b = await two([20, 0, 10], [25, 32, 10]);
    ok(/Abstand Kante–Fläche \| 0 mm|Abstand der Klickpunkte/.test(b), `Kante liegt in der Fläche: Abstand der Klickpunkte (${b})`);
    b = await two([25, 32, 10], [50, 6, 10]);
    ok(/Abstand der Klickpunkte \|/.test(b) && /Gleiche Ebene/.test(b), `zweimal dieselbe Fläche: Abstand der Klickpunkte (${b})`);
    b = await two([20, 0, 10], [60, 20, 10]);
    ok(/Winkel der Kanten \| 90°/.test(b) && /Schnittpunkt/.test(b), `Kante vorne + rechts: 90°, Schnittpunkt (${b})`);
    await shot('messen1b_kanten');
    // Fangart „Kreise“ aus (gemerkt), dann wieder an
    await js("document.querySelector('#measbox [data-snap=circle]').click()"); await wait(100);
    await js('__fw.viewer.setView([0.8, -1, 0.85])'); await wait(400);
    r = await pick([12, 7.5, 10]);
    ok(r && r.kind !== 'Kreismitte' && (await js('__fw.SETTINGS.measSnap.circle')) === false, `Kreise aus: keine Kreismitte (${txt(r)})`);
    await js("document.querySelector('#measbox [data-snap=circle]').click()"); await wait(100);
    r = await pick([12, 7.5, 10]);
    ok(r && r.kind === 'Kreismitte', `Kreise wieder an (${txt(r)})`);
    await js('__fw.api.toggleMeasure(false)'); await wait(200);

    // --- Ebenen im Reiter „Höhen“
    await js("__fw.api.addOp('adaptive')"); await wait(500);
    const id = await js('__fw.S.project.ops[0].id');
    await js(`(() => { const op = __fw.S.project.ops[0]; op.boundary.outerLimit = true; op.boundary.outerDepth = 8; op.boundary.innerLimit = true; op.boundary.innerDepth = 12; op.bottomMode = 'stockTop'; op.bottomDepth = 16;
      __fw.S.tab = 'heights'; __fw.api.selectNode({ kind: 'op', id: '${id}' }); })()`); await wait(600);
    const planes = () => js(`(() => { const g = __fw.viewer._depthPl; if (!g) return []; return g.children.filter(c => c.isMesh).map(c => { c.geometry.computeBoundingBox(); const bb = c.geometry.boundingBox; return { z: +bb.max.z.toFixed(3), n: c.geometry.attributes.position.count / 6, x0: +bb.min.x.toFixed(2), x1: +bb.max.x.toFixed(2) }; }); })()`);
    let pl = await planes();
    const zt = sb.zmax, find = (z) => pl.find(p => Math.abs(p.z - z) < 1e-3);
    ok(pl.length === 3 && find(zt - 16) && find(zt - 8) && find(zt - 12), `drei Ebenen: Unterkante −16, außen −8, innen −12 (${JSON.stringify(pl)})`);
    // außen: Rohteil ohne Modell (Ränder links/rechts frei); innen: nur in den Bohrungen (klein)
    const mw = await W([0, 0, 0]), mw2 = await W([60, 40, 0]);
    const out8 = find(zt - 8), in12 = find(zt - 12);
    ok(out8 && Math.abs(out8.x0 - sb.xmin) < 0.3 && Math.abs(out8.x1 - sb.xmax) < 0.3, `außen bis an den Rohteilrand (${JSON.stringify(out8)})`);
    ok(in12 && in12.x0 > Math.min(mw[0], mw2[0]) + 5 && in12.x1 < Math.max(mw[0], mw2[0]) - 5, `innen nur in den Bohrungen, nicht am Rand (${JSON.stringify(in12)})`);
    const lab = await js("__fw.viewer._depthPl.children.filter(c => c.isSprite).length");
    ok(lab === 3, `drei Schilder (${lab})`);
    // Tippen = Vorschau, ohne zu übernehmen
    await js(`(() => { const inp = [...document.querySelectorAll('#props label')].find(l => l.textContent === 'Außen höchstens Tiefe').parentElement.querySelector('input'); inp.value = '3'; inp.dispatchEvent(new Event('input')); })()`); await wait(200);
    pl = await planes();
    ok(pl.some(p => Math.abs(p.z - (zt - 3)) < 1e-3) && (await js('__fw.S.project.ops[0].boundary.outerDepth')) === 8, 'Vorschau beim Tippen: Ebene −3, Einstellung bleibt 8');
    await js('__fw.viewer.setView([0.8, -1, 0.6])'); await wait(300);
    await shot('messen2_ebenen');
    // Haken Sicherheitshöhe
    ok(await js('!!__fw.viewer._lift'), 'Sicherheitshöhe als Ebene sichtbar');
    await js("document.querySelector('#lift-show input').click()"); await wait(200);
    ok(await js('!__fw.viewer._lift && __fw.SETTINGS.showLift === false'), 'Haken aus: Ebene weg, Einstellung gemerkt');
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(200);
    await js(`__fw.api.selectNode({ kind: 'op', id: '${id}' })`); await wait(300);
    ok(await js("!__fw.viewer._lift && !!__fw.viewer._depthPl && document.querySelector('#lift-show input').checked === false"), 'nach Wechsel: Sicherheitshöhe bleibt aus, Tiefen-Ebenen da');
    await js("document.querySelector('#lift-show input').click()"); await wait(200);
    ok(await js('!!__fw.viewer._lift'), 'Haken an: Ebene wieder da');
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(200);
    ok(await js('!__fw.viewer._lift && !__fw.viewer._depthPl'), 'anderer Reiter: keine Ebenen');
    // --- Meldungen: klein im freien Bildbereich, „mehr“ klappt auf, folgt der Breite der rechten Leiste
    const long = 'Parallel-Schlichten: Schneide zu kurz: An 1059 Stellen wird die Bahn angehoben, damit der Schaft nicht im Material reibt (z. B. in einer nicht ganz ausgeräumten Bohrung). Dort bleibt Material stehen – vorher ausräumen oder einen Fräser mit längerer Schneide nehmen. Gleichmäßige Belastung: Auf 408 mm Weg steht mehr Material als eingestellt.';
    await js(`import('./src/ui/app.js').then(m => { m.toast(${JSON.stringify(long)}, 'warn', 30000); m.toast('Gespeichert.', 'ok', 30000); })`); await wait(400);
    const geo = () => js(`JSON.stringify({ right: document.getElementById('right').getBoundingClientRect().left, left: document.getElementById('view').getBoundingClientRect().left, t: [...document.querySelectorAll('#view .tmsg')].map(t => { const b = t.getBoundingClientRect(); return { l: b.left, r: b.right, h: b.height, more: !!t.querySelector('.tb:not([hidden])[title="Ganze Meldung lesen"]'), text: t.textContent.length }; }) })`).then(JSON.parse);
    let g = await geo();
    ok(g.t.length === 2 && g.t.every(t => t.r <= g.right - 100 && t.l >= g.left), `Meldungen im Bild, nicht über den Leisten (${JSON.stringify(g)})`);
    ok(g.t[0].h < 60 && g.t[0].more && !g.t[1].more && g.t[0].text >= long.length, 'lange Meldung zweizeilig mit „mehr“, ganzer Text vorhanden; kurze ohne');
    await js(`document.querySelector('#view .tmsg .tb[title="Ganze Meldung lesen"]').click()`); await wait(200);
    g = await geo();
    ok(g.t[0].h > 100, `„mehr“ klappt die Meldung ganz auf (Höhe ${g.t[0].h})`);
    await js(`(() => { __fw.SETTINGS.panelRight = 520; return import('./src/ui/settings.js').then(m => m.applyPanels()); })()`); await wait(300);
    g = await geo();
    ok(g.t.every(t => t.r <= g.right - 100), `rechte Leiste breiter: Meldungen rücken mit (${JSON.stringify(g)})`);
    await js("document.querySelectorAll('#view .tmsg .tb[title=\"Schließen\"]').forEach(b => b.click())"); await wait(100);
    ok(await js("document.querySelectorAll('.tmsg').length === 0"), '× schließt die Meldungen');
    await shot('messen3_meldung');
    console.log(fails ? `${fails} FEHLER` : 'Messen und Höhen-Ebenen: bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
