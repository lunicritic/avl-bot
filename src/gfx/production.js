const fs = require("fs/promises");
const path = require("path");
const { randomUUID } = require("crypto");
const { ROOT, readJson, writeJson, withLock, safeId, runProcess, checkedRenderInput } = require("./io");
const { validateScene, reviseSpec } = require("./spec");

function blenderRunner({ executable = process.env.BLENDER_BIN || "blender", run = runProcess } = {}) {
  return async (request, directory) => {
    await fs.mkdir(directory, { recursive: true });
    const file = path.join(directory, `request-${randomUUID()}.json`);
    const resultFile = request.result_path || path.join(directory, `result-${randomUUID()}.json`);
    await writeJson(file, { ...request, result_path: resultFile });
    try {
      await run(executable, ["--background", "--factory-startup", "--disable-autoexec", "--python-exit-code", "1",
        "--python", path.join(ROOT, "gfx/blender/engine.py"), "--", file], { timeoutMs: 10 * 60 * 1000 });
      return await readJson(resultFile);
    } finally { await fs.rm(file, { force: true }); }
  };
}

class Production {
  constructor({ workDir, blender = blenderRunner(), python = process.env.GFX_PYTHON || "python", run = runProcess } = {}) {
    this.workDir = workDir; this.blender = blender; this.python = python; this.run = run;
  }
  directory(id) { return path.join(this.workDir, "scenes", safeId(id)); }
  async build(sceneSpec) {
    const spec = validateScene(sceneSpec);
    const directory = this.directory(spec.id);
    return withLock(directory, async () => {
      try { await fs.access(path.join(directory, "scene.json")); throw new Error("Scene already exists; use revise_scene with expected_revision."); }
      catch (error) { if (error.code !== "ENOENT") throw error; }
      return this.commitScene(spec, 1, directory);
    });
  }
  async commitScene(spec, revision, directory) {
    // Build immutable artifacts first. Only advance the scene pointer on success.
    const buildDirectory = path.join(directory, `v${revision}-${randomUUID()}`);
    await fs.mkdir(buildDirectory, { recursive: true });
    const subjects = [];
    for (const item of spec.subjects) {
      const manifestPath = await checkedRenderInput(path.resolve(item.manifest_path));
      if ((await fs.stat(manifestPath)).size > 2 * 1024 * 1024) throw new Error("Subject manifest exceeds 2 MiB.");
      const manifest = await readJson(manifestPath);
      if (manifest.status !== "ready" || !manifest.blend_path || !Array.isArray(manifest.controls)) throw new Error(`Subject ${item.id} is not a ready, poseable subject.`);
      manifest.blend_path = await checkedRenderInput(manifest.blend_path);
      await fs.access(manifest.blend_path);
      subjects.push({ ...item, blend_path: manifest.blend_path, controls: manifest.controls });
    }
    const result = await this.blender({ operation: "build_scene", spec, subjects, output: path.join(buildDirectory, "scene.blend") }, buildDirectory);
    const record = { schema_version: 1, scene_id: spec.id, revision, spec, blend_path: result.blend_path,
      spec_path: path.join(buildDirectory, "scene_spec.json"), updated_at: new Date().toISOString(), warnings: result.warnings || [] };
    await writeJson(record.spec_path, spec);
    await writeJson(path.join(directory, "scene.json"), record);
    return record;
  }
  async revise(revision) {
    const directory = this.directory(revision.scene_id);
    return withLock(directory, async () => {
      const previous = await readJson(path.join(directory, "scene.json"));
      if (revision.expected_revision !== previous.revision) throw new Error(`Stale revision: expected ${previous.revision}; read get_scene before retrying.`);
      return this.commitScene(reviseSpec(previous.spec, revision), previous.revision + 1, directory);
    });
  }
  async getScene(id) { return readJson(path.join(this.directory(id), "scene.json")); }
  async render(id, quality = "preview") {
    if (!["preview", "final"].includes(quality)) throw new Error("Unknown render quality.");
    const directory = this.directory(id);
    return withLock(directory, async () => {
      const record = await this.getScene(id);
      const outputDirectory = path.join(directory, `render-v${record.revision}-${quality}-${randomUUID()}`);
      await fs.mkdir(outputDirectory, { recursive: true });
      const result = await this.blender({ operation: "render", source: await checkedRenderInput(record.blend_path), quality,
        render: record.spec.render, output: path.join(outputDirectory, `${quality}.png`) }, outputDirectory);
      const receipt = { scene_id: id, revision: record.revision, quality, ...result };
      await writeJson(path.join(outputDirectory, "render.json"), receipt);
      return receipt;
    });
  }
  async postprocess(spec) {
    const directory = path.join(this.workDir, "exports", randomUUID());
    const request = path.join(directory, "postprocess.json");
    const result = path.join(directory, "result.json");
    const format = String(spec.format || "png").toLowerCase();
    if (!["png", "jpeg", "webp"].includes(format)) throw new Error("Export format must be png, jpeg or webp.");
    const output = path.join(directory, `final.${format}`);
    await writeJson(request, { ...spec, output, result_path: result });
    await this.run(this.python, [path.join(ROOT, "gfx/postprocess.py"), request]);
    return readJson(result);
  }
}

module.exports = { Production, blenderRunner };
