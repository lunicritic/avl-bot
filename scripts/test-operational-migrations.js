const assert = require("assert");

const {
  CLOSE_TRANSACTIONS_MIGRATION_ID,
  EXPAND_SCOPED_PLAYOFF_TRANSACTION_SOURCES_MIGRATION_ID,
  FORCE_ADD_SAMPLEPLAYER_MIGRATION_ID,
  OPEN_SCOPED_PLAYOFF_TRANSACTIONS_MIGRATION_ID,
  RESTORE_CLUBRED_HISTORICAL_LEADERSHIP_MIGRATION_ID,
  applyCloseTransactionsMigration,
  planForceAddSampleplayerDocuments,
  planExpandScopedPlayoffTransactionSourcesDocuments,
  planOpenScopedPlayoffTransactionsDocuments,
  planRestoreClubredHistoricalLeadershipDocuments,
  planCloseTransactionsMigration,
  runOperationalMigrations
} = require("../src/operational-migrations");

async function main() {
  const democlub14Id = "team_s4_demo_17";
  const sampleclubId = "team_s4_demo_20";
  const scopedPlan = planOpenScopedPlayoffTransactionsDocuments({
    season: { id: "s4" },
    state: {
      transactions_open: false,
      match_deadline_team_locks: [
        { season_id: "s4", team_id: democlub14Id },
        { season_id: "s4", team_id: "other-team" }
      ]
    },
    teams: [
      { id: democlub14Id, name: "DemoClub14" },
      { id: sampleclubId, name: "Example United" },
      { id: "team_s4_demo_21", name: "Samplegold" },
      { id: "team_s4_exampleteam05", name: "EXAMPLETEAM05" }
    ],
    season_teams: [
      { season_id: "s4", team_id: democlub14Id, status: "active" },
      { season_id: "s4", team_id: sampleclubId, status: "active" },
      { season_id: "s4", team_id: "team_s4_demo_21", status: "active" },
      { season_id: "s4", team_id: "team_s4_exampleteam05", status: "active" }
    ],
    matches: [
      {
        id: "democlub14-match",
        season_id: "s4",
        stage_type: "playoffs",
        status: "scheduled",
        start_timestamp: 1_788_588_000,
        team_a_id: democlub14Id,
        team_b_id: "clubred"
      },
      {
        id: "sampleclub-match",
        season_id: "s4",
        stage_type: "playoffs",
        status: "scheduled",
        start_timestamp: 1_788_598_800,
        team_a_id: sampleclubId,
        team_b_id: "samplecity"
      }
    ]
  }, "2026-09-03T00:00:00.000Z");

  assert.strictEqual(scopedPlan.applied, true);
  assert.strictEqual(
    scopedPlan.migrationId,
    OPEN_SCOPED_PLAYOFF_TRANSACTIONS_MIGRATION_ID
  );
  assert.strictEqual(scopedPlan.documents.state.transactions_open, false);
  assert.strictEqual(
    scopedPlan.documents.state.scoped_transaction_window_open_pending,
    true,
    "the public window must remain closed until Discord accepts the opening post"
  );
  assert.deepStrictEqual(scopedPlan.documents.state.transaction_window_team_ids, [
    democlub14Id,
    sampleclubId
  ]);
  assert.deepStrictEqual(scopedPlan.documents.state.transaction_window_team_names, [
    "DemoClub14",
    "Example United"
  ]);
  assert.deepStrictEqual(scopedPlan.documents.state.match_deadline_team_locks, [
    { season_id: "s4", team_id: "other-team" }
  ]);
  assert.strictEqual(scopedPlan.removedLockCount, 1);
  assert.strictEqual(
    planOpenScopedPlayoffTransactionsDocuments(scopedPlan.documents).applied,
    false,
    "the scoped transaction migration must be idempotent"
  );
  const expandedSourcePlan = planExpandScopedPlayoffTransactionSourcesDocuments(
    scopedPlan.documents
  );
  assert.strictEqual(expandedSourcePlan.applied, true);
  assert.strictEqual(
    expandedSourcePlan.migrationId,
    EXPAND_SCOPED_PLAYOFF_TRANSACTION_SOURCES_MIGRATION_ID
  );
  assert.deepStrictEqual(
    expandedSourcePlan.documents.state.transaction_window_source_team_ids,
    ["team_s4_demo_21", "team_s4_exampleteam05"]
  );
  assert.strictEqual(
    planExpandScopedPlayoffTransactionSourcesDocuments(
      expandedSourcePlan.documents
    ).applied,
    false,
    "the source-team expansion migration must be idempotent"
  );

  const forceAddPlan = planForceAddSampleplayerDocuments({
    season: { id: "s4" },
    state: {},
    people: [{
      id: "saen",
      discord_id: "10000418404733454",
      roblox_username: "Sampleplayer"
    }],
    teams: [{ id: "saving", name: "Amber Orbit" }],
    season_teams: [{ season_id: "s4", team_id: "saving", status: "active" }],
    roster_memberships: [
      { id: "captain", season_id: "s4", team_id: "saving", person_id: "captain", role: "captain", roster_slot: 1, status: "active" }
    ],
    transactions: [],
    assignments: [],
    results: [{
      match_id: "s4-q-r1-m1",
      staff: { side_referees: [] }
    }]
  }, "2026-08-10T00:00:00.000Z");
  assert.strictEqual(forceAddPlan.applied, true);
  assert.strictEqual(forceAddPlan.migrationId, FORCE_ADD_SAMPLEPLAYER_MIGRATION_ID);
  assert.deepStrictEqual(
    forceAddPlan.documents.roster_memberships.find((membership) => membership.person_id === "saen"),
    {
      id: "membership_s4_sampleplayer_amber_orbit",
      season_id: "s4",
      team_id: "saving",
      person_id: "saen",
      role: "player",
      roster_slot: 3,
      status: "active",
      joined_at: "2026-08-10T00:00:00.000Z",
      created_at: "2026-08-10T00:00:00.000Z",
      updated_at: "2026-08-10T00:00:00.000Z"
    }
  );
  assert.strictEqual(forceAddPlan.documents.transactions.length, 1);
  assert.strictEqual(
    forceAddPlan.documents.transactions[0].transaction_log_deliveries[0].kind,
    "transactions"
  );
  assert.deepStrictEqual(
    forceAddPlan.documents.results[0].staff.side_referees,
    ["10000418404733454"]
  );
  assert.strictEqual(
    forceAddPlan.documents.assignments[0].role_type,
    "side_referee"
  );

  const historicalLeadershipPlan = planRestoreClubredHistoricalLeadershipDocuments({
    state: {},
    matches: [
      {
        id: "s4-q-r1-m4",
        status: "completed",
        team_a_id: "team_s4_other",
        team_b_id: "team_s4_demo_19",
        leadership_contact_snapshots: {
          team_a: [{ role: "Captain", discord_id: "other-captain" }]
        }
      },
      {
        id: "s4-q-r2-m1",
        status: "completed",
        team_a_id: "team_s4_demo_19",
        team_b_id: "team_s4_other"
      }
    ]
  }, "2026-08-19T00:00:00.000Z");
  const expectedClubredContacts = [
    { role: "Captain", discord_id: "10000347115977333" },
    { role: "Vice Captain", discord_id: "10000758006161055" }
  ];

  assert.strictEqual(historicalLeadershipPlan.applied, true);
  assert.strictEqual(
    historicalLeadershipPlan.migrationId,
    RESTORE_CLUBRED_HISTORICAL_LEADERSHIP_MIGRATION_ID
  );
  assert.deepStrictEqual(historicalLeadershipPlan.updatedMatchIds, [
    "s4-q-r1-m4",
    "s4-q-r2-m1"
  ]);
  assert.deepStrictEqual(
    historicalLeadershipPlan.documents.matches[0].leadership_contact_snapshots,
    {
      team_a: [{ role: "Captain", discord_id: "other-captain" }],
      team_b: expectedClubredContacts
    }
  );
  assert.deepStrictEqual(
    historicalLeadershipPlan.documents.matches[1].leadership_contact_snapshots.team_a,
    expectedClubredContacts
  );
  assert.strictEqual(
    planRestoreClubredHistoricalLeadershipDocuments(
      historicalLeadershipPlan.documents
    ).applied,
    false,
    "the historical leadership migration must be idempotent"
  );

  const originalState = {
    transactions_open: true,
    preserved_setting: "preserved"
  };
  const plan = planCloseTransactionsMigration(originalState);

  assert.strictEqual(plan.applied, true);
  assert.strictEqual(plan.previousTransactionsOpen, true);
  assert.strictEqual(plan.nextState.transactions_open, false);
  assert.strictEqual(plan.nextState.preserved_setting, "preserved");
  assert.deepStrictEqual(plan.nextState.applied_operational_migrations, [
    CLOSE_TRANSACTIONS_MIGRATION_ID
  ]);
  assert.strictEqual(originalState.transactions_open, true);
  assert.strictEqual(originalState.applied_operational_migrations, undefined);

  const alreadyClosedPlan = planCloseTransactionsMigration({
    transactions_open: false
  });
  assert.strictEqual(alreadyClosedPlan.applied, true);
  assert.deepStrictEqual(alreadyClosedPlan.nextState.applied_operational_migrations, [
    CLOSE_TRANSACTIONS_MIGRATION_ID
  ]);

  let state = originalState;
  const events = [];
  let flushCount = 0;
  const dependencies = {
    loadState: () => state,
    mutateState: (updater) => {
      state = updater(state);
      events.push("mutated");
      return state;
    },
    flushDataStore: async () => {
      flushCount += 1;
      events.push("flushed");
    },
    queueDataStoreAuditEvent: (eventType, actorId, payload) => {
      events.push("audited");
      assert.strictEqual(eventType, "operational_migration.applied");
      assert.strictEqual(actorId, null);
      assert.deepStrictEqual(payload, {
        migration_id: CLOSE_TRANSACTIONS_MIGRATION_ID,
        previous_transactions_open: true,
        transactions_open: false
      });
    }
  };

  assert.deepStrictEqual(await runOperationalMigrations(dependencies), [], "Fresh installs must never apply historical one-off transaction changes");
  const firstRun = await applyCloseTransactionsMigration(dependencies);

  assert.deepStrictEqual(firstRun, {
    applied: true,
    migrationId: CLOSE_TRANSACTIONS_MIGRATION_ID,
    previousTransactionsOpen: true
  });
  assert.strictEqual(state.transactions_open, false);
  assert.deepStrictEqual(state.applied_operational_migrations, [
    CLOSE_TRANSACTIONS_MIGRATION_ID
  ]);
  assert.deepStrictEqual(events, ["mutated", "audited", "flushed"]);
  assert.strictEqual(flushCount, 1);

  state = { ...state, transactions_open: true };
  events.length = 0;
  const secondRun = await applyCloseTransactionsMigration(dependencies);

  assert.deepStrictEqual(secondRun, {
    applied: false,
    migrationId: CLOSE_TRANSACTIONS_MIGRATION_ID
  });
  assert.strictEqual(
    state.transactions_open,
    true,
    "an applied migration must not close transactions after Council reopens them"
  );
  assert.deepStrictEqual(events, []);
  assert.strictEqual(flushCount, 1);

  console.log("Operational migration tests passed.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
