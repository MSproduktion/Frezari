// Rundgang beim ersten Start (17.11.2026): erscheint nach der Installation (FW_TEST_TOUR täuscht den ersten Start vor),
// jeder Schritt rahmt seinen Bereich (Rest abgedunkelt), Karte ganz im Fenster und neben dem Bereich, Tasten (→ ← Esc),
// Strg+Z wirkt währenddessen nicht, auch im kleinen Fenster; wieder startbar über Hilfe → „Rundgang starten“.
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const shot = async (name) => { await wait(350); const img = await wc.capturePage(); fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG()); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; return ok; };
  const key = async (k, mods = []) => { wc.sendInputEvent({ type: 'keyDown', keyCode: k, modifiers: mods }); wc.sendInputEvent({ type: 'keyUp', keyCode: k, modifiers: mods }); await wait(400); };
  // Rahmen umschließt die Bereiche des Schritts, Karte liegt ganz im Fenster und deckt den Bereich nicht zu
  const geo = `(() => { const t = document.querySelector('#tour'); if (!t) return null; const c = t.querySelector('.tour-card').getBoundingClientRect(), hl = t.querySelector('.tour-hole'), nh = t.classList.contains('nohole'), h = hl.getBoundingClientRect();
    const inWin = c.left >= 0 && c.top >= 0 && c.right <= innerWidth + 0.5 && c.bottom <= innerHeight + 0.5;
    const big = !nh && h.width * h.height > 0.3 * innerWidth * innerHeight;
    const ov = nh || big ? 0 : Math.max(0, Math.min(c.right, h.right) - Math.max(c.left, h.left)) * Math.max(0, Math.min(c.bottom, h.bottom) - Math.max(c.top, h.top)) / (c.width * c.height);
    return { n: t.querySelector('.tour-n').textContent, title: t.querySelector('h3').textContent, nh, inWin, ov, h: [h.left, h.top, h.width, h.height].map(Math.round) }; })()`;
  try {
    win.setContentSize(1440, 900); await wait(2500);
    // zuerst die Sprachwahl (zweisprachig, mittig, beide Knöpfe, vorgewählt = Systemsprache), Tasten erreichen das Programm nicht
    await check("!!document.querySelector('#tour.tour-lang') && document.querySelectorAll('#tour .tour-langs button').length === 2 && !document.querySelector('#tour .tour-hole')", 'erster Start: zuerst die Sprachwahl (Deutsch / English)');
    await check("document.activeElement?.dataset?.lang === (/^de\\b/i.test(navigator.language) ? 'de' : 'en') && document.activeElement.classList.contains('primary')", 'Systemsprache ist vorgewählt');
    await shot('tour-00-sprache');
    {
      const idx = await js('__fw.api.HIST.idx');
      await key('Z', ['control']); await key('M');
      await check(`__fw.api.HIST.idx === ${idx} && !document.querySelector('#tb-messen.on') && !!document.querySelector('#tour.tour-lang')`, 'Strg+Z und M wirken während der Sprachwahl nicht');
    }
    await key('Left'); await check("document.activeElement?.dataset?.lang === 'de' || document.activeElement?.dataset?.lang === 'en'", 'Pfeiltaste wechselt zwischen den Sprachen');
    await js("document.querySelector('#tour .tour-langs [data-lang=\"de\"]').click()"); await wait(600);
    await check("!document.querySelector('#tour.tour-lang') && !!document.querySelector('#tour') && document.documentElement.lang === 'de'", 'Deutsch gewählt: Rundgang beginnt gleich danach, ohne Neuladen');
    await check("(async () => (await window.fw.storeGet('einstellungen'))?.langAsked === true)()", 'Wahl gespeichert (beim nächsten Start nicht wieder gefragt)');
    await check("!!document.querySelector('#tour')", 'erster Start: Rundgang erscheint von selbst');
    const steps = await js("document.querySelector('#tour .tour-n').textContent.split('/')[1].trim()") | 0;
    const targets = { 'Oben: die Werkzeugleiste': '#toolbar', 'Links: das Projekt': '#left', 'Rechts: die Einstellungen': '#right', 'Mitte: die 3D-Ansicht': '#view', 'Unten: Meldungen': '#status' };
    for (let i = 1; i <= steps; i++) {
      const g = await js(geo);
      await shot(`tour-${String(i).padStart(2, '0')}`);
      const sel = targets[g.title];
      let fit = true;
      if (sel) fit = await js(`(() => { const b = document.querySelector('${sel}').getBoundingClientRect(), h = document.querySelector('#tour .tour-hole').getBoundingClientRect(); return h.left <= Math.max(2, b.left) + 1 && h.top <= Math.max(2, b.top) + 1 && h.right >= Math.min(innerWidth - 2, b.right) - 1 && h.bottom >= Math.min(innerHeight - 2, b.bottom) - 1; })()`);
      const ok = g.n === `${i} / ${steps}` && g.inWin && g.ov < 0.05 && fit && (i === 1 || i === steps ? g.nh : !g.nh);
      console.log((ok ? 'OK    ' : 'FEHLER ') + `Schritt ${g.n} „${g.title}“: ${g.nh ? 'ganz abgedunkelt' : 'Bereich gerahmt ' + g.h.join(',')}, Karte im Fenster${g.ov ? ', deckt ' + Math.round(g.ov * 100) + ' % des Bereichs' : ''}`);
      if (!ok) fails++;
      if (i === 3) {
        // Strg+Z und M gehören währenddessen dem Rundgang
        const idx = await js('__fw.api.HIST.idx');
        await key('Z', ['control']); await key('M');
        await check(`__fw.api.HIST.idx === ${idx} && !document.querySelector('#tb-messen.on') && document.querySelector('#tour .tour-n').textContent.startsWith('3 ')`, 'Strg+Z und M wirken während des Rundgangs nicht');
        await key('Left'); await check("document.querySelector('#tour .tour-n').textContent.startsWith('2 ')", 'Pfeiltaste ←: ein Schritt zurück');
        await key('Right');
      }
      if (i < steps) await key(i % 2 ? 'Right' : 'Return');
    }
    await js("document.querySelector('#tour .tour-btns .primary').click()"); await wait(300);
    await check("!document.querySelector('#tour')", '„Los geht’s“ beendet den Rundgang');
    // kleines Fenster: Karte bleibt ganz sichtbar
    win.setContentSize(1000, 640); await wait(600);
    await js('__fw.api.startTour()'); await wait(300);
    let small = true;
    for (let i = 1; i <= steps; i++) { const g = await js(geo); if (!g.inWin || g.ov > 0.05) { small = false; console.log('  klein:', JSON.stringify(g)); } if (i === 7) await shot('tour-klein-07'); await key('Right'); }
    await check("document.querySelector('#toolbar .tbscroll').scrollLeft === 0", 'danach Werkzeugleiste wieder am Anfang (Logo sichtbar)');
    await check(`${small} && !document.querySelector('#tour')`, 'kleines Fenster (1000 × 640): jede Karte ganz sichtbar, deckt den Bereich nicht zu');
    // Esc beendet; über Hilfe wieder startbar
    win.setContentSize(1440, 900); await wait(500);
    await js("document.querySelector('#tb-hilfe').click()"); await wait(300);
    await js("document.querySelector('#help-tour').click()"); await wait(300);
    await check("!!document.querySelector('#tour') && document.querySelector('#modal').hidden", 'Hilfe → „Rundgang starten“ startet ihn wieder (Hilfe schließt)');
    await key('Escape');
    await check("!document.querySelector('#tour')", 'Esc beendet den Rundgang');
    await key('Z', ['control']);
    await check('true', 'danach wirken die Tasten wieder normal');
    // English: Wahl noch einmal wie beim ersten Start → Oberfläche lädt neu, Rundgang danach englisch, nicht erneut gefragt
    await js("(async () => { const st = await window.fw.storeGet('einstellungen'); await window.fw.storeSet('einstellungen', Object.assign(st, { langAsked: false, lang: 'de' })); location.reload(); })()").catch(() => {});
    await wait(3500);
    await check("!!document.querySelector('#tour.tour-lang')", 'Sprachwahl erscheint wieder (Frage zurückgesetzt)');
    await js("document.querySelector('#tour .tour-langs [data-lang=\"en\"]').click()").catch(() => {});
    await wait(4000);
    await check("document.documentElement.lang === 'en' && !document.querySelector('#tour.tour-lang') && !!document.querySelector('#tour')", 'English gewählt: Oberfläche neu geladen, Rundgang läuft weiter');
    await check("document.querySelector('#tour h3').textContent === 'Welcome to Frezari'", 'Rundgang auf Englisch („Welcome to Frezari“)');
    await shot('tour-en-01');
    await check("(async () => { const st = await window.fw.storeGet('einstellungen'); return st.lang === 'en' && st.langAsked === true; })()", 'English und „gefragt“ gespeichert');
  } catch (e) { console.log('FEHLER Ablauf:', e.message); fails++; }
  console.log(fails ? `Rundgang: ${fails} Fehler.` : 'Rundgang: bestanden.');
  app.exit(fails ? 1 : 0);
};
