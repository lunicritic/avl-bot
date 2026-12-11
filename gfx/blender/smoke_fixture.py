"""Synthetic textured R6 fixture, never used as a substitute for a player's avatar."""
import json
import sys
from pathlib import Path

import bpy

root = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
root.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
image = bpy.data.images.new("Fixture_Checker", width=8, height=8)
image.pixels = [component for y in range(8) for x in range(8)
                for component in ((0.9, 0.7, 0.2, 1) if (x + y) % 2 else (0.15, 0.2, 0.4, 1))]
image.filepath_raw = str(root / "fixture.png")
image.file_format = "PNG"
image.save()
mat = bpy.data.materials.new("Fixture_Material")
mat.use_nodes = True
node = mat.node_tree.nodes.new("ShaderNodeTexImage")
node.image = image
mat.node_tree.links.new(node.outputs["Color"], mat.node_tree.nodes.get("Principled BSDF").inputs["Base Color"])
parts = [
    ("Head", (0, 0, 2.6), (0.7, 0.7, 0.7)),
    ("Torso", (0, 0, 1.75), (1, 0.5, 1)),
    ("Left Arm", (0.8, 0, 1.75), (0.5, 0.5, 1)),
    ("Right Arm", (-0.8, 0, 1.75), (0.5, 0.5, 1)),
    ("Left Leg", (0.3, 0, 0.65), (0.5, 0.5, 1.2)),
    ("Right Leg", (-0.3, 0, 0.65), (0.5, 0.5, 1.2)),
    ("AVL__Head__Accessory1", (0, 0, 3.05), (0.9, 0.8, 0.15)),
]
for name, position, dimensions in parts:
    bpy.ops.mesh.primitive_cube_add(size=1, location=position)
    obj = bpy.context.object
    obj.name, obj.dimensions = name, dimensions
    obj.data.materials.append(mat)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=str(root / "fixture.blend"))
# Exercise the actual OBJ import/material path as well as the .blend path.
bpy.ops.wm.obj_export(filepath=str(root / "fixture.obj"), forward_axis="NEGATIVE_Z", up_axis="Y", export_materials=True)
(root / "fixture.json").write_text(json.dumps({"source": str(root / "fixture.obj")}), encoding="utf-8")
