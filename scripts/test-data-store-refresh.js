const assert = require("assert");
const { renderMatchCard } = require("../src/renderers");

const DOCUMENT_NAMES = [
  "season",
  "people",
  "teams",
  "season_teams",
  "roster_memberships",
  "transactions",
  "team_ignores",
  "matches",
  "assignments",
  "results",
  "reschedules",
  "oce_rings",
  "state"
];

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

async function main() {
  process.env.DATA_BACKEND = "postgres";

  const backingDocuments = new Map(
    DOCUMENT_NAMES.map((name) => [
      name,
      name === "season"
        ? { id: "test-season" }
        : name === "state"
          ? { transactions_open: false }
          : []
    ])
  );
  const writeBatches = [];
  const auditBatches = [];
  let blockNextRead = false;
  let releaseBlockedRead = null;
  let markReadStarted = null;
  let blockNextWrite = false;
  let failNextWrite = false;
  let releaseBlockedWrite = null;
  let markWriteStarted = null;
  const blockedReadStarted = new Promise((resolve) => {
    markReadStarted = resolve;
  });

  const persistDocuments = async (documents) => {
    const batch = documents.map(([name, value]) => [name, clone(value)]);
    writeBatches.push(batch);

    if (failNextWrite) {
      failNextWrite = false;
      throw new Error("simulated database write failure");
    }

    if (blockNextWrite) {
      blockNextWrite = false;
      markWriteStarted();
      await new Promise((resolve) => {
        releaseBlockedWrite = resolve;
      });
    }

    for (const [name, value] of batch) {
      backingDocuments.set(name, clone(value));
    }
  };
  const databasePath = require.resolve("../src/database");
  require.cache[databasePath] = {
    id: databasePath,
    filename: databasePath,
    loaded: true,
    exports: {
      ensureSchema: async () => {},
      isPostgresBackendEnabled: () => true,
      readDocuments: async (names) => {
        const snapshot = new Map(
          names
            .filter((name) => backingDocuments.has(name))
            .map((name) => [name, clone(backingDocuments.get(name))])
        );

        if (blockNextRead) {
          blockNextRead = false;
          markReadStarted();
          await new Promise((resolve) => {
            releaseBlockedRead = resolve;
          });
        }

        return snapshot;
      },
      upsertDocuments: persistDocuments,
      upsertDocumentsWithAudit: async (documents, auditEvents) => {
        auditBatches.push(clone(auditEvents));
        await persistDocuments(documents);
      }
    }
  };

  const dataPath = require.resolve("../src/data");
  delete require.cache[dataPath];
  const {
    addRosterMembership,
    appendTransaction,
    flushDataStore,
    initDataStore,
    loadData,
    loadState,
    mutateState,
    queueDataStoreAfterCommit,
    queueDataStoreAuditEvent,
    refreshDataStoreDocuments,
    runDataStoreUnitOfWork,
    savePeople,
    saveState,
    saveTeams,
    updateMatch,
    upsertTeam,
    upsertMatch
  } = require(dataPath);

  await initDataStore();

  const databaseTeams = [{ id: "database-team", name: "Database Team" }];
  const databasePeople = [{ id: "database-person", display_name: "Database Person" }];
  const localTeams = [{ id: "local-team", name: "Local Team" }];
  backingDocuments.set("teams", clone(databaseTeams));
  backingDocuments.set("people", clone(databasePeople));
  blockNextRead = true;

  const refresh = refreshDataStoreDocuments(["teams", "people"]);
  await blockedReadStarted;
  saveTeams(localTeams);
  releaseBlockedRead();

  await refresh;
  await flushDataStore();

  assert.deepStrictEqual(
    loadData().teams,
    localTeams,
    "an in-flight refresh must not overwrite a newer local document"
  );
  assert.deepStrictEqual(
    backingDocuments.get("teams"),
    localTeams,
    "the newer local document must remain the durable value"
  );
  assert.deepStrictEqual(
    loadData().people,
    databasePeople,
    "a local write must not prevent unrelated refreshed documents from applying"
  );

  writeBatches.length = 0;
  const batchedTeams = [{ id: "batched-team", name: "Batched Team" }];
  const batchedPeople = [{ id: "batched-person", display_name: "Batched Person" }];
  saveTeams(batchedTeams);
  savePeople(batchedPeople);
  await flushDataStore();

  assert.strictEqual(
    writeBatches.length,
    1,
    "synchronous document writes must share one database transaction batch"
  );
  assert.deepStrictEqual(
    new Set(writeBatches[0].map(([name]) => name)),
    new Set(["teams", "people"]),
    "the transaction batch must contain every synchronously queued document"
  );

  writeBatches.length = 0;
  auditBatches.length = 0;
  mutateState((state) => ({ ...state, transactions_open: true }));
  queueDataStoreAuditEvent("transactions.status_changed", "council-user", {
    transactions_open: true
  });
  await flushDataStore();
  assert.strictEqual(writeBatches.length, 1);
  assert.deepStrictEqual(writeBatches[0].map(([name]) => name), ["state"]);
  assert.deepStrictEqual(auditBatches, [[{
    eventType: "transactions.status_changed",
    actorId: "council-user",
    payload: { transactions_open: true }
  }]], "state and its audit event must use one transactional drain batch");

  saveTeams([
    { id: "snapshot-a", name: "Snapshot Alpha", emoji: ":alpha:", icon_url: "https://example.com/a.png" },
    { id: "snapshot-b", name: "Snapshot Bravo", emoji: ":bravo:", icon_url: "https://example.com/b.png" }
  ]);
  upsertMatch("snapshot-match", {
    season_id: "test-season",
    team_a_id: "snapshot-a",
    team_b_id: "snapshot-b",
    status: "scheduled"
  });
  const completedMatch = updateMatch("snapshot-match", { status: "completed" });
  assert.deepStrictEqual(completedMatch.team_branding, {
    team_a: { id: "snapshot-a", name: "Snapshot Alpha", emoji: ":alpha:", icon_url: "https://example.com/a.png" },
    team_b: { id: "snapshot-b", name: "Snapshot Bravo", emoji: ":bravo:", icon_url: "https://example.com/b.png" }
  }, "completion must persist the current team branding on the match itself");
  saveTeams([
    { id: "snapshot-a", name: "Rebranded Alpha", emoji: ":apex:" },
    { id: "snapshot-b", name: "Rebranded Bravo", emoji: ":borealis:" }
  ]);
  assert.deepStrictEqual(
    updateMatch("snapshot-match", { completed_at: "2026-08-11T00:00:00.000Z" }).team_branding,
    completedMatch.team_branding,
    "editing a completed match must retain its original branding snapshot"
  );

  // A legacy completed match without team_branding must be frozen before the
  // same upsert-and-refresh path used by /avlteamedit applies a rebrand.
  saveTeams([
    { id: "sampleteam", name: "Sampleteam", emoji: ":sampleteam:", icon_url: "https://example.com/sampleteam.png" },
    { id: "opponent", name: "Opponent", emoji: ":opponent:", icon_url: "https://example.com/opponent.png" }
  ]);
  upsertMatch("completed-sampleteam", {
    season_id: "test-season",
    team_a_id: "sampleteam",
    team_b_id: "opponent",
    status: "completed"
  });
  upsertMatch("future-sampleteam", {
    season_id: "test-season",
    team_a_id: "sampleteam",
    team_b_id: "opponent",
    status: "scheduled"
  });
  upsertTeam("sampleteam", {
    name: "Sampleblue",
    emoji: ":sampleblue:",
    icon_url: "https://example.com/sampleblue.png"
  });
  const rebrandData = loadData();
  const frozenCompletedMatch = rebrandData.matches.find((match) => match.id === "completed-sampleteam");
  const liveFutureMatch = rebrandData.matches.find((match) => match.id === "future-sampleteam");
  assert.deepStrictEqual(frozenCompletedMatch.team_branding.team_a, {
    id: "sampleteam",
    name: "Sampleteam",
    emoji: ":sampleteam:",
    icon_url: "https://example.com/sampleteam.png"
  }, "a rebrand must snapshot missing historical branding before updating the team");
  assert.match(renderMatchCard(rebrandData, frozenCompletedMatch), /:sampleteam: Sampleteam/);
  assert.doesNotMatch(renderMatchCard(rebrandData, frozenCompletedMatch), /Sampleblue|:sampleblue:/);
  assert.match(renderMatchCard(rebrandData, liveFutureMatch), /:sampleblue: Sampleblue/);
  assert.strictEqual(liveFutureMatch.team_branding, undefined);
  saveTeams(batchedTeams);
  await flushDataStore();

  writeBatches.length = 0;
  auditBatches.length = 0;
  const committedTeams = [{ id: "committed-team", name: "Committed Team" }];
  const committedPeople = [{ id: "committed-person", display_name: "Committed Person" }];
  let releaseCommit = null;
  let markUnitOfWorkStaged = null;
  let afterCommitCalls = 0;
  const unitOfWorkStaged = new Promise((resolve) => {
    markUnitOfWorkStaged = resolve;
  });
  const allowCommit = new Promise((resolve) => {
    releaseCommit = resolve;
  });
  const commit = runDataStoreUnitOfWork(async () => {
    saveTeams(committedTeams);
    savePeople(committedPeople);
    addRosterMembership({
      id: "committed-membership",
      season_id: "test-season",
      team_id: committedTeams[0].id,
      person_id: committedPeople[0].id,
      role: "player",
      roster_slot: 3
    });
    appendTransaction({
      id: "committed-transaction",
      season_id: "test-season",
      type: "sign",
      to_team_id: committedTeams[0].id
    });
    queueDataStoreAuditEvent("roster.transaction_committed", "council-user", {
      team_id: committedTeams[0].id
    });
    assert.strictEqual(
      queueDataStoreAfterCommit(() => {
        afterCommitCalls += 1;
        assert.deepStrictEqual(loadData().teams, committedTeams);
      }),
      true,
      "a unit of work must accept post-commit callbacks"
    );
    await flushDataStore();
    markUnitOfWorkStaged();
    await allowCommit;
    return "committed";
  }, {
    documentNames: [
      "people",
      "teams",
      "roster_memberships",
      "transactions"
    ]
  });

  await unitOfWorkStaged;
  assert.deepStrictEqual(
    loadData().teams,
    batchedTeams,
    "staged documents must remain invisible outside their unit of work"
  );
  assert.deepStrictEqual(
    backingDocuments.get("teams"),
    batchedTeams,
    "flushing inside a unit of work must not persist staged documents early"
  );
  assert.strictEqual(writeBatches.length, 0);
  releaseCommit();
  assert.strictEqual(await commit, "committed");
  assert.strictEqual(writeBatches.length, 1);
  assert.deepStrictEqual(
    new Set(writeBatches[0].map(([name]) => name)),
    new Set(["people", "teams", "roster_memberships", "transactions"]),
    "a unit of work must commit every staged document in one database transaction"
  );
  assert.strictEqual(backingDocuments.get("roster_memberships").length, 1);
  assert.strictEqual(backingDocuments.get("transactions").length, 1);
  assert.deepStrictEqual(auditBatches, [[{
    eventType: "roster.transaction_committed",
    actorId: "council-user",
    payload: { team_id: committedTeams[0].id }
  }]]);
  assert.strictEqual(afterCommitCalls, 1);

  writeBatches.length = 0;
  auditBatches.length = 0;
  await assert.rejects(
    runDataStoreUnitOfWork(async () => {
      saveTeams([{ id: "rolled-back-team", name: "Rolled Back Team" }]);
      queueDataStoreAuditEvent("roster.transaction_rolled_back");
      queueDataStoreAfterCommit(() => {
        afterCommitCalls += 1;
      });
      throw new Error("simulated handler failure");
    }, { documentNames: ["teams"] }),
    /simulated handler failure/
  );
  assert.deepStrictEqual(loadData().teams, committedTeams);
  assert.deepStrictEqual(backingDocuments.get("teams"), committedTeams);
  assert.strictEqual(writeBatches.length, 0);
  assert.strictEqual(auditBatches.length, 0);
  assert.strictEqual(
    afterCommitCalls,
    1,
    "rollback must discard post-commit callbacks"
  );

  writeBatches.length = 0;
  failNextWrite = true;
  await assert.rejects(
    runDataStoreUnitOfWork(async () => {
      saveTeams([{ id: "failed-commit-team", name: "Failed Commit Team" }]);
      savePeople([{ id: "failed-commit-person", display_name: "Failed Commit Person" }]);
    }, { documentNames: ["teams", "people"] }),
    /simulated database write failure/
  );
  assert.strictEqual(writeBatches.length, 1);
  assert.deepStrictEqual(loadData().teams, committedTeams);
  assert.deepStrictEqual(loadData().people, committedPeople);
  assert.deepStrictEqual(backingDocuments.get("teams"), committedTeams);
  assert.deepStrictEqual(backingDocuments.get("people"), committedPeople);

  writeBatches.length = 0;
  const concurrentTeams = [{ id: "concurrent-team", name: "Concurrent Team" }];
  let releaseConflictingUnit = null;
  let markConflictingUnitStaged = null;
  const conflictingUnitStaged = new Promise((resolve) => {
    markConflictingUnitStaged = resolve;
  });
  const allowConflictCheck = new Promise((resolve) => {
    releaseConflictingUnit = resolve;
  });
  const conflictedCommit = runDataStoreUnitOfWork(async () => {
    saveTeams([{ id: "staged-conflict-team", name: "Staged Conflict Team" }]);
    markConflictingUnitStaged();
    await allowConflictCheck;
  }, { documentNames: ["teams"] });

  await conflictingUnitStaged;
  saveTeams(concurrentTeams);
  await flushDataStore();
  releaseConflictingUnit();
  await assert.rejects(conflictedCommit, /conflicted with a concurrent teams update/);
  assert.deepStrictEqual(loadData().teams, concurrentTeams);
  assert.deepStrictEqual(
    backingDocuments.get("teams"),
    concurrentTeams,
    "a conflicted unit of work must not overwrite a newer durable document"
  );
  assert.strictEqual(queueDataStoreAfterCommit(() => {}), false);

  writeBatches.length = 0;
  const firstTeams = [{ id: "first-team", name: "First Team" }];
  const replacementTeams = [{ id: "replacement-team", name: "Replacement Team" }];
  const blockedWriteStarted = new Promise((resolve) => {
    markWriteStarted = resolve;
  });
  blockNextWrite = true;
  saveTeams(firstTeams);
  await blockedWriteStarted;
  saveTeams(replacementTeams);
  releaseBlockedWrite();
  await flushDataStore();

  assert.strictEqual(
    writeBatches.length,
    2,
    "a replacement queued during a drain must be persisted in a following batch"
  );
  assert.deepStrictEqual(writeBatches[0], [["teams", firstTeams]]);
  assert.deepStrictEqual(writeBatches[1], [["teams", replacementTeams]]);
  assert.deepStrictEqual(loadData().teams, replacementTeams);
  assert.deepStrictEqual(backingDocuments.get("teams"), replacementTeams);

  const staleTeams = [{ id: "stale-team", name: "Stale Team" }];
  const externallyUpdatedTeams = [{ id: "external-team", name: "External Team" }];
  failNextWrite = true;
  saveTeams(staleTeams);
  const originalConsoleError = console.error;

  try {
    console.error = () => {};
    await assert.rejects(flushDataStore(), /simulated database write failure/);
  } finally {
    console.error = originalConsoleError;
  }
  backingDocuments.set("teams", clone(externallyUpdatedTeams));

  await initDataStore();
  await flushDataStore();

  assert.deepStrictEqual(
    loadData().teams,
    externallyUpdatedTeams,
    "reinitialization must discard failed stale writes and reload PostgreSQL"
  );
  assert.deepStrictEqual(
    backingDocuments.get("teams"),
    externallyUpdatedTeams,
    "a failed write from an earlier boot attempt must not overwrite newer PostgreSQL data"
  );

  const colourBackups = { "role-1": {
    original_primary_color: 0x123456,
    enhanced_colors: { primary_color: 0xffaabb, secondary_color: 0xffffff, tertiary_color: null },
    restoration_pending: true, source: "solid_role"
  } };
  saveState({ ...loadState(), role_colour_backups: colourBackups });
  await flushDataStore();
  assert.deepStrictEqual(backingDocuments.get("state").role_colour_backups, colourBackups);
  await initDataStore();
  assert.deepStrictEqual(loadState().role_colour_backups, colourBackups,
    "solid and enhanced role colour backups must survive a PostgreSQL reload");

  const validMemberships = clone(backingDocuments.get("roster_memberships"));
  backingDocuments.set("roster_memberships", [{
    id: "invalid-captain",
    season_id: "test-season",
    team_id: "team",
    person_id: "person",
    status: "active",
    role: "captain",
    roster_slot: 2
  }]);
  await assert.rejects(
    initDataStore(),
    /Captain outside roster slot 1/,
    "startup must reject invalid persisted PostgreSQL documents"
  );
  backingDocuments.set("roster_memberships", [{
    id: "invalid-null-vice",
    season_id: "test-season",
    team_id: "team",
    person_id: "person",
    status: "active",
    role: "vice_captain",
    roster_slot: null
  }]);
  await assert.rejects(
    initDataStore(),
    /Vice Captain outside roster slot 2/,
    "JavaScript and PostgreSQL must both reject leadership without its required slot"
  );
  backingDocuments.set("roster_memberships", validMemberships);

  const validTeams = clone(backingDocuments.get("teams"));
  backingDocuments.delete("teams");
  await assert.rejects(
    initDataStore(),
    /missing required league documents: teams/,
    "startup must not resurrect a missing PostgreSQL row from local JSON"
  );
  backingDocuments.set("teams", validTeams);
  await initDataStore();

  console.log("Data-store refresh and transactional drain tests passed.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
