// Komplett-Durchlauf mit einem echten Bauteil (nicht Teil von npm test, Pfad über FW_MODEL):
// Import → Adaptiv → Rest → Wasserlinie → Parallel → Bohren → Prüfen → NC-Code (Carvera Air) → NC-Datei schreiben
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const shot = async (name) => { await wait(400); fs.writeFileSync(path.join(OUT, name + '.png'), (await wc.capturePage()).toPNG()); console.log('Bild', name); };
  const idle = async (max = 900000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob')) return; await wait(300); } throw new Error('Zeitüberschreitung'); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; };
  try {
    win.setContentSize(1440, 900); await wait(1500);
    const model = process.env.FW_MODEL;
    await js(`(async () => { const f = await window.fw.openPath(${JSON.stringify(model)}); await __fw.api.openFile(f); })()`); await wait(2500);
    await check('!!__fw.S.project.model', 'Modell geladen: ' + path.basename(model));
    console.log('Modellmaß:', await js("(() => { const b = __fw.api.modelBox ? __fw.api.modelBox() : null; const p = __fw.S.project.model.pos; let a=[1e9,1e9,1e9,-1e9,-1e9,-1e9]; for (let i=0;i<p.length;i+=3) for (let k=0;k<3;k++){ a[k]=Math.min(a[k],p[i+k]); a[k+3]=Math.max(a[k+3],p[i+k]); } return [a[3]-a[0],a[4]-a[1],a[5]-a[2]].map(v=>v.toFixed(2)).join(' × ') + ' mm, ' + p.length/9 + ' Dreiecke'; })()"));
    console.log('Bohrungen erkannt:', await js("JSON.stringify(__fw.api.modelHoles().map(h => (h.internal ? 'B' : 'Z') + (2 * h.r).toFixed(2) + '/' + (h.zmax - h.zmin).toFixed(1)))"));
    // Nur die Oberseite bearbeiten (wie man ein hohes Teil in der ersten Aufspannung fräst): bis 25 mm unter Oberkante
    const zTop = await js('(() => { const p = __fw.S.project.model.pos; let z = -1e9; for (let i = 2; i < p.length; i += 3) z = Math.max(z, p[i]); return z; })()');
    const zBot = +(zTop - 25).toFixed(2);
    for (const ty of ['adaptive', 'rest', 'waterline', 'parallel', 'drill']) await js(`__fw.api.addOp('${ty}')`);
    await js(`for (const o of __fw.S.project.ops) { if (o.type !== 'drill') { o.bottomMode = 'value'; o.bottom = ${zBot}; o.ver++; } }`);
    console.log('Operationen:', await js("__fw.S.project.ops.map(o => o.name + ' T' + __fw.S.library.find(t => t.id === o.toolId)?.number).join(', ')"));
    const t0 = Date.now();
    await js('__fw.api.computeAll()'); await idle();
    console.log(`Rechenzeit gesamt ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    for (let i = 0; i < 5; i++) {
      const info = JSON.parse(await js(`(() => { const o = __fw.S.project.ops[${i}], r = __fw.S.results.get(o.id); return JSON.stringify({ n: o.name, st: __fw.api.opStatus(o), moves: r?.stats?.count, t: r?.stats?.timeMin?.toFixed(1), calc: ((r?.calcMs || 0) / 1000).toFixed(1), w: (r?.warnings || []).join(' / '), err: r?.error }); })()`));
      console.log(`  ${info.n}: ${info.st}, ${info.moves} Bewegungen, ${info.t} min, gerechnet ${info.calc} s${info.w ? ' – ' + info.w : ''}${info.err ? ' FEHLER ' + info.err : ''}`);
      if (info.st !== 'fertig' && !(info.n.includes('Bohr') && !info.moves)) fails++;
    }
    await shot('90_realteil_bahnen');
    await js('__fw.api.verifyAll()'); await idle();
    const v = JSON.parse(await js("JSON.stringify({ g: __fw.S.verify.gouge, gm: __fw.S.verify.gougeMax, at: __fw.S.verify.gougeAt, ev: __fw.S.verify.events.reduce((a, e) => (a[e.type + ' ' + e.opName] = (a[e.type + ' ' + e.opName] || 0) + 1, a), {}), ev1: __fw.S.verify.events.slice(0, 4).map(e => [e.type, e.opName, +e.x.toFixed(1), +e.y.toFixed(1), +e.z.toFixed(1), +e.depth.toFixed(2)]), rest: __fw.S.verify.restMax, per: __fw.S.verify.perOp.map(p => p.name + ' ' + p.removed?.toFixed?.(0)) })"));
    console.log('Prüfung:', JSON.stringify(v));
    await check(`__fw.S.verify.gouge === 0`, 'keine Bauteilverletzung');
    await check(`!__fw.S.verify.events.some(e => e.type === 'eilgang')`, 'keine Eilgänge im Material');
    await shot('91_realteil_pruefung');
    await js("document.getElementById('tb-nc').click()"); await wait(2500);
    const code = await js("__fw.S.lastNC.text");
    console.log('Rohteil (ab Nullpunkt):', await js("(() => { return JSON.stringify(null); })()"));
    fs.writeFileSync(path.join(OUT, 'realteil.cnc'), code);
    console.log(`NC-Code: ${code.split('\n').length} Zeilen → ${path.join(OUT, 'realteil.cnc')}`);
    await shot('92_realteil_nc');
    console.log(fails ? `${fails} FEHLER` : 'Realteil-Durchlauf bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
