// USB-Stick erkennen und auswerfen (electron/usb.cjs) – mit vorgetäuschten Befehlen, ohne echte Laufwerke
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { usbOf, eject } = require('../electron/usb.cjs');

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };

// Linux: Stick sde1 (USB), zweite SATA-Platte sda3 unter /media, Systemplatte
const lsblk = JSON.stringify({ blockdevices: [
  { name: 'sda', path: '/dev/sda', pkname: null, rm: false, hotplug: false, tran: 'sata', label: null, children: [{ name: 'sda3', path: '/dev/sda3', pkname: 'sda', rm: false, hotplug: false, tran: null, label: '698gb' }] },
  { name: 'sde', path: '/dev/sde', pkname: null, rm: true, hotplug: true, tran: 'usb', label: null, children: [{ name: 'sde1', path: '/dev/sde1', pkname: 'sde', rm: true, hotplug: true, tran: null, label: 'ESD-USB' }] },
  { name: 'nvme0n1', path: '/dev/nvme0n1', pkname: null, rm: false, hotplug: false, tran: 'nvme', label: null, children: [{ name: 'nvme0n1p3', path: '/dev/nvme0n1p3', pkname: 'nvme0n1', rm: false, hotplug: false, tran: null, label: null }] },
] });
const mounts = { '/media/ms/ESD-USB/teil.nc': ['/media/ms/ESD-USB', '/dev/sde1'], '/media/ms/698gb/teil.nc': ['/media/ms/698gb', '/dev/sda3'], '/home/ms/teil.nc': ['/', '/dev/nvme0n1p3'] };
const calls = [];
const fake = (busy) => async (cmd, args) => {
  calls.push([cmd, ...args].join(' '));
  if (cmd === 'findmnt') { const m = mounts[args[args.length - 1]]; return { ok: !!m, out: m ? JSON.stringify({ filesystems: [{ target: m[0], source: m[1] }] }) : '', err: '' }; }
  if (cmd === 'lsblk') return { ok: true, out: lsblk, err: '' };
  if (cmd === 'udisksctl' && args[0] === 'unmount') return busy ? { ok: false, out: '', err: 'Error unmounting /dev/sde1: target is busy' } : { ok: true, out: '', err: '' };
  if (cmd === 'gio') return busy ? { ok: false, out: '', err: 'busy' } : { ok: true, out: '', err: '' };
  return { ok: true, out: '', err: '' };
};
const st = await usbOf('/media/ms/ESD-USB/teil.nc', fake(false), 'linux');
ok(st && st.label === 'ESD-USB' && st.dev === '/dev/sde1' && st.disk === '/dev/sde', `Linux: Stick erkannt (${JSON.stringify(st)})`);
ok(await usbOf('/media/ms/698gb/teil.nc', fake(false), 'linux') === null, 'Linux: zweite interne Platte unter /media ist kein Stick');
ok(await usbOf('/home/ms/teil.nc', fake(false), 'linux') === null, 'Linux: Systemplatte ist kein Stick');
calls.length = 0;
const e1 = await eject(st, fake(false), 'linux');
ok(e1.ok && calls.includes('sync') && calls.includes('udisksctl unmount -b /dev/sde1') && calls.includes('udisksctl power-off -b /dev/sde'), `Linux auswerfen: ${calls.join(' → ')}`);
const e2 = await eject(st, fake(true), 'linux');
ok(!e2.ok && /noch benutzt/.test(e2.msg), `Linux, Stick belegt: verständliche Meldung („${e2.msg}“)`);
// Windows: DriveType 2 = Wechseldatenträger
const win = (type) => async (cmd) => ({ ok: true, out: cmd === 'powershell' ? `${type}|STICK\r\n` : '', err: '' });
const w = await usbOf('E:\\NC\\teil.nc', win(2), 'win32');
ok(w && w.dev === 'E:' && w.label === 'STICK' && (await usbOf('C:\\teil.nc', win(3), 'win32')) === null, `Windows: E: als Stick erkannt, C: nicht (${JSON.stringify(w)})`);
// macOS
const m = await usbOf('/Volumes/STICK/teil.nc', null, 'darwin');
ok(m && m.mount === '/Volumes/STICK' && (await usbOf('/Users/x/teil.nc', null, 'darwin')) === null, 'macOS: /Volumes/STICK erkannt, Benutzerordner nicht');
// Speichern/Öffnen im Hauptprozess nicht blockierend (06.12.2026): writeFileSync auf einen USB-Stick (vfat „flush“)
// hielt den Hauptprozess bis zu Sekunden an; unter Wayland (COSMIC) trennte der Compositor dann Frezari.
{
  const src = (await import('node:fs')).readFileSync(new URL('../electron/main.cjs', import.meta.url), 'utf8');
  const body = (re) => { const m = re.exec(src); if (!m) return null; let i = src.indexOf('{', m.index), d = 0, j = i; for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(i, j); };
  const parts = { 'fw:save': body(/handle\('fw:save',/), 'fw:writeFile': body(/handle\('fw:writeFile',/), readFileObj: body(/const readFileObj = /) };
  for (const [k, b] of Object.entries(parts)) ok(b && !/Sync\(/.test(b) && /fs\.promises\./.test(b), `Hauptprozess: ${k} liest/schreibt nicht blockierend`);
}
console.log(fails ? `${fails} FEHLER` : 'USB-Test bestanden.');
process.exit(fails ? 1 : 0);
