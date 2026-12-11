"""Deterministic, ordered Pillow compositing in pixels; output is always a new file."""
import json
import math
import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageColor, ImageDraw, ImageFilter, ImageFont, ImageOps


def keys(value, allowed, label):
    if not isinstance(value, dict) or set(value) - set(allowed):
        raise ValueError(f"Invalid {label} fields: {set(value) - set(allowed) if isinstance(value, dict) else value}")


def numeric(value, low, high, name):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or not low <= value <= high:
        raise ValueError(f"{name} must be a number from {low} to {high}.")
    return value


def open_image(file):
    with Image.open(file) as source:
        source.load()
        return ImageOps.exif_transpose(source).convert("RGBA")


def pair(value, name, low=-32768, high=32768):
    if not isinstance(value, list) or len(value) != 2:
        raise ValueError(f"{name} requires [x, y].")
    return tuple(round(numeric(v, low, high, name)) for v in value)


def postprocess(spec):
    keys(spec, ["input", "background", "effects", "layers", "format", "quality", "output", "result_path"], "postprocess")
    image = open_image(spec["input"])
    if spec.get("background"):
        background = open_image(spec["background"])
        background = ImageOps.fit(background, image.size, method=Image.Resampling.LANCZOS)
        background.alpha_composite(image)
        image = background
    effects = spec.get("effects", [])
    if not isinstance(effects, list) or len(effects) > 20:
        raise ValueError("effects must be an ordered array of at most 20 entries.")
    for effect in effects:
        keys(effect, ["type", "radius", "amount"], "effect")
        kind = effect["type"]
        radius = numeric(effect.get("radius", 2), 0, 100, "radius")
        amount = numeric(effect.get("amount", 0.35), 0, 2, "amount")
        if kind == "blur":
            image = image.filter(ImageFilter.GaussianBlur(radius))
        elif kind == "glow":
            # Premultiplied RGB avoids bleeding hidden colours from transparent pixels.
            alpha = image.getchannel("A")
            rgb = image.convert("RGB")
            rgb = ImageChops.multiply(rgb, Image.merge("RGB", (alpha, alpha, alpha)))
            glow = rgb.filter(ImageFilter.GaussianBlur(radius)).point(lambda v: min(255, round(v * amount)))
            colour = ImageChops.screen(rgb, glow).convert("RGBA")
            colour.putalpha(ImageChops.lighter(alpha, alpha.filter(ImageFilter.GaussianBlur(radius))))
            image = colour
        elif kind == "sharpen":
            original_alpha = image.getchannel("A")
            image = image.filter(ImageFilter.UnsharpMask(radius=radius, percent=round(amount * 100), threshold=3))
            image.putalpha(original_alpha)
        else:
            raise ValueError(f"Unknown effect: {kind}")
    layers = spec.get("layers", [])
    if not isinstance(layers, list) or len(layers) > 100:
        raise ValueError("layers must be an array of at most 100 entries.")
    for layer in layers:
        keys(layer, ["type", "path", "position", "size", "opacity", "text", "font", "font_size", "colour", "stroke_width", "stroke_colour", "anchor"], "layer")
        position = pair(layer.get("position", [0, 0]), "position")
        opacity = numeric(layer.get("opacity", 1), 0, 1, "opacity")
        if layer["type"] == "image":
            overlay = open_image(layer["path"])
            if layer.get("size"):
                overlay = ImageOps.contain(overlay, pair(layer["size"], "size", 1, 8192), method=Image.Resampling.LANCZOS)
            overlay.putalpha(overlay.getchannel("A").point(lambda v: round(v * opacity)))
            image.alpha_composite(overlay, dest=position)
        elif layer["type"] == "text":
            text = layer["text"]
            if not isinstance(text, str) or len(text) > 4000:
                raise ValueError("Text layers require a string of at most 4000 characters.")
            size = round(numeric(layer.get("font_size", 64), 1, 1000, "font_size"))
            font = ImageFont.truetype(layer["font"], size)
            overlay = Image.new("RGBA", image.size)
            draw = ImageDraw.Draw(overlay)
            colour = ImageColor.getcolor(layer.get("colour", "#FFFFFF"), "RGBA")
            draw.text(position, text, font=font, fill=colour, anchor=layer.get("anchor", "lt"),
                      stroke_width=round(numeric(layer.get("stroke_width", 0), 0, 50, "stroke_width")),
                      stroke_fill=layer.get("stroke_colour", "#000000"))
            overlay.putalpha(overlay.getchannel("A").point(lambda v: round(v * opacity)))
            image.alpha_composite(overlay)
        else:
            raise ValueError(f"Unknown layer type: {layer['type']}")
    output = Path(spec["output"])
    output.parent.mkdir(parents=True, exist_ok=True)
    fmt = spec.get("format", "png").lower()
    quality = round(numeric(spec.get("quality", 95), 1, 100, "quality"))
    options = {}
    if fmt == "jpeg":
        flattened = Image.new("RGB", image.size, "black")
        flattened.paste(image, mask=image.getchannel("A"))
        image = flattened
        options = {"quality": quality, "subsampling": 0}
    elif fmt == "webp":
        options = {"quality": quality}
    elif fmt != "png":
        raise ValueError("Unsupported output format.")
    # Blender renders and registered layer assets should use sRGB.
    if output.resolve() == Path(spec["input"]).resolve():
        raise ValueError("Postprocessing output must differ from input.")
    image.save(output, format=fmt.upper(), **options)
    return {"image_path": str(output.resolve()), "width": image.width, "height": image.height, "format": fmt}


if __name__ == "__main__":
    request = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8-sig"))
    result = postprocess(request)
    Path(request["result_path"]).write_text(json.dumps(result, indent=2), encoding="utf-8")
