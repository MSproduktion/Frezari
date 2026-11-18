// Fenster „Rohling fräsen“: drehbare 3D-Ansicht der Werkzeugwege (Farben wie im 3D-Fenster), Form bzw. Rohmaterial
// durchscheinend, Nullpunkt mit Achsen. Bedienung: ziehen (linke oder rechte Taste) = drehen, mittlere Taste oder
// Umschalt + ziehen = verschieben, Rad = zoomen, Doppelklick = ganz zeigen.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { STRIDE, MOVE } from '../core/toolpath.js';

const COL = { [MOVE.RAPID]: 0xff4d4d, [MOVE.CUT]: 0x3d9df3, [MOVE.PLUNGE]: 0xffd000, [MOVE.RAMP]: 0xe040fb, [MOVE.LINK]: 0x43d17a };

// Umriss der Form (Weltkoordinaten ohne Verschiebung) als THREE.Shape
function shapeOf(res, P) {
  const s = new THREE.Shape();
  if (P.shape === 'circle') { s.absarc(0, 0, P.diameter / 2, 0, Math.PI * 2, false); return s; }
  if (P.shape === 'poly' && res.outline?.length > 2) { res.outline.forEach((q, i) => (i ? s.lineTo(q[0], q[1]) : s.moveTo(q[0], q[1]))); s.closePath(); return s; }
  const w = P.shape === 'cut' ? +P.stockW : +P.width, l = P.shape === 'cut' ? +P.stockL : +P.length;
  const r = P.shape === 'cut' ? 0 : Math.max(0, Math.min(+P.cornerR || 0, w / 2 - 1e-3, l / 2 - 1e-3));
  const x0 = -w / 2, y0 = -l / 2, x1 = w / 2, y1 = l / 2;
  s.moveTo(x0 + r, y0); s.lineTo(x1 - r, y0); if (r) s.absarc(x1 - r, y0 + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x1, y1 - r); if (r) s.absarc(x1 - r, y1 - r, r, 0, Math.PI / 2, false);
  s.lineTo(x0 + r, y1); if (r) s.absarc(x0 + r, y1 - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x0, y0 + r); if (r) s.absarc(x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

export class Blank3D {
  constructor(el) {
    this.el = el;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    el.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x404858, 1.6));
    const d = new THREE.DirectionalLight(0xffffff, 1.4); d.position.set(1, -2, 3); this.scene.add(d);
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.1, 50000);
    this.camera.up.set(0, 0, 1);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false;
    this.controls.zoomToCursor = true;
    this.controls.screenSpacePanning = true;
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
    this.controls.addEventListener('change', () => this.render());
    this.renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
    this.renderer.domElement.addEventListener('dblclick', () => this.fit());
    this.content = new THREE.Group(); this.scene.add(this.content);
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(el);
    this.fitted = null;
  }
  resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!(w > 0 && h > 0)) return;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%'; this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    // erstes Mal sichtbar (z. B. gleich beim Öffnen angelegt, als das Fenster noch keine Größe hatte): neu einpassen
    if (!this.fitted || !this.shown) this.fit();
    this.shown = true;
    this.render();
  }
  render() { if (this.el.clientWidth > 0) this.renderer.render(this.scene, this.camera); }
  clear() {
    this.content.traverse((o) => { o.geometry?.dispose(); if (o.material) [].concat(o.material).forEach(m => m.dispose()); });
    this.content.clear();
  }
  // Bahnen und Form zeigen; die Kamera bleibt, solange sich die Größe kaum ändert
  set(res, P, t) {
    this.clear();
    const m = res.moves, n = m.length / STRIDE;
    const pos = [], col = [], rap = [];
    const box = new THREE.Box3();
    const c = new THREE.Color();
    for (let k = 1; k < n; k++) {
      const o = k * STRIDE, a = [m[o - STRIDE + 1], m[o - STRIDE + 2], m[o - STRIDE + 3]], b = [m[o + 1], m[o + 2], m[o + 3]];
      if (a[0] === b[0] && a[1] === b[1] && a[2] === b[2]) continue;
      box.expandByPoint(new THREE.Vector3(...a)); box.expandByPoint(new THREE.Vector3(...b));
      if (m[o] === MOVE.RAPID) { rap.push(...a, ...b); continue; }
      c.setHex(COL[m[o]] ?? COL[MOVE.CUT]);
      pos.push(...a, ...b); col.push(c.r, c.g, c.b, c.r, c.g, c.b);
    }
    if (pos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true })); l.renderOrder = 2; this.content.add(l);
    }
    if (rap.length) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(rap, 3));
      const l = new THREE.LineSegments(g, new THREE.LineDashedMaterial({ color: COL[MOVE.RAPID], dashSize: 1.5, gapSize: 1, transparent: true, opacity: 0.7 }));
      l.computeLineDistances(); l.renderOrder = 2; this.content.add(l);
    }
    // Form (Rohling außen: fertiges Teil) bzw. Rohmaterial (Abschneiden, Tasche) durchscheinend, Umriss oben und unten
    const accent = new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#e0a050');
    const zTop = Number.isFinite(res.zTop) ? res.zTop : 0;
    const depth = Math.max(0.1, P.shape === 'cut' ? (+res.depth || +P.stockT || 1) : (+P.depth || 1));
    const [sx, sy] = res.shift || [0, 0];
    const shp = shapeOf(res, P);
    const solid = P.shape !== 'cut' && P.mode !== 'pocket';
    const eg = new THREE.ExtrudeGeometry(shp, { depth, bevelEnabled: false, curveSegments: 48 });
    eg.translate(sx, sy, zTop - depth);
    const mesh = new THREE.Mesh(eg, new THREE.MeshStandardMaterial({ color: accent, transparent: true, opacity: solid ? 0.28 : 0.1, roughness: 0.8, depthWrite: false, side: THREE.DoubleSide }));
    mesh.renderOrder = 1; this.content.add(mesh);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(eg, 25), new THREE.LineBasicMaterial({ color: accent, transparent: true, opacity: 0.7 }));
    this.content.add(edges);
    box.expandByObject(mesh);
    if (res.cutLine) {
      const [p0, p1] = res.cutLine, g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(p0[0], p0[1], zTop + 0.01), new THREE.Vector3(p1[0], p1[1], zTop + 0.01)]);
      const l = new THREE.Line(g, new THREE.LineDashedMaterial({ color: 0xffa040, dashSize: 2, gapSize: 1.2 })); l.computeLineDistances(); this.content.add(l);
    }
    for (const [x, y] of res.tabPts || []) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(Math.max(0.6, (+P.tabWidth || 1) / 2), 16, 12), new THREE.MeshStandardMaterial({ color: 0xffa040 }));
      s.position.set(x, y, zTop - depth / 2); this.content.add(s);
    }
    // Nullpunkt: Achsen X rot, Y grün, Z blau
    const size = box.isEmpty() ? new THREE.Vector3(50, 50, 10) : box.getSize(new THREE.Vector3());
    const ax = Math.max(4, 0.12 * Math.max(size.x, size.y));
    for (const [d, color] of [[[1, 0, 0], 0xff5050], [[0, 1, 0], 0x50e070], [[0, 0, 1], 0x5090ff]]) {
      const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(d[0] * ax, d[1] * ax, d[2] * ax)]);
      const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color, depthTest: false })); l.renderOrder = 5; this.content.add(l);
    }
    const dot = new THREE.Mesh(new THREE.SphereGeometry(ax * 0.06, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false })); dot.renderOrder = 6; this.content.add(dot);
    box.expandByPoint(new THREE.Vector3(0, 0, 0));
    this.box = box;
    const key = size.toArray().map(v => Math.round(v)).join(',');
    if (this.fitted !== key) { this.fitted = key; this.fit(); }
    this.render();
  }
  // ganz zeigen, schräg von vorne links oben
  fit() {
    if (!this.box || this.box.isEmpty()) return;
    const c = this.box.getCenter(new THREE.Vector3()), r = Math.max(1, this.box.getBoundingSphere(new THREE.Sphere()).radius);
    const dist = r / Math.sin(THREE.MathUtils.degToRad(this.camera.fov / 2)) * 1.05;
    const dir = new THREE.Vector3(0.55, -0.75, 0.62).normalize();
    this.camera.position.copy(c).addScaledVector(dir, dist);
    this.camera.near = Math.max(0.01, dist / 1000); this.camera.far = dist * 20; this.camera.updateProjectionMatrix();
    this.controls.target.copy(c); this.controls.update();
    this.render();
  }
  dispose() {
    this.ro.disconnect(); this.clear(); this.controls.dispose(); this.renderer.dispose();
    this.renderer.forceContextLoss?.(); this.renderer.domElement.remove();
  }
}
