// Automatisch planen: aus Modell, Rohteil, Bohrungen und Fräserbibliothek eine bewährte Folge von Operationen vorschlagen –
// so, wie ein erfahrener Programmierer vorgeht:
//   Planen (nur wenn oben wenig über einer ebenen Oberseite steht) → Schruppen Adaptiv (großer Schaftfräser)
//   → Rest (kleinerer Schaftfräser in Ecken und engen Stellen) → Schlichten → Bohrungen (passender Bohrer, sonst Helix).
// Schlichten richtet sich nach der Form: kantige Teile (Wände + ebene Böden) im Adaptiv selbst (Reiter „Schlichten“),
// gewölbte Teile mit dem Kugelfräser „Wasserlinie + flache Bereiche“ (steil und flach in einem Gang).
// Liefert die Schritte mit Begründung; die Oberfläche legt sie an, rechnet und entfernt Schritte ohne Arbeit.

// Flächenanteile nach Neigung (nur von oben erreichbare Flächen): eben, schräg/gewölbt, steil; ebene Oberseite
export function analyseModel(pos, mb) {
  let flat = 0, sloped = 0, steep = 0, top = 0;
  const n = Math.floor(pos.length / 9);
  for (let t = 0; t < n; t++) {
    const o = t * 9;
    const ux = pos[o + 3] - pos[o], uy = pos[o + 4] - pos[o + 1], uz = pos[o + 5] - pos[o + 2];
    const vx = pos[o + 6] - pos[o], vy = pos[o + 7] - pos[o + 1], vz = pos[o + 8] - pos[o + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz);
    if (l < 1e-12) continue;
    const a = l / 2, c = nz / l;
    if (c < -0.05) continue;   // Unterseite / Hinterschnitt: von oben nicht erreichbar
    if (c > 0.995) { flat += a; if (Math.min(pos[o + 2], pos[o + 5], pos[o + 8]) > mb.zmax - 0.02) top += a; }
    else if (c < 0.17) steep += a;
    else sloped += a;
  }
  const up = flat + sloped;
  const xy = Math.max(1e-6, (mb.xmax - mb.xmin) * (mb.ymax - mb.ymin));
  return { flat, sloped, steep, top, curved: up > 0 && sloped / up > 0.2, topFlat: top / xy > 0.3 };
}

const fmt = (v) => String(Math.round(v * 100) / 100).replace('.', globalThis.FW_DEC === '.' ? '.' : ',');
const reach = (t) => Math.max(+t.stickout || 0, +t.fluteLength || 0);

// quality: 'fast' | 'normal' | 'fine'
export function autoPlan({ pos, modelBox: mb, stock, holes = [], tools, quality = 'normal', withHoles = true, withFacing = true }) {
  const steps = [], notes = [];
  const A = analyseModel(pos, mb);
  const L = Math.max(1, Math.min(mb.xmax - mb.xmin, mb.ymax - mb.ymin));
  const zTop = stock.zmax, depth = Math.max(0, zTop - Math.max(mb.zmin, stock.zmin ?? -Infinity));
  const flats = tools.filter(t => (t.type === 'flat' || t.type === 'bull') && t.diameter >= 0.8);
  const balls = tools.filter(t => t.type === 'ball' && t.diameter >= 0.5);
  if (!flats.length) return { steps, notes: ['Kein Schaftfräser in der Bibliothek – unter „Werkzeuge“ mindestens einen anlegen.'], analysis: A };
  // Schruppfräser: der größte, der zum Teil passt (etwa ein Drittel der kleineren Seite, höchstens 12 mm) und tief genug reicht
  const qf = quality === 'fast' ? 2.5 : quality === 'fine' ? 4 : 3;
  const dMax = Math.max(3, Math.min(12, L / qf));
  const bySize = [...flats].sort((a, b) => b.diameter - a.diameter);
  const rough = bySize.find(t => t.diameter <= dMax + 1e-6 && (!reach(t) || reach(t) >= depth + 1))
    || bySize.find(t => t.diameter <= dMax + 1e-6) || bySize[bySize.length - 1];
  if (reach(rough) && reach(rough) < depth + 1) notes.push(`Der Schruppfräser reicht ${fmt(reach(rough))} mm tief, das Teil braucht ${fmt(depth)} mm – Ausspannlänge prüfen.`);
  // Restfräser: deutlich kleiner (höchstens gut die Hälfte)
  const rest = bySize.find(t => t.diameter <= rough.diameter * 0.55 + 1e-6 && (!reach(t) || reach(t) >= depth + 1))
    || bySize.find(t => t.diameter <= rough.diameter * 0.55 + 1e-6);
  const short = (t) => t && reach(t) && reach(t) < depth + 1;
  // Planen: Oberseite eben und nur wenig Material darüber (viel Material räumt das Adaptiv schneller)
  const over = zTop - mb.zmax;
  if (withFacing && A.topFlat && over > 0.05 && over <= 3) {
    const face = tools.find(t => t.type === 'face') || rough;
    steps.push({ type: 'face', toolId: face.id, patch: { depth: Math.round(over * 100) / 100 }, why: `Oberseite ist eben, ${fmt(over)} mm Rohteil darüber: erst plan fräsen.` });
  }
  // Bohrungen: kleine Bohrungen bohren (passender Bohrer) oder mit Helix fräsen; das Adaptiv lässt sie dann aus
  const holeSteps = [];
  let handled = 0;
  if (withHoles) {
    const inner = holes.filter(h => h.internal && 2 * h.r <= rough.diameter * 1.5 + 1e-6);
    const drills = tools.filter(t => t.type === 'drill');
    const byDrill = new Map(), bore = [];
    for (const h of inner) {
      const d = 2 * h.r, dr = drills.find(t => Math.abs(t.diameter - d) <= 0.1);
      if (dr) { if (!byDrill.has(dr)) byDrill.set(dr, []); byDrill.get(dr).push(h); handled = Math.max(handled, d); continue; }
      if (flats.some(t => t.diameter <= 0.8 * d)) { bore.push(h); handled = Math.max(handled, d); }
    }
    for (const [dr, hs] of byDrill) holeSteps.push({ type: 'drill', toolId: dr.id, holes: hs.map(h => h.groups[0]), why: `${hs.length} Bohrung(en) Ø${fmt(dr.diameter)}: passender Bohrer vorhanden – bohren statt fräsen.` });
    if (bore.length) {
      const dMin = Math.min(...bore.map(h => 2 * h.r));
      const bt = bySize.find(t => t.diameter <= 0.8 * dMin + 1e-6);
      holeSteps.push({ type: 'bore', toolId: bt.id, holes: bore.map(h => h.groups[0]), why: `${bore.length} kleine Bohrung(en) ohne passenden Bohrer: mit Helix fräsen (Fräser Ø${fmt(bt.diameter)}).` });
    }
  }
  // kantig: Wände, Böden und Schrägen im Adaptiv auf Fertigmaß; gewölbt: dort nur Wände und ebene Böden exakt (der
  // Kugelfräser übernimmt die gewölbten Flächen)
  const roughPatch = A.curved ? { finish: true, finishSlopes: false } : { finish: true };
  if (handled > 0) Object.assign(roughPatch, { ignoreHoles: true, holeDia: Math.round((handled + 0.2) * 10) / 10 });
  steps.push({ type: 'adaptive', toolId: rough.id, patch: roughPatch,
    why: (A.curved ? `Schruppen mit dem größten passenden Schaftfräser Ø${fmt(rough.diameter)} (gleichmäßige Last), senkrechte Wände und ebene Böden gleich auf Fertigmaß schlichten.` : `Schruppen mit dem größten passenden Schaftfräser Ø${fmt(rough.diameter)} (gleichmäßige Last), Wände und Böden gleich auf Fertigmaß schlichten.`) + (handled ? ' Kleine Bohrungen auslassen (sie werden gebohrt).' : '') });
  if (rest) steps.push({ type: 'rest', toolId: rest.id, patch: { stockRadial: A.curved ? 0.15 : 0, stockAxial: 0 },
    why: A.curved ? `Ecken und enge Stellen mit Ø${fmt(rest.diameter)} nachräumen – fällt weg, wenn nichts übrig ist.` : `Ecken und enge Stellen mit Ø${fmt(rest.diameter)} auf Fertigmaß nachräumen – fällt weg, wenn nichts übrig ist.` });
  if (A.curved) {
    // Kugelfräser zum Schlichten: etwa ein Zehntel der Teilgröße (fein: kleiner), nicht größer als der Schruppfräser
    const want = Math.max(1, Math.min(6, L / (quality === 'fine' ? 15 : 10)));
    const fb = [...balls].sort((a, b) => Math.abs(a.diameter - want) - Math.abs(b.diameter - want))[0];
    const ft = fb || rest || rough;
    const k = quality === 'fast' ? 0.15 : quality === 'fine' ? 0.06 : 0.1;
    const s = Math.round(Math.max(0.03, ft.diameter * k) * 100) / 100;
    steps.push({ type: 'waterline', toolId: ft.id, patch: { shallowFill: true, minSlope: 30, stepdown: s, shallowStepover: s },
      why: fb ? `Gewölbte Flächen mit Kugelfräser Ø${fmt(ft.diameter)}: steile Bereiche als Wasserlinie, flache parallel, Abstand ${fmt(s)} mm.` : `Gewölbte Flächen mit Ø${fmt(ft.diameter)} (kein Kugelfräser vorhanden): steile Bereiche als Wasserlinie, flache parallel, Abstand ${fmt(s)} mm.` });
    if (!fb) notes.push('Für gewölbte Flächen ist ein Kugelfräser deutlich besser – unter „Werkzeuge“ anlegen.');
    if (quality === 'fine' && fb) {
      const small = [...balls].filter(t => t.diameter < fb.diameter * 0.7).sort((a, b) => b.diameter - a.diameter)[0];
      if (small) steps.push({ type: 'pencil', toolId: small.id, patch: { restOnly: true }, why: `Fein: Kehlen und Innenkanten mit Kugelfräser Ø${fmt(small.diameter)} nachfahren.` });
    }
  }
  for (const st of steps) {
    const t = tools.find(x => x.id === st.toolId);
    if (t !== rough && short(t) && !notes.some(n => n.includes(t.name))) notes.push(`${t.name}: Ausspannlänge ${fmt(reach(t))} mm, das Teil ist ${fmt(depth)} mm tief – in der Tiefe kann die Spannmutter anstoßen („Ergebnis prüfen“ zeigt es).`);
  }
  steps.push(...holeSteps);
  return { steps, notes, analysis: A, rough, rest };
}
