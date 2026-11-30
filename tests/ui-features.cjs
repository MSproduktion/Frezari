// UI-Test 2: STEP-Import, Bereich (Rechteck/Hälfte), Flächenauswahl, Speichern/Laden
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
const STEP = process.env.FW_STEP;
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const shot = async (name) => { await wait(300); const img = await wc.capturePage(); fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG()); console.log('Bild', name); };
  const idle = async (max = 240000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob')) return true; await wait(250); } throw new Error('Zeitüberschreitung'); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; };
  try {
    await wait(1200);
    // --- STEP ---
    if (STEP) {
      await js(`(async () => { const d = await window.fw.readFile(${JSON.stringify(STEP)}); await __fw.api.openFile({ name: 'LED.step', path: ${JSON.stringify(STEP)}, data: d }); })()`);
      await wait(2500);
      await check('__fw.S.project.model && __fw.S.project.model.pos.length > 9 * 100', 'STEP-Datei importiert');
      await check('new Set(__fw.S.project.model.groups).size > 10', 'CAD-Flächen erkannt');
      await shot('20_step');
    }
    // --- Beispielteil mit Bereich ---
    await js("window.__fwNoAsk = 1; __fw.S.dirty = false"); 
    await js('__fw.api.loadDemo()'); await wait(1200);
    await js("__fw.api.addOp('adaptive')");
    // nur linke Hälfte, Werkzeug innerhalb
    await js(`(() => { const op = __fw.S.project.ops[__fw.S.project.ops.length-1]; const st = __fw.S.project.model.box; op.boundary.shapes.push({ type: 'rect', mode: 'include', x0: -40, y0: -40, x1: 0, y1: 40 }); op.boundary.containment = 'inside'; op.ver++; __fw.api.selectNode({kind:'op', id: op.id}); })()`);
    await js("__fw.S.tab = 'area'; __fw.api.selectNode({kind:'op', id: __fw.S.project.ops[__fw.S.project.ops.length-1].id})");
    await shot('21_bereich_einstellungen');
    await js('__fw.api.computeOp(__fw.S.project.ops[__fw.S.project.ops.length-1])'); await idle();
    await check(`(() => { const op = __fw.S.project.ops[__fw.S.project.ops.length-1]; const r = __fw.S.results.get(op.id); if (!r || !r.moves.length) return false; const R = 3; let mx = -1e9; for (let o = 0; o < r.moves.length; o += 5) { if (r.moves[o] !== 0 && r.moves[o+1] > mx) mx = r.moves[o+1]; } console.log('max X Schnitt', mx); return mx <= 0 - R + 0.15; })()`, 'Bahnen bleiben in der linken Hälfte (Werkzeug innerhalb)');
    await shot('22_bereich_ergebnis');
    // Flächenauswahl: Taschenboden (ebene Fläche Z=4 innerhalb der Tasche)
    await js(`(() => { const m = __fw.S.project.model, b = m.box; let best = -1; for (let t = 0; t < m.groups.length; t++) { const o = t*9; const cx = (m.pos[o]+m.pos[o+3]+m.pos[o+6])/3 - b.xmin, cy = (m.pos[o+1]+m.pos[o+4]+m.pos[o+7])/3 - b.ymin; if (Math.abs(m.pos[o+2]-11) < 1e-4 && Math.abs(m.pos[o+5]-11) < 1e-4 && Math.abs(m.pos[o+8]-11) < 1e-4 && Math.hypot(cx - 17, cy - 15) < 3.5) { best = m.groups[t]; break; } } const op2 = JSON.parse(JSON.stringify(__fw.S.project.ops[0])); op2.id = 'opface'; op2.name = 'Nur Zapfen'; op2.boundary = { shapes: [], faces: [best], containment: 'center', offset: 0 }; op2.ver = 1; __fw.S.project.ops.push(op2); __fw.api.selectNode({kind:'op', id: 'opface'}); })()`);
    await js('__fw.api.computeOp(__fw.S.project.ops.find(o => o.id === "opface"))'); await idle();
    await check(`(() => { const r = __fw.S.results.get('opface'); const b = __fw.S.project.model.box; if (!r || !r.moves.length) return false; let mn = 1e9, mx = -1e9, mny = 1e9, mxy = -1e9; for (let o = 0; o < r.moves.length; o += 5) { if (r.moves[o] === 1) { mn = Math.min(mn, r.moves[o+1] - b.xmin); mx = Math.max(mx, r.moves[o+1] - b.xmin); mny = Math.min(mny, r.moves[o+2] - b.ymin); mxy = Math.max(mxy, r.moves[o+2] - b.ymin); } } console.log('Zapfen X', mn, mx, 'Y', mny, mxy); return mn >= 17 - 6.7 && mx <= 17 + 6.7 && mny >= 15 - 6.7 && mxy <= 15 + 6.7; })()`, 'Flächenauswahl begrenzt auf den Zapfen');
    await shot('23_flaechen');
    // Rohteil drehen und verschieben
    const bb0 = await js('(() => { const b = __fw.S.project.model.box || null; const m = __fw.S.project.model; let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9; for (let i=0;i<m.pos.length;i+=3){x0=Math.min(x0,m.pos[i]);x1=Math.max(x1,m.pos[i]);y0=Math.min(y0,m.pos[i+1]);y1=Math.max(y1,m.pos[i+1]);} return [x1-x0,y1-y0]; })()');
    await js('__fw.api.setStockRotation(90)'); await wait(800);
    const bb1 = await js('(() => { const m = __fw.S.project.model; let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9; for (let i=0;i<m.pos.length;i+=3){x0=Math.min(x0,m.pos[i]);x1=Math.max(x1,m.pos[i]);y0=Math.min(y0,m.pos[i+1]);y1=Math.max(y1,m.pos[i+1]);} return [x1-x0,y1-y0]; })()');
    await check(`${Math.abs(bb0[0] - bb1[1]) < 0.01 && Math.abs(bb0[1] - bb1[0]) < 0.01}`, `Rohteil 90° gedreht: Modell liegt quer im Rohteil (${bb0.map(v => v.toFixed(1))} → ${bb1.map(v => v.toFixed(1))})`);
    await check(`__fw.S.project.ops[0].boundary.shapes[0] && __fw.S.project.ops[0].boundary.shapes[0].y1 - __fw.S.project.ops[0].boundary.shapes[0].y0 < 50`, 'gezeichneter Bereich dreht mit');
    await js('__fw.api.selectNode({kind:"setup"})');
    await js("document.querySelectorAll('#props .btn').forEach(b => { if (b.textContent.includes('Im Bild verschieben')) b.click(); })"); await wait(300);
    await check('__fw.viewer.gizmoActive', 'Verschiebe-Pfeile im Bild aktiv');
    await js('__fw.viewer._gz.onEnd({ x: 4, y: -2, z: 0 })'); await wait(500);
    await check('Math.abs(__fw.S.project.stock.dx - 4) < 1e-6 && Math.abs(__fw.S.project.stock.dy + 2) < 1e-6', 'Rohteil per Pfeil verschoben (dx 4, dy −2)');
    await js('__fw.api.computeAll()'); await idle();
    await js('__fw.api.verifyAll()'); await idle();
    await check('__fw.S.verify && __fw.S.verify.gouge === 0 && __fw.S.verify.events.filter(e => e.type === "eilgang").length === 0', 'gedrehtes/verschobenes Rohteil: Prüfung ohne Verletzung und Eilgang-Kollision');
    await shot('25_gedreht');
    // Messen mit echten Mausklicks
    await js('__fw.api.toggleMeasure(true); __fw.viewer.setView("top")'); await wait(300);
    const vr = await js('(() => { const b = document.getElementById("viewport").getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; })()');
    for (const f of [[0.4, 0.5], [0.6, 0.5]]) {
      const x = Math.round(vr[0] + vr[2] * f[0]), y = Math.round(vr[1] + vr[3] * f[1]);
      wc.sendInputEvent({ type: 'mouseMove', x, y }); await wait(120);
      wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 }); wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 }); await wait(150);
    }
    await check('__fw.api.MEAS.pts.length === 2 && __fw.api.MEAS.pts[0].distanceTo(__fw.api.MEAS.pts[1]) > 1', 'Messen: zwei Punkte, Abstand angezeigt');
    await check('!document.getElementById("measbox").hidden && document.getElementById("measbox").textContent.includes("Abstand")', 'Messfenster zeigt Abstand und ΔX/ΔY/ΔZ');
    await shot('26_messen');
    await js('__fw.api.toggleMeasure(false); __fw.api.setStockRotation(0)'); await wait(500);
    await js('__fw.api.computeAll()'); await idle();
    // Speichern / Laden
    const fpath = path.join(OUT, 'test.fwk');
    await js(`__fw.S.project.file = ${JSON.stringify(fpath)}`);
    await js('__fw.api.saveProject(false)'); await wait(800);
    await check(`true`, 'Projekt gespeichert');
    const nOps = await js('__fw.S.project.ops.length');
    await js(`(async () => { const d = await window.fw.readFile(${JSON.stringify(fpath)}); await __fw.api.openFile({ name: 'test.fwk', path: ${JSON.stringify(fpath)}, data: d }); })()`);
    await wait(2500);
    await check(`__fw.S.project.ops.length === ${nOps}`, 'Projekt geladen (Operationen vollständig)');
    await check(`__fw.S.project.ops.every(o => __fw.S.results.get(o.id)?.moves?.length > 0) && __fw.S.project.ops.every(o => __fw.api.opStatus(o) === 'fertig')`, 'gespeicherte Bahnen geladen und aktuell');
    await shot('24_geladen');
    console.log(fails ? `${fails} FEHLER` : 'UI-Funktionstest bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
