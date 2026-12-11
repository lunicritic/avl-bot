const RESULT_BUILDER_START_JOB_TYPE = "result-builder.start";
const RESULT_BUILDER_LINK_JOB_TYPE = "result-builder.link-release";
const RESULT_BUILDER_COMMENCE_JOB_TYPE = "result-builder.commence";
const RESULT_BUILDER_HIDE_JOB_TYPE = "result-builder.hide";
const RESULT_BUILDER_PREFLIGHT_HIDE_JOB_TYPE = "result-builder.preflight-hide";
const RESULT_BUILDER_START_LEAD_MS = 30 * 60 * 1000;
const RESULT_BUILDER_LINK_LEAD_MS = 10 * 60 * 1000;
const RESULT_BUILDER_LINK_REMINDER_MS = 10 * 60 * 1000;
const RESULT_BUILDER_HIDE_DELAY_MS = 5 * 60 * 1000;

const ACTIVE_RESULT_BUILDER_STATUSES = new Set([
  "awaiting_officials_confirmation",
  "awaiting_officials_edit",
  "awaiting_preflight_link",
  "preflight_confirmed",
  "awaiting_match_link",
  "awaiting_setup_start",
  "awaiting_initial_link",
  "awaiting_autohotkey",
  "awaiting_setup_macro",
  "awaiting_manual_setup",
  "awaiting_setup_commands",
  "awaiting_map_cleanup",
  "awaiting_sub_box_one",
  "awaiting_sub_box_two",
  "awaiting_recorder_gameplay_checks",
  "awaiting_recorder_graphics_checks",
  "awaiting_recorder_lighting_checks",
  "awaiting_setup_confirmation",
  "awaiting_link",
  "ready",
  "awaiting_score",
  "awaiting_captain_link",
  "awaiting_mvps",
  "awaiting_quote",
  "awaiting_result_preview",
  "completed"
]);

function resultBuilderJobId(type, matchId) {
  if (!String(matchId || "").trim()) {
    throw new TypeError("A result-builder job requires a match ID.");
  }

  const labels = {
    [RESULT_BUILDER_START_JOB_TYPE]: "start",
    [RESULT_BUILDER_LINK_JOB_TYPE]: "link",
    [RESULT_BUILDER_COMMENCE_JOB_TYPE]: "commence",
    [RESULT_BUILDER_HIDE_JOB_TYPE]: "hide",
    [RESULT_BUILDER_PREFLIGHT_HIDE_JOB_TYPE]: "preflight-hide"
  };
  const label = labels[type];

  if (!label) {
    throw new Error(`Unsupported result-builder job type: ${type}`);
  }

  return `result-builder:${label}:${matchId}`;
}

function enabledResultBuilderMatches(data, enabledMatchIds = null) {
  const enabled = Array.isArray(enabledMatchIds) && enabledMatchIds.length > 0
    ? new Set(enabledMatchIds.map(String))
    : null;

  return (data?.matches || []).filter((match) =>
    (!enabled || enabled.has(String(match.id))) &&
    match.season_id === data?.season?.id &&
    match.status === "scheduled" &&
    match.start_timestamp != null &&
    Number.isFinite(Number(match.start_timestamp)) &&
    match.team_a_id &&
    match.team_b_id
  );
}

function resultBuilderSchedule(data, enabledMatchIds = null) {
  return enabledResultBuilderMatches(data, enabledMatchIds).flatMap((match) => {
    const startMs = Number(match.start_timestamp) * 1000;
    const payload = {
      match_id: match.id,
      season_id: match.season_id,
      scheduled_start_timestamp: Number(match.start_timestamp)
    };

    return [
      {
        id: resultBuilderJobId(RESULT_BUILDER_START_JOB_TYPE, match.id),
        type: RESULT_BUILDER_START_JOB_TYPE,
        dueAt: new Date(startMs - RESULT_BUILDER_START_LEAD_MS),
        payload,
        maxAttempts: null
      },
      {
        id: resultBuilderJobId(RESULT_BUILDER_LINK_JOB_TYPE, match.id),
        type: RESULT_BUILDER_LINK_JOB_TYPE,
        dueAt: new Date(startMs - RESULT_BUILDER_LINK_LEAD_MS),
        payload,
        maxAttempts: null
      },
      {
        id: resultBuilderJobId(RESULT_BUILDER_COMMENCE_JOB_TYPE, match.id),
        type: RESULT_BUILDER_COMMENCE_JOB_TYPE,
        dueAt: new Date(startMs),
        payload,
        maxAttempts: null
      }
    ];
  });
}

function normaliseResultBuilders(value) {
  return Array.isArray(value)
    ? value.filter((builder) => builder && typeof builder === "object" && builder.match_id)
    : [];
}

function resultBuilderForMatch(state, matchId) {
  return normaliseResultBuilders(state?.result_builders).find(
    (builder) => builder.match_id === matchId
  ) || null;
}

function activeResultBuilder(state) {
  return activeResultBuilders(state)[0] || null;
}

function activeResultBuilders(state) {
  return normaliseResultBuilders(state?.result_builders).filter(
    (builder) => ACTIVE_RESULT_BUILDER_STATUSES.has(builder.status)
  );
}

function resultBuilderRoute(resultBuilderConfig, matchId, slotIndex = null) {
  const slots = Array.isArray(resultBuilderConfig?.slots)
    ? resultBuilderConfig.slots
    : [];
  const selectedSlot = Number.isInteger(Number(slotIndex)) && Number(slotIndex) > 0
    ? slots[Number(slotIndex) - 1]
    : null;

  if (selectedSlot) {
    return {
      key: selectedSlot.key || `slot${Number(slotIndex)}`,
      slotIndex: Number(slotIndex),
      officialsChannelKind: selectedSlot.officialsChannelKind,
      matchLinksChannelKind: selectedSlot.matchLinksChannelKind,
      matchLinksWebhookKind: selectedSlot.matchLinksWebhookKind || null
    };
  }

  const secondaryMatchIds = new Set(
    (resultBuilderConfig?.secondaryMatchIds || []).map(String)
  );
  const secondary = secondaryMatchIds.has(String(matchId || ""));
  return {
    key: secondary ? "secondary" : "primary",
    slotIndex: secondary ? 2 : 1,
    officialsChannelKind: secondary ? "resultBuilder2" : "resultBuilder",
    matchLinksChannelKind: secondary ? "matchLinks2" : "matchLinks",
    matchLinksWebhookKind: secondary ? "matchLinks2" : "matchLinks"
  };
}

function upsertResultBuilderRecord(state, record) {
  if (!record?.match_id) {
    throw new TypeError("A result-builder record requires match_id.");
  }

  const builders = normaliseResultBuilders(state?.result_builders);
  const index = builders.findIndex((builder) => builder.match_id === record.match_id);
  const next = {
    ...(index >= 0 ? builders[index] : {}),
    ...record,
    updated_at: record.updated_at || new Date().toISOString()
  };
  const resultBuilders = [...builders];

  if (index >= 0) {
    resultBuilders[index] = next;
  } else {
    resultBuilders.push(next);
  }

  return { ...state, result_builders: resultBuilders };
}

function parseBuilderSetScore(rawValue) {
  const match = /^(\d{1,3})\s*[-:]\s*(\d{1,3})$/.exec(String(rawValue || "").trim());

  if (!match) {
    throw new Error("Enter the score as team A - team B, for example `25 - 19`.");
  }

  return {
    team_a_score: Number(match[1]),
    team_b_score: Number(match[2])
  };
}

function builderSetWins(sets) {
  return (sets || []).reduce(
    (wins, set) => ({
      teamA: wins.teamA + (set.team_a_score > set.team_b_score ? 1 : 0),
      teamB: wins.teamB + (set.team_b_score > set.team_a_score ? 1 : 0)
    }),
    { teamA: 0, teamB: 0 }
  );
}

function resultBuilderWinnerDecided(seriesType, sets) {
  const match = /^BO(\d+)$/i.exec(String(seriesType || ""));
  const maxSets = match ? Number(match[1]) : 3;
  const needed = Math.floor(maxSets / 2) + 1;
  const wins = builderSetWins(sets);
  return wins.teamA >= needed || wins.teamB >= needed;
}

module.exports = {
  ACTIVE_RESULT_BUILDER_STATUSES,
  RESULT_BUILDER_COMMENCE_JOB_TYPE,
  RESULT_BUILDER_HIDE_DELAY_MS,
  RESULT_BUILDER_HIDE_JOB_TYPE,
  RESULT_BUILDER_LINK_JOB_TYPE,
  RESULT_BUILDER_LINK_REMINDER_MS,
  RESULT_BUILDER_PREFLIGHT_HIDE_JOB_TYPE,
  RESULT_BUILDER_START_JOB_TYPE,
  activeResultBuilder,
  activeResultBuilders,
  builderSetWins,
  enabledResultBuilderMatches,
  normaliseResultBuilders,
  parseBuilderSetScore,
  resultBuilderForMatch,
  resultBuilderJobId,
  resultBuilderRoute,
  resultBuilderSchedule,
  resultBuilderWinnerDecided,
  upsertResultBuilderRecord
};
