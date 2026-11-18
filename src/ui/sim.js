// Simulation (Abspielen mit Materialabtrag) und Anzeige der Prüfergebnisse
import { Grid } from '../core/grid.js';
import { StockSim, initialStock } from '../core/stocksim.js';
import { toolProfile, threadTeeth, threadGeometry } from '../core/tools.js';
import { STRIDE, MOVE } from '../core/toolpath.js';
import { ICON } from './icons.js';
import { SETTINGS, storeSettings } from './settings.js';

const BASE = [0.86, 0.63, 0.38];

// Gewinde je Bohrung/Zapfen (13.11.2026): Index der letzten Gewindebewegung und die Maße der Schraubenfläche
// (Innengewinde: Kamm = Kern-Ø D1, Grund = Nenn-Ø; Zapfen: Kamm = Nenn-Ø, Grund = Kern-Ø d3)
function threadMarks(op, tool, mv, holes) {
  holes = holes || []; if (!holes.length) return [];
  const acc = holes.map((hh, k) => ({ last: -1, zMin: Infinity, zMax: -Infinity, hh, k }));
  const n = mv.length / STRIDE;
  for (let i = 0; i < n; i++) {
    const o = i * STRIDE; if (mv[o] !== MOVE.THREAD) continue;
    let best = null, bd = Infinity;
    for (const t of acc) { const d = Math.hypot(mv[o + 1] - t.hh.cx, mv[o + 2] - t.hh.cy); if (d < bd) { bd = d; best = t; } }
    best.last = i; best.zMin = Math.min(best.zMin, mv[o + 3]); best.zMax = Math.max(best.zMax, mv[o + 3]);
  }
  const out = [], tt = threadTeeth(tool);
  for (const t of acc) {
    if (t.last < 0) continue;
    const G = threadGeometry(op, tool, !!t.hh.internal);
    out.push({ last: t.last, key: op.id + ':' + t.k, cx: t.hh.cx, cy: t.hh.cy, P: G.P, right: op.hand !== 'left',
      rCrest: t.hh.internal ? G.D1 / 2 : G.Dn / 2, rRoot: t.hh.internal ? G.Dn / 2 : G.d3 / 2,
      zTop: Math.min(t.hh.zmax, t.zMax + tt.toothH), zBot: t.zMin });
  }
  return out;
}

export class SimPlayer {
  constructor(viewer, ctx) {
    this.v = viewer; this.c = ctx;
    this.playing = false; this.speed = 20; this.time = 0; this.total = 0;
    this.timeline = null; this.mode = 'material';
    this.bar = document.getElementById('simbar');
    this._raf = null;
  }
  // ---------- Zeitachse ----------
  buildTimeline() {
    const { S, getTool, opStatus } = this.c;
    const segs = [];
    let t = 0;
    let prev = null;
    for (const op of S.project.ops) {
      if (op.enabled === false) continue;
      const r = S.results.get(op.id);
      if (!r || !r.moves || !r.moves.length || opStatus(op) !== 'fertig') continue;
      // Operation mit eigenem Schlichtfräser: zwei Abschnitte mit Werkzeugwechsel
      for (const pt of (this.c.opParts ? this.c.opParts(op, r) : [{ tool: getTool(op.toolId), moves: r.moves }])) {
      const tool = pt.tool;
      const mv = pt.moves, n = mv.length / STRIDE;
      if (!n) continue;
      const tEnd = new Float64Array(n);
      let px = prev ? prev[0] : mv[1], py = prev ? prev[1] : mv[2], pz = prev ? prev[2] : mv[3];
      const t0 = t;
      for (let i = 0; i < n; i++) {
        const o = i * STRIDE, x = mv[o + 1], y = mv[o + 2], z = mv[o + 3];
        const d = Math.hypot(x - px, y - py, z - pz);
        if (mv[o] === MOVE.DWELL) t += mv[o + 4];
        else if (mv[o] === MOVE.SPINDLE) { /* Drehzahlwechsel: keine Bewegung */ }
        else { const f = mv[o] === MOVE.RAPID ? 3000 : Math.max(1, mv[o + 4]); t += d / f * 60; }
        tEnd[i] = t;
        px = x; py = y; pz = z;
      }
      segs.push({ op, tool, prof: toolProfile(tool), moves: mv, tEnd, t0, t1: t, start: prev || [mv[1], mv[2], mv[3]], threads: op.type === 'thread' && tool.type === 'thread' ? threadMarks(op, tool, mv, this.c.selectedHoles ? this.c.selectedHoles(op) : op.holeData) : null });
      prev = [px, py, pz];
      }
    }
    this.timeline = segs; this.total = t;
    return segs.length > 0;
  }
  _initStock() {
    const st = this.c.stockBox();
    const gi = this.c.S.gridInfo;
    if (!st || !gi) return false;
    // Anzeige-Raster: normal höchstens 420 Zellen je Seite, „hohe Auflösung“ 1000 (nie feiner als das Rechenraster)
    const f = Math.max(1, Math.ceil(Math.max(gi.nx, gi.ny) / (SETTINGS.simHigh ? 1000 : 420)));
    this.dg = new Grid(gi.x0, gi.y0, gi.h * f, Math.ceil(gi.nx / f), Math.ceil(gi.ny / f));
    this.S0 = initialStock(this.dg, st);
    // Seite 2: Rohteil nach Seite 1 (gewendet) – je Anzeigezelle die höchste Rechenzelle
    const ss = this.c.S.startStock;
    if (ss && ss.nx === gi.nx && ss.ny === gi.ny) {
      for (let j = 0; j < this.dg.ny; j++) for (let i = 0; i < this.dg.nx; i++) {
        let v = -1e9;
        for (let b = j * f; b < Math.min(gi.ny, (j + 1) * f); b++) for (let a = i * f; a < Math.min(gi.nx, (i + 1) * f); a++) { const w = ss.S[b * gi.nx + a]; if (w > v) v = w; }
        this.S0[j * this.dg.nx + i] = Math.min(this.S0[j * this.dg.nx + i], v);
      }
    }
    this.Sd = this.S0.slice();
    this.zmin = st.zmin;
    this.v.setSimStock({ nx: this.dg.nx, ny: this.dg.ny, x0: this.dg.x0, y0: this.dg.y0, h: this.dg.h, S: this.Sd }, st.zmin, () => BASE);
    this.mode = 'material';
    this.seg = 0; this.mi = 0; this.time = 0; this.pos = null; this.sims = new Map(); this._thrKey = '';
    // Haltepunkte (Rohteil-Kopie etwa alle 1/40 der Bewegungen): Zurückspulen beginnt dort statt wieder ganz am Anfang
    const nAll = this.timeline.reduce((n, sg) => n + sg.moves.length / STRIDE, 0);
    this.snaps = []; this._snapEvery = Math.max(20000, Math.ceil(nAll / 40)); this._sinceSnap = 0;
    return true;
  }
  reset() {
    this.stop(true);
    this.timeline = null;
    this.v.setSimStock(null); this.v.setSimActive(false); this.v.setTool(null);
    this.bar.hidden = true;
  }
  start() {
    const { toast, S } = this.c;
    if (!S.project.model) { toast('Kein Modell.', 'warn'); return; }
    if (!this.buildTimeline()) { toast('Keine berechneten Operationen – bitte zuerst „Anwenden“ bzw. „Alle rechnen“.', 'warn'); return; }
    if (!this._initStock()) return;
    this.v.setSimActive(true);
    this.c.S.simHidden = false; this.c.refreshTree?.();
    this._hidePaths(true);
    this._showBar();
    this.v.setTool(this.timeline[0].tool);
    this.v.showTool(true);
    this._place(this.timeline[0].start);
    this.play();
  }
  // ---------- Abspielen ----------
  play() { if (!this.timeline) return this.start(); if (this.time >= this.total) this.seek(0); this.playing = true; this._last = performance.now(); this._loop(); this._updBar(); }
  stop(silent) { this.playing = false; if (this._raf) cancelAnimationFrame(this._raf); this._raf = null; if (!silent) this._updBar(); }
  toggle() { if (this.playing) this.stop(); else this.play(); }
  _loop() {
    if (!this.playing) return;
    this._raf = requestAnimationFrame(() => {
      const now = performance.now();
      const dt = Math.min(0.1, (now - this._last) / 1000); this._last = now;
      this.advanceTo(Math.min(this.total, this.time + dt * this.speed));
      if (this.time >= this.total) { this.stop(); this.c.status('Simulation beendet.'); }
      this._loop();
    });
  }
  _simFor(seg) {
    let s = this.sims.get(seg);
    if (!s) { s = new StockSim(this.dg, this.Sd, seg.prof); this.sims.set(seg, s); }
    return s;
  }
  advanceTo(T) {
    const tl = this.timeline; if (!tl) return;
    let budget = 60000; // max. Bewegungen je Bild
    let curTool = null;
    while (this.seg < tl.length && budget-- > 0) {
      const sg = tl[this.seg];
      const sim = this._simFor(sg);
      if (!this.pos) this.pos = sg.start.slice();
      const n = sg.moves.length / STRIDE;
      if (this.mi >= n) { this.seg++; this.mi = 0; continue; }
      const o = this.mi * STRIDE, mv = sg.moves;
      const tEnd = sg.tEnd[this.mi];
      const tStart = this.mi > 0 ? sg.tEnd[this.mi - 1] : sg.t0;
      const x = mv[o + 1], y = mv[o + 2], z = mv[o + 3];
      curTool = sg;
      // Gewindebewegungen trägt nur der Gewindefräser ab (Zahn entlang der Schraubenlinie: Loch bis zum Außen-Ø, das
      // Gewinde selbst kommt als Schraubenfläche dazu – siehe threadMarks)
      const thr = !!sg.threads;
      const skip = (mv[o] === MOVE.THREAD && !thr) || mv[o] === MOVE.DWELL || mv[o] === MOVE.SPINDLE;
      if (tEnd <= T) {
        // alle schon fertigen Bewegungen bis zum nächsten Haltepunkt auf einmal abtragen (Rechenkern)
        let e = this.mi;
        const lim = Math.min(n, this.mi + Math.max(1, Math.min(budget + 1, this._snapEvery - this._sinceSnap)));
        while (e < lim && sg.tEnd[e] <= T) e++;
        const seg = new Float64Array((e - this.mi) * 7);
        let c = 0, [px, py, pz] = this.pos;
        for (let m = this.mi; m < e; m++) {
          const q = m * STRIDE, k = mv[q];
          if ((k !== MOVE.THREAD || thr) && k !== MOVE.DWELL && k !== MOVE.SPINDLE) { const b = 7 * c++; seg[b] = px; seg[b + 1] = py; seg[b + 2] = pz; seg[b + 3] = mv[q + 1]; seg[b + 4] = mv[q + 2]; seg[b + 5] = mv[q + 3]; seg[b + 6] = k === MOVE.THREAD ? MOVE.CUT : k; }
          px = mv[q + 1]; py = mv[q + 2]; pz = mv[q + 3];
        }
        if (c) sim.segments(seg, c);
        this.pos = [px, py, pz];
        budget -= e - this.mi - 1;
        this._sinceSnap += e - this.mi;
        this.mi = e;
        const tE = sg.tEnd[e - 1];
        if (this._sinceSnap >= this._snapEvery && (!this.snaps.length || tE > this.snaps[this.snaps.length - 1].time)) {
          this.snaps.push({ seg: this.seg, mi: this.mi, pos: this.pos.slice(), time: tE, S: this.Sd.slice() }); this._sinceSnap = 0;
        }
        continue;
      }
      // Teilbewegung
      const f = tEnd > tStart ? Math.max(0, (T - tStart) / (tEnd - tStart)) : 1;
      const p = [this.pos[0] + (x - this.pos[0]) * f, this.pos[1] + (y - this.pos[1]) * f, this.pos[2] + (z - this.pos[2]) * f];
      if (!skip) sim.segment(this.pos[0], this.pos[1], this.pos[2], p[0], p[1], p[2], mv[o] === MOVE.THREAD ? MOVE.CUT : mv[o]);
      this.pos = p;
      break;
    }
    this.time = T;
    if (curTool && curTool.tool !== this._shownTool) { this._shownTool = curTool.tool; this.v.setTool(curTool.tool); this.v.showTool(true); }
    if (this.pos) this._place(this.pos);
    // geänderte Zellen nachführen
    let box = null;
    for (const s of this.sims.values()) { if (s.dirtyBox) { const b = s.dirtyBox; box = box ? [Math.min(box[0], b[0]), Math.min(box[1], b[1]), Math.max(box[2], b[2]), Math.max(box[3], b[3])] : b.slice(); s.dirtyBox = null; } }
    if (box) this.v.updateSimHeights(this.Sd, box);
    this._updThreads();
    this._updBar();
    // Höchstzahl je Bild erreicht: auch angehalten im nächsten Bild weiterrechnen (sonst bliebe das Rohteil nach einem
    // großen Sprung unfertig stehen)
    if (budget <= 0 && !this.playing && !this._cont) this._cont = requestAnimationFrame(() => { this._cont = null; if (!this.playing && this.timeline) this.advanceTo(this.time); });
  }
  seek(T) {
    if (!this.timeline) return;
    // Stand der Abtragung (Ende der letzten ganz abgetragenen Bewegung)
    const tl = this.timeline, sg = tl[this.seg], done = !sg ? this.total : this.mi > 0 ? sg.tEnd[this.mi - 1] : sg.t0;
    let sn = null; for (const x of this.snaps || []) { if (x.time > T) break; sn = x; }
    if (T < this.time || (sn && sn.time > done)) {
      // zurück (oder weit voraus): vom Haltepunkt davor, sonst von vorn
      if (sn) { this.Sd.set(sn.S); this.seg = sn.seg; this.mi = sn.mi; this.pos = sn.pos.slice(); this.time = sn.time; }
      else { this.Sd.set(this.S0); this.seg = 0; this.mi = 0; this.pos = null; this.time = 0; }
      this.sims = new Map(); this._sinceSnap = 0;
      this.v.updateSimHeights(this.Sd, null);
    }
    this.advanceTo(T);
  }
  _place(p) { this.v.setToolPos(p[0], p[1], p[2]); }
  // fertig gefräste Gewinde als Schraubenfläche zeigen (nach der letzten Gewindebewegung der Bohrung/des Zapfens)
  _updThreads() {
    const show = [];
    this.timeline.forEach((sg, si) => { for (const t of sg.threads || []) if (si < this.seg || (si === this.seg && this.mi > t.last)) show.push(t); });
    const key = show.map(t => t.key).join('|');
    if (key === this._thrKey) return;
    this._thrKey = key; this.v.setSimThreads(show);
  }
  // ---------- Leiste ----------
  _showBar() {
    const { h, fmtTime } = this.c;
    const b = this.bar; b.innerHTML = ''; b.hidden = false;
    this.playBtn = h('button', { class: 'btn ibtn', title: 'Start/Pause (Leertaste)', onclick: () => this.toggle(), html: ICON.play });
    this.slider = h('input', { type: 'range', min: 0, max: 1000, value: 0 });
    this.slider.oninput = () => { this.stop(true); this.seek(this.total * this.slider.value / 1000); this._updBar(); };
    this.timeLbl = h('span', { class: 'info', style: 'min-width:120px;text-align:right' });
    const sp = h('select', { title: 'Geschwindigkeit' }, ...[1, 5, 20, 50, 200, 1000, 5000].map(v => h('option', { value: v }, v + '×')));
    sp.value = String(this.speed); sp.onchange = () => { this.speed = +sp.value; };
    this.opLbl = h('span', { class: 'info', style: 'flex:1' });
    b.append(
      h('div', { class: 'row' }, h('button', { class: 'btn ibtn', title: 'zum Anfang', onclick: () => { this.stop(true); this.seek(0); this._updBar(); }, html: ICON.start }), this.playBtn,
        h('button', { class: 'btn ibtn', title: 'zum Ende', onclick: () => { this.stop(true); this.seek(this.total); this._updBar(); }, html: ICON.ende }), this.slider, this.timeLbl),
      h('div', { class: 'row' }, h('span', { class: 'info', style: 'min-width:0' }, 'Tempo'), sp, this.opLbl,
        h('button', { class: 'btn small', onclick: () => this.c.verifyAll(), title: 'Volle Genauigkeit: Kollisionen, Bauteilverletzung, Rest' }, 'Ergebnis prüfen'),
        h('button', { class: 'btn small', onclick: () => this.close() }, 'Beenden')));
    b.querySelectorAll('.ibtn svg').forEach(s => { s.style.width = '18px'; s.style.height = '18px'; });
    void fmtTime;
  }
  _updBar() {
    if (!this.slider || this.bar.hidden) return;
    const { fmtTime } = this.c;
    this.slider.value = this.total ? Math.round(this.time / this.total * 1000) : 0;
    this.timeLbl.textContent = `${fmtTime(this.time / 60)} / ${fmtTime(this.total / 60)}`;
    const sg = this.timeline?.[Math.min(this.seg, this.timeline.length - 1)];
    this.opLbl.textContent = sg ? `${sg.op.name} – T${sg.tool.number} ${sg.tool.name}` : '';
    // Symbol nur bei Wechsel tauschen: Wird es während eines Klicks ersetzt (sonst jedes Bild), kommt der Klick nicht an
    if (this.playBtn._st !== this.playing) {
      this.playBtn._st = this.playing;
      this.playBtn.innerHTML = this.playing ? ICON.pause : ICON.play;
      this.playBtn.querySelector('svg').style.cssText = 'width:18px;height:18px;pointer-events:none';
    }
  }
  close() {
    this.stop(true);
    this.bar.hidden = true;
    this.v.setSimActive(false);
    this.v.setTool(null);
    this._hidePaths(false);
  }
  // Werkzeugwege während Simulation/Prüfung ausblenden, damit das Ergebnis sichtbar ist
  _hidePaths(on) {
    const cb = document.getElementById('vis-paths');
    if (on) { if (this._pathsWereVisible === undefined) this._pathsWereVisible = this.v.vis.paths; this.v.setVisible('paths', false); if (cb) cb.checked = false; }
    else if (this._pathsWereVisible !== undefined) { this.v.setVisible('paths', this._pathsWereVisible); if (cb) cb.checked = this._pathsWereVisible; this._pathsWereVisible = undefined; }
  }
  // ---------- Prüfergebnis ----------
  showVerify(res) {
    this.stop(true);
    const d = res.display;
    const tol = res.tol;
    const D = d.D;
    const colorFn = (k) => {
      const v = D[k];
      if (Number.isNaN(v)) return BASE;
      if (v < -tol) return [0.95, 0.15, 0.15];
      if (v <= 0.03) return [0.25, 0.78, 0.38];
      const t = Math.min(1, (v - 0.03) / 1.0);
      return [0.92 - 0.7 * t, 0.85 - 0.3 * t, 0.25 + 0.65 * t];
    };
    this.v.setSimStock({ nx: d.nx, ny: d.ny, x0: d.x0, y0: d.y0, h: d.h, S: d.S }, this.c.stockBox().zmin, colorFn);
    this.v.setSimActive(true);
    this.c.S.simHidden = false; this.c.refreshTree?.();
    this._hidePaths(true);
    this.bar.hidden = true;
    this.mode = 'verify';
    this.timeline = null;
  }
  renderPanel(el) {
    const { S, h, fmt, fmtTime, opStatus, getTool, tr } = this.c;
    el.append(h('div', { class: 'ph' }, h('h2', {}, 'Simulation & Prüfung')));
    const body = h('div', { class: 'pbody' }); el.append(body);
    body.append(h('div', { class: 'btnrow' },
      h('button', { class: 'btn primary', onclick: () => this.start() }, '▶ Simulation'),
      h('button', { class: 'btn blue', onclick: () => this.c.verifyAll() }, 'Ergebnis prüfen'),
      h('button', { class: 'btn', onclick: () => this.c.computeAll() }, 'Alle rechnen')));
    const hi = h('input', { type: 'checkbox' }); hi.checked = !!SETTINGS.simHigh;
    hi.onchange = () => {
      SETTINGS.simHigh = hi.checked; storeSettings();
      // laufende Simulation mit neuer Auflösung an derselben Stelle fortsetzen
      if (this.timeline && this.dg && this.v.simActive) { const was = this.playing, t = this.time; this.close(); this.start(); this.seek(t); if (!was) this.stop(); }
    };
    const hiRow = h('div', { class: 'fld' }, h('label', {}, 'Hohe Auflösung (mehr Rechenleistung)'), hi);
    this.c.helpOn?.(hiRow, 'Hohe Auflösung (mehr Rechenleistung)', 'Feineres Rohteil in der Simulation (bis 1000 statt 420 Rasterpunkte je Seite). Braucht mehr Rechenleistung und Speicher – für schnellere PCs.');
    body.append(h('div', { class: 'grp' }, hiRow));
    const g = h('div', { class: 'grp' }, h('div', { class: 'gt' }, 'Ablauf'));
    let tot = 0;
    const kv = h('div', { class: 'kv' });
    for (const op of S.project.ops) {
      if (op.enabled === false) continue;
      const r = S.results.get(op.id), st = opStatus(op), t = getTool(op.toolId);
      const tn = (this.c.opParts && r?.moves ? this.c.opParts(op, r).map(pt => 'T' + pt.tool?.number) : ['T' + (t?.number ?? '?')]).join(' → ');
      kv.append(h('span', {}, `${op.name} (${tn})`), h('span', {}, st === 'fertig' ? fmtTime(r.stats.timeMin) : st));
      if (st === 'fertig') tot += r.stats.timeMin;
    }
    kv.append(h('span', { style: 'color:var(--text);font-weight:600' }, 'Gesamt (geschätzt)'), h('span', { style: 'font-weight:600' }, fmtTime(tot)));
    g.append(kv); body.append(g);
    const res = S.verify;
    if (!res) {
      body.append(h('div', { class: 'note' }, '„Ergebnis prüfen“ simuliert alle Operationen in voller Genauigkeit und meldet: Eilgänge im Material, Schaftberührung, Verletzung des Bauteils und verbleibendes Restmaterial.'));
      return;
    }
    const g2 = h('div', { class: 'grp' }, h('div', { class: 'gt' }, 'Prüfergebnis'));
    if (this.c.verifyFresh && !this.c.verifyFresh()) g2.append(h('div', { class: 'note warn' }, 'Seit der Prüfung wurde etwas geändert – bitte erneut „Ergebnis prüfen“.'));
    const rapid = res.events.filter(e => e.type === 'eilgang'), shank = res.events.filter(e => e.type === 'schaft');
    g2.append(h('div', { class: 'note ' + (res.gouge ? 'err' : 'ok') }, res.gouge ? `✗ Bauteil verletzt an ${res.gouge} Rasterzellen (max. ${fmt(res.gougeMax, 3)} mm).` : '✓ Keine Verletzung des Bauteils.'));
    if (res.outside > 0) g2.append(h('div', { class: 'note warn' }, `⚠ Das Modell ragt an ${res.outside} Rasterzellen aus dem Rohteil (dort fehlt Material, kein Fräserfehler) – Rohteil unter „Einrichtung“ prüfen.`));
    g2.append(h('div', { class: 'note ' + (rapid.length ? 'err' : 'ok') }, rapid.length ? `✗ ${rapid.length} Eilgang/Eilgänge durch Material!` : '✓ Keine Eilgänge im Material.'));
    // Eilgänge in einer Operation, die nicht schruppt und mit einem schon geschruppten Teil rechnet: Die Prüfung beginnt
    // mit dem vollen Rohteil – ohne Schruppen davor fährt sie wirklich ins Material (Ursache nennen)
    for (const name of new Set(rapid.map(e => e.opName))) {
      const op = S.project.ops.find(o => o.name === name && o.rough === false && o.finishStart !== 'prev');
      if (op) g2.append(h('div', { class: 'note warn' }, tr('„{0}“ schruppt nicht und rechnet mit einem schon geschruppten Teil. Die Prüfung beginnt mit dem vollen Rohteil – darum die Eilgänge. Vorher schruppen oder bei der Operation „Schruppen“ einschalten.').replace('{0}', tr(name))));
    }
    g2.append(h('div', { class: 'note ' + (shank.length ? 'warn' : 'ok') }, shank.length ? `⚠ ${shank.length}× Schaft berührt Material (Schnitt tiefer als Schneidenlänge).` : '✓ Kein Schaftkontakt.'));
    const nut = res.events.filter(e => e.type === 'halter');
    g2.append(h('div', { class: 'note ' + (nut.length ? 'err' : 'ok') }, nut.length ? `✗ ${nut.length}× Spannmutter fährt ins Material (bis ${fmt(Math.max(...nut.map(e => e.depth)), 1)} mm) – Ausspannlänge des Fräsers zu kurz für die Tiefe.` : '✓ Spannmutter frei.'));
    g2.append(h('div', { class: 'kv' },
      h('span', {}, 'Restmaterial max.'), h('span', {}, fmt(res.restMax, 2) + ' mm'),
      h('span', {}, 'Fläche mit Rest > 0,05 mm'), h('span', {}, res.modelCells ? fmt(100 * res.rest / res.modelCells, 1) + ' %' : '–'),
      h('span', {}, 'Restvolumen'), h('span', {}, fmt(res.restVol / 1000, 2) + ' cm³'),
      h('span', {}, 'Prüftoleranz'), h('span', {}, fmt(res.tol, 3) + ' mm')));
    g2.append(h('div', { class: 'colorbar' }), h('div', { class: 'cbl' }, h('span', {}, 'verletzt'), h('span', {}, 'fertig'), h('span', {}, 'Rest 0,5'), h('span', {}, '≥ 1 mm')));
    body.append(g2);
    const g3 = h('div', { class: 'grp' }, h('div', { class: 'gt' }, 'Je Operation'));
    const kv3 = h('div', { class: 'kv' });
    for (const p of res.perOp) kv3.append(h('span', {}, p.name), h('span', {}, `${fmt(p.removed / 1000, 2)} cm³${p.adaptive && p.aeMean ? ` · ae Ø ${fmt(p.aeMean, 2)} mm` : ''}${p.path?.cut ? ` · leer ${Math.round(100 * p.path.air / p.path.cut)} %` : ''}`));
    g3.append(kv3, h('div', { class: 'note' }, 'Abgetragenes Volumen je Operation; ae = mittlere seitliche Zustellung beim adaptiven Ausräumen; leer = Anteil des Vorschubwegs ohne Abtrag (Anfahren mit Sicherheitsabstand, kleine Lücken an Ecken).'));
    body.append(g3);
    if (res.events.length || res.gougeAt) {
      const g4 = h('div', { class: 'grp' }, h('div', { class: 'gt' }, 'Stellen (anklicken zum Anzeigen)'));
      const list = h('div', { class: 'evlist' });
      const show = (x, y, z) => { this.v.controls.target.set(x, y, z); this.v.camera.position.set(x + 25, y - 35, z + 30); this.v.controls.update(); this.v.render(); };
      if (res.gougeAt) list.append(h('div', { class: 'ev', onclick: () => show(...res.gougeAt) }, `Verletzung X${fmt(res.gougeAt[0])} Y${fmt(res.gougeAt[1])} Z${fmt(res.gougeAt[2])}`));
      for (const e of res.events.slice(0, 60)) list.append(h('div', { class: 'ev', onclick: () => show(e.x, e.y, e.z) }, `${e.type === 'eilgang' ? 'Eilgang im Material' : e.type === 'halter' ? 'Spannmutter' : 'Schaftkontakt'} – ${e.opName}: X${fmt(e.x)} Y${fmt(e.y)} Z${fmt(e.z)} (${fmt(e.depth, 2)} mm)${e.count > 1 ? ' ×' + e.count : ''}`));
      g4.append(list); body.append(g4);
    }
  }
}
