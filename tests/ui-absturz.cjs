// „Unerwartet beendet“ (Problem melden, Nutzerwunsch 02.12.2026): Drei Starts mit demselben Profil (FW_PHASE 1–3,
// FW_TEST_CRASH=1 schaltet die Markierung im Testmodus ein):
//  1: endet ohne Aufräumen (wie ein Absturz) → 2: Hinweis „unerwartet beendet“ mit „Melden …“, öffnet das Meldefenster,
//  endet normal (app.quit) → 3: kein Hinweis.
module.exports = async (win, app) => {
  const js = (c) => win.webContents.executeJavaScript(c, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const phase = process.env.FW_PHASE || '1';
  let fails = 0;
  const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
  try {
    await wait(5000);
    if (phase === '1') { ok(true, 'Start 1: endet ohne Aufräumen (wie ein Absturz)'); app.exit(0); return; }
    if (phase === '2') {
      ok(await js("!!document.getElementById('crash-report') && /unerwartet beendet/.test(document.getElementById('toast').textContent)").catch(() => false), 'Start 2: Hinweis „unerwartet beendet“ mit „Melden …“');
      await js("document.getElementById('crash-report')?.click()"); await wait(800);
      ok(/unerwartet/.test(await js("document.getElementById('bug-title')?.value || ''")) && /unerwartet beendet/.test(await js("[...document.querySelectorAll('#modalbox .bug-show')].map(e => e.textContent).join(' ')")), '„Melden …“ öffnet das Meldefenster: Titel und Eintrag im Protokoll');
      console.log(fails ? `${fails} FEHLER` : 'Absturz-Erkennung Start 2 bestanden.');
      if (fails) { app.exit(1); return; }
      await js("document.getElementById('modal').hidden = true");
      app.quit(); setTimeout(() => app.exit(1), 10000);   // normal beenden: Markierung wird gelöscht
      return;
    }
    ok(await js("!document.getElementById('crash-report')").catch(() => false), 'Start 3 nach normalem Beenden: kein Hinweis');
    console.log(fails ? `${fails} FEHLER` : 'Absturz-Erkennung bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
