// Gesamtprüfung aller Fräsfunktionen (Sicherheit): alle 11 Operationsarten (inkl. Fase und Ecken) auf der Lochplatte, Seite 1 und Seite 2
// (gewendet). Je Seite: berechnen, Prüfung (keine Bauteilverletzung, kein Eilgang im Material, keine Schaftberührung),
// NC-Code ausgeben, zurücklesen und den G-Code selbst nachsimulieren – er muss genau das Gleiche abtragen wie die
// geprüften Bahnen (dann gilt die Prüfung auch für die Datei, die an die Maschine geht).
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const idle = async (max = 900000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob && !!__fw.S.gridInfo')) return; await wait(300); } throw new Error('Zeitüberschreitung'); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; };
  // alle Arten anlegen (Fräser wählt Frezari selbst), Platte ganz durch: Kontur bis Rohteil-Unterseite
  const addAll = async () => {
    for (const t of ['face', 'adaptive', 'rest', 'pocket', 'parallel', 'waterline', 'pencil', 'profile', 'drill', 'thread', 'chamfer']) { await js(`__fw.api.addOp('${t}')`); await wait(200); }
    await js("(() => { const p = __fw.S.project.ops.find(o => o.type === 'profile'); p.cutThrough = true; p.tabs = true; p.bottomMode = 'stock'; p.ver++; })()");
    // Adaptiv mit eigenem Schlichtfräser (zweiter Fräser in einer Operation – Werkzeugübersicht vor dem NC-Code)
    await js("(() => { const a = __fw.S.project.ops.find(o => o.type === 'adaptive'), t0 = __fw.api.getTool(a.toolId), f = __fw.S.library.filter(t => t.type === 'flat' && t.id !== a.toolId && t.diameter < t0.diameter).sort((x, y) => y.diameter - x.diameter)[0]; if (f) { a.finish = true; a.finishToolId = f.id; a.ver++; } })()");
  };
  const runSide = async (label) => {
    await js('__fw.api.computeAll()'); await idle();
    await check("__fw.S.project.ops.every(o => __fw.api.opStatus(o) === 'fertig')", `${label}: alle ${await js('__fw.S.project.ops.length')} Operationen berechnet`);
    console.log('  Zeiten:', await js("__fw.S.project.ops.map(o => o.type + ' ' + (__fw.S.results.get(o.id).stats?.timeMin || 0).toFixed(1)).join(' · ')"));
    const w = await js("__fw.S.project.ops.map(o => (__fw.S.results.get(o.id).warnings || []).map(x => o.type + ': ' + x)).flat().join(' | ')");
    if (w) console.log('  Hinweise:', w.slice(0, 900));
    await js('__fw.api.verifyAll()'); await idle();
    const ev = await js("JSON.stringify(__fw.S.verify.events.reduce((a, e) => (a[e.type] = (a[e.type] || 0) + 1, a), {}))");
    console.log('  Prüfung: Ereignisse', ev, 'Verletzung', await js('__fw.S.verify.gouge'), 'Zellen');
    const evd = await js("JSON.stringify(__fw.S.verify.events.slice(0, 6).map(e => [e.type, e.opName, +e.x.toFixed(2), +e.y.toFixed(2), +e.z.toFixed(2), +(e.depth || 0).toFixed(2)]))");
    if (evd !== '[]') console.log('  Ereignisse:', evd);
    await check('__fw.S.verify.gouge === 0', `${label}: keine Bauteilverletzung`);
    await check("!__fw.S.verify.events.some(e => e.type === 'eilgang')", `${label}: kein Eilgang im Material`);
    await check("!__fw.S.verify.events.some(e => e.type === 'schaft')", `${label}: keine Schaftberührung`);
    // NC ausgeben, Datei prüfen, G-Code nachsimulieren
    await js("document.getElementById('tb-nc').click()"); await wait(1500);
    // Werkzeugübersicht: jede Operation genannt, Reihenfolge der Fräser wie die Werkzeugwechsel im NC-Code (Klartext-
    // Kommentar vor jedem Wechsel), Operation mit zwei Fräsern im eigenen Rahmen
    const tcx = JSON.parse(await js(`(() => {
      const c = document.getElementById('toolcheck'); if (!c) return JSON.stringify({ none: true });
      const rows = [...c.querySelectorAll('.tc-row')].map(r => r.querySelector('.tc-t b').textContent);
      const ncT = [...window.__fw.lastNc.matchAll(/\\(Werkzeug (T\\d+): /g)].map(m => m[1]);
      const ops = __fw.S.project.ops.filter(o => o.enabled !== false && __fw.S.results.get(o.id)?.moves?.length);
      const missing = ops.filter(o => !c.textContent.includes(o.name)).map(o => o.name);
      const two = ops.filter(o => o.finish && o.finishToolId && o.finishToolId !== o.toolId);
      const grp = [...c.querySelectorAll('.tc-grp')].map(g => g.querySelector('.tc-gh').textContent);
      return JSON.stringify({ rows, ncT, missing, two: two.map(o => o.name), grp });
    })()`));
    console.log('  Werkzeugübersicht', JSON.stringify(tcx));
    await check(`${!tcx.none && tcx.missing.length === 0}`, `${label}: Werkzeugübersicht nennt jede Operation`);
    await check(`${!tcx.none && JSON.stringify(tcx.rows) === JSON.stringify(tcx.ncT) && tcx.rows.length > 0}`, `${label}: Fräser in der Übersicht = Werkzeugwechsel im NC-Code (${(tcx.rows || []).join(' → ')})`);
    await check(`${!tcx.none && tcx.two.every(n => tcx.grp.some(g => g.startsWith(n)))}`, `${label}: Operation mit zwei Fräsern im eigenen Rahmen (${(tcx.grp || []).join('; ') || '–'})`);
    { await wait(300); const img = await wc.capturePage(); fs.writeFileSync(path.join(OUT, `alle-${label.replace(/\W+/g, '')}-werkzeuge.png`), img.toPNG()); }
    await js("document.getElementById('tc-ok')?.click()");
    const nc = await js('window.__fw.lastNc || ""');
    await js("document.getElementById('modal').hidden = true");
    const file = path.join(OUT, `alle-${label.replace(/\W+/g, '')}.cnc`);
    fs.writeFileSync(file, nc);
    const r = require('node:child_process').spawnSync(process.env.FW_NODE || 'node', [path.join(__dirname, 'nc-check.mjs'), file], { encoding: 'utf8' });
    const bad = (r.stdout || '').split('\n').filter(l => l.startsWith('FEHLER'));
    console.log((r.status === 0 && !bad.length ? 'OK    ' : 'FEHLER ') + `${label}: NC-Datei geprüft (${bad.join('; ') || 'lesbar, M30, Spindel, Vorschub, Arbeitsbereich'})`);
    if (r.status !== 0 || bad.length) fails++;
    const cmp = JSON.parse(await js(`(async () => {
      const { parseGcode } = await import('./src/core/gcode.js');
      const { StockSim, initialStock } = await import('./src/core/stocksim.js');
      const { toolProfile } = await import('./src/core/tools.js');
      const { Grid } = await import('./src/core/grid.js');
      const { STRIDE } = await import('./src/core/toolpath.js');
      const S = __fw.S, gi = S.gridInfo, st = __fw.api.stockBox(), o = __fw.api.originPoint();
      const g = new Grid(gi.x0, gi.y0, gi.h, gi.nx, gi.ny);
      const S0 = () => { const a = initialStock(g, st); if (S.startStock) for (let k = 0; k < a.length; k++) a[k] = Math.min(a[k], S.startStock.S[k]); return a; };
      // geprüfte Bahnen (ohne Gewinde: seitlicher Hinterschnitt, im Höhenraster nicht abbildbar)
      const A = S0(); let pos = null;
      for (const op of S.project.ops) { if (op.type === 'thread') continue; for (const pt of __fw.api.opParts(op)) { const sim = new StockSim(g, A, toolProfile(pt.tool)); pos = sim.run(pt.moves, pos || [pt.moves[1], pt.moves[2], pt.moves[3]]); } }
      // G-Code zurück in Modellkoordinaten
      const pg = parseGcode(window.__fw.lastNc, { safeZ: st.zmax - o[2] + 5 });
      const B = S0(); let ev = 0, pos2 = null;
      const threadNo = new Set(S.project.ops.filter(x => x.type === 'thread').map(x => __fw.api.getTool(x.toolId).number));
      for (const seg of pg.segments) {
        if (!seg.tool || threadNo.has(seg.tool)) continue;
        const t = S.library.find(x => x.number === seg.tool);
        const mv = pg.moves.slice(seg.start * STRIDE, seg.end * STRIDE);
        for (let k = 0; k < mv.length; k += STRIDE) { mv[k + 1] += o[0]; mv[k + 2] += o[1]; mv[k + 3] += o[2]; }
        const sim = new StockSim(g, B, toolProfile(t)); pos2 = sim.run(mv, pos2 || [mv[1], mv[2], st.zmax + 5]);
        ev += sim.events.filter(e => e.type === 'eilgang').length;
      }
      let diff = 0, dmax = 0; for (let k = 0; k < A.length; k++) { if (A[k] < -1e8 && B[k] < -1e8) continue; const d = Math.abs(A[k] - B[k]); if (d > 0.02) diff++; dmax = Math.max(dmax, d); }
      return JSON.stringify({ err: pg.errors.length, ev, diff, dmax, n: A.length });
    })()`));
    console.log('  G-Code nachsimuliert:', JSON.stringify(cmp));
    console.log((cmp.err === 0 && cmp.ev === 0 ? 'OK    ' : 'FEHLER ') + `${label}: G-Code ohne Lesefehler, kein Eilgang im Material`);
    if (!(cmp.err === 0 && cmp.ev === 0)) fails++;
    console.log((cmp.diff < cmp.n * 0.0005 ? 'OK    ' : 'FEHLER ') + `${label}: G-Code trägt dasselbe ab wie die geprüften Bahnen (${cmp.diff} Zellen > 0,02 mm)`);
    if (!(cmp.diff < cmp.n * 0.0005)) fails++;
  };
  try {
    win.setContentSize(1440, 900); await wait(1500);
    await js('__fw.api.loadHolePlate()'); await wait(1500);
    await js("__fw.S.project.stock.offBottom = 3; __fw.api.stockChanged()"); await wait(800); await idle();
    await addAll();
    await runSide('Seite 1');
    await js('__fw.api.createSide2()'); await wait(1500); await idle();
    await addAll();
    await runSide('Seite 2');
    console.log(fails ? `${fails} FEHLER` : 'Gesamtprüfung aller Fräsfunktionen bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
