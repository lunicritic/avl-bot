const assert = require("assert");

process.env.DATA_BACKEND = "json";

const {
  claimDueJobs,
  clearMemoryJobs,
  completeJob,
  ensureScheduledJob,
  retryJobAfter
} = require("../src/job-store");
const {
  QUALIFIER_SCHEDULE_SYNC_TIMESTAMP_FIELD,
  createQualifierSheetSyncService,
  qualifierSheetProjection
} = require("../src/qualifier-sheet-sync");
const {
  buildSeasonFourQualifierFormatRequests,
  buildSeasonFourQualifierValueUpdates
} = require("../src/sheets");

function fixtureData() {
  return {
    matches: [
      {
        id: "s4-q-r1-m1",
        season_id: "s4",
        stage_type: "qualifiers",
        round_number: 1,
        match_number: 1,
        start_timestamp: 1786240800
      }
    ],
    assignments: [
      {
        match_id: "s4-q-r1-m1",
        role_type: "main_referee",
        person_id: "person_ref"
      }
    ],
    people: [
      {
        id: "person_ref",
        discord_id: "100",
        roblox_username: "OriginalRef"
      }
    ],
    results: []
  };
}

function serviceFor(data, options = {}) {
  return createQualifierSheetSyncService({
    loadData: () => data,
    updateMatch: (matchId, nextFields) => {
      const match = data.matches.find((item) => item.id === matchId);
      Object.assign(match, nextFields);
      return match;
    },
    flushDataStore: options.flushDataStore || (async () => {}),
    writeQualifierRows: options.writeQualifierRows || (async () => {}),
    ensureScheduledJob,
    claimDueJobs: options.claimDueJobs || claimDueJobs,
    completeJob,
    retryJobAfter,
    now: options.now,
    useDatabaseClock: options.useDatabaseClock,
    retryDelayMs: options.retryDelayMs
  });
}

async function testProductionClaimsUseDatabaseClock() {
  const data = fixtureData();
  const processAt = new Date("2026-08-10T04:00:00.000Z");
  let claimOptions = null;
  const service = serviceFor(data, {
    useDatabaseClock: true,
    claimDueJobs: async (_type, options) => {
      claimOptions = options;
      return [];
    }
  });

  await service.processDue(processAt);
  assert.deepStrictEqual(
    claimOptions,
    { limit: 100 },
    "production claims must let PostgreSQL determine the authoritative due time"
  );
}

async function testProjectionOnlyIncludesExplicitScheduleIntent() {
  const data = fixtureData();
  const match = data.matches[0];
  let projection = qualifierSheetProjection(data, match);

  assert.strictEqual(projection.row.timestampSeconds, undefined);
  assert.strictEqual(projection.row.staffValues.main_referee, "OriginalRef");

  match[QUALIFIER_SCHEDULE_SYNC_TIMESTAMP_FIELD] = match.start_timestamp;
  projection = qualifierSheetProjection(data, match);
  assert.strictEqual(projection.row.timestampSeconds, match.start_timestamp);

  match.start_timestamp += 3600;
  projection = qualifierSheetProjection(data, match);
  assert.strictEqual(
    projection.row.timestampSeconds,
    undefined,
    "an old schedule intent must not overwrite a newly imported sheet schedule"
  );
}

async function testFailureSurvivesServiceRestart() {
  clearMemoryJobs();
  const data = fixtureData();
  const firstAttemptAt = new Date("2026-08-10T02:00:00.000Z");
  let flushes = 0;
  let attempts = 0;
  const failingService = serviceFor(data, {
    now: () => firstAttemptAt,
    retryDelayMs: 30_000,
    flushDataStore: async () => {
      flushes += 1;
    },
    writeQualifierRows: async () => {
      attempts += 1;
      throw new Error("temporary Google outage");
    }
  });

  const originalDateNow = Date.now;
  let error;

  try {
    Date.now = () => firstAttemptAt.getTime();
    error = await failingService.syncMatches(["s4-q-r1-m1"], {
      includeSchedule: true,
      processAt: firstAttemptAt
    });
  } finally {
    Date.now = originalDateNow;
  }

  assert.match(error.message, /temporary Google outage/);
  assert.strictEqual(flushes, 1, "schedule intent must be durable before publication");
  assert.strictEqual(attempts, 1);
  assert.strictEqual(
    data.matches[0][QUALIFIER_SCHEDULE_SYNC_TIMESTAMP_FIELD],
    data.matches[0].start_timestamp
  );
  assert.deepStrictEqual(
    await claimDueJobs("qualifier.sheet.sync", {
      now: new Date(firstAttemptAt.getTime() + 29_999)
    }),
    [],
    "a retry must retain its backoff during reconciliation"
  );

  const writtenRows = [];
  const retryAt = new Date(firstAttemptAt.getTime() + 30_000);
  const restartedService = serviceFor(data, {
    now: () => retryAt,
    writeQualifierRows: async (rows) => writtenRows.push(...rows)
  });

  await restartedService.reconcile();
  const result = await restartedService.processDue(retryAt);
  assert.strictEqual(result.processed, 1);
  assert.strictEqual(writtenRows.length, 1);
  assert.strictEqual(writtenRows[0].timestampSeconds, data.matches[0].start_timestamp);
  assert.deepStrictEqual(
    await claimDueJobs("qualifier.sheet.sync", {
      now: new Date(retryAt.getTime() + 60_000)
    }),
    []
  );
}

async function testStaleJobCannotOverwriteNewStaffing() {
  clearMemoryJobs();
  const data = fixtureData();
  const dueAt = new Date("2026-08-10T03:00:00.000Z");
  const writtenRows = [];
  const service = serviceFor(data, {
    now: () => dueAt,
    writeQualifierRows: async (rows) => writtenRows.push(...rows)
  });

  await service.scheduleMatches(["s4-q-r1-m1"], { dueAt });
  data.people[0].roblox_username = "UpdatedRef";

  const stalePass = await service.processDue(dueAt);
  assert.strictEqual(stalePass.processed, 0);
  assert.deepStrictEqual(writtenRows, []);

  const currentPass = await service.processDue(dueAt);
  assert.strictEqual(currentPass.processed, 1);
  assert.strictEqual(writtenRows[0].staffValues.main_referee, "UpdatedRef");
}

function testQualifierWriterCannotAddressTeamsTab() {
  const updates = buildSeasonFourQualifierValueUpdates([
    {
      matchNumber: 1,
      staffValues: {
        main_referee: "Ref",
        side_referee: "Side",
        recorder: "Recorder",
        streamer: "Streamer"
      },
      timestampSeconds: 1786240800
    }
  ]);

  assert.strictEqual(updates.length, 5);
  assert.ok(
    updates.every((update) => update.range.startsWith("QUALIFIERS!")),
    "durable qualifier jobs must only address the QUALIFIERS tab"
  );
  assert.ok(updates.every((update) => !update.range.includes("TEAMS")));

  const roundTwoUpdates = buildSeasonFourQualifierValueUpdates([
    {
      roundNumber: 2,
      matchNumber: 3,
      staffValues: {
        main_referee: "Ref",
        side_referee: "Side",
        recorder: "Recorder",
        streamer: "Streamer"
      },
      timestampSeconds: 1786852800
    }
  ]);
  assert.deepStrictEqual(
    roundTwoUpdates.map((update) => update.range),
    ["QUALIFIERS!R30", "QUALIFIERS!T30", "QUALIFIERS!V30", "QUALIFIERS!X30", "QUALIFIERS!L30"]
  );
}

function testResultScoresAndFormatsProjectToQualifierCells() {
  const data = fixtureData();
  const match = data.matches[0];
  match.status = "completed";
  match.team_a_id = "team-a";
  match.team_b_id = "team-b";
  match.winner_team_id = "team-a";
  match.qualifier_sheet_schedule_rescheduled = true;
  data.results = [{
    match_id: match.id,
    winner_team_id: "team-a",
    sets: [
      { team_a_score: 25, team_b_score: 17 },
      { team_a_score: 16, team_b_score: 25 },
      { team_a_score: 25, team_b_score: 21 }
    ]
  }];

  const row = qualifierSheetProjection(data, match).row;
  assert.deepStrictEqual(row.scoreValues, [
    { value: "25 - 17", color: "#E5EDFF" },
    { value: "16 - 25", color: "#89A0CF" },
    { value: "25 - 21", color: "#E5EDFF" }
  ]);
  assert.strictEqual(row.staffValues.side_referee, "N/A");

  const values = buildSeasonFourQualifierValueUpdates([row]);
  assert.deepStrictEqual(
    values.filter((update) => /![NOP]15$/.test(update.range)),
    [
      { range: "QUALIFIERS!N15", values: [["25 - 17"]] },
      { range: "QUALIFIERS!O15", values: [["16 - 25"]] },
      { range: "QUALIFIERS!P15", values: [["25 - 21"]] }
    ]
  );

  const formats = buildSeasonFourQualifierFormatRequests([row], 42);
  assert.deepStrictEqual(
    formats.map((request) => ({
      column: request.repeatCell.range.startColumnIndex,
      color: request.repeatCell.cell.userEnteredFormat.textFormat.foregroundColor
    })),
    [
      { column: 11, color: { red: 182 / 255, green: 215 / 255, blue: 168 / 255 } },
      { column: 13, color: { red: 229 / 255, green: 237 / 255, blue: 1 } },
      { column: 14, color: { red: 137 / 255, green: 160 / 255, blue: 207 / 255 } },
      { column: 15, color: { red: 229 / 255, green: 237 / 255, blue: 1 } }
    ]
  );
}

async function main() {
  try {
    await testProjectionOnlyIncludesExplicitScheduleIntent();
    await testFailureSurvivesServiceRestart();
    await testStaleJobCannotOverwriteNewStaffing();
    await testProductionClaimsUseDatabaseClock();
    testQualifierWriterCannotAddressTeamsTab();
    testResultScoresAndFormatsProjectToQualifierCells();
    console.log("Qualifier sheet synchronization tests passed.");
  } finally {
    clearMemoryJobs();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
