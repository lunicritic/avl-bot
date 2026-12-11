const { createHash } = require("crypto");

const {
  buildQualifierStaffValues,
  isSeasonFourQualifierMatch,
  QUALIFIER_SCHEDULE_RESCHEDULED_FIELD
} = require("./qualifiers");

const QUALIFIER_SHEET_SYNC_JOB_TYPE = "qualifier.sheet.sync";
const QUALIFIER_SHEET_SYNC_RETRY_MS = 30 * 1000;
const QUALIFIER_SCHEDULE_SYNC_TIMESTAMP_FIELD =
  "qualifier_sheet_schedule_sync_timestamp";

function qualifierSheetRow(data, match) {
  if (!isSeasonFourQualifierMatch(match)) {
    return null;
  }

  const result = (data.results || []).find(
    (candidate) => candidate.match_id === match.id
  );
  const row = {
    roundNumber: match.round_number,
    matchNumber: match.match_number,
    staffValues: buildQualifierStaffValues(data, match),
    scheduleRescheduled: Boolean(match[QUALIFIER_SCHEDULE_RESCHEDULED_FIELD])
  };

  if (result) {
    row.scoreValues = Array.from({ length: 3 }, (_, index) => {
      const set = result.sets?.[index];

      if (!set) {
        return { value: "-", color: "#162039" };
      }

      const teamAWonSet = Number(set.team_a_score) > Number(set.team_b_score);
      const setWinnerTeamId = teamAWonSet ? match.team_a_id : match.team_b_id;

      return {
        value: `${set.team_a_score} - ${set.team_b_score}`,
        color: setWinnerTeamId === result.winner_team_id ? "#E5EDFF" : "#89A0CF"
      };
    });
  }
  const startTimestamp = Number(match.start_timestamp);
  const scheduleSyncTimestamp = Number(
    match[QUALIFIER_SCHEDULE_SYNC_TIMESTAMP_FIELD]
  );

  if (
    Number.isInteger(startTimestamp) &&
    startTimestamp > 0 &&
    scheduleSyncTimestamp === startTimestamp
  ) {
    row.timestampSeconds = startTimestamp;
  }

  return row;
}

function qualifierSheetProjection(data, match) {
  const row = qualifierSheetRow(data, match);

  if (!row) {
    return null;
  }

  const revision = createHash("sha256")
    .update(JSON.stringify(row))
    .digest("hex");

  return {
    jobId: `qualifier-sheet-sync:${match.id}:${revision}`,
    matchId: match.id,
    revision,
    row
  };
}

function createQualifierSheetSyncService(options) {
  const {
    loadData,
    updateMatch,
    flushDataStore,
    writeQualifierRows,
    ensureScheduledJob,
    claimDueJobs,
    completeJob,
    retryJobAfter,
    now = () => new Date(),
    useDatabaseClock = false,
    retryDelayMs = QUALIFIER_SHEET_SYNC_RETRY_MS
  } = options || {};

  for (const [name, dependency] of Object.entries({
    loadData,
    updateMatch,
    flushDataStore,
    writeQualifierRows,
    ensureScheduledJob,
    claimDueJobs,
    completeJob,
    retryJobAfter
  })) {
    if (typeof dependency !== "function") {
      throw new TypeError(`Qualifier sheet sync requires ${name}.`);
    }
  }

  let processingQueue = Promise.resolve();

  function currentProjections(matchIds = null) {
    const data = loadData();
    const selectedIds = matchIds ? new Set(matchIds) : null;

    return (data.matches || [])
      .filter((match) => !selectedIds || selectedIds.has(match.id))
      .map((match) => qualifierSheetProjection(data, match))
      .filter(Boolean);
  }

  async function persistScheduleIntents(matchIds) {
    const selectedIds = new Set(matchIds || []);
    const matches = (loadData().matches || []).filter(
      (match) =>
      selectedIds.has(match.id) && isSeasonFourQualifierMatch(match)
    );
    let changed = false;

    for (const match of matches) {
      const startTimestamp = Number(match.start_timestamp);

      if (!Number.isInteger(startTimestamp) || startTimestamp <= 0) {
        throw new Error(
          `Cannot queue qualifier schedule sync for ${match.id} without a valid start time.`
        );
      }

      if (
        Number(match[QUALIFIER_SCHEDULE_SYNC_TIMESTAMP_FIELD]) !== startTimestamp
      ) {
        updateMatch(match.id, {
          [QUALIFIER_SCHEDULE_SYNC_TIMESTAMP_FIELD]: startTimestamp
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
          type: QUALIFIER_SHEET_SYNC_JOB_TYPE,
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
      QUALIFIER_SHEET_SYNC_JOB_TYPE,
      useDatabaseClock
        ? { limit: 100 }
        : { now: processAt, limit: 100 }
    );
    const data = loadData();
    const currentByMatchId = new Map(
      (data.matches || [])
        .map((match) => qualifierSheetProjection(data, match))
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
      await writeQualifierRows(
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
  QUALIFIER_SCHEDULE_SYNC_TIMESTAMP_FIELD,
  QUALIFIER_SHEET_SYNC_JOB_TYPE,
  QUALIFIER_SHEET_SYNC_RETRY_MS,
  createQualifierSheetSyncService,
  qualifierSheetProjection,
  qualifierSheetRow
};
