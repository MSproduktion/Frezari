// Rechen-Worker (Hauptteil, geladen von compute-worker.js): hält Raster und Modell, berechnet Operationen und prüft Ergebnisse.
import { Grid, rasterizeMesh, NEG, diskMax } from '../core/grid.js';
import { computeOperation, LOAD_TYPES } from '../core/ops.js';
import { initialStock, StockSim, roughedStockFor } from '../core/stocksim.js';
import { deriveStock } from '../core/setups.js';
import { toolProfile, flatProf } from '../core/tools.js';
import { MeshQuery, cellEdgeOk } from '../core/finish.js';
import { STRIDE, MOVE } from '../core/toolpath.js';
import { rotSetup, computeRotOp, mapAfter, verifyRot, chainKey, mapBefore } from '../core/rotjob.js';
import { radMapMesh, radMapGrid, setRadPar, withGaps } from '../core/rotary.js';
import { makeRadPar, radParAvailable } from '../core/radpar.js';
import { radColumns, radChunkMesh, changedChunks, chunkCount } from '../core/radmesh.js';
import { chamferAllowance, chamferEdgeList } from '../core/chamfer.js';
import { makePool, poolSize } from '../core/pool.js';
import { kern } from '../core/kern.js';

let setup = null;          // aktive Einrichtung { grid, Hc, Hk, meshPos, stock, modelBox, S0, cache }
const setups = {};         // je Seite (0 = oben, 1 = gewendet); Seite 2 braucht Seite 1 für ihr Ausgangs-Rohteil

function post(msg, transfer) { self.postMessage(msg, transfer || []); }

// Rechner-Pool: Ebenen einer Operation (Adaptiv, Wasserlinie, Schlichten) auf alle Prozessorkerne bis auf einen verteilen
let POOL_SIZE = poolSize(0, self.navigator?.hardwareConcurrency);
let pool = null;
function getPool() {
  if (!pool) pool = makePool(() => new Worker(new URL('./pool-worker.js', import.meta.url), { type: 'module' }), POOL_SIZE);
  return pool;
}
// 4-Achs-Rohteilkarte: Abfahren auf alle Kerne verteilt (gemeinsamer Speicher; ohne ihn der Reihe nach wie bisher)
let radPar = null;
function ensureRadPar() {
  if (radPar && radPar.threads === POOL_SIZE + 1) return;
  radPar?.terminate(); radPar = null; setRadPar(null);
  if (radParAvailable() && POOL_SIZE > 1) { radPar = makeRadPar(() => new Worker(new URL('./rad-worker.js', import.meta.url), { type: 'module' }), POOL_SIZE); radPar.warm(); setRadPar(radPar); }
}
function solveAdaptive(tasks, params, onDone) { return getPool().map('adaptive', {}, params, tasks, onDone); }

function doSetup(m) {
  if (m.dec) globalThis.FW_DEC = m.dec;
  const t0 = Date.now();
  const { pos, stock, modelBox, h, margin } = m;
  const want = poolSize(m.poolSize, self.navigator?.hardwareConcurrency);
  if (want !== POOL_SIZE) { pool?.close(); pool = null; POOL_SIZE = want; }
  const sx0 = stock.type === 'cyl' ? stock.cx - stock.r : stock.xmin, sy0 = stock.type === 'cyl' ? stock.cy - stock.r : stock.ymin;
  const sx1 = stock.type === 'cyl' ? stock.cx + stock.r : stock.xmax, sy1 = stock.type === 'cyl' ? stock.cy + stock.r : stock.ymax;
  const xmin = Math.min(sx0, modelBox.xmin), ymin = Math.min(sy0, modelBox.ymin), xmax = Math.max(sx1, modelBox.xmax), ymax = Math.max(sy1, modelBox.ymax);
  const grid = Grid.around(xmin, ymin, xmax, ymax, h, margin);
  const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
  let S0 = initialStock(grid, stock);
  // pos = Teil + Stützbolzen (für Raster und Kollision); partPos = nur das Teil (Kanten für die Fase)
  const partPos = m.partTris > 0 && m.partTris * 9 < pos.length ? pos.subarray(0, m.partTris * 9) : pos;
  const su = { grid, Hc, Hk, meshPos: pos, partPos, stock, modelBox, S0, machine: m.machine || { rapidFeed: 3000 }, solveAdaptive, get pool() { return POOL_SIZE > 1 ? getPool() : null; }, cache: new Map() };
  // Modifikationen (M1, M2 …): eigene Körper, je Bearbeitung wählbar; Raster dazu erst, wenn eine Bearbeitung sie braucht
  su.bodies = new Map((m.bodies || []).map(b => [b.id, b])); su.bodyCache = new Map();
  // Aufspannung k > 1: Material nach allen vorherigen Aufspannungen in der neuen Lage (genau, jede Lage) – je vorherige
  // ihr Rohteil nach ihren Bahnen und die Abbildung k → j
  // Aufspannung mit Rohteil „wie das 3D-Modell“: Material = Modell-Oberfläche (+ Zugabe ringsum)
  if (m.stockModel != null) S0 = modelStock(grid, Hc, Math.max(0, +m.stockModel || 0), stock);
  if (m.from?.prev?.length) {
    const prev = [];
    for (const pv of m.from.prev) { const sj = setups[pv.side]; if (sj) prev.push({ grid: sj.grid, S: stockAfter(pv.chain, sj), A: pv.A }); }
    S0 = deriveStock(grid, stock, prev);
    su.S0 = S0; su.fromChain = m.from.prev.reduce((a, pv) => a + pv.chain.length, 0);
  }
  setups[m.side || 0] = su;
  if (m.quiet) return;
  setup = su;
  const S0copy = m.from ? su.S0.slice() : null;
  post({ cmd: 'setupDone', id: m.id, grid: grid.toJSON(), ms: Date.now() - t0, S0: S0copy, engine: { kern: !!kern, cores: POOL_SIZE } }, S0copy ? [S0copy.buffer] : []);
}

// Einrichtung mit dem Körper einer Modifikation (Teil + Stützbolzen + verlängerte Flächen): eigenes Raster, eigene
// Zwischenspeicher – frisch gebaut, nicht geerbt (Schneidlinien, Netzabfragen … hängen an der Einrichtung)
function bodySetup(id, su = setup) {
  const b = id && su.bodies?.get(id);
  if (!b) return su;
  let nh = su.bodyCache.get(b.key);
  if (!nh) {
    const pos = new Float32Array(su.meshPos.length + b.pos.length); pos.set(su.meshPos); pos.set(b.pos, su.meshPos.length);
    const r = rasterizeMesh(pos, su.grid);
    nh = { grid: su.grid, Hc: r.center, Hk: r.cons, meshPos: pos, partPos: su.partPos, stock: su.stock, modelBox: su.modelBox, S0: su.S0, machine: su.machine, solveAdaptive, cache: new Map() };
    if (su.fromChain !== undefined) nh.fromChain = su.fromChain;
    Object.defineProperty(nh, 'pool', { get() { return POOL_SIZE > 1 ? getPool() : null; } });
    su.bodyCache.set(b.key, nh);
    if (su.bodyCache.size > 4) su.bodyCache.delete(su.bodyCache.keys().next().value);
  }
  return nh;
}
// neue Körper ohne neue Einrichtung (geänderte Modifikation: nur ihre Bearbeitungen rechnen neu)
function doBodies(m) {
  if (!setup) return;
  setup.bodies = new Map((m.bodies || []).map(b => [b.id, b]));
  const keys = new Set([...setup.bodies.values()].map(b => b.key));
  for (const k of [...setup.bodyCache.keys()]) if (!keys.has(k)) setup.bodyCache.delete(k);
}

function roughedStock(op) { return roughedStockFor(setup.grid, setup.Hc, setup.S0, setup.stock, op.stockRadial, op.stockAxial); }

// Rohteil nach einer Folge von Operationen (mit Zwischenspeicher je Einrichtung)
function modelStock(grid, Hc, allow, stock) {
  const S = new Float32Array(grid.n).fill(NEG), lo = stock?.zmin ?? 0;
  const D = allow > 0 ? diskMax(Hc, grid.nx, grid.ny, allow / grid.h) : Hc;
  for (let k = 0; k < grid.n; k++) if (D[k] > NEG / 2) S[k] = Math.max(lo, D[k] + allow);
  return S;
}
function stockAfter(chain, su = setup) {
  const stockCache = su.cache;
  let key = 'S0';
  let S = su.S0;
  let start = 0;
  // längstes gespeichertes Präfix suchen
  for (let i = chain.length; i > 0; i--) {
    const k = chain.slice(0, i).map(c => c.id + ':' + c.ver).join('|');
    if (stockCache.has(k)) { S = stockCache.get(k); start = i; key = k; break; }
  }
  for (let i = start; i < chain.length; i++) {
    const c = chain[i];
    const S2 = S.slice();
    const sim = new StockSim(su.grid, S2, toolProfile(c.tool));
    if (c.moves.length && c.type !== 'laser') sim.run(c.moves, [c.moves[1], c.moves[2], c.moves[3]]);   // Laser trägt nichts ab
    key = chain.slice(0, i + 1).map(cc => cc.id + ':' + cc.ver).join('|');
    stockCache.set(key, S2);
    S = S2;
  }
  if (stockCache.size > 24) { const first = stockCache.keys().next().value; stockCache.delete(first); }
  return S;
}

async function doCompute(m) {
  if (!setup) throw new Error('Kein Modell/Rohteil eingerichtet.');
  const { op, tool, chain, jobId, finishTool } = m;
  // Rest-/Schlicht-Bearbeitung und „nur Schlichten“ (Schruppen aus) starten vom Rohteil nach den vorherigen Operationen
  const Sin = op.rough === false && op.assumeRoughed ? roughedStock(op) : op.restFromPrevious || op.rough === false || op.type === 'parallel' || op.type === 'pencil' || op.type === 'waterline' ? stockAfter(chain) : setup.S0;
  let lastChunk = 0;
  // gleichmäßige Belastung: gemessen am echten Rohteil vor dieser Operation (nach allen vorherigen, auch wenn die Bahn selbst
  // vom Rohteil ausgeht); „nur Schlichten“ auf geschruppt angenommenem Rohteil: an diesem
  const load = op.loadLimit !== false && LOAD_TYPES.has(op.type) ? { stock: op.rough === false && op.assumeRoughed ? Sin : chain.length ? stockAfter(chain) : setup.S0, material: m.material || 'alu' } : null;
  const res = await computeOperation(bodySetup(op.body), op, tool, Sin, {
    finishTool, load,
    progress: (f, text) => post({ cmd: 'progress', jobId, f, text }),
    chunk: (mv) => {
      const now = Date.now();
      const a = new Float32Array(mv);
      post({ cmd: 'chunk', jobId, moves: a }, [a.buffer]);
      lastChunk = now;
    },
  });
  void lastChunk;
  const moves = res.moves;
  post({ cmd: 'done', jobId, moves, warnings: res.warnings, stats: res.stats, info: { ...res.info, simEvents: (res.info?.simEvents || []).slice(0, 50) }, calcMs: res.calcMs }, [moves.buffer]);
}

// Spannmutter (3-Achs): Sie sitzt eine Ausspannlänge über der Fräserspitze. Steht dort im Umkreis der Mutter Material
// (Rohteil nach dieser Operation, also mindestens das Teil und stehen gebliebene Wände), fährt sie hinein – die
// Ausspannlänge ist zu kurz für die Tiefe. Gemessen entlang aller Bewegungen (Abstand ≤ 1 mm), benachbarte zusammengefasst.
function holderEvents(c, S, g, holderD = 16) {
  const st = +c.tool.stickout || 0, Rh = Math.max(+holderD || 16, +c.tool.shankDiameter || 0) / 2;
  if (!(st > 0) || !c.moves.length) return [];
  const M = diskMax(S, g.nx, g.ny, Rh / g.h + 0.5), mv = c.moves, out = [];
  let px = mv[1], py = mv[2], pz = mv[3];
  for (let o = 0; o < mv.length; o += STRIDE) {
    const t = mv[o], x = mv[o + 1], y = mv[o + 2], z = mv[o + 3];
    if (t === MOVE.DWELL || t === MOVE.SPINDLE) continue;
    const n = Math.max(1, Math.ceil(Math.hypot(x - px, y - py, z - pz) / 1));
    for (let s = 1; s <= n; s++) {
      const u = s / n, qx = px + (x - px) * u, qy = py + (y - py) * u, qz = pz + (z - pz) * u;
      const i = Math.floor((qx - g.x0) / g.h), j = Math.floor((qy - g.y0) / g.h);
      if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) continue;
      const d = M[j * g.nx + i] - (qz + st);
      if (!(d > 0.05)) continue;
      const e = out.length ? out[out.length - 1] : null;
      if (e && Math.hypot(e.x - qx, e.y - qy) < 3) { if (d > e.depth) Object.assign(e, { depth: d, z: qz }); e.count++; continue; }
      if (out.length < 200) out.push({ type: 'halter', x: qx, y: qy, z: qz, depth: d, move: o / STRIDE, count: 1 });
    }
    px = x; py = y; pz = z;
  }
  return out;
}

// Vollständige Prüfung aller Operationen: Simulation, Kollisionen, Abweichung zum Modell
function doVerify(m) {
  const { chain, jobId, displayMax = 700 } = m;
  const g = setup.grid;
  const S = setup.S0.slice();
  const events = [];
  const perOp = [];
  let pos = null;
  // tiefste Schnitthöhe aller Operationen: Restmaterial wird nur bis hier gezählt
  let zFloor = Infinity;
  for (const c of chain) if (c.type !== 'laser' && c.type !== 'engrave') for (let o = 0; o < c.moves.length; o += STRIDE) if (c.moves[o] !== MOVE.RAPID && c.moves[o + 3] < zFloor) zFloor = c.moves[o + 3];
  // Gravieren schneidet gewollt ins Teil: dort gilt der Abtrag nicht als Verletzung
  let engraved = null;
  for (let i = 0; i < chain.length; i++) {
    const c = chain[i];
    post({ cmd: 'progress', jobId, f: i / chain.length, text: `Simuliere ${c.name} …` });
    const sim = new StockSim(g, S, toolProfile(c.tool));
    sim.opIndex = i;
    if (c.type === 'laser') { perOp.push({ name: c.name, adaptive: false, removed: 0, aeMean: 0, aeMax: 0, path: null, restAfter: 0 }); continue; }   // Laser trägt nichts ab
    // nur Schlichten „schon geschruppt“ (ohne Schruppen davor): Material wie bei der Rechnung bis Modell + Aufmaß abnehmen,
    // sonst meldet die Prüfung Eilgänge in Material, das beim Fräsen längst weg ist
    if (c.roughed) { const R = roughedStockFor(g, setup.Hc, setup.S0, setup.stock, c.roughed[0], c.roughed[1]); for (let k = 0; k < g.n; k++) if (R[k] < S[k]) S[k] = R[k]; }
    const before = c.type === 'engrave' ? S.slice() : null;
    if (c.tool && c.moves.length) {
      sim.enableEngagementStats(); sim.enablePathStats();
      pos = sim.run(c.moves, pos || [c.moves[1], c.moves[2], c.moves[3]]);
    }
    if (before) { if (!engraved) engraved = new Uint8Array(g.n); for (let k = 0; k < g.n; k++) if (S[k] < before[k] - 1e-6) engraved[k] = 1; }
    for (const e of sim.events) events.push(Object.assign(e, { opName: c.name }));
    if (c.tool && c.moves.length && c.type !== 'engrave') for (const e of holderEvents(c, S, g, m.holderD)) events.push(Object.assign(e, { opName: c.name, op: i }));
    const E = sim.eng;
    // Restmaterial über dem Bauteil nach dieser Operation (mm³)
    let restAfter = 0;
    for (let k = 0; k < g.n; k++) { if (S[k] <= NEG / 2) continue; const d = S[k] - Math.max(setup.Hc[k], zFloor); if (d > 0.05) restAfter += d * g.h * g.h; }
    perOp.push({ name: c.name, adaptive: !!c.adaptive, removed: sim.removed, aeMean: E && E.n ? E.sum / E.n : 0, aeMax: E ? E.max : 0, path: sim.ps || null, restAfter });
  }
  // Abweichung – gegen das echte Teil (Modifikationen sind nur zum Halten da: dort zählt weder Verletzung noch Rest)
  const Hc = setup.Hc;
  let HcH = Hc;   // was die gewählten Körper (Modifikationen) stehen lassen wollen
  for (const id of new Set(chain.map(c => c.body).filter(Boolean))) {
    const B = bodySetup(id).Hc; if (B === Hc) continue;
    if (HcH === Hc) HcH = Hc.slice();
    for (let k = 0; k < g.n; k++) if (B[k] > HcH[k]) HcH[k] = B[k];
  }
  let gouge = 0, gougeMax = 0, gougeAt = null, rest = 0, restMax = 0, modelCells = 0, restVol = 0;
  const tol = Math.max(0.02, g.h * 0.3) + Math.max(0, ...chain.map(c => +c.under || 0));   // negatives Aufmaß ist gewollt
  // Fasen dürfen das Fasendreieck an ihren Kanten abtragen (gehört nicht zum Modell, ist aber gewollt)
  let AL = null;
  for (const c of chain) if (c.allow?.length) { const A = chamferAllowance(g, Hc, c.allow, toolProfile(c.tool)); if (!AL) AL = A; else for (let k = 0; k < g.n; k++) if (A[k] > AL[k]) AL[k] = A[k]; }
  const dev = new Float32Array(g.n).fill(NaN), S0v = setup.S0;
  // Wände dürfen seitlich um das negative Aufmaß (gewollt kleiner) plus eine halbe Zelle versetzt sein: Gemessen wird
  // senkrecht, an einer Wandzelle sähe ein gewollt um 0,1 mm versetzter Schnitt sonst wie ein tiefer Einschnitt aus.
  // Erlaubt ist ein Stand, den das Modell irgendwo in diesem kleinen Umkreis hat.
  const underR = Math.max(0, ...chain.map(c => +c.under || 0));
  let HcMin = null;
  { const r = (underR + 0.6 * g.h) / g.h; if (r >= 0.5) { const neg = new Float32Array(g.n); for (let k = 0; k < g.n; k++) neg[k] = Hc[k] <= NEG / 2 ? 1e9 : -Hc[k]; HcMin = diskMax(neg, g.nx, g.ny, r); } }
  let outside = 0, ptQ = null;
  for (let k = 0; k < g.n; k++) {
    if (S[k] <= NEG / 2) continue;
    const hm = Hc[k];
    if (hm <= NEG / 2) { dev[k] = NaN; continue; }
    modelCells++;
    // Modell ragt aus dem Rohteil (dort war nie Material): Hinweis; gemessen wird ab dem, was wirklich da war
    const top = S0v[k] > NEG / 2 && S0v[k] < hm ? S0v[k] : hm;
    if (top < hm - tol) outside++;
    let d = S[k] - top;
    if (HcH !== Hc && d > 0 && HcH[k] > hm + 1e-3) d = Math.max(0, S[k] - HcH[k]);   // über dem Teil steht gewollt eine Modifikation
    if (AL && AL[k] > 0 && d < 0) d = Math.min(0, d + AL[k]);
    if (engraved && engraved[k] && d < 0) d = 0;
    if (d < -tol && HcMin && S[k] >= -HcMin[k] - tol) d = -tol;   // Wand seitlich um das Aufmaß versetzt
    // Zellmitte genau auf einer Kante (Wand oder Außenkante entlang der Zellmitte): genau nachmessen statt Verletzung melden
    if (d < -tol) {
      if (!ptQ) ptQ = new MeshQuery(setup.meshPos, flatProf(1e-4));
      if (cellEdgeOk(ptQ, g.cx(k % g.nx), g.cy((k / g.nx) | 0), g.h, S[k], tol)) d = -tol;
    }
    dev[k] = d;
    if (d < -tol) { gouge++; if (-d > gougeMax) { gougeMax = -d; gougeAt = [g.cx(k % g.nx), g.cy((k / g.nx) | 0), hm]; } }
    if (d > 0.05) { rest++; restVol += d * g.h * g.h; if (d > restMax) restMax = d; }
  }
  // Anzeige-Raster (vergröbert)
  const f = Math.max(1, Math.ceil(Math.max(g.nx, g.ny) / displayMax));
  const dnx = Math.ceil(g.nx / f), dny = Math.ceil(g.ny / f);
  const dS = new Float32Array(dnx * dny), dD = new Float32Array(dnx * dny);
  for (let j = 0; j < dny; j++) for (let i = 0; i < dnx; i++) {
    let s = NEG, dmin = Infinity, dmax = -Infinity;
    for (let b = j * f; b < Math.min(g.ny, (j + 1) * f); b++) for (let a = i * f; a < Math.min(g.nx, (i + 1) * f); a++) {
      const k = b * g.nx + a;
      if (S[k] > s) s = S[k];
      const d = dev[k];
      if (!Number.isNaN(d)) { if (d < dmin) dmin = d; if (d > dmax) dmax = d; }
    }
    dS[j * dnx + i] = s;
    dD[j * dnx + i] = dmin < -tol ? dmin : (dmax === -Infinity ? NaN : dmax);
  }
  post({
    cmd: 'verified', jobId,
    result: {
      events, perOp, gouge, gougeMax, gougeAt, rest, restMax, restVol, modelCells, tol, outside,
      display: { nx: dnx, ny: dny, x0: g.x0, y0: g.y0, h: g.h * f, S: dS, D: dD },
    },
  }, [dS.buffer, dD.buffer]);
}

// ---------------------------------------------------------------------------
// 4-Achs (Drehachse A): eigene Einrichtung mit Rohteil-Karte R(x, θ)
let rot = null;   // { env, cache }
function doRotSetup(m) {
  if (m.dec) globalThis.FW_DEC = m.dec;
  const t0 = Date.now();
  if (m.poolSize !== undefined) { const want = poolSize(m.poolSize, self.navigator?.hardwareConcurrency); if (want !== POOL_SIZE) { pool?.close(); pool = null; POOL_SIZE = want; } }
  ensureRadPar();   // vor rotSetup: die Karte entsteht dann im gemeinsamen Speicher
  const env = rotSetup(m.pos, m.rot);
  env.machine = m.machine || { rapidFeed: 3000 }; env.solveAdaptive = solveAdaptive;
  rot = { env, cache: new Map(), id: m.id }; rsim = null; clearTimeout(pfTimer);
  const mesh = radMapMesh(env.map, 4, 4);
  post({ cmd: 'rotSetupDone', id: m.id, ms: Date.now() - t0, info: { xPartL: env.xPartL, xPartR: env.xPartR, x0: env.x0, r0: env.r0, rmax: env.pl.rmax, chuck: env.chuck }, pos: env.pl.pos.slice(), stockMesh: mesh }, [mesh.buffer]);
}
async function doRotCompute(m) {
  if (!rot) throw new Error('4-Achs-Einrichtung fehlt.');
  const { op, tool, chain, jobId } = m;
  const map = mapAfter(rot.env, chain, rot.cache);
  const res = await computeRotOp(rot.env, op, tool, map, { progress: (f, text) => post({ cmd: 'progress', jobId, f, text }) });
  post({ cmd: 'done', jobId, moves: res.moves, A: res.A, warnings: res.warnings, stats: res.stats, info: res.info, calcMs: res.calcMs }, [res.moves.buffer, res.A.buffer]);
}
// Bild des 4-Achs-Rohteils als Abschnitte (radmesh.js): nur Abschnitte, die sich seit dem letzten Bild geändert haben.
// disp: { ver, f, C } – zuletzt gesendeter Stand; have: Stand, den die Anzeige hat (sonst alles neu)
const simDr = (C) => Math.max(0.05, Math.min(C.dx, C.r0 * C.dth));
// xr: X-Bereich, in dem sich die Karte seit disp geändert hat (null: unbekannt, alles prüfen)
// Abschnitte werden auf die Hilfs-Worker des 4-Achs-Pools verteilt (Spalten im gemeinsamen Speicher); ohne Pool hier.
const SABC = globalThis.SharedArrayBuffer;
// Spaltenfelder wiederverwenden (sonst beim Abspielen ~10 neue gemeinsame Speicher je Sekunde)
const colPool = [];
const shMk = (T, n) => { const i = colPool.findIndex((a) => a.constructor === T && a.length === Math.max(1, n)); return i >= 0 ? colPool.splice(i, 1)[0] : new T(new SABC(T.BYTES_PER_ELEMENT * Math.max(1, n))); };
const recycle = (C) => { if (!C) return; for (const a of [C.R, C.GN, C.GA]) if (a && a.buffer instanceof SABC) colPool.push(a); while (colPool.length > 6) colPool.shift(); };
async function meshChunks(map, f, disp, have, xr = null) {
  const reset = !disp || disp.f !== f || have !== disp.ver;
  const C = radColumns(map, f, f, reset ? null : disp.C, reset ? null : xr, radPar ? shMk : undefined), n = chunkCount(C);
  const list = reset ? Array.from({ length: n }, (_, c) => c) : changedChunks(C, disp.C);
  const ver = (disp?.ver || 0) + 1, out = { disp: { ver, f, C } };
  const chunks = await buildChunks(C, list, simDr(C)), tr = [];
  if (disp && disp.C !== C) recycle(disp.C);   // alter Stand wird nicht mehr gebraucht (die Hilfs-Worker sind fertig)
  for (const g of chunks) tr.push(g.pos.buffer, g.nrm.buffer, g.idx.buffer);
  out.msg = { chunks, reset, n, f, ver }; out.tr = tr;
  return out;
}
async function buildChunks(C, list, dr) {
  const one = (c) => { const g = radChunkMesh(C, c, dr); return { c, pos: g.pos, nrm: g.nrm, idx: g.idx }; };
  const P = radPar;
  if (!P || list.length < 3 || !(C.R.buffer instanceof SABC)) return list.map(one);
  // reihum verteilen (benachbarte Abschnitte kosten ähnlich viel); Teil 0 baut dieser Faden selbst
  const k = Math.min(P.threads, list.length), parts = Array.from({ length: k }, () => []);
  list.forEach((c, i) => parts[i % k].push(c));
  const Cm = Object.assign({}, C);
  const asks = parts.slice(1).map((p, i) => P.ask(i, { cmd: 'mesh', C: Cm, list: p, dr }).then((d) => d.chunks, () => p.map(one)));   // Fehler: selbst bauen
  const mine = parts[0].map(one);
  return mine.concat(...(await Promise.all(asks)));
}
async function doRotVerify(m) {
  if (!rot) throw new Error('4-Achs-Einrichtung fehlt.');
  const { chain, jobId } = m;
  const r = verifyRot(rot.env, chain, { progress: (f, text) => post({ cmd: 'progress', jobId, f, text }) });
  // Endzustand im Bild wie die Simulation (bis zu 4 Lücken je Strahl); die Prüfung selbst bleibt unverändert.
  // Hat die Simulation dieselben Bahnen schon bis zum Ende gerechnet, deren Endstand nehmen.
  let disp = null;
  const last = rsim && rsim.rot === rot && rsim.key === simKey(chain) ? rsim.snaps[rsim.snaps.length - 1] : null;
  if (last && last.g >= rsim.total) disp = last.map;
  else {
    post({ cmd: 'progress', jobId, f: 0.99, text: 'Endstand fürs Bild …' });
    disp = withGaps(rot.env.map);
    for (const c of chain) { disp = c.pre != null ? mapBefore(rot.env, disp, c) : disp; if (c.moves.length) disp.run(c.moves, c.A, toolProfile(c.tool)); }
  }
  const mc = await meshChunks(disp, m.f || 2, null, -1);
  post({ cmd: 'verified', jobId, result: { rotary: true, events: r.events, perOp: r.perOp, gouge: r.gouge, gougeMax: r.gougeMax, stockChunks: mc.msg } }, mc.tr);
}
// Rohteil nach den Operationen als Netz (für die Simulation: Stand am Anfang einer Operation)
function doRotStock(m) {
  if (!rot) return;
  const map = mapAfter(rot.env, m.chain, rot.cache);
  const mesh = radMapMesh(map, m.fi || 4, m.fj || 4);
  post({ cmd: 'rotStock', reqId: m.reqId, mesh }, [mesh.buffer]);
}

// Simulation 4-Achs: Bahnen einmal übernehmen, dann auf Anfrage das Rohteil bis (Operation, Bewegung) als Netz liefern.
// Haltepunkte: Das Rohteil wird etwa alle 1/30 der Bewegungen (und am Anfang jeder Operation sowie am Ende) gemerkt – beim
// Abspielen nebenbei, im Leerlauf vorausgerechnet. Ein Sprung (auch zurück oder ans Ende) beginnt am nächsten Haltepunkt davor
// statt am Anfang der Operation; bis zum Ziel wird kein Zwischenstand gezeigt (sonst sah man altes Rohteil und ein Fräsen
// „von vorn“, obwohl die Zeitleiste schon hinten stand).
let rsim = null;
const simKey = (chain) => chain.map(chainKey).join('|');
function doRotSimInit(m) {
  if (!rot) return;
  const key = simKey(m.chain);
  if (rsim && rsim.rot === rot && rsim.key === key) { rsim.chain = m.chain; restoreSnap(rsim, rsim.snaps[0]); rsim.quiet = false; prefetchSoon(); return; }   // gleiche Bahnen: Haltepunkte behalten
  const off = [0]; for (const c of m.chain) off.push(off[off.length - 1] + c.A.length);
  // Anzeige mit bis zu 4 Lücken je Strahl (withGaps): 3+1 von mehreren Seiten schneidet oft zwei Taschen auf einem Strahl
  const map = withGaps(mapBefore(rot.env, rot.env.map.clone(), m.chain[0] || {})), total = off[off.length - 1];
  const K = Math.max(4, Math.min(30, Math.floor(200e6 / (map.R.byteLength * 3 + map.GX.byteLength))));   // höchstens ~200 MB Haltepunkte
  rsim = { rot, key, chain: m.chain, off, total, step: Math.max(2000, Math.ceil(total / K)), seg: 0, mi: 0, map, snaps: [{ g: 0, seg: 0, mi: 0, map: map.clone() }], pf: null, quiet: false };
  prefetchSoon();
}
// Anfang einer Operation, die mit schon geschrupptem Teil rechnet: Rohteil auf Modell + Aufmaß zuschneiden
function enterSeg(s, st) { const c = s.chain[st.seg]; if (c && c.pre != null) st.map = mapBefore(s.rot.env, st.map, c); }
const gOf = (s, seg, mi) => s.off[Math.min(seg, s.chain.length)] + (seg < s.chain.length ? mi : 0);
function restoreSnap(st, sn) { st.map = sn.map.clone(); st.seg = sn.seg; st.mi = sn.mi; st.xr = null; }
// Haltepunkt (g) mit Rohteil-Kopie einsortieren, falls noch keiner da ist
function addSnap(s, st) {
  const g = gOf(s, st.seg, st.mi), sn = s.snaps;
  let i = sn.length; while (i > 0 && sn[i - 1].g > g) i--;
  if (i > 0 && sn[i - 1].g === g) return;
  sn.splice(i, 0, { g, seg: st.seg, mi: st.mi, map: st.map.clone() });
}
const isSnapAt = (s, st) => { const g = gOf(s, st.seg, st.mi); return st.mi === 0 || g === s.total || g % s.step === 0; };
// Stand st (seg, mi, map) bis zur Bewegung g vorrechnen, höchstens ms Millisekunden; legt unterwegs Haltepunkte an
function advance(s, st, g, ms) {
  const { chain } = s, t0 = performance.now();
  while (st.seg < chain.length && gOf(s, st.seg, st.mi) < g && performance.now() - t0 < ms) {
    const c = chain[st.seg], n = c.A.length, gs = s.off[st.seg];
    if (st.mi >= n) { st.seg++; st.mi = 0; enterSeg(s, st); if (st === s) st.xr = null; if (isSnapAt(s, st)) addSnap(s, st); continue; }
    const nextSnap = (Math.floor((gs + st.mi) / s.step) + 1) * s.step - gs;
    // Stückgröße nach gemessenem Tempo, damit die Zeitscheibe gefüllt wird (jeder Aufruf kostet Verteil-Aufwand)
    const left = ms - (performance.now() - t0), chunk = Math.max(300, Math.min(50000, Math.round((s.rate || 20) * left)));
    const end = Math.min(n, g - gs, nextSnap, st.mi + chunk), tr = performance.now();
    const k0 = Math.max(0, st.mi - 1), start = [c.moves[k0 * STRIDE + 1], c.moves[k0 * STRIDE + 2], c.moves[k0 * STRIDE + 3], c.A[k0]];
    const prof = toolProfile(c.tool);
    st.map.run(c.moves.subarray(st.mi * STRIDE, end * STRIDE), c.A.subarray(st.mi, end), prof, start);
    if (st === s && st.xr) {
      // geänderter X-Bereich fürs Bild: Fräserstellungen ± Radius (die Karte trägt nur die Schneide ab)
      let xa = start[0], xb = start[0];
      for (let o = st.mi * STRIDE; o < end * STRIDE; o += STRIDE) { const x = c.moves[o + 1]; if (x < xa) xa = x; if (x > xb) xb = x; }
      if (xa - prof.R < st.xr[0]) st.xr[0] = xa - prof.R; if (xb + prof.R > st.xr[1]) st.xr[1] = xb + prof.R;
    }
    const dt = performance.now() - tr; if (dt > 2) s.rate = 0.7 * (s.rate || 20) + 0.3 * (end - st.mi) / dt;   // Bewegungen je ms
    st.mi = end;
    if (st.mi >= n) { st.seg++; st.mi = 0; enterSeg(s, st); if (st === s) st.xr = null; }
    if (isSnapAt(s, st)) addSnap(s, st);
  }
}
// Leerlauf: vom letzten Haltepunkt aus weiter vorausrechnen (in kleinen Stücken, damit Anfragen nicht warten)
let pfTimer = null;
function prefetchSoon(ms = 120) { clearTimeout(pfTimer); pfTimer = setTimeout(prefetch, ms); }
function prefetch() {
  const s = rsim; if (!s) return;
  try { prefetchStep(s); } catch (err) { s.pf = null; console.error(err); }
}
function prefetchStep(s) {
  const far = s.snaps[s.snaps.length - 1];
  if (far.g >= s.total) { s.pf = null; return; }
  if (!s.pf || gOf(s, s.pf.seg, s.pf.mi) < far.g) { s.pf = { seg: far.seg, mi: far.mi, map: null }; s.pf.map = far.map.clone(); }
  advance(s, s.pf, s.total, 40);
  prefetchSoon(0);
}
async function doRotSimTo(m) {
  if (!rot || !rsim) return;
  clearTimeout(pfTimer);
  const s = rsim, g = gOf(s, Math.min(m.seg, s.chain.length), m.mi), cur = gOf(s, s.seg, s.mi);
  // nächster Haltepunkt vor dem Ziel: rückwärts immer, vorwärts wenn er näher liegt als der jetzige Stand
  let sn = s.snaps[0]; for (const x of s.snaps) { if (x.g > g) break; sn = x; }
  if (g < cur || sn.g > cur + 300) restoreSnap(s, sn);
  // Sprung (Regler, Anfang/Ende): bis zum Ziel kein Zwischenstand – beim Abspielen dagegen laufend zeigen
  if (m.jump || g < cur) s.quiet = g - gOf(s, s.seg, s.mi) > 300;
  // je Anfrage ~25 ms abtragen (beim Nachrechnen ohne Bild 60 ms), dann antworten – die Anzeige fragt gleich wieder
  // beim Abspielen etwa so lange abtragen wie das letzte Bild gedauert hat (sonst kommt die Wiedergabe bei hohem Tempo nicht mit)
  advance(s, s, g, s.quiet ? 60 : Math.max(25, Math.min(120, s.meshMs || 0)));
  const now = gOf(s, s.seg, s.mi), behind = now < g;
  if (!behind) s.quiet = false;
  if (s.quiet) post({ cmd: 'rotSimMesh', reqId: m.reqId, grid: null, behind: true, left: g - now });
  else {
    const tm = performance.now(), xr = s.xr;
    s.xr = [Infinity, -Infinity];   // ab jetzt geänderten Bereich sammeln
    const mc = await meshChunks(s.map, m.f || 2, s.disp, m.have, xr);
    s.disp = mc.disp;
    s.meshMs = performance.now() - tm;
    post({ cmd: 'rotSimMesh', reqId: m.reqId, mesh: mc.msg, rseg: s.seg, rmi: s.mi, behind }, mc.tr);
  }
  prefetchSoon();
}

self.onmessage = async (e) => {
  const m = e.data;
  if (m.cmd !== 'rotSimTo' && m.cmd !== 'rotSimInit') clearTimeout(pfTimer);   // Vorausrechnen der Simulation nur im Leerlauf
  try {
    if (m.cmd === 'rotSetup') doRotSetup(m);
    else if (m.cmd === 'rotCompute') await doRotCompute(m);
    else if (m.cmd === 'rotVerify') await doRotVerify(m);
    else if (m.cmd === 'rotStock') doRotStock(m);
    else if (m.cmd === 'rotSimInit') doRotSimInit(m);
    else if (m.cmd === 'rotSimTo') await doRotSimTo(m);
    else if (m.cmd === 'setup') doSetup(m);
    else if (m.cmd === 'compute') await doCompute(m);
    else if (m.cmd === 'bodies') doBodies(m);
    else if (m.cmd === 'verify') doVerify(m);
    else if (m.cmd === 'chamferEdges') {
      // Fase: alle fasbaren Kanten für die Auswahl im Bild
      if (!setup) throw new Error('Kein Modell/Rohteil eingerichtet.');
      post({ cmd: 'chamferEdges', reqId: m.reqId, edges: chamferEdgeList(setup, m.op, m.tool) });
    }
  } catch (err) {
    if (m.cmd === 'chamferEdges') { post({ cmd: 'chamferEdges', reqId: m.reqId, edges: null, error: String(err && err.message || err) }); return; }
    post({ cmd: 'error', jobId: m.jobId, id: m.id, error: String(err && err.stack || err) });
  }
};
void STRIDE;
