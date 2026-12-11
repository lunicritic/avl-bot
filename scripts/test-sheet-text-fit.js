process.env.SHEET_FONT_OVERRIDES_JSON = JSON.stringify({ Karla: { 'SAMPLE MEMBER': 8 } });
const assert = require("assert/strict");
const { cellWidth, fittedFontSize, textWidth } = require("../src/sheet-text-fit");
(async () => {
  const sheet = { merges: [{ startRowIndex: 7, endRowIndex: 8, startColumnIndex: 10, endColumnIndex: 15 }],
    data: [{ startColumn: 10, columnMetadata: [30, 2, 120, 2, 30].map((pixelSize) => ({ pixelSize })) }] };
  assert.equal(cellWidth(sheet, 7, 10, 999), 184);
  assert.equal(cellWidth(sheet, 10, 12, 999), 120);
  assert.equal(cellWidth({}, 0, 0, 120), 120);
  for (const [text, width, family, maximum, bold, padding] of [
    ["WIDE EXAMPLE CLUB ".repeat(3), 184, "Tomorrow", 14, false, 4],
    ["EXAMPLE VOLLEYBALL ACADEMY ".repeat(2), 184, "Tomorrow", 14, false, 4],
    ["W".repeat(20), 120, "Karla", 10, true, 10]
  ]) {
    const size = await fittedFontSize(text, width, { family, maximum, bold, padding });
    assert(size < maximum);
    assert(await textWidth(text, family, size, bold) <= width - padding);
  }
  const options = { family: "Tomorrow", maximum: 14 };
  for (const label of ["Sample Academy", "Example Club", "Demonstration Team"]) {
    const limit = await textWidth(label, "Tomorrow", 12) + 2;
    assert.equal(await fittedFontSize(label, limit, options), 12);
    assert(await fittedFontSize(label, limit + 50, options) >= 12);
  }
  assert.equal(await fittedFontSize("Demo", 184, options), 14);
  assert.equal(await fittedFontSize("Sample Member", 120, { family: "Karla", maximum: 10, padding: 10 }), 8);
  assert.equal(await fittedFontSize("", 120, { family: "Karla", maximum: 10 }), 10);
  assert(await textWidth("WWW", "Tomorrow", 14) > await textWidth("III", "Tomorrow", 14));
  console.log("Measured spreadsheet text fitting and merged cell width tests passed.");
})().catch((error) => { console.error(error); process.exitCode = 1; });
