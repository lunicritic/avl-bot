const { google } = require("googleapis");

const config = require("./config");
const { loadData } = require("./data");
const { isSeasonFourRosterArchive } = require("./season-four-archive");

function archivedRosterWriteResult() {
  return isSeasonFourRosterArchive(loadData().season)
    ? { archived: true, updatedCells: 0, updatedRanges: 0, touchedCells: 0 }
    : null;
}
const {
  QUALIFIER_STAFF_POSITIONS,
  formatSeasonFourQualifierSchedule,
  qualifierRoundLayout
} = require("./qualifiers");
const {
  SEASON_FOUR_PLAYOFF_LAYOUT,
  playoffLayoutForMatch,
  playoffLayoutsForRequestedRound
} = require("./playoff-format");

const SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets";
const SHEETS_REQUEST_TIMEOUT_MS = 15000;

const TEAM_LAYOUT_SLOTS = [
  { slot: 1, teamCell: "B8", rosterRange: "C10:C22" },
  { slot: 2, teamCell: "F8", rosterRange: "G10:G22" },
  { slot: 3, teamCell: "J8", rosterRange: "K10:K22" },
  { slot: 4, teamCell: "N8", rosterRange: "O10:O22" },
  { slot: 5, teamCell: "B25", rosterRange: "C27:C39" },
  { slot: 6, teamCell: "F25", rosterRange: "G27:G39" },
  { slot: 7, teamCell: "J25", rosterRange: "K27:K39" },
  { slot: 8, teamCell: "N25", rosterRange: "O27:O39" }
];
const EMPTY_TEAM_HEADER_TEXT = "Team Name | 1032";
const EMPTY_TEAM_HEADER_BACKGROUND = "#162039";
const EMPTY_TEAM_HEADER_FOREGROUND = "#E5EDFF";
const ROSTER_LOCK_CELL_BACKGROUND = "#2B2727";
const MAX_ROSTER_SIZE = 13;
const QUALIFIER_DEFAULT_TEXT_COLOR = "#E5EDFF";
const QUALIFIER_RESCHEDULED_TEXT_COLOR = "#B6D7A8";

function requireSheetsAuthConfig() {
  const { clientEmail, privateKey } = config.googleSheets;

  if (!clientEmail) {
    throw new Error("Missing GOOGLE_SHEETS_CLIENT_EMAIL.");
  }

  if (!privateKey) {
    throw new Error("Missing GOOGLE_SHEETS_PRIVATE_KEY.");
  }

  return {
    clientEmail,
    privateKey: privateKey.replace(/\\n/g, "\n")
  };
}

function requireSheetsConfig() {
  const authConfig = requireSheetsAuthConfig();
  const { season4SpreadsheetId } = config.googleSheets;

  if (!season4SpreadsheetId) {
    throw new Error("Missing AVL_S4_SPREADSHEET_ID.");
  }

  return {
    ...authConfig,
    spreadsheetId: season4SpreadsheetId
  };
}

function createSheetsClient({ clientEmail, privateKey }) {
  const auth = new google.auth.JWT({
    email: clientEmail,
    key: privateKey,
    scopes: [SHEETS_SCOPE]
  });

  return google.sheets({ version: "v4", auth });
}

function getSheetsClient() {
  return createSheetsClient(requireSheetsConfig());
}

async function getWorksheetId(sheets, spreadsheetId, title) {
  const spreadsheet = await sheets.spreadsheets.get(
    {
      spreadsheetId,
      fields: "sheets.properties(sheetId,title)"
    },
    { timeout: SHEETS_REQUEST_TIMEOUT_MS }
  );
  const sheet = spreadsheet.data.sheets?.find(
    (item) => item.properties?.title === title
  );

  if (!sheet) {
    throw new Error(`Google Sheets tab "${title}" was not found.`);
  }

  return sheet.properties.sheetId;
}

function columnToIndex(column) {
  return String(column || "")
    .toUpperCase()
    .split("")
    .reduce((total, letter) => total * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}

function cellToGridRange(sheetId, cell) {
  const match = /^([A-Z]+)(\d+)$/i.exec(String(cell || "").trim());

  if (!match) {
    throw new Error(`Invalid cell reference: ${cell}`);
  }

  const startColumnIndex = columnToIndex(match[1]);
  const startRowIndex = Number(match[2]) - 1;

  return {
    sheetId,
    startRowIndex,
    endRowIndex: startRowIndex + 1,
    startColumnIndex,
    endColumnIndex: startColumnIndex + 1
  };
}

function a1RangeToGridRange(sheetId, range) {
  const match = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/i.exec(String(range || "").trim());

  if (!match) {
    throw new Error(`Invalid range reference: ${range}`);
  }

  return {
    sheetId,
    startRowIndex: Number(match[2]) - 1,
    endRowIndex: Number(match[4]),
    startColumnIndex: columnToIndex(match[1]),
    endColumnIndex: columnToIndex(match[3]) + 1
  };
}

function normaliseHex(value, fallback = "#FFFFFF") {
  const match = /^#?([0-9A-Fa-f]{6})$/.exec(String(value || "").trim());

  return match ? `#${match[1].toUpperCase()}` : fallback;
}

function hexToRgbColor(value) {
  const hex = normaliseHex(value).slice(1);

  return {
    red: Number.parseInt(hex.slice(0, 2), 16) / 255,
    green: Number.parseInt(hex.slice(2, 4), 16) / 255,
    blue: Number.parseInt(hex.slice(4, 6), 16) / 255
  };
}

function contrastTextHex(backgroundHex) {
  const hex = normaliseHex(backgroundHex).slice(1);
  const channels = [
    Number.parseInt(hex.slice(0, 2), 16),
    Number.parseInt(hex.slice(2, 4), 16),
    Number.parseInt(hex.slice(4, 6), 16)
  ].map((channel) => {
    const value = channel / 255;

    return value <= 0.03928
      ? value / 12.92
      : ((value + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  const blackContrast = (luminance + 0.05) / 0.05;
  const whiteContrast = 1.05 / (luminance + 0.05);

  return blackContrast >= whiteContrast ? "#000000" : "#FFFFFF";
}

function teamCellFormatRequest(sheetId, cell, backgroundHex, active, textColorHex = null) {
  const backgroundColor = active
    ? hexToRgbColor(backgroundHex)
    : hexToRgbColor(EMPTY_TEAM_HEADER_BACKGROUND);
  const foregroundColor = active
    ? hexToRgbColor(textColorHex || contrastTextHex(backgroundHex))
    : hexToRgbColor(EMPTY_TEAM_HEADER_FOREGROUND);

  return {
    repeatCell: {
      range: cellToGridRange(sheetId, cell),
      cell: {
        userEnteredFormat: {
          backgroundColor,
          textFormat: {
            foregroundColor,
            bold: false
          }
        }
      },
      fields: "userEnteredFormat(backgroundColor,textFormat.foregroundColor,textFormat.bold)"
    }
  };
}

function rosterTextColorRequest(sheetId, rosterRange, index, textColorHex) {
  const gridRange = a1RangeToGridRange(sheetId, rosterRange);

  return {
    repeatCell: {
      range: {
        ...gridRange,
        startRowIndex: gridRange.startRowIndex + index,
        endRowIndex: gridRange.startRowIndex + index + 1
      },
      cell: {
        userEnteredFormat: {
          textFormat: {
            foregroundColor: hexToRgbColor(textColorHex),
            foregroundColorStyle: { rgbColor: hexToRgbColor(textColorHex) }
          }
        }
      },
      fields: "userEnteredFormat.textFormat.foregroundColor,userEnteredFormat.textFormat.foregroundColorStyle"
    }
  };
}

async function syncSeasonRosterTextColors(slots) {
  const archived = archivedRosterWriteResult();
  if (archived) return archived;
  const { spreadsheetId } = requireSheetsConfig();
  const sheets = getSheetsClient();
  const title = config.googleSheets.layoutTeamsTabName || "TEAMS";
  const sheetId = await getWorksheetId(sheets, spreadsheetId, title);
  const slotByNumber = new Map((slots || []).map((slot) => [Number(slot.slot), slot]));
  const requests = [];

  for (const layoutSlot of TEAM_LAYOUT_SLOTS) {
    const textColors = slotByNumber.get(layoutSlot.slot)?.rosterTextColors || [];

    for (let index = 0; index < 13; index += 1) {
      if (!textColors[index]) {
        continue;
      }

      requests.push(
        rosterTextColorRequest(
          sheetId,
          layoutSlot.rosterRange,
          index,
          textColors[index]
        )
      );
    }
  }

  if (requests.length > 0) {
    await sheets.spreadsheets.batchUpdate(
      {
        spreadsheetId,
        requestBody: { requests }
      },
      { timeout: SHEETS_REQUEST_TIMEOUT_MS }
    );
  }

  return {
    spreadsheetId,
    tabName: title,
    updatedCells: requests.length
  };
}

async function syncSeasonTeamsLayout(slots) {
  const archived = archivedRosterWriteResult();
  if (archived) return archived;
  const { spreadsheetId } = requireSheetsConfig();
  const sheets = getSheetsClient();
  const title = config.googleSheets.layoutTeamsTabName || "TEAMS";
  const sheetId = await getWorksheetId(sheets, spreadsheetId, title);
  const slotByNumber = new Map((slots || []).map((slot) => [Number(slot.slot), slot]));
  const valueUpdates = [];
  const formatRequests = [];

  for (const layoutSlot of TEAM_LAYOUT_SLOTS) {
    const slot = slotByNumber.get(layoutSlot.slot);
    const active = Boolean(slot?.teamText);
    const teamText = slot?.teamText || EMPTY_TEAM_HEADER_TEXT;
    const hex = normaliseHex(slot?.hexColor || "#FFFFFF");
    const textColorHex = slot?.textColorHex
      ? normaliseHex(slot.textColorHex, null)
      : null;
    const rosterValues = Array.from({ length: 13 }, (_, index) => [
      slot?.rosterValues?.[index] || ""
    ]);

    valueUpdates.push({
      range: `${title}!${layoutSlot.teamCell}`,
      values: [[teamText]]
    });
    valueUpdates.push({
      range: `${title}!${layoutSlot.rosterRange}`,
      values: rosterValues
    });
    formatRequests.push(
      teamCellFormatRequest(sheetId, layoutSlot.teamCell, hex, active, textColorHex)
    );

  }

  await sheets.spreadsheets.values.batchUpdate(
    {
      spreadsheetId,
      requestBody: {
        valueInputOption: "RAW",
        data: valueUpdates
      }
    },
    { timeout: SHEETS_REQUEST_TIMEOUT_MS }
  );

  await sheets.spreadsheets.batchUpdate(
    {
      spreadsheetId,
      requestBody: {
        requests: formatRequests
      }
    },
    { timeout: SHEETS_REQUEST_TIMEOUT_MS }
  );

  return {
    spreadsheetId,
    tabName: title,
    teamSlots: slots?.length || 0,
    touchedCells: valueUpdates.length
  };
}

function buildSeasonRosterValueUpdates(slots, options = {}) {
  const title = options.title || "TEAMS";
  const slotByNumber = new Map((slots || []).map((slot) => [Number(slot.slot), slot]));

  return TEAM_LAYOUT_SLOTS.map((layoutSlot) => ({
    range: `${title}!${layoutSlot.rosterRange}`,
    values: Array.from({ length: MAX_ROSTER_SIZE }, (_, index) => [
      slotByNumber.get(layoutSlot.slot)?.rosterValues?.[index] || ""
    ])
  }));
}

async function syncSeasonRosterValues(slots) {
  const archived = archivedRosterWriteResult();
  if (archived) return archived;
  const { spreadsheetId } = requireSheetsConfig();
  const sheets = getSheetsClient();
  const title = config.googleSheets.layoutTeamsTabName || "TEAMS";
  const data = buildSeasonRosterValueUpdates(slots, { title });

  await sheets.spreadsheets.values.batchUpdate(
    {
      spreadsheetId,
      requestBody: {
        valueInputOption: "RAW",
        data
      }
    },
    { timeout: SHEETS_REQUEST_TIMEOUT_MS }
  );

  return {
    spreadsheetId,
    tabName: title,
    updatedRanges: data.length,
    updatedCells: data.length * MAX_ROSTER_SIZE
  };
}

function buildSeasonTeamHeaderUpdates(slots, options = {}) {
  const title = options.title || "TEAMS";
  const sheetId = options.sheetId;
  const slotByNumber = new Map();

  if (!Number.isInteger(sheetId)) {
    throw new Error("A numeric team worksheet ID is required.");
  }

  for (const slot of slots || []) {
    const slotNumber = Number(slot?.slot);

    if (!TEAM_LAYOUT_SLOTS.some((layoutSlot) => layoutSlot.slot === slotNumber)) {
      throw new Error(`Invalid Season IV team slot: ${slot?.slot}`);
    }

    if (slotByNumber.has(slotNumber)) {
      throw new Error(`Duplicate Season IV team slot: ${slotNumber}`);
    }

    slotByNumber.set(slotNumber, slot);
  }

  const valueUpdates = [];
  const formatRequests = [];

  for (const layoutSlot of TEAM_LAYOUT_SLOTS) {
    const slot = slotByNumber.get(layoutSlot.slot);

    if (!slot) {
      continue;
    }

    const active = Boolean(slot.teamText);
    const teamText = slot.teamText || EMPTY_TEAM_HEADER_TEXT;
    const hex = normaliseHex(slot.hexColor || "#FFFFFF");
    const textColorHex = slot.textColorHex
      ? normaliseHex(slot.textColorHex, null)
      : null;

    valueUpdates.push({
      range: `${title}!${layoutSlot.teamCell}`,
      values: [[teamText]]
    });
    formatRequests.push(
      teamCellFormatRequest(sheetId, layoutSlot.teamCell, hex, active, textColorHex)
    );
  }

  return { valueUpdates, formatRequests };
}

async function syncSeasonTeamHeaders(slots) {
  const archived = archivedRosterWriteResult();
  if (archived) return archived;
  const { spreadsheetId } = requireSheetsConfig();
  const sheets = getSheetsClient();
  const title = config.googleSheets.layoutTeamsTabName || "TEAMS";
  const sheetId = await getWorksheetId(sheets, spreadsheetId, title);
  const { valueUpdates, formatRequests } = buildSeasonTeamHeaderUpdates(slots, {
    title,
    sheetId
  });

  if (valueUpdates.length > 0) {
    await sheets.spreadsheets.values.batchUpdate(
      {
        spreadsheetId,
        requestBody: {
          valueInputOption: "RAW",
          data: valueUpdates
        }
      },
      { timeout: SHEETS_REQUEST_TIMEOUT_MS }
    );
  }

  if (formatRequests.length > 0) {
    await sheets.spreadsheets.batchUpdate(
      {
        spreadsheetId,
        requestBody: { requests: formatRequests }
      },
      { timeout: SHEETS_REQUEST_TIMEOUT_MS }
    );
  }

  return {
    spreadsheetId,
    tabName: title,
    teamSlots: slots?.length || 0,
    touchedHeaderValues: valueUpdates.length,
    touchedHeaderFormats: formatRequests.length
  };
}

function firstSheetValue(valueRange) {
  return valueRange?.values?.[0]?.[0] ?? "";
}

function cellValue(values, rowIndex, columnIndex) {
  return values?.[rowIndex]?.[columnIndex] ?? "";
}

function hyperlinkFormulaUrl(value) {
  const text = String(value || "").trim();
  const match = /^=HYPERLINK\(\s*"((?:[^"]|"")+)"/i.exec(text);

  if (match) {
    return match[1].replace(/""/g, '"');
  }

  return /^https?:\/\//i.test(text) ? text : null;
}

async function readSeasonFourPlayoffRound(roundNumber) {
  const { spreadsheetId } = requireSheetsConfig();
  const sheets = getSheetsClient();
  const layouts = Number(roundNumber) === 1
    ? SEASON_FOUR_PLAYOFF_LAYOUT.filter((layout) => [1, 2, 4, 5].includes(layout.matchNumber))
    : playoffLayoutsForRequestedRound(roundNumber);

  if (layouts.length === 0) {
    throw new Error(`No Season IV playoff spreadsheet layout exists for Round ${roundNumber}.`);
  }

  const ranges = layouts.map((layout) => `PLAYOFFS!${layout.blockRange}`);
  const [formattedResponse, formulaResponse] = await Promise.all([
    sheets.spreadsheets.values.batchGet(
      {
        spreadsheetId,
        ranges,
        valueRenderOption: "FORMATTED_VALUE",
        dateTimeRenderOption: "FORMATTED_STRING"
      },
      { timeout: SHEETS_REQUEST_TIMEOUT_MS }
    ),
    sheets.spreadsheets.values.batchGet(
      {
        spreadsheetId,
        ranges,
        valueRenderOption: "FORMULA",
        dateTimeRenderOption: "FORMATTED_STRING"
      },
      { timeout: SHEETS_REQUEST_TIMEOUT_MS }
    )
  ]);
  const formattedRanges = formattedResponse.data.valueRanges || [];
  const formulaRanges = formulaResponse.data.valueRanges || [];

  return layouts.map((layout, index) => {
    const values = formattedRanges[index]?.values || [];
    const formulas = formulaRanges[index]?.values || [];

    return {
      matchNumber: layout.matchNumber,
      anchor: layout.anchor,
      homeRank: cellValue(values, 0, 1),
      awayRank: cellValue(values, 1, 1),
      home: cellValue(values, 0, 2),
      away: cellValue(values, 1, 2),
      homeScores: Array.from({ length: 5 }, (_, scoreIndex) =>
        cellValue(values, 0, 3 + scoreIndex)
      ),
      awayScores: Array.from({ length: 5 }, (_, scoreIndex) =>
        cellValue(values, 1, 3 + scoreIndex)
      ),
      schedule: cellValue(values, 3, 2),
      referees: cellValue(values, 4, 2),
      media: cellValue(values, 5, 2),
      statTracker: cellValue(values, 6, 2),
      vodUrl: hyperlinkFormulaUrl(cellValue(formulas, 3, 8)),
      statsUrl: hyperlinkFormulaUrl(cellValue(formulas, 4, 8))
    };
  });
}

async function readSeasonFourQualifierRound(roundNumber) {
  const { spreadsheetId } = requireSheetsConfig();
  const sheets = getSheetsClient();
  const layout = qualifierRoundLayout(roundNumber);
  const ranges = layout.flatMap((item) => [
    `QUALIFIERS!${item.homeCell}`,
    `QUALIFIERS!${item.awayCell}`,
    `QUALIFIERS!${item.scheduleCell}`
  ]);
  const response = await sheets.spreadsheets.values.batchGet(
    {
      spreadsheetId,
      ranges,
      valueRenderOption: "FORMATTED_VALUE",
      dateTimeRenderOption: "FORMATTED_STRING"
    },
    { timeout: SHEETS_REQUEST_TIMEOUT_MS }
  );
  const values = response.data.valueRanges || [];
  const scheduleFormats = await sheets.spreadsheets.get(
    {
      spreadsheetId,
      ranges: layout.map((item) => `QUALIFIERS!${item.scheduleCell}`),
      includeGridData: true,
      fields:
        "sheets(data.rowData.values(effectiveFormat.textFormat.foregroundColor,userEnteredFormat.textFormat.foregroundColor))"
    },
    { timeout: SHEETS_REQUEST_TIMEOUT_MS }
  );
  const scheduleData = scheduleFormats.data.sheets?.[0]?.data || [];

  return layout.map((item, index) => ({
    matchNumber: item.matchNumber,
    home: firstSheetValue(values[index * 3]),
    away: firstSheetValue(values[index * 3 + 1]),
    schedule: firstSheetValue(values[index * 3 + 2]),
    rescheduled:
      rgbColorToHex(
        scheduleData[index]?.rowData?.[0]?.values?.[0]?.effectiveFormat
          ?.textFormat?.foregroundColor ||
        scheduleData[index]?.rowData?.[0]?.values?.[0]?.userEnteredFormat
          ?.textFormat?.foregroundColor
      ) === QUALIFIER_RESCHEDULED_TEXT_COLOR
  }));
}

async function readSeasonFourQualifierRoundOne() {
  return readSeasonFourQualifierRound(1);
}

function rgbColorToHex(color) {
  if (!color || typeof color !== "object") {
    return null;
  }

  const channel = (value) => Math.round(Number(value || 0) * 255)
    .toString(16)
    .padStart(2, "0");

  return `#${channel(color.red)}${channel(color.green)}${channel(color.blue)}`.toUpperCase();
}

function rosterLockCell(value) {
  const renderedValue = value?.formattedValue || value?.effectiveValue?.stringValue || "";
  // The live Season IV TEAMS sheet stores these as explicit RGB fills. Prefer
  // effectiveFormat so the visible (including inherited) fill is authoritative,
  // while retaining userEnteredFormat as a fallback for older Sheets responses.
  const backgroundHex = rgbColorToHex(
    value?.effectiveFormat?.backgroundColor || value?.userEnteredFormat?.backgroundColor
  );

  return {
    value: String(renderedValue || "").trim(),
    rosterLocked: backgroundHex === ROSTER_LOCK_CELL_BACKGROUND
  };
}

async function readSeasonFourRosterLockCells() {
  const { spreadsheetId } = requireSheetsConfig();
  const sheets = getSheetsClient();
  const title = config.googleSheets.layoutTeamsTabName || "TEAMS";
  const ranges = TEAM_LAYOUT_SLOTS.map((slot) => `${title}!${slot.rosterRange}`);
  const response = await sheets.spreadsheets.get(
    {
      spreadsheetId,
      ranges,
      includeGridData: true,
      fields: "sheets(data.rowData.values(formattedValue,effectiveValue,effectiveFormat.backgroundColor,userEnteredFormat.backgroundColor))"
    },
    { timeout: SHEETS_REQUEST_TIMEOUT_MS }
  );
  const dataBlocks = response.data.sheets?.[0]?.data || [];

  return TEAM_LAYOUT_SLOTS.map((slot, index) => {
    // `sheets[0].data` has one grid-data entry per requested range.  Do not
    // descend through `data` again here: that made every roster range appear
    // empty and consequently produced a zero-lock reconciliation.
    const values = dataBlocks[index]?.rowData?.map((row) => row.values?.[0]) || [];

    return {
      slot: slot.slot,
      cells: Array.from({ length: MAX_ROSTER_SIZE }, (_, rosterIndex) =>
        rosterLockCell(values[rosterIndex])
      )
    };
  });
}

function qualifierLayoutForMatch(roundNumber, matchNumber) {
  const layout = qualifierRoundLayout(roundNumber).find(
    (item) => item.matchNumber === Number(matchNumber)
  );

  if (!layout) {
    throw new Error(`No Season IV qualifier spreadsheet row exists for Round ${roundNumber} Match ${matchNumber}.`);
  }

  return layout;
}

async function writeSeasonFourQualifierStaff(roundNumber, matchNumber, staffValues) {
  const { spreadsheetId } = requireSheetsConfig();
  const sheets = getSheetsClient();
  const layout = qualifierLayoutForMatch(roundNumber, matchNumber);
  const data = QUALIFIER_STAFF_POSITIONS.map((position) => ({
    range: `QUALIFIERS!${layout.staffCells[position]}`,
    values: [[staffValues?.[position] ?? "-"]]
  }));

  await sheets.spreadsheets.values.batchUpdate(
    {
      spreadsheetId,
      requestBody: {
        valueInputOption: "RAW",
        data
      }
    },
    { timeout: SHEETS_REQUEST_TIMEOUT_MS }
  );

  return { spreadsheetId, roundNumber, matchNumber: layout.matchNumber, updatedCells: data.length };
}

async function writeSeasonFourQualifierSchedule(roundNumber, matchNumber, timestampSeconds) {
  const { spreadsheetId } = requireSheetsConfig();
  const sheets = getSheetsClient();
  const layout = qualifierLayoutForMatch(roundNumber, matchNumber);
  const schedule = formatSeasonFourQualifierSchedule(timestampSeconds);

  await sheets.spreadsheets.values.update(
    {
      spreadsheetId,
      range: `QUALIFIERS!${layout.scheduleCell}`,
      valueInputOption: "RAW",
      requestBody: { values: [[schedule]] }
    },
    { timeout: SHEETS_REQUEST_TIMEOUT_MS }
  );

  const sheetId = await getWorksheetId(sheets, spreadsheetId, "QUALIFIERS");
  await sheets.spreadsheets.batchUpdate(
    {
      spreadsheetId,
      requestBody: {
        requests: [qualifierTextColorRequest(
          sheetId,
          layout.row,
          11,
          QUALIFIER_RESCHEDULED_TEXT_COLOR
        )]
      }
    },
    { timeout: SHEETS_REQUEST_TIMEOUT_MS }
  );

  return {
    spreadsheetId,
    roundNumber,
    matchNumber: layout.matchNumber,
    schedule,
    updatedCells: 1
  };
}

function buildSeasonFourQualifierValueUpdates(rows) {
  const data = [];

  for (const row of rows || []) {
    const layout = qualifierLayoutForMatch(row.roundNumber || 1, row.matchNumber);

    for (const position of QUALIFIER_STAFF_POSITIONS) {
      data.push({
        range: `QUALIFIERS!${layout.staffCells[position]}`,
        values: [[row.staffValues?.[position] ?? "-"]]
      });
    }

    if (Array.isArray(row.scoreValues)) {
      layout.scoreCells.forEach((scoreCell, index) => {
        data.push({
          range: `QUALIFIERS!${scoreCell}`,
          values: [[row.scoreValues[index]?.value ?? "-"]]
        });
      });
    }

    if (row.timestampSeconds !== undefined && row.timestampSeconds !== null) {
      data.push({
        range: `QUALIFIERS!${layout.scheduleCell}`,
        values: [[formatSeasonFourQualifierSchedule(row.timestampSeconds)]]
      });
    }
  }

  return data;
}

function hexToRgbColor(hex) {
  const normalised = String(hex || "").replace(/^#/, "");

  if (!/^[0-9A-F]{6}$/i.test(normalised)) {
    throw new Error(`Invalid RGB text color: ${hex}`);
  }

  return {
    red: parseInt(normalised.slice(0, 2), 16) / 255,
    green: parseInt(normalised.slice(2, 4), 16) / 255,
    blue: parseInt(normalised.slice(4, 6), 16) / 255
  };
}

function qualifierTextColorRequest(sheetId, row, columnIndex, hexColor) {
  return {
    repeatCell: {
      range: {
        sheetId,
        startRowIndex: Number(row) - 1,
        endRowIndex: Number(row),
        startColumnIndex: columnIndex,
        endColumnIndex: columnIndex + 1
      },
      cell: {
        userEnteredFormat: {
          textFormat: {
            foregroundColor: hexToRgbColor(hexColor)
          }
        }
      },
      fields: "userEnteredFormat.textFormat.foregroundColor"
    }
  };
}

function buildSeasonFourQualifierFormatRequests(rows, sheetId) {
  const requests = [];

  for (const row of rows || []) {
    const layout = qualifierLayoutForMatch(row.roundNumber || 1, row.matchNumber);
    requests.push(qualifierTextColorRequest(
      sheetId,
      layout.row,
      11,
      row.scheduleRescheduled
        ? QUALIFIER_RESCHEDULED_TEXT_COLOR
        : QUALIFIER_DEFAULT_TEXT_COLOR
    ));

    (row.scoreValues || []).forEach((score, index) => {
      if (score?.color && index < layout.scoreCells.length) {
        requests.push(qualifierTextColorRequest(
          sheetId,
          layout.row,
          13 + index,
          score.color
        ));
      }
    });
  }

  return requests;
}

async function writeSeasonFourQualifierMatches(rows) {
  const { spreadsheetId } = requireSheetsConfig();
  const sheets = getSheetsClient();
  const data = buildSeasonFourQualifierValueUpdates(rows);

  if (data.length > 0) {
    await sheets.spreadsheets.values.batchUpdate(
      {
        spreadsheetId,
        requestBody: {
          valueInputOption: "RAW",
          data
        }
      },
      { timeout: SHEETS_REQUEST_TIMEOUT_MS }
    );
  }

  const sheetId = await getWorksheetId(sheets, spreadsheetId, "QUALIFIERS");
  const formatRequests = buildSeasonFourQualifierFormatRequests(rows, sheetId);

  if (formatRequests.length > 0) {
    await sheets.spreadsheets.batchUpdate(
      {
        spreadsheetId,
        requestBody: { requests: formatRequests }
      },
      { timeout: SHEETS_REQUEST_TIMEOUT_MS }
    );
  }

  return {
    spreadsheetId,
    updatedCells: data.length,
    updatedFormats: formatRequests.length
  };
}

function hyperlinkImageFormula(url, imageUrl) {
  const escapeFormulaText = (value) => String(value || "").replace(/"/g, '""');
  if (!imageUrl) return `=HYPERLINK("${escapeFormulaText(url)}", "Open")`;
  return `=HYPERLINK("${escapeFormulaText(url)}", IMAGE("${escapeFormulaText(imageUrl)}", 1))`;
}

// External names and other cell values are always literal. Only the code that
// constructs a formula can mark its range for Sheets' formula parser.
async function writeSheetValues(sheets, spreadsheetId, entries, options) {
  const literal = [], formulas = [];
  for (const { formula, ...range } of entries) {
    (formula === true ? formulas : literal).push(range);
  }
  for (const [valueInputOption, data] of [["RAW", literal], ["USER_ENTERED", formulas]]) {
    if (data.length) await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId, requestBody: { valueInputOption, data }
    }, options);
  }
}

function playoffScoreCell(value) {
  if (value == null) return "-";
  return typeof value === "string" && /^\d{1,3}$/.test(value) ? Number(value) : value;
}

function buildSeasonFourPlayoffValueUpdates(rows) {
  const data = [];

  for (const row of rows || []) {
    const layout = playoffLayoutForMatch(row.matchNumber);

    if (Number.isInteger(Number(row.homeRank)) && Number(row.homeRank) > 0) {
      data.push({
        range: `PLAYOFFS!${layout.rankCells[0]}`,
        values: [[Number(row.homeRank)]]
      });
    }

    if (Number.isInteger(Number(row.awayRank)) && Number(row.awayRank) > 0) {
      data.push({
        range: `PLAYOFFS!${layout.rankCells[1]}`,
        values: [[Number(row.awayRank)]]
      });
    }

    if (row.homeTeamName) {
      data.push({
        range: `PLAYOFFS!${layout.teamCells[0]}`,
        values: [[row.homeTeamName]]
      });
    }

    if (row.awayTeamName) {
      data.push({
        range: `PLAYOFFS!${layout.teamCells[1]}`,
        values: [[row.awayTeamName]]
      });
    }

    if (Array.isArray(row.homeScores)) {
      data.push({
        range: `PLAYOFFS!${layout.homeScoreRange}`,
        values: [Array.from({ length: 5 }, (_, index) => playoffScoreCell(row.homeScores[index]))]
      });
    }

    if (Array.isArray(row.awayScores)) {
      data.push({
        range: `PLAYOFFS!${layout.awayScoreRange}`,
        values: [Array.from({ length: 5 }, (_, index) => playoffScoreCell(row.awayScores[index]))]
      });
    }

    for (const [field, cell] of [
      ["homeMvps", layout.mvpCells[0]],
      ["awayMvps", layout.mvpCells[1]],
      ["referees", layout.refereesCell],
      ["media", layout.mediaCell],
      ["statTracker", layout.statTrackerCell]
    ]) {
      if (row[field] !== undefined) {
        data.push({ range: `PLAYOFFS!${cell}`, values: [[row[field]]] });
      }
    }

    if (row.timestampSeconds !== undefined && row.timestampSeconds !== null) {
      data.push({
        range: `PLAYOFFS!${layout.scheduleCell}`,
        values: [[formatSeasonFourQualifierSchedule(row.timestampSeconds)]]
      });
    }

    if (row.vodUrl) {
      data.push({
        range: `PLAYOFFS!${layout.vodCell}`, formula: true,
        values: [[hyperlinkImageFormula(row.vodUrl, process.env.VOD_BUTTON_IMAGE_URL)]]
      });
    }

    if (row.statsUrl) {
      data.push({
        range: `PLAYOFFS!${layout.statsCell}`, formula: true,
        values: [[hyperlinkImageFormula(row.statsUrl, process.env.STATS_BUTTON_IMAGE_URL)]]
      });
    }
  }

  return data;
}

function buildSeasonFourPlayoffFormatRequests(rows, sheetId) {
  return (rows || []).flatMap((row) => {
    const layout = playoffLayoutForMatch(row.matchNumber);
    const requests = [{
      repeatCell: {
        range: cellToGridRange(sheetId, layout.scheduleCell),
        cell: {
          userEnteredFormat: {
            textFormat: {
              foregroundColor: hexToRgbColor(
                row.scheduleRescheduled
                  ? QUALIFIER_RESCHEDULED_TEXT_COLOR
                  : QUALIFIER_DEFAULT_TEXT_COLOR
              )
            }
          }
        },
        fields: "userEnteredFormat.textFormat.foregroundColor"
      }
    }];
    const formatCell = (range, textHex, scoreStyle = null) => {
      const rgbColor = hexToRgbColor(textHex);
      const textFormat = { foregroundColor: rgbColor, foregroundColorStyle: { rgbColor } };
      const format = { textFormat };
      let fields = "userEnteredFormat.textFormat.foregroundColor,userEnteredFormat.textFormat.foregroundColorStyle";
      if (scoreStyle) {
        textFormat.bold = scoreStyle.winning;
        format.backgroundColor = hexToRgbColor(scoreStyle.winning ? "#162039" : "#0F182D");
        format.backgroundColorStyle = { rgbColor: format.backgroundColor };
        fields += ",userEnteredFormat.textFormat.bold,userEnteredFormat.backgroundColor,userEnteredFormat.backgroundColorStyle";
      }
      requests.push({ repeatCell: { range, cell: { userEnteredFormat: format }, fields } });
    };
    if (Array.isArray(row.homeScores) && Array.isArray(row.awayScores)) {
      const scoreRanges = [row.homeScores, row.awayScores];
      const homeRange = cellToGridRange(sheetId, layout.homeScoreRange.split(":")[0]);
      for (let index = 0; index < 5; index += 1) {
        for (let side = 0; side < 2; side += 1) {
          const value = scoreRanges[side][index] ?? "-";
          const range = { ...homeRange, startRowIndex: homeRange.startRowIndex + side,
            endRowIndex: homeRange.endRowIndex + side,
            startColumnIndex: homeRange.startColumnIndex + index,
            endColumnIndex: homeRange.endColumnIndex + index };
          if (String(value).trim() === "-") {
            formatCell(range, "#3F4E6F");
          } else if (value !== "" && Number.isFinite(Number(value))) {
            const opponent = scoreRanges[1 - side][index];
            if (opponent === "" || opponent == null || !Number.isFinite(Number(opponent)) ||
                Number(value) === Number(opponent)) continue;
            const winning = Number(value) > Number(opponent);
            formatCell(range, winning ? "#E5EDFF" : "#B9CDF7", { winning });
          }
        }
      }
    }
    for (const [index, field] of ["homeMvps", "awayMvps"].entries()) {
      if (row[field] === undefined) continue;
      formatCell(cellToGridRange(sheetId, layout.mvpCells[index]),
        row[field] === "N/A" ? "#536384" : "#E5EDFF");
    }
    return requests;
  });
}

async function writeSeasonFourPlayoffMatches(rows) {
  const { spreadsheetId } = requireSheetsConfig();
  const sheets = getSheetsClient();
  const data = buildSeasonFourPlayoffValueUpdates(rows);

  await writeSheetValues(sheets, spreadsheetId, data, { timeout: SHEETS_REQUEST_TIMEOUT_MS });

  const sheetId = await getWorksheetId(sheets, spreadsheetId, "PLAYOFFS");
  const formatRequests = buildSeasonFourPlayoffFormatRequests(rows, sheetId);

  if (formatRequests.length > 0) {
    await sheets.spreadsheets.batchUpdate(
      {
        spreadsheetId,
        requestBody: { requests: formatRequests }
      },
      { timeout: SHEETS_REQUEST_TIMEOUT_MS }
    );
  }

  return {
    spreadsheetId,
    updatedCells: data.length,
    updatedFormats: formatRequests.length
  };
}

module.exports = {
  writeSheetValues,
  contrastTextHex,
  buildSeasonRosterValueUpdates,
  buildSeasonTeamHeaderUpdates,
  buildSeasonFourQualifierFormatRequests,
  buildSeasonFourQualifierValueUpdates,
  buildSeasonFourPlayoffValueUpdates,
  buildSeasonFourPlayoffFormatRequests,
  hyperlinkFormulaUrl,
  hyperlinkImageFormula,
  readSeasonFourPlayoffRound,
  readSeasonFourQualifierRound,
  readSeasonFourQualifierRoundOne,
  readSeasonFourRosterLockCells,
  rgbColorToHex,
  rosterLockCell,
  syncSeasonRosterTextColors,
  syncSeasonRosterValues,
  syncSeasonTeamHeaders,
  TEAM_LAYOUT_SLOTS,
  syncSeasonTeamsLayout,
  writeSeasonFourQualifierMatches,
  writeSeasonFourPlayoffMatches,
  writeSeasonFourQualifierSchedule,
  writeSeasonFourQualifierStaff
};
