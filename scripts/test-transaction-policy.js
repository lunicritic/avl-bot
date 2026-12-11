const assert = require("assert");

const {
  areTransactionsOpen,
  areTransactionsOpenForTeams,
  closeScopedTransactionsForTeams,
  isCouncilAdministrativeTransactionBypass,
  isTransactionConfirmation,
  isTransactionMutationCommand,
  isTransactionWindowCommand,
  scopedTransactionSourceTeamIds,
  scopedTransactionTeamIds
} = require("../src/transaction-policy");

const activeMutationCommands = [
  "cteam",
  "avlteamedit",
  "avlforceroster",
  "avlforceadd",
  "avlforceremove",
  "avldisbandteam",
  "avladd",
  "avlremove",
  "avlroster",
  "avlviceadd",
  "avlrviceremove",
  "avlcaptaintransfer",
  "avldisband",
  "avlupdate",
  "avlplayerupdate",
  "avlrosterslot",
  "avlselfremove",
  "roster",
  "transaction",
  "leaveteam",
  "captaintransfer",
  "disbandteam",
  "teamdisband",
  "setcaptains"
];

for (const state of [undefined, null, {}, { transactions_open: false }, { transactions_open: "true" }, { transactions_open: 1 }]) {
  assert.strictEqual(areTransactionsOpen(state), false);
}

assert.strictEqual(areTransactionsOpen({ transactions_open: true }), true);
assert.deepStrictEqual(
  scopedTransactionTeamIds({
    transaction_window_team_ids: ["democlub14", "sampleclub", "democlub14", null]
  }),
  ["democlub14", "sampleclub"]
);
assert.strictEqual(
  areTransactionsOpenForTeams({ transactions_open: true }, ["any-team"]),
  true,
  "an unscoped open window must retain the normal league-wide behaviour"
);
const scopedState = {
  transactions_open: true,
  transaction_window_team_ids: ["democlub14", "sampleclub"],
  transaction_window_source_team_ids: ["samplegold", "exampleteam05"]
};
assert.deepStrictEqual(scopedTransactionSourceTeamIds(scopedState), ["samplegold", "exampleteam05"]);
assert.strictEqual(areTransactionsOpenForTeams(scopedState, []), true);
assert.strictEqual(areTransactionsOpenForTeams(scopedState, ["democlub14"]), true);
assert.strictEqual(
  areTransactionsOpenForTeams(scopedState, ["democlub14", "sampleclub"]),
  true
);
assert.strictEqual(
  areTransactionsOpenForTeams(scopedState, ["democlub14", "other-team"]),
  false,
  "a scoped team must not acquire a player from another registered team"
);
assert.strictEqual(
  areTransactionsOpenForTeams(scopedState, ["other-team"]),
  false,
  "another team must not transact during the scoped window"
);
assert.strictEqual(
  areTransactionsOpenForTeams(scopedState, ["democlub14"], {
    sourceTeamIds: ["samplegold"]
  }),
  true,
  "DemoClub14 must be able to transact a player from Samplegold"
);
assert.strictEqual(
  areTransactionsOpenForTeams(scopedState, ["sampleclub"], {
    sourceTeamIds: ["exampleteam05"]
  }),
  true,
  "Example United must be able to transact a player from EXAMPLETEAM05"
);
assert.strictEqual(
  areTransactionsOpenForTeams(scopedState, ["democlub14"], {
    sourceTeamIds: ["sampleclub"]
  }),
  true,
  "DemoClub14 and Example United must be able to snake from each other"
);
assert.strictEqual(
  areTransactionsOpenForTeams(scopedState, ["samplegold"], {
    sourceTeamIds: ["democlub14"]
  }),
  false,
  "Samplegold must remain source-only"
);
assert.strictEqual(
  areTransactionsOpenForTeams(scopedState, ["democlub14"], {
    sourceTeamIds: ["another-playoff-team"]
  }),
  false,
  "players on every other playoff roster must remain protected"
);
assert.strictEqual(
  areTransactionsOpenForTeams({ ...scopedState, transactions_open: false }, ["democlub14"]),
  false
);
const afterDemoClub14Closes = closeScopedTransactionsForTeams(scopedState, [
  "democlub14",
  "already-closed-opponent"
]);
assert.strictEqual(afterDemoClub14Closes.transactions_open, true);
assert.deepStrictEqual(afterDemoClub14Closes.transaction_window_team_ids, ["sampleclub"]);
assert.deepStrictEqual(afterDemoClub14Closes.transaction_window_source_team_ids, [
  "samplegold",
  "exampleteam05"
]);
const afterSampleclubCloses = closeScopedTransactionsForTeams(
  afterDemoClub14Closes,
  ["sampleclub", "other-opponent"]
);
assert.strictEqual(afterSampleclubCloses.transactions_open, false);
assert.deepStrictEqual(afterSampleclubCloses.transaction_window_team_ids, []);
assert.deepStrictEqual(afterSampleclubCloses.transaction_window_source_team_ids, []);
for (const commandName of [
  "cteam",
  "avlteamedit",
  "avlforceroster",
  "avlforceadd",
  "avlforceremove",
  "avlplayerupdate",
  "avldisbandteam",
  "roster",
  "rosterlockrefresh",
  "setcaptains"
]) {
  assert.strictEqual(
    isCouncilAdministrativeTransactionBypass(commandName, true),
    true,
    `${commandName} must remain available to Council while transactions are closed`
  );
  assert.strictEqual(
    isCouncilAdministrativeTransactionBypass(commandName, false),
    false,
    `${commandName} must not grant a Council override to ordinary users`
  );
}

assert.strictEqual(
  isTransactionWindowCommand("rosterlockrefresh"),
  false,
  "Council roster-lock reconciliation must remain available while transactions are closed"
);

for (const commandName of ["avladd", "avlremove", "avlselfremove", "transaction", "leaveteam"]) {
  assert.strictEqual(
    isCouncilAdministrativeTransactionBypass(commandName, true),
    false,
    `${commandName} must remain a public transaction path rather than a Council bypass`
  );
}

for (const commandName of [
  "avladd",
  "avlremove",
  "avlselfremove",
  "transaction",
  "roster",
  "avldisband",
  "avlcaptaintransfer"
]) {
  assert.strictEqual(
    isTransactionWindowCommand(commandName),
    true,
    `${commandName} must close with the public transaction window`
  );
}

for (const commandName of [
  "avlforceroster",
  "avlforceadd",
  "avlforceremove",
  "avlroster",
  "avlviceadd",
  "avlrviceremove",
  "avlupdate",
  "avlplayerupdate",
  "avlrosterslot"
]) {
  assert.strictEqual(
    isTransactionWindowCommand(commandName),
    false,
    `${commandName} must remain available as Council/in-team maintenance`
  );
}

for (const commandName of activeMutationCommands) {
  assert.strictEqual(
    isTransactionMutationCommand(commandName),
    true,
    `${commandName} must be classified as a transaction mutation`
  );
}

for (const commandName of [
  "transactions",
  "rosterlockrefresh",
  "avlblock",
  "avlunblock",
  "avlteamlist",
  "avlrosterview",
  "avlteamview",
  "claim",
  "reschedule"
]) {
  assert.strictEqual(
    isTransactionMutationCommand(commandName),
    false,
    `${commandName} must remain usable outside the mutation-command gate`
  );
}

for (const customId of [
  "captain_transfer:accept:txn-1",
  "snake_transfer:accept:txn-2",
  "roster_add_consent:accept:txn-3"
]) {
  assert.strictEqual(
    isTransactionConfirmation(customId),
    true,
    `${customId} must be blocked when transactions are closed`
  );
}


for (const confirmationAction of ["disband", "self_remove"]) {
  assert.strictEqual(
    isTransactionConfirmation("avl_confirm:confirm:txn-4", confirmationAction),
    true,
    `${confirmationAction} confirmations must close with the public transaction window`
  );
}

for (const confirmationAction of [undefined, null, "vice_add", "vice_remove"]) {
  assert.strictEqual(
    isTransactionConfirmation("avl_confirm:confirm:txn-4", confirmationAction),
    false,
    `${String(confirmationAction)} confirmation must remain available as in-team maintenance`
  );
}

for (const customId of [
  undefined,
  "",
  "captain_transfer:deny:txn-1",
  "captain_transfer:revoke:txn-1",
  "snake_transfer:deny:txn-2",
  "roster_add_consent:revoke:txn-3",
  "avl_confirm:cancel:txn-4",
  "avl_confirm:accept:txn-4",
  "unknown:accept:txn-5",
  "captain_transfer",
  "captain_transfer::txn-1"
]) {
  assert.strictEqual(
    isTransactionConfirmation(customId),
    false,
    `${String(customId)} must not be treated as a mutating confirmation`
  );
}

console.log("Transaction policy tests passed.");
