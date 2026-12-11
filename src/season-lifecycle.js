function seasonStatusKey(status) {
  return String(status || "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}

const { S5_COMPETITION } = require("./season-five-competition");

function seasonPhaseFromStatus(status) {
  const key = seasonStatusKey(status || "registration");
  let match = /^round_?(\d+)_?(qualifiers|playoffs)$/.exec(key);

  if (!match) {
    match = /^(qualifiers|playoffs)_?round_?(\d+)$/.exec(key);

    if (match) {
      match = [match[0], match[2], match[1]];
    }
  }

  if (match) {
    const round = Number(match[1]);
    const type = match[2];
    return {
      type,
      round,
      label: `Round ${round} ${type === "qualifiers" ? "Qualifiers" : "Playoffs"}`
    };
  }

  if (key === "registration") {
    return { type: "registration", round: null, label: "Registration" };
  }

  if (key === "grand_finals" || key === "grand_final") {
    return { type: "grand_finals", round: null, label: "Grand Finals" };
  }

  if (key === "bracket_reset") {
    return { type: "bracket_reset", round: null, label: "Bracket Reset" };
  }

  if (key === "season_conclusion" || key === "conclusion") {
    return { type: "season_conclusion", round: null, label: "Season Conclusion" };
  }

  if (key === "qualifiers" || key === "playoffs") {
    return {
      type: key,
      round: null,
      label: key === "qualifiers" ? "Qualifiers" : "Playoffs"
    };
  }

  return { type: key || "registration", round: null, label: String(status || "Registration") };
}

function seasonStatusForMatch(match) {
  if (match?.stage_type === "qualifiers") {
    return `round_${match.round_number}_qualifiers`;
  }

  if (match?.stage_type === "playoffs") {
    return `round_${match.round_number}_playoffs`;
  }

  if (match?.stage_type === "grand_finals") {
    return Number(match.round_number) > 1 ? "bracket_reset" : "grand_finals";
  }

  return null;
}

function stageIsComplete(data, stageType, expectedRounds = null) {
  const seasonId = data?.season?.id;
  const matches = (data?.matches || []).filter(
    (match) => match.season_id === seasonId && match.stage_type === stageType && match.status !== "bye"
  );

  if (matches.length === 0) {
    return false;
  }

  if (Number.isInteger(expectedRounds) && expectedRounds > 0) {
    const representedRounds = new Set(matches.map((match) => Number(match.round_number)));

    for (let round = 1; round <= expectedRounds; round += 1) {
      if (!representedRounds.has(round)) {
        return false;
      }
    }
  }

  return matches.every((match) => match.status === "completed");
}

function deriveStageStatuses(data) {
  const phase = seasonPhaseFromStatus(data?.season?.status);
  const statuses = {
    registration: phase.type === "registration" ? "active" : "completed",
    qualifiers: "not_started",
    playoffs: "not_started"
  };

  if (phase.type === "qualifiers") {
    statuses.qualifiers = "active";
  }

  if (["playoffs", "grand_finals", "bracket_reset"].includes(phase.type)) {
    statuses.qualifiers = "completed";
    statuses.playoffs = "active";
  }

  if (phase.type === "season_conclusion") {
    statuses.qualifiers = "completed";
    statuses.playoffs = "completed";
  }

  const qualifierRounds = Number(data?.season?.qualifiers_rounds);
  if (stageIsComplete(
    data,
    "qualifiers",
    Number.isInteger(qualifierRounds) && qualifierRounds > 0 ? qualifierRounds : null
  )) {
    statuses.registration = "completed";
    statuses.qualifiers = "completed";
  }

  return statuses;
}

function stageStatusesEqual(left, right) {
  return ["registration", "qualifiers", "playoffs"].every(
    (stage) => left?.[stage] === right?.[stage]
  );
}

function reconcileSeasonDocument(data, status = data?.season?.status) {
  const format = data.season?.id === "s5" ? S5_COMPETITION : {};
  const competitionChanged = Object.entries(format).some(([key, value]) => data.season[key] !== value);
  const statusChanged = data?.season?.status !== status;
  const spreadsheetSyncEnabled = data?.season?.id === "s4"
    ? !data.season.roster_archive?.archived_at
    : data?.season?.spreadsheet_sync_enabled;
  const spreadsheetSyncChanged =
    data?.season?.spreadsheet_sync_enabled !== spreadsheetSyncEnabled;
  const season = {
    ...data.season,
    ...format,
    status,
    spreadsheet_sync_enabled: spreadsheetSyncEnabled
  };
  const stageStatuses = deriveStageStatuses({ ...data, season });

  if (
    !competitionChanged &&
    !statusChanged &&
    !spreadsheetSyncChanged &&
    stageStatusesEqual(season.stage_statuses, stageStatuses)
  ) {
    return { changed: false, season };
  }

  return {
    changed: true,
    season: {
      ...season,
      stage_statuses: stageStatuses
    }
  };
}

function isPlayoffTransactionPhase(data) {
  return ["playoffs", "grand_finals", "bracket_reset", "season_conclusion"].includes(
    seasonPhaseFromStatus(data?.season?.status).type
  );
}

function transactionsAllowedAfterRoundCommencement(match) {
  return match?.stage_type !== "season_conclusion";
}

module.exports = {
  deriveStageStatuses,
  isPlayoffTransactionPhase,
  reconcileSeasonDocument,
  seasonPhaseFromStatus,
  seasonStatusForMatch,
  seasonStatusKey,
  stageIsComplete,
  stageStatusesEqual,
  transactionsAllowedAfterRoundCommencement
};
