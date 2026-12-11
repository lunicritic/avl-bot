const fs = require("fs/promises");
const path = require("path");
const sharp = require("sharp");
const opentype = require("opentype.js");
const { hash } = require("../io");

function check(condition, message) { if (!condition) throw new Error(message); }
function hexAlpha(hex, alpha) { return { ...Object.fromEntries(["r", "g", "b"].map((key, index) => [key, parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16)])), alpha }; }
function pathData(outline) {
  const fields = { M: ["x", "y"], L: ["x", "y"], C: ["x1", "y1", "x2", "y2", "x", "y"], Q: ["x1", "y1", "x", "y"], Z: [] };
  return outline.commands.map((command) => command.type + fields[command.type].map((key) => {
    check(Number.isFinite(command[key]), "Invalid font outline coordinate.");
    return command[key].toFixed(3);
  }).join(" ")).join(" ");
}

async function loadFonts(spec) {
  const result = {};
  for (const [role, file] of Object.entries(spec.typography.fonts)) {
    let bytes;
    try { bytes = await fs.readFile(file); } catch { throw new Error(`Missing ${role} font: ${file}. No fallback is used.`); }
    try { result[role] = { font: opentype.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)), file, sha256: hash(bytes) }; }
    catch (error) { throw new Error(`Cannot parse ${role} font ${file}: ${error.message}`); }
  }
  return result;
}

function measure(font, text, size) {
  const bounds = font.getPath(text, 0, 0, size).getBoundingBox();
  return { width: Math.max(1, bounds.x2 - bounds.x1), height: Math.max(1, bounds.y2 - bounds.y1), bounds };
}

function wrap(font, text, size, maxWidth, maxLines) {
  const words = text.trim().split(/\s+/), lines = [];
  for (const word of words) {
    const candidate = lines.length ? `${lines.at(-1)} ${word}` : word;
    if (!lines.length || measure(font, candidate, size).width <= maxWidth) {
      if (lines.length) lines[lines.length - 1] = candidate; else lines.push(candidate);
    } else if (lines.length < maxLines) lines.push(word);
    else lines[lines.length - 1] = `${lines.at(-1)} ${word}`;
  }
  return lines;
}

function outlinedText({ font, text, x, y, size, maxWidth, maxHeight, maxLines = 3, fill, align = "left", lineGap = 0.9, opacity = 1 }) {
  let actual = size, lines = wrap(font, text, actual, maxWidth, maxLines);
  const dimensions = () => ({ width: Math.max(...lines.map((line) => measure(font, line, actual).width)), height: actual * (1 + lineGap * (lines.length - 1)) });
  while ((dimensions().width > maxWidth || dimensions().height > maxHeight) && actual > 12) {
    actual *= 0.96; lines = wrap(font, text, actual, maxWidth, maxLines);
  }
  const paths = lines.map((line, index) => {
    for (const character of line) check(character === " " || font.charToGlyphIndex(character), `Font has no glyph for ${JSON.stringify(character)}.`);
    const bounds = font.getPath(line, 0, 0, actual).getBoundingBox();
    const lineX = align === "center" ? x + (maxWidth - (bounds.x2 - bounds.x1)) / 2 - bounds.x1 : x - bounds.x1;
    const baseline = y + actual * (0.76 + index * lineGap) - bounds.y1 - (bounds.y2 - bounds.y1);
    return `<path fill="${fill}" opacity="${opacity}" d="${pathData(font.getPath(line, lineX, baseline, actual))}"/>`;
  });
  return { svg: paths.join(""), size: actual, lines };
}

function shapes(spec, layout, width, height) {
  const p = spec.palette, info = Math.round(layout.info_width * width);
  const split = spec.layout.preset === "split_duel";
  return `${spec.background ? "" : `<rect width="${width}" height="${height}" fill="${p.background}"/>`}
    ${spec.background ? "" : split ? `<path d="M0 0H${width * 0.54}L${width * 0.46} ${height}H0Z" fill="${p.primary}"/><path d="M${width * 0.54} 0H${width}V${height}H${width * 0.46}Z" fill="${p.secondary}"/>`
      : `<rect x="${info}" width="${width - info}" height="${height}" fill="${p.surface}"/>`}
    <path d="M${info} 0L${Math.max(0, info - width * 0.025)} ${height}" stroke="${p.primary}" stroke-width="${Math.max(3, width * 0.005)}" opacity="0.85"/>
    <circle cx="${width * 0.09}" cy="${height * 0.06}" r="${height * 0.18}" fill="none" stroke="${p.secondary}" stroke-width="${Math.max(2, width * 0.002)}" opacity="0.45"/>`;
}

async function containLayer(file, zone, player, canvas) {
  const meta = await sharp(file).metadata();
  check(meta.width && meta.height, `Cannot read subject dimensions: ${file}`);
  const [zx, zy, zw, zh] = zone, scale = player.scale ?? 1;
  const targetW = zw * canvas.width * scale, targetH = zh * canvas.height * scale;
  const ratio = Math.min(targetW / meta.width, targetH / meta.height);
  const width = Math.max(1, Math.round(meta.width * ratio)), height = Math.max(1, Math.round(meta.height * ratio));
  const left = Math.round((zx + zw / 2 + (player.offset?.[0] ?? 0)) * canvas.width - width / 2);
  const top = Math.round((zy + zh + (player.offset?.[1] ?? 0)) * canvas.height - height);
  const input = await sharp(file).resize(width, height, { fit: "fill" }).png().toBuffer();
  return { input, left: Math.max(-width + 1, Math.min(canvas.width - 1, left)), top: Math.max(-height + 1, Math.min(canvas.height - 1, top)), width, height };
}

async function fitLogo(file, box) {
  const [left, top, width, height] = box;
  const input = await sharp(file).resize({ width, height, fit: "contain", withoutEnlargement: false }).png().toBuffer();
  return { input, left, top };
}

async function composeBase(spec, layout, output, dimensions) {
  const { width, height } = dimensions;
  const fonts = await loadFonts(spec);
  const scale = width / spec.output.width;
  const layers = [];
  if (spec.background) layers.push({ input: await sharp(spec.background).resize(width, height, { fit: "cover" }).png().toBuffer(), left: 0, top: 0 });
  const watermark = outlinedText({ font: fonts.headline.font, text: spec.metadata.round || spec.metadata.stage || "SPECIAL", x: width * 0.03, y: height * 0.69,
    size: height * 0.5, maxWidth: width * 0.4, maxHeight: height * 0.45, maxLines: 1, fill: spec.palette.secondary, opacity: 0.13 }).svg;
  layers.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${shapes(spec, layout, width, height)}${watermark}</svg>`), left: 0, top: 0 });
  const subjectLayers = [];
  for (let index = 0; index < Math.min(spec.players.length, layout.subject_zones.length); index++) {
    const player = structuredClone(spec.players[index]);
    const overlap = spec.layout.subject_overlap ?? 0;
    const direction = index === 0 ? 1 : index === 1 ? -1 : 0;
    player.offset = [(player.offset?.[0] ?? 0) + overlap * 0.12 * direction, player.offset?.[1] ?? 0];
    const layer = await containLayer(player.subject, layout.subject_zones[index], player, dimensions);
    subjectLayers.push({ input: layer.input, left: layer.left, top: layer.top, focus: player.focus ?? 0.5, index });
  }
  subjectLayers.sort((a, b) => a.focus - b.focus || a.index - b.index);
  layers.push(...subjectLayers.map(({ input, left, top }) => ({ input, left, top })));

  const [hx, hy, hw, hh] = layout.headline_box.map((value, index) => value * (index % 2 ? height : width));
  const typeScale = (spec.layout.headline_scale ?? 1) * scale;
  const paths = [];
  if (spec.copy.eyebrow) paths.push(outlinedText({ font: fonts.body.font, text: spec.copy.eyebrow.toUpperCase(), x: hx, y: Math.max(height * 0.03, hy - height * 0.055),
    size: spec.typography.sizes.label * scale, maxWidth: hw, maxHeight: height * 0.05, maxLines: 1, fill: spec.palette.primary }).svg);
  paths.push(outlinedText({ font: fonts.headline.font, text: spec.copy.headline.toUpperCase(), x: hx, y: hy,
    size: spec.typography.sizes.headline * typeScale, maxWidth: hw, maxHeight: hh, maxLines: 3, fill: spec.palette.ink, lineGap: 0.76 }).svg);
  const [cx, cy, cw, ch] = layout.copy_box.map((value, index) => value * (index % 2 ? height : width));
  let cursor = cy;
  if (spec.copy.subheadline) {
    paths.push(outlinedText({ font: fonts.body.font, text: spec.copy.subheadline.toUpperCase(), x: cx, y: cursor,
      size: spec.typography.sizes.subheadline * scale, maxWidth: cw, maxHeight: ch * 0.3, maxLines: 2, fill: spec.palette.primary, lineGap: 0.9 }).svg);
    cursor += spec.typography.sizes.subheadline * scale * 1.25;
  }
  for (const line of spec.copy.editorial_lines) {
    paths.push(outlinedText({ font: fonts.body.font, text: line, x: cx, y: cursor,
      size: spec.typography.sizes.body * scale, maxWidth: cw, maxHeight: ch * 0.2, maxLines: 2, fill: spec.palette.ink }).svg);
    cursor += spec.typography.sizes.body * scale * 1.3;
  }
  if (spec.copy.footer) paths.push(outlinedText({ font: fonts.body.font, text: spec.copy.footer.toUpperCase(), x: cx, y: Math.min(height * 0.92, cy + ch - spec.typography.sizes.label * scale),
    size: spec.typography.sizes.label * scale, maxWidth: cw, maxHeight: ch * 0.15, maxLines: 1, fill: spec.palette.ink }).svg);

  if (spec.layout.show_team_rows !== false && spec.teams.length) {
    const rowX = Math.round(width * 0.045), rowY = Math.round(height * 0.71), logoSize = Math.round(height * 0.062);
    for (const [index, team] of spec.teams.entries()) {
      const y = rowY + index * Math.round(height * 0.085);
      layers.push(await fitLogo(team.logo, [rowX, y, logoSize, logoSize]));
      paths.push(outlinedText({ font: fonts.headline.font, text: team.name.toUpperCase(), x: rowX + logoSize + width * 0.018, y,
        size: spec.typography.sizes.subheadline * scale, maxWidth: width * 0.27, maxHeight: logoSize, maxLines: 1, fill: index ? spec.palette.secondary : spec.palette.ink }).svg);
    }
  }
  const label = [spec.metadata.league, spec.metadata.season, spec.metadata.stage, spec.metadata.round].filter(Boolean).join("  /  ");
  if (label) paths.push(outlinedText({ font: fonts.body.font, text: label.toUpperCase(), x: width * 0.045, y: height * 0.055,
    size: spec.typography.sizes.label * scale, maxWidth: width * 0.33, maxHeight: height * 0.05, maxLines: 1, fill: spec.palette.ink }).svg);
  layers.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${paths.join("")}</svg>`), left: 0, top: 0 });

  await fs.mkdir(path.dirname(output), { recursive: true });
  const base = sharp({ create: { width, height, channels: 4, background: hexAlpha(spec.palette.background, 1) } }).composite(layers);
  await base.png({ compressionLevel: 7 }).toFile(output);
  return { image_path: path.resolve(output), width, height, fonts: Object.fromEntries(Object.entries(fonts).map(([key, value]) => [key, { path: value.file, sha256: value.sha256 }])) };
}

module.exports = { composeBase, containLayer, loadFonts, outlinedText };
