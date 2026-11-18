// Dreiecksnetz als Datei: OBJ (Text, gemeinsame Eckpunkte) oder STL (binär). pos = [x,y,z]* je Dreieck, Einheit mm.

export function toOBJ(pos, name = 'Modell') {
  const ids = new Map(), V = [], F = [];
  const nt = (pos.length / 9) | 0;
  const r = (v) => Math.round(v * 1e4) / 1e4;   // 0,1 µm reicht; gleiche Punkte werden ein Eckpunkt
  for (let t = 0; t < nt; t++) {
    const f = [];
    for (let k = 0; k < 3; k++) {
      const o = t * 9 + k * 3, x = r(pos[o]), y = r(pos[o + 1]), z = r(pos[o + 2]), key = x + ' ' + y + ' ' + z;
      let id = ids.get(key);
      if (id === undefined) { id = ids.size + 1; ids.set(key, id); V.push('v ' + key); }
      f.push(id);
    }
    if (f[0] !== f[1] && f[1] !== f[2] && f[0] !== f[2]) F.push('f ' + f.join(' '));
  }
  return `# Frezari – ${name}\n# Einheit: mm\no ${name.replace(/\s+/g, '_')}\n` + V.join('\n') + '\n' + F.join('\n') + '\n';
}

export function toSTL(pos, name = 'Modell') {
  const nt = (pos.length / 9) | 0, buf = new ArrayBuffer(84 + nt * 50), dv = new DataView(buf);
  const head = `Frezari ${name}`.slice(0, 79);
  for (let i = 0; i < head.length; i++) dv.setUint8(i, head.charCodeAt(i) & 0x7f);
  dv.setUint32(80, nt, true);
  for (let t = 0; t < nt; t++) {
    const o = t * 9, b = 84 + t * 50;
    const ux = pos[o + 3] - pos[o], uy = pos[o + 4] - pos[o + 1], uz = pos[o + 5] - pos[o + 2];
    const vx = pos[o + 6] - pos[o], vy = pos[o + 7] - pos[o + 1], vz = pos[o + 8] - pos[o + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1;
    dv.setFloat32(b, nx / l, true); dv.setFloat32(b + 4, ny / l, true); dv.setFloat32(b + 8, nz / l, true);
    for (let k = 0; k < 9; k++) dv.setFloat32(b + 12 + k * 4, pos[o + k], true);
  }
  return buf;
}
