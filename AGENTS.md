# AGENTS.md – Anleitung für KI-Agenten

> **Für Menschen:** Die Bedienung steht in [README.md](README.md) und [HANDBUCH.md](HANDBUCH.md), die
> Prüfwerkzeuge erklärt [tests/README.md](tests/README.md). Diese Datei richtet sich an KI-Agenten (Claude Code,
> Codex, Cursor …), die am Programm weiterarbeiten.
>
> *English: Guide for AI coding agents. Code, comments and docs are German; the UI has an English dictionary.*
>
> **Nur starke Modelle / Strong models only:** An Frezari arbeiten nur Agenten mit **Claude Opus 5.5** oder einem gleich
> starken bzw. besseren Modell. Schwächere Modelle machen hier mehr Fehler als Fortschritt. Läuft dein Agent auf einem
> schwächeren Modell: nichts ändern, sondern das dem Menschen sagen. / Only agents running **Claude Opus 5.5** or an
> equally strong or better model work on Frezari. On a weaker model: do not change anything, tell the human instead.

Frezari ist ein CAM-Programm (3D-Modell → G-Code) für 3- und 4-Achs-Fräsen, voreingestellt für die Makera Carvera Air.
Es nutzt Electron und three.js, der Rechenkern ist in JavaScript geschrieben, die heißen Schleifen laufen in Rust/WebAssembly.
Fehler im G-Code können Maschinen beschädigen und Menschen verletzen. **Sicherheit geht vor Tempo und vor Schönheit.**

## Schnellstart

```sh
npm install                 # Node.js 20 oder neuer
npm start                   # Programm starten
npm run test:schnell        # nur Tests, die deine Änderung betrifft (mit Begründung)
npm test                    # alles, etwa 40–60 min (mit 4-Achs)
```

Arbeite erst fertig, wenn die betroffenen Tests grün sind. Vor dem Committen läuft `npm test` vollständig.

## Projektkarte

| Ort | Inhalt |
|---|---|
| `electron/main.cjs`, `preload.cjs` | Hauptprozess: Fenster, Dateien, Einstellungen, Datenordner, Testmodus (`FW_TEST`) |
| `src/core/` | Rechenkern ohne Oberfläche: Raster, Fräser, alle Operationen, Simulation, Postprozessoren, G-Code lesen |
| `src/core/kern.wasm`, `kern.js` | Rust-Kern (Quelle in `kern/`), Lader mit Rückfall auf JavaScript (`FW_NOKERN=1`) |
| `src/core/pool.js`, `src/worker/` | Rechner-Pool über alle Prozessorkerne, Rechen-Worker, STEP-Import |
| `src/ui/` | Oberfläche: `app.js` (Zustand `S`, Projekt, Verlauf), `viewer.js` (3D), `fields.js` (Einstellungen je Operation), `dialogs.js`, `sim.js` |
| `src/ui/i18n-en.js` | Englisches Wörterbuch: Schlüssel = deutscher Text, `{0}` = Platzhalter |
| `tests/` | Rechenkern-Tests (`*.js`, Node) und Oberflächentests (`ui-*.cjs`, unsichtbares Electron) |
| `tests/run-all.js` | Testläufer hinter `npm test`, Testauswahl in `tests/auswahl.js` |
| `HANDBUCH.md` | Alle Funktionen im Detail, Abschnitt „Aufbau (für Entwickler)“ mit Dateitabelle |
| `MEMO.md` | Arbeitsprotokoll, neueste Sitzung oben: Entscheidungen, Messwerte, offene Fehler |
| `PLAN-4-Achs.md` | Plan und Messwerte der 4-Achs-Bearbeitung |

## Regeln

### Sicherheit der Fräsbahnen

- Das Modell darf nie verletzt werden. Eilgänge dürfen nie ins Material fahren, Schaft und Spannmutter dürfen nichts berühren.
  Die Prüfungen (`verify`, `StockSim`, `tests/ui-alle.cjs`) dürfen nie gelockert werden, damit ein Test grün wird.
- Die eingestellte Zustelltiefe gilt strikt. Es darf nie eine doppelte Schichtdicke entstehen, und nie wird senkrecht ins volle Material eingetaucht.
- Die 4-Achs-Bearbeitung ist noch nicht gründlich getestet. Änderungen dort besonders vorsichtig machen und mit
  `tests/rotary.js`, `tests/rotadaptive.js` und `tests/ui-rotary.cjs` prüfen. Die Warnung im README bleibt stehen.
- Rust-Kern und JavaScript müssen **bitgenau** dieselben Bahnen liefern (`tests/kern.js`).
  Arbeit für den Rechner-Pool so aufteilen, dass das Ergebnis nicht von der Zahl der Kerne abhängt.
- Wenn du `kern/src/lib.rs` änderst, `node kern/bauen.mjs` ausführen. Das braucht Rust mit dem Ziel `wasm32-unknown-unknown`.
  Danach wird `src/core/kern.wasm` mit eingecheckt.

### Sicherheit des Programms

Projekte und Modelle können von Fremden stammen. Die Abschottung (Abschnitt „Abschottung gegen fremde Dateien“ im
HANDBUCH, geprüft von `tests/ui-fehler-melden.cjs`) bleibt bestehen:

- Neue IPC-Befehle in `electron/main.cjs` nur über `handle()`/`on()` (prüfen den Absender), nie direkt `ipcMain`.
- Dateien nur über Dialoge oder freigegebene Pfade (`isAllowed`) schreiben; keine Befehle, die beliebige Pfade
  lesen, schreiben oder Programme starten. Links nur über `safeExternal` (nur `https://`).
- Kein `sandbox: false`, kein `unsafe-inline`/`unsafe-eval`/`data:` in `script-src`, kein `innerHTML` mit Text
  aus Projekten, Modellen oder Dateinamen (dafür `h()` mit Textknoten).
- Frezari sendet nichts von allein ins Internet. „Fehler melden“ öffnet nur den Browser; kein Zugangsschlüssel im Code.
  Einzige Ausnahme: die Update-Suche (`fw:updateCheck`): im fertigen Paket automatisch einmal am Tag (Wunsch des
  Nutzers, abschaltbar unter Einstellungen → Allgemein), nur die Anfrage an die GitHub-API.
- Pakete nur mit `tools/paket/bauen.mjs` bauen, Releases nur über den Ablauf `.github/workflows/release.yml`
  (baut und prüft auf echtem Windows, macOS und Linux; HANDBUCH „Pakete bauen und veröffentlichen“).
- **Vor jedem Release die Neuigkeiten neu schreiben:** In `tools/paket/release-notes.md` die Abschnitte
  „### Neu in X.Y.Z“ und „### New in X.Y.Z“ (feste Versionsnummer, kein `{V}`) komplett ersetzen, nicht die alte Liste
  stehen lassen. Inhalt nur aus den echten Änderungen seit dem letzten Release: `git log --oneline vALT..HEAD` und
  `git diff vALT HEAD -- src/ui/i18n-en.js` (neue Texte = neue Funktionen). Jeder Punkt muss stimmen; nichts aus
  älteren Versionen wiederholen. Die Liste dem Menschen zeigen, bevor das Release startet. `release.yml` bricht ab,
  wenn die Überschriften für die neue Version fehlen.

### Oberfläche und Texte

- Code, Kommentare und Oberflächentexte sind deutsch. **Jeder neue sichtbare Text bekommt einen Eintrag in
  `src/ui/i18n-en.js`.** `tests/ui-lang.cjs` findet deutsche Reste in der englischen Oberfläche.
  `tests/texts.js` verlangt zu jeder Einstellung eine Erklärung (Hilfefenster) und deren Übersetzung.
- Ändert sich die Importmap in `index.html`, muss die sha256-Prüfsumme in der CSP neu eingetragen werden.
  `npm test` nennt den richtigen Wert.
- Die Werkzeugleiste muss bei 1440 px Breite ganz passen (`tests/ui-bedienung.cjs`).
- Die Navigation folgt Tinkercad: rechte Maustaste dreht, mittlere verschiebt, das Rad zoomt. Die linke Taste bleibt frei.

### Oberflächentests

Oberflächentests laufen unsichtbar (Offscreen-Fenster) mit eigenem Testprofil:

```sh
node --check tests/ui-smoke.cjs   # IMMER zuerst: ein Syntaxfehler öffnet sonst ein Fehlerfenster auf dem Bildschirm
FW_NOASK=1 FW_OUT=/tmp/frezari-ui FW_TEST_USERDATA=/tmp/frezari-ui/profil FW_TEST=tests/ui-smoke.cjs npx electron .
```

- Unter Linux ohne Bildschirm: `xvfb-run -a` davorsetzen.
- Im Fenster steht `window.__fw` bereit: `S` (Zustand), `api` (z. B. `loadDemo`, `addOp`, `computeAll`,
  `verifyAll`, `selectNode`) und `sim`. Vorlage für neue Tests: `tests/ui-smoke.cjs`.
- Jede Ausgabezeile beginnt mit `OK` oder `FEHLER`. Am Ende steht `app.exit(fails ? 1 : 0)`.
- Eigene Hilfsskripte mit Electron: `show: false` und `offscreen: true`, alles in `try/catch` packen und `app.exit` aufrufen.
  Es darf nie ein Fenster auf dem Bildschirm aufgehen.

### Dokumentation

- Neue Funktionen kommen in `HANDBUCH.md`. `README.md` ändern, wenn sich der Grundablauf oder die Sicherheitshinweise ändern.
- Für jede Arbeitssitzung oben in `MEMO.md` einen Abschnitt anlegen: was gemacht wurde, Messwerte, was offen ist.
  Bevor du etwas „verbesserst“, in `MEMO.md` nachlesen. Viele Entscheidungen sind dort begründet,
  etwa zu Zustellung, Einfahren und Schlichten.

### Altlasten im Namen (absichtlich so)

Das Programm hieß früher Fräswerk, OpenCam, SimpleD-CAM und Frezara. Daraus stammen:

- das Kürzel `fw` (`window.fw`, `__fw`, `FW_*`-Variablen) und die Dateiendung `.fwk`;
- im Projektformat `frezari-1` liest `loadProject` auch die alten Kennungen `opencam-1` und `fraeswerk-1`;
- `electron/main.cjs` übernimmt beim ersten Start einen alten Datenordner.

## Prüfwerkzeuge

| Aufgabe | Befehl |
|---|---|
| Nur das Betroffene prüfen | `npm run test:schnell` (Grund steht dabei), Vorschau: `npm run test:liste` |
| Gruppen nach Namen | `node --expose-internals tests/run-all.js --nur=Schlicht` |
| Ohne 4-Achs (spart ~45 min) | `node --expose-internals tests/run-all.js --ohne-4achs` |
| Nur Rechenkern-Gesamtablauf | `npm run test:kern` |
| Einzelner Rechenkern-Test | `node tests/finish.js` |
| NC-Datei prüfen | `node tests/nc-check.mjs teil.cnc [Breite Tiefe Höhe]` |
| Eigenes Bauteil komplett | `FW_MODEL=/pfad/teil.stl FW_TEST=tests/ui-realteil.cjs npx electron .`, danach `nc-check` |
| Rückgängig-Lücken finden | `FW_HISTAUDIT=/tmp/hist.txt` zu einem Oberflächentest: meldet Änderungen, die nicht im Verlauf (Strg+Z) landen |
| Ohne Rust-Kern rechnen | `FW_NOKERN=1` |

Wie die Testauswahl funktioniert und was jede Gruppe prüft, steht in [tests/README.md](tests/README.md).

**Mit Claude Code:** `CLAUDE.md` lädt diese Datei. Die Skills in `.claude/skills/` führen durch das Prüfen
(`/frezari-pruefen`) und das Schreiben neuer Oberflächentests (`/frezari-ui-test`). Für eine Durchsicht vor dem
Commit eignen sich zusätzlich die eingebauten Befehle `/code-review` und `/security-review`.
