// Unterkante als Tiefe ab Rohteil- bzw. Modell-Oberkante
import { heights } from '../src/core/ops.js';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const ctx = { stock: { zmin: -2, zmax: 52 }, modelBox: { zmin: 0, zmax: 50 } };
const h = (o) => heights(ctx, Object.assign({ topMode: 'stock', bottomDepth: 10 }, o)).bottom;
ok(h({ bottomMode: 'stockTop' }) === 42, 'Tiefe 10 ab Rohteil oben → Z 42');
ok(h({ bottomMode: 'modelTop' }) === 40, 'Tiefe 10 ab Modell oben → Z 40');
ok(h({ bottomMode: 'value', bottom: 40 }) === 40 && h({ bottomMode: 'model' }) === 0 && h({ bottomMode: 'stock' }) === -2, 'bisherige Arten unverändert');
process.exit(fails ? 1 : 0);
