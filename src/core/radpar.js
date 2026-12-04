// Verteiltes Abfahren der 4-Achs-Rohteilkarte (RadMap) auf alle Prozessorkerne – mit gemeinsamem Speicher.
// Der aufrufende Faden (Rechen-Worker bzw. Node in den Tests) wartet synchron (Atomics.wait) und rechnet selbst mit.
// Aufgaben: Fenster aus RAD_WIN Scheiben; jeder Faden holt sich das nächste freie Fenster (Atomics.add). Jede Zelle
// gehört genau einem Fenster und sieht alle Fräserstellungen in derselben Reihenfolge wie allein – das Ergebnis hängt
// nicht von der Zahl der Kerne ab. Zähler je Faden in eigener Zeile, ganzzahlig summiert.
// spawn(i) liefert einen Worker (postMessage, onmessage, onerror) mit src/worker/rad-worker.js.
import { RAD_WIN, radView, radWindowTask, profFromDesc } from './rotary.js';
import { STRIDE } from './toolpath.js';

const SAB = globalThis.SharedArrayBuffer;
const C_NEXT = 0, C_DONE = 1, C_ERR = 2, C_BEAT = 3;

export function radParAvailable() {
  return typeof SAB === 'function' && typeof Atomics?.wait === 'function' && (globalThis.crossOriginIsolated !== false);
}

export function makeRadPar(spawn, nWorkers) {
  const W = [];
  const views = new Map();   // Ansichten des aufrufenden Fadens je Karte
  let lastErr = '', rid = 0;
  const waiting = new Map();   // Antworten auf ask(): rid → { resolve, reject, i }
  const failAll = (i, msg) => { for (const [k, p] of waiting) if (p.i === i) { waiting.delete(k); p.reject(new Error(msg)); } };
  const worker = (i) => {
    if (!W[i]) {
      const w = spawn(i);
      w.onmessage = (e) => {
        const d = e.data;
        if (d && d.rid != null) { const p = waiting.get(d.rid); if (p) { waiting.delete(d.rid); if (d.error) p.reject(new Error(d.error)); else p.resolve(d); } return; }
        if (d && d.error) lastErr = d.error;
      };
      w.onerror = (e) => { lastErr = String(e?.message || e); W[i] = null; failAll(i, lastErr); };
      W[i] = w;
    }
    return W[i];
  };
  const viewOf = (m) => {
    let v = views.get(m.id);
    if (!v || v.R !== m.R) { v = radView(m); views.set(m.id, v); while (views.size > 8) views.delete(views.keys().next().value); }
    return v;
  };
  const toShared = (a) => {
    if (ArrayBuffer.isView(a) && a.buffer instanceof SAB) return a;
    const C = ArrayBuffer.isView(a) ? a.constructor : Float64Array, c = new C(new SAB(C.BYTES_PER_ELEMENT * a.length)); c.set(a); return c;
  };
  let rowBuf = null;
  const rows = (n) => {
    const need = (nWorkers + 1) * n;
    if (!rowBuf || rowBuf.length < need) rowBuf = new Float64Array(new SAB(8 * Math.max(need, 1024)));
    rowBuf.fill(0, 0, need);
    return rowBuf;
  };
  // Auftrag an alle: Fenster abarbeiten; der aufrufende Faden macht mit (Zeile 0)
  function exec(kind, map, P, rowLen, init) {
    const nTasks = Math.ceil(map.nx / RAD_WIN);
    const ctrl = new Int32Array(new SAB(16));
    const res = rows(rowLen);
    if (init) for (let r = 0; r <= nWorkers; r++) init(res.subarray(r * rowLen, (r + 1) * rowLen));
    const meta = {};
    for (const k of ['id', 'x0', 'dx', 'nx', 'nth', 'dth', 'r0', 'R', 'G0', 'G1', 'cos0', 'sin0', 'maxR', 'dirty', 'nb', 'BM', 'BL', 'minDeep', 'GX', 'K']) meta[k] = map[k];
    const use = Math.min(nWorkers, nTasks - 1);
    lastErr = '';
    for (let i = 0; i < use; i++) worker(i).postMessage({ cmd: 'rad', kind, meta, P, ctrl, res, rowLen, row: i + 1, nTasks });
    const v = viewOf(map), my = res.subarray(0, rowLen);
    const PM = Object.assign({}, P, { prof: profOf(P.prof), tick: () => Atomics.add(ctrl, C_BEAT, 1) });
    let err = null;
    for (;;) {
      const t = Atomics.add(ctrl, C_NEXT, 1);
      if (t >= nTasks) break;
      try { radWindowTask(kind, v, PM, t * RAD_WIN, Math.min(map.nx, (t + 1) * RAD_WIN), my); } catch (e) { err = e; Atomics.store(ctrl, C_ERR, 1); }
      Atomics.add(ctrl, C_DONE, 1);
    }
    // auf die anderen warten; ohne Lebenszeichen (Fenster fertig oder Herzschlag) 120 s lang: Fehler statt Hängen
    let seen = -1, since = Date.now();
    for (;;) {
      const d = Atomics.load(ctrl, C_DONE);
      if (d >= nTasks) break;
      const beat = d * 1e6 + Atomics.load(ctrl, C_BEAT);
      if (beat !== seen) { seen = beat; since = Date.now(); } else if (Date.now() - since > 120000) throw new Error('Rechner-Pool (4-Achs-Rohteil) antwortet nicht.' + (lastErr ? ' ' + lastErr : ''));
      Atomics.wait(ctrl, C_DONE, d, 500);
    }
    if (err) throw err;
    if (Atomics.load(ctrl, C_ERR)) throw new Error('Rechner-Pool (4-Achs-Rohteil): Fehler in einem Rechenfaden.' + (lastErr ? ' ' + lastErr : ''));
    return res;
  }
  return {
    shared: true,
    threads: nWorkers + 1,
    // wie RadMap.run (ohne Schaft/Mutter-Prüfung)
    run(map, moves, A, prof, start) {
      for (let k = 0, o = 0; o < moves.length; o += STRIDE, k++) {
        if (!(Number.isFinite(moves[o + 1]) && Number.isFinite(moves[o + 2]) && Number.isFinite(moves[o + 3]) && Number.isFinite(A[k]))) throw new Error(`Ungültige Zahl in Bewegung ${k}`);
      }
      const P = { moves: toShared(moves), A: toShared(A), start: start ? Array.from(start) : null, prof };
      const res = exec('run', map, P, 4, (r) => { r[3] = Infinity; });
      let deep = 0, maxCut = 0, rapidIn = 0, rapidK = Infinity;
      for (let r = 0; r <= nWorkers; r++) { const o = r * 4; deep += res[o]; if (res[o + 1] > maxCut) maxCut = res[o + 1]; rapidIn += res[o + 2]; if (res[o + 3] < rapidK) rapidK = res[o + 3]; }
      map.deep += deep; if (maxCut > map.maxCut) map.maxCut = maxCut;
      const ev = { rapidIn, rapidAt: null, holder: 0, holderAt: null };
      if (rapidIn) { const o = rapidK * STRIDE; ev.rapidAt = [moves[o + 1], moves[o + 2], moves[o + 3], A[rapidK], rapidK]; }
      return ev;
    },
    // Abtragsvolumen je Zwischenpunkt (limitLoad), ganzzahlig summiert
    ll(map, moves, A, prof, start, nSamples) {
      const P = { moves: toShared(moves), A: toShared(A), start: Array.from(start), prof };
      const res = exec('ll', map, P, nSamples);
      const vol = new Float64Array(nSamples);
      for (let r = 0; r <= nWorkers; r++) { const o = r * nSamples; for (let s = 0; s < nSamples; s++) vol[s] += res[o + s]; }
      return vol;
    },
    // Auftrag mit Antwort (z. B. Bild-Abschnitte bauen, rad-worker.js 'mesh'); ohne Antwort in ms: Fehler
    ask(i, msg, ms = 30000) {
      return new Promise((resolve, reject) => {
        const id = ++rid, t = setTimeout(() => { if (waiting.delete(id)) reject(new Error('Hilfs-Worker antwortet nicht.')); }, ms);
        waiting.set(id, { resolve: (d) => { clearTimeout(t); resolve(d); }, reject: (e) => { clearTimeout(t); reject(e); }, i });
        worker(i).postMessage(Object.assign({}, msg, { rid: id }));
      });
    },
    // Hilfs-Worker gleich starten (laden ihre Module, bevor der erste Auftrag kommt)
    warm() { for (let i = 0; i < nWorkers; i++) worker(i); },
    terminate() { for (let i = 0; i < W.length; i++) { W[i]?.terminate?.(); failAll(i, 'beendet'); } W.length = 0; },
  };
}

// Auftrag im Worker ausführen (rad-worker.js)
const wViews = new Map();
export function radWorkerJob(m) {
  const { kind, meta, P, ctrl, res, rowLen, row, nTasks } = m;
  let v = wViews.get(meta.id);
  if (!v || v.R !== meta.R) {
    // Felder aus der Nachricht (gemeinsamer Speicher); Typed Arrays derselben Karte kommen je Nachricht neu an –
    // die Ansicht wird darum je Kartennummer behalten und ihre Felder aufgefrischt
    v = radView(meta); wViews.set(meta.id, v); while (wViews.size > 8) wViews.delete(wViews.keys().next().value);
  }
  for (const k of ['R', 'G0', 'G1', 'maxR', 'dirty', 'BM', 'BL', 'cos0', 'sin0', 'GX', 'K']) v[k] = meta[k];
  const prof = profOf(P.prof);
  const PP = { moves: P.moves, A: P.A, start: P.start, prof, tick: () => Atomics.add(ctrl, C_BEAT, 1) };
  const my = res.subarray(row * rowLen, (row + 1) * rowLen);
  for (;;) {
    const t = Atomics.add(ctrl, C_NEXT, 1);
    if (t >= nTasks) break;
    try { radWindowTask(kind, v, PP, t * RAD_WIN, Math.min(meta.nx, (t + 1) * RAD_WIN), my); } catch (e) { Atomics.store(ctrl, C_ERR, 1); throw e; } finally { Atomics.add(ctrl, C_DONE, 1); Atomics.add(ctrl, C_BEAT, 1); Atomics.notify(ctrl, C_DONE); }
  }
}
const profOf = (pd) => (pd.isFlat ? { R: pd.R, isFlat: true, p: () => 0 } : profFromDescCached(pd));
const _pc = new Map();
function profFromDescCached(pd) {
  const key = JSON.stringify(pd);
  let p = _pc.get(key);
  if (!p) { p = profFromDesc(pd.R, false, pd.desc); _pc.set(key, p); if (_pc.size > 16) _pc.delete(_pc.keys().next().value); }
  return p;
}
