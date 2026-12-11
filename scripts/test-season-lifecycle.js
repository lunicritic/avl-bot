const assert = require("assert");

const {
  deriveStageStatuses,
  isPlayoffTransactionPhase,
  reconcileSeasonDocument,
  seasonPhaseFromStatus,
  seasonStatusForMatch,
  transactionsAllowedAfterRoundCommencement
} = require("../src/season-lifecycle");

function qualifierMatches(status = "completed") {
  return [1, 2, 3].flatMap((round) =>
    [1, 2, 3, 4].map((matchNumber) => ({
      season_id: "s4",
      stage_type: "qualifiers",
      round_number: round,
      match_number: matchNumber,
      status
    }))
  );
}

assert.deepStrictEqual(seasonPhaseFromStatus("round_3_qualifiers"), {
  type: "qualifiers",
  round: 3,
  label: "Round 3 Qualifiers"
});
assert.deepStrictEqual(seasonPhaseFromStatus("round_1_playoffs"), {
  type: "playoffs",
  round: 1,
  label: "Round 1 Playoffs"
});
assert.strictEqual(
  seasonStatusForMatch({ stage_type: "grand_finals", round_number: 2 }),
  "bracket_reset"
);

const completedQualifiers = {
  season: { id: "s4", status: "round_3_qualifiers", qualifiers_rounds: 3 },
  matches: qualifierMatches()
};
assert.deepStrictEqual(deriveStageStatuses(completedQualifiers), {
  registration: "completed",
  qualifiers: "completed",
  playoffs: "not_started"
});

const incompleteQualifiers = {
  ...completedQualifiers,
  matches: qualifierMatches().map((match, index) => index === 11 ? { ...match, status: "scheduled" } : match)
};
assert.deepStrictEqual(deriveStageStatuses(incompleteQualifiers), {
  registration: "completed",
  qualifiers: "active",
  playoffs: "not_started"
});

const playoffData = {
  season: { id: "s4", status: "round_1_playoffs", qualifiers_rounds: 3 },
  matches: qualifierMatches()
};
assert.deepStrictEqual(deriveStageStatuses(playoffData), {
  registration: "completed",
  qualifiers: "completed",
  playoffs: "active"
});
assert.strictEqual(isPlayoffTransactionPhase(playoffData), true);
assert.strictEqual(
  transactionsAllowedAfterRoundCommencement({ stage_type: "playoffs", round_number: 1 }),
  true
);
assert.strictEqual(
  transactionsAllowedAfterRoundCommencement({ stage_type: "qualifiers", round_number: 3 }),
  true
);

const reconciled = reconcileSeasonDocument({
  ...completedQualifiers,
  season: {
    ...completedQualifiers.season,
    stage_statuses: {
      registration: "active",
      qualifiers: "not_started",
      playoffs: "not_started"
    }
  }
});
assert.strictEqual(reconciled.changed, true);
assert.deepStrictEqual(reconciled.season.stage_statuses, {
  registration: "completed",
  qualifiers: "completed",
  playoffs: "not_started"
});
assert.strictEqual(reconciled.season.spreadsheet_sync_enabled, true);

console.log("Season lifecycle reconciliation tests passed.");
