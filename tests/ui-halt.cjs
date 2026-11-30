// Modifikationen M1, M2 … (nur zum Fräsen): ebene Fläche anklicken → bis zum Rohteilrand verlängert (türkis), Länge je
// Fläche, Öffnungen füllen, M2 baut auf M1 auf. Jede Bearbeitung wählt ihren Körper (Original / M1 / M2): mit M1 bleibt
// vor dem Teil ein Steg, mit dem Original wird dort gefräst. Ändern von M2 lässt Bahnen mit M1 gültig. Prüfung ohne
// Verletzung, Speichern/Laden, Rückgängig, alter Haltekörper wird M1, Seite 2 dreht mit.
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const idle = async (max = 240000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob && !!__fw.S.gridInfo')) return; await wait(250); } throw new Error('Zeitüberschreitung'); };
  const shot = async (name) => { await wait(300); fs.writeFileSync(path.join(OUT, name + '.png'), (await wc.capturePage()).toPNG()); console.log('Bild', name); };
  let fails = 0;
  const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
  // Gruppe der Dreiecke, deren Ecken alle die Bedingung erfüllen (Weltkoordinaten); Punkt = Mitte eines solchen Dreiecks
  const face = (cond) => js(`(() => { const m = __fw.S.project.model, P = m.pos, G = m.groups, mb = (() => { let a = [1e9,1e9,1e9], c = [-1e9,-1e9,-1e9]; for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { a[k] = Math.min(a[k], P[i+k]); c[k] = Math.max(c[k], P[i+k]); } return { min: a, max: c }; })();
    const f = (x, y, z) => ${cond};
    for (let t = 0; t < G.length; t++) { const o = t * 9; if ([0, 3, 6].every(k => f(P[o + k], P[o + k + 1], P[o + k + 2]))) return { g: G[t], p: [0, 1, 2].map(k => (P[o + k] + P[o + 3 + k] + P[o + 6 + k]) / 3) }; } return null; })()`);
  const click = (f) => js(`__fw.viewer.modeCb.onFace({ group: ${f.g}, point: { x: ${f.p[0]}, y: ${f.p[1]}, z: ${f.p[2]} } })`);
  // Schnittbewegungen vor der Vorderseite des Teils (y < Teil vorne), unterhalb der Oberseite, mitten in X
  const frontCuts = (i) => js(`(() => { const r = __fw.S.results.get(__fw.S.project.ops[${i}].id), m = r.moves, P = __fw.S.project.model.pos; let y0 = 1e9, x0 = 1e9, x1 = -1e9;
    for (let k = 0; k < P.length; k += 3) { y0 = Math.min(y0, P[k + 1]); x0 = Math.min(x0, P[k]); x1 = Math.max(x1, P[k]); }
    let n = 0; for (let o = 0; o < m.length; o += 5) if (m[o] === 1 && m[o + 2] < y0 - 0.2 && m[o + 3] < 9.5 && m[o + 1] > x0 + 6 && m[o + 1] < x1 - 6) n++; return n; })()`);
  const ymin = (id) => js(`(() => { const r = __fw.api.modMesh('${id}'); if (!r) return null; let y = 1e9; for (let i = 1; i < r.pos.length; i += 3) y = Math.min(y, r.pos[i]); return y; })()`);
  const status = () => js("__fw.S.project.ops.map(o => __fw.api.opStatus(o)).join(',')");
  try {
    win.setContentSize(1440, 900); await wait(1500);
    await js('__fw.api.loadHolePlate()'); await wait(1500); await idle();
    await js("(() => { const p = __fw.S.project; p.stock.offY = 8; __fw.api.stockChanged(); })()"); await wait(800); await idle();
    const sb = JSON.parse(await js('JSON.stringify(__fw.api.stockBox())'));
    await js("__fw.api.selectNode({ kind: 'setup' })"); await wait(300);
    ok(await js("!!document.getElementById('mods-grp') && !!document.getElementById('mod-add')"), 'Einrichtung: „Modifikationen“ mit „+ Modifikation“');
    await js("document.getElementById('mod-add').click()"); await wait(400);
    const m1 = await js('__fw.S.project.mods[0].id');
    ok(await js(`__fw.S.project.mods.length === 1 && __fw.S.project.mods[0].name === 'M1' && __fw.S.sel.kind === 'mod' && __fw.S.pickMode === 'hold' && __fw.viewer.mode === 'faces'`), 'M1 angelegt, gewählt, Flächen anklicken aktiv');
    ok(await js("[...document.querySelectorAll('#tree .tnode')].some(n => /M1 · Modifikation/.test(n.textContent))"), 'Baum: Eintrag „M1 · Modifikation“');
    const front = await face('Math.abs(y - mb.min[1]) < 1e-4');
    await click(front); await wait(600);
    let y = await ymin(m1);
    ok(Math.abs(y - sb.ymin) < 0.05 && await js('__fw.viewer.groups.hold.children.length === 2'), `Vorderseite bis zum Rohteilrand (y ${y?.toFixed(2)} = ${sb.ymin}), türkis im Bild`);
    const top = await face('Math.abs(z - 10) < 1e-4 && Math.abs(x - mb.min[0]) < 20');
    await click(top); await wait(400);
    const W = (q) => js(`__fw.api.modelToWorld(${JSON.stringify(q)})`);
    const blind = await W([30, 20, 4]);
    const fillN = () => js(`__fw.api.modMesh('${m1}').faces.reduce((a, f) => a + (f.filled || 0), 0)`);
    await js(`__fw.viewer.modeCb.onFace({ group: -5, point: { x: ${blind[0]}, y: ${blind[1]}, z: ${blind[2]} } })`); await wait(400);
    ok(await fillN() === 1, 'Klick in das Sackloch: Öffnung gefüllt');
    await js(`__fw.viewer.modeCb.onFace({ group: -5, point: { x: ${blind[0] + 0.5}, y: ${blind[1]}, z: ${blind[2]} } })`); await wait(400);
    ok(await fillN() === 0, 'nochmal: wieder offen');
    await js(`(() => { const w = __fw.api.modelToWorld([12, 10, 10]); __fw.viewer.modeCb.onMiss({ origin: { x: w[0], y: w[1], z: w[2] + 50 }, direction: { x: 0, y: 0, z: -1 } }); })()`); await wait(400);
    ok(await fillN() === 1, 'durch die Durchgangsbohrung geklickt: gefüllt');
    await js("document.getElementById('hold-fill').click()"); await wait(400);
    ok(await fillN() === 3, `„Alle Öffnungen füllen“ (${await fillN()})`);
    await click(top); await wait(400);
    ok(await js(`__fw.S.project.mods[0].faces.length === 1`), 'Oberseite nochmal angeklickt: abgewählt');
    await js("document.getElementById('hold-pick').click()"); await wait(300);
    ok(await js("__fw.S.pickMode !== 'hold'"), 'Fertig');
    // Länge je Fläche: 3 mm, dann wieder bis zum Rohteil
    const lenInp = "[...document.querySelectorAll('#props .fld')].find(f => /Fläche 1/.test(f.textContent)).querySelector('input')";
    ok(await js(`/bis Rohteil 8/.test(${lenInp}.placeholder)`), `Länge leer = „bis Rohteil 8“ (${await js(lenInp + '.placeholder')})`);
    await js(`(() => { const i = ${lenInp}; i.value = '3'; i.dispatchEvent(new Event('change')); })()`); await wait(400);
    y = await ymin(m1);
    const py = await js("(() => { const P = __fw.S.project.model.pos; let y = 1e9; for (let k = 1; k < P.length; k += 3) y = Math.min(y, P[k]); return y; })()");
    ok(Math.abs(y - (py - 3)) < 0.05, `Länge 3 mm: endet 3 mm vor dem Teil (y ${y?.toFixed(2)})`);
    await js("[...document.querySelectorAll('#props button')].find(b => b.textContent === '⇥ Rohteil').click()"); await wait(400);
    ok(Math.abs(await ymin(m1) - sb.ymin) < 0.05, '„⇥ Rohteil“: wieder bis zum Rohteilrand');
    await shot('mod1');
    // M2 baut auf M1 auf und bekommt die Oberseite dazu
    await js("document.getElementById('mod-dup').click()"); await wait(400);
    const m2 = await js('__fw.S.project.mods[1].id');
    await click(top); await wait(400);
    await js("document.getElementById('hold-pick').click()"); await wait(300);
    ok(await js(`__fw.S.project.mods[1].name === 'M2' && __fw.S.project.mods[1].base === '${m1}' && __fw.api.modMesh('${m2}').faces.length === 2`), 'M2 baut auf M1 auf: Vorderseite (aus M1) + Oberseite');

    // Bearbeitungen: Op 1 mit M1, Op 2 mit dem Original
    await js(`(() => { const a = __fw.api.addOp('adaptive', { quiet: true }); a.body = '${m1}'; __fw.api.addOp('adaptive', { quiet: true }); __fw.api.computeAll(); })()`); await wait(800); await idle();
    const n0 = await frontCuts(0), n1 = await frontCuts(1);
    ok(n0 === 0 && n1 > 20, `vor dem Teil: mit M1 keine Schnitte (${n0}), mit dem Original wird dort gefräst (${n1})`);
    const id1 = await js('__fw.S.project.ops[0].id');
    await js(`(() => { __fw.S.tab = 'area'; __fw.api.selectNode({ kind: 'op', id: '${id1}' }); })()`); await wait(400);
    const opts = await js("(() => { const f = [...document.querySelectorAll('#props .fld')].find(f => /Rechnen mit/.test(f.textContent)); const s = f && f.querySelector('select'); return s ? [...s.options].map(o => o.textContent).join('|') + ' = ' + s.value : null; })()");
    ok(opts && /Original/.test(opts) && /M1/.test(opts) && /M2/.test(opts) && opts.endsWith(m1), `Reiter Bereich: „Rechnen mit“ Original / M1 / M2 (${opts})`);
    ok(await js('__fw.viewer.groups.hold.children.length === 2'), 'gewählte Bearbeitung zeigt ihren Körper (M1)');
    const chips = await js("[...document.querySelectorAll('.tnode.opnode .tn-body')].map(c => c.textContent + (c.classList.contains('mod') ? '*' : '')).join('|')");
    ok(chips === 'M1*|Orig.', `Liste der Bearbeitungen: Körper markiert (${chips})`);
    // M2 ändern: Bahnen bleiben gültig; M1 ändern: nur Op 1 veraltet
    await js(`__fw.api.selectNode({ kind: 'mod', id: '${m2}' })`); await wait(300);
    await js(`(() => { const f = __fw.S.project.mods[1].faces[0]; f.len = 2; })(); __fw.api.holdToggleAt([0, 0, 0], -99, '${m2}')`); await wait(300);
    ok(await status() === 'fertig,fertig', `M2 geändert: Bahnen mit M1 und Original bleiben gültig (${await status()})`);
    await js(`__fw.api.selectNode({ kind: 'mod', id: '${m1}' })`); await wait(300);
    await js("document.getElementById('hold-fill').click()"); await wait(300);
    ok(/^veraltet,/.test(await status()), `M1 geändert: die Bahn mit M1 ist veraltet (${await status()}; Op 2 rechnet vom Rohteil nach Op 1 weiter)`);
    await js('__fw.api.computeAll()'); await wait(500); await idle();
    await js('__fw.api.verifyAll()'); await wait(500); await idle();
    const v = await js('JSON.stringify({ g: __fw.S.verify?.gouge, gm: __fw.S.verify?.gougeMax })');
    ok(JSON.parse(v).g === 0, `Prüfung: keine Bauteilverletzung, obwohl Op 2 den Steg wegfräst (${v})`);

    // Löschen + Rückgängig, Speichern/Laden
    await js(`__fw.api.selectNode({ kind: 'mod', id: '${m2}' })`); await wait(300);
    await js("document.getElementById('mod-del').click()"); await wait(400);
    ok(await js(`__fw.S.project.mods.length === 1 && __fw.S.sel.kind === 'setup'`), 'M2 gelöscht');
    await js('__fw.api.undo()'); await wait(800);
    ok(await js(`__fw.S.project.mods.length === 2 && __fw.S.project.mods[1].id === '${m2}'`), 'Rückgängig: M2 wieder da');
    const file = path.join(OUT, 'mod-test.fwk');
    await js(`__fw.S.project.file = ${JSON.stringify(file)}; __fw.api.saveProject(false)`); await wait(1500);
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    ok(saved.mods?.length === 2 && saved.ops[0].body === m1 && !saved.ops[1].body, 'im Projekt gespeichert (Modifikationen, Körper je Bearbeitung)');
    await js(`window.fw.openPath(${JSON.stringify(file)}).then(f => __fw.api.openFile(f))`); await wait(2500); await idle();
    ok(await js(`__fw.S.project.mods.length === 2 && __fw.S.project.ops[0].body === '${m1}' && __fw.S.project.ops.every(o => __fw.api.opStatus(o) === 'fertig')`), `geladen: M1, M2 da, Bahnen gültig (${await status()})`);
    // alter Haltekörper (Projekt von vorher) wird M1
    const old = JSON.parse(JSON.stringify(saved)); delete old.mods; old.hold = { on: true, items: [{ g: front.g, fill: [] }] };
    for (const o of old.ops) delete o.body; old.ops[1].ignoreHold = true;
    const file2 = path.join(OUT, 'mod-alt.fwk'); fs.writeFileSync(file2, JSON.stringify(old));
    await js(`window.fw.openPath(${JSON.stringify(file2)}).then(f => __fw.api.openFile(f))`); await wait(2500); await idle();
    ok(await js(`(() => { const p = __fw.S.project, m = p.mods?.[0]; return p.mods.length === 1 && m.name === 'M1' && m.faces[0].g === ${front.g} && p.ops[0].body === m.id && !p.ops[1].body && !('ignoreHold' in p.ops[1]) && !p.hold; })()`), 'altes Projekt: Haltekörper → M1, Bearbeitungen zugeordnet (ignorieren → Original)');
    // Seite 2: die Modifikation dreht mit dem Teil
    await js('__fw.api.createSide2()'); await wait(1500); await idle();
    const s2 = await js(`(() => { const m = __fw.S.project.mods[0], r = __fw.api.modMesh(m.id); const P = __fw.S.project.model.pos; let y1 = -1e9; for (let k = 1; k < P.length; k += 3) y1 = Math.max(y1, P[k]); let ry = -1e9; for (let i = 1; i < r.pos.length; i += 3) ry = Math.max(ry, r.pos[i]); return JSON.stringify({ side: __fw.S.project.side, ok: r.faces[0].ok, ry, y1, sb: __fw.api.stockBox().ymax }); })()`);
    const s2o = JSON.parse(s2);
    ok(s2o.side === 1 && s2o.ok && s2o.ry > s2o.y1 + 1, `Seite 2 (um X gewendet): M1 dreht mit, die Vorderseite liegt jetzt hinten (${s2})`);
    await js('__fw.api.switchSide(0)'); await wait(1500); await idle();
    await js(`__fw.api.selectNode({ kind: 'mod', id: __fw.S.project.mods[0].id })`); await wait(300);
    await js("__fw.viewer.setView([0.8, -1, 0.7])"); await wait(300);
    await shot('mod2');
    console.log(fails ? `${fails} FEHLER` : 'Modifikationen: bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
