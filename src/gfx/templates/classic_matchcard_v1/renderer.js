const fs = require("fs/promises");
const path = require("path");
const sharp = require("sharp");
const opentype = require("opentype.js");
const config = require("./config.json");
const { hash, readJson, writeJson } = require("../../io");

const asset = (name) => path.join(__dirname, config.assets_dir, name);
const rgb = (hex) => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
const rawOptions = (width, height) => ({ raw: { width, height, channels: 4 } });
function check(condition, message) { if (!condition) throw new Error(message); }

function validateSpec(spec) {
  check(spec?.template === config.id, `template must be ${config.id}`);
  const { width, height } = spec.canvas || {};
  check(Number.isInteger(width) && Number.isInteger(height) && width >= config.canvas.width &&
    height >= config.canvas.height && width <= config.canvas.width * config.canvas.max_scale &&
    width * config.canvas.height === height * config.canvas.width, "canvas must be 16:9, from 1920x1080 to 3840x2160");
  const text = (value, label, max = 160) => check(typeof value === "string" && value.trim().length > 0 &&
    value.length <= max && !/[\r\n\x00-\x1f]/.test(value), `${label} must be nonempty single-line text (max ${max} characters)`);
  for (const side of ["left", "right"]) {
    const team = spec[side];
    check(team && typeof team === "object", `${side} is required`);
    text(team.team, `${side}.team`, 80);
    check(/^#[0-9a-f]{6}$/i.test(team.color), `${side}.color must be #RRGGBB`);
    for (const field of ["logo", "subject"]) text(team[field], `${side}.${field}`, 1024);
    if (team.subject_transform !== undefined) {
      const t = team.subject_transform;
      check(t && typeof t === "object" && !Array.isArray(t), `${side}.subject_transform must be an object`);
      check(Object.keys(t).every((key) => ["scale", "offset_x", "offset_y"].includes(key)), "Unknown subject transform key");
      const { min_scale: min, max_scale: max, max_offset: offset } = config.transforms;
      check(Number.isFinite(t.scale ?? 1) && (t.scale ?? 1) >= min && (t.scale ?? 1) <= max, `subject scale must be ${min}–${max}`);
      for (const key of ["offset_x", "offset_y"]) check(Number.isFinite(t[key] ?? 0) && Math.abs(t[key] ?? 0) <= offset, `${key} must be within ±${offset} canonical pixels`);
    }
  }
  check(spec.match && typeof spec.match === "object", "match is required");
  for (const key of ["region", "round_label", "league_line"]) text(spec.match[key], `match.${key}`);
  check(Number.isInteger(spec.match.match_number) && spec.match.match_number > 0 && spec.match.match_number <= 9999, "match.match_number must be 1–9999");
  if (spec.fonts !== undefined) {
    check(spec.fonts && typeof spec.fonts === "object" && !Array.isArray(spec.fonts), "fonts must be an object");
    for (const [role, file] of Object.entries(spec.fonts)) {
      check(Object.hasOwn(config.fonts, role), `Unknown font role: ${role}`);
      text(file, `fonts.${role}`, 1024);
    }
  }
  return spec;
}

async function loadFonts(overrides = {}, env = process.env, baseDir = process.cwd()) {
  const loaded = {};
  for (const [role, expected] of Object.entries(config.fonts)) {
    const explicit = overrides[role] || env[expected.env];
    const candidates = [explicit ? path.resolve(baseDir, explicit) : path.resolve(__dirname, expected.bundled)];
    let file;
    for (const candidate of candidates) {
      try { await fs.access(candidate); file = candidate; break; } catch { /* Try the next exact font file. */ }
    }
    check(file, `Missing font: ${expected.label}. Set ${expected.env} to its font file or provide fonts.${role}. No substitute is used.`);
    const bytes = await fs.readFile(file);
    const font = opentype.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    const names = Object.values(font.names).flatMap((platform) => Object.values(platform.postScriptName || {}));
    check(names.includes(expected.postscript_name), `Wrong font for ${role}: expected ${expected.label} (${expected.postscript_name}) at ${file}`);
    loaded[role] = { font, sha256: hash(bytes), file };
  }
  return loaded;
}

// Paint.NET blends full source colors, then interpolates with effective alpha.
// Sharp's Porter-Duff "add" adds premultiplied colors and is NOT equivalent.
// The destination is opaque, starting at Background/Team Colours.
function blendOpaque(destination, source, mode = "normal", opacity = 255) {
  check(destination.length === source.length, "Layer dimensions differ");
  check(["normal", "multiply", "overlay", "additive"].includes(mode), `Unsupported blend mode: ${mode}`);
  for (let i = 0; i < destination.length; i += 4) {
    const alpha = Math.round(source[i + 3] * opacity / 255);
    if (!alpha) continue;
    for (let c = 0; c < 3; c++) {
      const b = destination[i + c], s = source[i + c];
      const blended = mode === "normal" ? s : mode === "multiply" ? Math.round(b * s / 255) :
        mode === "additive" ? Math.min(255, b + s) :
          b < 128 ? Math.round(2 * b * s / 255) : 255 - Math.round(2 * (255 - b) * (255 - s) / 255);
      destination[i + c] = Math.floor((b * (255 - alpha) + blended * alpha) / 255);
    }
    destination[i + 3] = 255;
  }
  return destination;
}

async function readLayer(file, width, height) {
  return sharp(file).resize(width, height, { fit: "fill" }).ensureAlpha().raw().toBuffer();
}

async function background(spec) {
  const { width, height } = config.canvas;
  const pixels = await readLayer(asset(config.background.asset), width, height);
  const ratios = Object.fromEntries(["left", "right"].map((side) => [side,
    rgb(spec[side].color).map((v, c) => v / rgb(config.background.reference_colors[side])[c])
  ]));
  for (let y = 0; y < height; y++) {
    const split = config.background.split_top_x + y / (height - 1) * (config.background.split_bottom_x - config.background.split_top_x);
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (pixels[i] >= config.background.preserve_white_threshold && pixels[i + 1] >= config.background.preserve_white_threshold && pixels[i + 2] >= config.background.preserve_white_threshold) continue;
      const ratio = ratios[x < split ? "left" : "right"];
      for (let c = 0; c < 3; c++) pixels[i + c] = Math.round(Math.min(255, pixels[i + c] * ratio[c]));
    }
  }
  return sharp(pixels, rawOptions(width, height)).resize(spec.canvas.width, spec.canvas.height).raw().toBuffer();
}

async function placedImage(file, box, transform, canvas, silhouette = false, subject = false) {
  const meta = await sharp(file).metadata();
  check(meta.format === "png", `Expected PNG: ${file}`);
  check(!subject || meta.hasAlpha, `Subject PNG must have transparency: ${file}`);
  const scale = canvas.width / config.canvas.width;
  const [x, y, w, h] = box;
  const fit = Math.min(w / meta.width, h / meta.height) * (transform.scale ?? 1);
  const rw = Math.max(1, Math.round(meta.width * fit * scale));
  const rh = Math.max(1, Math.round(meta.height * fit * scale));
  const left = Math.round((x + w / 2 + (transform.offset_x ?? 0)) * scale - rw / 2);
  const bottomAligned = subject && config.subject_alignment === "bottom";
  const top = Math.round((y + (bottomAligned ? h : h / 2) + (transform.offset_y ?? 0)) * scale - (bottomAligned ? rh : rh / 2));
  const pixels = await sharp(file).resize(rw, rh, { fit: "fill" }).ensureAlpha().raw().toBuffer();
  if (subject) {
    let visible = false, transparent = false;
    for (let i = 3; i < pixels.length; i += 4) { visible ||= pixels[i] > 0; transparent ||= pixels[i] < 255; }
    check(visible && transparent, `Subject PNG must contain visible artwork and transparency: ${file}`);
  }
  if (silhouette) for (let i = 0; i < pixels.length; i += 4) pixels.fill(255, i, i + 3);
  const result = Buffer.alloc(canvas.width * canvas.height * 4);
  const startX = Math.max(0, -left), endX = Math.min(rw, canvas.width - left);
  check(endX > startX && top < canvas.height && top + rh > 0, `Image transform places the image outside the canvas: ${file}`);
  for (let row = Math.max(0, -top); row < Math.min(rh, canvas.height - top); row++) {
    pixels.copy(result, ((row + top) * canvas.width + left + startX) * 4, (row * rw + startX) * 4, (row * rw + endX) * 4);
  }
  return result;
}

function textOutline(value, role, fonts) {
  const style = config.text[role];
  const { font } = fonts[style.font];
  for (const char of value) check(char === " " || font.charToGlyphIndex(char) !== 0, `Font ${config.fonts[style.font].label} has no glyph for ${JSON.stringify(char)}`);
  const measure = font.getPath(value, 0, 0, style.size).getBoundingBox();
  const size = style.size * Math.min(1, style.max_width / (measure.x2 - measure.x1));
  const bounds = font.getPath(value, 0, 0, size).getBoundingBox();
  const x = style.ink_center_x - (bounds.x1 + bounds.x2) / 2;
  const y = style.ink_top - bounds.y1;
  const outline = font.getPath(value, x, y, size);
  // Serialize directly: opentype 2's decimal rounding can emit NaN for coordinates
  // infinitesimally above an integer (e.g. the top of the OCE glyph).
  const fields = { M: ["x", "y"], L: ["x", "y"], C: ["x1", "y1", "x2", "y2", "x", "y"], Q: ["x1", "y1", "x", "y"], Z: [] };
  const data = outline.commands.map((cmd) => cmd.type + fields[cmd.type].map((key) => {
    check(Number.isFinite(cmd[key]), "Invalid font outline coordinate");
    return cmd[key].toFixed(4);
  }).join(" ")).join(" ");
  return `<path fill="${style.fill}" d="${data}"/>`;
}

function svg(paths, canvas) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${config.canvas.width} ${config.canvas.height}">${paths}</svg>`);
}

async function detailLayers(spec, fonts) {
  const { width, height } = spec.canvas;
  const values = { region: spec.match.region, left: spec.left.team, right: spec.right.team,
    round: config.round_format.replace("{round_label}", spec.match.round_label).replace("{match_number}", spec.match.match_number), league: spec.match.league_line };
  const paths = Object.fromEntries(Object.entries(values).map(([role, value]) => [role, textOutline(value, role, fonts)]));
  const details = await sharp(asset("details-static.png")).resize(width, height)
    .composite([{ input: svg(Object.values(paths).join(""), spec.canvas) }]).ensureAlpha().raw().toBuffer();
  const silhouette = Object.entries(paths).filter(([role]) => config.text[role].shadow).map(([, p]) => p.replace(/fill="[^"]+"/, 'fill="#000000"')).join("");
  const shadowSvg = svg(`<g opacity="${config.shadow.opacity}" transform="translate(${config.shadow.offset_x} ${config.shadow.offset_y})">${silhouette}</g>`, spec.canvas);
  const textShadow = await sharp(shadowSvg).blur(config.shadow.sigma * width / config.canvas.width).png().toBuffer();
  const shadow = await sharp(asset("shadow-static.png")).resize(width, height)
    .composite([{ input: textShadow }]).ensureAlpha().raw().toBuffer();
  return { details, shadow };
}

async function compare(png, reference, outputDir) {
  const actual = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = actual.info;
  const expected = await sharp(reference).resize(width, height).removeAlpha().raw().toBuffer();
  const difference = Buffer.alloc(expected.length);
  let sum = 0, square = 0;
  for (let i = 0; i < expected.length; i++) {
    const delta = Math.abs(expected[i] - actual.data[i]);
    sum += delta; square += delta * delta; difference[i] = Math.min(255, delta * 4);
  }
  await fs.mkdir(outputDir, { recursive: true });
  const diff = path.join(outputDir, "difference-x4.png");
  const sideBySide = path.join(outputDir, "comparison.png");
  await sharp(difference, { raw: { width, height, channels: 3 } }).png().toFile(diff);
  await sharp({ create: { width: width * 2, height, channels: 3, background: "white" } })
    .composite([{ input: await sharp(reference).resize(width, height).png().toBuffer(), left: 0, top: 0 }, { input: png, left: width, top: 0 }]).png().toFile(sideBySide);
  const metrics = { mean_absolute_error: sum / expected.length, rmse: Math.sqrt(square / expected.length), range: 255,
    comparison: sideBySide, difference: diff, order: "reference left; generated right", difference_gain: 4 };
  await writeJson(path.join(outputDir, "comparison.json"), metrics);
  return metrics;
}

async function renderTemplate(spec, { baseDir = process.cwd(), output = path.resolve(".gfx/classic-matchcard.png"), reference, comparisonDir } = {}) {
  validateSpec(spec);
  const fonts = await loadFonts(spec.fonts, process.env, baseDir);
  const { width, height } = spec.canvas;
  const details = await detailLayers(spec, fonts);
  const layers = { ...details, background: await background(spec) };
  for (const side of ["left", "right"]) {
    for (const kind of ["logo", "subject"]) {
      layers[`${side}_${kind}`] = await placedImage(path.resolve(baseDir, spec[side][kind]), config.anchors[side][kind],
        kind === "subject" ? spec[side].subject_transform || {} : {}, spec.canvas,
        kind === "logo" && config.logo_treatment === "white_silhouette", kind === "subject");
    }
  }
  const result = Buffer.from(layers.background);
  for (const layer of config.stack.slice(1)) {
    if (layer.visible === false) continue;
    const source = layer.asset ? await readLayer(asset(layer.asset), width, height) : layers[layer.source];
    blendOpaque(result, source, layer.blend, layer.opacity);
  }
  const png = await sharp(result, rawOptions(width, height)).removeAlpha().png({ compressionLevel: 9 }).toBuffer();
  await fs.mkdir(path.dirname(path.resolve(output)), { recursive: true });
  await fs.writeFile(output, png);
  const report = { template: config.id, output: path.resolve(output), canvas: spec.canvas, sha256: hash(png),
    fonts: Object.fromEntries(Object.entries(fonts).map(([key, f]) => [key, { file: f.file, sha256: f.sha256 }])) };
  if (reference) report.comparison = await compare(png, reference, comparisonDir || path.join(path.dirname(output), "comparison"));
  return report;
}

async function renderSpecFile(file, options = {}) {
  const absolute = path.resolve(file);
  return renderTemplate(await readJson(absolute), { ...options, baseDir: path.dirname(absolute) });
}

module.exports = { renderTemplate, renderSpecFile, validateSpec, loadFonts, blendOpaque, placedImage, config };
