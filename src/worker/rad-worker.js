// Hilfs-Worker für das verteilte Abfahren der 4-Achs-Rohteilkarte (radpar.js). Läuft als Browser-Worker im Programm
// und als node:worker_threads in den Tests. Erst zuhören, dann laden (wie pool-worker.js).
const web = typeof self !== 'undefined' && typeof self.postMessage === 'function';
const mod = import('../core/radpar.js');
let port = web ? self : null;
let meshMod = null;
const handle = async (m) => {
  if (m && m.cmd === 'mesh') {
    // Bild-Abschnitte der Simulation (radmesh.js) aus Spalten im gemeinsamen Speicher; Antwort mit derselben rid
    try {
      const { radChunkMesh } = await (meshMod ||= import('../core/radmesh.js'));
      const chunks = [], tr = [];
      for (const c of m.list) { const g = radChunkMesh(m.C, c, m.dr); chunks.push({ c, pos: g.pos, nrm: g.nrm, idx: g.idx }); tr.push(g.pos.buffer, g.nrm.buffer, g.idx.buffer); }
      port.postMessage({ rid: m.rid, chunks }, tr);
    } catch (err) { port.postMessage({ rid: m.rid, error: String(err && err.stack || err) }); }
    return;
  }
  if (!m || m.cmd !== 'rad') return;
  try { (await mod).radWorkerJob(m); } catch (err) { port.postMessage({ error: String(err && err.stack || err) }); }
};
if (web) self.onmessage = (e) => handle(e.data);
else { port = (await import('node:worker_threads')).parentPort; port.on('message', handle); }
