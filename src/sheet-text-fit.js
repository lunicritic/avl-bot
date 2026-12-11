const path = require("path");
const sharp = require("sharp");

const cache = new Map();
const sizeOverrides = JSON.parse(process.env.SHEET_FONT_OVERRIDES_JSON || "{}");
const FONT_FILES = {
  Tomorrow: path.join(__dirname, "..", "assets", "sheet-fonts", "Tomorrow-Regular.ttf"),
  Karla: path.join(__dirname, "..", "assets", "sheet-fonts", "Karla.ttf")
};

async function textWidth(text, family, size, bold = false) {
  if (!text) return 0;
  const key = JSON.stringify([text, family, size, bold]);
  if (cache.has(key)) return cache.get(key);
  const escaped = String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const info = await sharp({ text: { text: escaped,
    font: `${family}${bold ? " Bold" : ""} ${size}`, fontfile: FONT_FILES[family], dpi: 96 } }).metadata();
  // Leave room for browser font rendering/kerning differences and whitespace.
  const width = info.width + 2;
  if (cache.size >= 2048) cache.clear();
  cache.set(key, width);
  return width;
}

async function fittedFontSize(text, width, { family, maximum, bold = false, padding = 2 }) {
  // An operator may supply display-specific overrides for their own spreadsheet.
  const configured = sizeOverrides[family]?.[String(text).toUpperCase()];
  if (Number.isInteger(configured) && configured > 0 && configured <= maximum) return configured;
  const available = Math.max(1, width - padding);
  for (let size = maximum; size > 1; size--) {
    if (await textWidth(text, family, size, bold) <= available) return size;
  }
  return 1;
}

function cellWidth(sheet, row, col, fallback) {
  const merge = sheet.merges?.find((range) => row >= range.startRowIndex && row < range.endRowIndex &&
    col >= range.startColumnIndex && col < range.endColumnIndex);
  const start = merge?.startColumnIndex ?? col;
  const end = merge?.endColumnIndex ?? col + 1;
  let total = 0;
  for (let index = start; index < end; index++) {
    const grid = sheet.data?.find((entry) => index >= (entry.startColumn || 0) &&
      index < (entry.startColumn || 0) + (entry.columnMetadata?.length || 0));
    const size = grid?.columnMetadata?.[index - (grid.startColumn || 0)]?.pixelSize;
    if (!Number.isFinite(size)) return fallback;
    total += size;
  }
  return total;
}

module.exports = { cellWidth, fittedFontSize, textWidth };
