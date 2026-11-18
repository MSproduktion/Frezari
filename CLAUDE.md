# CLAUDE.md

Alle Regeln für KI-Agenten stehen in AGENTS.md (gilt auch für Claude Code):

@AGENTS.md

## Nur für Claude Code

- Skills dieses Projekts (`.claude/skills/`):
  - `/frezari-pruefen`: passende Tests zur Änderung wählen, unsichtbar ausführen, Ergebnis auswerten
  - `/frezari-ui-test`: neuen Oberflächentest nach dem Muster der vorhandenen schreiben
- Lange Läufe (`npm test`, 4-Achs-Tests) im Hintergrund starten und die Ausgabe in eine Datei schreiben.
  Danach `OK`/`FEHLER` zählen, statt das ganze Protokoll zu lesen.
