// 3D-Ansicht (three.js): Modell, Rohteil (transparent), Werkzeugwege, Werkzeug, Simulation, Auswahl
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { STRIDE, MOVE } from '../core/toolpath.js';
import { toolOutline } from '../core/tools.js';
import { shapeToPolygon } from '../core/region.js';
import { snapFrames, edgeFeatures, straightEdge } from '../core/snapgeo.js';
// lokale Koordinaten einer Flächenrichtung (Zeilen von R = lokale Achsen) ↔ Welt
const frL = (fr, x, y, z) => fr.R.map(a => a[0] * x + a[1] * y + a[2] * z);
const frW = (fr, x, y, z) => { const [u, v, n] = fr.R; return [u[0] * x + v[0] * y + n[0] * z, u[1] * x + v[1] * y + n[1] * z, u[2] * x + v[2] * y + n[2] * z]; };

// Bahnarten, die in der Legende zusammen ein-/ausgeblendet werden (An-/Abfahren wie Rampe, Verweilen wie Eintauchen)
const TYPE_GROUP = { [MOVE.LEAD]: MOVE.RAMP, [MOVE.DWELL]: MOVE.PLUNGE };
export const PATH_COLORS = {
  [MOVE.RAPID]: 0xff4d4d, [MOVE.CUT]: 0x3d9df3, [MOVE.PLUNGE]: 0xffd000, [MOVE.RAMP]: 0xe040fb, [MOVE.LINK]: 0x43d17a, [MOVE.LEAD]: 0xffa040, [MOVE.THREAD]: 0xff8a2a, [MOVE.DWELL]: 0xffd000,
};

export class Viewer {
  constructor(el) {
    this.el = el;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.localClippingEnabled = true;
    el.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.perspCam = new THREE.PerspectiveCamera(35, 1, 0.1, 20000);
    this.orthoCam = new THREE.OrthographicCamera(-50, 50, 50, -50, -20000, 20000);
    for (const c of [this.perspCam, this.orthoCam]) c.up.set(0, 0, 1);
    this.orthoHalf = 60;
    this.camera = this.perspCam;
    this.camera.position.set(120, -160, 140);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false;
    this.controls.zoomToCursor = true;
    this.controls.screenSpacePanning = true;
    // Navigation wie Tinkercad: rechte Taste = drehen, mittlere Taste = verschieben, Rad = zoomen,
    // Umschalt/Strg + rechte Taste = verschieben, Strg + linke Taste = drehen (Ein-Tasten-Maus).
    // Die linke Taste bleibt frei für Auswahl und Zeichnen.
    this.controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
    this.controls.addEventListener('change', () => this.render());
    this.renderer.domElement.addEventListener('pointerdown', (e) => {
      // Strg + links: OrbitControls schaltet PAN bei gedrückter Strg-Taste auf Drehen um
      this.controls.mouseButtons.LEFT = (e.button === 0 && (e.ctrlKey || e.metaKey) && (this.mode === 'orbit' || this.mode === 'measure')) ? THREE.MOUSE.PAN : null;
    }, { capture: true });
    this.renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => {
      const t = document.activeElement?.tagName;
      if (t === 'INPUT' || t === 'SELECT' || t === 'TEXTAREA' || e.ctrlKey || e.altKey || e.metaKey) return;
      if (!document.getElementById('modal')?.hidden) return;
      if (e.key === 'f' || e.key === 'F') { e.preventDefault(); this.fit(); }
      else if (e.key === '+' || e.key === '=') { e.preventDefault(); this.zoomBy(1 / 1.25); }
      else if (e.key === '-' || e.key === '_') { e.preventDefault(); this.zoomBy(1.25); }
    });
    // Licht
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x404858, 1.4));
    const d1 = new THREE.DirectionalLight(0xffffff, 1.6); d1.position.set(1, -2, 3); this.scene.add(d1);
    const d2 = new THREE.DirectionalLight(0xbfd4ff, 0.6); d2.position.set(-2, 1.5, 1); this.scene.add(d2);
    this.groups = {
      bed: new THREE.Group(), model: new THREE.Group(), stock: new THREE.Group(), sim: new THREE.Group(),
      paths: new THREE.Group(), tool: new THREE.Group(), overlay: new THREE.Group(), origin: new THREE.Group(), supports: new THREE.Group(), hold: new THREE.Group(), ghost: new THREE.Group(),
    };
    for (const g of Object.values(this.groups)) this.scene.add(g);
    this.pathObjs = new Map();
    this.hideTypes = new Set();   // ausgeblendete Bahnarten (MOVE.*)
    this.vis = { model: true, stock: true, paths: true, tool: true, ghost: true };
    this.mode = 'orbit';
    this.raycaster = new THREE.Raycaster();
    this.raycaster.params.Line.threshold = 0.5;
    this._pending = false;
    this._resize();
    new ResizeObserver(() => this._resize()).observe(el);
    this._bindPointer();
    this.render();
  }

  _resize() {
    const w = this.el.clientWidth || 800, h = this.el.clientHeight || 600;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = w + 'px'; this.renderer.domElement.style.height = h + 'px';
    this.perspCam.aspect = w / h; this.perspCam.updateProjectionMatrix();
    this._orthoFrustum();
    for (const o of this.pathObjs.values()) for (const m of o.materials) if (m.resolution) m.resolution.set(w, h);
    for (const m of this._edgeMats || []) m.resolution.set(w, h);
    this.render();
  }
  render() {
    if (this._pending) return;
    this._pending = true;
    requestAnimationFrame(() => { this._pending = false; this._syncCopies(); this.renderer.render(this.scene, this.camera); this._placeLabels(); this.onRender?.(); });
  }
  // Mehrere gleiche Teile: Kopien von Modell, Rohteil und Werkzeugwegen an den Versätzen [[dx, dy], …] (ohne [0, 0])
  // anzeigen. Die Kopien teilen Geometrie und Material mit dem Original (kein Speicher, folgen Ein-/Ausblenden).
  // kinds: welche Gruppen kopiert werden (Standard Modell, Rohteil, Bahnen; „nur das Modell kopiert“: nur 'model')
  // Versatz [dx, dy, gedreht]: gedrehte Kopien drehen um 180° um center (Mitte des Modells)
  setCopies(offsets, kinds = ['model', 'stock', 'paths'], center = [0, 0]) { this._copyOff = (offsets || []).filter(([x, y, r]) => x || y || r); this._copyKinds = kinds; this._copyCtr = center; this._copySig = null; this.render(); }
  _syncCopies() {
    const off = this._copyOff || [], src = (this._copyKinds || ['model', 'stock', 'paths']).map(k => this.groups[k]).filter(Boolean);
    let sig = off.length ? off.join(';') + (this._copyKinds || []).join(',') + (this._copyCtr || []).join(',') : '';
    if (off.length) for (const g of src) { sig += '|' + g.visible; g.traverse(o => { if (o !== g) sig += ',' + o.id + (o.visible ? '' : '-'); }); }
    if (sig === this._copySig) return;
    this._copySig = sig;
    if (!this._copyGrp) { this._copyGrp = new THREE.Group(); this.scene.add(this._copyGrp); }
    this._copyGrp.clear();   // nur entfernen – Geometrie und Material gehören dem Original
    const C = this._copyCtr || [0, 0];
    for (const [dx, dy, r] of off) {
      const g = new THREE.Group(); g.position.set(dx, dy, 0);
      if (r) { g.rotation.z = Math.PI; g.position.set(dx + 2 * C[0], dy + 2 * C[1], 0); }
      for (const s of src) { if (!s.visible) continue; const c = s.clone(true); c.visible = true; g.add(c); }
      this._copyGrp.add(g);
    }
  }
  renderNow() { this.renderer.render(this.scene, this.camera); }

  // ---------------- Modell ----------------
  setModel(pos, groups, { edges = true, lines = null, tint = false } = {}) {
    clear(this.groups.model);
    this.modelPos = pos; this.faceGroups = groups; this._sf = null; this._ef = null; this._circCache = null; this._groupTris = null; this._planeCache = null; this._measKey = null; this.measFaces = null; this.measHover = -1;
    if (!pos) { this.render(); return; }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    const col = new Float32Array(pos.length).fill(1);
    // Höhen-Tönung (Negativ-Aufnahme): tiefere Stellen dunkler, damit die Tasche auch von oben gut zu sehen ist
    this.baseCol = null;
    if (tint) {
      let z0 = Infinity, z1 = -Infinity; for (let i = 2; i < pos.length; i += 3) { if (pos[i] < z0) z0 = pos[i]; if (pos[i] > z1) z1 = pos[i]; }
      const tc = (z) => 0.45 + 0.55 * Math.pow(Math.max(0, Math.min(1, (z - z0) / Math.max(1e-6, z1 - z0))), 1.6);
      for (let i = 0; i < pos.length; i += 3) { const v = tc(pos[i + 2]); col[i] = v; col[i + 1] = v; col[i + 2] = Math.min(1, v * 1.04); }
      this.baseCol = col.slice();
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.MeshStandardMaterial({ color: this.theme?.colors?.model || 0x9fb0c6, metalness: 0.15, roughness: 0.55, side: THREE.DoubleSide, vertexColors: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    this.modelMat = mat;
    this.modelMesh = new THREE.Mesh(geo, mat);
    this.groups.model.add(this.modelMesh);
    // Kanten (Formkanten > 30°); nicht bei Rasternetzen (Negativ-Aufnahme: viele kleine Stufen wären dunkle Bänder)
    if (edges) {
      const eg = new THREE.EdgesGeometry(geo, 30);
      this.groups.model.add(new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: 0x2a3340, transparent: true, opacity: 0.55 })));
    }
    // eigene Umrisslinien (z. B. Stufen der Aufnahme-Tasche)
    if (lines && lines.length) {
      const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(lines, 3));
      this.groups.model.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x1c222b, transparent: true, opacity: 0.85 })));
    }
    this.selFaces = new Set(); this.hoverGroup = -1;
    this.render();
  }
  _paintFaces() {
    if (!this.modelMesh) return;
    const c = this.modelMesh.geometry.attributes.color, a = c.array, G = this.faceGroups;
    const nt = a.length / 9;
    for (let t = 0; t < nt; t++) {
      const g = G ? G[t] : -1;
      let r = 1, gg = 1, b = 1;
      if (this.measFaces?.has(g)) { r = 0.55; gg = 1.45; b = 0.95; }
      else if (g === this.measHover && g >= 0) { r = 0.8; gg = 1.3; b = 1.0; }
      else if (this.selFaces.has(g)) { r = 1.6; gg = 0.85; b = 0.25; }
      else if (this.exFaces?.has(g)) { r = 1.7; gg = 0.35; b = 0.35; }
      else if (g === this.hoverGroup && g >= 0) { r = 1.25; gg = 1.15; b = 0.7; }
      const B = this.baseCol;
      for (let k = 0; k < 3; k++) { const o = t * 9 + k * 3; a[o] = r * (B ? B[o] : 1); a[o + 1] = gg * (B ? B[o + 1] : 1); a[o + 2] = b * (B ? B[o + 2] : 1); }
    }
    c.needsUpdate = true;
    this.render();
  }
  // Messen: angeklickte Flächen (grün) und Fläche unter der Maus (hellgrün) – nur neu malen, wenn sich etwas ändert
  setMeasureFaces(groups, hover = -1) {
    const key = (groups || []).join(',') + '|' + hover;
    if (key === this._measKey) return;
    this._measKey = key; this.measFaces = new Set(groups || []); this.measHover = hover;
    this._paintFaces();
  }
  // Ebene einer Flächengruppe (Messen): Normale (flächengewichtet), Punkt; planar = alle Dreiecke innerhalb 0,5°
  facePlane(g) {
    this._planeCache = this._planeCache || new Map();
    if (this._planeCache.has(g)) return this._planeCache.get(g);
    const P = this.modelPos, G = this.faceGroups;
    let res = null;
    if (P && G) {
      if (!this._groupTris) { this._groupTris = new Map(); for (let t = 0; t < G.length; t++) { const l = this._groupTris.get(G[t]); if (l) l.push(t); else this._groupTris.set(G[t], [t]); } }
      const tris = this._groupTris.get(g) || [], N = [], A = [];
      let sx = 0, sy = 0, sz = 0, cx = 0, cy = 0, cz = 0, area = 0;
      for (const t of tris) {
        const o = t * 9, ux = P[o + 3] - P[o], uy = P[o + 4] - P[o + 1], uz = P[o + 5] - P[o + 2], vx = P[o + 6] - P[o], vy = P[o + 7] - P[o + 1], vz = P[o + 8] - P[o + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz);
        if (l < 1e-12) continue;
        sx += nx; sy += ny; sz += nz; area += l / 2; N.push([nx / l, ny / l, nz / l]); A.push(l);
        cx += (P[o] + P[o + 3] + P[o + 6]) / 3 * l; cy += (P[o + 1] + P[o + 4] + P[o + 7]) / 3 * l; cz += (P[o + 2] + P[o + 5] + P[o + 8]) / 3 * l;
      }
      const L = Math.hypot(sx, sy, sz), W = A.reduce((a, b) => a + b, 0);
      if (L > 1e-12 && W > 0) {
        const n = [sx / L, sy / L, sz / L], c = Math.cos(0.5 * Math.PI / 180);
        const planar = N.every(m => m[0] * n[0] + m[1] * n[1] + m[2] * n[2] >= c);
        // in Weltkoordinaten (das Modell-Netz liegt schon in Welt-Lage, wie bei den Fangpunkten)
        res = { n, q: [cx / W, cy / W, cz / W], planar, area };
      }
    }
    this._planeCache.set(g, res);
    return res;
  }
  setSelectedFaces(set, exSet = null) { this.selFaces = new Set(set || []); this.exFaces = new Set(exSet || []); this._paintFaces(); }

  // ---------------- Rohteil ----------------
  setStock(st) {
    clear(this.groups.stock);
    this.stock = st;
    if (!st) { clear(this.groups.bed); this.render(); return; }
    let geo;
    if (st.type === 'cyl') {
      geo = new THREE.CylinderGeometry(st.r, st.r, st.zmax - st.zmin, 96, 1);
      geo.rotateX(Math.PI / 2); geo.translate(st.cx, st.cy, (st.zmax + st.zmin) / 2);
    } else if (st.type === 'solid') {
      // frei gedreht: eigener Quader/Zylinder, dann Drehung R und Mitte c
      if (st.shape === 'cyl') { geo = new THREE.CylinderGeometry(st.r, st.r, 2 * st.hl, 96, 1); geo.rotateX(Math.PI / 2); }
      else geo = new THREE.BoxGeometry(2 * st.h[0], 2 * st.h[1], 2 * st.h[2]);
      const R = st.R, M = new THREE.Matrix4().set(R[0][0], R[0][1], R[0][2], st.c[0], R[1][0], R[1][1], R[1][2], st.c[1], R[2][0], R[2][1], R[2][2], st.c[2], 0, 0, 0, 1);
      geo.applyMatrix4(M);
    } else if (st.type === 'cylx' || st.type === 'cyly') {
      // liegendes Rundmaterial (Zylinder von three.js steht entlang Y)
      geo = new THREE.CylinderGeometry(st.r, st.r, st.len, 96, 1);
      if (st.type === 'cylx') geo.rotateZ(Math.PI / 2);
      geo.translate(st.cx, st.cy, st.zc);
    } else {
      geo = new THREE.BoxGeometry(st.xmax - st.xmin, st.ymax - st.ymin, st.zmax - st.zmin);
      geo.translate((st.xmax + st.xmin) / 2, (st.ymax + st.ymin) / 2, (st.zmax + st.zmin) / 2);
    }
    const mat = new THREE.MeshStandardMaterial({ color: this.theme?.colors?.stock || 0xe0a860, transparent: true, opacity: this.theme?.stockOpacity ?? 0.16, depthWrite: false, side: THREE.DoubleSide, roughness: 0.8 });
    this.stockMat = mat;
    const m = new THREE.Mesh(geo, mat); m.renderOrder = 10;
    this.groups.stock.add(m);
    this.stockEdge = new THREE.LineBasicMaterial({ color: this.theme?.colors?.stock || 0xf0b060, transparent: true, opacity: 0.8 });
    this.groups.stock.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 20), this.stockEdge));
    this._bed(st);
    this.render();
  }
  _bed(st) {
    clear(this.groups.bed);
    const cx = st.type === 'cyl' ? st.cx : (st.xmin + st.xmax) / 2, cy = st.type === 'cyl' ? st.cy : (st.ymin + st.ymax) / 2;
    const size = Math.max(100, Math.ceil(Math.max(st.xmax - st.xmin || 2 * st.r, st.ymax - st.ymin || 2 * st.r) * 2.2 / 10) * 10);
    const light = this.theme?.light;
    const grid = new THREE.GridHelper(size, size / 10, light ? 0x9aa3b0 : 0x58606e, light ? 0xc3c9d2 : 0x3a404c);
    this.groups.bed.visible = this.theme?.showGrid !== false;
    grid.rotateX(Math.PI / 2); grid.position.set(cx, cy, st.zmin - 0.02);
    grid.material.transparent = true; grid.material.opacity = 0.5;
    this.groups.bed.add(grid);
  }
  setOrigin(o, size = 12) {
    clear(this.groups.origin);
    if (!o) return;
    const add = (dir, col) => {
      const a = new THREE.ArrowHelper(new THREE.Vector3(...dir), new THREE.Vector3(o[0], o[1], o[2]), size, col, size * 0.25, size * 0.12);
      a.line.material.depthTest = false; a.cone.material.depthTest = false; a.renderOrder = 20;
      this.groups.origin.add(a);
    };
    add([1, 0, 0], 0xff5050); add([0, 1, 0], 0x50e070); add([0, 0, 1], 0x5090ff);
    this.render();
  }

  // ---------------- Farbschema / Einstellungen ----------------
  applyTheme(st) {
    this.theme = { light: st.light, colors: st.colors, stockOpacity: st.stockOpacity, showGrid: st.showGrid };
    const c = st.colors;
    Object.assign(PATH_COLORS, { [MOVE.CUT]: hex(c.cut), [MOVE.RAPID]: hex(c.rapid), [MOVE.LINK]: hex(c.link), [MOVE.RAMP]: hex(c.ramp), [MOVE.PLUNGE]: hex(c.plunge), [MOVE.DWELL]: hex(c.plunge), [MOVE.THREAD]: hex(c.thread), [MOVE.LEAD]: hex(c.ramp) });
    if (this.modelMat) this.modelMat.color.set(c.model);
    if (this.stockMat) { this.stockMat.color.set(c.stock); this.stockMat.opacity = st.stockOpacity; }
    if (this.stockEdge) this.stockEdge.color.set(c.stock);
    this.controls.zoomToCursor = st.zoomToCursor !== false;
    this.controls.rotateSpeed = st.orbitSpeed || 1;
    if (this.stock) this._bed(this.stock);
    this.render();
  }

  // ---------------- Werkzeugwege ----------------
  _buildPath(moves, startPos) {
    const n = moves.length / STRIDE;
    const feed = [], feedCol = [], rap = [];
    let px = startPos ? startPos[0] : NaN, py = startPos ? startPos[1] : NaN, pz = startPos ? startPos[2] : NaN;
    const c = new THREE.Color();
    const hide = this.hideTypes;
    for (let i = 0; i < n; i++) {
      const o = i * STRIDE, t = moves[o], x = moves[o + 1], y = moves[o + 2], z = moves[o + 3];
      if (!Number.isNaN(px) && !(hide.size && hide.has(TYPE_GROUP[t] ?? t))) {
        if (t === MOVE.RAPID) rap.push(px, py, pz, x, y, z);
        else { feed.push(px, py, pz, x, y, z); c.setHex(PATH_COLORS[t] || 0xffffff); feedCol.push(c.r, c.g, c.b, c.r, c.g, c.b); }
      }
      px = x; py = y; pz = z;
    }
    return { feed, feedCol, rap, last: [px, py, pz] };
  }
  setPath(id, moves, { visible = true } = {}) {
    this.removePath(id);
    const grp = new THREE.Group();
    const obj = { grp, materials: [], feed: [], feedCol: [], rap: [], last: null, visible, src: [] };
    this.pathObjs.set(id, obj);
    this.groups.paths.add(grp);
    if (moves && moves.length) this.appendPath(id, moves);
    grp.visible = visible;
    this.render();
  }
  appendPath(id, moves) {
    let obj = this.pathObjs.get(id);
    if (!obj) { this.setPath(id, null); obj = this.pathObjs.get(id); }
    obj.src.push(moves);
    const b = this._buildPath(moves, obj.last);
    obj.feed = obj.feed.concat(b.feed); obj.feedCol = obj.feedCol.concat(b.feedCol); obj.rap = obj.rap.concat(b.rap); obj.last = b.last;
    clear(obj.grp);
    const g1 = new THREE.BufferGeometry();
    g1.setAttribute('position', new THREE.Float32BufferAttribute(obj.feed, 3));
    g1.setAttribute('color', new THREE.Float32BufferAttribute(obj.feedCol, 3));
    const m1 = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: obj.dim ? 0.25 : 0.95 });
    obj.grp.add(new THREE.LineSegments(g1, m1));
    const g2 = new THREE.BufferGeometry();
    g2.setAttribute('position', new THREE.Float32BufferAttribute(obj.rap, 3));
    const m2 = new THREE.LineDashedMaterial({ color: PATH_COLORS[MOVE.RAPID], dashSize: 1.2, gapSize: 0.8, transparent: true, opacity: obj.dim ? 0.2 : 0.75 });
    const l2 = new THREE.LineSegments(g2, m2); l2.computeLineDistances();
    obj.grp.add(l2);
    obj.materials = [m1, m2];
    this.render();
  }
  // Bahnarten ein-/ausblenden (Legende): alle Wege neu aufbauen
  setTypeVisible(t, v) {
    if (v) this.hideTypes.delete(t); else this.hideTypes.add(t);
    for (const [id, o] of this.pathObjs) {
      const src = o.src; o.src = []; o.feed = []; o.feedCol = []; o.rap = []; o.last = null;
      if (!src.length) continue;
      for (const m of src) this.appendPath(id, m);
      o.grp.visible = o.visible;
      if (o.dim) this.setPathDim(id, true);
    }
    this.render();
  }
  removePath(id) { const o = this.pathObjs.get(id); if (o) { clear(o.grp); this.groups.paths.remove(o.grp); this.pathObjs.delete(id); this.render(); } }
  setPathVisible(id, v) { const o = this.pathObjs.get(id); if (o) { o.grp.visible = v; o.visible = v; this.render(); } }
  setPathDim(id, dim) {
    const o = this.pathObjs.get(id); if (!o) return;
    o.dim = dim;
    if (o.materials[0]) o.materials[0].opacity = dim ? 0.22 : 0.95;
    if (o.materials[1]) o.materials[1].opacity = dim ? 0.18 : 0.75;
    this.render();
  }

  // ---------------- Bereichs-Überlagerung ----------------
  // shapes: Formen der Operation (werden beim Verschieben direkt geändert); opts.onMoved(i): Form i wurde mit der Maus
  // verschoben (dann sind die Formen im Bild mit der linken Taste greifbar). Jede Form zeigt ihre Maße.
  setOverlay(shapes, z, opts = {}) {
    this._ov = { shapes: shapes || [], z, onMoved: opts.onMoved || null, fmt: opts.fmt || ((v) => (Math.round(v * 10) / 10).toString()) };
    this._drawOverlay();
  }
  _drawOverlay() {
    const { shapes, z, fmt } = this._ov || { shapes: [], z: 0, fmt: String };
    const draft = this._draft; if (draft) this.groups.overlay.remove(draft);
    clear(this.groups.overlay);
    if (draft) this.groups.overlay.add(draft);
    const lbl = [];
    shapes.forEach((s, i) => {
      const p = shapeToPolygon(s);
      if (p.length < 2) return;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of p) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      const t = s.type === 'circle' ? `Ø ${fmt(2 * s.r)}` : `${fmt(x1 - x0)} × ${fmt(y1 - y0)}`;
      const at = s.type === 'circle' ? [s.cx, s.cy] : [(x0 + x1) / 2, (y0 + y1) / 2];
      lbl.push({ x: at[0], y: at[1], z, text: t + ' mm', cls: (s.mode === 'exclude' ? 'minus' : '') + (this._sdrag?.i === i ? ' drag' : ''), sub: this._sdrag?.i === i ? `X ${fmt(at[0])}  Y ${fmt(at[1])}` : '' });
    });
    this._shapeLabels = lbl;
    this._setLabels();
    // Griffpunkte zum Ändern der Größe (Rechteck: Ecken, Kreis: Rand, Polygon: jeder Eckpunkt)
    if (this._ov?.onMoved) {
      const hp = [], hc = [], c = new THREE.Color();
      for (const hd of this._handles()) { hp.push(hd.x, hd.y, z + 0.06); c.setHex(this._sdrag?.h && this._sdrag.i === hd.i && this._sdrag.h.k === hd.k ? 0xffffff : (shapes[hd.i].mode === 'exclude' ? 0xff5050 : 0xffb030)); hc.push(c.r, c.g, c.b); }
      if (hp.length) {
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(hp, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(hc, 3));
        const pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 9, sizeAttenuation: false, vertexColors: true, depthTest: false, transparent: true }));
        pts.renderOrder = 31; this.groups.overlay.add(pts);
      }
    }
    for (const s of shapes) {
      const p = shapeToPolygon(s);
      if (p.length < 2) continue;
      const pts = p.map(([x, y]) => new THREE.Vector3(x, y, z + 0.05));
      pts.push(pts[0].clone());
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const col = s.mode === 'exclude' ? 0xff5050 : 0xffb030;
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: col, depthTest: false, transparent: true }));
      line.renderOrder = 30;
      this.groups.overlay.add(line);
      // Fläche leicht füllen
      if (p.length >= 3) {
        const shp = new THREE.Shape(p.map(([x, y]) => new THREE.Vector2(x, y)));
        const fg = new THREE.ShapeGeometry(shp); fg.translate(0, 0, z + 0.04);
        const fm = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.12, depthTest: false, side: THREE.DoubleSide }));
        fm.renderOrder = 29;
        this.groups.overlay.add(fm);
      }
    }
    this.render();
  }
  // Maße als HTML-Beschriftung über dem Bild (scharf, unabhängig vom Zoom); Lage folgt bei jedem Neuzeichnen
  _setLabels() {
    if (!this._lblBox) { this._lblBox = document.createElement('div'); this._lblBox.className = 'vlabels'; this.el.append(this._lblBox); }
    const all = [...(this._shapeLabels || []), ...(this._draftLabel ? [this._draftLabel] : []), ...(this._snapLabel ? [this._snapLabel] : [])];
    this._lblBox.innerHTML = '';
    this._lblEls = all.map(l => { const d = document.createElement('div'); d.className = 'vlabel ' + (l.cls || ''); d.textContent = l.text; if (l.sub) { const b = document.createElement('small'); b.textContent = l.sub; d.append(b); } this._lblBox.append(d); return [d, l]; });
    this._placeLabels();
  }
  _placeLabels() {
    if (!this._lblEls?.length) return;
    const r = this.renderer.domElement.getBoundingClientRect();
    for (const [d, l] of this._lblEls) {
      const v = new THREE.Vector3(l.x, l.y, l.z).project(this.camera);
      const vis = v.z < 1 && Math.abs(v.x) < 1.2 && Math.abs(v.y) < 1.2;
      d.style.display = vis ? '' : 'none';
      d.style.left = ((v.x + 1) / 2 * r.width) + 'px'; d.style.top = ((1 - v.y) / 2 * r.height) + 'px';
    }
  }
  // Form unter der Maus (Draufsicht auf Höhe der Formen), letzte zuerst; -1 = keine
  _shapeAt(e) {
    const ov = this._ov; if (!ov?.onMoved || !ov.shapes.length) return -1;
    const p = this._planePoint(e, ov.z); if (!p) return -1;
    for (let i = ov.shapes.length - 1; i >= 0; i--) {
      const poly = shapeToPolygon(ov.shapes[i]); let inside = false;
      for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) {
        const [xa, ya] = poly[a], [xb, yb] = poly[b];
        if ((ya > p[1]) !== (yb > p[1]) && p[0] < (xb - xa) * (p[1] - ya) / (yb - ya) + xa) inside = !inside;
      }
      if (inside) return i;
    }
    return -1;
  }
  // Griffpunkte aller Formen: Rechteck 4 Ecken, Kreis 1 Punkt am Rand (rechts), Polygon jeder Eckpunkt (nicht beim
  // Modell-Umriss und nicht bei sehr vielen Punkten – das wären zu viele Griffe)
  _handles() {
    const out = [], sh = this._ov?.shapes || [];
    sh.forEach((s, i) => {
      if (s.type === 'rect') shapeToPolygon(s).forEach(([x, y], k) => out.push({ i, k, kind: 'corner', x, y }));
      else if (s.type === 'circle') out.push({ i, k: 0, kind: 'radius', x: s.cx + s.r, y: s.cy });
      else if (s.pts && !s.silhouette && s.pts.length <= 64) s.pts.forEach(([x, y], k) => out.push({ i, k, kind: 'vertex', x, y }));
    });
    return out;
  }
  // Griffpunkt unter der Maus (höchstens 9 Pixel entfernt), sonst null
  _handleAt(e) {
    const ov = this._ov; if (!ov?.onMoved || !ov.shapes.length) return null;
    const r = this.renderer.domElement.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    let best = null, bd = 9;
    for (const hd of this._handles()) {
      const v = new THREE.Vector3(hd.x, hd.y, ov.z).project(this.camera);
      const d = Math.hypot((v.x + 1) / 2 * r.width - mx, (1 - v.y) / 2 * r.height - my);
      if (d <= bd) { bd = d; best = hd; }
    }
    return best;
  }
  // Ebene der höchsten Abhebehöhe über dem Rohteil (durchscheinend, Rand und Beschriftung); box = Rohteil, null = weg
  setLiftPlane(box, z, limited = false, label = '') {
    if (this._lift) { this.scene.remove(this._lift); this._lift.traverse(o => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); }); this._lift = null; }
    if (!box) { this.render(); return; }
    const m = Math.max(4, 0.08 * Math.max(box.xmax - box.xmin, box.ymax - box.ymin));
    const x0 = box.xmin - m, x1 = box.xmax + m, y0 = box.ymin - m, y1 = box.ymax + m;
    const col = limited ? 0xff9a20 : 0x5aa0ff, grp = new THREE.Group();
    const pg = new THREE.PlaneGeometry(x1 - x0, y1 - y0); pg.translate((x0 + x1) / 2, (y0 + y1) / 2, z);
    const pm = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide }));
    pm.renderOrder = 40; grp.add(pm);
    const pts = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]].map(([x, y]) => new THREE.Vector3(x, y, z));
    grp.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.9 })));
    if (label) grp.add(this._planeLabel(label, limited ? '#ffb050' : '#8cc0ff', (x0 + x1) / 2, y0, z, Math.max(2, (y1 - y0) * 0.045)));   // Mitte der Vorderkante: im Bild meist frei
    this._lift = grp; this.scene.add(grp); this.render();
  }
  // Beschriftung einer Ebene (Schild, immer lesbar), unten mittig an (x, y, z)
  _planeLabel(text, css, x, y, z, hgt) {
    const cv = document.createElement('canvas'), ctx = cv.getContext('2d'), fs = 40;
    ctx.font = `600 ${fs}px sans-serif`; cv.width = Math.ceil(ctx.measureText(text).width) + 24; cv.height = fs + 20;
    ctx.font = `600 ${fs}px sans-serif`; ctx.fillStyle = 'rgba(20,24,30,.8)'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = css; ctx.textBaseline = 'middle'; ctx.fillText(text, 12, cv.height / 2);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthTest: false, transparent: true }));
    sp.scale.set(hgt * cv.width / cv.height, hgt, 1);
    sp.position.set(x, y, z + hgt * 0.3); sp.center.set(0.5, 0); sp.renderOrder = 41;
    return sp;
  }
  // Tiefen-Ebenen einer Operation (Reiter „Höhen“), bevor gerechnet wird: bis wohin gefräst wird.
  // list: [{ z, color, label, cells? }]; box = Rohteil. Ohne cells über das ganze Rohteil, sonst nur über den Zellen
  // eines Rasters (cells = { x0, y0, h, nx, ny, m }) – z. B. nur außen bzw. nur in Taschen.
  setDepthPlanes(box, list) {
    if (this._depthPl) { this.scene.remove(this._depthPl); this._depthPl.traverse(o => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); }); this._depthPl = null; }
    if (!box || !list?.length) { this.render(); return; }
    const grp = new THREE.Group(), x0 = box.xmin, x1 = box.xmax, y0 = box.ymin, y1 = box.ymax;
    const hgt = Math.max(1.6, Math.max(x1 - x0, y1 - y0) * 0.035);
    for (const pl of list) {
      // Fläche: ganzes Rohteil oder je Rasterzeile zusammenhängende Zellen als Streifen
      const P = [], quad = (a, b, c, d) => P.push(a, c, pl.z, b, c, pl.z, b, d, pl.z, a, c, pl.z, b, d, pl.z, a, d, pl.z);
      const C = pl.cells;
      if (!C) quad(x0, x1, y0, y1);
      else for (let j = 0; j < C.ny; j++) for (let i = 0; i < C.nx; i++) {
        if (!C.m[j * C.nx + i]) continue;
        let e = i; while (e + 1 < C.nx && C.m[j * C.nx + e + 1]) e++;
        quad(C.x0 + i * C.h, C.x0 + (e + 1) * C.h, C.y0 + j * C.h, C.y0 + (j + 1) * C.h); i = e;
      }
      if (!P.length) continue;
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: pl.color, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
      mesh.renderOrder = 39; grp.add(mesh);
      // Rand am Rohteil (nicht bei „innen“: die Ebene liegt dort nur in Taschen)
      if (!pl.inner) {
        const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]].map(([x, y]) => new THREE.Vector3(x, y, pl.z))), new THREE.LineBasicMaterial({ color: pl.color, transparent: true, opacity: 0.95 }));
        l.renderOrder = 39; grp.add(l);
      }
    }
    // Schilder vorne rechts (die Abhebehöhe steht vorne mittig); von oben nach unten je eine Zeile weiter nach unten
    // gerückt, damit sie sich auch bei ähnlicher Höhe nicht überdecken
    [...list].sort((a, b) => b.z - a.z).forEach((pl, i) => {
      if (!pl.label) return;
      const sp = this._planeLabel(pl.label, '#' + new THREE.Color(pl.color).getHexString(), x1, y0, pl.z, hgt);
      sp.center.set(0, i * 1.2); grp.add(sp);
    });
    this._depthPl = grp; this.scene.add(grp); this.render();
  }
  setDraft(points, z, closed = false) {
    if (!points && this._draftLabel) { this._draftLabel = null; this._setLabels(); }
    if (this._draft) { this.groups.overlay.remove(this._draft); this._draft.geometry.dispose(); this._draft = null; }
    if (points && points.length >= 2) {
      const pts = points.map(([x, y]) => new THREE.Vector3(x, y, z + 0.06));
      if (closed) pts.push(pts[0].clone());
      this._draft = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false }));
      this._draft.renderOrder = 31;
      this.groups.overlay.add(this._draft);
    }
    this.render();
  }

  // ---------------- Werkzeug ----------------
  setTool(tool) {
    clear(this.groups.tool);
    if (!tool) return;
    const pts = toolOutline(tool, 24).map(([r, z]) => new THREE.Vector2(Math.max(0.001, r), z));
    const geo = new THREE.LatheGeometry(pts, 40);
    geo.rotateX(Math.PI / 2);
    const fl = Math.min(tool.fluteLength, Math.max(...pts.map(p => p.y)));
    const mat = new THREE.MeshStandardMaterial({ color: 0xd8b25a, metalness: 0.7, roughness: 0.3, transparent: true, opacity: 0.88,
      clippingPlanes: [] });
    const m = new THREE.Mesh(geo, mat);
    // Halter
    const hl = new THREE.Mesh(new THREE.CylinderGeometry(Math.max(tool.shankDiameter, 6) * 1.6, Math.max(tool.shankDiameter, 6) * 1.6, 25, 32).rotateX(Math.PI / 2).translate(0, 0, Math.max(tool.stickout, fl + 2) + 12.5),
      new THREE.MeshStandardMaterial({ color: 0x7a8494, metalness: 0.6, roughness: 0.4, transparent: true, opacity: 0.5 }));
    this.toolObj = new THREE.Group();
    this.toolObj.add(m, hl);
    this.groups.tool.add(this.toolObj);
    this.render();
  }
  setToolPos(x, y, z) { if (this.toolObj) { this.toolObj.position.set(x, y, z); this.render(); } }
  // 4-Achs: Werkzeug im Teilrahmen gezeigt – bei A = a um −a um X gekippt (das Teil steht still, der Fräser kreist)
  setToolRot(aDeg) { if (this.toolObj) { this.toolObj.rotation.set(-(aDeg || 0) * Math.PI / 180, 0, 0); this.render(); } }

  // ---------------- 4-Achs: Rundmaterial (Netz aus der Rohteil-Karte) und Futter ----------------
  _rotMesh(pos, mat) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, mat);
  }
  setRotStock(pos, chuck) {
    clear(this.groups.stock); clear(this.groups.bed);
    this.stock = null;
    if (!pos) { this.render(); return; }
    const mat = new THREE.MeshStandardMaterial({ color: this.theme?.colors?.stock || 0xe0a860, transparent: true, opacity: this.theme?.stockOpacity ?? 0.16, depthWrite: false, side: THREE.DoubleSide, roughness: 0.8 });
    this.stockMat = mat;
    const m = this._rotMesh(pos, mat); m.renderOrder = 10;
    this.groups.stock.add(m);
    if (chuck) this._chuck(chuck);
    this.render();
  }
  // Futter links: Körper und drei Backen (nur zur Orientierung), Drehachse als Strichlinie
  _chuck(c) {
    const g = this.groups.bed, mat = new THREE.MeshStandardMaterial({ color: 0x8a929e, metalness: 0.6, roughness: 0.45 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(c.r, c.r, 30, 64).rotateZ(Math.PI / 2).translate(c.x - 15 - 6, 0, 0), mat);
    g.add(body);
    for (let k = 0; k < 3; k++) {
      const a = k * 2 * Math.PI / 3 + Math.PI / 2, jaw = new THREE.Mesh(new THREE.BoxGeometry(6, 8, Math.max(4, c.r - c.stock)), mat);
      const rm = (c.stock + c.r) / 2; jaw.position.set(c.x - 3, rm * Math.cos(a), rm * Math.sin(a)); jaw.rotation.x = a - Math.PI / 2;
      g.add(jaw);
    }
    const axis = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(c.x - 40, 0, 0), new THREE.Vector3(c.xEnd + 15, 0, 0)]), new THREE.LineDashedMaterial({ color: 0x7f8a99, dashSize: 3, gapSize: 2 }));
    axis.computeLineDistances(); g.add(axis);
    this.groups.bed.visible = true;
  }
  // 4-Achs: Bearbeitungsbereich als durchscheinendes Band um die Achse (x0..x1), innen die Tiefengrenze (Radius rMin)
  setRotRegion(rg) {
    if (!this.regionGrp) { this.regionGrp = new THREE.Group(); this.scene.add(this.regionGrp); }
    if (this.rotRegionObj) { clear(this.rotRegionObj); this.regionGrp.remove(this.rotRegionObj); this.rotRegionObj = null; }
    if (!rg || !(rg.x1 > rg.x0)) { this.render(); return; }
    const g = new THREE.Group(), L = rg.x1 - rg.x0, xm = (rg.x0 + rg.x1) / 2, col = 0x3d9df3;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(rg.r0 + 0.4, rg.r0 + 0.4, L, 96, 1, true).rotateZ(Math.PI / 2).translate(xm, 0, 0),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }));
    band.renderOrder = 12; g.add(band);
    const ring = (x, r, c, dash) => { const pts = []; for (let k = 0; k <= 96; k++) { const a = k / 96 * Math.PI * 2; pts.push(new THREE.Vector3(x, r * Math.cos(a), r * Math.sin(a))); } const ln = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), dash ? new THREE.LineDashedMaterial({ color: c, dashSize: 2, gapSize: 1.5 }) : new THREE.LineBasicMaterial({ color: c })); if (dash) ln.computeLineDistances(); g.add(ln); };
    ring(rg.x0, rg.r0 + 0.4, col); ring(rg.x1, rg.r0 + 0.4, col);
    if (rg.rMin != null) {
      const inner = new THREE.Mesh(new THREE.CylinderGeometry(rg.rMin, rg.rMin, L, 96, 1, true).rotateZ(Math.PI / 2).translate(xm, 0, 0),
        new THREE.MeshBasicMaterial({ color: 0xff9a3c, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide }));
      inner.renderOrder = 12; g.add(inner); ring(rg.x0, rg.rMin, 0xff9a3c, true); ring(rg.x1, rg.rMin, 0xff9a3c, true);
    }
    this.rotRegionObj = g; this.regionGrp.add(g); this.render();
  }
  // Simulations-Rohteil 4-Achs (ersetzt das Höhenraster)
  setRotSim(pos) {
    clear(this.groups.sim); this.rotSimMesh = null;
    this.simData = null;
    if (!pos) { this.render(); return; }
    const m = this._rotMesh(pos, new THREE.MeshStandardMaterial({ color: 0xdba15c, roughness: 0.7, metalness: 0.1, side: THREE.DoubleSide, flatShading: false }));
    this.groups.sim.add(m);
    this.render();
  }
  // Simulations-Rohteil 4-Achs als Abschnitte entlang X (radmesh.js, mit Lücken der Rohteil-Karte): m = { reset, n, f, ver,
  // chunks: [{ c, pos, nrm, idx }] } – nur geänderte Abschnitte kommen neu. rotSimVer(): Stand im Bild (−1: keiner)
  setRotSimChunks(m) {
    let R = this.rotSimChunks;
    if (m.reset || !R || R.group.parent !== this.groups.sim || R.n !== m.n || R.f !== m.f) {
      clear(this.groups.sim); this.simData = null; this.rotSimMesh = null;
      if (!this._rotSimMat) this._rotSimMat = new THREE.MeshStandardMaterial({ color: 0xdba15c, roughness: 0.7, metalness: 0.1, side: THREE.DoubleSide });
      R = this.rotSimChunks = { group: new THREE.Group(), meshes: new Array(m.n).fill(null), n: m.n, f: m.f, ver: -1 };
      this.groups.sim.add(R.group);
    }
    for (const ch of m.chunks) {
      const old = R.meshes[ch.c];
      if (old) { R.group.remove(old); old.geometry.dispose(); R.meshes[ch.c] = null; }
      if (!ch.idx.length) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(ch.pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(ch.nrm, 3));
      geo.setIndex(new THREE.BufferAttribute(ch.idx, 1));
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, this._rotSimMat);
      mesh.userData.chunk = ch.c;
      R.meshes[ch.c] = mesh; R.group.add(mesh);
    }
    R.ver = m.ver;
    this.render();
  }
  rotSimVer() { const R = this.rotSimChunks; return R && R.group.parent === this.groups.sim ? R.ver : -1; }
  // Simulations-Rohteil 4-Achs aus dem Radienraster (Scheibe × Winkelblock): ein Netz mit Index, das beim Nachführen nur neue
  // Positionen und Normalen bekommt (kein neues Netz je Bild, kleine Übertragung vom Rechner)
  setRotSimGrid(g) {
    let m = this.rotSimMesh;
    if (!m || m.parent !== this.groups.sim || m.userData.nx !== g.nx || m.userData.nj !== g.nj) {
      clear(this.groups.sim); this.simData = null;
      const { nx, nj } = g, nS = nx * nj, nV = nS + 2 * (nj + 1);
      const idx = new Uint32Array(((nx - 1) * nj * 6) + 2 * nj * 3);
      let o = 0;
      for (let a = 0; a < nx - 1; a++) for (let b = 0; b < nj; b++) {
        const b1 = (b + 1) % nj, k00 = a * nj + b, k01 = a * nj + b1, k10 = (a + 1) * nj + b, k11 = (a + 1) * nj + b1;
        idx[o++] = k00; idx[o++] = k11; idx[o++] = k10; idx[o++] = k00; idx[o++] = k01; idx[o++] = k11;   // Umlaufsinn: Normale nach außen
      }
      const cL = nS + nj, cR = nS + 2 * nj + 1;   // Mittelpunkte der Stirnseiten (davor je ein eigener Rand für ebene Normalen)
      for (let b = 0; b < nj; b++) {
        const b1 = (b + 1) % nj;
        idx[o++] = cL; idx[o++] = nS + b1; idx[o++] = nS + b;
        idx[o++] = cR; idx[o++] = nS + nj + 1 + b; idx[o++] = nS + nj + 1 + b1;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nV * 3), 3).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nV * 3), 3).setUsage(THREE.DynamicDrawUsage));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      const cs = new Float32Array(nj), sn = new Float32Array(nj);
      for (let b = 0; b < nj; b++) { cs[b] = Math.cos((b + 0.5) * g.dth); sn[b] = Math.sin((b + 0.5) * g.dth); }
      m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xdba15c, roughness: 0.7, metalness: 0.1, side: THREE.DoubleSide }));
      m.frustumCulled = false;
      m.userData = { nx, nj, cs, sn };
      this.rotSimMesh = m; this.groups.sim.add(m);
    }
    const { nx, nj, cs, sn } = m.userData, nS = nx * nj, P = m.geometry.attributes.position.array, N = m.geometry.attributes.normal.array;
    for (let a = 0; a < nx; a++) {
      const x = g.xs[a];
      for (let b = 0; b < nj; b++) { const k = (a * nj + b) * 3, r = g.R[a * nj + b]; P[k] = x; P[k + 1] = r * cs[b]; P[k + 2] = r * sn[b]; }
    }
    // Normalen aus den Nachbarn (Mantel: Kreuzprodukt der Tangenten entlang X und um die Achse), Stirnseiten eben
    for (let a = 0; a < nx; a++) {
      const a0 = a > 0 ? a - 1 : a, a1 = a < nx - 1 ? a + 1 : a;
      for (let b = 0; b < nj; b++) {
        const k = (a * nj + b) * 3, p0 = (a0 * nj + b) * 3, p1 = (a1 * nj + b) * 3, q0 = (a * nj + (b > 0 ? b - 1 : nj - 1)) * 3, q1 = (a * nj + (b < nj - 1 ? b + 1 : 0)) * 3;
        const ax = P[p1] - P[p0], ay = P[p1 + 1] - P[p0 + 1], az = P[p1 + 2] - P[p0 + 2], bx = P[q1] - P[q0], by = P[q1 + 1] - P[q0 + 1], bz = P[q1 + 2] - P[q0 + 2];
        let nx_ = by * az - bz * ay, ny = bz * ax - bx * az, nz = bx * ay - by * ax;
        const l = Math.hypot(nx_, ny, nz) || 1;
        N[k] = nx_ / l; N[k + 1] = ny / l; N[k + 2] = nz / l;
      }
    }
    // Stirnseiten: eigener Rand und Mittelpunkt, Normale ±X
    for (const [a, base, sg] of [[0, nS, -1], [nx - 1, nS + nj + 1, 1]]) {
      for (let b = 0; b <= nj; b++) {
        const k = (base + b) * 3;
        if (b < nj) { const s = (a * nj + b) * 3; P[k] = P[s]; P[k + 1] = P[s + 1]; P[k + 2] = P[s + 2]; } else { P[k] = g.xs[a]; P[k + 1] = 0; P[k + 2] = 0; }
        N[k] = sg; N[k + 1] = 0; N[k + 2] = 0;
      }
    }
    m.geometry.attributes.position.needsUpdate = true;
    m.geometry.attributes.normal.needsUpdate = true;
    this.render();
  }
  showTool(v) { this.groups.tool.visible = v && this.vis.tool; this.render(); }

  // ---------------- Simulations-Rohteil (Höhenraster) ----------------
  // Gewinde in der Simulation (13.11.2026): Die Höhenkarte kann keine Hinterschnitte zeigen – das Gewinde wird als
  // Schraubenfläche (Flanken zwischen Kern- und Nenn-Ø) in das auf den Außen-Ø ausgefräste Loch bzw. auf den Zapfen gelegt.
  // list: [{ key, cx, cy, rCrest, rRoot, P, zTop, zBot, right }]
  setSimThreads(list) {
    for (const m of this._simThreads || []) { this.groups.sim.remove(m); m.geometry.dispose(); m.material.dispose(); }
    this._simThreads = [];
    for (const t of list || []) {
      if (!(t.P > 0) || !(t.zTop > t.zBot)) continue;
      const nA = 48, nS = 8, nTh = Math.ceil(((t.zTop - t.zBot) / t.P + 2) * nA);
      // Profil über eine Steigung: Kamm (flach), Flanke, Grund (flach), Flanke, Kamm – Flächen je P/8
      const f = 0.125, prof = (q) => q < f ? t.rCrest : q < 0.5 - f / 2 ? t.rCrest + (t.rRoot - t.rCrest) * (q - f) / (0.5 - 1.5 * f)
        : q < 0.5 + f / 2 ? t.rRoot : q < 1 - f ? t.rRoot + (t.rCrest - t.rRoot) * (q - 0.5 - f / 2) / (0.5 - 1.5 * f) : t.rCrest;
      const pos = new Float32Array((nTh + 1) * (nS + 1) * 3);
      for (let i = 0; i <= nTh; i++) {
        const th = i / nA * Math.PI * 2, a = t.right ? -th : th;
        for (let j = 0; j <= nS; j++) {
          const q = j / nS, r = prof(q), z = Math.max(t.zBot, Math.min(t.zTop, t.zTop + t.P - t.P * i / nA - q * t.P));
          const o = (i * (nS + 1) + j) * 3; pos[o] = t.cx + r * Math.cos(a); pos[o + 1] = t.cy + r * Math.sin(a); pos[o + 2] = z;
        }
      }
      const idx = [];
      for (let i = 0; i < nTh; i++) for (let j = 0; j < nS; j++) { const a = i * (nS + 1) + j, b = a + nS + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xdba161, roughness: 0.75, metalness: 0.05, side: THREE.DoubleSide }));
      m.renderOrder = 11; this.groups.sim.add(m); this._simThreads.push(m);
    }
    this.render();
  }
  setSimStock(d, zmin, colorFn) {
    clear(this.groups.sim);
    this._simThreads = [];
    this.simData = null;
    if (!d) { this.render(); return; }
    const { nx, ny, x0, y0, h, S } = d;
    const pos = new Float32Array(nx * ny * 3), col = new Float32Array(nx * ny * 3);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      pos[k * 3] = x0 + (i + 0.5) * h; pos[k * 3 + 1] = y0 + (j + 0.5) * h; pos[k * 3 + 2] = S[k] > -1e8 ? S[k] : zmin;
    }
    const idx = [];
    // je Viereck die Diagonale mit dem kleineren Höhensprung: Wände schräg zum Raster werden glatt abgeschrägt statt
    // gezackt (feste Diagonale gibt Sägezähne). Kostet fast nichts; bei Abtrag werden nur die betroffenen Vierecke neu geteilt.
    const quad = new Int32Array(nx * ny).fill(-1);
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, e = c + 1;
      // Vierecke mit mindestens einer Rohteilzelle: außen liegende Ecken auf zmin -> Seitenwände
      if (S[a] > -1e8 || S[b] > -1e8 || S[c] > -1e8 || S[e] > -1e8) { quad[a] = idx.length; idx.push(a, b, e, a, e, c); }
    }
    const tri = (arr, o, a, nxx, P) => {
      const b = a + 1, c = a + nxx, e = c + 1;
      if (Math.abs(P[a * 3 + 2] - P[e * 3 + 2]) <= Math.abs(P[b * 3 + 2] - P[c * 3 + 2])) { arr[o] = a; arr[o + 1] = b; arr[o + 2] = e; arr[o + 3] = a; arr[o + 4] = e; arr[o + 5] = c; }
      else { arr[o] = a; arr[o + 1] = b; arr[o + 2] = c; arr[o + 3] = b; arr[o + 4] = e; arr[o + 5] = c; }
    };
    for (let q = 0; q < nx * ny; q++) if (quad[q] >= 0) tri(idx, quad[q], q, nx, pos);
    // Seitenwände (Rand des Rohteils bis zum Boden)
    const wallPos = [], wallCol = [];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx.length > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.75, metalness: 0.05, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    this.groups.sim.add(mesh);
    void wallPos; void wallCol;
    this.simData = { d, geo, zmin, colorFn, quad, tri };
    this._simRelax(0, 0, nx - 1, ny - 1);
    this.updateSimColors();
    this.render();
  }
  updateSimHeights(S, box) {
    const sd = this.simData; if (!sd) return;
    const { nx, ny } = sd.d;
    const p = sd.geo.attributes.position.array;
    const i0 = box ? Math.max(0, box[0]) : 0, j0 = box ? Math.max(0, box[1]) : 0, i1 = box ? Math.min(nx - 1, box[2]) : nx - 1, j1 = box ? Math.min(ny - 1, box[3]) : ny - 1;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * nx + i; p[k * 3 + 2] = S[k] > -1e8 ? S[k] : sd.zmin; }
    this._simRelax(i0 - 3, j0 - 3, i1 + 3, j1 + 3);
    sd.geo.attributes.position.needsUpdate = true;
    if (sd.quad) {   // Diagonalen der geänderten Vierecke neu wählen
      const ix = sd.geo.index.array;
      for (let j = Math.max(0, j0 - 1); j <= Math.min(ny - 2, j1); j++) for (let i = Math.max(0, i0 - 1); i <= Math.min(nx - 2, i1); i++) { const q = j * nx + i; if (sd.quad[q] >= 0) sd.tri(ix, sd.quad[q], q, nx, p); }
      sd.geo.index.needsUpdate = true;
    }
    if (sd.colorFn) this.updateSimColors(box);
    sd.geo.computeBoundingSphere();
    this.render();
  }
  // Stufen glätten (nur Anzeige): Punkte an einer Stufe seitlich auf die geglättete Stufenlinie schieben (Anteil „oben“
  // im Binomialfilter 5 × 5 = 0,5; höchstens 0,75 Zelle). Kanten schräg zum Raster werden so glatt statt treppig.
  _simRelax(i0, j0, i1, j1) {
    const sd = this.simData; if (!sd) return;
    const { nx, ny, x0, y0, h } = sd.d, p = sd.geo.attributes.position.array;
    i0 = Math.max(0, i0); j0 = Math.max(0, j0); i1 = Math.min(nx - 1, i1); j1 = Math.min(ny - 1, j1);
    const zAt = (i, j) => p[((j < 0 ? 0 : j >= ny ? ny - 1 : j) * nx + (i < 0 ? 0 : i >= nx ? nx - 1 : i)) * 3 + 2];
    const W = [1, 4, 6, 4, 1];
    const frac = (i, j, t) => { let v = 0; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) if (zAt(i + a, j + b) >= t) v += W[a + 2] * W[b + 2]; return v / 256; };
    const minStep = Math.max(0.08, 0.3 * h);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * nx + i, z = p[k * 3 + 2];
      let dx = 0, dy = 0;
      const zl = zAt(i - 1, j), zr = zAt(i + 1, j), zd = zAt(i, j - 1), zu = zAt(i, j + 1);
      const cx = Math.abs(zl + zr - 2 * z), cy = Math.abs(zd + zu - 2 * z);
      // Stufe: einseitiger Sprung (auf gleichmäßigen Schrägen bleibt alles, wie es ist)
      if ((cx > minStep && cx > 0.5 * Math.max(Math.abs(zr - z), Math.abs(z - zl))) || (cy > minStep && cy > 0.5 * Math.max(Math.abs(zu - z), Math.abs(z - zd)))) {
        let mx = -Infinity, mn = Infinity;
        for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const v = zAt(i + a, j + b); if (v > mx) mx = v; if (v < mn) mn = v; }
        const t = (mx + mn) / 2, f = frac(i, j, t), gx = (frac(i + 1, j, t) - frac(i - 1, j, t)) / 2, gy = (frac(i, j + 1, t) - frac(i, j - 1, t)) / 2, g2 = gx * gx + gy * gy;
        if (g2 > 1e-4) {
          const dd = (0.5 - f) / g2; dx = dd * gx; dy = dd * gy;
          const L = Math.hypot(dx, dy); if (L > 0.75) { dx *= 0.75 / L; dy *= 0.75 / L; }
        }
      }
      p[k * 3] = x0 + (i + 0.5 + dx) * h; p[k * 3 + 1] = y0 + (j + 0.5 + dy) * h;
    }
  }
  updateSimColors(box) {
    const sd = this.simData; if (!sd) return;
    const { nx, ny } = sd.d;
    const c = sd.geo.attributes.color.array, p = sd.geo.attributes.position.array;
    const i0 = box ? Math.max(0, box[0]) : 0, j0 = box ? Math.max(0, box[1]) : 0, i1 = box ? Math.min(nx - 1, box[2]) : nx - 1, j1 = box ? Math.min(ny - 1, box[3]) : ny - 1;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * nx + i;
      const rgb = sd.colorFn ? sd.colorFn(k, p[k * 3 + 2]) : [0.86, 0.62, 0.36];
      c[k * 3] = rgb[0]; c[k * 3 + 1] = rgb[1]; c[k * 3 + 2] = rgb[2];
    }
    sd.geo.attributes.color.needsUpdate = true;
    this.render();
  }

  // ---------------- Sichtbarkeit / Ansichten ----------------
  // Stützbolzen: orange, leicht durchscheinend (gehören zum Rohteil, werden nicht gefräst); sel = hervorgehobene Nummer
  setSupports(list, sel = -1) {
    clear(this.groups.supports);
    for (let i = 0; i < (list || []).length; i++) {
      const pos = list[i]; if (!pos || !pos.length) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.computeVertexNormals();
      const on = i === sel;
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: on ? 0xffb020 : 0xf08a24, transparent: true, opacity: on ? 0.9 : 0.7, roughness: 0.6, emissive: on ? 0x442200 : 0x000000 }));
      m.renderOrder = 5;
      this.groups.supports.add(m);
    }
    this.render();
  }
  // Haltekörper (nur zum Fräsen): türkis, halb durchsichtig, mit Kanten – deutlich anders als das Teil
  setHold(pos) {
    clear(this.groups.hold);
    if (pos && pos.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x2ec4b6, transparent: true, opacity: 0.5, roughness: 0.6, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
      m.renderOrder = 6; this.groups.hold.add(m);
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), new THREE.LineBasicMaterial({ color: 0x1a9e92, transparent: true, opacity: 0.8 }));
      e.renderOrder = 6; this.groups.hold.add(e);
    }
    this.render();
  }
  setVisible(key, v) {
    this.vis[key] = v;
    if (key === 'model') { this.groups.model.visible = v; this.groups.hold.visible = v; }
    if (key === 'stock') { this.groups.stock.visible = v && !this.simActive; this.groups.sim.visible = v && this.simActive; }
    if (key === 'paths') this.groups.paths.visible = v;
    if (key === 'tool') this.groups.tool.visible = v;
    if (key === 'ghost') this.groups.ghost.visible = v;
    this.render();
  }
  // Negativ-Aufnahme: das gewendete Teil halb durchsichtig in der Tasche (null = keins)
  setGhost(pos) {
    clear(this.groups.ghost);
    this.groups.ghost.visible = this.vis.ghost;
    if (pos && pos.length) {
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x6fa8ff, metalness: 0.1, roughness: 0.6, transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide }));
      mesh.renderOrder = 4; this.groups.ghost.add(mesh);
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), new THREE.LineBasicMaterial({ color: 0x9cc4ff, transparent: true, opacity: 0.6, depthWrite: false }));
      e.renderOrder = 5; this.groups.ghost.add(e);
    }
    this.render();
  }
  setSimActive(on) {
    this.simActive = on;
    this.groups.stock.visible = this.vis.stock && !on;
    this.groups.sim.visible = this.vis.stock && on;
    this.render();
  }
  bounds() {
    const b = new THREE.Box3();
    for (const k of ['model', 'stock']) if (this.groups[k].children.length) b.expandByObject(this.groups[k]);
    if (b.isEmpty()) b.set(new THREE.Vector3(-50, -50, -10), new THREE.Vector3(50, 50, 30));
    return b;
  }
  // Ansicht aus Richtung (Ansichtswürfel) oder benannt; immer passend eingepasst
  setView(name) {
    const dirs = { top: [0, -0.0001, 1], bottom: [0, 0.0001, -1], front: [0, -1, 0.0001], back: [0, 1, 0.0001], right: [1, 0, 0.0001], left: [-1, 0, 0.0001], iso: [0.8, -1, 0.85], home: [0.8, -1, 0.85] };
    const d = Array.isArray(name) ? new THREE.Vector3(...name) : new THREE.Vector3(...(dirs[name] || dirs.iso));
    this._fitDir(d.normalize());
  }
  // Einpassen in der aktuellen Blickrichtung (Taste F)
  fit() { this._fitDir(this.camera.position.clone().sub(this.controls.target).normalize()); }
  _fitDir(d) {
    const b = this.bounds(), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
    const r = Math.max(s.x, s.y, s.z) * 0.5 + 1;
    const pc = this.perspCam;
    const vf = pc.fov * Math.PI / 360, hf = Math.atan(Math.tan(vf) * pc.aspect);
    const dist = r / Math.sin(Math.min(vf, hf)) * 1.1;
    for (const cam of [this.perspCam, this.orthoCam]) { cam.position.copy(c).addScaledVector(d, dist); cam.up.set(0, 0, 1); }
    pc.near = dist / 100; pc.far = dist * 20; pc.updateProjectionMatrix();
    this.orthoHalf = r * 1.1 / Math.min(1, pc.aspect);
    this.orthoCam.zoom = 1; this._orthoFrustum();
    this.controls.target.copy(c);
    this.controls.update();
    this.render();
  }
  _orthoFrustum() {
    const a = this.perspCam.aspect || 1, hh = this.orthoHalf;
    const oc = this.orthoCam;
    oc.left = -hh * a; oc.right = hh * a; oc.top = hh; oc.bottom = -hh;
    oc.near = -100000; oc.far = 100000;
    oc.updateProjectionMatrix();
  }
  zoomBy(f) {
    if (this.camera.isOrthographicCamera) { this.camera.zoom = Math.max(0.02, Math.min(500, this.camera.zoom / f)); this.camera.updateProjectionMatrix(); }
    else { const t = this.controls.target; this.camera.position.sub(t).multiplyScalar(f).add(t); }
    this.controls.update(); this.render();
  }
  get ortho() { return this.camera === this.orthoCam; }
  setOrtho(on) {
    if (on === this.ortho) return;
    const from = this.camera, to = on ? this.orthoCam : this.perspCam;
    const t = this.controls.target, dist = from.position.distanceTo(t);
    to.position.copy(from.position); to.up.copy(from.up); to.quaternion.copy(from.quaternion);
    if (on) {
      // gleiche sichtbare Größe wie in der Perspektive
      const half = dist * Math.tan(this.perspCam.fov * Math.PI / 360);
      this.orthoCam.zoom = this.orthoHalf / Math.max(1e-6, half); this._orthoFrustum();
    } else {
      const half = this.orthoHalf / this.orthoCam.zoom;
      const nd = half / Math.tan(this.perspCam.fov * Math.PI / 360);
      to.position.copy(t).add(from.position.clone().sub(t).normalize().multiplyScalar(nd));
    }
    this.camera = to;
    this.controls.object = to;
    if (this.tc) this.tc.camera = to;
    this.controls.update();
    this.render();
  }

  // ---------------- Rohteil im Bild verschieben (Pfeile) oder Modell darin drehen (Ring um Z) ----------------
  // opts.showZ = false: nur X/Y-Pfeile (Kopien ziehen)
  setGizmo(pos, cbs, mode = 'translate', opts = {}) {
    if (!this.tc) {
      this.tc = new TransformControls(this.camera, this.renderer.domElement);
      this.tc.setSize(0.8);
      this.tcObj = new THREE.Object3D();
      this.scene.add(this.tcObj);
      this.scene.add(this.tc.getHelper());
      // Drehen: Vorschau = Rohteil und Nullpunkt drehen sich um den Ringmittelpunkt; Ergebnis kommt beim Loslassen
      const spin = (a) => {
        const P = this.tcObj.position;
        for (const g of [this.groups.stock, this.groups.origin]) {
          g.rotation.z = a;
          g.position.set(P.x - (P.x * Math.cos(a) - P.y * Math.sin(a)), P.y - (P.x * Math.sin(a) + P.y * Math.cos(a)), 0);
        }
      };
      const delta = () => this.tc.mode === 'rotate' ? { rz: (this.tcObj.rotation.z - (this._gzRot || 0)) * 180 / Math.PI } : this.tcObj.position.clone().sub(this._gzStart || this.tcObj.position);
      this.tc.addEventListener('dragging-changed', (e) => {
        this.controls.enabled = !e.value;
        if (e.value) { this._gzStart = this.tcObj.position.clone(); this._gzRot = this.tcObj.rotation.z; return; }
        const d = delta();
        if (this.tc.mode === 'rotate') { spin(0); this.tcObj.rotation.z = 0; }
        this._gz?.onEnd?.(d);
      });
      this.tc.addEventListener('objectChange', () => {
        if (this.tc.mode === 'rotate') spin(this.tcObj.rotation.z - (this._gzRot || 0));
        else this._gz?.onChange?.(delta());
      });
      this.tc.addEventListener('change', () => this.render());
    }
    this._gz = cbs;
    const rot = mode === 'rotate';
    this.tc.setMode(rot ? 'rotate' : 'translate');
    this.tc.showX = !rot; this.tc.showY = !rot; this.tc.showZ = rot || opts.showZ !== false;
    this.tc.setRotationSnap(rot ? Math.PI / 36 : null);   // 5°-Schritte
    this.tc.setSpace(rot ? 'local' : 'world');
    if (pos) { this.tcObj.position.set(pos[0], pos[1], pos[2]); this.tcObj.rotation.set(0, 0, 0); this.tc.attach(this.tcObj); }
    else this.tc.detach();
    this.render();
  }
  get gizmoMode() { return this.tc && this.tc.object ? this.tc.mode : null; }
  get gizmoActive() { return !!(this.tc && this.tc.object); }

  // ---------------- Messen ----------------
  // Treffer auf Modell/Rohteil mit Einrasten: Ecke (12 px), Kante (8 px), Kreismitte (14 px), sonst Fläche
  measurePick(e) {
    // Punkt am Rohteil antippen: Einrasten an den vorgegebenen Punkten (Ecken, Kanten-/Flächenmitten, Kreismitten) im
    // Umkreis von 22 px; sonst (oder mit Umschalt) der Punkt auf der Rohteil-Fläche
    if (this.modeCb?.stockOnly) {
      if (!e.shiftKey) {
        let best = null, bd = 22;
        for (const s of this.modeCb.snapPts || []) { const q = this._worldToPx(s.p[0], s.p[1], s.p[2]), d = Math.hypot(q[0] - e.clientX, q[1] - e.clientY); if (d < bd) { bd = d; best = s; } }
        if (best) return { p: new THREE.Vector3(best.p[0], best.p[1], best.p[2]), kind: best.kind, rel: best.rel };
      }
      const st = []; this.groups.stock.children.forEach(c => c.isMesh && st.push(c));
      if (!st.length) return null;
      this.raycaster.setFromCamera(this._ndc(e), this.camera);
      const hit = this.raycaster.intersectObjects(st, false)[0];
      return hit ? { p: hit.point.clone(), kind: 'Punkt auf dem Rohteil' } : null;
    }
    // Ziele, die verdecken: Modell und Simulation. Das Rohteil ist durchsichtig – es zählt nur, wo kein Modell getroffen
    // wird (sonst landete jeder Punkt auf der Rohteil-Hülle vor dem Modell)
    const targets = [], back = [];
    if (this.modelMesh && (this.groups.model.visible || this.modeCb?.modelOnly)) targets.push(this.modelMesh);
    if (this.modeCb?.modelOnly) { /* nur Modell (Nullpunkt antippen) */ }
    else if (this.simActive && this.groups.sim.visible) this.groups.sim.children.forEach(c => c.isMesh && targets.push(c));
    else if (this.groups.stock.visible) this.groups.stock.children.forEach(c => c.isMesh && back.push(c));
    if (!targets.length && !back.length) return null;
    // Fangen je Art abschaltbar (Messen): Ecken, Mitten, Kreise, Kanten, Rohteil
    const sm = this.modeCb?.snapMask || {}, on = (k) => sm[k] !== false;
    this.raycaster.setFromCamera(this._ndc(e), this.camera);
    const ray = this.raycaster.ray.clone();
    const hit = targets.length ? this.raycaster.intersectObjects(targets, false)[0] : undefined;
    const backHit = hit || !back.length ? null : this.raycaster.intersectObjects(back, false)[0];
    // Bildschirm-Abstand, Tiefe entlang der Blickrichtung, verdeckt (Strahl unter der Maus trifft deutlich davor)
    const P2 = this._projector(), mx = e.clientX, my = e.clientY;
    const dpxW = (x, y, z) => { const q = P2(x, y, z); return Math.hypot(q[0] - mx, q[1] - my); };
    const cam = this.camera, vd = new THREE.Vector3(); cam.getWorldDirection(vd);
    const depth = (x, y, z) => (x - cam.position.x) * vd.x + (y - cam.position.y) * vd.y + (z - cam.position.z) * vd.z;
    const tolD = Math.max(0.2, this._viewDist() * 0.004), dHit = hit ? depth(hit.point.x, hit.point.y, hit.point.z) : Infinity;
    const hidden = (x, y, z) => dHit < depth(x, y, z) - tolD;
    // sichtbar? Schnell über den Strahl unter der Maus, im Zweifel genau: Strahl von der Kamera zum Punkt
    const rc2 = new THREE.Raycaster();
    const visible = (x, y, z) => {
      if (!hidden(x, y, z)) return true;
      const P = new THREE.Vector3(x, y, z), o = cam.isOrthographicCamera ? P.clone().addScaledVector(vd, -1e4) : cam.position.clone();
      rc2.set(o, P.clone().sub(o).normalize());
      const h = rc2.intersectObjects(targets, false)[0];
      return !h || h.distance >= o.distanceTo(P) - Math.max(0.05, tolD * 0.25);
    };
    // zeigt die Ebene (Normale n) am Punkt zur Kamera?
    const facing = (n, x, y, z) => cam.isOrthographicCamera ? -(n[0] * vd.x + n[1] * vd.y + n[2] * vd.z) > 0.05
      : n[0] * (cam.position.x - x) + n[1] * (cam.position.y - y) + n[2] * (cam.position.z - z) > 0;
    // Fangen (nicht mit Umschalt) in allen Richtungen, in die ebene Flächen zeigen (oben, unten, Seiten, schräg):
    // Kreise, Bögen und gerundete Ecken je Richtung in eigenen Koordinaten (lokal: z = Höhe entlang der Flächennormale)
    const snapOn = this.modelMesh && !e.shiftKey && (this.groups.model.visible || this.modeCb?.modelOnly);
    const FR = snapOn ? this._snapFrames() : [];
    const EF = snapOn ? this._edgeFeat() : null;
    // nächster sichtbarer Fangpunkt aus einer Liste [x,y,z]* innerhalb lim Pixel
    const nearPt = (arr, lim) => {
      const c = []; for (let i = 0; i < arr.length; i += 3) { const d = dpxW(arr[i], arr[i + 1], arr[i + 2]); if (d < lim) c.push([d, i]); }
      c.sort((a, b) => a[0] - b[0]);
      for (const [, i] of c.slice(0, 4)) if (visible(arr[i], arr[i + 1], arr[i + 2])) return new THREE.Vector3(arr[i], arr[i + 1], arr[i + 2]);
      return null;
    };
    // 0) echte Ecke (Knick der Formkanten) im Umkreis von 10 px und Kantenmitte direkt unter der Maus (8 px) gehen vor
    const corner = snapOn && on('corner') ? nearPt(EF.corners, 10) : null;
    if (corner) return { p: corner, kind: 'Ecke', circle: null };
    const mid = snapOn && on('mid') ? nearPt(EF.mids, 8) : null;
    if (mid) return { p: mid, kind: 'Kantenmitte', circle: null };
    // Kreis/Bogen: Mitte auf Höhe z (Rand oder Boden); bei Bohrungen die Tiefe bis zum Boden bzw. „durchgehend“
    const circHit = (c, fr, z = c.zmax, kind = null) => {
      const ring = Object.assign(this._ring(c, fr), z !== c.zmax ? { zmax: z } : {});
      if (c.full) Object.assign(ring, this._holeDepth(c, fr));
      return { p: new THREE.Vector3(...frW(fr, c.cx, c.cy, z)), kind: kind || (c.full ? 'Kreismitte' : 'Bogenmitte'), snapCircle: ring, circle: ring, n: [...fr.n] };
    };
    // 1) Kreis antippen = Kreismitte: auf dem Rand, auf der Wand oder an die Mitte zeigen (Umschalt: genau, ohne Mitte).
    // Bögen (Halbkreis …) über ihren Rand oder ihre Wand; kleine Bögen (gerundete Ecken) ergeben die gedachte Ecke, nur
    // direkt an ihrer Mitte die Bogenmitte. Je Richtung in deren Koordinaten; nur Ränder, die zur Kamera zeigen.
    let hp = null, hf = null, hs = Infinity, hz0 = null;
    const W0 = hit?.point, nW = hit ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : null;
    if (snapOn && on('circle') && hit && hit.object === this.modelMesh) {
      const W1 = W0.clone().add(new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion));
      const q0 = P2(W0.x, W0.y, W0.z), q1 = P2(W1.x, W1.y, W1.z);
      const mmPx = 1 / Math.max(1e-6, Math.hypot(q1[0] - q0[0], q1[1] - q0[1]));
      const rimTol = Math.max(0.15, 10 * mmPx), zTol = Math.max(0.05, rimTol);
      for (const fr of FR) {
        const [hx, hy, hz] = frL(fr, W0.x, W0.y, W0.z), nz = frL(fr, nW.x, nW.y, nW.z)[2], vertical = Math.abs(nz) < 0.2;
        for (const c of fr.arcs) {
          const dxy = Math.hypot(hx - c.cx, hy - c.cy);
          if (dxy > c.r + rimTol) continue;
          const C = frW(fr, c.cx, c.cy, c.zmax);
          if (!facing(fr.n, ...C)) continue;
          const inArc = this._inArc(c, Math.atan2(hy - c.cy, hx - c.cx));
          const below = hz <= c.zmax + zTol;
          const wall = vertical && below && Math.abs(dxy - c.r) <= Math.max(0.05, rimTol * 0.5) && inArc;
          const rim = Math.abs(hz - c.zmax) <= zTol && Math.abs(dxy - c.r) <= rimTol && inArc;
          // Boden einer Bohrung/Senkung (ebene Fläche unter dem Rand, innerhalb des Kreises): Mitte auf Bodenhöhe –
          // bei kleinen Kreisen überall auf dem Boden, bei großen nur nahe der Mitte
          const floor = c.full && Math.abs(nz) > 0.95 && hz < c.zmax - zTol && dxy < c.r - Math.max(0.05, rimTol * 0.5)
            && (c.r / mmPx < 40 || dpxW(...frW(fr, c.cx, c.cy, hz)) < 16);
          const nearC = dpxW(...C) < 16;
          if (!(wall || rim || floor || nearC)) continue;
          // volle Kreise vor Bögen, Boden/Rand/Wand vor Mitte, nächste Höhe, dann kleinster Kreis
          const score = floor ? c.r : (c.full ? 0 : 1e6) + (wall || rim ? 0 : 1e3) + Math.min(500, 10 * Math.max(0, c.zmax - hz)) + c.r;
          if (score < hs) { hs = score; hp = c; hf = fr; hz0 = floor ? hz : null; }
        }
      }
      // auf Rand, Wand oder Boden eines ganzen Kreises gezeigt: das gilt vor allem anderen
      if (hp && hs < 1e3) return hz0 !== null ? circHit(hp, hf, hz0, 'Kreismitte Boden') : circHit(hp, hf);
    }
    if (snapOn) {
      // 2) gedachte Ecke einer gerundeten Ecke (verlängerte Kanten) im Umkreis von 14 px – auch neben dem Modell
      let vc = null, vf = null, vdist = 14;
      if (on('corner')) for (const fr of FR) for (const c of fr.corners) {
        const W = frW(fr, c.x, c.y, c.z);
        if (!facing(fr.n, ...W)) continue;
        const d = dpxW(...W);
        if (d >= vdist || !visible(...W)) continue;
        vdist = d; vc = c; vf = fr;
      }
      if (vc) return { p: new THREE.Vector3(...frW(vf, vc.x, vc.y, vc.z)), kind: 'Ecke (verlängert)', snapCorner: this._cornerRing(vc, vf), circle: null };
      // 3) in eine Bohrung hinein gezeigt (der Strahl geht durch die Öffnung oder knapp über ihren Rand, trifft dahinter
      // oder gar nicht): Mitte der nächsten Öffnung
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
      const mmAt = (x, y, z) => { const a = P2(x, y, z), b = P2(x + right.x, y + right.y, z + right.z); return 1 / Math.max(1e-6, Math.hypot(b[0] - a[0], b[1] - a[1])); };
      let op = null, of = null, od = Infinity;
      if (on('circle')) for (const fr of FR) {
        const n = fr.n, dn = ray.direction.x * n[0] + ray.direction.y * n[1] + ray.direction.z * n[2];
        if (Math.abs(dn) < 1e-9) continue;
        const hl = hit && hit.object === this.modelMesh ? frL(fr, W0.x, W0.y, W0.z) : null;
        for (const c of fr.arcs) {
          if (!c.full) continue;
          const C = frW(fr, c.cx, c.cy, c.zmax);
          if (!facing(n, ...C)) continue;
          // Treffer liegt in der Bohrung selbst (Boden, Wand): dort gemessen, nicht oben an der Öffnung
          if (hl && hl[2] < c.zmax - 0.02 && Math.hypot(hl[0] - c.cx, hl[1] - c.cy) < c.r + 0.02) continue;
          const t = ((C[0] - ray.origin.x) * n[0] + (C[1] - ray.origin.y) * n[1] + (C[2] - ray.origin.z) * n[2]) / dn;
          if (!(t > 0)) continue;
          const X = ray.origin.clone().addScaledVector(ray.direction, t);
          if (Math.hypot(X.x - C[0], X.y - C[1], X.z - C[2]) >= c.r + Math.max(0.15, 6 * mmAt(...C))) continue;
          const dX = depth(X.x, X.y, X.z);
          if (!(dX < dHit - tolD)) continue;
          if (!op || dX < od - 1e-6 || (Math.abs(dX - od) < 1e-6 && c.r < op.r)) { op = c; of = fr; od = dX; }
        }
      }
      if (op) return circHit(op, of);
    }
    // 4) Formkanten (wie gezeichnet): echte Ecke 12 px, Kantenmitte 10 px, Kante 8 px – nur sichtbare; dazwischen die
    // Punkte am Rohteil (Ecken, Kanten- und Flächenmitten)
    const onModel = hit && hit.object === this.modelMesh;
    let best = hit ? { p: hit.point.clone(), kind: onModel ? 'Fläche' : 'Punkt auf dem Rohteil', n: onModel ? [nW.x, nW.y, nW.z] : null, g: onModel && this.faceGroups ? this.faceGroups[hit.faceIndex] : undefined }
      : backHit ? { p: backHit.point.clone(), kind: 'Punkt auf dem Rohteil' } : null;
    const c = snapOn && on('corner') ? nearPt(EF.corners, 12) : null, m = c || !(snapOn && on('mid')) ? null : nearPt(EF.mids, 10);
    let sp = null;
    if (!c && !m && on('stock') && back.length) {
      let bd = 12;
      for (const s of this.modeCb?.stockPts || []) { const d = dpxW(...s.p); if (d < bd && visible(...s.p)) { bd = d; sp = s; } }
    }
    if (c) best = { p: c, kind: 'Ecke' };
    else if (m) best = { p: m, kind: 'Kantenmitte' };
    else if (sp) return { p: new THREE.Vector3(...sp.p), kind: sp.kind, circle: null };
    else if (snapOn && on('edge')) {
      const s = EF.seg; let bd = 8, bp = null, bs = null;
      for (let i = 0; i < s.length; i += 6) {
        const a = P2(s[i], s[i + 1], s[i + 2]), b = P2(s[i + 3], s[i + 4], s[i + 5]);
        const ux = b[0] - a[0], uy = b[1] - a[1], L2 = ux * ux + uy * uy;
        const t = L2 > 1e-9 ? Math.max(0, Math.min(1, ((mx - a[0]) * ux + (my - a[1]) * uy) / L2)) : 0;
        const d = Math.hypot(a[0] + ux * t - mx, a[1] + uy * t - my);
        if (d >= bd) continue;
        const x = s[i] + (s[i + 3] - s[i]) * t, y = s[i + 1] + (s[i + 4] - s[i + 1]) * t, z = s[i + 2] + (s[i + 5] - s[i + 2]) * t;
        if (!visible(x, y, z)) continue;
        bd = d; bp = new THREE.Vector3(x, y, z); bs = [s[i], s[i + 1], s[i + 2], s[i + 3], s[i + 4], s[i + 5]];
      }
      // seg: die ganze gerade Kante (für „Schnittpunkt zweier Kanten“)
      if (bp) best = { p: bp, kind: 'Kante', seg: straightEdge(bs, s) };
    }
    if (!hit) { if (best) best.circle = null; return best; }
    // Kreis (Bohrung/Zapfen) der Fläche unter dem Mauszeiger (für den Durchmesser beim Messen)
    let circle = null;
    if (onModel && this.faceGroups && on('circle')) circle = this._groupCircle(this.faceGroups[hit.faceIndex]);
    // 5) an die Mitte eines Kreises gezeigt oder Bogen (Halbkreis, gerundete Ecke) unter der Maus
    // (ein Bogen ersetzt keine gefangene Ecke oder Kantenmitte)
    if (hp && (hp.full || !(best.kind === 'Ecke' || best.kind === 'Kantenmitte'))) {
      const vc = !hp.full && on('corner') && hf.corners.find(v => v.arc === hp || (Math.hypot(v.arc.cx - hp.cx, v.arc.cy - hp.cy) < 0.02 && Math.abs(v.arc.r - hp.r) < 0.02 && Math.abs(v.z - hp.zmax) < 0.05));
      if (vc && dpxW(...frW(hf, hp.cx, hp.cy, hp.zmax)) >= 16) return { p: new THREE.Vector3(...frW(hf, vc.x, vc.y, vc.z)), kind: 'Ecke (verlängert)', snapCorner: this._cornerRing(vc, hf), circle: null };
      const r = circHit(hp, hf); best = r; circle = r.circle;
    }
    best.circle = circle;
    return best;
  }
  // Tiefe einer Bohrung (Kreis c in Richtung fr): Strahl von der Kreismitte knapp unter dem Rand nach unten.
  // Trifft er nichts, geht sie durch; trifft er gleich Material, ist es ein Zapfen (keine Angabe).
  _holeDepth(c, fr) {
    if (!this.modelMesh) return {};
    const n = new THREE.Vector3(...fr.n), o = new THREE.Vector3(...frW(fr, c.cx, c.cy, c.zmax + 0.01));
    const rc = new THREE.Raycaster(o, n.clone().negate());
    const h = rc.intersectObject(this.modelMesh, false)[0];
    if (!h) return { through: true };
    return h.distance > 0.05 ? { depth: h.distance - 0.01 } : {};
  }
  // Kreise, Bögen und gerundete Ecken je Flächenrichtung, Formkanten (einmal je Modell)
  _snapFrames() { if (!this._sf) this._sf = this.modelPos ? snapFrames(this.modelPos) : []; return this._sf; }
  _edgeFeat() { if (!this._ef) this._ef = this.modelPos ? edgeFeatures(this.modelPos) : { seg: [], corners: [], mids: [] }; return this._ef; }
  // Kreis/Ecke mit Lage (R: lokale Achsen) für die Anzeige
  _ring(c, fr) { return Object.assign({}, c, { R: fr.R }); }
  _cornerRing(c, fr) { return Object.assign({}, c.arc, { x: c.x, y: c.y, zmax: c.z, e0: c.e0, e1: c.e1, R: fr.R }); }
  _viewDist() { return this.camera.isOrthographicCamera ? this.orthoHalf / this.camera.zoom : this.camera.position.distanceTo(this.controls.target); }
  // schnelle Bildschirm-Projektion für viele Punkte (Matrix und Fenstergröße einmal)
  _projector() {
    this.camera.updateMatrixWorld();
    const M = new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse).elements;
    const r = this.renderer.domElement.getBoundingClientRect();
    return (x, y, z) => {
      const w = M[3] * x + M[7] * y + M[11] * z + M[15];
      return [r.left + ((M[0] * x + M[4] * y + M[8] * z + M[12]) / w + 1) / 2 * r.width, r.top + (1 - (M[1] * x + M[5] * y + M[9] * z + M[13]) / w) / 2 * r.height];
    };
  }
  // liegt Winkel a im überdeckten Bereich des Bogens c?
  _inArc(c, a) { if (c.full) return true; let t = (a - c.a0) % (2 * Math.PI); if (t < 0) t += 2 * Math.PI; return t <= c.span + 0.05; }
  _groupCircle(g) {
    this._circCache = this._circCache || new Map();
    if (this._circCache.has(g)) return this._circCache.get(g);
    const P = this.modelPos, G = this.faceGroups;
    const xs = [], ys = [];
    let nzMax = 0, zTop = -Infinity, zBot = Infinity;
    if (!this._groupTris && G) { this._groupTris = new Map(); for (let t = 0; t < G.length; t++) { const l = this._groupTris.get(G[t]); if (l) l.push(t); else this._groupTris.set(G[t], [t]); } }
    const tris = this._groupTris?.get(g);
    for (let q = 0, nq = tris ? tris.length : G.length; q < nq; q++) {
      const t = tris ? tris[q] : q;
      if (!tris && G[t] !== g) continue;
      const o = t * 9;
      const ux = P[o + 3] - P[o], uy = P[o + 4] - P[o + 1], uz = P[o + 5] - P[o + 2], vx = P[o + 6] - P[o], vy = P[o + 7] - P[o + 1], vz = P[o + 8] - P[o + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1;
      nzMax = Math.max(nzMax, Math.abs(nz / l));
      for (let k = 0; k < 3; k++) { xs.push(P[o + k * 3]); ys.push(P[o + k * 3 + 1]); zTop = Math.max(zTop, P[o + k * 3 + 2]); zBot = Math.min(zBot, P[o + k * 3 + 2]); }
      if (xs.length > 30000) break;
    }
    let res = null;
    if (xs.length >= 12 && nzMax < 0.1) {
      // Kreis nach kleinsten Quadraten (Kasa): x² + y² + D x + E y + F = 0
      let sxx = 0, sxy = 0, syy = 0, sx = 0, sy = 0, sz = 0, sxz = 0, syz = 0; const n = xs.length;
      for (let i = 0; i < n; i++) { const x = xs[i], y = ys[i], z = x * x + y * y; sxx += x * x; sxy += x * y; syy += y * y; sx += x; sy += y; sz += z; sxz += x * z; syz += y * z; }
      const M = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]], b = [-sxz, -syz, -sz];
      const sol = solve3(M, b);
      if (sol) {
        const cx = -sol[0] / 2, cy = -sol[1] / 2, r = Math.sqrt(Math.max(0, cx * cx + cy * cy - sol[2]));
        let err = 0; for (let i = 0; i < n; i++) err = Math.max(err, Math.abs(Math.hypot(xs[i] - cx, ys[i] - cy) - r));
        if (r > 0.05 && err < Math.max(0.02, r * 0.01)) {
          // überdeckter Winkel (voller Kreis oder Bogen): größte Lücke zwischen den Punktwinkeln
          const an = xs.map((x, i) => Math.atan2(ys[i] - cy, x - cx)).sort((a, b) => a - b);
          let gap = an[0] + 2 * Math.PI - an[an.length - 1], a0 = an[0];
          for (let i = 1; i < an.length; i++) if (an[i] - an[i - 1] > gap) { gap = an[i] - an[i - 1]; a0 = an[i]; }
          res = { cx, cy, r, zmax: zTop, zmin: zBot, span: 2 * Math.PI - gap, a0 };
        }
      }
    }
    this._circCache.set(g, res);
    return res;
  }
  setMeasure(points, hover, ring = null, hints = null, lines = null) {
    if (!this._mg) { this._mg = new THREE.Group(); this._mg.renderOrder = 50; this.scene.add(this._mg); }
    clear(this._mg);
    const size = this._markerSize();
    const dot = (p, col) => { const m = new THREE.Mesh(new THREE.SphereGeometry(size, 16, 12), new THREE.MeshBasicMaterial({ color: col, depthTest: false })); m.position.copy(p); m.renderOrder = 51; this._mg.add(m); };
    const acc = new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#f0a030');
    for (const p of points) dot(p, acc);
    // mögliche Fangpunkte (Nullpunkt am Rohteil antippen): kleine, halb durchsichtige Punkte
    if (hints) for (const q of hints) { const m = new THREE.Mesh(new THREE.SphereGeometry(size * 0.9, 12, 10), new THREE.MeshBasicMaterial({ color: acc, depthTest: false, transparent: true, opacity: 0.8 })); m.position.set(q[0], q[1], q[2]); m.renderOrder = 50; this._mg.add(m); }
    // gewählte Kanten (Schnittpunkt zweier Kanten): das Kantenstück dick, die Gerade gestrichelt weit verlängert
    if (lines) for (const ln of lines) {
      const A = new THREE.Vector3(...ln.a), B = new THREE.Vector3(...ln.b), u = B.clone().sub(A).normalize(), L = this._viewDist();
      const g = new LineSegmentsGeometry(); g.setPositions([A.x, A.y, A.z, B.x, B.y, B.z]);
      const m = new LineMaterial({ color: ln.col, linewidth: 4, depthTest: false, transparent: true }); m.resolution.set(this.renderer.domElement.clientWidth, this.renderer.domElement.clientHeight);
      const l = new LineSegments2(g, m); l.renderOrder = 53; this._mg.add(l);
      const dl = new THREE.Line(new THREE.BufferGeometry().setFromPoints([A.clone().addScaledVector(u, -L), B.clone().addScaledVector(u, L)]), new THREE.LineDashedMaterial({ color: ln.col, dashSize: size * 2.5, gapSize: size * 1.5, depthTest: false }));
      dl.computeLineDistances(); dl.renderOrder = 52; this._mg.add(dl);
    }
    if (hover) dot(hover, 0xffffff);
    this._snapLabel = null;
    if (ring) {
      // erkannter Kreis/Bogen (bzw. gerundete Ecke): der Bogen dick in Grün, beim Bogen der Rest des Kreises gestrichelt,
      // bei der Ecke die verlängerten Wände bis zur gedachten Ecke – so ist klar, worauf sich der Punkt bezieht
      // lokale Lage (R: Kreis auf einer Seiten- oder Unterfläche); ohne R waagerecht
      const z = ring.zmax, green = 0x40e090, Wv = (x, y, zz) => new THREE.Vector3(...(ring.R ? frW(ring, x, y, zz) : [x, y, zz])), thick = (pts) => {
        const pos = []; for (let k = 1; k < pts.length; k++) pos.push(pts[k - 1].x, pts[k - 1].y, pts[k - 1].z, pts[k].x, pts[k].y, pts[k].z);
        const g = new LineSegmentsGeometry(); g.setPositions(pos);
        const m = new LineMaterial({ color: green, linewidth: 4, depthTest: false, transparent: true }); m.resolution.set(this.renderer.domElement.clientWidth, this.renderer.domElement.clientHeight);
        const l = new LineSegments2(g, m); l.renderOrder = 53; this._mg.add(l);
      };
      const dashed = (pts, col) => { const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({ color: col, dashSize: size * 2.5, gapSize: size * 1.5, depthTest: false })); l.computeLineDistances(); l.renderOrder = 52; this._mg.add(l); };
      const arcPts = (a0, span, n) => { const out = []; for (let k = 0; k <= n; k++) { const a = a0 + span * k / n; out.push(Wv(ring.cx + ring.r * Math.cos(a), ring.cy + ring.r * Math.sin(a), z)); } return out; };
      const full = ring.full || !(ring.span < 5.2) || ring.a0 === undefined;
      if (full) thick(arcPts(0, 2 * Math.PI, 96));
      else { thick(arcPts(ring.a0, ring.span, 48)); if (!ring.corner) dashed(arcPts(ring.a0 + ring.span, 2 * Math.PI - ring.span, 64), 0xbfe8d0); }
      if (ring.corner) {
        const C = Wv(ring.corner[0], ring.corner[1], z);
        dashed([Wv(ring.e0[0], ring.e0[1], z), C], 0xffffff); dashed([Wv(ring.e1[0], ring.e1[1], z), C], 0xffffff);
      }
      if (ring.label) { const L = ring.corner ? Wv(ring.corner[0], ring.corner[1], z) : Wv(ring.cx, ring.cy, z); this._snapLabel = { x: L.x, y: L.y, z: L.z, text: ring.label, cls: 'snap' }; }
      const cr = Math.min(ring.r * 0.35, size * 6), x0 = ring.cx, y0 = ring.cy;
      const cross = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints([Wv(x0 - cr, y0, z), Wv(x0 + cr, y0, z), Wv(x0, y0 - cr, z), Wv(x0, y0 + cr, z)]), new THREE.LineBasicMaterial({ color: acc, depthTest: false }));
      cross.renderOrder = 52; if (!ring.corner) this._mg.add(cross);
    }
    this._setLabels();
    if (points.length === 2) {
      const [a, b] = points;
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), new THREE.LineBasicMaterial({ color: acc, depthTest: false }));
      line.renderOrder = 50; this._mg.add(line);
      // Hilfslinien ΔX, ΔY, ΔZ
      const c1 = new THREE.Vector3(b.x, a.y, a.z), c2 = new THREE.Vector3(b.x, b.y, a.z);
      const mk = (p, q, col) => { const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([p, q]), new THREE.LineDashedMaterial({ color: col, dashSize: size * 2, gapSize: size, depthTest: false })); l.computeLineDistances(); l.renderOrder = 49; this._mg.add(l); };
      mk(a, c1, 0xff5050); mk(c1, c2, 0x50e070); mk(c2, b, 0x5090ff);
    }
    this.render();
  }
  _markerSize() { const d = this.camera.isOrthographicCamera ? (this.orthoHalf / this.camera.zoom) : this.camera.position.distanceTo(this.controls.target); return Math.max(0.05, d * 0.006); }
  worldToScreen(p) { return this._worldToPx(p.x, p.y, p.z); }

  // ---------------- Kanten wählen (Fase) ----------------
  // edges: [{ Q: [x,y,z,…], sharp: [0/1 je Abschnitt], on: [0/1 je Abschnitt] }] oder null. Gold = wird gefast,
  // hell = wird nicht gefast, grün = Kante unter der Maus.
  setEdgeView(edges) {
    this._edges = edges || null;
    this._edgeHover = -1;
    this._drawEdges();
  }
  _drawEdges() {
    if (!this._edgeGrp) { this._edgeGrp = new THREE.Group(); this.scene.add(this._edgeGrp); }
    clear(this._edgeGrp); this._edgeMats = [];
    const E = this._edges;
    if (!E) { this.render(); return; }
    const on = [], off = [], hov = [];
    E.forEach((e, i) => {
      for (let k = 0, o = 0; k < e.sharp.length; k++, o += 3) {
        if (!e.sharp[k]) continue;
        const seg = [e.Q[o], e.Q[o + 1], e.Q[o + 2], e.Q[o + 3], e.Q[o + 4], e.Q[o + 5]];
        (e.on[k] ? on : off).push(...seg);
        if (i === this._edgeHover) hov.push(...seg);
      }
    });
    const w = this.el.clientWidth || 800, hh = this.el.clientHeight || 600;
    const add = (arr, color, width, order, opacity = 1) => {
      if (!arr.length) return;
      const g = new LineSegmentsGeometry(); g.setPositions(arr);
      // etwas zur Kamera gezogen: die Kante liegt genau auf der Modellkante und würde sonst halb verdeckt (gestrichelt)
      const m = new LineMaterial({ color, linewidth: width, transparent: opacity < 1, opacity, depthTest: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -40 });
      m.resolution.set(w, hh); this._edgeMats.push(m);
      const l = new LineSegments2(g, m); l.renderOrder = order; this._edgeGrp.add(l);
    };
    add(off, 0xe6ebf2, 2, 40, 0.8);
    add(on, 0xffb020, 4, 41);
    add(hov, 0x40e090, 6, 42);
    this.render();
  }
  // Nächste sichtbare Kante unter dem Mauszeiger (höchstens 10 Pixel entfernt), sonst -1
  _pickEdge(e) {
    const E = this._edges; if (!E) return -1;
    const r = this.renderer.domElement.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    const v = new THREE.Vector3(), cand = [];
    const px = (x, y, z) => { v.set(x, y, z).project(this.camera); return [(v.x + 1) / 2 * r.width, (1 - v.y) / 2 * r.height, v.z]; };
    E.forEach((ed, i) => {
      let best = Infinity, bp = null, a = px(ed.Q[0], ed.Q[1], ed.Q[2]);
      for (let k = 0, o = 3; k < ed.sharp.length; k++, o += 3) {
        const b = px(ed.Q[o], ed.Q[o + 1], ed.Q[o + 2]);
        if (ed.sharp[k] && a[2] < 1 && b[2] < 1) {
          const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
          const t = L2 > 0 ? Math.max(0, Math.min(1, ((mx - a[0]) * dx + (my - a[1]) * dy) / L2)) : 0;
          const d = Math.hypot(a[0] + dx * t - mx, a[1] + dy * t - my);
          if (d < best) { best = d; bp = [o - 3, t]; }
        }
        a = b;
      }
      if (best <= 10) cand.push({ i, d: best, o: bp[0], t: bp[1] });
    });
    cand.sort((p, q) => p.d - q.d);
    for (const c of cand) {
      // verdeckt? Strahl von der Kamera zum Kantenpunkt gegen das Modell prüfen
      const Q = E[c.i].Q, o = c.o, t = c.t;
      const P = new THREE.Vector3(Q[o] + (Q[o + 3] - Q[o]) * t, Q[o + 1] + (Q[o + 4] - Q[o + 1]) * t, Q[o + 2] + (Q[o + 5] - Q[o + 2]) * t);
      if (!this.modelMesh) return c.i;
      const nd = P.clone().project(this.camera);
      this.raycaster.setFromCamera(new THREE.Vector2(nd.x, nd.y), this.camera);
      const hit = this.raycaster.intersectObject(this.modelMesh, false)[0], dist = this.raycaster.ray.origin.distanceTo(P);
      if (!hit || hit.distance > dist - Math.max(0.05, dist * 0.003)) return c.i;
    }
    return -1;
  }

  // ---------------- Maus / Auswahl ----------------
  setMode(mode, cb = {}) {
    this.mode = mode; this.modeCb = cb;
    this.controls.mouseButtons.LEFT = null;
    this.renderer.domElement.style.cursor = mode === 'orbit' ? '' : 'crosshair';
    this._drag = null; this._poly = [];
    this.setDraft(null);
    if (mode !== 'faces' && this.hoverGroup !== -1) { this.hoverGroup = -1; this._paintFaces(); }
  }
  _ndc(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }
  _planePoint(e, z) {
    this.raycaster.setFromCamera(this._ndc(e), this.camera);
    const p = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -z), p) ? [p.x, p.y] : null;
  }
  _pickFace(e) {
    if (!this.modelMesh) return null;
    this.raycaster.setFromCamera(this._ndc(e), this.camera);
    const hit = this.raycaster.intersectObject(this.modelMesh, false)[0];
    if (!hit) return null;
    return { tri: hit.faceIndex, group: this.faceGroups ? this.faceGroups[hit.faceIndex] : hit.faceIndex, point: hit.point };
  }
  _bindPointer() {
    const el = this.renderer.domElement;
    const snap = (v) => { const s = this.modeCb?.snap || 0; return s > 0 ? Math.round(v / s) * s : v; };
    // Bereichsformen mit der linken Taste greifen und verschieben (nur in der normalen Ansicht, vor den Kamera-Tasten)
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || this.mode !== 'orbit' || e.ctrlKey || e.metaKey) return;
      const hd = this._handleAt(e);
      const i = hd ? hd.i : this._shapeAt(e); if (i < 0) return;
      e.stopImmediatePropagation(); e.preventDefault();
      // Rechteck: Ecken vorher ordnen (x0 < x1, y0 < y1), damit die gegenüberliegende Ecke fest bleibt
      if (hd?.kind === 'corner') { const s = this._ov.shapes[i]; [s.x0, s.x1] = [Math.min(s.x0, s.x1), Math.max(s.x0, s.x1)]; [s.y0, s.y1] = [Math.min(s.y0, s.y1), Math.max(s.y0, s.y1)]; }
      this._sdrag = { i, h: hd, last: this._planePoint(e, this._ov.z), moved: 0 };
      try { el.setPointerCapture(e.pointerId); } catch { /* künstliche Ereignisse */ }
      this._drawOverlay();
    }, { capture: true });
    el.addEventListener('pointermove', (e) => {
      if (this._sdrag) {
        e.stopImmediatePropagation();
        const p = this._planePoint(e, this._ov.z); if (!p || !this._sdrag.last) return;
        const dx = p[0] - this._sdrag.last[0], dy = p[1] - this._sdrag.last[1];
        this._sdrag.last = p; this._sdrag.moved += Math.hypot(dx, dy);
        if (this._sdrag.h) dragHandle(this._ov.shapes[this._sdrag.i], this._sdrag.h, p);
        else moveShape(this._ov.shapes[this._sdrag.i], dx, dy);
        this._drawOverlay();
        return;
      }
      if (this.mode === 'orbit' && this._ov?.onMoved) el.style.cursor = this._handleAt(e) ? 'crosshair' : this._shapeAt(e) >= 0 ? 'move' : '';
    }, { capture: true });
    el.addEventListener('pointerup', (e) => {
      const d = this._sdrag; if (!d) return;
      e.stopImmediatePropagation();
      this._sdrag = null;
      this._drawOverlay();
      if (d.moved > 1e-6) this._ov.onMoved?.(d.i);
    }, { capture: true });
    el.addEventListener('pointermove', (e) => {
      if (this.mode === 'measure') { this.modeCb.onHover?.(this.measurePick(e)); return; }
      if (this.mode === 'edges') {
        const i = this._pickEdge(e);
        if (i !== this._edgeHover) { this._edgeHover = i; this.renderer.domElement.style.cursor = i >= 0 ? 'pointer' : 'crosshair'; this._drawEdges(); }
      } else if (this.mode === 'faces') {
        const f = this._pickFace(e);
        const g = f ? f.group : -1;
        if (g !== this.hoverGroup) { this.hoverGroup = g; this._paintFaces(); }
      } else if (this.mode === 'rect' || this.mode === 'circle') {
        if (!this._drag) return;
        const p = this._planePoint(e, this.modeCb.z); if (!p) return;
        const a = this._drag; const b = [snap(p[0]), snap(p[1])];
        const fm = this._ov?.fmt || String;
        if (this.mode === 'rect') { this.setDraft([[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]], this.modeCb.z, true); this._draftLabel = { x: b[0], y: b[1], z: this.modeCb.z, text: `${fm(Math.abs(b[0] - a[0]))} × ${fm(Math.abs(b[1] - a[1]))} mm`, cls: 'draft' }; }
        else { const r = Math.hypot(b[0] - a[0], b[1] - a[1]); const pts = []; for (let k = 0; k < 64; k++) pts.push([a[0] + r * Math.cos(k / 64 * 6.2832), a[1] + r * Math.sin(k / 64 * 6.2832)]); this.setDraft(pts, this.modeCb.z, true); this._draftLabel = { x: b[0], y: b[1], z: this.modeCb.z, text: `Ø ${fm(2 * r)} mm`, cls: 'draft' }; }
        this._setLabels();
      } else if (this.mode === 'poly' && this._poly.length) {
        const p = this._planePoint(e, this.modeCb.z); if (!p) return;
        const q = [snap(p[0]), snap(p[1])], l = this._poly[this._poly.length - 1], fm = this._ov?.fmt || String;
        this.setDraft([...this._poly, q], this.modeCb.z, false);
        this._draftLabel = { x: q[0], y: q[1], z: this.modeCb.z, text: `${fm(Math.hypot(q[0] - l[0], q[1] - l[1]))} mm`, cls: 'draft' }; this._setLabels();
      }
      if (this.modeCb?.onMove) { const p = this._planePoint(e, this.modeCb.z ?? 0); if (p) this.modeCb.onMove(p); }
    });
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || this.mode === 'orbit') return;
      if (this.mode === 'measure') { if (!(e.ctrlKey || e.metaKey)) this.modeCb.onPick?.(this.measurePick(e)); return; }
      if (this.mode === 'faces') {
        const f = this._pickFace(e);
        if (f && this.modeCb.onFace) this.modeCb.onFace(f, e);
        else if (!f) this.modeCb.onMiss?.(this.raycaster.ray.clone(), e);   // z. B. durch eine Bohrung hindurch
        return;
      }
      if (this.mode === 'edges') {
        const i = this._pickEdge(e);
        if (i >= 0) this.modeCb.onEdge?.(i, e);
        else if (this.modeCb.onFace) { const f = this._pickFace(e); if (f) this.modeCb.onFace(f, e); }
        return;
      }
      const p = this._planePoint(e, this.modeCb.z); if (!p) return;
      const q = [snap(p[0]), snap(p[1])];
      if (this.mode === 'rect' || this.mode === 'circle') { this._drag = q; el.setPointerCapture(e.pointerId); }
      else if (this.mode === 'poly') {
        if (this._poly.length >= 3 && e.detail >= 2) { this._finishPoly(); return; }
        const first = this._poly[0];
        if (first && this._poly.length >= 3) {
          const px = this._worldToPx(first[0], first[1], this.modeCb.z), cur = [e.clientX, e.clientY];
          if (Math.hypot(px[0] - cur[0], px[1] - cur[1]) < 10) { this._finishPoly(); return; }
        }
        this._poly.push(q);
        this.setDraft(this._poly, this.modeCb.z, false);
      }
    });
    el.addEventListener('pointerup', (e) => {
      if (!this._drag) return;
      const p = this._planePoint(e, this.modeCb.z);
      const a = this._drag; this._drag = null;
      if (!p) return;
      const b = [snap(p[0]), snap(p[1])];
      this.setDraft(null);
      if (this.mode === 'rect' && Math.abs(b[0] - a[0]) > 0.1 && Math.abs(b[1] - a[1]) > 0.1) this.modeCb.onShape?.({ type: 'rect', x0: a[0], y0: a[1], x1: b[0], y1: b[1] });
      if (this.mode === 'circle' && Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.1) this.modeCb.onShape?.({ type: 'circle', cx: a[0], cy: a[1], r: Math.hypot(b[0] - a[0], b[1] - a[1]) });
    });
    window.addEventListener('keydown', (e) => {
      if (this.mode === 'poly' && e.key === 'Enter' && this._poly.length >= 3) this._finishPoly();
      if (this.mode !== 'orbit' && e.key === 'Escape') this.modeCb?.onCancel?.();
    });
  }
  _finishPoly() {
    const pts = this._poly; this._poly = [];
    this.setDraft(null);
    if (pts.length >= 3) this.modeCb.onShape?.({ type: 'poly', pts });
  }
  _worldToPx(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height];
  }
  screenshot() { this.renderNow(); return this.renderer.domElement.toDataURL('image/png'); }
}

function hex(c) { return typeof c === 'number' ? c : parseInt(String(c).replace('#', ''), 16); }
// Griffpunkt h einer Form auf den Punkt p ziehen: Rechteck-Ecke (die gegenüberliegende bleibt), Kreisrand (Radius),
// Polygon-Eckpunkt
export function dragHandle(s, h, p) {
  if (s.type === 'rect') {
    // Ecken in der Reihenfolge von shapeToPolygon: 0 (x0,y0), 1 (x1,y0), 2 (x1,y1), 3 (x0,y1)
    if (h.k === 0 || h.k === 3) s.x0 = Math.min(p[0], s.x1 - 0.1); else s.x1 = Math.max(p[0], s.x0 + 0.1);
    if (h.k === 0 || h.k === 1) s.y0 = Math.min(p[1], s.y1 - 0.1); else s.y1 = Math.max(p[1], s.y0 + 0.1);
  } else if (s.type === 'circle') s.r = Math.max(0.1, Math.hypot(p[0] - s.cx, p[1] - s.cy));
  else if (s.pts && s.pts[h.k]) { s.pts = s.pts.slice(); s.pts[h.k] = [p[0], p[1]]; }
}
export function moveShape(s, dx, dy) {
  if (s.type === 'rect') { s.x0 += dx; s.x1 += dx; s.y0 += dy; s.y1 += dy; }
  else if (s.type === 'circle') { s.cx += dx; s.cy += dy; }
  else if (s.pts) s.pts = s.pts.map(([x, y]) => [x + dx, y + dy]);
}

function solve3(M, b) {
  const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const D = det(M); if (Math.abs(D) < 1e-12) return null;
  const r = [];
  for (let c = 0; c < 3; c++) { const m = M.map((row, i) => row.map((v, j) => (j === c ? b[i] : v))); r.push(det(m) / D); }
  return r;
}

function clear(g) {
  for (const c of [...g.children]) {
    g.remove(c);
    c.traverse?.((o) => { o.geometry?.dispose?.(); const m = o.material; if (Array.isArray(m)) m.forEach(x => x.dispose()); else m?.dispose?.(); });
  }
}
