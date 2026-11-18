// „Automatisch planen“: Vorschlag aus Modell, Rohteil, Bohrungen und Fräserbibliothek (src/core/autoplan.js) zeigen,
// auf Wunsch anlegen und rechnen; Schritte ohne Arbeit (z. B. Rest, wenn nichts übrig ist) fallen danach weg.
import { S, h, toast, status, getTool, modelBox, stockBox, modelHoles, computeAll, addOp, removeOps, opStatus, fmtTime } from './app.js';
import { modal } from './dialogs.js';
import { autoPlan } from '../core/autoplan.js';
import { OP_TYPES } from '../core/ops.js';
import { tr } from './i18n.js';

let quality = 'normal', withHoles = true, withFacing = true;

function planNow() {
  const p = S.project, mb = modelBox(), st = stockBox();
  const pos = p.model?.pos;
  if (!pos || !mb || !st) return null;
  return autoPlan({ pos, modelBox: mb, stock: st, holes: modelHoles(), tools: S.library, quality, withHoles, withFacing });
}

export function openAutoPlan() {
  if (!S.project.model) { toast('Bitte zuerst ein Modell importieren.', 'warn'); return; }
  const list = h('div', { class: 'aplist', id: 'ap-list' });
  const render = () => {
    const r = planNow();
    list.innerHTML = '';
    if (!r) { list.append(h('div', { class: 'note' }, 'Kein Modell oder Rohteil.')); return; }
    r.steps.forEach((s, i) => {
      const t = getTool(s.toolId);
      list.append(h('div', { class: 'apstep' },
        h('div', { class: 'apname' }, `${i + 1}. ${tr(OP_TYPES[s.type].name)}`, h('span', { class: 'aptool' }, t ? `T${t.number}  ${t.name}` : '')),
        h('div', { class: 'apwhy' }, s.why)));
    });
    for (const n of r.notes) list.append(h('div', { class: 'note warn' }, n));
    go.disabled = !r.steps.length;
  };
  const seg = (opts, get, set) => h('div', { class: 'seg' }, ...opts.map(([v, l]) => h('button', { class: get() === v ? 'on' : '', onclick: (e) => { set(v); [...e.target.parentNode.children].forEach(b => b.classList.toggle('on', b === e.target)); render(); } }, l)));
  const chk = (label, get, set) => h('label', { class: 'apchk' }, h('input', { type: 'checkbox', checked: get(), onchange: (e) => { set(e.target.checked); render(); } }), ' ', label);
  const go = h('button', { class: 'btn primary', id: 'ap-go', onclick: () => { close(); apply(planNow()); } }, 'Anlegen und rechnen');
  const body = h('div', { class: 'mb', style: 'display:block;padding:12px 18px;max-height:70vh;overflow-y:auto' },
    h('div', { class: 'note' }, 'Frezari schlägt eine bewährte Folge vor: Schruppen mit dem größten passenden Fräser, Rest in den Ecken, Schlichten passend zur Form, Bohrungen. Werte und Fräser lassen sich danach in jeder Operation ändern.'),
    h('div', { class: 'aprow' }, h('span', {}, 'Oberfläche'), seg([['fast', 'Schnell'], ['normal', 'Normal'], ['fine', 'Fein']], () => quality, (v) => { quality = v; })),
    h('div', { class: 'aprow' }, chk('Bohrungen bohren / mit Helix fräsen', () => withHoles, (v) => { withHoles = v; }), chk('Oberseite planen, wenn sinnvoll', () => withFacing, (v) => { withFacing = v; })),
    list,
    S.project.ops.length ? h('div', { class: 'note' }, 'Vorhandene Operationen bleiben; die neuen kommen dahinter.') : null);
  const close = modal('Automatisch planen', body, h('div', { class: 'mf' }, h('button', { class: 'btn', onclick: () => close() }, 'Abbrechen'), go), { width: 640 });
  render();
}

function apply(r) {
  if (!r || !r.steps.length) return;
  const made = [];
  for (const s of r.steps) {
    const op = addOp(s.type, { tool: getTool(s.toolId), patch: s.patch, holes: s.holes, quiet: true });
    if (op) made.push(op);
  }
  if (!made.length) return;
  status(`Automatisch geplant: ${made.length} Operationen – wird gerechnet …`);
  computeAll();
  // nach dem Rechnen: Schritte ohne Arbeit entfernen (die folgenden werden dann neu gerechnet), Zusammenfassung
  const empty = [];
  let rounds = 0;
  const timer = setInterval(() => {
    if (S.computing || S.queue.length) return;
    const alive = made.filter(o => S.project.ops.includes(o));
    const none = alive.filter(o => { const r2 = S.results.get(o.id); return opStatus(o) === 'fertig' && r2 && !(r2.stats?.length?.cut > 1); });
    if (none.length) { empty.push(...none); removeOps(none); }
    const kept = alive.filter(o => !none.includes(o));
    if (kept.some(o => opStatus(o) !== 'fertig') && rounds++ < 2) { computeAll(); return; }
    clearInterval(timer);
    const tMin = kept.reduce((a, o) => a + (S.results.get(o.id)?.stats?.timeMin || 0), 0);
    const failed = kept.filter(o => opStatus(o) !== 'fertig').length;
    toast(`Automatisch geplant: ${kept.length} Operationen, zusammen ${fmtTime(tMin)}.` + (empty.length ? ` ${empty.length} ohne Arbeit entfernt (${empty.map(o => tr(o.name)).join(', ')}).` : '') + (failed ? ` ${failed} mit Fehler – bitte ansehen.` : ''), failed ? 'warn' : 'ok', 9000);
  }, 400);
}
