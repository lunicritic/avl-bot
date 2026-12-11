process.env.RESULT_BUILDER_SIMULATION_CONTROLLER_USER_ID = "10000320369529050";
process.env.ROUND_RELEASE_REMINDER_USER_ID = "10000320369529050";
process.env.STATS_BUTTON_IMAGE_URL = "https://example.invalid/STATS-BUTTON.png";
process.env.VOD_BUTTON_IMAGE_URL = "https://example.invalid/VIDEO-BUTTON.png";
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const config = require("../src/config");
const {
  buildSeasonFourPlayoffRoundImport,
  buildSeasonFourPlayoffRoundOneImport,
  playoffLayoutForMatch
} = require("../src/playoff-format");
const { playoffSheetRow } = require("../src/playoff-sheet-sync");
const {
  buildSeasonFourPlayoffFormatRequests,
  buildSeasonFourPlayoffValueUpdates,
  hyperlinkFormulaUrl
} = require("../src/sheets");
const {
  renderMatchCard,
  renderSeasonFourPlayoffRoundOneAnnouncement
} = require("../src/renderers");

function fixtureData() {
  const names = [
    "Sampleblue",
    "SAMPLEBLUE KILLERS",
    "Samplecity",
    "CLUBRED",
    "DemoClub14",
    "Example United",
    "Samplegold",
    "EXAMPLETEAM05"
  ];

  return {
    season: {
      id: "s4",
      league_name: "AVL",
      season_roman: "IV",
      timezone: "Australia/Brisbane",
      spreadsheet_url: "https://example.test/s4"
    },
    teams: names.map((name, index) => ({
      id: `team_${index + 1}`,
      name,
      status: "active",
      emoji: `:${index + 1}:`,
      discord_role_id: String(1000 + index)
    })),
    seasonTeams: names.map((_, index) => ({
      id: `season_team_${index + 1}`,
      season_id: "s4",
      team_id: `team_${index + 1}`,
      status: "active"
    })),
    matches: [],
    assignments: [],
    results: [],
    transactions: [],
    people: [],
    rosterMemberships: [],
    reschedules: [],
    teamIgnores: [],
    oceRings: [],
    state: { posts: [], commenced_rounds: [], playoff_auto: { jobs: [] } }
  };
}

function roundOneRows() {
  return [
    {
      matchNumber: 1,
      homeRank: 1,
      awayRank: 4,
      home: "Sampleblue",
      away: "CLUBRED",
      schedule: "Saturday, August 29 2026 - 4:00 PM",
      homeScores: ["", "", "", "", ""],
      awayScores: ["", "", "", "", ""]
    },
    {
      matchNumber: 2,
      homeRank: 2,
      awayRank: 3,
      home: "SAMPLEBLUE KILLERS",
      away: "Samplecity",
      schedule: "Sunday, August 30 2026 - 4:00 PM"
    },
    {
      matchNumber: 4,
      homeRank: 5,
      home: "DemoClub14",
      away: "Loser of Match 1",
      schedule: "Saturday, September 5 2026 - 4:00 PM"
    },
    {
      matchNumber: 5,
      homeRank: 6,
      home: "Example United",
      away: "Loser of Match 2",
      schedule: "Saturday, September 5 2026 - 7:00 PM"
    }
  ];
}

function writeFixtureDocuments(directory, data) {
  const documents = {
    "season.json": data.season,
    "people.json": data.people,
    "teams.json": data.teams,
    "season_teams.json": data.seasonTeams,
    "roster_memberships.json": data.rosterMemberships,
    "transactions.json": data.transactions,
    "team_ignores.json": data.teamIgnores,
    "matches.json": data.matches,
    "assignments.json": data.assignments,
    "results.json": data.results,
    "reschedules.json": data.reschedules,
    "oce_rings.json": data.oceRings,
    "state.json": data.state
  };

  for (const [fileName, value] of Object.entries(documents)) {
    fs.writeFileSync(path.join(directory, fileName), `${JSON.stringify(value, null, 2)}\n`);
  }
}

function completedFields(winner, loser) {
  return {
    status: "completed",
    winner_team_id: winner,
    loser_team_id: loser,
    completed_at: "2026-09-01T00:00:00.000Z"
  };
}

function run() {
  assert.deepStrictEqual(
    playoffLayoutForMatch(1).teamCells,
    ["D12", "D13"]
  );
  assert.strictEqual(playoffLayoutForMatch(1).homeScoreRange, "E12:I12");
  assert.strictEqual(playoffLayoutForMatch(1).scheduleCell, "D15");
  assert.strictEqual(playoffLayoutForMatch(1).vodCell, "J15");
  assert.strictEqual(playoffLayoutForMatch(8).teamCells[0], "Z17");
  assert.strictEqual(playoffLayoutForMatch(9).statsCell, "AQ26");

  const imported = buildSeasonFourPlayoffRoundOneImport(
    fixtureData(),
    roundOneRows()
  );
  assert.deepStrictEqual(
    imported.matches.map((match) => [match.reference_id, match.team_a_id, match.team_b_id]),
    [
      ["S4-P-R1-M1", "team_1", "team_4"],
      ["S4-P-R1-M2", "team_2", "team_3"],
      ["S4-P-R1-BYE-5", "team_5", null],
      ["S4-P-R1-BYE-6", "team_6", null]
    ]
  );
  assert.deepStrictEqual(
    imported.seedAssignments.map((seed) => seed.playoffSeed),
    [1, 4, 2, 3, 5, 6]
  );
  assert.strictEqual(imported.matches[0].start_timestamp, 1787983200);
  assert.strictEqual(imported.matches[1].start_timestamp, 1788069600);

  const playoffRenderData = fixtureData();
  const playoffCard = renderMatchCard(playoffRenderData, imported.matches[1]);
  assert.ok(playoffCard.startsWith(
    "`AVL Season IV - Round I Playoffs: Winners Semi-Finals [BO5]`\n" +
    "# :2: SAMPLEBLUE KILLERS VS. Samplecity :3:"
  ));
  assert.doesNotMatch(playoffCard, /## Winners Semi-Finals/);
  assert.ok(playoffCard.indexOf("Status: To be played") < playoffCard.indexOf("### Captains & Vice Captains"));
  assert.ok(playoffCard.indexOf("Streamer: `[PENDING]`") < playoffCard.indexOf("-# `S4-P-R1-M2`"));
  assert.match(playoffCard, /-# `S4-P-R1-M2`\n## BO5 Notice ‼️/);
  assert.match(playoffCard, /win \*\*3 sets\*\*/);
  assert.match(playoffCard, /played to \*\*15 points\*\*/);

  const losersRoundOneCard = renderMatchCard(playoffRenderData, {
    ...imported.matches[0],
    reference_id: "S4-P-R2-M4",
    subtitle: "Losers Round 1",
    title_round_number: 1,
    series_type: "BO3",
    show_bo5_notice: false
  });
  assert.ok(losersRoundOneCard.startsWith(
    "`AVL Season IV - Round I Playoffs: Losers Round 1 [BO3]`"
  ));

  const byeRenderData = fixtureData();
  const bye = imported.matches[2];
  const byeCard = renderMatchCard(byeRenderData, bye);
  assert.match(byeCard, /^# :5: DemoClub14 gets a bye round!$/m);
  assert.doesNotMatch(byeCard, /<@&1004> gets a bye round!/);
  assert.ok(byeCard.endsWith("-# ||<@&1004>||"));
  const plainByeCard = renderMatchCard(byeRenderData, bye, { plainTeamNames: true });
  assert.match(plainByeCard, /DemoClub14 gets a bye round!/);
  assert.ok(plainByeCard.endsWith("-# ||DemoClub14||"));

  const announcement = renderSeasonFourPlayoffRoundOneAnnouncement();
  assert.ok(announcement.startsWith(
    "||@everyone||\n\n# 🏆 AVL Season IV - Round I Playoffs\n\n## Playoffs begin now."
  ));
  assert.match(announcement, /\*\*<t:1788433200:F>\*\*/);
  assert.match(announcement, /transactions will close \*\*permanently\*\* on \*\*match time\*\*/);
  assert.ok(announcement.endsWith(
    "Good luck in Round I.\n-# *Announcement automated by <@10000320369529050>*"
  ));

  const invalidRows = roundOneRows();
  invalidRows[0] = { ...invalidRows[0], awayRank: 5 };
  assert.throws(
    () => buildSeasonFourPlayoffRoundOneImport(fixtureData(), invalidRows),
    /C12\/C13 must contain playoff ranks 1 and 4/
  );

  assert.strictEqual(
    hyperlinkFormulaUrl('=HYPERLINK("https://youtube.test/watch?v=1", IMAGE("https://image.test/vod.png", 1))'),
    "https://youtube.test/watch?v=1"
  );
  const valueUpdates = buildSeasonFourPlayoffValueUpdates([{
    matchNumber: 1,
    homeRank: 1,
    awayRank: 4,
    homeTeamName: "Sampleblue",
    awayTeamName: "CLUBRED",
    homeScores: [25, 20, 25, 25, "-"],
    awayScores: [19, 25, 17, 12, "-"],
    referees: "Ref, Side",
    media: "Recorder, Streamer",
    statTracker: "Tracker",
    vodUrl: "https://www.youtube.com/watch?v=1",
    statsUrl: "https://docs.google.com/spreadsheets/d/stats"
  }]);
  assert.deepStrictEqual(
    valueUpdates.find((update) => update.range === "PLAYOFFS!C12").values,
    [[1]]
  );
  assert.deepStrictEqual(
    valueUpdates.find((update) => update.range === "PLAYOFFS!C13").values,
    [[4]]
  );
  assert.ok(valueUpdates.some((update) => update.range === "PLAYOFFS!E12:I12"));
  assert.ok(valueUpdates.some((update) => update.range === "PLAYOFFS!E13:I13"));
  assert.match(
    valueUpdates.find((update) => update.range === "PLAYOFFS!J15").values[0][0],
    /^=HYPERLINK\("https:\/\/www\.youtube\.com/
  );
  assert.match(
    valueUpdates.find((update) => update.range === "PLAYOFFS!J16").values[0][0],
    /STATS-BUTTON\.png/
  );
  const formatRequests = buildSeasonFourPlayoffFormatRequests([{
    matchNumber: 1,
    scheduleRescheduled: true
  }], 123);
  assert.deepStrictEqual(formatRequests[0].repeatCell.range, {
    sheetId: 123,
    startRowIndex: 14,
    endRowIndex: 15,
    startColumnIndex: 3,
    endColumnIndex: 4
  });
  assert.deepStrictEqual(
    formatRequests[0].repeatCell.cell.userEnteredFormat.textFormat.foregroundColor,
    {
      red: 182 / 255,
      green: 215 / 255,
      blue: 168 / 255
    }
  );

  const projectionData = fixtureData();
  projectionData.matches = [imported.matches[0]];
  projectionData.seasonTeams = projectionData.seasonTeams.map((seasonTeam) => {
    const seed = imported.seedAssignments.find((item) => item.teamId === seasonTeam.team_id);
    return seed ? { ...seasonTeam, playoff_seed: seed.playoffSeed } : seasonTeam;
  });
  projectionData.people = [
    { id: "ref", discord_id: "10", roblox_username: "MainRef" },
    { id: "side", discord_id: "11", roblox_username: "SideRef" },
    { id: "rec", discord_id: "20", roblox_username: "Recorder" },
    { id: "stream", discord_id: "21", roblox_username: "Streamer" },
    { id: "tracker", discord_id: "30", roblox_username: "Tracker" }
  ];
  projectionData.assignments = [
    { match_id: imported.matches[0].id, role_type: "main_referee", person_id: "ref", discord_user_id: "10" },
    { match_id: imported.matches[0].id, role_type: "side_referee", person_id: "side", discord_user_id: "11" },
    { match_id: imported.matches[0].id, role_type: "recorder", person_id: "rec", discord_user_id: "20" },
    { match_id: imported.matches[0].id, role_type: "streamer", person_id: "stream", discord_user_id: "21" }
  ];
  projectionData.results = [{
    match_id: imported.matches[0].id,
    sets: [
      { team_a_score: 25, team_b_score: 19 },
      { team_a_score: 20, team_b_score: 25 },
      { team_a_score: 25, team_b_score: 17 },
      { team_a_score: 25, team_b_score: 12 }
    ],
    stat_tracker_user_id: "30",
    vod_url: "https://www.youtube.com/watch?v=1",
    stats_url: "https://docs.google.com/spreadsheets/d/stats"
  }];
  const projection = playoffSheetRow(projectionData, {
    ...imported.matches[0],
    status: "completed",
    playoff_sheet_schedule_rescheduled: true
  });
  assert.strictEqual(projection.referees, "MainRef, SideRef");
  assert.strictEqual(projection.media, "Recorder, Streamer");
  assert.strictEqual(projection.statTracker, "Tracker");
  assert.strictEqual(projection.scheduleRescheduled, true);
  assert.strictEqual(projection.homeRank, 1);
  assert.strictEqual(projection.awayRank, 4);
  assert.deepStrictEqual(projection.homeScores, [25, 20, 25, 25, "-"]);

  projectionData.assignments = projectionData.assignments.map((assignment) =>
    assignment.role_type === "streamer"
      ? {
          ...assignment,
          person_id: "rec",
          discord_user_id: "20"
        }
      : assignment
  );
  const duplicateMediaProjection = playoffSheetRow(projectionData, imported.matches[0]);
  assert.strictEqual(
    duplicateMediaProjection.media,
    "Recorder",
    "the same person claiming recorder and streamer must appear once in PLAYOFFS media"
  );

  const roundTwoData = fixtureData();
  roundTwoData.matches = [
    ...imported.matches,
    {
      id: "s4-p-r2-m3",
      reference_id: "S4-P-R2-M3",
      season_id: "s4",
      stage_type: "playoffs",
      round_number: 2,
      match_number: 3,
      team_a_id: "team_1",
      team_b_id: "team_2",
      status: "scheduled"
    },
    {
      id: "s4-p-r2-m4",
      season_id: "s4",
      stage_type: "playoffs",
      round_number: 2,
      match_number: 4,
      team_a_id: "team_5",
      team_b_id: "team_4",
      status: "scheduled"
    },
    {
      id: "s4-p-r2-m5",
      season_id: "s4",
      stage_type: "playoffs",
      round_number: 2,
      match_number: 5,
      team_a_id: "team_6",
      team_b_id: "team_3",
      status: "scheduled"
    }
  ];
  const roundTwoRows = [
    {
      matchNumber: 3,
      home: "Winner of Match 1",
      away: "Winner of Match 2",
      schedule: "Sunday, September 6 2026 - 4:30 PM"
    },
    {
      matchNumber: 4,
      home: "DemoClub14",
      away: "CLUBRED",
      schedule: "Saturday, September 5 2025 - 4:00 PM"
    },
    {
      matchNumber: 5,
      home: "Example United",
      away: "Samplecity",
      schedule: "Saturday, September 5 2025 - 7:00 PM"
    }
  ];
  const roundTwoPreview = buildSeasonFourPlayoffRoundImport(
    roundTwoData,
    2,
    roundTwoRows
  );
  assert.deepStrictEqual(
    roundTwoPreview.matches.map((match) => match.start_timestamp),
    [1788676200, 1788588000, 1788598800],
    "playoff schedules must use the card's fourth row and repair a stale template year"
  );

  const temporaryDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "avl-playoffs-"));
  const originalDataDir = config.dataDir;

  try {
    config.dataDir = temporaryDataDir;
    const progressionData = fixtureData();
    progressionData.matches = imported.matches.map((match) => ({ ...match }));
    progressionData.seasonTeams = progressionData.seasonTeams.map((seasonTeam) => {
      const seed = imported.seedAssignments.find((item) => item.teamId === seasonTeam.team_id);
      return seed ? { ...seasonTeam, playoff_seed: seed.playoffSeed } : seasonTeam;
    });
    Object.assign(
      progressionData.matches.find((match) => match.match_number === 1 && !match.is_bye),
      completedFields("team_1", "team_4")
    );
    writeFixtureDocuments(temporaryDataDir, progressionData);

    const { loadData, updateMatch } = require("../src/data");
    const {
      schedulePlayoffAutoAfterResult,
      syncPlayoffBracket
    } = require("../src/playoffs");
    syncPlayoffBracket();

    let current = loadData();
    assert.deepStrictEqual(
      current.matches
        .filter((match) => match.season_id === "s4" && match.round_number === 2)
        .map((match) => match.match_number),
      [4],
      "Match 1's loser must drop into Match 4 immediately"
    );
    updateMatch("s4-p-r1-m2", completedFields("team_2", "team_3"));
    syncPlayoffBracket();

    schedulePlayoffAutoAfterResult("s4-p-r1-m2", new Date("2026-08-30T06:31:16.326Z"));

    current = loadData();
    assert.deepStrictEqual(
      current.state.playoff_auto.jobs.map((job) => [job.type, job.stage_type, job.round_number]),
      [["release_reminder", "playoffs", 2]],
      "a completed round must request manual release instead of scheduling headers or commencement"
    );
    const roundTwo = current.matches.filter(
      (match) => match.season_id === "s4" && match.stage_type === "playoffs" && match.round_number === 2
    );
    assert.deepStrictEqual(roundTwo.map((match) => match.match_number), [3, 4, 5]);
    assert.deepStrictEqual(
      roundTwo.map((match) => [match.match_number, match.team_a_id, match.team_b_id]),
      [
        [3, "team_1", "team_2"],
        [4, "team_5", "team_4"],
        [5, "team_6", "team_3"]
      ]
    );

    updateMatch("s4-p-r2-m3", completedFields("team_1", "team_2"));
    syncPlayoffBracket();
    current = loadData();
    const pendingGrandFinal = current.matches.find((match) => match.id === "s4-gf-r1-m8");
    assert.deepStrictEqual(
      [pendingGrandFinal.team_a_id, pendingGrandFinal.team_b_id, pendingGrandFinal.status],
      ["team_1", null, "pending"],
      "the Winners Final winner must enter Grand Finals immediately"
    );
    assert.strictEqual(
      current.matches.find((match) => match.id === "s4-p-r3-m7").team_a_id,
      "team_2",
      "the Winners Final loser must enter the first Losers Final slot immediately"
    );
    updateMatch("s4-p-r2-m4", completedFields("team_5", "team_4"));
    updateMatch("s4-p-r2-m5", completedFields("team_6", "team_3"));
    syncPlayoffBracket();
    current = loadData();
    assert.strictEqual(current.matches.find((match) => match.id === "s4-p-r3-m6").team_a_id, "team_5");
    assert.strictEqual(current.matches.find((match) => match.id === "s4-p-r3-m6").team_b_id, "team_6");
    assert.strictEqual(current.matches.find((match) => match.id === "s4-p-r3-m7").team_a_id, "team_2");
    assert.strictEqual(current.matches.find((match) => match.id === "s4-p-r3-m7").pending_team_b_label, "Winner of M6");

    updateMatch("s4-p-r3-m6", completedFields("team_5", "team_6"));
    syncPlayoffBracket();
    assert.strictEqual(loadData().matches.find((match) => match.id === "s4-p-r3-m7").team_b_id, "team_5");

    updateMatch("s4-p-r3-m7", completedFields("team_5", "team_2"));
    syncPlayoffBracket();
    assert.deepStrictEqual(
      ["s4-gf-r1-m8"].map((id) => {
        const match = loadData().matches.find((candidate) => candidate.id === id);
        return [match.team_a_id, match.team_b_id];
      }),
      [["team_1", "team_5"]]
    );

    updateMatch("s4-gf-r1-m8", completedFields("team_5", "team_1"));
    syncPlayoffBracket();
    const reset = loadData().matches.find((match) => match.id === "s4-gf-r2-m9");
    assert.deepStrictEqual([reset.team_a_id, reset.team_b_id], ["team_5", "team_1"]);
  } finally {
    config.dataDir = originalDataDir;
    fs.rmSync(temporaryDataDir, { recursive: true, force: true });
  }

  console.log("Playoff spreadsheet and progression tests passed.");
}

run();
