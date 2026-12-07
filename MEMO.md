# Frezari (früher Frezara, SimpleD-CAM, OpenCam, Fräswerk) – Memo (Arbeitsprotokoll mit Claude)

Kurz: was gemacht wurde, was offen ist, was vielleicht nicht stimmt. Neueste Sitzung oben.

---

## 07.12.2026 – Version 1.2.5 (Release)

- Änderungen seit 1.2.0 (6 Commits ac645b5 … 3784325) nach vollem `npm test` (2489 OK, alle bestanden) hochgeladen.
- Neuigkeiten in `tools/paket/release-notes.md` neu geschrieben (Neu in / New in 1.2.5), dem Nutzer gezeigt, „ok“.
- package.json 1.2.5, Release über `release.yml` (veroeffentlichen) gestartet.

---

## 06.12.2026 – Helix-Bohrung macht Löcher zu groß (Nutzermeldung, Projekt 1404-Holzarm)

- Ursache: 32 der gewählten Bohrungen (Ø4,5, z 0–4) sind Senkungen **von unten**; darüber (z 4–7) ist die Bohrung enger.
  Nachgewiesen am Netz (Strahl bei r = 2,03 < 2,25: Modell von z 4 bis 7). Die Helix fuhr von oben mit Ø4,5 durch die
  enge Stelle und weitete sie auf. Andere Bohrungen (Ø2,4 / Ø2 / Ø4 / Ø1,5) waren richtig (Bahn genau Ø).
- Lösung: `holeUnderModel(ctx, hh, r)` in `src/core/ops2.js` – Modellhöhe (Zellmitten) im Kreis r − 0,75 Zellen höher als
  Bohrungsoberkante + 0,05 → Bohrung übersprungen, Hinweis „N× Bohrung ØX liegt unter Material … Aufspannung 2“.
  Gilt für Helix (r = Außenkante des Schlichtkreises), Bohren (r = Bohrer bzw. Anbohr-Ø) und Innengewinde (r = Bohrung).
  Normale Durchgangs- und Sacklöcher: im Kreis nur Luft/Grund → nicht betroffen.
- Projekt (Kopie, Original unverändert): 32× Ø4,5 übersprungen, alles andere gefräst, „Ergebnis prüfen“ 0 Verletzungen.
- Test: `tests/newops.js` (Helix und Bohren mit erfundener Bohrung unter Material, Ø5 durch und Ø6,8 Sackloch bleiben).
- Offen: Gewinde-Fall ohne eigenen Test. Für das Projekt: Senkungen Ø4,5 in Aufspannung 2 (von unten) fräsen.
- Hochladen auf GitHub auf Wunsch des Nutzers vorerst abgebrochen (volles `npm test` gestoppt).

---

## 06.12.2026 – Frezari „stürzt ab“ beim Speichern auf den USB-Stick (Nutzermeldung)

- Systemprotokoll: seit 01.12. fünfmal endete Frezari 1,5–3,5 s nachdem ein Dateidialog (xdg-desktop-portal-cosmic)
  schloss (01.12. 00:26, 05.12. 14:04, 06.12. 17:39, 18:00:31, 18:00:44). apport.log: **kein** Signal (kein
  Segfault/Abort) → Programm wurde beendet, nicht abgestürzt. Kein Crashpad-Bericht (crashReporter aus).
- Messung am echten Stick (ESD-USB, vfat mit `flush`): `writeFileSync` im Hauptprozess blockiert ihn 2,6 MB ≈ 0,56 s,
  26 MB ≈ 4,3 s. Unter Wayland liest der blockierte Hauptprozess keine Nachrichten; läuft der Puffer voll (Mausbewegung),
  trennt der Compositor den Client und Chromium beendet sich – bekanntes Wayland-Verhalten (KDE-Bug 392376, Lutris/
  Gaming-Mäuse, Firefox „Lost connection to Wayland compositor“). Nicht direkt bewiesen (cosmic-comp protokolliert
  das Trennen nicht), passt aber zu allem: nur manchmal, nach dem Dialog, kein Signal, langsamer Stick.
- Behoben: `fw:save`, `fw:writeFile` und `readFileObj` (Öffnen) über `fs.promises` – danach blockiert der Hauptprozess
  beim selben Schreiben höchstens 21 ms (2,6 MB) bzw. 135 ms (26 MB, IPC-Kopie).
- Test: `tests/usb.js` prüft, dass diese drei nicht blockierend arbeiten. ui-usb, ui-fehler-melden (mit
  FW_TEST_STRICT), ui-knoepfe bestanden. Testdateien auf dem Stick wieder gelöscht.
- Falls es trotzdem wieder passiert: Frezari aus dem Terminal starten (`… electron ~/Fraeswerk 2> ~/frezari.log`) –
  Chromium schreibt dann den Grund („Wayland …“) ins Protokoll.

## 06.12.2026 – Adaptiv fräste nur eine Kontur: „Schruppen aus“ war gemerkt (Nutzerfrage)

- 1404-Holzarm: neue Adaptiv-Operation fräste nur an den Wänden. Ursache: `gemerkt.json` → `last.adaptive.vals.rough:
  false` (zuletzt gespeichert war eine Schlicht-Kopie „Adaptives Ausräumen (Kopie)“). Neue Operationen übernahmen das still.
- Behoben: `rough` steht in `MEM_SKIP` und wird in `memApply` übersprungen (alte Ablagen enthalten es noch). Neuer
  Hinweis in jedem Reiter, wenn Schruppen aus ist (`#rough-off`), mit Knopf „Schruppen einschalten (alles ausräumen)“.
- Test `tests/ui-memory.cjs` erweitert (nicht gemerkt, alte Ablage, Hinweis + Knopf) – bestanden.

## 06.12.2026 – Schnittwert-Preset in der Operation wählen und speichern (Nutzerwunsch)

- Wunsch: im Reiter „Werkzeug“ jeder Operation die Presets (Holz, Metall, Stahl) haben; gespeicherte Werte bleiben im Preset.
- `app.js`: Gruppe „Schnittwerte“ bekommt oben das Feld **Preset** (= Projekt-Preset, `setCutSet`), unten
  „Im Preset „X“ speichern“ (`saveOpCutToPreset`: `setToolCut` + `toolCutEdited`, betroffene andere Operationen
  `bumpOp`, `saveLibrary`) bzw. „Werte wie im Preset“. Abweichung über `opCutDiff` (4-Achs-Adaptiv mit Spanausdünnung
  `cutThin`, aus `applyToolCut` herausgezogen). Änderung an feed/plunge/rampFeed rendert neu (Knopf ein/aus). Nicht bei Laser.
- Entscheidung: Speichern nur per Knopf, nicht automatisch – sonst würde jede Anpassung in einer einzelnen Operation
  (z. B. langsamer schlichten) den Fräser im Preset für alle ändern.
- Test `tests/ui-presets.cjs` erweitert (Feld, Knopf, Speichern 888, zweite Operation zieht mit, Bibliothek auf
  Platte, Wechsel in der Operation gilt fürs Projekt) – bestanden.

## 06.12.2026 – Mehrere Teile: gedrehte Teile verschieben (Nutzerwunsch)

- Wunsch: bei „Jedes zweite Teil drehen“ die gedrehten Teile gegeneinander verschieben, um die Lücken zu regeln
  (z. B. damit ein Ø3-Fräser durchpasst). Neu: Feld **„Gedrehte Teile verschieben in Y“** (bei 'x') bzw. **„in X“**
  (bei 'y'), `copies.flipShift` in mm, auch negativ. Nicht bei 'xy'.
- `src/core/arrange.js`: `arrangePitch(..., shift)`, `flipShiftXY`. Der Abstand (gapX/gapY) gilt weiter zwischen den
  echten Umrissen. **Zusätzlich behoben:** das übernächste Teil (gleiche Drehung, 2 × Versatz) wurde nie geprüft – mit
  Verschiebung (Pfeil −35 mm) lagen sonst die Köpfe von Teil 1 und 3 übereinander. Schrägnachbarn jetzt allgemein
  (1–2 Spalten, Reihen bis K); Reihennummer + 2K, weil `-1 % 2 = -1` sonst eine gedrehte Reihe als ungedreht zählte
  (eigener Fehler, von der Gegenprüfung gefunden).
- Ohne Verschiebung bleiben die Versätze gleich (Pfeil 33 / 20 mm). Gegenprüfung mit exakter Polygon-Abstandsmessung
  (Pfeil, L, T, Keil; alle Drehungen; Verschiebung −70…+70 mm; 4×1, 1×4, 3×3, 4×2; Abstand 0/3): 7808 Fälle, keiner
  zu nah.
- `app.js`: `modelGrid` verschiebt gedrehte Teile; `boxWithCopies` mit xmin/ymin (Versätze können negativ sein);
  Warnung „ragen aus dem Rohteil“ auch vorne/links; „Fläche aller Teile“ aus der echten Lage; „Gleichmäßig verteilen /
  Rohteil füllen“ rechnen die Verschiebung quer mit ein. Geometrie-Signatur (Seitenwechsel) enthält `flipShift`.
- Test `tests/ui-kopien-modell.cjs` erweitert: Versatz 16,5 mm bei −35 mm, Warnung vorne 30 mm, +10 mm gerechnet und
  geprüft (keine Bauteilverletzung), zurück auf 0, kein Feld bei schachbrettartig – bestanden.
- Hinweis an den Nutzer: der Abstand X ist schon der kürzeste Abstand der Umrisse – 3 mm eintragen reicht für Ø3.

## 06.12.2026 – Adaptiv/Rest: viele Helixe in einer Tasche (OP.fwk, Rest Ø1)

Nutzer: Rest Ø1 (Zustellung 0,5, Umschlingung 0,1, Helix Ø0,9) taucht in den schmalen Blatt-Taschen auf einer Ebene
10–20× mit Helix ein – „einmal eintauchen reicht doch für die Tasche“. Unsichtbar nachgerechnet (Worker-Nachrichten
aus der Oberfläche aufgezeichnet, in Node mit `compute-main.js` nachgespielt: 759 998 Bewegungen = Oberfläche):
- **Befund:** Nach jeder Helix nur 0,1 mm Schnitt, dann Abheben, ~50 mm Verbindung, 2–3 mm weiter die nächste Helix
  (Tasche am Stiel: 14 Helixe auf Ebene 4,33). Raster 0,16 mm (automatisch aus 152 × 151) → Umschlingung 0,625 Zellen,
  Soll je Schritt T = 0,25 Zellen². Die Sichel fasst nur ganze Zellen (0 oder 1): `searchAngle` nahm „0 Abtrag“ als
  nah genug am Soll (Toleranz 0,3 Zellen) → Bahn fuhr ins Leere, `air` > maxAir → Durchgang verworfen → neue Helix.
  Zugleich lag Tmax (0,4) unter einer Zelle: jeder Schritt mit Kontakt wäre „zu viel“ gewesen.
- **Änderung (adaptive.js + kern/src/adaptive.rs, bitgleich):** Ist T < 1 Zelle, wird die Schrittlänge `ds` so
  verlängert, dass T ≥ 1 Zelle (höchstens Re/2). Normale Fälle (T ≥ 1) unverändert.
- **Messwerte OP.fwk Rest:** Helixe 284 → 197, Schrupp-Bewegungen 325 426 → 137 255 (gesamt 760 k → 571 k), Rechenzeit
  75 → 72 s. Kleine Tasche (−12,9 | 13): 3 Helixe je Ebene → 1. Übrig: je getrennter Vertiefung und Ebene eine Helix
  (geschlossene Taschen brauchen je Ebene einen Einstieg). Zum Vergleich alter Code mit feinerem Raster: 0,08 → 197 (162 s),
  0,05 → 167 (306 s).
- Prüfung: keine Ereignisse der Rest-Operation; Modellverletzungs-Zellen mit Rest alt wie neu +2 (bekannter Fehlalarm an
  Wandzellen, s. u.). Oberfläche nach Neurechnen aller Ops: dieselben 14 Ereignisse wie vorher, alle in Op 2.
- **Auffällig im Projekt (nicht geändert):** Op 2 „Adaptives Ausräumen (Kopie)“ nutzt T18 = Fasenfräser 90° Ø3,175 →
  5 Eilgänge bis 0,58 mm im Material (Z 6,22) und 9 Schaftberührungen. Dem Nutzer gesagt.
- Neuer Test `tests/adaptiv-kleine-tasche.js` (Tasche 4,9 × 2,8, Ø1, 0,1 mm, Raster 0,16): alt 4 Helixe je Ebene
  (FEHLER), neu 1; geräumt, nie ins Modell. `tests/kern.js` grün (Rust = JS).
- Rust gebaut mit rustup im Scratchpad (System-cargo ohne wasm32).
- `npm run test:schnell`: 62 Gruppen, alle bestanden (0 FEHLER). Volles `npm test` vor dem Commit noch offen.

## 05.12.2026 – Nutzerprojekt OP.fwk (Grabsteinschild) streng geprüft

- Fertigen NC-Code Bewegung für Bewegung auf 0,04-mm-Raster nachgefahren (Skript im Scratchpad, nicht eingecheckt;
  Randzellen des Fräsers ausgenommen = Rasterreste). Adaptiv T23 Ø2, Fase T18, Rest T25 Ø1; 1,31 Mio. Bewegungen.
- **Eilgänge:** 14 587, keiner im Material (3 Treffer je ≤ 0,005 mm³ = einzelne Rasterzellen).
- **Verbindung/Eintauchen F3000/F4000:** 38 km, zusammen 50 mm³ Abtrag (Splitter 0,04–0,08 mm, wo nötig schon auf
  F1200–3200 gebremst). Kein Eintauchen ins volle Material.
- **Schnittvorschub:** Adaptiv F800 fast nur bei < 1 mm² Querschnitt, schwere Stellen (2–4 mm²) laufen mit F240–440
  (Lastbegrenzung wirkt). Einzelne Spitzen nur auf Wegen von 0,02–0,2 mm.
- **Echt:** Fase T18 berührt an 6 Stellen mit dem Schaft Material (bis 1,3 mm; (-66,-4), (-62,-3), (-10,58), (-9,55),
  (-11,53), (-73,10)), dort Querschnitt bis 35 mm² bei F500. Fase hinter Restmaterial verschieben ändert nichts.
- **Fehlalarm in „Ergebnis prüfen“:** 246 Zellen „Verletzung 4,67 mm“ (Raster 0,16) = Wandzellen. Auf 0,04 mm
  nachgemessen: Wand höchstens 0,1 mm versetzt (gewollt −0,05 Aufmaß + Raster), Fase ≤ 0,25 mm (Fasendreieck). Offen.
- **Fase korrigiert (`chamfer.js` findEdges):** Ursache der „7 unnötigen Fasen“ und der Schaftberührung: An 4 Blattspitzen
  sinkt die Oberseite im Netz um ~0,01 mm (schmale, bis 40° geneigte Dreiecke). Schnitt lag bei Kante − 0,002 → die
  waagerechte Kante brach dort ab, der 3D-Teil nahm die Spitze als schräge Kante mit 8 Bahnen (Rautiefe), je eigenes
  Anfahren, tief am Kegel → Schaft an der Wand. Jetzt: Schnitt bei Kante − zSag (min(0,015, 0,1·c)), Oberseite mit dieser
  Toleranz; 3D-Kantenstücke innerhalb der Fasenbreite einer waagerechten Kante gleicher Höhe fallen weg (nie doppelt).
  OP.fwk: Schaft 6 → 0, Bahnen je Kante 8 → 1, Stücke 239 → 222, Abtrag 414 → 369 mm³, keine doppelten Wege.
  Test `tests/chamfer.js` Nr. 9 (Spitze mit 0,01 mm Senke; schlägt mit altem Code fehl). test:schnell 61 Gruppen grün.
- Hinweis an Nutzer: Fase steht vor „Restmaterial“ → schneidet an Innenecken Rest des Ø2 mit (bis ~3 mm² auf ~1 mm Weg).
  Fase ans Ende stellen ist sauberer. Fehlalarm der Prüfung (246 Zellen) weiter offen.
- **Fräserbruch Ø2 an der Maschine (Hartholz, nach 5 h 39 min, Zeile 525613 von OP2.cnc, Adaptiv bei 96 %):** Mein
  nachgerechneter NC-Code ist an dieser Zeile identisch. Material bis dorthin simuliert (0,04 mm), Fenster −75 s … +6 s:
  kein Eilgang im Material, G1 > F800 zusammen 0,2 mm³, Querschnitt ≤ 2,3 mm² bei F800 (Abtrag ≤ 1,8 cm³/min), sonst
  per Lastgrenze gebremst (F96–F440). Gleiches Lastbild wie die 5 h davor. Ebene Z −7,85 (Zustellung 4 → 3,85 mm je
  Ebene), Kanal 3–4 mm breit, eine Seite offen. **Kein Programmfehler gefunden, nichts geändert.** Wahrscheinlich
  Späne im tiefen Kanal (7,85 von 8 mm Schneide, Ø2, Hartholz) oder Verschleiß/Rutschen in der Spannzange.
  Nachtrag (Bild des Nutzers): Bruchstelle liegt direkt neben einer Blattspitze des Modells (NC X96–98 Y145–150): Steg
  5 mm hoch (Z −7,85 … −2,88), 2,5 → 0,3 mm breit, die andere Seite war schon frei. Zweite Ebene schneidet 3,85 mm am
  freistehenden Steg → Holzsteg bricht, Stück klemmt den Ø2 (Vermutung des Nutzers, passt zu allen Daten). Rat:
  Zustellung ~1 mm, damit der Steg beim Schneiden unten gestützt bleibt. Angebot offen: dünne Stege automatisch mit
  kleiner Zustellung. Am Rohteilrand fährt Adaptiv bis 1,9 mm über den Rand (G0 bis Z −6,85 außerhalb) – nur sicher,
  wenn das echte Rohteil genau so groß liegt wie eingestellt (hier 3 s nach der Bruchstelle, nicht die Ursache).
- **Fase: Standard jetzt „Teil gilt als fertig bearbeitet“ aus** (Wunsch des Nutzers): neue Fasen rechnen mit dem Rohteil
  der Operationen davor und fahren nicht in unbearbeitete Stellen; Haken setzen = alte Annahme. Alte Projekte behalten
  ihren Wert. OP.fwk (Fase vor Rest): Weg 3511 → 2875 mm, Abtrag 369 → 195 mm³, größter Querschnitt 4,6 → 0,36 mm²;
  627 mm Kante ausgelassen (Innenecken für den Ø1 und 0,1–0,2 mm Rest oben); Fase hinter Rest: 409 mm (Adern, wo auch
  der Ø1 nicht hinkommt). Test chamfer.js Nr. 4 angepasst. test:schnell 103 Gruppen, 2026 OK, 0 FEHLER.


## 04.12.2026 – Version 1.2.0 (Release)
- **Release-Text 1.2.0 korrigiert:** unter „Neu in 1.2.0“ stand die Liste von 1.1.0 (Vorlage hatte festen Text, nur {V} ersetzt). Vorlage `tools/paket/release-notes.md` mit echter 1.2.0-Liste (DE/EN), Text auf GitHub ersetzt (Downloads unverändert). `release.yml` bricht jetzt gleich am Anfang ab, wenn „### Neu in <Version>“ / „### New in <Version>“ fehlt → vor jedem Release Neuigkeiten eintragen.
- **Download-Stand 04.12.2026 ~21 Uhr** (Vergleichswert; eigene Prüf-Downloads zählen mit): v1.0.0 Win 28 / Linux 7 / Mac-Apple 7 / Mac-Intel 5 = 47; v1.1.0 Win 80 / Linux 16 / Mac-Apple 19 / Mac-Intel 5 = 120; v1.2.0 Win 3 / Linux 3 / Mac-Apple 3 / Mac-Intel 2 = 11 (fast nur eigene Prüfung). Gesamt 178. Abfrage: `gh api repos/MSproduktion/Frezari/releases`.

- Version 1.2.0 (package.json): Anleitung, Höhen, 4-Achs Adaptiv, 3+1 auf allen Kernen, Simulation wie gefräst.
- Volles `npm test` grün (2458 OK, 0 FEHLER). `ui-update.cjs` hatte 1.2.0 als „neue“ Testversion fest drin → mit
  App-Version 1.2.0 FEHLER; Testversion jetzt 4.2.0 (neuer als die eigene, älter als Entwurf 9.0.0/fremd 5.0.0), 27 OK.
- **Release v1.2.0 veröffentlicht** (Lauf 47417485229, Commit b3b8c2d): alle 4 Pakete gebaut, geprüft, nachgeprüft.
- Echte 1.1.0 (Linux) heruntergeladen: meldet von selbst „Frezari 1.2.0 ist erschienen“ (vom Nutzer geprüft); Testkopie danach gelöscht.

## 04.12.2026 – 3+1 schneller (alle Kerne) und 4-Achs-Simulation zeigt, was gefräst wurde

**Tempo** (Wunsch: „nicht 15 Minuten warten“): Rohteilkarte (`map.run`, `limitLoad`) auf alle Kerne verteilt –
`radpar.js` + `rad-worker.js`, `SharedArrayBuffer` (COOP/COEP/CORP auf `app://` in main.cjs, `crossOriginIsolated`).
Fenster aus 32 Scheiben (`RAD_WIN`), jede Zelle sieht alle Stellungen in derselben Reihenfolge → bitgenau wie der Reihe
nach, unabhängig von der Kernzahl; Zähler ganzzahlig (`cutV` in 1e-9 mm³, `VOL_UNIT`); 120 s ohne Lebenszeichen →
Fehler statt Hängen. Dazu Vorauswahl der Strahlen je Block (BM/BL, `invalidate()`). Projekt test.fwk: App 222 s → 43 s
(984 473 Bewegungen, gleiche Bahn). `tests/radpar.js` (bitgenau seq/1/3 Worker). rotload/turbo rechnen `cutV / VOL_UNIT`.

**Simulation** (Nutzer: schräge Wand, wo der Fräser durch war; zu langsam; „muss an Flanken und allen Tools stimmen“):
- Bild aus Spalten mit Lücken (`radmesh.js`, Oberflächennetz über (x, θ, r), Durchgänge auf dem Strahl genau) statt
  nur Außenradius → senkrechte Wände in Taschen.
- Feinkarte `withGaps(map, 4)`: bis zu 4 Lücken je Strahl (`GX`, `_cutMulti`), nur für Simulation und Bild der Prüfung.
  Strahlen ohne Zusatzlücke gehen den alten Weg (gleich schnell). Bahnen/Prüfung unverändert mit einer Lücke.
- Kugel-/V-/Bohrfräser in der Feinkarte genau: Fräser konvex → auf dem Strahl ein Stück (Dreiteilung + Bisektion).
  Vorher schnitten sie nur, wenn der äußerste Punkt des Strahls im Fräser lag → Flanken und Bohren zeigten bis 88 mm²
  je Querschnitt Material, das weg war (gefunden mit dem neuen Test). Bahnen/Prüfung behalten das vorsichtige Verhalten.
- Prüfung mit Querschnitten (0,05-mm-Raster, jede Fräserstellung nachgerechnet): Projekt test.fwk in 25 Schnitten
  Karte = Wahrheit bis auf Rasterrand (< 0,6 mm²); die Absätze/Schrägen auf den Bildern sind echtes Restmaterial.
  Fest als `tests/radsim.js`: alle 4-Achs-Operationen (3+1, simultan, Adaptiv, Umfang, Flanken, Bohren, Helix,
  Gewinde, Abstechen) ohne Abweichung abseits der Ränder; Spalten teilweise neu = ganz neu; geänderte Abschnitte
  vollständig erkannt; keine Nähte. `ui-rotary.cjs` angepasst (Volumen aller Abschnitte, Abschnitte bitgenau gleich
  einer Nachrechnung im Fenster).
- Tempo: nur Spalten im geänderten X-Bereich neu (`radColumns(…, prev, xr)`), Abschnitte zusätzlich im Winkel geteilt
  (`NS = 8`), Abschnitte auf die Hilfs-Worker verteilt (`radPar.ask`, 'mesh'), Streutabelle statt dichtem Feld,
  Stückgröße nach Tempo, Rechenzeit ≈ Bildzeit. Abspielen test.fwk: 20× 15→19, 200× 47→198, 2000× 328→1283
  Sim-s/s; ganz ans Ende 13 s (Rechnen ~11 s auf 6 Kernen/12 Threads).
- Offen: bei 2000× Tempo nur ~⅔; Ende-Sprung braucht die volle Rechnung (Vorausrechnen im Leerlauf läuft).

## 04.12.2026 – „Schruppen 3+1 wird nicht berechnet“ (Projekt test.fwk)

- Nachgestellt (unsichtbar, Projekt des Nutzers): Es rechnet, aber 222 s, 984 473 Bewegungen, Laufzeit 17 h 53 min.
  Grund sind die Einstellungen: Zustellung 1 mm (Vorgabe ~3–4), quer 0,3, Vorschub 500, Ø3,175 räumt fast das ganze
  Rundmaterial Ø58 weg; „kleinster Durchmesser 1 mm“ = bis fast zur Achse. Kein Fehler in der Bahn.
- Warum es wie hängend aussah: nach „Stufe 1: Ebene 27/27“ 21 s ohne Meldung (Rohteil mit allen Bahnen der Stufe
  nachführen, `map.run`), dann „Belastung prüfen …“ 130 s ohne Fortschritt; dazu der Hinweis „Die Bahnen erscheinen
  schon während der Berechnung“ (stimmt nicht – eine Operation erscheint erst, wenn sie fertig ist).
- Behoben: Meldung „Stufe n: Rohteil nachführen …“ (roughIndexed), `limitLoad` mit `progress` → „Belastung prüfen … x %“
  (Bahn unverändert), Hinweis „Der Fortschritt steht unten in der Statuszeile; jede Operation erscheint, sobald sie fertig ist.“
- Offen: 3+1 mit sehr vielen Bahnen ist langsam (Lastprüfung ~0,13 ms je Bewegung); Hinweis bei riesiger Laufzeit?

## 04.12.2026 – Reiter „Höhen“: Endtiefe immer im Bild, Kleinigkeiten

- Nutzer: im Reiter Höhen nur die Sicherheitshöhe zu sehen, nicht bis wo gefräst wird. `depthPlanes` (app.js) zeigt die
  Unterkante jetzt immer (vorher nur, wenn nicht „Modell unten“); Planen: Abtragtiefe; Kontur durchtrennt: unter dem
  Rohteil; Bohren/Helix: neue `holePlanes` – Bohrgrund je Bohrung als Scheibe (gleiche Formel wie opDrill/opBore).
- Gefunden beim Durchsehen aller Werkzeuge (Skript: angezeigte Felder je Werkzeug gegen den Rechenkern): Planen zeigte
  Unter- und Oberkante (Oberkante unter „Alle“), benutzt aber nur die Abtragtiefe → dort ausgeblendet. Sonst nur
  Fehlalarme (heights(), threadGeometry, Gravur-Lage in der Oberfläche).
- Nicht gemacht: Gewinde (Endtiefe hängt vom Platz am Zapfen ab, `shoulder` aus dem Höhenraster) und Gravur (ab Oberfläche).
- Test `tests/ui-hoehen.cjs` (7 OK), in run-all eingetragen, ebenso `ui-guide.cjs`.

## 04.12.2026 – Geführte Einstellung (Test) und 4-Achs Adaptiv: Ausgleichslauf + eigener Schlichtlauf

**Geführte Einstellung** (Wunsch: Anfänger, „lernen beim Benutzen“, abschaltbar; zum Ausprobieren eingebaut):
- `src/ui/guide.js` (Karte, Hervorheben, Abdunkeln) und `src/ui/guide-steps.js` (Schritte je Strategie, Texte; reine
  Daten, damit `tests/texts.js` sie prüft). Schritt = 'Reiter:Feld' (data-key) oder 'Reiter:#Gruppe' (data-grp);
  fehlende Einstellung wird übersprungen; eigener Reiterwechsel → Karte „Zum Schritt“.
- Startet beim Anlegen einer Strategie, bis man sie einmal bis „Jetzt berechnen“ durchgegangen ist
  (`SETTINGS.guideDone[Typ]`); Knopf „Geführt“ startet jederzeit; aus: Haken auf der Karte / Einstellungen → Allgemein
  (`SETTINGS.guide`). Test-Schnittstelle `__fw.api.addOp` startet sie nur mit `{ guide: true }` (sonst wechselt sie in
  allen Oberflächentests den Reiter); `ui-rotary.cjs` klickt Werkzeugleisten-Knöpfe → dort `SETTINGS.guide = false`.
- Test `tests/ui-guide.cjs`: alle 23 Strategien (3- und 4-Achs) bis zum Ende, Abdunkeln, Reiterwechsel, gemerkt, aus.

**4-Achs Adaptiv** (Wunsch: Schlichten standardmäßig aus, Aufmaß Schruppen und Schlichten getrennt, Vorschub/Schritt in X):
- Erst „Schlusslauf aus als Standard“ probiert → `tests/haltesteg.js` 5 FEHLER: Ohne ihn bleibt der Steg Ø 7,3 statt 6,
  die Walze 0,6 mm über Aufmaß (Schicht genau auf runder Fläche: Facetten → min(Z) < max(CL) → Wand), freie Bereiche nicht
  bis zur Tiefe. Der Schlusslauf gehört also zum Schruppen (hält das Schrupp-Aufmaß).
- Deshalb: `finalPass` = **Ausgleichslauf auf Schrupp-Aufmaß** (an, unter „Alle“, Bahnen unverändert – Kettenzeiten
  92,0/107,6 min wie vorher). Neu `finalFinish` = **Schlichtlauf am Modell** (Standard aus) mit `finalStockRadial/Axial`
  (leer = wie Schruppen), `finalStepover` (leer = 40 % Ø), `finalFeed` (leer = umgerechnet, nie schneller als bei 40 %).
  Läuft nach dem Ausgleichslauf; gleiches Aufmaß + Bahnabstand → entfällt.
- Gemessen (Impeller, Nachprüfung mit rundum dickerem Fräser): Standard hält 0,3 (sogar ≥ 0,45 ohne Ausgleichslauf);
  Schlichtlauf 0,1: 0,08 frei, 0,15 berührt. Schlichtlauf Bahnabstand 0,6/Vorschub 333: Schnitt ≤ 333, frei.
- Tests: rotadaptive 13 OK, haltesteg 19, rotary 26, rotload 14, turbo 8, texts, ui-lang, ui-guide.
- Offen: Schicht genau auf runder Fläche (Facetten) – Ebenen auf „flachen“ Radien wie im 3-Achs (flatDetect) würden die
  Schichten allein vollständiger machen; bisher erledigt das der Ausgleichslauf.

## 04.12.2026 – Erklärung „Schlusslauf am Modell“ (4-Achs Adaptiv)

- Nutzer fand den Punkt unklar. Erklärung neu (DE+EN): Vorschlichten, nicht adaptiv, einmal am Profil entlang mit Aufmaß, 40 % Ø Schritt; danach gleichmäßiges Aufmaß. Code unverändert.

## 04.12.2026 – 4-Achs: alle Werkzeuge prüfen, vor allem Flanken; Adaptiv-„Spitzen“ (Turbo_Wheelflat)
Auftrag: Flanken-Bahn ungleichmäßig (Abstände, komische Überlappungen), alle 4-Achs-Werkzeuge prüfen und verbessern
(sicher, sauber, effizient), Spitzen im Rohteil nach Adaptiv erklären/beheben. Teile: Turbo_Wheelflat.fwk, Impeller_Test.fwk.
Werkzeuge im Scratchpad rot/: base.mjs (Projekt headless rechnen, Karten speichern), rest3.mjs (Rest mit 3D-Abstand zum
Modell, erreichbar ja/nein mit ganzem Werkzeugkörper), restimg3.mjs (Bild abgewickelt x × θ, Farbe = Ursache).
- Adaptiv-Rest (Projekt: T2 Ø3,175, Ausspannlänge 18): Hauptursache Spannmutter Ø16 – Kanalböden zwischen den Schaufeln
  nicht erreichbar (bei x −10 hätte die Mutter nur 0,3 mm Luft über den Schaufelspitzen an der Rückscheibe), Hinweis kommt
  richtig. Gegenprobe Ausspannlänge 30: Kanäle frei, erreichbarer Rest > 0,5 mm 676 → 365 mm³, Rest nur noch im engen Tal
  vor der Rückscheibe (3,35 mm breit < Fräser + Aufmaß) und Stufen des flachen Fräsers auf der schrägen Nabe. Vor den
  Vorderkanten Haut 0,25–0,5 mm (Aufmaß an Stirnflächen), vor der Nase die Planzugabe 0,5 („Rohteil rechts“). Kein
  Bahnfehler gefunden. ABER: Flanken-Hinweis sagt „zu eng für den Schruppfräser: kleineren Fräser“ – Ursache ist meist die
  Ausspannlänge → Text prüfen.
- Prüfberichte (zwei Helfer, Skripte im Scratchpad audit_rot1/ und audit_rot2/), umgesetzt:
  - Umfang: Deckel 20 Durchgänge weg (400) – Impeller Zustellung 0,5: 20 statt 49 Durchgänge, erster nahm ~15 mm (Last 3,4×).
  - Gewinde quer am Zapfen: Gewindeende über der höchsten Modellstelle im Ring des Fräsers (Zapfen auf Welle: vorher
    0,66 mm in die Welle, verifyRot prüft Gewinde nicht!). Kein Platz → Hinweis, keine Bahn. Test in rotgewinde.js.
  - holdStep: senkrechtes Hochfahren als Verbindung (linkFeed ≥ 1500) – trägt nie etwas ab (simultan Turbo −15 %, Umfang −22…26 %).
  - Umfang „Nur Nabe“: nach dem Drehen schnell bis über das Material (footTop + Abstand), dann eintauchen (Impeller 330 → 276 min).
  - 3+1: weitere Tiefenstufe mit Abtrag < max(5 mm³, 0,2 % von Stufe 1) wird nicht angehängt (Turbo: 45 von 228 min Luft).
  - Schruppen simultan: ohne eigenes stockRadial gilt stockAxial auch seitlich (vorher an steilen Flanken fast 0).
  - Abstechen beginnt über dem höchsten Material in der Nut statt bei r0 + 0,5 (Impeller nach Schruppen 18,7 → 7,2 min).
  - limitLoad zählt im Sicherheitshinweis nur Bewegungen, die wirklich schneller als der Schnittvorschub wären.
- Flanken-Streifen (Bild des Nutzers, Turbo_Wheelflat): Projekt nutzt für „4-Achs Flanken“ einen FLACHEN Ø3,175. Die Bahn ist
  für Kugel gerechnet (Mitte R über der Fläche); der flache steht schräg (Neigung + Ausweichwinkel) → Sägezahn. Gemessen
  (rot/flankcov.mjs: Restdicke entlang der Normalen, echtes Werkzeugprofil, Sektor 0–45°): flach 19 % der berührten Punkte
  > 0,06 mm, Kugel 9 %, flach mit Neigung 0: kaum besser. → Hinweis bei nicht-Kugel (rotjob), Test in flank4.js. Mit Kugel
  bleibt: schmales Band am Nabenfuß (2 Bahnen überlappen, Ringe + Nabenbahnen) und ein Fleck an der Splitter-Vorderkante.
- Offen aus den Berichten: map.heightfield kennt die Lücken G0/G1 nicht → Helix 4-Achs fräst vorgebohrte Löcher (34–41 %
  Luft) und „Kernloch nicht gebohrt“ kommt bei Gewinde quer in Durchgangsbohrungen immer (nur Hinweis, sicher). Gewinde
  axial: Anlauf 2 mm fest (13 % Luft). Bohrungen stur nach A sortiert. Außengewinde quer im vollen Rundmaterial ohne Hinweis.

## 03./04.12.2026 (Nacht) – Auftrag: Verfahrwege aller Werkzeuge prüfen (bis ca. 4 Uhr)

Nutzerauftrag: Bedienung bleibt, aber Verfahrwege prüfen – wo unnötig kompliziert oder logisch falsch, verbessern; was
schon gut funktioniert, NICHT anfassen (Programm soll nicht komplizierter werden). Sicherheit hat Vorrang (kein Crash,
kein Eilgang ins Material, nichts ins Modell). Wenn das Limit knapp wird: Stand hier eintragen, aufhören.
Vorgehen: drei Prüf-Agenten nur lesend (2D: Kontur/Fase/Gravieren/Laser; Bohren/Helix/Gewinde/Planen; 3D: Parallel/
Wasserlinie/Ecken/3D-Tasche), Skripte in scratchpad/audit_*; ich selbst Adaptiv/Rest/Schlichten. Änderungen nur von mir,
je Fund: Nachbau-Test (alt rot, neu grün), betroffene Tests, lokal committen (mit Co-Authored-By), nicht pushen.
ENDSTAND der Nacht (alles lokal committet, NICHT gepusht; je Korrektur Nachbau alt rot / neu grün + test:schnell grün;
volles `npm test` noch nicht gelaufen → vor dem Push einmal laufen lassen):
  ab91d2e Schlichten Wandstreifen · 71feb6c Fase Eilgang + Helix freie Kreise · 57c02c0 Ecken Schaft/Rohteil ·
  59a92ce V-Carve Schichten · 8480de2 Fase Überlappung + Planen Modell · 9279632 3D-Tasche leere Runden ·
  04fe588 Parallel Splitter · (Laser Form für Form, siehe unten)
Für den Nutzer noch zu sagen (test.fwk): 4 Taschenecken R1,59 = Fräserradius (unvermeidbar); 2 Ecken liegen außerhalb
des Bereichs der Rest-Operation → Bereich der Rest-Op wie op1 vergrößern; blaue Streifen in der Simulation = Anzeige.
Stand/Funde (Prüf-Agenten, alle nachgemessen; Skripte scratchpad/audit_2d, audit_bohr, audit_ad):
- SICHERHEIT
  1. ✅ BEHOBEN (realDrop auf Sin für enterZ; chamfer.js Teil 4: alt 8 Eilgänge ins Rohteil, neu 0). Fase: Absenken im Eilgang ins Rohteil, wenn über dem Teil noch Rohteil steht (chamfer.js enterZ aus Sk = min(Sin,Hc)
     statt echtem Rohteil; c9.mjs: 3–4 Eilgang-Ereignisse 0,5–2 mm tief).
  2. Gravieren „Ausräumen“: jeder Ring senkrecht eingestochen, erster Ring ins Volle (engrave.js ~227/98–110, e1.mjs).
  3. BEWUSST NICHT GEÄNDERT (Steigung begrenzen → enges Loch ~4 min statt Sekunden; jetziges senkrechtes Tempo < Eintauchvorschub, Grenze vom 15.11.). Helix-Bohrung knapp über Fräser-Ø: r bis 0,05 → 75° „Helix“ = Eintauchen (ops2.js opBore, bore2.mjs).
- VERSCHWENDUNG
  4. ✅ BEHOBEN (Kreis auslassen, wenn materialTop(Sin, r+R) ≤ Tiefe; Helix ab Material + 0,3; Schlichtkreis immer;
     bore2: 10,98 → 5,48 min, voll unverändert; newops „Helix nach dem Ausräumen“). Helix-Bohrung ignoriert schon Abgetragenes (vorgebohrt/ausgeräumt: Bahn bitgleich, 53 % Helix in Luft).
  5. ✅ BEHOBEN (Schicht k nur Stücke mit Endtiefe > Schicht davor + je 1 Nachbarpunkt; r.pre = schon gefräste Tiefe am
     Start → Eilgang bis Rille + Sicherheitsabstand; e2.mjs V-Carve 14,1 → 9,5 min, Linie 6,38 → 6,18, Abtrag gleich;
     Grate zwischen Ringen ±0,03 anders – engrave.js Test „V-Carve 6 Schichten“). V-Carve: tiefere Schichten fahren alle Züge ganz in der Luft nach, Absenken nur bis Oberfläche + 1 (engrave.js 243–251/107).
  6. ✅ BEHOBEN (letzter Punkt auf der Strecke interpoliert; c3: 76,9 → 59,1 s; chamfer.js „Überlappung 1 / 3 mm“). Fase „Überlappung 1 mm“ hängt eine ganze Seite an (chamfer.js ~1030; +24 % Luft).
  7. ✅ BEHOBEN (Umrisse mit überlappenden Rechtecken = eine Form, Form für Form nach nächstem Nachbarn; l1: 243 → 193 s,
     Schnitt gleich; engrave.js „Laser zwei Formen“, alt 142 mm Eilgang). Laser-Schraffur Zeile über alle Formen (−21 % Zeit Form für Form).
  8. ✅ Teil 1 BEHOBEN (T nur wo S > Hc + 0,02; lift.js „Planen am fertigen Teil“, alt 45 Bewegungen). OFFEN: Ring um
     Insel über Planhöhe ohne Hinweis. Planen zählt Modell als Material (face.js:74, Luftschnitt statt „nichts zu tun“); Ring um Insel über Planhöhe ohne Hinweis.
  9. NICHT GEÄNDERT (Versuch zurückgenommen: Material liegt am Rand 0,25 R, Ersparnis ~2 % bei 7 h, Risiko senkrecht neben Wand). Adaptiv: Helix ab Oberkante von Randmaterial (Schriftzug Ø2: 3,8 m Helix über geräumtem Kern) – Versuch ops.js
     Helix-Zweig (zCore) wirkte noch nicht, wird untersucht.
- 3D (Agent, scratchpad/audit_3d, gepatchte Kopie core_copy mit WLVAR/POCKVAR/PENVAR/PARVAR):
  10. ✅ BEHOBEN (shankMin aus Sin mit SCHAFTRADIUS Rmax; Punkte mit Schaft am Rohteil oder ohne Modell beenden das
      Stück; Hinweis „Schneide zu kurz … fehlt die Eckenbahn“ DE+EN; pencil.js neuer Teil; demo Ø2/Schneide 6: 1,85 →
      0,23 min, 17 → 0 Schaftberührungen). OFFEN: Parallel-Schaftschutz (ops.js ~2129) nimmt auch nur R statt Rmax –
      bei Schaft dicker als Schneide prüfen (nicht geändert, viele Tests betroffen). Ecken (pencil): Schaftschutz prüft nur Modell, nicht Rohteil (Parallel hat shankTop, ops.js ~2129) → 4–17
      Schaft-Ereignisse (0,2 mm im Aufmaß) bei Kugel Ø2/Schneide 6/Schaft 3,175 an Wänden > 6 mm; Bahn läuft außen ums
      Teil (Schaft-Ebene als Knick, ops.js ~2386–2410); Punkte ohne Modell → zFloor (ops.js ~2440) = Abstieg neben dem Teil.
  11. ✅ BEHOBEN (nach flush() Runde auslassen, wenn materialTop(S) lückenlos alle h entlang der Runde ≤ z; Abtrag gleich,
      dome 15,38 → 13,69, pocketisland 5,97 → 5,64; lift.js „3D-Tasche: leere Runden“, alt 8). 3D-Tasche: leere Runden hinter dem Rohteilrand (Material-Prüfung mit Stand vom Ebenenanfang, ops2.js ~1036;
      Fix nach flush() Runde auslassen, wenn materialTop(S) ≤ z – dome 15,4 → 13,7 min).
  12. Wasserlinie: Rampen durch Luft (Sin vom Op-Anfang, ops.js ~2763/2811; Fix Stand je Stück + Dicke über Fräserform).
  13. ✅ BEHOBEN (nur mit Neigungsgrenze: Läufe < max(0,5, Bahnabstand) weg; dome 11,92 → 10,75 min, Rückzüge 59 → 21;
      einfach.js „Parallel bis 60°: Splitter“, alt 5). Parallel „bis Neigung“: Stücke 0,08 mm mit Rückzug (Läufe < max(0,5, Bahnabstand) weglassen, ops.js ~2276).
- NÄCHSTE SCHRITTE (offen, nach Nutzen sortiert):
  a) Wasserlinie Rampen durch Luft (12) – Agent-Variante WLVAR=B in audit_3d/core_copy (Stand je Stück + Dicke über
     Fräserform): demo 12,8 → 12,0, slopewall 10,8 → 9,5 min. Größerer Eingriff, eigene Sitzung.
  c) Gravieren „Ausräumen“: Rampe statt senkrecht je Ring, unten bleiben zwischen Ringen (2).
  d) Parallel-Schaftschutz mit Rmax statt R: gemessen demo/pocketisland Kugel Ø2, Schneide 6, Schaft 3,175 → 0
     Schaftberührungen; nur theoretisch, nicht geändert.
  e) Planen: Ring um Insel über Planhöhe → wenigstens Hinweis (8).
  f) Fase an Innenecken je Seite ein Stück; extrudeSketch mit mehreren Löchern (Agent c6.mjs).
- Gut: Kontur (1–3 % Luft), Bohren (Reihenfolge, Rückzüge), Planen ohne Hindernisse, Gewinde (Abwärts im Kernloch bewusst).
- Klein/offen: Fase an Innenecken je Seite eigenes Stück; extrudeSketch mit mehreren Löchern erzeugte nur eines (sketch.js, c6.mjs).

## 03.12.2026 (spät) – test.fwk: Wandstreifen nach dem Schlichten, Prüfung aller Reststellen

Nutzer: In der Simulation stehen Stellen ab (Rippe an einer Wand, Sichel in einer Ecke). Beide Operationen mit
aktuellem Code gerechnet, nacheinander simuliert, jede Stelle mit mehr als 0,25 mm über dem Modell gesucht:
- **Echter Fehler: Wandbahn verworfen.** Linke Taschenwand auf Bodenhöhe 20 ohne Schlichtbahn → 0,1–0,2 mm Aufmaß 4 mm
  hoch (Rippe). Die Wasserlinie einer geraden Wand ist ein Stück (8,3 mm, `refine` teilt Gerade nicht); `segOk` prüft
  Stellen entlang des Stücks gegen die erlaubten Mitten – die letzte lag genau in der Innenecke, deren Rasterzelle schon
  zur Nachbarwand gehört (CL = 30) → das ganze Stück fiel weg. Fix in den Wandaufgaben: Stücke wie in `emitWall` auf
  max(h, R/2) unterteilen, am Stückende zusätzlich die Normale des Endpunkts (Winkelhalbierende) prüfen.
  Nachbau `tests/schlichten-taschenwand.js` (Maße des Nutzers): alter Stand 611 Wandzellen bis 6 mm hoch, Wandbahnen auf
  20/22 an drei Wänden lückenhaft; neu 0, alle durchgehend. test.fwk danach: keine Wandstreifen mehr, 0 ins Modell
  (abseits Wandkanten), keine Ereignisse; Adaptiv 3,28 → 3,32 min.
- **Ecken der oberen Tasche:** je ~0,45 mm², 10 mm hoch = Eckradius des Ø3,175 (R 1,59) – scharfe Innenecken gehen mit
  einem runden Fräser nicht. Kein Fehler.
- **Zwei Ecken ohne Rest-Bearbeitung** (X −2,3 Y −1, 5 mm; X −15,5 Y −8, 11 mm): Der Nutzer hat den Bereich des Adaptivs
  vergrößert (Rechteck bis Y −9,5), der Rest-Bereich ist noch das alte Rechteck (Y 12,9…36,9). Dem Nutzer gesagt.
- Hinweis: Nachbau-Teile aus überlappenden Quadern – Boden als eigene Fläche bauen, sonst findet `exactFlats` ihn nicht
  (Schwerpunkt des Bodendreiecks unter einer Wand) und die Bodenhöhe fehlt als Schlichtebene.
- Commits ab jetzt mit `Co-Authored-By: Claude Opus 5.5` (Nutzerwunsch, KI-Transparenz); die 7 lokalen Commits ergänzt.

## 03.12.2026 (Abend) – test.fwk: Rest Ecke für Ecke, Schlicht-Rampe nicht durch Luft

Nutzer: Rest springt in einer rechteckigen Tasche (Bereich = Rechteck, Ø6 → Ø3,175) Ebene für Ebene von Ecke zu Ecke;
einmal unnötige Rampe. Unsichtbar nachgerechnet (Bahn bitgleich mit der Oberfläche, 1508 Bewegungen):
- **Rest = ein Stück statt vier:** Rohteil knapp außerhalb des gezeichneten Rechtecks lag im Abstand R … R + h der
  erlaubten Mitten (`rIn = (R/h + 1)²`) und verband alle vier Ecken. Jetzt `rIn = (R/h − 0,5)²` (nur, was der Fräser
  wirklich schneidet) und Krümel (< 5 % von (R/h)² Zellen) gehen zum nächsten großen Stück. test.fwk: Ecke für Ecke
  Lu → Lo → Ro → Ru, Rest 1,66 → 1,50 min, Verbindungen 795 → 80 mm, 0 ins Modell, keine Eilgang-/Schaft-Ereignisse.
- **Die Rampe war im Schlichten des Adaptivs (Ø6):** In der Taschenecke stand im Kern (R − 0,25 R) eine 1 mm hohe Stufe
  der Ebene 21 → Zickzack-Rampe ab der Oberkante des Wandaufmaßes (24) bis 20, 234 mm bei 1° fast nur durch Luft. Jetzt
  `rampIn(…, rc)`: senkrecht (Eintauchvorschub) durch das schmale Randmaterial bis über das höchste Kernmaterial entlang
  der ganzen Rampenstrecke, erst dort die Rampe – wie schon bei dünnem Kern (dort ganz senkrecht). test.fwk Adaptiv
  1,92 → 1,82 min, Modellberührung unverändert (Vergleich alte/neue Bahn identisch), keine Ereignisse.
- Neuer Test `tests/rest-taschenecken.js` (Maße wie test.fwk): alter Stand 3 FEHLER (1 Stück, Rampe 348 mm), neu grün
  (4 Bereiche, Rampe 66 mm, Adaptiv 7,42 → 6,70 min, Rest 2,01 → 1,72 min).
- Das Schlichten der Rest-Operation geht weiter Tiefe für Tiefe über alle Ecken (Eilgang dort ~7 s von 1,5 min) – kleiner
  Gewinn, Versuch mit Inselreihenfolge im Schlichten hatte bei OP.fwk mehr Eilgang gebracht (siehe unten).
- Nebenbei: Im Testteil mit Rohteil 4 mm über dem Modell ließ Adaptiv Ø6 (Zustellung 5, Ebenen 19/14/10,1) an zwei
  Taschenwänden 0,1–0,15 mm Wandaufmaß von 10 bis 16 stehen (Schlichten meldete „zu viel Material“). Nicht weiter
  verfolgt – offen.

## 03.12.2026 – Rest-Operation: Schlichten nur am echten Rest

Fortsetzung „Offen für morgen“ (unten). Projekt OP.fwk unsichtbar nachgerechnet (Bahn bitgleich mit der Oberfläche:
4933 Bewegungen) und jedes Bahnstück nach Abtrag bewertet:
- **Befund:** Schruppen war schon richtig (3 Stücke, alle tragen ab, nur im „o“). Die vielen Bahnen kamen vom
  **Schlichten** der Rest-Operation (56 Stücke): Es zog über jeden Boden und jede Buchstaben-Oberseite im Rechteck und nahm
  dort nur das 0,1-Aufmaß der vorigen Operation (Adaptiv mit „Böden“ aus). Die gelben Reste zwischen den Buchstaben sind
  Spalten < 2,1 mm – dorthin kommt der Ø2 grundsätzlich nicht (Hinweis „31 mm² passt nicht“ stimmt).
- **Änderung:** `runFinish` bildet bei Rest eine `restZone`: Zellen, auf denen vor der Operation mehr als Aufmaß +
  „Rest ignorieren unter“ über dem Modell **und** über der tiefsten erreichbaren Spitze des Schlichtfräsers (Minimum der
  Fräsermitten-Höhen im Radius, `diskMax` auf −CLc) stand. `finishPass` zählt Material für Bodenringe, Wandbahnen und
  Kuppen nur dort (`capMax(…, restZone)`); Verbindungen/Einfahren prüfen weiter alles Material (Sicherheit unverändert).
  Erste Fassung ohne Erreichbarkeit: Ringe oben auf den Buchstaben blieben, weil daneben unerreichbarer Rest stand.
- **Messwerte OP.fwk** (Rechteck um „Viktor“): vorher 4933 Bewegungen, 5,31 min, Schlichten 56 Stücke, Eilgang 402 mm;
  jetzt 2795 Bewegungen, **1,61 min**, Schlichten 11 Stücke (alle tragen ab), Eilgang 78 mm. Erreichbarer Rest > 1 mm:
  9,8 → 0,1 mm² (wie vorher). Bild: nur noch das „o“ wird bearbeitet.
- Test `tests/rest-nur-rest.js` Teil 5 (Rest im ganzen Teil mit Schlichten): Boden im „O“ fertig, „L“-Ecke, Bodenaufmaß
  fern vom Rest und Oberseite „L“ bleiben, nie ins Modell, keine Schlichtbahn links vom „O“ (alter Code: 6 von 27),
  gleicher Fräser = keine Bahn. HANDBUCH ergänzt.

- Nutzer testete Rest Ø2 nach Adaptiv Ø2 („tut nur O innen“) – kein Fehler: beide Fräser Ø2 (T23, T3), das „o“ war nur
  Rest, weil Op 1 „Bohrungen ignorieren bis Ø8“ hat. Mit Ø1 nachgerechnet: alle Spalten frei (50 mm² → 0), ~17 min.
- **Bereich für Bereich** (Nutzer: „wenn sie einen Bereich anfängt, den zu Ende machen und dann zum nächsten“):
  `opRestIslands` – Reststücke (erreichbar ohne Aufmaß, näher als R = ein Stück; > 40 Stücke → Abstand wächst), Fläche der
  Fräsermitten bis 2R + h per Breitensuche auf die Stücke verteilt (`islandMask`), Reihenfolge nächster Nachbar ab links
  unten; je Stück `opAdaptive` im Ausschnitt (`cropGrid`, `ctx.crop`: `cachedCL` schneidet die Karte des ganzen Rasters
  aus), danach ein `finishOnly` mit `restSin`. Nicht bei innen/außen-Regel (Flutung vom Rasterrand), 4-Achs, extraFloor.
  Versuche (Ø1, OP.fwk, Laufzeit/Eilgang): ohne Inseln 17,53 min/3749 mm (Schruppen 910 mm); Inseln nur bei Abstand
  > 2·(2R+h): fast alles ein Bereich; Ring R+h: 17,9 min (kein Platz zum Einfahren); Schlichten je Insel: 15,2 min, aber
  ließ Wandstücke aus und 64 s Rechenzeit; erzwungene Insel-Reihenfolge im Schlichten: mehr Eilgang. Ergebnis jetzt:
  17,27 min, Eilgang Schruppen ~300 mm, **7,5 s Rechenzeit** (vorher 10,7), Rest danach gleich, 0 Zellen ins Modell,
  keine Eilgang-/Schaft-Ereignisse. Zeitfresser ist die Helix mit 1° (7,6 min); 3° → 11,8 min (Einstellung des Nutzers).
  Test Teil 6: 3 Inseln, Reihenfolge O → Spalt → L (alter Ablauf: 23 Wechsel).
- **Durchsicht durch zweiten Agenten** (Nutzer erlaubte mehrere Agenten), behoben: (1) Schlichtgang lief mit
  `rough: false` → „Bohrungen ignorieren“ galt beim Schlichten nicht mehr (`finishHoleDia`), es wäre in nie geschruppte,
  zugefüllte Bohrungen gefahren; Dickengrenze ebenso → jetzt `op` unverändert, `finishOnly` gibt `restSin` als Sin an
  `runFinish` (`unfillRoughed`). (2) Im Ausschnitt rechnete `centerMask` neu – eine Bereichsgrenze außerhalb des
  Ausschnitts fehlte (Abstand nach innen schrumpft nur an Grenzen im Raster) → Bereichsmaske des ganzen Rasters in die
  Inselmaske, Ausschnitt ohne eigene Formen. (3) Rand `mg` zu klein für die Nutverlängerung in `slotPass` → 2R + 2h + 0,2.
  Dazu Flächen in Hinweisen über alle Inseln summiert. Tests Teil 7/8.
- Nuten aller Inseln an die Lastbegrenzung (`info.slots`, `applyLoadLimit` baut daraus die Abschnitte): vorher galt
  nur die erste Insel als Nut, die übrigen bremste die Adaptiv-Rate (Optimale Last 0,1 statt Ø). OP.fwk Ø1: 17,27 → 17,12 min.
  Betroffene Tests (test:schnell) grün.
- Nutzer: nur betroffene Tests laufen lassen, keine Arbeitskopie (gemerkt).
---

## 02.12.2026 (2) – Mehrere Teile mit Negativ-Aufnahme (Taschen im Raster, Teil 2 mit Auswahl)

Nutzer: „für die Negativaufnahme eine Funktion, um mehrere Teile und mehrere Aufnahmen zu fräsen … Teil 2 soll darauf
reagieren … wählbar, welche Modelle ich bearbeiten möchte“. Plan vorgestellt, Nutzer: „genau dein plan passt“.
- **Lücke gefunden:** „Mehrere Teile – nur das Modell“ war bei mehreren Aufspannungen ganz aus (`modelCopiesAllowed`
  verlangte `!p.sides`) → Brett mit mehreren Armen + Rückseite ging nicht. Jetzt erlaubt in Aufspannung 1; folgende
  Aufspannungen bearbeiten ein Teil: `deriveSide` schneidet das Rohteil auf Umriss des ersten Teils + halber Abstand zu.
- **Mehrere Taschen** (`nestTile` in `src/core/nest.js`): Tiefenbild einer Tasche im Raster wiederholt (Abstand Rand zu
  Rand `multiGap`, Standard 6 mm), ein Block; `info.tile = { nx, ny, px, py }`. Haken „Mehrere Taschen“, Anzahl X/Y
  (beim Einschalten wie die Teile auf Seite 1), Abstand; Erklärzeichnung `nestMulti`. Abbildung Teil → Aufnahme
  zentral in `nestMap` (zwischengespeichert; Nullpunkt Teil 2 = Tasche 1, Anzeige „Teil“ = je Tasche ein Teil).
- **Teil 2:** mit „Nullpunkt der Aufnahme“ und mehreren Taschen → `copiesOn`/`copyOffsets` liefern die gewählten Taschen
  (Versatz i·px, j·py) – gerechnet/geprüft wird Tasche 1, NC wiederholt die Bahnen je gewählter Tasche (wie „Modell mit
  Rohteil“). Gruppe „Teile in der Aufnahme“: Knopf je Tasche (Anordnung von oben), „Alle“, mindestens eins an; Auswahl
  `nestSel` je Aufspannung (bei den Nullpunkt-Schlüsseln, gespeichert). NC-Fenster nennt „Teile in der Aufnahme: n von m“.
- Tests: `tests/nest.js` (3 × 2 Taschen: jede gleich tief, Raster = Tasche + Abstand, ein Block, Haken aus = wie vorher);
  neu `tests/ui-nest-mehrfach.cjs` (Seite 1 zwei Teile, Aufnahme 2 Taschen, Teil 2: Rohteil nur ein Teil, **Zapfen jedes
  gewählten Teils liegt in NC-Koordinaten genau auf dem Taschenboden** – unabhängig von der Rechnung, NC beide / nur
  Tasche 2 um den Taschenabstand versetzt, Prüfung ohne Verletzung, Seite 1 behält zwei Teile, Speichern/Laden).
- **Neu: Modell skalieren** (Nutzerwunsch, Bild der Seitenknöpfe): Knopf an der Seite → Fenster X/Y/Z in %, Größe in mm,
  Haken „Alle Achsen gleich“. Umsetzung: `m.stretch` (Faktoren je Dateiachse), `m.origRaw` = Netz der Datei, `m.orig` =
  gestrecktes Netz (alles andere unverändert). X/Y/Z im Bild → Dateiachse über die Drehung (`stretchAxes`). Nur in der
  ersten Aufspannung (gilt für alle). Speichern (Netz der Datei + Faktoren), Verlauf (Rückgängig), `sideKey` mit Faktoren.
  Nachgebessert (Nutzer: „wie bei Orca Slicer“): je Achse auch die Größe in mm eingebbar (mit Haken alle im gleichen
  Verhältnis). Test neu `tests/ui-skalieren.cjs` (alle gleich, einzeln, mm mit/ohne Haken, Zurücksetzen, Adaptiv ohne Verletzung, Rückgängig/Wiederholen,
  Laden, gedreht um Z 90°: X im Bild gestreckt, Aufspannung 2 gesperrt).
- **Problem melden nach Vorbild SolidCraft** (Nutzer: „feedback funktion … von solidcraft abschauen“). SolidCraft
  0.53 ist ein fertiges Programm ohne Quelltext – nur die Oberflächentexte im Programm angesehen (Report a problem:
  Typ Bug/Feature/Question, Titel, „What were you trying to do?“, Anhänge mit „Show what is sent“: Screenshot der
  3D-Ansicht, Modell, System info, Log, Failed operation details, Crash report; „Closed unexpectedly“ beim nächsten
  Start), eigene Umsetzung, kein Code übernommen. Unterschied: SolidCraft schickt an einen eigenen Server (private
  Tickets); Frezari bleibt bei „sendet nichts selbst“ → GitHub-Formular im Browser. Neu: Art Fehler/Idee/Frage
  (`frage.yml` neu, `details` in `fehler-melden.yml`), Beschreibung → Feld `was`, Anhänge Systemangaben (mit Grafikkarte
  aus WebGL), Protokoll (40 Zeilen, jetzt auch Hinweise), Angaben zur Operation, Bildschirmfoto (Zwischenablage, Strg+V),
  Projekt-Kopie (`saveProjectCopy`), Knopf „⚑ Problem melden“ unten rechts, Markierung `laeuft.json` im Datenordner
  (unerwartet beendet / Oberfläche abgestürzt → Hinweis mit „Melden …“; im Test nur mit `FW_TEST_CRASH`).
  Tests: `ui-fehler-melden.cjs` erweitert, neu `ui-absturz.cjs` (3 Starts: Absturz → Hinweis → normal beendet → keiner).
- **GitHub (Nutzer: „Ja, sicher mal das bitte“):** main geschützt – nicht löschbar, kein force push, gilt auch für
  Admins; direktes Pushen bleibt erlaubt (kein Pflicht-PR, keine Pflicht-Prüfung). Zweig `release-pruefung` gelöscht.
  Dependabot-PRs #1/#2 bleiben offen (nicht ungeprüft übernehmen).
- **„Innen bearbeiten“ ließ Teile des Blatts unbearbeitet** (Nutzer, zweimal mit Bild; Projekt `OP.fwk`: Blatt mit Rand
  5,1, Boden 4,2, Adern, erhöhte Flächen 5,1, Schrift 7,8, Rohteil bis 8, nur innen, Bereich Umriss + 4 mm, Bohrungen
  ignorieren bis Ø8): Nachgerechnet – über Zacken, Rand, erhöhten Flächen blieb das Rohteil in voller Höhe (8).
  Ursache `filterRule` (nur innen): Säule über einer Tasche zählte nur, wo die Fräserspitze (CL samt Aufmaß) unter der
  Überlaufhöhe liegt. Jetzt `enclosedCols` (region.js): je Tasche, in die der Fräser hineinkommt, der ganze Bereich
  innerhalb ihres Randes am Modell (Hc, Überlaufhöhe des Modells) – Zacken, Rand, erhöhte Flächen; Fräsermitten
  mindestens R vom Außenbereich weg. Dazu die **Wandbahn je Ebene** (opAdaptive, Konturen CL = z): bei nur innen/außen
  sind Stellen der anderen Seite wie Wände – sonst lief sie außen um das Teil (Einfahr-Rampe und Schnitte außerhalb,
  im Flansch-Test gefunden). Irrwege: Umriss an CL gemessen (um R zu weit außen), Wände ganz weg (erhöhte Flächen
  blieben stehen). Ergebnis am Projekt: ganzes Blatt bis Randhöhe/Boden geräumt, außen 0 abgetragen.
  **Rest durch Einstellung:** „Bohrungen ignorieren bis Ø8“ füllt die 6–8 mm breiten Felder zwischen Adern und erhöhten
  Flächen auf (Schließen mit Ø8) → dort nur bis 5,1. Ohne den Haken (oder kleinerer Ø) wird alles geräumt; übrig dann nur
  zwei Stellen < Ø3,175 + 2 × 0,1 (Hinweis kommt) und 0,1 Bodenaufmaß („Ebene Böden“ beim Schlichten aus).
  Test `tests/sides.js` „Rand + Rinne“: Rand, Rinne, breite erhöhte Fläche innen bis Randhöhe (vorher 8), außen 8,
  außerhalb des Umrisses 0 mm³; Flansch-Test (24.11.) weiter grün.
- **Neue Auswahl „Innen fräsen“** (Reiter Bereich, nur bei nur innen; Nutzer: bei anderen Modellen räumt „innen“ jetzt
  unnötig flache Flächen, Bild Pleuel): `boundary.innerMode` = `pocket` (nur Taschen, **Standard** = Verhalten bis
  02.12.), `free` (dazu enge Ausläufer, nur freie Zellen unter der Überlaufhöhe), `all` (auch Rand und erhöhte Flächen,
  Fräsermitten ≥ R vom Außenbereich). `enclosedCols(…, walls)` rechnet beide Flutungen; die Erosion um R gilt immer am
  Umriss mit Rand (sonst bei `free` 247 mm³ außerhalb im Test). Pleuel2 nur innen: pocket = nur Augen, free = Augen +
  Kerben am geteilten Auge, all = zusätzlich Teil des Schafts bis 9,5 (daher nicht Standard). Blatt `OP.fwk`: braucht `all`.
  Test `sides.js`: alle drei Stufen (Rinne, breite Fläche, außen 0 mm³). Erklärbild `innerMode`.
- **GitHub-Hinweis „nur starke KI-Modelle“** (Nutzer): README DE/EN (Mitentwickeln/Contributing), AGENTS.md (oben,
  DE/EN: mindestens Claude Opus 5.5 oder gleich stark; auf schwächerem Modell nichts ändern), CONTRIBUTING.md DE/EN;
  dort auch „Problem melden“ statt „Fehler melden“.
- **Restmaterial im Rechteck fuhr übers ganze Blatt** (Nutzer, Bild: Rest T3 Ø2, Bereich „3D-Modell-Umriss + 3 mm“ und
  Rechteck um „Viktor“, rechnete ewig, Bahnen außerhalb): Alle ＋-Formen wurden vereinigt → Umriss = ganzes Blatt.
  Jetzt ist der Umriss (`silhouette: true`) die äußere Grenze und die übrigen ＋-Formen/Flächen wählen darin aus
  (Schnittmenge) – in `regionMasks`, `centerMargin`, `pointInRegion` (region.js); Hinweistext im Bereich. Nachgerechnet
  am Projekt: Rest 2292 Schnittpunkte, 0 außerhalb des Rechtecks, Laufzeit 4,1 statt 63,4 min. Test `tests/region.js` 4.
- **Restmaterial „tut nicht wirklich den Rest weg“, unnötige grüne Linien, rechnet ewig** (Nutzer, Bild Rechteck um
  „Viktor“; Projekt OP.fwk: Op 1 Adaptiv Ø2 Aufmaß 0,1, Schlichten nur Wände (**Böden aus**), Op 2 Rest Ø2 Aufmaß 0,05,
  „Bohrungen ignorieren bis Ø8“). Nachgerechnet (scratchpad rest2/restop.mjs, pieces.mjs: Stücke und Abtrag je Stück):
  vorher 402 Stücke, **372 tragen < 0,01 mm³ ab** (247 Schrupp-Punkte à 0,06 mm auf Z 7,85 mit Verbindungen dazwischen,
  117 leere Schlichtrunden), 4,1 min, Rechnen 110–130 s. Ursachen und Abhilfe:
  1. Schruppen nahm das Bodenaufmaß der vorigen Op (0,1) bis aufs eigene (0,05) ab → `restMin` (opAdaptive, nur
     `restFromPrevious`): Material nur > Aufmaß + „Rest ignorieren unter“ (minThickness) über dem Modell (max(Hc, Hk) –
     Rasterzellen an Kanten) und > minThickness über der Ebene; in M, Wandumlauf, Nachräumen.
  2. Leere Bahnstücke: `keepSeg` in emitSegs, laufend gegen den aktuellen Stand (vorab gegen den Ebenen-Anfang ließ
     Stücke drin, die ein früheres schon leer gemacht hatte); Verbindungen/Helix davor fallen mit weg, „unten bleiben“
     danach → Abheben (transit/enterAt, sicher).
  3. Wandbahn beim Schlichten zählte Material bis R + ½ Zelle (Rasterreste außerhalb des Fräsers) → bei Rest R − ½ Zelle.
  4. Großer Rest im Innenraum eines Buchstabens: kommt von „Bohrungen ignorieren bis Ø8“ (zugefüllt) → neuer Hinweis
     bei Rest (computeOperation), statt des falschen „Fräser kommt nicht hin“. Ohne den Haken: Rest 273 → 3,7 mm².
  5. Rechenzeit: 118 von 129 s in `centerMargin` (Umriss mit 1452 Ecken, jede Abfrage über alle Kanten) →
     `polySdFast` (Kanten-Eimer, exakt gleich: 220 000 Zufallspunkte Abweichung 0, Bahnen bitgleich): 21 s.
  Ergebnis am Projekt (Haken aus): 53 Stücke, Schruppen ohne leere, Laufzeit 3,9 min, erreichbarer Rest 273 → 3,7 mm².
  Mit Haken an: Rest nur Schlichten der Wände, Hinweis zur Bohrungs-Einstellung. Neuer Test `tests/rest-nur-rest.js`
  (Schriftzug „O“/„L“, Ø6 → Ø2 im Rechteck, gleicher Fräser = 0 Stücke, Hinweis). Bestehende Rest-Tests grün.
- `npm test` vollständig (02.12., mit Umriss als Grenze und Rest-Korrekturen): **2345 OK, 0 FEHLER**. Lokal committet, nicht hochgeladen (Nutzer testet noch).
- **Offen für morgen** (Nutzer: „naja aber wir machen morgen weiter“, Bild nach Haken „Bohrungen ignorieren“ aus):
  Rest im Rechteck 20,7 × 48,5 um „Viktor“ ohne Modell-Umriss: 3,6 s, 4933 Bewegungen, 5:19 min, Helix im „o“ –
  Nutzer noch nicht zufrieden: im Bild weiterhin viele verstreute Bahnen (rote Eilgänge, blaue Schlichtstücke) über
  die ganze Fläche. Hinweise: „86 mm Wand nicht geschlichtet (Bahn läge bis 1,5 mm im ausgeschlossenen Bereich)“,
  „31 mm² passt nicht (< 2,1 mm)“. Nächster Schritt: Projekt neu einlesen (OP.fwk, Op 2 so wie gespeichert), Bahnen
  nach Art zerlegen (Schruppen / Wandumlauf / Schlichten Wände / Böden), prüfen, welche Schlichtstücke nichts abtragen
  oder nur das 0,1-Bodenaufmaß nehmen (Böden-Schlichten bei Rest nur dort, wo Rest geräumt wurde?), und die Eilgänge
  dazwischen. Ziel des Nutzers: nur der Rest, schnell, keine unnötigen Wege.
- **„wtf“ Bild Blatt 16 h** (außen + innen, Umriss + 3 mm, Ø2, Optimale Last 0,1 mm, Zustellung 4): kein Fehler –
  Stand HEAD und neu bitgleich (4 822 466 Bewegungen, 970,7 min, davon 4,07 Mio. Rampen/Helix: 4 mm tief mit Ø2 je
  Eintauchen). Mit Last 0,5: 151 min, 428 000 Bewegungen. Vorschlag an Nutzer: Ø3,175 Last 0,4–0,6 Zustellung 2,
  Umriss ≥ 6 mm, Ø2 als Rest. Offen (Nutzer gefragt): Warnung bei sehr kleiner Optimaler Last.
- `npm test` vollständig (02.12., mit „Innen fräsen“, Mehrfach-Aufnahmen, Skalieren, Problem melden): **2327 OK, 0 FEHLER**.

## 02.12.2026 – Schlichten: dünne Gabelzinken oben nicht geschlichtet, Wandaufmaß neben Innenecken stehen geblieben

Nutzer (Bild, Drohnenrahmen `Body1`, Adaptiv mit Schlichten, T21 Ø3,175, Aufmaß 0,3/0,3, Schlicht-Bahnabstand 3,
„nur senkrechte Wände und ebene Böden“): „die dünnen Bereiche … werden in der Realität nicht geschlichtet … an der Ecke
bleibt ein ganz kleiner Bereich übrig, zwei drei Zehntel“.
- **Nachgemessen** (Scratchpad: Einrichtung abgegriffen, Adaptiv neu gerechnet, alle Bewegungen durchs Rohteil, Rest
  gegen das mit dem Schaftfräser Erreichbare = Höhenkarte max-/min-gefiltert mit dem Fräserkreis): drei Fehler.
  1. **Gabelzinken oben** (Zinke nur 1,41 mm breit, Oberseite z 6): alle 16 Zinkenenden mit 0,3 mm Aufmaß (Rest-Ring
     für „nicht erfassten Boden“ lag knapp unter der Kuppe des Abstandsfelds → zerfiel in Ein-Zellen-Krümel, die
     `emitFloor` als „kürzer als 0,5 mm“ verwirft). Jetzt: Erreichen die Ringe (ohne Krümel) die Stelle nicht ganz,
     Zelle für Zelle tiefer (bis R), bis Ringe die ganze Stelle mit dem Fräser überdecken; erreicht schon die erste
     Höhe nichts, wie bisher.
  2. **Innenecke Arm/Zinke (Wand)**: An 2 von 8 Armen 0,3 mm Wandaufmaß über die volle Höhe (Streifen am Arm ~8 mm +
     unter der Zinke). Der Eckpunkt der Wasserlinie (Fräser berührt beide Wände) ließ sich nicht projizieren, blieb
     vor der Ecke, galt bei „nur senkrechte Wände“ nicht als steil → null → beide angrenzenden (langen, geraden)
     Wandstücke fielen weg. Jetzt `project`: Punkt frei, Modell auf der Innenseite → bis zur Berührung hineinschieben.
  3. **Gerades Stück neben Innenecke** (im Prüfmodell): Bereichsprüfung `segOk` versetzte die Prüfpunkte mit der
     Normalen des Anfangspunkts (an der Ecke die Winkelhalbierende, schräg zum Stück) → Punkte in der Wandzelle →
     Stück fiel weg. Jetzt zusätzlich eine Zelle senkrecht zum Stück prüfen.
- Ergebnis am Projekt: Zinkenoberseiten und Wandstreifen weg, keine Bauteilverletzung, kein Eil-/Verbindungsgang ins
  Material (wie vorher), Rampen nur in Material. Laufzeit 97,40 → 98,22 min. Übrig nur Bohrungen (macht die
  Helix-/Bohr-Op) und die Innenrundungen R 1,59 (Fräser kommt nicht hin, wird gemeldet).
- Gesehen: 3 neue senkrechte Einstiege der Wandbahn in der Innenecke (z 2, 0,3 mm Wandaufmaß im Fräserkreis) – Regel
  „schmaler Rand ≤ ¼ R → senkrecht“ (17.10.), vorher wurde dort gar nicht geschlichtet.
- Test: `tests/finish.js` „dünne Gabelzinken“ (4 Arme, Zinken 1,414 mm, Einstellungen wie Nutzer): alter Code
  oben ~12 mm², Wand ~33 mm² → FEHLER; neu 0 / 0,2 mm².
- `npm test`: 2260 OK, 0 FEHLER („Alle Tests bestanden“). Commit (nicht gepusht, kein Release – Nutzer: Update später).
- **Neu auf Wunsch: Negativ-Aufnahme „Innenecken am Teil gerundet“** (Haken, Standard aus; Bild: Zinke/Arm-Ecke der
  Aufnahme). Seite 1 mit rundem Fräser gefräst → Teil hat Rundungen in den Innenecken, die Tasche (scharf) passte dort
  nicht. `nestDepth(…, partR)`: Tiefenbild schließen (diskMax, dann Minimum) mit Radius R – genau was ein Schaftfräser
  von oben stehen lässt; vor Spiel und Freistichen. Radius: automatisch = kleinster Fräser der Wandbearbeitungen von
  Seite 1 (Schlichtfräser, falls an; ohne Bohren/Gewinde/Fase/Gravieren/Laser/Planen), Fräser aus der Bibliothek oder
  eigener Radius (`partRoundR`, `partRoundCustom`). DE/EN, HANDBUCH. Tests: `tests/nest.js` (L-Absatz: Rundung tief,
  daneben unverändert), `tests/ui-nest.cjs` (Haken, automatisch R = Fräser des Teils, eigener 2,5, aus).
  Eigene Erklärzeichnung `nestPartRound` (Draufsicht: Teil mit Rundung in der Tasche, rot die scharfe Ecke, die anstößt).
  Hinweis Nutzerprojekt 1404_v2: auf Seite 1 nur „Planen“ → Automatik findet keinen Wandfräser (richtig), Hinweis zeigt es.
- **Neu: Anzeige „Teil“** (nur in der Negativ-Aufnahme, Haken oben rechts neben Modell/Rohteil/…): das echte Teil von
  Seite 1 gewendet in der Tasche, halb durchsichtig (`viewer.setGhost`, Abbildung wie `nestOriginFor`). Test: liegt im
  Block, ragt oben heraus, über dem Taschenboden; Haken aus/an; zurück zum Teil kein Geist, Haken verborgen.
- **Neu: Reiter Teil 1 | Aufnahme | Teil 2** (mit Aufnahme): Reihenfolge der Arbeit, Bezeichnung „Teil 1/2“ statt A1/A2,
  Knopf „+ Teil 2“ legt die Rückseite gewendet wie in der Aufnahme an (`createSide2(flip)`, eigene Operationen; Nullpunkt
  aus der Aufnahme wie bisher). Ohne Aufnahme unverändert (A1, A2, +). Test in `tests/ui-nest.cjs`.
- **Neu: Auswahl im Bild ohne Zwischenschritt** (Nutzerwunsch): Fase „Manuell“ und Kontur „folgt angeklickten Kanten“
  starten die Kantenauswahl sofort (kein Klick auf „Kanten im Bild wählen“ mehr nötig). Solange gewählt wird, steht unten
  in der Ansicht eine Leiste mit Anzahl („2 Kante(n) gewählt“) und „✓ Auswahl fertig“ (auch bei Bohrungen anklicken);
  der Fertig-Knopf oben im Hinweis entfällt dort. Tests: `ui-chamfer.cjs`, `ui-kontur-kante.cjs`.
- **„Werkzeug 21 einspannen“ nach der Aufnahme:** Nutzerfrage. Ursache: In der Aufnahme schruppte Adaptiv mit T25 Ø1,
  Schlichten war auf T21 Ø3,175 eingestellt (Nutzer: „mein Fehler“). Wie es dazu kam: gemerkte Werte der Adaptiv-Op
  (T21, Schlichten = T21 = gleicher Fräser) → Fräser auf T25 gewechselt → Schlichtfräser blieb T21. Jetzt: Fräserwechsel
  nimmt das Schlichten mit, wenn es vorher denselben Fräser hatte; Merken speichert „gleicher Fräser“ als leer. Baum zeigt
  „T25 + T21“ bei eigenem Schlichtfräser (Titel mit Name). Test `ui-memory.cjs`.
- **Sicherheit vor dem NC-Code** (Nutzer wählte aus 6 Vorschlägen 1 und 3): (1) Beim Klick auf „NC-Code“ liegt über dem
  NC-Fenster zuerst die Werkzeugübersicht: je Werkzeugwechsel Nummer, Ø groß, Kreis in Größe des Fräsers, Name und
  Operationen; Marken „größter/kleinster Fräser“, „eigener Schlichtfräser“; „✓ Stimmt so – weiter“ / „Abbrechen“.
  (3) Im NC-Code vor jedem Werkzeugwechsel `(Werkzeug T21: … - D3.175 mm - fuer …)` (alle Postprozessoren, `runPost`).
  Test `ui-smoke.cjs`.
  Nachgebessert (Nutzer): Operation mit zwei Fräsern in eigenem Rahmen („Adaptiv: 2 Fräser in einer Operation“, Zeilen
  mit Marke SCHRUPPEN/SCHLICHTEN), zwischen den Fräsern „⇅ Werkzeugwechsel“; hinter jeder Ausräum-Strategie die Rolle
  („Schruppen“, „Schlichten“, „Schruppen + Schlichten“); Haken „Diese Übersicht nicht mehr anzeigen“ (wieder an:
  Einstellungen → Allgemein, `SETTINGS.ncToolCheck`). `ui-alle.cjs`: alle 11 Operationsarten, Adaptiv mit eigenem
  Schlichtfräser, Seite 1 und 2 – jede Operation genannt, Fräserfolge = Werkzeugwechsel im NC-Code, Rahmen für die
  Operation mit zwei Fräsern.
- **Schlichtfräser voreingestellt = Schruppfräser** (Nutzerwunsch, Sicherheit): `finishToolId` wird nie gemerkt (auch
  nicht aus älteren Merk-Daten), mit eigenem Schlichtfräser auch nicht dessen Schlicht-Schnittwerte (`finOwn`). Ein
  anderer Schlichtfräser bleibt in der Operation frei wählbar. Test `ui-memory.cjs`.

## 01.12.2026 (2) – Drohnenrahmen: unnötige Zickzack-Rampen im Adaptiv, „1 mm zu tief“ geprüft

Nutzer (Bild, Projekt `Drohnenrahmen-1505-Motor.fwk`, 8 Arme, Hartholz, T21 Ø3,175, Zustellung 5, opt. Last 2): „ein
paar Mal durchs Material durchgefahren … an manchen Stellen unnötigerweise wieder Rampen“, später: „so einen Millimeter
tiefer als es sollte … kann sein, dass das Holz gewölbt war“.
- **Nachgemessen** (Skripte im Scratchpad: Einrichtung und Compute-Nachricht aus dem unsichtbaren Programm abgegriffen,
  jede Bewegung gegen das mitlaufende Rohteil): keine Bauteilverletzung, kein Eilgang/keine Verbindung durch Material
  (nur tangential am Rasterrand, ≤ 0,06 mm), kein Schnitt tiefer als 1,25 × Zustellung. **Tiefster Punkt = Unterkante
  des Teils** (Rohteil-Oberkante −10 mm, Nullpunkt oben vorne links); nur Helix-Bohren −0,3 und Bohren −0,5 mm darunter
  (eingestellter Durchbruch). 1 mm zu tief kommt also nicht aus dem Programm → Holz gewölbt/nicht plan aufgelegt oder
  Antasten.
- **Fehler gefunden:** 32 Zickzack-Rampen im Schruppen (je ~36 mm, zusammen 1,2 m Rampenvorschub), Fräserkreis innen
  ohne Material, nur der Rand (0,1–0,8 mm) streift eine stehende Wand. Ursache `enterAt` Schritt 2 (seitlich von freier
  Stelle anfahren): `okSeg` prüft die Strecke bis zum Bahnanfang im erlaubten Bereich A; der Bahnanfang (Wand-/Nachräumbahn)
  liegt aber genau auf der Zellgrenze neben der letzten erlaubten Zellmitte → jede freie Stelle fiel weg (bei
  Seitenaufmaß < 0,75 Zelle, hier 0,05 < 0,135). Jetzt: Strecke nur bis 0,75 Zellen vor dem Bahnanfang in A, Bahnanfang
  selbst in A oder höchstens 0,75 Zellen neben einer erlaubten Zellmitte (`nearA`, wie die Bahn selbst).
- Ergebnis am Projekt: 32 → 0 Rampen im Schruppen, Rampenweg 1255 → 73 mm (übrig: 4 echte Rampen im Schlichten in die
  Gabel-Reste), Laufzeit 33,16 → 32,44 min, 123 697 → 115 302 Bewegungen; keine Verletzung, keine schnelle Bewegung durch
  Material, größte seitliche Eindringtiefe weiter ≤ 2,1 mm (wie vorher).
- Gesehen, nicht geändert: Schlichten taucht an 4 Stellen senkrecht 4 mm neben Restmaterial ein (Rand ≈ 0,25 mm im
  Fräserkreis) – gewollte Regel „schmaler Rand ≤ ¼ R → senkrecht statt Rampe“ (17.10.).
- Versucht und verworfen: Helix ohne Spirale, wenn innen frei – griff hier nie (die Rampen kamen aus `zigzagIn`).
- GitHub (Nutzerwunsch: deutlich zeigen, dass KI-generiert): „About“-Text kürzer, beginnt mit „KI-generiert (Claude)“
  (per `gh repo edit`, sofort sichtbar); README oben DE/EN ein Hinweis-Kasten „KI-generiert“.
- Test: `tests/einfahren.js` „Gabel-Arme“ (3 Arme mit Gabel, Ø3,175, h 0,18): alter Code 10 Rampen/363 mm → FEHLER,
  neu 0.
- `npm test`: 2225 OK, 0 FEHLER (Gabel-Arme-Test lief mit). Commit 888ce73, gepusht. Noch kein neues Release.

## 01.12.2026 – Release 1.1.0 mit automatischer Update-Suche, Pakete auf echten Rechnern gebaut und geprüft

Nutzer: „bringe den neuen Release raus und ab da soll es automatisch funktionieren … mindestens einmal die Woche …
auf allen Systemen Windows Mac Linux … prüfe auch, ob es wirklich funktioniert“. Vorher gefragt: Bekommen die 21
Nutzer von 1.0.0 das mit? → Nein: Pakete 1.0.0 (gebaut 18.11.) haben die Update-Suche noch nicht (kam am 30.11.).
- **ERGEBNIS: Release v1.1.0 veröffentlicht (01.12., 04:04 UTC, „Latest“)**, Lauf 46572304311 von main (Commit 30ae468):
  alle 4 Paket-Jobs + release + alle 4 „Nachprüfen“-Jobs grün. Nachprüfen = Paket aus dem Release geladen wie ein
  Nutzer: als 1.0.0 getarnt meldet es von selbst „Frezari 1.1.0 ist erschienen“ mit dem richtigen Paket, Download
  HTTP 200; mit echter Version „1.1.0 ist die neueste Version“. WebGL + Grundtest auf Windows, Linux, Mac Apple-Chip;
  Mac Intel (Prüfrechner ohne GPU): Start + klare Meldung + Update-Suche OK, Grundtest übersprungen.
  Lokal vorher `npm test`: 2223 OK, 0 FEHLER. Die Prüf-Downloads erhöhen die Download-Zahlen um ein paar.
  Ab 1.1.0 merken alle Nutzer neue Versionen selbst; die 1.0.0-Nutzer müssen 1.1.0 einmal von Hand holen.
- **Update-Suche automatisch:** keine Frage mehr; `updateCheck` null (nie eingestellt) = an, false = aus (Schalter
  „Automatisch nach neuen Versionen suchen“). Beim Start und per Zeitgeber alle 3 h: suchen, wenn letzte Suche ≥ 1 Tag
  her → täglich, auch wenn Frezari tagelang offen bleibt. Erster Start (Sprache/Rundgang): erst nach 30 min.
  Hinweis wird nicht doppelt geöffnet. AGENTS-Regel „nur nach Zustimmung“ entsprechend geändert.
- **Gefundener Fehler Mac:** `app.isPackaged` prüft nur den Dateinamen (≠ „electron“); im Mac-Paket heißt die
  Programmdatei weiter „Electron“ → die Update-Suche wäre auf dem Mac NIE gelaufen. Jetzt `isPackaged()` =
  `app.isPackaged || !process.defaultApp` (auch für Startdatei-Argumente).
- **Pakete:** alte Bau-Skripte (Scratchpad) waren weg → neu `tools/paket/bauen.mjs` (Electron 44.7.0 laden, SHA256
  prüfen, build.files → resources/app, Linux/Windows/Mac umbenennen, Windows-Symbol+Versionsinfo per resedit 2.0.3,
  Mac plutil + `codesign --force --deep --sign -` + `--verify --strict`, ditto). LIESMICH/Startskript/Mac-Symbol aus
  den 1.0.0-Paketen übernommen (`tools/paket/*.txt`, `frezari-starten.sh`, `assets/frezari.icns`), Zeile zu Updates
  ergänzt. Dateiliste Linux/Windows = 1.0.0 (verglichen; default_app.asar-Rest gefunden und entfernt).
- **Prüfung am Paket:** `tests/paket-update.cjs` + `tools/paket/pruefen.mjs`: entpacken, unsichtbar starten,
  ui-smoke, echte Update-Suche ohne Testquelle (`FW_TEST_VERSION` spielt ältere eigene Version vor), Hinweis kommt
  von selbst, nennt das Paket für dieses System, „Herunterladen“ = richtige Adresse, HEAD auf den Download = 200.
  Lokal am Linux-Paket: alles bestanden (meldet 1.0.0 + Frezari-Linux-x64.tar.gz 129 MB; echte 1.1.0 = neueste).
- **GitHub-Ablauf `.github/workflows/release.yml`** (nur von Hand): baut auf ubuntu-24.04, windows-2025, macos-15
  (Apple-Chip), macos-15-intel, prüft dort, veröffentlicht nur bei 4× grün, lädt danach jedes Paket aus dem Release
  und prüft „1.0.0 meldet die neue, neue gilt als neueste“. Release-Text `tools/paket/release-notes.md` ({V}).
- Version 1.1.0 (package.json/-lock). README DE/EN „Neue Versionen“, HANDBUCH (automatisch + Pakete bauen), tests/README.
- Hinweis: Prüf-Downloads (HEAD/Download in den Prüfungen) zählen evtl. in GitHubs Download-Zahlen mit.
- **Erster Release-Lauf (46561844076, nichts veröffentlicht):** Windows komplett grün (Grundtest + echte
  Update-Suche ohne Anmeldung). Mac (beide): SwiftShader startet auf macOS nicht („eglInitialize SwANGLE failed“) →
  WebGL fehlt → Frezari brach den ganzen Start ab (`__fw` fehlte). Linux: Grundtest grün, Update-Suche bekam keine
  Antwort (vermutlich Anfrage-Grenze 60/h der geteilten Runner-Adressen). Korrekturen: Mac-Prüfung ohne
  FW_SOFTWARE_GL (eigene virtuelle Grafik), Update-Suche im TESTMODUS auf GitHub-Runnern angemeldet
  (`FW_TEST_GH_TOKEN`, nur aus `pruefen.mjs`; im Programm nie ein Schlüssel), Diagnosezeile bei Misserfolg.
  Release-Job veröffentlicht nur von main; Prüfzweig `release-pruefung` (per git commit-tree, HEAD unberührt).
- **Ohne WebGL (neu, für echte Nutzer):** `noWebGL()` in app.js: Meldung „3D-Ansicht konnte nicht gestartet werden“
  + Hinweise + „Fehler melden“ / „Nach Updates suchen“, automatische Update-Suche läuft trotzdem. Test
  `tests/ui-nowebgl.cjs` (`FW_TEST_NOWEBGL` → webPreferences.webgl = false; `--disable-webgl` auf der Kommandozeile
  wirkte nicht) 5/5.
- **Collada-Import (Wunsch eines Zuschauers: altes SketchUp kann nur Collada):** `src/ui/collada.js` (ColladaLoader
  von three.js; Einheit → mm, up_axis → +Z, gespiegelte Bauteile Umlaufsinn, doppelte/verkehrte Flächen weg,
  `<library_images>` vorher entfernt → nie Textur-Anfragen, kaputte Datei → klare Meldung). Überall .dae ergänzt
  (Dateiauswahl, Startdatei, Tooltips, Rundgang, Hilfe, i18n). Test `tests/ui-collada.cjs` 27 Prüfungen, 29 s:
  SketchUp-artig (Zoll, Bauteile, gespiegelt, zweiseitig, Textur), Blender-artig (Meter, Y oben), Fehlerfälle,
  **eigenes FreeCAD-Prüfteil** (`tests/data/pruefteil-freecad.py`, Platte 80×50×15, Tasche R4, 4×Ø6, Fase 1; Export
  STL + DAE über pycollada 0.9.3 in FreeCAD 26.3): STL / FreeCAD-DAE / Zoll-DAE je 2580 Dreiecke, 52498 mm³,
  144585 Bewegungen, 19295 mm Schnitt, keine Bauteilverletzung. 400 000 Dreiecke (19 Bauteile) laden in 2,2 s.
  Blender 5.2 hat keinen Collada-Export mehr. Kommt mit in 1.1.0 (noch nicht veröffentlicht).
- Eigener Fehler: Warte-Schleife mit `pgrep -f "…run-all.js"` fand sich selbst → ~80 min Leerlauf nach Testende.
  Künftig Hintergrund-Tests nur mit run_in_background starten (Benachrichtigung beim Ende).

## 30.11.2026 (6) – Mehrere Teile: jedes zweite Teil um 180° drehen, Abstand am echten Umriss

Nutzer (Bild: 4 schmale Teile mit Gabelkopf oben und Ring unten nebeneinander): „nicht effizient … Funktion, die die
Orientierung vom Teil z. B. 180 Grad dreht, dann kann man die Teile kompakter aneinander bringen“.
- `p.copies.flip`: 'none' | 'x' (jede zweite Spalte) | 'y' (jede zweite Reihe) | 'xy' (schachbrettartig); gedreht um die
  Mitte des Modell-Rechtecks. Versätze sind jetzt `[dx, dy, gedreht]`; `repMesh`, `copyOpData` (Formen, Punkte, Kanten,
  Bohrungen werden mitgedreht), Bild (`setCopies(…, center)`, Gruppe um π gedreht) folgen.
- **Abstand jetzt am echten Umriss** (sonst bringt Drehen nichts – das Rechteck bleibt gleich): `src/core/arrange.js`.
  Umriss in Streifen quer zur Richtung (bis 800 Streifen), je Streifen kleinste/größte Lage, jedes Dreieck exakt auf den
  Streifen zugeschnitten (Sutherland–Hodgman). Nötiger Versatz = max über Streifenpaare (hi_L − lo_R + √(g² − d²)),
  d = kleinster Querabstand der Streifen → eher etwas zu groß, nie zu klein. Paare (ungedreht/gedreht) in beiden
  Reihenfolgen, schräge Nachbarn werden geprüft (Reihen notfalls weiter auseinander). Für rechteckige Teile identisch
  mit vorher (Lochplatte 70/48 mm). Einschränkung: je Streifen gilt die Lücke innerhalb des Teils als voll – seitlich
  offene Aussparungen werden nicht ineinandergeschoben.
- Ziehen/Verteilen/Füllen arbeiten mit dem Versatz; der passende Abstand per Bisektion (`gapForPitch`). Beim Ziehen zeigt
  die Statuszeile jetzt den Versatz je Teil (Abstand erst beim Loslassen ausgerechnet – spart Rechenzeit je Mausbewegung).
- Feld zeigt „ohne Drehen“ zum Vergleich. Neue API `__fw.api.loadMesh(Dreiecke, Name)` für Tests.
- Test `tests/ui-kopien-modell.cjs` +8 Prüfungen (Pfeil Kopf 30 mm, Schaft 4 mm: Versatz 33 → 20 mm, Fläche 129 → 90 mm,
  Bild gedreht, Ausräumen lässt den gedrehten Kopf stehen, Prüfung ohne Verletzung, Verteilen mit Drehen).
- Idee (nicht gebaut): jede zweite Spalte zusätzlich in Y versetzen (Teile mit zwei breiten Enden, wie beim Nutzer).

## 30.11.2026 (5) – Mehrere Teile in einem Rohteil (nur das Modell kopieren, Pfeile ziehen)

Nutzer (Bild: schmales Teil in großem Rohteil 150 × 200): „Funktion, mit der ich das 3D-Modell kopieren und entlang
einer Achse herausziehen kann, damit sich die Teile gleichmäßig verteilen, wenn das Rohteil nicht mitkopiert werden
soll … auch in der zweiten Achse, X und Y … bequem und übersichtlich“.
- Neu: `p.copies.mode` = `'model'` (nur das Modell, alle Teile in einem Rohteil; Standard beim Einschalten) oder
  `'stock'` (wie bisher: je Teil ein Rohteil, Bahnen kopiert). Alte Projekte ohne `mode` bleiben `'stock'`.
- **Warum Netz vervielfachen statt Bahnen kopieren:** Bahnen eines Teils in einem großen Rohteil räumen auch dort aus,
  wo die Nachbarteile stehen – kopiert würden sie die Nachbarn zerfräsen. Deshalb bekommt der Rechner das Netz
  n-mal (`repMesh`, Original zuerst, Dreieck t von Teil k = t + k·T), `partTris` und `modelBox` über alle Teile; alle
  Operationen, Simulation und Prüfung sehen alle Teile (bewährt: so macht es auch Fusion mit gemusterten Körpern).
- Auswahl am ersten Teil gilt für alle (`copyOpData` vor `postMessage('compute')`): Flächen (Dreiecksnummern + k·T),
  Bohrungen (`holeData`), Kontur-ab-Kante (`edgeChains`), Fase (`edgePick`/`edgeSkip`), Bereichsformen, Gravurpfade.
  Regel: nur was im Feld des ersten Teils liegt (bis halbe Lücke über das Teil hinaus), sonst unverändert.
- Bedienung: Anzahl X/Y, Abstand (Modellkante zu Modellkante), Knöpfe „↔ Im Bild ziehen“ (TransformControls am letzten
  Teil, ohne Z-Pfeil; ziehen → Abstand = Strecke/(n−1); bei n = 1 zieht der Pfeil ein zweites Teil heraus; Vorschau
  mit Abstand in der Statuszeile), „Gleichmäßig verteilen“ (Rand rechts/hinten wie links/vorne), „Rohteil füllen“.
  Hinweise: ragt aus dem Rohteil, kleinster Fräser passt nicht zwischen die Teile, sehr viele Dreiecke (> 4 Mio.).
- Änderung der Teile/Abstände → alle Operationen `ver++` + neue Einrichtung (`copiesSetupChanged`); Rückgängig erkennt
  die Geometrieänderung (`geo()` enthält die Kopien bei mode 'model').
- `S.gizmoKind` ('stock'/'copies') trennt die Rohteil-Pfeile von den Kopie-Pfeilen (gleiche TransformControls).
- Nicht bei mehreren Aufspannungen, Negativ-Aufnahme, 4-Achs (Hinweis im Feld). **Offen:** mehrere Aufspannungen mit
  Kopien im Rohteil (die Kopien müssten mit `sideMapper` in jede Lage abgebildet werden).
- Test neu `tests/ui-kopien-modell.cjs` (29 Prüfungen: Lochplatte in Rohteil 200 × 150, 2 × 2 Teile: Bohrungen an
  allen 4 Teilen, Ausräumen lässt das 4. Teil stehen – vorher 7772 Schnitte in dessen Feld, danach 0 –, Prüfung ohne
  Verletzung, Pfeile, Rückgängig, Verteilen 70/60 mm, Füllen 3 × 3, Speichern/Laden, Umschalten).
  `tests/ui-kopien.cjs` wählt jetzt ausdrücklich „Modell mit Rohteil“ und rechnet danach neu.

## 30.11.2026 (4) – GitHub-Tests: Grafik geht jetzt, 7 Gruppen noch rot (langsamer Rechner, andere Schrift)

Lauf 46467674053 (nach SwiftShader-Lösung): WebGL läuft, aber 7 von vielen Oberflächengruppen rot. Ursachen:
- **Zeitüberschreitung** (Rauchtest, Bedienung, Englisch): GitHub-Rechner 4 Kerne + Software-Grafik, viel langsamer.
  → alle `idle()`-Wartezeiten in tests/ui-*.cjs mit `FW_TEST_SLOW` multipliziert (ohne Variable ×1, also lokal gleich);
  Workflow setzt `FW_TEST_SLOW: '4'`.
- **Feste Wartezeiten zu kurz** (echte Wettläufe im Test, nicht im Programm):
  - ui-kern „Simulation durchspulen“: `seek()` arbeitet in Häppchen über mehrere Bilder (60000 Bewegungen je Bild) –
    `wait(300)` reichte dort nicht. Jetzt warten bis `!sim._cont && sim.seg >= timeline.length`.
  - ui-sides „Ausgangs-Rohteil Seite 2“ (NaN %): `S.startStock` kommt erst mit `setupDone` vom Worker – jetzt darauf warten.
- **Breiten-Prüfungen** (Werkzeugleiste bei 1440 px, Reiternamen ungekürzt, Auswahllisten): Ubuntu nimmt für `system-ui`
  DejaVu Sans (breiter) statt Noto Sans wie Pop!OS. → Workflow installiert `fonts-noto-core` und stellt per fontconfig
  sans-serif/system-ui auf Noto Sans.
- Offen/vielleicht: Auf Linux-Systemen mit DejaVu als Standardschrift (z. B. Ubuntu ohne Noto) ist die Werkzeugleiste
  bei 1440 px evtl. etwas zu breit (rollt dann seitlich, nichts geht verloren). Schrift mitliefern wäre eine Lösung.
- npm test lokal: 2156 OK, 0 FEHLER. Hochgeladen.
- Lauf 46504749927 danach: nur noch 2 Gruppen rot (Werkzeugleiste bei 1440 px, Fase + Bedienung), obwohl Noto Sans
  aktiv war. Gemessen: lokal braucht die Leiste 1162,7 px von 1164 px – nur 1,3 px Luft, jede Schriftabweichung (andere
  Noto-Version, Windows/macOS) schiebt sie über den Rand. Lösung: bei ≤ 1500 px Beschriftung 10 px statt 10,5 px
  (`letter-spacing: -0.01em`) → 1134 px, 30 px Luft. Optisch kaum Unterschied.

## 30.11.2026 (3) – Kontur übersichtlicher: außen/innen, Bohrungen ignorieren, Kantenliste nur einmal

Nutzer (Bild Drohnenrahmen, Kontur ab Kante mit ~25 Kanten): „unübersichtlich … mir fehlt ein Haken für Innen- und
Außenbearbeitung, Löcher ignorieren … wenn ich die Kanten manuell anklicke, erscheinen sie in mehreren Fenstern“.
- Ursache Mehrfachanzeige: Gruppe `special: 'profileEdges'` stand in drei Reitern (Bereich über renderBoundary, Höhen
  „Tiefe ab Kante“, Bahnen „Kanten“). Jetzt: Liste (mit eigener Tiefe je Kante, ✕) nur im Reiter Bereich; Reiter
  Höhen nur die gemeinsame „Tiefe ab Kante“ + Anzahl (neu `profileDepth`/`renderProfileDepth`); Bahnen ohne Liste.
- „Kontur folgt“, „Fräser fährt“, „Welche Wände“ standen zusätzlich im Reiter Bahnen (Gruppe Zustellung) → dort
  entfernt, nur noch im Reiter Bereich.
- Neu im Reiter Bereich bei „Wänden des 3D-Modells“: Haken „Außen bearbeiten“/„Innen bearbeiten“ (→ `op.side`
  outer/inner/all, neu `none`) und mit innen „Bohrungen ignorieren bis Ø“ (`ignoreHoles`/`holeDia`, Felder gab es schon
  in defaultOp; Kern: Innenschleife auslassen, wenn größte Ausdehnung der Mittelbahn + 2·(R + Aufmaß) ≤ Ø).
  Haltestege bei `none` ausgeblendet.
- Tests: einfach.js (Lochplatte: bis Ø6 → Ø5 aus, Ø6,8 gefahren; außen+innen bis Ø8 → nur Außenkontur; ohne → alle;
  none → keine Schnitte), ui-kontur-kante.cjs angepasst und erweitert (Höhen ohne Liste, Bahnen ohne „Kontur folgt“,
  Haken, Berechnung). Beide grün. Voller `npm test`: 2156 OK, 0 FEHLER, „Alle Tests bestanden“. Hochgeladen (Nutzerwunsch).

## 30.11.2026 (2) – GitHub-Tests rot: keine Grafik auf dem Testrechner

Nutzer zeigte Actions-Lauf #1 „Failure“. Ursache (Log): alle 46 Oberflächen-Gruppen brechen sofort ab mit
„WebGL2 blocklisted“ / „Error creating WebGL context“ → `__fw is not defined`. GitHub-Rechner haben keine
Grafikkarte, Chromium sperrt dort die Mesa-Software-Grafik. Rechenkern-Gruppen waren alle grün.
- Lösung: `main.cjs` – nur mit `FW_TEST` **und** `FW_SOFTWARE_GL`: `use-angle=swiftshader`,
  `enable-unsafe-swiftshader`, `ignore-gpu-blocklist`. Workflow setzt `FW_SOFTWARE_GL=1`. Das fertige Programm und
  normale Tests sind unberührt. Lokal geprüft: ohne Variable NVIDIA, mit Variable „SwiftShader driver“, `__fw` da.
  Voller `npm test` mit FW_SOFTWARE_GL=1 lokal: 2143 OK, 0 FEHLER, „Alle Tests bestanden“.
- Dependabot hat 2 PRs geöffnet (three 0.187.0, electron 45.5.0) – nicht übernommen, erst nach eigener Prüfung.

## 30.11.2026 – Repo öffentlich gemacht

Nutzer: „veröffentliche das cam prog auf Github“. Hinweis gegeben: 112 alte Commits tragen die private Mailadresse
als Autor; angeboten: Geschichte bereinigen / neues Repo. **Nutzer wählte ausdrücklich „einfach öffentlich“.**
- Vorher geprüft: Mailadresse steht in keiner Datei (nur in Commit-Metadaten), keine Zugangsschlüssel in der ganzen
  Geschichte. Mit hochgeladen: „Fehler melden“ + Abschottung, Update-Suche, .github (Vorlagen, Tests-Workflow,
  Dependabot), CONTRIBUTING, SECURITY. Kurz nachgeprüft: ui-update 24/24, ui-fehler-melden 33/33 (mit
  FW_TEST_STRICT=1 wie in run-all – ohne die Variable scheitern 4 Prüfungen absichtlich), ui-smoke 7/7; voller
  `npm test` vom 24.11. 2143 OK (Code seitdem unverändert).
- Danach: Sichtbarkeit public, Labels „fehler“/„idee“, private Sicherheitsmeldungen eingeschaltet. Update-Suche
  (updateRepo MSproduktion/Frezari) ist damit erreichbar; die Pakete 1.0.0 haben sie noch nicht → erst mit 1.1.0.

## 28.11.2026 – Warnhinweise professioneller formuliert

Nutzer: Warnkasten (Haftung) und 4-Achs-Hinweis „ein bisschen professioneller formulieren und überall korrigieren“.
- Neu: „Haftungsausschluss: Die Nutzung erfolgt auf eigenes Risiko. Es wird keine Haftung und keine
  Gewährleistung übernommen …“ („soweit gesetzlich zulässig“ auf Wunsch des Nutzers wieder entfernt) und „4-Achs-Bearbeitung im Teststadium: … noch nicht umfassend erprobt …
  Sicherheitsabstand, reduzierter Vorschub, Not-Halt in Reichweite“ (sachlich, ohne „ich“/„du“).
- Geändert: README (DE + EN, Warnkästen oben + Lizenztabelle), HANDBUCH 4-Achs-Abschnitt. Release-Text v1.0.0
  geändert. **Hochgeladen 28.11.:** Commit bc0b539 (nur die Warntexte, aus dem HEAD-Stand gebaut; die übrigen
  offenen Änderungen bleiben lokal), gepusht, Release-Text v1.0.0 auf GitHub aktualisiert. AGENTS.md Zeile 47 bleibt (Entwicklerregel).
  In der Oberfläche selbst gibt es diese Texte nicht. LIESMICH in den Paketen: beim nächsten Paketbau mit übernehmen.

## 24.11.2026 (2) – Update-Suche (wie SolidCraft), noch nicht hochgeladen

Nutzer: „Wie wird es bei SolidCraft gemacht? … erstmal analysieren und recherchieren, dass alles direkt funktioniert –
ich kann es schwer testen.“

- **SolidCraft (ausgewertet aus der installierten AppImage 0.47.0 und `~/.local/share/solidcraft/app.ron`):** fragt
  `https://api.github.com/repos/tangency-labs/solidcraft/releases/latest` (Repo öffentlich), höchstens einmal am Tag
  (`update.last_check/next_check`, `rate_limited_until`, `remind_after`, `skipped`), erkennt die Installationsart
  (AppImage, Flatpak, Snap, deb, rpm, msi, portable zip, dmg, „managed“) und tauscht nur die AppImage selbst aus; sonst
  Download/Release-Seite öffnen. Schalter `SOLIDCRAFT_UPDATE_CHECK`, eigene Quelle `SOLIDCRAFT_UPDATE_FEED`.
- **Für Frezari gewählt: nur Hinweis + Download im Browser** (kein Selbst-Austausch): Mac-Paket ist nur ad-hoc
  signiert (electron-updater/Squirrel.Mac braucht Apple-Signatur), Windows/Linux sind ZIP/tar-Ordner (laufende .exe
  lässt sich unter Windows nicht ersetzen), nichts davon hier am echten Gerät testbar. Der Hinweis ist überall gleich
  sicher und hier vollständig prüfbar.
- Geprüft: private Repos antworten ohne Anmeldung mit 404 (MSproduktion/Frezari → 404). `releases/latest` liefert
  laut GitHub keine Vorabversionen → Frezari liest `releases?per_page=10` und nimmt die höchste Nicht-Entwurf-Version.
  Ohne Anmeldung 60 Anfragen/Stunde (Header x-ratelimit-*). Echte Anfrage aus Electron (`net.fetch`) geprüft:
  privates Repo → „missing“, öffentliches Repo gelesen und ausgewertet.
- Umsetzung: `main.cjs` `checkUpdate()` (+ `fw:updateCheck`, `fw:updateOpen` öffnet nur Adressen unter
  `https://github.com/<updateRepo>/` aus der zuletzt gefundenen Version), `package.json` `updateRepo`, `appInfo` mit
  `packaged`/`updates`; `src/ui/update.js` (Frage als Meldung, Hinweisfenster, Überspringen, einmal am Tag),
  Einstellungen → Allgemein (Schalter + „Jetzt nach Updates suchen“), Hilfe „Nach Updates suchen“, Englisch,
  HANDBUCH-Abschnitt, AGENTS-Regel (Ausnahme vom „nichts ins Internet“). Test `tests/ui-update.cjs` 24/24 OK,
  `npm test` 2143 OK, 0 FEHLER. Nicht committet (liegt mit „Fehler melden“ zusammen ungepusht).
- **Offen / Entscheidung Nutzer:** Repo öffentlich machen oder eigenes öffentliches Download-Repo (dann nur
  `updateRepo` ändern). Wirkt erst ab dem nächsten Paket (v1.0.0 beim Freund hat die Funktion noch nicht);
  Release-Tag muss größer als die Paketversion sein (`package.json` version dann z. B. 1.1.0).

## 24.11.2026 – Adaptiv „nur innen“ räumte außen (Rampen am Kurbelgehäuse 08a)

Nutzer: Screenshot Kurbelgehäuse 08a (Projekt `Dokumente/Fräswerk projekte/12ccm-08a_…fwk`), Adaptiv mit „Außen
bearbeiten“ aus, trotzdem lange magentafarbene Rampen außen an den Gehäuseseiten über den Flanschlaschen.

- **Ursache (Programmfehler, nicht die Einstellungen):** `filterRule` (region.js), Zweig „nur innen“: Die Säule über einer
  Tasche zählt als innen, entschieden am Modell `Hc` (Hc < Überlaufhöhe). Nach „Bohrungen ignorieren bis Ø8“ blieben am
  Rand der Schraubenlöcher Ø5,5 in den Laschen 272 Rasterzellen als „Grube“ übrig: Zellmitte im Loch (Hc = leer),
  vorsichtiges Raster Hk = Laschenhöhe → von `fillClosedHoles` nicht erfasst. Die Luft darüber bis zur Rohteil-Oberseite
  galt so auf jeder Ebene als innen → Ausräumen dort, Einstiege als 1°-Zickzack-Rampen neben der Gehäusewand.
- **Korrektur:** `filterRule(A, Hc, grid, z, rule, CL)` – die Säulen-Regel nutzt jetzt die Werkzeughöhenkarte (CL) des
  Fräsers samt eigener Überlaufhöhe: Es zählt nur eine Tasche, in die dieser Fräser tiefer als bis zum Rand hineinkommt.
  Raster-Gruben und zu enge Taschen fallen weg. Übergeben in ops.js (Adaptiv/Rest, 2×), ops2.js (3D-Tasche), finish.js.
- Messung am Nutzerprojekt (gleiches Raster wie im Programm, Mitschnitt der Einrichtung, ohne Schlichten):
  Rampen außen 412 408 → 0, Schnitte außen 15 426 → 0, außen abgetragen 40 791 → 0 mm³; innen 38 986 → 38 927 mm³,
  Rest über dem Modell innen 2 526 → 2 530 mm³; Bahnpunkte 671 631 → 212 246.
- Test: `tests/sides.js` neuer Block „nur innen, Flansch mit Löchern“ (Block mit Tasche, Rohteil 4 mm darüber, 4
  Laschen-Ringe Ø5,5): alter Code 10 896 Bahnpunkte / 2 861 mm³ außen (FEHLER), neu 0 / 0.
- Tests: `npm test` 2119 OK, 0 FEHLER. Commit cf8d53b (nur die Korrektur + dieser Abschnitt) auf GitHub main gepusht.
- Offen: Nutzer muss die Operation neu berechnen (gespeichertes Ergebnis ist noch das alte). Release-Pakete v1.0.0
  enthalten die Korrektur noch nicht (neu bauen nur auf Wunsch).

## 21.11.2026 – README zweisprachig (Deutsch oben, Englisch unten), gestrafft

Nutzer: „Dupliziere alles und mach unten alles nochmal auf Englisch … wiederholungen oder unnötige absätze … ausführlich
aber nicht so lange gezogen“. GitHub hat keinen Sprachumschalter; üblich sind Sprachlinks oben.

- Oben „**Deutsch** · [English](#english-version)“, ab `# English version` die vollständige Übersetzung mit eigenen
  Sprunglinks und Rücklink `[Deutsch](#frezari)`. Knopfnamen im Englischen wie in `src/ui/i18n-en.js`
  (Import model, Plan automatically, Verify result, Blank, Report a bug …).
- Gestrafft: kurzer englischer Absatz oben entfällt; Haftungsausschluss nur noch einmal ausführlich (Warnung oben),
  in Spenden/Lizenz nur Verweis; 4-Achs-Warnung nicht doppelt; Datenordner/Sprache/Beispielteil unter „Beim ersten
  Start“ zusammengefasst (galt für alle, stand vorher unter „Quellcode“); CONTRIBUTING und PR-Prüfung nach
  „Mitentwickeln“; Bedienungstabelle und Testzeilen der Tabelle zusammengelegt.
- Bilder nur einmal (deutscher Teil); der englische Abschnitt „Pictures“ erklärt sie und verlinkt nach oben.
- DE 260 Zeilen (vorher 293), EN 235. Kein Test liest das README.
- **Online (Nutzer: „ich habe gemeint auf der github seite“):** Commit a5ccb3c auf main gepusht, aber eine Fassung
  **ohne** „Fehler melden“/„Report a bug“ und ohne CONTRIBUTING-Satz, weil diese Teile noch nicht hochgeladen sind
  (nur der Index wurde gesetzt, die Arbeitsdatei behält alles → `git diff README.md` zeigt genau diese Teile).
  Release-Notizen v1.0.0 zweisprachig (Englisch unter `---`), About-Text des Repos DE / EN.

---

## 19.11.2026 (2) – „Fehler melden“ über GitHub · Abschottung gegen fremde Dateien

Nutzer: „report a bug … das die bugs bei github landen damit die comunity das weiterentwickeln kann so das ich nicht
involviert bin cyber sicherheitstechnisch“, danach „mach das und durchdenk nochmal alles wie das richtig wäre“.

**Entscheidung (bewährt, wie VS Code „Report Issue“):** Frezari öffnet nur den Browser mit einem vorausgefüllten
GitHub-Formular; der Nutzer schickt selbst mit seinem Konto ab. Kein Token im Programm (wäre auslesbar → Spam/Missbrauch),
kein eigener Server (müsste der Nutzer betreiben). Prefill über Feld-`id` laut GitHub-Doku („the `id` is the canonical
identifier for the field in URL query parameter prefills“).

- `src/ui/bugreport.js` (neu): Fenster aus Hilfe → „Fehler melden“; letzte 8 Fehlermeldungen (window error,
  unhandledrejection, rote Toasts) ohne Ordnerpfade; „Auf GitHub melden“, „Angaben kopieren“, „Bekannte Fehler
  ansehen“, „Vertraulich melden“ (Security Advisory). DE + EN.
- `electron/main.cjs`: `fw:report` baut die Adresse selbst (Repo aus package.json „bugs“, Felder gekürzt, Pfade
  nochmals entfernt, < 7500 Zeichen), `fw:appInfo`.
- **Abschottung (Electron-Sicherheits-Checkliste)**, gefunden beim Durchdenken – wichtig, sobald Fremde `.fwk`-Dateien
  an Issues hängen:
  - vorher: jeder Link ging ungeprüft an `shell.openExternal` (auch file:/andere Protokolle) → jetzt nur https.
  - vorher: `data:` in `script-src` der CSP (nur für eigene Postprozessoren) → entfernt; Posts laden über
    `app://frezari/@posts/…` (Ausbruch aus dem Ordner gesperrt). CSP zusätzlich `object-src/frame-src/base-uri/form-action 'none'`.
  - `sandbox: true` (war false), Navigation weg von app://frezari gesperrt.
  - jeder IPC-Befehl prüft den Absender (`handle()`/`on()`), `writeFile`/`openPath`/`addRecent` nur für selbst
    gewählte Pfade, `readFile` nur in Tests, Einstellungs-Namen ohne `../`.
- GitHub-Dateien: `.github/ISSUE_TEMPLATE/` (fehler-melden.yml, idee.yml, config.yml ohne leere Issues),
  `.github/workflows/tests.yml` (npm test bei jedem PR/Push, nur Leserechte, `pull_request`, Aktionen per SHA gepinnt:
  checkout v7.0.1, setup-node v7.1.0, upload-artifact v7.0.2; Ubuntu-24.04-userns-Freigabe für Electron),
  `dependabot.yml`, `pull_request_template.md`, `SECURITY.md`, `CONTRIBUTING.md`; package.json homepage/repository/bugs.
- Doku: README „Fehler melden“, HANDBUCH (2 Abschnitte + Dateitabelle), AGENTS.md „Sicherheit des Programms“, tests/README.
- Test `tests/ui-fehler-melden.cjs` (mit `FW_TEST_STRICT=1`, in run-all): 37 OK.

**Stand:** `npm test` vollständig bestanden (2117 OK, 0 FEHLER, exit 0) – mit Sandbox und neuer CSP läuft alles.
Noch nicht committet/gepusht, Pakete noch nicht neu gebaut.
- Release-Text v1.0.0: Dateinamen in der Tabelle waren nur Text (Code), nicht anklickbar → jetzt Download-Links
  (`releases/download/v1.0.0/…`, nicht `latest`, weil Vorabversionen dort nicht zählen) + Hinweis auf „Assets“. Auf GitHub ersetzt.

**Offen – GitHub-Einstellungen (Klicks des Nutzers, erst nach dem Veröffentlichen sinnvoll):** Repo öffentlich
(vorher Turbolader-Bild klären), Private vulnerability reporting + Dependabot alerts an, Ruleset für `main`
(PR + Test „test“ nötig, kein Force-Push), Actions: Freigabe für externe Mitwirkende, Labels `fehler`/`idee`,
Betreuer eintragen. Der GitHub-Lauf der Tests ist noch nie gelaufen (Repo privat, nicht gepusht) – Dauer auf
4-Kern-Rechnern geschätzt 2–3 h (Limit 330 min gesetzt).

## 19.11.2026 – Logotyp (Symbol + Name) · altes OpenCam-Repo gelöscht

- Auf Wunsch: sauberer Logotyp nur aus App-Symbol (`assets/icon.svg`, unverändert) und dem Namen „Frezari“.
  Liegt auf Nutzerwunsch NICHT im Projekt, sondern in `/media/ms/1.81tb/Video Archiv/2 Takt Motor/Frezari Logotyp/`:
  - `frezari-logotyp.svg` – dunkle Schrift (#111317) für helle Hintergründe
  - `frezari-logotyp-weiss.svg` – weiße Schrift für dunkle Hintergründe
  - je als PNG mit durchsichtigem Hintergrund in 512, 1024 und 2048 px Breite
- Schrift: Fira Sans Bold (freie OFL-Lizenz), in Pfade umgewandelt → die SVG braucht keine installierte Schrift.
  Versalhöhe = halbe Symbolhöhe, mittig zum Symbol, Abstand 0,3 × Symbolhöhe, Kerning über HarfBuzz.
  Gebaut mit fontTools/uharfbuzz/cairosvg (per `uv`, nur im Scratchpad, nicht im Projekt).
- Altes Repo `MSproduktion/OpenCam` auf GitHub gelöscht (Nutzerwunsch). Übrig: nur `MSproduktion/Frezari` (privat).

## 18.11.2026 (5) – NC-Fenster: alle Steuerungen geprüft
Nutzer wörtlich: „kannst du diesen bereich noch extensiv prüfen auf fehler und einstellungen und alles einfach alles weil
ich habe hier nur mit Markera Carvera Air gearbeitet“ (Bild: NC-Code erzeugen → Maschine wählen).
Gefunden und behoben (Carvera unverändert):
- **4-Achs simultan auf fremden Steuerungen gefährlich:** F galt dort nur für den XYZ-Weg – bei kurzem XYZ-Weg und großer
  Drehung drehte A ein Vielfaches zu schnell. Jetzt inverse Zeit **G93** (F = Vorschub / Spitzenweg am Teil, in jedem
  Satz, 4 Nachkommastellen) für LinuxCNC, Mach3/4, GRBL, Fanuc, Haas, Sinumerik; danach G94. Heidenhain und eigene
  Maschine: zeitgleicher Vorschub nach RS274 (F = f·L/d, reine Drehung f·Δa/d °/min) mit Hinweis. Carvera behält
  ihre eigene Umrechnung (rotaryFeed).
- **Vor dem Drehen der A-Achse kein Rückzug** (nur Carvera hatte G53 Z-2.): jetzt je Steuerung `retract()` –
  G53 G0 Z0 (LinuxCNC/Mach), G53 G0 Z{safeZ} (GRBL), G91 G28 Z0. (Fanuc), G53 G0 Z0. (Haas), G0 SUPA Z0 ohne D0
  (Sinumerik), L Z+… FMAX (Heidenhain), G0 Z{SAFEZ} (eigene Maschine).
- **Drehzahlwechsel in 4-Achs-Operationen** (MOVE.SPINDLE, Schlichtgang im 3+1) wurde übergangen → jetzt ausgegeben.
- Satznummern höchstens N99999 (Fanuc/Haas alarmieren darüber), danach von vorn.
- Fanuc: Kommentare in Großbuchstaben nur mit erlaubten Zeichen, Programmnummer O0001–O9999 (sonst O1001 + Hinweis),
  G43 H jetzt mit der ersten Z-Bewegung (wie Haas, `firstMoveG43`). Haas: O00001–O99999.
- Haas-Kühlung: M7 ist dort Duschkühlung (Flüssigkeit) – Luft jetzt M83/M84 (Auto Air Jet), Nebel → M8 mit Hinweis.
- GRBL: M7 ist in GRBL 1.1 ab Werk aus (error:20) → ab Werk M8, neue Einstellung „Steuerung kennt M7“; beim
  Werkzeugwechsel Hinweis „Z neu nullen“ vor M0; Hinweis, dass GRBL 1.1 keine A-Achse hat.
- Mach3/LinuxCNC: G91.1 im Kopf (I/J relativ – Mach3 lässt sich auf absolut umstellen).
- Laser nicht mehr auf Fanuc/Haas/Sinumerik (lief sonst als Spindel M4 S…), Hinweis statt Ausgabe.
- Eigene Maschine: {SAFEZ} = 5 mm über dem höchsten Programmpunkt (vorher fest Z5).
- G-Code-Leser: `G4 X1.5` (Fanuc-Verweilen) wurde als Fahrt nach X1,5 gelesen → G4 wird übersprungen.
- Neuer Test `tests/steuerungen.js` (69 Prüfungen, in run-all), `tests/posts.js`: „null“-Prüfung mit Wortgrenzen.
- Englische Texte für alle neuen Hinweise und Beschreibungen.
Nicht geprüft: echte Industriesteuerungen (Fanuc, Haas, Siemens, Heidenhain) – nur nach deren Regeln, nicht an
der Maschine; G93 ist bei manchen Fanuc eine Option.
**Stand:** `npm test` vollständig bestanden (2084 OK, 0 FEHLER, exit 0). Alle vier Pakete neu gebaut (mit Sprachwahl
und Steuerungs-Korrekturen), Mac ad-hoc signiert; Linux-Paket: ui-smoke 7 OK, ui-tour (mit `FW_TEST_TOUR=1`) 31 OK.
Release v1.0.0 auf GitHub ersetzt, Win/Mac-Zips auf dem Schreibtisch.

---

## 18.11.2026 (4) – Sprachwahl ganz am Anfang
Nutzer wörtlich: „ganz am anfang wenn das programm startet muss es eigentlich direkt fragen welche sprache das ist das
wichtigste und dann kann es weiter die erklärung fortführen Korrigiere das in allen Versionen also mac windows linux und
mac für intel.“
- Erster Start (`firstRun`): vor dem Rundgang Karte „Sprache · Language“ (zweisprachig, mittig, Stil des Rundgangs) mit
  „Deutsch“ / „English“, vorgewählt = Systemsprache (`navigator.language`), ← → / Tab wechseln, Enter wählt, Esc =
  vorgewählte; Programmtasten (Strg+Z, M) wirken währenddessen nicht. `askLanguage()` in `src/ui/tour.js`, Aufruf in
  `init()` (app.js). Gespeichert: `lang` + neue Einstellung `langAsked`. Andere Sprache → Oberfläche lädt neu, der
  Hauptprozess meldet weiter „erster Start“, Frage gilt als beantwortet → Rundgang startet in der neuen Sprache.
- Test `tests/ui-tour.cjs`: Sprachwahl zuerst, vorgewählt, Tasten gesperrt, Deutsch → Rundgang ohne Neuladen, Wahl
  gespeichert; am Ende Frage zurückgesetzt → English → neu geladen, „Welcome to Frezari“, gespeichert. Bilder angesehen.
- HANDBUCH „Starten“, README, LIESMICH (Win/Mac/Linux) erwähnen die Sprachwahl.

---

## 18.11.2026 (3) – Namensprüfung, MIT-Lizenz, Agenten-Unterlagen, GitHub neu
Nutzer wörtlich: „prüfe noch mal wirklich alles und schau dass der name überall richtig ist … auf github das ganze so
updaten dass die leute … auch mit agenten direkt weitermachen können und diese tools die ich habe für softwareprüfung …
getrennt … für die agente und für die leute … lösche lieber das was wir hochgeladen haben auf github und lade es
einfach neu hoch aber noch nicht veröffentlichen und MIT lizenz“
- Namensreste behoben: `package-lock.json` hieß noch „fraeswerk“; Programmadresse `app://opencam` → `app://frezari`
  (localStorage hält nur offene Abschnitte, geht dabei einmal verloren); Projektformat schreibt jetzt `frezari-1`,
  liest weiter `opencam-1`/`fraeswerk-1` (alle 21 Projekte in ~/Dokumente/Fräswerk projekte geprüft: 14×opencam-1,
  7×fraeswerk-1). README-Bild `assets/screenshot.png` neu (zeigte noch „OpenCam“ und altes Logo). Absichtlich alt:
  Kürzel `fw`/`FW_*`, Endung `.fwk`, Ordnerliste für die Datenübernahme in main.cjs.
- Lizenz: MIT (LICENSE, package.json, package-lock.json, README-Abschnitt neu). PolyForm Shield entfällt.
- Neu für Agenten: `AGENTS.md` (Projektkarte, Regeln, Prüfbefehle, Altlasten im Namen), `CLAUDE.md` (lädt AGENTS.md),
  Skills `.claude/skills/frezari-pruefen` und `.claude/skills/frezari-ui-test`. Neu für Menschen: `tests/README.md`
  (Prüfwerkzeuge, alle 104 Testgruppen aufklappbar). README: Abschnitt „Mitentwickeln“ mit Tabelle Menschen | Agenten.
  HANDBUCH „Tests“ verweist darauf. `.gitignore`: `.claude/settings.local.json`.
- `offen/` (Crash-Bilder 25.10., längst erledigt: falscher Fräser eingestellt) nicht mehr hochgeladen.
- Nachgeschoben (Nutzer: „auf github auch eine version für mac user … Anleitung … für Mac, Linux und Windows“):
  - Pakete von Hand gebaut wie das Windows-Zip (Electron v44.7.0, SHA256 geprüft; Skripte im Scratchpad
    `pakete/bauen.cjs`, `winbuild/build.cjs`): `Frezari-macOS-Apple-Chip.zip`, `Frezari-macOS-Intel.zip`,
    `Frezari-Linux-x64.tar.gz`, `Frezari-Windows-x64.zip`.
  - Mac nach Electron-Anleitung „Rebranding with downloaded binaries“: Electron.app → Frezari.app, CFBundleName/
    DisplayName/Identifier (de.frezari.cam, Helfer .helper…) geändert, Programmdateien heißen weiter „Electron“,
    `ElectronAsarIntegrity` entfernt (gehörte zur gelöschten default_app.asar), eigenes `frezari.icns` (Apple-Raster
    824/1024, PNG-Einträge ic07–ic14), Symlinks erhalten (zip -y). Electron-Original ist nicht signiert (kein
    _CodeSignature) → Anleitung `xattr -cr /Applications/Frezari.app`. **Nicht auf einem echten Mac getestet.**
  - Linux: `frezari` + `Frezari starten.sh` (setzt `--no-sandbox` nur, wenn das System unprivilegierte Namensräume
    verbietet, z. B. Ubuntu ab 24.04, und chrome-sandbox nicht root/SUID ist). Dieselbe Prüfung jetzt auch im
    Projekt-Startskript. ui-smoke gegen das entpackte Linux-Paket bestanden.
  - Mac-Tasten: Strg+S/Strg+O nehmen jetzt auch ⌘ (vorher nur Strg; Strg+Umschalt+S = Speichern unter ging vorher
    gar nicht, weil e.key dann „S“ ist). Test in ui-bedienung (Strg+S und ⌘+S speichern, Format frezari-1).
  - README: Installieren je System (Windows, macOS, Linux) mit Freigabe beim ersten Start, Quellcode-Start je System,
    Datenordner je System.
- Nutzerwunsch: „dass die Vierachsbearbeitung noch nicht gründlich getestet ist … und generell dass ich keine Haftung
  übernehme“ → README (Warnkasten oben + CAUTION 4-Achs, auch englisch; Punkt unter „Grenzen der Prüfung“;
  Haftungsausschluss unter Lizenz), HANDBUCH 4-Achs-Abschnitt, AGENTS.md, Release-Text. LIESMICH in den Paketen
  noch ohne 4-Achs-Hinweis (Pakete nicht neu hochgeladen).
- **Mac-Rückmeldung (Freund, 18.11.):** „Das Programm „Frezari“ kann nicht geöffnet werden.“ (Finder-Symbol, nur OK).
  Hauptprogramm ist nur linker-signiert (CodeDirectory flags 0x20002, keine Info.plist-Bindung), Bundle ohne
  _CodeSignature. Vermutung: macOS startet das veränderte Bundle ohne echte Ad-hoc-Unterschrift nicht. Anleitung jetzt:
  `xattr -cr …` + `codesign --force --deep --sign - /Applications/Frezari.app` (README, Release, LIESMICH-mac;
  Pakete noch nicht neu hochgeladen). Ad-hoc-Signieren unter Linux mit rcodesign braucht Freigabe des Nutzers
  (Download eines fremden Programms wurde blockiert). **Ergebnis beim Freund noch offen.**
- Nutzer erlaubt rcodesign: apple-codesign 0.29.0 (x86_64-linux-musl, SHA256 gegen .sha256 und SHA256SUMS geprüft,
  liegt nur im Scratchpad). Mac-Pakete jetzt **ad-hoc signiert** (Flags ADHOC, Info.plist- und Ressourcen-Slot,
  _CodeSignature/CodeResources, alle Helfer/Frameworks). Dafür bekommen die Helfer-Info.plist `CFBundleExecutable`
  (fehlt im Electron-Original, sonst signiert rcodesign die Helfer ohne Bindung). `rcodesign verify` meldet bei
  Ad-hoc „CMS error“ – laut rcodesign selbst unzuverlässig, Apple-Werkzeug fehlt hier. Anleitung: zuerst nur
  `xattr -cr`, `codesign …` als Rückfall. Pakete neu im Release und auf dem Schreibtisch. Weiter ungetestet am Mac.
- Altes Repo OpenCam: Löschen vom Nutzer erlaubt, gh-Token fehlt `delete_repo` → Nutzer muss
  `gh auth refresh -h github.com -s delete_repo` ausführen.

**Stand:** `npm run test:schnell` nach allen Änderungen bestanden (913 OK, 0 FEHLER; 60 Rechenkern-Gruppen nicht
betroffen, `src/core` unverändert; voller `npm test` davor am selben Tag 2009 OK). ui-bedienung einzeln grün.

---

## 18.11.2026 (2) – Umbenannt: Frezara → Frezari · Logo-Ordner gelöscht

Nutzer wollte erst „Frezar“ → Hinweis: spanisch „frezar“ = (Tier) Kot ausscheiden / (Fisch) laichen (en.wiktionary) →
Nutzer: „okay dann Frezari“. Geprüft: npm `frezari` frei, GitHub 0 Treffer, Websuche ohne Produkt/Firma (rumänisch
„frezări“ = Fräsarbeiten). Markenregister weiterhin NICHT geprüft.
- Überall „Frezara“ → „Frezari“, technisch `frezari` (package, app_id, `frezari.desktop`, appId `de.frezari.cam`),
  Startskripte „Frezari starten.sh/.bat“. Datenordner `~/.config/Frezari`; übernommen wird der neueste vorhandene alte:
  `Frezara`, sonst `SimpleD-CAM`, `OpenCam`, `Fräswerk`. Startmenü `frezari.desktop` (frezara.desktop entfernt, war nur
  heute), Theme-Icons `frezara.*` → `frezari.*` umbenannt. Logo unverändert (Nr. 3).
- Windows-Zip neu: `~/Schreibtisch/Frezari-Windows-x64.zip` (Frezari.exe, gleiches Verfahren, `build.cjs` im Scratchpad);
  altes `Frezara-Windows-x64.zip` gelöscht. ui-smoke gegen das Paket bestanden.
- Ordner „Frezara Logos – Varianten Nr. 3“ auf Wunsch gelöscht.
- LIESMICH.txt im Zip nennt jetzt alle alten Datenordner (Frezara, SimpleD-CAM, OpenCam, Fräswerk); Zip neu gepackt.

**Stand:** `npm test` vollständig bestanden (2009 OK, 0 FEHLER, exit 0). Nicht auf echtem Windows geprüft; Markenregister nicht geprüft.

## 18.11.2026 – Umbenannt: SimpleD-CAM → Frezara · 20 Logo-Entwürfe

Nutzer fragte nach Namen (OpenCam belegt; SimpleCAM, MyCAM, cncCAM geprüft – alle abgeraten: belegt bzw. reine
Gattungsbegriffe, cncCAM nah an US-Marke CANCAM für CNC-Fräsen). Mehrere Listen vorgeschlagen (npm, GitHub, Websuche
geprüft). Gewählt: **Frezara** (von fresa/фреза/Fräse). Geprüft: npm `frezara` frei, GitHub 1 Treffer (nichts Bekanntes),
Websuche ohne Produkt/Firma (nur ähnlich: Werkzeughersteller „Frezite“, Möbel „Frezza“). Markenregister NICHT geprüft –
Nutzer soll vor dem Veröffentlichen DPMAregister/TMview prüfen.
- Überall „SimpleD-CAM“ → „Frezara“ (Texte DE/EN, HANDBUCH, README, Kommentare, Tests), technisch `frezara`
  (package name, app_id/WM-Klasse, `frezara.desktop`, Test-Ordner), appId `de.frezara.cam`. Startskripte „Frezara starten.sh/.bat“.
  Schriftzug oben links vorerst schlicht `<b>Frezara</b>` (CSS `.lg-cam` bleibt ungenutzt) – kommt mit dem gewählten Logo.
- Datenordner jetzt `~/.config/Frezara`; beim ersten Start wird `SimpleD-CAM` (sonst `OpenCam`, `Fräswerk`) kopiert,
  Original bleibt. Ein alter Ordner zählt weiter als „nicht neu installiert“ (kein Rundgang von selbst).
- Unverändert (wie beim letzten Umbenennen): Projektformat `opencam-1`, Endung `.fwk`, Herkunft `app://opencam/`,
  Repo-Ordner, GitHub-Repo `MSproduktion/OpenCam`.
- Startmenü: `~/.local/share/applications/frezara.desktop` neu, alter Eintrag → `simpled-cam.desktop.bak`; Symbole als
  `frezara.*` kopiert (noch das Würfel-Bild).
- **Logos:** 20 minimalistische Entwürfe in `~/Schreibtisch/Frezara Logos/` (`00-Uebersicht.png`, je Entwurf ein PNG mit
  hell/dunkel + App-Symbol-Größen, `SVG/` mit Logo hell, dunkel und Zeichen allein). Schrift als Pfade (Fira Sans, Nimbus
  Sans, Liberation/Noto – freie Lizenzen), Farben wie im Programm (Blau #3d9df3, Gold #d4a03c). Erzeugt mit
  opentype.js + unsichtbarem Electron-Fenster (show:false, offscreen). Nutzer wählte **Nr. 3 „Fräser von oben“** (blauer
  Kreis, drei geschwungene Schneiden, goldener Kern; Schrift Fira Sans Medium) → Ordner gelöscht, 10 Varianten davon in
  `~/Schreibtisch/Frezara Logos – Varianten Nr. 3/` (V00 = Original, V01–V10: feiner, 4 Schneiden, 2 Schneiden, nur Linien,
  Gold, App-Kachel, kräftig, in Drehung, goldene Schneiden, mit Spänen). Schneiden per clipPath am Kreisrand abgeschnitten.
- **Endgültig: Original Nr. 3 (V00)** („der erste ist immer noch der beste … das Originale, also 0“). Eingesetzt:
  `src/ui/icons.js` ICON.logo (dunkle Kachel `lg-bg` + Zeichen, Maßstab 0,43), `assets/icon.svg` (64er Kachel rx 14,
  Zeichen 0,8), `icon.png` 512, `icon-256.png`, `icon.ico` (16–256, PNG-Einträge, selbst zusammengesetzt), Theme-Icons
  `frezara.*` (16–512 + scalable). Gerendert transparent im unsichtbaren Electron-Fenster. ui-bedienung danach bestanden,
  Werkzeugleiste hell/dunkel per Bildausschnitt angesehen. Schriftzug bleibt Text `<b>Frezara</b>`.
- **Windows-Zip neu:** `~/Schreibtisch/Frezara-Windows-x64.zip` (170 MB, Ordner `Frezara/`, `Frezara.exe` mit neuem Symbol
  16–256 und Versionsinfo per resedit 2.0.3, Electron v44.7.0 win32-x64 neu geladen und gegen SHASUMS256 geprüft;
  LIESMICH.txt nennt %APPDATA%\Frezara). Das alte SimpleD-CAM-Zip lag nicht mehr auf dem Schreibtisch. ui-smoke gegen
  `resources/app` des Pakets bestanden. Unter echtem Windows nicht getestet.
- **Stand:** `npm test` nach dem Umbenennen komplett bestanden (exit 0, 2003 OK, 0 FEHLER).
- Ordner „Frezara Logos – Varianten Nr. 3“ liegt noch auf dem Schreibtisch (Nutzer löscht ihn selbst bzw. auf Wunsch).

## 17.11.2026 (2) – Strg+Z überall (Windows-Test des Freundes) · Rundgang beim ersten Start

**Anlass:** Freund hat unter Windows getestet: Strg+Z ging in der 4-Achs-Einrichtung nicht, wenn das Teil gedreht wurde.
Nutzer: „eigentlich soll generell im kompletten programm steuerung z funktionieren und ein verlauf von mindestens 50
schritten da sein“. Danach: Rundgang beim ersten Start (nur nach Neuinstallation), Rest abdunkeln, Bereich hervorheben.

**Gefundene Stellen (Verlauf, app.js):**
- Der Stand im Verlauf enthielt **keine 4-Achs-Einrichtung** (`p.rotary`): Drehung um die Drehachse (⟲/⟳ 90°),
  Rundmaterial, Umdrehen, Achse, Maschine 3/4-Achs – nichts davon ließ sich zurücknehmen. Auch `holderD` fehlte.
- **Aufspannung wechseln, anlegen, löschen, Negativ-Aufnahme betreten/verlassen/löschen** und Modell laden haben den
  Verlauf **gelöscht** (`resetHistory`). Lage weiterdrehen, Rohteil der Aufspannung, Aufnahme-Einstellungen fehlten.
- **Tasten:** Strg+Z wirkte nicht, solange der Fokus noch in einem Feld stand – nach Haken, Auswahl oder Pfeiltasten
  im Zahlenfeld also gar nicht. Taste nur über `e.key` (andere Tastaturschriften gingen nicht).
- Änderungen in Fenstern (NC-Ausgabe: Maschine, Umkehrspiel; Fräser-Bibliothek) kamen nie in den Verlauf.
- Anzeige legte Werte an, ohne dass etwas geändert wurde (Rohteil der Aufspannung `stockSrc`, `post.props`,
  `facesEx`) → hätte leere Schritte im Verlauf erzeugt.

**Neu:**
- Eintrag = ganzer Projektstand in gespeicherter Form (`histState`: alle Aufspannungen, Aufnahme, rotary, Bibliothek …),
  dazu die Ansicht, in der geändert wurde, und das Modell als Verweis (Netz nicht kopiert). Vergleich ohne leere
  Listen/Objekte, null wie fehlend, Schlüssel sortiert (`histNorm`/`histKey`). 200 Schritte (`HIST.max`).
- Rückgängig springt in die Aufspannung/Aufnahme, in der die Änderung gemacht wurde. Gleiche Ansicht und gleicher
  Aufbau → nur Felder tauschen (`restoreLight`, Bahnen bleiben); sonst neu aufbauen wie beim Laden (`restoreHeavy`).
  3↔4-Achs zurück: wie Umschalten der Maschine. Aufnahme-Einstellung zurück: Opferblock neu.
- `undo()`/`redo()` sichern vorher den jetzigen Stand → auch eine Änderung ohne eigenen Eintrag wird zurückgenommen.
- Fenster geschlossen (`#modal` hidden, MutationObserver) → Änderungen darin = ein Schritt.
- Tasten: Strg+Z/Y/Umschalt+Z gehen ans Programm, außer beim Tippen in ein Textfeld mit noch nicht übernommener Eingabe
  (`_fwVal` = übernommener Wert). Fallback über `e.code` (KeyZ/KeyY).
- Prüfwerkzeug: `FW_HISTAUDIT=<Datei>` (nur Tests) meldet nach jedem Klick/Eingabe/Taste, ob eine Änderung nicht im
  Verlauf gelandet ist (`__fw.api.histCheck`). Lauf über alle 42 UI-Tests: übrig blieben nur Stellen, an denen die
  Tests selbst Werte direkt setzen, und Fensteränderungen (jetzt beim Schließen erfasst).
- Test: tests/ui-verlauf.cjs (echte Tastendrücke, Fokus im Feld/Haken/Auswahl, Tippen, 60 Schritte hin und zurück,
  Aufspannung anlegen/weiterdrehen/löschen, Aufnahme, 4-Achs ±90° beide Richtungen, Ø, Umdrehen, 3↔4-Achs, bis zum
  leeren Projekt und wieder vor).

**Rundgang (src/ui/tour.js):** 12 Schritte: Willkommen · Werkzeugleiste · Datei · Einrichten · Bearbeitungen ·
Prüfen/Ausgabe · links Projekt (Einrichtung, Aufspannungen, Negativ-Aufnahme, Operationen) · rechts Einstellungen ·
Mitte 3D-Ansicht · Messen/Einstellungen/Hilfe · unten Meldungen · „So gehst du vor“ (5 Schritte). Rahmen + Schatten
(Rest 50 % dunkler), Karte unter/über/neben dem Bereich, Tasten → Enter ← Esc, Strg+Z/M währenddessen gesperrt.
Erscheint nur, wenn beim Start noch kein Datenordner existiert (auch kein alter OpenCam/Fräswerk) – `fw:firstRun` in
main.cjs; wieder über Hilfe → „Rundgang starten“. Test: tests/ui-tour.cjs (`FW_TEST_TOUR=1` täuscht ersten Start vor).

**Stand:** `npm test` komplett bestanden (exit 0). Windows-Zip neu gepackt (~/Schreibtisch/SimpleD-CAM-Windows-x64.zip,
165 MB), App-Code darin = aktueller Stand, ui-smoke gegen die entpackte App bestanden. Auf echtem Windows noch nicht getestet.

## 17.11.2026 – Umbenannt: OpenCam → SimpleD-CAM · Logo-Vorschläge

Nutzer: „OpenCam ist schon belegt, umbenennen“ → nach mehreren Namenslisten gewählt: **SimpleD-CAM**. Geprüft: npm
(`simpled-cam`, `simpledcam` frei), GitHub (kein Projekt), Websuche (kein Treffer). Markenregister nicht geprüft – Nutzer soll
vor dem Veröffentlichen in TMview/DPMAregister suchen. OpenCam war belegt (SourceForge-Programm, npm-Paket, >800 Repos).
- Überall „OpenCam“ → „SimpleD-CAM“ (Texte DE/EN, HANDBUCH, README, Kommentare, Tests); technisch `simpled-cam`
  (package name, app_id/WM-Klasse, `simpled-cam.desktop`), appId `de.simpledcam.cam`. Startskripte heißen „SimpleD-CAM starten.sh/.bat“.
- **Absichtlich alt gelassen** (unsichtbar, sonst Datenverlust/Inkompatibilität): Projektformat `opencam-1` (+ `fraeswerk-1`),
  Dateiendung `.fwk`, Herkunft `app://opencam/` (localStorage hängt daran), Repo-Ordner `~/Fraeswerk`, GitHub-Repo
  `MSproduktion/OpenCam` (Umbenennen nur auf Wunsch). „OpenCAMLib“ im Text ist ein fremdes Projekt – bleibt.
- Datenordner jetzt `~/.config/SimpleD-CAM`; beim ersten Start wird `OpenCam` (sonst `Fräswerk`) kopiert, Original bleibt.
- Startmenü: `~/.local/share/applications/simpled-cam.desktop` neu, alter Eintrag → `opencam.desktop.bak`; Symbole als
  `simpled-cam.*` in ~/.local/share/icons/hicolor (noch das alte Bild).
- Logo: 8 Entwürfe in `~/Schreibtisch/SimpleD-CAM Logos/` (Artifact-Link ging beim Nutzer nicht – anderes Konto im Browser).
  **Gewählt: Nr. 5 „Würfel mit Tasche“** (isometrischer blauer Würfel, goldene Tasche). Eingesetzt: `src/ui/icons.js` (ICON.logo),
  Schriftzug „SimpleD<span class=lg-cam>-CAM</span>“ (Gold #d4a03c, hell #b07d1e, `white-space: nowrap`), `assets/icon.svg`,
  `icon.png` (512), `icon-256.png`, neu `assets/icon.ico` (16–256, für Windows; package.json win.icon), Theme-Icons `simpled-cam.*`.
  Gemessen: Werkzeugleiste passt zwischen 1481 und ~1900 px auch mit altem Namen nicht ganz (rollt seitlich, so gebaut) –
  der längere Name kostet 28 px. Test ui-bedienung prüft: bei 1600 px Schriftzug sichtbar und einzeilig.
  **Offen:** README-Bild `assets/screenshot.png` zeigt noch „OpenCam“ – neues Bild aus dem Programm machen.
- **Windows-Testpaket** `~/Schreibtisch/SimpleD-CAM-Windows-x64.zip` (für einen Freund): von Hand gebaut, ohne electron-builder:
  Electron v44.7.0 win32-x64 (SHA256 gegen SHASUMS256.txt geprüft), electron.exe → SimpleD-CAM.exe, default_app.asar weg,
  App-Dateien laut package.json `build.files` nach `resources/app`, Symbol + Versionsinfo per npm `resedit` (reines JS).
  Wine NICHT benutzen: öffnete beim Nutzer Fenster (wine-mono) – ~/.wine wieder gelöscht. LIESMICH.txt (SmartScreen-Hinweis).
  Paketinhalt unter Linux mit ui-smoke + ui-rotlage (STEP) geprüft → bestanden. Unter Windows selbst nicht getestet.
- **Gefundene Fehler:** `build.files` ohne `node_modules/three/build/three.core.js` (three ≥ r160 lädt sie) → jedes
  electron-builder-Paket wäre schwarz geblieben; ergänzt. Windows-Startskript: `)` in „(einmalig, braucht Internet)“ beendete
  den if-Block → mit `^( ^)` geschützt, CRLF. Speichern-Vorschlag: Windows-verbotene Zeichen im Projektnamen → `_` (`defPath`
  in main.cjs). Postprozessor-Vorlagen: Zeilen mit `\r?\n` trennen (Windows-Editor). Sonst geprüft und ok: Pfad-Trennung
  `[\\/]`, app.isPackaged, USB über PowerShell, eigene Titelleiste, Menüleiste aus.

## 15.11.2026 (3) – Vorschub an der Maschine deutlich kleiner als eingestellt (Pleuel2, Parallel-Schlichten F1200)

Nutzer: „Eintauchvorschub steht auf 1200, an der Maschine deutlich weniger. Korrigieren, in allen Tools nach ähnlichen
Problemen schauen.“ Untersucht am echten Projekt (Kopie, Aufnahme/Nest, Fräser T25 Ø1):
- **G-Code selbst stimmt:** Operation 3 fast nur F1200 (Carvera-Post nachgerechnet).
- **Hauptursache Operation 2 „Parallel-Schlichten“:** 4,3 m Weg mit F60 (5 %), Laufzeit 99 min. „Gleichmäßige Belastung“ nahm
  als Grenze `suggestCutting × finishFeed` – Parallel hat aber keinen Schlichtvorschub, im Projekt stand ein alter,
  unsichtbarer `finishFeed` 300 (Preset des Fräsers) → Grenze 4× zu klein. **Fix:** `loadQ3` nimmt finishFeed nur bei
  `FIN_FEED_TYPES` (adaptive, rest, pocket – nur die fahren ihn wirklich). Pleuel2 Op 2: jetzt 35 statt 99 min, F60 nur
  noch auf 0,2 m (dort steht wirklich 5,8 mm volles Material vor dem Ø1 – Adaptiv in der Aufnahme ist ausgeschaltet).
- Hinweis nennt jetzt den langsamsten Vorschub in mm/min („stellenweise nur 60 mm/min (5 %)“, 3- und 4-Achs). Neu darunter:
  „„X“ davor ist ausgeschaltet – ihr Abtrag zählt hier nicht … beim NC-Code nur die gewünschten Operationen anhaken.“
- Gespeicherte Bahnen: Kennung `fx: 2` beim Speichern; ältere Parallel/Wasserlinie/Ecken/Fase/Planen/Kontur-Ergebnisse mit
  Belastung und abweichendem finishFeed werden beim Laden verworfen (neu rechnen). Helix-Regel (vorher `bv`) = fx ≥ 1.
- **Prüfung aller Werkzeuge** (eingestellte Vorschübe 1111/333/222/2222/999/444/555 → was landet in der Bahn): Kern nutzt
  alle sichtbaren Werte richtig, aber Oberfläche zeigte nicht alle benutzten:
  Helix hatte **gar kein Vorschubfeld** (fuhr mit unsichtbarem `feed`) → „Vorschub an der Schneide“ (bore, rotBore);
  Wasserlinie nutzt `rampFeed` für Rampen, Feld war versteckt → sichtbar; 3D-Tasche nutzt `linkFeed` (Schlichtgang) → sichtbar;
  Bohren 4-Achs zeigte „Vorschub“ + unbenutzten „Eintauchvorschub“ → „Bohrvorschub“, kein Eintauchvorschub;
  Gewinde 4-Achs quer → „Vorschub an der Schneide“. Absichtlich so: Helix/Gewinde Mitte r/(r+R) langsamer; Schlichtgang
  Adaptiv taucht mit min(Eintauch-, Rampenvorschub) durch dünnes Material.
- **Maschine:** Carvera-Air-Werkskonfiguration (Community-Firmware `src/config2.default`): acceleration 150 mm/s²,
  junction_deviation 0,01, gamma_max_rate 2000. Planer nachgerechnet für Op 3: Mittel ≈ 960 statt 1200 mm/min, volle
  Geschwindigkeit auf 76 % des Wegs; kurze Eintauchwege (1 mm) erreichen nur ≈ 700. Steht im HANDBUCH. Laufzeitschätzung
  rechnet weiter ohne Beschleunigung (offen, falls gewünscht).
- Tests: load3.js (Grenze Parallel ohne finishFeed, Hinweis nennt echten Vorschub), ui-helix (Helix-/Wasserlinie-Felder),
  ui-rotbohren (Bohren/Helix 4-Achs Felder). Teststand: `npm run test:schnell` 94 Gruppen bestanden; ui-helix, ui-rotbohren, ui-lang, ui-messen, texts.js grün. An der Maschine noch nicht geprüft. Nichts committet.

## 15.11.2026 (2) – Neu: Bohren 4-Achs und Helix 4-Achs (quer zur Drehachse) · Bereich am Modell für alle 4-Achs-Operationen

Nutzer: „ich brauche noch die Tools zum Bohren/Helix in der 4-Achs-Bearbeitung und etwas Besseres für die
Bereichsbegrenzung, mach es überall rein, wo es auch Sinn macht“. (Diese Sitzung lief auf Opus 5.5 – direkt ausgeführt.)

- **Neue Operationen `rotDrill` „4-Achs Bohren“ und `rotBore` „4-Achs Helix (Bohrung fräsen)“** (Knöpfe „Bohren 4-Achs“,
  „Helix 4-Achs“ vor „Abstechen“). Bewährtes 3+1: Achse dreht die Bohrung nach oben, steht, dann die 3-Achs-Operation
  „Bohren“ bzw. „Bohrung fräsen (Helix)“ im gedrehten Rahmen. Felder wie dort (Reiter Bohrungen/Höhen/Bahnen/Schlichten,
  dieselben Schlüssel `cycle`, `peck`, `helixPitch` … – Gruppen mit `rot: true`).
- **Neue Datei `src/core/rotholes.js`**: `rotHolesIndexed` (gemeinsamer Treiber, aus `rotThreadRadial` herausgelöst;
  sortiert nach Winkel, gedrehtes Netz je Winkel zwischengespeichert), `rotHoleOp`, `rotThreadRadial` (jetzt hier),
  `radialHoleFromTris` (hierher verschoben, rotthread.js reicht weiter), `findRadialHoles` (alle Querbohrungen aus den
  Flächengruppen; Halbschalen zusammen; nur echte Zylinder mit > 145° Umfang), `fixHoleOpening` (Öffnung am ganzen
  Modell prüfen: Strahl von oben trifft an/über der Oberkante eine Fläche → umdrehen), `surfaceAt`, `manualHole`.
- **Von beiden Seiten bohren** (`bothSides`): Durchgangsbohrung (unter dem Grund kein Modell) bis 0,3 über die Mitte,
  dann A+180°, beide Male „Spitze zugeben“ – voller Ø überlappt.
- **Fehler gefunden und behoben:** (1) Futterprüfung nahm `chuckFloor` (Untergrenze 0 = Drehachse) – Bohrungen durch
  das ganze Teil (Spitze unter der Achse) galten als „zu nah am Futter“. Jetzt eigene Prüfung `chuckClash` (Futter-
  Zylinder, auch unter der Achse). (2) Öffnung einer Bohrung: „Ende weiter weg von der Achse“ stimmt nicht, wenn das
  Teil nicht mittig liegt (Lochplatte mit Zapfen) → `fixHoleOpening`. (3) „Gleichmäßige Belastung“/Eilgang-Prüfung
  (`limitLoad`) für Bohren/Helix/Gewinde quer aus: die Rundmaterial-Karte kennt keine Löcher (je Richtung nur der
  äußere Radius), meldete sonst Eilgang „im Material“ in schon gebohrten Löchern.
- **Bereich am Modell** (`regSel` = auto | edge | two | face | manual, `regEdge`, `regEdge2`, `regFace`, `regSide`,
  `regLenMode`, `regLen`, `regAddR/L`, `regContain`, `depthBy`, `minDia`) für Schruppen 3+1, Adaptiv, simultan, Umfang:
  `regionRange` (rotthread.js), `rotRegion` (rotjob.js) mit `autoL/autoR` (offene Seite wie „ganzes Teil“),
  „Fräser bleibt“ innerhalb/Mitte/außerhalb, Tiefe bis Ø. Felder in den Reiter „Bereich“ verschoben (wie bei den
  anderen Werkzeugen), Haltesteg bleibt im Reiter „4-Achs“. Alte Projekte: `regionAuto: false` → „Werte“.
  Flanken/Abstechen/Gewinde axial bekamen das nicht: Flanken hat eigene Lagen, Abstechen sitzt am Teilende, Gewinde
  hat schon seine eigene Bereichswahl.
- UI (app.js): `renderRotHoles`, `renderRotHoleAdd`, `sameHole`, `startRegionPick`, `renderRotRegionSel`,
  `renderRotDepthPick`, Gruppen-Haken `after`. Band im Bild aus `regionRange`. Prüfung: `noGouge` für Bohrungen von Hand.
  Zeichnung `rotDrill`, 3D-Hilfe `tbRotDrill`, Symbole `rotbohren`/`rothelix`, Englisch vollständig.
- **Tests:** neu `tests/rotbohren.js` (33 Prüfungen: Suchen, Tiefe Durchgang/Sackloch, beide Seiten, Helix-Radius,
  von Hand, Prüfung ohne Eilgang/Verletzung, alle Bereichsarten, Bahnen im Bereich) und `tests/ui-rotbohren.cjs`
  (Knöpfe, Suchen, Anklicken, von Hand, Rechnen, G-Code mit A 0/90/180, Umfang: zwei Kanten anklicken, Zugabe,
  Werte vorbelegt, Ø-Grenze, Englisch). `tests/ui-lang.cjs` um die neuen Knöpfe und Bereichsarten erweitert.
- **Nachtrag (Nutzer-Test am Kolben):** „Ich kann nicht mehrere Bohrungen auswählen.“ Ursache: Die Bolzenbohrung hat
  zwei Bohrungen auf derselben Achse (A 90° und A 270°, je 8,4 mm). Die zweite galt als „dieselbe von der anderen
  Seite“ und ersetzte die erste; „Alle suchen“ legte beide zu einer 25 mm langen Bohrung zusammen. Jetzt
  `sameHoleLine`: gleich nur, wenn sie sich entlang der Achse überlappen. Test am Kolben in `tests/rotbohren.js`
  (zwei Bohrungen, Helix bei A 90° und 270°).
- **Nachtrag 2:** Nutzer: „Wofür ist der Durchmesser der Bohrung? Der kommt doch aus dem Modell.“ – Das Feld gehörte nur
  zu „Bohrung von Hand“, stand aber offen unter der Liste. Jetzt eingeklappt (Schalter `mhOpen` „Bohrung eintragen, die
  es im Modell nicht gibt“), Gruppe heißt „Bohrung von Hand (nicht im Modell)“, unter der Liste der Hinweis, woher Ø und
  Tiefe kommen (Helix: Fertigmaß über „Maßkorrektur Ø“ im Reiter „Bahnen“; Bohren: Ø = Bohrer). Dabei gefunden: Schalter
  baute die Leiste nicht neu auf (`needRerender` um `mhOpen` ergänzt).
- **Nachtrag 3:** Nutzer: „Einstellungen für das Schlichten: Steigung und Aufmaß + oder −.“ Neu in der Schlichtrunde der
  Helix (3-Achs `bore` und `rotBore`, gemeinsamer Kern `opBore`): `finishPitch` (0 = automatisch wie bisher) und
  `finishStock` (je Seite, + bleibt stehen, − mehr weg; wie „Radial stock to leave“ in Fusion). Prüfung: gewolltes
  Übermaß (−finishStock, +Maßkorrektur/2) als `under` → keine Meldung „Modell verletzt“ (3-Achs-Kette und `verifyRot`).
  Test in `tests/rotbohren.js` (Steigung gemessen 0,245 bei 0,25; Radius 1,95 bei −0,05, 1,80 bei +0,1), UI-Test prüft
  die Felder im Reiter „Schlichten“; `newops`, `optimierung`, `ui-helix` grün.
- **Nachtrag 4:** Nutzer: „Aufmaß für Schruppen bei Helix auch; unnötige Einstellungen wegmachen.“ Durchgesehen:
  „Aufmaß für die Schlichtrunde“ war schon das Schrupp-Aufmaß (falscher Reiter, nur mit Schlichtrunde), „Maßkorrektur Ø“
  doppelt zum neuen Aufmaß nach dem Schlichten. Jetzt: `roughStock` „Aufmaß Schruppen (je Seite)“ im Reiter Bahnen (gilt
  immer, ohne Schlichtrunde bleibt es stehen), Schlichtrunde nur bei roughStock > 0, `finishStock`/`finishPitch` im
  Reiter Schlichten. `diaAdjust` und `finishAllow` bei Helix aus der Oberfläche; Kern rechnet alte Werte weiter
  (Verträglichkeit), Laden rechnet um (gleiches Fertigmaß; UI-Test mit gespeichertem altem Projekt). Gewinde behält
  „Maßkorrektur Ø“. Tests: rotbohren (Schrupp-Aufmaß mit/ohne Schlichtrunde, alte Einstellung gleich), newops,
  autoplan, ui-helix, ui-rotbohren grün.
- **Voller `npm test` (vor den Nachträgen 3/4):** 99 von 102 Gruppen grün, 3 mit Fehler – alle durch die neue
  Bereichswahl: Neue Operationen bekommen `regSel: 'auto'` als Vorgabe, dadurch wurde `regionAuto: false` (Tests,
  ältere Aufrufe) überstimmt → `regSelOf` nimmt jetzt „Werte“, sobald `regionAuto === false` und kein anderes regSel
  gewählt ist. `tests/ui-rotary.cjs` auf das neue Auswahlfeld im Reiter „Bereich“ umgestellt. rotary.js, haltesteg.js
  danach grün.
- **Teststand:** Nach den Korrekturen alles grün: `npm run test:schnell` 62/62, dazu rotary.js, rotbohren.js, ui-rotary.cjs, ui-lang.cjs, ui-rotbohren.cjs einzeln bestanden. (Großer Lauf davor: 99/102, die 3 Fehler – regSel überschrieb regionAuto=false – sind behoben.) Nicht an der Maschine getestet.
- **Nachtrag 5 – Helix tauchte senkrecht ein (Nutzer, Einlassbuchse, Ø13-Bohrung, Fräser Ø3,175, Zustellung 3):**
  `opBore` hat die Kreise von außen nach innen um die Zustellung verkleinert, bis ≤ 0,95 R – dabei fiel der innerste
  Kreis auf 0,01 → `PLUNGE` senkrecht ins Volle bis Z 21 (im Projekt nachgestellt: Kreise 0,01 / 1,81 / 4,81 / 4,91).
  Jetzt: innerster Kreis Helix r = 0,95 R (Ø 95 % des Fräsers, übliche Helix-Rampe), weitere Kreise gleichmäßig bis zum
  Schruppkreis, Abstand ≤ Zustellung; kein Eintauch-Zweig mehr (Bohrung < Fräser + 0,1 → übersprungen mit Hinweis).
  Einlassbuchse jetzt 1,51 / 3,16 / 4,81 / 4,91, Eintauchen nur bis 0,3 über dem Material. Gilt auch für Helix 4-Achs.
  Gespeicherte Helix-Bahnen aus älteren Projekten (ohne `bv`) werden beim Laden verworfen und neu gerechnet.
  Test: newops 3c „kein senkrechtes Eintauchen“. Danach `npm run test:schnell` (47 betroffene Gruppen), rotbohren.js,
  ui-helix.cjs, ui-rotbohren.cjs grün.
- **Offen:** an der Maschine nicht geprüft. Bohren im vollen Rundmaterial beginnt an der Rundmaterial-Oberfläche
  (vorher schruppen). Spot-„Übersicht“ (Anbohr-Größe je Bohrung) gibt es bei 4-Achs noch nicht.

## 15.11.2026 (1) – Gewinde 4-Achs: Bereich am Modell wählen · Gewinde quer zur Drehachse

**Arbeitsweise seit 15.11.2026 (Nutzerwunsch):** Fable steuert, Opus 5.5 führt aus.

Nutzer: Kante anklicken und von dort die Länge einstellen; weitere bequeme Arten, den Gewindebereich zu wählen;
Gewinde auch quer zur Drehachse (drei Achsen, Gewindefräser), dafür getrennt einstellbar; die Auswahl im Reiter
„Bereich“ wie bei den anderen Werkzeugen.

- **Kern** `src/core/rotthread.js`: `threadRange` (Gewindebereich, `thrSel` = end | edge | face | two | manual;
  gespeichert als Abstand vom rechten Teil-Ende: `thrEdge` {dx, r}, `thrEdge2`, `thrFace` {d0, d1, r}), `edgeNear`
  (Kante neben dem Klick, auch Stirnseite), `axialFaceFromTris` (Zylinderfläche um die Drehachse),
  `radialHoleFromTris` (Bohrung/Zapfen quer zur Achse: Lage, Ø, innen/außen, Drehwinkel `aDeg`), `rotThreadRadial`
  (Gewinde quer: je Bohrung A drehen, dann die 3-Achs-Operation „Gewinde“ über `computeOperation` im gedrehten Rahmen;
  `thrMethod: 'radial'`, `qHoles`, eigene Werte `qPreset`, `qDiameter`, `qPitch`, `qHand`, `qClimb`, `qPasses`,
  `qSpring`, `qDiaAdjust`, `qLengthMode`, `qLength`, `qTopOffset`). Drehen nur auf Sicherheitshöhe; Futter und
  Spannmutter werden geprüft.
- `src/core/rotjob.js`: Vorgaben und Aufruf. `src/ui/fields.js`: Reiter „4-Achs“ mit „Verfahren“ (Gewinde liegt),
  „Gewinde (4-Achs)“ (nur axial), „Gewinde quer (3 Achsen)“ (nur quer), „Übersicht“; Reiter „Bereich“ mit
  „Gewindebereich“, „Auswahl am Modell“, „Maße“, „Bohrungen und Zapfen“ (nur quer).
- `src/ui/app.js`: `startThreadPick` (Kante, zweite Kante, Fläche, Bohrung), `renderRotThreadSel`,
  `renderRotThreadHoles`, `applyThreadDia` (Ø vom Modell → M-Größe), beim Umschalten von „Gewinde liegt“ passender
  Fräser (Gewindefräser bzw. V-Fräser), Bereich als Band im Bild (`updateRotRegion`). Englisch in i18n-en.js.
- **Tests:** `tests/rotgewinde.js` – zwei Prüfungen am Test berichtigt (Zusatzgang in der Luft über der Oberkante ist
  gewollt; Mitte des zweiten Zapfens über den kleinsten Abstand statt min/max, weil der Anfahrbogen sie verschiebt).
  `tests/ui-rotgewinde.cjs` erweitert: Modell mit vier Quer-Zapfen Ø5, Reiter, alle fünf Bereichs-Arten mit
  nachgestellter Auswahl (Kante mit Kreis, Klick neben die Stirnkante, Zylinderfläche, Abstände), quer: Zapfen
  anklicken → M5, rechnen bei Rundmaterial Ø17, G-Code mit A 90; Englisch für Reiter „Bereich“ und quer. Der Tab-Test
  läuft jetzt über „Durchgänge“ (die Länge steht im Reiter „Bereich“). `tests/ui-lang.cjs`: Gewinde 4-Achs in der
  Reiter-Runde, dazu alle Bereichs-Arten und quer.
- **Teststand:** mit Eintrag (2) zusammen im vollen `npm test` geprüft (siehe dort).
- **Offen:** an der Maschine nicht geprüft. Gewinde quer setzt voraus, dass ringsum schon geschruppt ist (sonst steht
  der Gewindefräser im vollen Material); Innengewinde braucht vorher das Kernloch.

## 14.11.2026 (9) – Tab springt in den Einstellungen zur nächsten Zeile

Nutzer: „wenn ich Tab drücke, soll es auf die nächste Zeile springen“. Ursache des alten Verhaltens: Viele Felder
bauen die rechte Leiste beim Ändern neu auf (`renderProps`), der Fokus ging verloren und Tab landete irgendwo.

- app.js (nach `renderProps`): Tastendruck Tab / Umschalt+Tab in einem Feld von `#props` → Wert übernehmen (`blur`),
  Zielfeld merken (Gruppe + Bezeichnung, `TABNAV`), Fokus dorthin, Text markiert. `renderProps` ruft am Ende
  `applyTabNav()` – so bleibt der Fokus auch, wenn der Neuaufbau erst kurz danach kommt (bis 3 s, z. B. Einrichtung
  rechnet neu). Erstes/letztes Feld: Tab wie gewohnt weiter. Gilt für Operationen und Einrichtung (alles in der rechten Leiste).
- Test: ui-rotgewinde.cjs mit echten Tastendrücken (Wert tippen, Tab, Tab über Auswahlfeld, dreimal Umschalt+Tab).

## 14.11.2026 (8) – Neu: Gewinde fräsen auf der Drehachse (4-Achs), beliebiges Profil, verschiedene Fräser

Nutzer: „Gewinde fräsen, z. B. mit einem 60°-Fräser oder V-Bit, in mehreren Durchgängen, alle gängigen Funktionen“ –
dazu: „mit verschiedenen Fräsern, für beliebiges Profil“.

- **Neue Operation `rotThread` „4-Achs Gewinde“** (Knopf „Gewinde 4-Achs“ vor „Abstechen“). Kern: neue Datei
  `src/core/rotthread.js` (`threadForm`, `threadToolShape`, `threadPlan`, `rotThread`), eingebunden in rotjob.js
  (`defaultRotOp`, `computeRotOp`, `verifyRot` ohne Modell-Verletzung wie beim Abstechen), ops.js (OP_TYPES).
- **Verfahren (bewährt):** Fräser senkrecht über der Drehachse (Y 0), Teil dreht (A), X läuft je Umdrehung um die
  Steigung mit. Rechtsgewinde: X nimmt ab, wenn A zunimmt (aus „Maschine = Rx(a)·Teil“ hergeleitet, im Test im
  Teilrahmen nachgeprüft). Immer nur in einer Richtung geschnitten (Spiel der Drehachse). Jeder Durchgang beginnt am
  selben Winkel der Nut (mod 360°), Rückweg oben im Eilgang.
- **Beliebiges Profil × beliebiger Fräser:** Soll-Nut G(x) (Flankenwinkel, Tiefe, Breite im Grund) gegen die Fräserform
  p(r): größte Spitzentiefe T(u) je Lage u quer zur Nut. Probe: Bleibt beim Abfahren aller Lagen der Endtiefe (fast)
  nichts stehen → Fräser passt („pattern“: Anordnung der Endtiefe auf jeder Tiefe, radial/Flanke/wechselnd), sonst
  „stairs“ (je Tiefe ganze erlaubte Breite, Flanken in Stufen, gleichmäßige Stufen). Kleine Simulation im Achsschnitt
  lässt Durchgänge ohne Abtrag weg und liefert den Rest zum Soll.
- **Profile:** metrisch/Zoll 60° (Tiefe 0,5413 P, Grund P/4), Whitworth 55° (0,6403 P, Grund P/6), Trapez 30°
  (0,5 P + ac, Grund 0,366 P − 0,536 ac), flach (P/2 × P/2), eigenes Profil. Breite im Grund folgt aus „an der
  Flankenmitte ist die Nut P/2 breit“. Spitzer passender Fräser: den Flanken nach tiefer (metrisch spitz 0,7578 P).
- **Durchgänge:** Anzahl, abnehmend (t = D·√(k/n), im Test gleicher Spanquerschnitt) oder gleichmäßig,
  Schlichtzustellung, Leerdurchgänge, Flankenzustellung (Halbwinkel − 1°), Flankenspiel, mehrgängig, Startwinkel.
- **Sicherheit:** Modell je 0,05-mm-Scheibe abgetastet (lange Dreiecke eines Zylinders zählen in jeder Scheibe):
  Anlauf durch das Teil → weggelassen; Bund neben dem Gewinde → Hinweis; Futter oder Spannmutter am Material → keine Bahn.
  Rohteil dicker als Außen-Ø → Hinweis. „Gleichmäßige Belastung“ gilt hier nicht (Feld ausgeblendet).
- **Oberfläche:** Gruppe „Gewinde (4-Achs)“ + „Übersicht“ (Tiefe, Kern-Ø, Durchgänge, Zustellungen, Hinweise) im
  Reiter 4-Achs; jede Änderung zeichnet neu. Bahn im Bild um die Gewindetiefe angehoben (`info.viewLift`), sonst läge
  sie unsichtbar im glatten Zapfen. Fräserwahl: V-Fräser/Fasenfräser, am liebsten 60°. Icon, Hilfe-Bild (tbRotThread),
  Erklärzeichnung `rotThread`, Englisch komplett.
- **Tests:** neu `tests/rotgewinde.js` (49 OK) und `tests/ui-rotgewinde.cjs` (13 OK), beide in run-all.
- **Offen / nicht gemacht:** kegelige Gewinde (NPT), Innengewinde (geht auf der Drehachse nicht), Rundgewinde als
  eigene Norm (über „eigenes Profil“ + Kugelfräser möglich). Vorschub-Vorschlag für V-Stichel ist sehr vorsichtig
  (100 mm/min) – M6 × 10 mm dauert so etwa 15 min; an der Maschine herantasten. **An der Maschine noch nicht geprüft**
  (Drehrichtung der A-Achse, Passung der Mutter).

## 14.11.2026 (7) – Nachprüfung der Einträge (3)–(6) durch Fable 5.2 · Reiter „Schlichten“ für 3+1

Nutzer: „prüfe die Arbeit nach“, „korrigiere falls nötig“. Ergebnis der Durchsicht (Code gelesen, nachgerechnet, getestet):

- **In Ordnung (nichts geändert):** Umkehrspiel fließend (post.js `compensateBacklash`): Fenster überlappen nicht, der
  Tisch steht im Fenster physikalisch still (Antrieb läuft das Spiel ab), Rest ≤ ¼ Spiel; Schnitte näher als 0,004 mm an
  einem Bewegungsende fallen weg → höchstens 0,001 mm. Test fährt eine simulierte Maschine mit Totband. Noch nicht an
  der echten Maschine geprüft. 4-Achs-Lage (`placeOnAxis`, `rotAxisFromFace`, `rotUpFromFace`, X0 am Teil): Rechnung
  und Vorzeichen stimmen. „Außermittig“ nach der Drehung bleibt (was man im Bild bei A0 sieht) – Tipp der Drehung
  ergänzt („erst drehen, dann verschieben“), weil „beim Einspannen egal“ mit Außermittig nicht stimmt.
- **Fehler 1 (behoben): Schlichtrunde 3+1 beachtete Spannmutter und Futter nicht.** `extraFloor` galt nur im
  Schrupp-Zweig (ops.js opAdaptive). Kolben mit Ausspannlänge 7 mm: Mutter an 379 Stellen im Material, bis 1,98 mm im
  Modell. Jetzt nimmt `runFinish` die Grenze in die Werkzeug-Höhenkarte (CLc) – wie das Schruppen. Neuer Hinweis
  „Schlichten: Die Spannmutter begrenzt die Tiefe …“ (DE/EN), nur wenn dort wirklich Material stehen bleibt.
  Test in rot31schlicht.js (verifyRot: Mutter 0 Stellen, Verletzung 0).
- **Fehler 2 (behoben): „nur Schlichten“ (Schruppen aus) bei 3+1 verlor im G-Code die Drehwinkel** und nahm die
  versteckte Schlicht-Drehzahl. `opParts` (app.js) gab bei `rough === false` das Teil ohne `A` und mit `finishRpm`
  zurück (3-Achs-Regel). Jetzt: 4-Achs-Operationen immer ein Teil mit `A` und `rpm` der Operation. Bedientest
  (ui-rotlage) rechnet Schruppen + eigene Nur-Schlichten-Operation und prüft A90 und Drehzahl im G-Code; ohne die
  Korrektur schlägt er fehl (nachgewiesen).
- **Genauigkeit ehrlich gemessen:** Die „Ø5,993“ aus Eintrag (6) war der beste Punkt. Rundum (je 2°) kommt die
  Kolbenbohrung auf **Ø5,983–5,993** (nie zu groß). Der Rest kommt vom STEP-Netz (Winkelabweichung 0,25 rad in
  step-worker.js; mit 0,1 wären es Ø5,993–5,999 bei 1,8-mal so vielen Dreiecken). Import **nicht** geändert (betrifft
  alle Modelle, Rechenzeit) – offen, siehe unten. Test misst jetzt rundum.
- **Neu: Reiter „Schlichten“ für Schruppen 3+1 wie bei Adaptiv** (Wunsch aus (6)): fields.js – `isFin` kennt
  'rotRough', die Gruppen des Reiters haben `rot: true`; Gruppe „Schlichten (3+1)“ im Reiter 4-Achs entfernt. Bei 3+1
  ausgeblendet (`isRR`): Schlichtfräser, Drehzahl, Ausgangszustand, Rohmaterial am Modell, Bohrungen ignorieren.
  Dazugekommen (wirken im Kern ohnehin): Abstand Boden zur Wand, Dicke Stellen trotzdem schlichten, Zwischenbahnen
  und Stufenhöhe auf Schrägen, Leerdurchgang Böden, Knopf „Vorschlagen“. Andere 4-Achs-Operationen zeigen den Reiter nicht.
- Aufgeräumt: roughIndexed nutzt `ctxFor` auch in der Stufenschleife (doppelter Code weg).

**Offen / Fragen an den Nutzer:**
- X-Versatz der Maschine steht im Kolben-Projekt auf −1,32 mm (vorher 0,52 bzw. 1,45) – gewollt?
- STEP-Import feiner machen (Winkelabweichung 0,1 statt 0,25)? Bringt bei Bohrungen etwa 0,01 mm, kostet Rechenzeit.
  Gilt nur für neu geladene Modelle.
- Umkehrspiel fließend und 4-Achs-Lage an der Maschine ausprobieren.

**Teststand:** voller `npm test` am 14.11.2026 abends: **alle 98 Blöcke bestanden** (Exit 0). Der Lauf begann vor den Einträgen (8) und (9); die frühen Blöcke liefen also noch ohne Gewinde und Tab. Danach `npm run test:schnell` gestartet (rechnet alles neu, was von den seither geänderten Dateien abhängt, 89 Blöcke) – Ergebnis hier nachtragen. Einzeln nach (8)/(9) grün: rotgewinde (49 OK), ui-rotgewinde (16 OK), rot31schlicht, rotlage, haltesteg, rotary.js, texts.

## 14.11.2026 (6) – Kolben 3+1: Bohrung zu klein · Schlichten für Schruppen 3+1

Nutzer: Bolzenbohrung nachgemessen, „hat nicht ganz gestimmt, obwohl Aufmaß auf null“; wünscht ein-/ausschaltbares
Schlichten für 3+1. Projekt 04_Kolben_Alu: eine Seite A 90°, T2 Ø3,175, Aufmaß 0, Tiefe begrenzt 6, Raster 0,2.

- **Ursache:** 3+1 schruppt mit dem 3-Achs-Adaptiv im Raster der Einrichtung (`env.h` = „Rechengenauigkeit Schruppen“,
  0,2 mm). Wände liegen dort bis etwa eine Zelle daneben (immer zu klein, sicherer Fehler). Gemessen an der Bahn:
  Ø5,85–5,88 statt Ø6,00 (gespeicherte Bahn und Nachrechnung). Kein Fehler in Lage oder Postprozessor.
- **Neu (rotary.js roughIndexed):** je Seite nach dem Schruppen eine **Schlichtrunde** (`op.finish`), 3-Achs-Schlichten
  (`rough: false, finish: true`, finishStart 'prev', Rohteil = RadMap nach dem Schruppen) mit exakten Wandbahnen am
  Netz (MeshQuery). Gleicher Fräser und gleiche Drehzahl (kein T/S-Wechsel in der 4-Achs-Op; Post kennt in 4-Achs kein
  MOVE.SPINDLE). `op.rough === false` = nur Schlichten. Beide aus → Hinweis. Ohne Schlichten und Aufmaß < Raster →
  Hinweis „Schruppen 3+1 rechnet im Raster … Für Fertigmaß „Schlichten“ einschalten“ (DE/EN).
  Code umgebaut: `floorFor`, `append`, `ctxFor`, `sop` je Seite (vorher in der Stufenschleife).
- Vorgaben (rotjob.js): `finishDefaults` (aus ops.js exportiert) + rough true, finish false, finishSteepOnly true,
  finishSlopes false (Rundungen am Mantel = Umfang/Flanken; mit Rundungen wären es 84 000 statt 1 200 Bewegungen),
  Toleranz 0,005. Alte Projekte bekommen die Felder beim Laden (defaultRotOp).
- Oberfläche: Gruppe **„Schlichten (3+1)“** im Reiter 4-Achs: Schruppen, Schlichten, bei „an“: Wände, Böden, Rundungen
  auslassen, Vorschübe, Rampe, Zustelltiefe Wände, Leerdurchgang, Bahnabstand Böden, Aufmaß nach Schlichten, Genauigkeit,
  Gleichlauf (Texte wie 3-Achs).
- **Ergebnis Kolben** (Kopie im Programm gerechnet): 1218 Bewegungen, Prüfung ohne Verletzung, G-Code nachgemessen
  Ø5,993–5,995 (Netz der STEP-Rundung + Genauigkeit 0,005). Aufmaß 0,05 → Ø5,893.
- Tests: neu tests/rot31schlicht.js (Kolben-STEP, 10 OK, in run-all), ui-rotlage.cjs (Schalter, Felder). Auffällig im
  Projekt: X-Versatz der Maschine steht auf −1,32 mm (vorher 0,52 bzw. 1,45) – Nutzer fragen, ob gewollt.

## 14.11.2026 (5) – 4-Achs-Einrichtung: Lage und Einstellungen wie bei 3-Achs

Nutzer (Bild Kolben 4-Achs): „Mir fehlen die ganzen Einstellungen in der Vierachsenbearbeitung und Positionierung von
3D-Modellen … möglichst viele, was Sinn macht, darüber bringen“.

- **Neu in der 4-Achs-Einrichtung** (app.js renderSetup → rotPlaceGroup / rotaryGroup / rotOriginGroup):
  - Modell: Größe der Datei, **Maßstab (Einheit)**.
  - Abschnitt **„Lage auf der Drehachse“** (#rotpos-grp): Drehachse, umdrehen, **◧ Achse an Fläche** (Planfläche →
    rechte Stirnseite; Zylinder/Bohrung → deren Achse = Drehachse + Mitte aus Kreisfit; fast genau x/y/z → diese Achse,
    sonst `axis: 'dir'` mit `dir`), **Drehung um die Drehachse** (+ ⟲/⟳ 90°, **◩ Fläche nach oben (A0)**),
    **Außermittig Y/Z** (bei A0, nach der Drehung), Zurücksetzen. Projekt-Felder in `p.rotary`: dir, center, centerR,
    angle, offY, offZ, x0.
  - „Drehachse und Rohteil“: Knopf „Rundmaterial Ø … nehmen“, wenn das Teil dicker ist.
  - Abschnitt **„Werkstück-Nullpunkt (G54)“** (#rotorigin-grp): **X0 an** Stirnseite Rohteil (Vorgabe) / Teil
    (`rotOriginX`: NC-Ursprung [xPartR,0,0], Einrichteblatt, Nullpunkt-Kreuz), X-Versatz der Maschine (hierher
    umgezogen, Hinweis im NC-Fenster nennt „Einrichtung → Werkstück-Nullpunkt“).
  - Bild: 4-Achs-Netz bekommt die Flächen-Gruppen (ganze Flächen leuchten beim Anklicken).
- **Kern:** rotary.js `axisBasis`, `placeOnAxis(…, opt)` (dir, center vor dem Umdrehen gerechnet, angle um X, off danach),
  `faceAxis` (eben/rund, kleinster Eigenvektor der Normalen), `fitCircle2` (Kasa); rotjob.js `placeOpt`. Ohne neue
  Felder bitgleich wie vorher (geprüft).
- **4-Achs-Reiter der Operationen** (fields.js): Einstellungen, die der Kern nutzt, aber nicht zu sehen waren:
  Schruppen 3+1 bekommt **Aufmaß seitlich / radial** (stand fest auf 0,3!), dazu erweitert Gleichlauf, Kleinster
  Helix-Ø, Senkrechtes Eintauchen erlauben, Ebene Flächen erkennen, Rest ignorieren unter, Bahngenauigkeit, Abheben.
  Adaptiv 4-Achs: Gleichlauf, Kleinster Helix-Ø, Senkrechtes Eintauchen erlauben, Bahngenauigkeit (erweitert).
  Gleiche Bezeichnungen/Tipps wie bei 3-Achs (Übersetzung vorhanden). Vorgaben unverändert.
- **Bewusst nicht übernommen:** Stützbolzen, Mehrere Teile, Modifikationen, Lage im Rohteil (Gizmo), Rohteil drehen –
  gibt es im 4-Achs-Rechenkern nicht bzw. ergibt bei Rundmaterial im Futter keinen Sinn.
- Tests: neu tests/rotlage.js (14 OK, in run-all) und tests/ui-rotlage.cjs (Kolben-STEP tests/data/kolben.step:
  Bolzenbohrung → Achse x, Bohrung exakt auf der Achse; Kolbenboden nach oben; ⟲ 90°; außermittig; Rundmaterial;
  Zurücksetzen; Planfläche → Stirnseite; X0 am Teil; Maßstab; Englisch ohne Reste) – grün. ui-rotary.cjs: X0 am Teil →
  alle NC-X um 0,5 größer; Gruppen-IDs angepasst. texts, posts, rotary.js, haltesteg grün.

## 14.11.2026 (4) – 4-Achs X-Versatz in die Einrichtung verschoben

Nutzer: „wo ist die einstellung für x offset für 4axen“ → „kannst du das in den einrichtungs tab rüberschieben“.

- Feld **„X-Versatz der Maschine“** jetzt in der Einrichtung, Abschnitt „Drehachse und Rohteil“ (`rotaryGroup`, app.js),
  nur wenn die gewählte Maschine `rotXOffset` kennt (Carvera Air 0,52, C1 0). Speicherort unverändert
  `p.post.props[Maschine].rotXOffset` → post.js, alte Projekte und Tests ohne Umbau. Im NC-Fenster ausgeblendet
  (dialogs.js); dessen Hinweis sagt jetzt „einstellbar unter Einrichtung → Drehachse und Rohteil“. Tipp DE/EN neu.
- Test ui-rotary.cjs: Feld in #rot-grp (0,52), nicht im NC-Fenster, Hinweis nennt Ort, Änderung auf 0,3 → Projekt und
  G-Code. Grün; dazu texts, posts, ui-lang. HANDBUCH 4-Achs-Abschnitt angepasst.

## 14.11.2026 (3) – „Verfahrweg ruckartig: fährt, stoppt, fährt weiter“ = Umkehrspiel-Ausgleich

Nutzer: Bahn an vielen Stellen ruckartig, vorher nicht.

- **Ursache:** Im Projekt ist seit heute Umkehrspiel X 0,01 / Y 0,01 eingetragen (alle NC-Dateien bis 11.11. ohne, die
  vom 14.11. als erste mit). `compensateBacklash` (post.js) fügte an jeder Umkehrstelle eine 0,01-mm-Bewegung nur der
  einen Achse ein = 90°-Knick, die Steuerung bremst fast bis zum Stand. Kolben, Adaptiv: 1816 Halte im gespeicherten
  Weg (3465 winzige G1 in der heutigen NC-Datei), jede Eintauch-Helix 4 × je Umdrehung.
- **Fix (post.js, compensateBacklash neu):** zwei Durchgänge. Je Achse alle Richtungswechsel mit Bahnlänge sammeln; für
  jeden das Bahnstück um die Umkehrstelle suchen, auf dem die Achse selbst höchstens tol = max(¼ Spiel, 0,002) fährt
  (`reach`, rückwärts und vorwärts, je höchstens 10 × Spiel, begrenzt durch Eilgang/Anfang und die Nachbar-Umkehr
  derselben Achse). Ist es mindestens 4 × Spiel lang → **fließend**: Versatz läuft linear über dieses Stück (Fenster
  w0…w1, liegt auf der ruhenden Seite; Bewegungen werden an w0/w1 geteilt). Sonst **im Stand** wie bisher. Rückgabe
  `{ moves, takeups, blends }`. Hinweistext neu („… Richtungswechsel, davon … fließend … und … mit kurzem Halt an
  Ecken“), Erklärung im NC-Fenster und Englisch angepasst.
- **Gemessen** (Scratchpad kolben.mjs: gespeicherte Wege der Projekte, Maschine mit Totband simuliert):
  Kolben 0,01/0,01: Halte 1816 → 493 (1419 fließend), zusätzliche Knicke > 45° gegenüber „ohne Ausgleich“ 2546 → 39;
  Abweichung nie über 3 µm, Mittel 0,04 µm (ohne Ausgleich 3,1 µm im Mittel, bis 17). Mit 0,02 auf allen Achsen:
  Pleuel2 Adaptiv 7569 → 4319, Parallel 480 → 29, Helix 169 → 8, Kopf Adaptiv 518 → 62, Kühlmantel Adaptiv
  7866 → 2978, Kontur 198 → 8; größte Abweichung 5–7 µm (= ¼ Spiel), nichts verloren/NaN.
- Nebenwirkung: An den Umkehrstellen stehen jetzt 2–4 kurze G1 statt eines Bogens (Helix-Programm 380 → 706 Zeilen).
- Tests: tests/backlash.js erweitert (Knicke > 20° im Kreis gleich wie ohne Ausgleich; Halte im Stand ≤ Ecken; Hinweis),
  21 OK. Grün: posts, blank, einfach, texts, ui-backlash, ui-lang. HANDBUCH „Umkehrspiel“ ergänzt.
- **Offen / an der Maschine prüfen:** ob die Carvera jetzt ruhig durchfährt; die übrigen Halte liegen an echten
  Umkehr-Ecken. Falls es dort noch stört: Spiel auf 0 = Ausgleich aus. Voller `npm test` vor dem Commit.

## 14.11.2026 (2) – Kolben-OBJ: „beschädigte Fläche“ = Loch in der Datei, kein OpenCam-Fehler

Frage: Fläche im Modell `04_Kolben_Alu.obj` sieht kaputt aus – Modell oder CAM?

- **Ergebnis: Die OBJ-Datei hat ein Loch.** 4.197 Dreiecke (ungerade Zahl = nie geschlossen), 95 offene Kanten,
  alle in der Ebene Z = 8,5 (X −11,38…−4,91, Y ±10,27, 73,1 mm²). Die spiegelgleiche Fläche bei X +4,91…+11,38
  ist da (90 Dreiecke). OpenCam zeigt genau die Dreiecke der Datei, kein Lesefehler (`parseOBJ` geprüft).
- **Herkunft:** FreeCAD-Export. Im CAD-Original (`2Takt-Motor/cad/part/04_Kolben_Alu.FCStd`) gibt es die Fläche
  (Face 1), aber eine Kante daran ist leicht fehlerhaft (`BOPAlgo_InvalidCurveOnSurface`). Der Vernetzer von
  OpenCascade lässt die Fläche bei manchen Einstellungen fallen: 0,01 mm / 0,1 rad → Loch; 0,01 / 0,2 und
  0,005 / 0,1 → geschlossen. `shape.fix()` behebt es nicht.
- **Ausweg (getestet):** STEP direkt in OpenCam laden (`cad/step/04_Kolben_Alu.step`): mit Standard-Qualität
  2.296 Dreiecke, 0 offene Kanten. Oder OBJ neu exportieren mit 0,01 mm / 0,2 rad.
- Nichts am Programm geändert. **Idee, offen:** beim Import auf offene Kanten prüfen und warnen
  (gibt es bisher nicht) – ein Loch nach oben lässt den Fräser dort zu tief rechnen.

## 14.11.2026 – Maßkorrektur Ø für Helix und Gewinde · Durchsicht aller Bearbeitungen

Nutzerwunsch: „bei helix tool fehlt mir noch die aufmaß einstellung für + und − bereich falls die größe nicht passt
und für gewinde tool auch … adaptiv clearing durchschauen … schau am besten alle tools durch“.

- **Maßkorrektur Ø (+ / −)** neu als Feld `diaAdjust` bei **Helix** (Reiter Helix) und **Gewinde** (Reiter Gewinde),
  am Durchmesser: + = mehr wegfräsen, − = weniger. Helix: `rFin = hh.r + dAdj/2 − R` (alle Kreise rücken mit, Hinweis
  bei |dAdj| > 0,5). Gewinde: `threadGeometry` rechnet `adj = diaAdjust/2`; das alte `radialAdjust` (je Seite, versteckt
  unter Erweitert) zählt im Kern weiter, wenn `diaAdjust` fehlt, und wird in `loadProject` (app.js) ×2 nach `diaAdjust`
  umgerechnet. Zeichnung `radialAdjust` für beide Felder weiterverwendet. Englisch ergänzt (texts.js grün).
- **Gewinde außen, Vorschub der Mitte falsch:** stand `r / (Dn/2)` wie innen → zu langsam. Jetzt innen `r/(r+Rt)`,
  außen `r/(r−Rt)` (gedeckelt 3×). M8 außen mit Ø4,5: 1,70× statt 1,46× des Schneidenvorschubs.
- **Bohren, Durchgangsbohrung:** neuer Hinweis, wenn „Durchbohren um“ < Spitzenlänge und „Spitze zugeben“ aus (voller Ø
  kommt unten nicht heraus, nötiger Wert genannt, „vorher prüfen, was unter dem Teil liegt“). Verhalten bewusst NICHT
  geändert (tiefer bohren könnte in Schraubstock/Tisch gehen). Erklärung von „Durchbohren um“ ergänzt.
- **Durchsicht (ohne Änderung):** Adaptiv (ops.js opAdaptive + adaptive.js, Helix/Rampe/seitlicher Einstieg, Wandumlauf,
  Nachräumen, unten bleiben, Nut-Modus) – Logik stimmig; `tests/load3.js` grün: Abtragsrate höchstens 1,15× der Einstellung
  bei allen Bearbeitungen (Adaptiv 1,15, Rest 1,07, Tasche 1,12, Planen 0,92, Kontur 0,54). Bohren (Zyklen, R-Ebene, Anbohren),
  Helix (Kern zuerst, Vorschub r/(r+R), Schlichtrunde, Durchgang), Gewinde (Drehsinn/Richtung innen/außen, Abschnitte,
  Sackloch-Grund), Tasche (Ringe innen→außen, Zickzack, seitlicher Einstieg), Planen (Bahnlage, Wende, Spirale), Kontur
  (Reihenfolge, Spirale, Bogen, Haltestege), Gravur/Laser: keine Logikfehler gefunden.
- Tests: tests/newops.js 3b/3c neu (Gewinde ± und altes radialAdjust, Vorschub innen/außen, Helix ±, Hinweis groß,
  Bohrer-Spitze-Hinweis) – 55 OK. Grün außerdem: texts, tooltypes, optimierung, kern, autoplan, load3, ui-helix, ui-ops,
  ui-lang (neue Hinweise mit {0}-Platzhaltern in i18n-en.js). Offen: voller `npm test` vor dem Commit.
- Doku: HANDBUCH „Maßkorrektur Ø bei Helix und Gewinde“, Tabelle, Wege-und-Belastung-Zeile.

## 13.11.2026 – Fase: verschiedene Fasengrößen (Pleuel2) · 4-Achs X0 0,52 mm · Gewindefräser P15

- **Fase (Pleuel2, T18 Fasenfräser 90° Ø3,175, 0,4 mm, 6 Kanten gewählt):** Nutzer sieht verschieden große Fasen.
  Nachgerechnet (Projekt-Kopie, Feinsimulation 0,015 mm): alle vier Kantenzüge 0,39–0,40 mm – die Bahn ist richtig.
  Ursache: der **Spitzenabstand wurde je Kante einzeln gewählt** (0,2 / 0 / 0,45 / 0,69 / 0,93 mm): am kleinen Auge
  (Kante Z 9, Wand daneben) fuhr die Spitze 1,34 mm tief statt 0,6. Am Modell gibt jede Spitzenhöhe dieselbe Fase –
  am echten Fräser nicht (Winkel/Spitze/Kegel weichen etwas ab → andere Stelle am Kegel = andere Fase). Gegenprobe
  mit „echtem“ Fräser 88°/Spitze 0,3: alt 0,25–0,28 mm je Kante, neu 0,26–0,27.
- Fix (chamfer.js): **ein Spitzenabstand für alle Kanten**. Gewählt wird der Abstand, mit dem die größte Kantenlänge
  ganz frei gefast wird; bei Gleichstand der eingestellte (bzw. der ihm nächste). Nur eine Kante, die damit gesperrt
  wäre und mit einem anderen Abstand ganz frei geht, weicht ab (Hinweis „… brauchen einen anderen Spitzenabstand“).
  Hinweis, wenn der gemeinsame Abstand vom eingestellten abweicht. Pleuel: alle Kanten 0,2 (Spitze 0,6 unter der
  Kante), 4,54 statt 3,94 mm Kante vor der Wand nicht gefast (vorher kaufte sich der tiefere Abstand 0,6 mm Kante).
- Tests: tests/chamfer.js Teil 1 angepasst (alle Höhen = Kante − 0,7), neuer Teil 8 (Absatz vor Wand + Block: gleich
  tief; mit Sockel unter dem Block: nur der Absatz weicht ab, Hinweis; nur Block: kein Hinweis). chamfer3d, texts grün.
- **4-Achs X0 (Laufbuchse):** Teil 0,52 mm zu lang (alles zu weit links). Geprüft: G-Code X = Modell-X, Nullpunkt
  [0,0,0], kein Versatz im Programm → Ursache an der Maschine (Carvera: X-Offset beim Set Work Origin /
  rotation_offset_x). Wie vom Nutzer gewünscht: Post „Makera Carvera Air“ hat die Einstellung **„4-Achs: X-Versatz der
  Maschine“ = 0,52 mm** (`rotXOffset`, nur bei 4-Achs sichtbar, Erklärung im Dialog, Kommentar im G-Code, Hinweis in
  den Notizen). Carvera C1 und alle anderen Maschinen 0. post.js: alle X um +Versatz (zum freien Ende). HANDBUCH
  ergänzt. Test tests/posts.js (Air verschoben, 0 abschaltbar, C1/GRBL/3-Achs nicht). **An der Maschine prüfen**, ob
  das Vorzeichen stimmt (Teil muss jetzt 0,52 kürzer werden).
- **Gewindefräsen (Body1, T24):** „Fräser hat Steigung 15 mm … nicht möglich“ – im Werkzeug T24 ist Steigung 15 mm
  eingetragen (= Schneidenlänge, Tippfehler). Nutzerfehler, aber Hinweis jetzt deutlich: nennt T-Nummer, „größer als
  Fräser-Ø, sicher falsch, unter Werkzeuge Steigung 0 (Einzelprofil) oder echte Zahnsteigung eintragen“; bei
  plausibler Steigung ≠ Gewinde: „Fräser mit passender Steigung oder Einzelprofil“. DE/EN.
- ui-rotary.cjs grün (43 OK; NC-Rücklesung rechnet den X-Versatz aus dem NC-Kommentar ein, prüft 0,52).
- **Gewindefräser in der Simulation (Body1, T24):** Nutzer: Fräser und Gefrästes falsch dargestellt. Ursachen: (1) der
  3D-Umriss war ein glatter Zylinder → `toolOutline` zeichnet jetzt Hals dn + Zahn/Zähne (V-Profil, Spitzen-Ø D;
  `threadTeeth` in tools.js, gleiche Maße wie die 2D-Zeichnung), wirkt in Bild und Symbol. (2) Gewindebewegungen
  (Art THREAD) wurden in der Abtragung ganz übersprungen → in sim.js trägt der Gewindefräser jetzt entlang der
  Schraubenlinie ab (als CUT an StockSim; Loch bis Nenn-Ø bzw. Zapfen bis Kern-Ø). (3) Hinterschnitte kann die
  Höhenkarte nicht zeigen → nach der letzten Gewindebewegung je Bohrung/Zapfen legt `viewer.setSimThreads` eine
  Schraubenfläche (Kamm/Flanke/Grund je P/8, ISO-Maße aus `threadGeometry`, jetzt in tools.js, ops2.js reicht sie
  weiter) ins Loch; Zurückspulen blendet sie wieder aus (`_updThreads`, Schlüssel je Op+Bohrung). Bohrungen kommen
  über `selectedHoles` (simCtx) – `op.holeData` gibt es nur in der Rechner-Kopie. „Ergebnis prüfen“ unverändert
  (überspringt THREAD weiter, sonst Verletzung gemeldet).
- Tests: tooltypes.js (Umriss Einzelprofil/P1), ui-ops.cjs (Simulation: 2 von 2 Gewinde, Loch bei r 2,8 bis unten,
  r 3,4 unberührt, Werkzeug gezeichnet). Bilder Scratchpad gbild/g1–g3. ui-ops zeigt im Stützbolzen-Teil eine alte
  three.js-Warnung „Computed radius is NaN“ (nicht von heute, Test grün).
- **Anbohren / Vorbohren (Nutzerwunsch 13.11.2026, „mit Fasen- oder V-Fräser, Tiefe einstellbar“):** Bohren → Bohrart
  `spot`. Kern `spotSize` (tools.js): Tiefe/Ø aus Werkzeugwinkel (Fasen/V: Winkel + Spitzen-Ø; Bohrer/NC-Anbohrer:
  Spitzenwinkel), Größe als Anteil vom Bohrungs-Ø (Standard 70 %, je Bohrung), fester Ø oder feste Tiefe; begrenzt auf
  den Kegel (voller Ø, Schneidenlänge) mit Hinweis; Hinweis wenn Kegel > Bohrung. opDrill: bei `spot` keine Ablehnung
  kleiner Bohrungen, keine Stufen, kein Durchbruch/Spitzenzugabe, Start immer ab Bohrungsoberkante. UI: Felder spotMode/
  spotRatio/spotDia/spotDepth (Zeichnung `spot`), Übersicht `spotInfo` (je kleinster/größter Bohrung Ø+Tiefe), beim
  Umschalten mit Bohrer → erster Fasen-/V-Fräser/NC-Anbohrer (Toast). DE/EN. Tests newops.js 2b (6 Prüfungen), ui-ops
  grün, texts grün. HANDBUCH-Abschnitt „Anbohren / Vorbohren“.
- **Parallel-Schlichten, Bahnfolge (Nutzer, 03b_Kopf A2, Halbkugel mit Bohrung in der Mitte):** „Bereich für Bereich“
  (greedy nächstes Stück) fuhr nach der unteren Hälfte auf der oberen Hälfte bei x −2,6 los – Nachbarlinie −2,9 noch
  nicht gefräst → Fräser in voller Breite im Geschruppten (gespeicherte Bahn: 16 Starts ohne Nachbar, davon Lauf 51 so).
  Fix ops.js opParallel: Bahnstück nur erlaubt, wenn ein Stück der Nachbarlinie (gleiche Familie, ±1 Linie, überlappend
  in Linienrichtung) schon gefräst ist; erst wenn nichts mehr anschließt, neuer Bereich. Nur gerade Linien (Raster/
  Kreuz), Spirale/Radial/Offset unverändert. Projekt neu gerechnet: obere Hälfte beginnt bei 2,1 neben der Vollbahn 2,6,
  dann Vollbahnen ab −2,9; übrige „Starts“ = Einzelpunkte am Kreisrand (harmlos, wie vorher). Test
  tests/parallel-reihenfolge.js (Halbkugel R12/6 tief, Bohrung Ø5, Kugel Ø3,175, 5 Varianten + Bahn für Bahn), in
  run-all; Bohrung muss durchgehend sein (kein Modell darunter), sonst teilt sich die Bahn nicht. Gegenprobe alter
  Code: Variante Bahnabstand 0,3 zeigt genau das Nutzer-Muster (FEHLER), neu alle grün. Tipp-Text DE/EN ergänzt.
- tests/rotary.js: NC-Vergleich/Nachsimulation ziehen jetzt den Carvera-X-Versatz ab (vorher 2 FEHLER durch 0,52).
  test:schnell davor: nur diese Gruppe rot.
- tests/rotary.js nach der Korrektur grün. Offen: voller `npm test` vor dem Commit.

## 12.11.2026 (2) – Laufbuchse 3+1: zwei Ø2-Fräser gebrochen („in der letzten großen Tasche durch Material“)

- Projekt 01_Laufbuchse_Messing (Kopie im Scratchpad), Op „4-Achs Schruppen (3+1)“, T23 Ø2 Messing, 4 Seiten,
  F300, Eintauchen 4000 (!), Verbindung 4000, Zustellung 1, Tiefe 6.
- Untersucht: RadMap-Nachlauf je Bewegung, unabhängige Würfel-Simulation (0,1 / 0,05 mm, Seiten einzeln und
  zusammen), G-Code erzeugt und zurückgelesen (= Bahn), verifyRot. Seiten hängen nicht voneinander ab (A-Richtung oder
  Achsversatz erklären es nicht). Modell nicht verletzt.
- Gefunden: verifyRot meldet Eilgang im Material A180, X −19 Y −3 Z 11 (Ebene Z10, Mitte der großen Tasche): nach dem
  Abheben um 1 mm Eilgang quer durch 1 mm hohen Rest. Dazu Verbindungen mit 1400–1600 mm/min (von limitLoad nur nach
  Volumen gebremst) durch 0,2–0,3 mm Wand – ~4× dickerer Span als im Schnitt. Ursache: grobes 3-Achs-Raster (0,2) hält
  Grate am Zellrand für weg. Versuch, die Abhebe-Karte im Adaptiv-Kern auf das vorsichtige Raster Sc umzustellen:
  ohne Wirkung → zurückgenommen (ops.js unverändert).
- Fix (rotary.js limitLoad + rotjob.js): fCut = Schnittvorschub; LINK/PLUNGE/RAPID (und LEAD schneller als F) mit
  Materialkontakt (> 0,0005 mm³ je 0,3-mm-Stück) höchstens fCut, Eilgang dort → LINK. Immer aktiv (auch Belastung aus).
  Hinweis „Sicherheit: … Stücke …“ (+ i18n-en). Projekt: verifyRot 0 Ereignisse, 96 Stücke/35 mm langsamer, 32,1 min.
- Test: tests/rotload.js prüft je Operation „keine schnelle Bewegung durch Material“ + Laufbuchse-Block
  (tests/data/laufbuchse.obj aus dem Projektmodell). Gegenprobe alter Code: 37 Treffer → FEHLER; neu 0.
- Hinweis an Nutzer: Eintauchvorschub 4000 mm/min ist gefährlich (Warnung kommt schon) – auf ~100–150 setzen.
- Tests (Testprofil, nacheinander): rotload, rotary, rotadaptive, flank4, flankloop, test:schnell – alle grün.
  Impeller: 3+1 und Adaptiv je ~2200 Stücke / ~0,9 m Verbindungsweg jetzt mit Schnittvorschub. Nicht committet;
  vor Commit voller `npm test`.

## 12.11.2026 – 4-Achs: Y-Offset falsch? (01_Laufbuchse_Messing)

- Geprüft, kein Fehler: OpenCam gibt bei 4-Achs Y0/Z0 = Drehachse, X0 = rechte Stirnseite aus (post.js: Ursprung [0,0,0]).
- Modell liegt auf der Achse: Achse z der Datei, Kreis-Fit Außenmantel Mitte (−0,001 / −0,027) – Rest ist Rauschen
  durch die Schlitze; Mittelung über BBox (placeOnAxis) passt.
- Carvera (Makera-Wiki „Air 4th-axis relief“, „Adjusting Rotational Z Offset“): Y-Lage der 4. Achse fest in der
  Maschine, im Controller nur X-Offset (ab rechter Kante Spindelstock) + Y-Offset 0, Auto Z Probe an festem Punkt.
  Maschinenwert = Rotational Z Offset (Vorgabe 23) im Controller, nicht im G-Code. → HANDBUCH ergänzt.
- Y0 maschinenfest: config_ca1.json (Carvera-Community/Carvera_Controller): anchor1_y −203 + rotation_offset_y 82,5
  = MCS Y −120,5 (Air ab Werk); X: anchor1_x −291 + rotation_offset_x 41,5. Kalibrieren: M469.6 (Community-FW).
- Warum Y von Hand: Carvera Controller (Community, main.py OriginPopup/set_work_origin) setzt den Nullpunkt nur beim
  Bestätigen von „Set Work Origin“; die Felder sind mit dem alten Nullpunkt vorbelegt (y = wcoy − anchor1_y −
  rotation_offset_y). Alter 3-Achs-Nullpunkt → Y-Feld ≠ 0. 4-Achs-Modus erkennt er an A-Wörtern im G-Code.
  Nutzer hat Y von Hand gesetzt, jetzt mittig.
- Offen (nur auf Wunsch): kurzer Hinweis „Y-Offset 0“ im NC-Dialog/Einrichteblatt bei Carvera + 4-Achs.

## 11.11.2026 (2) – Adaptiv schlichtet die Senkung nicht (Op 2, T21 Ø3,175, Bereich Kreis Ø19,5)
- Nutzer (Bild 30): „das prog schlichtet nicht in adaptiv clearing“. Schlichten nur ein Ring oben auf Z 20,5 (0:08 min),
  Hinweis „Restmaterial 215 mm², bis 3 mm dick, bei X 0 Y 0“.
- Ursache 1: Taschenboden im Modell auf Z 12,0021 (nicht 12,000). flatLevels rundete auf 0,005 → Bodenebene 12,05,
  Werkzeug-Höhenkarte dort aber 12,0521 → keine erlaubte Mitte, Ebene übersprungen; Unterkante 11,9 lag darunter →
  Boden blieb 1 mm hoch stehen (daher der Rest-Hinweis). Jetzt: Ebene = höchster Wert der Klasse.
- Ursache 2: Reiter Schlichten „Bohrungen beim Schlichten ignorieren bis Ø30“ → die ganze Senkung Ø19,5 galt als
  Bohrung und war fürs Schlichten zugefüllt (nur die Oberseite als „Boden“ 20,5 übrig). Jetzt: runFinish bekommt Sin;
  unfillRoughed() öffnet jede aufgefüllte Stelle wieder, in der diese Operation beim Schruppen deutlich unter die
  Auffüllhöhe abgetragen hat (≥ 1 mm²), mit Hinweis „… wird deshalb mitgeschlichtet“ (DE/EN), Tipp ergänzt.
- Projekt (Kopie), Originaleinstellungen: Schlichten Wände 16,5/12,5 + Boden 11,5 (Nutzer hat Aufmaß unten −0,5 und
  seitlich −0,05 eingestellt), Laufzeit 6,45 → 8,92 min; nichts tiefer als −0,52, keine Ereignisse.
- Tests: tests/schlicht-bohrung.js +3 Prüfungen (ausgeschruppte Bohrung bei Ø40 geschlichtet, Hinweis, Bohrung bei
  Schruppen-Ignorieren bleibt zu; Boden 5,002 mit Unterkante darunter). Gegenprobe ohne Korrektur: 3 FEHLER.
- test:schnell grün (auch Sprachtest). Danach Nutzer: Schlichten-only (Schruppen aus) wieder nur Ring – Ursache „bis Ø30“
  (Nutzerfehler, eingesehen). Offen/optional: Regel „Bereich liegt größtenteils in aufgefüllter Bohrung → nicht
  auffüllen“ für Schlichten ohne Schruppen – nur auf Wunsch.

## 11.11.2026 – Nuten genau so breit wie der Fräser (Ø2 in 2,0-mm-Rippen) + Boden auf Unterkante
- Zustellwerte für Projekt (Kopie, mit Lastbegrenzung, ohne Schlichten): jetzt (F160, Zustellung 2, Nut 0,5)
  394 min (adaptiv 213, Nuten 158); F220/4/0,7 → 197 min; F250/4/0,8 → 164 min. Nuten nutzen den normalen
  Vorschub (kein eigener Nut-Vorschub). test:schnell grün.
- Nutzer (Bild 28, 03b_Kopf_Benzin, Op 1 T23 Ø2, Aufmaß 0,05/0,05): 2-mm-Nuten bleiben stehen („2128 mm² … schmaler als
  2,1 mm“); soll einfach durchfahren. Danach: eigene Zustelltiefe für Nuten (voller Eingriff).
- Neu (ops.js slotPass, nach den Ebenen, vor dem Schlichten, nur mit „Enge Nuten am Stück durchfräsen“, nicht 4-Achs/
  Seitenregel): Rest über Modell → Mittellinie (thinMask, pruneSpurs 1,2 R, traceSkeleton) → jeder Punkt quer genau
  mittig (MeshQuery-Absenken mit Fräser je Seite 0,02 schmaler, Schaft ab Schneide; ohne Wand innerhalb ±(2h + Aufmaß +
  0,05) → keine Nut) → Enden gerade bis Stirnwand bzw. aus dem Rest. Ebenen gleichmäßig ≤ slotStepdown; je Ebene Ende
  frei bis zur Ebene → von der Seite, sonst Zickzack-Rampe (3 mm); ganze Nut, nächste Ebene zurück; Rohteil je Ebene
  nachgeführt. Neues Feld slotStepdown (Standard ¼ D, Reiter Verbinden, nur sichtbar mit der Option); Belastung: eigener
  Teil mit Rate sd × D × F (info.slotFrom/To). Ohne Option: zusätzlicher Tipp beim „bleiben stehen“-Hinweis.
- Mitgefunden: Unterkante (8 mm ab Rohteil oben = 13) genau auf dem Boden 13,00, Aufmaß unten 0,05 → Ebene 13 ohne
  erlaubte Mitte, Boden blieb überall auf 15 (auch vor heute). flatLevels jetzt ab Unterkante − Aufmaß unten (ops.js
  Adaptiv und ops2.js Tasche) → Ebene 13,05.
- Projekt (Kopie, Node ohne Schlichten): Rest außer Mittelkreis 3118 → ~15 mm² (spitze Ecken an den Bohrungsinseln);
  Nuten 22 m Weg, 0,5 mm × 16 Ebenen, Rampe 1,5 m (nur beidseitig geschlossene Nuten). Laufzeit adaptiv 113 → 148 min
  (Boden jetzt gefräst), Nuten 184 min; in der Oberfläche mit Schlichten und Belastung 6 h 36 min (vorher 2 h 53 ohne
  Nuten und Boden). Prüfen: keine Verletzung, kein Eilgang im Material, kein Schaft. (Eigene Raster-Prüfung mit Ø2 zeigt
  „Verletzung“ an Zellen genau auf der Nutwand – Rasterartefakt; mit Ø1,98 null.)
- Test slot.js: neuer Fall Nuten 2,0 mm (offen/geschlossen) grün.

## 10.11.2026 – Adaptiv: Zickzack-Rampe begann hoch über schon Freigeräumtem
- Nutzer (Bild 27, Kuehlmantel_Alu A2, Op 1 T16 Ø6): Rampe, wo schon weggefräst ist.
- Ursache (ops.js zigzagIn): Starthöhe = enterHeight (vorsichtiges Raster Sc, Fräserradius + 0,75 Zellen). An der
  Wand zu den Rippen bzw. neben dem stehenbleibenden Rest (Bereich, ignorierte Bohrung) zählte Material, das den
  Fräser nur am Rand berührt → Rampe ab Z 79 bzw. jede Ebene ab 63,4 bis zur Ebene (bis 14 mm bei 1°).
- Fix: Material für die Rampe = aktueller Stand S deutlich im Fräserkreis (R − 1 Zelle) entlang der ganzen
  Rampenstrecke; bis knapp darüber senkrecht absenken als Verbindung mit Rampenvorschub (darüber wie bisher
  Verbindungsvorschub), nichts zu schneiden → ganz hinunter. Eilgang-Höhe unverändert vorsichtig.
  Erst als Eintauchen (PLUNGE) ausgegeben → slot.js „runde Nut Ø2,5“ zählte 26 Einstiche (Grenze 20; in der Nut
  zählte das 0,1-Aufmaß an der Wand vorher als Material bis oben); jetzt Verbindung.
- Projekt (Kopie): 65,8 → 57,2 min, Rampenweg 7,1 → 3,8 m, Rampen beginnen 0,15 über der vorigen Ebene;
  Prüfung gouge 0 (Halter-Meldung nur beim Bohren, unverändert).

## 09.11.2026 (14) – Fase (A3, T18) hat das Teil nicht berührt
- Geprüft (Projekt 19:05): Weg und NC passen zum Modell. T18 Fasenfräser 90°, Spitze Ø0,5; Zylinderkante r 21 /
  Z 45: Bahn r 21,45, Spitze Z 44,2 (G0 Z45.2, G1 Z44.2 F210) → Fase 0,6 × 0,6. Op 2 im selben Programm fährt die
  Oberseite auf Z 44,8 → Fase 0,6 tiefer. Z0 = Modellpunkt Unterseite (Flansch unten, in 13 mm tiefer
  Negativ-Aufnahme). NC-Kopf enthält Auto-Leveling-Hinweis 7×7 über das ganze Teil.
- Vermutung: Werkzeuglänge T18, Z-Nullpunkt oder Auto-Leveling auf unebenem Teil. Prüfvorschlag an Nutzer: an
  „Z45.2“ anhalten, Spitze muss 0,2 mm über der Zylinderoberkante stehen. Kein Programmfehler gefunden.
- Fehler von mir: NC-Erzeugung (Electron) gestartet, während test:schnell noch Oberflächen-Tests lief; Test trotzdem grün.
- test:schnell nach (13): 51 Gruppen grün.

## 09.11.2026 (13) – Wände wieder an: runde Wand oben nicht geschlichtet
- Nutzer (Bild 25): mit Wänden an werden sie nicht geschlichtet, „etwas ist zu kompliziert geworden“.
- Nachgerechnet (Projekt 19:05): Flansch- und Lagernasenwände auf allen Höhen da; es fehlt der Zylinder (31,8–43,8).
  Ursache Einstellungen, kein Programmfehler: Zylinder Ø42, Ausschlusskreis Ø41,6 (Fräser meidet Ausschluss immer
  ganz) und Aufmaß seitlich −0,4 → Wandbahn r ≈ 23,6 < 23,8 (Grenze), ganz gesperrt. Gegenprobe: Aufmaß 0 oder ohne
  Kreis → jede Höhe ~1200 Bewegungen. War vor heute genauso (Wandringe am Raster-Bereich abgeschnitten, unverändert).
- Neu: Hinweis, wenn Wandbahnen knapp (bis 1,5 mm) im ausgeschlossenen Bereich liegen (finishGeo kind 2 →
  finishPass Meldung, Englisch in i18n-en). Nutzerfall: „4528 mm Wand (Höhe 9,8 bis 43,8) … bis 0,37 mm“.

## 09.11.2026 (12) – Dreieck und kleine Kante an der Lagernase (A3, Op 2)
- Nutzer (Bild 23/24): Dreieck auf dem Absatz 30,8 und kleine Stufe in der Bahn am runden Teil.
- Dreieck = Verbindung am Boden (bleibt auf der Höhe) vom Ende eines Stücks zum Anfang des nächsten, als Schnitt
  gezeichnet. Stufe/Wellen = Runde an der Grenze des Ausschlusskreises aus dem Raster (Kd-Kontur, ±0,04 mm).
- Fix: region.js centerMargin (exakter Abstand zur Grenze gezeichneter Formen, wie centerMask; mit Modellflächen
  null); finish.js snapReg: Ringpunkte nahe der Grenze genau auf Abstand ½ Zelle innen (h statt ½h ließ am Flansch
  einen hauchdünnen Ring, 96 Zellen). Bodenverbindungen (floorLinkOk, floorStay, floorHop, sideLead) prüfen jetzt
  den Bereich (regOk/segReg) – vorher schnitten Abkürzungen bis 0,24 mm in den Ausschlusskreis (auch vor heute
  schon: 75 Punkte am Flansch, Einstieg auf 44,8 0,5 mm drin). Gerade Verbindung über fertigen Boden = LINK
  (grün), floorStay auch Anfang/Ende als LINK, wo der ganze Fräser frei ist.
- Ergebnis Nutzerfall: Rest 30,8 / 9,8 = 0, kein Punkt im Ausschlusskreis (min. 23,83 ≥ 23,81), 1:20 statt 1:41 min.
- Offen: Reihenfolge erzeugt auf 30,8 noch eine schräge Verbindung außen herum (Material am Kreis kommt später).
- Tests: erster test:schnell ohne 4-Achs: 42 Gruppen grün, ~14 min, jetzt 39 Gruppen fein aufgezeichnet. Neue
  Prüfung in pruefrunde (Ausschlusskreis eingehalten, min. 17,555 ≥ 17,5) – test:schnell danach nur diese Gruppe, 47 s.
  4-Achs-Gruppen (7) mit diesen Änderungen noch nicht gelaufen → vor Commit npm test.

## 09.11.2026 (11) – Nur betroffene Tests (npm run test:schnell)
- Nutzer: Gesamttest 30–40 min nach jeder Kleinigkeit zu lang → nur betroffene Teile testen.
- Neu: tests/auswahl.js, tests/abdeckung-hook.mjs; run-all.js mit --schnell, --liste, --nur=…, --merken;
  package.json test:schnell / test:liste; npm test läuft jetzt mit --expose-internals (Node-eigener acorn-Parser).
- Rechenkern-Tests: V8-Abdeckung „aufgerufen ja/nein“ (callCount false: +10 %; mit Zählern 4× langsamer, best-effort
  verpasst Funktionen) → je aufgerufener Funktion Fingerabdruck. Oberflächen-Tests: Dateiebene ohne src/core, nur der
  Rauchtest hängt am Rechenkern. Tests mit nodepool (kern, autoplan): Dateiebene.
- full24 grün (alle Tests). Danach Stand per --merken grob eingetragen (Dateiebene); fein wird jede Gruppe beim
  nächsten Lauf. Nachgeprüft an schlicht-steil: Kommentar / neue Hilfsfunktion → übersprungen, Code in floorStay → läuft.
- Lücke: Oberflächen-Tests merken Rechenkern-Änderungen nicht (außer Rauchtest) → vor Commit npm test.

## 09.11.2026 (10) – Absatz Lagernase (30,8) nicht ganz geschlichtet
- Nutzer (Bild): kleine Stufe in mittlerer Höhe nicht komplett. Einstellungen: Bahnabstand Böden 6, Abstand −0,36,
  Ausschlusskreis Ø41,6 mit „Fräser darf: innerhalb“ (Fräsermitte ≥ 23,8 von der Achse).
- Ursache: Ring E = 6 mm lag fast ganz im gesperrten Bereich (abgeschnitten); exakte Wandrunde liegt bei 23,6 → auch
  gesperrt; peakLevels sieht Zellen mit E < d0 nicht. Früher lief die Raster-Wandrunde (Wd) an der A-Grenze.
- Fix finish.js (offener Zweig, nach der Wandrunde): Abdeckungsprüfung bis 3×: Bodenzellen F weiter als R+h von
  allen Ringpunkten, aber von erlaubten Zellen erreichbar (≤ R−h) = offen. Zuerst (it 0) Runde an der Grenze des
  erlaubten Bereichs (Kd-Kontur 1,5 Zellen innen), nur Stücke, die offenen Boden erreichen; danach je offene Stelle
  (zusammenhängend, bis 12) E-Ring auf min(eMaxK−1, eMinU + R/h − 1). Erst Versuch nur E-Ring global → Ecken offen
  (96,7 %); dann je Stelle → Mitte Lagernase blieb (E-Ring passt nicht zur Kreisgrenze).
- Ergebnis Nutzerfall: Rest 30,8: 10715 → 0, 9,8: 23841 → 8 Zellen; 0 Rampen. Test pruefrunde: Bahnabstand 6 +
  Ausschlusskreis r 14,5: 96,5 % → 100 %. Einzeltests grün; full24.

## 09.11.2026 (9) – Rampen die Wand hinunter bei negativem Abstand Boden zur Wand
- Nutzer (Bild, Abstand −0,36, Bahnabstand Böden 6): rosa Zickzack-Rampen an den Wänden, unnötig.
- Ursache: Streifen bis −0,36 ins Modell (+ 0,05 Rohmaterial) galt über die ganze Wandhöhe als dick → Einstieg per
  rampIn ab Wandoberkante (z 45 → 30,8), Stücke als „zu dick“ ausgelassen.
- Fix finish.js (nur Wände aus): bandW = Rohmaterial seitlich − frad; thickR und alle Verbindungsprüfungen (rrL =
  R − 2h − bandW) ohne diesen Streifen; Startende bevorzugt dort, wo nur dünnes Aufmaß steht (pen); sideLead nimmt auch
  Stellen mit dünnem Bodenaufmaß; core-Schwelle + negatives Bodenaufmaß. Wände an: bandW = 0, Wand-Entlang-Verbindung
  und trimLine aus (sonst bodenwand: Bodenverbindungen am Wandfuß, Leerdurchgang 134 → 228 statt ≥ 1,8×).
- Ergebnis Nutzerfall: Rampenpunkte 2893 → 0, 6:15 → 0:51 min. Test pruefrunde (−0,36, Bahnabstand 0,5 und 6).
- Fehler von mir: während full22 src geändert → full22 abgebrochen, neu full23.
- Hinweis an Nutzer: Minus an der Wand besser mit „Wände“ an; Bahnabstand 6 = volle Fräserbreite.

## 09.11.2026 (8) – Zacken an der runden Wand (Böden, Wände aus)
- Nutzer (Bild, Abstand 0,03): an der runden Zylinderwand treppige letzte Runde und Haken/Dreiecke an den Ringenden.
- Ursachen: (1) Wandring aus Wd-Raster (Stufen); (2) E-Ringe an der Wand per pushFree seitlich verschoben → Haken;
  (3) Übergang Ringende → nächster Ring: gerade Sehne schneidet die runde Wand → floorStay-Rasterumweg mit Zacken.
- Fix finish.js: Wände aus → Wandring = exactLoops(z, true) (exakt, ohne Steil-Filter); E-Ringe mit trimLine()
  (an Treffern sauber abschneiden statt schieben); floorLinkOk: kapMax-Radius R−2h, bei Treffer bis max(R, 2·so) an der
  Wand entlang (Mitte quer zur Sehne exakt freigeschoben; Sehnen < 0,1 mm ok) → gibt Punktliste zurück.
  Fehlversuch: Raster-Gefälle zum Freischieben (bleibt am Raster-Plateau hängen → null).
- Vordergehäuse Op 2 mit 0,03: deutlich glatter, Rest Flansch 914 Zellen, 4:04 min. Einzeltests grün; full22.

## 09.11.2026 (7) – auf Bodenhöhe bleiben, Abstand Boden zur Wand
- Nutzer: beim Bearbeiten einer Ebene Z möglichst nicht mehr bewegen (lieber außen herum); Steg bei Zustellung 1 und
  Fläche 0,5 daneben (Nutzer: evtl. 0,5 tief eingespannt → offen gelassen; Nachbau Testteil ohne Steg); Boden geht
  nicht ganz an die Wand → Einstellung für den Abstand gewünscht.
- finish.js floorStay(): A* auf grobem Raster (c = min(0,5, R/4)), frei = CLc ≤ z (je Höhe gecacht) und matAbove(R−2h)
  ≤ z+0,02; Anschluss Start/Ziel bis max(R, 2·so) durch dünnes Aufmaß; Weg gestrafft mit exakter Prüfung (hits,
  matAbove); LINK nur wo der ganze Fräser frei (matR), sonst CUT. Reihenfolge: floorLinkOk → floorStay → floorHop → enter.
  Fehler unterwegs: const-Cache vor Initialisierung (finishPass ruft emitFloor vor der Zeile) → Cache an der Funktion.
- ops.js: op.finishFloorGap (null = automatisch wie bisher), fields.js Feld mit Platzhalter „automatisch“ (neu: def.ph,
  leeres Feld = null). Vordergehäuse: 0,1 = genau wie automatisch; 0 → Rest Flansch 2810 → 512 Zellen, aber Hinweise
  Schaft reibt 20 mm + Vorschub 9 %; 0,06 → kleiner Belastungshinweis.
- Vordergehäuse Op 2 (Stand 14:20, Kreis-Ausschluss r 20,8): Abheben 57 → 4, Eilweg 1453 → 105 mm, 4:44 → 4:06.
- Tests pruefrunde: Abheben vom Flansch ≤ 1, Abstand 0 / 0,3 → Achse 15,0 / 15,3. Einzeln grün: finish, schlicht-bohrung,
  bodenwand, leerfahrt, schlicht-steil, schlicht-mass. full20 abgebrochen (pkill auf run-all, Nutzer wartete), full21.

## 09.11.2026 (6) – Knopf „USB-Stick auswerfen“
- Nutzer: nach Speichern auf USB-Stick soll ein Auswerfen-Knopf erscheinen.
- electron/usb.cjs (usbOf/eject, run austauschbar), main.cjs fw:usbOf / fw:usbEject (nur vorher erkannte Mounts),
  preload usbOf/usbEject. app.js: toast(…, action) gibt Element zurück; savedToast(path, msg) für alle Speicherstellen
  (NC, Projekt, Einrichteblatt, Rohling, Aufnahme-Export, Fräser-Export); __fw.api.savedToast für Tests.
- Geprüft mit echtem Stick ESD-USB (/dev/sde1, nur Erkennung, NICHT ausgeworfen): Knopf erscheint, liegt über dem
  NC-Fenster (elementFromPoint), interne SATA-Platte /media/ms/698gb wird nicht erkannt. tests/usb.js (vorgetäuscht).
- Gesamttest full18 dafür abgebrochen (Nutzer wartete); full19 testet beides zusammen.
- Offen: echtes Auswerfen nur vom Nutzer ausprobiert; Windows/macOS ungetestet.
- Nachtrag: Nutzer wollte es rechts unten und größer → eigenes Fenster #usbpop (usbPopup in app.js, fixed, z 40, 360 px,
  USB-Symbol, großer Knopf; nach Auswerfen „abziehen“, bei Fehler Hinweis + „Noch einmal versuchen“). Stick war beim
  Test schon abgezogen → FW_FAKE_USB (nur FW_TEST) in main.cjs; tests/ui-usb.cjs in run-all. full19 abgebrochen, full20.

## 09.11.2026 (5) – eigener Haken „Bohrungen beim Schlichten ignorieren“
- Nutzer: mit Bereich → Bohrungen ignorieren Ø30 fährt das Schlichten trotzdem teils in die Bohrung; will eigene
  Einstellung im Reiter Schlichten.
- Neu: op.finishIgnoreHoles / finishHoleDia (fields.js unter „Ebene Böden“, Standard aus/10, en-Texte). ops.js:
  finishHoleDia(op) = max(Schrupp-Ø wenn rough an, Schlicht-Ø), finishCtx() in runFinish und finishOnly (holeFilledCtx
  merkt sich holeMask + holeBase). computeOperation füllt für Adaptiv nur noch, wenn rough an. Bereich-Gruppe
  „Bohrungen“ bei Schruppen aus ausgeblendet.
- Ursache „fährt in die Bohrung“: aufgefüllte Bohrung hatte kein Material (S tief) → nicht F → notN → openM = offener
  Rand → Ringe auch vom Bohrungsrand. Fix finishGeo: hole-Zellen zählen als F (Ringe laufen drüber, Luft fällt weg).
  Erst Versuch mit „hole nicht openM“ → Ringe zerstückelt; verworfen.
- Dabei alter Fehler: freeLine() – pushFree-Fehlschlag am Ende einer 2-Punkt-Geraden warf die ganze Gerade weg; jetzt
  Kürzen per Bisektion (edgeFree). Vordergehäuse Op 2 (Haken an, Ø30): Deckfläche 18,5 → 14,5 nur von außen, Rest 0;
  Rest 44,8: 3373 → 3044, 30,8: 887 → 804, 9,8: 4552 → 3948; 7:45 min (vorher 7:12, mehr Boden gefräst).
- Test pruefrunde: Platte mit Bohrung, aus rmin 3,17 / an 9,16, beides 100 % geschlichtet.
- Gesamttest full18 lief danach (Ergebnis siehe unten/Nachtrag).

## 09.11.2026 (4) – „schlichtet nur außen“: keine Programmänderung
- Gesamttest nach floorLinkOk-Fix (d ≤ 1,6·Zustellung ohne capMax, sonst hob „Boden der Bohrung“ 4× ab): alle grün.
- Nutzerprojekt 08b (11:40) Op 2 nachgerechnet: Böden 47,8 / 44,8 / 30,8 / 9,8 laut Simulation fertig, nur Wandstreifen
  (Wände aus, Aufmaß −0,4). Lücke mitten in Ringgruppen = schmaler als Fräser Ø6, wird vom letzten Ring mitgenommen.
- Fehlend war Absatz 42,8 in der Bohrung: Op 2 Bereich „Innen“ aus. Test mit Innen an: 42,8 fertig (nur Wandstreifen).
- Nutzer wollte Haken „Bohrungen ignorieren“ für Böden: gibt es schon (Bereich, ignoreHoles + holeDia, wirkt über
  holeFilledCtx auch aufs Schlichten). Große Bohrung 08b füllt erst ab „bis Ø“ 27 (25 reicht nicht). Mit Ø 30 getestet:
  Deckfläche 47,8 Ringe von außen 18,5 → 15,5, dann nur 2 kleine Ringe am Bohrungsrand, Rest 0. Absatz 42,8 entfällt dann.
- Offen/Idee: Lücke zwischen Ringgruppen sieht für Nutzer wie „nicht gefräst“ aus – evtl. Hinweis in der Vorschau.

## 09.11.2026 (3) – Böden von außen nach innen, weniger Leerwege
- Nutzer: zu viele unnötige Bewegungen; soll von außen nach innen arbeiten (kleiner Bahnabstand bringt sonst nichts);
  untere Fläche nicht komplett; über der zweithöchsten Fläche eine Bahn ein paar mm darüber.
- Ursachen (gemessen mit Repo-Kopie + DBG, run.sh/seq.py im scratch): D = min(Wand, Rand) → Ringe von beiden Seiten,
  Wandring zuerst mit voller Fräserbreite; die übrigen Ringe als Luft verworfen. Ring 47,8 außen = Rand der Deckfläche
  (Fräser muss überstehen) – störend war, dass der Absatz 45 vom Wandring auf einmal gefräst wurde (eigene Aufgabe
  wegen falscher Flächenzuordnung). Reihenfolge Stufe für Stufe über alle Stellen → Sprünge zwischen Senkungen.
  Abheben: hopFree scheiterte am Bodenaufmaß/Wand-Rohmaterial im Raster → transit bis über den Zylinder.
- finish.js: offene Flächen (openM = erlaubte Mitten > R vom Boden): Feld E = Abstand von der offenen Seite, Stufen ab
  so + ½h, peakLevels (Zusatzring auf Graten, gemeinsam mit alter Logik), Wandring (Wd) zum Schluss; addRing schneidet
  auf die Fläche zu (Nachbarzelle toleriert), compOf. emitFloor: Abhängigkeiten (Ringe früherer Stufe im Umkreis R+so),
  offene Stücke umkehrbar, Krümel < 0,5 mm weg, floorLinkOk (≤ 3R auf Bodenhöhe, alle 0,05 mm gegen Modell geprüft),
  floorHop (flacher Sprung zh = z + Aufmaß + clr, Radius R−2h, um Wände geroutet).
- Nutzerprojekt Op 2: Eilweg 6135 → 1736 mm, Bodenbahn 4186 mm, 7:26 min; Rest nur Wandstreifen + Boden 43 (innen aus).
- Tests: pruefrunde (Zustellung der Bodenringe), finish (Kugel: Verbindung lief 2 Punkte ins Modell → feiner geprüft).

## 09.11.2026 (2) – Böden beim reinen Schlichten fehlten
- Nutzer (2 Bilder, Vordergehäuse A3): Ebene Böden angehakt, werden aber nicht geschlichtet (Schruppen aus).
- Nachgemessen mit Kopie des Projekts (scratch: Repo-Kopie mit DBG-Warnungen, ui-vg.cjs lädt .fwk per base64 und rechnet):
  (1) finishGeo.allowMask: filterRule (nur außen) auf z = Boden + fax (−0,2) → Boden Hc 10 > 9,8 sperrt die
  Erreichbarkeit vom Rand → Flansch „innen“ → gelöscht. Fix: filterRule auf z − fax, wenn fax < 0.
  (2) flats wurden nach +fax gegen hts.bottom gefiltert → Boden genau auf der Unterkante (modelTop−38 = 10) fiel weg.
  Fix: erst filtern, dann +fax.
- Ergebnis Nutzerprojekt: Op2 Boden 9,8: 344 → 1098 mm; Op1 Boden 9,9: 32 → 1083 mm.
- Test pruefrunde.js (Flansch 40×40 + Zylinder Ø24, nur außen, Bodenaufmaß −0,2): alt 39 %/0 %, neu 100 %/100 %.
- Nachtrag (Nutzer: „stimmt immer noch nicht“, Bilder mit rosa Zickzack an der Zylinderwand): Rest auf den Böden gemessen
  (DBG REST): 48/45/31/10 fertig, 43 (im Innenring) bleibt, weil „Innen bearbeiten“ aus. Das Falsche waren die Bodenringe
  mit frad −0,4 bei Wänden aus: 0,45 mm in die Wand über die ganze Schneide → Schaft reibt, enter() sah Material bis zur
  Wandoberkante → rampIn von oben. Fix ops.js runFinish: finishWalls === false → frad ≥ max(stockRadial, 1,5 h) + 0,5 h.
  Op2: 10:41 → 4:40 min, keine Hinweise. Test pruefrunde (Abstand zur Wand, kein Schaftreiben, 0 Rampen an der Wand).

## 09.11.2026 – Mehr Steuerungen für den G-Code
- Nutzer (Bild NC-Fenster): G-Code flexibler, damit er für fast jede Fräse passt, mindestens die gängigsten.
- Neu: Haas, Siemens Sinumerik (808D/828D/840D, Siemens-Modus), Heidenhain TNC Klartext (nach FreeCAD
  heidenhain_legacy_post.py: L/FMAX/CC/C DR±/TOOL CALL, M im L-Satz, Satznummern ab 0). Industrie-Karten hinter
  „Industriesteuerungen zeigen“ (UI nicht überladen). GRBL-Karte nennt grblHAL/FluidNC, Mach3-Karte UCCNC.
- Für alle: höchste Drehzahl (userProps.maxRpm) und Nullpunkt-Register G54–G59 (ctx.wcs; post.wcs=false bei Heidenhain
  und Vorlagen-Maschinen).
- Fehler behoben: Fanuc ohne Dezimalpunkt (X10 = 0,01 mm auf echter Fanuc) → Writer.coord mit forceDecimal.
- Kern: Writer.coord (forceDecimal/fixedDecimals/signed), Hooks moveLine/arcLine/finish/fileName, fitArcs(helix),
  noLaser; gcode.js liest SUPA wie G53.
- Tests: tests/posts.js (neu, in run-all), ui-knoepfe (5 Karten, aufgeklappt 9, NC für alle 9).
- Offen/unsicher: Haas/Siemens/Heidenhain nicht an echter Maschine geprüft. Heidenhain: Drehzahlwechsel
  `TOOL CALL Z S…` und `CYCL DEF 9 DWELL` aus Handbuch-Wissen, nicht aus der FreeCAD-Vorlage.

## 08.11.2026 (8) – Einrichtung ändern → neu berechnen
- Nutzer: Nullpunkt verschoben → Programm muss erkennen, dass neu berechnet werden muss; generell bei Einrichtung.
- Geprüft: Bahnen sind Weltkoordinaten, Nullpunkt erst in der NC-Ausgabe (dialogs.js) → kein Neuberechnen nötig.
  Panel-Hinweis „Die Bahnen bleiben gültig – der Nullpunkt wird erst beim G-Code eingerechnet.“
- Lücke gefunden: Werkstoff (ohne Preset) änderte nichts am Status, obwohl die gleichmäßige Belastung den Vorschub
  nach Werkstoff senkt. Jetzt Ergebnis mit `mat`, opStatus → veraltet bei LOAD_TYPES + anderem Werkstoff; Feld ruft
  refreshTree/updateFooter. Rohteil/Genauigkeit/Stützen/Modell drehen waren schon richtig (setupVer, ver++, clear).
- Test ui-veraltet.cjs (neu, in run-all).

## 08.11.2026 (7) – Nur Schlichten: „Rohmaterial am Modell“, unabhängig vom Rohteil
- Nutzer (Bild): Zylinder außen weiter nicht geschlichtet; möchte ein Rohmaterial-Aufmaß über dem Modell (40 → 40,2),
  egal was das Rohteil der Einrichtung hat.
- Zylinder Ø42 (Aufspannung 3): Ursache war der rote Kreis Ø41,6 + Aufmaß nach Schlichten −0,4 → Bahn r 23,6 läge
  im Radius-Abstand zum Kreis (23,79) → keine Bahn. Mit Aufmaß 0 oder kleinerem Kreis: Wand z 10–45 voll (vg5.mjs).
- stocksim.js roughedStockFor: Modell + Aufmaß ohne Abschneiden am Rohteil (auch über der Rohteil-Oberkante);
  abseits des Modells kein Material. (Ersetzt den Zwischenstand aus (5).)
- fields.js: „Aufmaß vom Schruppen seitlich/Boden“ → „Rohmaterial am Modell seitlich/oben“ (Tooltip mit Ø40 → Ø40,2);
  Schlicht-Aufmaß → „Aufmaß nach Schlichten seitlich/Boden“. app.js: Warnung #neg-allow im Reiter Schlichten bei
  Aufmaß nach Schlichten < −0,1. i18n-en, Tests ui-help/ui-bedienung angepasst, pruefrunde.js (Oberseite 0,1 trotz
  Rohteil = Modellhöhe, Rohteil-Ecke ohne Material).

## 08.11.2026 (6) – Messen: Punkte, Kanten, Flächen
- Nutzer: beim Messen auch Flächen, Kanten, Linien anklicken; zwei Flächen → Abstand; weitere Sonderfälle ergänzen.
- Neu src/core/measure.js: measureEntities(a, b) für pt/line/plane (Abstand, nächste Punkte pa/pb, Winkel, parallel
  < 0,5°, meet, rim = Rand zu Rand / Rand bis Kante/Fläche in der Kreisebene), entityInfo (Länge, Neigung).
- viewer.js: Treffer „Fläche“ mit Gruppe g; facePlane(g) (flächengewichtete Normale, planar wenn alle Dreiecke ≤ 0,5°);
  setMeasureFaces (grün, Maus hellgrün; nur neu malen bei Änderung). Kante: seg = ganze gerade Kante (aus (4)).
- app.js Messen umgebaut: MEAS.ents statt Punkte+Normalen (measurePlanes entfernt). Aufeinander liegend (dist 0, kein
  Schnitt) → Abstand der Klickpunkte. Schild im Bild: Abstand bzw. Winkel.
- Tests: tests/measure.js (20 Prüfungen, in run-all), ui-messen.cjs (Kantenlänge, Kanten parallel 40, Flächen 90°,
  Bohrungen Rand zu Rand 15, Bohrung–Fläche/Kante 10 bzw. 7,5, gleiche Fläche, Kanten 90° + Schnittpunkt).

## 08.11.2026 (5) – Nur Schlichten: Außenwände am Rohteilrand fehlten
- Nutzer: „schlichtet die Wände immer noch nicht komplett, Schruppen aus“ (08b_Vordergehaeuse_Lagernase.fwk,
  Aufspannung 3, Adaptiv nur Schlichten, Ausgangszustand automatisch → schon geschruppt, Aufmaß 0,05, T16 Ø6).
- Ursache: Rohteil dort = Modellgröße (Abstand 0). roughedStockFor schnitt Modell + Aufmaß am Rohteilrand ab (NEG
  außerhalb) → an den geraden Außenwänden kein Material → keine Wandbahnen, nur an den Fasen-Ecken.
- Fix stocksim.js roughedStockFor: außerhalb des Rohteils Modell + Aufmaß (höchstens bis Rohteil-Oberkante). Weg 2958 →
  5184 mm, alle vier Außenwände je 1-mm-Band ~30 mm Bahn. Rest nur noch an den Senkungen der Schraubenlöcher
  („Bohrungen ignorieren“ < 10 mm). Test pruefrunde.js (Rohteil = Modell: 0 mm ohne Fix, 1191 mit Fix = wie Rohteil +3).
- Auffällig im Projekt: Schlichten „Aufmaß seitlich/Boden“ = −0,4 (fräst 0,4 mm ins Teil). Nutzer gefragt, ob gemeint
  war „0,4 steht noch drauf“ (dafür gibt es „Aufmaß vom Schruppen seitlich/Boden“).
- Ganzer Testlauf nach (4): nur „Englisch“ Zeitüberschreitung, einzeln bestanden (Last).
- Nachrechnen: scratchpad ui-cap2.cjs (TAG=vg), vg1.mjs (Restkarte PNG), vg3.mjs (Wandbahn je Höhe).

## 08.11.2026 (4) – Nullpunkt: Schnittpunkt zweier Kanten
- Nutzer: unter „Punkt am Modell (antippen)“ auch zwei Linien anklicken können, Schnittpunkt = Nullpunkt.
- viewer.js measurePick: Treffer „Kante“ liefert jetzt seg = ganze gerade Kante (snapgeo straightEdge: alle Stücke auf
  derselben Geraden, lückenlos verbunden). setMeasure(…, lines): Kanten dick + gestrichelt verlängert.
- app.js startOriginPick: 1. Kante merken (orange), 2. Kante → snapgeo lineIntersect (auch verlängert; windschief =
  Mitte der kürzesten Verbindung + Hinweis ab 0,05 mm; parallel < 1° = abgelehnt). Esc wählt erst die Kante ab.
  originPick.kind = „Schnittpunkt zweier Kanten“. Achtung: ein Klick auf eine Kante setzt keinen Punkt auf der Kante mehr.
- Tests: snapgeo.js (Schnitt über Fase, senkrecht, parallel, windschief, Kante aus Stücken), ui-pick.cjs (Kante vorne +
  rechts → 60|0|10, Esc, Hinweise). i18n-en ergänzt.

## 08.11.2026 (3) – Rohling: 3D-Ansicht als Standard, Tasche „Ecken freifräsen“
- Nutzer: 3D-Ansicht immer zuerst zeigen; Option, damit ein Vierkant in die Rechtecktasche passt.
- blankdlg.js: Ansicht startet mit „3D-Ansicht“. Haken „Ecken freifräsen“ (nur Tasche, nicht Zylinder).
- blank.js shapeLoop(…, relief): an spitzen Bahnecken Abstecher entlang der Winkelhalbierenden, Länge
  (−d − Eckenradius)·(1/sin(Eckwinkel/2) − 1); nur äußerster Umlauf + Schlichtumlauf. Hinweis „Innenecken bekommen den
  Fräserradius“ entfällt dann.
- Tests: tests/blank.js Nr. 13 (Rechteck, mit Zugabe, mit Eckenradius 1, Sechseck: Ecken frei, Wände maßhaltig);
  ui-rohling3d.cjs erwartet 3D beim Öffnen.
- blank3d.js: beim ersten Sichtbarwerden neu einpassen – sonst wich die Startansicht (angelegt, als das Fenster noch
  keine Größe hatte) von „Doppelklick = ganz zeigen“ ab (UI-Test schlug an).
- Geprüft: tests/blank.js, ui-rohling3d, ui-bedienung, ui-lang bestanden; volle npm-test-Reihe davor grün bis auf den
  (danach angepassten) 3D-Test.

## 08.11.2026 (2) – Nur Schlichten: Wände fehlten
- Nutzer: „schlichtet nicht vernünftig, wenn Schruppen aus“ (Kurbelwelle.fwk, Adaptiv, Schruppen aus, Ausgangszustand
  automatisch → „Teil ist schon geschruppt“, Aufmaß 0,05, Raster 0,06).
- Ursache: stocksim.js roughedStockFor – diskMax mit Radius 0,05/0,06 < 1 Zelle → keine Erweiterung → an den Wänden
  kein Material über dem Modell → finishPass (matAbove/capMax) ließ Wände aus. 259 mm Weg statt 1646 (Aufmaß 0,1).
- Fix: Radius mindestens 1,5 Zellen (wenn Aufmaß > 0). Test in tests/pruefrunde.js (demoPart, Raster 0,1, Aufmaß 0,05
  vs. 0,3, ≥ 95 % Wandweg; ohne Fix 85 % → FEHLER). HANDBUCH Abschnitt Schlichten/Ausgangszustand.
- Nachrechnen: Mitschnitt im Testmodus (scratchpad ui-cap2.cjs, gen.mjs).

## 08.11.2026 – Kontur: Anfahren „Spirale entlang der Kontur“
- Wunsch: Fräser fährt die Kontur ab und fräst sich dabei langsam hinein (nicht Zickzack).
- ops2.js opProfile: `op.entry === 'helix'` → `helixLaps` (je Runde sdP tiefer, max. L·tan(Rampenwinkel)), flache Runde
  zurückgestellt (`pend`/`flatLap`) bis unten oder bis der Fräser die Kontur verlässt; `helixCont` prüft, ob die nächste
  Ebene auf derselben Schleife weitergeht. Vorab-Ebenen (multiDepth) ignorieren den Spiral-Keil (zCont). Reihenfolge
  erzwungen Kontur für Kontur (Feld „Reihenfolge“ dann ausgeblendet). Haltestege/Schlichtrunde/offene Stücke wie bisher.
- fields.js Option + Tooltip, i18n-en. Test in tests/einfach.js „Kontur Spirale“ (Lochplatte: flach 28 statt 320 mm,
  3 Rückzüge, gleicher Endstand, nie aufwärts). HANDBUCH Tabelle Bearbeitungen.
- Nachtrag (Nutzer: „außen immer noch Zickzack“), Projekt Drohnen_rahmen-Body (Kopie, Kontur ab Kante, Ø1, 0,2 mm):
  - Ursache 1: finish.js exactContour Schlussprüfung – Sehnen von ~0,01 mm an Ecken galten als Verletzung (fixChord
    scheiterte) → jede Schleife in 16–20 offene Stücke → je Stück Zickzack-Rampe (rampAlong). Jetzt Sehnen
    ≤ max(2·tol, 0,01 mm) ohne Prüfung (Abweichung ≤ L²/8R). Wendungen 463/1705 → 0.
  - Ursache 2: Reihenfolge-Abhängigkeit (deps) über umgebendes Rechteck → Außenkontur „nah“ zu allem → immer Ebene
    für Ebene. Jetzt zusätzlich pathNear (Punktabstand < 2R + 0,1 + sp, Zellraster). Spirale: 247 → 18 Rückzüge,
    Weg 16 → 10,5 m, Zeit 133 → 76 min; Rampe Kontur für Kontur 99 Rückzüge; Endstand gleich (90 Randzellen auf
    Fräserradius, Simulationsrest), keine Verletzung.
  - Nachrechnen ohne Oberfläche: Mitschnitt setup/compute aus dem Testmodus (scratchpad dr.mjs).

## 06.11.2026 – Prüfrunde fortgesetzt („mach fertig“)
Offene Punkte aus (5) erledigt (alles ungecommittet):
- Abschluss: `npm test` komplett bestanden (nach Testanpassung einfach.js: Tasche Zickzack ≤ 21 Rückzüge statt
  „weniger als konturparallel“ – konturparallel ist von 39 auf 16 gefallen, Zickzack 21 → 19). Prüfrunde fertig.
- V-Carve (engrave.js): Schichten erst nach den Zügen, Ziel = tiefste Zugtiefe (verstecktes `depth` 0,3 begrenzte).
- Laser (engrave.js): Eilgang zwischen Zügen abgetastet; liegt die Oberfläche (+dz) über der Linie → auf
  min(safeZ, höchste + 1 + dz) anheben. Gravier-Sprünge: `surf.S = Sin` (surf.box nimmt auch Restmaterial).
- Rohling (blank.js): Planfläche mindestens R + Aufmaß + 0,1 über die Form hinaus (Kontur außen fräst bis 2R+Aufmaß).
- posts.js GRBL/LinuxCNC(+Mach3): `G53 G0 Z…` auch vor dem ersten Werkzeug (statt nur bei prev).
- post.js: leere Ops vor dem Kopf herausgefiltert (kein Wechsel, nicht in Werkzeugliste); Writer.move wirft bei NaN.
- holeThrough (ops2.js) neu: am Netz (ctx.meshPos) je Ringpunkt 0,8 r knapp unter dem Grund – ungerade viele
  Flächen darunter (im Material) oder nächste Fläche > lim → Sackloch; Höhenkarte nur noch Rückfall. Grund:
  Kurbelgehäuse 08a – versetzte Ø2,5-Stufen, von oben verdeckt → vorher „Sackloch“ ohne Überlauf, jetzt durch (3,5).
- Tests: tests/durchgang.js (neu, in run-all), Ergänzungen in tests/engrave.js (V-Carve 0,3, Laser über Block,
  GRBL G53 zuerst, leere Op, NaN) und tests/blank.js (Planen 3 mm > Sicherheitsabstand).
- Carvera `G4 P` (Sek./ms) weiter offen → an der Maschine prüfen (Smoothie: grbl_mode → Sekunden).
- Agenten-Berichte abgearbeitet (Skripte in scratchpad ag-rough/ag-finish/ag-rot):
  Schruppen: ops2.js Tasche – Rasterrand in notA (Ebenen über dem Modell), zr = mtop + 0.2 (2×), Stücke < 0,5 mm weg;
  region.js filterRule „nur innen“ + spillHeights (Priority-Flood, Säule über Tasche = innen); ops.js enterAt: gerade
  Rampe (16 Richtungen, bis 4R) vor senkrechtem Rückfall. Nebenbefund Raster-Halbzelle an Außenecken (clmap) offen.
  Schlichten: ops2.js Konturschleife nur zusammenfügen, wenn Stücke wirklich bei Index 0/Ende (shapeItems + Modell-
  kontur); finish.js Bodenringe: Zusatzring je nicht erfasster Stelle (Abstand zu Ringzellen > fr, fr = Flachradius
  bzw. 0,8R), Ebene Kuppe − 0,5 fr, Eigentum über um 0,5 fr ausgedehnte Nummern. Negatives Seitenaufmaß in Parallel/
  Wasserlinie: Versuch zurückgenommen (Bahn an Zapfenkante bis 0,15 unter Soll) → nur Hinweis. Rand-Anfahrten über
  die Begrenzung (Nebenbefund) offen.
  4-Achs: rotjob.js shortRapidA (Eilgänge über r0 ≤ 180°, Versatz für Rest); rotary.js Abstechen (keine Bahn wenn
  zEnd ≥ zStart, safeZ ≥ zBody), finishRadial + roughIndexed mit chuckFloor (+ safeZ), flank4.js chuckFree in bodyFree
  + safeZ. Offen: Verdacht 3+1 Vierkant Eilgang durch 0,35-mm-Säule; Reitstock nicht modelliert.
- Neuer Test tests/pruefrunde.js (in run-all).

## 05.11.2026 (5) – Prüfrunde „alles durchschauen, Fehler suchen“ (UNTERBROCHEN, Token-Limit)
Nutzerwunsch: Programm perfektionieren, alle Werkzeuge/Verfahrwege prüfen und verbessern (mehrere Agenten erlaubt).
Vorgehen: alle 13 Nutzerprojekte als Kopie geöffnet, gerechnet, „Ergebnis prüfen“ (Skript
scratchpad/audit/cap.cjs + capall.sh; Rotations-Projekte Impeller/Turbo: Mitschnitt scheiterte, nicht nötig).
Ergebnis Prüfung: **keine Bauteilverletzung** in allen Projekten. 4 Agenten (Schruppen, Schlichten, Bohren/2D/G-Code,
4-Achs) prüfen headless; nur der Bohren/2D/G-Code-Bericht kam vor der Unterbrechung an.
**Schon korrigiert (ungetestet in der Gesamtreihe!):**
- Prüfung (doVerify, compute-main.js) + verifyAll (app.js, Feld `roughed`): nur Schlichten mit „Teil ist schon
  geschruppt“ → Prüfung startet wie die Rechnung vom geschruppten Teil (roughedStockFor). Vorher falsche
  „Eilgang im Material“ (Test_Körper, 4 Stück bis 4,9 mm). Nachgeprüft: 0 Meldungen.
- Gewinde (ops2.js opThread): abwärts begann bei s1 und endete einen Gang unter dem Sacklochgrund (1,66 mm ins
  Material) bzw. mehrzahnig nur oben; jetzt `zs = up > 0 ? s0 : s0 + revs * P`. Zapfen galten immer als „durch“ →
  fräste 2,16 mm in die Schulter; jetzt `holeThrough()`.
- Neu `holeThrough(ctx, hh)` (ops2.js): durch = bis Modell-Unterkante oder darunter Hohlraum (Ring bei 0,8 r überall
  tiefer als Grund − max(1, 0,6 r)). Für Bohren, Bohrung fräsen, Gewinde.
**Noch offen (Bericht Bohren/2D/G-Code, Vorschläge):**
1. V-Carve: Tiefe durch verstecktes Feld `depth` (0,3) begrenzt – engrave.js ~Z.140 `passes` aus op.depth; Fix:
   passes NACH den Zügen bilden, Ziel = vcarve ? max(Zugtiefen) : depth.
2. Rohling fräsen mit Planen: Eilgang auf zTop+clr ins nicht geplante Material (blank.js ~263-266, 338); Fix:
   Planfläche um 2R+Aufmaß erweitern oder erste Konturebene ab Rohteil-Oberkante anfahren.
3. Laser: Eilgang zwischen Zügen auf Oberflächenhöhe quer über höhere Stellen (engrave.js ~290); Fix: vor dem Eilgang
   `surf.box` über beide Punkte; wenn > min(pb.z,q.z) − dz + 0,05 → auf min(safeZ, top + 1 + dz) anheben.
4. Posts GRBL/LinuxCNC/Mach3: erster Eilgang XY vor Z (post.js:278); Fix: wenn Z unbekannt oder Ziel höher → erst Z.
   Carvera ok.
5. Gravieren: Sprünge kennen nur das Modell, nicht das Restmaterial (surf.box mit Sin ergänzen).
6. Leere Operation (keine Bohrungen) erzeugt trotzdem Werkzeugwechsel (runPost/build filtern).
7. Prüfen an der Maschine: Carvera `G4 P0.3` (Smoothie: P = ms?); fmtNum macht NaN still zu 0 (lieber Fehler).
**Danach:** Berichte Schruppen/Schlichten/4-Achs fehlen (Agenten neu starten, gleiche Aufträge); dann alles
korrigieren, `npm test` (nur Testprofil), HANDBUCH + Antwort an Nutzer. Nichts committet.

## 05.11.2026 (4) – Einrichtung: Abschnitte zum Aufklappen
Nutzerwunsch: Überschriften in der Einrichtung ausklappbar, sonst zu – schneller durchscrollen.
- `decorateSetup` (app.js): jede Gruppe mit Titel bekommt eine Kopfzeile (Nummer wie bisher, Zusatzgruppen wie Kopien/
  Stützbolzen mit gestricheltem Kreis) und ▾. Zu = Klasse `shut` (CSS blendet alles außer Kopfzeile aus). Offen-Zustand
  in `SEC_OPEN` (localStorage `fw.setupOpen`), übersteht Neuzeichnen. Ohne Modell nichts zu. `openSection(titel)`
  für Sprünge (Knopf „Rohteil im Bild verschieben“ → Lage).
- Test `tests/ui-einklappen.cjs` (echter Mausklick, bleibt offen nach Wertänderung/Wechsel, Sprung öffnet Lage).
- Andere UI-Tests ändern Felder per JS – geht auch bei zugeklappten Abschnitten.
- „Zuletzt geöffnet“: 15 statt 8 angezeigt (app.js), gemerkt werden 30 (main.cjs), damit gelöschte Dateien die Liste
  nicht verkürzen. Geprüft mit Testprofil (18 Einträge → 15 angezeigt, neuestes oben).

## 05.11.2026 (3) – Rest (Rückdeckel), Rest axial, Bereichsformen ändern, Rohteil je Aufspannung, Mehrere Teile
Nutzerwünsche (nacheinander): Rest taucht viel zu tief ein (Bild 46, Rückdeckel; auch an anderen Körpern prüfen); Rest
auch axial; Bereichsformen in der Größe ändern, Polygon-Punkte einzeln; Aufspannung 2+: Rohteil änderbar, „wie das
3D-Modell“ (Schlichten, ins Minus); Werkzeugweg kopieren für mehrere Teile (Anzahl/Abstand X, Y).
- **Rückdeckel:** Mitschnitt mit Kette (`probe3.cjs`). Der tiefe Einstich gehörte nicht zum Rest (T3), sondern zum
  Schlichten in Op 1 mit T2 Ø3,175: Ø6 passt nicht in Ringnut/Kerbe → Schlichten (Wände alle 5 mm) fräste dort 5 mm tiefe
  Vollnuten (Belastung bis 5 %), dazu ein 12-mm-Absenken neben stehen gebliebenem Material. Fix `finish.js`: Grenze
  „zu dick“ = min(Zustelltiefe Wände, Schrupp-Zustelltiefe) + Aufmaße + 0,5 (wenn die Operation selbst schruppt). Jetzt
  590 mm Bahn ausgelassen + Hinweis „Restmaterial davor“; verbleibender Einstich 3,5 mm mit 0,33 mm seitlichem Eingriff
  (Wandrand, gewollt). Restbearbeitung selbst: alt wie neu kein Einstich ins Material.
- **Rest an anderen Körpern** (`restother.mjs`): Kurbelwelle (nichts zu tun), Drohne Ø3,175→Ø1 (49 min, 0 Einstiche,
  0 Verletzungen), Tisch Ø6→Ø2 (ok), Prüfteil (`rest-axial.js`).
- **Rest axial:** „Feine Zustellung (Stufen)“ (`op.fineStepdown`, Adaptiv/Rest, Rest Standard ¼ Zustellung 0,2–1 mm):
  Zwischenebenen als band-Ebenen (nur wo die nächste Schicht nicht hinkommt), von oben nach unten nach der Schicht
  darunter (`flatAfterNext` sortiert fine absteigend; Schicht über dem Modell zählt mit). Böden räumte Rest schon.
  Kuppel Ø6→Ø2: max 1,65 → 1,15, Mittel 0,92 → 0,63, +20 % Zeit. Alte Rest-Operationen bekommen den Standard beim Laden
  (Gedächtnis füllt fehlende Felder).
- **Bereichsformen:** Griffpunkte (`viewer._handles/_handleAt`, `dragHandle`): Rechteck-Ecken (Gegenecke fest),
  Kreisrand, Polygon-Eckpunkte (nicht Umriss, ≤ 64 Punkte); ✎ in der Liste: Mitte X/Y, Breite/Länge (Polygon gestreckt),
  Ø (`shapeEditor`). Test `ui-formen.cjs`.
- **Rohteil je Aufspannung k > 1:** `sides[k].stockSrc` {src prev|model|box, allow, offX…}. `sideStockFor` (p.stock =
  Offset-Quader um das Modell), Worker `stockModel` (Höhenkarte + Zugabe, `modelStock`), `sideFrom` (kein fromPrev bei
  eigenem Rohteil), in `sideKey`, `sideStash`, Laden. Test in `ui-formen.cjs` (Rohteil = Modell: 0 Schnittpunkte).
- **Mehrere Teile:** `p.copies` {on, nx, ny, gapX, gapY, order}; Bild-Kopien, NC `copyParts` (Operation für Operation
  mit Sicherheitshöhe zwischen den Teilen, oder Teil für Teil). Test `ui-kopien.cjs`.
- Nebenbei: `ui-sides.cjs` wartete fest 1,5 s auf das NC-Fenster (das vorher ggf. nachrechnet) → wartet jetzt darauf.
- Offen: nichts an der Maschine geprüft; nichts committet.

## 05.11.2026 (2) – Rohling fräsen: drehbare 3D-Ansicht der Werkzeugwege (Nutzerwunsch)
- Rechts neuer Knopf „3D-Ansicht“ zwischen „Vorschau“ und „G-Code“. `src/ui/blank3d.js` (Klasse `Blank3D`): eigener
  WebGLRenderer + OrbitControls (links/rechts drehen, Mitte/Umschalt verschieben, Rad zoomen, Doppelklick = ganz
  zeigen), Bahnen als Linien je Bahnart (Eilgang gestrichelt), Form als durchscheinende Extrusion (Tasche/Abschneiden
  blasser), Haltestege, Schnittkante, Nullpunkt-Achsen; Legende. Erst beim ersten Öffnen angelegt, beim Schließen
  `dispose` (WebGL-Kontext frei). Kamera bleibt bei Eingaben, bis sich die Größe ändert.
- Test `tests/ui-rohling3d.cjs` (in run-all): Knöpfe, zeichnet, Drehen links/rechts, Zoom, Doppelklick, Zylinder mit
  Stegen, Abschneiden, G-Code, Freigeben, erneut öffnen – bestanden.
- Nebenbei (Gesamttest nach Eintrag (1)): 4-Achs 3+1-Schruppen (`roughIndexed`) bekam durch die neue „Schicht über dem
  Modell“ einen Eilgang durchs Material (`tests/haltesteg.js`). Dort jetzt aus (`op.noTopBand`, auch bei `ctx.CL`).
  Ursache des Eilgangs nicht ganz geklärt (rundes Rohteil als Höhenkarte) – 3-Achs-Prüfungen zeigen keinen.

## 05.11.2026 – Einfahren ins Material: Kontur, Bogen, Tasche, Adaptiv; Helix-Schlichtrunde sichtbar (Nutzer, Bild 44/45)
Nutzer: Kontur (Drohnenrahmen) taucht senkrecht ins Material, Rampe auf der ersten Schicht nicht ausgeführt; „Bogen von
außen“ fuhr ins Modell; Helix: Schlichten drin? getrennt sichtbar, wie viel Aufmaß? Adaptiv: Einfahren zu schnell,
manchmal unnötiges Eintauchen; Rohteil 1 mm über Modell bei 2 mm Zustellung: obere Schicht nicht geräumt. Andere prüfen.
- Nachgestellt mit Kopien (Scratch, UI-Mitschnitt der Worker-Nachrichten → headless): Drohnenrahmen-Kontur (ab Kante,
  Ø1, 0,2 Zustellung, 1°): 124 senkrechte Einstiche ins Material (je Schicht 14, nur 4 Rampen). Ursache: Konturen
  zerfallen an ungültigen Punkten in offene Stücke → `emitLoopWithRamp` offen = PLUNGE. Dazu ein 0,06-mm-Stück.
- Kontur (`ops2.js`): offene Stücke rampen hin und her (`rampAlong`, höchstens max(4R, 2 mm)), ab der tatsächlichen
  Höhe; Schleife mit Lücke ≤ 3 × Toleranz gilt als geschlossen; sehr kurze offene Stücke (< R) zurückgestellt, sonst
  ausgelassen. Ergebnis: 0 Einstiche, 18 Rampen je Schicht; Laufzeit 113 → 133 min (1°-Rampen mit F90 – Hinweis an Nutzer).
- „Bogen von außen“: 1667 Bogenbewegungen im Modell (Drohne). Jetzt Bogen gegen `meshHits` (Aufmaß) geprüft, Bogenanfang
  frei bis z, sonst Radius halbieren bis 0,1, sonst Rampe + Hinweis; Abfahrbogen nur wenn frei. 0 Verletzungen.
- 3D-Tasche: offene Stücke ebenso Rampe; vorher `sideEntry` (freie Stelle bis 2R daneben, seitlich anfahren). Prüfteil
  33,4 → 27,2 min, 87 Einstiche → 0.
- Schicht über dem Modell: `adaptiveLevels(…, zTopModel)` + `modelTopIn(CL, cmask)`: Zusatzebene (band, wie ebene
  Fläche, nur über dem Modell, nach der Ebene darunter) auf Modell-Oberkante + Aufmaß, wenn die erste Ebene darunter
  liegt und dort keine Flächenebene ist. Adaptiv `flatSeeds` band; Tasche: `flatAfterNext(…, band)`, A auf R+1 um das
  Modell begrenzt. Kuppel-Spitze Rest 1,06 → 0,26 (Adaptiv +1 % Zeit). Hinweis: Treppen an flachen Schrägen (bis eine
  Zustellung) bleiben wie in jedem CAM – „feine Zustellung“ gibt es (noch) nicht.
- Adaptiv Einfahren: Helix/Zickzack-Luftteil bis `approachZ` (0,5 an roher Oberseite, 0,15 sonst) statt 0,05 über
  Material; Eilgang/Verbindung auf Schnitthöhe enden 0,5 mm vor Material (`moveApproach`); Helix ohne Material
  entfällt (`helixSkipped`). Kurbelwelle +3 %.
- Unnötiges Eintauchen: in Drohne/Kurbelwelle/Prüfteil nicht gefunden (0 Rampen in Luft, Luft-Absenken nur im
  Sicherheitsabstand). Evtl. meinte der Nutzer den Eintauchvorschub: in seinen Projekten oft höher als der Vorschub
  (250/150, Tisch 4000) – das Absenken durch den Sicherheitsabstand läuft so schnell; es gibt dazu einen Hinweis.
- Alle Fräsarten geprüft (`allops`-Skript, Prüfteil + vorgeschruppt): Parallel/Wasserlinie/Tasche-Verbindungen mit
  Material laufen mit Schnittvorschub (ok); Schlichten senkt nur durch dünnes Wandaufmaß (ok); Pencil senkt in
  Taschenecken entlang der Ecke durch das Wandaufmaß ab (gelassen, ist ein Nachfahr-Schlichten).
- Helix: Schlichtrunde war schon da (Standard an, 0,1 mm) – stand versteckt im Reiter Höhen. Jetzt Reiter Schlichten
  („Schlichtrunde (eigene Schraubenlinie)“, „Aufmaß für die Schlichtrunde“), Helix-Gruppe im Reiter Bahnen.
- Test `tests/einfahren.js` (in run-all). Offen: nicht an der Maschine geprüft; nichts committet.

## 03.11.2026 (4) – Parallel/Wasserlinie mit Schaft- und Torusfräser geprüft (Nutzerfrage)
- Prüfskript (Scratch): Lochplatte und Demo-Teil, Schruppen Ø6, dann Parallel und Wasserlinie mit Kugel Ø3, Schaft Ø3,
  Schaft Ø6, Torus Ø6 R1. Prüfung genau gegen das Netz mit ringsum 0,01 mm kleinerem Prüffräser gleicher Form:
  **nirgends zu tief (0,0000 mm)**, „Prüfen“ 0 Verletzungen, bei allen 16 Fällen.
- Rest (erwartet): Schaftfräser auf der Kuppel Treppenstufen bis 1,2 mm (Ø3, Bahnabstand 1,2) bzw. 1,8 mm (Ø6, 2,4);
  Kugel Ø3 (0,24) dort max 0,024 mm. Auf flachen Flächen ist der Schaftfräser besser (Kugel lässt Kehlen an Wandfüßen).
  Wasserlinie fährt nur Höhenlinien – flache Böden bleiben (bei allen Fräsern gleich).
- Kleiner Fehler behoben: Parallel „Rautiefe (statt Bahnabstand)“ wirkte mit Schaftfräser nicht (Eckenradius 0), blendete
  aber den Bahnabstand aus. Jetzt: Rautiefe nur bei Kugel/Torus sichtbar, sonst immer Bahnabstand (`TOOL_UI.corner`).

## 03.11.2026 (3) – Nullpunkt der Negativ-Aufnahme für Aufspannung 2 (Nutzerwunsch, Bild 43)
Nutzer: Aufnahme bleibt nach dem Fräsen gespannt, Teil gewendet hinein → gleichen Nullpunkt nutzen, Versatz rechnen,
nicht neu antasten; ein-/ausschaltbar.
- Schalter „Nullpunkt der Aufnahme“ (`p.originNest`, Teil von ORIGIN_KEYS → je Aufspannung, gespeichert) nur in
  Aufspannung 2 … mit Aufnahme, 3-Achs.
- `nestOriginFor()`: Teilpunkt q → Seite 1 (w0) → Aufnahme (Spiegeln um die Rastermitte je nach flip, minus
  Taschenmitte pcx/pcy, z = Blockdicke − (z − zcut) − Spiel unten) → Vergleich mit Lage in Aufspannung 2 an 5 Punkten:
  nur Verschiebung erlaubt (≤ 0,01 mm), sonst Hinweis „liegt anders“. Nullpunkt = Nullpunkt der Aufnahme (`originAt`
  mit Opferblock-Rohteil) + Verschiebung.
- Umbau: `originPoint` → `originAt(p, st, m2w)`; `nest.js`: `nestPlace` (Taschenlage, Block) aus `nestMesh` gelöst;
  `nestDepGet` (Tiefenbild auch ohne offene Aufnahme, mit zTop); `nestStockOf`, `nestSrcPos`.
- Nebenbei: Schlüssel `nestKey`/`nestDepKey` hängen die Modifikation nur an, wenn eine gewählt ist (sonst wären
  Aufnahme-Bahnen älterer Projekte einmal „veraltet“ gewesen). Laden: `originNest` ergänzt.
- Test `tests/ui-nest-nullpunkt.cjs`: Lochplatte, Aufnahme um Y, Tiefe 12, Spiel unten 0,2, Nullpunkt vorne links
  oben am Block. Zapfen-Oberseite in Aufspannung 2 (NC) = tiefster Taschenboden der Aufnahme (NC): Abweichung 0,000 mm.
  Ein/aus, NC-Hinweis, Laden, falsch gewendet → Hinweis. Bestanden.
- Offen: nicht an der Maschine getestet; nichts committet.

## 03.11.2026 (2) – Schnittwert-Presets (Nutzerwunsch)
Nutzer: Presets für Vorschübe, z. B. Preset 1 = Holz, 2 = Aluminium (langsamer), 3 = Stahl; jeder Fräser hat je
Preset eigene, gespeicherte Geschwindigkeiten.
- Neu `src/ui/cutsets.js`: Liste `CUTS.sets` [{id, name, material}] (Ablage `schnittwerte`), Werte je Fräser in
  `t.cuts[setId]` = {rpm, feed, plunge, ramp}; fehlt der Eintrag → `suggestCutting` mit dem Werkstoff des Presets.
  Standard: s1 Holz/hartholz, s2 Aluminium/alu, s3 Stahl/stahl. Neuer Werkstoff `stahl` in tools.js (vc 70, kfz 0,003,
  load 0,05, ap 0,3 – vorsichtig, nicht an der Maschine geprüft).
- Übernahme alter Bibliothek: Fräser mit Werten ≠ Aluminium-Vorschlag → ins Preset des zuletzt benutzten Werkstoffs
  (beim Nutzer: alu → 7 eigene Fräser T1, T16–T21 ins Preset Aluminium). `t.rpm/feed/…` bleiben unverändert (alt).
- Projekt: `p.cutSet` (gespeichert, Verlauf, Gedächtnis). `fixCutSet`: Werkstoff gewinnt (Preset mit gleichem Werkstoff,
  sonst null = „nur Werkstoff“ wie früher). Einrichtung: Feld „Schnittwerte“ statt „Werkstoff“ (Werkstoff nur ohne
  Preset), Knopf „Presets bearbeiten …“; Baum zeigt Preset neben „Werkzeuge“.
- `applyToolCut(op)`: neue Operation (nach Gedächtnis), Fräserwechsel, „Vorschlagen“, Preset-Wechsel (`setCutSet`:
  alle Operationen aller Seiten + Aufnahme, Bahnen veraltet). Verbindungsvorschub nur, wenn er Standard war.
  `toolCutEdited`: Wert in der Bibliothek geändert → Operationen mit dem alten Wert ziehen mit, eigene bleiben.
- Bibliothek: Abschnitt „Schnittwerte je Preset“ (Preset-Auswahl, Vorschlagen, 4 Werte, Hinweis „noch keine eigenen
  Werte“, eingeklappt „Preset verwalten“: Name, Werkstoff, neu, löschen). Englisch ergänzt.
- Test `tests/ui-presets.cjs` (23 Prüfungen, in run-all): bestanden.
- Nachbesserung nach `npm test`: 4-Achs-Adaptiv bekommt den Preset-Vorschub mit Spanausdünnung (sonst zu langsam);
  Preset-Namen werden übersetzt (Holz → Wood, Stahl → Steel); Hilfefenster für Name/Werkstoff unter „Preset verwalten“.
- Offen: Stahlwerte nur Startwerte; nicht an der Maschine getestet; nichts committet.

## 03.11.2026 – Negativ-Aufnahme: Form aus Modifikation (Nutzerwunsch, Bild 42)
Nutzer: „mir fehlt noch die einstellung für die negative aufnahm, man soll dort auch die modifizirte körper wählen können.“
- Neue Auswahl **„Form aus“** in „Tasche für das gewendete Teil“ (erscheint nur, wenn es M1, M2 … gibt):
  Original oder eine Modifikation. `cfg.body` = Modifikations-Id.
- `app.js`: `modBodyAt(id, model, rot, stock)` baut Teil + verlängerte Flächen in der Lage von Seite 1 (auch wenn gerade
  Seite 2 aktiv ist); `nestBuild` nimmt diesen Körper. `nestBodyKey` (Flächen, Füllungen, Rohteil Seite 1) steckt in
  `nestDepKey` und `nestKey` → geänderte Modifikation = neue Tasche, Aufnahme-Bahnen veraltet. Gelöschte Modifikation → Original.
- Test in `tests/ui-nest.cjs`: Lochplatte, Tiefe 16, M1 = Vorderseite bis Rohteilrand (offY 8): Tasche Y 42 → 50 mm,
  auf 3 mm gekürzt → 45 mm, M1 gelöscht → 42 mm; Bahn wird veraltet. Bestanden. Englischer Text ergänzt.
- Offen: nicht an der Maschine getestet; nichts committet (auch die Arbeit vom 02.11. nicht).

## 02.11.2026 – Parallel/Wasserlinie: „Eilgang“ beim Fräsen und Maßhaltigkeit (Nutzerwunsch, Bild 41)
Nutzer wörtlich: „Die Parallel verfahrwege, Wasserlinie machen manchmal eilgangbewegungen während des Fräsens … Das ist
ziemlich gefährlich“ und „Kannst du auch die Maßen prüfen, ob Parallel und Wasserlinie die exakten Maße von dem 3D-Modell
einhält und nicht zu weit reingeht?“ Gemessen an einer Kopie von 08b_Vordergehaeuse_Lagernase.fwk (Stand 02.11.).
- **Echte G0 im Material: keine.** Simulation der ganzen Kette und G-Code (ab37200v2) geprüft; Eilgänge gehen hoch, rüber
  und bis 1 mm über die Stelle.
- **Ursache des „Eilgangs“:** Luftschnitt-Beschleunigung. Parallel fuhr 3,9 m, Wasserlinie 8,3 m Schnittbahn mit F3000
  (= Eilgang der Carvera), fast alles direkt an der fertigen Fläche oder am Haltesteg M1 (Simulation: kein Abtrag → „Luft“).
  Jetzt beschleunigen Schlichten und Kontur nur, wo der Fräser ≥ 0,3 mm von jeder Fläche weg ist (`airContact: 0.3`).
  Folge: Am Projekt läuft alles mit F500; Parallel 24,7 → 31,8 min, Wasserlinie 23,3 → 38,5 min (+22 min, bewusst).
- **Maße, exakt gegen das Netz gemessen:** Wasserlinie hielt schon (höchstens 0,0002 mm im Teil). Parallel ging bis 0,029 mm
  ins Teil (Bohrungskante oben): Absenken aufs Raster, Verfeinerung nur bis 0,05 mm und nur in der Mitte, Weglassen von
  Punkten mit voller Genauigkeit, kurze Verbindungen gar nicht verfeinert. Jetzt: exaktes Absenken (MeshQuery wie Ecken),
  Prüfung von Mitte und Vierteln, über Eck an zu steilen Kanten, Verbindungen verfeinert, Weglassen mit halber Genauigkeit.
  Ergebnis höchstens 0,007 mm (Genauigkeit 0,01). Gegenprobe: alter Code fällt im neuen Test durch (Lochplatte: Kugel in zu
  enger Bohrung).
- **„Ergebnis prüfen“ meldete 1229 Zellen bis 5,9 mm Verletzung, war falsch:** Zellmitten lagen genau auf Kanten (X 21,
  Ecke X 7/Y −12; Modell mit runden Maßen). Neu: Nachmessen in der Zelle (`cellEdgeOk`), Projekt jetzt 0 Verletzungen.
- **Hinweis neu:** Eintauchvorschub > 1,5 × Schnittvorschub (Projekt: 4000 bei 500/1000). Wert nicht geändert, nur Warnung.
  Die 34 Eintauchbewegungen der Wasserlinie treffen kein Material.
- Gespeicherte Bahnen ändern sich erst nach „Neu berechnen“. Test `tests/schlicht-mass.js`.
- `npm test`: alles bestanden bis auf „Seite 2 NC-Ausgabe“ (lief parallel zu einem zweiten Testlauf, Zeitfehler); einzeln wiederholt: bestanden.
- **Offen:** Rest-Material laut Prüfung unverändert (68878 Zellen > 0,05 mm, u. a. Stellen, die der Ø3,175 nicht erreicht).
  Nicht an der Maschine getestet.

---

## 01.11.2026 (4) – Adaptiv: Leerfahrten mit Fräsvorschub (Nutzerwunsch, Bild 39)
Nutzer wörtlich: „bei adaptive clearing beim Fräsen tut es manchmal den Leergang mit Verfahrweggeschwindigkeit vom Fräsen begrenzen.“
Gemessen an einer Kopie von 08b_Vordergehaeuse_Lagernase.fwk (Schruppen F1000, Verbindung F4000, Schlichten F500).
- **Verbindung:** Streifte sie irgendwo Material, fuhr die ganze Gerade mit Schnittvorschub. Jetzt nur das streifende Stück
  plus 1 mm davor und danach (`grazeRuns`, `grazeLink` in ops.js). Am Projekt wandern 0,5 m von Schnitt zu Verbindung.
- **Hauchdünne Reste:** Lange Bahnen an der Tangente des runden Rohteils (bis 52 mm, praktisch nur ein Hauch Material) fuhren
  F1000. Jetzt gelten sie beim Schruppen als Luft, wenn die Abtragsrate mit F4000 höchstens 20 % der Soll-Last erreicht
  (`airSliver` in `limitLoad3`). Die 52-mm-Bahn: 3,1 s → 0,9 s.
- **Gegenteiliger Fehler gefunden:** Der Leerdurchgang (Schlichten, auch Kontur) trägt in der Simulation nichts ab und lief
  deshalb als „Luft“ mit F4000 statt F500, er war damit fast wirkungslos. Jetzt beschleunigt dort nur, was keine Fläche
  berührt (`airContact`). Das kostet am Projekt etwa 0,8 min.
- **Bilanz ehrlich:** Rund 236 min Laufzeit bleiben, am Ende +0,6 min. Es ging um einzelne auffällige Stellen, nicht um die
  Gesamtzeit; die Zeit steckt fast ganz im echten Schnitt (F1000 und von der Lastbegrenzung gesenkt, 186 min).
- Geometrie unverändert: Rohteil nach der Bahn alt/neu ohne Unterschied. Test `tests/leerfahrt.js`, in `npm test`.
- **Offen, nicht geändert:** Luftstücke unter 5 mm bleiben langsam (am Projekt 0,9 m, unter 1 min). Ist „Gleichmäßige
  Belastung“ aus, gibt es keine Luft-Beschleunigung innerhalb der Schnittbahnen, nur die Verbindungsregel wirkt.
  An der echten Maschine nicht getestet.

---

## 01.11.2026 (3) – GitHub: Autor MSproduktion, ohne Claude in den Commits (Nutzerwunsch)
Nutzer wörtlich: „Ich will schon hinschreiben, dass das KI-generiert ist, vom Cloud, aber ein bisschen weiter unten.“ und „MSproduktion soll der autor sein“.
- Die Commits sind neu erstellt: Autor MSproduktion (anonyme GitHub-Adresse), ohne Co-Author-Zeile.
  Der Hinweis „mit KI erstellt (Claude von Anthropic)“ steht unten im README. Für dieses Projekt künftig keine Co-Author-Zeile.
- Projekt derzeit privat, Veröffentlichung später. Lokale Sicherungen (nicht hochladen): `historie-vor-github`, `sicherung-vor-autor`.

---

## 01.11.2026 (2) – GitHub: Spenden und Bilder der Frässtrategien
Nutzer wörtlich: „Mach noch dort am besten eine Spender-Option mit der PayPal-Adresse … und zeige nach paar bilder mit den verschidenen frässtrategien.“
- `.github/FUNDING.yml` und Abschnitt „Spenden“ im README mit PayPal-Spendenlink.
- `assets/galerie/`: 9 Bilder, gerechnet im Testprofil aus Kopien (Impeller neu mit groben Testwerten, Verdichterrad mit den
  Bahnen aus Turbo_Wheelflat.fwk). Eilgänge und Verbindungen sind nur fürs Bild ausgeblendet. Das Skript liegt nicht im Projekt.
- **Offen, nicht behoben:** Die 4-Achs-Simulation am Verdichterrad zeigt am Ende an der Nabenbohrung einen schwarzen Fächer,
  am Impeller einen winzigen schwarzen Punkt an der Spitze. Vermutlich Lücke im Anzeige-Netz an der Achse, nicht untersucht.
  Das Simulationsbild des Verdichterrads ist deshalb nicht in der Galerie.

---

## 01.11.2026 – Vorbereitung für GitHub: Lizenz und Anleitung
Nutzer wörtlich: „mach auf der git seite eine einfache vollständige anleitung für das program und worauf man achten soll.“
- Lizenz: PolyForm Shield 1.0.0 (Nutzerwunsch: verändern und damit Geld verdienen erlaubt, Programm weiterverkaufen
  nicht, keine Haftung). `LICENSE` mit „Required Notice“ auf Matwej Schöck, `package.json` angepasst. Nicht „Open
  Source“ im engeren Sinn, im README steht deshalb „Source Available“.
- Neues `README.md` = einfache Anleitung mit Warnhinweis, 7 Schritten, Prüfliste, Bild `assets/screenshot.png`.
- Das bisherige ausführliche README heißt jetzt `HANDBUCH.md`. **Neue Funktionen künftig dort beschreiben**, im README
  nur, wenn sich Grundablauf oder Sicherheitshinweise ändern.
- Veröffentlicht: https://github.com/MSproduktion/OpenCam (öffentlich, ein Commit „Erste Revision“). Die alte Geschichte
  liegt nur lokal im Zweig `historie-vor-github`; diesen Zweig nicht hochladen.
- occt-import-js ist LGPL-2.1 und wird nur über npm geladen, nicht im Projekt mitgeliefert; im README genannt.

---

## 31.10.2026 (5) – Körper-Markierung in der Liste der Operationen (Nutzerwunsch, Bild 33)
Nutzer wörtlich: „Bei jeder Operation würde ich gerne noch ein Klein Markierung haben, für welchen Körper in diesem
verfahrwerk verwendet wird, damit man schnell checken kann, ob die richtige Körper Modifikation ausgewählt ist.“
- Gibt es Modifikationen, steht in jeder Zeile vor „T…“ ein Kästchen: Name der Modifikation (gold, `.tn-body.mod`)
  oder „Orig.“ (grau); Tooltip „Rechnet mit Körper M1 (Modifikation)“. Nicht bei Gravieren/Laser (kein Körper) und
  nicht ohne Modifikationen. app.js `bodyChip()` + `extra.chip` in `node()`.
- Test: ui-halt.cjs prüft „M1*|Orig.“. Bestanden: ui-halt, ui-lang, ui-help, ui-smoke.

## 31.10.2026 (4) – Tiefe je Seite (innen/außen) auch für Parallel und Wasserlinie (Nutzerwunsch)
Nutzer wörtlich: „Für Parallel-Tool- und Wasserlinie möchte ich auch Innen- und Außen-die Bearbeitungshöhe begrenzen
können.“
- Reiter Höhen → „Tiefe je Seite“ jetzt auch bei Parallel und Wasserlinie (dieselben Felder `boundary.innerLimit/
  innerDepth/outerLimit/outerDepth`), samt grüner/violetter Ebene im Bild.
- Neu `sideBan()` in region.js: je Grenze einmal `filterSides` auf Höhe der Grenze; ban(k, z) = Punkt liegt unter der
  Grenze seiner Seite, ban.floor(k) = Grenze dieser Zelle.
- Parallel: Punkte unter der Grenze → null (Lauf endet); das Lauf-Ende wird ohne Grenze gesucht und zAt hebt auf die
  Grenze → die Wand wird bis genau zur Grenze geschlichtet (sonst endete die Bahn oben an der Wandkante, 23,2 statt 20).
  `mv.zMin` hält auch Verbindungen über der Grenze (vorher Verbindung bei z 5 durch stehendes Material!).
- Wasserlinie: Stücke nach dem Rechnen je Punkt geprüft und geteilt (geschlossene Schleifen über den Anfang verbunden);
  die flachen Bereiche (shallowFill) laufen über opParallel mit.
- Test tests/seitentiefe.js erweitert (Kugel Ø6): innen genau 20, außen genau 10, nur außen begrenzt → innen bis zum
  Boden. Hinweis: das Testnetz hat 0,25 mm breite schräge Wände; dort weicht Parallel auch ohne Grenze bis zu 13 mm vom
  exakten Netz ab (Raster) – Prüfung daher mit 0,25 mm Spiel seitlich. Echte Teile (ui-alle) ohne Verletzung.

## 31.10.2026 (3) – Schlichten: „Rundungen und Schrägen auslassen“ (Nutzerwunsch)
Nutzer wörtlich: „Kannst du eine Option dazu fügen bei adaptive clearing schlichten, und zwar dass es gerundete Flächen
beim schlichten ignorieren soll und nicht bearbeiten soll. Wenn ich schlichte und es zustelltiefe, zum Beispiel von 5,
hat, dann kann es diese gerundete Fläche gar nicht schlichten, sondern es muss später ein Kugelfräser machen, zum
Beispiel. Also wenn der Haken an ist, dann sollen nur horizontale und vertikale Flächen geschichtet werden.“
- `op.finishSteepOnly` (Reiter Schlichten, unter „Ebene Böden“, nur wenn Wände an; Adaptiv/Rest/3D-Tasche über
  finishPass). In `finishGeo.exactLoops` wird jeder exakt an die Wand gelegte Punkt geprüft: Fräser δ = max(0,02;
  4·eps) zur Wand hin und δ·tan 80° höher – stößt er noch an, ist die Wand senkrecht (≥ ~80°), sonst Rundung/Schräge
  → Punkt fällt weg (Stück endet). Zwischenebenen (`slopes`) aus; „Zwischenbahnen“/„Stufenhöhe“ ausgeblendet.
- Prüfteil (demoPart, Ø6, Zustellung Wände 2): Kuppel 64 405 → 0 Schlichtpunkte, Zapfen 1289 → 1289, Taschenwände
  292 → 293, Ebenen 169 → 12, nie im Modell. Test: tests/schlicht-steil.js. Bestanden: finish, restrinne,
  schlicht-bohrung, bodenwand, schlicht-steil, ui-finish, ui-lang, ui-help, ui-memory.

## 31.10.2026 (2) – Kontur ab Kante: „Keine Kontur gefunden“, Reiter Bereich aufgeräumt, „Rohteil ignorieren“
Nutzer (Bild 32): „Es funktioniert noch nicht wie gedacht, und wenn ich auf Neu berechnen drücke, kommt diese
Fehlermeldung raus, und irgendwie ist es mir noch ein bisschen unübersichtlich in den Tab-Bereich.“ Danach: „Ich brauche
noch eine Einstellung für das Ignorieren des Rohteils, und dass die Sicherheitshöhe ab der Kontur gezählt wird, nicht ab
dem Rohmaterial, wenn der Haken angeklickt ist oder wenn die Option an ist.“
- Ursache „Keine Kontur gefunden“ (Kopie von 08b_Vordergehaeuse_Lagernase.fwk, Bohrung Ø13 · Z 49, M1, T21 Ø3,175):
  im Bereich war noch eine Fläche gewählt (`boundary.faces = [34]`) → centerMask ließ um die Bohrung nichts übrig.
  Jetzt: ab Kante sind die Kanten der Bereich (`cmask = null`), der Reiter Bereich zeigt nur Kontur folgt, Kanten,
  Hinweis und Körper; „Werkzeug-Begrenzung“ ausgeblendet. Kopie rechnet: 646 Bewegungen.
- `op.ignoreStock` (Kontur, Gruppe Rückzug, nicht gemerkt): Material = nur Teil (`min(Sin, Hc)`, außerhalb NEG) für
  Rampen/Abhebekarte; Rohteil danach weiter vom echten Stand (`Sreal`). `hts.safeZ` = Kontur oben (höchste Kante bzw.
  min(Oberkante, Modell oben)) + Sicherheitshöhe, `safeZ0` = normale Höhe für ersten Anfahrweg und Schluss-Rückzug,
  `above`: Mover.transit nimmt max(Abhebekarte + Abstand, Eintauchhöhe) – bei „immer auf Sicherheitshöhe“ zusätzlich
  safeZ. Feld „Sicherheitshöhe über der Kontur“ (= retract) ersetzt dann das normale; Ebene und Hinweis im Reiter Höhen
  über `opSafe`. Kopie: Wege dazwischen 50,0 (Kante 49 + 1) statt Rampe von oben; Anfang 64,5.
- Tests: kontur-kante.js (Bereich gilt nicht; Rampe ab Kante; Anfang/Ende normal; full = Kante + 5; minimal knapp
  über dem Teil; nie unter Zapfenoberkante), ui-kontur-kante.cjs (Reiter Bereich, Haken, Hinweis, Wege).
- Komplette Testreihe (`npm test`) bestanden (lief teils noch mit dem Stand vor diesen Änderungen); danach mit dem
  Endstand erneut bestanden: kontur-kante, kontur-form, einfach, lift, haltesteg, region, levels, ui-kontur-kante,
  ui-lang, ui-area, ui-ops, ui-help.

## 31.10.2026 – Kontur ab angeklickter Kante (Nutzerwunsch)
Nutzer wörtlich: „Bei Konturfräsen möchte ich auch gerne Kanten auswählen können, und dann einstellen, wie viel es ab
diese Kante runterfräst. Egal, ob Bohrung, Linie oder geschwungene Linie.“
- Kontur (2D-Profil) → „Kontur folgt: **angeklickten Kanten**“ (Reiter Bahnen und Bereich). Gruppe „Kanten“ (Bahnen)
  bzw. „Tiefe ab Kante“ (Höhen, ersetzt dort Ober-/Unterkante): „◩ Kanten im Bild wählen“, „Tiefe ab Kante“ (Vorgabe
  2 mm), je Kante eine Zeile „Bohrung Ø5 · Z 10“ / „Zapfen Ø8“ / „Linie 60 mm“ / „Bogen …“ / „Umlauf …“ mit eigener
  Tiefe (leer = Vorgabe) und ✕. Haltestege, Durchtrennen, „Welche Wände“ sind dabei aus.
- Kantensuche `src/core/edges.js` `contourEdges(pos)` (je Netz gecacht): scharfe (> 30°), nach außen gewölbte,
  nicht senkrechte Kanten zwischen nach oben zeigender Fläche und steiler Wand; auch offene Netzränder oben an einer
  steilen Wand (Netze ohne gemeinsame Punkte, z. B. Lochplatte). Zu Linien verbunden, an Ecken > 40° geteilt;
  Art Kreis (Bohrung/Zapfen über die Wandnormale), Linie, Bogen, Umlauf. `edgeDistXY` = Abstand in der Draufsicht,
  an offenen Enden nicht über das Ende hinaus.
- Gespeichert: `op.edgeSel = [{ p: Punkt auf der Kante in Dateikoordinaten, depth }]`, `op.edgeDepth`. Beim Rechnen
  löst die Oberfläche die Kanten auf (`profileEdgeChains`) und schickt `op.edgeChains` (Q in Weltkoordinaten).
- Rechnen (`opProfile`, ops2.js): je Kante Ebenen von ihrer Höhe bis Höhe − Tiefe (Zustelltiefe); auf jeder Ebene die
  normale Modellkontur, aber nur Punkte, die höchstens Fräserradius + Aufmaß + max(0,5; 3 Zellen) + 0,18·Tiefe neben
  einer dort aktiven Kante liegen; Grenze zwischen zwei Punkten wird halbiert (Bahn geht genau bis zum Linienende).
  Kanten, die an einem Ende zusammenstoßen und gleich tief sind, werden eine Linie (`joinChains`) → Bahn läuft im
  Bogen um die Ecke. Schlichtrunde je Endtiefe, Leerschnitt auf der untersten Ebene der Kante. Hinweise: keine Kante
  gewählt; Kante ohne Bahn; Tiefe > Schneidenlänge.
- Tiefen-Ebenen (Reiter Höhen): je Endtiefe ein goldener Streifen entlang der Kanten (Fräser-Ø breit), „Kante −3 mm“.
- Nebenbei: `edgeSel` und `body` (Modifikation) werden nicht mehr als Vorgabe für neue Operationen gemerkt (MEM_SKIP);
  vorher hätte eine neue Kontur die Kanten der letzten übernommen.
- Echte Teile (Kopien, nur gelesen): Lagernase 27 Kanten (Senkbohrungen 6,5/3,4, Flanschkanten, Ringe 22/24/32/42),
  Rückdeckel 12 Kanten.
- Tests: tests/kontur-kante.js (Kantensuche, Zapfen, Bohrung + Zapfen mit eigener Tiefe, Linie ohne Ecke, zwei Kanten
  um die Ecke, ohne Kante, ohne Schichten, Schlichtrunde), tests/ui-kontur-kante.cjs (Wahl, abwählen, Tiefe je Kante,
  Ebenen, Rechnen, Prüfung 0, Speichern/Laden, ✕).

## 30.10.2026 (21) – Aufspannungen in beliebiger Lage (Teil 2 des Nutzerwunschs)

- `p.sides` ist jetzt eine Liste beliebig vieler Aufspannungen. Jede k > 1 hat `turn` (3 × 3, Drehung des ganzen
  Werkstücks gegenüber Aufspannung 1). Altes `flip` x/y wird zur Drehung 180° um X/Y (beim Laden umgerechnet).
- `deriveSide(s0, turn)`: Modell `rot = turn · R0`, Rohteil-Körper starr mitgedreht (w_k = turn·(w_1 − shift_1) + shift_k).
  Achsparallel entsteht ein Quader bzw. Rundstab mit Achse x/y/z, schräg ein gedrehter Körper (srot).
- Weitere Funktionen:
  - `sideFrame(j)`, `sideAffine(a, b)` (Abbildung zwischen Aufspannungen), `sideMapper` (Stützbolzen), `fromPrev(k)`.
  - `addSide(key)`: Lage relativ zur aktuellen. `turnSide`, `setTurn`, `startSideUpPick` (◩ Fläche nach oben, Rodrigues
    `rotTo`).
  - `deleteSide(i)`: nur bei Wegfall einer vorherigen neue Einrichtung, sonst bleiben die Bahnen gültig.
- Rechner:
  - Vorherige Aufspannungen werden leise eingerichtet, jede mit eigenem `from`, sofern sich ihr `sideKey` geändert hat
    (`S.worker.sideKeys`).
  - `deriveStock` (src/core/setups.js) rechnet das Ausgangs-Rohteil genau als oberste Stelle von
    Rohteil ∩ {z_j ≤ Sj}. Materialschichten unter 0,02 mm zählen als frei: auf A1 bis genau auf die Unterseite gefräst
    ergab sonst „0 % frei“.
  - Ersetzt die alte 2D-Wende-Abbildung. Die Aufnahme hat jetzt die Seiten-Nummer 'nest' statt 2.
- Wichtig: Ab A2 dauert die Einrichtung länger, weil die vorherigen nachsimuliert werden (Lochplatte: 1,8 s). Tests
  müssen auf `S.workerReady` warten.
- Oberfläche:
  - Baum A1, A2 … und „+“.
  - Einrichtung A1: „Aufspannungen“ mit „Neue Lage“.
  - Ak: „Lage dieser Aufspannung“ (Weiterdrehen, Seite nach oben, Fläche nach oben, Rohteilmaß, ←, + Aufspannung,
    löschen), dazu Modifikationen.
  - NC: Name und Hinweis „Aufspannung k“.
- Tests: tests/setups.js (Rechenkern), tests/ui-aufspannungen.cjs (neu), ui-sides angepasst.
- Komplette Testreihe (mit 4-Achs, 74 Gruppen): alle bestanden.

## 30.10.2026 (20) – Modifikationen M1, M2 … statt eines Haltekörpers (Nutzerwunsch)

Nutzer: verändertes Modell soll als „Modifikation 1“ erscheinen. Jede Bearbeitung wählt den Körper: ohne oder mit
Modifikation, bei mehreren entsprechend mehr. Beim Umspannen in beliebige Lage soll das Programm wissen, dass dort noch
nichts bearbeitet ist. Speichern als M1, M2, M3.
Antworten: Länge veränderbar; eine Modifikation baut auf einer anderen oder auf dem Original auf; mehr Aufspannungen in
beliebiger Lage (Teil 2, folgt).
- `p.mods = [{ id, name, base, faces: [{ g, len (mm | null = bis Rohteilrand), fill }] }]`:
  - `modFaces` löst die Grundlagen auf; eigene Angaben gehen vor.
  - `holderMesh` begrenzt jede Fläche auf len und liefert `reach` (Weg bis zum Rohteilrand) für die Anzeige.
- Bedienung:
  - Baum: „M1 · Modifikation“ unter der Einrichtung. Panel `renderMod`: Name, „Baut auf“, Flächen anklicken/füllen,
    „+ darauf aufbauend“, Löschen, Länge je Fläche (leer = bis Rohteil), „Benutzt von“.
  - Einrichtung: Gruppe „Modifikationen“ mit „+ Modifikation“.
  - Bearbeitung, Reiter Bereich: „Rechnen mit“ (Original / M1 / M2 …, `op.body`). `field()` kann jetzt `options` als Funktion.
  - Im Bild (türkis) erscheint der Körper der gewählten Modifikation bzw. Bearbeitung.
- Rechner:
  - Das Netz ist Teil + Stützbolzen. Die Körper kommen als `bodies` (id, key, pos) mit `setup` oder einzeln mit `cmd: 'bodies'`.
    Das löst keine neue Einrichtung aus: Nur die Bearbeitungen mit diesem Körper werden veraltet (`modsChanged`: ver++ für
    Ops, die die Modifikation oder eine darauf aufbauende benutzen).
  - `bodySetup(id)`: Raster des Körpers frisch gebaut, je key zwischengespeichert.
  - Prüfen: Verletzung gegen das echte Teil. Was die benutzten Körper stehen lassen wollen, zählt nicht als Rest.
- Alter Haltekörper (`p.hold`) wird beim Laden M1. Bearbeitungen von Seite 1 bekommen M1, „ignorieren“ wird Original.
- Test: tests/ui-halt.cjs (umgebaut, 28 Prüfungen).

## 30.10.2026 (19) – Haltekörper: Fläche bis zum Rohteilrand verlängern (nur zum Fräsen)

Nutzer: „eine Fläche weiter extrudieren, aber nur für den Verfahrweg … damit ich das Teil für spätere Bearbeitungen
greifen kann … per Auswahl anklicken, bis zum Ende des Rohteils, egal auf welcher Seite … Leerraum der Bohrung soll auch
angeklickt werden können … andere Farbe“. Abgesprochen: gilt für Seite 1, Seite 2 fräst ihn weg; je Op „ignorieren“.
- Geometrie in src/core/holder.js:
  - `planarFace` (je Netz zwischengespeichert): eben ±1,8°, Richtung nach außen per Strahl-Parität, Randlinien als
    Außenränder und Öffnungen.
  - `holderMesh`: Wände und Stirnseite. Jeder Punkt reicht bis zum Rohteilrand (Halbierung gegen `stockContains`:
    Quader, Rund stehend/liegend, gedreht). Die Stirnseite wird bis ≤ s (≥ 1,5 mm) unterteilt und folgt so gewölbten Rändern.
  - Gefüllte Öffnungen gehören zur Fläche.
  - `holeAt`, `holeCenters`.
- app.js:
  - `p.hold = { on, items: [{ g, fill: [Dateikoordinaten] }] }`, gespeichert, geladen und rückgängig machbar.
  - Ersetzen des Modells löscht ihn.
  - Gruppe „Haltekörper“ in der Einrichtung mit Pick-Modus `hold` (faces): ebene Fläche = an/aus; Punkt in einer Öffnung
    einer gewählten Fläche bzw. Strahl durch sie hindurch (`onMiss`) = füllen/leeren.
  - „Alle Öffnungen füllen“ und „Entfernen“.
  - Nur auf Seite 1, nicht in der Aufnahme, nicht bei 4-Achs.
- Rechnen: Das Netz an den Rechner ist Teil + Stützbolzen + Haltekörper (`holdTris` am Ende).
  - compute-main `noHold()`: eigene, frisch gebaute Einrichtung ohne Haltekörper. Geerbte Zwischenspeicher (clCache …)
    hatten zuerst den Haltekörper mitgenommen.
  - Op mit `ignoreHold` rechnet damit (Reiter Bereich, Haken nur sichtbar, wenn es einen Haltekörper gibt: `HOLD_UI`).
  - Prüfen: Verletzung gegen das Teil ohne Haltekörper; über dem Teil stehender Haltekörper zählt nicht als Rest.
- Anzeige: `viewer.setHold`, türkis 50 % mit Kanten, blendet mit „Modell“ aus.
- Lagernase (Kopie): Flanschfläche mit 5 Öffnungen, alle gefüllt, Rundmaterial.
- Test: tests/ui-halt.cjs (20 Prüfungen: Steg bleibt vor dem Teil, ignorieren fräst ihn, keine Verletzung, Speichern/Laden,
  Rückgängig, Seite 2).
- Komplette Testreihe (mit 4-Achs, 72 Gruppen): alle bestanden.

## 30.10.2026 (18) – Messen am Modell statt am Rohteil, mehr Einrasten; Tiefen-Ebenen; Haken Sicherheitshöhe

Nutzer: „wenn ich versuche etwas zu messen, misst es immer auf der Oberfläche, manchmal sogar vom Rohteil, obwohl ich
zum Beispiel was innen antasten möchte, und mir fehlen noch die Auto-Snap-In-Funktionen … Bei der Begrenzung außen/innen
Tiefe eine durchsichtige Ebene, bis wo gefräst wird, bevor ich neu berechnen drücke. Einen Haken für Sicherheitshöhe.“

- Ursache Messen: `measurePick` traf das durchsichtige Rohteil (Hülle vor dem Modell) zuerst → jeder Punkt auf der
  Rohteil-Oberfläche, und weil der Treffer vor allem lag, galten alle Fangpunkte als verdeckt (kein Einrasten).
  Jetzt: Modell (und Simulation) verdecken, das Rohteil zählt nur, wo kein Modell getroffen wird.
- Neu beim Einrasten (viewer.js):
  - Boden einer Bohrung/Senkung → „Kreismitte Boden“ auf Bodenhöhe (kleine Kreise überall auf dem Boden, große nur nahe der Mitte).
  - Öffnungs-Fang greift nicht mehr, wenn der Strahl in der Bohrung selbst trifft (Boden/Wand), so misst man innen.
  - Bohrungstiefe per Strahl ab Kreismitte (`_holeDepth`): Tiefe oder „durchgehend“.
  - Rohteil-Ecken/Kanten-/Flächenmitten (`stockSnapPts`, Art „Rohteil-…“) außerhalb des Modells.
  - Flächennormale je Punkt (`n`).
- Messfenster:
  - „Fangen“ mit Schaltern Ecken/Mitten/Kreise/Kanten/Rohteil (gemerkt: `SETTINGS.measSnap`).
  - Zwei Flächen ergeben „Flächen parallel“ (Abstand) bzw. „Winkel der Flächen“, eine Fläche ergibt „Senkrecht zur Fläche“.
  - Das wird nur angezeigt, wenn es vom Punktabstand abweicht.
  - Kreis mit Tiefe oder „durchgehend“.
- Reiter „Höhen“: durchsichtige Ebenen vor dem Rechnen (`depthPlanes`, `viewer.setDepthPlanes`):
  - Unterkante bzw. Oberkante, wenn eingestellt.
  - Außen bis bzw. Innen bis, wenn begrenzt.
  - Außen/innen werden je Höhe wie beim Rechnen bestimmt (`filterSides` auf einem Höhenraster ≈ 400 Zellen, `sideCells`).
    Ein Umriss von oben war bei abgestuften Teilen (Rückdeckel: Grundplatte) falsch.
  - Hinweis „keine Tasche auf dieser Höhe“.
  - Schilder vorne rechts untereinander.
  - Vorschau schon beim Tippen (`onChange.preview`), übernommen wird erst mit Enter.
- Haken „Sicherheitshöhe im Bild zeigen“ unter der Abhebehöhe (`SETTINGS.showLift`).
- Meldungen (`toast`), Nutzer: „Fehlermeldung klein … kleiner Button zum Ausklappen … nicht die Einstellungen
  überdeckt … rechts und links als Breite ziehen“:
  - `#toast` liegt jetzt in `#view` (oben rechts, links neben den Sichtbarkeits-Schaltern). Es folgt so der Breite der Seitenleisten.
  - Lange Texte stehen erst zweizeilig, „mehr“ klappt sie ganz auf. Aufgeklappt bleibt die Meldung stehen.
  - × schließt eine Meldung. Solange die Maus auf ihr ist, verschwindet sie nicht.
- Test: tests/ui-messen.cjs (neu: Messen, Ebenen, Meldungen). Komplette Testreihe: siehe (19), alle bestanden.

## 30.10.2026 (17) – Erklärzeichnungen nachgebessert (Nutzer: Adaptiv zu ähnlich wie 3D-Tasche; Bahn hinter der Wand sichtbar)

- `pocket()` merkt sich die Öffnung. Neu:
  - `inPocket(fn)`: Bahn am Taschenboden nur durch die Öffnung sichtbar; die vordere Oberkante verdeckt einen Streifen
    des Bodens.
  - `toolInPocket`: Fräser in der Tasche, unten beschnitten, oben frei.
  - `flutes`: Schneiden-Streifen auf dem Fräser.
- 3D-Tasche: Bahn und Fräser beschnitten, Fräser hinten links und kürzer.
- Adaptiv ganz neu: tiefe, nach vorne offene Nut (Boden und drei Wände). Am Boden runde Umläufe mit Halbkreis-Enden,
  der Fräser mit Schneiden über die volle Wandhöhe. Unterschrift „Volle Tiefe, runde Bahnen, nie Vollnut“. Damit
  klar anders als die flache 3D-Tasche mit eckigen Ringen.
- Adaptiv: Fräser vorne am äußeren Umlauf in der offenen Nut (vorher stand er im Bild vor der rechten Wand).
- Planen (Nutzer: „Fräser über dem Rohmaterial, obwohl die Bahn durch das Rohmaterial führt“): rechts schon geplant
  (hell, glatt, Bahnen), links steht die Schicht noch (rau). Der Fräser fährt nach vorne und steckt zur Hälfte in der
  Schicht. In ihrer Kante ist seine runde Spur ausgeschnitten, sein unterer Teil ist links verdeckt und rechts zu sehen,
  vor ihm läuft die Bahn gestrichelt weiter.
- Ganze Testreihe bestanden.

---

## 30.10.2026 (16) – Prüfmeldungen „Eilgang im Material“ und „Schaftkontakt“ untersucht und berichtigt

Gefunden bei der Messung aus (15). Diese Meldungen gab es schon vorher:
- Test-Körper: 8× Eilgang.
- Rückdeckel: 1× Eilgang.
- Pleuel: 1× Schaft.

Untersucht mit aufgezeichneten Aufträgen und `eil-ana.mjs`, `eil-fein.mjs`, `eil-drop.mjs` im Zwischenordner.

1. Rasterartefakt: Der Fräser fährt tangential an einer Wand entlang, Randzellen liegen 0,01–0,05 mm im Kreis.
   - Bei Schnitten verzeiht die Bauteilprüfung das schon (Randtoleranz). Bei Eilgang und Schaft gab es keine Toleranz.
   - Neu in `StockSim` (JS) und `Sim` (Kern, gleich gerechnet): Für die Eilgang- und die Schaftmeldung zählt der
     äußerste Ring von ¾ Zelle nicht. Abgetragen wird dort weiter. Ein echter Eilgang durchs Material trifft immer
     auch innere Zellen.
   - Ergebnis: Pleuel 0, Test-Körper 4 (die echten Fälle, siehe 3).
2. Echter Fehler (Rückdeckel): Schlichten mit Wandaufmaß −0,1. Die Einfahrhöhe (`materialTop`) zählte nur Material
   über dem Bauteil (`Hc`), der Eilgang nach unten streifte deshalb den 0,1-mm-Streifen.
   - `runFinish` gibt dem Mover bei negativem Aufmaß die Bauteilhöhe seitlich um das Aufmaß verkleinert (Kreis-Minimum
     über `-Hc`) und um das Höhen-Aufmaß gesenkt.
   - Ergebnis: Rückdeckel 0 Eilgänge, Bewegungen und Zeit gleich.
3. Test-Körper: Die Operation schruppt nicht (`rough: false`) und rechnet mit einem schon geschruppten Teil. Die Prüfung
   beginnt mit dem vollen Rohteil, die Eilgänge sind also echt.
   - Neu im Prüfergebnis (`sim.js`): Hinweis „… schruppt nicht und rechnet mit einem schon geschruppten Teil … Vorher
     schruppen oder ‚Schruppen‘ einschalten“.

Bahnen aller Projekte unverändert, außer Rückdeckel (nur das Einfahren). Kein Bauteil verletzt. `tests/kern.js`: Kern
und JS gleich, auch die Ereignisse.

## 30.10.2026 (15) – Rechnen schneller: Engpässe in Rust und Leerläufe beseitigt (Nutzer: Empfehlung umsetzen, gründlich testen)

Vorgehen: zuerst gemessen (Profiler über aufgezeichnete Rechenaufträge: `replay.mjs`, `tisch.json`, `lagernase.json`
im Zwischenordner), dann gezielt umgebaut.

Neu im Rust-Kern:
- `edt` und `disk_max`: bitgleich zu JavaScript, 2,5–5× schneller. In `grid.js` ab 4096 Zellen bzw. Radius ≥ 1,5;
  `edtJS` und `diskMaxJS` bleiben als Rückfall.
- `kern/src/adaptive.rs`: `adaptiveClear` vollständig nachgebaut, mit `Math.hypot` wie in V8 und gleichem Heap.
  - Einzige Abweichung: `sin` und `cos` runden in Rust in der letzten Stelle manchmal anders. Ab dort verschiebt sich
    die Bahn minimal, bei gleichen Durchgängen, gleichem Rest und gleicher Weglänge.
  - In allen echten Projekten kamen bitgleiche Bahnen heraus.
  - `adaptive.js` ruft den Kern auf; `adaptiveClearJS` rechnet ohne Kern, mit `o.trace` oder mit `FW_ADAPTIVE_JS`.

Leerläufe im Kern, ohne Ergebnisänderung:
- A*: Generationszähler statt bei jedem Aufruf neu angelegter Rasterfelder.
- Kandidatenliste für Startpunkte, neu nur nach Änderung von d2c. Ebenso die Aufräumliste, neu nur mit dem Abstandsfeld.
- Verbindungsweg erst nach einem gelungenen Durchgang. Die vom Versuch abgeräumten Zellen werden dafür kurz
  zurückgesetzt, damit der Weg das Material von vorher sieht wie in JavaScript.
- Ergebnis: Tisch-Body Ebene 0 1,57 s → 0,38 s, leere Ebene 2,5 s → 0,23 s.

Leerläufe in `ops.js`, bitgleich:
- `LiftMap.track(sim)`: Die Abhebe-Karte (`maxPool` + `diskMax` sowie `q(r)` für die Wegsuche) wird nur im Bereich neu
  gerechnet, den die Simulation geändert hat (`StockSim.liftBox`).
- `freePath`: Zeilenbereiche wie `segFree`, Prüfpunkte grob vor fein.
- `Mover.segFree`: Prüfpunkte grob vor fein (jeder 8., 4., 2., 1.). Das Fadenziehen braucht 3,6 s → unter 1 s.

Gemessen (`ui-qual.cjs`, alte Fassung als zweite Arbeitskopie):
- Alle Projekte mit gleichen Bewegungen, Zeiten, Schnittwegen und Prüfergebnissen.
- Tisch-Body 9,8 → 1,3 s, 08b 6,1 → 3,9 s, 08b Aufnahme 8,7 → 4,5 s, Pleuel 6,8 → 3,9 s, Rückdeckel 4,5 → 2,3 s,
  Test-Körper 1,9 → 0,9 s.
- Lagernase-Aufzeichnung (adaptiv) 23,9 → 17,9 s.

Erkenntnis zur Empfehlung: Rust allein bringt bei den Zählschleifen wenig (V8 ist dort fast so schnell). Der große
Gewinn kam aus vermiedener Arbeit.

Offen und bemerkt, beides gab es schon vorher:
- Die Prüfung meldet „Eilgang im Material“: Test-Körper 8×, Rückdeckel 1×.
- Pleuel: 1× Schaftberührung.

Tests: `tests/kern.js` erweitert (edt und diskMax bitgleich; Adaptiv JS gegen Rust auf 3 Ebenen). Ganze Testreihe
bestanden.

## 30.10.2026 (14) – Erklärzeichnungen der Werkzeugleiste verbessert (Nutzer: Bilder 3D-Tasche, Kontur, Adaptiv, Gravieren, Gewinde)

- 3D-Tasche, Adaptiv (`pocket()` in `diagrams3d.js`): Der Taschenboden ist jetzt dunkler als die Oberseite, dazu
  kommen Kanten an der Öffnung (hinten dunkel, vorne hell). Vorher wirkte der vordere Teil wie eine stehende Fläche.
- Kontur: Die Bahn hinter dem Teil wird zuerst gezeichnet und vom Teil verdeckt. Über dem Teil erscheint sie
  gestrichelt (Ausschnitt auf den Umriss des Teils), so sieht man, was dahinter liegt.
- Adaptiv: Die Tasche ist eckig, die Bahn läuft in runden Umläufen mit abgerundeten Ecken, innen in Halbbögen – wie
  im Programm. Unterschrift „runde Bahnen statt Vollnut“.
- Gravieren: „OP“ statt „FW“; der Fräser steht am hinteren Ende des P (verdeckt nichts).
- Gewinde: Schnitt mit weggenommenem vorderem Viertel. Man sieht das Zahnprofil an den Schnittflächen, die
  Gewindegänge an der Bohrungswand, den Gewindefräser mit drei Zahnscheiben und die Spiralbahn.
- Englische Texte angepasst; texts.js bestanden.

## 30.10.2026 (13) – Aufnahme bleibt im Projekt, Export als OBJ/STL (Nutzerwunsch)

- `nest.js` ist in zwei Schritte geteilt; `buildNest` = `nestMesh(nestDepth(…))`, Ergebnis unverändert.
  - `nestDepth`: Tiefenbild mit Spiel, Auffüllen und Freistichen; das ist die eigentliche Aufnahme.
  - `nestMesh`: Opferblock und Netz.
- Zwischenspeicher `S.nestDep` = {key, dep, N, meshKey}:
  - `nestDepKey()`: Taschen-Einstellungen, Freistich-Radius, Teil-Drehung, Rohteil-Drehung, Maßstab und eine Prüfsumme
    des Teilnetzes.
  - Das Netz wird gemerkt, solange `cfg` gleich bleibt. Die Flächengruppen kommen in `N.groups`.
  - Lagernase: Aufnahme zum ersten Mal öffnen 5,3 s, nach dem Laden 2,5 s, erneut 0,5 s, zurück zum Teil 0,2 s.
- Projekt: `nestDepth` ist das Tiefenbild in µm als Uint32, gepackt mit gzip (CompressionStream), in base64.
  - Gespeichert wird es nur, wenn der Schlüssel zum aktuellen Teil passt. Beim Laden wird es übernommen.
  - Lagernase: 169 KB, Projektkopie gesamt 0,6 MB.
- Export: `meshexport.js` mit `toOBJ` (gemeinsame Eckpunkte, auf 0,1 µm gerundet) und `toSTL` (binär).
  - Knopf „Aufnahme exportieren (OBJ/STL) …“ (`#nest-export`), neuer Dialog `fw:savePath`, der nur den Pfad liefert.
    Das Format folgt der Endung.
  - Lagernase: OBJ 20,5 MB in 1 s, STL 32 MB, 675 804 Dreiecke. Die OBJ-Datei wieder eingelesen ergibt dieselbe Zahl
    Dreiecke und dieselben Maße.
- Tests: ui-nest erweitert (im Projekt gespeichert, nach dem Laden nicht neu berechnet, OBJ- und STL-Inhalt geprüft).
  In ui-knoepfe wird `fw:savePath` abgefangen.

## 30.10.2026 (12) – Frage: Ist die Aufnahme wirklich so eckig? (nur gemessen, nichts geändert)

Gemessen an der Lagernase-Aufnahme ohne Freistiche (Skript im Zwischenordner `nest-abw.mjs`): Stichproben auf dem
Taschennetz, Abstand zum echten, gewendeten Teil.
- Schrägen: Median 0,024 mm, 99 % unter 0,065 mm. Die sichtbaren Stufen sind Rasterzellen von 0,05 mm, die durch die
  flache Schattierung je Dreieck stark auffallen.
- Böden: Median 0,002 mm.
- Wände, waagerecht zum Umriss des Teils von oben auf derselben Höhe gemessen: Median 0,083 mm, 99 % 0,118 mm bei
  eingestelltem Spiel 0,05 mm. Die Tasche ist also rund 0,03–0,07 mm weiter als eingestellt.
  Ursachen: Das Raster nimmt je Zelle die höchste Stelle des Teils (das Teil wird bis etwa eine halbe Zelle dicker),
  das Spiel wird auf ganze Zellen gerundet, und die Wandlage ist zur höheren Seite verschoben (LEV 0,6).
- Möglich, falls gewünscht: glatte Schattierung des Aufnahme-Netzes für die Anzeige; Spiel um die Rastervergrößerung
  verringern, damit das eingestellte Spiel stimmt.

## 30.10.2026 (11) – FEHLER aus (10) behoben: lange schräge Schnitte quer durch die Aufnahme (Nutzer: Bild, „da ist was schief gelaufen“)

Ursache: Die Verbindung zweier Freistiche zu einer Nut war viel zu großzügig.
- Gesucht wurde im Umkreis von 12 R, also etwa 20 mm.
- Der Mittelpunkt galt als bestätigt, wenn irgendeine Ecke im Umkreis von 0,75 × Abstand lag.

So wurden Ecken verbunden, die nicht zusammengehören: das Flanschende mit der Rinne, und quer über die Tasche. Meine
Nahaufnahmen in (10) zeigten das schon; ich habe die schrägen Nuten fälschlich für die richtigen gehalten.

Behoben (`nest.js`):
- Suchweite `reach(ΔL)` = max(R, 2,75 · ΔL), also so weit, wie eine Kante bei einer Schräge ab etwa 20° wandern kann.
- Mittelpunkt nur im Umkreis von max(0,5 R; 0,3 × Abstand).
- `pathOK`: Der Weg der Nut muss überall in der Tasche mindestens so tief liegen wie die Nut (Toleranz 0,3 mm). Sonst
  wird die Nut nicht gefräst. Das gilt auch für `extend`.

Neue Prüfungen (`tests/nest.js`, `cornerCheck`):
- Überschnitt: Keine Stelle wird tiefer gefräst als irgendwo im Umkreis von 2 Freistich-Radien gefordert.
- Erreichbarkeit je 0,1 mm Tiefe, gezählt nur an Ecken. Schmale Streifen wie der Scheitel eines liegenden Rohrs
  erreicht kein Fräser dieser Größe, die zählen nicht.
- Neues Testteil „Rohr mit Flansch“ wie ein Lagergehäuse: Der Code aus (10) hatte 999 Überschnitt-Zellen, jetzt 0.

Lagernase (nur gelesen):
- Überschnitt: (10) 2937 Zellen bis 1,04 mm tief, jetzt 0, auch bei Freistichen für Ø2 und Ø1.
- Ecken unerreichbar: jetzt 3 Zellen auf einer Tiefe.
- Rechenzeit 4,2 s.

`__fw.api.nestChanged` ist neu als Test-Zugang.

## 30.10.2026 (10) – Freistiche folgen Fase und Rundung über die ganze Tiefe (Nutzer: Bild der Flanschnut, „müssten entlang der Kante drin sein“)

Ursache: Freistiche gab es nur auf einzelnen Tiefenstufen (16 häufigste Tiefen und 4 Bruchteile). Bei einer 45°-Fase
oder Rundung wandert die Innenecke mit der Tiefe an der Wand entlang. Zwischen den Stufen fehlte dann der Freistich,
dort stünde das Teil an.

Neu (`nest.js`):
- `cornerFinder(D, nx, rc, rr, sc)`: die bisherige Eckensuche als Funktion für ein Fenster oder Raster.
- Grobe Stufen: wie bisher, dazu alle 1 mm.
- `between`: Zwischen einem Freistich und dem nächsten tieferen derselben Ecke (≤ 12 R) wird auf halber Tiefe im
  Fenster drumherum nachgerechnet (Fenster = 4 R + 4 Zellen). Das geht rekursiv, bis die Punkte ≤ 0,3 R auseinander
  liegen. Findet sich dazwischen keine Ecke, ist es nicht dieselbe Kante.
- `groove`: Nut entlang der Kette, die Tiefe läuft linear mit.
- `extend`: Kettenenden werden nach oben (bis 0) bzw. unten verfolgt. Der Schritt halbiert sich, wenn die Ecke zu weit
  wandert.
- Großes Raster (> 250k Zellen): grobe Suche im halb so feinen Raster (Minimum je 2 × 2), jede Ecke dann fein im Fenster.
  Lagernase: 4,0 s (vorher 3,7 s; ohne den Trick 5,3 s).

Prüfung (Zwischenordner `nest-ecken.mjs`), je 0,1 mm Tiefe: Kommt der Fräser in der fertigen Tasche überall hin, wo das
Teil ist?
- Lagernase: vorher 12074 Zellen auf 73 von 99 Tiefen, jetzt 569 auf 16. Der Rest liegt ganz unten in der Rinne, wo der
  Streifen schmaler als der Fräser ist (keine Ecke, sondern die Wölbung).
- Test `nest.js` neu: Quader mit 45°-Fase. Der alte Code ergab 1275 Stellen auf 20 Tiefen, jetzt 0.
- ui-nest bestanden.

## 30.10.2026 (9) – Größe der Freistiche einstellbar (Nutzer: „für einen dünneren Fräser brauche ich nicht so eine große Rundung“)

- Neu in der Aufnahme unter „Freistiche in den Ecken“: Auswahl „Freistiche für Fräser“.
  - Optionen: „Automatisch (Ø…, kleinster Fräser)“ (wie bisher) oder jeder Durchmesser der schneidenden Fräser aus der
    Bibliothek. Ein gespeicherter Wert, der dort fehlt, bleibt trotzdem wählbar.
  - `cfg.reliefDia` ist 'auto' oder eine Zahl in mm (in `NEST_DEFAULTS`).
  - `nestReliefR(p, ops)` liefert den Radius für `buildNest` und `nestKey`.
  - `nestToolCheck` passt nur noch bei „Automatisch“ an.
- Ist der kleinste Fräser der Aufnahme-Operationen größer als die eingestellten Freistiche, erscheint ein Warnhinweis.
- Test: ui-nest um drei Prüfungen erweitert (Ø1 eingestellt → cornerR 0,5 und Hinweis, zurück auf automatisch).
  Ebenfalls bestanden: ui-lang, texts, nest.js.

## 30.10.2026 (8) – Negativ-Aufnahme sauberer (Nutzer: Bild der Lagernase-Aufnahme, „noch nicht ganz sauber“)

Gesehen an 08b_Vordergehaeuse_Lagernase (nur gelesen):
- 170 Freistiche. An Ecken, die mit der Tiefe wandern, saß je Tiefenstufe ein eigener Kreis knapp neben dem vorigen.
  Das betrifft Ecken, an denen eine Wand schräg oder rund ist (liegendes Rohr). Ergebnis: wolkige Ränder an den
  Nut- und Rinnenenden.
- Umrisslinien wurden für jede Tiefenstufe gezeichnet, also auch als Höhenlinien auf Schrägen und als gestapelte Ringe
  mitten auf hohen Wänden.

Geändert (`nest.js`):
- Stufen jetzt von tief nach flach. Jeder Freistich wird mit dem nächsten tieferen derselben Ecke (Abstand < 3 R)
  verbunden, entlang der Verbindung wird mit gestempelt. So entsteht eine durchgehende Nut statt Kreis neben Kreis.
  Gezählt wird die Nut einmal: Lagernase 12 statt 170.
- Linien nur an der Oberkante echter Stufen: Oben liegt die Fläche dieser Stufe, darunter geht es um mindestens
  `steepMin` = max(0,1 mm; 3 Zellen) tiefer.
- `info.center` (Taschenmitte) kommt neu dazu, für Prüfungen.

Verworfen, weil gemessen schlechter:
- „Freistich nur zwischen zwei steilen Wänden“: an den Nutenden bis 0,74 mm Material stehen gelassen.
- „Überspringen, wenn tiefer schon freigestellt“: 57 Stellen mehr.
- „T-Freistich in die senkrechte Wand“: weniger Material, aber große seitliche Ausbuchtungen.

Messung (Zwischenordner `nest-check.mjs`): idealer 3D-Flachfräser Ø3,175, wo bleibt mehr als 0,06 mm über der
geforderten Tiefe stehen, nur im Inneren von Flächen:
- alt und neu gleich: 6211 Stellen, höchstens 0,35 mm. Der Rest ist die Wölbung der Rinne mit einem Flachfräser,
  dafür braucht es Schlichten mit Kugelfräser.

Tests: nest.js (neu: Keil-Schräge, nur Linien an der Oberkante; der alte Code hatte 9 Linienhöhen), ui-nest.

## 30.10.2026 (7) – Punkt am Modell antippen von allen Seiten (Nutzer: „nicht von allen Seiten, nicht für alle Bohrungen oder Linien“)

Ursachen:
- Kreise und gerundete Ecken wurden nur in waagerechten Schnitten unter nach oben zeigenden Flächen gesucht. Bohrungen
  in Seitenwänden, schrägen Flächen und der untere Rand von unten fehlten.
- „Kante“ und „Ecke“ kamen von den Dreiecken unter der Maus. Damit rastete man an unsichtbaren Diagonalen in ebenen
  Flächen und an jedem Netzpunkt runder Flächen ein.

Neu:
- `snapgeo.js`:
  - `planeDirs` (alle Richtungen ebener Flächen, +Z immer dabei) und `frameOf`.
  - `snapFrames`: dieselbe Schnittsuche je Richtung im gedrehten Netz, Ergebnis in lokalen Koordinaten mit R.
  - `edgeFeatures`: Formkanten wie gezeichnet (Knick > 30° oder Rand), echte Ecken (Knick > 30°, Ende oder
    Abzweig) und Kantenmitten gerader Kanten zwischen zwei Ecken.
- `viewer.measurePick` (Modell), Reihenfolge:
  1. echte Ecke ≤ 10 px
  2. Kantenmitte ≤ 8 px
  3. Rand oder Wand eines ganzen Kreises
  4. gedachte Ecke
  5. Strahl durch eine Öffnung (auch knapp über dem Rand)
  6. Ecke 12 px, Kantenmitte 10 px, Kante 8 px, Fläche
  7. Kreis- oder Bogenmitte
- Nur Ränder, deren Fläche zur Kamera zeigt. Sichtbarkeit wird schnell über den Strahl unter der Maus geprüft, im
  Zweifel genau mit einem Strahl zum Punkt (sonst galten Innenecken als verdeckt).
- Ring-Anzeige in der Kreisebene (R). Der Nullpunkt nimmt `snap.p` statt `zmax`.
- Laufzeit: alle Richtungen 4–200 ms einmal je Modell (Kurbelgehäuse 14k Dreiecke ≈ 200 ms), Kanten ≤ 40 ms.
- Prüfung an echten Projekten, nur gelesen (10 Blickrichtungen, Skripte im Zwischenordner `sweep-pick.cjs` und
  `sweep-kanten.cjs`):
  - Bohrungsränder: vorher 594/648, jetzt 843/853 (98,8 %). Der Rest sind echte Grenzfälle, etwa eine Ecke genau am
    Bohrungsrand oder eine flache Ansicht auf eine Stufe.
  - Ecken: 137/137. Kantenmitten: 142/142.
- Tests: `tests/ui-pick-seiten.cjs` (neu, in run-all) und `tests/snapgeo.js` erweitert (aufgestellte Lochplatte,
  Würfelkanten).
- Ecken und Kantenmitten entstehen nur aus geschlossenen Kanten. Offene Netzränder sind Lücken, zum Beispiel die Treppe
  am Bohrungsrand der Test-Lochplatte (1352 offene Kanten). Die echten Projekte haben 0 offene Kanten.
- `onPick` versteht weiter das alte Format: Treffer ohne `snapCircle`, nur mit `circle.zmax` ergibt die obere Kante.
- Bestanden: ui-pick, ui-pick-seiten, ui-sides, ui-rohteilpunkt, ui-lang, ui-smoke, ui-knoepfe, ui-features,
  snapgeo, texts.

## 30.10.2026 (6) – Modell ersetzen (Nutzerwunsch: falsches 3D-Modell gewählt)

- In der Einrichtung steht neben dem Dateinamen der Knopf „Ersetzen …“ (`#model-replace`). Es gibt ihn in 3-Achs,
  4-Achs und Seite 2. Den kleinen Knopf „Anderes Modell …“ ganz unten gab es schon, er wurde aber übersehen. Er ist
  jetzt weg.
- Verhalten: Rohteil, Nullpunkt, Maschine und alle Operationen bleiben. Gewählte Modellflächen werden zurückgesetzt,
  weil die Flächennummern zum alten Netz gehörten. Die Ergebnisse werden verworfen, danach wird neu gerechnet.
- Drehung und Maßstab starten beim neuen Modell wieder bei 0 und mm.
- Der Projektname folgt dem neuen Modell, wenn er noch vom alten Dateinamen stammte.
- Eine Meldung sagt, wie viele Operationen bleiben.
- Test `tests/ui-ersetzen.cjs` (in run-all). Ebenfalls bestanden: ui-lang, ui-sides, ui-smoke, ui-rotary, ui-knoepfe, texts.

## 30.10.2026 (5) – Ganz neues Logo ohne Buchstaben-Stil (Nutzer: „Designstil passt einfach nicht“)

- Das OP als Wortmarke wurde verworfen. Acht neue Ideen in den Programmfarben entworfen (Fräsbahn blau `#3d9df3`,
  Fräser gold `#d6ad55`): Versatzbahnen, Spirale, „O wird gefräst“, Fräser mit Bahn, Fräser von oben, Rohteil
  isometrisch, Ring-Bahn, Tasche im Zickzack.
- Gewählt „O wird gefräst“: ein fast geschlossener blauer Ring (das O von OpenCam als Fräsbahn) mit goldenem Fräser
  am Ende, dazu ein dunkler Rand um den Fräser. Auch in 16 px klar, passt im hellen und im dunklen Design.
- Geändert: `icons.js`, `assets/icon.svg`, `assets/icon*.png`, Dock-Symbole und Symbol-Zwischenspeicher. Ungenutzte
  CSS-Regeln `.lg-fg` und `.lg-dot` entfernt.
- Übersicht aller Ideen liegt nur im Zwischenordner (`logo/logo-ideen.png`). Wenn der Nutzer eine andere Nummer will,
  steht sie in `gen2.mjs`.

## 30.10.2026 (4) – Logo schmaler und ruhiger (Nutzer: „zu breit und komisch“)

- Neu (Entwurf „B4 kompakter“): O und P gleich hoch und schmal, Gesamtform fast quadratisch statt breit.
- Der gemeinsame Strich ist jetzt gerade. Vorher war er die abgeschrägte rechte Seite des Achtecks, darum wirkte das P krumm.
- Schrägen nur noch außen: O links oben und unten, P-Bogen rechts. Unten rechts am O sitzt ein kleiner Fuß.
- Strich 3,2. Zwölf weitere Entwürfe gerendert, auch in 16 px geprüft.
- Wieder überall ersetzt: `icons.js`, `assets/icon*.png`, `assets/icon.svg`, Dock-Symbole, Symbol-Zwischenspeicher.

## 30.10.2026 (3) – Logo kantiger, O und P verschmolzen (Nutzerwunsch mit Bild des Dock-Symbols)

- Neue Wortmarke: Das O ist ein Achteck mit angefasten Ecken. Seine obere Linie läuft ins P weiter, und beide teilen
  sich den senkrechten Strich; der Übergang ist eine Schräge. Strich 2,8, Gehrung.
- 6 + 6 Entwürfe gerendert und verglichen (Zwischenordner `logo/`). Gewählt „G Schräge innen“: auch in 16 px klar „OP“.
- Geändert: `src/ui/icons.js` (logo), `assets/icon.png` (512), `assets/icon-256.png`, neu `assets/icon.svg`.
- Dock: `~/.local/share/icons/hicolor/*/apps/opencam.png` (16–512) und `scalable/apps/opencam.svg` ersetzt, danach
  `gtk-update-icon-cache` ausgeführt.
- Die Kurzinfo „Fräswerk“ im Bild des Nutzers kommt nicht aus OpenCam (Name/Desktop-Datei heißen OpenCam). Sie ist
  vermutlich ein alter Dock-Eintrag; neu anheften hilft.

## 30.10.2026 (2) – Nullpunkt „Punkt am Rohteil (antippen)“ (Nutzerwunsch mit Bild der Auswahl „Nullpunkt am“)

Nutzer: „Option dazu fügen für Rohteil antippen, damit ich mit verschiedene Optionen Auto-Snap anklicken kann“.

- `origin = 'stockpick'`, `p.originStock = { kind, rel: [u, v, w] }` (0 … 1 im Rohteil-Quader). Fangpunkte kommen aus
  `stockSnapPts(st)`:
  - Quader: 26 Punkte (Ecke, Kantenmitte, Flächenmitte).
  - cyl, cylx, cyly: Kreismitten der Stirnseiten und Randpunkte.
- Viewer `measurePick` mit `modeCb.stockOnly`: rastet im Umkreis von 22 px am nächsten Fangpunkt ein, sonst bzw. mit
  Umschalt auf den Treffer auf der Rohteil-Fläche. Die Fangpunkte erscheinen als kleine Punkte
  (`setMeasure(…, hints)`).
- Seite 2 setzt diesen Nullpunkt wie „Punkt am Modell“ auf „oben vorne links“ zurück.
- Test `tests/ui-rohteilpunkt.cjs` (in run-all) prüft Ecke, Flächen- und Kantenmitte, Umschalt-Punkt, Kreismitte am
  Rundmaterial und das Mitwandern bei Rohteiländerung. ui-lang, ui-pick, ui-sides und texts sind bestanden.

## 30.10.2026 – Echte Projekte schneller (Adaptiv), nachgemessen

Gemessen an allen Projekten des Nutzers (nur lesend; Aufträge aufgezeichnet und in Node mit Profiler abgespielt).
Der Rust-Kern allein half dort wenig (Adaptiv war schon parallel). Die Zeit steckte in drei Stellen:

- **Mover.segFree („Unten bleiben“-Wegsuche):** je Probepunkt alle 0,5 Zellen der ganze Fräserkreis. Jetzt merkt
  sich jede Zeile den schon geprüften Bereich, nur Neues wird geprüft, früher Abbruch bleibt. Bitgenau gleich.
  (Erster Versuch „erst sammeln, dann prüfen“ war 5× langsamer, weil der frühe Abbruch fehlte.)
- **limitLoad3:** waagerechte Wege je Messstück (0,3 mm) als eine Kapsel statt je Teilstück (0,07 mm).
- **Kern-Kapsel (Schaftfräser):** Zellen sicher in der vorigen waagerechten Kapsel gleicher Höhe werden übersprungen.
- Folge: Rundungsreste (Rohteil als f32), die vorher bei jedem Überfahren als „Abtrag“ zählten, fallen weg. Lagernase:
  514 mm Leerweg mehr als Luft erkannt, alle Belastungsstufen gleich, Zeit 156,5 → 156,0 min.
- Messung (alles rechnen): Lagernase 66 → 28 s, 08b 6,9 → 5,7, Pleuel 7,7 → 5,9, Rückdeckel 4,9 → 4,3.
- Tisch-Body (8,5 s) bleibt: Die Zeit steckt in adaptiveClear einer einzigen Ebene. Nicht aufteilbar; ein Rust-Port
  von adaptive.js wäre der nächste große Schritt.
- Fehler gefunden durch den vollen Testlauf (ui-lang): Wer während des Rechnens auf 4-Achs umschaltete, blieb dauerhaft
  bei „rechnet“ hängen. Jetzt bricht `setMachineMode` die laufende Berechnung ab. Geprüft in ui-lang und ui-knoepfe.
- Voller Testlauf (69 min): alles grün außer ui-lang, das jetzt nach dem Fix einzeln bestanden ist.
- Werkzeuge im Zwischenordner: Aufzeichnen per Test-Hook (`ui-dump.cjs`, postMessage abfangen), Abspielen
  `replay.mjs` (Worker-Shim über worker_threads).

## 29.10.2026 (5) – Automatisch planen, Spannmutter-Prüfung 3-Achs, Wasserlinie vom geschruppten Rohteil, Knopf-Test

- **Automatisch planen** („Auto“ in der Operationsliste, bei leerer Liste ein Knopf): `src/core/autoplan.js`,
  `src/ui/autoplan-ui.js`. Schritte ohne Arbeit werden danach entfernt, die folgenden neu gerechnet.
  Tests: `tests/autoplan.js`, `tests/ui-auto.cjs` (bestanden).
- **Fehler behoben:** Die Wasserlinie startete im Worker vom unberührten Rohteil. Dadurch ließ „flache Bereiche“
  Böden nach dem Schruppen stehen (zu dick). Jetzt startet sie vom Rohteil nach den vorherigen Operationen.
- **Spannmutter 3-Achs:** Feld „Spannmutter Ø“ (Einrichtung → Maschine, Standard 16 mm). „Prüfen“ meldet
  Ereignisse `halter`, wo die Mutter (eine Ausspannlänge über der Spitze) ins verbleibende Material fährt.
  - NOCH NICHT im vollen Testlauf geprüft.
  - Mögliche Fehlalarme bei kurzen Standard-Ausspannlängen.
  - Die Bahnen selbst weichen der Mutter noch nicht aus (4-Achs tut das).
- Werkzeug-Höhenkarte (computeCL) im Rust-Kern (`cl_map`): bitgenau gleich, etwa 30 % schneller.
- `tests/ui-knoepfe.cjs`: jeder Knopf, jede Operation mit allen Reitern, NC für alle 6 Maschinen. In der Kopie
  bestanden, im echten Baum noch nicht nach der Spannmutter-Änderung.
- **Prüfen, Fehlalarme behoben** (an allen echten Projekten nachgerechnet, nur lesend):
  - Kurbelgehäuse 08a meldete 216 589 „verletzte“ Zellen, obwohl dort nur das Modell aus dem Rohteil ragt (oben
    fehlt Material). Jetzt zählt das als eigener Hinweis `outside`, und die Tiefe wird ab dem echten Material gemessen.
  - Rückdeckel meldete 3 896 Zellen und 11 mm, Ursache: negatives Schlicht-Aufmaß −0,1 an senkrechten Wänden.
    Jetzt ist ein seitlicher Versatz um das negative Aufmaß + 0,6 Zellen erlaubt (`HcMin` per diskMax).
  - Danach alle Projekte 0, nur die Lagernase hat 2 Rasterrand-Zellen (Modell ragt dort aus dem Rundmaterial).
  - Spannmutter: kein Fehlalarm in den Projekten.
- **Offen:**
  - Voller Testlauf nach diesen Änderungen.
  - Spannmutter-Prüfung an echten Projekten ansehen.
  - Vorlagen (Operationsfolge speichern) bewusst nicht gebaut, um das Programm nicht zu überladen.

## 29.10.2026 (4) – Rechenkern in Rust (WebAssembly) + alle Prozessorkerne

Nutzer: „Schreibe das Programm auf die Programmiersprache, die du für richtig hältst … maximale Beschleunigung …
universell auf Linux, Windows und Mac … Hardware sinnvoll komplett ausnutzen. Danach teste das.“

**Entscheidung:** kein Komplett-Neuschreiben (14 000 Zeilen, Risiko). Gemessen: 90 % der Zeit stecken in wenigen
Schleifen. Diese laufen jetzt in **Rust → WebAssembly**: eine Datei `src/core/kern.wasm` für alle Systeme, kein
Übersetzen je Plattform. Oberfläche und Ablauf bleiben JavaScript/Electron. Dazu ein **Rechner-Pool**, der unabhängige
Ebenen auf alle Kerne bis auf einen verteilt. Die GPU wird nicht genutzt: WebGPU rechnet nur mit 32 Bit, hängt vom
Treiber ab und wäre ein großer Umbau. Möglich wäre es später für Höhenkarten.

- `kern/src/lib.rs`:
  - **MeshQuery** (Werkzeug gegen Dreiecksnetz: hits/drop). Profile als Beschreibung `prof.desc` (Art, Maße,
    shift = seitliches Aufmaß, clamp), Hilfen `profOffset`, `profClamp`, `flatProf` in tools.js.
  - **StockSim**: segment/stamp/capsule als Stapel `sim.segments()`. JS kopiert nur den betroffenen Ausschnitt hinein
    und heraus. Ereignisse und Umschlingung kommen in gleicher Reihenfolge zurück.
  - Ohne Beschreibung (z. B. 4-Achs-erodiertes Profil) oder mit Schnitttiefen-Statistik rechnet JavaScript.
- `src/core/kern.js` lädt den Kern (Node: Datei, Electron: fetch über app://). `FW_NOKERN=1` schaltet ihn ab.
- **Pool:** `src/core/pool.js` (`makePool`), `pooltasks.js` (Arten adaptive, wl, fin), `src/worker/pool-worker.js`.
  - Große Teile (Netz, Höhenkarten, Rohteil) gehen je Worker nur einmal hinüber; beide Seiten verwalten dieselbe
    Liste der zuletzt benutzten Teile.
  - Veränderliches (Rohteil S) wird als Kopie geschickt.
  - Wasserlinie: `wlLevels(W, a, b)` in Stücken zu 3 Ebenen. Die übernommenen Konturen gerader Wände werden am
    Stückanfang aus den Ebenen darüber nachgerechnet, deshalb bitgenau wie früher.
  - Schlichten Phase 1: `finishGeo(G, a, b)` + `finishHits()` in finish.js, Stücke zu 2 Ebenen. finishPass, runFinish,
    finishOnly und opPocket sind jetzt async.
- **Falle (gefunden im echten Programm):** Module mit Top-Level-await (kern.js) halten im Browser-Worker das Setzen
  von onmessage auf, und frühe Nachrichten gehen verloren. Node puffert, deshalb lief der Node-Test.
  - Lösung: pool-worker hört sofort zu und lädt per `import()`.
  - compute-worker.js ist jetzt ein Mantel, der früh ankommende Nachrichten sammelt; der Hauptteil heißt compute-main.js.
- UI-Simulation: fertige Bewegungen je Bild als Stapel durch den Kern. Ganz durchspulen dauert 0,4 s.
- Einstellungen → Rechnen: zeigt „Rechenkern: Rust (WebAssembly) · 11 Kerne beim Rechnen“, Auswahl bis 16 Kerne.
- **Messwerte** (Prüfteil, Raster 0,2, 12 Threads), alt → neu:

  | Operation | alt | neu |
  |---|---|---|
  | Wasserlinie | 14,8 s | 1,6 s |
  | Adaptiv + Schlichten | 8,0 s | 2,0 s |
  | Kontur | 2,4 s | 0,8 s |
  | Ecken | 0,9 s | 0,24 s |

  Bahnen, Rohteil, Warnungen und Ereignisse sind bitgenau gleich (Vergleich gegen den Stand da796f5).
- Rust bauen: Das System-cargo hat kein wasm32-Ziel. Rustup mit Ziel `wasm32-unknown-unknown` installieren (diesmal
  im Zwischenordner der Sitzung), dann `node kern/bauen.mjs`. `kern/target` steht in .gitignore.
- Tests: `tests/kern.js` (Kern = JS für 8 Fräserformen, Abtrag inklusive Ereignisse/Umschlingung, Pool = der Reihe
  nach), `tests/ui-kern.cjs` (Kern im Worker und in der Oberfläche, 11 Kerne, Simulation), `tests/nodepool.js`.

## 29.10.2026 (3) – Alle Verfahrwege analysiert, Wege/Belastung optimiert, fehlende Funktionen ergänzt
Nutzer: „analysieren alle Verfahrwege und allen Tools … Belastung auf den Fräser gleichmäßig … keine unnötigen
Bewegungen … immer die kürzeste Strecke … recherchiere, was gängig ist in fortgeschrittenen camprogrammen“ und
„Analysiere auch, welche Features noch wichtig sind, und füge sie hinzu.“
Messwerkzeug scratchpad/allops.mjs: je Operation Zeitanteile (Schnitt/Eilgang/Verbindung/Eintauchen/Rampe), Rückzüge,
überflüssige Hubhöhe, Luftschnitt, Eintauchen ins Material (mm³), Spanvolumen Median/95 %/Max, Vorschubwechsel.
Befunde und Änderungen:
- **Luftschnitt-Vorschub** (stocksim.limitLoad3 `airF`, ops.applyLoadLimit): Stücke ohne Abtrag ≥ 5 mm, 1 mm Rand →
  Verbindungsvorschub. Prüfteil Adaptiv nur −1,5 % (meist kurze Luftstücke), schadet nicht.
- **Wasserlinie tauchte senkrecht ins Wandaufmaß/dickes Material** (100 mm³ am Prüfteil): `leadArc` (Viertelkreis von
  der freien Seite, Startpunkt ohne Material), sonst `rampAlong` (neu, exportiert) bei dickem Material, Splitter < R/2
  weg → 0 mm³.
- **Kontur innen: Vorschub an der Schneide** in runden Bohrungen (`arcFeed`, Flächenschwerpunkt + Radius aus Umfang,
  Kreisprüfung) – vorher lief die Schneide in einer Ø5-Bohrung mit 3-mm-Fräser 2,5-fach zu schnell. Hinweis auf Helix.
- **Kontur-Einstieg**: Startpunkt mit wenigstem Material; beim Ebenenwechsel freie Stelle in Reichweite statt Rampe
  (Rohteil bündig an einer Seite: Rampe 420 → 114 mm, 2,41 → 1,77 min).
- **exactContour (finish.js) – echter Fehler**: Rohkontur liegt bis 0,34 mm neben der Wand (Treppe aus Rasterzellen);
  Anlegen entlang der CL-Gefällerichtung vertauschte Punkte → Vor-und-zurück in kleinen Bohrungen (h 0,05: ~50 je
  Bohrung, h 0,1: 38). Jetzt: Konturrichtung über ±TK Nachbarn (≈ ±0,25 mm, bei Schleifen ringsherum), zuerst senkrecht
  zur Kontur anlegen, Fortschrittsfilter entlang der Rohkontur (Schlusspunkt bleibt), Verfeinern nur zwischen a und b,
  fixChord senkrecht zur Sehne → 0 Rückwärtsschritte bei allen Rasterweiten.
- **Neu: Helix-Bohrung** (`bore`, ops2.opBore): Schraubenlinie (emitHelix) mit Steigung je Umdrehung, große Bohrungen
  mehrere Kreise innen → außen, Schlichtrunde mit Aufmaß, Vorschub an der Schneide, Rückzug über die Mitte; Knopf
  „Helix“, Reiter Bohrungen/Bohrtiefe, Werkzeugwahl (Schaftfräser ≤ 0,8 × Bohrung). Lochplatte: 7,1 min statt 9,3 min
  mit Kontur innen (bei richtigem Vorschub).
- **Neu: Bohrreihenfolge 2-opt** (`tourOrder`) für Bohren, Gewinde, Helix.
- **Neu: Parallel-Bahnarten** Konturparallel (3D) (EDT-Ringe im Modellbereich), Spirale (archimedisch), Radial
  (Strahlen, je Verdopplung erst ab passendem Radius); Mitte automatisch (Schwerpunkt des Modells im Bereich) oder Wert.
  Prüfteil: Konturparallel 17,9 statt 25,3 min bei gleichem Restmaterial.
- **Neu: Einrichteblatt** (NC-Fenster, HTML speichern).
- Recherche (Fusion-Hilfe „Bore“, Steep and Shallow, Scallop/Spiral/Radial; Patente zu Rückzugsminimierung/TSP):
  umgesetzt Bore, Spiral, Radial, Konturparallel-Näherung, Reihenfolge. Nicht umgesetzt: echtes 3D-Scallop
  (geodätischer Abstand), Morphed Spiral.
- tests/pipeline.js: Wandkanten-Zellen siehe Eintrag (2). Tests: tests/optimierung.js, tests/ui-helix.cjs (run-all).
- Werkzeugleiste: mit „Helix“ 15 px zu breit bei 1440 px → bei ≤ 1480 px Knöpfe ohne Seitenabstand, Gruppen 2 px,
  Symbole 0,82 × (passt jetzt genau – bei weiteren Knöpfen Platz schaffen).

## 29.10.2026 (2) – Einfache Strategien praxisnah optimiert (Planen, Kontur, 3D-Tasche, Wasserlinie, Parallel)
Nutzer: „die simplen Strategien sowie Planfräsen, Kontur, Wasserlinie und Restmaterialbearbeitung wirklich einwandfrei
… Variationen von Verfahrweg wählbar … realitätsnah, praxisnah … das Planfräsen war nicht ganz sauber vom Verfahrweg
optimiert“, dazu „3d tasche auch“ und „Parallelschlichten … viele Einstellungen, die sinnvoll sind“.
Messung mit scratchpad/simple.mjs am Prüfteil (demoPart, Rohteil 54×34×22): Weg, Luftschnitt, Eilgänge, Rückzüge.
- **Planen neu (src/core/face.js):** `facePattern` 'zigzag' | 'oneway' | 'spiral'. Bahnlage `lanePositions`: erste und
  letzte Bahn greifen einen Bahnabstand tief (vorher je eine Bahn ganz in der Luft neben dem Rohteil). Zickzack-Wende
  im Halbkreis außerhalb des Rohteils ohne Abheben (vorher Rückzug an jeder Bahn: LiftMap ist um R gedehnt → jetzt
  genaue Prüfung über EDT des Materials). Eine Richtung: Gleichlauf = stehendes Material rechts. Spirale: Ringe aus
  vorzeichenbehaftetem Abstand zum Materialrand, von außen nach innen, Anfahrt von außen (LEAD). Startecke je Ebene
  nächstgelegen. `finalStep` = dünne letzte Schicht. Prüfteil: 2,35 → 1,9 min, Rückzüge 22 → 1, Luft 16 % → 0–8 %.
- **Kontur – Fehler behoben:** Rohteil über dem Teil (Rasterzellen am Wandrand) galt als Material unter dem Fräser →
  jede tiefere Ebene fuhr alle Ebenen darüber nochmal in der Luft (69 % Luft, 8,2 min). Jetzt `mv.exact` (nur Zellen
  ganz unter dem Fräser) → 5 % Luft, 2,4 min. Ebenenwechsel auf derselben Kontur rampt direkt weiter (kein Abheben,
  `rotateLoop` setzt den Start jetzt auch mitten auf eine Strecke). Kurze Lücken (ungültige Eckpunkte bei Aufmaß)
  werden geschlossen, wenn frei (Toleranz über meshHits mit radial − tol). Neu: `cutOrder` 'level' | 'depth' (Kontur
  für Kontur, Abhängigkeiten über überlappende Bahnen), `finishPass` + `finishAllow` (Schichten mit Aufmaß, letzte
  Runde auf voller Tiefe mit Bogen-Anfahrt), `springPass` (Leerschnitt). Verbindungshöhe über aktuellem Stand.
- **3D-Tasche:** `pocketPattern` 'offset' | 'zigzag' (parallele Bahnen + Wandrunde, Einstieg ins Material als Rampe hin
  und her entlang der Bahn), `angle`. Konturparallel: kurze freie Wege bleiben unten (LINK, `stayLink`).
- **Wasserlinie:** Steigungsprüfung in 8 Richtungen (`steepness`) – an Außenecken lagen beide Punkte der Mittendifferenz
  auf derselben Seite, die Wand galt als flach und die Bahn riss an jeder Ecke ab. Kurze nur-flache Stellen (≤ R) werden
  mitgenommen; Ebene genau auf einer ebenen Fläche +0,01. Ebenenwechsel ohne Abheben: schräg, sonst waagerecht+senkrecht
  (an Kuppeln schnitte die Sehne ins Teil). Neu `cutOrder` 'level' | 'region' (Standard neu: region) und `shallowFill`
  (+ `shallowStepover`, `shallowAngle`): flache Bereiche unter „Ab Neigung“ parallel im selben Arbeitsgang.
  Prüfteil: 45,6 min / 218 Rückzüge → 34,5 min / 70 (Ebene) bzw. 30,9 min / 11 (Bereich).
- **Parallel:** `cutOrder` 'lines' | 'region' (Standard neu: region – nächstes anschließbares Bahnstück, bei Zickzack auch
  umgedreht): mit „bis Neigung 60°“ 30,8 → 17,6 min, Rückzüge 296 → 9. `parPattern` 'cross' (Querbahnen nur wo die
  Fläche quer zur ersten Richtung steiler als `crossSlope` ist), `scallopHeight` (Bahnabstand aus Rautiefe).
- **Rest:** angesehen, ist das adaptive Verfahren mit Unten-bleiben; Luftanteil sind die Verbindungen – nichts geändert.
- tests/pipeline.js: G-Code-Nachsimulation zählte eine Verletzung von 5,5 mm am Zapfen – Ursache: der Postprozessor
  fasst die Wasserlinie zu Bögen zusammen (Toleranz 0,005 mm), am 64-Eck liegt der Bogen 5 µm innerhalb der Facetten;
  an einer senkrechten Wand senkt das die ganze Rasterzelle ab. Zellen direkt an einer Wandkante zählen dort nicht mehr
  (echte Verletzungen treffen auch die Zellen dahinter). Interne Simulation je Operation: 0 Verletzungen.
- Test: tests/einfach.js (in run-all). Alte Projekte bekommen beim Laden die neuen Standardwerte (wie immer bei neuen
  Feldern): Wasserlinie/Parallel dann „Bereich für Bereich“, alles andere wie vorher (Zickzack, Konturparallel, Ebene
  für Ebene, ohne Schlichtrunde).
- **Stützbolzen** (Nutzer: „wenn ich einen Propeller fräse, dass ich dann wählen kann, wo die Stützbolzen aus Viereck
  oder Zylinder den Propeller halten. Es soll automatisch passieren und manuell wählbar sein … in Größe, Länge, Dicke
  skalieren … Nichts zu beschädigen.“): src/core/supports.js (`supportMesh`, `supportAt`, `autoSupports`,
  `topCentroid`, `distToStockEdge`). `p.supports = { on, auto: {count, shape, w, hgt}, items: [{shape, x, y, z, ang, len,
  w, hgt, embed}] }` in Maschinenlage von Seite 1. setupWorker hängt die Stützen-Dreiecke an `pos` (Raster, Kollision,
  Schlichten) und schickt `partTris`; Worker setzt `partPos` (nur Teil) – chamfer findEdges sucht Kanten nur dort.
  Seite 2: `supportMapper` = M1·M0ᵀ·(q − shift0) + shift1 (wie das Modell gewendet). Ansicht: viewer.setSupports
  (orange). Auto: Umriss aus abgetasteten Dreieckskanten (polar um den Flächenschwerpunkt), Spitzen = lokale Maxima
  > 1,08 × Mittel, mittig im 97-%-Bereich (eckige Blattspitze), Dicke per senkrechtem Strahl (dünnste von 3 Stellen).
  Tests: tests/stuetzen.js (Propeller aus Nabe + 3 Blättern), tests/ui-ops.cjs (auto, im Bild, entfernen).

## 29.10.2026 – Große Fehlerrunde nach Nutzertest (14 Punkte)
Nutzer hat das Programm getestet und eine Liste geschickt (Fase am Rohteil, Nullpunkt-Fangen, 3D-Umriss, Kontur,
Bereich verschieben/Maße, Adaptiv, Schlichten, Fase ruckelt, Umbenennen, Rohteil drehen, Scrollen). Erledigt:
- **Umbenennen:** Datenordner jetzt ~/.config/OpenCam (alter „Fräswerk“ wird beim ersten Start kopiert, bleibt als
  Sicherung), Paket/appId opencam, Startskripte „OpenCam starten.sh/.bat“, Projektformat 'opencam-1' (liest auch
  'fraeswerk-1'), app://opencam. ~/.local/share/applications/fraeswerk.desktop entfernt (Sicherung im Scratchpad) – der
  Dock-Tooltip „Fräswerk“ kam daher (gleiche StartupWMClass). Alte fraeswerk-Icons entfernt. Repo-Ordner heißt noch
  ~/Fraeswerk (Pfad in Starter/Memory) – siehe unten.
- **Scrollstelle:** renderProps merkt sich scrollTop je Auswahl/Reiter (PROPS_SCROLL) und stellt es nach dem Neuaufbau her.
- **Fase am Rohteil:** neue Einstellung `assumeMachined` (Standard an): Kantenprüfung mit Sk = min(Sin, Hc); Bewegungen
  weiter mit echtem Rohteil. Test chamfer.js Teil 4.
- **Fase ruckelt:** offsetPolyline erzeugte an kurzen Netzkanten Rücksprünge (0,01 mm zurück); `dropBacksteps` entfernt
  Knicke > 120° an Stücken < 0,05 mm. Kurbelgehäuse: harte Knicke 210 → 2.
- **3D-Umriss + Abstand:** Rechnen ging (Prüfung an allen Operationen), aber (a) Planen bekam „innerhalb“ → mit Ø22
  fast keine Bahn → jetzt „außerhalb“ beim Planen; (b) NC-Code öffnete mit „Keine berechneten Operationen“, wenn die
  Operation nach dem Umriss noch nicht gerechnet war → `ncOut()` rechnet erst (S.afterQueue), dann Fenster.
- **Kontur:** neu `contourFrom` ('model' | 'shape') und `shapeSide` ('outside' | 'inside' | 'on'); Formen werden mit
  offsetPolyline (aus chamfer.js, jetzt exportiert) versetzt, Kreis exakt; Stellen im Modell/rot ausgelassen. Erste
  gezeichnete Form schaltet um (Toast). Auswahl oben im Reiter „Bereich“ und im Reiter „Bahnen“. Test kontur-form.js,
  ui-area.cjs.
- **Bereich verschieben/Maße:** viewer.setOverlay(shapes, z, {onMoved, fmt}); Maße als HTML-Beschriftung (.vlabel), Ziehen
  mit linker Taste in der Normalansicht (Capture-Listener vor OrbitControls), auch Maße beim Zeichnen. Test ui-area.cjs.
- **Nullpunkt fangen:** neues src/core/snapgeo.js – Höhenschnitte knapp unter jeder Oberseite, darin Kreise/Bögen und
  gerundete Ecken (Bogen 55–125°, beide Enden tangential in Geraden) → gedachte Ecke. Grund: computeFaceGroups fasst
  tangentiale Flächen zusammen, Bögen hingen an den Wänden. Anzeige dick grün (LineSegments2), Rest gestrichelt,
  Beschriftung. Test snapgeo.js; geprüft an 08a/08b/Rückdeckel.
- **Rohteil drehen:** Rundmaterial liegend (cylAxis x/y → Typ cylx/cyly, gewölbte Oberseite in initialStock); Drehung um
  Z gab es schon.
  Nachfrage Nutzer: „Ich sehe nicht, dass ich das Rohteil drehen, bewegen kann“ – lag versteckt in Schritt 4 der
  Einrichtung. Jetzt: Knopf ✥ am Bildrand (`nav-rohteil`, öffnet Einrichtung, springt zur Lage-Gruppe, Pfeile an) und
  „⟳ Im Bild drehen“: viewer.setGizmo(pos, cbs, 'rotate') = Ring um Z, 5°-Schritte, Vorschau dreht groups.stock/origin,
  beim Loslassen setStockRotation(rot + Winkel). Test ui-ops.cjs (auch Scrollstelle).
  Danach Nutzer (mit Bild der Modell-Ausrichtung): „gleiches Layout … auch für Rohteile, so dass ich mehr Möglichkeiten
  habe und dass das Programm auch wirklich nur dort arbeitet, wo das Rohteil ist.“ → `stock.srot` [x, y, z] (Euler wie
  Modell), Typ 'solid' (makeSolid/solidSpan/solidContains in stocksim.js; Quader oder Zylinder, R inkl. cylAxis),
  Oberkante = Modell oben + offTop, Mitte xy wie bisher. initialStock exakt (Linie ∩ Körper), Viewer zeichnet den
  gedrehten Körper, Seite 2 wendet srot mit, Nullpunkt-Hinweis. Planen: Zellen nur, wenn Material bis zur Ebene im
  Überstand liegt (EDT je Ebene; Zeit gleich, 46,6 → 47,4 s Lochplatte). „Drehung um Z“ in der Lage-Gruppe heißt jetzt
  „Modell im Rohteil drehen“. Test rohteil-gedreht.js (ohne Prüfung 388/982 Luftpunkte), ui-ops.cjs.
- **Fase „immer noch nicht“ (Nutzer mit Bild 08b, Zylinder-Rohteil):** „Es muss trotzdem eine Fase machen … Das Programm
  muss generell das machen, was ich sage … Sicherheit weniger im Vordergrund.“ Ursache war NICHT das Rohteil, sondern
  Wand-Stopp (Code 1): Bohrung Ø22 Kante Z 43, Senkung Ø24 bis Z 48 = nur 1 mm Absatz; mit Spitzenabstand 0,2 stieß
  der Kegel oben an die Wand (68,8 mm nicht gefast). Jetzt probiert chamfer.js auch größere Spitzenabstände (1/3, 2/3,
  ganz bis Kegelende) und nimmt den Plan mit den wenigsten gesperrten Stellen (Codes 1–4 statt nur Boden). 08b: alle
  4 Kanten, 0,4 mm Luft zur Wand. Belastungsgrenze misst bei der Fase (assumeMachined) am fertigen Teil (min(S, Hc)) –
  sonst „bis 7 %“ und „Schaft reibt“ am rohen Zylinder. Tests chamfer.js Teil 7 (schmaler Absatz), Teil 1 angepasst.
- **Freigeschaltet:** Schlichten „Dicke Stellen trotzdem schlichten“ (`finishThick`, Standard aus, maxTh = ∞). Bewusst
  gesperrt bleibt, was das Teil beschädigt (Fräser im Modell, Bohrer größer als Bohrung, Fase in den Boden).
- **Ausrichten (Nutzer: „auf mittig drücke, dann passiert nichts … mehr Optionen“):** Mittig setzte nur dx = dy = 0 – war
  schon mittig, Z (oben 0,1 / unten 20,9) blieb. Jetzt Gruppe „Ausrichten“: Mittig X+Y+Z, Mitte X/Y/Z, bündig je Seite,
  oben/unten bündig (über die Abstände, wie die Felder). Warnung „ragt heraus“ prüft Rundmaterial (cyl/cylx/cyly) und
  'solid' exakt an den Modellpunkten (modelInStock). Test ui-ops.cjs.
- **Schlichten:** (1) Bodenringe nur, wo noch Material steht (vorher auf schmalen Absätzen zwei Ringe 0,05 mm
  auseinander + Ring am offenen Rand in der Luft; 08b: Luft am Boden 620 → 102 mm). (2) „Zu dick“-Prüfung misst
  Dicke über dem Modell (capThick) statt Höhe über der Bahn, beim Schaftfräser ohne Rand – sonst galt das 0,1-Aufmaß
  oben am Bohrungsrand als 15 mm dick und Wandstücke unten fielen weg (passt zu „Bohrung nicht bis unten“). (3)
  Leerdurchgang Böden (`finishSpringFloor`) getrennt von Wänden. Test schlicht-bohrung.js.
- **Adaptiv Vorschub:** limitLoad3 neu: feste Stufen, schneller erst nach minUp = max(2, 0,7 R) mm. 08b: Vorschubwechsel
  97.594 → ~46.000, Mehrzeit +6 → +16 min (3,6 h Job). Kompromiss – längeres minUp = ruhiger, aber langsamer
  (4,5 mm: 29.000 Wechsel, +27 min).
- **Nicht nachgestellt:** „Eilgang mit Schnittgeschwindigkeit“ – Verbindungen laufen mit linkFeed 4000 (= maxFeed der
  Carvera Air, schneller als Eilgang 3000). „Manchmal drüber, manchmal drunter“: unten bleiben nur, wenn ein freier Weg
  auf der Höhe existiert und ≤ 25 % länger dauert – sonst abheben. Nutzer nach konkreter Stelle (Bild) fragen.
- Werkzeuge zum Untersuchen (Scratchpad, nicht im Repo): capture.cjs (Worker-Nachrichten mitschneiden) + harness.mjs
  (Rechnung in Node nachstellen, gleiche Zahlen wie die App), fin*.mjs (nur Schlichten, Luft je Aufgabe/Ring).

## 28.10.2026 – Dock-Symbol und Desktop-Starter auf „OpenCam“ (OP-Logo) aktualisiert
- Nutzer: Symbol für Dock ändern und Programm umbenennen in OpenCam (Symbol wie oben links im Programm).
- ~/.local/share/applications/opencam.desktop angelegt (Name=OpenCam, Icon=opencam, StartupWMClass=opencam).
- ~/.local/share/applications/fraeswerk.desktop auf NoDisplay=true gesetzt.
- Icons installiert: OP-Logo (aus assets/icon.png und SVG) in ~/.local/share/icons/hicolor/ für 16, 24, 32, 48, 64, 128, 256, 512 px und scalable SVG (opencam + fraeswerk).
- electron/main.cjs: app.setName('opencam'), app.setDesktopName('opencam.desktop') (Fenster-WM-Klasse/app_id passend zum Dock).
- package.json: desktopName: opencam.desktop.
- Startskript „OpenCam starten.sh“ angelegt.

## 24.10.2026 (14) – Symbole „realistischer“ – zu viel, dann Mittelweg
- Versuch: Symbole oben als kleine 3D-Szenen (wie die Erklärbilder). Nutzer: „ein Tick zu realistisch, sieht teilweise
  gleich aus“ (überall beiger Block mit Fräser); außerdem breiter → Leiste passte bei 1440 px nicht mehr. Verworfen.
- Mittelweg: wieder die flachen Werkstatt-Symbole (unterschiedliche Formen), dazu Tiefe per CSS: Fräser `.t` mit
  Metallglanz-Verlauf `#ic-tool` (dunkel–hell–dunkel), Material `.m` mit Verlauf `#ic-mat` (oben heller), dezenter
  drop-shadow. Verläufe einmal als verstecktes SVG in buildToolbar (app.js). Leiste passt wieder bei 1440 px.

## 24.10.2026 (13) – „Irgendwas passt nicht“: Akzentfarbe Gold
- Nutzer unsicher, was nicht passt. Befund (Bildschirmfotos hell/dunkel): Symbole oben beige/braun, Rest der Oberfläche
  in seiner grünen Akzentfarbe → zwei Farbwelten. Drei Varianten gerendert (Gold-Akzent / Symbole in Akzentfarbe /
  nur Linien), Nutzer wählte **Gold-Akzent**.
- Standard-Akzentfarbe jetzt `#d4a03c` (Gold wie `--dg-tool`; settings.js + styles.css). Einstellungen → Darstellung →
  Akzentfarbe hat Schnellwahl-Knöpfe (Gold passend, Orange, Grün, Blau, Rot, Violett). Gespeicherte Farbe des Nutzers
  (Grün) bleibt, bis er dort „Gold“ anklickt – sein Datenordner wird nicht angefasst.

## 24.10.2026 (12) – Umbenannt in „OpenCam“, Logo „OP“, Leistenhintergrund warm getönt
- Nutzer: Programm heißt jetzt OpenCam, Logo „OP“; oberer Balken leicht andere Helligkeit/Farbe, passend.
- Sichtbarer Name überall OpenCam (Oberfläche, Fenstertitel, Dialoge, Hilfe, englische Texte, package.json productName,
  Dateityp „OpenCam-Projekt“, Gravur-Vorgabetext). Logo: „OP“ im alten Stil (schwarzes Feld, weiße runde Striche),
  assets/icon.png (512) und icon-256.png neu daraus gerendert.
- Bewusst NICHT geändert (sonst Datenverlust/Inkompatibilität): Datenordner `~/.config/Fräswerk` (jetzt in main.cjs
  fest gesetzt, da productName sich änderte), Projektformat `fraeswerk-1`/Endung `.fwk`, `app://fraeswerk`,
  WM-Klasse/Desktop-Datei `fraeswerk` (Dock-Symbol), Repo-Ordner ~/Fraeswerk.
- Außerhalb des Repos (nicht angefasst): ~/.local/share/applications/fraeswerk.desktop (Name=Fräswerk) und
  ~/.local/share/icons/hicolor/{256,512}/apps/fraeswerk.png zeigen noch den alten Namen/das alte Symbol.
- Werkzeugleiste: Hintergrund `--tb-bg`. Warmer Ton gefiel nicht („muss zum Rest passen, nur ganz leicht anders“) →
  gleicher kühler Grauton: dunkel bg2/bg3 72:28 (Spur heller), hell bg2/bg3 45:55 (Spur grauer).

## 24.10.2026 (11) – Symbole oben: dunkel heller, hell weniger Kontrast, dünnere Linien
- Nutzer: dunkel „noch leicht zu dunkel“, hell „Kontrast zu hoch, Linien und Symbole zu fett“.
- styles.css: `--icon-base/-mat/-acc/-path` je Schema neu (dunkel heller, hell blasser); Linien der Symbole mit
  `vector-effect: non-scaling-stroke` → bleiben 1,1 px (Akzente 1,3–1,8 px), auch wenn die Leiste größer gezogen wird
  (vorher wuchsen sie mit: bei 44 px Symbolen ~2 px). Nur CSS. Geprüft per Bildschirmfoto hell/dunkel bei 44 px.

## 24.10.2026 (10) – Erklärungen zu den Symbolen der Werkzeugleiste
- Nutzer: Maus über ein Symbol → nach 1 s Erklärung (wofür, wichtigste Punkte, kleine Zeichnung), mit Haken
  „Erklärungen abstellen“.
- src/ui/tbhelp.js: `TB_HELP` (Zeichnung + Titel/Wofür/Punkte deutsch und englisch) für alle Knöpfe inkl. 4-Achs und
  Messen; Fenster `#tbpop` unter der Leiste, wechselt beim Weiterfahren ohne Wartezeit, 0,4 s Gnadenfrist zum Hineinfahren.
  Solange an, wird der einfache Hinweis (title) unterdrückt. Haken → `SETTINGS.toolbarHelp = false`, wieder an unter
  Einstellungen → Allgemein „Erklärungen zur Werkzeugleiste“.
- Zeichnungen räumlich (Nutzer: „3D, nicht nur flach“): src/ui/diagrams3d.js, kleiner isometrischer Zeichner (Quader mit
  drei Flächenhelligkeiten, offene Taschen per clipPath, Zylinder in X/Y/Z mit Verlauf, Kegel, Kugelfräser, Linien auf
  Körpern), eine Szene je Knopf (`tb*`, 27 Stück). diagram()/hasDiagram() in diagrams.js schauen auch dort.
  Bildunterschriften mit halbdurchsichtigem Streifen; englische Texte in i18n-en.js.
- Farben (Nutzer: „im Dunklen / Hellen noch leicht komisch“): eigene 3D-Farben je Schema in styles.css (`--d3-*`):
  Schatten Richtung kühles Blaugrau statt Schwarz (vorher matschiges Braun), dunkles Schema schwächer schattiert
  (`--d3-sh/--d3-li` in color-mix mit calc), helle Lichtkante oben, Material/Teil leicht entsättigt, Hervorhebungen fest
  orange (`--d3-acc`) statt Akzentfarbe (Grün biss sich mit Braun), Beschriftungen in Textfarbe, Rohteil als „Glas“
  (leichte Füllung, gestrichelte Kanten). Stellt sich beim Wechsel hell/dunkel sofort mit um (nur CSS-Variablen).
- Test ui-bedienung.cjs mit echter Maus (nicht sofort, nach 1 s, weg = zu, Haken = aus). Bild 93_symbol_erklaerung.

## 24.10.2026 (9) – Werkzeugleiste in der Höhe ziehen, Symbole im Stil der Erklärzeichnungen
- Nutzer: oberen Bereich hoch/runter ziehen → Symbole größer; Linien dünner; „Rundungen verwirren“, anderer Stil.
- Untere Kante der Werkzeugleiste ziehen (`#tb-resize`, liegt im Grid über der Kante, nicht in der Leiste – dort
  schluckt der Fensterrahmen-Ziehbereich die Maus): Symbolgröße `SETTINGS.toolbarIcon` (22–72 px, Standard 36,
  `--tbi`), Doppelklick = Standard. Zu breite Leiste rollt wie bisher mit dem Mausrad.
- Neuer Stil (icons.js, Helfer `T`): kantig wie eine Werkstattzeichnung, Linien 1,1, Seiten-/Draufsichten wie die
  Erklärbilder: Material beige (`m`), Fräser braun (`t`), Bahn blau (`p`), braune Linie (`a`), ausgesparte Linie (`k`).
  Farben aus `--dg-mat/--dg-tool/--dg-path`. Löst den zweifarbigen runden Stil von (8) ab.
- Test: ui-bedienung.cjs zieht die Kante mit echter Maus (Symbole größer, Doppelklick zurück).

## 24.10.2026 (8) – Werkzeugleiste: zweifarbige, größere Symbole
- Nutzer: Symbole oben in Akzentfarbe (etwas dunkler), größer, im Stil „graue Linien + farbige Teile“; dann: lieber das
  Braun der Erklärzeichnungen, noch größer.
- icons.js neu gezeichnet: Grundlinien `currentColor` (Grau, `--icon-base`), Teile mit class `a` (Linie), `af` (Fläche),
  `aF` (Fläche mit runder Kante) in `--icon-acc` = `--dg-tool` (Fräser-Braun der Erklärbilder; hell 15 % dunkler).
  Leiste 32 px (vorher 24), schmale Fenster 28 px, Linien 1,8. „Rest“ neu: kleiner Fräser in der Ecke + großer gestrichelt.
- Geprüft per Bildschirmfoto der Leiste (hell/dunkel); ui-features und ui-bedienung bestanden.

## 24.10.2026 (7) – Tiefe je Seite begrenzen (innen/außen)
- Nutzer: „Höhenbegrenzung für den inneren und den äußeren Bereich, z. B. innen nur 20–30 tief, außen mehr/weniger“.
- Reiter „Höhen“, Gruppe „Tiefe je Seite“ (Adaptiv, Rest, 3D-Tasche; erst im Reiter Bereich, auf Wunsch verschoben): „Außen Tiefe begrenzen“ / „Innen Tiefe
  begrenzen“ + „… höchstens Tiefe“ (mm ab Rohteil oben; `boundary.outerLimit/outerDepth`, `innerLimit/innerDepth`,
  Vorgabe 20). Unterkante (Reiter Höhen) gilt zusätzlich. Wird nicht projektübergreifend gemerkt (wie `bottomDepth`).
- Rechnung: `sideRule()`/`filterRule()` in region.js – je Ebene z ist eine Seite nur erlaubt, solange z ≥ Grenze
  (innen/außen wie bisher per Ebene aus filterSides). Grenzen werden als reguläre Ebenen eingefügt (`withLimits`, ops.js),
  Schlichten bekommt dort eine Wandebene. Hinweise „bleiben stehen“ (tight) nur ohne Grenzen; „Restmaterial bleibt
  stehen“ rechnet unter der Grenze nicht als Rest (Seite auf Höhe der Grenze bestimmt).
- Test tests/seitentiefe.js (Klotz mit Tasche: innen 20, außen 10 genau, Adaptiv+Schlichten und 3D-Tasche) und
  ui-bedienung.cjs (Schalter/Feld).
- Offen: Grenze wird im 3D-Bild nicht als Ebene gezeigt; nicht an der Maschine erprobt.
- Simulation: Start/Pause kam nur manchmal an (Nutzer: „stoppt einmal, beim zweiten Mal nicht mehr“). Ursache: `_updBar`
  ersetzte das Symbol im Knopf jedes Bild – drückt man auf das Symbol, ist es beim Loslassen ausgetauscht, der Browser
  schickt keinen Klick. Jetzt nur bei Wechsel getauscht, Symbol `pointer-events:none`. Test in ui-bedienung.cjs mit echter
  Maus (Taste 120 ms gedrückt), alter Stand fällt durch (true, true, true, true).
- Gesamttest bestanden.

## 24.10.2026 (6) – Restmaterial in gerundeter/schräger Tasche (Kurbelgehäuse), Eilgang beim Schlichten
- Nutzer (08a_Kurbelgehaeuse_Hauptteil, Ø10 Adaptiv + Ø3,175 Schlichten, dann Rest Ø6): „gerundete Tasche, Ø10 geht
  nicht ganz rein, Ø6 soll fertig fräsen – geht nur in Ecken?“. Geprüft: Die Tasche ist eine schräge Rinne (Boden steigt
  ~50°, senkrechte Wände, oben rund, ~13 mm breit). Ø6 räumt die Mitte ganz; an beiden Wänden bleibt ein Keil (bis
  ~2–4 mm 1 mm neben der Wand). Nachgerechnet (Öffnung des Modells mit Ø6-Scheibe): genau die Grenze eines
  Ø6-Schaftfräsers (Rest ≈ Steigung × (r − √(2rε))), Ist ≤ Grenze. Kein Fehler der Rest-Operation – geometrisch.
  Ø3,175 ließe ≤ 1–2,5 mm direkt an der Wand, Kugelfräser fast nichts.
- Neu: Hinweis „Restmaterial bleibt stehen (etwa … mm², bis … mm dick, bei X/Y …): Der Fräser Ø… kommt dort
  grundsätzlich nicht hin …“ nach dem Schlichten (Adaptiv/Rest/3D-Tasche/nur Schlichten). Projekt: Rest Ø6 → 21 mm²,
  4 Stellen in der Rinne.
- Fehler gefunden (Prüfung meldete 1 Eilgang durch Material, 3,95 mm, Op 1 Schlichten Ø3,175): `rampIn` begann
  höchstens 5 mm über der Tiefe (`min(top, z + 5)`); bei Schlicht-Zustellung 10 mm in einer Stelle, an die der Ø10 nicht
  kam, stand mehr Material → Eilgang bis 1 mm über z + 5. Jetzt Rampe ab Oberkante. Op 1 neu: kein Ereignis,
  261 statt 289 min. Test tests/restrinne.js (alter Code: genau 3,95 mm Eilgang ins Material).

## 24.10.2026 (5) – Kegelspitze am Impeller nicht geschlichtet; Flanken „Ausgangszustand“
- Nutzer (Impeller_Test.fwk, nur „4-Achs Flanken“, kein Schruppen): Spitze des Nasenkegels bleibt ohne Bahn. Ursache:
  volles Rohteil Ø54 – über der Spitze stehen bis 24,7 mm Material, die Spannmutter käme nicht hin; X −10 … 0 nicht
  erreicht. Kein Einstellungs- oder Bahnfehler. Gegenprobe: Schruppen 3+1 (Schaftfräser Ø3,175) davor → Flanken reichen
  bis X −0,23 (Modellende −0,5), ganze Spitze getroffen; Flanken dann 71 statt 318 min.
- Neu: Meldung nennt den Grund (`rawOver` in rotjob.js): „Davon N Punkte, weil dort noch das unbearbeitete Rohteil
  steht … vorher schruppen“ (keine Operation davor) bzw. „… weil das Schruppen dort Material stehen ließ … kleineren
  Fräser“ (nach Schruppen: hinten X −37 … −23 enge Kanäle, Ø3,175 + 2 × 0,3 passt nicht). Grenze 2 mm Material.
  Englisch ergänzt (auch die bisher unübersetzte „… Punkten an den Flanken nicht erreichbar“). Test in flank4 (5).
- Nutzer: „Hinweis aufs Schruppen ja, aber auch getrennt nur schlichten können“. Neu bei Flanken „Ausgangszustand“
  (automatisch / Teil ist schon geschruppt / Rohteil nach den Operationen davor) + „Aufmaß vom Schruppen“ (0,3) – wie beim
  3-Achs-Schlichten. automatisch = schon geschruppt, wenn davor kein rotRough/rotRoughSim/rotAdaptive; dann gelber Hinweis
  im Panel („am rohen Teil zuerst schruppen“). Kern: `roughedRadii` (größter Modellradius je Strahl, ausgeweitet um
  Aufmaß, links vom Teil voll, rechts weg; ~1 s, je Einrichtung gemerkt), `clipMap`; Ergebnis trägt `info.pre`, Kette
  (Rechnen, Prüfung, Simulation) schneidet vor dieser Operation zu (`mapBefore`, Schlüssel `chainKey` mit Aufmaß).
  Impeller_Test „schon geschruppt“: Spitze erreicht (bis X −0,23), Prüfung ohne Befund, 45 min.
  Grenze: Karte kennt nur eine Lücke je Strahl – unter überhängenden Schaufeln gilt der Kanal als voll (wie nach echtem
  Schruppen); ~1900 Punkte hinten bleiben so oder so unerreicht.

## 24.10.2026 (4) – Legende anklickbar, Fuß der Schaufeln, „Nabe mitschlichten“
- Legende unten links: Klick blendet eine Bahnart aus/ein (durchgestrichen; viewer.setTypeVisible baut alle Wege neu,
  An-/Abfahren zählt zu Rampe, Verweilen zu Eintauchen). Test in ui-pathvis.
- Nutzer (Impeller_Test.fwk): „an der Wurzel an der Spitze geht es nicht ganz ran“ – stimmt: Zylinderringe endeten 1,4 mm
  über der Nabe (rBot = rLow + 0,65 R); getroffen ≤ 0,05 mm: 1–2 mm über der Nabe 94 %, unter 1 mm 0 %. Grundsätzlich: an
  einer scharfen Ecke erreicht eine Kugel R 1,59 den Fuß unter ~R nur, wenn auch der Grund gefräst wird (Rundung R bleibt).
  „automatisch“ nimmt jetzt auch bei Impellern Ringe über der Nabe (bis 0,5 R über der Nabe): 1–2 mm 100 %, unter 1 mm 13 %
  (mit Nabe 33 %). Nasenkegel dort wird im Testprojekt nicht erreicht, weil ohne Schruppen das volle Rohteil die Mutter
  blockiert (ohne Rohteil 100 %) – kein Bahnfehler.
- Neu „Nabe mitschlichten“ (flankHub, Vorgabe an; `hubFloorTracks`): Stationen im Bahnabstand entlang des Nabenverlaufs,
  je Station Bögen über freie Winkel (Außenradius ≤ Nabe + 0,3), Bögen je Kanal zu Spuren verkettet → Zickzack quer über
  den Grund; volle Ringe (Nasenkegel) als Ringe; erst ab der ersten X-Scheibe mit Schaufeln (sonst lief er um den Rand der
  Rückscheibe). Impeller: Grund 10 % → 66 %; T28 (Projekt, 0,5): Grund 12 % → 53 %, 62 → 80 min, 230 → 295 Rückzüge
  (enge Kanäle: der Grund setzt mehrmals an). Test: flank4 (Abschnitt 5), turbo (mit Nabe, nicht um die Rückscheibe).

## 24.10.2026 (3) – Flanken: echte Ringe um jede Schaufel (Schichten über der Nabe)
Nutzer: Die Linien von (2) liefen entlang der Schaufel (X + radial), kein echter Ring; gemeint ist: der Weg geht um jede
Schaufel herum. Zylinderschnitte sind am Fuß (Rückscheibe) offen – darum keine Ringe.
Neu (flank4.js, Bahnen „Ringe um jede Schaufel“ = flankMode 'hub', automatisch bei Schaufeln an Nabe/Rückscheibe):
`hubProfile` = Nabe im Meridianschnitt (je X-Scheibe 0,1 mm der kleinste Außenradius über 360 Winkel; an der Rückscheibe
deren Rand → Sprung = Scheibenvorderseite), `hubDistance` = Abstand (x, r) zu diesem Verlauf (negativ in Nabe/Scheibe),
`hubSections` = Schnitt mit „Abstand d“. Jede Schicht = geschlossener Ring je Schaufel (T28: 12 Ringe, Abstand bis 15,6).
Ringe um die Achse (Bohrung/Stirn) werden verworfen. Schichten von der Spitze bis 0,5·R über der Nabe, Abstand = Bahnabstand.
Seitenweise (ab der ersten Lücke je Schaufel) jetzt allgemein: Stücke an Lücken, A-Sprüngen > 30° und an den Kanten
(Vorzeichenwechsel der Normale um die Achse, mit 0,2 Spielraum) geteilt; Lage je Stück = mittlerer Nabenabstand.
Versucht und verworfen: über Lücken angehoben weiterfahren („Brücke“) – ergab 3× so viele Rückzüge (Verbindungen scheitern).
T28 (Projekt vom 24.10. 11:37, Bahnabstand 0,5): bisher 65 min, 599 Eilgänge; Ringe: Ring für Ring 62 min, 692 Eilgänge
(~230 Rückzüge, meist unten an der Nabe), Zickzack 53 min / 404; Modell frei; Kugelabstand ≤ 0,02 mm 69–70 % (bisher 75 %,
Rest an Nabe/Fuß). Last trotzdem nur noch bis 1,5-fach (vorher 4,4).
Die Zylinder je Schaufel aus (2) gibt es weiter bei „Ringe auf Zylindern“ (ohne Kopfkante, am Fuß getrennt).

## 24.10.2026 (2) – 4-Achs Flanken am Verdichterrad: Ringe je Schaufel statt um das ganze Rad
Nutzer: „Ganz herum, Ring für Ring“ läuft nicht um die Schaufeln. Ursache: Beim T28 hängen alle Schaufeln an Rückscheibe und
Nabe – jeder Zylinderschnitt ist EIN Ring über alle Schaufeln und die Scheibe, autoFlankRange fand darum nichts, und es
fiel auf „Ringe quer zur Achse“ zurück (Stern um Nabe + alle 12 Schaufeln, ~600 Rückzüge).
Neu (flank4.js): `splitAtRoot` schneidet aus Ringen, die um die Achse laufen, die Stücke auf Drehflächen heraus (Normale
ohne Anteil um die Achse, |n_θ| < 0,12, länger als 2,5 mm) → je Schaufel eine offene Linie Fuß – freie Kante – Fuß.
`autoRootRange` sucht damit den Radiusbereich (T28: 30,0…7,7, 12 Schaufeln je Schnitt); rotjob nimmt dann Zylinder, ohne
Kopfkante (die lief sonst um den Rand der Rückscheibe). Wo der Fräser nicht um die Kante kommt (Lücke mitten in der Linie –
4-Achs: der Schaft müsste durch die Nachbarschaufel schwenken; auch ohne Rohteil so), fährt er die Schaufel ab dort
seitenweise (Seite nach Vorzeichen von n_θ), je Seite von außen nach innen, unter den obersten 2,5 Lagen das nächste Stück.
A der Stücke um ganze Umdrehungen an den letzten Stand gerückt (sonst 360°-Sprünge).
Wichtig: Seite von innen nach außen gefahren ließ die Rohteil-Karte (eine Lücke je Strahl) scheinbar Material stehen
(Simulation falsch, echte Kugelabdeckung gleich) – darum immer von außen nach innen.
T28 (Projektkopie, Kugel Ø3,175, 0,25): alt Ebenen 125 min, 896 Eilgänge (597 oben); neu 119 min, 659 (439 oben); Modell
frei; Kugelabstand ≤ 0,02 mm: alt 79 %, neu 77 % (Rest = nicht erreichbare Stellen an Nabe/Fuß). Zickzack/Spirale gleich.
Test: tests/turbo.js (Zylinder je Schaufel, < 500 Rückzüge, nicht um die Rückscheibe, Modell frei).
Offen: immer noch ~220 Rückzüge (Seitenwechsel, Stücke zwischen Lücken); Nabe schlichten fehlt weiter.

## 24.10.2026 – 4-Achs-Simulation „sieht grob aus“ (Turbo_Wheelflat)
Frage: Simulation zu grob oder Bahn nicht gut? Nachgerechnet an einer Kopie (Restmaterial je Flächenpunkt entlang der
Normalen, volle Karte 0,1 mm × 0,25°):
- **Anzeige** war die Hauptursache fürs Bild: Simulation zeigte die Karte 4 × 4 vergröbert (0,4 mm × 1°, größter Radius
  im Block) → Haarstriche an den Schaufeln. Flanken nach dem Schlichten: echt Median 0,03 mm, >0,2 mm 18 % – in der alten
  Anzeige 0,18 mm bzw. 47 %. Neu: angehalten/am Ende volles Raster, beim Abspielen 2 × 2 („Hohe Auflösung“: immer voll);
  „Ergebnis prüfen“ zeigt ebenfalls das volle Raster (Raster statt Dreiecksnetz, `stockGrid`). Bildvergleich im Scratchpad.
- **Echt stehen geblieben** (nicht Anzeige): Nabe zwischen den Schaufeln und Schaufelfuß bei x −20…−10 (r 5–15) sowie
  Vorderseite der Rückscheibe: oft 0,5–2 mm. Keine Operation schlichtet die Nabe; Flanken meldet 11 % der Punkte nicht
  erreichbar und „trotzdem bis 34-fach“ Last (Kugel Ø3,175 trifft am Fuß auf Schrupprest). Feine Zustellung 0,5 statt 2
  ändert nichts (Engstelle für den Fräser, nicht Stufen). Umfang „nur Nabe“ findet hier keine Nabe. → Offen: Nabe/Boden-
  Schlichten zwischen Schaufeln bzw. kleinerer Fräser.
Test: ui-rotary vergleicht jetzt mit dem vollen Raster („Simulation angehalten: volles Raster wie die Prüfung“).

## 23.10.2026 (8) – 3-Achs: gleichmäßige Belastung (wie 4-Achs)
Gemessen (Prüfteil, je 0,5 mm Weg, Abtragsrate gegen Einstellung): Adaptiv bis 3,3× (Nachräumbahn im Vollschnitt), Rest 2,7×,
Tasche 2,5×, Wasserlinie 6× und Ecken 5× (gegen Schrupp-Leistung des Fräsers, an Treppen/Rest), Planen/Kontur/Fase in Ordnung.
- `limitLoad3` (stocksim.js): wie `limitLoad` (rotary), Höhenraster, Stück ≥ 0,3 mm bzw. 3 Zellen, 15 % Spielraum, 5-%-Stufen,
  Untergrenze 5 %. `loadQ3`/`LOAD_TYPES`/`applyLoadLimit` (ops.js): Schruppen Zustelltiefe × ae bzw. Bahnabstand × F, Kontur
  Nut (nur mit Zustelltiefen), Schlichten (auch Schlichtteil mit eigenem Fräser) = Schrupp-Vorschlag des Werkstoffs × F.
  Läuft nur mit `cb.load = { stock, material }` (Rechner: Rohteil nach allen vorherigen Operationen; 4-Achs-intern nicht).
- Oberfläche: Feld „Gleichmäßige Belastung“ auch bei 3-Achs; diese Arten hängen jetzt von der Kette ab (veraltet, wenn sich
  eine frühere ändert); Ergebnisse ohne `info.loadChecked` (ältere Versionen) gelten als veraltet.
- Test tests/load3.js (in run-all): jede Art ≤ 1,15× nach Begrenzung, Ecken mit Hinweis „trotzdem 1,4-fach“.
- „Nur Schlichten“ auf geschruppt angenommenem Rohteil (assumeRoughed): Messung an diesem Rohteil (sonst 5 % überall).
- Aus derselben Messung Hinweis „Schneide zu kurz: Schaft reibt bis … mm“ (StockSim-Ereignis 'schaft' > 0,2 mm).
- Nutzerprojekte (Kopien) neu gerechnet: Rückdeckel 11,8 min (Vorschub auf 259 mm gesenkt), Pleuel 21,0, 08b 29,2 – Laufzeit je
  etwa +1 min. Pleuel: Schaft reibt 1,5 mm an der Rohteilwand am Bereichsrand (Tiefe −1 bei Oberkante 12,5 = 13,5 mm, Schneide
  12) – auch die alte Bahn fräste dort so tief, lag nur knapp unter der Meldeschwelle; jetzt Hinweis beim Rechnen.
  Test_Körper: Eilgang-Meldungen der Prüfung kommen von „nur Schlichten“ ohne Schruppen davor (angenommen geschruppt) – alt.
- Ergebnis ohne Bahn („kein Material“) bekommt auch `loadChecked` (sonst ewig veraltet – fiel im Gesamttest ui-alle auf).
- Gesamttest (run-all) bestanden, ui-alle nach dieser Korrektur erneut bestanden.

## 23.10.2026 (7) – Simulation: Durchspulen ohne „Fräsen von vorn“, Haltepunkte
Fehler (nachgestellt mit Turbo_Wheelflat.fwk, 1 Operation, 550 000 Bewegungen): Zurückspulen – auch nur vom Ende auf 97 % –
setzte den Rechner auf den Anfang der Operation zurück; während er 10 s nachrechnete, zeigte das Bild jeden Zwischenstand
(Rohteil verschwand, „fräste von vorn“), die Zeitleiste stand hinten. Sprünge weit voraus rechneten die ganze Operation am Stück.
- 4-Achs (compute-worker.js): Haltepunkte = Rohteil-Kopie etwa alle 1/30 der Bewegungen, am Anfang jeder Operation und am Ende
  (höchstens ~200 MB). Entstehen beim Abspielen nebenbei und im Leerlauf (vorausrechnen in 40-ms-Stücken, bricht bei jeder
  anderen Aufgabe ab). Sprung (`jump` vom Regler/Anfang/Ende): vom Haltepunkt davor, bis zum Ziel kein Zwischenbild
  (Statuszeile „Rohteil wird nachgerechnet …“ bei langem Weg). Gleiche Bahnen bei neuem Start: Haltepunkte bleiben.
  Am Projekt: jeder Sprung ≤ 0,6 s (vorher bis 10 s), auch zurück und ans Ende.
- 3-Achs (sim.js): gleiches Prinzip (Rasterkopie etwa alle 1/40); angehalten wird nach dem Limit von 60 000 Bewegungen je Bild
  im nächsten Bild weitergerechnet (vorher blieb das Rohteil nach großem Sprung unfertig stehen).
- Tests: ui-rotary (vom Ende auf 97 % zurück: kein altes Rohteil unterwegs), ui-smoke (zurückgespult = von vorn gerechnet).
  Bestanden: ui-rotary, ui-smoke, ui-memory, texts.

## 23.10.2026 (6) – Adaptiv 4-Achs: Spitze an der Naht, tiefer Schlusslauf, Vorschub an der Achse
Projekt Turbo_Wheelflat.fwk (Adaptiv T2, Zustellung 2, quer 0,3, F 830, Haltesteg links Ø2). Nutzer sah in der Simulation
eine Spitze, die später mit kurzer Überlast weggefräst wird; will Last auch punktuell gleich, nicht nur im Mittel.
- Spitze: x −3,5 / 90° (Naht von Schicht 1, a0 = 0). Schicht 1 ließ an der Naht einen schmalen Rest über ρ + 0,1; in
  Schicht 2 galt er als Hindernis (Ob), der Fräser blieb ringsum weg → Insel, die je Schicht 2 mm wuchs; erst der
  Schlusslauf nahm 6,2 mm auf einmal (11-fach). Neu: vor jeder Schicht Rest über ihrer Oberkante (über Modell + Aufmaß,
  höchstens eine Zustelltiefe hoch, direkt neben schon ausgeräumter Fläche) erst auf der Höhe der vorigen Schicht
  nacharbeiten (`restAbove`, `seamAt` in rotadaptive.js). Erster Versuch (aller Rest, alle Höhen) sprang jede Schicht an
  (Mutter-Bereich, enge Lücken): +46 min fast ohne Abtrag – verworfen.
- Schlusslauf (eine Bahn, 40 % Ø) nahm 12 cm³ und ging in engen Lücken, an der Nabenspitze und in der Nut am Steg bis
  18 mm tief auf einmal (über die Schneide 12 mm!), bis 80-fach. Die Schichten kommen dort nicht hin (Raster-Zuschlag
  ≈ 0,1 + h/2 je Seite). Versucht: Schlusslauf in Schichten (Bahnabstand Querzustellung: 533 min; 40 % Ø: 334–375 min,
  Zeit in Rückzügen/Eintauchen) – verworfen. Neu `stepDeep` in `roughRotary`: Wo über der Bahn mehr als die
  Zustelltiefe steht (eigene mitlaufende Karte), fährt der Schlusslauf das Stück hin und her, je eine Zustelltiefe
  tiefer, ohne abzuheben, dann normal weiter.
- Vorschub auf der Achse: Spitze auf der Drehachse (z ≈ 0, rechte Stirnseite) → Weg der Spitze ≈ 0, Post gab riesiges F.
  `partDist(…, rMin)`: näher als Fräserradius zählt der Fräserrand (Post, Laufzeit, Simulation, limitLoad).
- Ergebnis am Projekt (mit „Gleichmäßige Belastung“): jede einzelne Bewegung ≤ 1,15× (ohne Mittelung; vorher Spitzen
  bis 43×), kein „trotzdem“-Hinweis, Prüfung frei. Laufzeit 326 min (vorher 267 mit Begrenzung, 227 ohne).
- `limitLoad` arbeitet je Stück ≈ 0,3 mm (nicht über die Operation gemittelt).
- Test: tests/turbo.js prüft das Projekt-Adaptiv je Bewegung.

## 23.10.2026 (5) – 4-Achs: gleichmäßige Belastung des Fräsers
- Gemessen (Skript im Scratchpad: Bahn gegen die Rohteil-Karte, Abtrag je Bewegung `cutV` in `RadMap.stamp`, Weg am
  Teil): Impeller und Verdichterrad, T17 (Ø3,175, 42 mm aus) bzw. T5 (Kugel). Vorher über 0,5–1 mm Weg gemittelt:
  3+1 bis 10×, simultan bis 5–7×, Adaptiv bis 17–30× (Verbindungen mit 2700 mm/min durch Material, Schlusslauf und
  linker Rand am stehenden Rohteil), Umfang bis 4–10× (Fräserrand in der Rohteilwand links, Rest neben der Bahnmitte),
  Flanken viel mehr als Aufmaß (Rest vom Schruppen in engen Lücken). Abstechen war gleichmäßig.
- Neu `limitLoad` (rotary.js), in `computeRotOp` für alle 4-Achs-Operationen: Bahn läuft durch die Karte, je Stück
  ≈ 0,3 mm wird der Vorschub gesenkt, wo die Abtragsrate über der eingestellten liegt (`rotLoadQ`: Zustelltiefe ×
  seitliche Zustellung bzw. Bahnabstand × Vorschub; Flanken: Bahnabstand × neue „Größte Schnitttiefe“ `cutDepth` 0,5).
  15 % Spielraum, 5-%-Stufen, Untergrenze 5 % des Vorschubs; Eilgang/Eintauchen unverändert. Schalter „Gleichmäßige
  Belastung“ (`loadLimit`, Vorgabe an) bei den Schnittwerten. Hinweis mit Weg und Mehrzeit; wenn auch 5 % nicht reichen,
  zweiter Hinweis („trotzdem bis x-fach“).
- Nachher: alle Operationen ≤ 1,15× (gemessen über 0,5 mm), außer an der 5-%-Grenze (3+1 bis 1,8×, Flanken 1,9–4× auf
  wenigen mm – absolut klein, da Schlicht-Last klein). Mehrzeit: 3+1 +24 min (≈ 7 %), simultan +13–18, Adaptiv +4–6,
  Flanken +5–8, Umfang/Abstechen +1.
- Vorschub mit Drehachse war falsch umgerechnet: Post/Laufzeit nahmen XYZ-Weg und Bogen als senkrecht zueinander
  (hypot). Folgt der Fräser der drehenden Fläche (Flanken, Fräser seitlich), heben sie sich teils auf → Schneide am Teil
  langsamer als eingestellt (reibt), Laufzeit zu lang. Jetzt `partDist` (toolpath.js): Weg der Spitze im Teilrahmen, in
  Post (`rotaryFeed` mit d, gedeckelt auf maxFeed), `rotaryStats`, Simulation und `limitLoad`. Flanken Impeller 55 → 27 min.
- Verworfen: Umfang mit Rest unter dem ganzen Fräser (mehr Durchgänge) – 16 → 118 min; die Vorschub-Senkung macht es
  mit +1 min.
- Test: tests/rotload.js (Impeller, unabhängige Nachmessung, jede Art ≤ 1,3× oder Hinweis). Bestanden: rotload, rotary,
  flank4, flankloop, turbo, haltesteg, rotadaptive, texts, ui-rotary, ui-help. Gesamttest nicht gelaufen.
- Offen: Ursachen in den Planern (Adaptiv-Verbindungen durch Material, 3+1 am linken Rand) nur abgefangen, nicht behoben.
  Nicht an der Maschine geprüft.

## 23.10.2026 (4) – 4-Achs am Verdichterrad (Turbo_Wheelflat.fwk) durchgeprüft
- Rad: Ø60 × 24,5, 12+12 Schaufeln an einer Rückscheibe (x −25…−24), Nabe r 6,6…22, Bohrung Ø6. Rohteil Ø61.
  Kette gerechnet (Skripte im Scratchpad): Adaptiv, 3+1, simultan, Umfang, Flanken (alle drei Umläufe), Abstechen.
- Fehlalarm 3+1 „Eilgang im Material“ (2×): Prüfung je Seite im Höhenraster von oben hält Hohlräume, die andere Seiten
  schon ausgeräumt haben, für Material. Jetzt zählt ein Eilgang nur, wenn auch die Karte (Stand vor der Bewegung) dort
  Material zeigt (`verifyIndexed`). Neu teilen je Rückzug ging nicht: die Karte ist bei 3+1-Taschen vorsichtiger → viele
  neue Fehlalarme.
- Flanken (Ebenen): Nabenbohrung wurde mitgefahren (alle Punkte unerreichbar, ~1/3 der „nicht erreichbar“). Schleifen mit
  Normalen zur Achse werden ausgelassen.
- Flanken Spirale am Rad: 0,037 mm Verletzung, dann 0,018/0,027, dann Eilgang in eine Schaufel. Ursachen und Abhilfen:
  Verbindungen (segFree) nur alle 0,2 mm geprüft → 0,05 mm; inner() nur 3 Punkte → zusätzlich alle 0,05 mm/0,25°;
  Spirale nach Umfangsanteil gemischt (verdrehte Schaufeln: falsche Partner, Bahn zittert) → nächster Nachbar (vorwärts),
  bei Spirale keine „Mitte genügt“-Abkürzung; `footTop` tastete nur alle ~0,45 mm ab (dünne Schaufel dazwischen) → 0,1 mm.
- Grenzen am Rad (Geometrie, kein Programmfehler): Auto-Bereich findet keine einzelnen Schaufeln (hängen an der Scheibe) →
  Flanken quer zur Achse. T2/T5 mit 18 mm Ausspannung erreichen die Nabe nicht (Mutter); Adaptiv mit T17 (42 mm) besser.
  Zwischen den Schaufeln an der Nabe (x −16…−12, r 9–11) bleiben 1–3,5 mm: Lücke < Ø3,175. Langer Kugelfräser Ø2 bzw.
  konisch R0,75 (32 mm) halbiert die unerreichbaren Punkte. Rückscheibe innen (Fläche quer zur Achse) bleibt 4-Achs-Grenze.
- Test `tests/turbo.js` (in run-all, nur wenn die STL da ist).

## 23.10.2026 (3) – 4-Achs Flanken: Umlauf ganz herum (Ring für Ring / Spirale)
- Nutzer: Fräser soll bei „Flanken“ wählbar einen kompletten Rundgang machen, nicht dazwischen anhalten.
- Neues Feld `flankLoop` (Flanken → „Umlauf“): zigzag (wie bisher, Vorgabe), ring, spiral (flank4.js).
  ring/spiral: Ringe eines Blatts (benachbarte Ebenen) werden zu EINER Bahn verkettet, alle im gleichen Umlaufsinn;
  A wird in einem Zug geplant (planA über die ganze Kette) → A dreht nur in eine Richtung (Propeller: −9264° bei 26
  Ringen), keine Wende/Halbkreis. An der Naht (Kante) rollt die Kugel weiter (`rollToStart`) – ohne das hob der Fräser
  vor jedem Ring ab (A-Sprung 157°). `seamEnds` glättet die Kantennormalen (sonst pendelte A an der Naht um 2–11°).
  Spirale: `blendLoops` mischt Ring k und k+1 über einen Umlauf (Parameter = Weg der Kugelmitte, Rollen getrennt
  abgebildet); Mischung ins Modell wird durch das Absenken angehoben, nicht verletzt.
- Test `tests/flankloop.js` (in run-all): Propeller-Ausschnitt und Impeller je Modus – nicht verletzt, abgedeckt, keine
  Umkehrknicke, A ohne Umkehr, 1 Einstich. Ganzer Propeller (338 Ringe): nicht verletzt, Einstiche 48/54 wie Zickzack (49,
  an der Nabe), A-Umkehr nur an der Wurzel. Glätte-Grenze dort 2,8° statt 2,5° (Rollen hat mehr Anteil; Werte 2,35–2,52).

## 23.10.2026 (2) – 4-Achs Adaptiv: Lippe am linken Rand weg
- Nutzer (Bild, Impeller_Test.fwk, Adaptiv mit Haltesteg links Ø2): neben dem Futter blieb ein 7 mm breiter Rand in
  voller Dicke (Mutter-Abstand), davor eine schmale Lippe (Schnitt bei −42,5 nur bis r 21) – „ein bisschen weiter durch“.
- Neu `chuckFloor` (rotary.js): tiefste Spitze je x aus Futterradius und allen Werkzeugteilen (+1 mm). Adaptiv
  (CL-Untergrenze) und Schruppen simultan/Schlusslauf (layerZ) halten das Futter damit selbst frei; mit Steg links geht
  ihr Bereich bis Futter + 0,5 mm (3+1 behält den Mutter-Abstand). Ergebnis Impeller: am Futter r 18 statt 27, links
  vom Teil r 9 → Steg, an der Teilstirn sauber bis zur Nabe; 240 statt 214 min (mehr Abtrag), Prüfung ohne Ereignis.
- Linker Rand (automatischer Bereich): Werkzeugmitte darf Rasterzelle + 0,1 mm weiter nach links (`overL`), Modell-
  Abtastung beginnt dort mit (sonst 1,6 mm Verletzung an einer Schaufel – von der Prüfung gefunden, behoben).
- Schlusslauf (roughRotary): Schaft/Mutter mit 0,2 mm Luft und 0,3 mm breiter geprüft (sonst 5 Berührungen beim neuen
  Bereich). Test `tests/haltesteg.js` (keine Lippe an der Stirn, mit/ohne Steg).

## 23.10.2026 – Haltesteg 4-Achs, negatives Aufmaß, Ecken (Pencil), 2D-Import, Gravieren, Laser, Auto-Leveling
Auftrag: fehlende Funktionen 1–6 bauen (nicht das Einrichteblatt) und beim 4-Achs-Adaptiv das Teil am Futter halten.
- **Haltesteg** (`rotjob.js` holdPos/holdLeft/holdRight, Felder holdWeb/holdSide/holdDia): Zylinder Ø holdDia − Aufmaß
  wird beim Schruppen (3+1, simultan, Adaptiv) als Modell mitgerechnet, links bis ins Futter bzw. rechts bis zum
  Rohteilende. Mit Steg links reicht „Ganzes Teil“ bis Futter + (Mutter-Ø/2 − R) + 1 mm. Test `tests/haltesteg.js`.
- **Negatives Aufmaß** beim Schlichtgang (finishStockRadial/Axial bis −0,5; seitlich höchstens −0,9 R). Prüfung: Toleranz
  um das größte negative Aufmaß der Kette erhöht (`under` in der Kette). Test in `tests/bodenwand.js`.
- **Ecken nachfahren (Pencil)** `opPencil` in `ops.js`: Knick der CL-Fläche ≥ Winkel (1 und 2 Zellen) → Zhang-Suen-
  Mittellinie → Züge; jeder Punkt quer zur Bahn exakt auf den Knick (MeshQuery, mit Schaft), Taschenecken eingefügt,
  Sehnen nachverdichtet (Mitte zurück in die Kehle schieben; an Sprüngen erst hoch). Fehler unterwegs: Sehnen um den
  Zapfen der Lochplatte schnitten 6,5 mm in die Kante – behoben, Test `tests/pencil.js` (inkl. Lochplatte, 0 Zellen).
- **2D** `src/core/sketch.js`: SVG/DXF-Leser, Züge verbinden, Verschachtelung, Ohren-Triangulierung mit Löchern,
  Hochziehen (ausschneiden/Taschen/Platte), Raster-Umriss für Text. Oberfläche `src/ui/sketch-ui.js` (Import-Fenster,
  Text über Canvas, Lage der Linien). Zeichnung wird in `model.sketch` gespeichert.
- **Gravieren/Laser** `src/core/engrave.js`: Linie, V-Carve (Mittellinie + exakter Randabstand + Eckäste, Grenze mit
  Ringen), Ausräumen; Laser Linien/Schraffur. Post: Werkzeugtyp „laser“ → `M321`, G1 … `S`, `M322` (andere: M4/M5).
  Prüfung: gravierte Zellen zählen nicht als Verletzung, Laser trägt nichts ab.
- **Auto-Leveling**: NC-Fenster zeigt Bereich + Punkte (Kopfkommentar). G32 bewusst nicht in die Datei (Firmware-Quelle
  CartGridStrategy.cpp: Maschinenkoordinaten, Taster nötig).
- Werkzeugleiste: bei ≤ 1480 px Datei-Knöpfe nur Bild, Logo-Schrift weg (Test: passt bei 1280 und 1440).
- **Offen / nicht sicher:** Laser-S-Skala der Carvera (0–1 angenommen, Smoothieware) nicht an der Maschine geprüft →
  Einstellung „Laser: S-Wert bei 100 %“. V-Carve erzeugt bei Text viele kurze Stücke (Eintauchen je Stück).

## 22.10.2026 – Entwicklungskopie zusammengeführt und gelöscht
- Die nicht eingecheckte 4-Achs-Arbeit aus `~/Fraeswerk-Entwicklung` (Zweig `optimierung-4achs`, Abschnitt 19.10. unten) als
  Commit 5e1f60e übernommen und mit master zusammengeführt (keine Konflikte). Gesamttest mit 4-Achs: alle bestanden.
- Kopie gelöscht (`~/Fraeswerk-Entwicklung` war ein Verweis auf `~/Dokumente/Antigravity projekte/Fraeswerk`). Es gibt nur noch `~/Fraeswerk`.

## 19.10.2026 – 4-Achs Flanken neu (Zweig `optimierung-4achs`, Kopie `~/Fraeswerk-Entwicklung`)

### Anlass
- Nutzer: „Flanken schlichten“ am **Impeller** (`Impeller_Test.fwk`, Kugelfräser Ø3,175, Bahnabstand 0,25) ist zackig und deckt
  die Fläche nicht ganz ab (Nutzer sagte „Propellerblatt“ und meinte den Impeller). Zuerst am Propeller entwickelt (dort fehlten
  79 % der Fläche: Zylinderschnitte erfassen lange Tragflächen nicht), dann am Impeller mit den Werten des Nutzers geprüft.
- Impeller alt: Rand der Schaufel (Kopfkante, r 26,0 … 26,58) und oberstes Stück der Flanken fehlten; Winkel verrauscht,
  Knicke, viele Abrisse. Alt 129 min / 57,5 m Schnittweg, neu 71 min / 50,8 m (Bahnabstand 0,25, Ø3,175, Vorschub 800).

### Gemacht
- Neue Datei `src/core/flank4.js` ersetzt `finishFlanks` aus `rotary.js` (dort entfernt; `cylinderSections` und
  `autoFlankRange` bleiben). Aufruf in `rotjob.js` (Operation `rotFlank`).
- **Zwei Betriebsarten**: Ringe quer zur Achse (Ebenen x = const – Propeller, Tragflächen) und Ringe auf Zylindern
  (radiale Schaufeln – Impeller). „Automatisch“ vergleicht n_x² und n_r² (flächengewichtet im Schaufelbereich); Ebenen nur
  bei klarem Unterschied (< 0,6), sonst Zylinder (bewährt, z. B. Verdichterrad T28).
- Schnittlinien exakt verkettet (gemeinsame Ecken per Nummer, keine Rundungsschlüssel), Normalen nach außen (wird geprüft).
- Ring an der schärfsten Kante öffnen, Abtastung gleichmäßig nach Bogenlänge (dichter bei schneller Normalendrehung),
  Phong-Normalen, Rollen über konvexe Kanten, abwechselnd hin/zurück; am Ringende Halbkreis statt Knick.
- **A-Verlauf**: Bezugswinkel = geglättete Normalenrichtung (σ 1,2 mm, im erlaubten Band) + Neigung (Vorgabe 5°);
  dynamische Programmierung nur nahe Engstellen; Winkelschritt ≤ 4° (Pfeilhöhe der Maschinengeraden ≤ 0,004 mm), sonst
  Punkte einfügen; jede Verbindung innen geprüft (Modell und Schaft/Mutter, 0,08 mm Sicherheit am Rohteil).
- **Kopfkante** (Zylinderbetrieb, Schalter „Kopfkante mitfräsen“): kurze Sprossen quer über die Schaufelkante (Schnitte x = const, nur
  das Stück über rTop − 0,3), abwechselnd hin/zurück. Außenring jetzt bis rmax − 0,05 (vorher rmax − 0,3). Impeller r ≥ 17 mm:
  100 % ≤ 0,05 mm; Prüfung Eilgang/Schaft/Verletzung 0.
- Neue Einstellungen: Bahnen (auto/quer/Zylinder), Neigung zur Fläche, Kopfkante, Von X / Bis X; Texte und Übersetzung ergänzt.
- Gegenprüfung durch einen zweiten Agenten (Fable): umgesetzt Sicherheitshöhe über dem Modell, Schnitt-Vorfilter, nur konvexe
  Kanten als Naht, Prüfung nicht doppelt, Wendebogen mit richtiger Richtung, Stufung ohne Drift, Spurzuordnung begrenzt.
- Test `tests/flank4.js` (im Gesamttest). `tests/rotary.js` nutzt die neue Funktion.

### Darstellung und Feinschliff (19.10.2026, nach Nutzerbild aus dem Programm)
- Das Programm zeichnete die Kugelspitze; sie wandert mit der Neigung des Fräsers neben der Fläche her (Wackeln, „Zähne“ an den
  Kanten). Jetzt zeigt die Ansicht bei Kugelfräser-Flanken die **Kugelmitte** (`info.viewLift`, `toPartFrame(..., lift)`); wird
  auch mit dem Projekt gespeichert (Whitelist in `app.js`). Ältere Ergebnisse zeigen bis zum Neurechnen die Spitze.
- Fable-Analyse (Planung): Zickzack behalten (Spirale müsste über die scharfe Abströmkante rollen, ≈ 150° A-Schwenk je Ring).
- Naht: Winkel am Ringanfang an das Ringende davor gebunden (Viterbi-Kosten), Wende bis 3 mm / 15°; Normalen leicht geglättet
  (≤ 3°); Schnittsätze auf einer Sehne (≤ 0,004 mm, Winkelschritt ≤ 4°, innen geprüft) zusammengefasst: Impeller 98 k → 50 k Sätze.
- Offen: ~90 kurze Anfahrten (Hoch/Hinüber/Eintauchen) je Impeller, meist an Ringanfängen der Kopfkante und nahe der Nabe;
  A-Rate an der Vorderkante höher als die Achse schafft (die Steuerung bremst).

### Verfahrweg und Rechenzeit (19./20.10.2026, nach Nutzerhinweis „Verfahrweg noch nicht optimal“ + „rechnet lang“)
- **Rechenzeit**: `DirQuery.drop` (rotary.js) hat ein Zellgitter (x × y × z im Teilrahmen): 2–3× schneller bei gleichem Ergebnis
  (24 000 Zufallsabfragen identisch, `dropRef` als Vergleich). Wirkt auf alle 4-Achs-Operationen. Impeller Ø3,175 / 0,25: 90 s → 29 s.
  Dazu: Sehnenabstand im Teilrahmen statt Maschinenrahmen (halb so viele Verdichtungspunkte), Schnellprüfung glatter Strecken,
  Sehnenzusammenfassung nur einmal je Lauf.
- **Fable-Messung am echten Ergebnis**: Zeit ist drehgebunden (≈ 0,44 min je 1000° A, Σ|ΔA| ≈ 93 000°), nicht längengebunden;
  Schnittweg 16,3 m ≈ ideal 17,4 m (kein Mehrweg). 99 Anfahrten, davon 43 gescheiterte Wenden an der Kopfkante.
- Umgesetzt: Ringe nur bis rCap (die Kopfkante deckt darüber), Kopfkante als **Längsbahnen** (Stationen gleicher Bruchteile der
  Sprossen) mit besserer Verkettung, Richtung offener Bahnen nach Nähe, Anfahrt: niedriger Hüpfer bei kurzen Sätzen (0,6 mm) und
  Winkel bis 90°, Drehübergang (`turnBridge`) mit Innenprüfung. **Größte Neigung** (Vorgabe 50°) und Drehspreizung L0 = 4 geben
  A mehr Spiel: Impeller 73,7 → 65 min Schätzung, Anfahrten 99 → 20. Neue Einstellung „Größte Neigung“ (Erweitert).
- Nachgerechnet: Fables Annahme „Längsbahn = A fast konstant“ stimmt am verwundenen Blatt nicht (A folgt der Verwindung); der
  Gewinn kam aus Neigung/Spreizung und den abgeschafften Hüpfern, nicht aus den Längsbahnen selbst.
- A-Drift über den Auftrag ≈ −343° (eine Umdrehung), nicht 1500° wie oben geschätzt.

### Simulation 4-Achs ruckelte (20.10.2026, nach Nutzerhinweis „sehr laggy“)
Gemessen (Impeller, ganze Kette): Das Rohteil-Bild wurde nur etwa 8-mal je Sekunde aufgefrischt (alle 120 ms, je Anfrage 4000
Bewegungen), jedes Mal als ganz neues Netz mit 108 000 Dreiecken (4 MB vom Rechner, neue Puffer, Normalen auf der
Hauptseite rechnen). Neu: (1) der Rechner schickt nur noch das Radienraster (`radMapGrid`, 0,2 MB), (2) die Anzeige hält
ein einziges Netz mit Index und ändert nur Positionen und Normalen (`setRotSimGrid` in viewer.js, Normalen direkt aus den
Nachbarn, 7,5 → 1,8 ms), (3) der Rechner trägt je Anfrage ~25 ms lang ab statt 4000 Bewegungen und fragt sofort wieder
(≈60 Bilder/s statt 8), (4) Werkzeug und Rohteil bleiben beisammen: schafft der Rechner das Tempo nicht, wird langsamer
gespielt (`_loop` in rotary-ui.js). Vorwärts-Sprünge über 40 000 Bewegungen holen das Rohteil aus dem Zwischenspeicher.
Das Prüfergebnis (Netz vom Rechner mit 2 × 2) bleibt unverändert. Nicht messbar ohne echte Grafikkarte: Zeichenzeit.

### Messwerte (Kugel Ø2, Propeller 130 mm `~/3D Modelle/OBJ/1804_PROP_130_40kmh_4°.obj`, Bahnabstand 0,3–0,4)
- Blätter: 99,3 % ≤ 0,02 mm, 100 % ≤ 0,05 mm, Modell nicht verletzt, Winkelschritt ≤ 4°, 49 Einstiche für 337 Ringe,
  ~6 s Rechenzeit. Alt: 21 % ≤ 0,05 mm. Voller Ablauf (Adaptiv, Umfang, Flanken) + Prüfung: keine Ereignisse.
- Impeller: gleiche Abdeckung wie vorher, Winkelverlauf glatter (Knick p99 18° statt 121°), Rechenzeit 40 s statt 20 s.

### Offen / vielleicht nicht richtig
- Impeller: Kanalgrund (Nabe zwischen den Schaufeln, r 14 … 16) und die Ecke Blatt/Nabe bis etwa 1,6 mm über dem Grund bleiben
  offen (Kugel Ø3,175 ohne Rundung im Modell) – das macht „Umfang“.
- Nabe (Propeller): Streifen von etwa 2–4 mm am Blattfuß bleibt unerreichbar (Schaft Ø3,175 stößt an die Nabenfläche); Nabenstirn
  und Blattspitze (Flächen fast ⟂ Achse) macht „Umfang“.
- Zeit am Propeller: ~25–40 min bei 0,3–0,4 mm Bahnabstand (A dreht am Vorderkantenbogen schnell, die Firmware bremst).
- Nicht an der Maschine erprobt; Vorgabe „Neigung 5°“ ist ein Vorschlag.

---

## 17.10.2026 (Teil 2) – Entwicklungskopie, Nullpunkt, Umkehrspiel, Fase an 3D-Kanten

### Arbeitsweise
- Erster Git-Commit in `~/Fraeswerk` (01d1731). Ab jetzt arbeite ich nur in **`~/Fraeswerk-Entwicklung`**
  (Git-Zweig `entwicklung`, `node_modules` ist ein Link auf das Original). Dein Programm in `~/Fraeswerk` bleibt unverändert,
  bis du einer Übernahme zustimmst.
- 17.10.2026 abends: Alles übernommen, danach die Kopie `~/Fraeswerk-Entwicklung` und den Zweig `entwicklung` auf deinen
  Wunsch gelöscht. Ab jetzt wird wieder in `~/Fraeswerk` gearbeitet. Für größere Umbauen lege ich die Kopie nur nach
  Rückfrage neu an.

### Glatt statt Rasterstufen: Bahnen, Aufnahme, Simulation (17.10.2026, in der Kopie entwickelt, am 18.10.2026 ins Programm übernommen)
- Anlass: Beim Hineinzoomen war die Schruppbahn „zerhackt“, Aufnahme-Wände und Simulation waren treppig.
- **Adaptiv** (`toolpath.js` → `arcPath`, eingesetzt in `ops.js`): Schnitt- und Wandbahnen werden in Kreisbögen und Geraden
  zerlegt (Toleranz der Operation) und die Bögen fein abgetastet. Jeder Punkt und jede Sehne muss im erlaubten Bereich
  liegen. Bei 08b (Ø2) sinkt der typische Knick von 13° auf 5°, das NC-Programm hat 51 000 statt 89 000 Zeilen, davon
  18 000 statt 3 300 Kreisbögen (G2/G3).
- **Wasserlinie und Kontur** (`finish.js` → `meshHits`, `exactContour`): Jeder Punkt wird wie beim Schlichten exakt gegen
  die Dreiecke des Modells an die Wand gelegt, statt nur gegen das Raster. Rückläufer an Außenecken und fast doppelte
  Punkte fallen weg, jede Sehne wird geprüft, sonst wird die Bahn getrennt. Prüfteil: Knick im 90-%-Bereich 45° → unter 1°.
  Die alte Wasserlinie schnitt an Ecken bis 0,008 mm ins Modell, jetzt nirgends mehr (exakt geprüft).
  Die Wasserlinie rechnet dadurch länger (Prüfteil 1,4 → 9 s).
- **3D-Tasche** (`ops2.js` → `smoothWorld`): Die Abstandslinien werden leicht geglättet, Bögen zusammengefasst.
  Knicke über 15°: 1433 → 146.
- **Aufnahme** (`nest.js`): Die Wand liegt dort, wo der geglättete Anteil „oben“ (Binomialfilter 5 × 5) 0,6 ist, und läuft
  zwischen den Rasterpunkten. Sie ist glatt und senkrecht statt treppig, das Netz hat nur halb so viele Dreiecke. 0,6 statt
  0,5, damit die Tasche nirgends enger wird als Teil + Spiel; sie wird dadurch etwa 0,01 mm weiter. Die Umrisslinien kommen
  aus demselben Feld.
- **Simulationsbild** (`viewer.js` → `_simRelax`): Punkte an Stufen werden seitlich auf die geglättete Stufenlinie geschoben,
  höchstens 0,75 Zelle, nur in der Anzeige. Die Abweichung einer schrägen Kante sinkt von 0,29 auf 0,11 Zellen.
- Tests: `tests/glatt.js` (neu, im Gesamttest), `tests/ui-pathvis.cjs` (Simulationsbild).
- Offen: Die Rundheit der Aufnahme begrenzt das Raster (±0,015 mm bei 0,05 mm Zellen). Feinere Simulation geht weiter
  über „Hohe Auflösung“.

### Werkzeugweg „verschwunden“ – war ausgeblendet (17.10.2026, direkt im Programm)
- In 08b.fwk stand bei der Aufnahme-Operation `visible: false`. Das setzt nur das kleine Auge rechts im Baum oder das
  Rechtsklick-Menü. Ausgeschaltet war das Auge nur zu 25 % sichtbar, also kaum zu erkennen. Vermutlich wurde es versehentlich angeklickt.
- Jetzt: Ausgeblendet = durchgestrichenes Auge in Orange, Name grau und kursiv. Unten im Fenster der Operation erscheint der
  Knopf „Einblenden“. „Neu berechnen“/„Anwenden“ blendet den Weg automatisch wieder ein.
- Test `tests/ui-pathvis.cjs` (im Gesamttest).

### Runde Nut mit Ø2: viele Einstiche – Ursache Schaft, plus 3 Verbesserungen (17.10.2026, in dein Programm übernommen)
- Dein Ø2 (Bibliothek: Schneide 6 mm, Schaft Ø3,175): Die Nut ist neben dem Zapfen 10 mm tief (Zapfen oben z 20, Nutboden
  z 10). Ab 6 mm über der Spitze ist der Schaft dicker als die Nut, er stößt an den Zapfen. Darum bleibt der Werkzeugmitte nur
  ein 0,3 mm schmaler Streifen. Die Bahn zerfiel in Stücke, das waren 146 Einstiche je Ebene. Mit 11 mm Schneide: 0 Einstiche,
  Laufzeit 13,3 → 8,9 min.
- Verbesserung 1 (`adaptive.js`, `slotStep`): Eine Vollnut-Bahn dreht in einer gekrümmten Nut jetzt nach beiden Seiten und
  bleibt mittig. Vorher endete sie, wenn die Nut zur „falschen“ Seite bog. Runde Nut mit Ø2,5: 120 → 8 Einstiche
  (08b), im Test 200 → 9, Laufzeit 75,7 → 54,8 min.
- Verbesserung 2 (`ops.js`): Liegt der Rest am Schaft, sagt der Hinweis das jetzt, mit nötiger Schneidenlänge (hier ≈ 10,5 mm).
  Vorher stand dort „Fräser passt nicht hinein – kleineren Fräser nehmen“, und das war falsch.
- Verbesserung 3 (`ops.js`): Der Hinweis „… mm² bleiben stehen“ kam auch bei passendem Fräser (12–17 mm²). Der Grund waren
  Rasterpixel am Zapfenrand und Ebenen ebener Flächen, auf denen die Reichweite nur ab der Fläche zählt. Beides zählt jetzt nicht mehr.
- Offen: Mit zu kurzer Schneide bleibt es bei vielen Einstichen, weil der Spielraum zerstückelt ist. Der Hinweis sagt jetzt
  klar, was zu tun ist. Feinere Rechengenauigkeit würde es etwas glätten.
- Tests: `tests/slot.js` mit runder Nut neben hohem Zapfen (Ø2,5 am Stück, Ø2/6 mm → Schaft-Hinweis, Ø2/11 mm → kein Hinweis).

### Frage: Warum fräst Adaptiv die runde Nut in der Aufnahme 08b nicht? (17.10.2026, nur geprüft)
- Gemessen am Teil: Lagernase Rohr innen r 17,50, außen r 20,48 → Wand 2,98 mm. Nut in der Aufnahme = Wand + 2 × Spiel
  0,05 = 3,08 mm breit, 10 → 5 mm tief (Boden bei z 10).
- Fräser Ø3,175 ist 0,1 mm breiter als die Nut → passt nicht, auch ohne Aufmaß. Programm verhält sich richtig, kein Fehler.
  „Enge Nuten am Stück durchfräsen“ hilft nur, wenn die Nut mindestens Ø + 2 × Aufmaß breit ist.
- Lösung für dich: Rest-Operation mit Ø2 (oder Ø2,5) für die Nut, oder Spiel der Aufnahme auf ≥ 0,15 (Nut 3,28 mm).

### Schlichten: Rampe nur noch, wo wirklich Material ist (17.10.2026, in dein Programm übernommen)
- Dein Hinweis: Adaptiv taucht beim Schlichten unnötig per Zickzack-Rampe ein. Ursache in `finish.js` → `enter()`:
  Material wurde mit Rasterreserve (R + ½ Zelle) gezählt, also auch knapp neben dem Fräser. Außerdem gab es eine Rampe
  schon bei 0,1 mm Bodenaufmaß. Folge: bis 145 mm Zickzack bei Rampenvorschub, oft durch Luft.
- Jetzt: Material wird nur genau unter dem Fräser (Radius R) gezählt. Wenn dort nur eine dünne Schicht liegt (Bodenaufmaß
  ≤ Aufmaß axial + 0,15) oder nur ein schmaler Rand (Wandaufmaß ≤ ¼ R): im Eilgang bis 0,05 mm darüber, dann senkrecht
  mit dem kleineren Wert aus Eintauch- und Rampenvorschub durch. Zickzack nur noch bei echtem Material unter der
  Fräsermitte, und dann ab dessen Oberkante.
- Deine Aufnahme aus 08b: 12,1 → 10,4 min, Rampenzeit im Schlichten 2,6 → 1,0 min. Die übrigen 4 Rampen sitzen in der
  engen Nut, in der 3 mm Material stehen (dort kam das Schruppen nicht hin). Prüfung: keine Verletzung, keine Ereignisse.
- Neuer Test in `tests/finish.js`: keine Rampe über Luft, kein Zickzack im dünnen Bodenaufmaß. Mit dem alten Code
  schlägt er fehl (Kugelfräser: 17 Rampen über Luft).

### Negativ-Aufnahme besser sichtbar (17.10.2026, in dein Programm übernommen)
- Von oben war die Tasche unsichtbar (alle ebenen Flächen gleich hell, Netzkanten abgeschaltet). Jetzt nur beim negativen
  Modell: Umrisslinien je Stufe der Tasche (aus der Taschenform, nicht aus den Rasterkanten) und Höhen-Tönung
  (tiefer = dunkler). Normale Modelle unverändert. Oberflächentests danach bestanden.

### Negativ-Aufnahme: Bohrungen ignorieren (17.10.2026, in dein Programm übernommen)
- Neuer Haken „Bohrungen ignorieren“ + „bis Ø“ (Standard an, Ø10): Bohrungen im Teil würden in der Aufnahme zu Zapfen.
  Rundum geschlossene Vertiefungen bis zu diesem Ø werden aufgefüllt, der Taschenboden bleibt glatt. Offene Innenecken
  und Schlitze vom Rand her bleiben unverändert.
- Lochplatte: Ø5-Bohrungen aufgefüllt (bei bis Ø6), Ø6,8 bleibt als Zapfen; Netz 114 000 → 84 000 Dreiecke.
  Rechenzeit ca. 1 s (erste Fassung 6 s – jetzt auf gröberem Raster gerechnet, füllt nie mehr als nötig; Grenze „bis Ø“
  dadurch auf etwa ±0,15 mm genau).

### Einrichtung übersichtlicher (direkt im Programm, 17.10.2026)
- Erste Fassung (Ablauf-Kasten oben, Karten mit Symbol, Satz und Mini-Zeichnung) war dir zu kompliziert.
- Jetzt schlicht: je Abschnitt eine Kopfzeile mit Nummer und Titel (dünner oranger Strich links). Erklärung und Zeichnung
  erscheinen beim Darüberfahren über den Titel. Code `decorateSetup` in app.js.
- Oberflächentests danach bestanden (Bedienung, Hilfe, Englisch, Seiten, Aufnahme, Rauchtest).

### Negativ-Aufnahme – am 17.10.2026 in dein Programm übernommen (a0492dc)
- Einrichtung → „⊔ Negativ-Aufnahme anlegen“: Opferblock mit Tasche = obere „Tiefe“ des 3D-Modells, gewendet, + Spiel,
  Freistiche automatisch für den kleinsten Fräser der Aufnahme. Eigene Einrichtung im Baum („Aufnahme ⊔“), eigene
  Operationen und Nullpunkt, wird mit dem Projekt gespeichert. Code `src/core/nest.js`.
- Tests: `tests/nest.js` (L-Teil: passt hinein, Fräser Ø3,175 erreicht mit Freistichen alles, ohne Freistiche 646 Stellen
  nicht; Adaptiv fräst so, dass das Teil hineinpasst), `tests/ui-nest.cjs` (anlegen, Adaptiv, Prüfung ohne Verletzung,
  Tiefe ändern, Wechsel Teil ↔ Aufnahme, Speichern/Laden).
- Unterwegs: Dunkle Streifen im Bild waren die Kantenlinien der feinen Rasterstufen – für die Aufnahme abgeschaltet.
- Grenzen: Wände der Tasche sind auf ca. ±0,025 mm genau (Raster 0,05); Freistiche gelten für den kleinsten Fräser –
  wird später ein noch kleinerer Fräser gewählt, rechnet Fräswerk sie neu (Bahnen werden dann veraltet).
- Fehler von mir während der Arbeit: Ein Testskript mit Syntaxfehler hat ein Fehlerfenster auf deinem Bildschirm geöffnet.
  Ab jetzt: jedes Testskript vorher prüfen und alle Fehler im Skript abfangen.

### Fertig – am 17.10.2026 in dein Programm (`~/Fraeswerk`) übernommen
Gesamttest vorher: 32 Testgruppen bestanden (ohne 4-Achs). Zurücknehmen ginge mit `git reset --hard 01d1731` in ~/Fraeswerk.
- **Nullpunkt antippen:** Kreis oder Bogen (Bohrung, Zapfen, Rundung) ergibt die Mitte – egal ob Rand, Wand oder hinein
  gezeigt. Erkannter Kreis wird weiß umrandet, Mitte mit Kreuz, oben steht „→ Kreismitte Ø5 mm“. Umschalt = genauer Punkt.
  Vorher: Kreis nur erkannt, wenn man auf die Zylinderwand zeigte und höchstens 14 Pixel von der Mitte entfernt war.
  Test `tests/ui-pick.cjs` (echte Mauspositionen auf der Lochplatte).
- **Umkehrspiel X/Y/Z** im NC-Fenster (mm, je Maschine, im Projekt gemerkt). Ausgleich im G-Code wie LinuxCNC.
  Simulierte Maschine mit 0,02 mm Spiel: Abweichung ohne Ausgleich 0,010 mm, mit 0,0006 mm (mit Bögen 0,005 =
  Bogentoleranz). Gilt nicht für 4-Achs-Programme (Hinweis). Tests `tests/backlash.js`, `tests/ui-backlash.cjs`.
  Achtung: Hat die Steuerung (Firmware) selbst einen Spiel-Ausgleich, nur dort einstellen.
- **Fase an schrägen und gekrümmten Kanten** (`src/core/chamfer3d.js`): Einstellung „Welche Kanten“ (alle / nur
  waagerechte) und „Kante ab Knickwinkel“ (30°). Kanten aus dem Netz (Knickwinkel), Plan je Netzkante im Schnitt, Fräser
  fährt in Z mit, Prüfung über eine Kantenzone (nur das Fasendreieck darf angeschnitten werden).
  Test `tests/chamfer3d.js`: Keil (Kanten steigen) Fase 0,5 auf 0,011 mm genau, schräg abgeschnittener Zylinder ringsum
  16/16 Stellen gefast, unabhängige Grenze „nie mehr als die Fase“ eingehalten, Kugelfräser 4 Bahnen, G-Code ≤ 0,017 mm.
  Echte Teile: Rückdeckel 11 zusätzliche schräge/gekrümmte Kanten, keine Verletzung; Kurbelgehäuse unverändert sauber.
  Gefundene Ursache unterwegs: An steigenden Kanten greift der runde Fräser bergauf neben dem Schnitt etwas tiefer (bis
  ca. 0,02 mm) – wird jetzt eingerechnet statt als Kollision gewertet.
  Grenzen: senkrechte Kanten gehen mit senkrechtem Fräser nicht; Rechenzeit ca. 5–10 s je Teil (Kantenzone + Prüfung);
  bei sehr feinen Netzen mit vielen Knicken kann sie steigen.

---

## 17.10.2026 – Bestandsaufnahme und Fasen-Werkzeug

### Stand vor dieser Sitzung (Analyse)
- 3- und 4-Achs-CAM für die Carvera Air, Electron + three.js, reines JavaScript, ca. 1 MB Code, über 30 Tests.
- 9 Bearbeitungen 3-Achs (Adaptiv, Tasche, Rest, Planen, Kontur, Parallel, Wasserlinie, Bohren, Gewinde), 6 für 4 Achsen,
  Rohling-Fenster, Simulation, Prüfung, Postprozessoren, Deutsch/Englisch, Hilfefenster.
- Rechenkern-Test (`npm run test:kern`) lief sauber durch (5,5 s).

### Neu: Fase (Kanten brechen)
- Knopf **Fase** in der Werkzeugleiste (Gruppe Schlichten), eigener Reiter „Fase“ mit Zeichnung an jeder Einstellung:
  Fasentiefe, Fasenwinkel (zur Wand), Winkel vom Fräser, Spitzenabstand, Durchgänge in der Tiefe, Rautiefe;
  Kanten (außen/innen, Abstand zu Wänden, kürzeste Fase); An-/Abfahren (Bogen/senkrecht, Radius, Überlappung, Gleichlauf).
- Rechenkern `src/core/chamfer.js`:
  - Kanten exakt am Dreiecksnetz (waagerechter Schnitt knapp unter jeder ebenen Fläche, Seite je Punkt geprüft).
  - Passender Fasenfräser = 1 Bahn; anderer Winkel / Kugel / Schaftfräser = mehrere Bahnen (Rautiefe eingehalten).
  - Jede Bahnposition wird exakt geprüft: Wand über der Kante, Boden unter der Fase, andere Kanten, Schaft, Rohmaterial,
    ausgesparter Bereich. Bei Kontakt endet die Fase vorher (mit „Abstand zu Wänden“). Boden zu nah → kleinerer Spitzenabstand.
  - „Ergebnis prüfen“: gewollte Fase zählt nicht als Verletzung (Fasen-Zugabe + Kegel-Auslauf an Stopp-Stellen).
- Test `tests/chamfer.js` (in `npm test`): alle Prüfungen bestanden (Fase 0,5 × 45° auf 0,002 mm genau, Stopp vor dem Turm,
  Turm unberührt, Kugelfräser 3 Bahnen mit Rautiefe 0,02, volles Rohteil → keine Fase, Bereich, G-Code nachsimuliert = gleich).
- `tests/ui-alle.cjs` legt jetzt auch eine Fase an (10 Operationsarten, Seite 1 + 2). Neuer Oberflächentest
  `tests/ui-chamfer.cjs` (Knopf, Reiter, Zeichnung an jeder Einstellung, Rechnen, Prüfung ohne Verletzung).
- Werkzeugleiste: Knopf „Fase“ machte sie bei 1440 px 41 px zu breit → Kompaktregel in `styles.css` (≤ 1500 px) enger.
- Echte Teile (Fasenfräser Ø6 90°, Fase 0,5, Teil als fertig angenommen):
  Kurbelgehäuse 14 Kanten / 0,6 m / 12× vor Wand gestoppt / keine Verletzung (8 s Rechenzeit);
  Rückdeckel 2 Kanten / keine Verletzung; Pleuel: liegt in der Datei senkrecht → nur kleine Absätze neben höheren Wänden,
  mit Ø6 alles gesperrt (richtig), mit Ø2 wird gefast.
- Unterwegs gefundene und behobene Fehler: Seite (Material/Luft) jetzt je Punkt bestimmt; bei Spitzenabstand 0 konnte die
  Prüfung „an der Kante“ und „über der Fläche“ nicht unterscheiden (neue Kernprüfung); Boden-Prüfung war mit Wandabstand
  zu streng; innen/außen über Erreichbarkeit von außen (stimmt auch bei überlappenden Körpern); An-/Abfahrbögen und
  Auslauf an Stopp-Stellen zählen in „Ergebnis prüfen“ nicht als Verletzung.

- Gesamttest `node tests/run-all.js --ohne-4achs`: **alle 28 Testgruppen bestanden**. 4-Achs-Tests nicht gelaufen
  (dort nichts geändert, dauern ca. 1 h).

### Offen / vielleicht nicht richtig
- **Git hat keinen einzigen Commit** – nichts lässt sich zurückholen. Empfehlung: ersten Stand committen.
  (Sicherung vor dieser Sitzung liegt nur im temporären Ordner der Sitzung.)
- Fase nur an Kanten **ebener Flächen** (waagerecht). Kanten an schrägen oder gekrümmten Oberseiten werden nicht gefast.
- Untere Kanten (Unterseite des Teils) brauchen Seite 2 (wenden) – dort funktioniert die Fase wie auf Seite 1.
- Bei Modellen aus überlappenden Körpern (z. B. STL aus mehreren Teilen) können an Ecken kurze Stücke fehlen; die Meldung
  „vor Wand gestoppt“ zählt dort auch solche Ecken mit.
- Netze ohne geschlossene Kante (z. B. das eingebaute Testteil „Lochplatte“: Oberseite aus Quadraten, die die
  Bohrungswand nicht berühren) haben keine echte Kante → dort keine Fase. Bei sauberen CAD-Exporten kein Problem.
- „Ergebnis prüfen“ erlaubt der Fase genau das, was ihre geprüften Fräserlagen im Kantenbereich abtragen. Ältere
  gespeicherte Projekte (vor dieser Sitzung) haben keine Fase – kein Problem; Fasen-Ergebnisse werden mitgespeichert.
- Rohmaterial-Prüfung arbeitet im Rechenraster: Aufmaß unter ca. 0,05 mm + Rasterzelle wird nicht gemeldet.
- Fase **nicht an der echten Maschine** erprobt. Vorschub/Drehzahl kommen aus dem Schnittwert-Rechner (Fasenfräser wird mit
  40 % des Durchmessers gerechnet) – an der Maschine prüfen.
- Die Fase ist nur für 3-Achs; in der 4-Achs-Einrichtung gibt es sie nicht.
- Übrig aus früheren Sitzungen: Schnittwerte 4-Achs an der Maschine erproben, V-Fräser 4-Achs ungeprüft, Kanalgrund an der
  Wurzel, durchgehende Helix für kleine Bohrungen (angeboten, nicht beauftragt), Geschwindigkeit (Parallelisieren/Rust:
  Empfehlung „erst parallelisieren, dann nur Engstellen in Rust“, noch nicht entschieden).

### Unterkante als Tiefe ab Oberkante (18.10.2026, übernommen)
Reiter „Höhen“, Unterkante: neu „Tiefe ab Rohteil oben“ und „Tiefe ab Modell oben“ mit Feld „Tiefe“ (mm, `bottomDepth`).
Rechnung zentral in `heights()` (ops.js), gilt damit für alle Operationen. Beim Umschalten wird die Tiefe aus der bisherigen
Unterkante vorbelegt. Tiefe wird wie „Wert“ nicht projektübergreifend gemerkt. Test: tests/unterkante.js.

### Adaptiv: Bohrungen ignorieren (18.10.2026, übernommen)
Reiter „Bereich“, Gruppe „Bohrungen“ (Adaptiv und Restmaterial): Haken „Bohrungen ignorieren“ und „bis Ø“ (`ignoreHoles`,
`holeDia`, Standard 10 mm). Rundum geschlossene Vertiefungen bis Ø werden in Hc/Hk aufgefüllt (`holeFilledCtx` in ops.js,
eigener Zwischenspeicher je Ø), der Fräser fährt darüber. Das Auffüllen ist jetzt eine gemeinsame Funktion
`fillClosedHoles` in grid.js, die auch die Aufnahme nutzt (vorher eigener Code in nest.js). Test: tests/bohrungen.js.

### Schlichten: Wand am Fuß 0,2 mm zu weit weg (18.10.2026)
Prüfstück Test_Körper: Würfel 23 mm gemessen 23,4. Ursache im Programm: Auf Bodenhöhe galt der Boden als Wand, wenn die
Bodenhöhe durch Rundung minimal unter dem Raster lag (9,999999999999996 statt 10). Die Wandbahn lief dann am äußeren
Rand, am Würfel blieb nur der erste Bodenring (Wandaufmaß + 0,1 mm Abstand) → 13,275 statt 13,0875 je Seite.
Korrektur: Konturen bei z + 0,001 (finish.js exactLoops, Wasserlinie ops.js, Kontur ops2.js). Jetzt 13,088.
Test: tests/bodenwand.js (Boden außen 1e-6 tiefer, alter Stand 13,475).

### Würfel noch 0,1 mm zu groß → Leerdurchgang Wände (18.10.2026)
Nachgerechnet: Bahn und G-Code liegen jetzt exakt (13,088 je Seite = 23,00 mm). Rest kommt vom Abdrängen des Ø3,175-
Fräsers: Mit Zustelltiefe Wände 8 mm bekommt die 5 mm hohe Würfelwand nur einen Wandgang (Z 10), der Zylinder zwei
(Z 7 und 3, der zweite wirkt oben als Leerdurchgang). Neu: Schlichten → „Leerdurchgang Wände“ (`finishSpring`), jede
Wandbahn zweimal (geschlossene Schleifen ohne Absetzen). Test in tests/bodenwand.js.

### Fase: Kanten im Bild wählen, Oberkante als Tiefe (25.10.2026, nach Nutzerwunsch „bestimmte Linien anklicken“, „nur unterhalb 10 mm“, „manueller Modus“, „nicht nur STEP“)
- Kantensuche aus `opChamfer` herausgelöst: `findEdges` (chamfer.js) liefert Stücke für die Bahn und mit `listing` die
  Liste aller fasbaren Kanten (`chamferEdgeList`, Rechner-Befehl `chamferEdges`). Linienzüge werden an Ecken (Knick über
  40°) geteilt (`splitEdges`); Wahl = Punkt auf der Kante (`op.edgePick` dazu/gewählt, `op.edgeSkip` abgewählt,
  Treffer ≤ 0,15 mm, `onEdge`). Damit gleich für STEP/STL/OBJ und stabil beim Neurechnen. `op.edgeMode` 'auto'/'manual'.
- Ausschluss auf Abschnittsebene (nicht Punktebene), damit eine abgewählte Kante zwischen zwei gewählten nicht mitläuft.
  Ebenen außerhalb des Höhenbereichs werden nur gesucht, wenn Kanten gewählt sind oder die Liste gebraucht wird.
- Anzeige: viewer `setEdgeView` mit dicken Linien (LineSegments2, polygonOffset zur Kamera, sonst halb verdeckt =
  gestrichelt), Treffer im Bildschirm (≤ 10 px) mit Verdeckungsprüfung per Strahl. Modus `edges` in setMode.
- Reiter „Fase“, Gruppe „Kanten wählen“: Automatisch/Manuell, Zähler, Knopf, „Auswahl löschen“. Außen-/Innenkanten und
  „Welche Kanten“ nur bei automatisch.
- Oberkante: neu „Tiefe ab Rohteil/Modell oben“ + `topDepth` in `heights()` (alle Operationen); bei der Fase in der
  einfachen Ansicht sichtbar (`adv` darf jetzt eine Funktion sein).
- Echtes Teil (Kurbelgehäuse, OBJ, Kopie): 34 Kanten in 0,3 s; mit Oberkante −10 mm 16 von 34.
- Tests: tests/chamfer.js Teil 6 (Liste, manuell, abwählen, Tiefe Oberkante, dazugewählt über dem Bereich),
  tests/ui-chamfer.cjs (Knopf, Klick schaltet um, manuell, Fertig, Rechnung genau eine Kante).

### Bohrungen im Bild wählen (25.10.2026, nach Nutzerwunsch „für die Bohrungen ähnliche Auswahl“)
- Reiter „Bohrungen“ (Bohren, Gewinde): „◉ Bohrungen anklicken“ startet `startHolePick` (Modus `holeview`): alle
  erkannten Bohrungen (Bohren: nur innen) als Ring an zmax über `viewer.setEdgeView`, gold = in `selectedHoles(op)`.
  Klick auf Ring (`onEdge`) oder Wand (`onFace`, Rückfall in viewer: kein Ring in 10 px → Fläche) schaltet `op.holes` um.
  Der alte Flächen-Modus `holes` in beginPick ist entfernt. Test: tests/ui-ops.cjs (3 Ringe, Klick hin und zurück).


### ERLEDIGT: Crash beim separaten Schlichten (gemeldet 25.10.2026)
Ursache (Nutzer, 26.10.): im Programm falscher Fräser eingestellt (T2 Ø3,175 statt 6 mm) – kein CAM-Fehler.
Nutzer wörtlich: „ich wollte nach dem schruppen mit seperaten g-code schlichten und es gab ein crash ich verstehe aber
nicht warum, gleicher 6mm fräser gleicher nullpunkt, teil wurde nicht ausgespannt … ich habe die crash stelle rot
markiert +- ich habe nur im grunde den haken von schruppen weggemacht und noch ein paar einstellungen und aufmas von
0.05 auf 0.00 verändert. aber im cam sieht alles sauber aus und in der simulation auch, seltsam, kannst du vielleicht
den fehler finden.“
- Teil: Zweitakter_12ccm-08a_Kurbelgehäuse, 80×80×61, Op 1 „Adaptives Ausräumen“ (T16), Schruppen aus, Schlichten an,
  Ausgangszustand „automatisch“, Aufmaß vom Schruppen 0,1/0,1, Schlichtfräser-Feld zeigt „T2 Schaftfräser Ø3,175“
  (Nutzer sagt aber: gleicher 6-mm-Fräser!), Zustellung Wände 5, Leerdurchgang an, Bahnabstand Böden 1,54.
- Crash-Stelle: rechts unten am runden Kurbelraum-Rand, Übergang zur Tasche (siehe Bilder).
- Bilder: offen/crash-schlichten-2026-10-25/einstellungen.png, crash-stelle-rot.png
- Erste Verdachtspunkte prüfen (noch NICHT untersucht): Werkzeugwechsel/Längenmaß T16↔T2 im G-Code, Eintauchen/Rampe
  ohne Schruppen (Ausgangszustand = Rohteil statt geschruppt?), Leerdurchgang/Verbindungen in voller Tiefe, Aufmaß 0.

### Operationen ziehen (26.10.2026, Nutzerwunsch)
- Im Baum lässt sich eine Operationszeile mit der Maus hoch/runter ziehen (`opDragStart` in app.js, ab 5 px Weg,
  blaue Linie `.dropline` = Zielplatz, `moveOpTo(op, j)`; Klick nach dem Loslassen wird geschluckt). Auge-Symbol
  startet kein Ziehen. ▲/▼ und Rechtsklick „Nach oben/unten“ bleiben. Rückgängig mit Strg+Z.
- Test: tests/ui-ops.cjs (Op 1 → Platz 3, Linie sichtbar/weg, zurück).
