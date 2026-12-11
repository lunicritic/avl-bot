const assert = require("assert/strict");
const fs = require("fs/promises");
const os = require("os");
const path = require("path");
const sharp = require("sharp");
const { finishStack, normalizeSpecialSpec, presets } = require("../src/gfx/special/spec");
const { evaluateSpecial } = require("../src/gfx/special/evaluator");
const { applyFinish } = require("../src/gfx/special/finish");
const { SpecialGfxPipeline, readSpecialSpec } = require("../src/gfx/special/pipeline");
const { applySafeRevision } = require("../src/gfx/special/revision");

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "avl-special-spec-"));
  try {
    const subject = path.join(root, "subject.png"), logo = path.join(root, "logo.png"), font = path.join(root, "font.ttf");
    await sharp({ create: { width: 200, height: 500, channels: 4, background: { r: 230, g: 210, b: 200, alpha: 0.8 } } }).png().toFile(subject);
    await sharp({ create: { width: 100, height: 100, channels: 4, background: "navy" } }).png().toFile(logo);
    await fs.writeFile(font, "fixture");
    const raw = { schema_version: 1, id: "test-special", graphic_type: "team_vs_team",
      teams: [{ name: "Alpha", colour: "#111111", logo }, { name: "Beta", colour: "#113377", logo }],
      players: [{ name: "A", team: "Alpha", subject }, { name: "B", team: "Beta", subject }],
      copy: { headline: "ONE TEAM WILL RISE TO GLORY", subheadline: "THE STAGE IS SET", editorial_lines: ["A battle for history and destiny", "More than a game"] },
      typography: { fonts: { headline: font, body: font } }, effects: { preset: "none" }, output: { width: 1920, height: 1080 } };
    const spec = normalizeSpecialSpec(raw, { baseDir: root });
    assert.equal(spec.layout.preset, "editorial_split"); assert.equal(spec.output.preview_scale, 0.25);
    assert.throws(() => normalizeSpecialSpec({ ...raw, graphic_type: "potw" }, { baseDir: root }), /requires one player/);
    assert.throws(() => normalizeSpecialSpec({ ...raw, players: [...raw.players, raw.players[0]] }, { baseDir: root }), /supports at most 2 subjects/);
    assert.throws(() => normalizeSpecialSpec({ ...raw, effects: { preset: "made_up" } }, { baseDir: root }), /Unknown finish preset/);
    assert.throws(() => normalizeSpecialSpec({ ...raw, effects: { preset: "none", stack: [{ type: "glow", amount: 0.2 }] } }, { baseDir: root }), /radius is required/);
    assert.throws(() => normalizeSpecialSpec({ ...raw, copy: { headline: "CRIT SPECIAL" } }, { baseDir: root }), /cannot be used as visible artwork text/);
    assert.equal(finishStack({ ...spec, effects: { enabled: false, preset: "none", stack: [] } }).length, 0);
    const image = path.join(root, "flat.png"); await sharp({ create: { width: 1920, height: 1080, channels: 3, background: "#777777" } }).png().toFile(image);
    const evaluation = await evaluateSpecial({ spec, image_path: image, layout: presets.layouts[spec.layout.preset], finish_stack: finishStack(spec) });
    assert.notEqual(evaluation.verdict, "post_ready"); assert(evaluation.scores.editorial_copy < 6);
    assert(evaluation.major_issues.some((item) => /AI-authored/.test(item.message)));
    const square = path.join(root, "square.png"); await sharp(image).resize(500, 500).toFile(square);
    const wrongRatio = await evaluateSpecial({ spec, image_path: square, layout: presets.layouts[spec.layout.preset] });
    assert(wrongRatio.major_issues.some((item) => item.category === "composition" && item.severity === "high"));
    const revised = applySafeRevision(raw, { auto_revision: { safe_patches: [{ players: [{ index: 0, scale_delta: 0.12 }] }, { effects: { preset: "dramatic_playoff" } }], copy_requires_editor: true } });
    assert.equal(revised.spec.players[0].scale, 1.12); assert.equal(revised.spec.effects.preset, "dramatic_playoff"); assert(revised.skipped_copy);
    const unsafe = applySafeRevision(raw, { auto_revision: { safe_patches: [{ players: [{ index: -1, scale_delta: 5 }] }, { effects: { preset: "unknown" } }] } });
    assert.equal(unsafe.applied.length, 0); assert.equal(unsafe.ignored.length, 2);
    const finishedA = path.join(root, "finish-a.png"), finishedB = path.join(root, "finish-b.png");
    const finish = [
      { type: "colour_overlay", colour: "#234E82", amount: 0.05, blend: "soft-light" },
      { type: "additive_wash", colour: "#E0AF1B", amount: 0.08, position: [0.2, 0.4], radius: 0.6 },
      { type: "glow", amount: 0.06, radius: 2 }, { type: "grain", amount: 0.08, size: 2, seed: 44 },
      { type: "vignette", amount: 0.1, radius: 0.75 }, { type: "sharpen", amount: 0.2, radius: 0.8 }
    ];
    await applyFinish(image, finish, finishedA); await applyFinish(image, finish, finishedB);
    assert.deepEqual(await fs.readFile(finishedA), await fs.readFile(finishedB));
    console.log("Special GFX spec, evaluation and safe-revision tests passed.");

    if (process.argv.includes("--render")) {
      const project = path.resolve(__dirname, "..");
      const teamExample = await readSpecialSpec(path.join(project, "gfx/examples/special-team-vs-team.json"));
      const pipeline = new SpecialGfxPipeline({ workDir: path.join(root, "render-work") });
      const first = await pipeline.run(teamExample.spec, { baseDir: teamExample.baseDir, mode: "preview" });
      const second = await pipeline.run(teamExample.spec, { baseDir: teamExample.baseDir, mode: "preview" });
      const preview = await sharp(await fs.readFile(first.output)).metadata();
      assert.equal(preview.width, 960); assert.equal(preview.height, 540);
      assert.equal(first.cache.base_hit, false); assert.equal(first.cache.finish_hit, false);
      assert.equal(second.cache.base_hit, true); assert.equal(second.cache.finish_hit, true);
      const changedFinish = structuredClone(teamExample.spec);
      changedFinish.effects.stack.push({ type: "colour_overlay", colour: "@primary", amount: 0.03, blend: "overlay" });
      const finishOnly = await pipeline.run(changedFinish, { baseDir: teamExample.baseDir, mode: "preview" });
      assert.equal(finishOnly.cache.base_hit, true); assert.equal(finishOnly.cache.finish_hit, false);
      const duelSpec = structuredClone(teamExample.spec); duelSpec.id = "special-duel-test";
      duelSpec.layout = { preset: "split_duel", headline_scale: 0.8, subject_overlap: 0.15, show_team_rows: false };
      const duel = await pipeline.run(duelSpec, { baseDir: teamExample.baseDir, mode: "preview" });
      assert.equal((await sharp(await fs.readFile(duel.output)).metadata()).width, 960);
      assert.equal(first.final_evaluation.schema_version, 1);
      assert.deepEqual(Object.keys(first.final_evaluation.scores), [
        "style_coherence", "composition", "visual_hierarchy", "subject_emphasis", "lighting",
        "typography", "spacing_pacing", "effects_usage", "editorial_copy", "post_readiness"
      ]);
      assert(!JSON.stringify(first).toLowerCase().includes("crit special"));
      const final = await pipeline.run(teamExample.spec, { baseDir: teamExample.baseDir, mode: "final" });
      const finalMeta = await sharp(await fs.readFile(final.output)).metadata();
      assert.equal(finalMeta.width, 3840); assert.equal(finalMeta.height, 2160);
      const playerExample = await readSpecialSpec(path.join(project, "gfx/examples/special-potw.json"));
      const player = await pipeline.run(playerExample.spec, { baseDir: playerExample.baseDir, mode: "preview" });
      assert.equal((await sharp(await fs.readFile(player.output)).metadata()).width, 960);
      const webpSpec = structuredClone(playerExample.spec); webpSpec.id = "special-webp-test"; webpSpec.output.format = "webp";
      const webp = await pipeline.run(webpSpec, { baseDir: playerExample.baseDir, mode: "preview", finish: false });
      assert.equal((await sharp(await fs.readFile(webp.output)).metadata()).format, "webp");
      console.log("Special GFX preview, cache and 4K render tests passed.");
    }
  } finally { await fs.rm(root, { recursive: true, force: true }); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
