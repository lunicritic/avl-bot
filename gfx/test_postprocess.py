import tempfile
import unittest
from pathlib import Path

from PIL import Image
from postprocess import postprocess


class PostprocessTest(unittest.TestCase):
    def test_composition_export_and_validation(self):
        with tempfile.TemporaryDirectory(prefix="avl-gfx-post-") as directory:
            root = Path(directory)
            source = root / "source.png"
            logo = root / "logo.png"
            background = root / "background.png"
            Image.new("RGBA", (100, 60), (0, 0, 0, 0)).save(source)
            Image.new("RGBA", (20, 10), (255, 0, 0, 255)).save(logo)
            Image.new("RGBA", (100, 60), (0, 0, 255, 255)).save(background)
            spec = {"input": str(source), "background": str(background), "output": str(root / "out.png"),
                    "layers": [{"type": "image", "path": str(logo), "position": [5, 6], "size": [20, 20]}]}
            result = postprocess(spec)
            self.assertEqual((result["width"], result["height"]), (100, 60))
            with Image.open(result["image_path"]) as image:
                self.assertEqual(image.getpixel((6, 7)), (255, 0, 0, 255))
                self.assertEqual(image.getpixel((6, 18)), (0, 0, 255, 255), "Logo must retain 2:1 aspect ratio")
            for fmt in ("jpeg", "webp"):
                output = root / f"out.{fmt}"
                postprocess({**spec, "format": fmt, "output": str(output)})
                with Image.open(output) as image:
                    self.assertEqual(image.size, (100, 60))
            with self.assertRaisesRegex(ValueError, "Unknown effect"):
                postprocess({**spec, "effects": [{"type": "typo"}]})
            with self.assertRaisesRegex(ValueError, "differ from input"):
                postprocess({**spec, "output": str(source)})
            with self.assertRaises((OSError, ValueError)):
                postprocess({**spec, "layers": [{"type": "text", "font": str(root / "missing.ttf"), "text": "AVL"}]})


if __name__ == "__main__":
    unittest.main()
