const CLOSE_TRANSACTIONS_MIGRATION_ID =
  "2026-08-10-close-transactions-once-v1";
const FORCE_ADD_SAMPLEPLAYER_MIGRATION_ID =
  "2026-08-10-force-add-sampleplayer-amber-orbit-v1";
const RESTORE_CLUBRED_HISTORICAL_LEADERSHIP_MIGRATION_ID =
  "2026-08-19-restore-clubred-historical-leadership-v1";
const OPEN_SCOPED_PLAYOFF_TRANSACTIONS_MIGRATION_ID =
  "2026-09-03-open-democlub14-sampleclub-transactions-v1";
const EXPAND_SCOPED_PLAYOFF_TRANSACTION_SOURCES_MIGRATION_ID =
  "2026-09-03-allow-samplegold-exampleteam05-transaction-sources-v1";
const SCOPED_PLAYOFF_TRANSACTION_TEAMS = [
  { id: "team_s4_demo_17", name: "DemoClub14" },
  { id: "team_s4_demo_20", name: "Example United" }
];
const SCOPED_PLAYOFF_TRANSACTION_SOURCE_TEAMS = [
  { id: "team_s4_demo_21", name: "Samplegold" },
  { id: "team_s4_exampleteam05", name: "EXAMPLETEAM05" }
];
const CLUBRED_HISTORICAL_MATCH_IDS = ["s4-q-r1-m4", "s4-q-r2-m1"];
const CLUBRED_TEAM_ID = "team_s4_demo_19";
const CLUBRED_HISTORICAL_CAPTAIN_DISCORD_ID = "10000347115977333";
const CLUBRED_HISTORICAL_VICE_CAPTAIN_DISCORD_ID = "10000758006161055";
const SAMPLEPLAYER_DISCORD_ID = "10000418404733454";
const AMBER_ORBIT_TEAM_NAME = "amber orbit";
const SAMPLEPLAYER_SIDE_REFEREE_MATCH_ID = "s4-q-r1-m1";
const {
  MERGE_DUPLICATE_DISCORD_PEOPLE_MIGRATION_ID,
  planDuplicateDiscordPeopleDocuments
} = require("./identity-migrations");
const {
  SEASON_FOUR_ARCHIVE_MIGRATION_ID,
  planSeasonFourRoleArchive
} = require("./season-four-archive");
const { applyConfirmedS5DisbandRecovery } = require("./season-five-disband-recovery");

function appliedMigrationIds(state) {
  return Array.isArray(state?.applied_operational_migrations)
    ? state.applied_operational_migrations.filter(
        (migrationId) => typeof migrationId === "string" && migrationId
      )
    : [];
}

function planCloseTransactionsMigration(
  state,
  migrationId = CLOSE_TRANSACTIONS_MIGRATION_ID
) {
  if (typeof migrationId !== "string" || !migrationId.trim()) {
    throw new TypeError("An operational migration requires a non-empty ID.");
  }

  const currentState =
    state && typeof state === "object" && !Array.isArray(state) ? state : {};
  const appliedIds = appliedMigrationIds(currentState);

  if (appliedIds.includes(migrationId)) {
    return {
      applied: false,
      migrationId,
      previousTransactionsOpen: currentState.transactions_open === true,
      nextState: currentState
    };
  }

  return {
    applied: true,
    migrationId,
    previousTransactionsOpen: currentState.transactions_open === true,
    nextState: {
      ...currentState,
      transactions_open: false,
      applied_operational_migrations: [...appliedIds, migrationId]
    }
  };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function planOpenScopedPlayoffTransactionsDocuments(
  documents,
  now = new Date().toISOString()
) {
  const nextDocuments = clone(documents);
  const state = nextDocuments.state || {};
  const appliedIds = appliedMigrationIds(state);

  if (appliedIds.includes(OPEN_SCOPED_PLAYOFF_TRANSACTIONS_MIGRATION_ID)) {
    return {
      applied: false,
      migrationId: OPEN_SCOPED_PLAYOFF_TRANSACTIONS_MIGRATION_ID,
      documents: nextDocuments
    };
  }

  if (nextDocuments.season?.id !== "s4") {
    throw new Error("The scoped playoff transaction migration requires Season IV to be active.");
  }

  for (const expectedTeam of SCOPED_PLAYOFF_TRANSACTION_TEAMS) {
    const team = (nextDocuments.teams || []).find(
      (candidate) => candidate.id === expectedTeam.id && candidate.name === expectedTeam.name
    );
    const seasonTeam = (nextDocuments.season_teams || []).find(
      (candidate) =>
        candidate.season_id === nextDocuments.season.id &&
        candidate.team_id === expectedTeam.id &&
        candidate.status === "active"
    );
    const scheduledMatch = (nextDocuments.matches || []).find(
      (match) =>
        match.season_id === nextDocuments.season.id &&
        match.stage_type === "playoffs" &&
        match.status === "scheduled" &&
        Number.isFinite(Number(match.start_timestamp)) &&
        (match.team_a_id === expectedTeam.id || match.team_b_id === expectedTeam.id)
    );

    if (!team || !seasonTeam) {
      throw new Error(`${expectedTeam.name} is not an active Season IV team.`);
    }

    if (!scheduledMatch) {
      throw new Error(`${expectedTeam.name} has no scheduled playoff match to close its transaction window.`);
    }
  }

  const scopedTeamIds = SCOPED_PLAYOFF_TRANSACTION_TEAMS.map((team) => team.id);
  const scopedTeamIdSet = new Set(scopedTeamIds);
  const existingLocks = Array.isArray(state.match_deadline_team_locks)
    ? state.match_deadline_team_locks
    : [];
  const removedLockCount = existingLocks.filter((lock) =>
    lock.season_id === nextDocuments.season.id && scopedTeamIdSet.has(lock.team_id)
  ).length;

  nextDocuments.state = {
    ...state,
    transactions_open: false,
    transactions_open_at: null,
    transaction_window_team_ids: scopedTeamIds,
    transaction_window_source_team_ids: [],
    transaction_window_team_names: SCOPED_PLAYOFF_TRANSACTION_TEAMS.map((team) => team.name),
    scoped_transaction_window_open_pending: true,
    scoped_transaction_window_requested_at: now,
    match_deadline_team_locks: existingLocks.filter((lock) =>
      lock.season_id !== nextDocuments.season.id || !scopedTeamIdSet.has(lock.team_id)
    ),
    applied_operational_migrations: [
      ...appliedIds,
      OPEN_SCOPED_PLAYOFF_TRANSACTIONS_MIGRATION_ID
    ]
  };

  return {
    applied: true,
    migrationId: OPEN_SCOPED_PLAYOFF_TRANSACTIONS_MIGRATION_ID,
    documents: nextDocuments,
    teamIds: scopedTeamIds,
    teamNames: SCOPED_PLAYOFF_TRANSACTION_TEAMS.map((team) => team.name),
    removedLockCount
  };
}

function planExpandScopedPlayoffTransactionSourcesDocuments(documents) {
  const nextDocuments = clone(documents);
  const state = nextDocuments.state || {};
  const appliedIds = appliedMigrationIds(state);

  if (appliedIds.includes(EXPAND_SCOPED_PLAYOFF_TRANSACTION_SOURCES_MIGRATION_ID)) {
    return {
      applied: false,
      migrationId: EXPAND_SCOPED_PLAYOFF_TRANSACTION_SOURCES_MIGRATION_ID,
      documents: nextDocuments
    };
  }

  if (nextDocuments.season?.id !== "s4") {
    throw new Error("The scoped playoff source-team migration requires Season IV to be active.");
  }

  const destinationTeamIds = new Set(state.transaction_window_team_ids || []);
  const scopedWindowActive = SCOPED_PLAYOFF_TRANSACTION_TEAMS.some(
    (destination) => destinationTeamIds.has(destination.id)
  );

  for (const expectedTeam of scopedWindowActive
    ? SCOPED_PLAYOFF_TRANSACTION_SOURCE_TEAMS
    : []) {
    const team = (nextDocuments.teams || []).find(
      (candidate) => candidate.id === expectedTeam.id && candidate.name === expectedTeam.name
    );
    const seasonTeam = (nextDocuments.season_teams || []).find(
      (candidate) =>
        candidate.season_id === nextDocuments.season.id &&
        candidate.team_id === expectedTeam.id &&
        candidate.status === "active"
    );

    if (!team || !seasonTeam) {
      throw new Error(`${expectedTeam.name} is not an active Season IV team.`);
    }
  }

  const sourceTeamIds = scopedWindowActive
    ? SCOPED_PLAYOFF_TRANSACTION_SOURCE_TEAMS.map((team) => team.id)
    : [];
  nextDocuments.state = {
    ...state,
    transaction_window_source_team_ids: sourceTeamIds,
    applied_operational_migrations: [
      ...appliedIds,
      EXPAND_SCOPED_PLAYOFF_TRANSACTION_SOURCES_MIGRATION_ID
    ]
  };

  return {
    applied: true,
    migrationId: EXPAND_SCOPED_PLAYOFF_TRANSACTION_SOURCES_MIGRATION_ID,
    documents: nextDocuments,
    sourceTeamIds,
    sourceTeamNames: sourceTeamIds.length > 0
      ? SCOPED_PLAYOFF_TRANSACTION_SOURCE_TEAMS.map((team) => team.name)
      : []
  };
}

function activeMembershipForPerson(memberships, seasonId, personId) {
  return memberships.find(
    (membership) =>
      membership.season_id === seasonId &&
      membership.person_id === personId &&
      membership.status === "active"
  ) || null;
}

function nextPlayerSlot(memberships, seasonId, teamId) {
  const usedSlots = new Set(
    memberships
      .filter(
        (membership) =>
          membership.season_id === seasonId &&
          membership.team_id === teamId &&
          membership.status === "active"
      )
      .map((membership) => Number(membership.roster_slot))
  );

  for (let slot = 3; slot <= 13; slot += 1) {
    if (!usedSlots.has(slot)) {
      return slot;
    }
  }

  throw new Error("Amber Orbit has no free player roster slot for Sampleplayer.");
}

function planForceAddSampleplayerDocuments(documents, now = new Date().toISOString()) {
  const nextDocuments = clone(documents);
  const state = nextDocuments.state || {};
  const appliedIds = appliedMigrationIds(state);

  if (appliedIds.includes(FORCE_ADD_SAMPLEPLAYER_MIGRATION_ID)) {
    return {
      applied: false,
      migrationId: FORCE_ADD_SAMPLEPLAYER_MIGRATION_ID,
      documents: nextDocuments
    };
  }

  const seasonId = nextDocuments.season?.id;

  if (seasonId !== "s4") {
    throw new Error("The Sampleplayer force-add migration requires Season IV to be active.");
  }

  const person = (nextDocuments.people || []).find(
    (candidate) => candidate.discord_id === SAMPLEPLAYER_DISCORD_ID
  );
  const team = (nextDocuments.teams || []).find(
    (candidate) => String(candidate.name || "").trim().toLowerCase() === AMBER_ORBIT_TEAM_NAME
  );
  const seasonTeam = (nextDocuments.season_teams || []).find(
    (candidate) =>
      candidate.season_id === seasonId &&
      candidate.team_id === team?.id &&
      candidate.status === "active"
  );

  if (!person?.roblox_username) {
    throw new Error("Could not identify Sampleplayer's linked Discord and Roblox account.");
  }

  if (!team || !seasonTeam) {
    throw new Error("Amber Orbit is not an active Season IV team.");
  }

  person.self_remove_disabled = true;
  person.self_remove_disabled_reason = "Council-directed force add to Amber Orbit.";
  person.updated_at = now;

  const memberships = nextDocuments.roster_memberships || [];
  const existingMembership = activeMembershipForPerson(memberships, seasonId, person.id);

  if (existingMembership?.team_id === team.id) {
    nextDocuments.state = {
      ...state,
      applied_operational_migrations: [...appliedIds, FORCE_ADD_SAMPLEPLAYER_MIGRATION_ID]
    };
    return {
      applied: true,
      migrationId: FORCE_ADD_SAMPLEPLAYER_MIGRATION_ID,
      documents: nextDocuments,
      alreadyOnTargetTeam: true,
      personId: person.id,
      teamId: team.id
    };
  }

  const slot = nextPlayerSlot(memberships, seasonId, team.id);
  const previousTeamId = existingMembership?.team_id || null;

  if (existingMembership) {
    Object.assign(existingMembership, {
      status: "inactive",
      left_at: now,
      leave_reason: "force_transferred",
      updated_at: now
    });
  }

  memberships.push({
    id: "membership_s4_sampleplayer_amber_orbit",
    season_id: seasonId,
    team_id: team.id,
    person_id: person.id,
    role: "player",
    roster_slot: slot,
    status: "active",
    joined_at: now,
    created_at: now,
    updated_at: now
  });

  const transactionId = "txn_s4_force_add_sampleplayer_amber_orbit";
  const transactions = nextDocuments.transactions || [];

  if (!transactions.some((transaction) => transaction.id === transactionId)) {
    transactions.push({
      id: transactionId,
      season_id: seasonId,
      type: "force_add",
      status: "approved",
      person_id: person.id,
      from_team_id: previousTeamId,
      to_team_id: team.id,
      previous_team_id: previousTeamId,
      roster_role: "player",
      roster_slot: slot,
      roster_count: memberships.filter(
        (membership) =>
          membership.season_id === seasonId &&
          membership.team_id === team.id &&
          membership.status === "active"
      ).length,
      roblox_bust_url: person.roblox_bust_url || null,
      reason: "Council-directed force add to Amber Orbit.",
      created_at: now,
      effective_at: now,
      transaction_log_deliveries: [{
        id: "log_0001_force_add_sampleplayer",
        sequence: 1,
        requested_at: now,
        status: "pending",
        kind: "transactions",
        options: { custom: false, title: "Force Transaction" }
      }]
    });
  }

  const result = (nextDocuments.results || []).find(
    (candidate) => candidate.match_id === SAMPLEPLAYER_SIDE_REFEREE_MATCH_ID
  );

  if (!result) {
    throw new Error("Could not find the Round I Match 1 result for Sampleplayer's side-referee assignment.");
  }

  result.staff = {
    ...(result.staff || {}),
    side_referees: [SAMPLEPLAYER_DISCORD_ID]
  };
  result.updated_at = now;

  const assignments = nextDocuments.assignments || [];
  const sideAssignment = assignments.find(
    (assignment) =>
      assignment.match_id === SAMPLEPLAYER_SIDE_REFEREE_MATCH_ID &&
      assignment.role_type === "side_referee"
  );
  const assignmentFields = {
    person_id: person.id,
    discord_user_id: SAMPLEPLAYER_DISCORD_ID,
    display_name: person.display_name || person.roblox_username,
    claimed_at: now,
    updated_at: now
  };

  if (sideAssignment) {
    Object.assign(sideAssignment, assignmentFields);
  } else {
    assignments.push({
      id: "assignment_s4_q_r1_m1_side_referee_sampleplayer",
      match_id: SAMPLEPLAYER_SIDE_REFEREE_MATCH_ID,
      role_type: "side_referee",
      ...assignmentFields
    });
  }

  nextDocuments.roster_memberships = memberships;
  nextDocuments.transactions = transactions;
  nextDocuments.assignments = assignments;
  nextDocuments.state = {
    ...state,
    pending_results: [
      ...(Array.isArray(state.pending_results) ? state.pending_results : []),
      ...((state.pending_results || []).some(
        (entry) => entry.match_id === SAMPLEPLAYER_SIDE_REFEREE_MATCH_ID
      )
        ? []
        : [{
            match_id: SAMPLEPLAYER_SIDE_REFEREE_MATCH_ID,
            created_at: now,
            updated_at: now
          }])
    ],
    applied_operational_migrations: [...appliedIds, FORCE_ADD_SAMPLEPLAYER_MIGRATION_ID]
  };

  return {
    applied: true,
    migrationId: FORCE_ADD_SAMPLEPLAYER_MIGRATION_ID,
    documents: nextDocuments,
    personId: person.id,
    teamId: team.id,
    rosterSlot: slot
  };
}

function planRestoreClubredHistoricalLeadershipDocuments(
  documents,
  now = new Date().toISOString()
) {
  const nextDocuments = clone(documents);
  const state = nextDocuments.state || {};
  const appliedIds = appliedMigrationIds(state);

  if (appliedIds.includes(RESTORE_CLUBRED_HISTORICAL_LEADERSHIP_MIGRATION_ID)) {
    return {
      applied: false,
      migrationId: RESTORE_CLUBRED_HISTORICAL_LEADERSHIP_MIGRATION_ID,
      documents: nextDocuments,
      updatedMatchIds: []
    };
  }

  const contacts = [
    { role: "Captain", discord_id: CLUBRED_HISTORICAL_CAPTAIN_DISCORD_ID },
    { role: "Vice Captain", discord_id: CLUBRED_HISTORICAL_VICE_CAPTAIN_DISCORD_ID }
  ];
  const updatedMatchIds = [];

  for (const matchId of CLUBRED_HISTORICAL_MATCH_IDS) {
    const match = (nextDocuments.matches || []).find(
      (candidate) => candidate.id === matchId
    );

    if (!match || match.status !== "completed") {
      throw new Error(`Could not restore historical CLUBRED leadership for ${matchId}.`);
    }

    const side = match.team_a_id === CLUBRED_TEAM_ID
      ? "team_a"
      : match.team_b_id === CLUBRED_TEAM_ID
        ? "team_b"
        : null;

    if (!side) {
      throw new Error(`${matchId} does not contain CLUBRED.`);
    }

    match.leadership_contact_snapshots = {
      ...(match.leadership_contact_snapshots || {}),
      [side]: clone(contacts)
    };
    match.updated_at = now;
    updatedMatchIds.push(matchId);
  }

  nextDocuments.state = {
    ...state,
    applied_operational_migrations: [
      ...appliedIds,
      RESTORE_CLUBRED_HISTORICAL_LEADERSHIP_MIGRATION_ID
    ]
  };

  return {
    applied: true,
    migrationId: RESTORE_CLUBRED_HISTORICAL_LEADERSHIP_MIGRATION_ID,
    documents: nextDocuments,
    updatedMatchIds
  };
}

async function applyCloseTransactionsMigration(options = {}) {
  const {
    loadState,
    mutateState,
    flushDataStore,
    queueDataStoreAuditEvent,
    migrationId = CLOSE_TRANSACTIONS_MIGRATION_ID
  } = options;

  if (typeof loadState !== "function") {
    throw new TypeError("applyCloseTransactionsMigration requires loadState.");
  }

  if (typeof mutateState !== "function") {
    throw new TypeError("applyCloseTransactionsMigration requires mutateState.");
  }

  if (typeof flushDataStore !== "function") {
    throw new TypeError("applyCloseTransactionsMigration requires flushDataStore.");
  }

  if (typeof queueDataStoreAuditEvent !== "function") {
    throw new TypeError("applyCloseTransactionsMigration requires queueDataStoreAuditEvent.");
  }

  const openingPlan = planCloseTransactionsMigration(loadState(), migrationId);

  if (!openingPlan.applied) {
    return { applied: false, migrationId: openingPlan.migrationId };
  }

  let appliedPlan = null;

  mutateState((currentState) => {
    const plan = planCloseTransactionsMigration(currentState, migrationId);

    if (!plan.applied) {
      return currentState;
    }

    appliedPlan = plan;
    return plan.nextState;
  });

  if (!appliedPlan) {
    return { applied: false, migrationId: openingPlan.migrationId };
  }

  queueDataStoreAuditEvent("operational_migration.applied", null, {
    migration_id: appliedPlan.migrationId,
    previous_transactions_open: appliedPlan.previousTransactionsOpen,
    transactions_open: false
  });
  await flushDataStore();

  return {
    applied: true,
    migrationId: appliedPlan.migrationId,
    previousTransactionsOpen: appliedPlan.previousTransactionsOpen
  };
}

async function applyDuplicateDiscordPeopleMigration(options = {}) {
  const {
    queueDataStoreAuditEvent,
    flushDataStore,
    loadDataStoreDocuments,
    saveDataStoreDocuments,
    validateDocument,
    migrationId = MERGE_DUPLICATE_DISCORD_PEOPLE_MIGRATION_ID
  } = options;

  for (const [name, dependency] of Object.entries({
    queueDataStoreAuditEvent,
    flushDataStore,
    loadDataStoreDocuments,
    saveDataStoreDocuments,
    validateDocument
  })) {
    if (typeof dependency !== "function") {
      throw new TypeError(`applyDuplicateDiscordPeopleMigration requires ${name}.`);
    }
  }

  const documents = loadDataStoreDocuments();
  const appliedIds = appliedMigrationIds(documents.state);

  if (appliedIds.includes(migrationId)) {
    return { applied: false, migrationId, mergedIdentityCount: 0 };
  }

  const plan = planDuplicateDiscordPeopleDocuments(documents);
  plan.documents.state = {
    ...plan.documents.state,
    applied_operational_migrations: [...appliedIds, migrationId]
  };

  for (const [name, value] of Object.entries(plan.documents)) {
    validateDocument(name, value);
  }

  saveDataStoreDocuments(plan.documents);
  queueDataStoreAuditEvent("operational_migration.applied", null, {
    migration_id: migrationId,
    merged_identity_count: plan.merges.length,
    merges: plan.merges
  });
  await flushDataStore();

  return {
    applied: true,
    migrationId,
    mergedIdentityCount: plan.merges.length
  };
}

async function applyForceAddSampleplayerMigration(options = {}) {
  const {
    queueDataStoreAuditEvent,
    flushDataStore,
    loadDataStoreDocuments,
    saveDataStoreDocuments,
    validateDocument,
    now = () => new Date().toISOString()
  } = options;

  for (const [name, dependency] of Object.entries({
    queueDataStoreAuditEvent,
    flushDataStore,
    loadDataStoreDocuments,
    saveDataStoreDocuments,
    validateDocument
  })) {
    if (typeof dependency !== "function") {
      throw new TypeError(`applyForceAddSampleplayerMigration requires ${name}.`);
    }
  }

  const plan = planForceAddSampleplayerDocuments(loadDataStoreDocuments(), now());

  if (!plan.applied) {
    return { applied: false, migrationId: plan.migrationId };
  }

  for (const [name, value] of Object.entries(plan.documents)) {
    validateDocument(name, value);
  }

  saveDataStoreDocuments(plan.documents);
  queueDataStoreAuditEvent("operational_migration.applied", null, {
    migration_id: plan.migrationId,
    person_id: plan.personId,
    team_id: plan.teamId,
    roster_slot: plan.rosterSlot || null,
    already_on_target_team: plan.alreadyOnTargetTeam === true
  });
  await flushDataStore();

  return {
    applied: true,
    migrationId: plan.migrationId,
    personId: plan.personId,
    teamId: plan.teamId,
    rosterSlot: plan.rosterSlot || null,
    alreadyOnTargetTeam: plan.alreadyOnTargetTeam === true
  };
}

async function applyRestoreClubredHistoricalLeadershipMigration(options = {}) {
  const {
    queueDataStoreAuditEvent,
    flushDataStore,
    loadDataStoreDocuments,
    saveDataStoreDocuments,
    validateDocument,
    now = () => new Date().toISOString()
  } = options;

  for (const [name, dependency] of Object.entries({
    queueDataStoreAuditEvent,
    flushDataStore,
    loadDataStoreDocuments,
    saveDataStoreDocuments,
    validateDocument
  })) {
    if (typeof dependency !== "function") {
      throw new TypeError(
        `applyRestoreClubredHistoricalLeadershipMigration requires ${name}.`
      );
    }
  }

  const plan = planRestoreClubredHistoricalLeadershipDocuments(
    loadDataStoreDocuments(),
    now()
  );

  if (!plan.applied) {
    return {
      applied: false,
      migrationId: plan.migrationId,
      updatedMatchIds: []
    };
  }

  for (const [name, value] of Object.entries(plan.documents)) {
    validateDocument(name, value);
  }

  saveDataStoreDocuments(plan.documents);
  queueDataStoreAuditEvent("operational_migration.applied", null, {
    migration_id: plan.migrationId,
    updated_match_ids: plan.updatedMatchIds
  });
  await flushDataStore();

  return {
    applied: true,
    migrationId: plan.migrationId,
    updatedMatchIds: plan.updatedMatchIds
  };
}

async function applyOpenScopedPlayoffTransactionsMigration(options = {}) {
  const {
    queueDataStoreAuditEvent,
    flushDataStore,
    loadDataStoreDocuments,
    saveDataStoreDocuments,
    validateDocument,
    now = () => new Date().toISOString()
  } = options;

  for (const [name, dependency] of Object.entries({
    queueDataStoreAuditEvent,
    flushDataStore,
    loadDataStoreDocuments,
    saveDataStoreDocuments,
    validateDocument
  })) {
    if (typeof dependency !== "function") {
      throw new TypeError(
        `applyOpenScopedPlayoffTransactionsMigration requires ${name}.`
      );
    }
  }

  const plan = planOpenScopedPlayoffTransactionsDocuments(
    loadDataStoreDocuments(),
    now()
  );

  if (!plan.applied) {
    return { applied: false, migrationId: plan.migrationId };
  }

  for (const [name, value] of Object.entries(plan.documents)) {
    validateDocument(name, value);
  }

  saveDataStoreDocuments(plan.documents);
  queueDataStoreAuditEvent("operational_migration.applied", null, {
    migration_id: plan.migrationId,
    transaction_window_team_ids: plan.teamIds,
    transaction_window_team_names: plan.teamNames,
    removed_match_lock_count: plan.removedLockCount
  });
  await flushDataStore();

  return {
    applied: true,
    migrationId: plan.migrationId,
    teamIds: plan.teamIds,
    teamNames: plan.teamNames,
    removedLockCount: plan.removedLockCount
  };
}

async function applyExpandScopedPlayoffTransactionSourcesMigration(options = {}) {
  const {
    queueDataStoreAuditEvent,
    flushDataStore,
    loadDataStoreDocuments,
    saveDataStoreDocuments,
    validateDocument
  } = options;

  for (const [name, dependency] of Object.entries({
    queueDataStoreAuditEvent,
    flushDataStore,
    loadDataStoreDocuments,
    saveDataStoreDocuments,
    validateDocument
  })) {
    if (typeof dependency !== "function") {
      throw new TypeError(
        `applyExpandScopedPlayoffTransactionSourcesMigration requires ${name}.`
      );
    }
  }

  const plan = planExpandScopedPlayoffTransactionSourcesDocuments(
    loadDataStoreDocuments()
  );

  if (!plan.applied) {
    return { applied: false, migrationId: plan.migrationId };
  }

  for (const [name, value] of Object.entries(plan.documents)) {
    validateDocument(name, value);
  }

  saveDataStoreDocuments(plan.documents);
  queueDataStoreAuditEvent("operational_migration.applied", null, {
    migration_id: plan.migrationId,
    transaction_window_source_team_ids: plan.sourceTeamIds,
    transaction_window_source_team_names: plan.sourceTeamNames
  });
  await flushDataStore();

  return {
    applied: true,
    migrationId: plan.migrationId,
    sourceTeamIds: plan.sourceTeamIds,
    sourceTeamNames: plan.sourceTeamNames
  };
}

async function runOperationalMigrations(options = {}) {
  const results = [];

  if (
    typeof options.loadDataStoreDocuments === "function" &&
    typeof options.saveDataStoreDocuments === "function" &&
    typeof options.validateDocument === "function"
  ) {
    results.push(await applyDuplicateDiscordPeopleMigration(options));


  }

  if (
    typeof options.loadDataStoreDocuments === "function" &&
    typeof options.saveDataStoreDocuments === "function" &&
    typeof options.validateDocument === "function"
  ) {

    const documents = options.loadDataStoreDocuments();
    const { seasonConsentUpdates } = require('./player-status');
    const updates = seasonConsentUpdates({ season: documents.season, people: documents.people,
      transactions: documents.transactions });
    if (updates.length) {
      const byId = new Map(updates.map(p => [p.id, p]));
      const people = documents.people.map(p => ({ ...p, ...byId.get(p.id) }));
      options.validateDocument('people', people);
      options.saveDataStoreDocuments({ people });
      options.queueDataStoreAuditEvent('people.season_consent_scoped', null, { season_id: documents.season.id, count: updates.length });
      await options.flushDataStore();
    }
  }
  return results;
}

async function applySeasonFourRoleArchiveMigration(options = {}) {
  const documents = options.loadDataStoreDocuments();
  if ((documents.state?.applied_operational_migrations || [])
    .includes(SEASON_FOUR_ARCHIVE_MIGRATION_ID)) {
    return { applied: false, migrationId: SEASON_FOUR_ARCHIVE_MIGRATION_ID };
  }

  if (documents.season?.id !== "s4" || documents.season.status !== "grand_finals" ||
      !(documents.season_teams || []).some((team) =>
        team.season_id === "s4" && team.status === "active"
      )) {
    return { applied: false, migrationId: SEASON_FOUR_ARCHIVE_MIGRATION_ID };
  }

  const plan = planSeasonFourRoleArchive(documents);
  for (const name of ["season", "season_teams", "roster_memberships", "state"]) {
    options.validateDocument(name, plan.documents[name]);
  }

  options.saveDataStoreDocuments({
    season: plan.documents.season,
    season_teams: plan.documents.season_teams,
    roster_memberships: plan.documents.roster_memberships,
    state: plan.documents.state
  });
  options.queueDataStoreAuditEvent("operational_migration.applied", null, {
    migration_id: SEASON_FOUR_ARCHIVE_MIGRATION_ID,
    archived_team_ids: plan.archivedTeamIds,
    cleared_leadership_memberships: plan.clearedLeadershipMemberships
  });
  await options.flushDataStore();

  return {
    applied: true,
    migrationId: SEASON_FOUR_ARCHIVE_MIGRATION_ID,
    archivedTeamIds: plan.archivedTeamIds,
    clearedLeadershipMemberships: plan.clearedLeadershipMemberships
  };
}

module.exports = {
  CLOSE_TRANSACTIONS_MIGRATION_ID,
  EXPAND_SCOPED_PLAYOFF_TRANSACTION_SOURCES_MIGRATION_ID,
  FORCE_ADD_SAMPLEPLAYER_MIGRATION_ID,
  OPEN_SCOPED_PLAYOFF_TRANSACTIONS_MIGRATION_ID,
  RESTORE_CLUBRED_HISTORICAL_LEADERSHIP_MIGRATION_ID,
  SEASON_FOUR_ARCHIVE_MIGRATION_ID,
  SCOPED_PLAYOFF_TRANSACTION_TEAMS,
  SCOPED_PLAYOFF_TRANSACTION_SOURCE_TEAMS,
  SAMPLEPLAYER_DISCORD_ID,
  MERGE_DUPLICATE_DISCORD_PEOPLE_MIGRATION_ID,
  applyCloseTransactionsMigration,
  applyDuplicateDiscordPeopleMigration,
  applyExpandScopedPlayoffTransactionSourcesMigration,
  applyForceAddSampleplayerMigration,
  applyOpenScopedPlayoffTransactionsMigration,
  applyRestoreClubredHistoricalLeadershipMigration,
  applySeasonFourRoleArchiveMigration,
  planForceAddSampleplayerDocuments,
  planExpandScopedPlayoffTransactionSourcesDocuments,
  planOpenScopedPlayoffTransactionsDocuments,
  planRestoreClubredHistoricalLeadershipDocuments,
  planCloseTransactionsMigration,
  runOperationalMigrations
};
