// Schlichten mit eigenem Fräser über die Oberfläche: rechnen, G-Code (Werkzeugwechsel), Simulation (zwei Abschnitte)
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const shot = async (name) => { await wait(300); const img = await wc.capturePage(); fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG()); console.log('Bild', name); };
  const idle = async (max = 300000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob')) return; await wait(250); } throw new Error('Zeitüberschreitung'); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; };
  try {
    await wait(1200);
    await js('__fw.api.loadDemo()'); await wait(1500);
    await js("__fw.api.addOp('adaptive')"); await wait(300);
    await js(`(() => { const o = __fw.S.project.ops[0], b = __fw.S.library.find(t => t.type === 'ball' && t.id !== o.toolId);
      Object.assign(o, { finish: true, finishToolId: b.id, finishSlopes: false, finishStepdown: 10, finishRpm: 12000 }); o.ver++; window.__ballNo = b.number; window.__mainNo = __fw.api.getTool(o.toolId).number; })()`);
    await js('__fw.api.computeAll()'); await idle();
    await check("__fw.S.results.get(__fw.S.project.ops[0].id)?.info?.finishTool === __fw.S.project.ops[0].finishToolId", 'Schlichten mit Kugelfräser berechnet');
    await check("__fw.api.opParts(__fw.S.project.ops[0]).length === 2 && __fw.api.opParts(__fw.S.project.ops[0])[1].tool.type === 'ball'", 'Operation besteht aus Schruppen + Schlichten (Kugelfräser)');
    await js("__fw.S.tab = 'tool'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[0].id })"); await wait(300);
    await check("/davon Schlichten/.test(document.querySelector('#props').textContent)", 'Ergebnis zeigt Zeit „davon Schlichten“');
    await shot('93_schlichten_kugel');
    await js("document.getElementById('tb-nc').click()"); await wait(1000);
    await check("(() => { const t = __fw.lastNc; const a = t.indexOf('T' + window.__mainNo + 'M6'), b = t.indexOf('T' + window.__ballNo + 'M6'); return a >= 0 && b > a && /S12000 M3/.test(t.slice(b)); })()", 'G-Code: Werkzeugwechsel zum Kugelfräser vor dem Schlichten, Schlicht-Drehzahl');
    await shot('94_schlichten_gcode');
    await js("document.querySelector('#modal').hidden = true");
    await check("(() => { __fw.sim.buildTimeline(); const tl = __fw.sim.timeline; return tl.length === 2 && tl[0].tool.id !== tl[1].tool.id && tl[1].tool.type === 'ball'; })()", 'Simulation: zwei Abschnitte mit Werkzeugwechsel');
    await js('__fw.api.verifyAll()'); await idle();
    await check("!!__fw.S.verify && __fw.S.verify.gouge === 0", 'Prüfung ohne Bauteilverletzung');
  } catch (e) { console.log('Abbruch:', e); fails++; }
  console.log(fails ? `${fails} FEHLER` : 'Schlicht-Test (Oberfläche) bestanden.');
  app.exit(fails ? 1 : 0);
};
