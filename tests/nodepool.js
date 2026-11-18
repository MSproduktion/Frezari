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
