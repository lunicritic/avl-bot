"""Export layers from a compatible operator-owned Paint.NET document. Requires pypdn and Pillow."""
import argparse
import hashlib
import json
from pathlib import Path



def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--pdn', required=True, type=Path)
    parser.add_argument('--reference', required=True, type=Path)
    parser.add_argument('--output', required=True, type=Path, help='New output directory')
    parser.add_argument('--apply', action='store_true', help='Write layer images and manifest')
    args = parser.parse_args()
    if not args.pdn.is_file() or not args.reference.is_file(): parser.error('Both inputs must exist.')
    if args.output.exists(): parser.error('Choose a new output directory.')
    if not args.apply:
        print('Preview: would export the supplied document and reference to', args.output)
        return
    import pypdn
    from PIL import Image, ImageDraw
    root = Path(__file__).resolve().parents[1] / 'src/gfx/templates/classic_matchcard_v1'
    config = json.loads((root / 'config.json').read_text())
    root = args.output.resolve()
    assets = root / config['assets_dir']
    pdn = pypdn.read(str(args.pdn))
    assert (pdn.width, pdn.height) == (config['canvas']['width'], config['canvas']['height'])
    assert len(pdn.layers) == len(config['stack'])
    for layer, expected in zip(pdn.layers, config['stack']):
        assert (layer.name, layer.opacity, layer.blendMode.name.lower(), layer.visible) == (
            expected['name'], expected['opacity'], expected['blend'], expected.get('visible', True))
    with Image.open(args.reference) as reference:
        if reference.size != (pdn.width, pdn.height): raise ValueError('Unexpected reference dimensions.')
    assets.mkdir(parents=True, exist_ok=False)
    images = {layer.name: Image.fromarray(layer.image) for layer in pdn.layers}
    for layer in config['stack']:
        if 'asset' in layer:
            images[layer['name']].save(assets / layer['asset'])
    images['Background/Team Colours'].save(assets / config['background']['asset'])
    for side, suffix in [('left', 'L'), ('right', 'R')]:
        for kind, prefix in [('logo', 'LOGO'), ('subject', 'GFX')]:
            x, y, w, h = config['anchors'][side][kind]
            images[f'{prefix} {suffix}'].crop((x, y, x + w, y + h)).save(assets / f'{kind}-{side}.png')
    frame = images['Details Frame'].copy()
    shadow = images['Details Shadow'].copy()
    for target, rects, fill in [
        (frame, config['source_cleanup']['transparent_text_rects'], (0, 0, 0, 0)),
        (frame, config['source_cleanup']['white_text_rects'], (255, 255, 255, 255)),
        (shadow, config['source_cleanup']['shadow_clear_rects'], (0, 0, 0, 0))
    ]:
        draw = ImageDraw.Draw(target)
        for x, y, w, h in rects:
            draw.rectangle((x, y, x + w - 1, y + h - 1), fill=fill)
    frame.save(assets / 'details-static.png')
    shadow.save(assets / 'shadow-static.png')
    references = root / 'references'
    references.mkdir(exist_ok=True)
    with Image.open(args.reference) as ref:
        assert ref.size == (pdn.width, pdn.height)
        ref.convert('RGB').save(references / 'sample-match.png')
    provenance = {
        'source': args.pdn.name, 'source_sha256': hashlib.sha256(args.pdn.read_bytes()).hexdigest(),
        'reference': args.reference.name, 'reference_sha256': hashlib.sha256(args.reference.read_bytes()).hexdigest(),
        'extractor': 'pypdn 1.0.6; raw RGBA pixels before blend/opacity',
        'layers_bottom_to_top': config['stack'],
        'assets_sha256': {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(assets.glob('*.png'))}
    }
    (root / 'source-manifest.json').write_text(json.dumps(provenance, indent=2) + '\n')
    print(f'Exported {len(provenance["assets_sha256"])} assets to {assets}')


if __name__ == '__main__':
    main()
