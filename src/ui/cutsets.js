// Schnittwert-Presets: z. B. „Holz“, „Aluminium“, „Stahl“. Jeder Fräser hat je Preset eigene Werte (Drehzahl, Vorschub,
// Eintauchen, Rampe) in t.cuts[presetId]. Fehlen sie, gilt der Vorschlag aus dem Werkstoff des Presets. Das Projekt wählt
// sein Preset (p.cutSet); neue Operationen und ein Preset-Wechsel übernehmen die Werte der Fräser.
// Gespeichert in der Programm-Ablage „schnittwerte“ (Liste) und mit der Fräser-Bibliothek (Werte je Fräser).
import { MATERIALS, suggestCutting } from '../core/tools.js';

export const CUTS = { sets: [] };
export const CUT_KEYS = ['rpm', 'feed', 'plunge', 'ramp'];
const DEFAULT_SETS = [['Holz', 'hartholz'], ['Aluminium', 'alu'], ['Stahl', 'stahl']];

export const cutSetOf = (id) => CUTS.sets.find(s => s.id === id) || null;
export const cutSetLabel = (s, tr = (x) => x) => `${CUTS.sets.indexOf(s) + 1}: ${tr(s.name)}`;
// „1: Holz (Hartholz)“ – Werkstoff nur, wenn der Name ihn nicht schon nennt (tr = Übersetzung)
export function cutSetText(s, tr = (x) => x) {
  const m = tr(MATERIALS[s.material]?.name || s.material), n = tr(s.name).trim().toLowerCase();
  return m.toLowerCase().startsWith(n) || n.includes(m.toLowerCase()) ? cutSetLabel(s, tr) : `${cutSetLabel(s, tr)} (${m})`;
}
export function newCutSetId() { return 'c' + Date.now().toString(36) + Math.floor(Math.random() * 1e4); }
export function storeCutSets() { try { window.fw?.storeSet('schnittwerte', { sets: CUTS.sets }); } catch { /* egal */ } }
const same = (t, c) => CUT_KEYS.every(k => +t[k] === +c[k]);

// Laden. Erster Start mit Presets: drei Standard-Presets; selbst eingestellte Fräserwerte (≠ Aluminium-Vorschlag, mit dem
// die Bibliothek angelegt wird) kommen in das Preset mit dem zuletzt benutzten Werkstoff. Rückgabe: Bibliothek geändert?
export async function loadCutSets(library, lastMaterial = 'alu') {
  let st = null;
  try { st = await window.fw?.storeGet('schnittwerte'); } catch { /* neu */ }
  if (st && Array.isArray(st.sets) && st.sets.length) { CUTS.sets = st.sets; return false; }
  CUTS.sets = DEFAULT_SETS.map(([name, material], i) => ({ id: 's' + (i + 1), name, material }));
  let into = CUTS.sets.find(s => s.material === lastMaterial);
  if (!into && MATERIALS[lastMaterial]) { into = { id: 's4', name: MATERIALS[lastMaterial].name, material: lastMaterial }; CUTS.sets.push(into); }
  into = into || CUTS.sets[1];
  let n = 0;
  for (const t of library) {
    if (t.cuts || t.type === 'laser' || !(+t.feed > 0)) continue;
    if (same(t, suggestCutting(t, 'alu'))) continue;
    t.cuts = { [into.id]: Object.fromEntries(CUT_KEYS.map(k => [k, +t[k]])) };
    n++;
  }
  storeCutSets();
  return n > 0;
}

// Werte eines Fräsers in einem Preset: gespeichert oder Vorschlag aus dem Werkstoff (Laser: seine eigenen Werte)
export function toolCut(t, setId) {
  const own = t?.cuts?.[setId];
  if (own) return Object.assign({ stored: true }, own);
  const s = cutSetOf(setId);
  if (!t || t.type === 'laser' || !s) return { stored: false, rpm: +t?.rpm || 0, feed: +t?.feed || 0, plunge: +t?.plunge || 0, ramp: +t?.ramp || 0 };
  const c = suggestCutting(t, s.material);
  return { stored: false, rpm: c.rpm, feed: c.feed, plunge: c.plunge, ramp: c.ramp };
}
// einen Wert eines Fräsers in einem Preset speichern (die übrigen Werte werden mit festgeschrieben)
export function setToolCut(t, setId, key, v) {
  const cur = toolCut(t, setId);
  if (!t.cuts) t.cuts = {};
  t.cuts[setId] = Object.assign(Object.fromEntries(CUT_KEYS.map(k => [k, cur[k]])), { [key]: v });
}
