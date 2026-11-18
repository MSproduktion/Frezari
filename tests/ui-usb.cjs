// USB-Stick: Nach dem Speichern auf einen Stick erscheint rechts unten ein großes Fenster mit „USB-Stick auswerfen“ –
// auch über dem NC-Code-Fenster anklickbar; danach „ausgeworfen“. Normale Ordner: nur die kleine Meldung.
// Der Stick ist vorgetäuscht (FW_FAKE_USB = Ordner, Auswerfen tut nichts).
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
const STICK = process.env.FW_FAKE_USB;
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  let fails = 0;
  const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
  try {
    win.setContentSize(1440, 900); await wait(1200);
    await js('__fw.api.loadDemo()'); await wait(1500);
    const normal = path.join(OUT, 'usb-normal');
    fs.mkdirSync(STICK, { recursive: true }); fs.mkdirSync(normal, { recursive: true });
    const onStick = path.join(STICK, 'Teil.fwk');
    await js(`__fw.S.project.file = ${JSON.stringify(onStick)}; __fw.api.saveProject()`); await wait(800);
    const pop = await js(`(() => { const p = document.getElementById('usbpop'); if (!p) return null; const r = p.getBoundingClientRect(); return { text: p.textContent, right: innerWidth - r.right, bottom: innerHeight - r.bottom, w: r.width, h: r.height }; })()`);
    ok(fs.existsSync(onStick), 'Projekt auf dem Stick gespeichert');
    ok(pop && /TESTSTICK/.test(pop.text) && /Teil\.fwk/.test(pop.text) && /auswerfen/i.test(pop.text), `Fenster mit Stickname, Datei und Knopf (${pop && pop.text})`);
    ok(pop && pop.right < 40 && pop.bottom < 80 && pop.w >= 300 && pop.h >= 90, `rechts unten und groß (Abstand rechts ${pop && pop.right.toFixed(0)}, unten ${pop && pop.bottom.toFixed(0)}, ${pop && pop.w.toFixed(0)} × ${pop && pop.h.toFixed(0)} px)`);
    // über einem offenen Dialog (z. B. NC-Code-Fenster) anklickbar
    await js(`document.querySelector('#modal').hidden = false; document.querySelector('#modalbox').textContent = 'Dialog'; document.querySelector('#modalbox').style.width = '1400px'; document.querySelector('#modalbox').style.height = '880px'`);
    ok(await js(`(() => { const b = document.getElementById('usb-eject'); const r = b.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b; })()`), 'Knopf liegt über dem offenen Dialog');
    await js(`document.getElementById('usb-eject').click()`); await wait(600);
    ok(await js(`(() => { const p = document.getElementById('usbpop'); return !!p && p.classList.contains('done') && /ausgeworfen/.test(p.textContent) && /abziehen/.test(p.textContent) && !document.getElementById('usb-eject'); })()`), 'nach dem Klick: „ausgeworfen – abziehen“');
    await js(`document.querySelector('#modal').hidden = true; document.getElementById('usbpop')?.remove()`);
    // normaler Ordner: kein Fenster
    await js(`__fw.S.project.file = ${JSON.stringify(path.join(normal, 'Teil.fwk'))}; __fw.api.saveProject()`); await wait(800);
    ok(await js(`!document.getElementById('usbpop') && [...document.querySelectorAll('#toast .tmsg')].some(t => /gespeichert/i.test(t.textContent))`), 'normaler Ordner: nur die kleine Meldung, kein Auswerfen-Fenster');
  } catch (e) { console.log('Abbruch:', e); fails++; }
  console.log(fails ? `${fails} FEHLER` : 'USB-Fenster-Test bestanden.');
  app.exit(fails ? 1 : 0);
};
