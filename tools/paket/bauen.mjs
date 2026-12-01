// Fertige Pakete von Frezari bauen (ohne electron-builder, wie die Pakete seit 1.0.0):
// Electron-Original von GitHub laden (SHA256 gegen SHASUMS256.txt geprüft), Programmdateien laut package.json
// „build.files“ nach resources/app, umbenennen, Symbol + Versionsangaben setzen, als ZIP/tar.gz packen.
//
//   node tools/paket/bauen.mjs --ziel=linux-x64     → dist/Frezari-Linux-x64.tar.gz      (Linux oder macOS)
//   node tools/paket/bauen.mjs --ziel=win-x64       → dist/Frezari-Windows-x64.zip       (braucht npm-Paket resedit)
//   node tools/paket/bauen.mjs --ziel=mac-arm64     → dist/Frezari-macOS-Apple-Chip.zip  (nur auf macOS: codesign, ditto)
//   node tools/paket/bauen.mjs --ziel=mac-x64       → dist/Frezari-macOS-Intel.zip       (nur auf macOS)
//
// Läuft auf GitHub (.github/workflows/release.yml) auf echten Windows-, macOS- und Linux-Rechnern.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HERE = path.join(ROOT, 'tools', 'paket');
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const EVER = JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules', 'electron', 'package.json'), 'utf8')).version;
const arg = (k) => (process.argv.find(a => a.startsWith('--' + k + '=')) || '').split('=').slice(1).join('=');
const ZIELE = {
  'linux-x64': { ep: 'linux-x64', name: 'Frezari-Linux-x64.tar.gz' },
  'win-x64': { ep: 'win32-x64', name: 'Frezari-Windows-x64.zip' },
  'mac-arm64': { ep: 'darwin-arm64', name: 'Frezari-macOS-Apple-Chip.zip', chip: 'Apple-Chip (M1, M2, M3, M4 …)' },
  'mac-x64': { ep: 'darwin-x64', name: 'Frezari-macOS-Intel.zip', chip: 'Intel-Prozessor' },
};
const ziel = arg('ziel'), Z = ZIELE[ziel];
if (!Z) { console.error('Ziel fehlt: --ziel=' + Object.keys(ZIELE).join('|')); process.exit(2); }
const OUT = path.resolve(arg('aus') || path.join(ROOT, 'dist'));
const CACHE = path.join(OUT, 'electron-cache');
const WORK = path.join(OUT, 'bau-' + ziel);
const run = (cmd, args, opt = {}) => execFileSync(cmd, args, Object.assign({ stdio: 'inherit' }, opt));
const WINTAR = 'C:\\Windows\\System32\\tar.exe';   // bsdtar von Windows (kann ZIP), nicht das tar aus Git-Bash
const log = (s) => console.log('[paket ' + ziel + '] ' + s);

async function download(url, file) {
  if (fs.existsSync(file)) return;
  log('lade ' + url);
  // bis zu 5 Versuche: GitHub antwortet gelegentlich kurz mit Fehlern (z. B. 5xx), das darf den Bau nicht abbrechen
  let r = null, why = '';
  for (let i = 1; i <= 5; i++) {
    try { r = await fetch(url, { redirect: 'follow' }); if (r.ok) break; why = 'HTTP ' + r.status; } catch (e) { why = e.message; }
    r = null; log(`Versuch ${i} fehlgeschlagen (${why}), warte ${5 * i} s`);
    await new Promise(res => setTimeout(res, 5000 * i));
  }
  if (!r) throw new Error('Download fehlgeschlagen: ' + why + ' ' + url);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.part', Buffer.from(await r.arrayBuffer()));
  fs.renameSync(file + '.part', file);
}
const sha256 = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

function unzip(zip, dir) {
  fs.mkdirSync(dir, { recursive: true });
  if (process.platform === 'darwin') run('ditto', ['-x', '-k', zip, dir]);          // erhält Symlinks der Frameworks
  else if (process.platform === 'win32') run(WINTAR, ['-x', '-f', zip, '-C', dir]);
  else run('unzip', ['-q', zip, '-d', dir]);
}
// Programmdateien laut package.json „build.files“ (Ordner/** oder einzelne Dateien)
function copyApp(dest) {
  for (const e of PKG.build.files) {
    const rel = e.replace(/\/\*\*$/, ''), src = path.join(ROOT, rel);
    if (!fs.existsSync(src)) throw new Error('fehlt: ' + rel);
    fs.cpSync(src, path.join(dest, rel), { recursive: true, dereference: true });
  }
  fs.rmSync(path.join(path.dirname(dest), 'default_app.asar'), { force: true });   // sonst startet die Electron-Startseite
}
const readme = (name, chip) => fs.readFileSync(path.join(HERE, name), 'utf8').replace('{MACCHIP}', chip || '');

async function main() {
  const ezip = path.join(CACHE, `electron-v${EVER}-${Z.ep}.zip`), sums = path.join(CACHE, `SHASUMS256-v${EVER}.txt`);
  const base = `https://github.com/electron/electron/releases/download/v${EVER}/`;
  await download(base + 'SHASUMS256.txt', sums);
  await download(base + path.basename(ezip).replace(/^electron-v[^-]+-/, `electron-v${EVER}-`), ezip);
  const want = fs.readFileSync(sums, 'utf8').split(/\r?\n/).map(l => l.trim().split(/\s+\*?/)).find(([, n]) => n === path.basename(ezip))?.[0];
  const got = sha256(ezip);
  if (!want || want !== got) { fs.rmSync(ezip, { force: true }); throw new Error(`SHA256 passt nicht (${got} ≠ ${want})`); }
  log(`Electron ${EVER} ${Z.ep} geprüft (SHA256 ${got.slice(0, 16)}…)`);

  fs.rmSync(WORK, { recursive: true, force: true });
  const stage = path.join(WORK, 'inhalt');
  fs.mkdirSync(stage, { recursive: true });
  const archive = path.join(OUT, Z.name);
  fs.rmSync(archive, { force: true });

  if (ziel === 'linux-x64') {
    const d = path.join(stage, 'Frezari');
    unzip(ezip, d);
    copyApp(path.join(d, 'resources', 'app'));
    fs.renameSync(path.join(d, 'electron'), path.join(d, 'frezari'));
    fs.copyFileSync(path.join(ROOT, 'assets', 'icon.png'), path.join(d, 'frezari.png'));
    fs.copyFileSync(path.join(HERE, 'frezari-starten.sh'), path.join(d, 'Frezari starten.sh'));
    fs.chmodSync(path.join(d, 'Frezari starten.sh'), 0o755);
    fs.writeFileSync(path.join(d, 'LIESMICH.txt'), readme('linux.txt'));
    fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(d, 'LICENSE'));
    run('tar', ['-czf', archive, '-C', stage, 'Frezari']);
  } else if (ziel === 'win-x64') {
    const d = path.join(stage, 'Frezari');
    unzip(ezip, d);
    copyApp(path.join(d, 'resources', 'app'));
    const exe = path.join(d, 'Frezari.exe');
    fs.renameSync(path.join(d, 'electron.exe'), exe);
    await winResources(exe);
    fs.copyFileSync(path.join(HERE, 'win.txt'), path.join(d, 'LIESMICH.txt'));
    fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(d, 'LICENSE'));
    if (process.platform === 'win32') run(WINTAR, ['-a', '-c', '-f', archive, '-C', stage, 'Frezari']);
    else run('zip', ['-qry', archive, 'Frezari'], { cwd: stage });
  } else {
    if (process.platform !== 'darwin') throw new Error('Mac-Pakete nur auf macOS bauen (codesign, ditto)');
    unzip(ezip, stage);
    const app = path.join(stage, 'Frezari.app');
    fs.renameSync(path.join(stage, 'Electron.app'), app);
    for (const f of fs.readdirSync(stage)) if (f !== 'Frezari.app') fs.rmSync(path.join(stage, f), { recursive: true, force: true });   // LICENSE, version
    const C = path.join(app, 'Contents');
    copyApp(path.join(C, 'Resources', 'app'));
    fs.copyFileSync(path.join(ROOT, 'assets', 'frezari.icns'), path.join(C, 'Resources', 'frezari.icns'));
    // Umbenennen nach Electron-Anleitung „Rebranding with downloaded binaries“: Bundle-Name, Anzeigename, Kennung (auch der Helfer)
    const plist = (file, set, del = []) => {
      for (const [k, v] of Object.entries(set)) run('plutil', ['-replace', k, '-string', v, file]);
      for (const k of del) { try { execFileSync('plutil', ['-remove', k, file], { stdio: 'ignore' }); } catch {} }
    };
    plist(path.join(C, 'Info.plist'), {
      CFBundleName: 'Frezari', CFBundleDisplayName: 'Frezari', CFBundleIdentifier: PKG.build.appId, CFBundleIconFile: 'frezari.icns',
      CFBundleShortVersionString: PKG.version, CFBundleVersion: PKG.version,
      NSHumanReadableCopyright: 'Copyright (c) 2026 ' + PKG.author + ', MIT-Lizenz',
    }, ['ElectronAsarIntegrity']);   // gehörte zur entfernten default_app.asar
    const FW = path.join(C, 'Frameworks');
    for (const h of fs.readdirSync(FW).filter(n => /^Electron Helper.*\.app$/.test(n))) {
      const kind = (/\((\w+)\)/.exec(h) || [])[1];
      const nm = 'Frezari Helper' + (kind ? ` (${kind})` : '');
      plist(path.join(FW, h, 'Contents', 'Info.plist'), {
        CFBundleName: nm, CFBundleDisplayName: nm, CFBundleIdentifier: PKG.build.appId + '.helper' + (kind ? '.' + kind : ''),
      });
    }
    // Ad-hoc-Unterschrift mit Apples eigenem Werkzeug (innen nach außen über --deep), danach streng prüfen
    run('codesign', ['--force', '--deep', '--sign', '-', app]);
    run('codesign', ['--verify', '--deep', '--strict', '--verbose=2', app]);
    fs.writeFileSync(path.join(stage, 'LIESMICH.txt'), readme('mac.txt', Z.chip));
    run('ditto', ['-c', '-k', '--sequesterRsrc', stage, archive]);
  }
  const sz = fs.statSync(archive).size;
  log(`fertig: ${archive} (${Math.round(sz / 1048576)} MB, SHA256 ${sha256(archive)})`);
}

// Windows: Symbol und Versionsangaben der .exe (npm-Paket resedit, reines JavaScript)
async function winResources(exe) {
  const R = await import('resedit');
  const ex = R.NtExecutable.from(fs.readFileSync(exe), { ignoreCert: true });   // Electron-Signatur wird ohnehin ungültig
  const res = R.NtExecutableResource.from(ex);
  const ico = R.Data.IconFile.from(fs.readFileSync(path.join(ROOT, 'assets', 'icon.ico')));
  const grp = R.Resource.IconGroupEntry.fromEntries(res.entries)[0];
  R.Resource.IconGroupEntry.replaceIconsForResource(res.entries, grp ? grp.id : 1, grp ? grp.lang : 1033, ico.icons.map(i => i.data));
  const vi = R.Resource.VersionInfo.fromEntries(res.entries)[0];
  const [a, b, c] = PKG.version.split('.').map(Number);
  vi.setFileVersion(a, b, c, 0, 1033); vi.setProductVersion(a, b, c, 0, 1033);
  for (const lang of vi.getAllLanguagesForStringValues()) {
    vi.setStringValues(lang, { ProductName: 'Frezari', FileDescription: 'Frezari', CompanyName: 'MSproduktion', LegalCopyright: 'Copyright (c) 2026 MSproduktion, MIT',
      OriginalFilename: 'Frezari.exe', InternalName: 'Frezari', FileVersion: PKG.version, ProductVersion: PKG.version });
  }
  vi.outputToResourceEntries(res.entries);
  res.outputResource(ex);
  fs.writeFileSync(exe, Buffer.from(ex.generate()));
}

main().catch(e => { console.error('[paket ' + ziel + '] FEHLER ' + (e.stack || e)); process.exit(1); });
