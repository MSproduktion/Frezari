// 4-Achs (Drehachse A) in der Oberfläche: Bahnen im Teilrahmen zeigen, Simulation mit kreisendem Werkzeug und
// Prüfergebnis. Der Rechenkern steht in core/rotjob.js und core/rotary.js.
import { STRIDE, MOVE, partDist } from '../core/toolpath.js';
import { SimPlayer } from './sim.js';
import { SETTINGS } from './settings.js';

export const rotOn = (p) => !!(p && p.rotary && p.rotary.on);

// Maschinenpunkt (x, y, z) bei A = a (Grad) -> Teilrahmen: Rx(−a)
export function toPart(x, y, z, aDeg) {
  const a = -aDeg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return [x, c * y - s * z, s * y + c * z];
}
// Bahnen für die Anzeige in den Teilrahmen umrechnen; Drehungen über 2° werden unterteilt (Bogen um das Teil)
// lift: Anzeige an der Kugelmitte statt an der Spitze (Kugelfräser beim Flankenschlichten): Die Spitze wandert mit der Neigung
// des Fräsers neben der Fläche her und sieht unruhig aus, die Kugelmitte liegt immer glatt im Abstand R über der Fläche.
export function toPartFrame(moves, A, lift = 0) {
  if (!moves || !A) return moves;
  const out = [];
  let px = moves[1], py = moves[2], pz = moves[3], pa = A[0];
  for (let k = 0, o = 0; o < moves.length; o += STRIDE, k++) {
    const t = moves[o], x = moves[o + 1], y = moves[o + 2], z = moves[o + 3], f = moves[o + 4], a = A[k];
    const n = Math.max(1, Math.ceil(Math.abs(a - pa) / 2));
    for (let s = 1; s <= n; s++) {
      const u = s / n, q = toPart(px + (x - px) * u, py + (y - py) * u, pz + (z - pz) * u + lift, pa + (a - pa) * u);
      out.push(t, q[0], q[1], q[2], f);
    }
    px = x; py = y; pz = z; pa = a;
  }
  return Float32Array.from(out);
}

// Laufzeit je Bewegung (s) wie rotaryStats: Eilgang XYZ 3000 mm/min bzw. A 2400 °/min, Vorschub für den Weg am Teil (d)
function moveTime(t, L, da, d, f) {
  if (t === MOVE.DWELL) return f;
  if (t === MOVE.SPINDLE) return 0;
  if (t === MOVE.RAPID) return Math.max(L / 3000, da / 2400) * 60;
  return d / Math.max(1, f) * 60;
}

// Simulation 4-Achs: Werkzeug kreist im Teilrahmen um das stehende Teil; das Rohteil (Karte im Rechen-Worker) wird
// laufend nachgeführt.
export class RotSimPlayer extends SimPlayer {
  buildTimeline() {
    const { S, opStatus } = this.c;
    const segs = [];
    let t = 0, prev = null;
    for (const op of S.project.ops) {
      if (op.enabled === false) continue;
      const r = S.results.get(op.id);
      if (!r || !r.moves || !r.moves.length || !r.A || opStatus(op) !== 'fertig') continue;
      for (const pt of this.c.opParts(op, r)) {
        const mv = pt.moves, A = pt.A, n = mv.length / STRIDE;
        if (!n) continue;
        const tEnd = new Float64Array(n), t0 = t;
        let px = prev ? prev[0] : mv[1], py = prev ? prev[1] : mv[2], pz = prev ? prev[2] : mv[3], pa = prev ? prev[3] : A[0];
        for (let i = 0; i < n; i++) {
          const o = i * STRIDE, x = mv[o + 1], y = mv[o + 2], z = mv[o + 3], a = A[i];
          t += moveTime(mv[o], Math.hypot(x - px, y - py, z - pz), Math.abs(a - pa), partDist(px, py, pz, pa, x, y, z, a, (+pt.tool?.diameter || 0) / 2), mv[o + 4]);
          tEnd[i] = t; px = x; py = y; pz = z; pa = a;
        }
        segs.push({ op, tool: pt.tool, moves: mv, A, tEnd, t0, t1: t, start: prev || [mv[1], mv[2], mv[3], A[0]], id: op.id, ver: r.ver + ':' + r.setupVer, pre: r.info?.pre ?? null });   // wie beim Rechnen (Zwischenspeicher)
        prev = [px, py, pz, pa];
      }
    }
    this.timeline = segs; this.total = t;
    return segs.length > 0;
  }
  _initStock() {
    const w = this.c.S.worker;
    if (!w || !this.timeline) return false;
    // Bahnen einmal an den Rechner (Kopien – die Anzeige behält ihre)
    w.postMessage({ cmd: 'rotSimInit', chain: this.timeline.map(sg => ({ id: sg.id, ver: sg.ver, pre: sg.pre, tool: JSON.parse(JSON.stringify(sg.tool)), moves: sg.moves.slice(), A: sg.A.slice() })) });
    this.mode = 'material';
    this.seg = 0; this.mi = 0; this.time = 0; this.pos = null;
    this._req = this._req || 0;   // Zähler bleibt über Sitzungen: späte Antworten einer alten Sitzung passen nie zu einer neuen Anfrage
    this._pending = false; this._want = null; this._reached = null;
    this._ask(0, 0);
    return true;
  }
  // Rohteil-Stand anfordern (höchstens eine Anfrage gleichzeitig; die letzte gewünschte gewinnt)
  _ask(seg, mi) {
    this._want = [seg, mi];
    if (this._pending) return;
    const w = this.c.S.worker; if (!w) return;
    const [s, m] = this._want; this._want = null; this._pending = true;
    const reqId = ++this._req, jump = !!this._jump; this._jump = false;
    const prev = w.onRotSim;
    w.onRotSim = (msg) => {
      // Fehler im Rechner (reqId −1): Anfrage gilt als beantwortet, sonst bliebe die Simulation stehen
      if (msg.reqId === -1) { this._pending = false; w.onRotSim = prev; return; }
      if (msg.reqId !== reqId) return;
      this._pending = false; w.onRotSim = prev;
      // Sprung: Der Rechner rechnet vom nächsten Haltepunkt aus nach und schickt erst den Stand am Ziel (bis dahin bleibt das Bild)
      if (msg.mesh) {
        this._reached = [msg.rseg, msg.rmi];
        // Abschnitte nur übernehmen, wenn sie zum Stand der Anzeige passen (sonst beim nächsten Mal alles neu)
        if (this.v.simActive && this.mode === 'material' && (msg.mesh.reset || msg.mesh.ver - 1 === this.v.rotSimVer())) this.v.setRotSimChunks(msg.mesh);
        if (this._catching !== undefined) { this.c.status(this._catching); this._catching = undefined; }
      } else if (msg.left > 20000 && this._catching === undefined) {
        this._catching = document.getElementById('statustext')?.textContent || '';
        this.c.status(this.c.tr ? this.c.tr('Rohteil wird nachgerechnet …') : 'Rohteil wird nachgerechnet …');
      }
      if (this._want) this._ask(...this._want);
      else if (msg.behind) this._ask(this.seg, this.mi);   // Rechner ist noch nicht beim aktuellen Stand
    };
    // Auflösung: Spalten aus 2 × 2 Zellen der Karte (0,2 mm × 0,5°), „hohe Auflösung“ volles Raster (0,1 mm × 0,25°).
    // Gleich beim Abspielen und angehalten – sonst müsste beim Anhalten das ganze Bild neu gebaut werden.
    const f = SETTINGS.simHigh ? 1 : 2;
    w.postMessage({ cmd: 'rotSimTo', reqId, seg: s, mi: m, jump, f, have: this.v.simActive && this.mode === 'material' ? this.v.rotSimVer() : -1 });
  }
  advanceTo(T) {
    const tl = this.timeline; if (!tl) return;
    let curTool = null;
    while (this.seg < tl.length) {
      const sg = tl[this.seg], n = sg.moves.length / STRIDE;
      if (!this.pos) this.pos = sg.start.slice();
      if (this.mi >= n) { this.seg++; this.mi = 0; continue; }
      const o = this.mi * STRIDE, mv = sg.moves, tEnd = sg.tEnd[this.mi], tStart = this.mi > 0 ? sg.tEnd[this.mi - 1] : sg.t0;
      const x = mv[o + 1], y = mv[o + 2], z = mv[o + 3], a = sg.A[this.mi];
      curTool = sg;
      if (tEnd <= T) { this.pos = [x, y, z, a]; this.mi++; continue; }
      const f = tEnd > tStart ? Math.max(0, (T - tStart) / (tEnd - tStart)) : 1, p = this.pos;
      this._drawPos = [p[0] + (x - p[0]) * f, p[1] + (y - p[1]) * f, p[2] + (z - p[2]) * f, p[3] + (a - p[3]) * f];
      break;
    }
    this.time = T;
    if (curTool && curTool.tool !== this._shownTool) { this._shownTool = curTool.tool; this.v.setTool(curTool.tool); this.v.showTool(true); }
    if (this.pos) this._place(this._drawPos && this.seg < tl.length ? this._drawPos : this.pos);
    this._drawPos = null;
    this._ask(this.seg, this.mi);
    this._updBar();
  }
  // Zeitpunkt, bis zu dem das Werkzeug dem Rohteil im Bild höchstens voraus sein darf: Ende der Bewegung, die der Rechner als
  // Nächste abträgt (sonst käme die Wiedergabe in einer langen Bewegung nie weiter)
  _reachedTime() {
    const r = this._reached, tl = this.timeline;
    if (!r || !tl) return 0;
    if (r[0] >= tl.length) return this.total;
    const sg = tl[r[0]];
    return sg.tEnd[Math.min(r[1], sg.tEnd.length - 1)];
  }
  // Abspielen: Werkzeug und Rohteil bleiben beisammen – schafft der Rechner das Tempo nicht, wird langsamer gespielt
  // (statt dass das Werkzeug dem Rohteil davonläuft und das Bild ruckelt)
  _loop() {
    if (!this.playing) return;
    this._raf = requestAnimationFrame(() => {
      const now = performance.now();
      const dt = Math.min(0.1, (now - this._last) / 1000); this._last = now;
      let T = Math.min(this.total, this.time + dt * this.speed);
      const lim = this._reachedTime() + 0.15 * this.speed;
      if (T > lim) T = Math.max(this.time, lim);
      this.advanceTo(T);
      if (this.time >= this.total) { this.stop(); this.c.status('Simulation beendet.'); }
      this._loop();
    });
  }
  // Angehalten: Stand noch einmal im vollen Raster holen
  stop(silent) { super.stop(silent); if (this.timeline && this.mode === 'material') this._ask(this.seg, this.mi); }
  seek(T) {
    if (!this.timeline) return;
    if (T < this.time) { this.seg = 0; this.mi = 0; this.pos = null; this.time = 0; this._reached = null; }
    this._jump = true;
    this.advanceTo(T);
  }
  _place(p) { const q = toPart(p[0], p[1], p[2], p[3] || 0); this.v.setToolPos(q[0], q[1], q[2]); this.v.setToolRot(p[3] || 0); }
  showVerify(res) {
    this.stop(true);
    this.v.setRotSim(null);
    this.v.setRotSimChunks(res.stockChunks);
    this.v.setSimActive(true);
    this.c.S.simHidden = false; this.c.refreshTree?.();
    this._hidePaths(true);
    this.bar.hidden = true;
    this.mode = 'verify';
    this.timeline = null;
  }
  reset() { super.reset(); this.v.setRotSim(null); }
  renderPanel(el) {
    const { S, h, fmt, fmtTime, opStatus } = this.c;
    el.append(h('div', { class: 'ph' }, h('h2', {}, 'Simulation & Prüfung')));
    const body = h('div', { class: 'pbody' }); el.append(body);
    body.append(h('div', { class: 'btnrow' },
      h('button', { class: 'btn primary', onclick: () => this.start() }, '▶ Simulation'),
      h('button', { class: 'btn blue', onclick: () => this.c.verifyAll() }, 'Ergebnis prüfen'),
      h('button', { class: 'btn', onclick: () => this.c.computeAll() }, 'Alle rechnen')));
    const g = h('div', { class: 'grp' }, h('div', { class: 'gt' }, 'Ablauf'));
    let tot = 0;
    const kv = h('div', { class: 'kv' });
    for (const op of S.project.ops) {
      if (op.enabled === false) continue;
      const r = S.results.get(op.id), st = opStatus(op);
      if (!op.type.startsWith('rot')) continue;   // 3-Achs-Operation (gilt hier nicht)
      kv.append(h('span', {}, op.name), h('span', {}, st === 'fertig' ? fmtTime(r.stats.timeMin) : this.c.tr ? this.c.tr(st) : st));
      if (st === 'fertig') tot += r.stats.timeMin;
    }
    kv.append(h('span', { style: 'color:var(--text);font-weight:600' }, 'Gesamt (geschätzt)'), h('span', { style: 'font-weight:600' }, fmtTime(tot)));
    g.append(kv); body.append(g);
    const res = S.verify;
    if (!res || !res.rotary) {
      body.append(h('div', { class: 'note' }, '„Ergebnis prüfen“ rechnet alle 4-Achs-Operationen nach und meldet: Verletzung des Modells, Eilgänge im Material, Schaft oder Spannmutter am Material, Werkzeug am Futter.'));
      return;
    }
    const g2 = h('div', { class: 'grp' }, h('div', { class: 'gt' }, 'Prüfergebnis'));
    if (this.c.verifyFresh && !this.c.verifyFresh()) g2.append(h('div', { class: 'note warn' }, 'Seit der Prüfung wurde etwas geändert – bitte erneut „Ergebnis prüfen“.'));
    const by = (t) => res.events.filter(e => e.type === t);
    const rapid = by('eilgang'), shank = by('schaft'), chuck = by('futter');
    g2.append(h('div', { class: 'note ' + (res.gouge ? 'err' : 'ok') }, res.gouge ? `✗ Modell verletzt (max. ${fmt(res.gougeMax, 3)} mm).` : '✓ Keine Verletzung des Modells.'));
    g2.append(h('div', { class: 'note ' + (rapid.length ? 'err' : 'ok') }, rapid.length ? `✗ ${rapid.length} Eilgang/Eilgänge durch Material!` : '✓ Keine Eilgänge im Material.'));
    g2.append(h('div', { class: 'note ' + (shank.length ? 'err' : 'ok') }, shank.length ? `✗ Schaft oder Spannmutter berührt Material (${shank.length}×).` : '✓ Schaft und Spannmutter frei.'));
    g2.append(h('div', { class: 'note ' + (chuck.length ? 'err' : 'ok') }, chuck.length ? `✗ Werkzeug kommt ans Futter (${chuck.length}×).` : '✓ Futter frei.'));
    body.append(g2);
    const g3 = h('div', { class: 'grp' }, h('div', { class: 'gt' }, 'Je Operation'));
    const kv3 = h('div', { class: 'kv' });
    for (const p of res.perOp) kv3.append(h('span', {}, p.name), h('span', {}, `${fmt(p.removed / 1000, 2)} cm³${p.gouge ? ` · ✗ ${fmt(p.gouge, 3)} mm` : ''}`));
    g3.append(kv3); body.append(g3);
    const pts = [...res.perOp.filter(p => p.gougeAt).map(p => ({ txt: `Verletzung – ${p.name}`, at: p.gougeAt })), ...res.events.slice(0, 60).map(e => ({ txt: `${e.type === 'eilgang' ? 'Eilgang im Material' : e.type === 'futter' ? 'Futter' : 'Schaft/Mutter'} – ${e.opName}: X${fmt(e.x)} Y${fmt(e.y)} Z${fmt(e.z)} A${fmt(e.a)}`, at: [e.x, e.y, e.z, e.a] }))];
    if (pts.length) {
      const g4 = h('div', { class: 'grp' }, h('div', { class: 'gt' }, 'Stellen (anklicken zum Anzeigen)'));
      const list = h('div', { class: 'evlist' });
      const show = (p) => { const q = toPart(p[0], p[1], p[2], p[3] || 0); this.v.controls.target.set(q[0], q[1], q[2]); this.v.camera.position.set(q[0] + 25, q[1] - 35, q[2] + 30); this.v.controls.update(); this.v.render(); };
      for (const p of pts) list.append(h('div', { class: 'ev', onclick: () => show(p.at) }, p.txt));
      g4.append(list); body.append(g4);
    }
  }
}
