require("dotenv").config({ quiet: true });
const fs = require("fs/promises");
const path = require("path");

function parseArgs(argv) {
  const out = { command: argv[0] || "help" };
  for (let i = 1; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith("--")) continue;
    const key = token.slice(2).replace(/-/g, "_");
    const next = argv[i + 1];
    if (!next || next.startsWith("--")) out[key] = true;
    else { out[key] = next; i++; }
  }
  return out;
}

function slug(value) {
  return String(value || "gfx").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "gfx";
}

async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, `${JSON.stringify(value, null, 2)}\n`);
}

async function readJson(file) {
  return JSON.parse(await fs.readFile(path.resolve(file), "utf8"));
}

function teamColour(team, fallback) {
  const value = team?.hex_color || team?.brick_hex;
  return /^#[0-9a-f]{6}$/i.test(String(value || "")) ? value : fallback;
}

function requireReady(subject, label) {
  if (subject?.status === "ready") return subject;
  const reason = subject?.reason || subject?.code || "subject preparation failed";
  throw new Error(`${label} is not Blender-ready: ${reason}`);
}

async function runLocalIterations({ args, tools, context, runDir, scene, preview }) {
  const { LocalGfxDirector } = require("../src/gfx/director");
  const iterations = Math.max(1, Math.min(5, Number(args.iterations || 2)));
  const director = new LocalGfxDirector();
  const history = [];
  let currentScene = scene;
  let currentPreview = preview;

  for (let i = 1; i <= iterations; i++) {
    console.error(`[gfx] local AI pass ${i}/${iterations}...`);
    const directed = await director.revise({
      context,
      scene: currentScene,
      preview: currentPreview,
      reference: args.reference ? path.resolve(args.reference) : null
    });
    await writeJson(path.join(runDir, `local-director-${i}.json`), directed);
    const revised = await tools.revise_scene({ revision_spec: directed.revision });
    const nextPreview = await tools.render_preview({ scene_id: revised.scene_id });
    await writeJson(path.join(runDir, `scene-v${revised.revision}.json`), revised);
    await writeJson(path.join(runDir, `preview-v${revised.revision}.json`), nextPreview);
    history.push({ pass: i, director: directed, scene: revised, preview: nextPreview });
    currentScene = revised;
    currentPreview = nextPreview;
  }

  return { scene: currentScene, preview: currentPreview, history };
}

async function makeRun(args, tools) {
  if (!args.match) throw new Error("Usage: npm run gfx:run -- make --match <match-id> [--reference image] [--local-ai] [--iterations 2] [--final]");

  const context = await tools.get_gfx_context({ match_id: args.match });
  const teams = (context.teams || []).filter(Boolean);
  if (teams.length !== 2) throw new Error("This runner currently expects a two-team match.");
  const captains = teams.map((team) => team.captain).filter(Boolean);
  if (captains.length !== 2) throw new Error("Both teams need a resolvable captain for the default runner path.");

  const runId = `${slug(context.match?.reference_id || context.match?.id || args.match)}-${Date.now()}`;
  const baseWorkDir = path.resolve(process.env.GFX_WORK_DIR || ".gfx");
  const runDir = path.join(baseWorkDir, "runs", runId);
  await fs.mkdir(runDir, { recursive: true });

  console.error("[gfx] resolving AVL context/assets...");
  const assets = await tools.resolve_gfx_assets({ match_id: args.match });
  console.error("[gfx] preparing current Roblox captain avatars...");
  const [subjectA, subjectB] = await Promise.all(captains.map((captain) => tools.prepare_gfx_subject({ player: captain.id })));
  requireReady(subjectA, captains[0].display_name || captains[0].roblox_username || "Player A");
  requireReady(subjectB, captains[1].display_name || captains[1].roblox_username || "Player B");

  await writeJson(path.join(runDir, "gfx_context.json"), context);
  await writeJson(path.join(runDir, "gfx_assets.json"), assets);
  await writeJson(path.join(runDir, "subjects.json"), [subjectA, subjectB]);

  let sceneSpec;
  if (args.scene) {
    const loaded = await readJson(args.scene);
    sceneSpec = loaded.scene_spec || loaded;
    sceneSpec = structuredClone(sceneSpec);
    sceneSpec.id = runId;
    sceneSpec.subjects = [
      { id: "player-a", manifest_path: subjectA.manifest_path, side: "left", pose: "hero" },
      { id: "player-b", manifest_path: subjectB.manifest_path, side: "right", pose: "challenge" }
    ];
    if (args.reference) sceneSpec.reference = { path: path.resolve(args.reference), notes: "Loose visual reference; factual match data comes from AVL context." };
  } else {
    sceneSpec = {
      schema_version: 1,
      id: runId,
      composition: "two_player_editorial",
      subjects: [
        { id: "player-a", manifest_path: subjectA.manifest_path, side: "left", pose: "hero" },
        { id: "player-b", manifest_path: subjectB.manifest_path, side: "right", pose: "challenge" }
      ],
      camera: { preset: "low" },
      lighting: { preset: "dramatic_playoff", colours: [teamColour(teams[0], "#2575FF"), teamColour(teams[1], "#FF354F")] },
      environment: { preset: "studio", colour: "#121620" },
      render: { width: 3840, height: 2160, preview_scale: 0.25, preview_samples: 16, final_samples: 96 },
      ...(args.reference ? { reference: { path: path.resolve(args.reference), notes: "Loose visual reference; factual match data comes from AVL context." } } : {}),
      notes: "Deterministic runner baseline. Directing models may revise composition, pose, camera and lighting after inspecting previews."
    };
  }

  await writeJson(path.join(runDir, "scene_spec.json"), sceneSpec);
  console.error("[gfx] building Blender baseline scene...");
  let scene = await tools.build_scene({ scene_spec: sceneSpec });
  let preview = await tools.render_preview({ scene_id: sceneSpec.id });
  await writeJson(path.join(runDir, "scene.json"), scene);
  await writeJson(path.join(runDir, "preview.json"), preview);

  const modelRequest = {
    purpose: "art_direction_and_revision",
    instruction: "Inspect the reference (if present), AVL context and rendered preview. Return only a valid revision_spec for this existing scene. Prefer a small number of high-value visual changes. Do not change factual matchup data.",
    scene_id: sceneSpec.id,
    expected_revision: scene.revision,
    files: {
      reference: args.reference ? path.resolve(args.reference) : null,
      preview,
      context: path.join(runDir, "gfx_context.json"),
      assets: path.join(runDir, "gfx_assets.json"),
      scene_spec: path.join(runDir, "scene_spec.json")
    }
  };
  await writeJson(path.join(runDir, "model_request.json"), modelRequest);

  let localAi = null;
  if (args.local_ai) {
    localAi = await runLocalIterations({ args, tools, context, runDir, scene, preview });
    scene = localAi.scene;
    preview = localAi.preview;
  }

  let final = null;
  if (args.final) {
    console.error("[gfx] rendering final...");
    final = await tools.render_final({ scene_id: scene.scene_id || sceneSpec.id });
    await writeJson(path.join(runDir, "final.json"), final);
  }

  return {
    run_id: runId,
    run_dir: runDir,
    scene_id: scene.scene_id || sceneSpec.id,
    revision: scene.revision,
    preview,
    final,
    local_ai_passes: localAi?.history?.length || 0,
    model_request: path.join(runDir, "model_request.json")
  };
}

async function reviseRun(args, tools) {
  if (!args.spec) throw new Error("Usage: npm run gfx:run -- revise --spec <revision.json> [--final]");
  const revision = await readJson(args.spec);
  const result = await tools.revise_scene({ revision_spec: revision.revision_spec || revision });
  const preview = await tools.render_preview({ scene_id: (revision.revision_spec || revision).scene_id });
  const final = args.final ? await tools.render_final({ scene_id: (revision.revision_spec || revision).scene_id }) : null;
  return { scene: result, preview, final };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.command === "template") {
    if (!args.spec || args.spec === true) throw new Error("Usage: npm run gfx:run -- template --spec card.json [--output card.png] [--compare reference.png]");
    const { renderSpecFile } = require("../src/gfx/templates/classic_matchcard_v1/renderer");
    const result = await renderSpecFile(args.spec, {
      ...(args.output ? { output: path.resolve(args.output) } : {}),
      ...(args.compare ? { reference: path.resolve(args.compare) } : {})
    });
    console.log(JSON.stringify({ ok: true, ...result }, null, 2));
    return;
  }
  if (args.command === "help" || args.command === "--help") {
    console.log("Deterministic 2D template:\n  npm run gfx:run -- template --spec card.json [--output card.png] [--compare reference.png]\n");
    console.log(`AVL local GFX runner\n\n  npm run gfx:run -- make --match <match-id> [--reference ref.png] [--scene scene.json] [--local-ai] [--iterations 2] [--final]\n  npm run gfx:run -- revise --spec revision.json [--final]\n\n--local-ai calls the LM Studio server on localhost for short visual revision passes while retrieval/avatar/Blender work stays local and deterministic.\nDefault LM Studio URL: http://localhost:1234/v1`);
    return;
  }
  const { createGfxTools } = require("../src/gfx");
  const tools = createGfxTools();
  const result = args.command === "make" ? await makeRun(args, tools)
    : args.command === "revise" ? await reviseRun(args, tools)
    : (() => { throw new Error(`Unknown command: ${args.command}`); })();
  console.log(JSON.stringify({ ok: true, ...result }, null, 2));
}

main().catch((error) => {
  console.error(JSON.stringify({ ok: false, error: { code: error.code || "GFX_RUNNER_ERROR", message: error.message } }, null, 2));
  process.exitCode = 1;
}).finally(() => {
  // The deterministic template path never loads database/Discord/Blender modules.
  const database = require.cache[require.resolve("../src/database")];
  return database?.exports.closePool();
});
