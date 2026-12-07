// Gemerkte Einstellungen: Nach dem Speichern eines Projekts übernehmen neue Operationen (auch nach Neustart, neues
// Projekt) Fräser und Werte. Geänderter oder anderer Fräser -> Standardwerte. Dazu: hohe Simulations-Auflösung.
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
    // eigene Werte und anderer Fräser (Ø3,175), Werkstoff Messing
    await js(`(() => { const o = __fw.S.project.ops[0], t = __fw.S.library.find(t => t.type === 'flat' && Math.abs(t.diameter - 3.175) < 0.01) || __fw.S.library.find(t => t.type === 'flat' && t.id !== o.toolId);
      window.__tid = t.id; o.toolId = t.id; Object.assign(o, { stepdown: 1.7, feed: 777, rpm: 11111, optimalLoad: 0.33, stockRadial: 0.15, finish: true, finishStepdown: 8, finishSlopes: false, finishToolId: __fw.S.library.find(x => x.type === 'flat' && x.id !== t.id).id, finishRpm: 4321, rough: false });
      o.boundary.shapes = [{ type: 'rect', x0: 1, y0: 1, x1: 5, y1: 5 }]; __fw.S.project.material = 'brass';
      __fw.S.project.file = ${JSON.stringify(path.join(OUT, 'merken-test.fwk'))}; })()`);
    await js('__fw.api.saveProject(false)'); await wait(500);
    // „neues Fenster“: Programm neu laden (gleiches Profil), neues Modell
    wc.reload(); await wait(3000);
    await check("__fw.S.project.material === 'brass'", 'Neues Projekt: Werkstoff gemerkt');
    await js('window.__tid = __fw.api.MEM.last.adaptive?.toolId');
    await js('__fw.api.loadDemo()'); await wait(1500);
    await js("__fw.api.addOp('adaptive')"); await wait(300);
    await check("(() => { const o = __fw.S.project.ops[0], t = __fw.api.getTool(o.toolId); return o.toolId === window.__tid && t.type === 'flat' && Math.abs(t.diameter - 3.175) < 0.01; })()", 'Neue Operation: gemerkter Fräser (Ø3,175)');
    await check("(() => { const o = __fw.S.project.ops[0]; return o.stepdown === 1.7 && o.feed === 777 && o.rpm === 11111 && o.optimalLoad === 0.33 && o.stockRadial === 0.15 && o.finish === true && o.finishStepdown === 8 && o.finishSlopes === false; })()", 'Neue Operation: Schnittwerte, Zustellung, Aufmaß, Schlichten gemerkt');
    await check("__fw.S.project.ops[0].boundary.shapes.length === 0", 'Gezeichneter Bereich (modellbezogen) wird nicht übernommen');
    // gespeichert mit „Schruppen aus“ (Schlicht-Kopie): neue Operation schruppt trotzdem (06.12.2026)
    await check("__fw.S.project.ops[0].rough !== false", 'Neue Operation: „Schruppen aus“ wird nicht übernommen');
    // ältere Ablage (vor 06.12.2026) enthält rough: false noch – trotzdem nicht übernehmen
    const memF = path.join(process.env.FW_TEST_USERDATA, 'gemerkt.json'), mem = JSON.parse(fs.readFileSync(memF, 'utf8'));
    await check(`${mem.last.adaptive && !('rough' in mem.last.adaptive.vals)}`, 'Ablage: „rough“ wird nicht mehr gemerkt');
    await js(`(() => { const M = __fw.api.MEM; for (const e of [M.last.adaptive, ...Object.values(M.byTool)]) if (e?.vals) e.vals.rough = false; __fw.api.addOp('adaptive'); })()`); await wait(300);
    await check("__fw.S.project.ops[__fw.S.project.ops.length - 1].rough !== false", 'alte Ablage mit „Schruppen aus“: neue Operation schruppt');
    await js("__fw.api.deleteOp(__fw.S.project.ops[__fw.S.project.ops.length - 1])"); await wait(300);
    await js("__fw.S.project.ops[0].rough = false; __fw.S.tab = 'area'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[0].id })"); await wait(400);
    await js("document.getElementById('rough-on')?.click()"); await wait(300);
    await check("__fw.S.project.ops[0].rough === true && !document.getElementById('rough-off')", 'Schruppen aus: Hinweis im Reiter „Bereich“, Knopf schaltet es ein');
    await check("(() => { const o = __fw.S.project.ops[0]; return o.finishToolId === '' && o.finishRpm !== 4321; })()", 'Neue Operation: Schlichten immer mit dem Schruppfräser (eigener Schlichtfräser und seine Drehzahl nicht übernommen)');
    // anderer Fräser in der Operation -> Standardwerte; zurück zum gemerkten -> gemerkte Werte
    await js("__fw.S.tab = 'tool'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[0].id })"); await wait(300);
    const pick = (expr) => js(`(() => { const s = [...document.querySelectorAll('#props .fld')].find(f => f.querySelector('label')?.textContent.trim() === 'Fräser').querySelector('select'); s.value = ${expr}; s.dispatchEvent(new Event('change')); })()`);
    await pick("__fw.S.library.find(t => t.type === 'flat' && t.id !== window.__tid && t.diameter >= 4).id"); await wait(300);
    await check("__fw.S.project.ops[0].stepdown !== 1.7 && __fw.S.project.ops[0].feed !== 777", 'Anderer Fräser: Standardwerte');
    await pick('window.__tid'); await wait(300);
    await check("__fw.S.project.ops[0].stepdown === 1.7 && __fw.S.project.ops[0].feed === 777", 'Zurück zum gemerkten Fräser: gemerkte Werte');
    // Schlichten mit demselben Fräser wie das Schruppen: Fräserwechsel nimmt das Schlichten mit (kein zweiter Fräser);
    // ein eigener Schlichtfräser bleibt und steht im Baum („T… + T…“)
    await js("(() => { const o = __fw.S.project.ops[0]; o.finish = true; o.finishToolId = o.toolId; o.ver++; __fw.api.selectNode({ kind: 'op', id: o.id }); })()"); await wait(300);
    await pick("__fw.S.library.find(t => t.type === 'flat' && t.id !== window.__tid && t.diameter >= 4).id"); await wait(300);
    await check("__fw.S.project.ops[0].finishToolId === '' && !/ \\+ T/.test(document.querySelector('#tree').textContent)", 'Fräserwechsel: Schlichten folgt (vorher gleicher Fräser), kein zweiter Fräser');
    await js("(() => { const o = __fw.S.project.ops[0]; o.finishToolId = window.__tid; o.ver++; __fw.api.selectNode({ kind: 'op', id: o.id }); })()"); await wait(300);
    await check("/T\\d+ \\+ T\\d+/.test(document.querySelector('#tree').textContent)", 'Eigener Schlichtfräser: im Baum „T… + T…“');
    await pick('window.__tid'); await wait(300);
    await js("(() => { const o = __fw.S.project.ops[0]; o.finish = true; o.finishToolId = ''; o.ver++; })()");
    // Fräser in der Bibliothek ändern -> Fingerabdruck passt nicht mehr -> Standardwerte
    await js("(() => { const t = __fw.S.library.find(t => t.id === window.__tid); t.fluteLength = (t.fluteLength || 10) + 1; })()");
    await js("__fw.api.addOp('adaptive')"); await wait(300);
    await check("(() => { const o = __fw.S.project.ops[1]; return o.stepdown !== 1.7 && o.feed !== 777; })()", 'Fräser geändert: neue Operation mit Standardwerten');
    // Simulation: hohe Auflösung
    await js("(() => { __fw.S.project.ops.splice(1); const o = __fw.S.project.ops[0]; o.finish = false; o.ver++; })()");
    await js('__fw.api.computeAll()'); await idle();
    await js("__fw.api.selectNode({ kind: 'verify' }); __fw.sim.start()"); await wait(800);
    const n1 = await js('__fw.sim.dg.nx * __fw.sim.dg.ny');
    await js('__fw.sim.seek(__fw.sim.total); __fw.sim.stop()'); await wait(1500);
    await shot('95_sim_normal');
    await js("[...document.querySelectorAll('#props .fld')].find(f => f.textContent.includes('Hohe Auflösung')).querySelector('input').click()"); await wait(1500);
    const n2 = await js('__fw.sim.dg.nx * __fw.sim.dg.ny');
    console.log(`  Simulation: ${n1} → ${n2} Rasterpunkte`);
    await check(`${n2} > ${n1} * 1.5 && __fw.SETTINGS.simHigh === true`, 'Hohe Auflösung: feineres Rohteil in der Simulation');
    await js('__fw.sim.seek(__fw.sim.total)'); await wait(1500);
    await shot('96_sim_hoch');
  } catch (e) { console.log('Abbruch:', e); fails++; }
  console.log(fails ? `${fails} FEHLER` : 'Merken-Test bestanden.');
  app.exit(fails ? 1 : 0);
};
