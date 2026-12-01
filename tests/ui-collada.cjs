// Oberfläche: Collada (.dae) importieren – wie aus SketchUp: Einheit Zoll, Z oben, Bauteile (library_nodes) mit Matrix,
// ein gespiegeltes Bauteil, „zweiseitige Flächen“ (jede Fläche zusätzlich verkehrt herum), Kanten (lines), Textur-Bild.
// Zweite Datei wie aus Blender: Meter, Y oben. Geprüft: Maße in mm, Lage (+Z oben), Umlaufsinn (Volumen positiv und
// richtig), doppelte Flächen weg, kein Laden der Textur, Fehlermeldung bei Unsinn, Rechnen + Prüfen am geladenen Teil.
const fs = require('node:fs');
const path = require('node:path');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });

// Quader (a × b × c) als Collada-Geometrie: 8 Ecken, 12 Dreiecke außen herum (gegen den Uhrzeigersinn von außen)
const BOX_F = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
function geom(id, a, b, c, { back = false, lines = false } = {}) {
  const v = [[0, 0, 0], [a, 0, 0], [a, b, 0], [0, b, 0], [0, 0, c], [a, 0, c], [a, b, c], [0, b, c]];
  const tri = BOX_F.concat(back ? BOX_F.map(([x, y, z]) => [x, z, y]) : []);
  return `<geometry id="${id}"><mesh>
  <source id="${id}-pos"><float_array id="${id}-arr" count="${v.length * 3}">${v.flat().join(' ')}</float_array>
   <technique_common><accessor count="${v.length}" source="#${id}-arr" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>
  <vertices id="${id}-vtx"><input semantic="POSITION" source="#${id}-pos"/></vertices>
  <triangles count="${tri.length}" material="Holz"><input offset="0" semantic="VERTEX" source="#${id}-vtx"/><p>${tri.flat().join(' ')}</p></triangles>
  ${lines ? `<lines count="4" material="Kante"><input offset="0" semantic="VERTEX" source="#${id}-vtx"/><p>0 1 1 2 2 3 3 0</p></lines>` : ''}
 </mesh></geometry>`;
}
const mat = `<library_images><image id="bild"><init_from>textur-gibt-es-nicht.jpg</init_from></image></library_images>
<library_materials><material id="HolzID" name="Holz"><instance_effect url="#holz-fx"/></material></library_materials>
<library_effects><effect id="holz-fx"><profile_COMMON>
 <newparam sid="s"><surface type="2D"><init_from>bild</init_from></surface></newparam>
 <newparam sid="t"><sampler2D><source>s</source></sampler2D></newparam>
 <technique sid="COMMON"><lambert><diffuse><texture texture="t" texcoord="UVSET0"/></diffuse></lambert></technique></profile_COMMON></effect></library_effects>`;
const bind = `<bind_material><technique_common><instance_material symbol="Holz" target="#HolzID"/></technique_common></bind_material>`;
// SketchUp-artig: Zoll, Z oben; Quader 2 × 1 × 0,5 Zoll direkt + Bauteil Würfel 1 Zoll zweimal (verschoben, gespiegelt)
const sketchup = `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
<asset><contributor><authoring_tool>SketchUp 8.0.16846</authoring_tool></contributor><unit meter="0.0254" name="inch"/><up_axis>Z_UP</up_axis></asset>
<library_visual_scenes><visual_scene id="szene"><node name="SketchUp">
 <instance_geometry url="#g1">${bind}</instance_geometry>
 <node id="i1" name="instance_0"><matrix>1 0 0 3 0 1 0 0 0 0 1 0 0 0 0 1</matrix><instance_node url="#bauteil"/></node>
 <node id="i2" name="instance_1"><matrix>-1 0 0 7 0 1 0 0 0 0 1 0 0 0 0 1</matrix><instance_node url="#bauteil"/></node>
</node></visual_scene></library_visual_scenes>
<library_nodes><node id="bauteil" name="Wuerfel"><instance_geometry url="#g2">${bind}</instance_geometry></node></library_nodes>
<library_geometries>${geom('g1', 2, 1, 0.5, { back: true, lines: true })}${geom('g2', 1, 1, 1, { back: true })}</library_geometries>
${mat}
<scene><instance_visual_scene url="#szene"/></scene></COLLADA>`;
// Blender-artig: Meter, Y oben; Quader 0,04 × 0,03 × 0,02 m (Höhe 0,03 m in Y)
const blender = `<?xml version="1.0" encoding="utf-8"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
<asset><unit name="meter" meter="1"/><up_axis>Y_UP</up_axis></asset>
<library_geometries>${geom('b1', 0.04, 0.03, 0.02)}</library_geometries>
<library_visual_scenes><visual_scene id="s"><node id="Cube" name="Cube"><instance_geometry url="#b1"/></node></visual_scene></library_visual_scenes>
<scene><instance_visual_scene url="#s"/></scene></COLLADA>`;

module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const idle = async (max = 300000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob && !!__fw.S.gridInfo')) return; await wait(250); } throw new Error('Zeitüberschreitung'); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; return ok; };
  const ok = (c, msg) => { console.log((c ? 'OK    ' : 'FEHLER ') + msg); if (!c) fails++; };
  // jede Anfrage nach dem Textur-Bild merken (darf nie vorkommen)
  const asked = [];
  wc.session.webRequest.onBeforeRequest((d, cb) => { if (/textur-gibt-es-nicht/.test(d.url)) asked.push(d.url); cb({}); });
  const open = (name, text) => js(`__fw.api.openFile({ name: ${JSON.stringify(name)}, data: new TextEncoder().encode(${JSON.stringify(text)}).buffer })`);
  // Maße und Volumen des eingelesenen Modells (orig = wie aus der Datei, vor dem Aufs-Bett-Legen)
  const geo = () => js(`(() => { const P = __fw.S.project.model.orig; let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], vol = 0;
    for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[i + k]); hi[k] = Math.max(hi[k], P[i + k]); }
    for (let t = 0; t < P.length; t += 9) { const [ax, ay, az, bx, by, bz, cx, cy, cz] = P.slice(t, t + 9);
      vol += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6; }
    return { lo, hi, vol, n: P.length / 9, name: __fw.S.project.model.name }; })()`);
  const near = (a, b, e = 0.01) => Math.abs(a - b) <= e;
  try {
    win.setContentSize(1440, 900); await wait(1200);
    // 1. SketchUp-artig
    await open('Werkstueck.dae', sketchup); await wait(1500);
    let g = await geo();
    ok(g.name === 'Werkstueck.dae', 'SketchUp-Datei (Collada, Zoll) geladen');
    ok(g.n === 36, `doppelte Rückseiten weggelassen: 36 Dreiecke (3 Körper × 12), gefunden ${g.n}`);
    ok(near(g.hi[0] - g.lo[0], 177.8) && near(g.hi[1] - g.lo[1], 25.4) && near(g.hi[2] - g.lo[2], 25.4),
      `Zoll → mm, Bauteile an ihrer Stelle: ${(g.hi[0] - g.lo[0]).toFixed(2)} × ${(g.hi[1] - g.lo[1]).toFixed(2)} × ${(g.hi[2] - g.lo[2]).toFixed(2)} mm (soll 177,80 × 25,40 × 25,40)`);
    ok(near(g.lo[0], 0) && near(g.lo[2], 0), 'Lage wie in SketchUp (Z oben, Ursprung bleibt)');
    ok(near(g.vol, 3 * 16387.064, 1), `Umlaufsinn stimmt, auch beim gespiegelten Bauteil: Volumen ${g.vol.toFixed(0)} mm³ (soll 3 Kubikzoll = 49161)`);
    await check("/Werkstueck\\.dae: 36 Dreiecke/.test(document.body.textContent)", 'Meldung „Werkstueck.dae: 36 Dreiecke geladen“');
    ok(!asked.length, 'Textur-Bild wird nicht geladen (keine Anfrage)');
    // Rechnen und prüfen am geladenen Teil
    await js(`(() => { const p = __fw.S.project; p.stock.offX = 5; p.stock.offY = 5; p.stock.offTop = 1; __fw.api.stockChanged(); __fw.api.addOp('adaptive', { quiet: true }); __fw.api.computeAll(); return true; })()`);
    await wait(800); await idle();
    await check("__fw.S.project.ops.every(o => __fw.api.opStatus(o) === 'fertig')", 'Adaptiv am Collada-Teil berechnet');
    await js('__fw.api.verifyAll()'); await wait(500); await idle();
    await check("__fw.S.verify && __fw.S.verify.gouge === 0", 'Prüfung: keine Bauteilverletzung');
    fs.writeFileSync(path.join(OUT, 'collada-sketchup.png'), (await wc.capturePage()).toPNG());
    // 2. Blender-artig (Meter, Y oben)
    await open('Klotz.dae', blender); await wait(1500);
    g = await geo();
    ok(g.n === 12 && near(g.hi[0] - g.lo[0], 40) && near(g.hi[1] - g.lo[1], 20) && near(g.hi[2] - g.lo[2], 30),
      `Meter → mm, Y oben → Z oben: ${(g.hi[0] - g.lo[0]).toFixed(2)} × ${(g.hi[1] - g.lo[1]).toFixed(2)} × ${(g.hi[2] - g.lo[2]).toFixed(2)} mm (soll 40 × 20 × 30)`);
    ok(near(g.vol, 24000, 0.5), `Umlaufsinn nach dem Drehen: Volumen ${g.vol.toFixed(1)} mm³ (soll 24000)`);
    // 3. Unsinn: verständliche Meldung, altes Modell bleibt
    await open('kaputt.dae', 'das ist keine Collada-Datei'); await wait(800);
    await check("/Import fehlgeschlagen: Keine Collada-Datei/.test(document.body.textContent) && __fw.S.project.model.name === 'Klotz.dae'", 'keine Collada-Datei: Meldung „Import fehlgeschlagen“, Modell bleibt');
    await open('leer.dae', '<?xml version="1.0"?><COLLADA version="1.4.1"><asset><up_axis>Z_UP</up_axis></asset></COLLADA>'); await wait(800);
    await check("/Collada-Datei konnte nicht gelesen werden/.test(document.body.textContent) && __fw.S.project.model.name === 'Klotz.dae'", 'Collada ohne Szene: Meldung „konnte nicht gelesen werden“, Modell bleibt');
    // nur Kanten (Linien), keine Flächen
    const nurKanten = blender.replace(/<triangles[\s\S]*?<\/triangles>/, '<lines count="2"><input offset="0" semantic="VERTEX" source="#b1-vtx"/><p>0 1 1 2</p></lines>');
    await open('kanten.dae', nurKanten); await wait(800);
    await check("/Collada-Datei enthält keine Flächen/.test(document.body.textContent) && __fw.S.project.model.name === 'Klotz.dae'", 'Collada nur mit Kanten: Meldung „enthält keine Flächen“');
    // 4. echtes Teil aus FreeCAD (tests/data/pruefteil-freecad.py): Platte mit Tasche, 4 Bohrungen, Fase.
    //    Dasselbe Teil als STL, als Collada aus FreeCAD (pycollada, Meter) und als SketchUp-artige Collada (Zoll, Bauteil
    //    mit Verschiebung, zweiseitige Flächen) muss gleich groß ankommen und gleich gefräst werden.
    const D = path.join(__dirname, 'data');
    const stl = fs.readFileSync(path.join(D, 'pruefteil.stl'));
    const nT = stl.readUInt32LE(80), tri = [];
    for (let t = 0; t < nT; t++) for (let k = 0; k < 9; k++) tri.push(stl.readFloatLE(84 + t * 50 + 12 + k * 4));
    const inch = tri.map(v => +(v / 25.4).toFixed(7));
    const idx = [...Array(nT * 3).keys()], back = []; for (let t = 0; t < nT; t++) back.push(3 * t, 3 * t + 2, 3 * t + 1);
    const zoll = `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
<asset><contributor><authoring_tool>SketchUp 8.0.16846</authoring_tool></contributor><unit meter="0.0254" name="inch"/><up_axis>Z_UP</up_axis></asset>
<library_visual_scenes><visual_scene id="ID1"><node name="SketchUp"><node id="ID3" name="instance_0"><matrix>1 0 0 1 0 1 0 2 0 0 1 0 0 0 0 1</matrix><instance_node url="#ID4"/></node></node></visual_scene></library_visual_scenes>
<library_nodes><node id="ID4" name="Pruefteil"><instance_geometry url="#ID5"/></node></library_nodes>
<library_geometries><geometry id="ID5"><mesh><source id="ID6"><float_array id="ID7" count="${inch.length}">${inch.join(' ')}</float_array>
<technique_common><accessor count="${nT * 3}" source="#ID7" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>
<vertices id="ID8"><input semantic="POSITION" source="#ID6"/></vertices>
<triangles count="${nT * 2}"><input offset="0" semantic="VERTEX" source="#ID8"/><p>${idx.concat(back).join(' ')}</p></triangles></mesh></geometry></library_geometries>
<scene><instance_visual_scene url="#ID1"/></scene></COLLADA>`;
    fs.writeFileSync(path.join(OUT, 'pruefteil-zoll.dae'), zoll);
    const runPart = async (name, data) => {
      await js(`__fw.api.openFile({ name: ${JSON.stringify(name)}, data: new Uint8Array(${JSON.stringify([...data])}).buffer })`); await wait(1500);
      const gg = await geo();
      await js('__fw.api.computeAll()'); await wait(800); await idle();
      const st = await js(`(() => { const o = __fw.S.project.ops[0], r = __fw.S.results.get(o.id); return { done: __fw.api.opStatus(o) === 'fertig', moves: r?.moves?.length || 0, cut: r?.stats?.length?.cut || 0 }; })()`);
      await js('__fw.api.verifyAll()'); await wait(500); await idle();
      st.gouge = await js('__fw.S.verify ? __fw.S.verify.gouge : -1');
      return Object.assign(gg, st);
    };
    const A = await runPart('pruefteil.stl', stl);
    const B = await runPart('pruefteil-freecad.dae', fs.readFileSync(path.join(D, 'pruefteil-freecad.dae')));
    const C = await runPart('pruefteil-zoll.dae', Buffer.from(zoll));
    const size = (g) => [0, 1, 2].map(k => g.hi[k] - g.lo[k]);
    const sz = (g) => size(g).map(v => v.toFixed(2)).join(' × ');
    console.log(`       STL:            ${A.n} Dreiecke, ${sz(A)} mm, ${A.vol.toFixed(0)} mm³, ${A.moves} Bewegungen, ${A.cut.toFixed(0)} mm Schnitt`);
    console.log(`       FreeCAD-DAE:    ${B.n} Dreiecke, ${sz(B)} mm, ${B.vol.toFixed(0)} mm³, ${B.moves} Bewegungen, ${B.cut.toFixed(0)} mm Schnitt`);
    console.log(`       SketchUp-artig: ${C.n} Dreiecke, ${sz(C)} mm, ${C.vol.toFixed(0)} mm³, ${C.moves} Bewegungen, ${C.cut.toFixed(0)} mm Schnitt`);
    ok(A.done && A.gouge === 0 && A.moves > 100, 'Prüfteil als STL: gerechnet, keine Bauteilverletzung');
    ok(size(B).every((v, k) => near(v, [80, 50, 15][k], 0.01)) && near(B.lo[0], 0) && near(B.lo[2], 0), `FreeCAD-Collada (Meter): ${sz(B)} mm wie konstruiert (80 × 50 × 15), Lage wie in FreeCAD`);
    ok(Math.abs(B.vol / A.vol - 1) < 0.005, `FreeCAD-Collada: Volumen wie STL (${B.vol.toFixed(0)} / ${A.vol.toFixed(0)} mm³)`);
    ok(B.done && B.gouge === 0 && Math.abs(B.cut / A.cut - 1) < 0.05, `FreeCAD-Collada: gerechnet, keine Bauteilverletzung, Schnittlänge wie STL (±5 %: ${B.cut.toFixed(0)} / ${A.cut.toFixed(0)} mm)`);
    ok(C.n === A.n, `SketchUp-artig: zweiseitige Flächen entfernt (${C.n} = ${A.n} Dreiecke)`);
    ok(size(C).every((v, k) => near(v, size(A)[k], 0.005)) && near(C.lo[0] - A.lo[0], 25.4, 0.005) && near(C.lo[1] - A.lo[1], 50.8, 0.005),
      'SketchUp-artig: Zoll → mm genau, Bauteil um 1 × 2 Zoll verschoben');
    ok(Math.abs(C.vol / A.vol - 1) < 1e-4, `SketchUp-artig: Volumen = STL (${C.vol.toFixed(1)} / ${A.vol.toFixed(1)} mm³)`);
    ok(C.done && C.gouge === 0 && Math.abs(C.cut / A.cut - 1) < 0.01, `SketchUp-artig: gleiche Fräsbahn wie STL (Schnitt ${C.cut.toFixed(0)} / ${A.cut.toFixed(0)} mm, Bewegungen ${C.moves} / ${A.moves})`);
    fs.writeFileSync(path.join(OUT, 'collada-pruefteil.png'), (await wc.capturePage()).toPNG());
    // 5. Dateiauswahl und Start-Datei kennen .dae
    const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src/ui/app.js'), 'utf8'), mainSrc = fs.readFileSync(path.join(__dirname, '..', 'electron/main.cjs'), 'utf8');
    ok((appSrc.match(/extensions: \[[^\]]*'dae'/g) || []).length >= 2, 'Dateiauswahl „Öffnen“ und „Modell importieren“ zeigen .dae');
    ok(/\(fwk\|[^)]*dae/.test(mainSrc), 'Datei per Doppelklick / Kommandozeile: .dae wird geöffnet');
    // 6. Englisch
    const en = await js(`(async () => { const m = await import('./src/ui/i18n-en.js'); const d = m.default || Object.values(m)[0];
      return ['Keine Collada-Datei (DAE).', 'Collada-Datei enthält keine Flächen.', 'Collada-Datei konnte nicht gelesen werden.'].every(k => !!d[k]); })()`).catch(() => false);
    ok(en, 'Meldungen auf Englisch vorhanden');
    console.log(fails ? `${fails} FEHLER` : 'Collada-Import: bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
