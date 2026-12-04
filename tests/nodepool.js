// Rechner-Pool für die Tests: dieselben Hilfs-Worker wie im Programm, hier als node:worker_threads
import { Worker } from 'node:worker_threads';
import os from 'node:os';
import { makePool, poolSize } from '../src/core/pool.js';

export function nodePool(n = poolSize(0, os.availableParallelism?.() || os.cpus().length)) {
  const url = new URL('../src/worker/pool-worker.js', import.meta.url);
  return makePool(() => {
    const w = new Worker(url);
    const o = { postMessage: (m) => w.postMessage(m), terminate: () => w.terminate() };
    w.on('message', (d) => o.onmessage?.({ data: d }));
    w.on('error', (e) => o.onerror?.(e));
    return o;
  }, n);
}

// Verteiltes Abfahren der 4-Achs-Rohteilkarte (radpar.js) mit node:worker_threads; n = Zahl der Hilfs-Worker
export async function nodeRadPar(n = Math.max(1, (os.availableParallelism?.() || os.cpus().length) - 1)) {
  const { makeRadPar } = await import('../src/core/radpar.js');
  const url = new URL('../src/worker/rad-worker.js', import.meta.url);
  return makeRadPar(() => {
    const w = new Worker(url);
    w.unref();
    const o = { postMessage: (m) => w.postMessage(m), terminate: () => w.terminate() };
    w.on('message', (d) => o.onmessage?.({ data: d }));
    w.on('error', (e) => o.onerror?.(e));
    return o;
  }, n);
}
