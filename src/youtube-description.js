const DESCRIPTION_SEPARATOR = "⎯".repeat(21);
const INVISIBLE_SPACER = "‎ ‎";
const MANUAL_FIELD = "🟥";
const DESCRIPTION_RECIPIENT_USER_ID = process.env.DESCRIPTION_RECIPIENT_USER_ID || null;

const SEASON_LINKS = {
  4: {
    spreadsheet: process.env.S4_PUBLIC_SHEET_URL || "(unconfigured)",
    playlist: process.env.S4_PUBLIC_PLAYLIST_URL || "(unconfigured)"
  },
  5: {
    spreadsheet: process.env.S5_PUBLIC_SHEET_URL || "(unconfigured)",
    playlist: process.env.S5_PUBLIC_PLAYLIST_URL || "(unconfigured)"
  }
};
const AVL_ROBLOX_GROUP_URL = process.env.LEAGUE_ROBLOX_GROUP_URL || "(unconfigured)";
const AVL_ARCHIVE_URL =
  process.env.LEAGUE_ARCHIVE_URL || "(unconfigured)";
const OCE_ARCHIVE_URL =
  process.env.REGIONAL_ARCHIVE_URL || "(unconfigured)";
const RVL_RULEBOOK_URL =
  process.env.LEAGUE_RULEBOOK_URL || "(unconfigured)";
const AVL_DISCORD_URL = process.env.LEAGUE_DISCORD_INVITE_URL || "(unconfigured)";
const RVL_DISCORD_URL = process.env.REGIONAL_DISCORD_INVITE_URL || "(unconfigured)";
const VOLLEYBALL_GAME_URL = process.env.LEAGUE_GAME_URL || "(unconfigured)";

const YOUTUBE_TAGS = ["Volleyball", "League", "Match"];

function romanNumeral(value) {
  const number = Number(value);

  if (!Number.isInteger(number) || number < 1) {
    return String(value || "");
  }

  const numerals = [
    [1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"],
    [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"],
    [4, "IV"], [1, "I"]
  ];
  let remaining = number;
  let result = "";

  for (const [amount, numeral] of numerals) {
    while (remaining >= amount) {
      result += numeral;
      remaining -= amount;
    }
  }

  return result;
}

function titleCaseWords(value) {
  return String(value || "")
    .trim()
    .replace(/\b\p{L}/gu, (letter) => letter.toUpperCase());
}

function stageLabel(match) {
  const round = romanNumeral(match.title_round_number || match.round_number);
  const matchNumber = match.match_number;

  if (match.stage_type === "qualifiers") {
    return `Round ${round} Qualifiers: Match ${matchNumber}`;
  }

  if (match.stage_type === "playoffs") {
    const placement = String(match.subtitle || `Match ${matchNumber}`)
      .replace(/[🏆🔥]/gu, "")
      .replace(/\s+/g, " ")
      .trim();
    return `Round ${round} Playoffs: ${placement}`;
  }

  if (match.stage_type === "grand_finals") {
    return Number(match.round_number || 1) > 1 ? "Bracket Reset" : "Grand Finals";
  }

  return `${titleCaseWords(String(match.stage_type || "Match").replace(/_/g, " "))}: Match ${matchNumber}`;
}

function matchTeam(data, match, side) {
  const teamId = match[`team_${side}_id`];
  const snapshot = match.team_branding?.[`team_${side}`] || null;
  const current = data.teams.find((team) => team.id === teamId) || null;

  if (!snapshot && !current) {
    throw new Error(`Missing team ${side.toUpperCase()} metadata for ${match.id}.`);
  }

  return {
    ...(current || {}),
    ...(snapshot || {}),
    id: teamId,
    name: snapshot?.name || current?.name || "Unknown Team",
    brick_name: current?.brick_name || null,
    brick_color: current?.brick_color ?? null
  };
}

function personByDiscordId(data, discordId) {
  return data.people.find((person) => String(person.discord_id) === String(discordId)) || null;
}

function discordCredit(data, discordId, fallback = "N/A") {
  if (!discordId) {
    return fallback;
  }

  const person = personByDiscordId(data, discordId);
  return person?.display_name || person?.roblox_username || fallback;
}

function robloxCredit(data, discordId, fallback = "N/A") {
  if (!discordId) {
    return fallback;
  }

  const person = personByDiscordId(data, discordId);
  return person?.roblox_username || person?.display_name || fallback;
}

function resultUserIds(result, pluralKey, singularKey) {
  const ids = Array.isArray(result?.[pluralKey]) ? result[pluralKey].filter(Boolean) : [];
  return ids.length > 0 ? ids : result?.[singularKey] ? [result[singularKey]] : [];
}

function creditList(data, discordIds) {
  const values = discordIds.map((id) => robloxCredit(data, id)).filter(Boolean);
  return values.length > 0 ? values.join(", ") : "N/A";
}

function brisbaneSchedule(timestampSeconds) {
  const date = new Date(Number(timestampSeconds) * 1000);

  if (!Number.isFinite(date.getTime())) {
    return { date: "", time: "" };
  }

  const dateParts = new Intl.DateTimeFormat("en-AU", {
    timeZone: "Australia/Brisbane",
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  }).formatToParts(date);
  const part = (type) => dateParts.find((item) => item.type === type)?.value || "";
  const time = new Intl.DateTimeFormat("en-AU", {
    timeZone: "Australia/Brisbane",
    hour: "numeric",
    minute: "2-digit",
    hour12: true
  }).format(date);

  return {
    date: `${part("weekday")} ${part("day")}/${part("month")}/${part("year")}`,
    time: time.toUpperCase()
  };
}

function winnerNameForSet(set, teamA, teamB) {
  return Number(set.team_a_score) > Number(set.team_b_score) ? teamA.name : teamB.name;
}

function ordinalSetLabel(index) {
  const number = index + 1;
  const suffix = number === 1 ? "st" : number === 2 ? "nd" : number === 3 ? "rd" : "th";
  return `${number}${suffix} Set`;
}

function momentLines(result) {
  const savedMoments = Array.isArray(result.moments) ? result.moments : [];

  if (savedMoments.length > 0) {
    return savedMoments.map((moment) =>
      typeof moment === "string"
        ? moment
        : `${moment.time || ""} | ${moment.label || "Moment"}`
    );
  }

  return [
    "0:00 | Pregame",
    ...(result.sets || []).map((_, index) => `${MANUAL_FIELD} | ${ordinalSetLabel(index)}`),
    `${MANUAL_FIELD} | Postgame`
  ];
}

function equipmentLines(recorderName) {
  if (String(recorderName).trim().toLowerCase() === "exampleoperator") {
    return ["Software: OBS Studio", "Microphone: Shure MV6"];
  }

  return [`Software: ${MANUAL_FIELD}`];
}

function renderYouTubeDescription(data, match, result) {
  if (!result) {
    throw new Error(`A result must be submitted before generating ${match.reference_id}.`);
  }

  const teamA = matchTeam(data, match, "a");
  const teamB = matchTeam(data, match, "b");
  const seasonRoman = data.season.season_roman || romanNumeral(data.season.season_number);
  const seasonNumber = Number(data.season.season_number);
  const seasonLinks = SEASON_LINKS[seasonNumber];
  const stage = stageLabel(match);
  const schedule = brisbaneSchedule(match.start_timestamp);
  const recorderId = result.vod_recorder_user_id || result.staff?.recorder || null;
  const recorderName = discordCredit(data, recorderId);
  const quoter = robloxCredit(
    data,
    result.submitted_by_user_id,
    result.submitted_by_display || "AVL Staff"
  );
  const winner = result.winner_team_id === teamA.id ? teamA : teamB;
  const sideReferees = Array.isArray(result.staff?.side_referees)
    ? result.staff.side_referees
    : [];
  const title = `[AVL] ${teamA.name} VS. ${teamB.name} | Season ${seasonRoman} ${stage} | Volleyball 4.2`;
  const lines = [
    `Australia Volleyball League | Season ${seasonRoman}`,
    stage,
    `L: ${titleCaseWords(teamA.brick_name || "BrickColor")} - ${teamA.name} [${teamA.brick_color ?? ""}]`,
    `R: ${titleCaseWords(teamB.brick_name || "BrickColor")} - ${teamB.name} [${teamB.brick_color ?? ""}]`,
    "Region: OCE",
    "",
    `Date: ${schedule.date}`,
    `Time: ${schedule.time} ${data.season.default_timezone_label || "GMT+10"}`,
    "",
    "(Credited by Discord username)",
    "",
    `Recorder: ${recorderName}`,
    ...equipmentLines(recorderName),
    "",
    `Thumbnail image: ${MANUAL_FIELD}`,
    "Artist: exampleoperator",
    "Software: Roblox Studio, Blender 5.0, paint.net",
    "",
    "The following users will be mentioned and credited by their Roblox IGNs.",
    "",
    DESCRIPTION_SEPARATOR,
    "",
    `AVL Season ${seasonRoman} - ${stage}`,
    "",
    `${teamA.name} | ${result.team_a_sets} - ${result.team_b_sets} | ${teamB.name}`,
    "",
    result.quote || result.description || "",
    `-- ${quoter}`,
    INVISIBLE_SPACER,
    ...(result.sets || []).map((set) =>
      `${set.team_a_score} - ${set.team_b_score} | ${winnerNameForSet(set, teamA, teamB)}`
    ),
    INVISIBLE_SPACER,
    `Winner: ${result.winner_undecided ? "Undecided" : winner.name}`,
    INVISIBLE_SPACER,
    `WMVP: ${creditList(data, resultUserIds(result, "wmvp_user_ids", "wmvp_user_id"))}`,
    `LMVP: ${creditList(data, resultUserIds(result, "lmvp_user_ids", "lmvp_user_id"))}`,
    INVISIBLE_SPACER,
    `Main Referee: ${robloxCredit(data, result.staff?.main_referee)}`,
    `Side Referee: ${creditList(data, sideReferees)}`,
    `Recorder: ${robloxCredit(data, result.staff?.recorder)}`,
    `Streamer: ${robloxCredit(data, result.staff?.streamer)}`,
    "",
    DESCRIPTION_SEPARATOR,
    "",
    "Moments",
    ...momentLines(result),
    "",
    DESCRIPTION_SEPARATOR,
    "",
    "Relevant Links:",
    ...(seasonLinks ? [
      `AVL S${seasonNumber} Spreadsheet: ${seasonLinks.spreadsheet}`,
      `AVL S${seasonNumber} YouTube Playlist: ${seasonLinks.playlist}`
    ] : []),
    "",
    `AVL Roblox Group: ${AVL_ROBLOX_GROUP_URL}`,
    `AVL Archive Spreadsheet: ${AVL_ARCHIVE_URL}`,
    `OCE Archive Spreadsheet: ${OCE_ARCHIVE_URL}`,
    `RVL Official Rulebook: ${RVL_RULEBOOK_URL}`,
    "",
    `AVL Discord Server: ${AVL_DISCORD_URL}`,
    `RVL Discord Server: ${RVL_DISCORD_URL}`,
    "",
    `The game: ${VOLLEYBALL_GAME_URL}`,
    "",
    DESCRIPTION_SEPARATOR,
    "",
    "Tags: ",
    YOUTUBE_TAGS,
    "#haikyuu #roblox #volleyball"
  ];

  const body = lines.join("\n");
  return { title, body, text: body };
}

function renderYouTubeDescriptionMessage(data, match, result) {
  const rendered = renderYouTubeDescription(data, match, result);
  const filenameReference = String(match.reference_id || match.id)
    .replace(/[^a-z0-9_-]+/gi, "-")
    .replace(/^-+|-+$/g, "");

  return {
    ...rendered,
    content: `${DESCRIPTION_RECIPIENT_USER_ID ? '<@' + DESCRIPTION_RECIPIENT_USER_ID + '>\n' : ''}\`\`\`\n${rendered.title}\n\`\`\``,
    filename: `${filenameReference}-youtube-description.txt`,
    recipientUserId: DESCRIPTION_RECIPIENT_USER_ID
  };
}

module.exports = {
  DESCRIPTION_RECIPIENT_USER_ID,
  DESCRIPTION_SEPARATOR,
  MANUAL_FIELD,
  renderYouTubeDescription,
  renderYouTubeDescriptionMessage
};
