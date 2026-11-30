// UI-Test 5: Englische Oberfläche – sucht deutsche Reste in allen Ansichten und Dialogen
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
const DIAGS = ['load', 'stepdown', 'stepover', 'angle', 'stockRadial', 'stockAxial', 'helix', 'ramp', 'entry', 'lead', 'overlap', 'stayDown', 'retract', 'clearance', 'retractMode', 'top', 'bottom', 'faceDepth', 'containment', 'offset', 'slope', 'climb', 'flat', 'rest', 'tolerance', 'side', 'cutThrough', 'tabs', 'profilePasses', 'cycle', 'peck', 'dwell', 'drillDepth', 'breakthrough', 'tipComp', 'pitch', 'threadDia', 'hand', 'threadPasses', 'radialAdjust', 'threadLength', 'rotStock', 'rotAxis', 'rotSides', 'rotRadial', 'rotFlank', 'rotPart', 'rotSim', 'rotRegion', 'rotAdapt', 'rotThread', 'rotDrill'];

module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const shot = async (name) => { await wait(400); fs.writeFileSync(path.join(OUT, name + '.png'), (await wc.capturePage()).toPNG()); console.log('Bild', name); };
  const idle = async (max = 300000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob')) return; await wait(250); } throw new Error('Zeitüberschreitung'); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; };
  const SCAN = `(async () => {
    if (!window.__deWords) {
      const EN = (await import('./src/ui/i18n-en.js')).default;
      const words = (t) => t.replace(/\\{\\d\\}/g, ' ').split(/[^A-Za-zÄÖÜäöüß]+/).filter(w => w.length >= 4);
      const en = new Set(Object.values(EN).flatMap(words).map(w => w.toLowerCase()));
      window.__deWords = new Set(Object.keys(EN).flatMap(words).map(w => w.toLowerCase()).filter(w => !en.has(w)));
    }
    const DW = window.__deWords;
    const G = { test: (s) => /[äöüßÄÖÜ„]/.test(s) || s.split(/[^A-Za-zÄÖÜäöüß]+/).some(w => DW.has(w.toLowerCase())) };
    const ok = (s) => !s || !G.test(s.replace(/Frezari/g, ''));
    const R = window.__untr || (window.__untr = new Map());
    const add = (s, where) => { s = s.trim(); if (!R.has(s)) R.set(s, where); };
    const skip = (n) => { for (let e = n.parentElement; e; e = e.parentElement) if (['TEXTAREA', 'PRE', 'CODE', 'SCRIPT', 'STYLE'].includes(e.tagName) || e.hidden || e.id === 'measlabel') return true; return false; };
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let n;
    while ((n = w.nextNode())) {
      if (n.nodeType === 3) { if (!ok(n.nodeValue) && !skip(n)) add(n.nodeValue, 'text'); }
      else for (const a of ['title', 'placeholder']) { const v = n.getAttribute(a); if (!ok(v)) add(v, a); }
    }
    for (const i of document.querySelectorAll('.props input[type=text], .mb input[type=text]')) if (/^-?\\d+,\\d+$/.test(i.value)) add('Komma in Zahl: ' + i.value, 'input');
    return R.size;
  })()`;
  const scan = (label) => js(SCAN).then(n => n && console.log(`  nach „${label}“: ${n} offene Texte`));
  try {
    win.setContentSize(1440, 900); await wait(1200);
    // Sprache umstellen und neu laden
    await js("(async () => { const s = (await window.fw.storeGet('einstellungen')) || {}; s.lang = 'en'; await window.fw.storeSet('einstellungen', s); })()");
    wc.reload(); await wait(3000);
    await check("document.documentElement.lang === 'en'", 'Sprache Englisch aktiv');
    await check("[...document.querySelectorAll('.tblabel')].some(e => e.textContent === 'Roughing')", 'Werkzeugleiste englisch (Roughing)');
    await scan('Start');
    await js('__fw.api.loadHolePlate()'); await wait(1500);
    await js("__fw.api.selectNode({kind:'setup'})"); await wait(300); await scan('Einrichtung');
    await shot('70_en_einrichtung');
    for (const ty of ['face', 'adaptive', 'pocket', 'rest', 'profile', 'parallel', 'waterline', 'drill', 'thread']) await js(`__fw.api.addOp('${ty}')`);
    await wait(500); await scan('Operationen anlegen');
    await check("__fw.S.project.ops[1].name === 'Adaptive clearing'", 'Neue Operation heißt englisch (Adaptive clearing)');
    await js('__fw.api.computeAll()'); await idle(); await scan('Berechnen');
    for (let i = 0; i < 9; i++) for (const tab of ['tool', 'holes', 'area', 'heights', 'passes', 'links', 'finish']) {
      await js(`__fw.S.advanced = true; __fw.S.tab = '${tab}'; if ('${tab}' === 'finish' && 'finish' in __fw.S.project.ops[${i}]) __fw.S.project.ops[${i}].finish = true; __fw.api.selectNode({kind:'op', id: __fw.S.project.ops[${i}].id})`); await wait(60);
      await scan(`Op ${i} ${tab}`);
    }
    await js("__fw.S.tab = 'tool'; __fw.api.selectNode({kind:'op', id: __fw.S.project.ops[8].id})"); await wait(300);
    await shot('71_en_gewinde');
    await js("__fw.S.tab = 'passes'; __fw.api.selectNode({kind:'op', id: __fw.S.project.ops[1].id})"); await wait(300);
    await shot('72_en_adaptiv');
    await js('__fw.api.verifyAll()'); await idle(); await js("__fw.api.selectNode({kind:'verify'})"); await wait(400); await scan('Prüfen');
    await shot('73_en_pruefen');
    await js("__fw.api.toggleMeasure(true)"); await wait(200); await scan('Messen'); await js("__fw.api.toggleMeasure(false)");
    // Fräser-Bibliothek: jeden Typ einmal anzeigen
    await js("document.getElementById('tb-werkzeug').click()"); await wait(500); await scan('Bibliothek');
    const nTiles = await js("document.querySelectorAll('.ttile').length");
    for (let i = 0; i < nTiles; i++) { await js(`document.querySelectorAll('.ttile')[${i}].click()`); await wait(80); await scan('Fräsertyp ' + i); }
    await shot('74_en_bibliothek');
    await js("document.getElementById('modal').hidden = true");
    // NC-Dialog und eigene Maschine
    await js("document.getElementById('tb-nc').click()"); await wait(1200); await scan('NC-Code');
    await shot('75_en_nc');
    await js("[...document.querySelectorAll('#modal button, #modal .mcard, #modal div')].find(e => e.textContent.trim().startsWith('+ Custom machine'))?.click()"); await wait(600); await scan('Eigene Maschine');
    await shot('76_en_eigene_maschine');
    await js("document.getElementById('modal').hidden = true");
    // Rohling fräsen: alle Varianten
    await js("document.getElementById('tb-rohling').click()"); await wait(600); await scan('Rohling Rechteck');
    await js("(() => { const s = document.querySelectorAll('#modalbox select')[0]; s.value = 'pocket'; s.dispatchEvent(new Event('change')); })()"); await wait(300); await scan('Rohling Tasche');
    await js("(() => { const s = document.querySelectorAll('#modalbox select')[0]; s.value = 'outside'; s.dispatchEvent(new Event('change')); })()"); await wait(200);
    await js("[...document.querySelectorAll('#modalbox .blshape button')][2].click()"); await wait(300);
    await js("(() => { const c = [...document.querySelectorAll('#modalbox .fld')].find(f => f.textContent.startsWith('Tabs'))?.querySelector('input'); if (c) { c.checked = true; c.dispatchEvent(new Event('change')); } })()"); await wait(300); await scan('Rohling Zylinder Stege');
    await js("[...document.querySelectorAll('#modalbox .seg button')].find(b => b.textContent === 'G-Code').click()"); await wait(200); await scan('Rohling G-Code');
    await shot('78_en_rohling');
    await js("[...document.querySelectorAll('#modalbox .seg button')].find(b => b.textContent === 'Preview').click()"); await wait(100);
    await js("[...document.querySelectorAll('#modalbox .blshape button')][3].click()"); await wait(300); await scan('Rohling Abschneiden');
    await js("(() => { const c = [...document.querySelectorAll('#modalbox .fld')].find(f => f.textContent.startsWith('Tabs'))?.querySelector('input'); if (c) { c.checked = true; c.dispatchEvent(new Event('change')); } })()"); await wait(300);
    await js("(() => { const s = [...document.querySelectorAll('#modalbox .fld')].find(f => f.textContent.startsWith('Cut line')).querySelector('select'); s.value = 'y'; s.dispatchEvent(new Event('change')); })()"); await wait(300); await scan('Rohling Abschneiden waagerecht');
    await shot('79_en_abschneiden');
    await js("[...document.querySelectorAll('#modalbox .blshape button')][1].click()"); await wait(300); await scan('Rohling Vieleck');
    await js("document.querySelector('#modalbox .ogrid [data-a=b]').click()"); await wait(200);
    await js("(() => { const s = [...document.querySelectorAll('#modalbox .fld')].find(f => f.textContent.startsWith('Origin Z'))?.querySelector('select'); if (!s) return; s.value = 'bottom'; s.dispatchEvent(new Event('change')); })()"); await wait(300); await scan('Rohling Vieleck Z unten');
    await js("[...document.querySelectorAll('#modalbox .blshape button')][0].click()"); await wait(200);
    await js("document.getElementById('modal').hidden = true");
    // Einstellungen: alle Reiter
    await js("document.getElementById('tb-settings').click()"); await wait(400);
    const nSet = await js("document.querySelectorAll('.setnavi').length");
    for (let i = 0; i < nSet; i++) { await js(`document.querySelectorAll('.setnavi')[${i}].click()`); await wait(100); await scan('Einstellungen ' + i); }
    await js("document.querySelectorAll('.setnavi')[1].click()"); await shot('77_en_einstellungen');
    await js("document.getElementById('modal').hidden = true");
    await js("document.getElementById('tb-hilfe').click()"); await wait(300); await scan('Hilfe');
    await js("document.getElementById('modal').hidden = true");
    // alle Erklärzeichnungen
    await js(`(async () => { const m = await import('./src/ui/diagrams.js'); const d = document.createElement('div'); d.id = 'diagtest'; d.innerHTML = ${JSON.stringify(DIAGS)}.map(n => m.diagram(n)).join(''); document.body.append(d); })()`);
    await wait(300); await scan('Zeichnungen'); await js("document.getElementById('diagtest').remove()");
    // Bereich: negative Auswahl (Text, Knöpfe, Liste)
    await js("__fw.S.tab = 'area'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops.find(o => o.type === 'adaptive').id })"); await wait(300);
    await js("document.getElementById('area-minus').click()"); await wait(200);
    await js("(() => { const o = __fw.S.project.ops.find(o => o.type === 'adaptive'); o.boundary.facesEx = [__fw.S.project.model.groups[0]]; o.boundary.shapes.push({ type: 'rect', mode: 'exclude', x0: -5, y0: -5, x1: 0, y1: 0 }); __fw.api.selectNode({ kind: 'op', id: o.id }); })()"); await wait(300); await scan('Bereich nicht bearbeiten');
    await js("document.getElementById('area-plus').click()"); await wait(200);
    await js("__fw.S.tab = 'area'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops.find(o => o.type === 'drill').id })"); await wait(300); await scan('Bereich Bohren');
    // Nullpunkt-Arten, Antippen, Seite 2 (gewendet), NC-Ausgabe je Seite
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    const kind = (v) => js(`(() => { const s = document.querySelector('#origin-grp select'); s.value = '${v}'; s.dispatchEvent(new Event('change')); })()`);
    await kind('pick'); await wait(300); await scan('Nullpunkt antippen');
    await js("document.querySelector('#hint button')?.click()"); await wait(200); await scan('Nullpunkt am Modell');
    await kind('model'); await wait(200); await scan('Nullpunkt Modell');
    await kind('stock'); await wait(200);
    await js("document.querySelector('#origin-grp .ogp[data-a=c]').click()"); await wait(200); await scan('Nullpunkt Mitte');
    await js("__fw.api.createSide2('y')"); await wait(1500); await scan('Seite 2');
    await shot('80_en_seite2');
    await js("document.getElementById('tb-nc').click()"); await wait(800); await scan('NC Seite 2');
    await js("document.getElementById('modal').hidden = true");
    await js("__fw.api.switchSide(0)"); await wait(1500); await scan('Seite 1');
    // 4-Achs: Einrichtung, Werkzeugleiste, alle vier Operationen (Reiter), Prüfung-Panel
    await js("__fw.S.project.sides = null; __fw.S.project.side = 0; __fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    await js("document.querySelector('#mode-4').click()"); await wait(2000); await idle(); await scan('4-Achs Einrichtung');
    for (const t of ['rotadapt', 'rot3p1', 'umfang', 'flanken', 'rotgewinde', 'rotbohren', 'rothelix', 'abstechen']) { await js(`document.querySelector('#tb-${t}').click()`); await wait(300); await scan('4-Achs ' + t);
      const tabs = await js("[...document.querySelectorAll('.tabs .tab')].length");
      for (let k = 0; k < tabs; k++) { await js(`document.querySelectorAll('.tabs .tab')[${k}].click()`); await wait(150); await scan(`4-Achs ${t} Reiter ${k}`); } }
    // Gewinde 4-Achs: alle Arten der Bereichs-Auswahl, dann quer zur Drehachse (Reiter „4-Achs“ und „Bereich“)
    for (const sel of ['end', 'edge', 'face', 'two', 'manual']) {
      await js(`(() => { const o = __fw.S.project.ops.find(x => x.type === 'rotThread'); o.thrSel = '${sel}'; __fw.S.tab = 'area'; __fw.api.selectNode({ kind: 'op', id: o.id }); })()`); await wait(300); await scan('4-Achs Gewinde Bereich ' + sel);
    }
    for (const tab of ['rot', 'area']) {
      await js(`(() => { const o = __fw.S.project.ops.find(x => x.type === 'rotThread'); o.thrMethod = 'radial'; __fw.S.tab = '${tab}'; __fw.api.selectNode({ kind: 'op', id: o.id }); })()`); await wait(300); await scan('4-Achs Gewinde quer ' + tab);
    }
    // Bereich: alle Arten (Werte mit Tiefengrenze, Kante, zwei Kanten, Fläche mit Ø-Grenze)
    for (const [sel, extra] of [['manual', 'o.depthLimit = true;'], ['edge', "o.regLenMode = 'value';"], ['two', ''], ['face', "o.depthLimit = true; o.depthBy = 'dia';"]]) {
      await js(`(() => { const o = __fw.S.project.ops.find(x => x.type === 'rotAdaptive'); o.regSel = '${sel}'; ${extra} __fw.S.tab = 'area'; __fw.api.selectNode({ kind: 'op', id: o.id }); })()`); await wait(300); await scan('4-Achs Bereich ' + sel);
    }
    // Bohren 4-Achs mit einer Bohrung von Hand (Liste, beide Seiten, Bohrtiefe)
    await js("(() => { const o = __fw.S.project.ops.find(x => x.type === 'rotDrill'); o.bothSides = true; o.mhOpen = true; o.rHoles = [{ dx: 5, d: [0, 1], t: 0, s0: 0, s1: 8, r: 2, internal: true, aDeg: 0, manual: true }]; __fw.S.tab = 'area'; __fw.api.selectNode({ kind: 'op', id: o.id }); })()"); await wait(300); await scan('4-Achs Bohren Bereich');
    await js("__fw.api.selectNode({ kind: 'verify' })"); await wait(300); await scan('4-Achs Prüfen');
    await shot('81_en_4achs');
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    await js("document.querySelector('#mode-3').click()"); await wait(1500); await idle();
    await check("window.__deWords && window.__deWords.size > 300 && window.__deWords.has('durchsichtig') && window.__deWords.has('rohteil')", 'Prüfwörterliste aktiv (' + await js('window.__deWords?.size') + ' Wörter)');
    const list = await js('JSON.stringify([...(window.__untr || new Map())])');
    const L = JSON.parse(list);
    if (L.length) { console.log(`FEHLER ${L.length} nicht übersetzte Texte:`); for (const [s, w] of L) console.log(`   [${w}] ${s.slice(0, 160)}`); fails++; }
    else console.log('OK    keine deutschen Reste gefunden');
    // zurück auf Deutsch
    await js("(async () => { const s = (await window.fw.storeGet('einstellungen')) || {}; s.lang = 'de'; await window.fw.storeSet('einstellungen', s); })()");
    console.log(fails ? `${fails} FEHLER` : 'Sprachtest bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
