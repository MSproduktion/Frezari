// 4-Achs in der Oberfläche (Impeller): Einrichtung umschalten, Drehachse/Rundmaterial, die 4-Achs-Operationen (Adaptiv,
// 3+1, Umfang, Flanken, Abstechen) anlegen und rechnen, Prüfung (Modell, Eilgang, Schaft/Mutter, Futter), Simulation mit kreisendem Werkzeug,
// NC mit A-Achse (zurückgelesen = Bahnen), Speichern und Laden mit Bahnen. Grobere Bahnabstände für die Testdauer.
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const shot = async (name) => { await wait(400); const img = await wc.capturePage(); fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG()); console.log('Bild', name); };
  const idle = async (max = 1800000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob && !!__fw.S.gridInfo')) return; await wait(500); } throw new Error('Zeitüberschreitung'); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; return ok; };
  try {
    win.setContentSize(1440, 900); await wait(1200);
    await js('__fw.SETTINGS.guide = false');   // geführte Einstellung (eigener Test ui-guide.cjs) hier aus
    // Kugelfräser Ø2 × 12 (Schaft 3,175) wie beim Nutzer
    await js("__fw.S.library.push(Object.assign(JSON.parse(JSON.stringify(__fw.S.library.find(t => t.type === 'ball'))), { id: 'kugel2', number: 16, diameter: 2, fluteLength: 12, shankDiameter: 3.175, stickout: 18, name: 'Kugelfräser Ø2' }))");
    const b64 = fs.readFileSync(path.join(__dirname, 'data', 'impeller.obj')).toString('base64');
    await js(`(async () => { const s = atob('${b64}'); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); await __fw.api.openFile({ name: 'impeller.obj', data: u.buffer }); })()`);
    await wait(1500); await idle();
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    await check("!!document.querySelector('#mode-4')", 'Einrichtung: Umschalter 3-Achs / 4-Achs');
    await js("document.querySelector('#mode-4').click()"); await wait(1500); await idle();
    await check("__fw.S.project.rotary?.on && __fw.S.project.rotary.axis === 'z' && __fw.S.project.rotary.diameter === 54", `4-Achs: Drehachse Z erkannt, Rundmaterial Ø54 (${await js('JSON.stringify(__fw.S.project.rotary)')})`);
    await check("!!document.querySelector('#rot-grp') && /X0 = rechte Stirnseite/.test(document.querySelector('#rotorigin-grp').textContent)", 'Einrichtung zeigt Drehachse, Rohteil und Nullpunkt');
    await check("Math.abs(__fw.S.rotInfo.xPartR + 0.5) < 1e-6 && Math.abs(__fw.S.rotInfo.r0 - 27) < 1e-9", 'Teil auf der Achse, rechts 0,5 mm Zugabe, r0 = 27');
    await check("[...document.querySelectorAll('#toolbar .tbgroup')].find(g => g.dataset.g === '4-Achs' && !g.hidden) && [...document.querySelectorAll('#toolbar .tbgroup')].find(g => g.dataset.g === 'Schruppen').hidden", 'Werkzeugleiste: 4-Achs sichtbar, 3-Achs-Schruppen ausgeblendet');
    await shot('rot-1-einrichtung');
    // 3-Achs-Operation in 4-Achs: abgelehnt
    await js("__fw.api.addOp('adaptive')"); await wait(200);
    await check('__fw.S.project.ops.length === 0', '3-Achs-Operation wird in der 4-Achs-Einrichtung nicht angelegt');
    // Operationen
    await js("document.querySelector('#tb-rotadapt').click()"); await wait(300);
    await check("!!__fw.viewer.rotRegionObj && /Feine Zustellung/.test(document.querySelector('#props').textContent) && /Schlichtlauf am Modell/.test(document.querySelector('#props').textContent)", 'Adaptiv 4-Achs: Einstellungen und Bereich im Bild');
    await check("(() => { const o = __fw.S.project.ops[0]; return o.type === 'rotAdaptive' && __fw.api.getTool(o.toolId).type === 'flat' && o.stepdown > 3 && o.optimalLoad < 0.5 && o.feed > 600; })()", 'Adaptiv 4-Achs: Schaftfräser, tief und schmal, Vorschub mit Spanausdünnung');
    // Bereich von Hand: Felder erscheinen vorbelegt
    // (seit 15.11.2026 im Reiter „Bereich“: „Bereich festlegen“ statt Schalter „Ganzes Teil“)
    await js("(() => { __fw.S.tab = 'area'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[0].id }); })()"); await wait(300);
    await js("(() => { const s = [...document.querySelectorAll('#props .fld')].find(f => f.querySelector('label')?.textContent === 'Bereich festlegen').querySelector('select'); s.value = 'manual'; s.dispatchEvent(new Event('change')); })()"); await wait(300);
    await check("(() => { const o = __fw.S.project.ops[0]; return o.regionAuto === false && Math.abs(o.xFrom - (__fw.S.rotInfo.xPartL - 0.5)) < 0.06 && o.xTo === 0 && /X von/.test(document.querySelector('#props').textContent); })()", 'Bereich von Hand: X von/bis vorbelegt');
    await js("(() => { const o = __fw.S.project.ops[0]; o.regionAuto = true; o.regSel = 'auto'; o.ver++; __fw.S.tab = 'rot'; __fw.api.selectNode({ kind: 'op', id: o.id }); })()"); await wait(300);
    await js("document.querySelector('#tb-rot3p1').click()"); await wait(300);
    await js("document.querySelector('#tb-umfang').click()"); await wait(300);
    await js("document.querySelector('#tb-umfang').click()"); await wait(300);
    await js("document.querySelector('#tb-flanken').click()"); await wait(300);
    await js("document.querySelector('#tb-abstechen').click()"); await wait(300);
    await check("__fw.S.project.ops.map(o => o.type).join() === 'rotAdaptive,rotRough,rotRadial,rotRadial,rotFlank,rotPart'", 'Alle 4-Achs-Arten angelegt (Adaptiv, 3+1, Umfang zweimal, Flanken, Abstechen)');
    await check("(() => { const [, r, s, f, fl, p] = __fw.S.project.ops, T = (o) => __fw.api.getTool(o.toolId); return T(r).type === 'flat' && T(s).type === 'flat' && s.stockAxial > 0 && T(f).type === 'ball' && f.stockAxial === 0 && T(fl).type === 'ball' && T(p).type === 'flat'; })()", 'Fräser passend: Schruppen/Vorschlichten/Abstechen Schaftfräser, Schlichten Kugel');
    await check("__fw.api.getTool(__fw.S.project.ops[3].toolId).diameter === 2", 'Schlichten: Kugelfräser Ø2 gewählt');
    await check("[...document.querySelectorAll('.tabs .tab')].map(t => t.textContent).join() === 'Werkzeug,4-Achs'", `Abstechen: nur Reiter Werkzeug und 4-Achs (${await js("[...document.querySelectorAll('.tabs .tab')].map(t => t.textContent).join()")})`);
    // Testwerte (grober)
    await js(`(() => { const [, r, s, f, fl, p] = __fw.S.project.ops;
      Object.assign(r, { sides: 4, stepdown: 4 }); Object.assign(s, { stepover: 1.2, angStep: 2 }); Object.assign(f, { stepover: 1, angStep: 2 });
      Object.assign(fl, { stepover: 1.2, pointStep: 0.5 }); for (const o of __fw.S.project.ops) o.ver++; })()`);
    await js('__fw.api.computeAll()'); await wait(1000); await idle();
    const st = await js("JSON.stringify(__fw.S.project.ops.map(o => [o.type, __fw.api.opStatus(o), +(__fw.S.results.get(o.id)?.stats?.timeMin || 0).toFixed(1), (__fw.S.results.get(o.id)?.warnings || []).join(' ').slice(0, 160), String(__fw.S.results.get(o.id)?.error || '').slice(0, 200)]))");
    console.log('  ', st);
    await check("__fw.S.project.ops.every(o => __fw.api.opStatus(o) === 'fertig' && __fw.S.results.get(o.id).A && __fw.S.results.get(o.id).A.length * 5 === __fw.S.results.get(o.id).moves.length)", 'Alle 4-Achs-Operationen berechnet (mit A je Bewegung)');
    await check("__fw.S.results.get(__fw.S.project.ops[1].id).A.some(a => a === 90) && __fw.S.results.get(__fw.S.project.ops[1].id).A.some(a => a === 270)", 'Schruppen 3+1: Seiten bei A 0/90/180/270');
    await check("(() => { const r = __fw.S.results.get(__fw.S.project.ops[0].id); let rot = 0; for (let k = 1; k < r.A.length; k++) if (r.moves[k * 5] !== 0 && r.A[k] !== r.A[k - 1] && r.moves[k * 5 + 1] !== r.moves[k * 5 - 4]) rot++; return rot > 1000; })()", 'Adaptiv 4-Achs: X und A gleichzeitig (abgewickelte Bahnen)');
    await check("__fw.S.results.get(__fw.S.project.ops[1].id).stats.timeMin < 60", `3+1 nach Adaptiv: nur noch Rest (${await js("__fw.S.results.get(__fw.S.project.ops[1].id).stats.timeMin.toFixed(1)")} min)`);
    await check("__fw.S.project.ops.every(o => __fw.viewer.pathObjs.has(o.id))", 'Bahnen im Bild (Teilrahmen)');
    await js("__fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[4].id })"); await wait(400);
    await js("[...document.querySelectorAll('#props .tab')].find(t => t.textContent === '4-Achs')?.click(); 0"); await wait(300);
    await check("__fw.S.results.get(__fw.S.project.ops[4].id).info.pre === undefined && /Ausgangszustand/.test(document.querySelector('#props')?.textContent || '') && !/schon geschruppten Teil/.test(document.querySelector('#props')?.textContent || '')", 'Flanken „Ausgangszustand automatisch“: mit Schruppen davor vom Rohteil danach, kein Hinweis');
    await shot('rot-2-bahnen');
    // Prüfung
    await js("__fw.api.selectNode({ kind: 'verify' })"); await wait(300);
    await js('__fw.api.verifyAll()'); await wait(1000); await idle();
    const v = await js("JSON.stringify({ g: __fw.S.verify.gouge, gm: __fw.S.verify.gougeMax, ev: __fw.S.verify.events.map(e => [e.type, e.opName, +e.x.toFixed(2), +e.y.toFixed(2), +e.z.toFixed(2), +(e.a || 0).toFixed(1)]).slice(0, 8), per: __fw.S.verify.perOp.map(p => [p.name, +(p.removed / 1000).toFixed(2)]) })");
    console.log('  Prüfung:', v);
    await check('__fw.S.verify.rotary && __fw.S.verify.gouge === 0', 'Prüfung: Modell nicht verletzt');
    await check("!__fw.S.verify.events.some(e => e.type === 'eilgang')", 'Prüfung: kein Eilgang im Material');
    await check("!__fw.S.verify.events.some(e => e.type === 'schaft')", 'Prüfung: Schaft/Spannmutter frei');
    await check("!__fw.S.verify.events.some(e => e.type === 'futter')", 'Prüfung: Futter frei');
    await check("__fw.viewer.groups.sim.children.length > 0 && /Keine Verletzung/.test(document.querySelector('#props').textContent)", 'Prüfergebnis im Bild und im Panel');
    await shot('rot-3-pruefung');
    // Simulation: Werkzeug kreist, Rohteil wird nachgeführt
    await js('__fw.sim.start(); __fw.sim.speed = 5000;'); await wait(4000);
    await check("__fw.sim.constructor.name === 'RotSimPlayer' && __fw.sim.time > 0 && __fw.viewer.groups.sim.children.length > 0", 'Simulation 4-Achs läuft (Rohteil-Netz vom Rechner)');
    await check("Math.abs(__fw.viewer.toolObj.rotation.x) >= 0 && __fw.viewer.groups.tool.visible", 'Werkzeug im Bild');
    // ans Ende springen: Rohteil der Simulation = geprüfter Endzustand (Volumen der Netze, Anzeige vergröbert ±3 %)
    await js('__fw.sim.stop(true); __fw.sim.seek(__fw.sim.total)');
    { const t = Date.now(); while (Date.now() - t < 300000 && await js('!!__fw.sim._pending || !!__fw.sim._want')) await wait(300); }
    await wait(800);
    // Volumen eines Netzes aus Abschnitten (zusammen geschlossen bis auf winzige Löcher an der Achse)
    await js(`window.__chVol = (chunks) => { let v = 0; for (const ch of chunks) { if (!ch) continue; const P = ch.pos, I = ch.idx;
        for (let t = 0; t < I.length; t += 3) { const a = 3 * I[t], b = 3 * I[t + 1], c = 3 * I[t + 2];
          v += (P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c])) / 6; } } return v; };
      window.__simChunks = () => (__fw.viewer.rotSimChunks?.meshes || []).map((m) => m && { pos: m.geometry.attributes.position.array, idx: m.geometry.index.array });
      window.__simVol = () => __chVol(__simChunks()); true`);
    // Bezug: Rohteilkarte neu aus der Einrichtung, alle Bahnen abgetragen (Feinkarte wie die Simulation) – deren Volumen
    const vol = JSON.parse(await js(`(async () => {
      const { RadMap, withGaps } = await import('./src/core/rotary.js'), { toolProfile } = await import('./src/core/tools.js');
      const tl = __fw.sim.timeline, inf = __fw.S.rotInfo, m = withGaps(new RadMap(inf.x0, 0, 0.1, 1440, inf.r0), 4);
      for (const sg of tl) if (sg.A.length) m.run(sg.moves, sg.A, toolProfile(sg.tool));
      return JSON.stringify({ sim: window.__simVol(), ver: m.volume(), fine: __fw.viewer.rotSimChunks?.f === __fw.S.verify.stockChunks.f, verVol: __chVol(__fw.S.verify.stockChunks.chunks) }); })()`));
    await check(`${Math.abs(vol.sim - vol.ver) < 0.03 * vol.ver && Math.abs(vol.verVol - vol.ver) < 0.03 * vol.ver}`, `Simulation am Ende = nachgerechneter Endzustand (${(vol.sim / 1000).toFixed(1)} / ${(vol.ver / 1000).toFixed(1)} cm³, Bild der Prüfung ${(vol.verVol / 1000).toFixed(1)} cm³)`);
    await check(`${vol.fine}`, 'Simulation angehalten: gleiches Raster wie das Bild der Prüfung');
    await shot('rot-4-simulation');
    // Durchspulen von Hand (Regler wie slider.oninput): je Haltepunkt muss der Rechner zur Ruhe kommen und genau dort stehen.
    // Früher setzte er bei einem Ziel weit voraus in derselben Operation immer wieder auf deren Anfang zurück (Rohteil verschwand).
    // (window.__simVol: Volumen aller Abschnitte, siehe oben)
    const seekTo = async (v) => {
      await js(`__fw.sim.stop(true); __fw.sim.seek(__fw.sim.total * ${v}); __fw.sim._updBar();`);
      const t = Date.now(); let ok = false, vmax = 0;
      while (Date.now() - t < 30000) { vmax = Math.max(vmax, await js('window.__simVol()')); if (await js('(() => { const s = __fw.sim, r = s._reached; return !s._pending && !s._want && !!r && r[0] === s.seg && r[1] === s.mi; })()')) { ok = true; break; } await wait(100); }
      const s = JSON.parse(await js('JSON.stringify({ seg: __fw.sim.seg, mi: __fw.sim.mi, reached: __fw.sim._reached, vol: window.__simVol() })'));
      s.vmax = vmax; s.sec = (Date.now() - t) / 1000;
      await check(`${ok}`, `Durchspulen auf ${Math.round(v * 100)} %: Rohteil kommt beim Haltepunkt an (Ziel ${s.seg}/${s.mi}, Rechner ${JSON.stringify(s.reached)}, ${((Date.now() - t) / 1000).toFixed(1)} s)`);
      return s;
    };
    const s30 = await seekTo(0.3);
    // genau: Rohteil-Karte aus der Einrichtung, Bahnen bis zum Haltepunkt abgetragen, daraus die Abschnitte gebaut =
    // gezeigte Abschnitte (Punkte bitgenau gleich; die Simulation rechnet in Stücken und auf allen Kernen)
    const dR = JSON.parse(await js(`(async () => {
      const { RadMap, withGaps } = await import('./src/core/rotary.js'), { toolProfile } = await import('./src/core/tools.js');
      const { radColumns, radChunkMesh, chunkCount } = await import('./src/core/radmesh.js');
      const tl = __fw.sim.timeline, inf = __fw.S.rotInfo, m = withGaps(new RadMap(inf.x0, 0, 0.1, 1440, inf.r0), 4);
      for (let s = 0; s <= ${s30.seg} && s < tl.length; s++) { const n = s < ${s30.seg} ? tl[s].A.length : ${s30.mi}; if (n) m.run(tl[s].moves.subarray(0, n * 5), tl[s].A.subarray(0, n), toolProfile(tl[s].tool)); }
      const f = __fw.viewer.rotSimChunks.f, C = radColumns(m, f, f), dr = Math.max(0.05, Math.min(C.dx, C.r0 * C.dth)), shown = __simChunks();
      let diff = 0, n = chunkCount(C), dmax = 0;
      for (let c = 0; c < n; c++) {
        const g = radChunkMesh(C, c, dr), sh = shown[c];
        if (!g.idx.length && !sh) continue;
        if (!sh || sh.pos.length !== g.pos.length) { diff++; continue; }
        let d = 0; for (let k = 0; k < g.pos.length; k++) d = Math.max(d, Math.abs(g.pos[k] - sh.pos[k]));
        if (d > 0) diff++; dmax = Math.max(dmax, d);
      }
      return JSON.stringify({ diff, n, dmax }); })()`));
    await check(`${dR.diff === 0}`, `Durchspulen auf 30 %: gezeigtes Rohteil = nachgerechnetes (${dR.n - dR.diff} von ${dR.n} Abschnitten gleich, größte Abweichung ${dR.dmax.toFixed(4)} mm)`);
    const s72 = await seekTo(0.72), s90 = await seekTo(0.9);
    await check(`${s72.vol <= s30.vol + 1 && s90.vol <= s72.vol + 1 && vol.sim <= s90.vol + 1}`, `Durchspulen: Rohteil nimmt mit der Zeit ab (${[s30.vol, s72.vol, s90.vol, vol.sim].map(x => (x / 1000).toFixed(2)).join(' / ')} cm³)`);
    // vom Ende kurz zurück: Der Rechner beginnt am Haltepunkt davor, im Bild erscheint unterwegs nie mehr Material als am Ziel
    // (früher: Rohteil der ganzen Operation neu ab Anfang, im Bild sah man „von vorn fräsen“, obwohl die Zeitleiste hinten stand)
    await seekTo(1); const s97 = await seekTo(0.97);
    await check(`${s97.vmax <= s97.vol + 1 && s97.sec < 5}`, `Vom Ende auf 97 % zurück: kein altes Rohteil unterwegs (höchstens ${(s97.vmax / 1000).toFixed(2)}, am Ziel ${(s97.vol / 1000).toFixed(2)} cm³, ${s97.sec.toFixed(1)} s)`);
    // Simulation neu starten und gleich weit springen (neue Sitzung, alte Antworten dürfen nicht stören)
    await js('__fw.sim.close(); __fw.sim.start();'); await wait(300);
    const s80 = await seekTo(0.8);
    await check(`${s80.vol <= s72.vol + 1 && s80.vol >= s90.vol - 1}`, `Nach Neustart auf 80 %: Rohteil zwischen 72 % und 90 % (${(s80.vol / 1000).toFixed(2)} cm³)`);
    await js('__fw.sim.close()'); await wait(300);
    // NC
    await js("document.getElementById('tb-nc').click()"); await wait(2500);
    const nc = await js('window.__fw.lastNc || ""');
    await js("document.getElementById('modal').hidden = true");
    fs.writeFileSync(path.join(OUT, 'impeller-4achs.cnc'), nc);
    await check(`${JSON.stringify(/G92\.4 A[\d.]+ R0/.test(nc) && /G53 G0 Z-2\./.test(nc) && /\bA-?\d/.test(nc))}`, 'NC: A positionieren (G53 Z-2, G92.4 … R0) und A in den Bewegungen');
    const cmp = JSON.parse(await js(`(async () => {
      const { parseGcode } = await import('./src/core/gcode.js');
      const { STRIDE, MOVE } = await import('./src/core/toolpath.js');
      const pg = parseGcode(window.__fw.lastNc, { safeZ: 60 });
      // 4-Achs X-Versatz der Maschine (Carvera Air: 0,52 mm vorab, 13.11.2026): im NC steht X + Versatz
      const xo = (window.__fw.lastNc.match(/4-Achs X-Versatz (-?[0-9.,]+) mm/) || [0, '0'])[1].replace(',', '.') * 1;
      const orig = []; for (const o of __fw.S.project.ops) { const r = __fw.S.results.get(o.id); for (let k = 0, i = 0; k < r.moves.length; k += STRIDE, i++) if (r.moves[k] !== MOVE.RAPID) orig.push([r.moves[k + 1] + xo, r.moves[k + 2], r.moves[k + 3], r.A[i]]); }
      let j = 0, n = 0, maxD = 0, maxA = 0, cnt = 0;
      for (let k = 0, i = 0; k < pg.moves.length; k += STRIDE, i++) { if (pg.moves[k] === MOVE.RAPID) continue; cnt++;
        const q = [pg.moves[k + 1], pg.moves[k + 2], pg.moves[k + 3], pg.A[i]];
        while (j < orig.length && Math.hypot(orig[j][0] - q[0], orig[j][1] - q[1], orig[j][2] - q[2]) > 0.002) j++;
        if (j >= orig.length) break;
        maxD = Math.max(maxD, Math.hypot(orig[j][0] - q[0], orig[j][1] - q[1], orig[j][2] - q[2])); maxA = Math.max(maxA, Math.abs(((orig[j][3] - q[3]) % 360 + 540) % 360 - 180)); n++; j++; }
      return JSON.stringify({ err: pg.errors.length, n, cnt, maxD, maxA, xo });
    })()`));
    await check(`${cmp.err === 0 && cmp.n > cmp.cnt * 0.99 && cmp.maxD < 0.002 && cmp.maxA < 0.002}`, `NC zurückgelesen = Bahnen + X-Versatz ${cmp.xo} (${cmp.n}/${cmp.cnt}, ${cmp.maxD.toFixed(4)} mm, ${cmp.maxA.toFixed(4)}°)`);
    await check(`${cmp.xo === 0.52}`, `Carvera Air 4-Achs: X-Versatz 0,52 mm im NC vermerkt (${cmp.xo})`);
    // X-Versatz steht seit 14.11.2026 in der Einrichtung (Drehachse und Rohteil), nicht mehr im NC-Fenster
    await js("document.getElementById('tb-nc').click()"); await wait(1500);
    await check("![...document.querySelectorAll('#modal .fld label')].some(l => /X-Versatz/.test(l.textContent))", 'NC-Fenster: kein Feld X-Versatz mehr');
    await check("/Einrichtung → Werkstück-Nullpunkt/.test(document.querySelector('#modal').textContent)", 'NC-Fenster: Hinweis nennt den neuen Ort');
    await js("document.getElementById('modal').hidden = true");
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(400);
    const xfld = "[...document.querySelectorAll('#rotorigin-grp .fld')].find(x => x.querySelector('label')?.textContent === 'X-Versatz der Maschine')";
    await check(`!!${xfld} && ${xfld}.querySelector('input').value === '0,52'`, 'Einrichtung: Feld „X-Versatz der Maschine“ beim Werkstück-Nullpunkt (0,52)');
    await js(`(() => { const i = ${xfld}.querySelector('input'); i.value = '0,3'; i.dispatchEvent(new Event('change')); })()`); await wait(300);
    await check("__fw.S.project.post.props['carvera-air'].rotXOffset === 0.3", 'Wert landet bei der Maschine im Projekt (0,3)');
    await js("document.getElementById('tb-nc').click()"); await wait(2500);
    await check("/4-Achs X-Versatz 0[.,]3 mm/.test(window.__fw.lastNc)", 'G-Code nutzt den Wert aus der Einrichtung');
    await js("document.getElementById('modal').hidden = true");
    await js(`(() => { const i = ${xfld}.querySelector('input'); i.value = '0,52'; i.dispatchEvent(new Event('change')); })()`); await wait(300);
    await shot('rot-5-xversatz');
    // X0 an der Stirnseite des Teils (seit 14.11.2026): alle X im NC um „Zugabe rechts“ (0,5) größer
    await js("document.getElementById('tb-nc').click()"); await wait(2500);
    await js("document.getElementById('modal').hidden = true");
    const ncStock = await js('window.__fw.lastNc');
    await js("(() => { const f = [...document.querySelectorAll('#rotorigin-grp .fld')].find(x => x.querySelector('label')?.textContent === 'X0 an'); const i = f.querySelector('select'); i.value = 'part'; i.dispatchEvent(new Event('change')); })()"); await wait(300);
    await js("document.getElementById('tb-nc').click()"); await wait(2500);
    await js("document.getElementById('modal').hidden = true");
    const dx = JSON.parse(await js(`(async () => {
      const { parseGcode } = await import('./src/core/gcode.js'); const { STRIDE, MOVE } = await import('./src/core/toolpath.js');
      const a = parseGcode(${JSON.stringify(ncStock)}, { safeZ: 60 }).moves, b = parseGcode(window.__fw.lastNc, { safeZ: 60 }).moves;
      let lo = Infinity, hi = -Infinity; for (let k = 0; k < Math.min(a.length, b.length); k += STRIDE) { if (a[k] === MOVE.RAPID) continue; const d = b[k + 1] - a[k + 1]; lo = Math.min(lo, d); hi = Math.max(hi, d); }
      return JSON.stringify({ lo, hi, n: a.length === b.length, na: a.length, nb: b.length });
    })()`));
    await check(`${dx.n && Math.abs(dx.lo - 0.5) < 0.0015 && Math.abs(dx.hi - 0.5) < 0.0015}`, `X0 am Teil: alle X im NC um 0,5 (Zugabe rechts) größer (${dx.lo.toFixed(4)}…${dx.hi.toFixed(4)}, ${dx.na}/${dx.nb})`);
    await js("(() => { const f = [...document.querySelectorAll('#rotorigin-grp .fld')].find(x => x.querySelector('label')?.textContent === 'X0 an'); const i = f.querySelector('select'); i.value = 'stock'; i.dispatchEvent(new Event('change')); })()"); await wait(300);
    // Speichern / Laden
    const file = path.join(OUT, 'impeller-4achs.fwk');
    await js(`__fw.S.project.file = ${JSON.stringify(file)}; __fw.api.saveProject(false)`); await wait(1500);
    await js(`window.fw.openPath(${JSON.stringify(file)}).then(f => __fw.api.openFile(f))`);
    await wait(2000); await idle();
    await check("__fw.S.project.rotary?.on && __fw.S.project.ops.length === 6 && __fw.S.project.ops.every(o => __fw.api.opStatus(o) === 'fertig' && __fw.S.results.get(o.id).A)", 'Speichern/Laden: 4-Achs-Einrichtung und Bahnen mit A bleiben gültig');
    // zurück auf 3-Achs: 4-Achs-Werkzeugleiste aus, Rohteil wieder Quader
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    await js("document.querySelector('#mode-3').click()"); await wait(1500); await idle();
    await check("!__fw.S.project.rotary.on && !!__fw.api.stockBox() && [...document.querySelectorAll('#toolbar .tbgroup')].find(g => g.dataset.g === '4-Achs').hidden", 'Zurück auf 3-Achs');
    console.log(fails ? `${fails} FEHLER` : '4-Achs-Oberfläche: alles bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
