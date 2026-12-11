const fs = require("fs/promises");
const path = require("path");
const { hash, readJson, withLock, writeJson } = require("../io");
const { composeBase } = require("./compose");
const { evaluateSpecial } = require("./evaluator");
const { applyFinish } = require("./finish");
const { applySafeRevision } = require("./revision");
const { finishStack, normalizeSpecialSpec, presets } = require("./spec");

async function fingerprint(files) {
  const values = [];
  for (const file of files.filter(Boolean)) {
    const stat = await fs.stat(file);
    values.push({ file: path.resolve(file), size: stat.size, mtime_ms: stat.mtimeMs });
  }
  return values;
}
async function exists(file) { try { await fs.access(file); return true; } catch { return false; } }

class SpecialGfxPipeline {
  constructor({ workDir = path.resolve(process.env.GFX_WORK_DIR || ".gfx") } = {}) { this.workDir = workDir; }
  directory(id) { return path.join(this.workDir, "special", id); }

  async run(input, { baseDir = process.cwd(), mode = "preview", output, autoRevise = false, finish = true } = {}) {
    if (!["preview", "final"].includes(mode)) throw new Error("Special GFX mode must be preview or final.");
    const normalized = normalizeSpecialSpec(input, { baseDir });
    const directory = this.directory(normalized.id);
    return withLock(directory, () => this.runUnlocked(input, normalized, { baseDir, mode, output, autoRevise, finish, directory }));
  }

  async runUnlocked(input, normalized, { baseDir, mode, output, autoRevise, finish, directory }) {
    let spec = normalized, stack = finishStack(spec);
    const cache = path.join(directory, "cache");
    await fs.mkdir(cache, { recursive: true });
    const previewWidth = Math.max(16, Math.round(spec.output.width * spec.output.preview_scale / 16) * 16);
    const dimensions = mode === "preview" ? { width: previewWidth, height: previewWidth * 9 / 16 }
      : { width: spec.output.width, height: spec.output.height };
    const baseAssets = [...spec.players.map((player) => player.subject), ...spec.teams.map((team) => team.logo), spec.background,
      spec.typography.fonts.headline, spec.typography.fonts.body].filter(Boolean);
    const assetsFingerprint = await fingerprint(baseAssets);
    const baseInput = structuredClone(spec); delete baseInput.effects; delete baseInput.output; delete baseInput.reference; delete baseInput.notes;
    const baseKey = hash({ spec: baseInput, dimensions, assets: assetsFingerprint });
    let basePath = path.join(cache, `base-${baseKey}.png`), baseCached = await exists(basePath);
    if (!baseCached) await composeBase(spec, presets.layouts[spec.layout.preset], basePath, dimensions);
    let evaluation = await evaluateSpecial({ spec, image_path: basePath, layout: presets.layouts[spec.layout.preset], finish_stack: stack });
    let revision = { applied: [], ignored: [], skipped_copy: false };
    if (autoRevise && (evaluation.auto_revision.safe_patches.length || evaluation.auto_revision.copy_requires_editor)) {
      revision = applySafeRevision(input, evaluation);
      if (revision.applied.length) {
        spec = normalizeSpecialSpec(revision.spec, { baseDir }); stack = finishStack(spec);
        const revisedAssets = await fingerprint([...spec.players.map((player) => player.subject), ...spec.teams.map((team) => team.logo), spec.background,
          spec.typography.fonts.headline, spec.typography.fonts.body].filter(Boolean));
        const revisedBase = structuredClone(spec); delete revisedBase.effects; delete revisedBase.output; delete revisedBase.reference; delete revisedBase.notes;
        const revisedKey = hash({ spec: revisedBase, dimensions, assets: revisedAssets });
        basePath = path.join(cache, `base-${revisedKey}.png`); baseCached = await exists(basePath);
        if (!baseCached) await composeBase(spec, presets.layouts[spec.layout.preset], basePath, dimensions);
        evaluation = await evaluateSpecial({ spec, image_path: basePath, layout: presets.layouts[spec.layout.preset], finish_stack: stack });
      }
    }
    const extension = spec.output.format === "jpeg" ? "jpg" : spec.output.format;
    const exportPath = path.resolve(output || path.join(directory, `${spec.id}-${mode}.${extension}`));
    await fs.mkdir(path.dirname(exportPath), { recursive: true });
    let finishCached = false;
    if (finish && spec.effects.enabled && stack.length) {
      const finishAssets = await fingerprint(stack.map((effect) => effect.path).filter(Boolean));
      const finishKey = hash({ base: path.basename(basePath), stack, finishAssets, mode, format: spec.output.format, quality: spec.output.quality });
      const finished = path.join(cache, `finished-${finishKey}.${extension}`); finishCached = await exists(finished);
      if (!finishCached) await applyFinish(basePath, stack, finished, spec.output);
      await fs.copyFile(finished, exportPath);
    } else if (spec.output.format === "png") await fs.copyFile(basePath, exportPath);
    else await applyFinish(basePath, [], exportPath, spec.output);
    const finalEvaluation = await evaluateSpecial({ spec, image_path: exportPath, layout: presets.layouts[spec.layout.preset], finish_stack: finish && spec.effects.enabled ? stack : [] });
    const report = { schema_version: 1, pipeline: "special_gfx_v1", id: spec.id, mode, output: exportPath, base: basePath,
      cache: { base_hit: baseCached, finish_hit: finishCached }, evaluation, revision, final_evaluation: finalEvaluation,
      finish: { enabled: finish && spec.effects.enabled, preset: spec.effects.preset, stack }, spec };
    await writeJson(path.join(directory, `${mode}-report.json`), report);
    await writeJson(path.join(directory, `${mode}-evaluation.json`), finalEvaluation);
    if (revision.applied.length) await writeJson(path.join(directory, `${mode}-revised-spec.json`), spec);
    return report;
  }

  async evaluate(specInput, imagePath, { baseDir = process.cwd() } = {}) {
    const spec = normalizeSpecialSpec(specInput, { baseDir });
    return evaluateSpecial({ spec, image_path: path.resolve(imagePath), layout: presets.layouts[spec.layout.preset], finish_stack: finishStack(spec) });
  }
}

async function readSpecialSpec(file) { const absolute = path.resolve(file); return { spec: await readJson(absolute), baseDir: path.dirname(absolute) }; }
module.exports = { SpecialGfxPipeline, fingerprint, readSpecialSpec };
