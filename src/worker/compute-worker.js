// Rechen-Worker: hört sofort zu und lädt dann den Hauptteil (compute-main.js). Dessen Module warten beim Laden auf den
// Rechenkern (kern.wasm); Nachrichten, die vorher kommen, gingen im Browser sonst verloren – sie werden hier gesammelt
// und danach in derselben Reihenfolge abgearbeitet.
const early = [];
self.onmessage = (e) => { early.push(e); };
import('./compute-main.js').then(() => { for (const e of early.splice(0)) self.onmessage(e); });
