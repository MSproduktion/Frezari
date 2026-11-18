// Frezari – Electron-Hauptprozess
const { app, BrowserWindow, ipcMain, dialog, protocol, net, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const usb = require('./usb.cjs');

const ROOT = path.join(__dirname, '..');
const TEST = process.env.FW_TEST ? path.resolve(process.env.FW_TEST) : null;
if (TEST) { app.setPath('userData', process.env.FW_TEST_USERDATA || path.join(require('node:os').tmpdir(), 'frezari-test')); }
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

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

const dirty = new Map();
const langs = new Map();      // Sprache der Oberfläche je Fenster (für den Schließen-Dialog)
const closeOk = new Set();    // Fenster, die nach dem Speichern ohne Rückfrage schließen dürfen
function userDir(...p) { const d = path.join(app.getPath('userData'), ...p); return d; }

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
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: false, offscreen: !!TEST },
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
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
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
    let p = decodeURIComponent(u.pathname);
    const file = path.normalize(path.join(ROOT, p));
    if (!file.startsWith(ROOT)) return new Response('verboten', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
  fs.mkdirSync(userDir('posts'), { recursive: true });

  // zuletzt benutzte Ordner je Dateiart (Projekt, Modell, NC, Fräser) und zuletzt geöffnete Projekte
  const metaFile = userDir('zuletzt.json');
  const readMeta = () => { try { return JSON.parse(fs.readFileSync(metaFile, 'utf8')); } catch { return { dirs: {}, recent: [] }; } };
  const writeMeta = (m) => { try { fs.writeFileSync(metaFile, JSON.stringify(m, null, 1)); } catch {} };
  const rememberDir = (kind, file) => { const m = readMeta(); m.dirs = m.dirs || {}; m.dirs[kind || 'any'] = path.dirname(file); m.dirs.any = path.dirname(file); writeMeta(m); };
  const addRecent = (file) => { const m = readMeta(); m.recent = [file, ...(m.recent || []).filter(f => f !== file)].slice(0, 30); writeMeta(m); };
  const startDir = (kind) => { const m = readMeta(); const d = (m.dirs || {})[kind] || (m.dirs || {}).any; return d && fs.existsSync(d) ? d : app.getPath('documents'); };
  const readFileObj = (p) => { const data = fs.readFileSync(p); return { path: p, name: path.basename(p), data: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) }; };
  ipcMain.handle('fw:open', async (e, opts) => {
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
  ipcMain.handle('fw:save', async (e, opts) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const def = defPath(opts);
    const r = await dialog.showSaveDialog(win, { title: opts.title, defaultPath: def, filters: opts.filters });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, typeof opts.data === 'string' ? opts.data : Buffer.from(opts.data));
    rememberDir(opts.kind, r.filePath);
    if (/\.fwk$/i.test(r.filePath)) addRecent(r.filePath);
    return r.filePath;
  });
  // nur den Speicherort wählen (das Programm schreibt danach selbst, z. B. je nach gewählter Endung)
  ipcMain.handle('fw:savePath', async (e, opts) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const def = defPath(opts);
    const r = await dialog.showSaveDialog(win, { title: opts.title, defaultPath: def, filters: opts.filters });
    if (r.canceled || !r.filePath) return null;
    rememberDir(opts.kind, r.filePath);
    return r.filePath;
  });
  // USB-Stick: nach dem Speichern erkennen und auf Knopfdruck auswerfen (nur Sticks, die vorher erkannt wurden)
  const usbSeen = new Map();
  // Tests (FW_TEST): FW_FAKE_USB = Ordner, der als Stick „TESTSTICK“ gilt; Auswerfen tut dann nichts (FW_FAKE_USB_BUSY: belegt)
  const fakeUsb = TEST && process.env.FW_FAKE_USB ? process.env.FW_FAKE_USB : null;
  ipcMain.handle('fw:usbOf', async (e, p) => {
    const u = fakeUsb && typeof p === 'string' && p.startsWith(fakeUsb) ? { mount: fakeUsb, label: 'TESTSTICK', fake: true } : await usb.usbOf(p);
    if (u) usbSeen.set(u.mount, u);
    return u ? { mount: u.mount, label: u.label } : null;
  });
  ipcMain.handle('fw:usbEject', async (e, mount) => {
    const u = usbSeen.get(mount); if (!u) return { ok: false, msg: 'Kein USB-Stick.' };
    const r = u.fake ? (process.env.FW_FAKE_USB_BUSY ? { ok: false, msg: 'Der Stick wird noch benutzt (z. B. im Dateimanager geöffnet). Dort schließen und noch einmal versuchen.' } : { ok: true }) : await usb.eject(u);
    if (r.ok) usbSeen.delete(mount);
    return r;
  });
  ipcMain.handle('fw:recent', async () => (readMeta().recent || []).filter(f => fs.existsSync(f)).map(f => ({ path: f, name: path.basename(f), dir: path.dirname(f), time: fs.statSync(f).mtimeMs })));
  ipcMain.handle('fw:openPath', async (e, p) => { if (!fs.existsSync(p)) return null; if (/\.fwk$/i.test(p)) addRecent(p); return readFileObj(p); });
  ipcMain.handle('fw:addRecent', async (e, p) => { addRecent(p); return true; });
  ipcMain.handle('fw:writeFile', async (e, p, data) => { fs.writeFileSync(p, typeof data === 'string' ? data : Buffer.from(data)); return true; });
  ipcMain.handle('fw:readFile', async (e, p) => { const d = fs.readFileSync(p); return d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength); });
  ipcMain.handle('fw:firstRun', () => FIRST_RUN);
  ipcMain.handle('fw:store:get', async (e, key) => {
    const f = userDir(key + '.json');
    try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; }
  });
  ipcMain.handle('fw:store:set', async (e, key, val) => { fs.writeFileSync(userDir(key + '.json'), JSON.stringify(val, null, 1)); return true; });
  ipcMain.handle('fw:userPosts', async () => {
    const d = userDir('posts');
    return fs.readdirSync(d).filter(f => f.endsWith('.js') || f.endsWith('.mjs')).map(f => ({ name: f, url: pathToFileURL(path.join(d, f)).toString(), code: fs.readFileSync(path.join(d, f), 'utf8') }));
  });
  ipcMain.handle('fw:openPostsFolder', async () => { shell.openPath(userDir('posts')); return userDir('posts'); });
  ipcMain.handle('fw:openDataFolder', async () => { shell.openPath(userDir()); return userDir(); });
  ipcMain.handle('fw:startFile', async () => {
    const a = process.argv.slice(app.isPackaged ? 1 : 2).find(x => /\.(fwk|stl|obj|step|stp|iges|igs)$/i.test(x));
    if (!a || !fs.existsSync(a)) return null;
    const d = fs.readFileSync(a);
    return { path: a, name: path.basename(a), data: d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) };
  });
  ipcMain.on('fw:dirty', (e, d) => dirty.set(e.sender.id, d));
  ipcMain.on('fw:lang', (e, l) => langs.set(e.sender.id, l));
  ipcMain.on('fw:closeNow', (e) => { const w = BrowserWindow.fromWebContents(e.sender); if (!w) return; closeOk.add(e.sender.id); w.close(); });
  ipcMain.on('fw:frameInfo', (e) => { e.returnValue = frameInfo(); });
  ipcMain.on('fw:win', (e, cmd) => {
    const w = BrowserWindow.fromWebContents(e.sender); if (!w) return;
    if (cmd === 'min') w.minimize();
    else if (cmd === 'max') { if (w.isFullScreen()) w.setFullScreen(false); else if (w.isMaximized()) w.unmaximize(); else w.maximize(); }
    else if (cmd === 'close') w.close();
  });
  // Neustart (z. B. nach Wechsel des Fensterrahmens); fragt vorher bei ungespeicherten Änderungen
  ipcMain.on('fw:relaunch', (e) => {
    const w = BrowserWindow.fromWebContents(e.sender); if (!w) return;
    let quitting = false;
    w.once('closed', () => { if (quitting) return; quitting = true; app.relaunch(); app.exit(0); });
    w.close();
  });
  ipcMain.on('fw:setTitle', (e, t) => { const w = BrowserWindow.fromWebContents(e.sender); if (w) w.setTitle(t); });
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
