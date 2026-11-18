// Ansichtswürfel (wie Tinkercad): dreht sich mit der Ansicht; Klick auf Fläche, Kante oder Ecke
// stellt die passende Ansicht ein. Ziehen auf dem Würfel dreht die Ansicht. Beim Überfahren wird
// der Bereich hervorgehoben, der angeklickt würde (Fläche = gerade Ansicht, Kante/Ecke = schräg 45°).
import * as THREE from 'three';
import { tr } from './i18n.js';

const FACES = [
  ['RECHTS', [1, 0, 0]], ['LINKS', [-1, 0, 0]], ['HINTEN', [0, 1, 0]],
  ['VORNE', [0, -1, 0]], ['OBEN', [0, 0, 1]], ['UNTEN', [0, 0, -1]],
];

function labelTexture(text, hover) {
  text = tr(text);
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = hover ? (getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#f0a030') : '#e9edf3'; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = '#8a93a3'; g.lineWidth = 4; g.strokeRect(2, 2, 124, 124);
  g.fillStyle = hover ? '#1b1e24' : '#3a4250';
  g.font = `bold ${text.length > 5 ? 22 : 26}px system-ui, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 64, 66);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export class ViewCube {
  // Hover-Farbe = Akzentfarbe (nach Änderung in den Einstellungen neu aufbauen)
  refreshAccent() {
    const acc = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#f0a030';
    if (this.hlMat) this.hlMat.color.set(acc);
  }
  constructor(viewer, el, size = 110) {
    this.v = viewer; this.size = size;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(size, size);
    this.renderer.domElement.style.cursor = 'pointer';
    el.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.cam = new THREE.OrthographicCamera(-1.05, 1.05, 1.05, -1.05, 0.1, 10);
    this.cam.up.set(0, 0, 1);
    this.mats = FACES.map(([t]) => new THREE.MeshBasicMaterial({ map: labelTexture(t, false) }));
    this.cube = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.15, 1.15), this.mats.slice());
    this.scene.add(this.cube);
    this.scene.add(new THREE.LineSegments(new THREE.EdgesGeometry(this.cube.geometry), new THREE.LineBasicMaterial({ color: 0x5a6372 })));
    // Achsen am Würfel (X rot, Y grün, Z blau) wie im Modell
    const ax = (dir, col) => { const a = new THREE.ArrowHelper(new THREE.Vector3(...dir), new THREE.Vector3(-0.58, -0.58, -0.58), 0.85, col, 0.14, 0.08); this.scene.add(a); };
    ax([1, 0, 0], 0xff5050); ax([0, 1, 0], 0x50e070); ax([0, 0, 1], 0x5090ff);
    this.ray = new THREE.Raycaster();
    this.hover = '';
    this.hl = new THREE.Group();
    this.hlMat = new THREE.MeshBasicMaterial({ color: 0xf0a030, transparent: true, opacity: 0.5, depthTest: false, side: THREE.DoubleSide });
    this.scene.add(this.hl);
    this.refreshAccent();
    const dom = this.renderer.domElement;
    let down = null;
    dom.addEventListener('pointermove', (e) => {
      if (down) {
        const dx = e.clientX - down.x, dy = e.clientY - down.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) down.dragged = true;
        if (down.dragged) { this._orbit(dx, dy); down.x = e.clientX; down.y = e.clientY; }
        return;
      }
      const hit = this._pick(e);
      const dir = hit ? this._dir(hit) : null;
      const key = dir ? dir.join(',') : '';
      if (key !== this.hover) { this.hover = key; this._highlight(dir); this.update(); }
    });
    dom.addEventListener('pointerleave', () => { if (this.hover) { this.hover = ''; this._highlight(null); this.update(); } });
    dom.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, dragged: false }; dom.setPointerCapture(e.pointerId); });
    dom.addEventListener('pointerup', (e) => {
      const d = down; down = null;
      if (!d || d.dragged) return;
      const hit = this._pick(e);
      if (!hit) return;
      const dir = new THREE.Vector3(...this._dir(hit));
      if (dir.lengthSq() < 1e-6) return;
      if (Math.abs(dir.z) > 0.5 && Math.abs(dir.x) < 0.1 && Math.abs(dir.y) < 0.1) dir.y = -1e-4 * Math.sign(dir.z); // Draufsicht: vorne unten
      this.v.setView([dir.x, dir.y, dir.z]);
    });
  }
  // Fläche, Kante oder Ecke: Trefferpunkt auf die nächste "Raster"-Richtung runden
  _dir(hit) {
    const p = hit.point.clone().divideScalar(HALF);
    return [snap(p.x), snap(p.y), snap(p.z)];
  }
  // Bereich hervorheben, der zur Richtung dir gehört: auf jeder beteiligten Würfelseite ein Rechteck
  _highlight(dir) {
    for (const m of this.hl.children) m.geometry.dispose();
    this.hl.clear();
    const dom = this.renderer.domElement;
    if (!dir) { dom.title = ''; return; }
    const span = (d) => (d > 0 ? [THR, 1] : d < 0 ? [-1, -THR] : [-THR, THR]);
    for (let a = 0; a < 3; a++) {
      if (!dir[a]) continue;
      const [b, c] = [(a + 1) % 3, (a + 2) % 3];
      const sb = span(dir[b]), sc = span(dir[c]);
      const g = new THREE.PlaneGeometry((sb[1] - sb[0]) * HALF, (sc[1] - sc[0]) * HALF);
      const m = new THREE.Mesh(g, this.hlMat);
      // Ebene liegt in b/c-Richtung, Normale in a-Richtung
      const ex = [0, 0, 0], ey = [0, 0, 0], ez = [0, 0, 0]; ex[b] = 1; ey[c] = 1; ez[a] = 1;
      m.matrixAutoUpdate = false;
      const pos = [0, 0, 0]; pos[a] = dir[a] * (HALF + 0.004); pos[b] = (sb[0] + sb[1]) / 2 * HALF; pos[c] = (sc[0] + sc[1]) / 2 * HALF;
      m.matrix.makeBasis(new THREE.Vector3(...ex), new THREE.Vector3(...ey), new THREE.Vector3(...ez)).setPosition(...pos);
      this.hl.add(m);
    }
    const names = [[0, 'RECHTS', 'LINKS'], [1, 'HINTEN', 'VORNE'], [2, 'OBEN', 'UNTEN']];
    const parts = [2, 1, 0].map(i => names[i]).filter(([i]) => dir[i]).map(([i, pp, nn]) => tr(dir[i] > 0 ? pp : nn));
    const n = dir.filter(Boolean).length;
    dom.title = tr('Ansicht: {0}').replace('{0}', parts.join(' + ')) + (n > 1 ? ' ' + tr('(schräg 45°)') : '');
  }
  _pick(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(ndc, this.cam);
    return this.ray.intersectObject(this.cube, false)[0] || null;
  }
  _orbit(dx, dy) {
    // gleiche Drehung wie mit der rechten Maustaste in der Ansicht
    const c = this.v.controls, cam = this.v.camera;
    const off = cam.position.clone().sub(c.target);
    const sph = new THREE.Spherical().setFromVector3(new THREE.Vector3(off.x, off.z, -off.y)); // Z-oben -> Y-oben
    sph.theta -= dx * 0.012; sph.phi = Math.max(0.01, Math.min(Math.PI - 0.01, sph.phi - dy * 0.012));
    const v = new THREE.Vector3().setFromSpherical(sph);
    cam.position.copy(c.target).add(new THREE.Vector3(v.x, -v.z, v.y));
    cam.lookAt(c.target);
    c.update(); this.v.render();
  }
  update() {
    const v = this.v, d = v.camera.position.clone().sub(v.controls.target).normalize();
    this.cam.position.copy(d.multiplyScalar(3));
    this.cam.up.copy(v.camera.up);
    this.cam.lookAt(0, 0, 0);
    this.renderer.render(this.scene, this.cam);
  }
}
// Würfel: halbe Kantenlänge; ab THR (Anteil der halben Kante) zählt ein Treffer als Kante bzw. Ecke
const HALF = 0.575, THR = 0.62;
function snap(v) { return v > THR ? 1 : v < -THR ? -1 : 0; }
