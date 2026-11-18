// Frezari – USB-Stick erkennen und auswerfen (Hauptprozess).
// usbOf(Pfad): Liegt die Datei auf einem Wechseldatenträger (USB-Stick, SD-Karte)? → { mount, label, dev, disk } oder null.
// eject(info): Puffer schreiben, aushängen, Gerät ausschalten → { ok, msg }.
// run(cmd, args) ist austauschbar (Test ohne echte Laufwerke).
const { execFile } = require('node:child_process');
const path = require('node:path');

const run0 = (cmd, args) => new Promise((resolve) => {
  execFile(cmd, args, { timeout: 20000, windowsHide: true }, (err, stdout, stderr) => resolve({ ok: !err, out: String(stdout || ''), err: String(stderr || (err && err.message) || '') }));
});

// Linux: Gerät und Einhängepunkt über findmnt, Wechseldatenträger über lsblk (Laufwerk: USB, Hotplug oder „removable“).
// Interne Platten unter /media (z. B. eine zweite SATA-Platte) zählen nicht.
async function usbOfLinux(p, run) {
  const fm = await run('findmnt', ['-n', '-J', '-o', 'TARGET,SOURCE', '--target', p]);
  if (!fm.ok) return null;
  let fs0; try { fs0 = JSON.parse(fm.out).filesystems?.[0]; } catch { return null; }
  if (!fs0 || !fs0.source || !/^\/dev\//.test(fs0.source) || fs0.target === '/') return null;
  const lb = await run('lsblk', ['-J', '-o', 'NAME,PATH,PKNAME,RM,HOTPLUG,TRAN,LABEL']);
  if (!lb.ok) return null;
  let devs; try { devs = JSON.parse(lb.out).blockdevices || []; } catch { return null; }
  const all = [];
  const walk = (list) => { for (const d of list || []) { all.push(d); walk(d.children); } };
  walk(devs);
  const part = all.find(d => d.path === fs0.source);
  if (!part) return null;
  const disk = (part.pkname && all.find(d => d.name === part.pkname)) || part;
  const yes = (v) => v === true || v === 1 || v === '1';
  const removable = disk.tran === 'usb' || yes(disk.hotplug) || yes(disk.rm) || yes(part.hotplug);
  if (!removable) return null;
  return { mount: fs0.target, label: part.label || path.basename(fs0.target), dev: part.path, disk: disk.path };
}

async function ejectLinux(info, run) {
  await run('sync', []);
  let r = await run('udisksctl', ['unmount', '-b', info.dev]);
  if (!r.ok) {
    // ohne udisks (oder anderer Desktop): über GIO auswerfen
    const g = await run('gio', ['mount', '-e', info.mount]);
    if (!g.ok) return { ok: false, msg: busy(r.err + ' ' + g.err) };
    return { ok: true };
  }
  if (info.disk && info.disk !== info.dev) await run('udisksctl', ['power-off', '-b', info.disk]);
  return { ok: true };
}

// Windows: Laufwerksbuchstabe, DriveType 2 = Wechseldatenträger; Auswerfen wie im Explorer
async function usbOfWin(p, run) {
  const m = /^([a-zA-Z]):/.exec(p); if (!m) return null;
  const drv = m[1].toUpperCase() + ':';
  const r = await run('powershell', ['-NoProfile', '-Command', `$d = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='${drv}'"; "$($d.DriveType)|$($d.VolumeName)"`]);
  if (!r.ok) return null;
  const [type, label] = r.out.trim().split('|');
  return type === '2' ? { mount: drv + '\\', label: label || drv, dev: drv } : null;
}
async function ejectWin(info, run) {
  const r = await run('powershell', ['-NoProfile', '-Command', `(New-Object -ComObject Shell.Application).Namespace(17).ParseName('${info.dev}').InvokeVerb('Eject'); Start-Sleep -Milliseconds 1500; if (Test-Path '${info.dev}\\') { exit 1 }`]);
  return r.ok ? { ok: true } : { ok: false, msg: 'Der Stick wird noch benutzt (z. B. im Explorer geöffnet). Dort schließen und noch einmal versuchen.' };
}

// macOS: alles unter /Volumes außer der Systemplatte
async function usbOfMac(p) {
  const m = /^\/Volumes\/([^/]+)/.exec(p); if (!m) return null;
  return { mount: '/Volumes/' + m[1], label: m[1], dev: '/Volumes/' + m[1] };
}
async function ejectMac(info, run) {
  const r = await run('diskutil', ['eject', info.mount]);
  return r.ok ? { ok: true } : { ok: false, msg: busy(r.err) };
}

function busy(err) {
  return /busy|beschäftigt|in use|benutzt|target is busy/i.test(err)
    ? 'Der Stick wird noch benutzt (z. B. im Dateimanager geöffnet). Dort schließen und noch einmal versuchen.'
    : 'Auswerfen hat nicht geklappt: ' + err.trim().split('\n')[0];
}

async function usbOf(p, run = run0, platform = process.platform) {
  if (!p || typeof p !== 'string') return null;
  try {
    if (platform === 'linux') return await usbOfLinux(p, run);
    if (platform === 'win32') return await usbOfWin(p, run);
    if (platform === 'darwin') return await usbOfMac(p);
  } catch {}
  return null;
}
async function eject(info, run = run0, platform = process.platform) {
  if (!info || !info.mount) return { ok: false, msg: 'Kein USB-Stick.' };
  try {
    if (platform === 'linux') return await ejectLinux(info, run);
    if (platform === 'win32') return await ejectWin(info, run);
    if (platform === 'darwin') return await ejectMac(info, run);
  } catch (e) { return { ok: false, msg: String(e && e.message || e) }; }
  return { ok: false, msg: 'Auf diesem System nicht möglich.' };
}

module.exports = { usbOf, eject };
