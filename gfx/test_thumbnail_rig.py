import copy
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "blender"))
from thumbnail_rig import resolve_thumbnail_rig


def meshes():
    parts = [(0, 4.6, 1.2), (0, 3.2, 1.6), (0, 2.2, .4)]
    for x in (-.5, .5):
        parts.extend((x, z, size) for z, size in ((1.6, 1.2), (.8, 1.2), (.16, .3)))
    for x in (-1.5, 1.5):
        parts.extend((x, z, size) for z, size in ((3.4, 1.2), (2.8, 1.1), (2.16, .3)))
    # Deliberately reverse numbering: body semantics must not rely on OBJ order.
    return [{"name": f"Player{15-i}", "centre": [x, 0, z], "size": [1, 1, size]}
            for i, (x, z, size) in enumerate(parts)]


class ThumbnailRigTest(unittest.TestCase):
    def test_geometry_not_names(self):
        result = resolve_thumbnail_rig(meshes(), {"playerAvatarType": "R15", "assets": []})
        self.assertEqual(result["body_names"]["Player15"], "Head")
        self.assertEqual(len(set(result["body_names"].values())), 15)
        self.assertEqual(result["unmapped"], [])

    def test_accessory_counts_and_regions(self):
        geometry = meshes() + [{"name": "Handle1", "centre": [0, 0, 4.8], "size": [1, 1, .4]},
                               {"name": "Handle2", "centre": [0, 0, 3.7], "size": [1, 1, 1]}]
        avatar = {"playerAvatarType": "R15", "assets": [
            {"assetType": {"name": "Hat"}}, {"assetType": {"name": "NeckAccessory"}}]}
        result = resolve_thumbnail_rig(geometry, avatar)
        self.assertEqual(result["object_bones"], {"Handle1": "head", "Handle2": "torso"})
        avatar["assets"][1]["assetType"]["name"] = "BackAccessory"
        self.assertEqual(len(resolve_thumbnail_rig(geometry, avatar)["unmapped"]), 2)
        avatar["assets"] = [{"assetType": {"name": "Hat"}}]
        self.assertEqual(len(resolve_thumbnail_rig(geometry, avatar)["unmapped"]), 2)

    def test_reject_merged_or_posed_geometry(self):
        with self.assertRaisesRegex(ValueError, "15 separate"):
            resolve_thumbnail_rig(meshes()[:-1], {"playerAvatarType": "R15"})
        posed = copy.deepcopy(meshes())
        posed[-1]["centre"][0] += .4
        with self.assertRaisesRegex(ValueError, "limbs are posed"):
            resolve_thumbnail_rig(posed, {"playerAvatarType": "R15"})
        with self.assertRaisesRegex(ValueError, "requires R15"):
            resolve_thumbnail_rig(meshes(), {"playerAvatarType": "R6"})


if __name__ == "__main__":
    unittest.main()
