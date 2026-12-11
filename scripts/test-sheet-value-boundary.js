process.env.AVL_S5_SPREADSHEET_ID = "test-sheet";
process.env.S5_TEAMS_GID = "102";
process.env.S5_APPLICATIONS_GID = "101";
const assert = require("node:assert/strict");
const { buildSeasonFourPlayoffValueUpdates, writeSheetValues } = require("../src/sheets");
const { syncSeasonFiveTeamApplications, syncSeasonFiveTeamsPage } = require("../src/season-five");
const { imageCells } = require("../src/sheet-image-cells");

function fakeSheet(title) {
  const values = Array.from({ length: 55 }, () => []);
  for (const [index, slot] of [1, 2, 3, 4, 7, 5, 6, 8].entries()) {
    const r = index < 4 ? 7 : 29, c = (index % 4) * 12 + 2;
    values[r][c] = String(slot);
    values[r + 4][c] = "C";
    values[r + 5][c] = "VC";
  }
  const writes = { RAW: [], USER_ENTERED: [] };
  return { writes, sheets: { spreadsheets: {
    get: async () => ({ data: { sheets: [{ properties: { sheetId: 1, title, gridProperties: { rowCount: 55, columnCount: 50 } } }] } }),
    values: { get: async () => ({ data: { values } }),
      batchUpdate: async ({ requestBody }) => {
        for (const entry of requestBody.data) {
          assert.deepEqual(Object.keys(entry).sort(), ["range", "values"]);
          writes[requestBody.valueInputOption].push(...entry.values.flat());
        }
      } },
    batchUpdate: async () => {}
  } } };
}

(async () => {
  const text = "=1+1", player = "=2+2", approved = "=3+3";
  const data = { season: { id: "s5" }, teams: [{ id: "team", name: text, brick_color: 21, hex_color: "#FFFFFF", icon_url: "https://example.org/icon.png" }],
    people: [{ id: "player", discord_id: "member", display_name: player }],
    seasonTeams: [{ season_id: "s5", status: "active", team_id: "team", slot_number: 1, teams_slot_number: 1, registration_status: "enrolled", teams_approved_name: approved }],
    rosterMemberships: [{ season_id: "s5", status: "active", team_id: "team", person_id: "player", roster_slot: 1 }] };
  for (const [title, name, sync] of [["TEAM APPS", text, syncSeasonFiveTeamApplications], ["TEAMS", approved, syncSeasonFiveTeamsPage]]) {
    const { sheets, writes } = fakeSheet(title);
    await sync(data, null, { sheets, resolveFlagImage: async () => "https://example.org/flag.png" });
    assert.ok(writes.RAW.includes(name) && writes.RAW.includes(player));
    assert.ok(writes.RAW.includes(21) && writes.RAW.includes(0));
    assert.deepEqual(writes.USER_ENTERED, ['=IMAGE("https://example.org/icon.png")', '=IMAGE("https://example.org/flag.png")']);
  }

  const { sheets, writes } = fakeSheet("PLAYOFFS");
  const row = { matchNumber: 1, homeTeamName: text, awayTeamName: "001", homeMvps: player, referees: approved,
    homeScores: ["25", 19], vodUrl: 'https://example.org/watch?label="game"', statsUrl: "https://example.org/stats" };
  await writeSheetValues(sheets, "fixture", buildSeasonFourPlayoffValueUpdates([row]));
  for (const value of [text, player, approved, "001", 25, 19, "-"]) assert.ok(writes.RAW.includes(value));
  assert.equal(writes.USER_ENTERED.length, 2);
  assert.ok(writes.USER_ENTERED.every(value => value.startsWith("=HYPERLINK(")));
  assert.ok(writes.USER_ENTERED[0].includes('label=""game""'));

  const formula = '=IMAGE("https://example.org/Unknown%20Flag.png")';
  const cell = value => ({ userEnteredValue: value });
  assert.deepEqual(imageCells({ sheets: [{ properties: { title: "Sheet" }, data: [{ rowData: [{
    values: [cell({ stringValue: formula }), cell({ formulaValue: formula })] }] }] }] }, () => true)
    .map(item => item.range), ["'Sheet'!B1"]);
  console.log("Sheet literal and formula boundary tests passed.");
})().catch(error => { console.error(error); process.exitCode = 1; });
