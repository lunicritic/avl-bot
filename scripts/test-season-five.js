process.env.AVL_S5_SPREADSHEET_ID = "test-sheet";
process.env.S5_TEAMS_GID = "102";
process.env.S5_APPLICATIONS_GID = "101";
const assert = require("assert/strict");
const {
  availableS5Slot, availableS5TeamsSlot, normaliseS5Hex, roleLocation, s5BrickInUse, seasonFiveTeamSheet,
  s5TeamEligible, slotAnchor, slotRows, teamsSlotRows, syncSeasonFiveTeamApplications,
  syncSeasonFiveTeamsPage, teamApplicationProjection
} = require("../src/season-five");
const { planSeasonFiveTransition } = require("../src/season-five-transition");
const { reconcileBoostRecord, totalBoostWeeks } = require("../src/boost-history");
const { flagFileForRole, teamsDivider } = require("../src/country-flags");
const { contrastTextHex } = require("../src/sheets");

for (const [background, foreground] of [
  ["#000000", "#FFFFFF"], ["#FFFFFF", "#000000"],
  ["#0000FF", "#FFFFFF"], ["#00FF00", "#000000"],
  ["#FF0060", "#000000"], ["#757575", "#FFFFFF"], ["#777777", "#000000"]
]) assert.equal(contrastTextHex(background), foreground);

assert.equal(flagFileForRole("🇦🇺 Australia"), "Australia.png");
assert.equal(flagFileForRole("🇳🇿"), "New Zealand.png");
assert.equal(flagFileForRole("GMT+10"), null);
assert.equal(teamsDivider(new Map([["a", { name: "---teams---", position: 20 }]])).position, 20);
assert.equal(teamsDivider(new Map([["divider", { name: "⎯⎯⎯ Teams ⎯⎯⎯", position: 120 }]]), "divider").position, 120);

assert.equal(normaliseS5Hex("ff0060"), "#FF0060");
assert.equal(normaliseS5Hex("#FF0060"), "#FF0060");
assert.throws(() => normaliseS5Hex("pink"));
assert.deepEqual(slotAnchor(1), { row: 7, col: 6 });
assert.deepEqual(slotAnchor(8), { row: 25, col: 19 });
assert.deepEqual(slotAnchor(18), { row: 43, col: 71 });
const grid = Array.from({ length: 63 }, () => []);
for (let slot = 1; slot <= 18; slot += 1) {
  const { row, col } = slotAnchor(slot);
  grid[row - 1][col - 1] = String(slot);
  grid[row + 3][col - 1] = "C";
  grid[row + 4][col - 1] = "VC";
  for (let position = 3; position <= 12; position += 1) grid[row + 2 + position][col - 1] = String(position);
}
assert.equal(slotRows(grid).size, 18);
grid[24][18] = "wrong";
assert.equal(slotRows(grid).has(8), false);
const shiftedGrid = grid.map((row) => ["", "", ...row]);
shiftedGrid[24][20] = "8";
assert.equal(slotRows(shiftedGrid).size, 18);
assert.deepEqual(slotRows(shiftedGrid).get(1), { row: 7, col: 8 });
assert.deepEqual(slotRows(shiftedGrid).get(18), { row: 43, col: 73 });
const duplicateGrid = shiftedGrid.map((row) => [...row]);
duplicateGrid[6][5] = "1";
assert.equal(slotRows(duplicateGrid).size, 18, "side-column numbers must not be treated as team slots");
duplicateGrid[10][5] = "C";
duplicateGrid[11][5] = "VC";
assert.throws(() => slotRows(duplicateGrid), /Duplicate Season V slot 1/);
const movedGrid = [[], [], ...shiftedGrid];
assert.deepEqual(slotRows(movedGrid).get(1), { row: 9, col: 8 });
assert.deepEqual(slotRows(movedGrid).get(18), { row: 45, col: 73 });

const source = {
  season: { id: "s4", roster_archive: { archived_at: "2026-10-01" }, spreadsheet_sync_enabled: false },
  state: { application_panel: { messageId: "old" }, transactions_permanently_closed: true },
  teams: [{ id: "old", name: "Archived", brick_color: 21 }, { id: "s5", name: "New", brick_color: 21 }],
  season_teams: [{ team_id: "old", season_id: "s4", status: "archived" }, { team_id: "s5", season_id: "s5", status: "active", slot_number: 1 }],
  roster_memberships: []
};
const result = planSeasonFiveTransition(source);
assert.equal(result.documents.season.id, "s5");
assert.equal(result.documents.season.theme, "Universities");
assert.equal(result.documents.state.archived_seasons.s4.id, "s4");
assert.equal(result.documents.state.archived_application_panel_s4.messageId, "old");
assert.equal(result.documents.state.transactions_permanently_closed, false);
assert.deepEqual(result.documents.season_teams, source.season_teams);
assert.equal(source.season.id, "s4");
assert.throws(() => planSeasonFiveTransition({ ...source, season: { id: "s4" } }));
assert.equal(availableS5Slot({ seasonTeams: source.season_teams }), 2);
const linkData = { seasonTeams: [
  { season_id: "s5", team_id: "temp", registration_status: "temp" },
  { season_id: "s5", team_id: "entered", registration_status: "enrolled" }
] };
assert.equal(seasonFiveTeamSheet(linkData, "temp").label, "Team Applications");
assert.match(seasonFiveTeamSheet(linkData, "temp").url, /gid=101/);
assert.equal(seasonFiveTeamSheet(linkData, "entered").label, "Teams");
assert.match(seasonFiveTeamSheet(linkData, "entered").url, /gid=102/);
assert.equal(availableS5TeamsSlot({ seasonTeams: [{ season_id: "s5", status: "active", registration_status: "enrolled", teams_slot_number: 1 }] }), 2);
const eligibilityRoster = Array.from({ length: 6 }, (_, index) => ({ season_id: "s5", team_id: "s5", status: "active", roster_slot: index + 1 }));
assert.equal(s5TeamEligible({ rosterMemberships: eligibilityRoster }, { status: "active", team_id: "s5", name_status: "green" }), true);
assert.equal(s5TeamEligible({ rosterMemberships: eligibilityRoster.slice(0, 5) }, { status: "active", team_id: "s5", name_status: "green" }), false);
assert.equal(s5TeamEligible({ rosterMemberships: eligibilityRoster }, { status: "active", team_id: "s5", name_status: "yellow" }), false);
assert.equal(s5BrickInUse({ seasonTeams: source.season_teams, teams: source.teams }, 21), true);
assert.equal(s5BrickInUse({ seasonTeams: source.season_teams.slice(0, 1), teams: source.teams }, 21), false);

const member = { roles: { cache: new Map([
  ["flag", { name: "🇦🇺 Australia" }], ["timezone", { name: "GMT+12" }]
]) } };
assert.deepEqual(roleLocation(member), { flagAsset: "Australia.png", relativeTimezone: "+2" });
const projection = teamApplicationProjection({
  teams: source.teams, people: [{ id: "person", discord_id: "user", display_name: "Captain" }],
  rosterMemberships: [{ season_id: "s5", team_id: "s5", person_id: "person", status: "active", roster_slot: 1 }]
}, { id: "s5", name: "New", brick_color: 21, hex_color: "#ff0060" },
{ slot_number: 1, name_status: "yellow", registration_status: "temp" },
{ members: { cache: new Map([["user", member]]) } });
assert.equal(projection.users[0].name, "Captain");
assert.equal(projection.users[0].flagAsset, "Australia.png");
assert.equal(projection.users[1].relativeTimezone, "0");
assert.equal(projection.rosterStatus, "red");

const boost = reconcileBoostRecord(null, "2026-09-01T00:00:00Z", new Date("2026-09-15T00:00:00Z"));
assert.equal(boost.event, "started");
assert.equal(boost.weeks, 2);
const ended = reconcileBoostRecord(boost.record, null, new Date("2026-09-22T00:00:00Z"));
assert.equal(ended.event, "ended");
assert.equal(totalBoostWeeks(ended.record.periods), 3);

(async () => {
  const valueWrites = [];
  const formatWrites = [];
  const sheets = { spreadsheets: {
    get: async () => ({ data: { sheets: [{ properties: { sheetId: 101, title: "TEAM APPS", gridProperties: { rowCount: 63, columnCount: 82 } } }] } }),
    values: {
      get: async () => ({ data: { values: grid } }),
      batchUpdate: async (request) => valueWrites.push(...request.requestBody.data)
    },
    batchUpdate: async (request) => formatWrites.push(...request.requestBody.requests)
  } };
  grid[24][18] = "8";
  const data = {
    season: { id: "s5" },
    teams: [
      { id: "s5-slot1", name: "First", brick_color: 22, hex_color: "#ff0060", icon_url: "https://example.com/stale.png" },
      { id: "s5", name: "New", brick_color: 21, hex_color: "#ff0060", icon_url: "https://example.com/icon.png" }
    ],
    seasonTeams: [
      { season_id: "s5", team_id: "s5-slot1", status: "active", slot_number: 1, name_status: "yellow", registration_status: "temp" },
      { season_id: "s5", team_id: "s5", status: "active", slot_number: 8, name_status: "yellow", registration_status: "temp" },
      { season_id: "s5", team_id: "retired", status: "disbanded", slot_number: 1 }
    ],
    people: [{ id: "person", discord_id: "user", display_name: "Captain" }],
    rosterMemberships: [{ season_id: "s5", team_id: "s5", person_id: "person", status: "active", roster_slot: 1 }]
  };
  const result = await syncSeasonFiveTeamApplications(data, { members: { cache: new Map([["user", member]]) } }, {
    sheets,
    resolveFlagImage: async (fileName) => `https://cdn.discordapp.com/attachments/1/2/${fileName}`,
    resolveTeamIcon: async (team) => `https://cdn.discordapp.com/attachments/1/2/${team.id}.png?ex=fresh`
  });
  assert.equal(result.updated, 2);
  const valueRanges = valueWrites.map((entry) => entry.range);
  assert.ok(valueRanges.includes("'TEAM APPS'!V26"), "team name must use the merged cell anchor in slot 8");
  assert.ok(valueRanges.includes("'TEAM APPS'!X29"), "roster username must use the relative K column");
  assert.ok(valueRanges.includes("'TEAM APPS'!T26"), "icon must use the relative G cell");
  assert.equal(valueWrites.find((entry) => entry.range === "'TEAM APPS'!G8").values[0][0],
    '=IMAGE("https://cdn.discordapp.com/attachments/1/2/s5-slot1.png?ex=fresh")');
  assert.equal(valueWrites.find((entry) => entry.range === "'TEAM APPS'!T26").values[0][0],
    '=IMAGE("https://cdn.discordapp.com/attachments/1/2/s5.png?ex=fresh")');
  assert.equal(valueWrites.find((entry) => entry.range === "'TEAM APPS'!V29").values[0][0],
    '=IMAGE("https://cdn.discordapp.com/attachments/1/2/Australia.png")');
  assert.ok(formatWrites.some((request) => request.updateBorders?.innerVertical && !request.updateBorders?.top && !request.updateBorders?.bottom));
  assert.ok(formatWrites.every((request) => !request.mergeCells && !request.unmergeCells));

  const headerText = (writes, row, col) => writes.find((request) =>
    request.repeatCell?.range.startRowIndex === row - 1 &&
    request.repeatCell?.range.startColumnIndex === col - 1 &&
    request.repeatCell?.cell.userEnteredFormat.textFormat?.foregroundColorStyle)?.repeatCell;
  const black = { red: 0, green: 0, blue: 0 }, white = { red: 1, green: 1, blue: 1 };
  const slot8Header = headerText(formatWrites, 26, 19);
  assert.deepEqual(slot8Header.cell.userEnteredFormat.textFormat.foregroundColor, black);
  assert.deepEqual(slot8Header.cell.userEnteredFormat.textFormat.foregroundColorStyle.rgbColor, black);
  assert.equal(slot8Header.range.endRowIndex, 27, "name and BrickColor rows must both receive readable text");
  assert.equal(slot8Header.range.endColumnIndex, 29);
  assert(!slot8Header.fields.includes("bold"), "contrast updates must preserve existing font weight");

  // A colour change must replace both the RGB and theme-style foreground.
  data.teams[0].hex_color = "#000033";
  formatWrites.length = 0;
  await syncSeasonFiveTeamApplications(data, null, {
    sheets, resolveFlagImage: async () => "https://example.com/unknown.png", resolveTeamIcon: async () => "https://example.com/icon.png"
  });
  assert.deepEqual(headerText(formatWrites, 8, 6).cell.userEnteredFormat.textFormat.foregroundColor, white);

  valueWrites.length = 0;
  formatWrites.length = 0;
  await syncSeasonFiveTeamApplications({ ...data, seasonTeams: [
    { season_id: "s5", team_id: "s5-slot1", status: "disbanded", slot_number: 1 }
  ] }, null, { sheets, resolveFlagImage: async () => "https://example.com/unknown.png" });
  assert.equal(valueWrites.find((entry) => entry.range === "'TEAM APPS'!I8").values[0][0], "TEAM NAME");
  assert.equal(valueWrites.find((entry) => entry.range === "'TEAM APPS'!G8").values[0][0], "");
  assert.equal(valueWrites.find((entry) => entry.range === "'TEAM APPS'!K11").values[0][0], "");
  assert.equal(valueWrites.find((entry) => entry.range === "'TEAM APPS'!O11").values[0][0], 0);
  assert.ok(formatWrites.some((request) => request.repeatCell?.range?.startColumnIndex === 4 &&
    Math.round(request.repeatCell.cell.userEnteredFormat.backgroundColor.red * 255) === 241));
  assert.deepEqual(headerText(formatWrites, 8, 6).cell.userEnteredFormat.textFormat.foregroundColor, white,
    "a vacated dark header must reset to white text");

  // The live template has two inserted columns. All writes, including cleanup,
  // must follow the numbered headers without touching the former locations.
  sheets.spreadsheets.values.get = async () => ({ data: { values: shiftedGrid } });
  valueWrites.length = 0;
  formatWrites.length = 0;
  await syncSeasonFiveTeamApplications(data, null, { sheets, resolveFlagImage: async () => "https://example.com/unknown.png" });
  assert.equal(valueWrites.find((entry) => entry.range === "'TEAM APPS'!K8").values[0][0], "FIRST");
  assert.equal(valueWrites.find((entry) => entry.range === "'TEAM APPS'!X26").values[0][0], "NEW");
  assert.equal(valueWrites.find((entry) => entry.range === "'TEAM APPS'!Z29").values[0][0], "Captain");
  assert.ok(valueWrites.some((entry) => entry.range === "'TEAM APPS'!I8" && entry.values[0][0].startsWith("=IMAGE(")));
  assert.deepEqual(headerText(formatWrites, 8, 8).cell.userEnteredFormat.textFormat.foregroundColor, white);
  valueWrites.length = 0;
  await syncSeasonFiveTeamApplications({ ...data, seasonTeams: [
    { season_id: "s5", team_id: "s5-slot1", status: "disbanded", slot_number: 1 }
  ] }, null, { sheets, resolveFlagImage: async () => "https://example.com/unknown.png" });
  assert.equal(valueWrites.find((entry) => entry.range === "'TEAM APPS'!K8").values[0][0], "TEAM NAME");
  assert.equal(valueWrites.find((entry) => entry.range === "'TEAM APPS'!M11").values[0][0], "");

  // Transaction projections follow the current slot block, including gaps for
  // Vice Captain, removals, and eligibility changes at six active members.
  sheets.spreadsheets.values.get = async () => ({ data: { values: movedGrid } });
  const transactionData = {
    ...data,
    people: [...data.people, { id: "spy", roblox_username: "SpyRoblox" }],
    rosterMemberships: [...data.rosterMemberships,
      { season_id: "s5", team_id: "s5", person_id: "spy", status: "active", roster_slot: 3 }]
  };
  const syncTransaction = async () => {
    valueWrites.length = 0;
    formatWrites.length = 0;
    await syncSeasonFiveTeamApplications(transactionData, null, { sheets, resolveFlagImage: async () => "https://example.com/unknown.png" });
  };
  const writtenValue = (cell) => valueWrites.find((entry) => entry.range === `'TEAM APPS'!${cell}`)?.values[0][0];
  await syncTransaction();
  assert.equal(writtenValue("Z31"), "Captain");
  assert.equal(writtenValue("Z32"), "", "an empty Vice Captain slot stays empty");
  assert.equal(writtenValue("Z33"), "SpyRoblox", "an avladd player belongs in roster slot 3");
  assert.ok(valueWrites.every((entry) => !/![A-G]\d+$/.test(entry.range)), "side-column values stay untouched");
  assert.ok(formatWrites.every((request) =>
    (request.repeatCell || request.updateBorders).range.startColumnIndex >= 6), "side-column formatting stays untouched");
  transactionData.rosterMemberships[1].roster_slot = 2;
  await syncTransaction();
  assert.equal(writtenValue("Z32"), "SpyRoblox", "Vice Captain promotion moves the player");
  assert.equal(writtenValue("Z33"), "", "promotion clears the previous player slot");
  transactionData.rosterMemberships[1].status = "removed";
  await syncTransaction();
  assert.equal(writtenValue("Z32"), "", "avlremove clears the sheet cell");
  for (let position = 3; position <= 7; position += 1) {
    transactionData.people.push({ id: `player${position}`, roblox_username: `Player${position}` });
    transactionData.rosterMemberships.push({ season_id: "s5", team_id: "s5", person_id: `player${position}`,
      status: "active", roster_slot: position });
  }
  await syncTransaction();
  const rosterIndicator = () => formatWrites.find((request) => request.repeatCell?.range.startRowIndex === 29 &&
    request.repeatCell.range.startColumnIndex === 19)?.repeatCell.cell.userEnteredFormat.backgroundColor;
  assert.equal(Math.round(rosterIndicator().green * 255), 219, "six active members mark the roster green");
  transactionData.rosterMemberships.at(-1).status = "removed";
  await syncTransaction();
  assert.equal(Math.round(rosterIndicator().red * 255), 241, "dropping below six marks the roster red");
  assert.equal(writtenValue("Z37"), "", "removed players are cleared even after eligibility changes");
  const missingSlotGrid = movedGrid.map((row) => [...row]);
  missingSlotGrid[26][20] = "";
  sheets.spreadsheets.values.get = async () => ({ data: { values: missingSlotGrid } });
  valueWrites.length = 0;
  formatWrites.length = 0;
  await assert.rejects(syncSeasonFiveTeamApplications(transactionData, null, { sheets, resolveFlagImage: async () => "https://example.com/unknown.png" }), /slot 8 was not found/);
  assert.equal(valueWrites.length, 0, "a missing slot must abort before any team values are written");
  assert.equal(formatWrites.length, 0, "a missing slot must abort before formatting is changed");

  const teamsGrid = Array.from({ length: 86 }, () => []);
  for (const [index, slot] of [1, 2, 3, 4, 7, 5, 6, 8].entries()) {
    const row = index < 4 ? 15 : 33;
    const col = 2 + (index % 4) * 12;
    teamsGrid[row][col] = String(slot);
    teamsGrid[row + 4][col] = "C";
    teamsGrid[row + 5][col] = "VC";
  }
  assert.deepEqual(teamsSlotRows(teamsGrid).get(5), { row: 34, col: 15 });
  assert.deepEqual(teamsSlotRows([[], ...teamsGrid.map((row) => ["", "", ...row])]).get(5), { row: 35, col: 17 });
  valueWrites.length = 0;
  formatWrites.length = 0;
  const teamsSheets = { spreadsheets: {
    get: async () => ({ data: { sheets: [{ properties: { sheetId: 102, title: "TEAMS", gridProperties: { rowCount: 86, columnCount: 51 } } }] } }),
    values: { get: async () => ({ data: { values: teamsGrid } }),
      batchUpdate: async (request) => valueWrites.push(...request.requestBody.data) },
    batchUpdate: async (request) => formatWrites.push(...request.requestBody.requests)
  } };
  const teamsData = { ...data, seasonTeams: [
    { season_id: "s5", team_id: "s5", status: "active", registration_status: "enrolled", teams_slot_number: 5, teams_approved_name: "Approved" },
    { season_id: "s5", team_id: "s5-slot1", status: "disbanded", teams_slot_number: 7 }
  ] };
  const teamsResult = await syncSeasonFiveTeamsPage(teamsData, { members: { cache: new Map([["user", member]]) } }, {
    sheets: teamsSheets, resolveFlagImage: async () => "https://example.com/flag.png",
    resolveTeamIcon: async () => "https://example.com/icon.png?ex=fresh"
  });
  assert.equal(teamsResult.updated, 1);
  assert.equal(valueWrites.find((entry) => entry.range === "'TEAMS'!R35").values[0][0], "APPROVED");
  assert.equal(valueWrites.find((entry) => entry.range === "'TEAMS'!P35").values[0][0], '=IMAGE("https://example.com/icon.png?ex=fresh")');
  assert.equal(valueWrites.find((entry) => entry.range === "'TEAMS'!T38").values[0][0], "Captain");
  assert.equal(valueWrites.find((entry) => entry.range === "'TEAMS'!F35").values[0][0], "TEAM NAME");
  assert.deepEqual(headerText(formatWrites, 35, 15).cell.userEnteredFormat.textFormat.foregroundColor, black);
  assert.deepEqual(headerText(formatWrites, 35, 3).cell.userEnteredFormat.textFormat.foregroundColor, white);
  assert.ok(formatWrites.every((request) => !request.mergeCells && !request.unmergeCells));
  teamsGrid[33][2] = "";
  valueWrites.length = 0;
  await assert.rejects(syncSeasonFiveTeamsPage(teamsData, null, { sheets: teamsSheets }), /TEAMS slots 5–8 must occupy one complete bottom row/);
  assert.equal(valueWrites.length, 0, "missing disbanded slots must not be reported as successfully cleared");
  console.log("Season V application, transition, sheet, and boost tests passed.");
})().catch((error) => { console.error(error); process.exitCode = 1; });
