// Restbearbeitung am echten Bauteil (nicht Teil von npm test, Pfad über FW_MODEL):
// Adaptiv mit großem Fräser → Rest mit kleineren Fräsern. Misst je Operation Leerschnitt
// (Vorschub ohne Abtrag), Verbindungen, Eilgang und das Restmaterial danach.
// Vergleich: dieselben kleinen Fräser als normales Adaptiv (ohne Restbezug).
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
const BIG = +(process.env.FW_BIG || 8), SMALL = (process.env.FW_SMALL || '4,2').split(',').map(Number);
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const shot = async (name) => { await wait(400); fs.writeFileSync(path.join(OUT, name + '.png'), (await wc.capturePage()).toPNG()); console.log('Bild', name); };
  const idle = async (max = 1800000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob')) return; await wait(300); } throw new Error('Zeitüberschreitung'); };
  let fails = 0;
  const f1 = (v) => (v ?? 0).toFixed(0);
  try {
    win.setContentSize(1440, 900); await wait(1500);
    const model = process.env.FW_MODEL;
    await js(`(async () => { const f = await window.fw.openPath(${JSON.stringify(model)}); await __fw.api.openFile(f); })()`); await wait(2500);
    const zTop = await js('(() => { const p = __fw.S.project.model.pos; let z = -1e9; for (let i = 2; i < p.length; i += 3) z = Math.max(z, p[i]); return z; })()');
    const zBot = +(zTop - 25).toFixed(2);
    // Schaftfräser in der Bibliothek suchen (fehlende anlegen)
    const toolFor = async (d) => js(`(async () => {
      let t = __fw.S.library.find(t => t.type === 'flat' && Math.abs(t.diameter - ${d}) < 0.01);
      if (!t) { const m = await import('./src/core/tools.js'); t = Object.assign(m.defaultTool('flat', ${d}), { id: 'test${d}', number: 90 + ${d}, name: 'Schaftfräser Ø${d}' }); __fw.S.library.push(t); }
      return t.id; })()`);
    const ids = {};
    for (const d of [BIG, ...SMALL]) ids[d] = await toolFor(d);
    console.log('Fräser:', await js(`JSON.stringify(${JSON.stringify(Object.values(ids))}.map(id => { const t = __fw.S.library.find(t => t.id === id); return 'T' + t.number + ' Ø' + t.diameter + ' Schneide ' + t.fluteLength; }))`));

    const run = async (label, kinds) => {
      await js('__fw.S.project.ops.length = 0; __fw.S.results.clear(); __fw.api.refresh?.()');
      for (const [ty, d] of kinds) {
        await js(`__fw.api.addOp('${ty}')`);
        await js(`(() => { const o = __fw.S.project.ops.at(-1); o.toolId = '${ids[d]}'; o.bottomMode = 'value'; o.bottom = ${zBot}; if (${process.env.FW_ALLOW0 ? 1 : 0}) { o.stockRadial = 0; o.stockAxial = 0; }
          const t = __fw.S.library.find(t => t.id === o.toolId); o.name = '${ty === 'rest' ? 'Rest' : 'Adaptiv'} Ø' + t.diameter; o.ver++; })()`);
        // Schnittwerte für den gewählten Fräser wie beim Umstellen in der Oberfläche
        await js(`(() => { const o = __fw.S.project.ops.at(-1); __fw.api.selectNode({ kind: 'op', id: o.id }); })()`);
      }
      await js("(async () => { const { suggestCutting } = await import('./src/core/tools.js'); for (const o of __fw.S.project.ops) { const t = __fw.S.library.find(t => t.id === o.toolId); const c = suggestCutting(t, __fw.S.project.material); Object.assign(o, { rpm: c.rpm, feed: c.feed, plunge: c.plunge, rampFeed: c.ramp, linkFeed: Math.min(3000, c.feed * 2), optimalLoad: c.optimalLoad, stepdown: c.stepdown, helixDiameter: Math.round(t.diameter * 0.9 * 100) / 100, helixMinDiameter: Math.round(t.diameter * 0.2 * 100) / 100 }); o.ver++; } })()");
      const t0 = Date.now();
      await js('__fw.api.computeAll()'); await idle();
      const calc = (Date.now() - t0) / 1000;
      await js('__fw.api.verifyAll()'); await idle();
      const R = JSON.parse(await js(`JSON.stringify({ ops: __fw.S.project.ops.map(o => { const r = __fw.S.results.get(o.id); const K = ['Eilgang', 'Schnitt', 'Eintauchen', 'Rampe/Helix', 'Verbindung', 'An-/Abfahren', 'Gewinde', 'Verweilen'], T = {}, mv = r?.moves || [];
          for (let q = 5; q < mv.length; q += 5) { const d = Math.hypot(mv[q + 1] - mv[q - 4], mv[q + 2] - mv[q - 3], mv[q + 3] - mv[q - 2]); const k = mv[q]; T[k] = (T[k] || 0) + (k === 0 ? d / 3000 : d / Math.max(1, mv[q + 4])); }
          const kt = Object.entries(T).map(([k, v]) => K[k] + ' ' + (v * 1.1).toFixed(1) + ' min').join(', ');
          const fd = [...new Set([o.feed, o.plunge, o.rampFeed, o.linkFeed])].join('/');
          return { n: o.name, st: __fw.api.opStatus(o), t: r?.stats?.timeMin, w: (r?.warnings || []).join(' / '), kt: kt + ' (Vorschub/Eintauchen/Rampe/Verbindung ' + o.feed + '/' + o.plunge + '/' + o.rampFeed + '/' + o.linkFeed + ', Rampenwinkel ' + o.rampAngle + '°)' }; }),
        per: __fw.S.verify.perOp, gouge: __fw.S.verify.gouge, ev: __fw.S.verify.events.reduce((a, e) => (a[e.type + ' ' + e.opName] = (a[e.type + ' ' + e.opName] || 0) + 1, a), {}) })`));
      console.log(`\n=== ${label} (gerechnet ${calc.toFixed(0)} s) ===`);
      let total = 0;
      R.ops.forEach((o, i) => {
        const p = R.per[i], P = p.path || {};
        total += o.t || 0;
        const K = ['Eilgang', 'Schnitt', 'Eintauchen', 'Rampe/Helix', 'Verbindung', 'An-/Abfahren'];
        const airK = Object.entries(P.airKind || {}).map(([k, v]) => K[k] + ' ' + v.toFixed(0)).join(', ');
        console.log(`  ${o.n.padEnd(12)} ${o.st}, ${(o.t || 0).toFixed(1)} min | Schnittweg ${f1(P.cut)} mm, davon Leerschnitt ${f1(P.air)} mm (${P.cut ? (100 * P.air / P.cut).toFixed(0) : 0} %, ${P.airRuns} Stücke) | Verbindung ${f1(P.link)} mm, Eilgang ${f1(P.rapid)} mm | abgetragen ${(p.removed / 1000).toFixed(2)} cm³, Rest danach ${(p.restAfter / 1000).toFixed(3)} cm³`);
        console.log(`      Leerschnitt nach Art: ${airK}; ganz ohne Abtrag ${f1(P.air0)} mm`);
        if (o.kt) console.log('      Zeit nach Art: ' + o.kt);
        if (process.env.FW_AIRAT) console.log('      Leerstücke [Art, von x,y,z, bis x,y,z, Nr]: ' + JSON.stringify(P.airAt));
        if (o.w) console.log(`      Hinweis: ${o.w}`);
        if (o.st !== 'fertig') fails++;
      });
      console.log(`  Summe ${total.toFixed(1)} min, Bauteilverletzung ${R.gouge} Zellen, Ereignisse ${JSON.stringify(R.ev)}`);
      if (R.gouge) fails++;
      if (Object.keys(R.ev).some(k => k.startsWith('eilgang'))) fails++;
      return R;
    };
    await run(`Rest: Adaptiv Ø${BIG} → ${SMALL.map(d => 'Rest Ø' + d).join(' → ')}`, [['adaptive', BIG], ...SMALL.map(d => ['rest', d])]);
    await shot('95_rest_bahnen');
    if (process.env.FW_COMPARE !== '0') await run(`Vergleich ohne Restbezug: Adaptiv Ø${BIG} → ${SMALL.map(d => 'Adaptiv Ø' + d).join(' → ')}`, [['adaptive', BIG], ...SMALL.map(d => ['adaptive', d])]);
    console.log(fails ? `\n${fails} FEHLER` : '\nRest-Durchlauf ohne Fehler.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
