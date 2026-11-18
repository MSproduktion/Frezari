// 4-Achs Flanken, Umlauf „ring“ (jeder Ring ganz herum im gleichen Sinn) und „spiral“ (stetig in den nächsten Ring):
// Modell nicht verletzt, Fläche abgedeckt, kein Umkehrknick (keine Wende), A läuft nur in eine Richtung, wenige Einstiche.
// Glätte: 2. Differenz bis 2,8° (das Rollen um die Kante an jeder Naht hat mehr Anteil an den Sätzen als beim Zickzack).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseOBJ, parseSTL } from '../src/core/importers.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { STRIDE, MOVE } from '../src/core/toolpath.js';
import { placeOnAxis, RadMap, checkGouge, ballCoverage, toolBodyParts, autoFlankRange } from '../src/core/rotary.js';
import { finishFlanks } from '../src/core/flank4.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const here = path.dirname(fileURLToPath(import.meta.url));
const home = os.homedir();
const load = (f) => { const b = fs.readFileSync(f), ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); return /\.obj$/i.test(f) ? parseOBJ(ab).pos : parseSTL(ab).pos; };
const propFile = process.env.FW_PROP || path.join(home, '3D Modelle', 'OBJ', '1804_PROP_130_40kmh_4°.obj');
const impFile = process.env.FW_IMPELLER || path.join(here, 'data', 'impeller.obj');
const T2 = Object.assign(defaultTool('ball', 2), { id: 't2', number: 2, fluteLength: 12, shankDiameter: 3.175, stickout: 18 }), P2 = toolProfile(T2), parts2 = toolBodyParts(P2, T2);
function stockAround(pl, r0, pre = 0.3) {
  const map = new RadMap(pl.xmin - 12, 0, 0.1, 1440, r0), nth = map.nth, M = map.R;
  M.fill(0);
  const rx = Math.ceil(pre / map.dx) + 1, pos = pl.pos;
  for (let t = 0; t < pos.length; t += 9) for (const [u, v] of [[0, 0], [1, 0], [0, 1], [.5, .5], [1 / 3, 1 / 3]]) {
    const w = 1 - u - v, x = pos[t] * w + pos[t + 3] * u + pos[t + 6] * v, y = pos[t + 1] * w + pos[t + 4] * u + pos[t + 7] * v, z = pos[t + 2] * w + pos[t + 5] * u + pos[t + 8] * v, r = Math.hypot(y, z);
    if (r < 1e-6) continue;
    let th = Math.atan2(z, y); if (th < 0) th += Math.PI * 2;
    const i = Math.floor((x - map.x0) / map.dx), j = Math.floor(th / map.dth), rj = Math.ceil(pre / r / map.dth) + 1;
    for (let ii = i - rx; ii <= i + rx; ii++) { if (ii < 0 || ii >= map.nx) continue; for (let jj = j - rj; jj <= j + rj; jj++) { const k = ii * nth + ((jj % nth) + nth) % nth; if (r + pre > M[k]) M[k] = Math.min(r0, r + pre); } }
  }
  for (let i = 0; i < map.nx; i++) if (map.x0 + i * map.dx < pl.xmin - 0.5) for (let j = 0; j < nth; j++) M[i * nth + j] = r0;
  map.dirty?.fill(1);
  return map;
}
// gleichmäßig über die Fläche verteilte Messpunkte (je ~d² mm² einer)
function samples(pos, d, keep) {
  const pts = []; let seed = 7; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let t = 0; t < pos.length; t += 9) {
    const ax = pos[t], ay = pos[t + 1], az = pos[t + 2], bx = pos[t + 3] - ax, by = pos[t + 4] - ay, bz = pos[t + 5] - az, cx = pos[t + 6] - ax, cy = pos[t + 7] - ay, cz = pos[t + 8] - az;
    const e = 0.5 * Math.hypot(by * cz - bz * cy, bz * cx - bx * cz, bx * cy - by * cx) / (d * d), n = Math.floor(e) + (rnd() < e - Math.floor(e) ? 1 : 0);
    for (let s = 0; s < n; s++) { let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; } const x = ax + bx * u + cx * v, y = ay + by * u + cy * v, z = az + bz * u + cz * v; if (!keep || keep(x, y, z)) pts.push(x, y, z); }
  }
  return Float64Array.from(pts);
}
// Kennzahlen der Bahn im Teilrahmen: Knick der Kugelmitte, Winkelschritt, zweite Differenz von A (nur gewöhnliche Schnittpunkte)
function smooth(r, R, inBlade) {
  const N = r.A.length, tg = r.tags, C = [];
  for (let k = 0; k < N; k++) { const o = k * STRIDE, a = -r.A[k] * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), y = r.moves[o + 2], z = r.moves[o + 3] + R; C.push({ t: r.moves[o], x: r.moves[o + 1], y: c * y - s * z, z: s * y + c * z, a: r.A[k] }); }
  let dAmax = 0, dd2 = [], plunges = 0, nCut = 0, at = -1;
  for (let k = 1; k < N - 1; k++) {
    if (C[k].t === MOVE.PLUNGE) plunges++;
    if (C[k].t !== MOVE.CUT || C[k - 1].t !== MOVE.CUT || C[k + 1].t !== MOVE.CUT || tg[k - 1] || tg[k] || tg[k + 1] || !inBlade(C[k].x)) continue;
    if (Math.hypot(C[k + 1].x - C[k].x, C[k + 1].y - C[k].y, C[k + 1].z - C[k].z) > 0.4) continue;   // Übergang zwischen Ringen
    nCut++;
    if (Math.abs(C[k + 1].a - C[k].a) > dAmax) { dAmax = Math.abs(C[k + 1].a - C[k].a); at = k; }
    dd2.push(Math.abs(C[k + 1].a - 2 * C[k].a + C[k - 1].a));
  }
  dd2.sort((a, b) => a - b);
  return { dAmax, dd2p99: dd2[Math.floor(dd2.length * 0.99)] ?? 0, plunges, nCut, at, ctx: at < 0 ? '' : [at - 2, at - 1, at, at + 1, at + 2].map(k => `${C[k]?.t}/${tg[k]}/${C[k]?.a.toFixed(1)}@${C[k]?.x.toFixed(2)},${C[k]?.y.toFixed(2)},${C[k]?.z.toFixed(2)}`).join(' | ') };
}


// Umkehrknicke (> 120°) zwischen gewöhnlichen Schnittpunkten
function hooks(fl, keep) {
  let n = 0;
  for (let k = 2; k < fl.A.length - 2; k++) {
    if (fl.moves[k * STRIDE] !== MOVE.CUT || fl.moves[(k + 1) * STRIDE] !== MOVE.CUT || fl.tags[k - 1] || fl.tags[k] || fl.tags[k + 1]) continue;
    const u = [1, 2, 3].map(c => fl.moves[k * STRIDE + c] - fl.moves[(k - 1) * STRIDE + c]), v = [1, 2, 3].map(c => fl.moves[(k + 1) * STRIDE + c] - fl.moves[k * STRIDE + c]);
    const lu = Math.hypot(...u), lv = Math.hypot(...v);
    if (lu > 0.03 && lv > 0.03 && (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (lu * lv) < -0.5 && keep(fl.moves[k * STRIDE + 1])) n++;
  }
  return n;
}
// Umkehr der Drehrichtung von A innerhalb zusammenhängender Schnittstrecken (über mehr als 20° zurück)
function aReversals(fl) {
  let n = 0, ext = null, dir = 0;
  for (let k = 0; k < fl.A.length; k++) {
    if (fl.moves[k * STRIDE] !== MOVE.CUT) { ext = null; dir = 0; continue; }
    const a = fl.A[k];
    if (ext === null) { ext = a; continue; }
    if (!dir) { if (Math.abs(a - ext) > 20) { dir = Math.sign(a - ext); ext = a; } continue; }
    if (dir * (a - ext) > 0) ext = a; else if (dir * (ext - a) > 20) { n++; dir = -dir; ext = a; }
  }
  return n;
}

const pl = fs.existsSync(propFile) ? placeOnAxis(load(propFile), 'x', false, -0.5) : null;
if (pl) {
  const r0 = Math.ceil(pl.rmax + 1), map = stockAround(pl, r0), R = P2.R, ar = autoFlankRange(pl.pos, pl.rmax, R);
  const blade = (x) => x > -100 && x < -90;
  const S = samples(pl.pos, 0.3, (x) => x > -99.5 && x < -90.5);
  for (const loop of ['zigzag', 'ring', 'spiral']) {
    const t0 = Date.now();
    const fl = finishFlanks({ pos: pl.pos, map, r0, tool: T2 }, { rTop: ar.rTop, rBot: ar.rBot, stepover: 0.4, pointStep: 0.15, feed: 800, plunge: 200, flankMode: 'plane', flankAuto: false, flankX0: -100, flankX1: -90, flankLoop: loop }, P2);
    const g = checkGouge(fl.moves, fl.A, pl.pos, P2, 0.01, 0.25, parts2), cov = ballCoverage(fl.moves, fl.A, R, S), sm = smooth(fl, R, blade);
    let c05 = 0, big = 0; for (const v of cov) { if (v <= 0.05) c05++; if (v > 0.3) big++; }
    let len = 0; for (let k = 1; k < fl.A.length; k++) len += Math.hypot(fl.moves[k * STRIDE + 1] - fl.moves[(k - 1) * STRIDE + 1], fl.moves[k * STRIDE + 2] - fl.moves[(k - 1) * STRIDE + 2], fl.moves[k * STRIDE + 3] - fl.moves[(k - 1) * STRIDE + 3]);
    const hk = hooks(fl, blade), rv = aReversals(fl);
    console.log(`Propeller ${loop}: ${fl.passes} Ringe, ${fl.A.length} Sätze, Weg ${len.toFixed(0)} mm, A ${fl.A[0].toFixed(0)}…${fl.A[fl.A.length - 1].toFixed(0)}°, Knicke ${hk}, A-Umkehr ${rv}, Einstiche ${sm.plunges}, Abdeckung ${(100 * c05 / cov.length).toFixed(2)} %, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    ok(g.ok, `Propeller ${loop}: Modell nicht verletzt (max ${g.worst.toFixed(4)} mm)`);
    ok(c05 / cov.length > 0.995 && big === 0, `Propeller ${loop}: Blattfläche abgedeckt`);
    ok(sm.dAmax <= 4.5 && sm.dd2p99 < 2.8, `Propeller ${loop}: Winkelverlauf glatt (${sm.dAmax.toFixed(2)}°, ${sm.dd2p99.toFixed(2)}°)`);
    if (loop !== 'zigzag') {
      ok(hk <= 2, `Propeller ${loop}: keine Wende (${hk} Umkehrknicke)`);
      ok(rv <= 2, `Propeller ${loop}: A dreht nur in eine Richtung (${rv} Umkehrungen)`);
      ok(sm.plunges <= 6, `Propeller ${loop}: Bahn reißt nicht ab (${sm.plunges} Einstiche)`);
    }
  }
}

{
  const plI = placeOnAxis(load(impFile), 'z', false, -0.5), R = P2.R, ar = autoFlankRange(plI.pos, plI.rmax, R), r0 = 27, map = stockAround(plI, r0);
  const S = samples(plI.pos, 0.6, (x, y, z) => { const r = Math.hypot(y, z); return r > ar.rBot + 1.7 && x > plI.xmin + 0.6; });
  for (const loop of ['ring', 'spiral']) {
    const fl = finishFlanks({ pos: plI.pos, map, r0, tool: T2 }, { rTop: ar.rTop, rBot: ar.rBot, stepover: 0.6, pointStep: 0.3, feed: 800, plunge: 200, flankLoop: loop }, P2);
    const g = checkGouge(fl.moves, fl.A, plI.pos, P2, 0.01, 0.25, parts2), cov = ballCoverage(fl.moves, fl.A, R, S), sm = smooth(fl, R, () => true);
    let c1 = 0, big = 0; for (const v of cov) { if (v <= 0.2) c1++; if (v > 0.3) big++; }
    console.log(`Impeller ${loop}: ${fl.A.length} Sätze, Abdeckung ${(100 * c1 / cov.length).toFixed(1)} %, Einstiche ${sm.plunges}`);
    ok(fl.mode === 'radius' && g.ok, `Impeller ${loop}: Modell nicht verletzt (max ${g.worst.toFixed(4)} mm)`);
    ok(c1 / cov.length > 0.9 && big / cov.length < 0.02, `Impeller ${loop}: Schaufelflanken abgedeckt`);
    ok(sm.dAmax <= 4.5 && sm.dd2p99 < 2.8, `Impeller ${loop}: Winkelverlauf glatt (${sm.dAmax.toFixed(2)}°, ${sm.dd2p99.toFixed(2)}°)`);
  }
}
process.exit(fails ? 1 : 0);
