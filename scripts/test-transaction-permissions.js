const assert = require("assert");

const {
  captainContextForUser,
  captainTransferAcceptanceError,
  createCommands,
  isPendingTeamTransactionForUser,
  pendingConfirmationPermissionError,
  rosterAddConsentAcceptanceError,
  rosterAddConsentRevokeError,
  snakeTransferAcceptanceError,
  teamBlockPermissionError,
  teamTransactionBlockError,
  transactionRequestExpired
} = require("../src/bot");

const NOW = Date.parse("2026-07-26T08:00:00.000Z");

{
  const commands = createCommands().map((command) => command.toJSON());
  const block = commands.find((command) => command.name === "avlblock");
  const unblock = commands.find((command) => command.name === "avlunblock");

  assert.ok(block);
  assert.ok(unblock);
  const playerUpdate = commands.find((command) => command.name === "avlplayerupdate");
  assert.ok(playerUpdate);
  assert.match(playerUpdate.description, /COUNCIL ONLY/);
  assert.strictEqual(playerUpdate.options.length, 1);
  assert.strictEqual(playerUpdate.options[0].name, "player");
  assert.strictEqual(playerUpdate.options[0].type, 6);
  assert.strictEqual(playerUpdate.options[0].required, true);
  assert.match(block.options[0].description, /adding you.*transfer requests/);
  assert.match(unblock.options[0].description, /add you.*transfer requests/);
  assert.equal(
    commands.some((command) =>
      ["avlblockteam", "avlunblockteam"].includes(command.name)
    ),
    false
  );
}

{
  const source = require("fs").readFileSync(require.resolve("../src/bot"), "utf8");
  const handler = source.slice(
    source.indexOf("async function handleAvlPlayerUpdateCommand"),
    source.indexOf("async function handleAvlRosterSlotCommand")
  );

  assert.match(handler, /isCouncilMember\(interaction\)/);
  assert.match(handler, /enrichPersonWithBloxlinkRoblox/);
  assert.match(handler, /refreshPlayerManagedRoles/);
  assert.match(handler, /syncTeamsSheetWarning/);
  assert.match(handler, /syncQualifierSheetMatchesWarning/);
}

function fixture() {
  return {
    season: { id: "s4" },
    state: { transactions_open: true },
    teams: [
      { id: "team-a", name: "Team A" },
      { id: "team-b", name: "Team B" }
    ],
    seasonTeams: [
      {
        season_id: "s4",
        team_id: "team-a",
        status: "active",
        captain_person_id: "captain-a",
        vice_captain_person_ids: ["vice-a"]
      },
      {
        season_id: "s4",
        team_id: "team-b",
        status: "active",
        captain_person_id: "captain-b",
        vice_captain_person_ids: []
      }
    ],
    people: [
      { id: "captain-a", discord_id: "user-captain-a" },
      { id: "vice-a", discord_id: "user-vice-a" },
      { id: "target-a", discord_id: "user-target-a" },
      { id: "captain-b", discord_id: "user-captain-b" }
    ],
    rosterMemberships: [
      {
        id: "membership-captain-a",
        season_id: "s4",
        team_id: "team-a",
        person_id: "captain-a",
        role: "captain",
        roster_slot: 1,
        status: "active"
      },
      {
        id: "membership-vice-a",
        season_id: "s4",
        team_id: "team-a",
        person_id: "vice-a",
        role: "vice_captain",
        roster_slot: 2,
        status: "active"
      },
      {
        id: "membership-target-a",
        season_id: "s4",
        team_id: "team-a",
        person_id: "target-a",
        role: "player",
        roster_slot: 3,
        status: "active"
      },
      {
        id: "membership-captain-b",
        season_id: "s4",
        team_id: "team-b",
        person_id: "captain-b",
        role: "captain",
        roster_slot: 1,
        status: "active"
      }
    ],
    transactions: [],
    teamIgnores: []
  };
}

{
  const data = fixture();
  data.teamIgnores.push({
    id: "block-s4-team-b-user-target-a",
    season_id: "s4",
    team_id: "team-b",
    discord_user_id: "user-target-a",
    status: "blocked"
  });

  assert.match(
    teamTransactionBlockError(data, "s4", "team-b", "user-target-a"),
    /blocked Team B.*avlunblock/
  );
  assert.equal(
    teamTransactionBlockError(data, "s4", "team-a", "user-target-a"),
    null
  );
  assert.match(
    teamBlockPermissionError(data, "s4", "team-a", "user-target-a"),
    /cannot block Team A.*active roster/
  );
  assert.equal(
    teamBlockPermissionError(data, "s4", "team-b", "user-target-a"),
    null
  );
  assert.equal(
    isPendingTeamTransactionForUser(
      data,
      snakeTransfer(),
      "s4",
      "team-b",
      "user-target-a"
    ),
    true
  );
  assert.equal(
    isPendingTeamTransactionForUser(
      data,
      rosterAddConsent(),
      "s4",
      "team-b",
      "user-target-a"
    ),
    true
  );
  assert.equal(
    isPendingTeamTransactionForUser(
      data,
      captainTransfer(),
      "s4",
      "team-a",
      "user-target-a"
    ),
    true
  );
  assert.match(
    rosterAddConsentAcceptanceError(
      {
        ...data,
        rosterMemberships: data.rosterMemberships.filter(
          (membership) => membership.person_id !== "target-a"
        )
      },
      "s4",
      rosterAddConsent(),
      "user-target-a",
      NOW
    ),
    /blocked Team B/
  );
  assert.match(
    snakeTransferAcceptanceError(
      data,
      "s4",
      snakeTransfer(),
      "user-target-a",
      NOW
    ),
    /blocked Team B/
  );

  data.teamIgnores[0].status = "unblocked";
  assert.equal(
    teamTransactionBlockError(data, "s4", "team-b", "user-target-a"),
    null
  );
}

function captainTransfer() {
  return {
    id: "captain-transfer",
    season_id: "s4",
    type: "captain_transfer",
    status: "pending_acceptance",
    team_id: "team-a",
    person_id: "target-a",
    target_user_id: "user-target-a",
    target_membership_id: "membership-target-a",
    previous_captain_person_id: "captain-a",
    requester_person_id: "captain-a",
    requester_membership_id: "membership-captain-a",
    requested_by_user_id: "user-captain-a",
    expires_at: "2026-07-27T08:00:00.000Z"
  };
}

function snakeTransfer() {
  return {
    id: "snake-transfer",
    season_id: "s4",
    type: "transfer",
    status: "pending_acceptance",
    person_id: "target-a",
    target_user_id: "user-target-a",
    source_membership_id: "membership-target-a",
    from_team_id: "team-a",
    to_team_id: "team-b",
    requester_person_id: "captain-b",
    requester_membership_id: "membership-captain-b",
    requested_by_user_id: "user-captain-b",
    expires_at: "2026-07-27T08:00:00.000Z"
  };
}

function rosterAddConsent() {
  return {
    id: "roster-add-consent",
    season_id: "s4",
    type: "sign",
    action: "consent_add",
    status: "pending_acceptance",
    person_id: "target-a",
    target_user_id: "user-target-a",
    to_team_id: "team-b",
    requester_person_id: "captain-b",
    requester_membership_id: "membership-captain-b",
    requested_by_user_id: "user-captain-b",
    expires_at: "2026-07-27T08:00:00.000Z"
  };
}

{
  const data = fixture();
  const context = captainContextForUser(data, "s4", "user-captain-a");
  assert.equal(context?.person.id, "captain-a");
  assert.equal(context?.membership.id, "membership-captain-a");

  data.rosterMemberships[0].role = "player";
  assert.equal(captainContextForUser(data, "s4", "user-captain-a"), null);

  data.rosterMemberships[0].role = "captain";
  data.rosterMemberships[0].roster_slot = 4;
  assert.equal(captainContextForUser(data, "s4", "user-captain-a"), null);
}

{
  const data = fixture();
  const transaction = rosterAddConsent();
  data.rosterMemberships = data.rosterMemberships.filter(
    (membership) => membership.person_id !== "target-a"
  );

  assert.equal(
    rosterAddConsentAcceptanceError(
      data,
      "s4",
      transaction,
      "user-target-a",
      NOW
    ),
    null
  );
  assert.match(
    rosterAddConsentAcceptanceError(
      data,
      "s4",
      transaction,
      "user-captain-b",
      NOW
    ),
    /specifically invited/
  );
  assert.equal(
    rosterAddConsentRevokeError(
      data,
      "s4",
      transaction,
      "user-captain-b"
    ),
    null
  );
  assert.match(
    rosterAddConsentRevokeError(
      data,
      "s4",
      transaction,
      "user-target-a"
    ),
    /Captain or Vice Captain/
  );

  data.rosterMemberships.find(
    (membership) => membership.person_id === "captain-b"
  ).role = "player";
  assert.match(
    rosterAddConsentAcceptanceError(
      data,
      "s4",
      transaction,
      "user-target-a",
      NOW
    ),
    /no longer leads/
  );
}

{
  const data = fixture();
  const transaction = rosterAddConsent();
  assert.match(
    rosterAddConsentAcceptanceError(
      data,
      "s4",
      transaction,
      "user-target-a",
      NOW
    ),
    /already on an active roster/
  );
}

{
  const data = fixture();
  const transaction = captainTransfer();
  assert.equal(
    captainTransferAcceptanceError(
      data,
      "s4",
      transaction,
      "user-target-a",
      NOW
    ),
    null
  );
  assert.match(
    captainTransferAcceptanceError(
      data,
      "s4",
      transaction,
      "user-captain-a",
      NOW
    ),
    /specifically requested|cannot accept their own/
  );

  data.seasonTeams[0].captain_person_id = "vice-a";
  assert.match(
    captainTransferAcceptanceError(
      data,
      "s4",
      transaction,
      "user-target-a",
      NOW
    ),
    /no longer this team's Captain/
  );
}

{
  const data = fixture();
  const transaction = captainTransfer();
  data.rosterMemberships[2].id = "replacement-membership";
  assert.match(
    captainTransferAcceptanceError(
      data,
      "s4",
      transaction,
      "user-target-a",
      NOW
    ),
    /membership changed/
  );
}

{
  const transaction = captainTransfer();
  transaction.expires_at = "2026-07-26T07:59:59.000Z";
  assert.equal(transactionRequestExpired(transaction, NOW), true);
  assert.match(
    captainTransferAcceptanceError(
      fixture(),
      "s4",
      transaction,
      "user-target-a",
      NOW
    ),
    /expired/
  );
}

{
  const data = fixture();
  const transaction = snakeTransfer();
  assert.equal(
    snakeTransferAcceptanceError(
      data,
      "s4",
      transaction,
      "user-target-a",
      NOW
    ),
    null
  );

  data.seasonTeams[1].captain_person_id = null;
  assert.match(
    snakeTransferAcceptanceError(
      data,
      "s4",
      transaction,
      "user-target-a",
      NOW
    ),
    /no longer leads/
  );
}

{
  const data = fixture();
  const transaction = {
    ...snakeTransfer(),
    person_id: "captain-a",
    target_user_id: "user-captain-a",
    source_membership_id: "membership-captain-a"
  };

  assert.match(
    snakeTransferAcceptanceError(
      data,
      "s4",
      transaction,
      "user-captain-a",
      NOW
    ),
    /Captain and cannot be snaked/
  );

  data.seasonTeams[0].captain_snakeable = true;
  assert.match(
    snakeTransferAcceptanceError(
      data,
      "s4",
      transaction,
      "user-captain-a",
      NOW
    ),
    /Captain and cannot be snaked/,
    "the exception must not apply unless the source team is eliminated"
  );
  data.seasonTeams[0].eliminated_at = "2026-07-26T07:00:00.000Z";
  assert.equal(
    snakeTransferAcceptanceError(
      data,
      "s4",
      transaction,
      "user-captain-a",
      NOW
    ),
    null,
    "only an explicitly snakeable Captain may accept the transfer"
  );

  data.seasonTeams[0].captain_snakeable = false;
  data.seasonTeams[1].captain_snakeable = true;
  assert.match(
    snakeTransferAcceptanceError(
      data,
      "s4",
      transaction,
      "user-captain-a",
      NOW
    ),
    /Captain and cannot be snaked/,
    "another team's exception must never make this Captain snakeable"
  );
}

{
  const data = fixture();
  const validDisband = {
    type: "team_disbanded",
    action: "disband",
    status: "pending_confirmation",
    team_id: "team-a",
    requested_by_user_id: "user-captain-a",
    requester_membership_id: "membership-captain-a"
  };
  assert.equal(
    pendingConfirmationPermissionError(
      data,
      "s4",
      validDisband,
      "user-captain-a"
    ),
    null
  );
  assert.match(
    pendingConfirmationPermissionError(
      data,
      "s4",
      {
        ...validDisband,
        type: "captain_transfer",
        action: "captain_change"
      },
      "user-captain-a"
    ),
    /not permitted/
  );
}

console.log("Transaction permission tests passed.");
