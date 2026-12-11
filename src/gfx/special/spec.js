const path = require("path");
const presets = require("./presets.json");
const { safeId } = require("../io");

const GRAPHIC_TYPES = ["team_vs_team", "playoff_feature", "potw", "player_feature"];
const COPY_KEYS = ["eyebrow", "headline", "subheadline", "editorial_lines", "footer"];
const EFFECT_KEYS = ["enabled", "preset", "stack", "texture"];
const OUTPUT_KEYS = ["width", "height", "preview_scale", "format", "quality"];
const BLEND_MODES = ["over", "multiply", "screen", "overlay", "darken", "lighten", "colour-dodge", "colour-burn", "hard-light", "soft-light", "difference", "exclusion", "add", "saturate"];

function plain(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} must be an object.`);
  return value;
}
function only(value, allowed, label) {
  plain(value, label);
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw new Error(`Unknown ${label} field: ${key}`);
}
function string(value, label, max = 200) {
  if (typeof value !== "string" || !value.trim() || value.length > max || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)) {
    throw new Error(`${label} must be nonempty text (max ${max} characters).`);
  }
}
function number(value, min, max, label) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) throw new Error(`${label} must be ${min}–${max}.`);
}
function colour(value, label) {
  if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`${label} must be #RRGGBB.`);
}
function asset(value, label) { string(value, label, 1024); }
function optionalString(value, label, max) { if (value != null) string(value, label, max); }

function validateEffect(effect, label) {
  only(effect, ["type", "amount", "radius", "size", "seed", "colour", "blend", "position", "path", "opacity"], label);
  string(effect.type, `${label}.type`, 40);
  if (!["colour_overlay", "additive_wash", "grain", "vignette", "glow", "texture", "sharpen"].includes(effect.type)) throw new Error(`Unsupported ${label}.type: ${effect.type}.`);
  if (effect.amount != null) number(effect.amount, 0, 2, `${label}.amount`);
  if (effect.opacity != null) number(effect.opacity, 0, 1, `${label}.opacity`);
  if (effect.radius != null) number(effect.radius, 0, 200, `${label}.radius`);
  if (effect.size != null) number(effect.size, 0.25, 16, `${label}.size`);
  if (effect.seed != null && !Number.isInteger(effect.seed)) throw new Error(`${label}.seed must be an integer.`);
  if (effect.colour != null) {
    if (String(effect.colour).startsWith("@") && !["@background", "@surface", "@ink", "@primary", "@secondary"].includes(effect.colour)) throw new Error(`Unknown ${label}.colour token: ${effect.colour}.`);
    if (!String(effect.colour).startsWith("@")) colour(effect.colour, `${label}.colour`);
  }
  if (effect.position != null) {
    if (!Array.isArray(effect.position) || effect.position.length !== 2) throw new Error(`${label}.position requires [x, y].`);
    effect.position.forEach((item) => number(item, 0, 1, `${label}.position`));
  }
  if (effect.path != null) asset(effect.path, `${label}.path`);
  if (effect.blend != null) {
    string(effect.blend, `${label}.blend`, 30);
    if (!BLEND_MODES.includes(effect.blend)) {
      throw new Error(`Unsupported ${label}.blend: ${effect.blend}.`);
    }
  }
  if (["colour_overlay", "additive_wash"].includes(effect.type) && effect.colour == null) throw new Error(`${label}.colour is required for ${effect.type}.`);
  if (["colour_overlay", "additive_wash", "grain", "vignette", "glow", "sharpen"].includes(effect.type) && effect.amount == null) throw new Error(`${label}.amount is required for ${effect.type}.`);
  if (["glow", "sharpen"].includes(effect.type) && effect.radius == null) throw new Error(`${label}.radius is required for ${effect.type}.`);
  if (effect.type === "texture" && effect.path == null) throw new Error(`${label}.path is required for texture.`);
}

function normalizeSpecialSpec(input, { baseDir = process.cwd() } = {}) {
  const spec = structuredClone(input);
  only(spec, ["schema_version", "id", "graphic_type", "metadata", "teams", "players", "palette", "copy", "layout", "typography", "effects", "output", "background", "reference", "notes"], "special_gfx_spec");
  if (spec.schema_version !== 1) throw new Error("special_gfx_spec.schema_version must be 1.");
  safeId(spec.id);
  if (!GRAPHIC_TYPES.includes(spec.graphic_type)) throw new Error(`graphic_type must be one of: ${GRAPHIC_TYPES.join(", ")}.`);
  spec.metadata ??= {};
  only(spec.metadata, ["league", "season", "stage", "round", "region", "match_number", "date", "series"], "metadata");
  for (const [key, value] of Object.entries(spec.metadata)) optionalString(value, `metadata.${key}`, 100);

  spec.teams ??= [];
  if (!Array.isArray(spec.teams) || spec.teams.length > 2) throw new Error("teams must contain at most two entries.");
  for (const [index, team] of spec.teams.entries()) {
    only(team, ["name", "short_name", "colour", "logo"], `teams[${index}]`);
    string(team.name, `teams[${index}].name`, 80); optionalString(team.short_name, `teams[${index}].short_name`, 20);
    colour(team.colour, `teams[${index}].colour`); asset(team.logo, `teams[${index}].logo`);
  }
  const requiresTeams = ["team_vs_team", "playoff_feature"].includes(spec.graphic_type);
  if (requiresTeams && spec.teams.length !== 2) throw new Error(`${spec.graphic_type} requires exactly two teams.`);

  spec.players ??= [];
  if (!Array.isArray(spec.players) || spec.players.length < 1 || spec.players.length > 4) throw new Error("players must contain 1–4 subjects.");
  for (const [index, player] of spec.players.entries()) {
    only(player, ["name", "username", "team", "subject", "scale", "offset", "focus"], `players[${index}]`);
    string(player.name, `players[${index}].name`, 80); optionalString(player.username, `players[${index}].username`, 80);
    optionalString(player.team, `players[${index}].team`, 80); asset(player.subject, `players[${index}].subject`);
    if (player.scale != null) number(player.scale, 0.5, 2, `players[${index}].scale`);
    if (player.offset != null) {
      if (!Array.isArray(player.offset) || player.offset.length !== 2) throw new Error(`players[${index}].offset requires [x, y].`);
      player.offset.forEach((item) => number(item, -0.5, 0.5, `players[${index}].offset`));
    }
    if (player.focus != null) number(player.focus, 0, 1, `players[${index}].focus`);
  }
  if (["potw", "player_feature"].includes(spec.graphic_type) && spec.players.length !== 1) throw new Error(`${spec.graphic_type} requires one player.`);

  spec.palette ??= {};
  spec.palette = { background: "#F4F3EE", surface: "#D9DEE5", ink: "#101217", primary: spec.teams[0]?.colour || "#17366E",
    secondary: spec.teams[1]?.colour || "#8A9AB8", ...spec.palette };
  only(spec.palette, ["background", "surface", "ink", "primary", "secondary"], "palette");
  for (const [key, value] of Object.entries(spec.palette)) colour(value, `palette.${key}`);

  spec.copy ??= {};
  only(spec.copy, COPY_KEYS, "copy");
  string(spec.copy.headline, "copy.headline", 100);
  for (const key of ["eyebrow", "subheadline", "footer"]) optionalString(spec.copy[key], `copy.${key}`, 180);
  spec.copy.editorial_lines ??= [];
  if (!Array.isArray(spec.copy.editorial_lines) || spec.copy.editorial_lines.length > 4) throw new Error("copy.editorial_lines must contain at most four lines.");
  spec.copy.editorial_lines.forEach((line, index) => string(line, `copy.editorial_lines[${index}]`, 120));
  const visibleText = [...Object.values(spec.metadata), ...spec.teams.flatMap((team) => [team.name, team.short_name]),
    spec.copy.eyebrow, spec.copy.headline, spec.copy.subheadline, ...spec.copy.editorial_lines, spec.copy.footer].filter(Boolean).join(" ");
  if (/\bcrit\s+special\b/i.test(visibleText)) throw new Error("The internal finishing-pass label cannot be used as visible artwork text.");

  const defaultLayout = ["potw", "player_feature"].includes(spec.graphic_type) ? "player_spotlight" : "editorial_split";
  spec.layout = { preset: defaultLayout, ...spec.layout };
  only(spec.layout, ["preset", "headline_scale", "subject_overlap", "show_team_rows"], "layout");
  if (!presets.layouts[spec.layout.preset]) throw new Error(`Unknown special layout preset: ${spec.layout.preset}.`);
  if (spec.players.length > presets.layouts[spec.layout.preset].subject_zones.length) throw new Error(`${spec.layout.preset} supports at most ${presets.layouts[spec.layout.preset].subject_zones.length} subjects.`);
  if (spec.layout.headline_scale != null) number(spec.layout.headline_scale, 0.65, 1.35, "layout.headline_scale");
  if (spec.layout.subject_overlap != null) number(spec.layout.subject_overlap, 0, 0.5, "layout.subject_overlap");
  if (spec.layout.show_team_rows != null && typeof spec.layout.show_team_rows !== "boolean") throw new Error("layout.show_team_rows must be boolean.");

  spec.typography ??= {};
  spec.typography = { fonts: {}, sizes: {}, ...spec.typography };
  only(spec.typography, ["fonts", "sizes"], "typography");
  only(spec.typography.fonts, ["headline", "body"], "typography.fonts");
  for (const role of ["headline", "body"]) string(spec.typography.fonts[role], `typography.fonts.${role}`, 1024);
  only(spec.typography.sizes, ["headline", "subheadline", "body", "label"], "typography.sizes");
  spec.typography.sizes = { headline: 270, subheadline: 74, body: 42, label: 32, ...spec.typography.sizes };
  for (const [role, value] of Object.entries(spec.typography.sizes)) number(value, 12, 600, `typography.sizes.${role}`);

  spec.effects = { enabled: true, preset: "editorial_clean", stack: [], ...spec.effects };
  only(spec.effects, EFFECT_KEYS, "effects");
  if (typeof spec.effects.enabled !== "boolean") throw new Error("effects.enabled must be boolean.");
  if (!presets.finishes[spec.effects.preset]) throw new Error(`Unknown finish preset: ${spec.effects.preset}.`);
  if (!Array.isArray(spec.effects.stack) || spec.effects.stack.length > 20) throw new Error("effects.stack must contain at most 20 entries.");
  spec.effects.stack.forEach((effect, index) => validateEffect(effect, `effects.stack[${index}]`));
  if (spec.effects.texture != null) {
    only(spec.effects.texture, ["path", "opacity", "blend"], "effects.texture"); asset(spec.effects.texture.path, "effects.texture.path");
    number(spec.effects.texture.opacity ?? 0.12, 0, 1, "effects.texture.opacity");
    if (spec.effects.texture.blend != null && !BLEND_MODES.includes(spec.effects.texture.blend)) throw new Error(`Unsupported effects.texture.blend: ${spec.effects.texture.blend}.`);
  }

  spec.output = { width: 3840, height: 2160, preview_scale: 0.25, format: "png", quality: 95, ...spec.output };
  only(spec.output, OUTPUT_KEYS, "output");
  for (const key of ["width", "height"]) {
    number(spec.output[key], 320, 8192, `output.${key}`);
    if (!Number.isInteger(spec.output[key])) throw new Error(`output.${key} must be an integer.`);
  }
  if (spec.output.width * 9 !== spec.output.height * 16) throw new Error("Special GFX output must be 16:9.");
  number(spec.output.preview_scale, 0.1, 1, "output.preview_scale");
  if (!["png", "jpeg", "webp"].includes(spec.output.format)) throw new Error("output.format must be png, jpeg or webp.");
  number(spec.output.quality, 1, 100, "output.quality");
  if (spec.background != null) asset(spec.background, "background");
  if (spec.reference != null) {
    only(spec.reference, ["path", "notes"], "reference"); asset(spec.reference.path, "reference.path");
    optionalString(spec.reference.notes, "reference.notes", 600);
  }
  optionalString(spec.notes, "notes", 1000);

  const resolve = (value) => {
    if (value.startsWith("env:")) {
      const env = value.slice(4); const found = process.env[env];
      if (!found) throw new Error(`Missing font environment variable ${env}. No font fallback is used.`);
      return path.resolve(found);
    }
    if (value.startsWith("local:")) {
      const filename = value.slice(6);
      const roots = [process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Microsoft/Windows/Fonts"), process.env.WINDIR && path.join(process.env.WINDIR, "Fonts")].filter(Boolean);
      const fs = require("fs");
      const found = roots.map((root) => path.join(root, filename)).find((file) => fs.existsSync(file));
      if (!found) throw new Error(`Missing local font ${filename}. Set a direct path or env:VARIABLE. No font fallback is used.`);
      return found;
    }
    return path.resolve(baseDir, value);
  };
  spec.typography.fonts = Object.fromEntries(Object.entries(spec.typography.fonts).map(([key, value]) => [key, resolve(value)]));
  for (const team of spec.teams) team.logo = path.resolve(baseDir, team.logo);
  for (const player of spec.players) player.subject = path.resolve(baseDir, player.subject);
  if (spec.background) spec.background = path.resolve(baseDir, spec.background);
  if (spec.reference) spec.reference.path = path.resolve(baseDir, spec.reference.path);
  if (spec.effects.texture) spec.effects.texture.path = path.resolve(baseDir, spec.effects.texture.path);
  for (const effect of spec.effects.stack) if (effect.path) effect.path = path.resolve(baseDir, effect.path);
  return spec;
}

function finishStack(spec) {
  if (!spec.effects.enabled) return [];
  const palette = spec.palette;
  const resolve = (effect) => ({ ...effect, ...(typeof effect.colour === "string" && effect.colour.startsWith("@") ? { colour: palette[effect.colour.slice(1)] } : {}) });
  const stack = [...presets.finishes[spec.effects.preset], ...spec.effects.stack].map(resolve);
  if (spec.effects.texture) stack.splice(Math.max(0, stack.length - 1), 0, { type: "texture", ...spec.effects.texture });
  return stack;
}

module.exports = { GRAPHIC_TYPES, finishStack, normalizeSpecialSpec, presets };
