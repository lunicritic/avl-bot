# Classic match card

canonical.json describes a two-team example. Its template includes original geometric jerseys and line drawings. The renderer uses the bundled Montserrat Bold and Tomorrow Regular fonts. Their licenses are included alongside the font files.

Run node scripts/test-gfx-template.js --render to check the reference image, rendering determinism and alternate canvas sizes. A graphics stack may produce minor platform-dependent raster differences. The template also accepts alternate PNGs and outlines the supplied team and match text.
