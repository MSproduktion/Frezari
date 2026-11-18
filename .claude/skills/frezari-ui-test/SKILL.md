---
name: frezari-ui-test
description: Neuen unsichtbaren Oberflächentest für Frezari schreiben (tests/ui-*.cjs) und in npm test aufnehmen. Benutzen, wenn eine Funktion der Oberfläche neu ist oder sich ändert.
---

# Oberflächentest schreiben

Vorlage ist `tests/ui-smoke.cjs`. Ein Test ist ein CommonJS-Modul, das `electron/main.cjs` bei gesetztem `FW_TEST` nach
dem Laden der Seite aufruft. Das Fenster ist unsichtbar (offscreen) und benutzt ein eigenes Testprofil.

```js
// Kurz: was der Test prüft
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents, js = (c) => wc.executeJavaScript(c, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const idle = async (max = 120000) => { const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob')) return; await wait(250); } throw new Error('Zeitüberschreitung'); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; };
  try {
    await wait(1200);
    await js('__fw.api.loadDemo()'); await wait(1500);
    await js("__fw.api.addOp('adaptive')"); await js('__fw.api.computeAll()'); await idle();
    await check("__fw.S.results.get(__fw.S.project.ops[0].id)?.moves?.length > 1000", 'Adaptiv berechnet');
    await js('__fw.api.verifyAll()'); await idle();
    await check('__fw.S.verify && __fw.S.verify.gouge === 0', 'keine Bauteilverletzung');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
```

## Regeln

- **Bedienen wie ein Mensch:** Knöpfe mit `document.getElementById(...).click()` drücken und Eingaben über die Felder
  machen. `__fw.api` nur nehmen, wo das schneller ist und es nicht um die Bedienung selbst geht.
- Jede Prüfzeile beginnt mit `OK` oder `FEHLER`. Am Ende steht `app.exit(fails ? 1 : 0)`, auch nach einer Ausnahme.
- Bilder mit `wc.capturePage()` nach `FW_OUT` schreiben und selbst ansehen, ob die Anzeige stimmt.
- Neue sichtbare Texte brauchen einen Eintrag in `src/ui/i18n-en.js`. Sonst schlägt `tests/ui-lang.cjs` fehl.
- Vor jedem Start `node --check tests/ui-<name>.cjs` ausführen. Ein Syntaxfehler öffnet sonst ein sichtbares Fehlerfenster.
- In `tests/run-all.js` neben die anderen Oberflächengruppen eintragen, mit eigenem Profil:
  `run('Oberfläche: …', electron, ['.'], { FW_TEST: 'tests/ui-<name>.cjs', FW_OUT: out, FW_NOASK: '1', FW_TEST_USERDATA: path.join(out, 'profil-<name>') });`
- Danach mit `/frezari-pruefen` prüfen.
