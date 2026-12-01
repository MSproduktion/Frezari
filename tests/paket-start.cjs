// Startprobe am fertigen Paket (tools/paket/pruefen.mjs): startet Frezari sauber? Hat dieser Rechner 3D-Grafik (WebGL)?
// Ergebnis in FW_OUT/paket-start.json: { start, webgl, panel }. Ohne WebGL muss die klare Meldung erscheinen.
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || require('node:os').tmpdir();
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const js = (c) => win.webContents.executeJavaScript(c, true).catch(() => null), wait = (ms) => new Promise(r => setTimeout(r, ms));
  let r = { start: false, webgl: false, panel: false };
  for (let i = 0; i < 120 && !r.start; i++) { r.start = !!(await js('!!window.__fw')); if (!r.start) await wait(250); }
  if (r.start) {
    await wait(500);
    r.webgl = !!(await js('!window.__fw.noWebGL && !!window.__fw.viewer'));
    r.panel = !!(await js(`!!document.getElementById('no-webgl') && /3D-Ansicht konnte nicht gestartet werden|The 3D view could not be started/.test(document.getElementById('no-webgl').textContent)`));
  }
  fs.writeFileSync(path.join(OUT, 'paket-start.json'), JSON.stringify(r));
  console.log((r.start ? 'OK    ' : 'FEHLER ') + 'Frezari startet aus dem Paket');
  console.log(r.webgl ? 'OK    3D-Ansicht (WebGL) läuft' : (r.panel ? 'OK    ' : 'FEHLER ') + 'ohne 3D-Grafik: klare Meldung „3D-Ansicht konnte nicht gestartet werden“');
  app.exit(r.start && (r.webgl || r.panel) ? 0 : 1);
};
