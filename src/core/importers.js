// Modell-Import: STL (binär/ASCII), OBJ. STEP/IGES laufen über occt-import-js (eigener Worker).
// Ergebnis: { pos: Float32Array (9 Werte je Dreieck), faceIds: Int32Array|null }

export function parseSTL(buf) {
  const u8 = new Uint8Array(buf);
  const dv = new DataView(buf);
  if (u8.length >= 84) {
    const nt = dv.getUint32(80, true);
    if (84 + nt * 50 === u8.length) {
      const pos = new Float32Array(nt * 9);
      let o = 84;
      for (let t = 0; t < nt; t++) {
        o += 12;
        for (let k = 0; k < 9; k++) { pos[t * 9 + k] = dv.getFloat32(o, true); o += 4; }
        o += 2;
      }
      return { pos, faceIds: null };
    }
  }
  const txt = new TextDecoder().decode(u8);
  const nums = [];
  const re = /vertex\s+([-+\d.eE]+)\s+([-+\d.eE]+)\s+([-+\d.eE]+)/g;
  let m;
  while ((m = re.exec(txt))) nums.push(+m[1], +m[2], +m[3]);
  if (!nums.length) throw new Error('STL-Datei enthält keine Dreiecke.');
  return { pos: new Float32Array(nums.slice(0, Math.floor(nums.length / 9) * 9)), faceIds: null };
}

export function parseOBJ(buf) {
  const txt = typeof buf === 'string' ? buf : new TextDecoder().decode(new Uint8Array(buf));
  const v = [];
  const out = [];
  const faceIds = [];
  let group = 0;
  for (const line of txt.split(/\r?\n/)) {
    const s = line.trim();
    if (s.startsWith('v ')) { const p = s.split(/\s+/); v.push([+p[1], +p[2], +p[3]]); }
    else if (s.startsWith('g ') || s.startsWith('o ')) group++;
    else if (s.startsWith('f ')) {
      const idx = s.split(/\s+/).slice(1).map(t => { const i = parseInt(t.split('/')[0], 10); return i < 0 ? v.length + i : i - 1; });
      for (let k = 1; k + 1 < idx.length; k++) {
        const a = v[idx[0]], b = v[idx[k]], c = v[idx[k + 1]];
        if (!a || !b || !c) continue;
        out.push(...a, ...b, ...c);
        faceIds.push(group);
      }
    }
  }
  if (!out.length) throw new Error('OBJ-Datei enthält keine Flächen.');
  return { pos: new Float32Array(out), faceIds: null };
}

// occt-import-js Ergebnis -> Dreiecke + echte CAD-Flächen-Nummern
export function fromOcct(res) {
  if (!res || !res.success) throw new Error('STEP/IGES-Datei konnte nicht gelesen werden.');
  const out = [], ids = [];
  let faceBase = 0;
  for (const m of res.meshes) {
    const P = m.attributes.position.array, I = m.index.array;
    const nTri = I.length / 3;
    const triFace = new Int32Array(nTri).fill(-1);
    let maxF = -1;
    if (m.brep_faces) m.brep_faces.forEach((f, fi) => { for (let t = f.first; t <= f.last; t++) triFace[t] = fi; maxF = Math.max(maxF, fi); });
    for (let t = 0; t < nTri; t++) {
      for (let k = 0; k < 3; k++) { const vi = I[t * 3 + k]; out.push(P[vi * 3], P[vi * 3 + 1], P[vi * 3 + 2]); }
      ids.push(triFace[t] >= 0 ? faceBase + triFace[t] : -1);
    }
    faceBase += maxF + 1;
  }
  return { pos: new Float32Array(out), faceIds: Int32Array.from(ids) };
}

// Flächengruppen für Netze ohne CAD-Flächen: benachbarte Dreiecke mit ähnlicher Normale
export function computeFaceGroups(pos, angleDeg = 20) {
  const nt = pos.length / 9;
  const key = (x, y, z) => `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
  const vid = new Map();
  const tv = new Int32Array(nt * 3);
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
    const o = t * 9 + k * 3;
    const s = key(pos[o], pos[o + 1], pos[o + 2]);
    let id = vid.get(s); if (id === undefined) { id = vid.size; vid.set(s, id); }
    tv[t * 3 + k] = id;
  }
  const normals = new Float32Array(nt * 3);
  for (let t = 0; t < nt; t++) {
    const o = t * 9;
    const ux = pos[o + 3] - pos[o], uy = pos[o + 4] - pos[o + 1], uz = pos[o + 5] - pos[o + 2];
    const vx = pos[o + 6] - pos[o], vy = pos[o + 7] - pos[o + 1], vz = pos[o + 8] - pos[o + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    normals[t * 3] = nx / l; normals[t * 3 + 1] = ny / l; normals[t * 3 + 2] = nz / l;
  }
  // Kanten -> Dreiecke
  const edges = new Map();
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
    const a = tv[t * 3 + k], b = tv[t * 3 + (k + 1) % 3];
    const e = a < b ? a * 4194304 + b : b * 4194304 + a;
    const l = edges.get(e); if (l) l.push(t); else edges.set(e, [t]);
  }
  const cosT = Math.cos(angleDeg * Math.PI / 180);
  const group = new Int32Array(nt).fill(-1);
  let g = 0;
  const stack = [];
  for (let s = 0; s < nt; s++) {
    if (group[s] >= 0) continue;
    group[s] = g; stack.push(s);
    while (stack.length) {
      const t = stack.pop();
      for (let k = 0; k < 3; k++) {
        const a = tv[t * 3 + k], b = tv[t * 3 + (k + 1) % 3];
        const e = a < b ? a * 4194304 + b : b * 4194304 + a;
        for (const u of edges.get(e)) {
          if (group[u] >= 0) continue;
          const d = normals[t * 3] * normals[u * 3] + normals[t * 3 + 1] * normals[u * 3 + 1] + normals[t * 3 + 2] * normals[u * 3 + 2];
          if (d >= cosT) { group[u] = g; stack.push(u); }
        }
      }
    }
    g++;
  }
  return group;
}

export function meshBounds(pos) {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  return { xmin: x0, ymin: y0, zmin: z0, xmax: x1, ymax: y1, zmax: z1 };
}

// Modell drehen (90°-Schritte) und verschieben
export function transformMesh(pos, { rx = 0, ry = 0, rz = 0, scale = 1 } = {}) {
  const out = new Float32Array(pos.length);
  const rad = (d) => d * Math.PI / 180;
  const cx = Math.cos(rad(rx)), sx = Math.sin(rad(rx)), cy = Math.cos(rad(ry)), sy = Math.sin(rad(ry)), cz = Math.cos(rad(rz)), sz = Math.sin(rad(rz));
  for (let i = 0; i < pos.length; i += 3) {
    let x = pos[i] * scale, y = pos[i + 1] * scale, z = pos[i + 2] * scale;
    let t;
    t = y * cx - z * sx; z = y * sx + z * cx; y = t;
    t = x * cy + z * sy; z = -x * sy + z * cy; x = t;
    t = x * cz - y * sz; y = x * sz + y * cz; x = t;
    out[i] = Math.round(x * 1e6) / 1e6; out[i + 1] = Math.round(y * 1e6) / 1e6; out[i + 2] = Math.round(z * 1e6) / 1e6;
  }
  // Dreiecksumlauf bei Spiegelung nicht nötig (nur Drehungen)
  return out;
}
