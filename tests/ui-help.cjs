// Hilfefenster überall: Jede Einstellung (Operationen, Einrichtung, Werkzeuge, Rohling, Einstellungen, NC) erklärt sich
// beim Darüberfahren. Dazu: Schruppen und Schlichten getrennt in zwei Operationen.
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const shot = async (name) => { await wait(300); const img = await wc.capturePage(); fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG()); console.log('Bild', name); };
  const idle = async (max = 300000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob')) return; await wait(250); } throw new Error('Zeitüberschreitung'); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; };
  // Zeilen ohne Hilfe im Bereich sel (Felder und Werkzeug-Maße)
  const noHelp = (sel) => js(`[...document.querySelectorAll('${sel} .fld, ${sel} .dimrow')].filter(e => !e.classList.contains('hashelp') && e.querySelector('input,select,textarea')).map(e => (e.querySelector('label')?.textContent || '?').trim().slice(0, 40))`);
  // Auswahllisten: gewählter Text passt ins Feld, jeder Eintrag der aufgeklappten Liste passt ins Fenster
  const cutSel = (sel) => js(`(() => { const cv = document.createElement('canvas').getContext('2d'), out = [];
    for (const s of document.querySelectorAll('${sel} select')) {
      const r = s.getBoundingClientRect(); if (!r.width) continue;
      const cs = getComputedStyle(s); cv.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
      const pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + 22;
      const cur = s.options[s.selectedIndex]?.textContent || '';
      if (cv.measureText(cur).width + pad > s.clientWidth + 1) out.push('Feld: ' + cur);
      const room = Math.max(r.width, window.innerWidth - r.left - 4);
      for (const o of s.options) if (cv.measureText(o.textContent).width + pad > room) out.push('Liste: ' + o.textContent);
    }
    return [...new Set(out)]; })()`);
  const cutAll = new Set();
  const report = async (where, list) => { console.log((list.length ? 'FEHLER ' : 'OK    ') + `${where}: alle Einstellungen mit Hilfefenster${list.length ? ' – ohne: ' + list.join(', ') : ''}`); if (list.length) fails++; };
  try {
    await wait(1200);
    await js('__fw.api.loadDemo()'); await wait(1500);
    for (const ty of ['adaptive', 'rest', 'face', 'parallel', 'waterline', 'pocket', 'profile', 'drill', 'thread']) await js(`__fw.api.addOp('${ty}')`);
    await wait(400);
    // alle Operationen, alle Reiter, alles sichtbar (Alle, Schlichten an, Haltestege an …)
    const miss = new Set();
    const nOps = await js('__fw.S.project.ops.length');
    for (let i = 0; i < nOps; i++) {
      await js(`(() => { const o = __fw.S.project.ops[${i}]; if ('finish' in o) o.finish = true; if ('tabs' in o) o.tabs = true; if ('cycle' in o) o.cycle = 'peck'; })()`);
      for (const tab of ['tool', 'holes', 'area', 'heights', 'passes', 'links', 'finish']) {
        await js(`__fw.S.advanced = true; __fw.S.tab = '${tab}'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[${i}].id })`); await wait(40);
        for (const l of await noHelp('#props')) miss.add(l);
        for (const l of await cutSel('#props')) cutAll.add(l);
      }
    }
    await report('Operationen (alle Arten, alle Reiter)', [...miss]);
    // Feld ohne Zeichnung: Hilfefenster nur mit Text
    await js("__fw.S.tab = 'passes'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[0].id })"); await wait(200);
    await js("[...document.querySelectorAll('#props .fld.hashelp')].find(f => !f.classList.contains('hasimg')).dispatchEvent(new MouseEvent('mouseenter'))"); await wait(200);
    await check("(() => { const p = document.getElementById('diagpop'); return p && p.style.display === 'block' && !p.querySelector('.dp-img') && p.querySelector('.dp-d')?.textContent.length > 20; })()", 'Hilfefenster auch ohne Zeichnung (nur Text)');
    await shot('97_hilfe_ohne_bild');
    await js("document.querySelector('#props .fld.hashelp:not(.hasimg)').dispatchEvent(new MouseEvent('mouseleave'))"); await wait(100);
    // Einrichtung
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    await report('Einrichtung', await noHelp('#props'));
    for (const l of await cutSel('#props')) cutAll.add(l);
    // Werkzeug-Bibliothek: Hilfefenster neben dem Fenster (verdeckt die Maßzeichnung nicht)
    await js("document.getElementById('tb-werkzeug').click()"); await wait(600);
    await report('Werkzeug-Bibliothek', await noHelp('#modalbox'));
    for (const l of await cutSel('#modalbox')) cutAll.add(l);
    await js("document.querySelector('#modalbox .dimrow.hashelp').dispatchEvent(new MouseEvent('mouseenter'))"); await wait(200);
    await check("(() => { const p = document.getElementById('diagpop').getBoundingClientRect(), m = document.getElementById('modalbox').getBoundingClientRect(), d = document.querySelector('#modalbox .tdraw')?.getBoundingClientRect(); return document.getElementById('diagpop').style.display === 'block' && (!d || p.right <= d.left + 1 || p.left >= d.right - 1 || p.bottom <= d.top || p.top >= d.bottom); })()", 'Werkzeug-Bibliothek: Hilfefenster verdeckt die Maßzeichnung nicht');
    await shot('98_hilfe_werkzeug');
    await js("document.querySelector('#modalbox .mh button').click()"); await wait(300);
    await check("document.getElementById('diagpop').style.display !== 'block'", 'Fenster zu: Hilfefenster verschwindet');
    // Rohling (Rechteck, Zylinder, Abschneiden)
    await js("document.getElementById('tb-rohling').click()"); await wait(600);
    const rmiss = new Set();
    for (let s = 0; s < 3; s++) {
      await js(`document.querySelectorAll('#modalbox .seg.blshape button')[${s}]?.click()`); await wait(300);
      for (const l of await noHelp('#modalbox')) rmiss.add(l);
      for (const l of await cutSel('#modalbox')) cutAll.add(l);
    }
    await report('Rohling-Fenster', [...rmiss]);
    await js("document.querySelector('#modalbox .mh button').click()"); await wait(300);
    // Einstellungen (alle Seiten)
    await js("document.getElementById('tb-settings').click()"); await wait(400);
    const smiss = new Set(); const nSet = await js("document.querySelectorAll('.setnavi').length");
    for (let i = 0; i < nSet; i++) { await js(`document.querySelectorAll('.setnavi')[${i}].click()`); await wait(100); for (const l of await noHelp('#modalbox')) smiss.add(l); for (const l of await cutSel('#modalbox')) cutAll.add(l); }
    await report('Einstellungen', [...smiss]);
    await js("document.querySelector('#modalbox .mh button').click()"); await wait(300);
    // Schruppen und Schlichten getrennt: Op 1 (Adaptiv) nur Schruppen, neue Op nur Schlichten
    await js(`(() => { const ops = __fw.S.project.ops; ops.splice(1); ops[0].finish = false; ops[0].ver++; })()`);
    await js("__fw.api.addOp('adaptive')"); await wait(300);
    await js("__fw.S.tab = 'finish'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[1].id })"); await wait(200);
    await js("[...document.querySelectorAll('#props .fld')].find(f => f.querySelector('label').textContent.trim() === 'Schruppen').querySelector('input').click()"); await wait(200);
    await js("[...document.querySelectorAll('#props .fld')].find(f => f.querySelector('label').textContent.trim() === 'Schlichten').querySelector('input').click()"); await wait(200);
    await js("(() => { const o = __fw.S.project.ops[1]; o.finishSlopes = false; o.finishStepdown = 6; o.ver++; })()");
    await check("__fw.S.project.ops[1].rough === false && __fw.S.project.ops[1].finish === true", 'Zweite Operation: Schruppen aus, Schlichten an');
    await js("__fw.S.tab = 'passes'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[1].id })"); await wait(200);
    await check("/Schruppen ist aus/.test(document.querySelector('#props').textContent) && !document.querySelector('#props .fld')", 'Reiter Bahnen: Hinweis statt Schrupp-Einstellungen');
    await js('__fw.api.computeAll()'); await idle();
    await check("(() => { const r = __fw.S.results.get(__fw.S.project.ops[1].id); return r?.moves?.length > 500 && r.info.finishOnly && !__fw.api.roughingWarning(__fw.S.project.ops[1]); })()", 'Nur-Schlichten-Operation berechnet (vom Rohteil nach dem Schruppen)');
    await js("__fw.S.tab = 'tool'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[1].id })"); await wait(200);
    await shot('99_nur_schlichten');
    await js("document.getElementById('tb-nc').click()"); await wait(1200);
    await report('NC-Ausgabe', await noHelp('#modalbox'));
    for (const l of await cutSel('#modalbox')) cutAll.add(l);
    console.log((cutAll.size ? 'FEHLER ' : 'OK    ') + 'Auswahllisten: nichts abgeschnitten' + (cutAll.size ? ' – ' + [...cutAll].join(' | ') : '')); if (cutAll.size) fails++;
    await check("(__fw.lastNc.match(/\\(Adaptives Ausraeumen/g) || []).length >= 2", 'G-Code enthält Schruppen und Schlichten');
    await js("document.querySelector('#modalbox .mh button').click()"); await wait(300);
    // nur Schlichten ohne Schrupp-Operation davor: Teil gilt als schon geschruppt (Modell + Aufmaß), Rampen abschaltbar
    await js("(() => { __fw.S.project.ops.splice(0, 1); __fw.S.tab = 'finish'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[0].id }); })()"); await wait(300);
    await check("['Ausgangszustand', 'Rohmaterial am Modell seitlich', 'Schräg eintauchen (Rampe/Spirale)'].every(l => [...document.querySelectorAll('#props .fld label')].some(e => e.textContent.trim() === l))", 'Nur Schlichten: Ausgangszustand, Aufmaß vom Schruppen, Schalter Schräg eintauchen');
    await js("[...document.querySelectorAll('#props .fld')].find(f => f.querySelector('label').textContent.trim() === 'Schräg eintauchen (Rampe/Spirale)').querySelector('input').click()"); await wait(200);
    await check("!__fw.api.roughingWarning(__fw.S.project.ops[0]) && __fw.S.project.ops[0].finishRamp === false", 'Ohne Schruppen davor: keine Warnung (gilt als schon geschruppt), Rampe aus');
    await js('__fw.api.computeAll()'); await idle();
    await check("(() => { const r = __fw.S.results.get(__fw.S.project.ops[0].id); let ramps = 0; for (let i = 0; i < r.moves.length; i += 5) if (r.moves[i] === 3) ramps++; return r.moves.length > 500 && ramps === 0 && !r.warnings.some(w => /zu viel Material/.test(w)); })()", 'Schon geschruppt, Rampe aus: Bahn ohne Rampen, ohne „zu viel Material“');
    await shot('99b_nur_schlichten_geschruppt');
    // Außen und innen beide aus (alte Projekte: so wurde früher das Schruppen „abgeschaltet“): klare Meldung + Knopf
    await js("(() => { const o = __fw.S.project.ops[0]; o.boundary.inner = false; o.boundary.outer = false; o.ver++; __fw.S.tab = 'finish'; __fw.api.selectNode({ kind: 'op', id: o.id }); })()"); await wait(300);
    await shot('99c_aussen_innen_aus');
    await check("/beide aus/.test(document.querySelector('#props .note.warn')?.textContent || '')", 'Außen und innen aus: deutliche Meldung im Operationsfenster');
    await js('__fw.api.computeAll()'); await idle();
    await check("(() => { const r = __fw.S.results.get(__fw.S.project.ops[0].id); return !r.moves.length && r.warnings.length === 1 && /beide aus/.test(r.warnings[0]); })()", 'Außen und innen aus: Ergebnis sagt den echten Grund (nicht „kein Aufmaß“)');
    await js("[...document.querySelectorAll('#props .note.warn button')].find(b => b.textContent === 'Außen und innen einschalten').click()"); await wait(300);
    await check("__fw.S.project.ops[0].boundary.inner === true && __fw.S.project.ops[0].boundary.outer === true", 'Knopf „Außen und innen einschalten“ wirkt');
    await js('__fw.api.computeAll()'); await idle();
    await check("__fw.S.results.get(__fw.S.project.ops[0].id).moves.length > 500", 'danach wird wieder geschlichtet');
    // Simulation & Prüfung
    await js("__fw.api.selectNode({ kind: 'verify' })"); await wait(300);
    await report('Simulation & Prüfung', await noHelp('#props'));
  } catch (e) { console.log('Abbruch:', e); fails++; }
  console.log(fails ? `${fails} FEHLER` : 'Hilfe-Test bestanden.');
  app.exit(fails ? 1 : 0);
};
