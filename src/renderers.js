const {
  assignmentDiscordId,
  getAssignment,
  getCaptainContactsForTeam,
  getCaptainRoleForTeamUser,
  getTeamById,
  getTrackedPost
} = require("./data");
const config = require("./config");
const {
  isSeasonFourGrandFinalRescheduleException,
  rescheduleDeadlineForMatch
} = require("./reschedule-policy");

const POSITION_LABELS = {
  main_referee: "Main Referee",
  side_referee: "Side Referee",
  recorder: "Recorder",
  streamer: "Streamer"
};

const POSITION_CHOICES = [
  ["Main Referee", "main_referee"],
  ["Side Referee", "side_referee"],
  ["Recorder", "recorder"],
  ["Streamer", "streamer"]
];

const POSITION_ALIASES = new Map([
  ["main referee", "main_referee"],
  ["main_referee", "main_referee"],
  ["mainreferee", "main_referee"],
  ["side referee", "side_referee"],
  ["side_referee", "side_referee"],
  ["sidereferee", "side_referee"],
  ["recorder", "recorder"],
  ["streamer", "streamer"]
]);

const SEPARATOR = "\u23AF".repeat(52);
const SPACER_MESSAGE = "\u200E";
const SPACER_LINE = "-# \u200E \u200E";

const RESCHEDULE_SEPARATOR = "\u23AF".repeat(52);
const MATCH_UPDATE_SEPARATOR = "\u23AF".repeat(50);

function normalisePosition(rawValue) {
  return POSITION_ALIASES.get(String(rawValue || "").trim().toLowerCase()) || null;
}

function mentionUser(discordId) {
  return `<@${discordId}>`;
}

function mentionRole(roleId) {
  return `<@&${roleId}>`;
}

function seasonDisplayName(season) {
  return `${season.league_name} Season ${season.season_roman}`;
}

function pad2(value) {
  return String(value).padStart(2, "0");
}

function timeZoneLabel(season) {
  return season.default_timezone_label || "GMT+10";
}

function formatGlobalDate(timestampSeconds, season, options = {}) {
  const date = new Date(timestampSeconds * 1000);
  const formatter = new Intl.DateTimeFormat("en-AU", {
    timeZone: season.timezone || "Australia/Brisbane",
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  });
  const parts = formatter.formatToParts(date);
  const dayName = parts.find((item) => item.type === "weekday")?.value || "";
  const day = parts.find((item) => item.type === "day")?.value || "";
  const month = parts.find((item) => item.type === "month")?.value || "";
  const year = parts.find((item) => item.type === "year")?.value || "";
  const punctuation = options.includeComma ? "," : "";
  return `${dayName}${punctuation} ${day}/${month}/${year}`.trim();
}

function formatGlobalTime(timestampSeconds, season, options = {}) {
  const date = new Date(timestampSeconds * 1000);
  const formatted = new Intl.DateTimeFormat("en-AU", {
    timeZone: season.timezone || "Australia/Brisbane",
    hour: "numeric",
    minute: "2-digit",
    hour12: true
  }).format(date);

  const display = options.lowercase ? formatted.toLowerCase() : formatted.toUpperCase();
  return `${display} ${timeZoneLabel(season)}`;
}

function formatAnnouncementDate(timestampSeconds, season) {
  const date = new Date(timestampSeconds * 1000);
  const formatter = new Intl.DateTimeFormat("en-AU", {
    timeZone: season.timezone || "Australia/Brisbane",
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  });
  const parts = formatter.formatToParts(date);
  const weekday = parts.find((item) => item.type === "weekday")?.value || "";
  const day = parts.find((item) => item.type === "day")?.value || "";
  const month = parts.find((item) => item.type === "month")?.value || "";
  const year = parts.find((item) => item.type === "year")?.value || "";

  return `${weekday} ${day}/${month}/${year}`.trim();
}

function formatStageLabel(match) {
  const romanRound =
    ["", "I", "II", "III", "IV", "V"][Number(match.round_number || 0)] ||
    match.round_number;

  if (match.stage_type === "qualifiers") {
    return `Round ${romanRound} Qualifiers`;
  }

  if (match.stage_type === "playoffs") {
    return `Round ${romanRound} Playoffs`;
  }

  if (match.stage_type === "grand_finals") {
    return Number(match.round_number || 1) > 1 ? "Bracket Reset" : "Grand Finals";
  }

  return "Unknown Stage";
}

function matchTitle(match, season) {
  if (match.title_override) {
    return match.title_override;
  }

  if (match.stage_type === "playoffs" && match.subtitle && !isByeMatch(match)) {
    const roundNumber = match.title_round_number || match.round_number;
    const romanRound =
      ["", "I", "II", "III", "IV", "V"][Number(roundNumber || 0)] ||
      roundNumber;
    const placement = String(match.subtitle)
      .replace(/[🏆🔥]/gu, "")
      .replace(/\s+/g, " ")
      .trim();

    return `${seasonDisplayName(season)} - Round ${romanRound} Playoffs: ${placement} [${match.series_type}]`;
  }

  if (match.stage_type === "grand_finals" && !isByeMatch(match)) {
    return `${seasonDisplayName(season)} - ${formatStageLabel(match)} [${match.series_type}]`;
  }

  if (!match.match_number || match.omit_match_number) {
    return `${seasonDisplayName(season)} - ${formatStageLabel(match)}`;
  }

  return `${seasonDisplayName(season)} - ${formatStageLabel(match)}: Match ${match.match_number} [${match.series_type}]`;
}

function teamRoleText(team, plainTeamNames) {
  return plainTeamNames ? team.name : mentionRole(team.discord_role_id);
}

function matchupLine(teamA, teamB, plainTeamNames) {
  const teamAText = teamSlotText(teamA, plainTeamNames);
  const teamBText = teamSlotText(teamB, plainTeamNames);
  return `# ${teamSlotEmoji(teamA)} ${teamAText} VS. ${teamBText} ${teamSlotEmoji(teamB)}`;
}

function matchupLineBold(teamA, teamB) {
  return `${teamA.emoji} **${teamA.name}** VS. **${teamB.name}** ${teamB.emoji}`;
}

function matchupPlainTitle(teamA, teamB) {
  if (!teamB) {
    return `${teamSlotName(teamA)} bye round`;
  }

  return `${teamSlotName(teamA)} vs ${teamSlotName(teamB)}`;
}

function teamSlotText(team, plainTeamNames) {
  if (!team) {
    return "`[PENDING]`";
  }

  if (team.pending_label) {
    return `**${team.pending_label}**`;
  }

  return plainTeamNames ? team.name : mentionRole(team.discord_role_id);
}

function teamSlotEmoji(team) {
  return team?.emoji || "";
}

function teamSlotName(team) {
  return team?.name || team?.pending_label || "Pending";
}

function matchTeamSlot(data, match, side) {
  const teamId = side === "a" ? match.team_a_id : match.team_b_id;
  const pendingLabel = side === "a" ? match.pending_team_a_label : match.pending_team_b_label;
  const team = getTeamById(data, teamId);
  const frozenBranding =
    match.status === "completed"
      ? match.team_branding?.[side === "a" ? "team_a" : "team_b"] || null
      : null;

  if (team) {
    return frozenBranding ? { ...team, ...frozenBranding } : team;
  }

  if (frozenBranding) {
    return frozenBranding;
  }

  if (pendingLabel) {
    return {
      id: null,
      name: pendingLabel,
      pending_label: pendingLabel,
      emoji: ""
    };
  }

  return null;
}

function captainLine(data, team, options = {}) {
  const sourceContacts = Array.isArray(options.contacts)
    ? options.contacts
    : getCaptainContactsForTeam(data, team, options);
  const contacts = sourceContacts.map((contact) =>
    mentionUser(contact.discord_id)
  );

  return `${team.emoji} **${team.name}** - ${
    contacts.length > 0 ? contacts.join(" / ") : "`[PENDING]`"
  }`;
}

function requesterTeamLabel(data, request) {
  if (request.requester_role_label === "Council") {
    return "Council";
  }

  const requesterTeam = getTeamById(data, request.requester_team_id);
  const requesterRole =
    request.requester_role_label ||
    getCaptainRoleForTeamUser(data, request.requester_team_id, request.requester_user_id);

  if (!requesterTeam?.name) {
    return requesterRole || "Unknown Team";
  }

  return `${requesterTeam.name}${requesterRole ? ` [${requesterRole}]` : ""}`;
}

function actorActionLabel(data, request, userId, teamId, roleLabel) {
  if (roleLabel === "Council") {
    return `${mentionUser(userId)} as **Council**`;
  }

  const team = getTeamById(data, teamId);
  const role = roleLabel || getCaptainRoleForTeamUser(data, teamId, userId);

  if (!team?.name) {
    return mentionUser(userId);
  }

  return `${mentionUser(userId)} from ${team.name}${role ? ` [${role}]` : ""}`;
}

function responseActorLabel(data, request, action) {
  const teamId =
    request.responded_by_team_id ||
    (action === "revoked" ? request.requester_team_id : request.opposing_team_id);

  return actorActionLabel(
    data,
    request,
    request.responded_by_user_id,
    teamId,
    request.responded_by_role_label
  );
}

function isByeMatch(match) {
  return Boolean(
    match.is_bye ||
      match.status === "bye" ||
      (!match.team_b_id && !match.pending_team_a_label && !match.pending_team_b_label)
  );
}

function assignmentText(data, matchId, roleType, options = {}) {
  const assignment = getAssignment(data, matchId, roleType);
  const discordId = assignmentDiscordId(data, assignment);
  return discordId ? mentionUser(discordId) : options.completed ? "N/A" : "`[PENDING]`";
}

function joinLines(lines) {
  return lines
    .filter((line) => line !== null && line !== undefined)
    .map((line) => (line === "" ? SPACER_LINE : line))
    .join("\n");
}

function renderSubtitle(match) {
  if (["playoffs", "grand_finals"].includes(match.stage_type)) {
    return null;
  }

  return match.subtitle ? `## ${match.subtitle}` : null;
}

function renderBo5Notice(match) {
  if (String(match.series_type || "").toUpperCase() !== "BO5" || match.show_bo5_notice === false) {
    return [];
  }

  return [
    "## BO5 Notice ‼️",
    "This is a BO5 (Best-of-5) match, meaning teams must win **3 sets** to win the game.",
    "The 5th set will be played to **15 points**, with the winner needing a 2-point margin to win."
  ];
}

function matchGlobalDate(match, season) {
  return match.global_date_label || formatGlobalDate(match.start_timestamp, season);
}

function resultPostLink(data, matchId) {
  const post = data.state.posts.find(
    (item) => item.kind === "result" && item.match_id === matchId
  );

  if (!post?.guild_id || !post?.channel_id || !post?.message_id) {
    return null;
  }

  return `https://discord.com/channels/${post.guild_id}/${post.channel_id}/${post.message_id}`;
}

function matchupStatus(data, match, options = {}) {
  if (match.status === "completed") {
    return { label: "Completed ✅", completed: true };
  }

  if (!match.start_timestamp) {
    return { label: "To be played", completed: false };
  }

  const nowMs = (options.now || new Date()).getTime();
  const startMs = Number(match.start_timestamp) * 1000;

  if (nowMs >= startMs) {
    const streamer = assignmentDiscordId(
      data,
      getAssignment(data, match.id, "streamer")
    );

    return {
      label: streamer ? "Ongoing LIVE 🔴" : "Ongoing 🟡",
      completed: false
    };
  }

  if (match.pre_start_status_override) {
    return { label: match.pre_start_status_override, completed: false };
  }

  return {
    label: startMs - nowMs <= 60 * 60 * 1000 ? "Starting Soon" : "To be played",
    completed: false
  };
}

function renderByeRoundCard(data, match, options = {}) {
  const plainTeamNames = Boolean(options.plainTeamNames);
  const team = matchTeamSlot(data, match, "a");

  if (!team) {
    throw new Error(`Missing team metadata for ${match.id}`);
  }

  return joinLines([
    `\`${matchTitle(match, data.season)}\``,
    renderSubtitle(match),
    `# ${team.emoji} ${team.name} gets a bye round!`,
    "Your team will not need to play this week, as there is no matchup in place for you.",
    "Your next matchup awaits when the current round is over.",
    SPACER_LINE,
    roleSpoilerLine(team, null, plainTeamNames)
  ]);
}

function renderMatchCard(data, match, options = {}) {
  const season = data.season;
  const teamA = matchTeamSlot(data, match, "a");
  const teamB = matchTeamSlot(data, match, "b");

  if (isByeMatch(match)) {
    return renderByeRoundCard(data, match, options);
  }

  if (!teamA || !teamB) {
    throw new Error(`Missing team metadata for ${match.id}`);
  }

  const captainLines = [
    ["team_a", teamA],
    ["team_b", teamB]
  ]
    .filter(([, team]) => !team.pending_label)
    .map(([side, team]) => captainLine(data, team, {
      contacts:
        match.status === "completed"
          ? match.leadership_contact_snapshots?.[side]
          : undefined,
      includeAbsentGuildMembers: match.status === "completed"
    }));
  const status = matchupStatus(data, match, options);
  const resultLink = status.completed ? resultPostLink(data, match.id) : null;

  return joinLines([
    `\`${matchTitle(match, season)}\``,
    renderSubtitle(match),
    `# ${teamA.emoji || ""} ${teamSlotName(teamA)} VS. ${teamSlotName(teamB)} ${teamB.emoji || ""}`,
    match.start_timestamp ? `### 📅 Time: <t:${match.start_timestamp}:F>` : "### 📅 Time: TBD",
    match.start_timestamp ? `-# Global Date: ${matchGlobalDate(match, season)}` : null,
    match.start_timestamp ? `-# Global Time: ${formatGlobalTime(match.start_timestamp, season)}` : null,
    match.start_timestamp ? `-# Reference: <t:${match.start_timestamp}:R>` : null,
    SPACER_LINE,
    `Status: ${status.label}`,
    resultLink ? `Result: [View Here](<${resultLink}>)` : null,
    captainLines.length > 0
      ? `### ${match.captain_heading_override || "Captains & Vice Captains"}`
      : null,
    ...captainLines,
    status.completed ? null : `-# Use the \`/reschedule\` command to request a reschedule.`,
    SPACER_LINE,
    `Main Referee: ${assignmentText(data, match.id, "main_referee", status)}`,
    `Side Referee: ${assignmentText(data, match.id, "side_referee", status)}`,
    `Recorder: ${assignmentText(data, match.id, "recorder", status)}`,
    `Streamer: ${assignmentText(data, match.id, "streamer", status)}`,
    SPACER_LINE,
    ...(data.season?.id === "s5" ? [] : [`-# \`${match.reference_id || match.id}\``]),
    ...renderBo5Notice(match),
    SPACER_LINE,
    roleSpoilerLine(teamA, teamB, false)
  ]);
}

function renderRoundMatchLinks(data, matches) {
  const lines = [];

  for (const match of matches) {
    const teamA = matchTeamSlot(data, match, "a");
    const teamB = matchTeamSlot(data, match, "b");

    if (!teamA || (!teamB && !isByeMatch(match))) {
      throw new Error(`Missing team metadata for ${match.id}`);
    }

    lines.push(
      "",
      matchupPlainTitle(teamA, teamB)
    );
  }

  return lines;
}

function renderRoundIntro(data, sampleMatch, matches = []) {
  const stageName =
    sampleMatch.stage_type === "qualifiers"
      ? "Qualifiers"
      : sampleMatch.stage_type === "playoffs"
      ? "Playoffs"
      : formatStageLabel(sampleMatch);
  const roundLabel = formatStageLabel(sampleMatch);
  const hasNumberedRound = ["qualifiers", "playoffs"].includes(sampleMatch.stage_type);
  const roundOnly = hasNumberedRound ? roundLabel.replace(` ${stageName}`, "") : roundLabel;
  const seasonName = seasonDisplayName(data.season);
  const seasonFourQualifiersUrl =
    (process.env.S4_PUBLIC_SHEET_URL || "https://example.invalid/configure/s4-public-sheet-url");
  const spreadsheetUrl =
    (data.season.id === "s4" && sampleMatch.stage_type === "qualifiers"
      ? seasonFourQualifiersUrl
      : null) ||
    sampleMatch.round_spreadsheet_url ||
    sampleMatch.spreadsheet_url ||
    data.season.spreadsheet_url ||
    null;

  return joinLines([
    `# 🏆 ${seasonName}: ${roundLabel}`,
    hasNumberedRound
      ? `${roundOnly} Matchups for ${stageName} have been released.`
      : `${roundLabel} matchups have been released.`,
    spreadsheetUrl
      ? `View the table here: [${seasonName} Spreadsheet > ${stageName}](<${spreadsheetUrl}>)`
      : null,
    SEPARATOR
  ]);
}

function renderRoundAnnouncement(data, sampleMatch) {
  const stageType = String(sampleMatch.stage_type || sampleMatch.stage || "").toLowerCase();
  const roundNumber = Number(sampleMatch.round_number || sampleMatch.round || 0);

  if (data.season.id === "s4" && stageType === "qualifiers" && roundNumber === 1) {
    return renderSeasonFourQualifierRoundOneAnnouncement();
  }

  if (data.season.id === "s4" && stageType === "playoffs" && roundNumber === 1) {
    return renderSeasonFourPlayoffRoundOneAnnouncement();
  }

  const roundLabel = formatStageLabel(sampleMatch);
  const matchupsChannelId =
    config.channels.matchups || data.season.matchups_channel_id || null;
  const matchupsTarget = matchupsChannelId
    ? `<#${matchupsChannelId}>`
    : `#${data.season.matchups_channel_name}`;
  const sheetsUrl =
    sampleMatch.announcement_spreadsheet_url ||
    sampleMatch.round_spreadsheet_url ||
    sampleMatch.spreadsheet_url ||
    data.season.spreadsheet_url;

  return joinLines([
    "# \u200E                                                                   🏆",
    `# \u200E                                                     ${roundLabel}`,
    ` \u200E                                                                        ${roundLabel} matchups are out.`,
    "",
    `Matchups have now been released in ${matchupsTarget} and updated in spreadsheets.`,
    "",
    "Check which time your match is being played — If your team cannot make the allotted match time, contact your opposing teams' captains and ask to reschedule. Once an agreement has been reached, use the `/reschedule` command to finalise schedules with the league bot.",
    "",
    "*Remember to follow the* [RVL Official Rulebook](<https://example.invalid/league/resource-8>) *as we head into league matches.*",
    "### __S.III Sheets:__",
    `> <${sheetsUrl}>`,
    "",
    ` \u200E                                                                                  Good luck in ${roundLabel.replace(/ Playoffs$/, "")}. 🏆`,
    "",
    "-#  \u200E                                                                                                             ||@everyone||"
  ]);
}

function renderSeasonFourPlayoffRoundOneAnnouncement() {
  return [
    "||@everyone||",
    "",
    "# 🏆 AVL Season IV - Round I Playoffs",
    "",
    "## Playoffs begin now.",
    "",
    "Matchups have been sent in <#10000881540555365> and updated in spreadsheets.",
    "",
    "**Check the time your match is scheduled** — League matches operate on default schedules. If your team cannot make the allotted time, contact the **Captain** or **Vice Captain** of the opposing team to arrange for a reschedule. Once a new match time is agreed upon, use the `/reschedule` command to confirm schedules with the league bot. If agreement on a reschedule has not been reached, the match will continue using the default time.",
    "",
    "- Matches can be rescheduled to any time from **now** to until **<t:1788433200:F>**. Any times are applicable as long as both captains agree to the scheduled time.",
    "- The deadline for rescheduling your match is **1 hour before the match time**. Once this time is passed, the match will be forced to proceed.",
    "",
    "Season IV transactions will close **permanently** on **match time** for each of the respective teams.  Once this time has passed, teams will no longer be able to add, remove, or snake players across teams for the rest of the season.",
    "",
    "- ‼️ Reminder that roster locks **cannot** be bailed! Players who are currently roster-locked are now locked for the rest of the season.",
    "",
    ("*Remember to follow the* **[RVL Official Rulebook](https://example.invalid/configure/league-rulebook-url)** *as we head into league matches.*".replace("https://example.invalid/configure/league-rulebook-url", process.env.LEAGUE_RULEBOOK_URL || "https://example.invalid/configure/league-rulebook-url")),
    "",
    "### **AVL Season IV Spreadsheet > Qualifiers:**",
    "",
    ("> https://example.invalid/configure/s4-public-sheet-url".replace("https://example.invalid/configure/s4-public-sheet-url", process.env.S4_PUBLIC_SHEET_URL || "https://example.invalid/configure/s4-public-sheet-url")),
    "",
    "Good luck in Round I.",
    "-# *Announcement automated by <@10000320369529050>*"
  ].join("\n");
}

function renderSeasonFourQualifierRoundOneAnnouncement() {
  return [
    "||@everyone||",
    "",
    "# 🏆 S.IV | Round I Qualifiers",
    "### Round I matchups for Season IV OCE Qualifiers are out.",
    ("Matchups have been sent in <#10000881540555365> and updated in [spreadsheets](<https://example.invalid/configure/s4-public-sheet-url>).".replace("https://example.invalid/configure/s4-public-sheet-url", process.env.S4_PUBLIC_SHEET_URL || "https://example.invalid/configure/s4-public-sheet-url")),
    "",
    "**Check the time your match is scheduled** — League matches operate on default schedules. If your team cannot make the allotted time, contact the **Captain** or **Vice Captain** of the opposing team to arrange for a reschedule. Once a new match time is agreed upon, use the `/reschedule` command to confirm schedules with the league bot. If agreement on a reschedule has not been reached, the match will continue using the default time.",
    "",
    "The deadline for making match reschedules is **one hour before the time of your match.** Once this time has been reached, reschedules can no longer be made and the match will be forced to proceed. Timely reminders will be put in place to notify Captains & Vice Captains about reschedule deadlines.",
    "",
    "Transactions will be be closed **1 hour** before your match time and will **stay closed** until the round has ended. Captains & Vice Captains will receive active reminders throughout the week about transaction closing times and open roster spots. Transactions will reopen once the final match of Round I is played.",
    "",
    ("*Remember to follow the* [RVL Official Rulebook](<https://example.invalid/configure/league-rulebook-url>) *as we head into league matches.*".replace("https://example.invalid/configure/league-rulebook-url", process.env.LEAGUE_RULEBOOK_URL || "https://example.invalid/configure/league-rulebook-url")),
    "### **AVL Season IV Spreadsheet > Qualifiers:**",
    ("> <https://example.invalid/configure/s4-public-sheet-url>".replace("https://example.invalid/configure/s4-public-sheet-url", process.env.S4_PUBLIC_SHEET_URL || "https://example.invalid/configure/s4-public-sheet-url")),
    "",
    "Good luck in Round I. 🏆"
  ].join("\n");
}

function renderRoundFooter(data, sampleMatch) {
  const deadlineTimestamp = rescheduleDeadlineForMatch(sampleMatch);

  if (!deadlineTimestamp) {
    throw new Error("A scheduled match is required to render rescheduling information.");
  }

  if (isSeasonFourGrandFinalRescheduleException(sampleMatch)) {
    return joinLines([
      RESCHEDULE_SEPARATOR,
      "",
      "## 📅 RESCHEDULING INFORMATION",
      "",
      "- **Matchups are automatically scheduled to weekends (Saturdays & Sundays).**",
      "- To reschedule, contact your opposing team's Captain or Vice Captain (as marked) and negotiate for an agreed upon match time.",
      "  - Once decided, use the `/reschedule` command to reschedule your match with the league bot. This will require confirmation from a Captain or Vice Captain from the opposing team.",
      "  - Reschedules will be announced in <#10000314440013642>, mentioning all players and referees/media involved in the match.",
      `- Grand Finals will be reschedulable up to <t:${deadlineTimestamp}:F>. If the match has not been played by this time, the match outcome will be decided with a coinflip.`
    ]);
  }

  return joinLines([
    RESCHEDULE_SEPARATOR,
    "",
    "## 📅 RESCHEDULING INFORMATION",
    "",
    "- **Matchups are automatically scheduled to weekends (Saturdays & Sundays).**",
    "- To reschedule, contact your opposing team's Captain or Vice Captain (as marked) and negotiate for an agreed upon match time.",
    "  - Once decided, use the `/reschedule` command to reschedule your match with the league bot. This will require confirmation from a Captain or Vice Captain from the opposing team.",
    "  - Reschedules will be announced in `#updates`, mentioning all players and referees/media involved in the match.",
    `- To prevent delays, Round I matches can be rescheduled up to <t:${deadlineTimestamp}:F>. If the match has not been played by this time, the match outcome will be decided with a coinflip.`
  ]);
}

function renderPickemAnnouncement(data, match) {
  const teamA = matchTeamSlot(data, match, "a");
  const teamB = matchTeamSlot(data, match, "b");
  const spreadsheetUrl =
    (process.env.S4_PUBLIC_SHEET_URL || "https://example.invalid/configure/s4-public-sheet-url");

  if (!teamA || !teamB || !match.start_timestamp) {
    throw new Error(`Missing pick'em metadata for ${match.id}.`);
  }

  const gfx = getTrackedPost(data.state, "pickem_announcement", match.id)?.pickem_gfx || null;

  return joinLines([
    "||@everyone||",
    "-# \u200E \u200E",
    `# ${teamA.emoji} ${teamA.name} VS. ${teamB.name} ${teamB.emoji}`,
    `To be played on <t:${match.start_timestamp}:F> <t:${match.start_timestamp}:R>.`,
    `[${seasonDisplayName(data.season)} Spreadsheet > Teams](<${spreadsheetUrl}>)`,
    gfx?.credit_user_id ? SPACER_LINE : null,
    gfx?.credit_user_id ? `-# *GFX Credits: ${mentionUser(gfx.credit_user_id)}*` : null
  ]);
}

function renderPickemCloseNotice(match) {
  return `Poll closes on <t:${match.start_timestamp}:F> <t:${match.start_timestamp}:R>.`;
}

function renderUpdatePost(data, match, payload, options = {}) {
  const matchupLink = options.matchupLink || null;
  const matchCard = renderMatchCard(data, match, options);
  const spreadsheetLink = match.spreadsheet_url || data.season.spreadsheet_url;

  return joinLines([
    "# MATCH UPDATE",
    ...payload.action_lines.map((line) => `- ${line}`),
    ...(payload.note_lines || []),
    "",
    matchupLink
      ? `-# *This change has been reflected in* [#league-matchups](<${matchupLink}>) *and* [spreadsheets](<${spreadsheetLink}>).`
      : `-# *This change has been reflected in #league-matchups and* [spreadsheets](<${spreadsheetLink}>).`,
    MATCH_UPDATE_SEPARATOR,
    matchCard
  ]);
}

function winnerForSet(data, match, setScore) {
  const teamA = matchTeamSlot(data, match, "a");
  const teamB = matchTeamSlot(data, match, "b");

  if (!teamA || !teamB) {
    return null;
  }

  return setScore.team_a_score > setScore.team_b_score
    ? {
        team: teamA,
        score: `${setScore.team_a_score} - ${setScore.team_b_score}`
      }
    : {
        team: teamB,
        score: `${setScore.team_a_score} - ${setScore.team_b_score}`
      };
}

function mentionList(ids) {
  const values = Array.isArray(ids) ? ids.filter(Boolean) : [];

  if (values.length === 0) {
    return "N/A";
  }

  return values.map(mentionUser).join(", ");
}

function resultUserIds(result, pluralKey, singleKey) {
  const pluralIds = Array.isArray(result?.[pluralKey]) ? result[pluralKey] : [];

  if (pluralIds.length > 0) {
    return pluralIds;
  }

  return result?.[singleKey] ? [result[singleKey]] : [];
}

function roleSpoilerLine(teamA, teamB, plainTeamNames) {
  if (!teamB) {
    return plainTeamNames
      ? `-# ||${teamA.name}||`
      : `-# ||${mentionRole(teamA.discord_role_id)}||`;
  }

  if (plainTeamNames) {
    return `-# ||${teamA.name} VS. ${teamB.name}||`;
  }

  return `-# ||${mentionRole(teamA.discord_role_id)}${mentionRole(teamB.discord_role_id)}||`;
}

function resultAllowedMentions(data, match, result) {
  const staff = result.staff || {};
  const users = [
    ...resultUserIds(result, "wmvp_user_ids", "wmvp_user_id"),
    ...resultUserIds(result, "lmvp_user_ids", "lmvp_user_id"),
    staff.main_referee, ...(staff.side_referees || []), staff.recorder, staff.streamer
  ];
  const roles = data.state?.season_messages_frozen ? [] :
    ["a", "b"].map(side => matchTeamSlot(data, match, side)?.discord_role_id);
  return { parse: [], users: [...new Set(users.filter(Boolean))], roles: [...new Set(roles.filter(Boolean))] };
}

function renderResultPost(data, match, result, options = {}) {
  const plainTeamNames = Boolean(options.plainTeamNames);
  const teamA = matchTeamSlot(data, match, "a");
  const teamB = matchTeamSlot(data, match, "b");
  const winner = result.winner_team_id === match.team_a_id
    ? teamA
    : result.winner_team_id === match.team_b_id
      ? teamB
      : getTeamById(data, result.winner_team_id);
  const submittedBy = result.submitted_by_display || "AVL Staff";
  const quote = result.quote || result.description;
  const attachmentLines = [
    result.vod_url ? `🎥 [Match VOD](<${result.vod_url}>)` : null,
    result.stats_url ? `📊 [League Stats](<${result.stats_url}>)` : null
  ].filter(Boolean);

  if (!teamA || !teamB || !winner) {
    throw new Error(`Missing team metadata for result ${match.id}`);
  }

  return joinLines([
    `\`\`\`${matchTitle(match, data.season).replace(` [${match.series_type}]`, "")}\`\`\``,
    `## ${teamA.emoji} ${teamA.name} | ${result.team_a_sets} - ${result.team_b_sets} | ${teamB.name} ${teamB.emoji}`,
    quote,
    `-# -- ${submittedBy}`,
    "",
    ...result.sets.map((setScore) => {
      const winnerSet = winnerForSet(data, match, setScore);
      return `${winnerSet.score} | ${winnerSet.team.name} ${winnerSet.team.emoji}`;
    }),
    "",
    `Winner: ${result.winner_undecided ? "Undecided" : winner.name}`,
    "",
    `WMVP: ${mentionList(resultUserIds(result, "wmvp_user_ids", "wmvp_user_id"))}`,
    `LMVP: ${mentionList(resultUserIds(result, "lmvp_user_ids", "lmvp_user_id"))}`,
    "",
    `Main Referee: ${result.staff?.main_referee ? mentionUser(result.staff.main_referee) : "N/A"}`,
    `Side Referee: ${mentionList(result.staff?.side_referees)}`,
    `Recorder: ${result.staff?.recorder ? mentionUser(result.staff.recorder) : "N/A"}`,
    `Streamer: ${result.staff?.streamer ? mentionUser(result.staff.streamer) : "N/A"}`,
    ...(attachmentLines.length > 0 ? ["", ...attachmentLines] : []),
    "",
    roleSpoilerLine(teamA, teamB, plainTeamNames)
  ]);
}

function renderLeagueVodPost(data, match, result) {
  const teamA = matchTeamSlot(data, match, "a");
  const teamB = matchTeamSlot(data, match, "b");

  if (!teamA || !teamB || !result?.vod_url) {
    throw new Error(`Missing VOD metadata for ${match.id}.`);
  }

  const title =
    match.vod_title || matchTitle(match, data.season).replace(/ \[BO\d+\]$/i, "");

  return joinLines([
    "||@everyone||",
    "",
    `**${title}**`,
    `${teamA.emoji} ${teamA.name} VS. ${teamB.name} ${teamB.emoji}`,
    "",
    `-# *Recorder: ${result.staff?.recorder ? mentionUser(result.staff.recorder) : "N/A"}*`,
    result.vod_url
  ]);
}

function renderLeagueStatsPost(data, match, result) {
  const teamA = matchTeamSlot(data, match, "a");
  const teamB = matchTeamSlot(data, match, "b");

  if (!teamA || !teamB || !result?.stats_url) {
    throw new Error(`Missing statistics metadata for ${match.id}.`);
  }

  const title =
    match.vod_title || matchTitle(match, data.season).replace(/ \[BO\d+\]$/i, "");

  return joinLines([
    "||@everyone||",
    "",
    `**${title}**`,
    `${teamA.emoji} ${teamA.name} VS. ${teamB.name} ${teamB.emoji}`,
    "",
    `-# *Stat Tracker: ${result.stat_tracker_user_id ? mentionUser(result.stat_tracker_user_id) : "N/A"}*`,
    result.stats_url
  ]);
}

function renderDailyReminderHeader(date, season) {
  const weekday = new Intl.DateTimeFormat("en-AU", {
    timeZone: season.timezone || "Australia/Brisbane",
    weekday: "long"
  }).format(date);

  return joinLines([
    `# :bell: ${weekday.toUpperCase()} MATCHES`,
    "The following matches are scheduled to occur today.",
    "Ensure your roster players are ready when the time comes.",
    SEPARATOR
  ]);
}

function reminderLeadTimeText(match, options = {}) {
  const minutesUntilStart = Math.max(
    1,
    Number(options.leadMinutes) ||
      Math.ceil(((match?.start_timestamp || 0) * 1000 - (options.now || new Date()).getTime()) / 60000)
  );

  if (minutesUntilStart >= 60) {
    return "1 hour";
  }

  return `${minutesUntilStart} minute${minutesUntilStart === 1 ? "" : "s"}`;
}

function renderOneHourReminder(data, match, options = {}) {
  return joinLines([
    "## :bell: MATCH REMINDER",
    `Your match is scheduled to commence in **${reminderLeadTimeText(match, options)}!**`,
    RESCHEDULE_SEPARATOR,
    renderMatchCard(data, match, options)
  ]);
}

function renderRescheduleRequest(data, match, request, options = {}) {
  const season = data.season;
  const plainTeamNames = Boolean(options.plainTeamNames);
  const teamA = matchTeamSlot(data, match, "a");
  const teamB = matchTeamSlot(data, match, "b");
  const newTimestamp = request.new_timestamp;

  if (!teamA || !teamB) {
    throw new Error(`Missing team metadata for reschedule request ${request.id}`);
  }

  const requesterLabel = requesterTeamLabel(data, request);
  const requesterLine =
    requesterLabel === "Council"
      ? `${mentionUser(request.requester_user_id)} as **Council** has requested to reschedule the match to a new time.`
      : `${mentionUser(request.requester_user_id)} from **${requesterLabel}** has requested to reschedule the match to a new time.`;
  const status = request.status || "pending";
  const isAccepted = status === "accepted";
  const matchupsChannelId = config.channels.matchups || data.season.matchups_channel_id || null;
  const updatesChannelId = config.channels.updates || data.season.updates_channel_id || null;
  const matchupsTarget = matchupsChannelId ? `<#${matchupsChannelId}>` : `#${data.season.matchups_channel_name}`;
  const updatesTarget = updatesChannelId ? `<#${updatesChannelId}>` : `#${data.season.updates_channel_name}`;
  const statusLabels = {
    pending: "### Status: Pending ⏳",
    accepted: request.responded_by_user_id
      ? `### Status: Accepted by ${responseActorLabel(data, request, "accepted")} ✅`
      : "### Status: Accepted ✅",
    denied: request.responded_by_user_id
      ? `### Status: Denied by ${responseActorLabel(data, request, "denied")} ❌`
      : "### Status: Denied ❌",
    revoked: request.responded_by_user_id
      ? `### Status: Revoked by ${responseActorLabel(data, request, "revoked")} ↩️`
      : "### Status: Revoked ↩️",
    expired: request.responded_by_user_id
      ? `### Status: Expired by ${responseActorLabel(data, request, "expired")}`
      : "### Status: Expired",
    cancelled: request.responded_by_user_id
      ? `### Status: Cancelled by ${responseActorLabel(data, request, "cancelled")}`
      : "### Status: Cancelled"
  };
  const closingLines = {
    pending: [
      "## Do you agree to reschedule the match to this time?",
      "Note: Captains and Vice Captains can accept or deny the reschedule request.",
      "-# \u200E \u200E"
    ],
    accepted: [
      "## Match has been successfully rescheduled to the new time!",
      `The match reschedule has been updated in ${matchupsTarget} and posted in ${updatesTarget}.`,
      "If you'd like to reschedule again, you are free to use the `/reschedule` command to make another reschedule before the match time."
    ],
    denied: [
      "## Match reschedule has been denied.",
      "You are free to use the `/reschedule` command to make another reschedule before the match time."
    ],
    revoked: [
      "## Match reschedule has been revoked.",
      "You are free to use the `/reschedule` command to make another reschedule before the match time."
    ]
  };

  return joinLines([
    `\`${matchTitle(match, season)}\``,
    "# Match Reschedule Request",
    `## ${matchupLineBold(teamA, teamB)}`,
    requesterLine,
    statusLabels[status] || statusLabels.pending,
    RESCHEDULE_SEPARATOR,
    `### \u{1F4C5} ${isAccepted ? "Confirmed Time" : "Requested Time"}: <t:${newTimestamp}:F>`,
    `-# Global Date: ${formatGlobalDate(newTimestamp, season, { includeComma: true })}`,
    `-# Global Time: ${formatGlobalTime(newTimestamp, season)}`,
    `-# Reference: <t:${newTimestamp}:R>`,
    "-# \u200E \u200E ",
    RESCHEDULE_SEPARATOR,
    ...(closingLines[status] || closingLines.pending),
    ...(status === "pending"
      ? [roleSpoilerLine(teamA, teamB, plainTeamNames), SPACER_LINE]
      : [SPACER_LINE, roleSpoilerLine(teamA, teamB, plainTeamNames)])
  ]);
}

module.exports = {
  POSITION_CHOICES,
  POSITION_LABELS,
  SEPARATOR,
  SPACER_MESSAGE,
  formatGlobalDate,
  formatGlobalTime,
  formatStageLabel,
  matchTitle,
  mentionRole,
  mentionUser,
  normalisePosition,
  renderDailyReminderHeader,
  renderLeagueVodPost,
  renderLeagueStatsPost,
  renderMatchCard,
  renderOneHourReminder,
  renderPickemAnnouncement,
  renderPickemCloseNotice,
  renderRoundAnnouncement,
  renderSeasonFourPlayoffRoundOneAnnouncement,
  renderSeasonFourQualifierRoundOneAnnouncement,
  renderRescheduleRequest,
  renderResultPost,
  resultAllowedMentions,
  renderRoundFooter,
  renderRoundIntro,
  renderUpdatePost,
  seasonDisplayName
};
