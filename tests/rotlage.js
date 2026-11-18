// 4-Achs-Einrichtung, Lage auf der Drehachse (seit 14.11.2026): freie Achse aus einer angeklickten Fläche (Zylinder →
// seine Achse, Planfläche → Stirnseite), Mitte aus dem Kreis, außermittig, Drehung um die Achse (Lage bei A0).
// Ohne die neuen Einstellungen muss die Lage genau wie vorher sein.
import { placeOnAxis, faceAxis, fitCircle2, axisBasis } from '../src/core/rotary.js';
import { rotSetup, placeOpt } from '../src/core/rotjob.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
// Zylinder Ø10 × 20 entlang +X, Mitte (0,0,0) – dazu ein Klotz seitlich (Umgrenzung ≠ Zylinderachse), dann schräg gelegt
const cyl = [], side = [], block = [];
const N = 48, R = 5;
for (let k = 0; k < N; k++) {
  const a0 = k / N * 2 * Math.PI, a1 = (k + 1) / N * 2 * Math.PI, P = (x, a) => [x, R * Math.cos(a), R * Math.sin(a)];
  side.push(...P(0, a0), ...P(20, a0), ...P(20, a1), ...P(0, a0), ...P(20, a1), ...P(0, a1));
  cyl.push(0, 0, 0, ...P(0, a1), ...P(0, a0), 20, 0, 0, ...P(20, a0), ...P(20, a1));   // Stirnseiten (links −X, rechts +X)
}
const box = (x0, x1, y0, y1, z0, z1) => { const q = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  for (const [a, b, c, d] of [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [3, 0, 4, 7]]) block.push(...q[a], ...q[b], ...q[c], ...q[a], ...q[c], ...q[d]); };
box(5, 15, 4, 9, -3, 3);   // Klotz oben auf dem Zylinder (+Y), Oberseite Normale +Y
// schräg legen: um Y 25°, um Z 40°, verschoben
const rotY = (p, a) => [p[0] * Math.cos(a) + p[2] * Math.sin(a), p[1], -p[0] * Math.sin(a) + p[2] * Math.cos(a)];
const rotZ = (p, a) => [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[0] * Math.sin(a) + p[1] * Math.cos(a), p[2]];
const tf = (arr) => { const o = new Float32Array(arr.length); for (let i = 0; i < arr.length; i += 3) { const q = rotZ(rotY([arr[i], arr[i + 1], arr[i + 2]], 25 * Math.PI / 180), 40 * Math.PI / 180); o[i] = q[0] + 3; o[i + 1] = q[1] - 2; o[i + 2] = q[2] + 5; } return o; };
const S = tf(side), all = tf([...side, ...cyl, ...block]);
const dTrue = rotZ(rotY([1, 0, 0], 25 * Math.PI / 180), 40 * Math.PI / 180);

// 1. Zylinderfläche → Achse
const fa = faceAxis(S);
const dd = Math.abs(fa.dir[0] * dTrue[0] + fa.dir[1] * dTrue[1] + fa.dir[2] * dTrue[2]);
ok(fa.kind === 'round' && dd > 0.99999, `Zylinderfläche: Achse erkannt (Abweichung ${(Math.acos(Math.min(1, dd)) * 180 / Math.PI).toFixed(4)}°)`);
const dir = fa.dir.map(v => v * Math.sign(fa.dir[0] * dTrue[0] + fa.dir[1] * dTrue[1] + fa.dir[2] * dTrue[2]));
// Mitte aus dem Kreis
const [, by, bz] = axisBasis('dir', dir), pts = [];
for (let i = 0; i < S.length; i += 3) pts.push([by[0] * S[i] + by[1] * S[i + 1] + by[2] * S[i + 2], bz[0] * S[i] + bz[1] * S[i + 1] + bz[2] * S[i + 2]]);
const c = fitCircle2(pts);
ok(c && Math.abs(c.r - R) < 1e-3, `Kreis durch die Fläche: Ø ${(2 * c.r).toFixed(4)} (soll 10)`);
// 2. Lage: Zylinder genau auf der Drehachse, Achse = X
for (const flip of [false, true]) {
  const pl = placeOnAxis(all, 'dir', flip, -0.5, { dir, center: c.c });
  const n = S.length / 3; let maxE = 0, x0 = Infinity, x1 = -Infinity;
  for (let i = 0; i < n; i++) { const Y = pl.pos[3 * i + 1], Z = pl.pos[3 * i + 2], X = pl.pos[3 * i]; maxE = Math.max(maxE, Math.abs(Math.hypot(Y, Z) - R)); x0 = Math.min(x0, X); x1 = Math.max(x1, X); }
  ok(maxE < 1e-3 && Math.abs(x1 - x0 - 20) < 1e-3, `${flip ? 'umgedreht: ' : ''}Zylinder liegt auf der Drehachse (Radius-Fehler ${maxE.toFixed(5)} mm, Länge ${(x1 - x0).toFixed(3)})`);
  ok(Math.abs(pl.xmax + 0.5) < 1e-6, `${flip ? 'umgedreht: ' : ''}Teil-Ende rechts bei −0,5`);
  // ohne Mitte: Umgrenzung (Klotz zieht die Mitte weg) → Zylinder nicht mittig
  const pb = placeOnAxis(all, 'dir', flip, -0.5, { dir });
  let e2 = 0; for (let i = 0; i < n; i++) e2 = Math.max(e2, Math.abs(Math.hypot(pb.pos[3 * i + 1], pb.pos[3 * i + 2]) - R));
  ok(e2 > 1, `${flip ? 'umgedreht: ' : ''}ohne „Mitte aus Fläche“ läge der Zylinder außermittig (${e2.toFixed(2)} mm) – darum die Mitte`);
}
// 3. Planfläche → Stirnseite: rechte Stirnseite (Normale +X des Zylinders) wird rechts
const endR = tf(cyl.slice(9, 18).concat(...Array.from({ length: N - 1 }, (_, k) => cyl.slice((k + 1) * 18 + 9, (k + 1) * 18 + 18))));
const fp = faceAxis(endR);
ok(fp.kind === 'plane' && fp.dir[0] * dTrue[0] + fp.dir[1] * dTrue[1] + fp.dir[2] * dTrue[2] > 0.99999, 'Planfläche: Normale = Achsrichtung (wird rechte Stirnseite)');
// 4. Drehung um die Achse: Oberseite des Klotzes (Normale +Y im Ausgangsteil) nach oben
const pl0 = placeOnAxis(all, 'dir', false, 0, { dir, center: c.c });
const nUp = (pl) => { const B = pl.basis; const n0 = rotZ(rotY([0, 1, 0], 25 * Math.PI / 180), 40 * Math.PI / 180); return [B[1][0] * n0[0] + B[1][1] * n0[1] + B[1][2] * n0[2], B[2][0] * n0[0] + B[2][1] * n0[1] + B[2][2] * n0[2]]; };
const [ny, nz] = nUp(pl0), ang = Math.atan2(ny, nz) * 180 / Math.PI;
const pl1 = placeOnAxis(all, 'dir', false, 0, { dir, center: c.c, angle: ang });
// höchster Punkt des Klotzes: liegt jetzt genau über der Achse (Y ≈ 0)
let top = -Infinity, ytop = 0; const nb = block.length / 3, off0 = (side.length + cyl.length) / 3;
for (let i = off0; i < off0 + nb; i++) if (pl1.pos[3 * i + 2] > top + 1e-9) { top = pl1.pos[3 * i + 2]; }
let ys = []; for (let i = off0; i < off0 + nb; i++) if (Math.abs(pl1.pos[3 * i + 2] - top) < 1e-4) ys.push(pl1.pos[3 * i + 1]);
const ymid = (Math.min(...ys) + Math.max(...ys)) / 2;
ok(Math.abs(top - 9) < 1e-3 && Math.abs(ymid) < 1e-3, `Drehung ${ang.toFixed(2)}°: Klotz-Oberseite liegt bei A0 oben (Z ${top.toFixed(3)}, Mitte Y ${ymid.toFixed(4)})`);
// 5. außermittig
const po = placeOnAxis(all, 'dir', false, 0, { dir, center: c.c, off: [2, -1] });
let eo = 0; for (let i = 0; i < S.length / 3; i++) eo = Math.max(eo, Math.abs(Math.hypot(po.pos[3 * i + 1] - 2, po.pos[3 * i + 2] + 1) - R));
ok(eo < 1e-3, `Außermittig Y 2 / Z −1: Zylindermitte bei (2, −1) (${eo.toFixed(5)})`);
// außermittig gilt bei A0 – auch wenn das Teil um die Achse gedreht ist
const pa = placeOnAxis(all, 'dir', false, 0, { dir, center: c.c, off: [0, 1.5], angle: 90 });
let ea = 0; for (let i = 0; i < S.length / 3; i++) ea = Math.max(ea, Math.abs(Math.hypot(pa.pos[3 * i + 1], pa.pos[3 * i + 2] - 1.5) - R));
ok(ea < 1e-3, `Außermittig Z 1,5 bei Drehung 90°: Zylindermitte 1,5 über der Achse (${ea.toFixed(5)})`);
// 6. ohne neue Einstellungen genau wie vorher (Achse x/y/z, umgedreht)
const old = (pos, axis, flip, xr) => { const n = pos.length / 3, out = new Float32Array(pos.length); for (let i = 0; i < n; i++) { const x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2]; let X, Y, Z; if (axis === 'x') { X = x; Y = y; Z = z; } else if (axis === 'y') { X = y; Y = z; Z = x; } else { X = z; Y = x; Z = y; } if (flip) { X = -X; Y = -Y; } out[3 * i] = X; out[3 * i + 1] = Y; out[3 * i + 2] = Z; }
  let x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let i = 0; i < n; i++) { x1 = Math.max(x1, out[3 * i]); y0 = Math.min(y0, out[3 * i + 1]); y1 = Math.max(y1, out[3 * i + 1]); z0 = Math.min(z0, out[3 * i + 2]); z1 = Math.max(z1, out[3 * i + 2]); }
  for (let i = 0; i < n; i++) { out[3 * i] += xr - x1; out[3 * i + 1] -= (y0 + y1) / 2; out[3 * i + 2] -= (z0 + z1) / 2; } return out; };
let same = true;
for (const axis of ['x', 'y', 'z']) for (const flip of [false, true]) { const a = placeOnAxis(all, axis, flip, -0.5).pos, b = old(all, axis, flip, -0.5), d = placeOnAxis(all, axis, flip, -0.5, placeOpt({ axis })).pos; for (let i = 0; i < a.length; i++) if (a[i] !== b[i] || a[i] !== d[i]) { same = false; break; } }
ok(same, 'ohne neue Einstellungen: Lage genau wie vorher (alle Achsen, umgedreht)');
// 7. rotSetup nimmt die Einstellungen
const env = rotSetup(all, { axis: 'dir', dir, center: c.c, flip: false, diameter: 30, stockRight: 0.5, stockLeft: 12, chuckD: 70, holderD: 16, accuracy: 0.2 });
let e7 = 0; for (let i = 0; i < S.length / 3; i++) e7 = Math.max(e7, Math.abs(Math.hypot(env.pl.pos[3 * i + 1], env.pl.pos[3 * i + 2]) - R));
ok(e7 < 1e-3 && Math.abs(env.xPartR + 0.5) < 1e-6, `Einrichtung (rotSetup): freie Achse und Mitte wirken (${e7.toFixed(5)} mm)`);
console.log(fails ? `\n${fails} FEHLER` : '\nLage auf der Drehachse: alles bestanden.');
process.exit(fails ? 1 : 0);
