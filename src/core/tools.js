// Fräsertypen, Fräserform (Profil) und Schnittwert-Rechner.
// Profil p(r): Höhe der Werkzeugoberfläche über der Spitze im Abstand r von der Achse.

export const TOOL_TYPES = {
  flat:        { name: 'Schaftfräser (flach)',           fields: [],                          center: true },
  ball:        { name: 'Kugelfräser',                    fields: [],                          center: true },
  bull:        { name: 'Torusfräser (Eckenradius)',      fields: ['cornerRadius'],            center: true },
  chamfer:     { name: 'Fasenfräser',                    fields: ['tipDiameter', 'angle'],    center: false },
  vbit:        { name: 'V-Gravierstichel',               fields: ['tipDiameter', 'angle'],    center: true },
  taperball:   { name: 'Konischer Kugelfräser',          fields: ['tipDiameter', 'taper'],    center: true },
  taperflat:   { name: 'Konischer Schaftfräser',         fields: ['tipDiameter', 'taper'],    center: true },
  face:        { name: 'Planfräser / Flächenfräser',     fields: ['cornerRadius'],            center: false },
  drill:       { name: 'Bohrer',                         fields: ['angle'],                   center: true },
  spot:        { name: 'NC-Anbohrer (Zentrierbohrer)',   fields: ['angle'],                   center: true },
  oflute:      { name: 'Einschneider (O-Nut)',           fields: [],                          center: true },
  corn:        { name: 'Schruppfräser (Maiskolben)',     fields: [],                          center: true },
  thread:      { name: 'Gewindefräser',                  fields: ['pitch', 'angle', 'neckDiameter'], center: false },
  laser:       { name: 'Lasermodul',                     fields: [],                          center: true },
};

export const TOOL_TYPE_ORDER = Object.keys(TOOL_TYPES);

// Werkstoffe für den Schnittwert-Rechner (Hartmetall-Werkzeuge, kleine Maschine)
// vc: Schnittgeschwindigkeit m/min, kfz: Zahnvorschub = kfz * D (mm/Zahn),
// load: optimale Zustellung seitlich (Anteil D) beim adaptiven Ausräumen,
// ap: max. Zustelltiefe (Vielfaches von D) adaptiv, apFinish: Schlicht-Zustellung (mm)
export const MATERIALS = {
  alu:      { name: 'Aluminium (6061/7075)', vc: 180, kfz: 0.0060, load: 0.10, ap: 1.0, ramp: 2,  plunge: 0.3 },
  messing:  { name: 'Messing',               vc: 140, kfz: 0.0055, load: 0.10, ap: 0.8, ramp: 2,  plunge: 0.3 },
  kupfer:   { name: 'Kupfer',                vc: 120, kfz: 0.0045, load: 0.08, ap: 0.6, ramp: 2,  plunge: 0.3 },
  acryl:    { name: 'Acryl (PMMA)',          vc: 250, kfz: 0.0120, load: 0.15, ap: 1.0, ramp: 3,  plunge: 0.4 },
  pom:      { name: 'POM / Delrin',          vc: 300, kfz: 0.0150, load: 0.20, ap: 1.5, ramp: 4,  plunge: 0.5 },
  pe:       { name: 'PE / PP / Nylon',       vc: 300, kfz: 0.0170, load: 0.20, ap: 1.5, ramp: 4,  plunge: 0.5 },
  hartholz: { name: 'Hartholz',              vc: 400, kfz: 0.0150, load: 0.25, ap: 1.5, ramp: 5,  plunge: 0.5 },
  weichholz:{ name: 'Weichholz',             vc: 500, kfz: 0.0200, load: 0.30, ap: 2.0, ramp: 5,  plunge: 0.5 },
  mdf:      { name: 'MDF / Sperrholz',       vc: 400, kfz: 0.0180, load: 0.30, ap: 1.5, ramp: 5,  plunge: 0.5 },
  gfk:      { name: 'Platine / GFK / CFK',   vc: 150, kfz: 0.0040, load: 0.10, ap: 0.5, ramp: 2,  plunge: 0.25 },
  schaum:   { name: 'Hartschaum / Modellbau',vc: 600, kfz: 0.0300, load: 0.40, ap: 3.0, ramp: 8,  plunge: 0.6 },
  wachs:    { name: 'Modellierwachs',        vc: 300, kfz: 0.0200, load: 0.30, ap: 2.0, ramp: 5,  plunge: 0.5 },
  // Stahl auf kleinen Maschinen: langsam, dünne Späne, wenig Zustellung (Hartmetall, Baustahl/Werkzeugstahl ungehärtet)
  stahl:    { name: 'Stahl (Baustahl)',      vc: 70,  kfz: 0.0030, load: 0.05, ap: 0.3, ramp: 1,  plunge: 0.2 },
};

let nextToolId = 1;
export function newToolId() { return 't' + Date.now().toString(36) + (nextToolId++); }

export function defaultTool(type = 'flat', diameter = 6) {
  const t = {
    id: newToolId(), number: 1, type, name: '',
    diameter, cornerRadius: 0, tipDiameter: 0, angle: 90, taper: 10,
    fluteLength: Math.max(3, diameter * 2.5), shankDiameter: diameter, stickout: Math.max(15, diameter * 4),
    flutes: 2, material: 'HM', comment: '',
    rpm: 12000, feed: 800, plunge: 250, ramp: 400,
  };
  if (type === 'bull') t.cornerRadius = Math.min(1, diameter / 4);
  if (type === 'face') { t.diameter = Math.max(diameter, 12); t.fluteLength = 3; t.shankDiameter = 6.35; t.flutes = 3; }
  if (type === 'chamfer') { t.angle = 90; t.tipDiameter = 0.5; t.fluteLength = 6; }
  if (type === 'vbit') { t.angle = 30; t.tipDiameter = 0.2; t.diameter = 3.175; t.shankDiameter = 3.175; t.fluteLength = 6; t.flutes = 1; }
  if (type === 'taperball') { t.tipDiameter = 1; t.taper = 5; t.diameter = 3.175; t.shankDiameter = 3.175; t.fluteLength = 12; }
  if (type === 'taperflat') { t.tipDiameter = 1; t.taper = 5; t.diameter = 3.175; t.shankDiameter = 3.175; t.fluteLength = 12; }
  if (type === 'drill') { t.angle = 118; t.fluteLength = diameter * 6; }
  if (type === 'spot') { t.angle = 90; t.fluteLength = diameter; }
  if (type === 'oflute') { t.flutes = 1; }
  if (type === 'corn') { t.flutes = 8; }
  if (type === 'laser') { t.fluteLength = 1; t.shankDiameter = diameter; t.stickout = 1; t.flutes = 1; t.rpm = 0; t.feed = 1000; t.plunge = 1000; t.ramp = 1000; t.comment = 'Carvera-Lasermodul: Durchmesser = Strahlbreite'; }
  if (type === 'thread') { t.diameter = diameter > 5 ? 4.5 : diameter; t.angle = 60; t.pitch = 0; t.neckDiameter = Math.round(t.diameter * 0.66 * 100) / 100; t.fluteLength = 12; t.shankDiameter = 6; t.flutes = 3; }
  t.name = autoName(t);
  return t;
}

export function autoName(t) {
  const d = fmt(t.diameter);
  switch (t.type) {
    case 'flat': return `Schaftfräser Ø${d}`;
    case 'ball': return `Kugelfräser Ø${d} (R${fmt(t.diameter / 2)})`;
    case 'bull': return `Torusfräser Ø${d} R${fmt(t.cornerRadius)}`;
    case 'chamfer': return `Fasenfräser ${fmt(t.angle)}° Ø${d}`;
    case 'vbit': return `V-Stichel ${fmt(t.angle)}° Spitze ${fmt(t.tipDiameter)}`;
    case 'taperball': return `Konischer Kugelfr. R${fmt(t.tipDiameter / 2)} ${fmt(t.taper)}°`;
    case 'taperflat': return `Konischer Schaftfr. Ø${fmt(t.tipDiameter)} ${fmt(t.taper)}°`;
    case 'face': return `Planfräser Ø${d}`;
    case 'drill': return `Bohrer Ø${d}`;
    case 'spot': return `NC-Anbohrer Ø${d} ${fmt(t.angle)}°`;
    case 'oflute': return `Einschneider Ø${d}`;
    case 'corn': return `Schruppfräser Ø${d}`;
    case 'laser': return `Lasermodul (Strahl Ø${d})`;
    case 'thread': return `Gewindefräser Ø${d} ${fmt(t.angle)}°${t.pitch > 0 ? ' P' + fmt(t.pitch) : ' Einzelprofil'}`;
  }
  return `Fräser Ø${d}`;
}
function fmt(v) { return String(Math.round(v * 1000) / 1000).replace('.', globalThis.FW_DEC || ','); }

// ---------------------------------------------------------------------------
// Werkzeugprofil
export function toolProfile(t) {
  const R = t.diameter / 2;
  const rc = Math.min(t.cornerRadius || 0, R);
  const rt = Math.min((t.tipDiameter || 0) / 2, R);
  const half = (deg) => Math.max(1e-3, (deg / 2) * Math.PI / 180);
  let p, cutH, desc = [0, 0, 0, 0, 0];   // desc: dieselbe Form für den Rechenkern (kern.js)
  switch (t.type) {
    case 'ball': {
      p = (r) => (r >= R ? R : R - Math.sqrt(R * R - r * r));
      desc = [1, R, 0, 0, 0];
      cutH = t.fluteLength; break;
    }
    case 'bull': case 'face': {
      const rf = R - rc;
      p = (r) => {
        if (r <= rf) return 0;
        const u = Math.min(r - rf, rc);
        return rc - Math.sqrt(Math.max(0, rc * rc - u * u));
      };
      desc = [2, rf, rc, 0, 0];
      cutH = t.fluteLength; break;
    }
    case 'chamfer': case 'vbit': case 'drill': case 'spot': {
      const a = half(t.angle);
      const tip = (t.type === 'drill' || t.type === 'spot') ? 0 : rt;
      p = (r) => (r <= tip ? 0 : (r - tip) / Math.tan(a));
      desc = [3, tip, Math.tan(a), 0, 0];
      cutH = Math.min(t.fluteLength, (R - tip) / Math.tan(a));
      break;
    }
    case 'taperflat': {
      const b = Math.max(1e-3, t.taper * Math.PI / 180); // Kegelwinkel je Seite
      p = (r) => (r <= rt ? 0 : (r - rt) / Math.tan(b));
      desc = [3, rt, Math.tan(b), 0, 0];
      cutH = t.fluteLength; break;
    }
    case 'taperball': {
      const b = Math.max(1e-3, t.taper * Math.PI / 180);
      const rb = Math.max(rt, 1e-3);
      const rT = rb * Math.cos(b), hT = rb * (1 - Math.sin(b));
      p = (r) => {
        if (r <= rT) return rb - Math.sqrt(Math.max(0, rb * rb - r * r));
        return hT + (r - rT) / Math.tan(b);
      };
      desc = [4, rb, rT, hT, Math.tan(b)];
      cutH = t.fluteLength; break;
    }
    default: // flat, oflute, corn
      p = () => 0; cutH = t.fluteLength;
  }
  // Schneidenradius bei konischen Werkzeugen: Durchmesser an der Schneidenlänge
  let Rcut = R;
  if (t.type === 'taperflat' || t.type === 'taperball') {
    let lo = 0, hi = 50;
    for (let k = 0; k < 60; k++) { const m = (lo + hi) / 2; if (p(m) < t.fluteLength) lo = m; else hi = m; }
    Rcut = lo;
  }
  const Rs = Math.max(t.shankDiameter || 0, 0) / 2;
  const flute = Math.max(t.fluteLength, 0.1);
  // Gesamtprofil inkl. Schaft (Schaft beginnt an der Schneidenlänge)
  const Rmax = Math.max(Rcut, Rs);
  const full = (r) => {
    if (r <= Rcut) return Math.min(p(r), flute);
    return flute; // Schaft
  };
  return {
    kind: t.type, R: Rcut, Rnominal: R, Rmax, cutH: Math.min(cutH, flute), flute,
    p: (r) => Math.min(p(r), flute),
    desc: { kind: desc[0], a: desc[1], b: desc[2], c: desc[3], d: desc[4], flute, shift: 0, clamp: Infinity },
    full,
    isFlat: ['flat', 'oflute', 'corn', 'thread'].includes(t.type) || ((t.type === 'bull' || t.type === 'face') && rc < 1e-6),
    hasShank: Rs > Rcut + 1e-6,
    centerCutting: TOOL_TYPES[t.type]?.center !== false,
  };
}

// Profil mit seitlichem Aufmaß s (Werkzeug um s dicker: bis s flach, danach um s nach außen versetzt)
export function profOffset(prof, s) {
  if (!s) return prof;
  const d = prof.desc;
  return { R: prof.R + s, isFlat: prof.isFlat, p: (r) => (r <= s ? 0 : prof.p(r - s)), desc: d && d.clamp === Infinity ? Object.assign({}, d, { shift: d.shift + s }) : null };
}
// Profil nur bis Radius c (darüber senkrecht)
export function profClamp(prof, c) {
  const d = prof.desc;
  return { R: c, isFlat: prof.isFlat, p: (r) => prof.p(Math.min(r, c)), desc: d ? Object.assign({}, d, { clamp: Math.min(d.clamp, c) }) : null };
}
// flacher Zylinder (Schaft, Prüfkörper)
export function flatProf(R) { return { R, isFlat: true, p: () => 0, desc: { kind: 0, a: 0, b: 0, c: 0, d: 0, flute: Infinity, shift: 0, clamp: Infinity } }; }

// Profil als Konturpunkte (für Anzeige/3D-Werkzeug). Liefert [r,z]-Liste von unten nach oben.
export function toolOutline(t, n = 24) {
  const pr = toolProfile(t);
  if (t.type === 'thread') return threadOutline(t);
  const pts = [[0, 0]];
  for (let k = 1; k <= n; k++) { const r = pr.R * k / n; pts.push([r, pr.p(r)]); }
  const zc = Math.max(pr.flute, pts[pts.length - 1][1]);
  pts.push([pr.R, zc]);
  const rs = Math.max(t.shankDiameter / 2, 0.2);
  pts.push([rs, zc]);
  pts.push([rs, Math.max(t.stickout, zc + 2)]);
  pts.push([0, Math.max(t.stickout, zc + 2)]);
  return pts;
}

// Gewindefräser (13.11.2026, vorher ein glatter Zylinder): Hals dn, darauf die Zähne als V-Profil mit Spitzen-Ø D –
// Einzelprofil (P = 0): ein Zahn an der Spitze; sonst Zähne im Abstand P über die Schneidenlänge. Gleiche Maße wie die
// 2D-Zeichnung im Werkzeugfenster (tooldraw.js).
export function threadTeeth(t) {
  const R = t.diameter / 2, flute = Math.max(t.fluteLength, 0.1);
  const rn = Math.max(0.1, Math.min(R * 0.95, (t.neckDiameter || R) / 2));
  const half = Math.max(5, (t.angle || 60) / 2) * Math.PI / 180;
  const toothH = Math.min(flute, 2 * (R - rn) * Math.tan(half));   // Zahnhöhe in Achsrichtung
  const P = t.pitch > 0 ? t.pitch : 0;
  const nT = P > 0 ? Math.max(1, Math.floor((flute - toothH) / P) + 1) : 1;
  return { R, rn, toothH, P, nT, step: P > 0 ? P : toothH, flute };
}
function threadOutline(t) {
  const { R, rn, toothH, nT, step, flute } = threadTeeth(t);
  const pts = [[0, 0], [rn, 0]];
  for (let i = 0; i < nT; i++) { const z0 = i * step; pts.push([R, z0 + toothH / 2], [rn, Math.min(flute, z0 + toothH)]); }
  const rs = Math.max(t.shankDiameter / 2, 0.2);
  pts.push([rn, flute], [rs, flute], [rs, Math.max(t.stickout, flute + 2)], [0, Math.max(t.stickout, flute + 2)]);
  return pts;
}

// Gewindemaße (ISO 68-1) für Gewindefräsen: Innengewinde (Bohrung) oder Außengewinde (Zapfen). rFinal = Radius der
// Fräsermitte in der letzten Bahn, rStart = Startradius, depth = Gewindetiefe radial.
export function threadGeometry(op, tool, internal) {
  const P = Math.max(0.05, +op.pitch || 1), Dn = Math.max(0.5, +op.threadDiameter || 6), Dt = tool.diameter;
  // Maßkorrektur am Durchmesser (14.11.2026, vorher radialAdjust je Seite): + = mehr wegfräsen (Innengewinde weiter,
  // Außengewinde dünner), − = weniger. Alte Projekte: radialAdjust wird beim Laden in diaAdjust umgerechnet.
  const adj = (+op.diaAdjust || 0) / 2 + (op.diaAdjust == null ? (+op.radialAdjust || 0) : 0);
  if (internal) {
    const D1 = Dn - 1.082532 * P;                 // Kerndurchmesser Mutter (ISO 68-1)
    return { P, Dn, D1, rFinal: (Dn - Dt) / 2 + adj, rStart: Math.max(0.02, (D1 - Dt) / 2), depth: 0.541266 * P };
  }
  const d3 = Dn - 1.226869 * P;                   // Kerndurchmesser Bolzen
  return { P, Dn, d3, rFinal: (d3 + Dt) / 2 - adj, rStart: (Dn + Dt) / 2, depth: 0.613435 * P };
}

// Anbohren / Vorbohren (13.11.2026): Kegel des Werkzeugs (Fasen-/V-Fräser, NC-Anbohrer, Bohrer) an der Bohrungsmitte,
// damit ein dünner Bohrer die Mitte sicher trifft. Größe als Tiefe, Durchmesser oder Anteil vom Bohrungs-Ø (je Bohrung).
// Liefert Tiefe und Ø der Anbohrung; nicht tiefer, als der Kegel reicht (voller Ø bzw. Schneidenlänge).
export const SPOT_TOOLS = ['chamfer', 'vbit', 'spot', 'drill'];
export function spotSize(op, tool, holeD) {
  const full = tool.type === 'drill' || tool.type === 'spot' ? (+tool.angle || 118) : (+tool.angle || 90);
  const half = Math.max(1, Math.min(178, full)) / 2 * Math.PI / 180;
  const tip = tool.type === 'chamfer' || tool.type === 'vbit' ? Math.min(+tool.tipDiameter || 0, tool.diameter) : 0;
  const dOf = (t) => tip + 2 * t * Math.tan(half), tOf = (d) => Math.max(0, (d - tip) / 2 / Math.tan(half));
  let t;
  if (op.spotMode === 'depth') t = Math.max(0.02, +op.spotDepth || 0.5);
  else if (op.spotMode === 'dia') t = tOf(Math.max(tip + 0.02, +op.spotDia || 1));
  else t = tOf(Math.max(tip + 0.02, (holeD || 1) * Math.min(100, Math.max(5, +op.spotRatio || 70)) / 100));
  t = Math.max(0.02, t);
  const tMax = Math.max(0.02, Math.min(+tool.fluteLength || 1e9, tOf(tool.diameter)));
  const clipped = t > tMax + 1e-9;
  if (clipped) t = tMax;
  return { depth: t, dia: dOf(t), tip, half, clipped, tMax };
}

// ---------------------------------------------------------------------------
// Schnittwerte vorschlagen
export function suggestCutting(t, materialKey, machine = { maxRpm: 13000, minRpm: 3000, maxFeed: 3000 }) {
  const m = MATERIALS[materialKey] || MATERIALS.alu;
  let D = t.diameter;
  if (t.type === 'vbit' || t.type === 'chamfer') D = Math.max(t.tipDiameter * 2, D * 0.4);
  if (t.type === 'taperball' || t.type === 'taperflat') D = Math.max(t.tipDiameter, 0.5) * 1.5;
  let rpm = (m.vc * 1000) / (Math.PI * Math.max(D, 0.1));
  rpm = Math.min(machine.maxRpm, Math.max(machine.minRpm, rpm));
  let fz = m.kfz * Math.max(D, 0.5);
  fz = Math.min(0.12, Math.max(0.004, fz));
  if (t.type === 'corn') fz *= 0.5;
  if (t.type === 'thread') fz *= 0.4;
  const z = Math.max(1, t.flutes || 2);
  let feed = rpm * z * fz;
  feed = Math.min(machine.maxFeed, Math.max(30, feed));
  const plunge = feed * m.plunge;
  const ramp = feed * 0.6;
  return {
    rpm: Math.round(rpm / 100) * 100,
    feed: Math.round(feed / 10) * 10,
    plunge: Math.round(plunge / 10) * 10,
    ramp: Math.round(ramp / 10) * 10,
    optimalLoad: round2(t.diameter * m.load),
    stepdown: round2(Math.min(t.fluteLength * 0.9, t.diameter * m.ap)),
    rampAngle: m.ramp,
    finishStepover: round2(t.type === 'ball' || t.type === 'taperball' ? Math.max(0.05, t.diameter * 0.08) : t.diameter * 0.4),
  };
}
function round2(v) { return Math.round(v * 100) / 100; }

// Standard-Bibliothek, passend für die Carvera Air (Schaft 3,175 / 4 / 6 / 6,35 / 8 mm)
export function defaultLibrary() {
  const L = [];
  const add = (type, d, extra = {}) => { const t = Object.assign(defaultTool(type, d), extra); t.number = L.length + 1; t.name = extra.name || autoName(t); L.push(t); };
  add('flat', 6, { fluteLength: 15, shankDiameter: 6, stickout: 25, flutes: 3 });
  add('flat', 3.175, { fluteLength: 12, shankDiameter: 3.175, stickout: 18, flutes: 2 });
  add('flat', 2, { fluteLength: 6, shankDiameter: 3.175, stickout: 15, flutes: 2 });
  add('flat', 1, { fluteLength: 3, shankDiameter: 3.175, stickout: 12, flutes: 2 });
  add('ball', 3.175, { fluteLength: 12, shankDiameter: 3.175, stickout: 18, flutes: 2 });
  add('ball', 1, { fluteLength: 4, shankDiameter: 3.175, stickout: 12, flutes: 2 });
  add('bull', 6, { cornerRadius: 1, fluteLength: 15, shankDiameter: 6, stickout: 25, flutes: 3 });
  add('oflute', 3.175, { fluteLength: 12, shankDiameter: 3.175, stickout: 18 });
  add('corn', 3.175, { fluteLength: 12, shankDiameter: 3.175, stickout: 18 });
  add('vbit', 3.175, { angle: 30, tipDiameter: 0.2 });
  add('chamfer', 6, { angle: 90, tipDiameter: 0.5, shankDiameter: 6 });
  add('taperball', 3.175, { tipDiameter: 0.5, taper: 5, fluteLength: 12 });
  add('drill', 3, { angle: 118, fluteLength: 18, shankDiameter: 3 });
  add('face', 22, { fluteLength: 3, shankDiameter: 6.35, cornerRadius: 0.5 });
  add('thread', 4.5, { angle: 60, pitch: 0, neckDiameter: 3, fluteLength: 12, shankDiameter: 6, stickout: 20, flutes: 3 });
  for (const t of L) Object.assign(t, pickCut(suggestCutting(t, 'alu')));
  return L;
}
function pickCut(s) { return { rpm: s.rpm, feed: s.feed, plunge: s.plunge, ramp: s.ramp }; }
