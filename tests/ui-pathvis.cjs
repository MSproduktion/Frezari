// Ausgeblendeter Werkzeugweg: im Baum deutlich (durchgestrichenes Auge, Name grau), unten Knopf „Weg einblenden“,
// „Neu berechnen“ blendet den Weg wieder ein.
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const idle = async (max = 600000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob && !!__fw.S.gridInfo')) return; await wait(300); } throw new Error('Zeitüberschreitung'); };
  const shot = async (name) => { await wait(400); const img = await wc.capturePage(); fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG()); console.log('Bild', name); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; };
  const pathVisible = "(() => { const o = __fw.viewer.pathObjs.get(__fw.S.project.ops[0].id); return !!o && o.grp.visible; })()";
  try {
    win.setContentSize(1440, 900); await wait(1500);
    await js('__fw.api.loadHolePlate()'); await wait(1500); await idle();
    await js("__fw.api.addOp('adaptive')"); await wait(300);
    await js('__fw.api.computeAll()'); await idle();
    await js("__fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[0].id })"); await wait(300);
    await check(`${pathVisible} && !document.getElementById('path-show')`, 'berechnet: Weg sichtbar, kein Knopf „Weg einblenden“');
    // über das Auge ausblenden
    await js("document.querySelector('#tree .tnode .eye').click()"); await wait(300);
    await check(`__fw.S.project.ops[0].visible === false && !${pathVisible}`, 'Auge: Weg ausgeblendet');
    await check("(() => { const n = [...document.querySelectorAll('#tree .tnode')].find(x => x.querySelector('.eye')); const e = n.querySelector('.eye'); return n.classList.contains('pathoff') && e.classList.contains('off') && e.querySelectorAll('path').length === 2 && getComputedStyle(e).opacity === '1'; })()", 'Baum: durchgestrichenes Auge (deutlich), Name grau');
    await check("!!document.getElementById('path-show')", 'unten: Knopf „Weg einblenden“');
    await shot('pv1_ausgeblendet');
    await js("document.getElementById('path-show').click()"); await wait(300);
    await check(`__fw.S.project.ops[0].visible !== false && ${pathVisible} && !document.getElementById('path-show')`, 'Knopf: Weg wieder sichtbar, Knopf weg');
    // ausblenden, dann „Neu berechnen“ -> wieder sichtbar
    await js("document.querySelector('#tree .tnode .eye').click()"); await wait(300);
    await js("[...document.querySelectorAll('.pfoot .btn.primary')].pop().click()"); await wait(800); await idle(); await wait(300);
    await check(`__fw.S.project.ops[0].visible !== false && ${pathVisible}`, 'Neu berechnen: Weg wieder eingeblendet');
    // Legende anklickbar: Eilgänge aus- und wieder einblenden (nur die Bahnart, der Weg bleibt)
    const cnt = "(() => { const o = __fw.viewer.pathObjs.get(__fw.S.project.ops[0].id); return JSON.stringify([o.feed.length, o.rap.length]); })()";
    const before = JSON.parse(await js(cnt));
    await js("[...document.querySelectorAll('#legend .lgitem')].find(e => /Eilgang/.test(e.textContent)).click()"); await wait(300);
    const hidden = JSON.parse(await js(cnt));
    await check(`${before[1] > 0 && hidden[1] === 0 && hidden[0] === before[0]} && document.querySelector('#legend .lgitem.off') !== null`, `Legende: Klick auf „Eilgang“ blendet die Eilgänge aus (${before[1] / 6} → ${hidden[1] / 6} Linien, Schnitte bleiben)`);
    await shot('pv2_ohne_eilgang');
    await js("[...document.querySelectorAll('#legend .lgitem')].find(e => /Eilgang/.test(e.textContent)).click()"); await wait(300);
    const back = JSON.parse(await js(cnt));
    await check(`${back[1] === before[1] && back[0] === before[0]} && !document.querySelector('#legend .lgitem.off')`, 'Legende: zweiter Klick zeigt sie wieder');
    // Simulationsbild: schräge Stufe im Raster wird glatt (Punkte an der Stufe seitlich verschoben, höchstens 0,75 Zelle)
    const sim = JSON.parse(await js(`(() => { const nx = 60, ny = 60, h = 0.5, S = new Float32Array(nx * ny);
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) S[j * nx + i] = (i + 0.37 * j < 40) ? 10 : 5;
      __fw.viewer.setSimStock({ nx, ny, x0: 0, y0: 0, h, S }, 0, null);
      const p = __fw.viewer.simData.geo.attributes.position.array; let moved = 0, maxd = 0, line = [];
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i, dx = p[3 * k] - (i + 0.5) * h, dy = p[3 * k + 1] - (j + 0.5) * h, d = Math.hypot(dx, dy) / h; if (d > 1e-6) moved++; maxd = Math.max(maxd, d); }
      // Stufenkante: oberster Punkt je Zeile (x) – nach dem Glätten fast auf einer Geraden
      for (let j = 5; j < ny - 5; j++) { let xe = null; for (let i = 0; i < nx; i++) { const k = j * nx + i; if (p[3 * k + 2] > 9) xe = p[3 * k]; } line.push([(j + 0.5) * h, xe]); }
      const n = line.length, my = line.reduce((a, q) => a + q[0], 0) / n, mx = line.reduce((a, q) => a + q[1], 0) / n;
      const b = line.reduce((a, q) => a + (q[0] - my) * (q[1] - mx), 0) / line.reduce((a, q) => a + (q[0] - my) ** 2, 0);
      const res = Math.sqrt(line.reduce((a, q) => a + (q[1] - mx - b * (q[0] - my)) ** 2, 0) / n) / h;
      __fw.viewer.setSimStock(null);
      return JSON.stringify({ moved, maxd, res }); })()`));
    console.log('  Simulationsbild:', JSON.stringify(sim));
    await check(`${sim.moved} > 50 && ${sim.maxd} <= 0.7501 && ${sim.res} < 0.15`, `Simulationsbild: Stufenkante glatt (Abweichung von der Geraden ${sim.res.toFixed(2)} Zellen, ohne Glättung etwa 0,3)`);
    console.log(fails ? `${fails} FEHLER` : 'Sichtbarkeitstest bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
