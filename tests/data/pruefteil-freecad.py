# Eigenes Prüfteil: Platte 80 x 50 x 15 mm, Tasche 40 x 24 x 6 mm (Ecken R4), 4 Bohrungen Ø6 durch, Fase 1 mm oben
import FreeCAD, Part, Mesh, os
try:
    import importDAE
except ImportError:
    from importers import importDAE
out = os.path.dirname(os.path.abspath(__file__))   # Aufruf: freecad freecadcmd tests/data/pruefteil-freecad.py
doc = FreeCAD.newDocument("Pruefteil")
plate = Part.makeBox(80, 50, 15)
top = [e for e in plate.Edges if abs(e.BoundBox.ZMin - 15) < 1e-6 and abs(e.BoundBox.ZMax - 15) < 1e-6]
plate = plate.makeChamfer(1.0, top)
pocket = Part.makeBox(40, 24, 6, FreeCAD.Vector(20, 13, 9))
pocket = pocket.makeFillet(4, [e for e in pocket.Edges if abs(e.BoundBox.ZMax - e.BoundBox.ZMin - 6) < 1e-6])
s = plate.cut(pocket)
for x, y in [(8, 8), (72, 8), (8, 42), (72, 42)]:
    s = s.cut(Part.makeCylinder(3, 20, FreeCAD.Vector(x, y, -1)))
obj = doc.addObject("Part::Feature", "Pruefteil"); obj.Shape = s
doc.recompute()
m = doc.addObject("Mesh::Feature", "Netz"); m.Mesh = Mesh.Mesh(s.tessellate(0.02))
Mesh.export([m], os.path.join(out, "pruefteil.stl"))
importDAE.export([obj], os.path.join(out, "pruefteil-freecad.dae"))
print("VOL", s.Volume, "BB", s.BoundBox, "TRIS", m.Mesh.CountFacets)
