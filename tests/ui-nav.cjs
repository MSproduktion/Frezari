// Navigationstest (Tinkercad-Belegung) mit echten Maus-/Tastenereignissen
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  let fails = 0;
  const ok = (c, msg) => { console.log((c ? 'OK    ' : 'FEHLER ') + msg); if (!c) fails++; };
  const cam = () => js('(() => { const v = __fw.viewer; return { p: v.camera.position.toArray(), t: v.controls.target.toArray(), z: v.camera.zoom, o: v.ortho }; })()');
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const drag = async (button, x0, y0, dx, dy, modifiers = []) => {
    wc.sendInputEvent({ type: 'mouseMove', x: x0, y: y0, modifiers });
    wc.sendInputEvent({ type: 'mouseDown', x: x0, y: y0, button, clickCount: 1, modifiers });
    for (let i = 1; i <= 10; i++) { wc.sendInputEvent({ type: 'mouseMove', x: x0 + dx * i / 10, y: y0 + dy * i / 10, button, modifiers }); await wait(15); }
    wc.sendInputEvent({ type: 'mouseUp', x: x0 + dx, y: y0 + dy, button, clickCount: 1, modifiers });
    await wait(150);
  };
  try {
    await wait(1200);
    await js('__fw.api.loadDemo()'); await wait(1000);
    const r = await js('(() => { const b = document.getElementById("viewport").getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; })()');
    const cx = Math.round(r[0] + r[2] / 2), cy = Math.round(r[1] + r[3] / 2);
    let a = await cam();
    ok(a.o === true, 'Standard: Parallelprojektion (orthogonal)');
    // für die folgenden Abstands-Prüfungen auf Perspektive umschalten
    await js('document.querySelectorAll(".navbtn")[4].click()'); await wait(200);
    a = await cam(); ok(a.o === false, 'umschaltbar auf Perspektive');
    await drag('left', cx, cy, 120, 40);
    let b = await cam();
    ok(dist(a.p, b.p) < 1e-6 && dist(a.t, b.t) < 1e-6, 'Linke Taste dreht NICHT (bleibt frei für Auswahl)');
    a = b; await drag('right', cx, cy, 120, 40); b = await cam();
    ok(dist(a.p, b.p) > 1 && dist(a.t, b.t) < 1e-6, 'Rechte Taste dreht um das Ziel');
    a = b; await drag('middle', cx, cy, 80, 30); b = await cam();
    ok(dist(a.t, b.t) > 0.5, 'Mittlere Taste verschiebt');
    a = b; await drag('right', cx, cy, 80, 30, ['shift']); b = await cam();
    ok(dist(a.t, b.t) > 0.5, 'Umschalt + rechte Taste verschiebt');
    a = b; await drag('left', cx, cy, 120, 0, ['control']); b = await cam();
    ok(dist(a.p, b.p) > 1 && dist(a.t, b.t) < 1e-6, 'Strg + linke Taste dreht');
    a = b;
    wc.sendInputEvent({ type: 'mouseWheel', x: cx, y: cy, deltaX: 0, deltaY: 120, wheelTicksY: 1, canScroll: true });
    await wait(300); b = await cam();
    ok(Math.abs(dist(a.p, a.t) - dist(b.p, b.t)) > 0.5 || dist(a.t, b.t) > 0.1, 'Mausrad zoomt');
    a = b;
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'F' }); wc.sendInputEvent({ type: 'char', keyCode: 'f' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'F' });
    await wait(300); b = await cam();
    const center = await js('(() => { const c = __fw.viewer.bounds().getCenter(new (__fw.viewer.controls.target.constructor)()); return c.toArray(); })()');
    ok(dist(b.t, center) < 1e-3, 'Taste F passt alles ein (Ziel = Mitte)');
    a = b;
    wc.sendInputEvent({ type: 'keyDown', keyCode: '+' }); wc.sendInputEvent({ type: 'char', keyCode: '+' }); wc.sendInputEvent({ type: 'keyUp', keyCode: '+' });
    await wait(200); b = await cam();
    ok(dist(b.p, b.t) < dist(a.p, a.t) - 0.5, 'Taste + vergrößert');
    // Ansichtswürfel: Mitte des Würfels von oben ansehen und Fläche anklicken
    await js("__fw.viewer.setView('top')"); await wait(200);
    const cr = await js('(() => { const b = document.querySelector("#viewcube canvas").getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; })()');
    await js("__fw.viewer.setView('iso')"); await wait(200);
    // Klick auf die Oberseite (im Iso-Blick oberer Bereich des Würfels)
    const px = Math.round(cr[0] + cr[2] * 0.5), py = Math.round(cr[1] + cr[3] * 0.3);
    wc.sendInputEvent({ type: 'mouseMove', x: px, y: py });
    wc.sendInputEvent({ type: 'mouseDown', x: px, y: py, button: 'left', clickCount: 1 });
    wc.sendInputEvent({ type: 'mouseUp', x: px, y: py, button: 'left', clickCount: 1 });
    await wait(300); b = await cam();
    const d = [b.p[0] - b.t[0], b.p[1] - b.t[1], b.p[2] - b.t[2]], L = Math.hypot(...d);
    ok(d[2] / L > 0.99, `Würfel „OBEN“ angeklickt → Draufsicht (Richtung ${d.map(v => (v / L).toFixed(2))})`);
    // Parallelprojektion
    await js('document.querySelectorAll(".navbtn")[4].click()'); await wait(200);
    b = await cam(); ok(b.o === true, 'Umschalten auf Parallelprojektion');
    a = b; wc.sendInputEvent({ type: 'mouseWheel', x: cx, y: cy, deltaX: 0, deltaY: -120, wheelTicksY: -1, canScroll: true }); await wait(300); b = await cam();
    ok(Math.abs(b.z - a.z) > 1e-3, 'Zoomen in Parallelprojektion');
    a = await cam(); await drag('right', cx, cy, 30, -80); b = await cam();
    ok(dist(a.p, b.p) > 1, 'Drehen in Parallelprojektion');
    const img = await wc.capturePage(); fs.writeFileSync(path.join(OUT, '30_navigation.png'), img.toPNG());
    await js('document.querySelectorAll(".navbtn")[4].click()'); await wait(200);
    b = await cam(); ok(b.o === false, 'zurück zur Perspektive');
    await js('document.querySelectorAll(".navbtn")[0].click()'); await wait(200);
    const img2 = await wc.capturePage(); fs.writeFileSync(path.join(OUT, '31_startansicht.png'), img2.toPNG());
    console.log(fails ? `${fails} FEHLER` : 'Navigationstest bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
