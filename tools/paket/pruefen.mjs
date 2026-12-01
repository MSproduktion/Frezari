// Fertiges Paket auf DIESEM Rechner prüfen (läuft auf GitHub auf echtem Windows, macOS und Linux):
// entpacken, unsichtbar starten, Oberflächen-Grundtest (tests/ui-smoke.cjs) und echte Update-Suche (tests/paket-update.cjs).
//
//   node tools/paket/pruefen.mjs --archiv=dist/Frezari-Windows-x64.zip --vorher
//       vor dem Veröffentlichen: eigene Version als 0.0.1 ausgeben → Frezari muss das neueste Release auf GitHub melden
//   node tools/paket/pruefen.mjs --archiv=… --nachher=1.1.0
//       nach dem Veröffentlichen: als 1.0.0 ausgeben → muss 1.1.0 melden; mit echter Version → „neueste Version“
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (k) => { const a = process.argv.find(x => x === '--' + k || x.startsWith('--' + k + '=')); return a === undefined ? null : a.includes('=') ? a.split('=').slice(1).join('=') : true; };
const archiv = path.resolve(String(arg('archiv') || ''));
const name = path.basename(archiv);
if (!fs.existsSync(archiv)) { console.error('Archiv fehlt: ' + archiv); process.exit(2); }
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'frezari-paket-'));
const P = process.platform;

// entpacken wie ein Nutzer (Mac: ditto erhält Symlinks; Windows: bsdtar von Windows)
if (name.endsWith('.tar.gz')) execFileSync('tar', ['-xzf', archiv, '-C', work], { stdio: 'inherit' });
else if (P === 'darwin') execFileSync('ditto', ['-x', '-k', archiv, work], { stdio: 'inherit' });
else if (P === 'win32') execFileSync('C:\\Windows\\System32\\tar.exe', ['-x', '-f', archiv, '-C', work], { stdio: 'inherit' });
else execFileSync('unzip', ['-q', archiv, '-d', work], { stdio: 'inherit' });

const exe = P === 'win32' ? [path.join(work, 'Frezari', 'Frezari.exe'), []]
  : P === 'darwin' ? [path.join(work, 'Frezari.app', 'Contents', 'MacOS', 'Electron'), []]
    : [path.join(work, 'Frezari', 'Frezari starten.sh'), []];
if (!fs.existsSync(exe[0])) { console.error('Programm im Paket fehlt: ' + exe[0]); process.exit(1); }
if (P === 'darwin') {
  // Unterschrift nach dem Entpacken noch gültig?
  execFileSync('codesign', ['--verify', '--deep', '--strict', path.join(work, 'Frezari.app')], { stdio: 'inherit' });
  console.log('OK    Mac: Ad-hoc-Unterschrift nach dem Entpacken gültig (codesign --verify --deep --strict)');
}

let fails = 0;
function start(label, test, env) {
  const out = path.join(work, 'aus-' + label);
  const e = Object.assign({}, process.env, { FW_TEST: path.join(ROOT, 'tests', test), FW_OUT: out, FW_TEST_USERDATA: path.join(out, 'profil'),
    FW_NOASK: '1', FW_SOFTWARE_GL: '1' }, env);
  for (const k of ['FW_TEST_PACKAGED', 'FW_UPDATE_FEED', 'GITHUB_TOKEN']) delete e[k];
  // GitHub-Prüfrechner teilen sich Adressen (Grenze 60 Anfragen/Stunde ohne Anmeldung): dort fragt das Programm im
  // Testmodus angemeldet – dieselbe Adresse, derselbe Ablauf. Zu Hause beim Nutzer immer ohne Anmeldung.
  if (process.env.GITHUB_TOKEN && process.env.GITHUB_ACTIONS) e.FW_TEST_GH_TOKEN = process.env.GITHUB_TOKEN;
  // macOS: der Software-Ersatz für die Grafik (SwiftShader) startet dort nicht → die eigene (virtuelle) Grafik nehmen
  if (P === 'darwin') delete e.FW_SOFTWARE_GL;
  let [cmd, args] = exe;
  if (P === 'linux' && !process.env.DISPLAY) { args = ['-a', cmd, ...args]; cmd = 'xvfb-run'; }
  console.log(`\n== ${label}: ${test}`);
  const r = spawnSync(cmd, args, { env: e, stdio: 'inherit', timeout: 15 * 60 * 1000 });
  const log = path.join(out, 'paket-update.txt');
  if (test === 'paket-update.cjs' && fs.existsSync(log)) console.log('--- Ergebnisdatei:\n' + fs.readFileSync(log, 'utf8'));
  const good = r.status === 0;
  console.log((good ? 'OK    ' : 'FEHLER ') + `${label} (Rückgabewert ${r.status}${r.error ? ', ' + r.error.message : ''})`);
  if (!good) fails++;
}

// Paketname → was Frezari als Download für dieses System nennen muss
const want = name;
async function newestOnGitHub() {
  const h = { Accept: 'application/vnd.github+json', 'User-Agent': 'Frezari-Paketpruefung' };
  if (process.env.GITHUB_TOKEN) h.Authorization = 'Bearer ' + process.env.GITHUB_TOKEN;   // nur für diese Kontrollabfrage
  const r = await fetch('https://api.github.com/repos/MSproduktion/Frezari/releases?per_page=10', { headers: h });
  const list = (await r.json()).filter(x => !x.draft && /^v?\d+\.\d+/.test(x.tag_name));
  const num = (t) => t.replace(/^v/, '').split(/[.-]/).slice(0, 3).map(Number);
  list.sort((a, b) => { const x = num(a.tag_name), y = num(b.tag_name); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return y[i] - x[i]; return 0; });
  return list[0];
}

// Startprobe: startet das Paket, hat der Rechner 3D-Grafik? Ohne 3D-Grafik geht der Grundtest nicht – erlaubt nur auf
// macOS (GitHubs Intel-Macs haben keine Grafik, und SwiftShader gibt es unter macOS nicht); dort muss stattdessen die
// klare Meldung erscheinen. Windows und Linux rechnen mit SwiftShader und müssen den Grundtest immer bestehen.
start('Startprobe', 'paket-start.cjs', {});
let probe = {};
try { probe = JSON.parse(fs.readFileSync(path.join(work, 'aus-Startprobe', 'paket-start.json'), 'utf8')); } catch {}
if (probe.start && !probe.webgl && P === 'darwin') console.log('HINWEIS Grundtest übersprungen: dieser Prüfrechner hat keine 3D-Grafik (Frezari zeigt dafür die klare Meldung, siehe oben).');
else start('Grundtest', 'ui-smoke.cjs', { FW_TEST_SLOW: '4' });
if (arg('vorher')) {
  const rel = await newestOnGitHub();
  const latest = rel.tag_name.replace(/^v/, '');
  if (!rel.assets.some(a => a.name === want)) console.log(`Hinweis: Release ${latest} hat kein ${want} – Prüfung erwartet trotzdem diesen Namen`);
  start('Update-Suche (vorher)', 'paket-update.cjs', { FW_TEST_VERSION: '0.0.1', FW_EXPECT_LATEST: latest, FW_EXPECT_FILE: want });
}
if (arg('nachher')) {
  const v = String(arg('nachher'));
  start('Update-Suche (alte Version 1.0.0)', 'paket-update.cjs', { FW_TEST_VERSION: '1.0.0', FW_EXPECT_LATEST: v, FW_EXPECT_FILE: want });
  start('Update-Suche (echte Version)', 'paket-update.cjs', {});
}
fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
console.log(fails ? `\nFEHLER: ${fails} Prüfung(en) am Paket ${name} fehlgeschlagen` : `\nAlle Prüfungen am Paket ${name} bestanden.`);
process.exit(fails ? 1 : 0);
