// Ohne WebGL (Start mit --disable-webgl, wie ein Rechner ohne passenden Grafiktreiber): Frezari zeigt eine klare Meldung
// statt eines leeren Fensters, „Fehler melden“ geht, und die Update-Suche läuft trotzdem (damit eine Korrektur ankommt).
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents, js = (c) => wc.executeJavaScript(c, true), wait = (ms) => new Promise(r => setTimeout(r, ms));
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond).catch(() => false); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; return ok; };
  const until = async (code, max = 8000) => { const t = Date.now(); while (Date.now() - t < max) { if (await js(code).catch(() => false)) return true; await wait(100); } return false; };
  try {
    win.setContentSize(1440, 900);
    // Update-Quelle für den Test: eine neuere Version
    const B = 'https://github.com/MSproduktion/Frezari/';
    const f = path.join(OUT, 'nogl-feed.json');
    fs.writeFileSync(f, JSON.stringify([{ tag_name: 'v9.1.0', draft: false, html_url: B + 'releases/tag/v9.1.0', assets: [] }]));
    process.env.FW_UPDATE_FEED = f; process.env.FW_TEST_PACKAGED = '1';
    await until('!!window.__fw', 15000);
    await check("!!__fw.noWebGL && !!document.getElementById('no-webgl')", 'ohne WebGL: Meldung „3D-Ansicht konnte nicht gestartet werden“ statt leerem Fenster');
    await check("/Grafiktreiber aktualisieren/.test(document.getElementById('no-webgl').textContent)", 'Meldung nennt, was zu tun ist (Grafiktreiber, virtuelle Maschine)');
    await check("!!document.getElementById('nogl-bug') && !!document.getElementById('nogl-update')", 'Knöpfe „Fehler melden“ und „Nach Updates suchen“');
    try { fs.writeFileSync(path.join(OUT, 'nowebgl.png'), (await wc.capturePage()).toPNG()); } catch {}   // Bild geht ohne GPU evtl. nicht
    await js("document.getElementById('nogl-bug').click()");
    await check("(async () => { for (let i = 0; i < 40; i++) { if (document.getElementById('bug-title')) return true; await new Promise(r => setTimeout(r, 100)); } return false; })()", '„Fehler melden“ öffnet das Meldefenster');
    await js("document.getElementById('modal').hidden = true");
    await js('(__fw.SETTINGS.updateCheck = null, __fw.SETTINGS.updateNext = 0, __fw.api.startupUpdateCheck())');
    ok = await until("!!document.getElementById('upd-file') && !document.getElementById('modal').hidden");
    console.log((ok ? 'OK    ' : 'FEHLER ') + 'Update-Suche läuft auch ohne 3D-Ansicht und meldet die neue Version'); if (!ok) fails++;
  } catch (e) { console.log('FEHLER ' + (e.stack || e)); fails++; }
  console.log(fails ? `${fails} FEHLER` : 'Ohne WebGL: bestanden.');
  app.exit(fails ? 1 : 0);
};
var ok;
