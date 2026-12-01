// Prüfung am FERTIGEN Paket (nicht am Quellcode), auf echtem Windows, macOS und Linux (.github/workflows/release.yml):
// Erkennt Frezari sich als Paket? Sucht es beim Start von selbst nach Updates – über die echte GitHub-API, ohne Testquelle?
// Meldet es die neueste Version mit dem Download für genau dieses System, und ist dieser Download wirklich erreichbar?
//
// Start (Beispiel Linux):  FW_TEST=tests/paket-update.cjs FW_TEST_VERSION=0.9.0 FW_EXPECT_LATEST=1.0.0 \
//                          FW_EXPECT_FILE=Frezari-Linux-x64.tar.gz FW_OUT=/tmp/x FW_NOASK=1 ./Frezari/frezari
// FW_TEST_VERSION: so tun, als wäre die eigene Version älter (sonst gäbe es nichts zu melden).
// Ohne FW_TEST_VERSION wird geprüft, dass die echte eigene Version als „neueste“ gilt (nach dem Veröffentlichen).
// Ergebnis zusätzlich in FW_OUT/paket-update.txt (Windows-Programme schreiben nicht immer in die Konsole).
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || require('node:os').tmpdir();
fs.mkdirSync(OUT, { recursive: true });
const LOG = path.join(OUT, 'paket-update.txt');
fs.writeFileSync(LOG, '');
module.exports = async (win, app) => {
  const { net } = require('electron');
  const wc = win.webContents, js = (c) => wc.executeJavaScript(c, true), wait = (ms) => new Promise(r => setTimeout(r, ms));
  let fails = 0;
  const say = (s) => { console.log(s); fs.appendFileSync(LOG, s + '\n'); };
  const ok = (c, m) => { say((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
  const until = async (code, max) => { const t = Date.now(); while (Date.now() - t < max) { if (await js(code).catch(() => false)) return true; await wait(250); } return false; };
  const fake = process.env.FW_TEST_VERSION || '', expLatest = process.env.FW_EXPECT_LATEST || '', expFile = process.env.FW_EXPECT_FILE || '';
  try {
    say(`System: ${process.platform} ${process.arch}, Electron ${process.versions.electron}, Programm ${app.getVersion()}`);
    const info = await js(`window.fw.appInfo()`);
    ok(info.packaged === true && !process.env.FW_TEST_PACKAGED, `erkennt sich selbst als fertiges Paket (packaged = ${info.packaged})`);
    ok(info.updates === true, 'Update-Quelle eingetragen (package.json updateRepo)');
    ok(!process.env.FW_UPDATE_FEED, 'keine Testquelle: echte Anfrage an api.github.com');
    const pkg = JSON.parse(fs.readFileSync(path.join(app.getAppPath(), 'package.json'), 'utf8'));
    ok(app.getVersion() === pkg.version && info.version === pkg.version, `Versionsnummer im Paket ${app.getVersion()} = package.json ${pkg.version}`);

    if (fake) {
      // 1. von selbst beim Start (frisches Profil, nie eingestellt): Hinweis erscheint ohne jeden Klick
      const shown = await until(`!!document.getElementById('upd-file') && !document.getElementById('modal').hidden`, 90000);
      ok(shown, 'beim Start von selbst nach Updates gesucht und neue Version gemeldet (ohne Klick, ohne Frage)');
      if (!shown) {   // Diagnose: was hat GitHub geantwortet?
        const r = await js(`window.fw.updateCheck()`).catch(e => ({ status: 'Fehler ' + e.message }));
        say(`       Antwort der Update-Suche: ${JSON.stringify(r).slice(0, 300)}; 3D-Ansicht: ${await js('window.__fw?.noWebGL ? "fehlt" : "da"').catch(() => '?')}`);
      }
      const settings = await js(`({ c: __fw.SETTINGS.updateCheck, n: __fw.SETTINGS.updateNext })`);
      ok(settings.n > Date.now() + 23 * 3600e3, 'nächste automatische Suche in 24 h gespeichert');
      const text = shown ? await js(`document.getElementById('modal').textContent`) : '';
      ok(!expLatest || text.includes(`Frezari ${expLatest} ist erschienen`), `meldet Version ${expLatest} (gefunden: „${(/Frezari \S+ ist erschienen/.exec(text) || ['–'])[0]}“)`);
      ok(!expFile || text.includes(expFile), `nennt das Paket für dieses System: ${expFile}`);
      // 2. „Herunterladen“ öffnet genau dieses Paket aus dem Release (im Testmodus wird nur gemerkt, nicht geöffnet)
      const n0 = (global.__fwOpened || []).length;
      if (shown) await js(`document.getElementById('upd-file').click()`);
      await wait(800);
      const url = (global.__fwOpened || []).slice(n0)[0] || '';
      ok(url === `https://github.com/MSproduktion/Frezari/releases/download/v${expLatest}/${expFile}`, `„Herunterladen“ öffnet ${url || '(nichts)'}`);
      // 3. diese Adresse liefert wirklich die Datei (Weiterleitung zum GitHub-Speicher, Größe > 50 MB)
      if (url) {
        let st = 0, len = 0;
        try { const r = await net.fetch(url, { method: 'HEAD', redirect: 'follow' }); st = r.status; len = +r.headers.get('content-length') || 0; } catch (e) { say('       ' + e.message); }
        ok(st === 200 && len > 50 * 1048576, `Download erreichbar (HTTP ${st}, ${Math.round(len / 1048576)} MB)`);
      }
    } else {
      // nach dem Veröffentlichen mit der echten Version: nichts Neues, Meldung „neueste Version“
      await wait(5000);
      ok(await js(`document.getElementById('modal').hidden || !document.getElementById('upd-file')`), 'echte Version: beim Start kein Update-Hinweis');
      await js(`__fw.api.manualUpdateCheck()`);
      ok(await until(`[...document.querySelectorAll('#toast .tmsg')].some(t => /ist die neueste Version/.test(t.textContent))`, 60000),
        `„Nach Updates suchen“: Frezari ${app.getVersion()} ist die neueste Version`);
    }
    // Ausschalten wirkt (Einstellungen → Allgemein)
    await js(`(__fw.SETTINGS.updateCheck = false, __fw.SETTINGS.updateNext = 0, document.getElementById('modal').hidden = true, __fw.api.startupUpdateCheck())`);
    await wait(3000);
    ok(await js(`document.getElementById('modal').hidden`), 'abgeschaltet: kein Hinweis');
  } catch (e) { say('FEHLER ' + (e.stack || e)); fails++; }
  say(fails ? `FEHLER: ${fails}` : 'Alle Prüfungen bestanden.');
  app.exit(fails ? 1 : 0);
};
