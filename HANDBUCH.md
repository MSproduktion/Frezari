# Frezari – 3- und 4-Achs-CAM

(früher „Frezara“, „SimpleD-CAM“, „OpenCam“ und „Fräswerk“; der Datenordner heißt jetzt `Frezari`, z. B. `~/.config/Frezari` – der alte Ordner `Frezara`, `SimpleD-CAM`, `OpenCam` bzw. `Fräswerk` wird beim ersten Start übernommen; Projektdateien `.fwk` bleiben gleich)

Frezari erzeugt Fräsprogramme (G-Code) für 3-Achs-Fräsen und für Fräsen mit Drehachse (4. Achse). Läuft auf **Linux, Windows und macOS**.
Voreingestellt für die **Makera Carvera Air**, weitere Maschinen über Postprozessoren.

## Starten

* **Linux / macOS:** `Frezari starten.sh` doppelklicken (oder im Terminal `./"Frezari starten.sh"`).
* **Windows:** `Frezari starten.bat` doppelklicken.

Beim ersten Start werden die Pakete einmalig aus dem Internet geladen. Voraussetzung: [Node.js](https://nodejs.org) (Version 20 oder neuer).

**Ganz am Anfang** (erster Start nach der Installation) fragt Frezari nach der Sprache: **Deutsch** oder **English**, vorgewählt
ist die Sprache des Systems (← → wechseln, Enter wählt). Danach zeigt ein kurzer Rundgang in dieser Sprache, welcher
Bereich wofür ist. Später änderbar unter Einstellungen → Allgemein; den Rundgang gibt es wieder unter Hilfe → „Rundgang starten“.

**Geführte Einstellung** (Lernen beim Benutzen): Legst du eine Strategie zum ersten Mal an, führt eine kleine Karte durch die
wenigen Einstellungen, die man wirklich prüfen muss (Fräser, Schnittwerte – „Empfohlen übernehmen“ –, Bereich, Tiefe,
Zustellung, Aufmaß …, je Strategie 3–7 Schritte). Die gefragte Einstellung bleibt hell und gerahmt, der Rest wird leicht
dunkler; gesperrt wird nichts. Liegt sie in einem anderen Reiter, wechselt die Karte dorthin. Ist man eine Strategie einmal
bis „Jetzt berechnen“ durchgegangen, startet ihre Führung nicht mehr von selbst – jederzeit wieder über **„Geführt“** oben
im Einstellungsbereich. Ganz abschalten: Haken auf der Karte oder Einstellungen → Allgemein.

Installationspakete bauen (optional): `npm run dist:linux` (AppImage), `npm run dist:win` (Installer, unter Windows bauen), `npm run dist:mac` (DMG, unter macOS bauen).

## Ablauf in 6 Schritten

1. **Importieren** – STEP/STP, STL, OBJ, IGES oder DAE (Collada, z. B. aus SketchUp). Mit „Ausrichtung drehen“ die zu fräsende Seite nach oben legen. Falsche Datei erwischt? In der Einrichtung neben dem Dateinamen „Ersetzen …“: Rohteil, Nullpunkt, Maschine und alle Operationen bleiben, nur gewählte Modellflächen musst du neu wählen.
2. **Rohteil** – Aufmaß oder feste Größe (auch Rundmaterial), **Nullpunkt** wählen (Carvera: meist *Rohteil oben – vorne links*;
   auch Kantenmitte, Mitte, Unterseite, Abstand von der Kante oder ein Punkt am Modell, z. B. Bohrungsmitte).
3. **Werkzeuge** – Fräser-Bibliothek: „+ Neuer Fräser“, Typ anklicken, Durchmesser eintragen. 13 Fräsertypen:
   Schaftfräser, Kugelfräser, Torusfräser, Fasenfräser, V-Gravierstichel, konischer Kugelfräser, konischer Schaftfräser,
   Planfräser, Bohrer, NC-Anbohrer, Einschneider (O-Nut), Schruppfräser (Maiskolben), Gewindefräser.
   „Vorschlagen“ berechnet Drehzahl und Vorschub aus Werkstoff und Fräser. Eigene Werte je Werkstoff speichert man in
   **Schnittwert-Presets** (z. B. 1 Holz, 2 Aluminium, 3 Stahl), siehe „Fräser-Bibliothek“.
   „Schnittgeschwindigkeit“ (Vc, m/min) steht unter der Drehzahl: Vc eintippen rechnet die Drehzahl für den gewählten Fräser aus (Vc = π × Ø × n ÷ 1000); Vc selbst wird nicht gespeichert.
   Darunter stehen immer alle Vorschübe: Schnitt, **Helix-/Rampenvorschub** (Eintauchen auf der Spirale), Eintauchen (senkrecht) und Verbindung.
4. **Adaptiv** (Schruppen) anlegen → Werte einstellen → **Anwenden**. Die Bahnen erscheinen schon während der Berechnung.
5. **Restmaterial** mit kleinerem Fräser: fräst nur, was der große Fräser stehen ließ (z. B. Innenecken).
   Danach **Parallel** und/oder **Wasserlinie** zum Schlichten.
6. **Simulation**, **Prüfen**, dann **NC-Code** → *Makera Carvera Air* → `.cnc` speichern und im Carvera Controller öffnen.
   Sind Operationen noch nicht (oder nicht mehr aktuell) berechnet, rechnet der Knopf **NC-Code** sie zuerst und öffnet
   das Fenster danach.

## Automatisch planen

**Wo:** In der Operationsliste „Auto“ (oder bei leerer Liste „Automatisch planen …“). Frezari schlägt aus Modell,
Rohteil, Bohrungen und Fräserbibliothek eine bewährte Folge vor und begründet jeden Schritt:

- **Planen:** nur wenn die Oberseite eben ist und höchstens 3 mm darüber stehen.
- **Adaptiv:** Schruppen mit dem größten passenden Schaftfräser (etwa ⅓ der kleineren Teilseite, höchstens 12 mm,
  reicht tief genug). Wände und Böden werden gleich auf Fertigmaß geschlichtet.
- **Rest:** Ecken und enge Stellen mit einem Schaftfräser von höchstens gut der halben Größe.
- **Gewölbte Teile** (mehr als 20 % schräge Flächen): Kugelfräser mit „Wasserlinie + flache Bereiche“, also steil
  und flach in einem Gang.
- **Bohrungen:** passender Bohrer, sonst Helix. Das Adaptiv lässt diese Bohrungen aus.

Die Oberfläche lässt sich auf „Schnell / Normal / Fein“ stellen; „Fein“ fährt zusätzlich die Kehlen nach.
„Anlegen und rechnen“ legt alles an und rechnet. Schritte ohne Arbeit (z. B. Rest, wenn nichts übrig ist) fallen
danach weg. Jede Operation lässt sich danach wie gewohnt ändern. Kern `src/core/autoplan.js`, Tests
`tests/autoplan.js` (Prüfteil, Lochplatte, Kuppel: Teil unverletzt, Rest ≤ 2,3 %) und `tests/ui-auto.cjs`.

## Bearbeitungen

| Gruppe | Bearbeitung | Wofür |
|---|---|---|
| Schruppen | Adaptiv | gleichmäßige Last, schnelles Ausräumen |
| | 3D-Tasche | klassisches Ausräumen in Ringen von innen nach außen; Runden, deren Material schon weg ist, entfallen |
| | Rest | nur was ein größerer Fräser stehen ließ |
| Schlichten | Planen | Rohteiloberseite plan |
| | Fase | Kanten brechen, stoppt vor Wänden |
| | Kontur | Außen-/Innenkontur, Ausschneiden mit Haltestegen, ab angeklickter Kante (Bohrung, Linie, Bogen) |
| | Parallel / Wasserlinie | flache / steile Flächen |
| | Ecken (Pencil) | eine Bahn genau in jeder Innenkante und Kehle (Kugelfräser nach dem Schlichten); wo der Schaft das Rohteil berühren würde (Schneide kürzer als Wand + Aufmaß), fehlt die Bahn mit Hinweis |
| 2D | Gravieren | Text oder DXF/SVG: auf der Linie, V-Carve (Tiefe nach Breite) oder ausräumen; folgt der Oberfläche |
| | Laser | Carvera-Lasermodul: Linien brennen/schneiden oder Flächen füllen (M321 … M322, Leistung als S) |
| Bohren | Bohren | Bohrungen anklicken; einfach, Tieflochbohren, Spanbruch, Verweilzeit; Anbohren/Vorbohren (Kegel mit Fasen-/V-Fräser) |
| | Helix | Bohrung fräsen: kleinerer Schaftfräser auf einer Schraubenlinie (jeder Ø ohne passenden Bohrer), große Bohrungen in mehreren Kreisen (innerster Kreis immer eine Helix mit Ø 95 % des Fräsers, nie senkrecht eintauchen); schon freie Kreise – vorgebohrt oder ausgeräumt – werden ausgelassen, die Helix beginnt erst knapp über dem Material); Schlichtrunde mit Aufmaß im Reiter Schlichten; Maßkorrektur Ø ± ; Bohrungen, die oben enger sind als unten (z. B. Senkung von unten), werden übersprungen (mit Hinweis), weil die Helix sonst die enge Stelle aufweitet – auch bei Bohren und Gewinde |
| | Gewinde | metrisch innen/außen, rechts/links, mehrere radiale Durchgänge, Maßkorrektur Ø ± |

### Bahnarten der einfachen Strategien (Reiter „Bahnen“)

| Bearbeitung | Einstellung | Wahl |
|---|---|---|
| Planen | Bahnart | **Zickzack** (am schnellsten, Wende im Bogen neben dem Rohteil), **Eine Richtung** (Gleichlauf, gleichmäßigste Oberfläche), **Spirale** von außen nach innen (kaum Luft, gut bei Rundmaterial) |
| | Letzte Schicht | dünne Schlichtschicht zum Schluss |
| Kontur | Reihenfolge | Ebene für Ebene oder Kontur für Kontur (jede Kontur erst ganz in die Tiefe) |
| Kontur | Anfahren | **Rampe entlang der Kontur** (schräg hinunter, dann Runde je Ebene); **Spirale entlang der Kontur**: der Fräser fährt die Kontur ab und schraubt sich dabei hinunter – je Runde eine Zustellung (bei kurzen Konturen höchstens im Rampenwinkel, dann mehr Runden), keine flachen Runden auf den Zwischenebenen, unten eine flache Runde; immer Kontur für Kontur; bei Haltestegen ab Steghöhe wie Rampe; **Bogen von außen** (Bereich frei). Offene Stücke (Kontur an einer Stelle unterbrochen, z. B. Bereichsgrenze) fahren am Anfang eine kurze Zickzack-Rampe – geschlossene Konturen nie |
| Kontur | Reihenfolge (Abhängigkeit) | Eine tiefere Ebene wartet nur auf Konturen, deren Bahn wirklich nah ist (näher als 2 × Fräserradius + 0,1 mm), nicht mehr auf alle im umgebenden Rechteck – „Kontur für Kontur“ und die Spirale gehen so auch bei Rahmen mit vielen Innenkonturen jede Kontur ganz in die Tiefe |
| | Schlichtrunde auf voller Tiefe | Schichten mit Aufmaß, letzte Runde in einem Zug (gerade Wand) |
| | Leerschnitt | letzte Runde ohne Zustellung wiederholen (maßhaltiger) |
| 3D-Tasche | Bahnart | Konturparallel (Runden) oder Zickzack + Runde an der Wand |
| Wasserlinie | Reihenfolge | Bereich für Bereich (Standard: Ebenenwechsel ohne Abheben) oder Ebene für Ebene |
| | Flache Bereiche parallel mitschlichten | steil mit Wasserlinie, flach mit parallelen Bahnen in einem Arbeitsgang |
| Parallel | Reihenfolge | Bereich für Bereich (Standard: weniger Abheben) oder Bahn für Bahn |
| | Bahnart | Parallel oder Kreuzbahnen (quer, nur an steilen Flanken) |
| | Rautiefe | Bahnabstand aus gewünschter Rillentiefe (Kugel-/Eckenradiusfräser; beim Schaftfräser ausgeblendet – dort gilt der Bahnabstand) |
| | Bahnart (3D) | **Konturparallel (3D)**: Runden vom Rand nach innen, folgt der Form; **Spirale**: eine Bahn von der Mitte nach außen (Kuppel); **Radial**: Strahlen von der Mitte, innen ausgedünnt |

Planen legt die erste und letzte Bahn so, dass sie genau einen Bahnabstand ins Material greifen (keine Bahn in der
Luft) und fährt in Bahnrichtung um den Überstand ganz aus dem Rohteil heraus.

Bohrungen wählen (Reiter „Bohrungen“, Bohren und Gewinde): **„◉ Bohrungen anklicken“** zeigt alle erkannten
Bohrungen (beim Gewinde auch Zapfen) als Ring an der Oberkante: **gold** = wird gebohrt, **hell** = nicht, **grün** =
unter der Maus. Klick auf den Ring oder die Bohrungswand schaltet um; „✓ Fertig wählen“ beendet. Dazu wie bisher
„Alle“, „Keine“ und „Ø-Bereich suchen“.

Bohren: Die Carvera kennt keine Bohrzyklen (G81/G83, siehe Makera-Wiki „Supported Codes“), deshalb schreibt
Frezari alle Bewegungen einzeln aus – das läuft auf jeder Steuerung.
Gewinde: Kernloch vorher bohren (M6 → Ø5, M8 → Ø6,8). Innen-Rechtsgewinde im Gleichlauf wird von unten nach oben
gefräst (G3), Werkzeugmitte-Vorschub wird aus dem Vorschub an der Schneide umgerechnet.

## Collada (.dae) und SketchUp (seit 01.12.2026)

Ältere SketchUp-Versionen speichern 3D-Modelle nur als Collada (`.dae`). Frezari liest sie wie STL oder OBJ
(Öffnen, Importieren, Doppelklick auf die Datei).
- **Einheit:** aus `<unit meter="…">` in mm umgerechnet (SketchUp: Zoll = 25,4 mm; Blender/FreeCAD: Meter).
- **Hochachse:** `<up_axis>` (Z oben wie SketchUp und FreeCAD; Y oben wie Blender wird auf Z oben gedreht).
- **Bauteile und Gruppen** (verschachtelte Knoten mit Matrix) landen an ihrer Stelle; gespiegelte Bauteile behalten
  den richtigen Umlaufsinn (außen bleibt außen).
- **Doppelte Flächen** (SketchUp „Zweiseitige Flächen exportieren“ legt jede Fläche ein zweites Mal verkehrt herum an)
  werden weggelassen. Kanten (Linien) zählen nicht, Texturen werden nie geladen.
- Kaputte oder leere Datei: Meldung „Collada-Datei konnte nicht gelesen werden“ bzw. „enthält keine Flächen“, das
  bisherige Modell bleibt.
- Den XML-Aufbau liest der ColladaLoader von three.js (`src/ui/collada.js`). 400 000 Dreiecke laden in etwa 2 s.

Geprüft mit `tests/ui-collada.cjs`, unter anderem mit einem eigenen Prüfteil aus FreeCAD (`tests/data/pruefteil-freecad.py`:
Platte mit Tasche, Bohrungen, Fase): STL, FreeCAD-Collada und SketchUp-artige Zoll-Collada ergeben dieselben Maße,
dasselbe Volumen und exakt dieselbe Fräsbahn.

## Ohne 3D-Grafik (WebGL)

Lässt sich die 3D-Grafik nicht einschalten (fehlender Grafiktreiber, virtuelle Maschine ohne 3D-Beschleunigung),
zeigt Frezari statt eines leeren Fensters die Meldung „3D-Ansicht konnte nicht gestartet werden“ mit Hinweisen und den
Knöpfen „Fehler melden“ und „Nach Updates suchen“. Die automatische Update-Suche läuft trotzdem. Test: `tests/ui-nowebgl.cjs`.

## 2D-Zeichnungen (DXF, SVG) und Text

* **Importieren** nimmt auch DXF und SVG. Im Fenster wählen, was daraus wird: *Teil ausschneiden* (geschlossene Formen
  = Teil, Formen darin = Durchbrüche), *Taschen in eine Platte* (Taschentiefe, Inseln bleiben oben) oder *Nur Platte*
  (die Zeichnung wird nur graviert/gelasert). Danach arbeiten alle Fräsarten (Kontur mit Haltestegen, Adaptiv, Bohren …).
  DXF: Linie, Polylinie mit Bögen, Kreis, Bogen, Ellipse, Spline; Einheit aus der Datei ($INSUNITS). SVG: Pfade, Rechteck,
  Kreis, Ellipse, Linie, Polygon, Gruppen mit Transformation; mm aus width/viewBox (sonst 96 dpi).
* **Gravieren** (Reiter „Gravur“): Vorlage Text (Schrift des Rechners, Höhe der Großbuchstaben) oder die Zeichnung;
  verschieben, drehen, Maßstab. *Auf der Linie*: Fräsermitte fährt die Linien. *V-Carve*: V-Stichel auf der Mittellinie,
  Tiefe = (Randabstand − Spitzenradius) / tan(halber Winkel), Äste bis in die spitzen Ecken; mit „Höchstens Tiefe“ wird
  innen eben ausgeräumt. *Ausräumen*: Schaftfräser in Ringen. „Oberfläche folgen“: Tiefe ab der Modelloberfläche unter
  jedem Punkt. Mehrere Schichten: ab der zweiten Schicht fährt V-Carve nur die Stücke, die noch tiefer werden; ab der
  zweiten Schicht wird in der schon gefrästen Rille im Eilgang bis knapp über ihren Grund abgesenkt. Die Prüfung zählt
  die Gravur nicht als Bauteilverletzung.
* **Laser**: Carvera-Lasermodul (Werkzeugtyp „Lasermodul“, Durchmesser = Strahlbreite). G-Code: `M321` (Lasermodus,
  Werkzeug wird abgelegt und der Laser kalibriert), G1 mit `S` (Leistung; „Laser: S-Wert bei 100 %“ in den Maschinen-
  einstellungen, Vorgabe 1 = Smoothieware), G0 brennt nicht, am Ende `M322`. **Noch nicht an der Maschine geprüft – erst
  mit wenig Leistung testen.** Andere Steuerungen: `M4 S0` … `M5`, S bis 1000. Füllen schraffiert Form für Form (ein
  Buchstabe mit seinen Löchern, dann der nächstgelegene), nicht Zeile für Zeile über alle Formen.
* **Oberfläche abtasten (Auto-Leveling)**: Das NC-Fenster zeigt bei der Carvera den Bereich ab Nullpunkt und die
  empfohlene Punktzahl (Abstand ≤ 10 mm) und schreibt ihn als Kommentar in den Kopf. In der Carvera-Steuerung beim
  Start „Auto Leveling“ anhaken und die Punkte eintragen. (G32 schreibt Frezari bewusst nicht in die Datei: die
  Firmware tastet in Maschinenkoordinaten und braucht den eingesetzten Taster.)

## Bedienung

* **Rückgängig / Wiederholen**: Strg+Z / Strg+Y (auch Strg+Umschalt+Z). Gilt für Operationen, Rohteil, Nullpunkt,
  Modell-Ausrichtung und Fräser.
* **Kleine Zeichnungen** neben den Werten (z. B. seitliche/axiale Zustellung): darauf zeigen zeigt sie groß.
* **Einfach / Alle** oben in jeder Operation: nur die wichtigsten Werte oder alle.
* **Einrichtung: Abschnitte zum Aufklappen** (05.11.2026): Modell, Maschine, Rohteil, Lage, Nullpunkt usw. sind
  zugeklappt – nur die Kopfzeilen, so ist man schnell durch. Kopfzeile anklicken = auf, nochmal = zu. Offene Abschnitte
  bleiben offen (auch nach Neustart). Ohne Modell ist alles offen; „Rohteil im Bild verschieben“ klappt „Lage“ selbst
  auf. Test `tests/ui-einklappen.cjs`.
* **Rechtsklick** auf eine Operation in der Liste: berechnen, umbenennen (F2), duplizieren (Strg+D),
  ein-/ausschalten, Werkzeugweg ein-/ausblenden, nach oben/unten, löschen (Entf, rückgängig mit Strg+Z).
* **Reihenfolge ändern:** Operation in der Liste mit der Maus hoch oder runter ziehen; die blaue Linie zeigt den neuen Platz.
* **Einstellungen der Reihe nach ändern:** Nach jeder Änderung bleibt die Liste rechts an derselben Stelle stehen (vorher
  sprang sie nach oben).
* **Seitenleisten** links und rechts am Rand breiter/schmaler ziehen; Doppelklick auf den Rand = Standardbreite.
* **Meldungen** erscheinen oben rechts im Bild, nie über den Seitenleisten (sie rücken mit, wenn eine Leiste breiter
  gezogen wird). Lange Meldungen stehen zuerst zweizeilig da; „mehr“ klappt sie ganz auf, × schließt sie. Aufgeklappt oder
  mit der Maus darauf bleiben sie stehen.
* **Tab** in den Einstellungen der rechten Leiste: übernimmt den Wert und springt in die nächste Zeile, Umschalt+Tab in
  die vorherige (seit 14.11.2026; auch wenn die Leiste sich durch die Änderung neu aufbaut). Pfeil hoch/runter ändert
  den Wert um einen Schritt, Enter übernimmt.
* **Einstellungen**: Strg+, (Komma).
* **Werkzeugleiste**: untere Kante hoch/runter ziehen = Symbole größer/kleiner (Doppelklick: Standard). Die Symbole sind
  kleine Werkstattzeichnungen in den Farben der Erklärbilder (Material beige, Fräser braun, Bahn blau).
  Maus 1 s über einem Symbol: Erklärung mit Zeichnung (wofür, worauf achten). Abstellen per Haken im Fenster,
  wieder an unter Einstellungen → Allgemein.
* **Titelleiste**: Frezari zeichnet eine eigene, einheitliche Titelleiste (Werkzeugleiste ziehen = Fenster verschieben,
  Knöpfe oben rechts). Falls Verschieben oder Größe ändern auf einem System nicht klappt: Einstellungen → Allgemein →
  „Fensterrahmen des Systems“ einschalten und neu starten.
* **Modell ausrichten** (Einrichtung): 90°-Knöpfe um die Tischachsen, beliebige Winkel um X/Y/Z,
  „Fläche nach oben“ / „Fläche auf den Tisch“ und eine Modellfläche anklicken.
* **Veraltet-Anzeige**: Ändert sich eine Operation, werden spätere Operationen, die mit dem Restmaterial rechnen
  (Rest, Kontur, Bohren, Gewinde …), automatisch als „neu berechnen“ markiert; ein Prüfergebnis gilt nur bis zur nächsten Änderung.
* **Ordner**: Öffnen- und Speichern-Dialoge starten im zuletzt benutzten Ordner (getrennt für Projekte, Modelle,
  NC-Dateien und Fräser). Ohne Modell zeigt die Einrichtung die zuletzt geöffneten Projekte.

## Rohling fräsen (ohne 3D-Modell)

Knopf **Rohling** in der Leiste (Gruppe Ausgabe). Rechteck (Breite, Länge, Eckenradius), **Vieleck** (Dreieck, Fünfeck,
Sechseck, Achteck) oder Zylinder (Durchmesser), Frästiefe, Fräser wählen → G-Code speichern. Kein Projekt und kein
Modell nötig.

- **Vieleck:** regelmäßig, eine Seite liegt vorne (Drehung frei). Maß wahlweise über die Flächen (Schlüsselweite, wie
  bei einer Sechskantmutter; bei 3/5 Ecken: Inkreis-Ø), über die Ecken (Eckmaß/Umkreis-Ø) oder als Seitenlänge. Unter
  dem Maß stehen alle drei Werte. Eckenradius wie beim Rechteck.

- **Außen (Form bleibt):** Kontur um die Form. „Rundherum freiräumen“ räumt einen Streifen dieser Breite bis zur
  Frästiefe frei (Zapfen); 0 = nur eine Nut in Fräserbreite (Ausschneiden, dann mit **Haltestegen**: Anzahl, Breite,
  Höhe; bei 2/4 Stegen am Rechteck sitzen sie in der Seitenmitte).
- **Tasche (ausräumen):** konzentrische Bahnen von innen nach außen; Innenecken bekommen mindestens den Fräserradius.
  **Ecken freifräsen** (Haken, Rechteck/Vieleck, 08.11.2026): auf dem Wandumlauf (und beim Schlichten) fährt der
  Fräser an jeder Ecke entlang der Winkelhalbierenden hinein und zurück (Hundeknochen), bis seine Schneide die Ecke der
  Form erreicht – ein Teil mit scharfen Ecken (Vierkant) passt dann ganz hinein. Ist ein Eckenradius kleiner als der
  Fräserradius eingestellt, wird bis zu diesem Radius freigefräst. Die Ecken bekommen kleine runde Ausbuchtungen.
- **Oberseite vorher planen** (nur außen), **Schlichtzugabe** (> 0: am Ende ein Schlichtumlauf auf ganzer Tiefe, in
  Abschnitten nicht länger als die Schneide).
- Eintauchen immer schräg entlang der Bahn (Rampenwinkel); ab der zweiten Ebene ohne Anheben direkt weiter.
- **Nullpunkt:** einer von 9 Punkten von oben gesehen (4 Ecken, 4 Kantenmitten, Mitte – bei Formen an der Form, beim
  Abschneiden am Rohmaterial), Z0 an der Ober- oder Unterseite (dann Materialdicke eingeben), dazu **Abstand von der
  Kante** in X/Y/Z, nach innen gemessen (z. B. „X: Abstand von rechts 5“ = Nullpunkt 5 mm links der rechten Kante).
  Eingaben werden gemerkt.
- **Seitliche Zustellung (%):** Bahnabstand beim Freiräumen, in der Tasche und beim Planen (Planen nahm bis
  16.10.2026 fest 75 %). In Taschen mit spitzen Ecken wird sie auf R·(1 + sin(Eckwinkel/2)) begrenzt (Dreieck ≈ 71 %,
  Rechteck ≈ 81 %, Sechseck ≈ 89 % vom Ø), sonst bleiben zwischen den Umläufen Zacken in den Ecken stehen – mit Hinweis.
- Schnittwerte: „Werkstoff“ setzt Startwerte für Nut/Kontur (Vorschub 75 % des adaptiven Werts, Zustellung ¼ der
  adaptiven); Vc wird unter der Drehzahl angezeigt.
- **✂ Abschneiden:** Rohmaterial (Breite X, Länge Y, Dicke) und Schnittlinie (senkrecht bei X oder waagerecht bei Y,
  Abstand von links/vorne). „Maß genau für“ legt fest, auf welcher Seite der Fräser läuft: das gewählte Stück hat
  genau das Maß, die Nut geht vom anderen ab. Gefräst wird Dicke + Durchstich (Standard 0,2 mm → Opferplatte),
  Ebene für Ebene im Zickzack. Die Bahn beginnt und endet außerhalb des Materials, eingetaucht wird nur im Freien.
  „Schnittbreite“ > Fräser-Ø fräst mehrere Bahnen nebeneinander (Platz für Späne bei dicken Platten). Haltestege
  sitzen gleichmäßig verteilt auf der Linie.
- **Ansicht rechts:** „Vorschau“ (Draufsicht), **„3D-Ansicht“** (05.11.2026, seit 08.11. beim Öffnen gewählt) oder „G-Code“. Die 3D-Ansicht zeigt die
  Werkzeugwege in den Farben des 3D-Fensters, die Form durchscheinend (Tasche/Abschneiden blasser), Haltestege,
  Schnittkante und den Nullpunkt mit Achsen. Ziehen (linke oder rechte Taste) = drehen, Rad = zoomen, mittlere Taste
  oder Umschalt + ziehen = verschieben, Doppelklick = ganz zeigen. Sie folgt jeder Eingabe; die Kamera bleibt, solange
  sich die Größe kaum ändert. Code `src/ui/blank3d.js` (eigener kleiner three.js-Renderer, beim Schließen
  freigegeben), Test `tests/ui-rohling3d.cjs`.
- Code: `src/core/blank.js` (Bahnen), `src/ui/blankdlg.js` (Fenster). Test `tests/blank.js` simuliert den G-Code
  nach und misst Breite, Durchmesser, Tiefe, Stege, Planfläche, Leerweg (< 8 %), keine Eilgänge im Material.

## Mehrere gleiche Teile (Kopien)

Einrichtung → **Mehrere Teile (Kopien)**: „Mehrere gleiche Teile“ an, dann bei **Was wird kopiert** wählen:

**Nur das Modell (alle Teile in einem Rohteil)** (Standard, seit 30.11.2026): Die Teile liegen nebeneinander in dem
einen Rohteil, das Rohteil selbst wird nicht kopiert.
- **Anzahl in X / in Y** und **Abstand zwischen den Teilen** X/Y: kürzester Abstand zwischen den **echten Umrissen**
  zweier Teile von oben gesehen (nicht zwischen den umgebenden Rechtecken). Die Kopien liegen nach rechts (+X) und
  hinten (+Y) vom ersten Teil.
- **Jedes zweite Teil drehen** (30.11.2026): nein / in X (jede zweite Spalte um 180°) / in Y (jede zweite Reihe) /
  schachbrettartig. Gedreht wird um die Mitte des Teils. Teile mit breitem und schmalem Ende rücken so Kopf an Fuß
  zusammen und sparen Rohmaterial; das Feld zeigt zum Vergleich die Fläche „ohne Drehen“. Beispiel Pfeil (Kopf 30 mm,
  Schaft 4 mm, Abstand 3 mm): Versatz 20 statt 33 mm. Code `src/core/arrange.js` (Umriss als Streifen-Profil, je
  Streifen exakt zugeschnitten; schräg benachbarte Teile werden mitgeprüft).
- **Gedrehte Teile verschieben in Y** (bzw. **in X** bei gedrehten Reihen; 06.12.2026): schiebt die gedrehten Teile
  gegenüber den anderen – positiv nach hinten/rechts, negativ nach vorne/links. So lassen sich die Teile so legen, dass
  breite Stellen neben schmalen des Nachbarn liegen. Der eingestellte Abstand zwischen den Umrissen bleibt immer
  erhalten (die Teile rücken von selbst auseinander, auch das übernächste, gleich gedrehte Teil wird geprüft). Für einen
  Fräser zwischen den Teilen den **Abstand** mindestens so groß wie seinen Durchmesser stellen (z. B. 3 mm für Ø3).
  Ragen verschobene Teile aus dem Rohteil, erscheint eine Warnung. Nicht bei „schachbrettartig“.
- **↔ Im Bild ziehen**: Pfeile am letzten Teil. In X oder Y ziehen – die Teile verteilen sich gleichmäßig zwischen dem
  ersten Teil und dem Pfeil, die Statuszeile zeigt dabei den Abstand. Steht in einer Richtung erst ein Teil, zieht der
  Pfeil ein zweites heraus. Das Quadrat zwischen den Pfeilen zieht in X und Y zugleich.
- **Gleichmäßig verteilen**: Abstand so, dass die Teile das Rohteil gleichmäßig ausnutzen (rechts/hinten bleibt derselbe
  Rand wie links/vorne beim ersten Teil). **Rohteil füllen**: so viele Teile, wie beim eingestellten Abstand passen,
  dann gleichmäßig verteilt.
- Frezari rechnet alle Bahnen über **alle Teile zusammen** (das Netz wird für den Rechner vervielfacht). So fräst keine
  Bahn in ein Nachbarteil, und Simulation und Prüfung zeigen alle Teile. Gewählte Flächen, Bohrungen, Kanten (Fase,
  Kontur ab Kante), Bereichsformen und Gravuren **am ersten Teil** gelten für alle Teile. Was außerhalb des ersten Teils
  gezeichnet ist (z. B. eine Form um alle Teile), bleibt, wie es ist.
- Hinweise: Teile ragen aus dem Rohteil; der kleinste Fräser passt nicht zwischen die Teile (dort bleibt Material
  stehen); sehr viele Dreiecke.
- Geht nur mit einer Aufspannung, nicht in der Negativ-Aufnahme und nicht bei 4-Achs.
- Test `tests/ui-kopien-modell.cjs`. Code `app.js` (`modelCopyOffsets`, `repMesh`, `copyOpData`, `toggleCopyGizmo`,
  `copiesFit`), `src/core/arrange.js` (Versatz aus dem Umriss, Drehen).

**Modell mit Rohteil (je Teil ein Rohteil)** (05.11.2026): z. B. mehrere Rohteile nebeneinander gespannt.
**Anzahl in X** und **in Y**,
**Abstand zwischen den Teilen** X/Y (Lücke von Rohteilkante zu Rohteilkante). Versatz je Teil = Rohteilbreite + Abstand;
die Kopien liegen nach rechts (+X) und hinten (+Y), der Nullpunkt bleibt am ersten Teil. Das 3D-Bild zeigt Modell,
Rohteil und Bahnen jeder Kopie (geteilte Geometrie, folgt dem Ein-/Ausblenden). Im NC-Code alle Teile:
**Operation für Operation** (Standard: jede Operation an allen Teilen, jeder Fräser nur einmal eingewechselt; zwischen
zwei Teilen auf die höchste Höhe der Operation, dann hinüber) oder **Teil für Teil** (Abschnitte „Teil 1 … n“).
Simulation und Prüfung rechnen ein Teil (alle gleich); Laufzeit im NC-Fenster × Anzahl; Hinweis „n Teile (a × b)“, die
Verfahrweg-Warnung zählt die ganze Fläche. Nicht bei 4-Achs und in der Negativ-Aufnahme. Gespeichert als `copies`.
Code `app.js` (`copiesGroup`, `copyOffsets`), `dialogs.js` (`copyParts`), `viewer.js` (`setCopies`); Test
`tests/ui-kopien.cjs`.

## Hilfefenster

Jede Einstellung erklärt sich: Maus darüber (ohne Klick) zeigt ein Fenster mit Name, Erklärung in einfachen Worten
und – wo es hilft – einer Zeichnung. Gilt überall: Operationen, Einrichtung, Werkzeug-Bibliothek (neben der
Maßzeichnung), Rohling-Fenster, NC-Ausgabe, Einstellungen, Simulation. Baustein `helpOn()` in `src/ui/app.js`.
Test `tests/texts.js` prüft, dass jede Einstellung eine Erklärung hat, jede Zeichnung existiert und alles übersetzt
ist; `tests/ui-help.cjs` prüft alle Fenster in der Oberfläche.

Auswahlfelder mit langen Einträgen stehen über die volle Breite (Beschriftung darüber), damit weder der gewählte
Text noch die aufgeklappte Liste abgeschnitten wird; `tests/ui-help.cjs` misst jede Auswahlliste in allen Fenstern.

## Problem melden (seit 19.11.2026, erweitert 02.12.2026 nach dem Vorbild von SolidCraft)

Hilfe (?) → **Fehler melden** oder unten rechts **⚑ Problem melden** öffnet das Fenster **„Problem melden“**:

- **Art:** Fehler, Idee oder Frage – je ein GitHub-Formular (`fehler-melden.yml`, `idee.yml`, `frage.yml`).
- **Kurzer Titel** und **„Was ist passiert? Was wolltest du gerade tun?“** (bei Idee „Was wünschst du dir?“, bei Frage
  „Deine Frage“) – beides wird ins Formular übernommen.
- **Anhängen** (nur bei Fehler), je mit Haken und **„Zeigen, was gesendet wird“**:
  **Systemangaben** (Version, Betriebssystem, Grafikkarte, Maschine), **Protokoll** (die letzten 40 Fehler- und
  Hinweismeldungen der Sitzung), **Angaben zur Operation** (Art, Fräser, alle Einstellungen, Hinweise der gewählten
  Operation – ohne Modell- und Dateinamen; aus, wenn keine Operation da ist), **Bildschirmfoto der 3D-Ansicht** (mit
  „Neu aufnehmen“; kommt beim Melden in die Zwischenablage – im GitHub-Formular mit Strg+V einfügen) und **Projekt
  anhängen** („Kopie des Projekts speichern …“, die Datei zieht man selbst ins Formular – auf GitHub öffentlich).
- **Auf GitHub melden** öffnet den Browser mit dem vorausgefüllten Formular. Abgeschickt wird erst dort, mit dem
  eigenen GitHub-Konto. Frezari enthält keinen Zugangsschlüssel und schickt nichts selbst.
- **Nie automatisch mitgeschickt:** Projekt, Modell, G-Code, Ordnerpfade. Pfade wie `/home/name/…` oder
  `C:\Users\name\…` werden gekürzt (in der Oberfläche und noch einmal im Hauptprozess).
- **Unerwartet beendet:** Frezari legt beim Start eine Markierung an und löscht sie beim normalen Beenden (dazu wird ein
  Absturz der Oberfläche vermerkt). Liegt sie beim nächsten Start noch da, kommt einmal der Hinweis „Frezari wurde beim
  letzten Mal unerwartet beendet“ mit **„Melden …“** (Meldefenster mit passendem Titel, Eintrag im Protokoll).
- **Angaben kopieren**, **Bekannte Meldungen ansehen** (Issue-Liste), **Vertraulich melden** (gelber Kasten,
  private Sicherheitsmeldung, siehe `SECURITY.md`).

Die Adresse des Repos steht nur in `package.json` („bugs“). Die Feld-ids der Formulare (`was`, `version`, `system`,
`maschine`, `details`, `meldungen`; `idee`; `frage`) müssen zu `fw:report` in `electron/main.cjs` passen. Tests:
`tests/ui-fehler-melden.cjs`, `tests/ui-absturz.cjs` (drei Starts mit einem Profil).

## Nach neuen Versionen suchen (seit 24.11.2026)

Wie bei SolidCraft oder PrusaSlicer: Frezari meldet neue Versionen, lädt und installiert aber nichts selbst.

- **Automatisch** (seit 1.1.0, Wunsch des Nutzers 01.12.2026): Das fertige Paket (nicht der Start aus dem Quellcode)
  sucht beim Start und danach alle 3 Stunden, ob die letzte Suche mindestens einen Tag her ist – also einmal am Tag,
  auch wenn Frezari tagelang offen bleibt. Keine Frage vorher. Beim allerersten Start (Sprache, Rundgang) erst nach
  30 Minuten. Abschalten: Einstellungen → Allgemein → „Automatisch nach neuen Versionen suchen“.
- Gefragt wird `api.github.com` nach den Releases des Repos aus `package.json` („updateRepo“). Gesendet wird nur diese
  Anfrage (kein Projekt, keine Nutzerdaten). Ohne Anmeldung erlaubt GitHub 60 Anfragen je Stunde und
  Internetanschluss; ist das erreicht, wird es später erneut versucht. Ohne Verbindung: in einer Stunde wieder.
- „Fertiges Paket“ erkennt Frezari an `app.isPackaged` **oder** daran, dass es nicht über `electron .` gestartet wurde
  (`process.defaultApp`): Im Mac-Paket heißt die Programmdatei weiter „Electron“, dort wäre `app.isPackaged` falsch.
- **Neue Version**: Fenster mit Versionsnummer, „Was ist neu“ (Release-Text, nur als Text angezeigt) und den Knöpfen
  **Herunterladen** (öffnet das Paket für dieses System im Browser: Windows-ZIP, Mac Apple-Chip/Intel, Linux), **Release-Seite**,
  **Später**, **Diese Version überspringen** (erst die nächste neuere wird wieder gemeldet).
- **Hilfe → Nach Updates suchen** und **Einstellungen → Allgemein → Jetzt nach Updates suchen** sehen sofort nach und
  melden auch „ist die neueste Version“ oder „keine Verbindung“.
- Projekte, Fräser und Einstellungen liegen im Datenordner und bleiben beim Ersetzen des Programmordners erhalten.

Regeln für Releases, damit es funktioniert:
- Das Repo aus „updateRepo“ muss **öffentlich** sein (ein privates Repo antwortet ohne Anmeldung mit 404 → „Die
  Download-Seite ist nicht öffentlich erreichbar“). Ein Zugangsschlüssel kommt nie ins Programm.
- Tag = Versionsnummer wie `v1.1.0`, größer als `version` in `package.json` des alten Pakets. Entwürfe zählen nie,
  Vorabversionen (pre-release) schon.
- Paketnamen enthalten das System wie bisher: `…Windows…`, `…macOS…Apple…`/`…macOS…Intel…`, `…Linux…x64…`.
- Geöffnet werden nur Adressen unter `https://github.com/<updateRepo>/` aus der zuletzt gefundenen Version
  (`fw:updateOpen`), nie eine Adresse aus der Oberfläche.

Test: `tests/ui-update.cjs` (Quelle `FW_UPDATE_FEED` statt GitHub, fertiges Paket gespielt mit `FW_TEST_PACKAGED`).

### Pakete bauen und veröffentlichen (seit 1.1.0)

- `node tools/paket/bauen.mjs --ziel=linux-x64|win-x64|mac-arm64|mac-x64` baut ein Paket nach `dist/`: Electron-Original
  von GitHub (SHA256 gegen SHASUMS256.txt geprüft), Programmdateien laut `build.files` nach `resources/app`,
  umbenennen, Symbol und Versionsangaben (Windows: npm `resedit@2.0.3`; Mac: `plutil`, Ad-hoc-Unterschrift mit
  `codesign --deep`, nur auf einem Mac), LIESMICH aus `tools/paket/*.txt`.
- `node tools/paket/pruefen.mjs --archiv=dist/… --vorher` entpackt das Paket, startet es unsichtbar und prüft
  Grundtest (`tests/ui-smoke.cjs`) und die **echte** Update-Suche (`tests/paket-update.cjs`, ohne Testquelle,
  eigene Version als 0.0.1 vorgespielt über `FW_TEST_VERSION`). `--nachher=1.1.0` prüft nach dem Veröffentlichen.
- **Release:** Versionsnummer in `package.json`/`package-lock.json` erhöhen, `tools/paket/release-notes.md`
  anpassen: „### Neu in X.Y.Z“ und „### New in X.Y.Z“ mit fester Versionsnummer, Liste ganz neu aus den Änderungen
  seit dem letzten Release (`git log vALT..HEAD`); fehlen die Überschriften, bricht der Ablauf gleich am Anfang ab. Pushen, dann auf GitHub Actions → **Release** → „Run workflow“ mit Haken
  „veroeffentlichen“ (oder `gh workflow run release.yml -f veroeffentlichen=true`). Der Ablauf baut auf echten Rechnern
  (Windows, macOS Apple-Chip, macOS Intel, Linux), prüft dort, veröffentlicht nur, wenn alle vier bestehen, lädt
  danach jedes Paket aus dem Release herunter und prüft, dass Version 1.0.0 die neue meldet.

## Abschottung gegen fremde Dateien (seit 19.11.2026)

Projekte und Modelle können von Fremden kommen (z. B. an einer Fehlermeldung angehängt). Nach der
[Electron-Sicherheits-Checkliste](https://www.electronjs.org/docs/latest/tutorial/security):

| Maßnahme | Wo |
|---|---|
| Sandbox, Context Isolation, keine Node-Funktionen im Fenster | `webPreferences` in `electron/main.cjs` |
| Strenge CSP: keine Inline- und keine `data:`-Skripte, keine Frames/Objekte | `index.html` |
| Eigene Postprozessoren über `app://frezari/@posts/…` statt `data:` (Ausbruch aus dem Ordner gesperrt) | Protokoll `app` in `main.cjs` |
| Navigation weg von `app://frezari` gesperrt; Links nur `https://`, und die im Browser | `will-navigate`, `setWindowOpenHandler` |
| Jeder IPC-Befehl prüft den Absender (nur die eigene Seite) | `handle()`/`on()` in `main.cjs` |
| `writeFile`/`openPath`/`addRecent` nur für selbst gewählte Pfade (Dialog, Startdatei, „zuletzt geöffnet“); `readFile` nur in Tests; Einstellungs-Namen ohne `../` | `isAllowed()`, `storeKey()` |

In Tests ist die Pfadfreigabe offen (sie laden Beispielteile direkt); `FW_TEST_STRICT=1` prüft sie wie im echten
Betrieb. Test: `tests/ui-fehler-melden.cjs`.

## Einstellungen merken

Beim **Speichern eines Projekts** merkt sich Frezari je Operationsart (Adaptiv, Tasche, Kontur …) den Fräser und alle
Werte – Schnittwerte, Zustellungen, Aufmaß, Verbinden, Schlichten – sowie Werkstoff, Maschine und Nullpunkt. Neue
Operationen übernehmen sie, auch in einem neuen Projekt mit neuem Modell oder nach einem Neustart.
- **Fräser gewechselt** (in der Operation): gemerkte Werte dieses Fräsers, falls vorhanden, sonst Standardwerte.
- **Fräser neu angelegt oder in der Bibliothek geändert** (Maße, Schnittwerte): Der „Fingerabdruck“ passt nicht mehr
  → wieder Standardwerte (aus Fräser und Werkstoff).
- Nicht gemerkt wird Modellbezogenes: gezeichnete Bereiche, gewählte Flächen und Bohrungen, feste Z-Werte.
- Gespeichert im Programmordner (`gemerkt`), Test `tests/ui-memory.cjs`.

## Anbohren / Vorbohren (seit 13.11.2026)

In „Bohren“, Reiter *Bohrzyklus*, Bohrart **„Anbohren / Vorbohren (Kegel an der Mitte)“**: Das Werkzeug macht an jeder
gewählten Bohrung nur einen kleinen Kegel an der Mitte, damit ein dünner Bohrer danach sicher die Mitte trifft und
nicht verläuft. Werkzeug: Fasenfräser, V-Fräser, NC-Anbohrer oder Bohrer (alles mit kegeliger Spitze) – wählt man die
Bohrart mit einem Bohrer, nimmt Frezari automatisch den ersten Fasen-/V-Fräser der Bibliothek (im Reiter „Werkzeug“
änderbar). **Anbohr-Größe:** *Anteil vom Bohrungs-Ø* (Standard 70 %, je Bohrung passend – auch bei verschieden großen
Bohrungen in einer Operation), *Durchmesser* oder *Tiefe*; die jeweils andere Größe ergibt sich aus dem Winkel des
Werkzeugs und steht in der Übersicht. Der Kegel soll kleiner als die Bohrung sein (sonst wird es eine Fase – Hinweis).
Tiefer als der Kegel des Werkzeugs reicht, geht es nicht (Hinweis). Kleine Bohrungen werden dabei nicht als „kleiner
als der Bohrer“ abgelehnt. Reihenfolge: Anbohren vor dem Bohren einordnen. Test `tests/newops.js` (2b).

## Maßkorrektur Ø bei Helix und Gewinde (seit 14.11.2026)

Beide Bearbeitungen hatten das Feld **„Maßkorrektur Ø (+ / −)“**. **Seit 15.11.2026 hat es nur noch das Gewinde**; bei
der Helix ersetzen es die Aufmaße (siehe unten), alte Projekte werden beim Laden umgerechnet (gleiches Fertigmaß).
Es gilt am **Durchmesser**: Plus = mehr wegfräsen, Minus = weniger.

- **Helix (Bohrung fräsen):** Misst man die gefräste Bohrung z. B. mit 5,97 statt 6,00 mm, trägt man **+0,03** ein –
  dann fährt die Schraubenlinie 0,015 mm je Seite weiter. Minus lässt Aufmaß stehen, z. B. **−0,2**, wenn die Bohrung
  danach gerieben oder auf Passung geschlichtet wird. Die Korrektur verschiebt alle Kreise (Schruppen und Schlichtrunde)
  gemeinsam; die Schlichtrunde nimmt weiter nur ihr Aufmaß ab. Mehr als ±0,5 mm gibt einen Hinweis (dafür ist das Feld
  nicht gedacht).
- **Helix, Aufmaße** (seit 15.11.2026; auch bei *Helix 4-Achs*):
  * Reiter *Bahnen*: **Aufmaß Schruppen (je Seite)** – so viel lassen die Schrupp-Schraubenlinien an der Wand stehen
    (Vorgabe 0,1). Gilt auch ohne Schlichtrunde: dann bleibt es stehen (für eine spätere Operation oder zum Reiben);
    Minus = Bohrung größer.
  * Reiter *Schlichten*: **Schlichtrunde** an/aus, **Steigung Schlichtrunde** (0 = automatisch: größer als beim Schruppen,
    höchstens halber Fräser-Ø) und **Aufmaß nach dem Schlichten (+ / −)** je Seite (Plus = Bohrung kleiner, Minus =
    größer). Die Schlichtrunde gibt es nur, wenn das Aufmaß Schruppen größer als 0 ist.
  * Entfernt (doppelt): „Maßkorrektur Ø“ und „Aufmaß für die Schlichtrunde“. Umrechnung alter Projekte: mit Schlichtrunde
    → Aufmaß Schruppen = altes Aufmaß, Aufmaß nach dem Schlichten = −Maßkorrektur/2; ohne → Aufmaß Schruppen =
    −Maßkorrektur/2. Die Prüfung meldet ein gewollt größeres Maß nicht als Verletzung.
- **Gewinde:** Passt die Schraube oder Gewindelehre nicht, **Plus** = Innengewinde weiter bzw. Außengewinde dünner
  (Schraube geht leichter), **Minus** = strammer. Die Simulation zeigt das korrigierte Gewinde. Das Feld hieß vorher
  „Gewinde-Korrektur“ (versteckt unter *Erweitert*, Wert je Seite) – alte Projekte werden beim Laden umgerechnet (×2).
- **Gewinde, Vorschub der Mitte:** Der eingestellte Vorschub gilt an der Schneide. Innen läuft die Schneide außen auf
  r + R (Mitte langsamer, r/(r + R)), außen innen auf r − R (Mitte schneller, r/(r − R)). Außen stand bisher dieselbe
  Formel wie innen – der Vorschub war dort zu niedrig (M8-Außengewinde mit Ø4,5-Fräser: 1,46× statt 1,70×).

**Bohren, Durchgangsbohrung:** „Durchbohren um“ gilt an der Bohrerspitze. Ist der Wert kleiner als die Spitzenlänge
(Ø5 bei 118°: 1,5 mm; Ø6: 1,8 mm) und „Spitze zugeben“ aus, kommt der volle Durchmesser unten nicht heraus – das Loch
ist unten enger, ein Grat bleibt. Frezari meldet das jetzt mit dem nötigen Wert; die Einstellung bleibt, wie sie ist
(wer sie erhöht, prüft vorher, was unter dem Teil liegt). Test `tests/newops.js` (3b, 3c).

## Parallel-Schlichten: Bahnfolge (seit 13.11.2026)

„Bereich für Bereich“ nimmt immer das nächste Bahnstück, das ohne Abheben anschließt – aber nur, wenn die Nachbarbahn
daneben schon gefräst ist. Sonst (z. B. Halbkugel mit Bohrung in der Mitte: untere Hälfte fertig, dann obere Hälfte
irgendwo mitten im Geschruppten anfangen) griffe der Fräser dort in voller Breite statt nur um den Bahnabstand – bei
dünnen Fräsern Bruchgefahr. Erst wenn nichts mehr anschließt, beginnt ein neuer Bereich. Gilt für gerade Linien
(Raster, Kreuz). Test `tests/parallel-reihenfolge.js`.

## Simulation: Auflösung

Im Bereich „Simulation & Prüfung“: Haken **Hohe Auflösung (mehr Rechenleistung)**. Normal zeigt die Simulation das
Rohteil mit höchstens 420 Rasterpunkten je Seite, hoch mit bis zu 1000 (etwa 4× so viele Punkte, mehr Speicher und
Rechenzeit – für schnellere PCs). Unabhängig davon wird jedes Rasterviereck an der Diagonale mit dem kleineren
Höhensprung geteilt: Wände schräg zum Raster erscheinen glatt statt mit Sägezähnen (kostet praktisch nichts).

**Gewindefräsen in der Simulation (seit 13.11.2026):** Der Gewindefräser wird mit Hals und Zahn/Zähnen gezeichnet
(Einzelprofil: ein Zahn an der Spitze; feste Steigung P: Zähne über die Schneidenlänge). Beim Abspielen trägt der Zahn
entlang der Schraubenlinie ab (Bohrung bis zum Nenn-Ø, Zapfen bis zum Kern-Ø). Da die Höhenkarte keine Hinterschnitte
kennt, wird das fertige Gewinde als Schraubenfläche (Gewindegänge mit ISO-Maßen) in die Bohrung bzw. auf den Zapfen
gelegt – nah heranzoomen, dann sieht man die Gänge. „Ergebnis prüfen“ lässt Gewindebewegungen weiter außer Acht
(sonst würde das Gewinde als Verletzung des Teils gemeldet).

## Schließen

Beim Schließen mit ungespeicherten Änderungen fragt Frezari wie Office/LibreOffice: **Speichern** (speichert, bei
neuem Projekt mit „Speichern unter“, und schließt dann – bricht man dort ab, bleibt das Fenster offen),
**Nicht speichern**, **Abbrechen**. Test `tests/ui-close.cjs`.

## USB-Stick auswerfen

Wird eine Datei auf einen USB-Stick oder eine SD-Karte gespeichert (NC-Code, Projekt, Einrichteblatt, Rohling-NC,
Aufnahme, Fräser-Export), erscheint **rechts unten ein großes Fenster** mit USB-Zeichen, Stickname, Dateiname und dem
Knopf **„USB-Stick auswerfen“** – über allem, auch über dem NC-Code-Fenster. Es bleibt stehen, bis ausgeworfen oder mit
× geschlossen (ein neues ersetzt das alte). Der Knopf schreibt alles fertig auf den Stick und wirft ihn aus; danach
„… ausgeworfen – du kannst ihn jetzt abziehen“ (verschwindet nach 8 s). Ist der Stick noch im Dateimanager geöffnet,
steht der Hinweis im Fenster und der Knopf heißt „Noch einmal versuchen“. Erkennung: Linux über `findmnt`/`lsblk` (Laufwerk per USB, Hotplug oder „wechselbar“ – eine zweite
interne Platte unter /media zählt nicht), Auswerfen mit `udisksctl` (aushängen, ausschalten), sonst `gio mount -e`;
Windows: Laufwerkstyp „Wechseldatenträger“, Auswerfen wie im Explorer; macOS: alles unter /Volumes, `diskutil eject`.
Ausgeworfen wird nur ein Stick, den Frezari vorher selbst erkannt hat. Code `electron/usb.cjs`, Tests `tests/usb.js`
(vorgetäuschte Laufwerke) und `tests/ui-usb.cjs` (Fenster; Stick vorgetäuscht über `FW_FAKE_USB`, nur im Testmodus).

## Einstellungen

Zahnrad oben rechts: Sprache **Deutsch / English**, hell/dunkel/wie das System, Größe der Oberfläche, Schriftgröße,
Akzentfarbe, Farben der Werkzeugwege, Rohteil-Durchsicht, Tischraster, Navigation, Prozessorkerne, eigene Maschinen.

## Werkstück-Nullpunkt (Einrichtung)

* **Rohteil: Ecke, Kante oder Mitte** – 3 × 3 Punkte von oben gesehen, Z0 an der Ober- oder Unterseite, dazu der
  **Abstand von der Kante** nach innen (X von links/rechts, Y von vorne/hinten, Z unter der Oberseite bzw. über der
  Unterseite; bei „Mitte“ Versatz, + = rechts/hinten). Rundmaterial: Ecken/Kanten des Rechtecks um den Zylinder.
* **Punkt am Rohteil (antippen)** – beim Antippen zeigt das Bild alle Fangpunkte als kleine Punkte. Der Zeiger rastet
  im Umkreis von etwa 20 Bildpunkten ein:
  * Quader: Ecken, Kantenmitten, Flächenmitten (auch die seitlichen Flächen und die halbe Höhe).
  * Rundmaterial: Kreismitten der Stirnseiten und Randpunkte.
  * Umschalt halten: freier Punkt auf der Rohteil-Fläche.

  Der Punkt wird relativ zum Rohteil gespeichert und wandert mit, wenn Größe oder Aufmaß sich ändern. Dazu kommt ein
  Versatz X/Y/Z. Test `tests/ui-rohteilpunkt.cjs`.
* **Punkt am Modell (antippen)** – Punkt anklicken, rastet an Ecken, **Kantenmitten** und **Kreismitten** (Bohrung, Zapfen) ein – **von jeder Seite**: auch Bohrungen in Seitenwänden, schrägen Flächen und von unten. Gefangen werden nur sichtbare Punkte und echte Formkanten (wie im Bild gezeichnet), keine unsichtbaren Dreieckskanten.
  Ein Kreis oder Bogen (auch ein **Halbkreis** oder Teil einer Bohrung) ergibt seine Mitte – egal ob man auf den Rand, die
  Wand oder in die Bohrung hinein zeigt. **Gerundete Ecken**: Zeigt man auf die Rundung oder in die Nähe der Ecke, rastet
  der Punkt in der **gedachten scharfen Ecke** ein (die beiden Kanten verlängert) – für alle gerundeten Ecken des Modells.
  Der erkannte Kreis/Bogen ist im Bild **dick grün** hervorgehoben (beim Bogen der Rest des Kreises gestrichelt, bei der
  Ecke die verlängerten Kanten), daneben steht z. B. „Bogenmitte Ø33 mm“ bzw. „Ecke (verlängert) · R3“. Gesucht wird in
  waagerechten Schnitten knapp unter jeder Oberseite – unabhängig davon, wie die Flächen in der Datei aufgeteilt sind
  (STEP, STL, OBJ gleich). Umschalt halten = genauer Punkt ohne Einrasten.
  Bei einer Kreismitte liegt der Punkt auf der oberen Kante der Bohrung/des Zapfens. Z0 wahlweise vom Punkt, von der
  Ober- oder Unterseite des Rohteils (typisch: X/Y an der Bohrung, Z auf dem Rohteil). Der Punkt wird in
  Dateikoordinaten gespeichert und bleibt beim Drehen des Modells am selben Modellpunkt.
  **Schnittpunkt zweier Kanten** (08.11.2026): Statt eines Punkts eine **Kante** anklicken – sie wird orange markiert
  (die ganze gerade Kante, gestrichelt verlängert). Dann die **zweite Kante** anklicken: Wo sich die beiden Geraden
  schneiden, liegt der Nullpunkt – auch verlängert, z. B. die gedachte Ecke über eine **Fase** hinweg. Beim Darüberfahren
  zeigt ein weißer Punkt den Schnittpunkt. Parallele Kanten werden abgelehnt; liegen die Kanten nicht in einer Ebene,
  gilt die Mitte der kürzesten Verbindung (mit Hinweis). Esc wählt die erste Kante wieder ab; ein Punkt oder eine Ecke
  kann weiterhin direkt angeklickt werden. Test `tests/ui-pick.cjs`, Rechnung `tests/snapgeo.js`.
* **Modell: unten Mitte** und **Nullpunkt der 3D-Datei**, jeweils mit Versatz.
* Unten im Panel steht die Lage des Nullpunkts zur Rohteilecke vorne links oben. Ein Nullpunkt-Wechsel lässt die
  Bahnen gültig (nur die NC-Ausgabe ändert sich) – das steht seit 08.11.2026 auch im Panel. Ältere Projekte: der
  frühere „Versatz“ wird beim Laden in den Abstand von der Kante umgerechnet.
* **Was die Bahnen ungültig macht** (Status „Einstellungen geändert – neu berechnen“ bzw. „noch nicht berechnet“):
  Rohteil, Lage/Drehung des Modells, Rechengenauigkeit, Stützbolzen, Modifikationen (nur deren Bearbeitungen),
  Schnittwert-Preset (wenn sich Werte ändern) und seit 08.11.2026 auch der **Werkstoff** (bei Bearbeitungen mit
  gleichmäßiger Belastung, die den Vorschub nach dem Werkstoff senkt). Nur für den G-Code zählen: Nullpunkt, Kopien,
  Maschine/Postprozessor. Test `tests/ui-veraltet.cjs`.

## Aufspannungen – Teil wenden oder in beliebiger Lage neu einspannen

Für Teile, die von mehreren Seiten gefräst werden. **⇅ Aufspannung 2 anlegen** (im Baum unter den Operationen) dreht
Rohteil und Modell **zusammen** um 180° um X (vorne ↔ hinten), mit demselben Versatz. So spannt man das echte, schon
bearbeitete Teil umgedreht wieder ein.

Weitere Lagen gibt es in der Einrichtung unter **Aufspannungen** → „Neue Lage“:
- gewendet um X oder um Y;
- vordere, hintere, linke oder rechte Seite nach oben.

Jede neue Aufspannung (Knopf „+“ im Baum oder „+ Aufspannung“) bekommt eine eigene Lage. In jeder Aufspannung k > 1 kann
man die Lage ändern:
- **Weiterdrehen**: X 180°, Y 180°, Z 90° (auf dem Tisch);
- eine Seite nach oben kippen;
- **◩ Fläche nach oben**: eine Fläche des Modells anklicken; das Werkstück wird so gedreht, dass sie zur Spindel zeigt,
  auch schräg.

Rohteil und Lage im Rohteil stellt man in Aufspannung 1 ein. Die anderen folgen starr: Ein Quader bleibt achsparallel ein
Quader (Maße getauscht), ein Rundstab bleibt ein Rundstab. Schräg wird das Rohteil ein gedrehter Körper.

**Rohteil einer Aufspannung k > 1** (Einrichtung → „Rohteil dieser Aufspannung“, 05.11.2026): „Ausgangsmaterial“
- **Material nach den vorherigen Aufspannungen** (Standard, wie unten beschrieben);
- **wie das 3D-Modell (Teil schon fertig)**: Das Rohteil ist genau das Modell (Höhenkarte von oben, plus „Zugabe auf
  das Modell“ ringsum) – zum Nachschlichten oder um ein paar Zehntel ins Minus zu fräsen (dafür in der Operation beim
  Schlichten „Aufmaß seitlich/Boden“ negativ, z. B. −0,1). Rohteil-Box = Modell (+ Zugabe), Nullpunkt am Rohteil damit
  am Modell;
- **neuer Quader – Aufmaß um Modell**: ein anderes Stück Rohmaterial (Aufmaß X/Y je Seite, oben, unten).
Bei den beiden letzten rechnet die Aufspannung nicht mehr vom Material der vorherigen; folgende Aufspannungen rechnen vom
Material nach dieser. Gespeichert je Aufspannung (`sides[k].stockSrc`), Worker: `stockModel` (Höhenkarte + Zugabe).

* Im Baum wählt **A1, A2, A3 …** die Aufspannung. Jede hat eigene Operationen, einen eigenen Nullpunkt (nach dem
  Umspannen neu antasten) und ein eigenes NC-Programm (Name mit „Aufspannung k“).
* Jede Aufspannung rechnet **vom Material nach allen vorherigen**, und das in jeder Lage genau. Jede 3-Achs-Aufspannung
  j trägt nur von oben ab: Danach liegt das Material in ihrem Rahmen unter ihrer Höhenkarte Sj. Das Material vor
  Aufspannung k ist darum der Schnitt von Rohteil und allen {z_j ≤ Sj} (j < k). Das Ausgangs-Rohteil von k ist je Säule die
  oberste Stelle dieses Körpers: Es wird von oben in Schritten von höchstens einer Zelle gesucht und dann genau halbiert
  (`deriveStock` in `src/core/setups.js`, etwa 0,1–0,3 s). Was vorher ganz weggefräst wurde, ist frei; bis genau auf
  eine Fläche gefräst (unter 0,02 mm) zählt als frei.
* Ändert sich eine vorherige Aufspannung (Bahnen oder Lage), werden die folgenden als veraltet markiert. Beim Wechsel
  bleiben Bahnen gültig, solange ihre Grundlage gleich bleibt. Speichern/Laden behält alle Aufspannungen; ältere
  Projekte mit „Seite 2“ (Wenderichtung) werden zu Aufspannung 2 mit derselben Drehung.
* Code:
  - `addSide`, `switchSide`, `setTurn`/`turnSide`, `deleteSide`, `deriveSide` (Rohteil starr mitgedreht), `sideAffine`
    (Abbildung zwischen Aufspannungen) und `fromPrev` in `src/ui/app.js`;
  - Rechner: vorherige Aufspannungen werden leise eingerichtet, das Ausgangs-Rohteil kommt aus `deriveStock`.
* Tests `tests/setups.js`, `tests/ui-aufspannungen.cjs`, `tests/ui-sides.cjs`.

## 4-Achs-Bearbeitung (Drehachse A)

> **Achtung – Teststadium:** Die 4-Achs-Funktionen sind noch nicht umfassend erprobt. Jedes Programm zunächst mit
> ausreichendem Sicherheitsabstand über dem Werkstück und mit reduziertem Vorschub testen, den Not-Halt dabei stets in
> Reichweite halten. Die Nutzung erfolgt auf eigenes Risiko (siehe Haftungsausschluss im README).

Für die **Carvera Air mit 4.-Achs-Modul** (ohne Reitstock). Einrichtung → Maschine **„4-Achs“**. Das Teil liegt mit
seiner Achse auf der Drehachse (A dreht um X), Rundmaterial im Futter links, freies Ende rechts.

* **Modell** (seit 14.11.2026 auch bei 4-Achs): Größe der Datei, Dreiecke, **Maßstab (Einheit)** (cm/Zoll/m → mm).
* **Lage auf der Drehachse** (eigener Abschnitt seit 14.11.2026, entspricht „Ausrichtung“ bei 3-Achs):
  - **Drehachse im Modell**: Frezari schlägt die Achse vor, um die das Modell am rundesten ist (X/Y/Z der Datei),
    **Teil umdrehen** für andersherum.
  - **◧ Achse an Fläche**: Fläche anklicken. Planfläche → wird die rechte Stirnseite (zum freien Ende). Zylinder,
    Zapfen oder Bohrung → seine Achse wird die Drehachse **und** das Teil liegt mittig darauf (Kreis durch die Fläche;
    wichtig, wenn die Umgrenzung nicht mittig ist, z. B. Kurbelwelle: Hauptlager anklicken). Liegt die Achse schräg
    in der Datei, wird sie „frei (aus Fläche)“. Hinweis „Mitte: Achse der angeklickten Fläche …“ mit „Mitte zurücksetzen“.
  - **Drehung um die Drehachse** (°, Knöpfe ⟲/⟳ 90°, **◩ Fläche nach oben (A0)**): welche Seite bei A0 oben zur
    Spindel liegt – wichtig für Schruppen 3+1 (Seiten ab A0) und Flächen, die genau von oben gefräst werden sollen.
  - **Außermittig Y / Z** (mm, Richtung bei A0): Teil quer zur Achse verschieben (Exzenter, Hubzapfen). Normal 0.
  - **Zurücksetzen**: Achse neu vorschlagen, nicht umgedreht, nicht gedreht, mittig.
  Code: `placeOnAxis` (opt dir/center/off/angle), `faceAxis`, `fitCircle2` in rotary.js, `placeOpt` in rotjob.js.
  Ohne diese Einstellungen liegt das Teil genau wie vorher (Test tests/rotlage.js).
* **Drehachse und Rohteil**: Rundmaterial-Ø (aus dem Modell vorgeschlagen, Impeller: Ø54; ist das Teil dicker, bietet
  der Hinweis „Rundmaterial Ø … nehmen“ an), Zugabe rechts, Abstand Teil – Futter (dort wird abgestochen), Futter-Ø,
  Spannmutter-Ø (ER11: 16 mm), Rechengenauigkeit.
* **Werkstück-Nullpunkt (G54)**: Y0/Z0 = Mitte der Drehachse. **X0 an** der rechten Stirnseite des **Rohteils**
  (Vorgabe) oder des **Teils** (um „Zugabe rechts“ weiter links – z. B. zweite Aufspannung mit fertiger Stirnseite);
  wirkt auf G-Code, Einrichteblatt und das Nullpunkt-Kreuz im Bild. Dazu der X-Versatz der Maschine (unten).
* **Schruppen 3+1 – Schlichten** (seit 14.11.2026, eigener Reiter **„Schlichten“** wie bei Adaptiv): 3+1 schruppt im
  Raster der Einrichtung („Rechengenauigkeit Schruppen“, z. B. 0,2 mm) – Wände und Bohrungen bleiben dort bis etwa eine
  Zelle zu klein, auch mit Aufmaß 0 (Kolben: Bohrung Ø6 → Ø5,86). **Schlichten an**: je Seite nach dem Schruppen Wände
  und ebene Böden auf Fertigmaß, Bahnen exakt am 3D-Modell (Kolben: rundum Ø5,98–5,99; der Rest kommt von den Dreiecken
  des STEP-Netzes – mit „Aufmaß nach Schlichten seitlich“ −0,005 ausgleichbar). Gruppen wie bei Adaptiv: Was wird
  gefräst?, Schnittwerte Schlichten, Wände, Böden, Genauigkeit und Aufmaß. Es fehlen bewusst: eigener Schlichtfräser
  und eigene Drehzahl (kein Wechsel mitten in der 4-Achs-Operation), Ausgangszustand, Bohrungen ignorieren.
  Rundungen/Schrägen am Mantel bleiben standardmäßig aus (dafür Umfang/Flanken). **Schruppen aus** = nur Schlichten
  (vorher geschruppt). Die Grenze für Spannmutter und Futter gilt auch beim Schlichten: Wo die Mutter ans Material
  käme, bleibt Material stehen (Hinweis) – dann den Fräser weiter ausspannen.
* **Reiter 4-Achs der Operationen** (seit 14.11.2026 ergänzt): Schruppen 3+1 hat jetzt **Aufmaß seitlich / radial**
  (vorher fest 0,3 mm) und unter „Erweitert“ Gleichlauf, Kleinster Helix-Ø, Senkrechtes Eintauchen, Ebene Flächen
  erkennen, Rest ignorieren unter, Bahngenauigkeit und Abheben; Adaptiv 4-Achs Gleichlauf, Kleinster Helix-Ø,
  Senkrechtes Eintauchen und Bahngenauigkeit – wie bei den 3-Achs-Bearbeitungen.
  **Carvera Air (Makera Controller):** Y und Z der Drehachse kennt die Maschine selbst – „Set Work Origin“: nur
  **X-Offset** = Abstand rechte Kante Spindelstock (4.-Achs-Kopf) bis rechte Stirnseite des Rohteils, **Y-Offset 0**,
  „Auto Z Probe“ an (fester Tastpunkt). Der maschinenspezifische Wert ist **Rotational Z Offset** (Controller →
  Settings → Advanced, Werkseinstellung 23): stimmt der gefräste Ø nicht, um die halbe Abweichung ändern (größerer
  Wert = Teil kleiner) und neu starten. Im G-Code steht dafür nichts – Frezari gibt Y/Z immer ab Achsmitte aus.
  Y0 in Maschinenkoordinaten = `coordinate.anchor1_y` + `coordinate.rotation_offset_y` (Air ab Werk −203 + 82,5
  = **−120,5 mm**; je Maschine anders, auslesen in der Konsole mit `config-get sd coordinate.rotation_offset_y`).
  Neu einmessen (Community-Firmware, 3D-Taster): `M469.6` am Futterkörper.
  **X-Versatz (seit 13.11.2026):** Mit der Carvera Air kam ein Teil 0,52 mm zu lang (alles 0,52 mm zu weit links,
  im G-Code selbst steht X genau wie im Modell). Darum gibt es bei der Maschine „Makera Carvera Air“ die
  Einstellung **„X-Versatz der Maschine“ = 0,52 mm** – seit 14.11.2026 unter **Einrichtung → Werkstück-Nullpunkt**
  (vorher im NC-Fenster unter „Weitere Einstellungen der Maschine“). Nur in der 4-Achs-Einrichtung sichtbar und nur bei
  Maschinen, die die Einstellung haben (Carvera Air, C1). Alle X im Programm werden um diesen Wert zum freien Ende hin
  verschoben; steht als Kommentar im G-Code, das NC-Fenster nennt den Wert. Gespeichert wird er je Maschine im Projekt. Stimmt die Länge bei dir, auf 0 setzen. Carvera C1 und alle anderen Maschinen: 0. Dauerhaft an der
  Maschine: `config-set sd coordinate.rotation_offset_x <Wert>` (Air ab Werk 41,5).
* Die Werkzeugleiste zeigt dann nur die 4-Achs-Bearbeitungen:
  0. **Adaptiv 4-Achs** (Schaftfräser, empfohlen fürs Grobe, für jedes Drehteil): je Schicht wird der Mantel flach
     abgewickelt, darauf räumt das bewährte Adaptiv mit **gleichbleibender Umschlingung** aus (tief und schmal, keine
     Vollnut), dann wird die Bahn wieder um A gewickelt – X und A gleichzeitig. Zum Schluss ein Lauf auf Modell + Aufmaß.
     Details unten unter „Adaptiv 4-Achs“.
  0. **Schruppen simultan** (Schaftfräser): Schichten von außen nach innen, der Fräser zeigt auf
     die Achse. Je Schicht **Spirale** (X und A gleichzeitig, gleichmäßiger Schnitt) oder **Zeilen entlang X** (A schaltet
     weiter); „automatisch“ rechnet beide und nimmt die schnellere. Gefräst wird **nur, wo laut Rohteil (nach allen
     Operationen davor) noch Material steht** – leere Umdrehungen/Zeilen entfallen, kurze Luftstücke fährt er mit
     Verbindungsvorschub, Einstieg von der Seite im Freien, sonst als Rampe um die Achse. Der erste Umlauf jeder Schicht
     ist eine volle Nut (höhere Last als Adaptiv). Was der radiale Fräser unter verdrehten Schaufeln nicht erreicht,
     holt danach 3+1 (nur Rest) oder Flanken.
  1. **Schruppen 3+1** (Schaftfräser): je Seite (z. B. 4 × 90°) steht A still, das bewährte Adaptiv räumt von oben bis
     knapp unter die Achsmitte aus; das Rohteil wird von Seite zu Seite mitgeführt. A dreht nur oben (sicher).
     Spannmutter und Schaft fahren nie ins Material: wo nötig wird in Tiefenstufen geschruppt.
  2. **Umfang (Spirale)**: Fräser zeigt auf die Achse, das Teil dreht, X wandert je Umdrehung weiter – X, Z und A
     gleichzeitig. Direkt nach dem Schruppen mit Schaftfräser und Aufmaß = **Vorschlichten** (mehrere Spiralen von
     außen nach innen, höchstens „je Durchgang“ tief; Umdrehungen ohne Material werden übersprungen), sonst mit
     Kugelfräser = **Schlichten**.
  3. **Flanken** (Kugelfräser, `src/core/flank4.js`; mit flachem Fräser kommt ein Hinweis – er steht schräg zur Fläche und
     lässt Streifen stehen): schlichtet Schaufeln, Stege und Tragflächen ringsum. Das Teil wird in
     dichten Ringen geschnitten – **quer zur Achse** (lange Blätter wie Propeller) oder **auf Zylindern** (radiale
     Schaufeln wie Impeller); „Bahnen: automatisch“ wählt nach der Lage der Flächennormalen. Jeder Ring wird an seiner
     schärfsten Kante (Abströmkante) geöffnet, gleichmäßig abgetastet und abwechselnd hin und zurück gefahren; am
     Ringende wendet der Fräser auf einem kleinen Halbkreis statt mit einem Knick, über konvexe Kanten rollt die Kugel.
     Die A-Achse folgt der geglätteten Flächennormalen (Rauschen der Dreiecksnormalen fällt weg) mit einstellbarer Neigung
     (Vorgabe 5°); nur wo der Fräser sonst anstößt (Schaft, Mutter, Nachbarschaufel), sucht eine dynamische
     Programmierung den glattesten freien Winkelverlauf. Wo der Winkelschritt für die geradlinige Maschinenbewegung zu
     groß wäre, setzt Frezari Punkte ein; jede Verbindung wird innen geprüft (Modell und Schaft/Mutter gegen das
     Rohteil). Am Propeller (130 mm, zwei Blätter) ist die ganze Blattfläche ≤ 0,05 mm abgedeckt; unerreichbar bleibt nur
     der Streifen an der Nabe (Schaft). „Umlauf“: hin und zurück (Zickzack), ganz herum Ring für Ring oder als Spirale (kein Anhalten, A dreht nur in eine Richtung). Bei radialen Schaufeln fährt „Kopfkante mitfräsen“ kurze Bahnen quer über die Schaufelkante (Zylinderringe erreichen sie nicht).
     **Ringe um jede Schaufel** (Vorgabe bei „automatisch“ für Schaufeln auf einer Nabe, Impeller und Verdichterrad): Schichten
     in gleichem Abstand über der Nabe (Nabenverlauf im Meridianschnitt, an der Rückscheibe deren Vorderseite) – jede Schicht
     ist ein geschlossener Ring um die Schaufel (Vorderkante, Seite, Hinterkante, Seite) und folgt der Nabe bis an den Fuß
     (Zylinder enden über der höchsten Stelle der Nabe). Wo der Fräser nicht ganz um die Schaufel kommt (eng an der Nabe: bei
     4-Achs müsste der Schaft durch die Nachbarschaufel schwenken), fährt er die Schaufel ab dort seitenweise. **Nabe
     mitschlichten** (Haken, Vorgabe an): danach je Kanal zwischen zwei Schaufeln im Zickzack quer über den Grund; am Fuß
     bleibt eine Rundung mit dem Kugelradius. Flächen, die fast senkrecht zur Achse stehen (Stirn der Nabe), macht „Umfang“.
     **Ausgangszustand**: „automatisch“ rechnet vom Rohteil nach den Operationen davor, wenn davor geschruppt wird
     (3+1, Simultan, Adaptiv), sonst mit einem schon geschruppten Teil (Modell + „Aufmaß vom Schruppen“, Vorgabe 0,3 mm;
     Hinweis im Panel). So lässt sich auch nur schlichten, wenn woanders geschruppt wurde. Prüfung und Simulation
     schneiden das Rohteil vor der Operation genauso zu (`roughedRadii`/`clipMap`, Ergebnis `info.pre`).
     Fehlen Punkte, weil die Mutter am ungeschruppten Rohteil anstößt, sagt die Meldung das.
  4. **Gewinde 4-Achs** (seit 14.11.2026, vor dem Abstechen): Außengewinde auf einem runden Zapfen. Der Fräser steht
     senkrecht über der Drehachse (Y 0) und taucht mit der Spitze ein; das Teil dreht sich, X läuft je Umdrehung um die
     Steigung mit. Der Zapfen muss vorher auf den Außendurchmesser gefräst sein (Schruppen, dann „Umfang“).
     * **Gewindeart**: metrisch (M-Größen oder eigenes Maß für Feingewinde), Zoll UNC/UNF (Gänge pro Zoll), Whitworth
       55°, Trapez 30°, Flachgewinde, **eigenes Profil** (Flankenwinkel, Tiefe, Breite im Grund). Rechts/links, mehrgängig.
     * **Fräser**: jeder Fräser der Bibliothek. Frezari rechnet Profil und Fräserform gegeneinander: Passt der Fräser zu
       den Flanken (V-Fräser 60° im metrischen Gewinde, kegeliger Fräser 30° im Trapezgewinde, Schaftfräser im
       Flachgewinde), gibt es je Tiefe einen Durchgang (ist der Grund breiter als die Spitze: mehrere nebeneinander).
       Passt er nicht (schlankerer V-Fräser, Schaftfräser im Trapezgewinde, Kugel), wird die Nut je Tiefe in der Breite
       ausgeräumt, die Flanken entstehen in Stufen – mehr Durchgänge = feinere Stufen. Ein zu stumpfer oder zu breiter
       Fräser wird gemeldet. Die **Übersicht** im Reiter zeigt Tiefe, Kern-Ø, Zahl der Durchgänge und die Zustellungen.
     * **Spitzer Fräser**: Ist die Spitze schmaler als der Gewindegrund der Norm, fräst Frezari den Flanken nach tiefer,
       bis die Nut an der Flankenmitte stimmt (metrisch mit ganz spitzem Fräser: 0,76 × Steigung statt 0,54). Unter
       „Gewindegrund“ umstellbar auf Normtiefe mit ausgeräumtem Grund.
     * **Durchgänge**: Anzahl, Aufteilung abnehmend (gleicher Span je Durchgang, wie beim Gewindedrehen) oder
       gleichmäßig, Schlichtzustellung für den letzten Durchgang, Leerdurchgänge, Zustellung radial / an einer Flanke /
       wechselnd. **Flankenspiel** (+/−) macht die Nut breiter oder schmaler, wenn die Mutter nicht passt.
     * **Lage**: Anlauf (in der Luft vor dem Ende), Auslauf (Fräser hebt über einen Drehwinkel ab), Fräsrichtung zum
       Futter hin oder weg, Startwinkel. Geschnitten wird immer nur in einer Richtung.
     * **Reiter „Bereich“** (seit 15.11.2026): Hier legst du fest, wo das Gewinde liegt. Fünf Arten:
       **ab dem rechten Teil-Ende** (Beginn und Länge), **ab einer angeklickten Kante** (runde Kante am Ende, an einem
       Absatz oder einer Fase anklicken; dazu Länge, Richtung – automatisch dorthin, wo der Zylinder weitergeht – und
       Abstand von der Kante), **ganze angeklickte Zylinderfläche** (die ganze Länge der Fläche, mit Abstand am rechten
       und linken Ende, z. B. vor einem Bund), **zwischen zwei Kanten** (Anfang und Ende anklicken, mit Abständen) und
       **Werte** (X von … bis). Beim Anklicken übernimmt Frezari den Durchmesser (metrisch die passende M-Größe). Unten
       steht, von wo bis wo das Gewinde läuft; im Bild erscheint der Bereich als Band.
     * **Gewinde liegt: quer zur Drehachse** (seit 15.11.2026, Reiter „4-Achs“): für eine Bohrung oder einen Zapfen,
       der im rechten Winkel zur Drehachse steht. Im Reiter „Bereich“ die Wand der Bohrung oder den Zapfen anklicken –
       mehrere nacheinander möglich. Die Drehachse dreht jeden nach oben und bleibt stehen, dann fräst ein
       **Gewindefräser** das Gewinde mit X, Y und Z als Schraubenlinie (wie die 3-Achs-Operation „Gewinde“), innen und
       außen. Beim Umschalten wählt Frezari einen Gewindefräser aus der Bibliothek. Eigene Einstellungen (Gewinde,
       Drehrichtung, Gleichlauf, Durchgänge, Maßkorrektur, Länge). Ein Innengewinde braucht vorher das Kernloch
       (z. B. Ø5 für M6); ringsum muss schon geschruppt sein, sonst stößt der Fräser ins volle Material.
     * **Hinweise**: Rohteil dort noch dicker als der Außen-Ø, Modell hat einen anderen Ø, Fräser stößt an einen Bund,
       zu nah am Futter, Spannmutter käme ans Material (dann keine Bahn), steile Steigung macht die Nut breiter.
     * „Ergebnis prüfen“ prüft bei Gewinde Eilgang, Schaft/Mutter und Futter – nicht die Verletzung des Modells
       (das Gewinde schneidet gewollt in den glatten Zapfen).
  5. **Bohren 4-Achs** und **Helix 4-Achs** (seit 15.11.2026): Bohrungen **quer zur Drehachse**. Die Drehachse dreht
     jede Bohrung nach oben und bleibt stehen, dann arbeitet das Werkzeug wie bei den 3-Achs-Operationen „Bohren“
     (einfach, Tieflochbohren, Spanbruch, Anbohren) bzw. „Bohrung fräsen (Helix)“ (Schraubenlinie mit dem Schaftfräser,
     mehrere Kreise, Schlichtrunde, Maßkorrektur). Gedreht wird nur auf Sicherheitshöhe; Futter und Spannmutter werden
     je Bohrung geprüft (sonst wird die Bohrung ausgelassen, mit Hinweis, wie viel länger auszuspannen ist).
     * **Reiter „Bereich“ – Bohrungen wählen**: **⌕ Alle suchen** übernimmt alle Bohrungen des Modells, deren Achse im
       rechten Winkel zur Drehachse steht (Halbschalen aus STEP werden zusammengefasst, Zapfen, Rundungen und Senkungen
       nicht); **＋ Bohrung anklicken** (mehrere nacheinander, dieselbe Bohrung kommt nicht doppelt); **Bohrung von
       Hand** für Bohrungen, die es im Modell nicht gibt (z. B. Querbohrung in einer Welle): Abstand vom rechten
       Teil-Ende, Drehwinkel A, seitlicher Versatz, Ø, Tiefe ab der Oberfläche (die Oberfläche nimmt Frezari aus dem
       Modell). Die Liste zeigt je Bohrung Ø, A, X und Tiefe.
     * Wo die Bohrung offen ist, prüft Frezari am ganzen Modell (liegt das Teil nicht mittig, ist die Öffnung nicht
       immer das Ende weiter weg von der Achse).
     * **Von beiden Seiten bohren** (Reiter „Höhen“, nur Bohren): für Durchgangsbohrungen, z. B. quer durch eine Welle –
       erst bis 0,3 mm über die Mitte, dann A + 180° und von der anderen Seite, je mit zugegebener Spitze (voller Ø
       trifft sich in der Mitte). Bewährt bei langen Querbohrungen: der Bohrer verläuft weniger, kein Austrittsgrat.
       Sacklöcher bohrt Frezari weiter nur von oben (Hinweis).
     * Im vollen Rundmaterial bohrt der Bohrer ab der Rundmaterial-Oberfläche – vorher schruppen oder lang genug
       ausspannen. „Ergebnis prüfen“ prüft auch das Modell (außer bei Bohrungen von Hand – die gibt es im Modell nicht).
  6. **Abstechen** (immer zuletzt): Einstich links vom Teil, Zugabe am Teil einstellbar, Reststeg-Ø (0 = ganz durch –
     ohne Reitstock fällt das Teil ab). Kämen Mutter oder Futter ans Material, sticht Frezari nur bis zu einem Reststeg
     ab und sagt, wie viel länger der Fräser ausgespannt werden müsste.
* **Bereich** (Adaptiv 4-Achs, Schruppen simultan, 3+1, Umfang; seit 15.11.2026 im Reiter „Bereich“ wie bei den
  anderen Werkzeugen): **Bereich festlegen** – *ganzes Teil*, *ab einer angeklickten Kante* (nach rechts zum freien Ende
  oder nach links zum Futter, „bis zum Ende“ oder eine Länge), *zwischen zwei Kanten*, *so weit, wie eine angeklickte
  Fläche reicht* (jede Fläche, auch eben) oder *X von … bis (Werte)*. Kanten: runde Kante um die Achse, sonst die nächste
  Stufe neben dem Klick, bei kantigen Teilen die angeklickte Stelle. Gespeichert wird der Abstand vom rechten Teil-Ende.
  **Zugabe rechts/links** (+ größer, − kleiner) und **Fräser bleibt** ganz innerhalb / mit der Mitte auf der Grenze /
  bis ganz über die Grenze (wie bei den 3-Achs-Bereichen). Unten steht, von wo bis wo der Bereich geht. Beim Umstellen
  auf „Werte“ übernimmt Frezari den bisher gewählten Bereich. **Tiefe begrenzen** durch *Tiefe vom Rundmaterial* oder
  *kleinsten Durchmesser* (auch am Modell anklicken: Zylinderfläche um die Achse). Der Bereich ist im Bild als blaues
  Band zu sehen, die Tiefengrenze orange. Außerhalb bleibt das Rohteil nachweislich unberührt (Test). Alte Projekte mit
  „Ganzes Teil“ aus öffnen als „Werte“. Der Haltesteg steht jetzt im Reiter „4-Achs“ (Gruppe „Haltesteg“).
* **Prüfen**: rechnet alle 4-Achs-Operationen nach – Modell nicht verletzt (Eindringtiefe mit Schaft und Mutter),
  kein Eilgang im Material (Schruppen je Seite im feinen Höhenraster), Schaft/Mutter frei, Futter frei.
* **Simulation**: das Teil steht, der Fräser kreist (im Teilrahmen); das Rohteil wird laufend nachgeführt.
  Das Bild zeigt genau, was gefräst wurde (seit 04.12.2026): Taschen und Durchbrüche mit senkrechten Wänden, auch wenn
  ein Strahl von der Achse aus mehrere Taschen kreuzt (bis zu 4 Lücken je Strahl), und Schnitte von Kugel-, V- und
  Bohrfräsern seitlich unter Überhänge (Flanken, Bohren). Geprüft je 4-Achs-Operation gegen eine Nachrechnung jeder
  Fräserstellung (`tests/radsim.js`). Die Bahnen und die Prüfung rechnen weiter vorsichtig mit einer Lücke je Strahl
  (zeigen eher zu viel Material). Beim Abspielen wird nur neu gebaut, wo der Fräser war (Abschnitte längs der Achse
  und im Winkel, auf alle Kerne verteilt); das Tempo wird bis etwa 200× gehalten.
* **NC-Code (Carvera Air)**: A positionieren wie der offizielle Makera-Post (`G53 G0 Z-2.`, `G92.4 A… R0`, `G0 A…`),
  keine Bögen bei Drehbewegung. Vorschub mit A wird so umgerechnet, dass die Firmware (rechnet den A-Weg am Umfang
  + 30 mm) die gewünschte Schnittgeschwindigkeit fährt – gemessen als Weg der Fräserspitze am Teil (im Teilrahmen).
* „Gleichmäßige Belastung“ (alle 4-Achs-Operationen, Vorgabe an): Die fertige Bahn läuft durch die Rohteil-Simulation;
  wo der Fräser mehr Material je Minute abtragen würde als eingestellt (Zustelltiefe × seitliche Zustellung bzw.
  Bahnabstand × Vorschub; „Flanken“: Bahnabstand × „Größte Schnitttiefe“), fährt er dort langsamer (bis 5 % des
  Vorschubs, 15 % Spielraum). Ein Hinweis nennt Weg und Mehrzeit.
* **Schnelle Wege nie durch Material** (alle 4-Achs-Operationen, immer an, seit 12.11.2026): Verbindungen, Eintauchen
  und Eilgänge, die laut genauer Rohteilkarte Material berühren, fahren dort höchstens mit dem Schnittvorschub; ein
  Eilgang wird an der Stelle zur Vorschubbewegung (Hinweis „Sicherheit: … Stücke … mit Schnittvorschub“). Grund: Das
  Raster beim Rechnen hält schmale Grate am Zellrand schon für weg. Laufbuchse (Messing, Ø2, Schruppen 3+1): Eilgang 1 mm
  über der Ebene durch einen 1 mm hohen Rest in der großen Tasche (A180), Verbindungen mit 1400–1600 mm/min durch
  0,3 mm Wand – zwei Fräser gebrochen. Jetzt ~100 Stücke (36 mm Weg) mit 300 mm/min, Laufzeit +0,1 min. Test:
  `tests/rotload.js` (alle Operationen am Impeller und die Laufbuchse `tests/data/laufbuchse.obj`).
* 4-Achs Adaptiv: Rest, den eine Schicht stehen ließ (z. B. an der Naht), wird vor der nächsten Schicht nachgearbeitet;
  der Schlusslauf geht dort, wo mehr als die Zustelltiefe über ihm steht (enge Lücken, Nut am Steg), in Zustelltiefen
  hin und her hinunter, statt alles auf einmal zu nehmen.
* Wurzelrundungen, die der Kugelfräser nicht erreicht, bleiben stehen (Hinweis „nicht erreichbar“).

Impeller (Ø53 × 38, 5 Schaufeln), Schruppen Ø3,175 / Schlichten Kugel Ø2, Ausspannlänge 18: siehe `PLAN-4-Achs.md`
(Stand und Messwerte).

### Haltesteg beim Schruppen (4-Achs)

Reiter „4-Achs“, Gruppe „Haltesteg“ (bis 15.11.2026 im Reiter „Bereich“) bei *Schruppen 3+1*, *Schruppen simultan* und *Adaptiv 4-Achs*: **Haltesteg stehen lassen** mit
**Steg-Seite** (links = Futter, rechts = Reitstock, beide) und **Steg-Ø**. Neben dem Teil bleibt ein runder Zapfen
stehen, an dem das Teil hängt, bis es geschlichtet und abgestochen ist; auf der anderen Seite wird bis zur Achse
ausgeräumt. Mit Steg links fräst „Ganzes Teil“ bis kurz vor das Futter (Spannmutter bleibt davor). Der Steg zählt beim
Schruppen wie Modell; das Aufmaß ist abgezogen, nach dem Schruppen steht genau der Steg-Ø (bei 3+1 mit 4 Seiten bleibt
ein Quadrat um den Steg).

### Adaptiv 4-Achs (abgewickelt)

Bewährtes Vorgehen aus der Industrie (Fusion 360 „Wrap“ beim 2D-Adaptiv, Mastercam „Achsersetzung“), hier Schicht für
Schicht auf dem Radius der jeweiligen Schicht – damit passt es für jedes Drehteil (Welle, Nocken, Laufrad).

* **Abwickeln**: Je Schicht (Radius z) wird der Mantel flach gelegt: x bleibt, v = ρ · A. Darauf läuft dasselbe Adaptiv
  wie im 3-Achs-Betrieb (gleiche Umschlingung, unten bleiben, Helix/Rampe, Wandumlauf), danach wird jede Bahn zurück um A
  gewickelt. Maßstab ist die **Oberkante der Schicht**: dort stimmt die Umschlingung genau, weiter innen greift der
  radial stehende Fräser weniger – nie mehr als eingestellt.
* **Exakt gegen das Modell**: Die erlaubten Fräserstellungen kommen aus exaktem Absenken je Drehwinkel (mit Schaft und
  dem seitlichen Aufmaß, Gitter so fein, dass das Aufmaß auch zwischen den Gitterpunkten gilt). Spannmutter und Schaft
  werden je Schicht gegen den Rohteil-Stand gesperrt.
* **Schichten**: Hauptschichten tief (Vorgabe 2 × Ø, höchstens 90 % der Schneide), dazwischen **feine Zustellung**
  (Vorgabe ⅓ davon) nur dort, wo die tiefere Schicht nicht hinkam. Dünne Schichten fräst Frezari mit gleichem
  Spanquerschnitt breiter (höchstens ½ Ø) und passt den Vorschub nach der Spanausdünnung an. Vorschub-Vorgabe:
  Vollschnitt-Vorschub × Spanausdünnung (bei 10 % Ø etwa × 1,67).
* **Naht bei 360°**: Die Werkzeugmitte bleibt vor der Naht, das Material dahinter gilt als Wand (so wie es wirklich ist);
  einen zweiten Durchgang mit um 180° versetzter Naht für den schmalen Streifen. Kein doppeltes Bild, keine Luftfahrten.
* **Ausgleichslauf auf Schrupp-Aufmaß** (früher „Schlusslauf“, gehört zum Schruppen, an; unter „Alle“): eine Bahn auf
  Modell + Schrupp-Aufmaß nimmt Stufen und die Keile an radialen Flanken mit, bringt den Haltesteg auf Maß und räumt freie
  Bereiche bis zur Tiefe aus. Hintergrund: Ein radial stehender Schaftfräser berührt eine radiale Wand zuerst unten – nach
  oben bleibt ein dünner Keil, je dicker die Schicht, desto größer. Außerdem sieht eine Schicht genau auf einer runden
  Fläche diese wegen der Facetten des Modells als Wand (ohne Ausgleichslauf bliebe sie bis 0,6 mm zu hoch).
* **Schlichtlauf am Modell** (04.12.2026, Standard **aus**): danach ein eigener Lauf mit **eigenem Aufmaß** (leer = wie
  beim Schruppen, 0 = auf Maß), eigenem **Bahnabstand** (Spirale: Schritt in X pro Umdrehung; leer = 40 % Ø) und eigenem
  **Vorschub** (leer = aus dem Adaptiv-Vorschub umgerechnet, nie schneller als bei 40 % Ø). Er läuft auf dem Stand nach
  dem Ausgleichslauf und nimmt nur noch den Unterschied der Aufmaße und die Rillen ab. Gleiches Aufmaß und gleicher
  Bahnabstand wie der Ausgleichslauf: Er entfällt (nichts zu tun).
* **Nachprüfung jeder Bewegung** gegen die Rohteil-Karte (genau wie „Ergebnis prüfen“): Überfahrten, die Material
  streifen würden, gehen auf Sicherheitshöhe; ein Eilgang hinunter mit Kontakt wird bis knapp darüber Eilgang, der Rest
  Eintauchen mit Vorschub; Verbindungen dürfen wie im 3-Achs-Kern nur tangential streifen (≤ ½ Rasterzelle).
* **Rohteil-Karte mit Lücke** (radiales Dexel-Modell): Je Strahl merkt sich Frezari Sockel und – wenn der Fräser einen
  Strahl in der Mitte durchschneidet – die stehen gebliebene Spitze. Vorher galt so ein Strahl als voll; Folgeoperationen
  fuhren dann Luft, und Berührungen nur des unteren Teils eines Strahls wurden übersehen (jetzt korrekt).

Gemessen (16.10.2026, Schaftfräser Ø3,175 × 12, Ausspannlänge 18, Alu, bis Modell + 0,3 mm, Kette mit Vorschlichten):

| Teil | Adaptiv 4-Achs + Vorschlichten | Schruppen simultan + Vorschlichten |
|---|---|---|
| Impeller (Ø54) | **89 min** | 136 min |
| Turbolader-Verdichterrad T28 (Ø59 in Ø60) | **93 min** | 132 min |

Alle Bahnen geprüft: Modell nicht verletzt, kein Eilgang im Material, Schaft/Mutter und Futter frei. Beim Verdichterrad
begrenzt die Spannmutter (Ø16, Ausspannlänge 18) die Tiefe nahe der Rückwand – längerer Fräser bzw. mehr Ausspannlänge
erreicht mehr. Unter stark verdrehten Schaufeln kommt ein radial stehender Fräser grundsätzlich nicht hin (dafür baut die
Industrie 5-Achs); das meldet Frezari als Rest.

## Modifikationen M1, M2 … (Flächen bis zum Rohteil verlängern)

Für Teile, die beim Fräsen an einem Steg hängen bleiben oder später daran gegriffen werden sollen.
1. Einrichtung → **Modifikationen** → **+ Modifikation**. Im Baum erscheint „M1 · Modifikation“, und das Anklicken
   startet sofort.
2. Ebene Flächen des Modells anklicken, z. B. eine Flanschfläche, auf jeder Seite. Jede wird entlang ihrer Richtung bis
   zum Rohteilrand verlängert und erscheint türkis.
   - Ein Klick in eine Öffnung (Bohrung, Vertiefung, auch durch eine Durchgangsbohrung) füllt sie.
     **Alle Öffnungen füllen** füllt alle auf einmal.
   - Nochmal klicken nimmt eine Fläche oder Füllung zurück.
3. Im Eintrag der Modifikation gibt es außerdem:
   - je Fläche die **Länge** in mm (leer = bis zum Rohteilrand; über das Rohteil hinaus geht sie nie);
   - **Baut auf** (Original oder eine andere Modifikation);
   - **+ darauf aufbauend** (z. B. M2 = M1 + weitere Flächen);
   - Umbenennen und Löschen.
4. In jeder Bearbeitung, Reiter **Bereich** → **Rechnen mit**: Original, M1, M2 …
   In der Liste der Operationen steht neben der Werkzeugnummer ein kleines Kästchen: **M1** (gold) = rechnet mit
   dieser Modifikation, **Orig.** (grau) = mit dem Original – so sieht man auf einen Blick, ob der Körper stimmt.
   - Mit M1 bleibt der Steg stehen.
   - Mit Original wird bis ans echte Teil gefräst, der Steg also weggefräst.

Eine Modifikation hängt am Modell, nicht an der Aufspannung: Wird das Teil gewendet, dreht sie mit. Ändert man sie,
rechnen nur die Bearbeitungen neu, die sie benutzen. „Ergebnis prüfen“ misst Verletzungen immer am echten Teil.
Ältere Projekte mit „Haltekörper“ werden beim Öffnen zu M1. Test `tests/ui-halt.cjs`.

## Modell skalieren (Knopf an der Seite, seit 02.12.2026)

Der Knopf unter „Rohteil im Bild verschieben“ öffnet das Fenster **„Modell skalieren“** (wie im Orca Slicer): je Achse
X, Y, Z ein Feld **Skalierung in %** und ein Feld **Größe in mm** – beides eingebbar, z. B. „X = 75 mm“. Mit dem Haken **„Alle Achsen gleich“** (Standard) ändert eine Eingabe alle drei im gleichen Verhältnis; ohne Haken jede
Achse einzeln (z. B. nur in Z dicker). X, Y, Z sind die Achsen im Bild – auch wenn das Modell gedreht ist (bei schräger
Drehung die nächstliegenden Achsen der Datei, mit Hinweis). „Zurücksetzen (100 %)“. Gilt für das Modell in allen
Aufspannungen und der Aufnahme, wird daher nur in der ersten Aufspannung eingestellt. Gespeichert im Projekt (das Netz
der Datei bleibt unverändert, dazu die Faktoren), Rückgängig möglich. Unabhängig davon: „Maßstab (Einheit)“ (Zoll, cm).

## Rohteil drehen und verschieben, Messen

* **Rundmaterial liegend:** Rohteil „Zylinder“ → **Lage**: stehend, liegend entlang X oder liegend entlang Y (Mantel
  oben, gewölbte Oberseite; Länge statt Höhe). Mit „Drehung um Z“ zusätzlich in jedem Winkel.
* **Rohteil drehen wie das Modell:** Einrichtung → Rohteil → „Rohteil drehen“ X/Y/Z 90° und „Rohteil um X/Y/Z“
  (beliebige Winkel, Reihenfolge X, Y, Z). Quader und Zylinder werden echt schräg gerechnet (Oberseite im Raster,
  Simulation, Anzeige); die Oberkante bleibt bei „Über Modell-Oberkante“. Planen fährt nur, wo Material ist (nicht im
  Quader um ein rundes oder gedrehtes Rohteil). Ragt das Modell heraus, kommt eine Warnung. „Modell im Rohteil drehen“
  (Lage-Gruppe) dreht dagegen die Maschinenachsen mit.
* **Rohteil im Bild verschieben/drehen:** Knopf ✥ links am Bildrand (unter dem Lineal) – Pfeile zum Ziehen; in der
  Einrichtung „⟳ Im Bild drehen“ zeigt einen Ring, mit dem man das Rohteil um Z dreht (5°-Schritte).
* Einrichtung → **Lage: Modell im Rohteil**: ⟲/⟳ 90°, freier Winkel, Pfeile/Ring im Bild – oder den **Abstand vom Modell
  zu jeder Rohteilkante** eingeben (links, rechts, vorne, hinten, oben, unten). Das verschiebt das Rohteil, seine Größe
  bleibt (Gegenseite ändert sich mit). **Ausrichten:** „⌖ Mittig“ (X, Y und Z – bei Rundmaterial auf die Achse),
  „Mitte X/Y/Z“ einzeln, bündig links/rechts/vorne/hinten, „Oben bündig“/„Unten bündig“. Ragt das Modell heraus, kommt
  eine Warnung – bei Rundmaterial und gedrehtem Rohteil genau geprüft (Ecken außerhalb des Kreises), nicht nur am Quader.
* **Messen** (Taste M): zwei Punkte anklicken. Gemessen wird am Modell, das durchsichtige Rohteil ist kein Hindernis.
  Der Punkt rastet ein an:
  - Ecken, Kantenmitten, Kanten;
  - Kreismitten an Rand, Wand und Öffnung;
  - dem Boden von Bohrungen und Senkungen („Kreismitte Boden“);
  - außerhalb des Modells an Ecken und Mitten des Rohteils.
  Die Fangarten lassen sich im Messfenster einzeln abschalten; Umschalt halten misst ohne Einrasten.
  Angezeigt werden:
  - Abstand, ΔX/ΔY/ΔZ, Abstand XY;
  - Durchmesser mit Tiefe der Bohrung bzw. „durchgehend“;
  - bei zwei angeklickten Flächen der Flächenabstand (parallel: Wandstärke, Taschenbreite, Tiefe) oder ihr Winkel;
  - bei einer Fläche der Abstand senkrecht dazu.

  **Punkte, Kanten und Flächen** (08.11.2026): Angeklickt wird ein *Ding* – ein Punkt (wie oben), eine **Kante**
  (die ganze gerade Kante, orange markiert, gestrichelt verlängert) oder eine **ebene Fläche** (die ganze Fläche wird
  grün). Eine gewölbte Fläche zählt als Punkt. Je Ding steht im Fenster das Wichtigste: Kante mit **Länge** (und
  Steigung, wenn schräg), Fläche **waagerecht/senkrecht** oder ihre **Neigung**. Zwischen zwei Dingen:

  | Angeklickt | Ergebnis |
  |---|---|
  | Punkt – Punkt | Abstand, ΔX/ΔY/ΔZ, Abstand XY |
  | Punkt – Kante | Abstand senkrecht zur (verlängerten) Kante |
  | Punkt – Fläche | Abstand senkrecht zur Fläche |
  | Kante – Kante | parallel: Abstand der Kanten; sonst Winkel und Schnittpunkt bzw. kürzester Abstand (windschief) |
  | Kante – Fläche | parallel: Abstand; sonst Winkel und Durchstoßpunkt |
  | Fläche – Fläche | parallel: Abstand (Wandstärke, Nutbreite, Stufenhöhe); sonst Winkel |
  | Kreis – Kreis | zusätzlich **Rand zu Rand** (Steg zwischen zwei Bohrungen) |
  | Kreis – Kante/Fläche | zusätzlich **Rand bis Kante/Fläche** (Wandstärke neben einer Bohrung) |

  Liegen die beiden Dinge aufeinander (zweimal dieselbe Fläche, Punkt auf der Fläche, Kante in der Fläche), zeigt
  Frezari den Abstand der beiden Klickpunkte – so misst man auch zwischen zwei Stellen einer Fläche. Die kürzeste
  Verbindung wird als Linie gezeigt, im Bild steht der Abstand bzw. der Winkel. Der dritte Klick beginnt neu.
  Rechnung `src/core/measure.js` (Test `tests/measure.js`), Oberfläche `tests/ui-messen.cjs`.

## Wege und Belastung (automatisch)

- **Luftschnitte schneller**: Wo die Simulation auf mindestens 5 mm keinen Abtrag findet (1 mm Abstand vor und nach dem
  Material), läuft die Bahn im Verbindungsvorschub statt im Schnittvorschub (wie „Feed Optimization“ in Fusion).
  Beim Schruppen zählen auch hauchdünne Reste als Luft, solange die Abtragsrate im Verbindungsvorschub höchstens 20 % der
  eingestellten Last erreicht. Schlichten (Parallel, Wasserlinie, Schlichten im Adaptiv usw.) und Kontur beschleunigen nur,
  wo der Fräser mindestens 0,3 mm von jeder Fläche entfernt ist. An fertigen Flächen, beim Leerdurchgang und am Haltesteg
  bleibt es beim Schlichtvorschub: Stünde dort in Wirklichkeit noch etwas, schnitte der Fräser sonst im Eilgangtempo.
  Abschaltbar je Operation über `airFeed: false`.
- **Parallel genau am Netz**: Parallel senkt den Fräser direkt auf die Dreiecke des Modells ab (wie Wasserlinie und Ecken),
  nicht auf das Raster. Zwischenpunkte werden gesetzt, bis die Gerade an Mitte und Vierteln höchstens die halbe Genauigkeit
  abweicht; das Weglassen überflüssiger Punkte nutzt die andere Hälfte. Wo eine Kante steiler ist, als sich teilen lässt
  (Bohrungsrand), fährt die Bahn über Eck: erst waagerecht auf der sicheren Höhe, dann senkrecht. Test
  `tests/schlicht-mass.js` prüft gegen das Netz, dass nichts mehr als die Genauigkeit ins Teil geht.
- **Prüfung an Kanten**: Meldet das Raster eine Verletzung, misst „Ergebnis prüfen“ das Modell in der Zelle genau nach
  (vier Punkte ¼ Zelle neben der Mitte). Liegt die Zellmitte nur genau auf einer Wand oder Außenkante, zählt das nicht
  mehr als Verletzung (`cellEdgeOk` in finish.js).
- **Hinweis Eintauchvorschub**: Ist der Eintauchvorschub mehr als 1,5-mal so hoch wie der Schnittvorschub, meldet die
  Bearbeitung das (die Einstellung bleibt).
- **Vorschub an der Schneide in Innenkreisen**: Helix-Bohrung und runde Innenkonturen fahren die Mitte mit r/(r+R)
  des Vorschubs, damit die Schneide den eingestellten Vorschub hat (Gewinde innen ebenso, außen r/(r−R) schneller).
- **Kürzeste Reihenfolge der Bohrungen**: nächster Nachbar + 2-opt (Bohren, Gewinde, Helix).
- **Wasserlinie**: Anfahrbogen von der freien Seite statt senkrecht durch das Wandaufmaß; bei dickem Material schräg
  entlang der Bahn hinein; Splitter unter R/2 entfallen.
- **Kontur**: Einstieg dort, wo am wenigsten Material über der Bahn steht; liegt beim Ebenenwechsel eine freie Stelle
  näher als die Rampe lang wäre, fährt der Fräser in der Nut dorthin und senkt im Freien ab.
- **Exakte Wandlage**: Punkte werden senkrecht zur (geglätteten) Kontur an die Wand gelegt, Reihenfolge entlang der
  Kontur bleibt erhalten – kein Vor-und-zurück mehr in kleinen Bohrungen.
- **Einrichteblatt** (NC-Fenster): druckbare HTML-Seite mit Maschine, Werkstoff, Rohteil, Nullpunkt, Werkzeugen
  (T-Nummer, Ø, Schneidenlänge, Ausspannlänge, tiefstes Z) und Operationen (Drehzahl, Vorschub, Zustellung, Zeit, Hinweise).

## Stützbolzen (Teil am Rohteil halten)

Einrichtung → **Stützbolzen**: Quader oder Zylinder vom Teil waagerecht nach außen bis zum Rohteilrand. Das Teil
bleibt daran hängen, z. B. ein Propeller, der von beiden Seiten gefräst wird. Alle Bearbeitungen behandeln die Stützen
wie einen Teil des Modells – keine Bahn fräst hinein; die Fase sucht keine Kanten an ihnen. Zum Schluss heraussägen.

- **⚙ Automatisch setzen**: so viele Stützen wie „Anzahl“, an den am weitesten außen liegenden Stellen des Umrisses
  (beim Propeller die Blattspitzen, Richtung von der Mitte = Flächenschwerpunkt von oben), sonst gleichmäßig rundum.
  Höhe mittig im Teil an der Ansatzstelle, höchstens so dick wie das Teil dort.
- **⊕ Im Bild setzen**: Stelle am Teil anklicken (mehrmals für mehrere), Stütze nach außen bis zum Rohteilrand.
- Jede Stütze anklicken: Form, Länge, Breite/Ø, Höhe, Lage Z, Richtung, „Ins Teil hinein“ ändern; ✕ entfernt sie.
- Weitere Aufspannungen: die Stützen von Aufspannung 1 drehen mit.

## Fräser-Bibliothek

Alle Fräser werden automatisch dauerhaft gespeichert („Meine Fräser“ und „Standardsatz“). Jedes Maß hat einen
Buchstaben (D Durchmesser, L Schneidenlänge, R Eckenradius, d Spitzen-Ø, α Winkel, β Kegelwinkel, Ds Schaft-Ø,
A Ausspannlänge, Z Schneiden); die Zeichnung daneben markiert das gewählte Maß.

### Schnittwert-Presets (Holz, Aluminium, Stahl …)

Jeder Fräser hat **je Preset eigene Schnittwerte** (Drehzahl, Vorschub, Eintauch-, Rampenvorschub). Ab Werk gibt es
**1: Holz** (Hartholz), **2: Aluminium**, **3: Stahl** (Baustahl, sehr vorsichtige Werte).
- **Wählen:** Einrichtung → „Werkstoff & Rechnung“ → **Schnittwerte**: Preset 1, 2, 3 … Der Werkstoff kommt mit
  (Grundlage für Zustellungen). Beim Wechsel bekommen **alle Operationen** (alle Seiten, Aufnahme) die Werte ihrer
  Fräser aus dem neuen Preset → danach neu berechnen. Das aktive Preset steht im Baum neben „Werkzeuge“.
- **Einstellen:** Fräser-Bibliothek (oder Knopf „Presets bearbeiten …“) → Fräser wählen → „Schnittwerte je Preset“:
  Preset wählen (✓ = Preset des Projekts), Werte eintragen. Ohne eigene Werte zeigt Frezari den Vorschlag aus dem
  Werkstoff des Presets (Hinweis darunter); sobald man einen Wert ändert, ist er für diesen Fräser gespeichert.
- **In der Operation** (06.12.2026): Reiter „Werkzeug“ → Schnittwerte → Feld **Preset** – dieselbe Auswahl wie in der
  Einrichtung (gilt fürs ganze Projekt). Trägt man dort eigene Werte ein, erscheint **„Im Preset „…“ speichern“**: Der
  Knopf schreibt Drehzahl, Vorschub, Eintauch- und Rampenvorschub der Operation als Werte dieses Fräsers ins Preset
  (dauerhaft in der Fräser-Bibliothek). Andere Operationen mit dem Fräser, die noch den alten Preset-Wert hatten, ziehen
  mit. Stimmen die Werte mit dem Preset überein, steht dort „Werte wie im Preset“. 4-Achs-Adaptiv: gespeichert wird der
  Vorschub ohne Spanausdünnung.
  „Vorschlagen“ setzt alle vier Werte aus dem Werkstoff.
- Ändert man einen Wert im Preset des Projekts, ziehen Operationen mit, die noch den alten Wert haben. **Selbst in der
  Operation geänderte Werte bleiben** – bis man das Preset wechselt.
- **Neue Operation / Fräser wechseln:** Werte aus dem Preset (vor gemerkten Werten). Schlichten mit eigenem Fräser:
  dessen Werte aus dem Preset.
- **Preset verwalten** (eingeklappt unter den Werten): Name, Werkstoff, „+ Neues Preset“, „Preset löschen“.
- Gespeichert: Liste im Programmordner (`schnittwerte`), Werte je Fräser mit der Bibliothek (`werkzeuge`, Feld `cuts`),
  das gewählte Preset im Projekt. Ältere Bibliothek: selbst geänderte Fräserwerte kommen ins Preset des zuletzt
  benutzten Werkstoffs, unveränderte bleiben Vorschlag. Älteres Projekt: Preset mit seinem Werkstoff, sonst
  „nur Werkstoff (berechnet)“ wie bisher. Test `tests/ui-presets.cjs`.

## Adaptiv: unten bleiben statt abheben

Bevor der Fräser zur nächsten Bahn abhebt, sucht Frezari einen Weg **auf der aktuellen Höhe** durch schon freigeräumte
Bereiche (Wegsuche auf einer groben Karte, danach genaue Prüfung mit dem Fräserkreis gegen den aktuellen Rohteil-Stand
und gegen das Bauteil mit Aufmaß). Genommen wird er, wenn er höchstens 25 % länger dauert als Abheben, Rüberfahren und
Absenken. Tangentiales Entlangfahren an einer eben gefrästen Wand zählt nicht als Schnitt. Verbindungen, die mehr als
nur tangential Material streifen, fahren an dieser Stelle mit **Schnittvorschub** statt Verbindungsvorschub (Sicherheit,
1 mm Abstand davor und danach), der Rest der Verbindung bleibt schnell.
Gemessen (16.10.2026): Rückdeckel 220 → 45× Abheben, 11,7 → 10,9 min; Pleuel 129 → 42× Abheben (19,0 min, etwas
langsamer, weil streifende Verbindungen jetzt mit Schnittvorschub fahren); Prüfteil Ø3,175 gegenüber „immer abheben“
1048 → 49×, 80 → 67 min. Abschalten: „Unten bleiben bis“ = 0. Test `tests/staydown.js`.

## Rechengeschwindigkeit (Rust-Kern und alle Prozessorkerne)

Die rechenintensivsten Stellen laufen in einem **Rechenkern in Rust**, übersetzt nach WebAssembly
(`src/core/kern.wasm`, eine Datei für Linux, Windows und Mac). Dazu gehören:

- **Werkzeug gegen Dreiecksnetz:** Wandlage, Absenken, Schlichten, Fase und 4-Achs.
- **Rohteil-Abtrag:** Belastungsprüfung, Rohteil nachführen, Prüfen und Simulation.

Der Kern rechnet dieselben Formeln wie die JavaScript-Fassung, nur etwa 4× schneller. Die Bahnen sind
bitgenau gleich; geprüft in `tests/kern.js`.

**4-Achs-Rohteilkarte auf allen Kernen** (seit 04.12.2026, `src/core/radpar.js`, `src/worker/rad-worker.js`): Das
Abfahren der Rohteilkarte (Rohteil nachführen, Lastprüfung, Simulation) teilen sich alle Kerne über gemeinsamen
Speicher (`SharedArrayBuffer`; dafür sendet `app://` die Kopfzeilen COOP/COEP/CORP). Jeder Kern übernimmt Fenster aus
32 Scheiben; jede Zelle sieht alle Fräserstellungen in derselben Reihenfolge – bitgenau dasselbe wie der Reihe nach
(`tests/radpar.js`). Projekt des Nutzers (3+1, 984 473 Bewegungen): 222 s → 43 s. Dieselben Hilfs-Worker bauen beim
Abspielen die Bild-Abschnitte der Simulation (`src/core/radmesh.js`).

Unabhängige Ebenen verteilt ein **Rechner-Pool** auf alle Prozessorkerne bis auf einen (einstellbar unter
Einstellungen → Rechnen). Das gilt für die Wasserlinie, die Schlicht-Geometrie und das Adaptiv-Ausräumen. Die
Aufteilung ändert das Ergebnis nicht: parallel kommt dieselbe Bahn heraus wie der Reihe nach.

| Prüfteil, Raster 0,2 mm (12 Threads) | vorher | jetzt |
|---|---|---|
| Wasserlinie (Kugel Ø3) | 14,8 s | 1,6 s |
| Adaptiv mit Schlichten (Ø6) | 8,0 s | 2,0 s |
| Kontur | 2,4 s | 0,8 s |
| Ecken nachfahren | 0,9 s | 0,25 s |
| Simulation ganz durchspulen | – | 0,4 s |

Echte Projekte („alles rechnen“, vorher → jetzt):

| Projekt | vorher | jetzt |
|---|---|---|
| Vordergehäuse/Lagernase (Rundmaterial, Raster 0,08 mm) | 66 s | 28 s |
| 08b | 6,9 s | 5,7 s |
| Pleuel | 7,7 s | 5,9 s |
| Rückdeckel | 4,9 s | 4,3 s |

Die Gewinne bei echten Teilen kommen aus drei Stellen:

- **Wegsuche beim „Unten bleiben“:** prüft jede Rasterzelle nur einmal statt bei jedem Probepunkt den ganzen
  Fräserkreis.
- **Belastungsprüfung:** rechnet je Messstück von 0,3 mm statt je 0,07-mm-Stückchen.
- **Rohteil-Abtrag:** überspringt beim Schaftfräser Zellen, die der vorige Weg schon auf dieselbe Höhe gebracht hat.

Die Bahnen bleiben gleich. Nur Leerwege, die vorher wegen Rundungsresten als Schnitt galten, fahren jetzt im
Verbindungsvorschub.

**Zweite Runde (30.10.2026):** Das adaptive Ausräumen einer Ebene rechnet jetzt ganz im Rust-Kern
(`kern/src/adaptive.rs`, gleiche Rechnung wie `adaptiveClearJS`). Dazu kommen zwei Rasterbausteine im Kern,
Abstandsfeld (`edt`) und Kreis-Maximum (`diskMax`), die bitgleich zu JavaScript rechnen. Wichtiger als die Sprache
waren aber weggefallene Leerläufe:

- Verbindungswege werden erst für gelungene Durchgänge gesucht, nicht für jeden Versuch.
- Die Startpunkt-Liste wird nur neu gebaut, wenn sich das Material geändert hat.
- Die Abhebe-Karte wird nur dort neu gerechnet, wo gerade gefräst wurde.
- Strecken werden grob vor fein geprüft: gleiches Ergebnis, Hindernisse werden früher gefunden.

| Projekt („alles rechnen“) | vorher | jetzt |
|---|---|---|
| Tisch-Body | 9,8 s | 1,3 s |
| 08b | 6,1 s | 3,9 s |
| 08b Aufnahme | 8,7 s | 4,5 s |
| Pleuel | 6,8 s | 3,9 s |
| Rückdeckel | 4,5 s | 2,3 s |
| Test-Körper | 1,9 s | 0,9 s |

Alle Projekte ergeben dieselben Bahnen und dasselbe Prüfergebnis. Ohne Kern rechnet `adaptiveClearJS` wie bisher.

Ohne `kern.wasm` (oder mit `FW_NOKERN=1`) rechnet Frezari wie bisher in JavaScript.

Kern neu übersetzen (nur nach Änderungen in `kern/`): Rust installieren, dann
`rustup target add wasm32-unknown-unknown` und `node kern/bauen.mjs`.

## Zustelltiefe und Rechenzeit

Die Schichten liegen strikt im Abstand der Zustelltiefe (wie Fusion 360); nur die unterste ist der Rest. Ebene Flächen
bekommen örtliche Zusatzdurchgänge.

**Feine Zustellung (Stufen)** (Adaptiv und Restmaterial, Reiter Bahnen, 05.11.2026): Zwischen zwei Schichten alle so
viele mm eine Zwischenebene, die nur die Stufen an Schrägen und Rundungen abträgt – dort, wo der Fräser bei der nächsten
Schicht nicht hinkommt (wie „Fine Stepdown“ in Fusion). Von oben nach unten, je nach der Schicht darunter (dann ist
ringsum frei). So nimmt die **Restbearbeitung auch axial** ab, was ein größerer Fräser unten stehen ließ; ebene Böden
räumt sie wie bisher über die Flächenebenen bis auf ihr eigenes Aufmaß. Restmaterial: Standard ¼ der Zustelltiefe
(0,2–1 mm), Adaptiv: 0 (aus). Prüfteil (Ø6 geschruppt, Rest Ø2): Stufen an der Kuppel max 1,65 → 1,15 mm, Mittel
0,92 → 0,63 mm, Laufzeit +20 %. Test `tests/rest-axial.js`. Gleiche Ebenen (gerade Wände) werden nicht neu gerechnet, sondern übernommen;
die übrigen Ebenen rechnen parallel auf mehreren Prozessorkernen.

**Umschlingung genau einhalten:** Je Schritt umfasst die abgetragene Sichel bei kleinen Fräsern nur wenige
Rasterzellen; gesucht wird zur sicheren (kleineren) Seite. Bis 16.10.2026 lag die mittlere Umschlingung dadurch nur bei
etwa 60 % der Einstellung. Jetzt holt der nächste Schritt nach, was einer zu wenig genommen hat (nie über die Höchstlast)
– die mittlere Umschlingung entspricht der Einstellung (Testplatte Ø3,175: 0,305 statt 0,197 mm bei Soll 0,32;
58 → 38 min).

**Gleichmäßige Last:** Kein Schnitt darf mehr als eine Schicht auf einmal abtragen. Sonst nimmt die nächste Ebene
liegengebliebene Stellen mit doppelter Tiefe mit. Sicherungen:
- Adaptiv/Rest: Nach jeder Ebene (Bahnen + Wandumlauf) wird nachgesehen, ob noch erreichbares Material über der Ebene
  steht. Falls ja, wird es auf derselben Ebene adaptiv nachgeräumt (`info.cleanups` zählt das).
- Kontur (2D-Profil) mit mehreren Tiefen: Eine Kontur, die erst weiter unten auftaucht (z. B. Außenkante unter einem
  Absatz), wird ab dem vorhandenen Material Schicht für Schicht gefahren statt auf einmal.
- Prüfung `tests/load.js` (in `npm test`): Abtragssimulation misst die Fläche, auf der mehr als 1,25 × Zustellung auf
  einmal abgetragen wird. Ergebnis (Prüfteil): Adaptiv, Adaptiv im Bereich, 3D-Tasche, Planen, Kontur, Rest = 0 mm².
  Kurbelgehäuse (`FW_MODEL=…`, Ø4–8, Zustellung 1–3 mm): höchstens ≈ 1 mm² Rasterrand-Splitter. Rückdeckel mit den
  Projekt-Einstellungen (Ø7,6, 0,5 mm, Last 3 mm): 0 mm².
- Schlichten (Wasserlinie, Parallel) folgt der Oberfläche. Nach grobem Schruppen trifft es die Schrupp-Stufen (dünne
  Sicheln, kleine Spanbreite). Das ist normal; bei großen Stufen vorher Rest oder kleinere Zustellung.

**Enge Nuten am Stück (Adaptiv, Reiter Verbinden → „Enge Nuten am Stück durchfräsen“):** Ist eine Nut kaum
breiter als der Fräser, kann Adaptiv die konstante Last nicht halten und sticht immer wieder ein (Abheben, Eintauchen).
Mit der Option taucht der Fräser je Ebene einmal im Zickzack schräg entlang der Nut ein (Rampenwinkel, -vorschub) und
fräst sie dann als Vollnut durch; winzige Wandsplitter nimmt der Wandumlauf mit. Test `tests/slot.js` (Nut 40 × 7 mm,
Ø6): Standard 348× Abheben / 7,4 min, am Stück 6× / 1,7 min, Nut ganz leer, keine Verletzung, nie tiefer als eine
Zustellung. Vollnut = volle Fräserbreite im Eingriff: Zustelltiefe eher klein.

**Nuten genau so breit wie der Fräser (gleiche Option):** Ist die Nut schmaler als Ø + 2 × Aufmaß seitlich (z. B.
Kühlrippen 2,0 mm mit Ø2-Fräser), passt Adaptiv gar nicht hinein. Mit „Enge Nuten am Stück durchfräsen“ fräst Frezari
nach dem Schruppen, was in solchen Nuten noch steht, auf der genauen Nutmitte durch – dort ohne Aufmaß seitlich (das
passt nicht hinein). Die Mitte wird aus dem Dreiecksnetz bestimmt (nicht aus dem Raster); die Nut darf bis 0,04 mm
schmaler sein als der Fräser. Eigene Einstellung **„Zustelltiefe in Nuten“** (erscheint unter der Option, Richtwert ¼ des
Fräser-Ø): Der Fräser schneidet dort mit voller Breite. Je Ebene: Ist ein Nutende auf dieser Höhe frei (z. B. am
Außenrand), fährt er von der Seite hinein, sonst kurze Zickzack-Rampe; dann die ganze Nut auf dieser Höhe, die nächste
Ebene vom anderen Ende zurück. Die Vorschub-Begrenzung („Gleichmäßige Belastung“) misst die Nuten an Zustelltiefe in
Nuten × Fräser-Ø × Vorschub. Ohne die Option erscheint beim Hinweis „… bleiben stehen“ ein Tipp darauf.
Ebenso neu (Fehler bis 11.11.2026): Lag die Unterkante genau auf einem ebenen Boden und gab es Aufmaß unten, hatte die
unterste Ebene keine erlaubte Werkzeugmitte – der ganze Boden blieb eine Zustellung hoch stehen. Jetzt bekommt der Boden
seine Ebene auf Boden + Aufmaß. Die Bodenebene liegt dabei auf der echten Höhe des Bodens, nicht auf 0,005 mm
gerundet: Ein Boden bei 12,002 (aus dem CAD-Export) bekam sonst die Ebene 12,000 + Aufmaß und blieb ebenso eine
Zustellung hoch stehen. Test: `tests/slot.js` (Nuten 2,0 mm, Ø2, offen und geschlossen), `tests/schlicht-bohrung.js`.

**Nie senkrecht ins volle Material (Adaptiv, Rest, 3D-Tasche):** Jedes Einfahren läuft über eine gemeinsame Regel:
kein Material darüber → im Freien absenken; sonst seitlich von einer freien Stelle daneben anfahren (wie von außen
ans Rohteil, bevorzugt in Bahnrichtung); sonst Zickzack-Rampe entlang der folgenden Bahn. Die Rampe beginnt knapp
über dem Material, das sie wirklich schneidet (im Fräserkreis entlang der Rampe); Material, das den Fräser nur am Rand
berührt (Wand daneben, Rest außerhalb des Bereichs), zählt nicht – bis dorthin senkt der Fräser senkrecht ab. Kurze Wandstücke ohne solchen Einstieg lässt der Wandumlauf aus (die Nachräum-Sicherung holt
sie per Helix). Zusatzebenen für ebene Flächen behandeln das übrige, noch stehende Material als Hindernis – vorher
startete der Fräser dort „im Freien“, das in Wahrheit volles Rohteil war (Rückdeckel: erste Bewegung stach 1,3 mm
senkrecht ein). `tests/load.js` zählt Einstiche ins Material (Bewegung mit > 0,5 mm³ Abtrag): Adaptiv, im Bereich,
Rest, 3D-Tasche = 0; `tests/sides.js` prüft den Fall „Zusatzebene zuerst“. Planen sticht beim Wiedereintritt hinter
Modell-Inseln noch eine Zustellung tief ein (wie üblich bei Planbahnen).

**Leerwege im Eilgang, Zusatzebenen nur auf ebenen Flächen:** Verbindungen, deren ganze Strecke frei ist (kein
Material im vollen Fräserkreis nach aktuellem Abtragsstand, Werkzeugmitte überall zulässig), laufen als Eilgang auf
Schnitthöhe statt mit Verbindungsvorschub. Zusatzebenen räumen nur, wo das Werkzeug über der ebenen Fläche steht
(keine Ringe an runden/schrägen Kanten mehr, die einzeln angefahren werden mussten). Rückdeckel (Ø3,175): 104,5 →
73,4 min, Rampen-Einstiege 75 → 3, Leer-Rampe 2,8 m → 0,09 m, 9,3 m Verbindungen jetzt Eilgang, kein Eilgang im
Material, keine Verletzung.

Weitere Verbesserungen (12.10.2026):
- **Zusatzebenen nach der regulären Ebene darunter** (`flatAfterNext`): ringsum ist dann schon frei, der Fräser kommt
  seitlich an die ebene Fläche statt per Rampe. Material, das die Ebene darunter schon abgetragen hat, zählt nicht als
  Hindernis. Rückdeckel: nur noch 1 Einstieg (Helix in der geschlossenen Ringnut).
- **Freie Abschnitte innerhalb einer Bahn** ab 3 mm im Eilgang (dem Bahnverlauf folgend; gerade abgekürzt nur, wenn
  auch die Gerade frei ist).
- **Verbindungsvorschub Standard 3000 mm/min** (wie „High Feedrate“ in Fusion): Rückdeckel 68,7 → 60 min.
- **Unten bleiben, wenn kürzer als Abheben:** Verbindungen dürfen länger als „Unten bleiben bis“ sein, wenn der Weg
  unten kürzer ist als hoch über Rohteil/Modell, rüber und wieder runter. Kurbelgehäuse: Abheben 459 → 290.

**Helix-Eintauchen (Adaptiv):** Nur dort, wo der Fräser nicht von der Seite einfahren kann (geschlossene Tasche,
Bereich mitten im Material). Ist das Rohteil am Rand offen, fährt er von außen ein – schonender und schneller, so
machen es auch Fusion 360 & Co. Im Ergebnis steht „Helix-Eintauchen: N×“ bzw. „keins – Einstieg von der Seite“.

**Einfahren ins Material (05.11.2026):**
- **Kontur, offene Stücke:** Eine Kontur zerfällt in Stücke, wo der Fräser nicht hinkommt (enge Ecken, „ab Kante“ nur
  ein Teil der Kontur). Solche Stücke tauchten bisher senkrecht ins Material (Drohnenrahmen: 124×, auch auf der ersten
  Schicht). Jetzt rampen sie hin und her auf dem Anfang des Stücks (Rampenwinkel, höchstens 4 × Radius bzw. 2 mm lang)
  und fahren dann zurück. Sehr kurze Stücke (kürzer als der Radius, zu kurz für eine Rampe) kommen nach den anderen
  Bahnen der Ebene dran; steht dann noch Material darüber, entfallen sie.
- **Kontur „Bogen von außen“:** Der Bogen wird geprüft – er darf weder ins Modell (bzw. ins Aufmaß) schneiden noch am
  Bogenanfang auf Material absenken. Sonst ein halb so großer Bogen (bis 0,1 mm), sonst die Rampe; Hinweis „An N
  Stelle(n) ist neben der Kontur kein Platz für den Bogen“. Der Abfahrbogen entfällt, wenn er nicht frei ist. Gilt
  auch für die Schlichtrunde (die fährt immer mit Bogen).
- **3D-Tasche:** offene Stücke ebenso mit Rampe statt senkrecht; vorher wird eine schon freie Stelle daneben gesucht
  (bis 2 × Radius) und von dort seitlich angefahren (Prüfteil: 87 senkrechte Einstiche → 0, 33 → 27 min).
- **Schicht über dem Modell (Adaptiv, Rest, 3D-Tasche):** Liegt die Modell-Oberkante weniger als eine Zustellung unter
  der Rohteil-Oberseite, lag die erste Ebene schon unter ihr – über einer runden oder schrägen Oberseite (keine ebene
  Fläche, also keine Zusatzebene) blieb die ganze Schicht stehen. Jetzt gibt es dort eine Zusatzebene auf
  Modell-Oberkante + Aufmaß; sie räumt nur über dem Modell, nach der Ebene darunter (Kuppel, Rohteil 1 mm darüber,
  Zustellung 2: Rest auf der Spitze 1,06 → 0,26 mm, Laufzeit +1 %). Ebene Oberseiten: unverändert (Zusatzebene der
  ebenen Fläche).
- **Adaptiv, Einfahren mit Vorschub:** Helix und Rampe fahren über dem Material schneller (Verbindungsvorschub) – jetzt
  aber nur bis 0,5 mm über der rohen Rohteil-Oberseite bzw. 0,15 mm über schon gefrästen Flächen (vorher 0,05 mm); das
  echte Rohteil ist nie ganz so hoch wie gerechnet. Eilgang/Verbindung auf Schnitthöhe enden 0,5 mm vor dem Material,
  der Rest mit Vorschub. Kurbelwelle: +3 % Laufzeit. Helix, wo schon alles frei ist: entfällt (direkt absenken).
- Test `tests/einfahren.js`.

**Helix: Schlichtrunde.** Die Einstellung steht jetzt im Reiter **Schlichten** („Schlichtrunde (eigene
Schraubenlinie)“, „Aufmaß für die Schlichtrunde“, Standard an, 0,1 mm je Seite); Steigung, Kreisabstand und Gleichlauf
im Reiter **Bahnen** (vorher alles im Reiter Höhen). Die Schruppbahnen lassen das Aufmaß an der Wand stehen, eine
eigene letzte Schraubenlinie mit größerer Steigung fräst auf Fertigmaß.

## Gleichmäßige Belastung (3-Achs)
„Gleichmäßige Belastung“ (Reiter Schnittwerte, Vorgabe an) bei Adaptiv, Rest, 3D-Tasche, Planen, Kontur, Parallel,
Wasserlinie, Ecken und Fase: Die fertige Bahn läuft durch die Rohteil-Simulation – mit dem echten Rohteil nach allen
vorherigen Operationen. Wo der Fräser je 0,3 mm Weg mehr Material je Minute abtragen würde als eingestellt (Schruppen:
Zustelltiefe × seitliche Zustellung bzw. Bahnabstand × Vorschub; Kontur: Nut; Schlichten: was der Fräser im Werkstoff beim
Schruppen verkraftet), fährt er dort langsamer (bis 5 % des Vorschubs, 15 % Spielraum). Ein Hinweis nennt Weg und Mehrzeit.
Ruhiger Lauf: nur feste Stufen (100, 90, 80, 70, 55, 40 … %), und schneller wird es erst wieder, wenn die höhere Stufe
mindestens 2 mm (bzw. 0,7 × Fräserradius) lang gilt – gebremst wird immer sofort. So wechselt der Vorschub nicht alle paar
Zehntelmillimeter.
Weil die Messung vom Rohteil davor abhängt, gelten diese Operationen als veraltet, wenn sich eine frühere ändert; Ergebnisse
aus älteren Versionen (ohne Prüfung) ebenfalls.
Maßstab beim Schlichten ist der Vorschub, mit dem die Operation wirklich fährt: Parallel, Wasserlinie, Ecken, Fase, Planen
und Kontur mit dem normalen Vorschub; nur Adaptiv, Rest und 3D-Tasche haben einen eigenen Schlichtvorschub (bis 15.11.2026
zählte bei Parallel & Co. ein unsichtbarer alter Schlichtvorschub – das bremste z. B. bei 1200 statt 300 viermal zu stark;
solche gespeicherten Bahnen rechnet Frezari beim Öffnen neu). Der Hinweis nennt den langsamsten Vorschub in mm/min.
Ist eine Operation davor ausgeschaltet, zählt ihr Abtrag nicht – Frezari rechnet mit dem vollen Material und bremst; das
steht dann unter dem Hinweis. Schon gefräste Operationen deshalb eingeschaltet lassen und beim NC-Code abwählen.

**Warum die Maschine trotzdem langsamer als F fährt:** Die Carvera Air beschleunigt laut Werks-Konfiguration nur mit
150 mm/s² (Ecken-Toleranz 0,01 mm, Z höchstens 2000 mm/min). Bis 1200 mm/min braucht sie gut 1,3 mm Anlauf und genauso viel
zum Bremsen; an scharfen Ecken (z. B. oben und unten an senkrechten Wänden beim Parallel-Schlichten) hält sie fast an. Ein
1 mm kurzes Eintauchen erreicht so höchstens etwa 700 mm/min. Das ist Maschinenphysik, kein Fehler im G-Code.

**Vorschubfelder je Operation (seit 15.11.2026 vollständig):** Helix zeigt „Vorschub an der Schneide“ (vorher gar kein
Vorschubfeld – die Mitte fährt in kleinen Bohrungen entsprechend langsamer), Wasserlinie den Helix-/Rampenvorschub (ihre
Rampen nutzen ihn), 3D-Tasche den Verbindungsvorschub; Bohren 4-Achs zeigt den Bohrvorschub statt eines unbenutzten
Eintauchvorschubs, Gewinde 4-Achs quer zur Achse „Vorschub an der Schneide“.

## Schlichten (Reiter „Schlichten“, Adaptiv und 3D-Tasche)

Oben im Reiter: **Was wird gefräst?** – Schalter **Schruppen** (grob ausräumen, Aufmaß bleibt) und **Schlichten**
(Aufmaß auf Fertigmaß). Beide an: erst schruppen, dann schlichten in einer Operation. **Nur Schlichten** (Schruppen aus):
Die Operation startet vom Rohteil, wie es die Operationen davor hinterlassen haben – so lassen sich Schruppen und
Schlichten auf zwei Operationen verteilen (z. B. erst alles schruppen, dann schlichten). Die Schrupp-Einstellungen
(Reiter Bahnen, Verbinden) sind dann ausgeblendet; ohne Schrupp-Operation davor erscheint ein Hinweis, und es wird
nirgends eine Vollnut gefräst. Schlichten ist Standard aus.

**Ausgangszustand** (nur Schlichten): *automatisch* = Rohteil nach den Operationen davor, wenn eine davon schruppt,
sonst *Teil ist schon geschruppt*: Frezari nimmt dann an, dass am Modell nur noch **Rohmaterial am Modell**
(seitlich/oben, im Reiter einstellbar; bis 08.11.2026 „Aufmaß vom Schruppen“) steht – für Teile, die vorher mit einem
anderen Programm oder in einer anderen Aufspannung geschruppt wurden. Das gilt **unabhängig vom Rohteil der
Einrichtung**: Modell Ø40 mit 0,1 mm Rohmaterial → Frezari rechnet mit Ø40,2 und schlichtet auf Ø40, auch wenn das
Rohteil genau so groß wie das Modell eingestellt ist (auch auf der Oberseite). Danach richten sich Bahnen, Zustellung
und Vorschub. Nicht verwechseln mit **„Aufmaß nach Schlichten“** (Gruppe Genauigkeit und Aufmaß): das bleibt *nach*
dem Schlichten stehen, normal 0. Ist es negativ (mehr als 0,1 mm), warnt der Reiter Schlichten – das Teil wird kleiner
als das Modell. Achtung bei roten „nicht bearbeiten“-Bereichen: der Fräser hält dort seinen Radius Abstand. Liegt eine
Wand am Rand eines solchen Bereichs (z. B. Kreis Ø41,6 um einen Zylinder Ø42, Aufmaß −0,4), kann sie nicht geschlichtet
werden.
Ohne diese Annahme würde Frezari volles Rohmaterial annehmen (Rampen von oben, Hinweis „zu viel Material“).
Böden mit negativem „Aufmaß nach Schlichten Boden“ (Fehler bis 09.11.2026): Der Boden wird dann etwas *unter* der
Fläche geschlichtet (z. B. 9,8 bei Boden 10). Zwei Dinge gingen dabei schief, beide behoben: (1) „nur außen
bearbeiten“ prüfte auf dieser Höhe, was von außen erreichbar ist – dort sperrte der Boden selbst den Weg, der ganze
Flansch neben einem Zylinder galt als „innen“ und blieb stehen (nur ein Ring außerhalb der Kante). Jetzt wird außen/innen
auf der Höhe der Fläche am Modell entschieden. (2) Lag die Unterkante genau auf dem Boden (z. B. „ab Modell oben“ 38 mm
→ 10), rutschte der Boden mit dem Aufmaß unter die Unterkante und fiel weg. Jetzt zählt die Höhe der Fläche am Modell.
Nutzerprojekt Vordergehäuse, Aufspannung 3: Flansch-Bodenbahn 32 → 1083 mm bzw. 344 → 1098 mm. Test in
`tests/pruefrunde.js` (Flansch neben Zylinder, alter Stand 39 % / 0 % geschlichtet, jetzt 100 %).
**Nur Böden** (Wände aus) mit negativem „Aufmaß nach Schlichten seitlich“: Die Bodenbahnen bleiben an der Wand, wie sie
gerade ist (Rohmaterial seitlich, im Raster mindestens 1,5 Zellen) – das negative Seitenaufmaß gilt erst, wenn die Wände
geschlichtet werden. Vorher schnitt der Bodenring 0,45 mm die ganze Schneidenlänge hoch in die Wand: „Schaft reibt
20 mm“, Rampen von der Wandoberkante (rosa Zickzack an der Zylinderwand), Vorschub bis 7 % gesenkt. Vordergehäuse Op 2:
10:41 → 4:40 min, keine Hinweise mehr. Der schmale Streifen an der Wand (≈ 0,15 mm) fällt beim Wandschlichten mit.
**Reihenfolge der Bodenbahnen** (seit 09.11.2026): Flächen mit offener Seite (Flansch, Deckfläche, Absatz – der Boden
endet irgendwo im Freien) werden **von außen nach innen** geschlichtet: erster Ring greift um den Bahnabstand in die
Fläche, jeder weitere Ring einen Bahnabstand weiter hinein, der Ring an der Wand zum Schluss. So nimmt jeder Ring nur den
eingestellten Bahnabstand seitlich (vorher fuhr zuerst der Ring an der Wand und nahm die volle Fräserbreite; die Ringe von
außen liefen danach durch die Luft – z. B. eine Bahn über dem 5 mm breiten Absatz in 47,8 statt auf dem Absatz).
Geschlossene Taschen wie bisher konturparallel von Wand und Rand zur Mitte. Dazu:
* jede Stelle wird fertig von außen nach innen gefräst, bevor es zur nächsten geht (ein Ring wartet nur auf die Ringe
  einer früheren Stufe in seiner Nähe) – kein Hin und Her zwischen den Senkungen für jede Stufe;
* offene Stücke werden auch vom anderen Ende her gefahren (hin und zurück);
* Übergang zum nächsten Stück: bis 3 R direkt auf Bodenhöhe (nur durch dünnes Bodenaufmaß, genau gegen das Modell
  geprüft), sonst ein flacher Sprung knapp über das Aufmaß, um Wände herum geführt – statt jedes Mal über die ganze Wand
  abzuheben;
* Stückchen unter 0,5 mm entfallen; schmale Grate bekommen wie bisher einen Zusatzring auf der Kuppe.
Vordergehäuse Op 2: Eilwege 6135 → 1736 mm, Bodenbahn 2264 → 4186 mm (alle Ringe mit 0,5 mm Abstand), 7:26 min.
Test `tests/pruefrunde.js`: seitliche Zustellung der Bodenringe meist ≤ 1,2 mm (Bahnabstand 0,5).
**Bohrungen beim Schlichten ignorieren** (Reiter „Schlichten“, unter „Ebene Böden“, mit „bis Ø“; seit 09.11.2026): Ein
Bohrungsrand zählt sonst wie ein offener Rand – die Ringe kommen dann auch vom Bohrungsrand her, die Fräsermitte steht
dabei über der Bohrung. Mit dem Haken gilt die Bohrung als zu: Die Ringe arbeiten sich nur von außen mit dem Bahnabstand
nach innen und fahren über die Bohrung hinweg; sobald der Boden bis an die Bohrung fertig ist, hören sie auf. In der
Bohrung selbst wird dann nichts geschlichtet (eigene Operation). „bis Ø“ lieber etwas größer als die Bohrung (große
Bohrung im Vordergehäuse: erst ab 27). Unabhängig davon „Bohrungen ignorieren“ im Reiter „Bereich“ – das gilt nur fürs
Schruppen und ist bei „Schruppen aus“ ausgeblendet. Schruppt die Operation und lässt Bohrungen aus, bleiben sie auch
beim Schlichten zu (es gilt der größere Ø), sonst schlichtete es in ungeräumtes Material. Umgekehrt (seit 11.11.2026):
Hat die Operation eine solche „Bohrung“ gerade selbst ausgeschruppt (z. B. eine Senkung Ø19,5 bei „bis Ø30“), wird sie
trotzdem geschlichtet – mit dem Hinweis „… wird deshalb mitgeschlichtet“. Vorher sah das Schlichten dort nur die
zugefüllte Oberseite (ein Ring oben, Wände und Boden blieben mit Aufmaß).
**Auf der Bodenhöhe bleiben** (seit 09.11.2026): Zwischen zwei Stücken einer Ebene sucht Frezari erst einen Weg auf
genau dieser Höhe durch schon freie Bereiche (auch außen herum, bis 5 × Luftlinie + 50 mm, höchstens 250 mm) – jedes
Abheben und Absenken kann einen kleinen Z-Fehler bringen. Ganz im Freien mit Verbindungsvorschub (grün), wo die
Fräserkante noch Wandaufmaß streift im Schlichtvorschub; nur der Einstieg in den Ring geht durch dünnes Bodenaufmaß.
Erst wenn es keinen solchen Weg gibt, flacher Sprung bzw. Anfahren wie bisher. Vordergehäuse Op 2: Abheben 57 → 4
(nur noch beim Wechsel der Höhe), Eilweg 1453 → 105 mm, 4:44 → 4:06 min.
Diese Verbindungen und die Einstiege halten sich an den gezeichneten Bereich (z. B. Ausschlusskreis). Die Runde an
dessen Grenze wird genau aus der gezeichneten Form berechnet (Kreise exakt), nicht aus dem Raster, also ohne Wellen und
kleine Stufen (seit 09.11.2026). Vorher schnitten Abkürzungen bis 0,24 mm in einen Ausschlusskreis.
**Abstand Boden zur Wand** (Reiter „Schlichten“, nur bei Böden an und Wänden aus): So weit bleiben die Bodenbahnen von
der Modellwand weg. Leer = automatisch (knapp über dem Rohmaterial seitlich, wie bisher – die Wand bleibt unberührt, am
Wandfuß ein schmaler Rand). 0 = bis an die Wand: Dann nimmt der Fräser unten das Wandaufmaß mit, an der ganzen Schneide
entlang (Vordergehäuse: Hinweise „Schaft reibt bis 20 mm“ und Vorschub gesenkt). Test `tests/pruefrunde.js`.
Dabei behoben: Ließ sich der letzte Punkt einer geraden Bodenbahn nicht vom Modell freischieben (knapp an der Wand),
fiel die ganze Gerade weg statt nur das Ende – nun wird sie bis zum letzten freien Punkt gekürzt (Vordergehäuse: Rest
auf allen Böden kleiner, Flansch 4552 → 3948 Zellen).
Rückdeckel, nur Schlichten, Zustelltiefe 10: 4,6 min, keine Hinweise.
Ein seitliches Aufmaß kleiner als eine Rasterzelle (z. B. 0,05 mm bei 0,06 mm Raster) zählt dabei als anderthalb Zellen –
sonst sah Frezari an den Wänden kein Material und schlichtete sie nur stückweise (Kurbelwelle: 259 statt 1646 mm Weg).
Vorher wurde das Rohmaterial am Rohteil abgeschnitten: Wände am Rohteilrand (Rohteil = Modellgröße) bekamen keine
Bahnen (Vordergehäuse, Aufspannung 3: 2,96 statt 5,18 m Weg).

**Außen und innen bearbeiten** (Reiter Bereich) gelten auch fürs Schlichten. Sind beide aus, fräst die Operation gar
nichts – Frezari sagt das jetzt deutlich (statt „kein Aufmaß übrig“) und zeigt oben im Operationsfenster einen Knopf
„Außen und innen einschalten“. Zum Abschalten des Schruppens dient der Schalter „Schruppen“.

**Schräg eintauchen (Rampe/Spirale)**: aus = der Fräser senkt immer senkrecht ab (Eintauchvorschub), keine Rampen –
ausreichend, wenn nur dünnes Aufmaß steht (Fräser muss über Mitte schneiden). Rückdeckel: 4,4 statt 4,6 min.
Wandbahnen werden in kurzen Stücken gegen den Bereich geprüft: Eine Prüfstelle genau in einer Innenecke verwirft nur
noch ein kurzes Stück, nicht die ganze gerade Wand (seit 03.12.2026; vorher blieben z. B. an einer Taschenwand 4 mm hoch
0,1–0,2 mm Aufmaß stehen, Test `tests/schlichten-taschenwand.js`).
An: Das Schlichten taucht senkrecht durch Material, das nur am Rand des Fräserkreises steht (Wandaufmaß), und beginnt
die Zickzack-Rampe erst über dem höchsten Material im Kern entlang der ganzen Rampenstrecke (seit 03.12.2026; vorher ab
der Oberkante des Wandaufmaßes – Taschenecke: 348 mm Rampe meist durch Luft statt 66 mm).

Eigene Einstellungen im Reiter:

- **Schlichtfräser:** „gleicher Fräser wie beim Schruppen“ (kein Stopp) oder ein Fräser aus der Bibliothek, z. B.
  Kugelfräser. Anderer Fräser: Das Schruppen endet auf Sicherheitshöhe, im G-Code folgen Spindel aus, Kühlung aus,
  `T…M6` – die Carvera Air hält dort zum manuellen Wechsel an. Simulation, Prüfung und Rest-Rohteil rechnen den
  Schlichtteil mit dem neuen Fräser. In der NC-Liste steht „T1 … → T5 …“.
- **Schnittwerte Schlichten:** Drehzahl, Schlichtvorschub, Eintauch- und Rampenvorschub, Knopf „Vorschlagen“.
  Gleicher Fräser mit anderer Drehzahl: Drehzahlwechsel `S… M3` ohne Stopp (Bewegungsart „Drehzahl“).
- **Wände:** Zustelltiefe ab Oberkante des Modells (10 = erste Bahn 10 mm unter der Oberfläche, dann alle 10 mm,
  dazu je eine Bahn auf jedem ebenen Boden; höchstens Schneidenlänge). Schalter **Zwischenbahnen auf Schrägen und
  Rundungen** aus = nur diese Bahnen (Prüfteil: 5 statt 71 Ebenen).
- **Leerdurchgang** getrennt: **Leerdurchgang Wände** (jede Wandbahn – senkrechte Wände, Bohrungen, Zapfen – noch
  einmal) und **Leerdurchgang Böden** (jede Bodenbahn gleich auf demselben Weg zurück, ohne Abheben).
- **Dicke Stellen trotzdem schlichten** (Reiter Schlichten, Standard aus): Wo das Schruppen nicht hinkam, lässt das
  Schlichten zu dickes Material normalerweise aus (sonst Vollnut). Eingeschaltet schlichtet es auch dort; der Vorschub
  wird über „Gleichmäßige Belastung“ gesenkt. „Zu dick“ heißt seit 05.11.2026: mehr als eine **Schrupp**-Zustellung
  (+ Aufmaß + 0,5 mm) – vorher galt die „Zustelltiefe Wände“, die viel größer sein kann. Beispiel Rückdeckel (Nutzer):
  Ø6 schruppt mit 2 mm, Ø3,175 schlichtet Wände alle 5 mm – in der Ringnut und der Kerbe, in die der Ø6 nicht passt,
  fräste das Schlichten 5 mm tiefe Vollnuten (sah aus wie zu tiefes Eintauchen, „Vorschub bis auf 5 % gesenkt“). Jetzt
  lässt es diese Stellen aus und meldet: Restmaterial davor einfügen. Gute Reihenfolge: Adaptiv (ohne Schlichten) →
  Restmaterial mit kleinerem Fräser → Schlichten („Schruppen“ aus).
- **Böden:** Bahnabstand. **Genauigkeit und Aufmaß:** Genauigkeit, Aufmaß seitlich/Boden nach dem Schlichten
  (normal 0, auch negativ bis −0,5 mm: Maß korrigieren, z. B. −0,05 wenn das Teil nachgemessen 0,05 zu dick ist; die
  Prüfung duldet diese gewollte Unterschreitung), Gleichlauf.

- **Exakt gegen das Modell:** Die Wandbahnen werden nicht im Rechenraster (0,05–0,1 mm), sondern gegen die Dreiecke
  des Modells gerechnet (Drop-Cutter wie OpenCAMLib: Werkzeug gegen Fläche, Kante, Ecke; gilt für Schaft-, Kugel-,
  Torus-, Fasen- und Kegelfräser, Schaft wird mitgeprüft). Jeder Bahnpunkt wird bis zur Berührung geschoben, Sehnen
  werden unterteilt, bis sie höchstens die halbe **Genauigkeit** abweichen und das Modell nirgends schneiden.
  Gemessen: Abstand Bahn–Wand im Mittel 0,0005–0,001 mm, höchstens 0,0012 mm (Einstellung 0,01 mm), keine Verletzung.
- **Wände, Schrägen, Rundungen** (Wasserlinie): Ebenen im Abstand **Zustelltiefe Wände**, dazu je ebene Fläche eine
  Ebene auf genauer Höhe. Auf Schrägen kommen Zwischenebenen dazu, bis die Stufe kleiner als die **Stufenhöhe auf
  Schrägen** ist (Schaftfräser: Δz·cos α; Kugel/Torus: Rautiefe w²/8r). Spitzen von Kuppeln werden einmal überfahren.
  Anfahren mit Viertelkreis aus freiem Bereich (bei dünner Schicht schräg auf dem Bogen), Abfahren ebenso.
- **Rundungen und Schrägen auslassen** (Haken unter „Ebene Böden“): nur senkrechte Wände und ebene Böden werden
  geschlichtet. Wo der Fräser an einer Rundung oder Schräge (flacher als etwa 80°) anliegt, fällt die Wandbahn weg,
  Zwischenebenen gibt es keine – das macht danach z. B. ein Kugelfräser (Parallel, Wasserlinie). Gedacht für große
  Zustelltiefe (z. B. 5 mm), die Rundungen ohnehin nur in groben Stufen träfe.
- **Ebene Böden:** konturparallele Ringe von außen nach innen, der erste knapp neben dem Wandaufmaß; danach nimmt der
  Wandgang Wand und Bodenstreifen mit. Ein Ring (oder ein Stück davon) wird nur gefahren, wo unter dem Fräser noch
  Bodenaufmaß steht – sonst fiel z. B. auf einem schmalen Absatz der zweite Ring fast auf den ersten (doppelt) und am
  offenen Rand lief ein Ring durch die Luft. Kurze Lücken (bis 2 mm bzw. Fräserradius) werden ohne Abheben überbrückt.
- **Reihenfolge nach Bereichen** (wie Fusion 360): Eine Bahn kommt dran, wenn alle höheren Bahnen in ihrer Nähe fertig
  sind; sonst die nächstgelegene. Zwischen benachbarten Ebenen fährt der Fräser frei hinüber statt hoch abzuheben.
- **Gleichmäßige Last:** Geschlichtet wird nur dünnes Material (Aufmaß, Stufen bis eine Zustellung). Steht in der vom
  Fräser überstrichenen Fläche mehr (Stellen, an die das Schruppen nicht kam), wird dort nicht geschlichtet – sonst
  wäre es eine Vollnut. Dann erscheint ein Hinweis; eine Rest-Operation mit kleinerem Fräser davor löst das.
  Gemessen wird die **Dicke über dem Modell** (je Zelle vom Rohteil bis zur Bahn bzw. zum höher liegenden Modell), beim
  Schaftfräser ohne den Rand (Wandaufmaß). Vorher zählte die Höhe über der Bahn: In einer tiefen Bohrung galt das dünne
  Aufmaß oben am Rand als „15 mm dick“, und Wandstücke unten wurden ausgelassen.
  Muss der Schlichtfräser trotzdem in dickeres Material (bis eine Zustellung), beginnt die Rampe an der
  Materialoberkante (früher höchstens 5 mm über der Tiefe – darüber fuhr er im Eilgang ins Material).
- **Hinweis „Restmaterial bleibt stehen“** (nach dem Schlichten, `unreachableRest` in ops.js): Stellen, an denen die
  Operation gearbeitet hat, aber mehr als 0,3 mm über dem Modell bleibt, weil keine Lage des Fräsers tiefer kommt
  (Kehle zwischen schrägem Boden und Wand, Rundung enger als der Fräser) – mit Fläche, Dicke, Lage (X/Y) und dem Rat
  kleinerer Fräser oder Kugelfräser. Geprüft auf 0,2 mm; Stellen außerhalb des Bereichs zählen nicht.
- **Restmaterial nimmt nur den echten Rest** (seit 02.12.2026): Als Rest zählt nur, was mehr als Aufmaß + „Rest
  ignorieren unter“ über dem Modell steht und dicker als dieser Wert über der Ebene liegt – das Bodenaufmaß der vorigen
  Operation (z. B. 0,1 bei „Böden“ aus) und dünne Schichten über Oberseiten sind kein Rest. Bahnstücke, unter deren
  Fräser nach dem Stand bis dahin kein solches Material mehr steht, fallen samt Verbindungen weg; die Wandbahn beim
  Schlichten zählt nur Material, das der Fräser wirklich überstreicht. Mit demselben Fräser wie vorher bleibt sie leer.
  Auch das Schlichten der Rest-Operation (Böden, Wände, Kuppen) fährt nur dort, wo vorher echter Rest stand, den der
  Schlichtfräser auch erreicht (seit 03.12.2026, `restZone` in `runFinish`): Das dünne Aufmaß auf den übrigen Böden und
  Oberseiten bleibt für die eigene Schlicht-Operation liegen (Schriftzug im Rechteck: 56 → 11 Schlichtstücke,
  5,3 → 1,6 min). Soll es mit weg, „Rest ignorieren unter“ auf 0 stellen oder eine Schlicht-Operation anhängen.
- **Restmaterial Bereich für Bereich** (seit 03.12.2026, `opRestIslands` in ops.js): Steht der Rest an mehreren Stellen
  (z. B. Spalten zwischen Buchstaben), schruppt die Operation jedes Reststück ganz fertig und fährt erst dann zum
  nächsten – vorher ging sie Ebene für Ebene und sprang auf jeder Ebene zwischen allen Stellen hin und her. Reststücke,
  die näher als der Fräserradius beieinander liegen, zählen als eins; die Fläche der Fräsermitten wird zwischen den
  Stücken in der Mitte geteilt. Jedes Stück rechnet nur seinen Ausschnitt des Rasters (schneller als vorher). Danach
  folgt ein Schlichtgang über alles (arbeitet selbst Bereich für Bereich). Schriftzug „Viktor“, Ø1 nach Ø2: Eilgang beim
  Schruppen 910 → etwa 300 mm, Rechenzeit 10,7 → 7,5 s. Die meiste Laufzeit kostet dort die Helix-Einfahrt mit 1°
  Steigung (7,6 von 17,5 min); mit 3° sind es 11,8 min. Test `tests/rest-nur-rest.js` Teil 6.
  Rechteckige Tasche (vier Ecken): jede Ecke wird von oben bis unten fertig gemacht, dann die nächste. Rohteil knapp
  außerhalb einer gezeichneten Grenze (das der Fräser höchstens streift) zählt nicht als Rest, sonst hingen alle Ecken
  über diesen Randstreifen zusammen; Krümel aus wenigen Zellen gehören zum nächsten Stück. Test `tests/rest-taschenecken.js`.
  Steht Material in Vertiefungen, die „Bohrungen ignorieren bis Ø“ zufüllt (z. B. Innenraum eines „o“), sagt ein Hinweis
  das. Test `tests/rest-nur-rest.js`.
- Ergebnis zeigt „davon Schlichten“ (Zeit). Beispiele: Rückdeckel (Ø3,175) ≈ 18 min. Kurbelgehäuse (Ø6) ≈ 2 h bei
  0,05 mm Stufenhöhe – viele Rundungen mit einem Schaftfräser; dafür ist ein Kugelfräser in einer eigenen
  Schlicht-Operation schneller.
- Code: `src/core/finish.js` (Bahnen), `runFinish` in `src/core/ops.js` (Fräser, Drehzahl), `opParts` in
  `src/ui/app.js` (Aufteilung für G-Code/Simulation/Prüfung). Tests `tests/finish.js`, `tests/ui-finish.cjs`.

## Fase (Kanten brechen)

Knopf **Fase** in der Leiste (Gruppe Schlichten). Frezari findet die Kanten selbst: jede scharfe Kante an einer ebenen
Fläche – oben am Teil, an Absätzen, Zapfen, Bohrungen, Taschen und Durchbrüchen.

* **Reiter „Fase“:** Fasentiefe (senkrecht an der Wand), **Fasenwinkel** (zur Wand; 45° = normale Fase), „Winkel vom
  Fräser“ (90°-Fasenfräser = 45°), Spitzenabstand (Spitze fährt so weit unter die Fase, die Kegelflanke schneidet sauber),
  Durchgänge in der Tiefe, Rautiefe. Darunter eine Übersicht: Fasenbreite und wie viele Bahnen je Kante.
* **Fräser:** Fasenfräser, V-Stichel oder Anbohrer mit passendem Winkel = **eine Bahn** je Kante (wie Fusion 360
  „2D-Fase“). Anderer Winkel, Kugel- oder Schaftfräser = **mehrere Bahnen** auf der Fasenfläche, bis höchstens die
  Rautiefe stehen bleibt (im Schnitt quer zur Kante exakt gerechnet, nie tiefer als die Fase).
* **Stopp vor Wänden:** Jede Bahnposition wird exakt gegen das 3D-Modell geprüft. Der Fräser darf nur das Fasendreieck
  an seiner Kante abtragen. Läuft eine Kante gegen eine höhere Wand, stößt die Spitze auf den Boden, käme der Fräser an
  eine andere Kante oder steht noch viel Rohmaterial an der Kante, endet die Fase vorher – mit dem „Abstand zu Wänden“.
  **Teil gilt als fertig bearbeitet** (Standard aus, seit 05.12.2026): Aus = die Fase rechnet mit dem Rohmaterial, das
  nach den Operationen davor übrig ist. Kanten mit viel Rohmaterial daneben (z. B. Innenecken, die erst „Restmaterial“
  ausräumt, oder ein nicht abgeplantes Rohteil oben) werden ausgelassen, mit Hinweis – die Fase fährt nie in noch nicht
  bearbeitete Stellen. Deshalb gehört die Fase ans Ende. An (Haken setzen) = für diese Prüfung gilt das Rohteil als schon
  auf das Modell gefräst; die Fase geht dann auch, wenn davor keine oder nur eine Schrupp-Operation steht, und die
  Belastung (Vorschub) wird am fertigen Teil gemessen. An-/Abfahren richten sich immer nach dem wirklichen Rohteil.
* **Kante dicht vor einer Wand** (z. B. Bohrung mit schmaler Senkung, 1 mm Absatz): Stößt der Kegel mit dem
  eingestellten Spitzenabstand oben an die Wand, taucht die Spitze tiefer ein und schneidet höher am Kegel – der Fräser
  rückt so von der Wand weg. Gewählt wird je Kante die Lage mit den wenigsten gesperrten Stellen.
* **Ruhige Bahn:** Rückwärts-Zacken aus dem Versatz kurzer Netzkanten (vor, 0,01 mm zurück, wieder vor) werden
  entfernt – vorher musste die Maschine dort ständig abbremsen, die Fase lief ruckartig.
  Ist der Boden zu nah, verkleinert Frezari zuerst den Spitzenabstand. Meldung: „Fase endet an N Stellen vor einer Wand“.
* **Schräge und gekrümmte Kanten** („Welche Kanten: alle“, Standard): auch Kanten an schrägen oder gewölbten Flächen und
  Kanten, die steigen oder fallen (z. B. schräg abgeschnittener Zapfen, Keil). Frezari sucht die scharfen Kanten im Netz
  (Knick der Nachbarflächen ≥ „Kante ab Knickwinkel“, Standard 30° – Rundungen bleiben unberührt), rechnet je Netzkante im
  senkrechten Schnitt quer zur Kante (Fasentiefe auf der Wand, Winkel vom Fräser bzw. zur Wand) und lässt den Fräser in Z
  mitfahren. Geprüft wird nach Abstand: In der schmalen Zone an der Kante darf der Fräser nur das Fasendreieck abtragen,
  sonst nichts (mit Wandabstand). Steigt die Kante, wird die Fase dort minimal größer (eingerechnet). Senkrechte Kanten
  (z. B. die Kante zwischen zwei Seitenwänden) kann ein senkrechter Fräser nicht fasen. Code `src/core/chamfer3d.js`,
  Test `tests/chamfer3d.js` (Keil mit schräger Oberseite, schräg abgeschnittener Zylinder, Kugelfräser).
  Sinkt die Oberseite an Spitzen oder schmalen Stellen im Netz nur um ein paar Hundertstel ab (schmale, leicht geneigte
  Dreiecke, typisch für STEP-Netze), gehört die Kante trotzdem zur waagerechten Kante (Toleranz bis 0,015 mm bzw. ein
  Zehntel der Fasentiefe): eine Bahn rund um die Spitze, kein zweites Fasen als schräge Kante (Test `tests/chamfer.js`, Nr. 9).
* **Kanten wählen (Reiter „Fase“):** „Automatisch“ (Standard) fast alle gefundenen Kanten; „Manuell“ nur die
  angeklickten – ein Klick auf „Manuell“ zeigt die Kanten sofort zum Anklicken; solange gewählt wird, steht unten in der
  Ansicht die Anzahl und **„✓ Auswahl fertig“** (gilt auch für Kontur ab Kante und Bohrungen anklicken).
  Knopf **„◩ Kanten im Bild wählen“** zeigt alle fasbaren Kanten im 3D-Bild: **gold** = wird gefast,
  **hell** = nicht, **grün** = unter der Maus. Ein Klick schaltet eine Kante um (automatisch: abwählen bzw. dazunehmen,
  auch außerhalb des Höhenbereichs). Eine Kante reicht bis zur nächsten Ecke (Knick über 40°), Rundungen bleiben ein
  Stück. Gespeichert wird ein Punkt auf der Kante – das geht mit STEP, STL und OBJ gleich. „Auswahl löschen“ verwirft
  alle Klicks.
* **Nur Kanten unterhalb einer Höhe:** Reiter „Höhen“, Oberkante „Tiefe ab Modell oben“ (oder „ab Rohteil oben“) und
  „Tiefe Oberkante“ in mm, z. B. 10 = nur Kanten, die mindestens 10 mm unter der Modell-Oberkante liegen. Gilt auch für
  alle anderen Operationen (Oberkante der Bearbeitung).
* **Kanten:** Außen- und Innenkanten getrennt schaltbar; schon gerundete/gefaste Kanten und Stufen niedriger als die Fase
  werden übersprungen. Bereich: gezeichnete Formen wählen Kanten aus, „Flächen wählen“ fast nur die Kanten der
  angeklickten Flächen, rote Stellen meidet der Fräser ganz.
* **Anfahren:** Viertelkreis aus der freien Seite (wo kein Platz ist: senkrecht), Überlappung bei ringsum laufenden Kanten.
* **Ergebnis prüfen:** Die gewollte Fase zählt nicht als Bauteilverletzung (Fasendreieck an den gefasten Kanten plus der
  Auslauf des Kegels, wo die Bahn vor einer Wand endet). Alles darüber hinaus wird wie sonst als Verletzung gemeldet.
* Die Fase rechnet mit dem Rohteil nach den Operationen davor – also nach dem Schruppen/Schlichten anlegen.
* Code: `src/core/chamfer.js`, Test `tests/chamfer.js` (Prüfteil mit Zapfen, Durchbruch, Absatz mit Turm an der Kante,
  niedriger Stufe: Fasengröße, Stopp vor dem Turm, Kugelfräser, volles Rohteil, Bereich, G-Code nachsimuliert).

## Negativ-Aufnahme (Opferblock für das gewendete Teil)

Einrichtung → **„⊔ Negativ-Aufnahme anlegen“** (auch im Baum unter den Operationen). Frezari erzeugt eine eigene
Einrichtung: ein **Opferblock** mit einer **Tasche in Form deines Teils** – die oberen „Tiefe“ mm des 3D-Modells,
**gewendet** (um X oder Y), so wie man das schon gefräste Teil hineinsteckt, um die andere Seite zu fräsen („Soft Jaws“,
Nest). Unabhängig von den Operationen am Teil. Im Baum wechselt man zwischen **Teil** (bzw. Seite 1/2) und **Aufnahme ⊔**;
jede hat eigene Operationen und eigenen Nullpunkt, Bahnen bleiben beim Wechseln gültig.

* **Einstellungen:** Tiefe der Aufnahme, Teil wenden (X/Y), Spiel seitlich (Standard 0,05 mm) und unten, Freistiche in
  den Ecken; Opferblock: Quader oder Rundmaterial, Größe „Rand um die Tasche“ (Rand, Boden) oder feste Maße.
* **Nullpunkt der Aufnahme für Aufspannung 2:** Bleibt die gefräste Aufnahme auf der Maschine gespannt, muss man das
  gewendete Teil nicht neu antasten. In Aufspannung 2 (Einrichtung → Werkstück-Nullpunkt) den Schalter
  **„Nullpunkt der Aufnahme“** einschalten: Frezari rechnet aus, wo das Teil in der Tasche liegt (gewendet wie
  eingestellt, oberste „Tiefe“ in der Tasche, auf dem Taschenboden) und gibt das Programm im Nullpunkt der Aufnahme aus.
  Voraussetzung: Aufspannung 2 ist genauso gewendet wie „Teil wenden“ der Aufnahme (um X bzw. Y) und nicht gedreht –
  sonst erscheint ein Hinweis und der normale Nullpunkt gilt. Ausschalten = wie bisher antasten. NC-Fenster und
  Einrichteblatt nennen „Nullpunkt der Negativ-Aufnahme“. Das seitliche Spiel (z. B. 0,05 mm) bleibt als mögliche
  Abweichung. Test `tests/ui-nest-nullpunkt.cjs`.
* **Form aus** (nur wenn es Modifikationen gibt): Die Tasche entsteht aus dem **Original** oder aus einer Modifikation
  **M1, M2 …** – mit deren verlängerten Flächen und gefüllten Öffnungen, z. B. wenn nach Seite 1 noch ein Steg am Teil
  steht. Genommen wird der Körper in der Lage von Seite 1 („bis Rohteilrand“ = Rohteil von Seite 1). Ändert man die
  Modifikation, wird die Tasche beim nächsten Öffnen der Aufnahme neu erzeugt (Bahnen veraltet); ist sie gelöscht, gilt
  wieder das Original.
* **Bohrungen ignorieren** (Standard an, bis Ø10): Bohrungen im Teil würden in der Aufnahme zu Zapfen, die kaum halten.
  Rundum geschlossene Vertiefungen bis zu diesem Durchmesser werden aufgefüllt; offene Ecken und Schlitze bleiben.
* **Freistiche („Hundeknochen“):** Wo das Teil scharfe Ecken hat, bekommt die Tasche runde Aussparungen, damit der Fräser
  hinkommt und das Teil ganz aufliegt. Sie passen sich automatisch an den **kleinsten Fräser der Aufnahme-Operationen**
  an (+0,1 mm, damit es auch mit gröberem Rechenraster sicher passt). Zu enge Stellen werden gemeldet.
  Mit **„Freistiche für Fräser“** lässt sich die Größe selbst wählen (Durchmesser aus der Fräserbibliothek), z. B. kleinere
  Rundungen für einen dünnen Fräser. Ist der kleinste Fräser der Aufnahme größer als die Freistiche, kommt ein Hinweis.
  Ecken, die mit der Tiefe wandern (Fase, Rundung), bekommen eine durchgehende Nut, die der Kante über die ganze Tiefe
  folgt (dazwischen wird nachgerechnet, bis die Punkte dicht liegen).
* **Innenecken am Teil gerundet** (Haken, Standard aus): Seite 1 wurde mit einem runden Fräser gefräst, das echte Teil
  hat in seinen Innenecken (z. B. wo ein Steg vom Arm abgeht) eine Rundung mit dessen Radius, und in Spalten schmaler
  als der Fräser steht Material. Mit Haken lässt die Tasche dort genau diesen Platz (was ein Schaftfräser mit dem Radius
  von oben stehen ließe), sonst stößt das Teil an der scharfen Kante der Tasche an. **Radius der Innenecken:**
  automatisch vom Fräser der Wandbearbeitungen von Seite 1 (Schlichtfräser, falls Schlichten an; bei mehreren der
  kleinste; Bohren, Fase, Gravieren, Planen zählen nicht), wie ein Fräser aus der Bibliothek oder ein eigener Radius.
* **Mehrere Taschen** (Haken, seit 02.12.2026): mehrere gleiche Taschen im Raster X × Y in einem Opferblock, Abstand von
  Taschenrand zu Taschenrand einstellbar (Standard 6 mm). Beim Einschalten so viele wie die Teile auf Seite 1. Tasche 1
  liegt vorne links. **Teil 2** zeigt dann „Teile in der Aufnahme“: je Tasche ein Knopf (Anordnung von oben gesehen) –
  anklicken schaltet das Teil an oder aus, „Alle“, mindestens eins bleibt an. Voraussetzung: beim Werkstück-Nullpunkt von
  Teil 2 „Nullpunkt der Aufnahme“ an. Gerechnet und geprüft wird das Teil in Tasche 1; im NC-Code werden die Bahnen für
  jedes gewählte Teil um den Taschenabstand versetzt ausgegeben (wie „Modell mit Rohteil“ bei mehreren Teilen).
* **Mehrere Teile auf Seite 1 und Teil 2:** „Mehrere Teile (Kopien) – nur das Modell“ gilt für Aufspannung 1 auch, wenn
  es weitere Aufspannungen gibt. Diese bearbeiten je ein herausgetrenntes Teil: ihr Rohteil ist nur der Bereich des
  ersten Teils (Umriss + halber Abstand), nicht das ganze Brett.
* **Anzeige „Teil“:** In der Aufnahme gibt es oben rechts zusätzlich den Haken „Teil“: Das echte Teil von Seite 1 steckt
  gewendet und halb durchsichtig in der Tasche – so sieht man sofort, ob es passt.
* **Reiter Teil 1 | Aufnahme | Teil 2:** Mit Aufnahme stehen die Reiter in der Reihenfolge der Arbeit. „+ Teil 2“ legt die
  Rückseite an (Teil gewendet wie in der Aufnahme) – mit eigenen Operationen, getrennt von Teil 1.
* **Gespeichert mit dem Projekt:** Die berechnete Aufnahme (Tasche mit Freistichen) wird gepackt in der Projektdatei
  abgelegt (Lagernase: 169 KB) und beim Öffnen übernommen statt neu gerechnet. Neu gerechnet wird nur, wenn sich das
  Teil oder die Taschen-Einstellungen ändern.
* **Exportieren:** „Aufnahme exportieren (OBJ/STL) …“ speichert den Opferblock mit Tasche als 3D-Datei in mm, Ursprung
  Blockmitte unten. Die Endung wählt das Format: OBJ mit gemeinsamen Eckpunkten oder STL binär. Damit lässt sich die
  Aufnahme in einem anderen Programm ändern; die geänderte Datei kann wie jedes Modell wieder geöffnet und gefräst werden.
* Die Tasche ist immer von oben einsetzbar (Hinterschnitte werden aufgefüllt). Bearbeitet wird mit den normalen
  Werkzeugen (Adaptiv, Rest, Schlichten …) – das Zielmodell ist einfach der Block mit Tasche. NC-Name: „… Aufnahme“.
* Code `src/core/nest.js` (Höhenraster 0,025–0,05 mm, Netz mit zusammengefassten ebenen Flächen),
  Oberfläche `enterNest`/`exitNest`/`createNest` in `src/ui/app.js`. Tests `tests/nest.js` (Teil passt hinein, Fräser
  erreicht mit Freistichen alles – ohne nicht, Adaptiv fräst passend) und `tests/ui-nest.cjs`.

## Bereich begrenzen

In jeder Operation (alle Fräsarten, auch Bohren und Gewinde), Reiter **Bereich**:
* **Auswahl „＋ bearbeiten“ / „− nicht bearbeiten“** – gilt für die nächste gezeichnete Form und für angeklickte
  Flächen. Positiv (orange): nur dort wird gefräst. Negativ (rot): dort nicht – der Fräser bleibt mit seinem ganzen
  Durchmesser draußen (Ausschluss um Fräserradius + ½ Rasterzelle vergrößert), egal was unter „Fräser darf“ steht.
  Beides mischbar, z. B. rechte Hälfte bearbeiten, darin eine Spannstelle aussparen. Nur Negatives = alles außer Rot.
* Rechteck, Kreis oder Polygon in der Draufsicht zeichnen; in der Liste schaltet ＋/− jede Form einzeln um.
* **Formen ändern** (05.11.2026): im Bild die Form in der Mitte greifen = verschieben; an den **Griffpunkten** ziehen =
  Größe ändern – Rechteck an einer Ecke (die gegenüberliegende bleibt), Kreis am Punkt auf dem Rand, **Polygon an
  jedem Eckpunkt einzeln** (Modell-Umriss und Polygone mit mehr als 64 Punkten ohne Griffe). In der Liste öffnet **✎**
  die Maße: Mitte X/Y, Breite/Länge (Polygon: um die Mitte gestreckt) bzw. Durchmesser. Code `viewer.js`
  (`_handles`, `dragHandle`), `app.js` (`shapeEditor`); Test `tests/ui-formen.cjs`.
* **Flächen wählen / Flächen aussparen**: Modellflächen anklicken (bei STEP die echten CAD-Flächen), z. B. einen
  Taschenboden (＋) oder eine fertige Fläche (−). Eine Fläche ist immer nur in einer der beiden Auswahlen.
* **Kontur**: oben im Reiter wählbar – **Kontur folgt den Wänden des 3D-Modells** (der Bereich schneidet sie nur zu) oder
  **der gezeichneten Form**: Dann fährt der Fräser an den orangen Formen (Rechteck, Kreis, Polygon, 3D-Modell-Umriss)
  entlang – **außen an der Form**, **innen in der Form** oder **auf der Linie** –, egal wo das Modell liegt (z. B.
  Ausschneiden, Nut, Loch neben dem Teil). Die erste gezeichnete Form schaltet automatisch darauf um. Stellen, an denen
  der Fräser ins Modell oder in eine rote Form schneiden würde, fallen weg (Hinweis). Haltestege wie gewohnt.
* **Kontur an den Wänden des Modells: außen, innen, Bohrungen ignorieren** (30.11.2026): direkt unter „Kontur folgt“
  zwei Haken wie beim Ausräumen – **Außen bearbeiten** (Außenkontur rund um das Teil) und **Innen bearbeiten** (Taschen
  und Bohrungen); beide an = alle Wände, beide aus = keine Kontur (Warnung). Mit „Innen“ erscheint **Bohrungen
  ignorieren bis Ø**: Löcher bis zu diesem Durchmesser (eckige: größte Seitenlänge) bekommen keine Kontur, z. B. weil
  sie später gebohrt werden. Gespeichert wie bisher in `side` (`outer`/`inner`/`all`, neu `none`) plus `ignoreHoles`/
  `holeDia`. Diese Auswahl steht nur noch im Reiter „Bereich“ (früher zusätzlich als „Welche Wände“ im Reiter „Bahnen“).
  Code `app.js` (`renderProfileSides`), `ops2.js` (`opProfile`, Auswahl der Konturen); Tests `tests/einfach.js`,
  `tests/ui-kontur-kante.cjs`.
* **Kontur ab Kante**: „Kontur folgt: **angeklickten Kanten**“ → „◩ Kanten im Bild wählen“ und die Oberkante einer
  Bohrung, eines Zapfens, einer geraden oder geschwungenen Linie anklicken (gold = wird gefräst, nochmal = ab).
  Die Liste der gewählten Kanten steht **nur im Reiter „Bereich“** (seit 30.11.2026, vorher in drei Reitern): jede Kante
  kann dort eine eigene Tiefe bekommen (leer = Vorgabe), ✕ entfernt sie. Die gemeinsame **„Tiefe ab Kante“** steht im
  Reiter „Höhen“ (mit Anzahl der Kanten und eigener Tiefen). Der Fräser fährt an der Wand unter der Kante, von der Kante so tief wie eingestellt (in Schichten).
  Kanten, die an einer Ecke zusammenstoßen, werden in einem Zug um die Ecke gefräst; eine einzelne Linie endet genau
  an ihrem Ende. Im Reiter „Höhen“ zeigt ein goldener Streifen je Tiefe, bis wohin gefräst wird. Die Kanten sind
  dabei der Bereich: gezeichnete Formen, gewählte Flächen und „Fräser darf“ gelten nicht und werden nicht angezeigt.
* **Rohteil ignorieren** (Kontur, Reiter „Höhen“ → Rückzug): Die Kontur rechnet so, als stünde nur das Teil da. Der
  Fräser taucht an der Kontur ein statt oben am Rohteil, die **Sicherheitshöhe zählt ab der Kontur** (bei Kanten: ab
  der höchsten gewählten Kante; Feld „Sicherheitshöhe über der Kontur“, Ebene im Bild). Mit „Abheben: nur so hoch wie
  nötig“ bleibt er zwischen den Stellen knapp über dem Teil, mit „immer auf Sicherheitshöhe“ auf Kontur + Sicherheitshöhe;
  über höheren Stellen des Teils hebt er immer so weit wie nötig. Anfang und Ende liegen auf der normalen
  Sicherheitshöhe. Nur einschalten, wenn dort wirklich kein Rohteil mehr steht (die Prüfung fährt mit dem echten Rohteil).
* **Formen verschieben und Maße:** Jede Form zeigt im Bild ihre Maße (Rechteck B × T, Kreis Ø, auch schon beim Zeichnen).
  Eine Form lässt sich mit der **linken Maustaste greifen und verschieben** (Mauszeiger wird zum Kreuz); die Operation
  muss danach neu gerechnet werden.
* **3D-Modell-Umriss + Abstand** beim **Planen**: Der Planfräser darf dabei um seinen Radius über den Umriss hinaus
  (sonst bliebe bei kleinem Abstand fast nichts zu planen).
* **Bohren / Gewinde**: gezeichnete Formen wählen aus, welche der gewählten Bohrungen gefräst werden (Bohrungsmitte im
  orangen und nicht im roten Bereich); Anzeige „Bohrungen im Bereich 1 / 2“.
* Die Wegsuche „unten bleiben“ des Adaptiv bleibt im erlaubten Bereich. Tests `tests/region.js` (alle Fräsarten: im
  Ausschluss wird nichts abgetragen) und `tests/ui-area.cjs`. Im Fenster „Rohling fräsen“ gibt es keine Bereichswahl.
* Schnellwahl: linke/rechte/vordere/hintere Hälfte.
* **Außen bearbeiten / Innen bearbeiten** (Adaptiv, Rest, 3D-Tasche): je Ebene getrennt schaltbar. Innen = vom Modell
  ringsum umschlossene Taschen, Nuten und Vertiefungen; außen = alles von der Seite Zugängliche (um das Modell,
  Flansche, offene Nuten). Test `tests/sides.js`. Passt der Fräser nicht in eine Nut/Tasche (schmaler als
  Ø + 2 × Aufmaß seitlich), kommt der Hinweis „… mm² über dem Modell bleiben stehen“ – vorher blieb das stumm stehen
  (z. B. Rückdeckel: Ringnut 8,0 mm, Ø7,6 + 2 × 0,2 = 8,0 → passt nicht; mit Aufmaß 0,1 wird sie gefräst).
  Über einer Tasche wird bis zur Rohteil-Oberseite mitgeräumt („Säule“). Wie weit, wählt bei nur innen **„Innen fräsen“**:
  - **nur Taschen** (Standard): nur über Vertiefungen, in die der Fräser bis zum Boden kommt (z. B. Pleuel: nur die Augen).
  - **Taschen mit engen Ausläufern**: dazu schmale Ecken und Zacken der Tasche, in die der Fräser nicht ganz hineinkommt –
    dort bis auf Randhöhe.
  - **alles innerhalb des Randes**: auch der Rand selbst und erhöhte flache Stellen (z. B. Blatt mit breitem Rand und
    erhöhten Flächen: alles bis auf Randhöhe bzw. Boden). Räumt bei manchen Teilen die ganze Oberseite.
  Der Fräser bleibt immer innerhalb des Umrisses; niedrigere Flansche außen gehören nie dazu (seit 02.12.2026). Achtung
  „Bohrungen ignorieren bis Ø“: füllt auch schmale Felder (z. B. zwischen Blattadern) unter diesem Ø auf.
* **Außen/Innen Tiefe begrenzen** (Reiter Höhen, „Tiefe je Seite“): je Seite höchstens so tief, gemessen ab Rohteil oben – z. B. innen nur
  20 mm, außen 30 mm. Gilt fürs Schruppen und Schlichten; die Unterkante (Reiter Höhen) gilt zusätzlich. Auf der Grenze
  wird eine eigene Ebene gefahren, darunter bleibt das Material gewollt stehen (kein Hinweis „Restmaterial“).
  Schon vor dem Rechnen zeigt eine durchsichtige Ebene im Bild, bis wohin gefräst wird: grün außen, violett innen
  (nur in Taschen, die auf dieser Höhe geschlossen sind – wie beim Rechnen), türkis die Unterkante. Beim Tippen
  wandert die Ebene gleich mit. Test `tests/seitentiefe.js`, `tests/ui-messen.cjs`.
  Auch bei **Parallel** und **Wasserlinie**: Bahnen unter der Grenze ihrer Seite fallen weg, die Wand wird bis genau zur
  Grenze geschlichtet; Verbindungen zwischen den Bahnen bleiben auf dieser Seite über der Grenze (darunter steht noch
  Material). Welche Seite ein Punkt hat, gilt wie beim Schruppen auf Höhe der Grenze.
  Gezählt werden nur Stellen weiter als 1,45 × Radius von jeder möglichen Werkzeugmitte (normale Innenecken nicht).
* **Sehr enge Stellen** (Spielraum nur wenige Rasterzellen, z. B. 0,2 mm): Die Wandbahn wird zu einer Kette
  verbunden (nächstes Stück zuerst, unten weiter statt abheben) und taucht schräg im Zickzack ein statt senkrecht.
  Rückdeckel-Ringnut mit Aufmaß 0,1: Raster 0,08 mm → 409 Rampen- / 606 senkrechte Bewegungen; Raster 0,04 mm →
  1398 / 52, 58 statt 83 min. Bei zu grobem Raster kommt der Hinweis „Rechengenauigkeit feiner stellen“.
* **3D-Modell-Umriss + Abstand** (mit Erklärbild): Umriss des Modells von oben, um den Abstand vergrößert (z. B. 10 mm),
  als Bereich mit Begrenzung „innen“ – bearbeitet wird nur bis dahin, auch wenn das Rohteil viel größer ist.
  0 = genau der Umriss, negativ = nach innen verkleinert (z. B. nur die Oberseite). Unter Fräser-Ø + Aufmaß + 0,2 mm
  passt der Fräser nicht ganz um das Modell (Hinweis im Bereich). Ändern des Abstands erneuert den Umriss sofort.
  Der Umriss ist die **äußere Grenze**: Zusätzlich gezeichnete ＋-Formen oder gewählte Flächen wählen **darin** aus
  (Schnittmenge, z. B. Umriss + Rechteck um einen Schriftzug = nur der Schriftzug), seit 02.12.2026. Vorher zählten
  Umriss und Formen zusammen.
* **Werkzeug-Begrenzung**: Fräser ganz innerhalb, Mitte auf der Grenze oder Radius darf hinaus.
* Reiter **Höhen**: Unterkante als Wert – so lässt sich auch die Tiefe begrenzen.

## Abhebehöhe begrenzen (Reiter „Höhen“)

Für lange Fräser oder hohe Teile: **Abhebehöhe begrenzen** + **Höchstens über Rohteil** (mm, ab der Rohteil-Oberseite).
Der Fräser hebt in dieser Operation nie höher ab – auch nicht zwischen den Bahnen, beim Anfahren oder am Ende –, damit
die Maschine nicht an die obere Z-Endlage (Softlimit) fährt. Im Reiter „Höhen“ ist die Höhe im Bild als Ebene zu sehen
(orange mit Grenze, blau = normale Sicherheitshöhe; mit dem Haken „Sicherheitshöhe im Bild zeigen“ ein-/ausblendbar,
wird gemerkt), darunter steht der Wert und nach dem Berechnen der höchste Punkt
der Bahn. Untergrenze: höchster Punkt von Rohteil und Modell + Sicherheitsabstand (sonst Hinweis „zu niedrig“). Alle
Fräsarten halten die Grenze von sich aus ein; eine Schlussprüfung im Rechenkern fängt jede Ausnahme ab
(`info.liftClamped`). Werkzeugwechsel und Parkposition (G53/G28) sind Maschinenkoordinaten und davon unberührt.
Test `tests/lift.js` (alle 9 Fräsarten, Grenze 2 mm und 0 mm).

**Bis wohin gefräst wird** (seit 04.12.2026 immer im Bild, solange der Reiter „Höhen“ offen ist): türkise Ebene
**Unterkante** – auch bei „Modell unten“ –, beim Planen **Abtragtiefe** (Planen kennt keine Ober-/Unterkante, die Felder
gibt es dort nicht), bei der Kontur mit „Durchtrennen“ unter dem Rohteil. Dazu wie bisher Oberkante, Außen/Innen bis und
Tiefe ab Kante. Bohren und Helix: goldene Scheibe **Bohrgrund** je gewählter Bohrung, so tief wie gerechnet (Durchbohren
um, Spitze zugeben, Anbohren). Gewinde und Gravur zeigen keine Ebene (Tiefe hängt vom Platz am Zapfen bzw. von der
Oberfläche ab). Test `tests/ui-hoehen.cjs`.

## Ansicht

Links oben: Modell, Rohteil (durchsichtig), Werkzeugweg und Werkzeug einzeln ein-/ausblenden.
Die Ansicht startet in **Parallelprojektion** (orthogonal); der Würfel-Knopf in der Navigationsleiste schaltet auf
Perspektive um. **Simulation & Prüfung** im Baum hat ein Auge (Simulation ausblenden, Rohteil wieder normal) und ein
Rechtsklick-Menü (starten, prüfen, aus-/einblenden, **löschen**).
Maus wie Tinkercad: rechte Taste ziehen = drehen, mittlere Taste (oder Umschalt + rechts) = verschieben, Rad = zoomen,
Strg + linke Taste = drehen. Tasten: F = einpassen, +/− = zoomen. Ansichtswürfel oben links: Beim Überfahren wird der Bereich farbig, der angeklickt würde. Mitte einer Fläche = gerade
Ansicht; Rand = Kante, Ecke = schräge 45°-Ansicht. Der Tooltip nennt die Ansicht.
Farben: Blau Schnitt · Rot gestrichelt Eilgang · Grün Verbindung · Violett Helix · Gelb Eintauchen.

## Prüfen

„Ergebnis prüfen“ simuliert alle Operationen in voller Rechengenauigkeit und meldet
Eilgänge im Material, Schaftberührung, Verletzung des Bauteils und Restmaterial (Farbdarstellung: rot verletzt,
grün fertig, gelb→blau Rest).

Was „Prüfen“ zusätzlich meldet:

- **Spannmutter (3-Achs):** Die Mutter sitzt eine Ausspannlänge über der Fräserspitze. Fährt sie dort ins Material,
  das nach der Operation noch steht, kommt eine Meldung mit der Stelle; dann ist die Ausspannlänge zu kurz. Den
  Durchmesser stellst du unter Einrichtung → Maschine → „Spannmutter Ø“ ein (Carvera Air: ER11, Ø 16).
- **Modell ragt aus dem Rohteil:** Das wird als eigener Hinweis gezählt, nicht als Verletzung. Die Tiefe einer
  Verletzung zählt ab dem Material, das wirklich da war.
- **Negatives Aufmaß** (Maß korrigieren) gilt auch seitlich. Eine gewollt um 0,1 mm versetzte Wand ist keine
  Verletzung.

### Korrekturen aus der Prüfrunde (05./06.11.2026)

Alle Nutzerprojekte wurden nachgerechnet und geprüft (keine Bauteilverletzung). Behoben wurde:

- **Prüfen bei „Teil ist schon geschruppt“:** Die Prüfung startet jetzt wie die Rechnung vom geschruppten Teil. Vorher
  kamen falsche Meldungen „Eilgang im Material“.
- **Gewinde:** Im Sackloch geht der Fräser nicht mehr unter den Grund, und mehrzahnige Fräser schneiden die ganze Länge.
  Außengewinde (Zapfen) fräsen nicht mehr in die Schulter.
- **Durchgangsbohrung oder Sackloch:** Durch ist eine Bohrung, wenn sie bis zur Unterseite geht oder unter ihr ein
  Hohlraum liegt. Geprüft wird das am Modell selbst (auch bei versetzten Stufen darüber). Nur dann bohrt der Bohrer um
  den „Überlauf“ tiefer. Gilt für Bohren, Bohrung fräsen und Gewinde.
- **V-Carve:** Die Tiefe kommt jetzt immer aus der Breite der Form. Vorher war sie durch ein verstecktes Feld
  „Tiefe“ (0,3 mm) begrenzt. Die Zustelltiefe teilt die Tiefe in Schichten.
- **Laser:** Zwischen zwei Zügen hebt der Kopf an, wenn dazwischen eine höhere Stelle liegt.
- **Gravieren:** Kurze Sprünge beachten auch Rohmaterial, das noch über dem Modell steht.
- **Rohling fräsen mit Planen:** Die Planfläche reicht so weit, wie die Kontur danach außen fräst. So gibt es keinen
  Eilgang ins nicht geplante Material, wenn die Plantiefe größer ist als der Sicherheitsabstand.
- **GRBL, LinuxCNC, Mach3:** Vor dem ersten Werkzeug fährt Z zuerst in Maschinenkoordinaten hoch (`G53 G0 Z…`), weil Z
  beim Start irgendwo stehen kann. Die Carvera war schon richtig.
- **Leere Operation** (z. B. keine Bohrung gewählt): kein Werkzeugwechsel und kein Eintrag in der Werkzeugliste.
- **Ungültige Koordinate (NaN):** Die NC-Ausgabe bricht mit einer Meldung ab, statt still `0` zu schreiben.
- **3D-Tasche:** Steht das Rohteil höher als das Modell, werden die Ebenen darüber jetzt auch gefräst. Vorher trug die
  erste Ebene am Modell alles auf einmal ab. Stücke ohne Länge tauchen nicht mehr senkrecht ein.
- **Bereich „nur innen“:** Über einer Tasche wird auch oberhalb der Wandoberkante gefräst (vorher blieb dort alles stehen
  und die erste Ebene darunter schnitt die ganze Höhe).
- **Adaptiv:** Wo der Rechenkern senkrecht eintauchen will und keine Bahn folgt, fährt der Fräser jetzt eine gerade
  Rampe in die längste freie Richtung.
- **Kontur aus einer gezeichneten Form / Modellkontur:** Wird die Schleife unterbrochen, verbindet Frezari Anfang und
  Ende nur noch, wenn sie wirklich zusammengehören. Vorher konnte eine Sehne quer durchs Teil entstehen.
- **Schlichten der Böden:** Schmale Flächen und Grate bekommen einen eigenen Ring, wenn der Bahnabstand größer ist als
  die ebene Unterseite des Fräsers (Torus: R − Eckenradius). Vorher blieb dort ein Streifen Aufmaß stehen.
- **Negatives Aufmaß seitlich** wirkt bei „Parallel“ und „Wasserlinie“ nicht; jetzt gibt es dazu einen Hinweis.
- **4-Achs, Futter:** Auch 3+1-Schruppen, Umfang und Flanken halten Fräser und Spannmutter vom Futter fern (bisher nur
  Schruppen simultan und Adaptiv). Abstechen gibt keine Bahn aus, wenn die Futtergrenze über dem Rohteil liegt.
- **4-Achs, Eilgänge:** Über dem Rohteil dreht A auf dem kürzesten Weg (höchstens 180°). Vorher drehte A nach
  Luftstücken teils viele volle Umdrehungen (Restschruppen im Beispiel: 88 → 34 min).
- **Noch an der Maschine prüfen:** Verweilzeit `G4 P…` auf der Carvera (Sekunden oder Millisekunden?).

## Umkehrspiel (Spiel der Maschine)

NC-Code → unter „Maschine wählen“: **Umkehrspiel X / Y / Z** in mm (z. B. 0,02 bei Spiel in der Kugelumlaufspindel).
Frezari gleicht es im G-Code aus (wie LinuxCNC): Jede Achse fährt um ± Spiel/2 in ihrer Fahrtrichtung versetzt; kehrt
sie beim Fräsen die Richtung um, muss der Versatz um das Spiel springen. Eilgänge nehmen es unterwegs mit.

**Fließend statt mit Halt (seit 14.11.2026):** Früher kam an jeder Umkehrstelle eine eigene 0,01-mm-Bewegung quer zur
Bahn. Die Steuerung bremst an so einem 90°-Knick fast bis zum Stand – in jedem Kreis viermal („fährt, stoppt, fährt
weiter“; Kolben-Programm: 1816 Halte). Jetzt:
- **Runde Bahn** (Kreis, Helix, Kurve) oder die Achse **ruht vor bzw. nach der Ecke**: Der Versatz läuft auf einem kurzen
  Bahnstück um die Umkehrstelle mit (Länge 10 × Spiel, mind. 0,03 mm; bei Spiel 0,01 also 0,1 mm). Das Stück liegt dort,
  wo die Achse selbst höchstens ¼ des Spiels (mind. 0,002 mm) fährt. Die Bahn knickt nur um etwa 6° (höchstens 14°), die
  Maschine fährt durch. Rest-Abweichung höchstens ¼ des Spiels.
- **Echte Umkehr-Ecke** (die Achse fährt vor und nach der Ecke, z. B. Zickzack): wie bisher Ausgleich im Stand – dort
  bremst die Maschine ohnehin.
Der Hinweis im NC-Fenster nennt beide Zahlen („… Richtungswechsel, davon … fließend in der Bahn und … mit kurzem Halt an
Ecken“). Gemessen an echten Projekten (Spiel 0,01–0,02): 70–95 % weniger Halte. Nach einem Werkzeugwechsel beginnt es neu. Gilt für 3-Achs-Programme und das Rohling-Fenster; der Wert wird
je Maschine im Projekt gemerkt. Messen: Messuhr, aus einer Richtung anfahren, Uhr auf 0, weiter und zurück – was fehlt, ist
das Spiel. Hat die Steuerung selbst einen Ausgleich, nur dort einstellen. Code `compensateBacklash` in `src/core/post.js`,
Test `tests/backlash.js` (Maschine mit Spiel simuliert: Abweichung 0,010 → 0,002 mm; im Kreis kein zusätzlicher Knick über 20°) und
`tests/ui-backlash.cjs`.

## Werkzeuge prüfen vor dem NC-Code (seit 02.12.2026)

Beim Klick auf **„NC-Code“** liegt über dem NC-Fenster zuerst die **Werkzeugübersicht**: je Werkzeugwechsel (in der
Reihenfolge an der Maschine) die Nummer, der Durchmesser groß, ein Kreis in Größe des Fräsers, der Name und die
Operationen dazu. Markiert: **größter** und **kleinster Fräser** sowie ein **eigener Schlichtfräser** (zweiter
Werkzeugwechsel in einer Operation – solche Operationen stehen in einem eigenen Rahmen, die Zeilen mit SCHRUPPEN bzw.
SCHLICHTEN). Hinter jeder Ausräum-Strategie steht, wofür der Fräser da ist („Schruppen“, „Schlichten“, „Schruppen +
Schlichten“), zwischen zwei Fräsern „⇅ Werkzeugwechsel“. Erst nach **„✓ Stimmt so – weiter“** ist das NC-Fenster frei.
Haken „Diese Übersicht nicht mehr anzeigen“ schaltet sie ab (wieder an: Einstellungen → Allgemein). Neue Operationen
schlichten immer mit dem Schruppfräser („gleicher Fräser wie beim Schruppen“); ein eigener Schlichtfräser wird bewusst in
der Operation gewählt und nicht in neue Operationen übernommen. Im Baum steht bei
einer Operation mit eigenem Schlichtfräser „T25 + T21“. Im NC-Code steht vor jedem Werkzeugwechsel ein Klartext-Kommentar,
z. B. `(Werkzeug T21: Schaftfraeser D3,175 x 17mm - D3.175 mm - fuer Adaptives Ausraeumen - Schlichten)`.

## Carvera Air

Der Postprozessor folgt dem offiziellen Makera-Post (Carvera.cps v1.4.6, Einstellung „Stock Air/Z1“):
`T1M6` (Schnellwechsler, Werkzeuglänge misst die Maschine selbst), `M400` + `M851 S100` vor `S… M3`,
Druckluft `M7`/`M9`, Ende `M5`, `M852`, `G28`, `M30`. Kreisbögen G2/G3. Grenzwerte: 13 000 U/min,
Arbeitsbereich 300 × 200 × 130 mm.

Weitere Postprozessoren (NC-Code → Maschine wählen):

| Karte | für | Eigenheiten |
|---|---|---|
| Carvera C1 | Makera Carvera mit Werkzeugwechsler | wie Air, T1–T6 automatisch |
| GRBL | GRBL 1.1, grblHAL, FluidNC (Shapeoko, 3018 …) | Werkzeugwechsel als Pause `M0` mit Hinweis „Z neu nullen“, Rückzug `G53 Z…`; Nebel/Luft ab Werk als `M8` (GRBL 1.1 bricht bei `M7` ab), Einstellung „Steuerung kennt M7“ |
| LinuxCNC | LinuxCNC | `T… M6`, `G43 H…`, `G91.1` (I/J relativ), Ende `M2` |
| Mach3 / Mach4 | Mach3, Mach4, UCCNC | wie LinuxCNC (mit `G91.1`, falls die Steuerung auf absolute I/J gestellt ist), Ende `M30`, `.tap` |
| Fanuc-ähnlich ¹ | Fanuc und Fanuc-Stil (Brother, Mitsubishi …) | `%`, `O0001`–`O9999`, Satznummern bis `N99999` (dann von vorn), `G28`-Rückzug, Koordinaten **immer mit Dezimalpunkt** (`X10.`), `G43 H…` mit der ersten Z-Bewegung, Kommentare in Großbuchstaben |
| Haas ¹ | Haas NGC / Classic | `O01001`, Dezimalpunkt, `G43 H…` mit der ersten Z-Bewegung, Rückzug `G53 G0 Z0.`; Luft = Auto Air Jet `M83`/`M84` (`M7` ist bei Haas Duschkühlung, Flüssigkeit), Nebel → `M8` |
| Siemens Sinumerik ¹ | 808D / 828D / 840D (Siemens-Modus) | Kommentare `;`, `G71`, `T… M6` + `D1`, Rückzug `G0 SUPA Z0 D0` (abschaltbar), Verweilen `G4 F…`, `.mpf` |
| Heidenhain TNC ¹ | TNC 320 / 426 / 530 / 620 / 640, Klartext | Sätze ab 0 nummeriert, `L X+… R0 F…`, Eilgang `FMAX`, Kreise `CC` + `C … DR±`, `TOOL CALL n Z S…`, M-Funktionen im nächsten L-Satz, Verweilen Zyklus 9, Ende `M30` + `END PGM`; Schraubenlinien als Geraden; Datei- = Programmname; kein Nullpunkt-Register (aktiver Preset) |

¹ unter „Industriesteuerungen zeigen“ (damit die Liste kurz bleibt; die gewählte Karte bleibt immer sichtbar).
Laser wird auf Fanuc, Haas, Siemens und Heidenhain nicht ausgegeben (dort liefe sonst die Spindel mit `M4 S…`).

**4-Achs auf allen Steuerungen (seit 18.11.2026):** Vor jedem Drehen der A-Achse fährt Z ganz hoch (Maschinenkoordinaten
bzw. Freifahrhöhe). Dreht A gleichzeitig mit X/Y/Z, muss der Vorschub an der Spitze stimmen: Ohne Umrechnung gilt F nur
für den XYZ-Weg, bei kurzem Weg und großer Drehung würde A dann viel zu schnell drehen. Darum:
* LinuxCNC, Mach3/4, GRBL (grblHAL/FluidNC), Fanuc, Haas, Sinumerik: **inverse Zeit `G93`** – in jedem Satz
  F = 1 / Minuten für diesen Satz (Vorschub / Weg der Spitze am Teil), danach zurück auf `G94`. Bei manchen Fanuc ist G93
  eine Option.
* Carvera: eigene Umrechnung für die Firmware (wie bisher).
* Heidenhain und eigene Maschine: zeitgleicher Vorschub (F für den XYZ-Weg, bei reiner Drehung °/min), mit Hinweis.
Test `tests/steuerungen.js`.
Haas, Siemens und Heidenhain sind nach Handbüchern und dem FreeCAD-Heidenhain-Post gebaut, aber **nicht an einer echten
Maschine geprüft** – erst im Simulations-/Testlauf der Steuerung bzw. mit Abstand über dem Teil laufen lassen.

Für **alle** Maschinen unter „Weitere Einstellungen der Maschine“ (seit 09.11.2026):
* **Höchste Drehzahl der Maschine** – Vorgabe ist ein typischer Wert der Steuerung (Haas 8100, Fanuc/Siemens/Heidenhain
  12 000 …). Höhere Drehzahlen aus den Operationen werden darauf begrenzt (mit Hinweis).
* **Nullpunkt-Register** G54 … G59 (nicht bei Heidenhain und eigenen Maschinen). Die Zeile „Nullpunkt (G55)“ im NC-Fenster
  zeigt das gewählte Register.

Fehler behoben 09.11.2026: Der Fanuc-Post schrieb ganze Zahlen ohne Punkt (`X10`) – eine Fanuc ohne
„Dezimalpunkt-Programmierung“ liest das als 0,01 mm. Jetzt `X10.` (auch `I`/`J`, Verweilen `G4 X1.`).
Test `tests/posts.js`: gleiche Bahn (Geraden, Kreis, Helix, Verweilen, Drehzahlwechsel, zwei Werkzeuge, Kühlung) durch
alle Posts, zurückgelesen (G-Code mit dem eigenen Leser, Klartext mit einem kleinen Heidenhain-Leser im Test) – trifft
alle Punkte auf 0,01 mm; dazu Dezimalpunkt, Drehzahlgrenze, G54 … G59.
**Eigene Maschine** ohne Programmieren: NC-Code → „+ Eigene Maschine“, Befehle für Programmanfang, Werkzeugwechsel,
Spindel, Kühlung und Programmende eintragen (Platzhalter `{T}`, `{S}`, `{NAME}`, `{SEC}`); rechts erscheint sofort ein
Beispielprogramm. Für Fortgeschrittene: `.js`-Postprozessor in den Postprozessor-Ordner legen (Achtung: das ist
Programmcode und läuft mit den Rechten von Frezari – nur Dateien aus vertrauenswürdiger Quelle)
(Aufbau wie in `src/core/posts.js`).

## Tests

Übersicht aller Prüfwerkzeuge und Testgruppen: [tests/README.md](tests/README.md). Regeln für KI-Agenten: [AGENTS.md](AGENTS.md).

Prüfung einer NC-Datei: `node tests/nc-check.mjs datei.cnc [Breite Tiefe Höhe]` (lesbar, Spindel an beim Schneiden,
Drehzahl ≤ 13 000, Vorschub bei jedem G1, Arbeitsbereich, M30). Komplett-Durchlauf mit eigenem Bauteil:
`FW_MODEL=/pfad/teil.obj FW_TEST=tests/ui-realteil.cjs npx electron .`
Restbearbeitung messen (Adaptiv groß → Rest kleiner, je Operation Leerschnitt, Eilgang, Zeit nach Bewegungsart,
Restmaterial danach; Vergleich mit normalem Adaptiv ohne Restbezug):
`FW_MODEL=/pfad/teil.obj FW_BIG=8 FW_SMALL=4,2 FW_TEST=tests/ui-rest.cjs npx electron .` (`FW_ALLOW0=1` ohne Aufmaß,
`FW_COMPARE=0` ohne Vergleich). Ergebnis Kurbelgehäuse 12 ccm (Oberseite 25 mm tief): Rest Ø4 4,4 min statt 129 min
als normales Adaptiv, Rest Ø2 9 min statt 749 min, keine Bauteilverletzung; übrig bleibt nur das Aufmaß.
Schwachstelle: kleine geschlossene Bohrungen räumt der Rest Ebene für Ebene mit je einer Helix aus (Ø2: 5,8 von 9 min) –
solche Bohrungen besser bohren.

`npm test` – Rechenkern-Gesamtablauf (Schruppen → Rest → Schlichten → G-Code → G-Code zurücklesen →
unabhängige Simulation), alle Fräsertypen, strikte Zustelltiefe, Bohren/Gewinde/Kontur/Tasche (Gewindegeometrie,
Drehrichtung, Steigung je Umdrehung), Rohling (Vielecke, Nullpunkt, Querzustellung), Adaptiv „unten bleiben“ und
unsichtbare Oberflächentests, darunter die englische Oberfläche (sucht automatisch nach deutschen Resten), Nullpunkt und
Seite 2 (`tests/ui-sides.cjs`). `npm run test:kern` nur Rechenkern.

**Nur betroffene Tests** (`npm run test:schnell`): lässt nur die Testgruppen laufen, die eine Änderung seit ihrem
letzten Bestehen betrifft, und schreibt zu jeder den Grund dazu (z. B. „weil: finish.js: floorStay“).
`npm run test:liste` zeigt nur an, was laufen würde. `node --expose-internals tests/run-all.js --nur=Schlicht` lässt nur
Gruppen mit diesem Namensteil laufen. So funktioniert es (`tests/auswahl.js`): Nach jeder bestandenen Gruppe wird
gemerkt, was sie benutzt hat (`node_modules/.cache/frezari-tests/stand.json`).
- Rechenkern-Tests: welche Funktionen in `src/` wirklich aufgerufen wurden, je Funktion ein Fingerabdruck ohne
  Kommentare und Leerzeichen. Dafür werden die Rechenkern-Tests etwa 10 % langsamer. Geänderte Kommentare und neue
  Hilfsfunktionen lösen nichts aus, Code außerhalb von Funktionen (z. B. Voreinstellungen) dagegen alle Tests, die die
  Datei laden. Tests mit dem Rechner-Pool zählen ganze Dateien.
- Oberflächen-Tests: ganze Dateien (Testskript, `electron/`, `index.html`, `src/ui`, `src/worker`). Bei Änderungen
  am Rechenkern läuft nur der Rauchtest mit.
- Eine fehlgeschlagene Gruppe läuft beim nächsten Mal wieder.
- Vor dem Committen trotzdem `npm test` laufen lassen.

**Jeder Knopf** (`tests/ui-knoepfe.cjs`, in `npm test`): alle Knöpfe der Werkzeugleiste, jede Bearbeitung mit allen
Reitern, Rechnen, Simulation, Prüfen, NC für jede Maschine, Einrichteblatt, Speichern/Öffnen, Rückgängig,
Einstellungen, Ansicht, 4-Achs. Jeder JavaScript-Fehler in der Oberfläche zählt als Fehler.

**Sicherheit aller Fräsfunktionen** (`tests/ui-alle.cjs`, in `npm test`): alle 9 Operationsarten auf der Lochplatte, auf
Seite 1 und auf Seite 2 (gewendet). Je Seite: Prüfung ohne Bauteilverletzung, ohne Eilgang im Material, ohne
Schaftberührung; NC-Datei mit `nc-check` geprüft; der G-Code wird zurückgelesen und selbst nachsimuliert – er muss
dasselbe abtragen wie die geprüften Bahnen (Gewinde ausgenommen: seitlicher Hinterschnitt ist im Höhenraster nicht
darstellbar). Ergebnis 16.10.2026: alles sauber.

**4-Achs** (in `npm test`, zusammen etwa 45–60 min; `node tests/run-all.js --ohne-4achs` lässt sie weg):
`tests/rotadaptive.js` rechnet Adaptiv 4-Achs am Impeller und (falls vorhanden) am Verdichterrad T28
(`FW_TURBO=…` oder `~/3D Modelle/OBJ/T28_Verdichterrad_D59.stl`): Prüfung wie „Ergebnis prüfen“, gleicher Endzustand und
mindestens 15 % schneller als Schruppen simultan (jeweils mit Vorschlichten), mittlerer Spanquerschnitt ≤ Einstellung.
`tests/rotary.js` rechnet den Impeller komplett (Schruppen 3+1, Vorschlichten, Umfang, Flanken, Abstechen) und prüft:
Modell nicht verletzt (Eindringtiefe mit Schaft und Mutter), kein Eilgang im Material (Schruppen je Seite im feinen
Höhenraster), Schaft/Mutter frei, Abdeckung der Flächen, Abstich, G-Code zurückgelesen = Bahnen, keine ungeprüften
Eilgänge im G-Code, Nachsimulation aus dem G-Code trägt dasselbe ab. `tests/ui-rotary.cjs` macht dasselbe über die
Oberfläche (Einrichtung, Werkzeugleiste, Prüfung, Simulation, NC, Speichern/Laden). „Ergebnis prüfen“ dauert in 4-Achs
einige Minuten (jede Bahn wird exakt gegen das Modell nachgerechnet).

**Schaftschutz (Parallel-Schlichten):** Steht im Fräserkreis Material höher als die Schneide lang ist (z. B. in einer
nur vorgebohrten Bohrung), wird die Bahn – auch die kurze Verbindung zwischen zwei Bahnen – so weit angehoben, dass nur
die Schneide arbeitet; dort bleibt Material stehen, mit Hinweis „Schneide zu kurz“. Parallel rechnet dafür mit dem
Rohteil nach den Operationen davor (wird veraltet, wenn sich eine davon ändert).

## Aufbau (für Entwickler)

| Datei | Inhalt |
|---|---|
| `src/core/grid.js` | Höhenraster, Abstandstransformation, Scheiben-Maximum |
| `src/core/tools.js` | Fräsertypen, Profil, Schnittwert-Rechner |
| `src/core/clmap.js` | Werkzeug-Höhenkarte (Fräser auf Modell absenken, inkl. Schaft) |
| `src/core/adaptive.js` | Adaptives Ausräumen je Ebene (konstante Umschlingung, Helix, Verbindungen) |
| `src/core/ops.js` | Operationen: Adaptiv, Rest, Planen, Parallel, Wasserlinie |
| `src/core/ops2.js` | Bohren, Gewinde, Kontur, 3D-Tasche |
| `src/core/chamfer.js` | Fase: Kanten am Netz finden, Schnitt-Plan, exakte Prüfung (Wand/Boden/Kante/Rohteil), Fasen-Zugabe für die Prüfung |
| `src/core/finish.js` | Schlichtgang: exakte Werkzeug-Absenkung auf das Dreiecksnetz, Wasserlinie, Böden |
| `src/core/holes.js` | Bohrungen/Zapfen im Modell finden, metrische Regelgewinde |
| `src/core/rotary.js` | 4-Achs-Kern: Rohteil-Karte R(x, θ), exaktes Absenken bei beliebigem A, Schruppen 3+1, Umfang, Abstechen, Prüfung; Feinkarte fürs Bild (`withGaps`) |
| `src/core/radpar.js`, `src/worker/rad-worker.js` | Rohteilkarte auf allen Kernen (gemeinsamer Speicher, bitgenau), Bild-Abschnitte bauen |
| `src/core/radmesh.js` | Bild des 4-Achs-Rohteils: Spalten mit Lücken → Dreiecksnetz in Abschnitten (längs und im Winkel), nur Geändertes neu |
| `src/core/rotholes.js` | Bohrungen quer zur Drehachse: suchen, von Hand, Öffnung prüfen, je Bohrung drehen und die 3-Achs-Operation (Bohren, Helix, Gewinde) im gedrehten Rahmen rechnen, Futter/Mutter prüfen |
| `src/core/rotthread.js` | 4-Achs Gewinde: Soll-Profil, Fräserform dagegen (größte Tiefe je Lage), Durchgänge, Schraubenlinie, Prüfungen (Bund, Futter, Mutter) |
| `src/core/flank4.js` | 4-Achs Flanken: Schnitte (Ebenen/Zylinder/Schichten über der Nabe, exakt verkettet), Grund zwischen den Schaufeln, Abtastung mit Kantenrollen, A-Verlauf (Glättung + Programmierung), Wenden, Verbindungsprüfung |
| `src/core/rotadaptive.js` | 4-Achs Adaptiv: Schichten abwickeln, 3-Achs-Adaptiv darauf, zurückwickeln, Naht, Nachprüfung |
| `src/core/rotjob.js` | 4-Achs-Aufträge: Einrichtung, Operationsarten, Rohteil nach Operationen, Prüfung |
| `src/ui/rotary-ui.js` | 4-Achs in der Oberfläche: Bahnen im Teilrahmen, Simulation mit kreisendem Werkzeug, Prüfergebnis |
| `src/core/stocksim.js` | Materialabtrag-Simulation mit Kollisionserkennung |
| `kern/` → `src/core/kern.wasm`, `src/core/kern.js` | Rechenkern in Rust (Werkzeug gegen Netz, Rohteil-Abtrag), Lader mit Rückfall auf JavaScript |
| `src/core/pool.js`, `pooltasks.js`, `src/worker/pool-worker.js` | Rechner-Pool: Ebenen auf alle Prozessorkerne verteilen (Programm: Web-Worker, Tests: worker_threads) |
| `src/core/post.js`, `posts.js` | Postprozessor-Kern und Maschinen |
| `src/core/gcode.js` | G-Code lesen (Rückprüfung) |
| `src/worker/` | Rechen-Worker (`compute-worker.js` hört sofort zu, `compute-main.js` rechnet), Pool-Worker, STEP-Import (occt-import-js) |
| `src/ui/` | Oberfläche (three.js) |
| `src/ui/i18n.js`, `i18n-en.js` | Sprache: Deutsch im Code, englisches Wörterbuch (`{0}` = Platzhalter) |
| `src/ui/settings.js` | Programmeinstellungen |
| `src/ui/bugreport.js` | Fehler melden: Fenster, letzte Fehlermeldungen (ohne Pfade); die GitHub-Adresse baut `fw:report` in `electron/main.cjs` |
| `src/ui/update.js` | Nach neuen Versionen suchen: automatisch (Start + Zeitgeber), Hinweis, Knöpfe; die Anfrage an GitHub macht `fw:updateCheck` in `electron/main.cjs` |
| `src/ui/diagrams.js`, `tooldraw.js` | Erklärzeichnungen zu Werten und Fräsermaßen |
