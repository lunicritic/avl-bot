const assert = require("assert");
const { planSeasonFourFullArchive } = require("../src/season-four-archive");
const { reconcileSeasonDocument } = require("../src/season-lifecycle");
const { desiredRoleProjection } = require("../src/role-reconciliation");

async function main() {
  const before = { season: { id: "s4", spreadsheet_sync_enabled: true },
    season_teams: [{ season_id: "s4", team_id: "sampleblue", status: "active",
      captain_person_id: "c", vice_captain_person_ids: ["v"], captain_slot_text: "[ELIMINATED]" },
    { season_id: "s3", team_id: "historical", captain_person_id: "old", status: "active" }],
    roster_memberships: [{ season_id: "s4", team_id: "sampleblue", person_id: "c",
      role: "captain", status: "active", roster_slot: 1 },
    { season_id: "s4", team_id: "sampleblue", person_id: "v", role: "vice_captain", status: "active" },
    { season_id: "s3", role: "captain", status: "active" }], state: {} };
  const { documents } = planSeasonFourFullArchive(before, "2026-10-01T00:00:00.000Z");
  assert.strictEqual(before.season_teams[0].status, "active");
  assert.strictEqual(documents.season_teams[0].status, "archived");
  assert.strictEqual(documents.season_teams[0].captain_person_id, null);
  assert.deepStrictEqual(documents.season_teams[0].vice_captain_person_ids, []);
  assert.strictEqual(documents.season_teams[0].captain_slot_text, "");
  assert.strictEqual(documents.roster_memberships[0].archived_role, "captain");
  assert.strictEqual(documents.roster_memberships[0].status, "archived");
  assert.strictEqual(documents.roster_memberships[1].role, "player");
  assert.deepStrictEqual(documents.season_teams[1], before.season_teams[1]);
  assert.deepStrictEqual(documents.roster_memberships[2], before.roster_memberships[2]);
  assert.deepStrictEqual(planSeasonFourFullArchive(documents).documents, documents);
  const data = { season: documents.season, seasonTeams: documents.season_teams,
    rosterMemberships: documents.roster_memberships, people: [{ id: "c", discord_id: "dc" }],
    teams: [{ id: "sampleblue" }], matches: [] };
  assert.strictEqual(reconcileSeasonDocument(data).season.spreadsheet_sync_enabled, false);
  assert.deepStrictEqual(desiredRoleProjection(data, "s4", "c").desiredRoleIds, []);
  const champions = { ...data, teams: [{ id: "sampleblue", discord_role_id: "ring-role" }],
    oceRings: [{ role_id: "ring-role", season: "AVL S4" }] };
  assert.deepStrictEqual(desiredRoleProjection(champions, "s4", "c").desiredRoleIds, ["ring-role"]);
  assert.deepStrictEqual(desiredRoleProjection(champions, "s5", "c").desiredRoleIds, ["ring-role"],
    "the championship must survive a change of active season");
  assert.deepStrictEqual(desiredRoleProjection({ ...champions,
    rosterMemberships: [{ ...documents.roster_memberships[0], status: "inactive" }] }, "s4", "c").desiredRoleIds, [],
    "players who left before the final archive do not receive a championship role");
  assert.deepStrictEqual(desiredRoleProjection({ ...champions,
    oceRings: [{ role_id: "ring-role", season: "AVL S3" }] }, "s4", "c").desiredRoleIds, []);
  // Every roster writer must stop before accessing Google, even with empty slots.
  const store = require("../src/data");
  const originalLoad = store.loadData;
  store.loadData = () => data;
  delete require.cache[require.resolve("../src/sheets")];
  const sheets = require("../src/sheets");
  try {
    for (const name of ["syncSeasonRosterTextColors", "syncSeasonTeamsLayout",
      "syncSeasonRosterValues", "syncSeasonTeamHeaders"]) {
      assert.strictEqual((await sheets[name]([])).archived, true, name);
    }
  } finally { store.loadData = originalLoad; }
  console.log("Full Season IV archive and spreadsheet freeze tests passed.");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
