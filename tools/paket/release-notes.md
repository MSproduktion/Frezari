**Deutsch** · [English](#english)

**Testversion.** Kostenloses CAM für 3- und 4-Achs-Fräsen, voreingestellt für die Makera Carvera Air.

| System | Herunterladen (anklicken) |
|---|---|
| 🪟 Windows 10 / 11 (64 Bit) | ⬇️ [Frezari-Windows-x64.zip](https://github.com/MSproduktion/Frezari/releases/download/v{V}/Frezari-Windows-x64.zip) |
| 🍎 macOS 13+, Apple-Chip (M1, M2, M3, M4 …) | ⬇️ [Frezari-macOS-Apple-Chip.zip](https://github.com/MSproduktion/Frezari/releases/download/v{V}/Frezari-macOS-Apple-Chip.zip) |
| 🍎 macOS 13+, Intel-Prozessor | ⬇️ [Frezari-macOS-Intel.zip](https://github.com/MSproduktion/Frezari/releases/download/v{V}/Frezari-macOS-Intel.zip) |
| 🐧 Linux (64 Bit, x86_64) | ⬇️ [Frezari-Linux-x64.tar.gz](https://github.com/MSproduktion/Frezari/releases/download/v{V}/Frezari-Linux-x64.tar.gz) |

Die Dateien stehen auch ganz unten unter **Assets**.

### Neu in {V}

- **Automatische Update-Suche:** Frezari sucht ab dieser Version von selbst einmal am Tag nach neuen Versionen und zeigt
  dann einen Hinweis mit Download-Knopf. Gesendet wird nur die Anfrage an GitHub. Abschaltbar unter
  Einstellungen → Allgemein. Wer 1.0.0 hat, muss dieses eine Mal noch selbst herunterladen.
- **Collada (.dae), z. B. aus SketchUp:** Frezari öffnet jetzt auch Collada-Dateien. Zoll werden in mm umgerechnet,
  Bauteile und Gruppen landen an ihrer Stelle, doppelte Flächen werden weggelassen.
- **Mehrere Teile in einem Rohteil:** nur das 3D-Modell kopieren, mit den Pfeilen im Bild in X und Y herausziehen,
  „Gleichmäßig verteilen“, „Rohteil füllen“. Der Abstand richtet sich nach dem echten Umriss der Teile. Auf Wunsch wird
  jedes zweite Teil um 180° gedreht, damit die Teile enger zusammenpassen.
- **Ohne 3D-Grafik:** Lässt sich die 3D-Grafik nicht einschalten (Grafiktreiber, virtuelle Maschine), zeigt Frezari eine
  klare Meldung statt eines leeren Fensters.
- **Kontur übersichtlicher:** Haken für außen und innen, Bohrungen lassen sich ignorieren.
- **Adaptiv und 3D-Tasche „nur innen“:** keine Bearbeitung mehr außen über Gruben im Raster.
- **„Fehler melden“** in der Hilfe öffnet eine vorbereitete Meldung auf GitHub im Browser.
- **Schutz gegen fremde Dateien:** Projekte und Modelle aus fremder Hand können keine Dateien lesen oder Programme starten.
- **Pakete:** Jedes Paket wurde auf einem echten Rechner mit seinem System gebaut und dort geprüft (Windows, macOS
  Apple-Chip, macOS Intel, Linux): Programm startet, rechnet ein Beispielteil, findet Updates. Das Mac-Paket ist jetzt
  mit Apples eigenem Werkzeug unterschrieben (ad hoc, nicht bei Apple angemeldet).

**Erster Start:** Frezari fragt nach der Sprache (Deutsch / English), danach folgt ein kurzer Rundgang.
Die Pakete sind nicht bei Microsoft bzw. Apple angemeldet, das System fragt deshalb einmal nach:
- Windows: „Weitere Informationen“ → „Trotzdem ausführen“.
- macOS: im Terminal `xattr -cr /Applications/Frezari.app` eingeben (startet es dann noch nicht: zusätzlich `codesign --force --deep --sign - /Applications/Frezari.app`).
- Linux: „Frezari starten.sh“ ausführen.

Genaue Schritte stehen im [README](https://github.com/MSproduktion/Frezari#installieren-und-starten) und in
`LIESMICH.txt` in jedem Paket. Projekte, Fräser und Einstellungen bleiben beim Ersetzen des Programmordners erhalten.

Im Alltag erprobt ist nur die Makera Carvera Air; die anderen Steuerungen (GRBL, LinuxCNC, Mach3/4, Fanuc, Haas,
Sinumerik, Heidenhain) sind nur nach deren Regeln geprüft, nicht an echten Maschinen. Rückmeldungen sind willkommen.

> [!WARNING]
> **Haftungsausschluss:** Die Nutzung erfolgt auf eigenes Risiko. Es wird keine Haftung und keine Gewährleistung
> übernommen. Jedes NC-Programm ist vor dem Start an der Maschine eigenverantwortlich zu prüfen.

> [!CAUTION]
> **4-Achs-Bearbeitung im Teststadium:** Die 4-Achs-Funktionen sind noch nicht umfassend erprobt. Jedes 4-Achs-Programm
> zunächst mit ausreichendem Sicherheitsabstand über dem Werkstück und mit reduziertem Vorschub testen. Den Not-Halt
> dabei stets in Reichweite halten.

---

## English

**Test version.** Free CAM for 3- and 4-axis milling, preset for the Makera Carvera Air.

| System | Download (click) |
|---|---|
| 🪟 Windows 10 / 11 (64-bit) | ⬇️ [Frezari-Windows-x64.zip](https://github.com/MSproduktion/Frezari/releases/download/v{V}/Frezari-Windows-x64.zip) |
| 🍎 macOS 13+, Apple chip (M1, M2, M3, M4 …) | ⬇️ [Frezari-macOS-Apple-Chip.zip](https://github.com/MSproduktion/Frezari/releases/download/v{V}/Frezari-macOS-Apple-Chip.zip) |
| 🍎 macOS 13+, Intel processor | ⬇️ [Frezari-macOS-Intel.zip](https://github.com/MSproduktion/Frezari/releases/download/v{V}/Frezari-macOS-Intel.zip) |
| 🐧 Linux (64-bit, x86_64) | ⬇️ [Frezari-Linux-x64.tar.gz](https://github.com/MSproduktion/Frezari/releases/download/v{V}/Frezari-Linux-x64.tar.gz) |

The files are also listed at the very bottom under **Assets**.

### New in {V}

- **Automatic update check:** from this version on, Frezari checks for new versions once a day by itself and then shows
  a notice with a download button. Only the request to GitHub is sent. Can be switched off under Settings → General.
  If you have 1.0.0, you need to download this version yourself one last time.
- **Collada (.dae), e.g. from SketchUp:** Frezari now also opens Collada files. Inches are converted to mm, components
  and groups end up in their place, duplicate faces are dropped.
- **Several parts in one stock:** copy only the 3D model, drag the copies out along X and Y with the arrows in the view,
  “Spread evenly”, “Fill stock”. The spacing follows the real outline of the parts. Optionally every second part is
  rotated by 180° so the parts nest more tightly.
- **Without 3D graphics:** if 3D graphics cannot be enabled (graphics driver, virtual machine), Frezari shows a clear
  message instead of an empty window.
- **Clearer contour settings:** checkboxes for outside and inside, holes can be ignored.
- **Adaptive and 3D pocket “inside only”:** no more machining outside over pits in the grid.
- **“Report a problem”** in Help opens a prepared report on GitHub in the browser.
- **Protection against foreign files:** projects and models from others cannot read files or start programs.
- **Packages:** every package was built and checked on a real machine running its system (Windows, macOS Apple chip,
  macOS Intel, Linux): the program starts, computes a sample part and finds updates. The Mac package is now signed with
  Apple's own tool (ad hoc, not registered with Apple).

**First start:** Frezari asks for the language (Deutsch / English), then a short tour follows.
The packages are not registered with Microsoft or Apple, so the system asks once:
- Windows: “More info” → “Run anyway”.
- macOS: type `xattr -cr /Applications/Frezari.app` in Terminal (if it still doesn't start, also `codesign --force --deep --sign - /Applications/Frezari.app`).
- Linux: run “Frezari starten.sh”.

Detailed steps are in the [README](https://github.com/MSproduktion/Frezari#install-and-start) and in `LIESMICH.txt`
in every package. Projects, cutters and settings are kept when you replace the program folder.

Only the Makera Carvera Air is proven in everyday use; the other controllers (GRBL, LinuxCNC, Mach3/4, Fanuc, Haas,
Sinumerik, Heidenhain) are only checked against their rules, not on real machines. Feedback is welcome.

> [!WARNING]
> **Disclaimer:** Use at your own risk. No liability is accepted and no warranty is given. Every NC program must be checked by the user before it is run on the machine.

> [!CAUTION]
> **4-axis machining is experimental:** The 4-axis functions have not yet been thoroughly tested. Run every 4-axis
> program first with sufficient clearance above the workpiece and at reduced feed. Keep the emergency stop within reach
> at all times.
