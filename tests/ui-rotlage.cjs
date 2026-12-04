// 4-Achs-Einrichtung (seit 14.11.2026): Maßstab, Größe, Lage auf der Drehachse (Achse an Fläche – Bohrung und Planfläche,
// Fläche nach oben bei A0, Drehung, außermittig, Zurücksetzen), Rundmaterial anpassen, Nullpunkt X0 am Rohteil oder Teil.
// Modell: Kolben (STEP, Achse Z der Datei, Bolzenbohrung quer).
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
  const setFld = (label, val, grp = '') => js(`(() => { const f = [...document.querySelectorAll('${grp} .fld')].find(x => x.querySelector('label')?.textContent === ${JSON.stringify(label)}); if (!f) return false; const i = f.querySelector('input,select'); if (i.type === 'checkbox') i.checked = ${JSON.stringify(val)}; else i.value = ${JSON.stringify(val)}; i.dispatchEvent(new Event('change')); return true; })()`);
  const resetup = async () => { await wait(400); await idle(); await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300); };
  try {
    win.setContentSize(1440, 900); await wait(1000);
    const b64 = fs.readFileSync(path.join(__dirname, 'data', 'kolben.step')).toString('base64');
    await js(`(async () => { const s = atob('${b64}'); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); await __fw.api.openFile({ name: 'kolben.step', data: u.buffer }); })()`);
    await wait(3000); await idle();
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    await js("document.querySelector('#mode-4').click()"); await resetup();
    await check("__fw.S.project.rotary?.on && __fw.S.project.rotary.axis === 'z'", '4-Achs: Kolbenachse Z erkannt');
    await check("['#rotpos-grp', '#rot-grp', '#rotorigin-grp'].every(s => document.querySelector(s))", 'Einrichtung: Gruppen Lage auf der Drehachse, Drehachse und Rohteil, Werkstück-Nullpunkt');
    await check("/Größe X×Y×Z \\(Datei\\)/.test(document.querySelector('#props').textContent) && [...document.querySelectorAll('.fld label')].some(l => l.textContent === 'Maßstab (Einheit)')", 'Modell: Größe der Datei und Maßstab');
    await check("!!document.querySelector('#rotorigin-grp') && [...document.querySelectorAll('#rotorigin-grp .fld label')].some(l => l.textContent === 'X-Versatz der Maschine')", 'X-Versatz der Maschine steht beim Nullpunkt');
    // Flächen des Kolbens: Bolzenbohrung (rund, quer zur Achse, kleinster Kreis), Kolbenboden (eben, Normale +Z der Datei, ganz oben)
    const F = JSON.parse(await js(`(async () => {
      const { faceAxis, fitCircle2, axisBasis } = await import('./src/core/rotary.js');
      const m = __fw.S.project.model, P = m.orig, G = m.origGroups, by = new Map();
      for (let t = 0; t < G.length; t++) { if (!by.has(G[t])) by.set(G[t], []); by.get(G[t]).push(t); }
      let bore = null, crown = null;
      for (const [g, ts] of by) {
        const T = new Float32Array(ts.length * 9); ts.forEach((t, i) => { for (let k = 0; k < 9; k++) T[i * 9 + k] = P[t * 9 + k]; });
        const fa = faceAxis(T); if (!fa) continue;
        if (fa.kind === 'round' && Math.abs(fa.dir[2]) < 0.01) {
          const k = Math.abs(fa.dir[0]) > 0.99 ? 'x' : Math.abs(fa.dir[1]) > 0.99 ? 'y' : null; if (!k) continue;
          const [, b1, b2] = axisBasis(k), pts = []; for (let i = 0; i < T.length; i += 3) pts.push([b1[0] * T[i] + b1[1] * T[i + 1] + b1[2] * T[i + 2], b2[0] * T[i] + b2[1] * T[i + 1] + b2[2] * T[i + 2]]);
          const c = fitCircle2(pts); if (c && (!bore || c.r < bore.r)) bore = { g, tri: ts[0], r: c.r, k };
        }
        if (fa.kind === 'plane' && fa.dir[2] > 0.999) { let zt = -Infinity; for (let i = 2; i < T.length; i += 3) zt = Math.max(zt, T[i]); if (!crown || zt > crown.z) crown = { g, tri: ts[0], z: zt }; }
      }
      return JSON.stringify({ bore, crown });
    })()`));
    console.log('  Bolzenbohrung', JSON.stringify(F.bore), 'Kolbenboden', JSON.stringify(F.crown));
    // Achse an Fläche: Bolzenbohrung → ihre Achse wird die Drehachse, Bohrung mittig
    await js("document.querySelector('#rot-axis-pick').click()"); await wait(200);
    await check("__fw.S.pickMode === 'rot-axis' && document.querySelector('#hint').classList.contains('on')", 'Achse an Fläche: Auswahl aktiv, Hinweis sichtbar');
    await js(`__fw.viewer.modeCb.onFace({ group: ${F.bore.g}, tri: ${F.bore.tri} })`); await resetup();
    await check(`__fw.S.project.rotary.axis === '${F.bore.k}' && Array.isArray(__fw.S.project.rotary.center) && Math.abs(__fw.S.project.rotary.centerR - ${F.bore.r}) < 1e-3`, `Bolzenbohrung angeklickt: Drehachse = ${F.bore.k} der Datei, Mitte aus der Bohrung (Ø ${(2 * F.bore.r).toFixed(3)})`);
    const boreR = JSON.parse(await js(`(() => { const P = __fw.viewer.modelPos, G = __fw.S.project.model.origGroups; let lo = Infinity, hi = 0; for (let t = 0; t < G.length; t++) if (G[t] === ${F.bore.g}) for (let k = 0; k < 3; k++) { const r = Math.hypot(P[t * 9 + k * 3 + 1], P[t * 9 + k * 3 + 2]); lo = Math.min(lo, r); hi = Math.max(hi, r); } return JSON.stringify([lo, hi]); })()`));
    await check(`${Math.abs(boreR[0] - F.bore.r) < 0.01 && Math.abs(boreR[1] - F.bore.r) < 0.01}`, `Bohrung liegt genau auf der Drehachse (Radius ${boreR[0].toFixed(4)}–${boreR[1].toFixed(4)})`);
    await check("/Mitte: Achse der angeklickten Fläche/.test(document.querySelector('#rotpos-grp').textContent)", 'Hinweis: Mitte aus der Fläche, mit „Mitte zurücksetzen“');
    // Fläche nach oben (A0): Kolbenboden zeigt danach bei A0 nach oben
    await js("document.querySelector('#rot-up-pick').click()"); await wait(200);
    await js(`__fw.viewer.modeCb.onFace({ group: ${F.crown.g}, tri: ${F.crown.tri} })`); await resetup();
    const up = JSON.parse(await js(`(() => { const P = __fw.viewer.modelPos, G = __fw.S.project.model.origGroups; let n = [0, 0, 0]; for (let t = 0; t < G.length; t++) if (G[t] === ${F.crown.g}) { const o = t * 9, u = [P[o + 3] - P[o], P[o + 4] - P[o + 1], P[o + 5] - P[o + 2]], v = [P[o + 6] - P[o], P[o + 7] - P[o + 1], P[o + 8] - P[o + 2]]; n[0] += u[1] * v[2] - u[2] * v[1]; n[1] += u[2] * v[0] - u[0] * v[2]; n[2] += u[0] * v[1] - u[1] * v[0]; } const l = Math.hypot(...n); return JSON.stringify({ n: n.map(x => x / l), a: __fw.S.project.rotary.angle }); })()`));
    await check(`${up.n[2] > 0.9999}`, `Fläche nach oben (A0): Kolbenboden zeigt nach oben (Normale Z ${up.n[2].toFixed(5)}, Drehung ${up.a}°)`);
    // Drehung um die Achse per Knopf, außermittig
    await js("[...document.querySelectorAll('#rotpos-grp button')].find(b => b.textContent === '⟲ 90°').click()"); await resetup();
    await check(`Math.abs(((__fw.S.project.rotary.angle - ${up.a} - 90) % 360 + 540) % 360 - 180) < 1e-6`, '⟲ 90°: Drehung um 90° weiter');
    await setFld('Außermittig Z', '1,5', '#rotpos-grp'); await resetup();
    await check("__fw.S.project.rotary.offZ === 1.5", 'Außermittig Z 1,5 mm gespeichert');
    const boreC = JSON.parse(await js(`(() => { const P = __fw.viewer.modelPos, G = __fw.S.project.model.origGroups; let y = 0, z = 0, n = 0; for (let t = 0; t < G.length; t++) if (G[t] === ${F.bore.g}) for (let k = 0; k < 3; k++) { y += P[t * 9 + k * 3 + 1]; z += P[t * 9 + k * 3 + 2]; n++; } return JSON.stringify([y / n, z / n]); })()`));
    await check(`${Math.hypot(boreC[0], boreC[1] - 1.5) < 0.05}`, `Bohrungsmitte jetzt 1,5 mm über der Achse (${boreC.map(v => v.toFixed(3)).join(' / ')})`);
    // Teil dicker als Rundmaterial → Knopf nimmt passendes Rundmaterial
    await check("!!document.querySelector('#rot-thick button')", 'Hinweis „dicker als das Rundmaterial“ mit Knopf');
    await shot('rotlage-1-bohrung');
    await js("document.querySelector('#rot-thick button').click()"); await resetup();
    await check("!document.querySelector('#rot-thick') && __fw.S.rotInfo.r0 >= __fw.S.rotInfo.rmax", `Rundmaterial angepasst (Ø ${await js('__fw.S.project.rotary.diameter')})`);
    // Zurücksetzen → Vorschlag Z, mittig, nicht gedreht
    await js("document.querySelector('#rot-place-reset').click()"); await resetup();
    await check("(r => r.axis === 'z' && !r.center && !r.dir && !r.angle && !r.offZ && !r.flip)(__fw.S.project.rotary) && !document.querySelector('#rot-place-reset')", 'Zurücksetzen: Achse Z, mittig, nicht gedreht');
    // Planfläche: Kolbenboden wird rechte Stirnseite (Achse Z, nicht umgedreht); Unterseite (−Z) → umgedreht
    await js("document.querySelector('#rot-axis-pick').click()"); await wait(200);
    await js(`__fw.viewer.modeCb.onFace({ group: ${F.crown.g}, tri: ${F.crown.tri} })`); await resetup();
    const xr = JSON.parse(await js(`(() => { const P = __fw.viewer.modelPos, G = __fw.S.project.model.origGroups; let x = 0, n = 0; for (let t = 0; t < G.length; t++) if (G[t] === ${F.crown.g}) for (let k = 0; k < 3; k++) { x += P[t * 9 + k * 3]; n++; } return JSON.stringify({ x: x / n, xr: __fw.S.rotInfo.xPartR }); })()`));
    await check(`__fw.S.project.rotary.axis === 'z' && !__fw.S.project.rotary.flip && ${Math.abs(xr.x - xr.xr) < 1e-3}`, `Planfläche angeklickt: Kolbenboden ist die rechte Stirnseite (x ${xr.x.toFixed(3)} = Teil-Ende ${xr.xr.toFixed(3)})`);
    // Nullpunkt X0 am Teil
    await setFld('X0 an', 'part', '#rotorigin-grp'); await wait(400);
    await check("__fw.S.project.rotary.x0 === 'part' && /rechte Stirnseite des Teils/.test(document.querySelector('#rotorigin-grp').textContent)", 'X0 an der Stirnseite des Teils: gespeichert, Hinweis nennt den Abstand');
    // Maßstab
    const len0 = await js('__fw.S.rotInfo.xPartR - __fw.S.rotInfo.xPartL');
    await setFld('Maßstab (Einheit)', '10'); await resetup();
    const len1 = await js('__fw.S.rotInfo.xPartR - __fw.S.rotInfo.xPartL');
    await check(`${Math.abs(len1 - 10 * len0) < 0.01}`, `Maßstab cm → mm: Teil ${len0.toFixed(2)} → ${len1.toFixed(2)} mm lang`);
    await setFld('Maßstab (Einheit)', '1'); await resetup();
    await shot('rotlage-2-einrichtung');
    // 4-Achs-Reiter der Operationen: Aufmaß bei Schruppen 3+1, Gleichlauf/Eintauchen/Genauigkeit (erweitert)
    await js("__fw.api.addOp('rotRough'); __fw.api.addOp('rotAdaptive')"); await wait(600);
    const labels = async (i, tab = 'rot') => JSON.parse(await js(`(async () => { __fw.S.advanced = true; __fw.S.tab = '${tab}'; __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[${i}].id }); await new Promise(r => setTimeout(r, 300)); return JSON.stringify([...document.querySelectorAll('#props .fld label')].map(l => l.textContent)); })()`));
    const lr = await labels(0), la = await labels(1);
    await check(`${['Aufmaß seitlich', 'Aufmaß radial', 'Gleichlauf', 'Kleinster Helix-Ø', 'Senkrechtes Eintauchen erlauben', 'Bahngenauigkeit', 'Abheben'].every(k => lr.includes(k))}`, `Schruppen 3+1: Aufmaß seitlich/radial, Gleichlauf, Eintauchen, Genauigkeit, Abheben (${lr.length} Felder)`);
    await check(`${['Aufmaß seitlich (Schruppen)', 'Gleichlauf', 'Kleinster Helix-Ø', 'Senkrechtes Eintauchen erlauben', 'Bahngenauigkeit'].every(k => la.includes(k))}`, `Adaptiv 4-Achs: Gleichlauf, Eintauchen, Genauigkeit (${la.length} Felder)`);
    // Schlichten bei Schruppen 3+1: eigener Reiter „Schlichten“ wie bei Adaptiv (seit 14.11.2026 abends), ein- und
    // ausschaltbar, Felder erst bei „an“; ohne Schlichtfräser/Drehzahl/Ausgangszustand (kennt die 4-Achs-Operation nicht)
    const tabsOf = async (i) => JSON.parse(await js(`(async () => { __fw.api.selectNode({ kind: 'op', id: __fw.S.project.ops[${i}].id }); await new Promise(r => setTimeout(r, 300)); return JSON.stringify([...document.querySelectorAll('#props .tabs .tab')].map(t => t.textContent)); })()`));
    const tr0 = await tabsOf(0), ta0 = await tabsOf(1);
    await check(`${tr0.includes('Schlichten') && !ta0.includes('Schlichten')}`, `Reiter „Schlichten“ bei Schruppen 3+1 (${tr0.join(', ')}), nicht bei Adaptiv 4-Achs (${ta0.join(', ')})`);
    await check(`${!lr.includes('Schlichten') && !lr.includes('Schruppen')}`, 'Reiter 4-Achs: keine Schlicht-Schalter mehr (stehen im Reiter „Schlichten“)');
    const lf0 = await labels(0, 'finish');
    await check(`${lf0.includes('Schruppen') && lf0.includes('Schlichten') && !lf0.includes('Schlichtvorschub')}`, 'Reiter Schlichten: Schalter Schruppen und Schlichten, Schlicht-Felder erst bei „an“');
    await js("(() => { const f = [...document.querySelectorAll('#props .fld')].find(x => x.querySelector('label')?.textContent === 'Schlichten'); const i = f.querySelector('input'); i.checked = true; i.dispatchEvent(new Event('change')); })()"); await wait(400);
    const lf = await labels(0, 'finish');
    await check(`__fw.S.project.ops[0].finish === true && ${['Schlichtvorschub', 'Zustelltiefe Wände', 'Leerdurchgang Wände', 'Bahnabstand Böden', 'Aufmaß nach Schlichten seitlich', 'Genauigkeit', 'Gleichlauf', 'Rundungen und Schrägen auslassen'].every(k => lf.includes(k))}`, 'Schlichten an: Vorschub, Zustelltiefe Wände, Leerdurchgang, Bahnabstand Böden, Aufmaß nach Schlichten, Genauigkeit, Rundungen auslassen');
    await check(`${!['Schlichtfräser', 'Drehzahl', 'Ausgangszustand', 'Bohrungen beim Schlichten ignorieren', 'Rohmaterial am Modell seitlich'].some(k => lf.includes(k))}`, 'Schlichten 3+1: kein Schlichtfräser, keine eigene Drehzahl, kein Ausgangszustand, kein „Bohrungen ignorieren“');
    await check("['Was wird gefräst?', 'Schnittwerte Schlichten', 'Wände', 'Böden', 'Genauigkeit und Aufmaß'].every(n => [...document.querySelectorAll('#props .grp .gt')].some(g => g.textContent.startsWith(n)))", 'Gruppen wie bei Adaptiv: Was wird gefräst?, Schnittwerte Schlichten, Wände, Böden, Genauigkeit und Aufmaß');
    await shot('rotlage-3-schlichten');
    // nur Schlichten (Schruppen aus): Bahn und G-Code behalten die Drehwinkel (A) und die Drehzahl der Operation
    await js("(() => { const f = [...document.querySelectorAll('#props .fld')].find(x => x.querySelector('label')?.textContent === 'Schruppen'); const i = f.querySelector('input'); i.checked = false; i.dispatchEvent(new Event('change')); })()"); await wait(400);
    const lfo = await labels(0, 'finish');
    await check(`__fw.S.project.ops[0].rough === false && ${!lfo.includes('Ausgangszustand') && !lfo.includes('Rohmaterial am Modell seitlich')}`, 'Schruppen aus: kein Ausgangszustand/Rohmaterial am Modell (3+1 schlichtet ab dem Rohteil, wie es ist)');
    // Aufbau wie in der Praxis: Rundmaterial Ø27, erste Operation schruppt eine Seite, eine zweite schlichtet nur
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    await setFld('Rundmaterial Ø', '27', '#rot-grp'); await resetup();
    await js("__fw.api.addOp('rotRough')"); await wait(600);
    await js("(() => { const [a, b, c] = __fw.S.project.ops, side = { sides: 1, angleStart: 90, depthLimit: true, maxDepth: 6.5 }; Object.assign(a, side, { rough: true, finish: false }); b.enabled = false; Object.assign(c, side, { rough: false, finish: true, finishRpm: 5555 }); for (const o of [a, b, c]) __fw.api.bumpOp ? __fw.api.bumpOp(o) : (o.ver = (o.ver || 1) + 1); })()");
    await js('__fw.api.computeAll()'); await wait(1000); await idle();
    console.log('  ', await js("(() => { const o = __fw.S.project.ops[2], r = __fw.S.results.get(o.id); return JSON.stringify({ n: r?.moves?.length / 5, A: r?.A?.length, w: r?.warnings }); })()"));
    await check("(() => { const o = __fw.S.project.ops[2], r = __fw.S.results.get(o.id); return !!r && r.moves.length > 100 && !!r.A && r.A.length === r.moves.length / 5; })()", 'nur Schlichten gerechnet: Bahn mit Drehwinkeln');
    await js("document.getElementById('tb-nc').click()"); await wait(2500);
    const ncF = await js('window.__fw.lastNc || ""');
    await js("document.getElementById('modal').hidden = true");
    fs.writeFileSync(path.join(OUT, 'kolben-nur-schlichten.cnc'), ncF);
    await check(`${JSON.stringify(/\bA90\b/.test(ncF) && !/S5555/.test(ncF) && /G1 /.test(ncF))}`, 'nur Schlichten im G-Code: A-Werte vorhanden, Drehzahl der Operation (nicht die versteckte Schlicht-Drehzahl)');
    await js("__fw.S.advanced = false; __fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    // Englisch: keine deutschen Reste in der 4-Achs-Einrichtung (alle Abschnitte, Hinweise, Knöpfe)
    await js("(async () => { const s = (await window.fw.storeGet('einstellungen')) || {}; s.lang = 'en'; await window.fw.storeSet('einstellungen', s); })()");
    wc.reload(); await wait(3000);
    await js(`(async () => { const s = atob('${b64}'); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); await __fw.api.openFile({ name: 'kolben.step', data: u.buffer }); })()`);
    await wait(3000); await idle();
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    await js("document.querySelector('#mode-4').click()"); await resetup();
    await js("document.querySelector('#rot-axis-pick').click()"); await wait(200);
    await js(`__fw.viewer.modeCb.onFace({ group: ${F.bore.g}, tri: ${F.bore.tri} })`); await resetup();
    await setFld('X0 an', 'part', '#rotorigin-grp'); await wait(300);
    const untr = JSON.parse(await js(`(async () => {
      const EN = (await import('./src/ui/i18n-en.js')).default;
      const words = (t) => t.replace(/\\{\\d\\}/g, ' ').split(/[^A-Za-zÄÖÜäöüß]+/).filter(w => w.length >= 4);
      const en = new Set(Object.values(EN).flatMap(words).map(w => w.toLowerCase()));
      const DW = new Set(Object.keys(EN).flatMap(words).map(w => w.toLowerCase()).filter(w => !en.has(w)));
      const bad = (s) => s && (/[äöüßÄÖÜ„]/.test(s) || s.split(/[^A-Za-zÄÖÜäöüß]+/).some(w => DW.has(w.toLowerCase())));
      const R = new Set(), root = document.querySelector('#props'), hint = document.querySelector('#toasts') || document.body;
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT); let n;
      while ((n = w.nextNode())) { if (n.nodeType === 3) { if (bad(n.nodeValue.trim())) R.add(n.nodeValue.trim()); } else for (const a of ['title', 'placeholder']) { const v = n.getAttribute(a); if (bad(v)) R.add(v); } }
      for (const t of document.querySelectorAll('.toast')) if (bad(t.textContent)) R.add(t.textContent.trim());
      return JSON.stringify([...R]);
    })()`));
    for (const t of untr) console.log('  nicht übersetzt: ' + t);
    await check(`${untr.length === 0}`, `Englisch: 4-Achs-Einrichtung ohne deutsche Reste (${untr.length})`);
    await check("[...document.querySelectorAll('#rotpos-grp .fld label')].some(l => l.textContent === 'Rotation about the rotary axis')", 'Englisch: „Rotation about the rotary axis“');
    await shot('rotlage-3-englisch');
    await js("(async () => { const s = (await window.fw.storeGet('einstellungen')) || {}; s.lang = 'de'; await window.fw.storeSet('einstellungen', s); })()");
    console.log(fails ? `${fails} FEHLER` : '4-Achs-Lage (Oberfläche): alles bestanden.');
  } catch (e) { console.log('FEHLER Abbruch: ' + (e.stack || e.message)); fails++; }
  app.exit(fails ? 1 : 0);
};
