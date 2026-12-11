"""Verify pose deformation and accessory attachments in two saved smoke scenes."""
import sys
from pathlib import Path

import bpy
from mathutils import Vector


def inspect(file):
    bpy.ops.wm.open_mainfile(filepath=file, use_scripts=False)
    rigs = [obj for obj in bpy.context.scene.objects if obj.get("avl_rig")]
    assert len(rigs) == 2
    assert all(image.packed_file for image in bpy.data.images if image.source == "FILE")
    root = bpy.data.objects["subject_a"]
    objects = list(root.children_recursive)
    rig = next(obj for obj in objects if obj.get("avl_rig"))
    hat = next(obj for obj in objects if obj.type == "MESH" and "Accessory1" in obj.name)
    modifier = next(mod for mod in hat.modifiers if mod.type == "ARMATURE")
    assert modifier.object == rig
    assert "head" in hat.vertex_groups
    bpy.context.view_layer.update()
    evaluated = hat.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = evaluated.to_mesh()
    centre = sum((evaluated.matrix_world @ vertex.co for vertex in mesh.vertices), Vector()) / len(mesh.vertices)
    evaluated.to_mesh_clear()
    return centre


args = sys.argv[sys.argv.index("--") + 1:]
before, after = inspect(args[0]), inspect(args[1])
assert (before - after).length > 0.01, "Head pose must move the attached accessory's evaluated mesh"
Path(args[2]).write_text("verified", encoding="utf-8")
