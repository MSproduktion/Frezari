**Deutsch** · [English](#english)

**Testversion.** Kostenloses CAM für 3- und 4-Achs-Fräsen, voreingestellt für die Makera Carvera Air.

| System | Herunterladen (anklicken) |
|---|---|
| 🪟 Windows 10 / 11 (64 Bit) | ⬇️ [Frezari-Windows-x64.zip](https://github.com/MSproduktion/Frezari/releases/download/v{V}/Frezari-Windows-x64.zip) |
| 🍎 macOS 13+, Apple-Chip (M1, M2, M3, M4 …) | ⬇️ [Frezari-macOS-Apple-Chip.zip](https://github.com/MSproduktion/Frezari/releases/download/v{V}/Frezari-macOS-Apple-Chip.zip) |
| 🍎 macOS 13+, Intel-Prozessor | ⬇️ [Frezari-macOS-Intel.zip](https://github.com/MSproduktion/Frezari/releases/download/v{V}/Frezari-macOS-Intel.zip) |
| 🐧 Linux (64 Bit, x86_64) | ⬇️ [Frezari-Linux-x64.tar.gz](https://github.com/MSproduktion/Frezari/releases/download/v{V}/Frezari-Linux-x64.tar.gz) |

Die Dateien stehen auch ganz unten unter **Assets**.

### Neu in 1.2.5

- **Bohrungen nicht mehr zu groß:** Ist eine Bohrung oben enger als unten (z. B. Senkung von der Unterseite), fräst
  Frezari sie nicht mehr von oben. Vorher hat „Bohrung fräsen (Helix)“ dabei die enge Stelle aufgeweitet. Solche
  Bohrungen werden jetzt übersprungen, mit Hinweis (auch bei Bohren und Gewinde). Sie gehören in die zweite
  Aufspannung.
- **Speichern auf den USB-Stick:** Das Programm friert beim Speichern auf langsame Laufwerke nicht mehr ein. Unter Linux
  konnte es sich dabei sogar beenden.
- **Mehrere Teile:** Die gedrehten Teile lassen sich gegenüber den anderen verschieben, damit z. B. ein dünner Fräser
  zwischen die Teile passt.
- **Schnittwert-Preset in der Operation:** Holz, Aluminium, Stahl … direkt im Reiter „Werkzeug“ wählen. Geänderte
  Drehzahl und Vorschübe lassen sich mit einem Klick im Preset speichern.
- **Schruppen aus:** Ist „Schruppen“ ausgeschaltet, zeigt die Operation einen Hinweis mit Knopf zum Einschalten. Neue
  Operationen übernehmen „Schruppen aus“ nicht mehr aus den gemerkten Einstellungen.
- **Adaptiv und Restmaterial:** In kleinen geschlossenen Taschen mit kleinem Fräser nur noch eine Helix je Ebene statt
  vieler (weniger Eintauchen, kürzere Bahnen).
- **Fase:** Leicht abfallende Spitzen werden als waagrechte Kante gefast (vorher unnötige Zusatzbahnen). Standardmäßig
  fährt die Fase nicht mehr in Stellen, die noch nicht bearbeitet sind.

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

### New in 1.2.5

- **Holes no longer too large:** if a hole is narrower at the top than at the bottom (e.g. a counterbore from the
  underside), Frezari no longer mills it from the top. Before, “Helix bore milling” widened the narrow part. Such
  holes are now skipped with a notice (also for drilling and threads). They belong in the second setup.
- **Saving to a USB stick:** the program no longer freezes while saving to slow drives. On Linux it could even close.
- **Multiple parts:** the rotated parts can be shifted against the others, so that e.g. a thin cutter fits between
  the parts.
- **Cutting data preset in the operation:** choose wood, aluminium, steel … right in the “Tool” tab. Changed spindle
  speed and feeds can be saved to the preset with one click.
- **Roughing off:** if “Roughing” is switched off, the operation shows a notice with a button to switch it on. New
  operations no longer take over “roughing off” from the remembered settings.
- **Adaptive and rest machining:** in small closed pockets with a small cutter only one helix per level instead of
  many (less plunging, shorter toolpaths).
- **Chamfer:** slightly sloping tips are chamfered as a horizontal edge (before: needless extra passes). By default the
  chamfer no longer moves into areas that have not been machined yet.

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
