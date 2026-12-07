**Deutsch** · [English](#english)

**Testversion.** Kostenloses CAM für 3- und 4-Achs-Fräsen, voreingestellt für die Makera Carvera Air.

| System | Herunterladen (anklicken) |
|---|---|
| 🪟 Windows 10 / 11 (64 Bit) | ⬇️ [Frezari-Windows-x64.zip](https://github.com/MSproduktion/Frezari/releases/download/v{V}/Frezari-Windows-x64.zip) |
| 🍎 macOS 13+, Apple-Chip (M1, M2, M3, M4 …) | ⬇️ [Frezari-macOS-Apple-Chip.zip](https://github.com/MSproduktion/Frezari/releases/download/v{V}/Frezari-macOS-Apple-Chip.zip) |
| 🍎 macOS 13+, Intel-Prozessor | ⬇️ [Frezari-macOS-Intel.zip](https://github.com/MSproduktion/Frezari/releases/download/v{V}/Frezari-macOS-Intel.zip) |
| 🐧 Linux (64 Bit, x86_64) | ⬇️ [Frezari-Linux-x64.tar.gz](https://github.com/MSproduktion/Frezari/releases/download/v{V}/Frezari-Linux-x64.tar.gz) |

Die Dateien stehen auch ganz unten unter **Assets**.

### Neu in 1.2.0

- **3+1 schneller:** Die 4-Achs-Rohteilberechnung nutzt jetzt alle Prozessorkerne. Die Bahnen sind dabei genau
  dieselben wie vorher.
- **4-Achs-Simulation zeigt genau, was gefräst wurde:** auch Hohlräume und Hinterschnitte, genauer Eingriff für
  Kugel- und V-Fräser. Das Bild baut sich schneller auf.
- **Innen fräsen in drei Stufen:** „nur Taschen“, „Taschen mit engen Ausläufern“ oder „alles innerhalb des Randes“.
- **Mehrere Taschen in einer Aufnahme:** mehrere gleiche Taschen in X und Y in einem Opferblock; jedes Teil lässt
  sich einzeln an- und ausschalten. Die Aufnahme berücksichtigt die gerundeten Innenecken des Teils, das gewendete Teil
  wird halb durchsichtig in der Tasche gezeigt.
- **Modell skalieren:** X, Y und Z einzeln oder alle gleich.
- **Problem melden:** Fehler, Idee oder Frage mit Systemangaben, Bildschirmfoto und Projektkopie (du wählst, was
  dabei ist). Nach einem Absturz fragt Frezari beim nächsten Start, ob du ihn melden willst.
- **Werkzeugübersicht vor dem NC-Code:** welche Fräser in welcher Reihenfolge; Klartext vor jedem Werkzeugwechsel.
- **Bessere Bahnen:** Restmaterial nur dort, wo wirklich Rest steht, Bereich für Bereich (weniger Eilgang, kürzere
  Laufzeit). Schlichten verwirft keine Wandstücke neben Innenecken mehr. Adaptiv ohne Zickzack-Rampen durch schon
  Geräumtes. 3D-Tasche ohne leere Runden, Laser-Füllen Form für Form, Gravieren (V-Carve) mit weniger Schichten.
  Ecken: Der Schaft berührt das Rohteil nicht mehr. Fase: kein Eilgang ins Rohteil.
- **Verständlicher:** Anleitung, Höhen-Ebenen und 4-Achs-Adaptiv besser erklärt.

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

### New in 1.2.0

- **Faster 3+1:** the 4-axis stock calculation now uses all processor cores. The toolpaths stay exactly the same.
- **4-axis simulation shows exactly what was milled:** including cavities and undercuts, exact engagement for ball
  and V cutters. The view builds faster.
- **Machine inside in three levels:** “pockets only”, “pockets with narrow spurs” or “everything inside the edge”.
- **Multiple pockets in one fixture:** several identical pockets in X and Y in one sacrificial block; each part can
  be switched on and off. The fixture allows for the part's rounded inside corners, and the flipped part is shown
  semi-transparent in the pocket.
- **Scale model:** X, Y and Z separately or all equal.
- **Report a problem:** bug, idea or question with system info, screenshot and a project copy (you choose what is
  included). After a crash, Frezari asks at the next start whether you want to report it.
- **Tool overview before the NC code:** which cutters in which order; plain text before every tool change.
- **Better toolpaths:** rest machining only where real rest material is, area by area (less rapid travel, shorter
  run time). Finishing no longer drops wall pieces next to inside corners. Adaptive without zigzag ramps through
  cleared areas. 3D pocket without empty passes, laser fill shape by shape, engraving (V-carve) with fewer layers.
  Corners: the shank no longer touches the stock. Chamfer: no rapid into the stock.
- **Easier to understand:** guide, height levels and 4-axis adaptive explained better.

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
