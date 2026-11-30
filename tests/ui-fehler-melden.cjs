// „Fehler melden“ und Schutz gegen fremde Dateien:
// - Hilfe → Fehler melden zeigt Version, System, Maschine, letzte Fehlermeldungen (ohne Ordnerpfade),
//   „Auf GitHub melden“ öffnet nur eine https-Adresse zum Formular fehler-melden.yml (im Test nur gemerkt, nicht geöffnet)
// - Fenster ist abgeschottet: keine Node-Funktionen, keine fremde Navigation, Links nur https, keine data:-Skripte,
//   Einstellungs-Namen ohne „../“, Schreiben nur an selbst gewählte Orte (FW_TEST_STRICT), Postprozessor-Ordner ohne Ausbruch
// Start: FW_TEST_STRICT=1 (run-all.js setzt das)
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const { BrowserWindow } = require('electron');
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const shot = async (name) => { await wait(300); const img = await wc.capturePage(); fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG()); console.log('Bild', name); };
  let fails = 0;
  const ok = (cond, msg) => { console.log((cond ? 'OK    ' : 'FEHLER ') + msg); if (!cond) fails++; };
  const check = async (cond, msg) => ok(await js(cond), msg);
  const opened = () => global.__fwOpened || [];
  const last = () => opened().at(-1) || '';
  const ready = async () => { for (let i = 0; i < 100 && !(await js('!!window.__fw?.S && !!document.querySelector("#tb-hilfe")').catch(() => false)); i++) await wait(200); };
  try {
    win.setContentSize(1440, 900); await ready(); await wait(800);
    const ver = require('../package.json').version;

    // --- Abschottung der Oberfläche
    await check("typeof window.require === 'undefined' && typeof window.process === 'undefined'", 'keine Node-Funktionen im Fenster (Sandbox)');
    await check("import('data:text/javascript,export default 1').then(() => false, () => true)", 'data:-Skripte sind gesperrt (CSP)');
    await check("window.fw.storeGet('../einstellungen').then(() => false, () => true)", 'Einstellungs-Name mit „../“ wird abgelehnt');
    await check(`window.fw.writeFile(${JSON.stringify(path.join(OUT, 'fremd.txt'))}, 'x').then(() => false, () => true)`, 'Schreiben an einen nicht gewählten Ort wird abgelehnt');
    ok(!fs.existsSync(path.join(OUT, 'fremd.txt')), '… und die Datei entsteht nicht');
    await check(`window.fw.openPath(${JSON.stringify(path.join(__dirname, '..', 'package.json'))}).then(f => f === null)`, 'Öffnen eines nicht gewählten Pfads liefert nichts');
    await check("window.fw.readFile('/etc/hostname').then(() => false, () => true)", 'beliebige Datei lesen ist gesperrt');
    await check("fetch('app://frezari/@posts/..%2F..%2Fpackage.json').then(r => r.status === 403, () => true)", 'Postprozessor-Adresse kann den Ordner nicht verlassen');
    await check("fetch('app://anders/index.html').then(r => r.status === 403, () => true)", 'fremder Rechnername im app:-Schema wird abgelehnt');
    const n0 = opened().length;
    await js("window.open('file:///etc/passwd'); window.open('javascript:alert(1)'); window.open('http://example.org/')"); await wait(400);
    ok(opened().length === n0 && BrowserWindow.getAllWindows().length === 1, 'file:, javascript: und http: werden weder geöffnet noch in den Browser gegeben');
    await js("window.open('https://example.org/x')"); await wait(400);
    ok(last() === 'https://example.org/x' && BrowserWindow.getAllWindows().length === 1, 'https-Link geht in den Browser, nicht ins Programmfenster');
    await js("setTimeout(() => { location.href = 'https://example.org/'; }, 0)"); await wait(1200);
    ok(wc.getURL().startsWith('app://frezari/'), 'Fenster navigiert nicht weg (bleibt bei app://frezari)');

    // --- eigener Postprozessor wird über app://frezari/@posts/ geladen
    const postDir = path.join(app.getPath('userData'), 'posts');
    fs.mkdirSync(postDir, { recursive: true });
    fs.writeFileSync(path.join(postDir, 'test-post.mjs'), "export default { id: 'test-post', name: 'Testmaschine', ext: 'nc', header: () => [], footer: () => [] };\n");
    wc.reload(); await wait(1500); await ready(); await wait(800);
    await check("__fw.S.posts.some(p => p.id === 'test-post' && p.user)", 'eigener Postprozessor wird geladen (ohne data:-Adresse)');

    // --- Fehler melden
    await js("window.dispatchEvent(new ErrorEvent('error', { message: 'Testfehler in /home/geheimname/Projekte/teil.fwk' }))");
    await js("document.querySelector('#tb-hilfe').click()"); await wait(500);
    await check("!!document.querySelector('#help-bug')", 'Hilfe-Fenster hat „Fehler melden“');
    await js("document.querySelector('#help-bug').click()"); await wait(800);
    await check("/Fehler melden/.test(document.querySelector('#modalbox h2')?.textContent)", 'Fenster „Fehler melden“ geht auf');
    const prev = await js("document.querySelector('#bug-preview')?.textContent || ''");
    ok(prev.includes('Frezari ' + ver), 'Vorschau zeigt die Version ' + ver);
    ok(prev.includes('Makera Carvera Air'), 'Vorschau zeigt die Maschine');
    ok(prev.includes('Testfehler') && !prev.includes('geheimname'), 'Vorschau zeigt die Fehlermeldung, aber ohne Benutzernamen im Pfad');
    await shot('fehler-melden-1');
    await js("document.querySelector('#bug-title').value = 'Absturz beim Test'; document.querySelector('#bug-send').click()"); await wait(800);
    const u = new URL(last());
    ok(u.origin === 'https://github.com' && /^\/MSproduktion\/Frezari\/issues\/new$/.test(u.pathname), 'öffnet das GitHub-Formular: ' + u.origin + u.pathname);
    ok(u.searchParams.get('template') === 'fehler-melden.yml', 'Formular-Vorlage fehler-melden.yml');
    ok(u.searchParams.get('title') === 'Absturz beim Test', 'Titel ist vorausgefüllt');
    ok(u.searchParams.get('version') === 'Frezari ' + ver && /\S/.test(u.searchParams.get('system') || ''), 'Version und System sind vorausgefüllt');
    ok(/Testfehler/.test(u.searchParams.get('meldungen') || '') && !last().includes('geheimname'), 'Fehlermeldung dabei, Benutzername nicht');
    ok(fs.existsSync(path.join(__dirname, '..', '.github', 'ISSUE_TEMPLATE', 'fehler-melden.yml')), 'Vorlage .github/ISSUE_TEMPLATE/fehler-melden.yml existiert');
    const yml = fs.readFileSync(path.join(__dirname, '..', '.github', 'ISSUE_TEMPLATE', 'fehler-melden.yml'), 'utf8');
    for (const id of ['version', 'system', 'maschine', 'meldungen']) ok(new RegExp('\\bid: ' + id + '\\b').test(yml), `Vorlage hat das Feld „${id}“ (sonst füllt GitHub es nicht vor)`);
    await check("document.querySelector('#modal').hidden", 'Fenster schließt nach dem Melden');
    // ohne technische Angaben
    await js("document.querySelector('#tb-hilfe').click()"); await wait(400);
    await js("document.querySelector('#help-bug').click()"); await wait(800);
    await js("document.querySelector('#bug-info').click(); document.querySelector('#bug-send').click()"); await wait(800);
    const u2 = new URL(last());
    ok(!u2.searchParams.has('version') && !u2.searchParams.has('meldungen'), 'ohne Haken: keine technischen Angaben');
    // vertraulich
    await js("document.querySelector('#tb-hilfe').click()"); await wait(400);
    await js("document.querySelector('#help-bug').click()"); await wait(800);
    await js("document.querySelector('#bug-security').click()"); await wait(600);
    ok(last() === 'https://github.com/MSproduktion/Frezari/security/advisories/new', 'Sicherheitslücke: vertrauliche Meldung auf GitHub');

    // --- Englisch
    await js("(async () => { const s = (await window.fw.storeGet('einstellungen')) || {}; s.lang = 'en'; await window.fw.storeSet('einstellungen', s); })()");
    wc.reload(); await wait(1500); await ready(); await wait(800);
    await js("document.querySelector('#tb-hilfe').click()"); await wait(400);
    await check("document.querySelector('#help-bug')?.textContent === 'Report a bug'", 'Englisch: Knopf „Report a bug“');
    await js("document.querySelector('#help-bug').click()"); await wait(800);
    const txt = await js("(() => { const b = document.querySelector('#modalbox').cloneNode(true); b.querySelectorAll('code,input').forEach(e => e.remove()); return b.textContent + ' ' + [...document.querySelectorAll('#modalbox [title], #modalbox [placeholder]')].map(e => (e.title || '') + ' ' + (e.placeholder || '')).join(' '); })()");
    ok(!/[äöüßÄÖÜ„]|Fehler|melden|Angaben/.test(txt), 'Englisch: keine deutschen Reste im Fenster' + (/[äöüßÄÖÜ„]|Fehler|melden|Angaben/.test(txt) ? ' → ' + txt.slice(0, 300) : ''));
    await shot('fehler-melden-en');
    await js("(async () => { const s = (await window.fw.storeGet('einstellungen')) || {}; s.lang = 'de'; await window.fw.storeSet('einstellungen', s); })()");
    console.log(fails ? `${fails} FEHLER` : 'Fehler-melden-Test bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
