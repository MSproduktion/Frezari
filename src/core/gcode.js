// G-Code lesen (für Rückprüfung des Postprozessors und zum Simulieren fremder Dateien).
// Unterstützt G0/G1/G2/G3 (XY-Ebene), G4 (Verweilen), G90/G91, G20/G21, T/M6, S, F. G53/G28 werden als
// Rückzug nach oben gewertet.

import { MOVE, STRIDE } from './toolpath.js';

// Bewegungsliste mit Drehachse (A in Grad je Bewegung); gleiche Punkte werden übersprungen, reine A-Drehung nicht
class APath {
  constructor() { this.m = []; this.A = []; this.n = 0; this.x = NaN; this.y = NaN; this.z = NaN; this.a = 0; }
  push(type, x, y, z, f = 0, a = this.a) {
    if (type !== MOVE.DWELL && type !== MOVE.SPINDLE && Math.abs(x - this.x) < 1e-6 && Math.abs(y - this.y) < 1e-6 && Math.abs(z - this.z) < 1e-6 && Math.abs(a - this.a) < 1e-6) return;
    this.m.push(type, x, y, z, f); this.A.push(a); this.n++; this.x = x; this.y = y; this.z = z; this.a = a;
  }
  result() { return Float64Array.from(this.m); }
}

export function parseGcode(text, { safeZ = 50, arcTol = 0.005 } = {}) {
  const pb = new APath();
  let x = 0, y = 0, z = safeZ, f = 0, motion = 0, abs = true, scale = 1, a = 0, hasA = false;
  const tools = [];
  const errors = [];
  let lineNo = 0;
  let curTool = null;
  const segments = []; // {tool, start, end (Bewegungsindex)}
  const startSeg = () => { segments.push({ tool: curTool, start: pb.n, rpm: 0 }); };
  startSeg();
  for (let raw of text.split(/\r?\n/)) {
    lineNo++;
    let s = raw.replace(/\(.*?\)/g, '').replace(/;.*/, '').trim().toUpperCase();
    if (!s || s === '%') continue;
    const words = [...s.matchAll(/([A-Z])\s*([-+]?\d*\.?\d+(?:\.\d*)?)/g)].map(m => [m[1], parseFloat(m[2])]);
    const W = {};
    const gs = [];
    for (const [k, v] of words) { if (k === 'G') gs.push(v); else if (k === 'M') (W.M = W.M || []).push(v); else W[k] = v; }
    let machineCoords = false, home = false;
    if (/\bSUPA\b/.test(s)) machineCoords = true;   // Siemens: SUPA = Maschinenkoordinaten (wie G53)
    for (const g of gs) {
      if (g === 0 || g === 1 || g === 2 || g === 3) motion = g;
      else if (g === 90) abs = true;
      else if (g === 91) abs = false;
      else if (g === 20) scale = 25.4;
      else if (g === 21) scale = 1;
      else if (g === 53) machineCoords = true;
      else if (g === 28) home = true;
    }
    // G92.4 A… R0 (Carvera): A auf den Winkel fahren und den Zähler setzen
    if (gs.some(g => Math.abs(g - 92.4) < 1e-6)) { if (W.A !== undefined) { a = W.A; hasA = true; pb.push(MOVE.RAPID, x, y, z, 0, a); } continue; }
    if (W.M && W.M.includes(6)) {
      const t = W.T !== undefined ? W.T : NaN;
      curTool = t; tools.push(t);
      startSeg();
    } else if (W.T !== undefined && !W.M) { curTool = W.T; }
    if (W.S !== undefined) segments[segments.length - 1].rpm = W.S;
    if (W.F !== undefined) f = W.F * scale;
    // G4 = Verweilen: X/P/F sind dort Sekunden (Fanuc „G4 X1.5“), keine Koordinaten
    if (gs.includes(4)) continue;
    if (home || machineCoords) {
      // Maschinenkoordinaten: als Rückzug auf sichere Höhe behandeln
      if (W.Z !== undefined || home) { z = safeZ; pb.push(MOVE.RAPID, x, y, z, 0, a); }
      continue;
    }
    const has = W.X !== undefined || W.Y !== undefined || W.Z !== undefined || W.A !== undefined;
    if (!has) continue;
    const nx = W.X !== undefined ? (abs ? W.X * scale : x + W.X * scale) : x;
    const ny = W.Y !== undefined ? (abs ? W.Y * scale : y + W.Y * scale) : y;
    const nz = W.Z !== undefined ? (abs ? W.Z * scale : z + W.Z * scale) : z;
    const na = W.A !== undefined ? (abs ? W.A : a + W.A) : a;
    if (W.A !== undefined) hasA = true;
    if (motion === 0) pb.push(MOVE.RAPID, nx, ny, nz, 0, na);
    else if (motion === 1) {
      if (f <= 0) errors.push(`Zeile ${lineNo}: Vorschub fehlt`);
      const type = (nx === x && ny === y && nz < z && na === a) ? MOVE.PLUNGE : MOVE.CUT;
      pb.push(type, nx, ny, nz, f, na);
    } else {
      // Bogen
      const cw = motion === 2;
      let cx, cy;
      if (W.I !== undefined || W.J !== undefined) { cx = x + (W.I || 0) * scale; cy = y + (W.J || 0) * scale; }
      else if (W.R !== undefined) {
        const r = W.R * scale, dx = nx - x, dy = ny - y, d = Math.hypot(dx, dy);
        if (d < 1e-9 || d > 2 * Math.abs(r) + 1e-6) { errors.push(`Zeile ${lineNo}: Bogenradius ungültig`); x = nx; y = ny; z = nz; continue; }
        const hh = Math.sqrt(Math.max(0, r * r - d * d / 4));
        const sgn = (cw ? 1 : -1) * (r > 0 ? 1 : -1);
        cx = (x + nx) / 2 + sgn * hh * dy / d; cy = (y + ny) / 2 - sgn * hh * dx / d;
      } else { errors.push(`Zeile ${lineNo}: Bogen ohne I/J/R`); x = nx; y = ny; z = nz; continue; }
      const r0 = Math.hypot(x - cx, y - cy), r1 = Math.hypot(nx - cx, ny - cy);
      if (Math.abs(r0 - r1) > 0.005) errors.push(`Zeile ${lineNo}: Bogen-Endpunkt liegt nicht auf dem Kreis (${(r0 - r1).toFixed(3)} mm)`);
      let a0 = Math.atan2(y - cy, x - cx), a1 = Math.atan2(ny - cy, nx - cx);
      let sweep = a1 - a0;
      if (cw) { while (sweep >= -1e-9) sweep -= 2 * Math.PI; } else { while (sweep <= 1e-9) sweep += 2 * Math.PI; }
      if (Math.hypot(nx - x, ny - y) < 1e-9) sweep = cw ? -2 * Math.PI : 2 * Math.PI;
      const step = Math.max(0.01, 2 * Math.acos(Math.max(-1, 1 - arcTol / Math.max(r0, 1e-6))));
      const n = Math.max(2, Math.ceil(Math.abs(sweep) / step));
      for (let k = 1; k <= n; k++) {
        const a = a0 + sweep * k / n;
        pb.push(MOVE.CUT, cx + r0 * Math.cos(a), cy + r0 * Math.sin(a), z + (nz - z) * k / n, f);
      }
    }
    x = nx; y = ny; z = nz; a = na;
  }
  for (let i = 0; i < segments.length; i++) segments[i].end = i + 1 < segments.length ? segments[i + 1].start : pb.n;
  return { moves: pb.result(), A: hasA ? Float64Array.from(pb.A) : null, tools, errors, segments: segments.filter(s => s.end > s.start) };
}

void STRIDE;
