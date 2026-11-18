// STEP/IGES-Import im Hintergrund (klassischer Worker, occt-import-js als WebAssembly)
/* global importScripts, occtimportjs */
importScripts('../../node_modules/occt-import-js/dist/occt-import-js.js');
const base = '../../node_modules/occt-import-js/dist/';
const ready = occtimportjs({ locateFile: (f) => base + f });

onmessage = async (e) => {
  const { data, ext, quality } = e.data;
  try {
    const occt = await ready;
    const params = { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: quality || 0.0005, angularDeflection: 0.25 };
    const buf = new Uint8Array(data);
    const res = (ext === 'igs' || ext === 'iges') ? occt.ReadIgesFile(buf, params) : occt.ReadStepFile(buf, params);
    if (!res.success) throw new Error('Datei konnte nicht gelesen werden.');
    // nur benötigte Teile zurückgeben
    const meshes = res.meshes.map(m => ({ attributes: { position: { array: Float32Array.from(m.attributes.position.array) } }, index: { array: Uint32Array.from(m.index.array) }, brep_faces: m.brep_faces }));
    postMessage({ ok: true, res: { success: true, meshes } });
  } catch (err) {
    postMessage({ ok: false, error: String(err && err.message || err) });
  }
};
