const assert = require("assert");

const {
  buildQualifierStaffValues,
  buildSeasonFourQualifierRoundImport,
  buildSeasonFourQualifierRoundOneImport,
  formatSeasonFourQualifierSchedule,
  parseSeasonFourQualifierSchedule,
  qualifierRoundLayout
} = require("../src/qualifiers");

function fixtureData() {
  const names = [
    "SAMPLETOWN SPARTANS",
    "CLUBRED",
    "EXAMPLETEAM05",
    "Example United",
    "Sampleteam",
    "DemoClub14",
    "DemoClub13",
    "Whale"
  ];

  return {
    season: {
      id: "s4",
      spreadsheet_url: "https://example.test/s4"
    },
    teams: names.map((name, index) => ({
      id: `team_${index + 1}`,
      name,
      status: "active"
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
    state: {
      commenced_rounds: [],
      pending_pickems: [],
      posts: []
    }
  };
}

function validRows() {
  return [
    {
      matchNumber: 1,
      home: "  sampletown   spartans ",
      away: "Sampleteam",
      schedule: "Saturday, August 8 2026 - 4:00 PM"
    },
    {
      matchNumber: 2,
      home: "CLUBRED",
      away: "DemoClub14",
      schedule: "Saturday, August 8 2026 - 7:00 PM"
    },
    {
      matchNumber: 3,
      home: "EXAMPLETEAM05",
      away: "DemoClub13",
      schedule: "Sunday, August 9 2026 - 4:00 PM"
    },
    {
      matchNumber: 4,
      home: "Example United",
      away: "Whale",
      schedule: "Sunday, August 9 2026 - 7:00 PM"
    }
  ];
}

function validRoundTwoRows() {
  return [
    { matchNumber: 1, home: "SAMPLETOWN SPARTANS", away: "Whale", schedule: "Saturday, August 15 2026 - 4:00 PM" },
    { matchNumber: 2, home: "CLUBRED", away: "DemoClub13", schedule: "Saturday, August 15 2026 - 7:00 PM" },
    { matchNumber: 3, home: "EXAMPLETEAM05", away: "DemoClub14", schedule: "Sunday, August 16 2026 - 4:00 PM" },
    { matchNumber: 4, home: "Example United", away: "Sampleteam", schedule: "Sunday, August 16 2026 - 7:00 PM" }
  ];
}

function validRoundThreeRows() {
  return [
    { matchNumber: 1, home: "Sampleteam", away: "DemoClub13", schedule: "Saturday, August 22 2026 - 4:00 PM" },
    { matchNumber: 2, home: "SAMPLETOWN SPARTANS", away: "DemoClub14", schedule: "Saturday, August 22 2026 - 7:00 PM" },
    { matchNumber: 3, home: "CLUBRED", away: "Example United", schedule: "Sunday, August 23 2026 - 4:00 PM" },
    { matchNumber: 4, home: "EXAMPLETEAM05", away: "Whale", schedule: "Sunday, August 23 2026 - 7:00 PM" }
  ];
}

function assertThrowsMessage(callback, pattern) {
  assert.throws(callback, (error) => pattern.test(error.message));
}

function run() {
  const firstTimestamp = parseSeasonFourQualifierSchedule(
    "Saturday, August 8 2026 - 4:00 PM"
  );
  assert.strictEqual(
    formatSeasonFourQualifierSchedule(firstTimestamp),
    "Saturday, August 8 2026 - 4:00 PM"
  );
  assert.strictEqual(
    parseSeasonFourQualifierSchedule("Saturday, August 8, 2026 - 4:00 pm"),
    firstTimestamp
  );
  assertThrowsMessage(
    () => parseSeasonFourQualifierSchedule("Saturday night"),
    /Schedule must look like/
  );
  assertThrowsMessage(
    () => parseSeasonFourQualifierSchedule("Sunday, February 30 2026 - 4:00 PM"),
    /invalid Brisbane date/
  );
  assertThrowsMessage(
    () => parseSeasonFourQualifierSchedule("Sunday, August 8 2026 - 4:00 PM"),
    /weekday is Sunday.*date is Saturday/
  );

  const data = fixtureData();
  const imported = buildSeasonFourQualifierRoundOneImport(data, validRows());

  assert.strictEqual(imported.matches.length, 4);
  assert.strictEqual(imported.matches[0].id, "s4-q-r1-m1");
  assert.strictEqual(imported.matches[0].team_a_id, "team_1");
  assert.strictEqual(imported.matches[0].team_b_id, "team_5");
  assert.strictEqual(imported.matches[0].status, "scheduled");
  assert.deepStrictEqual(
    imported.seedAssignments.map((seed) => seed.initialSeed),
    [1, 5, 2, 6, 3, 7, 4, 8]
  );

  const roundTwo = buildSeasonFourQualifierRoundImport(
    fixtureData(),
    2,
    validRoundTwoRows()
  );
  assert.deepStrictEqual(
    roundTwo.matches.map((match) => [match.id, match.reference_id, match.round_number]),
    [
      ["s4-q-r2-m1", "S4-Q-R2-M1", 2],
      ["s4-q-r2-m2", "S4-Q-R2-M2", 2],
      ["s4-q-r2-m3", "S4-Q-R2-M3", 2],
      ["s4-q-r2-m4", "S4-Q-R2-M4", 2]
    ]
  );
  assert.deepStrictEqual(roundTwo.seedAssignments, []);

  const roundThree = buildSeasonFourQualifierRoundImport(
    fixtureData(),
    3,
    validRoundThreeRows()
  );
  assert.deepStrictEqual(
    roundThree.matches.map((match) => [match.id, match.reference_id, match.round_number]),
    [
      ["s4-q-r3-m1", "S4-Q-R3-M1", 3],
      ["s4-q-r3-m2", "S4-Q-R3-M2", 3],
      ["s4-q-r3-m3", "S4-Q-R3-M3", 3],
      ["s4-q-r3-m4", "S4-Q-R3-M4", 3]
    ]
  );
  assert.deepStrictEqual(roundThree.seedAssignments, []);
  assert.deepStrictEqual(
    qualifierRoundLayout(3).map((item) => [
      item.homeCell,
      item.awayCell,
      item.scheduleCell,
      ...item.scoreCells,
      ...Object.values(item.staffCells)
    ]),
    [
      ["H35", "J35", "L35", "N35", "O35", "P35", "R35", "T35", "V35", "X35"],
      ["H36", "J36", "L36", "N36", "O36", "P36", "R36", "T36", "V36", "X36"],
      ["H40", "J40", "L40", "N40", "O40", "P40", "R40", "T40", "V40", "X40"],
      ["H41", "J41", "L41", "N41", "O41", "P41", "R41", "T41", "V41", "X41"]
    ]
  );

  const rebrandedData = fixtureData();
  rebrandedData.teams[4].name = "Sampleblue";
  rebrandedData.teams[7].name = "Samplegold";
  rebrandedData.transactions = [
    {
      season_id: "s4",
      type: "team_update",
      team_id: "team_5",
      previous_name: "Sampleteam",
      next_name: "Sampleblue",
      status: "approved"
    },
    {
      season_id: "s4",
      type: "team_update",
      team_id: "team_8",
      previous_name: "Amber Orbit",
      next_name: "Samplegold",
      status: "approved"
    }
  ];
  const staleNameRows = validRoundTwoRows();
  staleNameRows[0] = { ...staleNameRows[0], away: "Amber Orbit" };
  staleNameRows[3] = { ...staleNameRows[3], away: "Sampleteam" };
  const publicationStateBefore = JSON.stringify(rebrandedData.state);
  const rebrandedRoundTwo = buildSeasonFourQualifierRoundImport(
    rebrandedData,
    2,
    staleNameRows
  );
  assert.strictEqual(rebrandedRoundTwo.matches[0].team_b_id, "team_8");
  assert.strictEqual(rebrandedRoundTwo.matches[3].team_b_id, "team_5");
  assert.strictEqual(rebrandedData.matches.length, 0, "pre-round import planning must not publish or mutate match state");
  assert.strictEqual(JSON.stringify(rebrandedData.state), publicationStateBefore);

  const duplicateRows = validRows();
  duplicateRows[3] = { ...duplicateRows[3], away: "DemoClub13" };
  assertThrowsMessage(
    () => buildSeasonFourQualifierRoundOneImport(fixtureData(), duplicateRows),
    /DemoClub13 appears in both J20 and J21/
  );

  const placeholderRows = validRows();
  placeholderRows[0] = { ...placeholderRows[0], home: "1st Seed" };
  assertThrowsMessage(
    () => buildSeasonFourQualifierRoundOneImport(fixtureData(), placeholderRows),
    /H15 still needs/
  );

  const unknownRows = validRows();
  unknownRows[0] = { ...unknownRows[0], home: "Not A Team" };
  assertThrowsMessage(
    () => buildSeasonFourQualifierRoundOneImport(fixtureData(), unknownRows),
    /H15 contains unknown or inactive team/
  );

  const badScheduleRows = validRows();
  badScheduleRows[2] = { ...badScheduleRows[2], schedule: "Soon" };
  assertThrowsMessage(
    () => buildSeasonFourQualifierRoundOneImport(fixtureData(), badScheduleRows),
    /L20: Schedule must look like/
  );

  const match = imported.matches[0];
  const staffingData = {
    ...data,
    assignments: [
      {
        match_id: match.id,
        role_type: "main_referee",
        person_id: "person_ref",
        discord_user_id: "100"
      },
      {
        match_id: match.id,
        role_type: "recorder",
        discord_user_id: "200",
        display_name: "Discord Recorder"
      }
    ],
    people: [
      {
        id: "person_ref",
        discord_id: "100",
        roblox_username: "RobloxRef"
      }
    ]
  };
  assert.deepStrictEqual(buildQualifierStaffValues(staffingData, match), {
    main_referee: "RobloxRef",
    side_referee: "-",
    recorder: "Discord Recorder",
    streamer: "-"
  });

  const completedStaffingData = {
    ...staffingData,
    matches: [{ ...match, status: "completed" }],
    results: [{ match_id: match.id }]
  };
  assert.deepStrictEqual(
    buildQualifierStaffValues(completedStaffingData, completedStaffingData.matches[0]),
    {
      main_referee: "RobloxRef",
      side_referee: "N/A",
      recorder: "Discord Recorder",
      streamer: "N/A"
    }
  );

  const completedData = fixtureData();
  completedData.matches = [{
    ...imported.matches[0],
    status: "completed",
    start_timestamp: imported.matches[0].start_timestamp
  }];
  completedData.results = [{ match_id: imported.matches[0].id }];
  const changedCompletedRows = validRows();
  changedCompletedRows[0] = {
    ...changedCompletedRows[0],
    schedule: "Saturday, August 8 2026 - 5:00 PM"
  };
  changedCompletedRows[0].rescheduled = true;
  const updatedCompletedRound = buildSeasonFourQualifierRoundOneImport(
    completedData,
    changedCompletedRows
  );
  assert.notStrictEqual(
    updatedCompletedRound.matches[0].start_timestamp,
    completedData.matches[0].start_timestamp,
    "a manually marked reschedule must synchronize even after results are submitted"
  );
  assert.strictEqual(
    updatedCompletedRound.matches[0].qualifier_sheet_schedule_rescheduled,
    true
  );

  console.log("Qualifier spreadsheet tests passed.");
}

run();
