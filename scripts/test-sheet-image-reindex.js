const assert = require("assert/strict");
const { imageCells } = require("./reindex-sheet-images");

const url = "https://cdn.discordapp.com/attachments/123/456/flag.png?ex=old";
const formula = `=HYPERLINK("https://example.com", IMAGE("${url}", 1))`;
assert.deepEqual(imageCells({ sheets: [{ properties: { title: "TEAM'S" }, data: [{
  startRow: 10, startColumn: 26, rowData: [{ values: [
    { userEnteredValue: { formulaValue: formula } },
    { userEnteredValue: { stringValue: "A player" } },
    { userEnteredValue: { formulaValue: '=IMAGE("https://example.com/a.png")' } }
  ] }]
}] }] }), [{ range: "'TEAM''S'!AA11", formula, url, error: undefined }]);
assert.deepEqual(imageCells({ sheets: [] }), []);
console.log("Sheet image re-index tests passed.");
