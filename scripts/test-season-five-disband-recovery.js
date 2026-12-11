const assert = require("assert/strict");
const { MIGRATION_ID, TRANSACTION_ID, TEAM_ID, REQUESTER_ID, planConfirmedS5DisbandRecovery } = require("../src/season-five-disband-recovery");
const { applicationMembership } = require("../src/season-five-application-messages");

async function main() {
  const source = {
    season: { id: "s5" }, state: { application_enabled: true },
    people: [{ id: "captain", discord_id: REQUESTER_ID }],
    teams: [{ id: TEAM_ID, name: "Example United", status: "active" }, { id: "other", name: "Other team" }],
    season_teams: [{ id: "s5-team", season_id: "s5", team_id: TEAM_ID, status: "active", slot_number: 1, captain_person_id: "captain" },
      { id: "other", season_id: "s5", team_id: "other", status: "active", slot_number: 2 }],
    roster_memberships: [{ id: "captain-roster", person_id: "captain", team_id: TEAM_ID, season_id: "s5", status: "active", role: "captain", roster_slot: 1 },
      { id: "old", person_id: "captain", team_id: "s4-team", season_id: "s4", status: "archived" },
      { id: "other-roster", person_id: "other-player", team_id: "other", season_id: "s5", status: "active" }],
    transactions: [{ id: TRANSACTION_ID, team_id: TEAM_ID, season_id: "s5", type: "team_disbanded", action: "disband", status: "pending_confirmation",
      requested_by_user_id: REQUESTER_ID, requester_membership_id: "captain-roster" }]
  };
  const asData = (docs) => ({ season: docs.season, people: docs.people, seasonTeams: docs.season_teams, rosterMemberships: docs.roster_memberships });
  assert(applicationMembership(asData(source), REQUESTER_ID));
  const original = structuredClone(source), now = "2026-10-09T10:00:00Z";
  const recovery = planConfirmedS5DisbandRecovery(source, now);
  assert(recovery.applied); assert.equal(recovery.closedMemberships, 1);
  assert.equal(applicationMembership(asData(recovery.documents), REQUESTER_ID), undefined);
  assert.equal(recovery.documents.teams[0].status, "former");
  assert.equal(recovery.documents.season_teams[0].status, "disbanded");
  assert.equal(recovery.documents.season_teams[0].captain_person_id, null);
  assert.equal(recovery.documents.roster_memberships[0].left_at, now);
  assert.deepEqual(recovery.documents.roster_memberships.slice(1), source.roster_memberships.slice(1));
  assert.deepEqual(recovery.documents.teams[1], source.teams[1]);
  assert.deepEqual(recovery.documents.season_teams[1], source.season_teams[1]);
  assert.equal(recovery.documents.transactions[0].status, "approved");
  assert.equal(recovery.documents.transactions[0].transaction_log_deliveries[0].transaction_snapshot.status, "approved");
  assert(recovery.documents.state.applied_operational_migrations.includes(MIGRATION_ID));
  assert.equal(planConfirmedS5DisbandRecovery(recovery.documents).applied, false);
  assert.deepEqual(source, original);
  for (const mutate of [
    (docs) => { docs.season.id = "s4"; },
    (docs) => { docs.transactions[0].requested_by_user_id = "different-user"; },
    (docs) => { docs.transactions[0].id = "different-request"; },
    (docs) => { docs.transactions[0].status = "cancelled"; },
    (docs) => { docs.roster_memberships[0].status = "left"; },
    (docs) => { docs.season_teams[0].captain_person_id = "different-captain"; }
  ]) {
    const docs = structuredClone(source); mutate(docs);
    assert.equal(planConfirmedS5DisbandRecovery(docs).applied, false, "never infer disband consent from an unrelated record");
  }

  // Simulate production's database transaction and a Discord reply that fails
  // after role/sheet work. A UI failure must not restore the active captain.
  process.env.DATA_BACKEND = "postgres";
  const names = ["season", "people", "teams", "season_teams", "roster_memberships", "transactions", "team_ignores", "matches", "assignments", "results", "reschedules", "oce_rings", "state"];
  const backing = new Map(names.map((name) => [name, source[name] || []]));
  backing.set("state", { transactions_open: true });
  const databasePath = require.resolve("../src/database");
  require.cache[databasePath] = { id: databasePath, filename: databasePath, loaded: true, exports: {
    isPostgresBackendEnabled: () => true, ensureSchema: async () => {},
    readDocuments: async (keys) => new Map(keys.map((key) => [key, structuredClone(backing.get(key))])),
    upsertDocuments: async (writes) => { for (const [name, value] of writes) backing.set(name, structuredClone(value)); }
  } };
  const { initDataStore, runDataStoreUnitOfWork, updateTransaction, updateSeasonTeam, updateRosterMembership } = require("../src/data");
  await initDataStore({ ensureSchema: false });
  const { acknowledgeConfirmationButton, updateConfirmationAfterCommit } = require("../src/bot");
  const calls = [];
  const interaction = {
    customId: `avl_confirm:confirm:${TRANSACTION_ID}`, deferred: false, replied: false,
    deferUpdate: async () => { calls.push("acknowledged"); interaction.deferred = true; },
    editReply: async () => {
      calls.push("response");
      assert.equal(backing.get("season_teams")[0].status, "disbanded", "reply must run after persistence");
      throw new Error("Unknown Message");
    },
    message: { edit: async () => { throw new Error("Ephemeral messages cannot be edited through channel REST"); } },
    reply: async () => {}, update: async () => {}
  };
  await acknowledgeConfirmationButton(interaction);
  assert.deepEqual(calls, ["acknowledged"]);
  const originalError = console.error, errors = [];
  console.error = (...args) => errors.push(require("node:util").format(...args));
  try {
    await runDataStoreUnitOfWork(async () => {
      updateRosterMembership("captain-roster", { status: "disbanded", left_at: now });
      updateSeasonTeam("s5", TEAM_ID, { status: "disbanded", captain_person_id: null });
      updateTransaction(TRANSACTION_ID, { status: "approved" });
      await updateConfirmationAfterCommit(interaction, { content: "Disbanded", components: [] });
      assert.deepEqual(calls, ["acknowledged"], "do not send success before commit");
    }, { documentNames: ["roster_memberships", "season_teams", "transactions"] });
  } finally { console.error = originalError; }
  assert.deepEqual(calls, ["acknowledged", "response"]);
  assert.equal(backing.get("transactions")[0].status, "approved");
  assert.equal(backing.get("roster_memberships")[0].status, "disbanded");
  assert.equal(errors.length, 1);
  assert(errors[0].includes("Unknown Message"));
  console.log("Season V failed-disband recovery, early acknowledgement, and durable confirmation tests passed.");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
