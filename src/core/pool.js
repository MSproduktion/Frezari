// Rechner-Pool: verteilt unabhängige Teilaufgaben (Ebenen einer Operation) auf mehrere Prozessorkerne.
// spawn() liefert einen Worker mit postMessage/onmessage (Browser-Worker im Programm, node:worker_threads in den Tests).
// Große Daten (Netz, Höhenkarten, Rohteil) gehen je Worker nur einmal hinüber und bleiben dort, solange sie gebraucht
// werden: Beide Seiten führen dieselbe Liste der zuletzt benutzten Teile (KEEP Einträge) und verdrängen gleich.
export const KEEP = 24;
let keySeq = 1;
const keyOf = new WeakMap();

// Liste der zuletzt benutzten Teile: Eintrag nach hinten, älteste vorn verdrängen
export function touch(map, key, value) {
  if (map.has(key)) { const v = map.get(key); map.delete(key); map.set(key, v); return false; }
  map.set(key, value);
  while (map.size > KEEP) map.delete(map.keys().next().value);
  return true;
}

export function makePool(spawn, size) {
  const W = [];
  for (let i = 0; i < size; i++) W.push({ w: null, jobs: new Map(), has: new Map() });
  let seq = 1;
  const worker = (s) => {
    if (s.w) return s.w;
    s.w = spawn();
    s.w.onmessage = (e) => {
      const { id, res, error } = e.data, j = s.jobs.get(id);
      if (!j) return;
      s.jobs.delete(id);
      if (error) j.reject(new Error(error)); else j.resolve(res);
    };
    s.w.onerror = (e) => { const err = new Error('Rechner-Pool: ' + (e?.message || e)); for (const j of s.jobs.values()) j.reject(err); s.jobs.clear(); s.w = null; s.has.clear(); };
    return s.w;
  };
  // parts: { Name: großer Wert (Objekt/Typed Array) } – je Worker nur einmal übertragen
  const prepare = (s, parts) => {
    const refs = [], put = [];
    for (const [name, v] of Object.entries(parts || {})) {
      if (v === null || v === undefined || typeof v !== 'object') { refs.push([name, null, v]); continue; }
      let k = keyOf.get(v);
      if (!k) { k = keySeq++; keyOf.set(v, k); }
      refs.push([name, k]);
      if (touch(s.has, k, 1)) put.push([k, v]);
    }
    return { refs, put };
  };
  return {
    size,
    // tasks der Reihe nach verteilen (freier Worker nimmt die nächste); Ergebnisse in der Reihenfolge der tasks
    map(kind, parts, params, tasks, onDone) {
      const results = new Array(tasks.length);
      if (!tasks.length) return Promise.resolve(results);
      let next = 0, done = 0, failed = false;
      return new Promise((resolve, reject) => {
        const feed = (s) => {
          if (failed || next >= tasks.length) return;
          const i = next++, id = seq++, { refs, put } = prepare(s, parts);
          s.jobs.set(id, {
            resolve: (r) => { results[i] = r; done++; onDone?.(done, tasks.length); if (done === tasks.length) resolve(results); else feed(s); },
            reject: (e) => { failed = true; reject(e); },
          });
          worker(s).postMessage({ id, kind, refs, put, params, task: tasks[i] });
        };
        for (const s of W.slice(0, Math.min(W.length, tasks.length))) feed(s);
      });
    },
    close() { for (const s of W) { s.w?.terminate?.(); s.w = null; s.has.clear(); } },
  };
}

// Anzahl Worker: alle Kerne bis auf einen (für Oberfläche und Steuerung); Einstellung „Rechenkerne“ begrenzt
export function poolSize(want, cores) {
  const c = Math.max(1, cores || 4);
  return want > 0 ? Math.max(1, Math.min(want, 64)) : Math.max(1, Math.min(32, c - 1));
}
