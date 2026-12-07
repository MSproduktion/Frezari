// Alle Tests: Rechenkern + Oberfläche (unsichtbar)
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as AW from './auswahl.js';

// npm test: alles. npm run test:schnell: nur Gruppen, die eine Änderung seit ihrem letzten Bestehen betrifft
// (siehe tests/auswahl.js). npm run test:liste: nur anzeigen, was test:schnell laufen ließe.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const schnell = process.argv.includes('--schnell'), liste = process.argv.includes('--liste'), merken = process.argv.includes('--merken');
const nur = process.argv.filter(a => a.startsWith('--nur=')).map(a => a.slice(6).toLowerCase());   // --nur=Schlicht: nur Gruppen mit diesem Namensteil
const stand = AW.ladeStand();
let fails = 0, uebrig = 0, uebrigSek = 0, planSek = 0, planN = 0;
const min = (s) => s < 90 ? `${Math.max(1, Math.round(s))} s` : `${Math.round(s / 60)} min`;
const run = (name, cmd, args, env = {}) => {
  const g = AW.gruppenArt(cmd, args, env), alt = stand.gruppen[name];
  if (nur.length && !nur.some(t => name.toLowerCase().includes(t))) return;
  // --merken: aktuellen Stand als bestanden eintragen (nur direkt nach einem grünen „npm test“ ohne Aufzeichnung)
  if (merken) { stand.gruppen[name] = AW.aufzeichnen(name, g, alt?.sek || 0, null, null); AW.speichereStand(stand); return; }
  if (schnell || liste) {
    const why = AW.grund(alt);
    if (!why) { uebrig++; uebrigSek += alt.sek || 0; return; }
    planN++; planSek += alt?.sek || 0;
    if (liste) { console.log(`läuft: ${name}${alt?.sek ? ` (${min(alt.sek)})` : ''}\n       weil: ${why}`); return; }
    console.log(`\n=== ${name} ===\n(weil: ${why})`);
  } else console.log(`\n=== ${name} ===`);
  const t0 = Date.now(), node = !g.ui && cmd === process.execPath;
  const snap = node ? AW.snapshotSrc() : null, cov = node ? fs.mkdtempSync(path.join(os.tmpdir(), 'frezari-abd-')) : null;
  const r = spawnSync(cmd, node ? ['--import', pathToFileURL(AW.HOOK).href, ...args] : args,
    { cwd: root, stdio: 'inherit', env: { ...process.env, ...env, ...(cov ? { FW_ABDECKUNG: cov } : {}) } });
  if (r.status !== 0) { console.log(`>>> ${name}: FEHLER`); fails++; delete stand.gruppen[name]; }
  else {
    console.log(`>>> ${name}: bestanden`);
    let rec = null; try { rec = AW.aufzeichnen(name, g, (Date.now() - t0) / 1000, snap, cov); } catch (e) { console.log('(Aufzeichnung für test:schnell fehlgeschlagen:', e.message + ')'); }
    if (rec) stand.gruppen[name] = rec; else delete stand.gruppen[name];
  }
  try { AW.speichereStand(stand); } catch { /* */ }
  if (cov) fs.rmSync(cov, { recursive: true, force: true });
};
// CSP-Prüfsumme der Importmap
{
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const m = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);
  const hash = crypto.createHash('sha256').update(m[1]).digest('base64');
  const ok = html.includes(`'sha256-${hash}'`);
  console.log(ok ? 'OK    Importmap-Prüfsumme passt' : `FEHLER Importmap-Prüfsumme: 'sha256-${hash}' in index.html eintragen`);
  if (!ok) fails++;
}
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'frezari-test-'));
run('Rechenkern in Rust (WebAssembly) und Rechner-Pool: gleiche Ergebnisse wie JavaScript bzw. der Reihe nach', process.execPath, ['tests/kern.js']);
run('Rechenkern: Automatisch planen (Prüfteil, Lochplatte, Kuppel)', process.execPath, ['tests/autoplan.js']);
run('Rechenkern: Gesamtablauf', process.execPath, ['tests/pipeline.js'], { OUT: out });
run('Rechenkern: alle Fräsertypen + Planen', process.execPath, ['tests/tooltypes.js']);
run('Rechenkern: Zustelltiefe strikt + Ebenen übernehmen', process.execPath, ['tests/levels.js']);
run('Rechenkern: Bohren, Gewinde, Kontur, Tasche', process.execPath, ['tests/newops.js']);
run('Rechenkern: Kontur entlang gezeichneter Form', process.execPath, ['tests/kontur-form.js']);
run('Rechenkern: Kontur ab angeklickter Kante (Bohrung, Linie, Ecke, Tiefe je Kante)', process.execPath, ['tests/kontur-kante.js']);
run('Rechenkern: Schlichten ohne Rundungen und Schrägen (nur senkrechte Wände, ebene Böden)', process.execPath, ['tests/schlicht-steil.js']);
run('Rechenkern: Fangpunkte (Kreis, Bogen, gerundete Ecke, alle Seiten, Formkanten, Schnittpunkt zweier Kanten)', process.execPath, ['tests/snapgeo.js']);
run('Rechenkern: Messen zwischen Punkt, Kante und Fläche (Abstand, Winkel, Rand zu Rand)', process.execPath, ['tests/measure.js']);
run('Rechenkern: gedrehtes Rohteil, Planen nur über Material', process.execPath, ['tests/rohteil-gedreht.js']);
run('Rechenkern: einfache Strategien praxisnah (Planen, Kontur, Tasche, Wasserlinie, Parallel)', process.execPath, ['tests/einfach.js']);
run('Rechenkern: Stützbolzen (Propeller, automatisch, nicht gefräst)', process.execPath, ['tests/stuetzen.js']);
run('Rechenkern: Wege und Belastung (Helix-Bohrung, Reihenfolge, Luftschnitte, Anfahren, Schlichtmuster)', process.execPath, ['tests/optimierung.js']);
run('Rechenkern: Schlichten tiefe Bohrung, Leerdurchgang Wände/Böden', process.execPath, ['tests/schlicht-bohrung.js']);
run('Rechenkern: gleichmäßige Last (keine doppelte Schnitttiefe)', process.execPath, ['tests/load.js']);
run('Rechenkern: 3-Achs gleichmäßige Belastung (Abtragsrate nie über Einstellung)', process.execPath, ['tests/load3.js']);
run('Rechenkern: außen/innen getrennt', process.execPath, ['tests/sides.js']);
run('Rechenkern: enge Nut am Stück (Vollnut)', process.execPath, ['tests/slot.js']);
run('Rechenkern: glatte Bahnen und Flächen (Bögen, exakte Wandlage, Aufnahme)', process.execPath, ['tests/glatt.js']);
run('Rechenkern: Unterkante als Tiefe ab Oberkante', process.execPath, ['tests/unterkante.js']);
run('Rechenkern: Adaptiv ignoriert Bohrungen bis Ø', process.execPath, ['tests/bohrungen.js']);
run('Rechenkern: Durchgangsbohrung oder Sackloch (Netz unter dem Grund)', process.execPath, ['tests/durchgang.js']);
run('Rechenkern: Prüfrunde (Tasche über dem Modell, Bodenringe Torus, A-Eilgänge)', process.execPath, ['tests/pruefrunde.js']);
run('Rechenkern: Schlicht-Wandbahn am Fuß einer Wand genau an der Wand', process.execPath, ['tests/bodenwand.js']);
run('Rechenkern: Ecken nachfahren (Pencil) genau in Kehle und Taschenecke', process.execPath, ['tests/pencil.js']);
run('Rechenkern: 2D-Zeichnungen (SVG/DXF lesen, Teil hochziehen, Text-Umriss)', process.execPath, ['tests/sketch.js']);
run('Rechenkern: Gravieren (Linie, V-Carve, Ausräumen) und Laser mit G-Code', process.execPath, ['tests/engrave.js']);
run('Rechenkern: Schlichten (exakt am Modell)', process.execPath, ['tests/finish.js']);
run('Rechenkern: Tiefe je Seite begrenzen (innen/außen)', process.execPath, ['tests/seitentiefe.js']);
run('Rechenkern: Restmaterial an schräger Rinne (Hinweis), Schlicht-Rampe ohne Eilgang ins Material', process.execPath, ['tests/restrinne.js']);
run('Rechenkern: Adaptiv unten bleiben statt abheben', process.execPath, ['tests/staydown.js']);
run('Rechenkern: Leerfahrten im Adaptiv (Verbindung, dünne Reste, Leerdurchgang)', process.execPath, ['tests/leerfahrt.js']);
run('Rechenkern: Einfahren ins Material (Kontur-Rampe offener Stücke, Bogen nie ins Modell, Tasche, Schicht über dem Modell, Einfahren mit Vorschub)', process.execPath, ['tests/einfahren.js']);
run('Rechenkern: Restmaterial auch axial (feine Zustellung an Schrägen, Bodenaufmaß)', process.execPath, ['tests/rest-axial.js']);
run('Rechenkern: Restmaterial nur echter Rest (Schriftzug, Rechteck, keine leeren Stücke, Bohrungen-Hinweis)', process.execPath, ['tests/rest-nur-rest.js']);
run('Rechenkern: Restmaterial Taschenecken (Ecke für Ecke, Rampe nicht durch Luft)', process.execPath, ['tests/rest-taschenecken.js']);
run('Rechenkern: Adaptiv kleine Tasche (eine Helix je Ebene bei kleiner Umschlingung)', process.execPath, ['tests/adaptiv-kleine-tasche.js']);
run('Rechenkern: Schlichten Taschenwand (Wandbahn neben Innenecke nicht verworfen)', process.execPath, ['tests/schlichten-taschenwand.js']);
run('Rechenkern: Parallel und Wasserlinie maßhaltig, schnell nur frei von Flächen', process.execPath, ['tests/schlicht-mass.js']);
run('Rechenkern: Bereich bearbeiten / nicht bearbeiten (alle Fräsarten)', process.execPath, ['tests/region.js']);
run('Rechenkern: Abhebehöhe begrenzen (alle Fräsarten)', process.execPath, ['tests/lift.js']);
run('Rechenkern: Fase (Kanten finden, Stopp vor Wänden, Kugelfräser, Rohmaterial, Bereich, G-Code)', process.execPath, ['tests/chamfer.js']);
run('Postprozessor: Umkehrspiel-Ausgleich (Maschine mit Spiel simuliert)', process.execPath, ['tests/backlash.js']);
run('USB-Stick: erkennen und auswerfen (Linux, Windows, macOS, vorgetäuscht)', process.execPath, ['tests/usb.js']);
run('Postprozessoren: alle Steuerungen (Bahn zurückgelesen, Heidenhain-Klartext, Dezimalpunkt, Drehzahl, G54 … G59)', process.execPath, ['tests/posts.js']);
run('Postprozessoren: jede Steuerung im Detail (4-Achs G93/Rückzug, Satznummern, Fanuc, Haas-Kühlung, GRBL M7, Laser)', process.execPath, ['tests/steuerungen.js']);
run('Rechenkern: Fase an schrägen und gekrümmten Kanten (Keil, schräger Zylinder, Kugelfräser, G-Code)', process.execPath, ['tests/chamfer3d.js']);
run('Rechenkern: Parallel-Schlichten – Bahnfolge nur neben schon gefrästen Bahnen (Halbkugel mit Bohrung)', process.execPath, ['tests/parallel-reihenfolge.js']);
run('Rechenkern: Aufspannungen in beliebiger Lage (Ausgangs-Rohteil aus den vorherigen)', process.execPath, ['tests/setups.js']);
run('Rechenkern: Negativ-Aufnahme (Tasche, Spiel, Freistiche, Opferblock, Adaptiv)', process.execPath, ['tests/nest.js']);
run('Texte: Erklärungen, Zeichnungen, Übersetzung vollständig', process.execPath, ['tests/texts.js']);
run('Rechenkern: Rohling fräsen (Rechteck, Vieleck, Zylinder, Tasche, Stege, Nullpunkt)', process.execPath, ['tests/blank.js']);
// 4-Achs am Impeller (dauert etwa 30 min): Schruppen 3+1, Vorschlichten, Umfang, Flanken, Abstechen, G-Code
if (!process.argv.includes('--ohne-4achs')) run('Rechenkern: 4-Achs (Impeller: Schruppen 3+1, Umfang, Flanken, Abstechen, G-Code)', process.execPath, ['tests/rotary.js']);
if (!process.argv.includes('--ohne-4achs')) run('Rechenkern: 4-Achs Flanken (Propeller ganze Blattfläche, glatt, Impeller, Operation)', process.execPath, ['tests/flank4.js']);
if (!process.argv.includes('--ohne-4achs')) run('Rechenkern: 4-Achs Flanken Umlauf ganz herum (Ring für Ring, Spirale)', process.execPath, ['tests/flankloop.js']);
if (!process.argv.includes('--ohne-4achs')) run('Rechenkern: 4-Achs am Verdichterrad (3+1 ohne Fehlalarm, Flanken ohne Bohrung)', process.execPath, ['tests/turbo.js']);
if (!process.argv.includes('--ohne-4achs')) run('Rechenkern: 4-Achs gleichmäßige Belastung (Abtragsrate nie über Einstellung)', process.execPath, ['tests/rotload.js']);
if (!process.argv.includes('--ohne-4achs')) run('Rechenkern: 4-Achs Rohteilkarte verteilt (alle Kerne, bitgenau wie der Reihe nach)', process.execPath, ['tests/radpar.js']);
if (!process.argv.includes('--ohne-4achs')) run('Rechenkern: 4-Achs Simulation zeigt, was gefräst wurde (alle Operationen gegen Wahrheit, Bild-Abschnitte)', process.execPath, ['tests/radsim.js']);
run('Rechenkern: Schruppen 3+1 mit Schlichten (Kolben-Bohrung Ø6 maßhaltig, Aufmaß, nur Schlichten)', process.execPath, ['tests/rot31schlicht.js']);
run('Rechenkern: 4-Achs Gewinde (Profile, Fräser passend/unpassend, Durchgänge, Schraubenlinie, Bund, Futter, Mutter)', process.execPath, ['tests/rotgewinde.js']);
run('Rechenkern: 4-Achs Bohren/Helix quer zur Achse (suchen, Tiefe, beide Seiten, von Hand) und Bereich am Modell', process.execPath, ['tests/rotbohren.js']);
run('Rechenkern: 4-Achs Lage auf der Drehachse (Achse aus Fläche, Mitte, außermittig, Drehung um die Achse)', process.execPath, ['tests/rotlage.js']);
if (!process.argv.includes('--ohne-4achs')) run('Rechenkern: 4-Achs Haltesteg (links/rechts, Teil hält, andere Seite bis 0)', process.execPath, ['tests/haltesteg.js']);
if (!process.argv.includes('--ohne-4achs')) run('Rechenkern: 4-Achs Adaptiv (Impeller, Verdichterrad: sicher, schneller als simultan)', process.execPath, ['tests/rotadaptive.js']);
const electron = path.join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'electron.cmd' : 'electron');
if (!process.argv.includes('--nur-kern')) {
  run('Oberfläche: Rauchtest', electron, ['.'], { FW_TEST: 'tests/ui-smoke.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil') });
  run('Oberfläche: Automatisch planen', electron, ['.'], { FW_TEST: 'tests/ui-auto.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-auto') });
  run('Oberfläche: jeder Knopf, jede Bearbeitung, alle Reiter, NC für jede Maschine', electron, ['.'], { FW_TEST: 'tests/ui-knoepfe.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-knoepfe') });
  run('Oberfläche: Rechenkern Rust und alle Prozessorkerne (Pool, Simulation)', electron, ['.'], { FW_TEST: 'tests/ui-kern.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-kern') });
  run('Oberfläche: Schlichten mit eigenem Fräser', electron, ['.'], { FW_TEST: 'tests/ui-finish.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-finish') });
  run('Oberfläche: Einstellungen merken, Simulations-Auflösung', electron, ['.'], { FW_TEST: 'tests/ui-memory.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-merken') });
  run('Oberfläche: Hilfefenster überall, Schruppen/Schlichten getrennt', electron, ['.'], { FW_TEST: 'tests/ui-help.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-hilfe') });
  run('Oberfläche: Nullpunkt und Seite 2 (gewendet)', electron, ['.'], { FW_TEST: 'tests/ui-sides.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-seiten') });
  run('Oberfläche: Sicherheit aller Fräsfunktionen (Seite 1 + 2, G-Code nachsimuliert)', electron, ['.'], { FW_TEST: 'tests/ui-alle.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-alle') });
  run('Oberfläche: ohne WebGL (klare Meldung statt leerem Fenster, Fehler melden, Update-Suche läuft)', electron, ['.'], { FW_TEST: 'tests/ui-nowebgl.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_NOWEBGL: '1', FW_TEST_USERDATA: path.join(out, 'profil-nowebgl') });
  run('Oberfläche: Collada-Import (SketchUp/Zoll, Bauteile, gespiegelt, FreeCAD-Prüfteil = STL)', electron, ['.'], { FW_TEST: 'tests/ui-collada.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-collada') });
  run('Oberfläche: Modell ersetzen (Operationen, Rohteil, Nullpunkt bleiben)', electron, ['.'], { FW_TEST: 'tests/ui-ersetzen.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-ersetzen') });
  run('Oberfläche: Nullpunkt am Rohteil antippen (Ecke, Kanten-/Flächenmitte, Kreismitte, frei)', electron, ['.'], { FW_TEST: 'tests/ui-rohteilpunkt.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-rohteilpunkt') });
  run('Oberfläche: Nullpunkt antippen von allen Seiten (unten, Seitenbohrung, Ecke, Kantenmitte, Kante)', electron, ['.'], { FW_TEST: 'tests/ui-pick-seiten.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-pick-seiten') });
  run('Oberfläche: Messen (Modell vor Rohteil, Einrasten, Bohrungsboden, Flächen), Höhen-Ebenen, Meldungen', electron, ['.'], { FW_TEST: 'tests/ui-messen.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-messen') });
  run('Oberfläche: Modifikationen M1, M2 (Flächen verlängern, Länge, aufbauend, Körper je Bearbeitung, Prüfung, Speichern)', electron, ['.'], { FW_TEST: 'tests/ui-halt.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-halt') });
  run('Oberfläche: Aufspannungen in beliebiger Lage (Seite nach oben, weiterdrehen, Fläche nach oben, Rohteil aus den vorherigen)', electron, ['.'], { FW_TEST: 'tests/ui-aufspannungen.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-aufspannungen') });
  run('Oberfläche: Einrichtung ändern → Operationen veraltet (Rohteil, Werkstoff, Modell; Nullpunkt nicht)', electron, ['.'], { FW_TEST: 'tests/ui-veraltet.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-veraltet') });
  run('Oberfläche: Nullpunkt antippen (Kreismitte an Rand, Wand, Bohrung; Schnittpunkt zweier Kanten)', electron, ['.'], { FW_TEST: 'tests/ui-pick.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-pick') });
  run('Oberfläche: Problem melden (Fehler/Idee/Frage, Anhänge, GitHub-Formular, ohne Pfade) und Abschottung (Sandbox, CSP, Links, Navigation, Dateizugriff)', electron, ['.'], { FW_TEST: 'tests/ui-fehler-melden.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_STRICT: '1', FW_TEST_USERDATA: path.join(out, 'profil-fehler') });
  run('Oberfläche: Problem melden – „unerwartet beendet“ (Start 1 von 3)', electron, ['.'], { FW_TEST: 'tests/ui-absturz.cjs', FW_PHASE: '1', FW_TEST_CRASH: '1', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-absturz') });
  run('Oberfläche: Problem melden – „unerwartet beendet“ (Start 2 von 3)', electron, ['.'], { FW_TEST: 'tests/ui-absturz.cjs', FW_PHASE: '2', FW_TEST_CRASH: '1', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-absturz') });
  run('Oberfläche: Problem melden – „unerwartet beendet“ (Start 3 von 3)', electron, ['.'], { FW_TEST: 'tests/ui-absturz.cjs', FW_PHASE: '3', FW_TEST_CRASH: '1', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-absturz') });
  run('Oberfläche: nach neuen Versionen suchen (automatisch, Zeitgeber, Hinweis, nur Paket aus dem Release öffnen, überspringen, einmal am Tag)', electron, ['.'], { FW_TEST: 'tests/ui-update.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-update') });
  run('Oberfläche: Umkehrspiel im NC-Fenster', electron, ['.'], { FW_TEST: 'tests/ui-backlash.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-spiel') });
  run('Oberfläche: Helix-Bohrung und Einrichteblatt', electron, ['.'], { FW_TEST: 'tests/ui-helix.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-helix') });
  run('Oberfläche: 2D-Import, Gravieren, Laser, Werkzeugleiste passt', electron, ['.'], { FW_TEST: 'tests/ui-gravur.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-gravur') });
  run('Oberfläche: Negativ-Aufnahme (anlegen, Adaptiv, Wechsel, Speichern/Laden)', electron, ['.'], { FW_TEST: 'tests/ui-nest.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-aufnahme') });
  run('Oberfläche: Nullpunkt der Negativ-Aufnahme für Aufspannung 2 (Lage in der Tasche, ein/aus, falsch gewendet, Laden)', electron, ['.'], { FW_TEST: 'tests/ui-nest-nullpunkt.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-aufnahme-nullpunkt') });
  run('Oberfläche: Mehrere Teile mit Negativ-Aufnahme (Taschen im Raster, Teil 2 mit Auswahl, NC je Tasche)', electron, ['.'], { FW_TEST: 'tests/ui-nest-mehrfach.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-aufnahme-mehrfach') });
  run('Oberfläche: Modell skalieren (X, Y, Z einzeln oder alle gleich, gedreht, Laden, Rückgängig)', electron, ['.'], { FW_TEST: 'tests/ui-skalieren.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-skalieren') });
  run('Oberfläche: Schnittwert-Presets (Holz, Aluminium, Stahl; Werte je Fräser, Wechsel, Speichern)', electron, ['.'], { FW_TEST: 'tests/ui-presets.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-presets') });
  run('Oberfläche: ausgeblendeter Werkzeugweg, glattes Simulationsbild', electron, ['.'], { FW_TEST: 'tests/ui-pathvis.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-sicht') });
  run('Oberfläche: Kontur ab Kante (Kanten anklicken, Tiefe je Kante, Ebenen, Prüfung, Laden)', electron, ['.'], { FW_TEST: 'tests/ui-kontur-kante.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-kontur-kante') });
  run('Oberfläche: Fase (Werkzeugleiste, Reiter, Zeichnungen, Prüfung)', electron, ['.'], { FW_TEST: 'tests/ui-chamfer.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-fase') });
  run('Oberfläche: Bereich bearbeiten / nicht bearbeiten, Abhebehöhe', electron, ['.'], { FW_TEST: 'tests/ui-area.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-bereich') });
  run('Oberfläche: Schließen mit Speichern', electron, ['.'], { FW_TEST: 'tests/ui-close.cjs', FW_OUT: out, FW_TEST_USERDATA: path.join(out, 'profil-close') });
  run('Oberfläche: USB-Stick auswerfen (Fenster rechts unten, vorgetäuschter Stick)', electron, ['.'], { FW_TEST: 'tests/ui-usb.cjs', FW_OUT: out, FW_FAKE_USB: path.join(out, 'usb-stick'), FW_TEST_USERDATA: path.join(out, 'profil-usb') });
  run('Oberfläche: Navigation (Tinkercad)', electron, ['.'], { FW_TEST: 'tests/ui-nav.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil') });
  run('Oberfläche: Funktionen', electron, ['.'], { FW_TEST: 'tests/ui-features.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil') });
  run('Oberfläche: Bohren, Gewinde, Kontur, Tasche', electron, ['.'], { FW_TEST: 'tests/ui-ops.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil2') });
  run('Oberfläche: Bedienung (Rechtsklick, Tasten, Leisten, Drehen)', electron, ['.'], { FW_TEST: 'tests/ui-bedienung.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil4') });
  run('Oberfläche: Rundgang beim ersten Start (Bereiche gerahmt, Rest abgedunkelt, Tasten, kleines Fenster, Hilfe)', electron, ['.'], { FW_TEST: 'tests/ui-tour.cjs', FW_TEST_TOUR: '1', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-rundgang') });
  run('Oberfläche: Geführte Einstellung (alle Strategien, Abdunkeln, Reiterwechsel, gemerkt, abschaltbar)', electron, ['.'], { FW_TEST: 'tests/ui-guide.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-guide') });
  run('Oberfläche: Reiter Höhen – Unterkante, Abtragtiefe, Bohrgrund im Bild', electron, ['.'], { FW_TEST: 'tests/ui-hoehen.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-hoehen') });
  run('Oberfläche: Rückgängig/Wiederholen überall (Strg+Z/Y, 60 Schritte, Aufspannungen, Aufnahme, 4-Achs, Modell)', electron, ['.'], { FW_TEST: 'tests/ui-verlauf.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-verlauf') });
  run('Oberfläche: Rohling fräsen – 3D-Ansicht (drehen, zoomen, aktualisieren)', electron, ['.'], { FW_TEST: 'tests/ui-rohling3d.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-rohling3d') });
  run('Oberfläche: Bereichsformen ändern (Ecken, Radius, Polygon-Punkte, Maße) und Rohteil je Aufspannung', electron, ['.'], { FW_TEST: 'tests/ui-formen.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-formen') });
  run('Oberfläche: Mehrere gleiche Teile (Kopien im Raster, NC alle Teile)', electron, ['.'], { FW_TEST: 'tests/ui-kopien.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-kopien') });
  run('Oberfläche: Mehrere Teile in einem Rohteil (nur das Modell kopiert, Pfeile ziehen, verteilen)', electron, ['.'], { FW_TEST: 'tests/ui-kopien-modell.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-kopien-modell') });
  run('Oberfläche: Einrichtung – Abschnitte zum Aufklappen', electron, ['.'], { FW_TEST: 'tests/ui-einklappen.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-einklappen') });
  run('Oberfläche: Englisch', electron, ['.'], { FW_TEST: 'tests/ui-lang.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil3') });
  run('Oberfläche: 4-Achs Gewinde (Knopf, Einstellungen, Übersicht, Berechnung, G-Code, Englisch)', electron, ['.'], { FW_TEST: 'tests/ui-rotgewinde.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-rotgewinde') });
  run('Oberfläche: 4-Achs Bohren/Helix und Bereich (Suchen, Anklicken, von Hand, Kanten, G-Code, Englisch)', electron, ['.'], { FW_TEST: 'tests/ui-rotbohren.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-rotbohren') });
  run('Oberfläche: 4-Achs-Einrichtung (Achse an Fläche, Fläche nach oben, außermittig, X0 am Teil, Maßstab, Englisch)', electron, ['.'], { FW_TEST: 'tests/ui-rotlage.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-rotlage') });
  if (!process.argv.includes('--ohne-4achs')) run('Oberfläche: 4-Achs (Einrichtung, Operationen, Prüfung, Simulation, NC, Speichern)', electron, ['.'], { FW_TEST: 'tests/ui-rotary.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-4achs') });
}
if (merken) { console.log('Stand gemerkt.'); process.exit(0); }
if (liste) { console.log(`\n${planN} Gruppe(n) würden laufen (${planSek ? `ca. ${min(planSek)}, soweit bekannt` : 'Dauer noch unbekannt'}), ${uebrig} übersprungen.`); process.exit(0); }
if (schnell) console.log(`\n${uebrig} Gruppe(n) übersprungen – nicht betroffen (spart ca. ${min(uebrigSek)}). Vor dem Committen: npm test.`);
console.log(`\nBilder/Ausgaben: ${out}`);
console.log(fails ? `\n${fails} Testgruppe(n) mit FEHLER` : '\nAlle Tests bestanden.');
process.exit(fails ? 1 : 0);
