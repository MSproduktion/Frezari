// 4-Achs Gewinde (seit 14.11.2026): Knopf in der Werkzeugleiste, Einstellungen (Gewindeart, Größe, eigenes Profil),
// Übersicht (Tiefe, Kern-Ø, Durchgänge; Hinweis bei unpassendem Fräser), Berechnung, G-Code mit Drehachse, Englisch.
// Seit 15.11.2026: Reiter „Bereich“ (ab Teil-Ende, ab angeklickter Kante, Zylinderfläche, zwei Kanten, Werte) und
// Gewinde quer zur Drehachse (Zapfen anklicken, Gewindefräser, eigener Drehwinkel).
// Modell: Zapfen Ø6 × 30 (STL, Achse Z) mit vier Quer-Zapfen Ø5 bei Datei-Z 10 (in ±X und ±Y, bis Radius 8).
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
  // Zapfen als STL
  const tri = [], N = 64, R = 3, L = 30, f = (v) => v.toFixed(5);
  for (let k = 0; k < N; k++) {
    const a0 = k / N * 2 * Math.PI, a1 = (k + 1) / N * 2 * Math.PI, P = (z, a) => [R * Math.cos(a), R * Math.sin(a), z];
    tri.push([P(0, a0), P(0, a1), P(L, a1)], [P(0, a0), P(L, a1), P(L, a0)], [[0, 0, 0], P(0, a1), P(0, a0)], [[0, 0, L], P(L, a0), P(L, a1)]);
  }
  // Quer-Zapfen Ø5: Achse d, dazu u, v mit u × v = d (Normalen zeigen nach außen), von Radius 2,5 bis 8, Deckel außen
  const pinStart = [], RQ = 2.5, ZQ = 10;
  const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1], neg = (a) => a.map(c => -c);
  for (const [d, u, v] of [[X, Y, Z], [neg(X), Z, Y], [Y, Z, X], [neg(Y), X, Z]]) {
    pinStart.push(tri.length);
    const Q = (s, a) => [0, 1, 2].map(k => d[k] * s + RQ * (u[k] * Math.cos(a) + v[k] * Math.sin(a)) + (k === 2 ? ZQ : 0));
    const C = [0, 1, 2].map(k => d[k] * 8 + (k === 2 ? ZQ : 0));
    for (let k = 0; k < 32; k++) {
      const a0 = k / 32 * 2 * Math.PI, a1 = (k + 1) / 32 * 2 * Math.PI;
      tri.push([Q(2.5, a0), Q(2.5, a1), Q(8, a1)], [Q(2.5, a0), Q(8, a1), Q(8, a0)], [C, Q(8, a0), Q(8, a1)]);
    }
  }
  const stl = 'solid zapfen\n' + tri.map(t => 'facet normal 0 0 0\nouter loop\n' + t.map(p => `vertex ${f(p[0])} ${f(p[1])} ${f(p[2])}`).join('\n') + '\nendloop\nendfacet').join('\n') + '\nendsolid zapfen\n';
  const b64 = Buffer.from(stl).toString('base64');
  const load = async () => {
    await js(`(async () => { const s = atob('${b64}'); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); await __fw.api.openFile({ name: 'zapfen.stl', data: u.buffer }); })()`);
    await wait(2500); await idle();
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    await js("document.querySelector('#mode-4').click()"); await wait(400); await idle();
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    await setFld('Rundmaterial Ø', '6', '#rot-grp'); await wait(400); await idle();
  };
  try {
    win.setContentSize(1440, 900); await wait(1000);
    await load();
    await check("__fw.S.project.rotary?.on && Math.abs(__fw.S.rotInfo.r0 - 3) < 1e-6", '4-Achs: Zapfen Ø6 auf der Drehachse, Rundmaterial Ø6');
    // V-Fräser 60° in die Bibliothek (Vorgabe hat nur 30°): wird für das Gewinde gewählt
    await js("(() => { const t = __fw.S.library.find(x => x.type === 'vbit'); t.angle = 60; t.tipDiameter = 0; })()");
    await check("!!document.querySelector('#tb-rotgewinde')", 'Werkzeugleiste: Knopf „Gewinde 4-Achs“');
    await js("document.querySelector('#tb-rotgewinde').click()"); await wait(700);
    await check("(() => { const o = __fw.S.project.ops[0]; return o && o.type === 'rotThread' && __fw.S.library.find(t => t.id === o.toolId)?.type === 'vbit' && __fw.S.tab === 'rot'; })()", 'Operation angelegt, V-Fräser gewählt, Reiter 4-Achs');
    await js("__fw.S.advanced = true; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[0].id })"); await wait(400);
    let lb = await labels();
    const tabs = async () => JSON.parse(await js("JSON.stringify([...document.querySelectorAll('#props .tabs .tab')].map(t => t.textContent))"));
    const tb0 = await tabs();
    await check(`${JSON.stringify(tb0.join('|') === 'Werkzeug|4-Achs|Bereich')}`, `Reiter: ${tb0.join(', ')}`);
    await check(`${['Gewinde liegt', 'Gewindeart', 'Größe', 'Drehrichtung', 'Durchgänge (Tiefe aufteilen)', 'Aufteilung der Tiefe', 'Schlichtzustellung (letzter Durchgang)', 'Leerdurchgänge', 'Zustellung', 'Gewindegrund', 'Flankenspiel (+ / −)', 'Fräsrichtung', 'Anlauf', 'Auslauf', 'Gangzahl (mehrgängig)', 'Startwinkel'].every(k => lb.includes(k)) && !lb.includes('Flankenwinkel') && !lb.includes('Steigung') && !lb.includes('Gleichmäßige Belastung') && !lb.includes('Gewindelänge') && !lb.includes('Bereich festlegen')}`, `Einstellungen Gewinde (${lb.length} Felder), metrisch: Größe statt Ø/Steigung; Länge im Reiter „Bereich“`);
    await check("/Kern-Ø 4,48/.test(document.querySelector('#rotthread-info')?.textContent || '') && /passt zu den Flanken: 7 Durchgänge/.test(document.querySelector('#rotthread-info').textContent) && /Spitzer Fräser/.test(document.querySelector('#rotthread-info').textContent)", 'Übersicht: M6 mit V 60° → Kern-Ø 4,48, 7 Durchgänge (5 + Schlichten + Leerdurchgang), „Spitzer Fräser: tiefer“');
    await shot('rotgewinde-1-einstellungen');
    // eigenes Profil: Winkel, Tiefe, Grund; Trapez: Ø und Steigung
    await setFld('Gewindeart', 'custom'); await wait(400);
    lb = await labels();
    await check(`${['Flankenwinkel', 'Gewindetiefe', 'Breite im Grund', 'Außendurchmesser', 'Steigung'].every(k => lb.includes(k)) && !lb.includes('Größe')}`, 'eigenes Profil: Flankenwinkel, Gewindetiefe, Breite im Grund, Außendurchmesser, Steigung');
    await setFld('Gewindeart', 'trapez'); await wait(400);
    lb = await labels();
    await check(`${lb.includes('Außendurchmesser') && lb.includes('Steigung') && !lb.includes('Flankenwinkel')}`, 'Trapezgewinde: Außendurchmesser und Steigung');
    await check("/passt nicht zum Flankenwinkel/.test(document.querySelector('#props').textContent)", 'Trapez mit V 60°: Übersicht sagt „passt nicht zum Flankenwinkel“ (Stufen)');
    await setFld('Gewindeart', 'inch'); await wait(400);
    lb = await labels();
    await check(`${lb.includes('Gänge pro Zoll (TPI)') && !lb.includes('Steigung')}`, 'Zollgewinde: Gänge pro Zoll');
    await setFld('Gewindeart', 'metric'); await wait(400);
    // Tab springt zur nächsten Zeile, Umschalt+Tab zurück – auch wenn die Änderung die Leiste neu aufbaut (hier: jede)
    const key = async (keyCode, modifiers = []) => { wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers }); wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers }); await wait(250); };
    const focused = () => js("document.activeElement?.closest?.('.fld')?.querySelector('label')?.textContent || ''");
    const pas0 = await js('__fw.S.project.ops[0].passes');
    await js("(() => { const f = [...document.querySelectorAll('#props .fld')].find(x => x.querySelector('label')?.textContent === 'Durchgänge (Tiefe aufteilen)'); const i = f.querySelector('input'); i.focus(); i.select(); })()"); await wait(200);
    win.focus(); wc.focus();
    for (const ch of '9') { wc.sendInputEvent({ type: 'char', keyCode: ch }); await wait(60); }
    await key('Tab');
    const f1 = await focused(), pas = await js('__fw.S.project.ops[0].passes');
    await check(`${JSON.stringify(f1 === 'Aufteilung der Tiefe' && pas === 9)}`, `Tab: Wert übernommen (Durchgänge ${pas}) und Fokus in der nächsten Zeile („${f1}“)`);
    await key('Tab'); const f2 = await focused();
    await key('Tab'); const f3 = await focused();
    await check(`${JSON.stringify(f2 === 'Schlichtzustellung (letzter Durchgang)' && f3 === 'Leerdurchgänge')}`, `Tab weiter: „${f2}“, dann „${f3}“`);
    await key('Tab', ['shift']); await key('Tab', ['shift']); await key('Tab', ['shift']);
    const f4 = await focused();
    await check(`${JSON.stringify(f4 === 'Durchgänge (Tiefe aufteilen)')}`, `Umschalt+Tab dreimal: zurück in „${f4}“`);
    await js(`(() => { const o = __fw.S.project.ops[0]; o.passes = ${pas0}; o.thrLength = 10; document.activeElement?.blur(); __fw.api.selectNode({ kind: 'op', id: o.id }); })()`); await wait(300);
    // Reiter „Bereich“: wo das Gewinde liegt
    const opSel = (tab) => js(`(() => { __fw.S.tab = '${tab}'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[0].id }); })()`);
    const rangeTxt = () => js("document.querySelector('#thr-range')?.textContent || ''");
    await opSel('area'); await wait(400);
    lb = await labels();
    let rt = await rangeTxt();
    console.log('  Bereich:', rt);
    // rechtes Teil-Ende: X −0,5 (Rohteil steht rechts 0,5 mm über)
    const xr = await js('__fw.S.rotInfo.xPartR');
    await check(`${['Bereich festlegen', 'Beginn ab rechtem Teil-Ende', 'Gewindelänge'].every(k => lb.includes(k)) && Math.abs(xr + 0.5) < 1e-6 && /X -10,5 bis X -0,5 mm \(10 mm lang\)/.test(rt)}`, `Reiter „Bereich“: Bereich festlegen, Beginn, Länge; „${rt}“`);
    // ab angeklickter Kante
    await setFld('Bereich festlegen', 'edge'); await wait(400);
    await check("!!document.querySelector('#thr-pick-edge') && /noch keine Kante gewählt/.test(document.querySelector('#thr-range')?.textContent || '')", 'ab Kante: Knopf „Kante anklicken“, Hinweis „noch keine Kante gewählt“');
    await js("document.querySelector('#thr-pick-edge').click()"); await wait(400);
    await check("__fw.S.pickMode === 'thr-edge' && __fw.viewer.mode === 'measure'", 'Knopf: Auswahl einer Kante läuft');
    await js(`__fw.viewer.modeCb.onPick({ p: { x: ${xr}, y: 0, z: 0 }, snapCircle: { r: 3 }, n: [1, 0, 0] })`); await wait(500);
    rt = await rangeTxt();
    console.log('  Kante rechts:', rt);
    await check(`(() => { const o = __fw.S.project.ops[0], e = o.thrEdge; return !!e && Math.abs(e.dx) < 1e-6 && Math.abs(e.r - 3) < 1e-6 && o.threadPreset === '6' && !__fw.S.pickMode; })() && ${JSON.stringify(/X -10,5 bis X -0,5 mm \(10 mm lang\)/.test(rt) && /nach links/.test(rt))}`, `Kante rechts (Kreis Ø6) gewählt: M6 bleibt, „${rt}“`);
    await js("document.querySelector('#thr-pick-edge').click()"); await wait(400);
    await js(`__fw.viewer.modeCb.onPick({ p: { x: ${xr - 29.2}, y: 3, z: 0 } })`); await wait(500);
    rt = await rangeTxt();
    console.log('  Kante links:', rt);
    await check(`(() => { const e = __fw.S.project.ops[0].thrEdge; return !!e && Math.abs(e.dx - 30) < 0.1; })() && ${JSON.stringify(/nach rechts/.test(rt) && /\(10 mm lang\)/.test(rt))}`, `Klick neben die linke Stirnkante (ohne Kreis): Kante am linken Ende, Richtung nach rechts – „${rt}“`);
    // ganze Zylinderfläche
    const pinInfo = JSON.parse(await js(`(() => { const P = __fw.viewer.modelPos, G = __fw.S.project.model.origGroups, st = ${JSON.stringify(pinStart)};
      const cen = (t) => [0, 1, 2].map(k => (P[t * 9 + k] + P[t * 9 + 3 + k] + P[t * 9 + 6 + k]) / 3);
      return JSON.stringify({ main: G[0], pins: st.map(t => ({ t, g: G[t], c: cen(t) })), xPartR: __fw.S.rotInfo.xPartR }); })()`));
    console.log('  Gruppen:', JSON.stringify(pinInfo));
    await setFld('Bereich festlegen', 'face'); await wait(400);
    await js("document.querySelector('#thr-pick-face').click()"); await wait(400);
    await check("__fw.S.pickMode === 'thr-face' && __fw.viewer.mode === 'faces'", 'Zylinderfläche: Auswahl einer Fläche läuft');
    await js(`__fw.viewer.modeCb.onFace({ group: ${pinInfo.main}, tri: 0 })`); await wait(500);
    rt = await rangeTxt();
    await check(`(() => { const f = __fw.S.project.ops[0].thrFace; return !!f && Math.abs(f.d0) < 0.05 && Math.abs(f.d1 - 30) < 0.05 && Math.abs(f.r - 3) < 0.01; })() && ${JSON.stringify(/\(30 mm lang\)/.test(rt))}`, `Mantel des Zapfens gewählt: ganze Länge – „${rt}“`);
    await setFld('Abstand am linken Ende', '3'); await wait(400);
    rt = await rangeTxt();
    await check(`${JSON.stringify(/\(27 mm lang\)/.test(rt))}`, `Abstand am linken Ende 3: Bereich kürzer – „${rt}“`);
    await setFld('Abstand am linken Ende', '0'); await wait(300);
    // zwischen zwei Kanten, Werte
    await setFld('Bereich festlegen', 'two'); await wait(400);
    lb = await labels();
    await check(`${lb.includes('Abstand am rechten Ende') && lb.includes('Abstand am linken Ende') && !lb.includes('Gewindelänge')} && !!document.querySelector('#thr-pick-edge') && !!document.querySelector('#thr-pick-edge2')`, 'zwischen zwei Kanten: zwei Knöpfe, Abstände an beiden Enden');
    await setFld('Bereich festlegen', 'manual'); await wait(400);
    lb = await labels();
    await check(`${lb.includes('X von (links)') && lb.includes('X bis (rechts)') && !lb.includes('Gewindelänge')} && !document.querySelector('#thr-pick-edge')`, 'Werte: „X von (links)“ und „X bis (rechts)“');
    // zurück: ab dem rechten Teil-Ende, 10 mm (die Quer-Zapfen bei X −20 bleiben frei)
    await setFld('Bereich festlegen', 'end'); await wait(400);
    rt = await rangeTxt();
    await check(`${JSON.stringify(/X -10,5 bis X -0,5 mm/.test(rt))} && __fw.S.project.ops[0].thrLength === 10`, `zurück auf „ab dem rechten Teil-Ende“: „${rt}“`);
    await opSel('rot'); await wait(300);
    // rechnen, Bahn mit Drehwinkeln, G-Code
    await js('__fw.api.computeAll()'); await wait(1000); await idle();
    await check("(() => { const o = __fw.S.project.ops[0], r = __fw.S.results.get(o.id); return !!r && r.moves.length > 500 && !!r.A && r.A.length === r.moves.length / 5 && !(r.warnings || []).length; })()", 'gerechnet: Bahn mit Drehwinkeln, keine Hinweise');
    await shot('rotgewinde-2-bahn');
    await js("document.getElementById('tb-nc').click()"); await wait(2500);
    const nc = await js('window.__fw.lastNc || ""');
    await js("document.getElementById('modal').hidden = true");
    fs.writeFileSync(path.join(OUT, 'zapfen-gewinde.cnc'), nc);
    const g1 = nc.split('\n').filter(l => /^(G1 )?X-?[\d.]+ A-?[\d.]+/.test(l));
    await check(`${JSON.stringify(g1.length > 300 && /M3/.test(nc))}`, `G-Code: ${g1.length} Schnittbewegungen mit X und A gleichzeitig`);
    // Gewinde quer zur Drehachse: Quer-Zapfen anklicken, Gewindefräser, eigener Drehwinkel
    await opSel('rot'); await wait(300);
    await setFld('Gewinde liegt', 'radial'); await wait(600);
    lb = await labels();
    await check(`__fw.S.library.find(t => t.id === __fw.S.project.ops[0].toolId)?.type === 'thread' && ${['Gewinde', 'Drehrichtung', 'Gleichlauf', 'Länge', 'Maßkorrektur Ø (+ / −)'].every(k => lb.includes(k)) && !lb.includes('Gewindeart') && !lb.includes('Gewindegrund')}`, 'quer: Gewindefräser gewählt, Felder „Gewinde quer (3 Achsen)“, keine „Gewindeart“');
    await opSel('area'); await wait(400);
    lb = await labels();
    await check(`!!document.querySelector('#thr-pick-hole') && ${!lb.includes('Bereich festlegen')} && /Noch nichts gewählt/.test(document.querySelector('#thr-holes')?.textContent || '')`, 'quer, Reiter „Bereich“: Knopf „Bohrung oder Zapfen anklicken“, kein „Bereich festlegen“');
    // Quer-Zapfen, der waagerecht liegt (größtes |Y|) – dann dreht die Drehachse wirklich
    const pin = pinInfo.pins.slice().sort((a, b) => Math.abs(b.c[1]) - Math.abs(a.c[1]))[0];
    await js("document.querySelector('#thr-pick-hole').click()"); await wait(400);
    await check("__fw.S.pickMode === 'thr-hole' && __fw.viewer.mode === 'faces'", 'Knopf: Auswahl einer Bohrung oder eines Zapfens läuft');
    await js(`__fw.viewer.modeCb.onFace({ group: ${pin.g}, tri: ${pin.t}, point: { x: ${pin.c[0]}, y: ${pin.c[1]}, z: ${pin.c[2]} } })`); await wait(600);
    const qh = JSON.parse(await js('JSON.stringify(__fw.S.project.ops[0].qHoles || [])'));
    const hl = await js("document.querySelector('#thr-holes')?.textContent || ''");
    console.log('  Quer:', JSON.stringify(qh), hl);
    await check(`${JSON.stringify(qh.length === 1 && qh[0].internal === false && Math.abs(qh[0].r - 2.5) < 0.01 && Math.abs(qh[0].aDeg % 180 - 90) < 0.5 && /Zapfen Ø 5/.test(hl))} && __fw.S.project.ops[0].qPreset === '5'`, `Quer-Zapfen gewählt: außen, Ø ${qh[0] ? 2 * qh[0].r : '?'}, A ${qh[0]?.aDeg}°, M5 vorgeschlagen – „${hl.slice(0, 60)}“`);
    // Rundmaterial so groß, dass die Quer-Zapfen darin stecken; rechnen
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    await setFld('Rundmaterial Ø', '17', '#rot-grp'); await wait(400); await idle();
    await js('__fw.api.computeAll()'); await wait(1000); await idle();
    const aq = qh[0]?.aDeg ?? -1;
    const rq = JSON.parse(await js(`(() => { const o = __fw.S.project.ops[0], r = __fw.S.results.get(o.id); return JSON.stringify(r ? { n: r.moves.length / 5, a: [...new Set(Array.from(r.A || []))], w: r.warnings || [] } : null); })()`));
    console.log('  quer gerechnet:', JSON.stringify(rq));
    await check(`${JSON.stringify(!!rq && rq.n > 50 && rq.a.length === 1 && Math.abs(rq.a[0] - aq) < 1e-6)}`, `quer gerechnet: ${rq?.n} Bewegungen, alle bei A ${rq?.a?.join(', ')}° (Zapfen A ${aq}°)`);
    await js("document.getElementById('tb-nc').click()"); await wait(2500);
    const ncq = await js('window.__fw.lastNc || ""');
    await js("document.getElementById('modal').hidden = true");
    fs.writeFileSync(path.join(OUT, 'zapfen-gewinde-quer.cnc'), ncq);
    const aw = [...new Set([...ncq.matchAll(/\bA(-?[\d.]+)/g)].map(m => +m[1]))];
    const helix = ncq.split('\n').filter(l => /^(G1 )?X-?[\d.]+ Y-?[\d.]+ Z-?[\d.]+/.test(l)).length;
    await check(`${JSON.stringify(aw.length >= 1 && aw.every(v => Math.abs(v - aq) < 1e-3) && helix > 300)}`, `G-Code quer: A-Werte ${aw.slice(0, 6).join(', ')}, ${helix} Schraubenlinien-Schritte mit X, Y und Z`);
    await shot('rotgewinde-2b-quer');
    // zurück: auf der Drehachse, Rundmaterial Ø6
    await opSel('rot'); await wait(300);
    await setFld('Gewinde liegt', 'axial'); await wait(600);
    await check("__fw.S.library.find(t => t.id === __fw.S.project.ops[0].toolId)?.type === 'vbit'", 'zurück auf „auf der Drehachse“: wieder V-Fräser');
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    await setFld('Rundmaterial Ø', '6', '#rot-grp'); await wait(400); await idle();
    // Prüfung: nichts zu beanstanden
    await js("__fw.api.selectNode({ kind: 'verify' })"); await wait(500);
    // Englisch: keine deutschen Reste in den Einstellungen und der Übersicht
    await js("(async () => { const s = (await window.fw.storeGet('einstellungen')) || {}; s.lang = 'en'; await window.fw.storeSet('einstellungen', s); })()");
    wc.reload(); await wait(3000);
    await load();
    await js("(() => { const t = __fw.S.library.find(x => x.type === 'vbit'); t.angle = 60; t.tipDiameter = 0; })()");
    await js("document.querySelector('#tb-rotgewinde').click()"); await wait(700);
    const untrOf = async () => JSON.parse(await js(`(async () => {
      const EN = (await import('./src/ui/i18n-en.js')).default;
      const words = (t) => t.replace(/\\{\\d\\}/g, ' ').split(/[^A-Za-zÄÖÜäöüß]+/).filter(w => w.length >= 4);
      const en = new Set(Object.values(EN).flatMap(words).map(w => w.toLowerCase()));
      const DW = new Set(Object.keys(EN).flatMap(words).map(w => w.toLowerCase()).filter(w => !en.has(w)));
      const bad = (s) => s && (/[äöüßÄÖÜ„]/.test(s) || s.split(/[^A-Za-zÄÖÜäöüß]+/).some(w => DW.has(w.toLowerCase())));
      const R = new Set(), root = document.querySelector('#props');
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT); let n;
      while ((n = w.nextNode())) { if (n.nodeType === 3) { if (bad(n.nodeValue.trim())) R.add(n.nodeValue.trim()); } else for (const a of ['title', 'placeholder']) { const v = n.getAttribute(a); if (bad(v)) R.add(v); } }
      const tb = document.querySelector('#tb-rotgewinde'); for (const v of [tb.textContent, tb.title]) if (bad(v)) R.add(v);
      return JSON.stringify([...R]);
    })()`));
    const all = new Set();
    for (const form of ['metric', 'custom', 'trapez', 'inch']) {
      await js(`(() => { const o = __fw.S.project.ops[0]; o.thrForm = '${form}'; __fw.S.advanced = true; __fw.S.tab = 'rot'; __fw.api.selectNode({ kind: 'op', id: o.id }); })()`); await wait(500);
      for (const u of await untrOf()) all.add(u);
    }
    // Reiter „Bereich“ mit allen Arten der Auswahl, dann quer (Reiter „4-Achs“ und „Bereich“)
    for (const sel of ['end', 'edge', 'face', 'two', 'manual']) {
      await js(`(() => { const o = __fw.S.project.ops[0]; o.thrForm = 'metric'; o.thrSel = '${sel}'; __fw.S.tab = 'area'; __fw.api.selectNode({ kind: 'op', id: o.id }); })()`); await wait(500);
      for (const u of await untrOf()) all.add(u);
    }
    await js(`(() => { const o = __fw.S.project.ops[0]; o.thrEdge = { dx: 0, r: 3 }; o.thrSel = 'edge'; __fw.S.tab = 'area'; __fw.api.selectNode({ kind: 'op', id: o.id }); })()`); await wait(500);
    for (const u of await untrOf()) all.add(u);
    await js(`(() => { const o = __fw.S.project.ops[0]; o.thrFace = { d0: 0, d1: 30, r: 3 }; o.thrEdge2 = { dx: 20, r: 3 }; o.thrSel = 'two'; __fw.api.selectNode({ kind: 'op', id: o.id }); })()`); await wait(500);
    for (const u of await untrOf()) all.add(u);
    for (const tab of ['rot', 'area']) {
      await js(`(() => { const o = __fw.S.project.ops[0]; o.thrMethod = 'radial'; __fw.S.tab = '${tab}'; __fw.api.selectNode({ kind: 'op', id: o.id }); })()`); await wait(500);
      for (const u of await untrOf()) all.add(u);
    }
    await js(`(() => { const o = __fw.S.project.ops[0]; o.qHoles = ${JSON.stringify(qh)}; __fw.S.tab = 'area'; __fw.api.selectNode({ kind: 'op', id: o.id }); })()`); await wait(500);
    for (const u of await untrOf()) all.add(u);
    if (all.size) console.log('  nicht übersetzt:', [...all].slice(0, 12));
    await check(`${all.size === 0}`, `Englisch: Gewinde-Einstellungen und Reiter „Bereich“ ohne deutsche Reste (${all.size})`);
    await js("(() => { const o = __fw.S.project.ops[0]; o.thrMethod = 'axial'; o.thrSel = 'end'; __fw.S.tab = 'rot'; __fw.api.selectNode({ kind: 'op', id: o.id }); })()"); await wait(500);
    await check("[...document.querySelectorAll('#props .fld label')].some(l => l.textContent === 'Thread type') && /Thread 4-axis/.test(document.querySelector('#tb-rotgewinde').textContent)", 'Englisch: „Thread type“, Knopf „Thread 4-axis“');
    await shot('rotgewinde-3-englisch');
    await js("(async () => { const s = (await window.fw.storeGet('einstellungen')) || {}; s.lang = 'de'; await window.fw.storeSet('einstellungen', s); })()");
  } catch (e) { console.log('FEHLER Ablauf:', e.message); fails++; }
  console.log(fails ? `${fails} FEHLER` : '4-Achs Gewinde (Oberfläche): alles bestanden.');
  app.exit(fails ? 1 : 0);
};
