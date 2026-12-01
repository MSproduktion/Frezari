// Erklärungen zur Werkzeugleiste: Mauszeiger 1 s über einem Symbol → Fenster mit Zeichnung, wofür die Bearbeitung ist
// und den wichtigsten Punkten. Haken „Erklärungen nicht mehr zeigen“ (SETTINGS.toolbarHelp), wieder einschalten unter
// Einstellungen → Allgemein. Texte deutsch und englisch direkt hier.
import { diagram, hasDiagram } from './diagrams.js';
import { SETTINGS, storeSettings } from './settings.js';

// Schlüssel = Symbolname (Knopf-ID ohne „tb-“): [Zeichnung, [Titel, Wofür, [Punkte]] deutsch, … englisch]
export const TB_HELP = {
  neu: ['tbFlow', ['Neues Projekt', 'Leeres Projekt anlegen.', ['Ein Projekt enthält Modell, Rohteil, Fräser-Auswahl und alle Bearbeitungen.', 'Danach: Modell importieren, Rohteil einstellen, Bearbeitung wählen.']],
    ['New project', 'Start an empty project.', ['A project holds the model, stock, tool choice and all operations.', 'Next: import a model, set up the stock, pick an operation.']]],
  oeffnen: ['tbFlow', ['Öffnen', 'Projekt (.fwk) oder 3D-Modell öffnen.', ['Projekt: alles wie gespeichert, berechnete Bahnen inklusive.', 'Modell (STEP, STL …): wie „Importieren“.']],
    ['Open', 'Open a project (.fwk) or a 3D model.', ['Project: everything as saved, including computed toolpaths.', 'Model (STEP, STL …): same as “Import”.']]],
  speichern: ['tbFlow', ['Speichern', 'Projekt als .fwk-Datei sichern (Strg+S).', ['Speichert Modell, Rohteil, Bearbeitungen und Ergebnisse.', 'Der G-Code wird extra unter „NC-Code“ erzeugt.']],
    ['Save', 'Save the project as .fwk file (Ctrl+S).', ['Stores model, stock, operations and results.', 'G-code is written separately via “NC code”.']]],
  import: ['tbImport', ['Importieren', '3D-Modell laden: STEP, STL, OBJ, IGES, DAE.', ['STEP ist am genauesten (echte Kreise und Flächen).', 'DAE (Collada) z. B. aus SketchUp: Zoll werden in mm umgerechnet.', 'Danach im Reiter „Rohteil“ drehen, auf den Tisch legen, Nullpunkt setzen.']],
    ['Import', 'Load a 3D model: STEP, STL, OBJ, IGES, DAE.', ['STEP is most accurate (true circles and faces).', 'DAE (Collada), e.g. from SketchUp: inches are converted to mm.', 'Then rotate it, place it on the bed and set the origin under “Stock”.']]],
  rohteil: ['tbStock', ['Rohteil einrichten', 'Modell, Rohteil, Nullpunkt, Werkstoff und Genauigkeit festlegen.', ['Rohteil = das Stück Material, aus dem gefräst wird – etwas größer als das Teil.', 'Nullpunkt so wählen, wie die Maschine angetastet wird.', 'Werkstoff bestimmt die vorgeschlagenen Schnittwerte.']],
    ['Stock setup', 'Set model, stock, origin, material and accuracy.', ['Stock = the block you cut from – a bit larger than the part.', 'Choose the origin the way you probe it on the machine.', 'The material sets the suggested cutting values.']]],
  werkzeug: ['tbTools', ['Werkzeuge', 'Fräser-Bibliothek: anlegen, bearbeiten, Schnittwerte.', ['Schaftfräser: Schruppen, ebene Böden, senkrechte Wände.', 'Kugelfräser: gekrümmte Flächen schlichten.', 'Schneidenlänge richtig eintragen – sie begrenzt die Zustelltiefe.']],
    ['Tools', 'Tool library: create, edit, cutting values.', ['Flat end mill: roughing, flat floors, vertical walls.', 'Ball end mill: finishing curved surfaces.', 'Enter the flute length correctly – it limits the depth of cut.']]],
  adaptiv: ['tbAdaptive', ['Adaptives Ausräumen', 'Schruppen: viel Material schnell und schonend entfernen.', ['Der Fräser greift überall gleich breit ein (Querzustellung ≈ 10 % vom Ø) und geht dafür tief (bis Schneidenlänge).', 'Kein Vollnut-Schnitt, darum hoher Vorschub und wenig Verschleiß.', 'Mit „Schlichten“ gleich danach auf Maß, auch mit kleinerem Fräser.']],
    ['Adaptive clearing', 'Roughing: remove lots of material quickly and gently.', ['Constant tool engagement (stepover ≈ 10 % of Ø), cutting deep (up to flute length).', 'No full-width slotting – high feed and little wear.', 'With “Finish” the part is brought to size right after, also with a smaller tool.']]],
  tasche: ['tbPocket', ['3D-Tasche', 'Klassisches Ausräumen mit Bahnen parallel zur Kontur.', ['Ebene für Ebene von innen nach außen.', 'Einfacher als Adaptiv, aber mehr Eingriff in den Ecken – kleinere Zustellung nehmen.', 'Gut für weiche Werkstoffe und einfache Taschen.']],
    ['3D pocket', 'Classic clearing with paths parallel to the contour.', ['Level by level, from the inside out.', 'Simpler than adaptive but heavier engagement in corners – use smaller cuts.', 'Good for soft materials and simple pockets.']]],
  rest: ['tbRest', ['Restmaterial', 'Nur nacharbeiten, was ein größerer Fräser stehen ließ.', ['Typisch: Innenecken und enge Stellen nach dem Schruppen mit großem Fräser.', 'Rechnet mit dem Material nach den Operationen davor.', 'Kleineren Fräser wählen als vorher.']],
    ['Rest machining', 'Only clean up what a larger tool left behind.', ['Typical: inside corners and narrow spots after roughing with a big tool.', 'Works from the stock left by the previous operations.', 'Pick a smaller tool than before.']]],
  planen: ['tbFace', ['Planen', 'Rohteiloberseite eben fräsen.', ['Meist der erste Schritt: Danach ist die Oberseite eben und auf bekannter Höhe.', 'Großer Schaftfräser, wenig Abtragtiefe (0,2–1 mm).']],
    ['Facing', 'Mill the stock top flat.', ['Usually the first step: the top is then flat and at a known height.', 'Large flat end mill, small depth (0.2–1 mm).']]],
  kontur: ['tbContour', ['Kontur', '2D-Profil: entlang der Außen- oder Innenkontur fräsen.', ['Zum Ausschneiden des Teils, mit Haltestegen, damit es nicht wegfliegt.', 'Mehrere Zustellungen in der Tiefe, letzte Bahn auf Maß.', 'Wandaufmaß negativ = Teil wird kleiner (Maß korrigieren).']],
    ['Contour', '2D profile: cut along the outer or inner contour.', ['To cut the part free, with tabs so it does not fly off.', 'Several depth passes, last pass to size.', 'Negative wall stock = part gets smaller (size correction).']]],
  fase: ['tbChamfer', ['Fase', 'Kanten brechen mit Fasen- oder V-Fräser.', ['Winkel und Tiefe einstellen; der Fräserwinkel wird übernommen.', 'Stoppt von selbst vor Wänden und Hindernissen.', 'Als letzter Schritt nach dem Schlichten.']],
    ['Chamfer', 'Break edges with a chamfer or V-bit.', ['Set angle and depth; the tool angle is taken over.', 'Stops by itself before walls and obstacles.', 'As the last step after finishing.']]],
  parallel: ['tbParallel', ['Parallel-Schlichten', 'Schlichten flacher bis mittelsteiler Flächen.', ['Bahnen in gleichem Abstand nebeneinander, der Kugelfräser folgt der Fläche.', 'Kleiner Bahnabstand = glattere Oberfläche, aber länger.', 'Für steile Wände besser „Wasserlinie“.']],
    ['Parallel finishing', 'Finish flat to moderately steep surfaces.', ['Evenly spaced passes side by side, the ball end mill follows the surface.', 'Smaller stepover = smoother surface, but longer.', 'For steep walls use “Waterline”.']]],
  wasserlinie: ['tbWaterline', ['Wasserlinie', 'Schlichten steiler Wände, Ebene für Ebene.', ['Der Fräser fährt auf festen Höhen rund um das Modell.', 'Ideal für steile Flächen; flache Bereiche mit „Parallel“ ergänzen.']],
    ['Waterline', 'Finish steep walls level by level.', ['The tool runs around the model at fixed heights.', 'Ideal for steep faces; add “Parallel” for flat areas.']]],
  ecken: ['tbPencil', ['Ecken (Pencil)', 'Eine Bahn genau entlang jeder Innenkante und Kehle.', ['Nach dem Schlichten mit dem Kugelfräser: holt das Material aus den Kehlen.', 'Wirkt dort, wo die Kehle enger ist als der Fräser.']],
    ['Corners (pencil)', 'One pass exactly along every inside edge and fillet.', ['After finishing with a ball end mill: removes material from the fillets.', 'Acts where the fillet is tighter than the tool.']]],
  gravur: ['tbEngrave', ['Gravieren', 'Text oder 2D-Zeichnung (DXF/SVG) eingravieren.', ['Auf der Linie, als V-Carve (Tiefe nach Breite) oder ausgeräumt.', 'V-Fräser für scharfe Schrift, kleiner Schaftfräser zum Ausräumen.']],
    ['Engrave', 'Engrave text or a 2D drawing (DXF/SVG).', ['On the line, as V-carve (depth by width) or cleared.', 'V-bit for crisp lettering, small flat end mill for clearing.']]],
  laser: ['tbLaser', ['Laser', 'Mit dem Carvera-Lasermodul brennen, schneiden oder füllen.', ['Leistung und Vorschub statt Drehzahl.', 'Schutzbrille tragen, Absaugung an.']],
    ['Laser', 'Burn, cut or fill with the Carvera laser module.', ['Power and feed instead of spindle speed.', 'Wear safety glasses, use extraction.']]],
  bohren: ['tbDrill', ['Bohren', 'Bohrungen mit dem Bohrer: einfach, Tieflochbohren, Spanbruch.', ['Bohrungen werden aus dem Modell erkannt.', 'Tiefe Bohrungen: Tieflochbohren (immer wieder herausfahren).', 'Größere Bohrungen besser mit Fräser (Kontur oder Helix).']],
    ['Drilling', 'Holes with a drill: simple, peck, chip break.', ['Holes are detected from the model.', 'Deep holes: peck drilling (retract repeatedly).', 'Larger holes are better milled (contour or helix).']]],
  helix: ['tbDrill', ['Helix', 'Bohrung fräsen: kleinerer Schaftfräser auf einer Schraubenlinie bis zur Tiefe, unten ein voller Kreis.', ['Jeder Durchmesser ohne passenden Bohrer.', 'Große Bohrungen: mehrere Schraubenlinien von innen nach außen.', 'Vorschub gilt an der Schneide – die Mitte fährt langsamer.']],
    ['Helix', 'Bore milling: smaller end mill on a helix down to depth, a full circle at the bottom.', ['Any diameter without a matching drill.', 'Large holes: several helices from the inside out.', 'Feed applies at the cutting edge – the centre moves slower.']]],
  gewinde: ['tbThread', ['Gewinde', 'Gewinde fräsen: innen oder außen, rechts oder links.', ['Gewindefräser fährt eine Spirale mit der Steigung.', 'Vorher die Bohrung auf Kernloch bohren oder fräsen.', 'Passt die Schraube nicht: „Gewinde-Korrektur“.']],
    ['Thread', 'Mill threads: inside or outside, right or left hand.', ['The thread mill runs a helix at the pitch.', 'Drill or mill the core hole first.', 'If the screw does not fit: “Thread correction”.']]],
  rotadapt: ['tbRotAdapt', ['Adaptiv 4-Achs', '4-Achs-Schruppen: je Schicht abgewickelt adaptiv ausräumen.', ['Für jedes Drehteil, gleich viel Eingriff wie beim 3-Achs-Adaptiv.', 'Zum Schluss ein Lauf am Modell; danach Umfang oder Flanken schlichten.']],
    ['Adaptive 4-axis', '4-axis roughing: unwrapped adaptive clearing per layer.', ['For any turned part, same engagement as 3-axis adaptive.', 'A final pass along the model; then finish with wrap or flanks.']]],
  rot3p1: ['tbRot3p1', ['Schruppen 3+1', 'Je Seite steht die Drehachse still, von oben ausräumen.', ['Schnell für kantige Teile.', 'Die A-Achse dreht nur zwischen den Seiten.']],
    ['Roughing 3+1', 'The rotary axis stays still per side, clearing from the top.', ['Fast for prismatic parts.', 'The A axis only turns between sides.']]],
  umfang: ['tbRotWrap', ['Umfang', 'Spirale um das Teil: X, Z und A gleichzeitig.', ['Vorschlichten mit Schaftfräser oder Schlichten mit Kugelfräser.', 'Ganzes Teil oder nur die Nabe.']],
    ['Wrap', 'Helix around the part: X, Z and A together.', ['Semi-finish with a flat or finish with a ball end mill.', 'Whole part or the hub only.']]],
  flanken: ['tbRotFlank', ['Flanken', 'Schaufeln, Stege und Tragflächen ringsum schlichten.', ['Kugelfräser, die Drehachse folgt der Fläche (Impeller, Propeller).', 'Vorher schruppen – oder „Ausgangszustand: schon geschruppt“ wählen.']],
    ['Flanks', 'Finish blades, webs and airfoils all around.', ['Ball end mill, the rotary axis follows the surface (impellers, propellers).', 'Rough first – or choose “Start state: already roughed”.']]],
  rotgewinde: ['tbRotThread', ['Gewinde 4-Achs', 'Außengewinde auf der Drehachse fräsen.', ['Das Teil dreht sich, der Fräser läuft je Umdrehung um die Steigung mit.', 'V-Fräser 60° für metrische Gewinde – andere Profile und Fräser sind einstellbar.']],
    ['Thread 4-axis', 'Mill an external thread on the rotary axis.', ['The part rotates, the cutter advances one pitch per revolution.', '60° V-bit for metric threads – other profiles and cutters can be set.']]],
  rotbohren: ['tbRotDrill', ['Bohren 4-Achs', 'Bohrungen quer zur Drehachse bohren.', ['Die Achse dreht jede Bohrung nach oben, dann bohrt Frezari wie in der 3-Achs-Einrichtung.', 'Bohrungen anklicken, im Modell suchen lassen oder von Hand eintragen.', 'Durchgangsbohrungen auf Wunsch von beiden Seiten.']],
    ['Drill 4-axis', 'Drill holes across the rotary axis.', ['The axis turns each hole upwards, then Frezari drills as in the 3-axis setup.', 'Click holes, let Frezari find them in the model or enter them by hand.', 'Through holes optionally from both sides.']]],
  rothelix: ['tbRotDrill', ['Helix 4-Achs', 'Bohrungen quer zur Drehachse mit dem Fräser auf einer Schraubenlinie fräsen.', ['Die Achse dreht jede Bohrung nach oben.', 'Jeder Durchmesser ohne passenden Bohrer, mit Schlichtrunde.']],
    ['Helix 4-axis', 'Mill holes across the rotary axis on a helix with an end mill.', ['The axis turns each hole upwards.', 'Any diameter without a matching drill, with a finishing pass.']]],
  abstechen: ['tbRotPart', ['Abstechen', 'Zuletzt das Teil links vom Rohteil trennen.', ['Einstich, während das Teil sich dreht.', 'Reststeg lassen, wenn das Teil nicht herunterfallen soll.']],
    ['Part-off', 'Finally separate the part on the left of the stock.', ['Grooving while the part rotates.', 'Leave a web if the part must not drop.']]],
  sim: ['tbSim', ['Simulation', 'Materialabtrag aller Bearbeitungen ansehen.', ['Start/Pause mit der Leertaste, Tempo einstellbar.', 'Zeigt, wie das Teil nach jedem Schritt aussieht.']],
    ['Simulation', 'Watch the material removal of all operations.', ['Start/pause with the space bar, adjustable speed.', 'Shows the part after each step.']]],
  pruefen: ['tbVerify', ['Prüfen', 'Ergebnis genau prüfen, bevor es an die Maschine geht.', ['Findet Kollisionen von Halter und Schaft, Eilgang im Material, Verletzung des Teils.', 'Zeigt, wo Restmaterial bleibt.']],
    ['Verify', 'Check the result precisely before going to the machine.', ['Finds holder/shank collisions, rapids in material, gouges.', 'Shows where material is left.']]],
  nc: ['tbNc', ['NC-Code', 'G-Code für die Maschine erzeugen.', ['Postprozessor wählen (Carvera Air u. a.).', 'Vorher „Prüfen“ – an der Maschine zuerst mit Abstand oder langsam testen.']],
    ['NC code', 'Generate G-code for the machine.', ['Choose the post processor (Carvera Air etc.).', 'Run “Verify” first – try it on the machine with clearance or slowly.']]],
  rohling: ['tbBlank', ['Rohling fräsen', 'Einfache Teile ohne 3D-Modell: Rechteck, Vieleck, Zylinder, Abschneiden.', ['Maße eingeben, G-Code mit wenigen Klicks.', 'Gut, um Rohteile auf Maß vorzubereiten.']],
    ['Mill a blank', 'Simple parts without a 3D model: rectangle, polygon, cylinder, cut-off.', ['Enter the sizes, G-code in a few clicks.', 'Good to prepare stock to size.']]],
  messen: ['tbMeasure', ['Messen', 'Abstände, Kanten und Bohrungen am Modell messen (Taste M).', ['Punkte anklicken, Ergebnis in X, Y, Z.']],
    ['Measure', 'Measure distances, edges and holes on the model (key M).', ['Click points, result in X, Y, Z.']]],
};

let pop = null, timer = null, hideTimer = null, anchor = null;
const en = () => SETTINGS.lang === 'en';
const T = {
  off: () => (en() ? 'Don’t show these explanations' : 'Erklärungen nicht mehr zeigen'),
  hint: () => (en() ? 'Turn back on: Settings → General' : 'Wieder einschalten: Einstellungen → Allgemein'),
};

function hide() { clearTimeout(timer); clearTimeout(hideTimer); if (pop) pop.style.display = 'none'; anchor = null; }
function show(btn, key) {
  const e = TB_HELP[key]; if (!e) return;
  const [img, de, enT] = e, [title, use, pts] = en() ? enT : de;
  if (!pop) {
    pop = document.createElement('div'); pop.id = 'tbpop';
    pop.addEventListener('mouseenter', () => clearTimeout(hideTimer));
    pop.addEventListener('mouseleave', () => { hideTimer = setTimeout(hide, 400); });
    document.body.append(pop);
  }
  pop.innerHTML = `${hasDiagram(img) ? `<div class="tp-img">${diagram(img)}</div>` : ''}<div class="tp-t"></div><div class="tp-u"></div><ul></ul>`
    + `<label class="tp-off"><input type="checkbox"> <span></span></label><div class="tp-h"></div>`;
  pop.querySelector('.tp-t').textContent = title; pop.querySelector('.tp-u').textContent = use;
  const ul = pop.querySelector('ul'); for (const p of pts) { const li = document.createElement('li'); li.textContent = p; ul.append(li); }
  pop.querySelector('.tp-off span').textContent = T.off(); pop.querySelector('.tp-h').textContent = T.hint();
  pop.querySelector('.tp-off input').onchange = (ev) => { if (ev.target.checked) { SETTINGS.toolbarHelp = false; storeSettings(); hide(); } };
  anchor = btn;
  pop.style.display = 'block';
  const r = btn.getBoundingClientRect(), w = pop.offsetWidth;
  pop.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
  pop.style.top = ((btn.closest('#toolbar') || btn).getBoundingClientRect().bottom + 6) + 'px';   // unter der Leiste
}

// an alle Knöpfe der Werkzeugleiste hängen (ID „tb-<Symbol>“). Solange Erklärungen an sind, ersetzt das Fenster den
// einfachen Hinweis (title), damit nicht beides erscheint.
export function attachToolbarHelp(tb) {
  for (const btn of tb.querySelectorAll('button[id^="tb-"]')) {
    const key = btn.id.slice(3).replace('settings', 'zahnrad'); if (!TB_HELP[key]) continue;
    btn.addEventListener('mouseenter', () => {
      if (SETTINGS.toolbarHelp === false) return;
      if (btn.title) { btn.dataset.tip = btn.title; btn.title = ''; }
      clearTimeout(hideTimer); clearTimeout(timer);
      // schon ein Fenster offen (anderes Symbol): gleich wechseln, sonst nach 1 s
      timer = setTimeout(() => show(btn, key), pop?.style.display === 'block' ? 0 : 1000);
    });
    btn.addEventListener('mouseleave', () => {
      clearTimeout(timer);
      if (btn.dataset.tip) { btn.title = btn.dataset.tip; delete btn.dataset.tip; }
      if (anchor === btn) hideTimer = setTimeout(hide, 400);
    });
    btn.addEventListener('mousedown', hide);
  }
}
export const hideToolbarHelp = hide;
