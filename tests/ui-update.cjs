// Nach neuen Versionen suchen: automatisch beim Start und alle 3 h (Zeitgeber), Hinweis mit Versionshinweisen, Herunterladen öffnet nur das Paket aus
// dem Release (nie fremde Adressen), Überspringen, einmal am Tag, Fehlerfälle. Statt GitHub liest der Hauptprozess im
// Testmodus eine Datei mit derselben Antwort wie die API (FW_UPDATE_FEED); „fertiges Paket“ spielt FW_TEST_PACKAGED.
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents, js = (c) => wc.executeJavaScript(c, true), wait = (ms) => new Promise(r => setTimeout(r, ms));
  let fails = 0;
  const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
  const until = async (code, max = 8000) => { const t = Date.now(); while (Date.now() - t < max) { if (await js(code)) return true; await wait(100); } return false; };
  const B = 'https://github.com/MSproduktion/Frezari/';
  // Testversion 4.2.0: neuer als die eigene (package.json), älter als Entwurf 9.0.0 und fremde Seite 5.0.0
  const asset = (n) => ({ name: n, size: 150 * 1048576, browser_download_url: B + 'releases/download/v4.2.0/' + n });
  const feed = (list) => { const f = path.join(OUT, 'update-feed.json'); fs.writeFileSync(f, JSON.stringify(list)); process.env.FW_UPDATE_FEED = f; };
  const rel = [
    { tag_name: 'v9.0.0', draft: true, html_url: B + 'releases/tag/v9.0.0', assets: [] },                       // Entwurf: nie
    { tag_name: 'v5.0.0', draft: false, html_url: 'https://example.com/fake', body: 'fremd', assets: [] },      // fremde Seite: nie
    { tag_name: 'v4.2.0', name: 'Frezari 4.2.0', draft: false, prerelease: true, html_url: B + 'releases/tag/v4.2.0', published_at: '2026-12-01T10:00:00Z',
      body: 'Neu: Update-Hinweis\n<img src=x onerror="window.__xss=1">',
      assets: ['Frezari-Windows-x64.zip', 'Frezari-macOS-Apple-Chip.zip', 'Frezari-macOS-Intel.zip', 'Frezari-Linux-x64.tar.gz'].map(asset)
        .concat([{ name: 'Frezari-Linux-x64.tar.gz.evil', browser_download_url: 'https://example.com/evil' }]) },
    { tag_name: 'v1.1.0', draft: false, html_url: B + 'releases/tag/v1.1.0', assets: [] },
  ];
  const opened = () => (global.__fwOpened || []).slice();
  const st = (k) => js(`__fw.SETTINGS[${JSON.stringify(k)}]`);
  const toastHas = (re) => js(`[...document.querySelectorAll('#toast .tmsg')].some(t => ${re}.test(t.textContent))`);
  const clearToasts = () => js(`document.querySelectorAll('#toast .tmsg').forEach(t => t.remove())`);
  const closeModal = () => js(`document.getElementById('modal').hidden = true`);
  try {
    win.setContentSize(1440, 900); await wait(1500);
    feed(rel);
    // Entwicklerstart (nicht als Paket): beim Start keine Anfrage, keine Frage
    delete process.env.FW_TEST_PACKAGED;
    await js(`(__fw.SETTINGS.updateCheck = null, __fw.api.startupUpdateCheck())`); await wait(500);
    ok(!(await js(`!!document.getElementById('upd-ask-yes')`)), 'Start aus dem Quellcode: keine Frage, keine Anfrage');
    process.env.FW_TEST_PACKAGED = '1';
    // 1. Start als Paket, nie eingestellt: sucht von selbst (keine Frage), meldet die neue Version
    await js(`__fw.api.startupUpdateCheck()`);
    ok(await until(`!!document.getElementById('upd-file') && !document.getElementById('modal').hidden`), 'Paket, nie eingestellt: sucht automatisch und meldet die neue Version');
    ok(!(await js(`!!document.getElementById('upd-ask-yes')`)), 'keine Frage vorher (Suche ist von Anfang an an)');
    const title = await js(`document.querySelector('#modal .mh, #modal h2, #modal .title')?.textContent || document.getElementById('modal').textContent.slice(0, 80)`);
    ok(/4\.2\.0/.test(title) && !/5\.0\.0|9\.0\.0/.test(await js(`document.getElementById('modal').textContent`)), `neueste echte Version 4.2.0 (Entwurf und fremde Seite übergangen): „${title.trim().slice(0, 40)}“`);
    ok(await js(`(() => { const n = document.getElementById('upd-notes'); return !!n && n.children.length === 0 && n.textContent.includes('<img') && !window.__xss; })()`), 'Versionshinweise nur als Text (HTML darin bleibt wirkungslos)');
    ok(await js(`/Frezari-Linux-x64\\.tar\\.gz \\(150 MB\\)/.test(document.getElementById('modal').textContent)`), 'Paket für dieses System mit Größe genannt (Linux x64)');
    const next = await st('updateNext');
    ok(next > Date.now() + 23 * 3600e3, 'nächste Suche frühestens in 24 h');
    const n0 = opened().length;
    await js(`document.getElementById('upd-file').click()`); await wait(400);
    const o = opened().slice(n0);
    ok(o.length === 1 && o[0] === B + 'releases/download/v4.2.0/Frezari-Linux-x64.tar.gz', `„Herunterladen“ öffnet das Paket aus dem Release (${o.join(', ')})`);
    ok(await js(`document.getElementById('modal').hidden`), 'Hinweis danach geschlossen');
    // am selben Tag: keine neue Anfrage, kein Hinweis
    await clearToasts(); await js(`__fw.api.startupUpdateCheck()`); await wait(800);
    ok(await js(`document.getElementById('modal').hidden`), 'am selben Tag kein zweiter Hinweis');
    // Überspringen: diese Version nicht mehr melden, eine neuere schon
    await js(`__fw.api.manualUpdateCheck()`);
    ok(await until(`!!document.getElementById('upd-skip') && !document.getElementById('modal').hidden`), 'Hilfe → „Nach Updates suchen“ meldet die Version sofort');
    await js(`document.getElementById('upd-skip').click()`); await wait(200);
    ok((await st('updateSkip')) === '4.2.0', '„Diese Version überspringen“ gespeichert');
    await js(`(__fw.SETTINGS.updateNext = 0, __fw.api.startupUpdateCheck())`); await wait(800);
    ok(await js(`document.getElementById('modal').hidden`), 'übersprungene Version wird beim Start nicht mehr gemeldet');
    feed([Object.assign({}, rel[2], { tag_name: 'v1.3.0', html_url: B + 'releases/tag/v1.3.0' })]);
    await js(`(__fw.SETTINGS.updateNext = 0, __fw.api.startupUpdateCheck())`);
    ok(await until(`!document.getElementById('modal').hidden && /1\\.3\\.0/.test(document.getElementById('modal').textContent)`), 'eine noch neuere Version (1.3.0) wird wieder gemeldet');
    // „Release-Seite“
    const n1 = opened().length;
    await js(`document.getElementById('upd-page').click()`); await wait(300);
    ok(opened().slice(n1)[0] === B + 'releases/tag/v1.3.0', '„Release-Seite“ öffnet die Seite des Releases');
    await closeModal();
    // aktuell, keine Verbindung, abgeschaltet
    feed([{ tag_name: 'v1.0.0', draft: false, html_url: B + 'releases/tag/v1.0.0', assets: [] }]);
    await clearToasts(); await js(`__fw.api.manualUpdateCheck()`);
    ok(await until(`[...document.querySelectorAll('#toast .tmsg')].some(t => /neueste Version/.test(t.textContent))`), 'gleiche Version: „ist die neueste Version“');
    ok(!(await js(`(async () => (await window.fw.updateOpen('file')).ok)()`)), 'ohne gefundene neue Version öffnet updateOpen nichts');
    process.env.FW_UPDATE_FEED = path.join(OUT, 'gibt-es-nicht.json');
    await clearToasts(); await js(`__fw.api.manualUpdateCheck()`);
    ok(await until(`[...document.querySelectorAll('#toast .tmsg')].some(t => /Keine Verbindung/.test(t.textContent))`), 'keine Verbindung: verständliche Meldung, kein Absturz');
    feed(rel);
    await js(`(__fw.SETTINGS.updateCheck = false, __fw.SETTINGS.updateNext = 0, __fw.SETTINGS.updateSkip = '', __fw.api.startupUpdateCheck())`); await wait(800);
    ok(await js(`document.getElementById('modal').hidden && !document.getElementById('upd-ask-yes')`), 'abgeschaltet: beim Start kein Hinweis');
    // Schalter in den Einstellungen: nie eingestellt = an, Ausschalten wirkt, Einschalten wieder
    await js(`(__fw.SETTINGS.updateCheck = null)`);
    await js(`document.querySelector('#tb-settings').click()`); await wait(400);
    ok(await until(`document.getElementById('set-update')?.checked === true`, 3000), 'Einstellungen: Schalter ist von Anfang an an');
    await js(`(() => { const e = document.getElementById('set-update'); e.checked = false; e.onchange(); })()`);
    ok((await st('updateCheck')) === false, 'Schalter aus: gespeichert (updateCheck = aus)');
    await closeModal();
    // Zeitgeber: sucht auch, wenn Frezari lange offen bleibt (alle 3 h prüfen, ob die letzte Suche ≥ 1 Tag her ist)
    ok(/setInterval\(\(\) => startupUpdateCheck\(\), 3 \* 3600 \* 1000\)/.test(fs.readFileSync(path.join(__dirname, '..', 'src/ui/update.js'), 'utf8')), 'Zeitgeber alle 3 h eingerichtet');
    await js(`(__fw.SETTINGS.updateCheck = true, __fw.SETTINGS.updateNext = Date.now() - 1, __fw.SETTINGS.updateSkip = '')`);
    await js(`__fw.api.startupUpdateCheck()`);
    ok(await until(`!!document.getElementById('upd-file') && !document.getElementById('modal').hidden`), 'fällige Suche (Tag vorbei) meldet wieder');
    await js(`__fw.api.startupUpdateCheck()`); await wait(500);
    ok(await js(`document.querySelectorAll('#upd-file').length === 1`), 'zweiter Durchlauf öffnet den Hinweis nicht doppelt');
    await closeModal();
    // Einstellungen → Allgemein: Schalter und Knopf
    await js(`document.querySelector('#tb-settings').click()`); await wait(400);
    ok(await until(`!!document.getElementById('set-update') && !!document.getElementById('set-update-now')`, 3000), 'Einstellungen: Schalter „Automatisch nach neuen Versionen suchen“ und „Jetzt nach Updates suchen“');
    await closeModal();
    // Hilfe: Knopf vorhanden
    await js(`document.querySelector('#tb-hilfe').click()`); await wait(400);
    ok(await until(`!!document.getElementById('help-update')`, 3000), 'Hilfe: Knopf „Nach Updates suchen“');
    await closeModal();
    // Englisch: Texte übersetzt
    const en = await js(`(async () => { const m = await import('./src/ui/i18n-en.js'); const d = m.default || Object.values(m)[0];
      return ['Nach Updates suchen', 'Neue Version {0}', 'Diese Version überspringen', 'Herunterladen', 'Frezari {0} ist erschienen. Du hast Version {1}.'].every(k => !!d[k]); })()`).catch(() => false);
    ok(en, 'englische Texte vorhanden');
  } catch (e) { console.log('FEHLER ' + (e.stack || e)); fails++; }
  app.exit(fails ? 1 : 0);
};
