// Oberfläche: Rechenkern (Rust/WebAssembly) im Programm geladen, Rechner-Pool nutzt alle Kerne bis auf einen,
// Wasserlinie und Schlichten laufen parallel, Simulation spult mit dem Kern flüssig durch
const fs = require('node:fs');
const os = require('node:os');
const OUT = process.env.FW_OUT || '/tmp/frezari-ui';
fs.mkdirSync(OUT, { recursive: true });
module.exports = async (win, app) => {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const idle = async (max = 300000) => { max *= +process.env.FW_TEST_SLOW || 1; const t = Date.now(); while (Date.now() - t < max) { if (await js('!__fw.S.computing && !__fw.S.queue.length && !__fw.S.verifyJob && !!__fw.S.gridInfo')) return; await wait(250); } throw new Error('Zeitüberschreitung'); };
  let fails = 0;
  const check = async (cond, msg) => { const ok = await js(cond); console.log((ok ? 'OK    ' : 'FEHLER ') + msg); if (!ok) fails++; };
  try {
    await wait(1200);
    await js('__fw.api.loadDemo()'); await wait(1500); await idle();
    const cores = os.availableParallelism ? os.availableParallelism() : os.cpus().length;
    await check(`!!__fw.S.engine && __fw.S.engine.kern === true`, 'Rechen-Worker: Rust-Kern geladen');
    await check(`__fw.S.engine.cores === ${Math.max(1, Math.min(32, cores - 1))}`, `Rechner-Pool: ${Math.max(1, cores - 1)} von ${cores} Kernen`);
    await check(`import('/src/core/kern.js').then(m => !!m.kern)`, 'Oberfläche (Simulation): Rust-Kern geladen');
    // Wasserlinie: Fortschritt meldet die Kerne
    const msgs = [];
    await js(`window.__msgs = []; (() => { const w = __fw.S.worker, f = w.onmessage; w.onmessage = (e) => { if (e.data.cmd === 'progress') __msgs.push(e.data.text); return f.call(w, e); }; })()`);
    await js("__fw.api.addOp('adaptive')"); await js('__fw.api.computeOp(__fw.S.project.ops.at(-1))'); await idle();
    await js("__fw.api.addOp('waterline')"); await js('__fw.api.computeOp(__fw.S.project.ops.at(-1))'); await idle();
    msgs.push(...await js('__msgs'));
    await check(`__fw.S.project.ops.every(o => __fw.api.opStatus(o) === 'fertig')`, 'Adaptiv und Wasserlinie berechnet');
    const par = msgs.filter(m => /Kerne\)|Ebenen \(parallel\)/.test(m));
    console.log((par.length ? 'OK    ' : 'FEHLER ') + `Ebenen parallel gerechnet (${par.slice(-1)[0] || 'keine Meldung'})`); if (!par.length) fails++;
    // Simulation: ganz durchspulen und zurück – gleiches Rohteil wie von vorn
    const simEnd = async () => { const t = Date.now(); while (Date.now() - t < 120000 * (+process.env.FW_TEST_SLOW || 1)) { if (await js('!__fw.sim._cont && __fw.sim.seg >= __fw.sim.timeline.length')) return; await wait(100); } throw new Error('Zeitüberschreitung Simulation'); };
    await js('__fw.sim.start()'); await wait(800);
    const t0 = Date.now();
    await js('__fw.sim.stop(); __fw.sim.seek(__fw.sim.total)'); await simEnd();
    const tEnd = Date.now() - t0;
    const sd = "Array.from(__fw.sim.Sd).reduce((a, v) => v > -1e5 ? a + v : a, 0)";
    const end1 = await js(sd);
    await js('__fw.sim.seek(0); __fw.sim.snaps = []; __fw.sim.seek(__fw.sim.total)'); await simEnd();
    const end2 = await js(sd);
    console.log((Math.abs(end1 - end2) < 1e-6 * Math.abs(end1) ? 'OK    ' : 'FEHLER ') + `Simulation durchspulen (${tEnd} ms): Ende gleich (${end1.toFixed(0)} / ${end2.toFixed(0)})`);
    if (!(Math.abs(end1 - end2) < 1e-6 * Math.abs(end1))) fails++;
    await js('__fw.sim.close()');
    console.log(fails ? `${fails} FEHLER` : 'Rechenkern-Oberflächentest bestanden.');
  } catch (e) { console.error('Abbruch:', e); fails++; }
  app.exit(fails ? 1 : 0);
};
