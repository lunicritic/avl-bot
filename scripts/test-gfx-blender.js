const assert = require("assert/strict");
const fs = require("fs/promises");
const path = require("path");
const { randomUUID } = require("crypto");
const { ROOT, runProcess, writeJson } = require("../src/gfx/io");
const { blenderRunner, Production } = require("../src/gfx/production");

async function main() {
  const executable = process.env.BLENDER_BIN || "blender";
  const directory = path.join(ROOT, ".gfx", `smoke-${randomUUID()}`);
  await fs.mkdir(directory, { recursive: true });
  await runProcess(executable, ["--background", "--factory-startup", "--disable-autoexec", "--python-exit-code", "1",
    "--python", path.join(ROOT, "gfx/blender/smoke_fixture.py"), "--", directory]);
  const blender = blenderRunner({ executable });
  const subject = await blender({ operation: "prepare_subject", source: path.join(directory, "fixture.obj"),
    output: path.join(directory, "subject.blend"), rig_map: {} }, directory);
  assert.equal(subject.fidelity, "rigid_parts");
  assert(subject.controls.includes("head") && subject.controls.includes("upper_arm.L"));
  const native = await blender({ operation: "prepare_subject", source: subject.blend_path,
    output: path.join(directory, "native-subject.blend"), rig_map: {} }, directory);
  assert.equal(native.fidelity, "source_skinning_preserved");
  const manifestPath = path.join(directory, "subject.json");
  await writeJson(manifestPath, { status: "ready", ...native, manifest_path: manifestPath });
  const production = new Production({ workDir: directory, blender });
  const spec = { schema_version: 1, id: "smoke", composition: "two_player_editorial",
    subjects: [{ id: "a", manifest_path: manifestPath, side: "left", pose: "hero" },
      { id: "b", manifest_path: manifestPath, side: "right", pose: "challenge" }],
    environment: { preset: "transparent" },
    render: { width: 480, height: 270, preview_scale: 0.5, preview_samples: 2, final_samples: 4 } };
  const built = await production.build(spec);
  const preview = await production.render("smoke", "preview");
  assert.equal(preview.width, 240);
  const revised = await production.revise({ scene_id: "smoke", expected_revision: 1, subjects: [{ id: "a", pose: { preset: "hero", bones: { head: [0, 0, 25] } } }] });
  await runProcess(executable, ["--background", "--factory-startup", "--disable-autoexec", "--python-exit-code", "1",
    "--python", path.join(ROOT, "gfx/blender/verify_smoke.py"), "--", built.blend_path, revised.blend_path, path.join(directory, "verified.txt")]);
  assert.equal(await fs.readFile(path.join(directory, "verified.txt"), "utf8"), "verified");
  const final = await production.render("smoke", "final");
  assert.equal(final.width, 480);
  const output = await production.postprocess({ input: final.image_path,
    effects: [{ type: "glow", radius: 2, amount: 0.2 }, { type: "sharpen", radius: 1, amount: 0.4 }],
    layers: [{ type: "image", path: path.join(directory, "fixture.png"), position: [10, 10], size: [32, 32], opacity: 0.8 }], format: "png" });
  const bytes = await fs.readFile(output.image_path);
  assert.equal(bytes.subarray(1, 4).toString(), "PNG");
  assert.equal(output.width, 480);
  await assert.rejects(production.revise({ scene_id: "smoke", expected_revision: 2, subjects: [{ id: "a", pose: { bones: { missing: [0, 0, 5] } } }] }), /unavailable control/);
  assert.equal((await production.getScene("smoke")).revision, 2);
  console.log(JSON.stringify({ passed: true, directory, preview: preview.image_path, final: final.image_path, postprocessed: output.image_path }, null, 2));
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
