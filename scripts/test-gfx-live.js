const { logger: adminLogger, safeErrorMessage: adminError } = require("../src/safe-logger");
if (process.argv.includes("--help")) { console.log("node scripts/test-gfx-live.js MATCH_ID (opt-in inspection and rendering; requires configured Roblox/league data and GFX_TEST_FONT)"); process.exit(0); }
// Opt-in real production test. Reads league state and external avatars; writes
// only local artifacts. No publishing, Roblox equip calls or database mutations.
require("dotenv").config({ path: process.env.DOTENV_CONFIG_PATH || ".env", quiet: true });
const assert = require("assert/strict");
const fs = require("fs/promises");
const path = require("path");
const { performance } = require("perf_hooks");
const { createGfxTools } = require("../src/gfx");
const { ROOT, writeJson } = require("../src/gfx/io");

async function main() {
  const matchId = process.argv[2];
  if (!matchId) throw new Error("Usage: npm run test:gfx:live -- MATCH_ID (set GFX_TEST_FONT to a local TTF/OTF).");
  if (!process.env.ROBLOX_API_KEY) throw new Error("ROBLOX_API_KEY is required for the live test.");
  if (!process.env.GFX_TEST_FONT) throw new Error("GFX_TEST_FONT must name a local TTF/OTF for the typography test.");
  const font = path.resolve(process.env.GFX_TEST_FONT);
  await fs.access(font);
  const workDir = path.resolve(process.env.GFX_WORK_DIR || path.join(ROOT, ".gfx"));
  const sceneId = `live-${Date.now()}`;
  const directory = path.join(workDir, sceneId);
  const gfx = createGfxTools();
  const timings = {};
  async function step(name, fn) {
    const started = performance.now();
    const result = await fn();
    timings[name] = Math.round(performance.now() - started);
    await writeJson(path.join(directory, `${name}.json`), result);
    console.log(JSON.stringify({ step: name, elapsed_ms: timings[name], status: result.status || "complete", image_path: result.image_path }));
    return result;
  }
  const context = await step("context", () => gfx.get_gfx_context({ match_id: matchId }));
  const assets = await step("assets", () => gfx.resolve_gfx_assets({ match_id: matchId }));
  if (context.teams.length !== 2 || context.teams.some((team) => !team?.captain?.roblox_user_id)) {
    throw new Error("Live test requires two resolved teams with Roblox-linked captains.");
  }
  const subjects = [], logos = [];
  for (let i = 0; i < 2; i++) {
    const player = context.teams[i].captain;
    const subject = await step(`subject-${i}`, () => gfx.prepare_gfx_subject({ player: player.id }));
    if (subject.status !== "ready") throw new Error(`${player.roblox_username}: ${subject.reason}`);
    assert(subject.controls.includes("head") && subject.controls.includes("torso"));
    const cached = await step(`cache-hit-${i}`, () => gfx.prepare_gfx_subject({ player: player.id }));
    assert.equal(cached.cached, true);
    assert.equal(cached.manifest_path, subject.manifest_path);
    const team = assets.teams.find((entry) => entry.team_id === context.teams[i].id);
    const logo = team?.assets.find((entry) => entry.kind === "logo" && entry.source === "league_documents.teams");
    if (!logo) throw new Error(`No current logo for ${context.teams[i].name}; refusing a stale archived substitute.`);
    logos.push(await step(`logo-${i}`, () => gfx.materialize_gfx_asset({ asset: logo })));
    subjects.push({ id: `player-${i}`, manifest_path: subject.manifest_path, side: i ? "right" : "left", pose: "hero",
      transform: { position: [i ? 1.15 : -1.15, 0, 0] } });
  }
  const spec = { schema_version: 1, id: sceneId, composition: "two_player_editorial", subjects,
    camera: { preset: "low", position: [0, -9, 1.3], target: [0, 0, 1.65], lens: 48 },
    lighting: { preset: "dramatic_playoff", colours: context.teams.map((team) => team.hex_color || team.brick_hex), strength: 1 },
    environment: { preset: "studio", colour: "#10141E" },
    render: { width: 1600, height: 1000, preview_scale: 0.5, preview_samples: 16, final_samples: 64 },
    notes: "Real avatar production test; inspect retained preview/final images before approving artwork." };
  const scene = await step("scene", () => gfx.build_scene({ scene_spec: spec }));
  await step("preview", () => gfx.render_preview({ scene_id: sceneId }));
  const revision = { scene_id: sceneId, expected_revision: scene.revision,
    set: { camera: { lens: 43 }, lighting: { strength: 0.8 } },
    subjects: subjects.map((subject, i) => ({ id: subject.id, pose: { preset: "hero", bones: { head: [0, i ? 12 : -12, i ? 4 : -4] } } })) };
  await writeJson(path.join(directory, "revision-input.json"), revision);
  await step("revision", () => gfx.revise_scene({ revision_spec: revision }));
  await step("revised-preview", () => gfx.render_preview({ scene_id: sceneId }));
  const final = await step("final", () => gfx.render_final({ scene_id: sceneId }));
  assert.equal(final.width, 1600);
  assert.equal(final.revision, 2);
  const layers = [
    { type: "text", text: `${context.league}  /  SEASON ${context.season.season_roman || context.season.id}`, font, font_size: 24, position: [800, 36], anchor: "mt", colour: "#BEC8DB" },
    { type: "text", text: context.match.stage_type.replaceAll("_", " ").toUpperCase(), font, font_size: 66, position: [800, 72], anchor: "mt", colour: "#FFFFFF" },
    { type: "text", text: `ROUND ${context.match.round_number}   /   ${context.match.series_type}`, font, font_size: 22, position: [800, 154], anchor: "mt", colour: "#9BAAC5" }
  ];
  for (let i = 0; i < 2; i++) {
    const x = i ? 1200 : 400;
    layers.push({ type: "image", path: logos[i].path, position: [x - 200, 865], size: [70, 70] },
      { type: "text", text: context.teams[i].name.toUpperCase(), font, font_size: 36, position: [x + 10, 868], anchor: "mt", colour: "#FFFFFF" },
      { type: "text", text: context.teams[i].captain.roblox_username, font, font_size: 22, position: [x + 10, 918], anchor: "mt", colour: "#B5C2D8" });
  }
  layers.push({ type: "text", text: "AVATAR PRODUCTION TEST  /  CURRENT ROBLOX OUTFITS", font, font_size: 14, position: [800, 974], anchor: "mt", colour: "#77849B" });
  const postprocess = { input: final.image_path, effects: [{ type: "glow", radius: 7, amount: 0.1 }, { type: "sharpen", radius: 1.1, amount: 0.4 }], layers, format: "png" };
  await writeJson(path.join(directory, "postprocess-input.json"), postprocess);
  const exported = await step("export", () => gfx.postprocess({ postprocess_spec: postprocess }));
  const png = await fs.readFile(exported.image_path);
  assert.equal(png.subarray(1, 4).toString(), "PNG");
  assert.equal(exported.width, 1600);
  const report = { passed: true, directory, match_id: context.match.id,
    players: context.teams.map((team) => team.captain.roblox_username), timings_ms: timings, final: exported.image_path,
    visual_review_required: true, limitations: "Rigid R15 parts; expressions are baked by Roblox's 3D provider. Not a universal skinned avatar converter." };
  await writeJson(path.join(directory, "report.json"), report);
  console.log(JSON.stringify(report, null, 2));
}

main().catch((error) => { adminLogger.error(adminError(error)); process.exitCode = 1; })
  .finally(() => require("../src/database").closePool());
