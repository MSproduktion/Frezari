// 4-Achs Bohren und Helix (seit 15.11.2026): Knöpfe, Reiter „Bereich“ (Bohrungen suchen, anklicken, von Hand), Rechnen,
// G-Code mit Drehachse; Bereich entlang der Drehachse für Umfang (Kanten anklicken, Werte vorbelegt, Ø-Grenze); Englisch.
// Modell: Lochplatte 60 × 40 × 10 (Durchgangsbohrungen Ø5, Sackloch Ø6,8, Zapfen Ø8) auf der Drehachse.
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const shot = async (name) => { await wait(400); const img = await wc.capturePage(); fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG()); console.log('Bild', name); };
  const idle = async (max = 300000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !!__fw.S.gridInfo && !!__fw.S.rotInfo === !!__fw.S.project.rotary?.on')) return; await wait(300); } throw new Error('Zeitüberschreitung'); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; return ok; };
  const setFld = (label, val, grp = '#props') => js(`(() => { const f = [...document.querySelectorAll('${grp} .fld')].find(x => x.querySelector('label')?.textContent === ${JSON.stringify(label)}); if (!f) return false; const i = f.querySelector('input,select'); if (i.type === 'checkbox') i.checked = ${JSON.stringify(val)}; else i.value = ${JSON.stringify(val)}; i.dispatchEvent(new Event('change')); return true; })()`);
  const labels = async () => JSON.parse(await js("JSON.stringify([...document.querySelectorAll('#props .fld label')].map(l => l.textContent))"));
  const opOf = (type) => `__fw.S.project.ops.find(x => x.type === '${type}')`;
  const sel = (type, tab) => js(`(() => { const o = ${opOf(type)}; __fw.S.tab = '${tab}'; __fw.api.selectNode({ kind: 'op', id: o.id }); })()`);
  const load = async () => {
    await js('__fw.api.loadHolePlate()'); await wait(1500); await idle();
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    await js("document.querySelector('#mode-4').click()"); await wait(500); await idle();
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    await setFld('Drehachse im Modell', 'x', 'body'); await wait(500); await idle();
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    await setFld('Rundmaterial Ø', '44', '#rot-grp'); await wait(500); await idle();
  };
  try {
    win.setContentSize(1440, 900); await wait(1000);
    await load();
    const inf = JSON.parse(await js('JSON.stringify(__fw.S.rotInfo)'));
    await check(`${JSON.stringify(Math.abs(inf.xPartR - inf.xPartL - 60) < 0.01)} && __fw.S.project.rotary?.on`, `4-Achs: Lochplatte liegt mit der Länge 60 auf der Drehachse (Rundmaterial Ø ${(2 * inf.r0).toFixed(1)})`);
    await check("!!document.querySelector('#tb-rotbohren') && !!document.querySelector('#tb-rothelix')", 'Werkzeugleiste: Knöpfe „Bohren 4-Achs“ und „Helix 4-Achs“');
    // --- Bohren 4-Achs
    await js("document.querySelector('#tb-rotbohren').click()"); await wait(700);
    await check(`(() => { const o = ${opOf('rotDrill')}; return o && __fw.S.library.find(t => t.id === o.toolId)?.type === 'drill' && __fw.S.tab === 'area'; })()`, 'Bohren 4-Achs angelegt: Bohrer gewählt, Reiter „Bereich“ offen');
    let lb = await labels();
    // Bohrung von Hand ist eingeklappt (Ø der angeklickten Bohrungen kommt aus dem Modell – Nutzer 15.11.2026: „Wofür ist der Durchmesser?“)
    await check(`${JSON.stringify(lb.includes('Bohrung eintragen, die es im Modell nicht gibt') && !lb.includes('Durchmesser') && !lb.includes('Drehwinkel A'))} && !document.querySelector('#rh-add') && !!document.querySelector('#rh-find') && !!document.querySelector('#rh-pick')`, 'Reiter „Bereich“: Suchen, Anklicken; „Bohrung von Hand“ eingeklappt');
    await setFld('Bohrung eintragen, die es im Modell nicht gibt', true); await wait(400); lb = await labels();
    await check(`${JSON.stringify(['Abstand vom rechten Teil-Ende', 'Drehwinkel A', 'Seitlich versetzt', 'Durchmesser', 'Tiefe ab Oberfläche'].every(k => lb.includes(k)))} && !!document.querySelector('#rh-add')`, 'eingeschaltet: Felder und Knopf „Bohrung hinzufügen“');
    await js("document.querySelector('#rh-find').click()"); await wait(600);
    const found = JSON.parse(await js(`JSON.stringify(${opOf('rotDrill')}.rHoles)`));
    await check(`${JSON.stringify(found.length === 3 && found.every(q => q.internal) && found.filter(q => Math.abs(q.r - 2.5) < 0.01).length === 2)} && document.querySelectorAll('#rh-list .kv').length === 3 && /aus dem 3D-Modell/.test(document.querySelector('#rh-dia-note')?.textContent || '')`, `Alle suchen: ${found.length} Bohrungen (2 × Ø5, 1 × Ø6,8), Zapfen nicht`);
    // Anklicken: dieselbe Bohrung noch einmal → keine doppelte; ein Zapfen → Hinweis, nichts übernommen
    const grp = JSON.parse(await js(`(async () => { const m = await import('./src/core/rotthread.js'); const P = __fw.viewer.modelPos, G = __fw.S.project.model.origGroups, xr = __fw.S.rotInfo.xPartR; const by = new Map();
      for (let t = 0; t < G.length; t++) { if (!by.has(G[t])) by.set(G[t], []); by.get(G[t]).push(t); }
      let hole = null, boss = null;
      for (const [g, ts] of by) { if (ts.length < 4) continue; const T = new Float32Array(ts.length * 9); ts.forEach((t, i) => T.set(P.subarray(t * 9, t * 9 + 9), i * 9)); const h = m.radialHoleFromTris(T, xr); if (!h) continue; if (h.internal && Math.abs(h.r - 3.4) < 0.01) hole = { g, t: ts[0] }; if (!h.internal) boss = { g, t: ts[0] }; }
      return JSON.stringify({ hole, boss }); })()`));
    await js("document.querySelector('#rh-pick').click()"); await wait(300);
    await check("__fw.S.pickMode === 'thr-rhole'", 'Anklicken: Auswahl-Modus an');
    await js(`__fw.viewer.modeCb.onFace({ group: ${grp.hole.g}, tri: ${grp.hole.t} })`); await wait(400);
    await js(`__fw.viewer.modeCb.onFace({ group: ${grp.boss.g}, tri: ${grp.boss.t} })`); await wait(400);
    await check(`${opOf('rotDrill')}.rHoles.length === 3 && __fw.S.pickMode === 'thr-rhole'`, 'Sackloch noch einmal angeklickt: nicht doppelt; Zapfen: nicht übernommen; Modus bleibt an');
    await js("document.querySelector('#rh-pick').click()"); await wait(300);
    // von Hand: Querbohrung Ø3 in die Seitenfläche (A 90°)
    await setFld('Abstand vom rechten Teil-Ende', '25'); await wait(200);
    await setFld('Drehwinkel A', '90'); await wait(200);
    await setFld('Durchmesser', '3'); await wait(200);
    await setFld('Tiefe ab Oberfläche', '4'); await wait(200);
    await js("document.querySelector('#rh-add').click()"); await wait(400);
    const man = JSON.parse(await js(`JSON.stringify(${opOf('rotDrill')}.rHoles.at(-1))`));
    await check(`${JSON.stringify(man.manual && man.aDeg === 90 && Math.abs(man.r - 1.5) < 1e-6 && Math.abs(man.s1 - man.s0 - 4) < 1e-6 && Math.abs(man.s1 - 20) < 0.05)} && /von Hand/.test(document.querySelector('#rh-list').textContent)`, `von Hand: Ø3 bei A 90°, Oberfläche aus dem Modell (Z ${man.s1}), 4 mm tief`);
    // Bohren: Reiter mit Bohrzyklus, Bohrtiefe mit „von beiden Seiten“
    await sel('rotDrill', 'holes'); await wait(300); lb = await labels();
    await check(`${JSON.stringify(lb.includes('Bohrart') && lb.includes('Tiefe je Stufe'))}`, 'Reiter „Bohrungen“: Bohrart, Tiefe je Stufe');
    // Schnittwerte (15.11.2026): Bohren zeigt den Bohrvorschub, keinen (unbenutzten) Eintauchvorschub
    await sel('rotDrill', 'tool'); await wait(300); lb = await labels();
    await check(`${JSON.stringify(lb.includes('Bohrvorschub') && !lb.includes('Eintauchvorschub') && !lb.includes('Vorschub'))}`, 'Reiter „Werkzeug“ Bohren 4-Achs: Bohrvorschub, kein Eintauchvorschub');
    await sel('rotDrill', 'heights'); await wait(300); lb = await labels();
    await check(`${JSON.stringify(lb.includes('Von beiden Seiten bohren') && lb.includes('Durchbohren um') && lb.includes('Spitze zugeben'))}`, 'Reiter „Höhen“: Bohrtiefe mit „Von beiden Seiten bohren“');
    await shot('rotbohren-1-bereich');
    // rechnen (Platte ist schon „fertig“: Rundmaterial wird zuerst … – hier reicht: Bahnen bei mehreren A)
    // volles Rundmaterial Ø44: die Bohrungen liegen bis 27 mm unter der Oberfläche – Bohrer lang genug ausspannen
    await js(`(() => { const t = __fw.S.library.find(x => x.id === ${opOf('rotDrill')}.toolId); t.fluteLength = 32; t.stickout = 45; })()`);
    await js('__fw.api.computeAll()'); await wait(1000); await idle();
    const rd = JSON.parse(await js(`(() => { const o = ${opOf('rotDrill')}, r = __fw.S.results.get(o.id); return JSON.stringify(r ? { n: r.moves.length / 5, a: [...new Set(Array.from(r.A || []))].sort((p, q) => p - q), w: r.warnings || [] } : null); })()`));
    console.log('  Bohren gerechnet:', JSON.stringify(rd));
    await check(`${JSON.stringify(!!rd && rd.n > 20 && rd.a.length >= 2 && rd.a.includes(90) && !rd.w.some(w => /Ausgelassen/.test(w)))}`, `Bohren gerechnet: ${rd?.n} Bewegungen bei A ${rd?.a?.join(', ')}°`);
    await js("document.getElementById('tb-nc').click()"); await wait(2500);
    const nc = await js('window.__fw.lastNc || ""');
    await js("document.getElementById('modal').hidden = true");
    fs.writeFileSync(path.join(OUT, 'lochplatte-bohren-4achs.cnc'), nc);
    const aw = [...new Set([...nc.matchAll(/\bA(-?[\d.]+)/g)].map(m => +m[1]))];
    await check(`${JSON.stringify(aw.includes(90) && aw.length >= 2)}`, `G-Code: Drehachse A ${aw.slice(0, 6).join(', ')}`);
    // --- Helix 4-Achs: Schaftfräser, Reiter „Bahnen“ mit Helix, Bohrungen gleich suchen
    await js("document.querySelector('#tb-rothelix').click()"); await wait(700);
    await check(`(() => { const o = ${opOf('rotBore')}; return o && __fw.S.library.find(t => t.id === o.toolId)?.type === 'flat' && __fw.S.tab === 'area'; })()`, 'Helix 4-Achs angelegt: Schaftfräser, Reiter „Bereich“');
    await sel('rotBore', 'tool'); await wait(300); lb = await labels();
    await check(`${JSON.stringify(lb.includes('Vorschub an der Schneide') && lb.includes('Eintauchvorschub'))}`, 'Reiter „Werkzeug“ Helix 4-Achs: „Vorschub an der Schneide“');
    await sel('rotBore', 'passes'); await wait(300); lb = await labels();
    await check(`${JSON.stringify(lb.includes('Steigung je Umdrehung') && lb.includes('Abstand der Kreise') && lb.includes('Aufmaß Schruppen (je Seite)') && !lb.includes('Maßkorrektur Ø (+ / −)'))}`, 'Reiter „Bahnen“: Helix mit „Aufmaß Schruppen“, ohne doppelte „Maßkorrektur Ø“');
    await sel('rotBore', 'finish'); await wait(300); lb = await labels();
    await check(`${JSON.stringify(['Schlichtrunde (eigene Schraubenlinie)', 'Steigung Schlichtrunde', 'Aufmaß nach dem Schlichten (+ / −)'].every(k => lb.includes(k)) && !lb.includes('Aufmaß für die Schlichtrunde'))}`, 'Reiter „Schlichten“: Schlichtrunde mit Steigung und Aufmaß (+/−)');
    // altes Projekt (vor 15.11.2026: Maßkorrektur Ø und „Aufmaß für die Schlichtrunde“): beim Laden umgerechnet, gleiches Maß
    const file = path.join(OUT, 'alt-helix.fwk');
    await js(`(() => { const o = ${opOf('rotBore')}; delete o.roughStock; o.finishAllow = 0.15; o.diaAdjust = 0.04; o.finishStock = 0; o.finishPass = true; })()`);
    await js(`__fw.S.project.file = ${JSON.stringify(file)}; __fw.api.saveProject(false)`); await wait(1500);
    await js(`window.fw.openPath(${JSON.stringify(file)}).then(f => __fw.api.openFile(f))`); await wait(2500); await idle();
    await check(`(() => { const o = ${opOf('rotBore')}; return o.roughStock === 0.15 && Math.abs(o.finishStock + 0.02) < 1e-9 && !('diaAdjust' in o) && !('finishAllow' in o); })()`, 'altes Projekt: Maßkorrektur +0,04 → Aufmaß nach dem Schlichten −0,02, Aufmaß Schruppen 0,15');
    // --- Bereich entlang der Drehachse (Umfang): zwei Kanten anklicken
    await js("document.querySelector('#tb-umfang').click()"); await wait(700);
    await sel('rotRadial', 'area'); await wait(300); lb = await labels();
    await check(`${JSON.stringify(lb.includes('Bereich festlegen') && lb.includes('Tiefe begrenzen'))}`, 'Umfang, Reiter „Bereich“: Bereich festlegen, Tiefe begrenzen');
    await sel('rotRadial', 'rot'); await wait(300); lb = await labels();
    await check(`${JSON.stringify(!lb.includes('Bereich festlegen') && !lb.includes('Ganzes Teil'))}`, 'Reiter „4-Achs“: keine Bereichs-Felder mehr');
    await sel('rotRadial', 'area'); await wait(300);
    await setFld('Bereich festlegen', 'two'); await wait(400);
    await check("!!document.querySelector('#reg-pick-edge') && !!document.querySelector('#reg-pick-edge2') && /zwei Kanten wählen/.test(document.querySelector('#reg-range')?.textContent || '')", 'zwei Kanten: Knöpfe da, Hinweis „zwei Kanten wählen“');
    const xr = inf.xPartR;
    await js("document.querySelector('#reg-pick-edge').click()"); await wait(300);
    await js(`__fw.viewer.modeCb.onPick({ p: { x: ${xr - 10}, y: 0, z: 5 } })`); await wait(500);
    await js("document.querySelector('#reg-pick-edge2').click()"); await wait(300);
    await js(`__fw.viewer.modeCb.onPick({ p: { x: ${xr - 40}, y: 0, z: 5 } })`); await wait(500);
    const rt = await js("document.querySelector('#reg-range')?.textContent || ''");
    const nums = (t) => [...t.matchAll(/-?\d+(?:,\d+)?/g)].map(m => +m[0].replace(',', '.'));
    const n1 = nums(rt);
    await check(`${JSON.stringify(Math.abs(n1[0] - (xr - 40)) < 0.01 && Math.abs(n1[1] - (xr - 10)) < 0.01 && Math.abs(n1[2] - 30) < 0.01)}`, `Bereich: „${rt}“`);
    await setFld('Zugabe links', '-2'); await wait(400);
    const n2 = nums(await js("document.querySelector('#reg-range')?.textContent || ''"));
    await check(`${JSON.stringify(Math.abs(n2[0] - (xr - 38)) < 0.01 && Math.abs(n2[1] - (xr - 10)) < 0.01)}`, `Zugabe links −2: Bereich kürzer (X ${n2[0]} … ${n2[1]})`);
    await setFld('Bereich festlegen', 'manual'); await wait(400);
    await check(`(() => { const o = ${opOf('rotRadial')}; return Math.abs(o.xFrom - (${xr} - 38)) < 0.06 && Math.abs(o.xTo - (${xr} - 10)) < 0.06 && o.regionAuto === false; })()`, 'auf „Werte“ umgestellt: X von/bis mit dem gewählten Bereich vorbelegt');
    await setFld('Tiefe begrenzen', true); await wait(400);
    await setFld('Begrenzen durch', 'dia'); await wait(400);
    await check(`!!document.querySelector('#reg-pick-dia') && ${opOf('rotRadial')}.minDia > 0`, 'Tiefe bis Ø: Knopf „Ø am Modell anklicken“, Ø vorbelegt');
    await shot('rotbohren-2-umfang-bereich');
    // --- Englisch
    await js("(async () => { const s = (await window.fw.storeGet('einstellungen')) || {}; s.lang = 'en'; await window.fw.storeSet('einstellungen', s); })()");
    wc.reload(); await wait(3000);
    await load();
    for (const t of ['rotbohren', 'rothelix', 'umfang']) { await js(`document.querySelector('#tb-${t}').click()`); await wait(500); }
    const untrOf = async () => JSON.parse(await js(`(async () => {
      const EN = (await import('./src/ui/i18n-en.js')).default;
      const words = (t) => t.replace(/\\{\\d\\}/g, ' ').split(/[^A-Za-zÄÖÜäöüß]+/).filter(w => w.length >= 4);
      const en = new Set(Object.values(EN).flatMap(words).map(w => w.toLowerCase()));
      const DW = new Set(Object.keys(EN).flatMap(words).map(w => w.toLowerCase()).filter(w => !en.has(w)));
      const bad = (s) => s && (/[äöüßÄÖÜ„]/.test(s) || s.split(/[^A-Za-zÄÖÜäöüß]+/).some(w => DW.has(w.toLowerCase())));
      const R = new Set(), root = document.querySelector('#props');
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT); let n;
      while ((n = w.nextNode())) { if (n.nodeType === 3) { if (bad(n.nodeValue.trim())) R.add(n.nodeValue.trim()); } else for (const a of ['title', 'placeholder']) { const v = n.getAttribute(a); if (bad(v)) R.add(v); } }
      for (const id of ['#tb-rotbohren', '#tb-rothelix']) { const tb = document.querySelector(id); for (const v of [tb.textContent, tb.title]) if (bad(v)) R.add(v); }
      return JSON.stringify([...R]);
    })()`));
    const all = new Set();
    await js(`(() => { const o = ${opOf('rotDrill')}; o.rHoles = [${JSON.stringify(man)}]; o.bothSides = true; o.mhOpen = true; })()`);
    for (const [type, tab] of [['rotDrill', 'area'], ['rotDrill', 'holes'], ['rotDrill', 'heights'], ['rotBore', 'area'], ['rotBore', 'passes'], ['rotBore', 'finish']]) { await sel(type, tab); await wait(400); for (const u of await untrOf()) all.add(u); }
    for (const [s, extra] of [['auto', ''], ['edge', "o.regEdge = { dx: 10, r: 20 }; o.regLenMode = 'value';"], ['two', 'o.regEdge2 = null;'], ['face', "o.depthLimit = true; o.depthBy = 'dia';"], ['manual', "o.depthBy = 'depth';"]]) {
      await js(`(() => { const o = ${opOf('rotRadial')}; o.regSel = '${s}'; ${extra} })()`); await sel('rotRadial', 'area'); await wait(400);
      for (const u of await untrOf()) all.add(u);
    }
    if (all.size) console.log('  nicht übersetzt:', [...all].slice(0, 12));
    await check(`${all.size === 0}`, `Englisch: Bohren/Helix 4-Achs und Bereich ohne deutsche Reste (${all.size})`);
    await check("/Drill 4-axis/.test(document.querySelector('#tb-rotbohren').textContent) && /Helix 4-axis/.test(document.querySelector('#tb-rothelix').textContent)", 'Englisch: Knöpfe „Drill 4-axis“, „Helix 4-axis“');
    await shot('rotbohren-3-englisch');
    await js("(async () => { const s = (await window.fw.storeGet('einstellungen')) || {}; s.lang = 'de'; await window.fw.storeSet('einstellungen', s); })()");
  } catch (e) { console.log('FEHLER Ablauf:', e.message); fails++; }
  console.log(fails ? `${fails} FEHLER` : '4-Achs Bohren/Helix und Bereich (Oberfläche): alles bestanden.');
  app.exit(fails ? 1 : 0);
};
