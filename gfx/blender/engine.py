"""Headless GFX engine. JSON boundary; no model-generated Python is evaluated."""
import json
import math
import os
import re
import sys
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from thumbnail_rig import resolve_thumbnail_rig


PARTS = {
    "head": "head", "torso": "torso", "uppertorso": "torso", "lowertorso": "hips",
    "leftarm": "upper_arm.L", "rightarm": "upper_arm.R",
    "leftupperarm": "upper_arm.L", "rightupperarm": "upper_arm.R",
    "leftlowerarm": "forearm.L", "rightlowerarm": "forearm.R",
    "lefthand": "hand.L", "righthand": "hand.R",
    "leftleg": "thigh.L", "rightleg": "thigh.R",
    "leftupperleg": "thigh.L", "rightupperleg": "thigh.R",
    "leftlowerleg": "shin.L", "rightlowerleg": "shin.R",
    "leftfoot": "foot.L", "rightfoot": "foot.R",
}
REQUIRED = {"head", "torso", "upper_arm.L", "upper_arm.R", "thigh.L", "thigh.R"}
PARENTS = {"hips": "root", "torso": "hips", "head": "torso"}
for side in ("L", "R"):
    PARENTS.update({f"upper_arm.{side}": "torso", f"forearm.{side}": f"upper_arm.{side}",
                    f"hand.{side}": f"forearm.{side}", f"thigh.{side}": "hips",
                    f"shin.{side}": f"thigh.{side}", f"foot.{side}": f"shin.{side}"})


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def rgba(hex_colour):
    # Specs use sRGB; Blender node/light values use linear RGB.
    rgb = [int(hex_colour[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in rgb) + (1,)


def material(name, colour, texture=None):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = rgba(colour)
    shader.inputs["Roughness"].default_value = 0.55
    if texture:
        image = bpy.data.images.load(str(Path(texture).resolve()), check_existing=True)
        node = mat.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = image
        mat.node_tree.links.new(node.outputs["Color"], shader.inputs["Base Color"])
        mat.node_tree.links.new(node.outputs["Alpha"], shader.inputs["Alpha"])
    return mat


def bounds(objects):
    corners = [obj.matrix_world @ Vector(corner) for obj in objects for corner in obj.bound_box if obj.type == "MESH"]
    if not corners:
        raise ValueError("Subject contains no mesh geometry.")
    return Vector([min(v[i] for v in corners) for i in range(3)]), Vector([max(v[i] for v in corners) for i in range(3)])


def canonical(name):
    return PARTS.get(re.sub(r"[\s_.-]", "", name).lower())


def import_source(source, roblox_thumbnail=False):
    source = str(Path(source).resolve())
    suffix = Path(source).suffix.lower()
    if suffix == ".blend":
        with bpy.data.libraries.load(source, link=False) as (available, requested):
            requested.objects = available.objects
        for obj in requested.objects:
            if obj:
                bpy.context.scene.collection.objects.link(obj)
    elif suffix in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=source)
    elif suffix == ".fbx":
        bpy.ops.import_scene.fbx(filepath=source)
    elif suffix == ".obj":
        bpy.ops.wm.obj_import(filepath=source, forward_axis="Z" if roblox_thumbnail else "NEGATIVE_Z", up_axis="Y", use_split_objects=True, use_split_groups=True)
    else:
        raise ValueError("Subject source must be .blend, .glb, .gltf, .fbx or .obj.")
    return [obj for obj in bpy.context.scene.objects if obj.type in ("MESH", "ARMATURE", "EMPTY")]


def rig_parts(objects, rig_map):
    """Rigid part rig only. Unknown/merged body meshes must never become a fake rig."""
    meshes = [obj for obj in objects if obj.type == "MESH"]
    assignments = rig_map.get("object_bones", {})
    groups = {}
    unknown = []
    for obj in meshes:
        control = assignments.get(obj.name) or canonical(obj.name)
        # The Studio fallback names accessories with their welded body part.
        if not control and obj.name.startswith("AVL__"):
            control = canonical(obj.name.split("__")[1])
        if control:
            if control not in set(PARTS.values()):
                raise ValueError(f"Unknown standard control {control} for {obj.name}.")
            groups.setdefault(control, []).append(obj)
        else:
            unknown.append(obj.name)
    missing = REQUIRED - groups.keys()
    if missing or unknown:
        raise ValueError(f"Cannot safely rig OBJ. Missing body parts: {sorted(missing)}; unmapped meshes: {unknown}. "
                         "Provide rig_map.object_bones with exact imported object names, or use a skinned GLB/FBX/BLEND export.")
    # Estimate pivots from body bounds only; explicit pivot overrides support unusual proportions.
    armature = bpy.data.armatures.new("AVL_Rig")
    rig = bpy.data.objects.new("AVL_Rig", armature)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    root = armature.edit_bones.new("root")
    root.head, root.tail = (0, 0, 0), (0, 0, 0.3)
    for name, group in groups.items():
        body = [obj for obj in group if canonical(obj.name) == name or re.fullmatch(r"Player\d+", obj.name)] or group
        low, high = bounds(body)
        mid = (low + high) / 2
        bone = armature.edit_bones.new(name)
        pivot = rig_map.get("pivots", {}).get(name)
        if pivot:
            bone.head, bone.tail = pivot["head"], pivot["tail"]
        elif name in ("head", "torso", "hips"):
            bone.head = (mid.x, mid.y, low.z)
            bone.tail = (mid.x, mid.y, high.z)
        else:
            bone.head = (mid.x, mid.y, high.z)
            bone.tail = (mid.x, mid.y, low.z)
        if (bone.tail - bone.head).length < 0.001:
            raise ValueError(f"Degenerate body part/pivot: {name}")
    for name in groups:
        parent = PARENTS.get(name, "root")
        if parent == "hips" and "hips" not in groups:
            parent = "root" if name == "torso" else "torso"
        armature.edit_bones[name].parent = armature.edit_bones.get(parent) or root
    bpy.ops.object.mode_set(mode="OBJECT")
    for name, group in groups.items():
        for obj in group:
            matrix = obj.matrix_world.copy()
            obj.parent = rig
            obj.matrix_world = matrix
            vertex_group = obj.vertex_groups.new(name=name)
            vertex_group.add(list(range(len(obj.data.vertices))), 1.0, "REPLACE")
            modifier = obj.modifiers.new("AVL_pose", "ARMATURE")
            modifier.object = rig
    return rig


def prepare_subject(request):
    reset()
    objects = import_source(request["source"], request.get("source_kind") == "roblox_3d")
    if not objects:
        raise ValueError("Empty subject source.")
    rigs = [obj for obj in objects if obj.type == "ARMATURE"]
    for obj in objects:
        # Source animation actions must not override the directing model's pose.
        obj.animation_data_clear()
        if "avl_subject" in obj:
            del obj["avl_subject"]
    warnings = []
    if len(rigs) > 1:
        raise ValueError("A subject source must contain exactly one armature.")
    if rigs:
        rig = rigs[0]
        aliases = request.get("rig_map", {}).get("control_bones", {})
        for bone in rig.data.bones:
            target = aliases.get(bone.name) or canonical(bone.name)
            if target and target != bone.name:
                if target in rig.data.bones:
                    raise ValueError(f"Duplicate control mapping: {target}")
                bone.name = target
        missing = REQUIRED - set(rig.data.bones.keys())
        if missing:
            raise ValueError(f"Map native rig bones to standard controls using rig_map.control_bones: {sorted(missing)}")
        for obj in objects:
            if obj.type != "MESH":
                continue
            bone_groups = {group.index for group in obj.vertex_groups if group.name in rig.data.bones}
            skinned = any(mod.type == "ARMATURE" and mod.object == rig for mod in obj.modifiers) and any(
                group.group in bone_groups and group.weight > 0 for vertex in obj.data.vertices for group in vertex.groups)
            parent = obj
            attached = False
            while parent.parent:
                if parent.parent == rig and parent.parent_type == "BONE":
                    attached = True
                parent = parent.parent
            if not skinned and not attached:
                raise ValueError(f"Mesh {obj.name} has no skin weights or bone attachment; refusing an unposeable accessory.")
        fidelity = "source_skinning_preserved"
    else:
        rig_map = request.get("rig_map", {})
        anonymous = [obj.name for obj in objects if re.fullmatch(r"Player\d+", obj.name)]
        explicit = rig_map.get("object_bones", {})
        explicit_body = any(name in explicit for name in anonymous)
        if explicit_body and not all(name in explicit for name in anonymous):
            raise ValueError("Explicit anonymous body mapping must include every Player mesh.")
        if request.get("source_kind") == "roblox_3d" and anonymous and not explicit_body:
            geometry = []
            for obj in objects:
                if obj.type == "MESH":
                    low, high = bounds([obj])
                    geometry.append({"name": obj.name, "centre": list((low + high) / 2), "size": list(high - low)})
            inferred = resolve_thumbnail_rig(geometry, request.get("avatar", {}))
            for obj in objects:
                if obj.name in inferred["body_names"]:
                    original = obj.name
                    obj.name = inferred["body_names"][original]
                    obj["avl_source_name"] = original
            rig_map = {**rig_map, "object_bones": {**inferred["object_bones"], **rig_map.get("object_bones", {})}}
            warnings.append("Anonymous R15 body parts mapped by validated standing geometry; head/neck accessories mapped only when catalog counts and spatial regions agree. Inspect the preview before final approval.")
        rig = rig_parts(objects, rig_map)
        objects.append(rig)
        fidelity = "rigid_parts"
        warnings.append("Rigid-part rig with bounds-derived pivots unless overridden. Inspect shoulder/hip bends; merged layered clothing and facial animation require a skinned source.")
    root = bpy.data.objects.new("AVL_Subject", None)
    bpy.context.scene.collection.objects.link(root)
    for obj in objects:
        if obj.parent is None:
            matrix = obj.matrix_world.copy()
            obj.parent = root
            obj.matrix_world = matrix
    bpy.context.view_layer.update()
    low, high = bounds(objects)
    if high.z - low.z < 0.01:
        raise ValueError("Invalid subject height.")
    scale = 3 / (high.z - low.z)
    root.scale = (scale,) * 3
    root.location = (-((low.x + high.x) / 2) * scale, -((low.y + high.y) / 2) * scale, -low.z * scale)
    rig.name = "AVL_Rig"
    root["avl_subject"] = True
    rig["avl_rig"] = True
    for obj in list(bpy.context.scene.objects):
        if obj not in objects and obj != root:
            bpy.data.objects.remove(obj, do_unlink=True)
    for image in bpy.data.images:
        if image.source == "FILE" and not image.packed_file:
            if not Path(bpy.path.abspath(image.filepath)).is_file():
                raise ValueError(f"Missing subject texture: {image.name}")
            image.pack()
    bpy.ops.wm.save_as_mainfile(filepath=request["output"])
    return {"blend_path": request["output"], "controls": list(rig.pose.bones.keys()), "fidelity": fidelity, "warnings": warnings}


def set_subject_transform(root, transform):
    if "position" in transform:
        root.location = transform["position"]
    if "rotation" in transform:
        root.rotation_euler = [math.radians(v) for v in transform["rotation"]]
    if "scale" in transform:
        root.scale = (transform["scale"],) * 3


def apply_pose(rig, pose):
    spec = {"preset": pose} if isinstance(pose, str) else pose
    presets = {
        "neutral": {},
        "hero": {"upper_arm.L": [0, 0, -12], "upper_arm.R": [0, 0, 12], "head": [0, 0, -7]},
        "challenge": {"upper_arm.L": [-25, 0, -18], "upper_arm.R": [15, 0, 15], "head": [0, 0, 9]},
    }
    rotations = {**presets[spec.get("preset", "neutral")], **spec.get("bones", {})}
    for bone in rig.pose.bones:
        bone.rotation_mode = "XYZ"
        bone.rotation_euler = (0, 0, 0)
        bone.location = (0, 0, 0)
        bone.scale = (1, 1, 1)
    for name, angles in rotations.items():
        if name not in rig.pose.bones:
            raise ValueError(f"Pose requests unavailable control {name}.")
        rig.pose.bones[name].rotation_euler = [math.radians(v) for v in angles]


def import_gfx_subject(subject, index, count):
    with bpy.data.libraries.load(subject["blend_path"], link=False) as (available, requested):
        requested.objects = available.objects
    objects = [obj for obj in requested.objects if obj]
    for obj in objects:
        bpy.context.scene.collection.objects.link(obj)
    roots = [obj for obj in objects if obj.get("avl_subject")]
    rigs = [obj for obj in objects if obj.get("avl_rig")]
    if len(roots) != 1 or len(rigs) != 1:
        raise ValueError("Prepared subject is missing its standardized root/rig.")
    placement = bpy.data.objects.new(f"subject_{subject['id']}", None)
    bpy.context.scene.collection.objects.link(placement)
    roots[0].parent = placement
    side = subject.get("side", "centre" if count == 1 else ("left" if index % 2 == 0 else "right"))
    set_subject_transform(placement, {"position": [{"left": -1.05, "right": 1.05, "centre": 0}[side], 0, 0],
                                      "rotation": [0, 0, {"left": -8, "right": 8, "centre": 0}[side]]})
    set_subject_transform(placement, subject.get("transform", {}))
    apply_pose(rigs[0], subject.get("pose", "neutral"))
    return placement


def look_at(obj, target):
    direction = Vector(target) - obj.location
    if direction.length < 0.001:
        raise ValueError("Camera/light position cannot equal its target.")
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def set_camera(spec):
    presets = {"low": ((0, -9, 1.1), (0, 0, 1.65), 45),
               "eye_level": ((0, -9, 1.8), (0, 0, 1.6), 45),
               "portrait": ((0, -7, 1.8), (0, 0, 1.65), 55)}
    position, target, lens = presets[spec.get("preset", "low")]
    bpy.ops.object.camera_add(location=spec.get("position", position))
    camera = bpy.context.object
    camera.name = "AVL_Camera"
    camera.data.lens = spec.get("lens", lens)
    look_at(camera, spec.get("target", target))
    bpy.context.scene.camera = camera


def set_lighting(spec):
    colours = spec.get("colours", ["#2575FF", "#FF354F"])
    strength = spec.get("strength", 1)
    dramatic = spec.get("preset", "dramatic_playoff") == "dramatic_playoff"
    lights = [("Key", (0, -4, 5), "#FFFFFF", 950, 4),
              ("Left_rim", (-3, 1, 3), colours[0], 1300, 2),
              ("Right_rim", (3, 1, 3), colours[1], 1300, 2),
              ("Fill", (0, -3, 1), "#FFFFFF", 80 if dramatic else 450, 5)]
    for name, location, colour, power, size in lights:
        data = bpy.data.lights.new(name, "AREA")
        data.energy, data.color, data.shape, data.size = power * strength, rgba(colour)[:3], "DISK", size
        obj = bpy.data.objects.new(name, data)
        bpy.context.scene.collection.objects.link(obj)
        obj.location = location
        look_at(obj, (0, 0, 1.5))


def load_environment(spec):
    scene = bpy.context.scene
    world = bpy.data.worlds.new("AVL_World")
    world.use_nodes = True
    scene.world = world
    background = world.node_tree.nodes.get("Background")
    background.inputs["Color"].default_value = rgba(spec.get("colour", "#121620"))
    background.inputs["Strength"].default_value = spec.get("strength", 0.25)
    preset = spec.get("preset", "studio")
    scene.render.film_transparent = preset == "transparent"
    if preset == "hdri":
        texture = world.node_tree.nodes.new("ShaderNodeTexEnvironment")
        texture.image = bpy.data.images.load(str(Path(spec["path"]).resolve()))
        world.node_tree.links.new(texture.outputs["Color"], background.inputs["Color"])
    if preset != "transparent":
        bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, -0.01))
        bpy.context.object.name = "AVL_Floor"
        bpy.context.object.data.materials.append(material("Floor", spec.get("colour", "#121620")))


def add_team_branding(items):
    for item in items:
        mat = material(f"branding_{item['id']}", "#FFFFFF", item["path"])
        image = next(node.image for node in mat.node_tree.nodes if node.type == "TEX_IMAGE")
        bpy.ops.mesh.primitive_plane_add(size=1, location=item.get("position", [0, 0.5, 2]))
        obj = bpy.context.object
        obj.name = f"branding_{item['id']}"
        obj.rotation_euler = [math.radians(v) for v in item.get("rotation", [90, 0, 0])]
        width = item.get("width", 1)
        obj.scale = (width, width * image.size[1] / max(1, image.size[0]), 1)
        obj.data.materials.append(mat)


def create_gfx_scene(request):
    reset()
    spec = request["spec"]
    for index, subject in enumerate(request["subjects"]):
        import_gfx_subject(subject, index, len(request["subjects"]))
    set_camera(spec["camera"])
    set_lighting(spec["lighting"])
    load_environment(spec["environment"])
    add_team_branding(spec["branding"])
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = "AgX"
    scene.render.resolution_x = spec["render"]["width"]
    scene.render.resolution_y = spec["render"]["height"]
    scene.render.resolution_percentage = 100
    scene["avl_scene_spec"] = json.dumps(spec)
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=request["output"])
    return {"blend_path": request["output"], "warnings": ["Reference is directing-model context; no automatic image interpretation is performed."] if spec.get("reference") else []}


def render(request):
    bpy.ops.wm.open_mainfile(filepath=request["source"], use_scripts=False)
    scene = bpy.context.scene
    spec = request["render"]
    preview = request["quality"] == "preview"
    scale = spec["preview_scale"] if preview else 1
    scene.render.resolution_x = max(1, round(spec["width"] * scale))
    scene.render.resolution_y = max(1, round(spec["height"] * scale))
    scene.render.resolution_percentage = 100
    scene.cycles.samples = int(spec["preview_samples"] if preview else spec["final_samples"])
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.filepath = request["output"]
    bpy.ops.render.render(write_still=True)
    return {"image_path": request["output"], "width": scene.render.resolution_x, "height": scene.render.resolution_y}


def main():
    request = json.loads(Path(sys.argv[sys.argv.index("--") + 1]).read_text(encoding="utf-8-sig"))
    operation = request["operation"]
    functions = {"prepare_subject": prepare_subject, "build_scene": create_gfx_scene, "render": render}
    if operation not in functions:
        raise ValueError(f"Unsupported operation: {operation}")
    result = functions[operation](request)
    Path(request["result_path"]).write_text(json.dumps(result, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
