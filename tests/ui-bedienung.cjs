// UI-Test 6: Bedienung – Rechtsklick-Menü, Tasten, Seitenleisten ziehen, Reiter nicht abgeschnitten,
// Modell frei drehen / Fläche nach oben, veraltete Folge-Operationen, Logo, Warnung „Schlichten ohne Schruppen“
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const shot = async (name) => { await wait(400); fs.writeFileSync(path.join(OUT, name + '.png'), (await wc.capturePage()).toPNG()); console.log('Bild', name); };
  const idle = async (max = 300000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob')) return; await wait(250); } throw new Error('Zeitüberschreitung'); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; };
  const key = async (keyCode, modifiers = []) => { wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers }); wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers }); await wait(250); };
  const nOps = () => js('__fw.S.project.ops.length');
  try {
    win.setContentSize(1440, 900); await wait(1500);
    await check("(() => { const r = document.querySelector('.logo svg .lg-bg'); return r && getComputedStyle(r).fill.replace(/\\s/g, '') === 'rgb(17,19,23)'; })()", 'Logo schwarz (unabhängig von der Akzentfarbe)');
    // eigene Titelleiste: Fensterknöpfe, Werkzeugleiste als Fenstergriff, Projektname unter dem Logo
    await check("document.body.classList.contains('customframe') && !!document.getElementById('win-min') && !!document.getElementById('win-max') && !!document.getElementById('win-close')", 'eigene Titelleiste mit Fensterknöpfen');
    await check("getComputedStyle(document.getElementById('toolbar')).webkitAppRegion === 'drag' || getComputedStyle(document.getElementById('toolbar')).getPropertyValue('-webkit-app-region') === 'drag'", 'Werkzeugleiste ist Fenstergriff (ziehen)');
    for (const w of [1440, 1280, 1000]) {
      win.setContentSize(w, 900); await wait(400);
      await check(`(() => { const r = document.getElementById('win-close').getBoundingClientRect(); const t = document.getElementById('toolbar'); return Math.abs(r.right - innerWidth) <= 1 && r.top <= 1 && t.scrollWidth <= t.clientWidth + 1 && document.getElementById('tb-hilfe').getBoundingClientRect().right <= r.left; })()`, `Fensterknöpfe ganz oben rechts sichtbar (Breite ${w})`);
    }
    await check("(() => { const s = document.querySelector('.tbscroll'); return s.scrollWidth > s.clientWidth; })()", 'bei 1000 px rollt die Werkzeugleiste seitlich (Mausrad)');
    win.setContentSize(1440, 900); await wait(400);
    await check("(() => { const s = document.querySelector('.tbscroll'); return s.scrollWidth <= s.clientWidth + 1; })()", 'bei 1440 px passt die ganze Werkzeugleiste');
    // Schriftzug „Frezari“ bleibt einzeilig
    win.setContentSize(1600, 900); await wait(400);
    await check("(() => { const t = document.querySelector('.logo .lg-t'); return getComputedStyle(t).display !== 'none' && t.textContent.startsWith('Frezari') && t.querySelector('b').getBoundingClientRect().height < 24; })()", 'bei 1600 px Schriftzug „Frezari“ sichtbar, einzeilig');
    win.setContentSize(1440, 900); await wait(400);
    await js('__fw.api.loadDemo()'); await wait(1200);
    await check("document.getElementById('projname').textContent.startsWith('Beispielteil')", 'Projektname unter dem Logo');
    await js("__fw.api.addOp('parallel')"); await wait(300);
    await check("!!__fw.api.roughingWarning(__fw.S.project.ops[0]) && !!document.querySelector('#props .note.warn')", 'Warnung: Schlichten ohne Schruppen');
    await js('__fw.api.deleteOp(__fw.S.project.ops[0])');
    await js("__fw.api.addOp('adaptive')"); await js("__fw.api.addOp('rest')"); await js("__fw.api.addOp('parallel')"); await wait(300);
    await check('!__fw.api.roughingWarning(__fw.S.project.ops[2])', 'keine Warnung, wenn vorher geschruppt wird');

    // Reiter bei Standardbreite in einer Zeile (deutsch: längste Namen)
    for (const ty of [0, 1, 2]) {
      await js(`__fw.S.advanced = true; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[${ty}].id })`); await wait(80);
      await check("[...document.querySelectorAll('#props .tab')].every(e => e.scrollWidth <= e.clientWidth + 1)", `Reiternamen ungekürzt (Op ${ty})`);
      await check("(() => { const t = [...document.querySelectorAll('#props .tab')]; return t.length >= 4 && new Set(t.map(e => Math.round(e.getBoundingClientRect().top))).size === 1; })()", `Reiter in einer Zeile (Op ${ty})`);
    }
    // Rechtsklick-Menü
    const nodeXY = async (i) => JSON.parse(await js(`(() => { const n = [...document.querySelectorAll('#tree .tnode')].filter(e => /^\\d+\\. /.test(e.querySelector('.tn-name')?.textContent || ''))[${i}]; const r = n.getBoundingClientRect(); return JSON.stringify([Math.round(r.left + 40), Math.round(r.top + r.height / 2)]); })()`));
    let [x, y] = await nodeXY(0);
    wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'right', clickCount: 1 }); wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'right', clickCount: 1 }); wc.sendInputEvent({ type: 'contextMenu', x, y }); await wait(400);
    if (!(await js('!!document.querySelector(".ctxmenu")'))) await js(`document.elementFromPoint(${x}, ${y}).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: ${x}, clientY: ${y} }))`), await wait(300);
    await check("!!document.querySelector('.ctxmenu') && document.querySelectorAll('.ctxmenu .ci').length >= 8", 'Rechtsklick öffnet das Menü');
    await check(`__fw.S.sel.kind === 'op' && __fw.S.sel.id === __fw.S.project.ops[0].id`, 'Rechtsklick wählt die Operation aus');
    await shot('80_kontextmenue');
    const n0 = await nOps();
    await js("[...document.querySelectorAll('.ctxmenu .ci')].find(e => e.textContent.startsWith('Duplizieren')).click()"); await wait(300);
    await check(`__fw.S.project.ops.length === ${n0 + 1} && __fw.S.project.ops[1].name.includes('(Kopie)') && !document.querySelector('.ctxmenu')`, 'Menü: Duplizieren');
    await js("__fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[1].id })"); await js('document.activeElement.blur()');
    await key('Delete');
    await check(`__fw.S.project.ops.length === ${n0}`, 'Taste Entf löscht die gewählte Operation');
    await key('Z', ['control']);
    await check(`__fw.S.project.ops.length === ${n0 + 1}`, 'Strg+Z holt die gelöschte Operation zurück');
    await js("__fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[0].id })"); await js('document.activeElement.blur()');
    await key('D', ['control']);
    await check(`__fw.S.project.ops.length === ${n0 + 2}`, 'Strg+D dupliziert');
    await key('F2');
    await check("document.activeElement?.classList.contains('title')", 'F2 setzt den Cursor in den Namen');
    await js('document.activeElement.blur()');
    // Menü: Nach unten, Ausschalten, Löschen
    await js("__fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[1].id })");
    const id1 = await js('__fw.S.project.ops[1].id');
    [x, y] = await nodeXY(1);
    await js(`document.elementFromPoint(${x}, ${y}).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: ${x}, clientY: ${y} }))`); await wait(200);
    await js("[...document.querySelectorAll('.ctxmenu .ci')].find(e => e.textContent.startsWith('Nach unten')).click()"); await wait(200);
    await check(`__fw.S.project.ops[2].id === '${id1}'`, 'Menü: Nach unten');
    [x, y] = await nodeXY(2);
    await js(`document.elementFromPoint(${x}, ${y}).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: ${x}, clientY: ${y} }))`); await wait(200);
    await js("[...document.querySelectorAll('.ctxmenu .ci')].find(e => e.textContent.startsWith('Ausschalten')).click()"); await wait(200);
    await check(`__fw.S.project.ops[2].enabled === false`, 'Menü: Ausschalten');
    [x, y] = await nodeXY(2);
    await js(`document.elementFromPoint(${x}, ${y}).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: ${x}, clientY: ${y} }))`); await wait(200);
    await js("[...document.querySelectorAll('.ctxmenu .ci')].find(e => e.textContent.startsWith('Löschen')).click()"); await wait(200);
    await check(`!__fw.S.project.ops.some(o => o.id === '${id1}')`, 'Menü: Löschen');
    await key('Escape');
    // nur Adaptiv, Rest, Parallel behalten
    await js("__fw.S.project.ops.splice(0, __fw.S.project.ops.length, ...__fw.S.project.ops.filter(o => !o.name.includes('(Kopie)'))); __fw.api.selectNode({ kind: 'setup' })");

    // Folge-Operationen veralten, wenn sich eine vorherige ändert
    await js('__fw.api.computeAll()'); await idle();
    await check("__fw.S.project.ops.every(o => __fw.api.opStatus(o) === 'fertig')", 'alle berechnet');
    await js("(() => { const a = __fw.S.project.ops[0]; a.optimalLoad = +(a.optimalLoad * 1.2).toFixed(2); a.ver++; })()");
    // Parallel rechnet mit dem Rohteil nach den Operationen davor (Schaftschutz) – wird also auch veraltet
    await check("__fw.api.opStatus(__fw.S.project.ops[1]) === 'veraltet' && __fw.api.opStatus(__fw.S.project.ops[2]) === 'veraltet'", 'Rest und Parallel werden veraltet, wenn Adaptiv geändert wird');
    await js('__fw.api.computeAll()'); await idle();
    await js('__fw.api.toggleOpEnabled(__fw.S.project.ops[0])');
    await check("__fw.api.opStatus(__fw.S.project.ops[1]) === 'veraltet'", 'Rest wird veraltet, wenn Adaptiv ausgeschaltet wird');
    await js('__fw.api.toggleOpEnabled(__fw.S.project.ops[0])');
    await check("__fw.api.opStatus(__fw.S.project.ops[1]) === 'fertig'", 'wieder eingeschaltet: Rest wieder aktuell');
    await js('__fw.api.verifyAll()'); await idle();
    await check("!!__fw.S.verify && [...document.querySelectorAll('.nextstep .ns-d b')].some(b => b.textContent === 'Ausgeben')", 'nach dem Prüfen: nächster Schritt „Ausgeben“');
    await js("(() => { const o = __fw.S.project.ops[2]; o.stepover = +(o.stepover * 0.9).toFixed(3); o.ver++; })()"); await js('__fw.api.computeAll()'); await idle();
    await js("__fw.api.selectNode({ kind: 'verify' })"); await wait(200);
    await check("[...document.querySelectorAll('.nextstep .ns-d b')].some(b => b.textContent === 'Prüfen')", 'nach Neuberechnung: nächster Schritt wieder „Prüfen“');
    await js('__fw.api.verifyAll()'); await idle();
    await js("(() => { const o = __fw.S.project.ops[2]; o.stepover = +(o.stepover * 0.9).toFixed(3); o.ver++; })(); __fw.api.selectNode({ kind: 'verify' })"); await wait(200);
    await check("[...document.querySelectorAll('.nextstep .ns-d b')].some(b => b.textContent === 'Prüfen') || [...document.querySelectorAll('.nextstep .ns-d b')].some(b => b.textContent === 'Berechnen')", 'nach Änderung ohne Neuberechnung: Ausgeben nicht mehr vorgeschlagen');
    await check("[...document.querySelectorAll('#props .note.warn')].some(n => n.textContent.includes('erneut'))", 'Prüfergebnis als veraltet markiert');

    // Einstellungen mit Strg+,
    await js("__fw.api.selectNode({ kind: 'setup' }); document.activeElement.blur()");
    wc.sendInputEvent({ type: 'keyDown', keyCode: ',', modifiers: ['control'] }); wc.sendInputEvent({ type: 'char', keyCode: ',', modifiers: ['control'] }); wc.sendInputEvent({ type: 'keyUp', keyCode: ',', modifiers: ['control'] }); await wait(400);
    await check("!document.getElementById('modal').hidden && !!document.querySelector('.setnav')", 'Strg+, öffnet die Einstellungen');
    await js("document.getElementById('modal').hidden = true");

    // Speichern mit Strg+S und (Mac) ⌘+S: Projekt hat schon einen Dateinamen → ohne Dialog, Format frezari-1
    for (const [mod, name] of [['control', 'strg'], ['meta', 'cmd']]) {
      const f = path.join(OUT, `taste-${name}.fwk`); fs.rmSync(f, { force: true });
      await js(`__fw.S.project.file = ${JSON.stringify(f)}; document.activeElement.blur()`);
      await key('S', [mod]); await wait(600);
      let fmt = null; try { fmt = JSON.parse(fs.readFileSync(f, 'utf8')).format; } catch { /* fehlt */ }
      await check(`${JSON.stringify(fmt)} === 'frezari-1'`, `${name === 'cmd' ? '⌘' : 'Strg'}+S speichert das Projekt (Format ${fmt})`);
    }

    // Seitenleisten ziehen
    const lw0 = await js("document.getElementById('left').getBoundingClientRect().width");
    const rz = JSON.parse(await js("(() => { const r = document.querySelector('.resizer.l').getBoundingClientRect(); return JSON.stringify([Math.round(r.left + r.width / 2), Math.round(r.top + 300)]); })()"));
    wc.sendInputEvent({ type: 'mouseMove', x: rz[0], y: rz[1] });
    wc.sendInputEvent({ type: 'mouseDown', x: rz[0], y: rz[1], button: 'left', clickCount: 1 }); await wait(50);
    for (let k = 1; k <= 10; k++) { wc.sendInputEvent({ type: 'mouseMove', x: rz[0] + k * 10, y: rz[1], button: 'left', modifiers: ['leftButtonDown'] }); await wait(20); }
    wc.sendInputEvent({ type: 'mouseUp', x: rz[0] + 100, y: rz[1], button: 'left', clickCount: 1 }); await wait(300);
    const lw1 = await js("document.getElementById('left').getBoundingClientRect().width");
    console.log(`  linke Leiste ${lw0} → ${lw1} px`);
    await check(`${lw1} > ${lw0} + 80 && Math.abs(__fw.SETTINGS?.panelLeft ?? ${lw1}) > 0`, 'linke Leiste breiter gezogen');
    const rr = JSON.parse(await js("(() => { const r = document.querySelector('.resizer.r').getBoundingClientRect(); return JSON.stringify([Math.round(r.left + r.width / 2), Math.round(r.top + 300)]); })()"));
    const rw0 = await js("document.getElementById('right').getBoundingClientRect().width");
    wc.sendInputEvent({ type: 'mouseMove', x: rr[0], y: rr[1] });
    wc.sendInputEvent({ type: 'mouseDown', x: rr[0], y: rr[1], button: 'left', clickCount: 1 }); await wait(50);
    for (let k = 1; k <= 10; k++) { wc.sendInputEvent({ type: 'mouseMove', x: rr[0] + k * 10, y: rr[1], button: 'left', modifiers: ['leftButtonDown'] }); await wait(20); }
    wc.sendInputEvent({ type: 'mouseUp', x: rr[0] + 100, y: rr[1], button: 'left', clickCount: 1 }); await wait(300);
    const rw1 = await js("document.getElementById('right').getBoundingClientRect().width");
    console.log(`  rechte Leiste ${rw0} → ${rw1} px (Minimum 290)`);
    await check(`${rw1} < ${rw0} - 30 && ${rw1} >= 290`, 'rechte Leiste schmaler gezogen, nicht unter das Minimum');
    // Bei schmaler rechter Leiste: nichts abgeschnitten (alle Reiter sichtbar, kein seitliches Überlaufen)
    for (const i of [0, 1, 2]) {
      for (const tab of ['tool', 'passes', 'links', 'finish']) {
        await js(`__fw.S.advanced = true; __fw.S.tab = '${tab}'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[${i}].id })`); await wait(80);
        const bad = await js(`(() => { const R = document.getElementById('right').getBoundingClientRect(); const out = []; for (const e of document.querySelectorAll('#props .tab, #props .fld > *, #props .btn, #props .gt')) { const r = e.getBoundingClientRect(); if (r.width && (r.right > R.right + 0.5 || r.left < R.left - 0.5)) out.push(e.className + ':' + (e.textContent || '').trim().slice(0, 20)); } const p = document.getElementById('props'); if (p.scrollWidth > p.clientWidth + 1) out.push('props überläuft ' + p.scrollWidth + '>' + p.clientWidth); return out.join(' | '); })()`);
        if (bad) { console.log(`FEHLER abgeschnitten (Op ${i}, ${tab}): ${bad}`); fails++; }
      }
    }
    console.log('OK    Prüfung „nichts abgeschnitten“ bei schmaler Leiste durchgelaufen');
    await js("__fw.S.tab = 'passes'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[0].id })");
    await shot('81_schmale_leiste');
    // Doppelklick = Standardbreite
    await js("document.querySelector('.resizer.r').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))"); await wait(200);
    await check(`Math.abs(document.getElementById('right').getBoundingClientRect().width - ${rw0}) < 2`, 'Doppelklick: Standardbreite');

    // Modell drehen
    await js("__fw.api.selectNode({ kind: 'setup' })");
    const box = () => js('JSON.stringify((({xmin,xmax,ymin,ymax,zmin,zmax}) => [xmax-xmin, ymax-ymin, zmax-zmin].map(v => +v.toFixed(2)))(__fw.api.modelBox ? __fw.api.modelBox() : __fw.S.project.model.box))');
    const b0 = JSON.parse(await js("JSON.stringify((() => { const p = __fw.S.project.model.pos; let a=[1e9,1e9,1e9,-1e9,-1e9,-1e9]; for (let i=0;i<p.length;i+=3) for (let k=0;k<3;k++){ a[k]=Math.min(a[k],p[i+k]); a[k+3]=Math.max(a[k+3],p[i+k]); } return [a[3]-a[0],a[4]-a[1],a[5]-a[2]].map(v=>+v.toFixed(2)); })())"));
    const dims = async () => JSON.parse(await js("JSON.stringify((() => { const p = __fw.S.project.model.pos; let a=[1e9,1e9,1e9,-1e9,-1e9,-1e9]; for (let i=0;i<p.length;i+=3) for (let k=0;k<3;k++){ a[k]=Math.min(a[k],p[i+k]); a[k+3]=Math.max(a[k+3],p[i+k]); } return [a[3]-a[0],a[4]-a[1],a[5]-a[2]].map(v=>+v.toFixed(2)); })())"));
    void box;
    await js("[...document.querySelectorAll('#props button')].find(b => b.textContent === 'X 90°').click()"); await wait(500);
    let d = await dims();
    await check(`${Math.abs(d[1] - b0[2]) < 0.05 && Math.abs(d[2] - b0[1]) < 0.05}`, `X 90°: Y und Z getauscht (${b0} → ${d})`);
    await js("[...document.querySelectorAll('#props button')].find(b => b.textContent === 'Z 90°').click()"); await wait(500);
    d = await dims();
    await check(`${Math.abs(d[0] - b0[2]) < 0.05 && Math.abs(d[1] - b0[0]) < 0.05 && Math.abs(d[2] - b0[1]) < 0.05}`, `danach Z 90° um die Tischachse (${d})`);
    await js('__fw.api.setModelRot([0, 0, 30])'); await wait(400);
    d = await dims();
    const exp = [b0[0] * Math.cos(Math.PI / 6) + b0[1] * Math.sin(Math.PI / 6), b0[0] * Math.sin(Math.PI / 6) + b0[1] * Math.cos(Math.PI / 6)];
    await check(`${Math.abs(d[0] - exp[0]) < 0.2 && Math.abs(d[1] - exp[1]) < 0.2 && Math.abs(d[2] - b0[2]) < 0.05}`, `beliebiger Winkel Z 30° (${d}, erwartet ≈ ${exp.map(v => v.toFixed(2))})`);
    await check("__fw.S.project.model.rot.join() === '0,0,30' && [...document.querySelectorAll('#props .fld')].some(f => f.textContent.includes('Drehung um Z') && f.querySelector('input')?.value === '30')", 'Winkel im Feld angezeigt');
    // Fläche nach oben: eine senkrechte Seitenwand (Normale waagrecht) anklicken
    await js('__fw.api.setModelRot([0, 0, 0])'); await wait(300);
    const side = await js(`(() => { const m = __fw.S.project.model, G = m.groups, area = new Map();
      for (let t = 0; t < G.length; t++) { const n = __fw.api.faceNormal({ group: G[t], tri: t }); if (Math.abs(n[1] + 1) < 1e-3) area.set(G[t], t); }
      const [g, t] = [...area][0]; return JSON.stringify({ group: g, tri: t }); })()`);
    await js(`__fw.api.orientFace(${side}, 'up')`); await wait(400);
    await check(`(() => { const f = ${side}; const n = __fw.api.faceNormal(f); return n[2] > 0.999; })()`, 'Fläche nach oben: gewählte Wand (vorher −Y) zeigt jetzt nach +Z');
    const rotUp = await js('__fw.S.project.model.rot.join()');
    await js(`__fw.api.orientFace(${side}, 'down')`); await wait(400);
    await check(`(() => { const f = ${side}; const n = __fw.api.faceNormal(f); const p = __fw.S.project.model.pos; let zmin = 1e9; for (let i = 2; i < p.length; i += 3) zmin = Math.min(zmin, p[i]); const o = f.tri * 9; return n[2] < -0.999 && Math.abs(p[o + 2] - zmin) < 1e-3; })()`, 'Fläche auf den Tisch: Wand zeigt nach −Z und liegt unten');
    await key('Z', ['control']); await wait(300);
    await check(`__fw.S.project.model.rot.join() === '${rotUp}'`, 'Strg+Z macht die Drehung rückgängig');
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(200);
    await shot('82_einrichtung_drehen');
    // Hell mit anderer Akzentfarbe: Logo bleibt schwarz, Menü lesbar
    await js("(async () => { const m = await import('./src/ui/settings.js'); m.SETTINGS.theme = 'light'; m.SETTINGS.accent = '#16e919'; m.applySettings(); })()"); await wait(400);
    await check("(() => { const r = document.querySelector('.logo svg .lg-bg'); return getComputedStyle(r).fill.replace(/\\s/g, '') === 'rgb(17,19,23)'; })()", 'Logo bleibt schwarz bei grüner Akzentfarbe (hell)');
    await js("__fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[0].id })"); await wait(200);
    [x, y] = await nodeXY(0);
    await js(`document.elementFromPoint(${x}, ${y}).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: ${x}, clientY: ${y} }))`); await wait(300);
    await shot('83_hell_gruen_menue');
    await key('Escape');
    await js("(async () => { const m = await import('./src/ui/settings.js'); m.SETTINGS.theme = 'dark'; m.SETTINGS.accent = '#f0a030'; m.applySettings(); })()");
    // Schnittgeschwindigkeit in jeder Operation: Vc eingeben → Drehzahl, Drehzahl ändern → Vc
    for (const ty of ['face', 'adaptive', 'pocket', 'rest', 'profile', 'parallel', 'waterline', 'drill', 'thread']) await js(`__fw.api.addOp('${ty}')`);
    await check(`__fw.S.project.ops.every(o => { __fw.S.tab = 'tool'; __fw.api.selectNode({ kind: 'op', id: o.id }); return [...document.querySelectorAll('#props .fld label')].some(l => l.textContent.startsWith('Schnittgeschwindigkeit')); })`, 'Schnittgeschwindigkeit in allen Operationen');
    const vcInp = "[...document.querySelectorAll('#props .fld')].find(r => r.querySelector('label').textContent.startsWith('Schnittgeschwindigkeit')).querySelector('input')";
    const rpmInp = "[...document.querySelectorAll('#props .fld')].find(r => r.querySelector('label').textContent.startsWith('Drehzahl')).querySelector('input')";
    await js("__fw.S.tab = 'tool'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops.find(o => o.type === 'adaptive').id })"); await wait(200);
    await js(`(() => { const i = ${vcInp}; i.value = '150'; i.dispatchEvent(new Event('change')); })()`); await wait(200);
    await check(`(() => { const o = __fw.S.project.ops.find(o => o.type === 'adaptive'), d = __fw.S.library.find(t => t.id === o.toolId).diameter; return o.rpm === Math.round(150000 / (Math.PI * d)) && ${rpmInp}.value.replace(',', '.') == o.rpm; })()`, 'Vc 150 m/min ergibt passende Drehzahl');
    await js(`(() => { const i = ${rpmInp}; i.value = '10000'; i.dispatchEvent(new Event('change')); })()`); await wait(200);
    await check(`(() => { const o = __fw.S.project.ops.find(o => o.type === 'adaptive'), d = __fw.S.library.find(t => t.id === o.toolId).diameter; return ${vcInp}.value == Math.round(Math.PI * d * 10) && !('vc' in o); })()`, 'Drehzahl ändern aktualisiert Vc (nicht gespeichert)');
    // Lage des Modells im Rohteil: Abstand links 5 mm, Mittig
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    const gapInp = (lbl) => `[...document.querySelectorAll('#props .fld')].find(f => f.querySelector('label')?.textContent.startsWith('${lbl}'))?.querySelector('input')`;
    await js(`(() => { const i = ${gapInp('Links (X−)')}; i.value = '5'; i.dispatchEvent(new Event('change')); })()`); await wait(400);
    await check("(async () => { const A = await import('./src/ui/app.js'); const st = A.stockBox(), mb = __fw.S.project.model.box; return Math.abs(mb.xmin - st.xmin - 5) < 1e-6; })()", 'Abstand links 5 mm verschiebt das Rohteil');
    await check(`(async () => { const A = await import('./src/ui/app.js'); const st = A.stockBox(), mb = __fw.S.project.model.box; const r = ${gapInp('Rechts (X+)')}; return !!r && Math.abs(parseFloat(r.value.replace(',', '.')) - (st.xmax - mb.xmax)) < 1e-3; })()`, 'Abstand rechts passt sich an (Größe bleibt)');
    await shot('86_modell_im_rohteil');
    await js("[...document.querySelectorAll('#props button')].find(b => b.textContent.includes('Mittig')).click()"); await wait(400);
    await check("(async () => { const A = await import('./src/ui/app.js'); const st = A.stockBox(), mb = __fw.S.project.model.box; return Math.abs((mb.xmin - st.xmin) - (st.xmax - mb.xmax)) < 1e-6; })()", '„Mittig“ setzt das Modell in die Mitte');
    // Ansichtswürfel: Überfahren zeigt den Bereich (Ecke = schräg, Mitte = gerade)
    {
      await js("__fw.viewer.setView('iso')"); await wait(200);
      const cr = await js('(() => { const b = document.querySelector("#viewcube canvas").getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; })()');
      const hov = async (fx, fy) => { wc.sendInputEvent({ type: 'mouseMove', x: Math.round(cr[0] + cr[2] * fx), y: Math.round(cr[1] + cr[3] * fy) }); await wait(150); };
      await hov(0.5, 0.5); await hov(0.5, 0.52);
      await check("(() => { const c = document.querySelector('#viewcube canvas'); return /45°/.test(c.title) && /OBEN/.test(c.title); })()", 'Würfel: Ecke beim Überfahren als schräge Ansicht erkannt (Titel)');
      await check('__fw.viewcube ? __fw.viewcube.hl.children.length === 3 : true', 'Würfel: Ecke hebt drei Flächenstücke hervor');
      await hov(0.5, 0.27);
      await check("(() => { const c = document.querySelector('#viewcube canvas'); return /OBEN/.test(c.title) && !/45°/.test(c.title); })()", 'Würfel: Mitte der Oberseite = gerade Draufsicht');
      await shot('87_wuerfel_hover');
      wc.sendInputEvent({ type: 'mouseMove', x: 700, y: 450 }); await wait(100);
    }
    // Bereich „nur Modell + Abstand“ und Helix-Anzeige
    await js("__fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops.find(o => o.type === 'adaptive').id }); __fw.S.tab = 'area'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops.find(o => o.type === 'adaptive').id })"); await wait(300);
    await check("['Außen bearbeiten', 'Innen bearbeiten'].every(l => [...document.querySelectorAll('#props .fld.hasimg label')].some(e => e.textContent.trim() === l))", 'Bereich: Schalter „Außen bearbeiten“ / „Innen bearbeiten“ mit Bild');
    await js("(() => { const c = [...document.querySelectorAll('#props .fld')].find(f => f.textContent.includes('Innen bearbeiten')).querySelector('input'); c.checked = false; c.dispatchEvent(new Event('change')); })()"); await wait(300);
    await check("__fw.S.project.ops.find(o => o.type === 'adaptive').boundary.inner === false && __fw.S.project.ops.find(o => o.type === 'adaptive').boundary.outer !== false", 'Innen aus wird am Bereich gespeichert');
    await js("(() => { const c = [...document.querySelectorAll('#props .fld')].find(f => f.textContent.includes('Innen bearbeiten')).querySelector('input'); c.checked = true; c.dispatchEvent(new Event('change')); })()"); await wait(300);
    // „Innen fräsen“ nur bei nur innen; Standard „nur Taschen“, Auswahl wird gespeichert
    const imSel = "[...document.querySelectorAll('#props .fld')].find(f => f.querySelector('label')?.textContent.trim() === 'Innen fräsen')?.querySelector('select')";
    await check(`!${imSel}`, '„Innen fräsen“ fehlt, solange auch außen bearbeitet wird');
    await js("(() => { const c = [...document.querySelectorAll('#props .fld')].find(f => f.textContent.includes('Außen bearbeiten')).querySelector('input'); c.checked = false; c.dispatchEvent(new Event('change')); })()"); await wait(300);
    await check(`${imSel}?.value === 'pocket'`, 'nur innen: „Innen fräsen“ erscheint, Standard „nur Taschen“');
    await js(`(() => { const e = ${imSel}; e.value = 'all'; e.dispatchEvent(new Event('change')); })()`); await wait(300);
    await check("__fw.S.project.ops.find(o => o.type === 'adaptive').boundary.innerMode === 'all'", '„alles innerhalb des Randes“ wird am Bereich gespeichert');
    await js("(() => { const o = __fw.S.project.ops.find(o => o.type === 'adaptive'); delete o.boundary.innerMode; o.boundary.outer = true; o.ver++; __fw.api.selectNode({ kind: 'op', id: o.id }); })()"); await wait(300);
    // Tiefe je Seite begrenzen: Schalter, Feld erscheint, Wert wird am Bereich gespeichert
    const fld = (t) => `[...document.querySelectorAll('#props .fld')].find(f => f.querySelector('label')?.textContent.trim() === '${t}')`;
    await check(`!${fld('Außen Tiefe begrenzen')}`, 'Tiefe je Seite nicht im Reiter Bereich');
    await js("__fw.S.tab = 'heights'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops.find(o => o.type === 'adaptive').id })"); await wait(300);
    await check(`!!${fld('Außen Tiefe begrenzen')} && !!${fld('Innen Tiefe begrenzen')} && !${fld('Innen höchstens Tiefe')}`, 'Höhen: „Außen/Innen Tiefe begrenzen“ da, Tiefe erst nach Einschalten');
    await js(`(() => { const c = ${fld('Innen Tiefe begrenzen')}.querySelector('input'); c.checked = true; c.dispatchEvent(new Event('change')); })()`); await wait(300);
    await js(`(() => { const i = ${fld('Innen höchstens Tiefe')}.querySelector('input'); i.value = '25'; i.dispatchEvent(new Event('change')); })()`); await wait(300);
    await check("(() => { const b = __fw.S.project.ops.find(o => o.type === 'adaptive').boundary; return b.innerLimit === true && b.innerDepth === 25 && !b.outerLimit; })()", 'Innen höchstens 25 mm wird am Bereich gespeichert');
    await js(`(() => { const c = ${fld('Innen Tiefe begrenzen')}.querySelector('input'); c.checked = false; c.dispatchEvent(new Event('change')); })()`); await wait(300);
    await js("__fw.S.tab = 'area'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops.find(o => o.type === 'adaptive').id })"); await wait(300);
    await js("[...document.querySelectorAll('#props button')].find(b => b.textContent.includes('Umriss')).click()"); await wait(400);
    await check("(() => { const b = __fw.S.project.ops.find(o => o.type === 'adaptive').boundary; return b.containment === 'inside' && b.shapes.some(s => s.silhouette) && b.silOffset === 10; })()", 'Schnellwahl „Nur Modell + 10 mm“ legt den Umriss als Bereich an');
    await check("[...document.querySelectorAll('#props .shape')].some(e => e.textContent.includes('3D-Modell-Umriss + 10 mm')) && !!document.querySelector('#props .fld.hasimg .dthumb svg')", 'Umriss in der Liste benannt, Erklärbild am Feld');
    // Abstand 0 und negativ: Umriss wird gleich erneuert
    const silInp = `[...document.querySelectorAll('#props .fld')].find(f => f.textContent.includes('3D-Modell-Umriss + Abstand')).querySelector('input')`;
    await js(`(() => { const i = ${silInp}; i.value = '-2'; i.dispatchEvent(new Event('change')); })()`); await wait(400);
    await check("(() => { const b = __fw.S.project.ops.find(o => o.type === 'adaptive').boundary, m = __fw.S.project.model.box; const P = b.shapes.filter(s => s.silhouette); let x0 = 1e9; for (const s of P) for (const [x] of s.pts) x0 = Math.min(x0, x); return b.silOffset === -2 && P.length > 0 && Math.abs(x0 - (m.xmin + 2)) < 0.3; })()", 'Abstand −2 mm: Umriss nach innen verkleinert');
    await check("[...document.querySelectorAll('#props .shape')].some(e => e.textContent.includes('3D-Modell-Umriss − 2 mm')) && !!document.querySelector('#props .note.warn')", 'Liste zeigt „− 2 mm“, Hinweis: Fräser passt nicht um das Modell');
    await js(`(() => { const i = ${silInp}; i.value = '10'; i.dispatchEvent(new Event('change')); })()`); await wait(400);
    await shot('88_bereich_umriss');
    await js("__fw.api.computeOp(__fw.S.project.ops.find(o => o.type === 'adaptive'))"); await idle();
    await check(`(() => { const o = __fw.S.project.ops.find(o => o.type === 'adaptive'), r = __fw.S.results.get(o.id), m = __fw.S.project.model.box; let ok = r && r.moves.length > 0;
      const R = __fw.S.library.find(t => t.id === o.toolId).diameter / 2;
      for (let q = 0; ok && q < r.moves.length; q += 5) { if (r.moves[q] === 0) continue; const x = r.moves[q + 1], y = r.moves[q + 2]; if (x < m.xmin - 10 + R - 0.3 || x > m.xmax + 10 - R + 0.3 || y < m.ymin - 10 + R - 0.3 || y > m.ymax + 10 - R + 0.3) ok = false; } return ok; })()`, 'Bahnen bleiben innerhalb Modell + 10 mm');
    await js("__fw.S.tab = 'tool'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops.find(o => o.type === 'adaptive').id })"); await wait(300);
    await check("/Helix-Eintauchen/.test(document.querySelector('#props').textContent)", 'Ergebnis zeigt Helix-Eintauchen');
    await check("['Helix-/Rampenvorschub', 'Eintauchvorschub', 'Verbindungsvorschub'].every(l => [...document.querySelectorAll('#props .fld label')].some(e => e.textContent.startsWith(l)))", 'Helix-, Eintauch- und Verbindungsvorschub auch in „Einfach“ sichtbar');
    await check("['Drehzahl', 'Schnittgeschwindigkeit', 'Vorschub', 'Helix-/Rampenvorschub', 'Verbindungsvorschub', 'Eintauchvorschub', 'Kühlung'].every(l => [...document.querySelectorAll('#props .fld.hasimg label')].some(e => e.textContent.trim() === l))", 'Schnittwerte: alle Felder mit Erklärbild');
    for (const [lbl, nm] of [['Helix-/Rampenvorschub', '89_bild_helixvorschub'], ['Schnittgeschwindigkeit', '90_bild_vc']]) {
      await js(`[...document.querySelectorAll('#props .fld.hasimg')].find(f => f.querySelector('label').textContent.trim() === '${lbl}').dispatchEvent(new MouseEvent('mouseenter'))`); await shot(nm);
    }
    await js("document.getElementById('diagpop').style.display = 'none'");
    await check('__fw.viewer.ortho === true', 'Ansicht startet in Parallelprojektion');
    await js("__fw.S.tab = 'links'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops.find(o => o.type === 'adaptive').id })"); await wait(200);
    await check("[...document.querySelectorAll('#props .fld.hasimg label')].some(e => e.textContent.trim() === 'Enge Nuten am Stück durchfräsen')", 'Option „Enge Nuten am Stück durchfräsen“ im Reiter Verbinden (mit Bild)');
    // Reiter Schlichten: Schalter, nach dem Einschalten alle Felder mit Zeichnung
    await js("__fw.S.tab = 'finish'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops.find(o => o.type === 'adaptive').id })"); await wait(200);
    await check("[...document.querySelectorAll('#props .tab')].some(e => e.textContent === 'Schlichten' && e.classList.contains('on'))", 'Reiter „Schlichten“ vorhanden');
    await check("['Schruppen', 'Schlichten'].every(l => [...document.querySelectorAll('#props .fld.hasimg label')].some(e => e.textContent.trim() === l)) && document.querySelectorAll('#props .fld').length === 2", 'Schlichten-Reiter: nur die Schalter Schruppen/Schlichten, solange Schlichten aus');
    // Schalter wirklich anklicken: Die übrigen Felder müssen sofort erscheinen
    await js("[...document.querySelectorAll('#props .fld')].find(f => f.querySelector('label').textContent.trim() === 'Schlichten').querySelector('input').click()"); await wait(300);
    await check("(() => { const s = [...document.querySelectorAll('#props .fld')].find(f => f.textContent.includes('Schlichtfräser'))?.querySelector('select'); return !!s && s.value === '' && s.options[0].textContent === 'gleicher Fräser wie beim Schruppen'; })()", 'Schlichten: Schlichtfräser wählbar, Standard „gleicher Fräser wie beim Schruppen“');
    await check("['Schnittwerte Schlichten', 'Wände', 'Böden', 'Genauigkeit und Aufmaß'].every(t => [...document.querySelectorAll('#props .gt')].some(e => e.textContent.startsWith(t)))", 'Schlichten: Gruppen Schnittwerte, Wände, Böden, Genauigkeit und Aufmaß');
    await check("['Drehzahl', 'Schlichtvorschub', 'Eintauchvorschub', 'Rampenvorschub', 'Zwischenbahnen auf Schrägen und Rundungen', 'Aufmaß nach Schlichten seitlich', 'Aufmaß nach Schlichten Boden', 'Gleichlauf'].every(l => [...document.querySelectorAll('#props .fld label')].some(e => e.textContent.trim() === l))", 'Schlichten: eigene Drehzahl, Vorschübe, Aufmaß, Gleichlauf');
    // Kugelfräser als Schlichtfräser wählen -> eigene Schnittwerte
    await js("(() => { const o = __fw.S.project.ops.find(o => o.type === 'adaptive'); const b = __fw.S.library.find(t => t.type === 'ball' && t.id !== o.toolId); const s = [...document.querySelectorAll('#props .fld')].find(f => f.textContent.includes('Schlichtfräser')).querySelector('select'); s.value = b.id; s.dispatchEvent(new Event('change')); })()"); await wait(300);
    await check("(() => { const o = __fw.S.project.ops.find(o => o.type === 'adaptive'); const b = __fw.api.getTool(o.finishToolId); return b && b.type === 'ball' && o.finishRpm > 0 && o.finishFeed > 0; })()", 'Schlichten: Kugelfräser gewählt, Schnittwerte gesetzt');
    await check("!![...document.querySelectorAll('#props .fld')].find(f => f.textContent.includes('Zwischenbahnen'))", 'Schlichten: Felder nach Fräserwahl weiter sichtbar');
    await js("(() => { const o = __fw.S.project.ops.find(o => o.type === 'adaptive'); o.finishToolId = ''; __fw.api.selectNode({ kind: 'op', id: o.id }); })()"); await wait(200);
    await check("['Wände, Schrägen und Rundungen', 'Ebene Böden', 'Genauigkeit', 'Schlichtvorschub', 'Zustelltiefe Wände', 'Stufenhöhe auf Schrägen', 'Bahnabstand Böden'].every(l => [...document.querySelectorAll('#props .fld.hasimg label')].some(e => e.textContent.trim() === l))", 'Schlichten: alle Felder mit Zeichnung');
    await check("Math.abs(__fw.S.project.ops.find(o => o.type === 'adaptive').finishTolerance - 0.01) < 1e-9", 'Schlichten: Genauigkeit 0,01 mm voreingestellt');
    await shot('92_schlichten');
    await js("(() => { const o = __fw.S.project.ops.find(o => o.type === 'adaptive'); o.finish = false; o.ver++; __fw.S.tab = 'links'; __fw.api.selectNode({ kind: 'op', id: o.id }); })()"); await wait(200);
    await js('__fw.api.computeAll()'); await idle();   // Schalter geändert -> Operation neu rechnen
    await js("[...document.querySelectorAll('#props .fld.hasimg')].find(f => f.textContent.includes('Enge Nuten')).dispatchEvent(new MouseEvent('mouseenter'))"); await shot('91_enge_nut');
    await js("document.getElementById('diagpop').style.display = 'none'; __fw.S.tab = 'tool'");
    // Simulation ausblenden und per Rechtsklick löschen
    // Erklärung zur Werkzeugleiste: 1 s über „Adaptiv“ → Fenster mit Zeichnung und Punkten; Haken stellt sie ab
    {
      const c = await js("(() => { const b = document.getElementById('tb-adaptiv').getBoundingClientRect(); return [Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2)]; })()");
      const vis = "(() => { const p = document.getElementById('tbpop'); return !!p && p.style.display === 'block'; })()";
      wc.sendInputEvent({ type: 'mouseMove', x: c[0], y: c[1] }); await wait(400);
      await check(`!${vis}`, 'Erklärung erscheint nicht sofort');
      await wait(1000);
      await check(`${vis} && document.querySelector('#tbpop .tp-t').textContent === 'Adaptives Ausräumen' && !!document.querySelector('#tbpop .tp-img svg') && document.querySelectorAll('#tbpop li').length >= 2 && !document.getElementById('tb-adaptiv').title`, 'Nach 1 s: Erklärung „Adaptives Ausräumen“ mit Zeichnung und Punkten (kein zweiter Hinweis)');
      await shot('93_symbol_erklaerung');
      wc.sendInputEvent({ type: 'mouseMove', x: 900, y: 500 }); await wait(500);
      await check(`!${vis} && !!document.getElementById('tb-adaptiv').title`, 'Maus weg: Erklärung zu, Hinweis wieder da');
      wc.sendInputEvent({ type: 'mouseMove', x: c[0], y: c[1] }); await wait(1300);
      await js("(() => { const i = document.querySelector('#tbpop .tp-off input'); i.checked = true; i.dispatchEvent(new Event('change')); })()"); await wait(200);
      await check(`(async () => !${vis} && (await import('./src/ui/settings.js')).SETTINGS.toolbarHelp === false)()`, 'Haken „nicht mehr zeigen“ schließt die Erklärung und stellt sie ab');
      wc.sendInputEvent({ type: 'mouseMove', x: 900, y: 500 }); await wait(300);
      wc.sendInputEvent({ type: 'mouseMove', x: c[0], y: c[1] }); await wait(1300);
      await check(`!${vis}`, 'Erklärungen aus: kein Fenster mehr');
      await js("import('./src/ui/settings.js').then(m => { m.SETTINGS.toolbarHelp = true; })");
      wc.sendInputEvent({ type: 'mouseMove', x: 900, y: 500 }); await wait(300);
    }
    // Werkzeugleiste an der unteren Kante in der Höhe ziehen: Symbole werden größer, Doppelklick = Standard
    {
      const p = await js("(() => { const b = document.getElementById('tb-resize').getBoundingClientRect(); return [Math.round(b.x + 400), Math.round(b.y + b.height / 2)]; })()");
      const sz = () => js("parseFloat(getComputedStyle(document.querySelector('#tb-adaptiv svg')).width)");
      const s0 = await sz();
      wc.sendInputEvent({ type: 'mouseDown', x: p[0], y: p[1], button: 'left', clickCount: 1 }); await wait(50);
      for (let k = 1; k <= 10; k++) { wc.sendInputEvent({ type: 'mouseMove', x: p[0], y: p[1] + k * 2, button: 'left', modifiers: ['leftButtonDown'] }); await wait(30); }
      wc.sendInputEvent({ type: 'mouseUp', x: p[0], y: p[1] + 20, button: 'left', clickCount: 1 }); await wait(300);
      const s1 = await sz();
      await js("document.getElementById('tb-resize').dispatchEvent(new MouseEvent('dblclick'))"); await wait(200);
      const s2 = await sz();
      await check(`${s1} > ${s0} + 15 && ${s2} === ${s0}`, `Werkzeugleiste in der Höhe ziehen: Symbole ${s0} → ${s1} px, Doppelklick → ${s2} px`);
    }
    await js('__fw.sim.start(); __fw.sim.speed = 1'); await wait(800);
    // Start/Pause mit echter Maus mehrmals hintereinander (Taste gedrückt über mehrere Bilder): jeder Klick muss ankommen
    {
      const pb = await js("(() => { const r = __fw.sim.playBtn.getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)]; })()");
      const seq = [];
      for (let k = 0; k < 4; k++) {
        wc.sendInputEvent({ type: 'mouseDown', x: pb[0], y: pb[1], button: 'left', clickCount: 1 }); await wait(120);
        wc.sendInputEvent({ type: 'mouseUp', x: pb[0], y: pb[1], button: 'left', clickCount: 1 }); await wait(250);
        seq.push(await js('__fw.sim.playing'));
      }
      await check(`${JSON.stringify(seq)}.join() === 'false,true,false,true'`, `Simulation: Start/Pause per Mausklick viermal hintereinander (${seq.join(', ')})`);
    }
    await js('__fw.sim.stop(true)');
    const simNode = `[...document.querySelectorAll('#tree .tnode')].find(n => n.textContent.includes('Simulation & Prüfung'))`;
    await check(`!!${simNode}.querySelector('.eye') && __fw.viewer.simActive === true`, 'Simulation läuft, Auge am Baum-Eintrag');
    await js(`${simNode}.querySelector('.eye').click()`); await wait(200);
    await check(`__fw.viewer.simActive === false && ${simNode}.querySelector('.eye.off') && __fw.viewer.groups.stock.visible`, 'Auge blendet die Simulation aus (Rohteil wieder normal)');
    await js(`${simNode}.querySelector('.eye').click()`); await wait(200);
    await check('__fw.viewer.simActive === true', 'Auge blendet sie wieder ein');
    await js(`(() => { const n = ${simNode}, r = n.getBoundingClientRect(); n.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: r.left + 20, clientY: r.top + 5 })); })()`); await wait(200);
    await check("[...document.querySelectorAll('.ctxmenu .ci')].some(e => e.textContent.includes('Simulation löschen'))", 'Rechtsklick: Menü mit „Simulation löschen“');
    await js("[...document.querySelectorAll('.ctxmenu .ci')].find(e => e.textContent.includes('Simulation löschen')).click()"); await wait(200);
    await check(`__fw.viewer.groups.sim.children.length === 0 && __fw.viewer.simActive === false && !${simNode}.querySelector('.eye')`, 'Simulation gelöscht');
    // Rohling fräsen: Fenster öffnen, Rechteck → G-Code, Zylinder mit Haltestegen, Tasche
    await js("document.getElementById('tb-rohling').click()"); await wait(600);
    await check("document.querySelector('#modalbox h2')?.textContent === 'Rohling fräsen' && /M30/.test(document.querySelector('#modalbox textarea.code').value)", 'Rohling-Fenster öffnet, G-Code mit M30 da');
    await check("(() => { const x = document.querySelector('#modalbox .mh button'), t = document.getElementById('toolbar').getBoundingClientRect(), r = x.getBoundingClientRect(); const st = (e) => getComputedStyle(e).webkitAppRegion || getComputedStyle(e).getPropertyValue('-webkit-app-region'); return r.top < t.bottom && st(x) === 'no-drag' && st(document.getElementById('modal')) === 'no-drag'; })()", 'Schließen-Kreuz liegt über der Titelleiste, ist aber klickbar (kein Fenster-Ziehbereich)');
    await check("!!document.querySelector('#modalbox .blprev svg path') && /Laufzeit/.test(document.querySelector('#modalbox .blinfo').textContent)", 'Vorschau mit Bahnen und Laufzeit');
    await js("[...document.querySelectorAll('#modalbox .blshape button')][2].click()"); await wait(300);
    await js("(() => { const c = [...document.querySelectorAll('#modalbox .fld')].find(f => f.textContent.startsWith('Haltestege'))?.querySelector('input'); c.checked = true; c.dispatchEvent(new Event('change')); })()"); await wait(300);
    await check("/G2|G3/.test(document.querySelector('#modalbox textarea.code').value) && [...document.querySelectorAll('#modalbox .fld label')].some(l => l.textContent.startsWith('Stegbreite'))", 'Zylinder: Kreisbögen im G-Code, Stegfelder sichtbar');
    await shot('84_rohling_zylinder');
    await js("(() => { const s = [...document.querySelectorAll('#modalbox .fld')].find(f => f.textContent.startsWith('Bearbeitung')).querySelector('select'); s.value = 'pocket'; s.dispatchEvent(new Event('change')); })()"); await wait(300);
    await check("/Kreistasche/.test(document.querySelector('#modalbox textarea.code').value) && !document.querySelector('#modalbox .note.err')", 'Tasche: G-Code für Kreistasche');
    // Abschneiden: Platte 100 × 50, senkrecht bei 40 mm
    await js("[...document.querySelectorAll('#modalbox .blshape button')][3].click()"); await wait(300);
    await check("/Abschneiden/.test(document.querySelector('#modalbox textarea.code').value) && /links 40 mm · rechts 54 mm/.test(document.querySelector('#modalbox .blinfo').textContent) && !!document.querySelector('#modalbox .blprev svg path[stroke=\"#ffa040\"]')", 'Abschneiden: G-Code, Stückmaße 40/54, Schnittkante in der Vorschau');
    await js("(() => { const c = [...document.querySelectorAll('#modalbox .fld')].find(f => f.textContent.startsWith('Haltestege'))?.querySelector('input'); c.checked = true; c.dispatchEvent(new Event('change')); })()"); await wait(300);
    await shot('85_rohling_abschneiden');
    await check("(() => { const r = document.querySelector('#modalbox').getBoundingClientRect(); return r.right <= innerWidth && r.bottom <= innerHeight; })()", 'Abschneiden-Fenster passt in das Fenster');
    await js("[...document.querySelectorAll('#modalbox .blshape button')][2].click()"); await wait(300);
    await check("(() => { const r = document.querySelector('#modalbox').getBoundingClientRect(); return r.right <= innerWidth && r.bottom <= innerHeight; })()", 'Rohling-Fenster passt in das Fenster');
    // Vieleck: Sechseck, Nullpunkt hinten rechts unten, 5 mm von der Kante
    await js("[...document.querySelectorAll('#modalbox .blshape button')][1].click()"); await wait(300);
    await check("/Sechseck/.test(document.querySelector('#modalbox textarea.code').value) && !document.querySelector('#modalbox .note.err') && !!document.querySelector('#modalbox .blprev svg .blshape path')", 'Vieleck: G-Code für Sechseck, Umriss in der Vorschau');
    for (const [n, name] of [[3, 'Dreieck'], [5, 'F(ü|ue)nfeck'], [8, 'Achteck']]) {
      await js(`(() => { const s = [...document.querySelectorAll('#modalbox .fld')].find(f => f.textContent.startsWith('Ecken')).querySelector('select'); s.value = '${n}'; s.dispatchEvent(new Event('change')); })()`); await wait(250);
      await check(`/${name}/.test(document.querySelector('#modalbox textarea.code').value) && !document.querySelector('#modalbox .note.err')`, `Vieleck: ${name}`);
    }
    await js("document.querySelector('#modalbox .ogrid [data-a=\"br\"]').click()"); await wait(250);
    await js("(() => { const s = [...document.querySelectorAll('#modalbox .fld')].find(f => f.textContent.startsWith('Nullpunkt Z')).querySelector('select'); s.value = 'bottom'; s.dispatchEvent(new Event('change')); })()"); await wait(250);
    await js("(() => { const i = [...document.querySelectorAll('#modalbox .fld')].find(f => f.textContent.startsWith('X: Abstand von rechts')).querySelector('input'); i.value = '5'; i.dispatchEvent(new Event('change')); })()"); await wait(250);
    await check("/hinten rechts/.test(document.querySelector('#modalbox .blinfo').textContent) && /Unterseite/.test(document.querySelector('#modalbox .blinfo').textContent) && /X 5/.test(document.querySelector('#modalbox .blinfo').textContent)", 'Nullpunkt hinten rechts, Z unten, 5 mm von der Kante');
    await shot('86_rohling_vieleck');
    await js("document.getElementById('modal').hidden = true");
    await check("(async () => (await window.fw.storeGet('rohling'))?.mode === 'pocket')()", 'Eingaben werden gemerkt');
    console.log(fails ? `${fails} FEHLER` : 'Bedienungstest bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
