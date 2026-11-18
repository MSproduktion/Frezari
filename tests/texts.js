// Texte und Zeichnungen vollständig: jede verwendete Erklärzeichnung existiert, jede Einstellung der Operationen hat
// eine Erklärung, und Bezeichnungen/Erklärungen sind ins Englische übersetzt.
import fs from 'node:fs';
import { OP_TABS } from '../src/ui/fields.js';
import { hasDiagram } from '../src/ui/diagrams.js';
import EN from '../src/ui/i18n-en.js';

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
process.exit(fails ? 1 : 0);
