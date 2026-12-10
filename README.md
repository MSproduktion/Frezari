# Frezari

**Deutsch** · [English](#english-version)

> **KI-generiert:** Frezari wurde mit KI programmiert (Claude von Anthropic), aber auf Grundlage von sehr viel Feedback und echten Tests an der Maschine.

Kostenloses CAM-Programm: Es macht aus einem 3D-Modell ein Fräsprogramm (G-Code) für 3-Achs-Fräsen und Fräsen mit
Drehachse (4-Achs). Läuft auf Windows, macOS und Linux, die Oberfläche gibt es auf Deutsch und Englisch.
Voreingestellt für die **Makera Carvera Air**, weitere Maschinen sind wählbar.

![Frezari mit berechneten Fräsbahnen](assets/screenshot.png)

> [!WARNING]
> **Haftungsausschluss:** Die Nutzung erfolgt auf eigenes Risiko. Es wird keine Haftung und keine Gewährleistung
> übernommen, insbesondere nicht für Schäden an Maschine, Werkzeug oder Werkstück sowie für Personenschäden.
> Programmfehler oder fehlerhafte Einstellungen können solche Schäden verursachen. Jedes NC-Programm ist vor dem Start
> an der Maschine eigenverantwortlich zu prüfen.

> [!CAUTION]
> **4-Achs-Bearbeitung im Teststadium:** Die 4-Achs-Funktionen sind noch nicht umfassend erprobt. Jedes 4-Achs-Programm
> zunächst mit ausreichendem Sicherheitsabstand über dem Werkstück und mit reduziertem Vorschub testen. Den Not-Halt
> dabei stets in Reichweite halten.

[Installieren](#installieren-und-starten) · [Erstes Teil](#dein-erstes-teil-in-7-schritten) · [Worauf du achten musst](#worauf-du-achten-musst) · [Bilder](#bilder) · [Mitentwickeln](#mitentwickeln) · [Fehler melden](#fehler-melden) · [Spenden](#spenden) · [Lizenz](#lizenz)

## Installieren und starten

Fertige Pakete gibt es unter **[Releases](https://github.com/MSproduktion/Frezari/releases)**. Sonst musst du nichts
installieren.

| System | Datei |
|---|---|
| 🪟 Windows 10 / 11 (64 Bit) | `Frezari-Windows-x64.zip` |
| 🍎 macOS 13 oder neuer, Apple-Chip (M1, M2, M3, M4 …) | `Frezari-macOS-Apple-Chip.zip` |
| 🍎 macOS 13 oder neuer, Intel-Prozessor | `Frezari-macOS-Intel.zip` |
| 🐧 Linux (64 Bit, x86_64) | `Frezari-Linux-x64.tar.gz` |

Die Pakete sind nicht bei Microsoft oder Apple signiert. Darum fragt das System beim ersten Start einmal nach.

### 🪟 Windows

1. Zip herunterladen und entpacken (Rechtsklick → **Alle extrahieren**).
2. Im entpackten Ordner **`Frezari.exe`** doppelklicken. Lass den Ordner zusammen.
3. Bei „Der Computer wurde durch Windows geschützt“: **Weitere Informationen** → **Trotzdem ausführen**.

### 🍎 macOS

1. Welchen Chip hat dein Mac? Apple-Menü (Apfel oben links) → **Über diesen Mac**: „Chip Apple M…“ bedeutet
   Apple-Chip, „Prozessor … Intel“ bedeutet Intel.
2. Das passende Zip herunterladen und entpacken (meist macht das der Mac von selbst).
3. **`Frezari.app`** in den Ordner **Programme** ziehen.
4. Beim ersten Start blockiert macOS das Programm („kann nicht geöffnet werden“ oder „beschädigt“), weil es nicht bei
   Apple angemeldet ist. Einmalig freigeben: **Terminal** öffnen (Programme → Dienstprogramme), diese Zeile eingeben,
   Enter drücken:
   ```sh
   xattr -cr /Applications/Frezari.app
   ```
   Startet es danach immer noch nicht, unterschreibe es auf deinem Mac neu:
   ```sh
   codesign --force --deep --sign - /Applications/Frezari.app
   ```

Auf dem Mac geht statt **Strg** auch **⌘** (⌘Z, ⌘S, ⌘O). Auf dem Trackpad zoomst du mit zwei Fingern, mit ⌘ + Klicken
und Ziehen drehst du die Ansicht.

### 🐧 Linux

1. Archiv herunterladen und entpacken.
2. **`Frezari starten.sh`** doppelklicken („Ausführen“) oder im Terminal: `cd Frezari && ./"Frezari starten.sh"`

Auf Systemen wie Ubuntu ab 24.04, die Electron-Programmen den eigenen Schutzraum verbieten, startet das Skript Frezari
ohne Chromium-Sandbox. Frezari lädt nur seine eigenen Dateien, keine Webseiten.

### Aus dem Quellcode starten

Für alle, die mitentwickeln oder immer den neuesten Stand wollen: [Node.js](https://nodejs.org) 20 oder neuer
installieren, den Quellcode holen (oben **Code → Download ZIP** oder `git clone`) und starten:

| System | So geht es |
|---|---|
| Windows | `Frezari starten.bat` doppelklicken |
| macOS | im Terminal in den Ordner wechseln (`cd ` tippen, Ordner ins Fenster ziehen, Enter), dann `sh "Frezari starten.sh"` |
| Linux | `Frezari starten.sh` doppelklicken |

Beim ersten Start lädt Frezari einmalig seine Pakete aus dem Internet (ein paar Minuten).

### Beim ersten Start

Frezari fragt nach der Sprache, danach zeigt ein kurzer Rundgang, wo was ist. Zum Ausprobieren brauchst du keine
eigene Datei: **Beispielteil laden**. Einstellungen und Fräser liegen unter Windows in `%APPDATA%\Frezari`, unter
macOS in `~/Library/Application Support/Frezari` und unter Linux in `~/.config/Frezari`.

### Neue Versionen

Ab Version 1.1.0 sucht Frezari von selbst einmal am Tag nach neuen Versionen und zeigt dann einen Hinweis mit
**Herunterladen**. Gesendet wird nur die Anfrage an GitHub, nichts von deinen Daten. Abschalten: Einstellungen →
Allgemein. Zum Aktualisieren den alten Programmordner (bzw. `Frezari.app`) durch den neuen ersetzen; Projekte, Fräser
und Einstellungen bleiben erhalten.

## Dein erstes Teil in 7 Schritten

Zeigst du mit der Maus auf eine Einstellung, erklärt ein kleines Fenster, was sie bewirkt.

1. **Modell laden:** „Modell importieren“, eine STEP-, STL-, OBJ-, IGES- oder DAE-Datei (Collada, z. B. aus SketchUp) wählen. Mit „Ausrichtung drehen“ die
   zu fräsende Seite nach oben legen.
2. **Rohteil:** die echten Maße deines Materialstücks eintragen.
3. **Nullpunkt:** der Punkt, den du an der Maschine antastest. Bei der Carvera meist *Rohteil oben, vorne links*.
4. **Fräser:** in der Fräser-Bibliothek „+ Neuer Fräser“, Typ und Durchmesser wählen. „Vorschlagen“ berechnet Drehzahl
   und Vorschub aus Werkstoff und Fräser.
5. **Bearbeitungen:** am einfachsten „Automatisch planen …“. Frezari schlägt eine Folge vor und begründet jeden
   Schritt. Selbst wählen hilft die Tabelle unten.
6. **Berechnen und prüfen:** Berechnen, „Simulation starten“, dann „Ergebnis prüfen“. Die Prüfung meldet zum Beispiel
   Eilgänge im Material und Stellen, an denen das Bauteil verletzt würde.
7. **Speichern:** „NC-Code …“, Maschine wählen, Datei speichern. Bei der Carvera Air öffnest du die `.cnc`-Datei im
   Carvera Controller. Das Projekt selbst speicherst du als `.fwk`-Datei.

### Welche Bearbeitung wofür?

| Bearbeitung | Wofür |
|---|---|
| **Adaptiv** | Schruppen: viel Material schnell und mit gleichmäßiger Last entfernen |
| **3D-Tasche** | Schruppen in Ringen von innen nach außen |
| **Rest** | mit kleinerem Fräser nur das, was der größere stehen ließ, zum Beispiel Innenecken |
| **Planen** | Oberseite des Rohteils eben fräsen |
| **Parallel** | flache Flächen schlichten |
| **Wasserlinie** | steile Flächen schlichten |
| **Ecken** | eine Bahn genau in Innenkanten und Kehlen, nach dem Schlichten mit Kugelfräser |
| **Kontur** | Außen- und Innenkontur, Ausschneiden mit Haltestegen |
| **Fase** | Kanten brechen |
| **Gravieren** | Text oder DXF-/SVG-Zeichnungen |
| **Laser** | Linien und Flächen mit dem Carvera-Lasermodul |
| **Bohren, Helix, Gewinde** | Bohrungen und metrische Gewinde |

Übliche Reihenfolge: schruppen, Rest, schlichten, zuletzt Fase oder Gravur. Der Knopf **Rohling** fräst einfache Formen
(Rechteck, Vieleck, Zylinder) und Abschnitte ganz ohne 3D-Modell.

### Bedienung

| Aktion | So geht es |
|---|---|
| Ansicht drehen / verschieben | rechte / mittlere Maustaste ziehen |
| Zoomen | Mausrad |
| Ganzes Teil zeigen | Taste F |
| Rückgängig / Wiederholen | Strg+Z / Strg+Y |
| Einstellungen (auch Sprache) | Strg+, |
| Menü zu einer Bearbeitung | Rechtsklick in der Liste |

## Worauf du achten musst

### Grenzen der Prüfung

- **Die Prüfung findet nicht alles.** Auch wenn sie nichts meldet, kann das Programm falsch sein.
- **Spannmittel kennt Frezari beim 3-Achs-Fräsen nicht.** Schraubstock, Pratzen und Schrauben fehlen in der
  Simulation. Achte selbst darauf, dass der Fräser sie nicht trifft.
- **Nach jeder Änderung neu prüfen.** Ein Prüfergebnis gilt nur bis zur nächsten Änderung.
- **Bei 4-Achs** besonders auf Spannmutter, Futter und große Drehungen der A-Achse zwischen zwei Bahnen achten.

### Vor dem Start an der Maschine

- [ ] Stimmt der **Nullpunkt** an der Maschine genau mit dem im Programm überein, auch in Z (Ober- oder Unterseite)?
- [ ] Steckt der **richtige Fräser** drin? Stimmen Durchmesser, Typ und Werkzeugnummer?
- [ ] Ist die **Ausspannlänge** so lang, dass die Spannmutter nicht ins Material fährt?
- [ ] Hat das **Rohteil** die eingetragenen Maße, und ist es fest gespannt?
- [ ] Liegt beim Durchfräsen eine **Opferplatte** unter, damit der Fräser nicht in den Tisch fährt?
- [ ] Passt die **Maschine** in der NC-Ausgabe zu deiner Fräse?
- [ ] Bleiben Teile am Ende gehalten, zum Beispiel durch **Haltestege**?

### Beim ersten Lauf

- **Erst in der Luft testen**, mit Abstand über dem Werkstück.
- **Langsam anfangen:** mit gedrosseltem Vorschub starten und erst erhöhen, wenn alles passt.
- **Dabeibleiben:** Not-Halt erreichbar halten, Schutzbrille tragen, Absaugung an, Maschine nie unbeaufsichtigt lassen.
- **Schnittwerte sind nur Startwerte.** Sie hängen von Material, Fräser und Maschine ab. Klingt es schlecht, stoppen.
- **Laser:** passende Laserschutzbrille tragen, Anleitung des Herstellers beachten. Manche Materialien setzen beim
  Brennen giftige Dämpfe frei.
- **Andere Maschinen als die Carvera Air:** G-Code besonders genau lesen und den Postprozessor anpassen, wenn etwas
  nicht stimmt.

## Bilder

Die Frässtrategien an einem Impeller und einem Turbolader-Verdichterrad. Zu sehen sind nur die Schnittbahnen,
die Werte sind zum Zeigen gewählt und teils gröber als beim echten Fräsen.

### 4-Achs: Turbolader-Verdichterrad

| Adaptiv (Schruppen) | Flanken (Schlichten der Schaufeln) |
|---|---|
| ![Adaptiv 4-Achs am Verdichterrad](assets/galerie/turbo-4achs-adaptiv.png) | ![Flanken 4-Achs am Verdichterrad](assets/galerie/turbo-4achs-flanken.png) |

### 4-Achs: Impeller

| Adaptiv (Schruppen) | Umfang (rund um die Achse) |
|---|---|
| ![Adaptiv 4-Achs am Impeller](assets/galerie/impeller-4achs-adaptiv.png) | ![Umfang 4-Achs am Impeller](assets/galerie/impeller-4achs-umfang.png) |

| Flanken (Schlichten der Schaufeln) | Simulation (Ergebnis im Material) |
|---|---|
| ![Flanken 4-Achs am Impeller](assets/galerie/impeller-4achs-flanken.png) | ![Simulation des Impellers](assets/galerie/impeller-4achs-simulation.png) |

### 3-Achs: Impeller

Nur zum Zeigen der Bahnen: Mit 3 Achsen ließe er sich nicht ganz fräsen, weil der Fräser nicht unter die Schaufeln kommt.

| Adaptiv (Schruppen) | Wasserlinie (steile Flächen) | Parallel (flache Flächen) |
|---|---|---|
| ![Adaptiv 3-Achs](assets/galerie/impeller-3achs-adaptiv.png) | ![Wasserlinie 3-Achs](assets/galerie/impeller-3achs-wasserlinie.png) | ![Parallel 3-Achs](assets/galerie/impeller-3achs-parallel.png) |

## Mitentwickeln

Der Quellcode liegt komplett hier, mit allen Prüfwerkzeugen. Du kannst selbst weiterbauen oder einen KI-Agenten
(Claude Code, Codex, Cursor …) daran arbeiten lassen. Wie Beiträge ablaufen, steht in [CONTRIBUTING.md](CONTRIBUTING.md).
Jeder Pull Request wird auf GitHub automatisch mit `npm test` geprüft.

> **Nur mit starken KI-Modellen:** Lass nur leistungsstarke Agenten daran arbeiten – mindestens **Claude Opus 5.5** oder
> ein gleich starkes bzw. besseres Modell. Schwächere Modelle machen an diesem Programm mehr Fehler als Fortschritt, und
> Fehler im G-Code können Maschinen beschädigen.

| | 🧑 Für Menschen | 🤖 Für KI-Agenten |
|---|---|---|
| **Einstieg** | dieses README | [AGENTS.md](AGENTS.md): Projektkarte, Regeln, Befehle |
| **Funktionen im Detail** | [HANDBUCH.md](HANDBUCH.md) | [HANDBUCH.md](HANDBUCH.md), Abschnitt „Aufbau (für Entwickler)“ |
| **Prüfen und neue Tests** | [tests/README.md](tests/README.md) | Skills [`/frezari-pruefen`](.claude/skills/frezari-pruefen/SKILL.md), [`/frezari-ui-test`](.claude/skills/frezari-ui-test/SKILL.md) |
| **Bisherige Entscheidungen** | [MEMO.md](MEMO.md): Arbeitsprotokoll, neueste Sitzung oben | vor jeder größeren Änderung lesen |

```sh
git clone https://github.com/MSproduktion/Frezari.git
cd Frezari
npm install             # einmalig
npm start               # Programm starten
npm run test:schnell    # prüfen, was deine Änderung betrifft
npm test                # alles prüfen (40–60 min), vor jedem Pull Request
```

Mit Claude Code reicht es, im Ordner `claude` zu starten: [CLAUDE.md](CLAUDE.md) lädt die Regeln aus AGENTS.md, die
Prüf-Skills sind sofort aktiv.

## Fehler melden

Im Programm: **Hilfe (?) → Fehler melden**. Frezari öffnet deinen Browser mit einem vorausgefüllten Formular hier auf
GitHub (Version, System, Maschine, letzte Fehlermeldungen). Du ergänzt die Beschreibung und schickst sie selbst ab, mit
deinem kostenlosen GitHub-Konto. Frezari sendet nichts von allein. Projekt, Modell, G-Code und Ordnerpfade werden nie
mitgeschickt.

- Alle Meldungen: [Issues](https://github.com/MSproduktion/Frezari/issues)
- **Sicherheitslücken nie öffentlich**, sondern vertraulich melden: [SECURITY.md](SECURITY.md)

## Spenden

Frezari ist kostenlos. Wenn es dir hilft und du die Weiterentwicklung unterstützen möchtest, freue ich mich über eine
freiwillige Spende per PayPal:

**[Jetzt mit PayPal spenden](https://www.paypal.com/donate/?business=ms.produktion99%40gmail.com&currency_code=EUR)**
oder direkt an `ms.produktion99@gmail.com`

Eine Spende begründet keinen Anspruch auf Support oder neue Funktionen und ändert nichts an Lizenz und Haftung.

## Lizenz

Copyright (c) 2026 Matwej Schöck. Frezari steht unter der [MIT-Lizenz](LICENSE). Rechtsverbindlich ist nur der
englische Lizenztext, hier eine kurze Erklärung:

| | |
|---|---|
| Nutzen, auch in der Firma | **ja** |
| Verändern und weitergeben, auch verkaufen | **ja** |
| Damit Teile fräsen und die Teile verkaufen | **ja** |
| Bedingung | Copyright-Hinweis und Lizenztext bleiben bei jeder Kopie dabei |
| Gewährleistung, Haftung | **keine** (siehe Haftungsausschluss oben) |

Frezari wurde mit KI erstellt (Claude von Anthropic). Beim Start werden fremde Pakete mit eigenen Lizenzen geladen:
[three.js](https://github.com/mrdoob/three.js) (MIT), [Electron](https://github.com/electron/electron) (MIT) und
[occt-import-js](https://github.com/kovacsv/occt-import-js) (LGPL-2.1).

---

# English version

[Deutsch](#frezari) · **English**

> **AI-generated:** Frezari was programmed with AI (Claude by Anthropic), but based on a lot of feedback and real testing on the machine.

Free CAM program: it turns a 3D model into a milling program (G-code) for 3-axis mills and mills with a rotary axis
(4-axis). Runs on Windows, macOS and Linux, the interface is available in English and German.
Preset for the **Makera Carvera Air**, other machines can be selected.

> [!WARNING]
> **Disclaimer:** Use at your own risk. No liability is accepted and no warranty is given, in particular for damage
> to the machine, tool or workpiece or for personal injury. Software bugs or incorrect settings can cause such damage.
> Every NC program must be checked by the user before it is run on the machine.

> [!CAUTION]
> **4-axis machining is experimental:** The 4-axis functions have not yet been thoroughly tested. Run every 4-axis
> program first with sufficient clearance above the workpiece and at reduced feed. Keep the emergency stop within reach
> at all times.

[Install](#install-and-start) · [First part](#your-first-part-in-7-steps) · [Safety](#what-to-watch-out-for) · [Pictures](#pictures) · [Contributing](#contributing) · [Report a bug](#report-a-bug) · [Donate](#donate) · [License](#license)

## Install and start

Ready-made packages are under **[Releases](https://github.com/MSproduktion/Frezari/releases)**. You don't need to
install anything else.

| System | File |
|---|---|
| 🪟 Windows 10 / 11 (64-bit) | `Frezari-Windows-x64.zip` |
| 🍎 macOS 13 or newer, Apple chip (M1, M2, M3, M4 …) | `Frezari-macOS-Apple-Chip.zip` |
| 🍎 macOS 13 or newer, Intel processor | `Frezari-macOS-Intel.zip` |
| 🐧 Linux (64-bit, x86_64) | `Frezari-Linux-x64.tar.gz` |

The packages are not signed with Microsoft or Apple, so the system asks once on the first start.

### 🪟 Windows

1. Download the zip and extract it (right-click → **Extract All**).
2. Double-click **`Frezari.exe`** in the extracted folder. Keep the folder together.
3. If “Windows protected your PC” appears: **More info** → **Run anyway**.

### 🍎 macOS

1. Which chip does your Mac have? Apple menu (top left) → **About This Mac**: “Chip Apple M…” means Apple chip,
   “Processor … Intel” means Intel.
2. Download the matching zip and extract it (the Mac usually does this by itself).
3. Drag **`Frezari.app`** into the **Applications** folder.
4. On the first start macOS blocks the app (“cannot be opened” or “damaged”) because it is not registered with Apple.
   To allow it once, open **Terminal** (Applications → Utilities), type this line and press Enter:
   ```sh
   xattr -cr /Applications/Frezari.app
   ```
   If it still doesn't start, re-sign it on your Mac:
   ```sh
   codesign --force --deep --sign - /Applications/Frezari.app
   ```

On the Mac, **⌘** works instead of **Ctrl** (⌘Z, ⌘S, ⌘O). On the trackpad, zoom with two fingers and rotate the view
with ⌘ + click and drag.

### 🐧 Linux

1. Download and extract the archive.
2. Double-click **`Frezari starten.sh`** (“Run”) or in a terminal: `cd Frezari && ./"Frezari starten.sh"`

On systems like Ubuntu 24.04 and newer, which don't allow Electron apps their own sandbox, the script starts Frezari
without the Chromium sandbox. Frezari only loads its own files, no web pages.

### Run from source

For anyone who wants to contribute or always have the latest version: install [Node.js](https://nodejs.org) 20 or
newer, get the source (**Code → Download ZIP** at the top, or `git clone`) and start it:

| System | How |
|---|---|
| Windows | double-click `Frezari starten.bat` |
| macOS | in Terminal, change to the folder (type `cd `, drag the folder into the window, Enter), then `sh "Frezari starten.sh"` |
| Linux | double-click `Frezari starten.sh` |

On the first start Frezari downloads its packages from the internet once (a few minutes).

### First start

Frezari asks for the language, then a short tour shows where everything is. You don't need your own file to try it:
**Load sample part**. Settings and cutters are stored in `%APPDATA%\Frezari` on Windows,
`~/Library/Application Support/Frezari` on macOS and `~/.config/Frezari` on Linux.

### New versions

From version 1.1.0 on, Frezari checks for new versions once a day by itself and then shows a notice with
**Download**. Only the request to GitHub is sent, none of your data. To switch it off: Settings → General. To update,
replace the old program folder (or `Frezari.app`) with the new one; projects, cutters and settings are kept.

## Your first part in 7 steps

Hover over a setting and a small window explains what it does.

1. **Load the model:** “Import model”, choose a STEP, STL, OBJ, IGES or DAE (Collada, e.g. from SketchUp) file. Use “Rotate orientation” to put the side
   to be milled on top.
2. **Stock:** enter the real dimensions of your piece of material.
3. **Origin:** the point you probe on the machine. On the Carvera usually *Stock top – front left*.
4. **Cutter:** in the tool library “+ New cutter”, choose type and diameter. “Suggest” calculates spindle speed and
   feed from material and cutter.
5. **Operations:** easiest with “Plan automatically …”. Frezari suggests a sequence and explains every step. The table
   below helps if you want to choose yourself.
6. **Compute and verify:** Compute, “Start simulation”, then “Verify result”. The check reports, for example, rapid
   moves in the material and places where the part would be gouged.
7. **Save:** “NC code …”, choose the machine, save the file. On the Carvera Air, open the `.cnc` file in Carvera
   Controller. Save the project itself as a `.fwk` file.

### Which operation for what?

| Operation | Use |
|---|---|
| **Adaptive** | roughing: remove a lot of material quickly with an even load |
| **3D Pocket** | roughing in rings from the inside out |
| **Rest** | with a smaller cutter, only what the larger one left, e.g. inside corners |
| **Face** | mill the top of the stock flat |
| **Parallel** | finish flat areas |
| **Waterline** | finish steep areas |
| **Corners** | one pass exactly into inside edges and fillets, after finishing with a ball cutter |
| **Contour** | outside and inside contour, cut-out with holding tabs |
| **Chamfer** | break edges |
| **Engrave** | text or DXF/SVG drawings |
| **Laser** | lines and areas with the Carvera laser module |
| **Drill, Helix, Thread** | holes and metric threads |

Usual order: roughing, rest, finishing, chamfer or engraving last. The **Blank** button mills simple shapes
(rectangle, polygon, cylinder) and parting cuts without any 3D model.

### Controls

| Action | How |
|---|---|
| Rotate / pan the view | drag with right / middle mouse button |
| Zoom | mouse wheel |
| Show the whole part | F key |
| Undo / Redo | Ctrl+Z / Ctrl+Y |
| Settings (including language) | Ctrl+, |
| Menu for an operation | right-click in the list |

## What to watch out for

### Limits of the check

- **The check doesn't find everything.** Even if it reports nothing, the program can be wrong.
- **Frezari doesn't know your workholding in 3-axis milling.** Vise, clamps and screws are missing from the
  simulation. Make sure yourself that the cutter doesn't hit them.
- **Check again after every change.** A check result is only valid until the next change.
- **With 4-axis**, pay special attention to the collet nut, the chuck and large A-axis rotations between two passes.

### Before starting on the machine

- [ ] Does the **origin** on the machine match the one in the program exactly, including Z (top or bottom)?
- [ ] Is the **right cutter** in? Do diameter, type and tool number match?
- [ ] Is the **stick-out** long enough that the collet nut doesn't run into the material?
- [ ] Does the **stock** have the entered dimensions, and is it clamped tight?
- [ ] When cutting through, is there a **spoilboard** underneath so the cutter doesn't hit the table?
- [ ] Does the **machine** in the NC output match your mill?
- [ ] Are parts still held at the end, for example by **holding tabs**?

### On the first run

- **Test in the air first**, with clearance above the workpiece.
- **Start slowly:** begin with reduced feed and only increase it when everything is right.
- **Stay with it:** keep the emergency stop within reach, wear safety glasses, turn on extraction, never leave the
  machine unattended.
- **Cutting values are only starting values.** They depend on material, cutter and machine. If it sounds bad, stop.
- **Laser:** wear laser safety glasses that match the laser and follow the manufacturer's instructions. Some materials
  release toxic fumes when burned.
- **Machines other than the Carvera Air:** read the G-code especially carefully and adjust the post processor if
  something is wrong.

## Pictures

The milling strategies on an impeller and a turbocharger compressor wheel are shown in the
[pictures above](#bilder). Only the cutting paths are visible; the values are chosen for display and are partly coarser
than for real milling. The 3-axis impeller only shows the paths: with 3 axes it couldn't be milled completely, because
the cutter can't reach under the blades.

## Contributing

The complete source code is here, with all test tools. You can build on it yourself or let an AI agent (Claude Code,
Codex, Cursor …) work on it. How contributions work is described in [CONTRIBUTING.md](CONTRIBUTING.md). Every pull
request is checked automatically on GitHub with `npm test`.

> **Strong AI models only:** Only let capable agents work on it – at least **Claude Opus 5.5** or an equally strong or
> better model. Weaker models cause more errors than progress in this program, and errors in G-code can damage machines.

Code, comments and the detailed documents are in German; the interface has an English dictionary
(`src/ui/i18n-en.js`).

| | 🧑 For people | 🤖 For AI agents |
|---|---|---|
| **Getting started** | this README | [AGENTS.md](AGENTS.md): project map, rules, commands |
| **Features in detail** | [HANDBUCH.md](HANDBUCH.md) (manual) | [HANDBUCH.md](HANDBUCH.md), section “Aufbau (für Entwickler)” |
| **Testing and new tests** | [tests/README.md](tests/README.md) | skills [`/frezari-pruefen`](.claude/skills/frezari-pruefen/SKILL.md), [`/frezari-ui-test`](.claude/skills/frezari-ui-test/SKILL.md) |
| **Past decisions** | [MEMO.md](MEMO.md): work log, newest session on top | read before every larger change |

```sh
git clone https://github.com/MSproduktion/Frezari.git
cd Frezari
npm install             # once
npm start               # start the program
npm run test:schnell    # test what your change affects
npm test                # test everything (40–60 min), before every pull request
```

With Claude Code, just start `claude` in the folder: [CLAUDE.md](CLAUDE.md) loads the rules from AGENTS.md, and the
test skills are active right away.

## Report a bug

In the program: **Help (?) → Report a bug**. Frezari opens your browser with a pre-filled form here on GitHub
(version, system, machine, recent error messages). You add the description and submit it yourself with your free
GitHub account. Frezari never sends anything by itself. Project, model, G-code and folder paths are never included.

- All reports: [Issues](https://github.com/MSproduktion/Frezari/issues)
- **Never report security vulnerabilities publicly**, report them privately: [SECURITY.md](SECURITY.md)

## Donate

Frezari is free. If it helps you and you'd like to support further development, I'm happy about a voluntary donation
via PayPal:

**[Donate with PayPal](https://www.paypal.com/donate/?business=ms.produktion99%40gmail.com&currency_code=EUR)**
or directly to `ms.produktion99@gmail.com`

A donation does not entitle you to support or new features and changes nothing about the license or liability.

## License

Copyright (c) 2026 Matwej Schöck. Frezari is licensed under the [MIT License](LICENSE). Only the license text is
legally binding; here is a short summary:

| | |
|---|---|
| Use, including in a company | **yes** |
| Modify and distribute, including selling | **yes** |
| Mill parts with it and sell the parts | **yes** |
| Condition | the copyright notice and license text stay with every copy |
| Warranty, liability | **none** (see disclaimer above) |

Frezari was created with AI (Claude by Anthropic). On start, third-party packages with their own licenses are loaded:
[three.js](https://github.com/mrdoob/three.js) (MIT), [Electron](https://github.com/electron/electron) (MIT) and
[occt-import-js](https://github.com/kovacsv/occt-import-js) (LGPL-2.1).
