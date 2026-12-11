process.env.RESULT_BUILDER_SIMULATION_CONTROLLER_USER_ID = "10000320369529050";
process.env.ROUND_RELEASE_REMINDER_USER_ID = "10000320369529050";
process.env.DESCRIPTION_RECIPIENT_USER_ID = "10000320369529050";
process.env.S4_PUBLIC_SHEET_URL = "https://example.invalid/league/resource-1";
process.env.S4_PUBLIC_PLAYLIST_URL = "https://example.invalid/league/resource-2";
process.env.S5_PUBLIC_SHEET_URL = "https://example.invalid/league/resource-3";
process.env.S5_PUBLIC_PLAYLIST_URL = "https://example.invalid/league/resource-4";
process.env.LEAGUE_ROBLOX_GROUP_URL = "https://example.invalid/league/resource-5";
process.env.LEAGUE_ARCHIVE_URL = "https://example.invalid/league/resource-6";
process.env.REGIONAL_ARCHIVE_URL = "https://example.invalid/league/resource-7";
process.env.LEAGUE_RULEBOOK_URL = "https://example.invalid/league/resource-8";
process.env.LEAGUE_DISCORD_INVITE_URL = "https://example.invalid/league/resource-9";
process.env.REGIONAL_DISCORD_INVITE_URL = "https://example.invalid/league/resource-10";
process.env.LEAGUE_GAME_URL = "https://example.invalid/league/resource-11";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const {
  DESCRIPTION_RECIPIENT_USER_ID,
  DESCRIPTION_SEPARATOR,
  MANUAL_FIELD,
  renderYouTubeDescription,
  renderYouTubeDescriptionMessage
} = require("../src/youtube-description");

const data = {
  season: {
    season_number: 4,
    season_roman: "IV",
    default_timezone_label: "GMT+10",
    spreadsheet_url: "https://docs.google.com/spreadsheets/d/example"
  },
  teams: [
    { id: "a", name: "Renamed A", brick_name: "camo", brick_color: 1021 },
    { id: "b", name: "DemoClub13", brick_name: "bright red", brick_color: 21 }
  ],
  people: [
    { id: "captain", discord_id: "1", display_name: "exampleoperator", roblox_username: "CaptainA" },
    { id: "former", discord_id: "2", display_name: "Former", roblox_username: "FormerPlayer" },
    { id: "late", discord_id: "3", display_name: "Late", roblox_username: "LatePlayer" },
    { id: "opponent", discord_id: "4", display_name: "Opp", roblox_username: "Opponent" }
  ],
  rosterMemberships: [
    {
      season_id: "s4", team_id: "a", person_id: "captain", role: "captain",
      roster_slot: 1, status: "active", joined_at: "2026-08-01T00:00:00.000Z", left_at: null
    },
    {
      season_id: "s4", team_id: "a", person_id: "former", role: "player",
      roster_slot: 3, status: "left", joined_at: "2026-08-01T00:00:00.000Z",
      left_at: "2026-08-09T00:00:00.000Z"
    },
    {
      season_id: "s4", team_id: "a", person_id: "late", role: "player",
      roster_slot: 4, status: "active", joined_at: "2026-08-09T00:00:00.000Z", left_at: null
    },
    {
      season_id: "s4", team_id: "b", person_id: "opponent", role: "vice_captain",
      roster_slot: 2, status: "active", joined_at: "2026-08-01T00:00:00.000Z", left_at: null
    }
  ]
};

const match = {
  id: "s4-q-r1-m1",
  reference_id: "S4-Q-R1-M1",
  season_id: "s4",
  stage_type: "qualifiers",
  round_number: 1,
  match_number: 1,
  team_a_id: "a",
  team_b_id: "b",
  start_timestamp: Date.parse("2026-08-08T07:00:00.000Z") / 1000,
  team_branding: {
    team_a: { id: "a", name: "SAMPLETOWN SPARTANS" },
    team_b: { id: "b", name: "DemoClub13" }
  }
};

const result = {
  match_id: match.id,
  quote: "A close match.",
  submitted_by_user_id: "1",
  team_a_sets: 1,
  team_b_sets: 2,
  winner_team_id: "b",
  sets: [
    { team_a_score: 23, team_b_score: 25 },
    { team_a_score: 25, team_b_score: 21 },
    { team_a_score: 20, team_b_score: 25 }
  ],
  wmvp_user_ids: ["4"],
  lmvp_user_ids: ["2"],
  vod_recorder_user_id: "1",
  staff: {
    main_referee: "1",
    side_referees: [],
    recorder: "1",
    streamer: "4"
  }
};

const rendered = renderYouTubeDescription(data, match, result);
assert.strictEqual(
  renderYouTubeDescription(data, match, { ...result, winner_undecided: true }).text,
  rendered.text.replace(/Winner: [^\n]+/, "Winner: Undecided")
);
assert.strictEqual(
  rendered.title,
  "[AVL] SAMPLETOWN SPARTANS VS. DemoClub13 | Season IV Round I Qualifiers: Match 1 | Volleyball 4.2"
);
assert.ok(rendered.body.includes("L: Camo - SAMPLETOWN SPARTANS [1021]"));
assert.ok(rendered.body.includes("R: Bright Red - DemoClub13 [21]"));
assert.ok(rendered.body.includes("Date: Saturday 08/08/2026"));
assert.ok(rendered.body.includes("Time: 5:00 PM GMT+10"));
assert.ok(rendered.body.includes("WMVP: Opponent"));
assert.ok(rendered.body.includes(`Thumbnail image: ${MANUAL_FIELD}`));
assert.doesNotMatch(rendered.body, /stat.track|Lineup:|Stat Tracking Template|DM @exampleoperator/i);
assert.strictEqual(rendered.body.split(DESCRIPTION_SEPARATOR).length - 1, 4);
assert.ok(rendered.body.includes(`Streamer: Opponent\n\n${DESCRIPTION_SEPARATOR}\n\nMoments\n`));
assert.ok(rendered.body.includes(`${MANUAL_FIELD} | Postgame\n\n${DESCRIPTION_SEPARATOR}\n\nRelevant Links:`));
assert.ok(rendered.body.includes(`${MANUAL_FIELD} | 1st Set`));
assert.ok(rendered.body.includes(`${MANUAL_FIELD} | 3rd Set`));
assert.ok(!rendered.body.includes(`${MANUAL_FIELD} | 4th Set`));
assert.ok(rendered.body.includes(`${MANUAL_FIELD} | Postgame`));
assert.ok(rendered.body.includes(
  "AVL S4 Spreadsheet: https://example.invalid/league/resource-1"
));
assert.ok(!rendered.body.includes("https://docs.google.com/spreadsheets/d/example"));
assert.strictEqual(rendered.text, rendered.body);
assert.ok(rendered.text.startsWith("Australia Volleyball League | Season IV\n"));
assert.ok(!rendered.text.includes(rendered.title));

const seasonFiveData = { ...data, season: { ...data.season, season_number: 5, season_roman: "V" } };
const seasonFiveMatch = { ...match, id: "s5-q-r1-m1", reference_id: "S5-Q-R1-M1", season_id: "s5" };
const seasonFive = renderYouTubeDescription(seasonFiveData, seasonFiveMatch, result);
assert.ok(seasonFive.title.includes("Season V Round I Qualifiers: Match 1"));
assert.ok(seasonFive.body.startsWith("Australia Volleyball League | Season V\n"));
assert.ok(seasonFive.body.includes("AVL Season V - Round I Qualifiers: Match 1"));
assert.ok(seasonFive.body.includes(
  "AVL S5 Spreadsheet: https://example.invalid/league/resource-3"
));
assert.ok(seasonFive.body.includes(
  "AVL S5 YouTube Playlist: https://example.invalid/league/resource-4"
));
assert.doesNotMatch(seasonFive.body, /AVL S4|PLSGEI5kgmAnc|exampleResource004|stat.track|Lineup:/i);
assert.strictEqual(seasonFive.body.split(DESCRIPTION_SEPARATOR).length - 1, 4);
assert.ok(seasonFive.body.includes(`Streamer: Opponent\n\n${DESCRIPTION_SEPARATOR}\n\nMoments\n`));
assert.ok(seasonFive.body.includes(`${MANUAL_FIELD} | Postgame\n\n${DESCRIPTION_SEPARATOR}\n\nRelevant Links:`));
assert.strictEqual(
  renderYouTubeDescription(seasonFiveData, seasonFiveMatch, { ...result, moments: ["0:00 | First serve"] }).body,
  seasonFive.body.replace(/Moments\n[\s\S]*?\n\n(?=⎯)/u, "Moments\n0:00 | First serve\n\n")
);
const seasonFiveMessage = renderYouTubeDescriptionMessage(seasonFiveData, seasonFiveMatch, result);
assert.strictEqual(seasonFiveMessage.filename, "S5-Q-R1-M1-youtube-description.txt");
assert.strictEqual(seasonFiveMessage.text, seasonFive.body);

const playoffDescription = renderYouTubeDescription(data, {
  ...match,
  id: "s4-p-r2-m4",
  reference_id: "S4-P-R2-M4",
  stage_type: "playoffs",
  round_number: 2,
  title_round_number: 1,
  match_number: 4,
  subtitle: "Losers Round 1",
  series_type: "BO3"
}, result);
assert.strictEqual(
  playoffDescription.title,
  "[AVL] SAMPLETOWN SPARTANS VS. DemoClub13 | Season IV Round I Playoffs: Losers Round 1 | Volleyball 4.2"
);
assert.ok(playoffDescription.body.includes("AVL Season IV - Round I Playoffs: Losers Round 1"));

const message = renderYouTubeDescriptionMessage(data, match, result);
assert.strictEqual(DESCRIPTION_RECIPIENT_USER_ID, "10000320369529050");
assert.strictEqual(
  message.content,
  `<@10000320369529050>\n\`\`\`\n${rendered.title}\n\`\`\``
);
assert.strictEqual(message.filename, "S4-Q-R1-M1-youtube-description.txt");
assert.strictEqual(message.text, rendered.text);

const botSource = fs.readFileSync(path.join(__dirname, "..", "src", "bot.js"), "utf8");
const commandSource = botSource.slice(
  botSource.indexOf("function createCommands"),
  botSource.indexOf("function getWebhookUrl")
);
const builderSource = botSource.slice(
  botSource.indexOf("async function finalizeResultBuilder"),
  botSource.indexOf("async function handleResultBuilderButton")
);
const resultsSource = botSource.slice(
  botSource.indexOf("async function handleResults(interaction)"),
  botSource.indexOf("async function handleResultsEdit")
);
const resultsEditSource = botSource.slice(
  botSource.indexOf("async function handleResultsEdit"),
  botSource.indexOf("async function handleVod")
);

assert.doesNotMatch(commandSource, /\.setName\("description"\)/);
assert.match(builderSource, /await upsertDescriptionPost\(matchId\)/);
assert.match(resultsSource, /await upsertDescriptionPost\(match\.id\)/);
assert.match(resultsEditSource, /await upsertDescriptionPost\(match\.id\)/);

console.log("Description generator checks passed.");
