# Prüfwerkzeuge

> **Für Menschen.** Hier steht, wie Frezari sich selbst prüft und wie du das selbst ausführst.
> KI-Agenten finden ihre Regeln in [AGENTS.md](../AGENTS.md).

Fräsbahnen dürfen das Bauteil nicht verletzen und nie im Eilgang ins Material fahren. Deshalb rechnet Frezari zu
jeder Funktion echte Teile durch und prüft das Ergebnis mit einer unabhängigen Materialabtrag-Simulation. Der G-Code
wird zurückgelesen und noch einmal nachsimuliert. Die Oberfläche wird in einem unsichtbaren Fenster wie von Hand bedient.

## Die wichtigsten Befehle

| Was | Befehl | Dauer |
|---|---|---|
| Alles prüfen | `npm test` | 40–60 min |
| Nur, was eine Änderung betrifft | `npm run test:schnell` | meist wenige Minuten |
| Anzeigen, was `test:schnell` laufen ließe | `npm run test:liste` | sofort |
| Nur Gruppen mit einem Namensteil | `node --expose-internals tests/run-all.js --nur=Fase` | |
| Ohne 4-Achs-Tests | `node --expose-internals tests/run-all.js --ohne-4achs` | spart ~45 min |
| Ohne Oberflächentests | `node --expose-internals tests/run-all.js --nur-kern` | |
| Nur der Rechenkern-Gesamtablauf | `npm run test:kern` | ~1 min |

Jede Zeile der Ausgabe beginnt mit `OK` oder `FEHLER`. Am Ende steht `Alle Tests bestanden.` oder die Zahl der
Gruppen mit Fehlern. Bilder aus den Tests landen in einem Ordner `frezari-test-…` im Temp-Verzeichnis, der Pfad steht
am Ende der Ausgabe.

Die Oberflächentests brauchen eine grafische Sitzung. Unter Linux ohne Bildschirm setzt du `xvfb-run -a` davor.

## Werkzeuge für eigene Teile und Dateien

| Werkzeug | Aufruf | Was es tut |
|---|---|---|
| **NC-Prüfer** | `node tests/nc-check.mjs teil.cnc [Breite Tiefe Höhe]` | prüft eine fertige NC-Datei: lesbar, keine ungültigen Zahlen, Spindel an beim Schneiden, Drehzahl, Vorschub bei jedem G1, Arbeitsbereich, Werkzeugwechsel, Programmende |
| **Eigenes Bauteil komplett** | `FW_MODEL=/pfad/teil.stl FW_TEST=tests/ui-realteil.cjs npx electron .` | lädt dein Modell, legt Adaptiv, Rest, Wasserlinie, Parallel und Bohren an, rechnet, prüft und schreibt eine NC-Datei für die Carvera Air |
| **Restbearbeitung messen** | `FW_MODEL=/pfad/teil.stl FW_BIG=8 FW_SMALL=4,2 FW_TEST=tests/ui-rest.cjs npx electron .` | großer Fräser, dann Rest mit kleineren: Zeit, Leerschnitt, Restmaterial |
| **Rückgängig-Lücken** | `FW_HISTAUDIT=/tmp/hist.txt` zu einem Oberflächentest | meldet jede Änderung, die nicht mit Strg+Z rückgängig zu machen wäre |
| **Ohne Rust-Kern** | `FW_NOKERN=1` | rechnet alles in JavaScript (zum Vergleich) |

## So wählt `test:schnell` aus

Nach jeder bestandenen Gruppe merkt sich `tests/auswahl.js`, was sie benutzt hat. Die Liste liegt in
`node_modules/.cache/frezari-tests/stand.json`.

- **Rechenkern-Tests:** welche Funktionen in `src/` wirklich liefen (`tests/abdeckung-hook.mjs` misst das, mit je
  einem Fingerabdruck pro Funktion ohne Kommentare). Ändert sich nur ein Kommentar, läuft nichts.
- **Oberflächentests:** ganze Dateien (`electron/`, `index.html`, `src/ui`, `src/worker`).
- Eine fehlgeschlagene Gruppe läuft beim nächsten Mal wieder. Vor dem Veröffentlichen trotzdem `npm test`.

## Alle Testgruppen

<details>
<summary><b>Rechenkern</b> (Node, ohne Oberfläche)</summary>

| Datei | Prüft |
|---|---|
| `kern.js` | Rechenkern in Rust (WebAssembly) und Rechner-Pool: gleiche Ergebnisse wie JavaScript bzw. der Reihe nach |
| `autoplan.js` | Automatisch planen (Prüfteil, Lochplatte, Kuppel) |
| `pipeline.js` | Gesamtablauf |
| `tooltypes.js` | alle Fräsertypen + Planen |
| `levels.js` | Zustelltiefe strikt + Ebenen übernehmen |
| `newops.js` | Bohren, Gewinde, Kontur, Tasche |
| `kontur-form.js` | Kontur entlang gezeichneter Form |
| `kontur-kante.js` | Kontur ab angeklickter Kante (Bohrung, Linie, Ecke, Tiefe je Kante) |
| `schlicht-steil.js` | Schlichten ohne Rundungen und Schrägen (nur senkrechte Wände, ebene Böden) |
| `snapgeo.js` | Fangpunkte (Kreis, Bogen, gerundete Ecke, alle Seiten, Formkanten, Schnittpunkt zweier Kanten) |
| `measure.js` | Messen zwischen Punkt, Kante und Fläche (Abstand, Winkel, Rand zu Rand) |
| `rohteil-gedreht.js` | gedrehtes Rohteil, Planen nur über Material |
| `einfach.js` | einfache Strategien praxisnah (Planen, Kontur, Tasche, Wasserlinie, Parallel) |
| `stuetzen.js` | Stützbolzen (Propeller, automatisch, nicht gefräst) |
| `optimierung.js` | Wege und Belastung (Helix-Bohrung, Reihenfolge, Luftschnitte, Anfahren, Schlichtmuster) |
| `schlicht-bohrung.js` | Schlichten tiefe Bohrung, Leerdurchgang Wände/Böden |
| `load.js` | gleichmäßige Last (keine doppelte Schnitttiefe) |
| `load3.js` | 3-Achs gleichmäßige Belastung (Abtragsrate nie über Einstellung) |
| `sides.js` | außen/innen getrennt |
| `slot.js` | enge Nut am Stück (Vollnut) |
| `glatt.js` | glatte Bahnen und Flächen (Bögen, exakte Wandlage, Aufnahme) |
| `unterkante.js` | Unterkante als Tiefe ab Oberkante |
| `bohrungen.js` | Adaptiv ignoriert Bohrungen bis Ø |
| `durchgang.js` | Durchgangsbohrung oder Sackloch (Netz unter dem Grund) |
| `pruefrunde.js` | Prüfrunde (Tasche über dem Modell, Bodenringe Torus, A-Eilgänge) |
| `bodenwand.js` | Schlicht-Wandbahn am Fuß einer Wand genau an der Wand |
| `pencil.js` | Ecken nachfahren (Pencil) genau in Kehle und Taschenecke |
| `sketch.js` | 2D-Zeichnungen (SVG/DXF lesen, Teil hochziehen, Text-Umriss) |
| `engrave.js` | Gravieren (Linie, V-Carve, Ausräumen) und Laser mit G-Code |
| `finish.js` | Schlichten (exakt am Modell) |
| `seitentiefe.js` | Tiefe je Seite begrenzen (innen/außen) |
| `restrinne.js` | Restmaterial an schräger Rinne (Hinweis), Schlicht-Rampe ohne Eilgang ins Material |
| `staydown.js` | Adaptiv unten bleiben statt abheben |
| `leerfahrt.js` | Leerfahrten im Adaptiv (Verbindung, dünne Reste, Leerdurchgang) |
| `einfahren.js` | Einfahren ins Material (Kontur-Rampe offener Stücke, Bogen nie ins Modell, Tasche, Schicht über dem Modell, Einfahren mit Vorschub) |
| `rest-axial.js` | Restmaterial auch axial (feine Zustellung an Schrägen, Bodenaufmaß) |
| `rest-nur-rest.js` | Restmaterial nur echter Rest: Schriftzug im Rechteck, keine leeren Stücke, Bodenaufmaß der vorigen Operation kein Rest, derselbe Fräser = leer, Hinweis bei „Bohrungen ignorieren“ |
| `rest-taschenecken.js` | Rechteckige Tasche mit Bereich: Rest Ecke für Ecke (Randstreifen und Krümel kein eigenes Stück), Schlicht-Rampe beginnt über dem Kernmaterial statt an der Oberkante des Wandaufmaßes |
| `adaptiv-kleine-tasche.js` | Kleine geschlossene Tasche, Ø1 mit 0,1 mm Umschlingung auf 0,16-mm-Raster: je Ebene genau eine Helix, Tasche geräumt, nie ins Modell |
| `schlichten-taschenwand.js` | Nachbau test.fwk: jede Taschenwand auf jeder Schlichthöhe durchgehend, kein Wandaufmaß-Streifen (lange gerade Wandbahn fiel wegen einer Prüfstelle in der Innenecke ganz weg) |
| `schlicht-mass.js` | Parallel und Wasserlinie maßhaltig, schnell nur frei von Flächen |
| `region.js` | Bereich bearbeiten / nicht bearbeiten (alle Fräsarten) |
| `lift.js` | Abhebehöhe begrenzen (alle Fräsarten) |
| `chamfer.js` | Fase (Kanten finden, Stopp vor Wänden, Kugelfräser, Rohmaterial, Bereich, G-Code) |
| `backlash.js` | Postprozessor: Umkehrspiel-Ausgleich (Maschine mit Spiel simuliert) |
| `usb.js` | USB-Stick: erkennen und auswerfen (Linux, Windows, macOS, vorgetäuscht) |
| `posts.js` | Postprozessoren: alle Steuerungen (Bahn zurückgelesen, Heidenhain-Klartext, Dezimalpunkt, Drehzahl, G54 … G59) |
| `chamfer3d.js` | Fase an schrägen und gekrümmten Kanten (Keil, schräger Zylinder, Kugelfräser, G-Code) |
| `parallel-reihenfolge.js` | Parallel-Schlichten – Bahnfolge nur neben schon gefrästen Bahnen (Halbkugel mit Bohrung) |
| `setups.js` | Aufspannungen in beliebiger Lage (Ausgangs-Rohteil aus den vorherigen) |
| `nest.js` | Negativ-Aufnahme (Tasche, Spiel, Freistiche, Opferblock, Adaptiv) |
| `texts.js` | Texte: Erklärungen, Zeichnungen, Übersetzung vollständig |
| `blank.js` | Rohling fräsen (Rechteck, Vieleck, Zylinder, Tasche, Stege, Nullpunkt) |
| `rotary.js` | 4-Achs (Impeller: Schruppen 3+1, Umfang, Flanken, Abstechen, G-Code) |
| `flank4.js` | 4-Achs Flanken (Propeller ganze Blattfläche, glatt, Impeller, Operation) |
| `flankloop.js` | 4-Achs Flanken Umlauf ganz herum (Ring für Ring, Spirale) |
| `turbo.js` | 4-Achs am Verdichterrad (3+1 ohne Fehlalarm, Flanken ohne Bohrung) |
| `rotload.js` | 4-Achs gleichmäßige Belastung (Abtragsrate nie über Einstellung) |
| `rot31schlicht.js` | Schruppen 3+1 mit Schlichten (Kolben-Bohrung Ø6 maßhaltig, Aufmaß, nur Schlichten) |
| `rotgewinde.js` | 4-Achs Gewinde (Profile, Fräser passend/unpassend, Durchgänge, Schraubenlinie, Bund, Futter, Mutter) |
| `rotbohren.js` | 4-Achs Bohren/Helix quer zur Achse (suchen, Tiefe, beide Seiten, von Hand) und Bereich am Modell |
| `rotlage.js` | 4-Achs Lage auf der Drehachse (Achse aus Fläche, Mitte, außermittig, Drehung um die Achse) |
| `haltesteg.js` | 4-Achs Haltesteg (links/rechts, Teil hält, andere Seite bis 0) |
| `rotadaptive.js` | 4-Achs Adaptiv (Impeller, Verdichterrad: sicher, schneller als simultan) |
| `radpar.js` | 4-Achs-Rohteilkarte auf allen Kernen (bitgenau wie der Reihe nach, 1 und 3 Hilfs-Worker) |
| `radsim.js` | 4-Achs-Simulation zeigt, was gefräst wurde (alle Operationen gegen Nachrechnung jeder Fräserstellung, Bild-Abschnitte) |

</details>

<details>
<summary><b>Oberfläche</b> (unsichtbares Electron-Fenster)</summary>

| Datei | Prüft |
|---|---|
| `ui-smoke.cjs` | Rauchtest |
| `ui-auto.cjs` | Automatisch planen |
| `ui-knoepfe.cjs` | jeder Knopf, jede Bearbeitung, alle Reiter, NC für jede Maschine |
| `ui-kern.cjs` | Rechenkern Rust und alle Prozessorkerne (Pool, Simulation) |
| `ui-finish.cjs` | Schlichten mit eigenem Fräser |
| `ui-memory.cjs` | Einstellungen merken, Simulations-Auflösung |
| `ui-help.cjs` | Hilfefenster überall, Schruppen/Schlichten getrennt |
| `ui-sides.cjs` | Nullpunkt und Seite 2 (gewendet) |
| `ui-alle.cjs` | Sicherheit aller Fräsfunktionen (Seite 1 + 2, G-Code nachsimuliert) |
| `ui-nowebgl.cjs` | Rechner ohne WebGL (`FW_TEST_NOWEBGL=1`): klare Meldung statt leerem Fenster, „Fehler melden“ öffnet das Meldefenster, Update-Suche läuft trotzdem |
| `ui-collada.cjs` | Collada (.dae) importieren: SketchUp-artig (Zoll, Z oben, Bauteile mit Matrix, gespiegelt, zweiseitige Flächen, Textur wird nicht geladen), Blender-artig (Meter, Y oben), Fehlermeldungen; echtes Prüfteil aus FreeCAD (`data/pruefteil-freecad.py`) als STL, FreeCAD-Collada und Zoll-Collada: gleiche Maße, gleiches Volumen, gleiche Fräsbahn, keine Bauteilverletzung |
| `ui-ersetzen.cjs` | Modell ersetzen (Operationen, Rohteil, Nullpunkt bleiben) |
| `ui-rohteilpunkt.cjs` | Nullpunkt am Rohteil antippen (Ecke, Kanten-/Flächenmitte, Kreismitte, frei) |
| `ui-pick-seiten.cjs` | Nullpunkt antippen von allen Seiten (unten, Seitenbohrung, Ecke, Kantenmitte, Kante) |
| `ui-messen.cjs` | Messen (Modell vor Rohteil, Einrasten, Bohrungsboden, Flächen), Höhen-Ebenen, Meldungen |
| `ui-halt.cjs` | Modifikationen M1, M2 (Flächen verlängern, Länge, aufbauend, Körper je Bearbeitung, Prüfung, Speichern) |
| `ui-aufspannungen.cjs` | Aufspannungen in beliebiger Lage (Seite nach oben, weiterdrehen, Fläche nach oben, Rohteil aus den vorherigen) |
| `ui-veraltet.cjs` | Einrichtung ändern → Operationen veraltet (Rohteil, Werkstoff, Modell; Nullpunkt nicht) |
| `ui-pick.cjs` | Nullpunkt antippen (Kreismitte an Rand, Wand, Bohrung; Schnittpunkt zweier Kanten) |
| `ui-backlash.cjs` | Umkehrspiel im NC-Fenster |
| `ui-fehler-melden.cjs` | Fehler melden (GitHub-Formular vorausgefüllt, ohne Ordnerpfade) und Abschottung: Sandbox, CSP, Links, Navigation, Dateizugriff (mit `FW_TEST_STRICT=1`) |
| `ui-update.cjs` | Nach neuen Versionen suchen: automatisch beim Start (ohne Frage), Zeitgeber alle 3 h, Schalter, Hinweis mit Versionshinweisen (nur Text), Herunterladen öffnet nur das Paket aus dem Release, überspringen, einmal am Tag, keine Verbindung (Quelle `FW_UPDATE_FEED`, Paket gespielt mit `FW_TEST_PACKAGED`) |
| `paket-update.cjs` | Nur am **fertigen Paket** (über `tools/paket/pruefen.mjs`, auf GitHub im Ablauf „Release“ auf echtem Windows, macOS und Linux): erkennt sich als Paket, sucht beim Start von selbst über die echte GitHub-API, meldet die neueste Version mit dem Paket für genau dieses System, Download erreichbar. Nicht Teil von `npm test`. |
| `ui-helix.cjs` | Helix-Bohrung und Einrichteblatt |
| `ui-gravur.cjs` | 2D-Import, Gravieren, Laser, Werkzeugleiste passt |
| `ui-nest.cjs` | Negativ-Aufnahme (anlegen, Adaptiv, Wechsel, Speichern/Laden) |
| `ui-nest-nullpunkt.cjs` | Nullpunkt der Negativ-Aufnahme für Aufspannung 2 (Lage in der Tasche, ein/aus, falsch gewendet, Laden) |
| `ui-nest-mehrfach.cjs` | Mehrere Teile mit Negativ-Aufnahme: Taschen im Raster, Teil 2 mit Auswahl, jedes Teil auf seinem Taschenboden, NC je Tasche |
| `ui-skalieren.cjs` | Modell skalieren: X, Y, Z einzeln oder alle gleich, Achsen im Bild auch bei gedrehtem Modell, Laden, Rückgängig, Prüfung |
| `ui-presets.cjs` | Schnittwert-Presets (Holz, Aluminium, Stahl; Werte je Fräser, Wechsel, Speichern) |
| `ui-pathvis.cjs` | ausgeblendeter Werkzeugweg, glattes Simulationsbild |
| `ui-kontur-kante.cjs` | Kontur ab Kante (Kanten anklicken, Tiefe je Kante, Ebenen, Prüfung, Laden) |
| `ui-chamfer.cjs` | Fase (Werkzeugleiste, Reiter, Zeichnungen, Prüfung) |
| `ui-area.cjs` | Bereich bearbeiten / nicht bearbeiten, Abhebehöhe |
| `ui-close.cjs` | Schließen mit Speichern |
| `ui-usb.cjs` | USB-Stick auswerfen (Fenster rechts unten, vorgetäuschter Stick) |
| `ui-nav.cjs` | Navigation (Tinkercad) |
| `ui-features.cjs` | Funktionen |
| `ui-ops.cjs` | Bohren, Gewinde, Kontur, Tasche |
| `ui-bedienung.cjs` | Bedienung (Rechtsklick, Tasten, Leisten, Drehen) |
| `ui-tour.cjs` | Rundgang beim ersten Start (Bereiche gerahmt, Rest abgedunkelt, Tasten, kleines Fenster, Hilfe) |
| `ui-verlauf.cjs` | Rückgängig/Wiederholen überall (Strg+Z/Y, 60 Schritte, Aufspannungen, Aufnahme, 4-Achs, Modell) |
| `ui-rohling3d.cjs` | Rohling fräsen – 3D-Ansicht (drehen, zoomen, aktualisieren) |
| `ui-formen.cjs` | Bereichsformen ändern (Ecken, Radius, Polygon-Punkte, Maße) und Rohteil je Aufspannung |
| `ui-kopien.cjs` | Mehrere gleiche Teile (Kopien im Raster, NC alle Teile) |
| `ui-kopien-modell.cjs` | Mehrere Teile in einem Rohteil: nur das Modell kopiert, Pfeile ziehen, gleichmäßig verteilen, Rohteil füllen, Bahnen und Prüfung über alle Teile |
| `ui-einklappen.cjs` | Einrichtung – Abschnitte zum Aufklappen |
| `ui-lang.cjs` | Englisch |
| `ui-rotgewinde.cjs` | 4-Achs Gewinde (Knopf, Einstellungen, Übersicht, Berechnung, G-Code, Englisch) |
| `ui-rotbohren.cjs` | 4-Achs Bohren/Helix und Bereich (Suchen, Anklicken, von Hand, Kanten, G-Code, Englisch) |
| `ui-rotlage.cjs` | 4-Achs-Einrichtung (Achse an Fläche, Fläche nach oben, außermittig, X0 am Teil, Maßstab, Englisch) |
| `ui-rotary.cjs` | 4-Achs (Einrichtung, Operationen, Prüfung, Simulation, NC, Speichern) |

</details>

Einige 4-Achs-Tests benutzen zusätzlich Modelle, die nicht im Projekt liegen (Propeller, Verdichterrad, siehe
`FW_PROP`, `FW_TURBO`). Fehlen sie, werden diese Teile übersprungen und das steht in der Ausgabe.

## Einen Oberflächentest selbst starten

```sh
node --check tests/ui-smoke.cjs
FW_NOASK=1 FW_OUT=/tmp/frezari-ui FW_TEST_USERDATA=/tmp/frezari-ui/profil FW_TEST=tests/ui-smoke.cjs npx electron .
```

`FW_OUT` ist der Ordner für die Bilder, `FW_TEST_USERDATA` ein eigenes Testprofil, damit deine Einstellungen unberührt
bleiben. `FW_NOASK` unterdrückt die Frage „Speichern?“ beim Schließen.
