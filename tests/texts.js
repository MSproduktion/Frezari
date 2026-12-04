// Texte und Zeichnungen vollständig: jede verwendete Erklärzeichnung existiert, jede Einstellung der Operationen hat
// eine Erklärung, und Bezeichnungen/Erklärungen sind ins Englische übersetzt.
import fs from 'node:fs';
import { OP_TABS } from '../src/ui/fields.js';
import { hasDiagram } from '../src/ui/diagrams.js';
import EN from '../src/ui/i18n-en.js';
import { GUIDE_STEPS, GUIDE_TEXT } from '../src/ui/guide-steps.js';
import { OP_TYPES } from '../src/core/ops.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FEHLER ') + m); if (!c) fails++; };
const src = ['src/ui/fields.js', 'src/ui/app.js', 'src/ui/dialogs.js', 'src/ui/blankdlg.js'].map(f => fs.readFileSync(f, 'utf8')).join('\n');
const imgs = [...new Set([...src.matchAll(/img: '([a-zA-Z]+)'/g)].map(m => m[1]))];
const missImg = imgs.filter(n => !hasDiagram(n));
ok(!missImg.length, `alle ${imgs.length} Erklärzeichnungen vorhanden${missImg.length ? ' – fehlen: ' + missImg.join(', ') : ''}`);
const fields = OP_TABS.flatMap(t => t.groups.flatMap(g => g.fields || []));
const noTip = fields.filter(f => !f.tip).map(f => f.key);
ok(!noTip.length, `alle ${fields.length} Einstellungen der Operationen erklärt${noTip.length ? ' – ohne: ' + noTip.join(', ') : ''}`);
const texts = new Set(fields.flatMap(f => [f.label, f.tip]).concat(OP_TABS.flatMap(t => [t.name, ...t.groups.map(g => g.name)])).filter(Boolean));
const noEn = [...texts].filter(t => EN[t] === undefined);
ok(!noEn.length, `alle ${texts.size} Bezeichnungen und Erklärungen übersetzt${noEn.length ? ' – fehlen: ' + noEn.slice(0, 8).join(' | ') : ''}`);
// Geführte Einstellung: jede Strategie hat Schritte, jeder Schritt zeigt auf eine echte Einstellung/Gruppe im
// richtigen Reiter, hat einen Text, und der Text ist übersetzt
const noSteps = Object.keys(OP_TYPES).filter(t => !GUIDE_STEPS[t]);
ok(!noSteps.length, `jede Strategie hat eine geführte Einstellung${noSteps.length ? ' – ohne: ' + noSteps.join(', ') : ''}`);
const bad = [];
for (const [type, steps] of Object.entries(GUIDE_STEPS)) for (const st of steps) {
  if (st === 'calc') continue;
  const [tab, key] = st.split(':'), t = OP_TABS.find(x => x.id === tab);
  const found = t && (key.startsWith('#') ? t.groups.some(g => g.name === key.slice(1)) : t.groups.some(g => (g.fields || []).some(f => f.key === key)));
  if (!found || !GUIDE_TEXT[key]) bad.push(`${type}:${st}`);
}
ok(!bad.length, `alle Schritte der geführten Einstellung zeigen auf echte Einstellungen${bad.length ? ' – falsch: ' + bad.join(', ') : ''}`);
const gNoEn = Object.values(GUIDE_TEXT).flat().filter(t => EN[t] === undefined);
ok(!gNoEn.length, `alle Texte der geführten Einstellung übersetzt${gNoEn.length ? ' – fehlen: ' + gNoEn.slice(0, 5).join(' | ') : ''}`);
process.exit(fails ? 1 : 0);
