// Rohling fräsen: drehbare 3D-Ansicht der Werkzeugwege (Knopf „3D-Ansicht“ neben Vorschau und G-Code). Bahnen und Form
// sind da, Ziehen dreht die Ansicht, Rad zoomt, Doppelklick zeigt alles; Formwechsel aktualisiert; Schließen gibt frei.
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const shot = async (name) => { await wait(400); fs.writeFileSync(path.join(OUT, name + '.png'), (await wc.capturePage()).toPNG()); console.log('Bild', name); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; };
  // Pixel der 3D-Ansicht: Anteil nicht leerer Pixel und Prüfsumme (ändert sich beim Drehen)
  const pix = () => js(`(() => { const c = document.querySelector('#modalbox .bl3dview canvas'); const t = document.createElement('canvas'); t.width = 160; t.height = 100; const x = t.getContext('2d'); x.drawImage(c, 0, 0, 160, 100); const d = x.getImageData(0, 0, 160, 100).data; let n = 0, s = 0; for (let i = 0; i < d.length; i += 4) { if (d[i + 3] > 0) n++; s = (s * 31 + d[i] + 7 * d[i + 1] + 13 * d[i + 2] + d[i + 3]) % 1000000007; } return { n, s }; })()`);
  const drag = async (dx, dy, button = 0, shift = false) => {
    const r = await js("(() => { const b = document.querySelector('#modalbox .bl3dview canvas').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; })()");
    const btn = button === 0 ? 'left' : button === 1 ? 'middle' : 'right', mods = shift ? ['shift'] : [];
    wc.sendInputEvent({ type: 'mouseMove', x: Math.round(r[0]), y: Math.round(r[1]) });
    wc.sendInputEvent({ type: 'mouseDown', x: Math.round(r[0]), y: Math.round(r[1]), button: btn, clickCount: 1, modifiers: mods });
    for (let k = 1; k <= 8; k++) { wc.sendInputEvent({ type: 'mouseMove', x: Math.round(r[0] + dx * k / 8), y: Math.round(r[1] + dy * k / 8), button: btn, modifiers: [...mods, btn === 'left' ? 'leftButtonDown' : btn === 'right' ? 'rightButtonDown' : 'middleButtonDown'] }); await wait(20); }
    wc.sendInputEvent({ type: 'mouseUp', x: Math.round(r[0] + dx), y: Math.round(r[1] + dy), button: btn, clickCount: 1, modifiers: mods });
    await wait(200);
  };
  try {
    win.setContentSize(1440, 900); await wait(1500);
    await js("document.getElementById('tb-rohling').click()"); await wait(700);
    await check("[...document.querySelectorAll('#modalbox .blbar .seg button')].map(b => b.textContent).join('|') === 'Vorschau|3D-Ansicht|G-Code'", 'Knöpfe: Vorschau | 3D-Ansicht | G-Code');
    await check("!!document.querySelector('#modalbox .bl3dview canvas') && document.querySelector('#modalbox .blbar .seg button.on')?.textContent === '3D-Ansicht'", '3D-Ansicht ist beim Öffnen schon gewählt');
    await check("!!document.querySelector('#modalbox .bl3dview canvas') && document.querySelector('#modalbox .blprev').hidden && !document.querySelector('#modalbox .bl3d').hidden", '3D-Ansicht sichtbar, Draufsicht ausgeblendet');
    await check("(() => { const c = document.querySelector('#modalbox .bl3dview canvas').getBoundingClientRect(); return c.width > 300 && c.height > 250; })()", '3D-Ansicht hat Platz');
    await check("/Schnitt/.test(document.querySelector('#modalbox .bl3d .bllegend').textContent) && /Nullpunkt/.test(document.querySelector('#modalbox .bl3d .bllegend').textContent)", 'Legende: Bahnarten, Nullpunkt');
    const p0 = await pix();
    console.log('  Pixel', JSON.stringify(p0));
    if (p0.n < 2000) { console.log('FEHLER 3D-Ansicht zeichnet Bahnen und Form'); fails++; } else console.log('OK    3D-Ansicht zeichnet Bahnen und Form');
    await shot('r3d1_rechteck');
    await drag(140, 40);
    const p1 = await pix();
    if (p1.s === p0.s) { console.log('FEHLER Ziehen dreht die Ansicht'); fails++; } else console.log('OK    Ziehen (links) dreht die Ansicht');
    await shot('r3d2_gedreht');
    await drag(-80, 30, 2);
    const p2 = await pix();
    if (p2.s === p1.s) { console.log('FEHLER rechte Taste dreht'); fails++; } else console.log('OK    Ziehen (rechts) dreht ebenfalls');
    await js("(() => { const c = document.querySelector('#modalbox .bl3dview canvas'), r = c.getBoundingClientRect(); c.dispatchEvent(new WheelEvent('wheel', { deltaY: -400, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true })); })()"); await wait(300);
    const p3 = await pix();
    if (p3.s === p2.s) { console.log('FEHLER Rad zoomt'); fails++; } else console.log('OK    Rad zoomt');
    await js("document.querySelector('#modalbox .bl3dview canvas').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))"); await wait(300);
    const p4 = await pix();
    if (p4.s !== p0.s) { console.log('FEHLER Doppelklick: wieder Ausgangsansicht'); fails++; } else console.log('OK    Doppelklick: wieder ganz zu sehen (Ausgangsansicht)');
    // Zylinder mit Haltestegen: Ansicht aktualisiert sich
    await js("[...document.querySelectorAll('#modalbox .blshape button')][2].click()"); await wait(400);
    await js("(() => { const c = [...document.querySelectorAll('#modalbox .fld')].find(f => f.textContent.startsWith('Haltestege'))?.querySelector('input'); c.checked = true; c.dispatchEvent(new Event('change')); })()"); await wait(500);
    const p5 = await pix();
    if (p5.s === p4.s || p5.n < 2000) { console.log('FEHLER Zylinder: Ansicht aktualisiert'); fails++; } else console.log('OK    Zylinder mit Haltestegen: Ansicht aktualisiert');
    await check("/Haltestege/.test(document.querySelector('#modalbox .bl3d .bllegend').textContent) && !document.querySelector('#modalbox .bl3d').hidden", 'Legende nennt Haltestege, 3D bleibt gewählt');
    await shot('r3d3_zylinder');
    // Abschneiden
    await js("[...document.querySelectorAll('#modalbox .blshape button')][3].click()"); await wait(500);
    await check("/Schnittkante/.test(document.querySelector('#modalbox .bl3d .bllegend').textContent)", 'Abschneiden: Legende mit Schnittkante');
    await shot('r3d4_abschneiden');
    // G-Code und zurück
    await js("[...document.querySelectorAll('#modalbox .blbar .seg button')].find(b => b.textContent === 'G-Code').click()"); await wait(300);
    await check("document.querySelector('#modalbox .bl3d').hidden && !document.querySelector('#modalbox textarea.code').hidden", 'G-Code: 3D ausgeblendet');
    // Schließen gibt die Ansicht frei
    await js("document.querySelector('#modalbox .mh button').click()"); await wait(300);
    await check("document.getElementById('modal').hidden && !document.querySelector('.bl3dview canvas')", 'Fenster zu: 3D-Ansicht freigegeben');
    // wieder öffnen: 3D geht erneut
    await js("document.getElementById('tb-rohling').click()"); await wait(1200);
    const p6 = await pix();
    if (p6.n < 2000) { console.log('FEHLER erneut geöffnet: 3D zeichnet'); fails++; } else console.log('OK    erneut geöffnet: 3D-Ansicht zeichnet');
    await js("document.querySelector('#modalbox .mh button').click()"); await wait(200);
    console.log(fails ? `${fails} FEHLER` : 'Rohling-3D-Test bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
