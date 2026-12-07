// Frezari – Electron-Hauptprozess
const { app, BrowserWindow, ipcMain, dialog, protocol, net, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const os = require('node:os');
const usb = require('./usb.cjs');
const PKG = require('../package.json');

const ROOT = path.join(__dirname, '..');
const TEST = process.env.FW_TEST ? path.resolve(process.env.FW_TEST) : null;
let lastUnclean = null;   // letzter Lauf nicht sauber beendet (siehe app.whenReady)
if (TEST) { app.setPath('userData', process.env.FW_TEST_USERDATA || path.join(require('node:os').tmpdir(), 'frezari-test')); }
// Testrechner ohne Grafikkarte (GitHub Actions): Chromium sperrt dort die Mesa-Software-Grafik („WebGL2 blocklisted“),
// die 3D-Ansicht startet nicht. Nur im Testmodus und nur mit FW_SOFTWARE_GL: WebGL über SwiftShader (Software) rechnen.
if (TEST && process.env.FW_SOFTWARE_GL) {
  app.commandLine.appendSwitch('use-angle', 'swiftshader');
  app.commandLine.appendSwitch('enable-unsafe-swiftshader');
  app.commandLine.appendSwitch('ignore-gpu-blocklist');
}
// Linux: Fenster-Kennung (Wayland app_id / X11 WM_CLASS) = „frezari“, passend zu frezari.desktop –
// sonst zeigt das Dock ein Ersatzsymbol.
// Datenordner (Einstellungen, Fräser, gemerkte Ordner) heißt „Frezari“. Beim ersten Start nach dem Umbenennen wird
// der alte Ordner „Frezara“ (oder älter „SimpleD-CAM“, „OpenCam“, „Fräswerk“) kopiert; das Original bleibt als Sicherung liegen
// Erster Start nach der Installation (noch kein Datenordner, auch kein alter): Rundgang durchs Programm zeigen
let FIRST_RUN = !!(TEST && process.env.FW_TEST_TOUR);
if (!TEST) {
  const ad = app.getPath('appData'), dir = path.join(ad, 'Frezari');
  const old = ['Frezara', 'SimpleD-CAM', 'OpenCam', 'Fräswerk'].map(n => path.join(ad, n)).find(d => fs.existsSync(d));
  FIRST_RUN = !fs.existsSync(dir) && !old;
  try { if (!fs.existsSync(dir) && old) fs.cpSync(old, dir, { recursive: true }); } catch (e) { console.error('Datenordner kopieren:', e); }
  app.setPath('userData', dir);
}
if (process.platform === 'linux') {
  app.setName('frezari');
  app.setDesktopName('frezari.desktop');
}

// Abgeschottete Seite (crossOriginIsolated): nur eigene Inhalte, kein fremdes Fenster greift zu – Voraussetzung für
// gemeinsamen Speicher (SharedArrayBuffer), mit dem die 4-Achs-Rohteilkarte auf alle Prozessorkerne verteilt wird.
const ISOLATE = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Resource-Policy': 'same-origin' };
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

const dirty = new Map();
const langs = new Map();      // Sprache der Oberfläche je Fenster (für den Schließen-Dialog)
const closeOk = new Set();    // Fenster, die nach dem Speichern ohne Rückfrage schließen dürfen
function userDir(...p) { const d = path.join(app.getPath('userData'), ...p); return d; }

// ---------------------------------------------------------------------------
// Sicherheit (Electron-Sicherheits-Checkliste): Projekte und Modelle können von Fremden stammen (z. B. an einer
// Fehlermeldung auf GitHub angehängt). Falls darin je Schadcode die Oberfläche erreicht, darf er nicht weiter kommen:
// - nur die eigene Seite app://frezari darf Befehle an den Hauptprozess schicken,
// - das Fenster darf nirgendwo anders hin navigieren, Links gehen nur als https:// in den Browser,
// - Dateien schreiben nur dorthin, wo der Nutzer selbst gespeichert oder geöffnet hat.
const APP_ORIGIN = 'app://frezari';
function trusted(e) {
  try { const f = e.senderFrame; return !!f && f === e.sender.mainFrame && String(f.url).startsWith(APP_ORIGIN + '/'); } catch { return false; }
}
function handle(ch, fn) { ipcMain.handle(ch, (e, ...a) => { if (!trusted(e)) throw new Error('Nicht erlaubt'); return fn(e, ...a); }); }
function on(ch, fn) { ipcMain.on(ch, (e, ...a) => { if (!trusted(e)) { e.returnValue = null; return; } fn(e, ...a); }); }
function safeExternal(url) {
  let u; try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'https:') return false;
  if (TEST) { (global.__fwOpened ||= []).push(u.toString()); return true; }   // Tests: nichts öffnen, nur merken
  shell.openExternal(u.toString());
  return true;
}
// Dateien, die der Nutzer in dieser Sitzung selbst gewählt hat (Öffnen/Speichern-Dialog, Startdatei, zuletzt geöffnet)
const allowedPaths = new Set();
const allow = (p) => { if (typeof p === 'string' && p) allowedPaths.add(path.resolve(p)); return p; };
// Ordnerpfade aus Texten entfernen, die an GitHub gehen (verraten sonst den Benutzernamen)
function scrubPaths(s) {
  let r = String(s ?? '');
  const home = os.homedir();
  if (home) r = r.split(home).join('~').split(home.replace(/\\/g, '/')).join('~');
  return r.replace(/([\\/](?:home|Users|users)[\\/])[^\\/\s'"`)]+/g, '$1…')
    .replace(/([A-Za-z]:\\(?:Users|Benutzer|Documents and Settings)\\)[^\\\r\n'"`)]+/gi, '$1…');   // Windows-Namen dürfen Leerzeichen haben
}
// Projektseite auf GitHub (aus package.json „bugs“), z. B. https://github.com/MSproduktion/Frezari
const REPO_URL = String(PKG.bugs?.url || '').replace(/\/issues\/?$/, '');

// ---------------------------------------------------------------------------
// Nach neuen Versionen suchen (wie SolidCraft, PrusaSlicer): fragt die öffentliche GitHub-API nach den Releases von
// package.json „updateRepo“. Gesendet wird nur die Anfrage selbst (kein Projekt, keine Nutzerdaten). Frezari lädt und
// installiert nichts selbst – die Oberfläche zeigt einen Hinweis, der Knopf öffnet den Download im Browser.
const UPDATE_REPO = /^[\w.-]+\/[\w.-]+$/.test(String(PKG.updateRepo || '')) ? PKG.updateRepo : '';
// Versionsnummer zerlegen: „v1.2.3-beta.1“ → [1, 2, 3] + Vorab-Kennung (die Vorabversion ist älter als die fertige)
function parseVer(v) {
  const m = /^v?(\d+)\.(\d+)(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?$/.exec(String(v || '').trim());
  return m ? { n: [+m[1], +m[2], +(m[3] || 0)], pre: m[4] || '' } : null;
}
function newerVer(a, b) {   // a neuer als b?
  const x = parseVer(a), y = parseVer(b); if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i] > y.n[i];
  if (!x.pre !== !y.pre) return !x.pre;
  return x.pre.localeCompare(y.pre, 'en', { numeric: true }) > 0;
}
// Paket für dieses System (Namen wie im Release: Frezari-Windows-x64.zip, Frezari-macOS-Apple-Chip.zip …)
function assetFor(assets) {
  const want = process.platform === 'win32' ? /windows/i : process.platform === 'darwin' ? (process.arch === 'arm64' ? /macos.*(apple|arm64)/i : /macos.*(intel|x64)/i)
    : process.platform === 'linux' && process.arch === 'x64' ? /linux.*x64/i : null;
  return want ? (assets || []).find(a => want.test(String(a?.name || ''))) || null : null;
}
// fertiges Paket? app.isPackaged schaut nur auf den Dateinamen (≠ „electron“) – im Mac-Paket heißt die Programmdatei
// aber weiter „Electron“. Darum zusätzlich: nicht über die Electron-Startseite (`electron .`, process.defaultApp) gestartet.
function isPackaged() { return app.isPackaged || !process.defaultApp; }
let lastUpdate = null;   // letzte gefundene neue Version: nur diese Adressen darf die Oberfläche öffnen lassen
async function checkUpdate() {
  if (!UPDATE_REPO) return { status: 'off' };
  // Tests: eigene Quelle statt GitHub (Datei mit derselben Antwort wie die API)
  const tf = TEST ? String(process.env.FW_UPDATE_FEED || '') : '';
  const feed = tf ? (tf.startsWith('https://') ? tf : pathToFileURL(tf).toString())
    : `https://api.github.com/repos/${UPDATE_REPO}/releases?per_page=10`;
  let r;
  try {
    const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'Frezari-Updatecheck', 'X-GitHub-Api-Version': '2022-11-28' };
    // nur Paketprüfung auf GitHub (tools/paket/pruefen.mjs): deren Rechner teilen sich Adressen und stoßen an die Grenze
    // von 60 Anfragen je Stunde → dort angemeldet fragen. Im Programm selbst steht nie ein Zugangsschlüssel.
    if (TEST && process.env.FW_TEST_GH_TOKEN && !tf) headers.Authorization = 'Bearer ' + process.env.FW_TEST_GH_TOKEN;
    r = await net.fetch(feed, { headers,
      signal: AbortSignal.timeout(15000) });
  } catch { return { status: 'offline' }; }
  // ohne Anmeldung erlaubt GitHub 60 Anfragen je Stunde und Internetanschluss
  if (r.status === 403 || r.status === 429) return { status: 'limit', retry: Math.max(+r.headers.get('x-ratelimit-reset') || 0, Date.now() / 1000 + 3600) };
  if (r.status === 404) return { status: 'missing' };   // Repo privat oder umbenannt
  if (!r.ok) return { status: 'error', code: r.status };
  let list; try { list = await r.json(); } catch { return { status: 'error' }; }
  const base = `https://github.com/${UPDATE_REPO}/`;
  const ok = (u) => typeof u === 'string' && u.startsWith(base);
  // neueste veröffentlichte Version (Entwürfe nie; Vorabversionen zählen, solange es nur solche gibt)
  const rel = (Array.isArray(list) ? list : []).filter(x => x && !x.draft && parseVer(x.tag_name) && ok(x.html_url))
    .sort((a, b) => (newerVer(a.tag_name, b.tag_name) ? -1 : newerVer(b.tag_name, a.tag_name) ? 1 : 0))[0];
  // Tests am fertigen Paket (CI): FW_TEST_VERSION spielt eine ältere eigene Version vor, um die echte Antwort von GitHub zu prüfen
  const current = TEST && parseVer(process.env.FW_TEST_VERSION) ? String(process.env.FW_TEST_VERSION) : app.getVersion();
  if (!rel || !newerVer(rel.tag_name, current)) { lastUpdate = null; return { status: 'current', current, latest: rel ? String(rel.tag_name).replace(/^v/, '') : null }; }
  const a = assetFor(rel.assets);
  lastUpdate = { page: rel.html_url, file: a && ok(a.browser_download_url) ? a.browser_download_url : null };
  return { status: 'new', current, latest: String(rel.tag_name).replace(/^v/, ''), name: String(rel.name || '').slice(0, 120),
    notes: String(rel.body || '').slice(0, 4000), date: String(rel.published_at || '').slice(0, 10),
    file: a ? String(a.name).slice(0, 120) : null, size: a ? +a.size || 0 : 0 };
}

// Eigene Titelleiste (einheitlich mit der Werkzeugleiste), außer der Nutzer wählt den Systemrahmen
function frameInfo() {
  let st = {};
  try { st = JSON.parse(fs.readFileSync(userDir('einstellungen.json'), 'utf8')) || {}; } catch {}
  return { custom: !st.nativeFrame, platform: process.platform };
}
function createWindow() {
  const fi = frameInfo();
  const frameOpts = !fi.custom ? {} : process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset' } : { frame: false };
  const win = new BrowserWindow({
    width: 1500, height: 920, minWidth: 1000, minHeight: 640,
    ...frameOpts,
    show: !TEST,
    title: 'Frezari', backgroundColor: '#1b1e24',
    icon: path.join(ROOT, 'assets', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, offscreen: !!TEST,
      webgl: !(TEST && process.env.FW_TEST_NOWEBGL) },   // Tests: Rechner ohne WebGL nachspielen (tests/ui-nowebgl.cjs)
  });
  if (TEST) {
    win.webContents.on('console-message', (e) => { const lv = e.level, m = e.message; if (lv === 'error' || lv === 'warning' || process.env.FW_LOG) console.log('[renderer ' + lv + ']', m); });
    win.webContents.once('did-finish-load', () => require(TEST)(win, app));
    // FW_HISTAUDIT=<Datei>: nach jedem Klick, jeder Eingabe und Taste prüfen, ob eine Änderung im Verlauf (Strg+Z) gelandet ist
    if (process.env.FW_HISTAUDIT) {
      win.webContents.on('console-message', (e) => { if (String(e.message).startsWith('HISTAUDIT ')) fs.appendFileSync(process.env.FW_HISTAUDIT, path.basename(TEST) + ' ' + e.message.slice(10) + '\n'); });
      win.webContents.on('did-finish-load', () => win.webContents.executeJavaScript(`(() => {
        const desc = (t) => { const b = t && t.closest ? t.closest('button,[id],.node,label,.fld') || t : t; return b ? (b.tagName || '') + (b.id ? '#' + b.id : '') + ' ' + String(b.title || b.textContent || '').trim().slice(0, 50) : '?'; };
        const check = (ev) => setTimeout(() => { const r = window.__fw?.api?.histCheck?.(); if (r) console.log('HISTAUDIT ' + ev.type + ' ' + desc(ev.target) + ' → ' + r); }, 0);
        for (const t of ['click', 'change', 'keydown', 'pointerup', 'dblclick']) document.addEventListener(t, check, true);
      })()`).catch(() => {}));
    }
  }
  win.setMenuBarVisibility(false);
  const sendState = () => { if (!win.isDestroyed()) win.webContents.send('fw:winState', { maximized: win.isMaximized() || win.isFullScreen() }); };
  for (const ev of ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) win.on(ev, sendState);
  win.webContents.on('did-finish-load', sendState);
  win.loadURL('app://frezari/index.html');
  // Links (target=_blank, window.open) nie im Programm öffnen; https:// geht in den Browser, alles andere wird verworfen
  win.webContents.setWindowOpenHandler(({ url }) => { safeExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!String(url).startsWith(APP_ORIGIN + '/')) e.preventDefault(); });
  if (process.env.FW_DEVTOOLS) win.webContents.openDevTools({ mode: 'detach' });
  // Schließen mit ungespeicherten Änderungen: Speichern / Nicht speichern / Abbrechen (wie Office, LibreOffice)
  const wcId = win.webContents.id;
  win.on('close', (e) => {
    if (closeOk.has(wcId) || !dirty.get(wcId) || process.env.FW_NOASK) return;
    const en = langs.get(wcId) === 'en';
    const r = dialog.showMessageBoxSync(win, en
      ? { type: 'question', buttons: ['Save', 'Don’t save', 'Cancel'], defaultId: 0, cancelId: 2, title: 'Frezari', message: 'The project has unsaved changes.', detail: 'Save before closing?' }
      : { type: 'question', buttons: ['Speichern', 'Nicht speichern', 'Abbrechen'], defaultId: 0, cancelId: 2, title: 'Frezari', message: 'Das Projekt hat ungespeicherte Änderungen.', detail: 'Vor dem Schließen speichern?' });
    if (r === 1) return;
    e.preventDefault();
    // Speichern übernimmt die Oberfläche (ggf. mit „Speichern unter“); danach schließt sie das Fenster über fw:closeNow
    if (r === 0) win.webContents.send('fw:saveAndClose');
  });
  win.on('closed', () => { closeOk.delete(wcId); dirty.delete(wcId); langs.delete(wcId); });
  return win;
}

app.whenReady().then(() => {
  protocol.handle('app', (req) => {
    const u = new URL(req.url);
    if (u.host !== 'frezari') return new Response('verboten', { status: 403 });
    let p = decodeURIComponent(u.pathname);
    // eigene Postprozessoren aus dem Datenordner (statt data:-Adressen, die die CSP sonst für Skripte erlauben müsste)
    if (p.startsWith('/@posts/')) {
      const dir = userDir('posts'), file = path.normalize(path.join(dir, p.slice(8)));
      if (!file.startsWith(dir + path.sep) || !/\.m?js$/i.test(file)) return new Response('verboten', { status: 403 });
      return new Response(fs.readFileSync(file), { headers: Object.assign({ 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' }, ISOLATE) });
    }
    const file = path.normalize(path.join(ROOT, p));
    if (!file.startsWith(ROOT + path.sep)) return new Response('verboten', { status: 403 });
    return net.fetch(pathToFileURL(file).toString()).then((r) => {
      const hd = new Headers(r.headers); for (const [k, v] of Object.entries(ISOLATE)) hd.set(k, v);
      return new Response(r.body, { status: r.status, statusText: r.statusText, headers: hd });
    });
  });
  fs.mkdirSync(userDir('posts'), { recursive: true });
  // Unerwartet beendet? Beim Start liegt noch die Markierung des letzten Laufs (nur beim normalen Beenden gelöscht).
  // Dazu Abstürze der Oberfläche mitschreiben. Die Oberfläche fragt einmal danach (Fehler melden). Tests nur mit
  // FW_TEST_CRASH (sie beenden mit app.exit, ohne aufzuräumen).
  if (!TEST || process.env.FW_TEST_CRASH) {
    const mark = userDir('laeuft.json');
    try { const m = JSON.parse(fs.readFileSync(mark, 'utf8')); lastUnclean = { time: m.time, version: m.version, gone: m.gone || null }; } catch { /* sauber beendet */ }
    try { fs.writeFileSync(mark, JSON.stringify({ time: new Date().toISOString(), version: app.getVersion() })); } catch {}
    app.on('will-quit', () => { try { fs.unlinkSync(mark); } catch {} });
    app.on('render-process-gone', (ev, wc, d) => { try { const m = JSON.parse(fs.readFileSync(mark, 'utf8')); m.gone = { reason: d.reason, exitCode: d.exitCode, time: new Date().toISOString() }; fs.writeFileSync(mark, JSON.stringify(m)); } catch {} });
  }

  // zuletzt benutzte Ordner je Dateiart (Projekt, Modell, NC, Fräser) und zuletzt geöffnete Projekte
  const metaFile = userDir('zuletzt.json');
  const readMeta = () => { try { return JSON.parse(fs.readFileSync(metaFile, 'utf8')); } catch { return { dirs: {}, recent: [] }; } };
  const writeMeta = (m) => { try { fs.writeFileSync(metaFile, JSON.stringify(m, null, 1)); } catch {} };
  const rememberDir = (kind, file) => { const m = readMeta(); m.dirs = m.dirs || {}; m.dirs[kind || 'any'] = path.dirname(file); m.dirs.any = path.dirname(file); writeMeta(m); };
  const addRecent = (file) => { const m = readMeta(); m.recent = [file, ...(m.recent || []).filter(f => f !== file)].slice(0, 30); writeMeta(m); };
  const startDir = (kind) => { const m = readMeta(); const d = (m.dirs || {})[kind] || (m.dirs || {}).any; return d && fs.existsSync(d) ? d : app.getPath('documents'); };
  // Dateien nicht blockierend lesen und schreiben (06.12.2026): Steht der Hauptprozess (langsamer USB-Stick), liest er
  // die Nachrichten der Oberfläche nicht; unter Wayland läuft dann der Puffer voll (v. a. bei Mausbewegung) und der
  // Compositor trennt Frezari – das Programm war nach dem Speichern-/Öffnen-Dialog plötzlich weg.
  const readFileObj = async (p) => { allow(p); const data = await fs.promises.readFile(p); return { path: p, name: path.basename(p), data: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) }; };
  // Pfad freigegeben? (in dieser Sitzung gewählt oder in „zuletzt geöffnet“; Tests dürfen überall hin)
  const isAllowed = (p) => {
    if (typeof p !== 'string' || !p) return false;
    if (TEST && !process.env.FW_TEST_STRICT) return true;   // FW_TEST_STRICT: Freigabe wie im echten Betrieb prüfen
    const r = path.resolve(p);
    return allowedPaths.has(r) || (readMeta().recent || []).some(f => path.resolve(f) === r);
  };
  const storeKey = (k) => { if (typeof k !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(k)) throw new Error('Ungültiger Name'); return k; };
  handle('fw:open', async (e, opts) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const r = await dialog.showOpenDialog(win, { title: opts.title, properties: ['openFile'], filters: opts.filters, defaultPath: startDir(opts.kind) });
    if (r.canceled || !r.filePaths.length) return null;
    const p = r.filePaths[0];
    rememberDir(opts.kind, p);
    if (/\.fwk$/i.test(p)) addRecent(p);
    return readFileObj(p);
  });
  // Vorschlags-Dateiname aus dem Projektnamen: Zeichen, die Windows in Dateinamen verbietet (\ / : * ? " < > |), ersetzen
  const defPath = (opts) => opts.defaultPath && !path.isAbsolute(opts.defaultPath) ? path.join(startDir(opts.kind), String(opts.defaultPath).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/[. ]+$/, '') || 'unbenannt') : opts.defaultPath;
  handle('fw:save', async (e, opts) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const def = defPath(opts);
    const r = await dialog.showSaveDialog(win, { title: opts.title, defaultPath: def, filters: opts.filters });
    if (r.canceled || !r.filePath) return null;
    allow(r.filePath);
    // nicht blockierend schreiben (06.12.2026): USB-Sticks (vfat mit „flush“) halten writeFileSync bis die Daten auf dem
    // Stick sind – 2,6 MB ≈ 0,6 s, 26 MB > 4 s. So lange stand der Hauptprozess, beantwortete keine Nachrichten der
    // Oberfläche (Wayland) und Frezari wurde gleich nach dem Speichern-Dialog beendet.
    await fs.promises.writeFile(r.filePath, typeof opts.data === 'string' ? opts.data : Buffer.from(opts.data));
    rememberDir(opts.kind, r.filePath);
    if (/\.fwk$/i.test(r.filePath)) addRecent(r.filePath);
    return r.filePath;
  });
  // nur den Speicherort wählen (das Programm schreibt danach selbst, z. B. je nach gewählter Endung)
  handle('fw:savePath', async (e, opts) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const def = defPath(opts);
    const r = await dialog.showSaveDialog(win, { title: opts.title, defaultPath: def, filters: opts.filters });
    if (r.canceled || !r.filePath) return null;
    allow(r.filePath);
    rememberDir(opts.kind, r.filePath);
    return r.filePath;
  });
  // USB-Stick: nach dem Speichern erkennen und auf Knopfdruck auswerfen (nur Sticks, die vorher erkannt wurden)
  const usbSeen = new Map();
  // Tests (FW_TEST): FW_FAKE_USB = Ordner, der als Stick „TESTSTICK“ gilt; Auswerfen tut dann nichts (FW_FAKE_USB_BUSY: belegt)
  const fakeUsb = TEST && process.env.FW_FAKE_USB ? process.env.FW_FAKE_USB : null;
  handle('fw:usbOf', async (e, p) => {
    const u = fakeUsb && typeof p === 'string' && p.startsWith(fakeUsb) ? { mount: fakeUsb, label: 'TESTSTICK', fake: true } : await usb.usbOf(p);
    if (u) usbSeen.set(u.mount, u);
    return u ? { mount: u.mount, label: u.label } : null;
  });
  handle('fw:usbEject', async (e, mount) => {
    const u = usbSeen.get(mount); if (!u) return { ok: false, msg: 'Kein USB-Stick.' };
    const r = u.fake ? (process.env.FW_FAKE_USB_BUSY ? { ok: false, msg: 'Der Stick wird noch benutzt (z. B. im Dateimanager geöffnet). Dort schließen und noch einmal versuchen.' } : { ok: true }) : await usb.eject(u);
    if (r.ok) usbSeen.delete(mount);
    return r;
  });
  handle('fw:recent', async () => (readMeta().recent || []).filter(f => fs.existsSync(f)).map(f => ({ path: f, name: path.basename(f), dir: path.dirname(f), time: fs.statSync(f).mtimeMs })));
  handle('fw:openPath', async (e, p) => { if (!isAllowed(p) || !fs.existsSync(p)) return null; if (/\.fwk$/i.test(p)) addRecent(p); return readFileObj(p); });
  handle('fw:addRecent', async (e, p) => { if (!isAllowed(p)) return false; addRecent(p); return true; });
  handle('fw:writeFile', async (e, p, data) => {
    if (!isAllowed(p)) throw new Error('Speichern nur an einem selbst gewählten Ort.');
    await fs.promises.writeFile(p, typeof data === 'string' ? data : Buffer.from(data)); return true;   // nicht blockierend (siehe fw:save)
  });
  // beliebige Datei lesen: nur für die Oberflächentests
  handle('fw:readFile', async (e, p) => { if (!TEST || process.env.FW_TEST_STRICT) throw new Error('Nicht erlaubt'); const d = fs.readFileSync(p); return d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength); });
  handle('fw:firstRun', () => FIRST_RUN);
  handle('fw:store:get', async (e, key) => {
    const f = userDir(storeKey(key) + '.json');
    try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; }
  });
  handle('fw:store:set', async (e, key, val) => { fs.writeFileSync(userDir(storeKey(key) + '.json'), JSON.stringify(val, null, 1)); return true; });
  handle('fw:userPosts', async () => {
    const d = userDir('posts');
    return fs.readdirSync(d).filter(f => f.endsWith('.js') || f.endsWith('.mjs')).map(f => ({ name: f, url: APP_ORIGIN + '/@posts/' + encodeURIComponent(f), code: fs.readFileSync(path.join(d, f), 'utf8') }));
  });
  handle('fw:openPostsFolder', async () => { shell.openPath(userDir('posts')); return userDir('posts'); });
  handle('fw:openDataFolder', async () => { shell.openPath(userDir()); return userDir(); });
  handle('fw:startFile', async () => {
    const a = process.argv.slice(isPackaged() ? 1 : 2).find(x => /\.(fwk|stl|obj|step|stp|iges|igs|dae)$/i.test(x));
    if (!a || !fs.existsSync(a)) return null;
    return readFileObj(a);
  });
  // Fehler melden: Version und System für das Formular
  handle('fw:appInfo', () => ({ version: app.getVersion(), platform: process.platform, arch: process.arch, osRelease: os.release(),
    electron: process.versions.electron, chrome: process.versions.chrome, repo: REPO_URL, packaged: isPackaged() || (!!TEST && !!process.env.FW_TEST_PACKAGED), updates: !!UPDATE_REPO }));
  // Nach neuen Versionen suchen; öffnen nur die Adressen der zuletzt gefundenen Version (Paket oder Release-Seite)
  handle('fw:updateCheck', () => checkUpdate());
  handle('fw:updateOpen', (e, what) => {
    const u = lastUpdate && (what === 'file' ? lastUpdate.file || lastUpdate.page : lastUpdate.page);
    return { ok: !!u && safeExternal(u) };
  });
  handle('fw:lastCrash', () => { const r = lastUnclean; lastUnclean = null; return r; });
  // Fehler melden / Sicherheitslücke melden: Der Hauptprozess baut die GitHub-Adresse selbst; die Oberfläche liefert nur
  // Text für die Felder (gekürzt, ohne Ordnerpfade). Abgeschickt wird erst vom Nutzer im Browser mit seinem GitHub-Konto.
  handle('fw:report', (e, kind, fields) => {
    if (!REPO_URL.startsWith('https://github.com/')) return { ok: false };
    if (kind === 'security') return { ok: safeExternal(REPO_URL + '/security/advisories/new') };
    if (kind === 'list') return { ok: safeExternal(REPO_URL + '/issues') };
    // Fehler, Idee, Frage: je ein Formular; nur dessen Felder werden vorausgefüllt
    const FORMS = { bug: ['fehler-melden.yml', [['title', 120], ['was', 2000], ['version', 200], ['system', 400], ['maschine', 200], ['details', 2500], ['meldungen', 3000]]],
      idea: ['idee.yml', [['title', 120], ['idee', 2000]]], question: ['frage.yml', [['title', 120], ['frage', 2000], ['version', 200], ['system', 400]]] };
    if (!FORMS[kind]) return { ok: false };
    const f = fields && typeof fields === 'object' ? fields : {};
    const q = new URLSearchParams({ template: FORMS[kind][0] });
    for (const [k, max] of FORMS[kind][1]) { const v = scrubPaths(f[k]).trim().slice(0, max); if (v) q.set(k, v); }
    let url = REPO_URL + '/issues/new?' + q.toString();
    // GitHub lehnt zu lange Adressen ab (414): dann Fehlermeldungen und Operations-Angaben kürzen
    for (const k of ['meldungen', 'details', 'was']) while (url.length > 7500 && q.get(k) && q.get(k).length > 40) { q.set(k, q.get(k).slice(0, Math.floor(q.get(k).length * 0.7)) + ' …'); url = REPO_URL + '/issues/new?' + q.toString(); }
    return { ok: safeExternal(url), url };
  });
  on('fw:dirty', (e, d) => dirty.set(e.sender.id, d));
  on('fw:lang', (e, l) => langs.set(e.sender.id, l));
  on('fw:closeNow', (e) => { const w = BrowserWindow.fromWebContents(e.sender); if (!w) return; closeOk.add(e.sender.id); w.close(); });
  on('fw:frameInfo', (e) => { e.returnValue = frameInfo(); });
  on('fw:win', (e, cmd) => {
    const w = BrowserWindow.fromWebContents(e.sender); if (!w) return;
    if (cmd === 'min') w.minimize();
    else if (cmd === 'max') { if (w.isFullScreen()) w.setFullScreen(false); else if (w.isMaximized()) w.unmaximize(); else w.maximize(); }
    else if (cmd === 'close') w.close();
  });
  // Neustart (z. B. nach Wechsel des Fensterrahmens); fragt vorher bei ungespeicherten Änderungen
  on('fw:relaunch', (e) => {
    const w = BrowserWindow.fromWebContents(e.sender); if (!w) return;
    let quitting = false;
    w.once('closed', () => { if (quitting) return; quitting = true; app.relaunch(); app.exit(0); });
    w.close();
  });
  on('fw:setTitle', (e, t) => { const w = BrowserWindow.fromWebContents(e.sender); if (w) w.setTitle(t); });
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
