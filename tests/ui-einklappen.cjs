// Einrichtung: Abschnitte zum Aufklappen (Nutzerwunsch 05.11.2026). Zu, bis man die Kopfzeile anklickt; offen bleibt
// offen (auch nach Neuzeichnen); ohne Modell alles offen; „Rohteil im Bild verschieben“ klappt „Lage“ auf.
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const shot = async (name) => { await wait(400); fs.writeFileSync(path.join(OUT, name + '.png'), (await wc.capturePage()).toPNG()); console.log('Bild', name); };
  const idle = async (max = 200000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length')) return; await wait(250); } throw new Error('Zeitüberschreitung'); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; };
  const sec = (t) => `[...document.querySelectorAll('#props .grp.sec')].find(g => g.dataset.sec === '${t}')`;
  const shown = (t) => `(() => { const g = ${sec(t)}; return !!g && [...g.children].some(c => !c.classList.contains('sec-head') && c.getBoundingClientRect().height > 0); })()`;
  try {
    win.setContentSize(1440, 900); await wait(1200);
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    await check(`${shown('Modell')} && !document.querySelector('#props .grp.shut')`, 'ohne Modell: alles offen (Import-Knöpfe sichtbar)');
    await js('__fw.api.loadHolePlate()'); await wait(1500); await idle();
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    const n = await js("document.querySelectorAll('#props .grp.sec').length");
    await check(`document.querySelectorAll('#props .grp.sec.shut').length === ${n} && ${n} >= 5`, `mit Modell: alle ${n} Abschnitte zu`);
    await check(`[...document.querySelectorAll('#props .grp.sec')].every(g => g.querySelector('.sec-head').getBoundingClientRect().height > 0)`, 'Kopfzeilen sichtbar');
    await check(`document.querySelector('#props .pbody').scrollHeight <= document.querySelector('#props .pbody').clientHeight + 4`, 'zugeklappt passt alles ohne Scrollen');
    await shot('ek1_zu');
    // anklicken (echter Mausklick auf die Kopfzeile)
    const r = await js(`(() => { const b = ${sec('Rohteil')}.querySelector('.sec-head').getBoundingClientRect(); return [Math.round(b.x + 40), Math.round(b.y + b.height / 2)]; })()`);
    for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x: r[0], y: r[1], button: 'left', clickCount: 1 });
    await wait(300);
    await check(`${shown('Rohteil')} && !${shown('Maschine')}`, 'Klick auf „Rohteil“: nur dieser Abschnitt geht auf');
    await shot('ek2_rohteil_offen');
    // Feld ändern (zeichnet neu) – bleibt offen
    await js(`(() => { const f = [...${sec('Rohteil')}.querySelectorAll('.fld')].find(x => x.querySelector('label')?.textContent === 'Aufmaß oben'); const i = f.querySelector('input'); i.value = '2'; i.dispatchEvent(new Event('change')); })()`);
    await wait(600); await idle();
    await check(`${shown('Rohteil')} && __fw.S.project.stock.offTop === 2`, 'nach Ändern eines Werts: bleibt offen');
    await js("__fw.api.selectNode({ kind: 'op', id: null })"); await wait(200); await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    await check(shown('Rohteil'), 'nach Wechsel weg und zurück: bleibt offen');
    // nochmal anklicken: zu
    await js(`${sec('Rohteil')}.querySelector('.sec-head').click()`); await wait(200);
    await check(`!${shown('Rohteil')}`, 'zweiter Klick: wieder zu');
    // Knopf am Bildrand „Rohteil im Bild verschieben“ öffnet „Lage“
    await js("document.getElementById('nav-rohteil').click()"); await wait(500);
    await check(shown('Lage: Modell im Rohteil'), '„Rohteil im Bild verschieben“: Abschnitt „Lage“ geht auf');
    await js("document.getElementById('nav-rohteil').click()"); await wait(300);
    console.log(fails ? `${fails} FEHLER` : 'Einklappen-Test bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
