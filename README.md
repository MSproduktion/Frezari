# Frezari

Kostenloses CAM-Programm: Es macht aus einem 3D-Modell ein Fräsprogramm (G-Code) für 3-Achs-Fräsen und Fräsen mit
Drehachse. Läuft auf Linux, Windows und macOS. Voreingestellt für die **Makera Carvera Air**, weitere Maschinen sind
wählbar. Die Oberfläche gibt es auf Deutsch und Englisch.

![Frezari mit berechneten Fräsbahnen](assets/screenshot.png)

> [!WARNING]
> **Nutzung auf eigene Gefahr. Ich übernehme keine Haftung und keine Gewährleistung**, soweit das Gesetz es erlaubt,
> auch nicht für Schäden an Maschine, Fräser, Werkstück oder für Verletzungen. Fehler im Programm oder falsche
> Einstellungen können genau das verursachen. Prüfe jedes Programm selbst, bevor du es an der Maschine startest.

> [!CAUTION]
> **Die 4-Achs-Bearbeitung ist noch nicht gründlich getestet.** Pass hier besonders auf: Lass jedes
> 4-Achs-Programm zuerst mit Abstand in der Luft laufen, fahre langsam und halte die Hand am Not-Halt.

*English: Frezari is a free CAM program for 3- and 4-axis milling. You can switch the interface to English under
Settings. Use at your own risk: the author accepts no liability. **4-axis machining has not yet been thoroughly tested –
be extra careful.** See [License](#lizenz).*

[Installieren](#installieren-und-starten) · [Bilder](#bilder) · [Worauf du achten musst](#worauf-du-achten-musst) · [Mitentwickeln](#mitentwickeln) · [Spenden](#spenden) · [Lizenz](#lizenz)

## Installieren und starten

Fertige Pakete gibt es unter **[Releases](https://github.com/MSproduktion/Frezari/releases)**. Dafür brauchst du nichts
weiter zu installieren.

| System | Datei |
|---|---|
| 🪟 Windows 10 / 11 (64 Bit) | `Frezari-Windows-x64.zip` |
| 🍎 macOS 13 oder neuer, Apple-Chip (M1, M2, M3, M4 …) | `Frezari-macOS-Apple-Chip.zip` |
| 🍎 macOS 13 oder neuer, Intel-Prozessor | `Frezari-macOS-Intel.zip` |
| 🐧 Linux (64 Bit, x86_64) | `Frezari-Linux-x64.tar.gz` |

Die Pakete sind nicht bei Microsoft oder Apple signiert. Darum fragt das System beim ersten Start einmal nach.
Wie du das freigibst, steht unten bei deinem System.

### 🪟 Windows

1. `Frezari-Windows-x64.zip` herunterladen und entpacken (Rechtsklick → **Alle extrahieren**).
2. Im entpackten Ordner **`Frezari.exe`** doppelklicken. Lass den ganzen Ordner zusammen.
3. Erscheint „Der Computer wurde durch Windows geschützt“, klicke auf **Weitere Informationen** und dann auf
   **Trotzdem ausführen**. Das ist nur beim ersten Start nötig.

### 🍎 macOS

1. Welcher Chip steckt in deinem Mac? Das steht im Apple-Menü (Apfel oben links) → **Über diesen Mac**: „Chip Apple M…“ bedeutet
   Apple-Chip, „Prozessor … Intel“ bedeutet Intel.
2. Das passende Zip herunterladen. Meist entpackt der Mac es von selbst, sonst doppelklickst du es.
3. **`Frezari.app`** in den Ordner **Programme** ziehen.
4. Frezari ist nicht bei Apple angemeldet. Deshalb blockiert macOS es beim ersten Start
   („kann nicht geöffnet werden“ oder „beschädigt“). So gibst du es einmalig frei: **Terminal** öffnen
   (Programme → Dienstprogramme), diese Zeile eingeben und Enter drücken:
   ```sh
   xattr -cr /Applications/Frezari.app
   ```
   Sie entfernt die Internet-Sperre. Danach startet Frezari ganz normal. Startet es immer noch nicht, gib zusätzlich
   diese Zeile ein. Sie unterschreibt das Programm auf deinem Mac neu:
   ```sh
   codesign --force --deep --sign - /Applications/Frezari.app
   ```

Auf dem Mac funktioniert statt **Strg** auch die Befehlstaste **⌘** (⌘Z, ⌘S, ⌘O). Auf dem Trackpad zoomst du mit zwei
Fingern, und mit ⌘ + Klicken und Ziehen drehst du die Ansicht.

### 🐧 Linux

1. `Frezari-Linux-x64.tar.gz` herunterladen und entpacken.
2. Im Ordner **`Frezari starten.sh`** doppelklicken („Ausführen“ wählen) oder im Terminal eingeben:
   ```sh
   cd Frezari && ./"Frezari starten.sh"
   ```

Das Startskript erkennt Systeme wie Ubuntu ab 24.04, die Electron-Programmen den eigenen Schutzraum verbieten. Dort
startet es Frezari ohne Chromium-Sandbox. Frezari lädt nur seine eigenen Dateien, keine Webseiten.

### Aus dem Quellcode starten (alle Systeme)

Für alle, die mitentwickeln oder immer den neuesten Stand wollen:

1. [Node.js](https://nodejs.org) installieren (Version 20 oder neuer).
2. Den Quellcode holen: oben auf dieser Seite **Code → Download ZIP** und entpacken, oder
   `git clone https://github.com/MSproduktion/Frezari.git`.
3. Starten:

| System | So geht es |
|---|---|
| Windows | `Frezari starten.bat` doppelklicken |
| macOS | Terminal öffnen, in den Ordner wechseln (`cd ` tippen, Ordner ins Fenster ziehen, Enter), dann `sh "Frezari starten.sh"` |
| Linux | `Frezari starten.sh` doppelklicken oder im Ordner `sh "Frezari starten.sh"` |

Beim ersten Start lädt Frezari einmalig seine Pakete aus dem Internet. Das dauert ein paar Minuten.

Die Einstellungen und Fräser liegen unter Windows in `%APPDATA%\Frezari`, unter macOS in
`~/Library/Application Support/Frezari` und unter Linux in `~/.config/Frezari`.

Beim allerersten Start fragt Frezari zuerst nach der Sprache (Deutsch oder English). Danach zeigt ein kurzer Rundgang,
wo was ist.

**Zum Ausprobieren:** Das Beispielteil („Beispielteil laden“) braucht keine eigene Datei.

## Dein erstes Teil in 7 Schritten

Zeigst du mit der Maus auf eine Einstellung, erklärt ein kleines Fenster, was sie bewirkt.

1. **Modell laden:** „Modell importieren“ und eine STEP-, STL-, OBJ- oder IGES-Datei wählen. Mit „Ausrichtung drehen“
   die Seite nach oben legen, die gefräst werden soll.
2. **Rohteil festlegen:** Maße so eintragen, wie dein Materialstück wirklich ist.
3. **Nullpunkt wählen:** Das ist der Punkt, den du später an der Maschine antastest. Bei der Carvera ist das meist
   *Rohteil oben, vorne links*.
4. **Fräser anlegen:** In der Fräser-Bibliothek „+ Neuer Fräser“, Typ anklicken, Durchmesser eintragen. „Vorschlagen“
   berechnet Drehzahl und Vorschub aus Werkstoff und Fräser.
5. **Bearbeitungen anlegen:** Am einfachsten mit „Automatisch planen …“. Frezari schlägt dann eine passende Folge vor
   und begründet jeden Schritt. Die Tabelle unten hilft, wenn du selbst wählen willst.
6. **Berechnen und prüfen:** Berechnen, „Simulation starten“ und danach „Ergebnis prüfen“. Die Prüfung meldet zum
   Beispiel Eilgänge im Material und Stellen, an denen das Bauteil verletzt würde.
7. **Speichern:** „NC-Code …“, Maschine wählen, Datei speichern. Bei der Carvera Air öffnest du die `.cnc`-Datei im
   Carvera Controller.

Das Projekt selbst speicherst du als `.fwk`-Datei. So kannst du später daran weiterarbeiten.

### Welche Bearbeitung wofür?

| Bearbeitung | Wofür |
|---|---|
| **Adaptiv** | Schruppen: viel Material schnell und mit gleichmäßiger Last entfernen |
| **3D-Tasche** | Schruppen in Ringen von innen nach außen |
| **Rest** | mit kleinerem Fräser nur das fräsen, was der größere stehen ließ, zum Beispiel Innenecken |
| **Planen** | Oberseite des Rohteils eben fräsen |
| **Parallel** | flache Flächen schlichten |
| **Wasserlinie** | steile Flächen schlichten |
| **Ecken** | eine Bahn genau in Innenkanten und Kehlen, nach dem Schlichten mit Kugelfräser |
| **Kontur** | Außen- und Innenkontur, Ausschneiden mit Haltestegen |
| **Fase** | Kanten brechen |
| **Gravieren** | Text oder DXF-/SVG-Zeichnungen |
| **Laser** | Linien und Flächen mit dem Carvera-Lasermodul |
| **Bohren, Helix, Gewinde** | Bohrungen und metrische Gewinde |

Die übliche Reihenfolge ist: erst schruppen, dann Rest, dann schlichten, zuletzt Fase oder Gravur.

Der Knopf **Rohling** fräst einfache Formen wie Rechteck, Vieleck oder Zylinder sowie Abschnitte ganz ohne 3D-Modell.

### Bedienung

| Aktion | So geht es |
|---|---|
| Ansicht drehen | rechte Maustaste ziehen |
| Ansicht verschieben | mittlere Maustaste ziehen |
| Zoomen | Mausrad |
| Ganzes Teil zeigen | Taste F |
| Rückgängig / Wiederholen | Strg+Z / Strg+Y |
| Einstellungen | Strg+, (dort auch die Sprache) |
| Menü zu einer Bearbeitung | Rechtsklick in der Liste |

## Worauf du achten musst

### Grenzen der Prüfung

- **Die Prüfung findet nicht alles.** Auch wenn sie nichts meldet, kann das Programm falsch sein.
- **Spannmittel kennt Frezari beim 3-Achs-Fräsen nicht.** Schraubstock, Pratzen und Schrauben tauchen in der Simulation
  nicht auf. Achte selbst darauf, dass der Fräser sie nicht trifft.
- **Nach jeder Änderung neu prüfen.** Ein Prüfergebnis gilt nur bis zur nächsten Änderung.
- **4-Achs ist noch nicht gründlich getestet.** Verlass dich dort nicht auf die Prüfung. Achte besonders auf die
  Spannmutter, das Futter und auf große Drehungen der A-Achse zwischen zwei Bahnen.

### Vor dem Start an der Maschine

- [ ] Stimmt der **Nullpunkt** an der Maschine genau mit dem im Programm überein, auch in Z (Ober- oder Unterseite)?
- [ ] Steckt der **richtige Fräser** an der richtigen Stelle? Stimmen Durchmesser, Typ und Werkzeugnummer?
- [ ] Stimmt die **Ausspannlänge**? Sie muss so lang sein, dass die Spannmutter nicht ins Material fährt.
- [ ] Hat das **Rohteil** die eingetragenen Maße, und ist es fest gespannt?
- [ ] Hast du beim Durchfräsen eine **Opferplatte** untergelegt, damit der Fräser nicht in den Tisch fährt?
- [ ] Passt die **Maschine** in der NC-Ausgabe zu deiner Fräse?
- [ ] Bleiben Teile am Ende gehalten, zum Beispiel durch **Haltestege**, statt sich loszureißen?

### Beim ersten Lauf

- **Erst in der Luft testen:** Lass ein neues Programm zuerst mit Abstand über dem Werkstück laufen.
- **Langsam anfangen:** Starte mit gedrosseltem Vorschub und erhöhe erst, wenn alles passt.
- **Hand am Stopp:** Bleib bei der Maschine und halte den Not-Halt erreichbar.
- **Schutz:** Trage eine Schutzbrille, sorge für Absaugung und lass die Maschine nie unbeaufsichtigt laufen.
- **Schnittwerte sind nur Startwerte:** Richtige Werte hängen von Material, Fräser und Maschine ab. Klingt es schlecht,
  stoppe und ändere die Werte.
- **Laser:** Trage die zum Laser passende Schutzbrille und beachte die Anleitung des Herstellers. Manche Materialien
  setzen beim Brennen giftige Dämpfe frei.
- **Andere Maschinen als die Carvera Air:** Lies den G-Code besonders genau und passe den Postprozessor an, wenn etwas
  nicht stimmt.

## Bilder

So sehen die Frässtrategien an zwei Beispielen aus, einem Impeller und einem Turbolader-Verdichterrad. Zu sehen sind nur
die Schnittbahnen, Eilgänge und Verbindungen sind ausgeblendet. Die Werte sind zum Zeigen gewählt, teils gröber als beim
echten Fräsen.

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

Der Impeller zeigt hier nur die Bahnen. Mit 3 Achsen ließe er sich nicht vollständig fräsen, weil der Fräser nicht unter
die Schaufeln kommt.

| Adaptiv (Schruppen) | Wasserlinie (steile Flächen) | Parallel (flache Flächen) |
|---|---|---|
| ![Adaptiv 3-Achs](assets/galerie/impeller-3achs-adaptiv.png) | ![Wasserlinie 3-Achs](assets/galerie/impeller-3achs-wasserlinie.png) | ![Parallel 3-Achs](assets/galerie/impeller-3achs-parallel.png) |

## Mitentwickeln

Der Quellcode liegt komplett hier, mit allen Prüfwerkzeugen. Du kannst selbst weiterbauen oder einen KI-Agenten
(Claude Code, Codex, Cursor …) daran arbeiten lassen. Die Unterlagen sind nach Leser getrennt:

| | 🧑 Für Menschen | 🤖 Für KI-Agenten |
|---|---|---|
| **Einstieg** | dieses README | [AGENTS.md](AGENTS.md): Projektkarte, Regeln, Befehle |
| **Funktionen im Detail** | [HANDBUCH.md](HANDBUCH.md) | [HANDBUCH.md](HANDBUCH.md), Abschnitt „Aufbau (für Entwickler)“ |
| **Prüfen** | [tests/README.md](tests/README.md): was geprüft wird und wie du es startest | Skill [`/frezari-pruefen`](.claude/skills/frezari-pruefen/SKILL.md) |
| **Neue Tests** | [tests/README.md](tests/README.md) | Skill [`/frezari-ui-test`](.claude/skills/frezari-ui-test/SKILL.md) |
| **Claude Code** | | [CLAUDE.md](CLAUDE.md) lädt AGENTS.md automatisch |
| **Bisherige Entscheidungen** | [MEMO.md](MEMO.md): Arbeitsprotokoll, neueste Sitzung oben | [MEMO.md](MEMO.md) vor jeder größeren Änderung lesen |

**So geht es los:**

```sh
git clone https://github.com/MSproduktion/Frezari.git
cd Frezari
npm install             # einmalig
npm start               # Programm starten
npm run test:schnell    # prüfen, was deine Änderung betrifft
npm test                # alles prüfen (40–60 min), vor jedem Pull Request
```

Mit Claude Code reicht es, im Ordner `claude` zu starten. Die Regeln aus AGENTS.md und die Prüf-Skills sind dann
sofort aktiv.

## Spenden

Frezari ist kostenlos. Wenn es dir hilft und du die Weiterentwicklung unterstützen möchtest, freue ich mich über eine
freiwillige Spende per PayPal:

**[Jetzt mit PayPal spenden](https://www.paypal.com/donate/?business=ms.produktion99%40gmail.com&currency_code=EUR)**
oder direkt an `ms.produktion99@gmail.com`

Eine Spende ist freiwillig. Sie begründet keinen Anspruch auf Support oder neue Funktionen und ändert nichts an der
Lizenz und am Haftungsausschluss.

## Lizenz

Copyright (c) 2026 Matwej Schöck. Frezari steht unter der [MIT-Lizenz](LICENSE). Rechtsverbindlich ist nur der
englische Lizenztext, das hier ist eine kurze Erklärung:

| | |
|---|---|
| Nutzen, auch in der Firma | **ja** |
| Verändern und weitergeben, auch verkaufen | **ja** |
| Damit Teile fräsen und die Teile verkaufen | **ja** |
| Bedingung | Copyright-Hinweis und Lizenztext bleiben bei jeder Kopie dabei |
| Gewährleistung, Haftung | **keine** |

**Haftungsausschluss:** Frezari wird ohne jede Gewährleistung bereitgestellt. Ich hafte nicht für Schäden, die durch
die Nutzung entstehen, weder an Maschinen, Werkzeugen und Werkstücken noch an Personen, soweit das Gesetz das zulässt.
Du bist selbst dafür verantwortlich, jedes NC-Programm vor dem Start zu prüfen.

Frezari wurde mit KI erstellt (Claude von Anthropic).

Beim Start werden fremde Pakete mit eigenen Lizenzen geladen: [three.js](https://github.com/mrdoob/three.js) (MIT),
[Electron](https://github.com/electron/electron) (MIT) und
[occt-import-js](https://github.com/kovacsv/occt-import-js) (LGPL-2.1). Für sie gilt ihre jeweils eigene Lizenz.
