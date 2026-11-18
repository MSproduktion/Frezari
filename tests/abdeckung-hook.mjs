// Für „npm run test:schnell“: merkt sich, welche Funktionen ein Test wirklich ausführt (V8: aufgerufen ja/nein, etwa 10 %
// langsamer). Wird mit „node --import ./tests/abdeckung-hook.mjs“ geladen, nur wenn FW_ABDECKUNG gesetzt ist.
// Beim Beenden: Liste der Dateien unter src/ mit den Anfangs-/Endstellen aller aufgerufenen Funktionen.
import inspector from 'node:inspector';
import fs from 'node:fs';
import path from 'node:path';
import { isMainThread, threadId } from 'node:worker_threads';
import { fileURLToPath, pathToFileURL } from 'node:url';

const dir = process.env.FW_ABDECKUNG;
if (dir && isMainThread) {
  const src = pathToFileURL(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src')).href + '/';
  const s = new inspector.Session();
  s.connect();
  s.post('Profiler.enable');
  s.post('Profiler.startPreciseCoverage', { callCount: false, detailed: false });   // nur „aufgerufen ja/nein“: ~10 % langsamer (mit Zählern 4×)
  process.on('exit', () => {
    try {
      let res = null;
      s.post('Profiler.takePreciseCoverage', (e, r) => { res = r; });   // läuft im selben Thread sofort
      if (!res) return;
      const files = {};
      for (const sc of res.result) {
        if (!sc.url.startsWith(src)) continue;
        const rel = 'src/' + decodeURIComponent(sc.url.slice(src.length));
        const ran = files[rel] || (files[rel] = []);
        for (const f of sc.functions) { const r = f.ranges[0]; if (r && r.count > 0) ran.push([r.startOffset, r.endOffset]); }
      }
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${process.pid}-${threadId}.json`), JSON.stringify(files));
    } catch { /* ohne Aufzeichnung läuft der Test beim nächsten Mal einfach wieder */ }
  });
}
