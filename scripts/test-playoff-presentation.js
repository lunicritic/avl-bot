const assert = require("assert");
const { playoffSheetRow } = require("../src/playoff-sheet-sync");
const { buildSeasonFourPlayoffValueUpdates, buildSeasonFourPlayoffFormatRequests } = require("../src/sheets");

const match = { id: "test", season_id: "s4", stage_type: "playoffs", round_number: 1,
  match_number: 1, team_a_id: "a", team_b_id: "b", status: "completed" };
const result = { match_id: "test", winner_team_id: "b", sets: [
  { team_a_score: 25, team_b_score: 19 }, { team_a_score: 20, team_b_score: 25 }
], wmvp_user_ids: ["w1", "w2"], lmvp_user_ids: ["l1"] };
const data = { matches: [match], teams: [{ id: "a", name: "A" }, { id: "b", name: "B" }],
  people: [{ discord_id: "w1", roblox_username: "Winner1" },
    { discord_id: "w2", roblox_username: "Winner2" }, { discord_id: "l1", roblox_username: "Loser" }],
  assignments: [], seasonTeams: [], results: [result] };
const row = playoffSheetRow(data, match);
assert.strictEqual(row.homeMvps, "Loser");
assert.strictEqual(row.awayMvps, "Winner1, Winner2");
const values = buildSeasonFourPlayoffValueUpdates([row]);
assert.deepStrictEqual(values.find((entry) => entry.range === "PLAYOFFS!J12").values, [["Loser"]]);
const formats = buildSeasonFourPlayoffFormatRequests([row], 123);
const formatAt = (requests, rowIndex, colIndex) => requests.find((entry) =>
  entry.repeatCell.range.startRowIndex === rowIndex &&
  entry.repeatCell.range.startColumnIndex === colIndex).repeatCell.cell.userEnteredFormat;
assert.strictEqual(formatAt(formats, 11, 4).textFormat.bold, true);
assert.strictEqual(formatAt(formats, 12, 4).textFormat.bold, false);
assert.deepStrictEqual(formatAt(formats, 12, 4).textFormat.foregroundColor,
  { red: 185 / 255, green: 205 / 255, blue: 247 / 255 });
assert.deepStrictEqual(formatAt(formats, 11, 4).backgroundColor,
  { red: 22 / 255, green: 32 / 255, blue: 57 / 255 });
assert.deepStrictEqual(formatAt(formats, 12, 4).backgroundColor,
  { red: 15 / 255, green: 24 / 255, blue: 45 / 255 });
assert.deepStrictEqual(formatAt(formats, 11, 6).textFormat.foregroundColor,
  { red: 63 / 255, green: 78 / 255, blue: 111 / 255 });
// A corrected set result must reverse the old winning/losing styles.
const corrected = buildSeasonFourPlayoffFormatRequests([{ ...row,
  homeScores: [19], awayScores: [25], homeMvps: "N/A" }], 123);
assert.strictEqual(formatAt(corrected, 11, 4).textFormat.bold, false);
assert.strictEqual(formatAt(corrected, 12, 4).textFormat.bold, true);
assert.deepStrictEqual(formatAt(corrected, 11, 9).textFormat.foregroundColor,
  { red: 83 / 255, green: 99 / 255, blue: 132 / 255 });
const forfeit = playoffSheetRow({ ...data, results: [{ ...result, quote: "FF",
  wmvp_user_ids: ["ref"], lmvp_user_ids: ["ref"], staff: { main_referee: "ref" } }] }, match);
assert.strictEqual(forfeit.homeMvps, "N/A");
assert.strictEqual(forfeit.awayMvps, "N/A");
const unplayed = playoffSheetRow({ ...data, results: [] }, { ...match, status: "scheduled" });
assert.strictEqual(unplayed.homeMvps, undefined);
assert.strictEqual(unplayed.homeScores, undefined);
console.log("Durable playoff scores and MVP presentation tests passed.");
