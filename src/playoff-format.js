const {
  normaliseQualifierTeamName,
  parseSeasonFourQualifierSchedule
} = require("./qualifiers");

const SEASON_FOUR_PLAYOFFS_URL =
  process.env.S4_PLAYOFFS_URL || null;
const PLAYOFF_SCHEDULE_RESCHEDULED_FIELD =
  "playoff_sheet_schedule_rescheduled";

const SEASON_FOUR_PLAYOFF_LAYOUT = [
  {
    matchNumber: 1,
    anchor: "B12",
    stageType: "playoffs",
    roundNumber: 1,
    titleRoundNumber: 1,
    displayOrder: 1,
    subtitle: "Winners Semi-Finals 🏆",
    seriesType: "BO5",
    homeSource: "Seed 1",
    awaySource: "Seed 4"
  },
  {
    matchNumber: 2,
    anchor: "B22",
    stageType: "playoffs",
    roundNumber: 1,
    titleRoundNumber: 1,
    displayOrder: 2,
    subtitle: "Winners Semi-Finals 🏆",
    seriesType: "BO5",
    homeSource: "Seed 2",
    awaySource: "Seed 3"
  },
  {
    matchNumber: 3,
    anchor: "M17",
    stageType: "playoffs",
    roundNumber: 2,
    titleRoundNumber: 2,
    displayOrder: 1,
    subtitle: "Winners Finals 🏆",
    seriesType: "BO5",
    homeSource: "Winner of Match 1",
    awaySource: "Winner of Match 2"
  },
  {
    matchNumber: 4,
    anchor: "B36",
    stageType: "playoffs",
    roundNumber: 2,
    titleRoundNumber: 1,
    displayOrder: 2,
    subtitle: "Losers Round 1",
    seriesType: "BO3",
    homeSource: "Seed 5",
    awaySource: "Loser of Match 1"
  },
  {
    matchNumber: 5,
    anchor: "B46",
    stageType: "playoffs",
    roundNumber: 2,
    titleRoundNumber: 1,
    displayOrder: 3,
    subtitle: "Losers Round 1",
    seriesType: "BO3",
    homeSource: "Seed 6",
    awaySource: "Loser of Match 2"
  },
  {
    matchNumber: 6,
    anchor: "M41",
    stageType: "playoffs",
    roundNumber: 3,
    titleRoundNumber: 2,
    displayOrder: 2,
    subtitle: "Losers Semi-Finals",
    seriesType: "BO5",
    homeSource: "Winner of Match 4",
    awaySource: "Winner of Match 5"
  },
  {
    matchNumber: 7,
    anchor: "X36",
    stageType: "playoffs",
    roundNumber: 3,
    titleRoundNumber: 3,
    displayOrder: 3,
    subtitle: "Losers Finals",
    seriesType: "BO5",
    homeSource: "Loser of Match 3",
    awaySource: "Winner of Match 6"
  },
  {
    matchNumber: 8,
    anchor: "X17",
    stageType: "grand_finals",
    roundNumber: 1,
    displayOrder: 1,
    subtitle: "GRAND FINALS 🏆",
    seriesType: "BO5",
    homeSource: "Winner of Match 3",
    awaySource: "Winner of Match 7"
  },
  {
    matchNumber: 9,
    anchor: "AI22",
    stageType: "grand_finals",
    roundNumber: 2,
    displayOrder: 1,
    subtitle: "GRAND FINALS: BRACKET RESET 🔥",
    seriesType: "BO5",
    homeSource: "Winner of Match 8",
    awaySource: "Loser of Match 8"
  }
];

const ROUND_ONE_BYE_SOURCES = [
  { matchNumber: 4, seed: 5, displayOrder: 3 },
  { matchNumber: 5, seed: 6, displayOrder: 4 }
];

function playoffLayoutForMatch(matchNumber) {
  const layout = SEASON_FOUR_PLAYOFF_LAYOUT.find(
    (item) => item.matchNumber === Number(matchNumber)
  );

  if (!layout) {
    throw new Error(`No Season IV playoff spreadsheet block exists for Match ${matchNumber}.`);
  }

  return layout;
}

function playoffLayoutsForRequestedRound(roundNumber) {
  const requestedRound = Number(roundNumber);
  const stageType = requestedRound >= 4 ? "grand_finals" : "playoffs";
  const internalRound = requestedRound >= 4 ? requestedRound - 3 : requestedRound;

  return SEASON_FOUR_PLAYOFF_LAYOUT.filter(
    (layout) =>
      layout.stageType === stageType && layout.roundNumber === internalRound
  );
}

function playoffMatchId(matchNumber, seasonId = "s4") {
  const layout = playoffLayoutForMatch(matchNumber);
  const stageCode = layout.stageType === "grand_finals" ? "gf" : "p";
  return `${seasonId}-${stageCode}-r${layout.roundNumber}-m${layout.matchNumber}`;
}

function playoffMatchReference(matchNumber, seasonId = "s4") {
  const layout = playoffLayoutForMatch(matchNumber);
  const stageCode = layout.stageType === "grand_finals" ? "GF" : "P";
  return `${String(seasonId).toUpperCase()}-${stageCode}-R${layout.roundNumber}-M${layout.matchNumber}`;
}

function isSeasonFourPlayoffMatch(match) {
  if (!match || match.season_id !== "s4") {
    return false;
  }

  const layout = SEASON_FOUR_PLAYOFF_LAYOUT.find(
    (item) => item.matchNumber === Number(match.match_number)
  );

  return Boolean(
    layout &&
      match.stage_type === layout.stageType &&
      Number(match.round_number) === layout.roundNumber
  );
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

function activeTeamNameIndex(data) {
  const index = new Map();

  for (const record of activeSeasonTeamRecords(data)) {
    const key = normaliseQualifierTeamName(record.team.name);

    if (!key || index.has(key)) {
      throw new Error(`Active Season IV team names are ambiguous around "${record.team.name}".`);
    }

    index.set(key, record);
  }

  return index;
}

function isBracketPlaceholder(value) {
  return /^(?:winner|loser|if\b|seed\b)/i.test(String(value || "").trim());
}

function resolveSheetTeam(teamIndex, value, cell, options = {}) {
  const enteredName = String(value || "").trim();

  if (!enteredName || isBracketPlaceholder(enteredName)) {
    if (options.allowPlaceholder) {
      return null;
    }

    throw new Error(`${cell} still needs an active Season IV team name.`);
  }

  const record = teamIndex.get(normaliseQualifierTeamName(enteredName));

  if (!record) {
    throw new Error(`${cell} contains unknown or inactive team "${enteredName}".`);
  }

  return record;
}

function rowForMatch(sheetRows, matchNumber) {
  return (sheetRows || []).find(
    (row) => Number(row.matchNumber) === Number(matchNumber)
  ) || {};
}

function playoffScheduleYear(data, now = new Date()) {
  const timestamps = (data.matches || [])
    .filter((match) => match.season_id === data.season.id && Number(match.start_timestamp) > 0)
    .map((match) => Number(match.start_timestamp));
  const referenceDate = timestamps.length > 0
    ? new Date(Math.max(...timestamps) * 1000)
    : now;

  return Number(new Intl.DateTimeFormat("en-AU", {
    timeZone: data.season.timezone || "Australia/Brisbane",
    year: "numeric"
  }).format(referenceDate));
}

function correctStalePlayoffScheduleYear(value, data) {
  const expectedYear = playoffScheduleYear(data);
  return String(value || "").replace(
    /\b\d{4}(?=\s*-\s*\d{1,2}:\d{2}\s*[AaPp][Mm]$)/,
    String(expectedYear)
  );
}

function parseSchedule(row, layout, data) {
  try {
    return parseSeasonFourQualifierSchedule(row.schedule);
  } catch (error) {
    const corrected = correctStalePlayoffScheduleYear(row.schedule, data);

    if (corrected !== String(row.schedule || "")) {
      try {
        return parseSeasonFourQualifierSchedule(corrected);
      } catch {}
    }

    throw new Error(`${layout.scheduleCell}: ${error.message}`);
  }
}

function baseMatch(data, layout, existing = null) {
  const referenceId = playoffMatchReference(layout.matchNumber, data.season.id);

  return {
    ...(existing || {}),
    id: playoffMatchId(layout.matchNumber, data.season.id),
    reference_id: referenceId,
    aliases: [
      referenceId,
      `Playoffs Match ${layout.matchNumber}`,
      `Match ${layout.matchNumber}`
    ],
    season_id: data.season.id,
    competition_phase: "playoffs",
    stage_type: layout.stageType,
    round_number: layout.roundNumber,
    title_round_number: layout.titleRoundNumber || layout.roundNumber,
    match_number: layout.matchNumber,
    display_order: layout.displayOrder,
    subtitle: layout.subtitle,
    series_type: layout.seriesType,
    show_bo5_notice: layout.seriesType === "BO5",
    spreadsheet_url: SEASON_FOUR_PLAYOFFS_URL,
    round_spreadsheet_url: SEASON_FOUR_PLAYOFFS_URL,
    announcement_spreadsheet_url:
      data.season.spreadsheet_url || SEASON_FOUR_PLAYOFFS_URL,
    playoff_sheet_anchor: layout.anchor
  };
}

function sheetMetadata(row) {
  return {
    playoff_sheet_home_rank: row.homeRank ?? null,
    playoff_sheet_away_rank: row.awayRank ?? null,
    playoff_sheet_home_scores: row.homeScores || [],
    playoff_sheet_away_scores: row.awayScores || [],
    playoff_sheet_referees: row.referees || "",
    playoff_sheet_media: row.media || "",
    playoff_sheet_stat_tracker: row.statTracker || "",
    playoff_sheet_vod_url: row.vodUrl || null,
    playoff_sheet_stats_url: row.statsUrl || null
  };
}

function buildSeasonFourPlayoffRoundOneImport(data, sheetRows) {
  if (data.season.id !== "s4") {
    throw new Error("The Season IV playoff bracket can only be imported while Season IV is active.");
  }

  const teamIndex = activeTeamNameIndex(data);
  const seenTeams = new Map();
  const seedAssignments = [];
  const matches = [];
  const expectedRanks = new Map([
    [1, [1, 4]],
    [2, [2, 3]],
    [4, [5, null]],
    [5, [6, null]]
  ]);

  for (const matchNumber of [1, 2]) {
    const layout = playoffLayoutForMatch(matchNumber);
    const row = rowForMatch(sheetRows, matchNumber);
    const ranks = [Number(row.homeRank), Number(row.awayRank)];
    const expected = expectedRanks.get(matchNumber);

    if (ranks[0] !== expected[0] || ranks[1] !== expected[1]) {
      throw new Error(
        `${layout.rankCells.join("/")} must contain playoff ranks ${expected.join(" and ")}.`
      );
    }

    const sides = [
      { value: row.home, cell: layout.teamCells[0], field: "team_a_id", seed: ranks[0] },
      { value: row.away, cell: layout.teamCells[1], field: "team_b_id", seed: ranks[1] }
    ];
    const resolved = {};

    for (const side of sides) {
      const record = resolveSheetTeam(teamIndex, side.value, side.cell);

      if (seenTeams.has(record.team.id)) {
        throw new Error(
          `${record.team.name} appears in both ${seenTeams.get(record.team.id)} and ${side.cell}.`
        );
      }

      seenTeams.set(record.team.id, side.cell);
      resolved[side.field] = record.team.id;
      seedAssignments.push({ teamId: record.team.id, playoffSeed: side.seed });
    }

    const id = playoffMatchId(matchNumber, data.season.id);
    const existing = data.matches.find((match) => match.id === id) || null;
    const completed = existing?.status === "completed" || data.results.some(
      (result) => result.match_id === id
    );

    if (
      completed &&
      (existing.team_a_id !== resolved.team_a_id ||
        existing.team_b_id !== resolved.team_b_id)
    ) {
      throw new Error(`${playoffMatchReference(matchNumber)} is completed and cannot be replaced from the spreadsheet.`);
    }

    matches.push({
      ...baseMatch(data, layout, existing),
      ...resolved,
      start_timestamp: parseSchedule(row, layout, data),
      status: completed ? "completed" : "scheduled",
      ...sheetMetadata(row)
    });
  }

  for (const source of ROUND_ONE_BYE_SOURCES) {
    const layout = playoffLayoutForMatch(source.matchNumber);
    const row = rowForMatch(sheetRows, source.matchNumber);
    const rank = Number(row.homeRank);

    if (rank !== source.seed) {
      throw new Error(`${layout.rankCells[0]} must contain playoff rank ${source.seed}.`);
    }

    const record = resolveSheetTeam(teamIndex, row.home, layout.teamCells[0]);

    if (seenTeams.has(record.team.id)) {
      throw new Error(
        `${record.team.name} appears in both ${seenTeams.get(record.team.id)} and ${layout.teamCells[0]}.`
      );
    }

    seenTeams.set(record.team.id, layout.teamCells[0]);
    seedAssignments.push({ teamId: record.team.id, playoffSeed: source.seed });
    const id = `${data.season.id}-p-r1-bye-seed-${source.seed}`;
    const existing = data.matches.find((match) => match.id === id) || null;

    matches.push({
      ...(existing || {}),
      id,
      reference_id: `${String(data.season.id).toUpperCase()}-P-R1-BYE-${source.seed}`,
      aliases: [
        `${String(data.season.id).toUpperCase()}-P-R1-BYE-${source.seed}`,
        `${record.team.name} Playoffs Bye`,
        `${record.team.name} Bye`
      ],
      season_id: data.season.id,
      competition_phase: "playoffs",
      stage_type: "playoffs",
      round_number: 1,
      match_number: source.displayOrder,
      display_order: source.displayOrder,
      series_type: "BO5",
      team_a_id: record.team.id,
      team_b_id: null,
      start_timestamp: null,
      status: "bye",
      is_bye: true,
      omit_match_number: true,
      show_bo5_notice: false,
      spreadsheet_url: SEASON_FOUR_PLAYOFFS_URL,
      round_spreadsheet_url: SEASON_FOUR_PLAYOFFS_URL,
      announcement_spreadsheet_url:
        data.season.spreadsheet_url || SEASON_FOUR_PLAYOFFS_URL,
      playoff_seed: source.seed,
      playoff_source_match_number: source.matchNumber
    });
  }

  if (seenTeams.size !== 6) {
    throw new Error(`The PLAYOFFS bracket must contain exactly six unique teams; found ${seenTeams.size}.`);
  }

  return { matches, seedAssignments };
}

function buildSeasonFourPlayoffRoundImport(data, roundNumber, sheetRows) {
  if (Number(roundNumber) === 1) {
    return buildSeasonFourPlayoffRoundOneImport(data, sheetRows);
  }

  const layouts = playoffLayoutsForRequestedRound(roundNumber);

  if (layouts.length === 0) {
    throw new Error(`No Season IV playoff round exists for round ${roundNumber}.`);
  }

  const teamIndex = activeTeamNameIndex(data);
  const matches = layouts.map((layout) => {
    const id = playoffMatchId(layout.matchNumber, data.season.id);
    const existing = data.matches.find((match) => match.id === id) || null;

    if (!existing) {
      throw new Error(
        `${playoffMatchReference(layout.matchNumber)} is waiting for earlier playoff results.`
      );
    }

    const row = rowForMatch(sheetRows, layout.matchNumber);
    const sides = [
      { value: row.home, cell: layout.teamCells[0], field: "team_a_id" },
      { value: row.away, cell: layout.teamCells[1], field: "team_b_id" }
    ];

    for (const side of sides) {
      const record = resolveSheetTeam(teamIndex, side.value, side.cell, {
        allowPlaceholder: true
      });

      if (record && existing[side.field] && record.team.id !== existing[side.field]) {
        throw new Error(
          `${side.cell} contains ${record.team.name}, but bracket progression requires a different team.`
        );
      }
    }

    return {
      ...baseMatch(data, layout, existing),
      start_timestamp: parseSchedule(row, layout, data),
      ...sheetMetadata(row)
    };
  });

  if (Number(roundNumber) === 3) {
    const winnerBye = data.matches.find(
      (match) =>
        match.season_id === data.season.id &&
        match.stage_type === "playoffs" &&
        Number(match.round_number) === 3 &&
        match.is_bye
    );

    if (winnerBye) {
      matches.unshift(winnerBye);
    }
  }

  return { matches, seedAssignments: [] };
}

function addColumn(column, offset) {
  let value = String(column || "")
    .toUpperCase()
    .split("")
    .reduce((total, letter) => total * 26 + letter.charCodeAt(0) - 64, 0);
  value += offset;
  let output = "";

  while (value > 0) {
    const remainder = (value - 1) % 26;
    output = String.fromCharCode(65 + remainder) + output;
    value = Math.floor((value - 1) / 26);
  }

  return output;
}

function enrichLayout(layout) {
  const match = /^([A-Z]+)(\d+)$/.exec(layout.anchor);
  const column = match[1];
  const row = Number(match[2]);

  return {
    ...layout,
    blockRange: `${layout.anchor}:${addColumn(column, 8)}${row + 6}`,
    rankCells: [`${addColumn(column, 1)}${row}`, `${addColumn(column, 1)}${row + 1}`],
    teamCells: [`${addColumn(column, 2)}${row}`, `${addColumn(column, 2)}${row + 1}`],
    homeScoreRange: `${addColumn(column, 3)}${row}:${addColumn(column, 7)}${row}`,
    awayScoreRange: `${addColumn(column, 3)}${row + 1}:${addColumn(column, 7)}${row + 1}`,
    mvpCells: [`${addColumn(column, 8)}${row}`, `${addColumn(column, 8)}${row + 1}`],
    scheduleCell: `${addColumn(column, 2)}${row + 3}`,
    refereesCell: `${addColumn(column, 2)}${row + 4}`,
    mediaCell: `${addColumn(column, 2)}${row + 5}`,
    statTrackerCell: `${addColumn(column, 2)}${row + 6}`,
    vodCell: `${addColumn(column, 8)}${row + 3}`,
    statsCell: `${addColumn(column, 8)}${row + 4}`
  };
}

for (let index = 0; index < SEASON_FOUR_PLAYOFF_LAYOUT.length; index += 1) {
  SEASON_FOUR_PLAYOFF_LAYOUT[index] = enrichLayout(SEASON_FOUR_PLAYOFF_LAYOUT[index]);
}

module.exports = {
  PLAYOFF_SCHEDULE_RESCHEDULED_FIELD,
  ROUND_ONE_BYE_SOURCES,
  SEASON_FOUR_PLAYOFF_LAYOUT,
  SEASON_FOUR_PLAYOFFS_URL,
  buildSeasonFourPlayoffRoundImport,
  buildSeasonFourPlayoffRoundOneImport,
  isBracketPlaceholder,
  isSeasonFourPlayoffMatch,
  playoffLayoutForMatch,
  playoffLayoutsForRequestedRound,
  playoffMatchId,
  playoffMatchReference
};
