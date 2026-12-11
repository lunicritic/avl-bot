const { logger: console } = require('./safe-logger');
const { createHash } = require("crypto");
const { nextSheetImageRefreshAt } = require("./sheet-image-refresh");
const { createKeyedMutex } = require("./keyed-mutex");

const JOB_TYPE = "season-five.sheets.sync";

function sheetRevision(data, now = Date.now()) {
  const seasonTeams = data.seasonTeams.filter((team) => team.season_id === "s5");
  const ids = new Set(seasonTeams.map((team) => team.team_id));
  const roster = data.rosterMemberships.filter((entry) => entry.season_id === "s5");
  const people = new Set(roster.map((entry) => entry.person_id));
  return createHash("sha256").update(JSON.stringify({
    formatVersion: 9,
    profileRevision: data.state?.s5_profile_revision || 0,
    seasonTeams, teams: data.teams.filter((team) => ids.has(team.id)), roster,
    people: data.people.filter((person) => people.has(person.id)),
    // Refresh signed image URLs even when the roster has not changed.
    refresh: Math.floor(now / (60 * 60 * 1000))
  }, (_key, value) => {
    // PostgreSQL jsonb can return object keys in a different order.
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
  })).digest("hex");
}

function createSeasonFiveSheetSync(options) {
  const { loadData, loadState, saveState, flushDataStore, ensureScheduledJob,
    claimDueJobs, completeJob, retryJobAfter, writeSheets } = options;
  const now = options.now || (() => Date.now());
  const serializeState = options.serializeState || ((task) => task());
  const mutex = createKeyedMutex();
  let startupRefresh = true;

  async function reconcile() {
    if (loadData().season.id !== "s5") return;
    const revision = sheetRevision(loadData(), now());
    let state = loadState().s5_sheet_sync || {};
    const refreshDue = startupRefresh || !state.next_refresh_at || Date.parse(state.next_refresh_at) <= now();
    if (state.revision !== revision || (refreshDue && state.applied_generation === state.generation)) {
      state = { ...state, revision, generation: (state.generation || 0) + 1 };
      saveState({ ...loadState(), s5_sheet_sync: state });
    }
    // Persist the source and intent before any external writes. Reconciliation
    // recreates the job if a crash occurs between this flush and enqueue.
    await flushDataStore();
    startupRefresh = false;
    if (state.applied_generation === state.generation) return;
    await ensureScheduledJob({ id: `s5-sheets:${state.generation}`, type: JOB_TYPE,
      dueAt: new Date(now()), payload: { generation: state.generation } });
  }

  async function processDue() {
    const jobs = await claimDueJobs(JOB_TYPE, options.useDatabaseClock
      ? { limit: 100 } : { limit: 100, now: new Date(now()) });
    if (!jobs.length) return;
    const target = loadState().s5_sheet_sync || {};
    try {
      if (loadData().season.id === "s5" && target.generation !== target.applied_generation) {
        // Always write current authority, never a stale job's roster snapshot.
        const result = await writeSheets();
        const nextRefreshAt = new Date(nextSheetImageRefreshAt(result?.imageUrls, now())).toISOString();
        await serializeState(async () => {
          saveState({ ...loadState(), s5_sheet_sync: { ...loadState().s5_sheet_sync,
            applied_generation: target.generation, last_success_at: new Date(now()).toISOString(),
            next_refresh_at: nextRefreshAt, last_error: null } });
          await flushDataStore();
        });
        console.log(`Season V sheet images refreshed; next refresh due ${nextRefreshAt}.`);
      }
      for (const job of jobs) await completeJob(job.id, job.claimToken);
    } catch (error) {
      for (const job of jobs) await retryJobAfter(job.id, job.claimToken, error, 30000);
      await serializeState(async () => {
        saveState({ ...loadState(), s5_sheet_sync: { ...loadState().s5_sheet_sync, last_error: error.message } });
        await flushDataStore();
      });
      throw error;
    }
  }

  return {
    reconcile: () => mutex.run("sheets", reconcile),
    processDue: () => mutex.run("sheets", processDue)
  };
}

module.exports = { createSeasonFiveSheetSync, sheetRevision, JOB_TYPE };
