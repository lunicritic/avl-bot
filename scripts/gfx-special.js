require("dotenv").config({ quiet: true });
const fs = require("fs/promises");
const path = require("path");
const { writeJson } = require("../src/gfx/io");
const { SpecialGfxPipeline, readSpecialSpec } = require("../src/gfx/special/pipeline");
const { applySafeRevision } = require("../src/gfx/special/revision");

function args(values) {
  const result = { command: values[0] || "help" };
  for (let index = 1; index < values.length; index++) {
    if (!values[index].startsWith("--")) continue;
    const key = values[index].slice(2).replace(/-/g, "_");
    const next = values[index + 1];
    if (!next || next.startsWith("--")) result[key] = true;
    else { result[key] = next; index++; }
  }
  return result;
}
function required(value, usage) { if (!value || value === true) throw new Error(usage); return value; }

async function main() {
  const options = args(process.argv.slice(2));
  if (["help", "--help"].includes(options.command)) {
    console.log(`AVL special GFX pipeline

  npm run gfx:special -- run --spec gfx/examples/special-team-vs-team.json --mode preview [--auto-revise] [--no-finish] [--output file.png]
  npm run gfx:special -- preview --spec spec.json [--auto-revise]
  npm run gfx:special -- final --spec spec.json [--auto-revise]
  npm run gfx:special -- evaluate --spec spec.json --image render.png [--output evaluation.json]
  npm run gfx:special -- revise --spec spec.json --evaluation evaluation.json --output revised.json

Preview builds at output.preview_scale. Final builds at output.width/output.height (3840x2160 by default).
The finishing pass is optional and never adds its internal name to the artwork.`);
    return;
  }
  const specFile = required(options.spec, "--spec is required.");
  const loaded = await readSpecialSpec(specFile);
  const pipeline = new SpecialGfxPipeline();
  if (["run", "preview", "final"].includes(options.command)) {
    const mode = options.command === "run" ? String(options.mode || "preview") : options.command;
    const result = await pipeline.run(loaded.spec, { baseDir: loaded.baseDir, mode, output: options.output,
      autoRevise: Boolean(options.auto_revise), finish: !options.no_finish });
    console.log(JSON.stringify({ ok: true, ...result }, null, 2));
    return;
  }
  if (options.command === "evaluate") {
    const image = required(options.image, "evaluate requires --image.");
    const evaluation = await pipeline.evaluate(loaded.spec, image, { baseDir: loaded.baseDir });
    if (options.output) await writeJson(path.resolve(options.output), evaluation);
    console.log(JSON.stringify({ ok: true, evaluation }, null, 2));
    return;
  }
  if (options.command === "revise") {
    const evaluationFile = required(options.evaluation, "revise requires --evaluation.");
    const output = path.resolve(required(options.output, "revise requires --output."));
    const evaluation = JSON.parse(await fs.readFile(path.resolve(evaluationFile), "utf8"));
    const revision = applySafeRevision(loaded.spec, evaluation.final_evaluation || evaluation.evaluation || evaluation);
    await writeJson(output, revision.spec);
    console.log(JSON.stringify({ ok: true, output, applied: revision.applied, ignored: revision.ignored, skipped_copy: revision.skipped_copy }, null, 2));
    return;
  }
  throw new Error(`Unknown special GFX command: ${options.command}`);
}

main().catch((error) => {
  console.error(JSON.stringify({ ok: false, error: { code: error.code || "SPECIAL_GFX_ERROR", message: error.message } }, null, 2));
  process.exitCode = 1;
});
