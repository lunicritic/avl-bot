const { createHash } = require("crypto");

const { assignmentDiscordId, getAssignment, getTeamById } = require("./data");
const {
  isSeasonFourPlayoffMatch,
  PLAYOFF_SCHEDULE_RESCHEDULED_FIELD
} = require("./playoff-format");

const PLAYOFF_SHEET_SYNC_JOB_TYPE = "playoff.sheet.sync";
const PLAYOFF_SHEET_SYNC_RETRY_MS = 30 * 1000;
const PLAYOFF_SCHEDULE_SYNC_TIMESTAMP_FIELD =
  "playoff_sheet_schedule_sync_timestamp";

function personUsername(data, discordId, fallback = null) {
  if (!discordId) {
    return fallback;
  }

  const person = (data.people || []).find(
    (candidate) => candidate.discord_id === discordId
  );

  return (
    person?.roblox_username ||
    fallback ||
    person?.display_name ||
    `Discord ${discordId}`
  );
}

function assignmentUsername(data, match, roleType) {
  const assignment = getAssignment(data, match.id, roleType);
  const discordId = assignmentDiscordId(data, assignment);
  return personUsername(data, discordId, assignment?.display_name || null);
}

function staffCell(names, completed) {
  const seen = new Set();
  const values = names.filter((name) => {
    if (!name) {
      return false;
    }

    const key = String(name).trim().toLowerCase();

    if (!key || seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });

  if (values.length > 0) {
    return values.join(", ");
  }

  return completed ? "N/A" : "-";
}

function playoffSheetRow(data, match) {
  if (!isSeasonFourPlayoffMatch(match)) {
    return null;
  }

  const result = (data.results || []).find(
    (candidate) => candidate.match_id === match.id
  );
  const completed = match.status === "completed" || Boolean(result);
  const teamA = getTeamById(data, match.team_a_id);
  const teamB = getTeamById(data, match.team_b_id);
  const playoffSeed = (teamId) => (data.seasonTeams || []).find(
    (seasonTeam) =>
      seasonTeam.season_id === match.season_id &&
      seasonTeam.team_id === teamId
  )?.playoff_seed ?? null;
  const row = {
    matchNumber: match.match_number,
    homeRank: playoffSeed(match.team_a_id),
    awayRank: playoffSeed(match.team_b_id),
    homeTeamName: teamA?.name || null,
    awayTeamName: teamB?.name || null,
    referees: staffCell([
      assignmentUsername(data, match, "main_referee"),
      assignmentUsername(data, match, "side_referee")
    ], completed),
    media: staffCell([
      assignmentUsername(data, match, "recorder"),
      assignmentUsername(data, match, "streamer")
    ], completed),
    statTracker: staffCell([
      personUsername(data, result?.stat_tracker_user_id)
    ], completed),
    scheduleRescheduled: Boolean(match[PLAYOFF_SCHEDULE_RESCHEDULED_FIELD]),
    vodUrl: result?.vod_url || null,
    statsUrl: result?.stats_url || null
  };

  if (result) {
    const idsFor = (side) => result[`${side}_user_ids`] ||
      [result[`${side}_user_id`]].filter(Boolean);
    const winners = idsFor("wmvp");
    const losers = idsFor("lmvp");
    const forfeitPlaceholder = String(result.quote || "").trim().toUpperCase() === "FF" &&
      winners.length === 1 && losers.length === 1 && winners[0] === losers[0] &&
      winners[0] === result.staff?.main_referee;
    const mvpText = (teamId) => {
      const ids = forfeitPlaceholder ? [] : result.winner_team_id === teamId ? winners : losers;
      return staffCell(ids.map((id) => personUsername(data, id)), true);
    };
    row.homeMvps = mvpText(match.team_a_id);
    row.awayMvps = mvpText(match.team_b_id);
    row.homeScores = Array.from({ length: 5 }, (_, index) =>
      result.sets?.[index]?.team_a_score ?? "-"
    );
    row.awayScores = Array.from({ length: 5 }, (_, index) =>
      result.sets?.[index]?.team_b_score ?? "-"
    );
  }

  const startTimestamp = Number(match.start_timestamp);

  if (
    Number.isInteger(startTimestamp) &&
    startTimestamp > 0 &&
    Number(match[PLAYOFF_SCHEDULE_SYNC_TIMESTAMP_FIELD]) === startTimestamp
  ) {
    row.timestampSeconds = startTimestamp;
  }

  return row;
}

function playoffSheetProjection(data, match) {
  const row = playoffSheetRow(data, match);

  if (!row) {
    return null;
  }

  const revision = createHash("sha256")
    .update(JSON.stringify(row))
    .digest("hex");

  return {
    jobId: `playoff-sheet-sync:${match.id}:${revision}`,
    matchId: match.id,
    revision,
    row
  };
}

function createPlayoffSheetSyncService(options) {
  const {
    loadData,
    updateMatch,
    flushDataStore,
    writePlayoffRows,
    ensureScheduledJob,
    claimDueJobs,
    completeJob,
    retryJobAfter,
    now = () => new Date(),
    useDatabaseClock = false,
    retryDelayMs = PLAYOFF_SHEET_SYNC_RETRY_MS
  } = options || {};

  for (const [name, dependency] of Object.entries({
    loadData,
    updateMatch,
    flushDataStore,
    writePlayoffRows,
    ensureScheduledJob,
    claimDueJobs,
    completeJob,
    retryJobAfter
  })) {
    if (typeof dependency !== "function") {
      throw new TypeError(`Playoff sheet sync requires ${name}.`);
    }
  }

  let processingQueue = Promise.resolve();

  function currentProjections(matchIds = null) {
    const data = loadData();
    const selectedIds = matchIds ? new Set(matchIds) : null;

    return (data.matches || [])
      .filter((match) => !selectedIds || selectedIds.has(match.id))
      .map((match) => playoffSheetProjection(data, match))
      .filter(Boolean);
  }

  async function persistScheduleIntents(matchIds) {
    const selectedIds = new Set(matchIds || []);
    const matches = (loadData().matches || []).filter(
      (match) => selectedIds.has(match.id) && isSeasonFourPlayoffMatch(match)
    );
    let changed = false;

    for (const match of matches) {
      const startTimestamp = Number(match.start_timestamp);

      if (!Number.isInteger(startTimestamp) || startTimestamp <= 0) {
        throw new Error(
          `Cannot queue playoff schedule sync for ${match.id} without a valid start time.`
        );
      }

      if (Number(match[PLAYOFF_SCHEDULE_SYNC_TIMESTAMP_FIELD]) !== startTimestamp) {
        updateMatch(match.id, {
          [PLAYOFF_SCHEDULE_SYNC_TIMESTAMP_FIELD]: startTimestamp
        });
        changed = true;
      }
    }

    if (changed) {
      await flushDataStore();
    }
  }

  async function ensureProjections(projections, dueAt = now()) {
    return Promise.all(
      projections.map((projection) =>
        ensureScheduledJob({
          id: projection.jobId,
          type: PLAYOFF_SHEET_SYNC_JOB_TYPE,
          dueAt,
          payload: {
            match_id: projection.matchId,
            revision: projection.revision
          }
        })
      )
    );
  }

  async function scheduleMatches(matchIds, scheduleOptions = {}) {
    const uniqueMatchIds = [...new Set((matchIds || []).filter(Boolean))];

    if (scheduleOptions.includeSchedule) {
      await persistScheduleIntents(uniqueMatchIds);
    }

    const projections = currentProjections(uniqueMatchIds);
    const jobs = await ensureProjections(projections, scheduleOptions.dueAt || now());

    return projections.map((projection, index) => ({
      ...projection,
      job: jobs[index]
    }));
  }

  async function reconcile() {
    const projections = currentProjections();
    await ensureProjections(projections);
    return projections.length;
  }

  async function processDueUnlocked(processAt) {
    const jobs = await claimDueJobs(
      PLAYOFF_SHEET_SYNC_JOB_TYPE,
      useDatabaseClock ? { limit: 100 } : { now: processAt, limit: 100 }
    );
    const data = loadData();
    const currentByMatchId = new Map(
      (data.matches || [])
        .map((match) => playoffSheetProjection(data, match))
        .filter(Boolean)
        .map((projection) => [projection.matchId, projection])
    );
    const currentJobs = [];

    for (const job of jobs) {
      const projection = currentByMatchId.get(job.payload.match_id);

      if (!projection || projection.revision !== job.payload.revision) {
        await completeJob(job.id, job.claimToken);

        if (projection) {
          await ensureProjections([projection]);
        }

        continue;
      }

      currentJobs.push({ job, projection });
    }

    if (currentJobs.length === 0) {
      return { processed: 0, failures: [] };
    }

    try {
      await writePlayoffRows(
        currentJobs.map(({ projection }) => projection.row)
      );

      for (const { job } of currentJobs) {
        await completeJob(job.id, job.claimToken);
      }

      return { processed: currentJobs.length, failures: [] };
    } catch (error) {
      const failures = [];

      for (const { job, projection } of currentJobs) {
        await retryJobAfter(job.id, job.claimToken, error, retryDelayMs);
        failures.push({
          jobId: job.id,
          matchId: projection.matchId,
          error
        });
      }

      return { processed: 0, failures };
    }
  }

  function processDue(processAt = now()) {
    const run = processingQueue
      .catch(() => {})
      .then(() => processDueUnlocked(processAt));

    processingQueue = run;
    return run;
  }

  async function syncMatches(matchIds, syncOptions = {}) {
    const scheduled = await scheduleMatches(matchIds, syncOptions);
    const targetJobIds = new Set(scheduled.map((item) => item.jobId));
    const result = await processDue(syncOptions.processAt || now());
    const failure = result.failures.find((item) => targetJobIds.has(item.jobId));

    if (failure) {
      return failure.error;
    }

    const deferred = scheduled.find(
      ({ job }) =>
        job?.status === "pending" &&
        job.lastError &&
        job.dueAt > (syncOptions.processAt || now())
    );

    return deferred
      ? new Error(`queued for retry: ${deferred.job.lastError}`)
      : null;
  }

  return {
    processDue,
    reconcile,
    scheduleMatches,
    syncMatches
  };
}

module.exports = {
  PLAYOFF_SCHEDULE_SYNC_TIMESTAMP_FIELD,
  PLAYOFF_SHEET_SYNC_JOB_TYPE,
  PLAYOFF_SHEET_SYNC_RETRY_MS,
  createPlayoffSheetSyncService,
  playoffSheetProjection,
  playoffSheetRow
};
