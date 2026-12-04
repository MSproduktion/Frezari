// Simulation 4-Achs zeigt, was gefräst wurde (seit 04.12.2026). Nutzer sah in der Simulation eine schräge Wand, wo der
// Fräser längst durch war. Ursachen: das Bild kannte keine Lücken im Strahl, und die Rohteilkarte merkte sich nur eine Lücke
// je Strahl. Jetzt: Feinkarte fürs Bild (withGaps, bis zu 4 Lücken) und Netz aus Spalten mit Lücken (radmesh.js).
// Geprüft je 4-Achs-Operation (3+1, simultan, Adaptiv, Umfang, Flanken, Bohren, Helix, Gewinde, Abstechen): Feinkarte = Wahrheit. Die Wahrheit ist jeder Punkt eines feinen Rasters (0,05 mm) in
// mehreren Querschnitten, der in keiner Fräserstellung (gleiche Abtastung wie die Karte) im Fräser lag. Gezählt werden
// nur Punkte abseits der Ränder (Rasterunschärfe der Karte: 0,1 mm × 0,25°). Dazu: Spalten nur im geänderten Bereich
// neu = alles neu, geänderte Abschnitte vollständig erkannt, Abschnitte (längs und im Winkel) ohne Nähte.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseOBJ } from '../src/core/importers.js';
import { defaultTool, toolProfile } from '../src/core/tools.js';
import { STRIDE } from '../src/core/toolpath.js';
import { withGaps } from '../src/core/rotary.js';
import { radColumns, radChunkMesh, changedChunks, chunkCount } from '../src/core/radmesh.js';
import { rotSetup, computeRotOp, defaultRotOp, defaultRotary, mapBefore } from '../src/core/rotjob.js';
import { findRadialHoles } from '../src/core/rotholes.js';
import { holePlate } from '../src/core/testparts.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const here = path.dirname(fileURLToPath(import.meta.url));
const buf = fs.readFileSync(path.join(here, 'data', 'impeller.obj'));
const impeller = () => parseOBJ(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)).pos;

// Material in der Karte m am Punkt (Scheibe i, y, z im Teilrahmen)?
const gq = new Float64Array(32);
function solid(m, i, y, z) {
  const r = Math.hypot(y, z); let th = Math.atan2(z, y); if (th < 0) th += 2 * Math.PI;
  const k = i * m.nth + (Math.floor(th / m.dth) % m.nth);
  if (r > m.R[k]) return false;
  const n = m.gapsOf(k, gq);
  for (let q = 0; q < n; q++) if (r > gq[2 * q] && r < gq[2 * q + 1]) return false;
  return true;
}
// Fräserstellungen wie RadMap.run: alle 0,2 mm (auch auf dem Bogen bei Drehung)
function samples(moves, A, r0) {
  const S = []; let p = null;
  for (let k = 0, o = 0; o < moves.length; o += STRIDE, k++) {
    const c = [moves[o + 1], moves[o + 2], moves[o + 3], A[k]];
    if (!p) { S.push(c); p = c; continue; }
    const L = Math.hypot(c[0] - p[0], c[1] - p[1], c[2] - p[2]), ar = Math.abs(c[3] - p[3]) * Math.PI / 180 * r0;
    const n = Math.max(1, Math.ceil(Math.max(L, ar) / 0.2));
    for (let s = 1; s <= n; s++) { const t = s / n; S.push([p[0] + (c[0] - p[0]) * t, p[1] + (c[1] - p[1]) * t, p[2] + (c[2] - p[2]) * t, p[3] + (c[3] - p[3]) * t]); }
    p = c;
  }
  return S;
}
// Querschnitt bei Scheibe i: Wahrheit gegen Feinkarte. Rückgabe: Flächen zu viel / zu wenig (abseits der Ränder) in mm²
function compareSlice(map0, mapD, S, prof, i, h = 0.05, m = 3) {
  const r0 = map0.r0, N = Math.ceil(2 * r0 / h), xc = map0.x0 + (i + 0.5) * map0.dx, Rt = prof.R, p = prof.isFlat ? null : prof.p;
  const T = new Uint8Array(N * N);
  for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) T[a * N + b] = solid(map0, i, -r0 + (b + 0.5) * h, -r0 + (a + 0.5) * h) ? 1 : 0;
  for (const [xt, yt, zt, at] of S) {
    const dx = xc - xt; if (Math.abs(dx) > Rt) continue;
    const w = Math.sqrt(Rt * Rt - dx * dx), ar = at * Math.PI / 180, ca = Math.cos(ar), sa = Math.sin(ar), zmin = zt + (p ? Math.min(p(Math.abs(dx)), p(Rt)) : 0) - 1e-9;
    for (let a = 0; a < N; a++) {
      const z = -r0 + (a + 0.5) * h; let lo = -Infinity, hi = Infinity;
      // Maschinenrahmen: Y = y·ca − z·sa ∈ [yt−w, yt+w], Z = y·sa + z·ca ≥ zmin (Vorauswahl), genau mit Profil
      if (Math.abs(ca) > 1e-12) { let u = (yt - w + z * sa) / ca, v = (yt + w + z * sa) / ca; if (u > v) [u, v] = [v, u]; lo = u; hi = v; } else if (Math.abs(-z * sa - yt) > w) continue;
      if (Math.abs(sa) > 1e-12) { const q = (zmin - z * ca) / sa; if (sa > 0) lo = Math.max(lo, q); else hi = Math.min(hi, q); } else if (z * ca < zmin) continue;
      const b0 = Math.max(0, Math.ceil((lo + r0) / h - 1.5)), b1 = Math.min(N - 1, Math.floor((hi + r0) / h + 0.5));
      for (let b = b0; b <= b1; b++) {
        const k = a * N + b; if (!T[k]) continue;
        const y = -r0 + (b + 0.5) * h, Y = y * ca - z * sa, Z = y * sa + z * ca, dy = Y - yt;
        if (Math.abs(dy) > w) continue;
        if (Z >= zt + (p ? p(Math.sqrt(dx * dx + dy * dy)) : 0)) T[k] = 0;
      }
    }
  }
  let more = 0, less = 0, moreRaw = 0, lessRaw = 0;
  for (let a = m; a < N - m; a++) for (let b = m; b < N - m; b++) {
    const t = T[a * N + b], s = solid(mapD, i, -r0 + (b + 0.5) * h, -r0 + (a + 0.5) * h) ? 1 : 0;
    if (s === t) continue;
    if (s) moreRaw++; else lessRaw++;
    let uni = true;
    for (let u = -m; u <= m && uni; u++) for (let v = -m; v <= m; v++) if (T[(a + u) * N + b + v] !== t) { uni = false; break; }
    if (uni) { if (s) more++; else less++; }
  }
  const A2 = h * h;
  return { more: more * A2, less: less * A2, moreRaw: moreRaw * A2, lessRaw: lessRaw * A2 };
}
async function check(name, env, map0, op, tool) {
  const r = await computeRotOp(env, op, tool, map0);
  const prof = toolProfile(tool), mapD = withGaps(map0, 4);
  mapD.run(r.moves, r.A, prof);
  const S = samples(r.moves, r.A, map0.r0);
  // Querschnitte: wo am meisten abgetragen wurde (5 Scheiben über den Bereich der Bahnen)
  let xa = Infinity, xb = -Infinity;
  for (let o = 0; o < r.moves.length; o += STRIDE) { const x = r.moves[o + 1]; if (x < xa) xa = x; if (x > xb) xb = x; }
  const ia = Math.max(0, Math.floor((xa - map0.x0) / map0.dx)), ib = Math.min(map0.nx - 1, Math.floor((xb - map0.x0) / map0.dx));
  let worst = { more: 0, less: 0, moreRaw: 0, lessRaw: 0 };
  for (let s = 0; s < 5; s++) {
    const i = Math.round(ia + (ib - ia) * (s + 0.5) / 5), c = compareSlice(map0, mapD, S, prof, i);
    for (const k in worst) worst[k] = Math.max(worst[k], c[k]);
  }
  ok(r.moves.length > 0 && worst.more === 0 && worst.less === 0,
    `${name}: Simulation = Wahrheit (abseits der Ränder zu viel ${worst.more.toFixed(2)} mm², zu wenig ${worst.less.toFixed(2)} mm²; mit Rändern ${worst.moreRaw.toFixed(2)} / ${worst.lessRaw.toFixed(2)} mm² je Schnitt, ${r.moves.length / STRIDE} Bewegungen)`);
  return { r, mapD, prof };
}

const T1 = Object.assign(defaultTool('flat', 3.175), { id: 't1', number: 1, fluteLength: 12, shankDiameter: 3.175, stickout: 18 });
const T2 = Object.assign(defaultTool('ball', 2), { id: 't2', number: 2, fluteLength: 12, shankDiameter: 3.175, stickout: 18 });
const reg = { regionAuto: false, xFrom: -30, xTo: -12, depthLimit: true, maxDepth: 5 };
let keep = null;
{
  const env = rotSetup(impeller(), defaultRotary(impeller()));
  keep = await check('Schruppen 3+1 (4 Seiten)', env, env.map, Object.assign(defaultRotOp('rotRough', T1), { sides: 4, stepdown: 4 }, reg), T1);
  keep.env = env;
  await check('Schruppen 3+1 (3 Seiten, schräg)', env, env.map, Object.assign(defaultRotOp('rotRough', T1), { sides: 3, angleStart: 20, stepdown: 4 }, reg), T1);
  await check('Adaptiv 4-Achs', env, env.map, Object.assign(defaultRotOp('rotAdaptive', T1), reg), T1);
  await check('Schruppen simultan', env, env.map, Object.assign(defaultRotOp('rotRoughSim', T1), reg), T1);
  await check('Umfang (Kugelfräser)', env, env.map, Object.assign(defaultRotOp('rotRadial', T2), { stepover: 1.2, stockAxial: 0.3, stepdown: 1.5 }, reg), T2);
  const pre = mapBefore(env, env.map, { pre: 0.3 });
  await check('Flanken (Kugelfräser)', env, pre, Object.assign(defaultRotOp('rotFlank', T2, 'alu'), { stepover: 0.6, pointStep: 0.2 }), T2);
}
{
  const raw = holePlate(), env = rotSetup(raw, { axis: 'x', flip: false, diameter: 44, stockRight: 0, stockLeft: 12, chuckD: 70, holderD: 16, accuracy: 0.2 });
  const walls = [[12, 10, 2.5], [12, 30, 2.5], [30, 20, 3.4], [48, 20, 4]], groups = new Int32Array(raw.length / 9);
  for (let t = 0; t < groups.length; t++) {
    const cx = (raw[t * 9] + raw[t * 9 + 3] + raw[t * 9 + 6]) / 3, cy = (raw[t * 9 + 1] + raw[t * 9 + 4] + raw[t * 9 + 7]) / 3;
    const zs = [raw[t * 9 + 2], raw[t * 9 + 5], raw[t * 9 + 8]], vert = Math.max(...zs) - Math.min(...zs) > 0.5;
    const w = walls.findIndex(([x, y, r]) => vert && Math.abs(Math.hypot(cx - x, cy - y) - r) < 0.2);
    groups[t] = w >= 0 ? w + 1 : 100 + t;
  }
  const holes = findRadialHoles(env.pl.pos, groups, env.xPartR).filter((h) => h.internal);
  const map = mapBefore(env, env.map, { pre: 0 });
  const D5 = Object.assign(defaultTool('drill', 5), { id: 'd5', diameter: 5, angle: 118, fluteLength: 25, stickout: 30, shankDiameter: 5 });
  const F3 = Object.assign(defaultTool('flat', 3), { id: 'f3', diameter: 3, fluteLength: 12, stickout: 25, shankDiameter: 3 });
  await check('Bohren 4-Achs', env, map, Object.assign(defaultRotOp('rotDrill', D5), { rHoles: holes.filter((h) => Math.abs(h.r - 2.5) < 0.01), cycle: 'peck', peck: 3, breakthrough: 0.5, feed: 150 }), D5);
  await check('Helix 4-Achs', env, map, Object.assign(defaultRotOp('rotBore', F3), { rHoles: holes.filter((h) => Math.abs(h.r - 3.4) < 0.01), feed: 400 }), F3);
}
{
  const N = 72, out = [];
  for (const [xa, xb, r] of [[0, 30, 3]]) for (let k = 0; k < N; k++) {
    const a0 = k / N * 2 * Math.PI, a1 = (k + 1) / N * 2 * Math.PI, P = (x, a) => [x, r * Math.cos(a), r * Math.sin(a)];
    out.push(...P(xa, a0), ...P(xb, a0), ...P(xb, a1), ...P(xa, a0), ...P(xb, a1), ...P(xa, a1), xa, 0, 0, ...P(xa, a1), ...P(xa, a0), xb, 0, 0, ...P(xb, a0), ...P(xb, a1));
  }
  const env = rotSetup(Float32Array.from(out), { axis: 'x', flip: false, diameter: 6, stockRight: 0, stockLeft: 12, chuckD: 70, holderD: 16, accuracy: 0.2 });
  const V = Object.assign(defaultTool('vbit', 3.175), { id: 'v60', angle: 60, tipDiameter: 0, diameter: 3.175, fluteLength: 6, stickout: 15, shankDiameter: 3.175 });
  await check('Gewinde 4-Achs (V-Fräser)', env, env.map, defaultRotOp('rotThread', V), V);
  const P = Object.assign(defaultTool('flat', 2), { id: 'p2', diameter: 2, fluteLength: 8, stickout: 20, shankDiameter: 3 });
  await check('Abstechen', env, env.map, defaultRotOp('rotPart', P), P);
}

// Bild: Spalten nur im geänderten X-Bereich neu = alle neu; jeder Abschnitt mit geändertem Netz wird erkannt
{
  const { r, mapD, prof, env } = keep;
  const half = Math.floor(r.A.length / 2), m1 = withGaps(env.map, 4);
  m1.run(r.moves.subarray(0, half * STRIDE), r.A.subarray(0, half), prof);
  const C1 = radColumns(m1, 2, 2), dr = Math.max(0.05, Math.min(C1.dx, C1.r0 * C1.dth));
  const k0 = half - 1, start = [r.moves[k0 * STRIDE + 1], r.moves[k0 * STRIDE + 2], r.moves[k0 * STRIDE + 3], r.A[k0]];
  const step = Math.min(r.A.length - half, 400);
  const m2 = m1.clone(); m2.run(r.moves.subarray(half * STRIDE, (half + step) * STRIDE), r.A.subarray(half, half + step), prof, start);
  let xa = start[0], xb = start[0];
  for (let k = half; k < half + step; k++) { const x = r.moves[k * STRIDE + 1]; xa = Math.min(xa, x); xb = Math.max(xb, x); }
  const Cp = radColumns(m2, 2, 2, C1, [xa - prof.R, xb + prof.R]), Cf = radColumns(m2, 2, 2);
  const same = (a, b) => a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  ok(same(Cp.R, Cf.R) && same(Cp.GN, Cf.GN) && same(Cp.GA, Cf.GA), `Bild: Spalten nur im geänderten Bereich (X ${xa.toFixed(1)} … ${xb.toFixed(1)}) neu berechnet = alle neu (bitgenau)`);
  const list = new Set(changedChunks(Cp, C1));
  let missed = 0, changed = 0;
  const key = (g) => Buffer.from(g.pos.buffer).toString('base64') + '|' + Buffer.from(g.idx.buffer).toString('base64');
  for (let c = 0; c < chunkCount(C1); c++) { const d = key(radChunkMesh(C1, c, dr)) !== key(radChunkMesh(Cf, c, dr)); if (d) { changed++; if (!list.has(c)) missed++; } }
  ok(changed > 0 && missed === 0 && list.size < chunkCount(C1) / 2, `Bild: alle ${changed} geänderten Abschnitte erkannt (neu gebaut ${list.size} von ${chunkCount(C1)})`);
  // Nähte: Punkte gleicher Lage verschiedener Abschnitte haben dieselbe Normale; offene Kanten nur an der Achse (r < dr)
  const C = radColumns(mapD, 2, 2), id = new Map(), nrm = new Map(), E = new Map();
  let badN = 0;
  for (let c = 0; c < chunkCount(C); c++) {
    const g = radChunkMesh(C, c, dr), loc = [];
    for (let v = 0; v < g.pos.length / 3; v++) {
      const k = g.pos[3 * v] + ',' + g.pos[3 * v + 1] + ',' + g.pos[3 * v + 2], nk = g.nrm[3 * v] + ',' + g.nrm[3 * v + 1] + ',' + g.nrm[3 * v + 2];
      if (!id.has(k)) { id.set(k, id.size); nrm.set(k, nk); } else if (nrm.get(k) !== nk) badN++;
      loc.push([id.get(k), Math.hypot(g.pos[3 * v + 1], g.pos[3 * v + 2])]);
    }
    for (let t = 0; t < g.idx.length; t += 3) for (let e = 0; e < 3; e++) {
      const [a, ra] = loc[g.idx[t + e]], [b, rb] = loc[g.idx[t + (e + 1) % 3]], k = a < b ? a + '_' + b : b + '_' + a;
      const o = E.get(k); if (o) o[0]++; else E.set(k, [1, Math.max(ra, rb)]);
    }
  }
  let open = 0; for (const [n, r] of E.values()) if (n === 1 && r > dr) open++;
  ok(badN === 0 && open === 0, `Bild: Abschnitte ohne Nähte (${id.size} Punkte, ${badN} abweichende Normalen, ${open} offene Kanten abseits der Achse)`);
}
process.exit(fails ? 1 : 0);
