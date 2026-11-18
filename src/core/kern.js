// Rechenkern in Rust (Quelle kern/, übersetzt nach src/core/kern.wasm – eine Datei für Linux, Windows und Mac).
// Rechnet dieselben Formeln wie die JavaScript-Fassung, nur schneller. Fehlt die Datei oder ist der Kern abgeschaltet
// (FW_NOKERN), rechnet Frezari wie bisher in JavaScript.
let K = null;
const off = globalThis.FW_NOKERN || (typeof process !== 'undefined' && process.env?.FW_NOKERN);
if (!off) {
  try {
    const url = new URL('./kern.wasm', import.meta.url);
    const bytes = url.protocol === 'file:' ? (await import('node:fs')).readFileSync(url) : await (await fetch(url)).arrayBuffer();
    K = (await WebAssembly.instantiate(bytes, {})).instance.exports;
  } catch { K = null; }
}
export const kern = K;

// Zahlen in den Speicher des Kerns kopieren; liefert den Zeiger (danach mit kernFree freigeben)
export function kernF64(a) {
  const p = K.mem_alloc(a.length * 8);
  new Float64Array(K.memory.buffer, p, a.length).set(a);
  return p;
}
export function kernFree(p, n) { K.mem_free(p, n * 8); }

// Dreiecksnetz einmal je Netz in den Kern (mehrere Werkzeuge teilen es); wird freigegeben, wenn das Netz wegfällt
const meshes = new WeakMap();
const freeMesh = K && typeof FinalizationRegistry !== 'undefined' ? new FinalizationRegistry((h) => K.mesh_free(h)) : null;
export function kernMesh(pos) {
  let h = meshes.get(pos);
  if (h === undefined) {
    const n = Math.floor(pos.length / 9) * 9, p = kernF64(n === pos.length ? pos : pos.subarray ? pos.subarray(0, n) : pos.slice(0, n));
    h = K.mesh_new(p, n);
    kernFree(p, n);
    meshes.set(pos, h);
    freeMesh?.register(pos, h);
  }
  return h;
}
export const freeQuery = K && typeof FinalizationRegistry !== 'undefined' ? new FinalizationRegistry((h) => K.mq_free(h)) : null;
