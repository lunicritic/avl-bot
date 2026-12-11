const assert = require("assert");
const fs = require("fs");
const path = require("path");

const {
  affectedPersonIdsForTransaction,
  desiredPlayerRefreshRoleProjection,
  desiredRoleProjection,
  roleProjectionVersion
} = require("../src/role-reconciliation");

const slotRoleIds = new Map([[1, "slot-role-1"]]);
const data = {
  people: [
    { id: "captain", discord_id: "discord-captain" },
    { id: "vice", discord_id: "discord-vice" },
    { id: "former", discord_id: "discord-former" }
  ],
  teams: [{ id: "team-1", discord_role_id: "slot-role-1" }],
  seasonTeams: [{
    season_id: "s4",
    team_id: "team-1",
    status: "active",
    slot_number: 1,
    captain_person_id: "captain",
    vice_captain_person_ids: ["vice"],
    updated_at: "2026-08-10T02:00:00.000Z"
  }],
  rosterMemberships: [
    {
      id: "membership-captain",
      season_id: "s4",
      team_id: "team-1",
      person_id: "captain",
      status: "active",
      role: "captain",
      roster_slot: 1,
      updated_at: "2026-08-10T01:00:00.000Z"
    },
    {
      id: "membership-vice",
      season_id: "s4",
      team_id: "team-1",
      person_id: "vice",
      status: "active",
      role: "vice_captain",
      roster_slot: 2,
      updated_at: "2026-08-10T03:00:00.000Z"
    },
    {
      id: "membership-former",
      season_id: "s4",
      team_id: "team-1",
      person_id: "former",
      status: "inactive",
      role: "player",
      roster_slot: 3,
      updated_at: "2026-08-10T04:00:00.000Z"
    }
  ]
};
const options = {
  slotRoleIds,
  captainRoleId: "captain-role",
  viceCaptainRoleId: "vice-role"
};

assert.deepStrictEqual(
  desiredRoleProjection(data, "s4", "captain", options).desiredRoleIds,
  ["slot-role-1", "captain-role"]
);
assert.deepStrictEqual(
  desiredRoleProjection(data, "s4", "vice", options).desiredRoleIds,
  ["slot-role-1", "vice-role"]
);
data.rosterMemberships[1].roster_lock_source = "teams_sheet";
assert.deepStrictEqual(
  desiredRoleProjection(data, "s4", "vice", {
    ...options,
    rosterLockedRoleId: "roster-locked-role",
    isRosterLocked: () => true
  }).desiredRoleIds,
  ["slot-role-1", "vice-role"],
  "generic role reconciliation must not infer or restore roster locks"
);
assert.deepStrictEqual(
  desiredPlayerRefreshRoleProjection(data, "s4", "vice", {
    ...options,
    rosterLockedRoleId: "roster-locked-role"
  }).desiredRoleIds,
  ["slot-role-1", "vice-role", "roster-locked-role"],
  "an explicit Council player refresh must reconcile persisted roster-lock status"
);
assert.strictEqual(
  desiredPlayerRefreshRoleProjection(data, "s4", "vice", {
    ...options,
    rosterLockedRoleId: "roster-locked-role"
  }).rosterLocked,
  true
);
data.rosterMemberships[1].roster_lock_source = null;
assert.strictEqual(
  desiredPlayerRefreshRoleProjection(data, "s4", "vice", {
    ...options,
    rosterLockedRoleId: "roster-locked-role",
    isRosterLocked: () => true
  }).rosterLocked,
  true,
  "an explicit player refresh must preserve a team-level deadline lock"
);
assert.deepStrictEqual(
  desiredRoleProjection(data, "s4", "former", options).desiredRoleIds,
  [],
  "inactive members must lose every managed roster role"
);
assert.strictEqual(
  roleProjectionVersion(data, "s4", "vice").toISOString(),
  "2026-08-10T03:00:00.000Z"
);

const corrupt = JSON.parse(JSON.stringify(data));
corrupt.teams[0].discord_role_id = "protected-role";
assert.throws(
  () => desiredRoleProjection(corrupt, "s4", "captain", options),
  /does not match its configured Season IV slot role/
);

assert.deepStrictEqual(
  new Set(affectedPersonIdsForTransaction(data, {
    season_id: "s4",
    team_id: "team-1",
    person_id: "captain",
    roster_updates: [{ person_id: "vice" }]
  })),
  new Set(["captain", "vice", "former"]),
  "a team mutation must reconcile both explicit people and every affected roster holder"
);

const botSource = fs.readFileSync(path.join(__dirname, "..", "src", "bot.js"), "utf8");
const roleWorkerSource = botSource.slice(
  botSource.indexOf("async function processDiscordRoleSyncJob"),
  botSource.indexOf("async function processDiscordRoleSyncJobs")
);
assert.match(
  roleWorkerSource,
  /transactionGate\.runQueued/,
  "durable role reconciliation must wait on the shared roster boundary instead of racing active mutations"
);
assert.doesNotMatch(
  roleWorkerSource,
  /transactionGate\.tryAcquire/,
  "durable role reconciliation must not fail/retry in lockstep with idle transaction pollers"
);
assert.match(
  roleWorkerSource,
  /desiredPlayerRefreshRoleProjection[\s\S]*?rosterLockedRoleId:\s*ROSTER_LOCKED_ROLE_ID[\s\S]*?isRosterLocked:/,
  "durable role reconciliation must restore persisted roster locks after a guild rejoin"
);
assert.match(
  roleWorkerSource,
  /managedRoleIds[\s\S]*?ROSTER_LOCKED_ROLE_ID/,
  "durable role reconciliation must remove obsolete roster-lock roles"
);

console.log("Role reconciliation tests passed.");
