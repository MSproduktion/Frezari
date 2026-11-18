# 4-Achs-Bearbeitung (Drehachse A) – Plan und Stand

Ziel: 4-Achs-Fräsen in Frezari, zuerst für die **Carvera Air mit 4.-Achs-Modul (ohne Reitstock)**, später
universell. Testteil: Impeller `~/3D Modelle/OBJ/Impeller für test/impeller-Body.obj`.
Werkzeuge: Schruppen Schaftfräser Ø3,175 × 12 mm Schneide, Schlichten Kugelfräser Ø2 × 12 oder Ø3,175 × 12,
Schaft jeweils Ø3,175. Rohmaterial zunächst Ø54.

## Recherche (16.10.2026)

* **Carvera Air 4.-Achs-Modul**: Werkstück bis Ø92 × ca. 200 mm, Harmonic-Getriebe, NEMA 17; Drehzahl laut Händler
  2400°/min (Angaben schwanken – an der Maschine prüfen).
  [Core Electronics](https://core-electronics.com.au/makera-carvera-air-4th-axis-module.html)
* **Achse**: A dreht um X (Tischachse, endlos, ohne TCP) – Community-Post `Carvera.cps`
  (`createAxis({table:true, axis:[1,0,0], cyclic:true, tcp:false})`).
  [Carvera_Community_Profiles](https://github.com/Carvera-Community/Carvera_Community_Profiles)
* **Drehrichtung**: ab Firmware 0.9.6 Rechte-Hand-Regel um +X (vorher umgekehrt).
  [DeskProto: Makera Carvera](https://www.deskproto.com/support-tips-tricks/dp-tips-makera-carvera.php)
* **Nullpunkt**: Y0/Z0 auf der Drehachse – die Firmware rechnet den Drehradius aus Y/Z im Werkstücksystem
  (`Robot.cpp`, `append_milestone`). X0 frei (Vorschlag: rechte Stirnseite des Rohteils).
* **Vorschub mit A**: F gilt für den XYZ-Weg; ist die A-Bewegung am Werkzeug (Radius √(Y²+Z²), Umfang + 30 mm)
  schneller, bremst die Firmware selbst. Reine A-Bewegung: F wird auf den Umfang umgerechnet.
  Der Postprozessor gleicht aus, damit die Schnittgeschwindigkeit stimmt.
* **A positionieren**: offizieller Post: `G53 G0 Z-2` (Z ganz hoch), dann `G92.4 A<Winkel> R0` (fährt A auf den
  Winkel und kürzt den Zähler auf 0–360°), dann `G0 A…`.
  [MakeraInc/CarveraProfiles](https://github.com/MakeraInc/CarveraProfiles), Firmware
  [MakeraInc/CarveraFirmware](https://github.com/MakeraInc/CarveraFirmware)

## Analyse Impeller

Ø53 × 38 mm, Drehachse im Modell = Z. Nabe Ø30, 5 Schaufeln bis Ø53 (Z 1–15), stark verdreht (≈45° auf 8 mm),
Stirnfläche, Kegel bis Z 38. Erreichbarkeit mit Fräser senkrecht zur Drehachse:
**radial (Fräser zeigt auf die Achse) 76 % der Fläche, mit seitlichem Versatz (Y ≠ 0) 100 %.**
→ Werkzeug steht senkrecht, A dreht das Teil, Y darf versetzt sein. Jede Stellung = 3-Achs-Aufgabe in einem um A
gedrehten Rahmen. Exaktes Absenken (`MeshQuery`) je Rahmen: Aufbau 23 ms, Abfrage 27 µs.

## Bauweise

* Maschinenkoordinaten mit A: Punkt am Teil p → Maschine Rx(A)·p. Werkzeug immer senkrecht (−Z).
* **Rohteil-Zustand**: Außenradius-Karte R(x, θ) (Dexel-Strahlen von der Achse nach außen). Was der Fräser von außen
  abträgt, wird kleiner; Hohlräume unter Überhängen bleiben „voll“ (vorsichtig: lieber Luft fräsen als anstoßen).
* Für 3+1 je Winkel: Draufsicht-Höhenraster aus R(x, θ) → bestehendes Adaptiv rechnet unverändert.

## Etappen

1. **Rechenkern** `src/core/rotary.js` (mit Tests am Impeller, ohne Oberfläche):
   Modell auf X-Achse legen, Rahmen drehen, R(x, θ)-Rohteil mit Abtrag (Schaft-, Kugel-, V-Fräser), Höhenraster je
   Winkel, Prüfung gegen das Modell (keine Verletzung).
2. **Schruppen 3+1**: Winkel automatisch (z. B. 4 Seiten oder je Schaufelkanal) oder von Hand; je Winkel Adaptiv bis
   zur Achsebene, Rohteil wird mitgeführt; A dreht nur zwischen den Seiten (sicher hoch, dann drehen).
3. **Schlichten simultan**: (a) Umfang/Spirale – Fräser radial, X/Z/A gleichzeitig (Nabe, Kegel, Kanalgrund);
   (b) Flächen, die radial nicht erreichbar sind (Schaufelflanken): Fräser mit seitlichem Versatz, A folgt der
   Flächennormale, Kugelfräser; Kollisionsprüfung über exaktes Absenken im jeweiligen Rahmen.
4. **Abstechen** (immer zuletzt): Einstich mit Schaftfräser, A dreht; Zugabe am Teil links und optional Reststeg-Ø.
5. **Postprozessor** Carvera Air mit A, dann allgemein (Achsname, Drehrichtung, Achse um X/Y, Vorschubart).
6. **Oberfläche**: Einrichtung „4-Achs“ (Modellachse, Rundmaterial, Spannlänge, Futter), Operationen, Ansicht mit
   Drehachse, Simulation mit drehendem Rohteil, Prüfung, Hilfe/Übersetzung.

## Stand

* 16.10.2026: Recherche, Analyse, Plan. Beginn Etappe 1.
* 16.10.2026: Etappen 1–6 umgesetzt (Rechenkern `src/core/rotary.js`, Aufträge `src/core/rotjob.js`, Oberfläche
  `src/ui/rotary-ui.js`, Einrichtung „Maschine: 4-Achs“, Werkzeugleiste, Prüfung, Simulation, NC mit A).

### Messwerte Impeller (Test `tests/rotary.js`, grobe Testwerte)

| Operation | Fräser | Zeit | Prüfung |
|---|---|---|---|
| Schruppen 3+1, 4 Seiten, Zustellung 4 | Schaft Ø3,175 | ≈ 295 min | Modell frei, kein Eilgang im Material (Seiten im 0,05-mm-Raster geprüft), Mutter frei |
| Vorschlichten Umfang, 0,3 Aufmaß, 1,5 je Durchgang | Schaft Ø3,175 | ≈ 38 min | frei |
| Schlichten Umfang, 0,6 je Umdrehung | Kugel Ø2 | ≈ 11 min | frei (Schaft am Haltestück: dort 0,05-mm-weise höher) |
| Flanken, Bahnabstand 0,8 | Kugel Ø2 | ≈ 52 min | frei, 9 von 22 646 Punkten nicht erreichbar |
| Abstechen, Zugabe 0,3 | Schaft Ø3,175 | ≈ 13 min | bis Reststeg Ø19 (Mutter, Ausspannlänge 18) |

Abdeckung der Flächen (ohne Wurzel): 93 % ≤ 0,05 mm, nichts > 0,3 mm. G-Code zurückgelesen = Bahnen (≤ 0,001 mm).

### Schruppen simultan (16.10.2026, Wunsch: „echte fortgeschrittene 4-Achs“, Bereich, keine Leerfahrten)

Bauweise wie die bewährten Rotary-Schrupper (Vectric, Fusion „Rotary“, Mastercam): zylindrische Schichten, Fräser
radial; je Schicht Spirale oder Zeilen, automatisch die schnellere. Restmaterial über die Rohteil-Karte (Stand nach den
Operationen davor), nur Stücke mit Material, Lücken ≤ ½ Umdrehung bzw. 5 mm mit Verbindungsvorschub. Einstieg seitlich im
Freien, sonst Rampe um die Achse (jede Stelle exakt gegen das Modell). Bereich X von/bis + Tiefengrenze auch für 3+1 und
Umfang. Impeller: 86 min, 60,9 cm³ (3+1: 295 min, 56,5 cm³); Luftanteil ≈ 16 %. 3+1 danach nur noch Rest (≈ 20 min).
3+1-Leerwege: Luftteil von Helix und Zickzack-Rampe jetzt mit Verbindungsvorschub (gilt auch fürs 3-Achs-Adaptiv).

### Adaptiv 4-Achs (16.10.2026, Wunsch: „wie Adaptive Clearing, aber echte 4-Achs“, universell, Verdichterrad T28)

Recherche: In der Industrie wird 4-Achs-Adaptiv als **abgewickeltes 2D-Adaptiv** gemacht (Fusion 360 „Wrap“ bei 2D
Adaptiv/Tasche/Kontur, Mastercam „Achsersetzung“) bzw. als eigene Rotary-Schruppstrategie (Fusion „Rotary Pocket“).
Laufräder fräst man fertig mit 5 Achsen (hyperMILL Impeller: Taschen zwischen den Schaufeln, VoluMill, Flankenfräsen).

Umsetzung (`src/core/rotadaptive.js`): je Schicht abwickeln (v = ρ · A, ρ = Schicht-Oberkante), 3-Achs-Adaptiv darauf
(eigene Werkzeug-Höhenkarte aus exaktem Absenken je Winkel, `ctx.CL`), zurückwickeln; Naht in zwei Durchgängen; Material
über der Schicht als Hindernis (Streifen-Regel); feine Zustellung mit gleichem Spanquerschnitt; Schlusslauf am Modell;
Nachprüfung jeder Bewegung gegen die Rohteil-Karte.

Gefundene und behobene Ursachen (je gemessen, Verdichterrad, eine Kette bis Modell + 0,3):
1. 2D-Kern traf die Umschlingung nur zu ~62 % (Sichel = wenige Rasterzellen, Suche zur kleineren Seite) → Ausgleich
   von Schritt zu Schritt (gilt auch 3-Achs). Testplatte 58 → 38 min.
2. Freies Rohteil-Ende: Fräser durfte nicht ganz ins Freie → Helix statt Einstieg von der Seite.
3. Naht doppelt im Bild → Rampen bei jedem Umlauf. Lösung: Naht als Wand, zweiter Durchgang um 180° versetzt.
4. Einfahren neben Schaufeln: vorsichtiges Raster/Randzellen hielten das Modell für Rest → Rampen von ganz oben.
   Modell-Außenradius je Strahl (Hc) und genauer Fräserkreis (`exactEnter`, Nachprüfung fängt jeden Kontakt ab).
5. Rippen (radial stehender Fräser, ebene Stirn) galten als Material → Mindestdicke je Schicht = Rippenhöhe.
6. Verbindungen, die tangential an frisch gefräster Wand streifen, wurden gebremst → wie 3-Achs: ≤ ½ Zelle erlaubt.
7. Rohteil-Karte kannte nur den äußersten Radius → **Lücke je Strahl** (radiales Dexel-Modell). Nebenbei behoben:
   Berührung nur des unteren Teils eines Strahls (Spitze außerhalb des Fräsers) wurde nicht erkannt.
8. Simultan/Schlusslauf, Zeilen entlang X: Zeilenabstand der letzten Bahn nach dem kleinsten Radius → außen Lücken
   breiter als der Fräser. Jetzt nach dem größten Radius der Bahn.

| Kette bis Modell + 0,3 (Ø3,175, Ausspannlänge 18) | Impeller Ø54 | Verdichterrad T28 Ø60 |
|---|---|---|
| Adaptiv 4-Achs + Vorschlichten | **89 min** | **93 min** |
| Schruppen simultan + Vorschlichten | 136 min | 132 min |

Schruppen simultan ist durch die genauere Rohteil-Karte langsamer geworden (Impeller 86 → 122 min): Es sieht jetzt
Material, das es vorher übersehen hat.

### Flanken neu (19.10.2026, `src/core/flank4.js`)

Anlass: Propellerblatt (Tragflächenprofil, entlang der Achse) wurde nur an einem Streifen und zackig bearbeitet.
Bauweise: Ringe quer zur Achse (Propeller) oder auf Zylindern (Impeller), A folgt der geglätteten Normalen (Neigung
5°) mit Programmierung nur an Engstellen, Rollen über Kanten, Halbkreis-Wenden, Verbindungsprüfung innen.
Propeller 130 mm: Blätter 100 % ≤ 0,05 mm, ohne Verletzung, 6 s Rechenzeit; Rest = Nabe (Schaft). Siehe MEMO.md.

### Gelöste Fehler

* Schruppen: Eilgang bis knapp über die nächste Ebene, obwohl am Rand des Fräserkreises noch ein schmaler Grat stand
  (Rasterzelle galt als frei). Jetzt entscheidet ein vorsichtiges Raster (Zelle erst frei, wenn ganz abgetragen) über
  Eilgänge und Einfahrhöhen – gilt auch fürs 3-Achs-Adaptiv.
* Umfang: Schaft/Mutter nur gegen das Modell geprüft, nicht gegen das Rohteil → eigene Rohteil-Karte je Durchgang.
* Abstechen: Futter berücksichtigt (Werkzeugteile, die über die Futterseite reichen).

### Offen / später

* Schruppzeit: vor allem die vorsichtigen Schnittwerte (500 mm/min, ae 0,32) – an der Maschine erproben und erhöhen.
* V-Fräser in 4-Achs (Rechenkern kann jedes Profil, noch nicht am Impeller geprüft).
* Kanalgrund an der Wurzel (ohne Rundung im Modell nicht erreichbar).
* Andere Maschinen: Achsname/Drehrichtung im Postprozessor (`job.rotary`).
