const fs = require("fs/promises");
const path = require("path");
const sharp = require("sharp");

function colour(value) { return { r: parseInt(value.slice(1, 3), 16), g: parseInt(value.slice(3, 5), 16), b: parseInt(value.slice(5, 7), 16) }; }
function rng(seed) { let value = seed >>> 0; return () => { value += 0x6D2B79F5; let t = value; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
async function overlay(width, height, background) { return sharp({ create: { width, height, channels: 4, background } }).png().toBuffer(); }
async function withOpacity(input, amount) {
  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 3; i < data.length; i += 4) data[i] = Math.round(data[i] * amount);
  return sharp(data, { raw: info }).png().toBuffer();
}

async function radial(width, height, effect, dark = false) {
  const pixels = Buffer.alloc(width * height * 4), centerX = (effect.position?.[0] ?? 0.5) * width, centerY = (effect.position?.[1] ?? 0.5) * height;
  const radius = (effect.radius ?? 0.7) * Math.max(width, height), rgb = dark ? { r: 0, g: 0, b: 0 } : colour(effect.colour);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const distance = Math.hypot(x - centerX, y - centerY) / radius;
    const strength = dark ? Math.max(0, Math.min(1, (distance - 0.35) / 0.65)) : Math.max(0, 1 - distance);
    const i = (y * width + x) * 4; pixels[i] = rgb.r; pixels[i + 1] = rgb.g; pixels[i + 2] = rgb.b; pixels[i + 3] = Math.round(255 * strength * effect.amount);
  }
  return sharp(pixels, { raw: { width, height, channels: 4 } }).png().toBuffer();
}

async function applyFinish(input, stack, output, options = {}) {
  const meta = await sharp(input).metadata(), width = meta.width, height = meta.height;
  let image = sharp(input).ensureAlpha();
  for (const effect of stack) {
    if (effect.type === "colour_overlay") {
      image = image.composite([{ input: await overlay(width, height, { ...colour(effect.colour), alpha: effect.amount }), blend: effect.blend || "soft-light" }]);
    } else if (effect.type === "additive_wash") {
      image = image.composite([{ input: await radial(width, height, effect), blend: "screen" }]);
    } else if (effect.type === "vignette") {
      image = image.composite([{ input: await radial(width, height, effect, true), blend: "multiply" }]);
    } else if (effect.type === "glow") {
      const current = await image.clone().png().toBuffer();
      const glow = await sharp(current).blur(Math.max(0.3, effect.radius)).modulate({ brightness: 1 + effect.amount }).png().toBuffer();
      image = sharp(current).composite([{ input: await withOpacity(glow, Math.min(1, effect.amount)), blend: "screen" }]);
    } else if (effect.type === "grain") {
      const scale = Math.max(1, effect.size || 1), noiseW = Math.ceil(width / scale), noiseH = Math.ceil(height / scale), random = rng(effect.seed ?? 904);
      const pixels = Buffer.alloc(noiseW * noiseH * 4);
      for (let i = 0; i < pixels.length; i += 4) { const value = Math.round(96 + random() * 64); pixels[i] = pixels[i + 1] = pixels[i + 2] = value; pixels[i + 3] = Math.round(255 * effect.amount); }
      const noise = await sharp(pixels, { raw: { width: noiseW, height: noiseH, channels: 4 } }).resize(width, height, { kernel: "nearest" }).png().toBuffer();
      image = image.composite([{ input: noise, blend: "soft-light" }]);
    } else if (effect.type === "texture") {
      const texture = await sharp(effect.path).resize(width, height, { fit: "cover" }).ensureAlpha().png().toBuffer();
      image = image.composite([{ input: await withOpacity(texture, effect.opacity ?? 0.12), blend: effect.blend || "overlay" }]);
    } else if (effect.type === "sharpen") {
      image = image.sharpen({ sigma: Math.max(0.01, effect.radius), m1: effect.amount });
    } else throw new Error(`Unsupported special finish effect: ${effect.type}`);
  }
  await fs.mkdir(path.dirname(output), { recursive: true });
  const format = options.format || "png", quality = options.quality || 95;
  if (format === "jpeg") image = image.flatten({ background: "black" }).jpeg({ quality, chromaSubsampling: "4:4:4" });
  else if (format === "webp") image = image.webp({ quality });
  else image = image.png({ compressionLevel: 9 });
  await image.toFile(output);
  return { image_path: path.resolve(output), width, height, format, effects_applied: stack };
}

module.exports = { applyFinish, radial, rng };
