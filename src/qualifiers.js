const SEASON_FOUR_QUALIFIERS_URL =
  (process.env.S4_PUBLIC_SHEET_URL || "https://example.invalid/configure/s4-public-sheet-url");

const QUALIFIER_STAFF_POSITIONS = [
  "main_referee",
  "side_referee",
  "recorder",
  "streamer"
];

const QUALIFIER_SCHEDULE_RESCHEDULED_FIELD =
  "qualifier_sheet_schedule_rescheduled";

const SEASON_FOUR_ROUND_ONE_LAYOUT = [
  {
    matchNumber: 1,
    row: 15,
    homeCell: "H15",
    awayCell: "J15",
    scheduleCell: "L15",
    homeSeed: 1,
    awaySeed: 5,
    staffCells: {
      main_referee: "R15",
      side_referee: "T15",
      recorder: "V15",
      streamer: "X15"
    },
    scoreCells: ["N15", "O15", "P15"]
  },
  {
    matchNumber: 2,
    row: 16,
    homeCell: "H16",
    awayCell: "J16",
    scheduleCell: "L16",
    homeSeed: 2,
    awaySeed: 6,
    staffCells: {
      main_referee: "R16",
      side_referee: "T16",
      recorder: "V16",
      streamer: "X16"
    },
    scoreCells: ["N16", "O16", "P16"]
  },
  {
    matchNumber: 3,
    row: 20,
    homeCell: "H20",
    awayCell: "J20",
    scheduleCell: "L20",
    homeSeed: 3,
    awaySeed: 7,
    staffCells: {
      main_referee: "R20",
      side_referee: "T20",
      recorder: "V20",
      streamer: "X20"
    },
    scoreCells: ["N20", "O20", "P20"]
  },
  {
    matchNumber: 4,
    row: 21,
    homeCell: "H21",
    awayCell: "J21",
    scheduleCell: "L21",
    homeSeed: 4,
    awaySeed: 8,
    staffCells: {
      main_referee: "R21",
      side_referee: "T21",
      recorder: "V21",
      streamer: "X21"
    },
    scoreCells: ["N21", "O21", "P21"]
  }
];

const SEASON_FOUR_ROUND_TWO_LAYOUT = [
  {
    matchNumber: 1,
    row: 25,
    homeCell: "H25",
    awayCell: "J25",
    scheduleCell: "L25",
    staffCells: {
      main_referee: "R25",
      side_referee: "T25",
      recorder: "V25",
      streamer: "X25"
    },
    scoreCells: ["N25", "O25", "P25"]
  },
  {
    matchNumber: 2,
    row: 26,
    homeCell: "H26",
    awayCell: "J26",
    scheduleCell: "L26",
    staffCells: {
      main_referee: "R26",
      side_referee: "T26",
      recorder: "V26",
      streamer: "X26"
    },
    scoreCells: ["N26", "O26", "P26"]
  },
  {
    matchNumber: 3,
    row: 30,
    homeCell: "H30",
    awayCell: "J30",
    scheduleCell: "L30",
    staffCells: {
      main_referee: "R30",
      side_referee: "T30",
      recorder: "V30",
      streamer: "X30"
    },
    scoreCells: ["N30", "O30", "P30"]
  },
  {
    matchNumber: 4,
    row: 31,
    homeCell: "H31",
    awayCell: "J31",
    scheduleCell: "L31",
    staffCells: {
      main_referee: "R31",
      side_referee: "T31",
      recorder: "V31",
      streamer: "X31"
    },
    scoreCells: ["N31", "O31", "P31"]
  }
];

const SEASON_FOUR_ROUND_THREE_LAYOUT = [
  {
    matchNumber: 1,
    row: 35,
    homeCell: "H35",
    awayCell: "J35",
    scheduleCell: "L35",
    staffCells: {
      main_referee: "R35",
      side_referee: "T35",
      recorder: "V35",
      streamer: "X35"
    },
    scoreCells: ["N35", "O35", "P35"]
  },
  {
    matchNumber: 2,
    row: 36,
    homeCell: "H36",
    awayCell: "J36",
    scheduleCell: "L36",
    staffCells: {
      main_referee: "R36",
      side_referee: "T36",
      recorder: "V36",
      streamer: "X36"
    },
    scoreCells: ["N36", "O36", "P36"]
  },
  {
    matchNumber: 3,
    row: 40,
    homeCell: "H40",
    awayCell: "J40",
    scheduleCell: "L40",
    staffCells: {
      main_referee: "R40",
      side_referee: "T40",
      recorder: "V40",
      streamer: "X40"
    },
    scoreCells: ["N40", "O40", "P40"]
  },
  {
    matchNumber: 4,
    row: 41,
    homeCell: "H41",
    awayCell: "J41",
    scheduleCell: "L41",
    staffCells: {
      main_referee: "R41",
      side_referee: "T41",
      recorder: "V41",
      streamer: "X41"
    },
    scoreCells: ["N41", "O41", "P41"]
  }
];

const SEASON_FOUR_QUALIFIER_LAYOUTS = new Map([
  [1, SEASON_FOUR_ROUND_ONE_LAYOUT],
  [2, SEASON_FOUR_ROUND_TWO_LAYOUT],
  [3, SEASON_FOUR_ROUND_THREE_LAYOUT]
]);

const MONTH_INDEX = new Map(
  [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December"
  ].map((month, index) => [month.toLowerCase(), index + 1])
);

function normaliseQualifierTeamName(value) {
  return String(value || "")
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function brisbaneParts(timestampSeconds) {
  const parts = new Intl.DateTimeFormat("en-AU", {
    timeZone: "Australia/Brisbane",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(new Date(timestampSeconds * 1000));
  const value = (type) => Number(parts.find((part) => part.type === type)?.value);

  return {
    year: value("year"),
    month: value("month"),
    day: value("day"),
    hour: value("hour"),
    minute: value("minute")
  };
}

function parseSeasonFourQualifierSchedule(value) {
  const text = String(value || "").trim();
  const match = /^(?:([A-Za-z]+),\s*)?([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})\s*-\s*(\d{1,2}):(\d{2})\s*([AaPp][Mm])$/.exec(text);

  if (!match) {
    throw new Error(
      "Schedule must look like \"Saturday, August 8 2026 - 4:00 PM\"."
    );
  }

  const enteredWeekday = match[1] || null;
  const month = MONTH_INDEX.get(match[2].toLowerCase());
  const day = Number(match[3]);
  const year = Number(match[4]);
  let hour = Number(match[5]);
  const minute = Number(match[6]);
  const meridiem = match[7].toUpperCase();

  if (!month || day < 1 || day > 31 || hour < 1 || hour > 12 || minute > 59) {
    throw new Error("Schedule contains an invalid Brisbane date or time.");
  }

  if (hour === 12) {
    hour = 0;
  }

  if (meridiem === "PM") {
    hour += 12;
  }

  const timestamp = Math.floor(
    Date.UTC(year, month - 1, day, hour - 10, minute) / 1000
  );
  const parsed = brisbaneParts(timestamp);

  if (
    parsed.year !== year ||
    parsed.month !== month ||
    parsed.day !== day ||
    parsed.hour !== hour ||
    parsed.minute !== minute
  ) {
    throw new Error("Schedule contains an invalid Brisbane date or time.");
  }

  const actualWeekday = new Intl.DateTimeFormat("en-US", {
    timeZone: "Australia/Brisbane",
    weekday: "long"
  }).format(new Date(timestamp * 1000));

  if (enteredWeekday && enteredWeekday.toLowerCase() !== actualWeekday.toLowerCase()) {
    throw new Error(
      `Schedule weekday is ${enteredWeekday}, but that Brisbane date is ${actualWeekday}.`
    );
  }

  return timestamp;
}

function formatSeasonFourQualifierSchedule(timestampSeconds) {
  const date = new Date(Number(timestampSeconds) * 1000);

  if (!Number.isFinite(date.getTime())) {
    throw new Error("Cannot format an invalid qualifier timestamp.");
  }

  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Australia/Brisbane",
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true
  }).formatToParts(date);
  const value = (type) => parts.find((part) => part.type === type)?.value || "";

  return `${value("weekday")}, ${value("month")} ${value("day")} ${value("year")} - ${value("hour")}:${value("minute")} ${value("dayPeriod").toUpperCase()}`;
}

function activeSeasonTeamRecords(data) {
  return data.seasonTeams
    .filter(
      (seasonTeam) =>
        seasonTeam.season_id === data.season.id &&
        String(seasonTeam.status || "active").toLowerCase() === "active"
    )
    .map((seasonTeam) => ({
      seasonTeam,
      team: data.teams.find((team) => team.id === seasonTeam.team_id) || null
    }))
    .filter((record) => record.team?.status !== "inactive");
}

function activeQualifierTeamNameIndexes(data, activeRecords) {
  const current = new Map();
  const historical = new Map();
  const activeByTeamId = new Map(
    activeRecords.map((record) => [record.team.id, record])
  );

  for (const record of activeRecords) {
    const key = normaliseQualifierTeamName(record.team.name);

    if (!key || current.has(key)) {
      throw new Error(`Active Season IV team names are ambiguous around "${record.team.name}".`);
    }

    current.set(key, record);
  }

  for (const transaction of data.transactions || []) {
    if (
      transaction.season_id !== data.season.id ||
      transaction.type !== "team_update" ||
      !transaction.previous_name ||
      ["cancelled", "rejected", "revoked"].includes(String(transaction.status || "").toLowerCase())
    ) {
      continue;
    }

    const record = activeByTeamId.get(transaction.team_id);
    const key = normaliseQualifierTeamName(transaction.previous_name);

    if (!record || !key || current.has(key)) {
      continue;
    }

    if (!historical.has(key)) {
      historical.set(key, record);
      continue;
    }

    const existing = historical.get(key);

    if (existing && existing.team.id !== record.team.id) {
      historical.set(key, null);
    }
  }

  return { current, historical };
}

function resolveActiveQualifierTeam(nameIndexes, enteredName, cell) {
  const key = normaliseQualifierTeamName(enteredName);
  const current = nameIndexes.current.get(key);

  if (current) {
    return current;
  }

  if (nameIndexes.historical.has(key)) {
    const historical = nameIndexes.historical.get(key);

    if (!historical) {
      throw new Error(`${cell} contains ambiguous former team name "${enteredName}".`);
    }

    return historical;
  }

  return null;
}

function qualifierRoundLayout(roundNumber) {
  const layout = SEASON_FOUR_QUALIFIER_LAYOUTS.get(Number(roundNumber));

  if (!layout) {
    throw new Error(`No Season IV qualifier spreadsheet layout exists for Round ${roundNumber}.`);
  }

  return layout;
}

function qualifierMatchId(roundNumber, matchNumber) {
  if (matchNumber === undefined) {
    return `s4-q-r1-m${roundNumber}`;
  }

  return `s4-q-r${roundNumber}-m${matchNumber}`;
}

function qualifierMatchReference(roundNumber, matchNumber) {
  if (matchNumber === undefined) {
    return `S4-Q-R1-M${roundNumber}`;
  }

  return `S4-Q-R${roundNumber}-M${matchNumber}`;
}

function isSeasonFourQualifierMatch(match) {
  return Boolean(
    match &&
      match.season_id === "s4" &&
      match.stage_type === "qualifiers" &&
      SEASON_FOUR_QUALIFIER_LAYOUTS.has(Number(match.round_number)) &&
      qualifierRoundLayout(match.round_number).some(
        (layout) => layout.matchNumber === Number(match.match_number)
      )
  );
}

function isSeasonFourQualifierRoundOneMatch(match) {
  return isSeasonFourQualifierMatch(match) && Number(match.round_number) === 1;
}

function buildSeasonFourQualifierRoundImport(data, roundNumber, sheetRows) {
  if (data.season.id !== "s4") {
    throw new Error("The Season IV qualifier draw can only be imported while Season IV is active.");
  }

  const layout = qualifierRoundLayout(roundNumber);

  const activeRecords = activeSeasonTeamRecords(data);

  if (activeRecords.length !== 8) {
    throw new Error(
      `Round ${roundNumber} requires exactly 8 active Season IV teams; PostgreSQL currently has ${activeRecords.length}.`
    );
  }

  const teamNameIndexes = activeQualifierTeamNameIndexes(data, activeRecords);

  const rowByMatch = new Map(
    (sheetRows || []).map((row) => [Number(row.matchNumber), row])
  );
  const seenTeams = new Map();
  const seedAssignments = [];
  const matches = [];

  for (const matchLayout of layout) {
    const row = rowByMatch.get(matchLayout.matchNumber) || {};
    const sides = [
      { value: row.home, cell: matchLayout.homeCell, seed: matchLayout.homeSeed, field: "team_a_id" },
      { value: row.away, cell: matchLayout.awayCell, seed: matchLayout.awaySeed, field: "team_b_id" }
    ];
    const resolved = {};

    for (const side of sides) {
      const enteredName = String(side.value || "").trim();
      const record = resolveActiveQualifierTeam(
        teamNameIndexes,
        enteredName,
        side.cell
      );

      if (!enteredName || /^(?:\d+(?:st|nd|rd|th)\s+)?seed$/i.test(enteredName)) {
        throw new Error(`${side.cell} still needs an active Season IV team name.`);
      }

      if (!record) {
        throw new Error(`${side.cell} contains unknown or inactive team \"${enteredName}\".`);
      }

      if (seenTeams.has(record.team.id)) {
        throw new Error(
          `${record.team.name} appears in both ${seenTeams.get(record.team.id)} and ${side.cell}.`
        );
      }

      seenTeams.set(record.team.id, side.cell);
      resolved[side.field] = record.team.id;
      if (Number.isInteger(side.seed)) {
        seedAssignments.push({ teamId: record.team.id, initialSeed: side.seed });
      }
    }

    let sheetStartTimestamp;

    try {
      sheetStartTimestamp = parseSeasonFourQualifierSchedule(row.schedule);
    } catch (error) {
      throw new Error(`${matchLayout.scheduleCell}: ${error.message}`);
    }

    const id = qualifierMatchId(roundNumber, matchLayout.matchNumber);
    const existing = data.matches.find((match) => match.id === id) || null;
    const completed = existing?.status === "completed" || data.results.some(
      (result) => result.match_id === id
    );
    const hasPendingDatabaseSchedule = Boolean(
      existing &&
      Number(existing.qualifier_sheet_schedule_sync_timestamp) ===
        Number(existing.start_timestamp) &&
      Number(existing.start_timestamp) !== sheetStartTimestamp &&
      row.rescheduled !== true
    );
    const startTimestamp = hasPendingDatabaseSchedule
      ? Number(existing.start_timestamp)
      : sheetStartTimestamp;

    if (
      completed &&
      (existing.team_a_id !== resolved.team_a_id ||
        existing.team_b_id !== resolved.team_b_id)
    ) {
      throw new Error(
        `${qualifierMatchReference(roundNumber, matchLayout.matchNumber)} is completed and its matchup cannot be replaced from the spreadsheet.`
      );
    }

    matches.push({
      ...(existing || {}),
      id,
      reference_id: qualifierMatchReference(roundNumber, matchLayout.matchNumber),
      aliases: [
        qualifierMatchReference(roundNumber, matchLayout.matchNumber),
        `R${roundNumber} Quals Match ${matchLayout.matchNumber}`
      ],
      season_id: "s4",
      stage_type: "qualifiers",
      round_number: Number(roundNumber),
      match_number: matchLayout.matchNumber,
      series_type: "BO3",
      ...resolved,
      start_timestamp: startTimestamp,
      [QUALIFIER_SCHEDULE_RESCHEDULED_FIELD]: Boolean(
        existing?.[QUALIFIER_SCHEDULE_RESCHEDULED_FIELD] || row.rescheduled
      ),
      status: completed ? "completed" : "scheduled",
      spreadsheet_url: SEASON_FOUR_QUALIFIERS_URL,
      round_spreadsheet_url: SEASON_FOUR_QUALIFIERS_URL,
      announcement_spreadsheet_url: data.season.spreadsheet_url || SEASON_FOUR_QUALIFIERS_URL
    });
  }

  if (seenTeams.size !== activeRecords.length) {
    const missing = activeRecords
      .filter((record) => !seenTeams.has(record.team.id))
      .map((record) => record.team.name);
    throw new Error(`Qualifier draw is missing: ${missing.join(", ")}.`);
  }

  return { matches, seedAssignments };
}

function buildSeasonFourQualifierRoundOneImport(data, sheetRows) {
  return buildSeasonFourQualifierRoundImport(data, 1, sheetRows);
}

function qualifierStaffValue(data, match, roleType) {
  const assignment = data.assignments.find(
    (item) => item.match_id === match.id && item.role_type === roleType
  );
  const discordId = assignment?.discord_user_id || (
    assignment?.person_id
      ? data.people.find((person) => person.id === assignment.person_id)?.discord_id
      : null
  );

  if (!discordId) {
    const completed = match.status === "completed" || (data.results || []).some(
      (result) => result.match_id === match.id
    );
    return completed ? "N/A" : "-";
  }

  const person = data.people.find(
    (item) => item.id === assignment?.person_id || item.discord_id === discordId
  );

  return (
    person?.roblox_username ||
    assignment?.display_name ||
    person?.display_name ||
    `Discord ${discordId}`
  );
}

function buildQualifierStaffValues(data, match) {
  if (!isSeasonFourQualifierMatch(match)) {
    return null;
  }

  return Object.fromEntries(
    QUALIFIER_STAFF_POSITIONS.map((position) => [
      position,
      qualifierStaffValue(data, match, position)
    ])
  );
}

module.exports = {
  QUALIFIER_STAFF_POSITIONS,
  QUALIFIER_SCHEDULE_RESCHEDULED_FIELD,
  SEASON_FOUR_QUALIFIERS_URL,
  SEASON_FOUR_ROUND_ONE_LAYOUT,
  SEASON_FOUR_ROUND_TWO_LAYOUT,
  SEASON_FOUR_ROUND_THREE_LAYOUT,
  SEASON_FOUR_QUALIFIER_LAYOUTS,
  buildQualifierStaffValues,
  buildSeasonFourQualifierRoundImport,
  buildSeasonFourQualifierRoundOneImport,
  formatSeasonFourQualifierSchedule,
  isSeasonFourQualifierMatch,
  isSeasonFourQualifierRoundOneMatch,
  normaliseQualifierTeamName,
  parseSeasonFourQualifierSchedule,
  qualifierMatchId,
  qualifierMatchReference,
  qualifierRoundLayout
};
