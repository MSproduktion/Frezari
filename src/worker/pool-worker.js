// Hilfs-Worker des Rechner-Pools: rechnet Teilaufgaben (Ebenen) einer Operation. Läuft als Browser-Worker im Programm
// und als node:worker_threads in den Tests.
// Erst zuhören, dann laden: Die Rechenmodule warten beim Laden auf den Rechenkern (kern.wasm). Hörte der Worker erst
// danach zu, gingen im Browser die ersten Aufträge verloren.
import { touch } from '../core/pool.js';

const web = typeof self !== 'undefined' && typeof self.postMessage === 'function';
const tasks = import('../core/pooltasks.js');
const parts = new Map();
let port = web ? self : null;

const handle = async (m) => {
  const { id, kind, refs, put, params, task } = m;
  try {
    const pm = new Map(put || []), env = Object.assign({}, params);
    for (const [name, key, val] of refs || []) {
      if (key === null) { env[name] = val; continue; }
      if (!parts.has(key) && !pm.has(key)) throw new Error('Rechner-Pool: Daten fehlen (' + name + ')');
      touch(parts, key, pm.get(key));
      env[name] = parts.get(key);
    }
    const { runTask } = await tasks;
    port.postMessage({ id, res: await runTask(kind, env, task) });
  } catch (err) {
    port.postMessage({ id, error: String(err && err.stack || err) });
  }
};
if (web) self.onmessage = (e) => handle(e.data);
else { port = (await import('node:worker_threads')).parentPort; port.on('message', handle); }
