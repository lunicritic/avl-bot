const { loadData, loadState, saveState, upsertMatch } = require("./data");

const PLAYOFF_SPREADSHEET_URL =
  (process.env.S4_PLAYOFFS_URL || "https://example.invalid/configure/s4-playoffs-url");
const ANNOUNCEMENT_SPREADSHEET_URL =
  "https://example.invalid/league/resource-1";

function brisbaneTimestamp(year, month, day, hour, minute = 0) {
  return Math.floor(Date.UTC(year, month - 1, day, hour - 10, minute) / 1000);
}

function localTimeParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-AU", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).formatToParts(date);
  const lookup = {};

  for (const part of parts) {
    lookup[part.type] = part.value;
  }

  return {
    year: Number(lookup.year),
    month: Number(lookup.month),
    day: Number(lookup.day),
    weekday: lookup.weekday,
    hour: Number(lookup.hour),
    minute: Number(lookup.minute)
  };
}

function addDaysInTimeZone(parts, days, timeZone) {
  return localTimeParts(
    new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days, 12, 0)),
    timeZone
  );
}

function weekdayIndex(parts) {
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday);
}

function nextDaySevenAfter(timestampSeconds, season) {
  const timeZone = season.timezone || "Australia/Brisbane";
  const parts = localTimeParts(new Date(timestampSeconds * 1000), timeZone);
  const nextDay = addDaysInTimeZone(parts, 1, timeZone);
  return brisbaneTimestamp(nextDay.year, nextDay.month, nextDay.day, 7, 0);
}

function firstSaturdayAfter(timestampSeconds, season) {
  const timeZone = season.timezone || "Australia/Brisbane";
  let parts = localTimeParts(new Date(timestampSeconds * 1000), timeZone);

  for (let offset = 1; offset <= 8; offset += 1) {
    const candidate = addDaysInTimeZone(parts, offset, timeZone);

    if (weekdayIndex(candidate) === 6) {
      return candidate;
    }
  }

  return addDaysInTimeZone(parts, 7, timeZone);
}

function defaultScheduleSlotsAfter(sourceMatches, count, season) {
  const latestTimestamp = Math.max(
    0,
    ...sourceMatches
      .map((match) => Number(match.start_timestamp || 0))
      .filter(Boolean)
  );
  const startFrom = latestTimestamp || Math.floor(Date.now() / 1000);
  const saturday = firstSaturdayAfter(nextDaySevenAfter(startFrom, season), season);
  const sunday = addDaysInTimeZone(saturday, 1, season.timezone || "Australia/Brisbane");
  const rawSlots = [
    brisbaneTimestamp(saturday.year, saturday.month, saturday.day, 16, 0),
    brisbaneTimestamp(saturday.year, saturday.month, saturday.day, 19, 0),
    brisbaneTimestamp(sunday.year, sunday.month, sunday.day, 16, 0),
    brisbaneTimestamp(sunday.year, sunday.month, sunday.day, 19, 0)
  ];

  return rawSlots.slice(0, count);
}

function matchByNumber(data, stageType, roundNumber, matchNumber) {
  return data.matches.find(
    (match) =>
      match.season_id === data.season.id &&
      match.stage_type === stageType &&
      Number(match.round_number || 0) === roundNumber &&
      Number(match.match_number || 0) === matchNumber
  ) || null;
}

function roundMatches(data, stageType, roundNumber) {
  return data.matches
    .filter(
      (match) =>
        match.season_id === data.season.id &&
        match.stage_type === stageType &&
        Number(match.round_number || 0) === roundNumber
    )
    .sort(compareDisplayOrder);
}

function compareDisplayOrder(left, right) {
  const leftOrder = Number(left.display_order || left.match_number || 0);
  const rightOrder = Number(right.display_order || right.match_number || 0);

  if (leftOrder !== rightOrder) {
    return leftOrder - rightOrder;
  }

  return Number(left.match_number || 0) - Number(right.match_number || 0);
}

function isByeMatch(match) {
  return Boolean(
    match?.is_bye ||
      match?.status === "bye" ||
      (!match?.team_b_id && !match?.pending_team_a_label && !match?.pending_team_b_label)
  );
}

function isCompleted(match) {
  return Boolean(match?.status === "completed" && match?.winner_team_id && match?.loser_team_id);
}

function isRoundComplete(data, stageType, roundNumber) {
  const requiredMatches = roundMatches(data, stageType, roundNumber).filter((match) => !isByeMatch(match));
  const expectedMatchCount = stageType === "playoffs"
    ? ({ 1: 2, 2: 3, 3: 2 })[Number(roundNumber)]
    : stageType === "grand_finals"
      ? 1
      : null;

  return (
    requiredMatches.length > 0 &&
    (!expectedMatchCount || requiredMatches.length === expectedMatchCount) &&
    requiredMatches.every(isCompleted)
  );
}

function playoffRoundOneByeTeam(data, playoffSeed) {
  const byeMatch = roundMatches(data, "playoffs", 1).find(
    (match) =>
      isByeMatch(match) && Number(match.playoff_seed) === Number(playoffSeed)
  );

  if (byeMatch?.team_a_id) {
    return byeMatch.team_a_id;
  }

  return data.seasonTeams.find(
    (seasonTeam) =>
      seasonTeam.season_id === data.season.id &&
      Number(seasonTeam.playoff_seed) === Number(playoffSeed)
  )?.team_id || null;
}

function roundSourceLinks(data) {
  const match =
    roundMatches(data, "playoffs", 1).find((item) => item.round_spreadsheet_url) ||
    roundMatches(data, "playoffs", 1)[0] ||
    {};

  return {
    spreadsheet_url: match.spreadsheet_url || PLAYOFF_SPREADSHEET_URL,
    round_spreadsheet_url: match.round_spreadsheet_url || PLAYOFF_SPREADSHEET_URL,
    announcement_spreadsheet_url:
      match.announcement_spreadsheet_url || data.season.spreadsheet_url || ANNOUNCEMENT_SPREADSHEET_URL
  };
}

function referenceFor(data, stageType, roundNumber, matchNumber) {
  const seasonCode = String(data.season.id || "season").toUpperCase();
  const stageCode = stageType === "grand_finals" ? "GF" : "P";
  return `${seasonCode}-${stageCode}-R${roundNumber}-M${matchNumber}`;
}

function stageLabelAlias(stageType, roundNumber, matchNumber) {
  if (stageType === "grand_finals") {
    return roundNumber > 1 ? `Grand Finals II Match ${matchNumber}` : `Grand Finals Match ${matchNumber}`;
  }

  return `Round ${roundNumber} Playoffs Match ${matchNumber}`;
}

function generatedMatch(data, fields) {
  const referenceId = fields.reference_id || referenceFor(data, fields.stage_type, fields.round_number, fields.match_number);
  const links = roundSourceLinks(data);
  return {
    id: fields.id,
    reference_id: referenceId,
    aliases: [referenceId, stageLabelAlias(fields.stage_type, fields.round_number, fields.match_number), `Match ${fields.match_number}`],
    season_id: data.season.id,
    competition_phase: "playoffs",
    series_type: fields.series_type || "BO5",
    status: fields.status || "scheduled",
    show_bo5_notice: fields.show_bo5_notice,
    auto_generated: true,
    ...links,
    ...fields
  };
}

function matchChanged(existing, next) {
  if (!existing) {
    return true;
  }

  const merged = {
    ...existing,
    ...next
  };
  const keys = new Set([
    ...Object.keys(existing),
    ...Object.keys(merged)
  ]);
  keys.delete("updated_at");

  for (const key of keys) {
    if (JSON.stringify(existing[key] ?? null) !== JSON.stringify(merged[key] ?? null)) {
      return true;
    }
  }

  return false;
}

function upsertGeneratedMatch(data, fields) {
  const existing = data.matches.find((match) => match.id === fields.id) || null;
  const next = generatedMatch(data, fields);

  if (existing?.start_timestamp) {
    next.start_timestamp = existing.start_timestamp;
  }

  if (existing?.status === "completed") {
    next.status = existing.status;
    next.winner_team_id = existing.winner_team_id;
    next.loser_team_id = existing.loser_team_id;
    next.completed_at = existing.completed_at;
  }

  if (!matchChanged(existing, next)) {
    return false;
  }

  upsertMatch(fields.id, next);
  return true;
}

function ensureRoundTwo(data) {
  const matchOne = matchByNumber(data, "playoffs", 1, 1);
  const matchTwo = matchByNumber(data, "playoffs", 1, 2);

  if (!isCompleted(matchOne) && !isCompleted(matchTwo)) {
    return false;
  }

  const seedFiveTeam = playoffRoundOneByeTeam(data, 5);
  const seedSixTeam = playoffRoundOneByeTeam(data, 6);
  const slots = defaultScheduleSlotsAfter(roundMatches(data, "playoffs", 1), 3, data.season);

  let changed = false;

  if (isCompleted(matchOne) && isCompleted(matchTwo)) {
    changed = upsertGeneratedMatch(data, {
      id: `${data.season.id}-p-r2-m3`,
      stage_type: "playoffs",
      round_number: 2,
      title_round_number: 2,
      match_number: 3,
      display_order: 1,
      subtitle: "Winners Finals 🏆",
      team_a_id: matchOne.winner_team_id,
      team_b_id: matchTwo.winner_team_id,
      start_timestamp: slots[0] || null,
      playoff_sheet_anchor: "M17"
    }) || changed;
  }

  if (isCompleted(matchOne)) {
    changed = upsertGeneratedMatch(data, {
      id: `${data.season.id}-p-r2-m4`,
      stage_type: "playoffs",
      round_number: 2,
      title_round_number: 1,
      match_number: 4,
      display_order: 2,
      subtitle: "Losers Round 1",
      series_type: "BO3",
      show_bo5_notice: false,
      team_a_id: seedFiveTeam,
      pending_team_a_label: seedFiveTeam ? null : "Playoff Seed 5",
      team_b_id: matchOne.loser_team_id,
      start_timestamp: slots[1] || null,
      playoff_sheet_anchor: "B36"
    }) || changed;
  }

  if (isCompleted(matchTwo)) {
    changed = upsertGeneratedMatch(data, {
      id: `${data.season.id}-p-r2-m5`,
      stage_type: "playoffs",
      round_number: 2,
      title_round_number: 1,
      match_number: 5,
      display_order: 3,
      subtitle: "Losers Round 1",
      series_type: "BO3",
      show_bo5_notice: false,
      team_a_id: seedSixTeam,
      pending_team_a_label: seedSixTeam ? null : "Playoff Seed 6",
      team_b_id: matchTwo.loser_team_id,
      start_timestamp: slots[2] || null,
      playoff_sheet_anchor: "B46"
    }) || changed;
  }

  return changed;
}

function ensureRoundThree(data) {
  const winnersFinal = matchByNumber(data, "playoffs", 2, 3);
  const losersMatchFour = matchByNumber(data, "playoffs", 2, 4);
  const losersMatchFive = matchByNumber(data, "playoffs", 2, 5);

  if (!isCompleted(winnersFinal) && !isCompleted(losersMatchFour) && !isCompleted(losersMatchFive)) {
    return false;
  }

  const losersSemi = matchByNumber(data, "playoffs", 3, 6);
  const slots = defaultScheduleSlotsAfter(roundMatches(data, "playoffs", 2), 2, data.season);
  const losersSemiWinner = isCompleted(losersSemi) ? losersSemi.winner_team_id : null;

  let changed = false;

  if (isCompleted(winnersFinal)) {
    changed = upsertGeneratedMatch(data, {
      id: `${data.season.id}-p-r3-bye-m3-winner`,
      reference_id: `${String(data.season.id).toUpperCase()}-P-R3-BYE-M3-WINNER`,
      aliases: [`${String(data.season.id).toUpperCase()}-P-R3-BYE-M3-WINNER`, "Winner of M3 Bye"],
      stage_type: "playoffs",
      round_number: 3,
      title_round_number: 3,
      match_number: 1,
      display_order: 1,
      subtitle: "Winners Bracket 🏆",
      team_a_id: winnersFinal.winner_team_id,
      team_b_id: null,
      start_timestamp: null,
      status: "bye",
      is_bye: true,
      omit_match_number: true,
      show_bo5_notice: false
    }) || changed;

    changed = upsertGeneratedMatch(data, {
      id: `${data.season.id}-p-r3-m7`,
      stage_type: "playoffs",
      round_number: 3,
      title_round_number: 3,
      match_number: 7,
      display_order: 3,
      subtitle: "Losers Finals",
      team_a_id: winnersFinal.loser_team_id,
      team_b_id: losersSemiWinner,
      pending_team_b_label: losersSemiWinner ? null : "Winner of M6",
      start_timestamp: slots[1] || null,
      status: losersSemiWinner ? "scheduled" : "pending",
      playoff_sheet_anchor: "X36"
    }) || changed;
  }

  if (isCompleted(losersMatchFour) && isCompleted(losersMatchFive)) {
    changed = upsertGeneratedMatch(data, {
      id: `${data.season.id}-p-r3-m6`,
      stage_type: "playoffs",
      round_number: 3,
      title_round_number: 2,
      match_number: 6,
      display_order: 2,
      subtitle: "Losers Semi-Finals",
      team_a_id: losersMatchFour.winner_team_id,
      team_b_id: losersMatchFive.winner_team_id,
      start_timestamp: slots[0] || null,
      playoff_sheet_anchor: "M41"
    }) || changed;
  }

  return changed;
}

function ensureGrandFinals(data) {
  const winnersFinal = matchByNumber(data, "playoffs", 2, 3);
  const losersFinal = matchByNumber(data, "playoffs", 3, 7);

  if (!isCompleted(winnersFinal)) {
    return false;
  }

  const slots = defaultScheduleSlotsAfter(roundMatches(data, "playoffs", 3), 1, data.season);

  return upsertGeneratedMatch(data, {
    id: `${data.season.id}-gf-r1-m8`,
    reference_id: `${String(data.season.id).toUpperCase()}-GF-R1-M8`,
    aliases: [`${String(data.season.id).toUpperCase()}-GF-R1-M8`, "Grand Finals Match 8", "Match 8"],
    stage_type: "grand_finals",
    round_number: 1,
    match_number: 8,
    display_order: 1,
    subtitle: "GRAND FINALS 🏆",
    team_a_id: winnersFinal.winner_team_id,
    team_b_id: isCompleted(losersFinal) ? losersFinal.winner_team_id : null,
    pending_team_b_label: isCompleted(losersFinal) ? null : "Winner of M7",
    start_timestamp: slots[0] || null,
    status: isCompleted(losersFinal) ? "scheduled" : "pending",
    playoff_sheet_anchor: "X17"
  });
}

function ensureGrandFinalsReset(data) {
  const winnersFinal = matchByNumber(data, "playoffs", 2, 3);
  const grandFinals = matchByNumber(data, "grand_finals", 1, 8);

  if (!isCompleted(winnersFinal) || !isCompleted(grandFinals)) {
    return false;
  }

  if (grandFinals.winner_team_id === winnersFinal.winner_team_id) {
    return false;
  }

  const slots = defaultScheduleSlotsAfter(roundMatches(data, "grand_finals", 1), 1, data.season);

  return upsertGeneratedMatch(data, {
    id: `${data.season.id}-gf-r2-m9`,
    reference_id: `${String(data.season.id).toUpperCase()}-GF-R2-M9`,
    aliases: [`${String(data.season.id).toUpperCase()}-GF-R2-M9`, "Grand Finals II Match 9", "Bracket Reset", "Match 9"],
    stage_type: "grand_finals",
    round_number: 2,
    match_number: 9,
    display_order: 1,
    subtitle: "GRAND FINALS: BRACKET RESET 🔥",
    team_a_id: grandFinals.winner_team_id,
    team_b_id: grandFinals.loser_team_id,
    start_timestamp: slots[0] || null,
    playoff_sheet_anchor: "AI22"
  });
}

function syncPlayoffBracket() {
  let changed = false;
  let data = loadData();
  // Season V has a confirmed cut but its bracket progression still needs a league ruling.
  if (data.season.id === "s5") return false;

  changed = ensureRoundTwo(data) || changed;
  data = loadData();
  changed = ensureRoundThree(data) || changed;
  data = loadData();
  changed = ensureGrandFinals(data) || changed;
  data = loadData();
  changed = ensureGrandFinalsReset(data) || changed;

  return changed;
}

function nextRoundAfter(data, stageType, roundNumber) {
  if (data.season.id === "s5" && ["playoffs", "grand_finals"].includes(stageType)) return null;
  if (stageType === "qualifiers" && roundNumber < Number(data.season.qualifiers_rounds || 3)) {
    return { stage_type: "qualifiers", round_number: roundNumber + 1 };
  }

  if (stageType === "qualifiers" && roundNumber === Number(data.season.qualifiers_rounds || 3)) {
    return { stage_type: "playoffs", round_number: 1 };
  }

  if (stageType === "playoffs" && roundNumber === 1) {
    return { stage_type: "playoffs", round_number: 2 };
  }

  if (stageType === "playoffs" && roundNumber === 2) {
    return { stage_type: "playoffs", round_number: 3 };
  }

  if (stageType === "playoffs" && roundNumber === 3) {
    return { stage_type: "grand_finals", round_number: 1 };
  }

  if (stageType === "grand_finals" && roundNumber === 1 && roundMatches(data, "grand_finals", 2).length > 0) {
    const winnersFinal = matchByNumber(data, "playoffs", 2, 3);
    const grandFinals = matchByNumber(data, "grand_finals", 1, 8);

    if (isCompleted(winnersFinal) && isCompleted(grandFinals) && grandFinals.winner_team_id !== winnersFinal.winner_team_id) {
      return { stage_type: "grand_finals", round_number: 2 };
    }
  }

  return null;
}

function roundKey(stageType, roundNumber) {
  return `${stageType}:r${roundNumber}`;
}

function jobKey(type, target, seasonId) {
  return `${seasonId}:${type}:${roundKey(target.stage_type, target.round_number)}`;
}

function upsertAutoJob(state, job) {
  const jobs = state.playoff_auto.jobs;
  const index = jobs.findIndex((item) => item.key === job.key);

  if (index < 0) {
    jobs.push(job);
  }
}

function schedulePlayoffAutoAfterResult(matchId, now = new Date()) {
  syncPlayoffBracket();

  const data = loadData();
  const match = data.matches.find(
    (item) => item.id === matchId && item.season_id === data.season.id
  );

  if (!match || !["qualifiers", "playoffs", "grand_finals"].includes(match.stage_type)) {
    return null;
  }

  if (!isRoundComplete(data, match.stage_type, match.round_number)) {
    return null;
  }

  const target = nextRoundAfter(data, match.stage_type, match.round_number);

  if (!target) {
    return null;
  }

  const state = loadState();
  const nowMs = now.getTime();

  upsertAutoJob(state, {
    key: jobKey("release_reminder", target, data.season.id),
    season_id: data.season.id,
    type: "release_reminder",
    stage_type: target.stage_type,
    round_number: target.round_number,
    source_stage_type: match.stage_type,
    source_round_number: match.round_number,
    run_at: new Date(nowMs).toISOString(),
    status: "pending",
    created_at: new Date(nowMs).toISOString()
  });

  saveState(state);
  return target;
}

function getDuePlayoffAutoJobs(now = new Date()) {
  const nowMs = now.getTime();
  const seasonId = loadData().season.id;
  return loadState().playoff_auto.jobs
    .filter(
      (job) =>
        job.season_id === seasonId &&
        job.type === "release_reminder" &&
        job.status === "pending" &&
        Date.parse(job.run_at) <= nowMs
    )
    .sort((left, right) => Date.parse(left.run_at) - Date.parse(right.run_at));
}

function retireAutomatedPlayoffPublicationJobs() {
  const state = loadState();
  let changed = false;

  state.playoff_auto.jobs = state.playoff_auto.jobs.map((job) => {
    if (!["headers", "commence"].includes(job.type) || job.status !== "pending") {
      return job;
    }

    changed = true;
    return {
      ...job,
      status: "cancelled",
      cancelled_at: new Date().toISOString(),
      cancellation_reason: "Round publication now requires manual commencement."
    };
  });

  if (changed) {
    saveState(state);
  }

  return changed;
}

function completeRoundReleaseReminder(target) {
  const state = loadState();
  const key = jobKey("release_reminder", target, loadData().season.id);
  const job = state.playoff_auto.jobs.find((item) => item.key === key);

  if (!job || job.status === "done") {
    return job || null;
  }

  job.status = "done";
  job.completed_at = new Date().toISOString();
  job.updated_at = job.completed_at;
  saveState(state);
  return job;
}

function markPlayoffAutoJob(key, status, extra = {}) {
  const state = loadState();
  const index = state.playoff_auto.jobs.findIndex((job) => job.key === key);

  if (index < 0) {
    return null;
  }

  state.playoff_auto.jobs[index] = {
    ...state.playoff_auto.jobs[index],
    ...extra,
    status,
    updated_at: new Date().toISOString()
  };
  saveState(state);
  return state.playoff_auto.jobs[index];
}

module.exports = {
  compareDisplayOrder,
  completeRoundReleaseReminder,
  getDuePlayoffAutoJobs,
  isRoundComplete,
  markPlayoffAutoJob,
  roundMatches,
  retireAutomatedPlayoffPublicationJobs,
  schedulePlayoffAutoAfterResult,
  syncPlayoffBracket
};
