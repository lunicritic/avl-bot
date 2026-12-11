const { isDiscordAttachmentUrl } = require("./team-icon-archive");

function column(index) {
  let result = "";
  for (let n = index + 1; n; n = Math.floor((n - 1) / 26)) result = String.fromCharCode(65 + (n - 1) % 26) + result;
  return result;
}

function imageCells(spreadsheet, acceptsUrl = isDiscordAttachmentUrl) {
  const cells = [];
  for (const sheet of spreadsheet.sheets || []) {
    for (const block of sheet.data || []) {
      for (const [r, row] of (block.rowData || []).entries()) {
        for (const [c, cell] of (row.values || []).entries()) {
          const formula = cell.userEnteredValue?.formulaValue;
          const match = formula?.match(/\bIMAGE\s*\(\s*"([^"]+)"/i);
          if (!match || !acceptsUrl(match[1])) continue;
          cells.push({
            range: `'${sheet.properties.title.replace(/'/g, "''")}'!${column((block.startColumn || 0) + c)}${(block.startRow || 0) + r + 1}`,
            formula, url: match[1], error: cell.effectiveValue?.errorValue
          });
        }
      }
    }
  }
  return cells;
}

module.exports = { imageCells };
