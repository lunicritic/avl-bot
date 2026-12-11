const TRANSACTION_MUTATION_COMMAND_NAMES = new Set([
  "cteam",
  "avlteamedit",
  "avlforceroster",
  "avlforceadd",
  "avlforceremove",
  "avlrosterunlock",
  "avldisbandteam",
  "avladd",
  "avlsnake",
  "avlremove",
  "avlroster",
  "avlviceadd",
  "avlrviceremove",
  "avlviceremove",
  "avlcaptaintransfer",
  "avldisband",
  "avlupdate",
  "avlplayerupdate",
  "avlrosterslot",
  "avlselfremove",
  "roster",
  "transaction",
  "leaveteam",
  "teamupdate",
  "teamicon",
  "captaintransfer",
  "disbandteam",
  "teamdisband",
  "usernamechange",
  "setcaptains"
]);

const TRANSACTION_CONFIRMATION_BUTTON_KINDS = new Set([
  "captain_transfer",
  "snake_transfer",
  "roster_add_consent"
]);
const TRANSACTION_WINDOW_CONFIRMATION_ACTIONS = new Set([
  "disband",
  "self_remove"
]);

// Council force transactions and custom identity, vice-captain, and
// roster-order maintenance stay available while the public window is closed.
const TRANSACTION_WINDOW_COMMAND_NAMES = new Set([
  "cteam",
  "avlteamedit",
  "avldisbandteam",
  "avladd",
  "avlsnake",
  "avlremove",
  "avlcaptaintransfer",
  "avldisband",
  "avlselfremove",
  "roster",
  "transaction",
  "leaveteam",
  "teamupdate",
  "teamicon",
  "captaintransfer",
  "disbandteam",
  "teamdisband",
  "usernamechange",
  "setcaptains"
]);

const COUNCIL_ADMINISTRATIVE_TRANSACTION_COMMAND_NAMES = new Set([
  "cteam",
  "avlteamedit",
  "avlforceroster",
  "avlforceadd",
  "avlforceremove",
  "avlrosterunlock",
  "avlplayerupdate",
  "avldisbandteam",
  "roster",
  "rosterlockrefresh",
  "setcaptains"
]);

function areTransactionsOpen(state) {
  return state?.transactions_open === true;
}

function scopedTransactionTeamIds(state) {
  return Array.isArray(state?.transaction_window_team_ids)
    ? [...new Set(
        state.transaction_window_team_ids
          .filter((teamId) => teamId != null)
          .map(String)
          .filter(Boolean)
      )]
    : [];
}

function scopedTransactionSourceTeamIds(state) {
  return Array.isArray(state?.transaction_window_source_team_ids)
    ? [...new Set(
        state.transaction_window_source_team_ids
          .filter((teamId) => teamId != null)
          .map(String)
          .filter(Boolean)
      )]
    : [];
}

function areTransactionsOpenForTeams(state, teamIds = [], options = {}) {
  if (!areTransactionsOpen(state)) {
    return false;
  }

  const scopedTeamIds = scopedTransactionTeamIds(state);

  if (scopedTeamIds.length === 0) {
    return true;
  }

  const allowed = new Set(scopedTeamIds);
  const allowedSources = new Set([
    ...scopedTeamIds,
    ...scopedTransactionSourceTeamIds(state)
  ]);
  const destinationAllowed = [...new Set(
    (teamIds || [])
      .filter((teamId) => teamId != null)
      .map(String)
      .filter(Boolean)
  )]
    .every((teamId) => allowed.has(teamId));
  const sourceAllowed = [...new Set(
    (options.sourceTeamIds || [])
      .filter((teamId) => teamId != null)
      .map(String)
      .filter(Boolean)
  )]
    .every((teamId) => allowedSources.has(teamId));

  return destinationAllowed && sourceAllowed;
}

function closeScopedTransactionsForTeams(state, closingTeamIds = []) {
  const scopedTeamIds = scopedTransactionTeamIds(state);

  if (scopedTeamIds.length === 0) {
    return state;
  }

  const closing = new Set(
    (closingTeamIds || [])
      .filter((teamId) => teamId != null)
      .map(String)
      .filter(Boolean)
  );
  const remaining = scopedTeamIds.filter((teamId) => !closing.has(teamId));

  return {
    ...state,
    transactions_open: remaining.length > 0 && state?.transactions_open === true,
    transaction_window_team_ids: remaining,
    transaction_window_source_team_ids: remaining.length > 0
      ? scopedTransactionSourceTeamIds(state)
      : [],
    scoped_transaction_window_open_pending: remaining.length > 0
      ? state?.scoped_transaction_window_open_pending === true
      : false
  };
}

function isTransactionMutationCommand(commandName) {
  return TRANSACTION_MUTATION_COMMAND_NAMES.has(commandName);
}

function isTransactionWindowCommand(commandName) {
  return TRANSACTION_WINDOW_COMMAND_NAMES.has(commandName);
}

function isCouncilAdministrativeTransactionBypass(commandName, councilAuthorized) {
  return councilAuthorized === true &&
    COUNCIL_ADMINISTRATIVE_TRANSACTION_COMMAND_NAMES.has(commandName);
}

function isTransactionConfirmation(customId, confirmationAction = null) {
  const [kind, action] = String(customId || "").split(":");
  return (
    (TRANSACTION_CONFIRMATION_BUTTON_KINDS.has(kind) && action === "accept") ||
    (
      kind === "avl_confirm" &&
      action === "confirm" &&
      TRANSACTION_WINDOW_CONFIRMATION_ACTIONS.has(confirmationAction)
    )
  );
}

module.exports = {
  TRANSACTION_MUTATION_COMMAND_NAMES,
  TRANSACTION_WINDOW_COMMAND_NAMES,
  COUNCIL_ADMINISTRATIVE_TRANSACTION_COMMAND_NAMES,
  areTransactionsOpen,
  areTransactionsOpenForTeams,
  closeScopedTransactionsForTeams,
  isTransactionConfirmation,
  isCouncilAdministrativeTransactionBypass,
  isTransactionMutationCommand,
  isTransactionWindowCommand,
  scopedTransactionSourceTeamIds,
  scopedTransactionTeamIds
};
