const assert = require("assert");

const {
  createCommands,
  findMatchDeadlineTeamLock,
  planSpreadsheetRosterLockRefresh,
  planMatchDeadlineTeamLockBackfill,
  planMatchDeadlineRosterUnlock,
  planTeamDisbandRosterUpdates,
  rosterMembershipMutationPolicyError,
  transactionOpeningAlreadyPublished
} = require("../src/bot");

const LOCK_FIELDS = {
  roster_locked_team_id: "team-a",
  roster_locked_at: "2026-08-10T00:00:00.000Z",
  roster_lock_source: "teams_sheet"
};

function membership(id, personId, slot, extra = {}) {
  return {
    id,
    season_id: "s4",
    team_id: "team-a",
    person_id: personId,
    role: "player",
    roster_slot: slot,
    status: "active",
    ...extra
  };
}

function fixture() {
  return {
    season: { id: "s4", status: "round_2_qualifiers" },
    state: { transactions_open: true },
    people: [
      { id: "captain", discord_id: "discord-captain", roblox_username: "Captain" },
      { id: "locked", discord_id: "discord-locked", roblox_username: "LockedPlayer" },
      { id: "free", discord_id: "discord-free", roblox_username: "FreePlayer" },
      { id: "former", discord_id: "discord-former", roblox_username: "FormerPlayer" }
    ],
    teams: [{ id: "team-a", name: "Team A" }],
    seasonTeams: [{
      season_id: "s4",
      team_id: "team-a",
      status: "active",
      slot_number: 1,
      captain_person_id: "captain",
      vice_captain_person_ids: []
    }],
    rosterMemberships: [
      membership("captain-membership", "captain", 1, { role: "captain" }),
      membership("locked-membership", "locked", 3, LOCK_FIELDS),
      membership("free-membership", "free", 4, LOCK_FIELDS),
      membership("former-membership", "former", 5, {
        ...LOCK_FIELDS,
        status: "released"
      })
    ]
  };
}

function cells(overrides = {}) {
  return [{
    slot: 1,
    cells: Array.from({ length: 13 }, (_, index) =>
      overrides[index + 1] || { value: "", rosterLocked: false }
    )
  }];
}

{
  const data = fixture();
  const deadlineLock = data.rosterMemberships.find(
    (item) => item.id === "free-membership"
  );
  Object.assign(deadlineLock, {
    roster_lock_source: "match_deadline",
    roster_lock_round: "Round 3 Qualifiers",
    roster_lock_stage: "qualifiers",
    roster_lock_start_round: 3,
    roster_lock_until_round: 3
  });
  const plan = planSpreadsheetRosterLockRefresh(data, cells());

  assert.strictEqual(
    plan.updates.find((update) => update.id === deadlineLock.id).roster_lock_source,
    null,
    "spreadsheet reconciliation must migrate legacy membership deadlines to the durable team boundary"
  );
  assert.equal(
    plan.roleChanges.find((change) => change.membershipId === deadlineLock.id).shouldLock,
    false,
    "the roster-locked role must follow the spreadsheet rather than a team transaction deadline"
  );
}

{
  const data = fixture();
  const plan = planSpreadsheetRosterLockRefresh(
    data,
    cells({
      1: { value: "Captain", rosterLocked: true },
      3: { value: "LockedPlayer", rosterLocked: true },
      4: { value: "FreePlayer", rosterLocked: false }
    }),
    { now: "2026-08-11T00:00:00.000Z" }
  );
  const byId = new Map(plan.updates.map((update) => [update.id, update]));

  assert.strictEqual(byId.has("locked-membership"), false, "an unchanged spreadsheet-derived lock must be idempotent");
  assert.strictEqual(byId.get("free-membership").roster_lock_round, null, "removing a highlight must clear the active lock");
  assert.strictEqual(byId.get("former-membership").roster_lock_source, null, "stale persisted locks must be removed from inactive records too");
  assert.strictEqual(byId.get("captain-membership")?.roster_lock_round, undefined, "captains must remain exempt");
  assert.ok(plan.warnings.some((warning) => /Captains are exempt/.test(warning)));
  assert.deepStrictEqual(
    new Set(plan.roleChanges.filter((change) => change.shouldLock).map((change) => change.person.id)),
    new Set(["locked"]),
    "the Discord role projection must follow the spreadsheet highlight"
  );
}

{
  const data = fixture();
  const plan = planSpreadsheetRosterLockRefresh(
    data,
    cells({ 4: { value: "SomeoneElse", rosterLocked: true } })
  );
  const update = plan.updates.find((candidate) => candidate.id === "free-membership");

  assert.strictEqual(update.roster_lock_round, null, "a mismatched highlighted cell must not preserve a stale lock on the wrong player");
  assert.ok(plan.warnings.some((warning) => /Could not resolve highlighted/.test(warning)));
}

{
  const data = fixture();
  data.rosterMemberships.find((item) => item.id === "locked-membership").roster_slot = 11;
  const plan = planSpreadsheetRosterLockRefresh(
    data,
    cells({ 3: { value: "LockedPlayer", rosterLocked: true } })
  );

  assert.strictEqual(
    plan.updates.some((update) => update.id === "locked-membership"),
    false,
    "disband slot stacking must retain a named spreadsheet highlight at the player's original sheet row"
  );
}

{
  const data = fixture();
  const locked = data.rosterMemberships.find((item) => item.id === "locked-membership");
  const free = data.rosterMemberships.find((item) => item.id === "free-membership");
  for (const field of Object.keys(LOCK_FIELDS)) {
    free[field] = null;
  }

  assert.match(
    rosterMembershipMutationPolicyError(data, "s4", "locked", locked, { ...locked, status: "released" }),
    /Roster-locked membership/,
    "captain remove, self-remove, snake, and equivalent close helpers must share the same lock boundary"
  );
  assert.strictEqual(
    rosterMembershipMutationPolicyError(data, "s4", "locked", locked, { ...locked, role: "vice_captain", roster_slot: 2 }),
    null,
    "locked players must retain permitted in-team role and slot maintenance"
  );
  assert.strictEqual(
    rosterMembershipMutationPolicyError(data, "s4", "free", free, { ...free, status: "released" }),
    null,
    "an unlocked player may use an open transaction path"
  );
  assert.strictEqual(
    rosterMembershipMutationPolicyError(
      data,
      "s4",
      "former",
      null,
      membership("former-rejoin", "former", 6)
    ),
    null,
    "an inactive historical lock must not become a stale mutation barrier"
  );

  data.state.transactions_open = false;
  data.state.transactions_open_at = "2026-08-11T08:08:00.000Z";
  assert.match(
    rosterMembershipMutationPolicyError(data, "s4", "free", free, { ...free, status: "released" }),
    /<t:\d+:R>/,
    "a closed mutation must fail at the membership boundary with the relative opening time"
  );
  assert.strictEqual(
    rosterMembershipMutationPolicyError(
      data,
      "s4",
      "locked",
      locked,
      { ...locked, status: "force_removed" },
      { allowRosterLockOverride: true, allowTransactionWindowOverride: true }
    ),
    null,
    "the explicit Council force override must remain available"
  );
}

{
  const data = fixture();
  const free = data.rosterMemberships.find((item) => item.id === "free-membership");
  for (const field of Object.keys(LOCK_FIELDS)) {
    free[field] = null;
  }
  const activeRoster = data.rosterMemberships.filter((membership) => membership.status === "active");
  const secondLocked = membership("second-lock", "second-lock", 10, LOCK_FIELDS);
  activeRoster.push(secondLocked);
  data.rosterMemberships.push(secondLocked);
  const plan = planTeamDisbandRosterUpdates(data, activeRoster, "2026-08-11T00:00:00.000Z");
  assert.ok(
    plan.updates.every((update) => update.status === "disbanded"),
    "a normal disband must pass through the roster-lock mutation boundary instead of retaining locks"
  );
}

{
  const commands = createCommands().map((command) => command.toJSON().name);
  assert.ok(commands.includes("rosterlockrefresh"));
  assert.equal(commands.includes("avlrosterlock"), false);
  assert.equal(commands.includes("avlrosterunlock"), true);
}

{
  const data = fixture();
  for (const membership of data.rosterMemberships.filter((item) => item.status === "active")) {
    membership.roster_lock_source = "match_deadline";
    membership.roster_lock_match_id = "match-1";
  }
  const teamLock = findMatchDeadlineTeamLock(data, "s4", "team-a");
  assert.equal(teamLock.team_id, "team-a", "legacy membership locks must imply a team lock");
  assert.equal(
    planMatchDeadlineTeamLockBackfill(data).length,
    1,
    "legacy membership locks must be materialized as durable team locks"
  );
  data.state.match_deadline_team_locks = [teamLock];
  assert.equal(
    planMatchDeadlineTeamLockBackfill(data).length,
    0,
    "an existing durable team lock must not be duplicated"
  );
  assert.match(
    rosterMembershipMutationPolicyError(
      data,
      "s4",
      "new-player",
      null,
      membership("new-membership", "new-player", 6)
    ),
    /team's roster is locked|Team A's roster is locked/,
    "a closed team must reject an incoming player who did not exist at lock time"
  );

  const plan = planMatchDeadlineRosterUnlock(data, {
    seasonId: "s4",
    teamIds: ["team-a"],
    sheetLockedMembershipIds: ["locked-membership"],
    now: "2026-08-12T00:00:00.000Z"
  });
  assert.equal(plan.updates.length, 3, "manual team unlock must clear every deadline-locked membership");
  assert.equal(
    plan.updates.find((update) => update.id === "locked-membership").roster_lock_source,
    "teams_sheet",
    "removing a deadline lock must preserve an independent sheet highlight"
  );
  assert.ok(
    plan.updates
      .filter((update) => update.id !== "locked-membership")
      .every((update) => update.roster_lock_source === null)
  );
  assert.ok(plan.updates.every((update) => update.roster_lock_match_id === null));
}

{
  const data = fixture();
  data.state.transaction_window_team_ids = ["team-a"];
  data.state.transaction_window_source_team_ids = ["team-b"];
  data.state.transaction_window_team_names = ["Team A"];
  data.teams.push({ id: "team-b", name: "Team B" });
  data.teams.push({ id: "team-c", name: "Team C" });
  const otherTeamMembership = {
    ...membership("other-team-membership", "other-player", 3),
    team_id: "team-b"
  };

  assert.strictEqual(
    rosterMembershipMutationPolicyError(
      data,
      "s4",
      "unregistered-player",
      null,
      membership("allowed-signing", "unregistered-player", 6)
    ),
    null,
    "an eligible team must be able to sign an unregistered player"
  );
  assert.match(
    rosterMembershipMutationPolicyError(
      data,
      "s4",
      "unregistered-player",
      null,
      { ...membership("blocked-signing", "unregistered-player", 6), team_id: "team-b" }
    ),
    /only open for Team A/,
    "a non-eligible team must not sign an unregistered player"
  );
  assert.strictEqual(
    rosterMembershipMutationPolicyError(
      data,
      "s4",
      "other-player",
      otherTeamMembership,
      { ...otherTeamMembership, team_id: "team-a" }
    ),
    null,
    "an eligible team must be able to transact a player from a source-only team"
  );
  const protectedMembership = {
    ...otherTeamMembership,
    id: "protected-membership",
    person_id: "protected-player",
    team_id: "team-c"
  };
  assert.match(
    rosterMembershipMutationPolicyError(
      data,
      "s4",
      "protected-player",
      protectedMembership,
      { ...protectedMembership, team_id: "team-a" }
    ),
    /may only transact unregistered players or players rostered to Team A and Team B/,
    "an eligible team must not transact a player from another protected team"
  );
}

{
  const data = fixture();
  data.teams.push({ id: "team-empty", name: "Empty Team" });
  data.state.match_deadline_team_locks = [{
    season_id: "s4",
    team_id: "team-empty",
    match_id: "match-empty",
    stage_type: "qualifiers",
    round_number: 3,
    locked_at: "2026-08-12T00:00:00.000Z",
    source: "match_deadline"
  }];
  assert.match(
    rosterMembershipMutationPolicyError(
      data,
      "s4",
      "new-player",
      null,
      { ...membership("new-membership", "new-player", 3), team_id: "team-empty" }
    ),
    /Empty Team's roster is locked/,
    "a persisted team lock must protect an empty roster from post-deadline additions"
  );
  const postDeadlineMembership = {
    ...membership("post-deadline-membership", "late-player", 3),
    team_id: "team-empty"
  };
  assert.match(
    rosterMembershipMutationPolicyError(
      data,
      "s4",
      "late-player",
      postDeadlineMembership,
      { ...postDeadlineMembership, status: "released" }
    ),
    /Empty Team's roster is locked/,
    "a team lock must also prevent a post-deadline membership from being removed"
  );

  const activeMembership = data.rosterMemberships.find((item) => item.status === "active");
  activeMembership.team_id = "team-empty";
  for (const field of Object.keys(LOCK_FIELDS)) {
    activeMembership[field] = null;
  }
  const refreshPlan = planSpreadsheetRosterLockRefresh(data, cells());
  const roleChange = refreshPlan.roleChanges.find(
    (change) => change.membershipId === activeMembership.id
  );
  assert.equal(roleChange.shouldLock, false, "team deadline state must not project a spreadsheet roster-lock role");
  assert.equal(roleChange.sheetLocked, false);
  assert.equal(
    refreshPlan.updates.some((update) => update.id === activeMembership.id),
    false,
    "a team deadline must not overwrite independent sheet-lock membership state"
  );
  const stateUnlockPlan = planMatchDeadlineRosterUnlock(data, {
    seasonId: "s4",
    teamIds: ["team-empty"]
  });
  assert.ok(
    stateUnlockPlan.affectedPersonIds.includes(activeMembership.person_id),
    "removing a state-only team deadline must reconcile every active member's role"
  );
}

{
  const match = { stage_type: "qualifiers", round_number: 2 };
  assert.strictEqual(transactionOpeningAlreadyPublished({ posts: [] }, match), false);
  assert.strictEqual(
    transactionOpeningAlreadyPublished({
      posts: [{ kind: "transactions_open", stage_type: "qualifiers", round_number: 2 }]
    }, match),
    true,
    "duplicate commencement must preserve the already-completed opening lifecycle"
  );
}

console.log("Roster lock audit tests passed.");
