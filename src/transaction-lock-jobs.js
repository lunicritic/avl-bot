const QUALIFIER_TRANSACTION_LOCK_JOB_TYPE = "qualifier.transactions.close";
const TRANSACTION_LOCK_LEAD_MS = 60 * 60 * 1000;

function transactionLockJobId(matchId) {
  if (!String(matchId || "").trim()) {
    throw new TypeError("A transaction-lock job requires a match ID.");
  }

  return `qualifier-transactions-close:${matchId}`;
}

function qualifierTransactionLockMessage(teamNames) {
  const names = (teamNames || []).map((name) => String(name || "").trim()).filter(Boolean);

  if (names.length !== 2) {
    throw new TypeError("A qualifier transaction-lock message requires two team names.");
  }

  return `TRANSACTIONS CLOSED FOR ${names.map((name) => name.toUpperCase()).join(" AND ")}`;
}

function qualifierTransactionLockMessageContent(teamNames) {
  return `\`\`\`\n${qualifierTransactionLockMessage(teamNames)}\n\`\`\``;
}

function qualifierTransactionLockSchedule(data) {
  const teams = new Map((data?.teams || []).map((team) => [team.id, team.name]));

  return (data?.matches || [])
    .filter((match) =>
      match.season_id === data?.season?.id &&
      ["qualifiers", "playoffs"].includes(match.stage_type) &&
      match.status === "scheduled" &&
      match.start_timestamp != null &&
      Number.isFinite(Number(match.start_timestamp)) &&
      match.team_a_id &&
      match.team_b_id
    )
    .map((match) => {
      const teamNames = [teams.get(match.team_a_id), teams.get(match.team_b_id)];

      if (teamNames.some((name) => !name)) {
        throw new Error(`Could not resolve both teams for match ${match.id}.`);
      }

      const leadMs = match.stage_type === "qualifiers" ? TRANSACTION_LOCK_LEAD_MS : 0;

      return {
        id: transactionLockJobId(match.id),
        type: QUALIFIER_TRANSACTION_LOCK_JOB_TYPE,
        dueAt: new Date(Number(match.start_timestamp) * 1000 - leadMs),
        payload: {
          match_id: match.id,
          season_id: match.season_id,
          scheduled_start_timestamp: Number(match.start_timestamp),
          team_ids: [match.team_a_id, match.team_b_id],
          team_names: teamNames
        },
        maxAttempts: null
      };
    });
}

module.exports = {
  QUALIFIER_TRANSACTION_LOCK_JOB_TYPE,
  TRANSACTION_LOCK_LEAD_MS,
  qualifierTransactionLockMessage,
  qualifierTransactionLockMessageContent,
  qualifierTransactionLockSchedule,
  transactionLockJobId
};
