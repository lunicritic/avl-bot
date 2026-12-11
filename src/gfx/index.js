const fs = require("fs/promises");
const path = require("path");
const { ROOT, Downloader, runProcess } = require("./io");
const { getGfxContext, readGfxDocuments, resolvePlayer } = require("./context");
const { AssetRegistry } = require("./assets");
const { AvatarService } = require("./avatar");
const { Production, blenderRunner } = require("./production");
const { SpecialGfxPipeline } = require("./special/pipeline");
const { applySafeRevision } = require("./special/revision");

const string = { type: "string" };
const object = { type: "object" };
const revisionFields = { scene_id: string, expected_revision: { type: "integer", minimum: 1 } };
const definitions = {
  get_gfx_context: ["Fresh read-only match, roster, branding, progression and history context.", { match_id: string }, ["match_id"]],
  resolve_team_assets: ["Current team colours/logos plus registered assets; team accepts AVL id or exact name.", { team: string, season_id: string }, ["team"]],
  resolve_player_assets: ["Resolve an AVL player and registered player assets.", { player: string }, ["player"]],
  resolve_gfx_assets: ["Resolve league, round, team and previous GFX assets for a match.", { match_id: string }, ["match_id"]],
  list_gfx_assets: ["Filter registry by kind, tag, season_id, team_id or person_id.", { filter: object }, []],
  materialize_gfx_asset: ["Resolve a registry id or descriptor to a local/cached file.", { asset: { oneOf: [string, object] } }, ["asset"]],
  inspect_gfx_avatar: ["Fetch current avatar metadata and appearance hash without a 3D API key.", { player: string }, ["player"]],
  prepare_gfx_subject: ["Fetch/cache current avatar, import and validate a poseable Blender subject; may return fallback_required.",
    { player: string, source: { type: "object", properties: { path: string, avatar_hash: string }, required: ["path", "avatar_hash"], additionalProperties: false }, rig_map: object, cache_items: { type: "boolean" }, refresh: { type: "boolean" } }, ["player"]],
  build_scene: ["Build an immutable Blender scene from a scene_spec. See gfx/examples/scene.json.", { scene_spec: object }, ["scene_spec"]],
  create_gfx_scene: ["Alias for build_scene; subjects may be empty for environment setup.", { scene_spec: object }, ["scene_spec"]],
  get_scene: ["Read scene spec, revision and saved Blender path.", { scene_id: string }, ["scene_id"]],
  revise_scene: ["Apply validated small changes with optimistic revision checking. See gfx/examples/revision.json.", { revision_spec: object }, ["revision_spec"]],
  import_gfx_subject: ["Add a prepared subject and rebuild the scene.", { ...revisionFields, subject: object }, [...Object.keys(revisionFields), "subject"]],
  apply_pose: ["Apply neutral/hero/challenge or explicit bone Euler degrees to one subject.", { ...revisionFields, subject_id: string, pose: { oneOf: [string, object] } }, [...Object.keys(revisionFields), "subject_id", "pose"]],
  set_subject_transform: ["Change position (metres), rotation (degrees) or uniform scale.", { ...revisionFields, subject_id: string, transform: object }, [...Object.keys(revisionFields), "subject_id", "transform"]],
  set_camera: ["Set low/eye_level/portrait preset or explicit camera values.", { ...revisionFields, camera: object }, [...Object.keys(revisionFields), "camera"]],
  set_lighting: ["Set dramatic_playoff/studio lighting, two hex colours and strength.", { ...revisionFields, lighting: object }, [...Object.keys(revisionFields), "lighting"]],
  load_environment: ["Set studio, transparent or local HDRI environment.", { ...revisionFields, environment: object }, [...Object.keys(revisionFields), "environment"]],
  add_team_branding: ["Append textured logo planes to the scene; use local paths from materialize_gfx_asset.", { ...revisionFields, branding: { type: "array", items: object } }, [...Object.keys(revisionFields), "branding"]],
  render_preview: ["Render a reduced-resolution/sample PNG from the saved scene.", { scene_id: string }, ["scene_id"]],
  render_final: ["Render a full-resolution/sample PNG from the saved scene.", { scene_id: string }, ["scene_id"]],
  save_scene: ["Return the scene already durably saved by build/revise; every change autosaves.", { scene_id: string }, ["scene_id"]],
  postprocess: ["Composite, blur/glow/sharpen, overlay logos/text and export. See gfx/examples/postprocess.json.", { postprocess_spec: object }, ["postprocess_spec"]],
  run_special_gfx: ["Compose, evaluate, optionally revise, finish and export a special editorial GFX from one structured spec.",
    { special_gfx_spec: object, mode: { type: "string" }, output: string, auto_revise: { type: "boolean" }, finish: { type: "boolean" } }, ["special_gfx_spec"]],
  evaluate_special_gfx: ["Evaluate an existing special GFX with structured art-direction and copy heuristics.",
    { special_gfx_spec: object, image_path: string }, ["special_gfx_spec", "image_path"]],
  revise_special_gfx: ["Apply only safe mechanical patches from a special-GFX evaluation; editorial copy remains for review.",
    { special_gfx_spec: object, evaluation: object }, ["special_gfx_spec", "evaluation"]],
  doctor: ["Check local Blender/Pillow and report configured authentication without revealing keys.", {}, []]
};
const TOOL_CATALOG = Object.entries(definitions).map(([name, [description, properties, required]]) => ({
  name, description, input_schema: { type: "object", properties, required, additionalProperties: false }
}));

function validateArguments(schema, value, label) {
  if (schema.oneOf) {
    if (schema.oneOf.some((option) => { try { validateArguments(option, value, label); return true; } catch { return false; } })) return;
    throw new Error(`Invalid ${label}.`);
  }
  if (schema.type === "object") {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} must be an object.`);
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) if (!(key in schema.properties)) throw new Error(`Unknown argument ${label}.${key}`);
    }
    for (const key of schema.required || []) if (!(key in value)) throw new Error(`Missing ${label}.${key}`);
    for (const [key, field] of Object.entries(schema.properties || {})) if (key in value) validateArguments(field, value[key], `${label}.${key}`);
  } else if (schema.type === "array") {
    if (!Array.isArray(value)) throw new Error(`${label} must be an array.`);
    value.forEach((item) => validateArguments(schema.items, item, label));
  } else if (schema.type === "integer") {
    if (!Number.isInteger(value) || value < (schema.minimum ?? -Infinity)) throw new Error(`${label} must be a valid integer.`);
  } else if (typeof value !== schema.type || (schema.type === "string" && !value.trim())) throw new Error(`Invalid ${label}.`);
}

function createGfxTools(options = {}) {
  const root = path.resolve(options.root || ROOT);
  const workDir = path.resolve(options.workDir || process.env.GFX_WORK_DIR || path.join(ROOT, ".gfx"));
  const cacheDir = path.resolve(options.cacheDir || process.env.GFX_CACHE_DIR || path.join(workDir, "cache"));
  const downloader = options.downloader || new Downloader();
  const blender = options.blender || blenderRunner(options);
  const production = new Production({ workDir, blender, python: options.python, run: options.run });
  const special = new SpecialGfxPipeline({ workDir });
  const assets = new AssetRegistry({ root: options.root || ROOT,
    registryPath: options.registryPath || process.env.GFX_ASSET_REGISTRY, downloader, cacheDir });
  const avatars = new AvatarService({ downloader, cacheDir, blender, apiKey: options.apiKey, assetApiKey: options.assetApiKey });
  const read = options.read || (() => readGfxDocuments({ documentsDir: options.documentsDir || process.env.GFX_DOCUMENTS_DIR }));
  const tools = {
    async get_gfx_context({ match_id }) { return getGfxContext(await read(), match_id); },
    async resolve_team_assets({ team, season_id }) { return assets.resolveTeam(await read(), team, season_id); },
    async resolve_player_assets({ player }) { return assets.resolvePlayer(await read(), player); },
    async resolve_gfx_assets({ match_id }) { const data = await read(); return assets.resolveMatch(data, getGfxContext(data, match_id)); },
    async list_gfx_assets({ filter }) { return assets.list(filter); },
    async materialize_gfx_asset({ asset }) { return assets.materialize(asset); },
    async inspect_gfx_avatar({ player }) { return avatars.inspect(resolvePlayer(await read(), player)); },
    async prepare_gfx_subject({ player, ...settings }) { return avatars.prepare(resolvePlayer(await read(), player), settings); },
    async build_scene({ scene_spec }) { return production.build(scene_spec); },
    async get_scene({ scene_id }) { return production.getScene(scene_id); },
    async revise_scene({ revision_spec }) { return production.revise(revision_spec); },
    async import_gfx_subject({ scene_id, expected_revision, subject }) { return production.revise({ scene_id, expected_revision, add_subjects: [subject] }); },
    async apply_pose({ scene_id, expected_revision, subject_id, pose }) { return production.revise({ scene_id, expected_revision, subjects: [{ id: subject_id, pose }] }); },
    async set_subject_transform({ scene_id, expected_revision, subject_id, transform }) { return production.revise({ scene_id, expected_revision, subjects: [{ id: subject_id, transform }] }); },
    async add_team_branding({ scene_id, expected_revision, branding }) {
      const record = await production.getScene(scene_id);
      return production.revise({ scene_id, expected_revision, set: { branding: [...record.spec.branding, ...branding] } });
    },
    async render_preview({ scene_id }) { return production.render(scene_id, "preview"); },
    async render_final({ scene_id }) { return production.render(scene_id, "final"); },
    async postprocess({ postprocess_spec }) { return production.postprocess(postprocess_spec); },
    async run_special_gfx({ special_gfx_spec, mode = "preview", output, auto_revise = false, finish = true }) {
      return special.run(special_gfx_spec, { baseDir: root, mode, output, autoRevise: auto_revise, finish });
    },
    async evaluate_special_gfx({ special_gfx_spec, image_path }) {
      return special.evaluate(special_gfx_spec, image_path, { baseDir: root });
    },
    async revise_special_gfx({ special_gfx_spec, evaluation }) {
      return applySafeRevision(special_gfx_spec, evaluation.final_evaluation || evaluation.evaluation || evaluation);
    },
    async doctor() {
      const checks = {};
      for (const [name, executable, args] of [
        ["blender", options.executable || process.env.BLENDER_BIN || "blender", ["--background", "--version"]],
        ["pillow", options.python || process.env.GFX_PYTHON || "python", ["-c", "import PIL; print(PIL.__version__)"]]
      ]) {
        try { checks[name] = { available: true, version: (await (options.run || runProcess)(executable, args)).trim().split(/\r?\n/)[0] }; }
        catch (error) { checks[name] = { available: false, reason: error.message }; }
      }
      await fs.mkdir(workDir, { recursive: true });
      return { ...checks, work_dir: workDir, registry: assets.registryPath,
        context_source: options.documentsDir || process.env.GFX_DOCUMENTS_DIR || "PostgreSQL league_documents (read-only)",
        roblox_auth: { method: "Open Cloud API key", configured: Boolean(avatars.apiKey), required_scope: "thumbnail:read",
          optional_raw_assets_configured: Boolean(avatars.assetApiKey), optional_raw_assets_scope: "legacy-asset:manage" } };
    }
  };
  for (const [name, field] of [["set_camera", "camera"], ["set_lighting", "lighting"], ["load_environment", "environment"]]) {
    tools[name] = async ({ scene_id, expected_revision, [field]: value }) => production.revise({ scene_id, expected_revision, set: { [field]: value } });
  }
  tools.create_gfx_scene = tools.build_scene;
  tools.save_scene = tools.get_scene;
  return Object.fromEntries(Object.entries(tools).map(([name, fn]) => [name, async (args = {}) => {
    validateArguments(TOOL_CATALOG.find((tool) => tool.name === name).input_schema, args, name);
    return fn(args);
  }]));
}

module.exports = { TOOL_CATALOG, createGfxTools };
