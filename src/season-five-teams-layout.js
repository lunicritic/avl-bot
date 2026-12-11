const palette = require("../assets/season-v/teams-slot-formats.json");
const formats = Object.fromEntries(["normal", "dark"].map((kind) => [kind,
  palette[kind].map((row) => ({ values: row.map((index) => ({ userEnteredFormat: palette.styles[index] })) }))
]));

function teamsLayoutPlan(rows, sheetId, enrolledCount, temporarySheetId = 2147483000) {
  const bottom = [5, 6, 7, 8].map((slot) => ({ slot, ...rows.get(slot) })).sort((a, b) => a.col - b.col);
  if (bottom.some((item) => !item.row || !item.col) || new Set(bottom.map((item) => item.row)).size !== 1) {
    throw new Error("TEAMS slots 5–8 must occupy one complete bottom row before rearrangement.");
  }
  const current = bottom.map((item) => item.slot).join(",");
  if (!["7,5,6,8", "5,6,7,8"].includes(current)) throw new Error("Unrecognized TEAMS bottom-row slot order.");
  const expanded = enrolledCount >= 7;
  const desired = expanded ? [5, 6, 7, 8] : [7, 5, 6, 8];
  const range = (anchor, id = sheetId) => ({ sheetId: id, startRowIndex: anchor.row - 1, endRowIndex: anchor.row + 16,
    startColumnIndex: anchor.col - 1, endColumnIndex: anchor.col + 10 });
  const requests = [];
  const anchors = new Map(rows);
  if (current !== desired.join(",")) {
    const temporary = range({ row: 1, col: 1 }, temporarySheetId);
    const copy = (source, destination) => {
      requests.push({ unmergeCells: { range: destination } });
      requests.push({ copyPaste: { source, destination, pasteType: "PASTE_NORMAL", pasteOrientation: "NORMAL" } });
    };
    requests.push({ addSheet: { properties: { sheetId: temporarySheetId, title: `_AVL_layout_${temporarySheetId}`, hidden: true,
      gridProperties: { rowCount: 17, columnCount: 11 } } } });
    copy(range(bottom[0]), temporary);
    if (expanded) {
      copy(range(bottom[1]), range(bottom[0]));
      copy(range(bottom[2]), range(bottom[1]));
      copy(temporary, range(bottom[2]));
    } else {
      copy(range(bottom[2]), range(bottom[0]));
      copy(range(bottom[1]), range(bottom[2]));
      copy(temporary, range(bottom[1]));
    }
    requests.push({ deleteSheet: { sheetId: temporarySheetId } });
  }
  desired.forEach((slot, index) => anchors.set(slot, { row: bottom[index].row, col: bottom[index].col }));
  // Slots 5/6 keep their complete formatting as their blocks move. Only the
  // enabled/disabled slots need a palette change; an ordinary refresh must not
  // erase per-player formatting from occupied teams.
  const styleSlots = expanded ? (requests.length ? [7, 8] : []) : [7, 8];
  const styleRequests = styleSlots.map((slot) => ({ updateCells: {
    range: range(anchors.get(slot)), rows: !expanded && slot >= 7 ? formats.dark : formats.normal,
    fields: "userEnteredFormat"
  } }));
  return { requests, styleRequests, rows: anchors, expanded };
}

module.exports = { teamsLayoutPlan };
