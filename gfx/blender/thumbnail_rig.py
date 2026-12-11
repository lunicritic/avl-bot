"""Conservative spatial mapping of Roblox's anonymized standing R15 thumbnails.

Pure Python so geometry checks are testable without launching Blender. Coordinates
are Blender Z-up. This does not reconstruct skin weights or guess arbitrary rigs.
"""
import math
import re


def resolve_thumbnail_rig(meshes, avatar):
    if avatar.get("playerAvatarType") != "R15":
        raise ValueError("Automatic anonymous-part mapping currently requires R15.")
    bodies = [mesh for mesh in meshes if re.fullmatch(r"Player\d+", mesh["name"])]
    handles = [mesh for mesh in meshes if re.fullmatch(r"Handle\d+", mesh["name"])]
    if len(bodies) != 15 or len(bodies) + len(handles) != len(meshes):
        raise ValueError("Expected exactly 15 separate Player meshes and optional Handle accessories.")
    if len({mesh["name"] for mesh in meshes}) != len(meshes):
        raise ValueError("Duplicate thumbnail mesh names.")
    for mesh in meshes:
        if len(mesh["centre"]) != 3 or len(mesh["size"]) != 3 or any(
            not math.isfinite(v) for v in mesh["centre"] + mesh["size"]
        ) or any(v <= 0 for v in mesh["size"]):
            raise ValueError("Invalid thumbnail geometry bounds.")
    axis = sorted(mesh["centre"][0] for mesh in bodies)[7]
    width = max(mesh["centre"][0] for mesh in bodies) - min(mesh["centre"][0] for mesh in bodies)
    tolerance = width * 0.04
    if width < 0.1:
        raise ValueError("Degenerate avatar width.")
    central = sorted((mesh for mesh in bodies if abs(mesh["centre"][0] - axis) < tolerance),
                     key=lambda mesh: mesh["centre"][2], reverse=True)
    if len(central) != 3:
        raise ValueError("Cannot identify separate head, upper torso and hips.")
    head, torso, hips = central
    if not (head["centre"][2] > torso["centre"][2] > hips["centre"][2]):
        raise ValueError("Unexpected central body ordering.")
    mapping = {head["name"]: "Head", torso["name"]: "UpperTorso", hips["name"]: "LowerTorso"}
    # Facing -Y means the avatar's left is +X in the rendered front view.
    for side, sign in (("Left", 1), ("Right", -1)):
        lateral = sorted((mesh for mesh in bodies if sign * (mesh["centre"][0] - axis) > tolerance),
                         key=lambda mesh: abs(mesh["centre"][0] - axis))
        if len(lateral) != 6:
            raise ValueError("Cannot identify three arm and three leg parts on each side.")
        legs = sorted(lateral[:3], key=lambda mesh: mesh["centre"][2], reverse=True)
        arms = sorted(lateral[3:], key=lambda mesh: mesh["centre"][2], reverse=True)
        if min(abs(m["centre"][0] - axis) for m in arms) <= max(abs(m["centre"][0] - axis) for m in legs) + tolerance:
            raise ValueError("Arm and leg columns overlap; explicit rig mapping required.")
        for group in (legs, arms):
            if max(m["centre"][0] for m in group) - min(m["centre"][0] for m in group) > tolerance:
                raise ValueError("Thumbnail limbs are posed; automatic standing-rig mapping is unsafe.")
            if not all(group[i]["centre"][2] > group[i + 1]["centre"][2] for i in (0, 1)):
                raise ValueError("Unexpected limb ordering.")
        if not (legs[0]["centre"][2] < hips["centre"][2] < arms[0]["centre"][2] < head["centre"][2]):
            raise ValueError("Unexpected arm/leg height ordering.")
        for mesh, name in zip(legs, ("UpperLeg", "LowerLeg", "Foot")):
            mapping[mesh["name"]] = side + name
        for mesh, name in zip(arms, ("UpperArm", "LowerArm", "Hand")):
            mapping[mesh["name"]] = side + name
    # Only infer accessories where catalog counts and spatial regions agree.
    head_types = {"Hat", "HairAccessory", "FaceAccessory", "EyebrowAccessory", "EyelashAccessory"}
    accessories = [asset for asset in avatar.get("assets", [])
                   if asset.get("assetType", {}).get("name") == "Hat" or
                   "Accessory" in asset.get("assetType", {}).get("name", "")]
    neck_count = sum(asset["assetType"]["name"] == "NeckAccessory" for asset in accessories)
    allowed = head_types | {"NeckAccessory"}
    attachments = {}
    if len(accessories) == len(handles) and all(asset["assetType"]["name"] in allowed for asset in accessories):
        head_bottom = head["centre"][2] - head["size"][2] / 2
        for handle in handles:
            centre = handle["centre"]
            if abs(centre[0] - axis) > head["size"][0] or abs(centre[1] - head["centre"][1]) > head["size"][1]:
                continue
            if centre[2] < head_bottom and centre[2] > torso["centre"][2]:
                attachments[handle["name"]] = "torso"
            elif centre[2] >= head_bottom and centre[2] < head["centre"][2] + head["size"][2] * 1.5:
                attachments[handle["name"]] = "head"
        if sum(control == "torso" for control in attachments.values()) != neck_count:
            attachments = {}
    return {"body_names": mapping, "object_bones": attachments,
            "unmapped": [mesh["name"] for mesh in handles if mesh["name"] not in attachments]}
