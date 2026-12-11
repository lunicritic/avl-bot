const { logger: adminLogger, safeErrorMessage: adminError } = require("../src/safe-logger");
if (process.argv.includes("--help")) { console.log("node scripts/set-s4-roster-text-colour.js [--apply] (configured Season IV sheet layout)"); process.exit(0); }
require("dotenv").config({ quiet: true });
const assert = require("assert");
const { google } = require("googleapis");
const config = require("../src/config");
const { TEAM_LAYOUT_SLOTS } = require("../src/sheets");
const { ROSTER_PRESENT_TEXT_COLOR } = require("../src/team-sheet-projection");

async function main() {
  const auth = new google.auth.JWT({ email: config.googleSheets.clientEmail,
    key: config.googleSheets.privateKey.replace(/\\n/g, "\n"),
    scopes: ["https://www.googleapis.com/auth/spreadsheets"] });
  const sheets = google.sheets({ version: "v4", auth });
  const spreadsheetId = config.googleSheets.season4SpreadsheetId;
  const title = config.googleSheets.layoutTeamsTabName || "TEAMS";
  const metadata = await sheets.spreadsheets.get({ spreadsheetId, fields: "sheets.properties" });
  const sheetId = metadata.data.sheets.find((sheet) => sheet.properties.title === title)?.properties.sheetId;
  if (!Number.isInteger(sheetId)) throw new Error("The configured roster tab is unavailable.");
  const ranges = TEAM_LAYOUT_SLOTS.map((slot) => `'${title}'!${slot.rosterRange}`);
  const read = async () => (await sheets.spreadsheets.get({ spreadsheetId, ranges,
    includeGridData: true,
    fields: "sheets.data(startRow,startColumn,rowData.values(userEnteredValue,dataValidation,textFormatRuns,userEnteredFormat,effectiveFormat.textFormat))"
  })).data.sheets.flatMap((sheet) => sheet.data || []);
  const before = await read();
  const rgbColor = {
    red: parseInt(ROSTER_PRESENT_TEXT_COLOR.slice(1, 3), 16) / 255,
    green: parseInt(ROSTER_PRESENT_TEXT_COLOR.slice(3, 5), 16) / 255,
    blue: parseInt(ROSTER_PRESENT_TEXT_COLOR.slice(5, 7), 16) / 255
  };
  const requests = TEAM_LAYOUT_SLOTS.map((slot) => {
    const match = /^([A-Z]+)(\d+):[A-Z]+(\d+)$/.exec(slot.rosterRange);
    const column = match[1].charCodeAt(0) - 65;
    return { repeatCell: {
      range: { sheetId, startRowIndex: Number(match[2]) - 1, endRowIndex: Number(match[3]),
        startColumnIndex: column, endColumnIndex: column + 1 },
      cell: { userEnteredFormat: { textFormat: { foregroundColor: rgbColor,
        foregroundColorStyle: { rgbColor } } } },
      fields: "userEnteredFormat.textFormat.foregroundColor,userEnteredFormat.textFormat.foregroundColorStyle"
    } };
  });
  if (!process.argv.includes("--apply")) {
    console.log(JSON.stringify({ mode: "dry-run", spreadsheetId, ranges, colour: ROSTER_PRESENT_TEXT_COLOR }));
    return;
  }
  await sheets.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests } });
  const after = await read();
  const preserved = (grids) => grids.map((grid) => ({ startRow: grid.startRow,
    startColumn: grid.startColumn, rows: (grid.rowData || []).map((row) =>
      (row.values || []).map((cell) => {
        const result = JSON.parse(JSON.stringify(cell));
        delete result.effectiveFormat;
        if (result.userEnteredFormat?.textFormat) {
          delete result.userEnteredFormat.textFormat.foregroundColor;
          delete result.userEnteredFormat.textFormat.foregroundColorStyle;
          if (!Object.keys(result.userEnteredFormat.textFormat).length) delete result.userEnteredFormat.textFormat;
        }
        if (result.userEnteredFormat && !Object.keys(result.userEnteredFormat).length) delete result.userEnteredFormat;
        return result;
      })) }));
  assert.deepStrictEqual(preserved(after), preserved(before), "Roster values and other formatting must remain unchanged");
  let verified = 0;
  for (const grid of after) for (const row of grid.rowData || []) for (const cell of row.values || []) {
    const color = cell.effectiveFormat?.textFormat?.foregroundColorStyle?.rgbColor ||
      cell.effectiveFormat?.textFormat?.foregroundColor;
    for (const channel of ["red", "green", "blue"]) {
      assert(Math.abs((color?.[channel] || 0) - rgbColor[channel]) < 0.00001, "Roster colour verification failed");
    }
    verified += 1;
  }
  assert.strictEqual(verified, 104);
  console.log(JSON.stringify({ applied: true, colour: ROSTER_PRESENT_TEXT_COLOR,
    verifiedCells: verified, rosterValuesAndOtherFormattingUnchanged: true }));
}
main().catch((error) => { adminLogger.error(error); process.exitCode = 1; });
