const assert = require("assert");
const {
  SAMPLEBLUE_TEAM_ID,
  isSeasonFourRoleArchive,
  planSeasonFourRoleArchive
} = require("../src/season-four-archive");
const { desiredRoleProjection } = require("../src/role-reconciliation");
const { buildRosterAvailabilityColorSlots } = require("../src/team-sheet-projection");

const documents = {
  season: { id: "s4" },
  teams: [
    { id: SAMPLEBLUE_TEAM_ID, name: "Sampleblue", discord_role_id: "sampleblue-role" },
    { id: "other", name: "Other", discord_role_id: "other-role" }
  ],
  season_teams: [
    { season_id: "s4", team_id: SAMPLEBLUE_TEAM_ID, status: "active", slot_number: 1,
      captain_person_id: "sampleblue-captain", vice_captain_person_ids: [] },
    { season_id: "s4", team_id: "other", status: "active", slot_number: 2,
      captain_person_id: "other-captain", vice_captain_person_ids: ["other-vice"] },
    { season_id: "s3", team_id: "other", status: "active", slot_number: 2,
      captain_person_id: "historical-captain", vice_captain_person_ids: [] }
  ],
  roster_memberships: [
    { id: "f", season_id: "s4", team_id: SAMPLEBLUE_TEAM_ID, person_id: "sampleblue-captain",
      status: "active", role: "captain", roster_slot: 1 },
    { id: "c", season_id: "s4", team_id: "other", person_id: "other-captain",
      status: "active", role: "captain", roster_slot: 1 },
    { id: "v", season_id: "s4", team_id: "other", person_id: "other-vice",
      status: "active", role: "vice_captain", roster_slot: 2 },
    { id: "h", season_id: "s4", team_id: "other", person_id: "historical-captain",
      status: "inactive", role: "captain", roster_slot: 1 }
  ],
  people: [
    { id: "sampleblue-captain", discord_id: "sampleblue-discord" },
    { id: "other-captain", discord_id: "other-discord" },
    { id: "other-vice", discord_id: "vice-discord" }
  ],
  state: { applied_operational_migrations: [] }
};

const planned = planSeasonFourRoleArchive(documents, "2026-09-27T00:00:00.000Z");
const next = planned.documents;
assert.deepStrictEqual(planned.archivedTeamIds, ["other"]);
assert.strictEqual(planned.clearedLeadershipMemberships, 2);
assert.strictEqual(documents.season.role_archive, undefined, "planning must not mutate its input");
assert.strictEqual(next.season_teams[0].captain_person_id, "sampleblue-captain");
assert.strictEqual(next.season_teams[1].captain_person_id, null);
assert.deepStrictEqual(next.season_teams[1].vice_captain_person_ids, []);
assert.strictEqual(next.season_teams[2].captain_person_id, "historical-captain");
assert.deepStrictEqual(next.roster_memberships.map((item) => item.role), [
  "captain", "player", "player", "captain"
]);
assert(isSeasonFourRoleArchive({ season: next.season }));

const data = {
  season: next.season,
  teams: next.teams,
  seasonTeams: next.season_teams,
  rosterMemberships: next.roster_memberships,
  people: next.people
};
const options = {
  slotRoleIds: new Map([[1, "sampleblue-role"], [2, "other-role"]]),
  captainRoleId: "captain-role",
  viceCaptainRoleId: "vice-role"
};
assert.deepStrictEqual(
  desiredRoleProjection(data, "s4", "sampleblue-captain", options).desiredRoleIds,
  ["sampleblue-role", "captain-role"]
);
assert.deepStrictEqual(
  desiredRoleProjection(data, "s4", "other-captain", options).desiredRoleIds,
  []
);
assert.deepStrictEqual(
  buildRosterAvailabilityColorSlots(data, new Set(), "s4")[1].rosterTextColors,
  Array(13).fill("#E5EDFF")
);

console.log("Season IV role archive tests passed.");
