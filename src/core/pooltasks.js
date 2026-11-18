// Teilaufgaben für den Rechner-Pool (pool.js): je Art eine Funktion, die in einem Hilfs-Worker läuft.
import { adaptiveClear } from './adaptive.js';
import { wlLevels } from './ops.js';
import { finishGeo } from './finish.js';

// je Netz ein eigener Zwischenspeicher (Werkzeug gegen Netz wird pro Worker nur einmal aufgebaut)
const mctxs = new WeakMap();
const mctxFor = (mesh) => { let c = mctxs.get(mesh); if (!c) mctxs.set(mesh, c = { meshPos: mesh }); return c; };

export async function runTask(kind, env, task) {
  switch (kind) {
    case 'adaptive': {
      const r = adaptiveClear(Object.assign({}, env, task));
      return { segs: r.segs, warnings: r.warnings, passes: r.passes, remainingCells: r.remainingCells, initialCells: r.initialCells };
    }
    case 'wl': return wlLevels(Object.assign(env, { mctx: mctxFor(env.mesh) }), task.a, task.b);
    case 'fin': return finishGeo(Object.assign(env, { mctx: mctxFor(env.mesh) }), task.a, task.b);
    default: throw new Error('Unbekannte Teilaufgabe: ' + kind);
  }
}
