// Geführte Einstellung (guide.js): startet beim Anlegen einer Strategie, hebt die gefragte Einstellung hervor, dunkelt
// den Rest ab, führt bis „Jetzt berechnen“. Danach startet sie für diese Strategie nicht mehr von selbst, aber über
// „Geführt“. Abschaltbar. Jede 3-Achs-Strategie lässt sich bis zum Ende durchklicken (übersprungene Schritte hängen nicht).
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const shot = async (name) => { await wait(300); const img = await wc.capturePage(); fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG()); console.log('Bild', name); };
  const idle = async (max = 600000) => { const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob && !!__fw.S.gridInfo')) return; await wait(300); } };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; };
  const card = "document.querySelector('#props .g-card')";
  const step = `(${card}?.querySelector('.g-n')?.textContent || '')`;
  const click = (txt) => js(`(() => { const b = [...(${card}?.querySelectorAll('button') || [])].find(b => b.textContent === ${JSON.stringify(txt)}); if (b) b.click(); return !!b; })()`);
  try {
    await wait(1200);
    await js('__fw.SETTINGS.guide = true; __fw.SETTINGS.guideDone = {}');
    await js('__fw.api.loadDemo()'); await wait(1500);
    await js("__fw.api.addOp('adaptive', { guide: true })"); await wait(400);
    await check(`!!${card} && /1 \\/ /.test(${step})`, 'Adaptiv neu: Führung startet bei Schritt 1');
    await check("!!document.querySelector('#props .fld.g-focus[data-key=\"toolId\"]') && document.querySelector('#props .pbody').classList.contains('guiding')", 'Schritt 1: Fräser hervorgehoben, Rest abgedunkelt');
    await shot('guide_01_fraeser');
    await click('Weiter'); await wait(300);
    await check("!!document.querySelector('#props .grp.g-focus[data-grp=\"Schnittwerte\"]')", 'Schritt 2: Schnittwerte hervorgehoben');
    await shot('guide_02_schnittwerte');
    await click('Empfohlen übernehmen'); await wait(400);
    await check("__fw.S.tab === 'area' && !!document.querySelector('#props .grp.g-focus')", 'Empfohlen übernehmen: weiter zum Bereich (Reiter gewechselt)');
    await shot('guide_03_bereich');
    // selbst den Reiter wechseln: Führung bleibt, Karte bietet „Zum Schritt“
    await js("document.querySelector('#props .tab[data-tab=\"tool\"]').click()"); await wait(300);
    await check(`__fw.S.tab === 'tool' && [...${card}.querySelectorAll('button')].some(b => b.textContent === 'Zum Schritt')`, 'eigener Reiterwechsel: Führung wartet mit „Zum Schritt“');
    await click('Zum Schritt'); await wait(300);
    await check("__fw.S.tab === 'area'", '„Zum Schritt“ führt zurück');
    for (let k = 0; k < 15 && await click('Weiter'); k++) await wait(250);
    await check(`[...${card}.querySelectorAll('button')].some(b => b.textContent === 'Jetzt berechnen')`, 'letzter Schritt: „Jetzt berechnen“');
    await shot('guide_04_ende');
    await check('__fw.SETTINGS.guideDone.adaptive === true', 'bis zum Ende durchgegangen: gemerkt');
    await click('Beenden'); await wait(300);
    await check(`!${card} && !document.querySelector('#props .pbody.guiding')`, 'Beenden: Karte weg, nichts mehr abgedunkelt');
    await js("__fw.api.addOp('adaptive', { guide: true })"); await wait(400);
    await check(`!${card}`, 'zweites Adaptiv: Führung startet nicht mehr von selbst');
    await js("[...document.querySelectorAll('#props .modebar button')].find(b => b.textContent === 'Geführt').click()"); await wait(300);
    await check(`!!${card} && /1 \\/ /.test(${step})`, 'Knopf „Geführt“ startet sie wieder');
    await click('Beenden'); await wait(200);
    // jede 3-Achs-Strategie bis zum Ende durchklicken
    for (const t of ['rest', 'pocket', 'face', 'parallel', 'waterline', 'pencil', 'profile', 'engrave', 'laser', 'drill', 'bore', 'thread', 'chamfer']) {
      await js(`__fw.api.addOp('${t}', { guide: true })`); await wait(400);
      const has = await js(`!!${card}`);
      let k = 0; while (k < 20 && await click('Weiter')) { k++; await wait(150); }
      const end = await js(`[...(${card}?.querySelectorAll('button') || [])].some(b => b.textContent === 'Jetzt berechnen')`);
      console.log((has && end ? 'OK    ' : 'FEHLER ') + `${t}: Führung bis zum Ende (${k + 1} Schritte)`); if (!(has && end)) fails++;
      if (t === 'drill') await shot('guide_05_bohren_ende');
      await click('Beenden'); await wait(150);
    }
    // abschalten
    await js('__fw.SETTINGS.guide = false; __fw.SETTINGS.guideDone = {}');
    await js("__fw.api.addOp('pocket', { guide: true })"); await wait(400);
    await check(`!${card}`, 'abgeschaltet: keine Führung bei neuer Strategie');
    // 4-Achs: Impeller, Einrichtung 4-Achs, jede 4-Achs-Strategie bis zum Ende durchklicken
    await js('__fw.SETTINGS.guide = true; __fw.SETTINGS.guideDone = {}');
    const b64 = fs.readFileSync(path.join(__dirname, 'data', 'impeller.obj')).toString('base64');
    await js(`(async () => { const s = atob('${b64}'); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); await __fw.api.openFile({ name: 'impeller.obj', data: u.buffer }); })()`);
    await wait(1500); await idle();
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    await js("document.querySelector('#mode-4').click()"); await wait(1500); await idle();
    for (const t of ['rotAdaptive', 'rotRough', 'rotRoughSim', 'rotRadial', 'rotFlank', 'rotThread', 'rotDrill', 'rotBore', 'rotPart']) {
      await js(`__fw.api.addOp('${t}', { guide: true })`); await wait(500);
      const has = await js(`!!${card}`);
      let k = 0; while (k < 20 && await click('Weiter')) { k++; await wait(150); }
      const end = await js(`[...(${card}?.querySelectorAll('button') || [])].some(b => b.textContent === 'Jetzt berechnen')`);
      console.log((has && end ? 'OK    ' : 'FEHLER ') + `${t}: Führung bis zum Ende (${k + 1} Schritte)`); if (!(has && end)) fails++;
      if (t === 'rotAdaptive') await shot('guide_06_rotadaptiv_ende');
      await click('Beenden'); await wait(150);
    }
  } catch (e) { console.log('FEHLER Ausnahme: ' + (e && e.stack || e)); fails++; }
  app.exit(fails ? 1 : 0);
};
