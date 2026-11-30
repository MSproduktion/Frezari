# Sicherheit / Security

## Sicherheitslücke melden / Reporting a vulnerability

**Bitte nicht als öffentliches Issue melden.** Nutze die vertrauliche Meldung auf GitHub:
[Security → Report a vulnerability](https://github.com/MSproduktion/Frezari/security/advisories/new)
(in Frezari: Hilfe → Fehler melden → „Vertraulich melden“).

**Please do not open a public issue.** Use GitHub's private reporting:
[Security → Report a vulnerability](https://github.com/MSproduktion/Frezari/security/advisories/new).

Hilfreich sind: betroffene Version, Schritte zum Nachstellen, und was ein Angreifer damit erreichen kann.
Die Betreuer des Projekts antworten dort; nach der Behebung wird die Lücke veröffentlicht.

## Was als Sicherheitslücke gilt / Scope

- Eine präparierte Datei (Projekt `.fwk`, STEP, STL, OBJ, IGES, DXF/SVG) kann beim Öffnen Code ausführen,
  Dateien lesen oder schreiben oder Links/Programme starten.
- Frezari schickt Daten irgendwohin, ohne dass der Nutzer es auslöst.
- Ein Release-Paket enthält etwas anderes als den Quellcode dieses Repos.

**Kein** Sicherheitsfehler, sondern ein normaler (aber wichtiger) Fehler: falscher G-Code, Kollisionen, Fräsbahnen
durchs Modell. Bitte als Issue „Fehler melden“ – mit dem Hinweis, ob er an einer Maschine auftrat.

## Bekannte Grenzen / Known limitations

- **Eigene Postprozessoren** (JavaScript im Postprozessor-Ordner) sind Programmcode und laufen mit den Rechten von
  Frezari. Nur Dateien aus vertrauenswürdiger Quelle dort ablegen.
- Die Release-Pakete sind nicht von Apple oder Microsoft signiert (macOS: nur ad-hoc).

## Schutzmaßnahmen im Programm / Hardening

Nach der [Electron-Sicherheits-Checkliste](https://www.electronjs.org/docs/latest/tutorial/security):
Sandbox und Context Isolation an, keine Node-Funktionen im Fenster, strenge Content-Security-Policy (keine
Inline- oder `data:`-Skripte), Navigation gesperrt, Links nur `https://` in den Browser, jeder Befehl an den
Hauptprozess prüft den Absender, Dateien werden nur dort geschrieben, wo der Nutzer selbst gespeichert hat.
Geprüft in `tests/ui-fehler-melden.cjs`.
