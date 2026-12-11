const assert = require("assert");

const {
  createCommands,
  planCaptainTransferMembershipUpdates,
  planForcedRosterPlacements,
  validateClaimRoleSet
} = require("../src/bot");

function membership(id, personId, slot, role = "player") {
  return {
    id,
    person_id: personId,
    roster_slot: slot,
    role,
    status: "active"
  };
}

function assertUniqueSlots(roster, updates) {
  const byId = new Map(updates.map((update) => [update.id, update]));
  const slots = roster.map((item) =>
    Number(byId.get(item.id)?.roster_slot ?? item.roster_slot)
  );
  assert.strictEqual(new Set(slots).size, slots.length);
}

{
  assert.strictEqual(
    validateClaimRoleSet(["side_referee", "recorder", "streamer"]),
    null,
    "side referee must be claimable alongside recorder and streamer"
  );
  assert.match(
    validateClaimRoleSet(["main_referee", "side_referee"]),
    /cannot be combined with Main Referee/
  );
}

{
  const captain = membership("captain", "old", 1, "captain");
  const target = membership("target", "new", 8);
  const roster = [captain, target, membership("p3", "p3", 3)];
  const plan = planCaptainTransferMembershipUpdates(roster, target, captain, false);
  assert.deepStrictEqual(
    plan.updates.map(({ id, role, roster_slot }) => ({ id, role, roster_slot })),
    [
      { id: "target", role: "captain", roster_slot: 1 },
      { id: "captain", role: "player", roster_slot: 8 }
    ]
  );
  assertUniqueSlots(roster, plan.updates);
}

{
  const captain = membership("captain", "old", 1, "captain");
  const vice = membership("vice", "vice", 2, "vice_captain");
  const target = membership("target", "new", 8);
  const roster = [captain, vice, target, membership("p3", "p3", 3)];
  const plan = planCaptainTransferMembershipUpdates(roster, target, captain, true);
  assert.deepStrictEqual(
    plan.updates.map(({ id, role, roster_slot }) => ({ id, role, roster_slot })),
    [
      { id: "target", role: "captain", roster_slot: 1 },
      { id: "captain", role: "vice_captain", roster_slot: 2 },
      { id: "vice", role: "player", roster_slot: 8 }
    ]
  );
  assertUniqueSlots(roster, plan.updates);
}

{
  const captain = membership("captain", "old", 1, "captain");
  const target = membership("target", "new", 8);
  const roster = [
    captain,
    target,
    membership("occupied", "occupied", 5),
    membership("p6", "p6", 6),
    membership("p7", "p7", 7)
  ];
  const entries = [{ slot: 5, person: { id: "new" }, teamName: "Test" }];
  const displaced = planForcedRosterPlacements(roster, entries);
  assert.strictEqual(displaced.length, 1);
  assert.strictEqual(displaced[0].membership.id, "occupied");
  assert.strictEqual(displaced[0].roster_slot, 8);
}

{
  const roster = [
    membership("captain", "old", 1, "captain"),
    membership("vice", "vice", 2, "vice_captain"),
    ...Array.from({ length: 11 }, (_, index) =>
      membership(`p${index + 3}`, `p${index + 3}`, index + 3)
    )
  ];
  assert.throws(
    () => planForcedRosterPlacements(
      roster,
      [{ slot: 5, person: { id: "incoming" }, teamName: "Full Team" }]
    ),
    /roster is full/
  );
}

{
  const playerCommands = new Set([
    "avlforceroster",
    "avlforceadd",
    "avlforceremove",
    "avladd",
    "avlremove",
    "avlroster",
    "avlviceadd",
    "avlrviceremove",
    "avlcaptaintransfer"
  ]);
  const commands = createCommands().map((command) => command.toJSON());

  for (const command of commands.filter((item) => playerCommands.has(item.name))) {
    for (const option of command.options.filter((item) => item.name !== "team" && item.name !== "reason" && item.name !== "makemevice")) {
      assert.strictEqual(option.type, 6, `${command.name}:${option.name} must be a user option`);
      assert.notStrictEqual(option.autocomplete, true, `${command.name}:${option.name} must not autocomplete`);
    }
  }

  const captainOption = commands
    .find((command) => command.name === "cteam")
    .options.find((option) => option.name === "captain");
  assert.strictEqual(captainOption.type, 6);
  assert.notStrictEqual(captainOption.autocomplete, true);
}

console.log("roster transaction tests passed");
