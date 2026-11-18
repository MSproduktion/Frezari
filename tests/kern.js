// Rechenkern (Rust/WebAssembly) und Rechner-Pool: gleiche Ergebnisse wie die JavaScript-Fassung bzw. wie der Reihe nach
import { Grid, rasterizeMesh, edt, edtJS, diskMax, diskMaxJS } from '../src/core/grid.js';
import { adaptiveClear, adaptiveClearJS } from '../src/core/adaptive.js';
import { defaultTool, toolProfile, profOffset, profClamp, flatProf } from '../src/core/tools.js';
import { defaultOp, computeOperation } from '../src/core/ops.js';
import { initialStock, StockSim } from '../src/core/stocksim.js';
import { demoPart } from '../src/core/testparts.js';
import { meshBounds } from '../src/core/importers.js';
import { MeshQuery } from '../src/core/finish.js';
import { kern } from '../src/core/kern.js';
import { MOVE } from '../src/core/toolpath.js';
import { nodePool } from './nodepool.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
ok(!!kern, 'Rechenkern geladen (src/core/kern.wasm)');
if (!kern) process.exit(1);

// Zufall mit festem Startwert (wiederholbar)
let seed = 12345;
const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
const pos = demoPart(), mb = meshBounds(pos);

// 1) Werkzeug gegen Netz: alle Fräserformen, mit Aufmaß und Begrenzung, Treffer und Absenkhöhe wie JavaScript
{
  const tools = [['flat', 6], ['ball', 3], ['bull', 6, { cornerRadius: 1 }], ['chamfer', 6], ['vbit', 6], ['drill', 5], ['taperflat', 3, { taper: 5, tipDiameter: 1 }], ['taperball', 3, { taper: 5, tipDiameter: 1 }]];
  let nQ = 0, bad = 0, badDrop = 0, maxD = 0;
  for (const [type, d, extra] of tools) {
    const prof = toolProfile(Object.assign(defaultTool(type, d), { fluteLength: 12, stickout: 30 }, extra || {}));
    for (const q of [prof, profOffset(prof, 0.3), profOffset(prof, -0.2), profClamp(prof, prof.R * 0.6), flatProf(prof.R + 0.5)]) {
      const fast = new MeshQuery(pos, q), slow = new MeshQuery(pos, Object.assign({}, q, { desc: null }));
      if (fast.kh === undefined || slow.kh !== undefined) { bad++; continue; }
      for (let i = 0; i < 400; i++) {
        const x = mb.xmin - 3 + rnd() * (mb.xmax - mb.xmin + 6), y = mb.ymin - 3 + rnd() * (mb.ymax - mb.ymin + 6), z = mb.zmin - 1 + rnd() * (mb.zmax - mb.zmin + 2);
        nQ++;
        if (fast.hits(x, y, z) !== slow.hits(x, y, z)) bad++;
        const a = fast.drop(x, y), b = slow.drop(x, y);
        if (a !== b) { badDrop++; maxD = Math.max(maxD, Math.abs(a - b)); }
      }
    }
  }
  ok(bad === 0 && maxD < 1e-9, `Werkzeug gegen Netz: ${nQ} Abfragen, 8 Fräserformen mit Aufmaß/Begrenzung – Treffer gleich (${bad} anders), Absenkhöhe gleich (${badDrop} mit Rundungsabweichung, max ${maxD.toExponential(1)} mm)`);
}

// 2) Rohteil-Abtrag: viele Strecken auf einmal (Kern) = einzeln (JavaScript); Rohteil, Abtrag, Ereignisse, Umschlingung
{
  const st = { type: 'box', xmin: -2, ymin: -2, zmin: 0, xmax: 52, ymax: 32, zmax: 22 };
  const grid = Grid.around(st.xmin, st.ymin, st.xmax, st.ymax, 0.2, 6);
  for (const [type, d] of [['flat', 6], ['ball', 3], ['chamfer', 6]]) {
    const prof = toolProfile(Object.assign(defaultTool(type, d), { fluteLength: 8, stickout: 30 }));
    const seg = [], kinds = [MOVE.CUT, MOVE.CUT, MOVE.RAPID, MOVE.RAMP, MOVE.PLUNGE, MOVE.LINK];
    let x = 10, y = 10, z = 21;
    for (let i = 0; i < 3000; i++) {
      const k = kinds[Math.floor(rnd() * kinds.length)];
      const nx = Math.max(-1, Math.min(51, x + (rnd() - 0.5) * 6)), ny = Math.max(-1, Math.min(31, y + (rnd() - 0.5) * 6));
      const nz = k === MOVE.CUT || k === MOVE.LINK ? z : Math.max(8, Math.min(23, z + (rnd() - 0.6) * 3));
      seg.push(x, y, z, nx, ny, nz, k); x = nx; y = ny; z = nz;
    }
    const n = seg.length / 7, mi = Int32Array.from({ length: n }, (_, i) => i);
    const A = new StockSim(grid, initialStock(grid, st), prof), B = new StockSim(grid, initialStock(grid, st), prof);
    A.enableEngagementStats(); B.enableEngagementStats();
    const ra = A.segments(Float64Array.from(seg), n, mi);
    const rb = new Float64Array(n);
    for (let q = 0; q < n; q++) { B.moveIndex = q; rb[q] = B.segment(seg[7 * q], seg[7 * q + 1], seg[7 * q + 2], seg[7 * q + 3], seg[7 * q + 4], seg[7 * q + 5], seg[7 * q + 6]); }
    let sd = 0; for (let k = 0; k < grid.n; k++) sd = Math.max(sd, Math.abs(A.S[k] - B.S[k]));
    let rd = 0; for (let q = 0; q < n; q++) rd = Math.max(rd, Math.abs(ra[q] - rb[q]));
    const evOk = JSON.stringify(A.events) === JSON.stringify(B.events);
    const engOk = A.eng.n === B.eng.n && Math.abs(A.eng.sum - B.eng.sum) < 1e-9 && A.eng.hist.every((v, i) => v === B.eng.hist[i]);
    const dirtyOk = JSON.stringify(A.dirtyBox) === JSON.stringify(B.dirtyBox);
    // Schaftfräser: der Kern überspringt Zellen, die die vorige waagerechte Strecke schon auf dieselbe Höhe gebracht hat –
    // dort fallen nur Rundungsreste (Rohteil als 32-Bit-Zahl) weg, das Rohteil bleibt gleich
    const rTol = type === 'flat' ? 1e-4 : 0;
    if (sd || rd > rTol || !evOk || !engOk || !dirtyOk) console.log('  ', type, { sd, rd, evOk, engOk, dirtyOk, ra: A.removed, rb: B.removed });
    ok(sd === 0 && rd <= rTol && evOk && engOk && dirtyOk && Math.abs(A.removed - B.removed) < 1e-5 * Math.max(1, B.removed),
      `Rohteil-Abtrag ${type} Ø${d}: ${n} Strecken – Rohteil gleich, Abtrag je Strecke gleich, ${A.events.length} Ereignisse gleich, Umschlingung gleich`);
  }
}

// 3) Rechner-Pool: Wasserlinie und Adaptiv mit Schlichten auf allen Kernen = der Reihe nach
{
  const st = { type: 'box', xmin: -2, ymin: -2, zmin: 0, xmax: 52, ymax: 32, zmax: 22 };
  const grid = Grid.around(st.xmin, st.ymin, st.xmax, st.ymax, 0.25, 12);
  const { center: Hc, cons: Hk } = rasterizeMesh(pos, grid);
  const pool = nodePool();
  const mk = (p) => ({ grid, Hc, Hk, meshPos: pos, stock: st, modelBox: mb, machine: { rapidFeed: 3000 }, cache: new Map(), pool: p });
  const S0 = initialStock(grid, st);
  for (const [type, d, patch] of [['waterline', 3, {}], ['adaptive', 6, { finish: true }]]) {
    const tool = Object.assign(defaultTool(type === 'waterline' ? 'ball' : 'flat', d), { id: 't', fluteLength: 15, stickout: 25 });
    const op = Object.assign(defaultOp(type, tool), patch);
    const t0 = performance.now(); const a = await computeOperation(mk(null), op, tool, S0, { load: { stock: S0, material: 'alu' } }); const ta = performance.now() - t0;
    const t1 = performance.now(); const b = await computeOperation(mk(pool), op, tool, S0, { load: { stock: S0, material: 'alu' } }); const tb = performance.now() - t1;
    let same = a.moves.length === b.moves.length; for (let i = 0; same && i < a.moves.length; i++) if (a.moves[i] !== b.moves[i]) same = false;
    let sS = true; for (let k = 0; sS && k < grid.n; k++) if (a.Sout[k] !== b.Sout[k]) sS = false;
    ok(same && sS && JSON.stringify(a.warnings) === JSON.stringify(b.warnings), `Pool (${pool.size} Kerne) ${type}: Bahn und Rohteil gleich wie der Reihe nach (${(ta / 1000).toFixed(1)} s → ${(tb / 1000).toFixed(1)} s)`);
  }
  pool.close();
}

// 5) Rasterbausteine: Abstandsfeld und Maximum über Kreis – Rust bitgleich zu JavaScript
{
  let bad = 0;
  for (const [nx, ny] of [[97, 131], [400, 333]]) {
    const n = nx * ny, m = new Uint8Array(n), f = new Float32Array(n);
    for (let k = 0; k < n; k++) { m[k] = rnd() < 0.003 ? 1 : 0; f[k] = rnd() < 0.2 ? -1e9 : rnd() * 30; }
    const a = edtJS(m, nx, ny), b = edt(m, nx, ny); for (let k = 0; k < n; k++) if (a[k] !== b[k]) bad++;
    for (const r of [1.7, 6.3, 19.5]) { const c = diskMaxJS(f, nx, ny, r), e = diskMax(f, nx, ny, r); for (let k = 0; k < n; k++) if (c[k] !== e[k]) bad++; }
  }
  ok(bad === 0, `Abstandsfeld (edt) und Kreis-Maximum (diskMax) im Kern bitgleich (${bad} Abweichungen)`);
}
// 6) Adaptives Ausräumen einer Ebene: Rust gleichwertig zu JavaScript (gleiche Durchgänge, kein Restmaterial, Weglänge;
// winzige Rundungsunterschiede von sin/cos können die Bahn ab einer Stelle leicht verschieben)
{
  const g = Grid.around(-2, -2, 52, 32, 0.25, 6), { center: Hc } = rasterizeMesh(pos, g);
  const len = (r) => r.segs.reduce((L, s) => { if (!s.pts) return L; for (let q = 2; q < s.pts.length; q += 2) L += Math.hypot(s.pts[q] - s.pts[q - 2], s.pts[q + 1] - s.pts[q - 1]); return L; }, 0);
  for (const [z, slot] of [[15, false], [6, true], [2, false]]) {
    const A = new Uint8Array(g.n), M = new Uint8Array(g.n), Rc = 3 / 0.25;
    for (let k = 0; k < g.n; k++) { const hz = Hc[k] > -1e8 ? Hc[k] : -1e9; M[k] = hz < z - 0.01 ? 1 : 0; }
    // zulässig: Fräsermitte mindestens R vom Teil (über z) entfernt
    const part = new Uint8Array(g.n); for (let k = 0; k < g.n; k++) part[k] = Hc[k] >= z - 0.01 ? 1 : 0;
    const d = edtJS(part, g.nx, g.ny); for (let k = 0; k < g.n; k++) A[k] = d[k] > Rc * Rc ? 1 : 0;
    const o = { nx: g.nx, ny: g.ny, A, M, R: Rc, load: 0.8 / 0.25, climb: true, helixR: 2 / 0.25, helixRMin: 0.5 / 0.25, allowPlunge: false, slot, maxStayDown: 20 / 0.25, liftCost: 40, start: null };
    let t = performance.now(); const a = adaptiveClearJS(o); const tj = performance.now() - t;
    t = performance.now(); const b = adaptiveClear(o); const tr = performance.now() - t;
    const la = len(a), lb = len(b);
    ok(a.passes === b.passes && a.remainingCells === b.remainingCells && a.segs.length === b.segs.length && Math.abs(la - lb) <= 0.01 * la + 1,
      `Adaptiv Z=${z}${slot ? ' (Vollnut)' : ''}: Durchgänge ${a.passes}/${b.passes}, Rest ${a.remainingCells}/${b.remainingCells}, Weg ${la.toFixed(0)}/${lb.toFixed(0)} – JS ${tj.toFixed(0)} ms, Rust ${tr.toFixed(0)} ms`);
  }
}
console.log(fails ? `${fails} FEHLER` : 'Rechenkern und Pool: alles bestanden.');
process.exit(fails ? 1 : 0);
