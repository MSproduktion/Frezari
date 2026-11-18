---
name: frezari-pruefen
description: Frezari nach einer Änderung prüfen – passende Tests wählen, unsichtbar ausführen, Ergebnis auswerten. Benutzen, bevor eine Arbeit als fertig gemeldet oder committet wird.
---

# Frezari prüfen

## 1. Was ist betroffen?

```sh
npm run test:liste
```

Die Liste nennt jede Testgruppe, die seit ihrem letzten Bestehen von einer Änderung betroffen ist, mit Grund (z. B.
„weil: finish.js: floorStay“). Ist noch nichts gemerkt (frischer Checkout), läuft beim ersten Mal alles.

## 2. Ausführen

| Lage | Befehl |
|---|---|
| Normalfall | `npm run test:schnell > /tmp/frezari-schnell.log 2>&1` |
| Ein Bereich | `node --expose-internals tests/run-all.js --nur=Schlicht` |
| Ein einzelner Rechenkern-Test | `node tests/<name>.js` |
| Ein einzelner Oberflächentest | erst `node --check tests/ui-<name>.cjs`, dann `FW_NOASK=1 FW_OUT=/tmp/fz FW_TEST_USERDATA=/tmp/fz/profil FW_TEST=tests/ui-<name>.cjs npx electron .` |
| Vor dem Commit | `npm test > /tmp/frezari-voll.log 2>&1` (40–60 min, im Hintergrund) |

Unter Linux ohne Bildschirm `xvfb-run -a` vor `npx electron` bzw. `npm test` setzen.
Ein Oberflächentest darf **nie** ein sichtbares Fenster öffnen. Darum immer zuerst `node --check` ausführen.

## 3. Auswerten

```sh
grep -c '^OK' /tmp/frezari-voll.log; grep -E '^FEHLER|>>> .*: FEHLER' /tmp/frezari-voll.log; tail -3 /tmp/frezari-voll.log
```

- Fertig ist es erst bei `Alle Tests bestanden.` bzw. Exit-Code 0.
- Schlägt ein Test fehl, suchst du die Ursache im Code. Grenzwerte und Prüfungen werden nicht gelockert.
  Das gilt besonders für Bauteilverletzung, Eilgang im Material und Schaftberührung.
- Testbilder landen in `FW_OUT` bzw. `/tmp/frezari-test-*`. Bei Zweifel am Bild nachsehen.
- Ein NC-Ergebnis zusätzlich prüfen: `node tests/nc-check.mjs datei.cnc [Breite Tiefe Höhe]`.

## 4. Melden

Ergebnis mit Zahlen nennen, zum Beispiel „2009 OK, 0 FEHLER“. Übersprungene Gruppen, etwa `--ohne-4achs` oder fehlende
Testmodelle, ausdrücklich erwähnen. In `MEMO.md` den Stand der Sitzung eintragen.
