# Mitmachen / Contributing

Danke, dass du Frezari verbessern willst! *English below.*

## Fehler und Ideen

- **Fehler:** im Programm über *Problem melden* (Knopf oben rechts oder Hilfe; füllt Version und System aus) oder
  [neues Issue](https://github.com/MSproduktion/Frezari/issues/new/choose).
- **Sicherheitslücken** nie öffentlich, siehe [SECURITY.md](SECURITY.md).
- **Ideen:** Issue-Vorlage „Idee“.

## Code beitragen

1. Repo forken, Zweig anlegen, ändern.
2. `npm install`, dann `npm run test:schnell` während der Arbeit und **`npm test` vollständig** vor dem Pull Request
   (unter Linux ohne Bildschirm: `xvfb-run -a npm test`).
3. Pull Request gegen `main` öffnen. Die automatischen Tests laufen auf GitHub; ein Betreuer prüft und führt zusammen.

Die Regeln stehen in [AGENTS.md](AGENTS.md) (gelten für Menschen genauso wie für KI-Agenten). Das Wichtigste:

- **Sicherheit der Fräsbahnen geht vor.** Prüfungen (`verify`, `StockSim`, `tests/ui-alle.cjs`) nie lockern, damit
  ein Test grün wird. Falscher G-Code kann Maschinen beschädigen und Menschen verletzen.
- Code, Kommentare und Oberflächentexte sind deutsch; jeder neue sichtbare Text bekommt einen Eintrag in
  `src/ui/i18n-en.js`.
- Neue Funktionen in `HANDBUCH.md` beschreiben, neue Oberflächen mit einem Test (`tests/ui-*.cjs`) absichern.
- Keine neuen Abhängigkeiten ohne guten Grund; nichts, was beim Start Daten ins Internet schickt.
- **KI-Agenten nur mit starken Modellen:** mindestens Claude Opus 5.5 oder ein gleich starkes bzw. besseres Modell.
  Schwächere Modelle machen hier mehr Fehler als Fortschritt.

Mit deinem Beitrag stimmst du zu, dass er unter der [MIT-Lizenz](LICENSE) des Projekts steht.

---

## English

- **Bugs:** in Frezari via *Report a problem* (button top right or Help), or [open an issue](https://github.com/MSproduktion/Frezari/issues/new/choose).
- **Security vulnerabilities:** never publicly, see [SECURITY.md](SECURITY.md).
- **Code:** fork, branch, run `npm test` (Linux headless: `xvfb-run -a npm test`), open a pull request against `main`.
  Rules are in [AGENTS.md](AGENTS.md): toolpath safety first, never weaken the safety checks, code and UI texts are
  German with an English dictionary in `src/ui/i18n-en.js`. Contributions are licensed under MIT.
- **AI agents only with strong models:** at least Claude Opus 5.5 or an equally strong or better model. Weaker models
  cause more errors than progress here.
