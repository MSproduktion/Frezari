// Mitgelieferte Postprozessoren. Aufbau einer Definition:
//   id, name, ext, machine {maxRpm, travel, rapidFeed}, props [...], format {...},
//   header(ctx), opStart(ctx, op), toolChange(ctx, tool, prev, op), spindleOn(ctx, rpm, tool),
//   spindleOff(ctx), coolant(ctx, 'off'|'air'|'mist'|'flood'), opEnd(ctx, op), footer(ctx)
// ctx.w = Schreiber (line(...), comment(t), raw(s), num(v)), ctx.props = Einstellungen, ctx.job

import { TOOL_TYPES } from './tools.js';

const toolLine = (ctx, t) => {
  const f = ctx.fmt;
  let s = `T${t.number}  ${t.name}  D=${f(t.diameter)}`;
  if (t.cornerRadius) s += ` CR=${f(t.cornerRadius)}`;
  if (t.type === 'vbit' || t.type === 'chamfer') s += ` ANGLE=${f(t.angle)}`;
  s += ` FL=${f(t.fluteLength)} SD=${f(t.shankDiameter)}`;
  const zmin = ctx.job.toolZmin?.[t.id];
  if (zmin !== undefined) s += ` - ZMIN=${f(zmin)}`;
  return s;
};

function toolList(ctx) {
  const seen = new Set();
  for (const op of ctx.job.ops) {
    if (seen.has(op.tool.id)) continue;
    seen.add(op.tool.id);
    ctx.w.comment(toolLine(ctx, op.tool));
  }
}

// höchste Z-Koordinate des Programms + Abstand (Rückzug in Werkstückkoordinaten, wo es keinen Maschinen-Rückzug gibt)
const topZ = (ctx, add = 20) => { const z = ctx.job.zRange?.[1]; return (Number.isFinite(z) ? z : 30) + add; };
// Werkzeuglänge (G43 H) zusammen mit der ersten Z-Bewegung nach dem Wechsel: erst XY anfahren, dann Z mit Korrektur
function firstMoveG43(ctx, x, y, z) {
  if (!ctx.tlo) return;
  const { w } = ctx;
  w.move(0, x, y, null);
  w.line('G0', 'G43', 'H' + ctx.tlo, 'Z' + w.coord(z));
  w.modal.z = w.coord(z); w.modal.motion = 'G0';
  ctx.tlo = null;
}
const once = (ctx, msg) => { if (!ctx.warnings.includes(msg)) ctx.warnings.push(msg); };

// ---------------------------------------------------------------------------
// Makera Carvera Air – nach dem offiziellen Makera-Post (Carvera.cps v1.4.6,
// Einstellung "Stock Air/Z1"): T#M6, M400/M851 S100 vor der Spindel, M7/M9 für Luft,
// Ende mit M5, M400, M852, G28 und M30. Dateiendung .cnc.
export const carveraAir = {
  id: 'carvera-air', name: 'Makera Carvera Air', ext: 'cnc',
  description: 'Makera Carvera Air (Werksfirmware, Schnellwechsler, beliebige Werkzeugnummern).',
  machine: { maxRpm: 13000, minRpm: 0, travel: [300, 200, 130], rapidFeed: 3000, maxFeed: 4000 },
  arcs: true,
  props: [
    { id: 'arcs', name: 'Kreisbögen ausgeben (G2/G3)', type: 'bool', default: true },
    { id: 'externalControl', name: 'Externe Steuerung mit Spindel schalten (M851/M852)', type: 'bool', default: true },
    { id: 'returnClearance', name: 'Am Ende zur Parkposition (G28)', type: 'bool', default: true },
    { id: 'writeTools', name: 'Werkzeugliste in den Kopf schreiben', type: 'bool', default: true },
    { id: 'colletChange', name: 'Spannzange beim Schaftwechsel angeben (Community-Firmware, S1–S6)', type: 'bool', default: false },
    { id: 'comments', name: 'Kommentare ausgeben', type: 'bool', default: true },
    { id: 'laserSMax', name: 'Laser: S-Wert bei 100 % Leistung', type: 'number', default: 1 },
    // 4-Achs: die Carvera Air setzt X0 der Drehachse (Abstand ab Spindelstock) erfahrungsgemäß 0,52 mm zu weit links –
    // das Teil wird so viel länger (gemessen 13.11.2026). Vorgabe nur für die Air; andere Maschinen 0.
    { id: 'rotXOffset', name: '4-Achs: X-Versatz der Maschine', type: 'number', step: 0.01, default: 0.52, rot4: true },
  ],
  format: { decimals: 3, feedDecimals: 0 },
  // Lasermodul: M321 legt das Werkzeug ab und kalibriert den Laser auf die Oberfläche, M322 beendet den Lasermodus.
  // Die Leistung steht als S an jeder G1-Bewegung (Smoothieware: 0–1); G0 brennt nicht.
  laserOn(ctx) { ctx.w.comment('Lasermodus'); ctx.w.line('M321'); ctx.w.line(ctx.wcs); ctx.w.line('G17'); },
  laserOff(ctx) { ctx.w.line('M322'); },
  header(ctx) {
    const { w, job, props } = ctx;
    if (job.name) w.comment(job.name);
    w.comment('Machine');
    w.comment('  vendor: Makera');
    w.comment('  model: Carvera Air');
    if (props.writeTools) toolList(ctx);
    const sep = '===================================================';
    w.comment(sep);
    w.comment('  Z Origin Set To   : ' + (job.zRef || 'Stock Top'));
    if (job.stockHeight !== undefined) w.comment('  Stock Height                    : ' + ctx.fmt(job.stockHeight) + ' mm');
    if (job.zRange) {
      w.comment('  Toolpath Z Maximum from origin: ' + ctx.fmt(job.zRange[1]) + ' mm');
      w.comment('  Toolpath Z Min from origin: ' + ctx.fmt(job.zRange[0]) + ' mm');
    }
    if (job.leveling) {
      const L = job.leveling, f = ctx.fmt;
      w.comment('  Auto Leveling area X' + f(L.x0) + ' Y' + f(L.y0) + ' W' + f(L.w) + ' L' + f(L.l) + ' points ' + L.nx + 'x' + L.ny);
    }
    w.comment(sep);
    w.raw('');
    w.line('G90', 'G94');
    w.line('G17');
    w.line('G21');
  },
  opStart(ctx, op) { ctx.w.comment(op.name); },
  toolChange(ctx, tool, prev) {
    const { w, props } = ctx;
    let extra = '';
    if (props.colletChange) {
      const sd = tool.shankDiameter;
      const prevSd = prev ? prev.shankDiameter : null;
      if (!prev || Math.abs(sd - prevSd) > 0.001) {
        const tbl = [[3, 'S1'], [3.175, 'S2'], [4, 'S3'], [6, 'S4'], [6.35, 'S5'], [8, 'S6']];
        const m = tbl.find(([d]) => Math.abs(d - sd) <= 0.01);
        if (m) extra = m[1];
      }
    }
    w.line('T' + tool.number + 'M6', extra);
    if (tool.comment) w.comment(tool.comment);
  },
  spindleOn(ctx, rpm, tool) {
    const { w, props } = ctx;
    w.comment(tool.typeName || TOOL_TYPES[tool.type]?.name || tool.type);
    if (props.externalControl) { w.line('M400'); w.line('M851', 'S100'); }
    w.line('S' + Math.round(rpm), 'M3');
  },
  afterToolChange(ctx) { ctx.w.line(ctx.wcs); ctx.w.line('G17'); },
  spindleOff(ctx) {
    const { w, props } = ctx;
    w.line('M5');
    if (props.externalControl) { w.line('M400'); w.line('M852'); }
  },
  coolant(ctx, mode) {
    const { w } = ctx;
    if (mode === 'off') { w.line('M400'); w.line('M9'); }
    else { w.line('M400'); w.line('M7'); }   // Carvera: nur Druckluft
  },
  footer(ctx) {
    const { w, props } = ctx;
    w.line('M5');
    if (props.externalControl) { w.line('M400'); w.line('M852'); }
    if (props.returnClearance) w.line('G28');
    w.line('M30');
  },
  // 4. Achse (A um X): wie der offizielle Makera-Post – Z ganz hoch (Maschinenkoordinaten), dann A mit G92.4 … R0
  // in Stellung fahren (kürzt den Zähler auf 0–360°), dann G0 A.
  rotaryPosition(ctx, a) {
    const { w } = ctx;
    w.line('G53', 'G0', 'Z-2.');
    w.line('G92.4', 'A' + w.num(a), 'R0');
    w.line('G0', 'A' + w.num(a));
  },
  // Die Firmware wendet F auf den XYZ-Weg an und bremst, wenn A am Werkzeug (Umfang 2πr + 30 mm) schneller wäre.
  // Gewünscht ist F für den Weg der Spitze am Teil (d, im Teilrahmen) – F so umrechnen, dass genau das herauskommt
  // (höchstens der größte Vorschub der Maschine). Ohne d: XYZ-Weg und Bogen.
  rotaryFeed(ctx, f, L, da, r, d = null) {
    if (da < 1e-9) return f;
    const arcFw = da / 360 * (2 * Math.PI * r + 30);
    if (d == null) d = Math.hypot(L, da * Math.PI / 180 * r);
    return d > 1e-9 ? Math.min(f * Math.max(L, arcFw) / d, Math.max(f, this.machine?.maxFeed || Infinity)) : f;
  },
};

// Carvera C1 (mit Werkzeugwechsler, T1–T6 automatisch)
export const carveraC1 = Object.assign({}, carveraAir, {
  id: 'carvera-c1', name: 'Makera Carvera (C1, Werkzeugwechsler)',
  description: 'Makera Carvera C1 mit automatischem Werkzeugwechsler (T1–T6).',
  machine: { maxRpm: 15000, minRpm: 0, travel: [360, 240, 140], rapidFeed: 3000, maxFeed: 5000 },
  props: carveraAir.props.map(q => q.id === 'rotXOffset' ? Object.assign({}, q, { default: 0 }) : q),   // X-Versatz nur bei der Air
  header(ctx) { carveraAir.header(ctx); ctx.w.lines.forEach((l, i) => { if (l === '(  model: Carvera Air)') ctx.w.lines[i] = '(  model: Carvera)'; }); },
  toolChange(ctx, tool, prev) {
    if (tool.number > 6) ctx.warnings.push(`Werkzeug T${tool.number}: Carvera C1 wechselt nur T1–T6 automatisch.`);
    carveraAir.toolChange(ctx, tool, prev);
  },
});

// ---------------------------------------------------------------------------
export const grbl = {
  id: 'grbl', name: 'GRBL (allgemein)', ext: 'nc',
  description: 'GRBL 1.1, grblHAL, FluidNC (Shapeoko, Sainsmart, 3018 usw.). Kein Werkzeugwechsler: beim Wechsel Pause (M0), dann Werkzeug einsetzen und Z neu nullen. Kühlung: GRBL 1.1 kennt ab Werk nur M8 – M7 nur einschalten, wenn die Steuerung es kann. 4-Achs nur mit grblHAL/FluidNC und A-Achse (Vorschub als inverse Zeit G93).',
  machine: { maxRpm: 30000, rapidFeed: 2000 },
  arcs: true, inverseTime: true,
  props: [
    { id: 'arcs', name: 'Kreisbögen ausgeben (G2/G3)', type: 'bool', default: true },
    { id: 'toolChangePause', name: 'Bei Werkzeugwechsel anhalten (M0)', type: 'bool', default: true },
    { id: 'safeZ', name: 'Werkzeugwechsel-Höhe Z (Maschinenkoord., G53)', type: 'number', default: -1 },
    { id: 'm7', name: 'Steuerung kennt M7 (Nebel/Luft) – grblHAL, FluidNC, GRBL mit ENABLE_M7', type: 'bool', default: false },
    { id: 'comments', name: 'Kommentare ausgeben', type: 'bool', default: true },
  ],
  header(ctx) {
    const { w, job } = ctx;
    if (job.rotary) once(ctx, 'GRBL 1.1 hat keine 4. Achse – das Programm läuft nur auf grblHAL/FluidNC mit A-Achse.');
    if (job.name) w.comment(job.name); toolList(ctx); w.line('G90', 'G94'); w.line('G17'); w.line('G21'); w.line(ctx.wcs);
  },
  opStart(ctx, op) { ctx.w.comment(op.name); },
  retract(ctx) { ctx.w.line('G53', 'G0', 'Z' + ctx.fmt(ctx.props.safeZ)); },
  toolChange(ctx, tool, prev) {
    const { w, props } = ctx;
    w.line('G53', 'G0', 'Z' + ctx.fmt(props.safeZ));   // auch vor dem ersten Werkzeug: Z steht sonst irgendwo
    w.comment(`T${tool.number}: ${tool.name}`);
    // GRBL kennt keine Werkzeuglängen: nach dem Einsetzen muss Z an der Werkstück-Oberkante neu genullt werden
    if (prev && props.toolChangePause) { w.comment(`Werkzeug T${tool.number} einsetzen, Z neu nullen, dann fortsetzen`); w.line('M5'); w.line('M0'); }
  },
  spindleOn(ctx, rpm) { ctx.w.line('S' + Math.round(rpm), 'M3'); ctx.w.line('G4', 'P2'); },
  spindleOff(ctx) { ctx.w.line('M5'); },
  // GRBL 1.1: M7 ist ab Werk abgeschaltet (config.h ENABLE_M7) – ein M7 bricht dort mit „error:20“ ab
  coolant(ctx, mode) { ctx.w.line(mode === 'off' ? 'M9' : mode === 'flood' || !ctx.props.m7 ? 'M8' : 'M7'); },
  footer(ctx) { const { w, props } = ctx; w.line('M5'); w.line('G53', 'G0', 'Z' + ctx.fmt(props.safeZ)); w.line('M30'); },
};

export const linuxcnc = {
  id: 'linuxcnc', name: 'LinuxCNC', ext: 'ngc',
  description: 'LinuxCNC mit Werkzeuglängenkorrektur (G43). Kreismittelpunkt I/J relativ (G91.1), 4-Achs-Vorschub als inverse Zeit (G93).',
  machine: { maxRpm: 24000, rapidFeed: 5000 },
  arcs: true, inverseTime: true,
  props: [
    { id: 'arcs', name: 'Kreisbögen ausgeben (G2/G3)', type: 'bool', default: true },
    { id: 'lineNumbers', name: 'Satznummern', type: 'bool', default: false },
    { id: 'comments', name: 'Kommentare ausgeben', type: 'bool', default: true },
  ],
  header(ctx) {
    const { w, job, props } = ctx;
    w.f.lineNumbers = !!props.lineNumbers;
    w.raw('%');
    if (job.name) w.comment(job.name);
    toolList(ctx);
    // G91.1: I/J relativ zum Bogenanfang (Mach3/Mach4 lassen sich auf absolut umstellen – so ist es eindeutig)
    w.line('G17', 'G21', 'G40', 'G49', ctx.wcs, 'G80', 'G90', 'G91.1', 'G94');
  },
  opStart(ctx, op) { ctx.w.comment(op.name); },
  retract(ctx) { ctx.w.line('G53', 'G0', 'Z0'); },
  toolChange(ctx, tool, prev) { const { w } = ctx; w.line('G53', 'G0', 'Z0'); void prev; w.line('T' + tool.number, 'M6'); w.line('G43', 'H' + tool.number); },
  spindleOn(ctx, rpm) { ctx.w.line('S' + Math.round(rpm), 'M3'); },
  spindleOff(ctx) { ctx.w.line('M5'); },
  coolant(ctx, mode) { ctx.w.line(mode === 'off' ? 'M9' : mode === 'flood' ? 'M8' : 'M7'); },
  footer(ctx) { const { w } = ctx; w.line('M5'); w.line('G53', 'G0', 'Z0'); w.line('M2'); w.raw('%'); },
};

export const mach3 = Object.assign({}, linuxcnc, {
  id: 'mach3', name: 'Mach3 / Mach4', ext: 'tap',
  description: 'Mach3/Mach4 (Artsoft/Newfangled), UCCNC. Kreismittelpunkt I/J relativ (G91.1), Werkzeuglänge G43, 4-Achs-Vorschub als inverse Zeit (G93).',
  footer(ctx) { const { w } = ctx; w.line('M5'); w.line('G53', 'G0', 'Z0'); w.line('M30'); w.raw('%'); },
});

export const fanuc = {
  id: 'fanuc', name: 'Fanuc-ähnlich (allgemein)', ext: 'nc',
  description: 'Allgemeiner ISO-Code im Fanuc-Stil mit Programmnummer (O0001–O9999) und Satznummern (bis N99999, dann von vorn). Koordinaten immer mit Dezimalpunkt (X10. statt X10 – ohne Punkt liest eine Fanuc 0,01 mm). Kommentare in Großbuchstaben. Werkzeuglänge G43 H mit der ersten Z-Bewegung. 4-Achs-Vorschub als inverse Zeit (G93, bei manchen Steuerungen eine Option).',
  machine: { maxRpm: 12000, rapidFeed: 10000 },
  arcs: true, inverseTime: true, noLaser: true,
  // nur Zeichen, die jede Fanuc im Kommentar annimmt
  commentFilter: (t) => t.toUpperCase().replace(/[^ A-Z0-9.,=_+\-*\/:#]/g, ''),
  format: { decimals: 3, feedDecimals: 0, lineNumbers: true, lineStep: 5, forceDecimal: true },
  props: [
    { id: 'arcs', name: 'Kreisbögen ausgeben (G2/G3)', type: 'bool', default: true },
    { id: 'programNumber', name: 'Programmnummer (O)', type: 'number', default: 1001 },
    { id: 'comments', name: 'Kommentare ausgeben', type: 'bool', default: true },
  ],
  header(ctx) {
    const { w, job, props } = ctx;
    const pn = Math.round(+props.programNumber || 0);
    if (!(pn >= 1 && pn <= 9999)) once(ctx, `Programmnummer ${props.programNumber}: Fanuc erlaubt O0001 bis O9999 – O1001 verwendet.`);
    w.raw('%');
    w.raw('O' + String(pn >= 1 && pn <= 9999 ? pn : 1001).padStart(4, '0') + (job.name ? ' (' + fanuc.commentFilter(job.name.replace(/[^\x20-\x7E]/g, c => ({ ä: 'ae', ö: 'oe', ü: 'ue', Ä: 'AE', Ö: 'OE', Ü: 'UE', ß: 'SS' })[c] || '')).trim() + ')' : ''));
    toolList(ctx);
    w.line('G90', 'G94', 'G17', 'G21', 'G40', 'G49', 'G80');
  },
  opStart(ctx, op) { ctx.w.comment(op.name); },
  dwell(ctx, s) { ctx.w.line('G4', 'X' + ctx.w.coord(s)); },
  retract(ctx) { ctx.w.line('G91', 'G28', 'Z0.'); ctx.w.line('G90'); },
  toolChange(ctx, tool, prev) { const { w } = ctx; w.line('G91', 'G28', 'Z0.'); w.line('G90'); w.line('T' + tool.number, 'M6'); void prev; ctx.tlo = tool.number; },
  afterToolChange(ctx) { ctx.w.line('G0', 'G90', ctx.wcs); },
  firstMove: firstMoveG43,
  spindleOn(ctx, rpm) { ctx.w.line('S' + Math.round(rpm), 'M3'); },
  spindleOff(ctx) { ctx.w.line('M5'); },
  coolant(ctx, mode) { ctx.w.line(mode === 'off' ? 'M9' : mode === 'flood' ? 'M8' : 'M7'); },
  footer(ctx) { const { w } = ctx; w.line('M5'); w.line('G91', 'G28', 'Z0.'); w.line('G90'); w.line('M30'); w.raw('%'); },
};

// ---------------------------------------------------------------------------
// Haas (NGC und Classic): Fanuc-Dialekt, Koordinaten immer mit Dezimalpunkt, Werkzeuglänge G43 H mit der ersten
// Z-Bewegung nach dem Wechsel, Rückzug mit G53 Z0. (Maschinenkoordinaten, ganz oben).
export const haas = {
  id: 'haas', name: 'Haas', ext: 'nc',
  description: 'Haas-Fräsmaschinen (NGC und Classic). Koordinaten immer mit Dezimalpunkt, G43 H mit der ersten Z-Bewegung, Rückzug mit G53 Z0. Kühlung: Kühlmittel M8, Luft = Auto Air Jet M83/M84 (Option); Nebel gibt es nicht (M8). 4-Achs-Vorschub als inverse Zeit (G93).',
  machine: { maxRpm: 8100, rapidFeed: 25000 },
  arcs: true, inverseTime: true, noLaser: true,
  format: { decimals: 3, feedDecimals: 0, lineStep: 10, forceDecimal: true },
  props: [
    { id: 'arcs', name: 'Kreisbögen ausgeben (G2/G3)', type: 'bool', default: true },
    { id: 'programNumber', name: 'Programmnummer (O)', type: 'number', default: 1001 },
    { id: 'lineNumbers', name: 'Satznummern', type: 'bool', default: false },
    { id: 'comments', name: 'Kommentare ausgeben', type: 'bool', default: true },
  ],
  header(ctx) {
    const { w, job, props } = ctx;
    w.f.lineNumbers = !!props.lineNumbers;
    const pn = Math.round(+props.programNumber || 0);
    if (!(pn >= 1 && pn <= 99999)) once(ctx, `Programmnummer ${props.programNumber}: Haas erlaubt O00001 bis O99999 – O01001 verwendet.`);
    w.raw('%');
    w.raw('O' + String(pn >= 1 && pn <= 99999 ? pn : 1001).padStart(5, '0') + (job.name ? ' (' + job.name.toUpperCase().replace(/[()]/g, '').replace(/[^\x20-\x7E]/g, '') + ')' : ''));
    toolList(ctx);
    w.line('G90', 'G94', 'G17', 'G40', 'G49', 'G80');
    w.line('G21');
  },
  opStart(ctx, op) { ctx.w.comment(op.name); },
  dwell(ctx, s) { ctx.w.line('G4', 'P' + ctx.w.coord(s)); },
  retract(ctx) { ctx.w.line('G53', 'G0', 'Z0.'); },
  toolChange(ctx, tool) { const { w } = ctx; w.line('G53', 'G0', 'Z0.'); w.line('T' + tool.number, 'M6'); ctx.tlo = tool.number; },
  afterToolChange(ctx) { ctx.w.line('G0', 'G90', ctx.wcs); },
  // erste Bewegung nach dem Wechsel: XY anfahren, dann Z mit Werkzeuglänge (G43 H)
  firstMove: firstMoveG43,
  spindleOn(ctx, rpm) { ctx.w.line('S' + Math.round(rpm), 'M3'); },
  spindleOff(ctx) { ctx.w.line('M5'); },
  // Haas: M7 ist Duschkühlung (Flüssigkeit!), keine Luft. Luft = Auto Air Jet M83 (aus mit M84), Kühlmittel M8 (aus M9)
  coolant(ctx, mode) {
    const { w } = ctx;
    if (mode === 'off') { w.line(ctx.haasAir ? 'M84' : 'M9'); ctx.haasAir = false; return; }
    if (ctx.haasAir) { w.line('M84'); ctx.haasAir = false; }
    if (mode === 'air') { w.line('M83'); ctx.haasAir = true; return; }
    if (mode === 'mist') once(ctx, 'Haas kennt keine Nebelkühlung – Kühlmittel (M8) ausgegeben.');
    w.line('M8');
  },
  footer(ctx) { const { w } = ctx; w.line('M5'); w.line('G53', 'G0', 'Z0.'); w.line('M30'); w.raw('%'); },
};

// ---------------------------------------------------------------------------
// Siemens Sinumerik 808D/828D/840D im Siemens-Modus: Kommentare mit „;“, metrisch G71, Werkzeug T… M6 und
// Korrektur D1, Rückzug mit SUPA Z0 (Maschinenkoordinaten, ohne Korrekturen), Verweilen G4 F (Sekunden).
export const sinumerik = {
  id: 'sinumerik', name: 'Siemens Sinumerik', ext: 'mpf',
  description: 'Siemens Sinumerik 808D, 828D, 840D (Siemens-Modus, nicht ISO-Modus). Kommentare mit ";", Werkzeug T… M6 mit Korrektur D1 (mit Werkzeugverwaltung erwartet die Steuerung evtl. den Werkzeugnamen T="…"), Rückzug vor dem Wechsel und am Ende mit SUPA Z0. 4-Achs-Vorschub als inverse Zeit (G93).',
  machine: { maxRpm: 12000, rapidFeed: 10000 },
  arcs: true, commentStyle: 'semicolon', inverseTime: true, noLaser: true,
  props: [
    { id: 'arcs', name: 'Kreisbögen ausgeben (G2/G3)', type: 'bool', default: true },
    { id: 'retractSupa', name: 'Rückzug mit SUPA Z0 (Maschinenkoordinaten)', type: 'bool', default: true },
    { id: 'lineNumbers', name: 'Satznummern', type: 'bool', default: false },
    { id: 'comments', name: 'Kommentare ausgeben', type: 'bool', default: true },
  ],
  header(ctx) {
    const { w, job, props } = ctx;
    w.f.lineNumbers = !!props.lineNumbers;
    if (job.name) w.comment(job.name);
    toolList(ctx);
    w.line('G17', 'G90', 'G94', 'G40', 'G71', ctx.wcs);
  },
  opStart(ctx, op) { ctx.w.comment(op.name); },
  dwell(ctx, s) { ctx.w.line('G4', 'F' + ctx.fmt(s, 3)); },
  // Rückzug ohne D0 (die Werkzeugkorrektur bleibt für die nächsten Bewegungen aktiv)
  retract(ctx) { if (ctx.props.retractSupa) ctx.w.line('G0', 'SUPA', 'Z0'); else ctx.w.line('G0', 'Z' + ctx.w.coord(topZ(ctx))); },
  toolChange(ctx, tool) { const { w, props } = ctx; if (props.retractSupa) w.line('G0', 'SUPA', 'Z0', 'D0'); w.line('T' + tool.number, 'M6'); w.line('D1'); },
  spindleOn(ctx, rpm) { ctx.w.line('S' + Math.round(rpm), 'M3'); },
  spindleOff(ctx) { ctx.w.line('M5'); },
  coolant(ctx, mode) { ctx.w.line(mode === 'off' ? 'M9' : mode === 'flood' ? 'M8' : 'M7'); },
  footer(ctx) { const { w, props } = ctx; w.line('M5'); if (props.retractSupa) w.line('G0', 'SUPA', 'Z0', 'D0'); w.line('M30'); },
};

// ---------------------------------------------------------------------------
// Heidenhain TNC im Klartext (nach dem Heidenhain-Post von FreeCAD): Sätze ab 0 durchnummeriert, Geraden
// „L X+… Y+… R0 F…“, Eilgang mit FMAX (gilt nur im eigenen Satz), Kreise mit Mittelpunkt CC und „C … DR-/DR+“,
// Werkzeug mit „TOOL CALL n Z S…“. Zusatzfunktionen (M3, M8, M5 …) stehen im nächsten L-Satz.
const hhName = (n) => String(n || 'PGM').replace(/[äöüÄÖÜß]/g, c => ({ ä: 'ae', ö: 'oe', ü: 'ue', Ä: 'Ae', Ö: 'Oe', Ü: 'Ue', ß: 'ss' })[c]).replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'PGM';
const takeM = (w) => { const m = w.pendingM || []; w.pendingM = []; return m; };
const hhRetZ = (ctx) => { const z = ctx.job.zRange?.[1]; return (Number.isFinite(z) ? z : 30) + Math.max(0, +ctx.props.retract || 0); };
export const heidenhain = {
  id: 'heidenhain', name: 'Heidenhain TNC (Klartext)', ext: 'h',
  description: 'Heidenhain TNC 320/426/530/620/640 im Klartext. Werkzeug als TOOL CALL (Nummer aus der Werkzeugtabelle der Steuerung), Bezugspunkt = aktiver Preset. Schraubenlinien werden als kurze Geraden ausgegeben. Noch nicht an einer echten TNC geprüft – zuerst im Programm-Test der Steuerung laufen lassen.',
  machine: { maxRpm: 12000, rapidFeed: 10000 },
  arcs: true, helix: false, wcs: false, noLaser: true, commentStyle: 'semicolon',
  format: { decimals: 3, feedDecimals: 0, fixedDecimals: true, signed: true },
  props: [
    { id: 'arcs', name: 'Kreisbögen ausgeben (CC/C)', type: 'bool', default: true },
    { id: 'retract', name: 'Freifahren: so hoch über dem höchsten Bahnpunkt (mm)', type: 'number', default: 20 },
    { id: 'comments', name: 'Kommentare ausgeben', type: 'bool', default: true },
  ],
  fileName: hhName,
  header(ctx) {
    const { w, job } = ctx;
    w.pendingM = [];
    w.line('BEGIN PGM', hhName(job.name), 'MM');
    if (job.name) w.comment(job.name);
    toolList(ctx);
  },
  opStart(ctx, op) { ctx.w.comment(op.name); },
  moveLine(w, g, words, fw) {
    w.line('L', ...words, 'R0', g === 0 ? 'FMAX' : fw, ...takeM(w));
    if (g === 0) w.modal.f = null;   // FMAX gilt nur in diesem Satz – der nächste Vorschubsatz schreibt F wieder
  },
  arcLine(w, cw, a) {
    w.line('CC', 'X' + a.cx, 'Y' + a.cy);
    w.line('C', 'X' + a.xs, 'Y' + a.ys, cw ? 'DR-' : 'DR+', 'R0', a.fw, ...takeM(w));
  },
  dwell(ctx, s) { ctx.w.line('CYCL DEF 9.0 DWELL TIME'); ctx.w.line('CYCL DEF 9.1 DWELL ' + ctx.fmt(s, 3)); },
  // vor dem Wechsel freifahren (nicht vor dem ersten Werkzeug: dort ist noch keine Länge aktiv)
  toolChange(ctx, tool, prev) {
    const { w } = ctx;
    if (prev) w.line('L', 'Z' + w.coord(hhRetZ(ctx)), 'R0', 'FMAX', ...takeM(w));
    ctx.hhTool = tool.number;
  },
  spindleOn(ctx, rpm) {
    const { w } = ctx;
    if (ctx.hhTool != null) { w.line('TOOL CALL', String(ctx.hhTool), 'Z', 'S' + Math.round(rpm)); ctx.hhTool = null; }
    else w.line('TOOL CALL', 'Z', 'S' + Math.round(rpm));
    w.pendingM.push('M3');
  },
  // nach dem Wechsel zuerst auf Freifahrhöhe (Länge aktiv, Spindel läuft an), dann XY, dann Z
  afterToolChange(ctx) { const { w } = ctx; w.line('L', 'Z' + w.coord(hhRetZ(ctx)), 'R0', 'FMAX', ...takeM(w)); w.modal.z = w.coord(hhRetZ(ctx)); },
  spindleSpeed(ctx, rpm) { ctx.w.line('TOOL CALL', 'Z', 'S' + Math.round(rpm)); },
  spindleOff(ctx) { ctx.w.pendingM.push('M5'); },
  coolant(ctx, mode) { ctx.w.pendingM.push(mode === 'off' ? 'M9' : 'M8'); },
  rotaryPosition(ctx, a) { const { w } = ctx; w.line('L', 'Z' + w.coord(hhRetZ(ctx)), 'R0', 'FMAX', ...takeM(w)); w.line('L', (w.rotLetter || 'A') + w.coord(a), 'R0', 'FMAX'); },
  footer(ctx) {
    const { w, job } = ctx;
    w.line('L', 'Z' + w.coord(hhRetZ(ctx)), 'R0', 'FMAX', ...takeM(w).filter(m => m !== 'M5' && m !== 'M9'), 'M30');
    w.line('END PGM', hhName(job.name), 'MM');
  },
  finish(lines) { return lines.filter(l => l.trim() !== '').map((l, i) => i + ' ' + l); },
};

export const BUILTIN_POSTS = [carveraAir, carveraC1, grbl, linuxcnc, mach3, fanuc, haas, sinumerik, heidenhain];
