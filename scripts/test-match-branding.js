const assert = require("assert");

const { completedMatchBrandingSnapshot } = require("../src/data");
const { replaceMatchVodLabels } = require("../src/bot");
const {
  renderLeagueVodPost,
  renderMatchCard,
  renderPickemAnnouncement,
  renderResultPost
} = require("../src/renderers");

const originalTeams = [
  { id: "a", name: "Alpha", emoji: ":alpha:", icon_url: "https://example.com/alpha.png", discord_role_id: "1" },
  { id: "b", name: "Bravo", emoji: ":bravo:", icon_url: "https://example.com/bravo.png", discord_role_id: "2" }
];
const rebrandedTeams = [
  { id: "a", name: "Apex", emoji: ":apex:", icon_url: "https://example.com/apex.png", discord_role_id: "1" },
  { id: "b", name: "Borealis", emoji: ":borealis:", icon_url: "https://example.com/borealis.png", discord_role_id: "2" }
];
const baseMatch = {
  id: "match-1",
  reference_id: "S4-Q-R2-M1",
  season_id: "s4",
  stage_type: "qualifiers",
  round_number: 2,
  match_number: 1,
  series_type: "BO3",
  team_a_id: "a",
  team_b_id: "b",
  start_timestamp: 1900000000,
  status: "scheduled"
};
const season = { id: "s4", league_name: "AVL", season_roman: "IV", timezone: "Australia/Brisbane" };
const state = { posts: [] };
const data = (teams) => ({ season, teams, matches: [baseMatch], state, assignments: [], results: [], seasonTeams: [], people: [] });

// Before completion, renderers follow the live team rebrand.
assert.match(renderMatchCard(data(originalTeams), baseMatch), /Alpha/);
assert.match(renderMatchCard(data(rebrandedTeams), baseMatch), /Apex/);
assert.match(renderPickemAnnouncement(data(rebrandedTeams), baseMatch), /:apex: Apex VS\. Borealis :borealis:/);

const branding = completedMatchBrandingSnapshot(baseMatch, originalTeams);
assert.deepStrictEqual(branding, {
  team_a: { id: "a", name: "Alpha", emoji: ":alpha:", icon_url: "https://example.com/alpha.png" },
  team_b: { id: "b", name: "Bravo", emoji: ":bravo:", icon_url: "https://example.com/bravo.png" }
});

const completedMatch = { ...baseMatch, status: "completed", team_branding: branding };
const result = {
  winner_team_id: "a",
  loser_team_id: "b",
  team_a_sets: 2,
  team_b_sets: 0,
  sets: [{ team_a_score: 25, team_b_score: 20 }, { team_a_score: 25, team_b_score: 18 }],
  staff: {},
  vod_url: "https://www.youtube.com/watch?v=frozen"
};
const completedData = { ...data(rebrandedTeams), matches: [completedMatch], results: [result] };
const renderedResult = renderResultPost(completedData, completedMatch, result);
assert.strictEqual(
  renderResultPost(completedData, completedMatch, { ...result, winner_undecided: true }),
  renderedResult.replace("Winner: Alpha", "Winner: Undecided")
);

for (const content of [
  renderMatchCard(completedData, completedMatch),
  renderPickemAnnouncement(completedData, completedMatch),
  renderedResult,
  renderLeagueVodPost(completedData, completedMatch, result)
]) {
  assert.match(content, /Alpha/);
  assert.match(content, /Bravo/);
  assert.doesNotMatch(content, /Apex|Borealis/);
}

assert.match(renderedResult, /🎥 \[Match VOD\]/);
assert.doesNotMatch(renderedResult, /\[League VOD\]/);

const legacyResult = "Header\n🎥 [League VOD](<https://example.com/vod?a=1>)\nFooter stays intact";
assert.strictEqual(
  replaceMatchVodLabels(legacyResult),
  "Header\n🎥 [Match VOD](<https://example.com/vod?a=1>)\nFooter stays intact"
);
assert.strictEqual(
  replaceMatchVodLabels("No VOD here"),
  "No VOD here"
);

console.log("Completed-match branding and VOD label migration tests passed.");
