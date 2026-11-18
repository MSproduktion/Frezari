// Durchgangsbohrung oder Sackloch? (Prüfrunde 05.11.2026) Am Netz je Ringpunkt knapp unter dem Grund:
// im Material → Sackloch; darunter Hohlraum tiefer als max(1, 0,6 r) → durch (Bohrer darf um den Überlauf tiefer).
import { holeThrough } from '../src/core/ops2.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
// waagrechtes Quadrat (zwei Dreiecke) bei Höhe z, Kante a um (0,0); hole: Quadrat mit Loch → nur Rand-Streifen
const quad = (z, a) => [-a, -a, z, a, -a, z, a, a, z, -a, -a, z, a, a, z, -a, a, z];
const ring = (z, ri, a) => [
  // vier Streifen um ein quadratisches Loch der halben Kante ri
  -a, -a, z, a, -a, z, a, -ri, z, -a, -a, z, a, -ri, z, -a, -ri, z,
  -a, ri, z, a, ri, z, a, a, z, -a, ri, z, a, a, z, -a, a, z,
  -a, -ri, z, -ri, -ri, z, -ri, ri, z, -a, -ri, z, -ri, ri, z, -a, ri, z,
  ri, -ri, z, a, -ri, z, a, ri, z, ri, -ri, z, a, ri, z, ri, ri, z];
const hh = { cx: 0, cy: 0, r: 2, zmin: 8, zmax: 20, internal: true };
const ctx = (tris) => ({ meshPos: Float32Array.from(tris), modelBox: { zmin: 0, zmax: 20 } });
ok(!holeThrough(ctx([...quad(8, 10), ...quad(0, 10)]), hh), 'Grund mit vollem Material darunter: Sackloch');
ok(holeThrough(ctx([...ring(8, 4, 10), ...quad(3, 10), ...quad(0, 10)]), hh), 'unter dem Grund ein Hohlraum (Boden 5 mm tiefer): durch');
ok(!holeThrough(ctx([...ring(8, 4, 10), ...quad(7.5, 10), ...quad(0, 10)]), hh), 'Hohlraum nur 0,5 mm tief: Sackloch (Überlauf träfe den Boden)');
ok(holeThrough(ctx([...quad(0, 10)]), Object.assign({}, hh, { zmin: 0 })), 'bis zur Modell-Unterkante: durch');
ok(!holeThrough(ctx([...ring(8, 4, 10), ...quad(3, 10), ...quad(0, 10)]), Object.assign({}, hh, { internal: false })), 'Zapfen über Hohlraum: nicht durch');
// versetzte Stufe darüber verdeckt den Blick von oben, unten ist frei: trotzdem durch
ok(holeThrough(ctx([...quad(30, 10), ...ring(8, 4, 10)]), hh), 'unten offen (nur Fläche darüber): durch');
console.log(fails ? `${fails} FEHLER` : 'Durchgangs-Test bestanden.');
process.exit(fails ? 1 : 0);
