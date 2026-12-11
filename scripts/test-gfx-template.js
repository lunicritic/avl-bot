const assert = require("assert/strict");
const fs = require("fs/promises");
const os = require("os");
const path = require("path");
const sharp = require("sharp");
const { validateSpec, loadFonts, blendOpaque, placedImage, renderSpecFile, renderTemplate, config } = require("../src/gfx/templates/classic_matchcard_v1/renderer");
const canonical = require("../src/gfx/templates/classic_matchcard_v1/canonical.json");
const templateDir = path.resolve(__dirname, "../src/gfx/templates/classic_matchcard_v1");

function blend(base, top, mode, opacity) {
  return [...blendOpaque(Buffer.from(base), Buffer.from(top), mode, opacity)];
}

async function main() {
  validateSpec(canonical);
  const invalid = structuredClone(canonical); invalid.canvas.height = 1081;
  assert.throws(() => validateSpec(invalid), /16:9/);
  invalid.canvas = canonical.canvas; invalid.left.color = "red";
  assert.throws(() => validateSpec(invalid), /RRGGBB/);
  invalid.left.color = canonical.left.color; invalid.left.subject_transform = { scale: 999 };
  assert.throws(() => validateSpec(invalid), /scale/);
  assert.equal(Object.keys(await loadFonts({}, {})).length, 2);
  await assert.rejects(loadFonts({ headline: "not-a-font.ttf" }, {}), /Missing font/);
  assert.deepEqual(blend([200, 200, 200, 255], [100, 100, 100, 128], "additive"), [227, 227, 227, 255]);
  assert.deepEqual(blend([128, 128, 128, 255], [128, 128, 128, 255], "multiply"), [64, 64, 64, 255]);
  assert.deepEqual(blend([64, 192, 0, 255], [128, 128, 255, 255], "overlay"), [64, 192, 0, 255]);
  assert.deepEqual(blend([200, 100, 50, 255], [255, 255, 255, 128], "normal", 60), [206, 118, 74, 255]);
  assert.deepEqual(blend([12, 34, 56, 255], [200, 100, 80, 0], "additive"), [12, 34, 56, 255]);
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "avl-classic-test-"));
  try {
    const logo = path.join(tmp, "wide.png");
    await sharp({ create: { width: 400, height: 100, channels: 4, background: "red" } }).png().toFile(logo);
    const placed = await placedImage(logo, [0, 0, 100, 100], {}, canonical.canvas, true);
    const pixel = (x, y) => [...placed.subarray((y * 1920 + x) * 4, (y * 1920 + x) * 4 + 4)];
    assert.equal(pixel(50, 30)[3], 0, "Wide logos must letterbox, not stretch");
    assert.deepEqual(pixel(50, 40), [255, 255, 255, 255], "Logo treatment preserves alpha and whitens RGB");
    await assert.rejects(placedImage(logo, [0, 0, 100, 100], {}, canonical.canvas, false, true), /transparency/);
    const bust = path.join(tmp, "bust.png");
    await sharp({ create: { width: 400, height: 100, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0.5 } } }).png().toFile(bust);
    const fittedBust = await placedImage(bust, [0, 0, 100, 100], {}, canonical.canvas, false, true);
    assert.equal(fittedBust[(74 * 1920 + 50) * 4 + 3], 0);
    assert(fittedBust[(99 * 1920 + 50) * 4 + 3] > 0, "Cropped subject must align to the zone bottom");

    if (process.argv.includes("--render")) {
      const first = await renderSpecFile(path.join(templateDir, "canonical.json"), { output: path.join(tmp, "first.png"),
        reference: path.join(templateDir, "references/sample-match.png") });
      const second = await renderSpecFile(path.join(templateDir, "canonical.json"), { output: path.join(tmp, "second.png") });
      assert.equal(first.sha256, second.sha256, "Same spec and fonts must produce identical PNG bytes");
      assert(first.comparison.mean_absolute_error < 0.6, `Canonical reconstruction drift: ${first.comparison.mean_absolute_error}`);
      // Protect against missing/corrupt headline glyphs even when global error looks small.
      for (const box of [{ left: 40, top: 60, width: 250, height: 120 }, { left: 220, top: 830, width: 420, height: 140 }]) {
        const a = await sharp(first.output).extract(box).raw().toBuffer();
        const b = await sharp(path.join(templateDir, "references/sample-match.png")).extract(box).raw().toBuffer();
        assert(a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / a.length < 3, "Headline glyphs drifted");
      }
      const variant = structuredClone(canonical);
      variant.left.team = "ALPHA UNITED"; variant.right.team = "BETA";
      variant.left.color = "#DF2446"; variant.right.color = "#285D34";
      variant.left.logo = logo; variant.right.logo = canonical.left.logo;
      variant.left.subject = canonical.right.subject; variant.right.subject = canonical.left.subject;
      variant.left.subject_transform = { scale: 0.9, offset_x: -20, offset_y: 30 };
      variant.match = { region: "APAC", round_label: "GRAND FINAL", match_number: 12, league_line: "AVL | SEASON FOUR" };
      const changed = await renderTemplate(variant, { baseDir: templateDir, output: path.join(tmp, "variant.png") });
      assert.notEqual(first.sha256, changed.sha256);
      variant.canvas = { width: 3840, height: 2160 };
      const large = await renderTemplate(variant, { baseDir: templateDir, output: path.join(tmp, "4k.png") });
      const meta = await sharp(large.output).metadata();
      assert.equal(meta.width, 3840); assert.equal(meta.height, 2160);
      await assert.rejects(loadFonts({ headline: first.fonts.details.file }), /Wrong font/);
      console.log(`Canonical MAE ${first.comparison.mean_absolute_error.toFixed(4)}/255; repeat PNG identical; spec swaps and 4K render passed.`);
    }
    assert(!require.cache[require.resolve("../src/database")], "Template must not load database");
    assert(!Object.keys(require.cache).some((p) => p.includes(`${path.sep}discord.js${path.sep}`)), "Template must not load Discord");
    assert.equal(config.stack.filter((layer) => layer.visible !== false).length, 12);
  } finally {
    // Only remove the exact directory created by mkdtemp above.
    await fs.rm(tmp, { recursive: true, force: true });
  }
  console.log("Classic matchcard tests passed" + (process.argv.includes("--render") ? " (including real fonts and renders)." : ". Use --render for the font-dependent visual regression."));
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
