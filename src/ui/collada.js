// Collada (.dae) lesen – z. B. aus SketchUp (ältere Versionen exportieren nur Collada). Den XML-Aufbau (Bauteile,
// verschachtelte Gruppen, Matrizen) liest der ColladaLoader von three.js; hier nur: alle Dreiecke in Weltlage einsammeln,
// Einheit aus <unit meter="…"> in mm umrechnen (SketchUp: Zoll = 0,0254 m), Hochachse aus <up_axis> auf +Z drehen,
// doppelte Flächen weglassen (SketchUp „Zweiseitige Flächen exportieren“ legt jede Fläche ein zweites Mal verkehrt herum an).
// Texturen werden nie geladen (<library_images> wird vorher entfernt) – Frezari braucht nur die Form.
import { Vector3 } from 'three';

export async function parseDAE(buf) {
  const { ColladaLoader } = await import('three/addons/loaders/ColladaLoader.js');
  let txt = typeof buf === 'string' ? buf : new TextDecoder().decode(new Uint8Array(buf));
  if (!/<COLLADA\b/i.test(txt)) throw new Error('Keine Collada-Datei (DAE).');
  const up = ((/<up_axis>\s*([XYZ])_UP\s*<\/up_axis>/i.exec(txt) || [])[1] || 'Y').toUpperCase();
  txt = txt.replace(/<library_images\b[\s\S]*?<\/library_images>/gi, '');
  let res;
  const warn = console.warn;
  try { console.warn = () => {}; res = new ColladaLoader().parse(txt, ''); }   // Hinweise des Laders (Z-UP, fehlende Bilder) unterdrücken
  catch { res = null; }   // kaputtes XML, fehlende Szene …: eine verständliche Meldung statt der inneren Fehlermeldung
  finally { console.warn = warn; }
  if (!res || !res.scene) throw new Error('Collada-Datei konnte nicht gelesen werden.');
  const scene = res.scene;
  const k = (scene.scale.x || 1) * 1000;   // Meter je Einheit → mm
  scene.rotation.set(0, 0, 0); scene.scale.set(1, 1, 1);   // Umrechnung des Laders (Y-oben, Meter) zurücknehmen
  scene.updateMatrixWorld(true);
  // Hochachse → +Z (rechtshändig): Y_UP: (x, y, z) → (x, −z, y); X_UP: (x, y, z) → (−z, y, x)
  const map = up === 'Z' ? (v) => [v.x, v.y, v.z] : up === 'X' ? (v) => [-v.z, v.y, v.x] : (v) => [v.x, -v.z, v.y];
  const out = [], seen = new Set(), v = new Vector3();
  const r = (x) => Math.round(x * 1000);   // auf 0,001 mm für den Doppel-Vergleich
  let tris = 0, dup = 0;
  scene.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh || !o.geometry?.attributes?.position) return;
    const P = o.geometry.attributes.position, I = o.geometry.index, n = I ? I.count : P.count;
    const flip = o.matrixWorld.determinant() < 0;   // gespiegeltes Bauteil: Umlaufsinn umdrehen, damit außen außen bleibt
    for (let t = 0; t + 2 < n; t += 3) {
      const tri = [];
      for (const j of flip ? [0, 2, 1] : [0, 1, 2]) {
        v.fromBufferAttribute(P, I ? I.getX(t + j) : t + j).applyMatrix4(o.matrixWorld);
        const [x, y, z] = map(v); tri.push(x * k, y * k, z * k);
      }
      tris++;
      if (!tri.every(Number.isFinite)) continue;
      // gleiche drei Ecken (egal in welcher Reihenfolge und Richtung) nur einmal
      const key = [0, 3, 6].map(i => r(tri[i]) + ',' + r(tri[i + 1]) + ',' + r(tri[i + 2])).sort().join(';');
      if (seen.has(key)) { dup++; continue; }
      seen.add(key);
      out.push(...tri);
    }
  });
  if (!out.length) throw new Error('Collada-Datei enthält keine Flächen.');
  return { pos: new Float32Array(out), faceIds: null, info: { unitMm: k, up, tris, dup } };
}
