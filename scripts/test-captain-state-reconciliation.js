const assert = require("assert");
const fs = require("fs");
const path = require("path");

const { leadershipPresencePlan } = require("../src/bot");
const { getCaptainContactsForTeam } = require("../src/data");

const captain = {
  id: "captain-person",
  discord_id: "captain-user"
};
const viceCaptain = {
  id: "vice-person",
  discord_id: "vice-user"
};
const team = { id: "team-clubred", name: "CLUBRED" };
const seasonTeam = {
  id: "s4-team-clubred",
  season_id: "s4",
  team_id: team.id,
  status: "active",
  captain_person_id: captain.id,
  vice_captain_person_ids: [viceCaptain.id]
};
const data = {
  season: { id: "s4" },
  people: [captain, viceCaptain],
  teams: [team],
  seasonTeams: [seasonTeam],
  state: { absent_guild_member_ids: [] }
};

assert.deepStrictEqual(
  getCaptainContactsForTeam(data, team).map((contact) => contact.discord_id),
  [captain.discord_id, viceCaptain.discord_id]
);

const plan = leadershipPresencePlan(data, new Set([captain.discord_id]));
assert.deepStrictEqual(plan.leadershipDiscordIds, [captain.discord_id, viceCaptain.discord_id]);
assert.deepStrictEqual(plan.absentGuildMemberIds, [viceCaptain.discord_id]);

const reconciledData = {
  ...data,
  state: { absent_guild_member_ids: plan.absentGuildMemberIds }
};
assert.deepStrictEqual(
  getCaptainContactsForTeam(reconciledData, team).map((contact) => contact.discord_id),
  [captain.discord_id],
  "departed guild members must disappear from matchup leadership contacts"
);
assert.deepStrictEqual(
  getCaptainContactsForTeam(reconciledData, team, {
    includeAbsentGuildMembers: true
  }).map((contact) => contact.discord_id),
  [captain.discord_id, viceCaptain.discord_id],
  "completed matchup history must retain leaders who later left the guild"
);

const botSource = fs.readFileSync(path.join(__dirname, "..", "src", "bot.js"), "utf8");
assert.match(
  botSource,
  /CAPTAIN_STATE_RECONCILE_POLL_MS = 5 \* 60 \* 1000/,
  "captain state must have a five-minute fallback reconciliation interval"
);
assert.match(
  botSource,
  /name: "League matchup captain-state reconciliation worker"[\s\S]*?reconcileLeagueMatchupCaptainState\(\)/,
  "the background worker must reconcile matchup captain state"
);
assert.match(
  botSource,
  /guildMemberFetchMutex\.run\("configured-guild"[\s\S]*?GUILD_MEMBER_CACHE_TTL_MS[\s\S]*?guild\.members\.fetch\(\)/,
  "captain and spreadsheet reconciliation must share a rate-safe guild-member fetch"
);
assert.match(
  botSource,
  /client\.on\("guildMemberRemove"[\s\S]*?reconcileLeagueMatchupCaptainState\(\)/,
  "guild departures must trigger immediate matchup captain reconciliation"
);
assert.match(
  botSource,
  /async function removeMembershipFromTeamRoster[\s\S]*?refreshTrackedMessagesForTeamAfterCommit\(team\.id\)/,
  "roster removals must immediately refresh tracked team messages"
);

const rendererSource = fs.readFileSync(
  path.join(__dirname, "..", "src", "renderers.js"),
  "utf8"
);
assert.match(
  rendererSource,
  /includeAbsentGuildMembers: match\.status === "completed"/,
  "completed matchup cards must render stored historical leadership"
);

console.log("Captain-state reconciliation tests passed.");
